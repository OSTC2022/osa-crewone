import { createHash, timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { getSession, isPlatformAdmin } from "@/lib/auth";
import { syncMarathonEvents } from "@/lib/marathon-sync";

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

/** 전국 공용 마라톤 대회 자동 동기화 (Vercel Cron · 플랫폼 관리자 호출) */
export async function GET(request: Request) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const result = await syncMarathonEvents();
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export async function POST(request: Request) {
  return GET(request);
}
