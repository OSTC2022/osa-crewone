"use client";

import Link from "next/link";

import { planKindStyle } from "@/components/assigned-plan-kind";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatWeeklyReleaseLabel } from "@/lib/assigned-training-plans";
import { formatMessage } from "@/lib/i18n/messages";
import { formatKoreanDate } from "@/lib/kst";
import { getPaceTopMessages } from "@/lib/pace-top-carousel";
import type { PaceWeeklyDayModel, PaceWeeklyScheduleModel } from "@/lib/pace-weekly-schedule";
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

/* ------------------------------------------------------------------ */
/* ① 주간 스케줄 (러닝 전용 · 근력·보강운동 미포함)                     */
/* ------------------------------------------------------------------ */

function WeeklyDayRow({ day, todayLabel, doneAria }: { day: PaceWeeklyDayModel; todayLabel: string; doneAria: string }) {
  const { m, locale } = useI18n();
  const style = planKindStyle(day.kind);
  const kindShort = m.myPlan.kindShort[day.kind] ?? style.short;
  const weekdayLabel = trainingWeekdayLabel(day.weekday, locale);
  return (
    <li
      data-testid={`pace-weekly-day-${day.date}`}
      data-today={day.isToday ? "1" : undefined}
      data-done={day.isDone ? "1" : undefined}
      data-kind={day.kind}
      aria-current={day.isToday ? "date" : undefined}
      className={`flex items-center gap-2 rounded-xl px-1.5 py-1 ${
        day.isToday ? "bg-sky-50 ring-1 ring-sky-200" : ""
      }`}
    >
      <span
        className={`flex h-7 w-7 shrink-0 flex-col items-center justify-center rounded-lg leading-none ${
          day.isToday
            ? "bg-blue-600 text-white"
            : day.isRest
              ? "bg-slate-50 text-slate-400"
              : "bg-sky-50/80 text-slate-600"
        }`}
      >
        <span className="text-[10.5px] font-extrabold">{weekdayLabel}</span>
        <span className={`mt-0.5 text-[8.5px] font-bold tabular-nums ${day.isToday ? "text-sky-100" : "text-slate-400"}`}>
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
        className={`min-w-0 flex-1 truncate text-[11.5px] ${
          day.isRest
            ? "text-slate-400"
            : day.isKey || day.isRace
              ? "font-extrabold text-slate-900"
              : "font-semibold text-slate-700"
        }`}
      >
        {day.summary || kindShort}
      </span>
      {day.isToday ? (
        <span className="shrink-0 rounded-full bg-blue-600 px-1.5 py-0.5 text-[9px] leading-none font-extrabold text-white">
          {todayLabel}
        </span>
      ) : null}
      {day.distanceLabel ? (
        <span className="shrink-0 text-[10.5px] font-extrabold tabular-nums whitespace-nowrap text-slate-600">
          {day.distanceLabel}
        </span>
      ) : null}
      {day.isDone ? (
        <span
          data-testid={`pace-weekly-done-${day.date}`}
          aria-label={doneAria}
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-[10px] leading-none font-extrabold text-white"
        >
          ✓
        </span>
      ) : null}
    </li>
  );
}

