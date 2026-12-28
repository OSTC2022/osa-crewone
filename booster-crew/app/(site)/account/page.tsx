import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AccountView } from "@/components/account-view";
import { BlockedMembersPanel } from "@/components/blocked-members-panel";
import { MyJoinApplications } from "@/components/my-join-applications";
import { normalizeAccountTab } from "@/lib/account";
import { getSession, isApprovedMember } from "@/lib/auth";
import { countMemberCrews, MAX_CREWS_PER_MEMBER } from "@/lib/crew-memberships";
import { pickProfileCrewMembership } from "@/lib/member-profile-crew";
import { loadMemberBadges } from "@/lib/badges-server";
import { getBlockedMembers } from "@/lib/blocks";
import { cardUnlockStats, parseCardCustomization, resolveCardCustomization } from "@/lib/card-custom";
import { loadShoeBoard } from "@/lib/member-shoes-server";
import { buildMyCardRecentRun, pickMyCardShoeName } from "@/lib/my-card-items";
import { getMembersByCrew } from "@/lib/data";
import { loadVdotGarminLogs } from "@/lib/garmin-vdot-source";
import { getMyJoinApplications } from "@/lib/join-requests";
import { todayKstDateKey } from "@/lib/kst";
import { normalizePbDetails } from "@/lib/pb";
import { getMemberSocialState } from "@/lib/social";
import { getDb } from "@/lib/supabase";
import { getSuuntoConfig } from "@/lib/suunto";
import { getCorosConfig } from "@/lib/coros";
import { getOAuthProviderStatus, oauthErrorMessage, oauthLinkedMessage } from "@/lib/oauth";
import { computeVdotTrainingSummary } from "@/lib/training-vdot";
import type { CrewGarminConnectionRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "프로필 · 기본정보 수정" };

