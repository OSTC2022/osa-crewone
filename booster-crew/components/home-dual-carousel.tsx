"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";

export type HomeCrewSlide = { id: string; name: string; node: ReactNode; /** 점·데스크톱 전환 버튼의 읽기 이름(예: 무소속 빈 MY CREW CARD) — 없으면 "{name} 카드 보기" */ label?: string };

/**
 * 홈 상단 카드 캐러셀 — 다중 크루(최대 2개) 대응
 *
 *  · 모바일(<1024px): 신용카드 넘기듯 좌우 스와이프(snap-x mandatory)
 *      크루 1개 → [MY CARD] ↔ [MY CREW]  (2장 · 점 2개)
 *      크루 2개 → [MY CARD] ↔ [크루 1] ↔ [크루 2]  (3장 · 점 3개, + 공식 PB 카드가 있으면 뒤에 1장 더)
 *  · 데스크톱(≥1024px): 왼쪽 MY CARD 고정 · 오른쪽 내 크루 카드 슬라이드(크루 2개면 ‹ › 화살표·2점 인디케이터로 전환,
 *      크루 1개면 기존처럼 나란히 2단). 공식 인증 PB 카드가 있으면 아래(크루 1개면 3단)에 함께 보인다.
 */
export function HomeDualCarousel({
  crewCards,
  myCard,
  officialPbCard,
}: {
  crewCards: HomeCrewSlide[];
  myCard: ReactNode;
  officialPbCard?: ReactNode | null;
}) {
  const { m } = useI18n();
  const hm = m.home;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0); // 모바일 스와이프 인덱스
  const [crewIndex, setCrewIndex] = useState(0); // 데스크톱 오른쪽 크루 카드 인덱스

  const crewCount = crewCards.length;
  const slides: { id: string; label: string; node: ReactNode; kind: "my" | "crew" | "official"; crewIdx?: number }[] = [
    { id: "my", label: hm.carMyCard, node: myCard, kind: "my" },
    ...crewCards.map((c, i) => ({
      id: `crew-${c.id}`,
      label: c.label ?? formatMessage(hm.carCrewCard, { name: c.name }),
      node: c.node,
      kind: "crew" as const,
      crewIdx: i,
    })),
    ...(officialPbCard ? [{ id: "official", label: hm.carOfficialPb, node: officialPbCard, kind: "official" as const }] : []),
  ];
  const slideCount = slides.length;

  const onScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const width = el.clientWidth || 1;
    const next = Math.round(el.scrollLeft / width);
    setActive(Math.max(0, Math.min(next, slideCount - 1)));
  }, [slideCount]);

  function goTo(index: number) {
    const el = scrollerRef.current;
    if (!el) return;
    const width = el.clientWidth;
    el.scrollTo({ left: width * index, behavior: "smooth" });
    setActive(index);
  }

  function stepCrew(delta: number) {
    if (crewCount <= 1) return;
    setCrewIndex((cur) => (cur + delta + crewCount) % crewCount);
  }

  const desktopGridClass = crewCount === 1 && officialPbCard ? "lg:grid-cols-3" : "lg:grid-cols-2";

  return (
    <div className="relative">
      <section
        ref={scrollerRef}
        onScroll={onScroll}
        data-testid="home-dual-cards"
        data-slide-count={slideCount}
        data-crew-count={crewCount}
        aria-label={hm.carAria}
        className={`-mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:mx-0 lg:grid lg:overflow-visible lg:px-0 lg:pb-0 ${desktopGridClass}`}
      >
        {slides.map((s, i) => {
          const hiddenOnDesktop =
            s.kind === "crew" && crewCount > 1 && s.crewIdx !== crewIndex ? "lg:hidden" : "";
          const officialBelow = s.kind === "official" && crewCount > 1 ? "lg:col-span-2" : "";
          return (
            <div
              key={s.id}
              data-testid={`home-card-slide-${i}`}
              data-slide-id={s.id}
              data-slide-kind={s.kind}
              className={`flex w-full shrink-0 snap-center snap-always lg:w-auto lg:min-w-0 ${hiddenOnDesktop} ${officialBelow}`}
            >
              {s.node}
            </div>
          );
        })}
      </section>

      {/* 모바일 점 인디케이터 */}
      <div className="mt-2.5 flex items-center justify-center gap-1.5 lg:hidden" data-testid="home-card-dots">
        {slides.map((s, i) => (
          <button
            key={s.id}
            type="button"
            aria-label={s.label}
            aria-pressed={active === i}
            data-testid={`home-card-dot-${i}`}
            onClick={() => goTo(i)}
            className={`h-2 rounded-full transition-all ${
              active === i ? "w-5 bg-blue-600" : "w-2 bg-slate-300 hover:bg-slate-400"
            }`}
          />
        ))}
      </div>

      {/* 데스크톱 크루 카드 전환 (크루가 2개일 때만 — ‹ › 화살표 + 점 2개) */}
      {crewCount > 1 ? (
        <div
          className="mt-3 hidden items-center justify-center gap-2 lg:flex"
          data-testid="home-desktop-crew-nav"
          role="tablist"
          aria-label={hm.carCrewSwitchAria}
        >
          <button
            type="button"
            data-testid="home-desktop-crew-prev"
            aria-label={hm.carPrev}
            onClick={() => stepCrew(-1)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-sky-200 bg-white text-[13px] font-extrabold text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700"
          >
            ‹
          </button>
          {crewCards.map((c, i) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={crewIndex === i}
              aria-label={c.label ?? formatMessage(hm.carCrewCard, { name: c.name })}
              data-testid={`home-desktop-crew-dot-${i}`}
              onClick={() => setCrewIndex(i)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-extrabold transition-colors ${
                crewIndex === i
                  ? "border-blue-400 bg-blue-50 text-blue-700"
                  : "border-sky-100 bg-white text-slate-500 hover:border-sky-300 hover:text-blue-700"
              }`}
            >
              <span
                className={`h-2 rounded-full transition-all ${crewIndex === i ? "w-4 bg-blue-600" : "w-2 bg-slate-300"}`}
                aria-hidden="true"
              />
              {c.name}
            </button>
          ))}
          <button
            type="button"
            data-testid="home-desktop-crew-next"
            aria-label={hm.carNext}
            onClick={() => stepCrew(1)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-sky-200 bg-white text-[13px] font-extrabold text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700"
          >
            ›
          </button>
        </div>
      ) : null}
    </div>
  );
}
