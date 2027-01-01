/**
 * 069 — 회원이 직접 고르는 「메인 대회 · 종목(풀/하프/10km) · 서브 대회(튠업 레이스)」 순수 도메인 로직
 *
 *  · 저장 위치: 새 SQL 없이 기존 assigned_training_plans.plan_json(JSONB) 루트의 `raceSetup` 필드.
 *      plan_json = TrainingPlan + { raceSetup?: PlanRaceSetup }
 *  · 회원이 종목/대회 날짜를 바꾸면 같은 입력(주당 일수·포인트 요일·키/체중 등)으로
 *    buildTrainingPlan 을 다시 돌려 **종목별 강도**(주간 거리 · LSD 상한 · 품질 비중 · 테이퍼 주수)를 자동 조절한다.
 *  · 서브 대회(최대 3개)는 메인 대회로 가는 훈련의 일부로 스케줄에 자동 반영:
 *      - 당일: 서브 대회로 대체(🏁 서브 대회 (훈련 연결)) — 장거리·품질 중복 방지
 *      - 직전 1~3일: 미니 테이퍼(휴식 · 가벼운 조깅 · 포인트 훈련 축소)
 *      - 직후 1~2일: 회복 조깅(R/Easy), 직후 3일 장거리는 거리 축소
 *  · 서버(회원 저장 API) · 클라이언트(로드맵 · 설정 UI) · 단위 테스트 공용(부수효과 없음).
 */
import { addDaysToDateKey, diffDateKeys, isDateKey } from '@/lib/kst';
import { formatMessage, getMessages } from '@/lib/i18n/messages';
import {
  buildTrainingPlan,
  DISTANCE_INTENSITY_PROFILES,
  MAX_PLAN_WEEKS,
  MIN_PLAN_WEEKS,
  type PlannerDay,
  type PlannerDurationKey,
  type PlannerGoalDistance,
  type PlannerInput,
  type PlannerWeek,
  type TrainingPlan,
} from '@/lib/training-planner';
import { PLANNER_GOAL_DISTANCES } from '@/lib/training-planner-patterns';
import {
  RACE_DISTANCES,
  raceSecondsForVdot,
  validateRaceInput,
  vdotFromRace,
  type RaceDistanceKey,
} from '@/lib/vdot';

/* ------------------------------------------------------------------ */
/*  타입 · 상수                                                         */
/* ------------------------------------------------------------------ */

export const RACE_SETUP_EVENTS = ['full', 'half', '10k'] as const;
export type RaceSetupEvent = (typeof RACE_SETUP_EVENTS)[number];

export const SUB_RACE_DISTANCES = ['10k', 'half', 'other'] as const;
export type SubRaceDistance = (typeof SUB_RACE_DISTANCES)[number];

export const SUB_RACE_INTENSITIES = ['training', 'check', 'lsd'] as const;
export type SubRaceIntensity = (typeof SUB_RACE_INTENSITIES)[number];

export const MAX_SUB_RACES = 3;
export const MIN_MAIN_RACE_WEEKS = 4;
export const MAX_MAIN_RACE_WEEKS = MAX_PLAN_WEEKS;

export const RACE_SETUP_EVENT_OPTIONS: Array<{
  key: RaceSetupEvent;
  label: string;
  kmLabel: string;
  emphasis: string;
  detail: string;
}> = RACE_SETUP_EVENTS.map((key) => ({
  key,
  label: key === 'full' ? '풀코스' : key === 'half' ? '하프' : '10km',
  kmLabel: key === 'full' ? '42.2km' : key === 'half' ? '21.1km' : '10km',
  emphasis: DISTANCE_INTENSITY_PROFILES[key].emphasis,
  detail: DISTANCE_INTENSITY_PROFILES[key].detail,
}));

export const SUB_RACE_DISTANCE_LABELS: Record<SubRaceDistance, string> = {
  '10k': '10km',
  half: '하프',
  other: '기타',
};

export const SUB_RACE_INTENSITY_LABELS: Record<SubRaceIntensity, string> = {
  training: '훈련 페이스',
  check: '85~90% 체크',
  lsd: 'LSD 대체',
};

export const SUB_RACE_INTENSITY_HINTS: Record<SubRaceIntensity, string> = {
  training: '대회 감각만 익히는 훈련 페이스 — 100% 짜내지 않고 여유를 남겨요',
  check: '85~90% 노력도 체크 — 페이스·영양·복장을 대회처럼 리허설',
  lsd: 'LSD 대체 — 이지~M 페이스로 길게, 주간 장거리 훈련을 대신해요',
};

/** 로케일별 대회 설정 라벨 (기본 ko — 기존 한국어 원문 그대로) */
export function subRaceDistanceLabels(locale?: string | null): Record<SubRaceDistance, string> {
  const t = getMessages(locale).raceSetup;
  return { '10k': '10km', half: t.distanceHalf, other: t.distanceOther };
}

export function subRaceIntensityLabels(locale?: string | null): Record<SubRaceIntensity, string> {
  const t = getMessages(locale).raceSetup;
  return { training: t.intensityTraining, check: t.intensityCheck, lsd: t.intensityLsd };
}

export function subRaceIntensityHints(locale?: string | null): Record<SubRaceIntensity, string> {
  const t = getMessages(locale).raceSetup;
  return { training: t.hintTraining, check: t.hintCheck, lsd: t.hintLsd };
}

