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
  type TouchEvent as ReactTouchEvent,
} from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import { ROOM_SWIPE_IGNORE_ATTR } from "@/lib/room-swipe";
import {
  buildRoomCardTrack,
  cardRealToTrack,
  nearestCardTrack,
  resolveCardTrackSettle,
  stepCardTarget,
  wrapCardIndex,
  type RoomCardSlideId,
} from "@/lib/room-card-slider";

export type RoomHeroCardSlide = {
  id: RoomCardSlideId;
  label: string;
  content: ReactNode;
};

/** SSR 에서는 useEffect, 브라우저에서는 useLayoutEffect — 첫 페인트 전에 1번 슬라이드로 정렬한다 */
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** 스크롤이 멈췄다고 볼 때까지의 정지 대기(ms) — scrollend 미지원 브라우저 폴백 */
const SCROLL_SETTLE_DELAY_MS = 130;

/**
 * 크루방 MY CREW CARD 하단 3장 무한 순환 슬라이드 — 마일리지 → 출석 → 크루 메인 대회
 *
 *  · 트랙: [clone(3), 1, 2, 3, clone(1)] — 각 칸이 컨테이너 폭 100% 인 가로 스크롤(snap-x mandatory)
 *  · 3번에서 오른쪽으로 밀면(또는 ›) clone(1) 로 넘어간 뒤 멈추면 실제 1번으로 즉시 점프(seamless)
 *  · 1번에서 왼쪽으로 밀면(또는 ‹) clone(3) 로 넘어간 뒤 멈추면 실제 3번으로 즉시 점프
 *  · 트랙이 5칸(3장 + 복제 2장)을 모두 품으므로 카드 높이는 항상 가장 큰 슬라이드 높이로 균일하다
 *  · 점 인디케이터 · ‹ › 버튼 · 키보드 ←/→ 모두 지원
 *  · 바깥 크루방 메뉴 스와이프(CrewRoomSwipeArea)가 이 슬라이드의 가로 스와이프를 절대 가로채지 않도록
 *    data-room-swipe-ignore 속성 + 터치 이벤트 stopPropagation 을 이중으로 건다
 */
