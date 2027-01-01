'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { PLANNER_GOAL_DISTANCES } from '@/lib/training-planner-patterns'
import { getMessages } from '@/lib/i18n/messages'
import {
  buildTrainingPlan,
  formatRaceTime,
  nextMondayFrom,
  validatePlannerInput,
  type PlannerInput,
  type TrainingPlan,
} from '@/lib/training-planner'
import {
  buildMonthCopyText,
  buildPlanCsv,
  buildPlanFileName,
  buildWeekCopyText,
} from '@/lib/training-planner-export'
import { buildPlanXlsxBuffer, buildPlanXlsxFileName, XLSX_MIME_TYPE } from '@/lib/training-planner-xlsx'
import { AssignedPlansAdmin } from './assigned-plans-admin'
import { PlanRequestsInbox } from './plan-requests-inbox'
import { PlannerAssignModal } from './planner-assign-modal'
import { PlannerForm, type SavedPreset } from './planner-form'
import { PlannerOverview } from './planner-overview'
import { PlannerPrintBlock } from './planner-print'
import { PlannerSchedule, type PlannerView } from './planner-schedule'
import { Card } from './planner-ui'
import { buildPlannerPatchFromPlanRequest, type PlanRequestAdminItem } from '@/lib/plan-requests'
import { readPlannerInputForEdit, type AdminAssignedPlanDetail } from '@/lib/assigned-training-plans'

const PRESET_KEY = 'crewone:training-planner-presets:v1'

/** 아래 /pace/planner 폼으로 수정 모드에 들어간 배정 플랜 정보 */
type EditingAssignedPlan = {
  id: string
  memberId: string
  memberName: string
  title: string
  originalAutoTitle: string
  originalGoalDistance: string
  originalGoalSeconds: number
  originalWeeks: number
  includeStrength: boolean
}

function makeDefaultInput(todayKst: string): PlannerInput {
  return {
    athleteName: '',
    goalDistance: 'full',
    goalSeconds: 3 * 3600 + 30 * 60,
    currentDistance: null,
    currentSeconds: null,
    weeklyKm: null,
    daysPerWeek: 5,
    pointDays: ['목', '일'],
    gender: 'male',
    heightCm: 175,
    weightKg: 70,
    weightTier: 'general',
    strengthLevel: 3,
    muscleCondition: 'good',
    age: null,
    bodyFatPct: null,
    maxHr: null,
    duration: '4m',
    startDate: nextMondayFrom(todayKst),
    intensityMode: 'balanced',
    runningExperience: null,
    injuryStatus: null,
  }
}

/** 클립보드 복사 — navigator.clipboard 실패 시 textarea + execCommand 폴백 */
async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fallback below
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.top = '0'
    area.style.left = '0'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.focus()
    area.select()
    area.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

const PRINT_CSS = `
@media print {
  [data-sidebar="sidebar"], header { display: none !important; }
  [data-print-hide] { display: none !important; }
  [data-print-only] { display: block !important; }
  .h-svh, .max-h-svh { height: auto !important; max-height: none !important; }
  .overflow-hidden, .overflow-y-auto, .overflow-x-clip { overflow: visible !important; }
  .bg-background { background: #fff !important; }
  body { background: #fff !important; }
}
@page { margin: 10mm; }
`

