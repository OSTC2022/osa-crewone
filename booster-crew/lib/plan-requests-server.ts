import type { SupabaseClient } from "@supabase/supabase-js";

import { addDaysToDateKey } from "@/lib/kst";
import {
  MAX_STORED_PLAN_REQUESTS,
  MEMBER_SEARCH_LIMIT,
  PLAN_REQUESTS_SETTING_KEY,
  RECENT_MILEAGE_WINDOW_DAYS,
  addPlanRequestToList,
  memberAgeFromBirth,
  memberGenderFromDigit,
  memberPbFromFields,
  normalizeStoredPlanRequests,
  planRequestsSettingValue,
  recentWeeklyKmFromLogs,
  removePlanRequestFromList,
  searchPlanRequestMembers,
  type MemberSearchItem,
  type PlanRequestAdminItem,
  type PlanRequestMemberProfile,
  type PlanRequestRecord,
} from "@/lib/plan-requests";
import { isDbConfigured } from "@/lib/supabase";

/**
 * 크루원 — 「간편 스케줄 신청」 서버 저장소 (서버 전용 · service role)
 *
 *  · 저장 위치: 이미 운영 중인 플랫폼 설정 테이블 crew_site_settings
 *      key = "training_plan_requests" · value = { version: 1, requests: PlanRequestRecord[] }
 *    → 새 테이블·마이그레이션이 필요 없다. crew_site_settings 는 RLS ON + anon/authenticated 권한 회수 상태라
 *      서버만 읽고 쓴다 (lib/strength-guide-overrides-server.ts · lib/platform-settings.ts 와 같은 방식).
 *  · 신청 접수(공개 POST) · 관리자 목록/삭제 · 관리자 회원 연관검색(이름·크루·이메일 + PB·주간 마일리지·나이·성별).
 *  · 저장소에 닿지 못하면(테이블 미존재 · 환경변수 없음 · 네트워크 오류) throw 하지 않고
 *    storage: "unavailable" 또는 사람이 읽을 수 있는 503 안내를 돌려준다.
 */

const STORAGE_UNAVAILABLE_MESSAGE = "스케줄 신청 저장소에 지금 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요.";

type DbErrorLike = { code?: string | null; message?: string | null } | null | undefined;

function isMissingTableError(error: DbErrorLike): boolean {
  const code = error?.code ?? "";
  return code === "42P01" || code === "PGRST205";
}

/* ------------------------------------------------------------------ */
/*  신청서 저장소                                                       */
/* ------------------------------------------------------------------ */

export type PlanRequestsLoad = {
  requests: PlanRequestRecord[];
  /** "db" = crew_site_settings 에서 읽음 · "unavailable" = 저장소에 닿지 못함 */
  storage: "db" | "unavailable";
};

export async function loadStoredPlanRequests(db: SupabaseClient): Promise<PlanRequestsLoad> {
  try {
    const { data, error } = await db
      .from("crew_site_settings")
      .select("value")
      .eq("key", PLAN_REQUESTS_SETTING_KEY)
      .maybeSingle();
    if (error) {
      if (!isMissingTableError(error)) {
        console.error("[plan-requests] load failed", error.code, error.message);
      }
      return { requests: [], storage: "unavailable" };
    }
    return {
      requests: normalizeStoredPlanRequests((data as { value?: unknown } | null)?.value),
      storage: "db",
    };
  } catch (error) {
    console.error("[plan-requests] load failed", error instanceof Error ? error.message : error);
    return { requests: [], storage: "unavailable" };
  }
}

type WriteOutcome = { ok: true } | { ok: false; code: string | null; message: string };

