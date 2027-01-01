import { jsonError, jsonOk, readJsonBody, requireSession } from "@/lib/api";
import { loadActiveAssignedPlanRow } from "@/lib/assigned-training-plans-server";
import { parseAssignedPlanJson } from "@/lib/assigned-training-plans";
import {
  hasConditionContent,
  isDailyConditionLevel,
  isConditionSymptomKey,
  isPainAreaKey,
  normalizeDailyConditionsByDate,
  type ConditionSymptomKey,
  type DailyConditionRecord,
  type DailyConditionLevel,
  type PainAreaKey,
} from "@/lib/condition-scoring";
import { getRequestLocale } from "@/lib/i18n/server";
import { addDaysToDateKey, todayKstDateKey } from "@/lib/kst";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * POST /api/training-plans/me/condition — 오늘(날짜별) 컨디션 체크 자동 저장/수정
 *   body: { date: "YYYY-MM-DD", condition: "good"|"normal"|"tired"|"pain"|null,
 *           symptoms?: string[], painAreas?: string[], remove?: boolean }
 *  · 본인(member_id) 의 활성·비만료 플랜 plan_json 루트 dailyConditionsByDate 에 저장한다(새 SQL 없음).
 *  · 훈련 시작 14일 전부터 대회일까지의 날짜만 허용(시작 전 컨디션도 첫 주 자동 조정에 반영).
 *  · 아무 항목도 없거나 remove:true 면 그 날짜 기록을 삭제한다.
 *  · 레이트리밋: 회원당 분당 30회.
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const memberId = auth.session.member.id;

  const limited = await enforceRateLimit(request, "training-plan:condition", { scope: memberId });
  if (limited) return limited;

  const locale = await getRequestLocale();
  const en = String(locale ?? "").toLowerCase().startsWith("en");
  const body = await readJsonBody(request);
  const dateRaw = typeof body.date === "string" ? body.date.slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) {
    return jsonError(en ? "Please check the date." : "날짜를 확인해 주세요.", 400);
  }

  let condition: DailyConditionLevel | null = null;
  if (body.condition !== undefined && body.condition !== null && body.condition !== "") {
    if (!isDailyConditionLevel(body.condition)) {
      return jsonError(
        en ? "Condition must be good, normal, tired or pain." : "컨디션은 좋음 · 보통 · 피곤 · 통증 중에서 선택해 주세요.",
        400,
      );
    }
    condition = body.condition;
  }
  const symptoms: ConditionSymptomKey[] = Array.isArray(body.symptoms)
    ? Array.from(new Set(body.symptoms.filter(isConditionSymptomKey)))
    : [];
  const painAreas: PainAreaKey[] = Array.isArray(body.painAreas)
    ? Array.from(new Set(body.painAreas.filter(isPainAreaKey)))
    : [];
  const remove = body.remove === true;

  const today = todayKstDateKey();
  const db = getDb();
  const row = await loadActiveAssignedPlanRow(db, memberId, today);
  if (!row) {
    return jsonError(en ? "No active training plan." : "진행 중인 훈련 플랜이 없어요.", 404);
  }
  const startMin = addDaysToDateKey(String(row.start_date).slice(0, 10), -14);
  const raceDate = String(row.race_date).slice(0, 10);
  if (dateRaw < startMin || dateRaw > raceDate) {
    return jsonError(en ? "This date is outside the training period." : "이 훈련 기간의 날짜가 아니에요.", 400);
  }

  const nowIso = new Date().toISOString();
  const record: DailyConditionRecord = {
    date: dateRaw,
    condition,
    symptoms,
    painAreas,
    updatedAt: nowIso,
  };
  const empty = remove || !hasConditionContent(record);

  // 최신 plan_json 을 다시 읽어 병합한다(다른 저장과 겹쳐도 최신 본문 위에 얹는다).
  let freshPlan = parseAssignedPlanJson(row.plan_json);
  try {
    const { data: freshRow } = await db
      .from("assigned_training_plans")
      .select("plan_json")
      .eq("id", row.id)
      .maybeSingle();
    const freshRaw = (freshRow as { plan_json?: unknown } | null)?.plan_json;
    freshPlan = parseAssignedPlanJson(freshRaw) ?? freshPlan;
  } catch {
    // 최신 재조회 실패 시 처음 읽은 본문으로 진행
  }
  if (!freshPlan) {
    return jsonError(en ? "Could not read the saved schedule." : "저장된 스케줄을 읽지 못했어요.", 422);
  }

  const records = normalizeDailyConditionsByDate(freshPlan.dailyConditionsByDate);
  if (empty) delete records[dateRaw];
  else records[dateRaw] = record;

  const nextPlan = { ...freshPlan, dailyConditionsByDate: records };
  const { error } = await db
    .from("assigned_training_plans")
    .update({ plan_json: nextPlan as unknown as Record<string, unknown> })
    .eq("id", row.id)
    .eq("member_id", memberId)
    .eq("status", "active");
  if (error) {
    console.error("[assigned-plans] saveMemberDailyCondition", error.message);
    return jsonError(en ? "Could not save the condition." : "컨디션을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.", 500);
  }

  const response = jsonOk({
    ok: true,
    date: dateRaw,
    record: empty ? null : record,
    records,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
