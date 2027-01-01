/**
 * 크루원 관리자 전용 맞춤 훈련 스케줄 생성기 — 순수 계산 로직.
 *
 *  · 페이스·심박·예상 기록은 트레이닝 랩(VDOT) 모듈(lib/vdot.ts · lib/vdot-hr-zones.ts)을 그대로 재사용한다.
 *  · 주기화·요일 배치·코칭 문구는 엑셀 62개에서 뽑은 lib/training-planner-patterns.ts 를 따른다.
 *  · 서버·클라이언트 공용(부수효과 없음, DB 접근 없음).
 */

import {
  RACE_DISTANCES,
  buildVdotResultFromVdot,
  formatPace,
  formatRaceTime,
  raceSecondsForVdot,
  runnerLevel,
  validateRaceInput,
  vdotFromRace,
  type PaceZone,
  type RaceDistanceKey,
  type VdotResult,
} from '@/lib/vdot'
import {
  DEFAULT_HR_MAX,
  buildHrZones,
  buildLtRanges,
  clampHrMax,
  type HrZone,
  type LtRanges,
} from '@/lib/vdot-hr-zones'
import { formatMessage, getMessages } from '@/lib/i18n/messages'
import {
  BMI_BODYFAT_NOTE,
  DAYS_PER_WEEK_VOLUME_FACTOR,
  DURATION_PHASE_SPLIT,
  ELITE_SAFETY_NOTE,
  HEALTHY_BMI_FLOOR,
  ONESTEP_COACHING_RULES,
  PLANNER_DURATIONS,
  PLANNER_GOAL_DISTANCES,
  PLANNER_PHASES,
  PLANNER_SOURCE_SERIES,
  PLANNER_SOURCE_TOTALS,
  PLANNER_WEEKDAYS,
  PLANNER_WEIGHT_TIERS,
  peakWeeklyKmFor,
  resolveWeightTier,
  weightTierBandFor,
  type PlannerDurationKey,
  type PlannerGender,
  type PlannerGoalDistance,
  type PlannerMuscleCondition,
  type PlannerPhaseId,
  type PlannerStrengthLevel,
  type PlannerWeightTier,
  type PlannerWeekday,
} from '@/lib/training-planner-patterns'

export type { PlannerDurationKey, PlannerGoalDistance, PlannerPhaseId, PlannerWeightTier, PlannerWeekday } from '@/lib/training-planner-patterns'

/* ------------------------------------------------------------------ */
/*  입력 · 검증                                                         */
/* ------------------------------------------------------------------ */

export type PlannerInput = {
  athleteName?: string
  goalDistance: PlannerGoalDistance
  goalSeconds: number
  currentDistance?: PlannerGoalDistance | null
  currentSeconds?: number | null
  /** 현재 주간 마일리지(km, 선택) */
  weeklyKm?: number | null
  /** 주당 훈련 일수 3~6 */
  daysPerWeek: number
  /** 포인트 훈련 요일 2~3개 (기본 목·일) */
  pointDays: PlannerWeekday[]
  gender: PlannerGender
  heightCm: number
  weightKg: number
  /**
   * 체중 기준 수준(선택) — general(일반 건강) | competitive(기록형·서브3) | elite(엘리트·선수권).
   *  · 없으면 기존과 동일한 general 로 하위호환된다.
   */
  weightTier?: PlannerWeightTier | null
  strengthLevel: PlannerStrengthLevel
  muscleCondition: PlannerMuscleCondition
  age?: number | null
  bodyFatPct?: number | null
  maxHr?: number | null
  duration: PlannerDurationKey
  /** 시작일 YYYY-MM-DD */
  startDate: string
  /**
   * 069 — 기간 프리셋 대신 정확한 주수(4~26주)로 스케줄을 만들 때.
   *  회원이 대회 날짜를 직접 골라 「그 날이 마지막 날」이 되도록 다시 짤 때 사용한다(주기화 단계는 거리별로 자동 배분).
   */
  weeksOverride?: number | null
  /**
   * 엘리트 코칭 엔진 2단계 — 「⚡ 엘리트 탄력·발목 강성 모드」(아킬레스·발목 강성 & 짧은 접지 루틴).
   *  · 기본 OFF. 「러닝 + 근력·보강운동」 배정에서만 유효하다(러닝만이면 무시).
   *  · plan_json 루트 eliteStrengthMode 로 저장된다(새 SQL 없음).
   */
  eliteStrengthMode?: boolean
  /**
   * 4단계 훈련 강도·양 프로필 — conservative(보수적) | balanced(보통) | aggressive(공격적) | very_aggressive(매우 공격적).
   *  · 없음(null·undefined)이면 기존과 100% 동일한 balanced 로 하위호환된다.
   *  · plan_json 루트 intensityMode 로 저장된다(새 SQL 없음).
   */
  intensityMode?: PlannerIntensityMode | null
  /**
   * 러닝 경력(선택) — beginner(입문 · 6개월 미만) | intermediate(중급 · 6개월~2년) | experienced(경험자 · 2년 이상).
   *  · 없음(null·undefined)이면 기존 계산과 100% 동일하다(하위호환).
   *  · plan_json 루트 runningExperience 로 저장된다(새 SQL 없음).
   */
  runningExperience?: PlannerRunningExperience | null
  /**
   * 최근 부상 상태(선택) — none(없음) | minor(가벼운 통증 · 주의) | recovering(부상 회복 중).
   *  · recovering 이면 주간 볼륨·포인트 훈련을 보수적 상한(0.85×)으로 낮춰 계산한다.
   *  · plan_json 루트 injuryStatus · safetyWarnings 로 저장된다(새 SQL 없음).
   */
  injuryStatus?: PlannerInjuryStatus | null
}

/* ------------------------------------------------------------------ */
/*  4단계 훈련 강도·양 프로필 (intensityMode)                           */
/* ------------------------------------------------------------------ */

export type PlannerIntensityMode = 'conservative' | 'balanced' | 'aggressive' | 'very_aggressive'

export const PLANNER_INTENSITY_MODES: readonly PlannerIntensityMode[] = [
  'conservative',
  'balanced',
  'aggressive',
  'very_aggressive',
]

export const DEFAULT_PLANNER_INTENSITY_MODE: PlannerIntensityMode = 'balanced'

export type PlannerIntensityProfile = {
  id: PlannerIntensityMode
  /** 주간 총 볼륨(피크 주간 거리) 배율 — balanced 는 정확히 1 (기존 계산과 100% 동일) */
  weeklyVolumeFactor: number
  /** 포인트(품질) 세션 목표 거리 배율 — balanced 는 정확히 1 */
  pointSessionFactor: number
  /** 부상 주의 경고 대상 여부(very_aggressive 만 true) */
  injuryWarning: boolean
}

export const PLANNER_INTENSITY_PROFILES: Record<PlannerIntensityMode, PlannerIntensityProfile> = {
  conservative: { id: 'conservative', weeklyVolumeFactor: 0.85, pointSessionFactor: 0.85, injuryWarning: false },
  balanced: { id: 'balanced', weeklyVolumeFactor: 1, pointSessionFactor: 1, injuryWarning: false },
  aggressive: { id: 'aggressive', weeklyVolumeFactor: 1.12, pointSessionFactor: 1.1, injuryWarning: false },
  very_aggressive: { id: 'very_aggressive', weeklyVolumeFactor: 1.25, pointSessionFactor: 1.2, injuryWarning: true },
}

/** 기본(한국어) 강도 라벨 — 화면 문구는 lib/planner-intensity-i18n.ts (KO/EN) 를 쓴다. */
export const PLANNER_INTENSITY_MODE_LABELS: Record<PlannerIntensityMode, string> = {
  conservative: '보수적',
  balanced: '보통',
  aggressive: '공격적',
  very_aggressive: '매우 공격적',
}

export function isPlannerIntensityMode(value: unknown): value is PlannerIntensityMode {
  return typeof value === 'string' && (PLANNER_INTENSITY_MODES as readonly string[]).includes(value)
}

/** intensityMode 정규화 — 없거나 알 수 없는 값이면 기존과 같은 balanced 로 하위호환 */
export function normalizePlannerIntensityMode(value: unknown): PlannerIntensityMode {
  return isPlannerIntensityMode(value) ? value : DEFAULT_PLANNER_INTENSITY_MODE
}

export function intensityProfileFor(value: unknown): PlannerIntensityProfile {
  return PLANNER_INTENSITY_PROFILES[normalizePlannerIntensityMode(value)]
}

/* ------------------------------------------------------------------ */
/*  러닝 경력 · 부상 이력 · 안전 가드 (safety guard)                     */
/* ------------------------------------------------------------------ */

export type PlannerRunningExperience = 'beginner' | 'intermediate' | 'experienced'

export const PLANNER_RUNNING_EXPERIENCES: readonly PlannerRunningExperience[] = [
  'beginner',
  'intermediate',
  'experienced',
]

/** 기본(한국어) 러닝 경력 라벨 — 화면 문구는 lib/planner-safety-i18n.ts (KO/EN) 를 쓴다. */
export const PLANNER_RUNNING_EXPERIENCE_LABELS: Record<PlannerRunningExperience, string> = {
  beginner: '입문 · 6개월 미만',
  intermediate: '중급 · 6개월~2년',
  experienced: '경험자 · 2년 이상',
}

export function isPlannerRunningExperience(value: unknown): value is PlannerRunningExperience {
  return typeof value === 'string' && (PLANNER_RUNNING_EXPERIENCES as readonly string[]).includes(value)
}

/** 러닝 경력 정규화 — 없거나 알 수 없는 값이면 null(미지정, 기존 계산과 동일) */
export function normalizePlannerRunningExperience(value: unknown): PlannerRunningExperience | null {
  return isPlannerRunningExperience(value) ? value : null
}

export type PlannerInjuryStatus = 'none' | 'minor' | 'recovering'

export const PLANNER_INJURY_STATUSES: readonly PlannerInjuryStatus[] = ['none', 'minor', 'recovering']

/** 기본(한국어) 부상 상태 라벨 — 화면 문구는 lib/planner-safety-i18n.ts (KO/EN) 를 쓴다. */
export const PLANNER_INJURY_STATUS_LABELS: Record<PlannerInjuryStatus, string> = {
  none: '없음',
  minor: '가벼운 통증 · 주의',
  recovering: '부상 회복 중',
}

export function isPlannerInjuryStatus(value: unknown): value is PlannerInjuryStatus {
  return typeof value === 'string' && (PLANNER_INJURY_STATUSES as readonly string[]).includes(value)
}

/** 부상 상태 정규화 — 없거나 알 수 없는 값이면 null(미지정, 기존 계산과 동일) */
export function normalizePlannerInjuryStatus(value: unknown): PlannerInjuryStatus | null {
  return isPlannerInjuryStatus(value) ? value : null
}

/** 부상 회복 중(recovering)일 때 적용하는 보수적 볼륨·포인트 상한 배율 */
export const PLANNER_SAFETY_RECOVERING_CAP = 0.85

/** 4~9주 단기 플랜 안내 대상 최대 주수 */
export const SHORT_PLAN_MAX_WEEKS = 9

export type PlannerIntensityFactors = {
  weeklyVolumeFactor: number
  pointSessionFactor: number
  /** 부상 회복 중 보수적 상한으로 계산된 강도가 원래 선택보다 낮아졌는지 */
  recoveringCapped: boolean
}

/**
 * 실제 계산에 쓰는 강도·양 배율 — 부상 회복 중(recovering)이면 보수적 상한(0.85×)으로 낮춘다.
 *  · 부상 상태가 없거나 none 이면 기존 PLANNER_INTENSITY_PROFILES 값과 100% 동일하다.
 */
export function resolvePlannerIntensityFactors(
  input: Pick<PlannerInput, 'intensityMode' | 'injuryStatus'>,
): PlannerIntensityFactors {
  const profile = PLANNER_INTENSITY_PROFILES[normalizePlannerIntensityMode(input.intensityMode)]
  if (normalizePlannerInjuryStatus(input.injuryStatus) === 'recovering') {
    const weeklyVolumeFactor = Math.min(profile.weeklyVolumeFactor, PLANNER_SAFETY_RECOVERING_CAP)
    const pointSessionFactor = Math.min(profile.pointSessionFactor, PLANNER_SAFETY_RECOVERING_CAP)
    return {
      weeklyVolumeFactor,
      pointSessionFactor,
      recoveringCapped:
        weeklyVolumeFactor !== profile.weeklyVolumeFactor || pointSessionFactor !== profile.pointSessionFactor,
    }
  }
  return {
    weeklyVolumeFactor: profile.weeklyVolumeFactor,
    pointSessionFactor: profile.pointSessionFactor,
    recoveringCapped: false,
  }
}

export type PlannerSafetyWarningCode =
  | 'recovering_high_risk'
  | 'recovering_volume_cap'
  | 'minor_high_intensity'
  | 'beginner_overload'

export type PlannerSafetyWarningItem = {
  code: PlannerSafetyWarningCode
  level: 'danger' | 'warn'
  text: string
}

/**
 * 러닝 경력 · 부상 상태 · 강도 조합의 안전 경고 목록.
 *  · 부상·경력이 미지정이면 빈 배열 — 기존과 100% 동일하다.
 *  · recovering + aggressive/very_aggressive → 고위험 부상 경고(danger) + 볼륨 보정
 *  · recovering + conservative/balanced → 보수적 상한(0.85×) 안내(warn)
 *  · minor + aggressive/very_aggressive → 부상 주의 경고(warn)
 *  · beginner + very_aggressive → 입문자 과부하 주의 경고(warn)
 */
export function buildPlannerSafetyWarnings(
  input: Pick<PlannerInput, 'intensityMode' | 'runningExperience' | 'injuryStatus'>,
  locale?: string | null,
): PlannerSafetyWarningItem[] {
  const t = getMessages(locale).plannerSafety
  const mode = normalizePlannerIntensityMode(input.intensityMode)
  const experience = normalizePlannerRunningExperience(input.runningExperience)
  const injury = normalizePlannerInjuryStatus(input.injuryStatus)
  const highIntensity = mode === 'aggressive' || mode === 'very_aggressive'
  const list: PlannerSafetyWarningItem[] = []
  if (injury === 'recovering') {
    if (highIntensity) list.push({ code: 'recovering_high_risk', level: 'danger', text: t.recoveringHighRisk })
    else list.push({ code: 'recovering_volume_cap', level: 'warn', text: t.recoveringVolumeCap })
  } else if (injury === 'minor' && highIntensity) {
    list.push({ code: 'minor_high_intensity', level: 'warn', text: t.minorHighIntensity })
  }
  if (experience === 'beginner' && mode === 'very_aggressive') {
    list.push({ code: 'beginner_overload', level: 'warn', text: t.beginnerOverload })
  }
  return list
}

/** 4~9주 단기 플랜 안내 대상인지 (1개월 4주 · 2개월 9주 · 대회일 기준 4~9주) */
export function isShortPlanWeeks(weeks: unknown): boolean {
  const w = Number(weeks)
  return Number.isFinite(w) && w >= MIN_PLAN_WEEKS && w <= SHORT_PLAN_MAX_WEEKS
}

/** 단기 플랜 안내 톤 — none(대상 아님) | info(기본) | warn(입문자 + 단기 플랜) */
export function shortPlanNoticeTone(
  weeks: unknown,
  runningExperience?: PlannerRunningExperience | null,
): 'none' | 'info' | 'warn' {
  if (!isShortPlanWeeks(weeks)) return 'none'
  return normalizePlannerRunningExperience(runningExperience) === 'beginner' ? 'warn' : 'info'
}

export type PlannerValidation = { ok: true; errors: [] } | { ok: false; errors: string[] }

/* ------------------------------------------------------------------ */
/*  스페셜리스트 프로그램 등급 (programTier) — 4종목 × 3레벨            */
/* ------------------------------------------------------------------ */

/**
 * 목표 기록(VDOT)으로 자동 판정하는 스페셜리스트 훈련 등급.
 *  · general(입문) — 목표 VDOT < 44 (예: 풀 3:30+, 하프 1:42+, 10K 47:00+, 5K 22:30+)
 *  · competitive(기록형) — 44 <= 목표 VDOT < 53 (예: 풀 3:00~3:30, 하프 1:25~1:42, 10K 39:00~47:00, 5K 19:00~22:30)
 *  · elite(스페셜) — 목표 VDOT >= 53 (예: 풀 Sub-3:00, 하프 Sub-1:25, 10K Sub-39, 5K Sub-19)
 */
export type PlannerProgramTier = 'general' | 'competitive' | 'elite'

export const PLANNER_PROGRAM_TIERS: readonly PlannerProgramTier[] = ['general', 'competitive', 'elite']

export const DEFAULT_PLANNER_PROGRAM_TIER: PlannerProgramTier = 'general'

/** 종목별 3레벨 자동 판정 경계(목표 VDOT) — 현재 4종목 모두 같은 경계값을 쓴다. */
export const PLANNER_PROGRAM_TIER_THRESHOLDS: Record<PlannerGoalDistance, { competitive: number; elite: number }> = {
  '5k': { competitive: 44, elite: 53 },
  '10k': { competitive: 44, elite: 53 },
  half: { competitive: 44, elite: 53 },
  full: { competitive: 44, elite: 53 },
}

/** 기본(한국어) 등급 배지 라벨 — 화면은 plannerProgramTierLabel(tier, locale) 로 한국어/영어를 고른다. */
export const PLANNER_PROGRAM_TIER_LABELS: Record<PlannerProgramTier, string> = {
  general: '입문',
  competitive: '기록형',
  elite: '스페셜',
}

const PLANNER_PROGRAM_TIER_LABELS_EN: Record<PlannerProgramTier, string> = {
  general: 'Beginner',
  competitive: 'Performance',
  elite: 'Specialist',
}

export function isPlannerProgramTier(value: unknown): value is PlannerProgramTier {
  return typeof value === 'string' && (PLANNER_PROGRAM_TIERS as readonly string[]).includes(value)
}

/** programTier 정규화 — 없거나 알 수 없는 값(기존 플랜)이면 null(하위호환: 무시) */
export function normalizePlannerProgramTier(value: unknown): PlannerProgramTier | null {
  return isPlannerProgramTier(value) ? value : null
}

/**
 * 목표 거리·목표 VDOT 로 스페셜리스트 훈련 등급을 자동 판정하는 순수 함수.
 *  · general: VDOT < 44 · competitive: 44 <= VDOT < 53 · elite: VDOT >= 53
 *  · 숫자가 아니면 안전하게 general 로 떨어진다.
 */
export function resolveRunnerProgramTier(goalDistance: PlannerGoalDistance, goalVdot: number): PlannerProgramTier {
  const threshold = PLANNER_PROGRAM_TIER_THRESHOLDS[goalDistance] ?? PLANNER_PROGRAM_TIER_THRESHOLDS.full
  const vdot = Number(goalVdot)
  if (!Number.isFinite(vdot)) return DEFAULT_PLANNER_PROGRAM_TIER
  if (vdot >= threshold.elite) return 'elite'
  if (vdot >= threshold.competitive) return 'competitive'
  return 'general'
}

/** 화면용 등급 라벨(한국어·영어) — 모르는 값이면 null */
export function plannerProgramTierLabel(tier: unknown, locale?: string | null): string | null {
  if (!isPlannerProgramTier(tier)) return null
  const isEn = typeof locale === 'string' && locale.toLowerCase().startsWith('en')
  return isEn ? PLANNER_PROGRAM_TIER_LABELS_EN[tier] : PLANNER_PROGRAM_TIER_LABELS[tier]
}

/* ------------------------------------------------------------------ */
/*  훈련 용어 쉬운 설명 (glossary) — 처음 보는 러너도 바로 이해하게       */
/* ------------------------------------------------------------------ */

export type PlannerGlossaryKey =
  | 'canova'
  | 'negativeSplit'
  | 'fartlek'
  | 'cruise'
  | 'vo2'
  | 'cutdown'
  | 'rPace'
  | 'hillBrick'
  | 'stride'
  | 'lsd'
  | 'mPace'
  | 'tPace'
  | 'progressiveTempo'
  | 'consecutiveFatigue'
  | 'easy'
  | 'buildUp'
  | 'racePace5k'
  | 'racePaceHM'
  | 'monoFartlek'
  | 'hill'

export const PLANNER_GLOSSARY: Record<PlannerGlossaryKey, string> = {
  canova:
    '카노바식 얼터네이션(M↔T 변속): 마라톤 페이스(M)와 역치 페이스(T)를 쉬지 않고 번갈아 뛰는 훈련. 속도가 높아졌을 때 생긴 피로 물질(젖산)을 M 페이스로 뛰면서 처리하는 능력을 길러 후반 30km 이후 버티는 힘에 효과적입니다.',
  negativeSplit:
    '네거티브 스플릿: 전반 절반보다 후반 절반을 조금 더 빠르게 뛰는 전략. 초반 과속을 막고 체력을 아끼며 대회 후반 추월·기록 단축 감각을 익힙니다.',
  fartlek:
    "파르트렉(Fartlek): 스웨덴어로 '스피드 놀이'. 트랙 대신 공원·도로에서 정해진 시간 동안 빠른 달리기와 가벼운 조깅을 번갈아 하며 속도와 심폐 적응력을 키우는 자유 변속주입니다.",
  cruise:
    "크루즈 인터벌(T): 역치(T) 페이스(약 1시간 유지 가능한 '기분 좋게 힘든' 속도)로 1.6~3km를 반복하고 사이에 1~2분만 짧게 쉬어, 젖산이 쌓이는 지점을 끌어올리는 훈련입니다.",
  vo2:
    'VO₂max(I) 인터벌: 최대산소섭취량(몸이 1분간 쓸 수 있는 최대 산소량)을 자극하는 강한 페이스(보통 3~5분 고강도 반복 + 조깅 회복)로 심폐 엔진 크기를 키우는 훈련입니다.',
  cutdown:
    '컷다운(Cutdown): 세트나 구간이 거듭될수록 거리를 줄이거나 속도를 점점 끌어올리는 방식. 후반에 지친 상태에서도 빠른 다리 회전과 집중력을 유지하는 법을 익힙니다.',
  rPace:
    'R(반복·스피드) 페이스: 짧은 거리(200~400m)를 전력에 가깝게 깔끔한 자세로 뛰고 충분히 쉬는 훈련. 달리기 자세(효율)·발목 탄력·스피드 여유를 만듭니다.',
  hillBrick:
    '언덕 + 템포 브릭: 두 가지 자극을 쉬지 않고 이어 붙인 훈련. 짧은 언덕으로 다리 근력·파워를 깨운 뒤 바로 템포로 연결해 실제 대회 후반 다리가 무거운 감각을 미리 적응시킵니다.',
  stride:
    '스트라이드(질주): 조깅 끝에 80~100m를 부드럽게 가속해 80~90% 속도로 폼을 확인하는 가벼운 자극(전력질주 아님).',
  lsd:
    'LSD(Long Slow Distance): 대화가 가능한 편안한 E 페이스로 오래 달리는 장거리 훈련. 심폐 지구력·지방 연소·모세혈관과 미토콘드리아를 키우는 마라톤의 기둥입니다.',
  mPace:
    "M 페이스(Marathon pace): 마라톤 목표 기록을 그대로 나눈 대회 페이스. '여유 있지만 집중이 필요한' 속도로, 지구력과 페이스 감각을 함께 기릅니다.",
  tPace:
    "역치(T) 페이스: 약 1시간 유지할 수 있는 '기분 좋게 힘든' 속도. 젖산이 쌓이기 시작하는 경계(역치)를 끌어올려 지구력을 키웁니다.",
  progressiveTempo:
    '프로그레시브 템포: 한 번에 빠르게 가는 대신 구간마다 페이스를 조금씩 끌어올리는 지속주. 후반 피로 속에서도 속도를 유지하는 감각과 페이스 조절력을 기릅니다.',
  consecutiveFatigue:
    '연속 피로 시뮬레이션: 첫날 템포·역치 같은 품질 훈련으로 다리를 피로하게 만든 뒤 다음 날 장거리(LSD)를 이어 뛰는 훈련. 대회 후반처럼 지친 상태에서 페이스를 지키는 힘을 기릅니다.',
  easy: 'E(Easy) 페이스: 숨이 차지 않고 대화가 가능한 편안한 조깅 속도. 회복과 유산소 베이스를 담당합니다.',
  buildUp:
    '빌드업 조깅: 천천히 출발해 구간마다 페이스를 조금씩 올리며 마무리하는 조깅. 후반 가속 감각을 안전하게 익힙니다.',
  racePace5k:
    '5K 레이스 페이스: 5km 목표 기록을 그대로 나눈 속도. VO₂max 부근의 강한 지속력을 기르는 데 쓰입니다.',
  racePaceHM:
    'HM(하프마라톤) 페이스: 하프 목표 기록을 그대로 나눈 대회 페이스. 마라톤 페이스보다 빠르고 역치보다 약간 느린 속도입니다.',
  monoFartlek:
    '모노 파르트렉: 한 가지 패턴(예: 3분 빠르게 · 1분 천천히)을 일정하게 반복하는 파르트렉. 페이스 변화에 대한 심폐 적응을 단순하게 반복해 기릅니다.',
  hill: '업힐 인터벌: 오르막에서 짧게 강하게 달려 다리 근력·파워·러닝 이코노미를 높이는 훈련. 페이스보다 노력도(85~90%) 기준으로, 내리막은 가볍게 내려옵니다.',
}

function glossaryLines(keys: PlannerGlossaryKey[] | null | undefined): string[] {
  if (!keys || keys.length === 0) return []
  const seen = new Set<PlannerGlossaryKey>()
  const lines: string[] = []
  for (const key of keys) {
    if (seen.has(key)) continue
    seen.add(key)
    const text = PLANNER_GLOSSARY[key]
    if (text) lines.push(`📖 용어 설명 — ${text}`)
  }
  return lines
}

/* ------------------------------------------------------------------ */
/*  거리별 강도 · 주기화 프로필 (풀 / 하프 / 10km)                        */
/* ------------------------------------------------------------------ */

export const MIN_PLAN_WEEKS = 4
export const MAX_PLAN_WEEKS = 26

/**
 * 종목(거리)에 따라 달라지는 훈련 강도 — 실제 마라톤 훈련 이론(다니엘스 주기화)을 따름.
 *  · 풀코스: 지구력·장거리 LSD·M 페이스 비중↑, 주간 거리 최대, 테이퍼 2~3주
 *  · 하프: 템포·크루즈 인터벌(T) 비중↑, LSD 상한 20km, 테이퍼 2주
 *  · 10km: 스피드·역치(I/T/R) 비중↑, 주간 거리 짧고 LSD 상한 16km, 테이퍼 1주
 */
export type DistanceIntensityProfile = {
  id: PlannerGoalDistance
  /** 선택 UI 라벨 */
  selectionLabel: string
  /** 강조 훈련 한 줄 */
  emphasis: string
  /** 강도 조절 요약(거리·LSD·포인트 훈련·테이퍼) */
  detail: string
  /** 포인트(품질) 훈련 비중 배율 — 기준은 풀코스 1.0 */
  qualityShareMultiplier: number
  /** 기간 배분용 기본 가중치(기초·언덕·지구력·VO₂·특화) */
  phaseWeights: Record<'base' | 'hills' | 'endurance' | 'vo2' | 'specific', number>
}

