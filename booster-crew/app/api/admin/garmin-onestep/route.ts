import { jsonError, jsonOk, readJsonBody, requireSession } from "@/lib/api";
import { isPlatformAdmin } from "@/lib/auth";
import {
  applyOneStepGarminImport,
  loadOneStepGarminImportPlan,
} from "@/lib/garmin-onestep-import";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb, isDbConfigured } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function requireAdmin() {
  const auth = await requireSession();
  if (auth.error) return { error: auth.error };
  if (!isPlatformAdmin(auth.session.member)) {
    return { error: jsonError("플랫폼 관리자만 사용할 수 있습니다.", 403) };
  }
  return { error: null };
}

/**
 * GET /api/admin/garmin-onestep — 원스텝 가민 연동 회원 ↔ 크루원 회원 매칭·가져올 기록 미리보기 (읽기 전용)
 *   + 자동 동기화 상태(30분 크론 결과 · 웹훅 팬아웃 실패 기록)
 * POST /api/admin/garmin-onestep — 확인 모달에서 승인한 뒤 실제 동기화 (body: { crewMemberIds?: string[] })
 */

export type GarminAutoSyncHealth = {
  lastAutoSyncAt: string | null;
  lastAutoSyncOk: boolean | null;
  lastAutoSyncImported: number | null;
  lastAutoSyncFailed: number | null;
  lastAutoSyncPending: number | null;
  lastAutoSyncError: string | null;
  fanoutFailureCount: number;
  lastFanoutFailureAt: string | null;
  lastFanoutFailureMessage: string | null;
};

function buildHealth(rows: { key: string; value: unknown }[]): GarminAutoSyncHealth {
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const sync = (byKey.get("garmin_onestep_sync_status") ?? null) as Record<string, unknown> | null;
  const fanout = (byKey.get("garmin_fanout_health") ?? null) as Record<string, unknown> | null;
  const failures = Array.isArray(fanout?.failures) ? (fanout?.failures as unknown[]) : [];
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return {
    lastAutoSyncAt: typeof sync?.finishedAt === "string" ? (sync.finishedAt as string) : null,
    lastAutoSyncOk: typeof sync?.ok === "boolean" ? (sync.ok as boolean) : null,
    lastAutoSyncImported: num(sync?.imported),
    lastAutoSyncFailed: num(sync?.failed),
    lastAutoSyncPending: num(sync?.pendingAfter),
    lastAutoSyncError: typeof sync?.error === "string" ? (sync.error as string) : null,
    fanoutFailureCount: failures.length,
    lastFanoutFailureAt: typeof fanout?.lastFailureAt === "string" ? (fanout.lastFailureAt as string) : null,
    lastFanoutFailureMessage: typeof fanout?.lastMessage === "string" ? (fanout.lastMessage as string) : null,
  };
}

export async function GET() {
  const guard = await requireAdmin();
  if (guard.error) return guard.error;
  if (!isDbConfigured()) return jsonError("서버 설정이 완료되지 않았습니다.", 500);
  try {
    const db = getDb();
    const [plan, settingsRes] = await Promise.all([
      loadOneStepGarminImportPlan(db),
      db
        .from("crew_site_settings")
        .select("key, value")
        .in("key", ["garmin_onestep_sync_status", "garmin_fanout_health"]),
    ]);
    const health = settingsRes.error
      ? buildHealth([])
      : buildHealth(((settingsRes.data as { key: string; value: unknown }[] | null) ?? []));
    return jsonOk({ plan, health });
  } catch (error) {
    console.error("[admin/garmin-onestep] GET failed", error instanceof Error ? error.message : error);
    return jsonError("원스텝 가민 기록 현황을 불러오지 못했습니다.", 500);
  }
}

export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, "admin:garmin-import");
  if (limited) return limited;
  const guard = await requireAdmin();
  if (guard.error) return guard.error;
  if (!isDbConfigured()) return jsonError("서버 설정이 완료되지 않았습니다.", 500);

  const body = await readJsonBody(request);
  const rawIds = Array.isArray(body.crewMemberIds) ? body.crewMemberIds : null;
  const crewMemberIds = rawIds
    ? rawIds.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim())
    : undefined;
  if (rawIds && crewMemberIds && crewMemberIds.length === 0) {
    return jsonError("가져올 회원을 선택해 주세요.", 400);
  }
  try {
    const result = await applyOneStepGarminImport(getDb(), { crewMemberIds });
    return jsonOk({ result });
  } catch (error) {
    console.error("[admin/garmin-onestep] POST failed", error instanceof Error ? error.message : error);
    return jsonError("원스텝 가민 기록 동기화 중 오류가 발생했습니다.", 500);
  }
}
