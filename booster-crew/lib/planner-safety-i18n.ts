/**
 * 러닝 경력 · 부상 이력 · 단기 플랜 안내 문구 도우미 — KO/EN (lib/i18n/messages.ts plannerSafety).
 *
 *  · 순수 모듈(React·DOM 없음) — 서버·클라이언트·단위 테스트가 함께 쓴다.
 *  · 알 수 없는 값·없음(null/undefined)은 미지정으로 본다 — 기존 계산·표시를 바꾸지 않는다.
 */
import { formatMessage, getMessages } from '@/lib/i18n/messages'
import {
  isShortPlanWeeks,
  normalizePlannerInjuryStatus,
  normalizePlannerRunningExperience,
  shortPlanNoticeTone,
  type PlannerInjuryStatus,
  type PlannerRunningExperience,
  type PlannerSafetyWarningItem,
} from '@/lib/training-planner'

/** 러닝 경력 표시 라벨 — 미지정·알 수 없는 값이면 null */
export function plannerRunningExperienceLabel(value: unknown, locale?: string | null): string | null {
  const key = normalizePlannerRunningExperience(value)
  if (!key) return null
  const t = getMessages(locale).plannerSafety
  const map: Record<PlannerRunningExperience, string> = {
    beginner: t.experienceBeginner,
    intermediate: t.experienceIntermediate,
    experienced: t.experienceExperienced,
  }
  return map[key]
}

/** 부상 상태 표시 라벨 — 미지정·알 수 없는 값이면 null */
export function plannerInjuryStatusLabel(value: unknown, locale?: string | null): string | null {
  const key = normalizePlannerInjuryStatus(value)
  if (!key) return null
  const t = getMessages(locale).plannerSafety
  const map: Record<PlannerInjuryStatus, string> = {
    none: t.injuryNone,
    minor: t.injuryMinor,
    recovering: t.injuryRecovering,
  }
  return map[key]
}

/** /my-plan 요약 배지 — 입력된 러닝 경력 · 부상 상태만 순서대로 돌려준다 */
export function plannerSafetyBadges(
  input: { runningExperience?: unknown; injuryStatus?: unknown },
  locale?: string | null,
): string[] {
  const t = getMessages(locale).plannerSafety
  const out: string[] = []
  const exp = plannerRunningExperienceLabel(input.runningExperience, locale)
  if (exp) out.push(formatMessage(t.badgeExperience, { label: exp }))
  const injury = plannerInjuryStatusLabel(input.injuryStatus, locale)
  if (injury) out.push(formatMessage(t.badgeInjury, { label: injury }))
  return out
}

/** 4~9주 단기 플랜 안내 — 대상 아니면 null. 입문자 + 단기는 warn(주황), 그 외 info(하늘) */
export function plannerShortPlanNotice(
  weeks: unknown,
  runningExperience: unknown,
  locale?: string | null,
): { tone: 'info' | 'warn'; text: string } | null {
  if (!isShortPlanWeeks(weeks)) return null
  const t = getMessages(locale).plannerSafety
  const tone = shortPlanNoticeTone(weeks, normalizePlannerRunningExperience(runningExperience))
  return { tone: tone === 'warn' ? 'warn' : 'info', text: tone === 'warn' ? t.shortPlanBeginnerWarn : t.shortPlanNotice }
}

/** 안전 경고 배너 className — danger(장미) / warn(주황) 공통 톤 */
export function plannerSafetyWarningClass(level: PlannerSafetyWarningItem['level']): string {
  return level === 'danger'
    ? 'rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11.5px] leading-relaxed font-bold break-keep text-rose-800'
    : 'rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-[11.5px] leading-relaxed font-bold break-keep text-orange-800'
}
