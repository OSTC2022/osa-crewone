"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { planKindStyle } from "@/components/assigned-plan-kind";
import { HomeRaceList } from "@/components/home-race-list";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatWeeklyReleaseLabel } from "@/lib/assigned-training-plans";
import type { HomeRaceItem } from "@/lib/home-races";
import type { HomeWeeklyDayModel, HomeWeeklyScheduleModel } from "@/lib/home-weekly-schedule";
import { formatMessage } from "@/lib/i18n/messages";
import { formatKoreanDate } from "@/lib/kst";
import { trainingWeekdayLabel } from "@/lib/training-shared";

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 주차 범위 라벨 — ko "12.28 ~ 1.3" · en "Dec 28 – Jan 3" */
function weekRangeLabel(startKey: string, endKey: string, locale: string): string {
  const sm = Number(startKey.slice(5, 7));
  const sd = Number(startKey.slice(8, 10));
  const em = Number(endKey.slice(5, 7));
  const ed = Number(endKey.slice(8, 10));
  if (![sm, sd, em, ed].every((n) => Number.isFinite(n) && n > 0)) return "";
  if (locale === "en") {
    return `${MONTHS_EN[sm - 1] ?? sm} ${sd} – ${MONTHS_EN[em - 1] ?? em} ${ed}`;
  }
  return `${sm}.${sd} ~ ${em}.${ed}`;
}

