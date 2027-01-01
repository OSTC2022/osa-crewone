/**
 * 크루원(CrewOne) 글로벌 국가/언어 설정 — 단일 순수 모듈 (React·DOM·Node 전용 import 없음)
 *
 *  · 지원 국가 4곳: KR(한국 · ko · Asia/Seoul) · SG(싱가포르 · en · Asia/Singapore)
 *                   MY(말레이시아 · en · Asia/Kuala_Lumpur) · PH(필리핀 · en · Asia/Manila)
 *  · 국가별 전화번호 규칙(로컬 자리수·E.164 정규화) · 생년월일/성별 · 지역 목록 · 주요 UI 라벨(ko/en)
 *  · 기존 한국(KR) 규칙은 100% 그대로 유지한다(회귀 0).
 *  · 단위 테스트(scripts/global-countries.test.mjs)가 node 타입 스트리핑으로 바로 import 한다 —
 *    다른 모듈을 import 하지 말고, 확장은 COUNTRIES 에 항목을 추가하는 방식으로 한다.
 */

export type CountryCode = "KR" | "SG" | "MY" | "PH";
export type CountryLocale = "ko" | "en";

/** 국가별 1:1 공유 메신저 — KR: 카카오톡 · SG/MY: WhatsApp(+Telegram) · PH: Messenger(+WhatsApp) */
export type ShareMessengerId = "kakao" | "whatsapp" | "telegram" | "messenger";
/** 국가별 간편 가입 순서 — social provider 또는 이메일 */
export type SignupProviderId = "kakao" | "google" | "email";
export type CountryMessengerConfig = {
  /** 주 메신저 — 공유 버튼이 쓰는 기본 채널 */
  primary: ShareMessengerId;
  /** 보조 메신저 — 공유 URL 헬퍼 지원 */
  secondary: ShareMessengerId[];
  /** 간편 가입 버튼 순서 (KR: 카카오 → 구글 → 이메일 · SG/MY/PH: 구글 → 이메일) */
  signupProviders: SignupProviderId[];
  /** 로그인 화면 한 줄 뱃지 (국가별 문구) */
  badge: string;
};
/** SG/MY/PH 선택적 성별 — DB 호환을 위해 male→'1', female→'2', 미선택→NULL 로 변환한다 */
export type IntlGender = "male" | "female" | "unspecified";

/** 국가 선택 쿠키 · localStorage 키 · 변경 알림 CustomEvent 이름 */
export const COUNTRY_COOKIE = "crewone_country";
export const COUNTRY_STORAGE_KEY = "crewone_country";
export const COUNTRY_CHANGE_EVENT = "crewone:country-change";
export const DEFAULT_COUNTRY: CountryCode = "KR";
/** 쿠키 없는 글로벌(영문) 첫 방문의 기본 국가 — KR 로 떨어지지 않게 한다 */
export const DEFAULT_GLOBAL_COUNTRY: CountryCode = "SG";
export const COUNTRY_SWITCHER_EVENT = "country-globe-switcher:select";
export const SUPPORTED_COUNTRY_CODES: CountryCode[] = ["KR", "SG", "MY", "PH"];

export type CountryConfig = {
  code: CountryCode;
  /** 현지 영문 이름 (드롭다운·영문 화면) */
  name: string;
  /** 한국어 이름 (한국어 화면) */
  nameKo: string;
  /** 국기 이모지 */
  flag: string;
  locale: CountryLocale;
  /** IANA 시간대 — 공유 캘린더·가입 payload 에 함께 전달 */
  timeZone: string;
  /** 국제전화 국가번호 (+82 · +65 · +60 · +63) */
  dialCode: string;
  /** 연락처 입력창 placeholder (로컬 형식) */
  phonePlaceholder: string;
  /** 연락처 예시 (로컬 형식) */
  phoneExample: string;
  /** 로컬 입력 최대 자리수 (트렁크 0 포함 입력 길이) */
  phoneMaxDigits: number;
  /** 정규화된 로컬 숫자(국가번호·트렁크 0 제외)가 유효한지 */
  validateLocalPhone(digits: string): boolean;
  /** 새 크루 개설 시 활동 지역 목록 — KR 은 기존 시/도 17개(lib/regions.ts)를 그대로 쓴다 */
  regions: string[];
  /** 생년월일 입력 형식 — KR: 주민번호 앞 6자리(YYMMDD) · 해외: YYYY-MM-DD */
  birthFormat: "yymmdd" | "yyyy-mm-dd";
  /** 주민번호 뒷자리 1자리(성별) 입력이 필수인지 — 해외는 선택적 성별 버튼 */
  genderDigitRequired: boolean;
  /** 국가별 1:1 공유 메신저 + 간편 가입 순서 + 로그인 뱃지 */
  messenger: CountryMessengerConfig;
};