export const DISTANCE_INTENSITY_PROFILES: Record<PlannerGoalDistance, DistanceIntensityProfile> = {
  full: {
    id: 'full',
    selectionLabel: '풀코스 42.2km',
    emphasis: '지구력 · 장거리 LSD · M 페이스 중심',
    detail: '주간 목표 거리 가장 큼 · LSD 최대 32km · M/T 페이스 비중↑ · 테이퍼 2~3주',
    qualityShareMultiplier: 1,
    phaseWeights: { base: 6, hills: 4, endurance: 5, vo2: 5, specific: 4 },
  },
  half: {
    id: 'half',
    selectionLabel: '하프 21.1km',
    emphasis: '템포 · 크루즈 인터벌(T) 중심',
    detail: '주간 목표 거리 중간 · LSD 최대 20km · 템포·크루즈 인터벌 비중↑ · 테이퍼 2주',
    qualityShareMultiplier: 1.12,
    phaseWeights: { base: 5, hills: 4, endurance: 5, vo2: 5, specific: 5 },
  },
  '10k': {
    id: '10k',
    selectionLabel: '10km',
    emphasis: '스피드 · 역치(I/T/R) 중심',
    detail: '주간 목표 거리 짧음 · LSD 최대 16km · I/R 스피드·역치 비중↑ · 테이퍼 1주',
    qualityShareMultiplier: 1.25,
    phaseWeights: { base: 4, hills: 4, endurance: 4, vo2: 6, specific: 4 },
  },
  '5k': {
    id: '5k',
    selectionLabel: '5km',
    emphasis: '스피드(I/R) · 짧고 빠르게',
    detail: '주간 목표 거리 가장 짧음 · LSD 최대 14km · I/R 스피드 비중↑ · 테이퍼 1주',
    qualityShareMultiplier: 1.3,
    phaseWeights: { base: 4, hills: 4, endurance: 3, vo2: 6, specific: 4 },
  },
}

/**
 * 거리별 테이퍼링 주수 — 풀 2~3주 / 하프 2주 / 10km·5km 1주.
 *  · 풀코스는 22주 이상 장기 플랜이면 3주, 그 외 2주(최소 8주 미만은 1주)
 */
export function taperWeeksFor(goalDistance: PlannerGoalDistance, totalWeeks: number): number {
  const weeks = Math.max(1, Math.round(Number(totalWeeks) || 1))
  if (goalDistance === 'full') return weeks >= 22 ? 3 : weeks >= 8 ? 2 : 1
  if (goalDistance === 'half') return weeks >= 8 ? 2 : 1
  return 1
}

/** 가중치 비례로 정수 주수를 배분(최대잉여법) — 합은 항상 target */
function allocateWeeksByWeight(weights: number[], target: number): number[] {
  const sum = weights.reduce((a, b) => a + b, 0) || 1
  const raw = weights.map((w) => (w / sum) * target)
  const base = raw.map((v) => Math.floor(v))
  let remain = target - base.reduce((a, b) => a + b, 0)
  const order = raw
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i)
  let k = 0
  while (remain > 0 && order.length > 0) {
    base[order[k % order.length].i] += 1
    remain -= 1
    k += 1
  }
  return base
}

/** 커스텀 주수(4~26주) → 거리별 강도에 맞는 주기화 슬라이스 */
export function buildWeekSlicesForWeeks(totalWeeksInput: number, goalDistance: PlannerGoalDistance): WeekSlice[] {
  const total = Math.min(MAX_PLAN_WEEKS, Math.max(MIN_PLAN_WEEKS, Math.round(Number(totalWeeksInput) || MIN_PLAN_WEEKS)))
  const taper = Math.min(total - 1, Math.max(1, taperWeeksFor(goalDistance, total)))
  const buildWeeks = total - taper
  const profile = DISTANCE_INTENSITY_PROFILES[goalDistance] ?? DISTANCE_INTENSITY_PROFILES.full
  const order: Array<'base' | 'hills' | 'endurance' | 'vo2' | 'specific'> = ['base', 'hills', 'endurance', 'vo2', 'specific']
  const weights = order.map((p) => profile.phaseWeights[p])
  const alloc = allocateWeeksByWeight(weights, buildWeeks)
  const blocks: Array<{ phase: PlannerPhaseId; weeks: number }> = []
  order.forEach((phase, i) => {
    if (alloc[i] > 0) blocks.push({ phase, weeks: alloc[i] })
  })
  blocks.push({ phase: 'taper', weeks: taper })
  return slicesFromBlocks(blocks)
}

export function normalizePointDays(days: PlannerWeekday[] | null | undefined): PlannerWeekday[] {
  const picked = PLANNER_WEEKDAYS.filter((d) => (days ?? []).includes(d))
  if (picked.length >= 2) return picked.slice(0, 3)
  if (picked.length === 1) {
    const extra = picked[0] === '일' ? '토' : '일'
    return PLANNER_WEEKDAYS.filter((d) => picked.includes(d) || d === extra)
  }
  return ['목', '일']
}

export function validatePlannerInput(input: PlannerInput, locale?: string | null): PlannerValidation {
  const t = getMessages(locale).plannerValidate
  const errors: string[] = []
  if (!PLANNER_GOAL_DISTANCES[input.goalDistance]) errors.push(t.errGoalDistance)
  const goalCheck = validateRaceInput(input.goalDistance as RaceDistanceKey, Number(input.goalSeconds))
  if (!goalCheck.ok) errors.push(formatMessage(t.goalTimePrefix, { msg: goalCheck.message }))

  if (input.currentSeconds != null && Number(input.currentSeconds) > 0) {
    if (!input.currentDistance) errors.push(t.errCurrentDistance)
    else {
      const currentCheck = validateRaceInput(
        input.currentDistance as RaceDistanceKey,
        Number(input.currentSeconds),
      )
      if (!currentCheck.ok) errors.push(formatMessage(t.currentTimePrefix, { msg: currentCheck.message }))
    }
  }

  if (!Number.isFinite(input.heightCm) || input.heightCm < 120 || input.heightCm > 220) {
    errors.push(t.errHeight)
  }
  if (!Number.isFinite(input.weightKg) || input.weightKg < 30 || input.weightKg > 200) {
    errors.push(t.errWeight)
  }
  if (
    input.weightTier != null &&
    !['general', 'competitive', 'elite'].includes(String(input.weightTier))
  ) {
    errors.push(t.errWeightTier)
  }
  if (![1, 2, 3, 4, 5].includes(Number(input.strengthLevel))) {
    errors.push(t.errStrengthLevel)
  }
  if (!['good', 'fatigued', 'sore', 'recovering'].includes(input.muscleCondition)) {
    errors.push(t.errMuscleCondition)
  }
  if (input.intensityMode != null && !isPlannerIntensityMode(input.intensityMode)) {
    errors.push(t.errIntensityMode)
  }
  if (input.runningExperience != null && !isPlannerRunningExperience(input.runningExperience)) {
    errors.push(t.errRunningExperience)
  }
  if (input.injuryStatus != null && !isPlannerInjuryStatus(input.injuryStatus)) {
    errors.push(t.errInjuryStatus)
  }
  if (!Number.isInteger(input.daysPerWeek) || input.daysPerWeek < 3 || input.daysPerWeek > 6) {
    errors.push(t.errDaysPerWeek)
  }
  if (!PLANNER_DURATIONS[input.duration]) errors.push(t.errDuration)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate ?? '')) errors.push(t.errStartDate)
  if (input.weeksOverride != null) {
    const w = Number(input.weeksOverride)
    if (!Number.isInteger(w) || w < MIN_PLAN_WEEKS || w > MAX_PLAN_WEEKS) {
      errors.push(formatMessage(t.errWeeksRange, { min: MIN_PLAN_WEEKS, max: MAX_PLAN_WEEKS }))
    }
  }
  if (input.age != null && input.age !== undefined && Number(input.age) > 0) {
    if (input.age < 10 || input.age > 90) errors.push(t.errAge)
  }
  if (input.bodyFatPct != null && Number(input.bodyFatPct) > 0) {
    if (input.bodyFatPct < 3 || input.bodyFatPct > 60) errors.push(t.errBodyFat)
  }
  if (input.maxHr != null && Number(input.maxHr) > 0) {
    if (input.maxHr < 140 || input.maxHr > 210) errors.push(t.errMaxHr)
  }
  if (input.weeklyKm != null && Number(input.weeklyKm) > 0) {
    if (input.weeklyKm < 5 || input.weeklyKm > 250) errors.push(t.errWeeklyKm)
  }
  return errors.length === 0 ? { ok: true, errors: [] } : { ok: false, errors }
}

/* ------------------------------------------------------------------ */
/*  날짜 도우미                                                         */
/* ------------------------------------------------------------------ */

function parseDateKeyUtc(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1))
}

