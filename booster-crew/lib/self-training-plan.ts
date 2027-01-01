/**
 * 일반 회원 — 러닝 전용 셀프 주간 훈련 프로그램 생성 (순수 도메인 로직)
 *
 *  · 회원이 /my-plan/create 에서 고른 핵심 입력만 받아 기존 buildTrainingPlan 으로 계산한다.
 *  · 핵심 경계: includeStrength 는 서버에서 무조건 false(러닝 전용).
 *      - 클라이언트가 includeStrength / strengthIncluded / strengthLevel / memberId 등을 보내도 전부 무시한다.
 *      - plan_json 루트 strengthIncluded=false · includeStrength=false · selfGenerated=true · source='self'.
 *      - 주간·일간 strength 텍스트와 원칙 목록의 「웨이트」 항목도 결과에서 제거한다(보강운동 루틴·목록 미포함).
 *  · 저장은 기존 assigned_training_plans 테이블 구조 그대로(새 SQL 없음).
 *      - delivery_mode='weekly' · released_until_week=1 → 기존 토요일 18:00 KST 주차별 공개 게이트가 그대로 적용된다.
 *  · 부수효과·DB 접근 없음 — 서버 API · 클라이언트 사전 검증 · 단위 테스트가 같은 함수를 쓴다.
 */
import { addDaysToDateKey, diffDateKeys, isDateKey } from '@/lib/kst'
import { getMessages } from '@/lib/i18n/messages'
import {
  MAX_PLAN_WEEKS,
  MIN_PLAN_WEEKS,
  buildTrainingPlan,
  isPlannerIntensityMode,
  isPlannerInjuryStatus,
  isPlannerRunningExperience,
  nextMondayFrom,
  validatePlannerInput,
  type PlannerDurationKey,
  type PlannerGoalDistance,
  type PlannerInput,
  type PlannerIntensityMode,
  type PlannerInjuryStatus,
  type PlannerRunningExperience,
  type PlannerSafetyWarningItem,
  type PlannerWeekday,
  type TrainingPlan,
} from '@/lib/training-planner'
import {
  PLANNER_DURATIONS,
  PLANNER_WEEKDAYS,
  type PlannerGender,
} from '@/lib/training-planner-patterns'
import {
  SELF_PLAN_DEFAULT_CONDITION,
  adjustIntensityForCondition,
  isSelfPlanCondition,
  type SelfPlanCondition,
} from '@/lib/self-plan-v2'
import {
  applyMemberRaceSetup,
  eventFromGoalDistance,
  normalizeRaceSetupRequest,
  type NormalizedRaceSetupRequest,
} from '@/lib/training-plan-race-setup'

/** 회원 셀프 폼에서 고를 수 있는 목표 거리 — 10km · 하프 · 풀 */
export const SELF_PLAN_EVENTS = ['10k', 'half', 'full'] as const
export type SelfPlanEvent = (typeof SELF_PLAN_EVENTS)[number]

/** 현재 기록(선택)으로 받을 수 있는 종목 */
export const SELF_PLAN_CURRENT_DISTANCES = ['5k', '10k', 'half', 'full'] as const

export const SELF_PLAN_DEFAULT_DAYS = 5
export const SELF_PLAN_DEFAULT_DURATION: PlannerDurationKey = '4m'
export const SELF_PLAN_DEFAULT_GENDER: PlannerGender = 'male'
export const SELF_PLAN_DEFAULT_HEIGHT_CM = 175
export const SELF_PLAN_DEFAULT_WEIGHT_KG = 70
/** 서버가 고정하는 값 — 근력 상태는 거리 계산에 중립(level 3), 근육 상태는 양호 */
export const SELF_PLAN_FIXED_STRENGTH_LEVEL = 3
export const SELF_PLAN_FIXED_MUSCLE_CONDITION = 'good' as const
export const SELF_PLAN_DELIVERY_MODE = 'weekly' as const
export const SELF_PLAN_RELEASED_UNTIL_WEEK = 1

function isSelfPlanEvent(value: unknown): value is SelfPlanEvent {
  return typeof value === 'string' && (SELF_PLAN_EVENTS as readonly string[]).includes(value)
}

function isSelfCurrentDistance(value: unknown): value is PlannerGoalDistance {
  return (
    typeof value === 'string' &&
    (SELF_PLAN_CURRENT_DISTANCES as readonly string[]).includes(value)
  )
}

