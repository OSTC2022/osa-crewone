import type { NextRequest } from "next/server";

import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { loadAdminWeeklyReview, publishAdminWeeklyWeek } from "@/lib/assigned-training-plans-server";
import { isPlatformAdmin, type SessionContext } from "@/lib/auth";
import { getRequestLocale } from "@/lib/i18n/server";
import { todayKstDateKey } from "@/lib/kst";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * 관리자 전용 — 주간 적응형 코칭 (주간 피드백 확인 · 다음 주 발행)
 *   GET  /api/admin/training-plans/weekly?planId=<uuid>&week=<N>
 *        → 완료율 · 회원 컨디션/메모 · 가민 실적 · 자동 조정 초안 · 다음 주 원본/발행 상태
 *   POST /api/admin/training-plans/weekly
 *        { planId, weekNumber, adjustmentKind, adjustedDays, coachNote, deliveryMode? } → 다음 주 발행
 *        { planId, deliveryMode } → 공개 방식 전환만 (전체 공개 ↔ 1주씩 공개)
 *
 *  · 모든 메서드: 로그인 + isPlatformAdmin(session.member) 서버 검증 필수.
 */
async function requirePlatformAdmin(): Promise<
  { session: SessionContext; error: null } | { session: null; error: Response }
> {
  const auth = await requireSession();
  if (auth.error) return { session: null, error: auth.error };
  if (!isPlatformAdmin(auth.session.member)) {
    return { session: null, error: jsonError("플랫폼 관리자만 주간 코칭을 관리할 수 있습니다.", 403) };
  }
  return { session: auth.session, error: null };
}

export async function GET(request: NextRequest) {
  const auth = await requirePlatformAdmin();
  if (auth.error) return auth.error;

  const planId = (request.nextUrl.searchParams.get("planId") ?? "").trim();
  if (!planId) return jsonError("배정 훈련을 찾을 수 없습니다.", 400);
  const weekRaw = request.nextUrl.searchParams.get("week");
  const weekParam = weekRaw && /^\d+$/.test(weekRaw) ? Number(weekRaw) : null;

  const locale = await getRequestLocale();
  const result = await loadAdminWeeklyReview(getDb(), planId, weekParam, todayKstDateKey(), locale);
  if (!result.ok) return jsonError(result.error, result.status);

  const response = jsonOk({ data: result.data });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function POST(request: Request) {
  const auth = await requirePlatformAdmin();
  if (auth.error) return auth.error;

  const limited = await enforceRateLimit(request, "admin:training-plan-write", { scope: auth.session.member.id });
  if (limited) return limited;

  const body = await readJsonBody(request);
  const planId = str(body.planId) || str(body.plan_id);
  if (!planId) return jsonError("배정 훈련을 찾을 수 없습니다.", 400);

  const locale = await getRequestLocale();
  const result = await publishAdminWeeklyWeek(getDb(), auth.session.member.id, { ...body, planId }, todayKstDateKey(), locale);
  if (!result.ok) return jsonError(result.error, result.status);

  return jsonOk({
    planId: result.planId,
    weekNumber: result.weekNumber,
    deliveryMode: result.deliveryMode,
    releasedUntilWeek: result.releasedUntilWeek,
    totalWeeks: result.totalWeeks,
    publishedAt: result.publishedAt,
  });
}