function toDateKey(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function addDaysKey(key: string, days: number): string {
  const d = parseDateKeyUtc(key)
  d.setUTCDate(d.getUTCDate() + days)
  return toDateKey(d)
}

/** 월=0 … 일=6 */
export function weekdayIndexFromKey(key: string): number {
  return (parseDateKeyUtc(key).getUTCDay() + 6) % 7
}

export function weekdayFromKey(key: string): PlannerWeekday {
  return PLANNER_WEEKDAYS[weekdayIndexFromKey(key)]
}

/** 기준일(기본 오늘) 이후 가장 가까운 월요일(오늘이 월요일이면 오늘) */
export function nextMondayFrom(todayKey: string): string {
  const idx = weekdayIndexFromKey(todayKey)
  return addDaysKey(todayKey, idx === 0 ? 0 : 7 - idx)
}

/* ------------------------------------------------------------------ */
/*  체중 · 감량 분석                                                     */
/* ------------------------------------------------------------------ */

export type WeightStatus = 'loss' | 'maintain' | 'underweight' | 'hold'

export type WeightAnalysis = {
  heightCm: number
  currentKg: number
  bmi: number
  bmiLabel: string
  /** 체중 기준 수준 — general | competitive | elite (저장 플랜 하위호환: 없으면 general) */
  tier: PlannerWeightTier
  tierLabel: string
  band: {
    lowBmi: number
    highBmi: number
    lowKg: number
    highKg: number
    /** 참고 체지방률(%) 범위 */
    bodyFatLow: number
    bodyFatHigh: number
    /** 감량을 유도하지 않는 안전 BMI 하한 (일반·기록형 18.5 / 엘리트 17.5) */
    floor: number
  }
  status: WeightStatus
  statusLabel: string
  targetKg: number
  recommendedLossKg: number
  weeklyRateKg: number
  maxSafeWeeklyRateKg: number
  safeRateNote: string
  weeklyPaceGainSec: [number, number] | null
  timeGainSec: [number, number] | null
  paceGainNote: string
  /** BMI와 체지방률을 함께 보라는 한 줄 안내 */
  bmiBodyFatNote: string
  /** 선택 입력한 체지방률(%)과 수준별 참고 범위 비교 (미입력 시 null) */
  bodyFatPct: number | null
  bodyFatNote: string | null
  /** 엘리트·선수권 목표/권장 BMI가 18.5 미만일 때만 나오는 1줄 안전 안내 */
  tierSafetyNote: string | null
  rationale: string[]
  warnings: string[]
  weeklyWeights: number[]
  monthlyMilestones: Array<{ month: number; endWeek: number; weightKg: number }>
}

function round1(v: number): number {
  return Math.round(v * 10) / 10
}
function roundTo(v: number, step: number): number {
  return Math.round(v / step) * step
}
function clampNum(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clampNum(t, 0, 1)
}

function bmiLabelOf(bmi: number, floor = HEALTHY_BMI_FLOOR): string {
  if (bmi < floor) return '저체중'
  if (bmi < 23) return '정상'
  if (bmi < 25) return '정상 상한'
  if (bmi < 30) return '과체중'
  return '고도 비만'
}

/**
 * 목표 기록으로 체중 기준 수준을 제안한다(자동 적용하지 않고 선택 칩 옆에 제안만 표시).
 *  · 목표 VDOT 60 이상(월드클래스급 · 풀 Sub 2:35 내외) → elite
 *  · 목표 VDOT 50 이상(풀 Sub 3:00 · 하프 Sub 1:30 내외) → competitive
 *  · 그 외 → general
 */
export function suggestWeightTierForGoal(goalDistance: PlannerGoalDistance, goalSeconds: number): PlannerWeightTier {
  if (!Number.isFinite(goalSeconds) || goalSeconds <= 0) return 'general'
  const dist = RACE_DISTANCES[goalDistance as RaceDistanceKey]
  if (!dist) return 'general'
  const vdot = vdotFromRace(dist.meters, goalSeconds)
  if (!Number.isFinite(vdot) || vdot <= 0) return 'general'
  if (vdot >= 60) return 'elite'
  if (vdot >= 50) return 'competitive'
  return 'general'
}

export function analyzeRunnerBody(input: PlannerInput, totalWeeks: number): WeightAnalysis {
  const heightCm = input.heightCm
  const heightM = heightCm / 100
  const currentKg = input.weightKg
  const bmi = currentKg / (heightM * heightM)
  const tier = resolveWeightTier(input.weightTier)
  const tierDef = PLANNER_WEIGHT_TIERS[tier]
  const tierLabel = tierDef.label
  const bandDef = weightTierBandFor(tier, input.gender)
  const floor = bandDef.floor
  const lowKg = round1(heightM * heightM * bandDef.low)
  const highKg = round1(heightM * heightM * bandDef.high)
  // 엘리트(17.5)만 건강 하한 아래를 허용 — 일반·기록형은 18.5 유지
  const minSafeFloor = floor

  const rationale: string[] = []
  const warnings: string[] = []

  // 안전 감량 속도 상한: 체중의 0.7%/주, 최대 0.5kg/주
  const baseMaxRate = Math.min(0.5, currentKg * 0.007)
  let rateFactor = 1
  let rateReasons: string[] = []
  if (input.strengthLevel <= 2) {
    rateFactor *= 0.7
    rateReasons.push('근력 상태 낮음(감량 속도 30% 하향)')
  }
  if (input.muscleCondition === 'sore') {
    rateFactor *= 0.6
    rateReasons.push('근육통·통증 주의(40% 하향)')
  }
  if (input.muscleCondition === 'recovering') {
    rateFactor *= 0.5
    rateReasons.push('부상 복귀(50% 하향)')
  }
  if (input.muscleCondition === 'fatigued') {
    rateFactor *= 0.85
    rateReasons.push('피로 누적(15% 하향)')
  }
  if (input.duration === '1m') rateFactor *= 0.6
  else if (input.duration === '2m') rateFactor *= 0.75
  else if (input.duration === '3m') rateFactor *= 0.85
  const weeklyRateKg = Math.floor(baseMaxRate * rateFactor * 100) / 100

  let status: WeightStatus = 'maintain'
  let statusLabel = '감량 불필요 — 유지 · 근질 개선 권장'
  let recommendedLossKg = 0
  const targetKgRaw = currentKg
  let targetKg = currentKg

  if (bmi < minSafeFloor) {
    status = 'underweight'
    statusLabel = '저체중 — 감량 금지 · 체중 유지·근력 보강 권장'
    warnings.push(
      `BMI ${bmi.toFixed(1)}로 저체중(${minSafeFloor} 미만)입니다. 감량을 유도하지 않으며, 에너지 부족은 부상·피로 누적의 원인이 됩니다.`,
    )
    rationale.push('저체중 구간에서는 감량 대신 체중 유지와 근력·근질 개선에 집중합니다.')
  } else if (currentKg <= highKg + 0.5) {
    status = 'maintain'
    statusLabel = '감량 불필요 — 유지 · 근질 개선 권장'
    rationale.push(
      `현재 체중 ${currentKg}kg은 ${input.gender === 'male' ? '남성' : '여성'}『${tierLabel}』적정 범위(${lowKg}~${highKg}kg, BMI ${bandDef.low}~${bandDef.high}) 이내입니다.`,
    )
  } else {
    const candidateLoss = currentKg - highKg
    const capLoss = weeklyRateKg * totalWeeks
    const rawLoss = Math.min(candidateLoss, capLoss)
    recommendedLossKg = Math.floor(rawLoss * 2) / 2 // 0.5kg 단위 내림
    if (input.muscleCondition === 'recovering') {
      status = 'hold'
      statusLabel = '감량 보류 — 부상 복귀 안정 후 감량 시작 권장'
      recommendedLossKg = 0
      warnings.push(
        '부상 복귀 상태에서는 감량을 보류합니다. 통증이 사라지고 기초 단계를 무리 없이 소화한 뒤 감량을 시작하세요.',
      )
      rationale.push('부상 복귀기에는 에너지 부족이 회복을 늦춥니다. 체중을 유지하며 회복·근력에 집중합니다.')
    } else if (recommendedLossKg < 0.5) {
      status = 'maintain'
      statusLabel = '감량 여지 작음 — 유지 · 근질 개선 권장'
      recommendedLossKg = 0
      rationale.push('선택한 기간의 안전 감량 한도가 0.5kg 미만이라 감량을 권장하지 않습니다.')
    } else {
      status = 'loss'
      statusLabel = `감량 권장 — ${recommendedLossKg}kg (월 약 ${round1(recommendedLossKg / Math.max(1, totalWeeks / 4.345))}kg)`
      targetKg = round1(currentKg - recommendedLossKg)
      rationale.push(
        `현재 BMI ${bmi.toFixed(1)}로『${tierLabel}』적정 상한(BMI ${bandDef.high} · ${highKg}kg)을 넘습니다. 적정 범위까지 ${candidateLoss.toFixed(1)}kg 여지가 있습니다.`,
      )
      rationale.push(
        `안전 상한(체중의 0.7%/주, 최대 0.5kg/주) × ${totalWeeks}주 = 최대 ${round1(capLoss)}kg, 상태 보정 후 주당 ${weeklyRateKg}kg → 권장 감량 ${recommendedLossKg}kg.`,
      )
      if (rateReasons.length > 0) rationale.push(`속도 보정: ${rateReasons.join(' · ')}`)
    }
  }
  if (status !== 'loss' && status !== 'hold') targetKg = targetKgRaw

  // 체지방률(선택 입력) — 수준별 참고 범위와 비교
  const bodyFatPct =
    input.bodyFatPct != null && Number(input.bodyFatPct) > 0 ? Number(input.bodyFatPct) : null
  let bodyFatNote: string | null = null
  if (bodyFatPct != null) {
    const where =
      bodyFatPct < bandDef.bodyFatLow
        ? '참고 범위보다 낮음'
        : bodyFatPct > bandDef.bodyFatHigh
          ? '참고 범위보다 높음'
          : '참고 범위 이내'
    bodyFatNote = `입력 체지방률 ${bodyFatPct}% — ${tierLabel} 참고 범위(${bandDef.bodyFatLow}~${bandDef.bodyFatHigh}%) ${where}.`
  }

  // 엘리트·선수권에서 목표/권장 BMI가 18.5 미만일 때만 표시하는 1줄 안전 안내
  const targetBmi = targetKg / (heightM * heightM)
  const tierSafetyNote =
    tier === 'elite' && (bandDef.low < HEALTHY_BMI_FLOOR || targetBmi < HEALTHY_BMI_FLOOR)
      ? ELITE_SAFETY_NOTE
      : null

  if (bmi >= 25) {
    warnings.push(
      `BMI ${bmi.toFixed(1)} — 체중 부담이 큰 구간입니다. 초기에는 거리 늘리기보다 회복·식단·근력 보강을 함께 가져가세요.`,
    )
  }
  if (input.strengthLevel <= 2) {
    warnings.push('근력 상태가 낮습니다 — 근력 보강을 주 2회로 늘리고, 감량 속도와 인터벌 양을 보수적으로 낮췄습니다.')
  }
  if (input.muscleCondition === 'sore') {
    warnings.push('근육통·통증 주의 — 통증이 있는 부위에 부하가 실리는 인터벌·업힐은 1주 늦추거나 휴식·수영·바이크로 대체하세요.')
  }
  if (input.muscleCondition === 'recovering') {
    warnings.push('부상 복귀 — 초기 2주는 볼륨을 낮추고, 통증 없는 범위에서만 조깅·스트라이드로 시작하세요.')
  }

  const weeklyPaceGainSec: [number, number] | null =
    recommendedLossKg > 0 ? [recommendedLossKg * 1, recommendedLossKg * 2] : null
  const goalKm = PLANNER_GOAL_DISTANCES[input.goalDistance].km
  const timeGainSec: [number, number] | null = weeklyPaceGainSec
    ? [
        Math.round(weeklyPaceGainSec[0] * goalKm),
        Math.round(weeklyPaceGainSec[1] * goalKm),
      ]
    : null

  const paceGainNote =
    recommendedLossKg > 0
      ? `감량 ${recommendedLossKg}kg 시 참고치: km당 약 ${weeklyPaceGainSec?.[0]}~${weeklyPaceGainSec?.[1]}초/km, ${PLANNER_GOAL_DISTANCES[input.goalDistance].label} 환산 약 ${formatRaceTime(timeGainSec?.[0] ?? 0)}~${formatRaceTime(timeGainSec?.[1] ?? 0)} 이득 추정 (개인차 있음 — 과학적 추정치, 보장 아님)`
      : '감량에 따른 페이스 이득 추정 없음 — 현재 체중에서 근질·페이스·지구력으로 기록을 끌어올립니다.'

  const weeklyWeights: number[] = []
  for (let w = 1; w <= totalWeeks; w += 1) {
    if (recommendedLossKg > 0) {
      weeklyWeights.push(round1(currentKg - recommendedLossKg * (w / totalWeeks)))
    } else {
      weeklyWeights.push(round1(currentKg))
    }
  }

  const monthBlocks = splitWeeksIntoMonths(totalWeeks)
  const monthlyMilestones = monthBlocks.map((count, i) => {
    const endWeek = monthBlocks.slice(0, i + 1).reduce((a, b) => a + b, 0)
    return { month: i + 1, endWeek, weightKg: weeklyWeights[endWeek - 1] ?? currentKg }
  })

  return {
    heightCm,
    currentKg,
    bmi: round1(bmi),
    bmiLabel: bmiLabelOf(bmi, minSafeFloor),
    tier,
    tierLabel,
    band: {
      lowBmi: bandDef.low,
      highBmi: bandDef.high,
      lowKg,
      highKg,
      bodyFatLow: bandDef.bodyFatLow,
      bodyFatHigh: bandDef.bodyFatHigh,
      floor,
    },
    status,
    statusLabel,
    targetKg,
    recommendedLossKg,
    weeklyRateKg,
    maxSafeWeeklyRateKg: round1(baseMaxRate),
    safeRateNote: `안전 상한: 체중의 0.7%/주 · 최대 0.5kg/주 → ${round1(baseMaxRate)}kg/주. 상태·기간 보정 후 주당 ${weeklyRateKg}kg.`,
    weeklyPaceGainSec,
    timeGainSec,
    paceGainNote,
    bmiBodyFatNote: BMI_BODYFAT_NOTE,
    bodyFatPct,
    bodyFatNote,
    tierSafetyNote,
    rationale,
    warnings,
    weeklyWeights,
    monthlyMilestones,
  }
}

/* ------------------------------------------------------------------ */
/*  기간 → 단계 · 월                                                   */
/* ------------------------------------------------------------------ */

export type PhaseSlice = {
  id: PlannerPhaseId
  name: string
  shortName: string
  focus: string
  coachNote: string
  startWeek: number
  endWeek: number
  weeks: number
  startDate: string
  endDate: string
  sourceSessions: string[]
}

export type WeekSlice = {
  index: number // 1-based
  phase: PlannerPhaseId
  phaseWeek: number
  phaseWeeks: number
}

function slicesFromBlocks(blocks: Array<{ phase: PlannerPhaseId; weeks: number }>): WeekSlice[] {
  const slices: WeekSlice[] = []
  let week = 1
  for (const block of blocks) {
    for (let i = 1; i <= block.weeks; i += 1) {
      slices.push({ index: week, phase: block.phase, phaseWeek: i, phaseWeeks: block.weeks })
      week += 1
    }
  }
  return slices
}

/**
 * 기간 프리셋 → 주기화 슬라이스.
 *  · goalDistance 를 넘기면 거리별 테이퍼 주수(풀 2~3 · 하프 2 · 10km 1)로 테이퍼만 조정하고 나머지 단계 비율은 유지한다.
 *  · goalDistance 를 생략하면 기존 DURATION_PHASE_SPLIT 그대로(하위호환).
 */
export function buildWeekSlices(duration: PlannerDurationKey, goalDistance?: PlannerGoalDistance): WeekSlice[] {
  const split = DURATION_PHASE_SPLIT[duration]
  if (!goalDistance) return slicesFromBlocks(split)
  const total = split.reduce((sum, b) => sum + b.weeks, 0)
  const existingTaper = split.find((b) => b.phase === 'taper')?.weeks ?? 0
  const taper = taperWeeksFor(goalDistance, total)
  if (taper === existingTaper) return slicesFromBlocks(split)
  const buildBlocks = split.filter((b) => b.phase !== 'taper')
  const buildTotal = Math.max(1, total - taper)
  const alloc = allocateWeeksByWeight(
    buildBlocks.map((b) => b.weeks),
    buildTotal,
  )
  const blocks = buildBlocks.map((b, i) => ({ phase: b.phase, weeks: alloc[i] })).filter((b) => b.weeks > 0)
  blocks.push({ phase: 'taper', weeks: taper })
  return slicesFromBlocks(blocks)
}

export function splitWeeksIntoMonths(totalWeeks: number): number[] {
  const monthCount = Math.max(1, Math.round(totalWeeks / 4.345))
  const base = Math.floor(totalWeeks / monthCount)
  const rem = totalWeeks % monthCount
  const counts: number[] = []
  for (let m = 0; m < monthCount; m += 1) {
    counts.push(base + (m >= monthCount - rem ? 1 : 0))
  }
  return counts
}

/* ------------------------------------------------------------------ */
/*  VDOT · 갭 분석                                                      */
/* ------------------------------------------------------------------ */

export type VdotPlan = {
  goalVdot: number
  currentVdot: number | null
  startVdot: number
  endVdot: number
  gap: number | null
  achievableGain: number
  shortfall: number
  goalLevel: string
  goalResult: VdotResult
  startResult: VdotResult
  currentPredictions: Array<{ key: PlannerGoalDistance; label: string; seconds: number }> | null
  predictedGoalAtCurrent: number | null
  notes: string[]
  warnings: string[]
}

function maxAchievableVdotGain(weeks: number, input: PlannerInput): number {
  const base =
    weeks >= 26 ? 4.5 : weeks >= 22 ? 4.0 : weeks >= 17 ? 3.2 : weeks >= 13 ? 2.5 : weeks >= 9 ? 1.6 : 0.6
  let factor = 1
  if (input.strengthLevel <= 2) factor *= 0.85
  if (input.muscleCondition === 'sore') factor *= 0.85
  if (input.muscleCondition === 'recovering') factor *= 0.7
  if (input.muscleCondition === 'fatigued') factor *= 0.93
  return Math.round(base * factor * 10) / 10
}

export function resolveVdotPlan(input: PlannerInput): VdotPlan {
  const goalMeters = RACE_DISTANCES[input.goalDistance as RaceDistanceKey].meters
  const goalVdot = vdotFromRace(goalMeters, input.goalSeconds)
  const goalLevel = runnerLevel(goalVdot).level
  const notes: string[] = []
  const warnings: string[] = []

  const hasCurrent =
    input.currentSeconds != null &&
    Number(input.currentSeconds) > 0 &&
    Boolean(input.currentDistance)

  const weeks =
    input.weeksOverride != null && Number.isFinite(Number(input.weeksOverride))
      ? Math.round(Number(input.weeksOverride))
      : PLANNER_DURATIONS[input.duration].weeks
  const achievableGain = maxAchievableVdotGain(weeks, input)

  if (!hasCurrent) {
    notes.push(
      `현재 기록 미입력 → 목표 기록(${formatRaceTime(input.goalSeconds)} · VDOT ${goalVdot.toFixed(1)}) 기준으로 전 구간 페이스를 처방합니다. 현재 기록을 입력하면 갭에 맞춘 단계적 적응(초기 보수적 페이스)이 적용됩니다.`,
    )
    const result = buildVdotResultFromVdot(goalVdot)
    return {
      goalVdot: round1(goalVdot),
      currentVdot: null,
      startVdot: round1(goalVdot),
      endVdot: round1(goalVdot),
      gap: null,
      achievableGain,
      shortfall: 0,
      goalLevel,
      goalResult: result,
      startResult: result,
      currentPredictions: null,
      predictedGoalAtCurrent: null,
      notes,
      warnings,
    }
  }

  const currentMeters = RACE_DISTANCES[input.currentDistance as RaceDistanceKey].meters
  const currentVdot = vdotFromRace(currentMeters, Number(input.currentSeconds))
  const gap = goalVdot - currentVdot
  const predictedGoalAtCurrent = raceSecondsForVdot(goalMeters, currentVdot)
  const currentPredictions = (Object.keys(PLANNER_GOAL_DISTANCES) as PlannerGoalDistance[]).map((key) => ({
    key,
    label: PLANNER_GOAL_DISTANCES[key].label,
    seconds: raceSecondsForVdot(RACE_DISTANCES[key as RaceDistanceKey].meters, currentVdot),
  }))

  if (gap <= 0) {
    notes.push(
      `현재 기록이 목표보다 빠릅니다(현재 VDOT ${currentVdot.toFixed(1)} ≥ 목표 VDOT ${goalVdot.toFixed(1)}). 현재 수준의 페이스로 유지·강화합니다.`,
    )
    const result = buildVdotResultFromVdot(currentVdot)
    return {
      goalVdot: round1(goalVdot),
      currentVdot: round1(currentVdot),
      startVdot: round1(currentVdot),
      endVdot: round1(currentVdot),
      gap: round1(gap),
      achievableGain,
      shortfall: 0,
      goalLevel,
      goalResult: buildVdotResultFromVdot(goalVdot),
      startResult: result,
      currentPredictions,
      predictedGoalAtCurrent,
      notes,
      warnings,
    }
  }

  const gain = Math.min(gap, achievableGain)
  const endVdot = currentVdot + gain
  const shortfall = round1(Math.max(0, gap - achievableGain))
  notes.push(
    `갭 분석: 현재 VDOT ${currentVdot.toFixed(1)} → 목표 VDOT ${goalVdot.toFixed(1)} (갭 +${gap.toFixed(1)}). ${weeks}주 기간 동안 초기 페이스는 현재 수준(VDOT ${currentVdot.toFixed(1)})에서 시작해 단계별로 VDOT ${endVdot.toFixed(1)}까지 끌어올립니다.`,
  )
  if (shortfall > 0) {
    warnings.push(
      `목표까지 VDOT 갭이 ${gap.toFixed(1)}으로 커서 ${weeks}주 내 도달은 어렵습니다(보수적 상한 +${achievableGain.toFixed(1)}). 이번 스케줄은 VDOT ${endVdot.toFixed(1)}까지 끌어올리는 것을 우선하므로, 목표 기록을 ${formatRaceTime(raceSecondsForVdot(goalMeters, endVdot))} 수준으로 조정하거나 기간을 늘리는 것을 권장합니다.`,
    )
  }
  return {
    goalVdot: round1(goalVdot),
    currentVdot: round1(currentVdot),
    startVdot: round1(currentVdot),
    endVdot: round1(endVdot),
    gap: round1(gap),
    achievableGain,
    shortfall,
    goalLevel,
    goalResult: buildVdotResultFromVdot(goalVdot),
    startResult: buildVdotResultFromVdot(currentVdot),
    currentPredictions,
    predictedGoalAtCurrent,
    notes,
    warnings,
  }
}

/* ------------------------------------------------------------------ */
/*  페이스 · 심박 도우미                                                 */
/* ------------------------------------------------------------------ */

type PaceKey = 'E' | 'M' | 'T' | 'I' | 'R'
type PaceRange = { fast: number; slow: number }

function zoneOf(result: VdotResult, key: PaceKey): PaceZone {
  const zone = result.zones.find((z) => z.key === key)
  if (!zone) throw new Error(`missing pace zone ${key}`)
  return zone
}

export function paceRangeOf(result: VdotResult, key: PaceKey): PaceRange {
  const zone = zoneOf(result, key)
  return {
    fast: Math.min(zone.fastSecPerKm, zone.slowSecPerKm),
    slow: Math.max(zone.fastSecPerKm, zone.slowSecPerKm),
  }
}

function midPace(range: PaceRange): number {
  return (range.fast + range.slow) / 2
}

function fmtPace(sec: number): string {
  return formatPace(sec).replace('/km', '')
}

function fmtPaceRange(range: PaceRange): string {
  return `${fmtPace(range.fast)}~${fmtPace(range.slow)}/km`
}

function fmtLapCompact(sec: number): string {
  const rounded = Math.max(0, Math.round(sec))
  const m = Math.floor(rounded / 60)
  const s = rounded % 60
  return m > 0 ? `${m}'${String(s).padStart(2, '0')}"` : `${s}"`
}

function lapRangeText(range: PaceRange, meters: number): string {
  const slowSec = range.slow * (meters / 1000)
  const fastSec = range.fast * (meters / 1000)
  const label = meters >= 1000 ? `${meters / 1000}km` : `${meters}m`
  return `${label} ${fmtLapCompact(fastSec)}~${fmtLapCompact(slowSec)}`
}

function hrTextOf(hrZones: HrZone[], fromKey: HrZone['key'], toKey?: HrZone['key']): string {
  const from = hrZones.find((z) => z.key === fromKey)
  const to = hrZones.find((z) => z.key === (toKey ?? fromKey))
  if (!from || !to) return ''
  return `${from.low}~${to.high} bpm`
}

function hrTextFor(hrZones: HrZone[], key: PaceKey): string | null {
  if (key === 'E') return `${hrTextOf(hrZones, 'z2')} (Z2)`
  if (key === 'M') return `${hrTextOf(hrZones, 'z3')} (Z3)`
  if (key === 'T') return `${hrTextOf(hrZones, 'subThreshold', 'threshold')} (역치 이하~역치)`
  if (key === 'I') return `${hrTextOf(hrZones, 'race10k', 'vo2max')} (10K~VO₂max)`
  return null // R — 심박 목표 없음
}

/* ------------------------------------------------------------------ */
/*  세션 초안                                                           */
/* ------------------------------------------------------------------ */

export type PlannerDayKind =
  | 'rest'
  | 'recovery'
  | 'easy'
  | 'hills'
  | 'tempo'
  | 'threshold'
  | 'interval'
  | 'speed'
  | 'long'
  | 'race'

export const PLANNER_DAY_KIND_LABELS: Record<PlannerDayKind, string> = {
  rest: '휴식',
  recovery: '회복 조깅',
  easy: '이지런',
  hills: '언덕',
  tempo: '템포',
  threshold: '역치',
  interval: '인터벌',
  speed: '스피드',
  long: 'LSD·거리주',
  race: '레이스',
}

type SessionDraft = {
  kind: PlannerDayKind
  isKey: boolean
  title: string
  main: string[]
  paceText: string | null
  hrText: string | null
  distanceKm: number
  durationMin: number | null
  note: string | null
  strength: string | null
  isRace?: boolean
}

type WeekCtx = {
  input: PlannerInput
  weekIndex: number
  totalWeeks: number
  phase: PlannerPhaseId
  phaseWeek: number
  phaseWeeks: number
  isDeload: boolean
  vdot: number
  result: VdotResult
  hrZones: HrZone[]
  trainingKm: number
  weightKg: number
  isDieting: boolean
  /** 목표 기록(VDOT)으로 자동 판정된 스페셜리스트 등급 — 종목×등급 시그니처 메뉴 분기에 사용 */
  programTier: PlannerProgramTier
}

const WU_MIN = 15
const CD_MIN = 10

type QualityBuild = {
  kind: PlannerDayKind
  title: string
  main: string[]
  paceText: string | null
  hrText: string | null
  distanceKm: number
  durationMin: number
  note: string | null
}

function quickKindFor(key: PaceKey): PlannerDayKind {
  if (key === 'T') return 'threshold'
  if (key === 'I') return 'interval'
  if (key === 'R') return 'speed'
  if (key === 'M') return 'tempo'
  return 'easy'
}

/** 페이스 존에서 기본으로 붙일 용어 설명 키 */
function defaultTermsForKey(key: PaceKey): PlannerGlossaryKey[] {
  if (key === 'R') return ['rPace']
  if (key === 'I') return ['vo2']
  if (key === 'T') return ['cruise']
  if (key === 'M') return ['mPace']
  return ['easy']
}

/** 반복 인터벌 세션 — 목표 거리(km) 안에서 반복 수를 역산한다. */
function buildIntervalBlock(args: {
  ctx: WeekCtx
  meters: number
  key: PaceKey
  minReps: number
  maxReps: number
  recoveryText: string
  recoverySecBetween: number
  recoveryMeters: number
  targetKm: number
  titlePrefix?: string
  /** 제목 뒤에 붙는 짧은 설명(예: '스피드 반복', '기본 인터벌') — 메뉴 차별화용 */
  titleSuffix?: string
  extraMain?: string[]
  kindOverride?: PlannerDayKind
  /** 세션에 함께 붙일 용어 설명(없으면 페이스 존에서 자동 유추) */
  terms?: PlannerGlossaryKey[]
}): QualityBuild {
  const { ctx, meters, key, minReps, maxReps, recoveryText, recoverySecBetween } = args
  const eRange = paceRangeOf(ctx.result, 'E')
  const eMid = midPace(eRange)
  const wuKm = (WU_MIN * 60) / eMid
  const cdKm = (CD_MIN * 60) / eMid
  const remainingKm = Math.max(0.4, args.targetKm - wuKm - cdKm)
  const recKm = (args.recoveryMeters / 1000) * 1.0
  const perRep = meters / 1000 + recKm
  // 회복 시간도 거리만큼 길어질 수 있어 보수적으로 반으로 나눠 계산
  const repsWanted = Math.round(remainingKm / (perRep * 0.85))
  const reps = clampNum(repsWanted, minReps, maxReps)
  const range = paceRangeOf(ctx.result, key)
  const workKm = (reps * meters) / 1000
  const repSec = midPace(range) * (meters / 1000)
  const repsMin = (reps * repSec) / 60
  const recMin = (reps * recoverySecBetween) / 60
  const totalMin = Math.round(WU_MIN + repsMin + recMin + CD_MIN)
  const totalKm = round1(wuKm + workKm + reps * recKm + cdKm)
  const label = meters >= 1000 ? `${meters / 1000}km` : `${meters}m`
  const paceText = `${key} ${paceDetail(range)} · 1회 ${lapRangeText(range, meters)} ×${reps}`
  const kind = args.kindOverride ?? quickKindFor(key)
  const noteLines: string[] = []
  if (key === 'R') noteLines.push('R 페이스는 심박 목표 두지 않음 — 짧고 가볍게, 폼·회전 중심.')
  const terms = args.terms ?? defaultTermsForKey(key)
  return {
    kind,
    title: `${label} × ${reps} (${recoveryText})${args.titleSuffix ? ` · ${args.titleSuffix}` : ''}`,
    main: [
      warmupStep(ctx),
      `2️⃣ 본훈련: ${label}를 ${effortHint(key)} 페이스로 달리기 — ${key} ${paceDetail(range)} · 1회 ${lapRangeText(range, meters)} (세트마다 같은 속도 유지)`,
      intervalRecoveryStep(key, recoveryText),
      `4️⃣ 반복: 총 ${reps}세트 — ${reps > 1 ? `회복을 끼고 ${reps}번째 세트까지 ` : ''}같은 페이스로 마무리 (마지막 세트도 힘을 아끼지 말고 일정하게)`,
      ...(args.extraMain ?? []),
      cooldownStep(ctx),
      ...glossaryLines(terms),
    ],
    paceText,
    hrText: hrTextFor(ctx.hrZones, key),
    distanceKm: totalKm,
    durationMin: totalMin,
    note: [noteLines.join(' '), RUN_NOTE].filter(Boolean).join(' '),
  }
}

/** 지속주(템포·역치·M 페이스) 세션 */
function buildContinuousBlock(args: {
  ctx: WeekCtx
  minutes: number
  sets: number
  key: PaceKey
  setRecoveryMin: number
  titleText?: string
  /** 제목 전체를 직접 지정(없으면 기존 '${minutes}분 … · ${key} 페이스' 형식) */
  titleOverride?: string
  targetKm: number
  extraFirst?: boolean
  /** 세션에 함께 붙일 용어 설명(없으면 페이스 존에서 자동 유추) */
  terms?: PlannerGlossaryKey[]
}): QualityBuild {
  const { ctx, minutes, sets, key, setRecoveryMin } = args
  const eRange = paceRangeOf(ctx.result, 'E')
  const eMid = midPace(eRange)
  const range = paceRangeOf(ctx.result, key)
  const workMin = minutes * sets
  const workKm = workMin * 60 / thisMidPace(range, workMin)
  const wuKm = (WU_MIN * 60) / eMid
  const cdKm = (CD_MIN * 60) / eMid
  const totalMin = Math.round(WU_MIN + workMin + setRecoveryMin * (sets - 1) + CD_MIN)
  const totalKm = round1(wuKm + workKm + cdKm + ((setRecoveryMin * (sets - 1) * 60) / eMid) * 0.9)
  const title = sets > 1 ? `${minutes}분 × ${sets}세트 (${setRecoveryMin}분 조깅 회복)` : `${minutes}분 지속주`
  const kind: PlannerDayKind = key === 'T' ? 'tempo' : key === 'M' ? 'tempo' : key === 'I' ? 'interval' : 'threshold'
  const terms = args.terms ?? defaultTermsForKey(key)
  return {
    kind,
    title: args.titleOverride ?? `${title} · ${key} 페이스`,
    main: [
      warmupStep(ctx),
      sets > 1
        ? `2️⃣ 본훈련: ${minutes}분 × ${sets}세트를 ${effortHint(key)} 페이스로 — ${key} ${paceDetail(range)} · 1회 ${lapRangeText(range, 1000)} (한 세트 동안 페이스를 흔들지 않기)`
        : `2️⃣ 본훈련: ${minutes}분 동안 쉬지 않고 ${effortHint(key)} 페이스로 달리기 — ${key} ${paceDetail(range)} · 1회 ${lapRangeText(range, 1000)}`,
      sets > 1
        ? `3️⃣ 세트 사이 회복: ${setRecoveryMin}분 — 멈추거나 걷지 말고 아주 가벼운 조깅(E)으로 호흡을 고른 뒤 바로 다음 세트 출발!`
        : '3️⃣ 회복: 없음 — 중간에 멈추거나 걷지 말고 한 번에 이어서 달립니다!',
      sets > 1
        ? `4️⃣ 반복/피니시: 총 ${sets}세트 — 마지막 세트까지 같은 페이스를 유지하고, 마지막 1분은 힘을 조금 남겨 마무리`
        : '4️⃣ 피니시: 마지막 1~2분은 페이스를 유지한 채 자연스럽게 속도를 낮춰 마무리',
      cooldownStep(ctx),
      ...glossaryLines(terms),
    ],
    paceText: `${key} ${paceDetail(range)} · 1회 ${lapRangeText(range, 1000)}`,
    hrText: hrTextFor(ctx.hrZones, key),
    distanceKm: totalKm,
    durationMin: totalMin,
    note: RUN_NOTE,
  }
}

function thisMidPace(range: PaceRange, workMin: number): number {
  // 지속주 구간(12분 이상)은 페이스 범위의 빠른~중간값을 사용한다.
  return workMin >= 20 ? (range.fast + midPace(range)) / 2 : midPace(range)
}

/* ------------------------------------------------------------------ */
/*  스페셜리스트 시그니처 빌더 (사다리 · 변속 · 파르트렉 · 브릭 등)        */
/* ------------------------------------------------------------------ */

/** 회복 구간(초) → 거리(km) 어림 — 걷기·가벼운 조깅은 E 페이스보다 약 15% 느리다 */
function recoveryKmApprox(sec: number, eMid: number): number {
  return sec / (eMid * 1.15)
}

/** 두 페이스 존 사이를 t(0~1) 비율로 섞은 페이스 범위 — 10K·HM·5K 레이스 페이스용 */
function paceBetween(ctx: WeekCtx, a: PaceKey, b: PaceKey, t: number): PaceRange {
  const ra = paceRangeOf(ctx.result, a)
  const rb = paceRangeOf(ctx.result, b)
  return {
    fast: ra.fast + (rb.fast - ra.fast) * t,
    slow: ra.slow + (rb.slow - ra.slow) * t,
  }
}

/** 10K 레이스 페이스 — 역치(T)와 VO₂max(I) 사이 */
function pace10kOf(ctx: WeekCtx): PaceRange {
  return paceBetween(ctx, 'T', 'I', 0.4)
}

/** HM(하프마라톤) 레이스 페이스 — 마라톤(M)과 역치(T) 사이 */
function paceHalfOf(ctx: WeekCtx): PaceRange {
  return paceBetween(ctx, 'M', 'T', 0.8)
}

/** 5K 레이스 페이스 — VO₂max(I)와 R 사이 */
function pace5kOf(ctx: WeekCtx): PaceRange {
  return paceBetween(ctx, 'I', 'R', 0.35)
}

/** 페이스 존별 체감 강도 설명 — 입문자도 소리 내어 말해 보며 강도를 가늠할 수 있게 */
function effortHint(key: PaceKey): string {
  if (key === 'E') return '대화가 편하게 가능한 아주 편안한 속도'
  if (key === 'M') return '대화는 짧게 가능하지만 집중이 필요한 "여유 있게 힘든" 속도'
  if (key === 'T') return '짧은 문장만 겨우 말할 정도로 힘든 속도(약 1시간 유지 가능)'
  if (key === 'I') return '한두 단어만 겨우 말할 정도로 매우 힘든 속도(숨이 가쁨)'
  return '전력에 가깝게 빠르고 힘차게, 자세가 무너지지 않는 속도(짧게 폭발)'
}

/** 1km당 페이스와 트랙 400m(1바퀴)당 페이스를 항상 함께 표기 */
function paceDetail(range: PaceRange): string {
  return `1km당 ${fmtPaceRange(range)} · 400m(1바퀴) ${lapRangeText(range, 400).replace(/^400m\s+/, '')}`
}

function warmupStep(ctx: WeekCtx, withDrills = true): string {
  const eRange = paceRangeOf(ctx.result, 'E')
  return `1️⃣ 워밍업: 조깅 ${WU_MIN}분 · E ${fmtPaceRange(eRange)} (${effortHint('E')}) ${withDrills ? '+ 드릴 4~5종(다리 스윙·A스킵 등) ' : ''}→ 몸이 따뜻해지고 호흡이 편해지면 출발`
}

function cooldownStep(ctx: WeekCtx): string {
  const eRange = paceRangeOf(ctx.result, 'E')
  return `5️⃣ 쿨다운: ${CD_MIN}분 천천히 조깅 · E ${fmtPaceRange(eRange)} → 마지막 2분은 걷기 + 스트레칭 5분`
}

function cleanRecoveryText(recoveryText: string): string {
  return recoveryText.replace(/^r\s+/, '').trim()
}

/** 반복 사이 회복 안내 — R(전력 스피드)은 걷기로 완전 회복, I/T/M 은 멈추지 말고 가벼운 조깅 */
function intervalRecoveryStep(key: PaceKey, recoveryText: string): string {
  const rec = cleanRecoveryText(recoveryText)
  if (key === 'R') {
    return `3️⃣ 세트 사이 회복: ${rec} — 전력에 가까운 스피드 뒤에는 완전히 숨을 고르며 걷기(또는 아주 가벼운 조깅)로 충분히 회복한 뒤 다음 세트 출발!`
  }
  if (/걷기/.test(recoveryText)) {
    return `3️⃣ 세트 사이 회복: ${rec} — 걷거나 아주 가벼운 조깅으로 숨을 고른 뒤 다음 세트 출발!`
  }
  return `3️⃣ 세트 사이 회복: ${rec} — 멈추거나 걷지 말고 아주 가벼운 조깅으로 호흡을 고른 뒤 바로 다음 세트 출발!`
}

const RUN_NOTE = '아래 1️⃣~5️⃣ 단계 순서대로 그대로 따라가면 됩니다.'

type LadderSegment = {
  meters: number
  key: PaceKey
  /** 기본은 key 존의 페이스 범위. 레이스 페이스처럼 섞은 범위를 쓸 때 지정 */
  pace?: PaceRange
  /** 페이스 표시 라벨 — 없으면 key */
  label?: string
}

/**
 * 사다리(컷다운·콤보·교대) 인터벌 — 한 라운드의 구간 목록(예: 1000→600→400)을 반복한다.
 *  · 라운드 수는 목표 세션 거리(targetKm)에서 역산해 강도·양(4단계)을 그대로 존중한다.
 */
function buildLadderBlock(args: {
  ctx: WeekCtx
  targetKm: number
  segments: LadderSegment[]
  minRounds: number
  maxRounds: number
  recoverySecBetween: number
  recoveryText: string
  /** 라운드 수 → 제목 */
  title: (rounds: number) => string
  kind: PlannerDayKind
  terms: PlannerGlossaryKey[]
  extraMain?: string[]
  hrKey?: PaceKey
}): QualityBuild {
  const { ctx, segments, targetKm } = args
  const eRange = paceRangeOf(ctx.result, 'E')
  const eMid = midPace(eRange)
  const wuKm = (WU_MIN * 60) / eMid
  const cdKm = (CD_MIN * 60) / eMid
  const roundWorkKm = segments.reduce((sum, s) => sum + s.meters / 1000, 0)
  const recKmPer = recoveryKmApprox(args.recoverySecBetween, eMid)
  const roundCostKm = roundWorkKm + segments.length * recKmPer
  const remainingKm = Math.max(roundWorkKm * 0.5, targetKm - wuKm - cdKm)
  const rounds = clampNum(Math.round(remainingKm / Math.max(0.2, roundCostKm)), args.minRounds, args.maxRounds)
  const totalReps = rounds * segments.length
  const recCount = Math.max(0, totalReps - 1)
  const workKm = rounds * roundWorkKm
  const workMin = segments.reduce((sum, s) => sum + ((s.meters / 1000) * midPace(s.pace ?? paceRangeOf(ctx.result, s.key))), 0)
  const totalMin = Math.round(WU_MIN + rounds * workMin + (recCount * args.recoverySecBetween) / 60 + CD_MIN)
  const totalKm = round1(wuKm + workKm + recCount * recKmPer + cdKm)
  const roundText = segments
    .map((s) => {
      const range = s.pace ?? paceRangeOf(ctx.result, s.key)
      const distance = s.meters >= 1000 ? `${s.meters / 1000}km` : `${s.meters}m`
      return `${distance} ${s.label ?? s.key} — ${paceDetail(range)} · 1회 ${lapRangeText(range, s.meters)} (${effortHint(s.key)})`
    })
    .join(' → ')
  const paceText = segments
    .map((s) => `${s.label ?? s.key} ${paceDetail(s.pace ?? paceRangeOf(ctx.result, s.key))}`)
    .join(' → ')
  const ladderRec = cleanRecoveryText(args.recoveryText)
  const hasR = segments.some((s) => s.key === 'R')
  const allR = segments.every((s) => s.key === 'R')
  const ladderRecovery = hasR
    ? allR
      ? `3️⃣ 구간 사이 회복: ${ladderRec} — R 스피드 뒤에는 완전히 숨을 고르며 걷거나 아주 가벼운 조깅으로 충분히 회복한 뒤 다음 구간 출발!`
      : `3️⃣ 구간 사이 회복: ${ladderRec} — R 스피드 뒤에는 완전히 숨을 고르며 걷거나 아주 가벼운 조깅으로 충분히 회복하고, 그 외 구간 사이는 멈추거나 걷지 말고 아주 가벼운 조깅으로 호흡을 고른 뒤 바로 다음 구간 출발!`
    : /걷기/.test(args.recoveryText)
      ? `3️⃣ 구간 사이 회복: ${ladderRec} — 걷거나 아주 가벼운 조깅으로 숨을 고른 뒤 다음 구간 출발!`
      : `3️⃣ 구간 사이 회복: ${ladderRec} — 멈추거나 걷지 말고 아주 가벼운 조깅으로 호흡을 고른 뒤 바로 다음 구간 출발!`
  return {
    kind: args.kind,
    title: args.title(rounds),
    main: [
      warmupStep(ctx),
      `2️⃣ 본훈련: ${rounds > 1 ? `${rounds}세트 반복 — ` : ''}${roundText} 순서로 달리기 (표시된 페이스·체감 강도 그대로)`,
      ladderRecovery,
      `4️⃣ 반복/피니시: 총 ${rounds}세트 — 마지막 세트의 마지막 구간까지 같은 순서·같은 페이스로 마무리`,
      ...(args.extraMain ?? []),
      cooldownStep(ctx),
      ...glossaryLines(args.terms),
    ],
    paceText: `${paceText} ×${rounds}`,
    hrText: hrTextFor(ctx.hrZones, args.hrKey ?? segments[0].key),
    distanceKm: totalKm,
    durationMin: totalMin,
    note: RUN_NOTE,
  }
}

/**
 * 연속 변속(인터벌 없는 페이스 전환) — 카노바식 M↔T, 10K↔HM 페이스 전환 등.
 *  · 한 라운드의 구간(km·페이스)을 목표 거리에서 역산한 라운드 수만큼 휴식 없이 반복한다.
 */
function buildAlternationBlock(args: {
  ctx: WeekCtx
  targetKm: number
  units: Array<{ km: number; key: PaceKey; pace?: PaceRange; label: string }>
  minRounds: number
  maxRounds: number
  /** 제목 기본형(뒤에 작업 거리 km 가 붙는다) */
  title: string
  kind: PlannerDayKind
  terms: PlannerGlossaryKey[]
  extraMain?: string[]
  hrKey?: PaceKey
}): QualityBuild {
  const { ctx, units, targetKm } = args
  const eRange = paceRangeOf(ctx.result, 'E')
  const eMid = midPace(eRange)
  const wuKm = (WU_MIN * 60) / eMid
  const cdKm = (CD_MIN * 60) / eMid
  const unitKm = units.reduce((sum, u) => sum + u.km, 0)
  const remainingKm = Math.max(unitKm * 0.5, targetKm - wuKm - cdKm)
  const rounds = clampNum(Math.round(remainingKm / Math.max(0.2, unitKm)), args.minRounds, args.maxRounds)
  const workKm = round1(rounds * unitKm)
  const workMin = units.reduce((sum, u) => sum + u.km * midPace(u.pace ?? paceRangeOf(ctx.result, u.key)), 0)
  const totalMin = Math.round(WU_MIN + rounds * workMin + CD_MIN)
  const totalKm = round1(wuKm + workKm + cdKm)
  const sequence = units
    .map((u) => {
      const range = u.pace ?? paceRangeOf(ctx.result, u.key)
      return `${formatKm(u.km)} ${u.label} — ${paceDetail(range)} (${effortHint(u.key)})`
    })
    .join(' ↔ ')
  const paceText = units
    .map((u) => `${u.label} ${paceDetail(u.pace ?? paceRangeOf(ctx.result, u.key))}`)
    .join(' ↔ ')
  return {
    kind: args.kind,
    title: `${args.title} ${formatKm(workKm)}`,
    main: [
      warmupStep(ctx),
      `2️⃣ 본훈련: ${rounds > 1 ? `${rounds}회 반복 — ` : ''}${sequence} 순서로 달리기`,
      '3️⃣ 회복: 없음 — 구간 사이에 멈추거나 걷지 말고 페이스만 바꿔 그대로 이어서 달립니다!',
      `4️⃣ 반복/피니시: ${rounds > 1 ? `총 ${rounds}회 반복 — ` : ''}마지막 구간(${units[units.length - 1].label})까지 페이스를 유지하고 그대로 쿨다운으로`,
      ...(args.extraMain ?? []),
      cooldownStep(ctx),
      ...glossaryLines(args.terms),
    ],
    paceText,
    hrText: hrTextFor(ctx.hrZones, args.hrKey ?? units[units.length - 1].key),
    distanceKm: totalKm,
    durationMin: totalMin,
    note: RUN_NOTE,
  }
}

/**
 * 파르트렉(Fartlek) — 빠른 구간(시간)과 가벼운 조깅 구간(시간)을 번갈아 반복.
 *  · 반복 수는 목표 세션 거리에서 역산한다.
 */
function buildFartlekBlock(args: {
  ctx: WeekCtx
  targetKm: number
  fastMin: number
  easyMin: number
  fastKey: PaceKey
  minRounds: number
  maxRounds: number
  /** 제목 기본형(뒤에 '× N회' 가 붙는다) */
  title: string
  kind?: PlannerDayKind
  terms: PlannerGlossaryKey[]
  extraMain?: string[]
}): QualityBuild {
  const { ctx, targetKm } = args
  const eRange = paceRangeOf(ctx.result, 'E')
  const eMid = midPace(eRange)
  const fastRange = paceRangeOf(ctx.result, args.fastKey)
  const fastPace = midPace(fastRange)
  const wuKm = (WU_MIN * 60) / eMid
  const cdKm = (CD_MIN * 60) / eMid
  const roundKm = (args.fastMin * 60) / fastPace + (args.easyMin * 60) / eMid
  const remainingKm = Math.max(roundKm * 0.5, targetKm - wuKm - cdKm)
  const rounds = clampNum(Math.round(remainingKm / Math.max(0.2, roundKm)), args.minRounds, args.maxRounds)
  const totalMin = Math.round(WU_MIN + rounds * (args.fastMin + args.easyMin) + CD_MIN)
  const totalKm = round1(wuKm + rounds * roundKm + cdKm)
  const kind: PlannerDayKind =
    args.kind ?? (args.fastKey === 'I' ? 'interval' : args.fastKey === 'R' ? 'speed' : 'tempo')
  return {
    kind,
    title: `${args.title} × ${rounds}회`,
    main: [
      warmupStep(ctx),
      `2️⃣ 본훈련: ${args.fastMin}분 빠르게 (${args.fastKey} ${paceDetail(fastRange)} — ${effortHint(args.fastKey)}) → 이어서 ${args.easyMin}분 가볍게 (E ${paceDetail(eRange)} — ${effortHint('E')})를 한 묶음으로 달리기`,
      `3️⃣ 회복: ${args.easyMin}분 가벼운 구간 — 멈추거나 걷지 말고 아주 가벼운 조깅으로 호흡을 고른 뒤 다음 빠른 구간 출발!`,
      `4️⃣ 반복: 총 ${rounds}회 반복 — 마지막 회차의 빠른 ${args.fastMin}분까지 리듬을 유지하고 그대로 쿨다운으로 (시간은 시계로 재며 페이스보다 일정한 힘에 집중)`,
      ...(args.extraMain ?? []),
      cooldownStep(ctx),
      ...glossaryLines(args.terms),
    ],
    paceText: `${args.fastKey} ${paceDetail(fastRange)} ↔ E ${paceDetail(eRange)} · ${rounds}회`,
    hrText: hrTextFor(ctx.hrZones, args.fastKey),
    distanceKm: totalKm,
    durationMin: totalMin,
    note: RUN_NOTE,
  }
}

/**
 * 언덕 + 템포 브릭 — 짧은 언덕 반복 직후 쉬지 않고 템포 지속주로 연결한다.
 *  · 템포 시간은 목표 세션 거리에서 역산(5분 단위)해 강도·양을 존중한다.
 */
function buildHillTempoBrickBlock(args: {
  ctx: WeekCtx
  targetKm: number
  hillMeters: number
  hillReps: number
  minTempoMin: number
  maxTempoMin: number
  terms?: PlannerGlossaryKey[]
  extraMain?: string[]
}): QualityBuild {
  const { ctx, targetKm } = args
  const eRange = paceRangeOf(ctx.result, 'E')
  const eMid = midPace(eRange)
  const iRange = paceRangeOf(ctx.result, 'I')
  const tRange = paceRangeOf(ctx.result, 'T')
  const tPace = midPace(tRange)
  const wuKm = (WU_MIN * 60) / eMid
  const cdKm = (CD_MIN * 60) / eMid
  const hillSec = args.hillReps * midPace(iRange) * (args.hillMeters / 1000)
  const hillWorkKm = (args.hillReps * args.hillMeters) / 1000
  const hillRecKm = args.hillReps * recoveryKmApprox(90, eMid)
  const remaining = targetKm - wuKm - cdKm - hillWorkKm - hillRecKm
  const tempoMinutes = clampNum(Math.round(((remaining * 60) / tPace) / 5) * 5, args.minTempoMin, args.maxTempoMin)
  const tempoKm = (tempoMinutes * 60) / tPace
  const totalMin = Math.round(WU_MIN + hillSec / 60 + (args.hillReps * 90) / 60 + tempoMinutes + CD_MIN)
  const totalKm = round1(wuKm + hillWorkKm + hillRecKm + tempoKm + cdKm)
  return {
    kind: 'tempo',
    title: `언덕 ${args.hillMeters}m × ${args.hillReps} → 템포 ${tempoMinutes}분 브릭`,
    main: [
      warmupStep(ctx),
      `2️⃣ 1부 언덕: 언덕 ${args.hillMeters}m × ${args.hillReps} — 노력도 85~90% (${effortHint('I')}, 평지 환산 I ${paceDetail(iRange)} · 1회 ${lapRangeText(iRange, args.hillMeters)} 감각)로 오르기`,
      '3️⃣ 세트 사이 회복(언덕): 정상에서 내려오며 가벼운 조깅·걷기 90초 — 숨을 고른 뒤 다음 언덕 출발!',
      `4️⃣ 2부 템포(브릭): 마지막 언덕이 끝나면 쉬지 않고 바로 템포 ${tempoMinutes}분 · T ${paceDetail(tRange)} (${effortHint('T')}) — 언덕에서 깨운 다리로 한 번에 이어서 마무리`,
      ...(args.extraMain ?? []),
      cooldownStep(ctx),
      ...glossaryLines(args.terms ?? ['hillBrick', 'tPace']),
    ],
    paceText: `업힐 I ${paceDetail(iRange)} → T ${paceDetail(tRange)}`,
    hrText: hrTextFor(ctx.hrZones, 'T'),
    distanceKm: totalKm,
    durationMin: totalMin,
    note: RUN_NOTE,
  }
}

/**
 * 역치 반복 → 레이스 페이스 피니시 — 예: 3×3km 역치(T) → 마지막 1km 10K 페이스.
 *  · 반복 수는 목표 거리에서 역산하고, 마무리 1km는 휴식 없이 이어서 전환한다.
 */
function buildThresholdFinishBlock(args: {
  ctx: WeekCtx
  targetKm: number
  repMeters: number
  minReps: number
  maxReps: number
  finishMeters: number
  finishPace: PaceRange
  finishLabel: string
  terms?: PlannerGlossaryKey[]
}): QualityBuild {
  const { ctx, targetKm } = args
  const eRange = paceRangeOf(ctx.result, 'E')
  const eMid = midPace(eRange)
  const tRange = paceRangeOf(ctx.result, 'T')
  const tPace = midPace(tRange)
  const wuKm = (WU_MIN * 60) / eMid
  const cdKm = (CD_MIN * 60) / eMid
  const repKm = args.repMeters / 1000
  const finishKm = args.finishMeters / 1000
  const recSec = 90
  const recKmPer = recoveryKmApprox(recSec, eMid)
  const remaining = Math.max(repKm + recKmPer, targetKm - wuKm - cdKm - finishKm)
  const reps = clampNum(Math.round(remaining / (repKm + recKmPer)), args.minReps, args.maxReps)
  const workMin = reps * repKm * tPace + reps * repKm * 0
  const finishMin = finishKm * midPace(args.finishPace)
  const totalMin = Math.round(WU_MIN + workMin / 60 + (reps * recSec) / 60 + finishMin / 60 + CD_MIN)
  const totalKm = round1(wuKm + reps * repKm + reps * recKmPer + finishKm + cdKm)
  const repLabel = repKm >= 1 ? `${repKm}km` : `${args.repMeters}m`
  const finishKmLabel = finishKm >= 1 ? `${finishKm}km` : `${args.finishMeters}m`
  return {
    kind: 'threshold',
    title: `${reps}×${repLabel} 역치(T) → 마지막 ${finishKmLabel} ${args.finishLabel} 피니시`,
    main: [
      warmupStep(ctx),
      `2️⃣ 본훈련: ${repLabel} × ${reps}세트 — ${effortHint('T')} 페이스로 달리기 (T ${paceDetail(tRange)} · 1회 ${lapRangeText(tRange, args.repMeters)})`,
      '3️⃣ 세트 사이 회복: 90초 — 멈추거나 걷지 말고 아주 가벼운 조깅으로 호흡을 고른 뒤 바로 다음 세트 출발!',
      `4️⃣ 피니시: ${reps}세트가 끝나면 쉬지 않고 바로 마지막 ${finishKmLabel}를 ${args.finishLabel} (${paceDetail(args.finishPace)} · 1회 ${lapRangeText(args.finishPace, args.finishMeters)})로 한 단계 더 빠르게 달려 마무리 — 지친 상태에서 페이스를 끌어올리는 감각`,
      cooldownStep(ctx),
      ...glossaryLines(args.terms ?? ['cruise', 'cutdown']),
    ],
    paceText: `T ${paceDetail(tRange)} → ${args.finishLabel} ${paceDetail(args.finishPace)}`,
    hrText: hrTextFor(ctx.hrZones, 'T'),
    distanceKm: totalKm,
    durationMin: totalMin,
    note: RUN_NOTE,
  }
}

/**
 * 프로그레시브 템포 — 작업 거리를 구간별 비율로 나눠 페이스를 점점 끌어올린다.
 *  · 예: 전반 T → 중반 T 상단 → 마지막 1km 10K 페이스
 */
function buildProgressiveTempoBlock(args: {
  ctx: WeekCtx
  targetKm: number
  minWorkKm: number
  maxWorkKm: number
  stages: Array<{ label: string; share: number; key: PaceKey; pace?: PaceRange }>
  titlePrefix: string
  kind?: PlannerDayKind
  terms: PlannerGlossaryKey[]
  extraMain?: string[]
}): QualityBuild {
  const { ctx, targetKm } = args
  const eRange = paceRangeOf(ctx.result, 'E')
  const eMid = midPace(eRange)
  const wuKm = (WU_MIN * 60) / eMid
  const cdKm = (CD_MIN * 60) / eMid
  const workKm = roundTo(clampNum(targetKm - wuKm - cdKm, args.minWorkKm, args.maxWorkKm), 0.5)
  const stageKms = args.stages.map((s, i) => {
    if (i === args.stages.length - 1) {
      const used = args.stages.slice(0, -1).reduce((sum, st) => sum + round1(workKm * st.share), 0)
      return round1(Math.max(0.5, workKm - used))
    }
    return Math.max(0.5, round1(workKm * s.share))
  })
  const workMin = args.stages.reduce(
    (sum, s, i) => sum + stageKms[i] * midPace(s.pace ?? paceRangeOf(ctx.result, s.key)),
    0,
  )
  const totalKm = round1(wuKm + stageKms.reduce((a, b) => a + b, 0) + cdKm)
  const totalMin = Math.round(WU_MIN + workMin / 60 + CD_MIN)
  const stageLines = args.stages.map((s, i) => {
    const range = s.pace ?? paceRangeOf(ctx.result, s.key)
    return `${s.label} ${formatKm(stageKms[i])} — ${paceDetail(range)} · 1회 ${lapRangeText(range, 1000)} (${effortHint(s.key)})`
  })
  return {
    kind: args.kind ?? 'threshold',
    title: `${args.titlePrefix} ${formatKm(workKm)}`,
    main: [
      warmupStep(ctx),
      `2️⃣ 본훈련: 총 ${formatKm(stageKms.reduce((a, b) => a + b, 0))} 연속 지속주 — ${stageLines.join(' → ')} 순서로 달리기`,
      '3️⃣ 회복: 없음 — 중간에 멈추거나 걷지 말고 구간이 바뀔 때 페이스만 5~10초/km씩 살짝 올려 그대로 이어서 달립니다!',
      `4️⃣ 피니시: ${args.stages[args.stages.length - 1].label} 구간까지 끌어올려 마무리 (초반을 아껴 마지막 구간이 가장 빠르게)`,
      ...(args.extraMain ?? []),
      cooldownStep(ctx),
      ...glossaryLines(args.terms),
    ],
    paceText: args.stages
      .map((s) => `${s.label} ${paceDetail(s.pace ?? paceRangeOf(ctx.result, s.key))}`)
      .join(' → '),
    hrText: hrTextFor(ctx.hrZones, 'T'),
    distanceKm: totalKm,
    durationMin: totalMin,
    note: RUN_NOTE,
  }
}

/**
 * 5K 특화 시뮬레이션 — 3km를 5K 레이스 페이스로 달린 뒤, 지친 상태에서 200m R 반복으로 마무리.
 */
function build5kSimulationBlock(ctx: WeekCtx, targetKm: number): QualityBuild {
  const eRange = paceRangeOf(ctx.result, 'E')
  const eMid = midPace(eRange)
  const rRange = paceRangeOf(ctx.result, 'R')
  const rPace = midPace(rRange)
  const racePace = pace5kOf(ctx)
  const racePaceMid = midPace(racePace)
  const wuKm = (WU_MIN * 60) / eMid
  const cdKm = (CD_MIN * 60) / eMid
  const mainKm = 3
  const recSec = 90
  const recKmPer = 0.2 + recoveryKmApprox(recSec, eMid)
  const remaining = Math.max(0.5, targetKm - wuKm - cdKm - mainKm)
  const reps = clampNum(Math.round(remaining / recKmPer), 2, 6)
  const totalKm = round1(wuKm + mainKm + reps * 0.2 + reps * recoveryKmApprox(recSec, eMid) + cdKm)
  const totalMin = Math.round(WU_MIN + (mainKm * racePaceMid) / 60 + reps * ((0.2 * rPace) / 60 + recSec / 60) + CD_MIN)
  return {
    kind: 'interval',
    title: `5K 특화 시뮬레이션: 3km @5K 페이스 + 200m × ${reps}`,
    main: [
      warmupStep(ctx),
      `2️⃣ 본훈련 1부: 3km를 5K 레이스 페이스로 — ${paceDetail(racePace)} · 1회(3km) ${lapRangeText(racePace, 3000)} (${effortHint('I')}, 실제 5K처럼 초반 과속 금지)`,
      `3️⃣ 2부 전환·회복: 3km가 끝나면 쉬지 않고 바로 200m R 반복으로 — 200m R 사이 90초는 완전히 숨을 고르며 걷기·가벼운 조깅으로 회복한 뒤 다음 200m 출발! (R ${paceDetail(rRange)} · 1회 ${lapRangeText(rRange, 200)})`,
      `4️⃣ 피니시: 200m × ${reps} 반복 — ${effortHint('R')}로 지친 다리로 스퍼트, 마지막 200m까지 자세를 유지하며 마무리`,
      cooldownStep(ctx),
      ...glossaryLines(['racePace5k', 'rPace', 'cutdown']),
    ],
    paceText: `5K ${paceDetail(racePace)} → R ${paceDetail(rRange)} ×${reps}`,
    hrText: hrTextFor(ctx.hrZones, 'I'),
    distanceKm: totalKm,
    durationMin: totalMin,
    note: RUN_NOTE,
  }
}

/** 기본 스트라이드 조깅 세션 — 조깅 + 스트라이드(질주) 100m × 6 */
function buildStrideJogSession(ctx: WeekCtx, targetKm: number): QualityBuild {
  const eRange = paceRangeOf(ctx.result, 'E')
  const rRange = paceRangeOf(ctx.result, 'R')
  const eKm = round1(Math.max(4, targetKm - 0.9))
  const dur = Math.round((eKm * eMidOf(ctx)) / 60 / 5) * 5
  return {
    kind: 'speed',
    title: `조깅 ${eKm}km + 스트라이드 100m × 6`,
    main: [
      `1️⃣ 워밍업 겸 조깅: ${dur}분 · E ${paceDetail(eRange)} (${effortHint('E')})로 몸을 풀기`,
      `2️⃣ 스트라이드: 100m × 6 — ${effortHint('R')}로 80~90% 노력도, 폼·회전 중심 (R ${paceDetail(rRange)} · 1회 ${lapRangeText(rRange, 100)} / 전력질주 아님)`,
      '3️⃣ 회복: 스트라이드 사이 90초 — 완전히 숨을 고르며 걷기로 회복한 뒤 다음 스트라이드 출발!',
      '4️⃣ 반복: 총 6회 — 마지막 스트라이드는 80%로 여유 있게 마무리',
      '5️⃣ 쿨다운/마무리: 폼롤러·스트레칭 10분',
      ...glossaryLines(['stride', 'easy']),
    ],
    paceText: `R ${paceDetail(rRange)} · 1회 ${lapRangeText(rRange, 100)}`,
    hrText: hrTextFor(ctx.hrZones, 'E'),
    distanceKm: round1(eKm + 0.6),
    durationMin: dur + 12,
    note: '출발은 제자리 스타트 대신 3~5m 가속 후 탄력 있게. 숨이 차지 않는 선에서. ' + RUN_NOTE,
  }
}

/** 빌드업 조깅 세션 — 3구간으로 페이스를 점점 올린다 */
function buildBuildUpJogSession(ctx: WeekCtx, targetKm: number, titlePrefix = '빌드업 조깅'): QualityBuild {
  const eRange = paceRangeOf(ctx.result, 'E')
  const mRange = paceRangeOf(ctx.result, 'M')
  const eKm = round1(Math.max(5, targetKm - 0.5))
  const third = round1(eKm / 3)
  const dur = Math.round((eKm * eMidOf(ctx)) / 60 / 5) * 5
  return {
    kind: 'tempo',
    title: `${titlePrefix} ${eKm}km (3km마다 페이스 상승)`,
    main: [
      `1️⃣ 워밍업 겸 1구간 ${third}km: E ${paceDetail(eRange)} (${effortHint('E')}) — 대화가 편한 속도로 출발`,
      `2️⃣ 2구간 ${third}km: E 상단 → M ${paceDetail(mRange)} (${effortHint('M')})로 조금씩 끌어올리기`,
      '3️⃣ 회복: 없음 — 구간 사이에 멈추거나 걷지 말고 페이스만 살짝 올려 그대로 이어서 달립니다!',
      `4️⃣ 피니시 3구간 ${round1(eKm - third * 2)}km: M ${fmtPaceRange(mRange)} (${effortHint('M')}) — 4km(10바퀴)마다 10~20초/km씩 올리며 여유 있게 마무리`,
      '5️⃣ 쿨다운: 5분 천천히 조깅으로 속도를 낮추고 폼롤러·스트레칭 10분',
      ...glossaryLines(['buildUp', 'mPace']),
    ],
    paceText: `E ${paceDetail(eRange)} → M ${paceDetail(mRange)}`,
    hrText: hrTextFor(ctx.hrZones, 'M'),
    distanceKm: eKm,
    durationMin: dur,
    note: '후반에 못 밀면 중반 페이스를 유지. 힘듦의 크기를 일정하게 유지합니다. ' + RUN_NOTE,
  }
}

/* ------------------------------------------------------------------ */
/*  단계별 포인트 훈련 만들기                                            */
/* ------------------------------------------------------------------ */

function eMidOf(ctx: WeekCtx): number {
  return midPace(paceRangeOf(ctx.result, 'E'))
}

/* ------------------------------------------------------------------ */
/*  4종목 × 3등급 시그널리스트 포인트 훈련                                */
/* ------------------------------------------------------------------ */

/** 3포인트 요일의 두 번째 품질 세션 — 등급이 높을수록 시간·강도를 조금 올린다 */
function buildSecondQualitySession(ctx: WeekCtx, targetKm: number): QualityBuild {
  const tier = ctx.programTier
  const g = ctx.input.goalDistance
  if (tier === 'elite') {
    return buildContinuousBlock({
      ctx,
      minutes: 20,
      sets: 1,
      key: 'T',
      setRecoveryMin: 0,
      targetKm,
      titleOverride: '20분 템포 지속주 · T 페이스 (두 번째 품질)',
      terms: ['tPace'],
    })
  }
  if (tier === 'competitive') {
    return buildContinuousBlock({
      ctx,
      minutes: 15,
      sets: 1,
      key: 'T',
      setRecoveryMin: 0,
      targetKm,
      titleOverride: '15분 템포 지속주 · T 페이스 (두 번째 품질)',
      terms: ['tPace'],
    })
  }
  if (g === 'full' || g === 'half') {
    return buildContinuousBlock({
      ctx,
      minutes: 15,
      sets: 1,
      key: 'M',
      setRecoveryMin: 0,
      targetKm,
      titleOverride: '15분 지속주 · M 페이스 (두 번째 품질)',
      terms: ['mPace'],
    })
  }
  return buildContinuousBlock({
    ctx,
    minutes: 12,
    sets: 1,
    key: 'T',
    setRecoveryMin: 0,
    targetKm,
    titleOverride: '12분 템포 지속주 · T 페이스 (두 번째 품질)',
    terms: ['tPace'],
  })
}

/** 테이퍼링 주간(레이스 위크 제외) 짧은 자극 — 등급별로 종류를 다르게 */
function buildTaperQualitySession(ctx: WeekCtx, targetKm: number): QualityBuild {
  const tier = ctx.programTier
  const g = ctx.input.goalDistance
  const cycle = ctx.phaseWeek % 2
  if (cycle === 1) {
    if (tier === 'elite') {
      return buildIntervalBlock({
        ctx,
        meters: g === '5k' || g === '10k' ? 400 : 1000,
        key: 'I',
        minReps: 3,
        maxReps: 4,
        recoveryText: 'r 200m 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        targetKm,
        titleSuffix: '테이퍼 자극',
        terms: ['vo2'],
      })
    }
    if (tier === 'competitive') {
      return buildIntervalBlock({
        ctx,
        meters: g === '5k' || g === '10k' ? 200 : 400,
        key: 'R',
        minReps: 4,
        maxReps: 6,
        recoveryText: 'r 200m 걷기·조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        targetKm,
        titleSuffix: '테이퍼 스피드 자극',
        terms: ['rPace'],
      })
    }
    return buildContinuousBlock({
      ctx,
      minutes: 15,
      sets: 1,
      key: 'T',
      setRecoveryMin: 0,
      targetKm,
      titleOverride: '15분 템포 지속주 · T 페이스 (테이퍼)',
      terms: ['tPace'],
    })
  }
  return buildContinuousBlock({
    ctx,
    minutes: tier === 'elite' ? 20 : 15,
    sets: 1,
    key: 'T',
    setRecoveryMin: 0,
    targetKm,
    titleOverride: `${tier === 'elite' ? 20 : 15}분 템포 지속주 · T 페이스 (테이퍼)`,
    terms: ['tPace'],
  })
}

/** 언덕 단계 공통 — 엘리트는 100~150m 짧은 언덕 폭발력 스프린트, 나머지는 200/400m 업힐 */
function buildHillPhaseSession(ctx: WeekCtx, targetKm: number): QualityBuild {
  const tier = ctx.programTier
  const phaseWeek = ctx.phaseWeek
  if (tier === 'elite') {
    const meters = phaseWeek % 2 === 0 ? 150 : 100
    const reps = meters === 150 ? 10 : 12
    return buildIntervalBlock({
      ctx,
      meters,
      key: 'R',
      minReps: reps,
      maxReps: reps,
      recoveryText: '내려와 걷기 120초',
      recoverySecBetween: 120,
      recoveryMeters: meters,
      targetKm,
      kindOverride: 'hills',
      titleSuffix: '짧은 언덕 폭발력 스프린트',
      terms: ['hill', 'rPace'],
      extraMain: ['업힐 스프린트: 노력도 90~95% · 짧고 폭발적으로 · 내리막은 천천히 걸어 회복'],
    })
  }
  const longHill = phaseWeek % 2 === 0
  const meters = longHill ? 400 : 200
  const reps = longHill
    ? clampNum(6 + Math.floor(phaseWeek / 2), 6, 10)
    : clampNum(8 + phaseWeek * 2, 8, 15)
  const recSec = longHill ? 120 : 90
  return buildIntervalBlock({
    ctx,
    meters,
    key: 'I',
    minReps: reps,
    maxReps: reps,
    recoveryText: longHill ? '내려와 가벼운 조깅·걷기 120초' : '내려와 가벼운 조깅·걷기 90초',
    recoverySecBetween: recSec,
    recoveryMeters: meters,
    targetKm,
    kindOverride: 'hills',
    titleSuffix: tier === 'general' ? '기본 업힐' : '업힐 파워',
    terms: ['hill'],
    extraMain: ['업힐 강도: 노력도 85~90% · 평지 환산 I 페이스 감각 (내리막은 가볍게)'],
  })
}

/* ───────────────────────── 5K 시그널리스트 ───────────────────────── */

function build5kQuality(ctx: WeekCtx, phase: PlannerPhaseId, targetKm: number): QualityBuild {
  const tier = ctx.programTier
  const cycle = (ctx.phaseWeek - 1) % 4

  if (tier === 'general') {
    if (phase === 'base') {
      if (cycle === 0) return buildStrideJogSession(ctx, targetKm)
      if (cycle === 1) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 400,
          key: 'T',
          minReps: 4,
          maxReps: 8,
          recoveryText: 'r 200m 걷기·가벼운 조깅 90초',
          recoverySecBetween: 90,
          recoveryMeters: 200,
          titleSuffix: '400m 리듬 반복',
          terms: ['tPace'],
        })
      }
      return buildBuildUpJogSession(ctx, targetKm)
    }
    if (phase === 'endurance') {
      if (cycle % 2 === 0) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1000,
          key: 'I',
          minReps: 3,
          maxReps: 5,
          recoveryText: 'r 200m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 200,
          titleSuffix: '기본 1000m 인터벌',
          terms: ['vo2'],
        })
      }
      return buildContinuousBlock({
        ctx,
        minutes: 15,
        sets: 1,
        key: 'T',
        setRecoveryMin: 0,
        targetKm,
        titleOverride: '15분 연속 템포 · T 페이스',
        terms: ['tPace'],
      })
    }
    if (phase === 'vo2') {
      if (cycle % 2 === 0) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 400,
          key: 'I',
          minReps: 6,
          maxReps: 10,
          recoveryText: 'r 200m 조깅 90초',
          recoverySecBetween: 90,
          recoveryMeters: 200,
          titleSuffix: '400m 반복',
          terms: ['vo2'],
        })
      }
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1000,
        key: 'I',
        minReps: 3,
        maxReps: 5,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '기본 1000m 인터벌',
        terms: ['vo2'],
      })
    }
    // specific
    if (cycle === 1) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 600,
        key: 'I',
        minReps: 4,
        maxReps: 6,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '600m 인터벌',
        terms: ['vo2'],
      })
    }
    if (cycle === 3) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 400,
        key: 'I',
        minReps: 6,
        maxReps: 8,
        recoveryText: 'r 200m 조깅 90초',
        recoverySecBetween: 90,
        recoveryMeters: 200,
        titleSuffix: '400m 인터벌',
        terms: ['vo2'],
      })
    }
    return buildIntervalBlock({
      ctx,
      targetKm,
      meters: 1000,
      key: 'I',
      minReps: 3,
      maxReps: 5,
      recoveryText: 'r 200m 조깅 2분 30초',
      recoverySecBetween: 150,
      recoveryMeters: 300,
      titleSuffix: '5K 기본 인터벌',
      terms: ['vo2'],
    })
  }

  if (tier === 'competitive') {
    if (phase === 'base') {
      if (cycle === 2) return buildBuildUpJogSession(ctx, targetKm)
      if (cycle % 2 === 0) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 200,
          key: 'R',
          minReps: 10,
          maxReps: 16,
          recoveryText: 'r 200m 걷기·가벼운 조깅 90초',
          recoverySecBetween: 90,
          recoveryMeters: 200,
          titleSuffix: '200m R 스피드 반복',
          terms: ['rPace'],
        })
      }
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 400,
        key: 'R',
        minReps: 6,
        maxReps: 10,
        recoveryText: 'r 200m 걷기·가벼운 조깅 120초',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '400m R 스피드 반복',
        terms: ['rPace'],
      })
    }
    if (phase === 'endurance') {
      if (cycle === 1) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1000,
          key: 'T',
          minReps: 5,
          maxReps: 8,
          recoveryText: 'r 200m 60~90초',
          recoverySecBetween: 75,
          recoveryMeters: 200,
          titleSuffix: '크루즈 인터벌 1km',
          terms: ['cruise'],
        })
      }
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1000,
        key: 'I',
        minReps: 4,
        maxReps: 7,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1000m VO₂max',
        terms: ['vo2'],
      })
    }
    if (phase === 'vo2') {
      if (cycle === 1) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 400,
          key: 'I',
          minReps: 8,
          maxReps: 12,
          recoveryText: 'r 100m 60~90초',
          recoverySecBetween: 75,
          recoveryMeters: 100,
          titleSuffix: '400m VO₂max',
          terms: ['vo2'],
        })
      }
      if (cycle === 2) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 200,
          key: 'R',
          minReps: 12,
          maxReps: 20,
          recoveryText: 'r 200m 걷기·가벼운 조깅 90초',
          recoverySecBetween: 90,
          recoveryMeters: 200,
          titleSuffix: '200m R 스피드 반복',
          terms: ['rPace'],
        })
      }
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1000,
        key: 'I',
        minReps: 4,
        maxReps: 7,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1000m VO₂max',
        terms: ['vo2'],
      })
    }
    // specific
    if (cycle === 1) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1000,
        key: 'I',
        minReps: 4,
        maxReps: 6,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1000m VO₂max',
        terms: ['vo2'],
      })
    }
    if (cycle === 3) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 600,
        key: 'I',
        minReps: 5,
        maxReps: 7,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '5K 특화 600m 인터벌',
        terms: ['vo2'],
      })
    }
    return buildLadderBlock({
      ctx,
      targetKm,
      segments: [
        { meters: 1000, key: 'I', pace: pace5kOf(ctx), label: '5K 페이스' },
        { meters: 600, key: 'I', pace: pace5kOf(ctx), label: '5K 페이스' },
        { meters: 400, key: 'R', label: 'R' },
      ],
      minRounds: 1,
      maxRounds: 3,
      recoverySecBetween: 90,
      recoveryText: 'r 200m 조깅 90초',
      title: (rounds) => `5K 레이스 페이스 컷다운 1000→600→400 × ${rounds}세트`,
      kind: 'interval',
      terms: ['cutdown', 'racePace5k', 'rPace'],
    })
  }

  // elite
  if (phase === 'base') {
    if (cycle === 1) return buildBuildUpJogSession(ctx, targetKm)
    if (cycle === 2) return buildStrideJogSession(ctx, targetKm)
    return buildLadderBlock({
      ctx,
      targetKm,
      segments: [
        { meters: 400, key: 'R', label: 'R' },
        { meters: 200, key: 'R', label: 'R' },
      ],
      minRounds: 2,
      maxRounds: 6,
      recoverySecBetween: 120,
      recoveryText: 'r 200m 걷기 120초',
      title: (rounds) => `${rounds}세트 400m + 200m R 콤보`,
      kind: 'speed',
      terms: ['rPace', 'cutdown'],
    })
  }
  if (phase === 'endurance') {
    if (cycle === 1) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1000,
        key: 'I',
        minReps: 4,
        maxReps: 7,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1000m VO₂max',
        terms: ['vo2'],
      })
    }
    if (cycle === 3) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 400,
        key: 'I',
        minReps: 8,
        maxReps: 12,
        recoveryText: 'r 100m 60~90초',
        recoverySecBetween: 75,
        recoveryMeters: 100,
        titleSuffix: '400m VO₂max',
        terms: ['vo2'],
      })
    }
    return buildLadderBlock({
      ctx,
      targetKm,
      segments: [
        { meters: 1200, key: 'I', label: 'I' },
        { meters: 400, key: 'I', pace: paceBetween(ctx, 'I', 'R', 0.45), label: '가속 400m' },
      ],
      minRounds: 2,
      maxRounds: 4,
      recoverySecBetween: 90,
      recoveryText: 'r 200m 조깅 90초',
      title: (rounds) => `${rounds}세트 1200m/400m 교대 VO₂max`,
      kind: 'interval',
      terms: ['vo2', 'cutdown'],
    })
  }
  if (phase === 'vo2') {
    if (cycle === 1) {
      return buildLadderBlock({
        ctx,
        targetKm,
        segments: [
          { meters: 400, key: 'R', label: 'R' },
          { meters: 200, key: 'R', label: 'R' },
        ],
        minRounds: 3,
        maxRounds: 8,
        recoverySecBetween: 120,
        recoveryText: 'r 200m 걷기 120초',
        title: (rounds) => `${rounds}세트 400m + 200m R 콤보`,
        kind: 'speed',
        terms: ['rPace', 'cutdown'],
      })
    }
    if (cycle === 2) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1000,
        key: 'I',
        minReps: 5,
        maxReps: 8,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1000m VO₂max',
        terms: ['vo2'],
      })
    }
    return buildLadderBlock({
      ctx,
      targetKm,
      segments: [
        { meters: 1200, key: 'I', label: 'I' },
        { meters: 400, key: 'I', pace: paceBetween(ctx, 'I', 'R', 0.45), label: '가속 400m' },
      ],
      minRounds: 2,
      maxRounds: 4,
      recoverySecBetween: 90,
      recoveryText: 'r 200m 조깅 90초',
      title: (rounds) => `${rounds}세트 1200m/400m 교대 VO₂max`,
      kind: 'interval',
      terms: ['vo2', 'cutdown'],
    })
  }
  // specific elite
  if (cycle === 1) {
    return buildLadderBlock({
      ctx,
      targetKm,
      segments: [
        { meters: 1000, key: 'I', pace: pace5kOf(ctx), label: '5K 페이스' },
        { meters: 600, key: 'I', pace: pace5kOf(ctx), label: '5K 페이스' },
        { meters: 400, key: 'R', label: 'R' },
      ],
      minRounds: 1,
      maxRounds: 3,
      recoverySecBetween: 90,
      recoveryText: 'r 200m 조깅 90초',
      title: (rounds) => `5K 레이스 페이스 컷다운 1000→600→400 × ${rounds}세트`,
      kind: 'interval',
      terms: ['cutdown', 'racePace5k', 'rPace'],
    })
  }
  if (cycle === 3) {
    return buildLadderBlock({
      ctx,
      targetKm,
      segments: [
        { meters: 1200, key: 'I', label: 'I' },
        { meters: 400, key: 'I', pace: paceBetween(ctx, 'I', 'R', 0.45), label: '가속 400m' },
      ],
      minRounds: 2,
      maxRounds: 4,
      recoverySecBetween: 90,
      recoveryText: 'r 200m 조깅 90초',
      title: (rounds) => `${rounds}세트 1200m/400m 교대 VO₂max`,
      kind: 'interval',
      terms: ['vo2', 'cutdown'],
    })
  }
  return build5kSimulationBlock(ctx, targetKm)
}

