"use client";

import { useMemo, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { localizePlanRequestError, localizePlanRequestEventLabel, localizeWeekday } from "@/lib/i18n/labels";
import { formatMessage } from "@/lib/i18n/messages";
import { diffDateKeys, formatKoreanDate } from "@/lib/kst";
import {
  MAX_POINT_DAYS,
  PLAN_REQUEST_EVENTS,
  PLAN_REQUEST_EVENT_LABELS,
  eventFromRaceDistances,
  formatGoalTimeLabel,
  searchPlanRequestRaces,
  togglePlanPointDay,
  validatePlanRequestInput,
  type PlanRequestEvent,
  type PlanRequestRaceOption,
} from "@/lib/plan-requests";
import { PLANNER_WEEKDAYS, type PlannerWeekday } from "@/lib/training-planner-patterns";
import {
  buildPlannerSafetyWarnings,
  PLANNER_INTENSITY_MODES,
  PLANNER_INTENSITY_PROFILES,
  PLANNER_INJURY_STATUSES,
  PLANNER_RUNNING_EXPERIENCES,
  normalizePlannerIntensityMode,
  type PlannerIntensityMode,
  type PlannerInjuryStatus,
  type PlannerRunningExperience,
} from "@/lib/training-planner";
import { plannerIntensityHint, plannerIntensityLabel, plannerIntensityWarning } from "@/lib/planner-intensity-i18n";
import {
  plannerRunningExperienceLabel,
  plannerSafetyWarningClass,
  plannerShortPlanNotice,
} from "@/lib/planner-safety-i18n";

const inputClass =
  "h-11 w-full min-w-0 rounded-xl border border-sky-200 bg-white px-3 text-[15px] font-semibold text-slate-800 outline-none placeholder:font-normal placeholder:text-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-100";
const labelClass = "text-[12px] font-bold text-slate-600";

type SubmittedSummary = {
  name: string;
  goalLabel: string;
  raceName: string | null;
  raceDate: string | null;
  pointDays: PlannerWeekday[];
  intensityMode: PlannerIntensityMode;
};

/**
 * /plan-request — 간편 스케줄 신청서 (클라이언트)
 *  · 이름 · 키/체중(한 줄 2칸) · 목표 대회(공용 대회 연관검색 + 자유 입력) · 종목 · 목표 기록 · 메인 훈련 가능 요일 · 한 줄 메모
 *  · 요일은 연속(화·수, 토·일, 일·월) 선택을 막고 간결한 이유를 보여 준다 (최대 3일)
 *  · 제출 → POST /api/plan-requests → crew_site_settings 저장 → 완료 화면
 */
export function PlanRequestForm({
  viewerName,
  loggedIn,
  todayKst,
  raceOptions,
}: {
  viewerName: string;
  loggedIn: boolean;
  todayKst: string;
  raceOptions: PlanRequestRaceOption[];
}) {
  const { locale, m } = useI18n();
  const pm = m.planRequest;
  const ps = m.plannerSafety;
  const [name, setName] = useState(viewerName);
  const [heightCm, setHeightCm] = useState("");
  const [weightKg, setWeightKg] = useState("");

  const [goalRaceName, setGoalRaceName] = useState("");
  const [goalRaceId, setGoalRaceId] = useState<string | null>(null);
  const [goalRaceDate, setGoalRaceDate] = useState("");
  const [raceOpen, setRaceOpen] = useState(false);

  const [goalEvent, setGoalEvent] = useState<PlanRequestEvent>("full");
  const [goalHours, setGoalHours] = useState("");
  const [goalMinutes, setGoalMinutes] = useState("");
  const [goalSecondsPart, setGoalSecondsPart] = useState("");

  const [pointDays, setPointDays] = useState<PlannerWeekday[]>([]);
  const [weekdayError, setWeekdayError] = useState<string | null>(null);
  const [intensityMode, setIntensityMode] = useState<PlannerIntensityMode>("balanced");
  const [runningExperience, setRunningExperience] = useState<PlannerRunningExperience | null>(null);
  const [injuryStatus, setInjuryStatus] = useState<PlannerInjuryStatus | null>(null);
  const [memo, setMemo] = useState("");

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<SubmittedSummary | null>(null);

  const raceMatches = useMemo(
    () => searchPlanRequestRaces(raceOptions, goalRaceName),
    [raceOptions, goalRaceName],
  );

  // 대회 날짜 기준 주수 — 4~9주면 단기 플랜 안내 배너
  const raceWeeks = useMemo(() => {
    if (!goalRaceDate || goalRaceDate < todayKst) return null;
    const days = diffDateKeys(todayKst, goalRaceDate) + 1;
    return Math.max(1, Math.floor(days / 7));
  }, [goalRaceDate, todayKst]);
  const shortPlanNotice = raceWeeks != null ? plannerShortPlanNotice(raceWeeks, runningExperience, locale) : null;
  const safetyWarnings = buildPlannerSafetyWarnings(
    { intensityMode, runningExperience, injuryStatus },
    locale,
  );

  function pickRace(opt: PlanRequestRaceOption) {
    setGoalRaceName(opt.title);
    setGoalRaceId(opt.id);
    setGoalRaceDate(opt.date);
    setGoalEvent((cur) => eventFromRaceDistances(opt.distances, cur));
    setRaceOpen(false);
    setFormError(null);
  }

  function handleRaceInputChange(value: string) {
    setGoalRaceName(value);
    setGoalRaceId(null);
    setRaceOpen(true);
    setFormError(null);
  }

  function handleDayClick(day: PlannerWeekday) {
    const res = togglePlanPointDay(pointDays, day);
    if (res.error) {
      setWeekdayError(localizePlanRequestError(res.error, locale));
      return;
    }
    setPointDays(res.days);
    setWeekdayError(null);
    setFormError(null);
  }

  function goalSecondsTotal(): number {
    const h = Number(goalHours || 0);
    const m = Number(goalMinutes || 0);
    const s = Number(goalSecondsPart || 0);
    if (![h, m, s].every((n) => Number.isFinite(n) && n >= 0)) return 0;
    return Math.round(h * 3600 + m * 60 + s);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    const goalSeconds = goalSecondsTotal();
    const payload = {
      name,
      heightCm: heightCm.trim() === "" ? null : Number(heightCm),
      weightKg: weightKg.trim() === "" ? null : Number(weightKg),
      goalEvent,
      goalSeconds,
      goalRaceName: goalRaceName.trim() || undefined,
      goalRaceDate: goalRaceDate || undefined,
      goalRaceId: goalRaceId || undefined,
      pointDays,
      memo: memo.trim() || undefined,
      intensityMode,
      runningExperience: runningExperience ?? undefined,
      injuryStatus: injuryStatus ?? undefined,
    };
    const validated = validatePlanRequestInput(payload, { todayKey: todayKst });
    if (!validated.ok) {
      setFormError(localizePlanRequestError(validated.error, locale));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/plan-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || data.ok !== true) throw new Error(data.error || pm.errSubmit);
      setSubmitted({
        name: validated.value.name,
        goalLabel: `${localizePlanRequestEventLabel(validated.value.goalEvent, locale, PLAN_REQUEST_EVENT_LABELS[validated.value.goalEvent])} ${formatGoalTimeLabel(validated.value.goalSeconds)}`,
        raceName: validated.value.goalRaceName,
        raceDate: validated.value.goalRaceDate,
        pointDays: validated.value.pointDays,
        intensityMode: normalizePlannerIntensityMode(validated.value.intensityMode),
      });
    } catch (err) {
      setFormError(err instanceof Error ? localizePlanRequestError(err.message, locale) : pm.errSubmit);
    } finally {
      setSubmitting(false);
    }
  }

  function resetForm() {
    setSubmitted(null);
    setPointDays([]);
    setWeekdayError(null);
    setGoalHours("");
    setGoalMinutes("");
    setGoalSecondsPart("");
    setMemo("");
    setRunningExperience(null);
    setInjuryStatus(null);
    setFormError(null);
  }

  if (submitted) {
    return (
      <section
        data-testid="plan-request-success"
        className="rounded-2xl border border-sky-100 bg-white p-6 text-center shadow-[0_10px_30px_-22px_rgba(37,99,235,0.45)]"
      >
        <span className="text-[38px]" aria-hidden="true">
          ✅
        </span>
        <h2 className="mt-1 text-[18px] font-extrabold text-slate-900">{pm.successTitle}</h2>
        <p className="mt-1.5 text-[12.5px] leading-relaxed font-semibold text-slate-500">
          {pm.successBody}
        </p>
        <dl className="mt-4 space-y-1.5 rounded-xl bg-sky-50/70 px-3 py-3 text-left text-[12.5px]">
          <div className="flex justify-between gap-2">
            <dt className="font-semibold text-slate-500">{pm.fName}</dt>
            <dd className="font-extrabold text-slate-800">{submitted.name}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="font-semibold text-slate-500">{pm.fGoal}</dt>
            <dd className="font-extrabold text-slate-800">{submitted.goalLabel}</dd>
          </div>
          {submitted.raceName ? (
            <div className="flex justify-between gap-2">
              <dt className="shrink-0 font-semibold text-slate-500">{pm.fRace}</dt>
              <dd className="text-right font-extrabold text-slate-800">
                {submitted.raceName}
                {submitted.raceDate ? ` · ${submitted.raceDate.replace(/-/g, ".")}` : ""}
              </dd>
            </div>
          ) : null}
          <div className="flex justify-between gap-2">
            <dt className="font-semibold text-slate-500">{pm.fDays}</dt>
            <dd className="font-extrabold text-slate-800">
              {submitted.pointDays.map((d) => localizeWeekday(d, locale)).join(" · ")}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="font-semibold text-slate-500">{pm.fIntensity}</dt>
            <dd className="font-extrabold text-slate-800">{plannerIntensityLabel(submitted.intensityMode, locale)}</dd>
          </div>
        </dl>
        <button
          type="button"
          data-testid="plan-request-again"
          onClick={resetForm}
          className="mt-4 h-11 w-full rounded-xl border border-sky-200 bg-white text-[13px] font-bold text-sky-700 hover:bg-sky-50"
        >
          {pm.newRequest}
        </button>
      </section>
    );
  }

  return (
    <form
      data-testid="plan-request-form"
      onSubmit={handleSubmit}
      noValidate
      className="space-y-4 rounded-2xl border border-sky-100 bg-white p-4 shadow-[0_10px_30px_-24px_rgba(37,99,235,0.45)]"
    >
      {/* 1. 이름 */}
      <div className="space-y-1.5">
        <label className={labelClass} htmlFor="plan-request-name">
          {loggedIn ? pm.nameLoggedIn : pm.nameLabel}
        </label>
        <input
          id="plan-request-name"
          data-testid="plan-request-name"
          type="text"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setFormError(null);
          }}
          maxLength={30}
          placeholder={pm.namePh}
          autoComplete="name"
          className={inputClass}
        />
      </div>

      {/* 2. 키 · 체중 */}
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <label className={labelClass} htmlFor="plan-request-height">
            {pm.height}
          </label>
          <div className="relative">
            <input
              id="plan-request-height"
              data-testid="plan-request-height"
              type="number"
              inputMode="numeric"
              value={heightCm}
              onChange={(e) => {
                setHeightCm(e.target.value);
                setFormError(null);
              }}
              min={120}
              max={220}
              placeholder="170"
              className={inputClass + " pr-10"}
            />
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[11px] font-bold text-slate-400">
              cm
            </span>
          </div>
        </div>
        <div className="space-y-1.5">
          <label className={labelClass} htmlFor="plan-request-weight">
            {pm.weight}
          </label>
          <div className="relative">
            <input
              id="plan-request-weight"
              data-testid="plan-request-weight"
              type="number"
              inputMode="decimal"
              step="0.1"
              value={weightKg}
              onChange={(e) => {
                setWeightKg(e.target.value);
                setFormError(null);
              }}
              min={30}
              max={200}
              placeholder="65"
              className={inputClass + " pr-10"}
            />
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[11px] font-bold text-slate-400">
              kg
            </span>
          </div>
        </div>
      </div>

      <div className="border-t border-sky-50" />

      {/* 3. 목표 대회 — 공용 대회 연관검색 + 자유 입력 */}
      <div className="space-y-1.5">
        <label className={labelClass} htmlFor="plan-request-race-name">
          {pm.raceLabel}{" "}
          <span className="font-semibold text-slate-400">{pm.raceOptional}</span>
        </label>
        <div
          className="relative"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setRaceOpen(false);
          }}
        >
          <input
            id="plan-request-race-name"
            data-testid="plan-request-race-name"
            type="text"
            role="combobox"
            aria-expanded={raceOpen && raceMatches.length > 0}
            aria-controls="plan-request-race-suggestions"
            aria-autocomplete="list"
            value={goalRaceName}
            onChange={(e) => handleRaceInputChange(e.target.value)}
            onFocus={() => setRaceOpen(true)}
            maxLength={60}
            placeholder={pm.racePh}
            autoComplete="off"
            className={inputClass}
          />
          {raceOpen && raceMatches.length > 0 ? (
            <ul
              id="plan-request-race-suggestions"
              data-testid="plan-request-race-suggestions"
              role="listbox"
              aria-label={pm.raceSuggestAria}
              className="absolute inset-x-0 top-[calc(100%+6px)] z-30 max-h-64 overflow-y-auto rounded-xl border border-sky-200 bg-white py-1 shadow-[0_16px_40px_-18px_rgba(15,23,42,0.35)]"
            >
              {raceMatches.map((opt) => (
                <li key={opt.id} role="option" aria-selected={goalRaceId === opt.id}>
                  <button
                    type="button"
                    data-testid="plan-request-race-option"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pickRace(opt)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-sky-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-bold text-slate-800">{opt.title}</span>
                      <span className="mt-0.5 block text-[10.5px] font-semibold text-slate-400">
                        {opt.date.replace(/-/g, ".")}
                        {opt.region ? ` · ${opt.region}` : ""}
                        {opt.distances.length > 0 ? ` · ${opt.distances.slice(0, 3).join("/")}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] font-bold text-sky-600">{pm.pick}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label className={labelClass + " text-[11px] text-slate-500"} htmlFor="plan-request-race-date">
              {pm.raceDateLabel} <span className="font-semibold text-slate-400">{pm.optional}</span>
            </label>
            <input
              id="plan-request-race-date"
              data-testid="plan-request-race-date"
              type="date"
              value={goalRaceDate}
              min={todayKst}
              onChange={(e) => {
                setGoalRaceDate(e.target.value);
                setFormError(null);
              }}
              className={inputClass + " text-[13px]"}
            />
          </div>
          <div className="flex flex-col justify-end">
            {goalRaceDate ? (
              <p
                data-testid="plan-request-race-date-label"
                className="flex h-11 items-center rounded-xl bg-sky-50 px-2.5 text-[11.5px] font-bold text-sky-700"
              >
                {formatKoreanDate(goalRaceDate, locale)}
              </p>
            ) : (
              <p className="flex h-11 items-center px-0.5 text-[11px] font-semibold text-slate-400">
                {pm.raceDateHint}
              </p>
            )}
          </div>
        </div>
        {shortPlanNotice ? (
          <p
            data-testid="plan-request-short-plan-notice"
            data-tone={shortPlanNotice.tone}
            className={
              "rounded-xl border px-3 py-2 text-[11.5px] leading-relaxed font-bold break-keep " +
              (shortPlanNotice.tone === "warn"
                ? "border-orange-300 bg-orange-50 text-orange-800"
                : "border-sky-200 bg-sky-50 text-sky-800")
            }
          >
            {shortPlanNotice.tone === "warn" ? "⚠️ " : "ℹ️ "}
            {shortPlanNotice.text}
          </p>
        ) : null}
      </div>

      {/* 4. 종목 · 목표 기록 */}
      <div className="space-y-2">
        <div className="space-y-1.5">
          <span className={labelClass}>{pm.eventLabel}</span>
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label={pm.eventLabel}>
            {PLAN_REQUEST_EVENTS.map((ev) => {
              const active = goalEvent === ev;
              return (
                <button
                  key={ev}
                  type="button"
                  aria-pressed={active}
                  data-testid={`plan-request-event-${ev}`}
                  onClick={() => {
                    setGoalEvent(ev);
                    setFormError(null);
                  }}
                  className={
                    "h-10 rounded-xl border text-[13px] font-extrabold transition " +
                    (active
                      ? "border-sky-500 bg-sky-600 text-white shadow-[0_8px_18px_-12px_rgba(37,99,235,0.95)]"
                      : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                  }
                >
                  {localizePlanRequestEventLabel(ev, locale, PLAN_REQUEST_EVENT_LABELS[ev])}
                </button>
              );
            })}
          </div>
        </div>
        <div className="space-y-1.5">
          <span className={labelClass}>{pm.goalTimeLabel}</span>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              inputMode="numeric"
              aria-label={pm.goalHoursAria}
              data-testid="plan-request-goal-hours"
              value={goalHours}
              onChange={(e) => {
                setGoalHours(e.target.value);
                setFormError(null);
              }}
              min={0}
              max={23}
              placeholder="0"
              className="h-11 w-full min-w-0 rounded-xl border border-sky-200 bg-white px-2 text-center text-[15px] font-bold text-slate-800 outline-none placeholder:font-normal placeholder:text-slate-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
            />
            <span className="text-[14px] font-extrabold text-slate-400">:</span>
            <input
              type="number"
              inputMode="numeric"
              aria-label={pm.goalMinutesAria}
              data-testid="plan-request-goal-minutes"
              value={goalMinutes}
              onChange={(e) => {
                setGoalMinutes(e.target.value);
                setFormError(null);
              }}
              min={0}
              max={59}
              placeholder="30"
              className="h-11 w-full min-w-0 rounded-xl border border-sky-200 bg-white px-2 text-center text-[15px] font-bold text-slate-800 outline-none placeholder:font-normal placeholder:text-slate-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
            />
            <span className="text-[14px] font-extrabold text-slate-400">:</span>
            <input
              type="number"
              inputMode="numeric"
              aria-label={pm.goalSecondsAria}
              data-testid="plan-request-goal-seconds"
              value={goalSecondsPart}
              onChange={(e) => {
                setGoalSecondsPart(e.target.value);
                setFormError(null);
              }}
              min={0}
              max={59}
              placeholder="00"
              className="h-11 w-full min-w-0 rounded-xl border border-sky-200 bg-white px-2 text-center text-[15px] font-bold text-slate-800 outline-none placeholder:font-normal placeholder:text-slate-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
            />
          </div>
        </div>
      </div>

      {/* 5. 메인(포인트) 훈련 가능 요일 */}
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className={labelClass}>{pm.daysLabel}</span>
          <span className="text-[10.5px] font-semibold text-slate-400">
            {formatMessage(pm.daysCount, { count: pointDays.length, max: MAX_POINT_DAYS })}
          </span>
        </div>
        <div className="grid grid-cols-7 gap-1.5" role="group" aria-label={pm.daysAria}>
          {PLANNER_WEEKDAYS.map((day) => {
            const active = pointDays.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={active}
                aria-label={formatMessage(pm.dayAria, { day: localizeWeekday(day, locale) })}
                data-testid={`plan-request-day-${day}`}
                onClick={() => handleDayClick(day)}
                className={
                  "h-11 rounded-xl border text-[14px] font-extrabold transition " +
                  (active
                    ? "border-sky-500 bg-sky-600 text-white shadow-[0_8px_18px_-12px_rgba(37,99,235,0.95)]"
                    : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                }
              >
                {localizeWeekday(day, locale)}
              </button>
            );
          })}
        </div>
        {weekdayError ? (
          <p
            role="alert"
            data-testid="plan-request-weekday-error"
            className="rounded-xl border border-rose-100 bg-rose-50 px-3 py-2 text-[12px] leading-relaxed font-semibold text-rose-700"
          >
            {weekdayError}
          </p>
        ) : (
          <p className="text-[11px] leading-relaxed font-semibold text-slate-400">
            {pm.daysHint}
          </p>
        )}
      </div>

      {/* 5-2. 원하는 훈련 강도 · 양 (4단계 · 기본 보통) */}
      <div className="space-y-2">
        <span className={labelClass}>{pm.intensityLabel}</span>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="group" aria-label={pm.intensityLabel}>
          {PLANNER_INTENSITY_MODES.map((mode) => {
            const profile = PLANNER_INTENSITY_PROFILES[mode]
            const active = intensityMode === mode
            const warn = profile.injuryWarning
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                data-testid={`plan-request-intensity-${mode}`}
                onClick={() => {
                  setIntensityMode(mode)
                  setFormError(null)
                }}
                className={
                  "rounded-xl border px-2 py-2 text-center text-[12.5px] font-extrabold transition " +
                  (active
                    ? warn
                      ? "border-orange-500 bg-orange-500 text-white shadow-[0_8px_18px_-12px_rgba(234,88,12,0.95)]"
                      : "border-sky-500 bg-sky-600 text-white shadow-[0_8px_18px_-12px_rgba(37,99,235,0.95)]"
                    : warn
                      ? "border-orange-300 bg-orange-50/70 text-orange-900 hover:bg-orange-50"
                      : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                }
              >
                {plannerIntensityLabel(mode, locale)}
              </button>
            );
          })}
        </div>
        <p className="text-[11px] leading-relaxed font-semibold text-slate-500" data-testid="plan-request-intensity-hint">
          {plannerIntensityHint(intensityMode, locale)}
        </p>
        {plannerIntensityWarning(intensityMode, locale) ? (
          <p
            role="alert"
            data-testid="plan-request-intensity-warning"
            className="rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-[11.5px] leading-relaxed font-bold break-keep text-orange-800"
          >
            ⚠️ {plannerIntensityWarning(intensityMode, locale)}
          </p>
        ) : (
          <p className="text-[11px] leading-relaxed font-semibold text-slate-400">{pm.intensityHint}</p>
        )}
      </div>

      {/* 5-3. 러닝 경력 · 최근 부상 상태 (선택) — 조합에 따른 실시간 안전 경고 */}
      <div className="space-y-2" data-testid="plan-request-safety-section">
        <span className={labelClass}>{ps.stepSafety}</span>
        <div className="space-y-1.5">
          <span className="text-[11px] font-bold text-slate-500">{ps.experienceLabel}</span>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={ps.experienceLabel}>
            {PLANNER_RUNNING_EXPERIENCES.map((key) => {
              const active = runningExperience === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  data-testid={`plan-request-experience-${key}`}
                  onClick={() => {
                    setRunningExperience((prev) => (prev === key ? null : key));
                    setFormError(null);
                  }}
                  className={
                    "min-h-10 rounded-xl border px-1.5 py-2 text-[11px] leading-tight font-extrabold break-keep transition " +
                    (active
                      ? "border-sky-500 bg-sky-600 text-white shadow-[0_8px_18px_-12px_rgba(37,99,235,0.95)]"
                      : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                  }
                >
                  {plannerRunningExperienceLabel(key, locale) ?? key}
                </button>
              );
            })}
          </div>
        </div>
        <div className="space-y-1.5">
          <span className="text-[11px] font-bold text-slate-500">{ps.injuryLabel}</span>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={ps.injuryLabel}>
            {PLANNER_INJURY_STATUSES.map((key) => {
              const active = injuryStatus === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  data-testid={`plan-request-injury-${key}`}
                  onClick={() => {
                    setInjuryStatus((prev) => (prev === key ? null : key));
                    setFormError(null);
                  }}
                  className={
                    "min-h-10 rounded-xl border px-1.5 py-2 text-[11px] leading-tight font-extrabold break-keep transition " +
                    (active
                      ? key === "recovering"
                        ? "border-rose-500 bg-rose-500 text-white"
                        : key === "minor"
                          ? "border-orange-500 bg-orange-500 text-white"
                          : "border-sky-500 bg-sky-600 text-white shadow-[0_8px_18px_-12px_rgba(37,99,235,0.95)]"
                      : key === "recovering"
                        ? "border-rose-200 bg-rose-50/60 text-rose-800 hover:bg-rose-50"
                        : key === "minor"
                          ? "border-orange-200 bg-orange-50/60 text-orange-800 hover:bg-orange-50"
                          : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                  }
                >
                  {key === "none" ? ps.injuryNone : key === "minor" ? ps.injuryMinor : ps.injuryRecovering}
                </button>
              );
            })}
          </div>
        </div>
        {safetyWarnings.length > 0 ? (
          <div className="space-y-1.5" data-testid="plan-request-safety-warnings">
            {safetyWarnings.map((w) => (
              <p key={w.code} role="alert" data-testid={`plan-request-safety-warning-${w.code}`} className={plannerSafetyWarningClass(w.level)}>
                ⚠️ {w.text}
              </p>
            ))}
          </div>
        ) : null}
      </div>

      {/* 6. 한 줄 메모 */}
      <div className="space-y-1.5">
        <label className={labelClass} htmlFor="plan-request-memo">
          {pm.memoLabel} <span className="font-semibold text-slate-400">{pm.optional}</span>
        </label>
        <input
          id="plan-request-memo"
          data-testid="plan-request-memo"
          type="text"
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          maxLength={200}
          placeholder={pm.memoPh}
          className={inputClass}
        />
      </div>

      {formError ? (
        <p
          role="alert"
          data-testid="plan-request-error"
          className="rounded-xl border border-rose-100 bg-rose-50 px-3 py-2.5 text-[12.5px] leading-relaxed font-semibold text-rose-700"
        >
          {formError}
        </p>
      ) : null}

      <button
        type="submit"
        data-testid="plan-request-submit"
        disabled={submitting}
        className="h-12 w-full rounded-xl bg-sky-600 text-[15px] font-extrabold text-white shadow-[0_12px_24px_-14px_rgba(37,99,235,0.95)] transition hover:bg-sky-700 disabled:opacity-60"
      >
        {submitting ? pm.submitting : pm.submit}
      </button>

      <p className="text-center text-[10.5px] leading-relaxed font-semibold text-slate-400">
        {pm.privacyNote}
      </p>
    </form>
  );
}
