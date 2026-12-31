import { after } from "next/server";

import { jsonError, jsonOk, readJsonBody, str } from "@/lib/api";
import { getSession, sessionMemberForCrew } from "@/lib/auth";
import {
  deleteTrainingPlace,
  deleteTrainingSnapshot,
  isCrewManager,
  loadTrainingWeekBundle,
  saveRegularRunSchedule,
  saveRegularRunWeekOverride,
  saveTrainingPlace,
  saveTrainingTemplate,
  saveTrainingWeek,
  skipRegularRunWeek,
  staffAddTrainingSignup,
  staffRemoveTrainingSignup,
  toggleTrainingAttendance,
  toggleTrainingSignup,
  toggleTrainingSignupByDate,
  updateTrainingPlace,
} from "@/lib/crew-training-data";
import { getCrewApprovedMemberIds, notifyMembers } from "@/lib/social";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";

export const dynamic = "force-dynamic";

async function requireCrewSession(crewId: string) {
  const session = await getSession();
  if (!session) return { error: jsonError("로그인이 필요합니다.", 401) } as const;
  // 다중 크루 — 활성 크루와 무관하게 '이 크루의 승인 소속'이면 이용 가능 (그 크루 기준 역할·팀으로 덮어쓴 회원 행)
  const scoped = crewId ? sessionMemberForCrew(session, crewId) : null;
  if (!crewId || !scoped || (scoped.membership.joinStatus ?? "approved") !== "approved") {
    return { error: jsonError("이 크루의 크루원만 이용할 수 있습니다.", 403) } as const;
  }
  return { session, crew: scoped.membership.crew, member: scoped.member } as const;
}

async function resolveCrew(crewId: string): Promise<CrewRow | null> {
  const db = getDb();
  const { data } = await db.from("crews").select("*").eq("id", crewId).maybeSingle();
  return (data as CrewRow | null) ?? null;
}

/** 주간 훈련표 주차 묶음 조회 — 크루 내부 전용(해당 크루원만) */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const crewId = (url.searchParams.get("crewId") ?? "").trim();
  const week = url.searchParams.get("week");
  const auth = await requireCrewSession(crewId);
  if ("error" in auth) return auth.error;

  const crew = await resolveCrew(crewId);
  if (!crew) return jsonError("크루를 찾을 수 없습니다.", 404);

  const bundle = await loadTrainingWeekBundle(crew, auth.member, week);
  return jsonOk({ bundle });
}

