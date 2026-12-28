import { after } from "next/server";

import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { clearSessionCookie, isApprovedMember, isCrewAdmin, isPlatformAdmin, resolveManagedCrew } from "@/lib/auth";
import {
  addCrewMembership,
  countApprovedCrewMembers,
  getCrewMembership,
  listMembershipsForMember,
  MAX_CREWS_ERROR,
} from "@/lib/crew-memberships";
import { evaluateCrewApproval } from "@/lib/crew-limit";
import { CREW_APPROVAL_THRESHOLD } from "@/lib/plans";
import { notifyCrewApproved, notifyCrewJoinDecision } from "@/lib/social";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/** 개설 승인 게이트 — 정식 승인 크루원이 10명에 도달하면 개설 대기 크루를 자동 승인 */
async function maybeAutoApproveCrew(crewId: string, plan: string): Promise<boolean> {
  const db = getDb();
  const { data: crewData } = await db.from("crews").select("approval_status").eq("id", crewId).maybeSingle();
  if (!crewData || ((crewData as { approval_status?: string | null }).approval_status ?? "approved") !== "pending") {
    return false;
  }
  const count = await countApprovedCrewMembers(crewId);
  if (count < CREW_APPROVAL_THRESHOLD) return false;
  const { error } = await db
    .from("crews")
    .update({ approval_status: "approved", updated_at: new Date().toISOString() })
    .eq("id", crewId)
    .eq("approval_status", "pending");
  if (error) return false;
  await db.from("crew_subscription_events").insert({
    crew_id: crewId,
    event_type: "status_changed",
    plan,
    note: `승인 크루원 ${count}명 도달 — 개설 자동 승인`,
  });
  return true;
}