export type CountryLabels = {
  countrySwitcherLabel: string;
  chooseCountry: string;

  loginTitle: string;
  signupTitle: string;
  loginSubtitle: string;
  signupSubtitle: string;
  kakaoHint: string;
  tabLogin: string;
  tabSignup: string;
  orText: string;

  providerKakao: string;
  providerGoogle: string;
  oauthStartKakao: string;
  oauthStartGoogle: string;
  oauthPreparing: (provider: string) => string;

  loginUsernameLabel: string;
  loginUsernamePlaceholder: string;
  loginPasswordLabel: string;
  loginPasswordPlaceholder: string;
  loginForgot: string;
  loginRemember: string;
  loginRememberDays: string;
  loginSubmit: string;
  loginBusy: string;
  loginEmptyError: string;
  noAccount: string;
  signupArrow: string;
  haveAccount: string;
  loginArrow: string;
  inviteBanner: (crewName: string | null) => string;
  inviteBannerClosedTag: string;

  modeSolo: string;
  modeJoin: string;
  modeCreate: string;

  usernameLabel: string;
  usernameHint: string;
  usernamePlaceholder: string;
  nameLabel: string;
  namePlaceholder: string;
  passwordLabel: string;
  passwordPlaceholder: string;
  password2Label: string;
  password2Placeholder: string;

  birthLabel: string;
  birthHintKr: string;
  birthHintIntl: string;
  birthPlaceholder: string;
  birthNoteKr: string;
  birthNoteIntl: string;
  genderDigitAria: string;
  genderDigitHint: string;
  genderTitle: string;
  genderMale: string;
  genderFemale: string;
  genderUnspecified: string;

  phoneLabel: string;
  phoneNoteKr: string;
  phoneNote: (dialCode: string, name: string) => string;

  emailLabel: string;
  emailHint: string;
  emailPlaceholder: string;
  emailCodePlaceholder: string;
  emailCodeAria: string;
  emailSend: string;
  emailResend: string;
  emailSending: string;
  emailCooldown: (seconds: number) => string;
  emailVerify: string;
  emailVerifying: string;
  emailVerified: string;
  emailNoteKr: string;
  emailNoteIntl: string;
  emailNoticeSent: string;
  emailNoticeVerified: string;
  emailTestCode: string;
  emailErrorInvalid: string;
  emailErrorNoEmail: string;
  emailErrorCodeLen: string;

  addressLabel: string;
  optional: string;
  addressPlaceholder: string;
  addressNoteKr: string;
  addressNoteIntl: string;

  pbTitle: string;
  pbNote: string;
  pbPlaceholder: string;
  pb5k: string;
  pb10k: string;
  pbHalf: string;
  pbFull: string;

  joinCodeLabel: string;
  joinCodePlaceholder: string;
  lookup: string;
  lookupBusy: string;
  lookupNote: string;
  lookupClosed: string;
  lookupClosedNotice: string;
  teamLabel: string;
  teamUnassigned: string;

  crewNameLabel: string;
  crewNamePlaceholder: string;
  crewCodeLabel: string;
  crewCodeOptional: string;
  crewCodePlaceholder: string;
  crewCodeNote: string;
  crewRegionLabel: string;
  crewRegionHintKr: string;
  crewRegionHintIntl: (countryName: string) => string;
  crewRegionStep1Kr: string;
  crewRegionStep2Kr: string;
  crewRegionRegion: string;
  crewRegionStep3: string;
  crewRegionSelectPlaceholder: string;
  crewRegionNoteKr: string;
  crewRegionNoteIntl: string;
  crewMainSpotPlaceholder: string;
  crewDescriptionLabel: string;
  crewDescriptionOptional: string;
  crewDescriptionPlaceholder: string;
  crewColor: string;
  crewCreateNoticeKr: string;
  crewCreateNoticeIntl: string;
  soloNoticeKr: string;
  soloNoticeIntl: string;

  termsRequiredTag: string;
  termsLinkTerms: string;
  termsLinkPrivacy: string;
  termsTailKr: string;
  termsTailIntl: string;

  submitSolo: string;
  submitJoin: string;
  submitJoinLookup: (crewName: string) => string;
  submitCreate: string;
  submitClosed: string;
  submitBusy: string;
  footerNoteKr: string;
  footerNoteIntl: string;
  errorSummary: (count: number) => string;
};

const KR_LOCAL_RE = /^0\d{8,10}$/;
const SG_LOCAL_RE = /^[89]\d{7}$/;
const MY_LOCAL_RE = /^1\d{8,9}$/;
const PH_LOCAL_RE = /^9\d{9}$/;

/** 국가별 정의 — 새 국가를 추가하려면 이 목록(+라벨)에 항목을 더한다 */
export const COUNTRIES: Record<CountryCode, CountryConfig> = {
  KR: {
    code: "KR",
    name: "South Korea",
    nameKo: "한국",
    flag: "🇰🇷",
    locale: "ko",
    timeZone: "Asia/Seoul",
    dialCode: "+82",
    phonePlaceholder: "010-1234-5678",
    phoneExample: "010-1234-5678",
    phoneMaxDigits: 11,
    validateLocalPhone: (digits) => KR_LOCAL_RE.test(digits),
    regions: [],
    birthFormat: "yymmdd",
    genderDigitRequired: true,
    messenger: {
      primary: "kakao",
      secondary: [],
      signupProviders: ["kakao", "google", "email"],
      badge: "카카오톡 공유 지원",
    },
  },
  SG: {
    code: "SG",
    name: "Singapore",
    nameKo: "싱가포르",
    flag: "🇸🇬",
    locale: "en",
    timeZone: "Asia/Singapore",
    dialCode: "+65",
    phonePlaceholder: "9123 4567",
    phoneExample: "9123 4567",
    phoneMaxDigits: 8,
    validateLocalPhone: (digits) => SG_LOCAL_RE.test(digits),
    regions: ["Central", "East", "West", "North", "North-East"],
    birthFormat: "yyyy-mm-dd",
    genderDigitRequired: false,
    messenger: {
      primary: "whatsapp",
      secondary: ["telegram"],
      signupProviders: ["google", "email"],
      badge: "Built for WhatsApp groups",
    },
  },
  MY: {
    code: "MY",
    name: "Malaysia",
    nameKo: "말레이시아",
    flag: "🇲🇾",
    locale: "en",
    timeZone: "Asia/Kuala_Lumpur",
    dialCode: "+60",
    phonePlaceholder: "12-3456 7890",
    phoneExample: "12-3456 7890",
    // 트렁크 0 포함 11자리(011-2345 6789)까지 허용 — 마지막 자리가 잘리지 않게 한다
    phoneMaxDigits: 11,
    validateLocalPhone: (digits) => MY_LOCAL_RE.test(digits),
    regions: [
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
    ],
    birthFormat: "yyyy-mm-dd",
    genderDigitRequired: false,
    messenger: {
      primary: "whatsapp",
      secondary: ["telegram"],
      signupProviders: ["google", "email"],
      badge: "Built for WhatsApp groups",
    },
  },
  PH: {
    code: "PH",
    name: "Philippines",
    nameKo: "필리핀",
    flag: "🇵🇭",
    locale: "en",
    timeZone: "Asia/Manila",
    dialCode: "+63",
    phonePlaceholder: "917 123 4567",
    phoneExample: "917 123 4567",
    phoneMaxDigits: 11,
    validateLocalPhone: (digits) => PH_LOCAL_RE.test(digits),
    regions: [
      "Metro Manila",
      "Cebu",
      "Davao",
      "Calabarzon",
      "Central Luzon",
      "Iloilo",
      "Pampanga",
      "Other",
    ],
    birthFormat: "yyyy-mm-dd",
    genderDigitRequired: false,
    messenger: {
      primary: "messenger",
      secondary: ["whatsapp"],
      signupProviders: ["google", "email"],
      badge: "Built for Messenger groups",
    },
  },
};

export const COUNTRY_LIST: CountryConfig[] = SUPPORTED_COUNTRY_CODES.map((code) => COUNTRIES[code]);

// ── 국가별 1:1 메신저 공유 · 간편 가입 순서 ─────────────────────────────────