export type PlanSubRace = {
  id: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  distance: SubRaceDistance;
  intensity: SubRaceIntensity;
};

export type PlanRaceSetup = {
  version: 1;
  event: RaceSetupEvent;
  /** 회원이 고른(또는 직접 입력한) 메인 대회 이름 — 빈 문자열이면 종목 라벨로 표시 */
  mainName: string;
  /** YYYY-MM-DD — 플랜의 마지막 날(대회일) */
  mainDate: string;
  /** 공용 대회 일정(crew_shared_marathons) id — 직접 입력이면 null */
  mainRaceId: string | null;
  /** 날짜 오름차순 · 최대 3개 · 모두 메인 대회 이전 */
  subs: PlanSubRace[];
  updatedAt: string;
  updatedBy: 'member' | 'admin';
};

export type RaceSetupRequest = {
  event: RaceSetupEvent;
  mainName: string;
  mainDate: string;
  mainRaceId: string | null;
  subs: Array<Omit<PlanSubRace, 'id'> & { id?: string }>;
};

export type RaceRoadmapItem = {
  id: string;
  kind: 'sub' | 'main';
  date: string;
  name: string;
  /** '서브 10km' · '메인 풀코스' */
  label: string;
  dday: number;
  ddayLabel: string;
  intensity: SubRaceIntensity | null;
  intensityLabel: string | null;
  distanceKm: number | null;
};

/* ------------------------------------------------------------------ */
/*  표시 헬퍼                                                           */
/* ------------------------------------------------------------------ */

export function isRaceSetupEvent(value: unknown): value is RaceSetupEvent {
  return typeof value === 'string' && (RACE_SETUP_EVENTS as readonly string[]).includes(value);
}

export function isSubRaceDistance(value: unknown): value is SubRaceDistance {
  return typeof value === 'string' && (SUB_RACE_DISTANCES as readonly string[]).includes(value);
}

export function isSubRaceIntensity(value: unknown): value is SubRaceIntensity {
  return typeof value === 'string' && (SUB_RACE_INTENSITIES as readonly string[]).includes(value);
}

/** 플랜 목표 거리(5k 포함) → 회원 선택 종목(풀/하프/10km)으로 정규화 */
export function eventFromGoalDistance(goalDistance: unknown): RaceSetupEvent {
  if (goalDistance === 'full' || goalDistance === 'half' || goalDistance === '10k') return goalDistance;
  return '10k';
}

export function eventLabelOf(event: RaceSetupEvent, locale?: string | null): string {
  const t = getMessages(locale).raceSetup;
  return event === 'full' ? t.eventFull : event === 'half' ? t.eventHalf : '10km';
}

export function eventKmLabelOf(event: RaceSetupEvent): string {
  return event === 'full' ? '42.2km' : event === 'half' ? '21.1km' : '10km';
}

export function mainRaceDisplayName(setup: Pick<PlanRaceSetup, 'mainName' | 'event'>, locale?: string | null): string {
  const name = (setup.mainName ?? '').trim();
  return name || formatMessage(getMessages(locale).raceSetup.mainTargetRace, { event: eventLabelOf(setup.event, locale) });
}

export function subRaceDistanceKm(distance: SubRaceDistance): number {
  if (distance === 'half') return 21.1;
  if (distance === '10k') return 10;
  return 0;
}

/** 기본 raceSetup — 아직 회원이 대회를 고르지 않았을 때(기존 배정 플랜 포함, 하위호환) */
export function defaultPlanRaceSetup(plan: Pick<TrainingPlan, 'goal'>, mainDate: string): PlanRaceSetup {
  return {
    version: 1,
    event: eventFromGoalDistance(plan.goal?.distance),
    mainName: '',
    mainDate: String(mainDate ?? '').slice(0, 10),
    mainRaceId: null,
    subs: [],
    updatedAt: '',
    updatedBy: 'admin',
  };
}

/** plan_json 루트에 저장된 raceSetup 을 느슨하게 읽는다(형식이 깨졌으면 null) */
export function readStoredRaceSetup(raw: unknown): PlanRaceSetup | null {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const setupRaw = (value as Record<string, unknown>).raceSetup;
  if (!setupRaw || typeof setupRaw !== 'object' || Array.isArray(setupRaw)) return null;
  const s = setupRaw as Record<string, unknown>;
  if (!isRaceSetupEvent(s.event)) return null;
  const mainDate = String(s.mainDate ?? '').slice(0, 10);
  if (!isDateKey(mainDate)) return null;
  const subsRaw = Array.isArray(s.subs) ? s.subs : [];
  const subs: PlanSubRace[] = [];
  for (const item of subsRaw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const date = String(r.date ?? '').slice(0, 10);
    if (!isDateKey(date)) continue;
    if (!isSubRaceDistance(r.distance) || !isSubRaceIntensity(r.intensity)) continue;
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
    if (!name) continue;
    subs.push({
      id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `sub-${date}`,
      name,
      date,
      distance: r.distance,
      intensity: r.intensity,
    });
  }
  subs.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return {
    version: 1,
    event: s.event,
    mainName: typeof s.mainName === 'string' ? s.mainName.trim().slice(0, 60) : '',
    mainDate,
    mainRaceId: typeof s.mainRaceId === 'string' && s.mainRaceId.trim() ? s.mainRaceId.trim() : null,
    subs: subs.slice(0, MAX_SUB_RACES),
    updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : '',
    updatedBy: s.updatedBy === 'member' ? 'member' : 'admin',
  };
}

