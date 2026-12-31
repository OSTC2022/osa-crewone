"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type TouchEvent as ReactTouchEvent } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { StrengthGuideEditor } from "@/components/strength-guide-editor";
import { formatMessage } from "@/lib/i18n/messages";
import type { StrengthMotionOverrides } from "@/lib/strength-motion-overrides";
import type { MotionClip } from "@/lib/strength-motion-types";
import type { StrengthGuideOverride, StrengthGuideOverrides } from "@/lib/strength-guide-overrides";
import type { StrengthFrame, StrengthLoadLevel } from "@/lib/training-strength-library";

/** 저장된 3D 모션(관리자가 스튜디오에서 저장한 모션)이 있을 때만 동적으로 내려받는 three.js 뷰어 — 평소 번들 영향 0 */
const StrengthMotionViewerDynamic = dynamic(
  () => import("@/components/strength-motion-viewer").then((m) => m.StrengthMotionViewer),
  {
    ssr: false,
    loading: () => <MotionViewerLoading />,
  },
);

export type StrengthPoseGuideExercise = {
  /** 라이브러리 운동 id — 루틴에 담김 여부 판단·완료 체크 키에 쓴다 (코치 커스텀 운동은 null) */
  exerciseId: string | null;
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

function MotionViewerLoading() {
  const { m } = useI18n();
  return (
    <div
      data-testid="pose-motion-loading"
      className="flex h-full w-full items-center justify-center text-[11.5px] font-bold text-slate-400"
    >
      {m.strength.motionLoading}
    </div>
  );
}

const STOP_MOTION_MS = 800;
/** 좌우 스와이프 인정 기준 — 가로 이동이 48px을 넘고 세로 이동의 1.4배 이상일 때만 카드 넘김 */
const SWIPE_MIN_DX = 48;
const SWIPE_DIR_RATIO = 1.4;

/**
 * 자세 가이드 — GIF형 스톱모션(3컷 딱딱 끊어지는 컷 교체) + 카드형 이전/다음 운동 넘기기
 *  · 카드 외곽 크기 고정: h-[min(86dvh,760px)] · max-w-[460px] · flex-col overflow-hidden
 *      - 상단 고정 헤더(flex-shrink-0) · 중앙 스크롤 영역(flex-1 min-h-0 overflow-y-auto) · 하단 고정 바(flex-shrink-0)
 *      - 운동 이름·따라 하는 법·체크포인트 길이가 달라도 카드 너비·높이와 하단 넘기기 버튼 위치가 변하지 않는다
 *  · 페이지 넘김: 하단 `‹ 이전 · 1 / N · 다음 ›` 버튼 · 모바일 좌우 스와이프(터치) · 데스크톱 키보드 ←/→
 *  · 페이지가 바뀌면 카드 내용(컷 위치·영상 실패·스크롤)을 새로 시작한다 (슬라이드 key 교체)
 *  · 슬라이드·crossfade 없음: 같은 자리·같은 크기에서 display 로 즉시 전환
 *  · 약 0.8초 간격으로 1 → 2 → 3 → 2 → 1 반복 (2컷이면 1 → 2 반복)
 *  · prefers-reduced-motion 이면 자동재생 OFF — 컷 버튼으로만 즉시 전환
 *  · 저장된 3D 모션(관리자 스튜디오 저장본 · lib/strength-motion-overrides.ts)이 있는 운동은
 *    실사 영상 대신 저장된 3D 모션을 60fps 루프로 먼저 보여 준다 — 「🧊 3D 모션 | 🎬 실사 영상」 토글로 원본 영상 전환(세션 내),
 *    관리자는 「↺ 3D 모션 해제」(DELETE /api/strength/motions)로 기본(실사 영상)으로 되돌린다
 *    모달 내 3D 뷰어는 읽기 전용(관절 마커·편집·시점 조작 없음) — three.js 는 savedMotion 이 있을 때만 동적 import
 */
export function StrengthPoseGuideModal({
  exercises,
  index = 0,
  onIndexChange,
  isDone,
  onToggleDone,
  isAddedToRoutine,
  onAddToRoutine,
  addToRoutineLabel,
  adminStudioTools,
  canEditGuide,
  guideOverrides,
  motionOverrides,
  onGuideOverrideChange,
  onMotionOverrideChange,
  onClose,
}: {
  /** 현재 목록(루틴의 운동 목록 · 영상 보관함의 현재 필터/검색 결과) — 이 순서로 카드를 넘긴다 */
  exercises: StrengthPoseGuideExercise[];
  /** 현재 보고 있는 운동의 위치 (0부터) */
  index?: number;
  /** 이전/다음 카드로 넘길 때 호출 — 부모가 index 를 바꾼다 */
  onIndexChange?: (next: number) => void;
  /** 현재 운동이 완료 체크됐는지 (루틴 카드) */
  isDone?: (exercise: StrengthPoseGuideExercise) => boolean;
  /** 현재 운동의 완료 체크 토글 (루틴 카드) */
  onToggleDone?: (exercise: StrengthPoseGuideExercise) => void;
  /** 현재 운동이 이미 그 날 루틴에 담겼는지 (영상 보관함·불러오기) */
  isAddedToRoutine?: (exercise: StrengthPoseGuideExercise) => boolean;
  /** 현재 운동을 루틴에 담기 (영상 보관함·불러오기) */
  onAddToRoutine?: (exercise: StrengthPoseGuideExercise) => void;
  /** 담기 버튼 라벨 (기본: + 오늘 루틴에 담기) */
  addToRoutineLabel?: string;
  /** 관리자 보관함(/strength)에서만 — 「모션 편집」 링크 노출 */
  adminStudioTools?: boolean;
  /** 플랫폼 관리자만 — 자세 가이드 「✏️ 글 수정」 버튼·편집 시트 노출 (일반 회원·비로그인은 절대 비노출) */
  canEditGuide?: boolean;
  /** 운동 id 별 저장된 3D 모션(서버 crew_site_settings) — 있으면 모달이 실사 영상 대신 저장된 3D 모션을 먼저 보여 준다 */
  motionOverrides?: StrengthMotionOverrides;
  /** 관리자가 3D 모션을 기본값(실사 영상)으로 되돌린 직후 부모 목록 상태를 즉시 갱신한다 */
  onMotionOverrideChange?: (exerciseId: string, clip: MotionClip | null) => void;
  /** 운동 id 별 저장된 관리자 글 수정값 — 편집 초기값·「기본값으로 되돌리기」 판단에 쓴다 */
  guideOverrides?: StrengthGuideOverrides;
  /** 저장·되돌리기 성공 직후 부모 목록(/strength · /my-plan) 상태를 즉시 갱신한다 */
  onGuideOverrideChange?: (exerciseId: string, override: StrengthGuideOverride | null) => void;
  onClose: () => void;
}) {
  const { m } = useI18n();
  const st = m.strength;
  const total = exercises.length;
  const safeIndex = total > 0 ? Math.min(Math.max(index, 0), total - 1) : -1;
  const exercise = safeIndex >= 0 ? exercises[safeIndex] : null;
  const hasPrev = safeIndex > 0;
  const hasNext = safeIndex >= 0 && safeIndex < total - 1;
  // 관리자 「✏️ 글 수정」 편집 시트 — 닫거나 다른 운동으로 넘기면 항상 자세 가이드로 돌아온다
  const [editing, setEditing] = useState(false);
  // 3D 모션 기본값으로 되돌리기(DELETE) 진행 중
  const [resettingMotion, setResettingMotion] = useState(false);
  // 저장·되돌리기 직후 잠깐 보여 주는 확인 배지
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!savedNotice) return;
    const timer = window.setTimeout(() => setSavedNotice(null), 2200);
    return () => window.clearTimeout(timer);
  }, [savedNotice]);
  const currentOverride = exercise?.exerciseId ? (guideOverrides?.[exercise.exerciseId] ?? null) : null;
  // 이 운동에 서버(crew_site_settings)에 저장된 3D 모션 — 있으면 모달이 실사 영상 대신 3D 모션을 먼저 보여 준다
  const savedMotion = exercise?.exerciseId ? (motionOverrides?.[exercise.exerciseId] ?? null) : null;

  const goPrev = useCallback(() => {
    if (safeIndex > 0) {
      setEditing(false);
      onIndexChange?.(safeIndex - 1);
    }
  }, [safeIndex, onIndexChange]);
  const goNext = useCallback(() => {
    if (safeIndex >= 0 && safeIndex < total - 1) {
      setEditing(false);
      onIndexChange?.(safeIndex + 1);
    }
  }, [safeIndex, total, onIndexChange]);

  /** 관리자 — 저장된 3D 모션 삭제(기본값 되돌리기) → 모달이 실사 영상으로 돌아간다 */
  async function handleResetMotion() {
    const exerciseId = exercise?.exerciseId;
    if (!exerciseId || resettingMotion) return;
    setResettingMotion(true);
    try {
      const res = await fetch(`/api/strength/motions?exerciseId=${encodeURIComponent(exerciseId)}`, { method: "DELETE" });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setSavedNotice(data?.error || st.motionResetFailed);
        return;
      }
      onMotionOverrideChange?.(exerciseId, null);
      setSavedNotice(st.motionResetDone);
    } catch {
      setSavedNotice(st.motionResetNetErr);
    } finally {
      setResettingMotion(false);
    }
  }

  // 배경 스크롤 잠금
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // ESC 닫기 + 데스크톱 키보드 ←/→ 카드 넘김 (글 수정 중에는 ESC = 편집 취소 · 화살표는 입력 커서 이동에 맡긴다)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing) {
        if (e.key === "Escape") {
          e.preventDefault();
          setEditing(false);
        }
        return;
      }
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key === "ArrowLeft") {
        if (safeIndex > 0) {
          e.preventDefault();
          goPrev();
        }
        return;
      }
      if (e.key === "ArrowRight") {
        if (safeIndex >= 0 && safeIndex < total - 1) {
          e.preventDefault();
          goNext();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [safeIndex, total, onClose, goPrev, goNext, editing]);

  // 모바일 좌우 스와이프 — 터치 이벤트. 세로 스크롤과 충돌하지 않게 가로 이동이 충분히 클 때만 넘긴다
  const touchRef = useRef<{ id: number; x: number; y: number } | null>(null);
  // 데스크톱 마우스 드래그도 같은 기준으로 넘김 (터치는 touch 이벤트로만 처리해 중복 발동 방지)
  const mouseRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);

  function finishSwipe(dx: number, dy: number, source: "touch" | "mouse") {
    if (Math.abs(dx) <= SWIPE_MIN_DX || Math.abs(dx) <= Math.abs(dy) * SWIPE_DIR_RATIO) return;
    if (dx < 0) {
      if (safeIndex < 0 || safeIndex >= total - 1) return;
      goNext();
    } else {
      if (safeIndex <= 0) return;
      goPrev();
    }
    // 마우스 드래그 직후 카드 안 버튼 클릭으로 오인되지 않게 잠시 클릭을 막는다
    // (터치 스와이프는 브라우저가 클릭을 합성하지 않으므로 막지 않는다)
    if (source === "mouse") {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 120);
    }
  }

  function onTouchStart(e: ReactTouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 1) {
      touchRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchRef.current = { id: t.identifier, x: t.clientX, y: t.clientY };
  }

  function onTouchEnd(e: ReactTouchEvent<HTMLDivElement>) {
    const s = touchRef.current;
    touchRef.current = null;
    if (!s) return;
    const t = Array.from(e.changedTouches).find((c) => c.identifier === s.id) ?? e.changedTouches[0];
    if (!t) return;
    finishSwipe(t.clientX - s.x, t.clientY - s.y, "touch");
  }

  function onTouchCancel() {
    touchRef.current = null;
  }

  function onOverlayPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (!target?.closest('[data-testid="pose-guide-modal"]')) return;
    mouseRef.current = { x: e.clientX, y: e.clientY };
  }

  function onOverlayPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType !== "mouse") return;
    const s = mouseRef.current;
    mouseRef.current = null;
    if (!s) return;
    finishSwipe(e.clientX - s.x, e.clientY - s.y, "mouse");
  }

  function onOverlayPointerCancel() {
    mouseRef.current = null;
  }

  return (
    <div
      data-testid="pose-guide-overlay"
      className="fixed inset-0 z-[190] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={exercise ? formatMessage(st.guideAria, { name: exercise.shortName }) : st.guideAriaPlain}
      onClick={onClose}
      onPointerDown={onOverlayPointerDown}
      onPointerUp={onOverlayPointerUp}
      onPointerCancel={onOverlayPointerCancel}
    >
      {exercise ? (
        editing && canEditGuide && exercise.exerciseId ? (
          <div
            data-testid="pose-guide-edit-card"
            className="flex h-[min(86dvh,760px)] max-h-[760px] w-full max-w-[460px] flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <StrengthGuideEditor
              key={`edit:${safeIndex}:${exercise.exerciseId}`}
              exercise={exercise}
              existingOverride={currentOverride}
              onCancel={() => setEditing(false)}
              onSaved={(override) => {
                if (exercise.exerciseId) onGuideOverrideChange?.(exercise.exerciseId, override);
                setEditing(false);
                setSavedNotice(override ? st.guideSaved : st.guideReset);
              }}
            />
          </div>
        ) : (
          <div
            data-testid="pose-guide-modal"
            data-exercise-name={exercise.name}
            data-exercise-index={safeIndex}
            data-exercise-total={total}
            className="flex h-[min(86dvh,760px)] max-h-[760px] w-full max-w-[460px] flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
            onClickCapture={(e) => {
              if (suppressClickRef.current) {
                e.preventDefault();
                e.stopPropagation();
                suppressClickRef.current = false;
              }
            }}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
            onTouchCancel={onTouchCancel}
          >
            <PoseGuideSlide
              key={`${safeIndex}:${exercise.name}`}
              exercise={exercise}
              position={safeIndex + 1}
              total={total}
              hasPrev={hasPrev}
              hasNext={hasNext}
              onPrev={goPrev}
              onNext={goNext}
              done={Boolean(isDone?.(exercise))}
              onToggleDone={onToggleDone ? () => onToggleDone(exercise) : undefined}
              addedToRoutine={Boolean(isAddedToRoutine?.(exercise))}
              onAddToRoutine={onAddToRoutine ? () => onAddToRoutine(exercise) : undefined}
              addToRoutineLabel={addToRoutineLabel}
              savedMotion={savedMotion}
              canResetMotion={Boolean(canEditGuide && savedMotion)}
              resettingMotion={resettingMotion}
              onResetMotion={handleResetMotion}
              adminStudioTools={Boolean(adminStudioTools)}
              canEditGuide={Boolean(canEditGuide)}
              onStartEdit={() => setEditing(true)}
              onClose={onClose}
            />
          </div>
        )
      ) : null}
      {savedNotice ? (
        <div
          data-testid="pose-guide-saved-toast"
          role="status"
          className="pointer-events-none fixed inset-x-4 bottom-24 z-[220] mx-auto max-w-xs rounded-2xl bg-blue-600 px-4 py-2.5 text-center text-[12px] font-extrabold text-white shadow-[0_14px_30px_-12px_rgba(37,99,235,0.8)]"
        >
          {savedNotice}
        </div>
      ) : null}
    </div>
  );
}

