/**
 * 크루원(CrewOne) — 공개 캘린더(/cal/{token}) 비로그인 간편 참여 체크(RSVP) 공용 규칙
 *  · 클라이언트 컴포넌트와 서버 API 가 함께 쓰는 순수 타입·검증 함수만 둔다 (DB 접근 없음)
 *  · 수집하는 것은 오직 "이름(닉네임)" 하나 — 전화번호·이메일 같은 개인정보는 받지 않는다
 *  · 브라우저에는 임의의 확인 키(guestKey)만 localStorage 에 두고, 서버에는 SHA-256 해시만 저장한다
 */

export const RSVP_NICKNAME_MAX = 20;

/** 브라우저 → 서버 로 보내는 임의 확인 키 헤더 (본인 취소 판별용) */
export const GUEST_KEY_HEADER = "x-crewone-guest-key";
/** 브라우저 localStorage 에 보관하는 확인 키 이름 */
export const GUEST_KEY_STORAGE = "crewone.guestKey";
/** 브라우저 localStorage 에 보관하는 참여 체크 닉네임 — 한 번 입력하면 다음부터 1탭으로 참석한다 */
export const RSVP_NICKNAME_STORAGE = "crewone.rsvpNickname";

/** 공개 캘린더 참여 체크가 보여 주는 기간 — 오늘부터 7일(이번 주) */
export const RSVP_WEEK_DAYS = 7;

export type RsvpTargetType = "event" | "regular";

export type PublicRsvpEntry = {
  id: string;
  nickname: string;
  /** 요청한 브라우저(guestKey)가 남긴 참여 체크인지 — 내 것만 취소 버튼을 보여 준다 */
  owned?: boolean;
};

export type PublicRsvpItem = {
  /** `${targetType}:${targetId}:${occurrenceDate}` */
  key: string;
  targetType: RsvpTargetType;
  targetId: string;
  occurrenceDate: string;
  title: string;
  eventType: string | null;
  startTime: string | null;
  location: string | null;
  /** 정기런 목표 거리 (예: "10km") — 1탭 진입 히어로에 표시 */
  distance?: string | null;
  /** 정기런 목표 페이스 (예: "5'30\"/km") — 1탭 진입 히어로에 표시 */
  pace?: string | null;
  isRegularRun: boolean;
  count: number;
  rsvps: PublicRsvpEntry[];
};

export function rsvpItemKey(targetType: RsvpTargetType, targetId: string, occurrenceDate: string): string {
  return `${targetType}:${targetId}:${occurrenceDate}`;
}

export function isRsvpTargetType(value: unknown): value is RsvpTargetType {
  return value === "event" || value === "regular";
}

// ─────────────────────────────────────────────────────────────────────────────
// 카카오 로그인 1탭 참여 — OAuth next 로 실어 보내는 autoRsvp · 복귀 경로 검증
// ─────────────────────────────────────────────────────────────────────────────

/** OAuth 복귀 시 "이 일정에 참석 체크를 자동으로 남겨 달라"는 쿼리 파라미터 이름 */
export const AUTO_RSVP_PARAM = "autoRsvp";
/** 카카오 로그인을 거쳐 돌아왔다는 표시 값 (from=kakao) */
export const AUTO_RSVP_FROM = "kakao";
/** 공개 캘린더 공유 토큰(/cal/{token}) 형식 — crew_calendar_shares.token 과 같다 */
export const CAL_SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{16,80}$/;
/** autoRsvp 값 — rsvpItemKey 와 같은 모양(`${targetType}:${uuid}:${YYYY-MM-DD}`)만 허용 */
export const AUTO_RSVP_KEY_RE =
  /^(event|regular):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:\d{4}-\d{2}-\d{2}$/i;

/** autoRsvp 쿼리 값 검증 — 형식이 맞지 않으면 null (일정 목록과 대조는 화면이 한 번 더 한다) */
export function parseAutoRsvpKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > 80) return null;
  if (!AUTO_RSVP_KEY_RE.test(value)) return null;
  return value;
}

const AUTO_RSVP_ALLOWED_PARAMS = new Set([AUTO_RSVP_PARAM, "from", "month", "date", "event"]);

/**
 * 카카오 OAuth `next` 로 허용하는 복귀 경로 — 같은 사이트의 `/cal/{token}` 하나만 통과시킨다.
 *  · 외부 URL · 프로토콜 상대경로(//) · 백슬래시/제어문자 · /login 등 다른 경로 · 모르는 쿼리 · 300자 초과 → null
 *  · 통과하면 검증된 값만으로 경로를 다시 조립해 돌려준다(인코딩 정규화 · 오픈 리다이렉트 방지)
 */
