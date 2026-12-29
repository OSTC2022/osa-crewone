"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { StrengthFrame, StrengthLoadLevel } from "@/lib/training-strength-library";

export type StrengthPoseGuideExercise = {
  name: string;
  shortName: string;
  bodyPart: string;
  targetMuscleLabel: string;
  equipment: string;
  howTo: string[];
  checkpoint: string;
  mistake: string;
  homeAlternative: string;
  frames: StrengthFrame[];
  /** 1차 배치 실사 루프 영상 — 있으면 모달에서 즉시 무한 루프 재생, 없으면 일러스트 폴백 */
  videoUrl?: string | null;
  videoPosterUrl?: string | null;
  sets: number;
  reps: string;
  restSec: number;
  tip?: string | null;
  isCustom?: boolean;
};

const LOAD_LEVEL_SHORT: Record<StrengthLoadLevel, string> = {
  low: "준비 · 살짝 힘",
  peak: "최대 부하",
  hold: "유지",
};

const STOP_MOTION_MS = 800;

/**
 * 자세 가이드 — GIF형 스톱모션(3컷 딱딱 끊어지는 컷 교체)
 *  · 슬라이드·crossfade 없음: 같은 자리·같은 크기에서 display 로 즉시 전환
 *  · 약 0.8초 간격으로 1 → 2 → 3 → 2 → 1 반복 (2컷이면 1 → 2 반복)
 *  · 컨트롤: 상단 현재 컷 배지 + 하단 재생/일시정지 · 컷 번호 버튼만
 *  · prefers-reduced-motion 이면 자동재생 OFF — 컷 버튼으로만 즉시 전환
 */
