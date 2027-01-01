"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";

import { HomeRaceCard, HomeRaceDetailModal } from "@/components/home-race-list";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatWeeklyReleaseLabel } from "@/lib/assigned-training-plans";
import type { HomeRaceItem } from "@/lib/home-races";
import type { HomeWeeklyDayModel, HomeWeeklyScheduleModel } from "@/lib/home-weekly-schedule";
import { formatMessage } from "@/lib/i18n/messages";
import { trainingWeekdayLabel } from "@/lib/training-shared";

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 카드 한 장 너비 — 모바일은 다음 카드가 살짝 보이는 peek(86%), 태블릿 340px, 데스크톱 3장 나란히 */
const CARD_CLASS =
  "w-[86%] shrink-0 snap-start snap-always sm:w-[340px] lg:w-[calc((100%_-_1.5rem)/3)]";

/** 주간 스케줄 카드(카드 1) — 대회 배너 카드와 같은 둥근 모서리·컴팩트 높이의 블루/스카이 그라데이션 */
const WEEKLY_CARD_CLASS =
  "flex h-full w-full flex-col justify-center rounded-2xl bg-gradient-to-br from-blue-600 via-sky-500 to-cyan-400 text-white shadow-[0_12px_26px_-16px_rgba(37,99,235,0.8)] ring-1 ring-white/25 transition hover:brightness-105 active:scale-[0.995]";

const WEEKLY_PILL_CLASS =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl bg-white px-2.5 text-[11px] font-extrabold text-blue-700 shadow-sm";

/** 주간 스케줄 카드의 빈/시작 전/잠김 안내 — 같은 컴팩트 높이의 두 줄(제목 → 안내 + CTA) */
function WeeklyNoticeCard({
  state,
  href,
  testId,
  icon,
  title,
  hint,
  ctaTestId,
  cta,
}: {
  state: "empty" | "upcoming" | "locked";
  href: string;
  testId: string;
  icon: string;
  title: string;
  hint: string;
  ctaTestId: string;
  cta: string;
}) {
  return (
    <div className="h-full" data-testid="home-weekly" data-state={state}>
      <Link href={href} data-testid={testId} className={`${WEEKLY_CARD_CLASS} gap-1.5 px-4 py-3.5`}>
        <span className="flex w-full items-center gap-1.5 text-[13px] leading-tight font-extrabold">
          <span aria-hidden="true" className="shrink-0 text-[15px] leading-none">
            {icon}
          </span>
          <span className="truncate">{title}</span>
        </span>
        <span className="flex w-full items-center justify-between gap-2">
          <span className="min-w-0 truncate text-[11px] leading-none font-semibold text-white/85">{hint}</span>
          <span data-testid={ctaTestId} className={WEEKLY_PILL_CLASS}>
            {cta}
          </span>
        </span>
      </Link>
    </div>
  );
}

/** 카드가 이보다 많으면 점 대신 간략 카운터(예: 2 / 9)만 보여 준다 */
const MAX_DOTS = 7;

/** 주차 범위 라벨 — ko "12.28 ~ 1.3" · en "Dec 28 – Jan 3" */
function weekRangeLabel(startKey: string, endKey: string, locale: string): string {
  const sm = Number(startKey.slice(5, 7));
  const sd = Number(startKey.slice(8, 10));
  const em = Number(endKey.slice(5, 7));
  const ed = Number(endKey.slice(8, 10));
  if (![sm, sd, em, ed].every((n) => Number.isFinite(n) && n > 0)) return "";
  if (locale === "en") {
    return `${MONTHS_EN[sm - 1] ?? sm} ${sd}–${MONTHS_EN[em - 1] ?? em} ${ed}`;
  }
  return `${sm}.${sd}~${em}.${ed}`;
}

/** 간략 날짜 라벨 — ko "1.4" · en "Jan 4" */
function shortDateLabel(dateKey: string, locale: string): string {
  const m = Number(dateKey.slice(5, 7));
  const d = Number(dateKey.slice(8, 10));
  if (!Number.isFinite(m) || !Number.isFinite(d) || m <= 0 || d <= 0) return dateKey;
  if (locale === "en") return `${MONTHS_EN[m - 1] ?? m} ${d}`;
  return `${m}.${d}`;
}

