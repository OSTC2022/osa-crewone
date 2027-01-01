import { createHash, timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { getSession, isPlatformAdmin } from "@/lib/auth";
import { syncGlobalRaces } from "@/lib/global-race/sync-global-races";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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
 * 🌏 해외 대회(PH Pinoy Fitness · SG RunSociety) 자동 수집 (Vercel Cron 매일 04:20 KST · 플랫폼 관리자 호출)
 *  · `?full=1` 로 호출하면 커서를 무시하고 전수 재수집(관리자 수동).
 *  · 기존 한국 크론(/api/cron/sync-marathons)과 별도 라우트 — 소스별 실패 격리.
 *  · 070 미적용이면 라우트는 200 + { ok:true, skipped:"070-missing" } 으로 안전하게 끝난다.
 */
export async function GET(request: Request) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  let forceFull = false;
  try {
    forceFull = new URL(request.url).searchParams.get("full") === "1";
  } catch {
    forceFull = false;
  }
  const result = await syncGlobalRaces({ trigger: "cron", forceFull });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export async function POST(request: Request) {
  return GET(request);
}