/** 저장된 raceSetup 이 없으면 기본값(플랜 종목 · 대회일)으로 채워 돌려준다 */
export function readPlanRaceSetup(plan: TrainingPlan, fallbackMainDate: string): PlanRaceSetup {
  const stored = readStoredRaceSetup(plan);
  if (stored) return stored;
  const lastWeek = plan.weeks?.[plan.weeks.length - 1];
  const planLastDate = lastWeek?.endDate ? String(lastWeek.endDate).slice(0, 10) : '';
  const mainDate = isDateKey(planLastDate) ? planLastDate : String(fallbackMainDate ?? '').slice(0, 10);
  return defaultPlanRaceSetup(plan, mainDate);
}

/* ------------------------------------------------------------------ */
/*  요청 정규화                                                          */
/* ------------------------------------------------------------------ */

export type NormalizedRaceSetupRequest = {
  event: RaceSetupEvent;
  mainName: string;
  mainDate: string;
  mainRaceId: string | null;
  subs: Array<{ id: string; name: string; date: string; distance: SubRaceDistance; intensity: SubRaceIntensity }>;
};

/**
 * 회원 저장 요청 본문 검증(형식 수준).
 *  · 종목(full/half/10k) 필수 · 메인 대회 날짜 필수(YYYY-MM-DD)
 *  · 서브 대회 최대 3개 · 각각 이름 · 날짜 · 종목(10k/half/other) · 강도(training/check/lsd)
 *  · 서브 대회 날짜는 서로 달라야 하고 메인 대회보다 앞서야 한다
 */
export function normalizeRaceSetupRequest(
  raw: unknown,
  opts?: { today?: string; locale?: string | null }
): { ok: true; value: NormalizedRaceSetupRequest } | { ok: false; error: string } {
  const t = getMessages(opts?.locale).raceSetup;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: t.errNoData };
  }
  const body = raw as Record<string, unknown>;
  const eventRaw = body.event;
  if (!isRaceSetupEvent(eventRaw)) {
    return { ok: false, error: t.errChooseEvent };
  }
  const mainDate = String(body.mainDate ?? '').trim().slice(0, 10);
  if (!isDateKey(mainDate)) {
    return { ok: false, error: t.errMainDateInvalid };
  }
  if (opts?.today && isDateKey(opts.today) && mainDate < opts.today) {
    return { ok: false, error: t.errMainDateFuture };
  }
  const mainName = typeof body.mainName === 'string' ? body.mainName.trim().slice(0, 60) : '';
  const mainRaceId =
    typeof body.mainRaceId === 'string' && body.mainRaceId.trim() ? body.mainRaceId.trim().slice(0, 80) : null;

  const subsRaw = body.subs == null ? [] : body.subs;
  if (!Array.isArray(subsRaw)) {
    return { ok: false, error: t.errSubsFormat };
  }
  if (subsRaw.length > MAX_SUB_RACES) {
    return { ok: false, error: formatMessage(t.errMaxSubs, { max: MAX_SUB_RACES }) };
  }
  const seenDates = new Set<string>();
  const subs: NormalizedRaceSetupRequest['subs'] = [];
  for (let i = 0; i < subsRaw.length; i += 1) {
    const item = subsRaw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: formatMessage(t.errSubInvalid, { i: i + 1 }) };
    }
    const r = item as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
    if (!name) return { ok: false, error: formatMessage(t.errSubNameRequired, { i: i + 1 }) };
    const date = String(r.date ?? '').trim().slice(0, 10);
    if (!isDateKey(date)) return { ok: false, error: formatMessage(t.errSubDateInvalid, { i: i + 1 }) };
    if (date >= mainDate) {
      return { ok: false, error: formatMessage(t.errSubBeforeMain, { i: i + 1, main: mainDate }) };
    }
    if (opts?.today && isDateKey(opts.today) && date < opts.today) {
      return { ok: false, error: formatMessage(t.errSubDateFuture, { i: i + 1 }) };
    }
    if (seenDates.has(date)) {
      return { ok: false, error: formatMessage(t.errSubDateOverlap, { date }) };
    }
    seenDates.add(date);
    const distance = r.distance;
    if (!isSubRaceDistance(distance)) {
      return { ok: false, error: formatMessage(t.errSubDistance, { i: i + 1 }) };
    }
    const intensity = r.intensity;
    if (!isSubRaceIntensity(intensity)) {
      return { ok: false, error: formatMessage(t.errSubIntensity, { i: i + 1 }) };
    }
    const id =
      typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 40) : `sub-${date}-${i + 1}`;
    subs.push({ id, name, date, distance, intensity });
  }
  subs.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { ok: true, value: { event: eventRaw, mainName, mainDate, mainRaceId, subs } };
}

/* ------------------------------------------------------------------ */
/*  재생성(종목 · 대회 날짜 변경)                                        */
/* ------------------------------------------------------------------ */

