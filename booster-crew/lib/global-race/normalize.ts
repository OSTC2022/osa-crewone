/**
 * 🌏 해외 대회 자동 수집 — 정규화 순수 함수 모음 (크루원 CrewOne)
 *
 *  · React·DOM·`@/` 별칭·Node 전용 모듈 import 없음 — node 타입 스트리핑 단위 테스트
 *    (scripts/global-race-adapters.test.mjs)가 그대로 import 한다.
 *  · 2027-01-01 드라이런(scratch/global-race-cron/dryrun-ph-sg.py)이 실제 공개 응답(PH 112건 · SG 6건)으로
 *    검증한 규칙을 그대로 옮겼다. 표본 fixture 는 scripts/fixtures/global-race/ 에 있다.
 *  · 원칙: 거리·지역·접수 URL 을 "추정"하지 않는다. 접수 상태(open)도 지어내지 않는다(두 소스 모두 InStock 고정).
 */

import type { GlobalRaceJsonLdEvent, GlobalRaceJsonLdPlace, GlobalRaceUrlKind } from "@/lib/global-race/types";

/** 크루원 표준 종목(5km/10km/half/full) + 그 외 거리는 "16KM" 같은 라벨로 유지 */
export const STANDARD_GLOBAL_RACE_DISTANCES = ["5km", "10km", "half", "full"] as const;

/**
 * 접수 URL 도메인 → 접수 플랫폼 표시명(source_platform 배지).
 * 실측(2027-01-01)에서 확인한 도메인만 넣는다. 새 플랫폼은 도메인 한 줄 추가로 확장.
 */
export const GLOBAL_RACE_PLATFORM_BY_HOST: Record<string, string> = {
  "myruntime.com": "MyRuntime",
  "raceroster.com": "Race Roster",
  "racemeister.com": "RaceMeister",
  "njuko.com": "NJUKO",
  "veent.net": "Veent",
  "active.com": "ACTIVE",
  "quickbib.fit": "Quickbib",
  "run711.com": "Run711",
  "teammalaya.org": "Team Malaya",
  "onepa.gov.sg": "ONE PA",
  "2xurun.com": "2XU official",
  "docs.google.com": "Google Forms",
  "forms.gle": "Google Forms",
};

/** 접수·공식 페이지로 쓰면 안 되는 소셜 도메인 (UI 가 '공식 신청 ↗'으로 그리므로 링크를 비운다) */
const SOCIAL_HOSTS = ["facebook.com", "fb.com", "instagram.com", "x.com", "twitter.com"];
/** 구글폼·구글사이트 접수 */
const FORM_HOSTS = ["docs.google.com", "forms.gle", "sites.google.com"];

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  middot: "·",
  times: "×",
  deg: "°",
};

function fromCodePointSafe(code: number): string {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return "";
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
}

/** HTML 엔티티 디코드 + nbsp → 공백 (DS가 준 `&#8211;` · `&amp;` · `&#038;` 류) */
export function decodeGlobalRaceHtml(input: unknown): string {
  return String(input ?? "")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => fromCodePointSafe(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => fromCodePointSafe(Number(dec)))
    .replace(/&([a-zA-Z][a-zA-Z0-9]+);/g, (match, name: string) => NAMED_HTML_ENTITIES[name.toLowerCase()] ?? match)
    .replace(/\u00a0/g, " ");
}

/** 제목·문구 정규화 — 엔티티 디코드 + 연속 공백 정리 */
export function normalizeGlobalRaceTitle(input: unknown): string {
  return decodeGlobalRaceHtml(input).replace(/\s+/g, " ").trim();
}

/**
 * WP `modified` 커서("2026-12-21T19:53:02" — 사이트 로컬 시각, 타임존 표기 없음)에서 1시간을 빼
 * `modified_after` 질의값을 만든다. 커서의 1시간 겹침으로 경계에서 올라온 수정분 누락을 막는다.
 *  · 실행 환경 타임존에 따라 Date.parse 가 밀리지 않도록 naive 형식은 Date.UTC 로 직접 계산한다.
 *  · 해석할 수 없으면 null (→ 전수 수집).
 */
export function shiftGlobalRaceCursorMinusHour(cursor: string | null | undefined): string | null {
  const raw = String(cursor ?? "").trim();
  if (!raw) return null;
  const naive = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (naive) {
    const ms = Date.UTC(
      Number(naive[1]),
      Number(naive[2]) - 1,
      Number(naive[3]),
      Number(naive[4]),
      Number(naive[5]),
      Number(naive[6] ?? 0),
    );
    if (!Number.isFinite(ms)) return null;
    return new Date(ms - 3_600_000).toISOString().slice(0, 19);
  }
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed - 3_600_000).toISOString().slice(0, 19);
}

