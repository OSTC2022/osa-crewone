import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import {
  getSession,
  isCrewAdmin,
  isPendingCrewMember,
  isPlatformAdmin,
  platformAdminViewerForCrew,
  sessionMemberForCrew,
} from "@/lib/auth";
import { CrewMileagePanel, type CrewMileageMemberItem } from "@/components/crew-mileage-panel";
import { AttendanceRankingCard, MileageRankingCard } from "@/components/crew-ranking-cards";
import { RankingCarousel } from "@/components/ranking-carousel";
import { RankingPrizeRow } from "@/components/ranking-prize-box";
import { ShoeCloset } from "@/components/shoe-closet";
import { loadShoeBoard } from "@/lib/member-shoes-server";
import { BoardViewSwitch } from "@/components/board-view-mode";
import { CrewMembersPanel, type RoomMemberItem } from "@/components/crew-members-panel";
import { HChipStrip } from "@/components/h-scroll-chips";
import { RoomBoardList } from "@/components/room-board-list";
import { RoomUnifiedHeader } from "@/components/room-unified-header";
import { ShareLinkButton } from "@/components/share-link-button";
import { buildBoardShareUrl } from "@/lib/share-links";
import { SITE_URL } from "@/lib/site-brand";
import { loadCrewBadges } from "@/lib/crew-badges-server";
import { getCrewDirectory, type CrewDirectoryEntry } from "@/lib/crew-directory";
import { parseCrewCardCustomization } from "@/lib/crew-card-custom";
import { parseStoredMonthlyTargetKm, resolveCrewMonthlyTargetKm } from "@/lib/crew-monthly-target";
import { parseCardCustomization } from "@/lib/card-custom";
import { getMembersByCrew } from "@/lib/data";
import { getPendingJoinRequestCount, getPendingJoinRequests } from "@/lib/join-requests";
import { isDateKey, todayKstDateKey } from "@/lib/kst";
import { getCrewRoomPosts } from "@/lib/room-data";
import { loadRoomHeroExtras } from "@/lib/room-hero";
import { ROOM_CATEGORIES, isRoomCategory } from "@/lib/room";
import { aggregateCrewAttendance, rankAttendanceMembers, sortMileageRanking, type CrewRankingMember } from "@/lib/crew-ranking";
import { loadCrewRouletteConfig } from "@/lib/crew-roulette-server";
import { loadCrewRankingPrizes } from "@/lib/ranking-prizes-server";
import { isRoomTabKey, normalizeRoomTabOrder, type RoomTabKey } from "@/lib/room-tabs";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "크루방" };

