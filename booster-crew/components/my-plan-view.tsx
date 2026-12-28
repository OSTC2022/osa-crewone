"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { planKindShortLabel, planKindStyle } from "@/components/assigned-plan-kind";
import { PLAN_NAV_STATE_EVENT, emitPlanNavState, postPlanSeen } from "@/components/plan-nav-button";
import { StrengthRoutineCard } from "@/components/strength-routine-card";
import { PlannerOverview } from "@/components/training-planner/planner-overview";
import {
  buildMonthCalendar,
  computePlanProgress,
  findPlanDay,
  findPlanWeek,
  formatPlanDateLabel,
  formatPlanDateLong,
  formatPlanDurationLabel,
  formatPlanKm,
  planMonthKeys,
  type MemberAssignedPlan,
  type MemberPlannerWeek,
} from "@/lib/assigned-training-plans";
import {
  MEMBER_CONDITIONS,
  MEMBER_CONDITION_LABELS,
  summarizeWeekCompletion,
  type MemberCondition,
} from "@/lib/training-planner-adaptive";
import { buildStrengthRoutine, type StrengthRoutine } from "@/lib/training-strength-library";
import type { PlannerDay } from "@/lib/training-planner";

function compactDate(dateKey: string): string {
  const [, mm, dd] = dateKey.split("-");
  return `${Number(mm)}/${Number(dd)}`;
}

function compactKm(v: number): string {
  const label = formatPlanKm(v);
  return label.endsWith("km") ? `${label.slice(0, -2)}k` : label;
}

const WEEKDAYS_KO = ["월", "화", "수", "목", "금", "토", "일"];

/** 달력 셀 — 초간결 3줄(날짜 · 종류 · 거리) 파스텔 색 + 오늘 링 + 완료 ✓ */
function CalendarDayCell({
  day,
  isToday,
  completed,
  compact = false,
  hasStrength = false,
  onOpen,
}: {
  day: PlannerDay;
  isToday: boolean;
  completed: boolean;
  compact?: boolean;
  hasStrength?: boolean;
  onOpen: (dateKey: string) => void;
}) {
  const style = planKindStyle(day.kind);
  return (
    <button
      type="button"
      data-testid={`plan-day-${day.date}`}
      data-completed={completed ? "1" : "0"}
      data-strength={hasStrength ? "1" : "0"}
      aria-label={`${formatPlanDateLabel(day.date)} ${day.kindLabel} ${day.title}${completed ? " 완료" : ""}${hasStrength ? " 보강 있음" : ""}`}
      onClick={() => onOpen(day.date)}
      className={
        "relative flex min-w-0 flex-col items-stretch overflow-hidden rounded-lg border px-1 py-1 text-left transition hover:shadow-sm active:scale-[0.98] " +
        style.cell +
        (compact ? " min-h-[54px]" : " min-h-[64px]") +
        (isToday ? " ring-2 ring-blue-500 ring-offset-1" : "")
      }
    >
      <span className="truncate text-[9.5px] leading-none font-bold tabular-nums opacity-70">
        {compactDate(day.date)}
      </span>
      <span className="mt-0.5 truncate text-[9.5px] leading-none font-extrabold">
        {planKindShortLabel(day.kind, day.kindLabel)}
      </span>
      <span className="mt-0.5 truncate text-[9.5px] leading-none font-bold tabular-nums opacity-90">
        {day.isRace ? "RACE" : day.kind === "rest" ? "—" : compactKm(day.distanceKm)}
      </span>
      {day.isKey && !day.isRace ? (
        <span className="absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-sky-500" aria-hidden="true" />
      ) : null}
      {hasStrength ? (
        <span className="absolute bottom-0.5 left-0.5 text-[8px] leading-none" aria-hidden="true" title="근력·보강 있음">
          💪
        </span>
      ) : null}
      {completed ? (
        <span
          data-testid={`plan-day-done-${day.date}`}
          className="absolute right-0.5 bottom-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 text-[8px] leading-none font-extrabold text-white"
        >
          ✓
        </span>
      ) : null}
    </button>
  );
}

