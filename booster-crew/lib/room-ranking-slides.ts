/**
 * 크루방 월간 랭킹 슬라이드 — 순수 로직 (DB · next · React import 금지)
 *
 *  · 탭 순서
 *      평소(진행 중 이벤트 없음):  마일리지 → 출석 → Sub-3 vs 크루원
 *      이벤트(챌린지) 진행 중:     이벤트 → 마일리지 → 출석 → Sub-3 vs 크루원
 *  · 좌우 이동은 양방향 순환 — 마지막 → 첫 번째, 첫 번째 → 마지막
 *  · 「Sub-3 vs 크루원」 맞대결 계산 — 이번 달 마일리지 기준
 *      Sub-3 주자 팀(풀코스 3:00:00 미만) vs 나머지 크루원 팀: 인원 · 합계 · 1인 평균 · 우세 · 상위 멤버
 *  · 클라이언트 컴포넌트(RankingCarousel · 크루방 랭킹 패널)와 단위 테스트가 같은 함수를 쓴다.
 */
import type { CrewRankingMember } from "@/lib/crew-ranking";

export const ROOM_RANKING_SLIDE_IDS = ["event", "mileage", "attendance", "sub3"] as const;
export type RoomRankingSlideId = (typeof ROOM_RANKING_SLIDE_IDS)[number];

/** 평소 순서 — 마일리지 → 출석 → Sub-3 vs 크루원 */
export const ROOM_RANKING_BASE_ORDER: readonly RoomRankingSlideId[] = ["mileage", "attendance", "sub3"];
/** 이벤트(챌린지) 진행 중 순서 — 이벤트 → 마일리지 → 출석 → Sub-3 vs 크루원 */
export const ROOM_RANKING_EVENT_ORDER: readonly RoomRankingSlideId[] = ["event", "mileage", "attendance", "sub3"];

/** 진행 중인 이벤트(챌린지) 유무로 랭킹 슬라이드 탭 순서를 정한다 (새 배열 반환) */
export function resolveRoomRankingSlideOrder(opts: { hasActiveEvent?: boolean } = {}): RoomRankingSlideId[] {
  return [...(opts?.hasActiveEvent ? ROOM_RANKING_EVENT_ORDER : ROOM_RANKING_BASE_ORDER)];
}

/** 0 기반 슬라이드 인덱스를 좌/우(±1)로 한 칸 순환 이동 — 양 끝에서 반대편으로 wrap */
export function stepRoomRankingSlideIndex(index: number, dir: 1 | -1, count: number): number {
  const n = Math.trunc(Number(count));
  if (!Number.isFinite(n) || n <= 0) return 0;
  const i = Number.isFinite(index) ? Math.trunc(index) : 0;
  const d = dir < 0 ? -1 : 1;
  return (((i + d) % n) + n) % n;
}

/** 순서 배열에서 현재 슬라이드의 다음(1)/이전(-1) 슬라이드 id — 양 끝 순환 */
export function stepRoomRankingSlideId(
  order: readonly RoomRankingSlideId[],
  current: RoomRankingSlideId,
  dir: 1 | -1,
): RoomRankingSlideId | null {
  if (order.length === 0) return null;
  const idx = order.indexOf(current);
  if (idx < 0) return order[0];
  return order[stepRoomRankingSlideIndex(idx, dir, order.length)] ?? null;
}

/* -------------------------------------------------------------------------- */
/*  👑 Sub-3 vs 크루원 맞대결                                                   */
/* -------------------------------------------------------------------------- */

export type Sub3BattleMember = {
  id: string;
  name: string;
  avatarUrl: string | null;
  avatarFrame?: string | null;
  monthlyKm: number;
  runCount: number;
};

export type Sub3BattleSide = {
  key: "sub3" | "crew";
  /** 그 팀 인원 (0명이면 빈 팀) */
  memberCount: number;
  /** 이번 달 합계 km (소수 1자리) */
  totalKm: number;
  /** 1인 평균 km (소수 1자리 · 0명이면 0) */
  avgKm: number;
  /** 이번 달 km 상위 멤버 (최대 topN · km 0 인원은 제외) */
  top: Sub3BattleMember[];
};

