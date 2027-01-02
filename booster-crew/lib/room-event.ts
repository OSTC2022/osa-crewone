/**
 * 크루방 「🔥 이벤트」 슬라이드 — 진행 중인 챌린지 요약 (순수 모듈 · DB · next import 금지)
 *
 *  · 크루방 홈(랭킹) 캐러셀 맨 앞 슬라이드: status='active' 이고 아직 끝나지 않은(end_date >= 오늘) 챌린지가 있을 때만.
 *  · buildChallengeBoard(lib/challenges.ts) 가 계산한 ChallengeBoard 를 화면에 그릴 작은 요약으로 줄인다
 *    (제목 · 개인전/팀전 · D-day · 기간 진행률 · 합계 · 참여 인원 · 상위 팀/개인 · 보상 문구).
 *  · 서버 로더(lib/room-event-server.ts) · 클라이언트 카드 · 단위 테스트가 함께 쓴다.
 */
import type { ChallengeBoard } from "@/lib/challenges";

export type RoomEventTeam = {
  id: string;
  name: string;
  color: string;
  totalKm: number;
  progressPct: number;
  rank: number | null;
  memberCount: number;
};

export type RoomEventMember = {
  id: string;
  name: string;
  avatarUrl: string | null;
  totalKm: number;
  runCount: number;
  rank: number | null;
  teamName: string | null;
  teamColor: string | null;
};

export type RoomEventSummary = {
  id: string;
  title: string;
  mode: "individual" | "team";
  /** "D-5" · "D-DAY" · "시작 D-2" 등 buildChallengeBoard 의 진행 라벨 */
  dayLabel: string;
  periodLabel: string;
  startDate: string;
  endDate: string;
  periodPct: number;
  totalKm: number;
  totalRuns: number;
  memberCount: number;
  activeMemberCount: number;
  targetKm: number;
  rewardText: string | null;
  topTeams: RoomEventTeam[];
  topIndividuals: RoomEventMember[];
};

export type RoomChallengeLite = {
  id: string;
  status: string;
  start_date?: string | Date | null;
  end_date?: string | Date | null;
};

function dateKey10(raw: string | Date | null | undefined): string {
  if (!raw) return "";
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  return String(raw).slice(0, 10);
}

/**
 * 진행 중인 이벤트(챌린지) 하나를 고른다 — 없으면 null.
 *  · status === "active" 이고 end_date 가 오늘(YYYY-MM-DD, KST) 이후(당일 포함)
 *  · 입력 순서를 존중한다(getChallengesByCrew 는 진행 중 우선 → 최신 생성순)
 */
export function pickRoomActiveChallenge<T extends RoomChallengeLite>(
  challenges: readonly T[] | null | undefined,
  today: string,
): T | null {
  const day = dateKey10(today);
  for (const row of challenges ?? []) {
    if (!row || row.status !== "active") continue;
    const end = dateKey10(row.end_date);
    if (end && day && end < day) continue;
    return row;
  }
  return null;
}

/** ChallengeBoard → 크루방 이벤트 슬라이드 요약 (상위 팀·개인 최대 3명) */
export function summarizeRoomEvent(board: ChallengeBoard): RoomEventSummary {
  const teams = (board.teams ?? [])
    .filter((t) => t && typeof t.teamId === "string")
    .slice()
    .sort((a, b) => b.totalKm - a.totalKm || a.name.localeCompare(b.name, "ko"))
    .slice(0, 3)
    .map((t) => ({
      id: t.teamId,
      name: t.name,
      color: t.color,
      totalKm: t.totalKm,
      progressPct: t.progressPct,
      rank: t.rank,
      memberCount: t.memberCount,
    }));

  const individuals = (board.individual ?? [])
    .filter((m) => m && typeof m.memberId === "string" && m.totalKm > 0)
    .slice()
    .sort((a, b) => b.totalKm - a.totalKm || b.runCount - a.runCount || a.name.localeCompare(b.name, "ko"))
    .slice(0, 3)
    .map((m) => ({
      id: m.memberId,
      name: m.name,
      avatarUrl: m.avatarUrl ?? null,
      totalKm: m.totalKm,
      runCount: m.runCount,
      rank: m.rank,
      teamName: m.teamName ?? null,
      teamColor: m.teamColor ?? null,
    }));

  return {
    id: board.id,
    title: board.title,
    mode: board.mode === "team" ? "team" : "individual",
    dayLabel: board.dayLabel,
    periodLabel: board.periodLabel,
    startDate: board.startDate,
    endDate: board.endDate,
    periodPct: board.periodPct,
    totalKm: board.totalKm,
    totalRuns: board.totalRuns,
    memberCount: board.memberCount,
    activeMemberCount: board.activeMemberCount,
    targetKm: board.targetKm,
    rewardText: board.rewardText ?? null,
    topTeams: teams,
    topIndividuals: individuals,
  };
}
