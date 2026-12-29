import { jsonError, jsonOk } from "@/lib/api";
import { getSession, isPlatformAdmin } from "@/lib/auth";
import { loadMemberBadges } from "@/lib/badges-server";
import { cardUnlockStats, parseCardCustomization, resolveCardCustomization } from "@/lib/card-custom";
import { listMembershipsWithCrew, type SessionMembership } from "@/lib/crew-memberships";
import { pickProfileCrewMembership } from "@/lib/member-profile-crew";
import { getCurrentSeason } from "@/lib/data";
import { getMemberSocialState } from "@/lib/social";
import { normalizeExtraRegions } from "@/lib/regions";
import { normalizeFeaturedPb, normalizePbDetails, FEATURED_PB_KEYS } from "@/lib/pb";
import { getDb } from "@/lib/supabase";
import { todayKstDateKey } from "@/lib/kst";
import { loadShoeBoard } from "@/lib/member-shoes-server";
import { pickMyCardDefaultShoe } from "@/lib/my-card-items";
import { loadVdotGarminLogs } from "@/lib/garmin-vdot-source";
import { computeVdotTrainingSummary } from "@/lib/training-vdot";
import { getSuuntoConfig } from "@/lib/suunto";
import { getCorosConfig } from "@/lib/coros";
import type { CrewMemberRow, CrewMileageLogRow, CrewRow, CrewTeamRow } from "@/lib/types";

export const dynamic = "force-dynamic";

type ProfileMember = Pick<
  CrewMemberRow,
  | "id"
  | "crew_id"
  | "name"
  | "email"
  | "phone"
  | "team_id"
  | "crew_role"
  | "platform_role"
  | "bio"
  | "avatar_url"
  | "cover_photo_url"
  | "instagram_handle"
  | "pb_5k"
  | "pb_10k"
  | "pb_half"
  | "pb_full"
  | "featured_pb"
  | "pb_details"
  | "records_public"
  | "card_customization"
  | "created_at"
>;

