"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { Card } from "@/components/training-planner/planner-ui";
import { WeeklyReviewModal } from "@/components/training-planner/weekly-review-modal";
import { formatMessage } from "@/lib/i18n/messages";
import {
  formatPlanDateLabel,
  type AssignedPlanAdminBadgeKey,
  type AdminAssignedPlanSummary,
} from "@/lib/assigned-training-plans";

type FilterKey = "all" | "ongoing" | "upcoming" | "expired" | "stopped";

const FILTERS: FilterKey[] = ["all", "ongoing", "upcoming", "expired", "stopped"];

const BADGE_STYLES: Record<AssignedPlanAdminBadgeKey, string> = {
  ongoing: "border-blue-200 bg-blue-50 text-blue-700",
  upcoming: "border-sky-200 bg-sky-50 text-sky-700",
  expired: "border-slate-200 bg-slate-100 text-slate-500",
  paused: "border-amber-200 bg-amber-50 text-amber-700",
  archived: "border-slate-200 bg-slate-100 text-slate-500",
};

function matchesFilter(plan: AdminAssignedPlanSummary, filter: FilterKey): boolean {
  if (filter === "all") return true;
  if (filter === "stopped") return plan.badge.key === "paused" || plan.badge.key === "archived";
  return plan.badge.key === filter;
}

/**
 * 관리자 /pace/planner — 「배정된 회원 관리」 아코디언 섹션
 *  · 회원명 · 소속 크루 · 훈련명 · 기간 · 진행률(N/총일) · 상태 배지(진행 중/예정/종료됨(만료)/중지됨/보관됨)
 *  · 수정(카드 본문 탭 또는 ✏️ 수정 버튼 → 상단 폼으로 수정 모드) / 중지(PATCH pause) / 재개(PATCH resume) / 삭제(DELETE, 2단계 인라인 확인)
 *  · refreshKey 가 바뀌면(새 배정 완료 · 수정 저장) 자동으로 펼치고 목록을 새로 읽는다.
 */
