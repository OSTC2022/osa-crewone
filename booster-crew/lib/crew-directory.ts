import { cache } from "react";

import {
  cardBorderClass,
  cardFontClass,
  normalizeBorderStyle,
  normalizeFontStyle,
  normalizeRegion,
} from "@/lib/card-styles";
import { parseCardCustomization } from "@/lib/card-custom";
import { parseCrewCardCustomization, type CrewCardCustomization } from "@/lib/crew-card-custom";
import { parseStoredMonthlyTargetKm, resolveCrewMonthlyTargetKm } from "@/lib/crew-monthly-target";
export {
  CREW_MONTHLY_TARGET_MAX_KM,
  CREW_MONTHLY_TARGET_MIN_KM,
  CREW_MONTHLY_TARGET_PRESETS,
  monthlyKmTarget,
  parseStoredMonthlyTargetKm,
  resolveCrewMonthlyTargetKm,
} from "@/lib/crew-monthly-target";
import { countEarnedCrewBadgesFromStats, loadCrewBadgeStatsBulk } from "@/lib/crew-badge-bulk";
import { loadCrewDdayMap } from "@/lib/crew-events-server";
import { normalizeCrewEmblemFrameId, type CrewEmblemFrameId, type CrewEmblemStats } from "@/lib/crew-emblem-frames";
import type { CrewDday } from "@/lib/crew-events";
import { getCurrentSeason, getSeasonLogs } from "@/lib/data";
import { getAllApprovedMemberships } from "@/lib/crew-memberships";
import { buildMemberCrewsMap, simpleMileageCrewIds } from "@/lib/crew-mileage-scope";
import { todayKstDateKey } from "@/lib/kst";
import { normalizeExtraRegions, type CrewRegionEntry } from "@/lib/regions";
import { withTtlCache } from "@/lib/server-cache";
import { getDb } from "@/lib/supabase";
import { buildCrewStats } from "@/lib/stats";
import type { CrewSeasonEntryRow, CrewRow } from "@/lib/types";

/** 활성 점수 산정 기준 (최근 28일) */
export const SCORE_WINDOW_DAYS = 28;
export const SCORE_WEIGHTS = {
  member: 4,
  run: 5,
  km: 1.5,
  post: 3,
  rsvp: 2,
} as const;

export type CrewScoreBreakdown = {
  members: number;
  runs: number;
  km: number;
  posts: number;
  rsvps: number;
};

export type CrewBadge = {
  id: string;
  icon: string;
  label: string;
  hint: string;
  tone: "blue" | "sky" | "amber" | "emerald" | "violet" | "rose";
};

