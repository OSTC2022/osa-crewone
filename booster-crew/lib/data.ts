import { cache } from "react";

import { formatKstDateTime, todayKstDateKey } from "@/lib/kst";
import { getCrewApprovedMembers } from "@/lib/crew-memberships";
import { seasonDateKeys, seasonPhase, seasonWindow, type SeasonPhase } from "@/lib/season";
import { withTtlCache } from "@/lib/server-cache";
import { getDb } from "@/lib/supabase";
import type {
  CrewMileageLogRow,
  CrewMemberRow,
  CrewSeasonEntryRow,
  CrewSeasonRow,
  CrewSubscriptionEventRow,
  CrewTeamRow,
} from "@/lib/types";

export type CurrentSeason = {
  season: CrewSeasonRow;
  entries: CrewSeasonEntryRow[];
  phase: SeasonPhase;
};

let lastSyncAt = 0;

/**
 * 시즌 상태 저장값(status)을 시각에 맞춰 따라잡게 한다 (scheduled → active → ended).
 * 랭킹·차단 판정은 저장값이 아니라 starts_at/ends_at 시각으로 계산하므로,
 * 이 동기화는 관리자 화면·목록 표시를 최신으로 유지하기 위한 것이다.
 */
export async function syncSeasonStates(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastSyncAt < 10_000) return;
  lastSyncAt = now;
  try {
    const db = getDb();
    const iso = new Date(now).toISOString();
    await Promise.all([
      db
        .from("crew_seasons")
        .update({ status: "active", activated_at: iso, updated_at: iso })
        .eq("status", "scheduled")
        .lte("starts_at", iso)
        .gt("ends_at", iso),
      db
        .from("crew_seasons")
        .update({ status: "ended", ended_at: iso, updated_at: iso })
        .eq("status", "active")
        .lte("ends_at", iso),
      db
        .from("crew_seasons")
        .update({ status: "ended", ended_at: iso, updated_at: iso })
        .eq("status", "scheduled")
        .lte("ends_at", iso),
    ]);
  } catch (error) {
    console.error("[data] syncSeasonStates", error instanceof Error ? error.message : error);
  }
}

async function entriesForSeason(seasonId: string): Promise<CrewSeasonEntryRow[]> {
  const db = getDb();
  const { data } = await db.from("crew_season_entries").select("*").eq("season_id", seasonId);
  return (data as CrewSeasonEntryRow[]) ?? [];
}

function windowStartMs(season: CrewSeasonRow): number {
  return seasonWindow(season).startsAt.getTime();
}

function windowEndMs(season: CrewSeasonRow): number {
  return seasonWindow(season).endsAt.getTime();
}

/** 모든 시즌 (최신 시작순) */
export async function listSeasons(): Promise<CrewSeasonRow[]> {
  await syncSeasonStates();
  const db = getDb();
  const { data } = await db
    .from("crew_seasons")
    .select("*")
    .order("starts_at", { ascending: false })
    .order("start_date", { ascending: false });
  return (data as CrewSeasonRow[]) ?? [];
}

/**
 * 지금 보여 줄 대표 시즌:
 *  1) 진행 중(active) 시즌
 *  2) 없으면 가장 가까운 예정(scheduled) 시즌
 *  3) 없으면 가장 최근에 끝난(ended) 시즌
 */
