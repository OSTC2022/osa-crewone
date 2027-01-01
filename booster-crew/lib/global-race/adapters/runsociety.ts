/**
 * 🇸🇬 SG — RunSociety 어댑터 (2단계 · 자동 수집)
 *
 *  · 공개 WP REST `event` 를 `ecountry=739`(Singapore) + `search=<연도>` 로 조회하고(실측 2027 = 6건 · 2028 = 0건),
 *    각 대회 상세 HTML 의 schema.org `SportsEvent` JSON-LD 와 본문 산문에서 정보를 꺼낸다(GET 전용).
 *  · 증분: 연도 검색 결과 ∪ `modified_after=<마지막 성공 커서 - 1h>` (국가 필터 함께) — 설계 §6.4 그대로.
 *  · 채택 조건: startDate ≥ today **그리고** (addressCountry 가 Singapore 또는 location.@type = VirtualLocation).
 *    국가 필터만으로는 `search=2027` 에 섞이는 아이슬란드·호주 대회(실측 2건)를 막을 수 없어 주소까지 확인한다.
 *  · organizer.name 은 대회명을 그대로 복사한 값(실측 6/6) → 대회명과 같으면 null.
 *  · 거리는 JSON-LD 에 없어 본문에서 "거리 토큰이 처음 나오는 문장"만 파싱(실측 6/6 적중).
 *  · 접수 URL: 본문에 regist/signup/entry 링크가 있으면 1순위(2XU → 2xurun.com/registration/), 없으면 offers.url(주최 공식 홈).
 *  · availability 는 전부 InStock 고정 → 접수 상태는 "unknown".
 */

import {
  buildGlobalRaceSourceKey,
  classifyGlobalRaceOfferUrl,
  decodeGlobalRaceHtml,
  extractFirstDistanceSentence,
  extractSchemaEventJsonLd,
  firstGlobalRaceJsonLdItem,
  firstGlobalRaceJsonLdPlace,
  globalRacePlatformForUrl,
  normalizeGlobalRaceDateKey,
  normalizeGlobalRaceDistances,
  normalizeGlobalRaceTitle,
  normalizeGlobalRaceTitleKey,
  parseGlobalRaceDistanceTokens,
  shiftGlobalRaceCursorMinusHour,
} from "@/lib/global-race/normalize";
import type {
  GlobalRaceAdapter,
  GlobalRaceAdapterContext,
  GlobalRaceAdapterStats,
  GlobalRaceFetchResult,
  GlobalRaceJsonLdEvent,
  GlobalRaceRecord,
} from "@/lib/global-race/types";

export const RUNSOCIETY_SOURCE_ID = "runsociety";
export const RUNSOCIETY_REST_URL = "https://www.runsociety.com/wp-json/wp/v2/event";
export const RUNSOCIETY_HOMEPAGE = "https://www.runsociety.com/running-events-in-singapore/";
/** RunSociety ecountry 택소노미 — Singapore term id (실측) */
export const RUNSOCIETY_SINGAPORE_ECOUNTRY = "739";
const LIST_FIELDS = "id,slug,link,title,excerpt,content,date,modified,ecountry";
const DETAIL_TIMEOUT_MS = 25_000;
const MAX_LIST_PAGES = 5;
/** 본문 링크에서 접수 URL 후보로 쓰지 않는 도메인 */
const BODY_LINK_EXCLUDED_HOSTS = [
  "runsociety.com",
  "facebook.com",
  "instagram.com",
  "twitter.com",
  "youtube.com",
  "youtu.be",
  "x.com",
  "wa.me",
  "t.me",
];
const REGISTRATION_LINK_RE = /regist|signup|sign-up|entry/i;

export type RunSocietyRestItem = {
  id: number | string;
  slug: string;
  link: string;
  modified?: string;
  date?: string;
  title?: { rendered?: string };
  excerpt?: { rendered?: string };
  content?: { rendered?: string };
  ecountry?: number[];
};

