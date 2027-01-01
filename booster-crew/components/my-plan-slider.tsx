"use client";

import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import {
  daySlideDragOffset,
  daySlideDurationMs,
  daySlideVelocity,
  lockDaySlideAxis,
  resolveDaySlideSwipe,
} from "@/lib/my-plan-day-slide";

export type MyPlanSlide = {
  key: string;
  label: string;
  content: ReactNode;
};

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * /my-plan 훈련 달력 가로 슬라이드 — 주간(세로형) → 월간 → 페이스 가이드
 *  · 상단 탭 + 도트 인디케이터로 이동, 본문을 좌우로 스와이프(드래그 따라오기 → 임계치/플릭)해도 넘어간다.
 *  · 활성 슬라이드만 렌더해 슬라이드마다 다른 높이가 아래 여백을 만들지 않는다.
 *  · 세로 스크롤은 양보(가로가 뚜렷할 때만 x 잠금).
 */
export function MyPlanSlider({
  slides,
  testId = "my-plan-slider",
  dotsAria = "훈련 달력 슬라이드 위치",
}: {
  slides: MyPlanSlide[];
  testId?: string;
  dotsAria?: string;
}) {
  const [index, setIndex] = useState(0);
  const [dragDx, setDragDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [snapping, setSnapping] = useState(false);
  const [anim, setAnim] = useState<{ seq: number; dir: 1 | -1 }>({ seq: 0, dir: 1 });

  const dragRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    locked: "x" | "y" | null;
    rawDx: number;
    samples: Array<{ t: number; x: number }>;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const safeSlides = slides.length > 0 ? slides : [];
  const current = safeSlides[Math.min(index, safeSlides.length - 1)];
  const maxIndex = Math.max(0, safeSlides.length - 1);

  function goTo(nextIndex: number) {
    if (nextIndex < 0 || nextIndex > maxIndex || nextIndex === index) return;
    const dir: 1 | -1 = nextIndex > index ? 1 : -1;
    setSnapping(false);
    setDragDx(0);
    setAnim((prev) => ({ seq: prev.seq + 1, dir }));
    setIndex(nextIndex);
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    suppressClickRef.current = false;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [data-no-slide="1"]')) return;
    let el: HTMLElement | null = target;
    while (el && el !== e.currentTarget) {
      const ox = window.getComputedStyle(el).overflowX;
      if ((ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 2) return;
      el = el.parentElement;
    }
    dragRef.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      locked: null,
      rawDx: 0,
      samples: [{ t: performance.now(), x: e.clientX }],
    };
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.locked) {
      const axis = lockDaySlideAxis(dx, dy);
      if (!axis) return;
      d.locked = axis;
      if (axis === "x") {
        setDragging(true);
        setSnapping(false);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* 포인터 캡처 미지원 환경 무시 */
        }
      }
    }
    if (d.locked !== "x") return;
    const now = performance.now();
    d.samples.push({ t: now, x: e.clientX });
    if (d.samples.length > 16) d.samples = d.samples.slice(-16);
    d.rawDx = dx;
    const offset = daySlideDragOffset(dx, { hasPrev: index > 0, hasNext: index < maxIndex });
    setDragDx(offset);
  }

  function endDrag(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (d.locked !== "x") return;
    if (Math.abs(d.rawDx) > 10) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 80);
    }
    const slotWidth = viewportRef.current?.clientWidth ?? 0;
    const velocity = daySlideVelocity(d.samples);
    const swipe = resolveDaySlideSwipe({
      dx: d.rawDx,
      velocity,
      slotWidth,
      hasPrev: index > 0,
      hasNext: index < maxIndex,
    });
    if (!swipe) {
      const duration = daySlideDurationMs(prefersReducedMotion());
      setSnapping(duration > 0);
      setDragDx(0);
      return;
    }
    goTo(index + swipe.dir);
  }

  if (!current) return null;
  const panelAnimClass =
    anim.seq > 0 ? (anim.dir === 1 ? "myplan-slide-in-next" : "myplan-slide-in-prev") : "";

  return (
    <section
      data-testid={testId}
      data-active-slide={current.key}
      data-slide-index={index}
      className="min-w-0"
    >
      {/* 상단 탭 인디케이터 */}
      <div
        role="tablist"
        aria-label="훈련 달력 보기"
        className="grid grid-cols-3 gap-1 rounded-xl bg-sky-100/70 p-1"
      >
        {safeSlides.map((s, i) => {
          const active = i === index;
          return (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`my-plan-slide-tab-${s.key}`}
              onClick={() => goTo(i)}
              className={
                "h-9 rounded-lg text-[12px] leading-none font-extrabold transition-colors " +
                (active ? "bg-white text-sky-700 shadow-sm" : "text-slate-500 hover:text-slate-700")
              }
            >
              {s.label}
            </button>
          );
        })}
      </div>

      {/* 슬라이드 뷰포트 — 좌우 스와이프 + 드래그 따라오기 */}
      <div
        ref={viewportRef}
        data-testid="my-plan-slider-viewport"
        className="relative mt-2 overflow-hidden"
        style={{ touchAction: "pan-y" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(e) => {
          if (suppressClickRef.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        <div
          key={`${current.key}-${anim.seq}`}
          data-testid={`my-plan-slide-panel-${current.key}`}
          data-slide-dragging={dragging ? "1" : "0"}
          className={(panelAnimClass ? `${panelAnimClass} ` : "") + (dragging ? "select-none" : "")}
          style={{
            transform: dragDx !== 0 ? `translate3d(${Math.round(dragDx)}px, 0, 0)` : undefined,
            transition: snapping ? "transform 180ms ease-out" : "none",
          }}
        >
          {current.content}
        </div>
      </div>

      {/* 도트 인디케이터 */}
      <div
        data-testid="my-plan-slider-dots"
        role="group"
        aria-label={dotsAria}
        className="mt-3 flex items-center justify-center gap-1.5"
      >
        {safeSlides.map((s, i) => {
          const active = i === index;
          return (
            <button
              key={s.key}
              type="button"
              data-testid={`my-plan-slide-dot-${s.key}`}
              aria-label={`${s.label} 보기`}
              aria-current={active ? "true" : undefined}
              onClick={() => goTo(i)}
              className={
                "h-1.5 rounded-full transition-all " +
                (active ? "w-5 bg-blue-600" : "w-1.5 bg-sky-200 hover:bg-sky-300")
              }
            />
          );
        })}
      </div>
    </section>
  );
}
