import {
  countEarnedBadges,
  evaluateBadges,
  summarizeBadgeLogs,
  type BadgeLogLike,
  type OfficialRecordLite,
} from "@/lib/badges";
import { getCrewDirectory } from "@/lib/crew-directory";
import { parseCardCustomization } from "@/lib/card-custom";
import { getMembersByCrew } from "@/lib/data";
import { diffDateKeys, todayKstDateKey, weekdayOfDateKey } from "@/lib/kst";
import {
  monthRangeKeys,
  pickUpcomingMainRaces,
  summarizeMonthlyAttendance,
  type RoomMainRace,
  type RoomMainRaceRow,
} from "@/lib/room-hero-card";
import { getDb } from "@/lib/supabase";
import type { CrewMemberRow, CrewRow } from "@/lib/types";

/**
 * 크루방 히어로 카드(RoomUnifiedHeader)용 추가 지표 묶음
 *  · 지역 순위 — 이번 달 마일리지 기준 해당 지역(시/도) 크루 순위 + 전국 순위
 *  · 이달 출석 — 이번 달(KST) 정기런 출석 인정 총 횟수
 *  · 크루 뱃지 — 크루원 전체가 획득한 50종 뱃지 수 합계 (loadMemberBadges 와 같은 판정 로직을
 *                크루 단위 일괄 조회로 경량 병렬 집계)
 *  · 다음 정기런 — crew_training_days(is_regular_run) 중 오늘 포함 가장 가까운 미래 일정 + 참여 수
 *  · 오늘 N명 달림 — 오늘(KST) distance_km > 0 러닝 기록이 있는 고유 크루원 수
 *  · 크루원 아바타 스택 — 승인 크루원(owner → manager → member 순) 이름·사진
 */
export type RoomHeroRegularRun = {
  id: string;
  scheduleDate: string;
  weekdayLabel: string;
  dateShort: string;
  time: string | null;
  location: string | null;
  ddayLabel: string;
  daysUntil: number;
  signupCount: number;
};

export type RoomHeroAvatar = {
  id: string;
  name: string;
  avatarUrl: string | null;
  /** 개인 원형 프로필 테두리 프리셋 id (lib/avatar-frames.ts) */
  avatarFrame?: string | null;
};

export type { RoomMainRace };

export type RoomHeroExtras = {
  coverImageUrl: string | null;
  regionRank: number;
  regionCrewCount: number;
  nationalRank: number;
  nationalCrewCount: number;
  monthlyAttendanceCount: number;
  /** 이번 달(KST) 출석한 고유 크루원 수 — MY CREW CARD 하단 「출석」 슬라이드 */
  monthlyAttendanceMemberCount?: number;
  /** 크루가 상단 고정한 다가오는 메인 대회(최대 3) — MY CREW CARD 하단 「크루 메인 대회」 슬라이드 */
  mainRaces?: RoomMainRace[];
  memberBadgeTotal: number;
  nextRegularRun: RoomHeroRegularRun | null;
  todayRunnerCount: number;
  memberAvatars: RoomHeroAvatar[];
};

const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;

type EntryLike = {
  id: string;
  region: string;
  monthlyKm: number;
  score: number;
  memberCount: number;
  name: string;
};

function rankAmong(scoped: EntryLike[], targetId: string) {
  const sorted = [...scoped].sort(
    (a, b) =>
      b.monthlyKm - a.monthlyKm ||
      b.score - a.score ||
      b.memberCount - a.memberCount ||
      a.name.localeCompare(b.name, "ko"),
  );
  const idx = sorted.findIndex((e) => e.id === targetId);
  return {
    rank: idx >= 0 ? idx + 1 : 1,
    total: Math.max(sorted.length, 1),
  };
}

