/**
 * MY CARD ⏳ D-Day 알약 배지 — 다가오는 대회 간략 검색 (순수 모듈 · import 없음 · 단위 테스트용)
 *
 *  · crew_shared_marathons 행(id·title·event_date·region·location_label) 중 오늘(KST) 이후 대회만 골라
 *    이름·지역·장소를 토큰(공백 분리)으로 모두 포함하는 대회를 최대 max 개까지 돌려준다.
 *  · 정렬은 입력 순서(호출부에서 event_date 오름차순)를 그대로 유지한다.
 *  · 각 항목에 `대회명 · YYYY.MM.DD · D-XX` 표시용 값을 담는다.
 */

export type MarathonSearchRow = {
  id: string;
  title: string;
  event_date: string;
  region?: string | null;
  location_label?: string | null;
  distances?: string[] | null;
};

export type MarathonSearchItem = {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  eventDate: string;
  /** YYYY.MM.DD */
  dateLabel: string;
  /** 오늘부터 대회일까지 남은 일수 (음수 = 지난 대회) */
  daysUntil: number;
  /** D-77 · D-DAY · D+3 */
  dday: string;
  region: string;
  locationLabel: string;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** end - start (일수) — lib/kst.diffDateKeys 와 같은 규칙 (순수 모듈 자립용) */
function diffDateKeys(startKey: string, endKey: string): number {
  const [y1, m1, d1] = startKey.slice(0, 10).split("-").map(Number);
  const [y2, m2, d2] = endKey.slice(0, 10).split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** 남은 일수 → `D-77` · `D-DAY` · `D+3` */
export function formatDdayText(daysUntil: number): string {
  if (!Number.isFinite(daysUntil)) return "";
  return daysUntil > 0 ? `D-${daysUntil}` : daysUntil === 0 ? "D-DAY" : `D+${-daysUntil}`;
}

function normText(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** 오늘 이후 다가오는 대회만 — 검색어( 이름·지역·장소 ) 매칭 후 최대 max 개 */
export function searchUpcomingMarathons(
  rows: readonly MarathonSearchRow[] | null | undefined,
  query: string | null | undefined,
  todayKey: string,
  max = 8,
): MarathonSearchItem[] {
  const limit = Number.isFinite(max) && max > 0 ? Math.floor(max) : 8;
  const tokens = normText(query).split(" ").filter(Boolean).slice(0, 4);
  const out: MarathonSearchItem[] = [];
  for (const row of rows ?? []) {
    if (!row || !row.id || !row.title) continue;
    const eventDate = String(row.event_date ?? "").slice(0, 10);
    if (!DATE_RE.test(eventDate)) continue;
    if (DATE_RE.test(todayKey) && eventDate < todayKey) continue;
    const haystack = normText(`${row.title} ${row.region ?? ""} ${row.location_label ?? ""}`);
    if (tokens.length > 0 && !tokens.every((t) => haystack.includes(t))) continue;
    const daysUntil = diffDateKeys(todayKey, eventDate);
    out.push({
      id: String(row.id),
      title: row.title,
      eventDate,
      dateLabel: eventDate.replace(/-/g, "."),
      daysUntil,
      dday: formatDdayText(daysUntil),
      region: (row.region ?? "").trim(),
      locationLabel: (row.location_label ?? "").trim(),
    });
    if (out.length >= limit) break;
  }
  return out;
}
