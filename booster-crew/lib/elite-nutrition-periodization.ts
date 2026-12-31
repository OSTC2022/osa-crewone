/**
 * 크루원 엘리트 코칭 엔진 — 1단계: 체성분 · 영양 주기화 (순수 계산 모듈)
 *
 *  · 새 SQL 없이 기존 assigned_training_plans / plan_json 구조를 그대로 재사용한다.
 *  · 근거: 2023 IOC consensus on REDs (BJSM 57:1073) · Stellingwerff et al.(2019) periodized nutrition framework ·
 *    Burke et al.(2019) IAAF consensus · "Fuel for the Work Required" (Impey et al. 2018) ·
 *    Blagrove et al.(2017) strength training review.
 *  · 노하우 보호: 이 모듈의 계산·근거 문구는 총관리자 화면(/pace/planner)에서만 요약 노출하고,
 *    일반 회원 화면(/my-plan)에는 실행 가능한 1줄(memberOneLiner)만 넘긴다.
 *  · 서버·클라이언트 공용(부수효과 없음, DB 접근 없음).
 */

import {
  PLANNER_WEIGHT_TIERS,
  resolveWeightTier,
  weightTierBandFor,
  type PlannerGender,
  type PlannerPhaseId,
  type PlannerWeightTier,
} from '@/lib/training-planner-patterns'

/* ------------------------------------------------------------------ */
/*  타입                                                               */
/* ------------------------------------------------------------------ */

/** 오늘 훈련 유형 — 영양 전략 분기 기준 */
export type EliteNutritionDayType = 'easy' | 'rest' | 'quality' | 'lsd'

/** 주기화 단계 — base(비시즌·기초기) → cut(대회 8~12주 전 정밀 컷팅) → taper(테이퍼 충전) → race(레이스) */
export type EliteNutritionPhase = 'base' | 'cut' | 'taper' | 'race'

/** 체성분 단계 — 기초기 유지 / 정밀 컷팅 / 테이퍼 충전 */
export type BodyCompStageId = 'base' | 'cut' | 'taper'

export type EliteNutritionInput = {
  weightTier?: PlannerWeightTier | null
  currentWeightKg: number
  /** 목표 체중(kg). 없으면 현재 체중 = 목표로 보고 감량 없음으로 계산(하위호환) */
  targetWeightKg?: number | null
  gender?: PlannerGender | string | null
  /** 대회까지 남은 주수(0 = 레이스 주) */
  weeks: number
  dayType: EliteNutritionDayType
  trainingPhase: EliteNutritionPhase
}

export type ProteinTarget = {
  gPerKgLow: number
  gPerKgHigh: number
  gramsLow: number
  gramsHigh: number
  /** 하루 분할 횟수(3~4회) */
  splits: number
  perMealLowG: number
  perMealHighG: number
  ratioLabel: string
  gramsLabel: string
  splitLabel: string
  label: string
}

export type EnergyStrategy = {
  mode: 'full_carb' | 'maintain' | 'light_deficit' | 'taper_charge' | 'race_fuel'
  headline: string
  oneLiner: string
  deficitKcal: number
}

export type BodyCompStageInfo = {
  id: BodyCompStageId
  label: string
  headline: string
  detail: string
  bodyFatRangeLabel: string
  weeklyTargetLabel: string
}

export type EliteNutritionPlan = {
  tier: PlannerWeightTier
  tierLabel: string
  gender: PlannerGender
  currentWeightKg: number
  targetWeightKg: number
  /** current − target (양수 = 감량 필요 kg) */
  gapKg: number
  needsLoss: boolean
  phase: EliteNutritionPhase
  dayType: EliteNutritionDayType
  stage: BodyCompStageInfo
  protein: ProteinTarget
  energy: EnergyStrategy
  /** /my-plan 실행 1줄 — 공식·근거 없이 오늘 실행만 */
  memberOneLiner: string
}

