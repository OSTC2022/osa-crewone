import { jsonOk, requireSession } from "@/lib/api";
import { loadMemberAssignedPlan } from "@/lib/assigned-training-plans-server";
import { todayKstDateKey } from "@/lib/kst";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * GET /api/training-plans/me — 로그인 회원 본인의 활성 배정 맞춤 훈련 1건
 *  · 서버에서 status='active' AND race_date >= 오늘(KST) 만 조회 → 만료(대회 다음 날)·중지·타인 플랜은 100% 제외.
 *  · 노출 자격이 없으면 { ok: true, today, plan: null }
 */
export async function GET() {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const today = todayKstDateKey();
  const plan = await loadMemberAssignedPlan(getDb(), auth.session.member.id, today);
  const response = jsonOk({ today, plan });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