export const getCurrentSeason = cache(async (): Promise<CurrentSeason | null> => {
  // 상태 동기화는 응답을 막지 않도록 비동기로 돌리고, 시즌 + 참전 크루 목록을 한 번에 읽는다
  void syncSeasonStates();
  // 짧은 TTL 캐시 — 헤더·페이지·크루 디렉터리가 같은 요청/연속 요청에서 공유
  return withTtlCache("season", "current", 8000, async () => {
    const db = getDb();
    const { data: seasons, error } = await db
      .from("crew_seasons")
      .select("*, crew_season_entries(*)")
      .eq("is_active", true)
      .order("starts_at", { ascending: false });
    if (error || !seasons?.length) return null;
    const rows = seasons as (CrewSeasonRow & { crew_season_entries?: CrewSeasonEntryRow[] | null })[];
    const now = new Date();
    const active = rows.find((s) => seasonPhase(s, now) === "active");
    const scheduled = rows
      .filter((s) => seasonPhase(s, now) === "scheduled")
      .sort((a, b) => windowStartMs(a) - windowStartMs(b))[0];
    const ended = rows
      .filter((s) => seasonPhase(s, now) === "ended")
      .sort((a, b) => windowEndMs(b) - windowEndMs(a))[0];
    const picked = active ?? scheduled ?? ended ?? rows[0];
    const { crew_season_entries: entriesRaw, ...season } = picked;
    const entries =
      entriesRaw ?? (await entriesForSeason(season.id));
    return { season: season as CrewSeasonRow, entries, phase: seasonPhase(season as CrewSeasonRow, now) };
  });
});

/** 가장 최근에 끝난 시즌 (currentSeasonId 와 다른 시즌만 — 새 시즌의 '지난 시즌 챔피언' 배너용) */
export async function getLatestEndedSeason(excludeSeasonId?: string): Promise<CrewSeasonRow | null> {
  const seasons = await listSeasons();
  const now = new Date();
  const ended = seasons
    .filter((s) => seasonPhase(s, now) === "ended" && s.id !== excludeSeasonId)
    .sort((a, b) => windowEndMs(b) - windowEndMs(a));
  return ended[0] ?? null;
}

export async function getEndedSeasons(): Promise<CrewSeasonRow[]> {
  const seasons = await listSeasons();
  const now = new Date();
  return seasons
    .filter((s) => seasonPhase(s, now) === "ended")
    .sort((a, b) => windowEndMs(b) - windowEndMs(a));
}

export async function getSeasonEntries(seasonId: string): Promise<CrewSeasonEntryRow[]> {
  return entriesForSeason(seasonId);
}

export async function getSeasonEntry(
  seasonId: string,
  crewId: string,
): Promise<CrewSeasonEntryRow | null> {
  const db = getDb();
  const { data } = await db
    .from("crew_season_entries")
    .select("*")
    .eq("season_id", seasonId)
    .eq("crew_id", crewId)
    .maybeSingle();
  return (data as CrewSeasonEntryRow | null) ?? null;
}

export async function getSeasonById(id: string): Promise<CrewSeasonRow | null> {
  const db = getDb();
  const { data } = await db.from("crew_seasons").select("*").eq("id", id).maybeSingle();
  return (data as CrewSeasonRow | null) ?? null;
}

/**
 * 시즌에 집계되는 마일리지 기록.
 *  · 시작 전(scheduled) 시즌은 아무것도 집계하지 않는다.
 *  · 시즌 기간(KST 날짜 범위) 안의 activity_date 이고, 시즌이 열려 있던 동안(created_at ∈ [starts_at, ends_at])
 *    들어온 기록만 인정한다 → 시작 전·종료 후에 쌓인 기록은 랭킹에 합산되지 않는다.
 */
