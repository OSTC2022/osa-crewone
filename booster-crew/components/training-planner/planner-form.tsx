'use client'

import { useState } from 'react'
import { CrewModal } from '@/components/crew-modal'
import { useI18n } from '@/components/i18n/locale-provider'
import { PLANNER_DURATIONS, PLANNER_GOAL_DISTANCES, PLANNER_WEEKDAYS, MUSCLE_CONDITION_LABELS, STRENGTH_LEVEL_LABELS, PLANNER_WEIGHT_TIER_IDS, PLANNER_WEIGHT_TIERS, resolveWeightTier, weightTierBandFor, type PlannerDurationKey, type PlannerGoalDistance, type PlannerMuscleCondition, type PlannerStrengthLevel, type PlannerWeekday } from '@/lib/training-planner-patterns'
import { suggestWeightTierForGoal, normalizePlannerIntensityMode, buildPlannerSafetyWarnings, PLANNER_INTENSITY_MODES, PLANNER_INTENSITY_PROFILES, PLANNER_INJURY_STATUSES, PLANNER_RUNNING_EXPERIENCES, type PlannerInput } from '@/lib/training-planner'
import { formatMessage } from '@/lib/i18n/messages'
import { plannerIntensityHint, plannerIntensityLabel, plannerIntensityWarning } from '@/lib/planner-intensity-i18n'
import { plannerRunningExperienceLabel, plannerSafetyWarningClass, plannerShortPlanNotice } from '@/lib/planner-safety-i18n'
import { splitHms } from '@/lib/vdot'
import { Chip, FieldLabel, NumInput, TimeFields } from './planner-ui'
import { PlannerMemberField } from './planner-member-field'

export type SavedPreset = {
  id: string
  name: string
  savedAt: string
  input: PlannerInput
}

const DISTANCE_KEYS: PlannerGoalDistance[] = ['full', 'half', '10k', '5k']
const DURATION_KEYS: PlannerDurationKey[] = ['6m', '5m', '4m', '3m', '2m', '1m']
const MUSCLE_KEYS: PlannerMuscleCondition[] = ['good', 'fatigued', 'sore', 'recovering']
const MUSCLE_SHORT: Record<PlannerMuscleCondition, string> = {
  good: '좋음',
  fatigued: '피로·뻐근함',
  sore: '근육통·통증 주의',
  recovering: '부상 복귀',
}
const STRENGTH_KEYS: PlannerStrengthLevel[] = [1, 2, 3, 4, 5]
const STRENGTH_SHORT: Record<PlannerStrengthLevel, string> = {
  1: '하',
  2: '중하',
  3: '중',
  4: '중상',
  5: '상',
}

const selectClass =
  'h-9 w-full min-w-0 rounded-lg border border-sky-200 bg-white px-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100'
const textInputClass =
  'h-9 w-full min-w-0 rounded-lg border border-sky-200 bg-white px-2.5 text-sm font-semibold text-slate-800 outline-none placeholder:font-normal placeholder:text-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-100'

function Block({
  step,
  title,
  children,
}: {
  step: string
  title: string
  children: React.ReactNode
}) {
  return (
    <div className="rounded-xl border border-sky-100 bg-sky-50/40 p-3 sm:p-4">
      <div className="mb-2.5 flex items-center gap-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-md bg-sky-600 text-[11px] font-bold text-white">
          {step}
        </span>
        <h3 className="text-[13px] font-bold text-slate-800">{title}</h3>
      </div>
      {children}
    </div>
  )
}

