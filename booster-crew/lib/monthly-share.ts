/**
 * 크루원 월 마일리지 공유 — 순수 집계·포맷 헬퍼 (서버·클라이언트·단위 테스트 공용)
 *
 *  · 선택한 월(기본: 현재 KST 월)의 1일 ~ 그 달 마지막 기록까지, 개인 러닝 기록의
 *    실제 원거리(distance_km · 없으면 credited_km)를 **100% 그대로** 합산한다.
 *    (일일 20km 상한 · 주말 가중치 · 시즌 룰 등은 일절 적용하지 않는다)
 *  · 브라우저 Canvas 렌더러(components/monthly-share-canvas.ts)가 이 요약만 보고
 *    1080×1920 투명 PNG(또는 사진 위 오버레이)를 그린다.
 *  · 월간 합계에는 단일 코스 경로를 쓰지 않는다 — 순수 월간 마일리지 전용 투명 스티커 4종.
 *  · `@/` 별칭 import 없이 단독으로 동작하게 둔다 (node --test 타입 스트리핑 단위 테스트용).
 */

export const SHARE_MONTHS_FULL = [
  "JANUARY",
  "FEBRUARY",
  "MARCH",
  "APRIL",
  "MAY",
  "JUNE",
  "JULY",
  "AUGUST",
  "SEPTEMBER",
  "OCTOBER",
  "NOVEMBER",
  "DECEMBER",
] as const;

export const SHARE_MONTHS_SHORT = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

/** 월간 템플릿 — 모두 투명 PNG 스티커(1080×1920 · 전부 영문) 4종 */
export type MonthlyShareTemplateId = "monthStack" | "bigNumber" | "arcRing" | "storyBar";

export type MonthlyShareTemplateDef = {
  id: MonthlyShareTemplateId;
  /** 템플릿 탭/캔버스에 보이는 영문 이름 */
  name: string;
  /** 한 줄 소개 (한글) */
  sub: string;
};

export const MONTHLY_SHARE_TEMPLATES: readonly MonthlyShareTemplateDef[] = [
  {
    id: "monthStack",
    name: "Month Stack",
    sub: "월간 합계 미니멀 세로 스택 — 거리·활동·시간·페이스",
  },
  {
    id: "bigNumber",
    name: "Big Number",
    sub: "에디토리얼 초대형 거리 숫자 + 강조선 + 한 줄 요약",
  },
  {
    id: "arcRing",
    name: "Arc Ring",
    sub: "포인트 컬러 원형 링 — 중앙 거리 · RUNS/TIME · PACE",
  },
  {
    id: "storyBar",
    name: "Story Bar",
    sub: "사진 옆 여백에 얹는 슬림 좌측 정렬 스토리 컬럼",
  },
];

export function monthlyShareTemplateById(id: MonthlyShareTemplateId): MonthlyShareTemplateDef {
  return MONTHLY_SHARE_TEMPLATES.find((t) => t.id === id) ?? MONTHLY_SHARE_TEMPLATES[0];
}

/** 개인 기록 — crew_mileage_logs 행 중 월간 집계에 필요한 필드만 */
export type MonthlyShareRecordLike = {
  id?: string | null;
  activity_date?: string | null;
  distance_km?: number | string | null;
  credited_km?: number | string | null;
  duration_seconds?: number | string | null;
};

export type MonthlyShareSummary = {
  /** "2026-12" */
  monthKey: string;
  year: number;
  /** 1..12 */
  month: number;
  /** "DECEMBER 2026" */
  monthLabel: string;
  /** "DEC 2026" */
  monthShort: string;
  /** "2026.12" */
  shortLabel: string;
  /** "2026년 12월" (모달 UI) */
  titleKo: string;
  /** 실제 거리 합계 (원거리 100% · 2자리 반올림) */
  totalKm: number;
  /** "302.4" */
  totalKmText: string;
  runCount: number;
  totalSeconds: number;
  /** "24h 35m" · 시간 기록이 없으면 "-" */
  durationText: string;
  hasDuration: boolean;
  /** 시간 기록이 있는 기록들의 (총 시간 ÷ 총 거리) — 없으면 null */
  avgPaceSecPerKm: number | null;
  /** "5'02\" /km" · 없으면 null */
  paceText: string | null;
  firstDateKey: string | null;
  lastDateKey: string | null;
  /** "DEC 1 – 28, 2026" */
  periodText: string;
};

