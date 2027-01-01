import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { toggleMyPlanCompletedDate } from "@/lib/assigned-training-plans-server";
import { isPlatformAdmin } from "@/lib/auth";
import { getRequestLocale } from "@/lib/i18n/server";
import { todayKstDateKey } from "@/lib/kst";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * POST /api/training-plans/me/check — 오늘(또는 기간 내 날짜) 완료 체크 토글
 *   body: { date: "YYYY-MM-DD" }
 *   · 본인(member_id) 의 활성 + 비만료 플랜만 대상. 기간(start_date ~ race_date) 밖은 400.
 *   · 이미 체크된 날짜면 해제, 아니면 추가 → { completedDates, completed, progress }
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const memberId = auth.session.member.id;

  const limited = await enforceRateLimit(request, "training-plan:check", { scope: memberId });
  if (limited) return limited;

  const body = await readJsonBody(request);
  const date = str(body.date);
  const locale = await getRequestLocale();
  const result = await toggleMyPlanCompletedDate(getDb(), memberId, date, todayKstDateKey(), {
    isAdmin: isPlatformAdmin(auth.session.member),
    nowMs: Date.now(),
  }, locale);
  if (!result.ok) return jsonError(result.error, result.status);

  const response = jsonOk({
    date,
    completedDates: result.completedDates,
    completed: result.completed,
    progress: result.progress,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
