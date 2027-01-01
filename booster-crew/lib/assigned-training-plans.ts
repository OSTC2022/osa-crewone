/**
 * 크루원 「회원 배정 맞춤 훈련」 — 순수 도메인 로직 (서버·클라이언트·단위 테스트 공용)
 *
 *  · 자동 만료 규칙 (핵심): KST 오늘 기준 race_date < 오늘 이면 100% 숨김.
 *      - race_date === 오늘  → 대회 당일 = 마지막 날 → 노출
 *      - race_date === 어제  → 대회 다음 날 → 자동 숨김
 *  · status !== 'active'(paused · archived) 도 회원 화면·회원 API 에서 숨김.
 *  · 관리자 목록은 진행 중 / 예정 / 종료됨(만료) / 중지됨 / 보관됨 배지로 기록 확인.
 *  · 완료 체크(completed_dates) 토글 · 진행률(N/총일) · 달력 그리드 유틸.
 */
import { addDaysToDateKey, diffDateKeys, isDateKey, weekdayOfDateKey } from "@/lib/kst";
import { formatMessage, getMessages } from "@/lib/i18n/messages";
import type { PlannerDay, PlannerInput, PlannerMonth, PlannerWeek, TrainingPlan } from "@/lib/training-planner";
import { isPlannerIntensityMode, isPlannerInjuryStatus, isPlannerRunningExperience } from "@/lib/training-planner";
import { readPlanRaceSetup, type PlanRaceSetup } from "@/lib/training-plan-race-setup";
import {
  adjustedDaysMatchWeek,
  normalizeAdjustedDays,
  round1,
  type AdjustmentKind,
  type MemberCondition,
} from "@/lib/training-planner-adaptive";
import {
  buildRedsAdminSummary,
  evaluateRedsBrake,
  parseRedsSignalsByWeek,
  redsWeekNumberForDate,
  type RedsAdminSummary,
  type RedsSignals,
} from "@/lib/elite-reds-brake";
import {
  applyConditionAdjustmentToDays,
  normalizeDailyConditionsByDate,
  summarizeConditionForTargetWeek,
  type DailyConditionsByDate,
} from "@/lib/condition-scoring";

/* ------------------------------------------------------------------ */
/*  타입                                                                */
/* ------------------------------------------------------------------ */

export const ASSIGNED_PLAN_STATUSES = ["active", "paused", "archived"] as const;
export type AssignedPlanStatus = (typeof ASSIGNED_PLAN_STATUSES)[number];

/** 공개 방식 — weekly: 회원에게 1주씩 공개(기본) / full: 전체 주차 한 번에 공개 */
export const PLAN_DELIVERY_MODES = ["weekly", "full"] as const;
export type PlanDeliveryMode = (typeof PLAN_DELIVERY_MODES)[number];

export type AssignedPlanRow = {
  id: string;
  member_id: string;
  assigned_by: string | null;
  title: string;
  goal_event: string | null;
  goal_time_sec: number | null;
  weeks: number | null;
  /** YYYY-MM-DD (KST) */
  start_date: string;
  /** YYYY-MM-DD (KST) — 플랜 마지막 날(대회일) */
  race_date: string;
  plan_json: unknown;
  completed_dates: unknown;
  status: AssignedPlanStatus;
  /** 063 — 없으면(마이그레이션 전 행) 전체 공개(full)로 간주 */
  delivery_mode?: PlanDeliveryMode | string | null;
  /** 063 — 회원에게 공개된 마지막 주차(1-based) */
  released_until_week?: number | null;
  created_at: string;
  updated_at: string;
};

/** assigned_plan_week_reviews 한 행 (063) — 플랜×주차 1행 */
export type AssignedPlanWeekReviewRow = {
  id?: string;
  plan_id: string;
  week_number: number;
  member_condition: MemberCondition | null;
  member_memo: string | null;
  member_submitted_at: string | null;
  coach_note: string | null;
  adjustment_kind: AdjustmentKind | null;
  adjusted_days_json: unknown;
  published_at: string | null;
  published_by: string | null;
  created_at?: string;
  updated_at?: string;
};

export type PlanWeekReviewLite = Pick<
  AssignedPlanWeekReviewRow,
  | "week_number"
  | "member_condition"
  | "member_memo"
  | "member_submitted_at"
  | "coach_note"
  | "adjustment_kind"
  | "adjusted_days_json"
  | "published_at"
>;

export type MemberWeekFeedback = {
  condition: MemberCondition | null;
  memo: string | null;
  submittedAt: string | null;
  /** 엘리트 코칭 엔진 3단계 — 그 주차 주간 피드백 신호 4종(수면 질·아침 피로·잔부상·포인트 페이스/심박 저하). 신호 저장 전 피드백이면 없음 */
  signals?: RedsSignals;
};

export type MemberPlannerWeek = PlannerWeek & {
  coachNote: string | null;
  isAdjusted: boolean;
  /** 일별 컨디션 점수로 자동 조정된 주차인지 */
  conditionAdjusted?: boolean;
  /** 이 주차 조정에 쓰인 직전 주(또는 시작 전) 컨디션 점수 */
  conditionScore?: number | null;
  /** 이 주차에 적용된 컨디션 조정 한 줄(예: "볼륨 90% · 강도 유지") */
  conditionAdjustmentLabel?: string | null;
};
export type MemberTrainingPlan = Omit<TrainingPlan, "weeks"> & { weeks: MemberPlannerWeek[] };

export type PlanReleaseInfo = {
  deliveryMode: PlanDeliveryMode;
  totalWeeks: number;
  releasedUntilWeek: number;
  nextLockedWeek: number | null;
  lockedWeeksCount: number;
};

/** 066 — 회원 공개 시간 게이트: 매주 토요일 18:00 KST 에 다음 주(월요일 시작)가 열린다 */
export const WEEKLY_RELEASE_HOUR_KST = 18;

export type MemberReleaseGateOptions = {
  /** 현재 시각(UTC ms) — 생략 시 Date.now() */
  nowMs?: number;
  /** 플랫폼 관리자(platform_role === 'admin') — 전체 검수용으로 시간 게이트를 적용하지 않는다 */
  isAdmin?: boolean;
};

export type AssignedPlanPhase = "upcoming" | "ongoing" | "expired";

const AP_KO = getMessages("ko").assignedPlan;

export const ASSIGNED_PLAN_PHASE_LABELS: Record<AssignedPlanPhase, string> = {
  ongoing: AP_KO.phaseOngoing,
  upcoming: AP_KO.phaseUpcoming,
  expired: AP_KO.phaseExpired,
};

export type AssignedPlanAdminBadgeKey = AssignedPlanPhase | "paused" | "archived";

export const ASSIGNED_PLAN_ADMIN_BADGE_LABELS: Record<AssignedPlanAdminBadgeKey, string> = {
  ongoing: AP_KO.phaseOngoing,
  upcoming: AP_KO.phaseUpcoming,
  expired: AP_KO.phaseExpired,
  paused: AP_KO.badgePaused,
  archived: AP_KO.badgeArchived,
};

/** 로케일별 단계·배지 라벨 (기본 ko — 기존 한국어 원문 그대로) */
export function assignedPlanAdminBadgeLabels(locale?: string | null): Record<AssignedPlanAdminBadgeKey, string> {
  const t = getMessages(locale).assignedPlan;
  return {
    ongoing: t.phaseOngoing,
    upcoming: t.phaseUpcoming,
    expired: t.phaseExpired,
    paused: t.badgePaused,
    archived: t.badgeArchived,
  };
}

export type PlanProgress = { done: number; total: number; percent: number };

/** 홈·/me 「오늘의 훈련」 컴팩트 카드 모델 */
export type TodayPlanCardModel = {
  planId: string;
  title: string;
  goalEvent: string | null;
  goalTimeSec: number | null;
  weeks: number;
  startDate: string;
  raceDate: string;
  today: string;
  phase: "upcoming" | "ongoing";
  /** 대회까지 D-N · 당일 D-DAY (만료면 null) */
  ddayLabel: string | null;
  /** 시작 전이면 시작까지 D-N */
  startDdayLabel: string | null;
  todayDay: PlannerDay | null;
  week: { index: number; phaseName: string; theme: string; focus: string } | null;
  completedToday: boolean;
  progress: PlanProgress;
  /** 063 주간 공개 메타 — 오늘이 아직 잠긴 주차면 lockedToday=true, todayDay=null */
  deliveryMode: PlanDeliveryMode;
  totalWeeks: number;
  releasedUntilWeek: number;
  nextLockedWeek: number | null;
  /** 066 — 다음 미공개 주차가 토요일 18:00 KST 에 자동 공개되는 시각(UTC ms). 관리자·마지막 주차면 null */
  nextReleaseAtMs: number | null;
  lockedToday: boolean;
  /** 오늘이 속한(또는 공개된) 주차의 코치 메모 — 없으면 null */
  coachNote: string | null;
};

/** 헤더 「오늘의 훈련」 아이콘 버튼 상태 — null 이면 아이콘 자체를 노출하지 않는다 */
export type PlanNavState = "lit" | "off";