/* ───────────────────────── 10K 시그널리스트 ───────────────────────── */

function build10kQuality(ctx: WeekCtx, phase: PlannerPhaseId, targetKm: number): QualityBuild {
  const tier = ctx.programTier
  const cycle = (ctx.phaseWeek - 1) % 4

  if (tier === 'general') {
    if (phase === 'base') {
      if (cycle === 1) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1600,
          key: 'T',
          minReps: 3,
          maxReps: 4,
          recoveryText: 'r 200m 조깅 60~90초',
          recoverySecBetween: 75,
          recoveryMeters: 200,
          titleSuffix: '크루즈 인터벌 1.6km',
          terms: ['cruise'],
        })
      }
      if (cycle === 3) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 2000,
          key: 'T',
          minReps: 3,
          maxReps: 4,
          recoveryText: 'r 400m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 400,
          titleSuffix: '크루즈 인터벌 2km',
          terms: ['cruise'],
        })
      }
      return buildBuildUpJogSession(ctx, targetKm)
    }
    if (phase === 'endurance') {
      if (cycle === 0) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1600,
          key: 'T',
          minReps: 4,
          maxReps: 6,
          recoveryText: 'r 200m 조깅 60~90초',
          recoverySecBetween: 75,
          recoveryMeters: 200,
          titleSuffix: '크루즈 인터벌 1.6km',
          terms: ['cruise'],
        })
      }
      if (cycle === 1) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1000,
          key: 'I',
          minReps: 4,
          maxReps: 5,
          recoveryText: 'r 200m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 200,
          titleSuffix: '1000m 기본 인터벌',
          terms: ['vo2'],
        })
      }
      if (cycle === 2) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 2000,
          key: 'T',
          minReps: 3,
          maxReps: 4,
          recoveryText: 'r 400m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 400,
          titleSuffix: '크루즈 인터벌 2km',
          terms: ['cruise'],
        })
      }
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 800,
        key: 'I',
        minReps: 5,
        maxReps: 6,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '800m 기본 인터벌',
        terms: ['vo2'],
      })
    }
    if (phase === 'vo2') {
      const meters = cycle === 0 ? 800 : 400
      if (cycle === 0) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 800,
          key: 'I',
          minReps: 5,
          maxReps: 7,
          recoveryText: 'r 200m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 200,
          titleSuffix: '800m 기본 인터벌',
          terms: ['vo2'],
        })
      }
      if (cycle === 2) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 400,
          key: 'I',
          minReps: 8,
          maxReps: 10,
          recoveryText: 'r 200m 조깅 90초',
          recoverySecBetween: 90,
          recoveryMeters: 200,
          titleSuffix: '400m 기본 인터벌',
          terms: ['vo2'],
        })
      }
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: meters === 400 ? 1000 : 1000,
        key: 'I',
        minReps: 4,
        maxReps: 6,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1000m 기본 인터벌',
        terms: ['vo2'],
      })
    }
    // specific
    if (cycle === 0) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 2000,
        key: 'T',
        minReps: 3,
        maxReps: 4,
        recoveryText: 'r 400m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 400,
        titleSuffix: '크루즈 인터벌 2km',
        terms: ['cruise'],
      })
    }
    if (cycle === 2) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 800,
        key: 'I',
        minReps: 5,
        maxReps: 6,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '800m 기본 인터벌',
        terms: ['vo2'],
      })
    }
    return buildIntervalBlock({
      ctx,
      targetKm,
      meters: 1000,
      key: 'I',
      minReps: 4,
      maxReps: 6,
      recoveryText: 'r 200m 조깅 2분',
      recoverySecBetween: 120,
      recoveryMeters: 200,
      titleSuffix: '1000m 기본 인터벌',
      terms: ['vo2'],
    })
  }

  if (tier === 'competitive') {
    if (phase === 'base') {
      if (cycle === 1) {
        return buildFartlekBlock({
          ctx,
          targetKm,
          fastMin: 1,
          easyMin: 1,
          fastKey: 'I',
          minRounds: 5,
          maxRounds: 12,
          title: '파르트렉 1분 빠름 / 1분 회복',
          kind: 'interval',
          terms: ['fartlek', 'vo2'],
        })
      }
      if (cycle === 2) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1600,
          key: 'T',
          minReps: 3,
          maxReps: 4,
          recoveryText: 'r 200m 조깅 60~90초',
          recoverySecBetween: 75,
          recoveryMeters: 200,
          titleSuffix: '크루즈 인터벌 1.6km',
          terms: ['cruise'],
        })
      }
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 200,
        key: 'R',
        minReps: 12,
        maxReps: 20,
        recoveryText: 'r 200m 걷기·가벼운 조깅 90초',
        recoverySecBetween: 90,
        recoveryMeters: 200,
        titleSuffix: '200m R 스피드 반복',
        terms: ['rPace'],
      })
    }
    if (phase === 'endurance') {
      if (cycle === 0) {
        return buildFartlekBlock({
          ctx,
          targetKm,
          fastMin: 3,
          easyMin: 1,
          fastKey: 'I',
          minRounds: 3,
          maxRounds: 6,
          title: '파르트렉 3분 빠름 / 1분 회복',
          kind: 'interval',
          terms: ['fartlek', 'vo2'],
        })
      }
      if (cycle === 1) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 2000,
          key: 'T',
          minReps: 3,
          maxReps: 4,
          recoveryText: 'r 400m 조깅 2~3분',
          recoverySecBetween: 150,
          recoveryMeters: 400,
          titleSuffix: '크루즈 인터벌 2km',
          terms: ['cruise'],
        })
      }
      if (cycle === 2) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1200,
          key: 'I',
          minReps: 4,
          maxReps: 5,
          recoveryText: 'r 200m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 200,
          titleSuffix: '1200m VO₂max',
          terms: ['vo2'],
        })
      }
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1000,
        key: 'I',
        minReps: 4,
        maxReps: 6,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1000m VO₂max',
        terms: ['vo2'],
      })
    }
    if (phase === 'vo2') {
      if (cycle === 0) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1000,
          key: 'I',
          minReps: 5,
          maxReps: 7,
          recoveryText: 'r 200m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 200,
          titleSuffix: '1000m VO₂max',
          terms: ['vo2'],
        })
      }
      if (cycle === 1) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1200,
          key: 'I',
          minReps: 4,
          maxReps: 5,
          recoveryText: 'r 200m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 200,
          titleSuffix: '1200m VO₂max',
          terms: ['vo2'],
        })
      }
      if (cycle === 2) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 200,
          key: 'R',
          minReps: 12,
          maxReps: 20,
          recoveryText: 'r 200m 걷기·가벼운 조깅 90초',
          recoverySecBetween: 90,
          recoveryMeters: 200,
          titleSuffix: '200m R 스피드 반복',
          terms: ['rPace'],
        })
      }
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1000,
        key: 'I',
        minReps: 5,
        maxReps: 7,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1000m VO₂max',
        terms: ['vo2'],
      })
    }
    // specific competitive
    if (cycle === 0) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 2000,
        key: 'T',
        minReps: 3,
        maxReps: 4,
        recoveryText: 'r 400m 조깅 2~3분',
        recoverySecBetween: 150,
        recoveryMeters: 400,
        titleSuffix: '크루즈 인터벌 2km',
        terms: ['cruise'],
      })
    }
    if (cycle === 1) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1200,
        key: 'I',
        minReps: 4,
        maxReps: 5,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1200m VO₂max',
        terms: ['vo2'],
      })
    }
    if (cycle === 2) {
      return buildFartlekBlock({
        ctx,
        targetKm,
        fastMin: 3,
        easyMin: 1,
        fastKey: 'I',
        minRounds: 3,
        maxRounds: 6,
        title: '파르트렉 3분 빠름 / 1분 회복',
        kind: 'interval',
        terms: ['fartlek', 'vo2'],
      })
    }
    return buildIntervalBlock({
      ctx,
      targetKm,
      meters: 1000,
      key: 'I',
      minReps: 4,
      maxReps: 6,
      recoveryText: 'r 200m 조깅 2분',
      recoverySecBetween: 120,
      recoveryMeters: 200,
      titleSuffix: '1000m VO₂max',
      terms: ['vo2'],
    })
  }

  // elite 10K
  if (phase === 'base') {
    if (cycle === 1) return buildBuildUpJogSession(ctx, targetKm)
    return buildIntervalBlock({
      ctx,
      targetKm,
      meters: 2000,
      key: 'T',
      minReps: 3,
      maxReps: 5,
      recoveryText: 'r 400m 조깅 2분',
      recoverySecBetween: 120,
      recoveryMeters: 400,
      titleSuffix: '크루즈 인터벌 2km',
      terms: ['cruise'],
    })
  }
  if (phase === 'endurance') {
    if (cycle === 1 || cycle === 3) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 2000,
        key: 'T',
        minReps: 4,
        maxReps: 5,
        recoveryText: 'r 400m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 400,
        titleSuffix: '크루즈 인터벌 2km',
        terms: ['cruise'],
      })
    }
    return buildThresholdFinishBlock({
      ctx,
      targetKm,
      repMeters: 3000,
      minReps: 2,
      maxReps: 3,
      finishMeters: 1000,
      finishPace: pace10kOf(ctx),
      finishLabel: '10K 페이스',
      terms: ['cruise', 'cutdown'],
    })
  }
  if (phase === 'vo2') {
    if (cycle === 0 || cycle === 3) {
      return buildLadderBlock({
        ctx,
        targetKm,
        segments: [
          { meters: 1600, key: 'I', label: 'I' },
          { meters: 400, key: 'R', label: 'R' },
        ],
        minRounds: 2,
        maxRounds: 4,
        recoverySecBetween: 120,
        recoveryText: 'r 200m 조깅 2분',
        title: (rounds) => `1600m I + 400m R 라스트 스퍼트 × ${rounds}세트`,
        kind: 'interval',
        terms: ['vo2', 'rPace'],
      })
    }
    if (cycle === 1) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1200,
        key: 'I',
        minReps: 4,
        maxReps: 6,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1200m VO₂max',
        terms: ['vo2'],
      })
    }
    return buildFartlekBlock({
      ctx,
      targetKm,
      fastMin: 3,
      easyMin: 1,
      fastKey: 'I',
      minRounds: 4,
      maxRounds: 7,
      title: '모노 파르트렉 3분 빠름 / 1분 회복',
      kind: 'interval',
      terms: ['monoFartlek', 'fartlek', 'vo2'],
    })
  }
  // specific elite 10K
  if (cycle === 0) {
    return buildProgressiveTempoBlock({
      ctx,
      targetKm,
      minWorkKm: 4,
      maxWorkKm: 10,
      stages: [
        { label: '1단계 T', share: 0.5, key: 'T' },
        { label: '2단계 T 상단', share: 0.3, key: 'T', pace: paceBetween(ctx, 'T', 'I', 0.18) },
        { label: '3단계 10K 페이스', share: 0.2, key: 'T', pace: pace10kOf(ctx) },
      ],
      titlePrefix: '프로그레시브 10K 특화 템포',
      kind: 'threshold',
      terms: ['progressiveTempo', 'tPace'],
    })
  }
  if (cycle === 1) {
    return buildFartlekBlock({
      ctx,
      targetKm,
      fastMin: 3,
      easyMin: 1,
      fastKey: 'I',
      minRounds: 4,
      maxRounds: 7,
      title: '모노 파르트렉 3분 빠름 / 1분 회복',
      kind: 'interval',
      terms: ['monoFartlek', 'fartlek', 'vo2'],
    })
  }
  if (cycle === 2) {
    return buildThresholdFinishBlock({
      ctx,
      targetKm,
      repMeters: 3000,
      minReps: 3,
      maxReps: 3,
      finishMeters: 1000,
      finishPace: pace10kOf(ctx),
      finishLabel: '10K 페이스',
      terms: ['cruise', 'cutdown'],
    })
  }
  return buildLadderBlock({
    ctx,
    targetKm,
    segments: [
      { meters: 1600, key: 'I', label: 'I' },
      { meters: 400, key: 'R', label: 'R' },
    ],
    minRounds: 2,
    maxRounds: 4,
    recoverySecBetween: 120,
    recoveryText: 'r 200m 조깅 2분',
    title: (rounds) => `1600m I + 400m R 라스트 스퍼트 × ${rounds}세트`,
    kind: 'interval',
    terms: ['vo2', 'rPace'],
  })
}

