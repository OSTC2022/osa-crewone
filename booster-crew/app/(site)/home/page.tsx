import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CrewCodeReveal } from "@/components/crew-code-reveal";
import { CrewlessHome } from "@/components/crewless-home";
import { HomeCrewCard } from "@/components/home-crew-card";
import { HomeDualCarousel } from "@/components/home-dual-carousel";
import { HomeRaceList } from "@/components/home-race-list";
import { MemberCard } from "@/components/member-card";
import { OfficialPbCard, type OfficialPbItem } from "@/components/official-pb-card";
import { cardUnlockStats, parseCardCustomization, resolveCardCustomization } from "@/lib/card-custom";
import { loadMemberBadges } from "@/lib/badges-server";
import { loadCrewBadges } from "@/lib/crew-badges-server";
import { loadShoeBoard } from "@/lib/member-shoes-server";
import { buildMyCardRecentRun, pickMyCardShoeName } from "@/lib/my-card-items";
import { approvedMemberships, canCreateCrewNow, getSession, isApprovedMember } from "@/lib/auth";
import { countMemberCrews } from "@/lib/crew-memberships";
import { pickProfileCrewMembership } from "@/lib/member-profile-crew";
import { getCrewDirectory } from "@/lib/crew-directory";
import { parseStoredMonthlyTargetKm, resolveCrewMonthlyTargetKm } from "@/lib/crew-monthly-target";
import { getCurrentSeason, getMembersByCrew, getTeamsByCrew } from "@/lib/data";
import { getMyJoinApplications } from "@/lib/join-requests";
import { buildHomeRaces, type HomeRaceSignupSource } from "@/lib/home-races";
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
import type { CrewGarminConnectionRow, CrewMemberRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "홈" };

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

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string; approved?: string }>;
}) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login?next=/home");
  const { member, crew } = session;
  const approvedList = approvedMemberships(session);

  if (!crew || !isApprovedMember(member) || approvedList.length === 0) {
    // 가입 신청 현황 · 크루 디렉터리를 병렬 조회 (오늘의 훈련은 상단 헤더 아이콘으로 이동 — 큰 카드 제거)
    const [myJoin, directory] = await Promise.all([
      getMyJoinApplications(member, crew),
      getCrewDirectory(),
    ]);
    return (
      <CrewlessHome
        memberName={member.name}
        memberStatus={member.join_status ?? "approved"}
        pendingCrewName={crew?.name ?? null}
        applications={myJoin.applications}
        directory={directory}
      />
    );
  }

  const db = getDb();
  const today = todayKstDateKey();
  const monthStart = `${today.slice(0, 7)}-01`;
  const pending = (crew.approval_status ?? "approved") !== "approved";
  const featuredPb = normalizeFeaturedPb(member.featured_pb);
  const myFeaturedPbValue = featuredPbValue(featuredPb, {
    pb5k: member.pb_5k,
    pb10k: member.pb_10k,
    pbHalf: member.pb_half,
    pbFull: member.pb_full,
  });

  const [current, teams, directory, todayLogsRes, monthLogsRes, garminRes, suuntoRes, corosRes, officialRecordsRes, vdotSource, signupsRes, socialRes, badgeTask, crewCount, latestLogRes, shoeBoard] = await Promise.all([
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
    // MY CARD 표시 항목 — 「최근 러닝」 요약용 최신 기록 1건 (activity_date desc · created_at desc)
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
    if (off?.race_name) featuredPbDetail = { race: off.race_name, date: off.race_date ?? null };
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
  // MY CARD 표시 항목 데이터 — 최근 러닝 요약 · 대표 크루 엠블럼 · 대표 신발 (없으면 카드에서 숨김)
  const myCardRecentRun = buildMyCardRecentRun(
    (latestLogRes.data as { activity_date?: string | null; distance_km?: number | string | null; duration_seconds?: number | string | null } | null) ?? null,
  );
  const myCardDefaultShoeName = pickMyCardShoeName(shoeBoard.shoes);
  // MY CARD 대표 크루 엠블럼 — 크루가 2개 이상이면 대표 크루 1개만 (⭐ 대항전 대표 → 주 크루 → 먼저 가입한 승인 크루)
  const myCardCrewMembership = pickProfileCrewMembership(approvedList);
  const myCardCrew = myCardCrewMembership
    ? {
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
      ddayLabel = `시작 D-${Math.max(0, diffDateKeys(today, season.start_date))}`;
      rankLabel = entry ? "우리 크루 참전 예정" : "이번 시즌 미참전";
    } else if (phase === "active") {
      const left = diffDateKeys(today, season.end_date);
      ddayLabel = left <= 0 ? "D-DAY" : `D-${left}`;
      if (mySeasonRank) {
        rankLabel = `우리 크루 ${mySeasonRank}위 / ${directory.seasonCrewCount}개 크루`;
      } else {
        rankLabel = entry ? "우리 크루 참전 중" : "이번 시즌 미참전";
      }
    } else {
      ddayLabel = "종료";
      rankLabel = mySeasonRank ? `최종 ${mySeasonRank}위` : entry ? "참전 완료" : "이번 시즌 미참전";
    }
  }

  const hasAccount = Boolean(member.username && member.password_hash);
  const roleLabel = member.crew_role === "owner" ? "크루장" : member.crew_role === "manager" ? "운영진" : null;

  // 최근 참가 대회 · 시즌 목록 바 (크루대항전 / 메이저 / 일반 색상 구분 + 상세 모달)
  type RawSignupRow = {
    event_id: string;
    distances: string[] | null;
    event: HomeRaceSignupSource["event"] | HomeRaceSignupSource["event"][] | null;
  };
  const signupSources: HomeRaceSignupSource[] = ((signupsRes.data as RawSignupRow[] | null) ?? []).map((r) => ({
    eventId: r.event_id,
    distances: r.distances ?? null,
    event: Array.isArray(r.event) ? (r.event[0] ?? null) : (r.event ?? null),
  }));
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
  });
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
          🎉 환영합니다! <b>{crew.name}</b> 크루가 개설되었습니다. 크루 코드는 아래 내 크루 카드와 크루방에서 확인할 수
          있어요.
        </div>
      )}
      {sp.approved === "1" && !pending && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12.5px] leading-relaxed font-semibold text-emerald-800">
          🎉 <b>{crew.name}</b> 크루가 정식 승인되었습니다! 이제 광장·대항전·다른 크루 둘러보기에 노출됩니다.
        </div>
      )}

      {/* 개설 승인 대기 — 코드로 10명이 모이면 자동 승인 */}
      {pending && (
        <section
          id="approval-status"
          className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-sky-50 p-5 shadow-soft sm:p-6"
        >
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-800">⏳ 개설 승인 대기 중</span>
            <span className="rounded-full bg-white px-2.5 py-1 text-slate-700">
              현재 {approvalCount} / {CREW_APPROVAL_THRESHOLD}명
            </span>
          </div>
          <h2 className="mt-3 text-lg leading-snug font-extrabold tracking-tight text-slate-900 sm:text-xl">
            크루 개설 승인 대기 중 (현재 {approvalCount} / {CREW_APPROVAL_THRESHOLD}명) — 크루 코드로{" "}
            {CREW_APPROVAL_THRESHOLD}명이 모이면 자동으로 정식 승인됩니다!
          </h2>
          <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-amber-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all"
              style={{ width: `${approvalPct}%` }}
            />
          </div>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
              <div className="text-[10px] font-bold text-blue-600">크루 초대 (크루 코드·링크는 버튼을 눌러 복사)</div>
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
            <div className="text-[11px] font-bold text-slate-500">현재 합류 대기자 명단 ({approvalCount}명)</div>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {members.map((m) => (
                <li
                  key={m.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-sky-100 bg-sky-50 px-2.5 py-1 text-[12px] font-bold text-slate-800"
                >
                  {m.name}
                  {m.crew_role === "owner" && (
                    <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">크루장</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-3 text-[11.5px] leading-relaxed text-slate-500">
            승인 전까지는 다른 크루 둘러보기 · 광장 크루 탐색 · 대항전 랭킹 · 대항전 참전에 노출되지 않습니다. 크루
            코드로 {CREW_APPROVAL_THRESHOLD}명이 모이면 자동으로 정식 승인됩니다.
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
          recordsPublic={member.records_public !== false}
          recentRun={myCardRecentRun}
          crew={myCardCrew}
          defaultShoeName={myCardDefaultShoeName}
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
          <span className="text-[11.5px] font-semibold text-slate-500">새 크루를 직접 만들고 싶다면</span>
          <Link
            href="/crew?create=1"
            data-testid="home-create-crew-link"
            className="text-[12.5px] font-semibold text-blue-600 hover:text-blue-700 hover:underline"
          >
            + 크루 생성
          </Link>
        </div>
      ) : null}

      {!hasAccount && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-[12px] text-slate-700">
          아직 아이디·비밀번호를 등록하지 않았어요.{" "}
          <Link href="/account#account" className="font-bold text-blue-700 hover:underline">
            계정 설정에서 등록하기 →
          </Link>
        </div>
      )}

      {/* 중단 — 크루대항전 · 최근 참가 대회 · 시즌 목록 바 (색상 3분류 + 탭하면 상세 모달) */}
      {pending ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-sky-100 bg-white px-4 py-3.5 text-[13px] font-bold text-slate-700">
          크루 개설 승인이 완료되면 대항전에 참전할 수 있어요
          <span className="shrink-0 text-[12px] font-semibold text-slate-400">승인 후 참전 가능</span>
        </div>
      ) : (
        <HomeRaceList items={homeRaces} />
      )}

    </div>
  );
}