function toNumber(value: unknown): number | null {
  if (value === '' || value === null || value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/** 실제 달력에 있는 YYYY-MM-DD 인지 — isDateKey 는 형식만 보므로 2027-02-30 같은 날짜를 걸러낸다 */
function isRealDateKey(value: unknown): value is string {
  const key = String(value ?? '').trim().slice(0, 10)
  if (!isDateKey(key)) return false
  const [y, m, d] = key.split('-').map(Number)
  const check = new Date(Date.UTC(y, m - 1, d))
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d
}

function durationKeyForWeeks(weeks: number): PlannerDurationKey {
  const keys: PlannerDurationKey[] = ['6m', '5m', '4m', '3m', '2m', '1m']
  let best: PlannerDurationKey = '4m'
  let diff = Infinity
  for (const key of keys) {
    const d = Math.abs(PLANNER_DURATIONS[key].weeks - weeks)
    if (d < diff) {
      diff = d
      best = key
    }
  }
  return best
}

/**
 * 대회 날짜 → 주수(4~26주). 오늘부터 4주(28일) 미만이거나 날짜가 깨진 값이면 null.
 *  · 클라이언트 폼 안내 문구("대회일까지 N주 프로그램")와 서버 계산이 같은 함수를 쓴다.
 */
export function selfPlanWeeksForRaceDate(
  raceDate: string | null | undefined,
  todayKey: string,
): number | null {
  const key = String(raceDate ?? '').trim().slice(0, 10)
  if (!isRealDateKey(key) || !isRealDateKey(todayKey)) return null
  if (key < todayKey) return null
  const days = diffDateKeys(todayKey, key) + 1
  if (days < MIN_PLAN_WEEKS * 7) return null
  return Math.min(MAX_PLAN_WEEKS, Math.max(MIN_PLAN_WEEKS, Math.floor(days / 7)))
}

export type NormalizedSelfPlanInput = {
  plannerInput: PlannerInput
  /** 대회 날짜(선택) — 있으면 그 날이 플랜 마지막 날 */
  raceDate: string | null
  /** 컨디션 피드백(객관식) — 강도 자동 조절에 이미 반영된 값 */
  condition: SelfPlanCondition
  /** 컨디션 자동 조절 전 회원이 고른 강도(그대로면 null) */
  intensityChoice: PlannerIntensityMode | null
}

export type SelfPlanNormalizeResult =
  | { ok: true; value: NormalizedSelfPlanInput }
  | { ok: false; error: string }

/**
 * 셀프 생성 요청 본문 정규화 · 검증.
 *  · 화이트리스트 필드만 읽는다(memberId · includeStrength · strengthLevel · eliteStrengthMode 등은 무시).
 *  · 오류 문구는 locale 의 messages.selfPlan / plannerValidate 를 그대로 돌려준다.
 */
export function normalizeSelfPlanInput(
  raw: unknown,
  opts: { memberName?: string | null; todayKey: string; locale?: string | null },
): SelfPlanNormalizeResult {
  const t = getMessages(opts.locale).selfPlan
  const body =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}

  const goalRaw = String(body.goalDistance ?? body.goal_distance ?? body.event ?? '').trim()
  if (!isSelfPlanEvent(goalRaw)) return { ok: false, error: t.errorGoalDistance }

  const goalSecondsRaw = toNumber(body.goalSeconds ?? body.goal_seconds)
  if (goalSecondsRaw == null || goalSecondsRaw <= 0) return { ok: false, error: t.errorGoalTime }

  // 현재 기록(선택) — 종목과 기록이 둘 다 유효할 때만 반영
  const currentDistanceRaw = body.currentDistance ?? body.current_distance
  const currentDistance = isSelfCurrentDistance(currentDistanceRaw) ? currentDistanceRaw : null
  const currentSecondsRaw = toNumber(body.currentSeconds ?? body.current_seconds)
  const currentSeconds = currentSecondsRaw != null && currentSecondsRaw > 0 ? Math.round(currentSecondsRaw) : null

  const weeklyKmRaw = toNumber(body.weeklyKm ?? body.weekly_km)
  const weeklyKm = weeklyKmRaw != null && weeklyKmRaw > 0 ? weeklyKmRaw : null

  const daysRaw = toNumber(body.daysPerWeek ?? body.days_per_week)
  const daysPerWeek = daysRaw == null ? SELF_PLAN_DEFAULT_DAYS : daysRaw
  if (!Number.isInteger(daysPerWeek) || daysPerWeek < 3 || daysPerWeek > 6) {
    return { ok: false, error: t.errorDays }
  }

  // 포인트 훈련 요일 — 없으면 기본 [목, 일], 있으면 2~3개만 허용
  const rawPointDays = body.pointDays ?? body.point_days
  let pointDays: PlannerWeekday[]
  if (rawPointDays === undefined || rawPointDays === null) {
    pointDays = ['목', '일']
  } else {
    if (!Array.isArray(rawPointDays)) return { ok: false, error: t.errorPointDays }
    const picked = new Set<string>()
    for (const v of rawPointDays) {
      const s = String(v ?? '').trim()
      if ((PLANNER_WEEKDAYS as readonly string[]).includes(s)) picked.add(s)
    }
    pointDays = PLANNER_WEEKDAYS.filter((d) => picked.has(d))
    if (pointDays.length < 2 || pointDays.length > 3) return { ok: false, error: t.errorPointDays }
  }

  // 4단계 강도·양 — 없으면 기존과 같은 balanced
  const intensityRaw = body.intensityMode ?? body.intensity_mode
  let intensityMode: PlannerIntensityMode = 'balanced'
  if (intensityRaw !== undefined && intensityRaw !== null && intensityRaw !== '') {
    if (!isPlannerIntensityMode(intensityRaw)) return { ok: false, error: t.errorIntensity }
    intensityMode = intensityRaw
  }

  // 내 훈련 플랜 v2 — 컨디션 피드백(객관식 4개) → 강도 자동 조절
  //  좋음=그대로 · 약간 피곤=한 단계 아래 · 근육통·주의/회복 필요=보수적 상한
  const conditionRaw = body.condition ?? body.conditionFeedback ?? body.condition_feedback
  let condition: SelfPlanCondition = SELF_PLAN_DEFAULT_CONDITION
  if (conditionRaw !== undefined && conditionRaw !== null && String(conditionRaw).trim() !== '') {
    if (!isSelfPlanCondition(conditionRaw)) return { ok: false, error: t.errorCondition }
    condition = conditionRaw
  }
  const chosenIntensity = intensityMode
  intensityMode = adjustIntensityForCondition(chosenIntensity, condition)
  const intensityChoice = intensityMode === chosenIntensity ? null : chosenIntensity

  // 러닝 경력(선택) — 없으면 미지정(null) · 기존 계산과 100% 동일
  const experienceRaw = body.runningExperience ?? body.running_experience
  let runningExperience: PlannerRunningExperience | null = null
  if (experienceRaw !== undefined && experienceRaw !== null && String(experienceRaw).trim() !== '') {
    const value = String(experienceRaw).trim()
    if (!isPlannerRunningExperience(value)) return { ok: false, error: t.errorRunningExperience }
    runningExperience = value
  }

  // 최근 부상 상태(선택) — 없으면 미지정(null) · recovering 이면 보수적 상한(0.85×) 보정
  const injuryRaw = body.injuryStatus ?? body.injury_status
  let injuryStatus: PlannerInjuryStatus | null = null
  if (injuryRaw !== undefined && injuryRaw !== null && String(injuryRaw).trim() !== '') {
    const value = String(injuryRaw).trim()
    if (!isPlannerInjuryStatus(value)) return { ok: false, error: t.errorInjuryStatus }
    injuryStatus = value
  }

  const gender: PlannerGender = body.gender === 'female' ? 'female' : SELF_PLAN_DEFAULT_GENDER
  const heightCm = toNumber(body.heightCm ?? body.height_cm) ?? SELF_PLAN_DEFAULT_HEIGHT_CM
  const weightKg = toNumber(body.weightKg ?? body.weight_kg) ?? SELF_PLAN_DEFAULT_WEIGHT_KG
  const ageRaw = toNumber(body.age)
  const age = ageRaw != null && ageRaw > 0 ? Math.round(ageRaw) : null
  const bodyFatRaw = toNumber(body.bodyFatPct ?? body.body_fat_pct)
  const bodyFatPct = bodyFatRaw != null && bodyFatRaw > 0 ? bodyFatRaw : null
  const maxHrRaw = toNumber(body.maxHr ?? body.max_hr)
  const maxHr = maxHrRaw != null && maxHrRaw > 0 ? Math.round(maxHrRaw) : null

  // 기간 — 대회 날짜가 있으면 그 날이 마지막 날이 되도록 주수·시작일을 계산한다.
  const raceRaw = String(body.raceDate ?? body.race_date ?? '').trim().slice(0, 10)
  let raceDate: string | null = null
  if (raceRaw) {
    if (!isRealDateKey(raceRaw)) return { ok: false, error: t.errorRaceDate }
    if (raceRaw < opts.todayKey) return { ok: false, error: t.errorRacePast }
    const weeks = selfPlanWeeksForRaceDate(raceRaw, opts.todayKey)
    if (weeks == null) return { ok: false, error: t.errorRaceTooSoon }
    raceDate = raceRaw
  }

  let startDate: string
  let duration: PlannerDurationKey
  let weeksOverride: number | null = null
  if (raceDate) {
    const weeks = selfPlanWeeksForRaceDate(raceDate, opts.todayKey) as number
    weeksOverride = weeks
    startDate = addDaysToDateKey(raceDate, -(weeks * 7 - 1))
    duration = durationKeyForWeeks(weeks)
  } else {
    const durRaw = String(body.duration ?? '').trim()
    if (durRaw && !(durRaw in PLANNER_DURATIONS)) return { ok: false, error: t.errorDuration }
    duration = (durRaw || SELF_PLAN_DEFAULT_DURATION) as PlannerDurationKey
    const startRaw = String(body.startDate ?? body.start_date ?? '').trim().slice(0, 10)
    if (startRaw) {
      if (!isRealDateKey(startRaw) || startRaw < opts.todayKey) return { ok: false, error: t.errorStartDate }
      startDate = startRaw
    } else {
      startDate = nextMondayFrom(opts.todayKey)
    }
  }

  const plannerInput: PlannerInput = {
    athleteName: (opts.memberName ?? '').trim() || undefined,
    goalDistance: goalRaw,
    goalSeconds: Math.round(goalSecondsRaw),
    currentDistance: currentDistance && currentSeconds != null ? currentDistance : null,
    currentSeconds: currentDistance && currentSeconds != null ? currentSeconds : null,
    weeklyKm,
    daysPerWeek,
    pointDays,
    gender,
    heightCm,
    weightKg,
    weightTier: 'general',
    // 근력 관련 입력은 셀프 생성에서 받지 않는다 — 거리 계산에 중립적인 고정값
    strengthLevel: SELF_PLAN_FIXED_STRENGTH_LEVEL,
    muscleCondition: SELF_PLAN_FIXED_MUSCLE_CONDITION,
    age,
    bodyFatPct,
    maxHr,
    duration,
    startDate,
    weeksOverride,
    eliteStrengthMode: false,
    intensityMode,
    runningExperience,
    injuryStatus,
  }

  const validation = validatePlannerInput(plannerInput, opts.locale)
  if (!validation.ok) {
    return { ok: false, error: validation.errors[0] ?? t.errorGeneric }
  }

  return { ok: true, value: { plannerInput, raceDate, condition, intensityChoice } }
}

/**
 * 러닝 전용 보장 — 일간 strength 텍스트와 원칙 목록의 「웨이트」 항목을 결과에서 제거한다.
 *  · buildMemberAssignedPlan 의 회원 응답 마스킹(러닝만 배정)과 별개로, 저장되는 plan_json 자체에도
 *    보강운동 루틴·목록이 남지 않게 한다.
 */
export function stripStrengthFromPlan(plan: TrainingPlan): TrainingPlan {
  plan.strengthIncluded = false
  plan.eliteStrengthMode = false
  plan.weeks = plan.weeks.map((w) => ({
    ...w,
    days: w.days.map((d) => (d.strength != null ? { ...d, strength: null } : d)),
  }))
  if (Array.isArray(plan.principles)) {
    plan.principles = plan.principles.filter((p) => p.id !== 'strength')
  }
  return plan
}

export type SelfPlanBuildResult =
  | {
      ok: true
      plan: TrainingPlan
      title: string
      goalEvent: PlannerGoalDistance
      goalTimeSec: number
      weeks: number
      startDate: string
      raceDate: string
      intensityMode: PlannerIntensityMode
      condition: SelfPlanCondition
      intensityChoice: PlannerIntensityMode | null
      runningExperience: PlannerRunningExperience | null
      injuryStatus: PlannerInjuryStatus | null
      safetyWarnings: PlannerSafetyWarningItem[]
      selfGenerated: true
      includeStrength: false
    }
  | { ok: false; error: string }

/**
 * 내 훈련 플랜 v2 — 목표 대회 이름·공용 대회 id·서브 대회(최대 3개) 요청을 069 대회 설정 형식으로 정리한다.
 *  · 대회 날짜(raceDate)가 있을 때만 의미가 있다 — 없으면 null(대회 설정 없이 기간으로만 진행).
 *  · 이름·서브 대회가 모두 비어 있으면 null(기존과 동일하게 raceSetup 기본값만).
 */
function readSelfRaceSetupRequest(
  body: Record<string, unknown>,
  goalRaw: string,
  raceDate: string | null,
  todayKey: string,
  locale?: string | null,
): { ok: true; request: NormalizedRaceSetupRequest | null } | { ok: false; error: string } {
  if (!raceDate) return { ok: true, request: null }
  const mainName = typeof (body.mainName ?? body.main_name ?? body.mainRaceName) === 'string'
    ? String(body.mainName ?? body.main_name ?? body.mainRaceName).trim().slice(0, 60)
    : ''
  const mainRaceIdRaw = body.mainRaceId ?? body.main_race_id
  const mainRaceId = typeof mainRaceIdRaw === 'string' && mainRaceIdRaw.trim() ? mainRaceIdRaw.trim().slice(0, 80) : null
  const subsRaw = body.subs ?? body.subRaces ?? body.sub_races
  const hasSubs = Array.isArray(subsRaw) && subsRaw.length > 0
  if (!mainName && !mainRaceId && !hasSubs) return { ok: true, request: null }
  const normalized = normalizeRaceSetupRequest(
    {
      event: eventFromGoalDistance(goalRaw),
      mainName,
      mainDate: raceDate,
      mainRaceId,
      subs: Array.isArray(subsRaw) ? subsRaw : [],
    },
    { today: todayKey, locale },
  )
  if (!normalized.ok) return { ok: false, error: normalized.error }
  return { ok: true, request: normalized.value }
}

/**
 * 회원 셀프용 러닝 전용 주간 프로그램 생성.
 *  · includeStrength 는 언제나 false — 요청 본문에 includeStrength:true 가 있어도 무시된다.
 *  · plan_json 루트: strengthIncluded=false · includeStrength=false · selfGenerated=true · source='self' · intensityMode.
 *  · 컨디션 피드백으로 강도 자동 조절(약간 피곤=한 단계 아래 · 근육통/회복=보수적 상한).
 *  · 목표 대회 이름·서브 대회를 보내면 069 대회 설정으로 스케줄에 자동 연결한다(당일 대체 · 미니 테이퍼 · 직후 회복).
 */
export function buildSelfTrainingPlan(
  raw: unknown,
  opts: { memberName?: string | null; todayKey: string; locale?: string | null },
): SelfPlanBuildResult {
  const normalized = normalizeSelfPlanInput(raw, opts)
  if (!normalized.ok) return normalized

  const { plannerInput, condition, intensityChoice, raceDate } = normalized.value
  let plan: TrainingPlan
  try {
    plan = buildTrainingPlan(plannerInput)
  } catch (err) {
    console.error('[self-plan] build failed', err)
    return { ok: false, error: getMessages(opts.locale).selfPlan.errorGeneric }
  }
  plan.strengthIncluded = false
  plan.eliteStrengthMode = false
  plan.includeStrength = false
  plan.selfGenerated = true
  plan.source = 'self'
  const intensityMode = plannerInput.intensityMode ?? 'balanced'
  plan.intensityMode = intensityMode
  plan.conditionFeedback = condition
  if (intensityChoice) plan.intensityChoice = intensityChoice
  stripStrengthFromPlan(plan)

  // 목표 대회 이름 · 서브 대회 — 069 대회 설정으로 스케줄에 자동 연결
  const body = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const raceReq = readSelfRaceSetupRequest(body, String(body.goalDistance ?? body.goal_distance ?? body.event ?? '').trim(), raceDate, opts.todayKey, opts.locale)
  if (!raceReq.ok) return raceReq
  if (raceReq.request) {
    const firstWeek = plan.weeks[0]
    const lastWeek = plan.weeks[plan.weeks.length - 1]
    const lastDay = lastWeek.days[lastWeek.days.length - 1]
    const applied = applyMemberRaceSetup({
      plan,
      row: {
        start_date: String(firstWeek.startDate).slice(0, 10),
        race_date: String(lastDay?.date ?? lastWeek.endDate).slice(0, 10),
        weeks: plan.weeksCount,
      },
      request: raceReq.request,
      today: opts.todayKey,
      nowIso: new Date().toISOString(),
      updatedBy: 'member',
      locale: opts.locale,
    })
    if (!applied.ok) return { ok: false, error: applied.error }
    plan = applied.plan
    plan.selfGenerated = true
    plan.includeStrength = false
    plan.source = 'self'
    plan.intensityMode = intensityMode
    plan.conditionFeedback = condition
    if (intensityChoice) plan.intensityChoice = intensityChoice
    // 069 재생성은 플랜 루트에 strengthIncluded=false 를 남길 수 있다 — 셀프는 항상 러닝 전용
    plan.strengthIncluded = false
    plan.eliteStrengthMode = false
    stripStrengthFromPlan(plan)
  }

  const firstWeek = plan.weeks[0]
  const lastWeek = plan.weeks[plan.weeks.length - 1]
  const lastDay = lastWeek.days[lastWeek.days.length - 1]
  const weeks = plan.weeksCount
  const title = `${plan.goal.label} ${plan.goal.timeLabel} (${weeks}주)`.slice(0, 120)

  return {
    ok: true,
    plan,
    title,
    goalEvent: plan.goal.distance,
    goalTimeSec: Math.round(plan.goal.seconds),
    weeks,
    startDate: String(firstWeek.startDate).slice(0, 10),
    raceDate: String(lastDay?.date ?? lastWeek.endDate).slice(0, 10),
    intensityMode,
    condition,
    intensityChoice,
    runningExperience: plannerInput.runningExperience ?? null,
    injuryStatus: plannerInput.injuryStatus ?? null,
    safetyWarnings: plan.safetyWarnings ?? [],
    selfGenerated: true,
    includeStrength: false,
  }
}

export type SelfPlanInsertRow = {
  member_id: string
  assigned_by: null
  title: string
  goal_event: string
  goal_time_sec: number
  weeks: number
  start_date: string
  race_date: string
  plan_json: Record<string, unknown>
  completed_dates: string[]
  status: 'active'
  delivery_mode: 'weekly'
  released_until_week: number
  last_notified_at: string
  created_at: string
  updated_at: string
}

/**
 * assigned_training_plans 삽입 행 — 기존 관리자 배정(createAssignedPlans)과 같은 컬럼 구조.
 *  · delivery_mode='weekly' · released_until_week=1 → 토요일 18:00 KST 주차별 공개 게이트가 자동 적용된다.
 *  · assigned_by=null(관리자 배정이 아닌 회원 자가 생성) · member_id 는 세션 회원으로 고정된다.
 */
export function buildSelfPlanInsertRow(
  plan: TrainingPlan,
  memberId: string,
  nowIso: string = new Date().toISOString(),
): SelfPlanInsertRow {
  const firstWeek = plan.weeks[0]
  const lastWeek = plan.weeks[plan.weeks.length - 1]
  const lastDay = lastWeek.days[lastWeek.days.length - 1]
  const weeks = plan.weeksCount
  const title = `${plan.goal.label} ${plan.goal.timeLabel} (${weeks}주)`.slice(0, 120)
  return {
    member_id: memberId,
    assigned_by: null,
    title,
    goal_event: plan.goal.distance,
    goal_time_sec: Math.round(plan.goal.seconds),
    weeks,
    start_date: String(firstWeek.startDate).slice(0, 10),
    race_date: String(lastDay?.date ?? lastWeek.endDate).slice(0, 10),
    plan_json: plan as unknown as Record<string, unknown>,
    completed_dates: [],
    status: 'active',
    delivery_mode: SELF_PLAN_DELIVERY_MODE,
    released_until_week: SELF_PLAN_RELEASED_UNTIL_WEEK,
    last_notified_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
  }
}
