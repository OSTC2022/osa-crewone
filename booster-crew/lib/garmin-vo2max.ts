/**
 * 가민 VO2 Max(최대산소섭취량) — 가민이 실제로 기록·전송한 값만 다룬다.
 *
 *  · 가민 워치/앱이 계산한 VO2 Max 를 아래 경로 중 값이 있는 곳에서 읽는다.
 *      1) 크루원 가민 기록 raw_payload 의 vO2Max / vO2MaxValue (가민 활동 요약 push)
 *      2) 원스텝 garmin_wellness_daily.vo2max (가민 dailies · userMetrics · Personal API 일별 VO2 Max)
 *      3) 원스텝 garmin_activities.vo2max (가민 활동 push 또는 활동별 값)
 *  · VDOT 처럼 페이스로 계산한 추정치를 VO2 Max 라고 표시하지 않는다 — 읽을 실제 값이 없으면 null.
 */

export type GarminVo2MaxSource = "crew_payload" | "wellness_daily" | "garmin_activity";

export type GarminVo2MaxReading = {
  /** 가민이 표시하는 VO2 Max 값 (ml/kg/min) */
  value: number;
  /** 측정일 (YYYY-MM-DD, KST) */
  dateKey: string;
  source: GarminVo2MaxSource;
};

export type GarminVo2Max = {
  value: number;
  dateKey: string;
};

/** 사람이 낼 수 있는 VO2 Max 범위 — 이 밖의 값은 오류·더미로 보고 버린다 */
const VO2_MAX_MIN = 15;
const VO2_MAX_MAX = 95;

/** 가민 VO2 Max 숫자 정규화 — 숫자/문자열 모두 허용, 범위 밖·빈 값은 null */
export function parseVo2MaxNumber(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(n)) return null;
  if (n < VO2_MAX_MIN || n > VO2_MAX_MAX) return null;
  return Math.round(n * 10) / 10;
}

/**
 * raw_payload 에서 가민 VO2 Max 를 꺼낸다.
 * 가민 push 활동 요약은 `vO2Max`, 일별/웰니스는 `vo2Max`·`vo2max`, Personal API 는 `vO2MaxValue`·`vO2MaxPreciseValue` 를 쓴다.
 * 표시값(정수에 가까운 값)을 우선하고 precise 값은 폴백으로만 쓴다.
 */
const RAW_PAYLOAD_KEYS = [
  "vO2Max",
  "vO2MaxValue",
  "vo2Max",
  "vo2max",
  "vO2MaxPreciseValue",
  "vo2MaxPreciseValue",
] as const;

export function pickVo2MaxFromRawPayload(raw: unknown): number | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const lower = new Map<string, unknown>();
  for (const [k, v] of Object.entries(record)) lower.set(k.toLowerCase(), v);
  for (const key of RAW_PAYLOAD_KEYS) {
    const candidate = key in record ? record[key] : lower.get(key.toLowerCase());
    const n = parseVo2MaxNumber(candidate);
    if (n != null) return n;
  }
  return null;
}

function isDateKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** 후보 중 가장 최근 측정일의 VO2 Max 를 고른다 (같은 날이면 일별 웰니스 → 활동 → 크루 payload 순) */
export function pickLatestVo2Max(readings: GarminVo2MaxReading[]): GarminVo2Max | null {
  const valid = readings.filter(
    (r): r is GarminVo2MaxReading =>
      Boolean(r) && isDateKey(String(r.dateKey ?? "")) && parseVo2MaxNumber(r.value) != null,
  );
  if (valid.length === 0) return null;
  const rank: Record<GarminVo2MaxSource, number> = {
    wellness_daily: 3,
    garmin_activity: 2,
    crew_payload: 1,
  };
  const best = valid
    .slice()
    .sort((a, b) => {
      const byDate = b.dateKey.localeCompare(a.dateKey);
      if (byDate !== 0) return byDate;
      const bySource = (rank[b.source] ?? 0) - (rank[a.source] ?? 0);
      if (bySource !== 0) return bySource;
      return b.value - a.value;
    })[0];
  return { value: parseVo2MaxNumber(best.value) as number, dateKey: best.dateKey };
}

/** 두 VO2 Max 중 측정일이 더 최근인 값 (같은 날이면 a 우선) */
export function pickNewerVo2Max(a: GarminVo2Max | null, b: GarminVo2Max | null): GarminVo2Max | null {
  if (!a) return b;
  if (!b) return a;
  return b.dateKey > a.dateKey ? b : a;
}

/** 표시용 — 62.0 → "62", 62.3 → "62.3" */
export function formatVo2MaxValue(value: number): string {
  const n = Math.round(value * 10) / 10;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** "2026-12-14" → "12월 14일" */
export function formatVo2MaxDateKo(dateKey: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey ?? ""));
  if (!m) return "";
  return `${Number(m[2])}월 ${Number(m[3])}일`;
}
