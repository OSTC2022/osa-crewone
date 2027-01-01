import { createHash, timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { getSession, isPlatformAdmin } from "@/lib/auth";
import {
  applyOneStepGarminImport,
  loadOneStepGarminImportPlan,
} from "@/lib/garmin-onestep-import";
import { getDb, isDbConfigured } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** 30분 자동 동기화 결과 보관 키 (crew_site_settings.key) — /admin 원스텝 가민 카드에서 확인 */
export const ONESTEP_SYNC_STATUS_KEY = "garmin_onestep_sync_status";

function hasCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  // fail-closed — CRON_SECRET 미설정 시 Vercel Cron 포함 모든 비관리자 호출을 401 로 막는다
  if (!secret) return false;
  // 길이 차이로 인한 조기 반환을 없애기 위해 SHA-256 다이제스트로 timing-safe 비교
  const provided = createHash("sha256").update(request.headers.get("authorization") ?? "").digest();
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(provided, expected);
}

async function isAuthorized(request: Request): Promise<boolean> {
  // x-vercel-cron 헤더는 외부에서 위조할 수 있어 인증에 쓰지 않는다.
  //  · Vercel Cron 은 CRON_SECRET 이 설정되면 Authorization: Bearer <CRON_SECRET> 를 자동 전송한다.
  //  · 그 외에는 플랫폼 관리자 세션만 허용.
  if (hasCronSecret(request)) return true;
  const session = await getSession();
  return Boolean(session && isPlatformAdmin(session.member));
}

/**
 * 원스텝 가민 기록 → 크루원 자동 동기화 (Vercel Cron 30분 · 플랫폼 관리자 호출)
 *
 *  · 원스텝 웹훅 팬아웃(실시간)이 어떤 이유로 놓친 활동을 메우는 안전망이다.
 *  · 동일인으로 확인된 회원만 가져오고, 이미 있는 기록(garmin_summary_id·시각±거리 중복)은 건너뛴다 (idempotent).
 *  · 원스텝 테이블은 읽기만 하고 절대 수정하지 않는다.
 *  · 실행 결과(가져옴/남음/실패)를 crew_site_settings 에 남겨 관리자 카드에서 볼 수 있게 한다.
 */
export async function GET(request: Request) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, error: "서버 설정이 완료되지 않았습니다." }, { status: 500 });
  }

  const db = getDb();
  const startedAt = new Date().toISOString();
  try {
    const planBefore = await loadOneStepGarminImportPlan(db);
    const result = await applyOneStepGarminImport(db);
    const planAfter = await loadOneStepGarminImportPlan(db);
    const finishedAt = new Date().toISOString();
    const summary = {
      ok: true,
      lastRunAt: startedAt,
      finishedAt,
      imported: result.totalImported,
      duplicates: result.totalDuplicates,
      failed: result.totalFailed,
      km: result.totalKm,
      pendingBefore: planBefore.confirmedPendingCount,
      pendingAfter: planAfter.confirmedPendingCount,
      confirmedMembers: planAfter.confirmedMemberCount,
      members: result.members.map((m) => ({
        crewMemberId: m.crewMemberId,
        name: m.crewMemberName || m.oneStepName,
        imported: m.imported,
        failed: m.failed,
        error: m.error ?? null,
      })),
    };
    try {
      await db
        .from("crew_site_settings")
        .upsert({ key: ONESTEP_SYNC_STATUS_KEY, value: summary, updated_at: finishedAt }, { onConflict: "key" });
    } catch (error) {
      console.warn("[cron/sync-onestep-garmin] status save failed", error instanceof Error ? error.message : error);
    }
    return NextResponse.json(summary);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const failedAt = new Date().toISOString();
    console.error("[cron/sync-onestep-garmin] failed", message);
    try {
      await db.from("crew_site_settings").upsert(
        {
          key: ONESTEP_SYNC_STATUS_KEY,
          value: { ok: false, lastRunAt: startedAt, finishedAt: failedAt, error: message, imported: 0, failed: 1, pendingAfter: null },
          updated_at: failedAt,
        },
        { onConflict: "key" },
      );
    } catch {
      // 상태 저장 실패는 응답에 영향 없음
    }
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
