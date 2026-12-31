/**
 * 크루원(CrewOne) — 라이브 트래킹 응원방 목록 지역 필터·지역 배지 공용 순수 로직
 *  · 응원방에 연결된 공용 대회 일정(crew_shared_marathons.region / location_label)과 제목으로
 *    굵은 지역 묶음(서울 · 경기·인천 · 강원 · 충청 · 전라 · 경상·대구·울산·부산 · 제주 · 해외 · 기타)과
 *    카드 지역 배지("전남 여수" · "경북 영주" · "서울")를 만든다.
 */
import { PROVINCES } from "@/lib/regions";
import { localizeLiveRegionBadge, localizeLiveRegionGroup } from "./i18n/labels";

export type LiveRegionGroupId =
  | "seoul"
  | "gyeonggi"
  | "gangwon"
  | "chungcheong"
  | "jeolla"
  | "gyeongsang"
  | "jeju"
  | "overseas"
  | "etc";

export const LIVE_REGION_GROUPS: readonly { id: LiveRegionGroupId; label: string; codes: string[] }[] = [
  { id: "seoul", label: "서울", codes: ["서울"] },
  { id: "gyeonggi", label: "경기·인천", codes: ["경기", "인천"] },
  { id: "gangwon", label: "강원", codes: ["강원"] },
  { id: "chungcheong", label: "충청", codes: ["충북", "충남", "대전", "세종"] },
  { id: "jeolla", label: "전라", codes: ["전북", "전남", "광주"] },
  { id: "gyeongsang", label: "경상·대구·울산·부산", codes: ["경북", "경남", "대구", "울산", "부산"] },
  { id: "jeju", label: "제주", codes: ["제주"] },
  { id: "overseas", label: "해외", codes: ["해외"] },
  { id: "etc", label: "기타", codes: ["기타"] },
] as const;

const CODE_TO_GROUP = new Map<string, LiveRegionGroupId>();
for (const g of LIVE_REGION_GROUPS) {
  for (const code of g.codes) CODE_TO_GROUP.set(code, g.id);
}

/** 시/도 표기(서울특별시 · 경기도 · 전북특별자치도 · 충청남도 …)를 2~3글자 코드로 통일 */
const REGION_PREFIX_CODES: readonly [string, string][] = [
  ["서울", "서울"],
  ["부산", "부산"],
  ["대구", "대구"],
  ["인천", "인천"],
  ["광주", "광주"],
  ["대전", "대전"],
  ["울산", "울산"],
  ["세종", "세종"],
  ["경기", "경기"],
  ["강원", "강원"],
  ["충청북", "충북"],
  ["충북", "충북"],
  ["충청남", "충남"],
  ["충남", "충남"],
  ["전라북", "전북"],
  ["전북", "전북"],
  ["전라남", "전남"],
  ["전남", "전남"],
  ["경상북", "경북"],
  ["경북", "경북"],
  ["경상남", "경남"],
  ["경남", "경남"],
  ["제주", "제주"],
  ["해외", "해외"],
  ["기타", "기타"],
];

export function normalizeLiveRegionCode(region: string | null | undefined): string {
  const raw = (region ?? "").trim();
  if (!raw) return "";
  for (const [prefix, code] of REGION_PREFIX_CODES) {
    if (raw.startsWith(prefix)) return code;
  }
  return "";
}

export function liveRegionGroupId(region: string | null | undefined): LiveRegionGroupId {
  const code = normalizeLiveRegionCode(region);
  return (code && CODE_TO_GROUP.get(code)) || "etc";
}

export function liveRegionGroupLabel(id: LiveRegionGroupId, locale: string = "ko"): string {
  const ko = LIVE_REGION_GROUPS.find((g) => g.id === id)?.label ?? "기타";
  return locale === "en" ? localizeLiveRegionGroup(id, "en", ko) : ko;
}

/** 시/군 이름을 찾을 때 쓰는 도(道) 매핑 — 광역시·특별시는 구 단위라 시/군 배지를 붙이지 않는다 */
const PROVINCE_BY_CODE: Record<string, string> = {
  경기: "경기도",
  강원: "강원특별자치도",
  충북: "충청북도",
  충남: "충청남도",
  전북: "전북특별자치도",
  전남: "전라남도",
  경북: "경상북도",
  경남: "경상남도",
  제주: "제주특별자치도",
};

const CITY_NAMES_BY_CODE = new Map<string, string[]>();
for (const [code, provinceName] of Object.entries(PROVINCE_BY_CODE)) {
  const province = PROVINCES.find((p) => p.name === provinceName);
  const names = (province?.cities ?? [])
    .map((c) => c.replace(/(특별자치시|특별자치도|시|군)$/u, ""))
    .filter((n) => n.length >= 2 && n !== code)
    .sort((a, b) => b.length - a.length);
  CITY_NAMES_BY_CODE.set(code, names);
}

/** 장소 → 제목 순으로 시/군 이름 찾기 (예: "여수 진남경기장" → "여수") */
export function liveRegionCity(
  region: string | null | undefined,
  title?: string | null,
  location?: string | null,
): string | null {
  const code = normalizeLiveRegionCode(region);
  if (!code) return null;
  const names = CITY_NAMES_BY_CODE.get(code);
  if (!names || names.length === 0) return null;
  const haystacks = [location ?? "", title ?? ""].map((s) => s.replace(/\s+/g, ""));
  for (const hay of haystacks) {
    if (!hay) continue;
    for (const name of names) {
      if (hay.includes(name)) return name;
    }
  }
  return null;
}

/** 카드 지역 배지 — "전남 여수" · "경북 영주" · "서울" (지역 정보가 없으면 빈 문자열) */
export function liveRegionBadge(
  region: string | null | undefined,
  title?: string | null,
  location?: string | null,
  locale: string = "ko",
): string {
  const code = normalizeLiveRegionCode(region);
  if (!code) return "";
  const city = liveRegionCity(region, title, location);
  const ko = city ? `${code} ${city}` : code;
  return locale === "en" ? localizeLiveRegionBadge(code, city, "en", ko) : ko;
}

/** 검색어 매칭 — 대회명 · 지역(코드/묶음 라벨) · 장소 · 배지 (공백 무시, 대소문자 무시) */
export function liveRoomMatchesQuery(
  query: string,
  fields: {
    title: string;
    region?: string | null;
    location?: string | null;
    badge?: string;
    groupLabel?: string;
  },
): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const hay = [
    fields.title,
    fields.region ?? "",
    fields.location ?? "",
    fields.badge ?? "",
    fields.groupLabel ?? "",
  ]
    .join(" ")
    .toLowerCase()
    .replace(/\s+/g, "");

  // "전남 여수" 처럼 공백으로 나눈 검색어는 모두 포함해야 매칭(AND)
  const compact = query.trim().toLowerCase().replace(/\s+/g, "");
  if (hay.includes(compact)) return true;
  return tokens.every((t) => hay.includes(t.replace(/\s+/g, "")));
}
