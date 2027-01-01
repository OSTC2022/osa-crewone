"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import {
  buildPaceTopTrack,
  getPaceTopMessages,
  nearestTrackIndex,
  realIndexToTrackIndex,
  resolveTrackSettle,
  stepTargetTrack,
  wrapIndex,
  type PaceTopSlideId,
} from "@/lib/pace-top-carousel";

export type PaceTopSlide = {
  id: PaceTopSlideId;
  label: string;
  content: ReactNode;
};

/** SSR 에서는 useEffect, 브라우저에서는 useLayoutEffect — 첫 페인트 전에 1번 슬라이드로 정렬한다 */
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** 스크롤이 멈췄다고 볼 때까지의 정지 대기(ms) — scrollend 미지원 브라우저 폴백 */
const SCROLL_SETTLE_DELAY_MS = 130;

/**
 * /pace 상단 4장 무한 순환 좌우 슬라이드
 *
 *  · 트랙: [clone(4), 1, 2, 3, 4, clone(1)] — 각 칸이 컨테이너 폭 100% 인 가로 스크롤(snap-x mandatory)
 *  · 1번에서 오른쪽 스와이프(또는 ‹) → clone(4) 로 자연스럽게 넘어간 뒤 멈추면 실제 4번으로 즉시 점프(seamless)
 *  · 4번에서 왼쪽 스와이프(또는 ›) → clone(1) 로 넘어간 뒤 멈추면 실제 1번으로 즉시 점프
 *  · scrollend(지원 브라우저) + 정지 디바운스(scrollend 미지원 폴백) 둘 다로 정지 시점을 잡는다
 *  · ‹ › 버튼 · 1·2·3·4 번호 점 인디케이터 · 키보드 ←/→ 모두 지원
 *  · 바깥 뷰포트 높이는 현재 활성 슬라이드 높이에 맞춰 부드럽게 따라간다 (스와이프 중에는 고정 → 높이 흔들림 방지)
 */
