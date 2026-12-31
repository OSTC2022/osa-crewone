import { revalidatePath } from "next/cache";

import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { drawCrewRoulette, resolveRouletteAccess } from "@/lib/crew-roulette-server";

export const dynamic = "force-dynamic";

/**
 * 크루 룰렛 추첨 실행 — 크루장·운영진·플랫폼 총관리자 전용
 *  · 요청: { crewId, mode: "month"|"quarter", period: "YYYY-MM"|"YYYY-Qn", kind: "mileage"|"attendance" }
 *  · 서버가 그 기간의 실제 기록으로 후보를 다시 계산 → crypto.randomInt 로 당첨자 확정 →
 *    crew_site_settings(key = crew_roulette_history:<crewId>) 에 이력 저장 → { entry, board } 반환
 *  · 권한: 비로그인 401 · 일반 크루원/타 크루/승인 대기 403 · 크루장·운영진·총관리자 200
 *  · 룰렛 추첨 사용 OFF(1등 자동 지급 모드) 종목 · 미래 기간 · 후보 없음 → 400
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const access = await resolveRouletteAccess(auth.session, crewId);
  if (!access.ok) return jsonError(access.error, access.status);
  if (access.role !== "manage") {
    return jsonError("추첨은 크루장·운영진만 돌릴 수 있어요.", 403);
  }

  const result = await drawCrewRoulette({
    crewId: access.crew.id,
    mode: body.mode,
    period: body.period,
    kind: body.kind,
    drawnBy: { memberId: access.member.id, name: access.member.name },
  });
  if (!result.ok) return jsonError(result.error, result.status);

  revalidatePath(`/crews/${access.crew.id}/roulette`);
  return jsonOk({ entry: result.entry, board: result.board, canManage: true });
}
