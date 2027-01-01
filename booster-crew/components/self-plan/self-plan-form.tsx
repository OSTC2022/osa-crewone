"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { CrewModal } from "@/components/crew-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import type { RaceOptionLite } from "@/components/my-plan-race-setup";
import { Chip, FieldLabel, NumInput, TimeFields } from "@/components/training-planner/planner-ui";
import { formatMessage } from "@/lib/i18n/messages";
import { plannerIntensityHint, plannerIntensityLabel, plannerIntensityWarning } from "@/lib/planner-intensity-i18n";
import {
  plannerRunningExperienceLabel,
  plannerSafetyWarningClass,
  plannerShortPlanNotice,
} from "@/lib/planner-safety-i18n";
import {
  formatRaceDistanceLabels,
  mainEventForDistances,
  searchRaceOptions,
  subDistanceForDistances,
} from "@/lib/race-autocomplete";
import {
  SELF_PLAN_CONDITIONS,
  adjustIntensityForCondition,
  selfPlanConditionLabel,
  selfPlanConditionNote,
  type SelfPlanCondition,
  type SelfPlanFormValues,
} from "@/lib/self-plan-v2";
import { selfPlanWeeksForRaceDate } from "@/lib/self-training-plan";
import {
  SUB_RACE_DISTANCES,
  SUB_RACE_INTENSITIES,
  subRaceDistanceLabels,
  subRaceIntensityLabels,
} from "@/lib/training-plan-race-setup";
import {
  buildPlannerSafetyWarnings,
  PLANNER_INJURY_STATUSES,
  PLANNER_INTENSITY_MODES,
  PLANNER_INTENSITY_PROFILES,
  PLANNER_RUNNING_EXPERIENCES,
  type PlannerDurationKey,
  type PlannerGoalDistance,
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
} from "@/lib/training-planner-patterns";
import { splitHms } from "@/lib/vdot";

const SELF_EVENTS = ["10k", "half", "full"] as const;
type SelfEvent = (typeof SELF_EVENTS)[number];
const DURATION_KEYS: PlannerDurationKey[] = ["6m", "5m", "4m", "3m", "2m", "1m"];
const CURRENT_OPTIONS: Array<"" | PlannerGoalDistance> = ["", "5k", "10k", "half", "full"];
const STEP_COUNT = 4;

const inputClass =
  "h-9 w-full min-w-0 rounded-lg border border-sky-200 bg-white px-2.5 text-[13px] font-semibold text-slate-800 outline-none placeholder:text-[11.5px] placeholder:font-normal placeholder:text-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-100";

