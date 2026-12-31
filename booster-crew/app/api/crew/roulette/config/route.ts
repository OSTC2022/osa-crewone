import { revalidatePath } from "next/cache";

import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { validateRouletteConfigInput } from "@/lib/crew-roulette";
import { resolveRouletteAccess, saveCrewRouletteConfig } from "@/lib/crew-roulette-server";

export const dynamic = "force-dynamic";

/**
 * 크루 룰렛 설정 저장 — 크루장·운영진·플랫폼 총관리자 전용
 *  · 요청: { crewId, config: { rouletteEnabled: { mileage, attendance }, antiMonopoly, kmPerSlot, maxSlotsPerMember, excludePreviousWinners } }
 *    (또는 같은 필드를 body 최상위에 바로 — 둘 다 허용)
 *  · ☑ 룰렛 추첨 사용(종목별) OFF → 그 종목은 1등 자동 지급(순위 기반) 모드
 *  · ☑ 독식 방지 사용 OFF → 최대 칸수 상한·중복 당첨 제외 미적용
 *  · 저장: crew_site_settings(key = crew_roulette_config:<crewId>) · 새 SQL 없음 · 크루별 독립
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
    return jsonError("룰렛 설정은 크루장·운영진만 바꿀 수 있어요.", 403);
  }

  const rawConfig =
    body.config && typeof body.config === "object" && !Array.isArray(body.config) ? body.config : body;
  const checked = validateRouletteConfigInput(rawConfig);
  if (!checked.ok) return jsonError(checked.error, 400);

  const saved = await saveCrewRouletteConfig(access.crew.id, checked.config);
  if (!saved.ok) return jsonError(saved.error, saved.status);

  revalidatePath(`/crews/${access.crew.id}/roulette`);
  revalidatePath(`/crews/${access.crew.id}/room`);
  return jsonOk({ crewId: access.crew.id, config: saved.config });
}