export type NutritionTimelineStep = {
  id: 'base' | 'cut' | 'taper' | 'recovery'
  label: string
  weeksLabel: string
  headline: string
}

export type EliteNutritionSummary = {
  tier: PlannerWeightTier
  tierLabel: string
  bodyFatRangeLabel: string
  currentWeightKg: number
  targetWeightKg: number
  gapKg: number
  needsLoss: boolean
  /** 적자/고볼륨 기준 하루 단백질 목표(2.0~2.5 g/kg) */
  protein: ProteinTarget
  /** 단계별 오늘의 에너지 전략 한 줄 (컷팅 기간 기준) */
  dayStrategies: Record<EliteNutritionDayType, string>
  timeline: NutritionTimelineStep[]
}

/* ------------------------------------------------------------------ */
/*  상수                                                               */
/* ------------------------------------------------------------------ */

/** 단백질 범위(g/kg/일) — 적자·고볼륨 시 2.0~2.5 g/kg */
export const PROTEIN_G_PER_KG = {
  /** 적자(이지·휴식 in 컷팅): 단백질 방어 상한대 */
  deficit: { low: 2.2, high: 2.5 },
  /** 고볼륨(포인트·LSD): 산화·회복 수요 */
  highVolume: { low: 2.0, high: 2.4 },
  /** 기초기·테이퍼 이지/휴식: 기본 회복 */
  basic: { low: 2.0, high: 2.2 },
} as const

/** 이지·휴식일 가벼운 적자 목표 — 수준별 −250 ~ −350 kcal (조준점) */
export const DEFICIT_KCAL_BY_TIER: Record<PlannerWeightTier, number> = {
  general: 250,
  competitive: 300,
  elite: 350,
}

/** 정밀 컷팅 시작 창 — 대회 8~12주 전(코드에서는 12주 전부터 시작, 늦어도 8주 전) */
export const PRECISION_CUT_WEEKS_OUT = 12

/** 기초기(비시즌) 허용 트레이닝 체중 여유 — 경기 체중 +2~4% */
export const BASE_WEIGHT_SURPLUS_LABEL = '+2~4%'

/* ------------------------------------------------------------------ */
/*  작은 도우미                                                        */
/* ------------------------------------------------------------------ */

function roundTo5(v: number): number {
  return Math.round(v / 5) * 5
}

