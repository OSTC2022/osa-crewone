"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { planKindStyle } from "@/components/assigned-plan-kind";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage, type Messages } from "@/lib/i18n/messages";
import { PLAN_NAV_STATE_EVENT, emitPlanNavState, postPlanSeen } from "@/components/plan-nav-button";
import { StrengthRoutineCard } from "@/components/strength-routine-card";
import { TrainingSessionSteps } from "@/components/training-session-steps";
import { AnkleStiffnessCard } from "@/components/ankle-stiffness-card";
import { StrengthImportPickerModal } from "@/components/strength-video-library";
import { PlannerOverview } from "@/components/training-planner/planner-overview";
import { MyPlanRaceSetup, RaceRoadmapBar, type RaceOptionLite } from "@/components/my-plan-race-setup";
import { PlanCollapsibleHero } from "@/components/plan-collapsible-hero";
import { MyPlanSlider } from "@/components/my-plan-slider";
import { SelfPaceGuide, SelfPlanSummaryBar } from "@/components/self-plan/self-plan-summary";
import { subRaceIntensityLabels, summarizePlanIntensity } from "@/lib/training-plan-race-setup";
import { buildPlannerSafetyWarnings, normalizePlannerIntensityMode, plannerProgramTierLabel } from "@/lib/training-planner";
import { plannerIntensityBadge, plannerIntensityLabel, plannerIntensityWarning } from "@/lib/planner-intensity-i18n";
import { plannerSafetyBadges, plannerSafetyWarningClass } from "@/lib/planner-safety-i18n";
import { STRENGTH_VIDEO_IDS } from "@/lib/strength-video-assets";
import type { StrengthGuideOverride, StrengthGuideOverrides } from "@/lib/strength-guide-overrides";
import type { StrengthMotionOverrides } from "@/lib/strength-motion-overrides";
import type { MotionClip } from "@/lib/strength-motion-types";
import { canUseStrengthLibraryTools } from "@/lib/strength-library-access";
import {
  addStrengthImports,
  parseStrengthImports,
  removeStrengthImport,
  strengthImportsStorageKey,
  type StrengthImportsByDate,
} from "@/lib/strength-imports";
import {
  buildMonthCalendar,
  computePlanProgress,
  findPlanDay,
  findPlanWeek,
  formatPlanDateLabel,
  formatPlanDateLong,
  formatPlanDurationLabel,
  formatPlanKm,
  formatWeeklyReleaseLabel,
  listPlanDays,
  planMonthKeys,
  type MemberAssignedPlan,
  type MemberPlannerWeek,
} from "@/lib/assigned-training-plans";
import {
  summarizeWeekCompletion,
} from "@/lib/training-planner-adaptive";
import {
  applyConditionAdjustmentToDays,
  buildConditionOverview,
  normalizeDailyConditionsByDate,
  type ConditionSymptomKey,
  type DailyConditionLevel,
  type DailyConditionRecord,
  type DailyConditionsByDate,
  type PainAreaKey,
} from "@/lib/condition-scoring";
import {
  buildCrossTrainingMap,
  type CrossTrainingMachineGuide,
  type CrossTrainingSession,
} from "@/lib/cross-training";
import {
  applyImportedExercises,
  buildWeekStrengthPlan,
  phaseGroupForPhase,
  type SorePartKey,
  type StrengthDayPlan,
  type StrengthPhaseGroup,
  type WeekStrengthPlan,
} from "@/lib/training-strength-library";
import {
  compactActualKm,
  comparePlanVsActual,
  formatDurationKorean,
  formatPacePerKm,
  formatPlanActualLine,
  type ActualDaySummary,
} from "@/lib/plan-actual-match";
import {
  DAY_SLIDE_DURATION_MS,
  adjacentDaySlideDate,
  buildDaySlideSlots,
  daySlideCommitOffset,
  daySlideDragOffset,
  daySlideDurationMs,
  daySlideTrackTransform,
  daySlideVelocity,
  lockDaySlideAxis,
  resolveDaySlideSwipe,
  type DaySlideDir,
} from "@/lib/my-plan-day-slide";
import { nutritionTipForDay } from "@/lib/session-nutrition-tips";
import {
  eliteNutritionForDay,
  isEliteNutritionEligible,
  nutritionDayTypeForKind,
  trainingPhaseForWeek,
} from "@/lib/elite-nutrition-periodization";
import {
  ankleRoutineSessionForDate,
  buildAnkleWeekPlan,
  type AnkleRoutineSession,
  type AnkleWeekPlan,
} from "@/lib/elite-ankle-stiffness";
import {
  REDS_SIGNAL_DEFS,
  buildRedsMemberRefuel,
  evaluateRedsBrake,
  type RedsSignals,
} from "@/lib/elite-reds-brake";
import { resolveWeightTier } from "@/lib/training-planner-patterns";
import type { PlannerDay, PlannerDayKind, PlannerWeek } from "@/lib/training-planner";

function compactDate(dateKey: string): string {
  const [, mm, dd] = dateKey.split("-");
  return `${Number(mm)}/${Number(dd)}`;
}

function compactKm(v: number): string {
  const label = formatPlanKm(v);
  return label.endsWith("km") ? `${label.slice(0, -2)}k` : label;
}

const WEEKDAYS_KO = ["월", "화", "수", "목", "금", "토", "일"];
const WEEKDAYS_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAILY_CONDITION_LEVEL_KEYS: DailyConditionLevel[] = ["good", "normal", "tired", "pain"];
const PAIN_AREA_KEYS: PainAreaKey[] = ["calf", "stress_fracture", "plantar", "achilles", "knee", "hamstring", "other"];

/** "2026-12-28" → "12월 28일 (월)" (en: "Dec 28 (Mon)") — 날짜 상세 시트·보강운동 피커 라벨 */
function compactDateLabel(dateKey: string, locale: string): string {
  const long = formatPlanDateLong(dateKey, locale);
  if (locale === "en") return long.replace(/, \d{4}/, "");
  return long.replace(/^\d{4}년\s*/, "");
}

/** 날짜 숫자 — 월이 바뀔 때(또는 매달 1일)만 M/D 로 짧게 */
function dayNumberLabel(dateKey: string, prevDateKey: string | null): string {
  const [, mm, dd] = dateKey.split("-");
  const month = Number(mm);
  const day = Number(dd);
  const monthChanged = day === 1 || (prevDateKey !== null && prevDateKey.slice(0, 7) !== dateKey.slice(0, 7));
  return monthChanged ? `${month}/${day}` : `${day}`;
}

/** 069 — 셀 접근성 라벨용 짧은 배지 */
function doneBadge(day: PlannerDay, t: Messages["myPlan"]): string {
  if (day.isRace) return t.doneMainRace;
  if (day.isSubRace) return t.doneSubRace;
  if (day.raceAdjust === "mini_taper") return t.doneMiniTaper;
  if (day.raceAdjust === "post_recovery") return t.donePostRecovery;
  if (day.raceAdjust === "long_capped") return t.doneLongCapped;
  return "";
}

/** 달력 셀 — 깔끔한 3단(날짜 · 종류 · 거리) + 겹침 없는 인라인 아이콘 + 실제 기록 점 */
function CalendarDayCell({
  day,
  dateLabel,
  isToday,
  completed,
  compact = false,
  hasStrength = false,
  actual,
  onOpen,
}: {
  day: PlannerDay;
  dateLabel: string;
  isToday: boolean;
  completed: boolean;
  compact?: boolean;
  hasStrength?: boolean;
  actual?: ActualDaySummary | null;
  onOpen: (dateKey: string) => void;
}) {
  const { m, locale } = useI18n();
  const t = m.myPlan;
  // 069 — 서브 대회(훈련 연결)는 메인 대회(빨간 RACE)와 다른 하늘색 계열로 구분한다
  const style = day.isSubRace
    ? { cell: "border-sky-400 bg-sky-100 text-sky-900", chip: "border-sky-500 bg-sky-600 text-white", dot: "bg-sky-600", short: t.cellSubShort }
    : planKindStyle(day.kind);
  const actualKm = actual && actual.distanceKm > 0 ? actual.distanceKm : null;
  const dayBadge = doneBadge(day, t);
  return (
    <button
      type="button"
      data-testid={`plan-day-${day.date}`}
      data-completed={completed ? "1" : "0"}
      data-strength={hasStrength ? "1" : "0"}
      data-actual={actualKm ? "1" : "0"}
      data-race={day.isRace ? "1" : "0"}
      data-subrace={day.isSubRace ? "1" : "0"}
      data-race-adjust={day.raceAdjust ?? undefined}
      aria-label={
        `${formatPlanDateLabel(day.date, locale)} ${day.kindLabel} ${day.title}` +
        (day.kind !== "rest" ? ` ${formatPlanKm(day.distanceKm)}` : "") +
        (dayBadge ? ` ${dayBadge}` : "") +
        (completed ? t.a11yCompleted : "") +
        (hasStrength ? t.a11yStrength : "") +
        (actualKm ? formatMessage(t.a11yActual, { km: compactActualKm(actualKm) }) : "")
      }
      onClick={() => onOpen(day.date)}
      className={
        "relative flex min-w-0 flex-col items-stretch overflow-hidden rounded-lg border px-1 pt-1 pb-1 text-left transition hover:shadow-sm active:scale-[0.98] " +
        style.cell +
        (compact ? " min-h-[54px]" : " min-h-[64px]") +
        (isToday ? " ring-2 ring-blue-500 ring-offset-1" : "")
      }
    >
      {/* 1단: 날짜 + 우측 상태(실제 기록 점 · 완료 ✓) — 인라인이라 겹침 없음 */}
      <span className="flex w-full items-center justify-between gap-0.5 leading-none">
        <span className="min-w-0 truncate text-[10px] font-bold tabular-nums opacity-75">{dateLabel}</span>
        <span className="flex shrink-0 items-center gap-0.5">
          {actualKm ? (
            <span
              data-testid={`plan-day-actual-${day.date}`}
              className="h-1.5 w-1.5 rounded-full bg-blue-600"
              aria-hidden="true"
              title={formatMessage(t.titleActual, { km: compactActualKm(actualKm) })}
            />
          ) : null}
          {completed ? (
            <span
              data-testid={`plan-day-done-${day.date}`}
              className="flex h-3 w-3 items-center justify-center rounded-full bg-emerald-500 text-[7px] leading-none font-extrabold text-white"
            >
              ✓
            </span>
          ) : null}
        </span>
      </span>
      {/* 2단: 종류 라벨 (한 줄 고정) — 069 서브 대회 / 메인 대회 표시 */}
      <span className="mt-1 block truncate text-[9.5px] leading-none font-extrabold whitespace-nowrap">
        {day.isRace ? t.cellMainShort : day.isSubRace ? t.cellSubRaceShort : (t.kindShort[day.kind] ?? day.kindLabel)}
      </span>
      {/* 3단: 거리 + 아주 작은 근력 표시 (인라인 · 겹침 0) */}
      <span className="mt-auto flex w-full items-center justify-between gap-0.5 pt-1 leading-none">
        <span className="min-w-0 truncate text-[10px] font-bold tabular-nums whitespace-nowrap opacity-90">
          {day.isRace ? "RACE" : day.isSubRace ? (day.distanceKm > 0 ? compactKm(day.distanceKm) : "🏁") : day.kind === "rest" ? "—" : compactKm(day.distanceKm)}
        </span>
        <span className="flex shrink-0 items-center gap-0.5">
          {day.isKey && !day.isRace ? (
            <span className="h-1.5 w-1.5 rounded-full bg-sky-500" aria-hidden="true" title={t.point} />
          ) : null}
          {hasStrength ? (
            <span
              data-testid={`plan-day-strength-${day.date}`}
              className="shrink-0 text-[8px] leading-none"
              aria-hidden="true"
              title={t.strengthPresent}
            >
              💪
            </span>
          ) : null}
        </span>
      </span>
    </button>
  );
}

