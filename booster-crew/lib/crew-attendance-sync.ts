/**
 * 크루원(CrewOne) — 정기런 참여 ↔ 출석 인정 공용 순수 규칙 (DB·next import 없음)
 *
 *  · 훈련표 · 크루 캘린더 · 출석체크 탭이 모두 crew_attendance_records(status='attended') 를
 *    단일 집계 소스로 쓰도록, 참여 신청 → 자동 출석 / 참여 취소 → 자동 출석 제거 /
 *    운영진 수동 출석 추가·제외 의사결정을 이 모듈 한곳에 모은다.
 *  · 서버(lib/crew-training-data.ts · /api/crew/training) · 클라이언트 컴포넌트 · 단위 테스트가 함께 쓴다.
 *
 *  규칙 요약
 *   1) 정기런(is_regular_run=true)에 참여 신청하면 그 날짜 출석을 자동 인정한다(source='rsvp', status='attended').
 *      - 이미 출석/결석 기록이 있으면 건드리지 않는다 — 운영진이 '출석 제외'한 크루원이 참여 버튼 때문에 되살아나지 않게.
 *   2) 참여 취소하면 '자동 인정(source=rsvp · status=attended)' 기록만 지운다 — 운영진이 손으로 넣거나 뺀 기록(source=manual)은 유지.
 *   3) 크루장·운영진은 참여 신청을 안 누른 크루원도 '출석 추가'(attended·manual), 안 온 크루원은 '출석 제외'(absent·manual) 할 수 있다.
 *   4) 모든 기록은 crew_id 로 격리한다 — 다른 크루의 일정·회원·기록은 절대 섞이지 않는다.
 *   5) 출석률(월별·분기별 통계) · 출석 랭킹 · 이달 출석 지표 · 출석 뱃지가 모두 같은 레코드를 읽으므로
 *      참여/취소/수동 추가·제외가 한 번에 함께 반영된다.
 */

export const ATTENDANCE_STATUS_ATTENDED = "attended" as const;
export const ATTENDANCE_STATUS_ABSENT = "absent" as const;
export const ATTENDANCE_SOURCE_RSVP = "rsvp" as const;
export const ATTENDANCE_SOURCE_MANUAL = "manual" as const;

export type AttendanceStatusValue = "attended" | "absent";
export type AttendanceSourceValue = "manual" | "rsvp";

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/* ─────────────────────────── 1) 접근 권한 (401 / 403 / 400) ─────────────────────────── */

/** 크루장·운영진만 할 수 있는 훈련표/출석 액션 */
export const TRAINING_MANAGER_ACTIONS = [
  "save-week",
  "save-place",
  "update-place",
  "delete-place",
  "save-template",
  "save-preset",
  "delete-snapshot",
  "save-regular-run",
  "save-regular-run-week",
  "skip-regular-run-week",
  "staff-add-signup",
  "staff-remove-signup",
  "toggle-attendance",
  "toggle-event-attendance",
  "toggle-date-attendance",
] as const;

/** 로그인한 이 크루의 승인 크루원이면 누구나 할 수 있는 액션 */
export const TRAINING_SELF_ACTIONS = ["toggle-signup", "toggle-event-signup"] as const;

export type TrainingAccessMember = {
  id?: string | null;
  crew_id?: string | null;
  crew_role?: string | null;
  /** 플랫폼 총관리자면 'admin' — 크루 역할과 무관하게 운영진 전용 액션 허용 */
  platform_role?: string | null;
  join_status?: string | null;
};

export type TrainingActionAccess =
  | { ok: true; manager: boolean }
  | { ok: false; status: 401 | 403 | 400; error: string };

export function isManagerRole(role: string | null | undefined): boolean {
  return role === "owner" || role === "manager";
}

/** 크루장·운영진·플랫폼 총관리자 — 운영진 전용 액션 허용 기준 (플랫폼 총관리자는 모든 크루에서 허용) */
export function canManageCrewRole(
  member: { crew_role?: string | null; platform_role?: string | null } | null | undefined,
): boolean {
  return isManagerRole(member?.crew_role) || member?.platform_role === "admin";
}

/**
 * /api/crew/training 요청 접근 판정.
 *  · 로그인 안 함                        → 401 "로그인이 필요합니다."
 *  · 이 크루의 승인 크루원이 아님        → 403 "이 크루의 크루원만 이용할 수 있습니다."
 *  · 운영진 전용 액션을 일반 크루원이 요청 → 403 "크루장·운영진만 훈련표를 수정할 수 있습니다."
 *  · 모르는 액션                         → 400 "알 수 없는 요청입니다."
 */
