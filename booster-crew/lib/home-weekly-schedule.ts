/**
 * /home 하단 「이번 주 훈련 스케줄 ↔ 최근 대회」 슬라이드 1번(주간 스케줄) 데이터 모델
 *
 *  · 로그인 회원의 현재 활성 플랜(MemberAssignedPlan — /my-plan 과 같은 loadMemberAssignedPlan 결과)에서
 *    오늘(KST)이 속한 주차의 월~일 러닝 스케줄만 컴팩트하게 추린다.
 *  · 주차 공개 게이트(매주 토요일 18:00 KST — 066)는 loadMemberAssignedPlan 이 이미 적용해
 *    plan.plan.weeks 에서 미공개 주차를 제거한 상태로 넘어온다. 이 헬퍼는 추가로
 *    · 오늘(KST)이 startDate 보다 앞이면 upcoming(시작 D-N 안내)
 *    · 오늘(KST)이 속한 주차가 아직 공개 범위(releasedUntilWeek) 밖이거나 데이터가 없으면 locked(공개 시각 안내)
 *    로만 내려주고, 미공개 주차의 날짜·제목·거리·세션은 어떤 상태에서도 노출하지 않는다.
 *  · 근력·보강운동(d.strength)은 쓰지 않는다 — 러닝 스케줄(종류·제목·거리)만 담는다.
 *  · 순수 함수(DB 접근 없음) — 서버 컴포넌트와 단위 테스트가 같은 함수를 쓴다.
 */
import type { MemberAssignedPlan } from "@/lib/assigned-training-plans";
import { diffDateKeys, isDateKey, weekdayOfDateKey } from "@/lib/kst";
import type { PlannerDayKind } from "@/lib/training-planner";

export type HomeWeeklyDayModel = {
  /** YYYY-MM-DD */
  date: string;
  /** 0=월 … 6=일 (월요일 시작) */
  weekday: number;
  month: number;
  day: number;
  kind: PlannerDayKind;
  isToday: boolean;
  isRest: boolean;
  isRace: boolean;
  /** 핵심(포인트) 훈련 — 템포·역치·인터벌·LSD 등 */
  isKey: boolean;
  /** 완료 체크(plan.completedDates)가 있는 날 */
  isDone: boolean;
  distanceKm: number;
  /** 한 줄 세션 요약 — 휴식일은 빈 문자열 */
  summary: string;
  /** 제목에 거리가 이미 들어 있지 않을 때만 보여 줄 보조 거리 라벨(예: "13.3km") */
  distanceLabel: string | null;
};

export type HomeWeeklyScheduleModel =
  | { state: "empty" }
  | {
      state: "upcoming";
      planId: string;
      planTitle: string;
      startDate: string;
      /** 시작일까지 남은 일수(≥1) */
      daysUntilStart: number;
      raceDate: string;
    }
  | {
      state: "locked";
      planId: string;
      planTitle: string;
      /** 다음 미공개 주차가 열리는 시각(UTC ms) — 없으면 null */
      nextReleaseAtMs: number | null;
      raceDate: string;
    }
  | {
      state: "schedule";
      planId: string;
      planTitle: string;
      weekIndex: number;
      totalWeeks: number;
      weekStart: string;
      weekEnd: string;
      /** 이번 주 계획 거리 합(km) */
      weeklyKm: number;
      doneCount: number;
      dayCount: number;
      days: HomeWeeklyDayModel[];
      raceDate: string;
    };

/** 제목 안에 이미 거리(km)가 들어 있는지 — "이지런 11km + 스트라이드", "LSD 24.5km (후반 빌드업)" */
const KM_IN_TITLE_RE = /\d+(?:[.,]\d+)?\s*km/i;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function datePart(value: unknown): string {
  return String(value ?? "").trim().slice(0, 10);
}

/**
 * /home 슬라이드 1번 데이터 생성.
 * @param args.plan loadMemberAssignedPlan(db, member.id, today, { isAdmin }) 결과 (없으면 null)
 * @param args.todayKst 오늘 KST 날짜 키(YYYY-MM-DD)
 * @param args.isAdmin 플랫폼 관리자 — 공개 범위 게이트를 적용하지 않는다(전체 검수용)
 */