/** 헤더 아이콘 상태 판정에 필요한 최소 컬럼(plan_json 없음 — 경량 조회) */
export type PlanNavStateRow = Pick<AssignedPlanRow, "status" | "start_date" | "race_date" | "completed_dates"> & {
  weeks?: number | null;
  delivery_mode?: string | null;
  released_until_week?: number | null;
  /** 065 — 회원이 마지막으로 아이콘/페이지를 확인(읽음)한 시각 */
  member_seen_at?: string | null;
  /** 065 — 회원이 마지막으로 확인(읽음)한 KST 날짜(YYYY-MM-DD) */
  member_seen_date?: string | null;
  /** 065 — 회원에게 알릴 실제 변경(신규 배정·코치 수정·다음 주차 공개)이 일어난 시각 */
  last_notified_at?: string | null;
};

/** /my-plan 화면 전체 모델 (본인 활성 플랜만) */
export type MemberAssignedPlan = {
  id: string;
  title: string;
  goalEvent: string | null;
  goalTimeSec: number | null;
  weeks: number;
  startDate: string;
  raceDate: string;
  completedDates: string[];
  progress: PlanProgress;
  today: string;
  phase: "upcoming" | "ongoing";
  ddayLabel: string | null;
  startDdayLabel: string | null;
  assignedAt: string;
  updatedAt: string;
  plan: MemberTrainingPlan;
  /** 063 주간 공개 메타 — 회원에게는 066 시간 게이트(토요일 18:00 KST)가 적용된 실제 공개 범위 */
  deliveryMode: PlanDeliveryMode;
  totalWeeks: number;
  releasedUntilWeek: number;
  nextLockedWeek: number | null;
  lockedWeeksCount: number;
  /** 066 — 다음 미공개 주차가 토요일 18:00 KST 에 자동 공개되는 시각(UTC ms). 관리자·마지막 주차면 null */
  nextReleaseAtMs: number | null;
  weekNotes: Record<number, { note: string; adjustmentKind: AdjustmentKind | null }>;
  feedbackByWeek: Record<number, MemberWeekFeedback>;
  /** 069 — 회원이 고른 메인 대회·종목·서브 대회 설정(저장값이 없으면 플랜 종목·대회일 기본값) */
  raceSetup: PlanRaceSetup;
  /** 070 — 관리자가 「러닝 + 근력·보강운동 포함」으로 배정한 플랜인지(기본 false = 러닝만 → 근력·보강운동 숨김) */
  strengthIncluded: boolean;
  /** 엘리트 코칭 엔진 2단계 — 「⚡ 엘리트 탄력·발목 강성 모드」(strengthIncluded === true && eliteStrengthMode === true 일 때만 회원 화면에 표시) */
  eliteStrengthMode: boolean;
  /** 일별 컨디션 체크 기록 — plan_json 루트 dailyConditionsByDate 를 안전하게 정규화해 내려준다 */
  dailyConditionsByDate: DailyConditionsByDate;
};

export type AdminAssignedPlanMeta = {
  memberName: string;
  memberCrews: string[];
  assignedByName?: string | null;
};

/** 관리자 수정 폼 복원용 상세 — 목록 요약 + 저장된 입력(input) · 보강운동 포함 · 대회 설정 · 완료 날짜 */
export type AdminAssignedPlanDetail = AdminAssignedPlanSummary & {
  /** plan_json 루트 strengthIncluded (없음/false = 러닝만) */
  strengthIncluded: boolean;
  /** plan_json 루트 eliteStrengthMode (⚡ 엘리트 탄력·발목 강성 모드 — 수정 폼 복원용) */
  eliteStrengthMode: boolean;
  /** 배정 당시 /pace/planner 입력값 — 수정 폼에 그대로 복원한다 */
  input: PlannerInput | null;
  raceSetup: PlanRaceSetup | null;
  completedDates: string[];
};

export type AdminAssignedPlanSummary = {
  id: string;
  memberId: string;
  memberName: string;
  memberCrews: string[];
  assignedBy: string | null;
  assignedByName: string | null;
  title: string;
  goalEvent: string | null;
  goalTimeSec: number | null;
  weeks: number | null;
  startDate: string;
  raceDate: string;
  status: AssignedPlanStatus;
  badge: { key: AssignedPlanAdminBadgeKey; label: string };
  progress: PlanProgress;
  /** 063 주간 공개 상태 배지 — "1~N주차 공개 중 / 총 M주차" */
  deliveryMode: PlanDeliveryMode;
  totalWeeks: number;
  releasedUntilWeek: number;
  nextLockedWeek: number | null;
  releaseBadgeLabel: string;
  /** 엘리트 코칭 엔진 3단계 — RED-S 신호 배지 + 상세 권고 요약(총관리자 화면 전용 · 신호 없으면 level normal) */
  redsBrake: RedsAdminSummary;
  createdAt: string;
  updatedAt: string;
};

/* ------------------------------------------------------------------ */
/*  자동 만료 · 단계                                                     */
/* ------------------------------------------------------------------ */

/** KST 기준 대회일이 지났는가 (race_date < today) — 대회 다음 날부터 true */
export function isAssignedPlanExpired(
  plan: Pick<AssignedPlanRow, "race_date">,
  todayKst: string,
): boolean {
  return String(plan.race_date).slice(0, 10) < todayKst;
}

/**
 * 회원 화면·회원 API 노출 여부 — 100% 서버 판정.
 *  · status === 'active' 이고 race_date >= 오늘(KST) 일 때만 노출.
 *  · race_date === today(대회 당일) 는 노출, race_date === yesterday 는 숨김.
 */
export function isAssignedPlanVisibleToMember(
  plan: Pick<AssignedPlanRow, "status" | "race_date">,
  todayKst: string,
): boolean {
  return plan.status === "active" && !isAssignedPlanExpired(plan, todayKst);
}

/** 관리자 목록 단계 — 종료됨(만료) / 예정 / 진행 중 */
export function assignedPlanPhase(
  plan: Pick<AssignedPlanRow, "start_date" | "race_date">,
  todayKst: string,
): AssignedPlanPhase {
  if (String(plan.race_date).slice(0, 10) < todayKst) return "expired";
  if (todayKst < String(plan.start_date).slice(0, 10)) return "upcoming";
  return "ongoing";
}

/** 관리자 배지 — 중지됨·보관됨 우선, 그 외 진행 중 / 예정 / 종료됨(만료) */
export function assignedPlanAdminBadge(
  plan: Pick<AssignedPlanRow, "status" | "start_date" | "race_date">,
  todayKst: string,
  locale?: string | null,
): { key: AssignedPlanAdminBadgeKey; label: string } {
  const labels = assignedPlanAdminBadgeLabels(locale);
  if (plan.status === "paused") return { key: "paused", label: labels.paused };
  if (plan.status === "archived") return { key: "archived", label: labels.archived };
  const phase = assignedPlanPhase(plan, todayKst);
  return { key: phase, label: labels[phase] };
}

/** 대회까지 D-day — race_date < 오늘이면 null, 당일 D-DAY, 이후 D-N */
export function assignedPlanDday(raceDate: string, todayKst: string): string | null {
  const race = String(raceDate ?? "").slice(0, 10);
  if (!isDateKey(race) || !isDateKey(todayKst)) return null;
  if (race < todayKst) return null;
  const left = diffDateKeys(todayKst, race);
  return left === 0 ? "D-DAY" : `D-${left}`;
}

/** 시작까지 D-day — 오늘이 시작일 이후면 null */
export function assignedPlanStartDday(startDate: string, todayKst: string): string | null {
  const start = String(startDate ?? "").slice(0, 10);
  if (!isDateKey(start) || !isDateKey(todayKst)) return null;
  if (todayKst >= start) return null;
  return `D-${diffDateKeys(todayKst, start)}`;
}

/* ------------------------------------------------------------------ */
/*  진행률 · 완료 체크                                                   */
/* ------------------------------------------------------------------ */

/** 플랜 총일 수 = start_date ~ race_date 양끝 포함 */
export function countPlanDays(startDate: string, raceDate: string): number {
  if (!isDateKey(startDate) || !isDateKey(raceDate) || raceDate < startDate) return 0;
  return diffDateKeys(startDate, raceDate) + 1;
}

/** completed_dates 정규화 — 유효한 날짜만, 중복 제거, 플랜 기간 밖 제외, 오름차순 */
export function normalizeCompletedDates(
  raw: unknown,
  startDate?: string | null,
  raceDate?: string | null,
): string[] {
  let source: unknown = raw;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      source = [];
    }
  }
  if (!Array.isArray(source)) return [];
  const start = startDate && isDateKey(startDate) ? startDate : null;
  const race = raceDate && isDateKey(raceDate) ? raceDate : null;
  const out = new Set<string>();
  for (const item of source) {
    if (typeof item !== "string") continue;
    const key = item.trim().slice(0, 10);
    if (!isDateKey(key)) continue;
    if (start && key < start) continue;
    if (race && key > race) continue;
    out.add(key);
  }
  return Array.from(out).sort();
}

