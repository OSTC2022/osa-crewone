/**
 * /me 상단 3칸 — 진행 중인 시즌(crew_seasons)이 없을 때 쓰는 '이번 달' 지표 계산.
 *
 *  · 시즌이 없으면 시즌 기반 집계(season_counted_km)가 항상 0이라, 가민 연동이 안 된 것처럼 오해하기 쉽다.
 *  · 대신 crew_mileage_logs 의 이번 달 기록(실제 원거리 distance_km 100% · 없으면 credited_km)으로
 *    개인 마일리지 · 기록 건수 · 크루 내 월간 순위를 계산한다. (badges.summarizeBadgeLogs 의 monthKm 규칙과 동일)
 */

// round2 — rules-core 의 round2 와 동일 (별도 import 없이 단독 테스트 가능하게 로컬 정의)
const round2 = (value: number) => Math.round(value * 100) / 100;

export type MonthlyLogLike = {
  member_id: string;
  activity_date?: string | null;
  distance_km?: number | string | null;
  credited_km?: number | string | null;
};

export type MonthlyMemberStat = { memberId: string; km: number; runCount: number };

export type MonthlySummary = {
  /** YYYY-MM (KST 기준 이번 달) */
  monthKey: string;
  km: number;
  runCount: number;
  rank: number | null;
  memberCount: number;
};

/** 개인 거리 — 실제 원거리(distance_km) 우선, 없으면 credited_km (뱃지 요약과 같은 규칙) */
export function monthlyDistanceKm(log: Pick<MonthlyLogLike, "distance_km" | "credited_km">): number {
  const dist = Number(log.distance_km ?? 0);
  const credited = Number(log.credited_km ?? 0);
  if (Number.isFinite(dist) && dist > 0) return dist;
  if (Number.isFinite(credited) && credited > 0) return credited;
  return 0;
}

/** 이번 달(monthKey = YYYY-MM) 기준 승인 크루원별 마일리지 · 기록 건수 — km 내림차순 → 기록 수 → id */
export function buildMonthlyMemberStats(input: {
  members: Array<{ id: string }>;
  logs: MonthlyLogLike[];
  monthKey: string;
}): MonthlyMemberStat[] {
  const approved = new Set(input.members.map((m) => m.id));
  const map = new Map<string, MonthlyMemberStat>();
  for (const m of input.members) map.set(m.id, { memberId: m.id, km: 0, runCount: 0 });
  for (const log of input.logs) {
    if (!log?.member_id || !approved.has(log.member_id)) continue;
    const dateKey = typeof log.activity_date === "string" ? log.activity_date.slice(0, 10) : "";
    if (!dateKey || dateKey.slice(0, 7) !== input.monthKey) continue;
    const stat = map.get(log.member_id);
    if (!stat) continue;
    stat.runCount += 1;
    stat.km += monthlyDistanceKm(log);
  }
  return Array.from(map.values())
    .map((s) => ({ ...s, km: round2(s.km) }))
    .sort((a, b) => b.km - a.km || b.runCount - a.runCount || a.memberId.localeCompare(b.memberId));
}

/** 이번 달 크루 내 순위(1-based) — 이번 달 기록이 없으면 null (시즌 순위와 같은 표시 규칙) */
export function monthlyRankOf(stats: MonthlyMemberStat[], memberId: string): number | null {
  const idx = stats.findIndex((s) => s.memberId === memberId);
  if (idx < 0 || !stats[idx] || stats[idx].km <= 0) return null;
  return idx + 1;
}

/** monthKey(YYYY-MM) → "12월" (형식이 이상하면 원문 그대로) */
export function monthLabelKo(monthKey: string): string {
  const m = Number(String(monthKey ?? "").slice(5, 7));
  return Number.isFinite(m) && m >= 1 && m <= 12 ? `${m}월` : String(monthKey ?? "");
}
