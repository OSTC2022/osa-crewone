/**
 * 크루원(CrewOne) 인증 API 응답 메시지 — 요청 로케일(ko / en) 분기 · 순수 모듈
 *
 *  · 쿠키 crewone_country → 국가(KR·SG·MY·PH) → 로케일(ko / en)
 *    · 쿠키가 없거나 KR 이면 ko — 기존 한국어 메시지를 1글자도 바꾸지 않는다(회귀 0).
 *    · SG·MY·PH(쿠키 crewone_country=en 계열)면 자연스러운 영문 메시지를 돌려준다.
 *  · React·Next·Node 전용 import 없음 — 단위 테스트(scripts/global-p0.test.mjs)가
 *    node 타입 스트립으로 바로 import 한다. countries.ts 외 다른 앱 모듈은 import 하지 않는다.
 */
import {
  getLocaleFromCountryCookie,
  parseCountryCookie,
  type CountryLocale,
} from "./countries";

export type ApiMessageKey =
  | "invalidEmail"
  | "emailAlreadyRegistered"
  | "emailCodeCooldown"
  | "emailCodeSaveFailed"
  | "emailCodeSendFailed"
  | "emailCodeDevNotice"
  | "emailCodeSent"
  | "emailCodeLength"
  | "emailCodeNotRequested"
  | "emailAlreadyVerified"
  | "emailCodeExpired"
  | "emailCodeLocked"
  | "emailCodeMismatch"
  | "emailVerifySaveFailed"
  | "emailVerifiedDone"
  | "loginUsernameRequired"
  | "loginPasswordRequired"
  | "loginError"
  | "loginInvalid"
  | "loginLegacyAccount"
  | "forgotUsernameRequired"
  | "forgotNameRequired"
  | "forgotContactRequired"
  | "forgotContactInvalid"
  | "forgotGenericOk"
  | "forgotProcessFailed"
  | "mailNotConfigured"
  | "crewCodeRequired"
  | "crewNotFound"
  | "rateLimited";

/** 한국어(ko) 원문 — 기존 라우트의 문자열과 100% 동일하게 유지한다 */
export const API_MESSAGES_KO: Record<ApiMessageKey, string> = {
  invalidEmail: "올바른 이메일 주소를 입력해 주세요.",
  emailAlreadyRegistered: "이미 가입된 이메일입니다. 비밀번호 찾기를 이용해 주세요.",
  emailCodeCooldown: "인증번호는 {wait}초 후에 다시 발송할 수 있습니다.",
  emailCodeSaveFailed: "인증번호를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  emailCodeSendFailed: "인증번호 메일을 발송하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  emailCodeDevNotice:
    "메일 발송 서비스 연결 전이라 테스트 인증번호를 화면에 안내합니다. 메일 서버 연결 후에는 이메일로만 발송됩니다.",
  emailCodeSent: "인증번호를 {email}로 보냈습니다. {expires}분 안에 입력해 주세요.",
  emailCodeLength: "6자리 인증번호를 입력해 주세요.",
  emailCodeNotRequested: "인증번호를 먼저 발송해 주세요.",
  emailAlreadyVerified: "이미 인증된 이메일입니다.",
  emailCodeExpired: "인증번호가 만료되었습니다. 인증번호를 다시 발송해 주세요.",
  emailCodeLocked: "인증번호를 5회 잘못 입력해 잠겼습니다. 인증번호를 다시 발송해 주세요.",
  emailCodeMismatch: "인증번호가 일치하지 않습니다. (남은 시도 {remaining}회)",
  emailVerifySaveFailed: "이메일 인증을 저장하지 못했습니다.",
  emailVerifiedDone: "이메일 인증이 완료되었습니다.",
  loginUsernameRequired: "아이디를 입력해 주세요.",
  loginPasswordRequired: "비밀번호를 입력해 주세요.",
  loginError: "로그인 중 오류가 발생했습니다.",
  loginInvalid: "아이디 또는 비밀번호가 올바르지 않습니다.",
  loginLegacyAccount:
    "아직 아이디·비밀번호가 등록되지 않은 계정입니다. 크루장·운영자에게 문의해 주세요.",
  forgotUsernameRequired: "아이디(또는 이메일)를 입력해 주세요.",
  forgotNameRequired: "이름을 2자 이상 입력해 주세요.",
  forgotContactRequired: "연락처(또는 이메일)를 입력해 주세요.",
  forgotContactInvalid: "연락처(또는 이메일)를 정확히 입력해 주세요.",
  forgotGenericOk:
    "입력하신 정보와 일치하는 계정이 있으면 재설정 안내를 보내드립니다. 메일함에서 [크루원] 비밀번호 재설정 안내를 확인해 주세요. (링크 유효시간 30분)",
  forgotProcessFailed: "재설정 요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  mailNotConfigured:
    "메일/문자 발송 서비스 연결 전이라 크루장/운영자에게 문의하거나 발송 설정 후 자동 발송됩니다.",
  crewCodeRequired: "크루 코드를 입력해 주세요.",
  crewNotFound: "크루 코드에 해당하는 크루가 없습니다.",
  rateLimited: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
};