export function assessTrainingActionAccess(input: {
  hasSession: boolean;
  /** sessionMemberForCrew 로 그 크루 기준으로 덮어쓴 회원 (승인 크루원이 아니면 null) */
  member: TrainingAccessMember | null | undefined;
  crewId: string | null | undefined;
  action: string;
}): TrainingActionAccess {
  if (!input.hasSession) return { ok: false, status: 401, error: "로그인이 필요합니다." };
  const crewId = String(input.crewId ?? "").trim();
  const member = input.member ?? null;
  const approved = Boolean(
    member &&
      String(member.crew_id ?? "") === crewId &&
      String(member.join_status ?? "approved") === "approved" &&
      String(member.id ?? "").trim(),
  );
  if (!crewId || !approved) {
    return { ok: false, status: 403, error: "이 크루의 크루원만 이용할 수 있습니다." };
  }
  const manager = canManageCrewRole(member);
  const action = String(input.action ?? "").trim();
  if ((TRAINING_MANAGER_ACTIONS as readonly string[]).includes(action)) {
    if (!manager) return { ok: false, status: 403, error: "크루장·운영진만 훈련표를 수정할 수 있습니다." };
    return { ok: true, manager: true };
  }
  if ((TRAINING_SELF_ACTIONS as readonly string[]).includes(action)) {
    return { ok: true, manager };
  }
  return { ok: false, status: 400, error: "알 수 없는 요청입니다." };
}

/* ─────────────────────────── 2) 참여 신청 → 자동 출석 ─────────────────────────── */

export type AutoAttendanceRecord = {
  crew_id: string;
  schedule_id: string;
  member_id: string;
  status: "attended";
  attended_date: string;
  source: "rsvp";
  approved_by: null;
  approved_at: string;
};

export type AutoAttendancePlan =
  | { kind: "insert"; record: AutoAttendanceRecord }
  | { kind: "none"; reason: "not-regular-run" | "crew-mismatch" | "already-recorded" };

/**
 * 정기런 참여 신청 직후 자동 출석 인정 계획.
 *  · 정기런이 아니거나 다른 크루 일정이면 아무것도 하지 않는다
 *  · 이미 기록이 있으면(출석이든 운영진 결석 처리든) 그대로 둔다
 */
export function planAutoAttendanceOnSignup(input: {
  crewId: string;
  day: {
    id?: string | null;
    crew_id?: string | null;
    schedule_date?: string | null;
    is_regular_run?: boolean | null;
  } | null;
  memberId: string;
  existing: { id?: string | null; status?: string | null } | null;
  nowIso: string;
}): AutoAttendancePlan {
  const day = input.day;
  if (!day || day.is_regular_run !== true) return { kind: "none", reason: "not-regular-run" };
  const crewId = String(input.crewId ?? "").trim();
  const dayId = String(day.id ?? "").trim();
  const memberId = String(input.memberId ?? "").trim();
  if (!crewId || !dayId || !memberId || String(day.crew_id ?? "") !== crewId) {
    return { kind: "none", reason: "crew-mismatch" };
  }
  if (input.existing?.id) return { kind: "none", reason: "already-recorded" };
  const date = String(day.schedule_date ?? "").slice(0, 10);
  if (!DATE_KEY_RE.test(date)) return { kind: "none", reason: "crew-mismatch" };
  return {
    kind: "insert",
    record: {
      crew_id: crewId,
      schedule_id: dayId,
      member_id: memberId,
      status: "attended",
      attended_date: date,
      source: "rsvp",
      approved_by: null,
      approved_at: input.nowIso,
    },
  };
}

/* ─────────────────────────── 3) 본인 참여 취소 → 자동 출석 제거 ─────────────────────────── */

export type AttendanceRecordLike = {
  id?: string | null;
  crew_id?: string | null;
  schedule_id?: string | null;
  member_id?: string | null;
  status?: string | null;
  source?: string | null;
};

/**
 * 참여 취소 때 지워도 되는 기록인지 — '이 크루 · 이 일정 · 이 크루원'의 '자동 인정(rsvp · attended)'만 true.
 *  · 운영진이 수동으로 인정/제외한 기록(manual)은 본인 취소로 사라지지 않는다
 *  · 다른 크루 · 다른 일정 · 다른 회원의 기록은 절대 지우지 않는다
 */
