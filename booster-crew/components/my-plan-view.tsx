"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { planKindShortLabel, planKindStyle } from "@/components/assigned-plan-kind";
import { PLAN_NAV_STATE_EVENT, emitPlanNavState, postPlanSeen } from "@/components/plan-nav-button";
import { StrengthRoutineCard } from "@/components/strength-routine-card";
import { StrengthImportPickerModal } from "@/components/strength-video-library";
import { PlannerOverview } from "@/components/training-planner/planner-overview";
import { MyPlanRaceSetup, RaceRoadmapBar, type RaceOptionLite } from "@/components/my-plan-race-setup";
import { SUB_RACE_INTENSITY_LABELS, summarizePlanIntensity } from "@/lib/training-plan-race-setup";
import { STRENGTH_VIDEO_IDS } from "@/lib/strength-video-assets";
import type { StrengthGuideOverride, StrengthGuideOverrides } from "@/lib/strength-guide-overrides";
import type { StrengthMotionOverrides } from "@/lib/strength-motion-overrides";
import type { MotionClip } from "@/lib/strength-motion-types";
import {
  STRENGTH_IMPORT_ADMIN_LOCK_MESSAGE,
  canUseStrengthLibraryTools,
  isStrengthImportLocked,
} from "@/lib/strength-library-access";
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
  MEMBER_CONDITIONS,
  MEMBER_CONDITION_LABELS,
  summarizeWeekCompletion,
  type MemberCondition,
} from "@/lib/training-planner-adaptive";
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
import { nutritionTipForDay } from "@/lib/session-nutrition-tips";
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