function durationForWeeks(weeks: number): PlannerDurationKey {
  const table: Array<[PlannerDurationKey, number]> = [
    ['6m', 26],
    ['5m', 22],
    ['4m', 17],
    ['3m', 13],
    ['2m', 9],
    ['1m', 4],
  ];
  let best: [PlannerDurationKey, number] = table[0];
  let diff = Infinity;
  for (const row of table) {
    const d = Math.abs(row[1] - weeks);
    if (d < diff) {
      diff = d;
      best = row;
    }
  }
  return best[0];
}

/** 같은 VDOT 목표를 다른 종목 기록으로 환산 — 종목을 바꿔도 훈련 강도 기준이 유지된다 */
export function equivalentGoalSeconds(plan: TrainingPlan, event: RaceSetupEvent): number {
  if (plan.goal.distance === event && Number.isFinite(plan.input.goalSeconds)) {
    return Math.round(plan.input.goalSeconds);
  }
  const meters = RACE_DISTANCES[event as RaceDistanceKey].meters;
  const goalVdotRaw = Number(plan.vdot?.goalVdot);
  let vdot = Number.isFinite(goalVdotRaw) && goalVdotRaw > 0 ? goalVdotRaw : NaN;
  if (!Number.isFinite(vdot)) {
    const prevKey = plan.goal.distance as RaceDistanceKey;
    const prevMeters = RACE_DISTANCES[prevKey]?.meters ?? RACE_DISTANCES.full.meters;
    const prevSeconds = Number(plan.goal.seconds ?? plan.input.goalSeconds);
    if (Number.isFinite(prevSeconds) && prevSeconds > 0) vdot = vdotFromRace(prevMeters, prevSeconds);
  }
  if (!Number.isFinite(vdot) || vdot <= 0) {
    const presets = PLANNER_GOAL_DISTANCES[event].presets;
    return presets[Math.floor(presets.length / 2)]?.seconds ?? 46 * 60;
  }
  const raw = raceSecondsForVdot(meters, vdot);
  const rounded = Math.max(1, Math.round(raw / 60) * 60);
  const check = validateRaceInput(event as RaceDistanceKey, rounded);
  if (check.ok) return rounded;
  const presets = PLANNER_GOAL_DISTANCES[event].presets;
  return presets[Math.floor(presets.length / 2)]?.seconds ?? rounded;
}

export type ApplyMemberRaceSetupResult =
  | {
      ok: true;
      setup: PlanRaceSetup;
      plan: TrainingPlan;
      startDate: string;
      raceDate: string;
      weeks: number;
      title: string;
      goalEvent: RaceSetupEvent;
      goalEventLabel: string;
      goalTimeSec: number;
      timelineChanged: boolean;
      eventChanged: boolean;
    }
  | { ok: false; error: string };

/**
 * 회원이 고른 대회 설정으로 플랜을 다시 만든다(서버 저장 시 사용).
 *  · 메인 대회 날짜가 그대로면 기존 기간(start · 주수)을 유지하고 종목만 바꿔 다시 생성
 *  · 메인 대회 날짜가 바뀌면 오늘 기준으로 4~26주 안에서 그 날짜가 마지막 날이 되게 새 기간을 잡는다
 *  · 종목이 바뀌면 같은 VDOT 목표의 환산 기록으로 목표 기록을 자동 조정
 *  · 서브 대회는 플랜 기간(시작일 ~ 메인 대회 전날) 안에 있어야 한다
 */
