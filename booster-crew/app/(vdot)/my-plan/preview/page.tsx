import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MyPlanView } from "@/components/my-plan-view";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { buildMemberAssignedPlan, type AssignedPlanRow } from "@/lib/assigned-training-plans";
import { summarizeActualLogs } from "@/lib/plan-actual-match";
import { previewMotionOverrides } from "@/lib/strength-motion-presets";
import { addDaysKey, buildTrainingPlan, type PlannerInput } from "@/lib/training-planner";
import { applyMemberRaceSetup, normalizeRaceSetupRequest, type RaceSetupRequest } from "@/lib/training-plan-race-setup";
import { DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS } from "@/lib/training-strength-library";
import type { RaceOptionLite } from "@/components/my-plan-race-setup";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = getMessages(await getRequestLocale()).myPlan;
  return {
    title: t.previewTitle,
    robots: { index: false, follow: false },
  };
}

/**
 * /my-plan/preview — QA·E2E 전용 결정론적 미리보기 (실DB·실회원 데이터 0)
 *  · Vercel production(VERCEL_ENV=production)에서는 404 — CI(로컬 next start)·개발에서만 열린다.
 *  · 고정 샘플 플랜(풀 3:30 · 2026-12-28 시작 · 17주) + 샘플 실제 기록으로
 *    390px 레이아웃·근력 로테이션·계획 vs 실제·영양 팁을 검증한다.
 *  · QA 전용: `?admin=1` 을 붙이면 관리자 화면(영상 보관함 링크 · ＋ 보강운동 불러오기 피커)을,
 *    기본은 일반 회원 화면(보관함 링크·불러오기 숨김 · 루틴 영상 모달만)을 결정론적으로 보여 준다.
 *  · 066 — 미리보기의 현재 시각은 PREVIEW_TODAY 12:00 KST 로 고정한다. 일반 회원은 토요일 18:00 KST
 *    공개 게이트로 1주차만 열리고(다음 주는 잠김 · 월간 달력 숨김), 관리자는 전체 17주차와 월간 달력을 본다.
 *  · 엘리트 코칭 엔진 2단계 — `?ankle=1` 이면 plan_json.eliteStrengthMode = true(⚡ 발목 탄성·짧은 접지 루틴)로 배정된
 *    상태를 재현한다(기본 OFF). `&week=6` 을 같이 주면 플랜 시작일을 그 주차만큼 당겨 「오늘」이 그 주차가 된다
 *    (도입 1~2주 이후 정상 처방·테이퍼 해제 등을 390px 로 검증하기 위한 QA 용).
 *  · 엘리트 코칭 엔진 3단계 — `?reds=yellow|orange|streak` 이면 그 주차(week)의 주간 피드백 신호 4종을 plan_json 루트
 *    weeklySignalsByWeek 에 심는다(기본 없음 = 정상 → 리퓨얼 카드 미표시). `streak` 은 `&week=2` 와 같이 써서
 *    2주 연속 2개↑(주황)을 재현한다. 모두 결정론적 QA 용이며 DB 쓰기는 없다.
 *  · 보강운동 공개/비공개 — 기본 숨김 15종을 뺀 공개 85종으로 추천 루틴을 만든다(회원 화면과 동일).
 */
const PREVIEW_TODAY = "2026-12-28";
/** 2026-12-28 12:00 KST = 2026-12-28 03:00 UTC — 2주차 공개(2027-01-02 18:00 KST) 전 */
const PREVIEW_NOW_MS = Date.UTC(2026, 11, 28, 3, 0, 0);

const PREVIEW_RACE_OPTIONS: RaceOptionLite[] = [
  { id: "preview-race-1", title: "2027 서울 국제마라톤", date: "2027-04-18", region: "서울", distances: ["full", "10km"] },
  { id: "preview-race-2", title: "2027 봄 하프마라톤", date: "2027-03-28", region: "경기", distances: ["half", "10km"] },
  { id: "preview-race-3", title: "2027 신년 10km 레이스", date: "2027-01-17", region: "서울", distances: ["10km"] },
  // 연관검색 E2E 용 — 「수원경기」 공백 무시 일치 · 메인 대회 이후(부산) 필터 확인
  { id: "preview-race-4", title: "2027 수원 경기 10km 마라톤", date: "2027-02-21", region: "경기 수원", distances: ["10km", "5km"] },
  { id: "preview-race-5", title: "2027 동탄 하프마라톤", date: "2027-03-07", region: "경기 화성", distances: ["half", "10km"] },
  { id: "preview-race-6", title: "2027 부산 국제마라톤", date: "2027-05-16", region: "부산", distances: ["full"] },
];