/**
 * 카드 한 장(현재 운동 1종) — 페이지가 바뀌면 key 교체로 다시 마운트되어
 * 컷 위치·재생 상태·영상 실패 플래그·스크롤 위치가 모두 새 운동 기준으로 초기화된다.
 */
function PoseGuideSlide({
  exercise,
  position,
  total,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  done,
  onToggleDone,
  addedToRoutine,
  onAddToRoutine,
  addToRoutineLabel,
  savedMotion,
  canResetMotion,
  resettingMotion,
  onResetMotion,
  adminStudioTools,
  canEditGuide,
  onStartEdit,
  onClose,
}: {
  exercise: StrengthPoseGuideExercise;
  position: number;
  total: number;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  done: boolean;
  onToggleDone?: () => void;
  addedToRoutine: boolean;
  onAddToRoutine?: () => void;
  addToRoutineLabel?: string;
  /** 서버에 저장된 3D 모션(관리자 스튜디오 저장본) — 있으면 실사 영상 대신 3D 모션을 먼저 보여 주고, 「3D 모션 | 실사 영상」 토글로 전환 */
  savedMotion: MotionClip | null;
  /** 플랫폼 관리자만 — 저장된 3D 모션을 해제(실사 영상 기본값으로 되돌리기) */
  canResetMotion?: boolean;
  resettingMotion?: boolean;
  onResetMotion?: () => void;
  adminStudioTools?: boolean;
  /** 플랫폼 관리자만 — 헤더의 「✏️ 글 수정」 버튼 */
  canEditGuide?: boolean;
  onStartEdit?: () => void;
  onClose: () => void;
}) {
  const { m } = useI18n();
  const st = m.strength;
  const loadLevelLabel = (level: StrengthLoadLevel): string =>
    level === "peak" ? st.loadPeak : level === "hold" ? st.loadHold : st.loadLow;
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
  // 저장된 3D 모션이 있으면 3D 모션부터, 없으면 기존처럼 실사 영상(또는 일러스트)부터 보여 준다
  const [mediaMode, setMediaMode] = useState<"motion" | "video">(() => (savedMotion ? "motion" : "video"));
  const showMotion = Boolean(savedMotion) && mediaMode === "motion";
  const showVideo = !showMotion && Boolean(exercise.videoUrl) && !videoFailed;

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

  // 스톱모션 타이머 — 컷을 딱딱 끊어 교체 (3D 모션 모드에서는 돌지 않는다)
  useEffect(() => {
    if (!playing || showMotion || showVideo || seq.length <= 1) return;
    timerRef.current = window.setInterval(() => {
      setSeqPos((p) => (p + 1) % seq.length);
    }, STOP_MOTION_MS);
    return () => {
      if (timerRef.current != null) window.clearInterval(timerRef.current);
      timerRef.current = null;
    };
  }, [playing, seq.length, showMotion, showVideo]);

  const activeIndex = seq[Math.min(seqPos, seq.length - 1)] ?? 0;
  const activeFrame = frames[activeIndex] ?? null;

  function goToFrame(i: number) {
    // 탭으로 넘기면 그 컷이 속한 순간으로 이동(재생 중이면 거기서 이어서)
    const pos = seq.indexOf(i);
    setSeqPos(pos >= 0 ? pos : 0);
  }

  const shortLabel = activeFrame ? activeFrame.label.replace(/^\d+\.\s*/, "") : "";
  const frameTotal = frames.length;
  const videoLoadLevel: StrengthLoadLevel =
    frames.find((f) => f.loadLevel === "peak")?.loadLevel ?? frames[0]?.loadLevel ?? "low";
  const badgeLoadLevel: StrengthLoadLevel = showVideo || showMotion ? videoLoadLevel : (activeFrame?.loadLevel ?? "low");

  // 저장된 3D 모션이 있을 때만 보이는 「3D 모션 / 실사 영상」 전환 토글 (실사 영상이 없는 운동은 「자세 그림」)
  const mediaToggle = savedMotion ? (
    <div
      data-testid="pose-media-toggle"
      role="group"
      aria-label={st.mediaToggleAria}
      className="mt-2 flex items-center justify-center gap-1.5"
    >
      <button
        type="button"
        data-testid="pose-media-toggle-motion"
        aria-pressed={mediaMode === "motion"}
        onClick={() => setMediaMode("motion")}
        className={
          "h-8 rounded-full border px-3 text-[11px] leading-none font-extrabold whitespace-nowrap transition " +
          (mediaMode === "motion"
            ? "border-blue-600 bg-blue-600 text-white"
            : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
        }
      >
        {st.tabMotion}
      </button>
      <button
        type="button"
        data-testid="pose-media-toggle-video"
        aria-pressed={mediaMode === "video"}
        onClick={() => setMediaMode("video")}
        className={
          "h-8 rounded-full border px-3 text-[11px] leading-none font-extrabold whitespace-nowrap transition " +
          (mediaMode === "video"
            ? "border-blue-600 bg-blue-600 text-white"
            : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
        }
      >
        {exercise.videoUrl ? st.tabVideo : st.tabFrames}
      </button>
    </div>
  ) : null;

  return (
    <>
      {/* ── 상단 고정 헤더 (내용 길이와 상관없이 높이 고정: 이름 2줄·칩 2줄 자리 확보) ── */}
      <div data-testid="pose-guide-header" className="shrink-0 border-b border-sky-50 px-4 pt-4 pb-2.5 sm:px-5 sm:pt-5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-nowrap items-center gap-1.5 overflow-hidden">
              <span className="shrink-0 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] leading-none font-extrabold whitespace-nowrap text-white">
                {st.badgeGuide}
              </span>
              {showMotion ? (
                <span
                  data-testid="pose-motion-badge"
                  className="shrink-0 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] leading-none font-extrabold whitespace-nowrap text-blue-700"
                >
                  {st.badgeMotion}
                </span>
              ) : showVideo ? (
                <span
                  data-testid="pose-video-badge"
                  className="shrink-0 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] leading-none font-extrabold whitespace-nowrap text-blue-700"
                >
                  {st.badgeVideo}
                </span>
              ) : (
                <span
                  data-testid="pose-frame-badge"
                  className="shrink-0 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10.5px] leading-none font-extrabold whitespace-nowrap text-sky-700 tabular-nums"
                >
                  {frameTotal > 0 ? `${activeIndex + 1}/${frameTotal} · ${shortLabel}` : st.badgeGuideFallback}
                </span>
              )}
            </div>
            <h3
              data-testid="pose-guide-name"
              className="mt-1.5 line-clamp-2 min-h-[44px] text-[16px] leading-snug font-extrabold break-keep text-slate-900"
            >
              {exercise.name}
            </h3>
            <div className="mt-1 flex min-h-[40px] flex-wrap content-start items-center gap-1.5 text-[10.5px] font-bold">
              <span className="rounded-full bg-sky-100 px-2 py-0.5 leading-none whitespace-nowrap text-sky-700">{exercise.bodyPart}</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 leading-none whitespace-nowrap text-slate-600">
                {formatMessage(st.setsLine, { sets: exercise.sets, reps: exercise.reps })}
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 leading-none whitespace-nowrap text-slate-600">
                {formatMessage(st.restLine, { sec: exercise.restSec })}
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 leading-none whitespace-nowrap text-slate-600">{exercise.equipment}</span>
              {adminStudioTools && exercise.exerciseId ? (
                <Link
                  href={`/strength/studio?exercise=${encodeURIComponent(exercise.exerciseId)}`}
                  data-testid="pose-studio-link"
                  className="rounded-full bg-blue-600 px-2 py-0.5 leading-none whitespace-nowrap text-white hover:bg-blue-700"
                >
                  {st.motionEditChip}
                </Link>
              ) : null}
              {canEditGuide && exercise.exerciseId ? (
                <button
                  type="button"
                  data-testid="pose-guide-edit-btn"
                  onClick={onStartEdit}
                  className="rounded-full border border-blue-200 bg-white px-2 py-0.5 leading-none whitespace-nowrap text-blue-700 hover:bg-blue-50"
                >
                  {st.editBtn}
                </button>
              ) : null}
              {canResetMotion && exercise.exerciseId ? (
                <button
                  type="button"
                  data-testid="pose-motion-reset"
                  onClick={onResetMotion}
                  disabled={Boolean(resettingMotion)}
                  className="rounded-full border border-rose-200 bg-white px-2 py-0.5 leading-none whitespace-nowrap text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                >
                  {resettingMotion ? st.resettingMotion : st.resetMotion}
                </button>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            data-testid="pose-guide-close"
            aria-label={m.common.close}
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-[15px] font-bold text-slate-500 hover:bg-slate-50"
          >
            ✕
          </button>
        </div>
      </div>

      {/* ── 중앙 스크롤 영역 (내용이 짧든 길든 카드 틀은 그대로, 안에서만 스크롤) ── */}
      <div data-testid="pose-guide-body" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 sm:px-5">
        {/* 저장된 3D 모션(관리자 스튜디오 저장본) 우선 · 없으면 실사 루프 영상 · 없으면 일러스트 스톱모션 */}
        {showMotion && savedMotion ? (
          <>
            <div
              data-testid="pose-motion-stage"
              className="relative aspect-video w-full overflow-hidden rounded-2xl border border-sky-100 bg-[#f1f5f9]"
            >
              <StrengthMotionViewerDynamic
                clip={savedMotion}
                playing={playing}
                seekTime={0}
                seekToken={0}
                selectedJoint={null}
                cameraPreset="three-quarter"
                interactive={false}
                showMarkers={false}
                className="h-full w-full"
              />
            </div>

            {mediaToggle}

            {/* 3D 모션 설명 + 파란 부하 근육 배지 */}
            <div className="mt-2 min-h-[52px] rounded-xl border border-sky-100 bg-sky-50/50 px-3 py-2">
              <p data-testid="pose-motion-caption" className="text-[12px] leading-relaxed font-bold break-keep text-slate-800">
                <span className="text-blue-700">{st.motionCaptionPrefix}</span>
                {formatMessage(st.motionCaption, { sec: savedMotion.duration })}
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
                <span className="h-2 w-2 rounded-full bg-blue-600" aria-hidden="true" />{" "}
                {formatMessage(st.muscleLabel, { muscle: exercise.targetMuscleLabel })}
                <span className="ml-0.5 font-bold text-slate-400">({loadLevelLabel(badgeLoadLevel)})</span>
              </p>
            </div>

            {/* 컨트롤 — 재생/일시정지 (3D 모션 루프) */}
            <div className="mt-2.5 flex items-center justify-center gap-2">
              <button
                type="button"
                data-testid="pose-play-toggle"
                aria-pressed={playing}
                onClick={() => setPlaying((p) => !p)}
                disabled={reducedMotion}
                className="h-9 rounded-xl border border-sky-200 bg-white px-3 text-[12px] font-extrabold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
              >
                {playing ? st.pause : st.play}
              </button>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] leading-none font-bold text-slate-500">
                {st.autoLoop3d}
              </span>
            </div>
            {reducedMotion ? (
              <p className="mt-1.5 text-center text-[10.5px] font-semibold text-slate-400">
                {st.reducedMotion3d}
              </p>
            ) : null}
          </>
        ) : showVideo ? (
          <>
            <div
              data-testid="pose-video-stage"
              className="relative aspect-video w-full overflow-hidden rounded-2xl border border-sky-100 bg-slate-50"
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

            {mediaToggle}

            {/* 영상 설명 + 파란 부하 근육 배지 */}
            <div className="mt-2 min-h-[52px] rounded-xl border border-sky-100 bg-sky-50/50 px-3 py-2">
              <p data-testid="pose-video-caption" className="text-[12px] leading-relaxed font-bold break-keep text-slate-800">
                <span className="text-blue-700">{st.videoCaptionPrefix}</span>
                {st.videoCaption}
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
                <span className="h-2 w-2 rounded-full bg-blue-600" aria-hidden="true" />{" "}
                {formatMessage(st.muscleLabel, { muscle: exercise.targetMuscleLabel })}
                <span className="ml-0.5 font-bold text-slate-400">({loadLevelLabel(badgeLoadLevel)})</span>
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
                {playing ? st.pause : st.play}
              </button>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] leading-none font-bold text-slate-500">
                {st.autoLoopVideo}
              </span>
            </div>
            {reducedMotion ? (
              <p className="mt-1.5 text-center text-[10.5px] font-semibold text-slate-400">
                {st.reducedMotionVideo}
              </p>
            ) : null}
          </>
        ) : frameTotal > 0 ? (
          <>
            <div
              data-testid="pose-frame-stage"
              className="relative aspect-video w-full overflow-hidden rounded-2xl border border-sky-100 bg-[#f7faff]"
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

            {mediaToggle}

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
                <span className="h-2 w-2 rounded-full bg-blue-600" aria-hidden="true" />{" "}
                {formatMessage(st.muscleLabel, { muscle: exercise.targetMuscleLabel })}
                <span className="ml-0.5 font-bold text-slate-400">
                  ({activeFrame ? loadLevelLabel(activeFrame.loadLevel) : ""})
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
                {playing ? st.pause : st.play}
              </button>
              <div className="flex items-center gap-1" role="group" aria-label={st.frameGroupAria}>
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
                {st.reducedMotionFrames}
              </p>
            ) : null}
          </>
        ) : (
          <>
            <div className="rounded-2xl border border-sky-100 bg-sky-50/50 px-3 py-5 text-center">
              <p className="text-[12px] leading-relaxed font-bold text-slate-600">
                {exercise.isCustom ? st.customNotice : st.framesPending}
              </p>
            </div>
            {mediaToggle}
          </>
        )}

        {/* 따라 하는 법 */}
        <div className="mt-3 rounded-2xl border border-sky-100 bg-white p-3">
          <p className="text-[11.5px] font-extrabold text-slate-900">{st.howTo}</p>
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
            <b>{st.checkpointLabel}</b> · {exercise.checkpoint}
          </p>
          <p className="rounded-xl border border-amber-100 bg-amber-50 px-3 py-2 text-[11.5px] leading-relaxed font-semibold text-amber-800">
            <b>{st.mistakeLabel}</b> · {exercise.mistake}
          </p>
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11.5px] leading-relaxed font-semibold text-slate-600">
            <b>{st.homeAltLabel}</b> · {exercise.homeAlternative}
          </p>
          {exercise.tip ? (
            <p
              data-testid="pose-coach-tip"
              className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-[11.5px] leading-relaxed font-semibold text-blue-800"
            >
              <b>{st.coachTipLabel}</b> · {exercise.tip}
            </p>
          ) : null}
        </div>
      </div>

      {/* ── 하단 고정 액션 · 페이지 네비게이션 바 ── */}
      <div data-testid="pose-guide-footer" className="shrink-0 border-t border-sky-100 bg-white px-4 pt-2.5 pb-4 sm:px-5">
        {total > 1 ? (
          <div data-testid="pose-pager" className="mb-2 flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="pose-prev-btn"
              aria-label={st.prevAria}
              disabled={!hasPrev}
              onClick={onPrev}
              className="h-10 min-w-[92px] rounded-xl border border-sky-200 bg-white px-3 text-[12.5px] font-extrabold text-sky-700 transition hover:bg-sky-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:border-slate-100 disabled:bg-slate-50 disabled:text-slate-300 disabled:hover:bg-slate-50"
            >
              {st.prev}
            </button>
            <span
              data-testid="pose-pager-label"
              aria-live="polite"
              className="text-center text-[13px] font-extrabold text-slate-700 tabular-nums"
            >
              {position} / {total}
            </span>
            <button
              type="button"
              data-testid="pose-next-btn"
              aria-label={st.nextAria}
              disabled={!hasNext}
              onClick={onNext}
              className="h-10 min-w-[92px] rounded-xl border border-sky-200 bg-white px-3 text-[12.5px] font-extrabold text-sky-700 transition hover:bg-sky-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:border-slate-100 disabled:bg-slate-50 disabled:text-slate-300 disabled:hover:bg-slate-50"
            >
              {st.next}
            </button>
          </div>
        ) : null}

        <div className="flex items-center gap-2">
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
              {addedToRoutine ? st.addedToRoutineBadge : (addToRoutineLabel ?? st.addDefault)}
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
              {done ? st.doneToggle : st.doneMark}
            </button>
          ) : null}
          <button
            type="button"
            data-testid="pose-guide-footer-close"
            onClick={onClose}
            className="h-11 rounded-xl border border-sky-200 bg-white px-4 text-[12.5px] font-bold text-sky-700 hover:bg-sky-50"
          >
            {st.close}
          </button>
        </div>
      </div>
    </>
  );
}