function MetricChip({ children, tone = "sky" }: { children: React.ReactNode; tone?: "sky" | "rose" | "slate" }) {
  const cls =
    tone === "rose"
      ? "border-rose-100 bg-rose-50 text-rose-700"
      : tone === "slate"
        ? "border-sky-100 bg-white text-slate-800"
        : "border-sky-100 bg-sky-50 text-sky-800";
  return (
    <span className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold tabular-nums ${cls}`}>
      {children}
    </span>
  );
}

/**
 * /my-plan — 배정된 맞춤 훈련 전용 화면 (로그인 회원 본인 활성 플랜만 서버에서 내려받는다)
 *  · 상단 오늘의 훈련 카드(오늘 날짜·D-Day·메뉴·거리·페이스·심박·완료 체크 토글)
 *  · 주간/월간 달력형 스케줄(초간결 3줄 파스텔) → 날짜 클릭 시 세부 세트·보강·코칭 메모 바텀시트
 *  · 트레이닝 랩 페이스 & 코칭 가이드 탭 (PlannerOverview 재사용)
 */
export function MyPlanView({
  plan,
  today,
  memberName,
}: {
  plan: MemberAssignedPlan;
  today: string;
  memberName: string;
}) {
  const [completedDates, setCompletedDates] = useState<string[]>(plan.completedDates);
  const [savingDate, setSavingDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"schedule" | "guide">("schedule");
  const [calView, setCalView] = useState<"week" | "month">("week");

  // /my-plan 에 들어온 순간(헤더 아이콘 클릭 또는 주소로 직접 진입) → 헤더 「오늘의 훈련」 불 즉시 OFF
  // + 서버 읽음 처리 1회(065). 완료 체크가 아니라 '읽음'으로 알림이 꺼진다.
  //  · 레이아웃이 바뀌며 헤더 아이콘이 새로 마운트되는 경우에도 서버 응답 상태를 이벤트로 다시 알려 준다.
  useEffect(() => {
    emitPlanNavState("off");
    void postPlanSeen().then((state) => {
      if (state) emitPlanNavState(state);
    });
  }, []);

  const initialWeekIndex = findPlanWeek(plan.plan, today)?.index ?? plan.plan.weeks[0].index;
  const [weekIndex, setWeekIndex] = useState(initialWeekIndex);

  const monthKeys = useMemo(() => planMonthKeys(plan.startDate, plan.raceDate), [plan.startDate, plan.raceDate]);
  const initialMonth = monthKeys.includes(today.slice(0, 7)) ? today.slice(0, 7) : (monthKeys[0] ?? today.slice(0, 7));
  const [monthKey, setMonthKey] = useState(initialMonth);

  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // ── 주간 적응형 코칭 (063) — 현재 공개 주차 · 컨디션 피드백 · 근력·보강 완료 체크 ──
  const lastReleasedWeek = plan.plan.weeks[plan.plan.weeks.length - 1] ?? plan.plan.weeks[0];
  const currentWeekNumber = findPlanWeek(plan.plan, today)?.index ?? lastReleasedWeek?.index ?? 1;
  const [feedbackByWeek, setFeedbackByWeek] = useState<Record<number, { condition: MemberCondition | null; memo: string | null; submittedAt: string | null }>>(
    plan.feedbackByWeek ?? {},
  );
  const initialFeedback = feedbackByWeek[currentWeekNumber] ?? null;
  const [feedbackCondition, setFeedbackCondition] = useState<MemberCondition | null>(initialFeedback?.condition ?? null);
  const [feedbackMemo, setFeedbackMemo] = useState(initialFeedback?.memo ?? "");
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);

  const STRENGTH_DONE_KEY = `crewone:strength-done:${plan.id}`;
  const [strengthDone, setStrengthDone] = useState<Record<string, string[]>>({});
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STRENGTH_DONE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setStrengthDone(parsed as Record<string, string[]>);
      }
    } catch {
      // ignore storage errors
    }
  }, [STRENGTH_DONE_KEY]);

  function toggleStrengthDone(dateKey: string, key: string) {
    setStrengthDone((prev) => {
      const cur = new Set(prev[dateKey] ?? []);
      if (cur.has(key)) cur.delete(key);
      else cur.add(key);
      const next = { ...prev, [dateKey]: Array.from(cur) };
      try {
        window.localStorage.setItem(STRENGTH_DONE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota / private mode
      }
      return next;
    });
  }

  const doneKeysByDate = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const [dateKey, keys] of Object.entries(strengthDone)) map.set(dateKey, new Set(keys));
    return map;
  }, [strengthDone]);

  // 바텀시트 열림: 배경 스크롤 잠금 + ESC 닫기
  useEffect(() => {
    if (!selectedDate) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedDate(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [selectedDate]);

  const completedSet = useMemo(() => new Set(completedDates), [completedDates]);
  const progress = useMemo(
    () => computePlanProgress({ start_date: plan.startDate, race_date: plan.raceDate }, completedDates),
    [plan.startDate, plan.raceDate, completedDates],
  );
  const dayMap = useMemo(() => {
    const map = new Map<string, PlannerDay>();
    for (const w of plan.plan.weeks) for (const d of w.days) map.set(d.date, d);
    return map;
  }, [plan.plan]);

  // 하루치 근력·보강 루틴 — 주차 단계 + 그 주차 회원 컨디션/완료율로 자동 완화 (조정본 strength_plan 반영)
  const routinesByDate = useMemo(() => {
    const map = new Map<string, StrengthRoutine>();
    for (const w of plan.plan.weeks) {
      const condition = feedbackByWeek[w.index]?.condition ?? null;
      const rate = summarizeWeekCompletion(w.days, completedSet).completionRate;
      for (const d of w.days) {
        const routine = buildStrengthRoutine({
          week: w,
          day: d as PlannerDay & { strength_plan?: unknown },
          condition,
          completionRate: rate,
        });
        if (routine) map.set(d.date, routine);
      }
    }
    return map;
  }, [plan.plan, feedbackByWeek, completedSet]);

  const week = (plan.plan.weeks.find((w) => w.index === weekIndex) ?? plan.plan.weeks[0]) as MemberPlannerWeek;
  const monthGrid = useMemo(
    () => buildMonthCalendar(monthKey, dayMap, plan.startDate, plan.raceDate),
    [monthKey, dayMap, plan.startDate, plan.raceDate],
  );
  const monthIdx = monthKeys.indexOf(monthKey);

  const todayDay = findPlanDay(plan.plan, today);
  const todayWeek = findPlanWeek(plan.plan, today);
  const todayDone = completedSet.has(today);
  const firstDay = plan.plan.weeks[0]?.days[0] ?? null;

  const selectedDay = selectedDate ? findPlanDay(plan.plan, selectedDate) : null;
  const selectedWeek = selectedDate ? findPlanWeek(plan.plan, selectedDate) : null;
  const selectedDone = selectedDate ? completedSet.has(selectedDate) : false;
  const todayRoutine = routinesByDate.get(today) ?? null;
  const selectedRoutine = selectedDate ? (routinesByDate.get(selectedDate) ?? null) : null;
  const todayDoneKeys = doneKeysByDate.get(today) ?? new Set<string>();
  const selectedDoneKeys = selectedDate ? (doneKeysByDate.get(selectedDate) ?? new Set<string>()) : new Set<string>();

  async function submitFeedback() {
    if (!feedbackCondition || feedbackBusy) return;
    setFeedbackBusy(true);
    setFeedbackError(null);
    setFeedbackToast(null);
    try {
      const res = await fetch("/api/training-plans/me/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ condition: feedbackCondition, memo: feedbackMemo, weekNumber: currentWeekNumber }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        weekNumber?: number;
        feedback?: { condition: MemberCondition | null; memo: string | null; submittedAt: string | null };
      };
      if (!res.ok || data.ok !== true) throw new Error(data.error || "피드백을 저장하지 못했습니다.");
      const wk = data.weekNumber ?? currentWeekNumber;
      const saved = data.feedback ?? { condition: feedbackCondition, memo: feedbackMemo.trim() || null, submittedAt: new Date().toISOString() };
      setFeedbackByWeek((prev) => ({ ...prev, [wk]: saved }));
      setFeedbackToast("✅ 피드백을 보냈어요. 코치님이 확인하고 다음 주를 다듬어 공개해요.");
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : "피드백을 저장하지 못했습니다.");
    } finally {
      setFeedbackBusy(false);
    }
  }

  async function toggleDate(dateKey: string) {
    if (savingDate) return;
    const prev = completedDates;
    const wasDone = prev.includes(dateKey);
    const optimistic = wasDone ? prev.filter((d) => d !== dateKey) : [...prev, dateKey].sort();
    setCompletedDates(optimistic);
    setSavingDate(dateKey);
    setError(null);
    try {
      const res = await fetch("/api/training-plans/me/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: dateKey }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        completedDates?: string[];
      };
      if (!res.ok || data.ok !== true) throw new Error(data.error || "완료 체크를 저장하지 못했습니다.");
      if (Array.isArray(data.completedDates)) setCompletedDates(data.completedDates);
      // 상단 헤더 「오늘의 훈련」 아이콘 상태를 서버 기준으로 다시 맞춘다(읽음 처리 후이므로 불은 OFF 유지 —
      // 완료 체크/해제는 last_notified_at 을 건드리지 않는다)
      window.dispatchEvent(new Event(PLAN_NAV_STATE_EVENT));
    } catch (err) {
      setCompletedDates(prev);
      setError(err instanceof Error ? err.message : "완료 체크를 저장하지 못했습니다.");
    } finally {
      setSavingDate(null);
    }
  }

  function openDay(dateKey: string) {
    setSelectedDate(dateKey);
  }

  return (
    <div className="min-w-0 space-y-4" data-testid="my-plan-view">
      {/* 헤더 — 플랜 요약 */}
      <header className="panel relative overflow-hidden p-4 sm:p-5" data-testid="my-plan-header">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400" />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-blue-700">
                MY PLAN · 맞춤 훈련
              </span>
              {plan.deliveryMode === "weekly" ? (
                <span
                  data-testid="my-plan-release-badge"
                  className="rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-sky-700 tabular-nums"
                >
                  1~{plan.releasedUntilWeek}주차 공개 중 · 총 {plan.totalWeeks}주차
                </span>
              ) : (
                <span
                  data-testid="my-plan-release-badge"
                  className="rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[10.5px] leading-none font-bold text-slate-500 tabular-nums"
                >
                  전체 {plan.totalWeeks}주차 공개
                </span>
              )}
              <span className="text-[11px] font-semibold text-slate-400">{memberName} 님</span>
            </div>
            <h1 className="mt-2 text-xl leading-snug font-extrabold tracking-tight break-keep text-slate-900 sm:text-2xl">
              {plan.title}
            </h1>
            <p className="mt-1 text-[11.5px] font-semibold text-slate-500 tabular-nums">
              {formatPlanDateLabel(plan.startDate)} ~ {formatPlanDateLabel(plan.raceDate)} · {plan.weeks}주
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span
              data-testid="my-plan-dday"
              className="rounded-full bg-blue-600 px-3 py-1.5 text-[12.5px] leading-none font-extrabold text-white shadow-sm"
            >
              {plan.phase === "upcoming" ? `시작 ${plan.startDdayLabel}` : plan.ddayLabel}
            </span>
          </div>
        </div>
        <div className="mt-3">
          <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-500">
            <span data-testid="my-plan-progress-text">
              진행 {progress.done}/{progress.total}일 · {progress.percent}%
            </span>
            <span className="shrink-0 tabular-nums">대회일 {formatPlanDateLabel(plan.raceDate)}</span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-sky-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400 transition-all"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>
      </header>

      {/* 오늘의 훈련 카드 */}
      <section
        data-testid="my-plan-today-card"
        className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 via-white to-blue-50/70 p-4 shadow-[0_12px_30px_-22px_rgba(37,99,235,0.65)] sm:p-5"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-blue-600 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-white">
            📋 오늘의 훈련
          </span>
          <span className="text-[11.5px] font-bold text-slate-500">{formatPlanDateLong(today)}</span>
          <span
            data-testid="my-plan-today-dday"
            className="rounded-full border border-blue-200 bg-white px-2.5 py-1 text-[11px] leading-none font-extrabold text-blue-700"
          >
            {plan.phase === "upcoming" ? `시작 ${plan.startDdayLabel}` : plan.ddayLabel}
          </span>
          {todayWeek ? (
            <span className="text-[11px] font-semibold text-slate-400">
              {todayWeek.index}주차 · {todayWeek.phaseName} {todayWeek.phaseWeek}/{todayWeek.phaseWeeks}
            </span>
          ) : null}
        </div>

        {plan.phase === "upcoming" ? (
          <div className="mt-3 space-y-2" data-testid="my-plan-today-upcoming">
            <p className="text-[15px] leading-snug font-extrabold text-slate-900">
              {formatPlanDateLabel(plan.startDate)} 훈련 시작까지 {plan.startDdayLabel} · 대회일 {formatPlanDateLabel(plan.raceDate)}
            </p>
            {firstDay ? (
              <div className="rounded-xl border border-sky-100 bg-white px-3 py-2.5">
                <p className="text-[10.5px] font-bold text-slate-400">첫 훈련 미리보기 · {formatPlanDateLabel(firstDay.date)}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex rounded-full border px-2 py-0.5 text-[10.5px] leading-none font-bold ${planKindStyle(firstDay.kind).chip}`}
                  >
                    {firstDay.kindLabel}
                  </span>
                  <span className="text-[13px] font-extrabold break-keep text-slate-900">{firstDay.title}</span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <MetricChip tone="slate">📏 {formatPlanKm(firstDay.distanceKm)}</MetricChip>
                  {firstDay.paceText ? <MetricChip>페이스 {firstDay.paceText}</MetricChip> : null}
                </div>
              </div>
            ) : null}
            <p className="text-[11.5px] leading-relaxed text-slate-500">
              시작일이 되면 오늘의 훈련과 완료 체크가 열려요. 아래 달력에서 전체 스케줄을 미리 볼 수 있어요.
            </p>
          </div>
        ) : todayDay ? (
          <div className="mt-3" data-testid="my-plan-today-detail">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] leading-none font-bold ${planKindStyle(todayDay.kind).chip}`}
              >
                {todayDay.kindLabel}
              </span>
              {todayDay.isKey && !todayDay.isRace ? (
                <span className="rounded-full bg-sky-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">포인트</span>
              ) : null}
              {todayDay.isRace ? (
                <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">RACE DAY</span>
              ) : null}
            </div>
            <h2 className="mt-1.5 text-[17px] leading-snug font-extrabold break-keep text-slate-900 sm:text-lg">
              {todayDay.title}
            </h2>

            {todayDay.main.length > 0 ? (
              <ul className="mt-2 space-y-1 text-[12.5px] leading-relaxed text-slate-700">
                {todayDay.main.map((line, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-sky-400" />
                    <span className="min-w-0 break-keep">{line}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {todayDay.kind !== "rest" ? (
                <MetricChip tone="slate">
                  📏 {formatPlanKm(todayDay.distanceKm)}
                  {todayDay.durationMin ? ` · ⏱ ${formatPlanDurationLabel(todayDay.durationMin)}` : ""}
                </MetricChip>
              ) : null}
              {todayDay.paceText ? <MetricChip>페이스 {todayDay.paceText}</MetricChip> : null}
              {todayDay.hrText ? <MetricChip tone="rose">심박 {todayDay.hrText}</MetricChip> : null}
            </div>

            {todayDay.strength ? (
              <p className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-[11.5px] leading-relaxed font-semibold text-emerald-800">
                보강 · {todayDay.strength}
              </p>
            ) : null}
            {todayDay.note ? (
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-500">※ {todayDay.note}</p>
            ) : null}

            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="my-plan-today-check"
                aria-pressed={todayDone}
                disabled={savingDate === today}
                onClick={() => toggleDate(today)}
                className={
                  "inline-flex h-11 w-full items-center justify-center rounded-xl px-4 text-[13.5px] font-extrabold transition active:scale-95 disabled:opacity-60 sm:w-auto"
                  + (todayDone
                    ? " border border-emerald-300 bg-emerald-50 text-emerald-700"
                    : " bg-blue-600 text-white shadow-[0_10px_22px_-12px_rgba(37,99,235,0.9)] hover:bg-blue-700")
                }
              >
                {savingDate === today ? "저장 중…" : todayDone ? "오늘 완료 ✓ (다시 누르면 해제)" : "오늘 훈련 완료 체크"}
              </button>
            </div>

            {todayRoutine ? (
              <div className="mt-3.5">
                <StrengthRoutineCard
                  routine={todayRoutine}
                  doneKeys={todayDoneKeys}
                  onToggleExercise={(key) => toggleStrengthDone(today, key)}
                />
              </div>
            ) : null}
          </div>
        ) : (
          <p className="mt-2 text-[12.5px] font-semibold text-slate-600">오늘은 이 플랜의 스케줄 날짜가 아니에요.</p>
        )}
        {error ? (
          <p data-testid="my-plan-check-error" className="mt-2 text-[11.5px] font-semibold text-rose-600">
            {error}
          </p>
        ) : null}
      </section>

      {/* 탭 — 스케줄 | 페이스 & 코칭 가이드 */}
      <div role="tablist" aria-label="맞춤 훈련 보기" className="grid grid-cols-2 gap-1 rounded-xl bg-sky-100/70 p-1">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "schedule"}
          data-testid="my-plan-tab-schedule"
          onClick={() => setTab("schedule")}
          className={
            "h-9 rounded-lg text-[12.5px] font-bold transition-colors " +
            (tab === "schedule" ? "bg-white text-sky-700 shadow-sm" : "text-slate-500 hover:text-slate-700")
          }
        >
          📅 스케줄
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "guide"}
          data-testid="my-plan-tab-guide"
          onClick={() => setTab("guide")}
          className={
            "h-9 rounded-lg text-[12.5px] font-bold transition-colors " +
            (tab === "guide" ? "bg-white text-sky-700 shadow-sm" : "text-slate-500 hover:text-slate-700")
          }
        >
          🏃 페이스 &amp; 코칭 가이드
        </button>
      </div>

      {tab === "schedule" ? (
        <div className="space-y-4" data-testid="my-plan-schedule-wrap">
        <section className="rounded-2xl border border-sky-100 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.05)] sm:p-4" data-testid="my-plan-schedule">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[13.5px] font-extrabold text-slate-900">훈련 달력</h2>
            <div className="inline-flex rounded-lg bg-sky-100/70 p-0.5" role="group" aria-label="달력 보기">
              <button
                type="button"
                data-testid="my-plan-cal-week"
                aria-pressed={calView === "week"}
                onClick={() => setCalView("week")}
                className={
                  "h-7 rounded-md px-2.5 text-[11.5px] font-bold transition " +
                  (calView === "week" ? "bg-white text-sky-700 shadow-sm" : "text-slate-500")
                }
              >
                주간 달력
              </button>
              <button
                type="button"
                data-testid="my-plan-cal-month"
                aria-pressed={calView === "month"}
                onClick={() => setCalView("month")}
                className={
                  "h-7 rounded-md px-2.5 text-[11.5px] font-bold transition " +
                  (calView === "month" ? "bg-white text-sky-700 shadow-sm" : "text-slate-500")
                }
              >
                월간 달력
              </button>
            </div>
          </div>

          {week.coachNote ? (
            <div
              data-testid="my-plan-coach-note"
              className="mt-3 rounded-2xl border border-blue-200 bg-blue-50/70 px-3 py-2.5"
            >
              <p className="text-[11px] font-extrabold text-blue-700">💬 코치님 이번 주 메모 · {week.index}주차</p>
              <p className="mt-0.5 text-[12.5px] leading-relaxed font-semibold break-keep text-slate-800">{week.coachNote}</p>
            </div>
          ) : null}

          {calView === "week" ? (
            <div className="mt-3" data-testid="my-plan-week-view">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  data-testid="my-plan-week-prev"
                  aria-label="이전 주"
                  disabled={week.index <= plan.plan.weeks[0].index}
                  onClick={() => setWeekIndex(Math.max(plan.plan.weeks[0].index, week.index - 1))}
                  className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
                >
                  ← 이전 주
                </button>
                <div className="min-w-0 text-center">
                  <p className="truncate text-[13px] font-extrabold text-slate-900">
                    {week.index}주차 · {week.theme}
                  </p>
                  <p className="truncate text-[10.5px] font-semibold text-slate-500 tabular-nums">
                    {compactDate(week.startDate)}~{compactDate(week.endDate)} · {formatPlanKm(week.totalKm)}
                    {week.isDeload ? " · 디로딩" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="my-plan-week-next"
                  aria-label="다음 주"
                  disabled={week.index >= plan.plan.weeks[plan.plan.weeks.length - 1].index}
                  onClick={() => setWeekIndex(Math.min(plan.plan.weeks[plan.plan.weeks.length - 1].index, week.index + 1))}
                  className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
                >
                  다음 주 →
                </button>
              </div>

              <div className="mt-2 grid grid-cols-7 gap-1" data-testid="my-plan-week-grid">
                {week.days.map((day, i) => (
                  <div key={day.date} className="min-w-0">
                    <p className="mb-1 text-center text-[9.5px] font-bold text-slate-400">{WEEKDAYS_KO[i] ?? day.weekday}</p>
                    <CalendarDayCell
                      day={day}
                      isToday={day.date === today}
                      completed={completedSet.has(day.date)}
                      hasStrength={routinesByDate.has(day.date)}
                      onOpen={openDay}
                    />
                  </div>
                ))}
              </div>
              <p className="mt-2 rounded-xl bg-sky-50 px-3 py-2 text-[11.5px] leading-relaxed text-slate-600">
                {week.focus}
              </p>
            </div>
          ) : (
            <div className="mt-3" data-testid="my-plan-month-view">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  data-testid="my-plan-month-prev"
                  aria-label="이전 달"
                  disabled={monthIdx <= 0}
                  onClick={() => setMonthKey(monthKeys[Math.max(0, monthIdx - 1)] ?? monthKey)}
                  className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
                >
                  ← 이전 달
                </button>
                <p className="text-[13px] font-extrabold text-slate-900 tabular-nums">
                  {Number(monthKey.slice(0, 4))}년 {Number(monthKey.slice(5, 7))}월
                </p>
                <button
                  type="button"
                  data-testid="my-plan-month-next"
                  aria-label="다음 달"
                  disabled={monthIdx < 0 || monthIdx >= monthKeys.length - 1}
                  onClick={() => setMonthKey(monthKeys[Math.min(monthKeys.length - 1, monthIdx + 1)] ?? monthKey)}
                  className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
                >
                  다음 달 →
                </button>
              </div>

              <div className="mt-2 grid grid-cols-7 gap-1">
                {WEEKDAYS_KO.map((w) => (
                  <p key={w} className="text-center text-[9.5px] font-bold text-slate-400">
                    {w}
                  </p>
                ))}
              </div>
              <div className="mt-1 space-y-1" data-testid="my-plan-month-grid">
                {monthGrid.map((cells, ri) => (
                  <div key={ri} className="grid grid-cols-7 gap-1">
                    {cells.map((cell) =>
                      cell.inMonth && cell.day ? (
                        <CalendarDayCell
                          key={cell.dateKey}
                          day={cell.day}
                          compact
                          isToday={cell.dateKey === today}
                          completed={completedSet.has(cell.dateKey)}
                          hasStrength={routinesByDate.has(cell.dateKey)}
                          onOpen={openDay}
                        />
                      ) : cell.inMonth ? (
                        <div
                          key={cell.dateKey}
                          className="flex min-h-[54px] items-start justify-start rounded-lg border border-slate-100 bg-slate-50/40 px-1 py-1 text-[9.5px] font-bold text-slate-300"
                        >
                          {cell.dayOfMonth}
                        </div>
                      ) : (
                        <div key={cell.dateKey} className="min-h-[54px] rounded-lg bg-slate-50/30" aria-hidden="true" />
                      ),
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 범례 */}
          <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] font-semibold text-slate-500">
            {(["easy", "tempo", "threshold", "interval", "long", "race", "rest"] as const).map((k) => (
              <span key={k} className="inline-flex items-center gap-1">
                <span className={`h-2 w-2 rounded-full ${planKindStyle(k).dot}`} />
                {planKindShortLabel(k)}
              </span>
            ))}
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-sky-500" />
              포인트
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="flex h-3 w-3 items-center justify-center rounded-full bg-emerald-500 text-[7px] leading-none font-extrabold text-white">✓</span>
              완료
            </span>
            <span className="inline-flex items-center gap-1">💪 보강 있음</span>
          </div>
          <p className="mt-2 text-[10.5px] leading-relaxed text-slate-400">
            날짜를 누르면 세부 세트 · 근력·보강 루틴 · 코칭 메모를 볼 수 있어요.
          </p>
        </section>

        {/* 주간 컨디션 피드백 — 현재 공개 주차 아래에 노출 */}
        <section
          data-testid="weekly-feedback-card"
          className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 via-white to-blue-50/60 p-3 sm:p-4"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="text-[13.5px] font-extrabold text-slate-900">
              🗣️ {currentWeekNumber}주차 컨디션 피드백
            </h2>
            {initialFeedback?.submittedAt ? (
              <span data-testid="feedback-saved-badge" className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] leading-none font-extrabold text-emerald-700">
                보냈어요 ✓
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-[11px] leading-relaxed font-semibold text-slate-500">
            이번 주 몸 상태를 알려 주면 코치님이 다음 주 훈련을 다듬어 공개해요. 언제든 다시 보낼 수 있어요.
          </p>
          <div className="mt-2.5 grid grid-cols-4 gap-1.5" role="group" aria-label="이번 주 컨디션 선택">
            {MEMBER_CONDITIONS.map((c) => (
              <button
                key={c}
                type="button"
                data-testid={`feedback-cond-${c}`}
                aria-pressed={feedbackCondition === c}
                onClick={() => setFeedbackCondition(c)}
                className={
                  "h-11 rounded-xl border text-[11.5px] font-extrabold transition active:scale-95 " +
                  (feedbackCondition === c
                    ? c === "pain"
                      ? "border-rose-400 bg-rose-50 text-rose-700 ring-2 ring-rose-200"
                      : c === "tired"
                        ? "border-amber-400 bg-amber-50 text-amber-800 ring-2 ring-amber-200"
                        : "border-blue-500 bg-blue-50 text-blue-700 ring-2 ring-blue-200"
                    : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                }
              >
                {MEMBER_CONDITION_LABELS[c]}
              </button>
            ))}
          </div>
          <input
            type="text"
            data-testid="feedback-memo"
            value={feedbackMemo}
            onChange={(e) => setFeedbackMemo(e.target.value)}
            maxLength={300}
            placeholder="한 줄 메모 (예: 무릎이 살짝 뻑뻑해요 / 잘 달렸어요!)"
            className="mt-2 h-10 w-full rounded-xl border border-sky-200 bg-white px-3 text-[12.5px] font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400"
          />
          <button
            type="button"
            data-testid="feedback-submit"
            disabled={!feedbackCondition || feedbackBusy}
            onClick={() => void submitFeedback()}
            className="mt-2 h-11 w-full rounded-xl bg-blue-600 text-[13px] font-extrabold text-white shadow-[0_10px_20px_-12px_rgba(37,99,235,0.9)] transition hover:bg-blue-700 disabled:opacity-50"
          >
            {feedbackBusy ? "보내는 중…" : initialFeedback?.submittedAt ? "피드백 다시 보내기" : "피드백 보내기"}
          </button>
          {feedbackToast ? (
            <p data-testid="feedback-toast" className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11.5px] font-bold text-emerald-700">
              {feedbackToast}
            </p>
          ) : null}
          {feedbackError ? (
            <p data-testid="feedback-error" className="mt-2 text-[11.5px] font-semibold text-rose-600">
              {feedbackError}
            </p>
          ) : null}
        </section>

        {/* 다음 미공개 주차 — 잠금 카드 */}
        {plan.nextLockedWeek ? (
          <section
            data-testid="my-plan-locked-next"
            className="rounded-2xl border border-dashed border-sky-300 bg-sky-50/50 px-4 py-4 text-center"
          >
            <span className="text-[24px]" aria-hidden="true">🔒</span>
            <p className="mt-1 text-[13px] leading-snug font-extrabold break-keep text-slate-800">
              {plan.nextLockedWeek}주차 훈련은 이번 주 컨디션 반영 후 코치님이 공개해요
            </p>
            <p className="mt-1 text-[11px] font-semibold text-slate-500 tabular-nums">
              지금은 {plan.releasedUntilWeek}주차까지 공개 · 남은 {plan.lockedWeeksCount}주차
            </p>
          </section>
        ) : null}
        </div>
      ) : (
        <section
          data-testid="my-plan-guide"
          className="min-w-0 rounded-2xl border border-sky-100 bg-gradient-to-b from-sky-50 via-white to-sky-50/70 p-3 sm:p-4"
        >
          <div className="mb-3 px-1">
            <h2 className="text-[14px] font-extrabold text-slate-900">트레이닝 랩 페이스 &amp; 코칭 가이드</h2>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">
              이 플랜은 목표 기록과 현재 체력(트레이닝 랩 지수 · VDOT®)을 기준으로 계산됐어요. E·M·T·I·R 페이스와 심박 구간을 확인하세요.
            </p>
          </div>
          <PlannerOverview
            plan={plan.plan}
            totalPeriod={{ startDate: plan.startDate, endDate: plan.raceDate, weeksCount: plan.weeks }}
          />
        </section>
      )}

      {/* 날짜 클릭 → 세부 세트·보강·코칭 메모 바텀시트 */}
      {selectedDate && selectedDay ? (
        <div
          className="fixed inset-0 z-[120] flex items-end justify-center bg-slate-900/45 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="훈련 상세"
          data-testid="my-plan-day-sheet-overlay"
          onClick={() => setSelectedDate(null)}
        >
          <div
            data-testid="my-plan-day-sheet"
            className="max-h-[86svh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-4 pb-6 shadow-2xl sm:rounded-3xl sm:p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-blue-600 tabular-nums">
                  {formatPlanDateLong(selectedDay.date)}
                  {selectedWeek ? ` · ${selectedWeek.index}주차 · ${selectedWeek.phaseName}` : ""}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] leading-none font-bold ${planKindStyle(selectedDay.kind).chip}`}
                  >
                    {selectedDay.kindLabel}
                  </span>
                  {selectedDay.isKey && !selectedDay.isRace ? (
                    <span className="rounded-full bg-sky-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">포인트</span>
                  ) : null}
                  {selectedDay.isRace ? (
                    <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">RACE DAY</span>
                  ) : null}
                </div>
                <h3 className="mt-1.5 text-[16px] leading-snug font-extrabold break-keep text-slate-900">{selectedDay.title}</h3>
              </div>
              <button
                type="button"
                data-testid="my-plan-day-sheet-close"
                aria-label="닫기"
                onClick={() => setSelectedDate(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-[15px] font-bold text-slate-500 hover:bg-slate-50"
              >
                ✕
              </button>
            </div>

            {selectedDay.main.length > 0 ? (
              <ul className="mt-3 space-y-1 text-[12.5px] leading-relaxed text-slate-700">
                {selectedDay.main.map((line, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-sky-400" />
                    <span className="min-w-0 break-keep">{line}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="mt-3 flex flex-wrap gap-1.5">
              {selectedDay.kind !== "rest" ? (
                <MetricChip tone="slate">
                  📏 {formatPlanKm(selectedDay.distanceKm)}
                  {selectedDay.durationMin ? ` · ⏱ ${formatPlanDurationLabel(selectedDay.durationMin)}` : ""}
                </MetricChip>
              ) : null}
              {selectedDay.paceText ? <MetricChip>페이스 {selectedDay.paceText}</MetricChip> : null}
              {selectedDay.hrText ? <MetricChip tone="rose">심박 {selectedDay.hrText}</MetricChip> : null}
            </div>

            {selectedRoutine ? (
              <div className="mt-2.5">
                <StrengthRoutineCard
                  routine={selectedRoutine}
                  doneKeys={selectedDoneKeys}
                  onToggleExercise={(key) => toggleStrengthDone(selectedDate, key)}
                  defaultOpen
                />
              </div>
            ) : null}
            {selectedDay.note ? (
              <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[11.5px] leading-relaxed text-slate-600">
                ※ {selectedDay.note}
              </p>
            ) : null}
            {selectedWeek ? (
              <div className="mt-2 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2">
                <p className="text-[10.5px] font-extrabold text-sky-700">이번 주 코칭 메모 · {selectedWeek.theme}</p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-600">{selectedWeek.focus}</p>
                <p className="mt-1 text-[10.5px] font-semibold text-slate-400">
                  주간 거리 {formatPlanKm(selectedWeek.totalKm)} · 체중 가이드 {selectedWeek.weightKg}kg
                </p>
              </div>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="my-plan-sheet-check"
                aria-pressed={selectedDone}
                disabled={savingDate === selectedDate}
                onClick={() => toggleDate(selectedDate)}
                className={
                  "inline-flex h-10 flex-1 items-center justify-center rounded-xl px-4 text-[13px] font-extrabold transition active:scale-95 disabled:opacity-60"
                  + (selectedDone
                    ? " border border-emerald-300 bg-emerald-50 text-emerald-700"
                    : " bg-blue-600 text-white hover:bg-blue-700")
                }
              >
                {savingDate === selectedDate
                  ? "저장 중…"
                  : selectedDone
                    ? "완료 ✓ (다시 누르면 해제)"
                    : "이 날 완료 체크"}
              </button>
              <Link
                href="/home"
                className="inline-flex h-10 items-center justify-center rounded-xl border border-sky-200 bg-white px-3 text-[12px] font-bold text-sky-700 hover:bg-sky-50"
              >
                홈으로
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
