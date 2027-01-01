/**
 * 크루원(CrewOne) — 크루별 공유 링크 OG(카톡 미리보기) 이미지 공용 순수 모듈
 *
 *  · 크루 공유 링크(/t/{crewCode}/{week} · /cal/{token} · /live/{key})의 og:image · twitter:image 를
 *    기본 "크루원 CrewOne" 배너 대신 그 크루의 실제 엠블럼(대표 사진) + 크루 이름 + 일정 제목으로
 *    그리는 동적 이미지 주소(/og/...)를 만든다.
 *  · 주소에 `?v=<해시>` 를 붙인다 — 크루장이 엠블럼(avatar_url) · 크루 이름 · 대표색을 바꾸면 해시가
 *    달라져서 og:image URL 자체가 바뀐다. 카카오톡 스크래퍼는 URL 이 다르면 옛 캐시를 버리고
 *    새 이미지를 바로 받아온다.
 *  · DB · next import 없음 — 서버(generateMetadata · OG route handler) · 단위 테스트가 함께 쓴다.
 */

export const CREW_OG_WIDTH = 1200;
export const CREW_OG_HEIGHT = 630;
/**
 * OG 이미지 응답 캐시 —
 *  · 같은 엠블럼(같은 `?v=`)이면 CDN·브라우저가 빠르게 재사용
 *  · 엠블럼이 바뀌면 `?v=` 자체가 달라져 새 URL 이라 즉시 새 이미지를 그린다
 */
export const CREW_OG_CACHE_CONTROL = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";
export const CREW_OG_DEFAULT_COLOR = "#2563eb";
export const CREW_OG_FALLBACK_ORIGIN = "https://crewone.co.kr";
/** 카드 제목(크루 이름) 최대 글자 수 — 넘치면 말줄임 */
export const CREW_OG_MAX_TITLE_CHARS = 30;

export type CrewOgRouteType = "crew" | "invite" | "cal" | "live";

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"] as const;

