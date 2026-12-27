'use client'

import { formatDurationLabel, formatKm, type PlannerDay, type PlannerMonth, type PlannerWeek, type TrainingPlan } from '@/lib/training-planner'
import { Card, KindBadge } from './planner-ui'

export type PlannerView = 'month' | 'week' | 'day'

function compactDate(dateKey: string): string {
  const [, mm, dd] = dateKey.split('-')
  return `${Number(mm)}/${Number(dd)}`
}

function DayCard({ day }: { day: PlannerDay }) {
  return (
    <article
      data-testid={`day-card-${day.weekday}`}
      className={
        'rounded-2xl border p-3 ' +
        (day.isRace
          ? 'border-red-200 bg-red-50/40'
          : day.isKey
            ? 'border-sky-200 bg-sky-50/30'
            : 'border-sky-100 bg-white')
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl border border-sky-100 bg-white">
            <span className="text-[10.5px] font-bold leading-none text-sky-600">{day.weekday}</span>
            <span className="mt-0.5 text-[11.5px] font-extrabold leading-none tabular-nums text-slate-800">
              {compactDate(day.date)}
            </span>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <KindBadge kind={day.kind} label={day.kindLabel} />
              {day.isKey && !day.isRace ? (
                <span className="rounded-full bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                  포인트
                </span>
              ) : null}
              {day.isRace ? (
                <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                  RACE DAY
                </span>
              ) : null}
            </div>
            <h4 className="mt-1 break-keep text-[13.5px] font-bold leading-snug text-slate-900">{day.title}</h4>
          </div>
        </div>
        <div className="shrink-0 text-right">
          {day.kind !== 'rest' ? (
            <p className="text-[12.5px] font-extrabold tabular-nums text-slate-800">{formatKm(day.distanceKm)}</p>
          ) : null}
          {day.durationMin ? (
            <p className="text-[11px] tabular-nums text-slate-500">{formatDurationLabel(day.durationMin)}</p>
          ) : null}
        </div>
      </div>

      <ul className="mt-2 space-y-0.5 text-[12px] leading-relaxed text-slate-700">
        {day.main.map((line, i) => (
          <li key={i} className="flex gap-1.5">
            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-sky-400" />
            <span className="min-w-0 break-keep">{line}</span>
          </li>
        ))}
      </ul>

      {day.kind !== 'rest' && (day.paceText || day.hrText) ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {day.paceText ? (
            <span className="rounded-lg bg-sky-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-sky-800">
              페이스 {day.paceText}
            </span>
          ) : null}
          {day.hrText ? (
            <span className="rounded-lg bg-rose-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-rose-700">
              심박 {day.hrText}
            </span>
          ) : null}
        </div>
      ) : null}

      {day.strength ? (
        <p className="mt-1.5 rounded-lg bg-emerald-50 px-2 py-1 text-[11.5px] font-semibold leading-relaxed text-emerald-800">
          보강 · {day.strength}
        </p>
      ) : null}
      {day.note ? <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">※ {day.note}</p> : null}
    </article>
  )
}

export function PlannerSchedule({
  plan,
  view,
  onView,
  weekIndex,
  onWeekIndex,
  onCopyMonth,
  copiedKey,
}: {
  plan: TrainingPlan
  view: PlannerView
  onView: (v: PlannerView) => void
  weekIndex: number
  onWeekIndex: (n: number) => void
  onCopyMonth: (monthIndex: number) => void
  copiedKey: string | null
}) {
  const week: PlannerWeek = plan.weeks[Math.min(plan.weeks.length - 1, Math.max(0, weekIndex - 1))]
  const totalWeeks = plan.weeks.length

  // 월간 요약
  function MonthCard({ m }: { m: PlannerMonth }) {
    return (
      <Card className="p-3.5" dataTestId={`month-card-${m.index}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[13.5px] font-extrabold text-slate-900">{m.label}</p>
            <p className="text-[11px] tabular-nums text-slate-500">
              {m.startDate} ~ {m.endDate}
            </p>
          </div>
          <button
            type="button"
            data-testid={`copy-month-${m.index}`}
            onClick={() => onCopyMonth(m.index)}
            className="rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-50"
          >
            {copiedKey === `month-${m.index}` ? '복사됨' : '이 달 텍스트 복사'}
          </button>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {m.phaseNames.map((name) => (
            <span key={name} className="rounded-full bg-sky-100 px-2 py-0.5 text-[10.5px] font-bold text-sky-800">
              {name}
            </span>
          ))}
        </div>
        <div className="mt-2.5 grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-sky-50/70 px-2.5 py-2">
            <p className="text-[10.5px] font-semibold text-sky-700/80">평균 주간 거리</p>
            <p className="text-[15px] font-extrabold tabular-nums text-slate-900">{m.avgWeeklyKm}km</p>
          </div>
          <div className="rounded-xl bg-sky-50/70 px-2.5 py-2">
            <p className="text-[10.5px] font-semibold text-sky-700/80">피크 주간 거리</p>
            <p className="text-[15px] font-extrabold tabular-nums text-slate-900">{m.peakWeeklyKm}km</p>
          </div>
          <div className="rounded-xl bg-sky-50/70 px-2.5 py-2">
            <p className="text-[10.5px] font-semibold text-sky-700/80">월말 권장 체중</p>
            <p className="text-[15px] font-extrabold tabular-nums text-slate-900">{m.weightMilestoneKg}kg</p>
          </div>
        </div>
        <p className="mt-2.5 text-[12px] leading-relaxed text-slate-700">{m.focus}</p>
        <div className="mt-2">
          <p className="text-[11px] font-semibold text-slate-500">핵심 포인트 훈련</p>
          <ul className="mt-1 space-y-0.5 text-[11.5px] leading-relaxed text-slate-700">
            {m.keySessions.map((k, i) => (
              <li key={i}>· {k}</li>
            ))}
          </ul>
        </div>
      </Card>
    )
  }

  return (
    <div className="space-y-3">
      {/* 탭 */}
      <div
        role="tablist"
        aria-label="스케줄 보기"
        className="grid grid-cols-3 gap-1 rounded-xl bg-sky-100/70 p-1"
      >
        {(
          [
            ['month', '월간 요약'],
            ['week', '주간 플랜'],
            ['day', '일간 상세'],
          ] as Array<[PlannerView, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={view === key}
            data-testid={`tab-${key}`}
            onClick={() => onView(key)}
            className={
              'h-9 rounded-lg text-[12.5px] font-bold transition-colors ' +
              (view === key ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-500 hover:text-slate-700')
            }
          >
            {label}
          </button>
        ))}
      </div>

      {view === 'month' ? (
        <div className="space-y-2.5" data-testid="view-month">
          {plan.months.map((m) => (
            <MonthCard key={m.index} m={m} />
          ))}
        </div>
      ) : null}

      {view === 'week' ? (
        <div className="space-y-2" data-testid="view-week">
          {plan.weeks.map((w) => (
            <button
              key={w.index}
              type="button"
              data-testid={`week-row-${w.index}`}
              onClick={() => {
                onWeekIndex(w.index)
                onView('day')
              }}
              className={
                'block w-full rounded-2xl border p-3 text-left transition-colors ' +
                (w.isRaceWeek
                  ? 'border-red-200 bg-red-50/30 hover:border-red-300'
                  : w.index === weekIndex
                    ? 'border-sky-300 bg-sky-50/50'
                    : 'border-sky-100 bg-white hover:border-sky-300 hover:bg-sky-50/40')
              }
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-md bg-sky-600 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">
                  {w.index}주
                </span>
                <span className="text-[11px] tabular-nums text-slate-500">
                  {compactDate(w.startDate)}~{compactDate(w.endDate)}
                </span>
                {w.isDeload ? (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold leading-none text-amber-700">
                    디로딩
                  </span>
                ) : null}
                {w.isRaceWeek ? (
                  <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold leading-none text-white">
                    레이스
                  </span>
                ) : null}
                <span className="ml-auto text-[12px] font-extrabold tabular-nums text-slate-800">{formatKm(w.totalKm)}</span>
              </div>
              <p className="mt-1.5 text-[12.5px] font-bold text-slate-800">{w.theme}</p>
              <p className="mt-0.5 break-keep text-[11.5px] text-slate-600">포인트 · {w.keySession}</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {w.phaseName} {w.phaseWeek}/{w.phaseWeeks} · 체중 {w.weightKg}kg · 지수 {w.vdot.toFixed(1)}
              </p>
            </button>
          ))}
        </div>
      ) : null}

      {view === 'day' ? (
        <div className="space-y-3" data-testid="view-day">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="이전 주"
              data-testid="week-prev"
              disabled={week.index <= 1}
              onClick={() => onWeekIndex(Math.max(1, week.index - 1))}
              className="h-9 shrink-0 rounded-lg border border-sky-200 bg-white px-2.5 text-xs font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
            >
              ← 이전 주
            </button>
            <div className="min-w-0 text-center">
              <p className="truncate text-[13px] font-extrabold text-slate-900">
                {week.index}주차 · {formatKm(week.totalKm)}
              </p>
              <p className="truncate text-[11px] tabular-nums text-slate-500">
                {compactDate(week.startDate)}~{compactDate(week.endDate)} · {week.phaseName} {week.phaseWeek}/{week.phaseWeeks}
                {week.isDeload ? ' · 디로딩' : ''}
              </p>
            </div>
            <button
              type="button"
              aria-label="다음 주"
              data-testid="week-next"
              disabled={week.index >= totalWeeks}
              onClick={() => onWeekIndex(Math.min(totalWeeks, week.index + 1))}
              className="h-9 shrink-0 rounded-lg border border-sky-200 bg-white px-2.5 text-xs font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
            >
              다음 주 →
            </button>
          </div>

          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
            <select
              aria-label="주차 선택"
              data-testid="week-select"
              value={week.index}
              onChange={(e) => onWeekIndex(Number(e.target.value))}
              className="h-9 w-full rounded-lg border border-sky-200 bg-white px-2.5 text-[12.5px] font-semibold text-slate-800 outline-none focus:border-sky-400 sm:max-w-md"
            >
              {plan.weeks.map((w) => (
                <option key={w.index} value={w.index}>
                  {w.index}주차 ({compactDate(w.startDate)}~{compactDate(w.endDate)}) · {w.theme}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500">
              체중 가이드 <b className="text-slate-700">{week.weightKg}kg</b> · 지수 <b className="text-slate-700">{week.vdot.toFixed(1)}</b>
            </p>
          </div>

          <p className="rounded-xl bg-sky-50 px-3 py-2 text-[11.5px] leading-relaxed text-slate-600">
            {week.focus}
          </p>

          <div className="space-y-2">
            {week.days.map((day) => (
              <DayCard key={day.date} day={day} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