export function toggleCompletedDate(dates: string[], dateKey: string): string[] {
  const set = new Set(dates);
  if (set.has(dateKey)) set.delete(dateKey);
  else set.add(dateKey);
  return Array.from(set).sort();
}

export function isDateWithinPlan(plan: { start_date: string; race_date: string }, dateKey: string): boolean {
  if (!isDateKey(dateKey)) return false;
  const start = String(plan.start_date).slice(0, 10);
  const race = String(plan.race_date).slice(0, 10);
  return dateKey >= start && dateKey <= race;
}

export function computePlanProgress(
  plan: { start_date: string; race_date: string },
  completedDates: unknown,
): PlanProgress {
  const total = countPlanDays(plan.start_date, plan.race_date);
  const done = normalizeCompletedDates(completedDates, plan.start_date, plan.race_date).length;
  const percent = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return { done, total, percent };
}

export type ToggleCompletedResult =
  | { ok: true; completedDates: string[]; completed: boolean; progress: PlanProgress }
  | { ok: false; error: string };

/** 완료 체크 토글 — 날짜 형식·플랜 기간(start_date ~ race_date) 검증 포함 */
export function applyCompletedDateToggle(
  plan: { start_date: string; race_date: string },
  completedDates: unknown,
  dateKey: string,
  locale?: string | null,
): ToggleCompletedResult {
  const t = getMessages(locale).assignedPlan;
  const key = String(dateKey ?? "").trim();
  if (!isDateKey(key)) return { ok: false, error: t.errInvalidDate };
  if (!isDateWithinPlan(plan, key)) return { ok: false, error: t.errDateOutOfPlan };
  const current = normalizeCompletedDates(completedDates, plan.start_date, plan.race_date);
  const next = toggleCompletedDate(current, key);
  return {
    ok: true,
    completedDates: next,
    completed: next.includes(key),
    progress: computePlanProgress(plan, next),
  };
}

/* ------------------------------------------------------------------ */
/*  plan_json 검증 · 조회                                                */
/* ------------------------------------------------------------------ */

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 저장된 plan_json 이 TrainingPlan 으로 렌더링 가능한지 최소 검증 */
export function isTrainingPlanShape(raw: unknown): raw is TrainingPlan {
  if (!isRecord(raw)) return false;
  if (!Array.isArray(raw.weeks) || raw.weeks.length === 0) return false;
  for (const w of raw.weeks) {
    if (!isRecord(w) || !Array.isArray(w.days) || w.days.length === 0) return false;
  }
  if (!isRecord(raw.goal) || typeof raw.goal.label !== "string" || typeof raw.goal.timeLabel !== "string") return false;
  if (!isRecord(raw.vdot) || !isRecord(raw.vdot.goalResult)) return false;
  if (!isRecord(raw.hr) || !Array.isArray(raw.hr.zones)) return false;
  if (!Array.isArray(raw.phases) || !Array.isArray(raw.months)) return false;
  if (!isRecord(raw.weight)) return false;
  if (!Array.isArray(raw.principles) || !Array.isArray(raw.sources) || !isRecord(raw.sourceTotals)) return false;
  if (!isRecord(raw.input) || typeof raw.input.startDate !== "string") return false;
  if (typeof raw.weeksCount !== "number") return false;
  return true;
}

export function parseAssignedPlanJson(raw: unknown): TrainingPlan | null {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return isTrainingPlanShape(value) ? value : null;
}

export function listPlanDays(plan: TrainingPlan): PlannerDay[] {
  return plan.weeks.flatMap((w) => w.days);
}

export function findPlanDay(plan: TrainingPlan, dateKey: string): PlannerDay | null {
  for (const week of plan.weeks) {
    for (const day of week.days) {
      if (day.date === dateKey) return day;
    }
  }
  return null;
}

export function findPlanWeek(plan: TrainingPlan, dateKey: string): PlannerWeek | null {
  return plan.weeks.find((w) => dateKey >= w.startDate && dateKey <= w.endDate) ?? null;
}

/** 플랜 시작일 ~ 대회일이 걸친 월 키(YYYY-MM) 목록 (중복 제거, 오름차순) */
export function planMonthKeys(startDate: string, raceDate: string): string[] {
  if (!isDateKey(startDate) || !isDateKey(raceDate) || raceDate < startDate) return [];
  const out: string[] = [];
  let y = Number(startDate.slice(0, 4));
  let m = Number(startDate.slice(5, 7));
  const endKey = raceDate.slice(0, 7);
  for (let guard = 0; guard < 240; guard += 1) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    out.push(key);
    if (key >= endKey) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

export type CalendarCell = {
  dateKey: string;
  dayOfMonth: number;
  inMonth: boolean;
  inPlan: boolean;
  day: PlannerDay | null;
};

/** 월간 달력 그리드(월요일 시작, 7열 × 주 단위) — 해당 월 1일이 포함된 주부터 마지막 날이 포함된 주까지 */
export function buildMonthCalendar(
  monthKey: string,
  dayMap: Map<string, PlannerDay>,
  startDate: string,
  raceDate: string,
): CalendarCell[][] {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return [];
  const [y, m] = monthKey.split("-").map(Number);
  const firstKey = `${monthKey}-01`;
  const firstWd = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0=일
  const mondayOffset = (firstWd + 6) % 7;
  const gridStart = addDaysToDateKey(firstKey, -mondayOffset);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const weeks: CalendarCell[][] = [];
  const totalCells = Math.ceil((mondayOffset + daysInMonth) / 7) * 7;
  for (let i = 0; i < totalCells; i += 7) {
    const row: CalendarCell[] = [];
    for (let j = 0; j < 7; j += 1) {
      const dateKey = addDaysToDateKey(gridStart, i + j);
      const inMonth = dateKey.slice(0, 7) === monthKey;
      row.push({
        dateKey,
        dayOfMonth: Number(dateKey.slice(8, 10)),
        inMonth,
        inPlan: inMonth && dateKey >= startDate && dateKey <= raceDate,
        day: inMonth ? (dayMap.get(dateKey) ?? null) : null,
      });
    }
    weeks.push(row);
  }
  return weeks;
}

/* ------------------------------------------------------------------ */
/*  화면 모델 빌더                                                       */
/* ------------------------------------------------------------------ */

function rowStart(row: Pick<AssignedPlanRow, "start_date" | "race_date">): string {
  return String(row.start_date).slice(0, 10);
}
function rowRace(row: Pick<AssignedPlanRow, "start_date" | "race_date">): string {
  return String(row.race_date).slice(0, 10);
}

/* ------------------------------------------------------------------ */
/*  063 주간 공개(delivery_mode · released_until_week)                   */
/* ------------------------------------------------------------------ */

export function normalizeDeliveryMode(value: unknown): PlanDeliveryMode {
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (v === "weekly") return "weekly";
    if (v === "full") return "full";
  }
  // 값이 없으면(063 이전 행·미지정) 전체 공개로 간주해 하위호환 유지
  return "full";
}

/** 배정 생성 요청의 공개 방식 해석 — 기본은 '1주씩 공개'(weekly), released_until_week 는 1 */
export function resolveAssignDelivery(input: unknown, totalWeeks: number): { deliveryMode: PlanDeliveryMode; releasedUntilWeek: number } {
  const total = Math.max(1, Number.isFinite(totalWeeks) ? Math.floor(totalWeeks) : 1);
  const mode: PlanDeliveryMode =
    input === "full" || input === "all" || input === true ? "full" : "weekly";
  return { deliveryMode: mode, releasedUntilWeek: mode === "full" ? total : 1 };
}

/** 플랜의 공개 범위 메타 계산 */
export function resolvePlanRelease(
  row: Pick<AssignedPlanRow, "delivery_mode" | "released_until_week" | "weeks">,
  totalWeeksInput?: number | null,
): PlanReleaseInfo {
  const total = Math.max(1, Math.floor(Number(totalWeeksInput ?? row.weeks ?? 1)) || 1);
  const deliveryMode = normalizeDeliveryMode(row.delivery_mode);
  const rawReleased = Number(row.released_until_week);
  let releasedUntilWeek =
    deliveryMode === "full" ? total : Number.isFinite(rawReleased) && rawReleased >= 1 ? Math.floor(rawReleased) : 1;
  releasedUntilWeek = Math.min(total, Math.max(1, releasedUntilWeek));
  const nextLockedWeek = deliveryMode === "weekly" && releasedUntilWeek < total ? releasedUntilWeek + 1 : null;
  return {
    deliveryMode,
    totalWeeks: total,
    releasedUntilWeek,
    nextLockedWeek,
    lockedWeeksCount: deliveryMode === "weekly" ? total - releasedUntilWeek : 0,
  };
}