type TeamLite = { name: string; color: string };

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; oauth?: string; oauth_error?: string; provider?: string }>;
}) {
  const sp = await searchParams;
  const initialTab = normalizeAccountTab(sp.tab);
  const session = await getSession();
  if (!session) redirect("/login?next=/account");
  const { member } = session;
  const crew = session.crew;
  const approvedCrew = Boolean(crew && isApprovedMember(member));

  const db = getDb();
  const today = todayKstDateKey();
  const monthStart = `${today.slice(0, 7)}-01`;

  // 가입 신청 현황·크루원 수·차단한 회원 목록 + MY CARD 미리보기용 실데이터를 병렬 조회
  const [
    myJoin,
    members,
    blockedMembers,
    badgeTask,
    garminRes,
    suuntoRes,
    corosRes,
    todayLogsRes,
    monthLogsRes,
    vdotSource,
    socialRes,
    teamRes,
    crewCountTask,
    oauthRes,
    latestLogRes,
    shoeBoard,
  ] = await Promise.all([
    getMyJoinApplications(member, crew),
    approvedCrew && crew ? getMembersByCrew(crew.id) : Promise.resolve([]),
    getBlockedMembers(member.id),
    // MY CARD 실시간 미리보기용 개인 뱃지 50종 판정
    loadMemberBadges(db, {
      id: member.id,
      crew_id: member.crew_id,
      team_id: member.team_id,
    }, today),
    // 가민 연동 상태 (⌚ 가민 연동 바)
    db
      .from("crew_garmin_connections")
      .select("garmin_user_id, connected_at")
      .eq("member_id", member.id)
      .maybeSingle(),
    // 순토 연동 상태 (⌚ 순토 연동 바) — 테이블이 아직 없을 수 있어 null 로 안전 처리
    db
      .from("crew_suunto_connections")
      .select("suunto_username, connected_at")
      .eq("member_id", member.id)
      .maybeSingle(),
    // 코로스 연동 상태 (⌚ 코로스 연동 바) — 테이블이 아직 없을 수 있어 null 로 안전 처리
    db
      .from("crew_coros_connections")
      .select("coros_open_id, connected_at")
      .eq("member_id", member.id)
      .maybeSingle(),
    // 오늘 마일리지 — 항상 실제 원거리(distance_km) 100%
    db
      .from("crew_mileage_logs")
      .select("distance_km")
      .eq("member_id", member.id)
      .eq("activity_date", today),
    // 이번 달 마일리지 — 항상 실제 원거리(distance_km) 100%
    db
      .from("crew_mileage_logs")
      .select("distance_km")
      .eq("member_id", member.id)
      .gte("activity_date", monthStart)
      .lte("activity_date", today),
    // 가민 실제 러닝 데이터 기준 VDOT — 홈 MY CARD 와 동일
    loadVdotGarminLogs(db, member),
    // MY CARD ❤️ 좋아요 · 🔔 구독자 수
    getMemberSocialState(member.id, member.id).catch(() => null),
    // 내 팀 (MY CARD 팀 칩)
    member.team_id
      ? db.from("crew_teams").select("name, color").eq("id", member.team_id).maybeSingle()
      : Promise.resolve({ data: null }),
    // 가입 크루 수 (승인+대기 합계) — 2개 꽉 차면 추가 신청 폼 대신 안내
    countMemberCrews(member.id).catch(() => 0),
    // 🔗 소셜 계정 연결(카카오·구글) — 061 마이그레이션 전이면 에러 → 아래에서 빈 목록으로 안전 처리
    db
      .from("crew_member_oauth")
      .select("provider, provider_email, provider_nickname, created_at")
      .eq("member_id", member.id)
      .order("created_at", { ascending: true }),
    // MY CARD 표시 항목 — 「최근 러닝」 요약용 최신 기록 1건
    db
      .from("crew_mileage_logs")
      .select("activity_date, distance_km, duration_seconds")
      .eq("member_id", member.id)
      .order("activity_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // MY CARD 표시 항목 — 「대표 신발」 (내 신발장 활성 신발 중 기본 → 첫 활성)
    loadShoeBoard(db, member.id),
  ]);

  const crewsForPanel = session.memberships
    .filter((m) => (m.joinStatus ?? "approved") === "approved")
    .map((m) => ({
      id: m.crewId,
      name: m.crew.name,
      color: m.crew.color,
      role: m.role,
      isPrimary: m.isPrimary,
      isCompetitionCrew: m.isCompetitionCrew,
    }));
  const crewCount = Number(crewCountTask ?? crewsForPanel.length);

  const otherMemberCount = Math.max(0, members.length - 1);
  const badges = badgeTask.badges;
  const badgeSummary = badgeTask.summary;
  const cardStats = cardUnlockStats({
    badges,
    monthKm: badgeSummary.monthKm,
    pbFull: member.pb_full,
    totalKm: badgeSummary.totalKm,
    totalRuns: badgeSummary.totalRuns,
    attendanceCount: badgeTask.community.attendanceCount,
  });
  const cardCustomization = resolveCardCustomization(parseCardCustomization(member.card_customization), cardStats);
  // MY CARD 표시 항목 데이터 — 최근 러닝 요약 · 대표 크루 엠블럼 · 대표 신발 (없으면 카드에서 숨김)
  const cardRecentRun = buildMyCardRecentRun(
    (latestLogRes.data as { activity_date?: string | null; distance_km?: number | string | null; duration_seconds?: number | string | null } | null) ?? null,
  );
  const cardDefaultShoeName = pickMyCardShoeName(shoeBoard.shoes);
  // MY CARD 대표 크루 엠블럼 — 크루가 2개 이상이면 대표 크루 1개만 (⭐ 대항전 대표 → 주 크루 → 먼저 가입한 승인 크루)
  const myCardCrewMembership = pickProfileCrewMembership(
    session.memberships.filter((m) => (m.joinStatus ?? "approved") === "approved"),
  );
  const myCardCrew = myCardCrewMembership
    ? {
        name: myCardCrewMembership.crew.name,
        color: myCardCrewMembership.crew.color,
        avatarUrl: myCardCrewMembership.crew.avatar_url ?? null,
      }
    : null;

  const todayLogs = (todayLogsRes.data as { distance_km: number | string }[] | null) ?? [];
  const todayCount = todayLogs.length;
  const todayKm = todayLogs.reduce((sum, row) => sum + Number(row.distance_km ?? 0), 0);
  const monthLogs = (monthLogsRes.data as { distance_km: number | string }[] | null) ?? [];
  const monthKm = monthLogs.reduce((sum, row) => sum + Number(row.distance_km ?? 0), 0);

  const garminConn =
    (garminRes.data as Pick<CrewGarminConnectionRow, "garmin_user_id" | "connected_at"> | null) ?? null;
  const garminConnected = Boolean(garminConn);
  const suuntoConn =
    (suuntoRes.data as { suunto_username: string; connected_at: string } | null) ?? null;
  const suunto = {
    configured: getSuuntoConfig().configured,
    connected: Boolean(suuntoConn),
    username: suuntoConn?.suunto_username ?? null,
    connectedAt: suuntoConn?.connected_at ?? null,
  };
  const corosConn =
    (corosRes.data as { coros_open_id: string; connected_at: string } | null) ?? null;
  const coros = {
    configured: getCorosConfig().configured,
    connected: Boolean(corosConn),
    connectedAt: corosConn?.connected_at ?? null,
  };

  const vdot = computeVdotTrainingSummary({ garminLogs: vdotSource.logs, today });
  const vdotEzones = vdot ? vdot.zones.filter((z) => z.key === "E" || z.key === "T") : [];

  const social =
    socialRes ?? { likeCount: 0, likedByMe: false, subscriberCount: 0, subscribedByMe: false, isSelf: true };
  const team = (teamRes.data as TeamLite | null) ?? null;

  // 🔗 소셜 계정 연결(카카오·구글) — 연결됨/미연결 + provider 활성 여부
  const oauthLinks = (
    (oauthRes?.data as
      | { provider: string; provider_email: string | null; provider_nickname: string | null; created_at: string }[]
      | null
      | undefined) ?? []
  )
    .filter((row) => row.provider === "kakao" || row.provider === "google")
    .map((row) => ({
      provider: row.provider as "kakao" | "google",
      email: row.provider_email,
      nickname: row.provider_nickname,
      createdAt: row.created_at,
    }));
  const oauth = { providers: getOAuthProviderStatus(), links: oauthLinks };
  const oauthInitialNotice = sp.oauth === "linked" ? oauthLinkedMessage(sp.provider) : "";
  const oauthInitialError = oauthErrorMessage(sp.oauth_error);

  const placeholderCrew = {
    id: "",
    name:
      member.join_status === "pending" && crew
        ? `${crew.name} · 승인 대기`
        : crew
          ? `${crew.name} · 승인 대기`
          : "무소속",
    color: crew?.color ?? "#2563eb",
    inviteCode: "",
  };

  return (
    <div className="space-y-5">
      <AccountView
        crewless={!approvedCrew}
        otherMemberCount={otherMemberCount}
        crews={crewsForPanel}
        member={{
          id: member.id,
          name: member.name,
          phone: member.phone,
          crewRole: member.crew_role,
          platformRole: member.platform_role,
        }}
        info={{
          birthDate6: member.birth_date6 ?? "",
          genderDigit: member.gender_digit ?? "",
          address: member.address ?? "",
          email: member.email ?? "",
        }}
        crew={
          approvedCrew && crew
            ? { id: crew.id, name: crew.name, color: crew.color, inviteCode: crew.invite_code }
            : placeholderCrew
        }
        profile={{
          bio: member.bio ?? "",
          avatarUrl: member.avatar_url ?? "",
          coverPhotoUrl: member.cover_photo_url ?? "",
          instagramHandle: member.instagram_handle ?? "",
          pb5k: member.pb_5k ?? "",
          pb10k: member.pb_10k ?? "",
          pbHalf: member.pb_half ?? "",
          pbFull: member.pb_full ?? "",
          featuredPb: member.featured_pb ?? "full",
          pbDetails: normalizePbDetails(member.pb_details),
        }}
        account={{
          username: member.username ?? "",
          hasPassword: Boolean(member.password_hash),
        }}
        recordsPublic={member.records_public !== false}
        card={{
          monthKm,
          todayKm,
          todayCount,
          garminConnected,
          vdot: vdot
            ? {
                vdotLabel: vdot.vdotLabel,
                level: vdot.level,
                isFallback: vdot.isFallback,
                zones: vdotEzones.map((z) => ({ key: z.key, fastPace: z.fastPace, slowPace: z.slowPace })),
              }
            : null,
          badges,
          cardCustomization,
          cardStats,
          recentRun: cardRecentRun,
          crew: myCardCrew,
          defaultShoeName: cardDefaultShoeName,
          social: {
            likeCount: social.likeCount,
            likedByMe: social.likedByMe,
            subscriberCount: social.subscriberCount,
          },
          team,
        }}
        garmin={{
          connected: garminConnected,
          connectedAt: garminConn?.connected_at ?? null,
          garminUserId: garminConn?.garmin_user_id ?? null,
        }}
        suunto={suunto}
        coros={coros}
        oauth={oauth}
        oauthInitialNotice={oauthInitialNotice}
        oauthInitialError={oauthInitialError}
        initialTab={initialTab}
        joinPanel={
          <MyJoinApplications
            items={myJoin.applications}
            canApply={isApprovedMember(member)}
            showApplyForm
            applyLimitReached={crewCount >= MAX_CREWS_PER_MEMBER}
          />
        }
        blockedPanel={<BlockedMembersPanel items={blockedMembers} />}
      />
    </div>
  );
}