async function writeStoredPlanRequests(db: SupabaseClient, list: PlanRequestRecord[]): Promise<WriteOutcome> {
  const { error } = await db.from("crew_site_settings").upsert(
    {
      key: PLAN_REQUESTS_SETTING_KEY,
      value: planRequestsSettingValue(list),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" },
  );
  if (error) return { ok: false, code: error.code ?? null, message: error.message };
  return { ok: true };
}

export type AppendPlanRequestResult =
  | { ok: true; count: number; dropped: number }
  | { ok: false; status: number; error: string };

/** 신청서 1건 저장 — 최신이 맨 앞, 상한(300건) 초과 시 오래된 신청서부터 자동 정리 */
export async function appendStoredPlanRequest(
  db: SupabaseClient,
  record: PlanRequestRecord,
): Promise<AppendPlanRequestResult> {
  if (!isDbConfigured()) return { ok: false, status: 503, error: STORAGE_UNAVAILABLE_MESSAGE };
  try {
    const current = await loadStoredPlanRequests(db);
    if (current.storage !== "db") return { ok: false, status: 503, error: STORAGE_UNAVAILABLE_MESSAGE };
    const { list, dropped } = addPlanRequestToList(current.requests, record, MAX_STORED_PLAN_REQUESTS);
    const saved = await writeStoredPlanRequests(db, list);
    if (!saved.ok) {
      console.error("[plan-requests] save failed", saved.code, saved.message);
      return { ok: false, status: 503, error: STORAGE_UNAVAILABLE_MESSAGE };
    }
    return { ok: true, count: list.length, dropped };
  } catch (error) {
    console.error("[plan-requests] save threw", error instanceof Error ? error.message : error);
    return { ok: false, status: 503, error: STORAGE_UNAVAILABLE_MESSAGE };
  }
}

export type DeletePlanRequestResult =
  | { ok: true; removed: boolean; count: number }
  | { ok: false; status: number; error: string };

/** 신청서 1건 삭제(하드 삭제) — 없으면 removed:false */
export async function deleteStoredPlanRequest(
  db: SupabaseClient,
  id: string,
): Promise<DeletePlanRequestResult> {
  if (!isDbConfigured()) return { ok: false, status: 503, error: STORAGE_UNAVAILABLE_MESSAGE };
  const cleanId = String(id ?? "").trim().slice(0, 80);
  if (!cleanId) return { ok: false, status: 400, error: "삭제할 신청서를 찾을 수 없어요." };
  try {
    const current = await loadStoredPlanRequests(db);
    if (current.storage !== "db") return { ok: false, status: 503, error: STORAGE_UNAVAILABLE_MESSAGE };
    const { list, removed } = removePlanRequestFromList(current.requests, cleanId);
    if (!removed) return { ok: true, removed: false, count: list.length };
    const saved = await writeStoredPlanRequests(db, list);
    if (!saved.ok) {
      console.error("[plan-requests] delete save failed", saved.code, saved.message);
      return { ok: false, status: 503, error: STORAGE_UNAVAILABLE_MESSAGE };
    }
    return { ok: true, removed: true, count: list.length };
  } catch (error) {
    console.error("[plan-requests] delete threw", error instanceof Error ? error.message : error);
    return { ok: false, status: 503, error: STORAGE_UNAVAILABLE_MESSAGE };
  }
}

/* ------------------------------------------------------------------ */
/*  회원 프로필 (관리자 연관검색 · 불러오기)                             */
/* ------------------------------------------------------------------ */

type MemberProfileRow = {
  id: string;
  name: string;
  crew_id: string | null;
  email: string | null;
  join_status: string | null;
  pb_5k: string | null;
  pb_10k: string | null;
  pb_half: string | null;
  pb_full: string | null;
  birth_date6: string | null;
  gender_digit: string | null;
};

const MEMBER_PROFILE_COLUMNS =
  "id, name, crew_id, email, join_status, pb_5k, pb_10k, pb_half, pb_full, birth_date6, gender_digit";

type CrewMembershipRow = { member_id: string; crew_id: string; join_status: string | null };

async function loadCrewNameMap(db: SupabaseClient, crewIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const ids = Array.from(new Set(crewIds.filter(Boolean)));
  if (ids.length === 0) return map;
  const { data, error } = await db.from("crews").select("id, name").in("id", ids);
  if (error) {
    console.warn("[plan-requests] crews lookup", error.message);
    return map;
  }
  for (const row of (data as { id: string; name: string }[] | null) ?? []) map.set(row.id, row.name);
  return map;
}

/** 회원별 소속 크루 이름 — crew_memberships 우선(승인 소속), 없으면 crew_members.crew_id 폴백 */
async function loadMemberCrewMap(
  db: SupabaseClient,
  members: Array<{ id: string; crew_id: string | null }>,
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const memberIds = members.map((m) => m.id);
  const crewIds = new Set<string>();
  const membershipByMember = new Map<string, string[]>();
  if (memberIds.length > 0) {
    try {
      const { data, error } = await db
        .from("crew_memberships")
        .select("member_id, crew_id, join_status, is_primary")
        .in("member_id", memberIds)
        .order("is_primary", { ascending: false });
      if (error) {
        if (!isMissingTableError(error)) console.warn("[plan-requests] memberships lookup", error.message);
      } else {
        const rows = (data as Array<CrewMembershipRow & { is_primary?: boolean | null }> | null) ?? [];
        for (const row of rows) {
          if ((row.join_status ?? "approved") !== "approved") continue;
          crewIds.add(row.crew_id);
          const list = membershipByMember.get(row.member_id) ?? [];
          if (!list.includes(row.crew_id)) list.push(row.crew_id);
          membershipByMember.set(row.member_id, list);
        }
      }
    } catch {
      // 폴백으로 진행
    }
  }
  for (const m of members) if (m.crew_id) crewIds.add(m.crew_id);
  const crewNames = await loadCrewNameMap(db, Array.from(crewIds));
  for (const m of members) {
    const ids = membershipByMember.get(m.id) ?? [];
    const names: string[] = [];
    for (const cid of ids) {
      const name = crewNames.get(cid);
      if (name && !names.includes(name)) names.push(name);
    }
    if (names.length === 0 && m.crew_id) {
      const fallback = crewNames.get(m.crew_id);
      if (fallback) names.push(fallback);
    }
    out.set(m.id, names);
  }
  return out;
}

/** 회원 id 목록 → 최근 7일(KST 오늘 포함) 마일리지 합계 map */
async function loadRecentWeeklyKmMap(
  db: SupabaseClient,
  memberIds: string[],
  todayKey: string,
): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  const ids = Array.from(new Set(memberIds.filter(Boolean)));
  if (ids.length === 0) return out;
  const start = addDaysToDateKey(todayKey, -(RECENT_MILEAGE_WINDOW_DAYS - 1));
  const logsByMember = new Map<string, Array<{ activity_date: string | null; distance_km: number | string | null }>>();
  try {
    const { data, error } = await db
      .from("crew_mileage_logs")
      .select("member_id, activity_date, distance_km")
      .in("member_id", ids)
      .gte("activity_date", start)
      .lte("activity_date", todayKey)
      .limit(5000);
    if (!error) {
      const rows = (data as Array<{ member_id: string; activity_date: string | null; distance_km: number | string | null }> | null) ?? [];
      for (const row of rows) {
        const list = logsByMember.get(row.member_id) ?? [];
        list.push(row);
        logsByMember.set(row.member_id, list);
      }
    }
  } catch {
    // 주간 마일리지는 없으면 빈칸 유지
  }
  for (const id of ids) out.set(id, recentWeeklyKmFromLogs(logsByMember.get(id) ?? [], todayKey));
  return out;
}