export function releaseBadgeLabel(
  release: Pick<PlanReleaseInfo, "deliveryMode" | "totalWeeks" | "releasedUntilWeek">,
  locale?: string | null,
): string {
  const t = getMessages(locale).assignedPlan;
  if (release.deliveryMode === "weekly") {
    return formatMessage(t.releaseWeekly, { released: release.releasedUntilWeek, total: release.totalWeeks });
  }
  return formatMessage(t.releaseFull, { total: release.totalWeeks });
}

/* ------------------------------------------------------------------ */
/*  066 회원 공개 시간 게이트 — 토요일 18:00 KST 자동 공개                */
/* ------------------------------------------------------------------ */

/** "YYYY-MM-DD" 의 KST hour:00 시각(UTC ms) — KST 는 UTC+9 고정(DST 없음) */
function kstDateTimeMs(dateKey: string, hourKst: number): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return Date.UTC(y, m - 1, d, hourKst - 9, 0, 0);
}

/**
 * 주차 공개 시각(UTC ms) — 이 주차가 회원에게 열리는 토요일 18:00 KST.
 *  · 주차 시작일(startDate) 직전(같은 날이 토요일이면 그날) 토요일 18:00 KST.
 *    예) 2027-01-04(월) 시작 주차 → 2027-01-02(토) 18:00 KST.
 */
export function weeklyReleaseTimeMs(weekStartDate: string): number | null {
  const key = String(weekStartDate ?? "").slice(0, 10);
  if (!isDateKey(key)) return null;
  const wd = weekdayOfDateKey(key); // 0=일 … 6=토
  const daysBack = (wd + 1) % 7; // 토=0 · 일=1 · 월=2 … 금=6
  return kstDateTimeMs(addDaysToDateKey(key, -daysBack), WEEKLY_RELEASE_HOUR_KST);
}

/**
 * now(UTC ms) 기준 '토요일 18:00 KST 자동 공개'로 열려 있어야 하는 마지막 주차.
 *  · 첫 주차(배정 직후 기본 공개되는 주차)는 항상 포함한다.
 *  · 주차 시작일이 없거나 깨진 주차는 건너뛴다.
 */
export function scheduledReleasedWeek(
  weeks: Array<{ index: number; startDate: string }> | null | undefined,
  nowMs: number,
): number {
  const list = Array.isArray(weeks) ? weeks : [];
  if (list.length === 0) return 0;
  const firstIndex = Number(list[0]?.index);
  let released = Number.isFinite(firstIndex) && firstIndex >= 1 ? firstIndex : 1;
  for (const w of list) {
    const idx = Number(w?.index);
    if (!Number.isFinite(idx) || idx <= released) continue;
    const at = weeklyReleaseTimeMs(String(w?.startDate ?? ""));
    if (at != null && at <= nowMs) released = Math.max(released, idx);
  }
  return released;
}

/** 주간 발행 기록(assigned_plan_week_reviews.published_at)이 있는가 — 코치가 의도적으로 공개 버튼을 누른 주차 */
function isManuallyPublishedReview(review: PlanWeekReviewLite | null | undefined): boolean {
  const raw = review?.published_at;
  if (typeof raw !== "string" || !raw.trim()) return false;
  return Number.isFinite(Date.parse(raw));
}

/**
 * 066 회원 공개 게이트 — 일반 회원에게 보여 줄 실제 공개 범위.
 *  · 저장된 released_until_week / delivery_mode(full 포함) 만으로 다음 주를 미리 열지 않는다.
 *  · 공개 범위 = max(토요일 18:00 KST 자동 공개 주차, 코치가 의도적으로 발행한 주차) — 최소 1주차.
 *  · 관리자(isAdmin)는 전체 검수용으로 저장된 공개 범위(resolvePlanRelease)를 그대로 본다.
 */
export function resolveEffectivePlanRelease(
  row: Pick<AssignedPlanRow, "delivery_mode" | "released_until_week" | "weeks">,
  rawPlanWeeks: Array<{ index: number; startDate: string }>,
  reviews: PlanWeekReviewLite[] = [],
  opts?: MemberReleaseGateOptions,
): PlanReleaseInfo {
  const totalWeeks = Math.max(1, rawPlanWeeks.length || Math.floor(Number(row.weeks ?? 1)) || 1);
  const raw = resolvePlanRelease(row, totalWeeks);
  if (opts?.isAdmin) return raw;

  const nowMs = typeof opts?.nowMs === "number" && Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const autoWeek = scheduledReleasedWeek(rawPlanWeeks, nowMs);

  // 코치가 '다음 주 발행' 버튼으로 공개(published_at 기록)한 주차만 저장 공개 범위 이내에서 예외 인정
  let manualWeek = 0;
  for (const r of reviews ?? []) {
    if (!isManuallyPublishedReview(r)) continue;
    const n = Number(r?.week_number);
    if (Number.isInteger(n) && n >= 1 && n <= raw.releasedUntilWeek) manualWeek = Math.max(manualWeek, n);
  }

  const releasedUntilWeek = Math.min(totalWeeks, Math.max(1, autoWeek, manualWeek));
  return {
    deliveryMode: "weekly",
    totalWeeks,
    releasedUntilWeek,
    nextLockedWeek: releasedUntilWeek < totalWeeks ? releasedUntilWeek + 1 : null,
    lockedWeeksCount: totalWeeks - releasedUntilWeek,
  };
}

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_KO = ["일", "월", "화", "수", "목", "금", "토"];

/** 주간 자동 공개 시각(UTC ms) → "1월 2일 (토) 18:00" (KST) / EN "Jan 2 (Sat) 18:00" */
export function formatWeeklyReleaseLabel(ms: number | null | undefined, locale?: string | null): string | null {
  if (ms == null || !Number.isFinite(ms)) return null;
  const kst = new Date(ms + 9 * 3_600_000);
  if (Number.isNaN(kst.getTime())) return null;
  const en = locale === "en";
  const wd = (en ? WEEKDAYS_EN : WEEKDAYS_KO)[kst.getUTCDay()];
  const month = en ? MONTHS_EN[kst.getUTCMonth()] : kst.getUTCMonth() + 1;
  return formatMessage(getMessages(locale).assignedPlan.nextReleaseLabel, { month, day: kst.getUTCDate(), wd });
}

export type PreparedMemberPlan = {
  plan: MemberTrainingPlan;
  release: PlanReleaseInfo;
  weekNotes: Record<number, { note: string; adjustmentKind: AdjustmentKind | null }>;
  feedbackByWeek: Record<number, MemberWeekFeedback>;
  /** 오늘이 속한 원본 주차 번호(1-based) — 플랜 기간 밖이면 null */
  todayWeekNumber: number | null;
  /** 오늘이 아직 공개되지 않은 주차인가 */
  lockedToday: boolean;
  /** 066 — 다음 미공개 주차가 토요일 18:00 KST 에 자동 공개되는 시각(UTC ms). 관리자면 null */
  nextReleaseAtMs: number | null;
};

/**
 * 회원 화면용 플랜 가공 — 미공개 주차(week > 실제 공개 범위)는
 *  · 주차 자체를 plan.weeks 에서 제거하고(상세 days 응답 제외),
 *  · 공개된 주차에 코치 조정본(adjusted_days_json)이 있으면 원본 days 대신 조정본을 넣는다.
 *  · 월간 요약·주기화 안내도 공개된 주차 범위로 잘라 큰 그림이 새지 않게 한다.
 *  · 066 — 공개 범위는 resolveEffectivePlanRelease(토요일 18:00 KST 게이트 + 코치 수동 발행).
 */