/* ───────────────────────── 하프 시그널리스트 ───────────────────────── */

function buildHalfQuality(ctx: WeekCtx, phase: PlannerPhaseId, targetKm: number): QualityBuild {
  const tier = ctx.programTier
  const cycle = (ctx.phaseWeek - 1) % 4

  if (tier === 'general') {
    if (phase === 'base') {
      if (cycle === 0 || cycle === 2) return buildBuildUpJogSession(ctx, targetKm)
      return buildContinuousBlock({
        ctx,
        minutes: 15,
        sets: 1,
        key: 'T',
        setRecoveryMin: 0,
        targetKm,
        titleOverride: '15분 연속 템포 · T 페이스',
        terms: ['tPace'],
      })
    }
    if (phase === 'endurance') {
      if (cycle === 0) {
        return buildContinuousBlock({
          ctx,
          minutes: 20,
          sets: 1,
          key: 'T',
          setRecoveryMin: 0,
          targetKm,
          titleOverride: '20분 연속 템포 · T 페이스',
          terms: ['tPace'],
        })
      }
      if (cycle === 1) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1600,
          key: 'T',
          minReps: 4,
          maxReps: 6,
          recoveryText: 'r 200m 조깅 60~90초',
          recoverySecBetween: 75,
          recoveryMeters: 200,
          titleSuffix: '크루즈 인터벌 1.6km',
          terms: ['cruise'],
        })
      }
      if (cycle === 2) {
        return buildContinuousBlock({
          ctx,
          minutes: 25,
          sets: 1,
          key: 'T',
          setRecoveryMin: 0,
          targetKm,
          titleOverride: '25분 연속 템포 · T 페이스',
          terms: ['tPace'],
        })
      }
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 2000,
        key: 'T',
        minReps: 3,
        maxReps: 4,
        recoveryText: 'r 400m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 400,
        titleSuffix: '크루즈 인터벌 2km',
        terms: ['cruise'],
      })
    }
    if (phase === 'vo2') {
      if (cycle === 1 || cycle === 3) {
        return buildContinuousBlock({
          ctx,
          minutes: 15,
          sets: 1,
          key: 'T',
          setRecoveryMin: 0,
          targetKm,
          titleOverride: '15분 연속 템포 · T 페이스',
          terms: ['tPace'],
        })
      }
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1000,
        key: 'I',
        minReps: 4,
        maxReps: 5,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1000m 인터벌',
        terms: ['vo2'],
      })
    }
    // specific general
    if (cycle === 1) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 2000,
        key: 'T',
        minReps: 3,
        maxReps: 4,
        recoveryText: 'r 400m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 400,
        titleSuffix: '크루즈 인터벌 2km',
        terms: ['cruise'],
      })
    }
    if (cycle === 3) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1000,
        key: 'I',
        minReps: 4,
        maxReps: 5,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1000m 인터벌',
        terms: ['vo2'],
      })
    }
    return buildContinuousBlock({
      ctx,
      minutes: cycle === 0 ? 25 : 20,
      sets: 1,
      key: 'T',
      setRecoveryMin: 0,
      targetKm,
      titleOverride: `${cycle === 0 ? 25 : 20}분 연속 템포 · T 페이스`,
      terms: ['tPace'],
    })
  }

  if (tier === 'competitive') {
    if (phase === 'base') {
      if (cycle === 1 || cycle === 3) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 2000,
          key: 'T',
          minReps: 3,
          maxReps: 4,
          recoveryText: 'r 400m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 400,
          titleSuffix: '크루즈 인터벌 2km',
          terms: ['cruise'],
        })
      }
      return buildBuildUpJogSession(ctx, targetKm)
    }
    if (phase === 'endurance') {
      if (cycle === 1) {
        return buildProgressiveTempoBlock({
          ctx,
          targetKm,
          minWorkKm: 3.5,
          maxWorkKm: 9,
          stages: [
            { label: '전반 T', share: 0.5, key: 'T' },
            { label: '중반 T 상단', share: 0.3, key: 'T', pace: paceBetween(ctx, 'T', 'I', 0.15) },
            { label: '후반 10K 페이스', share: 0.2, key: 'T', pace: pace10kOf(ctx) },
          ],
          titlePrefix: '프로그레시브 템포',
          kind: 'threshold',
          terms: ['progressiveTempo', 'tPace'],
        })
      }
      if (cycle === 2) {
        return buildHillTempoBrickBlock({
          ctx,
          targetKm,
          hillMeters: 200,
          hillReps: 4,
          minTempoMin: 10,
          maxTempoMin: 20,
        })
      }
      if (cycle === 3) {
        return buildLadderBlock({
          ctx,
          targetKm,
          segments: [{ meters: 3000, key: 'T', label: 'T' }],
          minRounds: 2,
          maxRounds: 3,
          recoverySecBetween: 120,
          recoveryText: 'r 400m 조깅 2분',
          title: (rounds) => `크루즈 인터벌 3km × ${rounds}세트`,
          kind: 'threshold',
          terms: ['cruise'],
        })
      }
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 2000,
        key: 'T',
        minReps: 3,
        maxReps: 4,
        recoveryText: 'r 400m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 400,
        titleSuffix: '크루즈 인터벌 2km',
        terms: ['cruise'],
      })
    }
    if (phase === 'vo2') {
      if (cycle === 0) {
        return buildProgressiveTempoBlock({
          ctx,
          targetKm,
          minWorkKm: 3.5,
          maxWorkKm: 9,
          stages: [
            { label: '전반 T', share: 0.5, key: 'T' },
            { label: '중반 T 상단', share: 0.3, key: 'T', pace: paceBetween(ctx, 'T', 'I', 0.15) },
            { label: '후반 10K 페이스', share: 0.2, key: 'T', pace: pace10kOf(ctx) },
          ],
          titlePrefix: '프로그레시브 템포',
          kind: 'threshold',
          terms: ['progressiveTempo', 'tPace'],
        })
      }
      if (cycle === 1 || cycle === 3) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1000,
          key: 'I',
          minReps: 5,
          maxReps: 6,
          recoveryText: 'r 200m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 200,
          titleSuffix: '1000m VO₂max',
          terms: ['vo2'],
        })
      }
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 2000,
        key: 'T',
        minReps: 3,
        maxReps: 4,
        recoveryText: 'r 400m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 400,
        titleSuffix: '크루즈 인터벌 2km',
        terms: ['cruise'],
      })
    }
    // specific competitive half
    if (cycle === 1) {
      return buildProgressiveTempoBlock({
        ctx,
        targetKm,
        minWorkKm: 4,
        maxWorkKm: 10,
        stages: [
          { label: '전반 T', share: 0.5, key: 'T' },
          { label: '중반 T 상단', share: 0.3, key: 'T', pace: paceBetween(ctx, 'T', 'I', 0.15) },
          { label: '후반 10K 페이스', share: 0.2, key: 'T', pace: pace10kOf(ctx) },
        ],
        titlePrefix: '프로그레시브 템포',
        kind: 'threshold',
        terms: ['progressiveTempo', 'tPace'],
      })
    }
    if (cycle === 3) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1000,
        key: 'I',
        minReps: 5,
        maxReps: 6,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1000m VO₂max',
        terms: ['vo2'],
      })
    }
    return buildLadderBlock({
      ctx,
      targetKm,
      segments: [{ meters: 3000, key: 'T', label: 'T' }],
      minRounds: 2,
      maxRounds: 3,
      recoverySecBetween: 120,
      recoveryText: 'r 400m 조깅 2분',
      title: (rounds) => `크루즈 인터벌 3km × ${rounds}세트`,
      kind: 'threshold',
      terms: ['cruise'],
    })
  }

  // elite half
  if (phase === 'base') {
    if (cycle === 0) return buildBuildUpJogSession(ctx, targetKm)
    return buildIntervalBlock({
      ctx,
      targetKm,
      meters: 2000,
      key: 'T',
      minReps: 3,
      maxReps: 5,
      recoveryText: 'r 400m 조깅 2분',
      recoverySecBetween: 120,
      recoveryMeters: 400,
      titleSuffix: '크루즈 인터벌 2km',
      terms: ['cruise'],
    })
  }
  if (phase === 'endurance' || phase === 'vo2') {
    if (cycle === 0 || cycle === 3) {
      return buildAlternationBlock({
        ctx,
        targetKm,
        units: [
          { km: 1, key: 'M', label: 'M 페이스' },
          { km: 1, key: 'T', label: 'T 페이스' },
        ],
        minRounds: 4,
        maxRounds: 8,
        title: '카노바식 얼터네이션 M↔T 변속',
        kind: 'threshold',
        terms: ['canova', 'mPace', 'tPace'],
        hrKey: 'T',
      })
    }
    return buildAlternationBlock({
      ctx,
      targetKm,
      units: [
        { km: 1, key: 'T', pace: paceHalfOf(ctx), label: 'HM 페이스' },
        { km: 1, key: 'T', pace: pace10kOf(ctx), label: '10K 페이스' },
      ],
      minRounds: 4,
      maxRounds: 8,
      title: '10K ↔ HM 페이스 전환 변속',
      kind: 'threshold',
      terms: ['racePaceHM', 'progressiveTempo'],
      hrKey: 'T',
    })
  }
  // specific elite half
  if (cycle === 1) {
    return buildAlternationBlock({
      ctx,
      targetKm,
      units: [
        { km: 1, key: 'M', label: 'M 페이스' },
        { km: 1, key: 'T', label: 'T 페이스' },
      ],
      minRounds: 5,
      maxRounds: 8,
      title: '카노바식 얼터네이션 M↔T 변속',
      kind: 'threshold',
      terms: ['canova', 'mPace', 'tPace'],
      hrKey: 'T',
    })
  }
  if (cycle === 3) {
    return buildAlternationBlock({
      ctx,
      targetKm,
      units: [
        { km: 1, key: 'T', pace: paceHalfOf(ctx), label: 'HM 페이스' },
        { km: 1, key: 'T', pace: pace10kOf(ctx), label: '10K 페이스' },
      ],
      minRounds: 4,
      maxRounds: 8,
      title: '10K ↔ HM 페이스 전환 변속',
      kind: 'threshold',
      terms: ['racePaceHM', 'progressiveTempo'],
      hrKey: 'T',
    })
  }
  return buildLadderBlock({
    ctx,
    targetKm,
    segments: [{ meters: 5000, key: 'T', pace: paceHalfOf(ctx), label: 'HM 페이스' }],
    minRounds: 1,
    maxRounds: 2,
    recoverySecBetween: 150,
    recoveryText: 'r 2~3분 조깅',
    title: (rounds) => `${rounds}×5K HM 페이스 특화 블록`,
    kind: 'threshold',
    terms: ['racePaceHM', 'cruise'],
    hrKey: 'T',
  })
}