export type Sub3Battle = {
  sub3: Sub3BattleSide;
  crew: Sub3BattleSide;
  /** 1인 평균 km 우세 — "tie" = 동률 또는 비교할 인원이 없음 */
  leader: "sub3" | "crew" | "tie";
  /** 1인 평균 차이(km, 절댓값 · 소수 1자리) */
  leadKm: number;
  /** 양 팀 합계 km */
  totalKm: number;
  /** 합계 km 에서 Sub-3 주자 팀이 차지하는 비중(%) — 0~100 정수, 합계 0이면 0 */
  sub3SharePct: number;
  /** Sub-3 주자 수 (sub3.memberCount 단축) */
  sub3Count: number;
};

function round1(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 10) / 10;
}

function normalizeKm(raw: unknown): number {
  const n = Number(raw ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function toBattleMember(m: CrewRankingMember): Sub3BattleMember {
  return {
    id: m.id,
    name: m.name,
    avatarUrl: m.avatarUrl ?? null,
    avatarFrame: m.avatarFrame ?? null,
    monthlyKm: round1(normalizeKm(m.monthlyKm)),
    runCount: Math.max(0, Math.trunc(Number(m.runCount ?? 0)) || 0),
  };
}

/**
 * 이번 달 마일리지 랭킹 멤버(ranked) → 「Sub-3 vs 크루원」 맞대결.
 *  · sub3=true 인 크루원 = Sub-3 주자 팀, 나머지 = 크루원 팀
 *  · 우세는 1인 평균 km 로 판정(인원이 달라도 공정) — 동률이면 tie
 *  · 합계 비중(sub3SharePct)은 분할 바 표시용
 *  · 입력 배열은 바꾸지 않는다 (새 객체 반환)
 */
export function buildSub3Battle(members: readonly CrewRankingMember[], topN = 3): Sub3Battle {
  const safeTopN = Math.max(0, Math.trunc(Number(topN)) || 0);
  const sub3Rows: Sub3BattleMember[] = [];
  const crewRows: Sub3BattleMember[] = [];
  for (const m of members ?? []) {
    if (!m || typeof m.id !== "string") continue;
    const row = toBattleMember(m);
    if (m.sub3 === true) sub3Rows.push(row);
    else crewRows.push(row);
  }
  const byKm = (a: Sub3BattleMember, b: Sub3BattleMember) =>
    b.monthlyKm - a.monthlyKm || b.runCount - a.runCount || a.name.localeCompare(b.name, "ko");
  sub3Rows.sort(byKm);
  crewRows.sort(byKm);

  const sum = (rows: Sub3BattleMember[]) => rows.reduce((acc, r) => acc + r.monthlyKm, 0);
  const sub3TotalRaw = sum(sub3Rows);
  const crewTotalRaw = sum(crewRows);
  const sub3Total = round1(sub3TotalRaw);
  const crewTotal = round1(crewTotalRaw);
  const sub3Avg = sub3Rows.length > 0 ? round1(sub3TotalRaw / sub3Rows.length) : 0;
  const crewAvg = crewRows.length > 0 ? round1(crewTotalRaw / crewRows.length) : 0;

  let leader: Sub3Battle["leader"] = "tie";
  if (sub3Rows.length > 0 && crewRows.length > 0 && sub3Avg !== crewAvg) {
    leader = sub3Avg > crewAvg ? "sub3" : "crew";
  }
  const totalKm = round1(sub3TotalRaw + crewTotalRaw);
  const sub3SharePct =
    sub3TotalRaw + crewTotalRaw > 0 ? Math.max(0, Math.min(100, Math.round((sub3TotalRaw / (sub3TotalRaw + crewTotalRaw)) * 100))) : 0;

  const topOf = (rows: Sub3BattleMember[]) => rows.filter((r) => r.monthlyKm > 0).slice(0, safeTopN);

  return {
    sub3: { key: "sub3", memberCount: sub3Rows.length, totalKm: sub3Total, avgKm: sub3Avg, top: topOf(sub3Rows) },
    crew: { key: "crew", memberCount: crewRows.length, totalKm: crewTotal, avgKm: crewAvg, top: topOf(crewRows) },
    leader,
    leadKm: round1(Math.abs(sub3Avg - crewAvg)),
    totalKm,
    sub3SharePct,
    sub3Count: sub3Rows.length,
  };
}