/** English(en) — SG · MY · PH 글로벌 사용자용 */
export const API_MESSAGES_EN: Record<ApiMessageKey, string> = {
  invalidEmail: "Please enter a valid email address.",
  emailAlreadyRegistered: "This email is already registered. Please use Forgot password instead.",
  emailCodeCooldown: "You can request a new verification code in {wait} seconds.",
  emailCodeSaveFailed: "We couldn't save your verification code. Please try again in a moment.",
  emailCodeSendFailed: "We couldn't send the verification email. Please try again in a moment.",
  emailCodeDevNotice:
    "Email delivery isn't connected yet, so the test verification code is shown on screen. Once email delivery is connected, codes are sent by email only.",
  emailCodeSent: "We sent a verification code to {email}. Enter it within {expires} minutes.",
  emailCodeLength: "Please enter the 6-digit verification code.",
  emailCodeNotRequested: "Please request a verification code first.",
  emailAlreadyVerified: "This email is already verified.",
  emailCodeExpired: "This verification code has expired. Please request a new code.",
  emailCodeLocked: "Too many incorrect attempts (5). Please request a new verification code.",
  emailCodeMismatch: "That verification code doesn't match. ({remaining} attempts left)",
  emailVerifySaveFailed: "We couldn't save your email verification. Please try again.",
  emailVerifiedDone: "Your email has been verified.",
  loginUsernameRequired: "Please enter your username.",
  loginPasswordRequired: "Please enter your password.",
  loginError: "Something went wrong while logging in. Please try again.",
  loginInvalid: "Incorrect username or password.",
  loginLegacyAccount:
    "This account doesn't have a username and password yet. Please contact your crew admin or operator.",
  forgotUsernameRequired: "Please enter your username (or email).",
  forgotNameRequired: "Please enter your name (at least 2 characters).",
  forgotContactRequired: "Please enter your phone number (or email).",
  forgotContactInvalid: "Please enter a valid phone number (or email).",
  forgotGenericOk:
    'If an account matches the details you entered, we will send password reset instructions. Look for the email titled "[CrewOne] Reset your password" in your inbox. (The link is valid for 30 minutes.)',
  forgotProcessFailed: "We couldn't process your reset request. Please try again in a moment.",
  mailNotConfigured:
    "Email delivery isn't connected yet. Please contact your crew admin or operator — reset emails will be sent automatically once delivery is configured.",
  crewCodeRequired: "Please enter a crew code.",
  crewNotFound: "No crew matches that code.",
  rateLimited: "Too many requests. Please try again in a moment.",
};

export const API_MESSAGES: Record<CountryLocale, Record<ApiMessageKey, string>> = {
  ko: API_MESSAGES_KO,
  en: API_MESSAGES_EN,
};

/** `{name}` 자리표시자를 값으로 채운다 (값이 없으면 그대로 둔다) */
export function formatApiMessage(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : whole,
  );
}

/** 로케일별 API 메시지 — ko 는 기존 한국어 원문 그대로, en 은 영문 */
export function apiMessage(
  key: ApiMessageKey,
  locale: CountryLocale,
  vars?: Record<string, string | number>,
): string {
  const table = API_MESSAGES[locale] ?? API_MESSAGES_KO;
  return formatApiMessage(table[key], vars);
}

/** 요청 헤더의 crewone_country 쿠키 → 로케일 (ko / en). 쿠키가 없거나 KR 이면 ko */
export function requestLocaleFromHeaders(headers: Headers | { get(name: string): string | null }): CountryLocale {
  return getLocaleFromCountryCookie(parseCountryCookie(headers.get("cookie")));
}

/** 요청 객체에서 로케일 읽기 — 라우트 핸들러용 */
export function requestLocale(request: Request): CountryLocale {
  return requestLocaleFromHeaders(request.headers);
}

/**
 * 429 레이트리밋 응답을 요청 로케일로 맞춘다.
 *  · ko: enforceRateLimit 이 만든 응답을 그대로 돌려준다 (기존과 동일).
 *  · en: 헤더(Retry-After · X-RateLimit-*)와 retryAfter 는 유지하고 error 문구만 영문으로 바꾼다.
 */
export async function localizeRateLimitResponse(
  response: Response,
  locale: CountryLocale,
): Promise<Response> {
  if (locale === "ko") return response;
  let data: Record<string, unknown> = { ok: false, retryAfter: 0 };
  try {
    const parsed = await response.clone().json();
    if (parsed && typeof parsed === "object") data = parsed as Record<string, unknown>;
  } catch {
    // 본문이 JSON 이 아니면 기본 형태로 돌려준다
  }
  const headers = new Headers(response.headers);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(
    JSON.stringify({ ...data, ok: false, error: API_MESSAGES_EN.rateLimited }),
    { status: response.status, headers },
  );
}
