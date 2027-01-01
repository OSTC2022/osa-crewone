"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { PlanCollapsibleHero } from "@/components/plan-collapsible-hero";
import { formatMessage } from "@/lib/i18n/messages";
import { plannerIntensityLabel } from "@/lib/planner-intensity-i18n";
import type { MemberAssignedPlan, MemberTrainingPlan } from "@/lib/assigned-training-plans";
import {
  SELF_PLAN_CONDITIONS,
  buildSelfPlanSummaryParts,
  formatSelfPlanSummaryLine,
  selfPlanConditionLabel,
  selfPlanConditionNote,
} from "@/lib/self-plan-v2";
import { PLANNER_INTENSITY_MODES, buildPaceTable, normalizePlannerIntensityMode, type PlannerIntensityMode } from "@/lib/training-planner";

/**
 * /my-plan — 상단 통합 컴팩트 카드(내 훈련 플랜 / 셀프 생성)
 *  · 기본은 접힘: [🎯 목표 · D-N · 주N일 · 강도] + 오늘/첫 훈련 요약 1줄 + [펼치기]
 *  · 펼치면: 강도 4단계 컨트롤 · [수정] → /my-plan/create?edit=1 · 대회 로드맵 · 오늘의 훈련(첫 훈련 미리보기)
 *  · 강도 4단계 버튼 → PATCH /api/training-plans/me/self → 같은 기간·대회로 스케줄을 바로 다시 맞춘다.
 */
export function SelfPlanSummaryBar({
  plan,
  onChanged,
  todaySummary,
  defaultExpanded = false,
  children,
}: {
  plan: MemberAssignedPlan;
  /** 강도 저장 성공 후 서버 데이터를 다시 읽게 한다(router.refresh) */
  onChanged: () => void;
  /** 접힘 상태에서 보여 주는 오늘/첫 훈련 요약 1줄 */
  todaySummary?: ReactNode;
  /** QA 미리보기 등에서 펼친 상태로 시작 */
  defaultExpanded?: boolean;
  /** 펼침 영역 아래에 붙는 대회 로드맵 · 오늘의 훈련(첫 훈련 미리보기) */
  children?: ReactNode;
}) {
  const { m, locale } = useI18n();
  const t = m.selfPlan;
  const planIntensity = normalizePlannerIntensityMode(plan.plan.intensityMode);
  const [savingMode, setSavingMode] = useState<PlannerIntensityMode | null>(null);
  // 서버에서 새 플랜이 내려오면(base 가 바뀌면) 저장 표시를 자동으로 폐기한다
  const baseKey = `${plan.updatedAt}|${plan.plan.intensityMode}`;
  const [override, setOverride] = useState<{ base: string; mode: PlannerIntensityMode } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeMode = override && override.base === baseKey ? override.mode : planIntensity;

  const goalLabel =
    plan.raceSetup.mainName.trim() ||
    plan.title.replace(/\s*\(\d+주\)\s*$/, "").trim() ||
    plan.title;
  const dday =
    plan.phase === "upcoming"
      ? plan.startDdayLabel
        ? formatMessage(m.myPlan.startDday, { dday: plan.startDdayLabel })
        : ""
      : (plan.ddayLabel ?? "");
  const summaryParts = buildSelfPlanSummaryParts({
    goalLabel,
    ddayLabel: dday,
    daysPerWeek: plan.plan.input?.daysPerWeek ?? null,
    intensityLabel: plannerIntensityLabel(activeMode, locale),
  });
  const summaryLine = formatSelfPlanSummaryLine(summaryParts);
  const condition = plan.plan.conditionFeedback ?? null;
  const conditionNote = condition
    ? selfPlanConditionNote(plan.plan.intensityChoice ?? activeMode, condition, locale)
    : null;

  async function changeIntensity(mode: PlannerIntensityMode) {
    if (savingMode || mode === activeMode) return;
    setSavingMode(mode);
    setError(null);
    try {
      const res = await fetch("/api/training-plans/me/self", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intensityMode: mode }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || data.ok !== true) throw new Error(data.error || t.intensitySaveError);
      setOverride({ base: baseKey, mode });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.intensitySaveError);
    } finally {
      setSavingMode(null);
    }
  }

  return (
    <PlanCollapsibleHero
      rootTestId="self-plan-summary"
      lineTestId="self-plan-summary-line"
      headline={`🎯 ${summaryLine}`}
      subline={todaySummary ?? ""}
      expandLabel={m.myPlan.expand}
      collapseLabel={m.myPlan.collapse}
      defaultExpanded={defaultExpanded}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" data-testid="self-plan-intensity-control" role="group" aria-label={t.intensityControlLabel}>
          <span className="text-[10.5px] font-extrabold text-slate-400">{t.intensityControlLabel}</span>
          {PLANNER_INTENSITY_MODES.map((mode) => {
            const active = activeMode === mode;
            const busy = savingMode === mode;
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                disabled={savingMode !== null}
                data-testid={`self-plan-intensity-${mode}`}
                onClick={() => void changeIntensity(mode)}
                className={
                  "h-8 rounded-full border px-2.5 text-[11px] leading-none font-extrabold transition disabled:opacity-60 " +
                  (active
                    ? mode === "very_aggressive"
                      ? "border-orange-500 bg-orange-500 text-white shadow-sm"
                      : "border-sky-500 bg-sky-600 text-white shadow-sm"
                    : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                }
              >
                {busy ? "…" : plannerIntensityLabel(mode, locale)}
              </button>
            );
          })}
        </div>
        <Link
          href="/my-plan/create?edit=1"
          data-testid="self-plan-summary-edit"
          className="inline-flex h-8 shrink-0 items-center rounded-lg border border-sky-200 bg-white px-2.5 text-[11.5px] leading-none font-extrabold text-sky-700 hover:bg-sky-50"
        >
          {t.summaryEdit}
        </Link>
      </div>
      <p className="text-[10.5px] leading-snug font-semibold text-slate-400">{t.intensityControlHint}</p>
      {condition && condition !== "good" ? (
        <p data-testid="self-plan-condition-note" className="text-[10.5px] leading-snug font-bold text-sky-700">
          {formatMessage(t.conditionAppliedNote, { label: selfPlanConditionLabel(condition, locale) })}
          {conditionNote ? ` · ${conditionNote}` : ""}
        </p>
      ) : null}
      {error ? (
        <p role="alert" data-testid="self-plan-intensity-error" className="text-[11px] font-bold text-rose-600">
          {error}
        </p>
      ) : null}
      <p
        data-testid="self-plan-summary-basis"
        className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] leading-none font-extrabold text-emerald-800"
      >
        📚 {m.planBasis.line}
      </p>
      {children}
    </PlanCollapsibleHero>
  );
}

