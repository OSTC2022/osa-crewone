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