export const getSeasonLogs = cache(async function getSeasonLogs(
  season: CrewSeasonRow,
  crewId?: string,
): Promise<CrewMileageLogRow[]> {
  const now = new Date();
  if (seasonPhase(season, now) === "scheduled") return [];

  return withTtlCache("season-logs", `${season.id}|${crewId ?? "all"}`, 5000, async () => {
    const db = getDb();
    const { startsAt, endsAt } = seasonWindow(season);
    const { startKey, endKey } = seasonDateKeys(season);
    let query = db
      .from("crew_mileage_logs")
      // 시즌 집계·목록은 raw_payload를 쓰지 않는다(CrewMileageLogRow 기준)
      .select(
        "id, crew_id, member_id, season_id, team_id, activity_date, distance_km, credited_km, season_counted_km, duration_seconds, activity_type, raw_activity_type, memo, source, garmin_summary_id, shoe_id, external_id, verification_status, rule_note, mileage_counted, created_at, updated_at",
      )
      .eq("season_id", season.id)
      .eq("mileage_counted", true)
      .gte("activity_date", startKey)
      .lte("activity_date", endKey)
      .gte("created_at", startsAt.toISOString())
      .lte("created_at", endsAt.toISOString())
      .order("activity_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (crewId) query = query.eq("crew_id", crewId);
    const { data, error } = await query;
    if (error) {
      console.error("[data] getSeasonLogs", error.message);
      return [];
    }
    return (data as CrewMileageLogRow[]) ?? [];
  });
});

export async function getTeamsByCrew(crewId: string): Promise<CrewTeamRow[]> {
  const db = getDb();
  const { data } = await db
    .from("crew_teams")
    .select("*")
    .eq("crew_id", crewId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  return (data as CrewTeamRow[]) ?? [];
}

export async function getMembersByCrew(crewId: string): Promise<CrewMemberRow[]> {
  // 다중 크루(crew_memberships) 기준 — 2번째 크루 크루원도 이 크루의 멤버로 포함된다
  return getCrewApprovedMembers(crewId);
}

export async function getSubscriptionEvents(crewId: string): Promise<CrewSubscriptionEventRow[]> {
  const db = getDb();
  const { data } = await db
    .from("crew_subscription_events")
    .select("*")
    .eq("crew_id", crewId)
    .order("created_at", { ascending: false })
    .limit(12);
  return (data as CrewSubscriptionEventRow[]) ?? [];
}

export type ManualRecordSeasonResult = {
  season: CrewSeasonRow | null;
  reason: string | null;
};

/**
 * 수동 기록이 지금 집계될 수 있는지 판정 — 현재 active 시즌이면서 선택한 날짜가 시즌 기간 안이어야 한다.
 * (시작 전/종료 후 시즌에는 수동 기록을 받지 않는다)
 */
export async function resolveManualRecordSeason(dateKey: string): Promise<ManualRecordSeasonResult> {
  await syncSeasonStates();
  const db = getDb();
  const { data } = await db
    .from("crew_seasons")
    .select("*")
    .eq("is_active", true)
    .order("starts_at", { ascending: false });
  const rows = (data as CrewSeasonRow[]) ?? [];
  const now = new Date();

  for (const s of rows) {
    if (seasonPhase(s, now) !== "active") continue;
    const { startKey, endKey } = seasonDateKeys(s);
    if (dateKey >= startKey && dateKey <= endKey) return { season: s, reason: null };
  }

  const active = rows.find((s) => seasonPhase(s, now) === "active");
  if (active) {
    const { startKey, endKey } = seasonDateKeys(active);
    return { season: null, reason: `선택한 날짜는 진행 중인 시즌 기간(${startKey} ~ ${endKey})이 아닙니다.` };
  }
  const scheduled = rows
    .filter((s) => seasonPhase(s, now) === "scheduled")
    .sort((a, b) => windowStartMs(a) - windowStartMs(b))[0];
  if (scheduled) {
    return {
      season: null,
      reason: `시즌이 아직 시작되지 않았습니다. ${formatKstDateTime(scheduled.starts_at)}에 시작됩니다.`,
    };
  }
  if (rows.some((s) => seasonPhase(s, now) === "ended")) {
    return { season: null, reason: "종료된 시즌에는 기록을 추가할 수 없습니다." };
  }
  return { season: null, reason: "해당 날짜에 진행 중인 시즌이 없습니다." };
}

export async function findActiveSeasonForDate(dateKey: string): Promise<CrewSeasonRow | null> {
  const { season } = await resolveManualRecordSeason(dateKey);
  return season;
}

/** 오늘(KST) 기준 — 날짜 키 확인용 (다른 모듈 호환) */
export { todayKstDateKey };
