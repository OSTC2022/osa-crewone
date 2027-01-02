import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AdminConsole } from "@/components/admin-console";
import { buildQuickSignupMethods } from "@/lib/admin-quick-access";
import { getSession, isPlatformAdmin } from "@/lib/auth";
import { parseCardCustomization } from "@/lib/card-custom";
import { parseCrewCardCustomization } from "@/lib/crew-card-custom";
import { getAllApprovedMemberships } from "@/lib/crew-memberships";
import { buildMemberCrewsMap, simpleMileageCrewIds } from "@/lib/crew-mileage-scope";
import { getCurrentSeason, getSeasonLogs } from "@/lib/data";
import { resetPasswordUrl, siteUrlFromEnv } from "@/lib/password-reset";
import { getInviteLinkStats } from "@/lib/invite-links-server";
import { todayKstDateKey } from "@/lib/kst";
import { getBetaInstantCrewApproval } from "@/lib/platform-settings";
import { seasonPhase, seasonWindow, toKstLocalInput } from "@/lib/season";
import { getDb } from "@/lib/supabase";
import type {
  CrewMemberRow,
  CrewMileageLogRow,
  CrewRow,
  CrewSeasonEntryRow,
  CrewSeasonRow,
  CrewSubscriptionEventRow,
} from "@/lib/types";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "플랫폼 관리" };

type ResetTokenRow = {
  id: string;
  member_id: string;
  token_plain: string | null;
  expires_at: string;
  requested_contact: string | null;
  created_at: string;
};

type AdminMemberRow = Pick<
  CrewMemberRow,
  | "id"
  | "crew_id"
  | "name"
  | "username"
  | "email"
  | "phone"
  | "password_hash"
  | "birth_date6"
  | "gender_digit"
  | "address"
  | "pb_5k"
  | "pb_10k"
  | "pb_half"
  | "pb_full"
  | "crew_role"
  | "platform_role"
  | "created_at"
  | "last_active_at"
  | "card_customization"
>;

type MileageLite = {
  member_id: string;
  crew_id: string;
  distance_km: number | string;
  season_counted_km: number | string | null;
  activity_date: string;
  created_at: string;
};

type MembershipAdminRow = {
  id: string;
  member_id: string;
  crew_id: string;
  role: string;
  join_status: string;
  is_primary: boolean;
  is_competition_crew: boolean;
};

