import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MyPlanView } from "@/components/my-plan-view";
import { buildMemberAssignedPlan, type AssignedPlanRow } from "@/lib/assigned-training-plans";
import { summarizeActualLogs } from "@/lib/plan-actual-match";
import { buildTrainingPlan, type PlannerInput } from "@/lib/training-planner";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "나의 맞춤 훈련 미리보기 · CrewOne",
  robots: { index: false, follow: false },
};

/**
 * /my-plan/preview — QA·E2E 전용 결정론적 미리보기 (실DB·실회원 데이터 0)
 *  · Vercel production(VERCEL_ENV=production)에서는 404 — CI(로컬 next start)·개발에서만 열린다.
 *  · 고정 샘플 플랜(풀 3:30 · 2026-12-28 시작 · 17주) + 샘플 실제 기록으로
 *    390px 레이아웃·근력 로테이션·계획 vs 실제·영양 팁을 검증한다.
 *  · QA 전용: `?admin=1` 을 붙이면 관리자 화면(영상 보관함 링크 · ＋ 보강운동 불러오기 피커)을,
 *    기본은 일반 회원 화면(보관함 링크·불러오기 숨김 · 루틴 영상 모달만)을 결정론적으로 보여 준다.
 */
const PREVIEW_TODAY = "2026-12-28";

function buildPreviewPlan() {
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
    strengthLevel: 3,
    muscleCondition: "good",
    age: 40,
    bodyFatPct: null,
    maxHr: null,
    duration: "4m",
    startDate: PREVIEW_TODAY,
  };
  const plan = buildTrainingPlan(input);
  const lastWeek = plan.weeks[plan.weeks.length - 1];
  const row: AssignedPlanRow = {
    id: "preview-plan",
    member_id: "preview-member",
    assigned_by: null,
    title: "풀 마라톤 3:30:00 (17주)",
    goal_event: "full",
    goal_time_sec: 3 * 3600 + 30 * 60,
    weeks: plan.weeksCount,
    start_date: PREVIEW_TODAY,
    race_date: lastWeek.endDate,
    plan_json: plan,
    completed_dates: [],
    status: "active",
    delivery_mode: "full",
    released_until_week: plan.weeksCount,
    created_at: "2026-12-27T00:00:00.000Z",
    updated_at: "2026-12-27T00:00:00.000Z",
  };
  return buildMemberAssignedPlan(row, PREVIEW_TODAY, { reviews: [] });
}

export default async function MyPlanPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ admin?: string }>;
}) {
  if (process.env.VERCEL_ENV === "production") notFound();
  const sp = await searchParams;
  const isAdmin = sp.admin === "1";
  const plan = buildPreviewPlan();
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
    />
  );
}
