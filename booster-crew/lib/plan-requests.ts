/**
 * 크루원 — 「간편 스케줄 신청 링크」(/plan-request) · 관리자 「받은 신청 불러오기」 순수 도메인 로직
 *
 *  · 작성자(회원)가 /plan-request 에서 이름 · 키/체중 · 목표 대회(공용 대회 연관검색) · 종목 · 목표 기록 ·
 *    메인(포인트) 훈련 가능 요일 · 한 줄 메모를 적어 제출하면 crew_site_settings(key = training_plan_requests)
 *    JSONB 에 저장되고, 총관리자가 /pace/planner 의 「📥 받은 스케줄 신청」에서 불러와 폼을 자동 세팅한다.
 *  · 새 SQL·마이그레이션 없음 — 기존 crew_site_settings(key/value JSONB) 사용.
 *  · 클라이언트(신청 폼 · 플래너 연관검색) · 서버(API 저장/삭제) · 단위 테스트가 같은 함수를 쓴다. DB 접근 없음.
 */
import {
  addDaysToDateKey,
  diffDateKeys,
  isDateKey,
  todayKstDateKey,
} from '@/lib/kst';
import {
  calcAgeFromBirth,
  formatRecordTime,
  genderFromDigit,
} from '@/lib/official-records';
import {
  PLANNER_DURATIONS,
  PLANNER_GOAL_DISTANCES,
  PLANNER_WEEKDAYS,
  type PlannerDurationKey,
  type PlannerGender,
  type PlannerGoalDistance,
  type PlannerWeekday,
} from '@/lib/training-planner-patterns';
import {
  RACE_DISTANCES,
  computePbVdot,
  formatRaceTime,
  validateRaceInput,
  type RaceDistanceKey,
} from '@/lib/vdot';
import {
  normalizePointDays,
  isPlannerIntensityMode,
  isPlannerInjuryStatus,
  isPlannerRunningExperience,
  PLANNER_INTENSITY_MODE_LABELS,
  PLANNER_RUNNING_EXPERIENCE_LABELS,
  PLANNER_INJURY_STATUS_LABELS,
  type PlannerInput,
  type PlannerIntensityMode,
  type PlannerInjuryStatus,
  type PlannerRunningExperience,
} from '@/lib/training-planner';

/* ------------------------------------------------------------------ */
/*  상수                                                               */
/* ------------------------------------------------------------------ */

export const PLAN_REQUESTS_SETTING_KEY = 'training_plan_requests';
export const MAX_STORED_PLAN_REQUESTS = 300;
export const MAX_POINT_DAYS = 3;
export const MIN_POINT_DAYS = 1;
export const MAX_NAME_LEN = 30;
export const MAX_GOAL_RACE_NAME_LEN = 60;
export const MAX_MEMO_LEN = 200;
export const PLAN_REQUEST_INTENSITY_ERROR =
  '선호 훈련 강도는 보수적 · 보통 · 공격적 · 매우 공격적 중에서 선택해 주세요.';
export const PLAN_REQUEST_RUNNING_EXPERIENCE_ERROR =
  '러닝 경력은 입문 · 중급 · 경험자 중에서 선택해 주세요.';
export const PLAN_REQUEST_INJURY_STATUS_ERROR =
  '최근 부상 상태는 없음 · 가벼운 통증 · 부상 회복 중 중에서 선택해 주세요.';
export const MEMBER_SEARCH_LIMIT = 8;
export const RACE_SEARCH_LIMIT = 6;
export const MIN_HEIGHT_CM = 120;
export const MAX_HEIGHT_CM = 220;
export const MIN_WEIGHT_KG = 30;
export const MAX_WEIGHT_KG = 200;
export const RECENT_MILEAGE_WINDOW_DAYS = 7;

/** 연속된 요일(예: 화·수, 토·일, 일·월) 선택을 막을 때 보여 주는 간결한 이유 */
export const CONSECUTIVE_POINT_DAY_MESSAGE =
  '고강도(포인트) 훈련은 회복 시간이 필요해서 연달아 붙일 수 없어요. 하루 이상 띄워서 골라 주세요.';
export const MAX_POINT_DAYS_MESSAGE = '메인 훈련 요일은 최대 3일까지 고를 수 있어요.';
export const MIN_POINT_DAYS_MESSAGE = '메인 훈련(포인트) 가능한 요일을 하나 이상 골라 주세요.';

