/** 회원 대표 PB(featured_pb) · PB 달성 대회 정보(pb_details) 공용 헬퍼 */

export type FeaturedPbKey = "5k" | "10k" | "half" | "full";

export const FEATURED_PB_OPTIONS: Array<{ id: FeaturedPbKey; label: string; short: string }> = [
  { id: "5k", label: "5K", short: "5K" },
  { id: "10k", label: "10K", short: "10K" },
  { id: "half", label: "Half", short: "HALF" },
  { id: "full", label: "Full", short: "FULL" },
];

export function normalizeFeaturedPb(value: unknown): FeaturedPbKey {
  const raw = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
  if (raw === "5k" || raw === "10k" || raw === "half" || raw === "full") return raw;
  if (raw === "5km") return "5k";
  if (raw === "10km") return "10k";
  if (raw === "하프" || raw === "halfmarathon") return "half";
  if (raw === "풀" || raw === "풀코스" || raw === "fullmarathon") return "full";
  return "full";
}

export function featuredPbLabel(key: string | null | undefined): string {
  const id = normalizeFeaturedPb(key);
  return FEATURED_PB_OPTIONS.find((o) => o.id === id)?.label ?? "Full";
}

export function featuredPbValue(
  key: string | null | undefined,
  pbs: { pb5k?: string | null; pb10k?: string | null; pbHalf?: string | null; pbFull?: string | null },
): string | null {
  const id = normalizeFeaturedPb(key);
  const value =
    id === "5k" ? pbs.pb5k : id === "10k" ? pbs.pb10k : id === "half" ? pbs.pbHalf : pbs.pbFull;
  const trimmed = (value ?? "").trim();
  return trimmed || null;
}

/** PB 달성 대회 1건 — 대회명·달성 일시(YYYY-MM-DD)·신었던 신발(모두 선택 입력) */
export type PbDetail = { race: string | null; date: string | null; shoe?: string | null };
/** 종목별 PB 달성 대회 정보 — pb_details JSONB 구조와 동일 */
export type PbDetails = Partial<Record<FeaturedPbKey, PbDetail>>;

export const FEATURED_PB_KEYS: FeaturedPbKey[] = ["5k", "10k", "half", "full"];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** crew_members.pb_details(JSONB/JSON 문자열)를 안전하게 정규화 — 비어 있는 종목은 제거 */
export function normalizePbDetails(value: unknown): PbDetails {
  let raw: unknown = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const rec = raw as Record<string, unknown>;
  const out: PbDetails = {};
  for (const key of FEATURED_PB_KEYS) {
    const item = rec[key];
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const detail = item as Record<string, unknown>;
    const race = String(detail.race ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);
    const dateRaw = String(detail.date ?? "").trim();
    const date = DATE_RE.test(dateRaw) ? dateRaw : null;
    const shoe = String(detail.shoe ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
    if (!race && !date && !shoe) continue;
    out[key] = { race: race || null, date, shoe: shoe || null };
  }
  return out;
}

/** 대표 PB 종목의 달성 대회 정보를 반환 (비어 있으면 null) */
export function pbDetailFor(details: PbDetails | null | undefined, key: string | null | undefined): PbDetail | null {
  const id = normalizeFeaturedPb(key);
  const detail = details?.[id];
  if (!detail || (!detail.race && !detail.date && !detail.shoe)) return null;
  return { race: detail.race ?? null, date: detail.date ?? null, shoe: detail.shoe ?? null };
}

/** "2026-04-12" → "2026.04.12" */
export function formatPbDate(date: string | null | undefined): string | null {
  if (!date) return null;
  const m = DATE_RE.exec(date.trim());
  return m ? date.trim().replace(/-/g, ".") : date.trim();
}
