import type { SupabaseClient } from "@supabase/supabase-js";

import { isDuplicateActivity, type DuplicateCandidate } from "@/lib/activity-import";
import { getCompetitionMembership } from "@/lib/crew-memberships";
import { findActiveSeasonForDate, getSeasonEntry } from "@/lib/data";
import { classifyGarminActivity, evaluateRules, resolveRules, type ActivityCategory } from "@/lib/rules";
import { isoToKstDateKey, todayKstDateKey } from "@/lib/kst";
import { extractLogStartMs } from "@/lib/activity-import";

/**
 * 원스텝(OneStep-Coach) 가민 기록 → 크루원(CrewOne) 1회 동기화
 *
 *  · 원스텝과 크루원은 같은 Supabase 프로젝트의 서로 다른 테이블(members/garmin_*  ↔  crew_*)을 쓴다.
 *    여기서는 원스텝 테이블을 읽기만 한다 (연동 상태·토큰·웹훅 절대 수정 없음).
 *  · 동일인 검증을 통과한 회원만 가져온다:
 *      1) crew_garmin_connections.garmin_user_id 가 같은 경우 (+ 이름·이메일 교차 확인)
 *      2) 크루원 이메일 == 원스텝 invite_email + 이름 일치 (+ 전화번호가 양쪽에 있으면 일치)
 *      3) 이름 일치 + 전화번호(숫자만 비교) 일치
 *    애매하면(후보 2명 이상 · 이름/전화 불일치) 절대 합치지 않고 보류한다.
 *  · 중복 방지: garmin_summary_id UNIQUE + (시작 시각 ±60초 · 거리 ±2%/50m) 비교 (idempotent).
 *  · 개인 마일리지 = 실제 원거리 100%. 시즌 점수만 진행 중 시즌 + 참전 크루 룰 적용 (웹훅 미러).
 */

export type OneStepMemberLite = {
  id: string;
  name: string | null;
  phone: string | null;
  invite_email: string | null;
};

export type CrewMemberIdentity = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
};

export type IdentityMatchResult =
  | { status: "matched"; crewMemberId: string; method: "garmin_user_id" | "email+name" | "phone+name" }
  | { status: "ambiguous" | "mismatch" | "no_member"; reason: string };

function clean(v: unknown): string {
  return String(v ?? "").trim();
}

/** 전화번호 숫자만 — +82 국가번호는 국내 0으로 되돌린다 */
export function normalizePhoneDigits(value: string | null | undefined): string {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("82") && digits.length >= 12) digits = `0${digits.slice(2)}`;
  return digits;
}

function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = clean(a).toLowerCase();
  const y = clean(b).toLowerCase();
  return Boolean(x && y && x === y);
}

function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = clean(a).replace(/\s+/g, "");
  const y = clean(b).replace(/\s+/g, "");
  return Boolean(x && y && x === y);
}

function phonesCompatible(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizePhoneDigits(a);
  const y = normalizePhoneDigits(b);
  if (!x || !y) return true; // 한쪽에 없으면 전화번호로 불일치 판단을 하지 않는다
  return x === y;
}

/**
 * 원스텝 가민 연동 회원 1명 ↔ 크루원 회원 1명을 동일인으로 볼 수 있는지 판정한다 (순수 함수).
 *  · crewGarminMemberByUserId: 크루원 crew_garmin_connections 의 garmin_user_id → member_id 맵
 */
