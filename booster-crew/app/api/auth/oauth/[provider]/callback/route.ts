import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { getSession, issueSession, setSessionCookie } from "@/lib/auth";
import {
  OAUTH_PENDING_COOKIE,
  OAUTH_PENDING_MAX_AGE,
  OAUTH_STATE_COOKIE,
  createOAuthPendingToken,
  decideOAuthAccountAction,
  exchangeOAuthCode,
  getOAuthProviderConfig,
  isOAuthProvider,
  oauthRedirectUri,
  resolveOAuthSecret,
  verifyOAuthStateToken,
  type OAuthProvider,
} from "@/lib/oauth";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ provider: string }> };

type LinkRow = { member_id: string };

function secureCookies(): boolean {
  return process.env.NODE_ENV === "production";
}

function clearStateCookie(response: NextResponse): NextResponse {
  response.cookies.set(OAUTH_STATE_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(),
    path: "/",
    maxAge: 0,
  });
  return response;
}

function loginErrorUrl(origin: string, code: string, provider: OAuthProvider): URL {
  const url = new URL("/login", origin);
  url.searchParams.set("oauth_error", code);
  url.searchParams.set("provider", provider);
  return url;
}

function accountUrl(origin: string, params: Record<string, string>): URL {
  const url = new URL("/account", origin);
  url.searchParams.set("tab", "account");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url;
}

/**
 * GET /api/auth/oauth/[provider]/callback — 카카오·구글 OAuth 콜백.
 *  · state 검증 → code→token 교환 → 프로필 조회
 *  · mode=link + 로그인 상태 → 현재 회원에 연결(이미 다른 회원에 연결된 계정이면 안내 오류)
 *  · 기존 (provider, provider_user_id) 연결 → 기존 회원으로 crew_session 발급 후 리다이렉트
 *  · 미연결 + Google email_verified=true + crew_members.email 정확히 1건 → 자동 연결 후 로그인
 *  · 그 외 기존 이메일 일치(카카오 · 미검증 · 복수 일치) → 자동 연결 금지(로그인 화면 안내)
 *  · 신규 사용자 → 서명된 crew_oauth_pending 쿠키(15분) 저장 후 /auth/oauth/complete 로 이동
 */
