"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { CrewModal } from "@/components/crew-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import { plannerIntensityHint, plannerIntensityLabel, plannerIntensityWarning } from "@/lib/planner-intensity-i18n";
import {
  plannerRunningExperienceLabel,
  plannerSafetyWarningClass,
  plannerShortPlanNotice,
} from "@/lib/planner-safety-i18n";
import { selfPlanWeeksForRaceDate } from "@/lib/self-training-plan";
import { splitHms } from "@/lib/vdot";
import {
  buildPlannerSafetyWarnings,
  normalizePlannerIntensityMode,
  PLANNER_INJURY_STATUSES,
  PLANNER_INTENSITY_MODES,
  PLANNER_INTENSITY_PROFILES,
  PLANNER_RUNNING_EXPERIENCES,
  type PlannerDurationKey,
  type PlannerIntensityMode,
  type PlannerInjuryStatus,
  type PlannerRunningExperience,
  type PlannerWeekday,
} from "@/lib/training-planner";
import {
  PLANNER_DURATIONS,
  PLANNER_GOAL_DISTANCES,
  PLANNER_WEEKDAYS,
  type PlannerGender,
  type PlannerGoalDistance,
} from "@/lib/training-planner-patterns";
import { Chip, FieldLabel, NumInput, TimeFields } from "@/components/training-planner/planner-ui";

const SELF_EVENTS = ["10k", "half", "full"] as const;
type SelfEvent = (typeof SELF_EVENTS)[number];
const DURATION_KEYS: PlannerDurationKey[] = ["6m", "5m", "4m", "3m", "2m", "1m"];
const CURRENT_OPTIONS: Array<"" | PlannerGoalDistance> = ["", "5k", "10k", "half", "full"];

const inputClass =
  "h-9 w-full min-w-0 rounded-lg border border-sky-200 bg-white px-2.5 text-sm font-semibold text-slate-800 outline-none placeholder:font-normal placeholder:text-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-100";

function eventLabelOf(distance: SelfEvent, locale: string): string {
  if (locale === "en") {
    return distance === "full" ? "Full marathon" : distance === "half" ? "Half marathon" : "10km";
  }
  return distance === "full" ? "풀 마라톤" : distance === "half" ? "하프 마라톤" : "10km";
}

function currentLabelOf(distance: PlannerGoalDistance, locale: string): string {
  if (locale === "en") {
    return distance === "full" ? "Full" : distance === "half" ? "Half" : distance === "5k" ? "5km" : "10km";
  }
  return PLANNER_GOAL_DISTANCES[distance].shortLabel;
}

function defaultGoalSeconds(distance: SelfEvent): number {
  const presets = PLANNER_GOAL_DISTANCES[distance].presets;
  return presets[Math.floor(presets.length / 2)]?.seconds ?? 50 * 60;
}

function defaultCurrentSeconds(distance: PlannerGoalDistance): number {
  const presets = PLANNER_GOAL_DISTANCES[distance].presets;
  return presets[Math.floor(presets.length / 2)]?.seconds ?? 50 * 60;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-sky-100 bg-sky-50/40 p-3">
      <h2 className="mb-2 text-[13px] font-extrabold text-slate-800">{title}</h2>
      {children}
    </section>
  );
}

/**
 * /my-plan/create — 일반 회원 러닝 전용 셀프 주간 프로그램 생성 폼 (390px 단일 카드)
 *  · 목표 거리(10km/하프/풀) · 목표 기록 · 현재 기록(선택) · 주당 일수(3~6) · 포인트 요일(2~3)
 *  · 기간(또는 대회 날짜) · 4단계 강도·양 · 신체 기본값(선택)
 *  · POST /api/training-plans/me/self — 서버가 includeStrength=false(러닝 전용) 를 강제한다.
 *  · 이미 active 플랜이 있으면 409(active_plan_exists) → 교체 확인 모달 → replace:true 로 다시 요청.
 */