export function applyMemberRaceSetup(args: {
  plan: TrainingPlan;
  row: { start_date: string; race_date: string; weeks?: number | null };
  request: NormalizedRaceSetupRequest;
  today: string;
  nowIso: string;
  updatedBy?: 'member' | 'admin';
  locale?: string | null;
}): ApplyMemberRaceSetupResult {
  const { plan, request, today, nowIso } = args;
  const t = getMessages(args.locale).raceSetup;
  if (!isDateKey(today)) return { ok: false, error: t.errTodayInvalid };

  const lastWeek = plan.weeks[plan.weeks.length - 1];
  const planLastDate = String(lastWeek?.endDate ?? args.row.race_date ?? '').slice(0, 10);
  const currentStart = String(plan.weeks[0]?.startDate ?? args.row.start_date ?? '').slice(0, 10);
  const currentWeeks = Number(plan.weeksCount) || plan.weeks.length;

  let startDate: string;
  let weeks: number;
  let timelineChanged = false;
  if (request.mainDate === planLastDate && isDateKey(currentStart) && currentWeeks >= MIN_PLAN_WEEKS) {
    startDate = currentStart;
    weeks = Math.min(MAX_PLAN_WEEKS, currentWeeks);
  } else {
    const daysToRace = diffDateKeys(today, request.mainDate) + 1;
    if (daysToRace < MIN_MAIN_RACE_WEEKS * 7) {
      return {
        ok: false,
        error: formatMessage(t.errMinWeeks, { weeks: MIN_MAIN_RACE_WEEKS }),
      };
    }
    weeks = Math.min(MAX_MAIN_RACE_WEEKS, Math.max(MIN_MAIN_RACE_WEEKS, Math.floor(daysToRace / 7)));
    startDate = addDaysToDateKey(request.mainDate, -(weeks * 7 - 1));
    timelineChanged = true;
  }

  // 서브 대회는 플랜 기간 안에 있어야 한다
  for (const sub of request.subs) {
    if (sub.date < startDate || sub.date > request.mainDate) {
      return {
        ok: false,
        error: formatMessage(t.errSubOutOfPeriod, { date: sub.date, start: startDate, end: request.mainDate }),
      };
    }
  }

  const eventChanged = plan.input.goalDistance !== request.event;
  const goalSeconds = equivalentGoalSeconds(plan, request.event);
  const duration = timelineChanged ? durationForWeeks(weeks) : plan.input.duration;
  const nextInput: PlannerInput = {
    ...plan.input,
    goalDistance: request.event,
    goalSeconds,
    startDate,
    duration,
    weeksOverride: timelineChanged || plan.input.weeksOverride != null ? weeks : null,
  };
  let rebuilt: TrainingPlan;
  try {
    rebuilt = buildTrainingPlan(nextInput);
  } catch {
    return { ok: false, error: t.errRebuildFailed };
  }

  // 070 — 대회 설정으로 다시 짤 때도 관리자가 배정한 「보강운동 포함」 표시는 그대로 유지한다
  if (plan.strengthIncluded !== undefined) rebuilt.strengthIncluded = plan.strengthIncluded;
  // 엘리트 코칭 엔진 2단계 — ⚡ 엘리트 탄력·발목 강성 모드 표시도 그대로 유지한다
  if (plan.eliteStrengthMode !== undefined) rebuilt.eliteStrengthMode = plan.eliteStrengthMode;
  // 엘리트 코칭 엔진 3단계 — 주차별 주간 피드백 신호(plan_json 루트 weeklySignalsByWeek)도 그대로 유지한다
  if (plan.weeklySignalsByWeek !== undefined) rebuilt.weeklySignalsByWeek = plan.weeklySignalsByWeek;
  // 일별 컨디션 체크 기록도 대회/종목 재설정에서 그대로 유지한다
  if (plan.dailyConditionsByDate !== undefined) rebuilt.dailyConditionsByDate = plan.dailyConditionsByDate;
  // 회원 셀프 생성 플랜(러닝 전용 · selfGenerated) 표시는 종목/대회 변경 재생성에서도 유지하고
  // 근력 텍스트가 다시 섞이지 않게 결과에서 제거한다(셀프 플랜은 항상 러닝 전용).
  if (plan.selfGenerated === true) {
    rebuilt.selfGenerated = true;
    rebuilt.includeStrength = false;
    rebuilt.source = "self";
    rebuilt.strengthIncluded = false;
    rebuilt.eliteStrengthMode = false;
    rebuilt.principles = rebuilt.principles.filter((p) => p.id !== "strength");
    rebuilt.weeks = rebuilt.weeks.map((w) => ({
      ...w,
      days: w.days.map((d) => (d.strength != null ? { ...d, strength: null } : d)),
    }));
  }
  // 4단계 훈련 강도·양 — plan.input.intensityMode 는 nextInput 스프레드로 그대로 이어져 재생성된다.
  const setup: PlanRaceSetup = {
    version: 1,
    event: request.event,
    mainName: request.mainName,
    mainDate: request.mainDate,
    mainRaceId: request.mainRaceId,
    subs: request.subs.map((s) => ({ ...s })),
    updatedAt: nowIso,
    updatedBy: args.updatedBy ?? 'member',
  };
  const finalPlan = applyRaceSetupToPlan(rebuilt, setup);
  const title = `${finalPlan.goal.label} ${finalPlan.goal.timeLabel} (${finalPlan.weeksCount}주)`.slice(0, 120);
  return {
    ok: true,
    setup,
    plan: finalPlan,
    startDate: finalPlan.weeks[0].startDate,
    raceDate: finalPlan.weeks[finalPlan.weeks.length - 1].endDate,
    weeks: finalPlan.weeksCount,
    title,
    goalEvent: request.event,
    goalEventLabel: eventLabelOf(request.event),
    goalTimeSec: Math.round(finalPlan.goal.seconds),
    timelineChanged,
    eventChanged,
  };
}

/* ------------------------------------------------------------------ */
/*  서브 대회 오버레이 (스케줄 자동 조절)                                */
/* ------------------------------------------------------------------ */

function clonePlan(plan: TrainingPlan): TrainingPlan {
  return JSON.parse(JSON.stringify(plan)) as TrainingPlan;
}

function findDayRef(plan: TrainingPlan, dateKey: string): { week: PlannerWeek; dayIndex: number; day: PlannerDay } | null {
  for (const week of plan.weeks) {
    for (let i = 0; i < week.days.length; i += 1) {
      if (week.days[i].date === dateKey) return { week, dayIndex: i, day: week.days[i] };
    }
  }
  return null;
}

const HARD_KINDS = new Set(['hills', 'tempo', 'threshold', 'interval', 'speed', 'long']);