export type CrewDirectoryEntry = {
  id: string;
  name: string;
  tagline: string | null;
  color: string;
  /** 크루 대표 사진 URL/data URL (없으면 색상+이니셜 아바타) */
  avatarUrl: string | null;
  /** 크루방 커버 사진 URL (히어로 배경·뒷면 3D 플립) */
  coverImageUrl: string | null;
  /** 승인 크루원 아바타 스택 (owner → manager → member 순, 최대 8명) */
  memberAvatars: { id: string; name: string; avatarUrl: string | null; avatarFrame?: string | null }[];
  /** 크루 공개 인스타그램 아이디(@ 제외 handle) — 선택/공개 */
  instagramHandle: string | null;
  region: string;
  regionCity: string | null;
  mainSpot: string | null;
  /** 추가 활동 지역 (대표 활동 지역 제외) */
  extraRegions: CrewRegionEntry[];
  description: string | null;
  regularRunInfo: string | null;
  /** 신규 크루원 모집 여부 — false 면 광장 카드·상세 모달·초대 링크에 '모집 마감' 배지 + 신청 버튼 비활성화 */
  acceptingMembers: boolean;
  borderStyle: string;
  fontStyle: string;
  borderClass: string;
  fontClass: string;
  /** MY CREW 카드 꾸미기 (포인트 색상·글로우·대표 크루 뱃지) — 해금 해석은 카드 컴포넌트에서 */
  cardCustomization: CrewCardCustomization;
  memberCount: number;
  recentRunCount: number;
  recentKm: number;
  recentPostCount: number;
  recentRsvpCount: number;
  score: number;
  breakdown: CrewScoreBreakdown;
  seasonTotalKm: number | null;
  seasonAvgPerMemberKm: number | null;
  seasonRank: number | null;
  /** 이번 달(Asia/Seoul YYYY-MM) 크루원 누적 마일리지 */
  monthlyKm: number;
  /** 이번 달 누적 마일리지 목표 (크루가 설정한 crews.monthly_target_km 우선, 없으면 100→300→500→1000→2000→5000→10000 자동 스케일업) */
  monthlyTargetKm: number;
  /** 크루가 직접 설정한 목표인지 (false = 자동 스케일업 기본값) */
  monthlyTargetIsCustom?: boolean;
  /** 풀코스 PB 3시간 미만(Sub-3) 크루원 수 */
  sub3Count: number;
  /** 자동 부여 크루 목표 달성 뱃지 */
  badges: CrewBadge[];
  /** 크루 카드 D-Day 배지 — 다가오는 일정·대회·정기런 기준(과거·숨김은 null) */
  dday: CrewDday | null;
  /** 광장 원형 크루 엠블럼 테두리 — crews.emblem_frame 저장값 (null = 자동). 잠금 해석은 lib/crew-emblem-frames.ts */
  emblemFrame: CrewEmblemFrameId | null;
  /** 원형 엠블럼 테두리 해금 판정용 크루 업적 통계 (실데이터 자동 집계) */
  emblemStats: CrewEmblemStats;
};

/** 풀코스 PB 문자열을 분(minute)으로 변환 — "02:55:00", "2:55:00", "2:55", "2시간 55분" 등 */
export function parseFullPbMinutes(raw: string | null | undefined): number | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  const hms = text.match(/^(\d{1,2})\s*[:시간]\s*(\d{1,2})\s*(?:[:분]\s*(\d{1,2})(?:\.\d+)?\s*초?)?/);
  if (hms) {
    const h = Number(hms[1]);
    const m = Number(hms[2]);
    const s = Number(hms[3] ?? 0);
    if (m >= 60) return null;
    return h * 60 + m + s / 60;
  }
  return null;
}

function computeCrewBadges(entry: {
  memberCount: number;
  totalKm: number;
  recentPostCount: number;
  recentRsvpCount: number;
  regularRunInfo: string | null;
}): CrewBadge[] {
  const badges: CrewBadge[] = [];
  if (entry.memberCount >= 1) {
    badges.push({ id: "official", icon: "🏅", label: "정식 크루", hint: "승인된 크루원 크루", tone: "blue" });
  }
  if (entry.totalKm >= 100) {
    badges.push({ id: "km100", icon: "⚡", label: "누적 100km", hint: "크루 누적 100km 이상", tone: "sky" });
  }
  if (entry.totalKm >= 500) {
    badges.push({ id: "km500", icon: "🔥", label: "누적 500km", hint: "크루 누적 500km 이상", tone: "amber" });
  }
  if (entry.totalKm >= 1000) {
    badges.push({ id: "km1000", icon: "🚀", label: "누적 1,000km", hint: "크루 누적 1,000km 이상", tone: "violet" });
  }
  if (entry.recentPostCount >= 5) {
    badges.push({ id: "talk", icon: "💬", label: "소통 활발", hint: "최근 28일 글 5개 이상", tone: "emerald" });
  }
  if (entry.recentRsvpCount >= 3 || entry.regularRunInfo) {
    badges.push({ id: "regular", icon: "🏃", label: "정기런 크루", hint: "정기런을 꾸준히 달리는 크루", tone: "rose" });
  }
  return badges;
}

