import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CrewConsole, type ConsoleTab } from "@/components/crew-console";
import { CrewCreatePanel } from "@/components/crew-create-gate";
import { CrewlessSlides } from "@/components/crewless-slides";
import { crewAchievementGlow } from "@/components/crew-card-utils";
import { getSession, isApprovedMember, isCrewAdmin, isPendingCrewMember, isPlatformAdmin, resolveManagedCrew } from "@/lib/auth";
import { countMemberCrews, MAX_CREWS_PER_MEMBER } from "@/lib/crew-memberships";
import { loadCrewBadges } from "@/lib/crew-badges-server";
import { parseCrewCardCustomization } from "@/lib/crew-card-custom";
import { getCrewDirectory } from "@/lib/crew-directory";
import { resolveCrewMonthlyTargetKm } from "@/lib/crew-monthly-target";
import { normalizeExtraRegions } from "@/lib/regions";
import { getCurrentSeason, getMembersByCrew, getSeasonLogs, getTeamsByCrew } from "@/lib/data";
import { getPendingJoinRequests, getMyJoinApplications } from "@/lib/join-requests";
import { loadCrewDdayContext } from "@/lib/crew-events-server";
import { DEFAULT_CREW_DDAY_SETTING } from "@/lib/crew-events";
import { loadRoomHeroExtras } from "@/lib/room-hero";
import { buildMemberStats, buildTeamStats } from "@/lib/stats";
import { formatMessage, getMessages } from "@/lib/i18n/messages";
import { localizeRegionLabel } from "@/lib/i18n/labels";
import { getRequestLocale } from "@/lib/i18n/server";
import { resolveSiteUrl } from "@/lib/site-url";
import { getDb } from "@/lib/supabase";
import type { CrewGarminConnectionRow, CrewMileageLogRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: getMessages(await getRequestLocale()).crewManage.metaTitle };
}
export default async function CrewConsolePage({
  searchParams,
}: {
  searchParams: Promise<{ created?: string; crewId?: string; create?: string; tab?: string }>;
}) {
  const sp = await searchParams;
  const locale = await getRequestLocale();
  const cm = getMessages(locale).crewManage;
  // /crew?tab=approvals(가입 승인 직행) · tab=badges 등 특정 탭으로 바로 열기
  const initialTab: ConsoleTab | undefined =
    sp.tab === "approvals" ||
    sp.tab === "members" ||
    sp.tab === "teams" ||
    sp.tab === "badges" ||
    sp.tab === "settings" ||
    sp.tab === "info"
      ? sp.tab
      : undefined;
  const session = await getSession();
  if (!session) redirect("/login?next=/crew");
  if (isPendingCrewMember(session)) redirect("/home");
  const { member } = session;
  const platformAdmin = isPlatformAdmin(member);
  const requestedCrewId = (sp.crewId ?? "").trim();

  // 운영자 콘솔·크루 설정 ⚙ 크루 뱃지 링크에서 특정 크루를 누르거나(/crew?crewId=...) 들어오면 그 크루를 연다.
  //  · 소속 멤버는 자기 크루 중 해당 크루를, 플랫폼 총관리자는 소속이 아닌 크루도 열고 수정할 수 있다.
  const managed = requestedCrewId ? await resolveManagedCrew(session, requestedCrewId) : null;
  const crew = managed?.crew ?? session.crew;
  const viewerMember = managed?.member ?? member;

  // 소속 크루가 0개인 회원 — 크루 관리 대신 새 크루 개설 화면(안내 + `+ 크루 생성` 파란 버튼 → 개설 폼)
  if (!crew) {
    const pendingMembership = session.memberships.some((m) => (m.joinStatus ?? "approved") !== "approved");
    if (pendingMembership) redirect("/home");
    const crewlessCount = await countMemberCrews(member.id).catch(() => session.memberships.length);
    // 가입 신청만 2개(대기)로 남은 경우에는 개설할 수 없어 홈의 신청 현황으로 보낸다
    if (crewlessCount >= MAX_CREWS_PER_MEMBER) redirect("/home");
    // 무소속 러너 — 좌우 스와이프 2장 슬라이드:
    //  1장 = 「무소속 러너 + 📮 내 가입 신청 현황」 통합 카드 · 2장 = 「지역별 인기 크루」
    const [myJoin, directory] = await Promise.all([
      getMyJoinApplications(member, null),
      getCrewDirectory(),
    ]);
    return (
      <div className="space-y-4" data-testid="crewless-crew-page">
        <CrewlessSlides
          memberName={member.name}
          memberStatus={member.join_status ?? "approved"}
          pendingCrewName={null}
          applications={myJoin.applications}
          directory={directory}
          defaultCreateOpen={sp.create === "1"}
        />
      </div>
    );
  }

  // 새 크루 개설 가능 여부(최대 2개) — /api/crew/create 와 같은 기준
  const crewCount = await countMemberCrews(member.id).catch(() => session.memberships.length);
  const canCreateCrew = crewCount < MAX_CREWS_PER_MEMBER;
  const openCreateForm = sp.create === "1";

  if (!platformAdmin && (!isCrewAdmin(viewerMember) || !isApprovedMember(viewerMember))) {
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <div className="panel p-8 text-center">
          <h1 className="text-lg font-extrabold text-slate-900">{cm.noPermissionTitle}</h1>
          <p className="mt-2 text-[13px] text-slate-500">
            {formatMessage(cm.noPermissionBody, { crew: crew.name })}
          </p>
          <Link href="/me" className="btn-primary mt-5">
            {cm.backToMyRecords}
          </Link>
        </div>
        {canCreateCrew ? <CrewCreatePanel defaultOpen={openCreateForm} /> : null}
      </div>
    );
  }

  const db = getDb();
  // 이 크루 승인 크루원 — 가민 연동 표시는 대표(competition) 크루가 아니라 이 크루 소속 여부(member_id) 기준으로 판정한다.
  //  · crew_garmin_connections.crew_id 는 회원의 대표 크루 1곳만 가리키므로 2개 크루 소속 회원이 다른 크루방에서 미연동처럼 보였다.
  const members = await getMembersByCrew(crew.id);
  const memberIds = members.map((m) => m.id);
  // 시즌 · 팀 · 가민 연동 · 가입 신청 · 크루 디렉토리 · 히어로 지표 · 크루 뱃지를 한 번에 병렬 조회
  const [current, teams, connsRes, pendingJoinRequests, directory, heroTask, crewBadgeTask, ddayTask] = await Promise.all([
    getCurrentSeason(),
    getTeamsByCrew(crew.id),
    memberIds.length > 0
      ? db.from("crew_garmin_connections").select("member_id").in("member_id", memberIds)
      : Promise.resolve({ data: [] as Pick<CrewGarminConnectionRow, "member_id">[], error: null }),
    getPendingJoinRequests(crew.id),
    getCrewDirectory(),
    loadRoomHeroExtras(crew).catch((err) => {
      console.error("[crew] room hero extras", err instanceof Error ? err.message : err);
      return null;
    }),
    loadCrewBadges(db, crew),
    loadCrewDdayContext(crew).catch((err) => {
      console.error("[crew] dday context", err instanceof Error ? err.message : err);
      return null;
    }),
  ]);
  const ddayContext = ddayTask ?? {
    setting: parseCrewCardCustomization(crew.card_customization).ddaySetting ?? DEFAULT_CREW_DDAY_SETTING,
    dday: null,
    candidates: [],
    todayKey: "",
  };
  const season = current?.season ?? null;
  const seasonPhase = current?.phase ?? null;
  const entry = current?.entries.find((e) => e.crew_id === crew.id) ?? null;
  // getCrewDirectory 가 같은 시즌을 이미 불러왔으면 캐시에서 즉시 반환된다
  const seasonLogs = season ? await getSeasonLogs(season, crew.id) : ([] as CrewMileageLogRow[]);

  const garminMemberIds = new Set(
    ((connsRes.data as Pick<CrewGarminConnectionRow, "member_id">[]) ?? []).map((c) => c.member_id),
  );
  const teamStats = buildTeamStats({ teams, members, logs: seasonLogs });
  const memberStats = buildMemberStats({ members, logs: seasonLogs });
  const memberStatById = new Map(memberStats.map((s) => [s.member.id, s]));
  const siteUrl = resolveSiteUrl();
  const crewEntry = directory.entries.find((e) => e.id === crew.id) ?? null;
  // 이 크루에서의 내 소속(메인 크루 여부) — MY CREW 라이브 미리보기 별표(★/☆). 소속이 없으면(총관리자 보기) 별표 숨김
  const myMembership = session.memberships.find((m) => m.crewId === crew.id) ?? null;
  const viewerTeam = viewerMember.team_id ? teams.find((t) => t.id === viewerMember.team_id) ?? null : null;
  const roleLabel =
    viewerMember.crew_role === "owner"
      ? cm.roleOwner
      : viewerMember.crew_role === "manager"
        ? cm.roleManager
        : managed?.viaPlatformAdmin
          ? cm.rolePlatformAdmin
          : null;

  const hero = heroTask ?? {
    coverImageUrl: crew.cover_image_url ?? null,
    regionRank: 1,
    regionCrewCount: 1,
    nationalRank: 1,
    nationalCrewCount: 1,
    monthlyAttendanceCount: 0,
    memberBadgeTotal: 0,
    nextRegularRun: null,
    todayRunnerCount: 0,
    memberAvatars: [] as { id: string; name: string; avatarUrl: string | null }[],
  };
  const crewRegionKey = crewEntry?.region ?? crew.region;
  const crewRankAlone = hero.regionCrewCount <= 1 && hero.regionRank === 1;
  const localRegion = localizeRegionLabel(crewRegionKey, null, locale);
  const crewRegionRankValue = crewRankAlone
    ? formatMessage(cm.rankFirstIn, { region: localRegion })
    : formatMessage(cm.rankNth, { rank: hero.regionRank });
  const crewRegionRankSub = crewRankAlone
    ? formatMessage(cm.rankSubAlone, { nationalRank: hero.nationalRank, nationalCount: hero.nationalCrewCount })
    : formatMessage(cm.rankSubWithRegion, {
        region: localRegion,
        regionCount: hero.regionCrewCount,
        nationalRank: hero.nationalRank,
      });
  const memberCountValue = crewEntry?.memberCount ?? members.length;
  const liveHeroStats = [
    {
      key: "region-rank",
      icon: "",
      label: cm.statRegionRank,
      value: crewRegionRankValue,
      sub: crewRegionRankSub,
      title: formatMessage(cm.statRegionRankTitle, {
        region: localRegion,
        rank: hero.regionRank,
        regionCount: hero.regionCrewCount,
        nationalRank: hero.nationalRank,
        nationalCount: hero.nationalCrewCount,
      }),
      testId: "crew-live-stat-region-rank",
    },
    {
      key: "monthly-attendance",
      icon: "",
      label: cm.statMonthlyAttendance,
      value: formatMessage(cm.statMonthlyAttendanceValue, { count: hero.monthlyAttendanceCount }),
      sub: cm.statMonthlyAttendanceSub,
      title: cm.statMonthlyAttendanceTitle,
      testId: "crew-live-stat-monthly-attendance",
    },
    {
      key: "member-badges",
      icon: "",
      label: cm.statCrewBadges,
      value: `${crewBadgeTask.badges.filter((b) => b.earned).length} / ${crewBadgeTask.badges.length}`,
      sub: cm.statCrewBadgesSub,
      title: cm.statCrewBadgesTitle,
      testId: "crew-live-stat-crew-badges",
    },
  ];

  // 크루가 바뀌면(?crewId=A → B, 사이드바·운영자 콘솔 링크 등 클라이언트 이동) 콘솔을 통째로 다시 마운트한다.
  //  · CrewConsole 의 이름·한줄소개·사진·커버·꾸미기·D-Day·시즌 룰 등 모든 입력 state 는 첫 마운트 때 crew 로 초기화되므로,
  //    key 가 없으면 같은 라우트(/crew) 안에서 crewId 만 바뀔 때 이전 크루 값이 카드 미리보기·기본 정보 폼에 그대로 남는다.
  //  · 같은 크루에서 저장 후 router.refresh() 로 서버값만 갱신될 때는 key 가 같아 편집 상태를 유지한다.
  return (
    <CrewConsole
      key={crew.id}
      crew={{
        id: crew.id,
        name: crew.name,
        tagline: crew.tagline ?? "",
        color: crew.color,
        avatarUrl: crew.avatar_url ?? "",
        coverImageUrl: crew.cover_image_url ?? "",
        inviteCode: crew.invite_code,
        region: crew.region,
        regionCity: crew.region_city ?? "",
        mainSpot: crew.main_spot ?? "",
        extraRegions: normalizeExtraRegions(crew.extra_regions),
        approvalStatus: crew.approval_status ?? "approved",
        description: crew.description ?? "",
        regularRunInfo: crew.regular_run_info ?? "",
        instagramHandle: crew.instagram_handle ?? "",
        cardBorderStyle: crew.card_border_style,
        cardFontStyle: crew.card_font_style,
        cardCustomization: parseCrewCardCustomization(crew.card_customization),
        plan: crew.plan,
        status: crew.subscription_status,
        trialEndsAt: crew.trial_ends_at,
        currentPeriodEnd: crew.current_period_end,
        cancelAtPeriodEnd: crew.cancel_at_period_end,
        trialDaysLeft: null,
        acceptingMembers: crew.is_recruiting !== false,
      }}
      siteUrl={siteUrl}
      teams={teamStats.map((t) => ({
        id: t.team.id,
        name: t.team.name,
        color: t.team.color,
        memberCount: t.memberCount,
        totalKm: t.totalKm,
      }))}
      members={members.map((m) => ({
        id: m.id,
        name: m.name,
        avatarUrl: m.avatar_url ?? null,
        phone: m.phone,
        teamId: m.team_id,
        crewRole: m.crew_role,
        joinedAt: m.created_at,
        garminConnected: garminMemberIds.has(m.id),
        totalKm: memberStatById.get(m.id)?.totalKm ?? 0,
        runCount: memberStatById.get(m.id)?.runCount ?? 0,
      }))}
      pendingJoinRequests={pendingJoinRequests}
      crewBadges={crewBadgeTask.badges}
      crewBadgeStats={crewBadgeTask.stats}
      emblemFrame={crew.emblem_frame ?? null}
      emblemStats={
        crewEntry
          ? crewEntry.emblemStats
          : {
              memberCount: crewBadgeTask.stats.memberCount,
              totalKm: crewBadgeTask.stats.totalKm,
              regularRunCount: crewBadgeTask.stats.regularRunCount,
              attendanceCount: crewBadgeTask.stats.attendanceCount,
              earnedBadges: crewBadgeTask.badges.filter((b) => b.earned).length,
              scoreRank: null,
              totalCrews: directory.entries.length,
            }
      }
      emblemHighlighted={Boolean(crewEntry && crewEntry.score > 0 && (crewEntry.emblemStats.scoreRank ?? 99) <= 3)}
      liveHero={{
        viewerName: member.name,
        teamName: viewerTeam?.name ?? null,
        teamColor: viewerTeam?.color ?? null,
        roleLabel,
        memberCount: memberCountValue,
        memberAvatars: hero.memberAvatars,
        todayRunnerCount: hero.todayRunnerCount,
        sub3Count: crewEntry?.sub3Count ?? crewBadgeTask.stats.sub3Count,
        monthlyKm: crewEntry?.monthlyKm ?? crewBadgeTask.stats.monthlyKm,
        monthlyTargetKm: resolveCrewMonthlyTargetKm(
          crewEntry?.monthlyKm ?? crewBadgeTask.stats.monthlyKm,
          crew.monthly_target_km,
        ),
        seasonKm: crewEntry?.seasonTotalKm ?? 0,
        seasonRank: crewEntry?.seasonRank ?? null,
        stats: liveHeroStats,
        glow: crewEntry ? crewAchievementGlow(crewEntry) : null,
        isCompetitionCrew: myMembership ? myMembership.isCompetitionCrew : undefined,
      }}
      season={
        season
          ? {
              id: season.id,
              name: season.name,
              startDate: season.start_date,
              endDate: season.end_date,
              phase: seasonPhase ?? "ended",
              startsAt: season.starts_at,
              endsAt: season.ends_at,
              defaults: {
                allowedTypes: season.allowed_types,
                minDistanceKm: season.min_distance_km === null ? null : Number(season.min_distance_km),
                dailyMaxKm: season.daily_max_km === null ? null : Number(season.daily_max_km),
                weekendBonusMultiplier:
                  season.weekend_bonus_multiplier === null
                    ? null
                    : Number(season.weekend_bonus_multiplier),
              },
            }
          : null
      }
      entry={
        entry
          ? {
              teamTargetKm: Number(entry.team_target_km),
              allowedTypes: entry.allowed_types,
              minDistanceKm: entry.min_distance_km === null ? null : Number(entry.min_distance_km),
              dailyMaxKm: entry.daily_max_km === null ? null : Number(entry.daily_max_km),
              weekendBonusMultiplier:
                entry.weekend_bonus_multiplier === null ? null : Number(entry.weekend_bonus_multiplier),
            }
          : null
      }
      justCreated={sp.created === "1"}
      initialTab={initialTab}
      viewerId={viewerMember.id}
      viewerRole={viewerMember.crew_role}
      viewerIsAdmin={platformAdmin}
      adminViewingCrew={platformAdmin ? crew.name : null}
      canCreateCrew={canCreateCrew}
      openCreateForm={openCreateForm}
      ddaySetting={ddayContext.setting}
      dday={ddayContext.dday}
      ddayCandidates={ddayContext.candidates}
    />
  );
}
