"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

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

/**
 * 크루방 메인 하단 — 랭킹 카드 좌우 슬라이드 캐러셀 (초컴팩트 상단)
 *  · 2줄: 똑같은 50:50 너비의 세그먼트 탭(마일리지 랭킹 ↔ 출석 랭킹) + 컴팩트 ‹ › 화살표
 *  · 3줄: 활성 슬라이드의 컴팩트 바 (🎁 이번 달 상품 · 룰렛 진입 칩)
 *  · 모바일: 신용카드 넘기듯 좌우 스와이프 (snap-x mandatory) — 카드 높이는 활성 카드에 맞춘다
 *  · 점 인디케이터는 2개 탭과 중복이라 제거 (세로 여백 절약 → 포디움이 첫 화면에 더 잘 보임)
 */
export function RankingCarousel({ slides }: { slides: RankingCarouselSlide[] }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  // 카드 높이 — 두 카드의 내용 길이가 달라도 활성 카드 높이에 맞춰 보여 준다 (출석 카드 아래 거대한 빈 공간 방지)
  const [heights, setHeights] = useState<number[]>([]);
  const count = slides.length;

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const measure = () => {
      const next = Array.from(el.children).map((child) => (child as HTMLElement).offsetHeight);
      setHeights((prev) => (prev.length === next.length && prev.every((h, i) => h === next[i]) ? prev : next));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    Array.from(el.children).forEach((child) => ro.observe(child));
    return () => ro.disconnect();
  }, []);

  // 스크롤 위치에서 가장 가까운 카드 = 활성 카드 (스와이프와 탭·화살표 상태를 한 곳으로)
  const onScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || el.children.length === 0) return;
    const baseLeft = el.getBoundingClientRect().left;
    let best = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < el.children.length; i += 1) {
      const child = el.children[i] as HTMLElement;
      const dist = Math.abs(child.getBoundingClientRect().left - baseLeft);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    const clamped = Math.max(0, Math.min(best, count - 1));
    setActive((cur) => (cur === clamped ? cur : clamped));
  }, [count]);

  function goTo(index: number) {
    const el = scrollerRef.current;
    if (!el) return;
    const target = Math.max(0, Math.min(index, count - 1));
    const child = el.children[target] as HTMLElement | undefined;
    if (child) {
      const left = child.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
      el.scrollTo({ left, behavior: "smooth" });
    }
    setActive(target);
  }

  function step(delta: number) {
    if (count <= 1) return;
    goTo((((active + delta) % count) + count) % count);
  }

  return (
    <div
      className="relative"
      data-testid="ranking-carousel-wrap"
      data-active-slide={slides[active]?.id ?? ""}
    >
      {/* 2줄 — 50:50 세그먼트 탭 + 컴팩트 ‹ › 화살표 */}
      <div className="mt-2 flex items-center gap-1.5">
        <div
          role="tablist"
          aria-label="랭킹 카드 전환"
          className="grid min-w-0 flex-1 grid-cols-2 gap-1 rounded-xl bg-sky-50/80 p-1 ring-1 ring-sky-100"
        >
          {slides.map((slide, i) => (
            <button
              key={slide.id}
              type="button"
              role="tab"
              aria-selected={active === i}
              aria-controls={`ranking-slide-${slide.id}`}
              data-testid={`ranking-tab-${slide.id}`}
              onClick={() => goTo(i)}
              className={`inline-flex min-w-0 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[12px] font-extrabold whitespace-nowrap transition-colors ${
                active === i
                  ? "bg-white text-blue-700 shadow-[0_4px_12px_-6px_rgba(37,99,235,0.45)] ring-1 ring-sky-200"
                  : "text-slate-500 hover:text-blue-700"
              }`}
            >
              {slide.icon ? <span aria-hidden="true">{slide.icon}</span> : null}
              <span className="truncate">{slide.label}</span>
            </button>
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-testid="ranking-carousel-prev"
            aria-label="이전 랭킹 카드"
            onClick={() => step(-1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-sky-200 bg-white text-[13px] font-extrabold text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700"
          >
            ‹
          </button>
          <button
            type="button"
            data-testid="ranking-carousel-next"
            aria-label="다음 랭킹 카드"
            onClick={() => step(1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-sky-200 bg-white text-[13px] font-extrabold text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700"
          >
            ›
          </button>
        </div>
      </div>

      {/* 3줄 — 활성 슬라이드의 컴팩트 바 (🎁 이번 달 상품 · 룰렛 진입 칩) */}
      {slides[active]?.bar ? (
        <div className="mt-2" data-testid="ranking-active-bar">
          {slides[active].bar}
        </div>
      ) : null}

      {/* 좌우 스와이프 카드 트랙 — 바깥 틀 높이는 활성 카드 높이에 맞춘다 */}
      <div
        className="mt-2 transition-[height] duration-200 ease-out"
        data-testid="ranking-carousel-viewport"
        style={heights.length > 0 ? { height: heights[active] ?? undefined } : undefined}
      >
        <div
          ref={scrollerRef}
          onScroll={onScroll}
          data-testid="ranking-carousel"
          data-slide-count={count}
          aria-label="마일리지 랭킹 · 출석 랭킹 카드"
          className="-mx-1 flex h-full snap-x snap-mandatory items-start gap-3 overflow-x-auto overflow-y-hidden px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {slides.map((slide) => (
            <section
              key={slide.id}
              id={`ranking-slide-${slide.id}`}
              role="tabpanel"
              aria-label={slide.label}
              data-testid={`ranking-slide-${slide.id}`}
              data-slide-id={slide.id}
              className="w-full shrink-0 snap-center snap-always"
            >
              {slide.node}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