export function PaceWeeklyScheduleCard({
  weekly,
}: {
  weekly: PaceWeeklyScheduleModel | null | undefined;
}) {
  const { locale } = useI18n();
  const t = getPaceTopMessages(locale);
  const data: PaceWeeklyScheduleModel = weekly ?? { state: "empty" };

  if (data.state === "empty") {
    return (
      <div data-testid="pace-top-weekly" data-state="empty" className="space-y-2">
        <div
          data-testid="pace-weekly-empty"
          className="rounded-2xl border border-dashed border-sky-200 bg-white px-4 py-4 text-center shadow-[var(--shadow-soft)]"
        >
          <span className="text-[24px]" aria-hidden="true">
            🗓️
          </span>
          <h3 className="mt-1 text-[13.5px] leading-snug font-extrabold text-slate-900">{t.weeklyEmptyTitle}</h3>
          <p className="mt-1 text-[11.5px] leading-relaxed font-semibold text-slate-500">{t.weeklyEmptyHint}</p>
          <Link
            href="/my-plan/create"
            data-testid="pace-weekly-create"
            className="mt-3 inline-flex h-10 w-full items-center justify-center rounded-xl bg-sky-600 px-4 text-[12.5px] font-extrabold text-white shadow-sm transition-colors hover:bg-sky-700"
          >
            {t.weeklyCreateCta}
          </Link>
        </div>
      </div>
    );
  }

  if (data.state === "upcoming") {
    return (
      <div data-testid="pace-top-weekly" data-state="upcoming" className="space-y-2">
        <div
          data-testid="pace-weekly-upcoming"
          className="rounded-2xl border border-sky-100 bg-white px-4 py-4 text-center shadow-[var(--shadow-soft)]"
        >
          <span className="text-[24px]" aria-hidden="true">
            🏃
          </span>
          <h3 className="mt-1 text-[13.5px] leading-snug font-extrabold text-slate-900">{t.weeklyUpcomingTitle}</h3>
          <p className="mt-1 text-[11.5px] leading-relaxed font-semibold text-slate-500">
            {formatMessage(t.weeklyUpcomingHint, {
              date: formatKoreanDate(data.startDate, locale),
              days: data.daysUntilStart,
            })}
          </p>
          <Link
            href="/my-plan"
            data-testid="pace-weekly-upcoming-link"
            className="mt-3 inline-flex h-9 items-center justify-center rounded-xl bg-sky-50 px-4 text-[12px] font-extrabold text-sky-700 ring-1 ring-sky-200 transition-colors hover:bg-sky-100"
          >
            {t.weeklyViewAll}
          </Link>
        </div>
      </div>
    );
  }

  if (data.state === "locked") {
    const when =
      data.nextReleaseAtMs != null ? formatWeeklyReleaseLabel(data.nextReleaseAtMs, locale) : null;
    return (
      <div data-testid="pace-top-weekly" data-state="locked" className="space-y-2">
        <div
          data-testid="pace-weekly-locked"
          className="rounded-2xl border border-sky-100 bg-white px-4 py-4 text-center shadow-[var(--shadow-soft)]"
        >
          <span className="text-[24px]" aria-hidden="true">
            🔒
          </span>
          <h3 className="mt-1 text-[13.5px] leading-snug font-extrabold text-slate-900">{t.weeklyLockedTitle}</h3>
          <p className="mt-1 text-[11.5px] leading-relaxed font-semibold text-slate-500">
            {when ? formatMessage(t.weeklyLockedHint, { when }) : t.weeklyLockedHintFallback}
          </p>
          <Link
            href="/my-plan"
            data-testid="pace-weekly-locked-link"
            className="mt-3 inline-flex h-9 items-center justify-center rounded-xl bg-sky-50 px-4 text-[12px] font-extrabold text-sky-700 ring-1 ring-sky-200 transition-colors hover:bg-sky-100"
          >
            {t.weeklyViewAll}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="pace-top-weekly" data-state="schedule" className="space-y-2">
      <div
        data-testid="pace-weekly-card"
        className="rounded-2xl border border-sky-100 bg-white p-3 shadow-[var(--shadow-soft)]"
      >
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h3 className="flex min-w-0 items-center gap-1.5 text-[13px] font-extrabold text-slate-900">
            <span aria-hidden="true">🗓</span>
            <span className="truncate">{t.weeklyTitle}</span>
          </h3>
          <Link
            href="/my-plan"
            data-testid="pace-weekly-all"
            className="shrink-0 text-[11px] font-extrabold whitespace-nowrap text-blue-600 hover:underline"
          >
            {t.weeklyViewAll}
          </Link>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2 px-0.5 text-[11px]">
          <span className="min-w-0 truncate font-bold text-slate-500">
            {weekRangeLabel(data.weekStart, data.weekEnd, locale)} ·{" "}
            {formatMessage(t.weeklyWeekOf, { week: data.weekIndex, total: data.totalWeeks })}
          </span>
          {data.weeklyKm > 0 ? (
            <span className="shrink-0 font-extrabold text-sky-700">
              {formatMessage(t.weeklyKm, { km: data.weeklyKm })}
            </span>
          ) : null}
        </div>
        <ul className="mt-1.5 space-y-0.5" data-testid="pace-weekly-days">
          {data.days.map((day) => (
            <WeeklyDayRow key={day.date} day={day} todayLabel={t.weeklyToday} doneAria={t.weeklyDoneAria} />
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* ② 최근 러닝 기록 분석                                              */
/* ------------------------------------------------------------------ */

export type PaceRecentRunItem = {
  id: string;
  shortDateLabel: string;
  distanceLabel: string;
  paceLabel: string;
  hrLabel: string;
};

export type PaceRecentRunCardProps = {
  hasAnalysis: boolean;
  runsCount: number;
  runLabel: string;
  distanceText: string;
  durationText: string;
  paceText: string;
  hrText: string;
  intensityPercent: number;
  intensityPercentText: string;
  zoneLabelText: string;
  zoneColor: string;
  coachNote: string | null;
  recentRuns: PaceRecentRunItem[];
};

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-sky-50/70 px-2.5 py-2">
      <div className="text-[10px] font-bold text-slate-400">{label}</div>
      <div className="mt-0.5 text-[15px] leading-tight font-extrabold tracking-tight tabular-nums text-slate-900">
        {value}
      </div>
    </div>
  );
}

export function PaceRecentRunCard(props: PaceRecentRunCardProps) {
  const { locale, m } = useI18n();
  const pm = m.pace;
  const t = getPaceTopMessages(locale);
  const { hasAnalysis } = props;
  return (
    <div
      data-testid="pace-top-recent-run"
      data-state={hasAnalysis ? "ready" : "empty"}
      className="rounded-2xl border border-sky-100 bg-white p-4 shadow-[var(--shadow-soft)]"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[13.5px] font-extrabold text-slate-900">{t.recentTitle}</h3>
          <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-400">
            {hasAnalysis ? props.runLabel : t.recentEmptySub}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-700 ring-1 ring-emerald-100">
          {hasAnalysis ? formatMessage(pm.runsCount, { count: props.runsCount }) : "—"}
        </span>
      </div>

      {!hasAnalysis ? (
        <div className="mt-3 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-3 text-center">
          <p className="text-[12.5px] font-extrabold text-slate-700">{t.recentEmptyTitle}</p>
          <p className="mt-1 text-[11.5px] leading-relaxed font-semibold text-slate-500">{t.recentEmptyHint}</p>
          <a
            href="#vdot-section-run"
            data-testid="pace-recent-go-detail-empty"
            className="mt-2.5 inline-flex h-9 items-center justify-center rounded-xl bg-white px-3 text-[11.5px] font-extrabold text-blue-700 ring-1 ring-sky-200 hover:bg-sky-50"
          >
            {t.recentGoDetail}
          </a>
        </div>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2" data-testid="pace-recent-stats">
            <MiniStat label={pm.statPace} value={props.paceText} />
            <MiniStat label={pm.statHr} value={props.hrText} />
            <MiniStat label={pm.statDistance} value={props.distanceText} />
            <MiniStat label={pm.statDuration} value={props.durationText} />
          </div>

          <div className="mt-3 rounded-xl bg-sky-50/60 px-3 py-2.5" data-testid="pace-recent-intensity">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-500">{t.recentIntensity}</span>
              <span className="text-[13.5px] font-extrabold tabular-nums text-slate-900">
                {props.intensityPercentText}
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.max(0, Math.min(100, props.intensityPercent))}%`,
                  background: "linear-gradient(90deg,#93c5fd 0%,#2563eb 100%)",
                }}
              />
            </div>
            <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-600">
              <span
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ background: props.zoneColor }}
                aria-hidden="true"
              />
              <span className="min-w-0 truncate">{props.zoneLabelText}</span>
            </p>
          </div>

          {props.coachNote ? (
            <p
              className="mt-2.5 rounded-xl bg-slate-50 px-3 py-2 text-[11.5px] leading-[1.65] text-slate-600"
              data-testid="pace-recent-coach"
            >
              <span className="mb-0.5 block text-[10.5px] font-extrabold text-slate-400">{t.recentCoach}</span>
              {props.coachNote}
            </p>
          ) : null}

          {props.recentRuns.length > 0 ? (
            <div className="mt-2.5" data-testid="pace-recent-list">
              <div className="px-0.5 text-[10.5px] font-extrabold text-slate-400">{t.recentLatest}</div>
              <ul className="mt-1 space-y-1">
                {props.recentRuns.map((r) => (
                  <li
                    key={r.id}
                    className="flex items-center gap-2 rounded-lg bg-sky-50/50 px-2 py-1 text-[11px]"
                  >
                    <span className="min-w-0 flex-1 truncate font-bold text-slate-600">{r.shortDateLabel}</span>
                    <span className="shrink-0 font-extrabold tabular-nums whitespace-nowrap text-slate-800">
                      {r.distanceLabel}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums whitespace-nowrap text-slate-500">
                      {r.paceLabel}
                    </span>
                    <span className="w-[54px] shrink-0 text-right font-semibold tabular-nums whitespace-nowrap text-slate-500">
                      {r.hrLabel}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="mt-2 text-[11px] leading-relaxed font-semibold text-slate-400">{t.recentHint}</p>
          <div className="mt-1 flex justify-end">
            <a
              href="#vdot-section-run"
              data-testid="pace-recent-go-detail"
              className="text-[11px] font-extrabold text-blue-600 hover:underline"
            >
              {t.recentGoDetail}
            </a>
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* ③ 훈련 페이스 존 (E·M·T·I·R)                                       */
/* ------------------------------------------------------------------ */

export type PaceZonesCardRow = {
  key: "E" | "M" | "T" | "I" | "R";
  label: string;
  range: string;
};

export type PaceZonesCardProps = {
  vdotLabel: string | null;
  levelText: string | null;
  source: "garmin" | "pb" | null;
  rows: PaceZonesCardRow[];
  lowSampleText: string | null;
};

export function PaceZonesCard({ vdotLabel, levelText, source, rows, lowSampleText }: PaceZonesCardProps) {
  const { locale } = useI18n();
  const t = getPaceTopMessages(locale);
  const ready = Boolean(vdotLabel) && rows.length > 0;
  return (
    <div
      data-testid="pace-top-zones"
      data-state={ready ? "ready" : "empty"}
      className="rounded-2xl border border-sky-100 bg-white p-4 shadow-[var(--shadow-soft)]"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[13.5px] font-extrabold text-slate-900">{t.zonesTitle}</h3>
          <p className="mt-0.5 text-[11px] font-semibold text-slate-400">
            {ready ? formatMessage(t.zonesSubtitle, { vdot: vdotLabel ?? "-" }) : t.zonesEmptySub}
          </p>
        </div>
        {ready ? (
          <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 ring-1 ring-emerald-100">
            {source === "pb"
              ? formatMessage(t.zonesPbBadge, { vdot: vdotLabel ?? "-" })
              : `VDOT ${vdotLabel}${levelText ? ` · ${levelText}` : ""}`}
          </span>
        ) : null}
      </div>

      {!ready ? (
        <div className="mt-3 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-3 text-center">
          <p className="text-[12.5px] font-extrabold text-slate-700">{t.zonesEmptyTitle}</p>
          <p className="mt-1 text-[11.5px] leading-relaxed font-semibold text-slate-500">{t.zonesEmptyHint}</p>
          <a
            href="#vdot-section-run"
            data-testid="pace-zones-go-detail"
            className="mt-2.5 inline-flex h-9 items-center justify-center rounded-xl bg-white px-3 text-[11.5px] font-extrabold text-blue-700 ring-1 ring-sky-200 hover:bg-sky-50"
          >
            {t.zonesGoEmpty}
          </a>
        </div>
      ) : (
        <>
          {lowSampleText ? (
            <p
              className="mt-2 inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-extrabold text-amber-700 ring-1 ring-amber-200"
              data-testid="pace-zones-low-sample"
            >
              {lowSampleText}
            </p>
          ) : null}
          <ul className="mt-3 space-y-1.5" data-testid="pace-zones-rows">
            {rows.map((row) => (
              <li
                key={row.key}
                data-testid={`pace-zones-row-${row.key}`}
                className="flex items-center gap-2.5 rounded-xl bg-sky-50/60 px-2.5 py-1.5"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[11px] font-extrabold text-blue-700 ring-1 ring-blue-100">
                  {row.key}
                </span>
                <span className="min-w-0 flex-1 truncate text-[12px] font-extrabold text-slate-800">{row.label}</span>
                <span className="shrink-0 text-right text-[12px] font-extrabold tabular-nums whitespace-nowrap text-slate-900">
                  {row.range}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-2.5 flex justify-end">
            <a
              href="#vdot-pace-card"
              data-testid="pace-zones-go-detail"
              className="text-[11px] font-extrabold text-blue-600 hover:underline"
            >
              {t.zonesGoDetail}
            </a>
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* ④ 심박 · 젖산역치(LT) 존                                           */
/* ------------------------------------------------------------------ */

export type PaceHrZoneRow = {
  key: string;
  name: string;
  low: number;
  high: number;
  color: string;
  leftPct: number;
  widthPct: number;
};

export type PaceHrLtCardProps = {
  hrMax: number;
  hrRest: number | null;
  karv: boolean;
  lt1: { low: number; high: number };
  lt2: { low: number; high: number };
  zones: PaceHrZoneRow[];
};

export function PaceHrLtCard({ hrMax, hrRest, karv, lt1, lt2, zones }: PaceHrLtCardProps) {
  const { locale } = useI18n();
  const t = getPaceTopMessages(locale);
  return (
    <div
      data-testid="pace-top-hr-lt"
      data-state="ready"
      className="rounded-2xl border border-sky-100 bg-white p-4 shadow-[var(--shadow-soft)]"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[13.5px] font-extrabold text-slate-900">{t.hrTitle}</h3>
          <p className="mt-0.5 text-[11px] font-semibold text-slate-400">
            {karv
              ? formatMessage(t.hrSubtitleKarv, { hr: hrMax, rest: hrRest ?? 60 })
              : formatMessage(t.hrSubtitle, { hr: hrMax })}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-extrabold whitespace-nowrap text-blue-700 ring-1 ring-blue-100">
          {karv ? t.hrKarvBadge : t.hrHrmaxBadge}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2" data-testid="pace-hr-lt-boxes">
        <div className="rounded-xl bg-amber-50/70 px-2.5 py-2 ring-1 ring-amber-100">
          <div className="text-[10px] font-extrabold text-amber-700">{t.hrLt1}</div>
          <div className="mt-0.5 text-[16px] leading-tight font-extrabold tabular-nums text-amber-600">
            {lt1.low}~{lt1.high}{" "}
            <span className="text-[9.5px] font-bold text-amber-500/80">bpm</span>
          </div>
        </div>
        <div className="rounded-xl bg-orange-50/70 px-2.5 py-2 ring-1 ring-orange-100">
          <div className="text-[10px] font-extrabold text-orange-700">{t.hrLt2}</div>
          <div className="mt-0.5 text-[16px] leading-tight font-extrabold tabular-nums text-orange-600">
            {lt2.low}~{lt2.high}{" "}
            <span className="text-[9.5px] font-bold text-orange-500/80">bpm</span>
          </div>
        </div>
      </div>

      <ul className="mt-3 space-y-2" data-testid="pace-hr-zones">
        {zones.map((z) => (
          <li key={z.key} data-testid={`pace-hr-zone-${z.key}`}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 truncate text-[11.5px] font-extrabold text-slate-800">{z.name}</span>
              <span className="shrink-0 text-[11.5px] font-extrabold tabular-nums text-slate-900">
                {z.low}~{z.high} <span className="text-[9px] font-bold text-slate-400">bpm</span>
              </span>
            </div>
            <div className="relative mt-1 h-1.5 w-full rounded-full bg-slate-100">
              <div
                className="absolute top-0 h-full rounded-full"
                style={{ left: `${z.leftPct}%`, width: `${z.widthPct}%`, background: z.color }}
              />
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-2.5 flex justify-end">
        <a
          href="#vdot-section-zones"
          data-testid="pace-hr-go-detail"
          className="text-[11px] font-extrabold text-blue-600 hover:underline"
        >
          {t.hrGoDetail}
        </a>
      </div>
    </div>
  );
}
