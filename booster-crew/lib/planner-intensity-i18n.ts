/**
 * 4단계 훈련 강도·양(intensityMode) 표시 문구 도우미 — KO/EN (lib/i18n/messages.ts plannerIntensity).
 *
 *  · 순수 모듈(React·DOM 없음) — 서버·클라이언트·단위 테스트가 함께 쓴다.
 *  · 알 수 없는 값·없음(null/undefined)은 기존과 같은 balanced(보통) 로 하위호환한다.
 */
import { formatMessage, getMessages } from '@/lib/i18n/messages'

export type PlannerIntensityModeKey =
  | 'conservative'
  | 'balanced'
  | 'aggressive'
  | 'very_aggressive'

export type PlannerIntensityCopyKey = 'conservative' | 'balanced' | 'aggressive' | 'veryAggressive'

/** intensityMode → messages.plannerIntensity 키(값) 매핑 */
export function plannerIntensityCopyKey(mode: unknown): PlannerIntensityCopyKey {
  if (mode === 'conservative') return 'conservative'
  if (mode === 'aggressive') return 'aggressive'
  if (mode === 'very_aggressive') return 'veryAggressive'
  return 'balanced'
}

/** 표시 라벨 — 보수적 / 보통 / 공격적 / 매우 공격적 (EN: Conservative / Balanced / Aggressive / Very aggressive) */
export function plannerIntensityLabel(mode: unknown, locale?: string | null): string {
  const t = getMessages(locale).plannerIntensity
  return t[plannerIntensityCopyKey(mode)]
}

/** 한 줄 설명 — 계수·방향 안내 */
export function plannerIntensityHint(mode: unknown, locale?: string | null): string {
  const t = getMessages(locale).plannerIntensity
  const key = plannerIntensityCopyKey(mode)
  if (key === 'conservative') return t.conservativeHint
  if (key === 'aggressive') return t.aggressiveHint
  if (key === 'veryAggressive') return t.veryAggressiveHint
  return t.balancedHint
}

/** 강도 배지 — "강도 보통" / "Intensity Balanced" */
export function plannerIntensityBadge(mode: unknown, locale?: string | null): string {
  const t = getMessages(locale).plannerIntensity
  return formatMessage(t.modeBadge, { label: plannerIntensityLabel(mode, locale) })
}

/** very_aggressive 경고 문구 — 그 외에는 null */
export function plannerIntensityWarning(mode: unknown, locale?: string | null): string | null {
  if (plannerIntensityCopyKey(mode) !== 'veryAggressive') return null
  return getMessages(locale).plannerIntensity.veryAggressiveWarning
}