export function StrengthPoseGuideModal({
  exercise,
  done = false,
  onToggleDone,
  onClose,
  onAddToRoutine,
  addedToRoutine = false,
  addToRoutineLabel,
}: {
  exercise: StrengthPoseGuideExercise;
  done?: boolean;
  onToggleDone?: () => void;
  onClose: () => void;
  /** 보강운동 영상 보관함·불러오기 — 「루틴에 담기」 버튼 */
  onAddToRoutine?: () => void;
  /** 이미 그 날 루틴에 담김 — 버튼을 담김 ✓ 로 표시 */
  addedToRoutine?: boolean;
  /** 담기 버튼 라벨 (기본: + 오늘 루틴에 담기) */
  addToRoutineLabel?: string;
}) {
  const frames = exercise.frames ?? [];
  const seq = useMemo(() => {
    const n = frames.length;
    if (n <= 1) return [0];
    if (n === 2) return [0, 1];
    // 1 → 2 → 3 → 2 → 1 …
    return [0, 1, 2, 1];
  }, [frames.length]);

  const [seqPos, setSeqPos] = useState(0);
  // 모션 감소 설정 존중 — 초기값에서 바로 반영하고, 설정 변경만 구독한다
  const prefersReduced = () => {
    try {
      return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      return false;
    }
  };
  const [reducedMotion, setReducedMotion] = useState<boolean>(prefersReduced);
  const [playing, setPlaying] = useState<boolean>(() => !prefersReduced());
  const timerRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // 영상 로드 실패 시 기존 일러스트 스톱모션으로 조용히 폴백 (에러·깜빡임 0)
  const [videoFailed, setVideoFailed] = useState(false);
  const showVideo = Boolean(exercise.videoUrl) && !videoFailed;

  useEffect(() => {
    try {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      const onChange = (e: MediaQueryListEvent) => {
        setReducedMotion(e.matches);
        if (e.matches) setPlaying(false);
      };
      mq.addEventListener?.("change", onChange);
      return () => {
        mq.removeEventListener?.("change", onChange);
      };
    } catch {
      return undefined;
    }
  }, []);

  // 실사 영상 재생/일시정지 동기화 — 모달을 열면 즉시 자동 재생(무한 루프)
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !showVideo) return;
    if (playing) {
      v.play().catch(() => {
        // 자동재생 차단·코덱 미지원 환경에서는 포스터만 보여 준다
      });
    } else {
      v.pause();
    }
  }, [playing, showVideo]);

  // 배경 스크롤 잠금 + ESC 닫기
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // 스톱모션 타이머 — 컷을 딱딱 끊어 교체
  useEffect(() => {
    if (!playing || seq.length <= 1) return;
    timerRef.current = window.setInterval(() => {
      setSeqPos((p) => (p + 1) % seq.length);
    }, STOP_MOTION_MS);
    return () => {
      if (timerRef.current != null) window.clearInterval(timerRef.current);
      timerRef.current = null;
    };
  }, [playing, seq.length]);

  const activeIndex = seq[Math.min(seqPos, seq.length - 1)] ?? 0;
  const activeFrame = frames[activeIndex] ?? null;

  function goToFrame(i: number) {
    // 탭으로 넘기면 그 컷이 속한 순간으로 이동(재생 중이면 거기서 이어서)
    const pos = seq.indexOf(i);
    setSeqPos(pos >= 0 ? pos : 0);
  }

  const shortLabel = activeFrame ? activeFrame.label.replace(/^\d+\.\s*/, "") : "";
  const total = frames.length;
  const videoLoadLevel: StrengthLoadLevel =
    frames.find((f) => f.loadLevel === "peak")?.loadLevel ?? frames[0]?.loadLevel ?? "low";
  const badgeLoadLevel: StrengthLoadLevel = showVideo ? videoLoadLevel : (activeFrame?.loadLevel ?? "low");

  return (
    <div
      data-testid="pose-guide-overlay"
      className="fixed inset-0 z-[190] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${exercise.shortName} 자세 가이드`}
      onClick={onClose}
    >
      <div
        data-testid="pose-guide-modal"
        className="flex max-h-[92svh] w-full max-w-lg flex-col overflow-y-auto rounded-t-3xl bg-white p-4 pb-6 shadow-2xl sm:rounded-3xl sm:p-5 [&>*]:shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] leading-none font-extrabold text-white">
                자세 가이드
              </span>
              {showVideo ? (
                <span
                  data-testid="pose-video-badge"
                  className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] leading-none font-extrabold text-blue-700"
                >
                  🎬 실사 영상 · 5초 무한 반복
                </span>
              ) : (
                <span
                  data-testid="pose-frame-badge"
                  className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10.5px] leading-none font-extrabold text-sky-700 tabular-nums"
                >
                  {total > 0 ? `${activeIndex + 1}/${total} · ${shortLabel}` : "안내"}
                </span>
              )}
            </div>
            <h3 className="mt-1.5 text-[16px] leading-snug font-extrabold break-keep text-slate-900">{exercise.name}</h3>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold">
              <span className="rounded-full bg-sky-100 px-2 py-0.5 leading-none text-sky-700">{exercise.bodyPart}</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 leading-none text-slate-600">🕒 {exercise.sets}세트 × {exercise.reps}</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 leading-none text-slate-600">휴식 {exercise.restSec}초</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 leading-none text-slate-600">{exercise.equipment}</span>
            </div>
          </div>
          <button
            type="button"
            data-testid="pose-guide-close"
            aria-label="닫기"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-[15px] font-bold text-slate-500 hover:bg-slate-50"
          >
            ✕
          </button>
        </div>

        {/* 실사 루프 영상(1·2차 배치) 우선 · 없으면 기존 일러스트 스톱모션으로 폴백 */}
        {showVideo ? (
          <>
            <div
              data-testid="pose-video-stage"
              className="relative mt-3 aspect-video w-full shrink-0 overflow-hidden rounded-2xl border border-sky-100 bg-slate-50"
            >
              <video
                ref={videoRef}
                data-testid="pose-video"
                src={exercise.videoUrl ?? undefined}
                poster={exercise.videoPosterUrl ?? undefined}
                autoPlay={!reducedMotion}
                loop
                muted
                playsInline
                preload="metadata"
                disablePictureInPicture
                onError={() => setVideoFailed(true)}
                className="absolute inset-0 h-full w-full object-contain"
              />
            </div>

            {/* 영상 설명 + 파란 부하 근육 배지 */}
            <div className="mt-2 min-h-[52px] rounded-xl border border-sky-100 bg-sky-50/50 px-3 py-2">
              <p data-testid="pose-video-caption" className="text-[12px] leading-relaxed font-bold break-keep text-slate-800">
                <span className="text-blue-700">실사 시연 영상</span> · 5초 동안 정확한 동작을 천천히 반복해요. 영상과 똑같이 따라 해 보세요!
              </p>
              <p
                data-testid="pose-muscle-badge"
                data-load-level={badgeLoadLevel}
                className={
                  "mt-1.5 inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] leading-none font-extrabold " +
                  (badgeLoadLevel === "peak"
                    ? "border-blue-300 bg-blue-50 text-blue-800"
                    : badgeLoadLevel === "hold"
                      ? "border-blue-200 bg-white text-blue-700"
                      : "border-blue-100 bg-white text-blue-600")
                }
              >
                <span className="h-2 w-2 rounded-full bg-blue-600" aria-hidden="true" /> 힘 들어가는 곳: {exercise.targetMuscleLabel}
                <span className="ml-0.5 font-bold text-slate-400">({LOAD_LEVEL_SHORT[badgeLoadLevel]})</span>
              </p>
            </div>

            {/* 컨트롤 — 재생/일시정지 (무음 · 자동 반복) */}
            <div className="mt-2.5 flex items-center justify-center gap-2">
              <button
                type="button"
                data-testid="pose-play-toggle"
                aria-pressed={playing}
                onClick={() => setPlaying((p) => !p)}
                disabled={reducedMotion}
                className="h-9 rounded-xl border border-sky-200 bg-white px-3 text-[12px] font-extrabold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
              >
                {playing ? "⏸ 일시정지" : "▶ 재생"}
              </button>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] leading-none font-bold text-slate-500">
                🔇 무음 · 자동 반복
              </span>
            </div>
            {reducedMotion ? (
              <p className="mt-1.5 text-center text-[10.5px] font-semibold text-slate-400">
                모션 감소 설정이 켜져 있어 영상을 멈춰 두었어요 — ▶ 재생을 누르면 볼 수 있어요.
              </p>
            ) : null}
          </>
        ) : total > 0 ? (
          <>
            <div
              data-testid="pose-frame-stage"
              className="relative mt-3 aspect-[4/3] w-full overflow-hidden rounded-2xl border border-sky-100 bg-[#f7faff]"
            >
              {frames.map((f, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={`${f.imageUrl}-${i}`}
                  src={f.imageUrl}
                  alt={`${exercise.shortName} ${f.label}`}
                  data-testid={`pose-frame-img-${i}`}
                  data-active={i === activeIndex ? "1" : "0"}
                  draggable={false}
                  loading="eager"
                  decoding="async"
                  className="absolute inset-0 h-full w-full object-contain"
                  style={{ display: i === activeIndex ? "block" : "none" }}
                />
              ))}
            </div>

            {/* 현재 컷 캡션 + 빨간 부하 근육 배지 */}
            <div className="mt-2 min-h-[52px] rounded-xl border border-sky-100 bg-sky-50/50 px-3 py-2">
              <p data-testid="pose-frame-caption" className="text-[12px] leading-relaxed font-bold break-keep text-slate-800">
                <span className="text-blue-700">{activeFrame ? activeFrame.label : ""}</span>{" "}
                {activeFrame ? activeFrame.caption : ""}
              </p>
              <p
                data-testid="pose-muscle-badge"
                data-load-level={activeFrame?.loadLevel ?? "low"}
                className={
                  "mt-1.5 inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] leading-none font-extrabold " +
                  (activeFrame?.loadLevel === "peak"
                    ? "border-blue-300 bg-blue-50 text-blue-800"
                    : activeFrame?.loadLevel === "hold"
                      ? "border-blue-200 bg-white text-blue-700"
                      : "border-blue-100 bg-white text-blue-600")
                }
              >
                <span className="h-2 w-2 rounded-full bg-blue-600" aria-hidden="true" /> 힘 들어가는 곳: {exercise.targetMuscleLabel}
                <span className="ml-0.5 font-bold text-slate-400">
                  ({activeFrame ? LOAD_LEVEL_SHORT[activeFrame.loadLevel] : ""})
                </span>
              </p>
            </div>

            {/* 컨트롤 — 재생/일시정지 + 컷 번호 버튼만 */}
            <div className="mt-2.5 flex items-center justify-center gap-2">
              <button
                type="button"
                data-testid="pose-play-toggle"
                aria-pressed={playing}
                onClick={() => setPlaying((p) => !p)}
                disabled={reducedMotion || seq.length <= 1}
                className="h-9 rounded-xl border border-sky-200 bg-white px-3 text-[12px] font-extrabold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
              >
                {playing ? "⏸ 일시정지" : "▶ 재생"}
              </button>
              <div className="flex items-center gap-1" role="group" aria-label="자세 컷 선택">
                {frames.map((f, i) => (
                  <button
                    key={i}
                    type="button"
                    data-testid={`pose-frame-btn-${i}`}
                    aria-label={f.label}
                    aria-pressed={i === activeIndex}
                    onClick={() => goToFrame(i)}
                    className={
                      "h-9 w-9 rounded-xl border text-[13px] font-extrabold tabular-nums transition " +
                      (i === activeIndex
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                    }
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
            </div>
            {reducedMotion ? (
              <p className="mt-1.5 text-center text-[10.5px] font-semibold text-slate-400">
                모션 감소 설정이 켜져 있어 자동재생을 멈췄어요 — 1 · 2 · 3 버튼으로 컷을 넘겨 보세요.
              </p>
            ) : null}
          </>
        ) : (
          <div className="mt-3 rounded-2xl border border-sky-100 bg-sky-50/50 px-3 py-5 text-center">
            <p className="text-[12px] leading-relaxed font-bold text-slate-600">
              {exercise.isCustom
                ? "코치님이 직접 추가한 운동이에요 — 아래 설명을 천천히 따라 해 보세요."
                : "자세 이미지가 준비 중이에요 — 아래 설명을 따라 해 보세요."}
            </p>
          </div>
        )}

        {/* 따라 하는 법 */}
        <div className="mt-3 rounded-2xl border border-sky-100 bg-white p-3">
          <p className="text-[11.5px] font-extrabold text-slate-900">따라 하는 법</p>
          <ol className="mt-1.5 space-y-1.5">
            {exercise.howTo.map((line, i) => (
              <li key={i} className="flex gap-2 text-[12px] leading-relaxed text-slate-700">
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[9.5px] leading-none font-extrabold text-white">
                  {i + 1}
                </span>
                <span className="min-w-0 break-keep">{line}</span>
              </li>
            ))}
          </ol>
        </div>

        {/* 체크포인트 · 주의 · 대체 동작 */}
        <div className="mt-2 space-y-1.5">
          <p className="rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2 text-[11.5px] leading-relaxed font-semibold text-emerald-800">
            <b>핵심 체크포인트</b> · {exercise.checkpoint}
          </p>
          <p className="rounded-xl border border-amber-100 bg-amber-50 px-3 py-2 text-[11.5px] leading-relaxed font-semibold text-amber-800">
            <b>자주 하는 실수</b> · {exercise.mistake}
          </p>
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11.5px] leading-relaxed font-semibold text-slate-600">
            <b>집에서 더 쉽게</b> · {exercise.homeAlternative}
          </p>
          {exercise.tip ? (
            <p
              data-testid="pose-coach-tip"
              className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-[11.5px] leading-relaxed font-semibold text-blue-800"
            >
              <b>코치님 한 줄 팁</b> · {exercise.tip}
            </p>
          ) : null}
        </div>

        <div className="mt-4 flex items-center gap-2">
          {onAddToRoutine ? (
            <button
              type="button"
              data-testid="pose-add-routine-btn"
              aria-pressed={addedToRoutine}
              disabled={addedToRoutine}
              onClick={onAddToRoutine}
              className={
                "h-11 flex-1 rounded-xl px-3 text-[13px] font-extrabold transition active:scale-[0.98] " +
                (addedToRoutine
                  ? "border border-emerald-300 bg-emerald-50 text-emerald-700"
                  : "bg-blue-600 text-white shadow-[0_10px_20px_-12px_rgba(37,99,235,0.9)] hover:bg-blue-700")
              }
            >
              {addedToRoutine ? "루틴에 담김 ✓" : (addToRoutineLabel ?? "+ 오늘 루틴에 담기")}
            </button>
          ) : null}
          {onToggleDone ? (
            <button
              type="button"
              data-testid="pose-done-btn"
              aria-pressed={done}
              onClick={onToggleDone}
              className={
                "h-11 flex-1 rounded-xl px-4 text-[13px] font-extrabold transition active:scale-[0.98] " +
                (done
                  ? "border border-emerald-300 bg-emerald-50 text-emerald-700"
                  : "bg-blue-600 text-white shadow-[0_10px_20px_-12px_rgba(37,99,235,0.9)] hover:bg-blue-700")
              }
            >
              {done ? "완료 ✓ (다시 누르면 해제)" : "이 운동 완료 체크"}
            </button>
          ) : null}
          <button
            type="button"
            data-testid="pose-guide-footer-close"
            onClick={onClose}
            className="h-11 rounded-xl border border-sky-200 bg-white px-4 text-[12.5px] font-bold text-sky-700 hover:bg-sky-50"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
