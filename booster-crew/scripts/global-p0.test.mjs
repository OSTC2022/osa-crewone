/**
 * 🌐 글로벌 P0 필수 세트 — 단위 테스트 (외부 의존성 0 · Node 내장 test runner)
 *   실행: npm run test:unit
 *
 *  1) 메일 EN 발송 — 인증번호·비밀번호 재설정 메일의 영문 제목·본문·HTML 에 한글이 0건, ko 는 기존 원문 그대로
 *  2) 소셜 신규 가입(oauth/complete) 국가·시간대 매핑 — SG/MY/PH/KR → country + time_zone 저장
 *  3) Auth API 오류 영문화 — crewone_country 쿠키 기준 ko/en 분기, ko 메시지 100% 기존 원문 유지
 *  4) 이용약관·개인정보처리방침 영문판 — 한글 0건, 현지 개인정보 기본 권리·문의처 안내
 *  5) /en SEO — <html lang> 동적 분기, hreflang, 영문 OG 이미지, sitemap /en, /cal/[token] 메타 시간대 일치
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;

function tryFile(base) {
  for (const c of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), base]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const file = tryFile(path.join(ROOT, specifier.slice(2)));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const file = tryFile(path.resolve(parentDir, specifier));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const {
  buildEmailVerificationEmail,
  buildPasswordResetEmail,
  EMAIL_VERIFICATION_SUBJECT,
  EMAIL_VERIFICATION_SUBJECT_EN,
  PASSWORD_RESET_SUBJECT,
  PASSWORD_RESET_SUBJECT_EN,
  MAIL_NOT_CONFIGURED_MESSAGE,
  mailNotConfiguredMessage,
} = await import("../lib/mailer.ts");
const {
  COUNTRIES,
  normalizeCountryCode,
  resolveSignupCountry,
  signupCountryMeta,
  todayDateKeyForCountry,
} = await import("../lib/i18n/countries.ts");
const {
  API_MESSAGES_EN,
  API_MESSAGES_KO,
  apiMessage,
  localizeRateLimitResponse,
  requestLocale,
  requestLocaleFromHeaders,
} = await import("../lib/i18n/api-messages.ts");

// ── 1) 메일 EN 발송 ─────────────────────────────────────────────────────────

test("EN 이메일 인증번호 메일 — 제목·본문·HTML 한글 0건, 코드·유효시간·브랜드 포함", () => {
  // siteUrl 을 명시해 환경변수(NEXT_PUBLIC_SITE_URL)에 따라 결과가 달라지지 않게 한다
  const mail = buildEmailVerificationEmail({
    code: "482913",
    expiresMinutes: 10,
    locale: "en",
    siteUrl: "https://crewone.co.kr",
  });
  assert.equal(mail.subject, EMAIL_VERIFICATION_SUBJECT_EN);
  assert.equal(mail.subject, "[CrewOne] Your sign-up verification code");
  for (const [name, body] of [["subject", mail.subject], ["html", mail.html], ["text", mail.text]]) {
    assert.doesNotMatch(body, HANGUL, `EN 인증 메일 ${name} 에 한글이 있으면 안 된다`);
  }
  assert.match(mail.html, /482913/);
  assert.match(mail.text, /482913/);
  assert.match(mail.html, /10 minutes/);
  assert.match(mail.html, /lang="en"/);
  assert.match(mail.text, /https:\/\/crewone\.co\.kr/);
});

test("EN 비밀번호 재설정 메일 — 제목·본문·HTML 한글 0건, 링크·계정·만료 포함", () => {
  const url = "https://crewone.co.kr/reset-password?token=abc123";
  const mail = buildPasswordResetEmail({
    name: "Alex Tan",
    username: "alextan",
    resetUrl: url,
    expiresMinutes: 30,
    siteUrl: "https://crewone.co.kr",
    locale: "en",
  });
  assert.equal(mail.subject, PASSWORD_RESET_SUBJECT_EN);
  assert.equal(mail.subject, "[CrewOne] Reset your password");
  for (const [name, body] of [["subject", mail.subject], ["html", mail.html], ["text", mail.text]]) {
    assert.doesNotMatch(body, HANGUL, `EN 재설정 메일 ${name} 에 한글이 있으면 안 된다`);
  }
  assert.ok(mail.html.includes(url.replace(/&/g, "&amp;")) || mail.html.includes(url));
  assert.ok(mail.text.includes(url));
  assert.match(mail.text, /30 minutes/);
  assert.match(mail.text, /alextan/);
  assert.match(mail.html, /contact@crewone\.co\.kr/);
});

test("KO 메일은 기본값(locale 생략)·locale:\"ko\" 모두 기존 한국어 원문 그대로", () => {
  const vDefault = buildEmailVerificationEmail({ code: "123456", expiresMinutes: 10 });
  const vKo = buildEmailVerificationEmail({ code: "123456", expiresMinutes: 10, locale: "ko" });
  assert.equal(vDefault.subject, EMAIL_VERIFICATION_SUBJECT);
  assert.equal(vDefault.subject, "[크루원] 회원가입 인증번호 안내");
  assert.deepEqual(vKo, vDefault);
  assert.match(vKo.html, /크루원 회원가입을 위해 아래 6자리 인증번호를 입력해 주세요/);
  assert.match(vKo.text, /\[크루원\] 회원가입 인증번호 안내/);

  const pDefault = buildPasswordResetEmail({ name: "홍길동", username: "hong", resetUrl: "https://crewone.co.kr/r?t=1" });
  const pKo = buildPasswordResetEmail({ name: "홍길동", username: "hong", resetUrl: "https://crewone.co.kr/r?t=1", locale: "ko" });
  assert.equal(pDefault.subject, PASSWORD_RESET_SUBJECT);
  assert.equal(pDefault.subject, "[크루원] 비밀번호 재설정 안내");
  assert.deepEqual(pKo, pDefault);
  assert.match(pKo.html, /비밀번호 재설정하기/);
  assert.match(pKo.text, /안녕하세요, 홍길동님\./);
});

test("메일 미설정 안내도 ko 원문 유지 · en 영문", () => {
  assert.equal(mailNotConfiguredMessage(), MAIL_NOT_CONFIGURED_MESSAGE);
  assert.equal(mailNotConfiguredMessage("ko"), "메일/문자 발송 서비스 연결 전이라 크루장/운영자에게 문의하거나 발송 설정 후 자동 발송됩니다.");
  assert.doesNotMatch(mailNotConfiguredMessage("en"), HANGUL);
  assert.equal(MAIL_NOT_CONFIGURED_MESSAGE, API_MESSAGES_KO.mailNotConfigured);
  assert.equal(mailNotConfiguredMessage("en"), API_MESSAGES_EN.mailNotConfigured);
});

// ── 2) 소셜 신규 가입 국가·시간대 매핑 ────────────────────────────────────────

test("oauth complete 국가·시간대 매핑 — SG·MY·PH·KR", () => {
  assert.deepEqual(signupCountryMeta("SG"), { country: "SG", timeZone: "Asia/Singapore" });
  assert.deepEqual(signupCountryMeta("MY"), { country: "MY", timeZone: "Asia/Kuala_Lumpur" });
  assert.deepEqual(signupCountryMeta("PH"), { country: "PH", timeZone: "Asia/Manila" });
  assert.deepEqual(signupCountryMeta("KR"), { country: "KR", timeZone: "Asia/Seoul" });
  for (const code of ["KR", "SG", "MY", "PH"]) {
    assert.equal(signupCountryMeta(code).timeZone, COUNTRIES[code].timeZone);
  }
});

test("oauth complete 국가 결정 — 검증된 body.country 우선, 없으면 crewone_country 쿠키, 기본 KR", () => {
  assert.equal(resolveSignupCountry("sg", null), "SG");
  assert.equal(resolveSignupCountry("MY", "SG"), "MY");
  assert.equal(resolveSignupCountry("PH", undefined), "PH");
  assert.equal(resolveSignupCountry("KR", "SG"), "KR");
  // 알 수 없는 body 값은 무시하고 쿠키로 폴백
  assert.equal(resolveSignupCountry("US", "MY"), "MY");
  assert.equal(resolveSignupCountry(undefined, "PH"), "PH");
  assert.equal(resolveSignupCountry("", null), "KR");
  assert.equal(resolveSignupCountry(null, "XX"), "KR");
});

test("oauth/complete 라우트 — crew_members insert 에 country·time_zone 을 저장한다", () => {
  const src = read("app/api/auth/oauth/complete/route.ts");
  assert.match(src, /import \{[^}]*COUNTRY_COOKIE[^}]*resolveSignupCountry[^}]*signupCountryMeta[^}]*\} from "@\/lib\/i18n\/countries"/);
  assert.match(src, /jar\.get\(COUNTRY_COOKIE\)\?\.value/);
  assert.match(src, /body\.country/);
  assert.match(src, /const signupMeta = signupCountryMeta\(signupCountry\)/);
  const insertStart = src.indexOf('.from("crew_members")\n    .insert({');
  assert.ok(insertStart > 0, "crew_members insert 블록");
  const insertBlock = src.slice(insertStart, src.indexOf('.select("id")', insertStart));
  assert.match(insertBlock, /country: signupMeta\.country/);
  assert.match(insertBlock, /time_zone: signupMeta\.timeZone/);
  // oauth-complete-view 가 현재 국가를 body 로 전달
  const view = read("components/oauth-complete-view.tsx");
  assert.match(view, /const \{ locale, country \} = useI18n\(\)/);
  assert.match(view, /country,\n\s*\}\)/);
});

// ── 3) Auth API 오류 영문화 ──────────────────────────────────────────────────

const reqWith = (cookie) => new Request("https://crewone.co.kr/api/auth/login", { headers: cookie ? { cookie } : {} });

test("요청 로케일 — crewone_country 쿠키 기준 (SG/MY/PH=en · KR/없음/미지원=ko)", () => {
  assert.equal(requestLocale(reqWith("crewone_country=SG")), "en");
  assert.equal(requestLocale(reqWith("crewone_country=MY")), "en");
  assert.equal(requestLocale(reqWith("crewone_country=PH")), "en");
  assert.equal(requestLocale(reqWith("crewone_country=KR")), "ko");
  assert.equal(requestLocale(reqWith("crewone_country=kr")), "ko");
  assert.equal(requestLocale(reqWith("crewone_country=US")), "ko");
  assert.equal(requestLocale(reqWith("other=1")), "ko");
  assert.equal(requestLocale(reqWith("")), "ko");
  assert.equal(requestLocaleFromHeaders(new Headers({ cookie: "a=1; crewone_country=PH; b=2" })), "en");
});

test("KO 메시지 — 기존 한국어 원문과 100% 동일", () => {
  assert.equal(apiMessage("invalidEmail", "ko"), "올바른 이메일 주소를 입력해 주세요.");
  assert.equal(apiMessage("emailAlreadyRegistered", "ko"), "이미 가입된 이메일입니다. 비밀번호 찾기를 이용해 주세요.");
  assert.equal(apiMessage("emailCodeCooldown", "ko", { wait: 42 }), "인증번호는 42초 후에 다시 발송할 수 있습니다.");
  assert.equal(apiMessage("emailCodeSent", "ko", { email: "a@b.com", expires: 10 }), "인증번호를 a@b.com로 보냈습니다. 10분 안에 입력해 주세요.");
  assert.equal(apiMessage("emailCodeMismatch", "ko", { remaining: 3 }), "인증번호가 일치하지 않습니다. (남은 시도 3회)");
  assert.equal(apiMessage("emailCodeLength", "ko"), "6자리 인증번호를 입력해 주세요.");
  assert.equal(apiMessage("emailCodeNotRequested", "ko"), "인증번호를 먼저 발송해 주세요.");
  assert.equal(apiMessage("emailAlreadyVerified", "ko"), "이미 인증된 이메일입니다.");
  assert.equal(apiMessage("emailCodeExpired", "ko"), "인증번호가 만료되었습니다. 인증번호를 다시 발송해 주세요.");
  assert.equal(apiMessage("emailCodeLocked", "ko"), "인증번호를 5회 잘못 입력해 잠겼습니다. 인증번호를 다시 발송해 주세요.");
  assert.equal(apiMessage("emailVerifySaveFailed", "ko"), "이메일 인증을 저장하지 못했습니다.");
  assert.equal(apiMessage("emailVerifiedDone", "ko"), "이메일 인증이 완료되었습니다.");
  assert.equal(apiMessage("loginUsernameRequired", "ko"), "아이디를 입력해 주세요.");
  assert.equal(apiMessage("loginPasswordRequired", "ko"), "비밀번호를 입력해 주세요.");
  assert.equal(apiMessage("loginError", "ko"), "로그인 중 오류가 발생했습니다.");
  assert.equal(apiMessage("loginInvalid", "ko"), "아이디 또는 비밀번호가 올바르지 않습니다.");
  assert.equal(apiMessage("loginLegacyAccount", "ko"), "아직 아이디·비밀번호가 등록되지 않은 계정입니다. 크루장·운영자에게 문의해 주세요.");
  assert.equal(apiMessage("forgotUsernameRequired", "ko"), "아이디(또는 이메일)를 입력해 주세요.");
  assert.equal(apiMessage("forgotNameRequired", "ko"), "이름을 2자 이상 입력해 주세요.");
  assert.equal(apiMessage("forgotContactRequired", "ko"), "연락처(또는 이메일)를 입력해 주세요.");
  assert.equal(apiMessage("forgotContactInvalid", "ko"), "연락처(또는 이메일)를 정확히 입력해 주세요.");
  assert.equal(
    apiMessage("forgotGenericOk", "ko"),
    "입력하신 정보와 일치하는 계정이 있으면 재설정 안내를 보내드립니다. 메일함에서 [크루원] 비밀번호 재설정 안내를 확인해 주세요. (링크 유효시간 30분)",
  );
  assert.equal(apiMessage("forgotProcessFailed", "ko"), "재설정 요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  assert.equal(apiMessage("crewCodeRequired", "ko"), "크루 코드를 입력해 주세요.");
  assert.equal(apiMessage("crewNotFound", "ko"), "크루 코드에 해당하는 크루가 없습니다.");
  assert.equal(apiMessage("rateLimited", "ko"), "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
});

test("EN 메시지 — 모든 키가 한글 0건이고 자리표시자가 채워진다", () => {
  for (const key of Object.keys(API_MESSAGES_KO)) {
    assert.ok(API_MESSAGES_EN[key], `EN 메시지 누락: ${key}`);
    assert.doesNotMatch(API_MESSAGES_EN[key], HANGUL, `EN 메시지에 한글: ${key}`);
    assert.equal(apiMessage(key, "en"), API_MESSAGES_EN[key]);
  }
  const cooldown = apiMessage("emailCodeCooldown", "en", { wait: 42 });
  assert.match(cooldown, /42 seconds/);
  assert.doesNotMatch(cooldown, /\{wait\}/);
  const sent = apiMessage("emailCodeSent", "en", { email: "a@b.com", expires: 10 });
  assert.match(sent, /a@b\.com/);
  assert.match(sent, /10 minutes/);
  assert.doesNotMatch(sent, /[{}]/);
  const mismatch = apiMessage("emailCodeMismatch", "en", { remaining: 3 });
  assert.match(mismatch, /3 attempts left/);
  assert.doesNotMatch(mismatch, /[{}]/);
});

test("요청 로케일별 응답 — SG 는 영문, KR 은 한국어 (오류 분기)", () => {
  assert.equal(apiMessage("loginInvalid", requestLocale(reqWith("crewone_country=SG"))), "Incorrect username or password.");
  assert.equal(apiMessage("loginInvalid", requestLocale(reqWith("crewone_country=MY"))), "Incorrect username or password.");
  assert.equal(apiMessage("loginInvalid", requestLocale(reqWith("crewone_country=PH"))), "Incorrect username or password.");
  assert.equal(apiMessage("loginInvalid", requestLocale(reqWith("crewone_country=KR"))), "아이디 또는 비밀번호가 올바르지 않습니다.");
  assert.equal(apiMessage("loginInvalid", requestLocale(reqWith(null))), "아이디 또는 비밀번호가 올바르지 않습니다.");
});

test("레이트리밋 429 응답 — ko 는 그대로, en 은 헤더·retryAfter 유지하고 문구만 영문", async () => {
  const make429 = () =>
    new Response(JSON.stringify({ ok: false, error: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.", retryAfter: 17 }), {
      status: 429,
      headers: { "Content-Type": "application/json; charset=utf-8", "Retry-After": "17", "X-RateLimit-Limit": "20" },
    });

  const koOriginal = make429();
  const koResult = await localizeRateLimitResponse(koOriginal, "ko");
  assert.equal(koResult, koOriginal);

  const enResult = await localizeRateLimitResponse(make429(), "en");
  assert.equal(enResult.status, 429);
  assert.equal(enResult.headers.get("Retry-After"), "17");
  assert.equal(enResult.headers.get("X-RateLimit-Limit"), "20");
  const data = await enResult.json();
  assert.equal(data.ok, false);
  assert.equal(data.retryAfter, 17);
  assert.equal(data.error, API_MESSAGES_EN.rateLimited);
  assert.doesNotMatch(data.error, HANGUL);
});

test("인증 API 5개 라우트 — 요청 로케일 + apiMessage 사용, ko 리터럴 잔존 없음", () => {
  const files = [
    "app/api/auth/send-email-code/route.ts",
    "app/api/auth/verify-email-code/route.ts",
    "app/api/auth/login/route.ts",
    "app/api/auth/forgot-password/route.ts",
    "app/api/crews/lookup/route.ts",
  ];
  for (const file of files) {
    const src = read(file);
    assert.match(src, /import \{[^}]*apiMessage[^}]*requestLocale[^}]*\} from "@\/lib\/i18n\/api-messages"/, `${file}: api-messages import`);
    assert.match(src, /const locale = requestLocale\(request\)/, `${file}: requestLocale`);
    assert.match(src, /apiMessage\(/, `${file}: apiMessage`);
    // 오류 응답에 한국어 리터럴이 남아 있으면 ko/en 분기가 빠진 것
    const errors = [...src.matchAll(/jsonError\(\s*(?:"([^"]*)"|`([^`]*)`)/g)].map((m) => m[1] ?? m[2] ?? "");
    for (const msg of errors) {
      assert.doesNotMatch(msg, HANGUL, `${file}: 하드코딩된 한국어 오류 메시지 — ${msg}`);
    }
  }
});

// ── 4) 이용약관·개인정보처리방침 영문판 ─────────────────────────────────────

test("영문 약관·개인정보 컴포넌트 — 한글 0건, 문의처·현지 권리·핵심 고지 포함", () => {
  const terms = read("components/legal/terms-en.tsx");
  const privacy = read("components/legal/privacy-en.tsx");
  assert.doesNotMatch(terms, HANGUL, "영문 약관에 한글이 있으면 안 된다");
  assert.doesNotMatch(privacy, HANGUL, "영문 개인정보처리방침에 한글이 있으면 안 된다");

  assert.match(terms, /Terms of Service/);
  assert.match(terms, /contact@crewone\.co\.kr/);
  assert.match(terms, /Garmin/);
  assert.match(terms, /VDOT/);
  assert.match(terms, /30-second cooldown/);
  assert.match(terms, /do not replace medical diagnosis/);

  assert.match(privacy, /Privacy Policy/);
  assert.match(privacy, /contact@crewone\.co\.kr/);
  assert.match(privacy, /Supabase/);
  assert.match(privacy, /Vercel/);
  assert.match(privacy, /Garmin/);
  assert.match(privacy, /Personal Data Protection Act 2012/); // Singapore PDPA
  assert.match(privacy, /Personal Data Protection Act 2010/); // Malaysia PDPA
  assert.match(privacy, /Data Privacy Act of 2012/); // Philippines DPA
  assert.match(privacy, /National Privacy Commission/);
  assert.match(privacy, /not legal advice/);
  assert.match(privacy, /60 days/);
});

test("약관·개인정보 페이지 — en 이면 영문 컴포넌트, ko 는 기존 한국어 원문 유지", () => {
  const terms = read("app/(site)/terms/page.tsx");
  assert.match(terms, /getRequestLocale/);
  assert.match(terms, /if \(locale === "en"\) return <TermsPageEn \/>/);
  assert.match(terms, /이용약관/);
  assert.match(terms, /제1조 \(목적\)/);
  assert.match(terms, /contact@crewone\.co\.kr/);

  const privacy = read("app/(site)/privacy/page.tsx");
  assert.match(privacy, /getRequestLocale/);
  assert.match(privacy, /if \(locale === "en"\) return <PrivacyPageEn \/>/);
  assert.match(privacy, /개인정보처리방침/);
  assert.match(privacy, /1\. 수집하는 개인정보 항목/);
  assert.match(privacy, /contact@crewone\.co\.kr/);
});

// ── 5) /en SEO · <html lang> · hreflang · OG · sitemap · cal 시간대 ───────────

test("루트 레이아웃 — <html lang> 동적(ko/en), 영문 메타·OG·JSON-LD inLanguage", () => {
  const layout = read("app/layout.tsx");
  assert.match(layout, /export default async function RootLayout/);
  assert.match(layout, /getRequestLocale\(\)/);
  assert.match(layout, /<html lang=\{en \? SITE_LANG_EN : SITE_LANG\}/);
  assert.match(layout, /SITE_JSON_LD_EN/);
  assert.match(layout, /inLanguage: "en-US"/);
  assert.match(layout, /locale: en \? SITE_LOCALE_EN : SITE_LOCALE/);
  assert.match(layout, /const ogImage = en \? SITE_OG_IMAGE_EN : SITE_OG_IMAGE/);
  assert.match(layout, /url: ogImage/);

  const brand = read("lib/site-brand.ts");
  assert.match(brand, /export const SITE_TITLE_EN = "CrewOne — Run together, anywhere"/);
  assert.match(brand, /export const SITE_OG_IMAGE_EN = "\/brand\/crewone-og-en\.png"/);
  assert.match(brand, /export const SITE_LOCALE_EN = "en_US"/);
  assert.match(brand, /export const SITE_LANG_EN = "en"/);
  assert.match(brand, /export const SITE_LANG = "ko"/);
  // 영문 OG 이미지 실파일(1200×630 PNG)
  const ogPath = path.join(ROOT, "public/brand/crewone-og-en.png");
  assert.ok(fs.existsSync(ogPath), "public/brand/crewone-og-en.png 가 있어야 한다");
  const buf = fs.readFileSync(ogPath);
  assert.equal(buf.subarray(1, 4).toString("ascii"), "PNG");
  assert.equal(buf.readUInt32BE(16), 1200);
  assert.equal(buf.readUInt32BE(20), 630);
});

test("/en 랜딩 — hreflang(ko ↔ en ↔ x-default) + 영문 OG/Twitter 이미지", () => {
  const en = read("app/(site)/en/page.tsx");
  assert.match(en, /languages:\s*\{\s*ko: "\/",\s*en: "\/en",\s*"x-default": "\/"/s);
  assert.match(en, /url: `\$\{SITE_URL\}\/en`/);
  assert.match(en, /url: SITE_OG_IMAGE_EN/);
  assert.match(en, /images: \[SITE_OG_IMAGE_EN\]/);
  assert.match(en, /locale: SITE_LOCALE_EN/);
});

test("sitemap — /en 추가 + 홈↔/en hreflang, /guides 항목은 그대로", () => {
  const sitemap = read("app/sitemap.ts");
  assert.match(sitemap, /\{ path: "\/en", changeFrequency: "daily", priority: 0\.8 \}/);
  assert.match(sitemap, /en: `\$\{SITE_URL\}\/en`/);
  assert.match(sitemap, /ko: SITE_URL/);
  assert.match(sitemap, /"x-default": SITE_URL/);
  assert.match(sitemap, /\{ path: "\/guides", changeFrequency: "weekly", priority: 0\.8 \}/);
});

test("프록시 — /en 첫 방문(국가 쿠키 없음)에는 English 기본 국가(SG) 쿠키를 저장한다", () => {
  const proxy = read("proxy.ts");
  assert.match(proxy, /import \{ COUNTRY_COOKIE \} from "@\/lib\/i18n\/countries"/);
  assert.match(proxy, /EN_LANDING_DEFAULT_COUNTRY = "SG"/);
  assert.match(proxy, /pathname === "\/en"/);
  assert.match(proxy, /request\.cookies\.set\(COUNTRY_COOKIE, EN_LANDING_DEFAULT_COUNTRY\)/);
  assert.match(proxy, /response\.cookies\.set\(COUNTRY_COOKIE, EN_LANDING_DEFAULT_COUNTRY/);
  // 기존 초대 링크(?from=) first-touch 쿠키 동작도 그대로 남아 있다
  assert.match(proxy, /INVITE_COOKIE/);
  assert.match(proxy, /sanitizeInviteSlug/);
});

test("/cal/[token] 메타데이터 — 본문과 같은 방문자 국가 시간대로 오늘을 계산한다", () => {
  const cal = read("app/(site)/cal/[token]/page.tsx");
  const metaStart = cal.indexOf("export async function generateMetadata");
  const metaEnd = cal.indexOf("export default async function SharedCrewCalendarPage");
  assert.ok(metaStart > 0 && metaEnd > metaStart, "generateMetadata 블록");
  const meta = cal.slice(metaStart, metaEnd);
  assert.match(meta, /COUNTRY_COOKIE/);
  assert.match(meta, /todayDateKeyForCountry\(visitorCountry\)/);
  assert.doesNotMatch(meta, /todayKstDateKey\(/);
  // 본문과 같은 todayKey 로 getRsvpWeek 를 호출해야 캐시·자정 경계가 일치한다
  assert.match(meta, /getRsvpWeek\(token, todayKey\)/);
  assert.match(cal, /getRsvpWeek\(token, todayKey\)/);
  assert.equal(todayDateKeyForCountry("SG", new Date("2026-12-31T16:30:00Z")), "2027-01-01");
  assert.equal(todayDateKeyForCountry("KR", new Date("2026-12-31T16:30:00Z")), "2027-01-01");
  assert.equal(todayDateKeyForCountry("KR", new Date("2026-12-31T15:30:00Z")), "2027-01-01");
  assert.equal(todayDateKeyForCountry("PH", new Date("2026-12-31T15:30:00Z")), "2026-12-31");
  assert.equal(normalizeCountryCode(null), "KR");
});