const PREVIEW_DEMO_RACE_SETUP: RaceSetupRequest = {
  event: "10k",
  mainName: "2027 봄 마라톤",
  mainDate: "2027-04-25",
  mainRaceId: null,
  subs: [
    { id: "sub-preview-1", name: "신년 10km", date: "2027-01-03", distance: "10k", intensity: "training" },
    { id: "sub-preview-2", name: "봄 하프", date: "2027-03-14", distance: "half", intensity: "check" },
  ],
};

function buildPreviewPlan(
  isAdmin: boolean,
  demo?: string,
  strengthOff = false,
  ankleOn = false,
  ankleWeek?: number,
  reds?: string,
  conditionDemo?: string,
) {
  const redsMode = reds === "yellow" || reds === "orange" || reds === "streak" ? reds : null;
  const weekShift = (ankleOn || redsMode) && ankleWeek != null && ankleWeek >= 1 ? Math.round(ankleWeek) : 1;
  const previewStartDate = weekShift > 1 ? addDaysKey(PREVIEW_TODAY, -(weekShift - 1) * 7) : PREVIEW_TODAY;
  const input: PlannerInput = {
    athleteName: "테스트회원",
    goalDistance: "full",
    goalSeconds: 3 * 3600 + 30 * 60,
    currentDistance: null,
    currentSeconds: null,
    weeklyKm: null,
    daysPerWeek: 5,
    pointDays: ["목", "일"],
    gender: "male",
    heightCm: 175,
    weightKg: 65,
    weightTier: "general",
    strengthLevel: 3,
    muscleCondition: "good",
    age: 40,
    bodyFatPct: null,
    maxHr: null,
    duration: "4m",
    startDate: previewStartDate,
  };
  let plan = buildTrainingPlan(input);
  // 070 — 미리보기 기본은 「러닝 + 근력·보강운동 포함」 배정을 재현한다(기존 E2E 유지).
  //       ?strength=off 이면 「러닝만」 배정(근력·보강운동 숨김)을 재현한다.
  plan.strengthIncluded = !strengthOff;
  // 엘리트 코칭 엔진 2단계 — ?ankle=1 이면 ⚡ 엘리트 탄력·발목 강성 모드 ON(러닝만이면 무시).
  plan.eliteStrengthMode = ankleOn && !strengthOff;
  // 엘리트 코칭 엔진 3단계 — ?reds=… 이면 주간 피드백 신호 4종을 심는다(결정론적 QA · DB 쓰기 0).
  //  · yellow: 신호 2개 · orange: 신호 3개 · streak: 직전 주차 2개 + 이번 주차 2개(2주 연속 2개↑ → 주황)
  if (redsMode === "yellow") {
    plan.weeklySignalsByWeek = {
      [String(weekShift)]: { sleep: true, morningFatigue: false, niggle: true, performanceDrop: false },
    };
  } else if (redsMode === "orange") {
    plan.weeklySignalsByWeek = {
      [String(weekShift)]: { sleep: true, morningFatigue: true, niggle: true, performanceDrop: false },
    };
  } else if (redsMode === "streak" && weekShift >= 2) {
    plan.weeklySignalsByWeek = {
      [String(weekShift - 1)]: { sleep: true, morningFatigue: false, niggle: false, performanceDrop: true },
      [String(weekShift)]: { sleep: true, morningFatigue: true, niggle: false, performanceDrop: false },
    };
  }
  let lastWeek = plan.weeks[plan.weeks.length - 1];
  let row: AssignedPlanRow = {
    id: "preview-plan",
    member_id: "preview-member",
    assigned_by: null,
    title: "풀 마라톤 3:30:00 (17주)",
    goal_event: "full",
    goal_time_sec: 3 * 3600 + 30 * 60,
    weeks: plan.weeksCount,
    start_date: previewStartDate,
    race_date: lastWeek.endDate,
    plan_json: plan,
    completed_dates: [],
    status: "active",
    delivery_mode: "full",
    released_until_week: plan.weeksCount,
    created_at: "2026-12-27T00:00:00.000Z",
    updated_at: "2026-12-27T00:00:00.000Z",
  };
  // E2E·QA 결정론 시연 — 10km 종목 + 서브 대회 2개(2027-01-03 10km · 2027-03-14 하프)로 다시 짠 상태
  if (demo === "10k-subs") {
    const normalized = normalizeRaceSetupRequest(PREVIEW_DEMO_RACE_SETUP, { today: PREVIEW_TODAY });
    if (normalized.ok) {
      const applied = applyMemberRaceSetup({
        plan,
        row: { start_date: row.start_date, race_date: row.race_date, weeks: row.weeks },
        request: normalized.value,
        today: PREVIEW_TODAY,
        nowIso: "2026-12-27T00:00:00.000Z",
        updatedBy: "member",
      });
      if (applied.ok) {
        plan = applied.plan;
        lastWeek = plan.weeks[plan.weeks.length - 1];
        row = {
          ...row,
          title: applied.title,
          goal_event: applied.goalEvent,
          goal_time_sec: applied.goalTimeSec,
          weeks: applied.weeks,
          start_date: applied.startDate,
          race_date: applied.raceDate,
          plan_json: plan,
        };
      }
    }
  }
  // QA·E2E 용 — 「내 훈련 플랜」(회원 셀프 생성) 화면 재현: 한 줄 요약 바·강도 4단계 컨트롤·스케줄표+페이스 코칭 가이드
  if (demo === "self") {
    plan.selfGenerated = true;
    plan.source = "self";
    plan.includeStrength = false;
    plan.strengthIncluded = false;
    plan.eliteStrengthMode = false;
    plan.intensityMode = "balanced";
    plan.conditionFeedback = "good";
    plan.weeks = plan.weeks.map((w) => ({
      ...w,
      days: w.days.map((d) => (d.strength != null ? { ...d, strength: null } : d)),
    }));
    plan.principles = plan.principles.filter((p) => p.id !== "strength");
    plan.raceSetup = {
      version: 1,
      event: "full",
      mainName: "2027 서울 국제마라톤",
      mainDate: row.race_date,
      mainRaceId: null,
      subs: [],
      updatedAt: "2026-12-27T00:00:00.000Z",
      updatedBy: "member",
    };
    row = {
      ...row,
      plan_json: plan,
      delivery_mode: "weekly",
      released_until_week: 1,
    };
  }
  // QA·E2E 용 — `?conditions=achilles|calf|plantar|stress_fracture|tired|good` 로 오늘(2026-12-28) 일별 컨디션 기록을 심는다.
  //  · buildMemberAssignedPlan 이 그 기록으로 다음 주(2주차)를 자동 조정하고, 회복 기간의 러닝 세션은 대체운동으로 바뀐다.
  const condArea = ["calf", "plantar", "achilles", "stress_fracture"].includes(String(conditionDemo ?? ""))
    ? (conditionDemo as "calf" | "plantar" | "achilles" | "stress_fracture")
    : null;
  const condGood = conditionDemo === "good";
  const condTired = conditionDemo === "tired";
  if (condArea || condGood || condTired) {
    plan.dailyConditionsByDate = {
      [PREVIEW_TODAY]: {
        date: PREVIEW_TODAY,
        condition: condArea ? "pain" : condTired ? "tired" : "good",
        symptoms: [],
        painAreas: condArea ? [condArea] : [],
        updatedAt: "2026-12-28T00:00:00.000Z",
      },
    };
  }
  return buildMemberAssignedPlan(row, PREVIEW_TODAY, { reviews: [], isAdmin, nowMs: PREVIEW_NOW_MS });
}