export function AssignedPlansAdmin({
  todayKst,
  refreshKey = 0,
  editingPlanId = null,
  editLoadingId = null,
  onEditPlan,
}: {
  todayKst: string;
  refreshKey?: number;
  /** 현재 아래 폼에서 수정 중인 배정 플랜 id (카드 강조용) */
  editingPlanId?: string | null;
  /** 수정할 플랜 상세를 불러오는 중인 id */
  editLoadingId?: string | null;
  /** 카드 본문 탭 · ✏️ 수정 버튼 → 아래 /pace/planner 폼으로 수정 모드 진입 */
  onEditPlan?: (planId: string) => void;
}) {
  const { m, locale } = useI18n();
  const t = m.assignedAdmin;
  const filterLabel = useCallback(
    (key: FilterKey) =>
      key === "all"
        ? t.filterAll
        : key === "ongoing"
          ? t.filterOngoing
          : key === "upcoming"
            ? t.filterUpcoming
            : key === "expired"
              ? t.filterExpired
              : t.filterStopped,
    [t],
  );
  const [open, setOpen] = useState(false);
  const [plans, setPlans] = useState<AdminAssignedPlanSummary[]>([]);
  const [tableReady, setTableReady] = useState(true);
  const [today, setToday] = useState(todayKst);
  const [loading, setLoading] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [seenRefreshKey, setSeenRefreshKey] = useState(refreshKey);
  const [weeklyPlan, setWeeklyPlan] = useState<AdminAssignedPlanSummary | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // 새 배정 완료(refreshKey 변경) — 렌더 중 상태 조정으로 아코디언을 펼치고 필터를 초기화한다
  if (refreshKey !== seenRefreshKey) {
    setSeenRefreshKey(refreshKey);
    if (refreshKey > 0) {
      setOpen(true);
      setFilter("all");
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/training-plans", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        tableReady?: boolean;
        today?: string;
        plans?: AdminAssignedPlanSummary[];
      };
      if (!res.ok || data.ok !== true) throw new Error(data.error || t.errLoadFailed);
      setTableReady(data.tableReady !== false);
      setPlans(Array.isArray(data.plans) ? data.plans : []);
      if (data.today) setToday(data.today);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errLoadFailed);
    } finally {
      setLoading(false);
      setLoadedOnce(true);
    }
  }, [t]);

  useEffect(() => {
    // 마운트 · 새 배정(refreshKey 변경) 시 목록을 다시 읽는다
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, refreshKey]);

  const counts = useMemo(() => {
    const base: Record<FilterKey, number> = { all: plans.length, ongoing: 0, upcoming: 0, expired: 0, stopped: 0 };
    for (const p of plans) {
      if (p.badge.key === "ongoing") base.ongoing += 1;
      else if (p.badge.key === "upcoming") base.upcoming += 1;
      else if (p.badge.key === "expired") base.expired += 1;
      else if (p.badge.key === "paused" || p.badge.key === "archived") base.stopped += 1;
    }
    return base;
  }, [plans]);

  const visiblePlans = useMemo(() => plans.filter((p) => matchesFilter(p, filter)), [plans, filter]);
  const canEdit = typeof onEditPlan === "function";

  async function patchStatus(id: string, action: "pause" | "resume") {
    if (busyId) return;
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch("/api/admin/training-plans", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || data.ok !== true) throw new Error(data.error || t.errStatusFailed);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errStatusFailed);
    } finally {
      setBusyId(null);
    }
  }

  async function removePlan(id: string) {
    if (busyId) return;
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/training-plans?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || data.ok !== true) throw new Error(data.error || t.errDeleteFailed);
      setConfirmDeleteId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errDeleteFailed);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card className="p-3 sm:p-4" dataTestId="assigned-plans-admin">
      <button
        type="button"
        data-testid="assigned-admin-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start justify-between gap-2 text-left"
      >
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-extrabold text-slate-900 sm:text-sm">
            <span>{t.heading}</span>
            {loadedOnce ? (
              <span
                data-testid="assigned-admin-count"
                className="rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] leading-none font-extrabold text-blue-700"
              >
                {formatMessage(t.countLabel, { active: counts.ongoing + counts.upcoming, total: plans.length })}
              </span>
            ) : null}
          </h3>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">
            {t.desc}
          </p>
        </div>
        <span className="shrink-0 rounded-lg border border-sky-200 bg-white px-2 py-1 text-[11px] font-bold text-sky-700">
          {open ? t.collapse : t.expand}
        </span>
      </button>

      {open ? (
        <div className="mt-3 space-y-2.5" data-testid="assigned-admin-body">
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                data-testid={`assigned-filter-${f}`}
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={
                  "rounded-full border px-2.5 py-1 text-[11px] font-bold transition " +
                  (filter === f
                    ? "border-sky-500 bg-sky-500 text-white"
                    : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                }
              >
                {filterLabel(f)} {counts[f]}
              </button>
            ))}
            <button
              type="button"
              data-testid="assigned-refresh"
              disabled={loading}
              onClick={() => void load()}
              className="ml-auto h-7 rounded-lg border border-sky-200 bg-white px-2.5 text-[11px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-50"
            >
              {loading ? t.loading : t.refresh}
            </button>
          </div>

          {error ? (
            <p data-testid="assigned-admin-error" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] font-semibold text-rose-700">
              {error}
            </p>
          ) : null}

          {!tableReady ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] font-semibold text-amber-800">
              {t.tableMissing}
            </p>
          ) : null}

          {!loadedOnce && loading ? (
            <p className="py-4 text-center text-[12px] font-semibold text-slate-400">{t.loadingList}</p>
          ) : plans.length === 0 ? (
            <p className="rounded-xl bg-sky-50/60 px-3 py-4 text-center text-[12px] font-semibold text-slate-500" data-testid="assigned-admin-empty">
              {t.empty}
            </p>
          ) : visiblePlans.length === 0 ? (
            <p className="rounded-xl bg-sky-50/60 px-3 py-4 text-center text-[12px] font-semibold text-slate-500">
              {t.emptyFilter}
            </p>
          ) : (
            <ul className="space-y-2">
              {visiblePlans.map((plan) => {
                const isEditing = editingPlanId === plan.id;
                const isLoadingEdit = editLoadingId === plan.id;
                const requestEdit = () => {
                  if (!canEdit || editLoadingId) return;
                  onEditPlan?.(plan.id);
                };
                const bodyInteractiveProps = canEdit
                  ? {
                      role: "button" as const,
                      tabIndex: 0,
                      "aria-label": formatMessage(t.editAria, { name: plan.memberName }),
                      title: t.editTitle,
                      onClick: requestEdit,
                      onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          requestEdit();
                        }
                      },
                    }
                  : {};
                return (
                <li
                  key={plan.id}
                  data-testid={`assigned-plan-row-${plan.id}`}
                  data-editing={isEditing ? "true" : undefined}
                  className={
                    "rounded-xl border p-3 transition " +
                    (isEditing
                      ? "border-blue-400 bg-blue-50/60 ring-2 ring-blue-200"
                      : "border-sky-100 bg-sky-50/30")
                  }
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div
                      data-testid={`assigned-plan-edit-body-${plan.id}`}
                      {...bodyInteractiveProps}
                      className={
                        "min-w-0 flex-1 rounded-lg transition " +
                        (canEdit
                          ? "-mx-1 cursor-pointer px-1 py-0.5 hover:bg-sky-100/70 active:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                          : "")
                      }
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13px] font-extrabold text-slate-900">{plan.memberName}</span>
                        {plan.memberCrews.length > 0 ? (
                          plan.memberCrews.map((c) => (
                            <span key={c} className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] leading-none font-bold text-sky-700">
                              {c}
                            </span>
                          ))
                        ) : (
                          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] leading-none font-bold text-slate-500">
                            {t.noCrew}
                          </span>
                        )}
                        <span
                          data-testid={`assigned-status-badge-${plan.id}`}
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] leading-none font-bold ${BADGE_STYLES[plan.badge.key]}`}
                        >
                          {plan.badge.label}
                        </span>
                        {canEdit ? (
                          <span className="ml-auto inline-flex items-center gap-0.5 text-[10px] leading-none font-bold text-sky-500">
                            {isEditing ? t.editing : t.tapToEdit}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-[12.5px] leading-snug font-bold text-slate-800">{plan.title}</p>
                      <p className="mt-0.5 text-[11px] font-semibold text-slate-500 tabular-nums">
                        {formatPlanDateLabel(plan.startDate, locale)} ~ {formatPlanDateLabel(plan.raceDate, locale)}
                        {plan.weeks ? formatMessage(t.weeksSuffix, { weeks: plan.weeks }) : ""}
                        {plan.assignedByName ? formatMessage(t.assignedBy, { name: plan.assignedByName }) : ""}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span
                          data-testid={`assigned-release-badge-${plan.id}`}
                          className={
                            "inline-flex rounded-full border px-2 py-0.5 text-[10px] leading-none font-bold " +
                            (plan.deliveryMode === "weekly"
                              ? "border-blue-200 bg-blue-50 text-blue-700"
                              : "border-slate-200 bg-white text-slate-600")
                          }
                        >
                          {plan.releaseBadgeLabel ?? formatMessage(t.releaseFallback, { total: plan.totalWeeks })}
                        </span>
                        {plan.nextLockedWeek ? (
                          <span className="text-[10px] font-semibold text-slate-400">{formatMessage(t.nextRelease, { week: plan.nextLockedWeek })}</span>
                        ) : null}
                      </div>
                    </div>
                    <div
                      className="flex shrink-0 flex-wrap items-center gap-1.5"
                      data-testid={`assigned-plan-actions-${plan.id}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {canEdit ? (
                        <button
                          type="button"
                          data-testid={`assigned-edit-${plan.id}`}
                          disabled={isLoadingEdit}
                          onClick={(e) => {
                            e.stopPropagation();
                            requestEdit();
                          }}
                          className={
                            "h-8 rounded-lg border px-2.5 text-[11.5px] font-extrabold disabled:opacity-50 " +
                            (isEditing
                              ? "border-blue-500 bg-blue-600 text-white hover:bg-blue-700"
                              : "border-sky-300 bg-white text-sky-700 hover:bg-sky-50")
                          }
                        >
                          {isLoadingEdit ? t.editBtnLoading : t.editBtn}
                        </button>
                      ) : null}
                      {plan.status !== "archived" ? (
                        <button
                          type="button"
                          data-testid={`assigned-weekly-btn-${plan.id}`}
                          onClick={() => setWeeklyPlan(plan)}
                          className="h-8 rounded-lg bg-blue-600 px-2.5 text-[11.5px] font-extrabold text-white shadow-[0_8px_16px_-10px_rgba(37,99,235,0.9)] hover:bg-blue-700"
                        >
                          {t.weeklyBtn}
                        </button>
                      ) : null}
                      {plan.status === "active" ? (
                        <button
                          type="button"
                          data-testid={`assigned-pause-${plan.id}`}
                          disabled={busyId === plan.id}
                          onClick={() => void patchStatus(plan.id, "pause")}
                          className="h-8 rounded-lg border border-amber-200 bg-white px-2.5 text-[11.5px] font-bold text-amber-700 hover:bg-amber-50 disabled:opacity-50"
                        >
                          {t.pause}
                        </button>
                      ) : null}
                      {plan.status === "paused" ? (
                        <button
                          type="button"
                          data-testid={`assigned-resume-${plan.id}`}
                          disabled={busyId === plan.id}
                          onClick={() => void patchStatus(plan.id, "resume")}
                          className="h-8 rounded-lg border border-emerald-200 bg-white px-2.5 text-[11.5px] font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                        >
                          {t.resume}
                        </button>
                      ) : null}
                      {confirmDeleteId === plan.id ? (
                        <>
                          <button
                            type="button"
                            data-testid={`assigned-delete-confirm-${plan.id}`}
                            disabled={busyId === plan.id}
                            onClick={() => void removePlan(plan.id)}
                            className="h-8 rounded-lg bg-rose-600 px-2.5 text-[11.5px] font-extrabold text-white hover:bg-rose-700 disabled:opacity-50"
                          >
                            {busyId === plan.id ? t.deleting : t.confirmDelete}
                          </button>
                          <button
                            type="button"
                            data-testid={`assigned-delete-cancel-${plan.id}`}
                            disabled={busyId === plan.id}
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-[11.5px] font-bold text-slate-500"
                          >
                            {t.cancel}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          data-testid={`assigned-delete-${plan.id}`}
                          disabled={busyId === plan.id}
                          onClick={() => setConfirmDeleteId(plan.id)}
                          className="h-8 rounded-lg border border-rose-200 bg-white px-2.5 text-[11.5px] font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                        >
                          {t.delete}
                        </button>
                      )}
                    </div>
                  </div>
                  <div
                    data-testid={`assigned-plan-edit-progress-${plan.id}`}
                    onClick={canEdit ? requestEdit : undefined}
                    className={
                      "mt-2 flex items-center gap-2 rounded-lg " +
                      (canEdit ? "-mx-1 cursor-pointer px-1 py-0.5 hover:bg-sky-100/70 active:bg-sky-100" : "")
                    }
                  >
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-sky-100">
                      <div className="h-full rounded-full bg-blue-500" style={{ width: `${plan.progress.percent}%` }} />
                    </div>
                    <span className="shrink-0 text-[10.5px] font-bold text-slate-500 tabular-nums">
                      {formatMessage(t.progress, { done: plan.progress.done, total: plan.progress.total, percent: plan.progress.percent })}
                    </span>
                  </div>
                  {/* 엘리트 코칭 엔진 3단계 — RED-S 브레이크 신호 배지 + 상세 권고 요약 (총관리자 화면 전용) */}
                  {plan.redsBrake && plan.redsBrake.active ? (
                    <div
                      data-testid={`assigned-reds-${plan.id}`}
                      data-reds-level={plan.redsBrake.level}
                      className={
                        "mt-2 rounded-xl border px-2.5 py-2 " +
                        (plan.redsBrake.level === "orange"
                          ? "border-orange-300 bg-orange-50/70"
                          : "border-amber-300 bg-amber-50/70")
                      }
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          data-testid={`assigned-reds-badge-${plan.id}`}
                          className={
                            "inline-flex rounded-full border px-2 py-0.5 text-[10.5px] leading-none font-extrabold " +
                            (plan.redsBrake.level === "orange"
                              ? "border-orange-400 bg-orange-500 text-white"
                              : "border-amber-400 bg-amber-400 text-amber-950")
                          }
                        >
                          {plan.redsBrake.badgeLabel}
                        </span>
                        {plan.redsBrake.coachAlert ? (
                          <span
                            data-testid={`assigned-reds-coach-alert-${plan.id}`}
                            className="inline-flex rounded-full border border-rose-300 bg-rose-50 px-2 py-0.5 text-[10px] leading-none font-extrabold text-rose-700"
                          >
                            {t.coachAlert}
                          </span>
                        ) : null}
                      </div>
                      <p
                        data-testid={`assigned-reds-signal-${plan.id}`}
                        className="mt-1 text-[10.5px] leading-snug font-bold break-keep text-slate-700"
                      >
                        {plan.redsBrake.signalLine}
                      </p>
                      <ul
                        data-testid={`assigned-reds-actions-${plan.id}`}
                        className="mt-1.5 space-y-0.5 text-[10.5px] leading-snug font-semibold break-keep text-slate-700"
                      >
                        {plan.redsBrake.actions.map((line) => (
                          <li key={line} className="flex items-start gap-1">
                            <span aria-hidden="true" className="shrink-0">
                              ·
                            </span>
                            <span className="min-w-0">{line}</span>
                          </li>
                        ))}
                      </ul>
                      <p
                        data-testid={`assigned-reds-criteria-${plan.id}`}
                        className="mt-1.5 text-[10px] leading-snug font-semibold break-keep text-slate-500"
                      >
                        {plan.redsBrake.criteriaLine}
                      </p>
                      <p
                        data-testid={`assigned-reds-evidence-${plan.id}`}
                        className="mt-0.5 text-[10px] leading-snug font-semibold break-keep text-slate-400"
                      >
                        {plan.redsBrake.evidenceLine}
                      </p>
                    </div>
                  ) : null}
                </li>
                );
              })}
            </ul>
          )}
          <p className="px-1 text-[10.5px] text-slate-400">{formatMessage(t.footer, { date: formatPlanDateLabel(today, locale) })}</p>
        </div>
      ) : null}

      {weeklyPlan ? (
        <WeeklyReviewModal
          planId={weeklyPlan.id}
          onClose={() => setWeeklyPlan(null)}
          onPublished={(message) => {
            setWeeklyPlan(null);
            setToast(message);
            window.setTimeout(() => setToast((cur) => (cur === message ? null : cur)), 4500);
            void load();
          }}
        />
      ) : null}

      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[180] flex justify-center px-4">
          <span role="status" data-testid="weekly-toast" className="rounded-full bg-slate-900 px-4 py-2.5 text-[12.5px] font-bold text-white shadow-xl">
            {toast}
          </span>
        </div>
      ) : null}
    </Card>
  );
}
