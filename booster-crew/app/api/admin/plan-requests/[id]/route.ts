import { adminTrainingPlanAccessError } from "@/lib/admin-training-plan-access";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { deleteStoredPlanRequest } from "@/lib/plan-requests-server";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * 관리자 전용 — 받은 스케줄 신청 삭제 (하드 삭제 · 플랫폼 총관리자만)
 *
 *   DELETE /api/admin/plan-requests/[id]
 *     → { ok: true, deletedId, remaining }
 *   · 비로그인 401 · 일반 회원 403 · 없는 id 404
 */
export async function DELETE(request: Request, { params }: RouteContext) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const denied = adminTrainingPlanAccessError({
    hasSession: true,
    platformRole: auth.session.member.platform_role,
  });
  if (denied) return jsonError(denied.error, denied.status);

  const limited = await enforceRateLimit(request, "admin:plan-request-write", { scope: auth.session.member.id });
  if (limited) return limited;

  const { id } = await params;
  const result = await deleteStoredPlanRequest(getDb(), id);
  if (!result.ok) return jsonError(result.error, result.status);
  if (!result.removed) return jsonError("이미 삭제되었거나 찾을 수 없는 신청서예요.", 404);

  const response = jsonOk({ deletedId: id, remaining: result.count });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
