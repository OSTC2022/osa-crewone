import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { MeView, type MyMarathonItem, type MyRecord } from "@/components/me-view";
import { getSession, isApprovedMember, isPendingCrewMember, isPlatformAdmin } from "@/lib/auth";
import { loadMemberBadges } from "@/lib/badges-server";
import { loadShoeBoard } from "@/lib/member-shoes-server";
import { getCurrentSeason, getSeasonLogs, getTeamsByCrew } from "@/lib/data";
import { diffDateKeys, formatKoreanDate, todayKstDateKey } from "@/lib/kst";
import { resolveRules } from "@/lib/rules";
import { isSharedScopeToken } from "@/lib/shared-marathon-scope";
import { resolveReturnTo } from "@/lib/return-to";
import { extractAvgHrFromRaw, extractLapsFromRaw, extractMaxHrFromRaw, type ShareLap } from "@/lib/share-card";
import { extractRoutePointsFromRaw, extractStickerMetricsFromRaw } from "@/lib/run-sticker";
import { extractRunDetailMetaFromRaw } from "@/lib/run-detail";
import { buildMemberStats } from "@/lib/stats";
import { buildMonthlyMemberStats, monthlyRankOf, type MonthlyLogLike } from "@/lib/me-monthly";
import { loadVdotGarminLogs } from "@/lib/garmin-vdot-source";
import { getSuuntoConfig } from "@/lib/suunto";
import { getCorosConfig } from "@/lib/coros";
import { getDb } from "@/lib/supabase";
import { findOneStepGarminAutoLink, importOneStepGarminForCrewMember } from "@/lib/garmin-onestep-import";
import { computeVdotTrainingSummary } from "@/lib/training-vdot";
import type { CrewGarminConnectionRow, CrewMemberRow, CrewMileageLogRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "내 기록" };

type SharedEventRow = {
  id: string;
  title: string;
  event_date: string | null;
  location_label: string | null;
  region: string | null;
  status: string | null;
  detail_url: string | null;
  homepage_url: string | null;
  registration_url: string | null;
};

type SignupRow = {
  event_id: string;
  distances: string[] | null;
};

/** 가민 활동 요약(garmin_activities) — /me 최근 러닝 카드의 부족한 지표 보충용(실제 값만) */
type GarminActivityRow = {
  summary_id: string | null;
  activity_id: string | null;
  raw_payload: unknown;
  start_time_utc: string | null;
  avg_hr: number | null;
  max_hr: number | null;
  calories: number | null;
  device_name: string | null;
  avg_cadence: number | null;
  vo2max: number | null;
};

/** 가민 활동 상세(garmin_activity_details) — 랩 · GPS 경로 · 상세 요약 */
type GarminActivityDetailRow = {
  summary_id: string | null;
  activity_id: string | null;
  laps: unknown;
  route_points: unknown;
  detail_summary: unknown;
  samples_count: number | null;
};

function distanceLabel(d: string): string {
  const raw = String(d ?? "").trim().toLowerCase();
  if (raw === "5km" || raw === "5k") return "5K";
  if (raw === "10km" || raw === "10k") return "10K";
  if (raw === "half" || raw === "21km" || raw === "하프") return "Half";
  if (raw === "full" || raw === "42km" || raw === "풀") return "Full";
  return String(d ?? "");
}