/** "2027-04-04" · "2027-03-21T04:00:00+08:00" → "2027-03-21" (날짜 앞 10자만, 타임존 변환 금지) */
export function normalizeGlobalRaceDateKey(input: unknown): string | null {
  const match = String(input ?? "")
    .trim()
    .match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

/**
 * 거리 토큰 정규화.
 *  · '5K' → '5km' · '10K' → '10km' · '21K'/'21.1KM'/'Half' → 'half' · '42K'/'42.195KM'/'Full' → 'full'
 *  · 그 외 '16K' → '16KM' · '500m' → '500M' · '2.4 km' → '2.4KM'
 *  · 거리가 아닌 토큰(Solo·Duo·Relay·Sprint·Distance·TBD …)은 버린다.
 *  · 표준 종목(5km·10km·half·full)을 먼저, 그 외 라벨은 나온 순서대로 뒤에 둔다.
 */
export function normalizeGlobalRaceDistances(tokens: readonly string[]): string[] {
  const out: string[] = [];
  for (const rawToken of tokens) {
    const token = decodeGlobalRaceHtml(rawToken).trim();
    if (!token) continue;
    let value = "";
    const km = token.match(/^(\d+(?:\.\d+)?)\s*(?:km|k)$/i);
    const meter = token.match(/^(\d+)\s*m$/i);
    if (km) {
      const num = Number(km[1]);
      if (Math.abs(num - 5) < 0.05) value = "5km";
      else if (Math.abs(num - 10) < 0.05) value = "10km";
      else if (num >= 20.5 && num <= 21.5) value = "half";
      else if (num >= 41.5 && num <= 43.0) value = "full";
      else value = `${km[1]}KM`;
    } else if (meter) {
      value = `${meter[1]}M`;
    } else {
      const low = token.toLowerCase();
      if (low === "half" || low === "half marathon" || low === "하프") value = "half";
      else if (low === "full" || low === "full marathon" || low === "marathon" || low === "풀") value = "full";
    }
    if (value && !out.includes(value)) out.push(value);
  }
  const standards = STANDARD_GLOBAL_RACE_DISTANCES.filter((d) => out.includes(d));
  const extras = out.filter((d) => !(STANDARD_GLOBAL_RACE_DISTANCES as readonly string[]).includes(d));
  return [...standards, ...extras];
}

/** 문장에서 거리 토큰만 뽑는다 ("8.5 km" → "8.5KM" · "10KM" → "10KM") */
export function parseGlobalRaceDistanceTokens(text: string): string[] {
  const re = /\d+(?:\.\d+)?\s?(?:km|k)\b|\d+\s?m\b/gi;
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(text ?? ""))) {
    out.push(match[0].replace(/\s+/g, "").toUpperCase());
  }
  return out;
}

/**
 * RunSociety 본문(산문)에서 "거리(km) 토큰이 처음 나오는 문장"만 돌려준다.
 *  · 시간 표기(`4:00AM`)·연혁 숫자(`85 years`) 오탐 방지 — 실측 6/6 에서 이 규칙이 맞았다.
 */
export function extractFirstDistanceSentence(text: string): string {
  const sentences = String(text ?? "").split(/(?<=[.!?])\s+/);
  for (const sentence of sentences) {
    if (/\d+(?:\.\d+)?\s?(?:km|k)\b/i.test(sentence)) return sentence;
  }
  return "";
}

/** 단어 단위 Title Case — "SAMPLE CITY" → "Sample City" · "ANGELES-CITY" → "Angeles City" (PH addressLocality 대문자 표기용) */
export function titleCaseGlobalRacePhrase(text: string): string {
  return String(text ?? "")
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => {
      const low = word.toLowerCase();
      return low.charAt(0).toUpperCase() + low.slice(1);
    })
    .join(" ");
}

const REGION_SMALL_WORDS = new Set(["del", "de", "la", "ng", "sa", "of"]);

/**
 * PH addressRegion 정규화 — 'METRO-MANILA' → 'Metro Manila', 'DAVAO-DEL-SUR' → 'Davao del Sur'.
 * 비어 있으면 addressLocality 로 대체한다. (둘 다 없으면 "")
 */
export function normalizeGlobalRaceRegionFromAddress(
  region: string | null | undefined,
  locality?: string | null,
): string {
  const src = String(region ?? "").trim() || String(locality ?? "").trim();
  if (!src) return "";
  const words = src.split(/[-_\s]+/).filter(Boolean);
  return words
    .map((word, index) => {
      const low = word.toLowerCase();
      if (low && REGION_SMALL_WORDS.has(low) && index > 0) return low;
      return low.charAt(0).toUpperCase() + low.slice(1);
    })
    .join(" ");
}