function formatPace(totalSeconds: number, totalKm: number): string | null {
  if (!Number.isFinite(totalSeconds) || !Number.isFinite(totalKm) || totalKm <= 0) return null;
  const secPerKm = totalSeconds / totalKm;
  if (!Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return null;
  const m = Math.floor(secPerKm / 60);
  const s = Math.round(secPerKm % 60);
  const mm = s === 60 ? m + 1 : m;
  const ss = s === 60 ? 0 : s;
  return `${mm}'${String(ss).padStart(2, "0")}"`;
}

/** 공개 프로필 카드 — 소속 크루·팀·역할·가민 배지 + 러닝 기록 요약 (전화번호 등 비공개) */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const db = getDb();
  // 회원 조회 · 로그인 세션(좋아요·구독 상태용) · 다중 크루 소속(메인 크루 판정)을 병렬로 시작
  const [{ data: memberData }, session, memberships] = await Promise.all([
    db
      .from("crew_members")
      .select("id, crew_id, name, email, phone, team_id, crew_role, platform_role, bio, avatar_url, cover_photo_url, instagram_handle, pb_5k, pb_10k, pb_half, pb_full, featured_pb, pb_details, records_public, card_customization, created_at")
      .eq("id", id)
      .maybeSingle(),
    getSession(),
    listMembershipsWithCrew(id).catch(() => [] as SessionMembership[]),
  ]);
  if (!memberData) return jsonError("크루원을 찾을 수 없습니다.", 404);
  const member = memberData as ProfileMember;
  // 플랫폼 관리자 여부 · 본인 여부는 응답 마스킹과 본인 전용 카드 설정 전달에만 쓴다
  //  · 다른 회원 화면·공개 API 응답에는 platformRole:'member' + adminUnlockAll/unlockNote + settings 제거
  const viewerIsSelfOrAdmin = Boolean(session && (session.member.id === member.id || isPlatformAdmin(session.member)));
  const viewerIsSelf = Boolean(session && session.member.id === member.id);
  const todayKey = todayKstDateKey();

  // '소속 크루' 기준 — 회원이 ⭐ 메인 크루(대항전 대표, is_competition_crew)로 고른 크루를 우선하고,
  // 없으면 주 크루(is_primary) → 승인 소속 → 옛 crew_members.crew_id 순으로 폴백한다(lib/member-profile-crew.ts).
  //  · 별표(메인 크루) 변경은 is_competition_crew 만 바꾸고 crew_members.crew_id/is_primary 는 그대로라,
  //    crew_members.crew_id 만 보면 옛 크루(예: 부스터)가 계속 나오던 버그가 있었다.
  const mainMembership = pickProfileCrewMembership(memberships);
  const profileCrewId = mainMembership?.crewId ?? member.crew_id ?? null;
  const profileRole = mainMembership?.role ?? member.crew_role;
  const profileTeamId = mainMembership?.teamId ?? member.team_id ?? null;

  const [crewRes, garminRes, logsRes, season, officialRes, teamRes, social, badgeTask, vdotSource, shoeBoard] = await Promise.all([
    profileCrewId
      ? db
          .from("crews")
          .select("id, name, color, tagline, region, region_city, main_spot, extra_regions, avatar_url, cover_image_url")
          .eq("id", profileCrewId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    db.from("crew_garmin_connections").select("connected_at").eq("member_id", member.id).maybeSingle(),
    db
      .from("crew_mileage_logs")
      .select("id, season_id, activity_date, distance_km, credited_km, season_counted_km, duration_seconds, activity_type, source, rule_note, memo, created_at, mileage_counted")
      .eq("member_id", member.id)
      .order("activity_date", { ascending: false })
      .order("created_at", { ascending: false }),
    getCurrentSeason(),
    // 대표 PB 달성 대회 정보가 비어 있으면 공식기록에 등록된 해당 종목 최고 기록을 참고로 채운다
    db
      .from("crew_official_records")
      .select("distance, race_name, race_date, record_seconds")
      .eq("member_id", member.id)
      .eq("status", "active")
      .order("record_seconds", { ascending: true }),
    // 팀 조회도 같은 병렬 단계로 (기존에는 Promise.all 뒤 순차 await) — 소속 크루 기준 소속 팀
    profileTeamId
      ? db.from("crew_teams").select("name, color").eq("id", profileTeamId).maybeSingle()
      : Promise.resolve({ data: null }),
    // ❤️ 좋아요 · 🔔 팔로우 · 조용한 차단 상태
    getMemberSocialState(member.id, session?.member.id ?? null).catch(() => ({
      likeCount: 0,
      likedByMe: false,
      subscriberCount: 0,
      subscribedByMe: false,
      isSelf: Boolean(session?.member.id && session.member.id === member.id),
      blockedByMe: false,
    })),
    // 크루원 50종 뱃지 — 병렬 조회(가민·공식기록·로그·출석·게시글·팔로워·챌린지)
    loadMemberBadges(db, { id: member.id, crew_id: profileCrewId, team_id: profileTeamId }),
    // MY CARD 와 같은 VDOT — 가민 러닝 기록 기준(비공개 항목 아님 · 카드에 표시되는 공개 요약)
    loadVdotGarminLogs(db, { id: member.id, name: member.name, email: member.email, phone: member.phone }),
    // MY CARD 마일리지 박스 기본 신발 아이콘 — 내부 신발장 전체에서 공개 표시용 1켤레만 추린다
    loadShoeBoard(db, member.id),
  ]);

  const crewRow = (crewRes.data as
    | Pick<CrewRow, "id" | "name" | "color" | "tagline" | "region" | "region_city" | "main_spot" | "extra_regions" | "avatar_url" | "cover_image_url">
    | null) ?? null;
  const crew = crewRow
    ? {
        id: crewRow.id,
        name: crewRow.name,
        color: crewRow.color,
        tagline: crewRow.tagline ?? null,
        region: crewRow.region ?? null,
        regionCity: crewRow.region_city ?? null,
        mainSpot: crewRow.main_spot ?? null,
        extraRegions: normalizeExtraRegions(crewRow.extra_regions),
        avatarUrl: crewRow.avatar_url ?? null,
        /** 크루 커버 사진(단체사진) — 프로필 모달 '소속 크루' 카드 ↻ 뒤집기용. 없으면 null */
        coverUrl: crewRow.cover_image_url ?? null,
      }
    : null;
  const team = (teamRes.data as Pick<CrewTeamRow, "name" | "color"> | null) ?? null;

  const logs = (logsRes.data as Pick<
    CrewMileageLogRow,
    | "id"
    | "season_id"
    | "activity_date"
    | "distance_km"
    | "credited_km"
    | "season_counted_km"
    | "duration_seconds"
    | "activity_type"
    | "source"
    | "rule_note"
    | "memo"
    | "created_at"
    | "mileage_counted"
  >[]) ?? [];

  const monthKey = todayKey.slice(0, 7);
  const round2 = (n: number) => Math.round(n * 100) / 100;
  let seasonKm = 0;
  let monthKm = 0;
  let todayKm = 0;
  let todayCount = 0;
  let totalKm = 0;
  let totalSeconds = 0;
  let paceKm = 0;

  for (const log of logs) {
    // 개인 마일리지(이번 달·오늘·누적)는 항상 실제 원거리(distance_km) 100% — /home MY CARD 와 같은 기준.
    // 시즌 점수(seasonKm)만 시즌/크루가 설정한 룰을 적용한 season_counted_km 를 합산한다.
    const distance = Number(log.distance_km ?? 0);
    totalKm += distance;
    if (season && log.season_id === season.season.id) seasonKm += Number(log.season_counted_km ?? 0);
    const dateKey = String(log.activity_date).slice(0, 10);
    if (dateKey.startsWith(monthKey) && dateKey <= todayKey) monthKm += distance;
    if (dateKey === todayKey) {
      todayKm += distance;
      todayCount += 1;
    }
    if (log.duration_seconds && log.duration_seconds > 0 && distance > 0) {
      totalSeconds += Number(log.duration_seconds);
      paceKm += distance;
    }
  }

  // 내 러닝 기록 공개 여부 — false(비공개)면 프로필 카드에서 개별 러닝 기록을 내려주지 않는다.
  // · MY CARD 와 같은 개인 카드에는 최근 러닝 목록 자체가 없고(집계 마일리지·PB·뱃지만 표시),
  //    기록 상세 진입 경로도 없앴기 때문에 응답에서도 recentLogs 를 제거했다.
  const recordsPublic = member.records_public !== false;

  // 크루원 50종 뱃지 — 공개 프로필 모달의 대표 획득 뱃지(최대 3개) + MY CARD 꾸미기 반영
  const { badges, summary: badgeSummary, community: badgeCommunity } = badgeTask;
  const cardStats = cardUnlockStats({
    badges,
    monthKm: badgeSummary.monthKm,
    pbFull: member.pb_full,
    totalKm: badgeSummary.totalKm,
    totalRuns: badgeSummary.totalRuns,
    attendanceCount: badgeCommunity.attendanceCount,
  });
  const resolvedCard = resolveCardCustomization(parseCardCustomization(member.card_customization), cardStats);
  // 플랫폼 관리자 여부·운영자 해금 플래그는 본인 또는 플랫폼 관리자에게만 그대로 내려 준다
  //  · 다른 회원 화면·공개 API 응답에는 platformRole:'member' + adminUnlockAll/unlockNote 제거로 마스킹한다
  const cardCustomization = viewerIsSelfOrAdmin
    ? resolvedCard
    : (() => {
        const { adminUnlockAll: _adminUnlockAll, unlockNote: _unlockNote, ...publicCard } = resolvedCard;
        return publicCard;
      })();

  const vdotSummary = computeVdotTrainingSummary({ garminLogs: vdotSource.logs, today: todayKey });
  const vdot = vdotSummary
    ? {
        vdotLabel: vdotSummary.vdotLabel,
        level: vdotSummary.level,
        isFallback: vdotSummary.isFallback,
        zones: vdotSummary.zones
          .filter((z) => z.key === "E" || z.key === "T")
          .map((z) => ({ key: z.key, fastPace: z.fastPace, slowPace: z.slowPace })),
      }
    : null;
  // MY CARD 마일리지 박스 기본 신발 아이콘 — 공개 표시용(이름·브랜드·모델·별칭·누적 km)만 추려서 내려 준다
  const defaultShoe = pickMyCardDefaultShoe(shoeBoard.shoes);

  // PB 달성 대회 정보 (pb_details) + 공식기록 폴백
  const pbDetails = normalizePbDetails(member.pb_details);
  const officialRows = (officialRes.data as { distance: string; race_name: string; race_date: string | null }[] | null) ?? [];
  for (const key of FEATURED_PB_KEYS) {
    if (pbDetails[key]?.race || pbDetails[key]?.date) continue;
    const hit = officialRows.find((o) => o.distance === key);
    if (hit?.race_name) {
      pbDetails[key] = { race: hit.race_name, date: hit.race_date ?? null };
    }
  }

  // 본인 카드를 목록에서 눌러 열었을 때도 /home MY CARD 와 같은 ⚙ 설정·디데이 데이터를 쓸 수 있게 본인에게만 전달한다
  let settings: Record<string, unknown> | null = null;
  if (viewerIsSelf) {
    const [suuntoRes, corosRes, signupsRes] = await Promise.all([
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
        .from("crew_shared_marathon_signups")
        .select(
          "event:crew_shared_marathons!crew_shared_marathon_signups_event_id_fkey(title, event_date)",
        )
        .eq("member_id", member.id)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);
    const suuntoConn = (suuntoRes.data as { suunto_username: string | null; connected_at: string | null } | null) ?? null;
    const corosConn = (corosRes.data as { coros_open_id: string | null; connected_at: string | null } | null) ?? null;
    const garminConn = (garminRes.data as { connected_at: string | null } | null) ?? null;
    type SignupEventRow = { title?: string | null; event_date?: string | null };
    const signupRows = (signupsRes.data as { event: SignupEventRow | SignupEventRow[] | null }[] | null) ?? [];
    const ddayRaces = signupRows
      .map((row) => {
        const ev = Array.isArray(row.event) ? (row.event[0] ?? null) : row.event;
        const title = String(ev?.title ?? "").trim();
        const dateKey = String(ev?.event_date ?? "").slice(0, 10);
        return title && /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? { title, dateKey } : null;
      })
      .filter((r): r is { title: string; dateKey: string } => Boolean(r && r.dateKey >= todayKey))
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.title.localeCompare(b.title, "ko"))
      .slice(0, 8);
    settings = {
      recordsPublic,
      garmin: { connected: Boolean(garminRes.data), connectedAt: garminConn?.connected_at ?? null },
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
      cardStats,
      ddayRaces,
    };
  }

  return jsonOk({
    profile: {
      id: member.id,
      name: member.name,
      crew: crew
        ? {
            id: crew.id,
            name: crew.name,
            color: crew.color,
            tagline: crew.tagline,
            region: crew.region,
            regionCity: crew.regionCity,
            avatarUrl: crew.avatarUrl,
            coverUrl: crew.coverUrl,
          }
        : null,
      team: team ? { name: team.name, color: team.color } : null,
      crewRole: profileRole,
      // 플랫폼 관리자 여부는 본인 또는 플랫폼 관리자(관리 콘솔)에게만 그대로 내려 준다 — 다른 회원 화면·응답에는 노출하지 않는다
      platformRole: viewerIsSelfOrAdmin ? member.platform_role : "member",
      garminConnected: Boolean(garminRes.data),
      bio: member.bio ?? null,
      avatarUrl: member.avatar_url ?? null,
      /** MY CARD 배경·뒷면 카드 배경 사진 (프로필 원 avatarUrl 과 별개 — 없으면 카드 배경·뒷면에 아무 사진도 쓰지 않는다) */
      coverPhotoUrl: member.cover_photo_url ?? null,
      instagramHandle: member.instagram_handle ?? null,
      pbs: {
        pb5k: member.pb_5k ?? null,
        pb10k: member.pb_10k ?? null,
        pbHalf: member.pb_half ?? null,
        pbFull: member.pb_full ?? null,
      },
      featuredPb: normalizeFeaturedPb(member.featured_pb),
      pbDetails,
      social,
      badges,
      cardCustomization,
      /** MY CARD 와 같은 VDOT 요약 (가민 러닝 기록 기준 · 없으면 null) */
      vdot,
      /** MY CARD 마일리지 박스 안 기본 신발 아이콘 툴팁 데이터 (없으면 null) */
      defaultShoe,
      /** 본인에게만 전달 — ⚙ 내 카드 설정 모달 초기값(다른 회원 응답에는 null) */
      settings,
      /** true 공개 / false 비공개 — 프로필 카드에는 개별 러닝 기록을 표시하지 않는다 */
      recordsPublic,
      stats: {
        seasonName: season?.season.name ?? null,
        seasonKm: round2(seasonKm),
        monthKm: round2(monthKm),
        todayKm: round2(todayKm),
        todayCount,
        totalKm: round2(totalKm),
        totalRuns: logs.length,
        avgPace: formatPace(totalSeconds, paceKm),
      },
    },
  });
}
