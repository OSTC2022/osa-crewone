/**
 * 🌏 크루원 공용 마라톤 대회 일정 — 국가별(지구본에서 누른 지역별) 필터 순수 헬퍼
 *
 *  · React·DOM·`@/` 별칭 import 없음 — node 타입 스트리핑 단위 테스트
 *    (scripts/shared-marathon-country.test.mjs)가 그대로 import 한다.
 *  · 국가의 단일 소스는 지구본 스위처 쿠키(`crewone_country` → useI18n().country)다. 여기서는 그 값을 그대로 받아
 *    대회 행의 country 와 비교·집계만 한다.
 *  · 070 마이그레이션(crew_shared_marathons.country) 미적용 호환: DB 행에 country 가 없으면(undefined·null·미지값)
 *    모두 "KR" 로 읽는다 → 기존 대회 화면이 100% 그대로 유지된다.
 */

export const SHARED_MARATHON_COUNTRY_CODES = ["KR", "PH", "SG", "MY"] as const;
export type SharedMarathonCountry = (typeof SHARED_MARATHON_COUNTRY_CODES)[number];
/** 국가 칩 필터 값 — "ALL" 은 전체(글로벌) */
export type SharedMarathonCountryFilter = SharedMarathonCountry | "ALL";

/** country 컬럼이 없던 레거시 행(070 미적용)을 읽을 때의 기본 국가 */
export const SHARED_MARATHON_LEGACY_COUNTRY: SharedMarathonCountry = "KR";

export function isSharedMarathonCountry(value: unknown): value is SharedMarathonCountry {
  return typeof value === "string" && (SHARED_MARATHON_COUNTRY_CODES as readonly string[]).includes(value);
}

/**
 * DB `crew_shared_marathons.country` 값 정규화.
 *  · "PH" → "PH" (대소문자·공백 허용) · null·undefined·""·미지원 코드 → "KR"
 *  · 070 마이그레이션 전에는 row.country 자체가 undefined 이므로 그대로 "KR" 이 된다.
 */
export function normalizeSharedMarathonCountry(value: unknown): SharedMarathonCountry {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  return isSharedMarathonCountry(code) ? code : SHARED_MARATHON_LEGACY_COUNTRY;
}

/** DB `source_platform` 표시명 정규화 — 비어 있으면 null(배지 미표시), 과도하게 긴 값은 60자로 자른다 */
export function resolveSharedMarathonPlatform(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > 60 ? trimmed.slice(0, 60) : trimmed;
}

export type SharedMarathonCountryRow = {
  country?: string | null;
  source_platform?: string | null;
};

/** DB 행 → 화면용 국가·플랫폼 필드 (컬럼이 아예 없는 070 미적용 행에도 안전) */
export function sharedMarathonCountryFields(row: SharedMarathonCountryRow | null | undefined): {
  country: SharedMarathonCountry;
  source_platform: string | null;
} {
  return {
    country: normalizeSharedMarathonCountry(row?.country),
    source_platform: resolveSharedMarathonPlatform(row?.source_platform),
  };
}

export type SharedMarathonCountryCounts = Record<SharedMarathonCountryFilter, number>;

/** 국가 칩 건수 — 다가오는 대회(is_past=false)만 센다. 지난 대회는 칩 건수에서 빠진다. */
export function countSharedMarathonByCountry(
  events: ReadonlyArray<{ country?: string | null; is_past?: boolean }>,
): SharedMarathonCountryCounts {
  const counts: SharedMarathonCountryCounts = { ALL: 0, KR: 0, PH: 0, SG: 0, MY: 0 };
  for (const event of events) {
    if (event.is_past) continue;
    counts.ALL += 1;
    counts[normalizeSharedMarathonCountry(event.country)] += 1;
  }
  return counts;
}

/** 선택한 국가에 다가오는 대회가 0건인지 — 0건 폴백(안내 + 전체 보기 버튼) 표시 조건 */
export function isSharedMarathonCountryEmpty(
  counts: SharedMarathonCountryCounts,
  filter: SharedMarathonCountryFilter,
): boolean {
  if (filter === "ALL") return false;
  return (counts[filter] ?? 0) === 0;
}

