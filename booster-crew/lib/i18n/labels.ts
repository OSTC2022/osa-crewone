/**
 * 크루원(CrewOne) — 지역 · 나이대 · 라이브 지역 묶음의 영문 표시 라벨 (Batch 2)
 *
 *  · 순수 모듈 (React·DOM 없음 · 상대경로 import 만 사용) — node 타입 스트리핑 테스트(scripts/i18n-batch2.test.mjs)가
 *    바로 import 한다. `@/...` 별칭이나 다른 런타임 모듈을 import 하지 않는다.
 *  · DB 원본 값(한국어 시/도 이름 · 나이대 라벨 · 라이브 지역 코드)은 그대로 두고 화면 표시만 바꾼다.
 *  · locale 이 "ko" 면 기존 한국어 문자열을 100% 그대로 돌려준다(무회귀).
 */
import type { CountryLocale } from "./countries";

export type LocaleLike = CountryLocale | string | null | undefined;

function isEn(locale: LocaleLike): boolean {
  return locale === "en";
}

// ── 시/도 (17개) 영문 표시 ────────────────────────────────────────────────

/** 시/도 전체 이름 → 영문 짧은 이름 (칩 · 필터 · 배지 공용) */
export const PROVINCE_EN: Record<string, string> = {
  서울특별시: "Seoul",
  부산광역시: "Busan",
  대구광역시: "Daegu",
  인천광역시: "Incheon",
  광주광역시: "Gwangju",
  대전광역시: "Daejeon",
  울산광역시: "Ulsan",
  세종특별자치시: "Sejong",
  경기도: "Gyeonggi",
  강원특별자치도: "Gangwon",
  충청북도: "Chungbuk",
  충청남도: "Chungnam",
  전북특별자치도: "Jeonbuk",
  전라남도: "Jeonnam",
  경상북도: "Gyeongbuk",
  경상남도: "Gyeongnam",
  제주특별자치도: "Jeju",
  해외: "Overseas",
  기타: "Other",
};

/** 시/도 짧은 코드(2~3글자) → 영문 */
export const PROVINCE_CODE_EN: Record<string, string> = {
  서울: "Seoul",
  부산: "Busan",
  대구: "Daegu",
  인천: "Incheon",
  광주: "Gwangju",
  대전: "Daejeon",
  울산: "Ulsan",
  세종: "Sejong",
  경기: "Gyeonggi",
  강원: "Gangwon",
  충북: "Chungbuk",
  충남: "Chungnam",
  전북: "Jeonbuk",
  전남: "Jeonnam",
  경북: "Gyeongbuk",
  경남: "Gyeongnam",
  제주: "Jeju",
  해외: "Overseas",
  기타: "Other",
};

/** 한글 지명의 대략적인 로마자 표기(개정 로마자 표기법 축약) — 지명 표시용 보조 */
const RR_INITIAL = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"];
const RR_MEDIAL = [
  "a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i",
];
const RR_FINAL = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "p", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"];

function romanizeHangulWord(word: string): string {
  // 행정구역 접미사(시·군·구)는 하이픈으로 분리 — 오산시 → Osan-si · 기장군 → Gijang-gun
  if (word.length >= 2) {
    const last = word.charAt(word.length - 1);
    if (last === "시" || last === "군" || last === "구") {
      const head = romanizeHangulWord(word.slice(0, -1));
      const tail = last === "시" ? "si" : last === "군" ? "gun" : "gu";
      return `${head}-${tail}`;
    }
  }
  let out = "";
  for (const ch of word) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0xac00 && code <= 0xd7a3) {
      const idx = code - 0xac00;
      const ini = Math.floor(idx / 588);
      const med = Math.floor((idx % 588) / 28);
      const fin = idx % 28;
      out += RR_INITIAL[ini] + RR_MEDIAL[med] + RR_FINAL[fin];
    } else {
      out += ch;
    }
  }
  if (!out) return out;
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** "오산시" → "Osan-si" · "수원시 장안구" → "Suwon-si Jangan-gu" (한글이 아니면 그대로) */
export function romanizePlaceName(value: string | null | undefined): string {
  const text = String(value ?? "").trim();
  if (!text) return "";
  return text
    .split(/\s+/)
    .map((part) => romanizeHangulWord(part))
    .join(" ");
}