/* ───────────────────────── 풀 시그널리스트 ───────────────────────── */

function buildFullQuality(ctx: WeekCtx, phase: PlannerPhaseId, targetKm: number): QualityBuild {
  const tier = ctx.programTier
  const cycle = (ctx.phaseWeek - 1) % 4

  if (tier === 'general') {
    if (phase === 'base') {
      if (cycle === 1) return buildStrideJogSession(ctx, targetKm)
      return buildBuildUpJogSession(ctx, targetKm)
    }
    if (phase === 'endurance') {
      if (cycle === 1) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1600,
          key: 'T',
          minReps: 3,
          maxReps: 5,
          recoveryText: 'r 200m 조깅 60~90초',
          recoverySecBetween: 75,
          recoveryMeters: 200,
          titleSuffix: '크루즈 인터벌 1.6km',
          terms: ['cruise'],
        })
      }
      if (cycle === 3) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1000,
          key: 'I',
          minReps: 3,
          maxReps: 5,
          recoveryText: 'r 200m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 200,
          titleSuffix: '1000m 인터벌',
          terms: ['vo2'],
        })
      }
      return buildContinuousBlock({
        ctx,
        minutes: cycle === 0 ? 25 : 30,
        sets: 1,
        key: 'M',
        setRecoveryMin: 0,
        targetKm,
        titleOverride: `M 페이스 블록 ${cycle === 0 ? 25 : 30}분 지속주 · 템포`,
        terms: ['mPace'],
      })
    }
    if (phase === 'vo2') {
      if (cycle === 0 || cycle === 2) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: cycle === 0 ? 1000 : 800,
          key: 'I',
          minReps: 4,
          maxReps: 5,
          recoveryText: 'r 200m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 200,
          titleSuffix: cycle === 0 ? '1000m 인터벌' : '800m 인터벌',
          terms: ['vo2'],
        })
      }
      if (cycle === 1) {
        return buildContinuousBlock({
          ctx,
          minutes: 20,
          sets: 1,
          key: 'M',
          setRecoveryMin: 0,
          targetKm,
          titleOverride: 'M 페이스 블록 20분 지속주 · 템포',
          terms: ['mPace'],
        })
      }
      return buildContinuousBlock({
        ctx,
        minutes: 15,
        sets: 1,
        key: 'T',
        setRecoveryMin: 0,
        targetKm,
        titleOverride: '15분 템포 지속주 · T 페이스',
        terms: ['tPace'],
      })
    }
    // specific general
    if (cycle === 1) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 2000,
        key: 'T',
        minReps: 3,
        maxReps: 4,
        recoveryText: 'r 400m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 400,
        titleSuffix: '크루즈 인터벌 2km',
        terms: ['cruise'],
      })
    }
    if (cycle === 3) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1000,
        key: 'I',
        minReps: 4,
        maxReps: 5,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1000m 인터벌',
        terms: ['vo2'],
      })
    }
    return buildContinuousBlock({
      ctx,
      minutes: cycle === 0 ? 25 : 30,
      sets: 1,
      key: 'M',
      setRecoveryMin: 0,
      targetKm,
      titleOverride: `M 페이스 블록 ${cycle === 0 ? 25 : 30}분 지속주 · 템포`,
      terms: ['mPace'],
    })
  }

  if (tier === 'competitive') {
    if (phase === 'base') {
      if (cycle === 0) return buildStrideJogSession(ctx, targetKm)
      if (cycle === 1) {
        return buildContinuousBlock({
          ctx,
          minutes: 20,
          sets: 1,
          key: 'M',
          setRecoveryMin: 0,
          targetKm,
          titleOverride: 'M 페이스 지속주 20분 · 템포',
          terms: ['mPace'],
        })
      }
      return buildBuildUpJogSession(ctx, targetKm)
    }
    if (phase === 'endurance') {
      if (cycle === 1) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 2000,
          key: 'T',
          minReps: 3,
          maxReps: 4,
          recoveryText: 'r 400m 조깅 2~3분',
          recoverySecBetween: 150,
          recoveryMeters: 400,
          titleSuffix: '크루즈 인터벌 2km',
          terms: ['cruise'],
        })
      }
      if (cycle === 3) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1000,
          key: 'I',
          minReps: 4,
          maxReps: 5,
          recoveryText: 'r 200m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 200,
          titleSuffix: '1000m VO₂max',
          terms: ['vo2'],
        })
      }
      return buildContinuousBlock({
        ctx,
        minutes: 30,
        sets: 1,
        key: 'M',
        setRecoveryMin: 0,
        targetKm,
        titleOverride: 'M 페이스 지속주 30분 · 템포',
        terms: ['mPace'],
      })
    }
    if (phase === 'vo2') {
      if (cycle === 0 || cycle === 2) {
        return buildIntervalBlock({
          ctx,
          targetKm,
          meters: 1000,
          key: 'I',
          minReps: 5,
          maxReps: 6,
          recoveryText: 'r 200m 조깅 2분',
          recoverySecBetween: 120,
          recoveryMeters: 200,
          titleSuffix: '1000m VO₂max',
          terms: ['vo2'],
        })
      }
      return buildContinuousBlock({
        ctx,
        minutes: cycle === 1 ? 20 : 25,
        sets: 1,
        key: 'M',
        setRecoveryMin: 0,
        targetKm,
        titleOverride: `M 페이스 지속주 ${cycle === 1 ? 20 : 25}분 · 템포`,
        terms: ['mPace'],
      })
    }
    // specific competitive full
    if (cycle === 1) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 2000,
        key: 'T',
        minReps: 3,
        maxReps: 4,
        recoveryText: 'r 400m 조깅 2~3분',
        recoverySecBetween: 150,
        recoveryMeters: 400,
        titleSuffix: '크루즈 인터벌 2km',
        terms: ['cruise'],
      })
    }
    if (cycle === 3) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 1000,
        key: 'I',
        minReps: 4,
        maxReps: 6,
        recoveryText: 'r 200m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        titleSuffix: '1000m VO₂max',
        terms: ['vo2'],
      })
    }
    if (cycle === 2) {
      return buildContinuousBlock({
        ctx,
        minutes: 30,
        sets: 1,
        key: 'M',
        setRecoveryMin: 0,
        targetKm,
        titleOverride: 'M 페이스 지속주 30분 · 템포',
        terms: ['mPace'],
      })
    }
    return buildContinuousBlock({
      ctx,
      minutes: 20,
      sets: 2,
      key: 'M',
      setRecoveryMin: 4,
      targetKm,
      terms: ['mPace'],
    })
  }

  // elite full
  if (phase === 'base') {
    if (cycle === 1) {
      return buildIntervalBlock({
        ctx,
        targetKm,
        meters: 2000,
        key: 'T',
        minReps: 3,
        maxReps: 5,
        recoveryText: 'r 400m 조깅 2분',
        recoverySecBetween: 120,
        recoveryMeters: 400,
        titleSuffix: '크루즈 인터벌 2km',
        terms: ['cruise'],
      })
    }
    if (cycle === 2) {
      return buildAlternationBlock({
        ctx,
        targetKm,
        units: [
          { km: 1, key: 'M', label: 'M 페이스' },
          { km: 1, key: 'T', label: 'T 페이스' },
        ],
        minRounds: 2,
        maxRounds: 4,
        title: '카노바식 얼터네이션 M↔T 변속',
        kind: 'threshold',
        terms: ['canova', 'mPace', 'tPace'],
        hrKey: 'T',
      })
    }
    return buildContinuousBlock({
      ctx,
      minutes: 30,
      sets: 1,
      key: 'M',
      setRecoveryMin: 0,
      targetKm,
      titleOverride: 'M 페이스 지속주 30분 · 템포',
      terms: ['mPace'],
    })
  }
  if (phase === 'endurance' || phase === 'vo2') {
    if (cycle === 0 || cycle === 2) {
      return buildAlternationBlock({
        ctx,
        targetKm,
        units: [
          { km: 1, key: 'M', label: 'M 페이스' },
          { km: 1, key: 'T', label: 'T 페이스' },
        ],
        minRounds: 4,
        maxRounds: 8,
        title: '카노바식 얼터네이션 M↔T 변속',
        kind: 'threshold',
        terms: ['canova', 'mPace', 'tPace'],
        hrKey: 'T',
      })
    }
    if (cycle === 1) {
      return buildLadderBlock({
        ctx,
        targetKm,
        segments: [{ meters: 3000, key: 'T', label: 'T' }],
        minRounds: 2,
        maxRounds: 3,
        recoverySecBetween: 120,
        recoveryText: 'r 400m 조깅 2분',
        title: (rounds) => `크루즈 인터벌 3km × ${rounds}세트`,
        kind: 'threshold',
        terms: ['cruise'],
      })
    }
    return buildIntervalBlock({
      ctx,
      targetKm,
      meters: 1000,
      key: 'I',
      minReps: 5,
      maxReps: 6,
      recoveryText: 'r 200m 조깅 2분',
      recoverySecBetween: 120,
      recoveryMeters: 200,
      titleSuffix: '1000m VO₂max',
      terms: ['vo2'],
    })
  }
  // specific elite full
  if (cycle === 0 || cycle === 2) {
    return buildAlternationBlock({
      ctx,
      targetKm,
      units: [
        { km: 1, key: 'M', label: 'M 페이스' },
        { km: 1, key: 'T', label: 'T 페이스' },
      ],
      minRounds: 5,
      maxRounds: 8,
      title: '카노바식 얼터네이션 M↔T 변속',
      kind: 'threshold',
      terms: ['canova', 'mPace', 'tPace'],
      hrKey: 'T',
    })
  }
  if (cycle === 1) {
    return buildLadderBlock({
      ctx,
      targetKm,
      segments: [{ meters: 3000, key: 'T', label: 'T' }],
      minRounds: 2,
      maxRounds: 3,
      recoverySecBetween: 120,
      recoveryText: 'r 400m 조깅 2분',
      title: (rounds) => `크루즈 인터벌 3km × ${rounds}세트`,
      kind: 'threshold',
      terms: ['cruise'],
    })
  }
  return buildContinuousBlock({
    ctx,
    minutes: 25,
    sets: 2,
    key: 'M',
    setRecoveryMin: 4,
    targetKm,
    terms: ['mPace'],
  })
}

function buildQualitySession(ctx: WeekCtx, slot: 1 | 2, targetKm: number): QualityBuild {
  const { phase, input } = ctx
  const g = input.goalDistance

  // 3포인트 요일의 두 번째 품질
  if (slot === 2) return buildSecondQualitySession(ctx, targetKm)

  // 테이퍼링(레이스 위크 외)
  if (phase === 'taper') return buildTaperQualitySession(ctx, targetKm)

  // 언덕 단계 — 등급별 언덕 자극
  if (phase === 'hills') return buildHillPhaseSession(ctx, targetKm)

  if (g === '5k') return build5kQuality(ctx, phase, targetKm)
  if (g === '10k') return build10kQuality(ctx, phase, targetKm)
  if (g === 'half') return buildHalfQuality(ctx, phase, targetKm)
  return buildFullQuality(ctx, phase, targetKm)
}

/* ------------------------------------------------------------------ */
/*  장거리 · 이지런 · 휴식                                              */
/* ------------------------------------------------------------------ */

const LONG_SHARE: Record<PlannerGoalDistance, Record<PlannerPhaseId, number>> = {
  full: { base: 0.3, hills: 0.3, endurance: 0.36, vo2: 0.34, specific: 0.4, taper: 0.36 },
  half: { base: 0.32, hills: 0.32, endurance: 0.36, vo2: 0.34, specific: 0.38, taper: 0.36 },
  '10k': { base: 0.28, hills: 0.28, endurance: 0.32, vo2: 0.3, specific: 0.32, taper: 0.3 },
  '5k': { base: 0.25, hills: 0.26, endurance: 0.28, vo2: 0.28, specific: 0.3, taper: 0.28 },
}

const LONG_CAP_KM: Record<PlannerGoalDistance, Record<PlannerPhaseId, number>> = {
  full: { base: 16, hills: 18, endurance: 26, vo2: 30, specific: 32, taper: 16 },
  half: { base: 12, hills: 14, endurance: 18, vo2: 20, specific: 20, taper: 12 },
  '10k': { base: 10, hills: 12, endurance: 14, vo2: 16, specific: 16, taper: 10 },
  '5k': { base: 8, hills: 10, endurance: 12, vo2: 13, specific: 14, taper: 8 },
}

const LONG_MIN_KM: Record<PlannerGoalDistance, number> = { full: 10, half: 10, '10k': 8, '5k': 7 }

const QUALITY_SHARE: Record<PlannerPhaseId, number> = {
  base: 0.16,
  hills: 0.18,
  endurance: 0.18,
  vo2: 0.2,
  specific: 0.22,
  taper: 0.2,
}

/**
 * 종목별 포인트(품질) 훈련 비중 — 거리별 강도 조절의 핵심.
 *  · 10km: 스피드·역치 비중↑(×1.25) / 하프: 템포·크루즈 인터벌↑(×1.12) / 풀: 기준(×1.0)
 *  · 이지런 비중은 (1 − 장거리 − 품질)으로 자동 감소한다.
 */
function qualityShareFor(goalDistance: PlannerGoalDistance, phase: PlannerPhaseId): number {
  const mult = DISTANCE_INTENSITY_PROFILES[goalDistance]?.qualityShareMultiplier ?? 1
  return Math.round(QUALITY_SHARE[phase] * mult * 1000) / 1000
}

