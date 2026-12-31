import { jsonError, jsonOk, requireSession, str } from "@/lib/api";
import { isRouletteKind, isRoulettePeriodMode } from "@/lib/crew-roulette";
import { loadCrewRouletteBoard, resolveRouletteAccess } from "@/lib/crew-roulette-server";

export const dynamic = "force-dynamic";

/**
 * 크루 룰렛 추첨판 조회 — 승인된 크루원 누구나 (조회 전용)
 *  · GET /api/crew/roulette?crewId=…&mode=month|quarter&period=YYYY-MM|YYYY-Qn&kind=mileage|attendance
 *  · 선택한 기간의 실제 기록(crew_mileage_logs · crew_attendance_records)으로 서버가 다시 집계한
 *    룰렛 후보/칸수/확률 · 1등 순위표 · 이전 추첨 이력 · 이달의 상품을 돌려준다.
 *  · 권한: 비로그인 401 · 타 크루/승인 대기 403 · 승인 크루원 200 (canManage = 크루장·운영진·총관리자)
 */
export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const url = new URL(request.url);
  const crewId = str(url.searchParams.get("crewId"));
  const access = await resolveRouletteAccess(auth.session, crewId);
  if (!access.ok) return jsonError(access.error, access.status);

  const modeParam = url.searchParams.get("mode");
  const kindParam = url.searchParams.get("kind");
  const periodParam = str(url.searchParams.get("period"));

  const board = await loadCrewRouletteBoard({
    crewId: access.crew.id,
    mode: isRoulettePeriodMode(modeParam) ? modeParam : "month",
    kind: isRouletteKind(kindParam) ? kindParam : "mileage",
    period: periodParam || undefined,
  });

  return jsonOk({ board, canManage: access.role === "manage" });
}