/** 간략 거리 라벨 — 10 → "10k" · 13.3 → "13.3k" */
function shortKmLabel(km: number): string {
  const rounded = Math.round(km * 10) / 10;
  return `${rounded}k`;
}

/**
 * 가로 7칸 한 칸에 들어갈 짧은 라벨 — 거리(`8k`)·휴식(`휴`)·LSD·RACE
 *  · 휴식 → "휴"
 *  · 경기일·LSD → 종류 짧은 이름(RACE · LSD)
 *  · 그 외 → 간략 거리(없으면 종류 짧은 이름)
 */
function dayCellLabel(day: HomeWeeklyDayModel, restLabel: string, kindShort: string): string {
  if (day.isRest) return restLabel;
  if (day.isRace || day.kind === "race") return kindShort;
  if (day.kind === "long") return kindShort;
  if (day.distanceKm > 0) return shortKmLabel(day.distanceKm);
  return kindShort;
}

function WeeklyDayCell({
  day,
  todayLabel,
  restLabel,
  doneAria,
  kindShort,
}: {
  day: HomeWeeklyDayModel;
  todayLabel: string;
  restLabel: string;
  doneAria: string;
  kindShort: string;
}) {
  const { locale } = useI18n();
  const weekdayLabel = trainingWeekdayLabel(day.weekday, locale);
  const label = dayCellLabel(day, restLabel, kindShort);
  const isKeySession = !day.isRest && (day.isKey || day.isRace);
  return (
    <span
      data-testid={`home-weekly-day-${day.date}`}
      data-today={day.isToday ? "1" : undefined}
      data-done={day.isDone ? "1" : undefined}
      aria-current={day.isToday ? "date" : undefined}
      className={`relative flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 leading-none ${
        day.isToday
          ? "bg-white text-blue-700 shadow-[0_8px_16px_-10px_rgba(2,32,71,0.9)] ring-2 ring-white"
          : day.isRest
            ? "bg-white/10 text-white/60"
            : isKeySession
              ? "bg-white/25 text-white"
              : "bg-white/15 text-white"
      }`}
    >
      <span className={`text-[9.5px] font-bold tracking-tight ${day.isToday ? "text-blue-600/80" : "opacity-85"}`}>
        {weekdayLabel}
      </span>
      <span className="max-w-full truncate text-[11px] leading-none font-extrabold tabular-nums">{label}</span>
      {day.isToday ? <span className="sr-only">{todayLabel}</span> : null}
      {day.isDone ? (
        <span
          data-testid={`home-weekly-done-${day.date}`}
          aria-label={doneAria}
          className="absolute -top-1 -right-1 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-400 text-[8.5px] leading-none font-black text-white ring-[1.5px] ring-white"
        >
          ✓
        </span>
      ) : null}
    </span>
  );
}

/**
 * 카드 1 — 간략 가로 버전 「이번 주 스케줄」
 *  · 이번 주(오늘 KST 포함 공개 주차) 월~일 7칸: 요일 + 간략 거리(8k · 휴 · LSD · RACE)
 *  · 오늘 요일은 흰 칸으로 선명 강조, 완료한 날은 작은 ✓ 점
 *  · 카드 전체 탭 → /my-plan (빈 상태는 /my-plan/create)
 *  · 근력·보강운동 미노출 · 토 18:00 KST 공개 게이트 준수(미공개 주차는 데이터 자체가 없다)
 */