function buildProfile(
  row: MemberProfileRow,
  crews: string[],
  weeklyKm: number | null,
  todayKey: string,
): PlanRequestMemberProfile {
  return {
    id: row.id,
    name: row.name,
    crews,
    email: row.email ?? null,
    age: memberAgeFromBirth(row.birth_date6, row.gender_digit, todayKey),
    gender: memberGenderFromDigit(row.gender_digit),
    pb: memberPbFromFields({
      pb5k: row.pb_5k,
      pb10k: row.pb_10k,
      pbHalf: row.pb_half,
      pbFull: row.pb_full,
    }),
    weeklyKm,
  };
}

/**
 * 관리자 회원 연관검색 — 승인 회원을 이름·소속 크루·이메일로 매칭해 최대 max 명의 프로필
 * (PB 기준 현재 기록 · 최근 주간 마일리지 · 나이 · 성별 · 소속 크루 포함)
 */
export async function searchPlanRequestMemberProfiles(
  db: SupabaseClient,
  query: string,
  todayKey: string,
  max: number = MEMBER_SEARCH_LIMIT,
): Promise<PlanRequestMemberProfile[]> {
  try {
    const { data, error } = await db
      .from("crew_members")
      .select(MEMBER_PROFILE_COLUMNS)
      .order("name", { ascending: true })
      .limit(3000);
    if (error) {
      if (!isMissingTableError(error)) console.warn("[plan-requests] member search lookup", error.message);
      return [];
    }
    const approved = ((data as MemberProfileRow[] | null) ?? []).filter(
      (m) => (m.join_status ?? "approved") === "approved",
    );
    if (approved.length === 0) return [];
    const crewMap = await loadMemberCrewMap(db, approved);
    const lite: Array<MemberSearchItem & { row: MemberProfileRow }> = approved.map((row) => ({
      id: row.id,
      name: row.name,
      crews: crewMap.get(row.id) ?? [],
      email: row.email ?? null,
      row,
    }));
    const matched = searchPlanRequestMembers(lite, query, max);
    if (matched.length === 0) return [];
    const weeklyMap = await loadRecentWeeklyKmMap(
      db,
      matched.map((m) => m.id),
      todayKey,
    );
    return matched.map((m) => buildProfile(m.row, m.crews, weeklyMap.get(m.id) ?? null, todayKey));
  } catch (error) {
    console.warn("[plan-requests] member search threw", error instanceof Error ? error.message : error);
    return [];
  }
}

