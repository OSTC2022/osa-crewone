/**
 * /my-plan 「내 대회 설정」 — 공용 대회(crew_shared_marathons) 이름 입력 연관검색 순수 로직
 *
 *  · 메인 대회 이름(직접 입력) · 서브 대회 이름 입력칸에서 공용 대회 목록(서버가 내려 준 raceOptions)을
 *    공백 무시 부분 일치로 걸러 최대 8개 돌려준다 (예: "수원경기" → "2027 수원 경기 10km 마라톤").
 *  · 1순위: 공백을 지운 검색어가 통째로 포함(또는 검색어 토큰이 모두 포함) — 2순위: 글자 순서 일치(부분 타이핑 보정).
 *  · 서브 대회 모드(sub): 서버 저장 규칙과 같게 **메인 대회 날짜보다 앞선 대회**만 · **메인 대회 자신은 제외** ·
 *    이미 다른 서브 대회에 넣은 날짜(excludeDates)도 제외한다.
 *  · 고른 대회의 종목(distances: full/half/10km/5km)을 회원 설정의 종목 키로 바꿔 준다.
 *  · 부수효과 없음 — 클라이언트 컴포넌트 · 단위 테스트 공용.
 */

export type RaceSearchOption = {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  region: string | null;
  distances: string[];
};

export type RaceSearchMode = "main" | "sub";

/** 메인 대회 종목 키 — lib/training-plan-race-setup.ts 의 RaceSetupEvent 와 동일 */
export type RaceSearchEventKey = "full" | "half" | "10k";

/** 서브 대회 종목 키 — lib/training-plan-race-setup.ts 의 SubRaceDistance 와 동일 */
export type RaceSearchSubDistance = "10k" | "half" | "other";

export type RaceSearchFilters = {
  mode?: RaceSearchMode;
  /** 메인 대회 날짜(YYYY-MM-DD) — sub 모드에서 이 날짜 당일·이후 대회는 제외 */
  mainDate?: string | null;
  /** 메인 대회 id — sub 모드에서 같은 대회 제외 */
  mainRaceId?: string | null;
  /** 메인 대회 이름 — id 가 없어도 같은 날 · 같은 이름이면 sub 모드에서 제외 */
  mainName?: string | null;
  /** 이미 다른 서브 대회에 배정된 날짜들 — sub 모드에서 제외 */
  excludeDates?: readonly string[] | null;
  /** 최대 결과 수 (기본 8 · 최대 20) */
  limit?: number;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_LIMIT = 8;

/** 소문자 + 공백 전부 제거 — "수원 경기" · "수원경기" · "수원  경기 " 모두 같은 키 */
function compactText(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/\s+/g, "");
}

/** 검색어 정규화(소문자 · 공백 제거) — 단위 테스트·호출부 공용 */
export function normalizeRaceQuery(value: unknown): string {
  return compactText(value);
}

function queryTokens(value: unknown): string[] {
  return String(value ?? "")
    .toLowerCase()
    .split(/\s+/)
    .map((token) => token.replace(/\s+/g, ""))
    .filter(Boolean)
    .slice(0, 4);
}

/** 검색어 글자가 순서대로 모두 들어 있는지 (예: "수원경기" ⊂ "수원시경기마라톤") */
function isOrderedSubsequence(needle: string, haystack: string): boolean {
  if (!needle) return false;
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j += 1) {
    if (haystack[j] === needle[i]) i += 1;
  }
  return i === needle.length;
}

/** 0 = 불일치 · 1 = 부분 일치(공백 무시) · 2 = 글자 순서 일치(2순위) */
function matchTier(compactQuery: string, tokens: readonly string[], haystack: string): 0 | 1 | 2 {
  if (!compactQuery) return 1;
  if (haystack.includes(compactQuery)) return 1;
  if (tokens.length > 0 && tokens.every((token) => haystack.includes(token))) return 1;
  if (isOrderedSubsequence(compactQuery, haystack)) return 2;
  return 0;
}

function normalizeOption(option: RaceSearchOption | null | undefined): RaceSearchOption | null {
  if (!option) return null;
  const id = String(option.id ?? "").trim();
  const title = String(option.title ?? "").trim();
  const date = String(option.date ?? "").slice(0, 10);
  if (!id || !title || !DATE_RE.test(date)) return null;
  return {
    id,
    title,
    date,
    region: option.region?.trim() || null,
    distances: Array.isArray(option.distances) ? option.distances.map((d) => String(d)) : [],
  };
}

/**
 * 공용 대회 목록에서 검색어에 맞는 대회를 골라 날짜 오름차순으로 돌려준다.
 *  · 빈 검색어면 (필터를 통과한) 다가오는 대회를 날짜순으로 그대로 보여 준다.
 */
