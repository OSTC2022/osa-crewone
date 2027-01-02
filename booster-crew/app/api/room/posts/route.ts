import { after } from "next/server";

import { jsonError, jsonOk, readJsonBody, requireSession, scopedApprovedMember, str } from "@/lib/api";
import { checkPostRateLimit } from "@/lib/anti-spam";
import { isCrewManagerOrAdmin } from "@/lib/auth";
import { nextPinOrder } from "@/lib/pin-order";
import { parseRoomPostBody } from "@/lib/room-validate";
import {
  canScheduleCrewPosts,
  parseScheduledAtInput,
  SCHEDULE_FORBIDDEN_ERROR,
  SCHEDULE_UNAVAILABLE_ERROR,
} from "@/lib/room-schedule";
import { crewPostScheduledColumnAvailable } from "@/lib/room-schedule-server";
import { getCrewApprovedMemberIds, notifyMembers, notifySubscribers } from "@/lib/social";
import { getDb } from "@/lib/supabase";
import type { CrewPostRow } from "@/lib/types";

export const dynamic = "force-dynamic";

/** 크루방 글 작성 — 해당 크루 크루원만. 공지·고정·예약 발행은 크루장/매니저(및 총관리자)만. */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const member = scopedApprovedMember(auth.session, crewId);
  if (!member) {
    return jsonError("이 크루의 크루원만 글을 쓸 수 있습니다.", 403);
  }
  const parsed = parseRoomPostBody(body);
  if (!parsed.ok) return jsonError(parsed.error);
  const value = parsed.value;

  if ((value.category === "notice" || value.pinned) && !isCrewManagerOrAdmin(member)) {
    return jsonError("공지 작성과 상단 고정은 크루장·운영진만 할 수 있습니다.", 403);
  }
  if (value.category !== "notice") value.pinned = value.pinned && isCrewManagerOrAdmin(member);

  // ⏰ 예약 발행 — 크루장·운영진(및 총관리자)만. 일반 크루원이 예약 시각을 보내면 403.
  const hasScheduleInput =
    Object.prototype.hasOwnProperty.call(body, "scheduledAt") ||
    Object.prototype.hasOwnProperty.call(body, "scheduled_at");
  const rawSchedule = body.scheduledAt !== undefined ? body.scheduledAt : body.scheduled_at;
  let scheduledAtIso: string | null = null;
  if (hasScheduleInput) {
    const scheduleParsed = parseScheduledAtInput(rawSchedule);
    const scheduleRequested = scheduleParsed.ok && scheduleParsed.iso !== null;
    if (scheduleRequested || !scheduleParsed.ok) {
      if (!canScheduleCrewPosts(member)) return jsonError(SCHEDULE_FORBIDDEN_ERROR, 403);
      if (!scheduleParsed.ok) return jsonError(scheduleParsed.error, 400);
      if (!(await crewPostScheduledColumnAvailable())) return jsonError(SCHEDULE_UNAVAILABLE_ERROR, 400);
      scheduledAtIso = scheduleParsed.iso;
    }
    // 일반 크루원이 빈 값/null 을 보낸 경우는 조용히 무시하고 기존 즉시 발행으로 처리한다.
  }
  const isScheduled = Boolean(scheduledAtIso);

  // 도배 방지·글쓰기 제한 (실제 DB 작성 이력 기준)
  const guard = await checkPostRateLimit(member, { title: value.title, content: value.content });
  if (!guard.ok) return jsonError(guard.error, guard.status);

  const pinOrder = value.pinned ? await nextPinOrder({ crewId }) : 0;
  const db = getDb();
  const insertPayload: Record<string, unknown> = {
    ...value,
    crew_id: crewId,
    author_id: member.id,
    pin_order: pinOrder,
  };
  // 컬럼이 아직 없을 수 있으므로 예약 시각이 있을 때만 scheduled_at 을 쓴다(일반 글은 기존과 동일 payload)
  if (isScheduled) insertPayload.scheduled_at = scheduledAtIso;
  const { data, error } = await db.from("crew_posts").insert(insertPayload).select("*").single();
  if (error || !data) return jsonError(error?.message ?? "글을 저장하지 못했습니다.", 500);
  const created = data as CrewPostRow;

  // 구독자·크루 공지 알림 — 응답을 막지 않도록 after() 로 비차단 INSERT.
  //  · 예약 발행 글은 아직 공개 전이므로 지금 알림을 보내지 않는다(예약 시각에 자동 공개 — 알림 연동은 후속).
  if (!isScheduled) {
    after(async () => {
      await notifySubscribers({
        authorId: member.id,
        authorName: member.name,
        title: `${member.name} 님이 크루방에 새 글을 올렸어요`,
        body: created.title,
        linkUrl: `/crews/${crewId}/room/${created.id}`,
      });
      // 크루 공지(notice) — 크루 승인 크루원 전체에게 (작성자 제외 · notice ON/OFF 필터 · 인앱+웹 푸시)
      if (value.category === "notice") {
        const { data: crewRow } = await db.from("crews").select("name").eq("id", crewId).maybeSingle();
        const crewName = (crewRow as { name?: string } | null)?.name ?? "크루";
        const memberIds = await getCrewApprovedMemberIds(crewId);
        await notifyMembers({
          memberIds,
          category: "notice",
          type: "crew_notice",
          title: `📢 '${crewName}' 새 공지: ${created.title}`,
          body: created.content ? created.content.slice(0, 140) : null,
          linkUrl: `/crews/${crewId}/room/${created.id}`,
          actorMemberId: member.id,
          pushTag: `crew_notice:${created.id}`,
        });
      }
    });
  }

  return jsonOk({ post: created, scheduled: isScheduled });
}