/** 시/도 표시 라벨 — 전체 이름("경기도")이든 짧은 코드("경기")든 영문화 */
export function localizeProvince(region: string | null | undefined, locale: LocaleLike): string {
  const raw = String(region ?? "").trim();
  if (!raw) return "";
  if (!isEn(locale)) return raw;
  return PROVINCE_EN[raw] ?? PROVINCE_CODE_EN[raw] ?? romanizePlaceName(raw);
}

/** 활동 지역 표시 문자열 — ko: "경기도 오산시" 그대로 · en: "Gyeonggi Osan-si" */
export function localizeRegionLabel(
  region: string | null | undefined,
  regionCity: string | null | undefined,
  locale: LocaleLike,
): string {
  const province = String(region ?? "").trim();
  const city = String(regionCity ?? "").trim();
  if (!isEn(locale)) return city ? `${province} ${city}` : province;
  return [localizeProvince(province, "en"), romanizePlaceName(city)].filter(Boolean).join(" ");
}

/** 지역 필터 칩 라벨 — "전체" → "All", 시/도 전체 이름 → 영문 짧은 이름 (ko 는 원문 그대로) */
export function localizeRegionFilter(filter: string | null | undefined, locale: LocaleLike): string {
  const raw = String(filter ?? "");
  if (!isEn(locale)) return raw;
  if (raw === "전체") return "All";
  return PROVINCE_EN[raw] ?? PROVINCE_CODE_EN[raw] ?? romanizePlaceName(raw);
}

// ── 라이브 트래킹 지역 묶음 ───────────────────────────────────────────────

export type LiveRegionGroupKey =
  | "seoul"
  | "gyeonggi"
  | "gangwon"
  | "chungcheong"
  | "jeolla"
  | "gyeongsang"
  | "jeju"
  | "overseas"
  | "etc";

export const LIVE_REGION_GROUP_EN: Record<LiveRegionGroupKey, string> = {
  seoul: "Seoul",
  gyeonggi: "Gyeonggi·Incheon",
  gangwon: "Gangwon",
  chungcheong: "Chungcheong",
  jeolla: "Jeolla",
  gyeongsang: "Gyeongsang·Daegu·Ulsan·Busan",
  jeju: "Jeju",
  overseas: "Overseas",
  etc: "Other",
};

/** 라이브 응원방 지역 묶음 라벨 — ko: "서울" · en: "Seoul" */
export function localizeLiveRegionGroup(id: string | null | undefined, locale: LocaleLike, koLabel?: string): string {
  const key = String(id ?? "etc") as LiveRegionGroupKey;
  if (!isEn(locale)) return koLabel ?? LIVE_REGION_GROUP_EN[key] ?? "";
  return LIVE_REGION_GROUP_EN[key] ?? "Other";
}

/** 라이브 카드 지역 배지 — ko: "전남 여수" 그대로 · en: "Jeonnam Yeosu" */
export function localizeLiveRegionBadge(
  code: string | null | undefined,
  city: string | null | undefined,
  locale: LocaleLike,
  koBadge: string,
): string {
  if (!isEn(locale)) return koBadge;
  const c = String(code ?? "").trim();
  if (!c) return "";
  const enCode = PROVINCE_CODE_EN[c] ?? romanizePlaceName(c);
  const enCity = romanizePlaceName(city ?? "");
  return enCity ? `${enCode} ${enCity}` : enCode;
}

// ── 나이대 ────────────────────────────────────────────────────────────────

/** 나이대 id → 영문 표시 */
export const AGE_TAB_EN: Record<string, string> = {
  all: "All",
  under10: "Under 10",
  "10s": "10s",
  "20s": "20s",
  "30s": "30s",
  "40s": "40s",
  "50plus": "50s+",
};

/** 한국어 나이대 라벨(DB·뷰의 ageGroup 문자열) → 영문 표시 */
const AGE_LABEL_KO_TO_EN: Record<string, string> = {
  "10세 미만": "Under 10",
  "10대": "10s",
  "20대": "20s",
  "30대": "30s",
  "40대": "40s",
  "50대 이상": "50s+",
  미입력: "Not set",
};

/** 나이대 표시 라벨 — ko: 원래 한국어 라벨 그대로 · en: "20대"→"20s" · "50대 이상"→"50s+" */
export function localizeAgeGroupLabel(value: string | null | undefined, locale: LocaleLike): string {
  const raw = String(value ?? "");
  if (!isEn(locale)) return raw;
  if (AGE_LABEL_KO_TO_EN[raw]) return AGE_LABEL_KO_TO_EN[raw];
  if (AGE_TAB_EN[raw]) return AGE_TAB_EN[raw];
  return raw;
}