function subRaceDayContent(sub: PlanSubRace, baseDay: PlannerDay, setup: PlanRaceSetup): PlannerDay {
  const distLabel = SUB_RACE_DISTANCE_LABELS[sub.distance];
  const intensityLabel = SUB_RACE_INTENSITY_LABELS[sub.intensity];
  const mainName = mainRaceDisplayName(setup);
  const km = subRaceDistanceKm(sub.distance);
  const commonHead = `${distLabel} · ${intensityLabel} — 메인 대회(${mainName} ${setup.mainDate})로 가는 훈련의 일부예요.`;
  let main: string[];
  let paceText: string | null;
  let hrText: string | null;
  if (sub.intensity === 'training') {
    main = [
      commonHead,
      '대회처럼 100% 짜내지 말고 목표 페이스보다 10~15초/km 여유 있게 — 훈련 페이스로 완주',
      '구간마다 폼·호흡·보급(물·젤) 루틴만 점검하고, 끝나고 여유가 남아 있어야 성공이에요',
    ];
    paceText = '훈련 페이스 (목표보다 10~15초 여유)';
    hrText = 'Z2~Z3 (여유)';
  } else if (sub.intensity === 'check') {
    main = [
      commonHead,
      '목표 페이스의 85~90% 노력도로 — 마지막 1~2km도 여유를 남겨요',
      '대회 복장·신발·젤 타이밍을 그대로 리허설하고, 페이스·심박이 계획대로 나오는지 기록',
    ];
    paceText = '85~90% 노력도';
    hrText = 'Z3~Z4 (역치 이하)';
  } else {
    main = [
      commonHead,
      'LSD 대체 — 이지~M 페이스로 길게, 대화 가능한 호흡(E) 유지',
      '이 날 주간 장거리주는 서브 대회가 대신해요 — 중간 보급(물·젤)을 그대로 연습',
    ];
    paceText = 'E~M 페이스 (LSD)';
    hrText = 'Z2 (대화 가능)';
  }
  const durationMin = sub.distance === 'half' ? 115 : sub.distance === '10k' ? 55 : null;
  return {
    ...baseDay,
    kind: 'race',
    kindLabel: '레이스',
    isKey: true,
    isRace: false,
    isSubRace: true,
    subRaceId: sub.id,
    subRaceIntensity: sub.intensity,
    raceAdjust: undefined,
    title: `🏁 ${sub.name} · 서브 대회 (${distLabel} · ${intensityLabel})`,
    main,
    paceText,
    hrText,
    distanceKm: km,
    durationMin,
    note: `서브 대회 (훈련 연결) — ${SUB_RACE_INTENSITY_HINTS[sub.intensity]}. 당일 예정된 훈련은 이 서브 대회로 대체돼요.`,
    strength: null,
  };
}

function miniTaperRest(day: PlannerDay, sub: PlanSubRace): PlannerDay {
  return {
    ...day,
    kind: 'rest',
    kindLabel: '휴식',
    isKey: false,
    isRace: false,
    isSubRace: false,
    subRaceId: undefined,
    subRaceIntensity: undefined,
    raceAdjust: 'mini_taper',
    title: '휴식 · 미니 테이퍼 (서브 대회 전날)',
    main: ['서브 대회 전날 — 가벼운 스트레칭·폼롤러 10분만', '수면 충분히, 번호표·칩·복장·신발 준비물 점검'],
    paceText: null,
    hrText: null,
    distanceKm: 0,
    durationMin: null,
    note: `🏁 ${sub.name} 직전 미니 테이퍼 — 다리 피로를 풀고 대회 리듬만 준비해요.`,
    strength: null,
  };
}

function miniTaperLight(day: PlannerDay, sub: PlanSubRace, km: number): PlannerDay {
  const isEasy = km >= 4;
  return {
    ...day,
    kind: isEasy ? 'easy' : 'recovery',
    kindLabel: isEasy ? '이지런' : '회복 조깅',
    isKey: false,
    isRace: false,
    isSubRace: false,
    subRaceId: undefined,
    subRaceIntensity: undefined,
    raceAdjust: 'mini_taper',
    title: `미니 테이퍼 · ${isEasy ? '이지런' : '가벼운 조깅'} ${km}km`,
    main: isEasy
      ? ['서브 대회 3일 전 — 예정된 포인트 훈련은 빼고 가볍게 4km', '힘들지 않게 폼만 유지 (스트라이드·자극 금지)']
      : ['서브 대회 이틀 전 — 아주 가볍게 조깅 15~20분', '스트라이드·자극 금지, 다리 무겁지 않게만'],
    paceText: 'E (매우 편하게)',
    hrText: 'Z1~Z2',
    distanceKm: km,
    durationMin: isEasy ? 25 : 20,
    note: `🏁 ${sub.name} 전 미니 테이퍼 — 강도를 낮추고 피로를 남기지 않아요.`,
    strength: null,
  };
}

function postRaceRecovery(day: PlannerDay, sub: PlanSubRace, km: number): PlannerDay {
  return {
    ...day,
    kind: 'recovery',
    kindLabel: '회복 조깅',
    isKey: false,
    isRace: false,
    isSubRace: false,
    subRaceId: undefined,
    subRaceIntensity: undefined,
    raceAdjust: 'post_recovery',
    title: `서브 대회 후 회복 조깅 ${km}km`,
    main: ['아주 가볍게 조깅 — 숨이 차지 않는 선(R/E)', '근육통이 있으면 걷기·휴식으로 대체하고 폼롤러·스트레칭'],
    paceText: 'R/E (회복)',
    hrText: null,
    distanceKm: km,
    durationMin: km >= 4 ? 25 : 20,
    note: `🏁 ${sub.name} 직후 회복 조깅 — 1~2일은 가볍게 풀어 주세요.`,
    strength: null,
  };
}