/** 한국 시/도(region) select 는 KR 을 볼 때만 노출한다 — 해외 국가의 지역은 검색어로 찾는다 */
export function shouldShowSharedMarathonRegionFilter(filter: SharedMarathonCountryFilter): boolean {
  return filter === "KR";
}

export type SharedMarathonFilterableEvent = {
  country?: string | null;
  is_past: boolean;
  is_signed_up: boolean;
  region: string;
  distances: string[];
  title: string;
  location_label: string;
  organizer: string | null;
  event_date_label: string;
};

export type SharedMarathonFilterState = {
  /** 기본값은 지구본에서 고른 국가(useI18n().country) */
  country: SharedMarathonCountryFilter;
  /** KR 시/도 필터 — "전체" 또는 시/도·해외·기타 */
  region: string;
  /** 종목 필터 — "all" | "5km" | "10km" | "half" | "full" | 기타 거리 라벨 */
  distance: string;
  query: string;
  myOnly: boolean;
  includePast: boolean;
};

export const SHARED_MARATHON_DEFAULT_FILTERS: SharedMarathonFilterState = {
  country: SHARED_MARATHON_LEGACY_COUNTRY,
  region: "전체",
  distance: "all",
  query: "",
  myOnly: false,
  includePast: false,
};

/**
 * 대회 일정 필터 — 지난 대회 → 내 참여 → 국가 → (KR 한정) 지역 → 종목 → 검색어.
 *  · 국가 필터가 "ALL" 이 아니면 그 국가의 대회만 남는다(국가 없는 레거시 행은 KR).
 *  · 지역(시/도) 필터는 KR 을 볼 때만 적용한다 — 해외 국가·전체 보기에서는 도시명을 검색어로 찾는다.
 */
