/**
 * 🇵🇭 PH — Pinoy Fitness 어댑터 (2단계 · 자동 수집)
 *
 *  · 공개 WP REST `pf_event` 목록 + 각 대회 상세 HTML 의 schema.org `Event` JSON-LD 만 읽는다(GET 전용).
 *  · 목록은 `_fields=id,slug,link,title,excerpt,content,date,modified` 로 10배 절감(108KB/페이지 · 실측).
 *  · 증분: `modified_after=<마지막 성공 커서 - 1h>` 1회(페이지 수만큼) · 전수: `per_page=100&page=1..N`(실측 4페이지 323건).
 *  · 후보: 제목·슬러그·발췌·본문에 올해/내년 연도 토큰이 있는 항목만 상세를 읽는다(실측 112/112 정확 · 오탐 0).
 *  · 상세 JSON-LD: `Event` (실측 112/112 파싱 성공) — availability 는 전부 InStock 고정이라 접수 상태는 "unknown".
 *  · 페이스북 링크뿐인 12건은 registration_url/homepage_url 을 비우고(UI '공식 신청' 오해 방지) notes 에만 남긴다.
 *  · 예의: 상세 병렬 3 · 요청 시작 간 200ms · 25초 타임아웃 · 429/5xx 지수 백오프 3회 · 실패 항목은 기록 후 계속.
 */

import {
  buildGlobalRaceSourceKey,
  classifyGlobalRaceOfferUrl,
  extractSchemaEventJsonLd,
  firstGlobalRaceJsonLdItem,
  firstGlobalRaceJsonLdPlace,
  globalRacePlatformForUrl,
  normalizeGlobalRaceDateKey,
  normalizeGlobalRaceDistances,
  normalizeGlobalRaceRegionFromAddress,
  normalizeGlobalRaceTitle,
  shiftGlobalRaceCursorMinusHour,
  titleCaseGlobalRacePhrase,
} from "@/lib/global-race/normalize";
import type {
  GlobalRaceAdapter,
  GlobalRaceAdapterContext,
  GlobalRaceAdapterStats,
  GlobalRaceFetchResult,
  GlobalRaceJsonLdEvent,
  GlobalRaceRecord,
} from "@/lib/global-race/types";

export const PINOY_FITNESS_SOURCE_ID = "pinoyfitness";
export const PINOY_FITNESS_REST_URL = "https://www.pinoyfitness.com/wp-json/wp/v2/pf_event";
export const PINOY_FITNESS_HOMEPAGE = "https://www.pinoyfitness.com/calendar/";
const LIST_FIELDS = "id,slug,link,title,excerpt,content,date,modified";
const DETAIL_TIMEOUT_MS = 25_000;
const MAX_LIST_PAGES = 10;