export async function GET(request: Request, ctx: RouteContext) {
  const { provider: rawProvider } = await ctx.params;
  const reqUrl = new URL(request.url);
  const origin = reqUrl.origin;

  const jar = await cookies();
  const stateCookie = jar.get(OAUTH_STATE_COOKIE)?.value ?? "";

  if (!isOAuthProvider(rawProvider)) {
    const response = NextResponse.redirect(loginErrorUrl(origin, "unknown_provider", "kakao"));
    return clearStateCookie(response);
  }
  const provider = rawProvider;

  const stateParam = (reqUrl.searchParams.get("state") ?? "").trim();
  const code = (reqUrl.searchParams.get("code") ?? "").trim();
  const errorParam = (reqUrl.searchParams.get("error") ?? "").trim();

  const secret = resolveOAuthSecret();
  const verified = verifyOAuthStateToken(stateCookie, { state: stateParam, provider }, secret);

  // 검증된 state 쿠키가 있으면 그 mode(link/login) 로 돌아갈 화면을 정한다
  const fail = (errorCode: string): NextResponse => {
    const target =
      verified?.mode === "link"
        ? accountUrl(origin, { oauth_error: errorCode, provider })
        : loginErrorUrl(origin, errorCode, provider);
    return clearStateCookie(NextResponse.redirect(target));
  };

  // 사용자가 승인 화면에서 취소/거부하면 code 없이 error=access_denied 로 돌아온다
  if (errorParam) return fail("cancelled");
  if (!code) return fail("cancelled");
  if (!verified) return fail("invalid_state");

  const cfg = getOAuthProviderConfig(provider);
  if (!cfg.configured) return fail("not_configured");

  const exchanged = await exchangeOAuthCode(provider, {
    code,
    redirectUri: oauthRedirectUri(provider, { origin }),
  });
  if (!exchanged.ok) return fail(exchanged.error);
  const profile = exchanged.profile;

  const db = getDb();

  // ── 1) 계정 연결 (mode=link · 로그인 상태) ─────────────────────────────────
  if (verified.mode === "link") {
    const session = await getSession();
    if (!session) return fail("session_expired");
    const memberId = session.member.id;

    const { data: existingRaw } = await db
      .from("crew_member_oauth")
      .select("member_id")
      .eq("provider", provider)
      .eq("provider_user_id", profile.providerUserId)
      .maybeSingle();
    const existing = existingRaw as LinkRow | null;
    if (existing && existing.member_id !== memberId) return fail("already_linked");

    if (!existing) {
      const { error } = await db.from("crew_member_oauth").insert({
        member_id: memberId,
        provider,
        provider_user_id: profile.providerUserId,
        provider_email: profile.email,
        provider_nickname: profile.nickname,
      });
      if (error) {
        if (error.code === "23505") return fail("already_linked");
        console.error("[oauth] link insert failed", error.code ?? "", error.message ?? "");
        return fail("link_failed");
      }
    }

    const response = NextResponse.redirect(accountUrl(origin, { oauth: "linked", provider }));
    return clearStateCookie(response);
  }

  // ── 2) 로그인 / 자동 연결 / 신규 온보딩 ─────────────────────────────────────
  const { data: linkRaw } = await db
    .from("crew_member_oauth")
    .select("member_id")
    .eq("provider", provider)
    .eq("provider_user_id", profile.providerUserId)
    .maybeSingle();
  const existingLinkMemberId = (linkRaw as LinkRow | null)?.member_id ?? null;

  let emailMatchMemberIds: string[] = [];
  if (!existingLinkMemberId && profile.email) {
    const { data: matches } = await db
      .from("crew_members")
      .select("id")
      .ilike("email", profile.email)
      .limit(5);
    emailMatchMemberIds = ((matches as { id: string }[] | null) ?? []).map((row) => row.id);
  }

  const decision = decideOAuthAccountAction({
    provider,
    existingLinkMemberId,
    emailMatchMemberIds,
    emailVerified: profile.emailVerified,
  });

  if (decision.action === "login" || decision.action === "auto_link_and_login") {
    let memberId = decision.memberId;

    if (decision.action === "auto_link_and_login") {
      const { error } = await db.from("crew_member_oauth").insert({
        member_id: memberId,
        provider,
        provider_user_id: profile.providerUserId,
        provider_email: profile.email,
        provider_nickname: profile.nickname,
      });
      if (error) {
        if (error.code === "23505") {
          // 동시 요청으로 먼저 연결된 경우 — 그 회원으로 로그인
          const { data: racedRaw } = await db
            .from("crew_member_oauth")
            .select("member_id")
            .eq("provider", provider)
            .eq("provider_user_id", profile.providerUserId)
            .maybeSingle();
          const raced = racedRaw as LinkRow | null;
          if (!raced?.member_id) return fail("link_failed");
          memberId = raced.member_id;
        } else {
          console.error("[oauth] auto-link insert failed", error.code ?? "", error.message ?? "");
          return fail("link_failed");
        }
      }
    }

    const token = await issueSession(memberId, true);
    const response = NextResponse.redirect(new URL(verified.next, origin));
    clearStateCookie(response);
    setSessionCookie(response, token, true);
    return response;
  }

  if (decision.action === "email_in_use") {
    // 자동 연결 금지 — 기존 회원이 로그인 후 [계정 설정 → 소셜 계정 연결] 에서 연결하도록 안내
    return fail("email_exists");
  }

  // ── 3) 신규 사용자 → 서명된 pending 쿠키(15분) → /auth/oauth/complete ──────────
  const pendingToken = createOAuthPendingToken(
    {
      provider,
      providerUserId: profile.providerUserId,
      email: profile.email,
      emailVerified: profile.emailVerified,
      nickname: profile.nickname,
      profileImage: profile.profileImage,
      next: verified.next,
    },
    secret,
  );
  const response = NextResponse.redirect(new URL("/auth/oauth/complete", origin));
  clearStateCookie(response);
  response.cookies.set(OAUTH_PENDING_COOKIE, pendingToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(),
    path: "/",
    maxAge: OAUTH_PENDING_MAX_AGE,
  });
  return response;
}