function safeWeight(kg: number | null | undefined): number {
  const n = Number(kg)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function normalizeGender(gender: PlannerGender | string | null | undefined): PlannerGender {
  return gender === 'female' ? 'female' : 'male'
}

function normalizeDayType(dayType: EliteNutritionDayType | string | null | undefined): EliteNutritionDayType {
  return dayType === 'rest' || dayType === 'quality' || dayType === 'lsd' ? dayType : 'easy'
}

function normalizePhase(phase: EliteNutritionPhase | string | null | undefined): EliteNutritionPhase {
  return phase === 'cut' || phase === 'taper' || phase === 'race' ? phase : 'base'
}

/* ------------------------------------------------------------------ */
/*  단백질                                                            */
/* ------------------------------------------------------------------ */

/** kg · g/kg 범위 → 하루 단백질 목표(g) · 분할(3~4회) 계산 */
export function proteinTargetFor(weightKg: number, gPerKgLow: number, gPerKgHigh: number): ProteinTarget {
  const kg = safeWeight(weightKg)
  const gramsLow = roundTo5(kg * gPerKgLow)
  const gramsHigh = roundTo5(kg * gPerKgHigh)
  // 한 끼 30~40g 안에 들어오도록 분할 — 120g 미만은 3회, 그 이상은 최대 4회
  const splits = gramsHigh >= 120 ? Math.max(3, Math.min(4, Math.round(gramsHigh / 40))) : 3
  const perMealLowG = roundTo5(gramsLow / splits)
  const perMealHighG = roundTo5(gramsHigh / splits)
  const perMealLabel = perMealLowG === perMealHighG ? `${perMealLowG}g` : `${perMealLowG}~${perMealHighG}g`
  const gramsLabel = gramsLow === gramsHigh ? `${gramsLow}g` : `${gramsLow}~${gramsHigh}g`
  return {
    gPerKgLow,
    gPerKgHigh,
    gramsLow,
    gramsHigh,
    splits,
    perMealLowG,
    perMealHighG,
    ratioLabel: `${gPerKgLow.toFixed(1)}~${gPerKgHigh.toFixed(1)} g/kg`,
    gramsLabel,
    splitLabel: `${splits}회 분할(1회 ${perMealLabel})`,
    label: `단백질 ${gramsLabel} · ${splits}회 분할(1회 ${perMealLabel})`,
  }
}

function proteinRangeFor(args: {
  phase: EliteNutritionPhase
  dayType: EliteNutritionDayType
  needsLoss: boolean
}): { low: number; high: number } {
  const { phase, dayType, needsLoss } = args
  if (phase === 'cut' && (dayType === 'easy' || dayType === 'rest') && needsLoss) {
    return PROTEIN_G_PER_KG.deficit
  }
  if (dayType === 'quality' || dayType === 'lsd') return PROTEIN_G_PER_KG.highVolume
  return PROTEIN_G_PER_KG.basic
}

/* ------------------------------------------------------------------ */
/*  에너지 전략 — "Fuel for the Work Required"                         */
/* ------------------------------------------------------------------ */

function energyStrategyFor(args: {
  tier: PlannerWeightTier
  phase: EliteNutritionPhase
  dayType: EliteNutritionDayType
  needsLoss: boolean
}): EnergyStrategy {
  const { tier, phase, dayType, needsLoss } = args
  const isQuality = dayType === 'quality'
  const isLsd = dayType === 'lsd'
  const isRest = dayType === 'rest'

  if (phase === 'race') {
    return {
      mode: 'race_fuel',
      headline: '탄수 100% 충전',
      deficitKcal: 0,
      oneLiner: isRest ? '레이스 주간 휴식일 — 탄수 100% 충전 (컷 금지)' : '레이스 데이 — 탄수 100% 충전 · 경기 중 탄수 보급',
    }
  }

  if (phase === 'taper') {
    return {
      mode: 'taper_charge',
      headline: '탄수 100% 충전 (테이퍼)',
      deficitKcal: 0,
      oneLiner: isRest
        ? '테이퍼 휴식일 — 탄수 비중↑ · 컷 금지'
        : isQuality || isLsd
          ? '테이퍼 — 탄수 100% 충전 (컷 금지)'
          : '테이퍼 이지런 — 탄수 비중↑ (컷 금지)',
    }
  }

  if (phase === 'base') {
    if (isQuality) {
      return {
        mode: 'full_carb',
        headline: '탄수 100% 충전',
        deficitKcal: 0,
        oneLiner: '기초기 포인트 날 — 탄수 100% 충전 · 적자 없음',
      }
    }
    if (isLsd) {
      return {
        mode: 'full_carb',
        headline: '탄수 100% 충전',
        deficitKcal: 0,
        oneLiner: '기초기 LSD 날 — 탄수 100% 충전 · 적자 없음',
      }
    }
    return {
      mode: 'maintain',
      headline: '적자 없음 (유지)',
      deficitKcal: 0,
      oneLiner: isRest ? '기초기 휴식일 — 적자 없이 유지' : '기초기 이지런 — 적자 없이 유지',
    }
  }

  // phase === 'cut' — 정밀 컷팅 (대회 8~12주 전)
  if (isQuality) {
    return {
      mode: 'full_carb',
      headline: '탄수 100% 충전',
      deficitKcal: 0,
      oneLiner: '포인트 날 — 탄수 100% 충전 (컷 금지)',
    }
  }
  if (isLsd) {
    return {
      mode: 'full_carb',
      headline: '탄수 100% 충전',
      deficitKcal: 0,
      oneLiner: 'LSD 날 — 탄수 100% 충전 (컷 금지)',
    }
  }
  if (!needsLoss) {
    return {
      mode: 'maintain',
      headline: '적자 없음 (유지)',
      deficitKcal: 0,
      oneLiner: isRest ? '휴식일 — 적자 없이 유지(목표 체중 도달)' : '이지런 날 — 적자 없이 유지(목표 체중 도달)',
    }
  }
  const deficitKcal = DEFICIT_KCAL_BY_TIER[tier]
  return {
    mode: 'light_deficit',
    headline: `가벼운 컷 −${deficitKcal}kcal`,
    deficitKcal,
    oneLiner: isRest
      ? `휴식일 — 가벼운 컷 −${deficitKcal}kcal · 단백질 위주`
      : `이지런 날 — 가벼운 컷 −${deficitKcal}kcal`,
  }
}

/* ------------------------------------------------------------------ */
/*  체성분 단계                                                        */
/* ------------------------------------------------------------------ */

function bodyCompStageFor(args: {
  tier: PlannerWeightTier
  phase: EliteNutritionPhase
  weeks: number
  bodyFatRangeLabel: string
}): BodyCompStageInfo {
  const { phase, weeks, bodyFatRangeLabel } = args
  if (phase === 'taper' || phase === 'race') {
    return {
      id: 'taper',
      label: '테이퍼 충전',
      headline: '테이퍼 — 탄수 100% 충전(글리코겐 로딩)',
      detail: '컷 종료 · 탄수 비중↑, 체중은 수분·글리코겐으로 1~2kg 늘어도 정상',
      bodyFatRangeLabel,
      weeklyTargetLabel: '컷 종료 · 충전',
    }
  }
  if (phase === 'cut') {
    const wk = Math.max(0, Math.round(Number(weeks) || 0))
    return {
      id: 'cut',
      label: '정밀 컷팅',
      headline: wk > 0 ? `정밀 컷팅 — 대회 ${wk}주 전` : '정밀 컷팅',
      detail: '포인트·LSD 날은 탄수 100% 충전(컷 금지), 이지·휴식일만 가벼운 적자(−250~350kcal) · 주당 −0.5kg 이내',
      bodyFatRangeLabel,
      weeklyTargetLabel: '주 −0.3~0.5kg (체중 0.7%/주 이내)',
    }
  }
  return {
    id: 'base',
    label: '기초기 유지',
    headline: `기초기 — 경기 체중 ${BASE_WEIGHT_SURPLUS_LABEL} 여유로 유지`,
    detail: '감량 없이 지구력·근기반을 쌓는 구간 · 탄수 충분히, 적자 없음',
    bodyFatRangeLabel,
    weeklyTargetLabel: `유지 · 경기 체중 ${BASE_WEIGHT_SURPLUS_LABEL}`,
  }
}

/* ------------------------------------------------------------------ */
/*  주간 스케줄 ↔ 영양 주기화 매핑                                     */
/* ------------------------------------------------------------------ */

/** 플래너 주차(phase + 주차 번호) → 영양 주기화 단계 */
export function trainingPhaseForWeek(args: {
  phase: PlannerPhaseId | string | null | undefined
  weekIndex: number
  totalWeeks: number
}): EliteNutritionPhase {
  const total = Math.max(1, Math.round(Number(args.totalWeeks) || 1))
  const idx = Math.min(total, Math.max(1, Math.round(Number(args.weekIndex) || 1)))
  if (idx >= total) return 'race'
  if (args.phase === 'taper') return 'taper'
  const weeksToRace = total - idx
  return weeksToRace <= PRECISION_CUT_WEEKS_OUT ? 'cut' : 'base'
}

/** PlannerDay 종류 → 오늘의 영양 dayType */
export function nutritionDayTypeForKind(kind: string | null | undefined, isRace?: boolean | null): EliteNutritionDayType {
  if (isRace || kind === 'race') return 'quality'
  switch (kind) {
    case 'rest':
      return 'rest'
    case 'long':
      return 'lsd'
    case 'hills':
    case 'tempo':
    case 'threshold':
    case 'interval':
    case 'speed':
      return 'quality'
    default:
      return 'easy'
  }
}

/** /my-plan 실행 1줄 노출 자격 — 「러닝 + 근력·보강운동」 배정 또는 기록형·엘리트 수준만 */
export function isEliteNutritionEligible(args: {
  strengthIncluded?: boolean | null
  weightTier?: PlannerWeightTier | null
}): boolean {
  return args.strengthIncluded === true || resolveWeightTier(args.weightTier) !== 'general'
}

/* ------------------------------------------------------------------ */
/*  하루 영양 계산                                                     */
/* ------------------------------------------------------------------ */

export function eliteNutritionForDay(input: EliteNutritionInput): EliteNutritionPlan {
  const tier = resolveWeightTier(input.weightTier)
  const tierLabel = PLANNER_WEIGHT_TIERS[tier].label
  const gender = normalizeGender(input.gender)
  const band = weightTierBandFor(tier, gender)
  const dayType = normalizeDayType(input.dayType)
  const phase = normalizePhase(input.trainingPhase)
  const currentWeightKg = safeWeight(input.currentWeightKg)
  const targetWeightKg =
    input.targetWeightKg != null && Number(input.targetWeightKg) > 0
      ? Number(input.targetWeightKg)
      : currentWeightKg
  const gapKg = Math.max(0, Math.round((currentWeightKg - targetWeightKg) * 10) / 10)
  const needsLoss = gapKg >= 0.5

  const range = proteinRangeFor({ phase, dayType, needsLoss })
  const protein = proteinTargetFor(currentWeightKg, range.low, range.high)
  const energy = energyStrategyFor({ tier, phase, dayType, needsLoss })

  const bodyFatRangeLabel = `체지방 참고 ${band.bodyFatLow}~${band.bodyFatHigh}%`
  const stage = bodyCompStageFor({ tier, phase, weeks: input.weeks, bodyFatRangeLabel })

  // 회원 화면 1줄 — 실행만, 공식·근거 없음
  const shortAction = (() => {
    if (phase === 'race') return '레이스 데이 탄수 100% 충전'
    if (phase === 'taper') return '테이퍼 탄수 충전'
    if (dayType === 'quality') return '포인트 날 탄수 충분히'
    if (dayType === 'lsd') return 'LSD 날 탄수 충분히'
    if (phase === 'cut' && needsLoss) {
      return `${dayType === 'rest' ? '휴식일' : '이지런 날'} −${energy.deficitKcal}kcal 가벼운 컷`
    }
    if (phase === 'cut') return '목표 체중 — 적자 없이 유지'
    return '기초기 — 적자 없이 유지'
  })()
  const memberOneLiner = `단백질 ${protein.gramsLabel}(${protein.splits}회 분할) · ${shortAction}`

  return {
    tier,
    tierLabel,
    gender,
    currentWeightKg,
    targetWeightKg,
    gapKg,
    needsLoss,
    phase,
    dayType,
    stage,
    protein,
    energy,
    memberOneLiner,
  }
}

/* ------------------------------------------------------------------ */
/*  플래너 요약 — 영양·체성분 주기화                                   */
/* ------------------------------------------------------------------ */

/** 주차 목록(phase 포함) → 기초기 유지 → 정밀 컷팅 → 테이퍼 충전 → 대회 후 복귀 타임라인 */
export function buildNutritionTimeline(args: {
  weekPhases: Array<{ index: number; phase: PlannerPhaseId | string }>
  totalWeeks?: number
}): NutritionTimelineStep[] {
  const totalWeeks = Math.max(
    1,
    Math.round(Number(args.totalWeeks) || args.weekPhases.length || 1),
  )
  const byPhase: Record<'base' | 'cut' | 'taper', number[]> = { base: [], cut: [], taper: [] }
  for (const wk of args.weekPhases) {
    const phase = trainingPhaseForWeek({ phase: wk.phase, weekIndex: wk.index, totalWeeks })
    const bucket = phase === 'race' || phase === 'taper' ? 'taper' : phase
    byPhase[bucket].push(wk.index)
  }
  const steps: NutritionTimelineStep[] = []
  const weeksLabelOf = (weeks: number[]): string => {
    if (weeks.length === 0) return ''
    const start = Math.min(...weeks)
    const end = Math.max(...weeks)
    return start === end ? `${start}주` : `${start}~${end}주`
  }
  if (byPhase.base.length > 0) {
    steps.push({
      id: 'base',
      label: '기초기 유지',
      weeksLabel: weeksLabelOf(byPhase.base),
      headline: `경기 체중 ${BASE_WEIGHT_SURPLUS_LABEL} 여유 · 적자 없이 탄수 충분히`,
    })
  }
  if (byPhase.cut.length > 0) {
    steps.push({
      id: 'cut',
      label: '정밀 컷팅',
      weeksLabel: weeksLabelOf(byPhase.cut),
      headline: '포인트·LSD 탄수 100% 충전 · 이지·휴식만 −250~350kcal',
    })
  }
  if (byPhase.taper.length > 0) {
    steps.push({
      id: 'taper',
      label: '테이퍼 충전',
      weeksLabel: weeksLabelOf(byPhase.taper),
      headline: '컷 종료 · 탄수 100% 충전(글리코겐 로딩)',
    })
  }
  steps.push({
    id: 'recovery',
    label: '대회 후 복귀',
    weeksLabel: '2~4주',
    headline: `천천히 균형 회복 · 경기 체중 ${BASE_WEIGHT_SURPLUS_LABEL} 유지부터`,
  })
  return steps
}

/** /pace/planner 「영양·체성분 주기화 요약」 블록용 요약 */
export function buildEliteNutritionSummary(args: {
  weightTier?: PlannerWeightTier | null
  gender?: PlannerGender | string | null
  currentWeightKg: number
  targetWeightKg?: number | null
  weekPhases: Array<{ index: number; phase: PlannerPhaseId | string }>
  totalWeeks?: number
}): EliteNutritionSummary {
  const tier = resolveWeightTier(args.weightTier)
  const tierLabel = PLANNER_WEIGHT_TIERS[tier].label
  const gender = normalizeGender(args.gender)
  const band = weightTierBandFor(tier, gender)
  const currentWeightKg = safeWeight(args.currentWeightKg)
  const targetWeightKg =
    args.targetWeightKg != null && Number(args.targetWeightKg) > 0
      ? Number(args.targetWeightKg)
      : currentWeightKg
  const gapKg = Math.max(0, Math.round((currentWeightKg - targetWeightKg) * 10) / 10)
  const needsLoss = gapKg >= 0.5

  // 플래너 요약은 「적자·고볼륨 시 2.0~2.5 g/kg」 기준
  const protein = proteinTargetFor(currentWeightKg, 2.0, 2.5)

  const dayTypes: EliteNutritionDayType[] = ['quality', 'lsd', 'easy', 'rest']
  const dayStrategies = dayTypes.reduce(
    (acc, dt) => {
      acc[dt] = energyStrategyFor({ tier, phase: 'cut', dayType: dt, needsLoss }).oneLiner
      return acc
    },
    {} as Record<EliteNutritionDayType, string>,
  )

  return {
    tier,
    tierLabel,
    bodyFatRangeLabel: `체지방 참고 ${band.bodyFatLow}~${band.bodyFatHigh}%`,
    currentWeightKg,
    targetWeightKg,
    gapKg,
    needsLoss,
    protein,
    dayStrategies,
    timeline: buildNutritionTimeline({ weekPhases: args.weekPhases, totalWeeks: args.totalWeeks }),
  }
}
