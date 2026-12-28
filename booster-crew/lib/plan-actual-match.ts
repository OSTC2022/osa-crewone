/**
 * 크루원 「맞춤 훈련 계획 vs 실제 기록」 — 순수 매칭 헬퍼 (서버·클라이언트·단위 테스트 공용)
 *
 *  · 회원의 crew_mileage_logs(가민 자동 연동 · 원스텝 자동 팬아웃 · .FIT/.GPX 업로드 포함)를
 *    날짜(KST · activity_date DATE) 기준으로 하루 단위 합산해 계획 거리와 비교한다.
 *  · 읽기 전용 — DB 완료 체크(completed_dates)를 자동으로 덮어쓰지 않는다.
 *  · 복수 러닝이면 당일 합산(거리 합 · 시간 합), 평균 페이스 = 합산 시간 ÷ 합산 거리.
 */

export type PlanActualLogRow = {
  activity_date?: string | null;
  distance_km?: number | string | null;
  duration_seconds?: number | string | null;
  activity_type?: string | null;
  source?: string | null;
};

export type ActualDaySummary = {
  /** YYYY-MM-DD (KST) */
  date: string;
  /** 당일 합산 거리(km, 소수 2자리) */
  distanceKm: number;
  /** 당일 합산 시간(초) — 시간 기록이 하나도 없으면 null */
  durationSec: number | null;
  /** 평균 페이스(초/km) — 거리·시간이 모두 있을 때만 */
  avgPaceSecPerKm: number | null;
  /** 당일 러닝 개수(합산 전) */
  runCount: number;
  /** 활동 종류(중복 제거) */
  activityTypes: string[];
  /** 기록 출처(중복 제거: garmin · manual · coros · suunto · file 등) */
  sources: string[];
};

export type PlanActualStatus = "matched" | "partial" | "over" | "extra" | "none";

export type PlanActualComparison = {
  date: string;
  /** 계획 거리(km) — 휴식일이면 null */
  plannedKm: number | null;
  /** 실제 거리(km, 소수 2자리) */
  actualKm: number;
  /** 계획 대비 달성률(%) — 계획 거리가 0/null 이면 null */
  percent: number | null;
  status: PlanActualStatus;
  durationSec: number | null;
  avgPaceSecPerKm: number | null;
  runCount: number;
};

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function toNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normalizeDateKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const m = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

/** crew_mileage_logs 행 → 날짜별 합산 요약 (날짜 오름차순 키) */
export function summarizeActualLogs(rows: PlanActualLogRow[] | null | undefined): Record<string, ActualDaySummary> {
  const acc = new Map<
    string,
    { distance: number; duration: number; hasDuration: boolean; runCount: number; types: Set<string>; sources: Set<string> }
  >();
  for (const row of rows ?? []) {
    const date = normalizeDateKey(row?.activity_date);
    if (!date) continue;
    const km = toNumber(row?.distance_km);
    if (km === null || km <= 0) continue;
    const dur = toNumber(row?.duration_seconds);
    let cur = acc.get(date);
    if (!cur) {
      cur = { distance: 0, duration: 0, hasDuration: false, runCount: 0, types: new Set(), sources: new Set() };
      acc.set(date, cur);
    }
    cur.distance += km;
    cur.runCount += 1;
    if (dur !== null && dur > 0) {
      cur.duration += dur;
      cur.hasDuration = true;
    }
    if (row?.activity_type) cur.types.add(String(row.activity_type));
    if (row?.source) cur.sources.add(String(row.source));
  }
  const out: Record<string, ActualDaySummary> = {};
  for (const [date, cur] of Array.from(acc.entries()).sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const distanceKm = round2(cur.distance);
    const durationSec = cur.hasDuration ? Math.round(cur.duration) : null;
    const avgPaceSecPerKm =
      durationSec !== null && distanceKm > 0 ? Math.round(durationSec / distanceKm) : null;
    out[date] = {
      date,
      distanceKm,
      durationSec,
      avgPaceSecPerKm,
      runCount: cur.runCount,
      activityTypes: Array.from(cur.types),
      sources: Array.from(cur.sources),
    };
  }
  return out;
}

/** 계획 하루 vs 실제 요약 1줄 비교 — 실제 기록이 없으면 null */
export function comparePlanVsActual(
  planned: { date: string; distanceKm?: number | null; kind?: string | null; isRace?: boolean | null } | null | undefined,
  actual: ActualDaySummary | null | undefined,
): PlanActualComparison | null {
  if (!planned || !actual || actual.distanceKm <= 0) return null;
  const isRest = planned.isRace === true ? false : planned.kind === "rest";
  const plannedRaw = toNumber(planned.distanceKm);
  const plannedKm = !isRest && plannedRaw !== null && plannedRaw > 0 ? round2(plannedRaw) : null;
  let percent: number | null = null;
  let status: PlanActualStatus = "extra";
  if (plannedKm !== null && plannedKm > 0) {
    percent = Math.round((actual.distanceKm / plannedKm) * 100);
    if (percent >= 110) status = "over";
    else if (percent >= 80) status = "matched";
    else status = "partial";
  }
  return {
    date: String(planned.date).slice(0, 10),
    plannedKm,
    actualKm: round2(actual.distanceKm),
    percent,
    status,
    durationSec: actual.durationSec,
    avgPaceSecPerKm: actual.avgPaceSecPerKm,
    runCount: actual.runCount,
  };
}

/** 7.66 → "7.66", 9 → "9" (불필요한 0 제거) */
export function formatActualKm(km: number | null | undefined, digits = 2): string {
  if (km === null || km === undefined || !Number.isFinite(km)) return "-";
  const fixed = km.toFixed(digits);
  return fixed.replace(/\.?0+$/, "");
}

/** 달력 셀용 아주 짧은 거리 표기 — 7.66 → "7.7k", 9 → "9k", 14 → "14k" */
export function compactActualKm(km: number): string {
  if (!Number.isFinite(km) || km <= 0) return "-";
  const rounded = Math.round(km * 10) / 10;
  const text = rounded.toFixed(1).replace(/\.0$/, "");
  return `${text}k`;
}

/** 2730초 → "45분 30초" · "1시간 2분" */
export function formatDurationKorean(sec: number | null | undefined): string | null {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec <= 0) return null;
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return m > 0 ? `${h}시간 ${m}분` : `${h}시간`;
  if (m > 0) return s > 0 ? `${m}분 ${s}초` : `${m}분`;
  return `${s}초`;
}

/** 354초/km → 5'54"/km */
export function formatPacePerKm(secPerKm: number | null | undefined): string | null {
  if (secPerKm === null || secPerKm === undefined || !Number.isFinite(secPerKm) || secPerKm <= 0) return null;
  const total = Math.round(secPerKm);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}'${String(s).padStart(2, "0")}"/km`;
}

/** 예: "실제 7.66km 완료 · 계획 9km (85%)" */
export function formatPlanActualLine(cmp: PlanActualComparison): string {
  const actual = `실제 ${formatActualKm(cmp.actualKm)}km`;
  if (cmp.plannedKm === null) return `${actual} 기록`;
  return `${actual} 완료 · 계획 ${formatActualKm(cmp.plannedKm, 1)}km (${cmp.percent ?? 0}%)`;
}