export function resolveOneStepCrewMatch(input: {
  oneStep: OneStepMemberLite;
  garminUserId: string | null;
  crewMembers: CrewMemberIdentity[];
  crewGarminMemberByUserId: Record<string, string>;
}): IdentityMatchResult {
  const { oneStep, garminUserId, crewMembers, crewGarminMemberByUserId } = input;

  // 1) 같은 garmin_user_id 로 크루원 가민 연동이 이미 있는 경우
  if (garminUserId && crewGarminMemberByUserId[garminUserId]) {
    const crewId = crewGarminMemberByUserId[garminUserId];
    const crew = crewMembers.find((m) => m.id === crewId);
    if (!crew) return { status: "mismatch", reason: "가민 연동 회원의 크루원 계정을 찾을 수 없습니다." };
    if (sameName(oneStep.name, crew.name) || sameEmail(oneStep.invite_email, crew.email)) {
      return { status: "matched", crewMemberId: crew.id, method: "garmin_user_id" };
    }
    return {
      status: "mismatch",
      reason: `같은 가민 계정이지만 이름·이메일이 다릅니다 (원스텝 ${oneStep.name ?? "-"} ↔ 크루원 ${crew.name ?? "-"}).`,
    };
  }

  // 2) 이메일 + 이름 일치
  const email = clean(oneStep.invite_email).toLowerCase();
  if (email) {
    const byEmail = crewMembers.filter((m) => sameEmail(m.email, email));
    if (byEmail.length > 1) {
      return { status: "ambiguous", reason: `같은 이메일의 크루원 계정이 ${byEmail.length}개라 자동으로 합치지 않았습니다.` };
    }
    if (byEmail.length === 1) {
      const crew = byEmail[0];
      if (!sameName(oneStep.name, crew.name)) {
        return {
          status: "mismatch",
          reason: `이메일은 같지만 이름이 다릅니다 (원스텝 ${oneStep.name ?? "-"} ↔ 크루원 ${crew.name ?? "-"}).`,
        };
      }
      if (!phonesCompatible(oneStep.phone, crew.phone)) {
        return { status: "mismatch", reason: "이메일·이름은 같지만 전화번호가 달라 자동으로 합치지 않았습니다." };
      }
      return { status: "matched", crewMemberId: crew.id, method: "email+name" };
    }
  }

  // 3) 이름 + 전화번호 일치
  const onePhone = normalizePhoneDigits(oneStep.phone);
  if (onePhone.length >= 10 && clean(oneStep.name)) {
    const byPhone = crewMembers.filter(
      (m) => sameName(m.name, oneStep.name) && normalizePhoneDigits(m.phone) === onePhone,
    );
    if (byPhone.length > 1) {
      return { status: "ambiguous", reason: "이름·전화번호가 같은 크루원 계정이 여러 개입니다." };
    }
    if (byPhone.length === 1) {
      return { status: "matched", crewMemberId: byPhone[0].id, method: "phone+name" };
    }
  }

  return { status: "no_member", reason: "크루원 회원 중 이메일·전화번호·이름이 일치하는 계정이 없습니다." };
}

/**
 * 크루원 회원 1명이 "원스텝에만 가민 연동"된 동일인인지 확인한다 (읽기 전용).
 *  · /me 가민 카드에서 "원스텝 가민 자동 반영 중" 상태와 가민 활동 상세(랩·경로)를
 *    표시하기 위한 용도. 마일리지 적재·설정 변경은 하지 않는다.
 *  · 판정 규칙은 resolveOneStepCrewMatch 와 동일(이메일+이름 · 전화번호+이름, 애매하면 null).
 *  · 원스텝 garmin_connections 에 실제 garmin_user_id 가 있는 회원만 인정한다.
 */
export async function findOneStepGarminAutoLink(
  db: SupabaseClient,
  input: { crewMember: CrewMemberIdentity; oneStepMemberIds: string[] },
): Promise<{ oneStepMemberId: string; garminUserId: string; method: "email+name" | "phone+name" } | null> {
  const ids = Array.from(new Set(input.oneStepMemberIds.map((v) => clean(v)).filter(Boolean)));
  if (ids.length === 0) return null;
  try {
    const [connRes, memRes] = await Promise.all([
      db.from("garmin_connections").select("member_id, garmin_user_id").in("member_id", ids),
      db.from("members").select("id, name, phone, invite_email").in("id", ids),
    ]);
    if (connRes.error || memRes.error) return null;
    const garminByMember = new Map<string, string>();
    for (const row of (connRes.data as { member_id: string | null; garmin_user_id: string | null }[] | null) ?? []) {
      if (row.member_id && row.garmin_user_id) garminByMember.set(row.member_id, row.garmin_user_id);
    }
    for (const m of (memRes.data as (OneStepMemberLite & { id: string })[] | null) ?? []) {
      const garminUserId = garminByMember.get(m.id);
      if (!garminUserId) continue;
      const match = resolveOneStepCrewMatch({
        oneStep: m,
        garminUserId,
        crewMembers: [input.crewMember],
        crewGarminMemberByUserId: {},
      });
      if (match.status === "matched" && match.method !== "garmin_user_id") {
        return { oneStepMemberId: m.id, garminUserId, method: match.method };
      }
    }
    return null;
  } catch {
    return null;
  }
}