/**
 * 서브 대회(튠업 레이스)를 플랜에 자동 반영한다.
 *  · 당일: 서브 대회로 대체(장거리·품질 중복 방지)
 *  · 직전 미니 테이퍼: 10km 2일 · 하프/기타 3일 (D-1 휴식 · D-2 가벼운 조깅 · D-3 하드 훈련→이지런)
 *  · 직후 회복: D+1 3km · D+2 4km 회복 조깅, D+3 장거리는 거리 축소
 *  · 메인 대회 레이스 데이에는 고른 대회 이름을 붙인다
 */
export function applyRaceSetupToPlan(basePlan: TrainingPlan, setup: PlanRaceSetup): TrainingPlan {
  const plan = clonePlan(basePlan);
  plan.raceSetup = setup;
  const subs = [...setup.subs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(0, MAX_SUB_RACES);

  // 1) 서브 대회 당일 — 예정된 훈련을 서브 대회로 대체
  for (const sub of subs) {
    const ref = findDayRef(plan, sub.date);
    if (!ref) continue;
    if (ref.day.isRace) continue; // 메인 대회 당일은 건드리지 않는다
    ref.week.days[ref.dayIndex] = subRaceDayContent(sub, ref.day, setup);
  }

  const isProtectedRaceDay = (day: PlannerDay | undefined) => Boolean(day && (day.isRace || day.isSubRace));

  // 2) 직전 미니 테이퍼 (D-1 ~ D-3)
  for (const sub of subs) {
    const taperDays = sub.distance === '10k' ? 2 : 3;
    for (let back = 1; back <= taperDays; back += 1) {
      const date = addDaysToDateKey(sub.date, -back);
      const ref = findDayRef(plan, date);
      if (!ref) continue;
      if (isProtectedRaceDay(ref.day)) continue;
      if (back === 1) {
        ref.week.days[ref.dayIndex] = miniTaperRest(ref.day, sub);
      } else if (back === 2) {
        ref.week.days[ref.dayIndex] = miniTaperLight(ref.day, sub, 3);
      } else if (HARD_KINDS.has(ref.day.kind) || ref.day.isKey) {
        ref.week.days[ref.dayIndex] = miniTaperLight(ref.day, sub, 4);
      }
    }
  }

  // 3) 직후 회복 조깅 (D+1 3km, D+2 4km)
  for (const sub of subs) {
    for (let after = 1; after <= 2; after += 1) {
      const date = addDaysToDateKey(sub.date, after);
      const ref = findDayRef(plan, date);
      if (!ref) continue;
      if (isProtectedRaceDay(ref.day)) continue;
      ref.week.days[ref.dayIndex] = postRaceRecovery(ref.day, sub, after === 1 ? 3 : 4);
    }
  }

  // 4) 서브 대회 직후 3일 안의 장거리(LSD)는 거리 축소 — 장거리 중복 방지
  for (const sub of subs) {
    const date = addDaysToDateKey(sub.date, 3);
    const ref = findDayRef(plan, date);
    if (!ref) continue;
    if (ref.day.kind !== 'long') continue;
    const original = Number(ref.day.distanceKm) || 0;
    const capped = Math.max(8, Math.round(original * 0.6 * 2) / 2);
    if (capped >= original) continue;
    ref.week.days[ref.dayIndex] = {
      ...ref.day,
      raceAdjust: 'long_capped',
      title: `LSD ${capped}km (서브 대회 직후 — 축소)`,
      main: [
        ...ref.day.main,
        `서브 대회(${sub.name}) 직후라 장거리 중복을 피해 ${original}km → ${capped}km 로 줄였어요`,
      ],
      distanceKm: capped,
      note: [ref.day.note, '🏁 서브 대회 직후 3일 — 장거리는 60%로 축소해 회복을 우선해요.'].filter(Boolean).join(' '),
    };
  }

  // 5) 메인 대회 레이스 데이에 고른 대회 이름 표시
  const mainName = mainRaceDisplayName(setup);
  for (const week of plan.weeks) {
    for (const day of week.days) {
      if (day.isRace) day.raceName = mainName;
    }
  }

  // 6) 주간 합계 · 대표 세션 다시 계산
  for (const week of plan.weeks) {
    const totalKm = Math.round(week.days.reduce((sum, d) => sum + (Number.isFinite(Number(d.distanceKm)) ? Number(d.distanceKm) : 0), 0) * 10) / 10;
    week.totalKm = totalKm;
    const keyDay = week.days.find((d) => d.isRace) ?? week.days.find((d) => d.isSubRace) ?? week.days.find((d) => d.isKey);
    if (keyDay) week.keySession = `${keyDay.weekday} · ${keyDay.title}`;
  }

  return plan;
}

/* ------------------------------------------------------------------ */
/*  로드맵 · 요약                                                        */
/* ------------------------------------------------------------------ */

export function formatRaceDday(dateKey: string, today: string, locale?: string | null): { dday: number; ddayLabel: string } {
  if (!isDateKey(dateKey) || !isDateKey(today)) return { dday: 0, ddayLabel: '' };
  const dday = diffDateKeys(today, dateKey);
  if (dday === 0) return { dday, ddayLabel: 'D-DAY' };
  if (dday > 0) return { dday, ddayLabel: `D-${dday}` };
  return { dday, ddayLabel: getMessages(locale).raceSetup.ddayDone };
}

/** 대회 로드맵 — 서브 대회(날짜순) → 메인 대회 흐름 */
export function buildRaceRoadmap(setup: PlanRaceSetup, today: string, locale?: string | null): RaceRoadmapItem[] {
  const rt = getMessages(locale).raceSetup;
  const distLabels = subRaceDistanceLabels(locale);
  const intLabels = subRaceIntensityLabels(locale);
  const items: RaceRoadmapItem[] = [];
  for (const sub of setup.subs) {
    const { dday, ddayLabel } = formatRaceDday(sub.date, today, locale);
    items.push({
      id: sub.id,
      kind: 'sub',
      date: sub.date,
      name: sub.name,
      label: formatMessage(rt.roadmapSub, { label: distLabels[sub.distance] }),
      dday,
      ddayLabel,
      intensity: sub.intensity,
      intensityLabel: intLabels[sub.intensity],
      distanceKm: subRaceDistanceKm(sub.distance),
    });
  }
  const main = formatRaceDday(setup.mainDate, today, locale);
  items.push({
    id: 'main',
    kind: 'main',
    date: setup.mainDate,
    name: mainRaceDisplayName(setup, locale),
    label: formatMessage(rt.roadmapMain, { label: eventLabelOf(setup.event, locale) }),
    dday: main.dday,
    ddayLabel: main.ddayLabel === 'D-DAY' ? 'D-DAY' : main.ddayLabel,
    intensity: null,
    intensityLabel: null,
    distanceKm: eventKmLabelOf(setup.event).replace(/[^0-9.]/g, '') ? Number(eventKmLabelOf(setup.event).replace(/[^0-9.]/g, '')) : null,
  });
  items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === 'main' ? 1 : -1));
  return items;
}