/** Big Number 하단 한 줄 요약 — "32 RUNS · 24h 35m · 4'53\"/km" (값 없는 항목은 자동 생략) */
export function monthlySummaryLine(s: Pick<MonthlyShareSummary, "runCount" | "hasDuration" | "durationText" | "paceText">): string {
  const parts: string[] = [`${s.runCount} RUNS`];
  if (s.hasDuration) parts.push(s.durationText);
  if (s.paceText) parts.push(s.paceText.replace(" /km", "/km"));
  return parts.join(" · ");
}

/* ── 월 키 파싱 · 라벨 ───────────────────────────────────────── */

export function parseMonthKey(monthKey: string | null | undefined): { y: number; m: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthKey ?? ""));
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(y) || y < 2000 || y > 2100 || m < 1 || m > 12) return null;
  return { y, m };
}

export function isValidMonthKey(monthKey: string | null | undefined): monthKey is string {
  return parseMonthKey(monthKey) !== null;
}

function partsOf(monthKey: string): { y: number; m: number } {
  return parseMonthKey(monthKey) ?? { y: 1970, m: 1 };
}

/** "2026-12" → "DECEMBER 2026" */
export function monthLabelUpper(monthKey: string): string {
  const { y, m } = partsOf(monthKey);
  return `${SHARE_MONTHS_FULL[m - 1]} ${y}`;
}

/** "2026-12" → "DEC 2026" */
export function monthShortUpper(monthKey: string): string {
  const { y, m } = partsOf(monthKey);
  return `${SHARE_MONTHS_SHORT[m - 1]} ${y}`;
}

/** "2026-12" → "2026.12" */
export function monthDotLabel(monthKey: string): string {
  const { y, m } = partsOf(monthKey);
  return `${y}.${String(m).padStart(2, "0")}`;
}

/** "2026-12" → "2026년 12월" */
export function monthTitleKo(monthKey: string): string {
  const { y, m } = partsOf(monthKey);
  return `${y}년 ${m}월`;
}

/* ── 포맷 ─────────────────────────────────────────────────── */

/** km → "302.4" (100 이상 1자리 · 미만 2자리 · 뒤쪽 0 은 자연스럽게 정리) */
export function formatMonthlyKm(km: number | null | undefined): string {
  const n = Number(km ?? 0);
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 100) {
    const v = Math.round(n * 10) / 10;
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  }
  return String(Math.round(n * 100) / 100);
}

/** 초 → "24h 35m" · 1시간 미만 "42m" · 0 이하면 "-" */
export function formatMonthlyDuration(seconds: number | null | undefined): string {
  const total = Math.round(Number(seconds ?? 0));
  if (!Number.isFinite(total) || total <= 0) return "-";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m`;
}

/** 초/km → "5'02\" /km" · 없으면 null */
export function formatMonthlyPace(secPerKm: number | null | undefined): string | null {
  const s = Number(secPerKm);
  if (!Number.isFinite(s) || s <= 0) return null;
  const total = Math.round(s);
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${m}'${String(sec).padStart(2, "0")}" /km`;
}

export function monthlyShareFileName(monthKey: string, ext: "png" | "jpg" = "png"): string {
  const { y, m } = partsOf(monthKey);
  return `crewone-month-${y}-${String(m).padStart(2, "0")}.${ext}`;
}

export function monthlyOverlayFileName(monthKey: string, ext: "png" | "jpg" = "png"): string {
  const { y, m } = partsOf(monthKey);
  return `crewone-month-overlay-${y}-${String(m).padStart(2, "0")}.${ext}`;
}

/* ── 거리 · 경로 정규화 ─────────────────────────────────────── */

/** 개인 거리 — 실제 원거리(distance_km) 우선, 없으면 credited_km (me-monthly 와 같은 규칙 · 상한 없음) */
export function monthlyRecordDistanceKm(log: Pick<MonthlyShareRecordLike, "distance_km" | "credited_km">): number {
  const dist = Number(log.distance_km ?? 0);
  const credited = Number(log.credited_km ?? 0);
  if (Number.isFinite(dist) && dist > 0) return dist;
  if (Number.isFinite(credited) && credited > 0) return credited;
  return 0;
}

