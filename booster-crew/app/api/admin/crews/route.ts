import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { isPlatformAdmin } from "@/lib/auth";
import { isPlanAvailable } from "@/lib/plans";
import { notifyCrewApproved } from "@/lib/social";
import { getDb } from "@/lib/supabase";
import type { CrewApprovalStatus, CrewMemberRow, CrewRow, CrewSubscriptionStatus } from "@/lib/types";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";

const STATUSES: CrewSubscriptionStatus[] = ["trialing", "active", "canceled", "past_due"];
const APPROVALS: CrewApprovalStatus[] = ["pending", "approved"];

/** 크루 승인 상태/구독 상태/플랜 변경 (플랫폼 관리자) */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  if (!isPlatformAdmin(auth.session.member)) {
    return jsonError("플랫폼 관리자만 크루를 관리할 수 있습니다.", 403);
  }

  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  if (!crewId) return jsonError("크루를 선택해 주세요.");

  const db = getDb();
  const { data } = await db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("id", crewId).maybeSingle();
  const crew = data as CrewRow | null;
  if (!crew) return jsonError("크루를 찾을 수 없습니다.", 404);

  // ── 크루 삭제 (승인 대기 신청 크루 + 개설된 크루 모두) ──────────────
  //  · crew_members.crew_id 는 ON DELETE CASCADE 이므로, 먼저 소속 크루원을 "무소속"으로 분리한다.
  //    (크루원 계정·세션은 그대로 유지되고 crew_id = null 로만 바뀐다)
  //  · 크루 삭제 시 게시글·댓글·좋아요·팀·마일리지·공식기록·가민연동·시즌참전·구독기록·
  //    훈련일정·마라톤 일정·모집 신청·핀 고정·배틀 조정 등 crew_id 를 참조하는 데이터는 FK CASCADE 로 정리된다.
  if (str(body.action) === "delete") {
    const confirmName = str(body.confirmName);
    if (confirmName !== crew.name) {
      return jsonError("삭제 확인을 위해 크루명을 정확히 입력해 주세요.", 400);
    }
    const nowIso = new Date().toISOString();
    const { data: released, error: releaseError } = await db
      .from("crew_members")
      .update({ crew_id: null, team_id: null, crew_role: "member", updated_at: nowIso })
      .eq("crew_id", crewId)
      .select("id");
    if (releaseError) {
      console.error("[admin/crews] release members", releaseError.message);
      return jsonError(`소속 크루원을 분리하지 못했습니다: ${releaseError.message}`, 500);
    }
    const { error: deleteError } = await db.from("crews").delete().eq("id", crewId);
    if (deleteError) {
      console.error("[admin/crews] delete crew", deleteError.message);
      return jsonError(`크루를 삭제하지 못했습니다: ${deleteError.message}`, 500);
    }
    revalidatePath("/", "layout");
    revalidatePath("/home");
    revalidatePath("/admin");
    revalidatePath("/lounge");
    revalidatePath("/board");
    revalidatePath("/ranking");
    revalidatePath("/shop");
    return jsonOk({
      deleted: true,
      crewId,
      crewName: crew.name,
      releasedMembers: (released as { id: string }[] | null)?.length ?? 0,
    });
  }

  const patch: Partial<CrewRow> = { updated_at: new Date().toISOString() };
  const notes: string[] = [];
  let eventType = "status_changed";
  let eventNote = "";

  // 플랫폼 총괄 관리자 — 어떤 크루든 크루장 지정/변경 (예: 실제 크루장이 따로 가입했을 때 양도)
  const ownerMemberId = str(body.ownerMemberId);
  if (ownerMemberId) {
    const { data: target } = await db
      .from("crew_members")
      .select("id, name")
      .eq("id", ownerMemberId)
      .eq("crew_id", crewId)
      .maybeSingle();
    if (!target) return jsonError("같은 크루의 크루원만 크루장으로 지정할 수 있습니다.", 404);
    const demoteTo = str(body.demoteTo) === "member" ? "member" : "manager";
    const { error: transferError } = await db.rpc("crew_transfer_owner", {
      p_crew_id: crewId,
      p_actor_member_id: auth.session.member.id,
      p_target_member_id: ownerMemberId,
      p_demote_to: demoteTo,
    });
    if (transferError) {
      console.error("[admin/crews] transfer owner", transferError.message);
      return jsonError("크루장 지정에 실패했습니다.", 500);
    }
    await db.from("crew_subscription_events").insert({
      crew_id: crewId,
      event_type: "status_changed",
      plan: crew.plan,
      note: `플랫폼 관리자: 크루장 → ${(target as Pick<CrewMemberRow, "name">).name}`,
    });
    if (Object.keys(patch).length <= 1) {
      return jsonOk({
        ownerMemberId,
        ownerName: (target as Pick<CrewMemberRow, "name">).name,
        demotedTo: demoteTo,
      });
    }
  }

  const approval = str(body.approvalStatus);
  if (approval) {
    if (!APPROVALS.includes(approval as CrewApprovalStatus)) {
      return jsonError("승인 상태 값이 올바르지 않습니다.");
    }
    patch.approval_status = approval as CrewApprovalStatus;
    notes.push(`승인 → ${approval === "approved" ? "승인" : "대기"}`);
    eventType = "status_changed";
  }

  const status = str(body.subscriptionStatus);
  if (status) {
    if (!STATUSES.includes(status as CrewSubscriptionStatus)) {
      return jsonError("구독 상태 값이 올바르지 않습니다.");
    }
    patch.subscription_status = status as CrewSubscriptionStatus;
    notes.push(`상태 → ${status}`);
    if (status === "active") {
      patch.cancel_at_period_end = false;
      if (!crew.current_period_end) {
        const next = new Date();
        next.setMonth(next.getMonth() + 1);
        patch.current_period_end = next.toISOString();
      }
    }
    if (status === "canceled") patch.cancel_at_period_end = false;
  }

  const plan = str(body.plan);
  if (plan) {
    if (!["basic", "standard", "pro"].includes(plan)) return jsonError("요금제가 올바르지 않습니다.");
    if (!isPlanAvailable(plan)) return jsonError("아직 오픈 예정인 요금제입니다.", 409);
    patch.plan = plan as CrewRow["plan"];
    notes.push(`플랜 → ${plan}`);
  }

  if (Object.keys(patch).length <= 1) return jsonError("변경할 내용이 없습니다.");

  const { error } = await db.from("crews").update(patch).eq("id", crewId);
  if (error) return jsonError(error.message, 500);

  if (patch.approval_status === "approved") {
    eventNote = "플랫폼 관리자: 예외 수동 개설 승인";
  } else if (patch.subscription_status === "canceled") {
    eventType = "canceled";
    eventNote = `플랫폼 관리자: ${notes.join(", ")}`;
  } else {
    eventNote = `플랫폼 관리자: ${notes.join(", ")}`;
  }

  await db.from("crew_subscription_events").insert({
    crew_id: crewId,
    event_type: eventType,
    plan: patch.plan ?? crew.plan,
    note: eventNote,
  });

  // 개설 승인 대기 → 승인으로 바뀌면 크루장·운영진에게 알림 (join 카테고리 · 인앱+웹 푸시)
  if (patch.approval_status === "approved" && (crew.approval_status ?? "approved") === "pending") {
    after(async () => {
      await notifyCrewApproved({ crewId, crewName: crew.name, actorMemberId: auth.session.member.id });
    });
  }

  return jsonOk({ approvalStatus: patch.approval_status ?? crew.approval_status });
}
