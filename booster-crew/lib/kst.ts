/** 한국 시간(Asia/Seoul) 기준 yyyy-MM-dd */
export function todayKstDateKey(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function isDateKey(value: string | null | undefined): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

/** yyyy-MM-dd 의 요일 (0=일 … 6=토) */
export function weekdayOfDateKey(dateKey: string): number {
  const [y, m, d] = dateKey.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isWeekendDateKey(dateKey: string): boolean {
  const wd = weekdayOfDateKey(dateKey);
  return wd === 0 || wd === 6;
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.slice(0, 10).split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + days));
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/** end - start (일수) */
export function diffDateKeys(startKey: string, endKey: string): number {
  const [y1, m1, d1] = startKey.slice(0, 10).split("-").map(Number);
  const [y2, m2, d2] = endKey.slice(0, 10).split("-").map(Number);
  return Math.round(
    (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000,
  );
}

const WEEKDAY_KO_SHORT = ["일", "월", "화", "수", "목", "금", "토"];
const WEEKDAY_EN_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * yyyy-MM-dd → "2026.12.25 (금)" (기본 ko)
 *  · locale 이 "en" 이면 요일만 영문 약어로: "2026.12.25 (Fri)" — 숫자 형식은 그대로 둔다.
 */
export function formatKoreanDate(dateKey: string | null | undefined, locale: string = "ko"): string {
  if (!isDateKey(dateKey ?? "")) return "-";
  const key = dateKey as string;
  const [y, m, d] = key.split("-").map(Number);
  const wd = (locale === "en" ? WEEKDAY_EN_SHORT : WEEKDAY_KO_SHORT)[weekdayOfDateKey(key)];
  return `${y}.${String(m).padStart(2, "0")}.${String(d).padStart(2, "0")} (${wd})`;
}

export function formatShortDate(dateKey: string | null | undefined): string {
  if (!isDateKey(dateKey ?? "")) return "-";
  const key = dateKey as string;
  const [, m, d] = key.split("-").map(Number);
  return `${m}/${d}`;
}

/** ISO 시각을 한국 시간 "YYYY.MM.DD HH:mm" 로 (서버·클라이언트 동일 렌더링용) */
export function formatKstDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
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
  return `${get("year")}.${get("month")}.${get("day")} ${hour}:${get("minute")}`;
}

/** ISO 시각의 KST 날짜 키(YYYY-MM-DD) */
export function isoToKstDateKey(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return todayKstDateKey(d);
}

/** ISO 시각까지 남은 일수 (올림) */
export function daysUntilIso(iso: string | null | undefined, nowMs = Date.now()): number | null {
  if (!iso) return null;
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - nowMs) / 86_400_000);
}
