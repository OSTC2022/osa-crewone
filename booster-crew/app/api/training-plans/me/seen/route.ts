import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { loadPlanNavStateForMember, markMyPlanSeen } from "@/lib/assigned-training-plans-server";
import { isPlatformAdmin } from "@/lib/auth";
import { getRequestLocale } from "@/lib/i18n/server";
import { todayKstDateKey } from "@/lib/kst";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * POST /api/training-plans/me/seen — 헤더 「오늘의 훈련」 아이콘/페이지 읽음(확인) 처리 (065)
 *   · 헤더 아이콘을 누르는 순간 · /my-plan 에 들어온 순간 호출된다.
 *   · 본인 활성(비만료) 플랜의 member_seen_at = now, member_seen_date = 오늘(KST) 로 기록.
 *   · last_notified_at 은 건드리지 않는다(관리자 변경 때만 갱신 — 완료 체크로 불이 다시 켜지지 않음).
 *   · 응답: { ok: true, today, state: "lit" | "off" | null, seenAt, seenDate }
 *     (읽음 처리 직후의 헤더 아이콘 상태를 서버 판정 그대로 돌려준다 — 보통 "off")
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const memberId = auth.session.member.id;

  const limited = await enforceRateLimit(request, "training-plan:seen", { scope: memberId });
  if (limited) return limited;

  const db = getDb();
  const today = todayKstDateKey();
  const locale = await getRequestLocale();
  const result = await markMyPlanSeen(db, memberId, today, locale);
  if (!result.ok) return jsonError(result.error, result.status);

  const state = await loadPlanNavStateForMember(db, memberId, today, {
    isAdmin: isPlatformAdmin(auth.session.member),
  });
  const response = jsonOk({ today, state, seenAt: result.seenAt, seenDate: result.seenDate });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
