/**
 * 크루원 회원가입 폼 검증 (순수 로직 — React·DOM 의존 없음)
 *
 *  · 화면(DOM) 순서대로 위에서부터 검사해 "가장 먼저" 누락·미완료·오류인 항목을 first 로 돌려준다.
 *  · 각 항목은 스크롤·포커스·강조 대상 DOM id(targetId)와 인라인 안내 문구(message)를 함께 가진다.
 *  · 규칙 값(아이디 4자·비밀번호 6자·이메일 형식·생년월일 6자리·성별 1자리·연락처·크루 코드 6~8자)은
 *    lib/account.ts · lib/format.ts · lib/crew-code.ts 와 같은 규칙이다.
 *    (이 파일은 node --experimental-strip-types 로 바로 import 해 단위 테스트하도록 다른 모듈 import 없이 독립돼 있고,
 *     scripts/signup-validation.test.mjs · scripts/global-countries.test.mjs 가 원본 규칙 모듈과 결과가 같은지 대조한다.)
 *  · input.country 가 KR(기본)이면 기존 한국식 규칙·문구를 100% 그대로 유지한다.
 *    SG·MY·PH 이면 YYYY-MM-DD 생년월일 · 선택적 성별 · 국가별 전화번호 규칙 + 영문 안내 문구를 쓴다.
 */

export type SignupMode = "solo" | "join" | "create";

/** 지원 국가(검증 모듈 독립성을 위해 문자열로 받는다 — lib/i18n/countries.ts 와 같은 값) */
export type SignupCountryCode = "KR" | "SG" | "MY" | "PH";

export type SignupFieldKey =
  | "username"
  | "name"
  | "password"
  | "password2"
  | "birth6"
  | "gender"
  | "phone"
  | "email"
  | "emailVerify"
  | "inviteCode"
  | "crewName"
  | "regionCity"
  | "crewDescription"
  | "crewCode"
  | "terms";

export type SignupFieldIssue = {
  key: SignupFieldKey;
  /** scrollIntoView · focus 대상 DOM id */
  targetId: string;
  /** 해당 항목 바로 아래에 보여 줄 안내 */
  message: string;
};

export type SignupValidationInput = {
  mode: SignupMode;
  /** 지원 국가 코드 — 생략하면 KR (기존 한국식 가입 폼) */
  country?: SignupCountryCode | string;
  username: string;
  password: string;
  password2: string;
  name: string;
  /** KR: 생년월일 앞 6자리(YYMMDD) */
  birth6: string;
  /** SG·MY·PH: YYYY-MM-DD 생년월일 */
  birthDate?: string;
  /** KR: 주민등록번호 뒷자리 1자리 */
  genderDigit: string;
  /** SG·MY·PH: 선택적 성별 (male · female · unspecified) */
  gender?: string;
  phone: string;
  email: string;
  emailSent: boolean;
  sentEmail: string;
  emailCode: string;
  emailVerified: boolean;
  verifiedEmail: string;
  agreeTerms: boolean;
  inviteCode: string;
  /** 크루 확인 결과가 "모집 마감"인 크루면 true */
  lookupClosed: boolean;
  crewName: string;
  region: string;
  regionCity: string;
  crewDescription: string;
  crewCode: string;
};

export type SignupValidationResult =
  | { ok: true; issues: [] }
  | { ok: false; issues: SignupFieldIssue[]; first: SignupFieldIssue };

export const SIGNUP_USERNAME_MIN = 4;
export const SIGNUP_PASSWORD_MIN = 6;
export const SIGNUP_CREW_DESCRIPTION_MAX = 50;