function buildLongSession(ctx: WeekCtx, targetKm: number): SessionDraft {
  const { phase, input, result } = ctx
  const g = input.goalDistance
  const tier = ctx.programTier
  const eRange = paceRangeOf(result, 'E')
  const mRange = paceRangeOf(result, 'M')
  const minKm = LONG_MIN_KM[g]
  const capKm = LONG_CAP_KM[g][phase]
  const cap = ctx.isDeload ? capKm * 0.8 : capKm
  let km = roundTo(clampNum(targetKm, minKm, cap), 0.5)
  if (phase === 'taper') km = Math.min(km, cap)
  km = round1(Math.max(Math.min(minKm, cap), km)) // 0.8 곱셈 부동소수점(9.600000000000001) 정리

  if (phase === 'specific') {
    // 특화 단계 거리주: 1주차 기준 → 2주차 최장 → 3주차 감량
    if (ctx.phaseWeeks >= 3) {
      const factor = ctx.phaseWeek === 2 ? 1.08 : ctx.phaseWeek >= 3 ? 0.9 : 1.0
      km = roundTo(clampNum(km * factor, minKm, cap), 0.5)
    }
  }

  const longWarmup = `1️⃣ 워밍업: 처음 1km는 아주 천천히 조깅(E ${paceDetail(eRange)})으로 몸을 풀며 출발`
  const longCooldown = `5️⃣ 쿨다운: 마지막 1km는 속도를 낮춰 정리 조깅(E) → 걷기 2분 + 스트레칭 5분`

  if (phase === 'specific' && g === 'full') {
    // 풀 — final long run: 등급별로 M 페이스 블록 크기와 피니시 구조가 다르다
    if (tier === 'elite' && ctx.phaseWeek % 2 === 0) {
      const firstKm = round1(km * 0.5)
      const secondKm = round1(km - firstKm)
      const avgPace = (midPace(eRange) * 0.6 + midPace(mRange) * 0.4) * 1.01
      return {
        kind: 'long',
        isKey: true,
        title: `네거티브 스플릿 롱런 ${formatKm(km)} (후반 가속)`,
        main: [
          longWarmup,
          `2️⃣ 본훈련 1부: ${formatKm(firstKm)}를 E 페이스로 달리기 — E ${paceDetail(eRange)} (${effortHint('E')}, 여유 있게)`,
          '3️⃣ 회복: 없음 — 1부에서 2부로 넘어갈 때 멈추거나 걷지 말고 페이스만 올려 그대로 이어서 달립니다!',
          `4️⃣ 2부 피니시: ${formatKm(secondKm)} 후반 가속 — 4km마다 5~10초/km씩 올려 마지막 2~3km는 M 페이스 (${paceDetail(mRange)} — ${effortHint('M')})로 마무리`,
          '카본화 착용 · 5km마다 에너지젤 1개 + 물 (대회 영양 리허설)',
          longCooldown,
          ...glossaryLines(['negativeSplit', 'lsd', 'mPace']),
        ],
        paceText: `E ${paceDetail(eRange)} → 후반 M ${paceDetail(mRange)}`,
        hrText: `${hrTextOf(ctx.hrZones, 'z2')} → 후반 ${hrTextOf(ctx.hrZones, 'z3')} (Z2→Z3)`,
        distanceKm: km,
        durationMin: Math.round((km * avgPace) / 60),
        note: '전반보다 후반을 더 빠르게 — 초반 과속을 막고 후반 추월·기록 단축 감각을 익히세요. ' + RUN_NOTE,
        strength: null,
      }
    }
    const buildKm =
      tier === 'elite'
        ? Math.min(10, Math.max(6, Math.round(km * 0.22)))
        : tier === 'competitive'
          ? Math.min(14, Math.max(10, Math.round(km * 0.4)))
          : Math.min(8, Math.max(4, Math.round(km * 0.25)))
    const safeBuildKm = Math.min(buildKm, Math.max(3, Math.round(km - 5)))
    const baseKm = round1(km - safeBuildKm)
    const avgPace = (midPace(eRange) * 0.55 + midPace(mRange) * 0.45) * 1.02
    const title =
      tier === 'competitive'
        ? `MP 롱 블록: 거리주 ${formatKm(km)} (후반 ${safeBuildKm}km M 페이스)`
        : tier === 'elite'
          ? `롱런 + MP 피니시 (${formatKm(baseKm)} E + ${safeBuildKm}km M 페이스)`
          : `거리주 ${formatKm(km)} (후반 ${safeBuildKm}km M 페이스)`
    return {
      kind: 'long',
      isKey: true,
      title,
      main: [
        longWarmup,
        tier === 'elite'
          ? `2️⃣ 본훈련 1부: ${formatKm(baseKm)}를 E 페이스로 달리기 — E ${paceDetail(eRange)} (${effortHint('E')}, 대화 가능한 속도로)`
          : `2️⃣ 본훈련 1부: ${formatKm(baseKm)}를 E~M 페이스로 달리기 — E ${paceDetail(eRange)} (${effortHint('E')})`,
        '3️⃣ 회복: 없음 — 1부가 끝나면 멈추거나 걷지 말고 페이스만 바꿔 2부로 바로 이어서 달립니다!',
        `4️⃣ 2부 피니시: ${safeBuildKm}km M 페이스 — ${paceDetail(mRange)} · 1회 ${lapRangeText(mRange, 1000)} (${effortHint('M')}, 시합처럼 페이스 유지)`,
        '카본화 착용 · 5km마다 에너지젤 1개 + 물 (대회 영양 리허설)',
        longCooldown,
        ...glossaryLines(['mPace', 'lsd']),
      ],
      paceText: `E ${paceDetail(eRange)} → 후반 M ${paceDetail(mRange)}`,
      hrText: `${hrTextOf(ctx.hrZones, 'z2')} → 후반 ${hrTextOf(ctx.hrZones, 'z3')} (Z2→Z3)`,
      distanceKm: km,
      durationMin: Math.round((km * avgPace) / 60),
      note: '시합 당일 복장·신발·젤·물 복용 타이밍을 그대로 리허설. 후반에 페이스를 지키는 감각에 집중하세요. ' + RUN_NOTE,
      strength: null,
    }
  }

  if (phase === 'specific' && g === 'half') {
    // 하프 — 특화 거리주: 일반은 M 페이스, 기록형은 HM 페이스, 스페셜은 후반 네거티브 스플릿
    if (tier === 'elite') {
      const firstKm = round1(km * 0.6)
      const secondKm = round1(km - firstKm)
      const hmRange = paceHalfOf(ctx)
      const avgPace = (midPace(eRange) * 0.6 + midPace(hmRange) * 0.4) * 1.02
      return {
        kind: 'long',
        isKey: true,
        title: `하프 후반 네거티브 스플릿 롱런 ${formatKm(km)}`,
        main: [
          longWarmup,
          `2️⃣ 본훈련 1부: ${formatKm(firstKm)}를 E 페이스로 달리기 — E ${paceDetail(eRange)} (${effortHint('E')}, 여유 있게 출발)`,
          '3️⃣ 회복: 없음 — 1부에서 2부로 넘어갈 때 멈추거나 걷지 말고 페이스만 올려 이어서 달립니다!',
          `4️⃣ 2부 피니시: ${formatKm(secondKm)} 후반 가속 — 점점 올려 마지막 2km는 HM 페이스 (${paceDetail(hmRange)} — ${effortHint('T')})로 마무리`,
          '카본화 착용 · 5km마다 에너지젤 1개 + 물 (대회 영양 리허설)',
          longCooldown,
          ...glossaryLines(['negativeSplit', 'racePaceHM', 'lsd']),
        ],
        paceText: `E ${paceDetail(eRange)} → 후반 HM ${paceDetail(hmRange)}`,
        hrText: `${hrTextOf(ctx.hrZones, 'z2')} → 후반 ${hrTextOf(ctx.hrZones, 'subThreshold', 'threshold')} (Z2→역치 이하)`,
        distanceKm: km,
        durationMin: Math.round((km * avgPace) / 60),
        note: '하프는 후반 5km에서 기록이 갈린다 — 전반 절반보다 후반 절반을 조금 더 빠르게. ' + RUN_NOTE,
        strength: null,
      }
    }
    const hmRange = paceHalfOf(ctx)
    const buildKm = tier === 'competitive' ? Math.min(8, Math.max(4, Math.round(km * 0.35))) : Math.min(6, Math.round(km * 0.3))
    const safeBuildKm = Math.min(buildKm, Math.max(3, Math.round(km - 4)))
    const baseKm = round1(km - safeBuildKm)
    const finishRange = tier === 'competitive' ? hmRange : mRange
    const finishLabel = tier === 'competitive' ? 'HM 페이스' : 'M 페이스'
    const avgPace = (midPace(eRange) * 0.55 + midPace(finishRange) * 0.45) * 1.02
    return {
      kind: 'long',
      isKey: true,
      title:
        tier === 'competitive'
          ? `하프 특화 거리주 ${formatKm(km)} (후반 ${safeBuildKm}km HM 페이스)`
          : `거리주 ${formatKm(km)} (후반 ${safeBuildKm}km M 페이스)`,
      main: [
        longWarmup,
        `2️⃣ 본훈련 1부: ${formatKm(baseKm)}를 E~M 페이스로 달리기 — E ${paceDetail(eRange)} (${effortHint('E')})`,
        '3️⃣ 회복: 없음 — 1부가 끝나면 멈추거나 걷지 말고 페이스만 바꿔 2부로 바로 이어서 달립니다!',
        `4️⃣ 2부 피니시: ${safeBuildKm}km ${finishLabel} — ${paceDetail(finishRange)} · 1회 ${lapRangeText(finishRange, 1000)} (시합처럼 페이스 유지)`,
        '카본화 착용 · 5km마다 에너지젤 1개 + 물 (대회 영양 리허설)',
        longCooldown,
        ...glossaryLines(tier === 'competitive' ? ['racePaceHM', 'lsd'] : ['mPace', 'lsd']),
      ],
      paceText: `E ${paceDetail(eRange)} → 후반 ${tier === 'competitive' ? 'HM' : 'M'} ${paceDetail(finishRange)}`,
      hrText: `${hrTextOf(ctx.hrZones, 'z2')} → 후반 ${hrTextOf(ctx.hrZones, 'z3')} (Z2→Z3)`,
      distanceKm: km,
      durationMin: Math.round((km * avgPace) / 60),
      note: '시합 당일 복장·신발·젤·물 복용 타이밍을 그대로 리허설. 후반에 페이스를 지키는 감각에 집중하세요. ' + RUN_NOTE,
      strength: null,
    }
  }

  const buildUp = phase === 'endurance' || phase === 'vo2'
  const avgPace = phase === 'taper' ? (midPace(eRange) * 1.05) : midPace(eRange) * 1.12

  // 풀 기록형·스페셜 — 지구력·VO₂ 구간 LSD 후반을 M 페이스(MP)로 마무리
  if (buildUp && g === 'full' && tier !== 'general') {
    const finishKm = clampNum(Math.round(km * 0.2), 3, 6)
    const baseKm = round1(km - finishKm)
    return {
      kind: 'long',
      isKey: true,
      title: `LSD ${formatKm(km)} + 후반 ${finishKm}km MP 피니시`,
      main: [
        longWarmup,
        `2️⃣ 본훈련: ${formatKm(baseKm)} LSD — E ${paceDetail(eRange)} (${effortHint('E')}, 대화 가능한 페이스)`,
        '3️⃣ 회복: 없음 — 중간에 멈추거나 걷지 말고 대화 가능한 페이스로 끊지 않고 이어서 달립니다!',
        `4️⃣ 피니시: 후반 ${finishKm}km M 페이스 피니시 — ${paceDetail(mRange)} (${effortHint('M')}, 지친 다리로 대회 후반 페이스 감각 익히기)`,
        '5km마다 물 · 필요 시 에너지젤 · 후반 피니시 전 젤 1개로 탄수 보충',
        longCooldown,
        ...glossaryLines(['lsd', 'mPace']),
      ],
      paceText: `E ${paceDetail(eRange)} → 후반 M ${paceDetail(mRange)}`,
      hrText: `${hrTextOf(ctx.hrZones, 'z1', 'z2')} → 후반 ${hrTextOf(ctx.hrZones, 'z3')} (Z1~Z2 → Z3)`,
      distanceKm: km,
      durationMin: Math.round((km * avgPace) / 60),
      note: '후반 페이스 피니시 구간은 힘들어도 목표 M 페이스를 유지. 너무 빨리 시작하지 않기. ' + RUN_NOTE,
      strength: null,
    }
  }

  // 하프 스페셜 — 지구력·VO₂ 구간 네거티브 스플릿 롱런
  if (buildUp && g === 'half' && tier === 'elite') {
    const hmRange = paceHalfOf(ctx)
    const firstKm = round1(km * 0.55)
    return {
      kind: 'long',
      isKey: true,
      title: `하프 네거티브 스플릿 롱런 ${formatKm(km)}`,
      main: [
        longWarmup,
        `2️⃣ 본훈련 1부: ${formatKm(firstKm)}를 E 페이스로 달리기 — E ${paceDetail(eRange)} (${effortHint('E')}, 여유 있게)`,
        '3️⃣ 회복: 없음 — 1부에서 2부로 넘어갈 때 멈추거나 걷지 말고 페이스만 올려 이어서 달립니다!',
        `4️⃣ 2부 피니시: ${formatKm(round1(km - firstKm))} 후반 가속 — 마지막 2km는 HM 페이스 (${paceDetail(hmRange)} — ${effortHint('T')})`,
        '5km마다 물 · 필요 시 에너지젤 (다이어트 중이면 출발 전·후 체중 체크)',
        longCooldown,
        ...glossaryLines(['negativeSplit', 'racePaceHM', 'lsd']),
      ],
      paceText: `E ${paceDetail(eRange)} → 후반 HM ${paceDetail(hmRange)}`,
      hrText: `${hrTextOf(ctx.hrZones, 'z1', 'z2')} → 후반 ${hrTextOf(ctx.hrZones, 'subThreshold', 'threshold')} (Z1~Z2 → 역치 이하)`,
      distanceKm: km,
      durationMin: Math.round((km * avgPace) / 60),
      note: '전반 절반보다 후반 절반을 조금 더 빠르게 — 초반 과속을 막고 후반 추격 감각을 만듭니다. ' + RUN_NOTE,
      strength: null,
    }
  }

  // 10K 스페셜 — 프로그레시브(네거티브 스플릿) 롱런
  if (buildUp && g === '10k' && tier === 'elite') {
    const pace10k = pace10kOf(ctx)
    return {
      kind: 'long',
      isKey: true,
      title: `프로그레시브 롱런 ${formatKm(km)} (네거티브 스플릿)`,
      main: [
        longWarmup,
        `2️⃣ 본훈련: LSD ${formatKm(km)} 중 전반은 E 페이스 — ${paceDetail(eRange)} (${effortHint('E')}, 대화 가능한 페이스)`,
        '3️⃣ 회복: 없음 — 중간에 멈추거나 걷지 말고 대화 가능한 페이스로 끊지 않고 이어서 달립니다!',
        `4️⃣ 피니시: 후반 2~3km는 10~15초/km씩 올려 마지막 1km는 10K 페이스 (${paceDetail(pace10k)} — ${effortHint('T')}보다 살짝 빠른 감각)로 마무리`,
        '5km마다 물 · 필요 시 에너지젤 (다이어트 중이면 출발 전·후 체중 체크)',
        longCooldown,
        ...glossaryLines(['negativeSplit', 'lsd']),
      ],
      paceText: `E ${paceDetail(eRange)} → 후반 10K ${paceDetail(pace10k)}`,
      hrText: `${hrTextOf(ctx.hrZones, 'z1', 'z2')} (Z1~Z2 · 대화 가능)`,
      distanceKm: km,
      durationMin: Math.round((km * avgPace) / 60),
      note: '후반에 에너지가 떨어져도 페이스를 조금씩 올리며 마무리. 너무 빨리 시작하지 않기. ' + RUN_NOTE,
      strength: null,
    }
  }

  // 5K 기록형·스페셜 — LSD 후반 짧은 템포 피니시
  if (buildUp && g === '5k' && tier !== 'general') {
    const tRange = paceRangeOf(result, 'T')
    const finishKm = tier === 'elite' ? 2 : 1.5
    const baseKm = round1(km - finishKm)
    return {
      kind: 'long',
      isKey: true,
      title: `LSD ${formatKm(km)} + 후반 ${finishKm}km 템포 피니시`,
      main: [
        longWarmup,
        `2️⃣ 본훈련: ${formatKm(baseKm)} LSD — E ${paceDetail(eRange)} (${effortHint('E')}, 대화 가능한 페이스)`,
        '3️⃣ 회복: 없음 — 중간에 멈추거나 걷지 말고 대화 가능한 페이스로 끊지 않고 이어서 달립니다!',
        `4️⃣ 피니시: 후반 ${finishKm}km 템포 피니시 — T ${paceDetail(tRange)} (${effortHint('T')}, 지친 다리로 빠른 회전 유지)`,
        '5km마다 물 · 필요 시 에너지젤 (다이어트 중이면 출발 전·후 체중 체크)',
        longCooldown,
        ...glossaryLines(['lsd', 'tPace']),
      ],
      paceText: `E ${paceDetail(eRange)} → 후반 T ${paceDetail(tRange)}`,
      hrText: `${hrTextOf(ctx.hrZones, 'z1', 'z2')} → 후반 ${hrTextOf(ctx.hrZones, 'subThreshold', 'threshold')} (Z1~Z2 → 역치 이하)`,
      distanceKm: km,
      durationMin: Math.round((km * avgPace) / 60),
      note: '후반 피니시 구간만 페이스를 올리고 나머지는 대화 가능한 속도로. ' + RUN_NOTE,
      strength: null,
    }
  }

  return {
    kind: 'long',
    isKey: true,
    title: phase === 'taper' ? `테이퍼 LSD ${formatKm(km)}` : `LSD ${formatKm(km)}${buildUp ? ' (후반 빌드업)' : ''}`,
    main: [
      longWarmup,
      `2️⃣ 본훈련: LSD ${formatKm(km)} — E ${paceDetail(eRange)} (${effortHint('E')}, 대화 가능한 페이스) — 끊지 않고 이어서`,
      buildUp
        ? '3️⃣ 회복: 없음 — 중간에 멈추거나 걷지 말고 대화 가능한 페이스로 이어서 달립니다!'
        : '3️⃣ 회복: 없음 — 중간에 멈추거나 걷지 말고 일정한 E 페이스로 이어서 달립니다!',
      buildUp
        ? '4️⃣ 피니시(후반 빌드업): 후반 2~3km는 10~15초/km씩 올려 마무리 (4km(10바퀴)마다 페이스 상승 감각)'
        : '4️⃣ 피니시: 마지막 1km는 속도를 조금 낮춰 여유 있게 마무리',
      '5km마다 물 · 필요 시 에너지젤 (다이어트 중이면 출발 전·후 체중 체크)',
      longCooldown,
      ...glossaryLines(buildUp ? ['lsd', 'negativeSplit'] : ['lsd']),
    ],
    paceText: `E ${paceDetail(eRange)}`,
    hrText: `${hrTextOf(ctx.hrZones, 'z1', 'z2')} (Z1~Z2 · 대화 가능)`,
    distanceKm: km,
    durationMin: Math.round((km * avgPace) / 60),
    note: buildUp
      ? '후반에 에너지가 떨어져 느려져도 어느 정도 견뎌야 합니다. 너무 빨리 시작하지 않기. ' + RUN_NOTE
      : '페이스 욕심 내지 말고 시간·거리를 완주하는 데 집중. 다음 날은 휴식·회복 조깅. ' + RUN_NOTE,
    strength: null,
  }
}

function buildEasySession(
  ctx: WeekCtx,
  targetKm: number,
  variant: 'easy' | 'recovery',
  withStrides: boolean,
  strength: string | null,
): SessionDraft {
  const eRange = paceRangeOf(ctx.result, 'E')
  const eMid = midPace(eRange)
  const km = roundTo(Math.max(3, targetKm), 0.5)
  const dur = Math.max(20, Math.round((km * eMid) / 60 / 5) * 5)
  const strides =
    withStrides && variant === 'easy'
      ? ['스트라이드 100m × 3~4 (80~90%, 걷기 회복 90초)']
      : []
  return {
    kind: variant,
    isKey: false,
    title:
      variant === 'recovery'
        ? `회복 조깅 ${formatKm(km)}`
        : withStrides
          ? `이지런 ${formatKm(km)} + 스트라이드`
          : `이지런 ${formatKm(km)}`,
    main: [
      `조깅 ${dur}분 · E ${fmtPaceRange(eRange)}`,
      ...strides,
      ...glossaryLines(withStrides && variant === 'easy' ? ['easy', 'stride'] : ['easy']),
    ],
    paceText: `E ${fmtPaceRange(eRange)}`,
    hrText: `${hrTextOf(ctx.hrZones, 'z1', 'z2')} (Z1~Z2)`,
    distanceKm: km,
    durationMin: dur,
    note: null,
    strength,
  }
}

function buildRestSession(note: string, strength: string | null = null): SessionDraft {
  return {
    kind: 'rest',
    isKey: false,
    title: '휴식',
    main: ['완전 휴식 또는 가벼운 폼롤러·스트레칭 20~30분', '수면 7시간 이상 · 수분 충분히'],
    paceText: null,
    hrText: null,
    distanceKm: 0,
    durationMin: null,
    note,
    strength,
  }
}

/**
 * 연속 피로 관리 D-1 프라이머 — 장거리 전날 짧은 템포(또는 MP)로 다리를 미리 피곤하게 만든다.
 *  · 짧은 세션이라 워밍업 8분·쿨다운 5분으로 줄여 주간 볼륨 과증을 막는다.
 */
function buildPrimerTempoSession(
  ctx: WeekCtx,
  minutes: number,
  key: PaceKey,
  title: string,
  terms: PlannerGlossaryKey[],
): SessionDraft {
  const eRange = paceRangeOf(ctx.result, 'E')
  const eMid = midPace(eRange)
  const range = paceRangeOf(ctx.result, key)
  const wuMin = 8
  const cdMin = 5
  const wuKm = (wuMin * 60) / eMid
  const cdKm = (cdMin * 60) / eMid
  const workKm = (minutes * 60) / thisMidPace(range, minutes)
  const totalKm = round1(wuKm + workKm + cdKm)
  return {
    kind: 'tempo',
    isKey: true,
    title,
    main: [
      `1️⃣ 워밍업: 조깅 ${wuMin}분 · E ${paceDetail(eRange)} (${effortHint('E')}) → 몸이 따뜻해지면 출발`,
      `2️⃣ 본훈련: ${minutes}분 지속주 · ${key} ${paceDetail(range)} (${effortHint(key)}) — 내일 장거리를 위해 다리를 살짝 피곤하게`,
      '3️⃣ 회복: 없음 — 중간에 멈추거나 걷지 말고 한 번에 이어서 달립니다!',
      '4️⃣ 피니시: 마지막 1분은 페이스를 유지한 채 자연스럽게 속도를 낮춰 마무리',
      `5️⃣ 쿨다운: ${cdMin}분 천천히 조깅 · E ${fmtPaceRange(eRange)} → 스트레칭 5분`,
      ...glossaryLines(terms),
    ],
    paceText: `${key} ${paceDetail(range)}`,
    hrText: hrTextFor(ctx.hrZones, key),
    distanceKm: totalKm,
    durationMin: Math.round(wuMin + minutes + cdMin),
    note: RUN_NOTE,
    strength: null,
  }
}

/* ------------------------------------------------------------------ */
/*  주간 볼륨                                                           */
/* ------------------------------------------------------------------ */

function computeWeeklyTrainingKm(input: PlannerInput, weekSlices: WeekSlice[]): { volumes: number[]; notes: string[] } {
  const notes: string[] = []
  const goalSeconds = input.goalSeconds
  let peak = peakWeeklyKmFor(input.goalDistance, goalSeconds)
  peak *= DAYS_PER_WEEK_VOLUME_FACTOR[input.daysPerWeek] ?? 1
  let conditionFactor = 1
  if (input.muscleCondition === 'recovering') conditionFactor *= 0.85
  if (input.muscleCondition === 'sore') conditionFactor *= 0.93
  if (input.muscleCondition === 'fatigued') conditionFactor *= 0.96
  if (input.strengthLevel <= 2) conditionFactor *= 0.94
  peak *= conditionFactor
  // 4단계 강도·양 — 주간 총 볼륨 배율. balanced(1)는 곱셈을 건너뛰어 기존 계산과 부동소수점까지 동일하다.
  //  · 부상 회복 중(recovering)이면 resolvePlannerIntensityFactors 가 보수적 상한(0.85×)으로 낮춘다.
  const weeklyVolumeFactor = resolvePlannerIntensityFactors(input).weeklyVolumeFactor
  if (weeklyVolumeFactor !== 1) peak *= weeklyVolumeFactor

  const totalWeeks = weekSlices.length
  const raw: number[] = weekSlices.map((w) => {
    const def = PLANNER_PHASES[w.phase]
    const p = w.phaseWeeks <= 1 ? 1 : (w.phaseWeek - 1) / (w.phaseWeeks - 1)
    const prof = lerp(def.volumeProfile[0], def.volumeProfile[1], p)
    const isRaceWeek = w.phase === 'taper' && w.index === totalWeeks
    let km = peak * (isRaceWeek ? 0.28 : prof)
    const isDeload = w.phase !== 'taper' && w.index % 4 === 0
    if (isDeload) km *= 0.75
    return km
  })

  // 현재 주간 마일리지가 시작 볼륨보다 낮으면 그 수준에서 시작해 주당 +7%로 올린다.
  const weeklyKm = input.weeklyKm != null && input.weeklyKm > 0 ? input.weeklyKm : null
  let capacityNote: string | null = null
  if (weeklyKm != null) {
    const first = raw[0]
    if (weeklyKm < first) {
      const startCap = clampNum(weeklyKm / first, 0.35, 1)
      for (let i = 0; i < raw.length; i += 1) {
        raw[i] *= Math.min(1, startCap + 0.07 * i)
      }
      capacityNote = `현재 주간 마일리지 ${weeklyKm}km에서 시작해 주당 최대 +7%로 끌어올립니다(피크 ${Math.round(peak)}km → 도달 전까지 단계 상향).`
    } else if (weeklyKm > peak) {
      capacityNote = `입력한 현재 주간 마일리지(${weeklyKm}km)가 프로그램 피크(${Math.round(peak)}km)보다 높아 피크는 ${Math.round(peak)}km로 유지합니다(과부하 방지).`
    } else {
      capacityNote = `현재 주간 마일리지(${weeklyKm}km)를 기준으로 프로그램 피크 ${Math.round(peak)}km 안에서 조절합니다.`
    }
  }
  if (capacityNote) notes.push(capacityNote)

  const volumes = raw.map((v) => roundTo(v, 0.5))
  return { volumes, notes }
}

/* ------------------------------------------------------------------ */
/*  주간 · 일간 스케줄                                                  */
/* ------------------------------------------------------------------ */

export type PlannerDay = {
  date: string
  weekday: PlannerWeekday
  kind: PlannerDayKind
  kindLabel: string
  isKey: boolean
  isRace: boolean
  title: string
  main: string[]
  paceText: string | null
  hrText: string | null
  distanceKm: number
  durationMin: number | null
  note: string | null
  strength: string | null
  /** 069 — 서브 대회(튠업 레이스)로 대체된 날 */
  isSubRace?: boolean
  /** 서브 대회 id (raceSetup.subs[].id) */
  subRaceId?: string
  /** 서브 대회 목표 강도 — training(훈련 페이스) / check(85~90% 체크) / lsd(LSD 대체) */
  subRaceIntensity?: 'training' | 'check' | 'lsd'
  /** 서브 대회 전후 자동 조정 — 미니 테이퍼 · 직후 회복 · 직후 장거리 축소 */
  raceAdjust?: 'mini_taper' | 'post_recovery' | 'long_capped'
  /** 레이스 데이 메인 대회 이름 (회원이 고른 이름) */
  raceName?: string
}

export type PlannerWeek = {
  index: number
  phase: PlannerPhaseId
  phaseName: string
  phaseWeek: number
  phaseWeeks: number
  isDeload: boolean
  isRaceWeek: boolean
  startDate: string
  endDate: string
  theme: string
  focus: string
  totalKm: number
  trainingKm: number
  keySession: string
  weightKg: number
  vdot: number
  days: PlannerDay[]
}

export type PlannerMonth = {
  index: number
  label: string
  startWeek: number
  endWeek: number
  startDate: string
  endDate: string
  phaseNames: string[]
  avgWeeklyKm: number
  peakWeeklyKm: number
  keySessions: string[]
  weightMilestoneKg: number
  focus: string
}

export type PlannerWarning = { level: 'danger' | 'warn' | 'info'; text: string }

export type TrainingPlan = {
  input: PlannerInput
  weeksCount: number
  goal: {
    distance: PlannerGoalDistance
    label: string
    km: number
    seconds: number
    timeLabel: string
    paceSecKm: number
    paceLabel: string
  }
  vdot: VdotPlan
  hr: {
    hrMax: number
    hrMaxSource: 'input' | 'age' | 'default'
    zones: HrZone[]
    lt: LtRanges
  }
  weight: WeightAnalysis
  phases: PhaseSlice[]
  weeks: PlannerWeek[]
  months: PlannerMonth[]
  warnings: PlannerWarning[]
  principles: typeof ONESTEP_COACHING_RULES
  sources: typeof PLANNER_SOURCE_SERIES
  sourceTotals: typeof PLANNER_SOURCE_TOTALS
  /** 069 — 회원이 고른 메인 대회·종목·서브 대회 설정 (plan_json 루트에 함께 저장, 없으면 하위호환 기본값) */
  raceSetup?: import('@/lib/training-plan-race-setup').PlanRaceSetup
  /**
   * 070 — 관리자가 배정 시 「러닝 + 근력·보강운동 포함」을 고른 플랜인지.
   *  · true 일 때만 회원 화면에 근력·보강운동(루틴·영상·불러오기)이 보인다.
   *  · 없음(기존 배정)·false 는 「러닝만」 — 서버가 회원 응답에서 strength 데이터를 벗긴다.
   */
  strengthIncluded?: boolean
  /**
   * 엘리트 코칭 엔진 2단계 — 「⚡ 엘리트 탄력·발목 강성 모드」 on/off.
   *  · strengthIncluded === true 이고 eliteStrengthMode === true 일 때만 회원 화면에 발목 탄성·짧은 접지 루틴이 보인다.
   */
  eliteStrengthMode?: boolean
  /**
   * 엘리트 코칭 엔진 3단계 — 주차별 주간 피드백 신호(RED-S 브레이크 신호 4종) 저장.
   *  · 새 SQL 없음 — plan_json 루트에 주차 번호 키로 저장한다(예: { "3": { sleep: true, … } }).
   *  · 회원 응답(buildMemberAssignedPlan)에서는 벗겨 내고 feedbackByWeek[n].signals 로만 전달한다.
   */
  weeklySignalsByWeek?: import('@/lib/elite-reds-brake').RedsSignalsByWeek
  /**
   * 일별 컨디션 체크 기록(날짜 → 컨디션·증상·통증 부위) — plan_json 루트에 저장.
   *  · 새 SQL 없음. 서버가 직전 주 기록으로 다음 주 훈련 볼륨·강도를 자동 조정한다.
   */
  dailyConditionsByDate?: import('@/lib/condition-scoring').DailyConditionsByDate
  /**
   * 4단계 훈련 강도·양 프로필 — plan_json 루트에 저장된다(없는 기존 플랜은 balanced 로 하위호환).
   */
  intensityMode?: PlannerIntensityMode
  /** very_aggressive(매우 공격적) 선택 시 true — 부상 주의 경고 배너·문구 노출용 플래그 */
  intensityWarning?: boolean
  /** 러닝 경력(선택) — plan_json 루트 저장(없는 기존 플랜은 null) */
  runningExperience?: PlannerRunningExperience | null
  /** 내 훈련 플랜 v2 — 회원이 고른 컨디션 피드백(강도 자동 조절 근거) · 없으면 null/미지정 */
  conditionFeedback?: 'good' | 'slightly_tired' | 'sore' | 'recovery' | null
  /** 내 훈련 플랜 v2 — 컨디션 때문에 자동 조절하기 전 회원이 고른 원래 강도(조절 없으면 생략) */
  intensityChoice?: PlannerIntensityMode | null
  /** 최근 부상 상태(선택) — plan_json 루트 저장(없는 기존 플랜은 null) */
  injuryStatus?: PlannerInjuryStatus | null
  /** 부상·경력·강도 조합 안전 경고 — plan_json 루트 저장(화면 표시는 locale 문구로 다시 만든다) */
  safetyWarnings?: PlannerSafetyWarningItem[]
  /**
   * 일반 회원 셀프 생성 플랜 표시 — plan_json 루트 selfGenerated: true (없으면 관리자 배정).
   */
  selfGenerated?: boolean
  /** 셀프 생성은 항상 false(러닝 전용). plan_json 루트 includeStrength 에도 같은 값을 기록한다. */
  includeStrength?: boolean
  /** 플랜 생성 출처 — 'self'(회원 셀프 생성) | 없음/기타(관리자 배정) */
  source?: string
  /**
   * 스페셜리스트 훈련 등급 — 목표 거리·목표 VDOT 로 자동 판정(general/competitive/elite).
   *  · plan_json 루트에 기록된다(새 SQL 없음). 이 필드가 없는 기존 플랜은 그대로 표시된다(하위호환).
   */
  programTier?: PlannerProgramTier
}

function weekVdotFor(input: PlannerInput, week: WeekSlice, vdotPlan: VdotPlan): number {
  if (vdotPlan.gap == null || vdotPlan.gap <= 0 || vdotPlan.currentVdot == null) {
    return vdotPlan.startVdot
  }
  const def = PLANNER_PHASES[week.phase]
  const p = week.phaseWeeks === 1 ? 0 : (week.phaseWeeks - 1) / Math.max(1, week.phaseWeeks - 1)
  const frac = lerp(def.gapFraction[0], def.gapFraction[1], p)
  return round1(vdotPlan.startVdot + (vdotPlan.endVdot - vdotPlan.startVdot) * frac)
}

function strengthTextFor(input: PlannerInput): string {
  if (input.muscleCondition === 'recovering') {
    return '근력: 맨몸 코어·둔근 위주 2세트 (플라이오·무거운 웨이트 금지) · 사이드 플랭크 30초 × 3'
  }
  if (input.strengthLevel <= 2) {
    return '근력: 맨몸 스쿼트·브릿지·플랭크 2~3세트 × 10~12회 · 세트 휴식 2분'
  }
  if (input.strengthLevel === 3) {
    return '근력: 스쿼트·데드·레그컬·코어 3세트 이하 · 8~10회 · 세트 휴식 2분'
  }
  return '근력: 스쿼트·데드·레그컬·V싯업·사이드 플랭크 3세트 이하 · 6~8회 · 세트 휴식 2분'
}

