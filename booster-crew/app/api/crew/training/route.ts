import { after } from "next/server";

import { jsonError, jsonOk, readJsonBody, str } from "@/lib/api";
import { getSession, resolveManagedCrew } from "@/lib/auth";
import { assessTrainingActionAccess } from "@/lib/crew-attendance-sync";
import {
  deleteTrainingPlace,
  deleteTrainingSnapshot,
  loadTrainingWeekBundle,
  saveRegularRunSchedule,
  saveRegularRunWeekOverride,
  saveTrainingPlace,
  saveTrainingPreset,
  saveTrainingTemplate,
  saveTrainingWeek,
  skipRegularRunWeek,
  staffAddTrainingSignup,
  staffRemoveTrainingSignup,
  toggleDateAttendance,
  toggleEventAttendance,
  toggleEventRegularRunSignup,
  toggleTrainingAttendance,
  toggleTrainingSignup,
  toggleTrainingSignupByDate,
  updateTrainingPlace,
} from "@/lib/crew-training-data";
import { getCrewApprovedMemberIds, notifyMembers } from "@/lib/social";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";

async function requireCrewSession(crewId: string) {
  const session = await getSession();
  if (!session) return { error: jsonError("로그인이 필요합니다.", 401) } as const;
  // 다중 크루 — 활성 크루와 무관하게 '이 크루의 승인 소속'이면 이용 가능 (그 크루 기준 역할·팀으로 덮어쓴 회원 행)
  //  · 플랫폼 총관리자는 소속이 아닌 크루도 resolveManagedCrew 로 열어 본다
  const managed = crewId ? await resolveManagedCrew(session, crewId) : null;
  if (!crewId || !managed) {
    return { error: jsonError("이 크루의 크루원만 이용할 수 있습니다.", 403) } as const;
  }
  return { session, crew: managed.crew, member: managed.member } as const;
}

/**
 * 요청 접근 판정 — 401(로그인 안 함) · 403(다른 크루·일반 크루원의 운영진 전용 액션) · 400(모르는 액션).
 *  · 판정 규칙은 lib/crew-attendance-sync.ts 의 assessTrainingActionAccess 하나로 통일 (단위 테스트와 같은 기준).
 *  · 회원의 crew_id·crew_role 은 요청한 크루 기준으로 덮어쓴 세션 회원(sessionMemberForCrew)에서만 읽는다 — 다른 크루 권한으로 이 크루를 건드릴 수 없다.
 */
async function authorizeCrewAction(crewId: string, action: string) {
  const session = await getSession();
  // 이 크루의 승인 크루원이면 그 크루 기준 역할·팀이 담긴 회원 행 · 플랫폼 총관리자는 소속이 아닌 크루도 열린다
  const managed = session && crewId ? await resolveManagedCrew(session, crewId) : null;
  const access = assessTrainingActionAccess({
    hasSession: Boolean(session),
    member: managed?.member ?? null,
    crewId,
    action,
  });
  if (!access.ok) return { error: jsonError(access.error, access.status) } as const;
  return { session, crew: managed!.crew, member: managed!.member, manager: access.manager } as const;
}

async function resolveCrew(crewId: string): Promise<CrewRow | null> {
  const db = getDb();
  const { data } = await db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("id", crewId).maybeSingle();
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
  // 접근 판정 — 401/403/400 (운영진 전용 액션은 managerOnly, 판정 기준은 lib/crew-attendance-sync.ts)
  const auth = await authorizeCrewAction(crewId, action);
  if ("error" in auth) return auth.error;
  const { member } = auth;

  const crew = await resolveCrew(crewId);
  if (!crew) return jsonError("크루를 찾을 수 없습니다.", 404);

  const weekParam = str(body.weekStart) || null;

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
        ...("attendedMemberIds" in result ? { attendedMemberIds: result.attendedMemberIds } : {}),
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
        ...(Object.prototype.hasOwnProperty.call(body, "map_url") ? { map_url: str(body.map_url) } : {}),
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
    case "toggle-event-signup": {
      // 캘린더 정기런 일정(crew_events.is_regular_run)에서 바로 참여/취소 — 그 날짜 훈련표 정기런 행으로 이어 자동 출석
      const eventId = str(body.eventId);
      const occurrenceDate = str(body.occurrenceDate);
      if (!eventId || !occurrenceDate) return jsonError("참여할 정기런 일정을 선택해 주세요.");
      const result = await toggleEventRegularRunSignup(crewId, member, eventId, occurrenceDate);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({
        dayId: result.dayId,
        signedUp: result.signedUp,
        signupCount: result.signupCount,
        signups: result.signups,
        attendedMemberIds: result.attendedMemberIds,
      });
    }
    case "toggle-event-attendance": {
      const eventId = str(body.eventId);
      const occurrenceDate = str(body.occurrenceDate);
      const targetMemberId = str(body.memberId);
      if (!eventId || !occurrenceDate || !targetMemberId) return jsonError("출석을 인정할 크루원을 선택해 주세요.");
      const result = await toggleEventAttendance(crewId, member, eventId, occurrenceDate, targetMemberId);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({ dayId: result.dayId, attended: result.attended, attendedMemberIds: result.attendedMemberIds });
    }
    case "toggle-date-attendance": {
      // 멤버 탭 날짜 선택기 — 선택한 날짜(YYYY-MM-DD)에 크루원 출석 추가/제외 (운영진 전용 · authorizeCrewAction 판정)
      const date = str(body.date);
      const targetMemberId = str(body.memberId);
      if (!date || !targetMemberId) return jsonError("출석을 인정할 크루원을 선택해 주세요.");
      const result = await toggleDateAttendance(crewId, member, date, targetMemberId);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({ dayId: result.dayId, attended: result.attended, attendedMemberIds: result.attendedMemberIds });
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
        attendedMemberIds: result.attendedMemberIds,
      });
    }
    case "staff-remove-signup": {
      const dayId = str(body.dayId);
      const targetMemberId = str(body.memberId);
      if (!dayId || !targetMemberId) return jsonError("삭제할 크루원을 선택해 주세요.");
      const result = await staffRemoveTrainingSignup(crewId, member, dayId, targetMemberId);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({
        signupCount: result.signupCount,
        signups: result.signups,
        attendedMemberIds: result.attendedMemberIds,
      });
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
    case "save-preset": {
      // 훈련 프리셋(내용·스케줄) 저장 · 덮어쓰기 — 주간 훈련 하루(day) · 정기런(regular)
      const result = await saveTrainingPreset(crewId, member, {
        presetId: str(body.presetId) || undefined,
        name: str(body.name),
        kind: str(body.kind) === "regular" ? "regular" : "day",
        title: str(body.title),
        training_summary: str(body.training_summary),
        training_time: str(body.training_time) || null,
        target_distance: str(body.target_distance),
        target_pace: str(body.target_pace),
        location_label: str(body.location_label),
        map_url: str(body.map_url),
        memo: str(body.memo),
        repeat_training: body.repeat_training === true,
      });
      if (!result.ok) return jsonError(result.error);
      const bundle = await loadTrainingWeekBundle(crew, member, weekParam);
      return jsonOk({ preset: result.preset, overwritten: result.overwritten, bundle });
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