/** 해당 국가의 주 공유 메신저 (KR 카카오톡 · SG/MY WhatsApp · PH Messenger) */
export function getPrimaryMessenger(code: CountryCode | string | null | undefined): ShareMessengerId {
  return getCountry(code).messenger.primary;
}

/** 해당 국가의 보조 메신저 목록 */
export function getSecondaryMessengers(code: CountryCode | string | null | undefined): ShareMessengerId[] {
  return [...getCountry(code).messenger.secondary];
}

/** 해당 국가의 간편 가입 버튼 순서 (KR: kakao·google·email / SG·MY·PH: google·email) */
export function getSignupProviders(code: CountryCode | string | null | undefined): SignupProviderId[] {
  return [...getCountry(code).messenger.signupProviders];
}

export type MessengerShareInput = {
  /** 1탭 링크 (공개 캘린더 딥링크) */
  url: string;
  /** 공유 문구 한 덩어리 — 비면 url 로 대체 */
  text: string;
};

/**
 * 메신저별 공유 URL — 메신저 앱/웹으로 문구·링크를 넘긴다.
 *  · whatsapp  → https://wa.me/?text={문구} (문구에 링크가 이미 들어 있다)
 *  · telegram  → https://t.me/share/url?url={링크}&text={문구}
 *  · messenger → https://www.facebook.com/sharer/sharer.php?u={링크} (Web Share 미지원 시 폴백)
 *  · kakao     → null (문구를 복사해 카톡방에 붙여 넣는 방식 — 별도 URL 없음)
 */
