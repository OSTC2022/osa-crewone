"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { AttendanceRankingCard, MileageRankingCard } from "@/components/crew-ranking-cards";
import { RoomEventCard, Sub3BattleCard } from "@/components/crew-ranking-extra-cards";
import { RankingCarousel, type RankingCarouselSlide } from "@/components/ranking-carousel";
import { RankingPrizeRow } from "@/components/ranking-prize-box";
import {
  createCrewMonthlyRankingCache,
  fetchCrewMonthlyRankingPayload,
  isMonthKey,
  monthLabel,
  monthlyRankingNeighborMonths,
  shiftMonth,
  syncCrewMonthlyRankingSharedSettings,
  type CrewMonthlyRankingCache,
  type CrewMonthlyRankingPayload,
} from "@/lib/crew-monthly-ranking";
import { getMessages } from "@/lib/i18n/messages";
import type { RoomEventSummary } from "@/lib/room-event";
import { resolveRoomRankingSlideOrder } from "@/lib/room-ranking-slides";

/**
 * 크루방 「🏅 크루방 월간 랭킹」 패널 — 달력 ◀ ▶ 즉시 전환
 *
 *  · 첫 진입은 room/page.tsx 가 SSR 로 계산한 initial Payload 로 그대로 그린다 (깜빡임 0 · 초기 속도 유지)
 *  · ◀ ▶ 클릭 시 전체 페이지 이동(Next Link · SSR 재로딩) 없이
 *      GET /api/crews/[id]/monthly-ranking?month=YYYY-MM 만 불러 그 달 랭킹 카드·상품·룰렛 링크를 바꿔 끼운다
 *  · 누르는 즉시 달 라벨을 낙관적으로 바꾸고 카드 영역을 살짝 흐리게(opacity-60) + 스피너를 보여 준다
 *  · 주소창은 window.history.replaceState 로 ?tab=ranking&month=YYYY-MM 만 동기화 (새로고침해도 그 달 유지)
 *  · 인메모리 달별 LRU 캐시 → 한 번 본 달로 돌아오면 0ms 즉시 전환
 *  · 현재 달을 그린 직후 이전 달(prevMonth)과 가능하면 다음 달(nextMonth)을 백그라운드 프리페치 → 첫 클릭도 체감 즉시
 *  · 연속 클릭은 최신 요청 번호(seq)로 늦게 온 응답을 무시하고, 언마운트 시 진행 중 요청을 abort 한다
 *  · 기존 마크업·data-testid·i18n(KO/EN) 유지 — 상품 저장(RankingPrizeRow → router.refresh)으로 새 SSR props 가 오면
 *    그 달 데이터는 서버 값(initial)을 우선 보여 주고 캐시에도 반영한다
 *  · 슬라이드 탭 순서(lib/room-ranking-slides.ts)
 *      평소: 마일리지 → 출석 → Sub-3 vs 크루원
 *      이벤트(챌린지) 진행 중: 이벤트 → 마일리지 → 출석 → Sub-3 vs 크루원
 *    좌우 스와이프·‹ › 버튼 모두 양방향 순환(마지막 ↔ 첫 번째)
 */
