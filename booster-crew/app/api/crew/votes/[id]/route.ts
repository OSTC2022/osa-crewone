import { revalidatePath } from "next/cache";

import { jsonError, jsonOk, readJsonBody, requireSession, scopedApprovedMember, str } from "@/lib/api";
import { isCrewAdmin, isPlatformAdmin } from "@/lib/auth";
import { detachPollFromOptions, parseCrewEventOptionsMap, withCrewEventOptions } from "@/lib/crew-event-options";
import { loadCrewVotes } from "@/lib/crew-votes-server";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

type VoteRow = {
  id: string;
  crew_id: string;
  created_by: string | null;
  closed_at: string | null;
};

/**
 * 크루방 투표 마감/다시 열기/삭제 — 작성자 본인 또는 크루장·운영진·플랫폼 관리자만
 *  · PATCH  /api/crew/votes/{id}  { crewId, action: 'close' | 'reopen' }
 *      - close  : closed_at = 지금(수동 마감, 결과 고정)
 *      - reopen : closed_at · closes_at 비움(다시 투표 가능)
 *  · DELETE /api/crew/votes/{id}  { crewId }  → 투표·선택지·응답 모두 삭제
 */
export async function PATCH(request: Request, { params }: RouteContext) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const { id } = await params;
  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const action = str(body.action);
  if (action !== "close" && action !== "reopen") {
    return jsonError("처리할 동작이 올바르지 않습니다.", 400);
  }
  const member = scopedApprovedMember(auth.session, crewId);
  if (!member) return jsonError("이 크루의 크루원만 투표를 관리할 수 있습니다.", 403);

  const db = getDb();
  const { data: voteData, error: fetchErr } = await db
    .from("crew_votes")
    .select("id, crew_id, created_by, closed_at")
    .eq("id", id)
    .eq("crew_id", crewId)
    .maybeSingle();
  if (fetchErr) {
    console.error("[crew/votes] fetch", fetchErr.message);
    return jsonError("투표를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }
  const vote = voteData as VoteRow | null;
  if (!vote) return jsonError("투표를 찾을 수 없습니다.", 404);

  const canManage = vote.created_by === member.id || isCrewAdmin(member) || isPlatformAdmin(member);
  if (!canManage) {
    return jsonError("투표를 만든 사람 또는 크루장·운영진만 마감·삭제할 수 있습니다.", 403);
  }

  const nowIso = new Date().toISOString();
  const update =
    action === "close"
      ? { closed_at: nowIso, updated_at: nowIso }
      : { closed_at: null, closes_at: null, updated_at: nowIso };
  const { error: updateErr } = await db.from("crew_votes").update(update).eq("id", id).eq("crew_id", crewId);
  if (updateErr) {
    console.error("[crew/votes] update", updateErr.message);
    return jsonError(
      action === "close" ? "투표를 마감하지 못했습니다. 잠시 후 다시 시도해 주세요." : "투표를 다시 열지 못했습니다. 잠시 후 다시 시도해 주세요.",
      500,
    );
  }

  const votes = await loadCrewVotes(crewId, member.id, {
    isCrewAdmin: isCrewAdmin(member) || isPlatformAdmin(member),
  });
  revalidatePath(`/crews/${crewId}/votes`);
  return jsonOk({ votes });
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const { id } = await params;
  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const member = scopedApprovedMember(auth.session, crewId);
  if (!member) return jsonError("이 크루의 크루원만 투표를 삭제할 수 있습니다.", 403);

  const db = getDb();
  const { data: voteData, error: fetchErr } = await db
    .from("crew_votes")
    .select("id, crew_id, created_by, closed_at")
    .eq("id", id)
    .eq("crew_id", crewId)
    .maybeSingle();
  if (fetchErr) {
    console.error("[crew/votes] fetch delete", fetchErr.message);
    return jsonError("투표를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }
  const vote = voteData as VoteRow | null;
  if (!vote) return jsonError("삭제할 투표를 찾을 수 없습니다.", 404);

  const canManage = vote.created_by === member.id || isCrewAdmin(member) || isPlatformAdmin(member);
  if (!canManage) {
    return jsonError("투표를 만든 사람 또는 크루장·운영진만 삭제할 수 있습니다.", 403);
  }

  const { error: delErr } = await db.from("crew_votes").delete().eq("id", id).eq("crew_id", crewId);
  if (delErr) {
    console.error("[crew/votes] delete", delErr.message);
    return jsonError("투표를 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }

  // 캘린더 일정에 연결된 투표였으면 일정↔투표 연결을 끊는다(일정의 참여 버튼 설정은 유지 · crews.card_customization)
  const { data: crewRow } = await db
    .from("crews")
    .select("card_customization")
    .eq("id", crewId)
    .maybeSingle();
  const crewCustomization = (crewRow as { card_customization?: unknown } | null)?.card_customization;
  const eventOptions = parseCrewEventOptionsMap(crewCustomization);
  if (Object.values(eventOptions).some((opt) => opt.pollId === id)) {
    const { error: detachErr } = await db
      .from("crews")
      .update({
        card_customization: withCrewEventOptions(crewCustomization, detachPollFromOptions(eventOptions, id)),
        updated_at: new Date().toISOString(),
      })
      .eq("id", crewId);
    if (detachErr) console.error("[crew/votes] detach event poll", detachErr.message);
  }

  const votes = await loadCrewVotes(crewId, member.id, {
    isCrewAdmin: isCrewAdmin(member) || isPlatformAdmin(member),
  });
  revalidatePath(`/crews/${crewId}/votes`);
  return jsonOk({ deletedId: id, votes });
}
