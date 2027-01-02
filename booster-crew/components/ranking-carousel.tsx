"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
} from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import {
  buildRoomCardTrack,
  cardRealToTrack,
  nearestCardTrack,
  resolveCardTrackSettle,
  stepCardTarget,
  wrapCardIndex,
} from "@/lib/room-card-slider";
import { ROOM_SWIPE_IGNORE_ATTR } from "@/lib/room-swipe";

export type RankingCarouselSlide = {
  id: string;
  /** 탭 버튼에 보이는 이름 (예: "마일리지 랭킹") */
  label: string;
  /** 탭 앞 이모지 (예: "🏅") */
  icon?: string;
  /** 탭 바로 아래 컴팩트 바 (예: 🎁 이번 달 상품 · 🎡 룰렛 칩) — 활성 슬라이드 것만 보인다 */
  bar?: ReactNode;
  node: ReactNode;
};

/** SSR 에서는 useEffect, 브라우저에서는 useLayoutEffect — 첫 페인트 전에 1번 슬라이드로 정렬한다 */
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** 스크롤이 멈췄다고 볼 때까지의 정지 대기(ms) — scrollend 미지원 브라우저 폴백 */
const SCROLL_SETTLE_DELAY_MS = 130;

/**
 * 크루방 「🏅 크루방 월간 랭킹」 카드 슬라이드 캐러셀 (초컴팩트 상단)
 *
 *  · 슬라이드 수는 2~4장(마일리지 → 출석 → Sub-3 vs 크루원, 이벤트 진행 중이면 앞에 이벤트) — 순서는 호출부가 정한다
 *  · 무한 순환 트랙: [clone(마지막), 1, 2, …, N, clone(첫 번째)] (lib/room-card-slider.ts)
 *      - 마지막에서 오른쪽으로 밀면(또는 ›) clone(1) 로 넘어간 뒤 멈추면 실제 1번으로 즉시 점프(seamless)
 *      - 첫 번째에서 왼쪽으로 밀면(또는 ‹) clone(마지막) 로 넘어간 뒤 멈추면 실제 마지막으로 즉시 점프
 *      - ‹ › 버튼은 한 칸씩 양방향 순환(마지막 → 첫 번째, 첫 번째 → 마지막)
 *  · 탭 줄: 슬라이드가 많아 한 줄에 다 안 들어가면 가로 스크롤되고, 활성 탭이 가운데로 자동 정렬된다
 *  · 모바일: 신용카드 넘기듯 좌우 스와이프 (snap-x mandatory) — 카드 높이는 활성 카드에 맞춘다
 *  · 활성 슬라이드의 컴팩트 바(🎁 이번 달 상품 · 룰렛 진입 칩 등)는 탭 줄 바로 아래에 보인다
 *  · 바깥 크루방 메뉴 스와이프(CrewRoomSwipeArea)가 이 슬라이드의 가로 스와이프를 절대 가로채지 않도록
 *    data-room-swipe-ignore 속성 + 터치 이벤트 stopPropagation 을 이중으로 건다
 */