function WeeklyDayRow({ day, todayLabel }: { day: HomeWeeklyDayModel; todayLabel: string }) {
  const { m, locale } = useI18n();
  const style = planKindStyle(day.kind);
  const kindShort = m.myPlan.kindShort[day.kind] ?? day.kind;
  const weekdayLabel = trainingWeekdayLabel(day.weekday, locale);
  return (
    <li
      data-testid={`home-weekly-day-${day.date}`}
      data-today={day.isToday ? "1" : undefined}
      data-done={day.isDone ? "1" : undefined}
      aria-current={day.isToday ? "date" : undefined}
      className={`flex items-center gap-2 rounded-xl px-1.5 py-1 ${
        day.isToday ? "bg-sky-50 ring-1 ring-sky-200" : ""
      }`}
    >
      <span
        className={`flex h-8 w-8 shrink-0 flex-col items-center justify-center rounded-lg leading-none ${
          day.isToday
            ? "bg-blue-600 text-white"
            : day.isRest
              ? "bg-slate-50 text-slate-400"
              : "bg-sky-50/80 text-slate-600"
        }`}
      >
        <span className="text-[11px] font-extrabold">{weekdayLabel}</span>
        <span
          className={`mt-0.5 text-[9px] font-bold tabular-nums ${day.isToday ? "text-sky-100" : "text-slate-400"}`}
        >
          {day.day}
        </span>
      </span>
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-full border px-1.5 py-0.5 text-[10px] leading-none font-bold ${
          day.isRest ? "" : "min-w-[30px]"
        } ${style.chip}`}
      >
        {kindShort}
      </span>
      <span
        className={`min-w-0 flex-1 truncate text-[12px] ${
          day.isRest
            ? "text-slate-400"
            : day.isKey || day.isRace
              ? "font-extrabold text-slate-900"
              : "font-semibold text-slate-700"
        }`}
      >
        {day.summary}
      </span>
      {day.isToday ? (
        <span className="shrink-0 rounded-full bg-blue-600 px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold text-white">
          {todayLabel}
        </span>
      ) : null}
      {day.distanceLabel ? (
        <span className="shrink-0 text-[11px] font-extrabold tabular-nums text-slate-600">{day.distanceLabel}</span>
      ) : null}
      {day.isDone ? (
        <span
          data-testid={`home-weekly-done-${day.date}`}
          aria-label={m.homeSchedule.doneAria}
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-[10px] leading-none font-extrabold text-white"
        >
          ✓
        </span>
      ) : null}
    </li>
  );
}

function WeeklyScheduleSlide({ weekly }: { weekly: HomeWeeklyScheduleModel }) {
  const { m, locale } = useI18n();
  const t = m.homeSchedule;
  const lockedWhen =
    weekly.state === "locked" && weekly.nextReleaseAtMs != null
      ? formatWeeklyReleaseLabel(weekly.nextReleaseAtMs, locale)
      : null;

  return (
    <div className="space-y-2" data-testid="home-weekly" data-state={weekly.state}>
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="text-[12px] font-extrabold tracking-tight text-slate-500">{t.title}</h2>
        <Link
          href="/my-plan"
          data-testid="home-weekly-all"
          className="whitespace-nowrap text-[11px] font-bold text-blue-600 hover:underline"
        >
          {t.viewAll}
        </Link>
      </div>

      {weekly.state === "empty" ? (
        <div
          data-testid="home-weekly-empty"
          className="rounded-2xl border border-dashed border-sky-200 bg-white/80 px-4 py-5 text-center"
        >
          <span className="text-[26px]" aria-hidden="true">
            🗓️
          </span>
          <p className="mt-1 text-[13.5px] leading-snug font-extrabold text-slate-800">{t.emptyTitle}</p>
          <p className="mt-1 text-[11.5px] leading-relaxed font-semibold text-slate-500">{t.emptyHint}</p>
          <Link
            href="/my-plan/create"
            data-testid="home-weekly-create"
            className="mt-3 inline-flex h-10 items-center justify-center gap-1 rounded-xl bg-sky-600 px-4 text-[12.5px] font-extrabold text-white shadow-sm transition-colors hover:bg-sky-700"
          >
            {t.emptyCta}
          </Link>
        </div>
      ) : null}

      {weekly.state === "upcoming" ? (
        <div
          data-testid="home-weekly-upcoming"
          className="rounded-2xl border border-sky-100 bg-white px-4 py-4 text-center shadow-soft"
        >
          <span className="text-[24px]" aria-hidden="true">
            🏃
          </span>
          <p className="mt-1 text-[13.5px] leading-snug font-extrabold text-slate-800">{t.upcomingTitle}</p>
          <p className="mt-1 text-[11.5px] leading-relaxed font-semibold text-slate-500">
            {formatMessage(t.upcomingHint, {
              date: formatKoreanDate(weekly.startDate, locale),
              days: weekly.daysUntilStart,
            })}
          </p>
          <Link
            href="/my-plan"
            data-testid="home-weekly-upcoming-link"
            className="mt-3 inline-flex h-9 items-center justify-center rounded-xl bg-sky-50 px-4 text-[12px] font-extrabold text-sky-700 ring-1 ring-sky-200 transition-colors hover:bg-sky-100"
          >
            {t.upcomingCta}
          </Link>
        </div>
      ) : null}

      {weekly.state === "locked" ? (
        <div
          data-testid="home-weekly-locked"
          className="rounded-2xl border border-sky-100 bg-white px-4 py-4 text-center shadow-soft"
        >
          <span className="text-[24px]" aria-hidden="true">
            🔒
          </span>
          <p className="mt-1 text-[13.5px] leading-snug font-extrabold text-slate-800">{t.lockedTitle}</p>
          <p className="mt-1 text-[11.5px] leading-relaxed font-semibold text-slate-500">
            {lockedWhen ? formatMessage(t.lockedHint, { when: lockedWhen }) : t.lockedHintFallback}
          </p>
          <Link
            href="/my-plan"
            data-testid="home-weekly-locked-link"
            className="mt-3 inline-flex h-9 items-center justify-center rounded-xl bg-sky-50 px-4 text-[12px] font-extrabold text-sky-700 ring-1 ring-sky-200 transition-colors hover:bg-sky-100"
          >
            {t.lockedCta}
          </Link>
        </div>
      ) : null}

      {weekly.state === "schedule" ? (
        <div
          data-testid="home-weekly-card"
          className="rounded-2xl border border-sky-100 bg-white p-2.5 shadow-soft"
        >
          <div className="flex items-center justify-between gap-2 px-1 pb-1.5 text-[11px]">
            <span className="min-w-0 truncate font-bold text-slate-500">
              {weekRangeLabel(weekly.weekStart, weekly.weekEnd, locale)} ·{" "}
              {formatMessage(t.weekLabel, { week: weekly.weekIndex, total: weekly.totalWeeks })}
            </span>
            {weekly.weeklyKm > 0 ? (
              <span className="shrink-0 font-extrabold text-sky-700">
                {formatMessage(t.weeklyKm, { km: weekly.weeklyKm })}
              </span>
            ) : null}
          </div>
          <ul className="space-y-0.5" data-testid="home-weekly-days">
            {weekly.days.map((day) => (
              <WeeklyDayRow key={day.date} day={day} todayLabel={t.todayLabel} />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/**
 * /home MY CARD 아래 — 「이번 주 훈련 스케줄 ↔ 최근 참가 대회 · 시즌」 좌우 스와이프 슬라이드 (2장)
 *  · 1번(기본 활성): 이번 주 훈련 스케줄 — 오늘(KST)이 속한 공개 주차의 월~일 러닝 스케줄 7일
 *  · 2번: 기존 「최근 참가 대회 · 시즌」 카드(HomeRaceList) 그대로
 *  · 헤더 탭(이번 주 스케줄 ↔ 참가 대회) · 컴팩트 2점 인디케이터 · 좌우 스와이프(snap-x mandatory)
 *  · ranking-carousel 과 같은 방식으로 활성 카드 높이에 뷰포트 높이를 맞춘다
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
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [heights, setHeights] = useState<number[]>([]);
  const count = 2;

  const slides = [
    { id: "schedule", icon: "🏃", label: t.tabSchedule, node: <WeeklyScheduleSlide weekly={weekly} /> },
    { id: "races", icon: "🏁", label: t.tabRaces, node: <HomeRaceList items={races} /> },
  ];

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const measure = () => {
      const next = Array.from(el.children).map((child) => (child as HTMLElement).offsetHeight);
      setHeights((prev) => (prev.length === next.length && prev.every((h, i) => h === next[i]) ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    Array.from(el.children).forEach((child) => ro.observe(child));
    return () => ro.disconnect();
  }, []);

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

  return (
    <section
      className="relative"
      data-testid="home-schedule-race-slider"
      data-active-slide={slides[active]?.id ?? ""}
      aria-label={t.aria}
    >
      {/* 헤더 탭 — 이번 주 스케줄 ↔ 참가 대회 */}
      <div
        role="tablist"
        aria-label={t.aria}
        className="grid grid-cols-2 gap-1 rounded-xl bg-sky-50/80 p-1 ring-1 ring-sky-100"
      >
        {slides.map((slide, i) => (
          <button
            key={slide.id}
            type="button"
            role="tab"
            aria-selected={active === i}
            aria-controls={`home-slider-slide-${slide.id}`}
            data-testid={`home-slider-tab-${slide.id}`}
            onClick={() => goTo(i)}
            className={`inline-flex min-w-0 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[12px] font-extrabold whitespace-nowrap transition-colors ${
              active === i
                ? "bg-white text-blue-700 shadow-[0_4px_12px_-6px_rgba(37,99,235,0.45)] ring-1 ring-sky-200"
                : "text-slate-500 hover:text-blue-700"
            }`}
          >
            <span aria-hidden="true">{slide.icon}</span>
            <span className="truncate">{slide.label}</span>
          </button>
        ))}
      </div>

      {/* 좌우 스와이프 트랙 — 바깥 틀 높이는 활성 카드 높이에 맞춘다 */}
      <div
        className="mt-2 transition-[height] duration-200 ease-out"
        data-testid="home-slider-viewport"
        style={heights.length > 0 ? { height: heights[active] ?? undefined } : undefined}
      >
        <div
          ref={scrollerRef}
          onScroll={onScroll}
          data-testid="home-slider-track"
          data-slide-count={count}
          className="flex h-full snap-x snap-mandatory items-start gap-3 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {slides.map((slide) => (
            <section
              key={slide.id}
              id={`home-slider-slide-${slide.id}`}
              role="tabpanel"
              aria-label={slide.label}
              data-testid={`home-slider-slide-${slide.id}`}
              data-slide-id={slide.id}
              className="w-full shrink-0 snap-center snap-always"
            >
              {slide.node}
            </section>
          ))}
        </div>
      </div>

      {/* 컴팩트 2점 인디케이터 */}
      <div className="mt-2 flex items-center justify-center gap-1.5" data-testid="home-slider-dots">
        {slides.map((slide, i) => (
          <button
            key={slide.id}
            type="button"
            aria-label={slide.label}
            aria-current={active === i ? "true" : undefined}
            data-testid={`home-slider-dot-${slide.id}`}
            onClick={() => goTo(i)}
            className={`h-1.5 rounded-full transition-all ${
              active === i ? "w-4 bg-blue-600" : "w-1.5 bg-slate-300"
            }`}
          />
        ))}
      </div>
    </section>
  );
}