export function SelfPlanForm({
  memberName,
  todayKst,
}: {
  memberName: string;
  todayKst: string;
}) {
  const router = useRouter();
  const { locale, m } = useI18n();
  const t = m.selfPlan;
  const pi = m.plannerIntensity;
  const ps = m.plannerSafety;

  const [goalDistance, setGoalDistance] = useState<SelfEvent>("10k");
  const [goalSeconds, setGoalSeconds] = useState<number>(() => defaultGoalSeconds("10k"));
  const [currentDistance, setCurrentDistance] = useState<"" | PlannerGoalDistance>("");
  const [currentSeconds, setCurrentSeconds] = useState<number>(0);
  const [daysPerWeek, setDaysPerWeek] = useState<number>(5);
  const [pointDays, setPointDays] = useState<PlannerWeekday[]>(["목", "일"]);
  const [duration, setDuration] = useState<PlannerDurationKey>("4m");
  const [raceDate, setRaceDate] = useState<string>("");
  const [intensityMode, setIntensityMode] = useState<PlannerIntensityMode>("balanced");
  const [runningExperience, setRunningExperience] = useState<PlannerRunningExperience | null>(null);
  const [injuryStatus, setInjuryStatus] = useState<PlannerInjuryStatus | null>(null);
  const [gender, setGender] = useState<PlannerGender>("male");
  const [heightCm, setHeightCm] = useState<string>("");
  const [weightKg, setWeightKg] = useState<string>("");

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [conflictTitle, setConflictTitle] = useState<string | null>(null);

  const goalHms = splitHms(goalSeconds);
  const currentHms = splitHms(currentSeconds);
  const goalPresets = PLANNER_GOAL_DISTANCES[goalDistance].presets;

  const raceWeeks = useMemo(() => {
    if (!raceDate) return null;
    if (raceDate < todayKst) return "past" as const;
    const weeks = selfPlanWeeksForRaceDate(raceDate, todayKst);
    return weeks ?? ("soon" as const);
  }, [raceDate, todayKst]);

  function changeGoalDistance(next: SelfEvent) {
    setGoalDistance(next);
    setGoalSeconds(defaultGoalSeconds(next));
    setError(null);
  }

  function changeCurrentDistance(value: string) {
    if (!value) {
      setCurrentDistance("");
      setCurrentSeconds(0);
      return;
    }
    const d = value as PlannerGoalDistance;
    setCurrentDistance(d);
    setCurrentSeconds(defaultCurrentSeconds(d));
    setError(null);
  }

  function togglePointDay(day: PlannerWeekday) {
    setPointDays((prev) => {
      if (prev.includes(day)) {
        if (prev.length <= 2) return prev;
        return prev.filter((d) => d !== day);
      }
      if (prev.length >= 3) return prev;
      return PLANNER_WEEKDAYS.filter((d) => prev.includes(d) || d === day);
    });
    setError(null);
  }

  function buildPayload(replace: boolean) {
    const height = heightCm.trim() === "" ? undefined : Number(heightCm);
    const weight = weightKg.trim() === "" ? undefined : Number(weightKg);
    return {
      goalDistance,
      goalSeconds,
      currentDistance: currentDistance || null,
      currentSeconds: currentDistance ? currentSeconds : null,
      daysPerWeek,
      pointDays,
      duration: raceDate ? undefined : duration,
      raceDate: raceDate || undefined,
      intensityMode,
      runningExperience,
      injuryStatus,
      gender,
      heightCm: Number.isFinite(height as number) ? height : undefined,
      weightKg: Number.isFinite(weight as number) ? weight : undefined,
      replace,
    };
  }

  async function submit(replace = false) {
    if (submitting) return;
    setError(null);
    if (raceWeeks === "soon") {
      setError(t.errorRaceTooSoon);
      return;
    }
    if (raceWeeks === "past") {
      setError(t.errorRacePast);
      return;
    }
    const payload = buildPayload(replace);
    setSubmitting(true);
    try {
      const res = await fetch("/api/training-plans/me/self", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        code?: string;
        activePlan?: { title?: string };
      };
      if (res.status === 409 && data.code === "active_plan_exists") {
        setConflictTitle(data.activePlan?.title ?? "");
        return;
      }
      if (!res.ok || data.ok !== true) {
        throw new Error(data.error || t.errorGeneric);
      }
      setConflictTitle(null);
      router.push("/my-plan");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errorGeneric);
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setGoalDistance("10k");
    setGoalSeconds(defaultGoalSeconds("10k"));
    setCurrentDistance("");
    setCurrentSeconds(0);
    setDaysPerWeek(5);
    setPointDays(["목", "일"]);
    setDuration("4m");
    setRaceDate("");
    setIntensityMode("balanced");
    setRunningExperience(null);
    setInjuryStatus(null);
    setGender("male");
    setHeightCm("");
    setWeightKg("");
    setError(null);
  }

  const activeIntensity = normalizePlannerIntensityMode(intensityMode);
  const intensityWarning = plannerIntensityWarning(activeIntensity, locale);
  // 4~9주 단기 플랜 안내 — 기간 버튼 · 대회 날짜 기준 주수에 따라 실시간 표시
  const totalWeeks = typeof raceWeeks === "number" ? raceWeeks : PLANNER_DURATIONS[duration].weeks;
  const shortPlanNotice = plannerShortPlanNotice(totalWeeks, runningExperience, locale);
  // 러닝 경력 · 부상 상태 · 강도 조합 실시간 안전 경고
  const safetyWarnings = buildPlannerSafetyWarnings({ intensityMode, runningExperience, injuryStatus }, locale);

  return (
    <>
      <form
        data-testid="self-plan-form"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
      >
        <div className="rounded-xl bg-sky-50 px-3 py-2.5 text-[11.5px] leading-relaxed font-semibold break-keep text-sky-800" data-testid="self-plan-running-only-note">
          <span className="font-extrabold">{formatMessage(t.memberName, { name: memberName })}</span> · 🏃 {t.runningOnlyNote} · {t.weeklyNote}
        </div>

        {/* 목표 거리 · 기록 */}
        <Section title={t.stepGoal}>
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={t.stepGoal}>
              {SELF_EVENTS.map((d) => {
                const active = goalDistance === d;
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={active}
                    data-testid={`self-goal-${d}`}
                    onClick={() => changeGoalDistance(d)}
                    className={
                      "h-10 rounded-xl border text-[13px] font-extrabold transition " +
                      (active
                        ? "border-sky-500 bg-sky-600 text-white shadow-sm"
                        : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                    }
                  >
                    {eventLabelOf(d, locale)}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <FieldLabel>{m.planRequest.goalTimeLabel}</FieldLabel>
              <TimeFields
                h={goalHms.hours}
                m={goalHms.minutes}
                s={goalHms.seconds}
                labelPrefix="self-goal"
                onChange={(v) => {
                  setGoalSeconds(v.h * 3600 + v.m * 60 + v.s);
                  setError(null);
                }}
              />
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.goalPresetsAria}>
              {goalPresets.map((p) => (
                <Chip
                  key={p.label}
                  size="sm"
                  active={goalSeconds === p.seconds}
                  onClick={() => {
                    setGoalSeconds(p.seconds);
                    setError(null);
                  }}
                  dataTestId={`self-goal-preset-${p.label}`}
                >
                  {p.label}
                </Chip>
              ))}
            </div>
          </div>
        </Section>

        {/* 현재 기록 (선택) */}
        <Section title={t.stepCurrent}>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <FieldLabel>{t.stepCurrent}</FieldLabel>
              <select
                aria-label={t.stepCurrent}
                data-testid="self-current-distance"
                value={currentDistance}
                onChange={(e) => changeCurrentDistance(e.target.value)}
                className={inputClass}
              >
                {CURRENT_OPTIONS.map((d) => (
                  <option key={d || "none"} value={d}>
                    {d === "" ? t.currentNone : currentLabelOf(d, locale)}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-col gap-1">
              <FieldLabel>{m.planRequest.goalTimeLabel}</FieldLabel>
              <div className={currentDistance ? "" : "pointer-events-none opacity-40"}>
                <TimeFields
                  h={currentHms.hours}
                  m={currentHms.minutes}
                  s={currentHms.seconds}
                  labelPrefix="self-current"
                  onChange={(v) => setCurrentSeconds(v.h * 3600 + v.m * 60 + v.s)}
                />
              </div>
            </div>
          </div>
          <p className="mt-1.5 text-[10.5px] leading-relaxed font-semibold text-slate-500">{t.currentHint}</p>
        </Section>

        {/* 훈련 일정 */}
        <Section title={t.stepSchedule}>
          <div className="space-y-2.5">
            <div className="flex flex-col gap-1.5">
              <FieldLabel>{t.daysLabel}</FieldLabel>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.daysLabel}>
                {[3, 4, 5, 6].map((n) => (
                  <Chip
                    key={n}
                    active={daysPerWeek === n}
                    onClick={() => {
                      setDaysPerWeek(n);
                      setError(null);
                    }}
                    dataTestId={`self-days-${n}`}
                  >
                    {n}
                  </Chip>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <FieldLabel>{t.pointDaysLabel}</FieldLabel>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.pointDaysLabel}>
                {PLANNER_WEEKDAYS.map((d) => {
                  const active = pointDays.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={active}
                      aria-label={`${t.pointDaysLabel} ${d}`}
                      data-testid={`self-point-day-${d}`}
                      disabled={active ? pointDays.length <= 2 : pointDays.length >= 3}
                      onClick={() => togglePointDay(d)}
                      className={
                        "h-9 w-9 rounded-full border text-sm font-bold transition-colors disabled:cursor-not-allowed " +
                        (active
                          ? "border-sky-500 bg-sky-500 text-white shadow-sm"
                          : "border-sky-200 bg-white text-slate-500 hover:border-sky-300 hover:bg-sky-50 disabled:opacity-40")
                      }
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <FieldLabel>{t.periodLabel}</FieldLabel>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6" role="group" aria-label={t.periodLabel}>
                {DURATION_KEYS.map((key) => {
                  const def = PLANNER_DURATIONS[key];
                  const active = !raceDate && duration === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={active}
                      data-testid={`self-duration-${key}`}
                      onClick={() => {
                        setDuration(key);
                        setRaceDate("");
                        setError(null);
                      }}
                      className={
                        active
                          ? "rounded-xl border border-sky-500 bg-sky-500 px-1.5 py-2 text-center text-white shadow-sm"
                          : "rounded-xl border border-sky-200 bg-white px-1.5 py-2 text-center text-slate-600 hover:border-sky-300 hover:bg-sky-50"
                      }
                    >
                      <span className="block text-[12.5px] leading-none font-bold">
                        {locale === "en" ? `${def.weeks} wks` : def.label}
                      </span>
                      <span className={"mt-1 block text-[10.5px] leading-none " + (active ? "text-sky-100" : "text-slate-400")}>
                        {locale === "en" ? `${def.weeks}w` : `${def.weeks}주`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="flex flex-col gap-1">
              <FieldLabel>{t.raceDateLabel}</FieldLabel>
              <input
                type="date"
                aria-label={t.raceDateLabel}
                data-testid="self-race-date"
                value={raceDate}
                min={todayKst}
                onChange={(e) => {
                  setRaceDate(e.target.value);
                  setError(null);
                }}
                className={inputClass}
              />
              {raceDate ? (
                raceWeeks === "soon" ? (
                  <span data-testid="self-race-weeks" className="text-[11px] leading-snug font-bold text-rose-600">
                    {t.errorRaceTooSoon}
                  </span>
                ) : raceWeeks === "past" ? (
                  <span data-testid="self-race-weeks" className="text-[11px] leading-snug font-bold text-rose-600">
                    {t.errorRacePast}
                  </span>
                ) : (
                  <span data-testid="self-race-weeks" className="text-[11px] leading-snug font-bold text-sky-700">
                    {formatMessage(t.raceDateWeeks, { weeks: raceWeeks ?? 4 })}
                  </span>
                )
              ) : (
                <span className="text-[10.5px] leading-snug font-semibold text-slate-400">{t.raceDateHint}</span>
              )}
            </label>
            {shortPlanNotice ? (
              <p
                data-testid="self-short-plan-notice"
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
        </Section>

        {/* 4단계 훈련 강도 · 양 */}
        <Section title={t.stepIntensity}>
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={t.stepIntensity} data-testid="self-intensity-group">
            {PLANNER_INTENSITY_MODES.map((mode) => {
              const profile = PLANNER_INTENSITY_PROFILES[mode];
              const active = intensityMode === mode;
              const warn = profile.injuryWarning;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  data-testid={`self-intensity-${mode}`}
                  onClick={() => {
                    setIntensityMode(mode);
                    setError(null);
                  }}
                  className={
                    "rounded-xl border px-2 py-2 text-left transition " +
                    (active
                      ? warn
                        ? "border-orange-500 bg-orange-500 text-white shadow-sm"
                        : "border-sky-500 bg-sky-500 text-white shadow-sm"
                      : warn
                        ? "border-orange-300 bg-orange-50/70 text-orange-900 hover:bg-orange-50"
                        : "border-sky-200 bg-white text-slate-700 hover:bg-sky-50")
                  }
                >
                  <span className="block text-[13px] leading-none font-extrabold">{plannerIntensityLabel(mode, locale)}</span>
                  <span
                    className={
                      "mt-1 block text-[10.5px] leading-tight font-semibold tabular-nums " +
                      (active ? "text-white/85" : "text-slate-500")
                    }
                  >
                    {formatMessage(pi.volumeLine, {
                      weekly: profile.weeklyVolumeFactor.toFixed(2),
                      point: profile.pointSessionFactor.toFixed(2),
                    })}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed font-semibold text-slate-600" data-testid="self-intensity-hint">
            {plannerIntensityHint(activeIntensity, locale)}
          </p>
          {intensityWarning ? (
            <p
              data-testid="self-intensity-warning"
              className="mt-2 rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-[11.5px] leading-relaxed font-bold break-keep text-orange-800"
            >
              ⚠️ {intensityWarning}
            </p>
          ) : null}
        </Section>

        {/* 러닝 경력 · 최근 부상 상태 (선택) — 조합에 따른 실시간 안전 경고 */}
        <Section title={ps.stepSafety}>
          <div className="space-y-2.5" data-testid="self-safety-section">
            <div className="flex flex-col gap-1.5">
              <FieldLabel>{ps.experienceLabel}</FieldLabel>
              <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={ps.experienceLabel}>
                {PLANNER_RUNNING_EXPERIENCES.map((key) => {
                  const active = runningExperience === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={active}
                      data-testid={`self-experience-${key}`}
                      onClick={() => {
                        setRunningExperience((prev) => (prev === key ? null : key));
                        setError(null);
                      }}
                      className={
                        "min-h-10 rounded-xl border px-1.5 py-2 text-[11px] leading-tight font-extrabold break-keep transition " +
                        (active
                          ? "border-sky-500 bg-sky-500 text-white shadow-sm"
                          : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                      }
                    >
                      {plannerRunningExperienceLabel(key, locale) ?? key}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <FieldLabel>{ps.injuryLabel}</FieldLabel>
              <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={ps.injuryLabel}>
                {PLANNER_INJURY_STATUSES.map((key) => {
                  const active = injuryStatus === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={active}
                      data-testid={`self-injury-${key}`}
                      onClick={() => {
                        setInjuryStatus((prev) => (prev === key ? null : key));
                        setError(null);
                      }}
                      className={
                        "min-h-10 rounded-xl border px-1.5 py-2 text-[11px] leading-tight font-extrabold break-keep transition " +
                        (active
                          ? key === "recovering"
                            ? "border-rose-500 bg-rose-500 text-white shadow-sm"
                            : key === "minor"
                              ? "border-orange-500 bg-orange-500 text-white shadow-sm"
                              : "border-sky-500 bg-sky-500 text-white shadow-sm"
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
            <div className="space-y-1.5" data-testid="self-safety-warnings">
              {safetyWarnings.map((w) => (
                <p key={w.code} data-testid={`self-safety-warning-${w.code}`} className={plannerSafetyWarningClass(w.level)}>
                  ⚠️ {w.text}
                </p>
              ))}
            </div>
          </div>
        </Section>

        {/* 신체 정보 (선택) */}
        <Section title={t.stepBody}>
          <div className="grid grid-cols-3 gap-2">
            <div className="flex flex-col gap-1">
              <FieldLabel>{t.genderMale} / {t.genderFemale}</FieldLabel>
              <div className="flex gap-1.5">
                <Chip
                  active={gender === "male"}
                  onClick={() => setGender("male")}
                  dataTestId="self-gender-male"
                >
                  {t.genderMale}
                </Chip>
                <Chip
                  active={gender === "female"}
                  onClick={() => setGender("female")}
                  dataTestId="self-gender-female"
                >
                  {t.genderFemale}
                </Chip>
              </div>
            </div>
            <label className="flex flex-col gap-1">
              <FieldLabel>{t.heightLabel}</FieldLabel>
              <NumInput
                value={heightCm === "" ? null : Number(heightCm)}
                onChange={(v) => setHeightCm(v == null ? "" : String(v))}
                ariaLabel={t.heightLabel}
                testId="self-height-cm"
                placeholder="175"
                unit="cm"
                min={120}
                max={220}
              />
            </label>
            <label className="flex flex-col gap-1">
              <FieldLabel>{t.weightLabel}</FieldLabel>
              <NumInput
                value={weightKg === "" ? null : Number(weightKg)}
                onChange={(v) => setWeightKg(v == null ? "" : String(v))}
                ariaLabel={t.weightLabel}
                testId="self-weight-kg"
                placeholder="70"
                unit="kg"
                step={0.1}
                min={30}
                max={200}
              />
            </label>
          </div>
          <p className="mt-1.5 text-[10.5px] leading-relaxed font-semibold text-slate-500">{t.bodyHint}</p>
        </Section>

        {error ? (
          <p
            role="alert"
            data-testid="self-plan-error"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] leading-relaxed font-semibold text-rose-700"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            data-testid="self-plan-submit"
            disabled={submitting}
            className="h-11 flex-1 rounded-xl bg-sky-600 px-5 text-sm font-extrabold text-white shadow-sm transition-colors hover:bg-sky-700 active:bg-sky-800 disabled:opacity-60"
          >
            {submitting ? t.submitting : t.submit}
          </button>
          <button
            type="button"
            data-testid="self-plan-reset"
            onClick={reset}
            disabled={submitting}
            className="h-11 rounded-xl border border-sky-200 bg-white px-4 text-sm font-semibold text-slate-600 hover:bg-sky-50 disabled:opacity-60"
          >
            {t.reset}
          </button>
        </div>
      </form>

      <CrewModal
        open={conflictTitle !== null}
        onOpenChange={(open) => {
          if (!open && !submitting) setConflictTitle(null);
        }}
        title={t.conflictTitle}
        description={formatMessage(t.conflictBody, { title: conflictTitle ?? "" })}
        closeLabel={t.closeLabel}
        footer={
          <>
            <button
              type="button"
              data-testid="self-plan-conflict-cancel"
              disabled={submitting}
              onClick={() => setConflictTitle(null)}
              className="btn-ghost !px-3.5 !py-2 !text-[12px]"
            >
              {t.conflictCancel}
            </button>
            <button
              type="button"
              data-testid="self-plan-conflict-replace"
              disabled={submitting}
              onClick={() => void submit(true)}
              className="inline-flex h-9 items-center justify-center rounded-xl bg-sky-600 px-4 text-[12px] font-extrabold text-white transition-colors hover:bg-sky-700 disabled:opacity-60"
            >
              {submitting ? t.submitting : t.conflictReplace}
            </button>
          </>
        }
      >
        <div
          data-testid="self-plan-conflict-body"
          className="rounded-xl border border-sky-200 bg-sky-50/60 px-3.5 py-3 text-[12px] leading-relaxed font-semibold text-slate-700"
        >
          {formatMessage(t.conflictBody, { title: conflictTitle ?? "" })}
        </div>
      </CrewModal>
    </>
  );
}