function isMonthKey(value: string | undefined): value is string {
  return Boolean(value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value));
}

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthRange(monthKey: string): { start: string; end: string } {
  const [y, m] = monthKey.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${monthKey}-01`, end: `${monthKey}-${String(lastDay).padStart(2, "0")}` };
}

function monthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return `${y}년 ${m}월`;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * TTL 디렉터리 캐시 대신 이 요청의 최신 crews 행으로 카드 꾸미기·월간 목표를 덮어쓴다.
 *  · 목표 저장 직후 다른 함수 인스턴스가 10초 캐시를 들고 있어도 카드 게이지·목표가 바로 최신으로 보인다.
 */
function withFreshCrewOverrides(
  entry: CrewDirectoryEntry | null,
  crew: CrewRow,
  monthlyKmOverride?: number,
): CrewDirectoryEntry | null {
  if (!entry) return null;
  const monthlyKm = monthlyKmOverride ?? entry.monthlyKm;
  return {
    ...entry,
    cardCustomization: parseCrewCardCustomization(crew.card_customization),
    monthlyKm,
    monthlyTargetKm: resolveCrewMonthlyTargetKm(monthlyKm, crew.monthly_target_km),
    monthlyTargetIsCustom: parseStoredMonthlyTargetKm(crew.monthly_target_km) !== null,
  };
}

export default async function CrewRoomPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ category?: string; q?: string; welcome?: string; tab?: string; month?: string; mode?: string; att?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const db = getDb();
  // 크루 정보와 로그인 세션을 병렬로 조회
  const [{ data: crewData }, session] = await Promise.all([
    db.from("crews").select("*").eq("id", id).maybeSingle(),
    getSession(),
  ]);
  if (!crewData) notFound();
  const crew = crewData as CrewRow;

  const category = isRoomCategory(sp.category) ? sp.category : null;
  const q = (sp.q ?? "").trim();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/crews/${crew.id}/room`)}`);
  if (isPendingCrewMember(session) && session.crew?.id === crew.id) redirect("/home");
  // 다중 크루 — 이 크루에서의 소속(crew_memberships) 기준으로 판정·역할을 적용한다
  const viewerScoped = sessionMemberForCrew(session, crew.id);
  const crewMembership = viewerScoped?.membership ?? null;
  const approvedScoped = viewerScoped && (viewerScoped.membership.joinStatus ?? "approved") === "approved" ? viewerScoped : null;
  // 플랫폼 총관리자는 소속이 아닌 크루방도 연다 (crew_role 'member' + platform_role 'admin' 유지)
  const adminViewer = approvedScoped ? null : platformAdminViewerForCrew(session, crew.id);
  const viewerMember = approvedScoped?.member ?? adminViewer ?? session.member;
  const isMember = Boolean(approvedScoped || adminViewer);
  const isPendingApplicant = Boolean(
    !approvedScoped && !adminViewer && crewMembership && (crewMembership.joinStatus ?? "approved") !== "approved",
  );

  if (isPendingApplicant && session) {
    const pendingStatus = crewMembership?.joinStatus === "rejected" ? "거절" : "승인 대기";
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center" data-testid="crew-pending-notice">
        <h1 className="text-lg font-extrabold text-slate-900">⏳ {crew.name} 가입 {pendingStatus} 중입니다</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          {pendingStatus === "승인 대기"
            ? "크루장 또는 운영진이 가입을 승인하면 크루방·주간 훈련표·대회 일정을 이용할 수 있어요. 승인되면 바로 들어올 수 있습니다."
            : "이번 크루 가입이 거절되었어요. 다른 크루 코드로 새로 가입 신청해 보세요."}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link href="/home" className="btn-primary">
            내 가입 신청 현황 보기
          </Link>
          <Link href="/lounge" className="btn-ghost">
            🏟️ 전체 광장 가기 →
          </Link>
        </div>
      </div>
    );
  }

  if (!isMember) {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">🔒 크루원 전용 공간입니다</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          <b className="text-slate-800">{crew.name}</b> 크루방은 이 크루의 크루원만 볼 수 있습니다.
          {session
            ? " 크루 코드로 이 크루에 합류하면 공지·정기런·훈련인증 글을 보고 참석할 수 있어요."
            : " 로그인 후 크루원만 이용할 수 있어요."}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {session ? (
            <Link href={`/crews/${crew.id}`} className="btn-ghost">
              크루 페이지로
            </Link>
          ) : (
            <Link href={`/login?next=${encodeURIComponent(`/crews/${crew.id}/room`)}`} className="btn-primary">
              로그인 / 크루 합류
            </Link>
          )}
          <Link href="/lounge" className="btn-ghost">
            🏟️ 전체 광장 가기 →
          </Link>
        </div>
      </div>
    );
  }

  const canManage = isMember && (isCrewAdmin(viewerMember) || isPlatformAdmin(viewerMember));
  const tabOrder = normalizeRoomTabOrder(crew.room_tab_order);
  // 쿼리스트링 tab 이 없으면 운영진이 저장한 순서의 맨 앞 탭이 기본 진입 화면
  const activeTab: RoomTabKey = isRoomTabKey(sp.tab) ? sp.tab : tabOrder[0];
  if (activeTab === "training") redirect(`/crews/${crew.id}/training`);
  if (activeTab === "marathon") redirect(`/crews/${crew.id}/marathon`);
  if (activeTab === "calendar") redirect(`/crews/${crew.id}/calendar`);
  if (activeTab === "votes") redirect(`/crews/${crew.id}/votes`);
  if (activeTab === "challenge") redirect(`/crews/${crew.id}/challenge`);

  const base = `/crews/${crew.id}/room`;
  // 옛 출석체크 탭 링크(?tab=attendance)는 멤버 탭으로 — 출석 관리는 멤버 목록의 출석 토글이 메인 동선
  if (sp.tab === "attendance") redirect(`${base}?tab=members`);
  const viewerId = viewerMember.id;
  const currentMonthKey = todayKstDateKey().slice(0, 7);
  const viewerRole = viewerMember.crew_role ?? "member";
  const canAssignRoles = viewerRole === "owner" || viewerMember.platform_role === "admin";

  /* ─────────────────────────── 월간 마일리지 랭킹 탭 ─────────────────────────── */
  if (activeTab === "ranking") {
    const monthKey = isMonthKey(sp.month) ? sp.month : currentMonthKey;
    const { start: monthStart, end: monthEnd } = monthRange(monthKey);
    const prevMonth = shiftMonth(monthKey, -1);
    const nextMonth = shiftMonth(monthKey, 1);
    // 단순 크루 마일리지 — 기록의 member_id 가 이 크루 승인 크루원이면 반영(2개 크루 가입 시 양쪽 크루방 모두에 반영).
    //  · crew_mileage_logs 는 대항전 메인 크루 1곳에만 저장되지만, 단순 랭킹은 크루원 기준으로 집계한다.
    const membersList = await getMembersByCrew(crew.id);
    const memberIds = membersList.map((m) => m.id);
    const [directory, logsRes, attendanceRes, connsRes, hero, crewBadgeTask, rankingPrizes, rouletteConfig] = await Promise.all([
      getCrewDirectory(),
      memberIds.length > 0
        ? db
            .from("crew_mileage_logs")
            .select("member_id, distance_km, activity_date")
            .in("member_id", memberIds)
            .gte("activity_date", monthStart)
            .lte("activity_date", monthEnd)
        : Promise.resolve({ data: [] as { member_id: string; distance_km: number | string; activity_date: string }[], error: null }),
      // 출석 랭킹 — 이 크루(crew_id)의 이번 달 attended 기록만 (아래 aggregateCrewAttendance 에서 크루원·기간 필터를 한 번 더 확인)
      db
        .from("crew_attendance_records")
        .select("crew_id, member_id, status, attended_date")
        .eq("crew_id", crew.id)
        .eq("status", "attended")
        .gte("attended_date", monthStart)
        .lte("attended_date", monthEnd),
      // 가민 연동 표시는 대표 크루(crew_id)가 아니라 이 크루 소속 크루원(member_id) 기준 — 2개 크루 소속 회원도 정상 표시
      memberIds.length > 0
        ? db.from("crew_garmin_connections").select("member_id").in("member_id", memberIds)
        : Promise.resolve({ data: [] as { member_id: string }[], error: null }),
      loadRoomHeroExtras(crew),
      loadCrewBadges(db, crew),
      // 🎁 이달의 마일리지 상품 · 출석 상품 — 크루별 독립 저장(crew_site_settings), 실패해도 빈 상품으로 안전 동작
      loadCrewRankingPrizes(crew.id),
      // ⚙ 룰렛 추첨 사용 여부(종목별) — 상단 상품 바의 🎡 룰렛 / 🏆 1등 지급 칩 문구에 사용
      loadCrewRouletteConfig(crew.id),
    ]);
    if (logsRes.error) console.error("[room-ranking] logs", logsRes.error.message);
    if (attendanceRes.error) console.error("[room-ranking] attendance", attendanceRes.error.message);

    const kmByMember = new Map<string, number>();
    const runsByMember = new Map<string, number>();
    for (const log of (logsRes.data as { member_id: string; distance_km: number | string }[] | null) ?? []) {
      const km = Number(log.distance_km ?? 0);
      kmByMember.set(log.member_id, (kmByMember.get(log.member_id) ?? 0) + km);
      runsByMember.set(log.member_id, (runsByMember.get(log.member_id) ?? 0) + 1);
    }
    // 출석 랭킹 집계 — 이 크루(crew_id) · 승인 크루원 · 기간 내 · attended 만 (타 크루 기록 절대 제외)
    const attendanceByMember = aggregateCrewAttendance(
      (attendanceRes.data as { crew_id?: string | null; member_id: string; status?: string | null; attended_date?: string | null }[] | null) ?? [],
      { crewId: crew.id, memberIds, start: monthStart, end: monthEnd },
    );
    const garminIds = new Set(((connsRes.data as { member_id: string }[] | null) ?? []).map((c) => c.member_id));
    const crewEntryRaw = directory.entries.find((e) => e.id === crew.id) ?? null;
    // ⚙ 카드 꾸미기·크루원 공개 범위·월간 목표는 TTL 디렉터리 캐시 대신 이 요청의 최신 crews 행 값으로 덮어써 저장 직후 즉시 반영
    const crewEntry = withFreshCrewOverrides(crewEntryRaw, crew);

    const rankingMembers: CrewRankingMember[] = membersList.map((m) => ({
      id: m.id,
      name: m.name,
      avatarUrl: m.avatar_url ?? null,
      avatarFrame: parseCardCustomization(m.card_customization).avatarFrame ?? null,
      crewRole: m.crew_role ?? "member",
      monthlyKm: round1(kmByMember.get(m.id) ?? 0),
      runCount: runsByMember.get(m.id) ?? 0,
      attendanceCount: attendanceByMember.get(m.id) ?? 0,
      garminConnected: garminIds.has(m.id),
    }));
    // 카드 1 — 마일리지 랭킹 (월간 km ↓ · 달린 횟수 ↓ · 출석 ↓ · 이름 가나다)
    const ranked = sortMileageRanking(rankingMembers);
    // 카드 2 — 출석 랭킹 (출석 1회 이상 · 출석 횟수 ↓ · 동점자는 공동 순위)
    const attendanceRanking = rankAttendanceMembers(rankingMembers);
    // 🎁 상품 입력·수정 — 크루장·운영진, 그리고 플랫폼 총관리자 (API 와 같은 기준)
    const canEditRankingPrize = canManage || isPlatformAdmin(viewerMember);

    return (
      <div className="space-y-5">
        {crewEntry ? (
          <RoomUnifiedHeader
            entry={crewEntry}
            crew={{
              id: crew.id,
              name: crew.name,
              invite_code: crew.invite_code,
              approval_status: crew.approval_status,
            }}
            windowDays={directory.windowDays}
            pending={(crew.approval_status ?? "approved") !== "approved"}
            hero={hero}
            crewBadges={crewBadgeTask.badges}
            crewBadgeStats={crewBadgeTask.stats}
            canManage={canManage}
            isCompetitionCrew={crewMembership?.isCompetitionCrew ?? false}
          />
        ) : null}

        {/* 초컴팩트 3줄 헤더 — ① 제목+월 선택 ② 마일리지↔출석 50:50 탭 ③ 🎁 이번 달 상품·🎡 룰렛 바 → 포디움이 바로 보인다 */}
        <section className="panel relative overflow-hidden p-3 sm:p-4" data-testid="crew-monthly-ranking">
          <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-blue-100/70 blur-3xl" />
          <div className="relative flex items-center justify-between gap-2">
            <h2 className="min-w-0 truncate text-[15px] leading-tight font-extrabold tracking-tight text-slate-900 sm:text-[17px]">
              🏅 크루방 월간 랭킹
            </h2>
            <div className="flex shrink-0 items-center gap-1" data-testid="ranking-month-picker">
              <Link
                href={`${base}?tab=ranking&month=${prevMonth}`}
                data-testid="ranking-month-prev"
                aria-label="이전 달"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-sky-100 bg-white text-[11px] font-extrabold text-slate-600 hover:border-sky-300 hover:text-blue-700"
              >
                ◀
              </Link>
              <span
                data-testid="ranking-month-label"
                className="inline-flex h-7 min-w-[88px] items-center justify-center rounded-lg border border-sky-100 bg-sky-50 px-2 text-[11.5px] font-extrabold tabular-nums text-slate-800"
              >
                {monthLabel(monthKey)}
              </span>
              {nextMonth <= currentMonthKey ? (
                <Link
                  href={`${base}?tab=ranking&month=${nextMonth}`}
                  data-testid="ranking-month-next"
                  aria-label="다음 달"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-sky-100 bg-white text-[11px] font-extrabold text-slate-600 hover:border-sky-300 hover:text-blue-700"
                >
                  ▶
                </Link>
              ) : (
                <span
                  aria-hidden="true"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-sky-50 bg-slate-50 text-[11px] font-extrabold text-slate-300"
                >
                  ▶
                </span>
              )}
            </div>
          </div>

          {/* 카드형 슬라이드 — 탭 아래 활성 슬라이드의 🎁 상품 바(상품 입력/수정 · 🎡 룰렛 칩) → 카드는 포디움부터 시작 */}
          <div className="relative">
            <RankingCarousel
              slides={[
                {
                  id: "mileage",
                  label: "마일리지 랭킹",
                  icon: "🏅",
                  bar: (
                    <RankingPrizeRow
                      crewId={crew.id}
                      kind="mileage"
                      text={rankingPrizes.mileage}
                      canManage={canEditRankingPrize}
                      rouletteHref={`/crews/${crew.id}/roulette?mode=month&period=${monthKey}&kind=mileage`}
                      rouletteEnabled={rouletteConfig.rouletteEnabled.mileage}
                    />
                  ),
                  node: <MileageRankingCard viewerId={viewerId} members={ranked} />,
                },
                {
                  id: "attendance",
                  label: "출석 랭킹",
                  icon: "✅",
                  bar: (
                    <RankingPrizeRow
                      crewId={crew.id}
                      kind="attendance"
                      text={rankingPrizes.attendance}
                      canManage={canEditRankingPrize}
                      rouletteHref={`/crews/${crew.id}/roulette?mode=month&period=${monthKey}&kind=attendance`}
                      rouletteEnabled={rouletteConfig.rouletteEnabled.attendance}
                    />
                  ),
                  node: <AttendanceRankingCard viewerId={viewerId} entries={attendanceRanking} />,
                },
              ]}
            />
          </div>
        </section>
      </div>
    );
  }

  /* ─────────────────────────────── 마일리지 탭 ─────────────────────────────── */
  if (activeTab === "mileage") {
    const monthKey = isMonthKey(sp.month) ? sp.month : currentMonthKey;
    const { start: monthStart, end: monthEnd } = monthRange(monthKey);
    const prevMonth = shiftMonth(monthKey, -1);
    const nextMonth = shiftMonth(monthKey, 1);
    // 실제 개인 마일리지(crew_mileage_logs.distance_km 100%) — 이 크루 승인 크루원 기록을 크루원 기준으로 합산
    const membersList = await getMembersByCrew(crew.id);
    const memberIds = membersList.map((m) => m.id);
    const [directory, logsRes, hero, crewBadgeTask, viewerShoeBoard] = await Promise.all([
      getCrewDirectory(),
      memberIds.length > 0
        ? db
            .from("crew_mileage_logs")
            .select("member_id, distance_km, activity_date")
            .in("member_id", memberIds)
            .gte("activity_date", monthStart)
            .lte("activity_date", monthEnd)
        : Promise.resolve({ data: [] as { member_id: string; distance_km: number | string; activity_date: string }[], error: null }),
      loadRoomHeroExtras(crew),
      loadCrewBadges(db, crew),
      // 👟 내 신발장 (보는 사람 본인) — 마일리지 탭 상단
      loadShoeBoard(db, viewerId),
    ]);
    if (logsRes.error) console.error("[room-mileage] logs", logsRes.error.message);

    const kmByMember = new Map<string, number>();
    const runsByMember = new Map<string, number>();
    for (const log of (logsRes.data as { member_id: string; distance_km: number | string }[] | null) ?? []) {
      const km = Number(log.distance_km ?? 0);
      kmByMember.set(log.member_id, (kmByMember.get(log.member_id) ?? 0) + km);
      runsByMember.set(log.member_id, (runsByMember.get(log.member_id) ?? 0) + 1);
    }
    const rankedMembers: CrewMileageMemberItem[] = membersList
      .map((m) => ({
        id: m.id,
        name: m.name,
        avatarUrl: m.avatar_url ?? null,
        avatarFrame: parseCardCustomization(m.card_customization).avatarFrame,
        crewRole: m.crew_role ?? "member",
        monthlyKm: round1(kmByMember.get(m.id) ?? 0),
        runCount: runsByMember.get(m.id) ?? 0,
      }))
      .sort(
        (a, b) =>
          b.monthlyKm - a.monthlyKm ||
          b.runCount - a.runCount ||
          a.name.localeCompare(b.name, "ko"),
      );
    const totalKm = round1(rankedMembers.reduce((sum, m) => sum + m.monthlyKm, 0));
    // 월간 목표 — 이 요청의 최신 crews 행(monthly_target_km) 우선, 없으면 자동 스케일업
    const storedTargetKm = parseStoredMonthlyTargetKm(crew.monthly_target_km);
    const targetKm = resolveCrewMonthlyTargetKm(totalKm, crew.monthly_target_km);
    const crewEntryRaw = directory.entries.find((e) => e.id === crew.id) ?? null;
    // ⚙ 카드 꾸미기·월간 목표는 TTL 디렉터리 캐시 대신 이 요청의 최신 crews 행 값으로 덮어써 저장 직후 즉시 반영
    const crewEntry = withFreshCrewOverrides(crewEntryRaw, crew, totalKm);

    return (
      <div className="space-y-5">
        {crewEntry ? (
          <RoomUnifiedHeader
            entry={crewEntry}
            crew={{
              id: crew.id,
              name: crew.name,
              invite_code: crew.invite_code,
              approval_status: crew.approval_status,
            }}
            windowDays={directory.windowDays}
            pending={(crew.approval_status ?? "approved") !== "approved"}
            hero={hero}
            crewBadges={crewBadgeTask.badges}
            crewBadgeStats={crewBadgeTask.stats}
            canManage={canManage}
            isCompetitionCrew={crewMembership?.isCompetitionCrew ?? false}
          />
        ) : null}
        <ShoeCloset initialBoard={viewerShoeBoard} />
        <CrewMileagePanel
          crewId={crew.id}
          canManage={canManage}
          monthLabel={monthLabel(monthKey)}
          totalKm={totalKm}
          initialTargetKm={targetKm}
          initialTargetIsCustom={storedTargetKm !== null}
          themeId={crewEntry?.cardCustomization.mileageTheme ?? null}
          viewerId={viewerId}
          members={rankedMembers}
          memberCount={membersList.length}
          prevMonthHref={`${base}?tab=mileage&month=${prevMonth}`}
          nextMonthHref={nextMonth <= currentMonthKey ? `${base}?tab=mileage&month=${nextMonth}` : null}
        />
      </div>
    );
  }

  /* ─────────────────────────────── 멤버 탭 ─────────────────────────────── */
  if (activeTab === "members") {
    const { start: monthStart, end: monthEnd } = monthRange(currentMonthKey);
    // 멤버 탭 출석 토글 — 상단 날짜 선택기(기본 오늘 · ?att=YYYY-MM-DD) 기준 그 날짜 정기런 출석 상태
    const attendanceDate = isDateKey(sp.att) ? sp.att : todayKstDateKey();
    // 단순 크루 마일리지 — 이 크루 승인 크루원의 기록을 크루원 기준으로 집계(2개 크루 가입 시 양쪽 반영)
    const membersList = await getMembersByCrew(crew.id);
    const memberIds = membersList.map((m) => m.id);
    const [directory, pendingRequests, logsRes, attendanceRes, connsRes, hero, crewBadgeTask, attDayRes] = await Promise.all([
      getCrewDirectory(),
      canManage ? getPendingJoinRequests(crew.id) : Promise.resolve([]),
      memberIds.length > 0
        ? db
            .from("crew_mileage_logs")
            .select("member_id, distance_km, activity_date")
            .in("member_id", memberIds)
            .gte("activity_date", monthStart)
            .lte("activity_date", monthEnd)
        : Promise.resolve({ data: [] as { member_id: string; distance_km: number | string; activity_date: string }[], error: null }),
      db
        .from("crew_attendance_records")
        .select("member_id")
        .eq("crew_id", crew.id)
        .eq("status", "attended")
        .gte("attended_date", monthStart)
        .lte("attended_date", monthEnd),
      // 가민 연동 표시는 대표 크루(crew_id)가 아니라 이 크루 소속 크루원(member_id) 기준 — 2개 크루 소속 회원도 정상 표시
      memberIds.length > 0
        ? db.from("crew_garmin_connections").select("member_id").in("member_id", memberIds)
        : Promise.resolve({ data: [] as { member_id: string }[], error: null }),
      loadRoomHeroExtras(crew),
      loadCrewBadges(db, crew),
      // 선택한 출석 날짜의 훈련표 정기런 행 (crew_id · schedule_date 격리)
      db
        .from("crew_training_days")
        .select("id, is_regular_run, is_hidden")
        .eq("crew_id", crew.id)
        .eq("schedule_date", attendanceDate)
        .maybeSingle(),
    ]);
    if (attDayRes.error) console.error("[room-members] attendance day", attDayRes.error.message);
    const attDayRow = (attDayRes.data as { id: string; is_regular_run?: boolean | null; is_hidden?: boolean | null } | null) ?? null;
    const attendanceDayId =
      attDayRow && attDayRow.is_regular_run === true && attDayRow.is_hidden !== true ? attDayRow.id : null;
    let initialAttendedMemberIds: string[] = [];
    if (attendanceDayId) {
      const { data: attRows, error: attRowsError } = await db
        .from("crew_attendance_records")
        .select("member_id")
        .eq("crew_id", crew.id)
        .eq("schedule_id", attendanceDayId)
        .eq("status", "attended");
      if (attRowsError) console.error("[room-members] attendance day rows", attRowsError.message);
      initialAttendedMemberIds = Array.from(
        new Set(((attRows ?? []) as { member_id: string }[]).map((r) => r.member_id)),
      );
    }
    const allLogsRes =
      memberIds.length > 0
        ? await db
            .from("crew_mileage_logs")
            .select("member_id, distance_km")
            .in("member_id", memberIds)
        : { data: [] as { member_id: string; distance_km: number | string }[], error: null };
    const crewEntryRaw = directory.entries.find((e) => e.id === crew.id) ?? null;
    // ⚙ 카드 꾸미기·크루원 공개 범위·월간 목표는 TTL 디렉터리 캐시 대신 이 요청의 최신 crews 행 값으로 덮어써 저장 직후 즉시 반영
    const crewEntry = withFreshCrewOverrides(crewEntryRaw, crew);
    const monthly = new Map<string, number>();
    for (const log of (logsRes.data as { member_id: string; distance_km: number | string }[] | null) ?? []) {
      monthly.set(log.member_id, (monthly.get(log.member_id) ?? 0) + Number(log.distance_km ?? 0));
    }
    const total = new Map<string, number>();
    for (const log of (allLogsRes.data as { member_id: string; distance_km: number | string }[] | null) ?? []) {
      total.set(log.member_id, (total.get(log.member_id) ?? 0) + Number(log.distance_km ?? 0));
    }
    const attendanceMap = new Map<string, number>();
    for (const row of (attendanceRes.data as { member_id: string }[] | null) ?? []) {
      attendanceMap.set(row.member_id, (attendanceMap.get(row.member_id) ?? 0) + 1);
    }
    const garminIds = new Set(((connsRes.data as { member_id: string }[] | null) ?? []).map((c) => c.member_id));
    const roomMembers: RoomMemberItem[] = membersList.map((m) => ({
      id: m.id,
      name: m.name,
      avatarUrl: m.avatar_url ?? null,
      avatarFrame: parseCardCustomization(m.card_customization).avatarFrame,
      crewRole: m.crew_role,
      pb5k: m.pb_5k ?? null,
      pb10k: m.pb_10k ?? null,
      pbHalf: m.pb_half ?? null,
      pbFull: m.pb_full ?? null,
      monthlyKm: round1(monthly.get(m.id) ?? 0),
      totalKm: round1(total.get(m.id) ?? 0),
      attendanceCount: attendanceMap.get(m.id) ?? 0,
      garminConnected: garminIds.has(m.id),
      joinedAt: m.created_at,
    }));
    roomMembers.sort((a, b) => {
      const rank = (r: string) => (r === "owner" ? 0 : r === "manager" ? 1 : 2);
      return rank(a.crewRole) - rank(b.crewRole) || b.monthlyKm - a.monthlyKm || a.name.localeCompare(b.name);
    });
    return (
      <div className="space-y-5">
        {crewEntry ? (
          <RoomUnifiedHeader
            entry={crewEntry}
            crew={{
              id: crew.id,
              name: crew.name,
              invite_code: crew.invite_code,
              approval_status: crew.approval_status,
            }}
            windowDays={directory.windowDays}
            pending={(crew.approval_status ?? "approved") !== "approved"}
            hero={hero}
            crewBadges={crewBadgeTask.badges}
            crewBadgeStats={crewBadgeTask.stats}
            canManage={canManage}
            isCompetitionCrew={crewMembership?.isCompetitionCrew ?? false}
          />
        ) : null}
        <CrewMembersPanel
          crewId={crew.id}
          members={roomMembers}
          pendingRequests={pendingRequests}
          viewerId={viewerId}
          viewerRole={viewerRole}
          canManage={canManage}
          canAssignRoles={canAssignRoles}
          viewerIsAdmin={viewerMember.platform_role === "admin"}
          attendanceInitial={{
            date: attendanceDate,
            today: todayKstDateKey(),
            dayId: attendanceDayId,
            attendedMemberIds: initialAttendedMemberIds,
          }}
        />
      </div>
    );
  }

  /* ─────────────────────────────── 게시판 탭 ─────────────────────────────── */
  const [posts, directory, pendingJoinCount, hero, crewBadgeTask] = await Promise.all([
    getCrewRoomPosts({ crewId: crew.id, category, q, viewerId }),
    getCrewDirectory(),
    canManage ? getPendingJoinRequestCount(crew.id) : Promise.resolve(0),
    loadRoomHeroExtras(crew),
    loadCrewBadges(db, crew),
  ]);
  const crewEntryRaw = directory.entries.find((e) => e.id === crew.id) ?? null;
  const crewEntry = withFreshCrewOverrides(crewEntryRaw, crew);
  const boardHref = (params: { category?: string | null; q?: string | null }) => {
    const search = new URLSearchParams({ tab: "board" });
    if (params.category) search.set("category", params.category);
    if (params.q) search.set("q", params.q);
    return `${base}?${search.toString()}`;
  };

  return (
    <div className="space-y-5">
      {crewEntry ? (
        <RoomUnifiedHeader
          entry={crewEntry}
          crew={{
            id: crew.id,
            name: crew.name,
            invite_code: crew.invite_code,
            approval_status: crew.approval_status,
          }}
          windowDays={directory.windowDays}
          pending={(crew.approval_status ?? "approved") !== "approved"}
          hero={hero}
          crewBadges={crewBadgeTask.badges}
          crewBadgeStats={crewBadgeTask.stats}
          canManage={canManage}
          isCompetitionCrew={crewMembership?.isCompetitionCrew ?? false}
        />
      ) : null}
      {canManage && pendingJoinCount > 0 ? (
        <Link
          href={`/crew?crewId=${encodeURIComponent(crew.id)}&tab=approvals#approvals`}
          data-testid="room-pending-join-banner"
          className="flex items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] font-bold text-amber-800 transition hover:bg-amber-100"
        >
          <span>⏳ 가입 신청 {pendingJoinCount}명이 승인을 기다리고 있어요.</span>
          <span className="shrink-0 text-blue-700">가입 신청 관리 →</span>
        </Link>
      ) : null}
      {sp.welcome && (
        <section className="panel relative overflow-hidden border-emerald-200 p-5 sm:p-6">
          <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-emerald-100 blur-3xl" />
          <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                입장 완료
              </div>
              <h2 className="mt-2 text-lg font-extrabold text-slate-900 sm:text-xl">
                🎉 {crew.name} 크루방에 오신 걸 환영합니다!
              </h2>
              <p className="mt-1 text-[13px] leading-relaxed text-slate-700">
                이제 공지·정기런·훈련인증 글을 보고 참석할 수 있어요. 궁금한 글을 눌러 보거나 첫 글을 남겨
                보세요.
              </p>
            </div>
            <Link href={`${base}/new`} className="btn-primary shrink-0">
              ✏️ 첫 글 남기기
            </Link>
          </div>
        </section>
      )}

      {/* 말머리 칩(1줄 가로 슬라이드) + 보기 방식 전환 + 검색 + 글쓰기 */}
      <section className="space-y-2.5">
        <HChipStrip
          items={[
            {
              key: "all",
              href: boardHref({ q }),
              label: "전체",
              active: !category,
              testId: "room-cat-all",
            },
            ...ROOM_CATEGORIES.map((c) => ({
              key: c.id,
              href: boardHref({ category: c.id, q }),
              label: `${c.icon} ${c.label}`,
              active: category === c.id,
              testId: `room-cat-${c.id}`,
            })),
          ]}
          ariaLabel="게시판 말머리"
          testId="room-category-chips"
        />

        <div className="flex items-center justify-between gap-2">
          <BoardViewSwitch testIdPrefix="room" />
          <ShareLinkButton
            testId="board-share-copy"
            url={buildBoardShareUrl(SITE_URL, { crewId: crew.id })}
            label="🔗 링크 복사"
            title="크루 게시판 카톡용 링크 복사"
            shareTitle={`${crew.name} 게시판`}
            shareText="눌러서 게시판 글 확인하기"
            className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 px-3 text-[12px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-100 disabled:opacity-50"
          />
        </div>

        <form action={base} method="get" className="flex items-center gap-1.5">
          <input type="hidden" name="tab" value="board" />
          {category && <input type="hidden" name="category" value={category} />}
          <input
            name="q"
            defaultValue={q}
            className="field min-w-0 flex-1"
            placeholder="제목·내용·작성자로 검색"
            aria-label="크루방 검색"
          />
          <button type="submit" className="btn-ghost shrink-0 whitespace-nowrap !px-3">
            검색
          </button>
          {isMember ? (
            <Link
              href={`${base}/new${category ? `?category=${category}` : ""}`}
              data-testid="room-write-button"
              className="btn-primary shrink-0 whitespace-nowrap !px-3 !py-2 !text-[12.5px]"
            >
              ✏️ 글쓰기
            </Link>
          ) : null}
        </form>
      </section>

      {/* 글 목록 (기본 목록형 · 개인별 카드형 전환) */}
      <RoomBoardList
        posts={posts}
        crewId={crew.id}
        base={base}
        canManage={canManage}
        isMember={isMember}
        viewerId={viewerId}
      />
    </div>
  );
}