/* ── 월간 집계 ─────────────────────────────────────────────── */

const round2 = (n: number) => Math.round(n * 100) / 100;

/** 월간 공유용 — 해당 월의 개인 기록을 원거리 100%로 합산한다 (상한 · 가중치 없음) */
export function buildMonthlyShare(
  records: readonly MonthlyShareRecordLike[],
  monthKey: string,
): MonthlyShareSummary {
  const validMonth = isValidMonthKey(monthKey);
  const key = validMonth ? monthKey : "1970-01";
  const { y, m } = partsOf(key);
  let totalKm = 0;
  let runCount = 0;
  let totalSeconds = 0;
  let timedKm = 0;
  let firstDateKey: string | null = null;
  let lastDateKey: string | null = null;

  for (const log of records ?? []) {
    const dateKey = String(log?.activity_date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    if (dateKey.slice(0, 7) !== key) continue;
    const km = monthlyRecordDistanceKm(log);
    if (!(km > 0)) continue;
    totalKm += km;
    runCount += 1;
    if (!firstDateKey || dateKey < firstDateKey) firstDateKey = dateKey;
    if (!lastDateKey || dateKey > lastDateKey) lastDateKey = dateKey;

    const dur = Number(log.duration_seconds ?? 0);
    if (Number.isFinite(dur) && dur > 0) {
      totalSeconds += dur;
      timedKm += km;
    }
  }

  const avgPaceSecPerKm = timedKm > 0 && totalSeconds > 0 ? totalSeconds / timedKm : null;
  let periodText = `${SHARE_MONTHS_SHORT[m - 1]} ${y}`;
  if (firstDateKey && lastDateKey) {
    const d1 = Number(firstDateKey.slice(8, 10));
    const d2 = Number(lastDateKey.slice(8, 10));
    periodText = d1 === d2 ? `${SHARE_MONTHS_SHORT[m - 1]} ${d1}, ${y}` : `${SHARE_MONTHS_SHORT[m - 1]} ${d1} – ${d2}, ${y}`;
  }

  return {
    monthKey: key,
    year: y,
    month: m,
    monthLabel: monthLabelUpper(key),
    monthShort: monthShortUpper(key),
    shortLabel: monthDotLabel(key),
    titleKo: monthTitleKo(key),
    totalKm: round2(totalKm),
    totalKmText: formatMonthlyKm(totalKm),
    runCount,
    totalSeconds,
    durationText: formatMonthlyDuration(totalSeconds),
    hasDuration: totalSeconds > 0,
    avgPaceSecPerKm,
    paceText: formatMonthlyPace(avgPaceSecPerKm),
    firstDateKey,
    lastDateKey,
    periodText,
  };
}

/* ── 데이터 있는 월 목록 · 이전/다음 월 이동 ─────────────────── */

/**
 * 기록이 있는 월(YYYY-MM) 목록 — 최신 월이 앞.
 *  · includeMonthKey 를 주면 아직 기록이 없어도 그 달(기본: 현재 KST 월)을 맨 앞에 포함한다.
 */
export function listShareMonths(
  records: readonly MonthlyShareRecordLike[],
  opts?: { includeMonthKey?: string | null },
): string[] {
  const set = new Set<string>();
  for (const log of records ?? []) {
    const dateKey = String(log?.activity_date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    set.add(dateKey.slice(0, 7));
  }
  const include = opts?.includeMonthKey;
  if (include && isValidMonthKey(include)) set.add(include);
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

/** 월 목록 안에서 현재 월 기준 이전(older = 더 과거) · 다음(newer = 더 최근) 월 */
export function neighborShareMonths(
  months: readonly string[],
  current: string,
): { older: string | null; newer: string | null } {
  const sorted = [...months].sort((a, b) => b.localeCompare(a));
  const idx = sorted.indexOf(current);
  if (idx < 0) {
    const older = sorted.find((m) => m < current) ?? null;
    const newer = sorted.find((m) => m > current) ?? null;
    return { older, newer };
  }
  return {
    older: idx + 1 < sorted.length ? sorted[idx + 1] : null,
    newer: idx - 1 >= 0 ? sorted[idx - 1] : null,
  };
}