/* ------------------------------------------------------------------ */
/*  목표 종목                                                           */
/* ------------------------------------------------------------------ */

export const PLAN_REQUEST_EVENTS = ['full', 'half', '10k', '5k'] as const;
export type PlanRequestEvent = (typeof PLAN_REQUEST_EVENTS)[number];

export const PLAN_REQUEST_EVENT_LABELS: Record<PlanRequestEvent, string> = {
  full: '풀',
  half: '하프',
  '10k': '10km',
  '5k': '5km',
};

export function isPlanRequestEvent(value: unknown): value is PlanRequestEvent {
  return value === 'full' || value === 'half' || value === '10k' || value === '5k';
}

/* ------------------------------------------------------------------ */
/*  메인(포인트) 훈련 요일 — 연속(월~일 + 일·월 순환) 선택 차단           */
/* ------------------------------------------------------------------ */

export function normalizeWeekdayList(raw: unknown): PlannerWeekday[] {
  if (!Array.isArray(raw)) return [];
  const picked = new Set<string>();
  for (const v of raw) {
    const s = String(v ?? '').trim();
    if ((PLANNER_WEEKDAYS as readonly string[]).includes(s)) picked.add(s);
  }
  return PLANNER_WEEKDAYS.filter((d) => picked.has(d));
}

export function weekdayIndex(day: PlannerWeekday): number {
  return PLANNER_WEEKDAYS.indexOf(day);
}

/** 두 요일이 달력에서 붙어 있는지 — 일(6)·월(0) 순환도 연속으로 본다 */
export function weekdaysAreAdjacent(a: PlannerWeekday, b: PlannerWeekday): boolean {
  const ia = weekdayIndex(a);
  const ib = weekdayIndex(b);
  if (ia < 0 || ib < 0 || ia === ib) return false;
  const diff = Math.abs(ia - ib);
  return diff === 1 || diff === PLANNER_WEEKDAYS.length - 1;
}

/** 선택 요일 중 붙어 있는 쌍(예: ['토','일'] · ['일','월'])을 찾는다 — 없으면 null */
export function findAdjacentWeekdayPair(days: readonly PlannerWeekday[]): [PlannerWeekday, PlannerWeekday] | null {
  const list = normalizeWeekdayList(days);
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      if (weekdaysAreAdjacent(list[i], list[j])) return [list[i], list[j]];
    }
  }
  return null;
}

/** 요일 토글 — 연속이거나 최대 3일을 넘으면 선택을 막고 간결한 이유를 돌려준다 */
export function togglePlanPointDay(
  days: readonly PlannerWeekday[],
  day: PlannerWeekday,
): { days: PlannerWeekday[]; error: string | null } {
  const current = normalizeWeekdayList(days);
  if (!(PLANNER_WEEKDAYS as readonly string[]).includes(day)) {
    return { days: current, error: null };
  }
  if (current.includes(day)) {
    return { days: current.filter((d) => d !== day), error: null };
  }
  if (current.length >= MAX_POINT_DAYS) {
    return { days: current, error: MAX_POINT_DAYS_MESSAGE };
  }
  if (current.some((d) => weekdaysAreAdjacent(d, day))) {
    return { days: current, error: CONSECUTIVE_POINT_DAY_MESSAGE };
  }
  return { days: PLANNER_WEEKDAYS.filter((d) => current.includes(d) || d === day), error: null };
}

/** 저장·제출용 요일 검증 — 개수(1~3) · 연속 여부 */
export function pointDaysError(days: unknown): string | null {
  if (!Array.isArray(days)) return MIN_POINT_DAYS_MESSAGE;
  const unique: string[] = [];
  for (const v of days) {
    const s = String(v ?? '').trim();
    if ((PLANNER_WEEKDAYS as readonly string[]).includes(s) && !unique.includes(s)) unique.push(s);
  }
  if (unique.length < MIN_POINT_DAYS) return MIN_POINT_DAYS_MESSAGE;
  if (unique.length > MAX_POINT_DAYS) return MAX_POINT_DAYS_MESSAGE;
  if (findAdjacentWeekdayPair(unique as PlannerWeekday[])) return CONSECUTIVE_POINT_DAY_MESSAGE;
  return null;
}

/* ------------------------------------------------------------------ */
/*  신청서 입력 · 저장 레코드                                           */
/* ------------------------------------------------------------------ */

