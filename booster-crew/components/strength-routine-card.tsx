"use client";

import { useState } from "react";

import { StrengthPoseGuideModal } from "@/components/strength-pose-guide-modal";
import type { ResolvedRoutineExercise, StrengthRoutine } from "@/lib/training-strength-library";

export function strengthExerciseKey(ex: { exerciseId: string | null; name: string }): string {
  return `${ex.exerciseId ?? "custom"}:${ex.name}`;
}

/**
 * /my-plan — 하루치 「오늘의 근력·보강 루틴」 접기/펼치기 카드
 *  · 첫 화면은 제목 + 소요 시간 + 부위 배지만 (깔끔)
 *  · 펼치면 운동별 세트×횟수·휴식·쉬운 팁 + 완료 체크
 *  · 운동 이름을 누르면 3컷 스톱모션 자세 가이드 모달(빨간 부하 근육 강조 · 힘 들어가는 곳 배지)
 */
export function StrengthRoutineCard({
  routine,
  doneKeys,
  onToggleExercise,
  defaultOpen = false,
  hideHeader = false,
}: {
  routine: StrengthRoutine | null;
  doneKeys: Set<string>;
  onToggleExercise: (key: string) => void;
  defaultOpen?: boolean;
  hideHeader?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen || hideHeader);
  const [guideIndex, setGuideIndex] = useState<number | null>(null);

  if (!routine) return null;
  const exercises = routine.exercises;
  const doneCount = exercises.filter((e) => doneKeys.has(strengthExerciseKey(e))).length;
  const allDone = exercises.length > 0 && doneCount === exercises.length;
  const guide: ResolvedRoutineExercise | null = guideIndex != null ? (exercises[guideIndex] ?? null) : null;

  return (
    <div
      data-testid={`strength-routine-card-${routine.dayDate}`}
      className="rounded-2xl border border-sky-100 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
    >
      {hideHeader ? null : (
        <button
          type="button"
          data-testid={`strength-routine-toggle-${routine.dayDate}`}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[15px]" aria-hidden="true">
            💪
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] leading-none font-extrabold text-blue-600">오늘의 근력·보강</span>
            <span className="mt-1 block truncate text-[12.5px] leading-snug font-extrabold text-slate-900">
              {routine.title}
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-1 text-[10px] font-bold text-slate-500">
              <span className="rounded-full bg-sky-50 px-1.5 py-0.5 leading-none text-sky-700">약 {routine.totalMin}분</span>
              <span className="rounded-full bg-sky-50 px-1.5 py-0.5 leading-none text-sky-700">{routine.phaseLabel} 단계</span>
              {routine.bodyParts.slice(0, 3).map((part) => (
                <span key={part} className="rounded-full bg-slate-100 px-1.5 py-0.5 leading-none text-slate-600">
                  {part}
                </span>
              ))}
              <span className="ml-0.5 tabular-nums text-blue-700">
                완료 {doneCount}/{exercises.length}
              </span>
            </span>
          </span>
          <span className="shrink-0 rounded-lg border border-sky-200 bg-white px-2 py-1 text-[10.5px] font-bold text-sky-700">
            {open ? "접기 ▴" : "펼치기 ▾"}
          </span>
        </button>
      )}

      {open ? (
        <div className="border-t border-sky-50 px-3 pt-2.5 pb-3" data-testid={`strength-routine-body-${routine.dayDate}`}>
          {routine.adjustedLabel ? (
            <p
              data-testid={`strength-adjusted-${routine.dayDate}`}
              className="mb-2 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed font-bold text-amber-800"
            >
              {routine.adjustedLabel}
            </p>
          ) : null}
          <p className="text-[11px] leading-relaxed font-semibold text-slate-500">{routine.summary}</p>

          <ul className="mt-2 space-y-1.5">
            {exercises.map((ex, i) => {
              const key = strengthExerciseKey(ex);
              const done = doneKeys.has(key);
              return (
                <li
                  key={`${key}-${i}`}
                  className={
                    "flex items-start gap-2 rounded-xl border px-2 py-2 transition " +
                    (done ? "border-emerald-200 bg-emerald-50/60" : "border-sky-100 bg-sky-50/30")
                  }
                >
                  <button
                    type="button"
                    data-testid={`strength-exercise-${routine.dayDate}-${i}`}
                    onClick={() => setGuideIndex(i)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block text-[12.5px] leading-snug font-extrabold break-keep text-slate-900">
                      {ex.name}
                      <span className="ml-1 text-[10px] font-bold text-blue-600">자세 보기 ›</span>
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[10.5px] font-bold text-slate-600 tabular-nums">
                      <span className="rounded-md bg-white px-1.5 py-0.5 leading-none">{ex.sets}세트 × {ex.reps}</span>
                      <span className="rounded-md bg-white px-1.5 py-0.5 leading-none">휴식 {ex.restSec}초</span>
                      <span className="rounded-md bg-white px-1.5 py-0.5 leading-none text-slate-500">{ex.bodyPart}</span>
                    </span>
                    {ex.tip ? (
                      <span className="mt-1 block rounded-lg bg-blue-50 px-2 py-1 text-[10.5px] leading-relaxed font-semibold text-blue-800">
                        💬 {ex.tip}
                      </span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    data-testid={`strength-exercise-check-${routine.dayDate}-${i}`}
                    aria-pressed={done}
                    aria-label={`${ex.shortName} 완료 체크`}
                    onClick={() => onToggleExercise(key)}
                    className={
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-[12px] font-extrabold transition " +
                      (done
                        ? "border-emerald-400 bg-emerald-500 text-white"
                        : "border-sky-200 bg-white text-slate-400 hover:bg-sky-50")
                    }
                  >
                    ✓
                  </button>
                </li>
              );
            })}
          </ul>

          <button
            type="button"
            data-testid={`strength-routine-all-${routine.dayDate}`}
            aria-pressed={allDone}
            onClick={() => {
              for (const ex of exercises) {
                const key = strengthExerciseKey(ex);
                if (allDone ? doneKeys.has(key) : !doneKeys.has(key)) onToggleExercise(key);
              }
            }}
            className={
              "mt-2 flex h-9 w-full items-center justify-center rounded-xl text-[12px] font-extrabold transition " +
              (allDone
                ? "border border-emerald-300 bg-emerald-50 text-emerald-700"
                : "border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100")
            }
          >
            {allDone ? "보강 완료 ✓ (다시 누르면 해제)" : "보강 완료 체크"}
          </button>
          <p className="mt-1.5 text-[10px] leading-relaxed text-slate-400">
            운동 이름을 누르면 몇 컷으로 나뉜 자세 가이드가 재생돼요. 빨간 부위가 그 자세에서 힘이 들어가는 곳이에요.
          </p>
        </div>
      ) : null}

      {guide ? (
        <StrengthPoseGuideModal
          exercise={guide}
          done={doneKeys.has(strengthExerciseKey(guide))}
          onToggleDone={() => onToggleExercise(strengthExerciseKey(guide))}
          onClose={() => setGuideIndex(null)}
        />
      ) : null}
    </div>
  );
}