export function canRemoveAttendanceOnSignupCancel(input: {
  record: AttendanceRecordLike | null | undefined;
  crewId: string;
  dayId: string;
  memberId: string;
}): boolean {
  const r = input.record;
  if (!r) return false;
  return (
    String(r.crew_id ?? "") === String(input.crewId ?? "") &&
    String(r.schedule_id ?? "") === String(input.dayId ?? "") &&
    String(r.member_id ?? "") === String(input.memberId ?? "") &&
    String(r.status ?? "") === ATTENDANCE_STATUS_ATTENDED &&
    String(r.source ?? "") === ATTENDANCE_SOURCE_RSVP
  );
}

/* ─────────────────────────── 4) 운영진 수동 출석 추가 / 제외 ─────────────────────────── */

export type ManagerAttendancePlan =
  | {
      kind: "update";
      id: string;
      /** 갱신 뒤 출석 인정 상태인지 */
      attended: boolean;
      patch: {
        status: AttendanceStatusValue;
        source: "manual";
        approved_by: string;
        approved_at: string;
      };
    }
  | {
      kind: "insert";
      attended: true;
      record: {
        crew_id: string;
        schedule_id: string;
        member_id: string;
        status: "attended";
        attended_date: string;
        source: "manual";
        approved_by: string;
        approved_at: string;
      };
    }
  | { kind: "error"; status: 400 | 403 | 404; error: string };

/**
 * 운영진 출석 인정/제외 토글 계획.
 *  · 출석 중이면 '출석 제외' → status 'absent' + source 'manual' (참여 신청이 남아 있어도 자동 출석이 다시 살아나지 않는다)
 *  · 결석 처리된 기록을 다시 누르면 '출석 추가' → status 'attended' + source 'manual'
 *  · 기록이 없으면 참여 신청을 안 누른 크루원도 새로 'attended · manual' 기록을 만든다
 */
export function planManagerAttendanceToggle(input: {
  crewId: string;
  actor: { id?: string | null; crew_id?: string | null; crew_role?: string | null; platform_role?: string | null } | null;
  day: {
    id?: string | null;
    crew_id?: string | null;
    schedule_date?: string | null;
    is_regular_run?: boolean | null;
  } | null;
  memberId: string;
  memberIsApproved: boolean;
  existing: { id?: string | null; status?: string | null } | null;
  nowIso: string;
}): ManagerAttendancePlan {
  const crewId = String(input.crewId ?? "").trim();
  const actor = input.actor;
  if (!canManageCrewRole(actor) || !actor?.id || String(actor.crew_id ?? "") !== crewId) {
    return { kind: "error", status: 403, error: "크루장·운영진만 출석을 인정할 수 있습니다." };
  }
  const day = input.day;
  if (!day || !day.id || String(day.crew_id ?? "") !== crewId) {
    return { kind: "error", status: 404, error: "훈련 일정을 찾을 수 없습니다." };
  }
  if (day.is_regular_run !== true) {
    return { kind: "error", status: 400, error: "정기런으로 설정된 일정에서만 출석을 인정할 수 있습니다." };
  }
  const memberId = String(input.memberId ?? "").trim();
  if (!memberId || !input.memberIsApproved) {
    return { kind: "error", status: 404, error: "크루원을 찾을 수 없습니다." };
  }
  if (input.existing?.id) {
    const attended = String(input.existing.status ?? "") !== ATTENDANCE_STATUS_ATTENDED;
    return {
      kind: "update",
      id: String(input.existing.id),
      attended,
      patch: {
        status: attended ? ATTENDANCE_STATUS_ATTENDED : ATTENDANCE_STATUS_ABSENT,
        source: ATTENDANCE_SOURCE_MANUAL,
        approved_by: String(actor.id),
        approved_at: input.nowIso,
      },
    };
  }
  const date = String(day.schedule_date ?? "").slice(0, 10);
  if (!DATE_KEY_RE.test(date)) {
    return { kind: "error", status: 404, error: "훈련 일정을 찾을 수 없습니다." };
  }
  return {
    kind: "insert",
    attended: true,
    record: {
      crew_id: crewId,
      schedule_id: String(day.id),
      member_id: memberId,
      status: ATTENDANCE_STATUS_ATTENDED,
      attended_date: date,
      source: ATTENDANCE_SOURCE_MANUAL,
      approved_by: String(actor.id),
      approved_at: input.nowIso,
    },
  };
}

/* ─────────────────────────── 5) 캘린더 · 체크리스트 표시 상태 ─────────────────────────── */

export type CalendarParticipationState = {
  /** 훈련표 정기런 행 id — 캘린더 정기런 일정에서 참여를 누르면 이 행으로 이어진다(없으면 null · 누를 때 생성) */
  dayId: string | null;
  signupCount: number;
  isSignedUp: boolean;
  signedUpMemberIds: string[];
  attendedMemberIds: string[];
  /** 출석 인정 인원 수 (attendedMemberIds.length) */
  attendedCount: number;
};

