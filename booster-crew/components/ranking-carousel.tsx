"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

export type RankingCarouselSlide = {
  id: string;
  /** 탭 버튼에 보이는 이름 (예: "마일리지 랭킹") */
  label: string;
  /** 탭 앞 이모지 (예: "🏅") */
  icon?: string;
  node: ReactNode;
};

/**
 * 크루방 메인 하단 — 랭킹 카드 좌우 슬라이드 캐러셀
 *  · 모바일: 신용카드 넘기듯 좌우 스와이프 (snap-x mandatory)
 *  · PC·모바일 모두: 위 탭(마일리지 랭킹 ↔ 출석 랭킹) · ‹ › 화살표 · 아래 점 인디케이터로 전환
 *  · 카드 높이는 두 장이 같도록 늘어나고(stretch), 각 카드 내용은 h-full 로 채운다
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

  // 스크롤 위치에서 가장 가까운 카드 = 활성 카드 (스와이프와 탭·화살표·점 상태를 한 곳으로)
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
      {/* 탭 전환 + ‹ › 화살표 */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="랭킹 카드 전환"
          className="flex min-w-0 items-center gap-1 rounded-full bg-sky-50/80 p-1 ring-1 ring-sky-100"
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
              className={`inline-flex min-w-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[11.5px] font-extrabold whitespace-nowrap transition-colors sm:px-3 sm:text-[12px] ${
                active === i
                  ? "bg-white text-blue-700 shadow-[0_4px_12px_-6px_rgba(37,99,235,0.45)] ring-1 ring-sky-200"
                  : "text-slate-500 hover:text-blue-700"
              }`}
            >
              {slide.icon ? <span aria-hidden="true">{slide.icon}</span> : null}
              {slide.label}
            </button>
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-testid="ranking-carousel-prev"
            aria-label="이전 랭킹 카드"
            onClick={() => step(-1)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-sky-200 bg-white text-[14px] font-extrabold text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700"
          >
            ‹
          </button>
          <button
            type="button"
            data-testid="ranking-carousel-next"
            aria-label="다음 랭킹 카드"
            onClick={() => step(1)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-sky-200 bg-white text-[14px] font-extrabold text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700"
          >
            ›
          </button>
        </div>
      </div>

      {/* 좌우 스와이프 카드 트랙 — 바깥 틀 높이는 활성 카드 높이에 맞춘다 */}
      <div
        className="mt-3 transition-[height] duration-200 ease-out"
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

      {/* 점 인디케이터 */}
      <div className="mt-2.5 flex items-center justify-center gap-1.5" data-testid="ranking-carousel-dots">
        {slides.map((slide, i) => (
          <button
            key={slide.id}
            type="button"
            aria-label={`${slide.label} 보기`}
            aria-pressed={active === i}
            data-testid={`ranking-carousel-dot-${slide.id}`}
            onClick={() => goTo(i)}
            className={`h-2 rounded-full transition-all ${
              active === i ? "w-5 bg-blue-600" : "w-2 bg-slate-300 hover:bg-slate-400"
            }`}
          />
        ))}
      </div>
    </div>
  );
}