export async function POST(request: Request) {
  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const action = str(body.action);
  const auth = await requireCrewSession(crewId);
  if ("error" in auth) return auth.error;
  const { member } = auth;

  const crew = await resolveCrew(crewId);
  if (!crew) return jsonError("크루를 찾을 수 없습니다.", 404);

  const weekParam = str(body.weekStart) || null;
  const managerOnlyActions = new Set([
    "save-week",
    "save-place",
    "update-place",
    "delete-place",
    "save-template",
    "delete-snapshot",
    "save-regular-run",
    "save-regular-run-week",
    "skip-regular-run-week",
    "staff-add-signup",
    "staff-remove-signup",
    "toggle-attendance",
  ]);
  if (managerOnlyActions.has(action) && !isCrewManager(member)) {
    return jsonError("크루장·운영진만 훈련표를 수정할 수 있습니다.", 403);
  }

  switch (action) {
    case "save-week": {
      const result = await saveTrainingWeek(crewId, member, weekParam, body.days);
      if (!result.ok) return jsonError(result.error);
      // 주간 훈련표 등록·수정 — 크루 승인 크루원 전체에게 (작성자 제외 · training ON/OFF 필터 · 인앱+웹 푸시)
      after(async () => {
        const memberIds = await getCrewApprovedMemberIds(crewId);
        await notifyMembers({
          memberIds,
          category: "training",
          type: "crew_training",
          title: `🏃 '${crew.name}' 주간 훈련표가 업데이트됐어요`,
          body: `${result.weekStart} 주간 훈련표를 확인해 보세요.`,
          linkUrl: `/crews/${crewId}/training`,
          actorMemberId: member.id,
          pushTag: `crew_training:${crewId}:${result.weekStart}`,
        });
      });
      const bundle = await loadTrainingWeekBundle(crew, member, result.weekStart);
      return jsonOk({ bundle });
    }
    case "toggle-signup": {
      const dayId = str(body.dayId);
      const scheduleDate = str(body.scheduleDate);
      if (!dayId && !scheduleDate) return jsonError("훈련 일정을 선택해 주세요.");
      // dayId 없이 날짜로 누르는 경우 = 매주 정기런 가상 전개 날 (서버가 그 날짜 행을 처음 만들어 참여시킨다)
      const result = dayId
        ? await toggleTrainingSignup(crewId, member, dayId)
        : await toggleTrainingSignupByDate(crewId, member, scheduleDate);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({
        signedUp: result.signedUp,
        signupCount: result.signupCount,
        signups: result.signups,
        ...("dayId" in result ? { dayId: result.dayId } : {}),
      });
    }
    case "save-regular-run": {
      // 매주 정기런 고정 설정(요일 복수 선택 · 시간 · 장소 · 정기런 이름 · 메모 · 매주 같은 훈련 반복)
      const result = await saveRegularRunSchedule(crewId, member, body.schedule);
      if (!result.ok) return jsonError(result.error);
      const bundle = await loadTrainingWeekBundle(crew, member, weekParam);
      return jsonOk({ bundle, regularRun: result.schedule });
    }
    case "save-regular-run-week": {
      // 이번 주만 정기런 수정 — 그 날짜에만 실제 정기런 행을 저장 (매주 반복 설정은 그대로)
      const scheduleDate = str(body.scheduleDate);
      const result = await saveRegularRunWeekOverride(crewId, member, scheduleDate, {
        training_summary: str(body.training_summary),
        training_time: str(body.training_time) || null,
        target_distance: str(body.target_distance),
        target_pace: str(body.target_pace),
        location_label: str(body.location_label),
      });
      if (!result.ok) return jsonError(result.error);
      const bundle = await loadTrainingWeekBundle(crew, member, weekParam);
      return jsonOk({ bundle });
    }
    case "skip-regular-run-week": {
      // 이번 주만 휴런 — 그 날짜 하루만 매주 정기런을 건너뛴다 (skip:false 면 휴런 취소)
      const scheduleDate = str(body.scheduleDate);
      const result = await skipRegularRunWeek(crewId, member, scheduleDate, body.skip !== false);
      if (!result.ok) return jsonError(result.error);
      const bundle = await loadTrainingWeekBundle(crew, member, weekParam);
      return jsonOk({ bundle });
    }
    case "staff-add-signup": {
      const dayId = str(body.dayId);
      const targetMemberId = str(body.memberId);
      if (!dayId || !targetMemberId) return jsonError("추가할 크루원을 선택해 주세요.");
      const result = await staffAddTrainingSignup(crewId, member, dayId, targetMemberId);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({
        alreadySignedUp: result.alreadySignedUp,
        signupCount: result.signupCount,
        signups: result.signups,
      });
    }
    case "staff-remove-signup": {
      const dayId = str(body.dayId);
      const targetMemberId = str(body.memberId);
      if (!dayId || !targetMemberId) return jsonError("삭제할 크루원을 선택해 주세요.");
      const result = await staffRemoveTrainingSignup(crewId, member, dayId, targetMemberId);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({ signupCount: result.signupCount, signups: result.signups });
    }
    case "toggle-attendance": {
      const dayId = str(body.dayId);
      const targetMemberId = str(body.memberId);
      if (!dayId || !targetMemberId) return jsonError("출석을 인정할 크루원을 선택해 주세요.");
      const result = await toggleTrainingAttendance(crewId, member, dayId, targetMemberId);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({ attended: result.attended, attendedMemberIds: result.attendedMemberIds });
    }
    case "save-place": {
      const result = await saveTrainingPlace(crewId, member, {
        location_label: str(body.location_label),
        map_url: str(body.map_url),
      });
      if (!result.ok) return jsonError(result.error);
      const bundle = await loadTrainingWeekBundle(crew, member, weekParam);
      return jsonOk({
        place: result.place,
        duplicate: result.duplicate,
        updated: result.updated,
        bundle,
      });
    }
    case "update-place": {
      const placeId = str(body.placeId);
      if (!placeId) return jsonError("수정할 장소를 선택해 주세요.");
      const result = await updateTrainingPlace(crewId, member, placeId, {
        location_label: str(body.location_label),
        map_url: str(body.map_url),
      });
      if (!result.ok) return jsonError(result.error);
      const bundle = await loadTrainingWeekBundle(crew, member, weekParam);
      return jsonOk({ place: result.place, bundle });
    }
    case "delete-place": {
      const placeId = str(body.placeId);
      if (!placeId) return jsonError("삭제할 장소를 선택해 주세요.");
      const result = await deleteTrainingPlace(crewId, member, placeId);
      if (!result.ok) return jsonError(result.error);
      const bundle = await loadTrainingWeekBundle(crew, member, weekParam);
      return jsonOk({ bundle });
    }
    case "save-template": {
      const result = await saveTrainingTemplate(crewId, member, str(body.name), body.days);
      if (!result.ok) return jsonError(result.error);
      const bundle = await loadTrainingWeekBundle(crew, member, weekParam);
      return jsonOk({ snapshot: result.snapshot, bundle });
    }
    case "delete-snapshot": {
      const snapshotId = str(body.snapshotId);
      if (!snapshotId) return jsonError("삭제할 저장 항목을 선택해 주세요.");
      const result = await deleteTrainingSnapshot(crewId, member, snapshotId);
      if (!result.ok) return jsonError(result.error);
      const bundle = await loadTrainingWeekBundle(crew, member, weekParam);
      return jsonOk({ bundle });
    }
    default:
      return jsonError("알 수 없는 요청입니다.");
  }
}
