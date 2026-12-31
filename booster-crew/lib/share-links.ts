/**
 * 크루원(CrewOne) — 카톡 공지용 직링크 5곳(훈련표 · 크루 캘린더 · 대회 일정 · 투표 · 게시판) 공용 URL 빌더
 *
 *  · 클라이언트 컴포넌트 · 서버 컴포넌트 · 단위 테스트가 함께 쓰는 순수 모듈 (DB·next import 없음)
 *  · 공유 URL 은 항상 공식 주소(https://crewone.co.kr) 기준 — Vercel preview · 로컬 주소가 링크에 섞이지 않는다
 *  · 화면별 딥링크를 쿼리스트링으로 만든다
 *      - 훈련표      : /t/{크루코드}/{주 시작일}?date=YYYY-MM-DD   (그 날짜/정기런 카드로 바로 직행)
 *      - 크루 캘린더 : /cal/{공유토큰}?month=YYYY-MM&date=YYYY-MM-DD&event={일정 id}
 *      - 대회 일정   : /crews/{크루 id}/marathon?event={대회 id} · 광장 /lounge?tab=marathon&event={대회 id}
 *      - 투표        : /crews/{크루 id}/votes?vote={투표 id}
 *      - 게시판      : /crews/{크루 id}/room?tab=board · 개별 글 /crews/{크루 id}/room/{글 id}
 */

/** 공식 대표 주소 — 공유 링크의 기본 origin */
export const SHARE_PRIMARY_ORIGIN = "https://crewone.co.kr";
/** 클립보드 복사 성공 시 토스트 문구 */
export const SHARE_COPY_TOAST = "링크 복사했어요! 카톡에 바로 붙여 넣으세요";
/** 클립보드도 공유 시트도 막혔을 때 안내 문구 */
export const SHARE_COPY_FAIL_TOAST = "복사가 막혔어요 · 주소창의 링크를 길게 눌러 복사해 주세요";

/** 예전 도메인 · Vercel 기본 주소는 공유 링크에 쓰지 않는다 (lib/site-url.ts 와 같은 기준) */
const LEGACY_SHARE_HOSTS = ["crewhub.co.kr", "crewhub-kr.vercel.app", "osa-booster.vercel.app"] as const;

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{16,80}$/;

/** 공유 origin 정리 — 비어 있으면 공식 주소, 예전 도메인·Vercel preview(*.vercel.app)면 공식 주소로 교정 */
export function resolveShareOrigin(raw?: string | null): string {
  const value = String(raw ?? "")
    .trim()
    .replace(/\/+$/, "");
  if (!value) return SHARE_PRIMARY_ORIGIN;
  const lower = value.toLowerCase();
  if (LEGACY_SHARE_HOSTS.some((host) => lower.includes(host))) return SHARE_PRIMARY_ORIGIN;
  // Vercel preview·배포 주소가 카톡 공지 링크에 섞이지 않게 항상 공식 주소로
  if (lower.includes(".vercel.app")) return SHARE_PRIMARY_ORIGIN;
  return value;
}

/**
 * 클라이언트에서 쓰는 공유 origin — NEXT_PUBLIC_SITE_URL(빌드 시 인라인) 기준.
 *  · 운영·preview 배포는 https://crewone.co.kr, 로컬 개발은 NEXT_PUBLIC_SITE_URL 를 따른다
 */
export function clientShareOrigin(): string {
  return resolveShareOrigin(process.env.NEXT_PUBLIC_SITE_URL);
}

function validDateKey(value: string | null | undefined): string | null {
  const raw = String(value ?? "").trim().slice(0, 10);
  return DATE_KEY_RE.test(raw) ? raw : null;
}

function validMonthKey(value: string | null | undefined): string | null {
  const raw = String(value ?? "").trim().slice(0, 7);
  return MONTH_KEY_RE.test(raw) ? raw : null;
}

function validId(value: string | null | undefined): string | null {
  const raw = String(value ?? "").trim();
  return ID_RE.test(raw) ? raw : null;
}

function validShareToken(value: string | null | undefined): string | null {
  const raw = String(value ?? "").trim();
  return SHARE_TOKEN_RE.test(raw) ? raw : null;
}

function buildQuery(params: Array<[string, string | null | undefined]>): string {
  const pairs: string[] = [];
  for (const [key, value] of params) {
    if (value === null || value === undefined || value === "") continue;
    pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }
  return pairs.length > 0 ? `?${pairs.join("&")}` : "";
}

