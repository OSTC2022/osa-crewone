import { NextResponse } from "next/server";

import { getOAuthProviderStatus } from "@/lib/oauth";

export const dynamic = "force-dynamic";

/**
 * GET /api/auth/oauth/providers — 소셜 로그인 버튼 활성화 여부만 알려준다.
 *  · 응답: { kakao: boolean, google: boolean }
 *  · 키 값(클라이언트 ID·시크릿)은 절대 내보내지 않는다 — 환경변수가 등록돼 있는지 여부만.
 */
export async function GET() {
  const status = getOAuthProviderStatus();
  const response = NextResponse.json({ kakao: status.kakao, google: status.google }, { status: 200 });
  response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  return response;
}
