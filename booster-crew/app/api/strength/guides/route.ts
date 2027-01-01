import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { isPlatformAdmin } from "@/lib/auth";
import { validateStrengthGuideOverrideInput } from "@/lib/strength-guide-overrides";
import {
  deleteStrengthGuideOverride,
  loadStrengthGuideOverrides,
  saveStrengthGuideOverride,
} from "@/lib/strength-guide-overrides-server";
import { getStrengthExerciseById } from "@/lib/training-strength-library";

export const dynamic = "force-dynamic";

/**
 * /api/strength/guides — 보강운동 자세 가이드 글 수정값 (관리자 전용 쓰기)
 *
 *  · GET    : 플랫폼 관리자만 — 지금 적용 중인 수정값 맵 { overrides } 을 돌려준다(일반 회원 403).
 *             저장소에 닿지 못해도 200 + 빈 맵(storage: "unavailable") — 화면은 기본 문구로 그대로 동작.
 *  · PATCH  : 플랫폼 관리자(platform_role === "admin")만 — body { exerciseId, override } 저장.
 *  · DELETE : 플랫폼 관리자만 — ?exerciseId=... (또는 body) 수정값 삭제 = 기본값으로 되돌리기.
 *
 *  · 일반 회원·비로그인에게는 쓰기(PATCH/DELETE)를 절대 허용하지 않는다 (401 / 403).
 *  · 저장소는 crew_site_settings(key = strength_guide_overrides, 서버 service role 전용).
 */
export async function GET() {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  // 🔒 보강운동 자세 가이드 조회는 플랫폼 관리자 전용 (일반 회원 차단)
  if (!isPlatformAdmin(auth.session.member)) {
    return jsonError("플랫폼 관리자만 자세 가이드 수정값을 볼 수 있습니다.", 403);
  }
  const { overrides, storage } = await loadStrengthGuideOverrides();
  const response = jsonOk({ overrides, storage });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function PATCH(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  if (!isPlatformAdmin(auth.session.member)) {
    return jsonError("플랫폼 관리자만 자세 가이드 글을 수정할 수 있습니다.", 403);
  }

  const body = await readJsonBody(request);
  const exerciseId = str(body.exerciseId);
  if (!exerciseId || !getStrengthExerciseById(exerciseId)) {
    return jsonError("수정할 운동을 찾을 수 없어요.", 400);
  }

  const checked = validateStrengthGuideOverrideInput(body.override);
  if (!checked.ok) return jsonError(checked.error, 400);

  const saved = await saveStrengthGuideOverride({ exerciseId, override: checked.value });
  if (!saved.ok) {
    console.error("[api/strength/guides] PATCH failed", saved.error);
    return jsonError(saved.error, saved.status);
  }
  return jsonOk({ exerciseId, override: checked.value });
}

export async function DELETE(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  if (!isPlatformAdmin(auth.session.member)) {
    return jsonError("플랫폼 관리자만 자세 가이드 글을 되돌릴 수 있습니다.", 403);
  }

  const url = new URL(request.url);
  let exerciseId = (url.searchParams.get("exerciseId") ?? "").trim();
  if (!exerciseId) {
    const body = await readJsonBody(request);
    exerciseId = str(body.exerciseId);
  }
  if (!exerciseId || !getStrengthExerciseById(exerciseId)) {
    return jsonError("되돌릴 운동을 찾을 수 없어요.", 400);
  }

  const deleted = await deleteStrengthGuideOverride({ exerciseId });
  if (!deleted.ok) {
    console.error("[api/strength/guides] DELETE failed", deleted.error);
    return jsonError(deleted.error, deleted.status);
  }
  return jsonOk({ exerciseId });
}
