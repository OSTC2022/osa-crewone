import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CrewCodeReveal } from "@/components/crew-code-reveal";
import { CrewlessHome } from "@/components/crewless-home";
import { HomeCrewCard } from "@/components/home-crew-card";
import { HomeDualCarousel } from "@/components/home-dual-carousel";
import { HomeScheduleRaceSlider } from "@/components/home-schedule-race-slider";
import { MemberCard } from "@/components/member-card";
import { OfficialPbCard, type OfficialPbItem } from "@/components/official-pb-card";
import { cardUnlockStats, parseCardCustomization, resolveCardCustomization } from "@/lib/card-custom";
import { loadMemberBadges } from "@/lib/badges-server";
import { loadCrewBadges } from "@/lib/crew-badges-server";
import { loadShoeBoard } from "@/lib/member-shoes-server";
import { pickMyCardDefaultShoe } from "@/lib/my-card-items";
import { approvedMemberships, canCreateCrewNow, getSession, isApprovedMember, isPlatformAdmin } from "@/lib/auth";
import { loadMemberAssignedPlan } from "@/lib/assigned-training-plans-server";
import { countMemberCrews } from "@/lib/crew-memberships";
import { pickProfileCrewMembership } from "@/lib/member-profile-crew";
import { getCrewDirectory } from "@/lib/crew-directory";
import { parseStoredMonthlyTargetKm, resolveCrewMonthlyTargetKm } from "@/lib/crew-monthly-target";
import { getCurrentSeason, getMembersByCrew, getTeamsByCrew } from "@/lib/data";
import { getMyJoinApplications } from "@/lib/join-requests";
import { buildHomeRaces, type HomeRaceSignupSource } from "@/lib/home-races";
import { buildHomeWeeklySchedule } from "@/lib/home-weekly-schedule";
import { diffDateKeys, todayKstDateKey } from "@/lib/kst";
import { getMemberSocialState } from "@/lib/social";
import { featuredPbLabel, featuredPbValue, normalizeFeaturedPb, normalizePbDetails, pbDetailFor, type PbDetail } from "@/lib/pb";
import {
  formatPace,
  formatRecordTime,
  officialDistanceLabel,
  recordPaceSeconds,
  type OfficialDistanceId,
} from "@/lib/official-records";
import { CREW_APPROVAL_THRESHOLD } from "@/lib/plans";
import { resolveSiteUrl } from "@/lib/site-url";
import { loadRoomHeroExtras } from "@/lib/room-hero";
import { loadVdotGarminLogs } from "@/lib/garmin-vdot-source";
import { getDb } from "@/lib/supabase";
import { getSuuntoConfig } from "@/lib/suunto";
import { getCorosConfig } from "@/lib/coros";
import { computeVdotTrainingSummary } from "@/lib/training-vdot";
import { getRequestLocale } from "@/lib/i18n/server";
import { formatMessage, getMessages } from "@/lib/i18n/messages";
import type { CrewGarminConnectionRow, CrewMemberRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: getMessages(await getRequestLocale()).home.metaTitle };
}

type OfficialRecordRowLite = {
  id: string;
  distance: string;
  record_seconds: number | string;
  race_name: string;
  race_date: string | null;
  proof_url: string | null;
};

/** 공식 인증 최고 기록 정렬 순서 (Full → Half → 10K → 5K) */
const OFFICIAL_DISTANCE_ORDER: OfficialDistanceId[] = ["full", "half", "10k", "5k"];

/** crew_shared_marathon_signups 임베드 행 → buildHomeRaces 입력 */
type RawSignupRow = {
  event_id: string;
  distances: string[] | null;
  event: HomeRaceSignupSource["event"] | HomeRaceSignupSource["event"][] | null;
};

