/**
 * ⏰ 크루방 공지·게시물 예약 발행 — 순수 규칙 모듈 (DB·React 의존 없음)
 *
 *  · 크루장·운영진(및 플랫폼 총관리자)만 예약 시각(scheduled_at)을 설정할 수 있다.
 *  · 노출 규칙: scheduled_at 이 NULL 이거나 <= 지금 이면 공개. 미래면 예약 대기(일반 크루원에게는 숨김).
 *  · 별도 cron 없이 조회 시점 비교만으로 정확히 공개된다 (서버가 목록·상세·댓글·좋아요·참석에서 필터).
 *  · 예약 시각 입력은 datetime-local(YYYY-MM-DDTHH:mm) 값 — 한국 시간(KST) 기준으로 해석해 UTC ISO 로 저장한다.
 */
import { isoToKstLocalInput, kstLocalInputToIso } from "@/lib/room";

export const SCHEDULE_PAST_ERROR = "미래 시간을 선택해 주세요";
export const SCHEDULE_FORMAT_ERROR = "예약 발행 일시를 확인해 주세요";
export const SCHEDULE_REQUIRED_ERROR = "예약 발행 일시를 선택해 주세요";
export const SCHEDULE_FORBIDDEN_ERROR = "예약 발행은 크루장·운영진만 설정할 수 있습니다";
export const SCHEDULE_UNAVAILABLE_ERROR = "지금은 예약 발행을 사용할 수 없습니다. 잠시 후 다시 시도해 주세요";

/** 예약 발행 권한 — 크루장(owner) · 운영진(manager) · 플랫폼 총관리자(platform_role=admin) */
export type ScheduleRoleLike = { crew_role?: string | null; platform_role?: string | null } | null | undefined;

export function canScheduleCrewPosts(member: ScheduleRoleLike): boolean {
  if (!member) return false;
  return member.crew_role === "owner" || member.crew_role === "manager" || member.platform_role === "admin";
}

export type ScheduledAtParseResult =
  | { ok: true; iso: string | null }
  | { ok: false; error: string };

/**
 * 예약 시각 입력(datetime-local 문자열 · KST) → UTC ISO.
 *  · null / undefined / 빈 문자열 → { ok: true, iso: null } (예약 아님 = 즉시 공개)
 *  · 형식 오류 → SCHEDULE_FORMAT_ERROR
 *  · 현재 시각과 같거나 과거 → SCHEDULE_PAST_ERROR ("미래 시간을 선택해 주세요")
 */
export function parseScheduledAtInput(raw: unknown, nowMs: number = Date.now()): ScheduledAtParseResult {
  if (raw === null || raw === undefined) return { ok: true, iso: null };
  if (typeof raw !== "string") return { ok: false, error: SCHEDULE_FORMAT_ERROR };
  const value = raw.trim();
  if (!value) return { ok: true, iso: null };
  const iso = kstLocalInputToIso(value);
  if (!iso) return { ok: false, error: SCHEDULE_FORMAT_ERROR };
  if (new Date(iso).getTime() <= nowMs) return { ok: false, error: SCHEDULE_PAST_ERROR };
  return { ok: true, iso };
}

/** 폼 제출 전 클라이언트 검증 — 예약 시각 입력이 지금보다 미래인지 (형식 오류·과거 모두 false) */
export function isFutureScheduledInput(
  value: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  const iso = kstLocalInputToIso(value);
  if (!iso) return false;
  return new Date(iso).getTime() > nowMs;
}

/** 예약 토글을 켰을 때의 기본 입력값 — 지금부터 1시간 뒤(KST, datetime-local 형식) */
export function defaultScheduledAtInput(nowMs: number = Date.now()): string {
  return isoToKstLocalInput(new Date(nowMs + 60 * 60 * 1000).toISOString());
}

/** 예약 대기 중(아직 공개 전)인가 — scheduled_at 이 미래 시각이면 true */
export function isScheduledPostPending(
  scheduledAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!scheduledAt) return false;
  const t = new Date(scheduledAt).getTime();
  if (Number.isNaN(t)) return false;
  return t > nowMs;
}