export function searchRaceOptions(
  options: readonly RaceSearchOption[] | null | undefined,
  query: string | null | undefined,
  filters: RaceSearchFilters = {},
): RaceSearchOption[] {
  const mode: RaceSearchMode = filters.mode === "sub" ? "sub" : "main";
  const limitRaw = Number(filters.limit);
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(20, Math.floor(limitRaw)) : DEFAULT_LIMIT;

  const mainDateRaw = String(filters.mainDate ?? "").slice(0, 10);
  const mainDate = DATE_RE.test(mainDateRaw) ? mainDateRaw : "";
  const mainId = String(filters.mainRaceId ?? "").trim();
  const mainTitleKey = compactText(filters.mainName);
  const blockedDates = new Set(
    (filters.excludeDates ?? [])
      .map((d) => String(d ?? "").slice(0, 10))
      .filter((d) => DATE_RE.test(d)),
  );

  const compactQuery = compactText(query);
  const tokens = queryTokens(query);

  const primary: RaceSearchOption[] = [];
  const secondary: RaceSearchOption[] = [];

  for (const raw of options ?? []) {
    const option = normalizeOption(raw);
    if (!option) continue;

    if (mode === "sub") {
      if (mainDate && option.date >= mainDate) continue;
      if (mainId && option.id === mainId) continue;
      if (mainTitleKey && compactText(option.title) === mainTitleKey && (!mainDate || option.date === mainDate)) continue;
      if (blockedDates.has(option.date)) continue;
    }

    const haystack = compactText(`${option.title} ${option.region ?? ""}`);
    const tier = matchTier(compactQuery, tokens, haystack);
    if (tier === 1) primary.push(option);
    else if (tier === 2) secondary.push(option);
  }

  const byDate = (a: RaceSearchOption, b: RaceSearchOption) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.title.localeCompare(b.title, "ko");
  };
  primary.sort(byDate);
  secondary.sort(byDate);
  return [...primary, ...secondary].slice(0, limit);
}

/** 공용 대회 종목 id 들을 정규 키(full · half · 10km · 5km …) 집합으로 */
export function normalizeRaceDistanceKeys(distances: readonly string[] | null | undefined): Set<string> {
  const keys = new Set<string>();
  for (const raw of distances ?? []) {
    const value = String(raw ?? "")
      .toLowerCase()
      .replace(/\s+/g, "");
    if (!value) continue;
    if (value === "10k" || value === "10km" || value === "10") keys.add("10km");
    else if (value === "5k" || value === "5km") keys.add("5km");
    else if (value === "half" || value === "하프") keys.add("half");
    else if (value === "full" || value === "풀" || value === "풀코스") keys.add("full");
    else keys.add(value);
  }
  return keys;
}

/**
 * 메인 대회 종목 자동 선택 — 지금 고른 종목이 이 대회에 있으면 유지, 없으면 풀 → 하프 → 10km 순.
 *  · 이 대회에 맞는 종목이 하나도 없으면 null (호출부에서 기존 종목 유지)
 */
export function mainEventForDistances(
  distances: readonly string[] | null | undefined,
  current?: RaceSearchEventKey | null,
): RaceSearchEventKey | null {
  const keys = normalizeRaceDistanceKeys(distances);
  if (current) {
    const currentKey = current === "10k" ? "10km" : current;
    if (keys.has(currentKey)) return current;
  }
  if (keys.has("full")) return "full";
  if (keys.has("half")) return "half";
  if (keys.has("10km")) return "10k";
  return null;
}

/**
 * 서브 대회 종목 자동 선택 — 튠업 레이스는 짧은 종목부터: 10km → 하프 → 그 외(기타).
 */
export function subDistanceForDistances(distances: readonly string[] | null | undefined): RaceSearchSubDistance {
  const keys = normalizeRaceDistanceKeys(distances);
  if (keys.has("10km")) return "10k";
  if (keys.has("half")) return "half";
  return "other";
}

/** 검색 결과 줄에 보여 줄 종목 라벨 — "풀 · 하프 · 10km" (없으면 빈 문자열) */
export function formatRaceDistanceLabels(distances: readonly string[] | null | undefined): string {
  const keys = normalizeRaceDistanceKeys(distances);
  const labels: Record<string, string> = { full: "풀", half: "하프", "10km": "10km", "5km": "5km" };
  const ordered = ["full", "half", "10km", "5km"].filter((k) => keys.has(k)).map((k) => labels[k]);
  const extra = [...keys].filter((k) => !(k in labels));
  return [...ordered, ...extra].join(" · ");
}