export type PlanRequestInput = {
  name: string;
  heightCm: number;
  weightKg: number;
  goalEvent: PlanRequestEvent;
  goalSeconds: number;
  goalRaceName: string | null;
  /** YYYY-MM-DD */
  goalRaceDate: string | null;
  /** 공용 대회 일정(crew_shared_marathons) id — 직접 입력이면 null */
  goalRaceId: string | null;
  pointDays: PlannerWeekday[];
  memo: string | null;
  /** 회원이 고른 선호 훈련 강도·양(선택) — 없으면 기존과 같은 보통(balanced)으로 해석한다. */
  intensityMode?: PlannerIntensityMode;
  /** 회원이 고른 러닝 경력(선택) — 없으면 기록하지 않는다. */
  runningExperience?: PlannerRunningExperience;
  /** 회원이 고른 최근 부상 상태(선택) — 없으면 기록하지 않는다. */
  injuryStatus?: PlannerInjuryStatus;
};

export type PlanRequestRecord = PlanRequestInput & {
  id: string;
  /** ISO 시각 */
  createdAt: string;
  /** 로그인·가입 회원 이름 매칭으로 연결된 crew_members.id — 없으면 null */
  memberId: string | null;
};

export type PlanRequestValidation =
  | { ok: true; value: PlanRequestInput }
  | { ok: false; error: string };

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function toNumber(value: unknown): number | null {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** 실제 달력에 있는 YYYY-MM-DD 인지 */
export function isValidDateKey(value: unknown): value is string {
  const key = String(value ?? '').trim();
  if (!isDateKey(key)) return false;
  const [y, m, d] = key.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}

const UUID_LIKE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validatePlanRequestInput(
  raw: unknown,
  opts: { todayKey?: string } = {},
): PlanRequestValidation {
  const todayKey = opts.todayKey && isValidDateKey(opts.todayKey) ? opts.todayKey : todayKstDateKey();
  const body = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

  const name = cleanText(body.name);
  if (!name) return { ok: false, error: '이름을 입력해 주세요.' };
  if (name.length > MAX_NAME_LEN) {
    return { ok: false, error: `이름은 ${MAX_NAME_LEN}자 이내로 입력해 주세요.` };
  }

  const heightRaw = toNumber(body.heightCm ?? body.height_cm ?? body.height);
  if (heightRaw == null || heightRaw < MIN_HEIGHT_CM || heightRaw > MAX_HEIGHT_CM) {
    return { ok: false, error: `키는 ${MIN_HEIGHT_CM}~${MAX_HEIGHT_CM}cm 사이로 입력해 주세요.` };
  }
  const weightRaw = toNumber(body.weightKg ?? body.weight_kg ?? body.weight);
  if (weightRaw == null || weightRaw < MIN_WEIGHT_KG || weightRaw > MAX_WEIGHT_KG) {
    return { ok: false, error: `체중은 ${MIN_WEIGHT_KG}~${MAX_WEIGHT_KG}kg 사이로 입력해 주세요.` };
  }

  const eventRaw = String(body.goalEvent ?? body.goal_event ?? body.event ?? '').trim();
  if (!isPlanRequestEvent(eventRaw)) return { ok: false, error: '목표 종목을 선택해 주세요.' };
  const goalEvent: PlanRequestEvent = eventRaw;

  const goalSecondsRaw = toNumber(body.goalSeconds ?? body.goal_seconds);
  if (goalSecondsRaw == null || !Number.isFinite(goalSecondsRaw) || goalSecondsRaw <= 0) {
    return { ok: false, error: '목표 기록(시:분:초)을 입력해 주세요.' };
  }
  const goalSeconds = Math.round(goalSecondsRaw);
  const raceCheck = validateRaceInput(goalEvent as RaceDistanceKey, goalSeconds);
  if (!raceCheck.ok) return { ok: false, error: `목표 기록: ${raceCheck.message}` };

  const goalRaceNameRaw = cleanText(body.goalRaceName ?? body.goal_race_name ?? body.raceName);
  if (goalRaceNameRaw.length > MAX_GOAL_RACE_NAME_LEN) {
    return { ok: false, error: `목표 대회 이름은 ${MAX_GOAL_RACE_NAME_LEN}자 이내로 입력해 주세요.` };
  }

  const raceDateRaw = String(body.goalRaceDate ?? body.goal_race_date ?? body.raceDate ?? '').trim().slice(0, 10);
  let goalRaceDate: string | null = null;
  if (raceDateRaw) {
    if (!isValidDateKey(raceDateRaw)) return { ok: false, error: '목표 대회 날짜를 확인해 주세요.' };
    if (raceDateRaw < todayKey) {
      return { ok: false, error: '목표 대회 날짜는 오늘 이후로 골라 주세요.' };
    }
    goalRaceDate = raceDateRaw;
  }

  const raceIdRaw = String(body.goalRaceId ?? body.goal_race_id ?? body.raceId ?? '').trim();
  const goalRaceId = UUID_LIKE_RE.test(raceIdRaw) ? raceIdRaw : null;

  const daysErr = pointDaysError(body.pointDays ?? body.point_days);
  if (daysErr) return { ok: false, error: daysErr };
  const pointDays = normalizeWeekdayList(body.pointDays ?? body.point_days);

  const memoRaw = cleanText(body.memo);
  if (memoRaw.length > MAX_MEMO_LEN) {
    return { ok: false, error: `메모는 ${MAX_MEMO_LEN}자 이내로 적어 주세요.` };
  }

  // 선호 훈련 강도·양(선택) — 비어 있으면 기록하지 않는다(기존 신청서·레코드 형식 그대로 유지).
  const intensityRaw = body.intensityMode ?? body.intensity_mode;
  let intensityMode: PlannerIntensityMode | undefined = undefined;
  if (intensityRaw !== undefined && intensityRaw !== null && String(intensityRaw).trim() !== '') {
    const value = String(intensityRaw).trim();
    if (!isPlannerIntensityMode(value)) return { ok: false, error: PLAN_REQUEST_INTENSITY_ERROR };
    intensityMode = value;
  }

  // 러닝 경력(선택) — 비어 있으면 기록하지 않는다.
  const experienceRaw = body.runningExperience ?? body.running_experience;
  let runningExperience: PlannerRunningExperience | undefined = undefined;
  if (experienceRaw !== undefined && experienceRaw !== null && String(experienceRaw).trim() !== '') {
    const value = String(experienceRaw).trim();
    if (!isPlannerRunningExperience(value)) return { ok: false, error: PLAN_REQUEST_RUNNING_EXPERIENCE_ERROR };
    runningExperience = value;
  }

  // 최근 부상 상태(선택) — 비어 있으면 기록하지 않는다.
  const injuryRaw = body.injuryStatus ?? body.injury_status;
  let injuryStatus: PlannerInjuryStatus | undefined = undefined;
  if (injuryRaw !== undefined && injuryRaw !== null && String(injuryRaw).trim() !== '') {
    const value = String(injuryRaw).trim();
    if (!isPlannerInjuryStatus(value)) return { ok: false, error: PLAN_REQUEST_INJURY_STATUS_ERROR };
    injuryStatus = value;
  }

  const value: PlanRequestInput = {
    name,
    heightCm: Math.round(heightRaw),
    weightKg: Math.round(weightRaw * 10) / 10,
    goalEvent,
    goalSeconds,
    goalRaceName: goalRaceNameRaw || null,
    goalRaceDate,
    goalRaceId: goalRaceNameRaw ? goalRaceId : null,
    pointDays,
    memo: memoRaw || null,
    ...(intensityMode ? { intensityMode } : {}),
    ...(runningExperience ? { runningExperience } : {}),
    ...(injuryStatus ? { injuryStatus } : {}),
  };

  return { ok: true, value };
}

/** 저장용 신청서 레코드 생성 */
export function buildPlanRequestRecord(
  input: PlanRequestInput,
  meta: { id: string; createdAt: string; memberId?: string | null },
): PlanRequestRecord {
  return {
    id: meta.id,
    createdAt: meta.createdAt,
    memberId: meta.memberId ?? null,
    ...input,
  };
}

/** 짧은 고유 id — timestamp + 난수 (crypto.randomUUID 없어도 동작) */
export function newPlanRequestId(nowMs: number = Date.now(), rand: () => number = Math.random): string {
  const randPart = Math.floor(rand() * 0xffffffff)
    .toString(36)
    .padStart(7, '0')
    .slice(0, 7);
  return `pr_${nowMs.toString(36)}_${randPart}`;
}

/* ------------------------------------------------------------------ */
/*  crew_site_settings JSONB 정리 · 추가 · 삭제                          */
/* ------------------------------------------------------------------ */

/** 저장된 값(raw) → 신청서 배열. 형식이 어긋난 항목은 조용히 건너뛴다 */
export function normalizeStoredPlanRequests(raw: unknown): PlanRequestRecord[] {
  let list: unknown = raw;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    list = (raw as { requests?: unknown }).requests;
  }
  if (!Array.isArray(list)) return [];
  const out: PlanRequestRecord[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!id) continue;
    const name = cleanText(rec.name).slice(0, MAX_NAME_LEN);
    if (!name) continue;
    const goalEvent = isPlanRequestEvent(rec.goalEvent) ? rec.goalEvent : 'full';
    const heightCm = toNumber(rec.heightCm);
    const weightKg = toNumber(rec.weightKg);
    const goalSeconds = toNumber(rec.goalSeconds);
    const raceDate = isValidDateKey(rec.goalRaceDate) ? rec.goalRaceDate : null;
    const pointDays = normalizeWeekdayList(rec.pointDays).slice(0, MAX_POINT_DAYS);
    out.push({
      id,
      createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : '',
      memberId: typeof rec.memberId === 'string' && rec.memberId ? rec.memberId : null,
      name,
      heightCm: heightCm != null ? Math.round(heightCm) : 0,
      weightKg: weightKg != null ? Math.round(weightKg * 10) / 10 : 0,
      goalEvent,
      goalSeconds: goalSeconds != null ? Math.round(goalSeconds) : 0,
      goalRaceName: cleanText(rec.goalRaceName).slice(0, MAX_GOAL_RACE_NAME_LEN) || null,
      goalRaceDate: raceDate,
      goalRaceId: typeof rec.goalRaceId === 'string' && UUID_LIKE_RE.test(rec.goalRaceId) ? rec.goalRaceId : null,
      pointDays,
      memo: cleanText(rec.memo).slice(0, MAX_MEMO_LEN) || null,
      ...(isPlannerIntensityMode(rec.intensityMode) ? { intensityMode: rec.intensityMode } : {}),
      ...(isPlannerRunningExperience(rec.runningExperience) ? { runningExperience: rec.runningExperience } : {}),
      ...(isPlannerInjuryStatus(rec.injuryStatus) ? { injuryStatus: rec.injuryStatus } : {}),
    });
  }
  return out;
}