/** 예약 시각이 지났거나 예약이 아닌 글 = 일반 크루원에게 공개되는 글 */
export function isScheduledPostPublished(
  scheduledAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  return !isScheduledPostPending(scheduledAt, nowMs);
}

/**
 * 서버 노출 필터 — 일반 크루원에게는 예약 대기 글을 숨기고, 운영진(includeScheduled)에게는 그대로 보여 준다.
 *  · scheduled_at 컬럼이 아직 없으면(undefined) 예약 대기 글이 없으므로 전부 통과 = 기존과 동일.
 */
export function filterRoomPostsBySchedule<T extends { scheduled_at?: string | null }>(
  posts: readonly T[],
  opts: { includeScheduled: boolean; nowMs?: number },
): T[] {
  const nowMs = opts.nowMs ?? Date.now();
  if (opts.includeScheduled) return [...posts];
  return posts.filter((p) => !isScheduledPostPending(p.scheduled_at, nowMs));
}

type SortableRoomPost = {
  pinned?: boolean | null;
  pin_order?: number | string | null;
  created_at: string;
  scheduled_at?: string | null;
};

/**
 * 게시판 정렬 — ① 예약 대기 글(공개 예정 빠른 순, 운영진 화면에서만 존재) ② 상단 고정(pin_order 오름차순)
 * ③ 일반 글(최신순). 예약 대기 글은 고정 여부와 무관하게 맨 위에 모은다.
 */
export function sortRoomPostsForBoard<T extends SortableRoomPost>(
  posts: readonly T[],
  opts: { includeScheduled: boolean; nowMs?: number },
): T[] {
  const nowMs = opts.nowMs ?? Date.now();
  const pendingRank = (p: SortableRoomPost): number =>
    opts.includeScheduled ? (isScheduledPostPending(p.scheduled_at, nowMs) ? 0 : 1) : 1;
  return [...posts].sort((a, b) => {
    const pa = pendingRank(a);
    const pb = pendingRank(b);
    if (pa !== pb) return pa - pb;
    if (pa === 0 && pb === 0) {
      const ta = new Date(a.scheduled_at as string).getTime();
      const tb = new Date(b.scheduled_at as string).getTime();
      if (ta !== tb) return ta - tb;
    }
    const aPinned = Boolean(a.pinned) && pa === 1;
    const bPinned = Boolean(b.pinned) && pb === 1;
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    if (aPinned && bPinned) {
      const ao = Number(a.pin_order ?? 0);
      const bo = Number(b.pin_order ?? 0);
      if (ao !== bo) return ao - bo;
    }
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}

/**
 * 예약 시각을 한국 시간 문구로 — ko: "1월 5일 (화) 09:00" · en: "Jan 5 (Tue) 09:00"
 *  (배지 전체 문구는 i18n roomBoard.scheduledBadge 템플릿 `⏰ 예약됨 · {when}` 과 함께 쓴다)
 */
export function formatScheduledPostWhen(iso: string | null | undefined, locale?: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const isEn = locale === "en";
  const parts = new Intl.DateTimeFormat(isEn ? "en-US" : "ko-KR", {
    timeZone: "Asia/Seoul",
    month: isEn ? "short" : "numeric",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const hour = get("hour") === "24" ? "00" : get("hour");
  if (isEn) return `${get("month")} ${get("day")} (${get("weekday")}) ${hour}:${get("minute")}`;
  return `${get("month")}월 ${get("day")}일 (${get("weekday")}) ${hour}:${get("minute")}`;
}

/**
 * 마이그레이션 072 미적용(crew_posts.scheduled_at 컬럼 없음) 판별.
 *  · 42703(undefined_column) · PGRST204(스키마 캐시에 컬럼 없음) · PGRST205(테이블/컬럼 없음)
 *  · 메시지에 scheduled_at + column/schema 가 함께 있으면 컬럼 부재로 본다. 그 밖의 오류(네트워크 등)는 false.
 */
export function isMissingScheduledColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  const code = (error.code ?? "").trim();
  if (code === "42703" || code === "PGRST204" || code === "PGRST205") return true;
  const message = (error.message ?? "").toLowerCase();
  if (!message.includes("scheduled_at")) return false;
  return message.includes("column") || message.includes("schema") || message.includes("does not exist");
}