/**
 * 가입 신청 처리
 *  · 크루장·운영진: action = approve | reject, kind = member | application, id
 *  · 신청자 본인: action = cancel (다른 크루 신청 취소) | cancel-signup (내 승인 대기 가입 취소)
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const { member, crew } = auth.session;
  const body = await readJsonBody(request);
  const action = str(body.action);
  const kind = str(body.kind);
  const id = str(body.id);
  const db = getDb();

  if (action === "cancel") {
    if (!id) return jsonError("취소할 신청을 찾을 수 없습니다.");
    const { data: app } = await db
      .from("crew_join_applications")
      .select("id")
      .eq("id", id)
      .eq("member_id", member.id)
      .eq("status", "pending")
      .maybeSingle();
    if (!app) return jsonError("취소할 수 있는 대기 중 신청이 없습니다.", 404);
    const { error } = await db.from("crew_join_applications").delete().eq("id", id).eq("member_id", member.id);
    if (error) return jsonError(error.message, 500);
    return jsonOk({ cancelled: true });
  }

  if (action === "cancel-signup") {
    if (member.join_status !== "pending") {
      return jsonError("승인 대기 중인 가입 신청만 취소할 수 있습니다.");
    }
    await db.from("crew_sessions").delete().eq("member_id", member.id);
    const { error } = await db.from("crew_members").delete().eq("id", member.id);
    if (error) return jsonError(error.message, 500);
    const response = jsonOk({ cancelled: true, loggedOut: true });
    clearSessionCookie(response);
    return response;
  }

  // 본문에 crewId 가 있으면 그 크루(운영자 콘솔의 다른 크루) 기준 — 플랫폼 총관리자는 미소속 크루도 가능
  const requestedCrewId = str(body.crewId);
  const managed = requestedCrewId ? await resolveManagedCrew(auth.session, requestedCrewId) : null;
  if (requestedCrewId && !managed) return jsonError("소속 크루가 없습니다.", 403);
  const actorCrew = managed?.crew ?? crew;
  const actorMember = managed?.member ?? member;
  if (
    !actorCrew ||
    !isApprovedMember(actorMember) ||
    !(isCrewAdmin(actorMember) || isPlatformAdmin(member))
  ) {
    return jsonError("크루장·운영진만 가입 신청을 처리할 수 있습니다.", 403);
  }
  if ((action !== "approve" && action !== "reject") || (kind !== "member" && kind !== "application") || !id) {
    return jsonError("처리할 가입 신청을 확인해 주세요.");
  }
  const nextStatus = action === "approve" ? "approved" : "rejected";
  const nowIso = new Date().toISOString();

  if (kind === "member") {
    // 크루 코드로 새로 가입 신청한 승인 대기 계정
    const { data: target } = await db
      .from("crew_members")
      .select("id, name, crew_id, join_status")
      .eq("id", id)
      .eq("crew_id", actorCrew.id)
      .maybeSingle();
    if (!target) return jsonError("가입 신청을 찾을 수 없습니다.", 404);
    if ((target as { join_status?: string }).join_status !== "pending") {
      return jsonError("이미 처리된 가입 신청입니다.", 409);
    }
    // 승인 한도 — 실제 가입(승인)된 크루만 센다(대기 중인 신청·pending 행·이 크루 자신은 제외)
    if (nextStatus === "approved") {
      const approvalCheck = evaluateCrewApproval({
        memberships: await listMembershipsForMember(id),
        targetCrewId: actorCrew.id,
      });
      if (!approvalCheck.allowed) return jsonError(approvalCheck.error ?? MAX_CREWS_ERROR, 409);
    }
    const { error } = await db
      .from("crew_members")
      .update({ join_status: nextStatus, updated_at: nowIso })
      .eq("id", id)
      .eq("crew_id", actorCrew.id)
      .eq("join_status", "pending");
    if (error) return jsonError(error.message, 500);
    // 신청자 본인에게 승인/거절 알림 (join 카테고리 · 인앱 + 웹 푸시 · 비차단)
    after(async () => {
      await notifyCrewJoinDecision({
        crewId: actorCrew.id,
        crewName: actorCrew.name,
        applicantMemberId: id,
        approved: nextStatus === "approved",
        actorMemberId: actorMember.id,
      });
    });
    const autoApprovedCrew = nextStatus === "approved" ? await maybeAutoApproveCrew(actorCrew.id, actorCrew.plan) : false;
    if (autoApprovedCrew) {
      after(async () => {
        await notifyCrewApproved({ crewId: actorCrew.id, crewName: actorCrew.name });
      });
    }
    return jsonOk({ status: nextStatus, autoApprovedCrew });
  }

  // 다른 크루에서 코드로 추가 가입 신청한 경우
  const { data: app } = await db
    .from("crew_join_applications")
    .select("id, member_id, status")
    .eq("id", id)
    .eq("crew_id", actorCrew.id)
    .maybeSingle();
  if (!app) return jsonError("가입 신청을 찾을 수 없습니다.", 404);
  const appRow = app as { id: string; member_id: string; status: string };
  if (appRow.status !== "pending") return jsonError("이미 처리된 가입 신청입니다.", 409);

  if (nextStatus === "rejected") {
    const { error } = await db
      .from("crew_join_applications")
      .update({ status: "rejected", decided_at: nowIso, decided_by: actorMember.id })
      .eq("id", id);
    if (error) return jsonError(error.message, 500);
    after(async () => {
      await notifyCrewJoinDecision({
        crewId: actorCrew.id,
        crewName: actorCrew.name,
        applicantMemberId: appRow.member_id,
        approved: false,
        actorMemberId: actorMember.id,
      });
    });
    return jsonOk({ status: "rejected", autoApprovedCrew: false });
  }

  // 승인 → 신청자에게 이 크루 소속(crew_memberships)을 추가한다 (최대 2개 크루)
  //  · 기존처럼 주 크루(crew_members.crew_id)를 옧기지 않는다 — 2번째 크루로 가입된다.
  const { data: applicant } = await db
    .from("crew_members")
    .select("id")
    .eq("id", appRow.member_id)
    .maybeSingle();
  if (!applicant) return jsonError("신청자 계정을 찾을 수 없습니다.", 404);

  const already = await getCrewMembership(appRow.member_id, actorCrew.id);
  if (!already) {
    // 승인 한도 — 실제 가입(승인)된 크루만 센다.
    //  · 승인 대기 중인 다른 추가 크루 신청(crew_join_applications.pending)과 이 신청 자신은 세지 않는다.
    const approvalCheck = evaluateCrewApproval({
      memberships: await listMembershipsForMember(appRow.member_id),
      targetCrewId: actorCrew.id,
    });
    if (!approvalCheck.allowed) {
      return jsonError(approvalCheck.error ?? MAX_CREWS_ERROR, 409);
    }
    const added = await addCrewMembership({
      memberId: appRow.member_id,
      crewId: actorCrew.id,
      role: "member",
      joinStatus: "approved",
    });
    if (!added.ok) return jsonError(added.error, added.limitReached ? 409 : 500);
  }
  const { error: appError } = await db
    .from("crew_join_applications")
    .update({ status: "approved", decided_at: nowIso, decided_by: actorMember.id })
    .eq("id", id);
  if (appError) return jsonError(appError.message, 500);
  const autoApprovedCrew = await maybeAutoApproveCrew(actorCrew.id, actorCrew.plan);
  after(async () => {
    await notifyCrewJoinDecision({
      crewId: actorCrew.id,
      crewName: actorCrew.name,
      applicantMemberId: appRow.member_id,
      approved: true,
      actorMemberId: actorMember.id,
    });
    if (autoApprovedCrew) {
      await notifyCrewApproved({ crewId: actorCrew.id, crewName: actorCrew.name });
    }
  });
  return jsonOk({ status: "approved", autoApprovedCrew });
}