/** crew_site_settings.value 로 저장할 JSONB */
export function planRequestsSettingValue(list: readonly PlanRequestRecord[]): {
  version: 1;
  requests: PlanRequestRecord[];
} {
  return { version: 1, requests: [...list] };
}

/** 새 신청서를 맨 앞에 추가하고 상한(기본 300건)을 넘으면 오래된 것부터 버린다 */
export function addPlanRequestToList(
  list: readonly PlanRequestRecord[],
  record: PlanRequestRecord,
  max: number = MAX_STORED_PLAN_REQUESTS,
): { list: PlanRequestRecord[]; dropped: number } {
  const cap = Math.max(1, Math.floor(max));
  const merged = [record, ...list.filter((r) => r.id !== record.id)];
  return { list: merged.slice(0, cap), dropped: Math.max(0, merged.length - cap) };
}

export function removePlanRequestFromList(
  list: readonly PlanRequestRecord[],
  id: string,
): { list: PlanRequestRecord[]; removed: boolean } {
  const next = list.filter((r) => r.id !== id);
  return { list: next, removed: next.length !== list.length };
}

/* ------------------------------------------------------------------ */
/*  회원 프로필(연관검색 · 자동 채움 · 불러오기)                         */
/* ------------------------------------------------------------------ */

export type PlanRequestMemberPb = {
  distance: PlannerGoalDistance;
  seconds: number;
  /** 예: "풀 3:49:22" */
  label: string;
};

