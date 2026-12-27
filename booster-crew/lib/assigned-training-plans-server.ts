/**
 * 크루원 「회원 배정 맞춤 훈련」 — 서버(Supabase service role) 전용 헬퍼
 *
 *  · 회원 API·페이지: 본인(member_id) 의 status='active' + race_date >= 오늘(KST) 행만 읽는다.
 *    → race_date < 오늘(대회 다음 날) 또는 paused/archived 는 회원 응답에서 100% 제외(자동 숨김).
 *  · 관리자 API: 전체 배정 목록(진행 중/예정/종료됨(만료) 배지)·회원 검색·배정·중지/재개·삭제.
 *  · 테이블(062) 이 아직 없을 때는 예외 없이 빈 결과(tableReady=false) 로 안전 폴백.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  buildAdminAssignedPlanSummary,
  buildMemberAssignedPlan,
  buildTodayPlanCardModel,
  computePlanProgress,
  normalizeCompletedDates,
  normalizeMemberIds,
  type AdminAssignedPlanSummary,
  type AssignedPlanRow,
  type AssignedPlanStatus,
  type MemberAssignedPlan,
  type NormalizedAssignPlan,
  type TodayPlanCardModel,
} from "@/lib/assigned-training-plans";

type DbError = { code?: string; message?: string } | null | undefined;

export function isMissingAssignedPlanTableError(error: DbError): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  return /assigned_training_plans/i.test(error.message ?? "") && /(does not exist|schema cache)/i.test(error.message ?? "");
}

const ROW_COLUMNS =
  "id, member_id, assigned_by, title, goal_event, goal_time_sec, weeks, start_date, race_date, completed_dates, status, created_at, updated_at";

export type AssignableMember = {
  id: string;
  name: string;
  crews: string[];
  platformRole: string | null;
};

export type ActivePlanBrief = {
  memberId: string;
  id: string;
  title: string;
  startDate: string;
  raceDate: string;
};

/* ------------------------------------------------------------------ */
/*  회원 화면·회원 API — 본인 활성(비만료) 플랜만                        */
/* ------------------------------------------------------------------ */

/** 본인 활성 플랜 1행 — status='active' AND race_date >= today(KST) (자동 숨김 서버 필터) */
export async function loadActiveAssignedPlanRow(
  db: SupabaseClient,
  memberId: string,
  todayKst: string,
): Promise<AssignedPlanRow | null> {
  if (!memberId) return null;
  try {
    const { data, error } = await db
      .from("assigned_training_plans")
      .select("*")
      .eq("member_id", memberId)
      .eq("status", "active")
      .gte("race_date", todayKst)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      if (!isMissingAssignedPlanTableError(error)) {
        console.warn("[assigned-plans] loadActiveAssignedPlanRow", error.message);
      }
      return null;
    }
    return (data as AssignedPlanRow | null) ?? null;
  } catch (err) {
    console.warn("[assigned-plans] loadActiveAssignedPlanRow threw", err instanceof Error ? err.message : err);
    return null;
  }
}

/** 홈·/me 컴팩트 「오늘의 훈련」 카드 — 노출 자격 없으면 null */
export async function loadTodayPlanCardForMember(
  db: SupabaseClient,
  memberId: string,
  todayKst: string,
): Promise<TodayPlanCardModel | null> {
  const row = await loadActiveAssignedPlanRow(db, memberId, todayKst);
  if (!row) return null;
  return buildTodayPlanCardModel(row, todayKst);
}

/** /my-plan 전체 모델 — 노출 자격 없으면 null */
export async function loadMemberAssignedPlan(
  db: SupabaseClient,
  memberId: string,
  todayKst: string,
): Promise<MemberAssignedPlan | null> {
  const row = await loadActiveAssignedPlanRow(db, memberId, todayKst);
  if (!row) return null;
  return buildMemberAssignedPlan(row, todayKst);
}

export type CheckToggleServerResult =
  | { ok: true; completedDates: string[]; completed: boolean; progress: { done: number; total: number; percent: number } }
  | { ok: false; status: number; error: string };

