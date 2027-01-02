import { getCurrentSeason, getSeasonLogs } from "@/lib/data";
import { getAllApprovedMemberships } from "@/lib/crew-memberships";
import type { SeasonPhase } from "@/lib/season";
import { buildCrewStats, type CrewSeasonStats } from "@/lib/stats";
import { getDb } from "@/lib/supabase";
import type { CrewMemberRow, CrewRow, CrewSeasonRow } from "@/lib/types";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export type SeasonBattleSnapshot = {
  season: CrewSeasonRow | null;
  phase: SeasonPhase | null;
  /** 참전 신청한 크루만(totalKm 내림차순) — 대항전 순위 계산의 기본 순서 */
  participating: CrewSeasonStats[];
  /** 승인된 전체 크루의 스탯(미참전 포함) */
  allStats: CrewSeasonStats[];
};

/** 현재(진행 중 → 예정 → 최근 종료) 시즌의 크루 대항전 스냅샷 */
export async function loadSeasonBattleSnapshot(): Promise<SeasonBattleSnapshot> {
  const current = await getCurrentSeason();
  const season = current?.season ?? null;
  const phase = current?.phase ?? null;
  const entries = current?.entries ?? [];
  if (!season) return { season: null, phase: null, participating: [], allStats: [] };

  const db = getDb();
  const [{ data: crewsData }, membershipsData, logs] = await Promise.all([
    db.from("crews").select(CREW_PUBLIC_COLUMNS).order("created_at", { ascending: true }),
    // 다중 크루(crew_memberships) 기준 — 회원이 2개 크루에 있으면 두 크루 인원/평균에 포함
    getAllApprovedMemberships().catch(() => []),
    getSeasonLogs(season),
  ]);
  const crews = ((crewsData as CrewRow[]) ?? []).filter((c) => (c.approval_status ?? "approved") === "approved");
  const members = (membershipsData ?? []).map((m) => ({
    id: m.id,
    crew_id: m.crew_id,
    name: m.name,
    team_id: m.team_id,
  })) as Pick<CrewMemberRow, "id" | "crew_id" | "name" | "team_id">[];
  const allStats = buildCrewStats({ crews, entries, members, logs });
  const participating = allStats
    .filter((s) => s.entry !== null)
    .sort((a, b) => b.totalKm - a.totalKm || b.avgPerMemberKm - a.avgPerMemberKm || a.crew.name.localeCompare(b.crew.name));
  return { season, phase, participating, allStats };
}