export function PaceTopCircularCarousel({ slides }: { slides: PaceTopSlide[] }) {
  const { locale } = useI18n();
  const t = getPaceTopMessages(locale);
  const count = slides.length;
  const track = useMemo(() => buildPaceTopTrack(count), [count]);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const activeRealRef = useRef(0);
  const trackPosRef = useRef(1);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeReal, setActiveRealState] = useState(0);
  const [trackPos, setTrackPos] = useState(1);
  const [heights, setHeights] = useState<number[]>([]);
  const [aligned, setAligned] = useState(false);

  const setActive = useCallback((next: number) => {
    activeRealRef.current = next;
    setActiveRealState(next);
  }, []);

  const measureHeights = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const next = Array.from(el.children).map((child) => (child as HTMLElement).offsetHeight);
    setHeights((prev) => (prev.length === next.length && prev.every((h, i) => h === next[i]) ? prev : next));
  }, []);

  /** 스크롤이 멈춘 칸을 해석 — 복제 칸이면 같은 내용의 실제 칸으로 즉시(애니메이션 없이) 점프 */
  const settle = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const width = el.clientWidth;
    if (width <= 0) return;
    const idx = nearestTrackIndex(el.scrollLeft, width, count);
    const res = resolveTrackSettle(idx, count);
    if (res.jumpToTrack != null) {
      el.scrollLeft = width * res.jumpToTrack;
      trackPosRef.current = res.jumpToTrack;
      setTrackPos(res.jumpToTrack);
    } else {
      trackPosRef.current = idx;
      setTrackPos(idx);
    }
    setActive(res.activeReal);
  }, [count, setActive]);

  const handleScroll = useCallback(() => {
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null;
      settle();
    }, SCROLL_SETTLE_DELAY_MS);
  }, [settle]);

  // 첫 정렬: 트랙 인덱스 1(실제 1번)에서 시작 — SSR 에서는 숨겨 두었다가 정렬 직후 보여 준다
  useIsomorphicLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const align = () => {
      const width = el.clientWidth;
      if (width > 0) el.scrollLeft = width; // track index 1 = 1번 슬라이드
    };
    align();
    trackPosRef.current = 1;
    setTrackPos(1);
    measureHeights();
    setAligned(true);
    if (el.clientWidth <= 0) {
      const raf = requestAnimationFrame(align);
      return () => cancelAnimationFrame(raf);
    }
    return undefined;
  }, [measureHeights, count]);

  // 복제 칸(inert · aria-hidden)은 화면에만 같은 내용을 보여 주는 사본이므로
  // data-testid 를 남기지 않는다 — 같은 식별자가 DOM 에 두 번 생겨 테스트·접근성이 헷갈리지 않게.
  useIsomorphicLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.querySelectorAll('[data-clone="1"] [data-testid]').forEach((node) => node.removeAttribute("data-testid"));
  });

  // 높이 측정 + 폭이 바뀌면(회전·리사이즈) 현재 슬라이드 위치를 즉시 다시 맞춘다
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    measureHeights();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      measureHeights();
      const width = el.clientWidth;
      if (width > 0 && !settleTimerRef.current) {
        const expected = width * trackPosRef.current;
        if (Math.abs(el.scrollLeft - expected) > 1) el.scrollLeft = expected;
      }
    });
    ro.observe(el);
    Array.from(el.children).forEach((child) => ro.observe(child));
    return () => ro.disconnect();
  }, [measureHeights, count]);

  // scrollend(최신 브라우저) — 정지 즉시 정착 처리
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onScrollEnd = () => {
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      settle();
    };
    el.addEventListener("scrollend", onScrollEnd);
    return () => el.removeEventListener("scrollend", onScrollEnd);
  }, [settle]);

  useEffect(
    () => () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    },
    [],
  );

  const step = useCallback(
    (dir: 1 | -1) => {
      const el = scrollerRef.current;
      if (!el) return;
      const width = el.clientWidth;
      if (width <= 0) return;
      const cur = activeRealRef.current;
      const { targetReal, targetTrack } = stepTargetTrack(cur, dir, count);
      setActive(targetReal);
      el.scrollTo({ left: width * targetTrack, behavior: "smooth" });
    },
    [count, setActive],
  );

  const goToReal = useCallback(
    (targetRaw: number) => {
      const el = scrollerRef.current;
      if (!el) return;
      const width = el.clientWidth;
      if (width <= 0) return;
      const target = wrapIndex(targetRaw, 0, count);
      const cur = activeRealRef.current;
      if (target === cur) return;
      const forward = wrapIndex(target - cur, 0, count);
      const backward = count - forward;
      setActive(target);
      let targetTrack = realIndexToTrackIndex(target, count);
      if (forward === 1 && cur === count - 1) targetTrack = count + 1; // 4번 → 1번 (clone 1 경유)
      else if (backward === 1 && cur === 0) targetTrack = 0; // 1번 → 4번 (clone 4 경유)
      el.scrollTo({ left: width * targetTrack, behavior: "smooth" });
    },
    [count, setActive],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      step(1);
    }
  };

  if (count === 0) return null;
  const activeSlide = slides[activeReal] ?? slides[0];
  const activeHeight = heights[trackPos] ?? heights[realIndexToTrackIndex(activeReal, count)];

  return (
    <section
      data-testid="pace-top-carousel"
      data-active-slide={activeSlide?.id ?? ""}
      data-active-index={activeReal + 1}
      data-slide-count={count}
      aria-roledescription="carousel"
      aria-label={t.aria}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="relative rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
    >
      <div
        data-testid="pace-top-viewport"
        className="overflow-hidden transition-[height] duration-200 ease-out"
        style={activeHeight != null && activeHeight > 0 ? { height: activeHeight } : undefined}
      >
        <div
          ref={scrollerRef}
          onScroll={handleScroll}
          data-testid="pace-top-track"
          data-track-count={track.length}
          className="flex h-full snap-x snap-mandatory items-start overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ visibility: aligned ? "visible" : "hidden" }}
        >
          {track.map((slot) => {
            const slide = slides[slot.realIndex];
            if (!slide) return null;
            const isActive = !slot.isClone && slot.realIndex === activeReal;
            return (
              <div
                key={`${slot.key}-${slide.id}`}
                data-testid={
                  slot.isClone ? `pace-top-clone-${slot.realIndex + 1}` : `pace-top-slide-${slot.realIndex + 1}`
                }
                data-slide-id={slide.id}
                data-slide-index={slot.realIndex + 1}
                data-clone={slot.isClone ? "1" : undefined}
                data-active={isActive ? "1" : undefined}
                aria-hidden={slot.isClone ? true : undefined}
                inert={slot.isClone ? true : undefined}
                role={slot.isClone ? undefined : "group"}
                aria-roledescription={slot.isClone ? undefined : "slide"}
                aria-label={
                  slot.isClone
                    ? undefined
                    : formatMessage(t.counter, { n: slot.realIndex + 1, total: count })
                }
                className="w-full min-w-0 shrink-0 snap-center snap-always"
              >
                {slide.content}
              </div>
            );
          })}
        </div>
      </div>

      {/* 하단 내비게이션 — ‹ [1 2 3 4] › */}
      <div className="mt-2.5 flex items-center justify-center gap-2" data-testid="pace-top-nav">
        <button
          type="button"
          data-testid="pace-top-prev"
          aria-label={t.prevAria}
          onClick={() => step(-1)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-sky-200 bg-white text-[15px] leading-none font-extrabold text-slate-600 shadow-sm transition-colors hover:border-blue-300 hover:text-blue-700 active:bg-sky-50"
        >
          ‹
        </button>
        <div className="flex items-center gap-1.5" data-testid="pace-top-dots" role="tablist" aria-label={t.aria}>
          {slides.map((slide, i) => {
            const selected = i === activeReal;
            return (
              <button
                key={slide.id}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-label={formatMessage(t.dotAria, { n: i + 1, label: slide.label })}
                data-testid={`pace-top-dot-${i + 1}`}
                data-active={selected ? "1" : undefined}
                onClick={() => goToReal(i)}
                className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] leading-none font-extrabold tabular-nums transition-colors ${
                  selected
                    ? "bg-blue-600 text-white shadow-sm"
                    : "bg-white text-slate-500 ring-1 ring-sky-200 hover:text-blue-700"
                }`}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
        <span
          className="ml-0.5 w-9 text-right text-[11px] leading-none font-bold tabular-nums text-slate-400"
          data-testid="pace-top-counter"
        >
          {formatMessage(t.counter, { n: activeReal + 1, total: count })}
        </span>
        <button
          type="button"
          data-testid="pace-top-next"
          aria-label={t.nextAria}
          onClick={() => step(1)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-sky-200 bg-white text-[15px] leading-none font-extrabold text-slate-600 shadow-sm transition-colors hover:border-blue-300 hover:text-blue-700 active:bg-sky-50"
        >
          ›
        </button>
      </div>
    </section>
  );
}