export default async function AdminPage() {
  const session = await getSession();
  if (!session) redirect("/login?next=/admin");
  if (!isPlatformAdmin(session.member)) {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">플랫폼 관리자만 볼 수 있습니다</h1>
        <p className="mt-2 text-[13px] text-slate-500">크루원 운영자 계정으로 로그인해 주세요.</p>
        <Link href="/board" className="btn-primary mt-5">
          대항전 보드로
        </Link>
      </div>
    );
  }

  const db = getDb();
  const now = new Date();
  const nowIso = now.toISOString();
  const recentCutoffIso = new Date(now.getTime() - 28 * 86_400_000).toISOString();

  // 현재 시즌·베타 스위치도 같은 병렬 단계로 (기존: 순차 await 2회)
  const [current, crewsRes, membersRes, seasonsRes, eventsRes, resetRes, garminRes, logsRes, betaInstantCrewApproval, membershipRows, allMembershipsRes, inviteLinks, oauthRes] = await Promise.all([
    getCurrentSeason(),
    db.from("crews").select(CREW_PUBLIC_COLUMNS).order("created_at", { ascending: true }),
    db
      .from("crew_members")
      .select(
        "id, crew_id, name, username, email, phone, password_hash, birth_date6, gender_digit, address, pb_5k, pb_10k, pb_half, pb_full, crew_role, platform_role, created_at, last_active_at, card_customization",
      )
      .order("created_at", { ascending: true }),
    db.from("crew_seasons").select("*").order("start_date", { ascending: false }),
    db
      .from("crew_subscription_events")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(20),
    db
      .from("crew_password_reset_tokens")
      .select("id, member_id, token_plain, expires_at, requested_contact, created_at")
      .is("used_at", null)
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(20),
    db.from("crew_garmin_connections").select("member_id"),
    db.from("crew_mileage_logs").select("member_id, crew_id, distance_km, season_counted_km, activity_date, created_at"),
    getBetaInstantCrewApproval(),
    getAllApprovedMemberships().catch(() => []),
    db
      .from("crew_memberships")
      .select("id, member_id, crew_id, role, join_status, is_primary, is_competition_crew")
      .order("is_primary", { ascending: false }),
    // 초대 링크(?from=) 유입 집계 — 슬러그별 방문수·가입수·전환율·최근 방문 시각 (실패해도 [] 로 안전)
    getInviteLinkStats(db),
    // 가입 수단(카카오·구글·네이버) 배지용 — 회원별 연결된 소셜 provider (테이블 없으면 빈 목록)
    db.from("crew_member_oauth").select("member_id, provider"),
  ]);
  const season = current?.season ?? null;
  const crews = (crewsRes.data as CrewRow[]) ?? [];
  const members = (membersRes.data as AdminMemberRow[]) ?? [];
  const seasons = (seasonsRes.data as CrewSeasonRow[]) ?? [];
  const events = (eventsRes.data as CrewSubscriptionEventRow[]) ?? [];
  const resetTokens = (resetRes.data as ResetTokenRow[]) ?? [];
  const garminMemberIds = new Set(
    ((garminRes.data as { member_id: string }[] | null) ?? []).map((g) => g.member_id),
  );
  const allLogs = (logsRes.data as MileageLite[]) ?? [];
  const logs = season ? await getSeasonLogs(season) : ([] as CrewMileageLogRow[]);

  const entries: CrewSeasonEntryRow[] = current?.entries ?? [];
  const crewById = new Map(crews.map((c) => [c.id, c]));
  const memberById = new Map(members.map((m) => [m.id, m]));
  const oauthProvidersByMember = new Map<string, string[]>();
  for (const row of (oauthRes?.data as Array<{ member_id: string; provider: string | null }> | null) ?? []) {
    if (!row.member_id || !row.provider) continue;
    const list = oauthProvidersByMember.get(row.member_id) ?? [];
    list.push(row.provider);
    oauthProvidersByMember.set(row.member_id, list);
  }

  // 회원별 총 마일리지 (전체 기간) — 단순 크루 최근 28일 통계는 기록의 member_id 가 승인된 크루 전부에 반영
  const memberCrews = buildMemberCrewsMap(membershipRows);
  const totalKmByMember = new Map<string, number>();
  // 이번 달 마일리지 — 회원 프로필 카드(/api/members/[id])와 같은 기준(활동일 KST 월)
  const monthKey = todayKstDateKey().slice(0, 7);
  const monthKmByMember = new Map<string, number>();
  const recentRunsByCrew = new Map<string, number>();
  const recentKmByCrew = new Map<string, number>();
  for (const log of allLogs) {
    const km = Number(log.distance_km ?? 0);
    totalKmByMember.set(log.member_id, (totalKmByMember.get(log.member_id) ?? 0) + km);
    if (String(log.activity_date ?? "").startsWith(monthKey)) {
      monthKmByMember.set(log.member_id, (monthKmByMember.get(log.member_id) ?? 0) + km);
    }
    if (log.created_at >= recentCutoffIso) {
      for (const crewId of simpleMileageCrewIds(log.member_id, log.crew_id, memberCrews)) {
        recentRunsByCrew.set(crewId, (recentRunsByCrew.get(crewId) ?? 0) + 1);
        recentKmByCrew.set(crewId, (recentKmByCrew.get(crewId) ?? 0) + km);
      }
    }
  }

  const seasonTotalByCrew = new Map<string, number>();
  for (const log of logs) {
    seasonTotalByCrew.set(log.crew_id, (seasonTotalByCrew.get(log.crew_id) ?? 0) + Number(log.season_counted_km ?? 0));
  }
  const memberCountByCrew = new Map<string, number>();
  const ownerByCrew = new Map<string, string>();
  for (const m of members) {
    memberCountByCrew.set(m.crew_id, (memberCountByCrew.get(m.crew_id) ?? 0) + 1);
    if (m.crew_role === "owner") ownerByCrew.set(m.crew_id, m.name);
  }
  const joinedSet = new Set(entries.map((e) => e.crew_id));

  const crewRows = crews.map((c) => ({
    id: c.id,
    name: c.name,
    inviteCode: c.invite_code,
    plan: c.plan,
    status: c.subscription_status,
    approvalStatus: c.approval_status ?? "approved",
    region: c.region,
    regionCity: c.region_city ?? "",
    mainSpot: c.main_spot ?? "",
    description: c.description ?? "",
    createdAt: c.created_at,
    trialEndsAt: c.trial_ends_at,
    currentPeriodEnd: c.current_period_end,
    cancelAtPeriodEnd: c.cancel_at_period_end,
    memberCount: memberCountByCrew.get(c.id) ?? 0,
    ownerName: ownerByCrew.get(c.id) ?? "-",
    totalKm: Math.round((seasonTotalByCrew.get(c.id) ?? 0) * 100) / 100,
    recentRunCount: recentRunsByCrew.get(c.id) ?? 0,
    recentKm: Math.round((recentKmByCrew.get(c.id) ?? 0) * 100) / 100,
    joinedSeason: joinedSet.has(c.id),
    // 운영자 꾸미기 전체 해금(테스터 혜택) 상태 — MY CREW 카드 꾸미기 잠금 해제
    cardUnlockAll: parseCrewCardCustomization(c.card_customization).adminUnlockAll === true,
  }));

  // 회원별 전체 크루 소속(최대 2개) — 운영자 콘솔 회원 관리(배정·이동·추방) 모달에서 사용
  const membershipsByMember = new Map<string, MembershipAdminRow[]>();
  for (const ms of (allMembershipsRes?.data as MembershipAdminRow[] | null) ?? []) {
    if (!crewById.has(ms.crew_id)) continue;
    const list = membershipsByMember.get(ms.member_id) ?? [];
    list.push(ms);
    membershipsByMember.set(ms.member_id, list);
  }

  const memberRows = members.map((m) => {
    const crew = crewById.get(m.crew_id);
    const memberships = (membershipsByMember.get(m.id) ?? [])
      .map((ms) => {
        const c = crewById.get(ms.crew_id);
        return {
          crewId: ms.crew_id,
          crewName: c?.name ?? "-",
          crewColor: c?.color ?? "#2563eb",
          role: ms.role ?? "member",
          joinStatus: ms.join_status ?? "approved",
          isPrimary: Boolean(ms.is_primary),
          isCompetitionCrew: Boolean(ms.is_competition_crew),
        };
      })
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
    return {
      id: m.id,
      name: m.name,
      username: m.username ?? "",
      email: m.email ?? "",
      phone: m.phone,
      signupMethods: buildQuickSignupMethods({
        phone: m.phone,
        username: m.username,
        passwordHash: m.password_hash,
        email: m.email,
        oauthProviders: oauthProvidersByMember.get(m.id) ?? [],
      }),
      crewId: m.crew_id,
      crewName: crew?.name ?? "-",
      crewColor: crew?.color ?? "#2563eb",
      crewRole: m.crew_role,
      platformRole: m.platform_role,
      birthDate6: m.birth_date6 ?? "",
      genderDigit: m.gender_digit ?? "",
      address: m.address ?? "",
      pb5k: m.pb_5k ?? "",
      pb10k: m.pb_10k ?? "",
      pbHalf: m.pb_half ?? "",
      pbFull: m.pb_full ?? "",
      garminConnected: garminMemberIds.has(m.id),
      totalKm: Math.round((totalKmByMember.get(m.id) ?? 0) * 100) / 100,
      monthKm: Math.round((monthKmByMember.get(m.id) ?? 0) * 100) / 100,
      createdAt: m.created_at,
      lastActiveAt: m.last_active_at ?? null,
      // 운영자 꾸미기 전체 해금(테스터 혜택) 상태 — MY CARD 꾸미기 잠금 해제
      cardUnlockAll: parseCardCustomization(m.card_customization).adminUnlockAll === true,
      memberships,
    };
  });

  const siteUrl = siteUrlFromEnv();
  const resetRequests = resetTokens
    .filter((t) => Boolean(t.token_plain))
    .map((t) => {
      const m = memberById.get(t.member_id);
      return {
        id: t.id,
        memberName: m?.name ?? "크루원",
        username: m?.username ?? "",
        email: m?.email ?? "",
        contact: t.requested_contact ?? "",
        createdAt: t.created_at,
        expiresAt: t.expires_at,
        resetUrl: resetPasswordUrl(siteUrl, t.token_plain as string),
      };
    });

  const seasonRows = seasons.map((s) => {
    const phase = seasonPhase(s);
    const { startsAt, endsAt } = seasonWindow(s);
    return {
      id: s.id,
      name: s.name,
      startDate: s.start_date,
      endDate: s.end_date,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      startsAtLocal: toKstLocalInput(startsAt.toISOString()),
      endsAtLocal: toKstLocalInput(endsAt.toISOString()),
      status: s.status,
      phase,
      allowedTypes: s.allowed_types,
      minDistanceKm: s.min_distance_km === null ? null : Number(s.min_distance_km),
      dailyMaxKm: s.daily_max_km === null ? null : Number(s.daily_max_km),
      weekendBonusMultiplier:
        s.weekend_bonus_multiplier === null ? null : Number(s.weekend_bonus_multiplier),
      isActive: s.is_active,
      current: current?.season.id === s.id,
    };
  });

  return (
    <AdminConsole
      crewRows={crewRows}
      memberRows={memberRows}
      inviteLinks={inviteLinks}
      betaInstantCrewApproval={betaInstantCrewApproval}
      myCrewId={session.member.crew_id}
      seasons={seasonRows}
      resetRequests={resetRequests}
      events={events.map((e) => ({
        id: e.id,
        crewName: crewById.get(e.crew_id)?.name ?? "크루",
        eventType: e.event_type,
        plan: e.plan,
        note: e.note,
        createdAt: e.created_at,
      }))}
      summary={{
        totalCrews: crews.length,
        pendingCrews: crews.filter((c) => (c.approval_status ?? "approved") === "pending").length,
        totalMembers: members.length,
        joinedCrews: entries.length,
        trialing: crews.filter((c) => c.subscription_status === "trialing").length,
        active: crews.filter((c) => c.subscription_status === "active").length,
        canceled: crews.filter((c) => c.subscription_status === "canceled").length,
        basic: crews.filter((c) => c.plan === "basic").length,
        currentSeasonName: season?.name ?? null,
      }}
    />
  );
}
