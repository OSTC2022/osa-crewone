import { jsonError, jsonOk, readJsonBody, requireSession } from "@/lib/api";
import { isPlatformAdmin } from "@/lib/auth";
import { validateHiddenStrengthExerciseIdsInput } from "@/lib/training-strength-library";
import {
  loadStrengthHiddenExerciseIds,
  saveStrengthHiddenExerciseIds,
} from "@/lib/strength-visibility-server";

export const dynamic = "force-dynamic";

/**
 * /api/strength/visibility — 보강운동 공개/비공개 목록 (관리자 전용 쓰기)
 *
 *  · GET   : 플랫폼 관리자만 — 지금 적용 중인 비공개 목록 { hiddenIds, storage, source } 을 돌려준다(일반 회원 403).
 *            저장값이 없으면 기본 15종 숨김(DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS).
 *            저장소에 닿지 못해도 200 + 기본 15종(storage: "unavailable").
 *  · PATCH : 플랫폼 관리자(platform_role === "admin")만 — body { hiddenIds: string[] } 저장(전체 덮어쓰기).
 *            [] 이면 전부 공개. 모르는 운동 id·형식 오류는 400.
 *
 *  · 일반 회원·비로그인에게는 쓰기(PATCH)를 절대 허용하지 않는다 (401 / 403).
 *  · 저장소는 crew_site_settings(key = strength_hidden_exercise_ids, 서버 service role 전용 · 새 마이그레이션 없음).
 */
export async function GET() {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  // 🔒 보강운동 조회는 플랫폼 관리자 전용 (일반 회원 차단)
  if (!isPlatformAdmin(auth.session.member)) {
    return jsonError("플랫폼 관리자만 보강운동 공개 설정을 볼 수 있습니다.", 403);
  }
  const { hiddenIds, storage, source } = await loadStrengthHiddenExerciseIds();
  const response = jsonOk({ hiddenIds, storage, source });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function PATCH(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  if (!isPlatformAdmin(auth.session.member)) {
    return jsonError("플랫폼 관리자만 보강운동 공개 설정을 바꿀 수 있습니다.", 403);
  }

  const body = await readJsonBody(request);
  const checked = validateHiddenStrengthExerciseIdsInput(body.hiddenIds);
  if (!checked.ok) return jsonError(checked.error, 400);

  const saved = await saveStrengthHiddenExerciseIds(checked.hiddenIds);
  if (!saved.ok) {
    console.error("[api/strength/visibility] PATCH failed", saved.error);
    return jsonError(saved.error, saved.status);
  }
  return jsonOk({ hiddenIds: saved.hiddenIds });
}
