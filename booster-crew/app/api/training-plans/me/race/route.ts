import { jsonError, jsonOk, readJsonBody, requireSession } from "@/lib/api";
import { saveMemberRaceSetup } from "@/lib/assigned-training-plans-server";
import { getRequestLocale } from "@/lib/i18n/server";
import { todayKstDateKey } from "@/lib/kst";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * 069 — 회원 「내 대회 설정」 저장 (메인 대회 · 종목 풀/하프/10km · 서브 대회)
 *   PATCH /api/training-plans/me/race
 *     body: { event: "full"|"half"|"10k", mainName, mainDate, mainRaceId?, subs: [{ name, date, distance: "10k"|"half"|"other", intensity: "training"|"check"|"lsd" }] }
 *   · 로그인 회원 본인의 활성(active · 비만료) 배정 플랜만 바꾼다(서버에서 member_id 고정).
 *   · 종목/날짜 변경 시 스케줄을 같은 입력으로 다시 생성해 강도(거리·LSD·품질·테이퍼)를 자동 조절한다.
 *   · 서브 대회(최대 3개)는 당일 대체 · 직전 미니 테이퍼 · 직후 회복으로 스케줄에 자동 반영된다.
 *   · 비로그인 401 · 배정된 플랜 없음 404 · 잘못된 입력 400.
 */
export async function PATCH(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const limited = await enforceRateLimit(request, "training-plan:race-setup", { scope: auth.session.member.id });
  if (limited) return limited;

  const body = await readJsonBody(request);
  const locale = await getRequestLocale();
  const result = await saveMemberRaceSetup(getDb(), auth.session.member.id, todayKstDateKey(), body, locale);
  if (!result.ok) return jsonError(result.error, result.status);
  const response = jsonOk({ today: todayKstDateKey(), ...result });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function POST(request: Request) {
  return PATCH(request);
}
