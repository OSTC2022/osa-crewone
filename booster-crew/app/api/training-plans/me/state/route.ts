import { jsonOk, requireSession } from "@/lib/api";
import { loadPlanNavStateForMember } from "@/lib/assigned-training-plans-server";
import { isPlatformAdmin } from "@/lib/auth";
import { todayKstDateKey } from "@/lib/kst";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * GET /api/training-plans/me/state — 상단 헤더 「오늘의 훈련」 아이콘 불 상태(경량)
 *  · { ok: true, today, state: "lit" | "off" | null }
 *    - lit: 활성 배정 훈련 + 오늘의 훈련이 올라와 있고 아직 완료 전(파란 불 ON)
 *    - off: 활성 배정 훈련은 있으나 오늘 완료됨 · 시작 전 · 아직 안 열린 주차
 *    - null: 활성(비만료) 배정 훈련 없음 → 아이콘 미노출
 *  · plan_json 은 읽지 않아 가볍다 — 완료 체크 직후 헤더 아이콘만 갱신할 때 사용.
 */
export async function GET() {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const today = todayKstDateKey();
  const state = await loadPlanNavStateForMember(getDb(), auth.session.member.id, today, {
    isAdmin: isPlatformAdmin(auth.session.member),
  });
  const response = jsonOk({ today, state });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
