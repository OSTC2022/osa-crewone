import type { NextRequest } from "next/server";

import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import {
  loadAdminAssignedPlans,
  loadAssignableMembers,
  createAssignedPlans,
  deleteAssignedPlan,
  updateAssignedPlanStatus,
} from "@/lib/assigned-training-plans-server";
import { normalizeAssignPlanPayload, resolveAssignDelivery, resolveNextAssignedPlanStatus } from "@/lib/assigned-training-plans";
import type { SessionContext } from "@/lib/auth";
import { adminTrainingPlanAccessError } from "@/lib/admin-training-plan-access";
import { getRequestLocale } from "@/lib/i18n/server";
import { todayKstDateKey } from "@/lib/kst";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * 관리자 전용 — 회원 배정 맞춤 훈련 관리 (/pace/planner)
 *   GET    /api/admin/training-plans                 → { tableReady, today, plans }
 *   GET    /api/admin/training-plans?view=members    → 배정 모달용 { members, activePlans }
 *   POST   /api/admin/training-plans                 → { memberIds, plan: { planJson, title? } } 배정(기존 active 는 archived 교체)
 *   PATCH  /api/admin/training-plans                 → { id, action: "pause"|"resume"|"archive" } 또는 { id, status }
 *   DELETE /api/admin/training-plans?id=<id>         → 삭제(하드 삭제)
 *
 *  · 모든 메서드: 로그인 + isPlatformAdmin(session.member) 서버 검증 필수.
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

export async function GET(request: NextRequest) {
  const auth = await requirePlatformAdmin();
  if (auth.error) return auth.error;

  const db = getDb();
  const today = todayKstDateKey();
  const view = request.nextUrl.searchParams.get("view");

  if (view === "members") {
    const { members, activePlans } = await loadAssignableMembers(db);
    const response = jsonOk({ today, members, activePlans });
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  const locale = await getRequestLocale();
  const { tableReady, plans } = await loadAdminAssignedPlans(db, today, locale);
  const response = jsonOk({ tableReady, today, plans });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function POST(request: Request) {
  const auth = await requirePlatformAdmin();
  if (auth.error) return auth.error;

  const limited = await enforceRateLimit(request, "admin:training-plan-write", { scope: auth.session.member.id });
  if (limited) return limited;

  const body = await readJsonBody(request);
  const planRaw = body.plan && typeof body.plan === "object" && !Array.isArray(body.plan) ? body.plan : body;
  const planObj = planRaw as Record<string, unknown>;
  // 070 — 「러닝 + 근력·보강운동 포함」 선택(기본 false = 러닝만 · 회원 화면에서 근력·보강운동 숨김)
  const includeRaw =
    body.includeStrength ?? body.include_strength ?? planObj.includeStrength ?? planObj.include_strength;
  // 엘리트 코칭 엔진 2단계 — ⚡ 엘리트 탄력·발목 강성 모드(러닝 + 근력·보강운동일 때만 유효)
  const eliteRaw =
    body.eliteStrengthMode ??
    body.elite_strength_mode ??
    planObj.eliteStrengthMode ??
    planObj.elite_strength_mode;
  const locale = await getRequestLocale();
  const normalized = normalizeAssignPlanPayload({ ...planObj, includeStrength: includeRaw, eliteStrengthMode: eliteRaw }, locale);
  if (!normalized.ok) return jsonError(normalized.error, 400);

  const deliveryRaw = body.deliveryMode ?? body.delivery_mode ?? planObj.deliveryMode ?? planObj.delivery_mode;
  const result = await createAssignedPlans(
    getDb(),
    auth.session.member.id,
    body.memberIds ?? body.member_ids,
    normalized.value,
    deliveryRaw,
    locale,
  );
  if (!result.ok) return jsonError(result.error, result.status);

  const delivery = resolveAssignDelivery(deliveryRaw, normalized.value.weeks);
  return jsonOk({
    today: todayKstDateKey(),
    created: result.created,
    replaced: result.replaced,
    planTitle: normalized.value.title,
    deliveryMode: delivery.deliveryMode,
    releasedUntilWeek: delivery.releasedUntilWeek,
    includeStrength: normalized.value.includeStrength,
    eliteStrengthMode: normalized.value.eliteStrengthMode,
  });
}

export async function PATCH(request: Request) {
  const auth = await requirePlatformAdmin();
  if (auth.error) return auth.error;

  const body = await readJsonBody(request);
  const id = str(body.id);
  if (!id) return jsonError("변경할 배정 훈련을 찾을 수 없습니다.", 400);
  const nextStatus = resolveNextAssignedPlanStatus(body);
  if (!nextStatus) return jsonError("변경할 상태가 올바르지 않습니다.", 400);

  const locale = await getRequestLocale();
  const result = await updateAssignedPlanStatus(getDb(), id, nextStatus, locale);
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ id: result.id, status: result.status });
}

export async function DELETE(request: NextRequest) {
  const auth = await requirePlatformAdmin();
  if (auth.error) return auth.error;

  let id = (request.nextUrl.searchParams.get("id") ?? "").trim();
  if (!id) {
    const body = await readJsonBody(request);
    id = str(body.id);
  }
  const locale = await getRequestLocale();
  const result = await deleteAssignedPlan(getDb(), id, locale);
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ deletedId: result.deletedId });
}
