"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import type { AdminWeeklyReviewPayload } from "@/lib/assigned-training-plans-server";
import { formatMessage, type Messages } from "@/lib/i18n/messages";
import {
  ADJUSTMENT_PRESETS,
  buildAdjustedDays,
  formatCompletionLine,
  formatGarminSummary,
  type AdjustmentKind,
  type MemberCondition,
  type RecommendedAdjustmentKind,
} from "@/lib/training-planner-adaptive";
import {
  DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS,
  STRENGTH_CATEGORIES,
  defaultStrengthPlanForDay,
  makeDefaultItem,
  normalizeStrengthPlan,
  phaseGroupForPhase,
  searchStrengthExercises,
  type PlannedStrengthItem,
  type StrengthCategory,
} from "@/lib/training-strength-library";
import type { PlannerDay } from "@/lib/training-planner";
import { REDS_SIGNAL_DEFS, countRedsSignals } from "@/lib/elite-reds-brake";

type EditableDay = PlannerDay & { strength_plan?: PlannedStrengthItem[] | null };

const WEEKDAYS_KO = ["월", "화", "수", "목", "금", "토", "일"];
const WEEKDAYS_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const CONDITION_STYLES: Record<MemberCondition, string> = {
  good: "border-emerald-200 bg-emerald-50 text-emerald-700",
  normal: "border-sky-200 bg-sky-50 text-sky-700",
  tired: "border-amber-200 bg-amber-50 text-amber-800",
  pain: "border-rose-200 bg-rose-50 text-rose-700",
};

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function formatShortDate(dateKey: string): string {
  const [, m, d] = String(dateKey).slice(0, 10).split("-");
  return `${Number(m)}/${Number(d)}`;
}

function formatIsoKst(iso: string | null, locale = "ko"): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

/** 영문 가민 실적 한 줄 — KO 는 기존 formatGarminSummary 를 그대로 쓴다 */
function localizedGarminLine(
  summary: AdminWeeklyReviewPayload["garmin"] | null | undefined,
  t: Messages["weeklyReview"],
  locale: string,
): string | null {
  if (locale !== "en") return formatGarminSummary(summary);
  if (!summary || summary.status !== "ok" || summary.runCount <= 0) return null;
  const parts = [formatMessage(t.garminRuns, { n: summary.runCount }), `${round1(summary.totalKm)}km`];
  if (summary.avgPaceLabel) parts.push(formatMessage(t.garminAvgPace, { pace: summary.avgPaceLabel }));
  if (summary.avgHr) parts.push(formatMessage(t.garminAvgHr, { hr: summary.avgHr }));
  return parts.join(" · ");
}

/**
 * 관리자 /pace/planner — 「주간 피드백 · 다음 주 발행」 모달
 *  1) 이번 주 완료율 · 회원 컨디션/메모 · 가민 실적(없으면 정직하게 미표시)
 *  2) 자동 조정 이유 배너 + 4개 원클릭 프리셋(유지 · -15% · 회복 -25% · +5%)
 *  3) 다음 주 7일 편집(제목/거리/페이스/메모) + 날짜별 근력·보강 루틴
 *     (라이브러리 28종에서 카테고리·검색으로 추가, 세트/횟수/휴식/팁 수정, 순서 변경, 삭제, 직접 새 운동 추가)
 *  4) 코치 한 줄 메모 + 「N주차 공개하기」 CTA
 */