export type PlanRequestMemberProfile = {
  id: string;
  name: string;
  crews: string[];
  email: string | null;
  /** birth_date6 + gender_digit 기반 만 나이 — 없으면 null */
  age: number | null;
  gender: PlannerGender | null;
  /** PB 4종 중 가장 높은 VDOT 로 환산되는 유효 PB (플래너 '현재 기록' 자동 채움) */
  pb: PlanRequestMemberPb | null;
  /** 최근 7일 마일리지 합계(km) — 5km 미만·기록 없음이면 null */
  weeklyKm: number | null;
};

export type PlanRequestAdminItem = PlanRequestRecord & {
  member: PlanRequestMemberProfile | null;
};

export type PbFields = {
  pb5k?: string | null;
  pb10k?: string | null;
  pbHalf?: string | null;
  pbFull?: string | null;
};

/** PB 문자열 4종 → 유효한 것 중 최고 VDOT 기준 기록 (오입력 "1:48" 같은 값은 computePbVdot 이 걸러낸다) */
export function memberPbFromFields(fields: PbFields): PlanRequestMemberPb | null {
  const res = computePbVdot(fields);
  if (!res) return null;
  const key = res.basis.key as PlannerGoalDistance;
  if (!PLANNER_GOAL_DISTANCES[key]) return null;
  const short = PLANNER_GOAL_DISTANCES[key].shortLabel;
  return {
    distance: key,
    seconds: res.basis.seconds,
    label: `${short} ${formatRecordTime(res.basis.seconds)}`,
  };
}