export function CrewMonthlyRankingPanel({
  crewId,
  viewerId,
  canEditRankingPrize,
  locale,
  initial,
  activeEvent = null,
}: {
  crewId: string;
  viewerId: string;
  /** 크루장·운영진·플랫폼 총관리자 — 🎁 상품 입력/수정 버튼 표시 */
  canEditRankingPrize: boolean;
  locale?: string | null;
  /** SSR 첫 렌더 Payload — room/page.tsx 와 API 가 같은 로더로 계산한 값 */
  initial: CrewMonthlyRankingPayload;
  /** 진행 중인 이벤트(챌린지) 요약 — 있으면 캐러셀 맨 앞에 「이벤트」 슬라이드가 추가된다 */
  activeEvent?: RoomEventSummary | null;
}) {
  const rp = getMessages(locale).crewRoomPage;
  const rc = getMessages(locale).crewRanking;
  const currentMonthKey = initial.currentMonthKey;
  // 지금 고른 달(라벨은 즉시 갱신) — 화면 카드는 그 달 데이터가 도착하면 바뀐다
  const [selectionMonth, setSelectionMonth] = useState(initial.monthKey);
  // 마지막으로 화면에 올린 Payload — 새 달을 받는 동안 이전 달 카드를 흐리게 유지한다
  const [loaded, setLoaded] = useState<CrewMonthlyRankingPayload>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cacheRef = useRef<CrewMonthlyRankingCache | null>(null);
  const inflightRef = useRef<Map<string, Promise<CrewMonthlyRankingPayload>>>(new Map());
  const controllersRef = useRef<Set<AbortController>>(new Set());
  const seqRef = useRef(0);

  // SSR Payload 를 캐시에 심는다. 상품 저장 → router.refresh() 로 새 props 가 오면 그 달 캐시와
  // 다른 달 캐시의 상품·룰렛 설정(달과 무관한 크루 설정)도 최신값으로 맞춘다.
  useEffect(() => {
    if (!cacheRef.current) {
      cacheRef.current = createCrewMonthlyRankingCache(initial);
    } else {
      cacheRef.current.set(initial);
      syncCrewMonthlyRankingSharedSettings(cacheRef.current, initial);
    }
  }, [initial]);

  // 언마운트 시 진행 중 요청 정리
  useEffect(() => {
    const controllers = controllersRef.current;
    const inflight = inflightRef.current;
    return () => {
      for (const controller of controllers) controller.abort();
      controllers.clear();
      inflight.clear();
    };
  }, []);

  // 같은 달 요청은 하나로 합친다 (프리페치와 클릭이 겹쳐도 API 를 두 번 부르지 않는다)
  const loadMonth = useCallback(
    (target: string): Promise<CrewMonthlyRankingPayload> => {
      const cached = cacheRef.current?.get(target);
      if (cached) return Promise.resolve(cached);
      const pending = inflightRef.current.get(target);
      if (pending) return pending;
      const controller = new AbortController();
      controllersRef.current.add(controller);
      const promise = fetchCrewMonthlyRankingPayload(crewId, target, controller.signal)
        .then((payload) => {
          const cache = cacheRef.current;
          if (cache) {
            cache.set(payload);
            syncCrewMonthlyRankingSharedSettings(cache, payload);
          }
          return payload;
        })
        .finally(() => {
          inflightRef.current.delete(target);
          controllersRef.current.delete(controller);
        });
      inflightRef.current.set(target, promise);
      return promise;
    },
    [crewId],
  );

  // 화면에 보이는 Payload — 지금 고른 달이 SSR 이 준 달과 같으면 서버값(initial, refresh 반영)을 우선한다
  const display = initial.monthKey === selectionMonth ? initial : loaded;

  // 보이는 달이 바뀔 때마다 이웃 달(이전 달 · 가능하면 다음 달)을 백그라운드로 미리 받아 둔다
  useEffect(() => {
    const shownMonth = display.monthKey;
    for (const target of monthlyRankingNeighborMonths(shownMonth, currentMonthKey)) {
      if (target === shownMonth) continue;
      if (cacheRef.current?.has(target)) continue;
      void loadMonth(target).catch(() => undefined);
    }
  }, [display.monthKey, currentMonthKey, loadMonth]);

  function syncMonthToUrl(month: string) {
    if (typeof window === "undefined") return;
    const url = `${window.location.pathname}?tab=ranking&month=${encodeURIComponent(month)}`;
    window.history.replaceState(null, "", url);
  }

  function selectMonth(target: string) {
    if (!isMonthKey(target) || target > currentMonthKey) return;
    if (target === selectionMonth) return;
    seqRef.current += 1;
    const seq = seqRef.current;
    const shown = display;
    setSelectionMonth(target);
    setError(null);
    syncMonthToUrl(target);

    const cached = cacheRef.current?.get(target);
    if (cached) {
      // 한 번 본 달(또는 프리페치로 받아 둔 달) → 0ms 즉시 전환
      setLoaded(cached);
      setLoading(false);
      return;
    }

    setLoaded(shown);
    setLoading(true);
    loadMonth(target)
      .then((payload) => {
        if (seq !== seqRef.current) return; // 그 사이 다른 달을 눌렀다 → 늦게 온 응답은 버린다
        setLoaded(payload);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (seq !== seqRef.current) return;
        setLoading(false);
        if (err instanceof DOMException && err.name === "AbortError") return;
        // 실패 → 직전에 보던 달로 되돌리고 안내 문구를 남긴다
        const revertTo = shown.monthKey;
        setSelectionMonth(revertTo);
        setLoaded(shown);
        syncMonthToUrl(revertTo);
        setError(rp.rankingLoadError);
      });
  }

  const prevTarget = shiftMonth(selectionMonth, -1);
  const nextTarget = shiftMonth(selectionMonth, 1);
  const canGoNext = nextTarget <= currentMonthKey;

  // 슬라이드 탭 순서 — 평소: 마일리지 → 출석 → Sub-3 vs 크루원 · 이벤트 진행 중: 이벤트 → 마일리지 → 출석 → Sub-3 vs 크루원
  const slideOrder = resolveRoomRankingSlideOrder({ hasActiveEvent: Boolean(activeEvent) });
  const eventBar = activeEvent ? (
    <div className="flex items-center gap-1.5 rounded-xl border border-rose-100 bg-gradient-to-r from-rose-50/80 via-white to-sky-50/70 px-2.5 py-1.5 text-[11px] leading-none font-bold text-slate-600">
      <span className="shrink-0 text-[10.5px] font-extrabold whitespace-nowrap text-rose-600">🔥 {rp.slideEvent}</span>
      <span className="min-w-0 flex-1 truncate">{rc.eventBarHint}</span>
    </div>
  ) : null;
  const sub3Bar = (
    <div className="flex items-center gap-1.5 rounded-xl border border-indigo-100 bg-gradient-to-r from-indigo-50/80 via-white to-sky-50/70 px-2.5 py-1.5 text-[11px] leading-none font-bold text-slate-600">
      <span className="shrink-0 text-[10.5px] font-extrabold whitespace-nowrap text-indigo-700">👑 {rp.slideSub3}</span>
      <span className="min-w-0 flex-1 truncate">{rc.sub3BarHint}</span>
    </div>
  );
  const slides: RankingCarouselSlide[] = [];
  for (const id of slideOrder) {
    if (id === "event") {
      if (!activeEvent) continue;
      slides.push({
        id: "event",
        label: rp.slideEvent,
        icon: "🔥",
        bar: eventBar,
        node: <RoomEventCard crewId={crewId} event={activeEvent} locale={locale} />,
      });
    } else if (id === "mileage") {
      slides.push({
        id: "mileage",
        label: rp.slideMileage,
        icon: "🏅",
        bar: (
          <RankingPrizeRow
            key={`ranking-prize-mileage-${display.monthKey}`}
            crewId={crewId}
            kind="mileage"
            text={display.rankingPrizes.mileage}
            canManage={canEditRankingPrize}
            rouletteHref={`/crews/${crewId}/roulette?mode=month&period=${display.monthKey}&kind=mileage`}
            rouletteEnabled={display.rouletteEnabled.mileage}
          />
        ),
        node: <MileageRankingCard viewerId={viewerId} members={display.ranked} locale={locale} />,
      });
    } else if (id === "attendance") {
      slides.push({
        id: "attendance",
        label: rp.slideAttendance,
        icon: "✅",
        bar: (
          <RankingPrizeRow
            key={`ranking-prize-attendance-${display.monthKey}`}
            crewId={crewId}
            kind="attendance"
            text={display.rankingPrizes.attendance}
            canManage={canEditRankingPrize}
            rouletteHref={`/crews/${crewId}/roulette?mode=month&period=${display.monthKey}&kind=attendance`}
            rouletteEnabled={display.rouletteEnabled.attendance}
          />
        ),
        node: (
          <AttendanceRankingCard
            viewerId={viewerId}
            entries={display.attendanceRanking}
            locale={locale}
          />
        ),
      });
    } else if (id === "sub3") {
      slides.push({
        id: "sub3",
        label: rp.slideSub3,
        icon: "👑",
        bar: sub3Bar,
        node: <Sub3BattleCard viewerId={viewerId} members={display.ranked} locale={locale} />,
      });
    }
  }

  return (
    <section
      className="panel relative overflow-hidden p-3 sm:p-4"
      data-testid="crew-monthly-ranking"
      data-month={selectionMonth}
      data-loading={loading ? "true" : "false"}
      data-active-event={activeEvent ? "true" : "false"}
      data-slide-count={slides.length}
    >
      <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-blue-100/70 blur-3xl" />
      <div className="relative flex items-center justify-between gap-2">
        <h2 className="min-w-0 truncate text-[15px] leading-tight font-extrabold tracking-tight text-slate-900 sm:text-[17px]">
          {rp.rankingTitle}
        </h2>
        <div className="flex shrink-0 items-center gap-1" data-testid="ranking-month-picker">
          <button
            type="button"
            onClick={() => selectMonth(prevTarget)}
            data-testid="ranking-month-prev"
            aria-label={rp.prevMonth}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-sky-100 bg-white text-[11px] font-extrabold text-slate-600 hover:border-sky-300 hover:text-blue-700"
          >
            ◀
          </button>
          <span
            data-testid="ranking-month-label"
            aria-live="polite"
            className="inline-flex h-7 min-w-[88px] items-center justify-center rounded-lg border border-sky-100 bg-sky-50 px-2 text-[11.5px] font-extrabold tabular-nums text-slate-800"
          >
            {monthLabel(selectionMonth, locale)}
            {loading ? (
              <span
                data-testid="ranking-month-spinner"
                aria-hidden="true"
                className="ml-1 inline-block h-3 w-3 animate-spin rounded-full border-2 border-blue-200 border-t-blue-600"
              />
            ) : null}
          </span>
          {canGoNext ? (
            <button
              type="button"
              onClick={() => selectMonth(nextTarget)}
              data-testid="ranking-month-next"
              aria-label={rp.nextMonth}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-sky-100 bg-white text-[11px] font-extrabold text-slate-600 hover:border-sky-300 hover:text-blue-700"
            >
              ▶
            </button>
          ) : (
            <span
              aria-hidden="true"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-sky-50 bg-slate-50 text-[11px] font-extrabold text-slate-300"
            >
              ▶
            </span>
          )}
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          data-testid="ranking-month-error"
          className="relative mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-[11.5px] font-semibold text-red-600"
        >
          {error}
        </p>
      ) : null}

      {/* 카드형 슬라이드 — 활성 슬라이드의 🎁 상품 바(상품 입력/수정 · 🎡 룰렛 칩) → 카드는 포디움부터 시작 */}
      <div className="relative">
        <div
          data-testid="ranking-cards-area"
          aria-busy={loading}
          className={`transition-opacity duration-150 ${loading ? "opacity-60" : "opacity-100"}`}
        >
          <RankingCarousel slides={slides} />
        </div>
      </div>
    </section>
  );
}
