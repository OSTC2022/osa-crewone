import { jsonError, jsonOk, readJsonBody, requireSession } from "@/lib/api";
import { getRequestLocale } from "@/lib/i18n/server";
import { todayKstDateKey } from "@/lib/kst";
import { enforceRateLimit } from "@/lib/rate-limit";
import { createSelfAssignedPlan, updateSelfPlanIntensity } from "@/lib/self-training-plan-server";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * 일반 회원 — 러닝 전용 셀프 주간 훈련 프로그램 생성
 *
 *   POST /api/training-plans/me/self
 *     body: { goalDistance: "10k"|"half"|"full", goalSeconds, currentDistance?, currentSeconds?,
 *             daysPerWeek: 3~6, pointDays: [..] (2~3개), duration? | raceDate?, startDate?,
 *             intensityMode?: "conservative"|"balanced"|"aggressive"|"very_aggressive",
 *             gender?, heightCm?, weightKg?, age?, bodyFatPct?, maxHr?, weeklyKm?, replace? }
 *
 *  · 로그인 필수 — 비로그인 401. 대상 회원은 항상 세션 회원 본인(member_id 고정) — 타인 플랜 불가.
 *  · includeStrength 는 서버에서 무조건 false(러닝 전용). 클라이언트가 true 를 보내도 무시한다.
 *  · 저장: 기존 assigned_training_plans 테이블 구조 그대로 · delivery_mode='weekly' · released_until_week=1
 *    → 기존 토요일 18:00 KST 주차별 공개 게이트가 자동 적용된다(새 SQL 없음).
 *  · 본인의 active 플랜이 있고 replace !== true 이면 409 + code:'active_plan_exists' + activePlan 요약.
 *    replace === true 이면 본인 active 행만 archived(보관) 후 새 active 삽입.
 *  · 레이트리밋: 회원당 분당 10회.
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const limited = await enforceRateLimit(request, "training-plan:self-create", {
    scope: auth.session.member.id,
  });
  if (limited) return limited;

  const body = await readJsonBody(request);
  const locale = await getRequestLocale();
  const today = todayKstDateKey();
  const result = await createSelfAssignedPlan(
    getDb(),
    { id: auth.session.member.id, name: auth.session.member.name },
    body,
    today,
    locale,
  );
  if (!result.ok) {
    const extra: Record<string, unknown> = {};
    if (result.code) extra.code = result.code;
    if (result.activePlan) extra.activePlan = result.activePlan;
    const err = jsonError(result.error, result.status, extra);
    err.headers.set("Cache-Control", "no-store");
    return err;
  }

  const response = jsonOk(
    {
      today,
      id: result.id,
      title: result.title,
      goalEvent: result.goalEvent,
      goalTimeSec: result.goalTimeSec,
      weeks: result.weeks,
      startDate: result.startDate,
      raceDate: result.raceDate,
      intensityMode: result.intensityMode,
      condition: result.condition,
      intensityChoice: result.intensityChoice,
      includeStrength: false,
      selfGenerated: true,
      deliveryMode: "weekly",
      releasedUntilWeek: 1,
      replaced: result.replaced,
    },
    201,
  );
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/**
 * 내 훈련 플랜 v2 — /my-plan 에서 강도(4단계)만 바로 바꾼다.
 *   PATCH /api/training-plans/me/self   body: { intensityMode: "conservative"|"balanced"|"aggressive"|"very_aggressive" }
 *  · 로그인 필수 · 본인 활성 셀프 플랜(selfGenerated=true)만 — 저장된 입력 그대로 같은 기간·대회로 다시 계산한다.
 *  · 새 SQL 없음 · 레이트리밋 회원당 분당 10회.
 */
export async function PATCH(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const limited = await enforceRateLimit(request, "training-plan:self-intensity", {
    scope: auth.session.member.id,
  });
  if (limited) return limited;

  const body = await readJsonBody(request);
  const locale = await getRequestLocale();
  const today = todayKstDateKey();
  const result = await updateSelfPlanIntensity(
    getDb(),
    auth.session.member.id,
    body.intensityMode ?? body.intensity_mode,
    today,
    locale,
  );
  if (!result.ok) {
    const err = jsonError(result.error, result.status);
    err.headers.set("Cache-Control", "no-store");
    return err;
  }
  const response = jsonOk({
    today,
    intensityMode: result.intensityMode,
    title: result.title,
    condition: result.condition,
    includeStrength: false,
    selfGenerated: true,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