export function buildHomeWeeklySchedule(args: {
  plan: MemberAssignedPlan | null | undefined;
  todayKst: string;
  isAdmin?: boolean;
}): HomeWeeklyScheduleModel {
  const plan = args?.plan ?? null;
  if (!plan) return { state: "empty" };

  const todayKst = datePart(args.todayKst);
  const startDate = datePart(plan.startDate);
  const raceDate = datePart(plan.raceDate);
  const planId = String(plan.id ?? "");
  const planTitle = String(plan.title ?? "");

  // 1) 플랜 시작 전 — 시작 D-N 안내
  if (isDateKey(todayKst) && isDateKey(startDate) && todayKst < startDate) {
    return {
      state: "upcoming",
      planId,
      planTitle,
      startDate,
      daysUntilStart: Math.max(1, diffDateKeys(todayKst, startDate)),
      raceDate,
    };
  }

  // 2) 오늘(KST)이 속한 '공개된' 주차 찾기
  //    · plan.plan.weeks 는 loadMemberAssignedPlan 이 토요일 18:00 KST 게이트로 이미 걸러 낸 공개 주차만 담는다.
  //    · 추가 방어: 일반 회원은 releasedUntilWeek 를 넘는 주차를 어떤 경우에도 보여 주지 않는다.
  const rawWeeks = Array.isArray(plan.plan?.weeks) ? plan.plan.weeks : [];
  const releasedUntilWeek = args.isAdmin
    ? Number.POSITIVE_INFINITY
    : Math.max(1, Math.floor(Number(plan.releasedUntilWeek ?? 1)) || 1);
  const week =
    rawWeeks.find((w) => {
      const ws = datePart(w?.startDate);
      const we = datePart(w?.endDate);
      const idx = Number(w?.index ?? 0);
      return isDateKey(ws) && isDateKey(we) && todayKst >= ws && todayKst <= we && idx <= releasedUntilWeek;
    }) ?? null;

  if (!week) {
    // 오늘이 플랜 기간 안이지만 이번 주차가 아직 공개되지 않았거나(시간 게이트), 주차 데이터를 찾지 못한 경우
    return {
      state: "locked",
      planId,
      planTitle,
      nextReleaseAtMs:
        typeof plan.nextReleaseAtMs === "number" && Number.isFinite(plan.nextReleaseAtMs)
          ? plan.nextReleaseAtMs
          : null,
      raceDate,
    };
  }

  const completed = new Set(
    (Array.isArray(plan.completedDates) ? plan.completedDates : []).map((d) => datePart(d)).filter(Boolean),
  );

  const rawDays = (Array.isArray(week.days) ? week.days : [])
    .map((d) => ({ day: d, date: datePart(d?.date) }))
    .filter((entry) => isDateKey(entry.date))
    .sort((a, b) => a.date.localeCompare(b.date));

  const days: HomeWeeklyDayModel[] = rawDays.map(({ day, date }) => {
    const kind = (day.kind ?? "easy") as PlannerDayKind;
    const isRest = kind === "rest";
    const distanceKm = round1(Math.max(0, Number(day.distanceKm) || 0));
    const title = String(day.title ?? "").trim();
    return {
      date,
      weekday: (weekdayOfDateKey(date) + 6) % 7, // 0=월 … 6=일
      month: Number(date.slice(5, 7)),
      day: Number(date.slice(8, 10)),
      kind,
      isToday: date === todayKst,
      isRest,
      isRace: Boolean(day.isRace) || kind === "race",
      isKey: Boolean(day.isKey),
      isDone: completed.has(date),
      distanceKm,
      summary: isRest ? "" : title,
      distanceLabel: !isRest && distanceKm > 0 && !KM_IN_TITLE_RE.test(title) ? `${distanceKm}km` : null,
    };
  });

  const weekIndex = Math.max(1, Math.floor(Number(week.index ?? 1)) || 1);
  const totalWeeks = Math.max(weekIndex, Math.floor(Number(plan.totalWeeks ?? plan.weeks ?? weekIndex)) || weekIndex);
  const totalFromDays = round1(days.reduce((sum, d) => sum + d.distanceKm, 0));
  const rawWeeklyKm = Number(week.totalKm);
  const weeklyKm = Number.isFinite(rawWeeklyKm) && rawWeeklyKm > 0 ? round1(rawWeeklyKm) : totalFromDays;

  return {
    state: "schedule",
    planId,
    planTitle,
    weekIndex,
    totalWeeks,
    weekStart: datePart(week.startDate),
    weekEnd: datePart(week.endDate),
    weeklyKm,
    doneCount: days.filter((d) => d.isDone).length,
    dayCount: days.length,
    days,
    raceDate,
  };
}