export function RoomHeroCardSlider({
  slides,
  testId = "room-hero-card-slider",
}: {
  slides: RoomHeroCardSlide[];
  testId?: string;
}) {
  const { m } = useI18n();
  const rh = m.roomHeader;
  const count = slides.length;
  const track = useMemo(() => buildRoomCardTrack(count), [count]);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const activeRealRef = useRef(0);
  const trackPosRef = useRef(1);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeReal, setActiveRealState] = useState(0);
  const [aligned, setAligned] = useState(false);

  const setActive = useCallback((next: number) => {
    activeRealRef.current = next;
    setActiveRealState(next);
  }, []);

  /** 스크롤이 멈춘 칸을 해석 — 복제 칸이면 같은 내용의 실제 칸으로 즉시(애니메이션 없이) 점프 */
  const settle = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const width = el.clientWidth;
    if (width <= 0) return;
    const idx = nearestCardTrack(el.scrollLeft, width, count);
    const res = resolveCardTrackSettle(idx, count);
    if (res.jumpToTrack != null) {
      el.scrollLeft = width * res.jumpToTrack;
      trackPosRef.current = res.jumpToTrack;
    } else {
      trackPosRef.current = idx;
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

  // 첫 정렬: 트랙 인덱스 1(실제 1번 = 마일리지)에서 시작 — SSR 에서는 숨겨 두었다가 정렬 직후 보여 준다
  useIsomorphicLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const align = () => {
      const width = el.clientWidth;
      if (width > 0) el.scrollLeft = width; // track index 1 = 1번 슬라이드
    };
    align();
    trackPosRef.current = 1;
    setAligned(true);
    if (el.clientWidth <= 0) {
      const raf = requestAnimationFrame(align);
      return () => cancelAnimationFrame(raf);
    }
    return undefined;
  }, [count]);

  // 복제 칸(inert · aria-hidden)은 같은 내용의 사본이므로 data-testid 를 남기지 않는다
  useIsomorphicLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.querySelectorAll('[data-clone="1"] [data-testid]').forEach((node) => node.removeAttribute("data-testid"));
  });

  // 폭이 바뀌면(회전 · 리사이즈) 현재 슬라이드 위치를 즉시 다시 맞춘다
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const width = el.clientWidth;
      if (width > 0 && !settleTimerRef.current) {
        const expected = width * trackPosRef.current;
        if (Math.abs(el.scrollLeft - expected) > 1) el.scrollLeft = expected;
      }
    });
    ro.observe(el);
    Array.from(el.children).forEach((child) => ro.observe(child));
    return () => ro.disconnect();
  }, [count]);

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
      const { targetReal, targetTrack } = stepCardTarget(cur, dir, count);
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
      const target = wrapCardIndex(targetRaw, 0, count);
      const cur = activeRealRef.current;
      if (target === cur) return;
      const forward = wrapCardIndex(target - cur, 0, count);
      const backward = count - forward;
      setActive(target);
      let targetTrack = cardRealToTrack(target, count);
      if (forward === 1 && cur === count - 1) targetTrack = count + 1; // 3번 → 1번 (clone 1 경유)
      else if (backward === 1 && cur === 0) targetTrack = 0; // 1번 → 3번 (clone 3 경유)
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

  // 이 슬라이드 안의 터치는 바깥 크루방 메뉴 스와이프로 전파하지 않는다(이중 방어)
  const stopTouch = (e: ReactTouchEvent<HTMLElement>) => e.stopPropagation();

  if (count === 0) return null;
  const activeSlide = slides[activeReal] ?? slides[0];

  return (
    <section
      {...{ [ROOM_SWIPE_IGNORE_ATTR]: "1" }}
      data-testid={testId}
      data-active-slide={activeSlide?.id ?? ""}
      data-active-index={activeReal + 1}
      data-slide-count={count}
      aria-roledescription="carousel"
      aria-label={rh.cardSliderAria}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onTouchStart={stopTouch}
      onTouchMove={stopTouch}
      onTouchEnd={stopTouch}
      onTouchCancel={stopTouch}
      className="relative mt-2.5 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
    >
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        data-testid="room-hero-card-track"
        data-track-count={track.length}
        className="flex snap-x snap-mandatory items-stretch overflow-x-auto overflow-y-hidden rounded-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{ visibility: aligned ? "visible" : "hidden" }}
      >
        {track.map((slot) => {
          const slide = slides[slot.realIndex];
          if (!slide) return null;
          const isActive = !slot.isClone && slot.realIndex === activeReal;
          return (
            <div
              key={`${slot.key}-${slide.id}`}
              data-testid={slot.isClone ? `room-hero-card-clone-${slot.realIndex + 1}` : `room-hero-card-slide-${slot.realIndex + 1}`}
              data-slide-id={slide.id}
              data-slide-index={slot.realIndex + 1}
              data-clone={slot.isClone ? "1" : undefined}
              data-active={isActive ? "1" : undefined}
              aria-hidden={slot.isClone ? true : undefined}
              inert={slot.isClone ? true : undefined}
              role={slot.isClone ? undefined : "group"}
              aria-roledescription={slot.isClone ? undefined : "slide"}
              aria-label={slot.isClone ? undefined : slide.label}
              className="flex w-full min-w-0 shrink-0 snap-center snap-always"
            >
              <div className="flex min-w-0 flex-1 flex-col">{slide.content}</div>
            </div>
          );
        })}
      </div>

      {/* 하단 내비게이션 — ‹ ● ● ● › */}
      <div className="mt-1.5 flex items-center justify-center gap-1.5" data-testid="room-hero-card-nav">
        <button
          type="button"
          data-testid="room-hero-card-prev"
          aria-label={rh.cardSliderPrevAria}
          onClick={() => step(-1)}
          className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-sky-100 bg-white/90 text-[13px] leading-none font-extrabold text-slate-500 shadow-sm transition-colors hover:border-blue-300 hover:text-blue-700 active:bg-sky-50"
        >
          ‹
        </button>
        <div className="flex items-center gap-1" role="tablist" aria-label={rh.cardSliderAria}>
          {slides.map((slide, i) => {
            const selected = i === activeReal;
            return (
              <button
                key={slide.id}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-label={formatMessage(rh.cardSliderDotAria, { n: i + 1, label: slide.label })}
                data-testid={`room-hero-card-dot-${i + 1}`}
                data-active={selected ? "1" : undefined}
                onClick={() => goToReal(i)}
                className={`h-1.5 rounded-full transition-all ${
                  selected ? "w-5 bg-blue-600" : "w-1.5 bg-slate-300 hover:bg-slate-400"
                }`}
              />
            );
          })}
        </div>
        <button
          type="button"
          data-testid="room-hero-card-next"
          aria-label={rh.cardSliderNextAria}
          onClick={() => step(1)}
          className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-sky-100 bg-white/90 text-[13px] leading-none font-extrabold text-slate-500 shadow-sm transition-colors hover:border-blue-300 hover:text-blue-700 active:bg-sky-50"
        >
          ›
        </button>
      </div>
    </section>
  );
}
