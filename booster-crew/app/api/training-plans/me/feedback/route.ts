import { jsonError, jsonOk, readJsonBody, requireSession } from "@/lib/api";
import { saveMemberWeekFeedback } from "@/lib/assigned-training-plans-server";
import { isPlatformAdmin } from "@/lib/auth";
import { normalizeRedsSignals, type RedsSignals } from "@/lib/elite-reds-brake";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { normalizeMemberCondition } from "@/lib/training-planner-adaptive";
import { todayKstDateKey } from "@/lib/kst";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * POST /api/training-plans/me/feedback — 회원 주간 컨디션 피드백 저장/수정
 *   body: { condition: "good"|"normal"|"tired"|"pain", memo?: string, weekNumber?: number,
 *           signals?: { sleep?: boolean, morningFatigue?: boolean, niggle?: boolean, performanceDrop?: boolean } }
 *   · 본인 활성 + 비만료 플랜의 '공개된 주차'에만 허용(미공개 주차 403, 미배정 404).
 *   · weekNumber 생략 시 오늘(KST)이 속한 주차.
 *   · 엘리트 코칭 엔진 3단계 — signals(4종)는 같은 주간 피드백 위에 plan_json 루트 weeklySignalsByWeek[주차]로 저장한다
 *     (새 SQL 없음). signals 를 생략하면 저장된 신호는 그대로 둔다.
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const memberId = auth.session.member.id;

  const limited = await enforceRateLimit(request, "training-plan:feedback", { scope: memberId });
  if (limited) return limited;

  const body = await readJsonBody(request);
  const locale = await getRequestLocale();
  const t = getMessages(locale).myPlan;
  const condition = normalizeMemberCondition(body.condition);
  if (!condition) {
    return jsonError(t.feedbackErrCondition, 400);
  }
  const rawWeek = body.weekNumber ?? body.week_number;
  let weekNumber: number | null = null;
  if (rawWeek !== undefined && rawWeek !== null && rawWeek !== "") {
    const n = Number(rawWeek);
    if (!Number.isInteger(n) || n < 1) return jsonError(t.feedbackErrWeek, 400);
    weekNumber = n;
  }
  const memo = typeof body.memo === "string" ? body.memo.slice(0, 300) : null;
  // 엘리트 코칭 엔진 3단계 — RED-S 브레이크 신호 4종(객체로 온 경우에만 저장 · 없으면 저장된 신호 유지)
  const rawSignals = body.signals;
  const signals: RedsSignals | undefined =
    rawSignals && typeof rawSignals === "object" && !Array.isArray(rawSignals) ? normalizeRedsSignals(rawSignals) : undefined;

  const result = await saveMemberWeekFeedback(
    getDb(),
    memberId,
    { weekNumber, condition, memo, signals },
    todayKstDateKey(),
    { isAdmin: isPlatformAdmin(auth.session.member), nowMs: Date.now() },
    locale,
  );
  if (!result.ok) return jsonError(result.error, result.status);

  const response = jsonOk({ weekNumber: result.weekNumber, feedback: result.feedback });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
