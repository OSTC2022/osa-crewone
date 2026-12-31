import { revalidatePath } from "next/cache";

import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { confirmCrewRouletteFirstPlace, resolveRouletteAccess } from "@/lib/crew-roulette-server";

export const dynamic = "force-dynamic";

/**
 * 1등 자동 지급(순위 기반) 모드 — 1등 당첨 확정(이력 저장) — 크루장·운영진·플랫폼 총관리자 전용
 *  · 요청: { crewId, mode, period, kind, memberId? } — 공동 1위일 때만 memberId 로 1명 선택
 *  · 룰렛 추첨 사용 OFF 종목에서만 (ON 이면 400) · 기간 내 기록 1위(가장 많이 뛴/출석한 크루원)를
 *    crew_roulette_history:<crewId> 에 영구 저장 → { entry, board } 반환
 *  · 권한: 비로그인 401 · 일반 크루원/타 크루/승인 대기 403 · 크루장·운영진·총관리자 200
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const access = await resolveRouletteAccess(auth.session, crewId);
  if (!access.ok) return jsonError(access.error, access.status);
  if (access.role !== "manage") {
    return jsonError("1등 확정은 크루장·운영진만 할 수 있어요.", 403);
  }

  const result = await confirmCrewRouletteFirstPlace({
    crewId: access.crew.id,
    mode: body.mode,
    period: body.period,
    kind: body.kind,
    memberId: body.memberId,
    drawnBy: { memberId: access.member.id, name: access.member.name },
  });
  if (!result.ok) return jsonError(result.error, result.status);

  revalidatePath(`/crews/${access.crew.id}/roulette`);
  return jsonOk({ entry: result.entry, board: result.board, canManage: true });
}
