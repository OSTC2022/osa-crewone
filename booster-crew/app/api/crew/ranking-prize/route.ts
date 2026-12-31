import { revalidatePath } from "next/cache";

import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { isCrewAdmin, isPlatformAdmin, resolveManagedCrew } from "@/lib/auth";
import { validateRankingPrizeInput } from "@/lib/crew-ranking";
import { saveCrewRankingPrize } from "@/lib/ranking-prizes-server";

export const dynamic = "force-dynamic";

/**
 * 크루방 「이달의 마일리지 상품 · 출석 상품」 저장 — 크루장·운영진·플랫폼 총관리자
 *  · 요청: { crewId, kind: "mileage" | "attendance", text } → crew_site_settings(key = crew_ranking_prizes:<crewId>)
 *      value = { mileage, attendance } — 크루별 독립 저장 (다른 크루 상품·랭킹과 절대 섞이지 않는다)
 *  · text 를 비우면(빈 문자열 · null) 그 상품 삭제
 *  · 권한: 비로그인 401 · 일반 크루원/타 크루/승인 대기 403 · 해당 크루 크루장·운영진·플랫폼 총관리자 200
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  if (!crewId) return jsonError("크루 정보를 찾을 수 없습니다.", 400);

  const managed = await resolveManagedCrew(auth.session, crewId);
  if (!managed) return jsonError("이 크루의 크루원만 상품을 바꿀 수 있습니다.", 403);
  const { member, crew, membership, viaPlatformAdmin } = managed;
  // 가입 승인 대기·거절 상태의 소속은 관리 권한이 없다 (플랫폼 총관리자는 예외)
  if (!viaPlatformAdmin && membership && (membership.joinStatus ?? "approved") !== "approved") {
    return jsonError("승인된 크루원만 상품을 바꿀 수 있습니다.", 403);
  }
  if (!(isCrewAdmin(member) || isPlatformAdmin(member))) {
    return jsonError("크루장·운영진만 상품을 바꿀 수 있습니다.", 403);
  }

  const checked = validateRankingPrizeInput(body.kind, body.text);
  if (!checked.ok) return jsonError(checked.error, 400);

  const saved = await saveCrewRankingPrize({ crewId: crew.id, kind: checked.kind, text: checked.text });
  if (!saved.ok) return jsonError(saved.error, saved.status);

  revalidatePath(`/crews/${crew.id}/room`);
  return jsonOk({
    crewId: crew.id,
    kind: checked.kind,
    prizes: saved.prizes,
  });
}