function WeeklyScheduleCard({ weekly }: { weekly: HomeWeeklyScheduleModel }) {
  const { m, locale } = useI18n();
  const t = m.homeSchedule;
  const lockedWhen =
    weekly.state === "locked" && weekly.nextReleaseAtMs != null
      ? formatWeeklyReleaseLabel(weekly.nextReleaseAtMs, locale)
      : null;

  if (weekly.state === "empty") {
    return (
      <WeeklyNoticeCard
        state="empty"
        href="/my-plan/create"
        testId="home-weekly-empty"
        icon="🗓️"
        title={t.emptyTitle}
        hint={t.emptyHint}
        ctaTestId="home-weekly-create"
        cta={t.emptyCta}
      />
    );
  }

  if (weekly.state === "upcoming") {
    return (
      <WeeklyNoticeCard
        state="upcoming"
        href="/my-plan"
        testId="home-weekly-upcoming"
        icon="🏃"
        title={t.upcomingTitle}
        hint={formatMessage(t.upcomingHint, {
          date: shortDateLabel(weekly.startDate, locale),
          days: weekly.daysUntilStart,
        })}
        ctaTestId="home-weekly-upcoming-link"
        cta={t.upcomingCta}
      />
    );
  }

  if (weekly.state === "locked") {
    return (
      <WeeklyNoticeCard
        state="locked"
        href="/my-plan"
        testId="home-weekly-locked"
        icon="🔒"
        title={t.lockedTitle}
        hint={lockedWhen ? formatMessage(t.lockedHint, { when: lockedWhen }) : t.lockedHintFallback}
        ctaTestId="home-weekly-locked-link"
        cta={t.lockedCta}
      />
    );
  }

  const metaText = [
    weekRangeLabel(weekly.weekStart, weekly.weekEnd, locale),
    formatMessage(t.weekLabel, { week: weekly.weekIndex, total: weekly.totalWeeks }),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="h-full" data-testid="home-weekly" data-state="schedule">
      <Link href="/my-plan" data-testid="home-weekly-card" className={`${WEEKLY_CARD_CLASS} gap-2 px-3 py-3`}>
        <span className="flex w-full items-center justify-between gap-1.5">
          <span className="flex min-w-0 items-center gap-1.5">
            <span aria-hidden="true" className="shrink-0 text-[13px] leading-none">
              🏃
            </span>
            <span className="shrink-0 text-[12px] leading-none font-extrabold tracking-tight">{t.title}</span>
            <span className="min-w-0 truncate rounded-full bg-white/20 px-1.5 py-1 text-[9.5px] leading-none font-bold whitespace-nowrap">
              {metaText}
            </span>
          </span>
          <span data-testid="home-weekly-all" className="shrink-0 text-[10.5px] leading-none font-extrabold whitespace-nowrap text-white/95">
            {t.viewAll}
          </span>
        </span>
        <span data-testid="home-weekly-days" className="grid w-full grid-cols-7 gap-1">
          {weekly.days.map((day) => (
            <WeeklyDayCell
              key={day.date}
              day={day}
              todayLabel={t.todayLabel}
              restLabel={t.dayRest}
              doneAria={t.doneAria}
              kindShort={m.myPlan.kindShort[day.kind] ?? day.kind}
            />
          ))}
        </span>
      </Link>
    </div>
  );
}

/**
 * /home MY CARD 아래 — 하나의 가로 카드 스트립
 *   [카드 1: 간략 가로 주간 스케줄] → [카드 2: 대회 1] → [카드 3: 대회 2] → …
 *  · 섹션 헤더는 하나(이번 주 스케줄 · 참가 대회 | 전체 →), 큰 2탭·큰 2장 상자 없음
 *  · snap-x snap-mandatory 가로 스크롤 · 다음 카드가 살짝 보이는 peek · 카드 높이는 한 줄로 균일
 *  · 대회 카드는 기존 HomeRaceList 의 배너 카드 그대로(누르면 대회 상세 모달 그대로)
 *  · 하단 점 인디케이터 — 카드가 많으면 간략 카운터(2 / 9)
 */
