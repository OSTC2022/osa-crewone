/**
 * 069 — 관리자 맞춤 훈련 API(/api/admin/training-plans) 접근 정책 (순수 함수)
 *  · 비로그인 → 401 (requireSession 이 먼저 차단)
 *  · 로그인했지만 platform_role !== 'admin' → 403
 *  · 총관리자(platform_role === 'admin') → 허용
 * 라우트 핸들러와 단위 테스트가 같은 함수를 쓰도록 별도 순수 모듈로 분리한다.
 */
export type AdminTrainingPlanAccess = "ok" | "login" | "forbidden";

export const ADMIN_TRAINING_PLAN_ACCESS_ERRORS: Record<"login" | "forbidden", { status: number; error: string }> = {
  login: { status: 401, error: "로그인이 필요합니다." },
  forbidden: { status: 403, error: "플랫폼 관리자만 맞춤 훈련을 관리할 수 있습니다." },
};

export function resolveAdminTrainingPlanAccess(input: {
  hasSession: boolean;
  platformRole?: string | null;
}): AdminTrainingPlanAccess {
  if (!input.hasSession) return "login";
  if (input.platformRole !== "admin") return "forbidden";
  return "ok";
}

/** 접근 불가면 라우트가 그대로 돌려줄 { status, error } — 허용이면 null */
export function adminTrainingPlanAccessError(input: {
  hasSession: boolean;
  platformRole?: string | null;
}): { status: number; error: string } | null {
  const access = resolveAdminTrainingPlanAccess(input);
  if (access === "ok") return null;
  return ADMIN_TRAINING_PLAN_ACCESS_ERRORS[access];
}
