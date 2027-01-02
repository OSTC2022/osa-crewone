import { NextResponse } from "next/server";

import { getSession } from "@/lib/auth";
import { AUTO_RSVP_PARAM, sanitizeAutoRsvpNext } from "@/lib/crew-rsvp";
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

/** next 안에 autoRsvp 쿼리가 들어 있는지 — 들어 있으면 /cal/{token} 전용 검증을 쓴다 */
function rawNextHasAutoRsvp(nextRaw: string | null): boolean {
  if (!nextRaw) return false;
  const q = nextRaw.indexOf("?");
  if (q < 0) return false;
  return new URLSearchParams(nextRaw.slice(q + 1)).has(AUTO_RSVP_PARAM);
}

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
  // ?next= 값 검증 — autoRsvp(참석 자동 체크)가 붙은 복귀는 같은 사이트의 /cal/{token} 경로만 허용한다
  //  (통과 못 하면 /home 으로 — 외부 URL·다른 경로로의 오픈 리다이렉트를 막는다)
  const nextRaw = reqUrl.searchParams.get("next");
  const nextHasAutoRsvp = rawNextHasAutoRsvp(nextRaw);
  const next = nextHasAutoRsvp
    ? (sanitizeAutoRsvpNext(nextRaw) ?? "/home")
    : sanitizeOAuthNext(nextRaw);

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
