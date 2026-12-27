import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { importOneStepGarminForCrewMember } from "@/lib/garmin-onestep-import";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb, isDbConfigured } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/me/garmin/import-onestep — 로그인 본인의 원스텝 가민 기록을 크루원으로 1회 가져오기.
 *  · 가민 연동 직후 자동 호출(/me?garmin=connected) 및 「원스텝 가민 기록 가져오기」 버튼용.
 *  · 동일인 매칭이 100% 확인된 경우에만 적재되고, 이미 있으면 중복으로 건너뛴다 (idempotent).
 *  · 원스텝 테이블·토큰·웹훅은 읽기만 한다.
 */
export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, "activity:import");
  if (limited) return limited;

  const auth = await requireSession();
  if (auth.error) return auth.error;
  if (!isDbConfigured()) return jsonError("서버 설정이 완료되지 않았습니다.", 500);

  const result = await importOneStepGarminForCrewMember(getDb(), auth.session.member.id);
  if (!result) {
    return jsonOk({
      matched: false,
      message: "원스텝에 연결된 가민 기록 중 크루원 계정과 동일인으로 확인되는 기록이 없습니다.",
      totalImported: 0,
      totalDuplicates: 0,
      totalFailed: 0,
      totalKm: 0,
    });
  }
  const memberResult = result.members[0] ?? null;
  return jsonOk({
    matched: true,
    totalImported: result.totalImported,
    totalDuplicates: result.totalDuplicates,
    totalFailed: result.totalFailed,
    totalKm: result.totalKm,
    memberResult,
  });
}