export type RunSocietyRejection = "invalid-date" | "past" | "non-country";
export type RunSocietyNormalizeResult =
  | { ok: true; record: GlobalRaceRecord }
  | { ok: false; reason: RunSocietyRejection };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createDelayGate(minDelayMs: number): () => Promise<void> {
  let nextAt = 0;
  return async () => {
    const now = Date.now();
    const scheduled = Math.max(now, nextAt);
    nextAt = scheduled + minDelayMs;
    if (scheduled > now) await sleep(scheduled - now);
  };
}

async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const size = Math.max(1, Math.min(Math.max(1, limit), items.length));
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (true) {
        const index = cursor;
        cursor += 1;
        if (index >= items.length) return;
        await worker(items[index], index);
      }
    }),
  );
}

async function fetchTextWithRetry(
  fetchImpl: typeof fetch,
  url: string,
  headers: Record<string, string>,
  label: string,
): Promise<{ text: string; headers: Headers }> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let retryable = false;
    try {
      const response = await fetchImpl(url, {
        method: "GET",
        redirect: "follow",
        cache: "no-store",
        headers,
        signal: AbortSignal.timeout(DETAIL_TIMEOUT_MS),
      });
      if (response.ok) {
        const text = await response.text();
        return { text, headers: response.headers };
      }
      lastError = new Error(`${label} 응답 오류 (${response.status})`);
      retryable = response.status === 429 || response.status >= 500;
    } catch (error) {
      lastError = error;
      retryable = true;
    }
    if (!retryable || attempt >= 2) break;
    await sleep(1000 * (attempt + 1));
  }
  throw lastError instanceof Error ? lastError : new Error(`${label} 요청 실패`);
}

/** 상세 HTML 의 JSON-LD 들에서 schema.org `SportsEvent` 노드를 꺼낸다 (없으면 null) */
export function parseRunSocietySportsEventJsonLd(html: string): GlobalRaceJsonLdEvent | null {
  return extractSchemaEventJsonLd(html, ["SportsEvent"]);
}

