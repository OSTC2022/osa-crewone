"use client";

import { useMemo, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { StrengthPoseGuideModal } from "@/components/strength-pose-guide-modal";
import { formatMessage } from "@/lib/i18n/messages";
import {
  applyStrengthGuideOverride,
  type StrengthGuideOverride,
  type StrengthGuideOverrides,
} from "@/lib/strength-guide-overrides";
import type { StrengthMotionOverrides } from "@/lib/strength-motion-overrides";
import type { MotionClip } from "@/lib/strength-motion-types";
import {
  SORE_PART_OPTIONS,
  type ResolvedRoutineExercise,
  type SorePartKey,
  type StrengthRoutine,
} from "@/lib/training-strength-library";

export function strengthExerciseKey(ex: { exerciseId: string | null; name: string }): string {
  return `${ex.exerciseId ?? "custom"}:${ex.name}`;
}

/** 루틴이 없을 때 useMemo 의존성을 안정적으로 유지하기 위한 빈 목록 */
const NO_EXERCISES: ResolvedRoutineExercise[] = [];

function DumbbellGlyph({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path d="M6.5 9v6M4 10.5v3M17.5 9v6M20 10.5v3M6.5 12h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function LeafGlyph({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path d="M5 19c0-7 4.5-12 14-14 0 9-4 14-11 14H5Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M5 19c2.5-4 5.5-6.5 9-8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/**
 * /my-plan — 하루치 「오늘의 근력·보강」 접기/펼치기 카드
 *  · 첫 화면은 제목 + 소요 시간 + 부위 배지 + 완료 N/M (깔끔)
 *  · 펼치면: 왜 오늘 이 루틴인지 1줄 · 뻐근한 부위 1탭 칩 · 참고 웨이트 가이드 1줄 ·
 *    운동별 썸네일 일러스트 + 세트×횟수·휴식·팁 + 완료 체크 · 이럴 땐 건너뛰세요 1줄
 *  · 운동 이름/썸네일을 누르면 3컷 스톱모션 자세 가이드 모달(파란 부하 근육 강조)
 */
export function StrengthRoutineCard({
  routine,
  doneKeys,
  onToggleExercise,
  defaultOpen = false,
  hideHeader = false,
  coachMemo = null,
  soreParts = [],
  onToggleSorePart = null,
  onClearSoreParts = null,
  onRemoveExercise = null,
  guideOverrides,
  onGuideOverrideChange,
  motionOverrides,
  onMotionOverrideChange,
  canEditGuide = false,
}: {
  routine: StrengthRoutine | null;
  doneKeys: Set<string>;
  onToggleExercise: (key: string) => void;
  defaultOpen?: boolean;
  hideHeader?: boolean;
  /** 플래너의 자유 텍스트 근력 가이드 (참고 웨이트 가이드 1줄 접기) */
  coachMemo?: string | null;
  /** 회원이 고른 오늘 뻐근한 부위 */
  soreParts?: SorePartKey[];
  onToggleSorePart?: ((key: SorePartKey) => void) | null;
  onClearSoreParts?: (() => void) | null;
  /** 보강운동 불러오기로 추가된 운동 — 루틴에서 빼기(제거 × 버튼) */
  onRemoveExercise?: ((ex: ResolvedRoutineExercise) => void) | null;
  /** 관리자가 저장한 자세 가이드 글 수정값 — 목록·모달에 덮어씌워 보여 준다 (운동 id 별) */
  guideOverrides?: StrengthGuideOverrides;
  /** 관리자 편집 시트에서 저장·되돌리기 성공 → 부모(/my-plan) 상태 갱신 */
  onGuideOverrideChange?: (exerciseId: string, override: StrengthGuideOverride | null) => void;
  /** 저장된 3D 모션(관리자 스튜디오 저장본) — 있으면 그 운동 모달이 3D 모션을 먼저 보여 준다 */
  motionOverrides?: StrengthMotionOverrides;
  /** 모달에서 3D 모션 해제 성공 → 부모(/my-plan) 상태 갱신 */
  onMotionOverrideChange?: (exerciseId: string, clip: MotionClip | null) => void;
  /** 플랫폼 관리자만 — 자세 가이드 모달 「✏️ 글 수정」 버튼 */
  canEditGuide?: boolean;
}) {
  const { m } = useI18n();
  const st = m.strength;
  const [open, setOpen] = useState(defaultOpen || hideHeader);
  const [guideIndex, setGuideIndex] = useState<number | null>(null);
  const [memoOpen, setMemoOpen] = useState(false);
  // 루틴 원본 운동 목록 — 완료 체크 키(strengthExerciseKey)는 기본 이름 기준으로 유지한다(수정 이름이 바뀌어도 체크 유지)
  const baseExercises = useMemo(() => routine?.exercises ?? NO_EXERCISES, [routine]);
  // 화면 표시용 — 관리자가 고친 자세 가이드 문구(제목·배지·설명)를 덮어쓴 목록
  const exercises = useMemo(
    () =>
      baseExercises.map((ex) =>
        applyStrengthGuideOverride(ex, ex.exerciseId ? (guideOverrides?.[ex.exerciseId] ?? null) : null),
      ),
    [baseExercises, guideOverrides],
  );

  if (!routine) return null;
  const doneCount = baseExercises.filter((e) => doneKeys.has(strengthExerciseKey(e))).length;
  const allDone = exercises.length > 0 && doneCount === exercises.length;
  const isRecovery = routine.kind === "recovery";
  // 자세 가이드 모달 — 이 루틴의 운동 목록을 카드로 넘길 수 있다 (가이드를 연 운동이 현재 위치)
  const guideOpen = guideIndex != null && guideIndex >= 0 && guideIndex < exercises.length;
  const memoText = coachMemo ? coachMemo.replace(/^근력\s*[:·]\s*/, "").trim() : "";
  const soreActive = new Set(soreParts);
  const hasSoreSelection = soreParts.length > 0;

  function pickSore(key: SorePartKey) {
    if (!onToggleSorePart) return;
    onToggleSorePart(key);
  }

  return (
    <div
      data-testid={`strength-routine-card-${routine.dayDate}`}
      data-routine-kind={isRecovery ? "recovery" : "strength"}
      data-combo={routine.comboKey ?? ""}
      className={
        "overflow-hidden rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] " +
        (isRecovery ? "border-emerald-100" : "border-sky-100")
      }
    >
      {hideHeader ? null : (
        <button
          type="button"
          data-testid={`strength-routine-toggle-${routine.dayDate}`}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left"
        >
          <span
            className={
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl " +
              (isRecovery ? "bg-emerald-50 text-emerald-600" : "bg-blue-600 text-white")
            }
            aria-hidden="true"
          >
            {isRecovery ? <LeafGlyph className="h-5 w-5" /> : <DumbbellGlyph className="h-5 w-5" />}
          </span>
          <span className="min-w-0 flex-1">
            <span
              className={
                "block text-[10px] leading-none font-extrabold " + (isRecovery ? "text-emerald-700" : "text-blue-600")
              }
            >
              {isRecovery
                ? st.recoveryTitle
                : formatMessage(st.todayTitle, {
                    min: routine.totalMin,
                    done: doneCount,
                    total: exercises.length,
                  })}
            </span>
            <span className="mt-1 block truncate text-[12.5px] leading-snug font-extrabold text-slate-900">
              {routine.title}
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-1 text-[10px] font-bold text-slate-500">
              {isRecovery ? (
                <>
                  <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 leading-none text-emerald-700">
                    {formatMessage(st.approxMin, { min: routine.totalMin })}
                  </span>
                  <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 leading-none text-emerald-700">
                    {formatMessage(st.doneCount, { done: doneCount, total: exercises.length })}
                  </span>
                </>
              ) : (
                <>
                  <span className="rounded-full bg-sky-50 px-1.5 py-0.5 leading-none text-sky-700">
                    {formatMessage(st.approxMin, { min: routine.totalMin })}
                  </span>
                  <span className="rounded-full bg-sky-50 px-1.5 py-0.5 leading-none text-sky-700">
                    {formatMessage(st.phaseStep, { phase: routine.phaseLabel })}
                  </span>
                </>
              )}
              {routine.bodyParts.slice(0, 3).map((part) => (
                <span key={part} className="rounded-full bg-slate-100 px-1.5 py-0.5 leading-none text-slate-600">
                  {part}
                </span>
              ))}
            </span>
          </span>
          <span className="shrink-0 rounded-lg border border-sky-200 bg-white px-2 py-1 text-[10.5px] font-bold text-sky-700">
            {open ? st.collapse : st.expand}
          </span>
        </button>
      )}

      {open ? (
        <div
          className={"border-t px-3 pt-2.5 pb-3 " + (isRecovery ? "border-emerald-50" : "border-sky-50")}
          data-testid={`strength-routine-body-${routine.dayDate}`}
        >
          {/* 왜 오늘 이 루틴인지 — 초점 1줄 + 피로 반영 이유 1줄 */}
          {routine.focusLabel ? (
            <p
              data-testid={`strength-focus-${routine.dayDate}`}
              className="rounded-xl border border-blue-100 bg-blue-50/70 px-2.5 py-1.5 text-[11px] leading-snug font-bold break-keep text-blue-800"
            >
              {routine.focusLabel}
            </p>
          ) : null}
          {routine.whyLine ? (
            <p
              data-testid={`strength-why-${routine.dayDate}`}
              className="mt-1 rounded-xl bg-sky-50/80 px-2.5 py-1.5 text-[10.5px] leading-snug font-semibold break-keep text-slate-600"
            >
              ↳ {routine.whyLine}
            </p>
          ) : null}

          {routine.adjustedLabel ? (
            <p
              data-testid={`strength-adjusted-${routine.dayDate}`}
              className="mt-1.5 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed font-bold text-amber-800"
            >
              {routine.adjustedLabel}
            </p>
          ) : null}

          {/* 뻐근한 부위 1탭 칩 — 선택 즉시 루틴이 교체된다 */}
          {onToggleSorePart ? (
            <div className="mt-2" data-testid={`sore-parts-${routine.dayDate}`}>
              <p className="text-[10px] leading-none font-extrabold text-slate-500">{st.soreLabel}</p>
              <div className="mt-1 flex flex-wrap gap-1 pb-0.5">
                <button
                  type="button"
                  data-testid={`sore-chip-${routine.dayDate}-auto`}
                  aria-pressed={!hasSoreSelection}
                  onClick={() => onClearSoreParts?.()}
                  className={
                    "h-6 shrink-0 rounded-full border px-1.5 text-[10px] font-extrabold whitespace-nowrap transition " +
                    (!hasSoreSelection
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50")
                  }
                >
                  {st.soreOk}
                </button>
                {SORE_PART_OPTIONS.map((opt) => {
                  const active = soreActive.has(opt.key);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      data-testid={`sore-chip-${routine.dayDate}-${opt.key}`}
                      aria-pressed={active}
                      onClick={() => pickSore(opt.key)}
                      className={
                        "h-6 shrink-0 rounded-full border px-1.5 text-[10px] font-extrabold whitespace-nowrap transition " +
                        (active
                          ? opt.key === "sore_all"
                            ? "border-emerald-600 bg-emerald-600 text-white"
                            : "border-blue-600 bg-blue-600 text-white"
                          : opt.key === "sore_all"
                            ? "border-emerald-200 bg-emerald-50/60 text-emerald-700 hover:bg-emerald-50"
                            : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* 참고 웨이트 가이드 — 플래너 자유 텍스트 1줄 접기 (루틴과 혼선 없게 구분) */}
          {memoText ? (
            <div data-testid={`coach-memo-${routine.dayDate}`} className="mt-2 rounded-xl border border-slate-200 bg-slate-50/80">
              <button
                type="button"
                data-testid={`coach-memo-toggle-${routine.dayDate}`}
                aria-expanded={memoOpen}
                onClick={() => setMemoOpen((v) => !v)}
                className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left"
              >
                <span className="shrink-0 rounded-md bg-white px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold text-slate-600 ring-1 ring-slate-200">
                  {st.weightGuide}
                </span>
                <span
                  className={
                    "min-w-0 flex-1 text-[10.5px] leading-snug font-semibold text-slate-500 " +
                    (memoOpen ? "break-keep" : "truncate")
                  }
                >
                  {memoText}
                </span>
                <span className="shrink-0 text-[10px] font-bold text-slate-500">{memoOpen ? st.collapse : st.expand}</span>
              </button>
            </div>
          ) : null}

          {routine.summary && routine.summary !== routine.focusLabel ? (
            <p className="mt-2 text-[11px] leading-relaxed font-semibold text-slate-500">{routine.summary}</p>
          ) : null}

          <ul className="mt-2 space-y-1.5">
            {exercises.map((ex, i) => {
              // 완료 체크 키는 수정 전 기본 이름 기준 — 관리자가 제목을 고쳐도 기존 체크가 유지된다
              const key = strengthExerciseKey(baseExercises[i] ?? ex);
              const done = doneKeys.has(key);
              return (
                <li
                  key={`${key}-${i}`}
                  data-testid={`strength-exercise-item-${routine.dayDate}-${i}`}
                  className={
                    "flex items-center gap-2 rounded-xl border p-1.5 transition " +
                    (done ? "border-emerald-200 bg-emerald-50/60" : "border-sky-100 bg-sky-50/30")
                  }
                >
                  <button
                    type="button"
                    data-testid={`strength-exercise-thumb-${routine.dayDate}-${i}`}
                    aria-label={formatMessage(st.viewFormAria, { name: ex.shortName })}
                    onClick={() => setGuideIndex(i)}
                    className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-sky-100 bg-white"
                  >
                    {ex.videoUrl && ex.videoPosterUrl ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={ex.videoPosterUrl}
                          alt={formatMessage(st.posterAlt, { name: ex.shortName })}
                          loading="lazy"
                          decoding="async"
                          draggable={false}
                          className="h-full w-full bg-white object-contain"
                        />
                        <span
                          data-testid={`strength-exercise-video-badge-${routine.dayDate}-${i}`}
                          className="absolute bottom-0.5 left-0.5 rounded-md bg-blue-600/90 px-1 py-0.5 text-[8px] leading-none font-extrabold text-white"
                        >
                          {st.videoBadge}
                        </span>
                      </>
                    ) : ex.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={ex.imageUrl}
                        alt={formatMessage(st.formAlt, { name: ex.shortName })}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-[10px] font-bold text-slate-400">
                        {st.coachBadge}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    data-testid={`strength-exercise-${routine.dayDate}-${i}`}
                    onClick={() => setGuideIndex(i)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block text-[12.5px] leading-snug font-extrabold break-keep text-slate-900">
                      {ex.name}
                      <span className="ml-1 text-[10px] font-bold text-blue-600">{st.viewForm}</span>
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[10.5px] font-bold text-slate-600 tabular-nums">
                      <span className="rounded-md bg-white px-1.5 py-0.5 leading-none">
                        {formatMessage(st.setsReps, { sets: ex.sets, reps: ex.reps })}
                      </span>
                      <span className="rounded-md bg-white px-1.5 py-0.5 leading-none">
                        {formatMessage(st.restLine, { sec: ex.restSec })}
                      </span>
                      <span className="rounded-md bg-white px-1.5 py-0.5 leading-none text-slate-500">{ex.bodyPart}</span>
                      {ex.imported ? (
                        <span className="rounded-md bg-blue-50 px-1.5 py-0.5 leading-none text-blue-700">{st.importedBadge}</span>
                      ) : null}
                    </span>
                    {ex.tip ? (
                      <span className="mt-1 block rounded-lg bg-blue-50 px-2 py-1 text-[10.5px] leading-relaxed font-semibold text-blue-800">
                        💬 {ex.tip}
                      </span>
                    ) : null}
                  </button>
                  {ex.imported && onRemoveExercise ? (
                    <button
                      type="button"
                      data-testid={`strength-exercise-remove-${routine.dayDate}-${i}`}
                      aria-label={formatMessage(st.removeAria, { name: ex.shortName })}
                      title={st.removeTitle}
                      onClick={() => onRemoveExercise(ex)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-[15px] leading-none font-bold text-slate-400 transition hover:bg-rose-50 hover:text-rose-500"
                    >
                      ×
                    </button>
                  ) : null}
                  <button
                    type="button"
                    data-testid={`strength-exercise-check-${routine.dayDate}-${i}`}
                    aria-pressed={done}
                    aria-label={formatMessage(st.doneAria, { name: ex.shortName })}
                    onClick={() => onToggleExercise(key)}
                    className={
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-[13px] font-extrabold transition " +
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

          {/* 개인차·부상 예방 변수 1줄 */}
          {routine.caution ? (
            <p
              data-testid={`strength-caution-${routine.dayDate}`}
              className="mt-2 rounded-xl border border-amber-100 bg-amber-50/60 px-2.5 py-1.5 text-[10.5px] leading-relaxed font-semibold break-keep text-amber-900"
            >
              <b className="font-extrabold">{st.cautionTitle}</b> · {routine.caution}
            </p>
          ) : null}

          <button
            type="button"
            data-testid={`strength-routine-all-${routine.dayDate}`}
            aria-pressed={allDone}
            onClick={() => {
              for (const ex of baseExercises) {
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
            {allDone ? st.allDone : isRecovery ? st.recoveryDone : st.doneBtn}
          </button>
          <p className="mt-1.5 text-[10px] leading-relaxed text-slate-400">
            {st.footer}
          </p>
        </div>
      ) : null}

      {guideOpen ? (
        <StrengthPoseGuideModal
          exercises={exercises}
          index={guideIndex ?? 0}
          onIndexChange={setGuideIndex}
          isDone={(ex) => {
            // 모달은 넘겨준 exercises 배열의 항목을 그대로 돌려준다 — 같은 순번의 기본 운동으로 체크 키를 만든다
            const i = exercises.indexOf(ex as unknown as ResolvedRoutineExercise);
            const base = i >= 0 ? baseExercises[i] : null;
            return doneKeys.has(base ? strengthExerciseKey(base) : strengthExerciseKey({ exerciseId: ex.exerciseId, name: ex.name }));
          }}
          onToggleDone={(ex) => {
            const i = exercises.indexOf(ex as unknown as ResolvedRoutineExercise);
            const base = i >= 0 ? baseExercises[i] : null;
            onToggleExercise(base ? strengthExerciseKey(base) : strengthExerciseKey({ exerciseId: ex.exerciseId, name: ex.name }));
          }}
          onClose={() => setGuideIndex(null)}
          canEditGuide={canEditGuide}
          guideOverrides={guideOverrides}
          motionOverrides={motionOverrides}
          onGuideOverrideChange={onGuideOverrideChange}
          onMotionOverrideChange={onMotionOverrideChange}
        />
      ) : null}
    </div>
  );
}
