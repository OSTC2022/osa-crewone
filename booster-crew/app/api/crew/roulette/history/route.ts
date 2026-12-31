import { revalidatePath } from "next/cache";

import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { deleteCrewRouletteHistory, resolveRouletteAccess } from "@/lib/crew-roulette-server";

export const dynamic = "force-dynamic";

/**
 * 크루 룰렛 「추첨 당첨 내역」 삭제 — 크루장·운영진·플랫폼 총관리자 전용
 *  · DELETE /api/crew/roulette/history
 *      { crewId, entryId, mode?, period?, kind? }
 *      → crew_site_settings(key = crew_roulette_history:<crewId>) 에서 해당 entryId 1건만 정확히 제거
 *      → 다른 항목은 그대로 · 삭제 후 최신 이력과 보드(후보·칸수·확률 재계산 — 중복 당첨 제외에서도 복귀) 반환
 *  · 권한: 비로그인 401 · 일반 크루원/타 크루/승인 대기 403 · 크루장·운영진·플랫폼 총관리자 200
 *  · 없는 entryId 404 · 저장소 장애 503
 */
export async function DELETE(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const entryId = str(body.entryId) || str(body.id);

  const access = await resolveRouletteAccess(auth.session, crewId);
  if (!access.ok) return jsonError(access.error, access.status);
  if (access.role !== "manage") {
    return jsonError("추첨 당첨 내역 삭제는 크루장·운영진만 할 수 있어요.", 403);
  }
  if (!entryId) return jsonError("삭제할 당첨 내역을 확인해 주세요.", 400);

  const result = await deleteCrewRouletteHistory({
    crewId: access.crew.id,
    entryId,
    mode: body.mode,
    period: body.period,
    kind: body.kind,
  });
  if (!result.ok) return jsonError(result.error, result.status);

  revalidatePath(`/crews/${access.crew.id}/roulette`);
  return jsonOk({ removed: result.removed, board: result.board, canManage: true });
}
