/**
 * 맞춤 훈련 스케줄 — 카톡 복사용 텍스트 / CSV 내보내기 (순수 함수).
 */

import { PLANNER_DAY_KIND_LABELS, formatDurationLabel, formatKm, type PlannerWeek, type TrainingPlan } from '@/lib/training-planner'

function weekMonthIndex(plan: TrainingPlan, weekIndex: number): number {
  const m = plan.months.find((month) => weekIndex >= month.startWeek && weekIndex <= month.endWeek)
  return m?.index ?? 1
}

function compactDate(dateKey: string): string {
  const [, mm, dd] = dateKey.split('-')
  return `${Number(mm)}/${Number(dd)}`
}

function weekHeader(plan: TrainingPlan, week: PlannerWeek): string {
  const name = plan.input.athleteName ? `${plan.input.athleteName} ` : ''
  const deload = week.isDeload ? ' · 디로딩' : ''
  return `${name}${week.index}주차 (${compactDate(week.startDate)}~${compactDate(week.endDate)}) · ${week.theme}${deload} · 주간 ${formatKm(week.totalKm)} · 체중 ${week.weightKg}kg`
}

/** 주간 카톡 복사용 텍스트 */
export function buildWeekCopyText(plan: TrainingPlan, weekIndex: number): string {
  const week = plan.weeks.find((w) => w.index === weekIndex) ?? plan.weeks[0]
  const lines: string[] = []
  lines.push(`[크루원 맞춤 훈련] ${plan.goal.label} 목표 ${plan.goal.timeLabel} (${plan.goal.paceLabel})`)
  lines.push(weekHeader(plan, week))
  lines.push('')
  for (const day of week.days) {
    const dist = day.kind === 'rest' ? '' : ` · ${formatKm(day.distanceKm)}`
    const dur = day.durationMin ? ` (${formatDurationLabel(day.durationMin)})` : ''
    lines.push(`■ ${day.weekday} ${compactDate(day.date)} · ${day.kindLabel}${dist}${dur}`)
    lines.push(`   ${day.title}`)
    for (const m of day.main) lines.push(`   - ${m}`)
    if (day.paceText && day.kind !== 'rest') lines.push(`   페이스: ${day.paceText}`)
    if (day.hrText && day.kind !== 'rest') lines.push(`   심박: ${day.hrText}`)
    if (day.strength) lines.push(`   ${day.strength}`)
    if (day.note) lines.push(`   ※ ${day.note}`)
    lines.push('')
  }
  lines.push('공통: 1일 1폼롤러+스트레칭 30분 · 근육통 심하면 강도 조절 · 다이어트 시 에너지젤·물 챙기기')
  return lines.join('\n')
}

/** 월간 카톡 복사용 텍스트 */
export function buildMonthCopyText(plan: TrainingPlan, monthIndex: number): string {
  const month = plan.months.find((m) => m.index === monthIndex) ?? plan.months[0]
  const lines: string[] = []
  lines.push(`[크루원 맞춤 훈련] ${plan.goal.label} 목표 ${plan.goal.timeLabel} · ${month.label}`)
  lines.push(`기간: ${month.startDate} ~ ${month.endDate} · 단계: ${month.phaseNames.join(' → ')}`)
  lines.push(`주간 거리: 평균 ${month.avgWeeklyKm}km · 피크 ${month.peakWeeklyKm}km`)
  lines.push(`권장 체중(월말): ${month.weightMilestoneKg}kg`)
  lines.push(`핵심: ${month.focus}`)
  lines.push('')
  lines.push('주차별 포인트 훈련')
  for (let w = month.startWeek; w <= month.endWeek; w += 1) {
    const week = plan.weeks[w - 1]
    lines.push(`- ${week.index}주 (${compactDate(week.startDate)}~${compactDate(week.endDate)}) ${week.theme} · ${formatKm(week.totalKm)} · ${week.keySession}${week.isDeload ? ' [디로딩]' : ''}`)
  }
  return lines.join('\n')
}

function csvEscape(value: string | number | null | undefined): string {
  const text = value == null ? '' : String(value)
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

/** 일간 상세 CSV (Excel에서 바로 열림 — UTF-8 BOM 포함) */
export function buildPlanCsv(plan: TrainingPlan): string {
  const header = [
    '회원',
    '개월차',
    '주차',
    '날짜',
    '요일',
    '단계',
    '주제',
    '구분',
    '훈련',
    '거리(km)',
    '시간(분)',
    '페이스',
    '심박',
    '메인 내용',
    '보강',
    '코칭 메모',
  ]
  const rows: string[] = [header.join(',')]
  for (const week of plan.weeks) {
    const monthIdx = weekMonthIndex(plan, week.index)
    for (const day of week.days) {
      rows.push(
        [
          plan.input.athleteName ?? '',
          monthIdx,
          week.index,
          day.date,
          day.weekday,
          week.phaseName,
          week.theme,
          PLANNER_DAY_KIND_LABELS[day.kind],
          day.title,
          day.distanceKm,
          day.durationMin ?? '',
          day.paceText ?? '',
          day.hrText ?? '',
          day.main.join(' / '),
          day.strength ?? '',
          day.note ?? '',
        ]
          .map(csvEscape)
          .join(','),
      )
    }
  }
  return `\ufeff${rows.join('\r\n')}`
}

/** CSV 파일명 예: 크루원_맞춤훈련_홍길동_풀_목표3-30_6개월.csv */
export function buildPlanFileName(plan: TrainingPlan): string {
  const who = (plan.input.athleteName ?? '크루원').replace(/[\\/:*?"<>|\s]+/g, '')
  const goal = plan.goal.label.replace(/\s+/g, '')
  const time = plan.goal.timeLabel.replace(/:/g, '-')
  const dur = `${plan.weeksCount}주`
  return `크루원_맞춤훈련_${who}_${goal}_${time}_${dur}.csv`
}