export function PlannerForm({
  draft,
  onPatch,
  errors,
  hasPlan,
  onGenerate,
  onReset,
  presets,
  presetName,
  onPresetName,
  onSavePreset,
  onLoadPreset,
  onDeletePreset,
}: {
  draft: PlannerInput
  onPatch: (patch: Partial<PlannerInput>) => void
  errors: string[]
  hasPlan: boolean
  onGenerate: () => void
  onReset: () => void
  presets: SavedPreset[]
  presetName: string
  onPresetName: (v: string) => void
  onSavePreset: () => void
  onLoadPreset: (p: SavedPreset) => void
  onDeletePreset: (id: string) => void
}) {
  const goalHms = splitHms(draft.goalSeconds)
  const currentHms = splitHms(draft.currentSeconds ?? 0)
  const { locale, m } = useI18n()
  const pi = m.plannerIntensity
  const ps = m.plannerSafety
  const intensityMode = normalizePlannerIntensityMode(draft.intensityMode)
  const intensityWarning = plannerIntensityWarning(intensityMode, locale)
  const totalWeeks = draft.weeksOverride ?? PLANNER_DURATIONS[draft.duration].weeks
  const shortPlanNotice = plannerShortPlanNotice(totalWeeks, draft.runningExperience, locale)
  const safetyWarnings = buildPlannerSafetyWarnings(
    { intensityMode, runningExperience: draft.runningExperience, injuryStatus: draft.injuryStatus },
    locale,
  )
  const goalPresets = PLANNER_GOAL_DISTANCES[draft.goalDistance].presets
  const pointDays = draft.pointDays
  const weightTier = resolveWeightTier(draft.weightTier)
  const weightTierDef = PLANNER_WEIGHT_TIERS[weightTier]
  const weightBand = weightTierBandFor(weightTier, draft.gender)
  const suggestedTier = suggestWeightTierForGoal(draft.goalDistance, draft.goalSeconds)
  // 프리셋 삭제는 X 한 번으로 지워지지 않게 확인 모달을 한 번 거친다
  const [pendingDelete, setPendingDelete] = useState<SavedPreset | null>(null)

  function confirmDeletePreset() {
    if (!pendingDelete) return
    onDeletePreset(pendingDelete.id)
    setPendingDelete(null)
  }

  function togglePointDay(day: PlannerWeekday) {
    const active = pointDays.includes(day)
    if (active) {
      if (pointDays.length <= 2) return
      onPatch({ pointDays: pointDays.filter((d) => d !== day) })
    } else {
      if (pointDays.length >= 3) return
      onPatch({ pointDays: PLANNER_WEEKDAYS.filter((d) => pointDays.includes(d) || d === day) })
    }
  }

  function changeCurrentDistance(value: string) {
    if (!value) {
      onPatch({ currentDistance: null, currentSeconds: null })
      return
    }
    const d = value as PlannerGoalDistance
    const list = PLANNER_GOAL_DISTANCES[d].presets
    const preset = list[Math.floor(list.length / 2)]
    onPatch({ currentDistance: d, currentSeconds: preset.seconds })
  }

  return (
    <>
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        onGenerate()
      }}
    >
      <div className="grid gap-3 lg:grid-cols-2">
        {/* 1. 목표 */}
        <Block step="1" title="목표 종목 · 달성 기록">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="목표 종목">
              {DISTANCE_KEYS.map((d) => (
                <Chip
                  key={d}
                  active={draft.goalDistance === d}
                  onClick={() => onPatch({ goalDistance: d })}
                  dataTestId={`goal-distance-${d}`}
                >
                  {PLANNER_GOAL_DISTANCES[d].label}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <FieldLabel>목표 기록</FieldLabel>
              <TimeFields
                h={goalHms.hours}
                m={goalHms.minutes}
                s={goalHms.seconds}
                labelPrefix="goal"
                onChange={(v) => onPatch({ goalSeconds: v.h * 3600 + v.m * 60 + v.s })}
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {goalPresets.map((p) => (
                <Chip
                  key={p.label}
                  size="sm"
                  active={draft.goalSeconds === p.seconds}
                  onClick={() => onPatch({ goalSeconds: p.seconds })}
                  dataTestId={`goal-preset-${p.label}`}
                >
                  {p.label}
                </Chip>
              ))}
            </div>
          </div>
        </Block>

        {/* 2. 기간 */}
        <Block step="2" title="훈련 기간 · 시작일">
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
              {DURATION_KEYS.map((key) => {
                const def = PLANNER_DURATIONS[key]
                const active = draft.duration === key
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    data-testid={`duration-${key}`}
                    onClick={() => onPatch({ duration: key })}
                    className={
                      active
                        ? 'rounded-xl border border-sky-500 bg-sky-500 px-1.5 py-2 text-center text-white shadow-sm'
                        : 'rounded-xl border border-sky-200 bg-white px-1.5 py-2 text-center text-slate-600 hover:border-sky-300 hover:bg-sky-50'
                    }
                  >
                    <span className="block text-[13px] font-bold leading-none">{def.label}</span>
                    <span className={'mt-1 block text-[10.5px] leading-none ' + (active ? 'text-sky-100' : 'text-slate-400')}>
                      {def.weeks}주
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="text-[11.5px] leading-relaxed text-slate-500">
              {draft.weeksOverride != null
                ? `대회일 기준 ${draft.weeksOverride}주 스케줄로 설정됐어요. 기간 버튼을 누르면 이 기준이 풀려요.`
                : PLANNER_DURATIONS[draft.duration].note}
            </p>
            {shortPlanNotice ? (
              <p
                data-testid="planner-short-plan-notice"
                data-tone={shortPlanNotice.tone}
                className={
                  'rounded-xl border px-3 py-2 text-[11.5px] leading-relaxed font-bold break-keep ' +
                  (shortPlanNotice.tone === 'warn'
                    ? 'border-orange-300 bg-orange-50 text-orange-800'
                    : 'border-sky-200 bg-sky-50 text-sky-800')
                }
              >
                {shortPlanNotice.tone === 'warn' ? '⚠️ ' : 'ℹ️ '}
                {shortPlanNotice.text}
              </p>
            ) : null}
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <FieldLabel>시작일 (첫 주 월요일 기준)</FieldLabel>
                <input
                  type="date"
                  aria-label="시작일"
                  data-testid="start-date"
                  value={draft.startDate}
                  onChange={(e) => onPatch({ startDate: e.target.value })}
                  className={textInputClass}
                />
              </label>
              <div className="flex flex-col gap-1">
                <PlannerMemberField value={draft.athleteName ?? ''} onPatch={onPatch} />
              </div>
            </div>
          </div>
        </Block>

        {/* 3. 현재 수준 */}
        <Block step="3" title="현재 수준 (선택 — 갭 적응용)">
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <FieldLabel>현재 기록 종목</FieldLabel>
                <select
                  aria-label="현재 기록 종목"
                  data-testid="current-distance"
                  value={draft.currentDistance ?? ''}
                  onChange={(e) => changeCurrentDistance(e.target.value)}
                  className={selectClass}
                >
                  <option value="">입력 안 함</option>
                  {DISTANCE_KEYS.map((d) => (
                    <option key={d} value={d}>
                      {PLANNER_GOAL_DISTANCES[d].label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex flex-col gap-1">
                <FieldLabel>현재 기록</FieldLabel>
                <div className={draft.currentDistance ? '' : 'pointer-events-none opacity-40'}>
                  <TimeFields
                    h={currentHms.hours}
                    m={currentHms.minutes}
                    s={currentHms.seconds}
                    labelPrefix="current"
                    onChange={(v) =>
                      onPatch({
                        currentSeconds: v.h * 3600 + v.m * 60 + v.s,
                        currentDistance: draft.currentDistance ?? 'half',
                      })
                    }
                  />
                </div>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="flex flex-col gap-1">
                <FieldLabel>현재 주간 마일리지</FieldLabel>
                <NumInput
                  value={draft.weeklyKm ?? null}
                  onChange={(v) => onPatch({ weeklyKm: v })}
                  ariaLabel="현재 주간 마일리지"
                  testId="weekly-km"
                  placeholder="선택"
                  unit="km/주"
                  min={5}
                  max={250}
                />
              </label>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <FieldLabel>주당 훈련 가능 일수</FieldLabel>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="주당 훈련 일수">
                  {[3, 4, 5, 6].map((n) => (
                    <Chip
                      key={n}
                      active={draft.daysPerWeek === n}
                      onClick={() => onPatch({ daysPerWeek: n })}
                      dataTestId={`days-${n}`}
                    >
                      {n}일
                    </Chip>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <FieldLabel>포인트 훈련 요일 (2~3개 · 첫 요일 = 품질, 마지막 요일 = LSD·거리주)</FieldLabel>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="포인트 훈련 요일">
                {PLANNER_WEEKDAYS.map((d) => {
                  const active = pointDays.includes(d)
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={active}
                      aria-label={`포인트 요일 ${d}`}
                      data-testid={`point-day-${d}`}
                      disabled={active ? pointDays.length <= 2 : pointDays.length >= 3}
                      onClick={() => togglePointDay(d)}
                      className={
                        'h-9 w-9 rounded-full border text-sm font-bold transition-colors disabled:cursor-not-allowed ' +
                        (active
                          ? 'border-sky-500 bg-sky-500 text-white shadow-sm'
                          : 'border-sky-200 bg-white text-slate-500 hover:border-sky-300 hover:bg-sky-50 disabled:opacity-40')
                      }
                    >
                      {d}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </Block>

        {/* 4. 신체·컨디션 */}
        <Block step="4" title="신체 · 컨디션 정보">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div className="flex flex-col gap-1">
                <FieldLabel>성별</FieldLabel>
                <div className="flex gap-1.5">
                  <Chip active={draft.gender === 'male'} onClick={() => onPatch({ gender: 'male' })} dataTestId="gender-male">
                    남
                  </Chip>
                  <Chip active={draft.gender === 'female'} onClick={() => onPatch({ gender: 'female' })} dataTestId="gender-female">
                    여
                  </Chip>
                </div>
              </div>
              <label className="flex flex-col gap-1">
                <FieldLabel>키</FieldLabel>
                <NumInput
                  value={draft.heightCm}
                  onChange={(v) => onPatch({ heightCm: v ?? 0 })}
                  ariaLabel="키"
                  testId="height-cm"
                  unit="cm"
                  min={120}
                  max={220}
                />
              </label>
              <label className="flex flex-col gap-1">
                <FieldLabel>현재 체중</FieldLabel>
                <NumInput
                  value={draft.weightKg}
                  onChange={(v) => onPatch({ weightKg: v ?? 0 })}
                  ariaLabel="현재 체중"
                  testId="weight-kg"
                  unit="kg"
                  step={0.1}
                  min={30}
                  max={200}
                />
              </label>
            </div>
            <div className="flex flex-col gap-1.5" data-testid="weight-tier-group">
              <FieldLabel>체중 기준 수준 (러너 유형)</FieldLabel>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="체중 기준 수준">
                {PLANNER_WEIGHT_TIER_IDS.map((t) => (
                  <Chip
                    key={t}
                    active={weightTier === t}
                    onClick={() => onPatch({ weightTier: t })}
                    ariaLabel={PLANNER_WEIGHT_TIERS[t].hint}
                    dataTestId={`weight-tier-${t}`}
                  >
                    {PLANNER_WEIGHT_TIERS[t].label}
                  </Chip>
                ))}
              </div>
              <p className="text-[11px] leading-relaxed text-slate-500" data-testid="weight-tier-band">
                {draft.gender === 'male' ? '남' : '여'} · BMI {weightBand.low.toFixed(1)}~{weightBand.high.toFixed(1)} · 체지방 참고{' '}
                {weightBand.bodyFatLow}~{weightBand.bodyFatHigh}% · {weightTierDef.hint}
              </p>
              {suggestedTier !== weightTier ? (
                <p className="text-[11px] leading-relaxed text-sky-700" data-testid="weight-tier-suggest">
                  목표 기록 기준 추천: {PLANNER_WEIGHT_TIERS[suggestedTier].label}
                  <button
                    type="button"
                    onClick={() => onPatch({ weightTier: suggestedTier })}
                    data-testid="weight-tier-apply"
                    className="ml-1.5 font-bold underline underline-offset-2 hover:text-sky-900"
                  >
                    적용
                  </button>
                </p>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <label className="flex flex-col gap-1">
                <FieldLabel>나이 (선택)</FieldLabel>
                <NumInput
                  value={draft.age ?? null}
                  onChange={(v) => onPatch({ age: v })}
                  ariaLabel="나이"
                  testId="age"
                  placeholder="선택"
                  unit="세"
                  min={10}
                  max={90}
                />
              </label>
              <label className="flex flex-col gap-1">
                <FieldLabel>체지방률 (선택 · 참고 {weightBand.bodyFatLow}~{weightBand.bodyFatHigh}%)</FieldLabel>
                <NumInput
                  value={draft.bodyFatPct ?? null}
                  onChange={(v) => onPatch({ bodyFatPct: v })}
                  ariaLabel="체지방률"
                  testId="body-fat"
                  placeholder="선택"
                  unit="%"
                  step={0.1}
                />
              </label>
              <label className="col-span-2 flex flex-col gap-1">
                <FieldLabel>최대심박수 (선택 · 미입력 시 나이로 추정)</FieldLabel>
                <NumInput
                  value={draft.maxHr ?? null}
                  onChange={(v) => onPatch({ maxHr: v })}
                  ariaLabel="최대심박수"
                  testId="max-hr"
                  placeholder="예: 185"
                  unit="bpm"
                  min={140}
                  max={210}
                />
              </label>
            </div>
            <div className="flex flex-col gap-1.5">
              <FieldLabel>근력 상태</FieldLabel>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="근력 상태">
                {STRENGTH_KEYS.map((lv) => (
                  <Chip
                    key={lv}
                    active={draft.strengthLevel === lv}
                    onClick={() => onPatch({ strengthLevel: lv })}
                    ariaLabel={STRENGTH_LEVEL_LABELS[lv]}
                    dataTestId={`strength-${lv}`}
                  >
                    {STRENGTH_SHORT[lv]}
                  </Chip>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">{STRENGTH_LEVEL_LABELS[draft.strengthLevel]}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <FieldLabel>근육 · 부상 상태</FieldLabel>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="근육·부상 상태">
                {MUSCLE_KEYS.map((k) => (
                  <Chip
                    key={k}
                    active={draft.muscleCondition === k}
                    onClick={() => onPatch({ muscleCondition: k })}
                    ariaLabel={MUSCLE_CONDITION_LABELS[k]}
                    dataTestId={`muscle-${k}`}
                  >
                    {MUSCLE_SHORT[k]}
                  </Chip>
                ))}
              </div>
            </div>

            {/* 엘리트 코칭 엔진 2단계 — ⚡ 엘리트 탄력·발목 강성 모드(기본 OFF · competitive/elite 선택 시 안내 강조) */}
            <div className="flex flex-col gap-1.5" data-testid="planner-elite-strength-group">
              <FieldLabel>엘리트 탄력 · 발목 강성</FieldLabel>
              <label
                data-testid="planner-elite-strength-mode"
                className={
                  'flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2 transition ' +
                  (draft.eliteStrengthMode === true
                    ? 'border-blue-500 bg-blue-50/80 ring-1 ring-blue-300'
                    : weightTier === 'general'
                      ? 'border-sky-100 bg-white hover:bg-sky-50/60'
                      : 'border-amber-300 bg-amber-50/70 hover:bg-amber-50')
                }
              >
                <input
                  type="checkbox"
                  data-testid="planner-elite-strength-mode-checkbox"
                  checked={draft.eliteStrengthMode === true}
                  onChange={(e) => onPatch({ eliteStrengthMode: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
                />
                <span className="min-w-0">
                  <span className="block text-[12px] leading-tight font-extrabold text-slate-900">
                    ⚡ 엘리트 탄력·발목 강성 모드
                  </span>
                  <span className="mt-0.5 block text-[10.5px] leading-snug font-semibold break-keep text-slate-500">
                    주 2회 · 최소 48시간 간격 — 등척성 카프 홀드 · 저접지 플라이오 · 전방 회복 드릴
                  </span>
                  <span
                    data-testid="planner-elite-strength-hint"
                    className={
                      'mt-1 block text-[10.5px] leading-snug font-bold break-keep ' +
                      (weightTier === 'general' ? 'text-slate-500' : 'text-amber-800')
                    }
                  >
                    {weightTier === 'general'
                      ? '일반 건강 — 기본형(양발 포고 홉 · 맨몸 등척성)으로 동작 난이도가 자동 조정됩니다.'
                      : '기록형·엘리트 권장 — 아킬레스·발목 강성과 짧은 접지시간을 함께 올립니다.'}{' '}
                    「러닝 + 근력·보강운동」으로 배정하면 회원 화면에 발목 탄성 루틴이 표시됩니다.
                  </span>
                </span>
              </label>
            </div>
          </div>
        </Block>

        {/* 5. 훈련 강도 · 양 — 4단계 프로필 (balanced 가 기존 계산과 100% 동일) */}
        <div className="lg:col-span-2">
          <Block step="5" title={pi.title}>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="group" aria-label={pi.title} data-testid="planner-intensity-group">
              {PLANNER_INTENSITY_MODES.map((mode) => {
                const profile = PLANNER_INTENSITY_PROFILES[mode]
                const active = intensityMode === mode
                const warn = profile.injuryWarning
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    data-testid={`planner-intensity-${mode}`}
                    onClick={() => onPatch({ intensityMode: mode })}
                    className={
                      'rounded-xl border px-2 py-2 text-left transition ' +
                      (active
                        ? warn
                          ? 'border-orange-500 bg-orange-500 text-white shadow-sm'
                          : 'border-sky-500 bg-sky-500 text-white shadow-sm'
                        : warn
                          ? 'border-orange-300 bg-orange-50/70 text-orange-900 hover:border-orange-400 hover:bg-orange-50'
                          : 'border-sky-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50')
                    }
                  >
                    <span className="block text-[13px] leading-none font-extrabold">{plannerIntensityLabel(mode, locale)}</span>
                    <span
                      className={
                        'mt-1 block text-[10.5px] leading-tight font-semibold tabular-nums ' +
                        (active ? 'text-white/85' : 'text-slate-500')
                      }
                    >
                      {formatMessage(pi.volumeLine, {
                        weekly: profile.weeklyVolumeFactor.toFixed(2),
                        point: profile.pointSessionFactor.toFixed(2),
                      })}
                    </span>
                    {warn ? (
                      <span
                        className={
                          'mt-1 block text-[10px] leading-tight font-extrabold ' +
                          (active ? 'text-white' : 'text-orange-700')
                        }
                      >
                        ⚠️
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-slate-600" data-testid="planner-intensity-hint">
              {plannerIntensityHint(intensityMode, locale)}
            </p>
            {intensityWarning ? (
              <p
                data-testid="planner-intensity-warning"
                className="mt-2 rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-[11.5px] leading-relaxed font-bold break-keep text-orange-800"
              >
                ⚠️ {intensityWarning}
              </p>
            ) : null}

            {/* 러닝 경력 · 부상 상태 (선택) — 조합에 따른 실시간 안전 경고 */}
            <div className="mt-3 space-y-2.5 border-t border-sky-100 pt-3" data-testid="planner-safety-section">
              <div className="flex flex-col gap-1.5">
                <FieldLabel>{ps.experienceLabel}</FieldLabel>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={ps.experienceLabel}>
                  {PLANNER_RUNNING_EXPERIENCES.map((key) => (
                    <Chip
                      key={key}
                      active={draft.runningExperience === key}
                      onClick={() =>
                        onPatch({ runningExperience: draft.runningExperience === key ? null : key })
                      }
                      dataTestId={`planner-experience-${key}`}
                    >
                      {plannerRunningExperienceLabel(key, locale) ?? key}
                    </Chip>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <FieldLabel>{ps.injuryLabel}</FieldLabel>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={ps.injuryLabel}>
                  {PLANNER_INJURY_STATUSES.map((key) => (
                    <Chip
                      key={key}
                      active={draft.injuryStatus === key}
                      onClick={() => onPatch({ injuryStatus: draft.injuryStatus === key ? null : key })}
                      dataTestId={`planner-injury-${key}`}
                    >
                      {key === 'none' ? ps.injuryNone : key === 'minor' ? ps.injuryMinor : ps.injuryRecovering}
                    </Chip>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5" data-testid="planner-safety-warnings">
                {safetyWarnings.map((w) => (
                  <p key={w.code} data-testid={`planner-safety-warning-${w.code}`} className={plannerSafetyWarningClass(w.level)}>
                    ⚠️ {w.text}
                  </p>
                ))}
              </div>
            </div>
          </Block>
        </div>
      </div>

      {errors.length > 0 ? (
        <ul
          data-testid="planner-errors"
          className="space-y-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700"
        >
          {errors.map((e) => (
            <li key={e}>· {e}</li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          data-testid="planner-generate"
          className="h-11 rounded-xl bg-sky-600 px-5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-sky-700 active:bg-sky-800"
        >
          {hasPlan ? '스케줄 다시 생성' : '스케줄 생성'}
        </button>
        <button
          type="button"
          onClick={onReset}
          className="h-11 rounded-xl border border-sky-200 bg-white px-4 text-sm font-semibold text-slate-600 hover:bg-sky-50"
        >
          초기화
        </button>
        <span className="text-[11.5px] text-slate-500">
          {hasPlan ? '생성 후 입력을 바꾸면 스케줄이 바로 갱신됩니다.' : '입력 후 「스케줄 생성」을 누르세요.'}
        </span>
      </div>

      {/* 프리셋 */}
      <div className="rounded-xl border border-dashed border-sky-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <FieldLabel>내 프리셋 (이 브라우저에만 저장)</FieldLabel>
          <input
            type="text"
            aria-label="프리셋 이름"
            data-testid="preset-name"
            placeholder="프리셋 이름 (예: 김철수 풀 3:30)"
            value={presetName}
            onChange={(e) => onPresetName(e.target.value)}
            className="h-9 min-w-0 flex-1 basis-48 rounded-lg border border-sky-200 bg-white px-2.5 text-sm text-slate-800 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
          />
          <button
            type="button"
            data-testid="preset-save"
            onClick={onSavePreset}
            className="h-9 rounded-lg border border-sky-300 bg-sky-50 px-3 text-xs font-bold text-sky-700 hover:bg-sky-100"
          >
            프리셋 저장
          </button>
        </div>
        {presets.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5" data-testid="preset-list">
            {presets.map((p) => (
              <span
                key={p.id}
                className="inline-flex items-center overflow-hidden rounded-full border border-sky-200 bg-sky-50/60 text-xs"
              >
                <button
                  type="button"
                  onClick={() => onLoadPreset(p)}
                  className="px-2.5 py-1 font-semibold text-sky-800 hover:bg-sky-100"
                >
                  {p.name}
                </button>
                <button
                  type="button"
                  aria-label={`${p.name} 삭제`}
                  data-testid={`preset-delete-${p.id}`}
                  onClick={() => setPendingDelete(p)}
                  className="border-l border-sky-200 px-2 py-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-[11px] text-slate-400">저장된 프리셋이 없습니다. 자주 쓰는 회원 설정을 저장해 두면 한 번에 불러올 수 있습니다.</p>
        )}
      </div>
    </form>

    {/* 프리셋 삭제 확인 — [삭제]를 눌렀을 때만 지워진다(취소·바깥 클릭·Esc는 그대로 닫힘) */}
    <CrewModal
      open={pendingDelete !== null}
      onOpenChange={(open) => {
        if (!open) setPendingDelete(null)
      }}
      title="프리셋 삭제"
      description="이 브라우저에 저장된 프리셋이 삭제되며 되돌릴 수 없어요."
      footer={
        <>
          <button
            type="button"
            data-testid="preset-delete-cancel"
            onClick={() => setPendingDelete(null)}
            className="btn-ghost !px-3.5 !py-2 !text-[12px]"
          >
            취소
          </button>
          <button
            type="button"
            data-testid="preset-delete-confirm"
            onClick={confirmDeletePreset}
            className="inline-flex h-9 items-center justify-center rounded-xl bg-rose-600 px-4 text-[12px] font-extrabold text-white transition-colors hover:bg-rose-700"
          >
            삭제
          </button>
        </>
      }
    >
      <div
        className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3"
        data-testid="preset-delete-confirm-body"
      >
        <div className="text-[10.5px] font-extrabold text-rose-500">삭제할 프리셋</div>
        <div className="mt-0.5 text-[14px] font-extrabold break-all text-slate-900" data-testid="preset-delete-target">
          {pendingDelete?.name}
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-slate-600">
          「{pendingDelete?.name}」 프리셋을 삭제할까요?
        </p>
      </div>
    </CrewModal>
    </>
  )
}
