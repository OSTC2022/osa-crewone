import { NextResponse } from "next/server";

import { getSession } from "@/lib/auth";
import {
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_MAX_AGE,
  buildOAuthAuthorizeUrl,
  createOAuthStateToken,
  generateOAuthState,
  getOAuthProviderConfig,
  isOAuthProvider,
  oauthRedirectUri,
  resolveOAuthSecret,
  sanitizeOAuthNext,
  type OAuthMode,
} from "@/lib/oauth";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ provider: string }> };

/**
 * GET /api/auth/oauth/[provider]/start — 카카오·구글 OAuth 승인 화면으로 이동.
 *  · query: mode=login(기본) | link(로그인 상태에서 계정에 연결) · next=복귀할 내부 상대 경로
 *  · CSRF state 를 HMAC 서명한 HttpOnly · Secure · SameSite=Lax 쿠키(10분)에 저장한다.
 *  · 아직 키가 등록되지 않은 provider → 500 대신 로그인 화면으로
 *    `?oauth_error=not_configured&provider=...` 리다이렉트(link 모드는 /account?tab=account).
 */
export async function GET(request: Request, ctx: RouteContext) {
  const { provider: rawProvider } = await ctx.params;
  const reqUrl = new URL(request.url);
  const origin = reqUrl.origin;

  if (!isOAuthProvider(rawProvider)) {
    const url = new URL("/login", origin);
    url.searchParams.set("oauth_error", "unknown_provider");
    return NextResponse.redirect(url);
  }
  const provider = rawProvider;

  const mode: OAuthMode = reqUrl.searchParams.get("mode") === "link" ? "link" : "login";
  const next = sanitizeOAuthNext(reqUrl.searchParams.get("next"));

  const errorRedirect = (code: string): NextResponse => {
    if (mode === "link") {
      const url = new URL("/account", origin);
      url.searchParams.set("tab", "account");
      url.searchParams.set("oauth_error", code);
      url.searchParams.set("provider", provider);
      return NextResponse.redirect(url);
    }
    const url = new URL("/login", origin);
    url.searchParams.set("oauth_error", code);
    url.searchParams.set("provider", provider);
    return NextResponse.redirect(url);
  };

  const session = await getSession();
  if (mode === "link" && !session) {
    const url = new URL("/login", origin);
    url.searchParams.set("next", "/account?tab=account");
    return NextResponse.redirect(url);
  }
  // 이미 로그인한 회원이 로그인 버튼을 누른 경우 — 그대로 복귀
  if (mode === "login" && session) {
    return NextResponse.redirect(new URL(next, origin));
  }

  const cfg = getOAuthProviderConfig(provider);
  if (!cfg.configured) {
    return errorRedirect("not_configured");
  }

  const state = generateOAuthState();
  const stateToken = createOAuthStateToken({ state, provider, mode, next }, resolveOAuthSecret());
  const authUrl = buildOAuthAuthorizeUrl(provider, {
    clientId: cfg.clientId,
    redirectUri: oauthRedirectUri(provider, { origin }),
    state,
  });

  const response = NextResponse.redirect(authUrl);
  response.cookies.set(OAUTH_STATE_COOKIE, stateToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: OAUTH_STATE_MAX_AGE,
  });
  return response;
}