/** 회원 나이(만) — birth_date6/gender_digit 없거나 어그러지면 null */
export function memberAgeFromBirth(
  birthDate6: string | null | undefined,
  genderDigit: string | null | undefined,
  todayKey: string,
): number | null {
  if (!birthDate6 || !todayKey) return null;
  const age = calcAgeFromBirth(birthDate6, genderDigit ?? null, todayKey);
  if (age == null || age < 10 || age > 90) return null;
  return age;
}

export function memberGenderFromDigit(genderDigit: string | null | undefined): PlannerGender | null {
  const g = genderFromDigit(genderDigit);
  return g === 'male' || g === 'female' ? g : null;
}

/** 최근 7일(오늘 포함) 마일리지 로그 합계 → 주간 km. 5km 미만이거나 없으면 null */
export function recentWeeklyKmFromLogs(
  logs: ReadonlyArray<{ activity_date?: string | null; distance_km?: number | string | null }> | null | undefined,
  todayKey: string,
): number | null {
  if (!isDateKey(todayKey)) return null;
  const start = addDaysToDateKey(todayKey, -(RECENT_MILEAGE_WINDOW_DAYS - 1));
  let sum = 0;
  for (const log of logs ?? []) {
    const dateKey = String(log?.activity_date ?? '').slice(0, 10);
    if (!isDateKey(dateKey) || dateKey < start || dateKey > todayKey) continue;
    const km = Number(log?.distance_km);
    if (Number.isFinite(km) && km > 0) sum += km;
  }
  if (sum <= 0) return null;
  const rounded = Math.round(sum * 10) / 10;
  if (rounded < 5) return null;
  if (rounded > 250) return 250;
  return rounded;
}

export type MemberSearchItem = {
  id: string;
  name: string;
  crews: string[];
  email: string | null;
};