export function WeeklyReviewModal({
  planId,
  initialWeek,
  onClose,
  onPublished,
}: {
  planId: string;
  initialWeek?: number | null;
  onClose: () => void;
  onPublished: (message: string) => void;
}) {
  const { m, locale } = useI18n();
  const t = m.weeklyReview;
  const [data, setData] = useState<AdminWeeklyReviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [weekOverride, setWeekOverride] = useState<number | null>(initialWeek ?? null);

  const [days, setDays] = useState<EditableDay[]>([]);
  const [kind, setKind] = useState<AdjustmentKind>("keep");
  const [coachNote, setCoachNote] = useState("");
  const [expandedDay, setExpandedDay] = useState<string | null>(null);

  const [pickerDate, setPickerDate] = useState<string | null>(null);
  // 보강운동 공개/비공개 목록 — 기본 추천 기본값에는 비공개 종목을 빼고(저장값 우선), 관리자 피커는 100종 전부 보여 준다
  const [hiddenIds, setHiddenIds] = useState<string[]>([...DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS]);
  const [pickerCategory, setPickerCategory] = useState<StrengthCategory | "all">("all");
  const [pickerQuery, setPickerQuery] = useState("");
  const [customDate, setCustomDate] = useState<string | null>(null);
  const [customForm, setCustomForm] = useState({
    name: "",
    category: "lower" as StrengthCategory,
    bodyPart: "",
    sets: "2",
    reps: "10회",
    restSec: "45",
    tip: "",
  });

  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [modeBusy, setModeBusy] = useState(false);

  const load = useCallback(async (week: number | null) => {
    setLoading(true);
    setLoadError(null);
    try {
      const qs = new URLSearchParams({ planId });
      if (week != null) qs.set("week", String(week));
      // 저장된 비공개 목록(crew_site_settings · 없으면 기본 15종) — 기본 추천 루틴에서 비공개 종목을 뺸다
      let effectiveHidden: string[] = [...DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS];
      try {
        const visRes = await fetch("/api/strength/visibility", { cache: "no-store" });
        if (visRes.ok) {
          const vis = (await visRes.json().catch(() => null)) as { hiddenIds?: unknown } | null;
          if (vis && Array.isArray(vis.hiddenIds)) effectiveHidden = vis.hiddenIds.filter((v): v is string => typeof v === "string");
        }
      } catch {
        // 목록을 못 읽으면 기본 15종 숨김으로 진행
      }
      setHiddenIds(effectiveHidden);
      const res = await fetch(`/api/admin/training-plans/weekly?${qs.toString()}`, { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; data?: AdminWeeklyReviewPayload };
      if (!res.ok || json.ok !== true || !json.data) throw new Error(json.error || t.loadError);
      const payload = json.data;
      setData(payload);
      if (payload.nextWeek) {
        const baseDays: PlannerDay[] = payload.nextWeek.existingAdjustedDays ?? payload.recommendation?.draftDays ?? payload.nextWeek.originalDays;
        const existingPlanByDate = new Map<string, PlannedStrengthItem[]>();
        for (const d of payload.nextWeek.existingAdjustedDays ?? []) {
          const extra = d as PlannerDay & { strength_plan?: unknown };
          const norm = normalizeStrengthPlan(extra.strength_plan);
          if (norm !== null) existingPlanByDate.set(String(d.date).slice(0, 10), norm);
        }
        const merged: EditableDay[] = baseDays.map((d) => {
          const dateKey = String(d.date).slice(0, 10);
          const extra = d as PlannerDay & { strength_plan?: unknown };
          const fromDay = normalizeStrengthPlan(extra.strength_plan);
          const plan = fromDay !== null ? fromDay : existingPlanByDate.get(dateKey) ?? defaultStrengthPlanForDay({ phase: payload.nextWeek!.phase, index: payload.nextWeek!.weekNumber }, d, effectiveHidden);
          return { ...d, strength_plan: plan };
        });
        setDays(merged);
        setKind(payload.nextWeek.adjustmentKind);
        setCoachNote(payload.nextWeek.coachNote ?? "");
        setExpandedDay(null);
        setPickerDate(null);
        setCustomDate(null);
      } else {
        setDays([]);
        setKind("keep");
        setCoachNote("");
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t.loadError);
    } finally {
      setLoading(false);
    }
  }, [planId, t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(weekOverride);
  }, [load, weekOverride]);

  // ESC 닫기 + 배경 스크롤 잠금
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [busy, onClose]);

  const nextWeek = data?.nextWeek ?? null;
  const phaseGroup = nextWeek ? phaseGroupForPhase(nextWeek.phase) : "base";
  const pickedPreset: RecommendedAdjustmentKind | null =
    kind === "keep" || kind === "reduce_15" || kind === "reduce_25_recovery" || kind === "boost_5" ? kind : null;

  const pickerResults = useMemo(
    // 관리자 편집 피커 — 100종 전부(비공개 종목 포함) 보여 준다
    () => searchStrengthExercises(pickerQuery, pickerCategory, []),
    [pickerQuery, pickerCategory],
  );

  const originalDays = nextWeek?.originalDays ?? [];
  const originalTotal = nextWeek?.totalKm ?? 0;
  const draftTotal = round1(days.reduce((sum, d) => sum + (Number.isFinite(Number(d.distanceKm)) ? Number(d.distanceKm) : 0), 0));
  const volumeDiff = originalTotal > 0 ? Math.round(((draftTotal - originalTotal) / originalTotal) * 100) : 0;

  const garminLine = data ? localizedGarminLine(data.garmin, t, locale) : null;

  function applyPreset(next: RecommendedAdjustmentKind) {
    if (!nextWeek || !data) return;
    if (next === "boost_5" && nextWeek.isTaper) return;
    const currentStrength = new Map<string, PlannedStrengthItem[] | null>();
    for (const d of days) currentStrength.set(String(d.date).slice(0, 10), d.strength_plan ?? null);
    const base = buildAdjustedDays(originalDays, next, { isTaper: nextWeek.isTaper });
    const merged: EditableDay[] = base.map((d) => {
      const dateKey = String(d.date).slice(0, 10);
      const keep = currentStrength.get(dateKey);
      const plan =
        keep !== undefined && keep !== null
          ? keep
          : defaultStrengthPlanForDay({ phase: nextWeek.phase, index: nextWeek.weekNumber }, d, hiddenIds);
      return { ...d, strength_plan: plan };
    });
    setDays(merged);
    setKind(next);
    setSubmitError(null);
  }

  function patchDay(dateKey: string, patch: Partial<EditableDay>, markCustom = true) {
    setDays((prev) => prev.map((d) => (String(d.date).slice(0, 10) === dateKey ? { ...d, ...patch } : d)));
    if (markCustom && kind !== "custom") setKind("custom");
  }

  function patchStrength(dateKey: string, updater: (items: PlannedStrengthItem[]) => PlannedStrengthItem[]) {
    setDays((prev) =>
      prev.map((d) => {
        const key = String(d.date).slice(0, 10);
        if (key !== dateKey) return d;
        const items = Array.isArray(d.strength_plan) ? d.strength_plan : [];
        return { ...d, strength_plan: updater(items) };
      }),
    );
    if (kind !== "custom") setKind("custom");
  }

  function addFromLibrary(dateKey: string, exerciseId: string) {
    const item = makeDefaultItem(exerciseId, phaseGroup);
    if (!item) return;
    patchStrength(dateKey, (items) => [...items, item]);
  }

  function addCustomExercise(dateKey: string) {
    const name = customForm.name.trim();
    if (!name) {
      setSubmitError(t.errorCustomName);
      return;
    }
    const sets = Math.min(10, Math.max(1, Number(customForm.sets) || 2));
    const restSec = Math.min(300, Math.max(0, Number(customForm.restSec) || 45));
    const reps = customForm.reps.trim() || "10회";
    const bodyPart = customForm.bodyPart.trim() || t.strengthCategory[customForm.category];
    const item: PlannedStrengthItem = {
      exerciseId: null,
      name: name.slice(0, 80),
      category: customForm.category,
      bodyPart: bodyPart.slice(0, 60),
      targetMuscleLabel: bodyPart.slice(0, 60),
      sets,
      reps: reps.slice(0, 40),
      restSec,
      tip: customForm.tip.trim() ? customForm.tip.trim().slice(0, 200) : null,
    };
    patchStrength(dateKey, (items) => [...items, item]);
    setCustomForm({ name: "", category: "lower", bodyPart: "", sets: "2", reps: "10회", restSec: "45", tip: "" });
    setCustomDate(null);
    setSubmitError(null);
  }

  async function toggleDeliveryMode() {
    if (!data || modeBusy || busy) return;
    const nextMode = data.plan.deliveryMode === "weekly" ? "full" : "weekly";
    setModeBusy(true);
    setSubmitError(null);
    try {
      const res = await fetch("/api/admin/training-plans/weekly", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, deliveryMode: nextMode }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || json.ok !== true) throw new Error(json.error || t.errorMode);
      await load(weekOverride);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : t.errorMode);
    } finally {
      setModeBusy(false);
    }
  }

  async function publish() {
    if (!nextWeek || busy) return;
    if (kind === "boost_5" && nextWeek.isTaper) {
      setSubmitError(t.errorTaperBoost);
      return;
    }
    setBusy(true);
    setSubmitError(null);
    try {
      const res = await fetch("/api/admin/training-plans/weekly", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId,
          weekNumber: nextWeek.weekNumber,
          adjustmentKind: kind,
          adjustedDays: days,
          coachNote,
          deliveryMode: data?.plan.deliveryMode === "full" ? "full" : "weekly",
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; releasedUntilWeek?: number };
      if (!res.ok || json.ok !== true) throw new Error(json.error || t.errorPublish);
      onPublished(formatMessage(t.publishedToast, { week: nextWeek.weekNumber, released: json.releasedUntilWeek ?? nextWeek.weekNumber }));
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : t.errorPublish);
    } finally {
      setBusy(false);
    }
  }

  const condition = (data?.feedback.condition ?? null) as MemberCondition | null;

  return (
    <div
      data-testid="weekly-modal-overlay"
      className="fixed inset-0 z-[170] flex items-end justify-center bg-slate-900/45 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t.title}
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        data-testid="weekly-modal"
        className="flex max-h-[92svh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="border-b border-sky-100 bg-gradient-to-r from-sky-50 to-white px-4 py-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[16px] font-extrabold text-slate-900">{t.title}</h2>
              {data ? (
                <p className="mt-0.5 text-[11.5px] leading-snug font-semibold text-slate-500">
                  <span className="text-slate-800">{data.plan.memberName}</span> · {data.plan.title}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              data-testid="weekly-modal-close"
              aria-label={t.closeAria}
              disabled={busy}
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-[14px] font-bold text-slate-500 hover:bg-slate-50 disabled:opacity-50"
            >
              ✕
            </button>
          </div>
          {data ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span
                data-testid="weekly-release-badge"
                className="rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] leading-none font-extrabold text-blue-700"
              >
                {data.plan.deliveryMode === "weekly"
                  ? formatMessage(t.releaseWeekly, { released: data.plan.releasedUntilWeek, total: data.plan.totalWeeks })
                  : formatMessage(t.releaseFull, { total: data.plan.totalWeeks })}
              </span>
              <span className="rounded-full border border-sky-200 bg-white px-2 py-0.5 text-[10.5px] leading-none font-bold text-sky-700">
                {formatMessage(t.reviewMeta, { week: data.reviewWeek.weekNumber, phase: data.reviewWeek.phaseName })}
              </span>
              <select
                data-testid="weekly-week-select"
                aria-label={t.weekSelectAria}
                value={data.reviewWeek.weekNumber}
                onChange={(e) => setWeekOverride(Number(e.target.value))}
                className="ml-auto h-7 rounded-lg border border-sky-200 bg-white px-1.5 text-[11px] font-bold text-slate-700"
              >
                {data.weeks.map((w) => (
                  <option key={w.index} value={w.index}>
                    {formatMessage(t.weekOption, { index: w.index, start: formatShortDate(w.startDate), end: formatShortDate(w.endDate) })}
                    {w.isReleased ? "" : t.unreleased}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5" data-testid="weekly-modal-body">
          {loading ? (
            <p className="py-10 text-center text-[12.5px] font-semibold text-slate-400">{t.loading}</p>
          ) : loadError || !data ? (
            <p data-testid="weekly-load-error" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[12px] font-semibold text-rose-700">
              {loadError || t.loadError}
            </p>
          ) : (
            <div className="space-y-3.5">
              {/* 1) 이번 주 요약 */}
              <section className="rounded-2xl border border-sky-100 bg-sky-50/40 p-3" data-testid="weekly-summary">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {/* 완료율 */}
                  <div className="rounded-xl border border-sky-100 bg-white p-2.5">
                    <p className="text-[10.5px] font-extrabold text-sky-700">{t.completionTitle}</p>
                    <div className="mt-1 flex items-end gap-2">
                      <span data-testid="weekly-completion-percent" className="text-[24px] leading-none font-extrabold text-slate-900 tabular-nums">
                        {data.completion.percent}%
                      </span>
                      <span className="pb-0.5 text-[11px] font-bold text-slate-500">
                        {locale === "en"
                          ? formatMessage(t.completionLine, { done: data.completion.completedCount, total: data.completion.scheduledCount, percent: data.completion.percent })
                          : formatCompletionLine(data.completion)}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sky-100">
                      <div className="h-full rounded-full bg-blue-500" style={{ width: `${data.completion.percent}%` }} />
                    </div>
                    {data.reviewWeek.isAdjusted ? (
                      <p className="mt-1 text-[10px] font-semibold text-slate-400">{t.adjustedNote}</p>
                    ) : null}
                  </div>

                  {/* 회원 컨디션 */}
                  <div className="rounded-xl border border-sky-100 bg-white p-2.5" data-testid="weekly-feedback">
                    <p className="text-[10.5px] font-extrabold text-sky-700">{t.condTitle}</p>
                    {condition ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] leading-none font-extrabold ${CONDITION_STYLES[condition]}`}>
                          {m.myPlan.condLabels[condition]}
                        </span>
                        {data.feedback.submittedAt ? (
                          <span className="text-[10px] font-semibold text-slate-400">
                            {formatMessage(t.submittedAt, { at: formatIsoKst(data.feedback.submittedAt, locale) ?? "" })}
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <p className="mt-1.5 text-[11.5px] font-semibold text-slate-400">{t.noFeedback}</p>
                    )}
                    {data.feedback.memo ? (
                      <p className="mt-1.5 rounded-lg bg-slate-50 px-2 py-1.5 text-[11.5px] leading-relaxed text-slate-700">
                        “{data.feedback.memo}”
                      </p>
                    ) : null}
                    {/* 엘리트 코칭 엔진 3단계 — 이 주차에 회원이 체크한 RED-S 신호 4종 */}
                    {data.feedback.signals && countRedsSignals(data.feedback.signals) > 0 ? (
                      <p
                        data-testid="weekly-feedback-signals"
                        className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] leading-snug font-bold break-keep text-amber-900"
                      >
                        {formatMessage(t.redsSignals, {
                          n: countRedsSignals(data.feedback.signals),
                          labels: REDS_SIGNAL_DEFS.filter((d) => data.feedback.signals?.[d.key])
                            .map((d) => (locale === "en" ? d.adminLabelEn : d.adminLabel))
                            .join(" · "),
                        })}
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* 가민 실적 — 미연동·0건이면 정직하게 미표시 안내 */}
                <div className="mt-2 rounded-xl border border-sky-100 bg-white px-2.5 py-2" data-testid="weekly-garmin">
                  <p className="text-[10.5px] font-extrabold text-sky-700">{t.garminTitle}</p>
                  {garminLine ? (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-slate-700 tabular-nums">
                      <span data-testid="weekly-garmin-line" className="rounded-lg bg-sky-50 px-2 py-1 text-sky-800">
                        🏃 {garminLine}
                      </span>
                      <span className="text-[10px] font-semibold text-slate-400">
                        ({data.reviewWeek.startDate} ~ {data.reviewWeek.endDate})
                      </span>
                    </div>
                  ) : data.garmin.status === "no_runs" ? (
                    <p data-testid="weekly-garmin-empty" className="mt-1 text-[11.5px] font-semibold text-slate-400">
                      {t.garminNoRuns}
                    </p>
                  ) : (
                    <p data-testid="weekly-garmin-empty" className="mt-1 text-[11.5px] font-semibold text-slate-400">
                      {t.garminNotLinked}
                    </p>
                  )}
                </div>
              </section>

              {!nextWeek || !data.recommendation ? (
                <p className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-4 text-center text-[12px] font-bold text-slate-500" data-testid="weekly-last-week">
                  {t.lastWeek}
                </p>
              ) : (
                <>
                  {/* 2) 자동 조정 추천 + 프리셋 */}
                  <section className="rounded-2xl border border-blue-100 bg-blue-50/40 p-3" data-testid="weekly-recommendation">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] leading-none font-extrabold text-white">
                        {t.autoRecommend}
                      </span>
                      <span className="text-[12.5px] font-extrabold text-slate-900">
                        {data.recommendation.recommendedLabel}
                      </span>
                      <span className="rounded-full border border-blue-200 bg-white px-2 py-0.5 text-[10.5px] leading-none font-bold text-blue-700 tabular-nums">
                        {formatMessage(t.nextDraftKm, { from: originalTotal, to: data.recommendation.draftTotalKm })}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed font-semibold text-slate-600">
                      {data.recommendation.reason}
                    </p>

                    <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {ADJUSTMENT_PRESETS.map((preset) => {
                        const isBoostBlocked = preset === "boost_5" && nextWeek.isTaper;
                        const active = pickedPreset === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            data-testid={`weekly-preset-${preset}`}
                            aria-pressed={active}
                            disabled={isBoostBlocked}
                            title={isBoostBlocked ? t.taperBoostBlockedTitle : t.adjustDescs[preset]}
                            onClick={() => applyPreset(preset)}
                            className={
                              "rounded-xl border px-2.5 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-40 " +
                              (active
                                ? "border-blue-500 bg-white ring-2 ring-blue-300"
                                : "border-sky-200 bg-white/80 hover:bg-white")
                            }
                          >
                            <span className="block text-[12px] font-extrabold text-slate-900">
                              {t.adjustLabels[preset]}
                            </span>
                            <span className="mt-0.5 block text-[9.5px] leading-snug font-semibold text-slate-500">
                              {isBoostBlocked ? t.taperBoostBlocked : t.adjustDescs[preset]}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {kind === "custom" ? (
                      <p className="mt-1.5 text-[10.5px] font-bold text-amber-700">{t.customNotice}</p>
                    ) : null}
                  </section>

                  {/* 3) 다음 주 7일 편집 카드 */}
                  <section data-testid="weekly-days">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <h3 className="text-[13px] font-extrabold text-slate-900">
                        {formatMessage(t.daysHeading, { week: nextWeek.weekNumber, phase: t.strengthPhase[phaseGroup], start: nextWeek.startDate, end: nextWeek.endDate })}
                      </h3>
                      <span className="text-[10.5px] font-bold text-slate-500 tabular-nums">
                        {formatMessage(t.volumeSummary, { from: originalTotal, to: draftTotal, sign: volumeDiff >= 0 ? "+" : "", diff: volumeDiff })}
                      </span>
                    </div>
                    {nextWeek.isTaper ? (
                      <p className="mt-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-800">
                        {t.taperNote}
                      </p>
                    ) : null}

                    <ul className="mt-2 space-y-2">
                      {days.map((day, idx) => {
                        const dateKey = String(day.date).slice(0, 10);
                        const open = expandedDay === dateKey;
                        const items = Array.isArray(day.strength_plan) ? day.strength_plan : [];
                        const weekday = (locale === "en" ? WEEKDAYS_EN : WEEKDAYS_KO)[idx] ?? day.weekday;
                        return (
                          <li
                            key={dateKey}
                            data-testid={`weekly-day-card-${dateKey}`}
                            className="rounded-2xl border border-sky-100 bg-white p-2.5"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-lg bg-blue-600 px-2 py-0.5 text-[10.5px] leading-none font-extrabold text-white">
                                {weekday} {formatShortDate(dateKey)}
                              </span>
                              <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] leading-none font-bold text-sky-700">
                                {day.kindLabel}
                              </span>
                              <label className="ml-auto flex items-center gap-1 text-[11px] font-bold text-slate-600">
                                {t.distance}
                                <input
                                  type="number"
                                  data-testid={`weekly-day-distance-${dateKey}`}
                                  step={0.5}
                                  min={0}
                                  value={day.distanceKm}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    patchDay(dateKey, { distanceKm: Number.isFinite(v) ? round1(v) : 0 });
                                  }}
                                  className="h-8 w-16 rounded-lg border border-sky-200 px-1.5 text-right text-[12px] font-extrabold tabular-nums text-slate-800 outline-none focus:border-sky-400"
                                />
                                km
                              </label>
                            </div>

                            <input
                              type="text"
                              data-testid={`weekly-day-title-${dateKey}`}
                              aria-label={formatMessage(t.dayTitleAria, { date: dateKey })}
                              value={day.title}
                              maxLength={120}
                              onChange={(e) => patchDay(dateKey, { title: e.target.value })}
                              className="mt-1.5 h-9 w-full rounded-xl border border-sky-100 bg-sky-50/40 px-2.5 text-[12px] font-bold text-slate-800 outline-none focus:border-sky-400 focus:bg-white"
                            />

                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                data-testid={`weekly-day-more-${dateKey}`}
                                aria-expanded={open}
                                onClick={() => setExpandedDay(open ? null : dateKey)}
                                className="h-8 rounded-lg border border-sky-200 bg-white px-2.5 text-[11px] font-bold text-sky-700 hover:bg-sky-50"
                              >
                                {open ? t.collapse : t.expandDetails}
                              </button>
                              <button
                                type="button"
                                data-testid={`strength-add-btn-${dateKey}`}
                                onClick={() => {
                                  setExpandedDay(dateKey);
                                  setCustomDate(null);
                                  setPickerDate(pickerDate === dateKey ? null : dateKey);
                                  setPickerQuery("");
                                  setPickerCategory("all");
                                }}
                                className="h-8 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-[11px] font-extrabold text-blue-700 hover:bg-blue-100"
                              >
                                {t.addExercise}
                              </button>
                              <button
                                type="button"
                                data-testid={`strength-custom-btn-${dateKey}`}
                                onClick={() => {
                                  setExpandedDay(dateKey);
                                  setPickerDate(null);
                                  setCustomDate(customDate === dateKey ? null : dateKey);
                                }}
                                className="h-8 rounded-lg border border-sky-200 bg-white px-2.5 text-[11px] font-bold text-slate-600 hover:bg-sky-50"
                              >
                                {t.customExerciseBtn}
                              </button>
                              <span className="ml-auto text-[10.5px] font-bold text-slate-500" data-testid={`strength-count-${dateKey}`}>
                                {formatMessage(t.strengthCount, { n: items.length })}
                              </span>
                            </div>

                            {open ? (
                              <div className="mt-2 space-y-2">
                                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                  <label className="block text-[10.5px] font-bold text-slate-500">
                                    {t.pace}
                                    <input
                                      type="text"
                                      data-testid={`weekly-day-pace-${dateKey}`}
                                      value={day.paceText ?? ""}
                                      placeholder={t.pacePh}
                                      onChange={(e) => patchDay(dateKey, { paceText: e.target.value || null })}
                                      className="mt-0.5 h-8 w-full rounded-lg border border-sky-200 px-2 text-[11.5px] font-semibold text-slate-800 outline-none focus:border-sky-400"
                                    />
                                  </label>
                                  <label className="block text-[10.5px] font-bold text-slate-500">
                                    {t.note}
                                    <input
                                      type="text"
                                      data-testid={`weekly-day-note-${dateKey}`}
                                      value={day.note ?? ""}
                                      placeholder={t.notePh}
                                      onChange={(e) => patchDay(dateKey, { note: e.target.value || null })}
                                      className="mt-0.5 h-8 w-full rounded-lg border border-sky-200 px-2 text-[11.5px] font-semibold text-slate-800 outline-none focus:border-sky-400"
                                    />
                                  </label>
                                </div>

                                {/* 근력·보강 목록 */}
                                <div className="rounded-xl border border-sky-100 bg-sky-50/40 p-2" data-testid={`strength-list-${dateKey}`}>
                                  <p className="text-[10.5px] font-extrabold text-sky-700">
                                    {formatMessage(t.strengthAssigned, { phase: t.strengthPhase[phaseGroup] })}
                                  </p>
                                  {items.length === 0 ? (
                                    <p className="mt-1.5 text-[11px] font-semibold text-slate-400" data-testid={`strength-empty-${dateKey}`}>
                                      {t.strengthEmpty}
                                    </p>
                                  ) : (
                                    <ul className="mt-1.5 space-y-1.5">
                                      {items.map((item, i) => (
                                        <li key={`${dateKey}-${item.exerciseId ?? item.name}-${i}`} className="rounded-lg border border-sky-100 bg-white p-2">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-[11.5px] font-extrabold text-slate-900">
                                              {item.name}
                                            </span>
                                            <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[9.5px] leading-none font-bold text-sky-700">
                                              {t.strengthCategory[item.category] ?? t.categoryOther}
                                            </span>
                                            {item.exerciseId ? null : (
                                              <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9.5px] leading-none font-bold text-amber-700">
                                                {t.customAdded}
                                              </span>
                                            )}
                                            <div className="ml-auto flex items-center gap-1">
                                              <button
                                                type="button"
                                                aria-label={t.moveUp}
                                                disabled={i === 0}
                                                onClick={() =>
                                                  patchStrength(dateKey, (list) => {
                                                    if (i <= 0) return list;
                                                    const next = [...list];
                                                    [next[i - 1], next[i]] = [next[i], next[i - 1]];
                                                    return next;
                                                  })
                                                }
                                                className="h-7 w-7 rounded-lg border border-sky-200 bg-white text-[11px] font-bold text-slate-600 disabled:opacity-30"
                                              >
                                                ↑
                                              </button>
                                              <button
                                                type="button"
                                                aria-label={t.moveDown}
                                                disabled={i === items.length - 1}
                                                onClick={() =>
                                                  patchStrength(dateKey, (list) => {
                                                    if (i >= list.length - 1) return list;
                                                    const next = [...list];
                                                    [next[i + 1], next[i]] = [next[i], next[i + 1]];
                                                    return next;
                                                  })
                                                }
                                                className="h-7 w-7 rounded-lg border border-sky-200 bg-white text-[11px] font-bold text-slate-600 disabled:opacity-30"
                                              >
                                                ↓
                                              </button>
                                              <button
                                                type="button"
                                                aria-label={t.remove}
                                                data-testid={`strength-remove-${dateKey}-${i}`}
                                                onClick={() => patchStrength(dateKey, (list) => list.filter((_, j) => j !== i))}
                                                className="h-7 rounded-lg border border-rose-200 bg-white px-1.5 text-[10.5px] font-bold text-rose-600 hover:bg-rose-50"
                                              >
                                                ✕
                                              </button>
                                            </div>
                                          </div>
                                          <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                                            <label className="text-[9.5px] font-bold text-slate-500">
                                              {t.sets}
                                              <input
                                                type="number"
                                                min={1}
                                                max={10}
                                                value={item.sets}
                                                onChange={(e) => {
                                                  const v = Math.min(10, Math.max(1, Math.round(Number(e.target.value) || 1)));
                                                  patchStrength(dateKey, (list) => list.map((it, j) => (j === i ? { ...it, sets: v } : it)));
                                                }}
                                                className="mt-0.5 h-8 w-full rounded-lg border border-sky-200 px-1.5 text-center text-[11.5px] font-bold tabular-nums text-slate-800"
                                              />
                                            </label>
                                            <label className="text-[9.5px] font-bold text-slate-500">
                                              {t.repsTime}
                                              <input
                                                type="text"
                                                value={item.reps}
                                                maxLength={40}
                                                onChange={(e) =>
                                                  patchStrength(dateKey, (list) => list.map((it, j) => (j === i ? { ...it, reps: e.target.value } : it)))
                                                }
                                                className="mt-0.5 h-8 w-full rounded-lg border border-sky-200 px-1.5 text-center text-[11.5px] font-bold text-slate-800"
                                              />
                                            </label>
                                            <label className="text-[9.5px] font-bold text-slate-500">
                                              {t.restSec}
                                              <input
                                                type="number"
                                                min={0}
                                                max={300}
                                                step={5}
                                                value={item.restSec}
                                                onChange={(e) => {
                                                  const v = Math.min(300, Math.max(0, Math.round(Number(e.target.value) || 0)));
                                                  patchStrength(dateKey, (list) => list.map((it, j) => (j === i ? { ...it, restSec: v } : it)));
                                                }}
                                                className="mt-0.5 h-8 w-full rounded-lg border border-sky-200 px-1.5 text-center text-[11.5px] font-bold tabular-nums text-slate-800"
                                              />
                                            </label>
                                          </div>
                                          <label className="mt-1.5 block text-[9.5px] font-bold text-slate-500">
                                            {t.tipLabel}
                                            <input
                                              type="text"
                                              value={item.tip ?? ""}
                                              maxLength={200}
                                              placeholder={t.tipPh}
                                              onChange={(e) =>
                                                patchStrength(dateKey, (list) =>
                                                  list.map((it, j) => (j === i ? { ...it, tip: e.target.value.trim() ? e.target.value : null } : it)),
                                                )
                                              }
                                              className="mt-0.5 h-8 w-full rounded-lg border border-sky-200 px-2 text-[11px] font-semibold text-slate-800 outline-none focus:border-sky-400"
                                            />
                                          </label>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>

                                {/* 라이브러리 피커 */}
                                {pickerDate === dateKey ? (
                                  <div className="rounded-xl border-2 border-blue-200 bg-white p-2.5" data-testid={`strength-picker-${dateKey}`}>
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="text-[11.5px] font-extrabold text-blue-700">{t.pickerTitle}</p>
                                      <button
                                        type="button"
                                        onClick={() => setPickerDate(null)}
                                        className="text-[11px] font-bold text-slate-500 hover:underline"
                                      >
                                        {t.close}
                                      </button>
                                    </div>
                                    <div className="mt-1.5 flex flex-wrap gap-1">
                                      {(["all", ...STRENGTH_CATEGORIES] as const).map((cat) => (
                                        <button
                                          key={cat}
                                          type="button"
                                          data-testid={`strength-picker-cat-${cat}`}
                                          aria-pressed={pickerCategory === cat}
                                          onClick={() => setPickerCategory(cat)}
                                          className={
                                            "rounded-full border px-2 py-1 text-[10.5px] leading-none font-bold transition " +
                                            (pickerCategory === cat
                                              ? "border-blue-500 bg-blue-500 text-white"
                                              : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                                          }
                                        >
                                          {t.strengthCategoryPicker[cat]}
                                        </button>
                                      ))}
                                    </div>
                                    <input
                                      type="search"
                                      data-testid="strength-picker-search"
                                      value={pickerQuery}
                                      onChange={(e) => setPickerQuery(e.target.value)}
                                      placeholder={t.pickerSearchPh}
                                      className="mt-1.5 h-9 w-full rounded-xl border border-sky-200 px-2.5 text-[12px] font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400"
                                    />
                                    <ul className="mt-1.5 max-h-64 space-y-1 overflow-y-auto" data-testid={`strength-picker-list-${dateKey}`}>
                                      {pickerResults.map((ex) => {
                                        const spec = ex.specs[phaseGroup] ?? ex.specs.base;
                                        const already = items.some((it) => it.exerciseId === ex.id);
                                        return (
                                          <li key={ex.id} className="flex items-center gap-2 rounded-lg border border-sky-100 bg-sky-50/30 px-2 py-1.5">
                                            <div className="min-w-0 flex-1">
                                              <p className="truncate text-[11.5px] font-extrabold text-slate-900">{ex.name}</p>
                                              <p className="truncate text-[10px] font-semibold text-slate-500">
                                                {formatMessage(t.pickerMeta, { cat: t.strengthCategory[ex.category], bodyPart: ex.bodyPart, sets: spec.sets, reps: spec.reps, rest: spec.restSec })}
                                              </p>
                                            </div>
                                            <button
                                              type="button"
                                              data-testid={`strength-picker-add-${dateKey}-${ex.id}`}
                                              onClick={() => addFromLibrary(dateKey, ex.id)}
                                              className={
                                                "h-8 shrink-0 rounded-lg px-2.5 text-[11px] font-extrabold transition " +
                                                (already
                                                  ? "border border-sky-200 bg-white text-sky-700 hover:bg-sky-50"
                                                  : "bg-blue-600 text-white hover:bg-blue-700")
                                              }
                                            >
                                              {already ? t.addAgain : t.add}
                                            </button>
                                          </li>
                                        );
                                      })}
                                      {pickerResults.length === 0 ? (
                                        <li className="py-3 text-center text-[11px] font-semibold text-slate-400">{t.noResults}</li>
                                      ) : null}
                                    </ul>
                                  </div>
                                ) : null}

                                {/* 직접 새 운동 추가 */}
                                {customDate === dateKey ? (
                                  <div className="rounded-xl border-2 border-sky-200 bg-white p-2.5" data-testid={`strength-custom-${dateKey}`}>
                                    <p className="text-[11.5px] font-extrabold text-sky-700">{t.customTitle}</p>
                                    <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                      <input
                                        type="text"
                                        data-testid="strength-custom-name"
                                        value={customForm.name}
                                        onChange={(e) => setCustomForm((f) => ({ ...f, name: e.target.value }))}
                                        placeholder={t.customNamePh}
                                        className="h-9 rounded-xl border border-sky-200 px-2.5 text-[12px] font-semibold text-slate-800 outline-none focus:border-sky-400"
                                      />
                                      <select
                                        value={customForm.category}
                                        onChange={(e) => setCustomForm((f) => ({ ...f, category: e.target.value as StrengthCategory }))}
                                        className="h-9 rounded-xl border border-sky-200 px-2 text-[12px] font-bold text-slate-700"
                                      >
                                        {STRENGTH_CATEGORIES.map((c) => (
                                          <option key={c} value={c}>
                                            {t.strengthCategory[c]}
                                          </option>
                                        ))}
                                      </select>
                                      <input
                                        type="text"
                                        value={customForm.bodyPart}
                                        onChange={(e) => setCustomForm((f) => ({ ...f, bodyPart: e.target.value }))}
                                        placeholder={t.customBodyPh}
                                        className="h-9 rounded-xl border border-sky-200 px-2.5 text-[12px] font-semibold text-slate-800 outline-none focus:border-sky-400"
                                      />
                                      <div className="grid grid-cols-3 gap-1.5">
                                        <input
                                          type="number"
                                          min={1}
                                          max={10}
                                          value={customForm.sets}
                                          onChange={(e) => setCustomForm((f) => ({ ...f, sets: e.target.value }))}
                                          aria-label={t.ariaSets}
                                          className="h-9 rounded-xl border border-sky-200 px-1.5 text-center text-[12px] font-bold"
                                        />
                                        <input
                                          type="text"
                                          value={customForm.reps}
                                          onChange={(e) => setCustomForm((f) => ({ ...f, reps: e.target.value }))}
                                          aria-label={t.ariaReps}
                                          className="h-9 rounded-xl border border-sky-200 px-1.5 text-center text-[12px] font-bold"
                                        />
                                        <input
                                          type="number"
                                          min={0}
                                          max={300}
                                          step={5}
                                          value={customForm.restSec}
                                          onChange={(e) => setCustomForm((f) => ({ ...f, restSec: e.target.value }))}
                                          aria-label={t.ariaRest}
                                          className="h-9 rounded-xl border border-sky-200 px-1.5 text-center text-[12px] font-bold"
                                        />
                                      </div>
                                      <input
                                        type="text"
                                        value={customForm.tip}
                                        onChange={(e) => setCustomForm((f) => ({ ...f, tip: e.target.value }))}
                                        placeholder={t.customTipPh}
                                        className="h-9 rounded-xl border border-sky-200 px-2.5 text-[12px] font-semibold text-slate-800 outline-none focus:border-sky-400 sm:col-span-2"
                                      />
                                    </div>
                                    <div className="mt-2 flex justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setCustomDate(null)}
                                        className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-500"
                                      >
                                        {t.cancel}
                                      </button>
                                      <button
                                        type="button"
                                        data-testid="strength-custom-add"
                                        onClick={() => addCustomExercise(dateKey)}
                                        className="h-8 rounded-lg bg-blue-600 px-3 text-[11.5px] font-extrabold text-white hover:bg-blue-700"
                                      >
                                        {t.addThisExercise}
                                      </button>
                                    </div>
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </section>

                  {/* 4) 코치 한 줄 메모 */}
                  <section className="rounded-2xl border border-sky-100 bg-white p-3">
                    <label className="block text-[11.5px] font-extrabold text-slate-800">
                      {t.coachNoteLabel} <span className="font-semibold text-slate-400">{formatMessage(t.coachNoteHint, { week: nextWeek.weekNumber })}</span>
                      <textarea
                        data-testid="weekly-coach-note"
                        value={coachNote}
                        onChange={(e) => setCoachNote(e.target.value)}
                        maxLength={300}
                        rows={2}
                        placeholder={t.coachNotePh}
                        className="mt-1.5 w-full resize-none rounded-xl border border-sky-200 bg-sky-50/40 px-2.5 py-2 text-[12px] leading-relaxed font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-sky-400 focus:bg-white"
                      />
                    </label>
                  </section>
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-sky-100 bg-white px-4 py-3">
          {submitError ? (
            <p data-testid="weekly-submit-error" className="mb-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700">
              {submitError}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {data ? (
              <button
                type="button"
                data-testid="weekly-toggle-mode"
                disabled={modeBusy || busy}
                onClick={() => void toggleDeliveryMode()}
                className="h-10 rounded-xl border border-sky-200 bg-white px-2.5 text-[11px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-50"
              >
                {modeBusy
                  ? t.switching
                  : data.plan.deliveryMode === "weekly"
                    ? t.switchToFull
                    : t.switchToWeekly}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-[12px] font-bold text-slate-600 disabled:opacity-50"
            >
              {t.closeBtn}
            </button>
            <button
              type="button"
              data-testid="weekly-publish-btn"
              onClick={() => void publish()}
              disabled={busy || loading || !nextWeek || !data}
              className="h-10 flex-1 rounded-xl bg-blue-600 px-4 text-[13px] font-extrabold text-white shadow-[0_10px_20px_-12px_rgba(37,99,235,0.9)] transition hover:bg-blue-700 disabled:opacity-50"
            >
              {busy
                ? t.publishing
                : nextWeek
                  ? nextWeek.isPublished
                    ? formatMessage(t.republish, { week: nextWeek.weekNumber })
                    : formatMessage(t.publish, { week: nextWeek.weekNumber })
                  : t.noNextWeek}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
