import { jsonError, jsonOk, readJsonBody } from "@/lib/api";
import { getSession } from "@/lib/auth";
import { todayKstDateKey } from "@/lib/kst";
import {
  buildPlanRequestRecord,
  newPlanRequestId,
  validatePlanRequestInput,
} from "@/lib/plan-requests";
import { appendStoredPlanRequest, matchApprovedMemberIdByName } from "@/lib/plan-requests-server";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * 간편 스케줄 신청 링크(/plan-request) — 신청서 제출 (비로그인 · 로그인 모두 가능)
 *
 *   POST /api/plan-requests
 *     body: { name, heightCm, weightKg, goalEvent: "full"|"half"|"10k"|"5k", goalSeconds,
 *             goalRaceName?, goalRaceDate?, goalRaceId?, pointDays: ["화","목",...], memo? }
 *   · 입력 검증(이름·키/체중 범위·종목·목표 기록 세계기록 하한·요일 1~3개 + 연속 차단·메모 길이)
 *   · 로그인 회원이면 memberId = 세션 회원, 비로그인이면 승인 회원 이름이 정확히 1명 일치할 때만 연결
 *   · 저장: crew_site_settings(key = training_plan_requests) JSONB — 새 SQL 없음. 최신이 앞, 300건 상한
 *   · IP 레이트리밋(분당 10회)으로 도배 차단
 */
export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, "plan-request:submit");
  if (limited) return limited;

  const body = await readJsonBody(request);
  const today = todayKstDateKey();
  const validated = validatePlanRequestInput(body, { todayKey: today });
  if (!validated.ok) return jsonError(validated.error, 400);

  // 로그인 세션은 선택 — 비로그인 신청도 받는다
  const session = await getSession().catch(() => null);
  const db = getDb();
  let memberId: string | null = session?.member.id ?? null;
  if (!memberId) memberId = await matchApprovedMemberIdByName(db, validated.value.name);

  const record = buildPlanRequestRecord(validated.value, {
    id: newPlanRequestId(),
    createdAt: new Date().toISOString(),
    memberId,
  });
  const saved = await appendStoredPlanRequest(db, record);
  if (!saved.ok) return jsonError(saved.error, saved.status);

  const response = jsonOk(
    {
      requestId: record.id,
      createdAt: record.createdAt,
      memberLinked: Boolean(record.memberId),
    },
    201,
  );
  response.headers.set("Cache-Control", "no-store");
  return response;
}