export default async function MyPlanPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ admin?: string; motion?: string; demo?: string; strength?: string; ankle?: string; week?: string; reds?: string; conditions?: string; hero?: string }>;
}) {
  if (process.env.VERCEL_ENV === "production") notFound();
  const sp = await searchParams;
  const isAdmin = sp.admin === "1";
  const hiddenIds = [...DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS];
  const ankleWeekRaw = Number(sp.week);
  const ankleWeek = Number.isInteger(ankleWeekRaw) && ankleWeekRaw >= 1 && ankleWeekRaw <= 26 ? ankleWeekRaw : undefined;
  const plan = buildPreviewPlan(isAdmin, sp.demo, sp.strength === "off", sp.ankle === "1", ankleWeek, sp.reds, sp.conditions);
  if (!plan) notFound();
  const actualsByDate = summarizeActualLogs([
    { activity_date: "2026-12-28", distance_km: 7.66, duration_seconds: 2730, activity_type: "OUTDOOR_RUN", source: "garmin" },
    { activity_date: "2027-01-01", distance_km: 7.1, duration_seconds: 2080, activity_type: "OUTDOOR_RUN", source: "garmin" },
  ]);
  return (
    <MyPlanView
      plan={plan}
      today={PREVIEW_TODAY}
      memberName="테스트회원"
      actualsByDate={actualsByDate}
      memberId="preview-member"
      isAdmin={isAdmin}
      initialMotionOverrides={isAdmin ? previewMotionOverrides(sp.motion) : undefined}
      initialHiddenIds={isAdmin ? hiddenIds : undefined}
      raceOptions={PREVIEW_RACE_OPTIONS}
      initialHeroExpanded={sp.hero === "expanded" ? true : sp.hero === "collapsed" ? false : isAdmin}
      conditionApiEnabled={false}
    />
  );
}