export function HomeScheduleRaceSlider({
  weekly,
  races,
}: {
  weekly: HomeWeeklyScheduleModel;
  races: HomeRaceItem[];
}) {
  const { m } = useI18n();
  const t = m.homeSchedule;
  const hm = m.home;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [selected, setSelected] = useState<HomeRaceItem | null>(null);

  const cards: { id: string; label: string; node: React.ReactNode }[] = [
    { id: "schedule", label: t.title, node: <WeeklyScheduleCard weekly={weekly} /> },
    ...(races.length > 0
      ? races.map((race) => ({
          id: `race-${race.id}`,
          label: race.title,
          node: <HomeRaceCard item={race} onClick={() => setSelected(race)} />,
        }))
      : [
          {
            id: "races-empty",
            label: hm.racesEmpty,
            node: (
              <Link
                href="/lounge?tab=marathon"
                data-testid="home-races-empty"
                className="flex h-full w-full flex-col justify-center gap-1 rounded-2xl border border-dashed border-sky-200 bg-white/80 px-3.5 py-3 transition hover:border-sky-300 hover:bg-white"
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] leading-tight font-extrabold text-slate-700">
                    <span aria-hidden="true" className="shrink-0 text-[14px] leading-none">
                      🏁
                    </span>
                    <span className="truncate">{hm.racesEmpty}</span>
                  </span>
                  <span className="shrink-0 rounded-xl bg-sky-50 px-2.5 py-1.5 text-[11px] leading-none font-extrabold whitespace-nowrap text-blue-700 ring-1 ring-sky-200">
                    {hm.racesSchedule}
                  </span>
                </span>
                <span className="block truncate text-[10.5px] leading-none font-semibold text-slate-500">
                  {hm.racesEmptyHint.replace(/^·\s*/, "")}
                </span>
              </Link>
            ),
          },
        ]),
  ];

  const count = cards.length;
  const activeIndex = Math.min(active, count - 1);

  const onScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || el.children.length === 0) return;
    const rect = el.getBoundingClientRect();
    const center = rect.left + el.clientWidth / 2;
    let best = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < el.children.length; i += 1) {
      const childRect = (el.children[i] as HTMLElement).getBoundingClientRect();
      const dist = Math.abs(childRect.left + childRect.width / 2 - center);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    setActive((cur) => (cur === best ? cur : best));
  }, []);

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

  return (
    <section
      className="relative"
      data-testid="home-schedule-race-slider"
      data-active-slide={cards[activeIndex]?.id ?? ""}
      data-active-index={activeIndex}
      data-slide-count={count}
      aria-label={t.aria}
    >
      {/* 섹션 헤더 하나 — 이번 주 스케줄 · 참가 대회 | 전체 → */}
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="min-w-0 truncate text-[12px] font-extrabold tracking-tight text-slate-500">{t.header}</h2>
        <Link
          href="/me"
          data-testid="home-slider-all"
          className="shrink-0 text-[11px] font-bold whitespace-nowrap text-blue-600 hover:underline"
        >
          {t.headerAll}
        </Link>
      </div>

      {/* 가로 카드 스트립 — 카드 1 주간 스케줄 → 대회 1 → 대회 2 → … */}
      <div
        ref={scrollerRef}
        onScroll={onScroll}
        data-testid="home-slider-track"
        data-slide-count={count}
        className="flex snap-x snap-mandatory items-stretch gap-3 overflow-x-auto overscroll-x-contain py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {cards.map((card, i) => (
          <div
            key={card.id}
            data-testid={`home-slider-card-${card.id}`}
            data-card-id={card.id}
            data-card-index={i}
            data-active={activeIndex === i ? "1" : undefined}
            className={CARD_CLASS}
          >
            {card.node}
          </div>
        ))}
      </div>

      {/* 하단 점 인디케이터(카드가 많으면 간략 카운터) */}
      <div className="flex min-h-4 items-center justify-center gap-1.5" data-testid="home-slider-dots">
        {count <= MAX_DOTS ? (
          cards.map((card, i) => (
            <button
              key={card.id}
              type="button"
              aria-label={card.label}
              aria-current={activeIndex === i ? "true" : undefined}
              data-testid={`home-slider-dot-${i}`}
              onClick={() => goTo(i)}
              className={`h-1.5 rounded-full transition-all ${
                activeIndex === i ? "w-4 bg-blue-600" : "w-1.5 bg-slate-300 hover:bg-slate-400"
              }`}
            />
          ))
        ) : (
          <span
            data-testid="home-slider-counter"
            className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] leading-none font-extrabold tabular-nums text-slate-500"
          >
            <span className="text-blue-600">{activeIndex + 1}</span>
            <span>/ {count}</span>
          </span>
        )}
      </div>

      {/* 대회 상세 모달 — 기존 HomeRaceList 의 모달 그대로 */}
      <HomeRaceDetailModal selected={selected} onClose={() => setSelected(null)} />
    </section>
  );
}