export async function loadRoomHeroExtras(crew: CrewRow): Promise<RoomHeroExtras> {
  const db = getDb();
  const today = todayKstDateKey();
  const { monthStart, monthEnd } = monthRangeKeys(today);

  // 크루 메인 대회(⭐ 상단 고정) — 고정 목록을 먼저 읽고 그 id 로 대회 행을 이어서 읽는다(다른 조회와 병렬)
  const pinnedRacesPromise = db
    .from("crew_pinned_marathons")
    .select("event_id")
    .eq("crew_id", crew.id)
    .then(async (pinsRes): Promise<{ rows: RoomMainRaceRow[] }> => {
      if (pinsRes.error) {
        console.error("[room-hero] pinned races", pinsRes.error.message);
        return { rows: [] as RoomMainRaceRow[] };
      }
      const ids = ((pinsRes.data as { event_id: string | null }[] | null) ?? [])
        .map((p) => p.event_id)
        .filter((v): v is string => typeof v === "string" && v.length > 0);
      if (ids.length === 0) return { rows: [] as RoomMainRaceRow[] };
      const { data, error } = await db
        .from("crew_shared_marathons")
        .select("id, title, event_date, location_label, status, is_hidden")
        .in("id", ids)
        .gte("event_date", today)
        .order("event_date", { ascending: true });
      if (error) {
        console.error("[room-hero] main races", error.message);
        return { rows: [] as RoomMainRaceRow[] };
      }
      return { rows: (data ?? []) as RoomMainRaceRow[] };
    });

  // 1차 — 서로 독립적인 크루 단위 조회는 모두 병렬로
  const [directory, membersRaw, attendanceRes, regularDaysRes, futureSignupsRes, postsRes, challengesRes, pinnedRaces] =
    await Promise.all([
      getCrewDirectory().catch(() => null),
      getMembersByCrew(crew.id).catch(() => [] as CrewMemberRow[]),
      db
        .from("crew_attendance_records")
        .select("member_id, attended_date")
        .eq("crew_id", crew.id)
        .eq("status", "attended"),
      db
        .from("crew_training_days")
        .select("id, schedule_date, training_time, location_label")
        .eq("crew_id", crew.id)
        .eq("is_regular_run", true)
        .eq("is_hidden", false)
        .gte("schedule_date", today)
        .order("schedule_date", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(10),
      db
        .from("crew_training_signups")
        .select("day_id, member_id")
        .eq("crew_id", crew.id)
        .gte("schedule_date", today),
      db.from("crew_posts").select("author_id").eq("crew_id", crew.id),
      db.from("crew_challenges").select("id, mode, created_by").eq("crew_id", crew.id),
      pinnedRacesPromise,
    ]);

  if (attendanceRes.error) console.error("[room-hero] attendance", attendanceRes.error.message);
  if (regularDaysRes.error) console.error("[room-hero] regular days", regularDaysRes.error.message);
  if (futureSignupsRes.error) console.error("[room-hero] future signups", futureSignupsRes.error.message);
  if (postsRes.error) console.error("[room-hero] posts", postsRes.error.message);
  if (challengesRes.error) console.error("[room-hero] challenges", challengesRes.error.message);

  const members = membersRaw;
  const memberIds = members.map((m) => m.id);

  // 2차 — 크루원 id 목록이 필요한 뱃지 판정 재료(가민 연동·러닝 로그·공식 기록·광장 글·팔로워)는 한 번에 병렬 조회
  let mileageLogs: (BadgeLogLike & { member_id: string })[] = [];
  let garminResData: { member_id: string }[] = [];
  let officialResData: (OfficialRecordLite & { member_id: string })[] = [];
  let loungeResData: { author_id: string | null }[] = [];
  let followerResData: { author_member_id: string }[] = [];

  if (memberIds.length > 0) {
    const [logsRes, garminRes, officialRes, loungeRes, followerRes] = await Promise.all([
      db
        .from("crew_mileage_logs")
        // raw_payload 전체 대신 뱃지 시작 시각 판정에 필요한 JSON 필드만 골라 읽는다
        .select(
          "member_id, activity_date, distance_km, credited_km, mileage_counted, start_local:raw_payload->startTimeLocal, start_gmt:raw_payload->startTimeGMT, start_local_snake:raw_payload->start_time_local, start_gmt_snake:raw_payload->start_time_gmt, start_utc:raw_payload->startTimeUtc, start_utc_snake:raw_payload->start_time_utc",
        )
        .in("member_id", memberIds)
        // 무소속 시절 개인 기록(crew_id NULL)은 크루방 뱃지·통계에 넣지 않는다
        .not("crew_id", "is", null),
      db.from("crew_garmin_connections").select("member_id").in("member_id", memberIds),
      db
        .from("crew_official_records")
        .select("member_id, distance, record_seconds, status")
        .in("member_id", memberIds)
        .eq("status", "active"),
      db.from("crew_lounge_posts").select("author_id").in("author_id", memberIds),
      db.from("crew_author_subscriptions").select("author_member_id").in("author_member_id", memberIds),
    ]);
    if (logsRes.error) console.error("[room-hero] logs", logsRes.error.message);
    if (garminRes.error) console.error("[room-hero] garmin", garminRes.error.message);
    if (officialRes.error) console.error("[room-hero] official", officialRes.error.message);
    if (loungeRes.error) console.error("[room-hero] lounge", loungeRes.error.message);
    if (followerRes.error) console.error("[room-hero] followers", followerRes.error.message);

    type CompactRoomLogRow = {
      member_id?: string | null;
      activity_date?: string | null;
      distance_km?: number | string | null;
      credited_km?: number | string | null;
      mileage_counted?: boolean | null;
      start_local?: unknown;
      start_gmt?: unknown;
      start_local_snake?: unknown;
      start_gmt_snake?: unknown;
      start_utc?: unknown;
      start_utc_snake?: unknown;
    };
    mileageLogs = ((logsRes.data ?? []) as CompactRoomLogRow[])
      .filter((l): l is CompactRoomLogRow & { member_id: string } => typeof l.member_id === "string")
      .map((l) => ({
        member_id: l.member_id,
        activity_date: l.activity_date,
        distance_km: l.distance_km,
        credited_km: l.credited_km,
        mileage_counted: l.mileage_counted,
        raw_payload: {
          startTimeLocal: l.start_local,
          startTimeGMT: l.start_gmt,
          start_time_local: l.start_local_snake,
          start_time_gmt: l.start_gmt_snake,
          startTimeUtc: l.start_utc,
          start_time_utc: l.start_utc_snake,
        },
      }));
    garminResData = (garminRes.data ?? []) as { member_id: string }[];
    officialResData = (officialRes.data ?? []) as (OfficialRecordLite & { member_id: string })[];
    loungeResData = (loungeRes.data ?? []) as { author_id: string | null }[];
    followerResData = (followerRes.data ?? []) as { author_member_id: string }[];
  }

  /* ── 지역·전국 순위 (이번 달 마일리지 기준) ── */
  const entries = (directory?.entries ?? []) as EntryLike[];
  const crewEntry = entries.find((e) => e.id === crew.id) ?? null;
  const regionKey = crewEntry?.region ?? crew.region;
  const national = rankAmong(entries, crew.id);
  const regional = rankAmong(
    entries.filter((e) => e.region === regionKey),
    crew.id,
  );

  /* ── 이달 출석 · 크루원별 출석 횟수 ── */
  const attendanceRows = (attendanceRes.data ?? []) as { member_id: string; attended_date: string | null }[];
  // 이번 달(KST) 실제 출석 행만 집계 — 헤더 「이달 출석」 지표와 카드 하단 「출석」 슬라이드가 같은 수를 쓴다
  const monthlyAttendance = summarizeMonthlyAttendance(attendanceRows, monthStart, monthEnd, members.length);
  const monthlyAttendanceCount = monthlyAttendance.count;
  const monthlyAttendanceMemberCount = monthlyAttendance.memberCount;
  const attendanceByMember = new Map<string, number>();
  for (const row of attendanceRows) {
    attendanceByMember.set(row.member_id, (attendanceByMember.get(row.member_id) ?? 0) + 1);
  }

  /* ── 크루 메인 대회 (⭐ 상단 고정 · 오늘 이후 · 최대 3개) ── */
  const mainRaces: RoomMainRace[] = pickUpcomingMainRaces(pinnedRaces.rows, today, 3);

  /* ── 오늘 달린 고유 크루원 수 ── */
  const todayRunners = new Set<string>();
  for (const log of mileageLogs) {
    if (String(log.activity_date ?? "").slice(0, 10) !== today) continue;
    if (Number(log.distance_km ?? 0) > 0) todayRunners.add(log.member_id);
  }

  /* ── 크루 뱃지 합계 (loadMemberBadges 와 동일 판정) ── */
  const logsByMember = new Map<string, BadgeLogLike[]>();
  for (const log of mileageLogs) {
    const list = logsByMember.get(log.member_id) ?? [];
    list.push(log);
    logsByMember.set(log.member_id, list);
  }
  const officialByMember = new Map<string, OfficialRecordLite[]>();
  for (const row of officialResData) {
    const list = officialByMember.get(row.member_id) ?? [];
    list.push(row);
    officialByMember.set(row.member_id, list);
  }
  const garminIds = new Set(garminResData.map((r) => r.member_id));
  const roomPostCountByMember = new Map<string, number>();
  for (const row of (postsRes.data ?? []) as { author_id: string | null }[]) {
    if (row.author_id) roomPostCountByMember.set(row.author_id, (roomPostCountByMember.get(row.author_id) ?? 0) + 1);
  }
  const loungePostCountByMember = new Map<string, number>();
  for (const row of loungeResData) {
    if (row.author_id) loungePostCountByMember.set(row.author_id, (loungePostCountByMember.get(row.author_id) ?? 0) + 1);
  }
  const followerCountByMember = new Map<string, number>();
  for (const row of followerResData) {
    followerCountByMember.set(row.author_member_id, (followerCountByMember.get(row.author_member_id) ?? 0) + 1);
  }
  const challenges = (challengesRes.data ?? []) as { id: string; mode: string | null; created_by: string | null }[];

  let memberBadgeTotal = 0;
  for (const member of members) {
    const challengeCount = challenges.filter(
      (c) =>
        c.created_by === member.id ||
        c.mode === "individual" ||
        (c.mode === "team" && Boolean(member.team_id)),
    ).length;
    const summary = summarizeBadgeLogs(logsByMember.get(member.id) ?? [], today);
    const badges = evaluateBadges({
      today,
      summary,
      garminConnected: garminIds.has(member.id),
      officialRecords: officialByMember.get(member.id) ?? [],
      community: {
        attendanceCount: attendanceByMember.get(member.id) ?? 0,
        postCount: (roomPostCountByMember.get(member.id) ?? 0) + (loungePostCountByMember.get(member.id) ?? 0),
        followerCount: followerCountByMember.get(member.id) ?? 0,
        challengeCount,
      },
    });
    memberBadgeTotal += countEarnedBadges(badges);
  }

  /* ── 다음 정기런 D-day ── */
  const regularDays = (regularDaysRes.data ?? []) as {
    id: string;
    schedule_date: string;
    training_time: string | null;
    location_label: string | null;
  }[];
  const firstDay = regularDays[0] ?? null;
  let nextRegularRun: RoomHeroRegularRun | null = null;
  if (firstDay) {
    const dateKey = String(firstDay.schedule_date ?? "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      const [, mm, dd] = dateKey.split("-");
      const signupRows = (futureSignupsRes.data ?? []) as { day_id: string; member_id: string }[];
      const daySignups = new Set(
        signupRows.filter((s) => s.day_id === firstDay.id && s.member_id).map((s) => s.member_id),
      );
      const daysUntil = Math.max(0, diffDateKeys(today, dateKey));
      const time = (firstDay.training_time ?? "").trim() || null;
      const location = (firstDay.location_label ?? "").trim() || null;
      nextRegularRun = {
        id: firstDay.id,
        scheduleDate: dateKey,
        weekdayLabel: WEEKDAY_LABELS[weekdayOfDateKey(dateKey)] ?? "",
        dateShort: `${mm}/${dd}`,
        time,
        location,
        ddayLabel: daysUntil === 0 ? "D-DAY" : `D-${daysUntil}`,
        daysUntil,
        signupCount: daySignups.size,
      };
    }
  }

  /* ── 크루원 아바타 스택 (owner → manager → member) ── */
  const roleOrder: Record<string, number> = { owner: 0, manager: 1, member: 2 };
  const memberAvatars: RoomHeroAvatar[] = [...members]
    .sort(
      (a, b) =>
        (roleOrder[a.crew_role] ?? 3) - (roleOrder[b.crew_role] ?? 3) ||
        a.name.localeCompare(b.name, "ko"),
    )
    .map((m) => ({
      id: m.id,
      name: m.name,
      avatarUrl: m.avatar_url ?? null,
      avatarFrame: parseCardCustomization(m.card_customization).avatarFrame,
    }));

  return {
    coverImageUrl: crew.cover_image_url ?? null,
    regionRank: regional.rank,
    regionCrewCount: regional.total,
    nationalRank: national.rank,
    nationalCrewCount: national.total,
    monthlyAttendanceCount,
    monthlyAttendanceMemberCount,
    mainRaces,
    memberBadgeTotal,
    nextRegularRun,
    todayRunnerCount: todayRunners.size,
    memberAvatars,
  };
}