/** 나이대 필터 id("20s") 표시 라벨 — ko 는 넘겨받은 한국어 라벨(없으면 id) · en 은 "20s" */
export function localizeAgeTab(id: string | null | undefined, locale: LocaleLike, koLabel?: string): string {
  const key = String(id ?? "all");
  if (!isEn(locale)) return koLabel ?? key;
  return AGE_TAB_EN[key] ?? key;
}

// ── 요일 ──────────────────────────────────────────────────────────────────

export const WEEKDAY_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"] as const;

/** 요일 표시 — ko: "일" · en: "Sun" */
export function weekdaySymbol(weekday: number, locale: LocaleLike): string {
  const idx = ((weekday % 7) + 7) % 7;
  return isEn(locale) ? WEEKDAY_EN[idx] : WEEKDAY_KO[idx];
}

/** 영문 날짜 — "2026.12.25 (Fri)" */
export function formatEnglishDate(dateKey: string | null | undefined): string {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return "-";
  const [y, m, d] = dateKey.slice(0, 10).split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${y}.${String(m).padStart(2, "0")}.${String(d).padStart(2, "0")} (${WEEKDAY_EN[wd]})`;
}

// ── 스토어 카테고리 ───────────────────────────────────────────────────────

export const STORE_CATEGORY_EN: Record<string, { label: string; desc: string }> = {
  amino: { label: "Amino & recovery", desc: "BCAA · EAA · glutamine · recovery" },
  energy: { label: "Energy gels & hydration", desc: "Energy gels · sports drinks · electrolytes" },
  gear: { label: "Running gear", desc: "Running belts · socks · gear" },
  accessories: { label: "Accessories", desc: "Caps · sunglasses · straps" },
  apparel: { label: "Apparel", desc: "Running apparel · gloves" },
};

/** 스토어 카테고리 라벨 — ko 는 원래 한국어 라벨 그대로 · en 은 영문 라벨 */
export function localizeStoreCategory(id: string | null | undefined, locale: LocaleLike, koLabel: string): string {
  if (!isEn(locale)) return koLabel;
  return STORE_CATEGORY_EN[String(id ?? "")]?.label ?? koLabel;
}

/** 스토어 카테고리 설명 — ko 는 원래 한국어 설명 그대로 · en 은 영문 설명 */
export function localizeStoreCategoryDesc(id: string | null | undefined, locale: LocaleLike, koDesc: string): string {
  if (!isEn(locale)) return koDesc;
  return STORE_CATEGORY_EN[String(id ?? "")]?.desc ?? koDesc;
}

// ── 주문서 검증 오류(한국어 원문 → 영문) ──────────────────────────────────

const CHECKOUT_ERROR_EN: Record<string, string> = {
  "주문자 이름을 입력해 주세요.": "Please enter the buyer's name.",
  "주문자 연락처를 정확히 입력해 주세요.": "Please enter a valid buyer phone number.",
  "이메일 형식을 확인해 주세요.": "Please check the email address.",
  "받는 분 성함을 입력해 주세요.": "Please enter the recipient's name.",
  "받는 분 연락처를 정확히 입력해 주세요.": "Please enter a valid recipient phone number.",
  "배송지 주소를 입력해 주세요.": "Please enter the shipping address.",
};

/** 주문서 검증 오류 표시 — ko 는 원문 그대로 · en 은 매핑된 영문(없으면 원문) */
export function localizeCheckoutError(message: string | null | undefined, locale: LocaleLike): string {
  const raw = String(message ?? "");
  if (!isEn(locale)) return raw;
  return CHECKOUT_ERROR_EN[raw] ?? raw;
}

// ── 스토어 주문 상태·결제 수단 ─────────────────────────────────────────────

const PAYMENT_METHOD_EN: Record<string, string> = {
  toss_card: "Card / easy pay",
  bank_transfer: "Bank transfer",
};

const PAYMENT_STATUS_EN: Record<string, string> = {
  pending: "Awaiting payment",
  paid: "Paid",
  failed: "Payment failed",
  canceled: "Payment canceled",
  refunded: "Refunded",
};

const ORDER_STATUS_EN: Record<string, string> = {
  placed: "Order placed",
  paid: "Paid",
  preparing: "Preparing",
  shipped: "Shipped",
  delivered: "Delivered",
  canceled: "Canceled",
};

const FULFILLMENT_STATUS_EN: Record<string, string> = {
  placed: "Order placed",
  preparing: "Preparing",
  shipped: "Shipped",
  delivered: "Delivered",
  canceled: "Canceled",
};

export function localizePaymentMethod(method: string | null | undefined, locale: LocaleLike, koLabel: string): string {
  if (!isEn(locale)) return koLabel;
  return PAYMENT_METHOD_EN[String(method ?? "")] ?? koLabel;
}

export function localizePaymentStatus(
  status: string | null | undefined,
  method: string | null | undefined,
  locale: LocaleLike,
  koLabel: string,
): string {
  if (!isEn(locale)) return koLabel;
  if (status === "pending" && method === "bank_transfer") return "Awaiting transfer";
  return PAYMENT_STATUS_EN[String(status ?? "")] ?? koLabel;
}

export function localizeOrderStatus(status: string | null | undefined, locale: LocaleLike, koLabel: string): string {
  if (!isEn(locale)) return koLabel;
  return ORDER_STATUS_EN[String(status ?? "")] ?? koLabel;
}

export function localizeFulfillmentStatus(
  status: string | null | undefined,
  locale: LocaleLike,
  koLabel: string,
): string {
  if (!isEn(locale)) return koLabel;
  return FULFILLMENT_STATUS_EN[String(status ?? "")] ?? koLabel;
}

// ── 가이드 카테고리 · 요일 · 스케줄 신청 표시 라벨 (Batch 3) ────────────────

export const GUIDE_CATEGORY_EN: Record<string, { label: string; desc: string }> = {
  crew: {
    label: "CREW OPERATIONS",
    desc: "Practical guides for running crew operations — regular runs, attendance, votes and onboarding new members.",
  },
  running: {
    label: "RUNNING & MARATHON",
    desc: "Guides for planning your running — VDOT training paces and half marathon training plans.",
  },
  strength: {
    label: "RUNNER STRENGTH",
    desc: "Strength routines for runners — lower body, ankles and core to help prevent injuries.",
  },
  service: {
    label: "CREWONE GUIDE",
    desc: "What you can use for free on CrewOne and how to get started.",
  },
};

export function localizeGuideCategoryLabel(id: string | null | undefined, locale: LocaleLike, koLabel: string): string {
  if (!isEn(locale)) return koLabel;
  return GUIDE_CATEGORY_EN[String(id ?? "")]?.label ?? koLabel;
}

export function localizeGuideCategoryDesc(id: string | null | undefined, locale: LocaleLike, koDesc: string): string {
  if (!isEn(locale)) return koDesc;
  return GUIDE_CATEGORY_EN[String(id ?? "")]?.desc ?? koDesc;
}

/** 요일 한 글자(월~일) → 영문 약어 (en 만 변환, ko 는 원문 유지) */
const WEEKDAY_SHORT_EN: Record<string, string> = {
  월: "Mon",
  화: "Tue",
  수: "Wed",
  목: "Thu",
  금: "Fri",
  토: "Sat",
  일: "Sun",
};

export function localizeWeekday(day: string | null | undefined, locale: LocaleLike): string {
  const raw = String(day ?? "");
  if (!isEn(locale)) return raw;
  return WEEKDAY_SHORT_EN[raw] ?? raw;
}

/** 목표 종목 라벨(풀·하프·10km·5km) 영문 표시 — ko 는 원문 유지 */
const PLAN_REQUEST_EVENT_EN: Record<string, string> = {
  full: "Full",
  half: "Half",
  "10k": "10km",
  "5k": "5km",
};

export function localizePlanRequestEventLabel(event: string | null | undefined, locale: LocaleLike, koLabel: string): string {
  if (!isEn(locale)) return koLabel;
  return PLAN_REQUEST_EVENT_EN[String(event ?? "")] ?? koLabel;
}

const PLAN_REQUEST_ERROR_EN: Record<string, string> = {
  "이름을 입력해 주세요.": "Please enter your name.",
  "이름은 30자 이내로 입력해 주세요.": "Your name must be 30 characters or fewer.",
  "키는 120~220cm 사이로 입력해 주세요.": "Please enter a height between 120 and 220 cm.",
  "체중은 30~200kg 사이로 입력해 주세요.": "Please enter a weight between 30 and 200 kg.",
  "목표 종목을 선택해 주세요.": "Please choose a goal event.",
  "목표 기록(시:분:초)을 입력해 주세요.": "Please enter your goal time (h:m:s).",
  "목표 대회 이름은 60자 이내로 입력해 주세요.": "The goal race name must be 60 characters or fewer.",
  "목표 대회 날짜를 확인해 주세요.": "Please check the goal race date.",
  "목표 대회 날짜는 오늘 이후로 골라 주세요.": "Please pick a goal race date of today or later.",
  "메모는 200자 이내로 적어 주세요.": "Your note must be 200 characters or fewer.",
  "고강도(포인트) 훈련은 회복 시간이 필요해서 연달아 붙일 수 없어요. 하루 이상 띄워서 골라 주세요.":
    "High-intensity (key) sessions need recovery, so they can't be on back-to-back days. Please leave at least one day between them.",
  "메인 훈련 요일은 최대 3일까지 고를 수 있어요.": "You can pick up to 3 key training days.",
  "메인 훈련(포인트) 가능한 요일을 하나 이상 골라 주세요.": "Please pick at least one day you can do a key training session.",
  "선호 훈련 강도는 보수적 · 보통 · 공격적 · 매우 공격적 중에서 선택해 주세요.":
    "Please choose a preferred intensity: Conservative · Balanced · Aggressive · Very aggressive.",
  "러닝 경력은 입문 · 중급 · 경험자 중에서 선택해 주세요.":
    "Please choose a running experience: Beginner · Intermediate · Experienced.",
  "최근 부상 상태는 없음 · 가벼운 통증 · 부상 회복 중 중에서 선택해 주세요.":
    "Please choose a recent injury status: None · Minor pain · Recovering from injury.",
  "기준 종목을 선택해 주세요.": "Please choose a goal event.",
  "기록은 0초보다 커야 합니다.": "Your time must be greater than 0 seconds.",
  "입력한 기록이 너무 깁니다. 시·분·초를 다시 확인해 주세요.": "That time is too long. Please check the hours, minutes and seconds.",
  "세계기록보다 빠른 시간은 계산할 수 없습니다.": "We can't calculate a time faster than the world record.",
  "목표 기록: 기준 종목을 선택해 주세요.": "Goal time: please choose a goal event.",
  "목표 기록: 기록은 0초보다 커야 합니다.": "Goal time: your time must be greater than 0 seconds.",
  "목표 기록: 입력한 기록이 너무 깁니다. 시·분·초를 다시 확인해 주세요.":
    "Goal time: that time is too long. Please check the hours, minutes and seconds.",
};

/** 스케줄 신청 검증 오류 표시 — ko 는 원문 그대로 · en 은 매핑된 영문(없으면 원문) */
export function localizePlanRequestError(message: string | null | undefined, locale: LocaleLike): string {
  const raw = String(message ?? "");
  if (!isEn(locale)) return raw;
  if (PLAN_REQUEST_ERROR_EN[raw]) return PLAN_REQUEST_ERROR_EN[raw];
  if (raw.startsWith("목표 기록: ") && raw.endsWith("세계기록보다 빠른 시간은 계산할 수 없습니다.")) {
    return "Goal time: we can't calculate a time faster than the world record.";
  }
  if (raw.endsWith("세계기록보다 빠른 시간은 계산할 수 없습니다.")) {
    return "We can't calculate a time faster than the world record.";
  }
  return raw;
}

// ── 트레이닝 랩(/pace) — 가민 활동명 · VDOT 레벨 · 종목 라벨 · 날짜 표시 ─────────

/** 가민 활동 라벨(서버 데이터, 한국어) → 영문 표시. ko 는 원문 그대로 */
const RUN_ACTIVITY_EN: Record<string, string> = {
  "트레드밀 러닝": "Treadmill run",
  "트레일 러닝": "Trail run",
  "트랙 러닝": "Track run",
  "야외 러닝": "Outdoor run",
  러닝: "Run",
};

export function localizeRunActivityLabel(label: string | null | undefined, locale: LocaleLike): string {
  const raw = String(label ?? "");
  if (!isEn(locale)) return raw;
  return RUN_ACTIVITY_EN[raw] ?? raw;
}

/** VDOT 레벨 이름(러너 등급) 영문 표시 — ko 는 원문 그대로 */
const VDOT_LEVEL_EN: Record<string, string> = {
  스타터: "Starter",
  "클럽 러너": "Club runner",
  "상급 러너": "Advanced runner",
  엘리트: "Elite",
  "국내 정상급": "National-level",
  월드클래스: "World-class",
};

export function localizeVdotLevel(level: string | null | undefined, locale: LocaleLike): string {
  const raw = String(level ?? "");
  if (!isEn(locale)) return raw;
  return VDOT_LEVEL_EN[raw] ?? raw;
}

/** VDOT 레벨 한 줄 설명(levelHint) 영문 — ko 는 원문 그대로 */
const VDOT_LEVEL_HINT_EN: Record<string, string> = {
  "달리기 습관을 만드는 단계": "Building the running habit",
  "지구력 베이스를 쌓는 단계": "Building your endurance base",
  "대회 기록을 끌어올리는 단계": "Raising your race times",
  "전문 훈련이 기록을 가르는 단계": "Structured training makes the difference",
  "상위 대회권 퍼포먼스": "Top-end race performance",
  "세계 정상권 퍼포먼스": "World-class performance",
};

export function localizeVdotHint(hint: string | null | undefined, locale: LocaleLike): string {
  const raw = String(hint ?? "");
  if (!isEn(locale)) return raw;
  return VDOT_LEVEL_HINT_EN[raw] ?? raw;
}

/** 표본 부족 배지(서버 상수) 영문 — ko 는 원문 그대로 */
export function localizeVdotLowSampleBadge(badge: string | null | undefined, locale: LocaleLike): string {
  const raw = String(badge ?? "");
  if (!isEn(locale)) return raw;
  if (raw === "표본 부족 (참고치)") return "Small sample (for reference)";
  return raw;
}

/** 종목 키(5k·10k·half·full) 영문 라벨 — ko 는 넘겨받은 한국어 라벨 그대로 */
const VDOT_RACE_KEY_EN: Record<string, string> = {
  "5k": "5K",
  "10k": "10K",
  half: "Half",
  full: "Full",
};

export function localizeRaceKeyLabel(key: string | null | undefined, locale: LocaleLike, koLabel: string): string {
  if (!isEn(locale)) return koLabel;
  return VDOT_RACE_KEY_EN[String(key ?? "")] ?? koLabel;
}

/** "2026-12-14" → ko: "12월 14일" · en: "Dec 14" */
const MONTH_SHORT_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function localizeVo2MaxDate(dateKey: string | null | undefined, locale: LocaleLike): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey ?? ""));
  if (!m) return "";
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!isEn(locale)) return `${month}월 ${day}일`;
  if (month < 1 || month > 12) return "";
  return `${MONTH_SHORT_EN[month - 1]} ${day}`;
}

/** 러닝 시작 epoch(초) → 영문 날짜 라벨 (KST 기준 · 서버 데이터의 한국어 라벨 대체용) */
export function formatRunDateLabelsEn(
  startEpochSec: number,
  offsetSec = 9 * 3600,
  todayKst?: string,
): { dateLabel: string; shortDateLabel: string } {
  const d = new Date((startEpochSec + offsetSec) * 1000);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth() + 1;
  const da = d.getUTCDate();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const wd = WEEKDAY_EN[d.getUTCDay()];
  const thisYear = todayKst ? Number(todayKst.slice(0, 4)) : new Date().getUTCFullYear();
  return {
    dateLabel: `${MONTH_SHORT_EN[mo - 1]} ${da} (${wd}) ${hh}:${mm}`,
    shortDateLabel: `${y === thisYear ? "" : `${y} `}${MONTH_SHORT_EN[mo - 1]} ${da} (${wd}) ${hh}:${mm}`,
  };
}

/** 크루 뱃지 카테고리 영문 라벨 — ko 는 lib/crew-badges 의 한국어 라벨 그대로 */
export const CREW_BADGE_CATEGORY_EN: Record<string, string> = {
  size: "Scale & growth",
  monthly: "Monthly mileage",
  total: "Total mileage",
  race: "Races & elite",
  activity: "Regular runs & community",
  battle: "Crew battle",
};

export function localizeCrewBadgeCategory(key: string | null | undefined, locale: LocaleLike, koLabel: string): string {
  if (!isEn(locale)) return koLabel;
  return CREW_BADGE_CATEGORY_EN[String(key ?? "")] ?? koLabel;
}

/**
 * 랭킹 인원수 표기 — 영어는 1명일 때 단수(runner)로 쓴다 ("1 runner" · "12 runners").
 *  · template: "{total}" 자리표시자를 가진 복수 문구(예: "{total} runners" · "총 {total}명")
 *  · one: 1명일 때 문구(예: "1 runner" · "총 1명")
 *  · 국내(ko)처럼 단수·복수가 같은 문구는 template/one 이 같은 값을 써도 그대로 동작한다.
 */
export function runnerCountLabel(template: string, one: string, total: number): string {
  if (total === 1) return one;
  return String(template).replace(/\{total\}/g, String(total));
}