function buildWeek(args: {
  input: PlannerInput
  weekSlice: WeekSlice
  totalWeeks: number
  trainingKm: number
  vdot: number
  hrZones: HrZone[]
  weightKg: number
  isDieting: boolean
  /** 목표 기록(VDOT) 자동 판정 스페셜리스트 등급 */
  programTier: PlannerProgramTier
}): PlannerWeek {
  const { input, weekSlice, totalWeeks, trainingKm, vdot, hrZones, weightKg, isDieting } = args
  const { index, phase, phaseWeek, phaseWeeks } = weekSlice
  const phaseDef = PLANNER_PHASES[phase]
  const result = buildVdotResultFromVdot(vdot)
  const isDeload = phase !== 'taper' && index % 4 === 0
  const isRaceWeek = phase === 'taper' && index === totalWeeks
  const startDate = addDaysKey(input.startDate, (index - 1) * 7)
  const endDate = addDaysKey(startDate, 6)

  const ctx: WeekCtx = {
    input,
    weekIndex: index,
    totalWeeks,
    phase,
    phaseWeek,
    phaseWeeks,
    isDeload,
    vdot,
    result,
    hrZones,
    trainingKm,
    weightKg,
    isDieting,
    programTier: args.programTier,
  }

  const pointDays = normalizePointDays(input.pointDays)
  const pointSet = new Set<PlannerWeekday>(pointDays)
  const longDay = pointDays[pointDays.length - 1]
  const qualityDays = pointDays.slice(0, -1) // 1개 또는 2개
  const easyPreference: PlannerWeekday[] = ['월', '수', '금', '화', '토']
  const easyCandidates = easyPreference.filter((d) => !pointSet.has(d))
  const easyCount = clampNum(input.daysPerWeek - pointDays.length, 0, easyCandidates.length)
  const easyDays = new Set(easyCandidates.slice(0, easyCount))

  const drafts: Record<PlannerWeekday, SessionDraft | null> = {
    월: null,
    화: null,
    수: null,
    목: null,
    금: null,
    토: null,
    일: null,
  }

  const dietNote =
    isDieting && (phase === 'vo2' || phase === 'specific' || phase === 'endurance')
      ? '식단 중 — 출발 전·후 체중 체크, 에너지젤·카드 지참 (훈련 중 힘 빠지면 즉시 보충).'
      : null

  const strengthDaysBudget =
    input.muscleCondition === 'sore' || input.muscleCondition === 'recovering' || input.strengthLevel <= 2 ? 2 : 1
  let strengthLeft = strengthDaysBudget
  const strengthNote = strengthTextFor(input)
  const takeStrength = () => {
    if (strengthLeft <= 0) return null
    strengthLeft -= 1
    return strengthNote
  }

  if (isRaceWeek) {
    // 레이스 위크: 자극 → 준비 → 레이스
    const raceDate = addDaysKey(input.startDate, (index - 1) * 7 + 6)
    const raceWeekday = weekdayFromKey(raceDate)
    const goalDef = PLANNER_GOAL_DISTANCES[input.goalDistance]
    const goalPace = input.goalSeconds / goalDef.km
    const fast = goalPace - 3
    const slow = goalPace + 3
    const raceNote = [
      '대회 전날: 준비물(번호표·칩·젤·복장·카본화) 점검, 탄수화물 충전, 취침 전 스트레칭 가볍게.',
      '대회 아침: 익숙한 음식만, 김밥처럼 소화가 더딘 음식은 피하기. 출발 30분 전 가벼운 조깅 + 스트라이드 3회.',
    ].join(' ')
    drafts[raceWeekday] = {
      kind: 'race',
      isKey: true,
      isRace: true,
      title: `${goalDef.label} 레이스 데이 — 목표 ${formatRaceTime(input.goalSeconds)} 도전`,
      main: [
        `목표 페이스: ${fmtPace(fast)}~${fmtPace(slow)}/km (평균 ${fmtPace(goalPace)}/km)`,
        input.goalDistance === 'full' || input.goalDistance === 'half'
          ? '전반: 목표보다 5~10초 여유 있게 · 중반 이후 목표 페이스 유지'
          : '전반 1~2km 과속 금지 · 중반부터 목표 페이스로',
        '5km(또는 30~40분)마다 에너지젤 + 물 · 카본화 착용 · 스파이크(트랙) 없음',
      ],
      paceText: `${fmtPace(fast)}~${fmtPace(slow)}/km`,
      hrText:
        input.goalDistance === 'full' || input.goalDistance === 'half'
          ? `${hrTextOf(hrZones, 'z3', 'subThreshold')} (Z3~역치 이하)`
          : `${hrTextOf(hrZones, 'race10k', 'vo2max')} (10K~VO₂max)`,
      distanceKm: goalDef.km,
      durationMin: Math.round(input.goalSeconds / 60),
      note: raceNote,
      strength: null,
    }

    const dayBefore = PLANNER_WEEKDAYS[(PLANNER_WEEKDAYS.indexOf(raceWeekday) + 6) % 7]
    drafts[dayBefore] = buildRestSession('휴식 · 준비물·복장 점검 · 탄수화물 충전 · 가벼운 스트레칭 10분')
    const twoBefore = PLANNER_WEEKDAYS[(PLANNER_WEEKDAYS.indexOf(raceWeekday) + 5) % 7]
    drafts[twoBefore] = buildEasySession(ctx, 4, 'easy', true, null)
    drafts[twoBefore].note = '대회 패턴과 똑같이 가볍게 풀기 — 조깅 20분 + 스트라이드 100m × 4 (80%).'
    const threeBefore = PLANNER_WEEKDAYS[(PLANNER_WEEKDAYS.indexOf(raceWeekday) + 4) % 7]
    drafts[threeBefore] = {
      ...buildIntervalBlock({
        ctx,
        meters: 400,
        key: 'I',
        minReps: 3,
        maxReps: 4,
        recoveryText: 'r 2분',
        recoverySecBetween: 120,
        recoveryMeters: 200,
        targetKm: 6,
      }),
      title: '자극 훈련: 400m × 3~4 (r 2분) + 200m × 2 (R)',
      note: '짧은 자극만 남기고 힘은 아낍니다. 페이스는 가볍게, 폼만 깨우기.',
      isKey: true,
      strength: null,
    }
    // 나머지 요일: 휴식 또는 아주 짧은 조깅
    const others: PlannerWeekday[] = PLANNER_WEEKDAYS.filter(
      (d) => !drafts[d] && d !== raceWeekday,
    )
    others.forEach((d, i) => {
      if (i === 0 && input.daysPerWeek >= 4) {
        drafts[d] = buildEasySession(ctx, 4, 'recovery', false, null)
        drafts[d].note = '아주 가볍게. 다리 피로를 풀 정도로만.'
      } else {
        drafts[d] = buildRestSession('휴식 · 폼롤러·스트레칭 가볍게 · 수면·수분 충분히')
      }
    })
  } else {
    // 일반 주: 볼륨 배분
    let longShare = LONG_SHARE[input.goalDistance][phase]
    const q1Share = qualityShareFor(input.goalDistance, phase)
    const q2Share = qualityDays.length === 2 ? q1Share * 0.85 : 0
    let easyShare = 1 - longShare - q1Share - q2Share
    // 이지런 날이 하루뿐이면(3일 훈련 등) 하루 볼륨이 과해지지 않게 32%로 제한하고 나머지는 장거리로 넘긴다(장거리 상한에 걸리면 자연히 감소)
    if (easyDays.size === 1 && easyShare > 0.32) {
      const excess = easyShare - 0.32
      easyShare = 0.32
      longShare += excess
    }
    let scale = 1
    if (easyDays.size === 0) {
      scale = 1 / (longShare + q1Share + q2Share)
      easyShare = 0
    } else if (easyShare < 0.15) {
      const total = longShare + q1Share + q2Share + 0.15
      scale = 1 / total
      easyShare = 0.15 / total
    }
    const longKm = trainingKm * longShare * scale
    // 4단계 강도·양 — 포인트(품질) 세션 목표 거리 배율. balanced(1)는 곱셈을 건너뛰어 기존과 100% 동일하다.
    //  · 부상 회복 중(recovering)이면 보수적 상한(0.85×)으로 낮춰 계산한다.
    const pointSessionFactor = resolvePlannerIntensityFactors(input).pointSessionFactor
    let q1Km = trainingKm * q1Share * scale
    let q2Km = trainingKm * q2Share * scale
    if (pointSessionFactor !== 1) {
      q1Km *= pointSessionFactor
      q2Km *= pointSessionFactor
    }

    const easyList = [...easyDays]
    const weights = easyList.map((_, i) => (i === 0 ? 1 : 0.9))
    const weightSum = weights.reduce((a, b) => a + b, 0) || 1

    // 포인트 요일: 품질 → 품질(있으면) → 장거리
    const q1 = buildQualitySession(ctx, 1, q1Km)
    let q1Note = q1.note
    const baseQualityNote =
      phase === 'hills'
        ? '업힐은 페이스보다 노력도(85~90%) 기준. 무릎·아킬레스 통증 있으면 평지 빌드업으로 대체.'
        : phase === 'vo2'
          ? '스파이크 착용 · 워밍업 조깅 + 드릴 후 시작. 앞 페이스를 끝까지 유지(힘듦의 크기를 유지).'
          : phase === 'specific'
            ? '카본화 착용 · 목표 페이스 감각을 몸에 익히기. 비·폭염 시 터널·트레드밀 대체.'
            : phase === 'taper'
              ? '줄인 거리가 아쉬워도 늘리지 않기. 짧게, 가볍게, 폼만 유지.'
              : '무리하지 말고 E 페이스 범위 안에서. 힘들면 한 템포 낮춰 유지.'
    q1Note = [q1Note, baseQualityNote, dietNote].filter(Boolean).join(' ') || null
    const qualityNoteHard =
      input.muscleCondition === 'recovering' || input.muscleCondition === 'sore'
        ? '통증이 있으면 인터벌 대신 휴식·수영·바이크로 대체하세요.'
        : null
    if (qualityNoteHard) q1Note = [q1Note, qualityNoteHard].join(' ')

    drafts[qualityDays[0]] = {
      kind: q1.kind,
      isKey: true,
      isRace: false,
      title: q1.title,
      main: q1.main,
      paceText: q1.paceText,
      hrText: q1.hrText,
      distanceKm: q1.distanceKm,
      durationMin: q1.durationMin,
      note: q1Note,
      strength: null,
    }

    if (qualityDays.length === 2) {
      const q2 = buildQualitySession(ctx, 2, q2Km)
      drafts[qualityDays[1]] = {
        kind: q2.kind,
        isKey: true,
        isRace: false,
        title: q2.title,
        main: q2.main,
        paceText: q2.paceText,
        hrText: q2.hrText,
        distanceKm: q2.distanceKm,
        durationMin: q2.durationMin,
        note: [q2.note, dietNote].filter(Boolean).join(' ') || null,
        strength: null,
      }
    }

    const long = buildLongSession(ctx, longKm)
    drafts[longDay] = {
      ...long,
      isRace: false,
      note: [long.note, dietNote].filter(Boolean).join(' ') || null,
    }

    // 이지 · 회복 · 휴식
    PLANNER_WEEKDAYS.forEach((d, i) => {
      if (drafts[d]) return
      // 주말(토·일)은 기본 휴식 쪽으로: easyDays 에 없으면 휴식
      if (easyDays.has(d)) {
        const share = easyShare > 0 ? (easyShare * weights[easyList.indexOf(d)]) / weightSum : 0
        const km = trainingKm * share
        const prevDay = PLANNER_WEEKDAYS[(i + 6) % 7]
        const prevIsQuality = qualityDays.includes(prevDay) || longDay === prevDay
        const variant: 'easy' | 'recovery' = (prevIsQuality || phase === 'taper') && km <= 7.5 ? 'recovery' : 'easy'
        const withStrides = variant === 'easy' && (phase === 'base' || phase === 'hills' || phase === 'endurance' || phase === 'vo2')
        const s = buildEasySession(ctx, km, variant, withStrides, takeStrength())
        const easyNote =
          variant === 'recovery'
            ? '회복 조깅 — 숨이 차지 않는 선. 폼롤러 & 스트레칭 30분(강도 5~8, 20~30초 × 3세트).'
            : phase === 'taper'
              ? '테이퍼 기간 — 짧게, 항상 여유를 남깁니다.'
              : '1일 1폼롤러 + 스트레칭 30분. 근육통 심하면 스트레칭도 보수적으로.'
        drafts[d] = {
          kind: s.kind,
          isKey: false,
          isRace: false,
          title: s.title,
          main: s.main,
          paceText: s.paceText,
          hrText: s.hrText,
          distanceKm: s.distanceKm,
          durationMin: s.durationMin,
          note: [s.note, easyNote].filter(Boolean).join(' '),
          strength: s.strength,
        }
      } else {
        // 휴식일 — 근력이 남아 있으면 휴식일에 근력 배치
        drafts[d] = buildRestSession(
          '휴식 · 다음 포인트 훈련 전날은 가벼운 마사지·스트레칭 미리 (당일엔 강한 스트레칭 금지).',
          takeStrength(),
        )
      }
    })
  }

  // 풀 기록형·스페셜 특화 단계 — 연속 피로 관리: 장거리 전날(D-1)에 짧은 템포를 넣어
  //  다음 날 LSD를 피곤한 다리로 이어 뛰게 한다 (전날 템포 → 익일 LSD).
  if (
    !isRaceWeek &&
    phase === 'specific' &&
    input.goalDistance === 'full' &&
    (args.programTier === 'competitive' || args.programTier === 'elite')
  ) {
    const preLongDay = PLANNER_WEEKDAYS[(PLANNER_WEEKDAYS.indexOf(longDay) + 6) % 7]
    const existing = drafts[preLongDay]
    if (!existing || existing.kind === 'rest') {
      const elitePrimer = args.programTier === 'elite'
      const primer = buildPrimerTempoSession(
        ctx,
        elitePrimer ? 15 : 12,
        elitePrimer ? 'M' : 'T',
        elitePrimer ? '연속 피로 시뮬레이션 D-1: MP 페이스 15분 → 내일 LSD' : '연속 피로 관리 D-1: 템포 12분 → 내일 LSD',
        elitePrimer ? ['consecutiveFatigue', 'mPace'] : ['consecutiveFatigue', 'tPace'],
      )
      drafts[preLongDay] = {
        kind: primer.kind,
        isKey: true,
        isRace: false,
        title: primer.title,
        main: primer.main,
        paceText: primer.paceText,
        hrText: primer.hrText,
        distanceKm: primer.distanceKm,
        durationMin: primer.durationMin,
        note: [
          primer.note,
          '내일 장거리(LSD)와 이어 붙이는 연속 피로 관리 — 오늘 템포로 다리를 피곤하게 만든 뒤 내일 장거리를 뛰어 대회 후반을 미리 견딥니다.',
        ]
          .filter(Boolean)
          .join(' '),
        strength: null,
      }
    }
  }

  const days: PlannerDay[] = PLANNER_WEEKDAYS.map((wd, i) => {
    const draft = drafts[wd] ?? buildRestSession('휴식')
    const date = addDaysKey(startDate, i)
    const note = draft.note
    return {
      date,
      weekday: wd,
      kind: draft.kind,
      kindLabel: PLANNER_DAY_KIND_LABELS[draft.kind],
      isKey: draft.isKey,
      isRace: Boolean(draft.isRace),
      title: draft.title,
      main: draft.main,
      paceText: draft.paceText,
      hrText: draft.hrText,
      distanceKm: round1(draft.distanceKm),
      durationMin: draft.durationMin,
      note,
      strength: draft.strength,
    }
  })

  const totalKm = round1(days.reduce((sum, d) => sum + d.distanceKm, 0))
  const keyDay = days.find((d) => d.isKey) ?? days.find((d) => d.kind !== 'rest')

  const theme = isRaceWeek
    ? '레이스 위크 — 목표 기록 도전'
    : isDeload
      ? `${phaseDef.name} · 디로딩 주간 (볼륨 25% 감소)`
      : `${phaseDef.name} ${phaseWeek}/${phaseWeeks}주차${isDeload ? '' : ''}`

  return {
    index,
    phase,
    phaseName: phaseDef.name,
    phaseWeek,
    phaseWeeks,
    isDeload,
    isRaceWeek,
    startDate,
    endDate,
    theme,
    focus: phaseDef.focus,
    totalKm,
    trainingKm: round1(trainingKm),
    keySession: keyDay ? `${keyDay.weekday} · ${keyDay.title}` : '-',
    weightKg: round1(weightKg),
    vdot,
    days,
  }
}

/* ------------------------------------------------------------------ */
/*  메인                                                               */
/* ------------------------------------------------------------------ */

export function buildTrainingPlan(rawInput: PlannerInput): TrainingPlan {
  const validation = validatePlannerInput(rawInput)
  if (!validation.ok) {
    throw new Error(validation.errors.join(' '))
  }
  const normalizedWeeksOverride =
    rawInput.weeksOverride != null && Number.isFinite(Number(rawInput.weeksOverride))
      ? Math.min(MAX_PLAN_WEEKS, Math.max(MIN_PLAN_WEEKS, Math.round(Number(rawInput.weeksOverride))))
      : null
  const input: PlannerInput = {
    ...rawInput,
    athleteName: (rawInput.athleteName ?? '').trim() || undefined,
    pointDays: normalizePointDays(rawInput.pointDays),
    currentDistance: rawInput.currentSeconds ? rawInput.currentDistance ?? null : null,
    currentSeconds: rawInput.currentSeconds ? Number(rawInput.currentSeconds) : null,
    weightTier: resolveWeightTier(rawInput.weightTier),
    weeksOverride: normalizedWeeksOverride,
    intensityMode: normalizePlannerIntensityMode(rawInput.intensityMode),
    runningExperience: normalizePlannerRunningExperience(rawInput.runningExperience),
    injuryStatus: normalizePlannerInjuryStatus(rawInput.injuryStatus),
  }

  const dur = PLANNER_DURATIONS[input.duration]
  const totalWeeks = normalizedWeeksOverride ?? dur.weeks
  const weekSlices = normalizedWeeksOverride
    ? buildWeekSlicesForWeeks(totalWeeks, input.goalDistance)
    : buildWeekSlices(input.duration, input.goalDistance)
  const goalDef = PLANNER_GOAL_DISTANCES[input.goalDistance]
  const goalMeters = RACE_DISTANCES[input.goalDistance as RaceDistanceKey].meters
  const goalPace = input.goalSeconds / goalDef.km

  const vdotPlan = resolveVdotPlan(input)
  // 목표 기록(VDOT)으로 3레벨 스페셜리스트 등급을 자동 판정 — 종목×등급 시그니처 메뉴 분기 기준
  const programTier = resolveRunnerProgramTier(input.goalDistance, vdotFromRace(goalMeters, input.goalSeconds))
  const weight = analyzeRunnerBody(input, totalWeeks)

  // 심박: 입력 최대심박수 → 나이 추정(208 − 0.7×나이) → 기본 175
  let hrMax = DEFAULT_HR_MAX
  let hrMaxSource: 'input' | 'age' | 'default' = 'default'
  if (input.maxHr != null && Number(input.maxHr) > 0) {
    hrMax = clampHrMax(Number(input.maxHr))
    hrMaxSource = 'input'
  } else if (input.age != null && Number(input.age) > 0) {
    hrMax = clampHrMax(Math.round(208 - 0.7 * Number(input.age)))
    hrMaxSource = 'age'
  }
  const hrZones = buildHrZones({ hrMax })
  const lt = buildLtRanges({ hrMax })

  const { volumes, notes: volumeNotes } = computeWeeklyTrainingKm(input, weekSlices)

  const weeks: PlannerWeek[] = weekSlices.map((ws, i) => {
    const weekVdot = weekVdotFor(input, ws, vdotPlan)
    return buildWeek({
      input,
      weekSlice: ws,
      totalWeeks,
      trainingKm: volumes[i],
      vdot: weekVdot,
      hrZones,
      weightKg: weight.weeklyWeights[i] ?? weight.currentKg,
      isDieting: weight.recommendedLossKg > 0,
      programTier,
    })
  })

  // 단계 요약 — weekSlices 를 그대로 묶는다(커스텀 주수 · 거리별 테이퍼 반영)
  const phases: PhaseSlice[] = []
  {
    let i = 0
    while (i < weekSlices.length) {
      const phaseId = weekSlices[i].phase
      let j = i
      while (j + 1 < weekSlices.length && weekSlices[j + 1].phase === phaseId) j += 1
      const blockWeeks = j - i + 1
      const def = PLANNER_PHASES[phaseId]
      const startWeek = weekSlices[i].index
      const endWeek = weekSlices[j].index
      phases.push({
        id: phaseId,
        name: def.name,
        shortName: def.shortName,
        focus: def.focus,
        coachNote: def.coachNote,
        startWeek,
        endWeek,
        weeks: blockWeeks,
        startDate: addDaysKey(input.startDate, (startWeek - 1) * 7),
        endDate: addDaysKey(input.startDate, endWeek * 7 - 1),
        sourceSessions: def.sourceSessions,
      })
      i = j + 1
    }
  }

  // 월간 요약
  const monthCounts = splitWeeksIntoMonths(totalWeeks)
  const months: PlannerMonth[] = []
  {
    let startWeek = 1
    monthCounts.forEach((count, mi) => {
      const endWeek = startWeek + count - 1
      const block = weeks.slice(startWeek - 1, endWeek)
      const kms = block.map((w) => w.totalKm)
      const avgWeeklyKm = round1(kms.reduce((a, b) => a + b, 0) / block.length)
      const peakWeeklyKm = round1(Math.max(...kms))
      const phaseNames = Array.from(new Set(block.map((w) => w.phaseName)))
      const keySessions = block
        .filter((w) => !w.isDeload)
        .map((w) => {
          const longDay = w.days.find((d) => d.kind === 'long') ?? w.days.find((d) => d.isRace)
          return `${w.index}주 ${w.keySession}${longDay ? ` / ${longDay.weekday} ${longDay.title}` : ''}`
        })
        .slice(0, 4)
      const focus =
        block.find((w) => w.isRaceWeek)?.phaseName === '테이퍼링' && endWeek === totalWeeks
          ? `${block[0].focus} → 레이스 데이`
          : block[Math.floor(block.length / 2)].focus
      months.push({
        index: mi + 1,
        label: `${mi + 1}개월차 (${startWeek}~${endWeek}주)`,
        startWeek,
        endWeek,
        startDate: weeks[startWeek - 1].startDate,
        endDate: weeks[endWeek - 1].endDate,
        phaseNames,
        avgWeeklyKm,
        peakWeeklyKm,
        keySessions,
        weightMilestoneKg: weight.monthlyMilestones[mi]?.weightKg ?? weight.currentKg,
        focus,
      })
      startWeek = endWeek + 1
    })
  }

  // 경고 모아두기
  const warnings: PlannerWarning[] = []
  weight.warnings.forEach((text) => warnings.push({ level: 'warn', text }))
  vdotPlan.warnings.forEach((text) => warnings.push({ level: 'warn', text }))
  if (input.duration === '1m' && (input.goalDistance === 'full' || input.goalDistance === 'half')) {
    warnings.push({
      level: 'info',
      text: '1개월 일정은 이미 주간 40km 이상 베이스가 있는 러너 기준입니다. 베이스가 부족하면 거리주를 줄이고 완주 목표로 조정하세요.',
    })
  }
  if (input.muscleCondition === 'recovering' || input.muscleCondition === 'sore') {
    warnings.push({
      level: 'danger',
      text: '부상·근육통 주의 상태입니다 — 통증이 있는 날의 품질 훈련은 휴식·수영·바이크로 대체하고, 통증이 2주 이상 이어지면 병원·전문가 확인을 권합니다.',
    })
  }
  if (input.goalDistance === 'full' && input.goalSeconds < 2 * 3600 + 30 * 60) {
    warnings.push({
      level: 'info',
      text: 'Sub 2:30 이내 풀코스는 엘리트 영역입니다. 주간 100km 이상의 베이스와 함께 전문 코치의 직접 관리가 필요합니다.',
    })
  }
  volumeNotes.forEach((text) => warnings.push({ level: 'info', text }))
  // 4단계 강도·양 — very_aggressive(매우 공격적)는 부상 주의 경고를 함께 남긴다(intensityWarning 플래그).
  const intensityMode = normalizePlannerIntensityMode(input.intensityMode)
  const intensityProfile = PLANNER_INTENSITY_PROFILES[intensityMode]
  if (intensityProfile.injuryWarning) {
    warnings.push({ level: 'warn', text: getMessages('ko').plannerIntensity.veryAggressiveWarning })
  }
  // 러닝 경력 · 부상 이력 안전 경고 — 미지정이면 빈 배열(기존 경고 100% 동일).
  const safetyWarnings = buildPlannerSafetyWarnings(input, 'ko')
  safetyWarnings.forEach((w) => warnings.push({ level: w.level, text: w.text }))

  // goal pace label
  const goalPaceRounded = Math.round(goalPace)
  return {
    input,
    weeksCount: totalWeeks,
    goal: {
      distance: input.goalDistance,
      label: goalDef.label,
      km: goalDef.km,
      seconds: input.goalSeconds,
      timeLabel: formatRaceTime(input.goalSeconds),
      paceSecKm: goalPaceRounded,
      paceLabel: `${fmtPace(goalPaceRounded)}/km`,
    },
    vdot: vdotPlan,
    hr: { hrMax, hrMaxSource, zones: hrZones, lt },
    weight,
    phases,
    weeks,
    months,
    warnings,
    principles: ONESTEP_COACHING_RULES,
    sources: PLANNER_SOURCE_SERIES,
    sourceTotals: PLANNER_SOURCE_TOTALS,
    eliteStrengthMode: rawInput.eliteStrengthMode === true,
    intensityMode,
    intensityWarning: intensityProfile.injuryWarning,
    runningExperience: input.runningExperience ?? null,
    injuryStatus: input.injuryStatus ?? null,
    safetyWarnings,
    programTier,
  }
}

/* ------------------------------------------------------------------ */
/*  화면 표시 도우미                                                     */
/* ------------------------------------------------------------------ */

export const PACE_ZONE_LABELS: Record<PaceKey, { name: string; purpose: string; hrKey: PaceKey }> = {
  E: { name: 'Easy', purpose: '회복 · 유산소 베이스', hrKey: 'E' },
  M: { name: 'Marathon', purpose: '마라톤 페이스 · 지속주', hrKey: 'M' },
  T: { name: 'Threshold', purpose: '젖산역치 · 템포', hrKey: 'T' },
  I: { name: 'Interval', purpose: 'VO₂max 인터벌', hrKey: 'I' },
  R: { name: 'Repetition', purpose: '스피드 · 러닝이코노미', hrKey: 'R' },
}

export type PaceTableRow = {
  key: PaceKey
  name: string
  purpose: string
  rangeLabel: string
  lap400: string
  lap1000: string
  lap2000: string
  hrLabel: string
}

export function buildPaceTable(vdotResult: VdotResult, hrZones: HrZone[]): PaceTableRow[] {
  return (['E', 'M', 'T', 'I', 'R'] as PaceKey[]).map((key) => {
    const range = paceRangeOf(vdotResult, key)
    const hr = hrTextFor(hrZones, key)
    return {
      key,
      name: PACE_ZONE_LABELS[key].name,
      purpose: PACE_ZONE_LABELS[key].purpose,
      rangeLabel: fmtPaceRange(range),
      lap400: lapRangeText(range, 400),
      lap1000: lapRangeText(range, 1000),
      lap2000: lapRangeText(range, 2000),
      hrLabel: hr ?? '심박 목표 없음 (폼·회전 중심)',
    }
  })
}

export function formatDurationLabel(minutes: number | null): string {
  /* minutes → "1시간 20분" */

  if (minutes == null || minutes <= 0) return '-'
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return h > 0 ? `${h}시간 ${m}분` : `${m}분`
}

export function formatKm(v: number): string {
  return `${Number.isInteger(v) ? v : v.toFixed(1)}km`
}

export { formatRaceTime, formatPace }
