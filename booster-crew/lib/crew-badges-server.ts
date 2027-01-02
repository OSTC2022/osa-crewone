import type { SupabaseClient } from "@supabase/supabase-js";

import {
  EMPTY_CREW_BADGE_STATS,
  evaluateCrewBadges,
  type CrewBadgeResult,
  type CrewBadgeStats,
} from "@/lib/crew-badges";
import { parseFullPbMinutes } from "@/lib/crew-directory";
import { getAllApprovedMemberships, getCrewApprovedMembers } from "@/lib/crew-memberships";
import { simpleMileageCrewFilter } from "@/lib/crew-mileage-scope";
import { getEndedSeasons, getSeasonLogs } from "@/lib/data";
import { todayKstDateKey } from "@/lib/kst";
import { rankCrewStats } from "@/lib/season-ranking";
import { sharedSignupHasCrewColumn } from "@/lib/shared-marathon-data";
import { resolveSharedSignupScope } from "@/lib/shared-marathon-scope";
import { buildCrewStats } from "@/lib/stats";
import type { CrewMemberRow, CrewRow, CrewSeasonEntryRow } from "@/lib/types";

type CountLike = { count?: number | null } | null | undefined;

function countOf(res: CountLike): number {
  const n = Number(res?.count ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function isFullDistance(raw: unknown): boolean {
  const v = String(raw ?? "").trim().toLowerCase();
  return v === "full" || v === "42k" || v === "42km" || v === "풀" || v === "marathon";
}

/**
 * 크루 1개의 전용 크루 뱃지(31종) 판정 — 서버 실데이터를 모두 병렬 조회해 계산한다.
 *  · 규모: 승인 정식 크루원 수
 *  · 월간·누적 마일리지: crew_mileage_logs.distance_km(실제 원거리) — 크루 디렉터리와 동일 규칙
 *  · 같은 대회 동시 참가: crew_shared_marathon_signups + crew_marathon_signups 를 대회(event_id)별 고유 크루원 집계
 *  · Sub-3 주자: 승인 크루원 pb_full 3:00:00 미만 ∪ crew_official_records 활성 풀코스 3:00:00 미만
 *  · 정기런: crew_training_days(is_regular_run=true, 노출, 오늘까지) · 출석: crew_attendance_records(status='attended')
 *  · 게시판: crew_posts · 대항전: crew_season_entries + 종료 시즌 최종 순위(rankCrewStats 와 동일 기준)
 *  · 각 조회는 실패해도 0/빈 배열로 안전하게 처리해 화면이 막히지 않는다.
 */
export async function loadCrewBadges(
  db: SupabaseClient,
  crew: Pick<CrewRow, "id" | "name">,
  todayInput?: string,
): Promise<{ badges: CrewBadgeResult[]; stats: CrewBadgeStats }> {
  const today = todayInput ?? todayKstDateKey();
  const monthKey = today.slice(0, 7);

  try {
    // 다중 크루(crew_memberships) 기준 승인 크루원
    const members = (await getCrewApprovedMembers(crew.id)).filter(
      (m) => typeof m.id === "string",
    ) as Pick<CrewMemberRow, "id" | "pb_full">[];
    const memberIds = members.map((m) => m.id);
    const hasCrewColumn = await sharedSignupHasCrewColumn();
    const sharedSignupSelect = hasCrewColumn ? "event_id, member_id, crew_id" : "event_id, member_id, distances";

    const [
      logsRes,
      officialRes,
      sharedSignupsRes,
      crewSignupsRes,
      regularRunsRes,
      attendanceRes,
      postsRes,
      entriesRes,
      allCrewsRes,
      allMembersRes,
      endedSeasons,
    ] = await Promise.all([
      // 월간·누적 마일리지는 단순 크루 마일리지 — 이 크루 승인 크루원의 기록 전부(2개 크루 가입 시 양쪽 반영,
      // 과거 원래 crew_id 기록도 포함해 탈퇴 후에도 누적이 줄지 않게). 공식 시즌 집계는 아래에서 crew_id 기준 유지.
      db
        .from("crew_mileage_logs")
        .select("activity_date, distance_km")
        // 무소속 시절 개인 기록(crew_id NULL)은 크루 뱃지의 월간·누적 마일리지에 넣지 않는다
        .not("crew_id", "is", null)
        .or(simpleMileageCrewFilter(crew.id, memberIds)),
      memberIds.length > 0
        ? db
            .from("crew_official_records")
            .select("member_id, distance, record_seconds")
            .in("member_id", memberIds)
            .eq("status", "active")
        : Promise.resolve({ data: [] as { member_id: string; distance: string | null; record_seconds: number | null }[] }),
      memberIds.length > 0
        ? db
            .from("crew_shared_marathon_signups")
            .select(sharedSignupSelect)
            .in("member_id", memberIds)
        : Promise.resolve({ data: [] as { event_id: string; member_id: string }[] }),
      db.from("crew_marathon_signups").select("event_id, member_id").eq("crew_id", crew.id),
      db
        .from("crew_training_days")
        .select("id", { count: "exact", head: true })
        .eq("crew_id", crew.id)
        .eq("is_regular_run", true)
        .eq("is_hidden", false)
        .lte("schedule_date", today),
      db
        .from("crew_attendance_records")
        .select("id", { count: "exact", head: true })
        .eq("crew_id", crew.id)
        .eq("status", "attended"),
      db.from("crew_posts").select("id", { count: "exact", head: true }).eq("crew_id", crew.id),
      db.from("crew_season_entries").select("season_id").eq("crew_id", crew.id),
      db.from("crews").select("id, name, approval_status"),
      getAllApprovedMemberships().catch(() => []),
      getEndedSeasons().catch(() => []),
    ]);

    /* ── 마일리지 ── */
    const logs = (logsRes.data as { activity_date: string | null; distance_km: number | string | null }[] | null) ?? [];
    let monthlyKm = 0;
    let totalKm = 0;
    for (const log of logs) {
      const km = Number(log.distance_km ?? 0);
      if (!Number.isFinite(km) || km <= 0) continue;
      totalKm += km;
      if (String(log.activity_date ?? "").slice(0, 7) === monthKey) monthlyKm += km;
    }

    /* ── Sub-3 주자 (pb_full ∪ 공식 풀코스 기록) ── */
    const sub3Members = new Set<string>();
    for (const m of members) {
      const min = parseFullPbMinutes(m.pb_full);
      if (min !== null && min > 0 && min < 180) sub3Members.add(m.id);
    }
    const officials =
      (officialRes.data as { member_id: string; distance: string | null; record_seconds: number | string | null }[] | null) ??
      [];
    for (const row of officials) {
      if (!row.member_id || !isFullDistance(row.distance)) continue;
      const sec = Number(row.record_seconds ?? 0);
      if (Number.isFinite(sec) && sec > 0 && sec < 10800) sub3Members.add(row.member_id);
    }

    /* ── 같은 대회 동시 참가 (대회별 고유 크루원 수) ── */
    const raceMembersByEvent = new Map<string, Set<string>>();
    const addRaceSignup = (eventId: unknown, memberId: unknown) => {
      if (typeof eventId !== "string" || typeof memberId !== "string") return;
      const set = raceMembersByEvent.get(eventId) ?? new Set<string>();
      set.add(memberId);
      raceMembersByEvent.set(eventId, set);
    };
    for (const row of (sharedSignupsRes.data as { event_id: string; member_id: string; crew_id?: string | null; distances?: unknown }[] | null) ?? []) {
      // 이 크루 스코프로 참여한 신청만 — 다른 크루·광장 참여는 이 크루 뱃지에 세지 않는다
      if (resolveSharedSignupScope(row, null) !== crew.id) continue;
      addRaceSignup(row.event_id, row.member_id);
    }
    for (const row of (crewSignupsRes.data as { event_id: string; member_id: string }[] | null) ?? []) {
      addRaceSignup(row.event_id, row.member_id);
    }
    let maxRaceTogether = 0;
    let maxRaceEventId: string | null = null;
    const eventIds: string[] = [];
    for (const [eventId, set] of raceMembersByEvent.entries()) {
      eventIds.push(eventId);
      if (set.size > maxRaceTogether) {
        maxRaceTogether = set.size;
        maxRaceEventId = eventId;
      }
    }

    let maxRaceTogetherLabel: string | null = null;
    if (maxRaceEventId && eventIds.length > 0) {
      const [sharedEvRes, crewEvRes] = await Promise.all([
        db.from("crew_shared_marathons").select("id, title").in("id", eventIds),
        db.from("crew_marathon_events").select("id, title").in("id", eventIds),
      ]);
      const found =
        ((sharedEvRes.data as { id: string; title: string | null }[] | null) ?? []).find((e) => e.id === maxRaceEventId) ??
        ((crewEvRes.data as { id: string; title: string | null }[] | null) ?? []).find((e) => e.id === maxRaceEventId) ??
        null;
      maxRaceTogetherLabel = found?.title?.trim() || null;
    }

    /* ── 크루대항전 참전 · 종료 시즌 최종 순위 ── */
    const entrySeasonIds = new Set(
      ((entriesRes.data as { season_id: string }[] | null) ?? []).map((r) => r.season_id).filter(Boolean),
    );
    const seasonParticipated = entrySeasonIds.size > 0;
    const seasonCount = entrySeasonIds.size;
    const endedToRank = endedSeasons.filter((s) => entrySeasonIds.has(s.id));

    const endedCrews = ((allCrewsRes.data as Pick<CrewRow, "id" | "name" | "approval_status">[] | null) ?? []).filter(
      (c) => (c.approval_status ?? "approved") === "approved",
    ) as CrewRow[];
    const endedMembers = (allMembersRes ?? []).map((m) => ({
      id: m.id,
      crew_id: m.crew_id,
    })) as Pick<CrewMemberRow, "id" | "crew_id">[];

    let bestSeasonRank: number | null = null;
    let top3Count = 0;
    let championCount = 0;
    if (endedToRank.length > 0) {
      const rankedSeasons = await Promise.all(
        endedToRank.map(async (season) => {
          const [entries, logsForSeason] = await Promise.all([
            db.from("crew_season_entries").select("*").eq("season_id", season.id),
            getSeasonLogs(season),
          ]);
          const seasonEntries = (entries.data as CrewSeasonEntryRow[] | null) ?? [];
          const ranked = rankCrewStats(
            buildCrewStats({
              crews: endedCrews,
              entries: seasonEntries,
              members: endedMembers,
              logs: logsForSeason,
            }),
          );
          return ranked.find((r) => r.stat.crew.id === crew.id)?.rank ?? null;
        }),
      );
      for (const rank of rankedSeasons) {
        if (rank === null) continue;
        if (bestSeasonRank === null || rank < bestSeasonRank) bestSeasonRank = rank;
        if (rank <= 3) top3Count += 1;
        if (rank === 1) championCount += 1;
      }
    }

    const stats: CrewBadgeStats = {
      memberCount: members.length,
      monthlyKm: round1(monthlyKm),
      totalKm: round1(totalKm),
      maxRaceTogether,
      maxRaceTogetherLabel,
      sub3Count: sub3Members.size,
      regularRunCount: countOf(regularRunsRes as CountLike),
      attendanceCount: countOf(attendanceRes as CountLike),
      postCount: countOf(postsRes as CountLike),
      seasonParticipated,
      seasonCount,
      bestSeasonRank,
      top3Count,
      championCount,
    };

    return { badges: evaluateCrewBadges(stats), stats };
  } catch (error) {
    console.error("[crew-badges] loadCrewBadges", error instanceof Error ? error.message : error);
    return { badges: evaluateCrewBadges(EMPTY_CREW_BADGE_STATS), stats: EMPTY_CREW_BADGE_STATS };
  }
}