export function prepareMemberPlan(
  rawPlan: TrainingPlan,
  row: Pick<AssignedPlanRow, "delivery_mode" | "released_until_week" | "weeks">,
  reviews: PlanWeekReviewLite[] = [],
  opts?: MemberReleaseGateOptions,
): PreparedMemberPlan {
  const release = resolveEffectivePlanRelease(row, rawPlan.weeks, reviews, opts);
  const byWeek = new Map<number, PlanWeekReviewLite>();
  for (const r of reviews ?? []) {
    const n = Number(r?.week_number);
    if (Number.isInteger(n) && n >= 1) byWeek.set(n, r);
  }

  const weekNotes: Record<number, { note: string; adjustmentKind: AdjustmentKind | null }> = {};
  const feedbackByWeek: Record<number, MemberWeekFeedback> = {};
  for (const [n, r] of byWeek.entries()) {
    if (n > release.releasedUntilWeek) continue; // 미공개 주차의 코치 메모는 아직 노출하지 않는다
    const note = typeof r.coach_note === "string" ? r.coach_note.trim() : "";
    if (note) weekNotes[n] = { note, adjustmentKind: r.adjustment_kind ?? null };
    if (r.member_condition || r.member_memo || r.member_submitted_at) {
      feedbackByWeek[n] = {
        condition: r.member_condition ?? null,
        memo: r.member_memo ?? null,
        submittedAt: r.member_submitted_at ?? null,
      };
    }
  }

  // 엘리트 코칭 엔진 3단계 — 주차별 신호(plan_json.weeklySignalsByWeek)를 피드백에 합친다.
  //  · 공개된 주차만 — 미공개 주차의 신호는 아직 회원에게 노출하지 않는다.
  //  · 신호만 있고 리뷰 행이 없는 주차(미리보기·QA)도 feedbackByWeek 항목을 만들어 회원 화면이 그대로 읽는다.
  const signalsByWeek = parseRedsSignalsByWeek(rawPlan.weeklySignalsByWeek);
  for (const [k, sig] of Object.entries(signalsByWeek)) {
    const n = Number(k);
    if (!Number.isInteger(n) || n < 1 || n > release.releasedUntilWeek) continue;
    const existing = feedbackByWeek[n];
    feedbackByWeek[n] = existing
      ? { ...existing, signals: sig }
      : { condition: null, memo: null, submittedAt: null, signals: sig };
  }

  const releasedRawWeeks = rawPlan.weeks.filter((w) => w.index <= release.releasedUntilWeek);
  const dailyConditions = normalizeDailyConditionsByDate(rawPlan.dailyConditionsByDate);
  const weeks: MemberPlannerWeek[] = releasedRawWeeks.map((w) => {
    const review = byWeek.get(w.index);
    const adjusted = review ? normalizeAdjustedDays(review.adjusted_days_json) : null;
    const useAdjusted = Boolean(adjusted && adjustedDaysMatchWeek(adjusted, w.days));
    let days = useAdjusted ? (adjusted as PlannerDay[]) : w.days;
    // 일별 컨디션 자동 조정 — 코치 조정본(adjusted_days_json)이 있으면 코치 우선.
    //  · 1주차: 훈련 시작 전 14일 기록, 2주차~: 직전 주의 일별 기록으로 점수·조정안을 계산해 이 주차에 반영한다.
    let conditionAdjusted = false;
    let conditionScore: number | null = null;
    let conditionAdjustmentLabel: string | null = null;
    if (!useAdjusted) {
      const prevRaw = w.index > 1 ? rawPlan.weeks.find((x) => x.index === w.index - 1) ?? null : null;
      const summary = summarizeConditionForTargetWeek({
        targetWeek: { index: w.index, startDate: w.startDate, endDate: w.endDate },
        previousWeek: prevRaw ? { startDate: prevRaw.startDate, endDate: prevRaw.endDate } : null,
        records: dailyConditions,
      });
      if (summary.hasData && summary.adjustment) {
        conditionScore = summary.score;
        const needsChange = summary.adjustment.volumePct !== 100 || summary.adjustment.intensityAction !== "keep";
        if (needsChange) {
          days = applyConditionAdjustmentToDays(days, summary.adjustment);
          conditionAdjusted = true;
          conditionAdjustmentLabel = summary.adjustment.shortLabel;
        }
      }
    }
    return {
      ...w,
      days,
      totalKm: round1(days.reduce((sum, d) => sum + (Number.isFinite(Number(d.distanceKm)) ? Number(d.distanceKm) : 0), 0)),
      coachNote: weekNotes[w.index]?.note ?? null,
      isAdjusted: useAdjusted,
      conditionAdjusted,
      conditionScore,
      conditionAdjustmentLabel,
    };
  });

  const lastReleased = weeks[weeks.length - 1] ?? null;
  const releasedEndDate = lastReleased?.endDate ?? rawPlan.weeks[0]?.startDate ?? "";

  const months: PlannerMonth[] = (rawPlan.months ?? [])
    .filter((m) => m.startWeek <= release.releasedUntilWeek)
    .map((m) => {
      if (m.endWeek <= release.releasedUntilWeek) return m;
      return { ...m, endWeek: release.releasedUntilWeek, endDate: releasedEndDate };
    });

  const phases = (rawPlan.phases ?? [])
    .filter((p) => p.startWeek <= release.releasedUntilWeek)
    .map((p) => {
      if (p.endWeek <= release.releasedUntilWeek) return p;
      const endWeek = release.releasedUntilWeek;
      return { ...p, endWeek, weeks: Math.max(1, endWeek - p.startWeek + 1), endDate: releasedEndDate };
    });

  const plan: MemberTrainingPlan = {
    ...rawPlan,
    weeks,
    months,
    phases,
  };

  const nextLockedRawWeek =
    release.nextLockedWeek != null ? (rawPlan.weeks.find((w) => w.index === release.nextLockedWeek) ?? null) : null;
  const nextReleaseAtMs =
    !opts?.isAdmin && nextLockedRawWeek ? weeklyReleaseTimeMs(nextLockedRawWeek.startDate) : null;

  return {
    plan,
    release,
    weekNotes,
    feedbackByWeek,
    todayWeekNumber: null,
    lockedToday: false,
    nextReleaseAtMs,
  };
}

/** 날짜 키가 속한 주차 번호(1-based) — 어느 주에도 없으면 null */
export function findWeekNumberForDate(
  weeks: Array<{ index: number; startDate: string; endDate: string }>,
  dateKey: string | null,
): number | null {
  if (!dateKey) return null;
  const key = String(dateKey).slice(0, 10);
  for (const w of weeks ?? []) {
    if (key >= String(w.startDate).slice(0, 10) && key <= String(w.endDate).slice(0, 10)) return w.index;
  }
  return null;
}

/** 오늘(KST) 기준 공개 여부 판정을 포함한 준비 결과 */
export function prepareMemberPlanForDate(
  rawPlan: TrainingPlan,
  row: Pick<AssignedPlanRow, "delivery_mode" | "released_until_week" | "weeks">,
  reviews: PlanWeekReviewLite[],
  todayKst: string,
  opts?: MemberReleaseGateOptions,
): PreparedMemberPlan {
  const prepared = prepareMemberPlan(rawPlan, row, reviews, opts);
  const todayWeekNumber = findWeekNumberForDate(rawPlan.weeks, todayKst);
  const lockedToday =
    prepared.release.deliveryMode === "weekly" &&
    todayWeekNumber != null &&
    todayWeekNumber > prepared.release.releasedUntilWeek;
  return { ...prepared, todayWeekNumber, lockedToday };
}

/** 홈·/me 「오늘의 훈련」 컴팩트 카드 모델 — 노출 자격 없으면 null (DOM 0 노출용) */
export function buildTodayPlanCardModel(
  row: AssignedPlanRow,
  todayKst: string,
  opts?: { reviews?: PlanWeekReviewLite[] } & MemberReleaseGateOptions,
): TodayPlanCardModel | null {
  if (!isAssignedPlanVisibleToMember(row, todayKst)) return null;
  const rawPlan = parseAssignedPlanJson(row.plan_json);
  if (!rawPlan) return null;
  const prepared = prepareMemberPlanForDate(rawPlan, row, opts?.reviews ?? [], todayKst, opts);
  const plan = prepared.plan;
  const { release } = prepared;
  const start = rowStart(row);
  const race = rowRace(row);
  const completed = normalizeCompletedDates(row.completed_dates, start, race);
  const progress = computePlanProgress({ start_date: start, race_date: race }, completed);
  const phase: "upcoming" | "ongoing" = todayKst < start ? "upcoming" : "ongoing";
  const todayDay = prepared.lockedToday ? null : findPlanDay(plan, todayKst);
  const week: MemberPlannerWeek | null = prepared.lockedToday
    ? null
    : ((findPlanWeek(plan, todayKst) as MemberPlannerWeek | null) ?? null);
  const noteWeekNumber = prepared.todayWeekNumber != null && prepared.todayWeekNumber <= release.releasedUntilWeek
    ? prepared.todayWeekNumber
    : release.releasedUntilWeek;
  return {
    planId: row.id,
    title: row.title,
    goalEvent: row.goal_event ?? plan.goal.distance ?? null,
    goalTimeSec: row.goal_time_sec ?? (Number.isFinite(plan.goal.seconds) ? plan.goal.seconds : null),
    weeks: row.weeks ?? rawPlan.weeksCount,
    startDate: start,
    raceDate: race,
    today: todayKst,
    phase,
    ddayLabel: assignedPlanDday(race, todayKst),
    startDdayLabel: phase === "upcoming" ? assignedPlanStartDday(start, todayKst) : null,
    todayDay,
    week: week
      ? { index: week.index, phaseName: week.phaseName, theme: week.theme, focus: week.focus }
      : null,
    completedToday: completed.includes(todayKst),
    progress,
    deliveryMode: release.deliveryMode,
    totalWeeks: release.totalWeeks,
    releasedUntilWeek: release.releasedUntilWeek,
    nextLockedWeek: release.nextLockedWeek,
    nextReleaseAtMs: prepared.nextReleaseAtMs,
    lockedToday: prepared.lockedToday,
    coachNote: week?.coachNote ?? prepared.weekNotes[noteWeekNumber]?.note ?? null,
  };
}

function parseTimestampMs(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function normalizeSeenDateKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const key = value.trim().slice(0, 10);
  return isDateKey(key) ? key : null;
}

