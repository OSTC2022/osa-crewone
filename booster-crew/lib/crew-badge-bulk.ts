import type { SupabaseClient } from "@supabase/supabase-js";

import {
  EMPTY_CREW_BADGE_STATS,
  evaluateCrewBadges,
  type CrewBadgeStats,
} from "@/lib/crew-badges";
import { getAllApprovedMemberships } from "@/lib/crew-memberships";
import { getEndedSeasons, getSeasonLogs } from "@/lib/data";
import { rankCrewStats } from "@/lib/season-ranking";
import { sharedSignupHasCrewColumn } from "@/lib/shared-marathon-data";
import { resolveSharedSignupScope } from "@/lib/shared-marathon-scope";
import { buildCrewStats } from "@/lib/stats";
import type { CrewMemberRow, CrewRow, CrewSeasonEntryRow } from "@/lib/types";

type ApprovedMemberLite = { id: string; crew_id: string; pb_full?: string | null };

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function parsePbMinutes(raw: string | null | undefined): number | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  const hms = text.match(/^(\d{1,2})\s*[:시간]\s*(\d{1,2})\s*(?:[:분]\s*(\d{1,2})(?:\.\d+)?\s*초?)?/);
  if (!hms) return null;
  const h = Number(hms[1]);
  const m = Number(hms[2]);
  const s = Number(hms[3] ?? 0);
  if (m >= 60) return null;
  return h * 60 + m + s / 60;
}

function isFullDistance(raw: unknown): boolean {
  const v = String(raw ?? "").trim().toLowerCase();
  return v === "full" || v === "42k" || v === "42km" || v === "풀" || v === "marathon";
}

/**
 * 광장 크루 디렉터리용 — 승인 크루 전체의 크루 뱃지 통계를 한 번에(벌크 쿼리 6개) 계산한다.
 *  · lib/crew-badges-server.ts loadCrewBadges(크루 1개)의 벌크 버전 — 같은 지표·같은 규칙으로
 *    evaluateCrewBadges 를 돌려 크루별 "획득 크루 뱃지 수"를 구한다 (엠블럼 테두리 해금 판정용).
 *  · 실패해도 빈 맵을 반환해 디렉터리 렌더링은 계속된다.
 */
