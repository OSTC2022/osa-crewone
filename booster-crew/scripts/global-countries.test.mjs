/**
 * lib/i18n/countries.ts · lib/signup-validation.ts 국가별 가입 단위 테스트 (외부 의존성 0 — Node 내장 test runner)
 *   실행: node --experimental-strip-types --test scripts/global-countries.test.mjs   (booster-crew 폴더에서)
 *
 *  · 지원 4개국(KR·SG·MY·PH) 전화번호 검증 · E.164 정규화 · 지역 목록 · 생년월일/성별 · 라벨 · 시간대
 *  · 기존 KR 규칙(010 10~11자리 · YYMMDD · 성별 1자리)이 lib/format.ts · lib/account.ts 와 100% 같은지 대조
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  COUNTRIES,
  COUNTRY_COOKIE,
  COUNTRY_LIST,
  DEFAULT_COUNTRY,
  formatBirthDateInput,
  formatLocalPhoneInput,
  genderToLegacyDigit,
  getCountry,
  getCountryLabels,
  isValidBirthDateForCountry,
  isValidPhoneForCountry,
  isValidRegionForCountry,
  localPhoneDigits,
  normalizeCountryCode,
  normalizePhoneForCountry,
  parseCountryCookie,
  toLegacyBirthDate6,
  todayDateKeyForCountry,
  todayDateKeyInTimeZone,
  validateLocalPhone,
  getPrimaryMessenger,
  getSecondaryMessengers,
  getSignupProviders,
  buildMessengerShareUrl,
  buildCountryShareUrl,
} from "../lib/i18n/countries.ts";
import { isValidPhone, normalizePhone } from "../lib/format.ts";
import { validateSignupForm, validSignupInput } from "../lib/signup-validation.ts";

// ── 1) 국가 정의 4곳 ────────────────────────────────────────────────────────────

test("지원 국가는 KR·SG·MY·PH 4곳이고 시간대·언어가 명세와 같다", () => {
  assert.deepEqual(
    COUNTRY_LIST.map((c) => c.code),
    ["KR", "SG", "MY", "PH"],
  );
  assert.equal(DEFAULT_COUNTRY, "KR");
  assert.deepEqual(
    COUNTRY_LIST.map((c) => [c.code, c.locale, c.timeZone, c.dialCode]),
    [
      ["KR", "ko", "Asia/Seoul", "+82"],
      ["SG", "en", "Asia/Singapore", "+65"],
      ["MY", "en", "Asia/Kuala_Lumpur", "+60"],
      ["PH", "en", "Asia/Manila", "+63"],
    ],
  );
  assert.equal(COUNTRIES.KR.flag, "🇰🇷");
  assert.equal(COUNTRIES.SG.flag, "🇸🇬");
  assert.equal(COUNTRIES.MY.flag, "🇲🇾");
  assert.equal(COUNTRIES.PH.flag, "🇵🇭");
});

test("모르는 국가 코드는 KR 로 정규화한다", () => {
  assert.equal(normalizeCountryCode(undefined), "KR");
  assert.equal(normalizeCountryCode(""), "KR");
  assert.equal(normalizeCountryCode("US"), "KR");
  assert.equal(normalizeCountryCode("sg"), "SG");
  assert.equal(normalizeCountryCode(" my "), "MY");
  assert.equal(getCountry("PH").dialCode, "+63");
  assert.equal(getCountry("unknown").code, "KR");
});

// ── 2) 전화번호 — KR 기존 규칙 100% 유지 ─────────────────────────────────────────

test("KR 전화번호는 기존 lib/format.ts 규칙(010 10~11자리)과 완전히 같은 결과를 낸다", () => {
  const samples = [
    "010-1234-5678",
    "01012345678",
    "1012345678",
    "+82 10-1234-5678",
    "821012345678",
    "010-123-4567",
    "02-123-4567",
    "0101234567",
    "12345",
    "",
  ];
  for (const raw of samples) {
    const legacyNorm = normalizePhone(raw);
    assert.equal(localPhoneDigits("KR", raw), legacyNorm, `KR normalize ${raw}`);
    assert.equal(normalizePhoneForCountry("KR", raw), legacyNorm, `KR store ${raw}`);
    assert.equal(isValidPhoneForCountry("KR", raw), isValidPhone(legacyNorm), `KR valid ${raw}`);
  }
  assert.equal(isValidPhoneForCountry("KR", "010-1234-5678"), true);
  assert.equal(isValidPhoneForCountry("KR", "0101234567"), true);
  assert.equal(isValidPhoneForCountry("KR", "02-123-456"), false); // 8자리
  assert.equal(isValidPhoneForCountry("KR", "02-123-4567"), true); // 기존 규칙 그대로(0 + 8~10자리)
  assert.equal(normalizePhoneForCountry("KR", "+82 10-1234-5678"), "01012345678");
});

// ── 3) 전화번호 — SG · MY · PH ─────────────────────────────────────────────────

test("SG: +65 + 8자리(8/9 시작) 로컬/국제 형식 모두 검증·E.164 정규화", () => {
  assert.equal(validateLocalPhone("SG", "91234567"), true);
  assert.equal(validateLocalPhone("SG", "81234567"), true);
  assert.equal(validateLocalPhone("SG", "61234567"), false);
  assert.equal(validateLocalPhone("SG", "9123456"), false);
  assert.equal(validateLocalPhone("SG", "912345678"), false);

  assert.equal(isValidPhoneForCountry("SG", "9123 4567"), true);
  assert.equal(isValidPhoneForCountry("SG", "+65 9123 4567"), true);
  assert.equal(isValidPhoneForCountry("SG", "6591234567"), true);
  assert.equal(isValidPhoneForCountry("SG", "091234567"), true);
  assert.equal(isValidPhoneForCountry("SG", "71234567"), false);

  assert.equal(normalizePhoneForCountry("SG", "9123 4567"), "+6591234567");
  assert.equal(normalizePhoneForCountry("SG", "+65 9123 4567"), "+6591234567");
  assert.equal(normalizePhoneForCountry("SG", "65 9123 4567"), "+6591234567");
  assert.equal(normalizePhoneForCountry("SG", ""), "");
});

test("MY: +60 + 9~10자리(1 시작) 로컬/트렁크 0/국제 형식 모두 검증·E.164 정규화", () => {
  assert.equal(validateLocalPhone("MY", "123456789"), true);
  assert.equal(validateLocalPhone("MY", "1234567890"), true);
  assert.equal(validateLocalPhone("MY", "0123456789"), false); // 트렁크 0 은 정규화 후 벗긴다
  assert.equal(validateLocalPhone("MY", "12345678"), false);
  assert.equal(validateLocalPhone("MY", "12345678901"), false);
  assert.equal(validateLocalPhone("MY", "223456789"), false);

  assert.equal(isValidPhoneForCountry("MY", "12-345 6789"), true);
  assert.equal(isValidPhoneForCountry("MY", "012-345 6789"), true);
  assert.equal(isValidPhoneForCountry("MY", "012-3456 7890"), true);
  assert.equal(isValidPhoneForCountry("MY", "+60 12-345 6789"), true);
  assert.equal(isValidPhoneForCountry("MY", "60123456789"), true);
  assert.equal(isValidPhoneForCountry("MY", "0312345678"), false);

  assert.equal(normalizePhoneForCountry("MY", "012-345 6789"), "+60123456789");
  assert.equal(normalizePhoneForCountry("MY", "12-3456 7890"), "+601234567890");
  assert.equal(normalizePhoneForCountry("MY", "+60 12 345 6789"), "+60123456789");
});

test("PH: +63 + 10자리(9 시작) 로컬/트렁크 0/국제 형식 모두 검증·E.164 정규화", () => {
  assert.equal(validateLocalPhone("PH", "9171234567"), true);
  assert.equal(validateLocalPhone("PH", "09171234567"), false); // 트렁크 0 은 정규화 후 벗긴다
  assert.equal(validateLocalPhone("PH", "8171234567"), false);
  assert.equal(validateLocalPhone("PH", "917123456"), false);
  assert.equal(validateLocalPhone("PH", "91712345678"), false);

  assert.equal(isValidPhoneForCountry("PH", "917 123 4567"), true);
  assert.equal(isValidPhoneForCountry("PH", "0917 123 4567"), true);
  assert.equal(isValidPhoneForCountry("PH", "+63 917 123 4567"), true);
  assert.equal(isValidPhoneForCountry("PH", "639171234567"), true);
  assert.equal(isValidPhoneForCountry("PH", "02123456789"), false);

  assert.equal(normalizePhoneForCountry("PH", "0917 123 4567"), "+639171234567");
  assert.equal(normalizePhoneForCountry("PH", "917 123 4567"), "+639171234567");
  assert.equal(normalizePhoneForCountry("PH", "+63 917 123 4567"), "+639171234567");
});

test("전화번호 입력 포맷터 — 국가별 표시 형식", () => {
  assert.equal(formatLocalPhoneInput("SG", "91234567"), "9123 4567");
  assert.equal(formatLocalPhoneInput("SG", "91234"), "9123 4");
  assert.equal(formatLocalPhoneInput("MY", "0123456789"), "012-345 6789");
  assert.equal(formatLocalPhoneInput("MY", "123456789"), "12-3456 789");
  assert.equal(formatLocalPhoneInput("PH", "09171234567"), "0917 123 4567");
  assert.equal(formatLocalPhoneInput("PH", "9171234567"), "917 123 4567");
  assert.equal(formatLocalPhoneInput("SG", "9123-4567abc"), "9123 4567");
  assert.equal(formatLocalPhoneInput("SG", "912345678999"), "9123 4567"); // 최대 8자리
});

test("전화번호 입력 포맷터 — 국제번호(+65/+60/+63) 붙여넣기 · MY 011 11자리 보존", () => {
  // 국제번호를 붙여넣어도 국가번호를 먼저 떼고 로컬 형식으로 표시한다 (최대 자리수로 자르기 전에 처리)
  assert.equal(formatLocalPhoneInput("SG", "+6591234567"), "9123 4567");
  assert.equal(formatLocalPhoneInput("SG", "6591234567"), "9123 4567");
  assert.equal(formatLocalPhoneInput("SG", "+65 9123 4567"), "9123 4567");
  assert.equal(formatLocalPhoneInput("MY", "+60123456789"), "12-3456 789");
  assert.equal(formatLocalPhoneInput("MY", "60123456789"), "12-3456 789");
  assert.equal(formatLocalPhoneInput("PH", "+639171234567"), "917 123 4567");
  assert.equal(formatLocalPhoneInput("PH", "639171234567"), "917 123 4567");

  // MY 는 트렁크 0 포함 11자리(011-2345 6789)까지 유지 — 마지막 자리 유실 없음
  assert.equal(COUNTRIES.MY.phoneMaxDigits, 11);
  assert.equal(formatLocalPhoneInput("MY", "01123456789"), "011-2345 6789");
  assert.equal(formatLocalPhoneInput("MY", "+601123456789"), "11-2345 6789");
  assert.equal(formatLocalPhoneInput("MY", "601123456789"), "11-2345 6789");
  assert.equal(formatLocalPhoneInput("MY", "0112345678"), "011-234 5678"); // 10자리는 기존 형식 유지

  // 포맷 결과가 저장·검증까지 이어진다
  assert.equal(isValidPhoneForCountry("MY", formatLocalPhoneInput("MY", "01123456789")), true);
  assert.equal(normalizePhoneForCountry("MY", "011-2345 6789"), "+601123456789");
  assert.equal(normalizePhoneForCountry("SG", formatLocalPhoneInput("SG", "+6591234567")), "+6591234567");
  assert.equal(normalizePhoneForCountry("PH", formatLocalPhoneInput("PH", "+639171234567")), "+639171234567");
});

test("전화번호 입력 포맷터 — 국제번호를 한 글자씩 타이핑해도 끝까지 들어간다 (PH +639171234567 · SG · MY)", () => {
  // 실제 입력창과 같게: 현재 값 + 새 글자 → 포맷 결과가 다시 입력값이 된다
  const typePhone = (code, text) => {
    let value = "";
    for (const ch of text) value = formatLocalPhoneInput(code, value + ch);
    return value;
  };

  // PH — "+" 가 입력 즉시 사라져 "639…" 로 보여도 국가번호를 떼고 10자리(917 123 4567)가 끝까지 채워진다
  assert.equal(typePhone("PH", "+639171234567"), "917 123 4567");
  assert.equal(normalizePhoneForCountry("PH", typePhone("PH", "+639171234567")), "+639171234567");
  assert.equal(isValidPhoneForCountry("PH", typePhone("PH", "+639171234567")), true);
  assert.equal(typePhone("PH", "+63 917 123 4567"), "917 123 4567");
  // 예전에 10자리에서 멈추던 지점 — “6391712345” → “639 171 2345”(끝 잘림)가 아니라 국가번호를 뗀 로컬 숫자로 진행
  assert.equal(formatLocalPhoneInput("PH", "6391712345"), "917 123 45");
  assert.equal(formatLocalPhoneInput("PH", "63917123456"), "917 123 456");

  // SG · MY 도 동일하게 한 글자씩 타이핑하면 끝까지
  assert.equal(typePhone("SG", "+6591234567"), "9123 4567");
  assert.equal(typePhone("MY", "+601123456789"), "11-2345 6789");
  assert.equal(typePhone("MY", "+60123456789"), "12-3456 789");

  // 현지 형식(트렁크 0 · 0 없음) 타이핑은 기존 그대로
  assert.equal(typePhone("PH", "09171234567"), "0917 123 4567");
  assert.equal(typePhone("PH", "9171234567"), "917 123 4567");
  assert.equal(typePhone("MY", "01123456789"), "011-2345 6789");
  assert.equal(typePhone("SG", "91234567"), "9123 4567");
});

// ── 4) 생년월일 · 성별 · DB 호환 ────────────────────────────────────────────────

test("생년월일 — KR 은 기존 YYMMDD 6자리, 해외는 YYYY-MM-DD", () => {
  const now = new Date("2027-01-01T00:00:00+09:00");
  assert.equal(isValidBirthDateForCountry("KR", "900101", now), true);
  assert.equal(isValidBirthDateForCountry("KR", "991331", now), false);
  assert.equal(isValidBirthDateForCountry("KR", "1990-01-01", now), false);

  assert.equal(isValidBirthDateForCountry("SG", "1990-01-01", now), true);
  assert.equal(isValidBirthDateForCountry("MY", "2000-02-29", now), true);
  assert.equal(isValidBirthDateForCountry("PH", "1990-13-01", now), false);
  assert.equal(isValidBirthDateForCountry("PH", "1990-02-30", now), false);
  assert.equal(isValidBirthDateForCountry("SG", "1899-12-31", now), false);
  assert.equal(isValidBirthDateForCountry("SG", "2028-01-01", now), false);
  assert.equal(isValidBirthDateForCountry("SG", "900101", now), false);
});

test("DB 호환 변환 — YYYY-MM-DD → birth_date6(YYMMDD) · 선택적 성별 → gender_digit", () => {
  assert.equal(toLegacyBirthDate6("KR", "900101"), "900101");
  assert.equal(toLegacyBirthDate6("SG", "1990-01-01"), "900101");
  assert.equal(toLegacyBirthDate6("MY", "2004-12-31"), "041231");
  assert.equal(toLegacyBirthDate6("PH", "invalid"), "");

  assert.equal(genderToLegacyDigit("male"), "1");
  assert.equal(genderToLegacyDigit("female"), "2");
  assert.equal(genderToLegacyDigit("unspecified"), null);
  assert.equal(genderToLegacyDigit(""), null);
  assert.equal(genderToLegacyDigit(undefined), null);
});

test("생년월일 입력 자동 포맷 — 숫자만 입력해도 YYYY-MM-DD", () => {
  assert.equal(formatBirthDateInput("19900101"), "1990-01-01");
  assert.equal(formatBirthDateInput("1990-01-01"), "1990-01-01");
  assert.equal(formatBirthDateInput("1990"), "1990");
  assert.equal(formatBirthDateInput("19900"), "1990-0");
  assert.equal(formatBirthDateInput("19900101999"), "1990-01-01");
});

// ── 5) 지역 목록 ───────────────────────────────────────────────────────────────

test("지역 목록 — SG 5곳 · MY 12곳 · PH 8곳, KR 은 기존 시/도(lib/regions.ts) 사용", () => {
  assert.deepEqual(COUNTRIES.SG.regions, ["Central", "East", "West", "North", "North-East"]);
  assert.deepEqual(COUNTRIES.MY.regions, [
    "Kuala Lumpur",
    "Selangor",
    "Penang",
    "Johor",
    "Perak",
    "Sabah",
    "Sarawak",
    "Melaka",
    "Negeri Sembilan",
    "Pahang",
    "Kedah",
    "Other",
  ]);
  assert.deepEqual(COUNTRIES.PH.regions, [
    "Metro Manila",
    "Cebu",
    "Davao",
    "Calabarzon",
    "Central Luzon",
    "Iloilo",
    "Pampanga",
    "Other",
  ]);
  assert.equal(COUNTRIES.KR.regions.length, 0);
  assert.equal(isValidRegionForCountry("SG", "Central"), true);
  assert.equal(isValidRegionForCountry("SG", "Seoul"), false);
  assert.equal(isValidRegionForCountry("PH", "Metro Manila"), true);
  assert.equal(isValidRegionForCountry("KR", "경기도"), false);
});

// ── 6) 라벨 ko/en ──────────────────────────────────────────────────────────────

test("라벨 — KR 은 기존 한국어 문구 그대로, 해외는 영문 라벨", () => {
  const kr = getCountryLabels("KR");
  assert.equal(kr.signupTitle, "크루원 회원가입");
  assert.equal(kr.loginTitle, "크루원 로그인");
  assert.equal(kr.tabSignup, "회원가입");
  assert.equal(kr.phoneLabel, "연락처");
  assert.equal(kr.birthLabel, "생년월일");
  assert.equal(kr.emailLabel, "이메일");
  assert.equal(kr.submitSolo, "회원가입하고 크루원 시작하기");

  for (const code of ["SG", "MY", "PH"]) {
    const en = getCountryLabels(code);
    assert.equal(en.signupTitle, "Join CrewOne");
    assert.equal(en.loginTitle, "Log in to CrewOne");
    assert.equal(en.phoneLabel, "Phone number");
    assert.equal(en.birthLabel, "Date of birth");
    assert.equal(en.emailLabel, "Email");
    assert.match(en.submitSolo, /Sign up/);
  }
  assert.notEqual(getCountryLabels("KR").signupTitle, getCountryLabels("SG").signupTitle);
});

test("라벨 — 주소 입력 예시는 국가별 현지 도시 (SG · MY · PH, Singapore 고정 제거)", () => {
  assert.equal(getCountryLabels("SG").addressPlaceholder, "e.g. 10 Orchard Road, Singapore");
  assert.equal(getCountryLabels("MY").addressPlaceholder, "e.g. Jalan Bukit Bintang, Kuala Lumpur");
  assert.equal(getCountryLabels("PH").addressPlaceholder, "e.g. Ayala Ave, Makati, Metro Manila");
  assert.doesNotMatch(getCountryLabels("MY").addressPlaceholder, /Singapore/);
  assert.doesNotMatch(getCountryLabels("PH").addressPlaceholder, /Singapore/);
  assert.equal(getCountryLabels("KR").addressPlaceholder, "예) 서울특별시 송파구 올림픽로 123", "한국어 예시는 그대로");
  // 나머지 영문 라벨은 국가와 무관하게 같다
  for (const code of ["SG", "MY", "PH"]) {
    assert.equal(getCountryLabels(code).phoneLabel, "Phone number");
    assert.equal(getCountryLabels(code).addressLabel, "Address");
    assert.equal(getCountryLabels(code).submitSolo, "Sign up and start");
  }
});

// ── 7) 쿠키 · 시간대(UTC+8) ─────────────────────────────────────────────────────

test("country 쿠키 파싱 — 없거나 잘못되면 KR", () => {
  assert.equal(parseCountryCookie(undefined), "KR");
  assert.equal(parseCountryCookie("foo=bar"), "KR");
  assert.equal(parseCountryCookie(`${COUNTRY_COOKIE}=SG`), "SG");
  assert.equal(parseCountryCookie(`a=1; ${COUNTRY_COOKIE}=my; b=2`), "MY");
  assert.equal(parseCountryCookie(`${COUNTRY_COOKIE}=ph`), "PH");
  assert.equal(parseCountryCookie(`${COUNTRY_COOKIE}=XX`), "KR");
});

test("시간대별 오늘 날짜 키 — UTC+8(SG·MY·PH)과 KST 가 자정 경계에서 갈린다", () => {
  // 2027-01-01 00:30 KST = 2026-12-31 15:30 UTC = 2026-12-31 23:30 SGT
  const boundary = new Date("2027-01-01T00:30:00+09:00");
  assert.equal(todayDateKeyInTimeZone("Asia/Seoul", boundary), "2027-01-01");
  assert.equal(todayDateKeyInTimeZone("Asia/Singapore", boundary), "2026-12-31");
  assert.equal(todayDateKeyInTimeZone("Asia/Kuala_Lumpur", boundary), "2026-12-31");
  assert.equal(todayDateKeyInTimeZone("Asia/Manila", boundary), "2026-12-31");
  // 2027-01-01 01:30 KST = 2027-01-01 00:30 SGT — 이제 같아진다
  const after = new Date("2027-01-01T01:30:00+09:00");
  assert.equal(todayDateKeyInTimeZone("Asia/Singapore", after), "2027-01-01");
  assert.equal(todayDateKeyForCountry("SG", boundary), "2026-12-31");
  assert.equal(todayDateKeyForCountry("KR", boundary), "2027-01-01");
  assert.equal(todayDateKeyForCountry(undefined, boundary), "2027-01-01");
});

// ── 8) 회원가입 폼 검증 — 해외 국가 + KR 회귀 ───────────────────────────────────

test("해외(SG) 회원가입: YYYY-MM-DD 생년월일 · 선택적 성별 · SG 전화번호면 통과", () => {
  const r = validateSignupForm(
    validSignupInput({
      country: "SG",
      name: "Alex Tan",
      birth6: "",
      birthDate: "1990-01-01",
      genderDigit: "",
      gender: "unspecified",
      phone: "9123 4567",
    }),
  );
  assert.equal(r.ok, true, JSON.stringify(r));
});

test("해외(MY) 회원가입: 잘못된 전화번호·생년월일은 영문 안내로 막힌다", () => {
  const badPhone = validateSignupForm(
    validSignupInput({
      country: "MY",
      birthDate: "1990-01-01",
      genderDigit: "",
      phone: "0123",
    }),
  );
  assert.equal(badPhone.ok, false);
  assert.equal(badPhone.first.key, "phone");
  assert.equal(badPhone.first.message, "Enter a valid Malaysia mobile number.");

  const badBirth = validateSignupForm(
    validSignupInput({
      country: "PH",
      birthDate: "1990-02-30",
      genderDigit: "",
      phone: "917 123 4567",
    }),
  );
  assert.equal(badBirth.ok, false);
  assert.equal(badBirth.first.key, "birth6");
  assert.equal(badBirth.first.message, "Enter a valid date of birth as YYYY-MM-DD.");

  const missingBirth = validateSignupForm(
    validSignupInput({
      country: "SG",
      birthDate: "",
      genderDigit: "",
      phone: "9123 4567",
    }),
  );
  assert.equal(missingBirth.ok, false);
  assert.equal(missingBirth.first.key, "birth6");
  assert.equal(missingBirth.first.message, "Please enter your date of birth (YYYY-MM-DD).");
});

test("해외 회원가입은 성별을 고르지 않아도(unspecified) 통과한다", () => {
  const r = validateSignupForm(
    validSignupInput({
      country: "PH",
      birthDate: "1988-05-20",
      genderDigit: "",
      gender: "unspecified",
      phone: "0917 123 4567",
    }),
  );
  assert.equal(r.ok, true, JSON.stringify(r));
});

test("해외 회원가입: 이메일·약관 등 나머지 안내도 영문으로 나온다", () => {
  const r = validateSignupForm(
    validSignupInput({
      country: "SG",
      username: "",
      birthDate: "1990-01-01",
      genderDigit: "",
      phone: "9123 4567",
      agreeTerms: false,
    }),
  );
  assert.equal(r.ok, false);
  assert.equal(r.first.key, "username");
  assert.equal(r.first.message, "Please enter a username.");
  assert.equal(r.issues.find((i) => i.key === "terms").message, "[Required] Please agree to the Terms of Service and Privacy Policy.");
});

test("KR 회원가입은 기존 규칙·문구 그대로 (회귀 0)", () => {
  const ok = validateSignupForm(validSignupInput());
  assert.equal(ok.ok, true);

  const noBirth = validateSignupForm(validSignupInput({ birth6: "" }));
  assert.equal(noBirth.first.message, "생년월일 앞 6자리(예: 900101)를 입력해 주세요.");
  const noGender = validateSignupForm(validSignupInput({ genderDigit: "" }));
  assert.equal(noGender.first.message, "생년월일 뒷자리 1자리(성별, 1~4)를 입력해 주세요.");
  const badPhone = validateSignupForm(validSignupInput({ phone: "9123 4567" }));
  assert.equal(badPhone.first.key, "phone");
  assert.equal(badPhone.first.message, "연락처를 정확히 입력해 주세요.");
  // country 를 아예 넘기지 않아도 KR 로 동작
  const legacy = validSignupInput();
  delete legacy.country;
  delete legacy.birthDate;
  delete legacy.gender;
  assert.equal(validateSignupForm(legacy).ok, true);
});

// ── 9) 국가별 1:1 메신저 공유 · 간편 가입 순서 ───────────────────────────────────

test("국가별 주·보조 메신저와 간편 가입 순서가 1:1 로 맞다", () => {
  assert.equal(COUNTRIES.KR.messenger.primary, "kakao");
  assert.deepEqual(COUNTRIES.KR.messenger.secondary, []);
  assert.deepEqual(COUNTRIES.KR.messenger.signupProviders, ["kakao", "google", "email"]);

  for (const code of ["SG", "MY"]) {
    assert.equal(COUNTRIES[code].messenger.primary, "whatsapp", `${code} primary`);
    assert.deepEqual(COUNTRIES[code].messenger.secondary, ["telegram"], `${code} secondary`);
    assert.deepEqual(COUNTRIES[code].messenger.signupProviders, ["google", "email"], `${code} signup`);
    assert.equal(COUNTRIES[code].messenger.badge, "Built for WhatsApp groups", `${code} badge`);
  }

  assert.equal(COUNTRIES.PH.messenger.primary, "messenger");
  assert.deepEqual(COUNTRIES.PH.messenger.secondary, ["whatsapp"]);
  assert.deepEqual(COUNTRIES.PH.messenger.signupProviders, ["google", "email"]);
  assert.equal(COUNTRIES.PH.messenger.badge, "Built for Messenger groups");

  // 모르는 국가·undefined 는 KR(카카오) 기본값
  assert.equal(getPrimaryMessenger(undefined), "kakao");
  assert.equal(getPrimaryMessenger("US"), "kakao");
  assert.deepEqual(getSecondaryMessengers("sg"), ["telegram"]);
  assert.deepEqual(getSecondaryMessengers("KR"), []);
  assert.deepEqual(getSignupProviders("ph"), ["google", "email"]);
  assert.deepEqual(getSignupProviders("KR"), ["kakao", "google", "email"]);
});

test("메신저 공유 URL — WhatsApp wa.me · Telegram t.me · Messenger facebook sharer · Kakao null", () => {
  const url = "https://crewone.co.kr/cal/abc123?date=2027-01-02";
  const message = "🏃 Alex Tan weekly run\n\n📅 Jan 2 (Sat) 07:00\n👇 link\nhttps://crewone.co.kr/cal/abc123?date=2027-01-02";

  assert.equal(buildCountryShareUrl("KR", { url, text: message }), null);
  assert.equal(buildMessengerShareUrl("kakao", { url, text: message }), null);

  const wa = buildCountryShareUrl("SG", { url, text: message });
  assert.equal(wa, `https://wa.me/?text=${encodeURIComponent(message)}`);
  assert.equal(buildCountryShareUrl("MY", { url, text: message }), wa);
  // 문구가 비면 링크로 대체한다
  assert.equal(buildMessengerShareUrl("whatsapp", { url, text: "" }), `https://wa.me/?text=${encodeURIComponent(url)}`);

  const tg = buildMessengerShareUrl("telegram", { url, text: "run & RSVP" });
  assert.equal(tg, `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent("run & RSVP")}`);

  const ms = buildCountryShareUrl("PH", { url, text: message });
  assert.equal(ms, `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`);
  assert.equal(buildMessengerShareUrl("unknown", { url, text: message }), null);
});

test("회원가입 검증의 해외 전화번호 규칙이 lib/i18n/countries.ts 와 모든 샘플에서 일치한다", () => {
  const samples = {
    SG: ["9123 4567", "8123 4567", "+65 9123 4567", "0912 3456", "6123 4567", "9123 456", "abc", ""],
    MY: ["12-345 6789", "012-345 6789", "012-3456 7890", "+60 12 345 6789", "60123456789", "03-1234 5678", "12-345", ""],
    PH: ["917 123 4567", "0917 123 4567", "+63 917 123 4567", "639171234567", "0212 345 6789", "917 123 456", ""],
  };
  for (const [country, list] of Object.entries(samples)) {
    for (const phone of list) {
      const viaCountries = isValidPhoneForCountry(country, phone);
      const result = validateSignupForm(
        validSignupInput({
          country,
          birthDate: "1990-01-01",
          genderDigit: "",
          gender: "unspecified",
          phone,
        }),
      );
      const phoneIssue = result.ok ? undefined : result.issues.find((i) => i.key === "phone");
      if (phone.trim()) {
        assert.equal(Boolean(phoneIssue), !viaCountries, `${country} ${JSON.stringify(phone)}`);
      }
    }
  }
});
