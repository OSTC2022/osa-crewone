import { MUSCLE_CONDITION_LABELS, PLANNER_DURATIONS, PLANNER_WEIGHT_TIERS, resolveWeightTier, weightTierBandFor } from '@/lib/training-planner-patterns'
import { formatDurationLabel, formatKm, type TrainingPlan } from '@/lib/training-planner'

/** 인쇄(PDF 저장) 전용 블록 — 화면에서는 숨기고 print 에서만 보인다 */
export function PlannerPrintBlock({ plan }: { plan: TrainingPlan }) {
  const dur = PLANNER_DURATIONS[plan.input.duration]
  const w = plan.weight
  const tier = resolveWeightTier(w.tier)
  const tierBand = weightTierBandFor(tier, plan.input.gender)
  const bodyFatLow = w.band.bodyFatLow ?? tierBand.bodyFatLow
  const bodyFatHigh = w.band.bodyFatHigh ?? tierBand.bodyFatHigh
  return (
    <div data-print-only className="hidden text-[10.5px] leading-snug text-black">
      <div className="mb-2 border-b border-slate-300 pb-2">
        <p className="text-[16px] font-extrabold">
          크루원 맞춤 훈련 스케줄{plan.input.athleteName ? ` — ${plan.input.athleteName}` : ''}
        </p>
        <p className="mt-0.5 text-[11px]">
          {plan.goal.label} 목표 {plan.goal.timeLabel} ({plan.goal.paceLabel}) · {dur.label} {plan.weeksCount}주 (
          {plan.weeks[0].startDate} ~ {plan.weeks[plan.weeks.length - 1].endDate}) · 트레이닝 랩 지수 {plan.vdot.goalVdot.toFixed(1)}
          {plan.vdot.currentVdot != null ? ` (시작 ${plan.vdot.startVdot.toFixed(1)} → 최종 ${plan.vdot.endVdot.toFixed(1)})` : ''}
        </p>
        <p className="text-[11px]">
          체중 {w.currentKg}kg · BMI {w.bmi.toFixed(1)} · 적정 {w.band.lowKg.toFixed(1)}~{w.band.highKg.toFixed(1)}kg ({PLANNER_WEIGHT_TIERS[tier].label} · BMI{' '}
          {w.band.lowBmi}~{w.band.highBmi} · 체지방 참고 {bodyFatLow}~{bodyFatHigh}%) ·{' '}
          {w.recommendedLossKg > 0 ? `권장 감량 −${w.recommendedLossKg}kg (목표 ${w.targetKg}kg, 주당 ${w.weeklyRateKg}kg)` : w.statusLabel}
          {' · '}최대심박수 {plan.hr.hrMax} bpm
        </p>
        <p className="text-[11px]">
          포인트 요일: {plan.input.pointDays.join('·')} · 주당 {plan.input.daysPerWeek}일 · 근력 {plan.input.strengthLevel}/5 ·{' '}
          {MUSCLE_CONDITION_LABELS[plan.input.muscleCondition].split(' — ')[0]}
        </p>
        <p className="mt-0.5 text-[10px]">
          단계: {plan.phases.map((p) => `${p.name} ${p.startWeek}~${p.endWeek}주`).join(' → ')}
        </p>
      </div>

      {plan.weeks.map((week) => (
        <div key={week.index} className="mb-2 break-inside-avoid border-b border-slate-200 pb-1.5">
          <p className="text-[11px] font-extrabold">
            {week.index}주차 ({week.startDate}~{week.endDate}) · {week.theme} · 주간 {formatKm(week.totalKm)} · 체중 {week.weightKg}kg
            {week.isDeload ? ' · 디로딩' : ''}
          </p>
          <table className="w-full border-collapse text-[10px]">
            <tbody>
              {week.days.map((day) => (
                <tr key={day.date} className="align-top">
                  <td className="w-[54px] whitespace-nowrap py-0.5 pr-1 font-bold">
                    {day.weekday} {day.date.slice(5).replace('-', '/')}
                  </td>
                  <td className="w-[112px] whitespace-nowrap py-0.5 pr-1">
                    {day.kindLabel}
                    {day.kind !== 'rest' ? ` · ${formatKm(day.distanceKm)}` : ''}
                    {day.durationMin ? ` · ${formatDurationLabel(day.durationMin)}` : ''}
                  </td>
                  <td className="py-0.5 pr-1">
                    <b>{day.title}</b>
                    {day.main.length > 0 ? ` — ${day.main.join(' / ')}` : ''}
                    {day.paceText ? ` [페이스 ${day.paceText}]` : ''}
                    {day.hrText ? ` [심박 ${day.hrText}]` : ''}
                    {day.strength ? ` [보강 ${day.strength}]` : ''}
                    {day.note ? ` ※ ${day.note}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      <p className="text-[9.5px] text-slate-600">
        공통: 1일 1폼롤러+스트레칭 30분 · 근육통 심하면 강도 조절 · 다이어트 시 에너지젤·물 챙기기 · 페이스 기준 Daniels&apos; Running Formula
        (VDOT®는 The Run SMART Project, LLC의 등록상표)
      </p>
    </div>
  )
}