export async function loadCrewBadgeStatsBulk(
  db: SupabaseClient,
  input: {
    crews: CrewRow[];
    members: ApprovedMemberLite[];
    today: string;
    memberCountByCrew: Map<string, number>;
    monthlyKmByCrew: Map<string, number>;
    totalKmByCrew: Map<string, number>;
    postCountByCrew: Map<string, number>;
  },
): Promise<Map<string, CrewBadgeStats>> {
  const { crews, members, today } = input;
  const out = new Map<string, CrewBadgeStats>();
  try {
    const crewIds = crews.map((c) => c.id);
    if (crewIds.length === 0) return out;

    const hasCrewColumn = await sharedSignupHasCrewColumn();
    const sharedSignupSelect = hasCrewColumn ? "event_id, member_id, crew_id" : "event_id, member_id, distances";

    const memberIds = members.map((m) => m.id);
    const crewIdsByMember = new Map<string, string[]>();
    for (const m of members) {
      const list = crewIdsByMember.get(m.id) ?? [];
      if (!list.includes(m.crew_id)) list.push(m.crew_id);
      crewIdsByMember.set(m.id, list);
    }

    const [
      regularRunsRes,
      attendanceRes,
      sharedSignupsRes,
      crewSignupsRes,
      officialRes,
      entriesRes,
      endedSeasons,
    ] = await Promise.all([
      db
        .from("crew_training_days")
        .select("crew_id")
        .eq("is_regular_run", true)
        .eq("is_hidden", false)
        .lte("schedule_date", today),
      db.from("crew_attendance_records").select("crew_id").eq("status", "attended"),
      memberIds.length > 0
        ? db.from("crew_shared_marathon_signups").select(sharedSignupSelect).in("member_id", memberIds)
        : Promise.resolve({ data: [] as { event_id: string; member_id: string }[] }),
      db.from("crew_marathon_signups").select("crew_id, event_id, member_id"),
      memberIds.length > 0
        ? db
            .from("crew_official_records")
            .select("member_id, distance, record_seconds")
            .in("member_id", memberIds)
            .eq("status", "active")
        : Promise.resolve({
            data: [] as { member_id: string; distance: string | null; record_seconds: number | null }[],
          }),
      db.from("crew_season_entries").select("crew_id, season_id"),
      getEndedSeasons().catch(() => []),
    ]);

    const regularRunsByCrew = new Map<string, number>();
    for (const row of (regularRunsRes.data as { crew_id: string }[] | null) ?? []) {
      regularRunsByCrew.set(row.crew_id, (regularRunsByCrew.get(row.crew_id) ?? 0) + 1);
    }
    const attendanceByCrew = new Map<string, number>();
    for (const row of (attendanceRes.data as { crew_id: string }[] | null) ?? []) {
      attendanceByCrew.set(row.crew_id, (attendanceByCrew.get(row.crew_id) ?? 0) + 1);
    }

    /* ── Sub-3 주자 (pb_full ∪ 공식 풀코스 기록) ── */
    const sub3ByCrew = new Map<string, Set<string>>();
    const addSub3 = (crewId: string, memberId: string) => {
      const set = sub3ByCrew.get(crewId) ?? new Set<string>();
      set.add(memberId);
      sub3ByCrew.set(crewId, set);
    };
    for (const m of members) {
      const min = parsePbMinutes(m.pb_full);
      if (min !== null && min > 0 && min < 180) addSub3(m.crew_id, m.id);
    }
    for (const row of (officialRes.data as { member_id: string; distance: string | null; record_seconds: number | string | null }[] | null) ?? []) {
      if (!row.member_id || !isFullDistance(row.distance)) continue;
      const sec = Number(row.record_seconds ?? 0);
      if (!Number.isFinite(sec) || sec <= 0 || sec >= 10800) continue;
      for (const cid of crewIdsByMember.get(row.member_id) ?? []) addSub3(cid, row.member_id);
    }

    /* ── 같은 대회 동시 참가 최대 인원 ── */
    const raceSetsByCrew = new Map<string, Map<string, Set<string>>>();
    const addRace = (crewId: string, eventId: string, memberId: string) => {
      const byEvent = raceSetsByCrew.get(crewId) ?? new Map<string, Set<string>>();
      const set = byEvent.get(eventId) ?? new Set<string>();
      set.add(memberId);
      byEvent.set(eventId, set);
      raceSetsByCrew.set(crewId, byEvent);
    };
    for (const row of (sharedSignupsRes.data as { event_id: string; member_id: string; crew_id?: string | null; distances?: unknown }[] | null) ?? []) {
      if (!row.event_id || !row.member_id) continue;
      // 이 참여가 속한 스코프 크루에만 — 다른 크루·광장 참여는 이 크루 뱃지에 세지 않는다
      const scopeCrewId = resolveSharedSignupScope(row, null);
      if (!scopeCrewId) continue;
      addRace(scopeCrewId, row.event_id, row.member_id);
    }
    for (const row of (crewSignupsRes.data as { crew_id: string; event_id: string; member_id: string }[] | null) ?? []) {
      if (!row.crew_id || !row.event_id || !row.member_id) continue;
      addRace(row.crew_id, row.event_id, row.member_id);
    }
    const maxRaceByCrew = new Map<string, number>();
    for (const [crewId, byEvent] of raceSetsByCrew) {
      let max = 0;
      for (const set of byEvent.values()) if (set.size > max) max = set.size;
      maxRaceByCrew.set(crewId, max);
    }

    /* ── 크루대항전 참전 · 종료 시즌 최종 순위 ── */
    const seasonIdsByCrew = new Map<string, Set<string>>();
    for (const row of (entriesRes.data as { crew_id: string; season_id: string }[] | null) ?? []) {
      if (!row.crew_id || !row.season_id) continue;
      const set = seasonIdsByCrew.get(row.crew_id) ?? new Set<string>();
      set.add(row.season_id);
      seasonIdsByCrew.set(row.crew_id, set);
    }
    const bestRankByCrew = new Map<string, number>();
    const top3CountByCrew = new Map<string, number>();
    const championCountByCrew = new Map<string, number>();
    if (endedSeasons.length > 0) {
      const allCrewsApproved = crews;
      const allMembersApproved = await getAllApprovedMemberships().catch(() => []);
      const memberLite = (allMembersApproved ?? []).map((m) => ({ id: m.id, crew_id: m.crew_id }));
      const endedSeasonIds = new Set(endedSeasons.map((s) => s.id));
      const hasAnyEndedEntry = [...seasonIdsByCrew.values()].some((set) =>
        [...set].some((sid) => endedSeasonIds.has(sid)),
      );
      if (hasAnyEndedEntry) {
        const rankedSeasons = await Promise.all(
          endedSeasons.map(async (season) => {
            const [entriesRes2, logs] = await Promise.all([
              db.from("crew_season_entries").select("*").eq("season_id", season.id),
              getSeasonLogs(season),
            ]);
            const entries = (entriesRes2.data as CrewSeasonEntryRow[] | null) ?? [];
            if (entries.length === 0) return new Map<string, number>();
            const ranked = rankCrewStats(
              buildCrewStats({
                crews: allCrewsApproved,
                entries,
                members: memberLite as Pick<CrewMemberRow, "id" | "crew_id">[],
                logs,
              }),
            );
            const map = new Map<string, number>();
            for (const r of ranked) {
              if (r.rank != null) map.set(r.stat.crew.id, r.rank);
            }
            return map;
          }),
        );
        for (const map of rankedSeasons) {
          for (const [cid, rank] of map) {
            const cur = bestRankByCrew.get(cid);
            if (cur === undefined || rank < cur) bestRankByCrew.set(cid, rank);
            if (rank <= 3) top3CountByCrew.set(cid, (top3CountByCrew.get(cid) ?? 0) + 1);
            if (rank === 1) championCountByCrew.set(cid, (championCountByCrew.get(cid) ?? 0) + 1);
          }
        }
      }
    }

    for (const crew of crews) {
      const seasonIds = seasonIdsByCrew.get(crew.id);
      const stats: CrewBadgeStats = {
        ...EMPTY_CREW_BADGE_STATS,
        memberCount: input.memberCountByCrew.get(crew.id) ?? 0,
        monthlyKm: round1(input.monthlyKmByCrew.get(crew.id) ?? 0),
        totalKm: round1(input.totalKmByCrew.get(crew.id) ?? 0),
        maxRaceTogether: maxRaceByCrew.get(crew.id) ?? 0,
        maxRaceTogetherLabel: null,
        sub3Count: sub3ByCrew.get(crew.id)?.size ?? 0,
        regularRunCount: regularRunsByCrew.get(crew.id) ?? 0,
        attendanceCount: attendanceByCrew.get(crew.id) ?? 0,
        postCount: input.postCountByCrew.get(crew.id) ?? 0,
        seasonParticipated: (seasonIds?.size ?? 0) > 0,
        seasonCount: seasonIds?.size ?? 0,
        bestSeasonRank: bestRankByCrew.get(crew.id) ?? null,
        top3Count: top3CountByCrew.get(crew.id) ?? 0,
        championCount: championCountByCrew.get(crew.id) ?? 0,
      };
      out.set(crew.id, stats);
    }
    return out;
  } catch (error) {
    console.error("[crew-badge-bulk] loadCrewBadgeStatsBulk", error instanceof Error ? error.message : error);
    return out;
  }
}

/** 통계 → 획득한 크루 뱃지 수 (31종 자동 판정) */
export function countEarnedCrewBadgesFromStats(stats: CrewBadgeStats): number {
  return evaluateCrewBadges(stats).filter((b) => b.earned).length;
}
