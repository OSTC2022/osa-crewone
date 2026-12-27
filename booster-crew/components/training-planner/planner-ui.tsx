'use client'

import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import type { PlannerDayKind } from '@/lib/training-planner'

export function Card({
  children,
  className,
  dataTestId,
}: {
  children: ReactNode
  className?: string
  dataTestId?: string
}) {
  return (
    <section
      data-testid={dataTestId}
      className={cn(
        'rounded-2xl border border-sky-100 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)]',
        className,
      )}
    >
      {children}
    </section>
  )
}

export function CardTitle({
  title,
  hint,
  right,
}: {
  title: string
  hint?: string
  right?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 className="text-[13.5px] font-bold text-slate-800 sm:text-sm">{title}</h3>
        {hint ? <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">{hint}</p> : null}
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </div>
  )
}

export function Chip({
  active,
  onClick,
  children,
  size = 'md',
  ariaLabel,
  disabled,
  dataTestId,
}: {
  active?: boolean
  onClick?: () => void
  children: ReactNode
  size?: 'sm' | 'md'
  ariaLabel?: string
  disabled?: boolean
  dataTestId?: string
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={ariaLabel}
      data-testid={dataTestId}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'rounded-full border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs',
        active
          ? 'border-sky-500 bg-sky-500 text-white shadow-sm'
          : 'border-sky-200 bg-white text-slate-600 hover:border-sky-300 hover:bg-sky-50',
      )}
    >
      {children}
    </button>
  )
}

export function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="text-[11.5px] font-semibold text-slate-500">{children}</span>
}

export function NumInput({
  value,
  onChange,
  ariaLabel,
  placeholder,
  step,
  min,
  max,
  unit,
  testId,
  className,
}: {
  value: number | null | undefined
  onChange: (v: number | null) => void
  ariaLabel: string
  placeholder?: string
  step?: number
  min?: number
  max?: number
  unit?: string
  testId?: string
  className?: string
}) {
  const shown = value == null || !Number.isFinite(value) ? '' : String(value)
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      <input
        type="number"
        inputMode="decimal"
        aria-label={ariaLabel}
        data-testid={testId}
        placeholder={placeholder}
        step={step}
        min={min}
        max={max}
        value={shown}
        onChange={(e) => {
          const raw = e.target.value
          if (raw.trim() === '') {
            onChange(null)
            return
          }
          const n = Number(raw)
          onChange(Number.isFinite(n) ? n : null)
        }}
        className="h-9 w-full min-w-0 rounded-lg border border-sky-200 bg-white px-2.5 text-sm font-semibold tabular-nums text-slate-800 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
      />
      {unit ? <span className="shrink-0 text-[11.5px] text-slate-500">{unit}</span> : null}
    </span>
  )
}

export function TimeFields({
  h,
  m,
  s,
  onChange,
  labelPrefix,
}: {
  h: number
  m: number
  s: number
  onChange: (next: { h: number; m: number; s: number }) => void
  labelPrefix: string
}) {
  const box =
    'h-9 w-12 rounded-lg border border-sky-200 bg-white px-1 text-center text-sm font-bold tabular-nums text-slate-800 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100 sm:w-14'
  return (
    <span className="inline-flex items-center gap-1">
      <input
        type="number"
        inputMode="numeric"
        aria-label={`${labelPrefix} 시`}
        data-testid={`${labelPrefix}-h`}
        min={0}
        max={23}
        value={h}
        onChange={(e) => onChange({ h: Math.max(0, Math.min(23, Number(e.target.value) || 0)), m, s })}
        className={box}
      />
      <span className="text-sm font-bold text-slate-400">:</span>
      <input
        type="number"
        inputMode="numeric"
        aria-label={`${labelPrefix} 분`}
        data-testid={`${labelPrefix}-m`}
        min={0}
        max={59}
        value={m}
        onChange={(e) => onChange({ h, m: Math.max(0, Math.min(59, Number(e.target.value) || 0)), s })}
        className={box}
      />
      <span className="text-sm font-bold text-slate-400">:</span>
      <input
        type="number"
        inputMode="numeric"
        aria-label={`${labelPrefix} 초`}
        data-testid={`${labelPrefix}-s`}
        min={0}
        max={59}
        value={s}
        onChange={(e) => onChange({ h, m, s: Math.max(0, Math.min(59, Number(e.target.value) || 0)) })}
        className={box}
      />
    </span>
  )
}

export const DAY_KIND_STYLES: Record<PlannerDayKind, { chip: string; dot: string }> = {
  rest: { chip: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400' },
  recovery: { chip: 'bg-sky-50 text-sky-700 border-sky-200', dot: 'bg-sky-400' },
  easy: { chip: 'bg-sky-50 text-sky-700 border-sky-200', dot: 'bg-sky-500' },
  long: { chip: 'bg-indigo-50 text-indigo-700 border-indigo-200', dot: 'bg-indigo-500' },
  hills: { chip: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' },
  tempo: { chip: 'bg-amber-50 text-amber-700 border-amber-200', dot: 'bg-amber-500' },
  threshold: { chip: 'bg-orange-50 text-orange-700 border-orange-200', dot: 'bg-orange-500' },
  interval: { chip: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500' },
  speed: { chip: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200', dot: 'bg-fuchsia-500' },
  race: { chip: 'bg-red-600 text-white border-red-600', dot: 'bg-red-600' },
}

export function KindBadge({ kind, label }: { kind: PlannerDayKind; label: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold leading-none',
        DAY_KIND_STYLES[kind].chip,
      )}
    >
      {label}
    </span>
  )
}