function clean(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

/* ─────────────────────────── 날짜 표기 ─────────────────────────── */

/** YYYY-MM-DD — 형식·실제 날짜(2월 30일 등) 검증, 잘못된 값이면 null */
export function parseCrewOgDateKey(value: string | null | undefined): string | null {
  const raw = clean(value).slice(0, 10);
  if (!DATE_KEY_RE.test(raw)) return null;
  const [y, m, d] = raw.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return raw;
}

function addDaysKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

/**
 * 주간 범위 짧은 표기 — 예) 2026-12-28 → "12.28–1.3" (월.일, 0 없는 날짜)
 *  · 해가 바뀌어도 7일 범위라 연도 없이 짧게 — 괄호가 찢어지지 않게 토큰을 짧게 유지한다
 */
export function formatShortWeekRange(weekStart: string | null | undefined): string {
  const start = parseCrewOgDateKey(weekStart);
  if (!start) return "";
  const end = addDaysKey(start, 6);
  const [, sm, sd] = start.split("-").map(Number);
  const [, em, ed] = end.split("-").map(Number);
  return `${sm}.${sd}–${em}.${ed}`;
}

/** 카드 부제용 주간 범위 — 예) 2026-12-28 → "12.28(월) – 1.3(일)" */
export function formatOgWeekRange(weekStart: string | null | undefined): string {
  const start = parseCrewOgDateKey(weekStart);
  if (!start) return "";
  const end = addDaysKey(start, 6);
  const label = (key: string) => {
    const [y, m, d] = key.split("-").map(Number);
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return `${m}.${d}(${WEEKDAY_KO[wd]})`;
  };
  return `${label(start)} – ${label(end)}`;
}

/**
 * 주간 훈련표 공유 미리보기 제목 —
 *   "부스터 러닝크루 · 주간 훈련표 (12.28–1.3)"
 *  · 예전 "부스터 러닝크루 12.28(월)~2027.1.03(일) 주간 훈련표" 는 카톡에서 ")"가 다음 줄로 찢어졌다.
 *    괄호 안을 짧은 날짜 범위로 줄이고 "·" 로 구분해 어디서 줄바꿈되어도 자연스럽게 읽힌다.
 */
export function formatTrainingShareTitle(crewName: string | null | undefined, weekStart: string | null | undefined): string {
  const name = clean(crewName) || "크루원";
  const range = formatShortWeekRange(weekStart);
  return range ? `${name} · 주간 훈련표 (${range})` : `${name} · 주간 훈련표`;
}

/* ─────────────────────────── 캐시 버전 해시 ─────────────────────────── */

function fnv1a(text: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function base36(value: number, pad = 7): string {
  return (value >>> 0).toString(36).padStart(pad, "0").slice(-pad);
}

export type CrewOgVersionInput = {
  crewName?: string | null;
  crewColor?: string | null;
  /** 크루 엠블럼(대표 사진) — https URL 또는 data:image URL */
  avatarUrl?: string | null;
  /** crews.updated_at — 엠블럼·이름 등 크루 정보가 바뀌면 함께 갱신된다 */
  updatedAt?: string | null;
  /** 링크 종류·일정처럼 같은 크루 안에서도 카드 내용을 가르는 값 (예: "training:2026-12-28") */
  extra?: string | null;
};

/**
 * OG 이미지 주소에 붙는 짧은 버전 해시(14자 base36) —
 *  · 엠블럼 URL(avatar_url) · updated_at · 크루 이름 · 대표색 · extra 중 하나라도 바뀌면 값이 달라진다.
 *  · 카톡 스크래퍼는 이 값이 바뀐 새 URL 을 새 이미지로 보고 바로 다시 긁는다.
 */
export function crewOgVersion(input: CrewOgVersionInput): string {
  const payload = [
    clean(input.crewName),
    sanitizeCrewOgColor(input.crewColor),
    typeof input.avatarUrl === "string" ? input.avatarUrl.trim() : "",
    clean(input.updatedAt),
    clean(input.extra),
  ].join("\u001f");
  const a = fnv1a(payload, 0x811c9dc5);
  const b = fnv1a(`crewone-og:${payload}`, 0x9e3779b9);
  return `${base36(a)}${base36(b)}`;
}

export function normalizeCrewOgVersion(raw: string | null | undefined): string {
  const value = clean(raw).toLowerCase();
  return /^[a-z0-9]{6,24}$/.test(value) ? value : "";
}

/* ─────────────────────────── OG 이미지 주소 ─────────────────────────── */

export type CrewOgImageInput = {
  type: CrewOgRouteType;
  /** crew·invite: 크루 초대 코드 · cal: 공개 캘린더 공유 토큰 · live: 라이브 방 키(share_code) */
  key: string;
  /** crew(주간 훈련표)만 — 그 주 월요일 YYYY-MM-DD */
  week?: string | null;
  version?: string | null;
};

/** 상대 경로 `/og/{type}/{key}?...&v={해시}` — 잘못된 키면 빈 문자열 */
export function buildCrewOgImagePath(input: CrewOgImageInput): string {
  const version = normalizeCrewOgVersion(input.version);
  const query: string[] = [];
  if (input.type === "crew" || input.type === "invite") {
    const code = clean(input.key).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    if (!code) return "";
    const week = input.type === "crew" ? parseCrewOgDateKey(input.week) : null;
    if (week) query.push(`week=${week}`);
    if (version) query.push(`v=${version}`);
    return `/og/${input.type}/${encodeURIComponent(code)}${query.length > 0 ? `?${query.join("&")}` : ""}`;
  }
  const key = clean(input.key).slice(0, 96);
  if (!key) return "";
  if (version) query.push(`v=${version}`);
  return `/og/${input.type}/${encodeURIComponent(key)}${query.length > 0 ? `?${query.join("&")}` : ""}`;
}

/** 절대 URL — og:image · twitter:image 는 반드시 절대 URL 이어야 한다 */
export function buildCrewOgImageUrl(origin: string | null | undefined, input: CrewOgImageInput): string {
  const path = buildCrewOgImagePath(input);
  if (!path) return "";
  const base = clean(origin).replace(/\/+$/, "") || CREW_OG_FALLBACK_ORIGIN;
  return `${base}${path}`;
}

/* ─────────────────────────── 카드 그리기 값 ─────────────────────────── */

/** 크루 대표색 — #rgb/#rrggbb 만 허용, 아니면 브랜드 블루 */
export function sanitizeCrewOgColor(color: string | null | undefined): string {
  const raw = clean(color);
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  return CREW_OG_DEFAULT_COLOR;
}

/** 엠블럼이 없는 크루의 모노그램 — CrewAvatar 와 같은 규칙(공백 제외 앞 2글자) */
export function crewOgInitials(name: string | null | undefined): string {
  const compact = clean(name).replace(/\s+/g, "");
  return (Array.from(compact).slice(0, 2).join("") || "C").toUpperCase();
}

/** 카드 한 줄 글자 수 제한 — 넘치면 말줄임 */
export function clampCrewOgLine(value: string | null | undefined, max: number): string {
  const text = clean(value);
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, Math.max(1, max - 1)).join("")}…` : text;
}

/** 카드 큰 제목(크루 이름) 줄이기 — 너무 길면 말줄임 */
export function clampCrewOgTitle(name: string | null | undefined, max = CREW_OG_MAX_TITLE_CHARS): string {
  return clampCrewOgLine(clean(name) || "크루원", max);
}

/** 크루 이름 길이에 따른 제목 글자 크기 */
export function crewOgTitleFontSize(title: string): number {
  const length = Array.from(clean(title)).length;
  if (length <= 8) return 92;
  if (length <= 11) return 78;
  if (length <= 16) return 64;
  return 52;
}

/** 부제(주간 범위·다음 정기런) 길이에 따른 글자 크기 */
export function crewOgSubtitleFontSize(text: string): number {
  const length = Array.from(clean(text)).length;
  if (length <= 22) return 40;
  if (length <= 30) return 34;
  return 28;
}

/**
 * 서버가 원격 엠블럼 URL 을 읽기 전 안전 검사 — http(s) 공개 호스트만 허용.
 *  · localhost · 사설 IP · 내부 도메인(.local/.internal) 은 SSRF 위험으로 거절한다.
 *  · 거절되면 이미지는 크루 이니셜 모노그램으로 대신 그린다.
 */
export function isPublicImageUrl(raw: string | null | undefined): boolean {
  const value = clean(raw);
  if (!value) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return false;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0$)/.test(host)) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
  if (host.includes(":") && (host === "::1" || /^(fc|fd|fe80)/.test(host))) return false;
  return true;
}

/** OG 카드 이미지 alt 문구 */
export function crewOgAltText(crewName: string | null | undefined, kind: "training" | "invite" | "calendar" | "live" | "fallback"): string {
  const name = clean(crewName) || "크루원";
  switch (kind) {
    case "training":
      return `${name} 주간 훈련표 미리보기`;
    case "invite":
      return `${name} 크루 초대 미리보기`;
    case "calendar":
      return `${name} 크루 캘린더 미리보기`;
    case "live":
      return `${name} 라이브 트래킹 미리보기`;
    default:
      return "크루원 CrewOne 미리보기";
  }
}