export type CrewDirectoryData = {
  entries: CrewDirectoryEntry[];
  seasonName: string | null;
  seasonCrewCount: number;
  windowDays: number;
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** 광장 크루 탐색용 — 지역·활성 점수·이번 시즌 기록을 포함한 크루 목록 (점수 높은 순) */
export const getCrewDirectory = cache(async function getCrewDirectory(): Promise<CrewDirectoryData> {
  // 무거운 집계(크루·멤버·전체 마일리지·게시글·참석·광장 글 + 시즌 기록)를 10초 TTL 로 공유
  return withTtlCache("crew-directory", "all", 10_000, loadCrewDirectory);
});

async function loadCrewDirectory(): Promise<CrewDirectoryData> {
  const empty: CrewDirectoryData = {
    entries: [],
    seasonName: null,
    seasonCrewCount: 0,
    windowDays: SCORE_WINDOW_DAYS,
  };
  try {
    const db = getDb();
    const cutoff = new Date(Date.now() - SCORE_WINDOW_DAYS * 86_400_000).toISOString();
    const cutoffDay = cutoff.slice(0, 10);

    const [crewsRes, membersRes, membershipRows, logsRes, postsRes, rsvpsRes, loungeRes, current] = await Promise.all([
      db.from("crews").select("*").order("created_at", { ascending: true }),
      db
        .from("crew_members")
        .select("id, crew_id, pb_full, name, avatar_url, crew_role, card_customization")
        .eq("join_status", "approved"),
      // 다중 크루(crew_memberships) 기준 소속 쌍 — 2번째 크루도 인원·Sub-3·대항전 평균에 포함
      getAllApprovedMemberships().catch(() => []),
      // 단순 크루 마일리지 = 실제 원거리(distance_km) 100% — 개인 기록에는 룰을 적용하지 않는다
      db.from("crew_mileage_logs").select("crew_id, member_id, distance_km, activity_date"),
      db.from("crew_posts").select("id, crew_id, created_at"),
      db.from("crew_meetup_rsvps").select("post_id, created_at").gte("created_at", cutoff),
      db.from("crew_lounge_posts").select("author_id, created_at").gte("created_at", cutoff),
      getCurrentSeason().catch(() => null),
    ]);

    const crews = ((crewsRes.data as CrewRow[]) ?? []).filter(
      (c) => (c.approval_status ?? "approved") === "approved",
    );
    const members =
      (membersRes.data as {
        id: string;
        crew_id: string;
        pb_full: string | null;
        name?: string | null;
        avatar_url?: string | null;
        crew_role?: string | null;
        card_customization?: unknown;
      }[]) ?? [];
    const membershipMembers = (membershipRows ?? []).map((m) => ({
      id: m.id,
      crew_id: m.crew_id,
      pb_full: m.pb_full ?? null,
      name: m.name ?? null,
      avatar_url: m.avatar_url ?? null,
      crew_role: m.crew_role ?? null,
      avatarFrame: m.avatarFrame ?? "default",
    }));
    const allLogs =
      (logsRes.data as { crew_id: string; member_id: string; distance_km: number | string; activity_date: string }[]) ?? [];
    // 단순 크루 마일리지(월간 게이지·최근 28일·누적 뱃지·활성 점수)는 기록의 member_id 가 승인된 크루 전부에 반영.
    //  · 2개 크루 가입자의 한 기록이 양쪽 크루에 모두 반영(crew_mileage_logs 는 1행 유지 — 중복 0건)
    //  · 공식 시즌 기록(seasonByCrew, 아래 buildCrewStats)은 기존처럼 crew_id 기준 그대로 둔다.
    const memberCrews = buildMemberCrewsMap(membershipMembers.length > 0 ? membershipMembers : members);
    const posts =
      (postsRes.data as { id: string; crew_id: string; created_at: string }[]) ?? [];
    const rsvps = (rsvpsRes.data as { post_id: string; created_at: string }[]) ?? [];
    const loungePosts = (loungeRes.data as { author_id: string | null; created_at: string }[]) ?? [];

    // 크루 카드 D-Day — 승인 크루 전체의 다가오는 일정·대회·정기런을 한 번에 계산
    const ddayByCrew = await loadCrewDdayMap(crews, members, memberCrews).catch(() => new Map<string, CrewDday | null>());

    const todayKey = todayKstDateKey();
    const monthKey = todayKey.slice(0, 7);
    const crewOfMember = new Map(members.map((m) => [m.id, m.crew_id]));
    const crewOfPost = new Map(posts.map((p) => [p.id, p.crew_id]));

    const memberCountByCrew = new Map<string, number>();
    const sub3ByCrew = new Map<string, number>();
    const rawAvatarsByCrew = new Map<
      string,
      { id: string; name: string; avatarUrl: string | null; role: string; avatarFrame: string }[]
    >();
    const avatarRoleRank = (role: string | null | undefined) =>
      role === "owner" ? 0 : role === "manager" ? 1 : 2;
    for (const m of membershipMembers.length > 0 ? membershipMembers : members) {
      memberCountByCrew.set(m.crew_id, (memberCountByCrew.get(m.crew_id) ?? 0) + 1);
      const pbMin = parseFullPbMinutes(m.pb_full);
      if (pbMin !== null && pbMin > 0 && pbMin < 180) {
        sub3ByCrew.set(m.crew_id, (sub3ByCrew.get(m.crew_id) ?? 0) + 1);
      }
      if (m.name) {
        const list = rawAvatarsByCrew.get(m.crew_id) ?? [];
        list.push({
          id: m.id,
          name: m.name,
          avatarUrl: m.avatar_url ?? null,
          role: m.crew_role ?? "member",
          avatarFrame:
            (m as { avatarFrame?: string | null }).avatarFrame ??
            parseCardCustomization((m as { card_customization?: unknown }).card_customization).avatarFrame,
        });
        rawAvatarsByCrew.set(m.crew_id, list);
      }
    }
    // 크루원 아바타 스택 — 크루방 히어로와 동일 순서(크루장 → 운영진 → 크루원, 이름순)로 최대 8명
    const memberAvatarsByCrew = new Map<
      string,
      { id: string; name: string; avatarUrl: string | null; avatarFrame?: string | null }[]
    >();
    for (const [crewId, list] of rawAvatarsByCrew) {
      memberAvatarsByCrew.set(
        crewId,
        [...list]
          .sort(
            (a, b) =>
              avatarRoleRank(a.role) - avatarRoleRank(b.role) || a.name.localeCompare(b.name, "ko"),
          )
          .slice(0, 8)
          .map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl, avatarFrame: m.avatarFrame })),
      );
    }
    const runsByCrew = new Map<string, number>();
    const kmByCrew = new Map<string, number>();
    const monthlyKmByCrew = new Map<string, number>();
    const totalKmByCrew = new Map<string, number>();
    for (const log of allLogs) {
      const km = Number(log.distance_km ?? 0);
      const dateKey = log.activity_date ?? "";
      for (const crewId of simpleMileageCrewIds(log.member_id, log.crew_id, memberCrews)) {
        totalKmByCrew.set(crewId, (totalKmByCrew.get(crewId) ?? 0) + km);
        if (dateKey >= cutoffDay) {
          runsByCrew.set(crewId, (runsByCrew.get(crewId) ?? 0) + 1);
          kmByCrew.set(crewId, (kmByCrew.get(crewId) ?? 0) + km);
        }
        if (dateKey.slice(0, 7) === monthKey) {
          monthlyKmByCrew.set(crewId, (monthlyKmByCrew.get(crewId) ?? 0) + km);
        }
      }
    }
    const postsByCrew = new Map<string, number>();
    for (const p of posts) {
      if (p.created_at >= cutoff) postsByCrew.set(p.crew_id, (postsByCrew.get(p.crew_id) ?? 0) + 1);
    }
    const totalPostsByCrew = new Map<string, number>();
    for (const p of posts) {
      totalPostsByCrew.set(p.crew_id, (totalPostsByCrew.get(p.crew_id) ?? 0) + 1);
    }
    for (const lp of loungePosts) {
      const cid = lp.author_id ? crewOfMember.get(lp.author_id) : null;
      if (cid) postsByCrew.set(cid, (postsByCrew.get(cid) ?? 0) + 1);
    }

    // 원형 엠블럼 테두리 해금용 — 승인 크루 전체의 획득 크루 뱃지 수(31종)를 벌크로 집계 (크루별 개별 쿼리 없음)
    const bulkBadgeStats = await loadCrewBadgeStatsBulk(db, {
      crews,
      members: membershipMembers.length > 0 ? membershipMembers : members,
      today: todayKey,
      memberCountByCrew,
      monthlyKmByCrew,
      totalKmByCrew,
      postCountByCrew: totalPostsByCrew,
    }).catch(() => new Map());
    const rsvpsByCrew = new Map<string, number>();
    for (const r of rsvps) {
      const cid = crewOfPost.get(r.post_id);
      if (cid) rsvpsByCrew.set(cid, (rsvpsByCrew.get(cid) ?? 0) + 1);
    }

    // 이번 시즌(진행 중이거나 종료된 대표 시즌) 기록 — 크루 목록 조회와 병렬로 가져온다
    let seasonName: string | null = null;
    let seasonCrewCount = 0;
    const seasonByCrew = new Map<string, { totalKm: number; avgPerMemberKm: number; rank: number }>();
    try {
      if (current && current.phase !== "scheduled") {
        seasonName = current.season.name;
        const seasonLogs = await getSeasonLogs(current.season);
        const stats = buildCrewStats({
          crews,
          entries: current.entries as CrewSeasonEntryRow[],
          members: membershipMembers.length > 0 ? membershipMembers : members,
          logs: seasonLogs,
        })
          .filter((s) => s.entry !== null)
          .sort((a, b) => b.totalKm - a.totalKm || b.avgPerMemberKm - a.avgPerMemberKm);
        seasonCrewCount = stats.length;
        stats.forEach((s, i) => {
          seasonByCrew.set(s.crew.id, {
            totalKm: s.totalKm,
            avgPerMemberKm: s.avgPerMemberKm,
            rank: i + 1,
          });
        });
      }
    } catch {
      // 시즌 정보를 못 읽어도 크루 탐색은 계속 보여 준다
    }

    const entries: CrewDirectoryEntry[] = crews.map((crew) => {
      const memberCount = memberCountByCrew.get(crew.id) ?? 0;
      const recentRunCount = runsByCrew.get(crew.id) ?? 0;
      const recentKm = round1(kmByCrew.get(crew.id) ?? 0);
      const recentPostCount = postsByCrew.get(crew.id) ?? 0;
      const recentRsvpCount = rsvpsByCrew.get(crew.id) ?? 0;
      const breakdown: CrewScoreBreakdown = {
        members: memberCount * SCORE_WEIGHTS.member,
        runs: recentRunCount * SCORE_WEIGHTS.run,
        km: Math.round(recentKm * SCORE_WEIGHTS.km),
        posts: recentPostCount * SCORE_WEIGHTS.post,
        rsvps: recentRsvpCount * SCORE_WEIGHTS.rsvp,
      };
      const score = breakdown.members + breakdown.runs + breakdown.km + breakdown.posts + breakdown.rsvps;
      const season = seasonByCrew.get(crew.id) ?? null;
      const borderStyle = normalizeBorderStyle(crew.card_border_style);
      const fontStyle = normalizeFontStyle(crew.card_font_style);
      const monthlyKm = round1(monthlyKmByCrew.get(crew.id) ?? 0);
      const totalKm = totalKmByCrew.get(crew.id) ?? 0;
      const cardCustomization = parseCrewCardCustomization(crew.card_customization);
      // 크루원 정보 공개 범위 — count/hidden 이면 공개 디렉터리 응답에서 아바타·이름을 내려보내지 않는다
      const memberAvatarsPublic =
        cardCustomization.memberVisibility === "count" || cardCustomization.memberVisibility === "hidden"
          ? []
          : (memberAvatarsByCrew.get(crew.id) ?? []);
      const regionNorm = normalizeRegion(crew.region);
      const regionCityRaw = crew.region_city ?? null;
      const mainSpotRaw = crew.main_spot ?? null;
      const extraRegions = normalizeExtraRegions(crew.extra_regions).filter(
        (e) =>
          !(
            e.region === regionNorm &&
            (e.regionCity ?? null) === (regionCityRaw ?? null) &&
            (e.mainSpot ?? null) === (mainSpotRaw ?? null)
          ),
      );
      return {
        id: crew.id,
        name: crew.name,
        tagline: crew.tagline,
        color: crew.color,
        avatarUrl: crew.avatar_url ?? null,
        coverImageUrl: crew.cover_image_url ?? null,
        memberAvatars: memberAvatarsPublic,
        instagramHandle: crew.instagram_handle ?? null,
        region: regionNorm,
        regionCity: regionCityRaw,
        mainSpot: mainSpotRaw,
        extraRegions,
        description: crew.description ?? null,
        regularRunInfo: crew.regular_run_info ?? null,
        acceptingMembers: crew.is_recruiting !== false,
        borderStyle,
        fontStyle,
        borderClass: cardBorderClass(borderStyle),
        fontClass: cardFontClass(fontStyle),
        cardCustomization,
        // 크루원 정보 비공개(hidden) — 공개 디렉터리 응답에서 인원수도 0으로 가린다
        memberCount: cardCustomization.memberVisibility === "hidden" ? 0 : memberCount,
        recentRunCount,
        recentKm,
        recentPostCount,
        recentRsvpCount,
        score,
        breakdown,
        seasonTotalKm: season ? season.totalKm : null,
        seasonAvgPerMemberKm: season ? season.avgPerMemberKm : null,
        seasonRank: season ? season.rank : null,
        monthlyKm,
        monthlyTargetKm: resolveCrewMonthlyTargetKm(monthlyKm, crew.monthly_target_km),
        monthlyTargetIsCustom: parseStoredMonthlyTargetKm(crew.monthly_target_km) !== null,
        sub3Count: sub3ByCrew.get(crew.id) ?? 0,
        badges: computeCrewBadges({
          memberCount,
          totalKm,
          recentPostCount,
          recentRsvpCount,
          regularRunInfo: crew.regular_run_info ?? null,
        }),
        dday: ddayByCrew.get(crew.id) ?? null,
        emblemFrame: normalizeCrewEmblemFrameId(crew.emblem_frame),
        emblemStats: {
          memberCount,
          totalKm: round1(totalKm),
          regularRunCount: bulkBadgeStats.get(crew.id)?.regularRunCount ?? 0,
          attendanceCount: bulkBadgeStats.get(crew.id)?.attendanceCount ?? 0,
          earnedBadges: bulkBadgeStats.has(crew.id)
            ? countEarnedCrewBadgesFromStats(bulkBadgeStats.get(crew.id)!)
            : 0,
          scoreRank: null,
          totalCrews: crews.length,
          ...(cardCustomization.adminUnlockAll ? { unlockAll: true } : {}),
        },
      };
    });

    // 클라이언트 components/crew-directory.tsx sortEntries 와 로케일("ko")·tie-breaker 까지 동일하게 유지
    //  (로케일 미지정 시 브라우저 기본 로케일에 따라 순서가 달라져 KR /lounge 에서 hydration #418 발생)
    entries.sort(
      (a, b) =>
        b.score - a.score ||
        b.memberCount - a.memberCount ||
        b.recentKm - a.recentKm ||
        a.name.localeCompare(b.name, "ko"),
    );
    // 활성 점수 순위(1 = 최고) — 엠블럼 테두리 '챔피언 골드(TOP 3)' 해금·자동 강조 판정에 사용
    entries.forEach((e, i) => {
      e.emblemStats.scoreRank = i + 1;
    });

    return { entries, seasonName, seasonCrewCount, windowDays: SCORE_WINDOW_DAYS };
  } catch (error) {
    console.error("[crew-directory] getCrewDirectory", error instanceof Error ? error.message : error);
    return empty;
  }
}