/** 완료 체크 토글 — 본인 활성(비만료) 플랜만, 기간 내 날짜만. 최신 행을 다시 읽어 반영한다 */
export async function toggleMyPlanCompletedDate(
  db: SupabaseClient,
  memberId: string,
  dateKey: string,
  todayKst: string,
): Promise<CheckToggleServerResult> {
  const row = await loadActiveAssignedPlanRow(db, memberId, todayKst);
  if (!row) return { ok: false, status: 404, error: "현재 배정된 맞춤 훈련이 없습니다." };
  const key = String(dateKey ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return { ok: false, status: 400, error: "날짜 형식이 올바르지 않습니다." };
  const start = String(row.start_date).slice(0, 10);
  const race = String(row.race_date).slice(0, 10);
  if (key < start || key > race) return { ok: false, status: 400, error: "이 훈련 기간의 날짜가 아닙니다." };

  const current = normalizeCompletedDates(row.completed_dates, start, race);
  const next = current.includes(key) ? current.filter((d) => d !== key) : [...current, key].sort();
  const { error } = await db
    .from("assigned_training_plans")
    .update({ completed_dates: next, updated_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("member_id", memberId)
    .eq("status", "active");
  if (error) {
    if (isMissingAssignedPlanTableError(error)) {
      return { ok: false, status: 404, error: "현재 배정된 맞춤 훈련이 없습니다." };
    }
    console.error("[assigned-plans] toggle completed_dates", error.message);
    return { ok: false, status: 500, error: "완료 체크를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
  const progress = computePlanProgress({ start_date: start, race_date: race }, next);
  return { ok: true, completedDates: next, completed: next.includes(key), progress };
}

/* ------------------------------------------------------------------ */
/*  관리자 — 목록 · 회원 검색 · 배정 · 중지/재개 · 삭제                    */
/* ------------------------------------------------------------------ */

type MemberLite = { id: string; name: string; crew_id: string | null; platform_role?: string | null };
type MembershipLite = { member_id: string; crew_id: string; join_status: string | null };

async function loadCrewNameMap(db: SupabaseClient, crewIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const ids = Array.from(new Set(crewIds.filter(Boolean)));
  if (ids.length === 0) return map;
  const { data, error } = await db.from("crews").select("id, name").in("id", ids);
  if (error) {
    console.warn("[assigned-plans] crews lookup", error.message);
    return map;
  }
  for (const row of (data as { id: string; name: string }[] | null) ?? []) map.set(row.id, row.name);
  return map;
}

/** 회원별 소속 크루 이름 목록 — crew_memberships 우선(최대 2개), 없으면 crew_members.crew_id 폴백 */
async function buildMemberCrewMap(
  db: SupabaseClient,
  members: MemberLite[],
  crewNames: Map<string, string>,
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const memberIds = members.map((m) => m.id);
  const membershipByMember = new Map<string, string[]>();
  if (memberIds.length > 0) {
    try {
      const { data, error } = await db
        .from("crew_memberships")
        .select("member_id, crew_id, join_status, is_primary")
        .in("member_id", memberIds)
        .order("is_primary", { ascending: false });
      if (error) {
        if (error.code !== "42P01" && error.code !== "PGRST205") {
          console.warn("[assigned-plans] crew_memberships lookup", error.message);
        }
      } else {
        for (const row of (data as (MembershipLite & { is_primary?: boolean | null })[] | null) ?? []) {
          // 승인된 소속 우선 — 승인 대기만 있으면 아래에서 표시하지 않는다
          if ((row.join_status ?? "approved") !== "approved") continue;
          const name = crewNames.get(row.crew_id);
          if (!name) continue;
          const list = membershipByMember.get(row.member_id) ?? [];
          if (!list.includes(name)) list.push(name);
          membershipByMember.set(row.member_id, list);
        }
      }
    } catch {
      // crew_memberships 조회 실패 시 crew_members.crew_id 폴백
    }
  }
  for (const m of members) {
    const names = membershipByMember.get(m.id) ?? [];
    if (names.length === 0 && m.crew_id) {
      const fallback = crewNames.get(m.crew_id);
      if (fallback) names.push(fallback);
    }
    out.set(m.id, names);
  }
  return out;
}

/** 관리자 목록 — 전체 배정 플랜 + 회원명·소속 크루·배지·진행률 (plan_json 제외) */
export async function loadAdminAssignedPlans(
  db: SupabaseClient,
  todayKst: string,
): Promise<{ tableReady: boolean; plans: AdminAssignedPlanSummary[] }> {
  try {
    const { data, error } = await db
      .from("assigned_training_plans")
      .select(ROW_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) {
      if (isMissingAssignedPlanTableError(error)) return { tableReady: false, plans: [] };
      console.error("[assigned-plans] admin list", error.message);
      return { tableReady: false, plans: [] };
    }
    const rows = (data as Omit<AssignedPlanRow, "plan_json">[] | null) ?? [];
    if (rows.length === 0) return { tableReady: true, plans: [] };

    const memberIds = Array.from(new Set(rows.map((r) => r.member_id).filter(Boolean)));
    const assignerIds = Array.from(new Set(rows.map((r) => r.assigned_by).filter((v): v is string => Boolean(v))));
    const allPeopleIds = Array.from(new Set([...memberIds, ...assignerIds]));
    const { data: people, error: peopleError } = await db
      .from("crew_members")
      .select("id, name, crew_id, platform_role")
      .in("id", allPeopleIds);
    if (peopleError) console.warn("[assigned-plans] admin members lookup", peopleError.message);
    const peopleRows = (people as MemberLite[] | null) ?? [];
    const peopleMap = new Map(peopleRows.map((p) => [p.id, p]));

    const crewIds = peopleRows.map((p) => p.crew_id).filter((v): v is string => Boolean(v));
    const crewNames = await loadCrewNameMap(db, crewIds);
    const memberCrewMap = await buildMemberCrewMap(
      db,
      peopleRows.filter((p) => memberIds.includes(p.id)),
      crewNames,
    );

    const plans = rows.map((row) =>
      buildAdminAssignedPlanSummary(
        row,
        {
          memberName: peopleMap.get(row.member_id)?.name ?? "(알 수 없는 회원)",
          memberCrews: memberCrewMap.get(row.member_id) ?? [],
          assignedByName: row.assigned_by ? (peopleMap.get(row.assigned_by)?.name ?? null) : null,
        },
        todayKst,
      ),
    );
    return { tableReady: true, plans };
  } catch (err) {
    console.warn("[assigned-plans] admin list threw", err instanceof Error ? err.message : err);
    return { tableReady: false, plans: [] };
  }
}

/** 배정 모달용 — 전체 크루원 검색 목록 + 현재 활성(active) 플랜 요약 */
export async function loadAssignableMembers(
  db: SupabaseClient,
): Promise<{ members: AssignableMember[]; activePlans: ActivePlanBrief[] }> {
  const { data, error } = await db
    .from("crew_members")
    .select("id, name, crew_id, platform_role, created_at")
    .order("created_at", { ascending: true });
  if (error) {
    console.error("[assigned-plans] loadAssignableMembers", error.message);
    return { members: [], activePlans: [] };
  }
  const memberRows = (data as (MemberLite & { created_at?: string | null })[] | null) ?? [];
  const crewNames = await loadCrewNameMap(
    db,
    memberRows.map((m) => m.crew_id).filter((v): v is string => Boolean(v)),
  );
  const crewMap = await buildMemberCrewMap(db, memberRows, crewNames);

  let activePlans: ActivePlanBrief[] = [];
  try {
    const { data: active, error: activeError } = await db
      .from("assigned_training_plans")
      .select("id, member_id, title, start_date, race_date")
      .eq("status", "active");
    if (activeError) {
      if (!isMissingAssignedPlanTableError(activeError)) {
        console.warn("[assigned-plans] active plans lookup", activeError.message);
      }
    } else {
      activePlans = ((active as { id: string; member_id: string; title: string; start_date: string; race_date: string }[] | null) ?? []).map(
        (a) => ({
          memberId: a.member_id,
          id: a.id,
          title: a.title,
          startDate: String(a.start_date).slice(0, 10),
          raceDate: String(a.race_date).slice(0, 10),
        }),
      );
    }
  } catch {
    activePlans = [];
  }

  const members: AssignableMember[] = memberRows
    .map((m) => ({
      id: m.id,
      name: m.name,
      crews: crewMap.get(m.id) ?? [],
      platformRole: m.platform_role ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));

  return { members, activePlans };
}

export type CreateAssignedPlansResult =
  | {
      ok: true;
      created: { id: string; memberId: string; memberName: string }[];
      replaced: { memberId: string; memberName: string; title: string }[];
    }
  | { ok: false; status: number; error: string };

/**
 * 여러 회원에게 맞춤 훈련 배정 — 기존 active 플랜은 archived(보관)로 교체 후 새 active 삽입.
 *  · 회원당 active 1건 유니크 인덱스(062) 때문에 반드시 기존 active 를 먼저 archived 로 바꾼다.
 */
export async function createAssignedPlans(
  db: SupabaseClient,
  adminId: string,
  rawMemberIds: unknown,
  plan: NormalizedAssignPlan,
): Promise<CreateAssignedPlansResult> {
  const memberIds = normalizeMemberIds(rawMemberIds);
  if (memberIds.length === 0) return { ok: false, status: 400, error: "배정할 회원을 한 명 이상 선택해 주세요." };
  if (memberIds.length > 300) return { ok: false, status: 400, error: "한 번에 배정할 수 있는 회원 수를 초과했습니다." };

  const { data: memberRows, error: memberError } = await db
    .from("crew_members")
    .select("id, name")
    .in("id", memberIds);
  if (memberError) {
    console.error("[assigned-plans] assign members lookup", memberError.message);
    return { ok: false, status: 500, error: "회원 정보를 불러오지 못했습니다." };
  }
  const members = (memberRows as { id: string; name: string }[] | null) ?? [];
  if (members.length !== memberIds.length) {
    return { ok: false, status: 400, error: "선택한 회원 중 찾을 수 없는 회원이 있습니다. 새로고침 후 다시 선택해 주세요." };
  }
  const memberNameMap = new Map(members.map((m) => [m.id, m.name]));

  // 기존 active 플랜 — 교체 안내용으로 미리 읽고 archived 로 보관
  const { data: existingActive, error: existingError } = await db
    .from("assigned_training_plans")
    .select("id, member_id, title")
    .in("member_id", memberIds)
    .eq("status", "active");
  if (existingError) {
    if (isMissingAssignedPlanTableError(existingError)) {
      return { ok: false, status: 503, error: "맞춤 훈련 DB(062)가 아직 적용되지 않았습니다." };
    }
    console.error("[assigned-plans] existing active lookup", existingError.message);
    return { ok: false, status: 500, error: "기존 배정 훈련을 확인하지 못했습니다." };
  }
  const replaced = ((existingActive as { id: string; member_id: string; title: string }[] | null) ?? []).map((r) => ({
    memberId: r.member_id,
    memberName: memberNameMap.get(r.member_id) ?? "(알 수 없는 회원)",
    title: r.title,
  }));

  if (replaced.length > 0) {
    const { error: archiveError } = await db
      .from("assigned_training_plans")
      .update({ status: "archived", updated_at: new Date().toISOString() })
      .in("member_id", memberIds)
      .eq("status", "active");
    if (archiveError) {
      console.error("[assigned-plans] archive previous active", archiveError.message);
      return { ok: false, status: 500, error: "기존 활성 훈련을 정리하지 못했습니다." };
    }
  }

  const nowIso = new Date().toISOString();
  const insertRows = memberIds.map((memberId) => ({
    member_id: memberId,
    assigned_by: adminId,
    title: plan.title,
    goal_event: plan.goalEvent,
    goal_time_sec: plan.goalTimeSec,
    weeks: plan.weeks,
    start_date: plan.startDate,
    race_date: plan.raceDate,
    plan_json: plan.planJson as unknown as Record<string, unknown>,
    completed_dates: [],
    status: "active" as AssignedPlanStatus,
    created_at: nowIso,
    updated_at: nowIso,
  }));

  const { data: inserted, error: insertError } = await db
    .from("assigned_training_plans")
    .insert(insertRows)
    .select("id, member_id");
  if (insertError) {
    console.error("[assigned-plans] insert assigned plans", insertError.message);
    return { ok: false, status: 500, error: "배정 저장에 실패했습니다. 잠시 후 다시 시도해 주세요." };
  }
  const created = ((inserted as { id: string; member_id: string }[] | null) ?? []).map((r) => ({
    id: r.id,
    memberId: r.member_id,
    memberName: memberNameMap.get(r.member_id) ?? "(알 수 없는 회원)",
  }));
  return { ok: true, created, replaced };
}

export type UpdateAssignedPlanResult =
  | { ok: true; id: string; status: AssignedPlanStatus }
  | { ok: false; status: number; error: string };

/** 관리자 중지/재개/보관 — active 로 되돌릴 때 같은 회원의 다른 active 가 있으면 409 */
export async function updateAssignedPlanStatus(
  db: SupabaseClient,
  id: string,
  nextStatus: AssignedPlanStatus,
): Promise<UpdateAssignedPlanResult> {
  if (!id) return { ok: false, status: 400, error: "변경할 배정 훈련을 찾을 수 없습니다." };
  const { data, error } = await db
    .from("assigned_training_plans")
    .select("id, member_id, status")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    if (isMissingAssignedPlanTableError(error)) return { ok: false, status: 404, error: "배정된 훈련을 찾을 수 없습니다." };
    console.error("[assigned-plans] status lookup", error.message);
    return { ok: false, status: 500, error: "배정 훈련을 불러오지 못했습니다." };
  }
  const row = data as { id: string; member_id: string; status: AssignedPlanStatus } | null;
  if (!row) return { ok: false, status: 404, error: "배정된 훈련을 찾을 수 없습니다." };
  if (row.status === nextStatus) return { ok: true, id, status: nextStatus };

  if (nextStatus === "active") {
    const { data: otherActive, error: otherError } = await db
      .from("assigned_training_plans")
      .select("id")
      .eq("member_id", row.member_id)
      .eq("status", "active")
      .neq("id", id)
      .limit(1);
    if (otherError) {
      console.error("[assigned-plans] other active check", otherError.message);
      return { ok: false, status: 500, error: "활성 플랜을 확인하지 못했습니다." };
    }
    if (((otherActive as { id: string }[] | null) ?? []).length > 0) {
      return {
        ok: false,
        status: 409,
        error: "이 회원에게 이미 활성 상태인 맞춤 훈련이 있습니다. 기존 플랜을 중지·삭제한 뒤 다시 시도해 주세요.",
      };
    }
  }

  const { error: updateError } = await db
    .from("assigned_training_plans")
    .update({ status: nextStatus, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (updateError) {
    console.error("[assigned-plans] status update", updateError.message);
    return { ok: false, status: 500, error: "상태를 변경하지 못했습니다." };
  }
  return { ok: true, id, status: nextStatus };
}

export type DeleteAssignedPlanResult = { ok: true; deletedId: string } | { ok: false; status: number; error: string };

/** 관리자 배정 삭제 — 기록 완전 삭제(하드 삭제) */
export async function deleteAssignedPlan(db: SupabaseClient, id: string): Promise<DeleteAssignedPlanResult> {
  if (!id) return { ok: false, status: 400, error: "삭제할 배정 훈련을 찾을 수 없습니다." };
  const { data, error } = await db.from("assigned_training_plans").delete().eq("id", id).select("id");
  if (error) {
    if (isMissingAssignedPlanTableError(error)) return { ok: false, status: 404, error: "배정된 훈련을 찾을 수 없습니다." };
    console.error("[assigned-plans] delete", error.message);
    return { ok: false, status: 500, error: "배정 훈련을 삭제하지 못했습니다." };
  }
  if (!data || (data as { id: string }[]).length === 0) {
    return { ok: false, status: 404, error: "이미 삭제된 배정 훈련입니다." };
  }
  return { ok: true, deletedId: id };
}
