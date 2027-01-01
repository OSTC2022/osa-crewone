'use client'

import { useState } from 'react'
import {
  BMI_BODYFAT_NOTE,
  PLANNER_DURATIONS,
  PLANNER_WEEKDAYS,
  PLANNER_WEIGHT_TIERS,
  resolveWeightTier,
  weightTierBandFor,
} from '@/lib/training-planner-patterns'
import {
  buildPaceTable,
  formatRaceTime,
  type TrainingPlan,
} from '@/lib/training-planner'
import { buildEliteNutritionSummary } from '@/lib/elite-nutrition-periodization'
import { buildAnkleStiffnessSummary } from '@/lib/elite-ankle-stiffness'
import { Card, CardTitle } from './planner-ui'

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-sky-100 bg-sky-50/50 px-3 py-2.5">
      <p className="text-[11px] font-semibold text-sky-700/80">{label}</p>
      <p className="mt-0.5 text-[17px] font-extrabold leading-tight tabular-nums text-slate-900 sm:text-lg">{value}</p>
      {sub ? <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{sub}</p> : null}
    </div>
  )
}

const WARN_STYLES: Record<string, string> = {
  danger: 'border-rose-200 bg-rose-50 text-rose-800',
  warn: 'border-amber-200 bg-amber-50 text-amber-800',
  info: 'border-sky-200 bg-sky-50 text-sky-800',
}