export const SIGNUP_USERNAME_FORMAT_TEXT = "아이디는 4자 이상 입력해 주세요. (이메일 주소도 아이디로 쓸 수 있어요)";
export const SIGNUP_PASSWORD_RULE_TEXT = `비밀번호는 ${SIGNUP_PASSWORD_MIN}자 이상 입력해 주세요.`;
export const SIGNUP_PASSWORD_MISMATCH_TEXT = "비밀번호와 비밀번호 확인이 서로 달라요.";
export const SIGNUP_NAME_RULE_TEXT = "이름을 2자 이상 입력해 주세요.";
export const SIGNUP_BIRTH_RULE_TEXT = "생년월일 앞 6자리(예: 900101)를 정확히 입력해 주세요.";
export const SIGNUP_GENDER_RULE_TEXT = "생년월일 뒷자리 1자리(성별, 1~4)를 입력해 주세요.";
export const SIGNUP_PHONE_RULE_TEXT = "연락처를 정확히 입력해 주세요.";
export const SIGNUP_EMAIL_REQUIRED_TEXT = "이메일을 입력해 주세요. (필수 · 비밀번호 찾기용)";
export const SIGNUP_EMAIL_FORMAT_TEXT = "이메일 형식을 확인해 주세요.";
export const SIGNUP_EMAIL_SEND_FIRST_TEXT = "이메일 인증을 완료해 주세요. [인증번호 발송]을 눌러 인증번호를 받아 주세요.";
export const SIGNUP_EMAIL_CODE_INPUT_TEXT = "인증번호 6자리를 입력하고 [인증 확인]을 눌러 주세요.";
export const SIGNUP_EMAIL_CODE_VERIFY_TEXT = "[인증 확인]을 눌러 이메일 인증을 완료해 주세요.";
export const SIGNUP_TERMS_REQUIRED_TEXT = "[필수] 이용약관 및 개인정보처리방침에 동의해 주세요.";
export const SIGNUP_INVITE_CODE_REQUIRED_TEXT = "크루 코드를 입력해 주세요.";
export const SIGNUP_CREW_CLOSED_TEXT = "현재 신규 크루원을 모집하지 않는 크루입니다.";
export const SIGNUP_CREW_NAME_RULE_TEXT = "크루 이름을 2자 이상 입력해 주세요.";
export const SIGNUP_REGION_RULE_TEXT = "활동 지역 시/도와 시/군/구를 선택해 주세요.";
export const SIGNUP_CREW_DESCRIPTION_RULE_TEXT = `크루 소개는 ${SIGNUP_CREW_DESCRIPTION_MAX}자 이내로 입력해 주세요.`;
export const SIGNUP_CREW_CODE_RULE_TEXT = "크루 코드는 영문·숫자 6~8자로 입력해 주세요.";

export const SIGNUP_BIRTH_INTL_REQUIRED_TEXT = "Please enter your date of birth (YYYY-MM-DD).";
export const SIGNUP_BIRTH_INTL_RULE_TEXT = "Enter a valid date of birth as YYYY-MM-DD.";
export const SIGNUP_REGION_INTL_RULE_TEXT = "Please select your activity region.";

const INTL_COUNTRY_NAMES: Record<"SG" | "MY" | "PH", string> = {
  SG: "Singapore",
  MY: "Malaysia",
  PH: "Philippines",
};

/** 해외 전화번호 로컬 숫자 규칙 — lib/i18n/countries.ts 의 규칙과 동일 */
const INTL_PHONE_DIAL: Record<"SG" | "MY" | "PH", string> = { SG: "65", MY: "60", PH: "63" };
const INTL_PHONE_LOCAL: Record<"SG" | "MY" | "PH", RegExp> = {
  SG: /^[89]\d{7}$/,
  MY: /^1\d{8,9}$/,
  PH: /^9\d{9}$/,
};

function signupCountry(value: string | undefined): SignupCountryCode {
  const v = String(value ?? "").trim().toUpperCase();
  if (v === "SG" || v === "MY" || v === "PH") return v;
  return "KR";
}

function intlLocalDigits(country: "SG" | "MY" | "PH", raw: string): string {
  const text = String(raw ?? "").trim();
  let d = text.replace(/\D/g, "");
  const dial = INTL_PHONE_DIAL[country];
  const localRe = INTL_PHONE_LOCAL[country];
  if (text.startsWith("+")) {
    if (d.startsWith(dial)) d = d.slice(dial.length);
  } else if (d.startsWith(dial) && !localRe.test(d)) {
    const rest = d.slice(dial.length);
    if (localRe.test(rest)) d = rest;
    else if (rest.startsWith("0") && localRe.test(rest.slice(1))) d = rest.slice(1);
  }
  if (d.startsWith("0")) d = d.slice(1);
  return d;
}

function isValidIntlPhone(country: "SG" | "MY" | "PH", raw: string): boolean {
  return INTL_PHONE_LOCAL[country].test(intlLocalDigits(country, raw));
}

function isValidIntlBirthDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? "").trim());
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const today = new Date();
  if (year < 1900 || year > today.getFullYear()) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day &&
    check.getTime() <= today.getTime()
  );
}