function MetricChip({ children, tone = "sky" }: { children: React.ReactNode; tone?: "sky" | "rose" | "slate" }) {
  const cls =
    tone === "rose"
      ? "border-rose-100 bg-rose-50 text-rose-700"
      : tone === "slate"
        ? "border-sky-100 bg-white text-slate-800"
        : "border-sky-100 bg-sky-50 text-sky-800";
  return (
    <span className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold tabular-nums ${cls}`}>
      {children}
    </span>
  );
}

/**
 * /my-plan — 배정된 맞춤 훈련 전용 화면 (로그인 회원 본인 활성 플랜만 서버에서 내려받는다)
 *  · 상단 오늘의 훈련 카드(오늘 날짜·D-Day·메뉴·거리·페이스·심박·완료 체크 토글)
 *  · 주간/월간 달력형 스케줄(초간결 3줄 파스텔) → 날짜 클릭 시 세부 세트·보강·코칭 메모 바텀시트
 *  · 트레이닝 랩 페이스 & 코칭 가이드 탭 (PlannerOverview 재사용)
 */
export function MyPlanView({
  plan,
  today,
  memberName,
  actualsByDate = {},
  memberId,
  isAdmin = false,
  initialGuideOverrides,
  initialMotionOverrides,
  initialHiddenIds,
  raceOptions = [],
  initialHeroExpanded = false,
  conditionApiEnabled = true,
}: {
  plan: MemberAssignedPlan;
  today: string;
  memberName: string;
  /** 날짜(KST)별 실제 러닝 기록 요약 — crew_mileage_logs 읽기 전용 조인 결과 */
  actualsByDate?: Record<string, ActualDaySummary>;
  /** 로그인 회원 id — 보강운동 불러오기 localStorage 키(userId + 날짜)에 쓴다 (없으면 plan.id 로 대신) */
  memberId?: string;
  /** 플랫폼 총관리자 — 영상 보관함 링크 · ＋ 보강운동 불러오기(피커)는 관리자에게만 보인다 */
  isAdmin?: boolean;
  /** 서버에서 미리 읽어 온 자세 가이드 글 수정값(운동 id 별) — 루틴 목록·자세 가이드 모달에 반영 */
  initialGuideOverrides?: StrengthGuideOverrides;
  /** 서버에서 미리 읽어 온 저장된 3D 모션(운동 id 별) — 있으면 그 운동 모달이 3D 모션을 먼저 보여 준다 */
  initialMotionOverrides?: StrengthMotionOverrides;
  /** 서버에서 미리 읽어 온 비공개(회원 비노출) 운동 id 목록 — 없으면 기본 15종 숨김(공개 85종) */
  initialHiddenIds?: string[];
  /** 069 — 「내 대회 설정」 메인 대회 선택지(공용 대회 일정, 오늘 이후) */
  raceOptions?: RaceOptionLite[];
  /** QA 미리보기 등에서 상단 통합 카드를 펼친 상태로 시작 */
  initialHeroExpanded?: boolean;
  /** 일별 컨디션 저장 API 호출 여부 — 미리보기(비로그인)에서는 false 로 로컬 저장만 한다 */
  conditionApiEnabled?: boolean;
}) {
  const router = useRouter();
  const { m, locale } = useI18n();
  const t = m.myPlan;
  // 내 훈련 플랜(셀프 생성) — 상단 통합 카드(접힘) + 강도 바로 바꾸기 + 가로 슬라이드 달력
  const isSelfPlan = plan.plan.selfGenerated === true;
  const planIntensitySummary = useMemo(() => summarizePlanIntensity(plan.plan), [plan.plan]);
  // 4단계 훈련 강도·양 — 선택한 강도 배지(없는 기존 플랜은 보통) · very_aggressive 면 부상 주의 배너
  const planIntensityMode = normalizePlannerIntensityMode(plan.plan.intensityMode);
  const planIntensityWarningText = plannerIntensityWarning(planIntensityMode, locale);
  const planProgramTierLabel = plannerProgramTierLabel(plan.plan.programTier, locale);
  // 러닝 경력 · 부상 상태—— 저장된 플랜에 정보가 있으면 요약 배지와 안전 경고를 보여 준다.
  const planSafetyBadges = plannerSafetyBadges(
    { runningExperience: plan.plan.runningExperience, injuryStatus: plan.plan.injuryStatus },
    locale,
  );
  const planSafetyWarnings = buildPlannerSafetyWarnings(
    {
      intensityMode: planIntensityMode,
      runningExperience: plan.plan.runningExperience,
      injuryStatus: plan.plan.injuryStatus,
    },
    locale,
  );
  // 🔒 보강운동 전체 블라인드 — 일반 회원(비관리자)에게는 보강운동 루틴·불러오기·보관함·발목 루틴을 전부 숨긴다.
  //    관리자(platform_role === 'admin')에게만 기존과 동일하게 보인다.
  const showStrength = isAdmin;
  // 엘리트 코칭 엔진 2단계 — ⚡ 발목 탄성·짧은 접지 루틴: 관리자에게만(블라인드 정책)
  const showAnkleRoutine =
    isAdmin &&
    plan.strengthIncluded === true &&
    (plan.eliteStrengthMode === true || plan.plan.eliteStrengthMode === true);
  // 영상 보관함 링크 · 불러오기 피커는 관리자 전용 도구 (일반 회원은 보강운동 UI 자체가 보이지 않는다)
  const canUseLibraryTools = canUseStrengthLibraryTools(isAdmin);
  const showLibraryTools = showStrength && canUseLibraryTools;
  // 자세 가이드 글 수정값 — 관리자가 저장·되돌리기 하면 이 상태로 루틴 카드·피커·모달에 즉시 반영
  const [guideOverrides, setGuideOverrides] = useState<StrengthGuideOverrides>(initialGuideOverrides ?? {});
  function handleGuideOverrideChange(exerciseId: string, override: StrengthGuideOverride | null) {
    setGuideOverrides((prev) => {
      const next = { ...prev };
      if (override) next[exerciseId] = override;
      else delete next[exerciseId];
      return next;
    });
  }
  // 저장된 3D 모션 — 모달에서 관리자가 해제하면 이 상태로 루틴 카드·피커·모달에 즉시 반영
  const [motionOverrides, setMotionOverrides] = useState<StrengthMotionOverrides>(initialMotionOverrides ?? {});
  function handleMotionOverrideChange(exerciseId: string, clip: MotionClip | null) {
    setMotionOverrides((prev) => {
      const next = { ...prev };
      if (clip) next[exerciseId] = clip;
      else delete next[exerciseId];
      return next;
    });
  }
  const [completedDates, setCompletedDates] = useState<string[]>(plan.completedDates);
  const [savingDate, setSavingDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [weekLockNotice, setWeekLockNotice] = useState<string | null>(null);

  // /my-plan 에 들어온 순간(헤더 아이콘 클릭 또는 주소로 직접 진입) → 헤더 「오늘의 훈련」 불 즉시 OFF
  // + 서버 읽음 처리 1회(065). 완료 체크가 아니라 '읽음'으로 알림이 꺼진다.
  //  · 레이아웃이 바뀌며 헤더 아이콘이 새로 마운트되는 경우에도 서버 응답 상태를 이벤트로 다시 알려 준다.
  useEffect(() => {
    emitPlanNavState("off");
    void postPlanSeen().then((state) => {
      if (state) emitPlanNavState(state);
    });
  }, []);

  const initialWeekIndex = findPlanWeek(plan.plan, today)?.index ?? plan.plan.weeks[0].index;
  const [weekIndex, setWeekIndex] = useState(initialWeekIndex);

  const monthKeys = useMemo(() => planMonthKeys(plan.startDate, plan.raceDate), [plan.startDate, plan.raceDate]);
  const initialMonth = monthKeys.includes(today.slice(0, 7)) ? today.slice(0, 7) : (monthKeys[0] ?? today.slice(0, 7));
  const [monthKey, setMonthKey] = useState(initialMonth);

  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // ── 주간 적응형 코칭 (063) — 현재 공개 주차 · 일별 컨디션 기록 · 근력·보강 완료 체크 ──
  const lastReleasedWeek = plan.plan.weeks[plan.plan.weeks.length - 1] ?? plan.plan.weeks[0];
  const currentWeekNumber = findPlanWeek(plan.plan, today)?.index ?? lastReleasedWeek?.index ?? 1;
  const feedbackByWeek = useMemo(() => plan.feedbackByWeek ?? {}, [plan.feedbackByWeek]);

  // ── 일별 컨디션 체크 — 날짜별 자동 저장(낙관적 UI + localStorage · 로그인 회원은 서버 plan_json 저장) ──
  const CONDITION_STORAGE_KEY = `crewone:daily-condition:${memberId ?? plan.id}`;
  const [conditionRecords, setConditionRecords] = useState<DailyConditionsByDate>(() =>
    normalizeDailyConditionsByDate(plan.dailyConditionsByDate),
  );
  const [conditionSavedAt, setConditionSavedAt] = useState<string | null>(null);
  const conditionRefreshTimer = useRef<number | null>(null);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(CONDITION_STORAGE_KEY);
      if (!raw) return;
      const local = normalizeDailyConditionsByDate(raw);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setConditionRecords((prev) => {
        const merged: DailyConditionsByDate = { ...local };
        for (const [date, rec] of Object.entries(prev)) {
          const old = merged[date];
          if (!old || String(rec.updatedAt) >= String(old.updatedAt)) merged[date] = rec;
        }
        return merged;
      });
    } catch {
      // ignore storage errors
    }
  }, [CONDITION_STORAGE_KEY]);
  useEffect(() => {
    return () => {
      if (conditionRefreshTimer.current !== null) window.clearTimeout(conditionRefreshTimer.current);
    };
  }, []);

  function scheduleConditionRefresh() {
    if (!conditionApiEnabled) return;
    if (conditionRefreshTimer.current !== null) window.clearTimeout(conditionRefreshTimer.current);
    conditionRefreshTimer.current = window.setTimeout(() => {
      conditionRefreshTimer.current = null;
      router.refresh();
    }, 800);
  }

  function saveConditionRecord(nextRecords: DailyConditionsByDate, next: DailyConditionRecord) {
    setConditionRecords(nextRecords);
    setConditionSavedAt(next.updatedAt);
    try {
      window.localStorage.setItem(CONDITION_STORAGE_KEY, JSON.stringify(nextRecords));
    } catch {
      // ignore quota / private mode
    }
    if (!conditionApiEnabled) return;
    void fetch("/api/training-plans/me/condition", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: next.date,
        condition: next.condition,
        symptoms: next.symptoms,
        painAreas: next.painAreas,
      }),
    })
      .then((res) => {
        if (res.ok) {
          setConditionSavedAt(new Date().toISOString());
          scheduleConditionRefresh();
        }
      })
      .catch(() => {
        // 서버 저장 실패 시에도 기기(localStorage) 저장은 유지한다
      });
  }

  function updateTodayCondition(patch: Partial<Pick<DailyConditionRecord, "condition" | "symptoms" | "painAreas">>) {
    const now = new Date().toISOString();
    const prev = conditionRecords[today];
    const base: DailyConditionRecord = prev ?? {
      date: today,
      condition: null,
      symptoms: [],
      painAreas: [],
      updatedAt: now,
    };
    const next: DailyConditionRecord = { ...base, ...patch, date: today, updatedAt: now };
    saveConditionRecord({ ...conditionRecords, [today]: next }, next);
  }

  function selectConditionLevel(level: DailyConditionLevel) {
    updateTodayCondition({ condition: level });
  }

  function toggleConditionSymptom(key: ConditionSymptomKey) {
    const cur = conditionRecords[today]?.symptoms ?? [];
    const symptoms = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
    updateTodayCondition({ symptoms });
  }

  function toggleConditionPainArea(area: PainAreaKey) {
    const cur = conditionRecords[today] ?? null;
    const list = cur?.painAreas ?? [];
    const adding = !list.includes(area);
    const painAreas = adding ? [...list, area] : list.filter((k) => k !== area);
    const patch: Partial<Pick<DailyConditionRecord, "condition" | "painAreas">> = { painAreas };
    // 통증 부위를 새로 고르면 컨디션도 '통증'으로 맞춘다
    if (adding && cur?.condition !== "pain") patch.condition = "pain";
    updateTodayCondition(patch);
  }

  // 엘리트 코칭 엔진 3단계 — 저장된 주간 신호 + 일별 컨디션 증상(2일 이상)을 합쳐 RED-S 브레이크 결과를 계산.
  //  · 2개↑ → 노랑 / 3개↑ 또는 2주 연속 2개↑ → 주황 · 0~1개·신호 없음 → 정상(카드 미표시)
  //  · 회원 화면에는 buildRedsMemberRefuel 의 실행 문구만 쓴다(기준·근거 미노출 — 노하우 보호).
  const redsSignalsByWeek = useMemo(() => {
    const out: Record<string, RedsSignals> = {};
    for (const [wk, fb] of Object.entries(feedbackByWeek)) {
      if (fb?.signals) out[String(wk)] = fb.signals;
    }
    const signalKeyMap: Record<ConditionSymptomKey, keyof RedsSignals> = {
      sleep: "sleep",
      morningFatigue: "morningFatigue",
      niggle: "niggle",
      performanceDrop: "performanceDrop",
    };
    for (const w of plan.plan.weeks) {
      const counts: Record<keyof RedsSignals, number> = { sleep: 0, morningFatigue: 0, niggle: 0, performanceDrop: 0 };
      for (const d of w.days) {
        const rec = conditionRecords[d.date];
        if (!rec) continue;
        for (const s of rec.symptoms) counts[signalKeyMap[s]] += 1;
      }
      const anyActive = (Object.keys(counts) as Array<keyof RedsSignals>).some((k) => counts[k] >= 2);
      if (anyActive) {
        const prev = out[String(w.index)];
        out[String(w.index)] = {
          sleep: counts.sleep >= 2 || Boolean(prev?.sleep),
          morningFatigue: counts.morningFatigue >= 2 || Boolean(prev?.morningFatigue),
          niggle: counts.niggle >= 2 || Boolean(prev?.niggle),
          performanceDrop: counts.performanceDrop >= 2 || Boolean(prev?.performanceDrop),
        };
      }
    }
    return out;
  }, [feedbackByWeek, conditionRecords, plan.plan.weeks]);
  const redsBrake = useMemo(
    () => evaluateRedsBrake({ currentWeek: currentWeekNumber, signalsByWeek: redsSignalsByWeek }),
    [redsSignalsByWeek, currentWeekNumber],
  );
  const memberRefuelCard = buildRedsMemberRefuel(redsBrake, locale);

  const STRENGTH_DONE_KEY = `crewone:strength-done:${plan.id}`;
  const [strengthDone, setStrengthDone] = useState<Record<string, string[]>>({});
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STRENGTH_DONE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setStrengthDone(parsed as Record<string, string[]>);
      }
    } catch {
      // ignore storage errors
    }
  }, [STRENGTH_DONE_KEY]);

  function toggleStrengthDone(dateKey: string, key: string) {
    setStrengthDone((prev) => {
      const cur = new Set(prev[dateKey] ?? []);
      if (cur.has(key)) cur.delete(key);
      else cur.add(key);
      const next = { ...prev, [dateKey]: Array.from(cur) };
      try {
        window.localStorage.setItem(STRENGTH_DONE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota / private mode
      }
      return next;
    });
  }

  const doneKeysByDate = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const [dateKey, keys] of Object.entries(strengthDone)) map.set(dateKey, new Set(keys));
    return map;
  }, [strengthDone]);

  // ── 오늘 뻐근한 부위 (1탭 칩) — 날짜별 선택 · localStorage 유지 · 즉시 루틴 전환 ──
  const SORE_PARTS_KEY = `crewone:sore-parts:${plan.id}`;
  const [sorePartsByDate, setSorePartsByDate] = useState<Record<string, SorePartKey[]>>({});
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SORE_PARTS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSorePartsByDate(parsed as Record<string, SorePartKey[]>);
      }
    } catch {
      // ignore storage errors
    }
  }, [SORE_PARTS_KEY]);

  function persistSoreParts(next: Record<string, SorePartKey[]>) {
    try {
      window.localStorage.setItem(SORE_PARTS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota / private mode
    }
  }

  function toggleSorePart(dateKey: string, key: SorePartKey) {
    setSorePartsByDate((prev) => {
      const cur = prev[dateKey] ?? [];
      let nextList: SorePartKey[];
      if (cur.includes(key)) {
        nextList = cur.filter((k) => k !== key);
      } else if (key === "sore_all") {
        nextList = ["sore_all"];
      } else {
        nextList = [...cur.filter((k) => k !== "sore_all"), key];
      }
      const next = { ...prev };
      if (nextList.length === 0) delete next[dateKey];
      else next[dateKey] = nextList;
      persistSoreParts(next);
      return next;
    });
  }

  function clearSoreParts(dateKey: string) {
    setSorePartsByDate((prev) => {
      if (!(dateKey in prev)) return prev;
      const next = { ...prev };
      delete next[dateKey];
      persistSoreParts(next);
      return next;
    });
  }

  // ── 보강운동 불러오기 — userId + 날짜 단위 localStorage 유지 · 기본 추천 루틴 뒤에 붙는다 ──
  const STRENGTH_IMPORTS_KEY = strengthImportsStorageKey(memberId ?? plan.id);
  const [importsByDate, setImportsByDate] = useState<StrengthImportsByDate>({});
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STRENGTH_IMPORTS_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setImportsByDate(parseStrengthImports(raw));
    } catch {
      // ignore storage errors
    }
  }, [STRENGTH_IMPORTS_KEY]);

  function persistImports(next: StrengthImportsByDate) {
    try {
      window.localStorage.setItem(STRENGTH_IMPORTS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota / private mode
    }
  }

  function addImports(dateKey: string, ids: string[]) {
    setImportsByDate((prev) => {
      const next = addStrengthImports(prev, dateKey, ids);
      if (next !== prev) persistImports(next);
      return next;
    });
  }

  function removeImported(dateKey: string, id: string) {
    setImportsByDate((prev) => {
      const next = removeStrengthImport(prev, dateKey, id);
      if (next !== prev) persistImports(next);
      return next;
    });
  }

  const [importPickerDate, setImportPickerDate] = useState<string | null>(null);
  // ＋ 보강운동 불러오기 — 관리자만 피커를 연다 (일반 회원 버튼은 disabled 이고 내부에서도 한 번 더 막는다)
  function openImportPicker(dateKey: string) {
    if (!canUseLibraryTools) return;
    setImportPickerDate(dateKey);
  }

  const completedSet = useMemo(() => new Set(completedDates), [completedDates]);
  const progress = useMemo(
    () => computePlanProgress({ start_date: plan.startDate, race_date: plan.raceDate }, completedDates),
    [plan.startDate, plan.raceDate, completedDates],
  );
  // ── 일별 컨디션 점수 → 적용 대상 주(다음 주 또는 시작 전 → 첫 주) 자동 조정 ──
  const conditionOverview = useMemo(
    () =>
      buildConditionOverview({
        weeks: plan.plan.weeks,
        totalWeeks: plan.totalWeeks,
        today,
        records: conditionRecords,
      }),
    [plan.plan.weeks, plan.totalWeeks, today, conditionRecords],
  );
  // 서버가 이미 조정한 주차(conditionAdjusted)는 그대로 두고, 이번 세션에 바꾼 기록은 화면에서 바로 반영한다.
  const effectivePlan = useMemo(() => {
    const targetIndex = conditionOverview.targetWeekIndex;
    const summary = conditionOverview.summary;
    const adjustment = summary?.hasData ? summary.adjustment : null;
    if (!adjustment || targetIndex == null) return plan.plan;
    const needsChange = adjustment.volumePct !== 100 || adjustment.intensityAction !== "keep";
    if (!needsChange) return plan.plan;
    const weeks = plan.plan.weeks.map((w) => {
      if (w.index !== targetIndex || w.conditionAdjusted || w.isAdjusted) return w;
      const days = applyConditionAdjustmentToDays(w.days, adjustment);
      return {
        ...w,
        days,
        totalKm: Math.round(days.reduce((sum, d) => sum + (Number.isFinite(Number(d.distanceKm)) ? Number(d.distanceKm) : 0), 0) * 10) / 10,
        conditionAdjusted: true,
        conditionScore: summary?.score ?? null,
        conditionAdjustmentLabel: adjustment.shortLabel,
      };
    });
    return { ...plan.plan, weeks };
  }, [plan.plan, conditionOverview]);
  const dayMap = useMemo(() => {
    const map = new Map<string, PlannerDay>();
    for (const w of effectivePlan.weeks) for (const d of w.days) map.set(d.date, d);
    return map;
  }, [effectivePlan]);
  // 하체 부상(종아리 · 피로골절 의심 · 발바닥 · 아킬레스) 회복 기간의 러닝 세션을 실내 자전거·일립티컬 가이드로 변환
  const crossTrainingByDate = useMemo(
    () => buildCrossTrainingMap(listPlanDays(effectivePlan), conditionRecords, { locale }),
    [effectivePlan, conditionRecords, locale],
  );
  const crossTrainingSessions = useMemo(
    () => Array.from(crossTrainingByDate.values()).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
    [crossTrainingByDate],
  );

  // 주간 근력·보강 일정 엔진 (운동생리학 빈도·48시간·고강도 전날 보호·부위 피로 회피·로테이션)
  //  · 주차를 순서대로 이어 계산해 직전 주 마지막 배치일과도 48시간 간격을 보장한다.
  const strengthByDate = useMemo(() => {
    const map = new Map<string, { weekPlan: WeekStrengthPlan; dayPlan: StrengthDayPlan }>();
    const weekPlanByIndex = new Map<number, WeekStrengthPlan>();
    // 070 — 「러닝만」 배정 회원 화면에는 근력·보강운동 루틴·표시를 만들지 않는다
    if (!showStrength) return { byDate: map, weekPlanByIndex };
    let prevLast: string | null = null;
    let prevKinds: PlannerDayKind[] = [];
    for (const w of plan.plan.weeks) {
      const condition = feedbackByWeek[w.index]?.condition ?? null;
      // 수행률 기반 완화는 이미 지나간 주차에만 — 이번 주 첫날에 0% 를 적용해「피곤」으로 보이지 않게
      const rate = w.endDate < today ? summarizeWeekCompletion(w.days, completedSet).completionRate : null;
      const weekPlan = buildWeekStrengthPlan(w as unknown as PlannerWeek, {
        condition,
        completionRate: rate,
        sorePartsByDate,
        prevLastStrengthDate: prevLast,
        prevDayKinds: prevKinds,
        hiddenIds: initialHiddenIds,
      });
      weekPlanByIndex.set(w.index, weekPlan);
      for (const d of w.days) {
        const dayPlan = weekPlan.days[d.date];
        if (dayPlan) map.set(d.date, { weekPlan, dayPlan });
      }
      prevLast = weekPlan.lastStrengthDate;
      prevKinds = w.days.slice(-3).map((d) => d.kind);
    }
    return { byDate: map, weekPlanByIndex };
  }, [plan.plan, feedbackByWeek, completedSet, sorePartsByDate, showStrength, initialHiddenIds]);

  // 엘리트 코칭 엔진 2단계 — ⚡ 발목 탄성·짧은 접지 루틴(주 2회 · 48h 간격 · 단계별 테이퍼 자동 해제)을 주차별로 계산
  //  · 「러닝 + 근력·보강운동」+ 모드 ON 인 회원 화면에만 계산한다(러닝만·모드 OFF → 빈 맵)
  const ankleWeekByIndex = useMemo(() => {
    const map = new Map<number, AnkleWeekPlan>();
    if (!showAnkleRoutine) return map;
    const tier = resolveWeightTier(plan.plan.weight?.tier ?? plan.plan.input?.weightTier ?? null);
    const totalWeeks = plan.totalWeeks || plan.plan.weeksCount;
    for (const w of plan.plan.weeks) {
      map.set(
        w.index,
        buildAnkleWeekPlan({
          weekIndex: w.index,
          totalWeeks,
          phase: w.phase,
          days: w.days.map((d) => ({ date: d.date, kind: d.kind, isRace: d.isRace })),
          tier,
          muscleCondition: plan.plan.input?.muscleCondition ?? null,
          sorePartsByDate,
        }),
      );
    }
    return map;
  }, [plan.plan, plan.totalWeeks, showAnkleRoutine, sorePartsByDate]);
  function ankleSessionForDate(dateKey: string): AnkleRoutineSession | null {
    if (!showAnkleRoutine) return null;
    const wk = findPlanWeek(plan.plan, dateKey);
    if (!wk) return null;
    const weekPlan = ankleWeekByIndex.get(wk.index);
    return weekPlan ? ankleRoutineSessionForDate(weekPlan, dateKey) : null;
  }

  const week = (effectivePlan.weeks.find((w) => w.index === weekIndex) ?? effectivePlan.weeks[0]) as MemberPlannerWeek;
  const lastReleasedWeekIndex = effectivePlan.weeks[effectivePlan.weeks.length - 1]?.index ?? week.index;
  const hasNextVisibleWeek = week.index < lastReleasedWeekIndex;
  // 066 — 일반 회원: 마지막 공개 주차에서 '다음 주 →'는 잠금(토요일 저녁 18:00 공개) 안내로 바뀐다
  const nextWeekLocked = !isAdmin && !hasNextVisibleWeek && plan.nextLockedWeek != null;
  const nextReleaseLabel = formatWeeklyReleaseLabel(plan.nextReleaseAtMs, locale);
  const monthGrid = useMemo(
    () => buildMonthCalendar(monthKey, dayMap, plan.startDate, plan.raceDate),
    [monthKey, dayMap, plan.startDate, plan.raceDate],
  );
  const monthIdx = monthKeys.indexOf(monthKey);

  const todayDay = findPlanDay(effectivePlan, today);
  const todayWeek = findPlanWeek(effectivePlan, today);
  const todayDone = completedSet.has(today);
  const firstDay = effectivePlan.weeks[0]?.days[0] ?? null;

  const selectedDay = selectedDate ? findPlanDay(effectivePlan, selectedDate) : null;
  // 날짜 상세 시트 — 카드가 옆으로 넘어가는 슬라이드(이전 날 · 현재 날 · 다음 날 3장 트랙)
  const allPlanDays = useMemo(() => listPlanDays(effectivePlan), [effectivePlan]);
  const selectedDayIndex = selectedDate ? allPlanDays.findIndex((d) => d.date === selectedDate) : -1;
  const prevPlanDay = selectedDayIndex > 0 ? allPlanDays[selectedDayIndex - 1] : null;
  const nextPlanDay = selectedDayIndex >= 0 && selectedDayIndex < allPlanDays.length - 1 ? allPlanDays[selectedDayIndex + 1] : null;
  // 3장 카드 트랙 슬롯 — [이전 날 · 현재 날 · 다음 날], 없는 쪽은 빈 슬롯(양끝 저항)
  const sheetSlideSlots = selectedDate ? buildDaySlideSlots(allPlanDays, selectedDate) : null;
  const [sheetDir, setSheetDir] = useState<DaySlideDir>(1);
  const [slideOffset, setSlideOffset] = useState(0);
  const [slideTransitionOn, setSlideTransitionOn] = useState(false);
  const [sheetDragging, setSheetDragging] = useState(false);
  const sheetDrag = useRef<{
    pointerId: number;
    x: number;
    y: number;
    locked: "x" | "y" | null;
    dx: number;
    rawDx: number;
    samples: Array<{ t: number; x: number }>;
  } | null>(null);
  const sheetSuppressClick = useRef(false);
  const sheetViewportRef = useRef<HTMLDivElement | null>(null);
  const slideTimerRef = useRef<number | null>(null);
  const slideAnimatingRef = useRef(false);
  const slideQueuedRef = useRef(false);
  const slideQueueRef = useRef<DaySlideDir[]>([]);
  // 진행 중인 애니메이션이 끝나면 화면 가운데에 서게 될 날짜 — 빠른 연속 입력(큐)의 기준
  const slideVirtualDateRef = useRef<string | null>(null);
  const sheetKeyActionRef = useRef<(key: "Escape" | "ArrowLeft" | "ArrowRight") => void>(() => {});

  function clearSlideTimer() {
    if (slideTimerRef.current !== null) {
      window.clearTimeout(slideTimerRef.current);
      slideTimerRef.current = null;
    }
  }

  /** 시트가 닫히거나 다른 날짜로 새로 열릴 때 — 진행 중인 전환·큐를 모두 비우고 기준 위치로 되돌린다 */
  function resetSlideState(nextDate: string | null) {
    clearSlideTimer();
    slideAnimatingRef.current = false;
    slideQueuedRef.current = false;
    slideQueueRef.current = [];
    slideVirtualDateRef.current = nextDate;
    sheetDrag.current = null;
    setSheetDragging(false);
    setSlideTransitionOn(false);
    setSlideOffset(0);
  }

  /** 카드 한 장(가운데 슬롯)의 폭 — 뷰포트 내용 폭(양옆 비침 여백 제외) */
  function measureSlideSlotWidth(): number {
    const el = sheetViewportRef.current;
    if (!el) return 0;
    const styles = window.getComputedStyle(el);
    const padLeft = Number.parseFloat(styles.paddingLeft) || 0;
    const padRight = Number.parseFloat(styles.paddingRight) || 0;
    return Math.max(0, el.clientWidth - padLeft - padRight);
  }

  function prefersReducedMotion(): boolean {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  /**
   * 카드가 완전히 넘어간 뒤(같은 커밋): 트랙을 가운데 기준 위치로 되돌리면서 선택 날짜를 바꾼다.
   *  · 화면에 보이던 카드가 그대로 가운데 슬롯이 되므로 시각적 점프가 없고,
   *    뒤에 쌓인 빠른 입력(큐)은 다음 프레임에 이어서 넘긴다.
   */
  function finishSlideCommit(targetDate: string, dir: DaySlideDir) {
    clearSlideTimer();
    slideAnimatingRef.current = false;
    setSlideTransitionOn(false);
    setSlideOffset(0);
    setSheetDir(dir);
    setSelectedDate(targetDate);
    slideVirtualDateRef.current = targetDate;
    const queued = slideQueueRef.current.shift();
    if (queued) {
      slideQueuedRef.current = true;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => startSlideStep(queued));
      });
    }
  }

  /** 전날(-1) / 다음 날(1) 카드로 250~300ms ease-out 슬라이드 — reduced-motion 이면 즉시 전환 */
  function startSlideStep(dir: DaySlideDir) {
    slideQueuedRef.current = false;
    const baseDate = slideVirtualDateRef.current ?? selectedDate;
    if (!baseDate) return;
    const targetDate = adjacentDaySlideDate(allPlanDays, baseDate, dir);
    if (!targetDate) {
      const queued = slideQueueRef.current.shift();
      if (queued) {
        slideQueuedRef.current = true;
        window.setTimeout(() => startSlideStep(queued), 0);
      }
      return;
    }
    const slotWidth = measureSlideSlotWidth();
    const duration = daySlideDurationMs(prefersReducedMotion());
    setSheetDir(dir);
    if (duration <= 0 || slotWidth <= 0) {
      finishSlideCommit(targetDate, dir);
      return;
    }
    slideAnimatingRef.current = true;
    slideVirtualDateRef.current = targetDate;
    setSlideTransitionOn(true);
    setSlideOffset(daySlideCommitOffset(dir, slotWidth));
    slideTimerRef.current = window.setTimeout(() => {
      slideTimerRef.current = null;
      finishSlideCommit(targetDate, dir);
    }, duration + 16);
  }

  function goAdjacentDay(dir: DaySlideDir) {
    if (!selectedDate && !slideVirtualDateRef.current) return;
    // 애니메이션 중(또는 다음 큐 단계를 기다리는 프레임 사이) 빠른 연속 입력은 큐에 쌓아 순서대로 넘긴다
    if (slideAnimatingRef.current || slideQueuedRef.current) {
      if (slideQueueRef.current.length < 12) slideQueueRef.current.push(dir);
      return;
    }
    slideVirtualDateRef.current = slideVirtualDateRef.current ?? selectedDate;
    startSlideStep(dir);
  }

  function closeDaySheet() {
    resetSlideState(null);
    setSelectedDate(null);
  }

  // 바텀시트 열림: 배경 스크롤 잠금 + ESC 닫기 + 좌우 화살표(전날/다음 날) 이동
  useEffect(() => {
    if (!selectedDate) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        sheetKeyActionRef.current("Escape");
        return;
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      // 자세 가이드 모달이 위에 떠 있으면 날짜 넘김은 잠시 멈춘다
      if (document.querySelector('[data-testid="pose-guide-overlay"]')) return;
      e.preventDefault();
      sheetKeyActionRef.current(e.key === "ArrowRight" ? "ArrowRight" : "ArrowLeft");
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [selectedDate]);

  // 최신 상태(선택 날짜·플랜 날짜 목록)를 보는 키보드 동작을 매 렌더마다 갱신
  useEffect(() => {
    sheetKeyActionRef.current = (key) => {
      if (key === "Escape") {
        closeDaySheet();
        return;
      }
      goAdjacentDay(key === "ArrowRight" ? 1 : -1);
    };
  });

  // 날짜 상세 시트 좌우 스와이프 — 카드 트랙이 손가락을 실시간으로 따라오고(drag follow) 떼면 임계치/플릭으로 넘김
  function onSheetPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    // 새 포인터 다운 = 새 제스처 — 직전 스와이프가 남긴 클릭 차단을 해제한다
    // (스와이프 직후 곧바로 ✕ 닫기 등을 눌러도 막히지 않게)
    sheetSuppressClick.current = false;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (slideAnimatingRef.current) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [data-no-swipe="1"]')) return;
    // 자세 가이드 모달이 위에 떠 있으면 시트 넘김은 양보한다 (모달 카드 넘김과 충돌 방지)
    if (target?.closest('[data-testid="pose-guide-overlay"]')) return;
    let el: HTMLElement | null = target;
    while (el && el !== e.currentTarget) {
      const ox = window.getComputedStyle(el).overflowX;
      if ((ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 2) return;
      el = el.parentElement;
    }
    sheetDrag.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      locked: null,
      dx: 0,
      rawDx: 0,
      samples: [{ t: performance.now(), x: e.clientX }],
    };
  }

  function onSheetPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = sheetDrag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.locked) {
      // 가로가 세로보다 뚜렷할 때만 카드 드래그로 잠금 — 세로 스크롤은 그대로 양보
      const axis = lockDaySlideAxis(dx, dy);
      if (!axis) return;
      d.locked = axis;
      if (axis === "x") {
        setSheetDragging(true);
        setSlideTransitionOn(false);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* 포인터 캡처 미지원 환경 무시 */
        }
      }
    }
    if (d.locked !== "x") return;
    const now = performance.now();
    d.samples.push({ t: now, x: e.clientX });
    if (d.samples.length > 16) d.samples = d.samples.slice(-16);
    d.rawDx = dx;
    const offset = daySlideDragOffset(dx, { hasPrev: Boolean(prevPlanDay), hasNext: Boolean(nextPlanDay) });
    d.dx = offset;
    setSlideOffset(offset);
  }

  function endSheetDrag(e: ReactPointerEvent<HTMLDivElement>) {
    const d = sheetDrag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    sheetDrag.current = null;
    setSheetDragging(false);
    if (d.locked !== "x") return;
    if (Math.abs(d.rawDx) > 10) {
      // 스와이프 직후 카드 안 버튼 클릭으로 오인되지 않게 잠시 클릭을 막는다
      sheetSuppressClick.current = true;
      window.setTimeout(() => {
        sheetSuppressClick.current = false;
      }, 80);
    }
    const slotWidth = measureSlideSlotWidth();
    const velocity = daySlideVelocity(d.samples);
    const swipe = resolveDaySlideSwipe({
      dx: d.rawDx,
      velocity,
      slotWidth,
      hasPrev: Boolean(prevPlanDay),
      hasNext: Boolean(nextPlanDay),
    });
    const duration = daySlideDurationMs(prefersReducedMotion());
    if (!swipe) {
      // 임계치 미달 — 카드를 제자리로 부드럽게 되돌린다
      setSlideTransitionOn(duration > 0);
      setSlideOffset(0);
      return;
    }
    const targetDate = selectedDate ? adjacentDaySlideDate(allPlanDays, selectedDate, swipe.dir) : null;
    if (!targetDate) {
      setSlideTransitionOn(duration > 0);
      setSlideOffset(0);
      return;
    }
    setSheetDir(swipe.dir);
    if (duration <= 0 || slotWidth <= 0) {
      finishSlideCommit(targetDate, swipe.dir);
      return;
    }
    slideAnimatingRef.current = true;
    slideVirtualDateRef.current = targetDate;
    setSlideTransitionOn(true);
    setSlideOffset(daySlideCommitOffset(swipe.dir, slotWidth));
    slideTimerRef.current = window.setTimeout(() => {
      slideTimerRef.current = null;
      finishSlideCommit(targetDate, swipe.dir);
    }, duration + 16);
  }
  const selectedWeek = selectedDate ? findPlanWeek(effectivePlan, selectedDate) : null;
  const selectedDone = selectedDate ? completedSet.has(selectedDate) : false;
  const firstPhase = plan.plan.weeks[0]?.phase ?? null;
  const todayStrength = strengthByDate.byDate.get(today)?.dayPlan ?? null;
  const todayAnkleSession = ankleSessionForDate(today);
  const todayRoutineBase = todayStrength?.routine ?? null;
  const todayOffNotice = todayStrength && !todayStrength.routine ? todayStrength.offNotice : null;
  const weekStrengthPlan = strengthByDate.weekPlanByIndex.get(week.index) ?? null;
  // 보강운동 불러오기 — 기본 추천 루틴 뒤에 그 날 추가한 운동을 붙인다 (중복은 자동 제외)
  const todayPhaseGroup: StrengthPhaseGroup = phaseGroupForPhase(todayWeek?.phase ?? firstPhase);
  const todayRoutine = applyImportedExercises(todayRoutineBase, today, importsByDate[today], todayPhaseGroup);

  // 날짜 상세 시트 카드 1장의 데이터 — 가운데(현재) 카드와 양옆에 비치는 이웃 카드가 같은 함수를 쓴다
  function daySheetCardModel(dateKey: string) {
    const cardDay = findPlanDay(effectivePlan, dateKey);
    if (!cardDay) return null;
    const cardWeek = findPlanWeek(effectivePlan, dateKey);
    const strengthDay = strengthByDate.byDate.get(dateKey)?.dayPlan ?? null;
    const routineBase = strengthDay?.routine ?? null;
    const phaseGroup: StrengthPhaseGroup = phaseGroupForPhase(cardWeek?.phase ?? firstPhase);
    return {
      dateKey,
      day: cardDay,
      week: cardWeek,
      strengthDay,
      ankleSession: ankleSessionForDate(dateKey),
      offNotice: strengthDay && !strengthDay.routine ? strengthDay.offNotice : null,
      routine: applyImportedExercises(routineBase, dateKey, importsByDate[dateKey], phaseGroup),
      doneKeys: doneKeysByDate.get(dateKey) ?? new Set<string>(),
      comparison: comparePlanVsActual(cardDay, actualsByDate[dateKey] ?? null),
      crossTraining: crossTrainingByDate.get(dateKey) ?? null,
    };
  }
  const importPickerBaseIds = useMemo(() => {
    if (!importPickerDate) return [];
    const base = strengthByDate.byDate.get(importPickerDate)?.dayPlan.routine?.exercises ?? [];
    const ids = base.map((e) => e.exerciseId).filter((v): v is string => Boolean(v));
    return Array.from(new Set([...ids, ...(importsByDate[importPickerDate] ?? [])]));
  }, [importPickerDate, strengthByDate, importsByDate]);
  const todayDoneKeys = doneKeysByDate.get(today) ?? new Set<string>();

  // 전날 실제 기록 (오늘 매칭용)
  const todayActual = actualsByDate[today] ?? null;
  const todayComparison = todayDay ? comparePlanVsActual(todayDay, todayActual) : null;

  // 스포츠영양학 기반 오늘의 영양 팁 (세션 타입별 1줄 + 펼치기)
  const [nutritionOpen, setNutritionOpen] = useState(false);
  const todayNutritionTip = todayDay ? nutritionTipForDay(todayDay, todayWeek?.phase ?? plan.plan.weeks[0]?.phase ?? null) : null;
  // 엘리트 코칭 엔진 1단계 — 「러닝+근력·보강운동」 또는 기록형·엘리트 배정 회원에게만 실행 1줄
  //  (공식·근거는 총관리자 화면에만 두고, 회원 화면에는 실행만 보여 준다)
  const todayEliteNutrition = (() => {
    if (!todayDay) return null;
    const tier = resolveWeightTier(plan.plan.weight?.tier ?? plan.plan.input?.weightTier ?? null);
    if (!isEliteNutritionEligible({ strengthIncluded: plan.plan.strengthIncluded === true, weightTier: tier })) return null;
    const totalWeeks = plan.totalWeeks || plan.plan.weeksCount;
    const weekIndex = todayWeek?.index ?? 1;
    const trainingPhase = trainingPhaseForWeek({
      phase: todayWeek?.phase ?? plan.plan.weeks[0]?.phase ?? "base",
      weekIndex,
      totalWeeks,
    });
    return eliteNutritionForDay({
      weightTier: tier,
      currentWeightKg: plan.plan.weight.currentKg,
      targetWeightKg: plan.plan.weight.targetKg,
      gender: plan.plan.input.gender,
      weeks: Math.max(0, totalWeeks - weekIndex),
      dayType: nutritionDayTypeForKind(todayDay.kind, todayDay.isRace),
      trainingPhase,
    });
  })();

  async function toggleDate(dateKey: string) {
    if (savingDate) return;
    const prev = completedDates;
    const wasDone = prev.includes(dateKey);
    const optimistic = wasDone ? prev.filter((d) => d !== dateKey) : [...prev, dateKey].sort();
    setCompletedDates(optimistic);
    setSavingDate(dateKey);
    setError(null);
    try {
      const res = await fetch("/api/training-plans/me/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: dateKey }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        completedDates?: string[];
      };
      if (!res.ok || data.ok !== true) throw new Error(data.error || t.checkSaveError);
      if (Array.isArray(data.completedDates)) setCompletedDates(data.completedDates);
      // 상단 헤더 「오늘의 훈련」 아이콘 상태를 서버 기준으로 다시 맞춘다(읽음 처리 후이므로 불은 OFF 유지 —
      // 완료 체크/해제는 last_notified_at 을 건드리지 않는다)
      window.dispatchEvent(new Event(PLAN_NAV_STATE_EVENT));
    } catch (err) {
      setCompletedDates(prev);
      setError(err instanceof Error ? err.message : t.checkSaveError);
    } finally {
      setSavingDate(null);
    }
  }

  function openDay(dateKey: string) {
    resetSlideState(dateKey);
    setSelectedDate(dateKey);
  }

  const todayConditionRecord = conditionRecords[today] ?? null;
  const conditionSaveLabel = conditionSavedAt || todayConditionRecord ? t.conditionSaved : t.conditionAutoSaveIdle;
  const conditionSummary = conditionOverview.summary;
  const conditionAdjustment = conditionSummary?.hasData ? conditionSummary.adjustment : null;
  const targetWeekObj =
    conditionOverview.targetWeekIndex != null
      ? effectivePlan.weeks.find((w) => w.index === conditionOverview.targetWeekIndex) ?? null
      : null;
  const conditionApplied = Boolean(targetWeekObj?.conditionAdjusted);
  const conditionScoreTitleText = conditionOverview.isPreStart
    ? t.conditionScoreTitlePre
    : formatMessage(t.conditionScoreTitle, { week: conditionOverview.currentWeekIndex ?? currentWeekNumber });
  const conditionNextLabel = conditionOverview.isPreStart
    ? formatMessage(t.conditionFirstWeekLabel, { week: conditionOverview.targetWeekIndex ?? 1 })
    : conditionOverview.targetWeekIndex != null
      ? formatMessage(t.conditionNextWeekLabel, { week: conditionOverview.targetWeekIndex })
      : t.conditionLastWeek;
  const crossTrainingPrimary =
    crossTrainingByDate.get(today) ??
    crossTrainingSessions.find((s) => s.date >= today) ??
    crossTrainingSessions[0] ??
    null;
  const crossTrainingOtherDates = crossTrainingPrimary
    ? crossTrainingSessions.filter((s) => s.date !== crossTrainingPrimary.date).map((s) => compactDate(s.date))
    : [];
  const heroSubline = (() => {
    const dayText = (d: PlannerDay) => {
      if (d.kind === "rest") return d.kindLabel;
      return d.title.startsWith(d.kindLabel) ? d.title : `${d.kindLabel} · ${d.title}`;
    };
    // 390px 에서 「이지런 11km + / 스트라이드」처럼 어색하게 끊기지 않도록
    // 머리말(날짜·상태)과 훈련 한 줄을 각각 한 줄씩 깔끔하게 나눠 보여 준다.
    const twoLine = (lead: string, detail: string) => (
      <>
        <span className="block truncate">{lead}</span>
        <span className="mt-0.5 block truncate">{detail}</span>
      </>
    );
    if (plan.phase === "upcoming" && firstDay) {
      return twoLine(
        `📋 ${formatMessage(t.firstPreview, { date: formatPlanDateLabel(firstDay.date, locale) })}`,
        dayText(firstDay),
      );
    }
    if (todayDay) {
      return twoLine(`${t.todayTitle}${todayDone ? " · 완료 ✓" : ""}`, dayText(todayDay));
    }
    return `${t.todayTitle} · ${t.noScheduleToday}`;
  })();
  const assignedHeadline = `🎯 ${plan.title} · ${
    plan.phase === "upcoming"
      ? formatMessage(t.startDday, { dday: plan.startDdayLabel ?? "" })
      : (plan.ddayLabel ?? "")
  } · 주 ${plan.plan.input?.daysPerWeek ?? "-"}일 · ${plannerIntensityLabel(planIntensityMode, locale)}`;

  const todayDetailBlock = (
    <>
          <section
            data-testid="my-plan-today-card"
            className="rounded-xl border border-sky-100 bg-white/85 p-3"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-blue-600 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-white">
                {t.todayTitle}
              </span>
              <span className="text-[11.5px] font-bold text-slate-500">{formatPlanDateLong(today, locale)}</span>
            </div>

            {plan.phase === "upcoming" ? (
              <div className="mt-3 space-y-2" data-testid="my-plan-today-upcoming">
                <div className="grid grid-cols-2 gap-2" data-testid="my-plan-upcoming-dates">
                  <div className="min-w-0 rounded-xl border border-sky-100 bg-sky-50/70 px-2.5 py-2">
                    <p className="text-[10px] leading-none font-bold text-slate-500">{t.upcomingStartLabel}</p>
                    <p className="mt-1 text-[12px] leading-tight font-extrabold whitespace-nowrap text-slate-900 tabular-nums">
                      {formatPlanDateLabel(plan.startDate, locale)}
                    </p>
                    <span
                      data-testid="my-plan-upcoming-start-dday"
                      className="mt-1.5 inline-flex rounded-full bg-blue-600 px-2 py-0.5 text-[10px] leading-none font-extrabold text-white tabular-nums"
                    >
                      {plan.startDdayLabel ?? ""}
                    </span>
                  </div>
                  <div className="min-w-0 rounded-xl border border-sky-100 bg-sky-50/70 px-2.5 py-2">
                    <p className="text-[10px] leading-none font-bold text-slate-500">{t.upcomingRaceLabel}</p>
                    <p className="mt-1 text-[12px] leading-tight font-extrabold whitespace-nowrap text-slate-900 tabular-nums">
                      {formatPlanDateLabel(plan.raceDate, locale)}
                    </p>
                    <span
                      data-testid="my-plan-upcoming-race-dday"
                      className="mt-1.5 inline-flex rounded-full border border-sky-200 bg-white px-2 py-0.5 text-[10px] leading-none font-extrabold text-sky-700 tabular-nums"
                    >
                      {plan.ddayLabel ?? ""}
                    </span>
                  </div>
                </div>
                {firstDay ? (
                  <div className="rounded-xl border border-sky-100 bg-white px-3 py-2.5">
                    <p className="text-[10.5px] font-bold text-slate-400">{formatMessage(t.firstPreview, { date: formatPlanDateLabel(firstDay.date, locale) })}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10.5px] leading-none font-bold ${planKindStyle(firstDay.kind).chip}`}
                      >
                        {firstDay.kindLabel}
                      </span>
                      <span className="text-[13px] font-extrabold break-keep text-slate-900">{firstDay.title}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <MetricChip tone="slate">📏 {formatPlanKm(firstDay.distanceKm)}</MetricChip>
                      {firstDay.paceText ? <MetricChip>{formatMessage(t.paceChip, { pace: firstDay.paceText })}</MetricChip> : null}
                    </div>
                  </div>
                ) : null}
                <p className="text-[11.5px] leading-relaxed text-slate-500">
                  {t.upcomingNote}
                </p>
              </div>
            ) : todayDay ? (
              <div className="mt-3" data-testid="my-plan-today-detail">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] leading-none font-bold ${planKindStyle(todayDay.kind).chip}`}
                  >
                    {todayDay.kindLabel}
                  </span>
                  {todayDay.isKey && !todayDay.isRace ? (
                    <span className="rounded-full bg-sky-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">{t.point}</span>
                  ) : null}
                  {todayDay.isRace ? (
                    <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">RACE DAY</span>
                  ) : null}
                </div>
                <h2 className="mt-1.5 text-[17px] leading-snug font-extrabold break-keep text-slate-900 sm:text-lg">
                  {todayDay.title}
                </h2>

                {todayDay.main.length > 0 ? (
                  <ul className="mt-2 space-y-1 text-[12.5px] leading-relaxed text-slate-700">
                    {todayDay.main.map((line, i) => (
                      <li key={i} className="flex gap-1.5">
                        <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-sky-400" />
                        <span className="min-w-0 break-keep">{line}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}

                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {todayDay.kind !== "rest" ? (
                    <MetricChip tone="slate">
                      📏 {formatPlanKm(todayDay.distanceKm)}
                      {todayDay.durationMin ? ` · ⏱ ${formatPlanDurationLabel(todayDay.durationMin, locale)}` : ""}
                    </MetricChip>
                  ) : null}
                  {todayDay.paceText ? <MetricChip>{formatMessage(t.paceChip, { pace: todayDay.paceText })}</MetricChip> : null}
                  {todayDay.hrText ? <MetricChip tone="rose">{formatMessage(t.hrChip, { hr: todayDay.hrText })}</MetricChip> : null}
                </div>

                {/* 계획 vs 실제 — 오늘 실제 기록(crew_mileage_logs 읽기 전용 조인)이 있으면 매칭 배지 */}
                {todayComparison ? (
                  <div
                    data-testid="my-plan-today-actual"
                    className="mt-2.5 rounded-xl border border-blue-200 bg-white px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] leading-none font-extrabold text-white">
                        {t.actualBadge}
                      </span>
                      <span
                        data-testid="my-plan-today-actual-line"
                        className="text-[12.5px] leading-snug font-extrabold break-keep text-blue-900 tabular-nums"
                      >
                        {formatPlanActualLine(todayComparison)}
                      </span>
                    </div>
                    <p className="mt-1 text-[10.5px] leading-snug font-semibold text-slate-500 tabular-nums">
                      {[
                        formatDurationKorean(todayComparison.durationSec),
                        formatPacePerKm(todayComparison.avgPaceSecPerKm),
                        todayComparison.runCount > 1 ? formatMessage(t.summedRuns, { n: todayComparison.runCount }) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                ) : null}

                {todayDay.note ? (
                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-500">※ {todayDay.note}</p>
                ) : null}

                {/* 통합 근력·보강 섹션 — 완료 체크 버튼 위에 한 번만 (중복 제거 · 참고 웨이트 가이드는 카드 안 1줄 접기)
                    070 — 「러닝만」 배정 회원에게는 이 블록 자체를 숨긴다 */}
                {showStrength ? (
                <div className="mt-3" data-testid="my-plan-strength-section">
                  {todayRoutine ? (
                    <StrengthRoutineCard
                      routine={todayRoutine}
                      doneKeys={todayDoneKeys}
                      onToggleExercise={(key) => toggleStrengthDone(today, key)}
                      coachMemo={todayStrength?.hasStrength ? todayDay.strength : null}
                      soreParts={sorePartsByDate[today] ?? []}
                      onToggleSorePart={(key) => toggleSorePart(today, key)}
                      onClearSoreParts={() => clearSoreParts(today)}
                      onRemoveExercise={(ex) => {
                        if (ex.exerciseId) removeImported(today, ex.exerciseId);
                      }}
                      guideOverrides={guideOverrides}
                      onGuideOverrideChange={handleGuideOverrideChange}
                      motionOverrides={motionOverrides}
                      onMotionOverrideChange={handleMotionOverrideChange}
                      canEditGuide={isAdmin}
                    />
                  ) : todayOffNotice ? (
                    <div
                      data-testid="my-plan-strength-off"
                      className="rounded-2xl border border-slate-200 bg-white/85 px-3 py-2.5"
                    >
                      <div className="flex items-start gap-2">
                        <span
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500"
                          aria-hidden="true"
                        >
                          <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                            <path
                              d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </span>
                        <div className="min-w-0 flex-1">
                          <p
                            data-testid="my-plan-strength-off-title"
                            className="text-[12px] leading-snug font-extrabold text-slate-700"
                          >
                            {todayOffNotice.title}
                          </p>
                          <p
                            data-testid="my-plan-strength-off-detail"
                            className="mt-0.5 text-[10.5px] leading-snug font-semibold break-keep text-slate-500"
                          >
                            {todayOffNotice.detail}
                          </p>
                          {todayOffNotice.optional ? (
                            <span className="mt-1.5 inline-flex items-center rounded-full bg-sky-50 px-2 py-0.5 text-[10px] leading-none font-bold text-sky-700">
                              {todayOffNotice.optional}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ) : null}
                  {todayAnkleSession ? (
                    <AnkleStiffnessCard session={todayAnkleSession} testIdPrefix="my-plan-today-ankle-routine" />
                  ) : null}
                  <div data-testid="my-plan-today-import">
                    <button
                      type="button"
                      data-testid="my-plan-today-import-btn"
                      onClick={() => openImportPicker(today)}
                      className="mt-2 flex h-10 w-full items-center justify-center gap-1 rounded-xl border border-blue-200 bg-blue-50/80 px-3 text-[12.5px] font-extrabold text-blue-700 transition hover:bg-blue-100"
                    >
                      {t.importStrength}
                      {(importsByDate[today] ?? []).length > 0 ? (
                        <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold text-white tabular-nums">
                          {formatMessage(t.importCount, { n: (importsByDate[today] ?? []).length })}
                        </span>
                      ) : null}
                    </button>
                  </div>
                </div>
                ) : null}

                <div className="mt-3.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="my-plan-today-check"
                    aria-pressed={todayDone}
                    disabled={savingDate === today}
                    onClick={() => toggleDate(today)}
                    className={
                      "inline-flex h-11 w-full items-center justify-center rounded-xl px-4 text-[13.5px] font-extrabold transition active:scale-95 disabled:opacity-60 sm:w-auto"
                      + (todayDone
                        ? " border border-emerald-300 bg-emerald-50 text-emerald-700"
                        : " bg-blue-600 text-white shadow-[0_10px_22px_-12px_rgba(37,99,235,0.9)] hover:bg-blue-700")
                    }
                  >
                    {savingDate === today ? t.saving : todayDone ? t.todayDoneLabel : t.todayCheckLabel}
                  </button>
                </div>

                {/* 스포츠영양학 기반 오늘의 영양 팁 — 1줄 요약 + 펼치기 근거 */}
                {todayNutritionTip ? (
                  <div
                    data-testid="my-plan-nutrition-tip"
                    className="mt-3 rounded-2xl border border-emerald-100 bg-emerald-50/50 px-3 py-2"
                  >
                    <button
                      type="button"
                      data-testid="my-plan-nutrition-toggle"
                      aria-expanded={nutritionOpen}
                      onClick={() => setNutritionOpen((v) => !v)}
                      className="flex w-full items-start gap-2 text-left"
                    >
                      <span className="mt-0.5 text-[15px] leading-none" aria-hidden="true">
                        🥗
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10.5px] leading-none font-extrabold text-emerald-700">{t.nutritionTip}</span>
                          <span className="text-[10px] leading-none font-bold text-emerald-600/80">
                            {todayNutritionTip.title}
                          </span>
                        </span>
                        <span className="mt-1 block text-[11px] leading-snug font-semibold break-keep text-slate-700">
                          {todayNutritionTip.headline}
                        </span>
                      </span>
                      <span className="shrink-0 rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[10px] font-bold text-emerald-700">
                        {nutritionOpen ? t.collapse : t.expand}
                      </span>
                    </button>
                    {todayEliteNutrition ? (
                      <p
                        data-testid="my-plan-nutrition-elite-line"
                        className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-white/80 px-2 py-1.5 text-[11px] leading-snug font-extrabold break-keep text-emerald-800 tabular-nums"
                      >
                        <span className="shrink-0" aria-hidden="true">
                          🎯
                        </span>
                        <span className="min-w-0">{todayEliteNutrition.memberOneLiner}</span>
                      </p>
                    ) : null}
                    {nutritionOpen ? (
                      <div className="mt-2 border-t border-emerald-100 pt-2" data-testid="my-plan-nutrition-details">
                        <ul className="space-y-1">
                          {todayNutritionTip.details.map((line, i) => (
                            <li key={i} className="flex gap-1.5 text-[10.5px] leading-relaxed text-slate-600">
                              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-emerald-400" />
                              <span className="min-w-0 break-keep">{line}</span>
                            </li>
                          ))}
                        </ul>
                        <p className="mt-1.5 rounded-lg bg-white/70 px-2 py-1 text-[10px] leading-relaxed font-semibold text-emerald-800">
                          ℹ️ {todayNutritionTip.note}
                        </p>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mt-2 text-[12.5px] font-semibold text-slate-600">{t.noScheduleToday}</p>
            )}
            {error ? (
              <p data-testid="my-plan-check-error" className="mt-2 text-[11.5px] font-semibold text-rose-600">
                {error}
              </p>
            ) : null}
          </section>
    </>
  );

  const assignedHeaderDetails = (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-blue-700">{t.eyebrow}</span>
        {plan.deliveryMode === "weekly" ? (
          <span data-testid="my-plan-release-badge" className="rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-sky-700 tabular-nums">
            {formatMessage(t.releaseWeekly, { released: plan.releasedUntilWeek, total: plan.totalWeeks })}
          </span>
        ) : (
          <span data-testid="my-plan-release-badge" className="rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[10.5px] leading-none font-bold text-slate-500 tabular-nums">
            {formatMessage(t.releaseFull, { total: plan.totalWeeks })}
          </span>
        )}
        <span
          data-testid="my-plan-intensity-badge"
          className={
            "rounded-full border px-2.5 py-1 text-[10.5px] leading-none font-extrabold " +
            (planIntensityMode === "very_aggressive"
              ? "border-orange-300 bg-orange-50 text-orange-800"
              : "border-sky-200 bg-white text-slate-600")
          }
        >
          {plannerIntensityBadge(planIntensityMode, locale)}
        </span>
        {planProgramTierLabel ? (
          <span data-testid="my-plan-program-tier-badge" className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-indigo-700">
            {planProgramTierLabel}
          </span>
        ) : null}
        {planSafetyBadges.map((badge, i) => (
          <span key={badge} data-testid={`my-plan-safety-badge-${i}`} className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-emerald-800">
            {badge}
          </span>
        ))}
        {!isAdmin && plan.totalWeeks > 1 ? (
          <span data-testid="my-plan-weekly-note" className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10.5px] leading-none font-bold text-sky-700">
            {t.weeklyReleaseNote}
          </span>
        ) : null}
        <span className="text-[11px] font-semibold text-slate-400">{formatMessage(t.memberName, { name: memberName })}</span>
      </div>
      <div className="flex items-start justify-between gap-2">
        <h1 className="min-w-0 text-lg leading-snug font-extrabold tracking-tight break-keep text-slate-900">{plan.title}</h1>
        <span data-testid="my-plan-dday" className="mt-0.5 shrink-0 rounded-full bg-blue-600 px-3 py-1.5 text-[12.5px] leading-none font-extrabold text-white shadow-sm">
          {plan.phase === "upcoming" ? formatMessage(t.startDday, { dday: plan.startDdayLabel ?? "" }) : plan.ddayLabel}
        </span>
      </div>
      <p className="text-[11.5px] font-semibold text-slate-500 tabular-nums">
        {formatMessage(t.dateRange, { start: formatPlanDateLabel(plan.startDate, locale), end: formatPlanDateLabel(plan.raceDate, locale), weeks: plan.weeks })}
      </p>
      {todayWeek ? (
        <p data-testid="my-plan-header-week" className="inline-flex items-center rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-sky-700">
          {formatMessage(t.weekMeta, { index: todayWeek.index, phase: todayWeek.phaseName, phaseWeek: todayWeek.phaseWeek, phaseWeeks: todayWeek.phaseWeeks })}
        </p>
      ) : null}
      <p data-testid="my-plan-basis" className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-emerald-800">
        📚 {m.planBasis.line}
      </p>
      <div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-500">
          <span data-testid="my-plan-progress-text">
            {formatMessage(t.progress, { done: progress.done, total: progress.total, percent: progress.percent })}
          </span>
          <span className="shrink-0 tabular-nums">{formatMessage(t.raceDate, { date: formatPlanDateLabel(plan.raceDate, locale) })}</span>
        </div>
        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-sky-100">
          <div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400 transition-all" style={{ width: `${progress.percent}%` }} />
        </div>
      </div>
      {planIntensityWarningText ? (
        <div data-testid="my-plan-intensity-warning" className="rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-[11.5px] leading-relaxed font-bold break-keep text-orange-800">
          ⚠️ {planIntensityWarningText}
        </div>
      ) : null}
      {planSafetyWarnings.length > 0 ? (
        <div className="space-y-1.5" data-testid="my-plan-safety-warnings">
          {planSafetyWarnings.map((w) => (
            <p key={w.code} data-testid={`my-plan-safety-warning-${w.code}`} className={plannerSafetyWarningClass(w.level)}>
              ⚠️ {w.text}
            </p>
          ))}
        </div>
      ) : null}
      {showLibraryTools ? (
        <div className="flex flex-wrap items-center gap-2" data-testid="my-plan-video-library-wrap">
          <Link href="/strength" data-testid="my-plan-video-library-link" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-blue-200 bg-white px-3 text-[12px] leading-none font-extrabold text-blue-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:bg-blue-50">
            {t.videoLibrary}
            <span className="font-bold text-slate-400 tabular-nums">{formatMessage(t.videoCount, { n: STRENGTH_VIDEO_IDS.length })}</span>
          </Link>
          <span className="text-[10.5px] leading-snug font-semibold text-slate-400">{t.videoLibraryHint}</span>
        </div>
      ) : null}
    </div>
  );

  function renderWeekRow(day: PlannerDay, index: number) {
    const style = day.isSubRace
      ? { cell: "border-sky-400 bg-sky-100 text-sky-900", chip: "border-sky-500 bg-sky-600 text-white", dot: "bg-sky-600", short: t.cellSubShort }
      : planKindStyle(day.kind);
    const completed = completedSet.has(day.date);
    const actual = actualsByDate[day.date] ?? null;
    const actualKm = actual && actual.distanceKm > 0 ? actual.distanceKm : null;
    const strength = Boolean(strengthByDate.byDate.get(day.date)?.dayPlan.hasStrength);
    const cross = crossTrainingByDate.get(day.date) ?? null;
    const dayBadge = doneBadge(day, t);
    const prevKey = index > 0 ? week.days[index - 1].date : null;
    const weekday = locale === "en" ? (WEEKDAYS_EN[index] ?? day.weekday) : (WEEKDAYS_KO[index] ?? day.weekday);
    return (
      <div key={day.date} className="flex items-stretch gap-1.5" data-testid={`plan-day-row-${day.date}`}>
        <button
          type="button"
          data-testid={`plan-day-${day.date}`}
          data-completed={completed ? "1" : "0"}
          data-strength={showStrength && strength ? "1" : "0"}
          data-actual={actualKm ? "1" : "0"}
          data-race={day.isRace ? "1" : "0"}
          data-subrace={day.isSubRace ? "1" : "0"}
          data-race-adjust={day.raceAdjust ?? undefined}
          data-cross-training={cross ? "1" : "0"}
          aria-label={
            `${formatPlanDateLabel(day.date, locale)} ${day.kindLabel} ${day.title}` +
            (day.kind !== "rest" ? ` ${formatPlanKm(day.distanceKm)}` : "") +
            (dayBadge ? ` ${dayBadge}` : "") +
            (completed ? t.a11yCompleted : "") +
            (showStrength && strength ? t.a11yStrength : "") +
            (actualKm ? formatMessage(t.a11yActual, { km: compactActualKm(actualKm) }) : "")
          }
          onClick={() => openDay(day.date)}
          className={
            "relative flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden rounded-xl border px-2.5 py-2 text-left transition hover:shadow-sm active:scale-[0.99] " +
            style.cell +
            (cross ? " !border-amber-300" : "") +
            (day.date === today ? " ring-2 ring-blue-500 ring-offset-1" : "")
          }
        >
          <span className="flex w-8 shrink-0 flex-col items-center leading-none">
            <span className="text-[9.5px] font-bold text-slate-400">{weekday}</span>
            <span className="mt-0.5 text-[15px] font-extrabold tabular-nums">{dayNumberLabel(day.date, prevKey)}</span>
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-1">
              <span className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold whitespace-nowrap ${style.chip}`}>
                {day.isRace ? t.cellMainShort : day.isSubRace ? t.cellSubRaceShort : day.kindLabel}
              </span>
              {day.isKey && !day.isRace ? (
                <span className="rounded-full bg-sky-600 px-1.5 py-0.5 text-[9px] leading-none font-bold text-white">{t.point}</span>
              ) : null}
              {day.isRace ? (
                <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[9px] leading-none font-bold text-white">RACE</span>
              ) : null}
              {cross ? (
                <span data-testid={`plan-day-cross-${day.date}`} className="inline-flex items-center gap-0.5 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold text-amber-800">
                  🚴 {t.crossTrainingRowBadge}
                </span>
              ) : null}
              {completed ? (
                <span data-testid={`plan-day-done-${day.date}`} className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 text-[8px] leading-none font-extrabold text-white">
                  ✓
                </span>
              ) : null}
              {actualKm ? (
                <span data-testid={`plan-day-actual-${day.date}`} className="h-1.5 w-1.5 rounded-full bg-blue-600" aria-hidden="true" title={formatMessage(t.titleActual, { km: compactActualKm(actualKm) })} />
              ) : null}
            </span>
            <span className="mt-1 block truncate text-[11.5px] leading-snug font-bold text-slate-800">{day.title}</span>
            {dayBadge ? <span className="mt-0.5 block truncate text-[9.5px] font-semibold text-slate-500">{dayBadge}</span> : null}
          </span>
          <span className="flex shrink-0 flex-col items-end gap-0.5 leading-none">
            <span className="text-[11px] font-extrabold tabular-nums text-slate-800">
              {cross ? `${cross.machines[0].durationMin}분` : day.isRace ? "RACE" : day.kind === "rest" ? "—" : compactKm(day.distanceKm)}
            </span>
            {cross ? (
              <span className="text-[9px] font-bold text-amber-700">대체</span>
            ) : day.durationMin ? (
              <span className="text-[9px] font-semibold text-slate-400">{formatPlanDurationLabel(day.durationMin, locale)}</span>
            ) : null}
            {showStrength && strength ? (
              <span data-testid={`plan-day-strength-${day.date}`} className="text-[8px]" aria-hidden="true" title={t.strengthPresent}>
                💪
              </span>
            ) : null}
          </span>
        </button>
        <button
          type="button"
          data-testid={`plan-quickcheck-${day.date}`}
          aria-pressed={completed}
          aria-label={`${formatPlanDateLabel(day.date, locale)} ${completed ? t.a11yCompleted.trim() : t.todayCheckLabel}`}
          disabled={savingDate === day.date}
          onClick={() => void toggleDate(day.date)}
          className={
            "flex w-9 shrink-0 items-center justify-center rounded-xl border text-[13px] font-extrabold transition active:scale-95 disabled:opacity-60 " +
            (completed ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-sky-200 bg-white text-slate-300 hover:text-sky-600")
          }
        >
          {completed ? "✓" : "○"}
        </button>
      </div>
    );
  }

  const weekSlideContent = (
    <div className="rounded-2xl border border-sky-100 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.05)]" data-testid="my-plan-week-view">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          data-testid="my-plan-week-prev"
          aria-label={t.prevWeekAria}
          disabled={week.index <= effectivePlan.weeks[0].index}
          onClick={() => {
            setWeekLockNotice(null);
            setWeekIndex(Math.max(effectivePlan.weeks[0].index, week.index - 1));
          }}
          className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
        >
          {t.prevWeek}
        </button>
        <div className="min-w-0 text-center">
          <p className="truncate text-[13px] font-extrabold text-slate-900">
            {formatMessage(t.weekTitle, { index: week.index, theme: week.theme })}
          </p>
          <p className="truncate text-[10.5px] font-semibold text-slate-500 tabular-nums">
            {compactDate(week.startDate)}~{compactDate(week.endDate)} · {formatPlanKm(week.totalKm)}
            {week.isDeload ? t.deload : ""}
          </p>
        </div>
        {nextWeekLocked ? (
          <button
            type="button"
            data-testid="my-plan-week-next"
            data-locked="1"
            aria-label={t.nextWeekLockedAria}
            title={t.nextWeekLockedTitle}
            onClick={() => setWeekLockNotice(formatMessage(t.nextWeekLockedNotice, { when: nextReleaseLabel ?? t.saturdayEvening }))}
            className="h-8 shrink-0 rounded-lg border border-sky-100 bg-sky-50/70 px-1.5 text-[10px] font-extrabold whitespace-nowrap text-sky-600/90 tabular-nums"
          >
            {t.nextWeekLockedBtn}
          </button>
        ) : (
          <button
            type="button"
            data-testid="my-plan-week-next"
            aria-label={t.nextWeekAria}
            disabled={!hasNextVisibleWeek}
            onClick={() => {
              setWeekLockNotice(null);
              setWeekIndex(Math.min(lastReleasedWeekIndex, week.index + 1));
            }}
            className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
          >
            {t.nextWeek}
          </button>
        )}
      </div>

      {week.days.some((d) => d.isSubRace) || week.days.some((d) => d.isRace) ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5" data-testid="my-plan-week-race-badges">
          {week.days.some((d) => d.isSubRace) ? (
            <>
              <span data-testid="week-subrace-badge" className="inline-flex items-center rounded-full border border-sky-500 bg-sky-600 px-2 py-0.5 text-[10px] leading-none font-extrabold text-white">
                {t.subRaceBadge}
              </span>
              {week.days.some((d) => d.raceAdjust === "mini_taper") ? (
                <span data-testid="week-minitaper-badge" className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] leading-none font-bold text-sky-700">
                  {t.miniTaperBadge}
                </span>
              ) : null}
            </>
          ) : null}
          {week.days.some((d) => d.isRace) ? (
            <span data-testid="week-mainrace-badge" className="inline-flex items-center rounded-full border border-red-600 bg-red-600 px-2 py-0.5 text-[10px] leading-none font-extrabold text-white">
              {t.mainRaceBadge}
            </span>
          ) : null}
        </div>
      ) : null}

      {week.coachNote ? (
        <div data-testid="my-plan-coach-note" className="mt-2.5 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2">
          <p className="text-[11px] font-extrabold text-blue-700">{formatMessage(t.coachMemo, { week: week.index })}</p>
          <p className="mt-0.5 text-[12px] leading-relaxed font-semibold break-keep text-slate-800">{week.coachNote}</p>
        </div>
      ) : null}

      {weekLockNotice ? (
        <p data-testid="my-plan-week-lock-notice" className="mt-2 rounded-xl border border-sky-100 bg-sky-50 px-3 py-2 text-[11px] leading-snug font-bold break-keep text-sky-800">
          🔒 {weekLockNotice}
        </p>
      ) : null}

      {showStrength && weekStrengthPlan ? (
        <p data-testid="my-plan-week-why" className="mt-2 rounded-xl border border-sky-100 bg-sky-50/70 px-2.5 py-1.5 text-[10.5px] leading-snug font-semibold break-keep text-slate-600">
          🧪 {weekStrengthPlan.whyLine}
        </p>
      ) : null}

      {week.conditionAdjusted && week.conditionAdjustmentLabel ? (
        <p data-testid="my-plan-week-condition-note" className="mt-2 rounded-xl border border-blue-200 bg-blue-50/70 px-2.5 py-1.5 text-[10.5px] leading-snug font-extrabold text-blue-800">
          {formatMessage(t.conditionAutoAppliedNote, { label: week.conditionAdjustmentLabel })}
        </p>
      ) : null}

      <div className="mt-2 space-y-1.5" data-testid="my-plan-week-grid">
        {week.days.map((day, i) => renderWeekRow(day, i))}
      </div>
      <p className="mt-2 rounded-xl bg-sky-50 px-3 py-2 text-[11.5px] leading-relaxed text-slate-600">{week.focus}</p>

      <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] font-semibold text-slate-500">
        {(["easy", "tempo", "threshold", "interval", "long", "race", "rest"] as const).map((k) => (
          <span key={k} className="inline-flex items-center gap-1">
            <span className={`h-2 w-2 rounded-full ${planKindStyle(k).dot}`} />
            {t.kindShort[k]}
          </span>
        ))}
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-sky-500" />
          {t.point}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="flex h-3 w-3 items-center justify-center rounded-full bg-emerald-500 text-[7px] leading-none font-extrabold text-white">✓</span>
          {t.legendDone}
        </span>
        {showStrength ? <span className="inline-flex items-center gap-1">{t.legendStrength}</span> : null}
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
          {t.actualBadge}
        </span>
      </div>
      <p className="mt-2 text-[10.5px] leading-relaxed text-slate-400">
        {showStrength ? t.calendarHintStrength : t.calendarHint}
      </p>

      {plan.nextLockedWeek ? (
        <section data-testid="my-plan-locked-next" className="mt-3 rounded-2xl border border-dashed border-sky-300 bg-sky-50/50 px-4 py-4 text-center">
          <span className="text-[24px]" aria-hidden="true">🔒</span>
          {isAdmin ? (
            <>
              <p className="mt-1 text-[13px] leading-snug font-extrabold break-keep text-slate-800">
                {formatMessage(t.lockedAdminTitle, { week: plan.nextLockedWeek })}
              </p>
              <p className="mt-1 text-[11px] font-semibold text-slate-500 tabular-nums">
                {formatMessage(t.lockedAdminDetail, { released: plan.releasedUntilWeek, remaining: plan.lockedWeeksCount })}
              </p>
            </>
          ) : (
            <>
              <p data-testid="my-plan-locked-next-title" className="mt-1 text-[13px] leading-snug font-extrabold break-keep text-slate-800">
                {formatMessage(t.lockedTitle, { week: plan.nextLockedWeek })}
              </p>
              <p data-testid="my-plan-locked-next-detail" className="mt-1 text-[11px] font-semibold text-slate-500 tabular-nums">
                {nextReleaseLabel ? formatMessage(t.lockedDetailPrefix, { when: nextReleaseLabel }) : t.lockedDetailPrefixFallback}
                {formatMessage(t.lockedDetailRest, { released: plan.releasedUntilWeek, remaining: plan.lockedWeeksCount })}
              </p>
            </>
          )}
        </section>
      ) : null}
    </div>
  );

  const monthSlideContent = isAdmin ? (
    <div className="rounded-2xl border border-sky-100 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.05)]" data-testid="my-plan-month-view">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          data-testid="my-plan-month-prev"
          aria-label={t.prevMonthAria}
          disabled={monthIdx <= 0}
          onClick={() => setMonthKey(monthKeys[Math.max(0, monthIdx - 1)] ?? monthKey)}
          className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
        >
          {t.prevMonth}
        </button>
        <p className="text-[13px] font-extrabold text-slate-900 tabular-nums">
          {locale === "en"
            ? formatMessage(t.monthTitle, { year: monthKey.slice(0, 4), month: monthKey.slice(5, 7).replace(/^0/, "") })
            : formatMessage(t.monthTitle, { year: Number(monthKey.slice(0, 4)), month: Number(monthKey.slice(5, 7)) })}
        </p>
        <button
          type="button"
          data-testid="my-plan-month-next"
          aria-label={t.nextMonthAria}
          disabled={monthIdx < 0 || monthIdx >= monthKeys.length - 1}
          onClick={() => setMonthKey(monthKeys[Math.min(monthKeys.length - 1, monthIdx + 1)] ?? monthKey)}
          className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
        >
          {t.nextMonth}
        </button>
      </div>
      <div className="mt-2 grid grid-cols-7 gap-1">
        {WEEKDAYS_KO.map((w, wi) => (
          <p key={w} className="text-center text-[9.5px] font-bold text-slate-400">
            {locale === "en" ? WEEKDAYS_EN[wi] : w}
          </p>
        ))}
      </div>
      <div className="mt-1 space-y-1" data-testid="my-plan-month-grid">
        {monthGrid.map((cells, ri) => (
          <div key={ri} className="grid grid-cols-7 gap-1">
            {cells.map((cell) =>
              cell.inMonth && cell.day ? (
                <CalendarDayCell
                  key={cell.dateKey}
                  day={cell.day}
                  dateLabel={dayNumberLabel(cell.dateKey, null)}
                  compact
                  isToday={cell.dateKey === today}
                  completed={completedSet.has(cell.dateKey)}
                  hasStrength={Boolean(strengthByDate.byDate.get(cell.dateKey)?.dayPlan.hasStrength)}
                  actual={actualsByDate[cell.dateKey] ?? null}
                  onOpen={openDay}
                />
              ) : cell.inMonth ? (
                <div key={cell.dateKey} className="flex min-h-[54px] items-start justify-start rounded-lg border border-slate-100 bg-slate-50/40 px-1 py-1 text-[9.5px] font-bold text-slate-300">
                  {cell.dayOfMonth}
                </div>
              ) : (
                <div key={cell.dateKey} className="min-h-[54px] rounded-lg bg-slate-50/30" aria-hidden="true" />
              ),
            )}
          </div>
        ))}
      </div>
    </div>
  ) : (
    <div data-testid="my-plan-month-locked" className="rounded-2xl border border-dashed border-sky-300 bg-sky-50/50 px-4 py-9 text-center">
      <span className="text-[26px]" aria-hidden="true">🔒</span>
      <p className="mt-1.5 text-[13px] leading-snug font-extrabold break-keep text-slate-800">{t.monthLockedTitle}</p>
      <p className="mt-1 text-[11.5px] leading-relaxed font-semibold break-keep text-slate-500">{t.monthLockedDetail}</p>
    </div>
  );

  const guideSlideContent = isSelfPlan ? (
    <SelfPaceGuide plan={effectivePlan} />
  ) : (
    <section data-testid="my-plan-guide" className="min-w-0 rounded-2xl border border-sky-100 bg-gradient-to-b from-sky-50 via-white to-sky-50/70 p-3 sm:p-4">
      <div className="mb-3 px-1">
        <h2 className="text-[14px] font-extrabold text-slate-900">{t.guideTitle}</h2>
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">{t.guideDesc}</p>
      </div>
      <PlannerOverview
        plan={effectivePlan}
        totalPeriod={{ startDate: plan.startDate, endDate: plan.raceDate, weeksCount: plan.weeks }}
        blindStrength={!isAdmin}
      />
    </section>
  );

  return (
    <div className="min-w-0 space-y-4" data-testid="my-plan-view">
      {/* ① 상단 통합 컴팩트 카드 — 기본 접힘(핵심 1~2줄), [펼치기] 로 강도·로드맵·오늘의 훈련 */}
      {!isSelfPlan ? (
        <PlanCollapsibleHero
          rootTestId="my-plan-header"
          lineTestId="my-plan-hero-line"
          headline={assignedHeadline}
          subline={heroSubline}
          expandLabel={t.expand}
          collapseLabel={t.collapse}
          defaultExpanded={initialHeroExpanded}
        >
          {assignedHeaderDetails}
          <RaceRoadmapBar setup={plan.raceSetup} today={today} embedded />
          <MyPlanRaceSetup
            key={`${plan.id}-${plan.raceSetup.updatedAt || "default"}`}
            setup={plan.raceSetup}
            today={today}
            raceOptions={raceOptions}
            summary={planIntensitySummary}
            onSaved={() => router.refresh()}
            embedded
          />
          {todayDetailBlock}
        </PlanCollapsibleHero>
      ) : (
        <SelfPlanSummaryBar
          plan={plan}
          onChanged={() => router.refresh()}
          todaySummary={heroSubline}
          defaultExpanded={initialHeroExpanded}
        >
          <RaceRoadmapBar setup={plan.raceSetup} today={today} embedded />
          {todayDetailBlock}
        </SelfPlanSummaryBar>
      )}

      {/* ② 훈련 달력 가로 슬라이드 — 주간(세로형) → 월간 → 페이스 가이드 */}
      <div data-testid="my-plan-schedule-wrap" className="space-y-3">
        <div className="rounded-2xl border border-sky-100 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.05)]" data-testid="my-plan-schedule">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[13.5px] font-extrabold text-slate-900">{t.calendarTitle}</h2>
            <span className="text-[10.5px] font-bold text-slate-400 tabular-nums">
              {formatMessage(t.weekTitle, { index: week.index, theme: week.theme })}
            </span>
          </div>
          {isAdmin ? (
            <p data-testid="my-plan-admin-gate-note" className="mt-1.5 text-[10px] leading-snug font-semibold text-slate-400">
              {t.adminGateNote}
            </p>
          ) : null}
          <div className="mt-2">
            <MyPlanSlider
              dotsAria={t.slideDotsAria}
              slides={[
                { key: "week", label: t.slideWeek, content: weekSlideContent },
                { key: "month", label: t.slideMonth, content: monthSlideContent },
                { key: "guide", label: t.slideGuide, content: guideSlideContent },
              ]}
            />
          </div>
          <p className="mt-2 text-center text-[10px] font-semibold text-slate-400">{t.slideSwipeHint}</p>
        </div>
      </div>

      {/* ③ 일별 컨디션 체크 자동 저장 → 주간 점수 → 다음 주 훈련 강도·볼륨 자동 조정 */}
      <section data-testid="my-plan-condition-card" className="rounded-2xl border border-sky-100 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.05)] sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="text-[13.5px] font-extrabold text-slate-900">🩺 {t.conditionTitle}</h2>
            <span className="text-[11px] font-bold text-slate-500">{formatPlanDateLong(today, locale)}</span>
          </div>
          <span
            data-testid="condition-save-state"
            className={
              "rounded-full px-2 py-0.5 text-[10px] leading-none font-extrabold " +
              (conditionSavedAt || todayConditionRecord
                ? "bg-emerald-50 text-emerald-700"
                : "bg-sky-50 text-sky-600")
            }
          >
            {conditionSaveLabel}
          </span>
        </div>
        <div className="mt-2.5 grid grid-cols-4 gap-1.5" role="group" aria-label={t.conditionCondAria}>
          {DAILY_CONDITION_LEVEL_KEYS.map((c) => {
            const on = todayConditionRecord?.condition === c;
            return (
              <button
                key={c}
                type="button"
                data-testid={`condition-${c}`}
                aria-pressed={on}
                onClick={() => selectConditionLevel(c)}
                className={
                  "h-11 rounded-xl border text-[11.5px] font-extrabold transition active:scale-95 " +
                  (on
                    ? c === "pain"
                      ? "border-rose-400 bg-rose-50 text-rose-700 ring-2 ring-rose-200"
                      : c === "tired"
                        ? "border-amber-400 bg-amber-50 text-amber-800 ring-2 ring-amber-200"
                        : "border-blue-500 bg-blue-50 text-blue-700 ring-2 ring-blue-200"
                    : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                }
              >
                {t.condLabels[c]}
              </button>
            );
          })}
        </div>

        <div className="mt-2.5" data-testid="feedback-signals">
          <p className="text-[11px] leading-snug font-bold text-slate-600">{t.conditionSymptomsPrompt}</p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5" role="group" aria-label={t.conditionSymptomsPrompt}>
            {REDS_SIGNAL_DEFS.map((s) => {
              const on = todayConditionRecord?.symptoms.includes(s.key) ?? false;
              return (
                <button
                  key={s.key}
                  type="button"
                  data-testid={`feedback-signal-${s.key}`}
                  aria-pressed={on}
                  onClick={() => toggleConditionSymptom(s.key)}
                  className={
                    "min-h-11 rounded-xl border px-2 py-1.5 text-left transition active:scale-95 " +
                    (on ? "border-amber-400 bg-amber-50 ring-2 ring-amber-200" : "border-sky-200 bg-white hover:bg-sky-50")
                  }
                >
                  <span className={"block text-[11.5px] leading-tight font-extrabold break-keep " + (on ? "text-amber-900" : "text-slate-700")}>
                    {on ? "●" : "○"} {locale === "en" ? s.labelEn : s.label}
                  </span>
                  <span className="mt-0.5 block text-[10px] leading-tight font-semibold break-keep text-slate-400">
                    {locale === "en" ? s.hintEn : s.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-2.5" data-testid="condition-pain-areas">
          <p className="text-[11px] leading-snug font-bold text-slate-600">{t.conditionPainPrompt}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label={t.conditionPainPrompt}>
            {PAIN_AREA_KEYS.map((area) => {
              const on = todayConditionRecord?.painAreas.includes(area) ?? false;
              return (
                <button
                  key={area}
                  type="button"
                  data-testid={`condition-pain-${area}`}
                  aria-pressed={on}
                  onClick={() => toggleConditionPainArea(area)}
                  className={
                    "h-9 rounded-full border px-2.5 text-[11px] leading-none font-extrabold transition active:scale-95 " +
                    (on
                      ? area === "stress_fracture"
                        ? "border-rose-500 bg-rose-500 text-white shadow-sm"
                        : "border-sky-500 bg-sky-600 text-white shadow-sm"
                      : area === "stress_fracture"
                        ? "border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
                        : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                  }
                >
                  {t.conditionPainLabels[area]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-3 border-t border-sky-100 pt-3" data-testid="condition-week-summary">
          {conditionSummary?.hasData && conditionSummary.score != null ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h3 className="text-[12.5px] font-extrabold text-slate-900">{conditionScoreTitleText}</h3>
                  {conditionSummary.grade ? (
                    <span
                      data-testid="condition-grade"
                      className={
                        "rounded-full border px-2 py-0.5 text-[10px] leading-none font-extrabold " +
                        (conditionSummary.grade === "steady"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : conditionSummary.grade === "caution"
                            ? "border-sky-200 bg-sky-50 text-sky-700"
                            : conditionSummary.grade === "high_caution"
                              ? "border-amber-300 bg-amber-50 text-amber-800"
                              : "border-rose-300 bg-rose-50 text-rose-700")
                      }
                    >
                      {t.conditionGradeLabels[conditionSummary.grade]}
                    </span>
                  ) : null}
                </div>
                <span data-testid="condition-week-score" className="text-[17px] leading-none font-extrabold tabular-nums text-blue-700">
                  {formatMessage(t.conditionScorePoints, { score: conditionSummary.score })}
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-sky-100">
                <div
                  className={
                    "h-full rounded-full transition-all " +
                    (conditionSummary.grade === "steady"
                      ? "bg-gradient-to-r from-emerald-500 to-teal-400"
                      : conditionSummary.grade === "caution"
                        ? "bg-gradient-to-r from-blue-600 to-sky-400"
                        : conditionSummary.grade === "high_caution"
                          ? "bg-gradient-to-r from-amber-500 to-orange-400"
                          : "bg-gradient-to-r from-rose-500 to-orange-400")
                  }
                  style={{ width: `${conditionSummary.score}%` }}
                />
              </div>
              <p className="mt-1 text-[10.5px] font-semibold text-slate-500 tabular-nums">
                {formatMessage(t.conditionScoreDetail, { days: conditionSummary.recordedDays, total: conditionSummary.totalScore })}
              </p>
            </>
          ) : (
            <p data-testid="condition-no-data" className="text-[11.5px] leading-relaxed font-semibold break-keep text-slate-500">
              {t.conditionNoData}
            </p>
          )}
        </div>

        {conditionAdjustment ? (
          <div data-testid="condition-next-week-adjustment" className="mt-2.5 rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <p className="text-[11.5px] leading-snug font-extrabold text-blue-800">{conditionNextLabel}</p>
              {conditionApplied ? (
                <span data-testid="condition-applied-badge" className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] leading-none font-extrabold text-white">
                  {formatMessage(t.conditionAppliedBadge, { week: conditionOverview.targetWeekIndex ?? 1 })}
                </span>
              ) : null}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span data-testid="condition-adjust-volume" className="inline-flex items-center rounded-lg border border-sky-200 bg-white px-2 py-1 text-[11px] leading-none font-extrabold text-sky-800 tabular-nums">
                {formatMessage(t.conditionVolumeChip, { pct: conditionAdjustment.volumePct })}
              </span>
              <span data-testid="condition-adjust-intensity" className="inline-flex items-center rounded-lg border border-sky-200 bg-white px-2 py-1 text-[11px] leading-none font-extrabold text-sky-800">
                {formatMessage(t.conditionIntensityChip, { label: conditionAdjustment.intensityLabel })}
              </span>
            </div>
            <p data-testid="condition-adjust-headline" className="mt-1.5 text-[12px] leading-snug font-extrabold break-keep text-slate-800">
              {conditionAdjustment.headline}
            </p>
            <p data-testid="condition-adjust-detail" className="mt-0.5 text-[11px] leading-relaxed font-semibold break-keep text-slate-500">
              {conditionAdjustment.detail}
            </p>
          </div>
        ) : conditionOverview.isLastWeek ? (
          <p data-testid="condition-next-week-adjustment" className="mt-2.5 rounded-xl border border-sky-100 bg-sky-50 px-3 py-2 text-[11px] leading-snug font-semibold text-slate-500">
            {t.conditionLastWeek}
          </p>
        ) : null}

        {crossTrainingPrimary ? (
          <div className="mt-3 space-y-2">
            <CrossTrainingCard
              session={crossTrainingPrimary}
              t={t}
              locale={locale}
              testIdPrefix="cross-training-card"
              alertTestId="stress-fracture-alert"
              dateLabel={formatPlanDateLabel(crossTrainingPrimary.date, locale)}
            />
            {crossTrainingOtherDates.length > 0 ? (
              <p data-testid="cross-training-other-days" className="text-[10.5px] leading-snug font-semibold break-keep text-slate-500">
                {formatMessage(t.crossTrainingOtherDays, { dates: crossTrainingOtherDates.join(" · ") })}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* 엘리트 코칭 엔진 3단계 — 리퓨얼 결과 카드 (신호 2개↑ 또는 2주 연속 2개↑ 일 때만) */}
      {memberRefuelCard ? (
        <section
          data-testid="my-plan-refuel-card"
          data-reds-level={memberRefuelCard.level}
          className={
            "rounded-2xl border p-3 sm:p-4 " +
            (memberRefuelCard.level === "orange"
              ? "border-orange-300 bg-gradient-to-br from-orange-50 via-white to-amber-50"
              : "border-amber-300 bg-gradient-to-br from-amber-50 via-white to-yellow-50")
          }
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="text-[13.5px] font-extrabold text-slate-900">🍚 {memberRefuelCard.title}</h2>
            <span
              data-testid="my-plan-refuel-level"
              className={
                "rounded-full px-2 py-0.5 text-[10px] leading-none font-extrabold " +
                (memberRefuelCard.level === "orange" ? "bg-orange-100 text-orange-800" : "bg-amber-100 text-amber-800")
              }
            >
              {memberRefuelCard.level === "orange" ? t.refuelRecoveryWeek : t.refuelLight}
            </span>
          </div>
          <p data-testid="my-plan-refuel-headline" className="mt-1 text-[12.5px] leading-relaxed font-extrabold break-keep text-slate-800">
            {memberRefuelCard.headline}
          </p>
          {memberRefuelCard.signalLabels.length > 0 ? (
            <p data-testid="my-plan-refuel-signals" className="mt-1 text-[10.5px] leading-snug font-semibold break-keep text-slate-500">
              {formatMessage(t.refuelChecked, { signals: memberRefuelCard.signalLabels.join(" · ") })}
            </p>
          ) : null}
          {memberRefuelCard.checkupLine ? (
            <p data-testid="my-plan-refuel-checkup" className="mt-2 rounded-xl bg-white/80 px-2.5 py-2 text-[11px] leading-relaxed font-semibold break-keep text-slate-600">
              🩺 {memberRefuelCard.checkupLine}
            </p>
          ) : null}
        </section>
      ) : null}

      {/* 날짜 클릭 → 세부 세트·보강·코칭 메모 — 이전 날 · 현재 날 · 다음 날 3장 카드가 옆으로 넘어가는 바텀시트 */}
      {selectedDate && selectedDay && sheetSlideSlots ? (
        <div
          className="fixed inset-0 z-[120] flex items-end justify-center bg-slate-900/45 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t.sheetAria}
          data-testid="my-plan-day-sheet-overlay"
          onClick={() => closeDaySheet()}
        >
          <div
            data-testid="my-plan-day-sheet"
            className={
              // 상단 고정 · 높이 고정 — 어떤 날짜로 넘겨도 시트 위쪽 좌표(14svh)와 아래쪽 끝(뷰포트 하단)이 흔들리지 않는다.
              // 내용이 긴 날은 시트가 커지는 대신 카드 안쪽 본문(my-plan-day-sheet-body)만 스크롤된다.
              "flex h-[86svh] max-h-[780px] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-gradient-to-b from-sky-50 via-[#f5faff] to-sky-50 shadow-2xl sm:rounded-3xl" +
              (sheetDragging ? " cursor-grabbing select-none" : "")
            }
            style={{ touchAction: "pan-y" }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={onSheetPointerDown}
            onPointerMove={onSheetPointerMove}
            onPointerUp={endSheetDrag}
            onPointerCancel={endSheetDrag}
            onClickCapture={(e) => {
              if (sheetSuppressClick.current) {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
          >
            {/* 상단 고정 헤더 — 전날/다음 날 버튼 · 날짜 · 닫기 (카드를 넘겨도 제자리) */}
            <div data-testid="my-plan-day-sheet-head" className="shrink-0 px-4 pt-3.5 sm:px-5 sm:pt-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-1">
                  <button
                    type="button"
                    data-testid="my-plan-day-sheet-prev"
                    aria-label={prevPlanDay ? formatMessage(t.prevDayAria, { date: compactDate(prevPlanDay.date) }) : t.prevDayAriaNone}
                    title={prevPlanDay ? formatMessage(t.prevDayTitle, { date: compactDate(prevPlanDay.date) }) : t.prevDayNone}
                    disabled={!prevPlanDay}
                    onClick={() => goAdjacentDay(-1)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-sky-200 bg-white text-[17px] leading-none font-extrabold text-sky-700 transition hover:bg-sky-50 active:scale-95 disabled:cursor-not-allowed disabled:border-slate-100 disabled:text-slate-300 disabled:hover:bg-white"
                  >
                    ‹
                  </button>
                  <p
                    data-testid="my-plan-day-sheet-date"
                    className="min-w-0 flex-1 text-center text-[11px] leading-snug font-bold text-blue-600 tabular-nums"
                  >
                    {formatPlanDateLong(selectedDay.date, locale)}
                    {selectedWeek ? formatMessage(t.dayMeta, { week: selectedWeek.index, phase: selectedWeek.phaseName }) : ""}
                  </p>
                  <button
                    type="button"
                    data-testid="my-plan-day-sheet-next"
                    aria-label={nextPlanDay ? formatMessage(t.nextDayAria, { date: compactDate(nextPlanDay.date) }) : t.nextDayAriaNone}
                    title={nextPlanDay ? formatMessage(t.nextDayTitle, { date: compactDate(nextPlanDay.date) }) : t.nextDayNone}
                    disabled={!nextPlanDay}
                    onClick={() => goAdjacentDay(1)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-sky-200 bg-white text-[17px] leading-none font-extrabold text-sky-700 transition hover:bg-sky-50 active:scale-95 disabled:cursor-not-allowed disabled:border-slate-100 disabled:text-slate-300 disabled:hover:bg-white"
                  >
                    ›
                  </button>
                </div>
                <button
                  type="button"
                  data-testid="my-plan-day-sheet-close"
                  aria-label={t.closeAria}
                  onClick={() => closeDaySheet()}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-[15px] font-bold text-slate-500 hover:bg-slate-50"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* 카드 트랙 뷰포트 — 양옆 여백(px-4)에 이웃 카드가 살짝 비쳐 보이고, 가운데 슬롯이 현재 날짜 */}
            <div
              ref={sheetViewportRef}
              data-testid="my-plan-day-sheet-viewport"
              className="relative min-h-0 flex-1 overflow-hidden px-4 sm:px-5"
              style={{ touchAction: "pan-y" }}
            >
              <div
                data-testid="my-plan-day-sheet-content"
                data-slide-dir={sheetDir === 1 ? "next" : "prev"}
                data-slide-dragging={sheetDragging ? "1" : "0"}
                data-slide-transition={slideTransitionOn && !sheetDragging ? "1" : "0"}
                className="flex h-full"
                style={{
                  // 기준 위치(가운데 슬롯)는 margin-left:-100%(-카드 한 장 폭) — 오프셋 0 일 때는 transform 을
                  // 아예 쓰지 않는다. transform 이 남으면 카드 안 자세 가이드 모달(position:fixed)의 기준이
                  // 뷰포트가 아니라 트랙이 되어 버리기 때문. 드래그/전환 중에만 transform 으로 따라온다.
                  width: "300%",
                  marginLeft: "-100%",
                  transform: slideOffset !== 0 ? daySlideTrackTransform(slideOffset) : undefined,
                  transition: slideTransitionOn && !sheetDragging ? `transform ${DAY_SLIDE_DURATION_MS}ms ease-out` : "none",
                }}
              >
                {sheetSlideSlots.map((slot) => {
                  const card = slot.date ? daySheetCardModel(slot.date) : null;
                  const active = slot.position === "current";
                  return (
                    <div
                      key={slot.date ?? `empty-${slot.position}`}
                      data-testid={active ? "my-plan-day-sheet-slide-active" : "my-plan-day-sheet-slide-peek"}
                      data-position={slot.position}
                      className="h-full shrink-0 px-1.5 py-1.5"
                      style={{ width: "33.333333%", flex: "0 0 33.333333%" }}
                    >
                      {card ? (
                        <article
                          data-testid={active ? "my-plan-day-card-active" : "my-plan-day-card-peek"}
                          data-day={card.dateKey}
                          data-active={active ? "1" : "0"}
                          aria-hidden={active ? undefined : true}
                          inert={!active ? true : undefined}
                          className={
                            "flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border bg-white " +
                            (active
                              ? "border-sky-100 shadow-[0_14px_34px_-14px_rgba(0,87,255,0.30)]"
                              : "pointer-events-none border-sky-100/80 shadow-[0_8px_22px_-14px_rgba(0,87,255,0.22)]")
                          }
                        >
                          {/* 카드 머리 — 종류 배지 · 제목 (카드 안에서 고정) */}
                          <div className="shrink-0 px-4 pt-3.5 sm:px-5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] leading-none font-bold ${
                                  card.day.isSubRace
                                    ? "border-sky-500 bg-sky-600 text-white"
                                    : planKindStyle(card.day.kind).chip
                                }`}
                              >
                                {card.day.isSubRace ? t.subRaceBadge : card.day.kindLabel}
                              </span>
                              {card.day.isKey && !card.day.isRace && !card.day.isSubRace ? (
                                <span className="rounded-full bg-sky-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">{t.point}</span>
                              ) : null}
                              {card.day.isRace ? (
                                <span
                                  data-testid={active ? "day-sheet-mainrace-badge" : undefined}
                                  className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white"
                                >
                                  {t.mainRaceBadge}
                                </span>
                              ) : null}
                              {card.day.isSubRace && card.day.subRaceIntensity ? (
                                <span
                                  data-testid={active ? "day-sheet-subrace-intensity" : undefined}
                                  className="rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] leading-none font-bold text-sky-700"
                                >
                                  {subRaceIntensityLabels(locale)[card.day.subRaceIntensity]}
                                </span>
                              ) : null}
                              {card.day.raceAdjust ? (
                                <span
                                  data-testid={active ? "day-sheet-race-adjust" : undefined}
                                  className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] leading-none font-bold text-amber-700"
                                >
                                  {card.day.raceAdjust === "mini_taper"
                                    ? t.doneMiniTaper
                                    : card.day.raceAdjust === "post_recovery"
                                      ? t.donePostRecovery
                                      : t.doneLongCapped}
                                </span>
                              ) : null}
                            </div>
                            {active ? (
                              <h3 className="mt-1.5 text-[16px] leading-snug font-extrabold break-keep text-slate-900">{card.day.title}</h3>
                            ) : (
                              <p className="mt-1.5 text-[16px] leading-snug font-extrabold break-keep text-slate-900">{card.day.title}</p>
                            )}
                          </div>

                          {/* 카드 안쪽 스크롤 본문 — 세부 세트·실제 기록·보강 루틴·메모. 내용 길이와 무관하게 카드 틀은 고정 */}
                          <div
                            data-testid={active ? "my-plan-day-sheet-body" : undefined}
                            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3 sm:px-5"
                            style={{ touchAction: "pan-y" }}
                          >
                            {/* 하체 부상 회복 기간 — 러닝 대신 실내 자전거·일립티컬 대체운동 카드 */}
                            {card.crossTraining ? (
                              <div className="mt-3">
                                <CrossTrainingCard
                                  session={card.crossTraining}
                                  t={t}
                                  locale={locale}
                                  testIdPrefix={active ? "my-plan-sheet-cross-training" : `my-plan-sheet-cross-training-peek-${card.dateKey}`}
                                  alertTestId={active ? "my-plan-sheet-stress-alert" : `my-plan-sheet-stress-alert-peek-${card.dateKey}`}
                                  dateLabel={formatPlanDateLabel(card.dateKey, locale)}
                                />
                              </div>
                            ) : null}
                            {/* 실행 방법 — /home 이번 주 스케줄 팝업과 같은 공용 컴포넌트(단계별 색상 카드 · 페이스 칩 · 📖 용어 박스) */}
                            {card.day.main.length > 0 && !card.crossTraining ? (
                              <TrainingSessionSteps
                                lines={card.day.main}
                                testIdPrefix={`my-plan-day-${card.dateKey}-main`}
                                className="mt-3"
                              />
                            ) : null}

                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {card.day.kind !== "rest" ? (
                                <MetricChip tone="slate">
                                  📏 {formatPlanKm(card.day.distanceKm)}
                                  {card.day.durationMin ? ` · ⏱ ${formatPlanDurationLabel(card.day.durationMin, locale)}` : ""}
                                </MetricChip>
                              ) : null}
                              {card.day.paceText ? <MetricChip>{formatMessage(t.paceChip, { pace: card.day.paceText })}</MetricChip> : null}
                              {card.day.hrText ? <MetricChip tone="rose">{formatMessage(t.hrChip, { hr: card.day.hrText })}</MetricChip> : null}
                            </div>

                            {/* 계획 vs 실제 1줄 비교 (읽기 전용) */}
                            {card.comparison ? (
                              <div
                                data-testid={active ? "my-plan-sheet-actual" : undefined}
                                className="mt-2.5 rounded-xl border border-blue-200 bg-blue-50/60 px-3 py-2"
                              >
                                <p className="text-[11.5px] leading-snug font-extrabold break-keep text-blue-900 tabular-nums">
                                  {formatPlanActualLine(card.comparison)}
                                </p>
                                <p className="mt-0.5 text-[10.5px] leading-snug font-semibold text-slate-500 tabular-nums">
                                  {[
                                    formatDurationKorean(card.comparison.durationSec),
                                    formatPacePerKm(card.comparison.avgPaceSecPerKm),
                                    card.comparison.runCount > 1 ? formatMessage(t.summedRuns, { n: card.comparison.runCount }) : null,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </p>
                              </div>
                            ) : null}

                            {showStrength ? (
                            <>
                            {card.routine ? (
                              <div className="mt-2.5">
                                <StrengthRoutineCard
                                  routine={card.routine}
                                  doneKeys={card.doneKeys}
                                  onToggleExercise={(key) => toggleStrengthDone(card.dateKey, key)}
                                  defaultOpen
                                  coachMemo={card.strengthDay?.hasStrength ? card.day.strength : null}
                                  soreParts={sorePartsByDate[card.dateKey] ?? []}
                                  onToggleSorePart={(key) => toggleSorePart(card.dateKey, key)}
                                  onClearSoreParts={() => clearSoreParts(card.dateKey)}
                                  onRemoveExercise={(ex) => {
                                    if (ex.exerciseId) removeImported(card.dateKey, ex.exerciseId);
                                  }}
                                  guideOverrides={guideOverrides}
                                  onGuideOverrideChange={handleGuideOverrideChange}
                                  motionOverrides={motionOverrides}
                                  onMotionOverrideChange={handleMotionOverrideChange}
                                  canEditGuide={isAdmin}
                                />
                              </div>
                            ) : card.offNotice ? (
                              <div
                                data-testid={active ? "my-plan-sheet-strength-off" : undefined}
                                className="mt-2.5 rounded-2xl border border-slate-200 bg-slate-50/80 px-3 py-2.5"
                              >
                                <p className="text-[12px] leading-snug font-extrabold text-slate-700">{card.offNotice.title}</p>
                                <p className="mt-0.5 text-[10.5px] leading-snug font-semibold break-keep text-slate-500">
                                  {card.offNotice.detail}
                                </p>
                                {card.offNotice.optional ? (
                                  <span className="mt-1.5 inline-flex items-center rounded-full bg-sky-50 px-2 py-0.5 text-[10px] leading-none font-bold text-sky-700">
                                    {card.offNotice.optional}
                                  </span>
                                ) : null}
                              </div>
                            ) : null}
                            {card.ankleSession ? (
                              <AnkleStiffnessCard
                                session={card.ankleSession}
                                testIdPrefix={active ? "my-plan-sheet-ankle-routine" : "my-plan-sheet-ankle-routine-peek"}
                              />
                            ) : null}
                            <div className="mt-2" data-testid={active ? "my-plan-sheet-import" : undefined}>
                              <button
                                type="button"
                                data-testid={active ? "my-plan-sheet-import-btn" : undefined}
                                onClick={() => openImportPicker(card.dateKey)}
                                className="flex h-10 w-full items-center justify-center gap-1 rounded-xl border border-blue-200 bg-blue-50/80 px-3 text-[12.5px] font-extrabold text-blue-700 transition hover:bg-blue-100"
                              >
                                {t.importStrength}
                                {(importsByDate[card.dateKey] ?? []).length > 0 ? (
                                  <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold text-white tabular-nums">
                                    {formatMessage(t.importCount, { n: (importsByDate[card.dateKey] ?? []).length })}
                                  </span>
                                ) : null}
                              </button>
                              <p
                                data-testid={active ? "my-plan-sheet-import-note" : undefined}
                                className="mt-1 text-center text-[10px] leading-relaxed font-semibold text-slate-400"
                              >
                                {t.sheetImportNote}
                              </p>
                            </div>
                            </>
                            ) : null}
                            {card.day.note ? (
                              <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[11.5px] leading-relaxed text-slate-600">
                                ※ {card.day.note}
                              </p>
                            ) : null}
                            {card.week ? (
                              <div className="mt-2 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2">
                                <p className="text-[10.5px] font-extrabold text-sky-700">{formatMessage(t.weekMemoTitle, { theme: card.week.theme })}</p>
                                <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-600">{card.week.focus}</p>
                                <p className="mt-1 text-[10.5px] font-semibold text-slate-400">
                                  {formatMessage(t.weekVolume, { km: formatPlanKm(card.week.totalKm), kg: card.week.weightKg })}
                                </p>
                              </div>
                            ) : null}
                          </div>
                        </article>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 하단 고정 액션 바 — 완료 체크 · 홈으로 · 스와이프 힌트 (본문 길이와 무관하게 항상 같은 자리) */}
            <div
              data-testid="my-plan-day-sheet-footer"
              className="shrink-0 border-t border-sky-100 bg-white px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))] sm:px-5"
            >
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="my-plan-sheet-check"
                aria-pressed={selectedDone}
                disabled={savingDate === selectedDate}
                onClick={() => toggleDate(selectedDate)}
                className={
                  "inline-flex h-10 flex-1 items-center justify-center rounded-xl px-4 text-[13px] font-extrabold transition active:scale-95 disabled:opacity-60"
                  + (selectedDone
                    ? " border border-emerald-300 bg-emerald-50 text-emerald-700"
                    : " bg-blue-600 text-white hover:bg-blue-700")
                }
              >
                {savingDate === selectedDate
                  ? t.saving
                  : selectedDone
                    ? t.sheetDoneLabel
                    : t.sheetCheckLabel}
              </button>
              <Link
                href="/home"
                className="inline-flex h-10 items-center justify-center rounded-xl border border-sky-200 bg-white px-3 text-[12px] font-bold text-sky-700 hover:bg-sky-50"
              >
                {t.homeBtn}
              </Link>
            </div>
            <p
              data-testid="my-plan-day-sheet-swipe-hint"
              className="mt-2.5 text-center text-[10px] leading-relaxed font-semibold text-slate-400"
            >
              {t.swipeHint}
            </p>
            </div>
          </div>
        </div>
      ) : null}

      {/* 보강운동 불러오기 피커 — 관리자 전용 · 날짜 상세 시트·오늘의 루틴 위에 뜨는 영상 보관함 선택 모달 */}
      {showStrength && showLibraryTools && importPickerDate ? (
        <StrengthImportPickerModal
          dateLabel={compactDateLabel(importPickerDate, locale)}
          existingIds={importPickerBaseIds}
          onAdd={(ids) => {
            addImports(importPickerDate, ids);
            setImportPickerDate(null);
          }}
          onClose={() => setImportPickerDate(null)}
          guideOverrides={guideOverrides}
          onGuideOverrideChange={handleGuideOverrideChange}
          motionOverrides={motionOverrides}
          onMotionOverrideChange={handleMotionOverrideChange}
          hiddenIds={initialHiddenIds}
          canEditGuide={isAdmin}
        />
      ) : null}
    </div>
  );
}

/** 하체 부상 회복 기간의 저충격 대체운동 카드 — 실내 자전거 · 일립티컬 2종 가이드 */
function CrossTrainingMachineCard({
  machine,
  t,
}: {
  machine: CrossTrainingMachineGuide;
  t: Messages["myPlan"];
}) {
  const m = machine;
  return (
    <div
      data-testid={`cross-training-machine-${m.machine}`}
      data-available={m.available ? "1" : "0"}
      className={
        "rounded-xl border p-2.5 " +
        (m.available ? "border-sky-100 bg-white" : "border-slate-200 bg-slate-50/80 opacity-80")
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-1.5">
        <div className="min-w-0">
          <p className="text-[12px] leading-snug font-extrabold text-slate-900">{m.machineLabel}</p>
          <p className="text-[10px] leading-snug font-semibold break-keep text-slate-500">{m.machineHint}</p>
        </div>
        {!m.available ? (
          <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] leading-none font-extrabold text-slate-600">
            {t.crossTrainingHold}
          </span>
        ) : null}
      </div>
      {m.available ? (
        <>
          <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10.5px]">
            <div className="rounded-lg bg-sky-50/70 px-2 py-1.5">
              <span className="block leading-none font-bold text-slate-400">{t.crossTrainingDuration}</span>
              <span className="mt-1 block font-extrabold text-slate-800 tabular-nums">{m.durationMin}분</span>
            </div>
            <div className="rounded-lg bg-sky-50/70 px-2 py-1.5">
              <span className="block leading-none font-bold text-slate-400">{t.crossTrainingCadence}</span>
              <span className="mt-1 block font-extrabold break-keep text-slate-800">{m.cadenceText}</span>
            </div>
            <div className="rounded-lg bg-sky-50/70 px-2 py-1.5">
              <span className="block leading-none font-bold text-slate-400">{t.crossTrainingResistance}</span>
              <span className="mt-1 block font-extrabold break-keep text-slate-800">{m.resistanceText}</span>
            </div>
            <div className="rounded-lg bg-sky-50/70 px-2 py-1.5">
              <span className="block leading-none font-bold text-slate-400">{t.crossTrainingRpe}</span>
              <span className="mt-1 block font-extrabold break-keep text-slate-800">{m.rpeText}</span>
            </div>
            <div className="col-span-2 rounded-lg bg-sky-50/70 px-2 py-1.5">
              <span className="block leading-none font-bold text-slate-400">{t.crossTrainingTargetHr}</span>
              <span className="mt-1 block font-extrabold break-keep text-slate-800 tabular-nums">{m.targetHrText}</span>
            </div>
          </div>
          <ol className="mt-2 space-y-1" data-testid={`cross-training-steps-${m.machine}`}>
            {m.structure.map((line, i) => (
              <li key={i} className="flex gap-1.5 text-[10.5px] leading-relaxed font-semibold break-keep text-slate-700">
                <span className="shrink-0 font-extrabold text-sky-600">{i + 1}.</span>
                <span className="min-w-0">{line}</span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p
          data-testid={`cross-training-hold-${m.machine}`}
          className="mt-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[10.5px] leading-relaxed font-bold break-keep text-slate-600"
        >
          {m.holdReason}
        </p>
      )}
      <p className="mt-2 rounded-lg bg-amber-50/70 px-2 py-1.5 text-[10px] leading-relaxed font-semibold break-keep text-amber-900">
        ⚠️ {m.machineCaution}
      </p>
    </div>
  );
}

function CrossTrainingCard({
  session,
  t,
  locale,
  testIdPrefix,
  alertTestId,
  dateLabel,
}: {
  session: CrossTrainingSession;
  t: Messages["myPlan"];
  locale: string;
  testIdPrefix: string;
  alertTestId: string;
  dateLabel: string;
}) {
  void locale;
  const originalLine = session.originalTitle.startsWith(session.originalKindLabel)
    ? session.originalTitle
    : `${session.originalKindLabel} ${session.originalTitle}`;
  return (
    <section
      data-testid={testIdPrefix}
      data-area={session.area}
      data-medical-referral={session.medicalReferral ? "1" : "0"}
      className="rounded-xl border border-amber-200 bg-amber-50/40 p-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h3 className="text-[12.5px] font-extrabold text-slate-900">🚴 {t.crossTrainingTitle}</h3>
        <span className="rounded-full border border-amber-300 bg-white px-2 py-0.5 text-[10px] leading-none font-extrabold text-amber-800">
          {session.areaLabel} · {dateLabel}
        </span>
      </div>
      {session.medicalReferral ? (
        <p
          data-testid={alertTestId}
          role="alert"
          className="mt-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11.5px] leading-relaxed font-extrabold break-keep text-rose-800"
        >
          {t.crossTrainingStressAlert}
        </p>
      ) : null}
      <p className="mt-1.5 text-[11px] leading-snug font-semibold break-keep text-slate-600">
        {formatMessage(t.crossTrainingOriginal, { title: originalLine })}
      </p>
      <p className="mt-0.5 text-[10.5px] leading-snug font-semibold break-keep text-slate-500">{session.summary}</p>
      <div className="mt-2 space-y-2">
        {session.machines.map((machine) => (
          <CrossTrainingMachineCard key={machine.machine} machine={machine} t={t} />
        ))}
      </div>
      <p
        data-testid={`${testIdPrefix}-common-caution`}
        className="mt-2 rounded-lg bg-white/80 px-2.5 py-1.5 text-[10.5px] leading-relaxed font-semibold break-keep text-slate-500"
      >
        ℹ️ {session.commonCaution}
      </p>
      <ul data-testid={`${testIdPrefix}-safety`} className="mt-2 space-y-1">
        {session.safetyNotes.map((note, i) => (
          <li key={i} className="flex gap-1.5 text-[10.5px] leading-relaxed font-semibold break-keep text-slate-600">
            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-400" />
            <span className="min-w-0">{note}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