export function RankingCarousel({ slides }: { slides: RankingCarouselSlide[] }) {
  const { m } = useI18n();
  const rp = m.crewRoomPage;
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const tabStripRef = useRef<HTMLDivElement | null>(null);
  const activeRealRef = useRef(0);
  const trackPosRef = useRef(1);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [active, setActiveState] = useState(0);
  // 카드 높이 — 슬라이드마다 내용 길이가 달라도 활성 카드 높이에 맞춰 보여 준다 (빈 공간 방지)
  const [heights, setHeights] = useState<number[]>([]);
  const [aligned, setAligned] = useState(false);
  const count = slides.length;
  const track = useMemo(() => buildRoomCardTrack(count), [count]);

  const setActive = useCallback((next: number) => {
    activeRealRef.current = next;
    setActiveState(next);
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

  // 첫 정렬: 트랙 인덱스 1(실제 1번 슬라이드)에서 시작 — SSR 에서는 숨겨 두었다가 정렬 직후 보여 준다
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

  // 복제 칸(inert · aria-hidden)은 같은 내용의 사본이므로 data-testid · id 를 남기지 않는다 (중복 id/testid 방지)
  useIsomorphicLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.querySelectorAll('[data-clone="1"] [data-testid]').forEach((node) => node.removeAttribute("data-testid"));
    el.querySelectorAll('[data-clone="1"] [id]').forEach((node) => node.removeAttribute("id"));
  });

  // 카드 높이 측정 — 실제 슬라이드 칸(복제 칸 제외)의 높이만 슬라이드 순서대로 모은다
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const measure = () => {
      const next = new Array<number>(count).fill(0);
      Array.from(el.children).forEach((child, i) => {
        const slot = track[i];
        if (!slot || slot.isClone) return;
        next[slot.realIndex] = (child as HTMLElement).offsetHeight;
      });
      setHeights((prev) => (prev.length === next.length && prev.every((h, i) => h === next[i]) ? prev : next));
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(measure);
      ro.observe(el);
      Array.from(el.children).forEach((child) => ro?.observe(child));
    }
    return () => ro?.disconnect();
  }, [count, track]);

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

  // 활성 탭이 탭 줄 밖으로 밀려 있으면 가운데로 부드럽게 스크롤 (페이지 세로 스크롤은 건드리지 않는다)
  useEffect(() => {
    const strip = tabStripRef.current;
    if (!strip || strip.scrollWidth <= strip.clientWidth) return;
    const btn = strip.querySelector<HTMLElement>(`[data-slide-tab="${active}"]`);
    if (!btn) return;
    const target = btn.offsetLeft - (strip.clientWidth - btn.offsetWidth) / 2;
    strip.scrollTo({ left: Math.max(0, target), behavior: "smooth" });
  }, [active, count]);

  const step = useCallback(
    (dir: 1 | -1) => {
      const el = scrollerRef.current;
      if (!el || count <= 1) return;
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
      if (!el || count <= 0) return;
      const width = el.clientWidth;
      if (width <= 0) return;
      const target = wrapCardIndex(targetRaw, 0, count);
      const cur = activeRealRef.current;
      if (target === cur) return;
      const forward = wrapCardIndex(target - cur, 0, count);
      const backward = count - forward;
      setActive(target);
      let targetTrack = cardRealToTrack(target, count);
      if (forward === 1 && cur === count - 1) targetTrack = count + 1; // 마지막 → 첫 번째 (clone 1 경유)
      else if (backward === 1 && cur === 0) targetTrack = 0; // 첫 번째 → 마지막 (clone 마지막 경유)
      el.scrollTo({ left: width * targetTrack, behavior: "smooth" });
    },
    [count, setActive],
  );

  // 이 슬라이드 안의 터치는 바깥 크루방 메뉴 스와이프로 전파하지 않는다(이중 방어)
  const stopTouch = (e: ReactTouchEvent<HTMLElement>) => e.stopPropagation();

  if (count === 0) return null;
  const activeSlide = slides[active] ?? slides[0];

  return (
    <div
      data-testid="ranking-carousel-wrap"
      data-active-slide={activeSlide?.id ?? ""}
      data-slide-count={count}
    >
      {/* 탭 줄 — 슬라이드가 많으면 가로 스크롤 + 활성 탭 자동 정렬, 오른쪽에 컴팩트 ‹ › 화살표 */}
      <div className="mt-2 flex items-center gap-1.5">
        <div
          ref={tabStripRef}
          role="tablist"
          aria-label={rp.rankingCarouselAria}
          className="relative flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-xl bg-sky-50/80 p-1 ring-1 ring-sky-100 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {slides.map((slide, i) => (
            <button
              key={slide.id}
              type="button"
              role="tab"
              aria-selected={active === i}
              aria-controls={`ranking-slide-${slide.id}`}
              data-testid={`ranking-tab-${slide.id}`}
              data-slide-tab={i}
              onClick={() => goToReal(i)}
              className={`inline-flex shrink-0 items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-extrabold whitespace-nowrap transition-colors ${
                active === i
                  ? "bg-white text-blue-700 shadow-[0_4px_12px_-6px_rgba(37,99,235,0.45)] ring-1 ring-sky-200"
                  : "text-slate-500 hover:text-blue-700"
              }`}
            >
              {slide.icon ? <span aria-hidden="true">{slide.icon}</span> : null}
              <span>{slide.label}</span>
            </button>
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-testid="ranking-carousel-prev"
            aria-label={rp.rankingCarouselPrev}
            onClick={() => step(-1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-sky-200 bg-white text-[13px] font-extrabold text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700"
          >
            ‹
          </button>
          <button
            type="button"
            data-testid="ranking-carousel-next"
            aria-label={rp.rankingCarouselNext}
            onClick={() => step(1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-sky-200 bg-white text-[13px] font-extrabold text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700"
          >
            ›
          </button>
        </div>
      </div>

      {/* 활성 슬라이드의 컴팩트 바 (🎁 이번 달 상품 · 룰렛 진입 칩 등) */}
      {activeSlide?.bar ? (
        <div className="mt-2" data-testid="ranking-active-bar" data-bar-slide={activeSlide.id}>
          {activeSlide.bar}
        </div>
      ) : null}

      {/* 무한 순환 트랙 — [clone(마지막), 1, 2, …, N, clone(첫)] · 바깥 틀 높이는 활성 카드 높이에 맞춘다 */}
      <div
        className="mt-2 transition-[height] duration-200 ease-out"
        data-testid="ranking-carousel-viewport"
        style={heights.length > 0 ? { height: heights[active] ?? undefined } : undefined}
      >
        <section
          {...{ [ROOM_SWIPE_IGNORE_ATTR]: "1" }}
          aria-roledescription="carousel"
          aria-label={rp.rankingCarouselAria}
          onTouchStart={stopTouch}
          onTouchMove={stopTouch}
          onTouchEnd={stopTouch}
          onTouchCancel={stopTouch}
        >
          <div
            ref={scrollerRef}
            onScroll={handleScroll}
            data-testid="ranking-carousel"
            data-slide-count={count}
            data-track-count={track.length}
            aria-label={rp.rankingCarouselAria}
            className="flex h-full snap-x snap-mandatory items-start overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            style={{ visibility: aligned ? "visible" : "hidden" }}
          >
            {track.map((slot) => {
              const slide = slides[slot.realIndex];
              if (!slide) return null;
              return (
                <div
                  key={`${slot.key}-${slide.id}`}
                  id={slot.isClone ? undefined : `ranking-slide-${slide.id}`}
                  role={slot.isClone ? undefined : "tabpanel"}
                  aria-label={slot.isClone ? undefined : slide.label}
                  aria-hidden={slot.isClone ? true : undefined}
                  inert={slot.isClone ? true : undefined}
                  data-testid={slot.isClone ? `ranking-slide-clone-${slot.realIndex}` : `ranking-slide-${slide.id}`}
                  data-slide-id={slide.id}
                  data-clone={slot.isClone ? "1" : undefined}
                  data-active-slide={!slot.isClone && slot.realIndex === active ? "1" : undefined}
                  className="w-full min-w-0 shrink-0 snap-center snap-always"
                >
                  {slide.node}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
