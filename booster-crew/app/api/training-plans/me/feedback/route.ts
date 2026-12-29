import { jsonError, jsonOk, readJsonBody, requireSession } from "@/lib/api";
import { saveMemberWeekFeedback } from "@/lib/assigned-training-plans-server";
import { isPlatformAdmin } from "@/lib/auth";
import { normalizeMemberCondition } from "@/lib/training-planner-adaptive";
import { todayKstDateKey } from "@/lib/kst";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * POST /api/training-plans/me/feedback — 회원 주간 컨디션 피드백 저장/수정
 *   body: { condition: "good"|"normal"|"tired"|"pain", memo?: string, weekNumber?: number }
 *   · 본인 활성 + 비만료 플랜의 '공개된 주차'에만 허용(미공개 주차 403, 미배정 404).
 *   · weekNumber 생략 시 오늘(KST)이 속한 주차.
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const memberId = auth.session.member.id;

  const limited = await enforceRateLimit(request, "training-plan:feedback", { scope: memberId });
  if (limited) return limited;

  const body = await readJsonBody(request);
  const condition = normalizeMemberCondition(body.condition);
  if (!condition) {
    return jsonError("컨디션을 좋음 · 보통 · 피곤 · 통증 중에서 선택해 주세요.", 400);
  }
  const rawWeek = body.weekNumber ?? body.week_number;
  let weekNumber: number | null = null;
  if (rawWeek !== undefined && rawWeek !== null && rawWeek !== "") {
    const n = Number(rawWeek);
    if (!Number.isInteger(n) || n < 1) return jsonError("주차 정보가 올바르지 않습니다.", 400);
    weekNumber = n;
  }
  const memo = typeof body.memo === "string" ? body.memo.slice(0, 300) : null;

  const result = await saveMemberWeekFeedback(
    getDb(),
    memberId,
    { weekNumber, condition, memo },
    todayKstDateKey(),
    { isAdmin: isPlatformAdmin(auth.session.member), nowMs: Date.now() },
  );
  if (!result.ok) return jsonError(result.error, result.status);

  const response = jsonOk({ weekNumber: result.weekNumber, feedback: result.feedback });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