function eventLabelOf(distance: SelfEvent, locale: string): string {
  if (locale === "en") {
    return distance === "full" ? "Full" : distance === "half" ? "Half" : "10K";
  }
  return distance === "full" ? "풀" : distance === "half" ? "하프" : "10K";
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

type SubDraft = SelfPlanFormValues["subs"][number];

function defaultValues(): SelfPlanFormValues {
  return {
    goalDistance: "10k",
    goalSeconds: defaultGoalSeconds("10k"),
    currentDistance: null,
    currentSeconds: null,
    daysPerWeek: 5,
    pointDays: ["목", "일"],
    duration: "4m",
    raceDate: "",
    mainName: "",
    mainRaceId: null,
    subs: [],
    intensityChoice: "balanced",
    condition: "good",
    runningExperience: null,
    injuryStatus: null,
    gender: "male",
    heightCm: null,
    weightKg: null,
  };
}

/**
 * /my-plan/create — 심플 「내 훈련 플랜」 슬라이드형 입력 (390px 단일 카드)
 *  · 4스텝: ① 목표(대회 검색·날짜 → 기간 자동, 달성 기록, 서브 대회) → ② 훈련 요일 → ③ 몸·경력 → ④ 강도·컨디션
 *  · 컨디션 피드백(객관식 4개)에 따라 강도가 자동 조절된다(서버도 같은 함수로 다시 계산).
 *  · 저장된 입력(키·체중·요일·강도 등)은 initial 로 미리 채워져 그대로 기억·수정할 수 있다.
 *  · POST /api/training-plans/me/self — 서버가 includeStrength=false(러닝 전용) 를 강제한다.
 *  · 이미 active 셀프 플랜이 있으면 409(active_plan_exists) → 교체 확인 모달 → replace:true 로 다시 요청.
 */
export function SelfPlanForm({
  memberName,
  todayKst,
  raceOptions = [],
  initial = null,
  editing = false,
}: {
  memberName: string;
  todayKst: string;
  raceOptions?: RaceOptionLite[];
  initial?: SelfPlanFormValues | null;
  editing?: boolean;
}) {
  const router = useRouter();
  const { locale, m } = useI18n();
  const t = m.selfPlan;
  const pi = m.plannerIntensity;
  const ps = m.plannerSafety;
  const rs = m.raceSetup;
  const base = useMemo(() => ({ ...defaultValues(), ...(initial ?? {}) }), [initial]);

  const [step, setStep] = useState(0);
  const [goalDistance, setGoalDistance] = useState<SelfEvent>(base.goalDistance);
  const [goalSeconds, setGoalSeconds] = useState<number>(base.goalSeconds);
  const [currentDistance, setCurrentDistance] = useState<"" | PlannerGoalDistance>(base.currentDistance ?? "");
  const [currentSeconds, setCurrentSeconds] = useState<number>(base.currentSeconds ?? 0);
  const [daysPerWeek, setDaysPerWeek] = useState<number>(base.daysPerWeek);
  const [pointDays, setPointDays] = useState<PlannerWeekday[]>(base.pointDays);
  const [duration, setDuration] = useState<PlannerDurationKey>(base.duration);
  const [raceDate, setRaceDate] = useState<string>(base.raceDate);
  const [mainName, setMainName] = useState<string>(base.mainName);
  const [mainRaceId, setMainRaceId] = useState<string | null>(base.mainRaceId);
  const [raceQuery, setRaceQuery] = useState<string>("");
  const [raceOpen, setRaceOpen] = useState(false);
  const [subs, setSubs] = useState<SubDraft[]>(base.subs);
  const [intensityMode, setIntensityMode] = useState<PlannerIntensityMode>(base.intensityChoice);
  const [condition, setCondition] = useState<SelfPlanCondition>(base.condition);
  const [runningExperience, setRunningExperience] = useState<PlannerRunningExperience | null>(base.runningExperience);
  const [injuryStatus, setInjuryStatus] = useState<PlannerInjuryStatus | null>(base.injuryStatus);
  const [gender, setGender] = useState<PlannerGender>(base.gender);
  const [heightCm, setHeightCm] = useState<number | null>(base.heightCm);
  const [weightKg, setWeightKg] = useState<number | null>(base.weightKg);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [conflictTitle, setConflictTitle] = useState<string | null>(null);

  const rememberedBody = Boolean(initial && (initial.heightCm != null || initial.weightKg != null));

  const goalHms = splitHms(goalSeconds);
  const currentHms = splitHms(currentSeconds);
  const goalPresets = PLANNER_GOAL_DISTANCES[goalDistance].presets;

  const raceWeeks = useMemo(() => {
    if (!raceDate) return null;
    if (raceDate < todayKst) return "past" as const;
    const weeks = selfPlanWeeksForRaceDate(raceDate, todayKst);
    return weeks ?? ("soon" as const);
  }, [raceDate, todayKst]);

  const raceResults = raceOpen && raceOptions.length > 0 ? searchRaceOptions(raceOptions, raceQuery, { mode: "main", limit: 8 }) : [];

  const effectiveIntensity = adjustIntensityForCondition(intensityMode, condition);
  const intensityWarning = plannerIntensityWarning(effectiveIntensity, locale);
  const conditionNote = selfPlanConditionNote(intensityMode, condition, locale);
  const totalWeeks = typeof raceWeeks === "number" ? raceWeeks : PLANNER_DURATIONS[duration].weeks;
  const shortPlanNotice = plannerShortPlanNotice(totalWeeks, runningExperience, locale);
  const safetyWarnings = buildPlannerSafetyWarnings(
    { intensityMode: effectiveIntensity, runningExperience, injuryStatus },
    locale,
  );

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

  function pickRace(race: RaceOptionLite) {
    setRaceDate(race.date);
    setMainName(race.title);
    setMainRaceId(race.id);
    const nextEvent = mainEventForDistances(race.distances, goalDistance);
    if (nextEvent && nextEvent !== goalDistance) {
      setGoalDistance(nextEvent);
      setGoalSeconds(defaultGoalSeconds(nextEvent));
    }
    setRaceQuery("");
    setRaceOpen(false);
    setError(null);
  }

  function clearRace() {
    setRaceDate("");
    setMainName("");
    setMainRaceId(null);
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

  function addSub() {
    setSubs((prev) => {
      if (prev.length >= 3) return prev;
      const subEvent = subDistanceForDistances(goalDistance === "half" ? ["half"] : goalDistance === "full" ? ["full"] : ["10km"]);
      return [...prev, { name: "", date: "", distance: subEvent, intensity: "training" }];
    });
    setError(null);
  }

  function updateSub(index: number, patch: Partial<SubDraft>) {
    setSubs((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
    setError(null);
  }

  function removeSub(index: number) {
    setSubs((prev) => prev.filter((_, i) => i !== index));
    setError(null);
  }

  function validateSubs(): string | null {
    const filled = subs.filter((s) => s.name.trim() !== "" || s.date.trim() !== "");
    if (filled.length === 0) return null;
    if (!raceDate) return t.goalRaceHint;
    for (let i = 0; i < subs.length; i += 1) {
      const s = subs[i];
      if (s.name.trim() === "" && s.date.trim() === "") continue;
      if (!s.name.trim()) return formatMessage(rs.errSubNameRequired, { i: i + 1 });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date)) return formatMessage(rs.errSubDateInvalid, { i: i + 1 });
      if (s.date >= raceDate) return formatMessage(rs.errSubBeforeMain, { i: i + 1, main: raceDate });
      if (s.date < todayKst) return formatMessage(rs.errSubDateFuture, { i: i + 1 });
    }
    return null;
  }

  function buildPayload(replace: boolean) {
    const subsPayload = subs
      .filter((s) => s.name.trim() !== "" && /^\d{4}-\d{2}-\d{2}$/.test(s.date))
      .map((s) => ({
        name: s.name.trim().slice(0, 60),
        date: s.date,
        distance: s.distance,
        intensity: s.intensity,
      }));
    return {
      goalDistance,
      goalSeconds,
      currentDistance: currentDistance || null,
      currentSeconds: currentDistance ? currentSeconds : null,
      daysPerWeek,
      pointDays,
      duration: raceDate ? undefined : duration,
      raceDate: raceDate || undefined,
      mainName: raceDate ? mainName.trim() || undefined : undefined,
      mainRaceId: raceDate ? mainRaceId || undefined : undefined,
      subs: raceDate && subsPayload.length > 0 ? subsPayload : undefined,
      // 컨디션 자동 조절 전 회원이 고른 강도 — 서버가 condition 으로 다시 조절한다
      intensityMode,
      condition,
      runningExperience,
      injuryStatus,
      gender,
      heightCm: heightCm != null && Number.isFinite(heightCm) ? heightCm : undefined,
      weightKg: weightKg != null && Number.isFinite(weightKg) ? weightKg : undefined,
      replace: replace || editing,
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
    const subError = validateSubs();
    if (subError) {
      setError(subError);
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
    const d = defaultValues();
    setGoalDistance(d.goalDistance);
    setGoalSeconds(d.goalSeconds);
    setCurrentDistance("");
    setCurrentSeconds(0);
    setDaysPerWeek(d.daysPerWeek);
    setPointDays(d.pointDays);
    setDuration(d.duration);
    setRaceDate("");
    setMainName("");
    setMainRaceId(null);
    setRaceQuery("");
    setSubs([]);
    setIntensityMode(d.intensityChoice);
    setCondition(d.condition);
    setRunningExperience(null);
    setInjuryStatus(null);
    setGender(d.gender);
    setHeightCm(null);
    setWeightKg(null);
    setError(null);
    setStep(0);
  }

  const stepTitles = [t.step1, t.step2, t.step3, t.step4];
  const subDistLabels = subRaceDistanceLabels(locale);
  const subIntLabels = subRaceIntensityLabels(locale);

  return (
    <>
      <form
        data-testid="self-plan-form"
        data-step={step + 1}
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (step < STEP_COUNT - 1) {
            setStep(step + 1);
            return;
          }
          void submit(false);
        }}
      >
        <div
          className="rounded-xl bg-sky-50 px-3 py-2 text-[11.5px] leading-relaxed font-semibold break-keep text-sky-800"
          data-testid="self-plan-running-only-note"
        >
          <span className="font-extrabold">{formatMessage(t.memberName, { name: memberName })}</span> · 🏃 {t.runningOnlyNote}
        </div>

        {/* 스텝 표시 */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5" data-testid="self-plan-step">
            <span className="whitespace-nowrap rounded-full bg-blue-600 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-white tabular-nums">
              {formatMessage(t.stepCounter, { current: step + 1, total: STEP_COUNT })}
            </span>
            <span className="truncate text-[13px] font-extrabold text-slate-900">{stepTitles[step]}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1" aria-hidden="true">
            {Array.from({ length: STEP_COUNT }).map((_, i) => (
              <button
                key={i}
                type="button"
                tabIndex={-1}
                onClick={() => setStep(i)}
                data-testid={`self-plan-dot-${i + 1}`}
                aria-label={`${i + 1}. ${stepTitles[i]}`}
                className={
                  "h-1.5 rounded-full transition-all " +
                  (i === step ? "w-4 bg-blue-600" : i < step ? "w-1.5 bg-sky-400" : "w-1.5 bg-sky-200")
                }
              />
            ))}
          </div>
        </div>

        {/* ① 목표 */}
        {step === 0 ? (
          <section className="space-y-3 rounded-xl border border-sky-100 bg-sky-50/40 p-3" data-testid="self-plan-step-goal">
            <div>
              <FieldLabel>{t.goalRaceLabel}</FieldLabel>
              <div className="relative mt-1">
                <input
                  type="text"
                  data-testid="self-race-search"
                  aria-label={t.goalRaceLabel}
                  role="combobox"
                  aria-expanded={raceOpen}
                  aria-controls="self-race-search-results"
                  autoComplete="off"
                  value={raceQuery}
                  placeholder={t.goalRacePlaceholder}
                  onChange={(e) => {
                    setRaceQuery(e.target.value);
                    setRaceOpen(true);
                  }}
                  onFocus={() => setRaceOpen(true)}
                  onBlur={() => setTimeout(() => setRaceOpen(false), 120)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && raceOpen) {
                      e.preventDefault();
                      setRaceOpen(false);
                    }
                  }}
                  className={inputClass}
                />
                {raceOpen ? (
                  <div
                    id="self-race-search-results"
                    data-testid="self-race-search-results"
                    className="absolute inset-x-0 top-full z-40 mt-1 max-h-[220px] overflow-y-auto rounded-xl border border-sky-200 bg-white shadow-[0_14px_30px_-14px_rgba(15,23,42,0.35)]"
                  >
                    {raceResults.length > 0 ? (
                      <ul className="divide-y divide-sky-50">
                        {raceResults.map((r) => (
                          <li key={r.id}>
                            <button
                              type="button"
                              data-testid={`self-race-search-item-${r.id}`}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => pickRace(r)}
                              className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left hover:bg-sky-50"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[12px] leading-snug font-extrabold text-slate-800">
                                  {r.title}
                                </span>
                                <span className="mt-0.5 block truncate text-[10px] leading-none font-bold text-slate-400">
                                  {[r.region, formatRaceDistanceLabels(r.distances)].filter(Boolean).join(" · ")}
                                </span>
                              </span>
                              <span className="shrink-0 text-[10.5px] leading-none font-extrabold tabular-nums text-blue-600">
                                {r.date.replace(/-/g, ".")}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p data-testid="self-race-search-empty" className="px-3 py-2 text-[11px] leading-snug font-semibold text-slate-400">
                        {t.goalRaceEmpty}
                      </p>
                    )}
                  </div>
                ) : null}
              </div>
              {raceDate ? (
                <div className="mt-1.5 flex items-center gap-1.5">
                  <span
                    data-testid="self-race-selected"
                    className="min-w-0 flex-1 truncate rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-[11.5px] font-extrabold text-sky-800"
                  >
                    {formatMessage(t.goalRaceSelected, {
                      name: mainName.trim() || eventLabelOf(goalDistance, locale),
                      date: raceDate.replace(/-/g, "."),
                    })}
                  </span>
                  <button
                    type="button"
                    data-testid="self-race-clear"
                    onClick={clearRace}
                    className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11px] font-bold text-slate-500 hover:bg-sky-50"
                  >
                    {t.subRemove}
                  </button>
                </div>
              ) : (
                <p className="mt-1 text-[10.5px] leading-snug font-semibold text-slate-400">{t.goalRaceHint}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <FieldLabel>{m.planRequest.eventLabel}</FieldLabel>
                <div className="mt-1 grid grid-cols-3 gap-1" role="group" aria-label={t.stepGoal}>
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
                          "h-9 rounded-lg border text-[12.5px] font-extrabold transition " +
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
                    if (mainName && e.target.value === "") setMainName("");
                    setError(null);
                  }}
                  className={inputClass}
                />
              </label>
            </div>
            {raceDate ? (
              raceWeeks === "soon" ? (
                <span data-testid="self-race-weeks" className="block text-[11px] leading-snug font-bold text-rose-600">
                  {t.errorRaceTooSoon}
                </span>
              ) : raceWeeks === "past" ? (
                <span data-testid="self-race-weeks" className="block text-[11px] leading-snug font-bold text-rose-600">
                  {t.errorRacePast}
                </span>
              ) : (
                <span data-testid="self-race-weeks" className="block text-[11px] leading-snug font-bold text-sky-700">
                  {formatMessage(t.raceDateWeeks, { weeks: raceWeeks ?? 4 })}
                </span>
              )
            ) : (
              <div>
                <FieldLabel>{t.periodLabel}</FieldLabel>
                <div className="mt-1 grid grid-cols-3 gap-1.5 sm:grid-cols-6" role="group" aria-label={t.periodLabel}>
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
                            ? "rounded-lg border border-sky-500 bg-sky-500 px-1.5 py-2 text-center text-white shadow-sm"
                            : "rounded-lg border border-sky-200 bg-white px-1.5 py-2 text-center text-slate-600 hover:border-sky-300 hover:bg-sky-50"
                        }
                      >
                        <span className="block text-[12px] leading-none font-bold">
                          {locale === "en" ? `${def.weeks} wks` : def.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <FieldLabel>{t.goalTimeLabel}</FieldLabel>
              <div className="mt-1 flex flex-wrap items-center gap-2">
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
              <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label={t.goalPresetsAria}>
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

            {/* 현재 기록 (선택) */}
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
                <FieldLabel>{locale === "en" ? "Time" : "기록"}</FieldLabel>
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

            {/* 서브 대회 (선택 · 최대 3개) */}
            <div data-testid="self-subs-section">
              <div className="flex items-center justify-between gap-2">
                <FieldLabel>{t.subRacesTitle}</FieldLabel>
                <button
                  type="button"
                  data-testid="self-sub-add"
                  disabled={subs.length >= 3}
                  onClick={addSub}
                  className="h-7 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11px] font-extrabold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
                >
                  {t.subAddButton}
                </button>
              </div>
              {subs.length === 0 ? (
                <p className="mt-1 text-[10.5px] leading-snug font-semibold text-slate-400">{t.subHint}</p>
              ) : (
                <div className="mt-1.5 space-y-1.5">
                  {subs.map((s, i) => (
                    <div key={i} className="rounded-xl border border-sky-200 bg-white p-2" data-testid={`self-sub-row-${i}`}>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          data-testid={`self-sub-name-${i}`}
                          aria-label={t.subNamePlaceholder}
                          placeholder={t.subNamePlaceholder}
                          value={s.name}
                          maxLength={60}
                          onChange={(e) => updateSub(i, { name: e.target.value })}
                          className={inputClass}
                        />
                        <button
                          type="button"
                          data-testid={`self-sub-remove-${i}`}
                          aria-label={`${t.subRemove} ${i + 1}`}
                          onClick={() => removeSub(i)}
                          className="h-9 shrink-0 rounded-lg border border-rose-200 bg-white px-2 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                        >
                          ✕
                        </button>
                      </div>
                      <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                        <input
                          type="date"
                          data-testid={`self-sub-date-${i}`}
                          aria-label={`${t.subRacesTitle} ${i + 1}`}
                          value={s.date}
                          min={todayKst}
                          max={raceDate || undefined}
                          onChange={(e) => updateSub(i, { date: e.target.value })}
                          className="h-9 w-full min-w-0 rounded-lg border border-sky-200 bg-white px-1.5 text-[11.5px] font-semibold text-slate-800 outline-none focus:border-sky-400"
                        />
                        <select
                          data-testid={`self-sub-distance-${i}`}
                          aria-label={`${t.subRacesTitle} ${i + 1} ${m.planRequest.eventLabel}`}
                          value={s.distance}
                          onChange={(e) => updateSub(i, { distance: e.target.value as SubDraft["distance"] })}
                          className={inputClass}
                        >
                          {SUB_RACE_DISTANCES.map((d) => (
                            <option key={d} value={d}>
                              {subDistLabels[d]}
                            </option>
                          ))}
                        </select>
                        <select
                          data-testid={`self-sub-intensity-${i}`}
                          aria-label={`${t.subRacesTitle} ${i + 1} ${t.stepIntensity}`}
                          value={s.intensity}
                          onChange={(e) => updateSub(i, { intensity: e.target.value as SubDraft["intensity"] })}
                          className={inputClass}
                        >
                          {SUB_RACE_INTENSITIES.map((it) => (
                            <option key={it} value={it}>
                              {subIntLabels[it]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        ) : null}

        {/* ② 훈련 요일 */}
        {step === 1 ? (
          <section className="space-y-3 rounded-xl border border-sky-100 bg-sky-50/40 p-3" data-testid="self-plan-step-schedule">
            <div>
              <FieldLabel>{t.daysLabel}</FieldLabel>
              <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label={t.daysLabel}>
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
                    {locale === "en" ? `${n} days` : `주 ${n}일`}
                  </Chip>
                ))}
              </div>
            </div>
            <div>
              <FieldLabel>{t.pointDaysLabel}</FieldLabel>
              <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label={t.pointDaysLabel}>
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
              <p className="mt-1.5 text-[10.5px] leading-snug font-semibold text-slate-400">{t.pointDaysHint}</p>
            </div>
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
          </section>
        ) : null}

        {/* ③ 몸 · 경력 */}
        {step === 2 ? (
          <section className="space-y-3 rounded-xl border border-sky-100 bg-sky-50/40 p-3" data-testid="self-plan-step-body">
            <div>
              <FieldLabel>
                {t.heightLabel} · {t.weightLabel}
              </FieldLabel>
              <div className="mt-1 grid grid-cols-3 gap-2">
                <div className="flex flex-col gap-1">
                  <FieldLabel>{locale === "en" ? "Gender" : "성별"}</FieldLabel>
                  <div className="flex gap-1.5">
                    <Chip active={gender === "male"} onClick={() => setGender("male")} dataTestId="self-gender-male">
                      {t.genderMale}
                    </Chip>
                    <Chip active={gender === "female"} onClick={() => setGender("female")} dataTestId="self-gender-female">
                      {t.genderFemale}
                    </Chip>
                  </div>
                </div>
                <label className="flex flex-col gap-1">
                  <FieldLabel>{t.heightLabel}</FieldLabel>
                  <NumInput
                    value={heightCm}
                    onChange={(v) => setHeightCm(v)}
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
                    value={weightKg}
                    onChange={(v) => setWeightKg(v)}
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
              <p className="mt-1.5 text-[10.5px] leading-relaxed font-semibold text-slate-500" data-testid="self-plan-body-hint">
                {rememberedBody ? `✓ ${t.bodyRemembered}` : t.bodyHint}
              </p>
            </div>
            <div>
              <FieldLabel>{ps.experienceLabel}</FieldLabel>
              <div className="mt-1 grid grid-cols-3 gap-1.5" role="group" aria-label={ps.experienceLabel}>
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
            <div>
              <FieldLabel>{ps.injuryLabel}</FieldLabel>
              <div className="mt-1 grid grid-cols-3 gap-1.5" role="group" aria-label={ps.injuryLabel}>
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
          </section>
        ) : null}

        {/* ④ 강도 · 컨디션 */}
        {step === 3 ? (
          <section className="space-y-3 rounded-xl border border-sky-100 bg-sky-50/40 p-3" data-testid="self-plan-step-intensity">
            <div>
              <FieldLabel>{t.stepIntensity}</FieldLabel>
              <div className="mt-1 grid grid-cols-2 gap-1.5" role="group" aria-label={t.stepIntensity} data-testid="self-intensity-group">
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
            </div>

            <div>
              <FieldLabel>{t.conditionLabel}</FieldLabel>
              <div className="mt-1 grid grid-cols-2 gap-1.5" role="group" aria-label={t.conditionLabel} data-testid="self-condition-group">
                {SELF_PLAN_CONDITIONS.map((c) => {
                  const active = condition === c;
                  const tone = c === "recovery" ? "rose" : c === "sore" ? "orange" : c === "slightly_tired" ? "amber" : "sky";
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={active}
                      data-testid={`self-condition-${c}`}
                      onClick={() => {
                        setCondition(c);
                        setError(null);
                      }}
                      className={
                        "h-10 rounded-xl border text-[12.5px] font-extrabold transition " +
                        (active
                          ? tone === "rose"
                            ? "border-rose-500 bg-rose-500 text-white shadow-sm"
                            : tone === "orange"
                              ? "border-orange-500 bg-orange-500 text-white shadow-sm"
                              : tone === "amber"
                                ? "border-amber-500 bg-amber-500 text-white shadow-sm"
                                : "border-sky-500 bg-sky-500 text-white shadow-sm"
                          : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                      }
                    >
                      {selfPlanConditionLabel(c, locale)}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[11.5px] font-semibold text-slate-600" data-testid="self-effective-intensity">
                <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-extrabold text-sky-700 ring-1 ring-sky-200">
                  {t.effectiveIntensityLabel}
                </span>
                <span data-testid="self-effective-intensity-label" className="font-extrabold text-slate-900">
                  {plannerIntensityLabel(effectiveIntensity, locale)}
                </span>
              </p>
              <p
                data-testid="self-condition-note"
                data-adjusted={conditionNote ? "1" : "0"}
                className="mt-1 text-[11px] leading-relaxed font-semibold text-slate-500"
              >
                {conditionNote ?? t.conditionHintGood}
              </p>
            </div>

            <p className="text-[11.5px] leading-relaxed font-semibold text-slate-600" data-testid="self-intensity-hint">
              {plannerIntensityHint(effectiveIntensity, locale)}
            </p>
            {intensityWarning ? (
              <p
                data-testid="self-intensity-warning"
                className="rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-[11.5px] leading-relaxed font-bold break-keep text-orange-800"
              >
                ⚠️ {intensityWarning}
              </p>
            ) : null}
            <div className="space-y-1.5" data-testid="self-safety-warnings">
              {safetyWarnings.map((w) => (
                <p key={w.code} data-testid={`self-safety-warning-${w.code}`} className={plannerSafetyWarningClass(w.level)}>
                  ⚠️ {w.text}
                </p>
              ))}
            </div>
          </section>
        ) : null}

        {error ? (
          <p
            role="alert"
            data-testid="self-plan-error"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] leading-relaxed font-semibold text-rose-700"
          >
            {error}
          </p>
        ) : null}

        <div className="flex items-center gap-2">
          {step > 0 ? (
            <button
              type="button"
              data-testid="self-plan-prev"
              disabled={submitting}
              onClick={() => {
                setError(null);
                setStep((s) => Math.max(0, s - 1));
              }}
              className="h-11 rounded-xl border border-sky-200 bg-white px-4 text-sm font-semibold text-slate-600 hover:bg-sky-50 disabled:opacity-60"
            >
              {t.prev}
            </button>
          ) : (
            <button
              type="button"
              data-testid="self-plan-reset"
              onClick={reset}
              disabled={submitting}
              className="h-11 rounded-xl border border-sky-200 bg-white px-4 text-sm font-semibold text-slate-600 hover:bg-sky-50 disabled:opacity-60"
            >
              {t.reset}
            </button>
          )}
          {step < STEP_COUNT - 1 ? (
            <button
              type="submit"
              data-testid="self-plan-next"
              disabled={submitting}
              className="h-11 flex-1 rounded-xl bg-sky-600 px-5 text-sm font-extrabold text-white shadow-sm transition-colors hover:bg-sky-700 active:bg-sky-800 disabled:opacity-60"
            >
              {t.next} →
            </button>
          ) : (
            <button
              type="submit"
              data-testid="self-plan-submit"
              disabled={submitting}
              className="h-11 flex-1 rounded-xl bg-sky-600 px-5 text-sm font-extrabold text-white shadow-sm transition-colors hover:bg-sky-700 active:bg-sky-800 disabled:opacity-60"
            >
              {submitting ? t.submitting : t.submit}
            </button>
          )}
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