function mapSignupSources(data: unknown): HomeRaceSignupSource[] {
  return ((data as RawSignupRow[] | null) ?? []).map((r) => ({
    eventId: r.event_id,
    distances: r.distances ?? null,
    event: Array.isArray(r.event) ? (r.event[0] ?? null) : (r.event ?? null),
  }));
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string; approved?: string }>;
}) {
  const sp = await searchParams;
  const locale = await getRequestLocale();
  const hm = getMessages(locale).home;
  const session = await getSession();
  if (!session) redirect("/login?next=/home");
  const { member, crew } = session;
  const approvedList = approvedMemberships(session);

  if (!crew || !isApprovedMember(member) || approvedList.length === 0) {
    // 무소속·가입 승인 대기 회원의 첫 화면 — MY CARD(이름·프로필·⚙ 내 카드 설정)를 먼저 보여 주고
    //  옆 카드 = 빈 MY CREW CARD + 무소속 러너 + 내 가입 신청 현황(크루 코드 입력).
    //  그 아래는 크루원 홈과 같은 「이번 주 훈련 스케줄 ↔ 내가 참가신청한 대회」 좌우 슬라이드.
    const db = getDb();
    const isAdmin = isPlatformAdmin(member);
    const today = todayKstDateKey();
    const monthStart = `${today.slice(0, 7)}-01`;
    const featuredPb = normalizeFeaturedPb(member.featured_pb);
    const myFeaturedPbValue = featuredPbValue(featuredPb, {
      pb5k: member.pb_5k,
      pb10k: member.pb_10k,
      pbHalf: member.pb_half,
      pbFull: member.pb_full,
    });
    // 가입 신청 현황 · MY CARD 실데이터 · 주간 스케줄 · 참가신청 대회를 병렬 조회
    const [
      myJoin,
      todayLogsRes,
      monthLogsRes,
      garminRes,
      suuntoRes,
      corosRes,
      officialRecordsRes,
      vdotSource,
      socialRes,
      badgeTask,
      teamRes,
      shoeBoard,
      myAssignedPlan,
      signupsRes,
    ] = await Promise.all([
      getMyJoinApplications(member, crew),
      db
        .from("crew_mileage_logs")
        .select("distance_km")
        .eq("member_id", member.id)
        .eq("activity_date", today),
      db
        .from("crew_mileage_logs")
        .select("distance_km")
        .eq("member_id", member.id)
        .gte("activity_date", monthStart)
        .lte("activity_date", today),
      db
        .from("crew_garmin_connections")
        .select("garmin_user_id, connected_at")
        .eq("member_id", member.id)
        .maybeSingle(),
      db
        .from("crew_suunto_connections")
        .select("suunto_username, connected_at")
        .eq("member_id", member.id)
        .maybeSingle(),
      db
        .from("crew_coros_connections")
        .select("coros_open_id, connected_at")
        .eq("member_id", member.id)
        .maybeSingle(),
      db
        .from("crew_official_records")
        .select("id, distance, record_seconds, race_name, race_date, proof_url")
        .eq("member_id", member.id)
        .eq("status", "active")
        .order("record_seconds", { ascending: true }),
      loadVdotGarminLogs(db, member),
      getMemberSocialState(member.id, member.id).catch(() => null),
      loadMemberBadges(db, { id: member.id, crew_id: member.crew_id, team_id: member.team_id }, today),
      member.team_id
        ? db.from("crew_teams").select("name, color").eq("id", member.team_id).maybeSingle()
        : Promise.resolve({ data: null }),
      loadShoeBoard(db, member.id),
      // /home 하단 「이번 주 훈련 스케줄」 — 크루원 홈과 같은 활성 플랜(토요일 18:00 KST 공개 게이트 적용). 없으면 null
      loadMemberAssignedPlan(db, member.id, today, { isAdmin }).catch((err) => {
        console.error("[home] assigned plan (crewless)", err instanceof Error ? err.message : err);
        return null;
      }),
      // 내가 참여 신청한 공용 마라톤 대회 — 대회 정보를 임베드해 1쿼리로
      db
        .from("crew_shared_marathon_signups")
        .select(
          "event_id, distances, created_at, event:crew_shared_marathons!crew_shared_marathon_signups_event_id_fkey(id, title, event_date, location_label, region, distances, status, detail_url, homepage_url, registration_url, notes, custom_labels, is_hidden)",
        )
        .eq("member_id", member.id)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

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
    const corosConn =
      (corosRes.data as { coros_open_id: string; connected_at: string } | null) ?? null;
    const vdot = computeVdotTrainingSummary({ garminLogs: vdotSource.logs, today });
    const vdotEzones = vdot ? vdot.zones.filter((z) => z.key === "E" || z.key === "T") : [];
    const { badges: myBadges, summary: myBadgeSummary } = badgeTask;
    const myCardStats = cardUnlockStats({
      badges: myBadges,
      monthKm: myBadgeSummary.monthKm,
      pbFull: member.pb_full,
      totalKm: myBadgeSummary.totalKm,
      totalRuns: myBadgeSummary.totalRuns,
      attendanceCount: badgeTask.community.attendanceCount,
    });
    const myCardCustomization = resolveCardCustomization(parseCardCustomization(member.card_customization), myCardStats);
    const myCardDefaultShoe = pickMyCardDefaultShoe(shoeBoard.shoes);
    const myOfficialRows = (officialRecordsRes.data as OfficialRecordRowLite[] | null) ?? [];
    let featuredPbDetail: PbDetail | null = pbDetailFor(normalizePbDetails(member.pb_details), featuredPb);
    if (!featuredPbDetail) {
      const off = myOfficialRows.find((r) => r.distance === featuredPb);
      if (off?.race_name) featuredPbDetail = { race: off.race_name, date: off.race_date ?? null, shoe: null };
    }
    const mySocial = socialRes ?? { likeCount: 0, likedByMe: false, subscriberCount: 0, subscribedByMe: false, isSelf: true };
    const teamRow = (teamRes.data as { name: string; color: string } | null) ?? null;
    // 하단 슬라이드 1번 — 이번 주(KST 오늘 포함 공개 주차) 러닝 스케줄. 플랜이 없으면 empty 안내 상태
    const homeWeekly = buildHomeWeeklySchedule({ plan: myAssignedPlan, todayKst: today, isAdmin });
    // 하단 슬라이드 2번 — 내가 참가신청한 대회 · 공식 인증 기록 (무소속은 시즌 없음)
    const homeRaces = buildHomeRaces({
      today,
      season: null,
      signups: mapSignupSources(signupsRes.data),
      officialRecords: myOfficialRows,
      maxItems: 5,
      locale,
    });

    return (
      <CrewlessHome
        memberStatus={member.join_status ?? "approved"}
        pendingCrewName={crew?.name ?? null}
        applications={myJoin.applications}
        weekly={homeWeekly}
        races={homeRaces}
        myCard={
          <MemberCard
            testIdPrefix="home-my-card"
            memberId={member.id}
            name={member.name}
            avatarUrl={member.avatar_url ?? null}
            coverPhotoUrl={member.cover_photo_url ?? null}
            bio={member.bio ?? null}
            instagramHandle={member.instagram_handle ?? null}
            roleLabel={null}
            team={teamRow}
            featuredPb={{
              label: featuredPbLabel(featuredPb),
              value: myFeaturedPbValue,
              detail: featuredPbDetail,
            }}
            monthKm={monthKm}
            todayKm={todayKm}
            todayCount={todayCount}
            garminConnected={garminConnected}
            vdot={
              vdot
                ? {
                    vdotLabel: vdot.vdotLabel,
                    level: vdot.level,
                    isFallback: vdot.isFallback,
                    zones: vdotEzones.map((z) => ({ key: z.key, fastPace: z.fastPace, slowPace: z.slowPace })),
                  }
                : null
            }
            badges={myBadges}
            cardCustomization={myCardCustomization}
            crew={null}
            defaultShoe={myCardDefaultShoe}
            social={{
              likeCount: mySocial.likeCount,
              likedByMe: mySocial.likedByMe,
              subscriberCount: mySocial.subscriberCount,
            }}
            settings={{
              recordsPublic: member.records_public !== false,
              garmin: { connected: garminConnected, connectedAt: garminConn?.connected_at ?? null },
              suunto: {
                configured: getSuuntoConfig().configured,
                connected: Boolean(suuntoConn),
                username: suuntoConn?.suunto_username ?? null,
                connectedAt: suuntoConn?.connected_at ?? null,
              },
              coros: {
                configured: getCorosConfig().configured,
                connected: Boolean(corosConn),
                connectedAt: corosConn?.connected_at ?? null,
              },
              cardStats: myCardStats,
              ddayRaces: [],
            }}
            coverUploadHref="/account#cover-photo"
            vdotHref="/pace"
          />
        }
      />
    );
  }

  const db = getDb();
  const today = todayKstDateKey();
  const monthStart = `${today.slice(0, 7)}-01`;
  const pending = (crew.approval_status ?? "approved") !== "approved";
  const isAdmin = isPlatformAdmin(member);
  const featuredPb = normalizeFeaturedPb(member.featured_pb);
  const myFeaturedPbValue = featuredPbValue(featuredPb, {
    pb5k: member.pb_5k,
    pb10k: member.pb_10k,
    pbHalf: member.pb_half,
    pbFull: member.pb_full,
  });

  const [current, teams, directory, todayLogsRes, monthLogsRes, garminRes, suuntoRes, corosRes, officialRecordsRes, vdotSource, signupsRes, socialRes, badgeTask, crewCount, shoeBoard, myAssignedPlan] = await Promise.all([
    getCurrentSeason(),
    getTeamsByCrew(crew.id),
    getCrewDirectory(),
    // 개인 마일리지 = 항상 실제 원거리(distance_km) 100% — 룰·상한·배수·최소 거리 컷 없음
    db
      .from("crew_mileage_logs")
      .select("distance_km")
      .eq("member_id", member.id)
      .eq("activity_date", today),
    db
      .from("crew_mileage_logs")
      .select("distance_km")
      .eq("member_id", member.id)
      .gte("activity_date", monthStart)
      .lte("activity_date", today),
    db
      .from("crew_garmin_connections")
      .select("garmin_user_id, connected_at")
      .eq("member_id", member.id)
      .maybeSingle(),
    // 순토·코로스 연동 상태 (MY CARD ⚙ 내 카드 설정 — 시계 연동 설정) — 테이블이 없을 수 있어 null 로 안전 처리
    db
      .from("crew_suunto_connections")
      .select("suunto_username, connected_at")
      .eq("member_id", member.id)
      .maybeSingle(),
    db
      .from("crew_coros_connections")
      .select("coros_open_id, connected_at")
      .eq("member_id", member.id)
      .maybeSingle(),
    // 내 공식 인증 기록 전체(활성) — 공식 인증 PB 카드 + 대표 PB 달성 대회 폴백에 함께 사용
    db
      .from("crew_official_records")
      .select("id, distance, record_seconds, race_name, race_date, proof_url")
      .eq("member_id", member.id)
      .eq("status", "active")
      .order("record_seconds", { ascending: true }),
    // 가민 실제 러닝 데이터 기준 VDOT — 다른 조회와 병렬로 수집 (연동 시점 제한 없음)
    loadVdotGarminLogs(db, member),
    // 내가 참여 신청한 공용 마라톤 대회 — 대회 정보를 임베드해 1쿼리로
    db
      .from("crew_shared_marathon_signups")
      .select(
        "event_id, distances, created_at, event:crew_shared_marathons!crew_shared_marathon_signups_event_id_fkey(id, title, event_date, location_label, region, distances, status, detail_url, homepage_url, registration_url, notes, custom_labels, is_hidden)",
      )
      .eq("member_id", member.id)
      .order("created_at", { ascending: false })
      .limit(30),
    // MY CARD ❤️ 좋아요 · 🔔 구독자 수
    getMemberSocialState(member.id, member.id).catch(() => null),
    // 크루원 50종 뱃지 판정 — 병렬 조회(가민·공식기록·로그·출석·게시글·팔로워·챌린지)
    loadMemberBadges(db, { id: member.id, crew_id: crew.id, team_id: member.team_id }, today),
    // 새 크루 개설 가능 여부(최대 2개) — /api/crew/create 와 같은 기준
    countMemberCrews(member.id).catch(() => session.memberships.length),
    // MY CARD 마일리지 박스 안 기본 신발 운동화 아이콘(👟) — 내 신발장 활성 신발 중 기본 신발(is_default)
    loadShoeBoard(db, member.id),
    // /home 「이번 주 훈련 스케줄」 — /my-plan 과 같은 활성 플랜(토요일 18:00 KST 공개 게이트 적용). 없으면 null
    loadMemberAssignedPlan(db, member.id, today, { isAdmin }).catch((err) => {
      console.error("[home] assigned plan", err instanceof Error ? err.message : err);
      return null;
    }),
  ]);
  const canCreateCrew = canCreateCrewNow(session, crewCount);

  // 다중 크루(최대 2개) — 가입한 크루마다 MY CREW 카드 데이터를 병렬로 불러온다 (주 크루가 먼저)
  const emptyHero = {
    coverImageUrl: null,
    regionRank: 1,
    regionCrewCount: 1,
    nationalRank: 1,
    nationalCrewCount: 1,
    monthlyAttendanceCount: 0,
    memberBadgeTotal: 0,
    nextRegularRun: null,
    todayRunnerCount: 0,
    memberAvatars: [] as { id: string; name: string; avatarUrl: string | null; avatarFrame?: string | null }[],
  };
  const crewViews = await Promise.all(
    approvedList.map(async (ms) => {
      const c = ms.crew;
      const entryDirRaw = directory.entries.find((e) => e.id === c.id) ?? null;
      // 월간 목표는 TTL 디렉터리 캐시 대신 이 요청의 최신 crews 행(monthly_target_km) 우선 — 저장 직후 홈 카드 즉시 반영
      const entryDir = entryDirRaw
        ? {
            ...entryDirRaw,
            monthlyTargetKm: resolveCrewMonthlyTargetKm(entryDirRaw.monthlyKm, c.monthly_target_km),
            monthlyTargetIsCustom: parseStoredMonthlyTargetKm(c.monthly_target_km) !== null,
          }
        : null;
      const [crewTeams, heroRes, badgeRes, approvalMembers] = await Promise.all([
        getTeamsByCrew(c.id),
        loadRoomHeroExtras(c).catch((err) => {
          console.error("[home] room hero extras", err instanceof Error ? err.message : err);
          return null;
        }),
        loadCrewBadges(db, c),
        (c.approval_status ?? "approved") !== "approved"
          ? getMembersByCrew(c.id)
          : Promise.resolve([] as CrewMemberRow[]),
      ]);
      return {
        ms,
        crew: c,
        entry: entryDir,
        teams: crewTeams,
        hero: heroRes ?? { ...emptyHero, coverImageUrl: c.cover_image_url ?? null },
        crewBadges: badgeRes.badges,
        crewBadgeStats: badgeRes.stats,
        approvalMembers,
      };
    }),
  );
  const activeView = crewViews.find((v) => v.crew.id === crew.id) ?? crewViews[0];
  const members = activeView?.approvalMembers ?? [];

  const team = teams.find((t) => t.id === member.team_id) ?? null;
  const todayLogs = (todayLogsRes.data as { distance_km: number | string }[]) ?? [];
  const todayCount = todayLogs.length;
  const todayKm = todayLogs.reduce((sum, row) => sum + Number(row.distance_km ?? 0), 0);
  const monthLogs = (monthLogsRes.data as { distance_km: number | string }[]) ?? [];
  const monthKm = monthLogs.reduce((sum, row) => sum + Number(row.distance_km ?? 0), 0);
  let featuredPbDetail: PbDetail | null = pbDetailFor(normalizePbDetails(member.pb_details), featuredPb);
  const myOfficialRows = (officialRecordsRes.data as OfficialRecordRowLite[] | null) ?? [];
  if (!featuredPbDetail) {
    const off = myOfficialRows.find((r) => r.distance === featuredPb);
    if (off?.race_name) featuredPbDetail = { race: off.race_name, date: off.race_date ?? null, shoe: null };
  }

  // 공식 인증 PB 카드 — 종목별 최고 기록(FULL → HALF → 10K → 5K 순), 1건 이상일 때만 3번째 슬라이드
  const bestOfficialByDistance = new Map<string, OfficialRecordRowLite>();
  for (const row of myOfficialRows) {
    if (!bestOfficialByDistance.has(row.distance)) bestOfficialByDistance.set(row.distance, row);
  }
  const officialPbItems: OfficialPbItem[] = OFFICIAL_DISTANCE_ORDER.filter((d) => bestOfficialByDistance.has(d)).map(
    (d) => {
      const row = bestOfficialByDistance.get(d) as OfficialRecordRowLite;
      const seconds = Number(row.record_seconds);
      return {
        id: row.id,
        distance: d,
        distanceLabel: officialDistanceLabel(d),
        timeLabel: formatRecordTime(seconds),
        paceLabel: formatPace(recordPaceSeconds(d, seconds)),
        raceName: row.race_name,
        raceDateLabel: row.race_date ? String(row.race_date).slice(0, 10).replace(/-/g, ".") : "-",
        proofUrl: row.proof_url ?? null,
      } satisfies OfficialPbItem;
    },
  );
  const garminConn = (garminRes.data as Pick<CrewGarminConnectionRow, "garmin_user_id" | "connected_at"> | null) ?? null;
  const garminConnected = Boolean(garminConn);
  const suuntoConn =
    (suuntoRes.data as { suunto_username: string; connected_at: string } | null) ?? null;
  const corosConn =
    (corosRes.data as { coros_open_id: string; connected_at: string } | null) ?? null;
  const vdot = computeVdotTrainingSummary({ garminLogs: vdotSource.logs, today });
  const vdotEzones = vdot ? vdot.zones.filter((z) => z.key === "E" || z.key === "T") : [];
  // 크루원 50종 뱃지 — MY CARD 에 획득 N / 50 + 상위 등급 대표 획득 뱃지(최대 3개) 표시
  const { badges: myBadges, summary: myBadgeSummary } = badgeTask;
  // MY CARD 꾸미기 — 저장된 설정을 해금 조건에 맞게 해석(잠긴 선택은 기본값으로 되돌림)
  const myCardStats = cardUnlockStats({
    badges: myBadges,
    monthKm: myBadgeSummary.monthKm,
    pbFull: member.pb_full,
    totalKm: myBadgeSummary.totalKm,
    totalRuns: myBadgeSummary.totalRuns,
    attendanceCount: badgeTask.community.attendanceCount,
  });
  const myCardCustomization = resolveCardCustomization(parseCardCustomization(member.card_customization), myCardStats);
  // MY CARD 표시 항목 데이터 — 대표 크루 엠블럼 · 기본 신발(마일리지 박스 안 운동화 아이콘) (없으면 숨김)
  //  · 「최근 러닝」 요약 박스·「대표 신발」 텍스트 칩은 2026-12-28 제거
  const myCardDefaultShoe = pickMyCardDefaultShoe(shoeBoard.shoes);
  // MY CARD 대표 크루 엠블럼 — 크루가 2개 이상이면 대표 크루 1개만 (⭐ 대항전 대표 → 주 크루 → 먼저 가입한 승인 크루)
  const myCardCrewMembership = pickProfileCrewMembership(approvedList);
  const myCardCrew = myCardCrewMembership
    ? {
        id: myCardCrewMembership.crew.id,
        name: myCardCrewMembership.crew.name,
        color: myCardCrewMembership.crew.color,
        avatarUrl: myCardCrewMembership.crew.avatar_url ?? null,
      }
    : null;

  const season = current?.season ?? null;
  const phase = current?.phase ?? null;
  const entry = current?.entries.find((e) => e.crew_id === crew.id) ?? null;
  const myEntry = directory.entries.find((e) => e.id === crew.id) ?? null;
  const mySeasonRank = myEntry?.seasonRank ?? null;
  const approvalCount = members.length;
  const approvalPct = Math.min(100, Math.round((approvalCount / CREW_APPROVAL_THRESHOLD) * 100));
  const inviteLink = `${resolveSiteUrl()}/login?code=${crew.invite_code}`;

  let ddayLabel = "";
  let rankLabel = "";
  if (season) {
    if (phase === "scheduled") {
      ddayLabel = formatMessage(hm.ddayStarts, { days: Math.max(0, diffDateKeys(today, season.start_date)) });
      rankLabel = entry ? hm.seasonScheduled : hm.seasonNotJoined;
    } else if (phase === "active") {
      const left = diffDateKeys(today, season.end_date);
      ddayLabel = left <= 0 ? "D-DAY" : `D-${left}`;
      if (mySeasonRank) {
        rankLabel = formatMessage(hm.seasonRank, { rank: mySeasonRank, total: directory.seasonCrewCount });
      } else {
        rankLabel = entry ? hm.seasonActive : hm.seasonNotJoined;
      }
    } else {
      ddayLabel = hm.seasonEnded;
      rankLabel = mySeasonRank ? formatMessage(hm.seasonFinal, { rank: mySeasonRank }) : entry ? hm.seasonCompleted : hm.seasonNotJoined;
    }
  }

  const hasAccount = Boolean(member.username && member.password_hash);
  const roleLabel = member.crew_role === "owner" ? hm.roleOwner : member.crew_role === "manager" ? hm.roleManager : null;

  // 최근 참가 대회 · 시즌 목록 바 (크루대항전 / 메이저 / 일반 색상 구분 + 상세 모달)
  const signupSources: HomeRaceSignupSource[] = mapSignupSources(signupsRes.data);
  const homeRaces = buildHomeRaces({
    today,
    season: season
      ? {
          id: season.id,
          name: season.name,
          startDate: season.start_date,
          endDate: season.end_date,
          phase: phase ?? "ended",
          ddayLabel,
          rankLabel,
          seasonCrewCount: directory.seasonCrewCount,
          mySeasonRank,
        }
      : null,
    signups: signupSources,
    officialRecords: myOfficialRows,
    maxItems: 5,
    locale,
  });
  // /home 슬라이드 1번 — 이번 주(KST 오늘 포함 공개 주차) 러닝 스케줄. 플랜이 없으면 empty 안내 상태
  const homeWeekly = buildHomeWeeklySchedule({ plan: myAssignedPlan, todayKst: today, isAdmin });
  const mySocial = socialRes ?? { likeCount: 0, likedByMe: false, subscriberCount: 0, subscribedByMe: false, isSelf: true };
  // MY CARD D-Day 빠른 선택용 — 내가 참여 신청한 다가오는 대회 (제목·날짜, 오늘 이후 가까운 순)
  const ddayRaceOptions = signupSources
    .map((r) => {
      const ev = r.event;
      const title = String(ev?.title ?? "").trim();
      const dateKey = String(ev?.event_date ?? "").slice(0, 10);
      return title && /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? { title, dateKey } : null;
    })
    .filter((r): r is { title: string; dateKey: string } => Boolean(r && r.dateKey >= today))
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.title.localeCompare(b.title, "ko"))
    .slice(0, 8);

  // MY CARD 배경·뒷면 카드 배경 사진 — 프로필 원(avatar_url)과 별개. 없으면 아바타를 배경/뒷면에 절대 쓰지 않는다
  const myCardCoverUrl = member.cover_photo_url ?? null;

  return (
    <div className="space-y-5">
      {sp.welcome === "1" && !pending && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12.5px] leading-relaxed text-emerald-800">
          {hm.welcomeBefore}
          <b>{crew.name}</b>
          {hm.welcomeAfter}
        </div>
      )}
      {sp.approved === "1" && !pending && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12.5px] leading-relaxed font-semibold text-emerald-800">
          {hm.approvedBefore}
          <b>{crew.name}</b>
          {hm.approvedAfter}
        </div>
      )}

      {/* 개설 승인 대기 — 코드로 10명이 모이면 자동 승인 */}
      {pending && (
        <section
          id="approval-status"
          className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-sky-50 p-5 shadow-soft sm:p-6"
        >
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-800">{hm.pendingBadge}</span>
            <span className="rounded-full bg-white px-2.5 py-1 text-slate-700">
              {formatMessage(hm.pendingCount, { count: approvalCount, threshold: CREW_APPROVAL_THRESHOLD })}
            </span>
          </div>
          <h2 className="mt-3 text-lg leading-snug font-extrabold tracking-tight text-slate-900 sm:text-xl">
            {formatMessage(hm.pendingTitle, { count: approvalCount, threshold: CREW_APPROVAL_THRESHOLD })}
          </h2>
          <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-amber-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all"
              style={{ width: `${approvalPct}%` }}
            />
          </div>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
              <div className="text-[10px] font-bold text-blue-600">{hm.inviteLabel}</div>
              <div className="mt-1.5">
                <CrewCodeReveal
                  code={crew.invite_code}
                  inviteLink={inviteLink}
                  testIdPrefix="home-pending-code"
                  buttonClassName="btn-primary !px-3.5 !py-2 !text-[12.5px]"
                />
              </div>
            </div>
          </div>
          <div className="mt-4 rounded-xl border border-sky-100 bg-white p-3.5">
            <div className="text-[11px] font-bold text-slate-500">{formatMessage(hm.pendingList, { count: approvalCount })}</div>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {members.map((m) => (
                <li
                  key={m.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-sky-100 bg-sky-50 px-2.5 py-1 text-[12px] font-bold text-slate-800"
                >
                  {m.name}
                  {m.crew_role === "owner" && (
                    <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">{hm.ownerBadge}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-3 text-[11.5px] leading-relaxed text-slate-500">
            {formatMessage(hm.pendingNote, { threshold: CREW_APPROVAL_THRESHOLD })}
          </p>
        </section>
      )}

      {/* 상단 — 듀얼 카드: 데스크톱 왼쪽 MY CARD · 오른쪽 MY CREW / 모바일 좌우 스와이프 캐러셀(첫 카드 = MY CARD) */}
      <HomeDualCarousel
        officialPbCard={
          officialPbItems.length > 0 ? (
            <OfficialPbCard
              hero={officialPbItems[0]}
              others={officialPbItems.slice(1)}
              memberName={member.name}
              crewName={crew.name}
            />
          ) : null
        }
        crewCards={crewViews.map((v, idx) => ({
          id: v.crew.id,
          name: v.crew.name,
          node: (
            <HomeCrewCard
              view={{ membership: v.ms, crew: v.crew, entry: v.entry, teams: v.teams, hero: v.hero, crewBadges: v.crewBadges, crewBadgeStats: v.crewBadgeStats }}
              index={idx}
              total={crewViews.length}
              locale={locale}
            />
          ),
        }))}
        myCard={
        <MemberCard
          testIdPrefix="home-my-card"
          memberId={member.id}
          name={member.name}
          avatarUrl={member.avatar_url ?? null}
          coverPhotoUrl={myCardCoverUrl}
          bio={member.bio ?? null}
          instagramHandle={member.instagram_handle ?? null}
          roleLabel={roleLabel}
          team={team ? { name: team.name, color: team.color } : null}
          featuredPb={{
            label: featuredPbLabel(featuredPb),
            value: myFeaturedPbValue,
            detail: featuredPbDetail,
          }}
          monthKm={monthKm}
          todayKm={todayKm}
          todayCount={todayCount}
          garminConnected={garminConnected}
          vdot={
            vdot
              ? {
                  vdotLabel: vdot.vdotLabel,
                  level: vdot.level,
                  isFallback: vdot.isFallback,
                  zones: vdotEzones.map((z) => ({ key: z.key, fastPace: z.fastPace, slowPace: z.slowPace })),
                }
              : null
          }
          badges={myBadges}
          cardCustomization={myCardCustomization}
          crew={myCardCrew}
          defaultShoe={myCardDefaultShoe}
          social={{
            likeCount: mySocial.likeCount,
            likedByMe: mySocial.likedByMe,
            subscriberCount: mySocial.subscriberCount,
          }}
          settings={{
            recordsPublic: member.records_public !== false,
            garmin: { connected: garminConnected, connectedAt: garminConn?.connected_at ?? null },
            suunto: {
              configured: getSuuntoConfig().configured,
              connected: Boolean(suuntoConn),
              username: suuntoConn?.suunto_username ?? null,
              connectedAt: suuntoConn?.connected_at ?? null,
            },
            coros: {
              configured: getCorosConfig().configured,
              connected: Boolean(corosConn),
              connectedAt: corosConn?.connected_at ?? null,
            },
            cardStats: myCardStats,
            ddayRaces: ddayRaceOptions,
          }}
          coverUploadHref="/account#cover-photo"
          vdotHref="/pace"
        />
        }
      />

      {canCreateCrew && !pending ? (
        <div className="flex items-center justify-end gap-2 px-1" data-testid="home-create-crew-row">
          <span className="text-[11.5px] font-semibold text-slate-500">{hm.createRowHint}</span>
          <Link
            href="/crew?create=1"
            data-testid="home-create-crew-link"
            className="text-[12.5px] font-semibold text-blue-600 hover:text-blue-700 hover:underline"
          >
            {hm.createRowLink}
          </Link>
        </div>
      ) : null}

      {!hasAccount && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-[12px] text-slate-700">
          {hm.accountSetup}{" "}
          <Link href="/account#account" className="font-bold text-blue-700 hover:underline">
            {hm.accountSetupLink}
          </Link>
        </div>
      )}

      {/* 중단 — 좌우 스와이프 슬라이드 2장: ① 이번 주 훈련 스케줄(기본) ↔ ② 크루대항전 · 최근 참가 대회 · 시즌 */}
      {pending ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-sky-100 bg-white px-4 py-3.5 text-[13px] font-bold text-slate-700">
          {hm.pendingRaceBar}
          <span className="shrink-0 text-[12px] font-semibold text-slate-400">{hm.pendingRaceBarHint}</span>
        </div>
      ) : (
        <HomeScheduleRaceSlider weekly={homeWeekly} races={homeRaces} />
      )}

    </div>
  );
}