export type PinoyFitnessRestItem = {
  id: number | string;
  slug: string;
  link: string;
  modified?: string;
  date?: string;
  title?: { rendered?: string };
  excerpt?: { rendered?: string };
  content?: { rendered?: string };
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 상세 요청 시작 간 최소 간격을 보장하는 예약 게이트 (동시 요청이어도 시작 시각이 겹치지 않는다) */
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

/** GET 텍스트 — 429/5xx·네트워크 오류는 1s → 2s 백오프로 최대 3회 시도, 그 외 4xx 는 즉시 실패 */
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

/** 상세 HTML 의 JSON-LD 들에서 schema.org `Event` 노드를 꺼낸다 (없으면 null) */
export function parsePinoyFitnessEventJsonLd(html: string): GlobalRaceJsonLdEvent | null {
  return extractSchemaEventJsonLd(html, ["Event"]);
}

/**
 * Pinoy Fitness REST 항목 + Event JSON-LD → GlobalRaceRecord (순수 함수).
 *  · startDate 가 없거나 이미 지난 대회(today 이전)면 null.
 *  · description 은 항상 "장소 · 거리목록 · 주최" 3토막(실측 112/112) → 거리·주최 파싱에 그대로 쓴다.
 */
export function normalizePinoyFitnessItem(
  item: PinoyFitnessRestItem,
  ld: GlobalRaceJsonLdEvent,
  today: string,
): GlobalRaceRecord | null {
  const eventDate = normalizeGlobalRaceDateKey(ld.startDate);
  if (!eventDate) return null;
  if (eventDate < today) return null;
  const endDateKey = normalizeGlobalRaceDateKey(ld.endDate);
  const endDate = endDateKey ?? null;

  const description = normalizeGlobalRaceTitle(ld.description ?? "");
  const descParts = description
    .split(" · ")
    .map((part) => part.trim())
    .filter(Boolean);
  const venueFromDesc = descParts[0] ?? "";
  const distanceFromDesc = descParts.length >= 2 ? descParts[1] : "";
  const organizerFromDesc = descParts.length >= 3 ? descParts[descParts.length - 1] : "";

  const location = firstGlobalRaceJsonLdPlace(ld.location);
  const address = location?.address ?? {};
  const venue = normalizeGlobalRaceTitle(location?.name || venueFromDesc);
  const localityRaw = normalizeGlobalRaceTitle(address.addressLocality ?? "");
  const localityDisplay = titleCaseGlobalRacePhrase(localityRaw);
  const isVirtual =
    location?.["@type"] === "VirtualLocation" ||
    localityRaw.toUpperCase() === "VIRTUAL" ||
    venue.toLowerCase() === "anywhere";
  const rawRegion = normalizeGlobalRaceTitle(address.addressRegion ?? "");
  const region =
    isVirtual || ["PH", "VIRTUAL", "NATIONWIDE"].includes(rawRegion.toUpperCase())
      ? ""
      : normalizeGlobalRaceRegionFromAddress(rawRegion, localityRaw);

  const locationParts: string[] = [];
  if (venue) locationParts.push(venue);
  if (!isVirtual && localityDisplay && localityDisplay.toLowerCase() !== venue.toLowerCase()) {
    locationParts.push(localityDisplay);
  }
  const locationLabel = locationParts.join(", ");

  const offers = firstGlobalRaceJsonLdItem(ld.offers);
  const offerUrl = normalizeGlobalRaceTitle(offers?.url ?? "") || null;
  const offerKind = classifyGlobalRaceOfferUrl(offerUrl);
  const organizerLd = firstGlobalRaceJsonLdItem(ld.organizer);
  const organizer =
    normalizeGlobalRaceTitle(organizerLd?.name ?? "") || normalizeGlobalRaceTitle(organizerFromDesc) || null;

  // 접수 URL 은 페이스북 등 소셜이면 비운다 — UI 가 registration_url ?? homepage_url 로 '공식 신청 ↗'을 그리므로.
  const isSocialOnly = offerKind === "social";
  const registrationUrl = isSocialOnly ? null : offerUrl;
  const homepageUrl = isSocialOnly ? null : offerUrl;

  const distanceTokens = distanceFromDesc ? distanceFromDesc.split(/[,\s]+/).filter(Boolean) : [];
  const distances = normalizeGlobalRaceDistances(distanceTokens);

  const noteParts: string[] = [];
  if (description) noteParts.push(description);
  if (endDate && endDate !== eventDate) noteParts.push(`Period ${eventDate} ~ ${endDate}`);
  if (isVirtual) noteParts.push("Virtual");
  if (isSocialOnly && offerUrl) {
    noteParts.push(`Registration link not confirmed (organizer: ${offerUrl})`);
  }

  return {
    source_key: buildGlobalRaceSourceKey("PH", PINOY_FITNESS_SOURCE_ID, item.slug),
    country: "PH",
    source: PINOY_FITNESS_SOURCE_ID,
    source_id: item.id,
    title: normalizeGlobalRaceTitle(ld.name || item.title?.rendered || ""),
    event_date: eventDate,
    end_date: endDate,
    location_label: locationLabel,
    region,
    distances,
    registration_url: registrationUrl,
    registration_url_kind: offerKind,
    detail_url: item.link,
    homepage_url: homepageUrl,
    organizer,
    source_platform: globalRacePlatformForUrl(offerUrl),
    // PF JSON-LD availability 는 항상 InStock → 접수 상태 추정 금지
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
}

function buildListUrl(page: number, modifiedAfter: string | null): string {
  const params = new URLSearchParams({
    per_page: "100",
    page: String(page),
    _fields: LIST_FIELDS,
  });
  if (modifiedAfter) params.set("modified_after", modifiedAfter);
  return `${PINOY_FITNESS_REST_URL}?${params.toString()}`;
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

function candidateYearPattern(todayKst: string): RegExp {
  const year = Number(todayKst.slice(0, 4));
  const years = Number.isFinite(year) ? [year, year + 1] : [];
  return new RegExp(`\\b(?:${years.join("|")})\\b`);
}

function maxModified(items: readonly PinoyFitnessRestItem[]): string | null {
  let max = "";
  for (const item of items) {
    const value = typeof item.modified === "string" ? item.modified.trim() : "";
    if (value && value > max) max = value;
  }
  return max || null;
}

export async function fetchPinoyFitnessUpcoming(ctx: GlobalRaceAdapterContext): Promise<GlobalRaceFetchResult> {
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

  // 증분 커서: 마지막 성공 시각 - 1h (경계에서 올라온 수정분 누락 방지). forceFull 이면 null → 전수.
  const modifiedAfter = ctx.forceFull ? null : shiftGlobalRaceCursorMinusHour(ctx.cursor);

  // 1) 목록 — 전수면 x-wp-totalpages 만큼, 증분이면 modified_after 결과 페이지들(최대 10페이지)
  const items: PinoyFitnessRestItem[] = [];
  const seenIds = new Set<string>();
  let totalPages = 1;
  for (let page = 1; page <= totalPages && page <= MAX_LIST_PAGES; page += 1) {
    if (page > 1) await sleep(ctx.minDelayMs);
    const url = buildListUrl(page, modifiedAfter);
    let text: string;
    let headers: Headers;
    try {
      const response = await fetchTextWithRetry(fetchImpl, url, listHeaders, "Pinoy Fitness 목록");
      text = response.text;
      headers = response.headers;
    } catch (error) {
      if (page === 1) throw error;
      stats.errors.push({ url, reason: error instanceof Error ? error.message : String(error) });
      break;
    }
    stats.listRequests += 1;
    if (page === 1) {
      const parsedTotalPages = Number(headers.get("x-wp-totalpages") ?? "1");
      totalPages = Number.isFinite(parsedTotalPages) && parsedTotalPages > 0 ? parsedTotalPages : 1;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      stats.errors.push({ url, reason: "목록 JSON 파싱 실패" });
      if (page === 1) throw new Error("Pinoy Fitness 목록 JSON 파싱 실패");
      break;
    }
    if (!Array.isArray(parsed) || parsed.length === 0) break;
    for (const raw of parsed as PinoyFitnessRestItem[]) {
      const id = String(raw?.id ?? "");
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);
      items.push(raw);
    }
  }
  stats.scanned = items.length;
  const nextCursor = maxModified(items);

  // 2) 후보 — 제목·슬러그·발췌·본문에 올해/내년 연도 토큰이 있는 항목만 상세를 읽는다
  const yearRe = candidateYearPattern(ctx.todayKst);
  const candidates = items.filter((item) => {
    const blob = [
      item.title?.rendered ?? "",
      item.slug ?? "",
      item.excerpt?.rendered ?? "",
      item.content?.rendered ?? "",
    ].join(" ");
    return yearRe.test(blob);
  });
  stats.candidates = candidates.length;

  // 3) 상세 — 병렬 ctx.concurrency(기본 3) · 시작 간 ctx.minDelayMs(기본 200ms) · 요청 상한
  const detailCap = Math.max(
    0,
    Math.min(candidates.length, ctx.maxDetailRequests, pinoyFitnessAdapter.crawlPolicy.maxDetailRequestsPerRun),
  );
  const queued = candidates.slice(0, detailCap);
  const records: Array<GlobalRaceRecord | null> = new Array(queued.length).fill(null);
  const gate = createDelayGate(ctx.minDelayMs);

  await runWithConcurrency(queued, ctx.concurrency, async (item, index) => {
    try {
      await gate();
      const { text } = await fetchTextWithRetry(fetchImpl, item.link, detailHeaders, "Pinoy Fitness 상세");
      stats.detailRequests += 1;
      const ld = parsePinoyFitnessEventJsonLd(text);
      if (!ld) {
        stats.errors.push({ url: item.link, reason: "no Event JSON-LD" });
        return;
      }
      const record = normalizePinoyFitnessItem(item, ld, ctx.todayKst);
      if (!record) {
        stats.skippedPast += 1;
        return;
      }
      records[index] = record;
    } catch (error) {
      stats.errors.push({ url: item.link, reason: error instanceof Error ? error.message : String(error) });
    }
  });

  const upcoming = records.filter((record): record is GlobalRaceRecord => Boolean(record));
  stats.upcoming = upcoming.length;
  ctx.log("pinoyfitness fetch", {
    scanned: stats.scanned,
    candidates: stats.candidates,
    details: stats.detailRequests,
    upcoming: stats.upcoming,
    errors: stats.errors.length,
    modifiedAfter,
  });

  return {
    sourceId: PINOY_FITNESS_SOURCE_ID,
    country: "PH",
    records: upcoming,
    stats,
    nextCursor,
  };
}

export const pinoyFitnessAdapter: GlobalRaceAdapter = {
  id: PINOY_FITNESS_SOURCE_ID,
  country: "PH",
  label: "Pinoy Fitness",
  homepage: PINOY_FITNESS_HOMEPAGE,
  stage: 2,
  enabled: true,
  crawlPolicy: {
    robots: "allow",
    minDelayMs: 200,
    maxDetailRequestsPerRun: 150,
  },
  fetchUpcoming: fetchPinoyFitnessUpcoming,
};

