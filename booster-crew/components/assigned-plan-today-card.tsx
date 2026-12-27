"use client";

import Link from "next/link";
import { useState } from "react";

import { planKindStyle } from "@/components/assigned-plan-kind";
import {
  formatPlanDateLabel,
  formatPlanDurationLabel,
  formatPlanKm,
  type TodayPlanCardModel,
} from "@/lib/assigned-training-plans";

/**
 * 홈(/home) · 내 기록(/me) — 활성 배정 플랜이 있는 회원에게만 렌더되는 라이트 블루 「오늘의 훈련 · D-XX」 컴팩트 카드.
 *  · 부모(서버)가 buildTodayPlanCardModel() 로 노출 자격을 판정하고, null 이면 이 컴포넌트 자체를 렌더하지 않는다(DOM 0 노출).
 *  · 완료 체크 버튼 → POST /api/training-plans/me/check { date: 오늘 } 토글(낙관적 반영, 실패 시 롤백).
 */
export function AssignedPlanTodayCard({
  model,
  variant = "home",
}: {
  model: TodayPlanCardModel;
  variant?: "home" | "me";
}) {
  // 서버 모델을 기준으로 로컬 낙관적 상태를 얹는다 — 서버 모델이 새로 내려오면(router.refresh 등) 자동으로 최신값 사용
  const baseKey = `${model.planId}|${model.today}|${model.completedToday}|${model.progress.done}|${model.progress.total}`;
  const [override, setOverride] = useState<{ baseKey: string; completed: boolean; progress: TodayPlanCardModel["progress"] } | null>(
    null,
  );
  const completed = override && override.baseKey === baseKey ? override.completed : model.completedToday;
  const progress = override && override.baseKey === baseKey ? override.progress : model.progress;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggleToday() {
    if (busy) return;
    const prev = override && override.baseKey === baseKey ? override : { baseKey, completed: model.completedToday, progress: model.progress };
    const nextCompleted = !prev.completed;
    const nextDone = Math.max(0, Math.min(prev.progress.total, prev.progress.done + (nextCompleted ? 1 : -1)));
    const nextProgress = {
      done: nextDone,
      total: prev.progress.total,
      percent: prev.progress.total > 0 ? Math.min(100, Math.round((nextDone / prev.progress.total) * 100)) : 0,
    };
    setOverride({ baseKey, completed: nextCompleted, progress: nextProgress });
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/training-plans/me/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: model.today }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        completed?: boolean;
        progress?: TodayPlanCardModel["progress"];
      };
      if (!res.ok || data.ok !== true) {
        throw new Error(data.error || "완료 체크를 저장하지 못했습니다.");
      }
      setOverride({
        baseKey,
        completed: typeof data.completed === "boolean" ? data.completed : nextCompleted,
        progress: data.progress ?? nextProgress,
      });
    } catch (err) {
      setOverride(prev === override ? null : prev);
      setError(err instanceof Error ? err.message : "완료 체크를 저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const day = model.todayDay;
  const kind = day ? planKindStyle(day.kind) : null;

  return (
    <section
      data-testid="today-plan-card"
      data-variant={variant}
      className="relative overflow-hidden rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 via-white to-blue-50/80 p-3.5 shadow-[0_10px_26px_-20px_rgba(37,99,235,0.6)] sm:p-4"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-white">
          📋 오늘의 훈련
        </span>
        <span className="text-[10.5px] font-bold text-slate-400">{formatPlanDateLabel(model.today)}</span>
        <span
          data-testid="today-plan-dday"
          className="rounded-full border border-blue-200 bg-white px-2.5 py-1 text-[11px] leading-none font-extrabold text-blue-700"
        >
          {model.phase === "upcoming" ? `시작 ${model.startDdayLabel}` : model.ddayLabel}
        </span>
        <Link
          href="/my-plan"
          data-testid="today-plan-more"
          className="ml-auto inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-sky-200 bg-white px-2 text-[11.5px] font-extrabold text-sky-700 hover:bg-sky-50"
        >
          전체 스케줄 <span aria-hidden="true">›</span>
        </Link>
      </div>

      <p className="mt-1.5 truncate text-[11.5px] font-bold text-slate-500">{model.title}</p>
      {model.coachNote ? (
        <p
          data-testid="today-plan-coach-note"
          className="mt-1.5 rounded-xl border border-blue-100 bg-blue-50/70 px-2.5 py-1.5 text-[11.5px] leading-relaxed font-semibold text-blue-800"
        >
          💬 코치님 메모 · {model.coachNote}
        </p>
      ) : null}

      {model.phase === "upcoming" ? (
        <div className="mt-2">
          <p className="text-[14px] leading-snug font-extrabold text-slate-900">
            {formatPlanDateLabel(model.startDate)} 훈련 시작 · {model.startDdayLabel}
          </p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">
            대회일 {formatPlanDateLabel(model.raceDate)} · {model.weeks}주 플랜이 배정되어 있어요. 전체 스케줄에서 미리 확인해 보세요.
          </p>
        </div>
      ) : model.lockedToday ? (
        <div data-testid="today-plan-locked" className="mt-2 rounded-xl border border-dashed border-sky-300 bg-white/80 px-3 py-2.5">
          <p className="text-[12.5px] leading-snug font-extrabold break-keep text-slate-800">
            🔒 {model.nextLockedWeek}주차 훈련은 이번 주 컨디션 반영 후 코치님이 공개해요
          </p>
          <p className="mt-1 text-[11px] font-semibold text-slate-500">
            지금은 {model.releasedUntilWeek}주차까지 공개 · 내 플랜에서 이번 주 피드백을 남겨 주세요.
          </p>
        </div>
      ) : day ? (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] leading-none font-bold ${kind?.chip ?? ""}`}
            >
              {day.kindLabel}
            </span>
            {day.isKey && !day.isRace ? (
              <span className="rounded-full bg-sky-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">
                포인트
              </span>
            ) : null}
            {day.isRace ? (
              <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">
                RACE DAY
              </span>
            ) : null}
            <h3 className="min-w-0 flex-1 basis-full break-keep text-[14.5px] leading-snug font-extrabold text-slate-900 sm:basis-auto">
              {day.title}
            </h3>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1 rounded-lg border border-sky-100 bg-white px-2 py-1 text-slate-800">
              📏 {formatPlanKm(day.distanceKm)}
              {day.durationMin ? ` · ⏱ ${formatPlanDurationLabel(day.durationMin)}` : ""}
            </span>
            {day.paceText ? (
              <span className="rounded-lg border border-sky-100 bg-sky-50 px-2 py-1 text-sky-800">
                페이스 {day.paceText}
              </span>
            ) : null}
            {day.hrText ? (
              <span className="rounded-lg border border-rose-100 bg-rose-50 px-2 py-1 text-rose-700">
                심박 {day.hrText}
              </span>
            ) : null}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="today-plan-check"
              aria-pressed={completed}
              disabled={busy}
              onClick={toggleToday}
              className={
                "inline-flex h-9 items-center justify-center rounded-xl px-3.5 text-[12.5px] font-extrabold transition active:scale-95 disabled:opacity-60 " +
                (completed
                  ? "border border-emerald-300 bg-emerald-50 text-emerald-700"
                  : "bg-blue-600 text-white shadow-[0_8px_18px_-10px_rgba(37,99,235,0.9)] hover:bg-blue-700")
              }
            >
              {busy ? "저장 중…" : completed ? "완료 ✓" : "완료 체크"}
            </button>
            <span data-testid="today-plan-progress" className="text-[11px] font-semibold text-slate-500">
              진행 {progress.done}/{progress.total}일 · {progress.percent}%
            </span>
          </div>
          {error ? (
            <p data-testid="today-plan-error" className="mt-1.5 text-[11px] font-semibold text-rose-600">
              {error}
            </p>
          ) : null}
        </>
      ) : (
        <p className="mt-2 text-[12.5px] leading-relaxed font-semibold text-slate-600">
          오늘은 이 플랜의 스케줄 날짜가 아니에요. 전체 스케줄에서 다음 훈련을 확인해 보세요.
        </p>
      )}
    </section>
  );
}