/**
 * 오늘(KST)의 훈련 스케줄이 회원에게 공개된 상태인가.
 *  · 플랜 기간(start_date ~ race_date) 밖(시작 전·종료 후) → false
 *  · 일반 회원(066): 오늘이 속한 주차는 그 주 시작일 전 토요일 18:00 KST 에 이미 자동 공개된다 → true
 *  · 관리자(isAdmin): 저장된 공개 범위(weekly 의 released_until_week)를 그대로 따른다
 */
export function isTodayPlanSchedulePublished(
  row: PlanNavStateRow,
  todayKst: string,
  opts?: { isAdmin?: boolean },
): boolean {
  const start = String(row.start_date ?? "").slice(0, 10);
  const race = String(row.race_date ?? "").slice(0, 10);
  if (!isDateKey(start) || !isDateKey(race) || !isDateKey(todayKst)) return false;
  if (todayKst < start || todayKst > race) return false;
  if (!opts?.isAdmin) {
    // 066 — 오늘이 플랜 기간 안이면 오늘이 속한 주차의 토요일 18:00 게이트는 이미 지났다(자동 공개)
    return true;
  }
  const release = resolvePlanRelease(
    {
      delivery_mode: row.delivery_mode ?? null,
      released_until_week: row.released_until_week ?? null,
      weeks: row.weeks ?? null,
    },
    row.weeks ?? undefined,
  );
  if (release.deliveryMode === "weekly") {
    // 주차는 시작일부터 7일씩 — 오늘이 아직 공개되지 않은 주차면 오늘의 훈련이 아직 올라오지 않았다
    const todayWeek = Math.floor(diffDateKeys(start, todayKst) / 7) + 1;
    if (todayWeek > release.releasedUntilWeek) return false;
  }
  return true;
}

/**
 * 상단 헤더 「오늘의 훈련」 아이콘 「불」 상태 — null 이면 아이콘 미노출.
 *  · 활성(active) + 비만료(race_date >= 오늘 KST) 플랜이 없으면 null.
 *  · 오늘(KST) 스케줄이 아직 공개되지 않은 상태(시작 전 · 잠긴 주차) → "off".
 *  · 불 ON("lit") — 아래 중 하나라도 해당할 때:
 *      1) 아직 한 번도 확인하지 않았거나(member_seen_at 없음),
 *         확인 이후 회원에게 알릴 새 변경이 들어온 경우(last_notified_at > member_seen_at
 *         — 신규 배정 · 코치 스케줄/근력 수정 · 다음 주차 공개)
 *      2) 오늘(KST)이 공개된 훈련일인데 오늘 아직 확인하지 않은 경우(member_seen_date !== today)
 *  · 그 외(이미 확인했고 이후 신규 변경 없음) → "off".
 *  · 회원 본인의 완료 체크(completed_dates)는 알림 판정에 쓰지 않는다 — 눌러서 본 뒤 완료 체크해도 불이 다시 켜지지 않는다.
 */
export function buildPlanNavState(
  row: PlanNavStateRow,
  todayKst: string,
  opts?: { isAdmin?: boolean },
): PlanNavState | null {
  if (!isAssignedPlanVisibleToMember(row, todayKst)) return null;
  const start = String(row.start_date ?? "").slice(0, 10);
  const race = String(row.race_date ?? "").slice(0, 10);
  if (!isDateKey(start) || !isDateKey(race) || !isDateKey(todayKst)) return null;
  if (!isTodayPlanSchedulePublished(row, todayKst, opts)) return "off";

  const seenAtMs = parseTimestampMs(row.member_seen_at);
  const notifiedAtMs = parseTimestampMs(row.last_notified_at);
  // 1) 처음 보는 배정이거나, 확인한 뒤 코치·관리자의 새 변경이 들어왔다
  if (seenAtMs == null) return "lit";
  if (notifiedAtMs != null && notifiedAtMs > seenAtMs) return "lit";
  // 2) 새 날짜가 열렸는데 오늘은 아직 확인하지 않았다
  if (normalizeSeenDateKey(row.member_seen_date) !== todayKst) return "lit";
  return "off";
}

/** /my-plan 화면 전체 모델 — 노출 자격 없으면 null */
export function buildMemberAssignedPlan(
  row: AssignedPlanRow,
  todayKst: string,
  opts?: { reviews?: PlanWeekReviewLite[] } & MemberReleaseGateOptions,
): MemberAssignedPlan | null {
  if (!isAssignedPlanVisibleToMember(row, todayKst)) return null;
  const rawPlan = parseAssignedPlanJson(row.plan_json);
  if (!rawPlan) return null;
  const prepared = prepareMemberPlanForDate(rawPlan, row, opts?.reviews ?? [], todayKst, opts);
  const strengthIncluded = rawPlan.strengthIncluded === true;
  // 엘리트 코칭 엔진 2단계 — 「러닝만」 배정이면 모드 플래그를 무시한다(러닝만 또는 모드 OFF → 발목 루틴 완전 숨김)
  const eliteStrengthMode = strengthIncluded && rawPlan.eliteStrengthMode === true;
  // 🔒 보강운동 전체 블라인드 — 일반 회원(비관리자) 응답에서는 배정 플랜의 보강운동 포함 여부와 무관하게
  //    근력·보강운동 데이터(일일 strength · 원칙 · eliteStrengthMode)를 서버에서 전부 벗긴다(서버 레벨 제어).
  //    관리자(platform_role === 'admin' / isAdmin)는 저장된 원본 그대로 받는다.
  const plan = !opts?.isAdmin
    ? {
        ...stripWeeklySignalsFromPlan(prepared.plan),
        strengthIncluded: false,
        eliteStrengthMode: false,
        principles: prepared.plan.principles.filter((rule) => rule.id !== "strength"),
        // 분석 출처 표(시리즈별 주간 배치 설명)에 근력 표현이 섞여 있어 일반 회원 응답에서는 비운다
        sources: [],
        weeks: prepared.plan.weeks.map((w) => ({
          ...w,
          days: w.days.map((d) => (d.strength ? { ...d, strength: null } : d)),
        })),
      }
    : stripWeeklySignalsFromPlan(prepared.plan);
  const { release } = prepared;
  const start = rowStart(row);
  const race = rowRace(row);
  const completedDates = normalizeCompletedDates(row.completed_dates, start, race);
  const progress = computePlanProgress({ start_date: start, race_date: race }, completedDates);
  const phase: "upcoming" | "ongoing" = todayKst < start ? "upcoming" : "ongoing";
  return {
    id: row.id,
    title: row.title,
    goalEvent: row.goal_event ?? plan.goal.distance ?? null,
    goalTimeSec: row.goal_time_sec ?? (Number.isFinite(plan.goal.seconds) ? plan.goal.seconds : null),
    weeks: row.weeks ?? rawPlan.weeksCount,
    startDate: start,
    raceDate: race,
    completedDates,
    progress,
    today: todayKst,
    phase,
    ddayLabel: assignedPlanDday(race, todayKst),
    startDdayLabel: phase === "upcoming" ? assignedPlanStartDday(start, todayKst) : null,
    assignedAt: row.created_at,
    updatedAt: row.updated_at,
    plan,
    deliveryMode: release.deliveryMode,
    totalWeeks: release.totalWeeks,
    releasedUntilWeek: release.releasedUntilWeek,
    nextLockedWeek: release.nextLockedWeek,
    lockedWeeksCount: release.lockedWeeksCount,
    nextReleaseAtMs: prepared.nextReleaseAtMs,
    weekNotes: prepared.weekNotes,
    feedbackByWeek: prepared.feedbackByWeek,
    raceSetup: readPlanRaceSetup(rawPlan, race),
    strengthIncluded: opts?.isAdmin ? strengthIncluded : false,
    eliteStrengthMode: opts?.isAdmin ? eliteStrengthMode : false,
    dailyConditionsByDate: normalizeDailyConditionsByDate(rawPlan.dailyConditionsByDate),
  };
}

/** 회원 응답 plan 에서 주차별 신호 저장(plan_json 루트 weeklySignalsByWeek)을 벗긴다 — 회원에게는 feedbackByWeek[n].signals 로만 전달 */
function stripWeeklySignalsFromPlan(plan: MemberTrainingPlan): MemberTrainingPlan {
  if (!("weeklySignalsByWeek" in plan)) return plan;
  const copy = { ...plan };
  delete copy.weeklySignalsByWeek;
  return copy;
}

