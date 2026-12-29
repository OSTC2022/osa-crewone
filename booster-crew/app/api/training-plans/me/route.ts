import { jsonOk, requireSession } from "@/lib/api";
import { loadMemberAssignedPlan } from "@/lib/assigned-training-plans-server";
import { isPlatformAdmin } from "@/lib/auth";
import { todayKstDateKey } from "@/lib/kst";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * GET /api/training-plans/me — 로그인 회원 본인의 활성 배정 맞춤 훈련 1건
 *  · 서버에서 status='active' AND race_date >= 오늘(KST) 만 조회 → 만료(대회 다음 날)·중지·타인 플랜은 100% 제외.
 *  · 066 — 일반 회원 응답은 토요일 18:00 KST 공개 게이트로 미공개 미래 주차(내용·거리)를 아예 제거해 내려준다.
 *    관리자(platform_role === 'admin')는 전체 검수용으로 저장된 공개 범위 그대로 반환한다.
 *  · 노출 자격이 없으면 { ok: true, today, plan: null }
 */
export async function GET() {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const today = todayKstDateKey();
  const plan = await loadMemberAssignedPlan(getDb(), auth.session.member.id, today, {
    isAdmin: isPlatformAdmin(auth.session.member),
    nowMs: Date.now(),
  });
  const response = jsonOk({ today, plan });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