/** "2026-12-28" → "12월 28일 (월)" — 날짜 상세 시트·보강운동 피커 라벨 */
function compactDateLabel(dateKey: string): string {
  return formatPlanDateLong(dateKey).replace(/^\d{4}년\s*/, "");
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
function doneBadge(day: PlannerDay): string {
  if (day.isRace) return "🏆 메인 대회";
  if (day.isSubRace) return "🏁 서브 대회 (훈련 연결)";
  if (day.raceAdjust === "mini_taper") return "서브 대회 미니 테이퍼";
  if (day.raceAdjust === "post_recovery") return "서브 대회 후 회복";
  if (day.raceAdjust === "long_capped") return "서브 대회 직후 거리 축소";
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
  // 069 — 서브 대회(훈련 연결)는 메인 대회(빨간 RACE)와 다른 하늘색 계열로 구분한다
  const style = day.isSubRace
    ? { cell: "border-sky-400 bg-sky-100 text-sky-900", chip: "border-sky-500 bg-sky-600 text-white", dot: "bg-sky-600", short: "서브" }
    : planKindStyle(day.kind);
  const actualKm = actual && actual.distanceKm > 0 ? actual.distanceKm : null;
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
        `${formatPlanDateLabel(day.date)} ${day.kindLabel} ${day.title}` +
        (day.kind !== "rest" ? ` ${formatPlanKm(day.distanceKm)}` : "") +
        (doneBadge(day) ? ` ${doneBadge(day)}` : "") +
        (completed ? " 완료" : "") +
        (hasStrength ? " 근력 있음" : "") +
        (actualKm ? ` 실제 ${compactActualKm(actualKm)}` : "")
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
              title={`실제 ${compactActualKm(actualKm)}`}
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
        {day.isRace ? "🏆 메인" : day.isSubRace ? "🏁 서브" : planKindShortLabel(day.kind, day.kindLabel)}
      </span>
      {/* 3단: 거리 + 아주 작은 근력 표시 (인라인 · 겹침 0) */}
      <span className="mt-auto flex w-full items-center justify-between gap-0.5 pt-1 leading-none">
        <span className="min-w-0 truncate text-[10px] font-bold tabular-nums whitespace-nowrap opacity-90">
          {day.isRace ? "RACE" : day.isSubRace ? (day.distanceKm > 0 ? compactKm(day.distanceKm) : "🏁") : day.kind === "rest" ? "—" : compactKm(day.distanceKm)}
        </span>
        <span className="flex shrink-0 items-center gap-0.5">
          {day.isKey && !day.isRace ? (
            <span className="h-1.5 w-1.5 rounded-full bg-sky-500" aria-hidden="true" title="포인트" />
          ) : null}
          {hasStrength ? (
            <span
              data-testid={`plan-day-strength-${day.date}`}
              className="shrink-0 text-[8px] leading-none"
              aria-hidden="true"
              title="근력·보강 있음"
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
  raceOptions = [],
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
  /** 069 — 「내 대회 설정」 메인 대회 선택지(공용 대회 일정, 오늘 이후) */
  raceOptions?: RaceOptionLite[];
}) {
  const router = useRouter();
  const planIntensitySummary = useMemo(() => summarizePlanIntensity(plan.plan), [plan.plan]);
  // 070 — 보강운동 포함: 관리자가 「러닝 + 근력·보강운동 포함」으로 배정한 플랜(또는 관리자 검수)에만 노출
  const showStrength = plan.strengthIncluded === true || isAdmin;
  // 영상 보관함 링크 · 불러오기 피커는 관리자 전용 도구 (일반 회원은 본인 스케줄에 뜬 운동 영상 모달만 본다)
  const canUseLibraryTools = canUseStrengthLibraryTools(isAdmin);
  const showLibraryTools = showStrength && canUseLibraryTools;
  // 일반 회원: ＋ 보강운동 불러오기 버튼은 숨기지 않고 잠금(disabled · 회색) 상태로 보여 주며 안내 문구를 바꾼다
  const importLocked = isStrengthImportLocked(isAdmin);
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
  const [tab, setTab] = useState<"schedule" | "guide">("schedule");
  const [calView, setCalView] = useState<"week" | "month">("week");
  // 066 — 일반 회원은 주간 달력만(월간 달력 숨김). 관리자만 주간·월간 전환을 본다.
  const effectiveCalView = isAdmin ? calView : "week";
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

  // ── 주간 적응형 코칭 (063) — 현재 공개 주차 · 컨디션 피드백 · 근력·보강 완료 체크 ──
  const lastReleasedWeek = plan.plan.weeks[plan.plan.weeks.length - 1] ?? plan.plan.weeks[0];
  const currentWeekNumber = findPlanWeek(plan.plan, today)?.index ?? lastReleasedWeek?.index ?? 1;
  const [feedbackByWeek, setFeedbackByWeek] = useState<Record<number, { condition: MemberCondition | null; memo: string | null; submittedAt: string | null }>>(
    plan.feedbackByWeek ?? {},
  );
  const initialFeedback = feedbackByWeek[currentWeekNumber] ?? null;
  const [feedbackCondition, setFeedbackCondition] = useState<MemberCondition | null>(initialFeedback?.condition ?? null);
  const [feedbackMemo, setFeedbackMemo] = useState(initialFeedback?.memo ?? "");
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);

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
  const dayMap = useMemo(() => {
    const map = new Map<string, PlannerDay>();
    for (const w of plan.plan.weeks) for (const d of w.days) map.set(d.date, d);
    return map;
  }, [plan.plan]);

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
  }, [plan.plan, feedbackByWeek, completedSet, sorePartsByDate, showStrength]);

  const week = (plan.plan.weeks.find((w) => w.index === weekIndex) ?? plan.plan.weeks[0]) as MemberPlannerWeek;
  const lastReleasedWeekIndex = plan.plan.weeks[plan.plan.weeks.length - 1]?.index ?? week.index;
  const hasNextVisibleWeek = week.index < lastReleasedWeekIndex;
  // 066 — 일반 회원: 마지막 공개 주차에서 '다음 주 →'는 잠금(토요일 저녁 18:00 공개) 안내로 바뀐다
  const nextWeekLocked = !isAdmin && !hasNextVisibleWeek && plan.nextLockedWeek != null;
  const nextReleaseLabel = formatWeeklyReleaseLabel(plan.nextReleaseAtMs);
  const monthGrid = useMemo(
    () => buildMonthCalendar(monthKey, dayMap, plan.startDate, plan.raceDate),
    [monthKey, dayMap, plan.startDate, plan.raceDate],
  );
  const monthIdx = monthKeys.indexOf(monthKey);

  const todayDay = findPlanDay(plan.plan, today);
  const todayWeek = findPlanWeek(plan.plan, today);
  const todayDone = completedSet.has(today);
  const firstDay = plan.plan.weeks[0]?.days[0] ?? null;

  const selectedDay = selectedDate ? findPlanDay(plan.plan, selectedDate) : null;
  // 날짜 상세 시트 — 카드 넘기듯 전날/다음 날 이동 (전체 플랜 날짜 순서)
  const allPlanDays = useMemo(() => listPlanDays(plan.plan), [plan.plan]);
  const selectedDayIndex = selectedDate ? allPlanDays.findIndex((d) => d.date === selectedDate) : -1;
  const prevPlanDay = selectedDayIndex > 0 ? allPlanDays[selectedDayIndex - 1] : null;
  const nextPlanDay = selectedDayIndex >= 0 && selectedDayIndex < allPlanDays.length - 1 ? allPlanDays[selectedDayIndex + 1] : null;
  const [sheetDir, setSheetDir] = useState<1 | -1>(1);
  const [sheetDragX, setSheetDragX] = useState(0);
  const [sheetDragging, setSheetDragging] = useState(false);
  const sheetDrag = useRef<{ pointerId: number; x: number; y: number; locked: "x" | "y" | null; dx: number } | null>(null);
  const sheetSuppressClick = useRef(false);
  const goAdjacentDay = useCallback(
    (dir: 1 | -1) => {
      if (!selectedDate) return;
      const idx = allPlanDays.findIndex((d) => d.date === selectedDate);
      const target = idx >= 0 ? allPlanDays[idx + dir] : null;
      if (!target) return;
      setSheetDir(dir);
      setSelectedDate(target.date);
    },
    [selectedDate, allPlanDays],
  );

  // 바텀시트 열림: 배경 스크롤 잠금 + ESC 닫기 + 좌우 화살표(전날/다음 날) 이동
  useEffect(() => {
    if (!selectedDate) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedDate(null);
        return;
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      // 자세 가이드 모달이 위에 떠 있으면 날짜 넘김은 잠시 멈춘다
      if (document.querySelector('[data-testid="pose-guide-overlay"]')) return;
      e.preventDefault();
      goAdjacentDay(e.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [selectedDate, goAdjacentDay]);

  // 날짜 상세 시트 좌우 스와이프 — 카드 넘김(pointer drag) · 내부 가로 스크롤은 양보
  function onSheetPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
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
    sheetDrag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, locked: null, dx: 0 };
  }

  function onSheetPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = sheetDrag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.locked) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      // 가로가 세로보다 충분히 클 때만 카드 넘김 — 세로 스크롤은 그대로 양보
      d.locked = Math.abs(dx) > Math.abs(dy) * 1.4 ? "x" : "y";
      if (d.locked === "x") {
        setSheetDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* 포인터 캡처 미지원 환경 무시 */
        }
      }
    }
    if (d.locked !== "x") return;
    const atEdge = (dx < 0 && !nextPlanDay) || (dx > 0 && !prevPlanDay);
    const next = atEdge ? dx * 0.25 : dx;
    d.dx = next;
    setSheetDragX(next);
  }

  function endSheetDrag(e: ReactPointerEvent<HTMLDivElement>) {
    const d = sheetDrag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    sheetDrag.current = null;
    setSheetDragging(false);
    setSheetDragX(0);
    if (d.locked !== "x") return;
    if (Math.abs(d.dx) > 10) {
      // 스와이프 직후 카드 안 버튼 클릭으로 오인되지 않게 잠시 클릭을 막는다
      sheetSuppressClick.current = true;
      window.setTimeout(() => {
        sheetSuppressClick.current = false;
      }, 80);
    }
    if (d.dx < -48 && nextPlanDay) goAdjacentDay(1);
    else if (d.dx > 48 && prevPlanDay) goAdjacentDay(-1);
  }
  const selectedWeek = selectedDate ? findPlanWeek(plan.plan, selectedDate) : null;
  const selectedDone = selectedDate ? completedSet.has(selectedDate) : false;
  const firstPhase = plan.plan.weeks[0]?.phase ?? null;
  const todayStrength = strengthByDate.byDate.get(today)?.dayPlan ?? null;
  const todayRoutineBase = todayStrength?.routine ?? null;
  const todayOffNotice = todayStrength && !todayStrength.routine ? todayStrength.offNotice : null;
  const selectedStrength = selectedDate ? (strengthByDate.byDate.get(selectedDate)?.dayPlan ?? null) : null;
  const selectedRoutineBase = selectedStrength?.routine ?? null;
  const selectedOffNotice = selectedStrength && !selectedStrength.routine ? selectedStrength.offNotice : null;
  const weekStrengthPlan = strengthByDate.weekPlanByIndex.get(week.index) ?? null;
  // 보강운동 불러오기 — 기본 추천 루틴 뒤에 그 날 추가한 운동을 붙인다 (중복은 자동 제외)
  const todayPhaseGroup: StrengthPhaseGroup = phaseGroupForPhase(todayWeek?.phase ?? firstPhase);
  const todayRoutine = applyImportedExercises(todayRoutineBase, today, importsByDate[today], todayPhaseGroup);
  const selectedPhaseGroup: StrengthPhaseGroup = phaseGroupForPhase(selectedWeek?.phase ?? firstPhase);
  const selectedRoutine = selectedDate
    ? applyImportedExercises(selectedRoutineBase, selectedDate, importsByDate[selectedDate], selectedPhaseGroup)
    : null;
  const importPickerBaseIds = useMemo(() => {
    if (!importPickerDate) return [];
    const base = strengthByDate.byDate.get(importPickerDate)?.dayPlan.routine?.exercises ?? [];
    const ids = base.map((e) => e.exerciseId).filter((v): v is string => Boolean(v));
    return Array.from(new Set([...ids, ...(importsByDate[importPickerDate] ?? [])]));
  }, [importPickerDate, strengthByDate, importsByDate]);
  const todayDoneKeys = doneKeysByDate.get(today) ?? new Set<string>();
  const selectedDoneKeys = selectedDate ? (doneKeysByDate.get(selectedDate) ?? new Set<string>()) : new Set<string>();

  // 전날 실제 기록 (오늘 매칭용) + 선택 날짜 비교
  const todayActual = actualsByDate[today] ?? null;
  const todayComparison = todayDay ? comparePlanVsActual(todayDay, todayActual) : null;
  const selectedActual = selectedDate ? (actualsByDate[selectedDate] ?? null) : null;
  const selectedComparison = selectedDay ? comparePlanVsActual(selectedDay, selectedActual) : null;

  // 스포츠영양학 기반 오늘의 영양 팁 (세션 타입별 1줄 + 펼치기)
  const [nutritionOpen, setNutritionOpen] = useState(false);
  const todayNutritionTip = todayDay ? nutritionTipForDay(todayDay, todayWeek?.phase ?? plan.plan.weeks[0]?.phase ?? null) : null;

  async function submitFeedback() {
    if (!feedbackCondition || feedbackBusy) return;
    setFeedbackBusy(true);
    setFeedbackError(null);
    setFeedbackToast(null);
    try {
      const res = await fetch("/api/training-plans/me/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ condition: feedbackCondition, memo: feedbackMemo, weekNumber: currentWeekNumber }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        weekNumber?: number;
        feedback?: { condition: MemberCondition | null; memo: string | null; submittedAt: string | null };
      };
      if (!res.ok || data.ok !== true) throw new Error(data.error || "피드백을 저장하지 못했습니다.");
      const wk = data.weekNumber ?? currentWeekNumber;
      const saved = data.feedback ?? { condition: feedbackCondition, memo: feedbackMemo.trim() || null, submittedAt: new Date().toISOString() };
      setFeedbackByWeek((prev) => ({ ...prev, [wk]: saved }));
      setFeedbackToast("✅ 피드백을 보냈어요. 코치님이 확인하고 다음 주를 다듬어 공개해요.");
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : "피드백을 저장하지 못했습니다.");
    } finally {
      setFeedbackBusy(false);
    }
  }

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
      if (!res.ok || data.ok !== true) throw new Error(data.error || "완료 체크를 저장하지 못했습니다.");
      if (Array.isArray(data.completedDates)) setCompletedDates(data.completedDates);
      // 상단 헤더 「오늘의 훈련」 아이콘 상태를 서버 기준으로 다시 맞춘다(읽음 처리 후이므로 불은 OFF 유지 —
      // 완료 체크/해제는 last_notified_at 을 건드리지 않는다)
      window.dispatchEvent(new Event(PLAN_NAV_STATE_EVENT));
    } catch (err) {
      setCompletedDates(prev);
      setError(err instanceof Error ? err.message : "완료 체크를 저장하지 못했습니다.");
    } finally {
      setSavingDate(null);
    }
  }

  function openDay(dateKey: string) {
    setSelectedDate(dateKey);
  }

  return (
    <div className="min-w-0 space-y-4" data-testid="my-plan-view">
      {/* 헤더 — 플랜 요약 */}
      <header className="panel relative overflow-hidden p-4 sm:p-5" data-testid="my-plan-header">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400" />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-blue-700">
                MY PLAN · 맞춤 훈련
              </span>
              {plan.deliveryMode === "weekly" ? (
                <span
                  data-testid="my-plan-release-badge"
                  className="rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-sky-700 tabular-nums"
                >
                  1~{plan.releasedUntilWeek}주차 공개 중 · 총 {plan.totalWeeks}주차
                </span>
              ) : (
                <span
                  data-testid="my-plan-release-badge"
                  className="rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[10.5px] leading-none font-bold text-slate-500 tabular-nums"
                >
                  전체 {plan.totalWeeks}주차 공개
                </span>
              )}
              <span className="text-[11px] font-semibold text-slate-400">{memberName} 님</span>
            </div>
            <div className="mt-2 flex items-start justify-between gap-2">
              <h1 className="min-w-0 text-xl leading-snug font-extrabold tracking-tight break-keep text-slate-900 sm:text-2xl">
                {plan.title}
              </h1>
              <span
                data-testid="my-plan-dday"
                className="mt-0.5 shrink-0 rounded-full bg-blue-600 px-3 py-1.5 text-[12.5px] leading-none font-extrabold text-white shadow-sm"
              >
                {plan.phase === "upcoming" ? `시작 ${plan.startDdayLabel}` : plan.ddayLabel}
              </span>
            </div>
            <p className="mt-1 text-[11.5px] font-semibold text-slate-500 tabular-nums">
              {formatPlanDateLabel(plan.startDate)} ~ {formatPlanDateLabel(plan.raceDate)} · {plan.weeks}주
            </p>
            {todayWeek ? (
              <p
                data-testid="my-plan-header-week"
                className="mt-1.5 inline-flex items-center rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-sky-700"
              >
                {todayWeek.index}주차 · {todayWeek.phaseName} {todayWeek.phaseWeek}/{todayWeek.phaseWeeks}
              </p>
            ) : null}
          </div>
        </div>
        <div className="mt-3">
          <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-500">
            <span data-testid="my-plan-progress-text">
              진행 {progress.done}/{progress.total}일 · {progress.percent}%
            </span>
            <span className="shrink-0 tabular-nums">대회일 {formatPlanDateLabel(plan.raceDate)}</span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-sky-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400 transition-all"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>
        {showLibraryTools ? (
          <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="my-plan-video-library-wrap">
            <Link
              href="/strength"
              data-testid="my-plan-video-library-link"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-blue-200 bg-white px-3 text-[12px] leading-none font-extrabold text-blue-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:bg-blue-50"
            >
              🎬 보강운동 영상
              <span className="font-bold text-slate-400 tabular-nums">{STRENGTH_VIDEO_IDS.length}종</span>
            </Link>
            <span className="text-[10.5px] leading-snug font-semibold text-slate-400">
              영상만 모아 둔 보관함 — 보고 바로 오늘 루틴에 담을 수 있어요
            </span>
          </div>
        ) : null}
      </header>

      {/* 069 — 대회 로드맵(서브 → 메인) · 내 대회 설정(종목 풀/하프/10km · 메인 대회 · 서브 대회) */}
      <RaceRoadmapBar setup={plan.raceSetup} today={today} />
      <MyPlanRaceSetup
        key={`${plan.id}-${plan.raceSetup.updatedAt || "default"}`}
        setup={plan.raceSetup}
        today={today}
        raceOptions={raceOptions}
        summary={planIntensitySummary}
        onSaved={() => router.refresh()}
      />

      {/* 오늘의 훈련 카드 */}
      <section
        data-testid="my-plan-today-card"
        className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 via-white to-blue-50/70 p-4 shadow-[0_12px_30px_-22px_rgba(37,99,235,0.65)] sm:p-5"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-blue-600 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-white">
            📋 오늘의 훈련
          </span>
          <span className="text-[11.5px] font-bold text-slate-500">{formatPlanDateLong(today)}</span>
        </div>

        {plan.phase === "upcoming" ? (
          <div className="mt-3 space-y-2" data-testid="my-plan-today-upcoming">
            <p className="text-[15px] leading-snug font-extrabold text-slate-900">
              {formatPlanDateLabel(plan.startDate)} 훈련 시작까지 {plan.startDdayLabel} · 대회일 {formatPlanDateLabel(plan.raceDate)}
            </p>
            {firstDay ? (
              <div className="rounded-xl border border-sky-100 bg-white px-3 py-2.5">
                <p className="text-[10.5px] font-bold text-slate-400">첫 훈련 미리보기 · {formatPlanDateLabel(firstDay.date)}</p>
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
                  {firstDay.paceText ? <MetricChip>페이스 {firstDay.paceText}</MetricChip> : null}
                </div>
              </div>
            ) : null}
            <p className="text-[11.5px] leading-relaxed text-slate-500">
              시작일이 되면 오늘의 훈련과 완료 체크가 열려요. 아래 달력에서 공개된 주차 스케줄을 미리 볼 수 있어요.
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
                <span className="rounded-full bg-sky-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">포인트</span>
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
                  {todayDay.durationMin ? ` · ⏱ ${formatPlanDurationLabel(todayDay.durationMin)}` : ""}
                </MetricChip>
              ) : null}
              {todayDay.paceText ? <MetricChip>페이스 {todayDay.paceText}</MetricChip> : null}
              {todayDay.hrText ? <MetricChip tone="rose">심박 {todayDay.hrText}</MetricChip> : null}
            </div>

            {/* 계획 vs 실제 — 오늘 실제 기록(crew_mileage_logs 읽기 전용 조인)이 있으면 매칭 배지 */}
            {todayComparison ? (
              <div
                data-testid="my-plan-today-actual"
                className="mt-2.5 rounded-xl border border-blue-200 bg-white px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] leading-none font-extrabold text-white">
                    실제 기록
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
                    todayComparison.runCount > 1 ? `${todayComparison.runCount}건 합산` : null,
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
              {showStrength ? (
                <div data-testid="my-plan-today-import">
                  <button
                    type="button"
                    data-testid="my-plan-today-import-btn"
                    data-locked={importLocked ? "1" : "0"}
                    disabled={importLocked}
                    aria-disabled={importLocked}
                    onClick={() => openImportPicker(today)}
                    className={
                      "mt-2 flex h-10 w-full items-center justify-center gap-1 rounded-xl px-3 text-[12.5px] font-extrabold transition " +
                      (importLocked
                        ? "cursor-not-allowed border border-slate-200 bg-slate-100 text-slate-400"
                        : "border border-blue-200 bg-blue-50/80 text-blue-700 hover:bg-blue-100")
                    }
                  >
                    ＋ 보강운동 불러오기
                    {!importLocked && (importsByDate[today] ?? []).length > 0 ? (
                      <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold text-white tabular-nums">
                        {(importsByDate[today] ?? []).length}개 담음
                      </span>
                    ) : null}
                  </button>
                  {importLocked ? (
                    <p
                      data-testid="my-plan-today-import-lock"
                      className="mt-1 text-center text-[10px] leading-relaxed font-semibold text-slate-400"
                    >
                      {STRENGTH_IMPORT_ADMIN_LOCK_MESSAGE}
                    </p>
                  ) : null}
                </div>
              ) : null}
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
                {savingDate === today ? "저장 중…" : todayDone ? "오늘 완료 ✓ (다시 누르면 해제)" : "오늘 훈련 완료 체크"}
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
                      <span className="text-[10.5px] leading-none font-extrabold text-emerald-700">오늘의 영양 팁</span>
                      <span className="text-[10px] leading-none font-bold text-emerald-600/80">
                        {todayNutritionTip.title}
                      </span>
                    </span>
                    <span className="mt-1 block text-[11px] leading-snug font-semibold break-keep text-slate-700">
                      {todayNutritionTip.headline}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[10px] font-bold text-emerald-700">
                    {nutritionOpen ? "접기 ▴" : "펼치기 ▾"}
                  </span>
                </button>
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
          <p className="mt-2 text-[12.5px] font-semibold text-slate-600">오늘은 이 플랜의 스케줄 날짜가 아니에요.</p>
        )}
        {error ? (
          <p data-testid="my-plan-check-error" className="mt-2 text-[11.5px] font-semibold text-rose-600">
            {error}
          </p>
        ) : null}
      </section>

      {/* 탭 — 스케줄 | 페이스 & 코칭 가이드 */}
      <div role="tablist" aria-label="맞춤 훈련 보기" className="grid grid-cols-2 gap-1 rounded-xl bg-sky-100/70 p-1">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "schedule"}
          data-testid="my-plan-tab-schedule"
          onClick={() => setTab("schedule")}
          className={
            "h-9 rounded-lg text-[12.5px] font-bold transition-colors " +
            (tab === "schedule" ? "bg-white text-sky-700 shadow-sm" : "text-slate-500 hover:text-slate-700")
          }
        >
          📅 스케줄
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "guide"}
          data-testid="my-plan-tab-guide"
          onClick={() => setTab("guide")}
          className={
            "h-9 rounded-lg text-[12.5px] font-bold transition-colors " +
            (tab === "guide" ? "bg-white text-sky-700 shadow-sm" : "text-slate-500 hover:text-slate-700")
          }
        >
          🏃 페이스 &amp; 코칭 가이드
        </button>
      </div>

      {tab === "schedule" ? (
        <div className="space-y-4" data-testid="my-plan-schedule-wrap">
        <section className="rounded-2xl border border-sky-100 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.05)] sm:p-4" data-testid="my-plan-schedule">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[13.5px] font-extrabold text-slate-900">훈련 달력</h2>
            {isAdmin ? (
              <div className="inline-flex rounded-lg bg-sky-100/70 p-0.5" role="group" aria-label="달력 보기">
                <button
                  type="button"
                  data-testid="my-plan-cal-week"
                  aria-pressed={calView === "week"}
                  onClick={() => setCalView("week")}
                  className={
                    "h-7 rounded-md px-2.5 text-[11.5px] font-bold transition " +
                    (calView === "week" ? "bg-white text-sky-700 shadow-sm" : "text-slate-500")
                  }
                >
                  주간 달력
                </button>
                <button
                  type="button"
                  data-testid="my-plan-cal-month"
                  aria-pressed={calView === "month"}
                  onClick={() => setCalView("month")}
                  className={
                    "h-7 rounded-md px-2.5 text-[11.5px] font-bold transition " +
                    (calView === "month" ? "bg-white text-sky-700 shadow-sm" : "text-slate-500")
                  }
                >
                  월간 달력
                </button>
              </div>
            ) : (
              <span
                data-testid="my-plan-cal-week-only"
                className="inline-flex h-7 items-center rounded-lg bg-sky-50 px-2.5 text-[11px] leading-none font-bold text-sky-700"
              >
                주간 달력
              </span>
            )}
          </div>
          {isAdmin ? (
            <p
              data-testid="my-plan-admin-gate-note"
              className="mt-1.5 text-[10px] leading-snug font-semibold text-slate-400"
            >
              🔎 관리자 보기 — 회원 화면에서는 월간 달력이 숨겨지고, 다음 주 훈련은 토요일 18:00에 열려요.
            </p>
          ) : null}

          {week.coachNote ? (
            <div
              data-testid="my-plan-coach-note"
              className="mt-3 rounded-2xl border border-blue-200 bg-blue-50/70 px-3 py-2.5"
            >
              <p className="text-[11px] font-extrabold text-blue-700">💬 코치님 이번 주 메모 · {week.index}주차</p>
              <p className="mt-0.5 text-[12.5px] leading-relaxed font-semibold break-keep text-slate-800">{week.coachNote}</p>
            </div>
          ) : null}

          {effectiveCalView === "week" ? (
            <div className="mt-3" data-testid="my-plan-week-view">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  data-testid="my-plan-week-prev"
                  aria-label="이전 주"
                  disabled={week.index <= plan.plan.weeks[0].index}
                  onClick={() => {
                    setWeekLockNotice(null);
                    setWeekIndex(Math.max(plan.plan.weeks[0].index, week.index - 1));
                  }}
                  className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
                >
                  ← 이전 주
                </button>
                <div className="min-w-0 text-center">
                  <p className="truncate text-[13px] font-extrabold text-slate-900">
                    {week.index}주차 · {week.theme}
                  </p>
                  <p className="truncate text-[10.5px] font-semibold text-slate-500 tabular-nums">
                    {compactDate(week.startDate)}~{compactDate(week.endDate)} · {formatPlanKm(week.totalKm)}
                    {week.isDeload ? " · 디로딩" : ""}
                  </p>
                </div>
                {nextWeekLocked ? (
                  <button
                    type="button"
                    data-testid="my-plan-week-next"
                    data-locked="1"
                    aria-label="다음 주 — 토요일 저녁 18:00 공개"
                    title="다음 주 훈련은 토요일 저녁 18:00에 공개돼요"
                    onClick={() =>
                      setWeekLockNotice(
                        `다음 주 훈련은 ${nextReleaseLabel ?? "토요일 저녁 18:00"}에 공개돼요. 그때까지 이번 주 훈련에 집중해 주세요.`,
                      )
                    }
                    className="h-8 shrink-0 rounded-lg border border-sky-100 bg-sky-50/70 px-1.5 text-[10px] font-extrabold whitespace-nowrap text-sky-600/90 tabular-nums"
                  >
                    🔒 토요일 저녁 공개
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="my-plan-week-next"
                    aria-label="다음 주"
                    disabled={!hasNextVisibleWeek}
                    onClick={() => {
                      setWeekLockNotice(null);
                      setWeekIndex(Math.min(lastReleasedWeekIndex, week.index + 1));
                    }}
                    className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
                  >
                    다음 주 →
                  </button>
                )}
              </div>

              {/* 069 — 이 주의 대회 연결 배지: 서브 대회(훈련 연결) · 메인 대회 */}
              {week.days.some((d) => d.isSubRace) || week.days.some((d) => d.isRace) ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5" data-testid="my-plan-week-race-badges">
                  {week.days.some((d) => d.isSubRace) ? (
                    <>
                      <span
                        data-testid="week-subrace-badge"
                        className="inline-flex items-center rounded-full border border-sky-500 bg-sky-600 px-2 py-0.5 text-[10px] leading-none font-extrabold text-white"
                      >
                        🏁 서브 대회 (훈련 연결)
                      </span>
                      {week.days.some((d) => d.raceAdjust === "mini_taper") ? (
                        <span
                          data-testid="week-minitaper-badge"
                          className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] leading-none font-bold text-sky-700"
                        >
                          직전 미니 테이퍼 · 직후 회복 자동 조절
                        </span>
                      ) : null}
                    </>
                  ) : null}
                  {week.days.some((d) => d.isRace) ? (
                    <span
                      data-testid="week-mainrace-badge"
                      className="inline-flex items-center rounded-full border border-red-600 bg-red-600 px-2 py-0.5 text-[10px] leading-none font-extrabold text-white"
                    >
                      🏆 메인 대회
                    </span>
                  ) : null}
                </div>
              ) : null}

              {weekLockNotice ? (
                <p
                  data-testid="my-plan-week-lock-notice"
                  className="mt-2 rounded-xl border border-sky-100 bg-sky-50 px-3 py-2 text-[11px] leading-snug font-bold break-keep text-sky-800"
                >
                  🔒 {weekLockNotice}
                </p>
              ) : null}

              {/* 주간 근력 빈도 · 운동생리학 근거 1줄 (070 — 러닝만 배정 회원에게는 숨김) */}
              {showStrength && weekStrengthPlan ? (
                <p
                  data-testid="my-plan-week-why"
                  className="mt-2 rounded-xl border border-sky-100 bg-sky-50/70 px-2.5 py-1.5 text-[10.5px] leading-snug font-semibold break-keep text-slate-600"
                >
                  🧪 {weekStrengthPlan.whyLine}
                </p>
              ) : null}

              <div className="mt-2 grid grid-cols-7 gap-1" data-testid="my-plan-week-grid">
                {week.days.map((day, i) => (
                  <div key={day.date} className="min-w-0">
                    <p className="mb-1 text-center text-[9.5px] font-bold text-slate-400">{WEEKDAYS_KO[i] ?? day.weekday}</p>
                    <CalendarDayCell
                      day={day}
                      dateLabel={dayNumberLabel(day.date, i > 0 ? week.days[i - 1].date : null)}
                      isToday={day.date === today}
                      completed={completedSet.has(day.date)}
                      hasStrength={Boolean(strengthByDate.byDate.get(day.date)?.dayPlan.hasStrength)}
                      actual={actualsByDate[day.date] ?? null}
                      onOpen={openDay}
                    />
                  </div>
                ))}
              </div>
              <p className="mt-2 rounded-xl bg-sky-50 px-3 py-2 text-[11.5px] leading-relaxed text-slate-600">
                {week.focus}
              </p>
            </div>
          ) : (
            <div className="mt-3" data-testid="my-plan-month-view">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  data-testid="my-plan-month-prev"
                  aria-label="이전 달"
                  disabled={monthIdx <= 0}
                  onClick={() => setMonthKey(monthKeys[Math.max(0, monthIdx - 1)] ?? monthKey)}
                  className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
                >
                  ← 이전 달
                </button>
                <p className="text-[13px] font-extrabold text-slate-900 tabular-nums">
                  {Number(monthKey.slice(0, 4))}년 {Number(monthKey.slice(5, 7))}월
                </p>
                <button
                  type="button"
                  data-testid="my-plan-month-next"
                  aria-label="다음 달"
                  disabled={monthIdx < 0 || monthIdx >= monthKeys.length - 1}
                  onClick={() => setMonthKey(monthKeys[Math.min(monthKeys.length - 1, monthIdx + 1)] ?? monthKey)}
                  className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
                >
                  다음 달 →
                </button>
              </div>

              <div className="mt-2 grid grid-cols-7 gap-1">
                {WEEKDAYS_KO.map((w) => (
                  <p key={w} className="text-center text-[9.5px] font-bold text-slate-400">
                    {w}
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
                        <div
                          key={cell.dateKey}
                          className="flex min-h-[54px] items-start justify-start rounded-lg border border-slate-100 bg-slate-50/40 px-1 py-1 text-[9.5px] font-bold text-slate-300"
                        >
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
          )}

          {/* 범례 */}
          <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] font-semibold text-slate-500">
            {(["easy", "tempo", "threshold", "interval", "long", "race", "rest"] as const).map((k) => (
              <span key={k} className="inline-flex items-center gap-1">
                <span className={`h-2 w-2 rounded-full ${planKindStyle(k).dot}`} />
                {planKindShortLabel(k)}
              </span>
            ))}
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-sky-500" />
              포인트
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="flex h-3 w-3 items-center justify-center rounded-full bg-emerald-500 text-[7px] leading-none font-extrabold text-white">✓</span>
              완료
            </span>
            {showStrength ? <span className="inline-flex items-center gap-1">💪 보강 있음</span> : null}
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
              실제 기록
            </span>
          </div>
          <p className="mt-2 text-[10.5px] leading-relaxed text-slate-400">
            {showStrength
              ? "날짜를 누르면 세부 세트 · 근력·보강 루틴 · 코칭 메모를 볼 수 있어요. 파란 점은 가민·업로드 실제 기록이 있는 날이에요."
              : "날짜를 누르면 세부 세트 · 코칭 메모를 볼 수 있어요. 파란 점은 가민·업로드 실제 기록이 있는 날이에요."}
          </p>
        </section>

        {/* 주간 컨디션 피드백 — 현재 공개 주차 아래에 노출 */}
        <section
          data-testid="weekly-feedback-card"
          className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 via-white to-blue-50/60 p-3 sm:p-4"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="text-[13.5px] font-extrabold text-slate-900">
              🗣️ {currentWeekNumber}주차 컨디션 피드백
            </h2>
            {initialFeedback?.submittedAt ? (
              <span data-testid="feedback-saved-badge" className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] leading-none font-extrabold text-emerald-700">
                보냈어요 ✓
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-[11px] leading-relaxed font-semibold text-slate-500">
            이번 주 몸 상태를 알려 주면 코치님이 다음 주 훈련을 다듬어 공개해요. 언제든 다시 보낼 수 있어요.
          </p>
          <div className="mt-2.5 grid grid-cols-4 gap-1.5" role="group" aria-label="이번 주 컨디션 선택">
            {MEMBER_CONDITIONS.map((c) => (
              <button
                key={c}
                type="button"
                data-testid={`feedback-cond-${c}`}
                aria-pressed={feedbackCondition === c}
                onClick={() => setFeedbackCondition(c)}
                className={
                  "h-11 rounded-xl border text-[11.5px] font-extrabold transition active:scale-95 " +
                  (feedbackCondition === c
                    ? c === "pain"
                      ? "border-rose-400 bg-rose-50 text-rose-700 ring-2 ring-rose-200"
                      : c === "tired"
                        ? "border-amber-400 bg-amber-50 text-amber-800 ring-2 ring-amber-200"
                        : "border-blue-500 bg-blue-50 text-blue-700 ring-2 ring-blue-200"
                    : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                }
              >
                {MEMBER_CONDITION_LABELS[c]}
              </button>
            ))}
          </div>
          <input
            type="text"
            data-testid="feedback-memo"
            value={feedbackMemo}
            onChange={(e) => setFeedbackMemo(e.target.value)}
            maxLength={300}
            placeholder="한 줄 메모 (예: 무릎이 살짝 뻑뻑해요 / 잘 달렸어요!)"
            className="mt-2 h-10 w-full rounded-xl border border-sky-200 bg-white px-3 text-[12.5px] font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400"
          />
          <button
            type="button"
            data-testid="feedback-submit"
            disabled={!feedbackCondition || feedbackBusy}
            onClick={() => void submitFeedback()}
            className="mt-2 h-11 w-full rounded-xl bg-blue-600 text-[13px] font-extrabold text-white shadow-[0_10px_20px_-12px_rgba(37,99,235,0.9)] transition hover:bg-blue-700 disabled:opacity-50"
          >
            {feedbackBusy ? "보내는 중…" : initialFeedback?.submittedAt ? "피드백 다시 보내기" : "피드백 보내기"}
          </button>
          {feedbackToast ? (
            <p data-testid="feedback-toast" className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11.5px] font-bold text-emerald-700">
              {feedbackToast}
            </p>
          ) : null}
          {feedbackError ? (
            <p data-testid="feedback-error" className="mt-2 text-[11.5px] font-semibold text-rose-600">
              {feedbackError}
            </p>
          ) : null}
        </section>

          {/* 다음 미공개 주차 — 잠금 카드 */}
        {plan.nextLockedWeek ? (
          <section
            data-testid="my-plan-locked-next"
            className="rounded-2xl border border-dashed border-sky-300 bg-sky-50/50 px-4 py-4 text-center"
          >
            <span className="text-[24px]" aria-hidden="true">🔒</span>
            {isAdmin ? (
              <>
                <p className="mt-1 text-[13px] leading-snug font-extrabold break-keep text-slate-800">
                  {plan.nextLockedWeek}주차 훈련은 이번 주 컨디션 반영 후 코치님이 공개해요
                </p>
                <p className="mt-1 text-[11px] font-semibold text-slate-500 tabular-nums">
                  지금은 {plan.releasedUntilWeek}주차까지 공개 · 남은 {plan.lockedWeeksCount}주차
                </p>
              </>
            ) : (
              <>
                <p
                  data-testid="my-plan-locked-next-title"
                  className="mt-1 text-[13px] leading-snug font-extrabold break-keep text-slate-800"
                >
                  {plan.nextLockedWeek}주차 훈련은 토요일 저녁 18:00에 공개돼요
                </p>
                <p
                  data-testid="my-plan-locked-next-detail"
                  className="mt-1 text-[11px] font-semibold text-slate-500 tabular-nums"
                >
                  {nextReleaseLabel ? `${nextReleaseLabel} 공개 · ` : "토요일 18:00 공개 · "}
                  지금은 {plan.releasedUntilWeek}주차까지 · 남은 {plan.lockedWeeksCount}주차
                </p>
              </>
            )}
          </section>
        ) : null}
        </div>
      ) : (
        <section
          data-testid="my-plan-guide"
          className="min-w-0 rounded-2xl border border-sky-100 bg-gradient-to-b from-sky-50 via-white to-sky-50/70 p-3 sm:p-4"
        >
          <div className="mb-3 px-1">
            <h2 className="text-[14px] font-extrabold text-slate-900">트레이닝 랩 페이스 &amp; 코칭 가이드</h2>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">
              이 플랜은 목표 기록과 현재 체력(트레이닝 랩 지수 · VDOT®)을 기준으로 계산됐어요. E·M·T·I·R 페이스와 심박 구간을 확인하세요.
            </p>
          </div>
          <PlannerOverview
            plan={plan.plan}
            totalPeriod={{ startDate: plan.startDate, endDate: plan.raceDate, weeksCount: plan.weeks }}
          />
        </section>
      )}

      {/* 날짜 클릭 → 세부 세트·보강·코칭 메모 바텀시트 */}
      {selectedDate && selectedDay ? (
        <div
          className="fixed inset-0 z-[120] flex items-end justify-center bg-slate-900/45 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="훈련 상세"
          data-testid="my-plan-day-sheet-overlay"
          onClick={() => setSelectedDate(null)}
        >
          <div
            data-testid="my-plan-day-sheet"
            className={
              // 상단 고정 · 높이 고정 — 어떤 날짜로 넘겨도 시트 위쪽 좌표(14svh)와 아래쪽 끝(뷰포트 하단)이 흔들리지 않는다.
              // 내용이 긴 날은 시트가 커지는 대신 안쪽 본문(my-plan-day-sheet-body)만 스크롤된다.
              "flex h-[86svh] max-h-[780px] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl" +
              (sheetDragging ? " select-none" : "")
            }
            style={{
              touchAction: "pan-y",
              transform: sheetDragX !== 0 ? `translateX(${sheetDragX}px)` : undefined,
              transition: sheetDragging ? "none" : "transform 0.2s ease-out",
            }}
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
            <div
              key={selectedDate}
              data-testid="my-plan-day-sheet-content"
              data-slide-dir={sheetDir === 1 ? "next" : "prev"}
              className="flex min-h-0 flex-1 flex-col"
              style={{
                animation: `${sheetDir === 1 ? "plan-sheet-in-right" : "plan-sheet-in-left"} 0.24s cubic-bezier(0.22, 1, 0.36, 1) backwards`,
              }}
            >
            {/* 상단 고정 헤더 — 전날/다음 날 네비게이션 · 종류 배지 · 제목 · 닫기 (본문을 스크롤해도 제자리) */}
            <div data-testid="my-plan-day-sheet-head" className="shrink-0 px-4 pt-4 sm:px-5 sm:pt-5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="my-plan-day-sheet-prev"
                    aria-label={prevPlanDay ? `전날 스케줄 (${compactDate(prevPlanDay.date)})` : "전날 없음"}
                    title={prevPlanDay ? `전날 · ${compactDate(prevPlanDay.date)}` : "플랜 첫날이에요"}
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
                    {formatPlanDateLong(selectedDay.date)}
                    {selectedWeek ? ` · ${selectedWeek.index}주차 · ${selectedWeek.phaseName}` : ""}
                  </p>
                  <button
                    type="button"
                    data-testid="my-plan-day-sheet-next"
                    aria-label={nextPlanDay ? `다음 날 스케줄 (${compactDate(nextPlanDay.date)})` : "다음 날 없음"}
                    title={nextPlanDay ? `다음 날 · ${compactDate(nextPlanDay.date)}` : "플랜 마지막 날이에요"}
                    disabled={!nextPlanDay}
                    onClick={() => goAdjacentDay(1)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-sky-200 bg-white text-[17px] leading-none font-extrabold text-sky-700 transition hover:bg-sky-50 active:scale-95 disabled:cursor-not-allowed disabled:border-slate-100 disabled:text-slate-300 disabled:hover:bg-white"
                  >
                    ›
                  </button>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] leading-none font-bold ${
                      selectedDay.isSubRace
                        ? "border-sky-500 bg-sky-600 text-white"
                        : planKindStyle(selectedDay.kind).chip
                    }`}
                  >
                    {selectedDay.isSubRace ? "🏁 서브 대회 (훈련 연결)" : selectedDay.kindLabel}
                  </span>
                  {selectedDay.isKey && !selectedDay.isRace && !selectedDay.isSubRace ? (
                    <span className="rounded-full bg-sky-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">포인트</span>
                  ) : null}
                  {selectedDay.isRace ? (
                    <span
                      data-testid="day-sheet-mainrace-badge"
                      className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white"
                    >
                      🏆 메인 대회
                    </span>
                  ) : null}
                  {selectedDay.isSubRace && selectedDay.subRaceIntensity ? (
                    <span
                      data-testid="day-sheet-subrace-intensity"
                      className="rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] leading-none font-bold text-sky-700"
                    >
                      {SUB_RACE_INTENSITY_LABELS[selectedDay.subRaceIntensity]}
                    </span>
                  ) : null}
                  {selectedDay.raceAdjust ? (
                    <span
                      data-testid="day-sheet-race-adjust"
                      className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] leading-none font-bold text-amber-700"
                    >
                      {selectedDay.raceAdjust === "mini_taper"
                        ? "서브 대회 미니 테이퍼"
                        : selectedDay.raceAdjust === "post_recovery"
                          ? "서브 대회 후 회복"
                          : "서브 대회 직후 거리 축소"}
                    </span>
                  ) : null}
                </div>
                <h3 className="mt-1.5 text-[16px] leading-snug font-extrabold break-keep text-slate-900">{selectedDay.title}</h3>
              </div>
              <button
                type="button"
                data-testid="my-plan-day-sheet-close"
                aria-label="닫기"
                onClick={() => setSelectedDate(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-[15px] font-bold text-slate-500 hover:bg-slate-50"
              >
                ✕
              </button>
            </div>
            </div>

            {/* 내부 스크롤 본문 — 세부 세트·실제 기록·보강 루틴·메모. 내용 길이와 무관하게 시트 틀(상단·하단)은 고정 */}
            <div
              data-testid="my-plan-day-sheet-body"
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3 sm:px-5"
            >
            {selectedDay.main.length > 0 ? (
              <ul className="mt-3 space-y-1 text-[12.5px] leading-relaxed text-slate-700">
                {selectedDay.main.map((line, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-sky-400" />
                    <span className="min-w-0 break-keep">{line}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="mt-3 flex flex-wrap gap-1.5">
              {selectedDay.kind !== "rest" ? (
                <MetricChip tone="slate">
                  📏 {formatPlanKm(selectedDay.distanceKm)}
                  {selectedDay.durationMin ? ` · ⏱ ${formatPlanDurationLabel(selectedDay.durationMin)}` : ""}
                </MetricChip>
              ) : null}
              {selectedDay.paceText ? <MetricChip>페이스 {selectedDay.paceText}</MetricChip> : null}
              {selectedDay.hrText ? <MetricChip tone="rose">심박 {selectedDay.hrText}</MetricChip> : null}
            </div>

            {/* 계획 vs 실제 1줄 비교 (읽기 전용) */}
            {selectedComparison ? (
              <div
                data-testid="my-plan-sheet-actual"
                className="mt-2.5 rounded-xl border border-blue-200 bg-blue-50/60 px-3 py-2"
              >
                <p className="text-[11.5px] leading-snug font-extrabold break-keep text-blue-900 tabular-nums">
                  {formatPlanActualLine(selectedComparison)}
                </p>
                <p className="mt-0.5 text-[10.5px] leading-snug font-semibold text-slate-500 tabular-nums">
                  {[
                    formatDurationKorean(selectedComparison.durationSec),
                    formatPacePerKm(selectedComparison.avgPaceSecPerKm),
                    selectedComparison.runCount > 1 ? `${selectedComparison.runCount}건 합산` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            ) : null}

            {showStrength ? (
            <>
            {selectedRoutine ? (
              <div className="mt-2.5">
                <StrengthRoutineCard
                  routine={selectedRoutine}
                  doneKeys={selectedDoneKeys}
                  onToggleExercise={(key) => toggleStrengthDone(selectedDate, key)}
                  defaultOpen
                  coachMemo={selectedStrength?.hasStrength ? selectedDay.strength : null}
                  soreParts={sorePartsByDate[selectedDate] ?? []}
                  onToggleSorePart={(key) => toggleSorePart(selectedDate, key)}
                  onClearSoreParts={() => clearSoreParts(selectedDate)}
                  onRemoveExercise={(ex) => {
                    if (ex.exerciseId) removeImported(selectedDate, ex.exerciseId);
                  }}
                  guideOverrides={guideOverrides}
                  onGuideOverrideChange={handleGuideOverrideChange}
                  motionOverrides={motionOverrides}
                  onMotionOverrideChange={handleMotionOverrideChange}
                  canEditGuide={isAdmin}
                />
              </div>
            ) : selectedOffNotice ? (
              <div
                data-testid="my-plan-sheet-strength-off"
                className="mt-2.5 rounded-2xl border border-slate-200 bg-slate-50/80 px-3 py-2.5"
              >
                <p className="text-[12px] leading-snug font-extrabold text-slate-700">{selectedOffNotice.title}</p>
                <p className="mt-0.5 text-[10.5px] leading-snug font-semibold break-keep text-slate-500">
                  {selectedOffNotice.detail}
                </p>
                {selectedOffNotice.optional ? (
                  <span className="mt-1.5 inline-flex items-center rounded-full bg-sky-50 px-2 py-0.5 text-[10px] leading-none font-bold text-sky-700">
                    {selectedOffNotice.optional}
                  </span>
                ) : null}
              </div>
            ) : null}
            {showStrength ? (
              <div className="mt-2" data-testid="my-plan-sheet-import">
                <button
                  type="button"
                  data-testid="my-plan-sheet-import-btn"
                  data-locked={importLocked ? "1" : "0"}
                  disabled={importLocked}
                  aria-disabled={importLocked}
                  onClick={() => openImportPicker(selectedDate)}
                  className={
                    "flex h-10 w-full items-center justify-center gap-1 rounded-xl px-3 text-[12.5px] font-extrabold transition " +
                    (importLocked
                      ? "cursor-not-allowed border border-slate-200 bg-slate-100 text-slate-400"
                      : "border border-blue-200 bg-blue-50/80 text-blue-700 hover:bg-blue-100")
                  }
                >
                  ＋ 보강운동 불러오기
                  {!importLocked && (importsByDate[selectedDate] ?? []).length > 0 ? (
                    <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold text-white tabular-nums">
                      {(importsByDate[selectedDate] ?? []).length}개 담음
                    </span>
                  ) : null}
                </button>
                <p
                  data-testid="my-plan-sheet-import-note"
                  className="mt-1 text-center text-[10px] leading-relaxed font-semibold text-slate-400"
                >
                  {importLocked
                    ? STRENGTH_IMPORT_ADMIN_LOCK_MESSAGE
                    : "영상 보관함에서 1개 이상 골라 이 날 루틴에 바로 추가할 수 있어요"}
                </p>
              </div>
            ) : null}
            </>
            ) : null}
            {selectedDay.note ? (
              <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[11.5px] leading-relaxed text-slate-600">
                ※ {selectedDay.note}
              </p>
            ) : null}
            {selectedWeek ? (
              <div className="mt-2 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2">
                <p className="text-[10.5px] font-extrabold text-sky-700">이번 주 코칭 메모 · {selectedWeek.theme}</p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-600">{selectedWeek.focus}</p>
                <p className="mt-1 text-[10.5px] font-semibold text-slate-400">
                  주간 거리 {formatPlanKm(selectedWeek.totalKm)} · 체중 가이드 {selectedWeek.weightKg}kg
                </p>
              </div>
            ) : null}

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
                  ? "저장 중…"
                  : selectedDone
                    ? "완료 ✓ (다시 누르면 해제)"
                    : "이 날 완료 체크"}
              </button>
              <Link
                href="/home"
                className="inline-flex h-10 items-center justify-center rounded-xl border border-sky-200 bg-white px-3 text-[12px] font-bold text-sky-700 hover:bg-sky-50"
              >
                홈으로
              </Link>
            </div>
            <p
              data-testid="my-plan-day-sheet-swipe-hint"
              className="mt-2.5 text-center text-[10px] leading-relaxed font-semibold text-slate-400"
            >
              ‹ › 버튼 · 좌우 스와이프 · 키보드 ← → 로 전날·다음 날을 넘겨 볼 수 있어요
            </p>
            </div>
          </div>
        </div>
      ) : null}

      {/* 보강운동 불러오기 피커 — 관리자 전용 · 날짜 상세 시트·오늘의 루틴 위에 뜨는 영상 보관함 선택 모달 */}
      {showStrength && showLibraryTools && importPickerDate ? (
        <StrengthImportPickerModal
          dateLabel={compactDateLabel(importPickerDate)}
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
          canEditGuide={isAdmin}
        />
      ) : null}
    </div>
  );
}