export type ParticipationSignupRow = {
  crew_id?: string | null;
  day_id?: string | null;
  member_id?: string | null;
};

export type ParticipationAttendanceRow = {
  crew_id?: string | null;
  schedule_id?: string | null;
  member_id?: string | null;
  status?: string | null;
};

/**
 * 캘린더 정기런 카드의 참여·출석 상태 — 이 크루(crew_id)의 이 일정(day_id) 행만 센다.
 *  · dayId 가 null 이면(아직 훈련표 정기런 행이 없음) 빈 상태
 */
export function buildParticipationState(input: {
  crewId: string;
  dayId?: string | null;
  viewerMemberId?: string | null;
  signups?: ParticipationSignupRow[] | null;
  attendance?: ParticipationAttendanceRow[] | null;
}): CalendarParticipationState {
  const crewId = String(input.crewId ?? "");
  const dayId = String(input.dayId ?? "").trim() || null;
  if (!dayId) {
    return {
      dayId: null,
      signupCount: 0,
      isSignedUp: false,
      signedUpMemberIds: [],
      attendedMemberIds: [],
      attendedCount: 0,
    };
  }
  const signedUp: string[] = [];
  for (const s of input.signups ?? []) {
    if (!s) continue;
    if (String(s.crew_id ?? "") !== crewId) continue;
    if (String(s.day_id ?? "") !== dayId) continue;
    const memberId = String(s.member_id ?? "").trim();
    if (!memberId || signedUp.includes(memberId)) continue;
    signedUp.push(memberId);
  }
  const attended: string[] = [];
  for (const a of input.attendance ?? []) {
    if (!a) continue;
    if (String(a.crew_id ?? "") !== crewId) continue;
    if (String(a.schedule_id ?? "") !== dayId) continue;
    if (String(a.status ?? ATTENDANCE_STATUS_ATTENDED) !== ATTENDANCE_STATUS_ATTENDED) continue;
    const memberId = String(a.member_id ?? "").trim();
    if (!memberId || attended.includes(memberId)) continue;
    attended.push(memberId);
  }
  const viewer = String(input.viewerMemberId ?? "").trim();
  return {
    dayId,
    signupCount: signedUp.length,
    isSignedUp: Boolean(viewer && signedUp.includes(viewer)),
    signedUpMemberIds: signedUp,
    attendedMemberIds: attended,
    attendedCount: attended.length,
  };
}

export type ChecklistMember = { id: string; name: string; crew_role?: string | null };

/** 크루원 정렬 — 크루장 → 운영진 → 크루원 → 이름 가나다 (출석 관리 체크리스트 순서) */
export function sortMembersByRole<T extends ChecklistMember>(members: T[]): T[] {
  const order: Record<string, number> = { owner: 0, manager: 1, member: 2 };
  return [...(members ?? [])].sort(
    (a, b) =>
      (order[String(a.crew_role ?? "member")] ?? 3) - (order[String(b.crew_role ?? "member")] ?? 3) ||
      String(a.name ?? "").localeCompare(String(b.name ?? ""), "ko"),
  );
}

export type AttendanceChecklistRow = {
  memberId: string;
  name: string;
  crewRole: string;
  attended: boolean;
  signedUp: boolean;
  /** 사람이 읽는 상태 문구 */
  label: string;
  /** 지금 누르면 되는 동작 — attended 면 '제외', 아니면 '추가' */
  nextAction: "add" | "remove";
};

/** 출석 관리 체크리스트 — 참여 신청을 안 누른 크루원까지 전원 표시 (운영진이 출석 추가/제외) */
export function buildAttendanceChecklist(input: {
  members: ChecklistMember[];
  signedUpMemberIds?: string[] | null;
  attendedMemberIds?: string[] | null;
}): AttendanceChecklistRow[] {
  const signedUpSet = new Set((input.signedUpMemberIds ?? []).map(String));
  const attendedSet = new Set((input.attendedMemberIds ?? []).map(String));
  return sortMembersByRole(input.members ?? []).map((m) => {
    const id = String(m.id);
    const attended = attendedSet.has(id);
    const signedUp = signedUpSet.has(id);
    const label = attended
      ? signedUp
        ? "참여 신청 → 자동 출석"
        : "출석 인정"
      : signedUp
        ? "참여 신청 · 출석 제외됨"
        : "참여 신청 없음";
    return {
      memberId: id,
      name: String(m.name ?? ""),
      crewRole: String(m.crew_role ?? "member"),
      attended,
      signedUp,
      label,
      nextAction: attended ? "remove" : "add",
    };
  });
}