function hostnameOf(url: string | null | undefined): string {
  const trimmed = String(url ?? "").trim();
  if (!trimmed) return "";
  try {
    return new URL(trimmed).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** 접수 URL → 접수 플랫폼 표시명 (매핑에 없으면 null = 배지 없음) */
export function globalRacePlatformForUrl(url: string | null | undefined): string | null {
  const host = hostnameOf(url);
  if (!host) return null;
  for (const [domain, label] of Object.entries(GLOBAL_RACE_PLATFORM_BY_HOST)) {
    if (hostMatches(host, domain)) return label;
  }
  return null;
}

/**
 * offers.url 등급 분류.
 *  · social  = 페이스북·인스타 등 → 접수 URL 로 쓰지 않는다(null + notes 안내)
 *  · form    = 구글폼·구글사이트
 *  · registration = 접수·결제 플랫폼(§ GLOBAL_RACE_PLATFORM_BY_HOST)
 *  · official = 그 외 대회 공식 사이트
 */
export function classifyGlobalRaceOfferUrl(url: string | null | undefined): GlobalRaceUrlKind {
  const trimmed = String(url ?? "").trim();
  if (!trimmed) return "unknown";
  const host = hostnameOf(trimmed);
  if (!host) return "unknown";
  if (SOCIAL_HOSTS.some((domain) => hostMatches(host, domain))) return "social";
  if (FORM_HOSTS.some((domain) => hostMatches(host, domain))) return "form";
  if (globalRacePlatformForUrl(trimmed)) return "registration";
  return "official";
}

/** source_key — "{국가}:{소스}:{slug}" 소문자·[a-z0-9-], 120자 제한 */
export function buildGlobalRaceSourceKey(country: string, source: string, slug: string): string {
  const clean = String(slug ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${country}:${source}:${clean}`.slice(0, 120);
}

/**
 * 제목 비교 키 — 연도(20xx)·'제N회'·'국제'·'with'·구두점 제거.
 * lib/marathon-sync.ts 의 normalizeMarathonTitleKey 와 같은 규칙(그 파일은 next/cache 를 import 해
 * 단위 테스트에서 직접 쓸 수 없어 여기에 독립 구현).
 */
export function normalizeGlobalRaceTitleKey(title: string): string {
  return decodeGlobalRaceHtml(title)
    .toLowerCase()
    .replace(/20\d{2}/g, "")
    .replace(/제\s*\d+\s*회/g, "")
    .replace(/국제/g, "")
    .replace(/\bwith\b/g, "")
    .replace(/[\s·・.,'"“”‘’()[\]{}&]/g, "");
}

/**
 * 제목 유사 매칭 — 키가 같거나, 짧은 쪽(6자 이상)이 긴 쪽에 포함되면 같은 대회로 본다.
 * 예: "2XU Compression Run Singapore 2027" ↔ "2XU Compression Run 2027".
 */
export function globalRaceTitlesMatch(a: string, b: string): boolean {
  const left = normalizeGlobalRaceTitleKey(a);
  const right = normalizeGlobalRaceTitleKey(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const shorter = left.length <= right.length ? left : right;
  const longer = left.length <= right.length ? right : left;
  return shorter.length >= 6 && longer.includes(shorter);
}

function isEventType(nodeType: unknown, allowed: readonly string[]): boolean {
  if (typeof nodeType === "string") return allowed.includes(nodeType);
  if (Array.isArray(nodeType)) return nodeType.some((t) => typeof t === "string" && allowed.includes(t));
  return false;
}

function findEventNode(node: unknown, allowed: readonly string[], depth = 0): GlobalRaceJsonLdEvent | null {
  if (!node || depth > 8) return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findEventNode(child, allowed, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof node !== "object") return null;
  const record = node as Record<string, unknown>;
  if (isEventType(record["@type"], allowed)) return record as GlobalRaceJsonLdEvent;
  for (const value of Object.values(record)) {
    const found = findEventNode(value, allowed, depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * 상세 HTML 의 `<script type="application/ld+json">` 블록들에서 schema.org 대회 노드(Event/SportsEvent)를 꺼낸다.
 *  · @graph · 배열 · 중첩 객체 안에 있어도 찾는다(PH 첫 블록은 @graph(BreadcrumbList)이고 Event 는 다른 블록).
 *  · JSON 파싱이 깨진 블록은 건너뛴다.
 */
export function extractSchemaEventJsonLd(
  html: string,
  allowedTypes: readonly string[],
): GlobalRaceJsonLdEvent | null {
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(String(html ?? "")))) {
    const raw = (match[1] ?? "").trim();
    if (!raw) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    const found = findEventNode(parsed, allowedTypes);
    if (found) return found;
  }
  return null;
}

/** offers·organizer·location 은 단일 객체 또는 배열 → 첫 항목 */
export function firstGlobalRaceJsonLdItem<T>(value: T | T[] | null | undefined): T | undefined {
  if (Array.isArray(value)) return value[0];
  return value ?? undefined;
}

export function firstGlobalRaceJsonLdPlace(
  value: GlobalRaceJsonLdPlace | GlobalRaceJsonLdPlace[] | undefined,
): GlobalRaceJsonLdPlace | undefined {
  return firstGlobalRaceJsonLdItem(value);
}