/** 관리자 목록 요약 행 — redsSignalsByWeek 를 넘기면 RED-S 신호 배지·상세 권고가 채워진다(관리자 목록 API 의 plan_json->weeklySignalsByWeek 선택값) */
export function buildAdminAssignedPlanSummary(
  row: Omit<AssignedPlanRow, "plan_json">,
  meta: AdminAssignedPlanMeta,
  todayKst: string,
  extras?: { weeklySignalsByWeek?: unknown; locale?: string | null },
): AdminAssignedPlanSummary {
  const locale = extras?.locale ?? "ko";
  const progress = computePlanProgress(row, row.completed_dates);
  const release = resolvePlanRelease(row, row.weeks ?? 1);
  // 엘리트 코칭 엔진 3단계 — RED-S 브레이크 신호 배지(2개↑ 노랑 / 3개↑ 또는 2주 연속 2개↑ 주황)
  const redsBrake = buildRedsAdminSummary(
    evaluateRedsBrake({
      currentWeek: redsWeekNumberForDate(rowStart(row), todayKst),
      signalsByWeek: extras?.weeklySignalsByWeek,
    }),
    { locale },
  );
  return {
    id: row.id,
    memberId: row.member_id,
    memberName: meta.memberName,
    memberCrews: meta.memberCrews,
    assignedBy: row.assigned_by,
    assignedByName: meta.assignedByName ?? null,
    title: row.title,
    goalEvent: row.goal_event,
    goalTimeSec: row.goal_time_sec,
    weeks: row.weeks,
    startDate: rowStart(row),
    raceDate: rowRace(row),
    status: row.status,
    badge: assignedPlanAdminBadge(row, todayKst, locale),
    progress,
    deliveryMode: release.deliveryMode,
    totalWeeks: release.totalWeeks,
    releasedUntilWeek: release.releasedUntilWeek,
    nextLockedWeek: release.nextLockedWeek,
    releaseBadgeLabel: releaseBadgeLabel(release, locale),
    redsBrake,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/* ------------------------------------------------------------------ */
/*  입력 정규화 (관리자 API)                                             */
/* ------------------------------------------------------------------ */

export function normalizeMemberIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const id = item.trim();
    if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id)) out.add(id);
  }
  return Array.from(out);
}

export type NormalizedAssignPlan = {
  title: string;
  goalEvent: string | null;
  goalTimeSec: number | null;
  weeks: number;
  startDate: string;
  raceDate: string;
  /** 070 — 관리자가 고른 「러닝 + 근력·보강운동 포함」 여부(기본 false = 러닝만) */
  includeStrength: boolean;
  /** 엘리트 코칭 엔진 2단계 — ⚡ 엘리트 탄력·발목 강성 모드(러닝 + 근력·보강운동일 때만 유효) */
  eliteStrengthMode: boolean;
  planJson: TrainingPlan;
};

/**
 * 관리자 배정 요청의 플랜 페이로드 검증·정규화.
 *  · start_date = plan.weeks[0].startDate, race_date = plan.weeks 마지막 날의 마지막 day 날짜(플랜 마지막 날)
 *  · title 미지정이면 "풀 마라톤 3:30:00 (26주)" 자동 생성
 */
export function normalizeAssignPlanPayload(
  raw: unknown,
  locale?: string | null,
): { ok: true; value: NormalizedAssignPlan } | { ok: false; error: string } {
  const t = getMessages(locale).assignedPlan;
  if (!isRecord(raw)) return { ok: false, error: t.errNoSchedule };
  const plan = parseAssignedPlanJson(raw.planJson ?? raw.plan_json);
  if (!plan) return { ok: false, error: t.errInvalidSchedule };

  const firstWeek = plan.weeks[0];
  const lastWeek = plan.weeks[plan.weeks.length - 1];
  const startDate = String(firstWeek.startDate ?? "").slice(0, 10);
  const lastDay = lastWeek.days[lastWeek.days.length - 1];
  const raceDate = String(lastDay?.date ?? lastWeek.endDate ?? "").slice(0, 10);
  if (!isDateKey(startDate) || !isDateKey(raceDate) || raceDate < startDate) {
    return { ok: false, error: t.errInvalidPeriod };
  }

  const weeks = Number.isInteger(plan.weeksCount) && plan.weeksCount > 0 ? plan.weeksCount : plan.weeks.length;
  const goalEvent = typeof plan.goal.distance === "string" ? plan.goal.distance : null;
  const goalTimeSec = Number.isFinite(plan.goal.seconds) ? Math.round(plan.goal.seconds) : null;
  const requestedTitle = typeof raw.title === "string" ? raw.title.trim() : "";
  const autoTitle = `${plan.goal.label} ${plan.goal.timeLabel} (${weeks}주)`;
  const title = (requestedTitle || autoTitle).slice(0, 120).trim();
  if (!title) return { ok: false, error: t.errTitleRequired };

  const includeStrength =
    raw.includeStrength === true ||
    raw.include_strength === true ||
    raw.includeStrength === "true" ||
    plan.strengthIncluded === true;
  // plan_json 루트에 「보강운동 포함」 플래그를 저장한다(새 SQL 없이 JSONB 필드)
  plan.strengthIncluded = includeStrength;
  // 엘리트 코칭 엔진 2단계 — ⚡ 엘리트 탄력·발목 강성 모드(러닝만 배정이면 항상 OFF)
  const eliteRaw = raw.eliteStrengthMode ?? raw.elite_strength_mode;
  // 기본 OFF — 모드를 켜려면 요청이 명시해야 한다(planJson 안에 남은 과거 값으로 저절로 켜지지 않는다)
  const eliteRequested = eliteRaw === true || eliteRaw === "true";
  const eliteStrengthMode = includeStrength && eliteRequested;
  plan.eliteStrengthMode = eliteStrengthMode;

  return {
    ok: true,
    value: { title, goalEvent, goalTimeSec, weeks, startDate, raceDate, includeStrength, eliteStrengthMode, planJson: plan },
  };
}

/* ------------------------------------------------------------------ */
/*  배정 플랜 수정(편집) — 입력 복원 · plan_json 병합 · 완료 체크 보존         */
/* ------------------------------------------------------------------ */

const EDIT_GOAL_DISTANCES = ["full", "half", "10k", "5k"] as const;
const EDIT_WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"] as const;
const EDIT_DURATIONS = ["6m", "5m", "4m", "3m", "2m", "1m"] as const;
const EDIT_STRENGTH_LEVELS = [1, 2, 3, 4, 5] as const;
const EDIT_MUSCLE_CONDITIONS = ["good", "fatigued", "sore", "recovering"] as const;
const EDIT_WEIGHT_TIERS = ["general", "competitive", "elite"] as const;

function readPlanRootRecord(rawPlan: unknown): Record<string, unknown> | null {
  let value = rawPlan;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return isRecord(value) ? value : null;
}

function pickFromList<T extends string | number>(value: unknown, list: readonly T[], fallback: T): T {
  return (list as readonly unknown[]).includes(value) ? (value as T) : fallback;
}

function positiveNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * 저장된 plan_json 에서 `/pace/planner` 입력 폼을 그대로 복원할 PlannerInput 을 읽는다.
 *  · plan_json.input(생성 당시 설정)을 최우선으로 쓰고, 빠진 값은 플랜 메타(goal·weeks·기간)로 보완한다.
 *  · 값이 깨졌거나 오래된 스케줄이어도 수정 폼이 열리도록 각 필드를 안전한 기본값으로 정규화한다.
 */