export type PlanIntensitySummary = {
  weeks: number;
  taperWeeks: number;
  peakWeeklyKm: number;
  maxLongKm: number;
  qualityDays: number;
  qualityKm: number;
  qualitySharePct: number;
};

/** 생성된 플랜의 실제 수치 요약 — 종목별 강도 조절이 적용됐는지 UI·테스트에서 확인 */
export function summarizePlanIntensity(plan: TrainingPlan): PlanIntensitySummary {
  const weeks = plan.weeks ?? [];
  const taperWeeks = weeks.filter((w) => w.phase === 'taper').length;
  const peakWeeklyKm = weeks.reduce((max, w) => Math.max(max, Number(w.totalKm) || 0), 0);
  let maxLongKm = 0;
  let qualityDays = 0;
  let qualityKm = 0;
  let totalKm = 0;
  for (const week of weeks) {
    for (const day of week.days) {
      totalKm += Number(day.distanceKm) || 0;
      if (day.kind === 'long') maxLongKm = Math.max(maxLongKm, Number(day.distanceKm) || 0);
      if (HARD_KINDS.has(day.kind) && day.kind !== 'long' && !day.isRace && !day.isSubRace) {
        qualityDays += 1;
        qualityKm += Number(day.distanceKm) || 0;
      }
    }
  }
  return {
    weeks: weeks.length,
    taperWeeks,
    peakWeeklyKm: Math.round(peakWeeklyKm * 10) / 10,
    maxLongKm: Math.round(maxLongKm * 10) / 10,
    qualityDays,
    qualityKm: Math.round(qualityKm * 10) / 10,
    qualitySharePct: totalKm > 0 ? Math.round((qualityKm / totalKm) * 100) : 0,
  };
}

export type ActivePlanRaceSummary = {
  eventLabel: string | null;
  mainName: string | null;
  mainDate: string | null;
  subRaceCount: number;
};

/** 관리자 배정 모달 — 기존 활성 플랜의 「메인 대회 · 종목 · 서브 대회 수」 요약 */
export function summarizeActivePlanRace(
  planRaw: unknown,
  fallback?: { goalEvent?: string | null; raceDate?: string | null }
): ActivePlanRaceSummary {
  const stored = readStoredRaceSetup(planRaw);
  if (stored) {
    return {
      eventLabel: eventLabelOf(stored.event),
      mainName: stored.mainName ? stored.mainName : null,
      mainDate: stored.mainDate,
      subRaceCount: stored.subs.length,
    };
  }
  const goalEvent = fallback?.goalEvent ?? null;
  const label =
    goalEvent && PLANNER_GOAL_DISTANCES[goalEvent as PlannerGoalDistance]
      ? PLANNER_GOAL_DISTANCES[goalEvent as PlannerGoalDistance].label
      : null;
  return {
    eventLabel: label,
    mainName: null,
    mainDate: fallback?.raceDate ? String(fallback.raceDate).slice(0, 10) : null,
    subRaceCount: 0,
  };
}

/** 종목 선택 UI 한 줄 안내(풀/하프/10km 강도 차이) */
export function describeEventIntensity(event: RaceSetupEvent): { emphasis: string; detail: string } {
  const profile = DISTANCE_INTENSITY_PROFILES[event];
  return { emphasis: profile.emphasis, detail: profile.detail };
}