/**
 * /my-plan — 페이스 코칭 가이드 (간결 요약)
 *  · 이 플랜 목표 기준 E·M·T·I·R 목표 페이스와 심박 목표만 5줄로 정리한다.
 *  · 자세한 계산·근거는 트레이닝 랩(/pace)으로 연결.
 */
export function SelfPaceGuide({ plan, emphasized = false }: { plan: MemberTrainingPlan; emphasized?: boolean }) {
  const { m } = useI18n();
  const t = m.selfPlan;
  const rows = buildPaceTable(plan.vdot.goalResult, plan.hr.zones);
  return (
    <section
      data-testid="self-pace-guide"
      data-emphasized={emphasized ? "1" : "0"}
      className={
        "rounded-2xl border bg-gradient-to-b from-sky-50 via-white to-sky-50/70 p-3 sm:p-4 " +
        (emphasized ? "border-sky-300 ring-2 ring-sky-200" : "border-sky-100")
      }
    >
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <div className="min-w-0">
          <h2 className="text-[13.5px] font-extrabold text-slate-900">{t.paceGuideTitle}</h2>
          <p className="mt-0.5 truncate text-[10.5px] font-semibold text-slate-500">{t.paceGuideDesc}</p>
        </div>
        <Link
          href="/pace"
          data-testid="self-pace-guide-more"
          className="shrink-0 text-[10.5px] font-extrabold whitespace-nowrap text-blue-600 hover:underline"
        >
          {t.paceGuideMore}
        </Link>
      </div>
      <ul className="space-y-1" data-testid="self-pace-guide-rows">
        {rows.map((row) => (
          <li
            key={row.key}
            data-testid={`self-pace-guide-${row.key}`}
            className="flex items-center gap-2 rounded-xl border border-sky-100 bg-white px-2.5 py-1.5"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-[12px] font-extrabold text-sky-700">
              {row.key}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11.5px] leading-tight font-bold text-slate-800">{row.name}</span>
              <span className="block truncate text-[10px] leading-tight font-semibold text-slate-400">{row.hrLabel}</span>
            </span>
            <span className="shrink-0 text-[12px] font-extrabold tabular-nums whitespace-nowrap text-slate-900">
              {row.rangeLabel}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 셀프 플랜 컨디션 4개 라벨 재노출(테스트·다른 화면 공용) */
export const SELF_PLAN_CONDITION_IDS = SELF_PLAN_CONDITIONS;
