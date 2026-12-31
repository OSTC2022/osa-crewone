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
