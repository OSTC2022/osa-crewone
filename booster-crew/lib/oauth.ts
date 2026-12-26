/**
 * 크루원(CrewOne) — 카카오·구글 소셜 회원가입 / 로그인 / 계정 연결 공용 모듈 (서버 전용 + 순수 함수)
 *
 *  · 크루원은 Supabase Auth 가 아닌 자체 `crew_session` 쿠키 + `crew_members` 구조를 그대로 유지한다.
 *  · 이 모듈은 node:crypto 만 사용한다(다른 앱 모듈 import 없음 → scripts/oauth-auth.test.mjs 에서
 *    node --experimental-strip-types 로 바로 import 해 단위 테스트한다).
 *
 *  흐름
 *   1) GET /api/auth/oauth/[provider]/start
 *        · CSRF state 생성 → HMAC 서명한 state 쿠키(crew_oauth_state · 10분)에 {state, provider, mode, next} 저장
 *        · 카카오/구글 승인 화면으로 리다이렉트 (미설정 provider → /login?oauth_error=not_configured&provider=…)
 *   2) GET /api/auth/oauth/[provider]/callback
 *        · state 검증 → code→token 교환 → 프로필 조회(kakao: /v2/user/me · google: userinfo)
 *        · mode=link + 로그인 상태 → 현재 회원에 연결
 *        · 기존 (provider, provider_user_id) 연결 → 기존 회원으로 crew_session 발급
 *        · 미연결 + Google email_verified=true + crew_members.email 정확히 1건 → 자동 연결 후 로그인
 *        · 그 외 기존 이메일 일치 → 자동 연결 금지(로그인 화면 안내)
 *        · 신규 → 서명된 crew_oauth_pending 쿠키(15분 · HMAC-SHA256) → /auth/oauth/complete
 *   3) POST /api/auth/oauth/complete
 *        · 이름(필수)·소속 크루(선택) → crew_members + crew_member_oauth + crew_session 생성
 *   4) DELETE /api/auth/oauth/[provider]
 *        · 마이페이지 연결 해제(비밀번호도 없고 다른 소셜 연결도 없으면 마지막 로그인 수단이라 거부)
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export type OAuthProvider = "kakao" | "google";
export type OAuthMode = "login" | "link";

export const OAUTH_PROVIDERS: readonly OAuthProvider[] = ["kakao", "google"] as const;

/** CSRF state + 흐름 정보를 담는 단기 쿠키 (HttpOnly · Secure · SameSite=Lax) */
export const OAUTH_STATE_COOKIE = "crew_oauth_state";
/** 신규 소셜 가입 온보딩(/auth/oauth/complete)용 서명 쿠키 */
export const OAUTH_PENDING_COOKIE = "crew_oauth_pending";
/** state 쿠키 유효시간 — 10분 */
export const OAUTH_STATE_MAX_AGE = 600;
export const OAUTH_STATE_TTL_MS = OAUTH_STATE_MAX_AGE * 1000;
/** pending 쿠키 유효시간 — 15분 */
export const OAUTH_PENDING_MAX_AGE = 900;
export const OAUTH_PENDING_TTL_MS = OAUTH_PENDING_MAX_AGE * 1000;

/** 공식 사이트 주소(로컬 개발용 NEXT_PUBLIC_SITE_URL 이 없을 때의 기본값) — lib/site-url.ts 와 같은 값 */
const DEFAULT_SITE_URL = "https://crewone.co.kr";
const LEGACY_SITE_HOSTS = ["crewhub.co.kr", "crewhub-kr.vercel.app", "osa-booster.vercel.app"] as const;

export type OAuthEnv = Record<string, string | undefined>;

export function isOAuthProvider(value: unknown): value is OAuthProvider {
  return value === "kakao" || value === "google";
}

export function oauthProviderLabel(provider: OAuthProvider): string {
  return provider === "kakao" ? "카카오" : "구글";
}

// ─────────────────────────────────────────────────────────────────────────────
// 1) 환경변수 · provider 설정 상태
// ─────────────────────────────────────────────────────────────────────────────

export type OAuthProviderConfig = {
  configured: boolean;
  clientId: string;
  clientSecret: string;
};

