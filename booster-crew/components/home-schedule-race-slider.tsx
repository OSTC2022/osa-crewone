"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { planKindStyle } from "@/components/assigned-plan-kind";
import { CrewModal } from "@/components/crew-modal";
import { HomeRaceCard, HomeRaceDetailModal } from "@/components/home-race-list";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatPlanDurationLabel, formatPlanKm, formatWeeklyReleaseLabel } from "@/lib/assigned-training-plans";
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
  onOpen,
}: {
  day: HomeWeeklyDayModel;
  todayLabel: string;
  restLabel: string;
  doneAria: string;
  kindShort: string;
  onOpen: (date: string) => void;
}) {
  const { locale } = useI18n();
  const weekdayLabel = trainingWeekdayLabel(day.weekday, locale);
  const label = dayCellLabel(day, restLabel, kindShort);
  const isKeySession = !day.isRest && (day.isKey || day.isRace);
  return (
    <button
      type="button"
      data-testid={`home-weekly-day-${day.date}`}
      data-today={day.isToday ? "1" : undefined}
      data-done={day.isDone ? "1" : undefined}
      aria-current={day.isToday ? "date" : undefined}
      onClick={() => onOpen(day.date)}
      className={`pointer-events-auto relative flex min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 leading-none transition hover:brightness-105 active:scale-[0.97] ${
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
    </button>
  );
}

/**
 * 카드 1 — 간략 가로 버전 「이번 주 스케줄」
 *  · 이번 주(오늘 KST 포함 공개 주차) 월~일 7칸: 요일 + 간략 거리(8k · 휴 · LSD · RACE)
 *  · 오늘 요일은 흰 칸으로 선명 강조, 완료한 날은 작은 ✓ 점
 *  · 카드 전체 탭 → 이번 주 7일 상세 팝업 모달(대회 상세 모달과 같은 CrewModal 스타일) · 특정 요일 칸 탭 → 그 요일을 강조해 같은 팝업
 *  · 우상단 「전체 보기 →」 링크는 stopPropagation 으로 모달을 열지 않고 바로 /my-plan 이동
 *  · 빈 상태는 팝업 없이 기존대로 /my-plan/create 이동 (시작 전·잠김 안내 카드도 기존 Link 유지)
 *  · 근력·보강운동 미노출 · 토 18:00 KST 공개 게이트 준수(미공개 주차는 데이터 자체가 없다)
 */
function WeeklyScheduleCard({
  weekly,
  onOpen,
}: {
  weekly: HomeWeeklyScheduleModel;
  onOpen: (focusDate?: string | null) => void;
}) {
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
      <div className={`${WEEKLY_CARD_CLASS} relative gap-2 px-3 py-3`}>
        {/* 카드 본문 전체를 덮는 투명 버튼 — 탭하면 오늘 기준 이번 주 상세 팝업 모달 */}
        <button
          type="button"
          data-testid="home-weekly-card"
          aria-label={t.modalOpenAria}
          onClick={() => onOpen(null)}
          className="absolute inset-0 z-0 cursor-pointer rounded-2xl focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
        />
        <span className="pointer-events-none relative flex w-full items-center justify-between gap-1.5">
          <span className="flex min-w-0 items-center gap-1.5">
            <span aria-hidden="true" className="shrink-0 text-[13px] leading-none">
              🏃
            </span>
            <span className="shrink-0 text-[12px] leading-none font-extrabold tracking-tight">{t.title}</span>
            <span className="min-w-0 truncate rounded-full bg-white/20 px-1.5 py-1 text-[9.5px] leading-none font-bold whitespace-nowrap">
              {metaText}
            </span>
          </span>
          <Link
            href="/my-plan"
            data-testid="home-weekly-all"
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto shrink-0 text-[10.5px] leading-none font-extrabold whitespace-nowrap text-white/95 hover:underline"
          >
            {t.viewAll}
          </Link>
        </span>
        <span data-testid="home-weekly-days" className="pointer-events-none relative grid w-full grid-cols-7 gap-1">
          {weekly.days.map((day) => (
            <WeeklyDayCell
              key={day.date}
              day={day}
              todayLabel={t.todayLabel}
              restLabel={t.dayRest}
              doneAria={t.doneAria}
              kindShort={m.myPlan.kindShort[day.kind] ?? day.kind}
              onOpen={(date) => onOpen(date)}
            />
          ))}
        </span>
      </div>
    </div>
  );
}

/** 실행 방법(main) 한 줄 — "1️⃣ 워밍업: …" 처럼 번호 단계면 번호·단계 이름을 굵게 나눠 보여 준다 */
const STEP_LINE_RE = /^([1-5]\uFE0F?\u20E3)\s*([^:]{1,14}):\s*([\s\S]+)$/;

function splitStepLine(line: string): { badge: string; label: string; body: string } | null {
  const match = STEP_LINE_RE.exec(line);
  if (!match) return null;
  const label = match[2].trim();
  const body = match[3].trim();
  if (!label || !body) return null;
  return { badge: match[1], label, body };
}

/** 「📖 용어 설명 — E(Easy) 페이스: …」 줄을 용어 · 설명으로 나눈다 */
function glossaryParts(line: string): { term: string; desc: string } {
  const stripped = line
    .replace(/^📖\s*/, "")
    .replace(/^(용어 설명|Glossary)\s*[—–-]\s*/i, "")
    .trim();
  const idx = stripped.indexOf(":");
  if (idx > 0 && idx <= 48) {
    return { term: stripped.slice(0, idx).trim(), desc: stripped.slice(idx + 1).trim() };
  }
  return { term: "", desc: stripped };
}

/** 이 훈련일에 펼쳐서 보여 줄 상세가 있는지 — 옛 플랜처럼 상세가 없으면 아코디언을 만들지 않는다 */
function hasDayDetail(day: HomeWeeklyDayModel): boolean {
  if (day.isRest) return false;
  return (
    (day.main?.length ?? 0) > 0 ||
    Boolean(day.paceText) ||
    Boolean(day.hrText) ||
    Boolean(day.note) ||
    (typeof day.durationMin === "number" && day.durationMin > 0)
  );
}

/**
 * 팝업을 열 때 처음부터 펼쳐 둘 요일
 *  · 파란 카드에서 특정 요일 칸을 눌러 열었으면(focusDate) → 그 요일
 *  · 카드 본문을 눌러 열었으면 → 오늘이 훈련일일 때 오늘
 *  · 휴식일이거나 상세가 없는 옛 플랜이면 닫힘(null)
 */
function initialExpandedDate(weekly: HomeWeeklyScheduleModel, focusDate: string | null): string | null {
  if (weekly.state !== "schedule") return null;
  const days = Array.isArray(weekly.days) ? weekly.days : [];
  if (focusDate) {
    const day = days.find((d) => d.date === focusDate);
    return day && hasDayDetail(day) ? day.date : null;
  }
  const today = days.find((d) => d.isToday);
  return today && hasDayDetail(today) ? today.date : null;
}

/**
 * 펼쳐진 요일 상세 — 🎯 목표 페이스 · 실행 방법(1️⃣~5️⃣) · 📖 용어 설명 · 코칭 메모
 *  · 390px 모바일 입문자 가독성 우선: 제목 → 연한 박스 → 줄바꿈 그대로
 */
function WeeklyDayDetail({
  day,
  dateKey,
  panelRef,
}: {
  day: HomeWeeklyDayModel;
  dateKey: string;
  panelRef?: React.Ref<HTMLDivElement>;
}) {
  const { m, locale } = useI18n();
  const t = m.homeSchedule;
  const lines = Array.isArray(day.main) ? day.main : [];
  const glossaryLines = lines.filter((line) => line.startsWith("📖"));
  const actionLines = lines.filter((line) => !line.startsWith("📖"));

  return (
    <div
      ref={panelRef}
      id={`home-weekly-modal-detail-${dateKey}`}
      data-testid={`home-weekly-modal-detail-${dateKey}`}
      className="weekly-day-detail-in border-t border-sky-100 px-3.5 pt-2.5 pb-3"
    >
      {/* 🎯 목표 페이스 — 1km당·400m(1바퀴) 페이스 포함 그대로 */}
      {day.paceText ? (
        <div
          data-testid={`home-weekly-modal-pace-${dateKey}`}
          className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-2"
        >
          <span aria-hidden="true" className="mt-0.5 text-[13px] leading-none">
            🎯
          </span>
          <div className="min-w-0">
            <p className="text-[10.5px] leading-none font-extrabold text-blue-700">{t.modalPaceTitle}</p>
            <p className="mt-1 text-[12px] leading-snug font-bold break-keep text-blue-900 tabular-nums">
              {day.paceText}
            </p>
          </div>
        </div>
      ) : null}

      {/* 거리 · 예상 시간 · 목표 심박 */}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {day.distanceKm > 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 text-[10.5px] leading-none font-bold text-slate-700 ring-1 ring-slate-200 tabular-nums">
            <span aria-hidden="true">📏</span>
            {formatPlanKm(day.distanceKm)}
          </span>
        ) : null}
        {day.durationMin ? (
          <span
            data-testid={`home-weekly-modal-duration-${dateKey}`}
            className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 text-[10.5px] leading-none font-bold text-slate-700 ring-1 ring-slate-200 tabular-nums"
          >
            <span aria-hidden="true">⏱</span>
            {formatMessage(t.modalDurationChip, { duration: formatPlanDurationLabel(day.durationMin, locale) })}
          </span>
        ) : null}
        {day.hrText ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-1 text-[10.5px] leading-none font-bold text-rose-700 ring-1 ring-rose-200 tabular-nums">
            <span aria-hidden="true">❤️</span>
            {day.hrText}
          </span>
        ) : null}
      </div>

      {/* 실행 방법 — 1️⃣~5️⃣ 단계 · 옛 플랜은 짧은 문장 그대로 한 줄씩 */}
      {actionLines.length > 0 ? (
        <div className="mt-2.5">
          <p className="text-[10.5px] leading-none font-extrabold tracking-tight text-slate-500">{t.modalStepsTitle}</p>
          <ul data-testid={`home-weekly-modal-steps-${dateKey}`} className="mt-1.5 space-y-1">
            {actionLines.map((line, i) => {
              const step = splitStepLine(line);
              return (
                <li
                  key={i}
                  className="flex gap-1.5 rounded-lg bg-white/85 px-2.5 py-1.5 text-[12px] leading-relaxed text-slate-700 ring-1 ring-slate-100"
                >
                  {step ? (
                    <span className="min-w-0 break-keep">
                      <span className="font-extrabold text-sky-700">
                        {step.badge} {step.label}
                      </span>
                      <span className="text-slate-600"> — {step.body}</span>
                    </span>
                  ) : (
                    <>
                      <span aria-hidden="true" className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-sky-400" />
                      <span className="min-w-0 break-keep">{line}</span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {/* 📖 용어 설명 — 살짝 구분된 연한 박스 */}
      {glossaryLines.length > 0 ? (
        <div
          data-testid={`home-weekly-modal-glossary-${dateKey}`}
          className="mt-2 rounded-xl border border-sky-100 bg-sky-50/80 px-3 py-2"
        >
          <p className="flex items-center gap-1 text-[10.5px] leading-none font-extrabold text-sky-700">
            <span aria-hidden="true">📖</span>
            {t.modalGlossaryTitle}
          </p>
          <ul className="mt-1.5 space-y-1">
            {glossaryLines.map((line, i) => {
              const g = glossaryParts(line);
              return (
                <li key={i} className="text-[11.5px] leading-relaxed break-keep text-slate-600">
                  {g.term ? <span className="font-bold text-slate-800">{g.term}</span> : null}
                  {g.term ? " — " : null}
                  {g.desc}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {/* 코칭 메모 */}
      {day.note ? (
        <div data-testid={`home-weekly-modal-note-${dateKey}`} className="mt-2 rounded-xl bg-slate-50 px-3 py-2">
          <p className="text-[10.5px] leading-none font-extrabold tracking-tight text-slate-500">{t.modalNoteTitle}</p>
          <p className="mt-1 text-[11.5px] leading-relaxed break-keep text-slate-600">{day.note}</p>
        </div>
      ) : null}
    </div>
  );
}

/**
 * 이번 주 스케줄 상세 팝업 모달 — 대회 상세 모달(HomeRaceDetailModal)과 같은 CrewModal 스타일
 *  · 상단: 🏃 이번 주 스케줄 · 주차 범위/N/M주차 · 주간 총 km · 닫기(×)
 *  · 본문: 월~일 7일 각 행 — 요일·날짜 · 오늘 강조 · 완료 ✓ · 종류 칩 · 세션 제목 · 거리/요약(또는 휴식)
 *  · 훈련일 행을 탭하면 그 자리에서 아코디언으로 펼쳐져 🎯 목표 페이스 · 1️⃣~5️⃣ 실행 방법 · 📖 용어 설명 · 코칭 메모 · 예상 시간이 보인다(한 번에 하나만, 다시 탭하면 접힘)
 *  · 특정 요일을 눌러 열었다면 그 요일을 강조하고 처음부터 펼쳐 보여 주며, 카드 본문으로 열었다면 오늘이 훈련일일 때 펼쳐진다
 *  · 휴식일은 아코디언 없이 조용한 휴식 안내 한 줄
 *  · 하단: [전체 보기 →](/my-plan) + [닫기]
 *  · 근력·보강운동 미노출 · 공개된 주차 모델(weekly.state === "schedule")만 렌더
 */
function WeeklyScheduleDetailModal({
  weekly,
  open,
  focusDate,
  expandedDate,
  onToggleDay,
  onClose,
}: {
  weekly: HomeWeeklyScheduleModel;
  open: boolean;
  focusDate: string | null;
  expandedDate: string | null;
  onToggleDay: (date: string) => void;
  onClose: () => void;
}) {
  const { m, locale } = useI18n();
  const t = m.homeSchedule;
  const schedule = weekly.state === "schedule" ? weekly : null;
  const focusedRef = useRef<HTMLLIElement | null>(null);
  const expandedRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || !focusDate) return;
    const el = focusedRef.current;
    if (!el) return;
    el.scrollIntoView({ block: "nearest" });
    const focusTarget = el.querySelector<HTMLElement>("button") ?? el;
    focusTarget.focus({ preventScroll: true });
  }, [open, focusDate]);

  // 아코디언이 펼쳐지거나 다른 요일로 바뀌면 펼쳐진 요일 행(제목 + 상세)이 모달 안에 보이도록 맞춰 준다
  useEffect(() => {
    if (!open || !expandedDate) return;
    const row = expandedRef.current?.parentElement ?? expandedRef.current;
    row?.scrollIntoView({ block: "nearest" });
  }, [open, expandedDate]);

  const metaText = schedule
    ? [
        weekRangeLabel(schedule.weekStart, schedule.weekEnd, locale),
        formatMessage(t.weekLabel, { week: schedule.weekIndex, total: schedule.totalWeeks }),
        formatMessage(t.modalWeeklyKm, { km: schedule.weeklyKm }),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <CrewModal
      open={open && schedule !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={
        schedule ? (
          <span className="flex flex-wrap items-center gap-1.5">
            <span aria-hidden="true">🏃</span>
            <span>{t.title}</span>
          </span>
        ) : (
          ""
        )
      }
      description={
        schedule ? (
          <span data-testid="home-weekly-modal-meta" className="font-bold text-slate-600">
            {metaText}
          </span>
        ) : null
      }
      footer={
        schedule ? (
          <>
            <Link
              href="/my-plan"
              data-testid="home-weekly-modal-all"
              className="btn-primary !px-3.5 !py-2 !text-[12px]"
            >
              {t.viewAll}
            </Link>
            <button
              type="button"
              data-testid="home-weekly-modal-close"
              className="btn-ghost !px-3.5 !py-2 !text-[12px]"
              onClick={onClose}
            >
              {m.common.close}
            </button>
          </>
        ) : null
      }
    >
      {schedule ? (
        <ul className="space-y-1.5" data-testid="home-weekly-modal" aria-label={t.modalListAria}>
          {schedule.days.map((day) => {
            const weekdayLabel = trainingWeekdayLabel(day.weekday, locale);
            const focused = focusDate === day.date;
            const kindLabel = m.myPlan.kindShort[day.kind] ?? day.kind;
            const expandable = hasDayDetail(day);
            const expanded = expandable && expandedDate === day.date;
            return (
              <li
                key={day.date}
                ref={focused ? focusedRef : undefined}
                tabIndex={focused && !expandable ? -1 : undefined}
                data-testid={`home-weekly-modal-day-${day.date}`}
                data-today={day.isToday ? "1" : undefined}
                data-done={day.isDone ? "1" : undefined}
                data-focus={focused ? "1" : undefined}
                data-expanded={expanded ? "1" : undefined}
                className={`overflow-hidden rounded-xl border outline-none transition-colors ${
                  focused
                    ? "border-sky-400 bg-sky-50 ring-2 ring-sky-200"
                    : day.isToday
                      ? "border-blue-300 bg-blue-50/70"
                      : day.isRest
                        ? "border-slate-200 bg-slate-50/70"
                        : expanded
                          ? "border-sky-300 bg-sky-50/70"
                          : "border-sky-100 bg-sky-50/50"
                }`}
              >
                {(() => {
                  const rowContent = (
                    <>
                      <span className="flex w-11 shrink-0 flex-col items-center leading-none">
                        <span className={`text-[10px] font-bold ${day.isToday ? "text-blue-600" : "text-slate-500"}`}>
                          {weekdayLabel}
                        </span>
                        <span
                          className={`mt-1 text-[12px] font-extrabold tabular-nums ${
                            day.isRest ? "text-slate-400" : "text-slate-800"
                          }`}
                        >
                          {shortDateLabel(day.date, locale)}
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          {day.isRest ? null : (
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] leading-none font-bold ${
                                planKindStyle(day.kind).chip
                              }`}
                            >
                              {kindLabel}
                            </span>
                          )}
                          {!day.isRest && day.isKey && !day.isRace ? (
                            <span className="rounded-full bg-sky-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">
                              {m.myPlan.point}
                            </span>
                          ) : null}
                          {day.isToday ? (
                            <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">
                              {t.todayLabel}
                            </span>
                          ) : null}
                          {day.isDone ? (
                            <span
                              data-testid={`home-weekly-modal-done-${day.date}`}
                              aria-label={t.doneAria}
                              className="inline-flex items-center rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] leading-none font-black text-emerald-700"
                            >
                              ✓
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                          <span
                            className={`min-w-0 text-[12.5px] leading-snug font-bold break-keep ${
                              day.isRest ? "text-slate-400" : "text-slate-800"
                            }`}
                          >
                            {day.isRest ? t.modalRest : day.summary || kindLabel}
                          </span>
                          {!day.isRest && day.distanceLabel ? (
                            <span className="shrink-0 text-[11px] font-extrabold tabular-nums text-blue-600">
                              {day.distanceLabel}
                            </span>
                          ) : null}
                        </span>
                        {day.isRest ? (
                          <span className="mt-1 block text-[11px] leading-snug font-semibold break-keep text-slate-400">
                            {t.modalRestHint}
                          </span>
                        ) : null}
                      </span>
                    </>
                  );
                  // 훈련일(상세 있음) → 탭하면 아코디언 펼침/접힘 · 휴식일·상세 없는 옛 플랜 → 조용한 한 줄
                  return expandable ? (
                    <button
                      type="button"
                      data-testid={`home-weekly-modal-toggle-${day.date}`}
                      aria-expanded={expanded}
                      aria-controls={`home-weekly-modal-detail-${day.date}`}
                      onClick={() => onToggleDay(day.date)}
                      className="flex w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left transition hover:bg-sky-50/70 active:scale-[0.998] focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none"
                    >
                      {rowContent}
                      <span
                        aria-hidden="true"
                        data-testid={`home-weekly-modal-chevron-${day.date}`}
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-[11px] leading-none font-black text-sky-600 ring-1 ring-sky-200 transition-transform duration-200 ${
                          expanded ? "rotate-180" : ""
                        }`}
                      >
                        ▾
                      </span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-3 px-3.5 py-2.5">{rowContent}</div>
                  );
                })()}
                {expanded ? <WeeklyDayDetail day={day} dateKey={day.date} panelRef={expandedRef} /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </CrewModal>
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
  const [weeklyModal, setWeeklyModal] = useState<{ focusDate: string | null; expandedDate: string | null } | null>(null);
  const openWeeklyModal = useCallback(
    (focusDate?: string | null) => {
      const focus = focusDate ?? null;
      setWeeklyModal({ focusDate: focus, expandedDate: initialExpandedDate(weekly, focus) });
    },
    [weekly],
  );
  // 한 번에 하나만 펼친다 — 펼쳐진 요일을 다시 누르면 접기(null)
  const toggleWeeklyDay = useCallback((date: string) => {
    setWeeklyModal((cur) => (cur ? { ...cur, expandedDate: cur.expandedDate === date ? null : date } : cur));
  }, []);

  const cards: { id: string; label: string; node: React.ReactNode }[] = [
    { id: "schedule", label: t.title, node: <WeeklyScheduleCard weekly={weekly} onOpen={openWeeklyModal} /> },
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

      {/* 이번 주 스케줄 상세 팝업 모달 — 대회 상세 모달과 같은 CrewModal 스타일 */}
      <WeeklyScheduleDetailModal
        weekly={weekly}
        open={weeklyModal !== null}
        focusDate={weeklyModal?.focusDate ?? null}
        expandedDate={weeklyModal?.expandedDate ?? null}
        onToggleDay={toggleWeeklyDay}
        onClose={() => setWeeklyModal(null)}
      />
    </section>
  );
}
