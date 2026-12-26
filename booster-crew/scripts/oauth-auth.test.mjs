/**
 * lib/oauth.ts 단위 테스트 — 카카오·구글 소셜 로그인 (외부 의존성 0 · Node 내장 test runner + 타입 스트리핑)
 *   실행: node --experimental-strip-types --test scripts/oauth-auth.test.mjs   (booster-crew 폴더에서)
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  OAUTH_ERROR_MESSAGES,
  OAUTH_LAST_LOGIN_ERROR,
  OAUTH_PENDING_COOKIE,
  OAUTH_PENDING_MAX_AGE,
  OAUTH_PENDING_TTL_MS,
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_MAX_AGE,
  OAUTH_STATE_TTL_MS,
  buildOAuthAuthorizeUrl,
  canUnlinkOAuth,
  createOAuthPendingToken,
  createOAuthStateToken,
  decideOAuthAccountAction,
  generateOAuthState,
  getOAuthProviderConfig,
  getOAuthProviderStatus,
  isOAuthProvider,
  oauthErrorMessage,
  oauthLinkedMessage,
  oauthNotConfiguredMessage,
  oauthPlaceholderPhone,
  oauthRedirectUri,
  parseGoogleUser,
  parseKakaoUser,
  resolveOAuthSecret,
  sanitizeOAuthNext,
  signOAuthPayload,
  verifyOAuthPayload,
  verifyOAuthPendingToken,
  verifyOAuthStateToken,
} from "../lib/oauth.ts";

const SECRET = "test-secret-0123456789abcdef";
const T0 = 1_800_000_000_000; // 고정 시각 (2027-01-15 근처)

// ── 1) state 생성 · 검증 ────────────────────────────────────────────────────────

test("state 는 매번 다른 32자리 hex 를 만든다", () => {
  const a = generateOAuthState();
  const b = generateOAuthState();
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.match(b, /^[0-9a-f]{32}$/);
  assert.notEqual(a, b);
});

test("state 쿠키 토큰 — 서명·provider·state·mode·next 왕복 검증", () => {
  const state = generateOAuthState();
  const token = createOAuthStateToken(
    { state, provider: "kakao", mode: "login", next: "/ranking?tab=week" },
    SECRET,
    T0,
  );
  const ok = verifyOAuthStateToken(token, { state, provider: "kakao" }, SECRET, T0 + 1000);
  assert.ok(ok);
  assert.equal(ok.state, state);
  assert.equal(ok.provider, "kakao");
  assert.equal(ok.mode, "login");
  assert.equal(ok.next, "/ranking?tab=week");
  assert.equal(ok.iat, T0);

  // mode=link
  const linkToken = createOAuthStateToken({ state, provider: "google", mode: "link", next: "//evil.com" }, SECRET, T0);
  const link = verifyOAuthStateToken(linkToken, { state, provider: "google" }, SECRET, T0);
  assert.ok(link);
  assert.equal(link.mode, "link");
  assert.equal(link.next, "/home", "위험한 next 는 저장 시점에 이미 /home 으로 정제");
});

test("state 검증 — state 불일치 · provider 불일치 · 다른 비밀값 · 변조 · 만료 · 빈 값 모두 거부", () => {
  const state = generateOAuthState();
  const token = createOAuthStateToken({ state, provider: "kakao", mode: "login" }, SECRET, T0);

  assert.equal(verifyOAuthStateToken(token, { state: generateOAuthState(), provider: "kakao" }, SECRET, T0), null);
  assert.equal(verifyOAuthStateToken(token, { state, provider: "google" }, SECRET, T0), null);
  assert.equal(verifyOAuthStateToken(token, { state, provider: "kakao" }, "other-secret", T0), null);
  assert.equal(verifyOAuthStateToken(token, { state: "", provider: "kakao" }, SECRET, T0), null);
  assert.equal(verifyOAuthStateToken("", { state, provider: "kakao" }, SECRET, T0), null);
  assert.equal(verifyOAuthStateToken(null, { state, provider: "kakao" }, SECRET, T0), null);

  // 서명 변조
  const [body, sig] = token.split(".");
  const tamperedSig = (sig[0] === "A" ? "B" : "A") + sig.slice(1);
  assert.equal(verifyOAuthStateToken(`${body}.${tamperedSig}`, { state, provider: "kakao" }, SECRET, T0), null);
  // payload 변조(다른 state 를 넣고 기존 서명 재사용)
  const otherBody = Buffer.from(JSON.stringify({ s: generateOAuthState(), p: "kakao", m: "login", n: "/home", iat: T0 })).toString("base64url");
  assert.equal(verifyOAuthStateToken(`${otherBody}.${sig}`, { state, provider: "kakao" }, SECRET, T0), null);
  // 형식 오류
  assert.equal(verifyOAuthStateToken("not-a-token", { state, provider: "kakao" }, SECRET, T0), null);
  assert.equal(verifyOAuthStateToken("a.b.c", { state, provider: "kakao" }, SECRET, T0), null);

  // 만료 — 정확히 TTL 이내는 통과, 초과는 거부
  assert.ok(verifyOAuthStateToken(token, { state, provider: "kakao" }, SECRET, T0 + OAUTH_STATE_TTL_MS));
  assert.equal(verifyOAuthStateToken(token, { state, provider: "kakao" }, SECRET, T0 + OAUTH_STATE_TTL_MS + 1), null);
  // 발급 시각이 1분 넘게 미래면 거부
  assert.equal(verifyOAuthStateToken(token, { state, provider: "kakao" }, SECRET, T0 - 61_000), null);
});

// ── 2) pending 쿠키 — 서명 · 만료(15분) · 변조 ───────────────────────────────────

test("pending 토큰 — 서명·프로필 왕복 · 15분 만료 · 변조 거부", () => {
  const token = createOAuthPendingToken(
    {
      provider: "kakao",
      providerUserId: "1234567890",
      email: null,
      emailVerified: false,
      nickname: "러너",
      profileImage: "https://example.com/p.jpg",
      next: "/crews/abc",
    },
    SECRET,
    T0,
  );
  const ok = verifyOAuthPendingToken(token, SECRET, T0 + 1000);
  assert.ok(ok);
  assert.equal(ok.provider, "kakao");
  assert.equal(ok.providerUserId, "1234567890");
  assert.equal(ok.email, null);
  assert.equal(ok.emailVerified, false);
  assert.equal(ok.nickname, "러너");
  assert.equal(ok.profileImage, "https://example.com/p.jpg");
  assert.equal(ok.next, "/crews/abc");

  // 15분 TTL
  assert.ok(verifyOAuthPendingToken(token, SECRET, T0 + OAUTH_PENDING_TTL_MS));
  assert.equal(verifyOAuthPendingToken(token, SECRET, T0 + OAUTH_PENDING_TTL_MS + 1), null);

  // 다른 비밀값 · 변조 · 형식 오류
  assert.equal(verifyOAuthPendingToken(token, "other-secret", T0), null);
  const [body, sig] = token.split(".");
  assert.equal(verifyOAuthPendingToken(`${body}.${"A".repeat(sig.length)}`, SECRET, T0), null);
  assert.equal(verifyOAuthPendingToken(`${body}x.${sig}`, SECRET, T0), null);
  assert.equal(verifyOAuthPendingToken("garbage", SECRET, T0), null);
  assert.equal(verifyOAuthPendingToken(null, SECRET, T0), null);

  // payload 에 이상한 provider / 빈 providerUserId 가 들어가면 거부(서명은 맞아도)
  const badProvider = signOAuthPayload({ p: "naver", u: "1", iat: T0 }, SECRET);
  assert.equal(verifyOAuthPendingToken(badProvider, SECRET, T0), null);
  const emptyUser = signOAuthPayload({ p: "google", u: "   ", iat: T0 }, SECRET);
  assert.equal(verifyOAuthPendingToken(emptyUser, SECRET, T0), null);
});

test("pending 토큰의 next 도 안전 경로만 남긴다", () => {
  const token = createOAuthPendingToken(
    { provider: "google", providerUserId: "sub-1", email: "A@Example.com", emailVerified: true, next: "https://evil.com/x" },
    SECRET,
    T0,
  );
  const ok = verifyOAuthPendingToken(token, SECRET, T0);
  assert.ok(ok);
  assert.equal(ok.next, "/home");
  assert.equal(ok.email, "a@example.com");
  assert.equal(ok.emailVerified, true);
});

// ── 3) 카카오 · 구글 사용자 정보 파싱 ────────────────────────────────────────────

test("카카오 — 이메일이 없는 계정도 정상 파싱한다 (email: null)", () => {
  const profile = parseKakaoUser({
    id: 4212345678,
    properties: { nickname: "오산러너" },
    kakao_account: { profile: { nickname: "오산러너", profile_image_url: "https://img/k.jpg" } },
  });
  assert.ok(profile);
  assert.equal(profile.provider, "kakao");
  assert.equal(profile.providerUserId, "4212345678");
  assert.equal(profile.email, null);
  assert.equal(profile.emailVerified, false);
  assert.equal(profile.nickname, "오산러너");
  assert.equal(profile.profileImage, "https://img/k.jpg");
});

test("카카오 — 이메일 동의 계정은 소문자 이메일과 인증 여부를 읽는다", () => {
  const profile = parseKakaoUser({
    id: 99,
    kakao_account: {
      email: "Runner@Kakao.com",
      is_email_verified: true,
      profile: { nickname: "카카오러너" },
    },
  });
  assert.ok(profile);
  assert.equal(profile.email, "runner@kakao.com");
  assert.equal(profile.emailVerified, true);
  assert.equal(profile.nickname, "카카오러너");
});

test("카카오 — id 가 없거나 잘못된 응답이면 null", () => {
  assert.equal(parseKakaoUser(null), null);
  assert.equal(parseKakaoUser({}), null);
  assert.equal(parseKakaoUser({ id: "" }), null);
  assert.equal(parseKakaoUser({ kakao_account: { email: "a@b.com" } }), null);
  assert.equal(parseKakaoUser("oops"), null);
});

test("구글 — sub · 이메일 · email_verified(boolean true 만 인정) · 이름 파싱", () => {
  const verified = parseGoogleUser({
    sub: "1082049",
    email: "Runner@Gmail.com",
    email_verified: true,
    name: "김러너",
    picture: "https://img/g.jpg",
  });
  assert.ok(verified);
  assert.equal(verified.provider, "google");
  assert.equal(verified.providerUserId, "1082049");
  assert.equal(verified.email, "runner@gmail.com");
  assert.equal(verified.emailVerified, true);
  assert.equal(verified.nickname, "김러너");
  assert.equal(verified.profileImage, "https://img/g.jpg");

  // email_verified 가 문자열/누락이면 미검증 — "true" 문자열은 인정하지 않는다
  assert.equal(parseGoogleUser({ sub: "1", email: "a@gmail.com", email_verified: "true" }).emailVerified, false);
  assert.equal(parseGoogleUser({ sub: "1", email: "a@gmail.com" }).emailVerified, false);
  assert.equal(parseGoogleUser({ sub: "1", email_verified: true }).email, null);
  assert.equal(parseGoogleUser({ sub: "1", email_verified: true }).emailVerified, false);
  assert.equal(parseGoogleUser({ sub: "" }), null);
  assert.equal(parseGoogleUser(null), null);
});

// ── 4) 구글 email_verified 매칭 가드 · 계정 연결 판정 ─────────────────────────────

test("기존 소셜 연결이 있으면 이메일과 무관하게 그 회원으로 로그인", () => {
  const d = decideOAuthAccountAction({
    provider: "kakao",
    existingLinkMemberId: "m-1",
    emailMatchMemberIds: ["m-2"],
    emailVerified: false,
  });
  assert.deepEqual(d, { action: "login", memberId: "m-1" });
});

test("이메일 일치 회원이 없으면 신규(온보딩)", () => {
  assert.deepEqual(
    decideOAuthAccountAction({ provider: "google", emailMatchMemberIds: [], emailVerified: true }),
    { action: "onboarding" },
  );
  assert.deepEqual(
    decideOAuthAccountAction({ provider: "kakao", emailMatchMemberIds: [], emailVerified: false }),
    { action: "onboarding" },
  );
});

test("Google + email_verified=true + 정확히 1건 일치 → 자동 연결 후 로그인", () => {
  assert.deepEqual(
    decideOAuthAccountAction({ provider: "google", emailMatchMemberIds: ["m-1"], emailVerified: true }),
    { action: "auto_link_and_login", memberId: "m-1" },
  );
});

test("구글 검증 이메일이어도 복수 일치(2건 이상)면 자동 연결 금지", () => {
  const d = decideOAuthAccountAction({ provider: "google", emailMatchMemberIds: ["m-1", "m-2"], emailVerified: true });
  assert.deepEqual(d, { action: "email_in_use", matchCount: 2 });
  // 같은 id 중복은 1건으로 본다
  assert.deepEqual(
    decideOAuthAccountAction({ provider: "google", emailMatchMemberIds: ["m-1", "m-1"], emailVerified: true }),
    { action: "auto_link_and_login", memberId: "m-1" },
  );
});

test("구글 이메일이 미검증(email_verified !== true)이면 일치해도 자동 연결 금지", () => {
  assert.deepEqual(
    decideOAuthAccountAction({ provider: "google", emailMatchMemberIds: ["m-1"], emailVerified: false }),
    { action: "email_in_use", matchCount: 1 },
  );
  assert.deepEqual(
    decideOAuthAccountAction({ provider: "google", emailMatchMemberIds: ["m-1"] }),
    { action: "email_in_use", matchCount: 1 },
  );
});

test("카카오는 이메일이 일치해도 자동 연결하지 않는다", () => {
  assert.deepEqual(
    decideOAuthAccountAction({ provider: "kakao", emailMatchMemberIds: ["m-1"], emailVerified: true }),
    { action: "email_in_use", matchCount: 1 },
  );
});

// ── 5) 미설정 provider 처리 · 상태 노출 ─────────────────────────────────────────

test("provider 활성화 여부 — 카카오는 client id 만 있어도, 구글은 id+secret 둘 다 있어야 켜진다", () => {
  assert.deepEqual(getOAuthProviderStatus({}), { kakao: false, google: false });
  assert.deepEqual(getOAuthProviderStatus({ KAKAO_CLIENT_ID: "k-id" }), { kakao: true, google: false });
  assert.deepEqual(getOAuthProviderStatus({ KAKAO_CLIENT_SECRET: "only-secret" }), { kakao: false, google: false });
  assert.deepEqual(getOAuthProviderStatus({ GOOGLE_OAUTH_CLIENT_ID: "g-id" }), { kakao: false, google: false });
  assert.deepEqual(getOAuthProviderStatus({ GOOGLE_OAUTH_CLIENT_ID: "g-id", GOOGLE_OAUTH_CLIENT_SECRET: "g-sec" }), {
    kakao: false,
    google: true,
  });
  assert.deepEqual(
    getOAuthProviderStatus({ KAKAO_CLIENT_ID: "k", GOOGLE_OAUTH_CLIENT_ID: "g", GOOGLE_OAUTH_CLIENT_SECRET: "s" }),
    { kakao: true, google: true },
  );
  // 공백만 있는 값은 미설정으로 본다
  assert.deepEqual(getOAuthProviderStatus({ KAKAO_CLIENT_ID: "   " }), { kakao: false, google: false });
});

test("getOAuthProviderConfig — 시크릿은 configured 판정에만 쓰고 상태 응답에는 내보내지 않는다", () => {
  const cfg = getOAuthProviderConfig("google", { GOOGLE_OAUTH_CLIENT_ID: " g-id ", GOOGLE_OAUTH_CLIENT_SECRET: " g-sec " });
  assert.equal(cfg.configured, true);
  assert.equal(cfg.clientId, "g-id");
  assert.equal(cfg.clientSecret, "g-sec");
  assert.equal(isOAuthProvider("kakao"), true);
  assert.equal(isOAuthProvider("google"), true);
  assert.equal(isOAuthProvider("naver"), false);
  assert.equal(isOAuthProvider(""), false);
});

test("미설정 provider 안내 문구 · 오류 코드 메시지", () => {
  assert.equal(oauthNotConfiguredMessage("kakao"), "카카오 키 연결 준비 중이에요. 지금은 이메일로 가입할 수 있어요.");
  assert.equal(oauthNotConfiguredMessage("google"), "구글 키 연결 준비 중이에요. 지금은 이메일로 가입할 수 있어요.");
  assert.ok(OAUTH_ERROR_MESSAGES.not_configured.includes("준비 중"));
  assert.ok(oauthErrorMessage("not_configured").includes("준비 중"));
  assert.ok(oauthErrorMessage("already_linked").includes("다른 크루원"));
  assert.ok(oauthErrorMessage("email_exists").includes("소셜 계정 연결"));
  assert.equal(oauthErrorMessage(""), "");
  assert.ok(oauthErrorMessage("some_unknown_code").length > 0);
  assert.equal(oauthErrorMessage("unlink_guard"), OAUTH_LAST_LOGIN_ERROR);
  assert.ok(oauthLinkedMessage("kakao").includes("카카오"));
  assert.ok(oauthLinkedMessage("google").includes("구글"));
});

// ── 6) safe next 경로 검증 ───────────────────────────────────────────────────────

test("next 경로 — 내부 상대 경로만 허용, 외부 URL·프로토콜·백슬래시·제어문자 거부", () => {
  assert.equal(sanitizeOAuthNext("/home"), "/home");
  assert.equal(sanitizeOAuthNext("/ranking?tab=week#top"), "/ranking?tab=week#top");
  assert.equal(sanitizeOAuthNext("/crews/abc/room"), "/crews/abc/room");
  assert.equal(sanitizeOAuthNext("  /lounge  "), "/lounge");

  for (const bad of [
    "//evil.com",
    "https://evil.com",
    "http://evil.com/path",
    "javascript:alert(1)",
    "/\\evil.com",
    "\\\\evil.com",
    "/path\\to",
    "login",
    "",
    "   ",
    null,
    undefined,
    123,
    "/home\nSet-Cookie: a=1",
    "/home\u0000",
    "/api/auth/oauth/kakao/start",
    "/api/me/profile",
    "/login?next=/home",
    "/auth/oauth/complete",
    `/${"a".repeat(300)}`,
  ]) {
    assert.equal(sanitizeOAuthNext(bad), "/home", `bad next: ${String(bad)}`);
  }
  // fallback 지정
  assert.equal(sanitizeOAuthNext("https://evil.com", "/account"), "/account");
});

// ── 7) 마지막 로그인 수단 해제 방지 ──────────────────────────────────────────────

test("마지막 로그인 수단 — 비밀번호 없고 다른 소셜도 없으면 해제 거부, 아니면 허용", () => {
  assert.equal(canUnlinkOAuth({ hasPassword: false, otherLinkedProviders: 0 }), false);
  assert.equal(canUnlinkOAuth({ hasPassword: false, otherLinkedProviders: 1 }), true);
  assert.equal(canUnlinkOAuth({ hasPassword: true, otherLinkedProviders: 0 }), true);
  assert.equal(canUnlinkOAuth({ hasPassword: true, otherLinkedProviders: 2 }), true);
});

// ── 8) Redirect URI · 승인 URL · 서명 비밀값 · 자리 연락처 ────────────────────────

test("Redirect URI — NEXT_PUBLIC_SITE_URL 우선, 없으면 요청 origin, 예전 도메인은 공식 주소로 교정", () => {
  assert.equal(
    oauthRedirectUri("kakao", { env: { NEXT_PUBLIC_SITE_URL: "https://crewone.co.kr/" } }),
    "https://crewone.co.kr/api/auth/oauth/kakao/callback",
  );
  assert.equal(
    oauthRedirectUri("google", { env: { NEXT_PUBLIC_SITE_URL: "https://crewone.co.kr" } }),
    "https://crewone.co.kr/api/auth/oauth/google/callback",
  );
  assert.equal(
    oauthRedirectUri("kakao", { env: { NEXT_PUBLIC_SITE_URL: "https://osa-booster.vercel.app" }, origin: "https://crewone.co.kr" }),
    "https://crewone.co.kr/api/auth/oauth/kakao/callback",
  );
  assert.equal(
    oauthRedirectUri("google", { env: {}, origin: "http://127.0.0.1:3114" }),
    "http://127.0.0.1:3114/api/auth/oauth/google/callback",
  );
  assert.equal(
    oauthRedirectUri("kakao", { env: {}, origin: null }),
    "https://crewone.co.kr/api/auth/oauth/kakao/callback",
  );
});

test("승인 URL — 카카오/구글 필수 파라미터(client_id · redirect_uri · response_type=code · state)", () => {
  const state = generateOAuthState();
  const kakao = new URL(
    buildOAuthAuthorizeUrl("kakao", {
      clientId: "kakao-client",
      redirectUri: "https://crewone.co.kr/api/auth/oauth/kakao/callback",
      state,
    }),
  );
  assert.equal(kakao.origin + kakao.pathname, "https://kauth.kakao.com/oauth/authorize");
  assert.equal(kakao.searchParams.get("client_id"), "kakao-client");
  assert.equal(kakao.searchParams.get("redirect_uri"), "https://crewone.co.kr/api/auth/oauth/kakao/callback");
  assert.equal(kakao.searchParams.get("response_type"), "code");
  assert.equal(kakao.searchParams.get("state"), state);
  assert.equal(kakao.searchParams.get("client_secret"), null, "시크릿은 승인 URL 에 넣지 않는다");

  const google = new URL(
    buildOAuthAuthorizeUrl("google", {
      clientId: "google-client",
      redirectUri: "https://crewone.co.kr/api/auth/oauth/google/callback",
      state,
    }),
  );
  assert.equal(google.origin + google.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(google.searchParams.get("client_id"), "google-client");
  assert.equal(google.searchParams.get("redirect_uri"), "https://crewone.co.kr/api/auth/oauth/google/callback");
  assert.equal(google.searchParams.get("response_type"), "code");
  assert.equal(google.searchParams.get("state"), state);
  assert.equal(google.searchParams.get("scope"), "openid email profile");
  assert.ok(google.searchParams.get("scope").includes("email"));
  assert.equal(google.searchParams.get("client_secret"), null);
});

test("서명 비밀값 — OAUTH_STATE_SECRET → 세션 시크릿 → 서비스 롤 키 파생 → 랜덤 폴백 (하드코딩 없음)", () => {
  assert.equal(resolveOAuthSecret({ OAUTH_STATE_SECRET: "s1", SESSION_SECRET: "s2" }), "s1");
  assert.equal(resolveOAuthSecret({ SESSION_SECRET: "s2", SUPABASE_SERVICE_ROLE_KEY: "k" }), "s2");
  const a = resolveOAuthSecret({ SUPABASE_SERVICE_ROLE_KEY: "service-key-abc" });
  const b = resolveOAuthSecret({ SUPABASE_SERVICE_ROLE_KEY: "service-key-abc" });
  const c = resolveOAuthSecret({ SUPABASE_SERVICE_ROLE_KEY: "service-key-xyz" });
  assert.equal(a.length, 64);
  assert.equal(a, b, "같은 서비스 롤 키 → 같은 파생 키(멀티 인스턴스 공유)");
  assert.notEqual(a, c);
  const rand1 = resolveOAuthSecret({});
  const rand2 = resolveOAuthSecret({});
  assert.equal(rand1, rand2, "비밀값이 없으면 프로세스 단일 랜덤 키로 고정");
  assert.ok(rand1.length >= 32);
  // 비밀값이 토큰에 그대로 노출되지 않는다
  const token = createOAuthStateToken({ state: "s", provider: "kakao", mode: "login" }, "super-secret-value", T0);
  assert.ok(!token.includes("super-secret-value"));
});

test("verifyOAuthPayload — 서명·iat 가 없거나 숫자가 아니면 거부", () => {
  const noIat = signOAuthPayload({ s: "x" }, SECRET);
  assert.equal(verifyOAuthPayload(noIat, SECRET, { ttlMs: 1000, nowMs: T0 }), null);
  const strIat = signOAuthPayload({ s: "x", iat: "123" }, SECRET);
  assert.equal(verifyOAuthPayload(strIat, SECRET, { ttlMs: 1000, nowMs: T0 }), null);
  const arr = signOAuthPayload([], SECRET);
  assert.equal(verifyOAuthPayload(arr, SECRET, { ttlMs: 1000, nowMs: T0 }), null);
});

test("쿠키 상수 — state 10분 · pending 15분 · 쿠키 이름", () => {
  assert.equal(OAUTH_STATE_COOKIE, "crew_oauth_state");
  assert.equal(OAUTH_PENDING_COOKIE, "crew_oauth_pending");
  assert.equal(OAUTH_STATE_MAX_AGE, 600);
  assert.equal(OAUTH_PENDING_MAX_AGE, 900);
  assert.equal(OAUTH_PENDING_TTL_MS, 15 * 60 * 1000);
  assert.equal(OAUTH_STATE_TTL_MS, 10 * 60 * 1000);
});

test("소셜 신규 회원 자리 연락처 — phone UNIQUE 충돌 없게 provider+id 로 유일 · 로그인 형식이 아니다", () => {
  const p1 = oauthPlaceholderPhone("kakao", "1234567890");
  const p2 = oauthPlaceholderPhone("google", "1234567890");
  assert.equal(p1, "oauth:kakao:1234567890");
  assert.equal(p2, "oauth:google:1234567890");
  assert.notEqual(p1, p2);
  assert.equal(oauthPlaceholderPhone("kakao", "a b/c"), "oauth:kakao:abc");
  assert.equal(oauthPlaceholderPhone("kakao", ""), "oauth:kakao:unknown");
  assert.ok(!/^01[0-9]/.test(p1));
});