/* ── 원스텝 활동 → 크루원 행 변환 ─────────────────────────────── */

type OneStepActivityRow = {
  id: string;
  member_id: string | null;
  garmin_user_id: string | null;
  summary_id: string | null;
  activity_type: string | null;
  activity_name: string | null;
  start_time_utc: string | null;
  duration_seconds: number | null;
  distance_meters: number | string | null;
  raw_payload: unknown;
};

type DetailFallbackRow = {
  summary_id: string | null;
  activity_id: string | null;
  laps: unknown;
  detail_summary: unknown;
  route_points: unknown;
};

export type OneStepCandidate = {
  summaryId: string;
  activityDate: string;
  distanceKm: number;
  durationSeconds: number | null;
  category: ActivityCategory;
  rawActivityType: string | null;
  memo: string;
  startMs: number | null;
  rawPayload: Record<string, unknown>;
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** garmin_activities 원본 행 1개 → 크루원 후보 (러닝이 아니거나 거리 0 이면 null) */
export function buildOneStepCandidate(
  row: OneStepActivityRow,
  detail?: DetailFallbackRow | null,
): OneStepCandidate | null {
  const raw = isRecord(row.raw_payload) ? (row.raw_payload as Record<string, unknown>) : {};
  const category = classifyGarminActivity(
    String(raw.activityType ?? row.activity_type ?? ""),
    String(raw.activityName ?? row.activity_name ?? ""),
  );
  if (!category) return null;
  const distanceRaw = Number(raw.distanceInMeters ?? row.distance_meters);
  if (!Number.isFinite(distanceRaw) || distanceRaw <= 0) return null;
  const distanceKm = round2(distanceRaw / 1000);
  if (!(distanceKm > 0)) return null;

  const startEpoch = Number(raw.startTimeInSeconds);
  let startMs: number | null = null;
  if (Number.isFinite(startEpoch) && startEpoch > 946_684_800 && startEpoch < 4_102_444_800) {
    startMs = startEpoch * 1000;
  } else if (row.start_time_utc) {
    const t = Date.parse(row.start_time_utc);
    if (Number.isFinite(t)) startMs = t;
  }
  const activityDate = startMs != null ? isoToKstDateKey(new Date(startMs).toISOString()) : row.start_time_utc ? isoToKstDateKey(row.start_time_utc) : null;
  if (!activityDate) return null;

  const durRaw = Number(raw.durationInSeconds ?? row.duration_seconds);
  const durationSeconds = Number.isFinite(durRaw) && durRaw > 0 ? Math.round(durRaw) : null;
  const activityName = clean(raw.activityName ?? row.activity_name ?? category) || "Garmin Run";
  const summaryId = clean(row.summary_id);
  if (!summaryId) return null;

  // raw_payload 에 랩·경로가 없는데 garmin_activity_details 에 있으면 붙인다 (원스텝 activity-details 미러)
  const mergedRaw: Record<string, unknown> = { ...raw };
  if (detail) {
    const hasLaps = Array.isArray(mergedRaw.laps) && mergedRaw.laps.length > 0;
    const hasRoute = Array.isArray(mergedRaw.routePoints) && mergedRaw.routePoints.length >= 2;
    if (!hasLaps && Array.isArray(detail.laps) && detail.laps.length > 0) mergedRaw.laps = detail.laps;
    if (!hasRoute && Array.isArray(detail.route_points) && detail.route_points.length >= 2) {
      mergedRaw.routePoints = detail.route_points;
    }
    if (!mergedRaw.activityDetails && isRecord(detail.detail_summary)) {
      mergedRaw.activityDetails = { summary: detail.detail_summary };
    }
    if (!mergedRaw.startTimeInSeconds && startMs != null) mergedRaw.startTimeInSeconds = Math.floor(startMs / 1000);
    if (!mergedRaw.startTimeGMT) mergedRaw.startTimeGMT = new Date(startMs ?? Date.parse(row.start_time_utc ?? new Date().toISOString())).toISOString();
  }

  return {
    summaryId,
    activityDate,
    distanceKm,
    durationSeconds,
    category,
    rawActivityType: raw.activityType != null ? String(raw.activityType) : row.activity_type,
    memo: activityName.slice(0, 120),
    startMs,
    rawPayload: mergedRaw,
  };
}

/* ── 플랜(읽기 전용) ─────────────────────────────────────────── */

export type OneStepPlanActivity = {
  summaryId: string;
  activityDate: string;
  distanceKm: number;
  category: ActivityCategory;
  memo: string;
};

export type OneStepPlanMember = {
  oneStepMemberId: string;
  oneStepName: string;
  email: string | null;
  garminUserId: string | null;
  crewMemberId: string | null;
  crewMemberName: string | null;
  crewGarminConnected: boolean;
  matchMethod: "garmin_user_id" | "email+name" | "phone+name" | null;
  status: "confirmed" | "skipped_no_member" | "skipped_ambiguous" | "skipped_mismatch";
  reason: string | null;
  runningActivityCount: number;
  alreadyImportedCount: number;
  pendingCount: number;
  pendingKm: number;
  pending: OneStepPlanActivity[];
};

export type OneStepImportPlan = {
  generatedAt: string;
  members: OneStepPlanMember[];
  confirmedMemberCount: number;
  confirmedPendingCount: number;
  confirmedPendingKm: number;
};

async function loadOneStepGroups(db: SupabaseClient): Promise<{
  members: OneStepMemberLite[];
  garminUserIdByMember: Map<string, string>;
  activitiesByMember: Map<string, OneStepActivityRow[]>;
  detailsByUserAndSummary: Map<string, DetailFallbackRow>;
}> {
  const [connRes, actRes] = await Promise.all([
    db.from("garmin_connections").select("member_id, garmin_user_id"),
    db
      .from("garmin_activities")
      .select("id, member_id, garmin_user_id, summary_id, activity_type, activity_name, start_time_utc, duration_seconds, distance_meters, raw_payload")
      .order("start_time_utc", { ascending: true })
      .limit(5000),
  ]);
  if (connRes.error) throw new Error(`garmin_connections: ${connRes.error.message}`);
  if (actRes.error) throw new Error(`garmin_activities: ${actRes.error.message}`);

  const activities = (actRes.data as OneStepActivityRow[] | null) ?? [];
  const garminUserIdByMember = new Map<string, string>();
  const memberIds = new Set<string>();
  for (const c of (connRes.data as { member_id: string | null; garmin_user_id: string | null }[] | null) ?? []) {
    if (!c.member_id) continue;
    memberIds.add(c.member_id);
    if (c.garmin_user_id) garminUserIdByMember.set(c.member_id, c.garmin_user_id);
  }
  const activitiesByMember = new Map<string, OneStepActivityRow[]>();
  for (const a of activities) {
    if (!a.member_id) continue;
    memberIds.add(a.member_id);
    if (!garminUserIdByMember.has(a.member_id) && a.garmin_user_id) {
      garminUserIdByMember.set(a.member_id, a.garmin_user_id);
    }
    const list = activitiesByMember.get(a.member_id) ?? [];
    list.push(a);
    activitiesByMember.set(a.member_id, list);
  }

  const ids = Array.from(memberIds);
  const members: OneStepMemberLite[] = [];
  if (ids.length > 0) {
    const { data: memData, error: memErr } = await db
      .from("members")
      .select("id, name, phone, invite_email")
      .in("id", ids);
    if (memErr) throw new Error(`members: ${memErr.message}`);
    for (const m of (memData as OneStepMemberLite[] | null) ?? []) members.push(m);
  }

  // 상세(랩·경로) fallback — 원본 raw_payload 에 없는 경우만 채운다.
  const detailsByUserAndSummary = new Map<string, DetailFallbackRow>();
  const gids = Array.from(new Set(Array.from(garminUserIdByMember.values()).filter(Boolean)));
  if (gids.length > 0) {
    const { data: detData } = await db
      .from("garmin_activity_details")
      .select("summary_id, activity_id, laps, detail_summary, route_points, garmin_user_id")
      .in("garmin_user_id", gids)
      .limit(2000);
    for (const d of (detData as (DetailFallbackRow & { garmin_user_id?: string | null })[] | null) ?? []) {
      if (d.summary_id) detailsByUserAndSummary.set(`${d.garmin_user_id ?? ""}:${d.summary_id}`, d);
      if (d.activity_id) detailsByUserAndSummary.set(`${d.garmin_user_id ?? ""}:${d.activity_id}`, d);
    }
  }

  return { members, garminUserIdByMember, activitiesByMember, detailsByUserAndSummary };
}

type CrewLogLite = {
  id: string;
  activity_date: string | null;
  distance_km: number | string | null;
  raw_payload: unknown;
  garmin_summary_id: string | null;
};

async function loadExistingCrewLogs(
  db: SupabaseClient,
  crewMemberId: string,
  candidates: OneStepCandidate[],
): Promise<CrewLogLite[]> {
  if (candidates.length === 0) return [];
  const dates = candidates.map((c) => c.activityDate).sort();
  const from = new Date(Date.parse(`${dates[0]}T00:00:00Z`) - 2 * 86_400_000).toISOString().slice(0, 10);
  const to = new Date(Date.parse(`${dates[dates.length - 1]}T00:00:00Z`) + 2 * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await db
    .from("crew_mileage_logs")
    .select("id, activity_date, distance_km, raw_payload, garmin_summary_id")
    .eq("member_id", crewMemberId)
    .gte("activity_date", from)
    .lte("activity_date", to)
    .limit(2000);
  if (error) throw new Error(`crew_mileage_logs: ${error.message}`);
  return (data as CrewLogLite[] | null) ?? [];
}

function isCandidateAlreadyImported(candidate: OneStepCandidate, logs: CrewLogLite[]): boolean {
  for (const log of logs) {
    if (log.garmin_summary_id && String(log.garmin_summary_id) === candidate.summaryId) return true;
    const dist = Number(log.distance_km ?? 0);
    if (!(dist > 0) || !log.activity_date) continue;
    const existing: DuplicateCandidate = {
      activityDate: String(log.activity_date).slice(0, 10),
      distanceKm: dist,
      startMs: extractLogStartMs(log.raw_payload),
    };
    if (isDuplicateActivity(existing, { activityDate: candidate.activityDate, distanceKm: candidate.distanceKm, startMs: candidate.startMs })) {
      return true;
    }
  }
  return false;
}

/** 읽기 전용 — 원스텝 가민 연동 회원별 매칭 결과와 가져올 기록 수를 계산한다 */
export async function loadOneStepGarminImportPlan(db: SupabaseClient): Promise<OneStepImportPlan> {
  const [{ members, garminUserIdByMember, activitiesByMember, detailsByUserAndSummary }, crewMemRes, crewConnRes] =
    await Promise.all([
      loadOneStepGroups(db),
      db.from("crew_members").select("id, name, email, phone").eq("join_status", "approved").limit(5000),
      db.from("crew_garmin_connections").select("member_id, garmin_user_id"),
    ]);
  if (crewMemRes.error) throw new Error(`crew_members: ${crewMemRes.error.message}`);
  if (crewConnRes.error) throw new Error(`crew_garmin_connections: ${crewConnRes.error.message}`);
  const crewMembers = (crewMemRes.data as CrewMemberIdentity[] | null) ?? [];
  const crewGarminMemberByUserId: Record<string, string> = {};
  const crewConnectedMemberIds = new Set<string>();
  for (const c of (crewConnRes.data as { member_id: string | null; garmin_user_id: string | null }[] | null) ?? []) {
    if (c.member_id) crewConnectedMemberIds.add(c.member_id);
    if (c.member_id && c.garmin_user_id) crewGarminMemberByUserId[c.garmin_user_id] = c.member_id;
  }

  const today = todayKstDateKey();
  const planMembers: OneStepPlanMember[] = [];

  for (const member of members) {
    const garminUserId = garminUserIdByMember.get(member.id) ?? null;
    const match = resolveOneStepCrewMatch({ oneStep: member, garminUserId, crewMembers, crewGarminMemberByUserId });
    const acts = activitiesByMember.get(member.id) ?? [];
    const candidates: OneStepCandidate[] = [];
    for (const a of acts) {
      const detail = (a.summary_id && detailsByUserAndSummary.get(`${garminUserId ?? ""}:${a.summary_id}`)) || null;
      const c = buildOneStepCandidate(a, detail);
      if (c && c.activityDate <= today) candidates.push(c);
    }

    if (match.status !== "matched") {
      planMembers.push({
        oneStepMemberId: member.id,
        oneStepName: clean(member.name) || "(이름 없음)",
        email: member.invite_email ? String(member.invite_email) : null,
        garminUserId,
        crewMemberId: null,
        crewMemberName: null,
        crewGarminConnected: false,
        matchMethod: null,
        status: match.status === "no_member" ? "skipped_no_member" : match.status === "ambiguous" ? "skipped_ambiguous" : "skipped_mismatch",
        reason: match.reason,
        runningActivityCount: candidates.length,
        alreadyImportedCount: 0,
        pendingCount: 0,
        pendingKm: 0,
        pending: [],
      });
      continue;
    }

    const crew = crewMembers.find((m) => m.id === match.crewMemberId) ?? null;
    const existingLogs = await loadExistingCrewLogs(db, match.crewMemberId, candidates);
    const pending: OneStepCandidate[] = [];
    let already = 0;
    for (const c of candidates) {
      if (isCandidateAlreadyImported(c, existingLogs)) already += 1;
      else pending.push(c);
    }
    planMembers.push({
      oneStepMemberId: member.id,
      oneStepName: clean(member.name) || "(이름 없음)",
      email: member.invite_email ? String(member.invite_email) : null,
      garminUserId,
      crewMemberId: match.crewMemberId,
      crewMemberName: crew?.name ?? null,
      crewGarminConnected: crewConnectedMemberIds.has(match.crewMemberId),
      matchMethod: match.method,
      status: "confirmed",
      reason: null,
      runningActivityCount: candidates.length,
      alreadyImportedCount: already,
      pendingCount: pending.length,
      pendingKm: round2(pending.reduce((s, p) => s + p.distanceKm, 0)),
      pending: pending.map((p) => ({
        summaryId: p.summaryId,
        activityDate: p.activityDate,
        distanceKm: p.distanceKm,
        category: p.category,
        memo: p.memo,
      })),
    });
  }

  planMembers.sort((a, b) => {
    if (a.status === "confirmed" && b.status !== "confirmed") return -1;
    if (a.status !== "confirmed" && b.status === "confirmed") return 1;
    return b.pendingCount - a.pendingCount || a.oneStepName.localeCompare(b.oneStepName, "ko");
  });
  const confirmed = planMembers.filter((m) => m.status === "confirmed");
  return {
    generatedAt: new Date().toISOString(),
    members: planMembers,
    confirmedMemberCount: confirmed.length,
    confirmedPendingCount: confirmed.reduce((s, m) => s + m.pendingCount, 0),
    confirmedPendingKm: round2(confirmed.reduce((s, m) => s + m.pendingKm, 0)),
  };
}

/* ── 실제 적재 ───────────────────────────────────────────────── */

export type OneStepImportMemberResult = {
  oneStepMemberId: string;
  oneStepName: string;
  crewMemberId: string;
  crewMemberName: string;
  matchMethod: string;
  imported: number;
  duplicates: number;
  failed: number;
  importedKm: number;
  error?: string;
};

export type OneStepImportApplyResult = {
  appliedAt: string;
  members: OneStepImportMemberResult[];
  totalImported: number;
  totalDuplicates: number;
  totalFailed: number;
  totalKm: number;
};

/**
 * 확인된 매칭 회원들의 Maybe-pending 원스텝 기록을 crew_mileage_logs 로 적재한다.
 *  · memberIds 를 주면 그 크루원 회원들만 처리 (크루원 member_id 기준).
 *  · 중복·이미 있음 → duplicates 로 집계 (idempotent — 다시 실행해도 안전).
 */
export async function applyOneStepGarminImport(
  db: SupabaseClient,
  options: { crewMemberIds?: string[]; now?: Date } = {},
): Promise<OneStepImportApplyResult> {
  const now = options.now ?? new Date();
  const today = todayKstDateKey(now);
  const plan = await loadOneStepGarminImportPlan(db);
  const filterIds = options.crewMemberIds ? new Set(options.crewMemberIds) : null;
  const targets = plan.members.filter(
    (m) => m.status === "confirmed" && m.crewMemberId && m.pendingCount > 0 && (!filterIds || filterIds.has(m.crewMemberId)),
  );

  // 원본 raw_payload 까지 다시 읽어야 해서 그룹을 한 번 더 불러온다 (플랜은 가벼운 미리보기).
  const { garminUserIdByMember, activitiesByMember, detailsByUserAndSummary } = await loadOneStepGroups(db);

  const memberResults: OneStepImportMemberResult[] = [];
  for (const target of targets) {
    if (!target.crewMemberId) continue;
    const garminUserId = garminUserIdByMember.get(target.oneStepMemberId) ?? target.garminUserId;
    const acts = activitiesByMember.get(target.oneStepMemberId) ?? [];
    const candidates: OneStepCandidate[] = [];
    for (const a of acts) {
      const detail = (a.summary_id && detailsByUserAndSummary.get(`${garminUserId ?? ""}:${a.summary_id}`)) || null;
      const c = buildOneStepCandidate(a, detail);
      if (c && c.activityDate <= today) candidates.push(c);
    }
    const existingLogs = await loadExistingCrewLogs(db, target.crewMemberId, candidates);
    const pending = candidates.filter((c) => !isCandidateAlreadyImported(c, existingLogs));

    const result: OneStepImportMemberResult = {
      oneStepMemberId: target.oneStepMemberId,
      oneStepName: target.oneStepName,
      crewMemberId: target.crewMemberId,
      crewMemberName: target.crewMemberName ?? "",
      matchMethod: target.matchMethod ?? "",
      imported: 0,
      duplicates: candidates.length - pending.length,
      failed: 0,
      importedKm: 0,
    };

    const competition = await getCompetitionMembership(target.crewMemberId).catch(() => null);
    if (!competition) {
      result.failed = pending.length;
      result.error = "대항전 크루 소속이 없어 저장하지 못했습니다.";
      memberResults.push(result);
      continue;
    }
    const compCrewId = competition.crew_id;
    const compTeamId = competition.team_id ?? null;

    for (const c of pending) {
      if (isCandidateAlreadyImported(c, existingLogs)) {
        result.duplicates += 1;
        continue;
      }
      let seasonId: string | null = null;
      let seasonCountedKm: number | null = null;
      try {
        const season = await findActiveSeasonForDate(c.activityDate);
        const entryRow = season ? await getSeasonEntry(season.id, compCrewId) : null;
        if (season && entryRow) {
          const rules = resolveRules(season, entryRow);
          const { data: todaySeasonLogs } = await db
            .from("crew_mileage_logs")
            .select("season_counted_km")
            .eq("member_id", target.crewMemberId)
            .eq("activity_date", c.activityDate)
            .eq("season_id", season.id)
            .not("season_counted_km", "is", null);
          const countedSoFarKm = ((todaySeasonLogs as { season_counted_km: number | string | null }[] | null) ?? []).reduce(
            (sum, row) => sum + Number(row.season_counted_km ?? 0),
            0,
          );
          const evaluation = evaluateRules({
            category: c.category,
            distanceKm: c.distanceKm,
            dateKey: c.activityDate,
            rules,
            creditedSoFarKm: countedSoFarKm,
          });
          seasonCountedKm = evaluation.accepted ? evaluation.creditedKm : 0;
          if (seasonCountedKm > 0) seasonId = season.id;
        }
      } catch (error) {
        console.error("[onestep-garmin-import] season rule evaluation failed", error instanceof Error ? error.message : error);
      }

      const row = {
        crew_id: compCrewId,
        member_id: target.crewMemberId,
        season_id: seasonId,
        team_id: compTeamId,
        activity_date: c.activityDate,
        distance_km: c.distanceKm,
        credited_km: c.distanceKm,
        season_counted_km: seasonCountedKm,
        duration_seconds: c.durationSeconds,
        activity_type: c.category,
        raw_activity_type: c.rawActivityType,
        memo: c.memo,
        source: "garmin",
        garmin_summary_id: c.summaryId,
        verification_status: "garmin_verified",
        rule_note: null,
        raw_payload: { ...c.rawPayload, crewOneImportedFrom: "onestep_garmin" },
        mileage_counted: true,
      };
      const { error: insertErr } = await db.from("crew_mileage_logs").insert(row);
      if (insertErr) {
        if (insertErr.code === "23505") {
          result.duplicates += 1;
        } else {
          console.error("[onestep-garmin-import] insert failed", insertErr.message);
          result.failed += 1;
        }
        continue;
      }
      result.imported += 1;
      result.importedKm = round2(result.importedKm + c.distanceKm);
      existingLogs.push({
        id: `new-${c.summaryId}`,
        activity_date: c.activityDate,
        distance_km: c.distanceKm,
        raw_payload: c.rawPayload,
        garmin_summary_id: c.summaryId,
      });
    }
    memberResults.push(result);
  }

  return {
    appliedAt: now.toISOString(),
    members: memberResults,
    totalImported: memberResults.reduce((s, m) => s + m.imported, 0),
    totalDuplicates: memberResults.reduce((s, m) => s + m.duplicates, 0),
    totalFailed: memberResults.reduce((s, m) => s + m.failed, 0),
    totalKm: round2(memberResults.reduce((s, m) => s + m.importedKm, 0)),
  };
}

/**
 * 크루원 회원 1명용 — 가민 연동 직후 자동 1회 호출. 매칭이 확인된 회원만 가져온다.
 *  · 실패해도 연동 자체를 막지 않도록 예외를 삼키고 결과만 돌려준다.
 */
export async function importOneStepGarminForCrewMember(
  db: SupabaseClient,
  crewMemberId: string,
  now: Date = new Date(),
): Promise<OneStepImportApplyResult | null> {
  try {
    const plan = await loadOneStepGarminImportPlan(db);
    const target = plan.members.find((m) => m.status === "confirmed" && m.crewMemberId === crewMemberId);
    if (!target) return null;
    if (target.pendingCount === 0) {
      return {
        appliedAt: now.toISOString(),
        members: [
          {
            oneStepMemberId: target.oneStepMemberId,
            oneStepName: target.oneStepName,
            crewMemberId,
            crewMemberName: target.crewMemberName ?? "",
            matchMethod: target.matchMethod ?? "",
            imported: 0,
            duplicates: target.alreadyImportedCount,
            failed: 0,
            importedKm: 0,
          },
        ],
        totalImported: 0,
        totalDuplicates: target.alreadyImportedCount,
        totalFailed: 0,
        totalKm: 0,
      };
    }
    return await applyOneStepGarminImport(db, { crewMemberIds: [crewMemberId], now });
  } catch (error) {
    console.error("[onestep-garmin-import] auto import failed", error instanceof Error ? error.message : error);
    return null;
  }
}