/**
 * provider 별 자격증명.
 *  · 카카오: KAKAO_CLIENT_ID 필수 · KAKAO_CLIENT_SECRET 선택(비즈 앱/보안 설정 시 사용)
 *  · 구글  : GOOGLE_OAUTH_CLIENT_ID + GOOGLE_OAUTH_CLIENT_SECRET 둘 다 필수
 */
export function getOAuthProviderConfig(provider: OAuthProvider, env: OAuthEnv = process.env): OAuthProviderConfig {
  if (provider === "kakao") {
    const clientId = (env.KAKAO_CLIENT_ID ?? "").trim();
    const clientSecret = (env.KAKAO_CLIENT_SECRET ?? "").trim();
    return { configured: Boolean(clientId), clientId, clientSecret };
  }
  const clientId = (env.GOOGLE_OAUTH_CLIENT_ID ?? "").trim();
  const clientSecret = (env.GOOGLE_OAUTH_CLIENT_SECRET ?? "").trim();
  return { configured: Boolean(clientId && clientSecret), clientId, clientSecret };
}

/** GET /api/auth/oauth/providers 응답 — 키 값은 절대 내보내지 않고 켜짐/꺼짐만 */
export function getOAuthProviderStatus(env: OAuthEnv = process.env): Record<OAuthProvider, boolean> {
  return {
    kakao: getOAuthProviderConfig("kakao", env).configured,
    google: getOAuthProviderConfig("google", env).configured,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2) 서명 비밀값 — OAUTH_STATE_SECRET → 기존 서버 세션 시크릿 → 서비스 롤 키 파생 → 프로세스 랜덤
//    (코드에 비밀값을 하드코딩하지 않는다)
// ─────────────────────────────────────────────────────────────────────────────

let ephemeralSecret: string | null = null;

export function resolveOAuthSecret(env: OAuthEnv = process.env): string {
  const direct =
    (env.OAUTH_STATE_SECRET ?? "").trim() ||
    (env.SESSION_SECRET ?? "").trim() ||
    (env.CREWONE_SESSION_SECRET ?? "").trim();
  if (direct) return direct;

  // 기존 서버 전용 시크릿(서비스 롤 키)에서 결정적 키를 파생 — 별도 환경변수가 없어도 멀티 인스턴스에서 동일
  const rawServiceKey = (env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  const prefix = (env.SUPABASE_SERVICE_ROLE_KEY_PREFIX ?? "").trim();
  const serviceKey = rawServiceKey && prefix && !rawServiceKey.startsWith("sb_secret_") && !rawServiceKey.startsWith("eyJ")
    ? `${prefix}${rawServiceKey}`
    : rawServiceKey;
  if (serviceKey) return createHash("sha256").update(`crewone-oauth-state:${serviceKey}`).digest("hex");

  // 비밀값이 하나도 없는 로컬 개발 폴백 — 프로세스마다 무작위(하드코딩 없음)
  if (!ephemeralSecret) {
    ephemeralSecret = createHash("sha256").update(`crewone-oauth-ephemeral:${randomBytes(32).toString("hex")}`).digest("hex");
  }
  return ephemeralSecret;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3) HMAC-SHA256 서명 토큰 (base64url(JSON).base64url(HMAC))
// ─────────────────────────────────────────────────────────────────────────────

function signBody(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function signOAuthPayload(payload: Record<string, unknown>, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${signBody(body, secret)}`;
}

/**
 * 서명·만료를 검증하고 payload 를 돌려준다. 하나라도 어긋나면 null.
 *  · ttlMs 초과(만료) 또는 발급 시각이 미래(1분 이상) → null
 */
export function verifyOAuthPayload<T>(
  token: string | null | undefined,
  secret: string,
  opts: { ttlMs: number; nowMs?: number; maxFutureSkewMs?: number },
): (T & { iat: number }) | null {
  if (typeof token !== "string" || !token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!body || !sig) return null;

  const expected = Buffer.from(signBody(body, secret), "base64url");
  let given: Buffer;
  try {
    given = Buffer.from(sig, "base64url");
  } catch {
    return null;
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const iat = (data as { iat?: unknown }).iat;
  if (typeof iat !== "number" || !Number.isFinite(iat)) return null;
  const now = opts.nowMs ?? Date.now();
  const skew = opts.maxFutureSkewMs ?? 60_000;
  if (now - iat > opts.ttlMs) return null;
  if (iat - now > skew) return null;
  return data as T & { iat: number };
}

function safeEqualString(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

// ─────────────────────────────────────────────────────────────────────────────
// 4) 안전한 next 경로 · 오류 메시지
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 로그인 후 복귀 경로 — 같은 사이트의 상대 경로만 허용한다.
 *  · "//evil.com" · "https://…" · 백슬래시 · 제어문자 · /api · /login · /auth/oauth → fallback(/home)
 */
export function sanitizeOAuthNext(raw: unknown, fallback = "/home"): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (!value) return fallback;
  if (value.length > 300) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback;
  if (value.includes("\\") || value.includes("://")) return fallback;
  if (value.startsWith("/login") || value.startsWith("/api") || value.startsWith("/auth/oauth")) return fallback;
  return value;
}

export const OAUTH_LAST_LOGIN_ERROR =
  "마지막 로그인 수단은 해제할 수 없어요. 먼저 아이디·비밀번호를 등록하거나 다른 소셜 계정을 연결해 주세요.";

export const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  unknown_provider: "지원하지 않는 소셜 로그인이에요.",
  not_configured: "소셜 로그인 키 연결 준비 중이에요. 지금은 아이디·이메일로 가입·로그인할 수 있어요.",
  cancelled: "소셜 로그인을 취소했어요.",
  invalid_state: "로그인 시간이 만료됐어요. 다시 시도해 주세요.",
  session_expired: "소셜 가입 시간이 만료됐어요. 다시 시도해 주세요.",
  token_failed: "소셜 계정 확인에 실패했어요. 잠시 후 다시 시도해 주세요.",
  profile_failed: "소셜 프로필을 가져오지 못했어요. 잠시 후 다시 시도해 주세요.",
  link_failed: "소셜 계정을 연결하지 못했어요. 잠시 후 다시 시도해 주세요.",
  email_exists:
    "이미 가입된 이메일이에요. 기존 방법으로 로그인한 뒤 [계정 설정 → 로그인 계정 → 소셜 계정 연결]에서 연결해 주세요.",
  already_linked: "이미 다른 크루원 계정에 연결된 소셜 계정이에요.",
  unlink_guard: OAUTH_LAST_LOGIN_ERROR,
};

export function oauthErrorMessage(code: string | null | undefined): string {
  const key = (code ?? "").trim();
  if (!key) return "";
  return OAUTH_ERROR_MESSAGES[key] ?? "소셜 로그인 중 문제가 생겼어요. 다시 시도해 주세요.";
}

/** 키 미등록 provider 버튼을 눌렀을 때의 안내 문구 */
export function oauthNotConfiguredMessage(provider: OAuthProvider): string {
  return `${oauthProviderLabel(provider)} 키 연결 준비 중이에요. 지금은 이메일로 가입할 수 있어요.`;
}

/** 소셜 연결 성공(/account?oauth=linked&provider=…) 안내 문구 */
export function oauthLinkedMessage(provider: unknown): string {
  if (!isOAuthProvider(provider)) return "소셜 계정을 연결했어요.";
  return `${oauthProviderLabel(provider)} 계정을 연결했어요. 이제 ${oauthProviderLabel(provider)} 버튼으로 바로 로그인할 수 있어요.`;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5) state 쿠키 (CSRF 방지)
// ─────────────────────────────────────────────────────────────────────────────

export type OAuthStatePayload = {
  state: string;
  provider: OAuthProvider;
  mode: OAuthMode;
  next: string;
  iat: number;
};

export function generateOAuthState(): string {
  return randomBytes(16).toString("hex");
}

export function createOAuthStateToken(
  input: { state: string; provider: OAuthProvider; mode: OAuthMode; next?: string | null },
  secret: string,
  nowMs: number = Date.now(),
): string {
  return signOAuthPayload(
    {
      s: input.state,
      p: input.provider,
      m: input.mode === "link" ? "link" : "login",
      n: sanitizeOAuthNext(input.next),
      iat: nowMs,
    },
    secret,
  );
}

/** state 쿠키 + 콜백의 state·provider 를 검증한다. 서명/만료/불일치 → null */
export function verifyOAuthStateToken(
  token: string | null | undefined,
  expected: { state: string; provider: OAuthProvider },
  secret: string,
  nowMs: number = Date.now(),
): OAuthStatePayload | null {
  const data = verifyOAuthPayload<{ s?: unknown; p?: unknown; m?: unknown; n?: unknown }>(token, secret, {
    ttlMs: OAUTH_STATE_TTL_MS,
    nowMs,
  });
  if (!data) return null;
  if (data.p !== expected.provider) return null;
  if (typeof data.s !== "string" || !data.s || !expected.state) return null;
  if (!safeEqualString(data.s, expected.state)) return null;
  const mode: OAuthMode = data.m === "link" ? "link" : "login";
  return {
    state: data.s,
    provider: expected.provider,
    mode,
    next: sanitizeOAuthNext(data.n),
    iat: data.iat,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6) pending 쿠키 (신규 소셜 가입 온보딩 — 15분)
// ─────────────────────────────────────────────────────────────────────────────

export type OAuthPendingProfile = {
  provider: OAuthProvider;
  providerUserId: string;
  email: string | null;
  emailVerified: boolean;
  nickname: string | null;
  profileImage: string | null;
  next: string;
  iat: number;
};

export type OAuthPendingInput = {
  provider: OAuthProvider;
  providerUserId: string;
  email?: string | null;
  emailVerified?: boolean;
  nickname?: string | null;
  profileImage?: string | null;
  next?: string | null;
};

export function createOAuthPendingToken(
  input: OAuthPendingInput,
  secret: string,
  nowMs: number = Date.now(),
): string {
  return signOAuthPayload(
    {
      p: input.provider,
      u: input.providerUserId,
      e: input.email ?? null,
      v: input.emailVerified === true,
      k: input.nickname ?? null,
      img: input.profileImage ?? null,
      n: sanitizeOAuthNext(input.next),
      iat: nowMs,
    },
    secret,
  );
}

export function verifyOAuthPendingToken(
  token: string | null | undefined,
  secret: string,
  nowMs: number = Date.now(),
): OAuthPendingProfile | null {
  const data = verifyOAuthPayload<{
    p?: unknown;
    u?: unknown;
    e?: unknown;
    v?: unknown;
    k?: unknown;
    img?: unknown;
    n?: unknown;
  }>(token, secret, { ttlMs: OAUTH_PENDING_TTL_MS, nowMs });
  if (!data) return null;
  if (!isOAuthProvider(data.p)) return null;
  if (typeof data.u !== "string" || !data.u.trim()) return null;
  const email = typeof data.e === "string" && data.e.trim() ? data.e.trim().toLowerCase() : null;
  const nickname = typeof data.k === "string" && data.k.trim() ? data.k.trim().slice(0, 40) : null;
  const profileImage = typeof data.img === "string" && data.img.trim() ? data.img.trim().slice(0, 500) : null;
  return {
    provider: data.p,
    providerUserId: data.u.trim(),
    email,
    emailVerified: data.v === true,
    nickname,
    profileImage,
    next: sanitizeOAuthNext(data.n),
    iat: data.iat,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 7) 카카오 · 구글 사용자 정보 파싱
// ─────────────────────────────────────────────────────────────────────────────

export type OAuthUserProfile = {
  provider: OAuthProvider;
  providerUserId: string;
  email: string | null;
  emailVerified: boolean;
  nickname: string | null;
  profileImage: string | null;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function pickString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email && EMAIL_PATTERN.test(email) ? email : null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * 카카오 `GET https://kapi.kakao.com/v2/user/me` 응답 파싱.
 *  · 이메일 동의항목을 받지 않았거나 이메일이 없는 카카오 계정도 정상 처리 → email: null
 *  · 닉네임: kakao_account.profile.nickname → properties.nickname 순
 */
export function parseKakaoUser(json: unknown): OAuthUserProfile | null {
  const root = asRecord(json);
  const rawId = root.id;
  if (typeof rawId !== "number" && typeof rawId !== "string") return null;
  const providerUserId = String(rawId).trim();
  if (!providerUserId) return null;

  const account = asRecord(root.kakao_account);
  const profile = asRecord(account.profile);
  const properties = asRecord(root.properties);

  const email = normalizeEmail(account.email);
  const emailVerified =
    Boolean(email) && (account.is_email_verified === true || account.email_verified === true);
  const nickname = pickString(profile.nickname, properties.nickname);
  const profileImage = pickString(profile.profile_image_url, properties.profile_image, profile.thumbnail_image_url);

  return {
    provider: "kakao",
    providerUserId,
    email,
    emailVerified,
    nickname: nickname ? nickname.slice(0, 40) : null,
    profileImage,
  };
}

/**
 * 구글 `GET https://openidconnect.googleapis.com/v1/userinfo` 응답 파싱.
 *  · email_verified 는 boolean true 일 때만 인정 — 그 외(null/문자열/누락)는 미검증으로 본다.
 */
export function parseGoogleUser(json: unknown): OAuthUserProfile | null {
  const root = asRecord(json);
  const rawSub = root.sub;
  if (typeof rawSub !== "string" && typeof rawSub !== "number") return null;
  const providerUserId = String(rawSub).trim();
  if (!providerUserId) return null;

  const email = normalizeEmail(root.email);
  const nickname = pickString(root.name, root.given_name, root.preferred_username);
  const profileImage = pickString(root.picture);

  return {
    provider: "google",
    providerUserId,
    email,
    emailVerified: Boolean(email) && root.email_verified === true,
    nickname: nickname ? nickname.slice(0, 40) : null,
    profileImage,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 8) 계정 연결 판정 · 마지막 로그인 수단 보호
// ─────────────────────────────────────────────────────────────────────────────

export type OAuthAccountDecision =
  | { action: "login"; memberId: string }
  | { action: "auto_link_and_login"; memberId: string }
  | { action: "email_in_use"; matchCount: number }
  | { action: "onboarding" };

/**
 * 콜백에서 로그인/연결/신규 가입을 판정한다.
 *  1) 이미 (provider, provider_user_id) 연결이 있으면 → 그 회원으로 로그인
 *  2) 이메일 일치 회원이 없으면 → 신규(온보딩)
 *  3) Google + email_verified === true + 정확히 1건 일치 → 안전 자동 연결 후 로그인
 *  4) 그 외(카카오 · 미검증 이메일 · 복수 일치) → 자동 연결 금지(안내)
 */
export function decideOAuthAccountAction(input: {
  provider: OAuthProvider;
  existingLinkMemberId?: string | null;
  emailMatchMemberIds?: string[];
  emailVerified?: boolean;
}): OAuthAccountDecision {
  if (input.existingLinkMemberId) return { action: "login", memberId: input.existingLinkMemberId };
  const uniqueIds = Array.from(new Set((input.emailMatchMemberIds ?? []).filter((id) => typeof id === "string" && id)));
  if (uniqueIds.length === 0) return { action: "onboarding" };
  if (input.provider === "google" && input.emailVerified === true && uniqueIds.length === 1) {
    return { action: "auto_link_and_login", memberId: uniqueIds[0] };
  }
  return { action: "email_in_use", matchCount: uniqueIds.length };
}

/**
 * 소셜 연결 해제 가능 여부 — 비밀번호도 없고 다른 소셜 연결도 없으면 이 소셜이 마지막 로그인 수단이라 거부.
 */
export function canUnlinkOAuth(input: { hasPassword: boolean; otherLinkedProviders: number }): boolean {
  const others = Number.isFinite(input.otherLinkedProviders) ? input.otherLinkedProviders : 0;
  return input.hasPassword === true || others > 0;
}

/** 신규 소셜 회원의 phone NOT NULL + UNIQUE(phone) 우회용 자리값(로그인에 쓰이지 않음) */
export function oauthPlaceholderPhone(provider: OAuthProvider, providerUserId: string): string {
  const safeId = String(providerUserId).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48) || "unknown";
  return `oauth:${provider}:${safeId}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// 9) Redirect URI · 승인 URL · 토큰 교환
// ─────────────────────────────────────────────────────────────────────────────

/**
 * OAuth Redirect URI — NEXT_PUBLIC_SITE_URL 우선, 없으면 요청 origin, 그것도 없으면 공식 주소.
 *  · https://crewone.co.kr/api/auth/oauth/kakao/callback
 *  · https://crewone.co.kr/api/auth/oauth/google/callback
 */
export function oauthRedirectUri(
  provider: OAuthProvider,
  opts: { env?: OAuthEnv; origin?: string | null } = {},
): string {
  const env = opts.env ?? process.env;
  const raw = (env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
  const isLegacy = LEGACY_SITE_HOSTS.some((host) => raw.toLowerCase().includes(host));
  let base: string;
  if (raw && !isLegacy) base = raw;
  else if (opts.origin) base = opts.origin.trim().replace(/\/+$/, "");
  else base = DEFAULT_SITE_URL;
  return `${base}/api/auth/oauth/${provider}/callback`;
}

export function buildOAuthAuthorizeUrl(
  provider: OAuthProvider,
  input: { clientId: string; redirectUri: string; state: string },
): string {
  if (provider === "kakao") {
    const url = new URL("https://kauth.kakao.com/oauth/authorize");
    url.searchParams.set("client_id", input.clientId);
    url.searchParams.set("redirect_uri", input.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("state", input.state);
    return url.toString();
  }
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", input.state);
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

export type OAuthExchangeResult =
  | { ok: true; profile: OAuthUserProfile }
  | { ok: false; error: "not_configured" | "token_failed" | "profile_failed" };

/**
 * authorization code → access token → 사용자 정보(프로필) 조회.
 *  · 카카오 토큰: POST https://kauth.kakao.com/oauth/token (client_secret 은 있을 때만)
 *  · 카카오 프로필: GET https://kapi.kakao.com/v2/user/me (Bearer)
 *  · 구글 토큰: POST https://oauth2.googleapis.com/token
 *  · 구글 프로필: GET https://openidconnect.googleapis.com/v1/userinfo (Bearer)
 */
export async function exchangeOAuthCode(
  provider: OAuthProvider,
  input: { code: string; redirectUri: string; env?: OAuthEnv },
): Promise<OAuthExchangeResult> {
  const env = input.env ?? process.env;
  const cfg = getOAuthProviderConfig(provider, env);
  if (!cfg.configured) return { ok: false, error: "not_configured" };
  if (!input.code) return { ok: false, error: "token_failed" };

  try {
    if (provider === "kakao") {
      const form = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: cfg.clientId,
        redirect_uri: input.redirectUri,
        code: input.code,
      });
      if (cfg.clientSecret) form.set("client_secret", cfg.clientSecret);
      const tokenRes = await fetch("https://kauth.kakao.com/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
        body: form.toString(),
        cache: "no-store",
      });
      const tokenJson = asRecord(await tokenRes.json().catch(() => null));
      const accessToken = typeof tokenJson.access_token === "string" ? tokenJson.access_token : "";
      if (!tokenRes.ok || !accessToken) return { ok: false, error: "token_failed" };

      const meRes = await fetch("https://kapi.kakao.com/v2/user/me", {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      });
      if (!meRes.ok) return { ok: false, error: "profile_failed" };
      const profile = parseKakaoUser(await meRes.json().catch(() => null));
      if (!profile) return { ok: false, error: "profile_failed" };
      return { ok: true, profile };
    }

    const form = new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: input.redirectUri,
    });
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      cache: "no-store",
    });
    const tokenJson = asRecord(await tokenRes.json().catch(() => null));
    const accessToken = typeof tokenJson.access_token === "string" ? tokenJson.access_token : "";
    if (!tokenRes.ok || !accessToken) return { ok: false, error: "token_failed" };

    const meRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (!meRes.ok) return { ok: false, error: "profile_failed" };
    const profile = parseGoogleUser(await meRes.json().catch(() => null));
    if (!profile) return { ok: false, error: "profile_failed" };
    return { ok: true, profile };
  } catch {
    return { ok: false, error: "token_failed" };
  }
}