function normSearchText(value: unknown): string {
  return String(value ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * 회원 연관검색 — 이름 · 소속 크루 · 이메일을 토큰으로 모두 포함하는 회원을 최대 max 명.
 *  · 이름이 검색어로 시작 → 이름 포함 → 크루·이메일 매칭 순으로 앞에 둔다 (원래 순서 유지)
 */
export function searchPlanRequestMembers<T extends MemberSearchItem>(
  members: readonly T[],
  query: string | null | undefined,
  max: number = MEMBER_SEARCH_LIMIT,
): T[] {
  const limit = Number.isFinite(max) && max > 0 ? Math.floor(max) : MEMBER_SEARCH_LIMIT;
  const q = normSearchText(query);
  const tokens = q.split(' ').filter(Boolean).slice(0, 4);
  const scored: Array<{ item: T; rank: number; idx: number }> = [];
  members.forEach((m, idx) => {
    const name = normSearchText(m.name);
    const haystack = normSearchText(`${m.name} ${m.crews.join(' ')} ${m.email ?? ''}`);
    if (tokens.length > 0 && !tokens.every((t) => haystack.includes(t))) return;
    let rank = 2;
    if (tokens.length > 0) {
      if (tokens.every((t) => name.startsWith(t))) rank = 0;
      else if (tokens.some((t) => name.startsWith(t))) rank = 1;
    }
    scored.push({ item: m, rank, idx });
  });
  scored.sort((a, b) => a.rank - b.rank || a.idx - b.idx);
  return scored.slice(0, limit).map((s) => s.item);
}

/* ------------------------------------------------------------------ */
/*  공용 대회(목표 대회) 연관검색 · 종목 자동 채움                       */
/* ------------------------------------------------------------------ */

export type PlanRequestRaceOption = {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  region: string | null;
  distances: string[];
};

/** 공용 대회 연관검색 — 대회명·지역·날짜(YYYY.MM.DD) 토큰 모두 포함, 날짜 오름차순 유지 */
export function searchPlanRequestRaces(
  options: readonly PlanRequestRaceOption[],
  query: string | null | undefined,
  max: number = RACE_SEARCH_LIMIT,
): PlanRequestRaceOption[] {
  const limit = Number.isFinite(max) && max > 0 ? Math.floor(max) : RACE_SEARCH_LIMIT;
  const tokens = normSearchText(query).split(' ').filter(Boolean).slice(0, 4);
  const out: PlanRequestRaceOption[] = [];
  for (const opt of options ?? []) {
    if (!opt?.id || !opt.title) continue;
    const haystack = normSearchText(`${opt.title} ${opt.region ?? ''} ${opt.date.replace(/-/g, '.')} ${opt.date}`);
    if (tokens.length > 0 && !tokens.every((t) => haystack.includes(t))) continue;
    out.push(opt);
    if (out.length >= limit) break;
  }
  return out;
}

/** 공용 대회 종목(distances: '풀'·'하프'·'10km'·'5km' …) → 신청 종목 후보 */
export function eventKeysFromRaceDistances(distances: readonly string[] | null | undefined): PlanRequestEvent[] {
  const found = new Set<PlanRequestEvent>();
  for (const raw of distances ?? []) {
    const s = String(raw ?? '').toLowerCase().replace(/\s+/g, '');
    if (!s) continue;
    if (s === '풀' || s === '풀코스' || s === 'full' || s === '마라톤' || s.includes('42')) found.add('full');
    else if (s === '하프' || s === 'half' || s.includes('21')) found.add('half');
    else if (s === '10km' || s === '10k') found.add('10k');
    else if (s === '5km' || s === '5k') found.add('5k');
  }
  return PLAN_REQUEST_EVENTS.filter((e) => found.has(e));
}

/** 대회를 골랐을 때 종목 자동 선택 — 지금 고른 종목이 그 대회에 있으면 유지, 없으면 대회 첫 종목 */
export function eventFromRaceDistances(
  distances: readonly string[] | null | undefined,
  current: PlanRequestEvent,
): PlanRequestEvent {
  const available = eventKeysFromRaceDistances(distances);
  if (available.length === 0) return current;
  if (available.includes(current)) return current;
  return available[0];
}

/* ------------------------------------------------------------------ */
/*  신청서 → /pace/planner 폼 자동 세팅                                  */
/* ------------------------------------------------------------------ */

function durationForWeeks(weeks: number): PlannerDurationKey {
  const keys: PlannerDurationKey[] = ['6m', '5m', '4m', '3m', '2m', '1m'];
  let best: PlannerDurationKey = '4m';
  let diff = Infinity;
  for (const key of keys) {
    const d = Math.abs(PLANNER_DURATIONS[key].weeks - weeks);
    if (d < diff) {
      diff = d;
      best = key;
    }
  }
  return best;
}

export type PlanRequestPlannerPatchResult = {
  patch: Partial<PlannerInput>;
  raceDate: string | null;
  weeks: number | null;
  /** 불러오기 완료 안내 한 줄 */
  note: string;
};

/**
 * 받은 신청서 → /pace/planner 입력값(PlannerInput 일부)
 *  · 이름 · 종목 · 목표 기록 · 키 · 체중 · 포인트 요일
 *  · 목표 대회 날짜가 있으면: 그 날이 마지막 날이 되는 4~26주 기간(startDate · weeksOverride · duration 프리셋)
 *  · 회원이 매칭되면: 현재 기록(PB) · 최근 주간 마일리지 · 나이 · 성별
 */
export function buildPlannerPatchFromPlanRequest(
  request: PlanRequestRecord & { member?: PlanRequestMemberProfile | null },
  opts: { todayKey: string },
): PlanRequestPlannerPatchResult {
  const todayKey = opts.todayKey;
  const patch: Partial<PlannerInput> = {
    athleteName: request.name,
    goalDistance: request.goalEvent as PlannerGoalDistance,
    goalSeconds: request.goalSeconds,
    heightCm: request.heightCm,
    weightKg: request.weightKg,
    pointDays: normalizePointDays(request.pointDays || []),
  };
  if (request.intensityMode) patch.intensityMode = request.intensityMode;
  // 러닝 경력·부상 상태 — 이전 불러오기 값이 남지 않도록 항상 덮어쓴다(없으면 null)
  patch.runningExperience = isPlannerRunningExperience(request.runningExperience) ? request.runningExperience : null;
  patch.injuryStatus = isPlannerInjuryStatus(request.injuryStatus) ? request.injuryStatus : null;

  let raceDate: string | null = null;
  let weeks: number | null = null;
  const parts: string[] = [
    `${PLAN_REQUEST_EVENT_LABELS[request.goalEvent]} ${formatRaceTime(request.goalSeconds)}`,
  ];
  if (request.intensityMode) parts.push(`강도 ${PLANNER_INTENSITY_MODE_LABELS[request.intensityMode] ?? request.intensityMode}`);
  if (isPlannerRunningExperience(request.runningExperience)) {
    parts.push(`러닝 경력: ${PLANNER_RUNNING_EXPERIENCE_LABELS[request.runningExperience]}`);
  }
  if (isPlannerInjuryStatus(request.injuryStatus)) {
    parts.push(`최근 부상: ${PLANNER_INJURY_STATUS_LABELS[request.injuryStatus]}`);
  }

  if (isValidDateKey(request.goalRaceDate)) {
    raceDate = request.goalRaceDate;
    const daysToRace = diffDateKeys(todayKey, raceDate) + 1;
    weeks = Math.min(26, Math.max(4, Math.floor(daysToRace / 7)));
    const startDate = addDaysToDateKey(raceDate, -(weeks * 7 - 1));
    patch.startDate = startDate;
    patch.weeksOverride = weeks;
    patch.duration = durationForWeeks(weeks);
    parts.push(`대회일 ${raceDate} 기준 ${weeks}주`);
  } else {
    // 대회일이 없으면 이전 불러오기에서 잡은 "대회일 기준 주수"를 비운다
    patch.weeksOverride = null;
  }

  const member = request.member ?? null;
  if (member) {
    if (member.pb) {
      patch.currentDistance = member.pb.distance;
      patch.currentSeconds = member.pb.seconds;
      parts.push(`현재 기록 ${member.pb.label}`);
    } else {
      patch.currentDistance = null;
      patch.currentSeconds = null;
    }
    patch.weeklyKm = member.weeklyKm ?? null;
    if (member.weeklyKm != null) parts.push(`주간 ${member.weeklyKm}km`);
    patch.age = member.age ?? null;
    if (member.gender) patch.gender = member.gender;
  } else {
    // 매칭 회원이 없으면 이전 회원에서 채워진 현재 기록·주간 마일리지·나이를 비운다
    patch.currentDistance = null;
    patch.currentSeconds = null;
    patch.weeklyKm = null;
    patch.age = null;
  }

  return { patch, raceDate, weeks, note: parts.join(' · ') };
}

/** 신청 요약 한 줄 (관리자 목록 · 완료 화면) */
export function formatPlanRequestGoalLine(request: Pick<PlanRequestRecord, 'goalEvent' | 'goalSeconds'>): string {
  return `${PLAN_REQUEST_EVENT_LABELS[request.goalEvent]} ${formatRaceTime(request.goalSeconds)}`;
}

/** 목표 기록 초 → 시·분·초 문자열 (예: "3:30:00", 1시간 미만 "45:00") */
export function formatGoalTimeLabel(seconds: number): string {
  return formatRaceTime(seconds);
}

/** 이벤트 라벨 → 신청서 목록용 종목 표시 */
export function planRequestEventLabel(event: PlanRequestEvent): string {
  return PLAN_REQUEST_EVENT_LABELS[event];
}

/** RACE_DISTANCES 메타(테스트·설명용 재노출) */
export const PLAN_REQUEST_EVENT_KM: Record<PlanRequestEvent, number> = {
  full: RACE_DISTANCES.full.meters / 1000,
  half: RACE_DISTANCES.half.meters / 1000,
  '10k': RACE_DISTANCES['10k'].meters / 1000,
  '5k': RACE_DISTANCES['5k'].meters / 1000,
};
