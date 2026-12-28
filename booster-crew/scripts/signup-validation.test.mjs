/**
 * lib/signup-validation.ts 단위 테스트 — 회원가입 폼 누락·오류 안내 (외부 의존성 0 · Node 내장 test runner)
 *   실행: node --experimental-strip-types --test scripts/signup-validation.test.mjs   (booster-crew 폴더에서)
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  SIGNUP_EMAIL_CODE_INPUT_TEXT,
  SIGNUP_EMAIL_CODE_VERIFY_TEXT,
  SIGNUP_EMAIL_SEND_FIRST_TEXT,
  SIGNUP_PASSWORD_MIN,
  SIGNUP_PASSWORD_RULE_TEXT,
  SIGNUP_USERNAME_MIN,
  SIGNUP_USERNAME_FORMAT_TEXT,
  signupErrorSummary,
  validSignupInput,
  validateSignupForm,
} from "../lib/signup-validation.ts";
import {
  PASSWORD_MIN,
  USERNAME_MIN,
  isValidBirthDate6,
  isValidGenderDigit,
  isEmailLike,
} from "../lib/account.ts";
import { isValidPhone, normalizePhone } from "../lib/format.ts";
import { CREW_CODE_RULE_TEXT, validateCustomCrewCode } from "../lib/crew-code.ts";

// ── 1) 정상 입력 ────────────────────────────────────────────────────────────────

test("모든 필수 항목이 충족되면 ok: true", () => {
  const r = validateSignupForm(validSignupInput());
  assert.equal(r.ok, true);
  assert.deepEqual(r.issues, []);
});

test("join 모드: 초대 코드가 있으면 통과", () => {
  const r = validateSignupForm(validSignupInput({ mode: "join", inviteCode: "ab12cd" }));
  assert.equal(r.ok, true);
});

test("create 모드: 크루명·활동 지역이 있으면 통과 (크루 코드는 비워도 자동 발급)", () => {
  const r = validateSignupForm(validSignupInput({ mode: "create", crewName: "새벽 러닝클럽", regionCity: "오산시", crewCode: "" }));
  assert.equal(r.ok, true);
});

// ── 2) 제보 버그: 이메일 인증 미완료 ────────────────────────────────────────────

test("이메일 인증을 아직 누르지 않았으면 인증번호 발송 버튼으로 안내", () => {
  const r = validateSignupForm(validSignupInput({ emailSent: false, sentEmail: "", emailCode: "", emailVerified: false, verifiedEmail: "" }));
  assert.equal(r.ok, false);
  assert.equal(r.first.key, "emailVerify");
  assert.equal(r.first.targetId, "signup-email-send-btn");
  assert.equal(r.first.message, SIGNUP_EMAIL_SEND_FIRST_TEXT);
});

test("인증번호를 보낸 상태지만 입력 전이면 인증번호 입력칸으로 안내", () => {
  const r = validateSignupForm(validSignupInput({ emailVerified: false, verifiedEmail: "", emailCode: "12" }));
  assert.equal(r.ok, false);
  assert.equal(r.first.key, "emailVerify");
  assert.equal(r.first.targetId, "signup-email-code");
  assert.equal(r.first.message, SIGNUP_EMAIL_CODE_INPUT_TEXT);
});

test("인증번호 6자리를 입력했지만 [인증 확인]을 안 누른 상태 안내", () => {
  const r = validateSignupForm(validSignupInput({ emailVerified: false, verifiedEmail: "", emailCode: "123456" }));
  assert.equal(r.ok, false);
  assert.equal(r.first.key, "emailVerify");
  assert.equal(r.first.targetId, "signup-email-code");
  assert.equal(r.first.message, SIGNUP_EMAIL_CODE_VERIFY_TEXT);
});

test("다른 이메일로 바뀌었는데 예전 이메일 인증이 남아 있으면 인증 미완료로 본다", () => {
  const r = validateSignupForm(
    validSignupInput({
      email: "new@example.com",
      emailVerified: true,
      verifiedEmail: "old@example.com",
      emailSent: false,
      sentEmail: "old@example.com",
    }),
  );
  assert.equal(r.ok, false);
  assert.equal(r.first.key, "emailVerify");
  assert.equal(r.first.targetId, "signup-email-send-btn");
});

test("이메일 인증 완료 표시가 없어도 발송된 메일이 다른 주소면 발송부터 안내", () => {
  const r = validateSignupForm(
    validSignupInput({
      email: "new@example.com",
      emailVerified: false,
      verifiedEmail: "",
      emailSent: true,
      sentEmail: "old@example.com",
      emailCode: "123456",
    }),
  );
  assert.equal(r.ok, false);
  assert.ok(r.issues.some((i) => i.key === "emailVerify" && i.targetId === "signup-email-send-btn"));
});

// ── 3) 모든 필수 항목 전수 점검 ─────────────────────────────────────────────────

const fieldCases = [
  { label: "아이디 비어 있음", override: { username: "  " }, key: "username", targetId: "signup-username", msg: "아이디를 입력해 주세요." },
  { label: "아이디 4자 미만", override: { username: "abc" }, key: "username", targetId: "signup-username", msg: SIGNUP_USERNAME_FORMAT_TEXT },
  { label: "이름 비어 있음", override: { name: "" }, key: "name", targetId: "signup-name", msg: "이름을 입력해 주세요." },
  { label: "이름 1자", override: { name: "홍" }, key: "name", targetId: "signup-name", msg: "이름을 2자 이상 입력해 주세요." },
  { label: "비밀번호 비어 있음", override: { password: "", password2: "" }, key: "password", targetId: "signup-password", msg: "비밀번호를 입력해 주세요. (6자 이상)" },
  { label: "비밀번호 6자 미만", override: { password: "12345" }, key: "password", targetId: "signup-password", msg: SIGNUP_PASSWORD_RULE_TEXT },
  { label: "비밀번호 확인 비어 있음", override: { password2: "" }, key: "password2", targetId: "signup-password2", msg: "비밀번호를 한 번 더 입력해 주세요." },
  { label: "비밀번호 확인 불일치", override: { password2: "run9999" }, key: "password2", targetId: "signup-password2", msg: "비밀번호와 비밀번호 확인이 서로 달라요." },
  { label: "생년월일 비어 있음", override: { birth6: "" }, key: "birth6", targetId: "signup-birth6", msg: "생년월일 앞 6자리(예: 900101)를 입력해 주세요." },
  { label: "생년월일 잘못된 날짜(2월 30일)", override: { birth6: "900230" }, key: "birth6", targetId: "signup-birth6", msg: "생년월일 앞 6자리(예: 900101)를 정확히 입력해 주세요." },
  { label: "성별 자리 비어 있음", override: { genderDigit: "" }, key: "gender", targetId: "signup-gender", msg: "생년월일 뒷자리 1자리(성별, 1~4)를 입력해 주세요." },
  { label: "성별 자리 범위 밖(5)", override: { genderDigit: "5" }, key: "gender", targetId: "signup-gender", msg: "생년월일 뒷자리 1자리(성별, 1~4)를 입력해 주세요." },
  { label: "연락처 비어 있음", override: { phone: "" }, key: "phone", targetId: "signup-phone", msg: "연락처를 입력해 주세요." },
  { label: "연락처 자리수 부족", override: { phone: "010-123" }, key: "phone", targetId: "signup-phone", msg: "연락처를 정확히 입력해 주세요." },
  { label: "이메일 비어 있음", override: { email: "" }, key: "email", targetId: "signup-email", msg: "이메일을 입력해 주세요. (필수 · 비밀번호 찾기용)" },
  { label: "이메일 형식 오류", override: { email: "runner@" }, key: "email", targetId: "signup-email", msg: "이메일 형식을 확인해 주세요." },
  { label: "약관 미동의", override: { agreeTerms: false }, key: "terms", targetId: "signup-agree-terms", msg: "[필수] 이용약관 및 개인정보처리방침에 동의해 주세요." },
  { label: "join: 크루 코드 누락", override: { mode: "join", inviteCode: "" }, key: "inviteCode", targetId: "signup-invite-code", msg: "크루 코드를 입력해 주세요." },
  { label: "join: 모집 마감 크루", override: { mode: "join", inviteCode: "AB12CD", lookupClosed: true }, key: "inviteCode", targetId: "signup-invite-code", msg: "현재 신규 크루원을 모집하지 않는 크루입니다." },
  { label: "create: 크루명 누락", override: { mode: "create", crewName: "", regionCity: "오산시" }, key: "crewName", targetId: "signup-crew-name", msg: "크루 이름을 입력해 주세요." },
  { label: "create: 크루명 1자", override: { mode: "create", crewName: "가", regionCity: "오산시" }, key: "crewName", targetId: "signup-crew-name", msg: "크루 이름을 2자 이상 입력해 주세요." },
  { label: "create: 활동 지역 시/군/구 누락", override: { mode: "create", crewName: "새벽 러닝클럽", regionCity: "" }, key: "regionCity", targetId: "signup-crew-region-city", msg: "활동 지역 시/도와 시/군/구를 선택해 주세요." },
  { label: "create: 크루 소개 50자 초과", override: { mode: "create", crewName: "새벽 러닝클럽", regionCity: "오산시", crewDescription: "가".repeat(51) }, key: "crewDescription", targetId: "signup-crew-description", msg: "크루 소개는 50자 이내로 입력해 주세요." },
  { label: "create: 크루 코드 6자 미만", override: { mode: "create", crewName: "새벽 러닝클럽", regionCity: "오산시", crewCode: "ABC" }, key: "crewCode", targetId: "signup-crew-code", msg: CREW_CODE_RULE_TEXT },
];

for (const c of fieldCases) {
  test(`누락·오류 안내 — ${c.label}`, () => {
    const r = validateSignupForm(validSignupInput(c.override));
    assert.equal(r.ok, false);
    assert.equal(r.first.key, c.key);
    assert.equal(r.first.targetId, c.targetId);
    assert.equal(r.first.message, c.msg);
    assert.ok(r.issues.some((i) => i.key === c.key && i.targetId === c.targetId && i.message === c.msg));
  });
}

// ── 4) 위에서부터 가장 먼저인 항목이 first ──────────────────────────────────────

test("여러 항목이 동시에 비면 DOM 순서상 가장 위 항목이 first", () => {
  const r = validateSignupForm(
    validSignupInput({ username: "", name: "", password: "", password2: "", birth6: "", genderDigit: "", phone: "", email: "", agreeTerms: false }),
  );
  assert.equal(r.ok, false);
  assert.deepEqual(
    r.issues.map((i) => i.key),
    ["username", "name", "password", "password2", "birth6", "gender", "phone", "email", "terms"],
  );
  assert.equal(r.first.key, "username");
});

test("이메일 인증 미완료가 약관 미동의보다 먼저(first)", () => {
  const r = validateSignupForm(validSignupInput({ emailSent: false, sentEmail: "", emailVerified: false, verifiedEmail: "", agreeTerms: false }));
  assert.equal(r.ok, false);
  assert.deepEqual(r.issues.map((i) => i.key), ["emailVerify", "terms"]);
  assert.equal(r.first.key, "emailVerify");
});

test("create 모드: 크루명 누락은 약관 미동의보다 위(DOM 순서)라 first", () => {
  const r = validateSignupForm(validSignupInput({ mode: "create", crewName: "", regionCity: "", agreeTerms: false }));
  assert.equal(r.ok, false);
  assert.equal(r.first.key, "crewName");
  assert.deepEqual(r.issues.map((i) => i.key), ["crewName", "regionCity", "terms"]);
});

test("join 모드: 이메일 인증 미완료가 크루 코드 누락보다 먼저", () => {
  const r = validateSignupForm(
    validSignupInput({ mode: "join", inviteCode: "", emailSent: false, sentEmail: "", emailVerified: false, verifiedEmail: "" }),
  );
  assert.equal(r.ok, false);
  assert.equal(r.first.key, "emailVerify");
  assert.deepEqual(r.issues.map((i) => i.key), ["emailVerify", "inviteCode"]);
});

// ── 5) 요약 문구 ────────────────────────────────────────────────────────────────

test("버튼 위 1줄 요약 — 0/1건은 단일 문구, 2건 이상은 개수 표시", () => {
  assert.equal(signupErrorSummary(0), "확인되지 않은 항목이 있어요 · 위 표시된 칸을 확인해 주세요");
  assert.equal(signupErrorSummary(1), "확인되지 않은 항목이 있어요 · 위 표시된 칸을 확인해 주세요");
  assert.equal(signupErrorSummary(3), "확인되지 않은 항목 3개가 있어요 · 위 표시된 칸을 확인해 주세요");
});

// ── 6) 원본 규칙 모듈(lib/account · lib/format · lib/crew-code)과 규칙 일치 ──────

test("상수·규칙이 원본 모듈과 일치한다", () => {
  assert.equal(SIGNUP_USERNAME_MIN, USERNAME_MIN);
  assert.equal(SIGNUP_PASSWORD_MIN, PASSWORD_MIN);
  for (const email of ["a@b.co", "runner@example.com", "runner@", "a b@c.com", "a@b", "@b.com", ""]) {
    const hasEmailError = validateSignupForm(validSignupInput({ email, emailSent: false, sentEmail: "", emailVerified: false, verifiedEmail: "" })).issues.some(
      (i) => i.key === "email",
    );
    const ok = email.trim() !== "" && isEmailLike(email.trim().toLowerCase());
    assert.equal(hasEmailError, !ok, `이메일 규칙 불일치: ${email}`);
  }
  for (const birth of ["900101", "000229", "900230", "901301", "90010", "abcdef"]) {
    const hasError = validateSignupForm(validSignupInput({ birth6: birth })).issues.some((i) => i.key === "birth6");
    assert.equal(hasError, !isValidBirthDate6(birth), `생년월일 규칙 불일치: ${birth}`);
  }
  for (const g of ["1", "2", "3", "4", "5", "0", "", "a"]) {
    const hasError = validateSignupForm(validSignupInput({ genderDigit: g })).issues.some((i) => i.key === "gender");
    assert.equal(hasError, !isValidGenderDigit(g), `성별 자리 규칙 불일치: ${g}`);
  }
  for (const p of ["010-1234-5678", "01012345678", "010-123", "02-123-4567", "02-1234-5678", "+82 10-1234-5678", "114", ""]) {
    const hasError = validateSignupForm(validSignupInput({ phone: p })).issues.some((i) => i.key === "phone");
    assert.equal(hasError, !isValidPhone(normalizePhone(p)), `연락처 규칙 불일치: ${p}`);
  }
  for (const code of ["", "AB12CD", "AB12CDEF", "ABC", "ABCDEF1234", "ab12-cd"]) {
    const hasError = validateSignupForm(validSignupInput({ mode: "create", crewName: "새벽 러닝클럽", regionCity: "오산시", crewCode: code })).issues.some(
      (i) => i.key === "crewCode",
    );
    const original = validateCustomCrewCode(code);
    assert.equal(hasError, !original.ok, `크루 코드 규칙 불일치: ${code}`);
  }
});
