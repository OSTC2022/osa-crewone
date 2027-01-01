/**
 * 내 훈련 플랜 v2 — 컨디션 피드백 → 강도 자동 조절 · 한 줄 요약 문구 (순수 도메인 로직)
 *
 *  · 회원이 고른 컨디션(객관식 4개)에 따라 4단계 강도·양(intensityMode)을 자동 조절한다.
 *      - good(좋음)          → 선택한 강도 그대로
 *      - slightly_tired(약간 피곤) → 한 단계 아래로 (매우 공격적→공격적→보통→보수적)
 *      - sore(근육통·주의)    → 보수적 상한 (conservative)
 *      - recovery(회복 필요)  → 보수적 상한 (conservative)
 *  · DB·브라우저 없이 동작 — 서버 API · 클라이언트 폼 · 단위 테스트가 같은 함수를 쓴다.
 */
import { getMessages } from '@/lib/i18n/messages'
import { normalizePlannerIntensityMode, type PlannerIntensityMode } from '@/lib/training-planner'

/** 컨디션 피드백 객관식 4개 */
export const SELF_PLAN_CONDITIONS = ['good', 'slightly_tired', 'sore', 'recovery'] as const
export type SelfPlanCondition = (typeof SELF_PLAN_CONDITIONS)[number]
export const SELF_PLAN_DEFAULT_CONDITION: SelfPlanCondition = 'good'

/** 강도 단계 (약 → 강) */
export const SELF_PLAN_INTENSITY_ORDER: readonly PlannerIntensityMode[] = [
  'conservative',
  'balanced',
  'aggressive',
  'very_aggressive',
]

export function isSelfPlanCondition(value: unknown): value is SelfPlanCondition {
  return typeof value === 'string' && (SELF_PLAN_CONDITIONS as readonly string[]).includes(value)
}

export function normalizeSelfPlanCondition(value: unknown): SelfPlanCondition {
  return isSelfPlanCondition(value) ? value : SELF_PLAN_DEFAULT_CONDITION
}

/** 컨디션 피드백에 따라 강도 자동 조절 — 결과는 항상 유효한 4단계 중 하나 */
export function adjustIntensityForCondition(
  choice: PlannerIntensityMode | string | null | undefined,
  condition: SelfPlanCondition | string | null | undefined,
): PlannerIntensityMode {
  const base = normalizePlannerIntensityMode(choice)
  const cond = normalizeSelfPlanCondition(condition)
  if (cond === 'good') return base
  if (cond === 'slightly_tired') {
    const idx = SELF_PLAN_INTENSITY_ORDER.indexOf(base)
    return SELF_PLAN_INTENSITY_ORDER[Math.max(0, idx - 1)]
  }
  // sore · recovery — 보수적 상한으로 자동 조절
  return 'conservative'
}

/** 컨디션 표시 라벨 — 좋음 / 약간 피곤 / 근육통·주의 / 회복 필요 */
export function selfPlanConditionLabel(condition: SelfPlanCondition | string | null | undefined, locale?: string | null): string {
  const t = getMessages(locale).selfPlan
  switch (normalizeSelfPlanCondition(condition)) {
    case 'slightly_tired':
      return t.conditionSlightlyTired
    case 'sore':
      return t.conditionSore
    case 'recovery':
      return t.conditionRecovery
    default:
      return t.conditionGood
  }
}

/**
 * 컨디션으로 강도가 실제로 바뀌었을 때의 한 줄 안내 — 바뀌지 않았으면 null.
 *  · 화면(폼·/my-plan)에서 “왜 강도가 조절됐는지” 짧게 보여 준다.
 */
export function selfPlanConditionNote(
  choice: PlannerIntensityMode | string | null | undefined,
  condition: SelfPlanCondition | string | null | undefined,
  locale?: string | null,
): string | null {
  const base = normalizePlannerIntensityMode(choice)
  const cond = normalizeSelfPlanCondition(condition)
  const effective = adjustIntensityForCondition(base, cond)
  if (effective === base) return null
  const t = getMessages(locale).selfPlan
  if (cond === 'slightly_tired') return t.conditionHintSlightlyTired
  if (cond === 'sore') return t.conditionHintSore
  if (cond === 'recovery') return t.conditionHintRecovery
  return null
}

/** 한 줄 요약 바 조각 — [목표 · D-N · 주N일 · 강도] */
export type SelfPlanSummaryParts = {
  goal: string
  dday: string
  days: string
  intensity: string
}

export function buildSelfPlanSummaryParts(args: {
  goalLabel: string
  ddayLabel: string | null
  daysPerWeek: number | null
  intensityLabel: string
}): SelfPlanSummaryParts {
  const goal = String(args.goalLabel ?? '').trim()
  const dday = String(args.ddayLabel ?? '').trim()
  const days = Number.isFinite(Number(args.daysPerWeek)) && Number(args.daysPerWeek) > 0 ? `주 ${Math.round(Number(args.daysPerWeek))}일` : ''
  const intensity = String(args.intensityLabel ?? '').trim()
  return { goal, dday, days, intensity }
}

/** 한 줄 요약 바 텍스트 — "서울 마라톤 · D-54 · 주 5일 · 강도 보통" (빈 조각은 건너뛴다) */
export function formatSelfPlanSummaryLine(parts: SelfPlanSummaryParts): string {
  return [parts.goal, parts.dday, parts.days, parts.intensity].filter((s) => s.length > 0).join(' · ')
}

/** 생성·수정 화면(클라이언트)이 쓰는 값 묶음 — 서버 SelfPlanInitial 도 같은 모양에서 출발한다 */
export type SelfPlanFormValues = {
  goalDistance: '10k' | 'half' | 'full'
  goalSeconds: number
  currentDistance: '5k' | '10k' | 'half' | 'full' | null
  currentSeconds: number | null
  daysPerWeek: number
  pointDays: Array<'월' | '화' | '수' | '목' | '금' | '토' | '일'>
  duration: '6m' | '5m' | '4m' | '3m' | '2m' | '1m'
  raceDate: string
  mainName: string
  mainRaceId: string | null
  subs: Array<{ name: string; date: string; distance: '10k' | 'half' | 'other'; intensity: 'training' | 'check' | 'lsd' }>
  intensityChoice: 'conservative' | 'balanced' | 'aggressive' | 'very_aggressive'
  condition: SelfPlanCondition
  runningExperience: 'beginner' | 'intermediate' | 'experienced' | null
  injuryStatus: 'none' | 'minor' | 'recovering' | null
  gender: 'male' | 'female'
  heightCm: number | null
  weightKg: number | null
}