function htmlToPlainText(html: string): string {
  return decodeGlobalRaceHtml(String(html ?? "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function isExcludedBodyLink(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return BODY_LINK_EXCLUDED_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return true;
  }
}

/** 본문 HTML 에서 외부 링크만(소셜·RunSociety 내부 제외) 꺼낸다 */
function extractBodyLinks(html: string): string[] {
  const links: string[] = [];
  const re = /href=["'](https?:\/\/[^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html ?? ""))) {
    const url = decodeGlobalRaceHtml(match[1]).trim();
    if (!url || isExcludedBodyLink(url)) continue;
    if (!links.includes(url)) links.push(url);
  }
  return links;
}

/**
 * RunSociety REST 항목 + SportsEvent JSON-LD + 본문 → GlobalRaceRecord (순수 함수).
 *  · 날짜 없음 → invalid-date · 이미 지난 대회 → past · 싱가포르/버추얼이 아님 → non-country.
 */
export function normalizeRunSocietyItem(
  item: RunSocietyRestItem,
  ld: GlobalRaceJsonLdEvent,
  today: string,
): RunSocietyNormalizeResult {
  const eventDate = normalizeGlobalRaceDateKey(ld.startDate);
  if (!eventDate) return { ok: false, reason: "invalid-date" };
  if (eventDate < today) return { ok: false, reason: "past" };
  const endDate = normalizeGlobalRaceDateKey(ld.endDate);

  const location = firstGlobalRaceJsonLdPlace(ld.location);
  const isVirtual = location?.["@type"] === "VirtualLocation";
  const countryText = String(location?.address?.addressCountry ?? "")
    .trim()
    .toLowerCase();
  const isSingapore = countryText === "singapore" || countryText === "sg" || isVirtual;
  if (!isSingapore) return { ok: false, reason: "non-country" };

  const offers = firstGlobalRaceJsonLdItem(ld.offers);
  const offerUrl = normalizeGlobalRaceTitle(offers?.url ?? "") || null;

  const bodyHtml = item.content?.rendered ?? "";
  const bodyText = htmlToPlainText(bodyHtml);
  const distances = normalizeGlobalRaceDistances(
    parseGlobalRaceDistanceTokens(extractFirstDistanceSentence(bodyText)),
  );
  const regLike = extractBodyLinks(bodyHtml).find((url) => REGISTRATION_LINK_RE.test(url)) ?? null;
  const registrationUrl = regLike ?? offerUrl;

  const title = normalizeGlobalRaceTitle(ld.name || item.title?.rendered || "");
  const venue = isVirtual ? "Virtual (anywhere)" : normalizeGlobalRaceTitle(location?.name ?? "");
  const locationLabel = [venue, isVirtual ? "" : "Singapore"].filter(Boolean).join(", ");

  const organizerName = normalizeGlobalRaceTitle(firstGlobalRaceJsonLdItem(ld.organizer)?.name ?? "");
  // organizer.name 이 대회명을 그대로 복사한 값이면 주최 정보가 아니다(실측 6/6)
  const organizer =
    organizerName && normalizeGlobalRaceTitleKey(organizerName) !== normalizeGlobalRaceTitleKey(title)
      ? organizerName
      : null;

  const noteParts: string[] = [];
  if (endDate && endDate !== eventDate) noteParts.push(`Period ${eventDate} ~ ${endDate}`);

  const record: GlobalRaceRecord = {
    source_key: buildGlobalRaceSourceKey("SG", RUNSOCIETY_SOURCE_ID, item.slug),
    country: "SG",
    source: RUNSOCIETY_SOURCE_ID,
    source_id: item.id,
    title,
    event_date: eventDate,
    end_date: endDate,
    location_label: locationLabel,
    region: "Singapore",
    distances,
    registration_url: registrationUrl,
    registration_url_kind: classifyGlobalRaceOfferUrl(registrationUrl),
    detail_url: item.link,
    homepage_url: offerUrl,
    organizer,
    source_platform: globalRacePlatformForUrl(registrationUrl) ?? globalRacePlatformForUrl(offerUrl),
    // RS availability 는 항상 InStock → 접수 상태 추정 금지
    status: "unknown",
    registration_period: null,
    registration_end_date: null,
    notes: noteParts.join(" · "),
    latitude: null,
    longitude: null,
    evidence_url: item.link,
    source_updated_at: item.modified ?? null,
    virtual: isVirtual,
  };
  return { ok: true, record };
}

function buildListUrl(params: { year?: string; modifiedAfter?: string | null; page: number }): string {
  const search = new URLSearchParams({
    ecountry: RUNSOCIETY_SINGAPORE_ECOUNTRY,
    per_page: "100",
    page: String(params.page),
    _fields: LIST_FIELDS,
  });
  if (params.year) search.set("search", params.year);
  if (params.modifiedAfter) search.set("modified_after", params.modifiedAfter);
  return `${RUNSOCIETY_REST_URL}?${search.toString()}`;
}

function emptyStats(): GlobalRaceAdapterStats {
  return {
    listRequests: 0,
    detailRequests: 0,
    scanned: 0,
    candidates: 0,
    upcoming: 0,
    skippedPast: 0,
    skippedNonCountry: 0,
    errors: [],
  };
}

function maxModified(items: readonly RunSocietyRestItem[]): string | null {
  let max = "";
  for (const item of items) {
    const value = typeof item.modified === "string" ? item.modified.trim() : "";
    if (value && value > max) max = value;
  }
  return max || null;
}

export async function fetchRunSocietyUpcoming(ctx: GlobalRaceAdapterContext): Promise<GlobalRaceFetchResult> {
  const fetchImpl = ctx.fetchImpl ?? fetch;
  const stats = emptyStats();
  const listHeaders = {
    "User-Agent": ctx.userAgent,
    Accept: "application/json,text/html;q=0.9,*/*;q=0.8",
  };
  const detailHeaders = {
    "User-Agent": ctx.userAgent,
    Accept: "text/html,application/xhtml+xml",
  };

  const startYear = Number(ctx.todayKst.slice(0, 4));
  const years = Number.isFinite(startYear) ? [startYear, startYear + 1] : [];
  let modifiedAfter: string | null = null;
  if (!ctx.forceFull) modifiedAfter = shiftGlobalRaceCursorMinusHour(ctx.cursor);

  // 1) 목록 — 연도별 `search=<연도>` + (증분이면) `modified_after` 결과의 합집합 (id 기준 중복 제거)
  const queries: Array<{ year?: string; modifiedAfter?: string | null }> = [];
  for (const year of years) queries.push({ year: String(year) });
  if (modifiedAfter) queries.push({ modifiedAfter });

  const byId = new Map<string, RunSocietyRestItem>();
  for (const query of queries) {
    let page = 1;
    let totalPages = 1;
    while (page <= totalPages && page <= MAX_LIST_PAGES) {
      const url = buildListUrl({ ...query, page });
      try {
        const { text, headers } = await fetchTextWithRetry(fetchImpl, url, listHeaders, "RunSociety 목록");
        stats.listRequests += 1;
        if (page === 1) {
          const parsedTotalPages = Number(headers.get("x-wp-totalpages") ?? "1");
          totalPages = Number.isFinite(parsedTotalPages) && parsedTotalPages > 1 ? parsedTotalPages : 1;
        }
        const parsed: unknown = JSON.parse(text);
        if (!Array.isArray(parsed) || parsed.length === 0) break;
        for (const raw of parsed as RunSocietyRestItem[]) {
          const id = String(raw?.id ?? "");
          if (!id || byId.has(id)) continue;
          byId.set(id, raw);
        }
      } catch (error) {
        // 연도 검색 1개가 실패해도 나머지 질의는 계속한다 — 모두 실패하면 아래에서 throw
        stats.errors.push({ url, reason: error instanceof Error ? error.message : String(error) });
        break;
      }
      page += 1;
    }
  }
  // 목록 질의가 전부 실패하면 그 소스 실패로 올린다(부분 실패는 errors 에 남기고 계속)
  if (stats.listRequests === 0) {
    throw new Error(stats.errors[0]?.reason ?? "RunSociety 목록 요청 실패");
  }

  const items = [...byId.values()];
  stats.scanned = items.length;
  stats.candidates = items.length;
  const nextCursor = maxModified(items);

  // 2) 상세 — 병렬 ctx.concurrency(기본 2) · 시작 간 ctx.minDelayMs · 요청 상한
  const detailCap = Math.max(
    0,
    Math.min(items.length, ctx.maxDetailRequests, runSocietyAdapter.crawlPolicy.maxDetailRequestsPerRun),
  );
  const queued = items.slice(0, detailCap);
  const records: Array<GlobalRaceRecord | null> = new Array(queued.length).fill(null);
  const gate = createDelayGate(ctx.minDelayMs);

  await runWithConcurrency(queued, ctx.concurrency, async (item, index) => {
    try {
      await gate();
      const { text } = await fetchTextWithRetry(fetchImpl, item.link, detailHeaders, "RunSociety 상세");
      stats.detailRequests += 1;
      const ld = parseRunSocietySportsEventJsonLd(text);
      if (!ld) {
        stats.errors.push({ url: item.link, reason: "no SportsEvent JSON-LD" });
        return;
      }
      const normalized = normalizeRunSocietyItem(item, ld, ctx.todayKst);
      if (!normalized.ok) {
        if (normalized.reason === "past") stats.skippedPast += 1;
        else if (normalized.reason === "non-country") stats.skippedNonCountry += 1;
        return;
      }
      records[index] = normalized.record;
    } catch (error) {
      stats.errors.push({ url: item.link, reason: error instanceof Error ? error.message : String(error) });
    }
  });

  const upcoming = records.filter((record): record is GlobalRaceRecord => Boolean(record));
  stats.upcoming = upcoming.length;
  ctx.log("runsociety fetch", {
    scanned: stats.scanned,
    details: stats.detailRequests,
    upcoming: stats.upcoming,
    errors: stats.errors.length,
    modifiedAfter,
  });

  return {
    sourceId: RUNSOCIETY_SOURCE_ID,
    country: "SG",
    records: upcoming,
    stats,
    nextCursor,
  };
}

export const runSocietyAdapter: GlobalRaceAdapter = {
  id: RUNSOCIETY_SOURCE_ID,
  country: "SG",
  label: "RunSociety",
  homepage: RUNSOCIETY_HOMEPAGE,
  stage: 2,
  enabled: true,
  crawlPolicy: {
    robots: "allow",
    minDelayMs: 200,
    maxDetailRequestsPerRun: 60,
  },
  fetchUpcoming: fetchRunSocietyUpcoming,
};