export function filterSharedMarathonEvents<T extends SharedMarathonFilterableEvent>(
  events: ReadonlyArray<T>,
  state: Partial<SharedMarathonFilterState>,
): T[] {
  const country = state.country ?? SHARED_MARATHON_DEFAULT_FILTERS.country;
  const region = state.region ?? SHARED_MARATHON_DEFAULT_FILTERS.region;
  const distance = state.distance ?? SHARED_MARATHON_DEFAULT_FILTERS.distance;
  const query = (state.query ?? "").trim().toLowerCase();
  const myOnly = Boolean(state.myOnly);
  const includePast = Boolean(state.includePast);
  const applyRegion = shouldShowSharedMarathonRegionFilter(country) && region !== "전체";

  return events.filter((event) => {
    if (!includePast && event.is_past) return false;
    if (myOnly && !event.is_signed_up) return false;
    if (country !== "ALL" && normalizeSharedMarathonCountry(event.country) !== country) return false;
    if (applyRegion) {
      if (region === "기타") {
        if (event.region && event.region !== "기타") return false;
      } else if (event.region !== region) {
        return false;
      }
    }
    if (distance !== "all" && !event.distances.includes(distance)) return false;
    if (query) {
      const hay = [
        event.title,
        event.location_label,
        event.region,
        event.organizer ?? "",
        event.event_date_label,
        event.distances.join(" "),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

/**
 * 시드 중복 제거용 제목 키 — 연도(20xx)·'제N회'·'국제'·'with'·구두점 제거(소문자).
 *  · lib/marathon-sync.ts 의 normalizeMarathonTitleKey 와 같은 규칙이지만, 이 모듈은 next/캐시·supabase 없이
 *    단독으로 import 되는 순수 모듈이라 여기에 둔다.
 */
export function normalizeSharedRaceTitleKey(title: string | null | undefined): string {
  return String(title ?? "")
    .toLowerCase()
    .replace(/&amp;/g, "&")
    .replace(/20\d{2}/g, "")
    .replace(/제\s*\d+\s*회/g, "")
    .replace(/국제/g, "")
    .replace(/\bwith\b/g, "")
    .replace(/[\s·・.,'"“”‘’()[\]{}&]/g, "")
    .trim();
}

/** 제목 키 유사 매칭 — 같거나, 짧은 쪽(6자 이상)이 긴 쪽에 포함되면 같은 대회(예: …Singapore 2027 ↔ …2027) */
export function sharedRaceTitleKeysMatch(leftKey: string, rightKey: string): boolean {
  if (!leftKey || !rightKey) return false;
  if (leftKey === rightKey) return true;
  const shorter = leftKey.length <= rightKey.length ? leftKey : rightKey;
  const longer = leftKey.length <= rightKey.length ? rightKey : leftKey;
  return shorter.length >= 6 && longer.includes(shorter);
}

export type SharedSeedDedupeEvent = {
  source_key?: string | null;
  registration_url?: string | null;
  /** 국가 코드(KR·PH·SG·MY) — 없으면 레거시 KR 로 본다 */
  country?: string | null;
  event_date?: string | null;
  title?: string | null;
};

/**
 * 정적 시드(PH·SG·MY 2027 대회) 중 DB 행에 아직 없는 것만 골라낸다.
 *  · 같은 source_key 가 이미 DB 에 있으면 DB 행이 우선(중복 카드 금지).
 *  · source_key 가 달라도 같은 공식 접수 URL 이 이미 DB 에 있으면 시드를 건너뛴다.
 *  · URL 이 달라도 같은 국가 + 같은 대회일 + 제목 유사면 같은 대회로 본다 — 2XU(시드 JustRunLah Connect vs RunSociety 실측
 *    2xurun.com)·Total Defence Challenge 처럼 시드와 자동 수집의 접수 URL 이 달라 카드가 2장 생기는 것을 막는다.
 *  · 제목이 2건 이상 겹치는 날(LEG 1·2·3 등)에도 같은 규칙으로 시드가 숨는다(자동 수집 쪽은 유일할 때만 매칭).
 *  · registration_url 이 없는 시드(접수처 미확인)는 URL 로는 중복 판정하지 않는다.
 */
export function filterUnlistedSeedEvents<
  TSeed extends SharedSeedDedupeEvent,
  TDb extends SharedSeedDedupeEvent,
>(dbEvents: ReadonlyArray<TDb>, seedEvents: ReadonlyArray<TSeed>): TSeed[] {
  const dbKeys = new Set<string>();
  const dbUrls = new Set<string>();
  /** key = `${국가}|${YYYY-MM-DD}` → 그 날 그 국가 DB 행들의 제목 키 */
  const dbTitleKeys = new Map<string, string[]>();
  for (const row of dbEvents) {
    if (row.source_key?.trim()) dbKeys.add(row.source_key.trim());
    if (row.registration_url?.trim()) dbUrls.add(row.registration_url.trim());
    const titleKey = normalizeSharedRaceTitleKey(row.title);
    const dateKey = typeof row.event_date === "string" ? row.event_date.trim().slice(0, 10) : "";
    if (!titleKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    const groupKey = `${normalizeSharedMarathonCountry(row.country)}|${dateKey}`;
    const list = dbTitleKeys.get(groupKey) ?? [];
    list.push(titleKey);
    dbTitleKeys.set(groupKey, list);
  }
  return seedEvents.filter((seed) => {
    if (seed.source_key && dbKeys.has(seed.source_key.trim())) return false;
    if (seed.registration_url && dbUrls.has(seed.registration_url.trim())) return false;
    const seedTitleKey = normalizeSharedRaceTitleKey(seed.title);
    const seedDate = typeof seed.event_date === "string" ? seed.event_date.trim().slice(0, 10) : "";
    if (seedTitleKey && /^\d{4}-\d{2}-\d{2}$/.test(seedDate)) {
      const candidates = dbTitleKeys.get(`${normalizeSharedMarathonCountry(seed.country)}|${seedDate}`);
      if (candidates?.some((dbKey) => sharedRaceTitleKeysMatch(dbKey, seedTitleKey))) return false;
    }
    return true;
  });
}