/** 신청서의 memberId 목록 → 회원 프로필 map (불러오기 자동 세팅용) */
export async function loadPlanRequestMemberProfiles(
  db: SupabaseClient,
  memberIds: string[],
  todayKey: string,
): Promise<Map<string, PlanRequestMemberProfile>> {
  const out = new Map<string, PlanRequestMemberProfile>();
  const ids = Array.from(new Set(memberIds.filter(Boolean)));
  if (ids.length === 0) return out;
  try {
    const { data, error } = await db.from("crew_members").select(MEMBER_PROFILE_COLUMNS).in("id", ids);
    if (error) {
      console.warn("[plan-requests] member profiles lookup", error.message);
      return out;
    }
    const rows = (data as MemberProfileRow[] | null) ?? [];
    if (rows.length === 0) return out;
    const [crewMap, weeklyMap] = await Promise.all([
      loadMemberCrewMap(db, rows),
      loadRecentWeeklyKmMap(db, rows.map((r) => r.id), todayKey),
    ]);
    for (const row of rows) {
      out.set(row.id, buildProfile(row, crewMap.get(row.id) ?? [], weeklyMap.get(row.id) ?? null, todayKey));
    }
    return out;
  } catch (error) {
    console.warn("[plan-requests] member profiles threw", error instanceof Error ? error.message : error);
    return out;
  }
}

/** 비로그인 신청 — 이름이 승인 회원과 정확히 1명 일치하면 memberId 연결 (동명이인이면 연결하지 않음) */
export async function matchApprovedMemberIdByName(db: SupabaseClient, name: string): Promise<string | null> {
  const clean = String(name ?? "").trim();
  if (!clean) return null;
  try {
    const { data, error } = await db
      .from("crew_members")
      .select("id, name, join_status")
      .eq("name", clean)
      .limit(5);
    if (error) return null;
    const approved = ((data as Array<{ id: string; join_status: string | null }> | null) ?? []).filter(
      (m) => (m.join_status ?? "approved") === "approved",
    );
    return approved.length === 1 ? approved[0].id : null;
  } catch {
    return null;
  }
}

/** 관리자 목록 — 신청서 + 매칭 회원 프로필(현재 기록·주간 마일리지·크루) */
export async function loadAdminPlanRequests(
  db: SupabaseClient,
  todayKey: string,
): Promise<{ requests: PlanRequestAdminItem[]; storage: "db" | "unavailable" }> {
  const loaded = await loadStoredPlanRequests(db);
  if (loaded.storage !== "db" || loaded.requests.length === 0) {
    return { requests: [], storage: loaded.storage };
  }
  const memberIds = loaded.requests.map((r) => r.memberId).filter((v): v is string => Boolean(v));
  const profiles = await loadPlanRequestMemberProfiles(db, memberIds, todayKey);
  const requests: PlanRequestAdminItem[] = loaded.requests.map((r) => ({
    ...r,
    member: r.memberId ? profiles.get(r.memberId) ?? null : null,
  }));
  return { requests, storage: "db" };
}

/* ------------------------------------------------------------------ */
/*  공용 대회(목표 대회) 연관검색용 목록 — /plan-request 페이지         */
/* ------------------------------------------------------------------ */

function parseDistanceList(raw: unknown): string[] {
  let value = raw;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      value = JSON.parse(trimmed);
    } catch {
      value = trimmed.split(/[,|/·]+/);
    }
  }
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter(Boolean);
}

/** 오늘(KST) 이후 · 숨김/취소 제외 공용 대회 일정 — 목표 대회 연관검색용 (최대 300개, 날짜순) */
export async function loadPlanRequestRaceOptions(db: SupabaseClient, todayKey: string) {
  try {
    const { data, error } = await db
      .from("crew_shared_marathons")
      .select("id, title, event_date, region, distances, status")
      .eq("is_hidden", false)
      .gte("event_date", todayKey)
      .order("event_date", { ascending: true })
      .limit(300);
    if (error) {
      if (!isMissingTableError(error)) console.warn("[plan-requests] race options", error.message);
      return [];
    }
    const rows =
      (data as Array<{
        id: string;
        title: string | null;
        event_date: string | null;
        region: string | null;
        distances: unknown;
        status: string | null;
      }> | null) ?? [];
    return rows
      .filter((r) => Boolean(r.title?.trim()))
      .filter((r) => (r.status ?? "").toLowerCase() !== "cancelled")
      .map((r) => ({
        id: r.id,
        title: String(r.title).trim(),
        date: String(r.event_date ?? "").slice(0, 10),
        region: r.region?.trim() || null,
        distances: parseDistanceList(r.distances),
      }))
      .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date));
  } catch (error) {
    console.warn("[plan-requests] race options threw", error instanceof Error ? error.message : error);
    return [];
  }
}