export function PlannerOverview({
  plan,
  totalPeriod,
  showEliteNutrition = false,
  showEliteStrength = false,
  blindStrength = false,
}: {
  plan: TrainingPlan
  /** 주간 공개 모드에서 plan.weeks 가 공개 주차만 담긴 때 — 전체 기간 표시용 */
  totalPeriod?: { startDate: string; endDate: string; weeksCount: number }
  /** 총관리자 플래너(/pace/planner) 전용 — 영양·체성분 주기화 요약 블록(회원 화면·가이드 탭에서는 숨김) */
  showEliteNutrition?: boolean
  /** 총관리자 플래너(/pace/planner) 전용 — ⚡ 엘리트 탄력·발목 강성 모드 주간 배치 요약(회원 화면·가이드 탭에서는 숨김) */
  showEliteStrength?: boolean
  /** 🔒 일반 회원(비관리자) 보강운동 블라인드 — 근력 원칙·근력 문구를 숨긴다 */
  blindStrength?: boolean
}) {
  const [showPrinciples, setShowPrinciples] = useState(false)
  const principles = blindStrength ? plan.principles.filter((rule) => rule.id !== 'strength') : plan.principles
  // 🔒 일반 회원 보강운동 블라인드 — 근력·보강 문구가 들어간 경고·근거 줄과 분석 출처 표는 숨긴다
  const textBlind = (text: string) => !blindStrength || !/(근력|보강)/.test(text)
  const warnings = plan.warnings.filter((item) => textBlind(item.text))
  const dur = PLANNER_DURATIONS[plan.input.duration]
  const w = plan.weight
  const eliteNutrition = showEliteNutrition
    ? buildEliteNutritionSummary({
        weightTier: resolveWeightTier(w.tier),
        gender: plan.input.gender,
        currentWeightKg: w.currentKg,
        targetWeightKg: w.targetKg,
        weekPhases: plan.weeks.map((wk) => ({ index: wk.index, phase: wk.phase })),
        totalWeeks: totalPeriod?.weeksCount ?? plan.weeksCount,
      })
    : null
  // 엘리트 코칭 엔진 2단계 — 모드 ON 일 때만 주간 배치 요약(3축 처방·안전 기준·근거)을 총관리자 화면에 보여 준다
  const eliteStrength =
    showEliteStrength && plan.eliteStrengthMode === true
      ? buildAnkleStiffnessSummary({
          weeks: plan.weeks.map((wk) => ({
            index: wk.index,
            phase: wk.phase,
            days: wk.days.map((d) => ({ date: d.date, kind: d.kind, isRace: d.isRace })),
          })),
          totalWeeks: totalPeriod?.weeksCount ?? plan.weeksCount,
          tier: resolveWeightTier(w.tier),
          muscleCondition: plan.input.muscleCondition,
        })
      : null
  const ankleHeldByMuscle =
    plan.input.muscleCondition === 'recovering' || plan.input.muscleCondition === 'sore'
  // 저장된 기존 플랜(수준·체지방 범위 필드 없음)은 일반 건강 기준으로 하위호환 표시
  const weightTier = resolveWeightTier(w.tier)
  const weightTierLabel = PLANNER_WEIGHT_TIERS[weightTier].label
  const tierBandFallback = weightTierBandFor(weightTier, plan.input.gender)
  const bodyFatLow = w.band.bodyFatLow ?? tierBandFallback.bodyFatLow
  const bodyFatHigh = w.band.bodyFatHigh ?? tierBandFallback.bodyFatHigh
  const bmiBodyFatNote = w.bmiBodyFatNote ?? BMI_BODYFAT_NOTE
  const tierSafetyNote = w.tierSafetyNote ?? null
  const bodyFatNote = w.bodyFatNote ?? null
  const v = plan.vdot
  const gapMode = v.currentVdot != null && Math.abs(v.endVdot - v.startVdot) > 0.05
  const goalTable = buildPaceTable(v.goalResult, plan.hr.zones)
  const startTable = buildPaceTable(v.startResult, plan.hr.zones)
  const showStartCol = gapMode
  const hrSourceText =
    plan.hr.hrMaxSource === 'input'
      ? '직접 입력'
      : plan.hr.hrMaxSource === 'age'
        ? `나이 ${plan.input.age}세 추정 (208 − 0.7×나이)`
        : '기본값 175 (나이·최대심박수 미입력)'

  return (
    <div className="space-y-3">
      {/* KPI */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Kpi label="목표 기록" value={plan.goal.timeLabel} sub={`${plan.goal.label} · ${plan.goal.paceLabel}`} />
        <Kpi
          label="트레이닝 랩 지수"
          value={`${v.goalVdot.toFixed(1)}`}
          sub={
            v.currentVdot == null
              ? '목표 기록 기준'
              : gapMode
                ? `시작 ${v.startVdot.toFixed(1)} → 최종 ${v.endVdot.toFixed(1)}`
                : `현재 ${v.currentVdot.toFixed(1)} 기준 유지`
          }
        />
        <Kpi
          label="훈련 기간"
          value={`${dur.label} · ${totalPeriod?.weeksCount ?? plan.weeksCount}주`}
          sub={
            totalPeriod
              ? `${totalPeriod.startDate} ~ ${totalPeriod.endDate}`
              : `${plan.weeks[0].startDate} ~ ${plan.weeks[plan.weeks.length - 1].endDate}`
          }
        />
        <Kpi
          label="체중 계획"
          value={w.recommendedLossKg > 0 ? `−${w.recommendedLossKg}kg` : w.status === 'underweight' ? '유지(저체중)' : '유지'}
          sub={
            w.recommendedLossKg > 0
              ? `목표 ${w.targetKg}kg · 주당 ${w.weeklyRateKg}kg`
              : `현재 ${w.currentKg}kg · 감량 불필요`
          }
        />
      </div>

      {/* 경고 */}
      {warnings.length > 0 ? (
        <div className="space-y-1.5" data-testid="planner-warnings">
          {warnings.map((item, i) => (
            <p
              key={i}
              className={`rounded-xl border px-3 py-2 text-[12px] font-semibold leading-relaxed ${WARN_STYLES[item.level]}`}
            >
              {item.text}
            </p>
          ))}
        </div>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-2">
        {/* 체중 · 감량 분석 */}
        <Card className="p-3 sm:p-4" dataTestId="weight-card">
          <CardTitle
            title="추천 감량 · 컨디션 분석"
            hint={
              blindStrength
                ? "성별·키·체중·수준·기간을 반영한 권장치 (의학적 진단 아님)"
                : "성별·키·체중·수준·근력/근육 상태·기간을 반영한 권장치 (의학적 진단 아님)"
            }
            right={
              <span
                data-testid="weight-tier-badge"
                className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10.5px] font-bold text-sky-700"
              >
                {weightTierLabel}
              </span>
            }
          />
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl bg-sky-50/70 px-3 py-2">
              <p className="text-[10.5px] font-semibold text-sky-700/80">BMI</p>
              <p className="text-lg font-extrabold tabular-nums text-slate-900">{w.bmi.toFixed(1)}</p>
              <p className="text-[10.5px] text-slate-500">{w.bmiLabel}</p>
            </div>
            <div className="rounded-xl bg-sky-50/70 px-3 py-2">
              <p className="text-[10.5px] font-semibold text-sky-700/80">러너 적정 체중</p>
              <p className="text-lg font-extrabold tabular-nums text-slate-900">
                {w.band.lowKg.toFixed(1)}~{w.band.highKg.toFixed(1)}
                <span className="text-[11px] font-bold text-slate-500">kg</span>
              </p>
              <p className="text-[10.5px] text-slate-500">BMI {w.band.lowBmi}~{w.band.highBmi}</p>
              <p className="text-[10.5px] text-slate-500" data-testid="weight-bodyfat-band">
                체지방 참고 {bodyFatLow}~{bodyFatHigh}%
              </p>
            </div>
            <div className="rounded-xl bg-sky-50/70 px-3 py-2">
              <p className="text-[10.5px] font-semibold text-sky-700/80">권장 감량</p>
              <p className="text-lg font-extrabold tabular-nums text-slate-900">
                {w.recommendedLossKg > 0 ? `−${w.recommendedLossKg}` : '0'}
                <span className="text-[11px] font-bold text-slate-500">kg</span>
              </p>
              <p className="text-[10.5px] text-slate-500">목표 {w.targetKg}kg</p>
            </div>
            <div className="rounded-xl bg-sky-50/70 px-3 py-2">
              <p className="text-[10.5px] font-semibold text-sky-700/80">주당 감량</p>
              <p className="text-lg font-extrabold tabular-nums text-slate-900">
                {w.recommendedLossKg > 0 ? w.weeklyRateKg : 0}
                <span className="text-[11px] font-bold text-slate-500">kg/주</span>
              </p>
              <p className="text-[10.5px] text-slate-500">상한 {w.maxSafeWeeklyRateKg}kg/주</p>
            </div>
          </div>

          <p
            className={
              'mt-2.5 rounded-xl px-3 py-2 text-[12px] font-bold ' +
              (w.status === 'loss'
                ? 'bg-emerald-50 text-emerald-800'
                : w.status === 'underweight'
                  ? 'bg-rose-50 text-rose-700'
                  : w.status === 'hold'
                    ? 'bg-amber-50 text-amber-800'
                    : 'bg-sky-50 text-sky-800')
            }
          >
            {w.statusLabel}
          </p>

          {tierSafetyNote ? (
            <p
              data-testid="weight-elite-safety"
              className="mt-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold leading-relaxed text-amber-800"
            >
              {tierSafetyNote}
            </p>
          ) : null}

          <p className="mt-2 text-[10.5px] leading-relaxed text-slate-500" data-testid="weight-bmi-note">
            · {bmiBodyFatNote}
          </p>
          {bodyFatNote ? (
            <p className="mt-1 text-[11px] leading-relaxed text-slate-600" data-testid="weight-bodyfat-note">
              · {bodyFatNote}
            </p>
          ) : null}

          <p className="mt-2 text-[11.5px] leading-relaxed text-slate-600">{w.paceGainNote}</p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{w.safeRateNote}</p>

          <ul className="mt-2 space-y-1 text-[11.5px] leading-relaxed text-slate-600">
            {w.rationale.filter(textBlind).map((r, i) => (
              <li key={i}>· {r}</li>
            ))}
          </ul>

          {w.recommendedLossKg > 0 ? (
            <div className="mt-2.5">
              <p className="text-[11px] font-semibold text-slate-500">월별 권장 체중 마일스톤</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {w.monthlyMilestones.map((m) => (
                  <span
                    key={m.month}
                    className="rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700"
                  >
                    {m.month}개월차 {m.weightKg}kg
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {w.warnings.filter(textBlind).length > 0 ? (
            <ul className="mt-2.5 space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] font-semibold leading-relaxed text-amber-800">
              {w.warnings.filter(textBlind).map((t, i) => (
                <li key={i}>· {t}</li>
              ))}
            </ul>
          ) : null}

          {/* 총관리자 전용 — 영양·체성분 주기화 요약 (기초기 유지 → 정밀 컷팅 → 테이퍼 충전) */}
          {eliteNutrition ? (
            <div
              data-testid="planner-nutrition-summary"
              className="mt-3 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-[11.5px] font-extrabold text-slate-800">🥗 영양·체성분 주기화 요약</p>
                <span className="rounded-full border border-sky-200 bg-white px-2 py-0.5 text-[10px] leading-none font-bold text-sky-700">
                  {eliteNutrition.tierLabel} 기준
                </span>
              </div>
              <p
                data-testid="planner-nutrition-protein"
                className="mt-1.5 break-keep text-[11.5px] leading-snug font-bold text-slate-700 tabular-nums"
              >
                {eliteNutrition.protein.label}{' '}
                <span className="font-semibold text-slate-500">({eliteNutrition.protein.ratioLabel})</span>
              </p>
              <p className="mt-0.5 break-keep text-[10.5px] leading-snug font-semibold text-slate-500">
                {eliteNutrition.bodyFatRangeLabel}
                {eliteNutrition.needsLoss
                  ? ` · 체중 여지 ${eliteNutrition.gapKg}kg`
                  : ' · 감량 여지 없음(유지)'}
              </p>
              <ul
                data-testid="planner-nutrition-day-strategies"
                className="mt-2 space-y-1 rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] leading-snug text-slate-700"
              >
                {(
                  [
                    ['quality', '🎯'],
                    ['lsd', '🎯'],
                    ['easy', '·'],
                    ['rest', '·'],
                  ] as const
                ).map(([dt, mark]) => (
                  <li key={dt} className="flex gap-1.5 break-keep">
                    <span className="w-3 shrink-0 text-center font-bold text-sky-600" aria-hidden="true">
                      {mark}
                    </span>
                    <span className="min-w-0 font-semibold">{eliteNutrition.dayStrategies[dt]}</span>
                  </li>
                ))}
              </ul>
              <ol data-testid="planner-nutrition-timeline" className="mt-2 space-y-1">
                {eliteNutrition.timeline.map((step, i) => (
                  <li key={step.id} className="flex items-start gap-2 rounded-lg border border-sky-100 bg-white/85 px-2.5 py-1.5">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[9.5px] font-bold text-white">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                        <p className="text-[11.5px] leading-tight font-extrabold text-slate-800">{step.label}</p>
                        <p className="text-[10.5px] leading-tight font-bold text-sky-700 tabular-nums">{step.weeksLabel}</p>
                      </div>
                      <p className="text-[10.5px] leading-snug break-keep text-slate-500">{step.headline}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="mt-1.5 text-[10px] leading-relaxed text-slate-400">
                근거: IOC REDs(2023) · Stellingwerff et al.(2019) · Burke et al.(2019) · Fuel for the Work Required ·
                Blagrove et al.(2017) — 총관리자 화면 전용 요약
              </p>
            </div>
          ) : null}
        </Card>

        {/* 갭 분석 + 단계 */}
        <div className="space-y-3">
          {(v.currentVdot != null || v.notes.length > 0) && (
            <Card className="p-3 sm:p-4" dataTestId="gap-card">
              <CardTitle title="현재 기록 갭 분석" hint="현재 기록 → 목표 기록을 트레이닝 랩 지수(VDOT®)로 비교" />
              {v.currentVdot != null ? (
                <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-sky-50/70 px-2 py-2">
                    <p className="text-[10.5px] font-semibold text-sky-700/80">현재 지수</p>
                    <p className="text-base font-extrabold tabular-nums text-slate-900">{v.currentVdot.toFixed(1)}</p>
                    {v.predictedGoalAtCurrent != null ? (
                      <p className="text-[10.5px] text-slate-500">
                        {plan.goal.label} 예상 {formatRaceTime(v.predictedGoalAtCurrent)}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-col items-center justify-center rounded-xl bg-sky-50/70 px-2 py-2">
                    <p className="text-[10.5px] font-semibold text-sky-700/80">갭</p>
                    <p className="text-base font-extrabold tabular-nums text-slate-900">
                      {v.gap != null && v.gap > 0 ? `+${v.gap.toFixed(1)}` : v.gap != null ? v.gap.toFixed(1) : '-'}
                    </p>
                    <p className="text-[10.5px] text-slate-500">
                      {v.shortfall > 0 ? `기간 내 상한 +${v.achievableGain.toFixed(1)}` : `도달 가능 (+${v.achievableGain.toFixed(1)})`}
                    </p>
                  </div>
                  <div className="rounded-xl bg-sky-50/70 px-2 py-2">
                    <p className="text-[10.5px] font-semibold text-sky-700/80">목표 지수</p>
                    <p className="text-base font-extrabold tabular-nums text-slate-900">{v.goalVdot.toFixed(1)}</p>
                    <p className="text-[10.5px] text-slate-500">{v.goalLevel}</p>
                  </div>
                </div>
              ) : null}
              {v.currentPredictions ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {v.currentPredictions.map((p) => (
                    <span key={p.key} className="rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                      {p.label} {formatRaceTime(p.seconds)}
                    </span>
                  ))}
                </div>
              ) : null}
              <ul className="mt-2 space-y-1 text-[11.5px] leading-relaxed text-slate-600">
                {v.notes.map((n, i) => (
                  <li key={i}>· {n}</li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="p-3 sm:p-4" dataTestId="phases-card">
            <CardTitle title="단계별 주기화" hint={`${dur.label}(${totalPeriod?.weeksCount ?? plan.weeksCount}주) · 엑셀 3개 시리즈의 흐름을 기간에 맞게 배분`} />
            <ol className="mt-2.5 space-y-1.5">
              {plan.phases.map((p, i) => (
                <li key={p.id} className="flex items-start gap-2 rounded-xl border border-sky-100 bg-sky-50/40 px-2.5 py-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[10.5px] font-bold text-white">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-2">
                      <p className="text-[12.5px] font-bold text-slate-800">{p.name}</p>
                      <p className="text-[11px] font-semibold tabular-nums text-sky-700">
                        {p.startWeek === p.endWeek ? `${p.startWeek}주` : `${p.startWeek}~${p.endWeek}주`} · {p.weeks}주
                      </p>
                    </div>
                    <p className="text-[11px] leading-snug text-slate-500">{p.focus}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      {/* 총관리자 전용 — ⚡ 엘리트 탄력·발목 강성 모드 주간 배치 요약 (회원 화면·가이드 탭에서는 숨김) */}
      {eliteStrength ? (
        <Card className="p-3 sm:p-4" dataTestId="planner-ankle-summary">
          <CardTitle
            title="⚡ 엘리트 탄력·발목 강성 모드 — 주간 배치 요약"
            hint="아킬레스·발목 강성 & 짧은 접지시간(GCT) — 총관리자 화면 전용 요약"
            right={
              <span
                data-testid="planner-ankle-tier-badge"
                className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[10.5px] font-bold text-blue-700"
              >
                {eliteStrength.tierLabel} · {eliteStrength.protocolLabel}
              </span>
            }
          />
          <p
            data-testid="planner-ankle-schedule"
            className="mt-2 rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2 text-[11.5px] leading-snug font-extrabold break-keep text-slate-800"
          >
            주간 배치 — {eliteStrength.scheduleLabel}
          </p>
          <ol data-testid="planner-ankle-axes" className="mt-2 space-y-1.5">
            {eliteStrength.axes.map((ax, i) => (
              <li
                key={ax.id}
                className="flex items-start gap-2 rounded-xl border border-sky-100 bg-sky-50/40 px-2.5 py-1.5"
              >
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[9.5px] font-bold text-white">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11.5px] leading-tight font-extrabold text-slate-800">{ax.title}</p>
                  <p className="mt-0.5 text-[10.5px] leading-snug break-keep text-slate-600">{ax.detail}</p>
                </div>
              </li>
            ))}
          </ol>
          <p
            data-testid="planner-ankle-progression"
            className="mt-2 text-[10.5px] leading-relaxed font-semibold break-keep text-slate-500"
          >
            · {eliteStrength.progressionNote}
            <br />· {eliteStrength.phaseRail}
          </p>
          {ankleHeldByMuscle ? (
            <p
              data-testid="planner-ankle-held-note"
              className="mt-1.5 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10.5px] leading-snug font-bold break-keep text-amber-800"
            >
              현재 근육·부상 상태(통증 주의·복귀) — 이 플랜은 탄력 모드 미적용(회복 루틴만). 상태가 좋아지면 모드를 다시 켜세요.
            </p>
          ) : null}
          <ul
            data-testid="planner-ankle-safety"
            className="mt-2 space-y-1 rounded-xl border border-blue-100 bg-white px-2.5 py-1.5"
          >
            {eliteStrength.safety.map((s) => (
              <li key={s.level} className="text-[10.5px] leading-snug break-keep text-slate-600">
                <b className="text-slate-800">{s.label}</b> — {s.criteria}
                <br />→ {s.action}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[10.5px] leading-relaxed font-semibold break-keep text-slate-500">
            {eliteStrength.safetyNote}
          </p>
          <p data-testid="planner-ankle-evidence" className="mt-1.5 text-[10px] leading-relaxed text-slate-400">
            근거: {eliteStrength.evidence}
          </p>
        </Card>
      ) : null}

      {/* 페이스 + 심박 */}
      <Card className="p-3 sm:p-4" dataTestId="pace-card">
        <CardTitle
          title="트레이닝 랩 페이스 (E · M · T · I · R)"
          hint={
            gapMode
              ? `주차별 지수 ${v.startVdot.toFixed(1)} → ${v.endVdot.toFixed(1)} · 일간 상세에는 그 주의 지수 기준 페이스가 들어갑니다`
              : `${plan.goal.label} ${plan.goal.timeLabel} 기준 · 지수 ${v.goalVdot.toFixed(1)}`
          }
        />
        <div className="mt-2.5 hidden sm:block">
          <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full min-w-[560px] border-separate border-spacing-0 text-left text-[11.5px]">
            <thead>
              <tr className="text-[10.5px] font-bold text-slate-500">
                <th className="whitespace-nowrap px-2 py-1.5">구간</th>
                <th className="whitespace-nowrap px-2 py-1.5">목표 페이스</th>
                {showStartCol ? <th className="whitespace-nowrap px-2 py-1.5">시작 페이스</th> : null}
                <th className="whitespace-nowrap px-2 py-1.5">400m</th>
                <th className="whitespace-nowrap px-2 py-1.5">1,000m</th>
                <th className="hidden whitespace-nowrap px-2 py-1.5 sm:table-cell">2,000m</th>
                <th className="whitespace-nowrap px-2 py-1.5">심박 목표</th>
              </tr>
            </thead>
            <tbody>
              {goalTable.map((row, i) => (
                <tr key={row.key} className="align-top">
                  <td className="whitespace-nowrap rounded-l-lg border-y border-l border-sky-100 bg-sky-50/40 px-2 py-2">
                    <span className="font-extrabold text-sky-700">{row.key}</span>{' '}
                    <span className="font-semibold text-slate-700">{row.name}</span>
                    <span className="block text-[10.5px] text-slate-500">{row.purpose}</span>
                  </td>
                  <td className="whitespace-nowrap border-y border-sky-100 bg-sky-50/40 px-2 py-2 font-bold tabular-nums text-slate-800">
                    {row.rangeLabel}
                  </td>
                  {showStartCol ? (
                    <td className="whitespace-nowrap border-y border-sky-100 bg-sky-50/40 px-2 py-2 tabular-nums text-slate-600">
                      {startTable[i].rangeLabel}
                    </td>
                  ) : null}
                  <td className="whitespace-nowrap border-y border-sky-100 bg-sky-50/40 px-2 py-2 tabular-nums text-slate-700">
                    {row.lap400.replace('400m ', '')}
                  </td>
                  <td className="whitespace-nowrap border-y border-sky-100 bg-sky-50/40 px-2 py-2 tabular-nums text-slate-700">
                    {row.lap1000.replace('1km ', '')}
                  </td>
                  <td className="hidden whitespace-nowrap border-y border-sky-100 bg-sky-50/40 px-2 py-2 tabular-nums text-slate-700 sm:table-cell">
                    {row.lap2000.replace('2km ', '')}
                  </td>
                  <td className="whitespace-nowrap rounded-r-lg border-y border-r border-sky-100 bg-sky-50/40 px-2 py-2 font-semibold tabular-nums text-slate-700">
                    {row.hrLabel}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>

        {/* 모바일: 가로 스크롤 없이 구간별 카드로 표시 */}
        <div className="mt-2.5 space-y-1.5 sm:hidden" data-testid="pace-mobile-list">
          <p className="text-[10.5px] font-semibold text-slate-500">
            구간별 목표 페이스 · 시작 페이스 · 랩타임 · 심박
          </p>
          {goalTable.map((row, i) => (
            <div key={row.key} className="rounded-xl border border-sky-100 bg-sky-50/40 px-2.5 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <p className="text-[12px]">
                  <span className="font-extrabold text-sky-700">{row.key}</span>{' '}
                  <span className="font-bold text-slate-800">{row.name}</span>{' '}
                  <span className="text-[10.5px] text-slate-500">{row.purpose}</span>
                </p>
                <p className="text-[12.5px] font-extrabold tabular-nums text-slate-900">{row.rangeLabel}</p>
              </div>
              <p className="mt-1 text-[11px] tabular-nums leading-relaxed text-slate-600">
                {row.lap400} · {row.lap1000}
                {showStartCol ? (
                  <>
                    {' '}
                    · 시작 {startTable[i].rangeLabel}
                  </>
                ) : null}
              </p>
              <p className="text-[11px] font-semibold tabular-nums text-rose-700">심박 {row.hrLabel}</p>
            </div>
          ))}
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <div className="rounded-xl border border-sky-100 bg-white p-2.5">
            <p className="text-[11.5px] font-bold text-slate-700">
              심박 구간 (최대심박수 {plan.hr.hrMax} bpm · {hrSourceText})
            </p>
            <div className="mt-2 space-y-1">
              {plan.hr.zones.map((z) => (
                <div key={z.key} className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: z.color }} />
                  <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold text-slate-700">{z.name}</span>
                  <span className="shrink-0 text-[11px] font-bold tabular-nums text-slate-600">
                    {z.low}~{z.high} bpm
                  </span>
                  <span className="hidden w-14 shrink-0 text-right text-[10.5px] text-slate-400 sm:inline">
                    {z.loPct}~{z.hiPct}%
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-sky-100 bg-white p-2.5">
            <p className="text-[11.5px] font-bold text-slate-700">LT1 · LT2 가이드 (최대심박수 비율 추정)</p>
            <div className="mt-2 space-y-1.5 text-[11.5px] leading-relaxed text-slate-600">
              <p>
                <b className="text-slate-800">LT1 (유산소 역치 · 75~82%)</b> — {plan.hr.lt.lt1.low}~{plan.hr.lt.lt1.high} bpm
                <br />
                이 강도 아래(Z2)에서 긴 거리를 편하게 소화합니다.
              </p>
              <p>
                <b className="text-slate-800">LT2 (젖산 역치 · 88~92%)</b> — {plan.hr.lt.lt2.low}~{plan.hr.lt.lt2.high} bpm
                <br />
                템포·역치 훈련(T 페이스)의 목표 구간입니다.
              </p>
              <p className="text-[10.5px] text-slate-400">※ 최대심박수 비율 기반 추정치로, 개인별 역치 측정 결과가 아닙니다.</p>
            </div>
          </div>
        </div>
      </Card>

      {/* 원칙 · 엑셀 근거 */}
      <Card className="p-3 sm:p-4">
        <CardTitle
          title={`엑셀 ${plan.sourceTotals.files}개 분석에서 가져온 코칭 원칙`}
          hint={`시리즈 ${plan.sourceTotals.seriesCount}개 · 고유 내용 ${plan.sourceTotals.uniqueContents}개(완전 중복 ${plan.sourceTotals.exactDuplicatePairs}쌍) · 변형 ${plan.sourceTotals.variantWeeks}개 주차`}
          right={
            <button
              type="button"
              onClick={() => setShowPrinciples((s) => !s)}
              className="rounded-lg border border-sky-200 px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-50"
            >
              {showPrinciples ? '접기' : '근거 보기'}
            </button>
          }
        />
        {showPrinciples ? (
          <div className="mt-3 space-y-3" data-testid="principles-panel">
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {principles.map((rule) => (
                <li key={rule.id} className="rounded-xl border border-sky-100 bg-sky-50/40 px-2.5 py-2">
                  <p className="text-[12px] font-bold text-slate-800">{rule.title}</p>
                  <p className="text-[11px] leading-relaxed text-slate-600">{rule.detail}</p>
                  <p className="text-[10.5px] text-slate-400">출처: {rule.source}</p>
                </li>
              ))}
            </ul>
            {!blindStrength ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-[11px]">
                <thead>
                  <tr className="text-[10.5px] font-bold text-slate-500">
                    <th className="px-2 py-1.5">시리즈</th>
                    <th className="px-2 py-1.5">파일/고유</th>
                    <th className="px-2 py-1.5">주차 · 기간</th>
                    <th className="px-2 py-1.5">티어</th>
                    <th className="px-2 py-1.5">주간 배치</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.sources.map((s) => (
                    <tr key={s.id} className="border-t border-sky-100 align-top">
                      <td className="whitespace-nowrap px-2 py-1.5 font-bold text-slate-700">{s.name}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 tabular-nums text-slate-600">
                        {s.files} / {s.uniqueContents}
                      </td>
                      <td className="px-2 py-1.5 text-slate-600">
                        {s.weeks}
                        <br />
                        <span className="text-slate-400">{s.period}</span>
                      </td>
                      <td className="px-2 py-1.5 text-slate-600">{s.tiers}</td>
                      <td className="px-2 py-1.5 leading-relaxed text-slate-600">{s.weeklyLayout}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            ) : null}
            <p className="text-[10.5px] leading-relaxed text-slate-400">
              페이스 기준값은 공개된 Daniels&apos; Running Formula를 참고했습니다 (VDOT®는 The Run SMART Project, LLC의 등록상표).
              심박 구간·LT1/LT2·E·M·T·I·R 훈련 페이스는 CrewOne 트레이닝 랩 모듈을 그대로 사용합니다.
            </p>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {principles.slice(0, 4).map((r) => (
              <span key={r.id} className="rounded-full border border-sky-100 bg-sky-50/50 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                {r.title}
              </span>
            ))}
            <span className="rounded-full border border-sky-100 bg-sky-50/50 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
              +{Math.max(0, principles.length - 4)}
            </span>
          </div>
        )}
      </Card>

      <p className="px-1 text-[10.5px] leading-relaxed text-slate-400">
        ※ 이 스케줄은 엑셀 훈련 데이터의 패턴과 CrewOne 트레이닝 랩 계산 로직을 바탕으로 자동 생성한 참고안입니다. 통증·질환이 있으면
        전문가와 상담하세요. 포인트 요일 기준: {plan.input.pointDays.join('·')} ({PLANNER_WEEKDAYS.join('')} 순서).
      </p>
    </div>
  )
}
