import type { CrewPostRow } from "@/lib/types";

export const ROOM_CATEGORIES = [
  { id: "notice", label: "공지", icon: "📢", desc: "크루 공지 · 필독" },
  { id: "regular", label: "정기런", icon: "🏃", desc: "정기 모임 일시 · 장소 · 참석" },
  { id: "flash", label: "번개", icon: "⚡", desc: "즉석 번개 러닝 · 모임" },
  { id: "training", label: "훈련인증", icon: "🔥", desc: "오늘 러닝 인증 · 후기" },
  { id: "free", label: "자유", icon: "💬", desc: "러닝 수다 · 팁 · 일상" },
  { id: "course", label: "코스", icon: "🗺️", desc: "추천 코스 · 경로 공유" },
  { id: "race", label: "대회", icon: "🏅", desc: "대회 정보 · 동행 모집" },
  { id: "qna", label: "Q&A", icon: "❓", desc: "러닝화 · 장비 · 훈련 Q&A" },
] as const;

export type RoomCategory = (typeof ROOM_CATEGORIES)[number]["id"];

/** 영문 표시용 게시판 말머리 — 기본(ko)은 ROOM_CATEGORIES 그대로 (KO 100% 무회귀) */
export const ROOM_CATEGORIES_EN = [
  { id: "notice", label: "Notice", icon: "📢", desc: "Crew notices · must-read" },
  { id: "regular", label: "Regular run", icon: "🏃", desc: "Regular meetup time · place · RSVP" },
  { id: "flash", label: "Flash run", icon: "⚡", desc: "Spontaneous flash run · meetup" },
  { id: "training", label: "Check-in", icon: "🔥", desc: "Today's run check-in · reviews" },
  { id: "free", label: "Free talk", icon: "💬", desc: "Running chat · tips · daily life" },
  { id: "course", label: "Course", icon: "🗺️", desc: "Recommended courses · share routes" },
  { id: "race", label: "Race", icon: "🏅", desc: "Race info · find running buddies" },
  { id: "qna", label: "Q&A", icon: "❓", desc: "Shoes · gear · training Q&A" },
] as const;

export function isRoomCategory(value: unknown): value is RoomCategory {
  return ROOM_CATEGORIES.some((c) => c.id === value);
}

/** 정기런 · 번개 — 모임 일시·장소·참석(RSVP) 정보를 함께 쓰는 모임 카테고리 */
export function isMeetupCategory(value: unknown): boolean {
  return value === "regular" || value === "flash";
}

export function roomCategoryMeta(id: string | null | undefined, locale?: string | null) {
  const list = locale === "en" ? ROOM_CATEGORIES_EN : ROOM_CATEGORIES;
  return (
    (list as readonly { id: string; label: string; icon: string; desc: string }[]).find((c) => c.id === id) ??
    (list as readonly { id: string; label: string; icon: string; desc: string }[]).find((c) => c.id === "free") ??
    list[0]
  );
}

export function categoryBadgeClass(id: string): string {
  switch (id) {
    case "notice":
      return "bg-red-50 text-red-600 border-red-200";
    case "regular":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "flash":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "training":
      return "bg-orange-50 text-orange-700 border-orange-200";
    case "free":
      return "bg-slate-100 text-slate-600 border-slate-200";
    case "course":
      return "bg-sky-50 text-sky-700 border-sky-200";
    case "race":
      return "bg-indigo-50 text-indigo-700 border-indigo-200";
    case "qna":
      return "bg-violet-50 text-violet-700 border-violet-200";
    default:
      return "bg-amber-50 text-amber-700 border-amber-200";
  }
}

/** ISO(UTC) → 한국 시간 표시: 12.26 (토) 오전 8:00 (en: 12.26 (Sat) 8:00 AM) */
export function formatKstDateTime(iso: string | null | undefined, locale?: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  if (locale === "en") {
    const enParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Seoul",
      month: "numeric",
      day: "numeric",
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).formatToParts(d);
    const getEn = (t: string) => enParts.find((p) => p.type === t)?.value ?? "";
    return `${getEn("month")}.${getEn("day")} (${getEn("weekday")}) ${getEn("hour")}:${getEn("minute")} ${getEn("dayPeriod")}`.replace(
      /\s+/g,
      " ",
    );
  }
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const ampm = get("dayPeriod");
  const hourNum = get("hour");
  const minute = get("minute");
  return `${get("month")}.${get("day")} (${get("weekday")}) ${ampm} ${hourNum}:${minute}`.replace(
    /\s+/g,
    " ",
  );
}

/** datetime-local 값(YYYY-MM-DDTHH:mm, KST 기준) → ISO UTC */
export function kstLocalInputToIso(value: string | null | undefined): string | null {
  const v = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const d = new Date(`${v}:00+09:00`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

/** ISO → datetime-local 값 (KST 기준, 폼 수정용) */
export function isoToKstLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}

export function formatKstShort(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "2-digit",
    month: "numeric",
    day: "numeric",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year").replace(/\D/g, "")}.${get("month").replace(/\D/g, "").padStart(2, "0")}.${get("day").replace(/\D/g, "").padStart(2, "0")}`;
}

export type RoomPostSummary = CrewPostRow & {
  authorName: string;
  authorAvatarUrl?: string | null;
  commentCount: number;
  likeCount: number;
  rsvpCount: number;
  /** 서버가 계산한 예약 대기 여부 — 운영진 조회에만 true 로 올 수 있다(일반 크루원에게는 서버가 이미 숨김) */
  scheduledPending?: boolean;
};