function isEmailLike(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function normalizePhone(value: string): string {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("82") && digits.length >= 11) digits = `0${digits.slice(2)}`;
  if (digits.length === 10 && digits.startsWith("10")) digits = `0${digits}`;
  return digits;
}

function isValidPhone(normalized: string): boolean {
  return /^0\d{8,10}$/.test(normalized);
}

function isValidBirthDate6(value: string): boolean {
  if (!/^\d{6}$/.test(value)) return false;
  const yy = Number(value.slice(0, 2));
  const mm = Number(value.slice(2, 4));
  const dd = Number(value.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return false;
  const check = new Date(2000 + yy, mm - 1, dd);
  return check.getMonth() === mm - 1 && check.getDate() === dd;
}

function isValidGenderDigit(value: string): boolean {
  return /^[1-4]$/.test(value);
}

function normalizeCrewCode(value: string): string {
  return String(value ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}

type ValidationMessages = {
  usernameRequired: string;
  usernameFormat: string;
  nameRequired: string;
  nameRule: string;
  passwordRequired: string;
  passwordRule: string;
  password2Required: string;
  password2Mismatch: string;
  birthRequiredKr: string;
  birthRuleKr: string;
  birthRequiredIntl: string;
  birthRuleIntl: string;
  genderRuleKr: string;
  phoneRequired: string;
  phoneRuleKr: string;
  phoneRuleIntl: (countryName: string) => string;
  emailRequired: string;
  emailFormat: string;
  emailSendFirst: string;
  emailCodeInput: string;
  emailCodeVerify: string;
  termsRequired: string;
  inviteCodeRequired: string;
  crewClosed: string;
  crewNameRequired: string;
  crewNameRule: string;
  regionRequiredKr: string;
  regionRequiredIntl: string;
  crewDescriptionRule: string;
  crewCodeRule: string;
};

const KR_MESSAGES: ValidationMessages = {
  usernameRequired: "아이디를 입력해 주세요.",
  usernameFormat: SIGNUP_USERNAME_FORMAT_TEXT,
  nameRequired: "이름을 입력해 주세요.",
  nameRule: SIGNUP_NAME_RULE_TEXT,
  passwordRequired: `비밀번호를 입력해 주세요. (${SIGNUP_PASSWORD_MIN}자 이상)`,
  passwordRule: SIGNUP_PASSWORD_RULE_TEXT,
  password2Required: "비밀번호를 한 번 더 입력해 주세요.",
  password2Mismatch: SIGNUP_PASSWORD_MISMATCH_TEXT,
  birthRequiredKr: "생년월일 앞 6자리(예: 900101)를 입력해 주세요.",
  birthRuleKr: SIGNUP_BIRTH_RULE_TEXT,
  birthRequiredIntl: SIGNUP_BIRTH_INTL_REQUIRED_TEXT,
  birthRuleIntl: SIGNUP_BIRTH_INTL_RULE_TEXT,
  genderRuleKr: SIGNUP_GENDER_RULE_TEXT,
  phoneRequired: "연락처를 입력해 주세요.",
  phoneRuleKr: SIGNUP_PHONE_RULE_TEXT,
  phoneRuleIntl: (countryName) => `Enter a valid ${countryName} mobile number.`,
  emailRequired: SIGNUP_EMAIL_REQUIRED_TEXT,
  emailFormat: SIGNUP_EMAIL_FORMAT_TEXT,
  emailSendFirst: SIGNUP_EMAIL_SEND_FIRST_TEXT,
  emailCodeInput: SIGNUP_EMAIL_CODE_INPUT_TEXT,
  emailCodeVerify: SIGNUP_EMAIL_CODE_VERIFY_TEXT,
  termsRequired: SIGNUP_TERMS_REQUIRED_TEXT,
  inviteCodeRequired: SIGNUP_INVITE_CODE_REQUIRED_TEXT,
  crewClosed: SIGNUP_CREW_CLOSED_TEXT,
  crewNameRequired: "크루 이름을 입력해 주세요.",
  crewNameRule: SIGNUP_CREW_NAME_RULE_TEXT,
  regionRequiredKr: SIGNUP_REGION_RULE_TEXT,
  regionRequiredIntl: SIGNUP_REGION_INTL_RULE_TEXT,
  crewDescriptionRule: SIGNUP_CREW_DESCRIPTION_RULE_TEXT,
  crewCodeRule: SIGNUP_CREW_CODE_RULE_TEXT,
};

const EN_MESSAGES: ValidationMessages = {
  usernameRequired: "Please enter a username.",
  usernameFormat: "Username must be 4+ characters (letters, numbers, ., _, -) or an email address.",
  nameRequired: "Please enter your name.",
  nameRule: "Name must be at least 2 characters.",
  passwordRequired: `Please enter a password (${SIGNUP_PASSWORD_MIN}+ characters).`,
  passwordRule: `Password must be at least ${SIGNUP_PASSWORD_MIN} characters.`,
  password2Required: "Please re-enter your password.",
  password2Mismatch: "Passwords do not match.",
  birthRequiredKr: "Please enter your date of birth.",
  birthRuleKr: "Enter a valid date of birth.",
  birthRequiredIntl: SIGNUP_BIRTH_INTL_REQUIRED_TEXT,
  birthRuleIntl: SIGNUP_BIRTH_INTL_RULE_TEXT,
  genderRuleKr: "Please select your gender.",
  phoneRequired: "Please enter your phone number.",
  phoneRuleKr: "Enter a valid phone number.",
  phoneRuleIntl: (countryName) => `Enter a valid ${countryName} mobile number.`,
  emailRequired: "Please enter your email address. (required · for password reset)",
  emailFormat: "Please check the email format.",
  emailSendFirst: "Please verify your email. Tap [Send code] to get a verification code.",
  emailCodeInput: "Enter the 6-digit code and tap [Verify].",
  emailCodeVerify: "Tap [Verify] to finish email verification.",
  termsRequired: "[Required] Please agree to the Terms of Service and Privacy Policy.",
  inviteCodeRequired: "Please enter the crew code.",
  crewClosed: "This crew is not accepting new members right now.",
  crewNameRequired: "Please enter a crew name.",
  crewNameRule: "Crew name must be at least 2 characters.",
  regionRequiredKr: "Please select your activity region.",
  regionRequiredIntl: SIGNUP_REGION_INTL_RULE_TEXT,
  crewDescriptionRule: `Crew intro must be ${SIGNUP_CREW_DESCRIPTION_MAX} characters or fewer.`,
  crewCodeRule: "Crew code must be 6–8 letters or numbers.",
};

/**
 * 회원가입 폼 전체 검증 — DOM 순서(위 → 아래)대로 모든 문제를 모아 돌려준다.
 *  · issues[0] === first → 가장 먼저 스크롤·포커스·강조할 항목
 *  · country 가 KR(기본)이면 기존 한국식 규칙·문구 그대로
 */
export function validateSignupForm(input: SignupValidationInput): SignupValidationResult {
  const issues: SignupFieldIssue[] = [];
  const push = (key: SignupFieldKey, targetId: string, message: string) => {
    issues.push({ key, targetId, message });
  };
  const country = signupCountry(input.country);
  const isIntl = country !== "KR";
  const M = isIntl ? EN_MESSAGES : KR_MESSAGES;

  // 1) 아이디
  const uname = input.username.trim().toLowerCase();
  if (!uname) push("username", "signup-username", M.usernameRequired);
  else if (uname.length < SIGNUP_USERNAME_MIN) push("username", "signup-username", M.usernameFormat);

  // 2) 이름
  const name = input.name.trim();
  if (!name) push("name", "signup-name", M.nameRequired);
  else if (name.length < 2) push("name", "signup-name", M.nameRule);

  // 3) 비밀번호
  if (!input.password) push("password", "signup-password", M.passwordRequired);
  else if (input.password.length < SIGNUP_PASSWORD_MIN) push("password", "signup-password", M.passwordRule);

  // 4) 비밀번호 확인
  if (!input.password2) push("password2", "signup-password2", M.password2Required);
  else if (input.password2 !== input.password) push("password2", "signup-password2", M.password2Mismatch);

  // 5) 생년월일 — KR: 앞 6자리(YYMMDD) · 해외: YYYY-MM-DD
  if (!isIntl) {
    if (!input.birth6) push("birth6", "signup-birth6", M.birthRequiredKr);
    else if (!isValidBirthDate6(input.birth6)) push("birth6", "signup-birth6", M.birthRuleKr);
  } else {
    const birthDate = String(input.birthDate ?? "").trim();
    if (!birthDate) push("birth6", "signup-birth6", M.birthRequiredIntl);
    else if (!isValidIntlBirthDate(birthDate)) push("birth6", "signup-birth6", M.birthRuleIntl);
  }

  // 6) 성별 — KR: 주민번호 뒷자리 1자리 필수 · 해외: 선택(버튼)이라 검증하지 않는다
  if (!isIntl && !isValidGenderDigit(input.genderDigit)) {
    push("gender", "signup-gender", M.genderRuleKr);
  }

  // 7) 연락처 — KR 기존 규칙 · 해외 국가별 로컬 번호 규칙
  if (!input.phone.trim()) push("phone", "signup-phone", M.phoneRequired);
  else if (!isIntl) {
    if (!isValidPhone(normalizePhone(input.phone))) push("phone", "signup-phone", M.phoneRuleKr);
  } else if (!isValidIntlPhone(country, input.phone)) {
    push("phone", "signup-phone", M.phoneRuleIntl(INTL_COUNTRY_NAMES[country]));
  }

  // 8) 이메일 + 이메일 인증
  const emailNorm = input.email.trim().toLowerCase();
  if (!emailNorm) {
    push("email", "signup-email", M.emailRequired);
  } else if (!isEmailLike(emailNorm)) {
    push("email", "signup-email", M.emailFormat);
  } else if (!input.emailVerified || input.verifiedEmail.trim().toLowerCase() !== emailNorm) {
    const sentForThisEmail = input.emailSent && input.sentEmail.trim().toLowerCase() === emailNorm;
    if (!sentForThisEmail) {
      push("emailVerify", "signup-email-send-btn", M.emailSendFirst);
    } else if (input.emailCode.replace(/[^0-9]/g, "").slice(0, 6).length < 6) {
      push("emailVerify", "signup-email-code", M.emailCodeInput);
    } else {
      push("emailVerify", "signup-email-code", M.emailCodeVerify);
    }
  }

  // 9) 가입 방식별 항목 — 이메일 아래 · 약관 위 (DOM 순서)
  if (input.mode === "join") {
    if (normalizeCrewCode(input.inviteCode).length < 4) {
      push("inviteCode", "signup-invite-code", M.inviteCodeRequired);
    } else if (input.lookupClosed) {
      push("inviteCode", "signup-invite-code", M.crewClosed);
    }
  } else if (input.mode === "create") {
    const crewName = input.crewName.trim();
    if (!crewName) push("crewName", "signup-crew-name", M.crewNameRequired);
    else if (crewName.length < 2) push("crewName", "signup-crew-name", M.crewNameRule);

    if (!input.region || !input.regionCity) {
      push("regionCity", "signup-crew-region-city", isIntl ? M.regionRequiredIntl : M.regionRequiredKr);
    }

    if (input.crewDescription.length > SIGNUP_CREW_DESCRIPTION_MAX) {
      push("crewDescription", "signup-crew-description", M.crewDescriptionRule);
    }

    const crewCode = normalizeCrewCode(input.crewCode);
    if (crewCode && (crewCode.length < 6 || crewCode.length > 8)) {
      push("crewCode", "signup-crew-code", M.crewCodeRule);
    }
  }

  // 10) 필수 약관 동의
  if (!input.agreeTerms) {
    push("terms", "signup-agree-terms", M.termsRequired);
  }

  if (issues.length === 0) return { ok: true, issues: [] };
  return { ok: false, issues, first: issues[0] };
}

/** 회원가입 버튼 바로 위 1줄 요약 안내 */
export function signupErrorSummary(count: number): string {
  if (count <= 1) return "확인되지 않은 항목이 있어요 · 위 표시된 칸을 확인해 주세요";
  return `확인되지 않은 항목 ${count}개가 있어요 · 위 표시된 칸을 확인해 주세요`;
}

/** 검증 입력 기본값 — 테스트에서 필요한 필드만 덮어쓰기 편하게 */
export function validSignupInput(overrides: Partial<SignupValidationInput> = {}): SignupValidationInput {
  return {
    mode: "solo",
    country: "KR",
    username: "runner01",
    password: "run1234",
    password2: "run1234",
    name: "홍길동",
    birth6: "900101",
    birthDate: "1990-01-01",
    genderDigit: "1",
    gender: "unspecified",
    phone: "010-1234-5678",
    email: "runner@example.com",
    emailSent: true,
    sentEmail: "runner@example.com",
    emailCode: "123456",
    emailVerified: true,
    verifiedEmail: "runner@example.com",
    agreeTerms: true,
    inviteCode: "",
    lookupClosed: false,
    crewName: "",
    region: "경기도",
    regionCity: "",
    crewDescription: "",
    crewCode: "",
    ...overrides,
  };
}