/** YYYY-MM-DD → 그 주 월요일(훈련표 주 시작일) — 공유 링크의 주차를 날짜에서 바로 계산할 때 사용 */
export function shareWeekStartOfDateKey(dateKey: string): string | null {
  const raw = validDateKey(dateKey);
  if (!raw) return null;
  const [y, m, d] = raw.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const dow = utc.getUTCDay(); // 0=일 … 6=토
  const offsetToMonday = dow === 0 ? -6 : 1 - dow;
  const shifted = new Date(Date.UTC(y, m - 1, d + offsetToMonday));
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export type TrainingShareInput = {
  /** 크루 공유 코드(초대 코드) — 있으면 짧은 직행 링크 /t/{code}/{week} */
  crewCode?: string | null;
  crewId?: string | null;
  /** 그 주 월요일 YYYY-MM-DD — 없으면 date 의 주(월요일)로 계산 */
  weekStart?: string | null;
  /** 특정 날짜(정기런) 딥링크 — YYYY-MM-DD */
  date?: string | null;
};

/** 훈련표 직링크 — /t/{크루코드}/{주 시작일}[?date=YYYY-MM-DD] */
export function buildTrainingShareUrl(origin: string | null | undefined, input: TrainingShareInput): string {
  const base = resolveShareOrigin(origin);
  const date = validDateKey(input.date);
  const week = validDateKey(input.weekStart) ?? (date ? shareWeekStartOfDateKey(date) : null);
  const code = String(input.crewCode ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
  const qs = buildQuery([["date", date]]);
  if (code) {
    return `${base}/t/${encodeURIComponent(code)}${week ? `/${week}` : ""}${qs}`;
  }
  const crewId = validId(input.crewId);
  const query = buildQuery([
    ["week", week],
    ["date", date],
  ]);
  return `${base}/crews/${encodeURIComponent(crewId ?? "")}/training${query}`;
}

export type CalendarShareInput = {
  /** 공개 캘린더 공유 토큰 — 있으면 로그인 없이 볼 수 있는 /cal/{token} 링크 */
  token?: string | null;
  crewId?: string | null;
  /** YYYY-MM */
  month?: string | null;
  /** YYYY-MM-DD — 그 날 선택 + 일정 카드 포커스 */
  date?: string | null;
  /** 크루 일정(crew_events) id — 그 일정 카드로 바로 직행 */
  eventId?: string | null;
};

/** 크루 캘린더 직링크 — /cal/{token}[?month=&date=&event=] (토큰 없으면 크루방 캘린더 경로) */
export function buildCalendarShareUrl(origin: string | null | undefined, input: CalendarShareInput): string {
  const base = resolveShareOrigin(origin);
  const date = validDateKey(input.date);
  const month = validMonthKey(input.month) ?? (date ? date.slice(0, 7) : null);
  const eventId = validId(input.eventId);
  const query = buildQuery([
    ["month", month],
    ["date", date],
    ["event", eventId],
  ]);
  const token = validShareToken(input.token);
  if (token) return `${base}/cal/${encodeURIComponent(token)}${query}`;
  const crewId = validId(input.crewId);
  return `${base}/crews/${encodeURIComponent(crewId ?? "")}/calendar${query}`;
}

export type MarathonShareInput = {
  /** crew = 크루방 대회 일정 탭 · lounge = 광장 대회 일정 */
  mode?: "crew" | "lounge";
  crewId?: string | null;
  /** 공용 대회(crew_shared_marathons) id */
  eventId?: string | null;
  /** YYYY-MM-DD — 공유 링크에서 그 날짜 달(달력)과 함께 쓰지 않고 이벤트 포커스에만 사용 */
  date?: string | null;
};

/** 대회 일정 직링크 — 크루방 /crews/{id}/marathon?event= · 광장 /lounge?tab=marathon&event= */
export function buildMarathonShareUrl(origin: string | null | undefined, input: MarathonShareInput): string {
  const base = resolveShareOrigin(origin);
  const eventId = validId(input.eventId);
  const crewId = validId(input.crewId);
  if (input.mode !== "lounge" && crewId) {
    return `${base}/crews/${encodeURIComponent(crewId)}/marathon${buildQuery([["event", eventId]])}`;
  }
  return `${base}/lounge${buildQuery([
    ["tab", "marathon"],
    ["event", eventId],
  ])}`;
}

export type VoteShareInput = {
  crewId?: string | null;
  /** 개별 투표(crew_votes) id */
  voteId?: string | null;
};

/** 투표 직링크 — /crews/{id}/votes[?vote={투표 id}] */
export function buildVoteShareUrl(origin: string | null | undefined, input: VoteShareInput): string {
  const base = resolveShareOrigin(origin);
  const crewId = validId(input.crewId);
  const voteId = validId(input.voteId);
  return `${base}/crews/${encodeURIComponent(crewId ?? "")}/votes${buildQuery([["vote", voteId]])}`;
}

export type BoardShareInput = {
  crewId?: string | null;
  /** 개별 게시글(crew_room_posts) id — 있으면 그 글로 바로 직행 */
  postId?: string | null;
};

/** 게시판 직링크 — 목록 /crews/{id}/room?tab=board · 개별 글 /crews/{id}/room/{글 id} */
export function buildBoardShareUrl(origin: string | null | undefined, input: BoardShareInput): string {
  const base = resolveShareOrigin(origin);
  const crewId = validId(input.crewId);
  const postId = validId(input.postId);
  if (postId) return `${base}/crews/${encodeURIComponent(crewId ?? "")}/room/${encodeURIComponent(postId)}`;
  return `${base}/crews/${encodeURIComponent(crewId ?? "")}/room?tab=board`;
}