export function sanitizeAutoRsvpNext(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > 300) return null;
  if (value.includes("://") || value.startsWith("//")) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return null;
  const match = /^\/cal\/([^/?#]+)(?:\?([^#]*))?$/.exec(value);
  if (!match) return null;
  const token = match[1];
  if (!CAL_SHARE_TOKEN_RE.test(token)) return null;
  const out = new URLSearchParams();
  for (const [key, val] of new URLSearchParams(match[2] ?? "").entries()) {
    if (!AUTO_RSVP_ALLOWED_PARAMS.has(key)) return null;
    if (key === AUTO_RSVP_PARAM) {
      const itemKey = parseAutoRsvpKey(val);
      if (!itemKey) return null;
      out.set(key, itemKey);
    } else if (key === "from") {
      if (val !== AUTO_RSVP_FROM) return null;
      out.set(key, val);
    } else if (key === "month") {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(val)) return null;
      out.set(key, val);
    } else if (key === "date") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return null;
      out.set(key, val);
    } else if (key === "event") {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(val)) return null;
      out.set(key, val);
    }
  }
  const qs = out.toString();
  return `/cal/${token}${qs ? `?${qs}` : ""}`;
}

/**
 * 같은 사이트의 `/cal/{token}` 경로에 `autoRsvp`(참석 대상) · `from=kakao` 를 붙인 복귀 경로.
 *  · 공개 캘린더 경로가 아니거나 대상 키가 이상하면 null — 카카오 OAuth next 로 넘기지 않는다
 *  · 보던 달·날짜·일정 딥링크(month · date · event)는 그대로 보존한다
 */
export function withAutoRsvp(calPath: string, itemKey: string): string | null {
  const base = sanitizeAutoRsvpNext(calPath);
  const key = parseAutoRsvpKey(itemKey);
  if (!base || !key) return null;
  const [pathname, existing] = base.split("?");
  const params = new URLSearchParams(existing ?? "");
  params.set(AUTO_RSVP_PARAM, key);
  params.set("from", AUTO_RSVP_FROM);
  return sanitizeAutoRsvpNext(`${pathname}?${params.toString()}`);
}

/** 자동 참여 처리 뒤 주소창 정리 — autoRsvp 와 from=kakao 만 빼고 나머지 쿼리는 그대로 둔다 */
export function stripAutoRsvpQuery(search: string): string {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  params.delete(AUTO_RSVP_PARAM);
  if (params.get("from") === AUTO_RSVP_FROM) params.delete("from");
  return params.toString();
}

/** guestKey 형식 — 16~80자 URL-safe 난수 문자열 */
export function isGuestKeyFormat(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{16,80}$/.test(value);
}

export function normalizeNicknameKey(nickname: string): string {
  return nickname.replace(/\s+/g, " ").trim().toLowerCase();
}

const EMAIL_OR_URL_LIKE = /@|https?:\/\/|www\./i;
const ONLY_NUMBER_PUNCT = /^[\d\s.\-+()]+$/;

/**
 * 이름(닉네임) 검증 — 1~20자, 제어문자·과한 공백 정리.
 *  · 이메일·URL·전화번호처럼 보이는 입력은 개인정보가 남지 않도록 안내하며 거절한다
 */
export function validateRsvpNickname(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: "이름(닉네임)을 입력해 주세요." };
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return { ok: false, error: "이름(닉네임)을 입력해 주세요." };
  if (Array.from(cleaned).length > RSVP_NICKNAME_MAX) {
    return { ok: false, error: `이름(닉네임)은 ${RSVP_NICKNAME_MAX}자 이내로 입력해 주세요.` };
  }
  if (EMAIL_OR_URL_LIKE.test(cleaned)) {
    return { ok: false, error: "이메일·주소 대신 이름(닉네임)만 적어 주세요." };
  }
  const digits = cleaned.replace(/[^0-9]/g, "");
  if (digits.length >= 8 || (ONLY_NUMBER_PUNCT.test(cleaned) && digits.length >= 7)) {
    return { ok: false, error: "전화번호처럼 보여요. 이름(닉네임)만 적어 주세요." };
  }
  return { ok: true, value: cleaned };
}

/** 날짜 키(YYYY-MM-DD) 더하기 — 다른 모듈 의존 없이 순수 테스트가 가능하도록 작은 헬퍼를 둔다 */
function addDaysKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.slice(0, 10).split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + days));
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/** 이번 주 참여 체크 기간 — 오늘(KST)부터 7일(오늘 포함) */
export function rsvpWeekRange(todayKey: string): { from: string; to: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayKey)) {
    const key = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    return { from: key, to: addDaysKey(key, RSVP_WEEK_DAYS - 1) };
  }
  return { from: todayKey, to: addDaysKey(todayKey, RSVP_WEEK_DAYS - 1) };
}