export function buildMessengerShareUrl(
  messenger: ShareMessengerId | string | null | undefined,
  input: MessengerShareInput,
): string | null {
  const url = String(input?.url ?? "").trim();
  const text = String(input?.text ?? "");
  switch (messenger) {
    case "whatsapp":
      return `https://wa.me/?text=${encodeURIComponent(text || url)}`;
    case "telegram":
      return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
    case "messenger":
      return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url || text)}`;
    default:
      return null;
  }
}

/** 국가 기준 주 메신저 공유 URL (kakao 는 null) */
export function buildCountryShareUrl(
  code: CountryCode | string | null | undefined,
  input: MessengerShareInput,
): string | null {
  return buildMessengerShareUrl(getPrimaryMessenger(code), input);
}

/** 문자열/쿠키 값 → 지원 국가 코드 (모르면 KR) */
export function normalizeCountryCode(value: string | null | undefined): CountryCode {
  const upper = String(value ?? "").trim().toUpperCase();
  if (upper === "SG" || upper === "MY" || upper === "PH" || upper === "KR") return upper;
  return DEFAULT_COUNTRY;
}

export function isCountryCode(value: unknown): value is CountryCode {
  return value === "KR" || value === "SG" || value === "MY" || value === "PH";
}

/**
 * 소셜 신규 가입(oauth/complete)에 저장할 국가 결정
 *  · body.country 가 지원 국가(KR·SG·MY·PH)면 그 값을 우선(검증된 값만)
 *  · 없거나 알 수 없으면 쿠키(crewone_country) → 그래도 없으면 KR
 */
export function resolveSignupCountry(bodyCountry: unknown, cookieCountry: string | null | undefined): CountryCode {
  const fromBody = typeof bodyCountry === "string" ? bodyCountry.trim().toUpperCase() : "";
  if (isCountryCode(fromBody)) return fromBody;
  return normalizeCountryCode(cookieCountry);
}

/** 국가 코드 → crew_members.country · time_zone 에 저장할 값 (KR → KR / Asia/Seoul) */
export function signupCountryMeta(country: CountryCode | string | null | undefined): {
  country: CountryCode;
  timeZone: string;
} {
  const cfg = getCountry(country);
  return { country: cfg.code, timeZone: cfg.timeZone };
}

/**
 * 🌍 화면 언어 결정 — 한국(KR)은 한국어(ko), 그 외 글로벌(SG·MY·PH)은 English(en).
 *  · 모르는 값·빈 값은 KR 로 정규화되므로 한국어로 안전하게 떨어진다(기존 화면 100% 유지).
 */
export function getLocaleFromCountry(country: CountryCode | string | null | undefined): CountryLocale {
  return getCountry(country).code === "KR" ? "ko" : "en";
}

/** 쿠키 값(crewone_country) → Locale */
export function getLocaleFromCountryCookie(value: string | null | undefined): CountryLocale {
  return getLocaleFromCountry(normalizeCountryCode(value));
}

export function getCountry(code: CountryCode | string | null | undefined): CountryConfig {
  return COUNTRIES[normalizeCountryCode(code)];
}

/** 쿠키 헤더 문자열에서 crewone_country 값을 읽는다 (서버·미들웨어 공용) */
export function parseCountryCookie(cookieHeader: string | null | undefined): CountryCode {
  if (!cookieHeader) return DEFAULT_COUNTRY;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    if (key !== COUNTRY_COOKIE) continue;
    const raw = decodeURIComponent(part.slice(eq + 1).trim());
    return normalizeCountryCode(raw);
  }
  return DEFAULT_COUNTRY;
}

// ── 🇰🇷 한국 / 🌏 Global 2분류 스위처 ────────────────────────────────────────
//  · 상단 지구본 스위처 · /account 언어 설정은 「한국(KO)」와 「Global(EN)」딱 2개만 보여 준다.
//    나라가 늘어도 메뉴가 늘지 않는다.
//  · 내부적으로는 기존 국가 코드(KR·SG·MY·PH)를 그대로 쓴다 — DB country·time_zone,
//    ?country= 딥링크, 대회 일정 국가 칩(All·KR·PH·SG·MY), 국가별 메신저·전화번호 분기 무손상.
//  · 하위 호환: 쿠키/딥링크가 PH·SG·MY 면 모두 Global(EN) 선택으로 표시된다.

export type SwitcherRegion = "KR" | "GLOBAL";
export const SWITCHER_REGIONS: SwitcherRegion[] = ["KR", "GLOBAL"];

export type SwitcherRegionMeta = {
  region: SwitcherRegion;
  /** 국기(한국) · 지구본(Global) 이모지 */
  flag: string;
  /** 한국어 화면 이름 (한국 · Global) */
  labelKo: string;
  /** 영문 화면 이름 (Korea · Global) */
  labelEn: string;
  /** 언어 코드 뱃지 (KO · EN) */
  badge: "KO" | "EN";
  /** 보조 설명 (한국어 화면) */
  subKo: string;
  /** 보조 설명 (영문 화면) */
  subEn: string;
  /** 이 선택이 실제로 저장하는 국가 코드 — Global 은 안전한 영문 기본값(SG) */
  code: CountryCode;
};

/** 2분류 정의 — 순서(한국 → Global)·문구·뱃지의 단일 출처 */
export const SWITCHER_REGION_META: Record<SwitcherRegion, SwitcherRegionMeta> = {
  KR: {
    region: "KR",
    flag: "🇰🇷",
    labelKo: "한국",
    labelEn: "Korea",
    badge: "KO",
    subKo: "한국어 · Asia/Seoul",
    subEn: "Korean · Asia/Seoul",
    code: "KR",
  },
  GLOBAL: {
    region: "GLOBAL",
    flag: "🌏",
    labelKo: "Global",
    labelEn: "Global",
    badge: "EN",
    subKo: "English",
    subEn: "English",
    code: DEFAULT_GLOBAL_COUNTRY,
  },
};

export const SWITCHER_REGION_LIST: SwitcherRegionMeta[] = SWITCHER_REGIONS.map(
  (region) => SWITCHER_REGION_META[region],
);

/** 스위처 문구 (ko / en) */
export const SWITCHER_COPY: Record<CountryLocale, { title: string; choose: string }> = {
  ko: { title: "언어 선택", choose: "언어 선택" },
  en: { title: "Choose language", choose: "Choose language" },
};

/** 현재 화면 언어에 맞는 2분류 이름 (ko → 한국 / en → Korea) */
export function switcherRegionLabel(region: SwitcherRegion, locale: CountryLocale | string | null | undefined): string {
  const meta = SWITCHER_REGION_META[region];
  return locale === "en" ? meta.labelEn : meta.labelKo;
}

/** 현재 화면 언어에 맞는 2분류 보조 설명 */
export function switcherRegionSub(region: SwitcherRegion, locale: CountryLocale | string | null | undefined): string {
  const meta = SWITCHER_REGION_META[region];
  return locale === "en" ? meta.subEn : meta.subKo;
}

/** 국가 코드 → 2분류 (KR 만 한국, SG·MY·PH·모르는 값은 Global 로 묶는다) */
export function getSwitcherRegion(code: CountryCode | string | null | undefined): SwitcherRegion {
  return normalizeCountryCode(code) === "KR" ? "KR" : "GLOBAL";
}

/** 하위 호환 — PH·SG·MY 쿠키/딥링크는 모두 Global(EN) 선택으로 보인다 */
export function isGlobalSwitcherRegion(code: CountryCode | string | null | undefined): boolean {
  return getSwitcherRegion(code) === "GLOBAL";
}

/**
 * 2분류 선택 → 실제 저장할 국가 코드(country 쿠키 · DB country 컬럼)
 *  · 한국  → KR
 *  · Global → 이미 해외 국가 쿠키(PH·SG·MY)가 있으면 그 값을 그대로 유지하고,
 *             한국(또는 값 없음)에서 Global 로 바꾸면 안전한 영문 기본값(SG)을 쓴다.
 */
export function resolveSwitcherCountry(
  region: SwitcherRegion | string | null | undefined,
  current?: CountryCode | string | null | undefined,
): CountryCode {
  if (String(region ?? "").trim().toUpperCase() === "KR") return "KR";
  const cur = normalizeCountryCode(current);
  return cur === "KR" ? DEFAULT_GLOBAL_COUNTRY : cur;
}

// ── 전화번호 ──────────────────────────────────────────────────────────────

/**
 * 입력값(로컬 표시 형식 · 0으로 시작하는 트렁크 번호 · 국가번호 포함)을
 * 국가번호·트렁크 0을 뺀 로컬 숫자로 정규화한다.
 *  · KR: 기존 normalizePhone 과 동일한 레거시 규칙(01012345678)
 *  · SG/MY/PH: +65/+60/+63 과 0 접두를 떼어낸 로컬 숫자
 */
export function localPhoneDigits(code: CountryCode | string, raw: string | null | undefined): string {
  const country = getCountry(code);
  const text = String(raw ?? "").trim();
  let digits = text.replace(/\D/g, "");
  if (country.code === "KR") {
    if (digits.startsWith("82") && digits.length >= 11) digits = `0${digits.slice(2)}`;
    if (digits.length === 10 && digits.startsWith("10")) digits = `0${digits}`;
    return digits;
  }
  const dial = country.dialCode.slice(1); // "65" · "60" · "63"
  const isValid = country.validateLocalPhone;
  if (text.startsWith("+")) {
    if (digits.startsWith(dial)) digits = digits.slice(dial.length);
  } else if (digits.startsWith(dial) && !isValid(digits)) {
    const rest = digits.slice(dial.length);
    if (isValid(rest)) digits = rest;
    else if (rest.startsWith("0") && isValid(rest.slice(1))) digits = rest.slice(1);
  }
  if (digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

/** 로컬 숫자(정규화 후)가 해당 국가 규칙에 맞는지 */
export function validateLocalPhone(code: CountryCode | string, digits: string): boolean {
  return getCountry(code).validateLocalPhone(String(digits ?? "").replace(/\D/g, ""));
}

/** 입력 원문이 해당 국가의 유효한 전화번호인지 */
export function isValidPhoneForCountry(code: CountryCode | string, raw: string | null | undefined): boolean {
  const country = getCountry(code);
  return country.validateLocalPhone(localPhoneDigits(country.code, raw));
}

/**
 * 저장용 전화번호 정규화
 *  · KR: 기존과 동일한 숫자 형식 (예: 01012345678) — 100% 호환
 *  · SG/MY/PH: E.164 형식 (예: +6591234567 · +60123456789 · +639171234567)
 */
export function normalizePhoneForCountry(code: CountryCode | string, raw: string | null | undefined): string {
  const country = getCountry(code);
  if (country.code === "KR") return localPhoneDigits("KR", raw);
  const local = localPhoneDigits(country.code, raw);
  if (!local) return "";
  return `${country.dialCode}${local}`;
}

/**
 * 입력값에서 국제번호 접두(+65/+60/+63 · 65/60/63)를 떼어낸 로컬 숫자 —
 *  · 최대 자리수로 자르기 전에 먼저 처리해야 붙여넣은 국제번호가 잘리지 않는다.
 *  · + 없이 국가번호만 붙여넣은 경우(예: 6591234567)는 국가번호를 뗀 나머지가 유효한 로컬 번호일 때만 뗀다.
 *  · 한 글자씩 타이핑할 때는 첫 "+"가 입력창에서 즉시 사라져 이후 "639…" 처럼 국가번호가 그대로 남는다.
 *    SG(65…)·MY(60…)·PH(63…) 의 현지 번호는 국가번호로 시작할 수 없으므로(0·1·8·9 로 시작),
 *    국가번호로 시작하는데 그 자체로는 로컬 번호가 될 수 없는 입력이면 타이핑 중에도 바로 뗀다.
 *    (예: PH "+639171234567" 타이핑 — "63" 을 뗀 "917 123 4567" 이 끝까지 채워진다)
 */
function stripDialPrefixForInput(country: CountryConfig, raw: string): string {
  const text = raw.trim();
  const digits = text.replace(/\D/g, "");
  if (country.code === "KR") return digits;
  const dial = country.dialCode.slice(1); // "65" · "60" · "63"
  if (!digits.startsWith(dial)) return digits;
  const isValid = country.validateLocalPhone;
  const isLocal = (value: string) => isValid(value) || (value.startsWith("0") && isValid(value.slice(1)));
  const rest = digits.slice(dial.length);
  // + 로 시작한 명시적 국제번호 · 나머지가 유효한 로컬 번호 · 로컬 최대 자리수를 넘긴 입력(타이핑 중 국가번호 포함)
  // · 또는 국가번호로 시작하지만 그 자체로는 로컬 번호가 될 수 없는 입력(타이핑 중 "+" 가 사라진 국제번호)
  if (text.startsWith("+") || isLocal(rest) || digits.length > country.phoneMaxDigits || !isLocal(digits)) return rest;
  return digits;
}

/** 연락처 입력창 표시용 포맷터 — 숫자만 입력해도 국가별 형식으로 하이픈·공백을 넣는다 */
export function formatLocalPhoneInput(code: CountryCode | string, raw: string | null | undefined): string {
  const country = getCountry(code);
  const max = country.phoneMaxDigits;
  if (country.code === "KR") {
    // KR 은 components/phone-input.tsx 의 formatPhoneInput 이 담당한다
    return String(raw ?? "").replace(/\D/g, "").slice(0, max);
  }
  const d = stripDialPrefixForInput(country, String(raw ?? "")).slice(0, max);
  if (!d) return "";
  const group = (sizes: number[]) => {
    const parts: string[] = [];
    let idx = 0;
    for (const size of sizes) {
      if (idx >= d.length) break;
      parts.push(d.slice(idx, idx + size));
      idx += size;
    }
    return parts.join(" ");
  };
  if (country.code === "SG") {
    return [d.slice(0, 4), d.slice(4, 8)].filter(Boolean).join(" ");
  }
  if (country.code === "MY") {
    // 011-2345 6789 (트렁크 0 포함 11자리) · 012-345 6789 (10자리) · 12-3456 7890 (0 없음)
    if (d.startsWith("0")) {
      const [a, b, c] = d.length > 10
        ? [d.slice(0, 3), d.slice(3, 7), d.slice(7, 11)]
        : [d.slice(0, 3), d.slice(3, 6), d.slice(6, 10)];
      if (!b) return a;
      return `${a}-${b}${c ? ` ${c}` : ""}`;
    }
    const [a, b, c] = [d.slice(0, 2), d.slice(2, 6), d.slice(6, 10)];
    if (!b) return a;
    return `${a}-${b}${c ? ` ${c}` : ""}`;
  }
  // PH — 0으로 시작하면 4-3-4 (0917 123 4567), 아니면 3-3-4 (917 123 4567)
  if (d.startsWith("0")) return group([4, 3, 4]);
  return group([3, 3, 4]);
}

// ── 생년월일 · 성별 ───────────────────────────────────────────────────────

/** KR 기존 규칙 — 생년월일 앞 6자리(YYMMDD) 실제 달력 날짜 */
export function isValidKrBirthDate6(value: string): boolean {
  if (!/^\d{6}$/.test(value)) return false;
  const yy = Number(value.slice(0, 2));
  const mm = Number(value.slice(2, 4));
  const dd = Number(value.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return false;
  const check = new Date(2000 + yy, mm - 1, dd);
  return check.getMonth() === mm - 1 && check.getDate() === dd;
}

/** YYYY-MM-DD 생년월일 검증 — 실제 달력 날짜 · 1900년 이후 ~ 오늘 이전 */
export function isValidYmdBirthDate(value: string, now: Date = new Date()): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const maxYear = now.getFullYear();
  if (year < 1900 || year > maxYear) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return false;
  return check.getTime() <= now.getTime();
}

/** 국가 형식에 맞는 생년월일인지 (KR: YYMMDD 6자리 · 해외: YYYY-MM-DD) */
export function isValidBirthDateForCountry(
  code: CountryCode | string,
  value: string,
  now: Date = new Date(),
): boolean {
  const country = getCountry(code);
  if (country.code === "KR") return isValidKrBirthDate6(String(value ?? ""));
  return isValidYmdBirthDate(value, now);
}

/** 생년월일 입력 자동 포맷 — 숫자만 입력해도 YYYY-MM-DD 로 하이픈이 들어간다 */
export function formatBirthDateInput(raw: string | null | undefined): string {
  const d = String(raw ?? "").replace(/\D/g, "").slice(0, 8);
  if (d.length <= 4) return d;
  if (d.length <= 6) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
}

/** DB(crew_members.birth_date6 · '^[0-9]{6}$' 제약) 호환 변환 */
export function toLegacyBirthDate6(code: CountryCode | string, value: string): string {
  const country = getCountry(code);
  if (country.code === "KR") return String(value ?? "").replace(/\D/g, "").slice(0, 6);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
  if (!m) return "";
  return `${m[1].slice(2)}${m[2]}${m[3]}`;
}

/** 선택적 성별 → DB gender_digit 호환값 ('1' 남성 · '2' 여성 · null 선택 안 함) */
export function genderToLegacyDigit(gender: string | null | undefined): "1" | "2" | null {
  const g = String(gender ?? "").trim().toLowerCase();
  if (g === "male" || g === "m" || g === "1") return "1";
  if (g === "female" || g === "f" || g === "2") return "2";
  return null;
}

export function normalizeIntlGender(value: unknown): IntlGender {
  const g = String(value ?? "").trim().toLowerCase();
  if (g === "male" || g === "female") return g;
  return "unspecified";
}

export type GenderOption = { value: IntlGender; label: string };

export function genderOptionsForCountry(code: CountryCode | string, labels: CountryLabels): GenderOption[] {
  if (getCountry(code).genderDigitRequired) return [];
  return [
    { value: "male", label: labels.genderMale },
    { value: "female", label: labels.genderFemale },
    { value: "unspecified", label: labels.genderUnspecified },
  ];
}

// ── 지역 ─────────────────────────────────────────────────────────────────

/** 해외 지역 목록 검증 — KR 은 기존 lib/regions.ts 의 시/도·시/군/구 검증을 쓴다 */
export function isValidRegionForCountry(code: CountryCode | string, region: string | null | undefined): boolean {
  const country = getCountry(code);
  if (country.code === "KR") return false;
  return country.regions.includes(String(region ?? ""));
}

// ── 시간대 ───────────────────────────────────────────────────────────────

/** 특정 IANA 시간대 기준 YYYY-MM-DD 날짜 키 (공유 캘린더 UTC+8 대응 기반) */
export function todayDateKeyInTimeZone(timeZone: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  }
}

/** 국가 시간대 기준 오늘 날짜 키 (쿠키 값이 없거나 KR 이면 Asia/Seoul 그대로) */
export function todayDateKeyForCountry(code: CountryCode | string | null | undefined, now: Date = new Date()): string {
  const country = getCountry(code);
  return todayDateKeyInTimeZone(country.timeZone, now);
}

// ── 라벨 (ko / en) ────────────────────────────────────────────────────────

const KR_LABELS: CountryLabels = {
  countrySwitcherLabel: "국가 선택",
  chooseCountry: "국가 선택",

  loginTitle: "크루원 로그인",
  signupTitle: "크루원 회원가입",
  loginSubtitle: "아이디와 비밀번호로 내 크루원에 들어가세요.",
  signupSubtitle: "계정을 만들고 크루에 합류하거나 새 크루를 개설하세요.",
  kakaoHint: "카톡에서 여셨다면 오른쪽 위 ⋮ → 브라우저에서 열기 후 로그인해 주세요.",
  tabLogin: "로그인",
  tabSignup: "회원가입",
  orText: "또는",

  providerKakao: "카카오",
  providerGoogle: "구글",
  oauthStartKakao: "카카오로 시작하기",
  oauthStartGoogle: "구글로 시작하기",
  oauthPreparing: (provider) => `${provider} 키 연결 준비 중이에요. 지금은 이메일로 가입할 수 있어요.`,

  loginUsernameLabel: "아이디 (또는 이메일)",
  loginUsernamePlaceholder: "아이디 또는 이메일",
  loginPasswordLabel: "비밀번호",
  loginPasswordPlaceholder: "비밀번호",
  loginForgot: "비밀번호를 잊으셨나요?",
  loginRemember: "로그인 상태 유지",
  loginRememberDays: "(60일)",
  loginSubmit: "로그인",
  loginBusy: "로그인 중…",
  loginEmptyError: "아이디와 비밀번호를 입력해 주세요.",
  noAccount: "아직 계정이 없나요?",
  signupArrow: "회원가입 →",
  haveAccount: "이미 계정이 있나요?",
  loginArrow: "로그인 →",
  inviteBanner: (crewName) =>
    crewName
      ? `${crewName} 초대 링크로 들어왔어요. 계정이 없으면 [회원가입] 탭에서 코드가 미리 채워진 채로 가입할 수 있습니다.`
      : "크루 초대 링크로 들어왔어요. 계정이 없으면 [회원가입] 탭에서 코드가 미리 채워진 채로 가입할 수 있습니다.",
  inviteBannerClosedTag: "모집 마감",

  modeSolo: "크루 없이 시작",
  modeJoin: "코드로 가입 신청",
  modeCreate: "새 크루 개설",

  usernameLabel: "아이디",
  usernameHint: "(이메일 가능)",
  usernamePlaceholder: "영문·숫자 4자 이상",
  nameLabel: "이름",
  namePlaceholder: "예) 홍길동",
  passwordLabel: "비밀번호",
  passwordPlaceholder: "6자 이상",
  password2Label: "비밀번호 확인",
  password2Placeholder: "다시 입력",

  birthLabel: "생년월일",
  birthHintKr: "(앞 6자리 - 뒷자리 1자리 성별)",
  birthHintIntl: "(YYYY-MM-DD)",
  birthPlaceholder: "900101",
  birthNoteKr: "숫자만 입력하면 6자리 입력 시 뒷자리 칸으로 자동 이동합니다.",
  birthNoteIntl: "Enter your date of birth as YYYY-MM-DD.",
  genderDigitAria: "주민등록번호 뒷자리 1자리 (성별)",
  genderDigitHint: "1·3 남성 · 2·4 여성",
  genderTitle: "성별 (선택)",
  genderMale: "남성",
  genderFemale: "여성",
  genderUnspecified: "선택 안 함",

  phoneLabel: "연락처",
  phoneNoteKr: "숫자만 입력해도 010-0000-0000 형식으로 자동 변환됩니다.",
  phoneNote: (dialCode) => `현지 번호만 입력하면 자동으로 ${dialCode} 국가번호와 함께 저장됩니다.`,

  emailLabel: "이메일",
  emailHint: "(필수 · 비밀번호 찾기용)",
  emailPlaceholder: "예) runner@example.com",
  emailCodePlaceholder: "6자리 인증번호",
  emailCodeAria: "이메일 인증번호 6자리",
  emailSend: "인증번호 발송",
  emailResend: "재발송",
  emailSending: "발송 중…",
  emailCooldown: (seconds) => `${seconds}초 후 재발송`,
  emailVerify: "인증 확인",
  emailVerifying: "확인 중…",
  emailVerified: "✓ 이메일 인증이 완료되었습니다.",
  emailNoteKr: "비밀번호를 잊었을 때 재설정 안내를 받을 이메일이에요. (필수)",
  emailNoteIntl: "We'll use this email for password reset and important account notices. (required)",
  emailNoticeSent: "인증번호를 보냈습니다. 10분 안에 입력해 주세요.",
  emailNoticeVerified: "이메일 인증이 완료되었습니다.",
  emailTestCode: "테스트 인증번호:",
  emailErrorInvalid: "올바른 이메일 주소를 입력해 주세요.",
  emailErrorNoEmail: "이메일을 먼저 입력해 주세요.",
  emailErrorCodeLen: "6자리 인증번호를 입력해 주세요.",

  addressLabel: "주소",
  optional: "(선택)",
  addressPlaceholder: "예) 서울특별시 송파구 올림픽로 123",
  addressNoteKr: "경품 이벤트 당첨 안내·대회 관련 안내 등에 활용됩니다. (본인에게만 보이며 다른 크루원에게 공개되지 않아요)",
  addressNoteIntl: "Used only for prize and race notices. Never shown to other members.",

  pbTitle: "개인 PB",
  pbNote: "(선택 · 나중에 [내 기록]에서 바꿀 수 있어요)",
  pbPlaceholder: "예) 19:30",
  pb5k: "PB 5K",
  pb10k: "PB 10K",
  pbHalf: "PB 하프",
  pbFull: "PB 풀코스",

  joinCodeLabel: "크루 코드",
  joinCodePlaceholder: "크루장에게 받은 코드",
  lookup: "크루 확인",
  lookupBusy: "확인 중…",
  lookupNote: "크루 코드로 가입 신청하면 크루장·운영진의 승인 후 정식 크루원이 됩니다. (승인 전까지는 승인 대기)",
  lookupClosed: "모집 마감",
  lookupClosedNotice: "현재 신규 크루원을 모집하지 않는 크루입니다.",
  teamLabel: "팀 선택 (나중에 크루장이 바꿀 수 있어요)",
  teamUnassigned: "미배정",

  crewNameLabel: "크루 명",
  crewNamePlaceholder: "예) 새벽 러닝클럽",
  crewCodeLabel: "크루 코드",
  crewCodeOptional: "(선택 · 영문·숫자 6~8자, 비우면 자동 발급)",
  crewCodePlaceholder: "예) RUNNING",
  crewCodeNote: "대문자로 자동 변환되고 특수문자·한글은 입력되지 않아요. 비워 두면 무작위 6자리가 자동 발급됩니다.",
  crewRegionLabel: "활동 지역",
  crewRegionHintKr: "(시/도 → 시/군/구 → 메인 활동 장소)",
  crewRegionHintIntl: (countryName) => `(${countryName} region → main meeting spot)`,
  crewRegionStep1Kr: "1단계 · 시/도",
  crewRegionStep2Kr: "2단계 · 시/군/구",
  crewRegionRegion: "지역",
  crewRegionStep3: "3단계 · 메인 활동 장소",
  crewRegionSelectPlaceholder: "선택해 주세요",
  crewRegionNoteKr: "메인 활동 장소는 비워 두면 공백으로 저장됩니다.",
  crewRegionNoteIntl: "Main meeting spot is optional.",
  crewMainSpotPlaceholder: "예) 종합운동장",
  crewDescriptionLabel: "크루 소개",
  crewDescriptionOptional: "(선택 · 50자 이내)",
  crewDescriptionPlaceholder: "예) 매주 한강을 달리는 아침 러닝 크루입니다.",
  crewColor: "대표 색상",
  crewCreateNoticeKr:
    "베타 테스트 기간에는 새 크루가 개설 즉시 정식 승인됩니다. 크루 코드로 가입 신청한 크루원만 크루장·운영진의 승인 후 입장해요. 크루 코드는 영문·숫자 6~8자로 직접 정하거나, 비워 두면 자동으로 무작위 발급됩니다. 크루 코드는 크루 안에서만 확인할 수 있어요.",
  crewCreateNoticeIntl:
    "During beta, new crews are approved instantly. Members who join with your crew code are approved by a crew admin. Crew codes are 6–8 letters or numbers — leave it empty and we'll generate one for you.",
  soloNoticeKr:
    "크루 코드가 없어도 바로 가입할 수 있어요. 가입 후 홈·광장에서 전국 크루를 검색하고 가입 신청하거나, 필요한 때 새 크루를 개설하면 됩니다.",
  soloNoticeIntl:
    "You can start right away without a crew code. After signing up, browse crews on Home and Lounge to request to join, or create your own crew anytime.",

  termsRequiredTag: "[필수]",
  termsLinkTerms: "이용약관",
  termsLinkPrivacy: "개인정보처리방침",
  termsTailKr: "에 동의합니다",
  termsTailIntl: "I agree to the Terms of Service and Privacy Policy.",

  submitSolo: "회원가입하고 크루원 시작하기",
  submitJoin: "회원가입하고 크루에 가입 신청하기",
  submitJoinLookup: (crewName) => `${crewName}에 가입 신청하기`,
  submitCreate: "회원가입하고 새 크루 개설하기",
  submitClosed: "현재 모집 마감",
  submitBusy: "가입 중…",
  footerNoteKr: "가입하면 바로 크루원 메인 홈으로 이동합니다. 비밀번호는 암호화해 안전하게 저장됩니다.",
  footerNoteIntl: "After signing up you'll go straight to your CrewOne home. Your password is stored encrypted.",
  errorSummary: (count) =>
    count <= 1
      ? "확인되지 않은 항목이 있어요 · 위 표시된 칸을 확인해 주세요"
      : `확인되지 않은 항목 ${count}개가 있어요 · 위 표시된 칸을 확인해 주세요`,
};

const EN_LABELS: CountryLabels = {
  countrySwitcherLabel: "Change country",
  chooseCountry: "Choose your country",

  loginTitle: "Log in to CrewOne",
  signupTitle: "Join CrewOne",
  loginSubtitle: "Log in with your username and password.",
  signupSubtitle: "Create an account and join a crew, or start a new one.",
  kakaoHint: "If you opened this in KakaoTalk, tap ⋮ at the top right and open it in your browser.",
  tabLogin: "Log in",
  tabSignup: "Sign up",
  orText: "or",

  providerKakao: "Kakao",
  providerGoogle: "Google",
  oauthStartKakao: "Continue with Kakao",
  oauthStartGoogle: "Continue with Google",
  oauthPreparing: (provider) => `${provider} login is coming soon. You can sign up with email for now.`,

  loginUsernameLabel: "Username (or email)",
  loginUsernamePlaceholder: "Username or email",
  loginPasswordLabel: "Password",
  loginPasswordPlaceholder: "Password",
  loginForgot: "Forgot password?",
  loginRemember: "Keep me logged in",
  loginRememberDays: "(60 days)",
  loginSubmit: "Log in",
  loginBusy: "Logging in…",
  loginEmptyError: "Please enter your username and password.",
  noAccount: "New to CrewOne?",
  signupArrow: "Sign up →",
  haveAccount: "Already have an account?",
  loginArrow: "Log in →",
  inviteBanner: (crewName) =>
    crewName
      ? `You arrived from ${crewName}'s invite link. No account yet? Sign up and the crew code will be pre-filled.`
      : "You arrived from a crew invite link. No account yet? Sign up and the crew code will be pre-filled.",
  inviteBannerClosedTag: "Closed",

  modeSolo: "Start solo",
  modeJoin: "Join with code",
  modeCreate: "Create a crew",

  usernameLabel: "Username",
  usernameHint: "(email allowed)",
  usernamePlaceholder: "4+ letters or numbers",
  nameLabel: "Name",
  namePlaceholder: "e.g. Alex Tan",
  passwordLabel: "Password",
  passwordPlaceholder: "6+ characters",
  password2Label: "Confirm password",
  password2Placeholder: "Re-enter password",

  birthLabel: "Date of birth",
  birthHintKr: "(YYMMDD - 1 digit gender)",
  birthHintIntl: "(YYYY-MM-DD)",
  birthPlaceholder: "1990-01-01",
  birthNoteKr: "",
  birthNoteIntl: "Enter your date of birth as YYYY-MM-DD.",
  genderDigitAria: "Last digit of ID (gender)",
  genderDigitHint: "1·3 male · 2·4 female",
  genderTitle: "Gender (optional)",
  genderMale: "Male",
  genderFemale: "Female",
  genderUnspecified: "Prefer not to say",

  phoneLabel: "Phone number",
  phoneNoteKr: "",
  phoneNote: (dialCode) => `Enter your local number — we save it with the ${dialCode} country code automatically.`,

  emailLabel: "Email",
  emailHint: "(required · password reset)",
  emailPlaceholder: "e.g. runner@example.com",
  emailCodePlaceholder: "6-digit code",
  emailCodeAria: "6-digit email verification code",
  emailSend: "Send code",
  emailResend: "Resend",
  emailSending: "Sending…",
  emailCooldown: (seconds) => `${seconds}s`,
  emailVerify: "Verify",
  emailVerifying: "Verifying…",
  emailVerified: "✓ Email verified.",
  emailNoteKr: "",
  emailNoteIntl: "We'll use this email for password reset and important account notices. (required)",
  emailNoticeSent: "Code sent. Enter it within 10 minutes.",
  emailNoticeVerified: "Email verified.",
  emailTestCode: "Test code:",
  emailErrorInvalid: "Please enter a valid email address.",
  emailErrorNoEmail: "Please enter your email first.",
  emailErrorCodeLen: "Please enter the 6-digit code.",

  addressLabel: "Address",
  optional: "(optional)",
  addressPlaceholder: "e.g. 10 Orchard Road, Singapore",
  addressNoteKr: "",
  addressNoteIntl: "Used only for prize and race notices. Never shown to other members.",

  pbTitle: "Personal bests",
  pbNote: "(optional · edit anytime in My Records)",
  pbPlaceholder: "e.g. 19:30",
  pb5k: "PB 5K",
  pb10k: "PB 10K",
  pbHalf: "PB Half",
  pbFull: "PB Full",

  joinCodeLabel: "Crew code",
  joinCodePlaceholder: "Code from your crew leader",
  lookup: "Check code",
  lookupBusy: "Checking…",
  lookupNote: "You'll be pending until a crew admin approves your request.",
  lookupClosed: "Closed",
  lookupClosedNotice: "This crew is not accepting new members right now.",
  teamLabel: "Team (a crew admin can change it later)",
  teamUnassigned: "Unassigned",

  crewNameLabel: "Crew name",
  crewNamePlaceholder: "e.g. Dawn Runners",
  crewCodeLabel: "Crew code",
  crewCodeOptional: "(optional · 6–8 letters/numbers, auto-generated if empty)",
  crewCodePlaceholder: "e.g. RUNNING",
  crewCodeNote: "Converted to uppercase letters and numbers automatically. Leave it empty for a random 6-character code.",
  crewRegionLabel: "Activity area",
  crewRegionHintKr: "",
  crewRegionHintIntl: (countryName) => `(${countryName} region → main meeting spot)`,
  crewRegionStep1Kr: "",
  crewRegionStep2Kr: "",
  crewRegionRegion: "Region",
  crewRegionStep3: "Main meeting spot",
  crewRegionSelectPlaceholder: "Select",
  crewRegionNoteKr: "",
  crewRegionNoteIntl: "Main meeting spot is optional.",
  crewMainSpotPlaceholder: "e.g. City Stadium",
  crewDescriptionLabel: "Crew intro",
  crewDescriptionOptional: "(optional · up to 50 characters)",
  crewDescriptionPlaceholder: "e.g. We run together every Saturday morning.",
  crewColor: "Crew color",
  crewCreateNoticeKr: "",
  crewCreateNoticeIntl:
    "During beta, new crews are approved instantly. Members who join with your crew code are approved by a crew admin. Crew codes are 6–8 letters or numbers — leave it empty and we'll generate one for you.",
  soloNoticeKr: "",
  soloNoticeIntl:
    "You can start right away without a crew code. After signing up, browse crews on Home and Lounge to request to join, or create your own crew anytime.",

  termsRequiredTag: "[Required]",
  termsLinkTerms: "Terms of Service",
  termsLinkPrivacy: "Privacy Policy",
  termsTailKr: "",
  termsTailIntl: "I agree to the Terms of Service and Privacy Policy.",

  submitSolo: "Sign up and start",
  submitJoin: "Sign up & request to join",
  submitJoinLookup: (crewName) => `Request to join ${crewName}`,
  submitCreate: "Sign up & create crew",
  submitClosed: "Not accepting members",
  submitBusy: "Signing up…",
  footerNoteKr: "",
  footerNoteIntl: "After signing up you'll go straight to your CrewOne home. Your password is stored encrypted.",
  errorSummary: (count) =>
    count <= 1
      ? "Some details still need attention · check the highlighted fields above"
      : `${count} details still need attention · check the highlighted fields above`,
};

/**
 * 해외 국가별 영문 라벨 — EN_LABELS 와 같고 주소 입력 예시(placeholder)만 그 나라 도시로 바꿔 쓴다.
 *  (싱가포르 예시만 모든 해외 국가에 보이던 문제 — MY 는 쿠알라룸프르, PH 는 마카티)
 */
const EN_LABELS_BY_COUNTRY: Record<Exclude<CountryCode, "KR">, CountryLabels> = {
  SG: EN_LABELS,
  MY: { ...EN_LABELS, addressPlaceholder: "e.g. Jalan Bukit Bintang, Kuala Lumpur" },
  PH: { ...EN_LABELS, addressPlaceholder: "e.g. Ayala Ave, Makati, Metro Manila" },
};

export function getCountryLabels(code: CountryCode | string | null | undefined): CountryLabels {
  const country = getCountry(code);
  return country.code === "KR" ? KR_LABELS : (EN_LABELS_BY_COUNTRY[country.code] ?? EN_LABELS);
}