export function TrainingPlannerApp({ todayKst }: { todayKst: string }) {
  const [draft, setDraft] = useState<PlannerInput>(() => makeDefaultInput(todayKst))
  const [committed, setCommitted] = useState<PlannerInput | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [view, setView] = useState<PlannerView>('month')
  const [weekIndex, setWeekIndex] = useState(1)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [xlsxBusy, setXlsxBusy] = useState(false)
  const [xlsxError, setXlsxError] = useState<string | null>(null)
  const [presets, setPresets] = useState<SavedPreset[]>([])
  const [presetName, setPresetName] = useState('')
  const [presetLoaded, setPresetLoaded] = useState(false)
  const [assignOpen, setAssignOpen] = useState(false)
  const [assignRefresh, setAssignRefresh] = useState(0)
  const [assignToast, setAssignToast] = useState<string | null>(null)
  const [planToast, setPlanToast] = useState<string | null>(null)
  // 배정된 회원 관리 → 「누르면 수정」 — 편집 중인 배정 플랜 · 로딩 · 저장 상태
  const [editing, setEditing] = useState<EditingAssignedPlan | null>(null)
  const [editLoadingId, setEditLoadingId] = useState<string | null>(null)
  const [editBusy, setEditBusy] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const [editToast, setEditToast] = useState<string | null>(null)

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PRESET_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as unknown
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (Array.isArray(parsed)) setPresets(parsed as SavedPreset[])
      }
    } catch {
      // ignore storage errors
    }
    setPresetLoaded(true)
  }, [])

  function persistPresets(next: SavedPreset[]) {
    setPresets(next)
    try {
      window.localStorage.setItem(PRESET_KEY, JSON.stringify(next))
    } catch {
      // ignore quota / private mode
    }
  }

  const plan: TrainingPlan | null = useMemo(() => {
    if (!committed) return null
    try {
      return buildTrainingPlan(committed)
    } catch (e) {
      console.error('[training-planner] build failed', e)
      return null
    }
  }, [committed])

  const patchDraft = useCallback(
    (rawPatch: Partial<PlannerInput>) => {
      let patch = rawPatch
      // 받은 신청서 불러오기로 대회일 기준 주수(weeksOverride)를 잡았을 때, 기간 버튼을 직접 바꾸면 그 기준을 푼다
      if (patch.duration && patch.weeksOverride === undefined) {
        patch = { ...patch, weeksOverride: null }
      }
      // 종목을 바꿨을 때 기존 목표 기록이 새 종목 범위를 크게 벗어나면 기본 프리셋으로 맞춘다
      if (patch.goalDistance && patch.goalDistance !== draft.goalDistance && patch.goalSeconds === undefined) {
        const list = PLANNER_GOAL_DISTANCES[patch.goalDistance].presets
        const min = list[0].seconds
        const max = list[list.length - 1].seconds
        if (draft.goalSeconds < min || draft.goalSeconds > max * 1.25) {
          patch = { ...patch, goalSeconds: list[Math.min(list.length - 1, 3)].seconds }
        }
      }
      const next = { ...draft, ...patch }
      setDraft(next)
      if (committed) {
        const v = validatePlannerInput(next)
        if (v.ok) {
          setCommitted(next)
          setErrors([])
        } else {
          setErrors(v.errors)
        }
      }
    },
    [draft, committed],
  )

  function generate() {
    const v = validatePlannerInput(draft)
    if (!v.ok) {
      setErrors(v.errors)
      return
    }
    setErrors([])
    setCommitted({ ...draft })
    if (!committed) setView('month')
  }

  function reset() {
    setDraft(makeDefaultInput(todayKst))
    setCommitted(null)
    setErrors([])
    setView('month')
    setWeekIndex(1)
    setPresetName('')
    setEditing(null)
    setEditError(null)
  }

  /** 편집 배너와 폼이 함께 보이도록 아래 /pace/planner 폼으로 부드럽게 스크롤 */
  function scrollToPlannerForm() {
    document.querySelector('[data-testid="planner-form-card"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  /** 「배정된 회원 관리」 카드 탭 · ✏️ 수정 → 상세를 읽어 저장된 설정을 아래 폼에 그대로 복원하고 수정 모드 진입 */
  async function handleEditPlan(planId: string) {
    if (editLoadingId || editBusy) return
    setEditLoadingId(planId)
    setEditError(null)
    try {
      const res = await fetch(`/api/admin/training-plans/${encodeURIComponent(planId)}`, { cache: 'no-store' })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        plan?: AdminAssignedPlanDetail
      }
      if (!res.ok || data.ok !== true || !data.plan) {
        throw new Error(data.error || '배정 플랜을 불러오지 못했어요.')
      }
      const detail = data.plan
      const restored =
        readPlannerInputForEdit({ input: detail.input }, detail.startDate) ?? makeDefaultInput(todayKst)
      setDraft(restored)
      setCommitted(restored)
      setErrors([])
      setView('month')
      setWeekIndex(1)
      const originalGoalDistance = detail.input?.goalDistance ?? restored.goalDistance
      const originalGoalSeconds = detail.input?.goalSeconds ?? restored.goalSeconds
      const originalWeeks = detail.weeks ?? restored.weeksOverride ?? 0
      const originalLabel = PLANNER_GOAL_DISTANCES[restored.goalDistance].label
      setEditing({
        id: detail.id,
        memberId: detail.memberId,
        memberName: detail.memberName,
        title: detail.title,
        originalAutoTitle: `${originalLabel} ${formatRaceTime(originalGoalSeconds)} (${originalWeeks}주)`,
        originalGoalDistance,
        originalGoalSeconds,
        originalWeeks,
        includeStrength: detail.strengthIncluded === true,
      })
      window.setTimeout(scrollToPlannerForm, 120)
    } catch (err) {
      const message = err instanceof Error ? err.message : '배정 플랜을 불러오지 못했어요.'
      setEditToast(message)
      window.setTimeout(() => setEditToast((cur) => (cur === message ? null : cur)), 4500)
    } finally {
      setEditLoadingId(null)
    }
  }

  /** 수정 취소 — 편집 모드 종료(폼 내용은 그대로 둔다) */
  function handleEditCancel() {
    if (editBusy) return
    setEditing(null)
    setEditError(null)
  }

  /** 수정 내용 저장 — PATCH /api/admin/training-plans/[id] → 토스트 + 목록 새로고침 + 편집 모드 종료 */
  async function handleEditSave() {
    if (!editing || editBusy) return
    const validation = validatePlannerInput(draft)
    if (!validation.ok) {
      setErrors(validation.errors)
      setEditError(validation.errors[0] ?? '입력값을 확인해 주세요.')
      scrollToPlannerForm()
      return
    }
    let nextPlan: TrainingPlan
    try {
      nextPlan = buildTrainingPlan(draft)
    } catch (e) {
      console.error('[training-planner] edit build failed', e)
      setEditError('스케줄을 다시 생성하지 못했어요. 입력값을 확인해 주세요.')
      return
    }
    setEditBusy(true)
    setEditError(null)
    try {
      const autoTitle = `${nextPlan.goal.label} ${nextPlan.goal.timeLabel} (${nextPlan.weeksCount}주)`
      const sameShape =
        editing.originalGoalDistance === nextPlan.goal.distance &&
        editing.originalGoalSeconds === Math.round(nextPlan.goal.seconds) &&
        editing.originalWeeks === nextPlan.weeksCount
      const title = editing.title === editing.originalAutoTitle ? autoTitle : sameShape ? editing.title : autoTitle
      const res = await fetch(`/api/admin/training-plans/${encodeURIComponent(editing.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          planJson: nextPlan,
          includeStrength: editing.includeStrength,
          eliteStrengthMode: editing.includeStrength && draft.eliteStrengthMode === true,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || data.ok !== true) throw new Error(data.error || '수정 내용을 저장하지 못했어요.')
      setCommitted({ ...draft })
      setErrors([])
      setEditing(null)
      setEditError(null)
      setAssignRefresh((n) => n + 1)
      const message = '수정 저장됐어요 ✓'
      setEditToast(message)
      window.setTimeout(() => setEditToast((cur) => (cur === message ? null : cur)), 4500)
    } catch (err) {
      setEditError(err instanceof Error ? err.message : '수정 내용을 저장하지 못했어요.')
    } finally {
      setEditBusy(false)
    }
  }

  function savePreset() {
    const auto = `${draft.athleteName?.trim() || '회원'} ${PLANNER_GOAL_DISTANCES[draft.goalDistance].shortLabel} ${formatRaceTime(draft.goalSeconds)}`
    const name = presetName.trim() || auto
    const item: SavedPreset = {
      id: `${Date.now()}`,
      name,
      savedAt: new Date().toISOString(),
      input: draft,
    }
    persistPresets([item, ...presets.filter((p) => p.name !== name)].slice(0, 20))
    setPresetName('')
  }

  function loadPreset(p: SavedPreset) {
    setDraft(p.input)
    setCommitted(p.input)
    setErrors([])
    setView('month')
    setWeekIndex(1)
  }

  function deletePreset(id: string) {
    persistPresets(presets.filter((p) => p.id !== id))
  }

  async function handleCopy(text: string, key: string) {
    const ok = await copyTextToClipboard(text)
    setCopiedKey(ok ? key : 'fail')
    window.setTimeout(() => setCopiedKey((cur) => (cur === key || cur === 'fail' ? null : cur)), 1800)
  }

  function handleDownloadCsv() {
    if (!plan) return
    const csv = buildPlanCsv(plan)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = buildPlanFileName(plan)
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  /** 스타일 엑셀(.xlsx) — 요약(A4 1페이지) · 주간 스케줄 표 · 일간 상세 · 코칭 가이드 4시트, 전부 브라우저에서 생성 */
  async function handleDownloadXlsx() {
    if (!plan || xlsxBusy) return
    setXlsxBusy(true)
    setXlsxError(null)
    try {
      const buf = await buildPlanXlsxBuffer(plan)
      const blob = new Blob([buf], { type: XLSX_MIME_TYPE })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = buildPlanXlsxFileName(plan)
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (e) {
      console.error('[training-planner] xlsx export failed', e)
      setXlsxError('엑셀 파일 생성에 실패했습니다. 잠시 후 다시 시도하거나 CSV로 내려받아 주세요.')
    } finally {
      setXlsxBusy(false)
    }
  }

  function handleLoadPlanRequest(item: PlanRequestAdminItem) {
    const { patch, note } = buildPlannerPatchFromPlanRequest(item, { todayKey: todayKst })
    setEditing(null)
    setEditError(null)
    patchDraft(patch)
    setErrors([])
    const msg = `✅ 불러왔어요 — ${item.name} · ${note}`
    setPlanToast(msg)
    window.setTimeout(() => {
      setPlanToast((cur) => (cur === msg ? null : cur))
    }, 4500)
    window.setTimeout(() => {
      document.querySelector('[data-testid="planner-generate"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 80)
  }

  function handlePrint() {
    window.print()
  }

  const weekToolbarLabel = view === 'month' ? '선택 주 카톡 복사' : '이번 주 카톡 복사'

  return (
    <div
      data-testid="training-planner-root"
      className="min-w-0 rounded-2xl border border-sky-100 bg-gradient-to-b from-sky-50 via-white to-sky-50/70 p-3 text-slate-900 shadow-sm sm:p-5"
    >
      <style>{PRINT_CSS}</style>

      <div data-print-hide className="space-y-4">
        <header>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-sky-600 px-2.5 py-1 text-[10.5px] font-bold leading-none text-white">
              관리자 전용
            </span>
            <span className="text-[11px] font-semibold text-slate-400">CrewOne · 트레이닝 랩 연동</span>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
              <button
                type="button"
                data-testid="copy-plan-request-link"
                onClick={() => handleCopy(`${window.location.origin}/plan-request`, 'plan-request-link')}
                className="inline-flex h-8 items-center rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-[11.5px] font-bold text-blue-700 hover:bg-blue-100"
              >
                {copiedKey === 'plan-request-link' ? '링크 복사됨 ✓' : '🔗 스케줄 신청 링크 복사'}
              </button>
              <Link
                href="/pace"
                data-testid="planner-back-to-pace"
                className="inline-flex h-8 items-center rounded-lg border border-sky-200 bg-white px-2.5 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50"
              >
                ← 트레이닝 랩
              </Link>
            </div>
          </div>
          <h1 className="mt-2 text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
            맞춤 훈련 스케줄 생성기
          </h1>
          <p className="mt-1 max-w-3xl break-keep text-[12px] leading-relaxed text-slate-500">
            엑셀 62개(원스텝 썸머 · 넥스트스탭 · 넥스트 선수반 1기) 패턴과 CrewOne 트레이닝 랩 페이스로 1~6개월의{' '}
            <b className="text-slate-700">월간 · 주간 · 일간</b> 훈련 스케줄을 생성합니다. 관리자 계정에만 노출됩니다. 생성한
            스케줄은 <b className="text-blue-700">「회원에게 배정」</b>으로 선택한 회원에게 바로 배정할 수 있어요(프리셋은 이
            브라우저에만 저장).
          </p>
          <p
            data-testid="planner-basis"
            className="mt-2 inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-emerald-800"
          >
            📚 {getMessages('ko').planBasis.line}
          </p>
        </header>

        <PlanRequestsInbox onLoad={handleLoadPlanRequest} />

        {editing ? (
          <div
            data-testid="plan-edit-banner"
            role="region"
            aria-label="배정 플랜 수정 중"
            className="sticky top-14 z-20 rounded-2xl border-2 border-amber-300 bg-amber-50/95 p-3 shadow-[0_10px_24px_-16px_rgba(146,64,14,0.55)] backdrop-blur"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p data-testid="plan-edit-banner-title" className="text-[13.5px] leading-tight font-extrabold text-amber-900">
                  ✏️ {editing.memberName} 배정 플랜 수정 중
                </p>
                <p className="mt-0.5 break-keep text-[10.5px] leading-snug font-semibold text-amber-700">
                  아래 폼에서 설정을 바꾼 뒤 「수정 내용 저장」을 누르세요 · 완료 체크·공개 주차는 유지돼요
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="plan-edit-save"
                  disabled={editBusy}
                  onClick={() => void handleEditSave()}
                  className="h-9 rounded-lg bg-blue-600 px-3 text-[12px] font-extrabold text-white shadow-[0_8px_16px_-10px_rgba(37,99,235,0.9)] hover:bg-blue-700 disabled:opacity-50"
                >
                  {editBusy ? '저장 중…' : '수정 내용 저장'}
                </button>
                <button
                  type="button"
                  data-testid="plan-edit-cancel"
                  disabled={editBusy}
                  onClick={handleEditCancel}
                  className="h-9 rounded-lg border border-amber-300 bg-white px-3 text-[12px] font-bold text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                >
                  수정 취소
                </button>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5" data-testid="plan-edit-strength" role="group" aria-label="보강운동 포함 여부">
              <span className="text-[10.5px] font-extrabold text-amber-900">보강운동 포함</span>
              <button
                type="button"
                data-testid="plan-edit-strength-running"
                aria-pressed={!editing.includeStrength}
                disabled={editBusy}
                onClick={() => setEditing((cur) => (cur ? { ...cur, includeStrength: false } : cur))}
                className={
                  'rounded-full border px-2.5 py-1 text-[10.5px] font-bold transition disabled:opacity-50 ' +
                  (!editing.includeStrength
                    ? 'border-blue-500 bg-blue-600 text-white'
                    : 'border-amber-200 bg-white text-slate-600 hover:bg-amber-50')
                }
              >
                🏃 러닝만
              </button>
              <button
                type="button"
                data-testid="plan-edit-strength-included"
                aria-pressed={editing.includeStrength}
                disabled={editBusy}
                onClick={() => setEditing((cur) => (cur ? { ...cur, includeStrength: true } : cur))}
                className={
                  'rounded-full border px-2.5 py-1 text-[10.5px] font-bold transition disabled:opacity-50 ' +
                  (editing.includeStrength
                    ? 'border-blue-500 bg-blue-600 text-white'
                    : 'border-amber-200 bg-white text-slate-600 hover:bg-amber-50')
                }
              >
                🏋️ 러닝 + 근력·보강운동
              </button>
            </div>
            {editing.includeStrength ? (
              <label
                data-testid="plan-edit-elite-strength-mode"
                className="mt-2 flex cursor-pointer items-start gap-2 rounded-xl border border-amber-200 bg-white/80 px-2.5 py-1.5"
              >
                <input
                  type="checkbox"
                  data-testid="plan-edit-elite-strength-checkbox"
                  disabled={editBusy}
                  checked={draft.eliteStrengthMode === true}
                  onChange={(e) => patchDraft({ eliteStrengthMode: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
                />
                <span className="min-w-0 text-[10.5px] leading-snug font-bold break-keep text-amber-900">
                  ⚡ 엘리트 탄력·발목 강성 모드
                  <span className="block font-semibold text-amber-700">
                    주 2회 · 48시간 간격 — 등척성 카프 홀드 · 저접지 플라이오 · 전방 회복 드릴 (회원 화면 노출)
                  </span>
                </span>
              </label>
            ) : null}
            {editError ? (
              <p data-testid="plan-edit-error" role="alert" className="mt-1.5 rounded-lg bg-rose-50 px-2 py-1.5 text-[11px] font-bold text-rose-700">
                {editError}
              </p>
            ) : null}
          </div>
        ) : null}

        <AssignedPlansAdmin
          todayKst={todayKst}
          refreshKey={assignRefresh}
          editingPlanId={editing?.id ?? null}
          editLoadingId={editLoadingId}
          onEditPlan={(planId) => void handleEditPlan(planId)}
        />

        <Card className="scroll-mt-44 p-3 sm:p-4" dataTestId="planner-form-card">
          <PlannerForm
            draft={draft}
            onPatch={patchDraft}
            errors={errors}
            hasPlan={Boolean(plan)}
            onGenerate={generate}
            onReset={reset}
            presets={presetLoaded ? presets : []}
            presetName={presetName}
            onPresetName={setPresetName}
            onSavePreset={savePreset}
            onLoadPreset={loadPreset}
            onDeletePreset={deletePreset}
          />
        </Card>

        {plan ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2" data-testid="planner-toolbar">
              <h2 className="text-[15px] font-extrabold text-slate-900">
                {plan.input.athleteName ? `${plan.input.athleteName} · ` : ''}
                {plan.goal.label} {plan.goal.timeLabel} · {plan.weeksCount}주 스케줄
              </h2>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="assign-plan-button"
                  onClick={() => setAssignOpen(true)}
                  className="h-9 rounded-lg bg-blue-600 px-3 text-xs font-bold text-white shadow-[0_8px_18px_-10px_rgba(37,99,235,0.9)] hover:bg-blue-700"
                >
                  👥 회원에게 배정
                </button>
                <button
                  type="button"
                  data-testid="download-xlsx"
                  onClick={handleDownloadXlsx}
                  disabled={xlsxBusy}
                  className="h-9 rounded-lg bg-sky-600 px-3 text-xs font-bold text-white shadow-sm hover:bg-sky-700 disabled:opacity-60"
                >
                  {xlsxBusy ? '엑셀 생성 중…' : '엑셀(.xlsx) 다운로드'}
                </button>
                <button
                  type="button"
                  data-testid="copy-week"
                  onClick={() => handleCopy(buildWeekCopyText(plan, weekIndex), `week-${weekIndex}`)}
                  className="h-9 rounded-lg border border-sky-300 bg-white px-3 text-xs font-bold text-sky-700 hover:bg-sky-50"
                >
                  {copiedKey === `week-${weekIndex}` ? '복사됨 ✓' : weekToolbarLabel}
                </button>
                <button
                  type="button"
                  data-testid="download-csv"
                  onClick={handleDownloadCsv}
                  title="텍스트만 담긴 간단한 CSV 파일"
                  className="h-8 rounded-lg px-2 text-[11px] font-semibold text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-sky-700"
                >
                  CSV(간단)
                </button>
                <button
                  type="button"
                  data-testid="print-pdf"
                  onClick={handlePrint}
                  className="h-9 rounded-lg border border-sky-300 bg-white px-3 text-xs font-bold text-sky-700 hover:bg-sky-50"
                >
                  인쇄 · PDF 저장
                </button>
              </div>
            </div>
            {xlsxError ? (
              <p className="text-[11px] font-semibold text-rose-600" data-testid="xlsx-error">
                {xlsxError}
              </p>
            ) : null}
            {copiedKey === 'fail' ? (
              <p className="text-[11px] font-semibold text-rose-600">클립보드 복사가 차단되었습니다. 화면의 텍스트를 길게 눌러 복사해 주세요.</p>
            ) : null}

            <PlannerOverview plan={plan} showEliteNutrition showEliteStrength />

            <Card className="p-3 sm:p-4">
              <PlannerSchedule
                plan={plan}
                view={view}
                onView={setView}
                weekIndex={Math.min(weekIndex, plan.weeksCount)}
                onWeekIndex={setWeekIndex}
                onCopyMonth={(mi) => handleCopy(buildMonthCopyText(plan, mi), `month-${mi}`)}
                copiedKey={copiedKey}
              />
            </Card>
          </>
        ) : (
          <Card className="p-4" dataTestId="planner-empty">
            <h2 className="text-[14px] font-extrabold text-slate-900">사용 순서</h2>
            <ol className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-slate-600">
              <li>1. 목표 종목·달성 기록과 원하는 기간(6~1개월)을 고릅니다.</li>
              <li>2. 키·체중·성별·근력/근육 상태를 입력하면 추천 감량폭과 주의 배너를 계산합니다.</li>
              <li>3. 현재 기록을 넣으면 트레이닝 랩 지수(VDOT®) 갭에 맞춰 초기 페이스를 보수적으로 잡아 단계별로 끌어올립니다.</li>
              <li>4. 생성 후 월간 요약 → 주간 플랜 → 일간 상세로 확인하고, 엑셀(.xlsx) · 주간 카톡 복사 · 인쇄(PDF)로 회원에게 전달합니다.</li>
            </ol>
            <p className="mt-3 rounded-xl bg-sky-50 px-3 py-2 text-[11.5px] leading-relaxed text-slate-600">
              예시: 풀 마라톤 Sub 3:30 · 6개월 · 남 · 175cm · 80kg · 근력 중 · 현재 하프 1:45 → 권장 감량과 함께 주당 거리·체중
              마일스톤·포인트 훈련이 자동 배치됩니다.
            </p>
          </Card>
        )}
      </div>

      {plan ? <PlannerPrintBlock plan={plan} /> : null}

      {plan && assignOpen ? (
        <PlannerAssignModal
          open
          plan={plan}
          onClose={() => setAssignOpen(false)}
          onAssigned={({ createdCount, replacedCount, deliveryMode, includeStrength, eliteStrengthMode }) => {
            setAssignOpen(false)
            setEditing(null)
            setEditError(null)
            setAssignRefresh((n) => n + 1)
            const base =
              replacedCount > 0
                ? `✅ ${createdCount}명에게 배정 완료 · 기존 활성 플랜 ${replacedCount}건 업데이트(교체)`
                : `✅ ${createdCount}명에게 배정 완료`
            const strengthLabel = includeStrength ? '러닝+보강운동 포함' : '러닝만'
            const eliteLabel = includeStrength && eliteStrengthMode ? ' · ⚡ 발목 강성 모드' : ''
            const msg = `${base} · ${strengthLabel}${eliteLabel}${deliveryMode === 'weekly' ? ' · 1주차부터 공개' : ' · 전체 주차 공개'}`
            setAssignToast(msg)
            window.setTimeout(() => {
              setAssignToast((cur) => (cur === msg ? null : cur))
            }, 4500)
          }}
        />
      ) : null}

      {assignToast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[160] flex justify-center px-4">
          <span
            role="status"
            data-testid="assign-toast"
            className="rounded-full bg-slate-900 px-4 py-2.5 text-[12.5px] font-bold text-white shadow-xl"
          >
            {assignToast}
          </span>
        </div>
      ) : null}

      {editToast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[165] flex justify-center px-4">
          <span
            role="status"
            data-testid="plan-edit-toast"
            className="rounded-full bg-slate-900 px-4 py-2.5 text-[12.5px] font-bold text-white shadow-xl"
          >
            {editToast}
          </span>
        </div>
      ) : null}

      {planToast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[160] flex justify-center px-4">
          <span
            role="status"
            data-testid="planner-request-toast"
            className="max-w-full rounded-2xl bg-slate-900 px-4 py-2.5 text-center text-[12.5px] font-bold text-white shadow-xl"
          >
            {planToast}
          </span>
        </div>
      ) : null}
    </div>
  )
}