export function readPlannerInputForEdit(rawPlan: unknown, fallbackStartDate = ""): PlannerInput | null {
  const root = readPlanRootRecord(rawPlan);
  if (!root) return null;
  const rawInput = isRecord(root.input) ? root.input : {};
  const goal = isRecord(root.goal) ? root.goal : {};
  const firstWeek = Array.isArray(root.weeks) && isRecord(root.weeks[0]) ? root.weeks[0] : null;

  const goalDistance = pickFromList<string>(rawInput.goalDistance ?? goal.distance, EDIT_GOAL_DISTANCES, "full") as PlannerInput["goalDistance"];
  const goalSeconds = Math.round(positiveNumber(rawInput.goalSeconds) ?? positiveNumber(goal.seconds) ?? 3 * 3600 + 30 * 60);
  const currentDistance = (EDIT_GOAL_DISTANCES as readonly string[]).includes(String(rawInput.currentDistance))
    ? (rawInput.currentDistance as PlannerInput["currentDistance"])
    : null;
  const currentSeconds = currentDistance ? positiveNumber(rawInput.currentSeconds) : null;

  const rawPointDays = Array.isArray(rawInput.pointDays)
    ? rawInput.pointDays.filter((d): d is string => typeof d === "string")
    : [];
  const pickedPointDays = Array.from(new Set(rawPointDays.filter((d) => (EDIT_WEEKDAYS as readonly string[]).includes(d))));
  const pointDays = (pickedPointDays.length >= 2 ? pickedPointDays.slice(0, 3) : ["목", "일"]) as PlannerInput["pointDays"];

  const daysPerWeekRaw = Number(rawInput.daysPerWeek);
  const daysPerWeek = [3, 4, 5, 6].includes(daysPerWeekRaw) ? Math.round(daysPerWeekRaw) : 5;
  const heightRaw = positiveNumber(rawInput.heightCm);
  const heightCm = heightRaw != null && heightRaw >= 120 && heightRaw <= 220 ? heightRaw : 175;
  const weightRaw = positiveNumber(rawInput.weightKg);
  const weightKg = weightRaw != null && weightRaw >= 30 && weightRaw <= 200 ? weightRaw : 70;

  const weeklyKmRaw = positiveNumber(rawInput.weeklyKm);
  const weeklyKm = weeklyKmRaw != null && weeklyKmRaw >= 5 && weeklyKmRaw <= 250 ? weeklyKmRaw : null;
  const ageRaw = positiveNumber(rawInput.age);
  const age = ageRaw != null && ageRaw >= 10 && ageRaw <= 90 ? Math.round(ageRaw) : null;
  const bodyFatRaw = positiveNumber(rawInput.bodyFatPct);
  const bodyFatPct = bodyFatRaw != null && bodyFatRaw >= 3 && bodyFatRaw <= 60 ? bodyFatRaw : null;
  const maxHrRaw = positiveNumber(rawInput.maxHr);
  const maxHr = maxHrRaw != null && maxHrRaw >= 140 && maxHrRaw <= 210 ? Math.round(maxHrRaw) : null;

  const weeksOverrideRaw = Number(rawInput.weeksOverride);
  const weeksOverride =
    Number.isInteger(weeksOverrideRaw) && weeksOverrideRaw >= 4 && weeksOverrideRaw <= 26 ? weeksOverrideRaw : null;

  const startCandidates = [rawInput.startDate, firstWeek?.startDate, fallbackStartDate];
  let startDate = "";
  for (const candidate of startCandidates) {
    const key = String(candidate ?? "").slice(0, 10);
    if (isDateKey(key)) {
      startDate = key;
      break;
    }
  }
  if (!startDate) return null;

  return {
    athleteName: typeof rawInput.athleteName === "string" ? rawInput.athleteName : "",
    goalDistance,
    goalSeconds,
    currentDistance,
    currentSeconds: currentSeconds != null ? Math.round(currentSeconds) : null,
    weeklyKm,
    daysPerWeek,
    pointDays,
    gender: rawInput.gender === "female" ? "female" : "male",
    heightCm,
    weightKg,
    weightTier: pickFromList<string>(rawInput.weightTier, EDIT_WEIGHT_TIERS, "general") as PlannerInput["weightTier"],
    strengthLevel: pickFromList<number>(Number(rawInput.strengthLevel), EDIT_STRENGTH_LEVELS, 3) as PlannerInput["strengthLevel"],
    muscleCondition: pickFromList<string>(
      rawInput.muscleCondition,
      EDIT_MUSCLE_CONDITIONS,
      "good",
    ) as PlannerInput["muscleCondition"],
    age,
    bodyFatPct,
    maxHr,
    duration: pickFromList<string>(rawInput.duration, EDIT_DURATIONS, "4m") as PlannerInput["duration"],
    startDate,
    weeksOverride,
    eliteStrengthMode: root.eliteStrengthMode === true || rawInput.eliteStrengthMode === true,
    // 4단계 훈련 강도·양 — plan_json.input 우선, 없으면 루트 intensityMode, 둘 다 없으면 balanced 로 하위호환
    intensityMode: isPlannerIntensityMode(rawInput.intensityMode)
      ? rawInput.intensityMode
      : isPlannerIntensityMode(root.intensityMode)
        ? root.intensityMode
        : "balanced",
    // 러닝 경력 · 부상 상태 — input 우선, 없으면 루트 저장값, 둘 다 없으면 미지정(null)
    runningExperience: isPlannerRunningExperience(rawInput.runningExperience)
      ? rawInput.runningExperience
      : isPlannerRunningExperience(root.runningExperience)
        ? root.runningExperience
        : null,
    injuryStatus: isPlannerInjuryStatus(rawInput.injuryStatus)
      ? rawInput.injuryStatus
      : isPlannerInjuryStatus(root.injuryStatus)
        ? root.injuryStatus
        : null,
  };
}

/**
 * 수정 저장용 plan_json 합성 — 새로 생성한 스케줄(newPlan)을 기준으로 하되
 *  · 기존 plan_json 루트의 메타(strengthIncluded · raceSetup · releasedWeeks 등)는 그대로 보존한다.
 *  · includeStrength 가 boolean 으로 주어지면 그 값을, 아니면 기존 strengthIncluded 값을 유지한다.
 *  · 「다음 주 발행」으로 쌓인 주간 조정·코치 메모는 plan_id 가 같으므로 별도 테이블에 그대로 남는다.
 */
export function mergeEditedPlanJson(
  existingPlanJson: unknown,
  newPlan: TrainingPlan,
  opts?: { includeStrength?: boolean | null; eliteStrengthMode?: boolean | null },
): TrainingPlan {
  const oldRoot = readPlanRootRecord(existingPlanJson) ?? {};
  const merged: Record<string, unknown> = { ...oldRoot, ...(newPlan as unknown as Record<string, unknown>) };
  if (typeof opts?.includeStrength === "boolean") merged.strengthIncluded = opts.includeStrength;
  else if (oldRoot.strengthIncluded !== undefined) merged.strengthIncluded = oldRoot.strengthIncluded === true;
  if (typeof opts?.eliteStrengthMode === "boolean") merged.eliteStrengthMode = opts.eliteStrengthMode;
  else if (oldRoot.eliteStrengthMode !== undefined) merged.eliteStrengthMode = oldRoot.eliteStrengthMode === true;
  // 러닝만 배정이면 모드 플래그는 항상 OFF
  if (merged.strengthIncluded !== true) merged.eliteStrengthMode = false;
  return merged as unknown as TrainingPlan;
}

/** 관리자 수정 폼 복원용 상세 모델 — 요약 + 저장 입력 · 보강운동 포함 · 대회 설정 · 완료 날짜(새 기간과 겹치는 날짜) */
export function buildAdminAssignedPlanDetail(
  row: AssignedPlanRow,
  meta: AdminAssignedPlanMeta,
  todayKst: string,
  locale?: string | null,
): AdminAssignedPlanDetail {
  const rawPlan = parseAssignedPlanJson(row.plan_json);
  const summary = buildAdminAssignedPlanSummary(row, meta, todayKst, {
    weeklySignalsByWeek: rawPlan?.weeklySignalsByWeek,
    locale,
  });
  const start = rowStart(row);
  const race = rowRace(row);
  return {
    ...summary,
    strengthIncluded: rawPlan?.strengthIncluded === true,
    eliteStrengthMode: rawPlan?.strengthIncluded === true && rawPlan?.eliteStrengthMode === true,
    input: readPlannerInputForEdit(row.plan_json, start),
    raceSetup: rawPlan ? readPlanRaceSetup(rawPlan, race) : null,
    completedDates: normalizeCompletedDates(row.completed_dates, start, race),
  };
}

/** 관리자 상태 변경 값 해석 — action(pause|resume|archive) 또는 status */
/** "11km" · "10.5km" — training-planner.formatKm 과 같은 표기 (클라이언트 번들 경량화용 로컬 헬퍼) */
export function formatPlanKm(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "-";
  return `${Number.isInteger(v) ? v : v.toFixed(1)}km`;
}

/** minutes → "1시간 20분" (en: "1h 20m") */
export function formatPlanDurationLabel(minutes: number | null | undefined, locale?: string | null): string {
  if (minutes == null || minutes <= 0) return "-";
  const t = getMessages(locale).assignedPlan;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h > 0 ? formatMessage(t.durationHoursMinutes, { h, m }) : formatMessage(t.durationMinutes, { m });
}

/** "2026-12-28" → "2026.12.28 (월)" (en: "2026.12.28 (Mon)") */
export function formatPlanDateLabel(dateKey: string | null | undefined, locale?: string | null): string {
  const key = String(dateKey ?? "").slice(0, 10);
  if (!isDateKey(key)) return "-";
  const wd = (locale === "en" ? WEEKDAYS_EN : WEEKDAYS_KO)[weekdayOfDateKey(key)];
  return formatMessage(getMessages(locale).assignedPlan.dateLabel, {
    date: `${key.slice(0, 4)}.${key.slice(5, 7)}.${key.slice(8, 10)}`,
    wd,
  });
}

/** "2026-12-28" → "2026년 12월 28일 (월)" (en: "Dec 28, 2026 (Mon)") */
export function formatPlanDateLong(dateKey: string | null | undefined, locale?: string | null): string {
  const key = String(dateKey ?? "").slice(0, 10);
  if (!isDateKey(key)) return "-";
  const en = locale === "en";
  const wd = (en ? WEEKDAYS_EN : WEEKDAYS_KO)[weekdayOfDateKey(key)];
  const year = Number(key.slice(0, 4));
  const monthNum = Number(key.slice(5, 7));
  return formatMessage(getMessages(locale).assignedPlan.dateLong, {
    year,
    month: en ? MONTHS_EN[monthNum - 1] : monthNum,
    day: Number(key.slice(8, 10)),
    wd,
  });
}

export function resolveNextAssignedPlanStatus(body: {
  action?: unknown;
  status?: unknown;
}): AssignedPlanStatus | null {
  const action = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";
  if (action === "pause") return "paused";
  if (action === "resume") return "active";
  if (action === "archive") return "archived";
  const status = typeof body.status === "string" ? body.status.trim() : "";
  if ((ASSIGNED_PLAN_STATUSES as readonly string[]).includes(status)) return status as AssignedPlanStatus;
  return null;
}