export default async function MePage({
  searchParams,
}: {
  searchParams: Promise<{ garmin?: string; reason?: string; bf?: string; suunto?: string; coros?: string; tab?: string; focus?: string; from?: string; returnTo?: string }>;
}) {
  const sp = await searchParams;
  // /pace(트레이닝 랩)에서 가민 연동을 시작한 회원 — 원스텝 가민 콜백이 /me?garmin=... 으로 돌려보내면
  // 허용 목록(/pace)을 통과한 복귀 쿠키가 있을 때만 /api/me/garmin/return 중계를 거쳐 /pace 로 되돌린다.
  if (sp.garmin) {
    const rawReturn = (await cookies()).get("crew_garmin_return")?.value ?? "";
    let garminReturn = rawReturn;
    try {
      garminReturn = decodeURIComponent(rawReturn);
    } catch {
      // malformed encoding — 원문 그대로 비교
    }
    if (garminReturn === "/pace") {
      const q = new URLSearchParams();
      q.set("garmin", sp.garmin);
      if (sp.bf) q.set("bf", sp.bf);
      if (sp.reason) q.set("reason", sp.reason);
      redirect(`/api/me/garmin/return?${q.toString()}`);
    }
  }
  // MY CARD 3칸 링크로 들어온 포커스 모드(상단 요약·뱃지·시계 카드 숨김 · 목적 페이지만)
  //  · /me?tab=vdot&focus=1 (VDOT) · /me?tab=logs&focus=1 (러닝 기록) · /me?tab=badges&focus=1 (내 뱃지)
  //  · 일반 헤더 [내 기록] (/me) 은 기존 전체 화면 유지
  const focusMode = sp.focus === "1";
  // ← 아이콘 버튼 복귀 경로 — from=home|account|me 또는 안전한 내부 경로 returnTo (누른 곳으로 바로 되돌아가기)
  const returnTo = resolveReturnTo({ from: sp.from, returnTo: sp.returnTo });
  const initialTab: "vdot" | "records" | "badges" =
    sp.tab === "logs" || sp.tab === "records" ? "records" : sp.tab === "badges" ? "badges" : "vdot";
  const suuntoConfigured = getSuuntoConfig().configured;
  const corosConfigured = getCorosConfig().configured;
  const session = await getSession();
  if (!session) redirect("/login?next=/me");
  if (isPendingCrewMember(session)) redirect("/home");
  const { member } = session;
  const crew = session.crew;
  const today = todayKstDateKey();

  const pbInput = {
    pb5k: member.pb_5k ?? "",
    pb10k: member.pb_10k ?? "",
    pbHalf: member.pb_half ?? "",
    pbFull: member.pb_full ?? "",
  };

  // 무소속 회원·가입 승인 대기 회원 — 가민 기록이 없으므로 VDOT는 안내만 보여주고 계정 설정은 /account 로 안내
  if (!crew || !isApprovedMember(member)) {
    const placeholderCrew = {
      id: "",
      name:
        member.join_status === "pending" && crew
          ? `${crew.name} · 승인 대기`
          : crew
            ? `${crew.name} · 승인 대기`
            : "무소속",
      color: crew?.color ?? "#2563eb",
    };
    const vdot = computeVdotTrainingSummary({ garminLogs: [], today });
    return (
      <MeView
        today={today}
        crewless
        member={{ name: member.name, crewRole: member.crew_role, platformRole: member.platform_role }}
        crew={placeholderCrew}
        team={null}
        garmin={{ connected: false, connectedAt: null, garminUserId: null }}
        suunto={{ configured: suuntoConfigured, connected: false, username: null, connectedAt: null }}
        suuntoBanner={sp.suunto ? { status: sp.suunto, reason: sp.reason ?? "" } : null}
        coros={{ configured: corosConfigured, connected: false, connectedAt: null }}
        corosBanner={sp.coros ? { status: sp.coros, reason: sp.reason ?? "" } : null}
        season={null}
        summary={{ totalKm: 0, runCount: 0, rank: null, memberCount: 0 }}
        records={[]}
        recordsPublic={member.records_public !== false}
        badges={[]}
        monthKm={0}
        monthlySummary={null}
        banner={null}
        vdot={vdot}
        marathons={[]}
        initialTab={initialTab}
        focusMode={focusMode}
        returnTo={returnTo}
        pb={{
          featuredPb: member.featured_pb ?? "full",
          pb5k: pbInput.pb5k,
          pb10k: pbInput.pb10k,
          pbHalf: pbInput.pbHalf,
          pbFull: pbInput.pbFull,
        }}
      />
    );
  }

  // 가민 과거 기록 불러오기(백필) UI — 기본 비노출. Enterprise Access 전환 시 CREWHUB_GARMIN_BACKFILL_UI=1 로 노출.
  const garminBackfillEnabled = process.env.CREWHUB_GARMIN_BACKFILL_UI === "1";
  const db = getDb();
  // 가민 연동 직후(원스텝 가민 콜백 복귀 ?garmin=connected) — 원스텝에 쌓여 있던 가민 기록 중
  // 동일인으로 확인된 회원의 기록을 1회 자동으로 가져온다. (idempotent · 실패해도 화면은 정상)
  let oneStepImported: number | null = null;
  if (sp.garmin === "connected") {
    try {
      const imported = await importOneStepGarminForCrewMember(db, member.id);
      if (imported && imported.totalImported > 0) oneStepImported = imported.totalImported;
    } catch (error) {
      console.error("[me] onestep garmin auto import failed", error instanceof Error ? error.message : error);
    }
  }
  // 현재 시즌을 포함해 서로 독립인 조회를 1차 병렬로 시작 (기존: getCurrentSeason() 순차 대기)
  const [current, teams, membersRes, connRes, suuntoRes, corosRes, myLogsRes, signupsRes, vdotSource, badgeTask, shoeBoardTask] = await Promise.all([
    getCurrentSeason(),
    getTeamsByCrew(crew.id),
    // 랭킹 계산에 필요한 최소 컬럼만 — 아바타 URL 등 무거운 필드 제외
    db
      .from("crew_members")
      .select("id, crew_id, name, team_id")
      .eq("crew_id", crew.id)
      .eq("join_status", "approved")
      .order("created_at", { ascending: true }),
    db
      .from("crew_garmin_connections")
      .select("garmin_user_id, connected_at, permissions")
      .eq("member_id", member.id)
      .maybeSingle(),
    // 순토(Suunto Cloud API) 연동 상태 — 테이블이 아직 없을 수 있어 null 로 안전 처리
    db
      .from("crew_suunto_connections")
      .select("suunto_username, connected_at, last_synced_at")
      .eq("member_id", member.id)
      .maybeSingle(),
    // 코로스(COROS Open API) 연동 상태 — 테이블이 아직 없을 수 있어 null 로 안전 처리
    db
      .from("crew_coros_connections")
      .select("coros_open_id, connected_at, last_synced_at")
      .eq("member_id", member.id)
      .maybeSingle(),
    db
      .from("crew_mileage_logs")
      .select("id, season_id, team_id, activity_date, distance_km, credited_km, duration_seconds, activity_type, source, verification_status, rule_note, memo, created_at, mileage_counted, garmin_summary_id, shoe_id, raw_payload")
      .eq("member_id", member.id)
      .order("activity_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(120),
    db
      .from("crew_shared_marathon_signups")
      .select("event_id, distances, created_at")
      .eq("member_id", member.id)
      .order("created_at", { ascending: false })
      .limit(50),
    // VDOT·훈련 페이스 — 다른 조회와 병렬로 수집 (연동 시점 제한 없음)
    loadVdotGarminLogs(db, member),
    // 크루원 50종 뱃지 판정 — 가민 연동 · 공식 기록 · 마일리지로그 · 출석·게시글·팔로워·챌린지 병렬 조회
    loadMemberBadges(db, { id: member.id, crew_id: crew.id, team_id: member.team_id }, today),
    // 👟 내 신발장 — 신발 목록 + 연결된 기록 distance_km 합계(원거리 100%) → 수명 게이지
    loadShoeBoard(db, member.id),
  ]);
  const season = current?.season ?? null;
  const seasonPhase = current?.phase ?? null;
  const entry = current?.entries.find((e) => e.crew_id === crew.id) ?? null;
  const members = (membersRes.data as CrewMemberRow[] | null) ?? [];

  const conn = (connRes.data as Pick<CrewGarminConnectionRow, "garmin_user_id" | "connected_at" | "permissions"> | null) ?? null;
  const suuntoConn =
    (suuntoRes.data as { suunto_username: string; connected_at: string; last_synced_at: string | null } | null) ?? null;
  const suuntoState = {
    configured: suuntoConfigured,
    connected: Boolean(suuntoConn),
    username: suuntoConn?.suunto_username ?? null,
    connectedAt: suuntoConn?.connected_at ?? null,
  };
  const corosConn =
    (corosRes.data as { coros_open_id: string; connected_at: string; last_synced_at: string | null } | null) ?? null;
  const corosState = {
    configured: corosConfigured,
    connected: Boolean(corosConn),
    connectedAt: corosConn?.connected_at ?? null,
  };
  const signups = (signupsRes.data as SignupRow[]) ?? [];
  const eventIds = Array.from(new Set(signups.map((s) => s.event_id).filter(Boolean)));

  // 원스텝에만 가민이 연동된 회원 — 동일인으로 확인되면 /me 가민 카드에 "원스텝 가민 자동 반영 중"을
  // 표시하고, 가민 활동 상세(랩·경로·심박)도 같은 garmin_user_id 로 읽을 수 있게 한다. (읽기 전용)
  const oneStepAutoLink =
    !conn && vdotSource.oneStepMemberIds.length > 0
      ? await findOneStepGarminAutoLink(db, {
          crewMember: {
            id: member.id,
            name: member.name ?? null,
            email: member.email ?? null,
            phone: member.phone ?? null,
          },
          oneStepMemberIds: vdotSource.oneStepMemberIds,
        })
      : null;
  const garminUserIdForDisplay = conn?.garmin_user_id ?? oneStepAutoLink?.garminUserId ?? null;

  // 2차 — 시즌 기록 · 가민 백필 상태 · 대회 일정 · 가민 활동/상세(랩·경로·기기명 등)를 한 번에 병렬 조회
  //  · 진행 중인 시즌이 없을 때 /me 상단 3칸에 보여 줄 '이번 달' 지표용 크루 이번 달 기록도 함께 읽는다.
  const monthKey = today.slice(0, 7);
  const [seasonLogs, bfResult, eventResult, garminActivitiesRes, garminDetailsRes, monthlyLogsRes] = await Promise.all([
    season ? getSeasonLogs(season, crew.id) : Promise.resolve([] as CrewMileageLogRow[]),
    conn?.garmin_user_id
      ? db
          .from("garmin_backfill_log")
          .select("status, message, requested_at")
          .eq("garmin_user_id", conn.garmin_user_id)
          .eq("summary_type", "activities")
          .order("requested_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    eventIds.length > 0
      ? db
          .from("crew_shared_marathons")
          .select("id, title, event_date, location_label, region, status, detail_url, homepage_url, registration_url")
          .in("id", eventIds)
      : Promise.resolve({ data: null, error: null }),
    // 최근 러닝 카드용 — 가민 활동 요약(랩·심박·케이던스·칼로리·기기명·시작 시각)을 summary_id 로 매칭한다
    garminUserIdForDisplay
      ? db
          .from("garmin_activities")
          .select("summary_id, activity_id, raw_payload, start_time_utc, avg_hr, max_hr, calories, device_name, avg_cadence, vo2max")
          .eq("garmin_user_id", garminUserIdForDisplay)
          .order("start_time_utc", { ascending: false })
          .limit(300)
      : Promise.resolve({ data: null, error: null }),
    // 가민 활동 상세 — 랩(laps) · GPS 경로(route_points) · 상세 요약(detail_summary). 테이블이 없어도 안전하게 null 처리
    garminUserIdForDisplay
      ? db
          .from("garmin_activity_details")
          .select("summary_id, activity_id, laps, route_points, detail_summary, samples_count")
          .eq("garmin_user_id", garminUserIdForDisplay)
          .order("updated_at", { ascending: false })
          .limit(300)
      : Promise.resolve({ data: null, error: null }),
    !season
      ? db
          .from("crew_mileage_logs")
          .select("member_id, activity_date, distance_km, credited_km")
          .eq("crew_id", crew.id)
          .gte("activity_date", `${monthKey}-01`)
      : Promise.resolve({ data: null, error: null }),
  ]);

  // 과거 가민 기록 불러오기(백필) 최근 요청 상태 — garmin_backfill_log 의 최신 행
  let garminBackfill: { status: string; message: string | null; requestedAt: string | null } | null = null;
  if (conn?.garmin_user_id) {
    const bfError = bfResult.error as { code?: string; message?: string } | null;
    const bfRow = bfResult.data as { status: string; message: string | null; requested_at: string | null } | null;
    if (bfError) {
      if (bfError.code !== "42P01" && bfError.code !== "PGRST205") {
        console.warn("[me] garmin_backfill_log lookup failed", bfError.message);
      }
    } else if (bfRow) {
      garminBackfill = { status: bfRow.status, message: bfRow.message, requestedAt: bfRow.requested_at };
    }
  }
  const team = teams.find((t) => t.id === member.team_id) ?? null;
  const memberStats = buildMemberStats({ members, logs: seasonLogs });
  const myStat = memberStats.find((s) => s.member.id === member.id);
  const myRank = memberStats.findIndex((s) => s.member.id === member.id) + 1;
  const rules = season ? resolveRules(season, entry) : null;
  const vdot = computeVdotTrainingSummary({ garminLogs: vdotSource.logs, today });

  // 진행 중인 시즌이 없을 때 — 시즌(0) 대신 이번 달 실제 기록(crew_mileage_logs)으로 상단 3칸을 채운다
  const monthlySummary = season
    ? null
    : (() => {
        const monthlyLogs = ((monthlyLogsRes as { data?: MonthlyLogLike[] | null }).data ?? []) as MonthlyLogLike[];
        const stats = buildMonthlyMemberStats({ members, logs: monthlyLogs, monthKey });
        const mine = stats.find((s) => s.memberId === member.id);
        return {
          monthKey,
          km: mine?.km ?? 0,
          runCount: mine?.runCount ?? 0,
          rank: monthlyRankOf(stats, member.id),
          memberCount: members.length,
        };
      })();

  // 크루원 50종 뱃지 — 공식 인증 기록 · 가민 연동 · 러닝 로그 · 커뮤니티 실데이터로 즉시 판정
  const { badges, summary: badgeSummary } = badgeTask;

  // 최근 러닝 3장 카드용 — 가민 raw_payload · garmin_activities · garmin_activity_details 에서 실제 값만 꺼내 records 에 붙인다
  //  우선순위: crew_mileage_logs.raw_payload → garmin_activity_details → garmin_activities (없으면 null/[])
  const garminActivityMap = new Map<string, GarminActivityRow>();
  for (const row of (garminActivitiesRes.data as GarminActivityRow[] | null) ?? []) {
    if (row.summary_id) garminActivityMap.set(String(row.summary_id), row);
    if (row.activity_id) garminActivityMap.set(String(row.activity_id), row);
  }
  const garminDetailMap = new Map<string, GarminActivityDetailRow>();
  for (const row of (garminDetailsRes.data as GarminActivityDetailRow[] | null) ?? []) {
    if (row.summary_id) garminDetailMap.set(String(row.summary_id), row);
    if (row.activity_id) garminDetailMap.set(String(row.activity_id), row);
  }
  const garminLapMap = new Map<string, ShareLap[]>();
  for (const row of (garminActivitiesRes.data as GarminActivityRow[] | null) ?? []) {
    const laps = extractLapsFromRaw(row.raw_payload);
    if (laps.length === 0) continue;
    if (row.summary_id) garminLapMap.set(String(row.summary_id), laps);
    if (row.activity_id) garminLapMap.set(String(row.activity_id), laps);
  }
  const garminDetailLapMap = new Map<string, ShareLap[]>();
  for (const row of (garminDetailsRes.data as GarminActivityDetailRow[] | null) ?? []) {
    const laps = extractLapsFromRaw({ laps: row.laps });
    if (laps.length === 0) continue;
    if (row.summary_id) garminDetailLapMap.set(String(row.summary_id), laps);
    if (row.activity_id) garminDetailLapMap.set(String(row.activity_id), laps);
  }
  const garminRouteMap = new Map<string, ReturnType<typeof extractRoutePointsFromRaw>>();
  for (const row of (garminDetailsRes.data as GarminActivityDetailRow[] | null) ?? []) {
    const pts = extractRoutePointsFromRaw({ routePoints: row.route_points });
    if (pts.length < 2) continue;
    if (row.summary_id) garminRouteMap.set(String(row.summary_id), pts);
    if (row.activity_id) garminRouteMap.set(String(row.activity_id), pts);
  }
  const myRecords: MyRecord[] = ((myLogsRes.data as (CrewMileageLogRow & { raw_payload?: unknown })[] | null) ?? []).map(
    ({ raw_payload, ...rest }) => {
      const key = rest.garmin_summary_id ? String(rest.garmin_summary_id) : "";
      const act = key ? (garminActivityMap.get(key) ?? null) : null;
      const detail = key ? (garminDetailMap.get(key) ?? null) : null;
      const detailSummary = detail?.detail_summary ?? null;
      const meta = extractRunDetailMetaFromRaw(raw_payload);
      const actMeta = extractRunDetailMetaFromRaw(act?.raw_payload ?? null);
      const detailMeta = extractRunDetailMetaFromRaw(detailSummary);

      const payloadLaps = extractLapsFromRaw(raw_payload);
      const laps =
        payloadLaps.length > 0
          ? payloadLaps
          : key
            ? (garminDetailLapMap.get(key) ?? garminLapMap.get(key) ?? [])
            : [];
      const metrics = extractStickerMetricsFromRaw(raw_payload);
      const payloadRoute = extractRoutePointsFromRaw(raw_payload);
      const routePoints = payloadRoute.length >= 2 ? payloadRoute : key ? (garminRouteMap.get(key) ?? []) : [];

      const avgHr = extractAvgHrFromRaw(raw_payload) ?? extractAvgHrFromRaw(act?.raw_payload) ?? (act?.avg_hr != null ? Math.round(Number(act.avg_hr)) : null) ?? extractAvgHrFromRaw(detailSummary);
      const maxHr = extractMaxHrFromRaw(raw_payload) ?? extractMaxHrFromRaw(act?.raw_payload) ?? (act?.max_hr != null ? Math.round(Number(act.max_hr)) : null) ?? extractMaxHrFromRaw(detailSummary);
      const cadenceSpm =
        metrics.cadenceSpm ??
        (act?.avg_cadence != null && Number(act.avg_cadence) > 0 ? Math.round(Number(act.avg_cadence)) : null) ??
        extractStickerMetricsFromRaw(detailSummary).cadenceSpm;
      const caloriesKcal =
        metrics.caloriesKcal ??
        (act?.calories != null && Number(act.calories) > 0 ? Math.round(Number(act.calories)) : null) ??
        extractStickerMetricsFromRaw(detailSummary).caloriesKcal;
      const detailMetrics = extractStickerMetricsFromRaw(detailSummary);
      const vo2 = meta.vo2max ?? actMeta.vo2max ?? (act?.vo2max != null && Number(act.vo2max) >= 10 ? Number(act.vo2max) : null) ?? detailMeta.vo2max;
      const startTime = meta.startTimeIso ?? actMeta.startTimeIso ?? (act?.start_time_utc ? String(act.start_time_utc) : null) ?? detailMeta.startTimeIso;
      const deviceName = meta.deviceName ?? actMeta.deviceName ?? act?.device_name ?? detailMeta.deviceName;
      const steps = meta.steps ?? actMeta.steps ?? detailMeta.steps;
      const trainingEffect = meta.trainingEffect ?? detailMeta.trainingEffect;
      const trainingEffectLabel = meta.trainingEffectLabel ?? detailMeta.trainingEffectLabel;

      return {
        ...rest,
        avg_hr: avgHr,
        max_hr: maxHr,
        cadence_spm: cadenceSpm,
        calories_kcal: caloriesKcal,
        elevation_gain_m: metrics.elevationGainM ?? detailMetrics.elevationGainM,
        elevation_loss_m: metrics.elevationLossM ?? detailMetrics.elevationLossM,
        laps,
        route_points: routePoints,
        start_time: startTime,
        device_name: deviceName,
        steps,
        vo2max: vo2,
        training_effect: trainingEffect,
        training_effect_label: trainingEffectLabel,
      };
    },
  );

  const eventRows = (eventResult.data as SharedEventRow[] | null) ?? [];
  const eventMap = new Map(eventRows.map((e) => [e.id, e]));
  const marathons: MyMarathonItem[] = signups
    .map((s) => {
      const ev = eventMap.get(s.event_id);
      if (!ev) return null;
      const dateKey = ev.event_date ? String(ev.event_date).slice(0, 10) : "";
      const past = dateKey ? dateKey < today : false;
      const diff = dateKey ? diffDateKeys(today, dateKey) : null;
      const ddayLabel = past ? null : diff === 0 ? "D-DAY" : diff !== null ? `D-${Math.max(0, diff)}` : null;
      return {
        id: ev.id,
        title: ev.title,
        eventDate: dateKey,
        dateLabel: dateKey ? formatKoreanDate(dateKey) : "날짜 미정",
        region: ev.region ?? null,
        location: ev.location_label ?? null,
        distances: (s.distances ?? []).filter((d) => !isSharedScopeToken(d)).map(distanceLabel),
        status: past ? "past" : (ev.status ?? "upcoming"),
        ddayLabel,
        detailUrl: ev.detail_url ?? ev.homepage_url ?? ev.registration_url ?? null,
      } satisfies MyMarathonItem;
    })
    .filter((m): m is MyMarathonItem => m !== null)
    .sort((a, b) => {
      if (a.status === "past" && b.status !== "past") return 1;
      if (a.status !== "past" && b.status === "past") return -1;
      return a.status === "past" ? b.eventDate.localeCompare(a.eventDate) : a.eventDate.localeCompare(b.eventDate);
    });

  return (
    <MeView
      today={today}
      member={{
        name: member.name,
        crewRole: member.crew_role,
        platformRole: member.platform_role,
      }}
      crew={{ id: crew.id, name: crew.name, color: crew.color }}
      team={team ? { name: team.name, color: team.color } : null}
      garmin={
        conn
          ? {
              connected: true,
              connectedAt: conn.connected_at,
              garminUserId: conn.garmin_user_id,
              backfill: garminBackfill,
            }
          : {
              connected: false,
              connectedAt: null,
              garminUserId: null,
              backfill: null,
              oneStepAutoLinked: Boolean(oneStepAutoLink),
            }
      }
      season={
        season && rules
          ? {
              id: season.id,
              name: season.name,
              startDate: season.start_date,
              endDate: season.end_date,
              joined: Boolean(entry),
              phase: seasonPhase ?? "ended",
              startsAt: season.starts_at,
              endsAt: season.ends_at,
              rules: {
                allowedTypes: rules.allowedTypes,
                minDistanceKm: rules.minDistanceKm,
                dailyMaxKm: rules.dailyMaxKm,
                weekendBonusMultiplier: rules.weekendBonusMultiplier,
              },
            }
          : null
      }
      summary={{
        totalKm: myStat?.totalKm ?? 0,
        runCount: myStat?.runCount ?? 0,
        rank: myStat && myStat.totalKm > 0 ? myRank : null,
        memberCount: memberStats.length,
      }}
      monthlySummary={monthlySummary}
      records={myRecords}
      recordsPublic={member.records_public !== false}
      badges={badges}
      monthKm={badgeSummary.monthKm}
      isAdmin={isPlatformAdmin(member) || member.crew_role === "owner"}
      banner={sp.garmin ? { status: sp.garmin, reason: sp.reason ?? "", bf: sp.bf ?? "", oneStepImported } : null}
      suunto={suuntoState}
      suuntoBanner={sp.suunto ? { status: sp.suunto, reason: sp.reason ?? "" } : null}
      coros={corosState}
      corosBanner={sp.coros ? { status: sp.coros, reason: sp.reason ?? "" } : null}
      garminBackfillEnabled={garminBackfillEnabled}
      vdot={vdot}
      marathons={marathons}
      initialTab={initialTab}
      focusMode={focusMode}
      returnTo={returnTo}
      initialShoeBoard={shoeBoardTask}
      pb={{
        featuredPb: member.featured_pb ?? "full",
        pb5k: pbInput.pb5k,
        pb10k: pbInput.pb10k,
        pbHalf: pbInput.pbHalf,
        pbFull: pbInput.pbFull,
      }}
    />
  );
}
