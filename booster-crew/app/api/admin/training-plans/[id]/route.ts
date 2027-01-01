import { jsonError, jsonOk, readJsonBody, requireSession } from "@/lib/api";
import { loadAdminAssignedPlanDetail, updateAssignedPlanContent } from "@/lib/assigned-training-plans-server";
import { adminTrainingPlanAccessError } from "@/lib/admin-training-plan-access";
import type { SessionContext } from "@/lib/auth";
import { getRequestLocale } from "@/lib/i18n/server";
import { todayKstDateKey } from "@/lib/kst";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * 관리자 전용 — 배정된 회원 플랜 1건 조회·수정 (/pace/planner 「배정된 회원 관리」)
 *   GET   /api/admin/training-plans/[id]
 *         → { plan: 상세(저장된 input · strengthIncluded · raceSetup · 완료 날짜 등 수정 폼 복원용) }
 *   PATCH /api/admin/training-plans/[id]
 *         { planJson(또는 plan.planJson), title?, includeStrength?, eliteStrengthMode? }
 *         → 기존 id 유지 · title · goal_event · goal_time_sec · weeks · start_date · race_date · plan_json 만 갱신
 *         → 완료 체크(completed_dates) · 공개 주차 · 상태는 보존
 *
 *  · 모든 메서드: 로그인 + platform_role === 'admin' 서버 검증 필수.
 *      비로그인 → 401 (requireSession) · 일반 회원 → 403 (adminTrainingPlanAccessError)
 */
async function requirePlatformAdmin(): Promise<
  { session: SessionContext; error: null } | { session: null; error: Response }
> {
  const auth = await requireSession();
  if (auth.error) return { session: null, error: auth.error };
  const denied = adminTrainingPlanAccessError({
    hasSession: true,
    platformRole: auth.session.member.platform_role,
  });
  if (denied) return { session: null, error: jsonError(denied.error, denied.status) };
  return { session: auth.session, error: null };
}

export async function GET(_request: Request, { params }: RouteContext) {
  const auth = await requirePlatformAdmin();
  if (auth.error) return auth.error;

  const { id } = await params;
  const locale = await getRequestLocale();
  const result = await loadAdminAssignedPlanDetail(getDb(), id, todayKstDateKey(), locale);
  if (!result.ok) return jsonError(result.error, result.status);

  const response = jsonOk({ plan: result.plan });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const auth = await requirePlatformAdmin();
  if (auth.error) return auth.error;

  const limited = await enforceRateLimit(request, "admin:training-plan-write", { scope: auth.session.member.id });
  if (limited) return limited;

  const { id } = await params;
  const body = await readJsonBody(request);
  const locale = await getRequestLocale();
  const result = await updateAssignedPlanContent(getDb(), id, body, locale);
  if (!result.ok) return jsonError(result.error, result.status);

  return jsonOk({
    id: result.id,
    title: result.title,
    goalEvent: result.goalEvent,
    goalTimeSec: result.goalTimeSec,
    weeks: result.weeks,
    startDate: result.startDate,
    raceDate: result.raceDate,
    strengthIncluded: result.strengthIncluded,
    eliteStrengthMode: result.eliteStrengthMode,
    preservedCompletedDates: result.preservedCompletedDates,
    message: "수정 저장됐어요 ✓",
  });
}
