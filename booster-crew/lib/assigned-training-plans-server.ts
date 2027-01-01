/**
 * 크루원 「회원 배정 맞춤 훈련」 — 서버(Supabase service role) 전용 헬퍼
 *
 *  · 회원 API·페이지: 본인(member_id) 의 status='active' + race_date >= 오늘(KST) 행만 읽는다.
 *    → race_date < 오늘(대회 다음 날) 또는 paused/archived 는 회원 응답에서 100% 제외(자동 숨김).
 *  · 관리자 API: 전체 배정 목록(진행 중/예정/종료됨(만료) 배지)·회원 검색·배정·중지/재개·삭제.
 *  · 테이블(062) 이 아직 없을 때는 예외 없이 빈 결과(tableReady=false) 로 안전 폴백.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { getMessages } from "@/lib/i18n/messages";

import {
  buildAdminAssignedPlanDetail,
  buildAdminAssignedPlanSummary,
  buildMemberAssignedPlan,
  buildPlanNavState,
  buildTodayPlanCardModel,
  computePlanProgress,
  findWeekNumberForDate,
  mergeEditedPlanJson,
  normalizeAssignPlanPayload,
  normalizeCompletedDates,
  normalizeMemberIds,
  parseAssignedPlanJson,
  prepareMemberPlanForDate,
  resolveAssignDelivery,
  resolvePlanRelease,
  type AdminAssignedPlanDetail,
  type AdminAssignedPlanSummary,
  type AssignedPlanRow,
  type AssignedPlanStatus,
  type MemberAssignedPlan,
  type MemberReleaseGateOptions,
  type MemberWeekFeedback,
  type NormalizedAssignPlan,
  type PlanDeliveryMode,
  type PlanNavState,
  type PlanNavStateRow,
  type PlanWeekReviewLite,
  type TodayPlanCardModel,
} from "@/lib/assigned-training-plans";
import {
  adjustedDaysMatchWeek,
  buildAdaptiveRecommendation,
  emptyGarminSummary,
  isTaperWeek,
  normalizeAdjustedDays,
  normalizeAdjustmentKind,
  summarizeWeekCompletion,
  summarizeWeeklyActivities,
  totalPlanKm,
  weekNumberContainingDate,
  type AdaptiveRecommendation,
  type AdjustmentKind,
  type GarminWeekSummary,
  type MemberCondition,
} from "@/lib/training-planner-adaptive";
import { addDaysToDateKey, isoToKstDateKey } from "@/lib/kst";
import type { PlannerDay } from "@/lib/training-planner";
import {
  normalizeRedsSignals,
  parseRedsSignalsByWeek,
  withRedsSignalsForWeek,
  type RedsSignals,
} from "@/lib/elite-reds-brake";
import {
  applyMemberRaceSetup,
  normalizeRaceSetupRequest,
  summarizeActivePlanRace,
  summarizePlanIntensity,
  type PlanRaceSetup,
  type RaceSetupEvent,
} from "@/lib/training-plan-race-setup";

type DbError = { code?: string; message?: string } | null | undefined;

export function isMissingAssignedPlanTableError(error: DbError): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  return /assigned_training_plans/i.test(error.message ?? "") && /(does not exist|schema cache)/i.test(error.message ?? "");
}

export function isMissingWeekReviewTableError(error: DbError): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  return /assigned_plan_week_reviews/i.test(error.message ?? "") && /(does not exist|schema cache)/i.test(error.message ?? "");
}

/** 063 컬럼(delivery_mode·released_until_week) 이 아직 없을 때 */
export function isMissingDeliveryColumnError(error: DbError): boolean {
  if (!error) return false;
  if (error.code === "42703") return true;
  return /(delivery_mode|released_until_week)/i.test(error.message ?? "") && /column/i.test(error.message ?? "");
}

/** 065 컬럼(member_seen_at·member_seen_date·last_notified_at) 이 아직 없을 때 */
export function isMissingSeenColumnError(error: DbError): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  return /(member_seen_at|member_seen_date|last_notified_at)/i.test(error.message ?? "");
}

const LEGACY_ROW_COLUMNS =
  "id, member_id, assigned_by, title, goal_event, goal_time_sec, weeks, start_date, race_date, completed_dates, status, created_at, updated_at";
const ROW_COLUMNS = `${LEGACY_ROW_COLUMNS}, delivery_mode, released_until_week`;

const REVIEW_COLUMNS =
  "week_number, member_condition, member_memo, member_submitted_at, coach_note, adjustment_kind, adjusted_days_json, published_at";

export type AssignableMember = {
  id: string;
  name: string;
  crews: string[];
  platformRole: string | null;
  /** 069 — 이메일 검색 필터용 (관리자 전용 응답) */
  email?: string | null;
};

export type ActivePlanBrief = {
  memberId: string;
  id: string;
  title: string;
  startDate: string;
  raceDate: string;
  /** 069 — 기존 플랜 요약: 종목 · 메인 대회명 · 날짜 · 서브 대회 수 */
  eventLabel?: string | null;
  mainName?: string | null;
  mainDate?: string | null;
  subRaceCount?: number;
  /** 070 — 보강운동 포함 여부(없음/false = 러닝만) */
  strengthIncluded?: boolean;
};

/** 069 — /my-plan 「내 대회 설정」 메인 대회 선택지 (공용 대회 일정 — crew_shared_marathons) */
export type RaceOption = {
  id: string;
  title: string;
  date: string;
  region: string | null;
  /** 'full' | 'half' | '10km' | '5km' 등 공용 대회 종목 id */
  distances: string[];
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

/** 플랜의 주간 리뷰 행 전체 (063) — 테이블이 없으면 빈 배열로 안전 폴백 */
export async function loadPlanReviews(db: SupabaseClient, planId: string): Promise<PlanWeekReviewLite[]> {
  if (!planId) return [];
  try {
    const { data, error } = await db
      .from("assigned_plan_week_reviews")
      .select(REVIEW_COLUMNS)
      .eq("plan_id", planId)
      .order("week_number", { ascending: true });
    if (error) {
      if (!isMissingWeekReviewTableError(error)) {
        console.warn("[assigned-plans] loadPlanReviews", error.message);
      }
      return [];
    }
    return (data as PlanWeekReviewLite[] | null) ?? [];
  } catch (err) {
    console.warn("[assigned-plans] loadPlanReviews threw", err instanceof Error ? err.message : err);
    return [];
  }
}

/**
 * 상단 헤더 「오늘의 훈련」 아이콘 상태 — plan_json 을 읽지 않는 경량 조회.
 *  · 본인(member_id) 의 status='active' + race_date >= 오늘(KST) 행 1건만 읽어 lit/off/null 판정.
 *  · 063 컬럼(delivery_mode·released_until_week)·065 컬럼(member_seen_at·member_seen_date·last_notified_at)이
 *    없는 스키마면 있는 컬럼까지만 골라 폴백한다(없는 컬럼은 예전 동작으로 자연스럽게).
 */
export async function loadPlanNavStateForMember(
  db: SupabaseClient,
  memberId: string,
  todayKst: string,
  opts?: { isAdmin?: boolean },
): Promise<PlanNavState | null> {
  if (!memberId) return null;
  try {
    const base = "id, status, start_date, race_date, weeks, completed_dates";
    const delivery = ", delivery_mode, released_until_week";
    const seen = ", member_seen_at, member_seen_date, last_notified_at";
    const columnSets = [base + delivery + seen, base + delivery, base + seen, base];
    let raw: unknown = null;
    let error: DbError = null;
    for (const cols of columnSets) {
      const res = await db
        .from("assigned_training_plans")
        .select(cols)
        .eq("member_id", memberId)
        .eq("status", "active")
        .gte("race_date", todayKst)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      raw = res.data;
      error = res.error;
      if (!error) break;
      if (isMissingAssignedPlanTableError(error)) break;
      if (!isMissingDeliveryColumnError(error) && !isMissingSeenColumnError(error)) break;
    }
    if (error) {
      if (!isMissingAssignedPlanTableError(error)) {
        console.warn("[assigned-plans] loadPlanNavStateForMember", error.message);
      }
      return null;
    }
    const row = (raw as PlanNavStateRow | null) ?? null;
    return row ? buildPlanNavState(row, todayKst, { isAdmin: opts?.isAdmin }) : null;
  } catch (err) {
    console.warn("[assigned-plans] loadPlanNavStateForMember threw", err instanceof Error ? err.message : err);
    return null;
  }
}

/** 홈·/me 컴팩트 「오늘의 훈련」 카드 — 노출 자격 없으면 null */
export async function loadTodayPlanCardForMember(
  db: SupabaseClient,
  memberId: string,
  todayKst: string,
  opts?: MemberReleaseGateOptions,
): Promise<TodayPlanCardModel | null> {
  const row = await loadActiveAssignedPlanRow(db, memberId, todayKst);
  if (!row) return null;
  const reviews = await loadPlanReviews(db, row.id);
  return buildTodayPlanCardModel(row, todayKst, {
    reviews,
    isAdmin: opts?.isAdmin,
    nowMs: opts?.nowMs ?? Date.now(),
  });
}

/**
 * /my-plan 전체 모델 — 노출 자격 없으면 null.
 *  · 일반 회원: 066 시간 게이트(토요일 18:00 KST + 코치 수동 발행)로 미공개 주차 상세를 제거해 내려준다.
 *  · 관리자(isAdmin): 저장된 공개 범위 그대로(전체 검수용).
 */
export async function loadMemberAssignedPlan(
  db: SupabaseClient,
  memberId: string,
  todayKst: string,
  opts?: MemberReleaseGateOptions,
): Promise<MemberAssignedPlan | null> {
  const row = await loadActiveAssignedPlanRow(db, memberId, todayKst);
  if (!row) return null;
  const reviews = await loadPlanReviews(db, row.id);
  return buildMemberAssignedPlan(row, todayKst, {
    reviews,
    isAdmin: opts?.isAdmin,
    nowMs: opts?.nowMs ?? Date.now(),
  });
}

/* ------------------------------------------------------------------ */
/*  계획 vs 실제 — 회원 crew_mileage_logs (읽기 전용 · KST activity_date) */
/* ------------------------------------------------------------------ */

export type PlanMileageLogLite = {
  activity_date: string;
  distance_km: number | string | null;
  duration_seconds: number | null;
  activity_type: string | null;
  source: string | null;
};

/**
 * 회원의 플랜 기간 mileage 로그 — 가민 자동 연동 · 원스텝 자동 팬아웃 · .FIT/.GPX 업로드 포함.
 *  · 읽기 전용(select only) · 실패 시 빈 배열로 안전 폴백(화면은 계획만 보여 준다).
 */
export async function loadMemberMileageLogsForRange(
  db: SupabaseClient,
  memberId: string,
  startDate: string,
  endDate: string,
): Promise<PlanMileageLogLite[]> {
  try {
    const { data, error } = await db
      .from("crew_mileage_logs")
      .select("activity_date, distance_km, duration_seconds, activity_type, source")
      .eq("member_id", memberId)
      .gte("activity_date", startDate)
      .lte("activity_date", endDate)
      .order("activity_date", { ascending: true })
      .limit(1000);
    if (error || !Array.isArray(data)) return [];
    return data as PlanMileageLogLite[];
  } catch {
    return [];
  }
}

export type CheckToggleServerResult =
  | { ok: true; completedDates: string[]; completed: boolean; progress: { done: number; total: number; percent: number } }
  | { ok: false; status: number; error: string };

export type MarkPlanSeenResult =
  | { ok: true; seenAt: string; seenDate: string }
  | { ok: false; status: number; error: string };

/**
 * 헤더 「오늘의 훈련」 아이콘/페이지 읽음 처리(065) — 본인 활성(비만료) 플랜의
 * member_seen_at = 지금, member_seen_date = 오늘(KST) 로 기록한다.
 *  · last_notified_at 은 건드리지 않는다(알림 시각은 관리자 변경 때만 갱신).
 */
export async function markMyPlanSeen(
  db: SupabaseClient,
  memberId: string,
  todayKst: string,
  locale?: string | null,
): Promise<MarkPlanSeenResult> {
  const t = getMessages(locale).assignedPlanServer;
  const row = await loadActiveAssignedPlanRow(db, memberId, todayKst);
  if (!row) return { ok: false, status: 404, error: t.errNoCurrentPlan };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayKst)) return { ok: false, status: 400, error: t.errInvalidDate };
  const seenAt = new Date().toISOString();
  const { error } = await db
    .from("assigned_training_plans")
    .update({ member_seen_at: seenAt, member_seen_date: todayKst })
    .eq("id", row.id)
    .eq("member_id", memberId)
    .eq("status", "active");
  if (error) {
    if (isMissingAssignedPlanTableError(error)) {
      return { ok: false, status: 404, error: t.errNoCurrentPlan };
    }
    if (isMissingSeenColumnError(error)) {
      return { ok: false, status: 503, error: t.errSeenDbMissing };
    }
    console.error("[assigned-plans] mark seen", error.message);
    return { ok: false, status: 500, error: t.errSaveSeenFailed };
  }
  return { ok: true, seenAt, seenDate: todayKst };
}

/** 완료 체크 토글 — 본인 활성(비만료) 플랜만, 기간 내 날짜만. 최신 행을 다시 읽어 반영한다 */
export async function toggleMyPlanCompletedDate(
  db: SupabaseClient,
  memberId: string,
  dateKey: string,
  todayKst: string,
  opts?: MemberReleaseGateOptions,
  locale?: string | null,
): Promise<CheckToggleServerResult> {
  const t = getMessages(locale).assignedPlanServer;
  const row = await loadActiveAssignedPlanRow(db, memberId, todayKst);
  if (!row) return { ok: false, status: 404, error: t.errNoCurrentPlan };
  const key = String(dateKey ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return { ok: false, status: 400, error: t.errInvalidDate };
  const start = String(row.start_date).slice(0, 10);
  const race = String(row.race_date).slice(0, 10);
  if (key < start || key > race) return { ok: false, status: 400, error: t.errDateOutOfPlan };

  // 066 — 일반 회원은 실제 공개 범위(토요일 18:00 KST 게이트 + 코치 수동 발행) 밖의 날짜는 체크할 수 없다
  if (!opts?.isAdmin) {
    const rawPlan = parseAssignedPlanJson(row.plan_json);
    if (rawPlan) {
      const reviews = await loadPlanReviews(db, row.id);
      const prepared = prepareMemberPlanForDate(rawPlan, row, reviews, todayKst, {
        isAdmin: false,
        nowMs: opts?.nowMs ?? Date.now(),
      });
      const targetWeek = findWeekNumberForDate(rawPlan.weeks, key);
      if (targetWeek != null && targetWeek > prepared.release.releasedUntilWeek) {
        return { ok: false, status: 403, error: t.errWeekLocked };
      }
    }
  }

  const current = normalizeCompletedDates(row.completed_dates, start, race);
  const next = current.includes(key) ? current.filter((d) => d !== key) : [...current, key].sort();
  // ⚠️ completed_dates 만 바꾼다 — last_notified_at 은 절대 건드리지 않는다(완료 체크로 알림 불이 다시 켜지면 안 됨)
  const { error } = await db
    .from("assigned_training_plans")
    .update({ completed_dates: next, updated_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("member_id", memberId)
    .eq("status", "active");
  if (error) {
    if (isMissingAssignedPlanTableError(error)) {
      return { ok: false, status: 404, error: t.errNoCurrentPlan };
    }
    console.error("[assigned-plans] toggle completed_dates", error.message);
    return { ok: false, status: 500, error: t.errSaveCompleteFailed };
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
  locale?: string | null,
): Promise<{ tableReady: boolean; plans: AdminAssignedPlanSummary[] }> {
  const t = getMessages(locale).assignedPlanServer;
  try {
    let rawData: unknown = null;
    let error: DbError = null;
    // 엘리트 코칭 엔진 3단계 — plan_json 전체(수백 KB)를 내려받지 않고 루트의 weeklySignalsByWeek 만 골라 읽는다
    const listColumns = `${ROW_COLUMNS}, weekly_signals:plan_json->weeklySignalsByWeek`;
    const legacyListColumns = `${LEGACY_ROW_COLUMNS}, weekly_signals:plan_json->weeklySignalsByWeek`;
    {
      const res = await db
        .from("assigned_training_plans")
        .select(listColumns)
        .order("created_at", { ascending: false })
        .limit(500);
      rawData = res.data;
      error = res.error;
    }
    if (error && isMissingDeliveryColumnError(error)) {
      // 063 이전 스키마 — 예전 컬럼만 읽고 전체 공개(full)로 간주
      const retry = await db
        .from("assigned_training_plans")
        .select(legacyListColumns)
        .order("created_at", { ascending: false })
        .limit(500);
      rawData = retry.data;
      error = retry.error;
    }
    if (error && !isMissingAssignedPlanTableError(error)) {
      // weekly_signals JSON 경로 선택이 실패해도(스키마·버전 차이) 목록은 예전 컬럼만으로 그대로 뜨게 한다
      const plain = await db
        .from("assigned_training_plans")
        .select(ROW_COLUMNS)
        .order("created_at", { ascending: false })
        .limit(500);
      if (!plain.error) {
        rawData = plain.data;
        error = null;
      }
    }
    if (error) {
      if (isMissingAssignedPlanTableError(error)) return { tableReady: false, plans: [] };
      console.error("[assigned-plans] admin list", error.message);
      return { tableReady: false, plans: [] };
    }
    const rows = (rawData as (Omit<AssignedPlanRow, "plan_json"> & { weekly_signals?: unknown })[] | null) ?? [];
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
          memberName: peopleMap.get(row.member_id)?.name ?? t.unknownMember,
          memberCrews: memberCrewMap.get(row.member_id) ?? [],
          assignedByName: row.assigned_by ? (peopleMap.get(row.assigned_by)?.name ?? null) : null,
        },
        todayKst,
        { weeklySignalsByWeek: row.weekly_signals, locale },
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
    .select("id, name, crew_id, platform_role, created_at, email, join_status")
    .order("created_at", { ascending: true });
  if (error) {
    console.error("[assigned-plans] loadAssignableMembers", error.message);
    return { members: [], activePlans: [] };
  }
  const rawRows = (data as (MemberLite & { created_at?: string | null; email?: string | null; join_status?: string | null })[] | null) ?? [];
  // 승인된 표식만 — 승인 대기(pending) · 거절(rejected) 회원은 배정 목록에서 뺀다(join_status 없음 = 기존 승인)
  const memberRows = rawRows.filter((m) => {
    const status = m.join_status ?? "approved";
    return status === "approved";
  });
  const crewNames = await loadCrewNameMap(
    db,
    memberRows.map((m) => m.crew_id).filter((v): v is string => Boolean(v)),
  );
  const crewMap = await buildMemberCrewMap(db, memberRows, crewNames);

  let activePlans: ActivePlanBrief[] = [];
  try {
    const { data: active, error: activeError } = await db
      .from("assigned_training_plans")
      .select("id, member_id, title, start_date, race_date, goal_event, race_setup:plan_json->raceSetup, strength_flag:plan_json->strengthIncluded")
      .eq("status", "active");
    if (activeError) {
      if (activeError.code === "42703") {
        // 069 이전/최소 스키마 — goal_event·plan_json 없이 읽는다
        const retry = await db
          .from("assigned_training_plans")
          .select("id, member_id, title, start_date, race_date")
          .eq("status", "active");
        if (!retry.error) {
          activePlans = ((retry.data as { id: string; member_id: string; title: string; start_date: string; race_date: string }[] | null) ?? []).map(
            (a) => ({
              memberId: a.member_id,
              id: a.id,
              title: a.title,
              startDate: String(a.start_date).slice(0, 10),
              raceDate: String(a.race_date).slice(0, 10),
            }),
          );
        }
      } else if (!isMissingAssignedPlanTableError(activeError)) {
        console.warn("[assigned-plans] active plans lookup", activeError.message);
      }
    } else {
      type ActiveRow = {
        id: string;
        member_id: string;
        title: string;
        start_date: string;
        race_date: string;
        goal_event?: string | null;
        race_setup?: unknown;
        strength_flag?: boolean | null;
      };
      activePlans = ((active as ActiveRow[] | null) ?? []).map((a) => {
        // plan_json 전체(수백 KB)를 내려받지 않고 raceSetup JSONB 필드만 골라 읽었다
        const summary = summarizeActivePlanRace({ raceSetup: a.race_setup }, {
          goalEvent: a.goal_event ?? null,
          raceDate: a.race_date ? String(a.race_date).slice(0, 10) : null,
        });
        return {
          memberId: a.member_id,
          id: a.id,
          title: a.title,
          startDate: String(a.start_date).slice(0, 10),
          raceDate: String(a.race_date).slice(0, 10),
          eventLabel: summary.eventLabel,
          mainName: summary.mainName,
          mainDate: summary.mainDate,
          subRaceCount: summary.subRaceCount,
          strengthIncluded: a.strength_flag === true,
        };
      });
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
      email: m.email ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));

  return { members, activePlans };
}

/* ------------------------------------------------------------------ */
/*  069 — 회원 「내 대회 설정」 (메인 대회 · 종목 · 서브 대회)              */
/* ------------------------------------------------------------------ */

function parseRaceOptionDistances(raw: unknown): string[] {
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
    .filter((v) => v && !v.startsWith("@"));
}

/** /my-plan 「내 대회 설정」 — 메인 대회로 고를 수 있는 공용 대회 일정(오늘 이후 · 숨김/취소 제외) */
export async function loadRaceOptionsForPlan(db: SupabaseClient, todayKst: string): Promise<RaceOption[]> {
  try {
    const { data, error } = await db
      .from("crew_shared_marathons")
      .select("id, title, event_date, region, distances, is_hidden, status")
      .eq("is_hidden", false)
      .gte("event_date", todayKst)
      .order("event_date", { ascending: true })
      .limit(80);
    if (error) {
      if (error.code !== "42P01" && error.code !== "PGRST205") {
        console.warn("[assigned-plans] loadRaceOptionsForPlan", error.message);
      }
      return [];
    }
    const rows = (data as { id: string; title: string | null; event_date: string | null; region: string | null; distances: unknown; status: string | null }[] | null) ?? [];
    return rows
      .filter((r) => Boolean(r.title?.trim()))
      .filter((r) => (r.status ?? "").toLowerCase() !== "cancelled")
      .map((r) => ({
        id: r.id,
        title: String(r.title).trim(),
        date: String(r.event_date ?? "").slice(0, 10),
        region: r.region?.trim() || null,
        distances: parseRaceOptionDistances(r.distances),
      }))
      .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date));
  } catch (err) {
    console.warn("[assigned-plans] loadRaceOptionsForPlan threw", err instanceof Error ? err.message : err);
    return [];
  }
}

export type SaveMemberRaceSetupOk = {
  ok: true;
  setup: PlanRaceSetup;
  weeks: number;
  startDate: string;
  raceDate: string;
  title: string;
  goalEvent: RaceSetupEvent;
  goalEventLabel: string;
  goalTimeSec: number;
  timelineChanged: boolean;
  eventChanged: boolean;
  summary: {
    weeks: number;
    taperWeeks: number;
    peakWeeklyKm: number;
    maxLongKm: number;
    qualityDays: number;
    qualityKm: number;
    qualitySharePct: number;
  };
};

export type SaveMemberRaceSetupResult =
  | SaveMemberRaceSetupOk
  | { ok: false; status: number; error: string };

/**
 * 회원 본인의 활성 배정 플랜에 대회 설정(메인 대회 · 종목 · 서브 대회)을 저장한다.
 *  · 본인(member_id) 의 status='active' 행만 업데이트 — 다른 회원 플랜은 절대 건드리지 않는다.
 *  · 종목/날짜 변경 시 buildTrainingPlan 을 다시 돌려 종목별 강도·주기화를 자동 조절한다.
 *  · plan_json(JSONB) 루트의 raceSetup 필드에 저장 — 새 SQL 불필요.
 */
export async function saveMemberRaceSetup(
  db: SupabaseClient,
  memberId: string,
  todayKst: string,
  rawBody: unknown,
  locale?: string | null,
): Promise<SaveMemberRaceSetupResult> {
  const t = getMessages(locale).assignedPlanServer;
  if (!memberId) return { ok: false, status: 401, error: t.errLoginRequired };
  const row = await loadActiveAssignedPlanRow(db, memberId, todayKst);
  if (!row) return { ok: false, status: 404, error: t.errNoCurrentPlan };
  const rawPlan = parseAssignedPlanJson(row.plan_json);
  if (!rawPlan) return { ok: false, status: 422, error: t.errScheduleUnreadable };
  const normalized = normalizeRaceSetupRequest(rawBody, { today: todayKst, locale });
  if (!normalized.ok) return { ok: false, status: 400, error: normalized.error };
  const nowIso = new Date().toISOString();
  const res = applyMemberRaceSetup({
    plan: rawPlan,
    row: {
      start_date: String(row.start_date).slice(0, 10),
      race_date: String(row.race_date).slice(0, 10),
      weeks: row.weeks,
    },
    request: normalized.value,
    today: todayKst,
    nowIso,
    updatedBy: "member",
    locale,
  });
  if (!res.ok) return { ok: false, status: 400, error: res.error };

  const completed = normalizeCompletedDates(row.completed_dates, res.startDate, res.raceDate);
  const { error } = await db
    .from("assigned_training_plans")
    .update({
      title: res.title,
      goal_event: res.goalEvent,
      goal_time_sec: res.goalTimeSec,
      weeks: res.weeks,
      start_date: res.startDate,
      race_date: res.raceDate,
      plan_json: res.plan as unknown as Record<string, unknown>,
      completed_dates: completed,
      updated_at: nowIso,
    })
    .eq("id", row.id)
    .eq("member_id", memberId)
    .eq("status", "active");
  if (error) {
    if (isMissingAssignedPlanTableError(error)) {
      return { ok: false, status: 404, error: t.errNoCurrentPlan };
    }
    console.error("[assigned-plans] saveMemberRaceSetup", error.message);
    return { ok: false, status: 500, error: t.errSaveRaceFailed };
  }
  return {
    ok: true,
    setup: res.setup,
    weeks: res.weeks,
    startDate: res.startDate,
    raceDate: res.raceDate,
    title: res.title,
    goalEvent: res.goalEvent,
    goalEventLabel: res.goalEventLabel,
    goalTimeSec: res.goalTimeSec,
    timelineChanged: res.timelineChanged,
    eventChanged: res.eventChanged,
    summary: summarizePlanIntensity(res.plan),
  };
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
  rawDeliveryMode?: unknown,
  locale?: string | null,
): Promise<CreateAssignedPlansResult> {
  const t = getMessages(locale).assignedPlanServer;
  const memberIds = normalizeMemberIds(rawMemberIds);
  if (memberIds.length === 0) return { ok: false, status: 400, error: t.errChooseMembers };
  if (memberIds.length > 300) return { ok: false, status: 400, error: t.errTooManyMembers };
  const delivery = resolveAssignDelivery(rawDeliveryMode, plan.weeks);

  const { data: memberRows, error: memberError } = await db
    .from("crew_members")
    .select("id, name")
    .in("id", memberIds);
  if (memberError) {
    console.error("[assigned-plans] assign members lookup", memberError.message);
    return { ok: false, status: 500, error: t.errLoadMembers };
  }
  const members = (memberRows as { id: string; name: string }[] | null) ?? [];
  if (members.length !== memberIds.length) {
    return { ok: false, status: 400, error: t.errMembersNotFound };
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
      return { ok: false, status: 503, error: t.errAssignedDbMissing };
    }
    console.error("[assigned-plans] existing active lookup", existingError.message);
    return { ok: false, status: 500, error: t.errCheckExistingFailed };
  }
  const replaced = ((existingActive as { id: string; member_id: string; title: string }[] | null) ?? []).map((r) => ({
    memberId: r.member_id,
    memberName: memberNameMap.get(r.member_id) ?? t.unknownMember,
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
      return { ok: false, status: 500, error: t.errCleanupActiveFailed };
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
    delivery_mode: delivery.deliveryMode,
    released_until_week: delivery.releasedUntilWeek,
    // 065 — 신규 배정은 회원에게 알릴 새 변경(불 ON)
    last_notified_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
  }));

  const insertWithFallback = async (rows: Record<string, unknown>[]) => {
    const res = await db.from("assigned_training_plans").insert(rows).select("id, member_id");
    return { data: res.data, error: res.error as DbError };
  };

  let inserted: unknown = null;
  let insertError: DbError = null;
  {
    const res = await insertWithFallback(insertRows);
    inserted = res.data;
    insertError = res.error;
  }
  if (insertError && isMissingSeenColumnError(insertError)) {
    // 065 마이그레이션 전 — member_seen_*·last_notified_at 없이 저장(읽음 전 불 ON 으로 동작)
    const noSeenRows = insertRows.map((r) => {
      const copy = { ...r } as Record<string, unknown>;
      delete copy.last_notified_at;
      return copy;
    });
    const retry = await insertWithFallback(noSeenRows);
    inserted = retry.data;
    insertError = retry.error;
    if (!insertError) {
      // 성공했으면 아래 063 폴백은 다시 시도하지 않는다
    } else if (isMissingDeliveryColumnError(insertError)) {
      const legacyRows = noSeenRows.map((r) => {
        const copy = { ...r } as Record<string, unknown>;
        delete copy.delivery_mode;
        delete copy.released_until_week;
        return copy;
      });
      const retry2 = await insertWithFallback(legacyRows);
      inserted = retry2.data;
      insertError = retry2.error;
    }
  } else if (insertError && isMissingDeliveryColumnError(insertError)) {
    // 063 마이그레이션 전 — 새 컬럼 없이 저장(기본 전체 공개로 동작)
    const legacyRows = insertRows.map((r) => {
      const copy = { ...r } as Record<string, unknown>;
      delete copy.delivery_mode;
      delete copy.released_until_week;
      return copy;
    });
    const retry = await insertWithFallback(legacyRows);
    inserted = retry.data;
    insertError = retry.error;
  }
  if (insertError) {
    console.error("[assigned-plans] insert assigned plans", insertError.message);
    return { ok: false, status: 500, error: t.errAssignSaveFailed };
  }
  const created = ((inserted as { id: string; member_id: string }[] | null) ?? []).map((r) => ({
    id: r.id,
    memberId: r.member_id,
    memberName: memberNameMap.get(r.member_id) ?? t.unknownMember,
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
  locale?: string | null,
): Promise<UpdateAssignedPlanResult> {
  const t = getMessages(locale).assignedPlanServer;
  if (!id) return { ok: false, status: 400, error: t.errNothingToChange };
  const { data, error } = await db
    .from("assigned_training_plans")
    .select("id, member_id, status")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    if (isMissingAssignedPlanTableError(error)) return { ok: false, status: 404, error: t.errPlanNotFound };
    console.error("[assigned-plans] status lookup", error.message);
    return { ok: false, status: 500, error: t.errLoadPlanFailed };
  }
  const row = data as { id: string; member_id: string; status: AssignedPlanStatus } | null;
  if (!row) return { ok: false, status: 404, error: t.errPlanNotFound };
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
      return { ok: false, status: 500, error: t.errCheckActive };
    }
    if (((otherActive as { id: string }[] | null) ?? []).length > 0) {
      return {
        ok: false,
        status: 409,
        error: t.errAlreadyActivePlan,
      };
    }
  }

  const { error: updateError } = await db
    .from("assigned_training_plans")
    .update(
      nextStatus === "active"
        ? // 다시 활성(재개) → 회원에게 새 변경으로 알림(065)
          { status: nextStatus, last_notified_at: new Date().toISOString(), updated_at: new Date().toISOString() }
        : { status: nextStatus, updated_at: new Date().toISOString() },
    )
    .eq("id", id);
  if (updateError) {
    if (nextStatus === "active" && isMissingSeenColumnError(updateError)) {
      const retry = await db
        .from("assigned_training_plans")
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (!retry.error) return { ok: true, id, status: nextStatus };
    }
    console.error("[assigned-plans] status update", updateError.message);
    return { ok: false, status: 500, error: t.errStatusChangeFailed };
  }
  return { ok: true, id, status: nextStatus };
}

export type DeleteAssignedPlanResult = { ok: true; deletedId: string } | { ok: false; status: number; error: string };

/* ------------------------------------------------------------------ */
/*  관리자 배정 플랜 수정(편집) — 같은 id 유지 · 완료 체크/공개 메타 보존        */
/* ------------------------------------------------------------------ */

const ASSIGNED_PLAN_UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export type AdminAssignedPlanDetailResult =
  | { ok: true; plan: AdminAssignedPlanDetail }
  | { ok: false; status: number; error: string };

/**
 * 관리자 수정 폼 복원용 — 배정 플랜 1건 상세(저장 입력 input · strengthIncluded · raceSetup · 완료 날짜).
 *  · plan_json 에서 수정에 필요한 설정을 읽고 회원명·소속 크루·배정자명을 붙여 돌려준다.
 */
export async function loadAdminAssignedPlanDetail(
  db: SupabaseClient,
  id: string,
  todayKst: string,
  locale?: string | null,
): Promise<AdminAssignedPlanDetailResult> {
  const t = getMessages(locale).assignedPlanServer;
  const planId = String(id ?? "").trim();
  if (!ASSIGNED_PLAN_UUID_RE.test(planId)) {
    return { ok: false, status: 404, error: t.errPlanNotFound };
  }
  const { data, error } = await db.from("assigned_training_plans").select("*").eq("id", planId).maybeSingle();
  if (error) {
    if (isMissingAssignedPlanTableError(error)) {
      return { ok: false, status: 404, error: t.errPlanNotFound };
    }
    console.error("[assigned-plans] admin detail lookup", error.message);
    return { ok: false, status: 500, error: t.errLoadPlanFailed };
  }
  const row = (data as AssignedPlanRow | null) ?? null;
  if (!row) return { ok: false, status: 404, error: t.errPlanNotFound };

  let memberName = t.unknownMember;
  let memberCrews: string[] = [];
  let assignedByName: string | null = null;
  try {
    const peopleIds = Array.from(new Set([row.member_id, row.assigned_by].filter((v): v is string => Boolean(v))));
    const { data: people, error: peopleError } = await db
      .from("crew_members")
      .select("id, name, crew_id, platform_role")
      .in("id", peopleIds);
    if (peopleError) console.warn("[assigned-plans] admin detail members lookup", peopleError.message);
    const peopleRows = (people as MemberLite[] | null) ?? [];
    const memberRow = peopleRows.find((p) => p.id === row.member_id) ?? null;
    if (memberRow?.name) memberName = memberRow.name;
    assignedByName = row.assigned_by
      ? (peopleRows.find((p) => p.id === row.assigned_by)?.name ?? null)
      : null;
    if (memberRow) {
      const crewNames = await loadCrewNameMap(
        db,
        peopleRows.map((p) => p.crew_id).filter((v): v is string => Boolean(v)),
      );
      const crewMap = await buildMemberCrewMap(db, [memberRow], crewNames);
      memberCrews = crewMap.get(memberRow.id) ?? [];
    }
  } catch (err) {
    console.warn("[assigned-plans] admin detail meta threw", err instanceof Error ? err.message : err);
  }

  return {
    ok: true,
    plan: buildAdminAssignedPlanDetail(row, { memberName, memberCrews, assignedByName }, todayKst, locale),
  };
}

export type UpdateAssignedPlanContentResult =
  | {
      ok: true;
      id: string;
      title: string;
      goalEvent: string | null;
      goalTimeSec: number | null;
      weeks: number;
      startDate: string;
      raceDate: string;
      strengthIncluded: boolean;
      /** 엘리트 코칭 엔진 2단계 — ⚡ 엘리트 탄력·발목 강성 모드 저장값 */
      eliteStrengthMode: boolean;
      /** 새 기간과 겹쳐 그대로 유지되는 회원 완료 체크 날짜 */
      preservedCompletedDates: string[];
    }
  | { ok: false; status: number; error: string };

/**
 * 관리자 배정 플랜 「수정 내용 저장」 — 기존 행의 id 를 그대로 유지하고 내용만 바꾼다.
 *  · 업데이트하는 컬럼: title · goal_event · goal_time_sec · weeks · start_date · race_date · plan_json · updated_at 뿐.
 *  · completed_dates(회원 완료 체크)는 건드리지 않는다 — 저장값을 그대로 보존하고, 회원 화면·진행률은
 *    새 기간(start_date ~ race_date)과 겹치는 날짜만 자동으로 집계하므로 겹치는 체크는 최대한 유지된다.
 *  · plan_json 루트의 strengthIncluded · raceSetup 등 기존 메타는 mergeEditedPlanJson 이 보존한다.
 *  · delivery_mode · released_until_week · status · assigned_by 는 바꾸지 않는다(공개 주차·상태 유지).
 */
export async function updateAssignedPlanContent(
  db: SupabaseClient,
  id: string,
  rawBody: unknown,
  locale?: string | null,
): Promise<UpdateAssignedPlanContentResult> {
  const t = getMessages(locale).assignedPlanServer;
  const planId = String(id ?? "").trim();
  if (!ASSIGNED_PLAN_UUID_RE.test(planId)) {
    return { ok: false, status: 404, error: t.errPlanNotFound };
  }
  const body =
    rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {};
  const planWrap =
    body.plan && typeof body.plan === "object" && !Array.isArray(body.plan)
      ? (body.plan as Record<string, unknown>)
      : {};
  const payload: Record<string, unknown> = { ...planWrap, ...body };

  const { data, error } = await db
    .from("assigned_training_plans")
    .select("id, member_id, title, goal_event, goal_time_sec, weeks, start_date, race_date, plan_json, completed_dates, status")
    .eq("id", planId)
    .maybeSingle();
  if (error) {
    if (isMissingAssignedPlanTableError(error)) {
      return { ok: false, status: 404, error: t.errPlanNotFound };
    }
    console.error("[assigned-plans] edit lookup", error.message);
    return { ok: false, status: 500, error: t.errLoadPlanFailed };
  }
  const existing =
    (data as
      | Pick<
          AssignedPlanRow,
          "id" | "member_id" | "title" | "goal_event" | "goal_time_sec" | "weeks" | "start_date" | "race_date" | "plan_json" | "completed_dates" | "status"
        >
      | null) ?? null;
  if (!existing) return { ok: false, status: 404, error: t.errPlanNotFound };

  const existingPlan = parseAssignedPlanJson(existing.plan_json);
  const includeRaw =
    body.includeStrength ?? body.include_strength ?? planWrap.includeStrength ?? planWrap.include_strength;
  let includeStrength: boolean;
  if (includeRaw === true || includeRaw === "true") includeStrength = true;
  else if (includeRaw === false || includeRaw === "false") includeStrength = false;
  else includeStrength = existingPlan?.strengthIncluded === true;

  // 엘리트 코칭 엔진 2단계 — ⚡ 엘리트 탄력·발목 강성 모드(PR #62 수정 폼 round-trip)
  const eliteRaw =
    body.eliteStrengthMode ??
    body.elite_strength_mode ??
    planWrap.eliteStrengthMode ??
    planWrap.elite_strength_mode;
  let eliteStrengthMode: boolean;
  if (eliteRaw === true || eliteRaw === "true") eliteStrengthMode = true;
  else if (eliteRaw === false || eliteRaw === "false") eliteStrengthMode = false;
  else eliteStrengthMode = existingPlan?.eliteStrengthMode === true;
  eliteStrengthMode = includeStrength && eliteStrengthMode;

  const normalized = normalizeAssignPlanPayload({ ...payload, includeStrength, eliteStrengthMode }, locale);
  if (!normalized.ok) return { ok: false, status: 400, error: normalized.error };

  const mergedPlan = mergeEditedPlanJson(existing.plan_json, normalized.value.planJson, {
    includeStrength,
    eliteStrengthMode,
  });
  const nowIso = new Date().toISOString();
  const { data: updated, error: updateError } = await db
    .from("assigned_training_plans")
    .update({
      title: normalized.value.title,
      goal_event: normalized.value.goalEvent,
      goal_time_sec: normalized.value.goalTimeSec,
      weeks: normalized.value.weeks,
      start_date: normalized.value.startDate,
      race_date: normalized.value.raceDate,
      plan_json: mergedPlan as unknown as Record<string, unknown>,
      updated_at: nowIso,
    })
    .eq("id", planId)
    .select("id");
  if (updateError) {
    if (isMissingAssignedPlanTableError(updateError)) {
      return { ok: false, status: 404, error: t.errPlanNotFound };
    }
    console.error("[assigned-plans] edit update", updateError.message);
    return { ok: false, status: 500, error: t.errSaveEditFailed };
  }
  if (!updated || (updated as { id: string }[]).length === 0) {
    return { ok: false, status: 404, error: t.errPlanNotFound };
  }

  const preservedCompletedDates = normalizeCompletedDates(
    existing.completed_dates,
    normalized.value.startDate,
    normalized.value.raceDate,
  );
  return {
    ok: true,
    id: planId,
    title: normalized.value.title,
    goalEvent: normalized.value.goalEvent,
    goalTimeSec: normalized.value.goalTimeSec,
    weeks: normalized.value.weeks,
    startDate: normalized.value.startDate,
    raceDate: normalized.value.raceDate,
    strengthIncluded: includeStrength,
    eliteStrengthMode: normalized.value.eliteStrengthMode,
    preservedCompletedDates,
  };
}

/** 관리자 배정 삭제 — 기록 완전 삭제(하드 삭제) */
export async function deleteAssignedPlan(db: SupabaseClient, id: string, locale?: string | null): Promise<DeleteAssignedPlanResult> {
  const t = getMessages(locale).assignedPlanServer;
  if (!id) return { ok: false, status: 400, error: t.errNothingToDelete };
  const { data, error } = await db.from("assigned_training_plans").delete().eq("id", id).select("id");
  if (error) {
    if (isMissingAssignedPlanTableError(error)) return { ok: false, status: 404, error: t.errPlanNotFound };
    console.error("[assigned-plans] delete", error.message);
    return { ok: false, status: 500, error: t.errDeleteFailed };
  }
  if (!data || (data as { id: string }[]).length === 0) {
    return { ok: false, status: 404, error: t.errAlreadyDeleted };
  }
  return { ok: true, deletedId: id };
}

/* ------------------------------------------------------------------ */
/*  063 — 회원 주간 컨디션 피드백                                         */
/* ------------------------------------------------------------------ */

export type SaveMemberFeedbackResult =
  | { ok: true; weekNumber: number; feedback: MemberWeekFeedback }
  | { ok: false; status: number; error: string };

/**
 * 회원 주간 컨디션/메모 저장 — 본인 활성(비만료) 플랜의 '공개된 주차'에만 허용.
 *  · weekNumber 미지정이면 오늘(KST)이 속한 주차.
 *  · upsert (plan_id, week_number) — 이미 제출한 피드백은 수정된다.
 *  · 엘리트 코칭 엔진 3단계(RED-S 브레이크) — signals 를 같이 보내면 plan_json 루트의
 *    weeklySignalsByWeek[주차] 에 저장한다(새 SQL 없음 · plan_json JSONB 재사용).
 *    signals 를 생략하면(구버전 클라이언트) 저장된 신호는 그대로 둔다.
 */
export async function saveMemberWeekFeedback(
  db: SupabaseClient,
  memberId: string,
  input: { weekNumber?: number | null; condition: MemberCondition; memo?: string | null; signals?: RedsSignals | null },
  todayKst: string,
  opts?: MemberReleaseGateOptions,
  locale?: string | null,
): Promise<SaveMemberFeedbackResult> {
  const t = getMessages(locale).assignedPlanServer;
  const row = await loadActiveAssignedPlanRow(db, memberId, todayKst);
  if (!row) return { ok: false, status: 404, error: t.errNoCurrentPlan };
  const rawPlan = parseAssignedPlanJson(row.plan_json);
  if (!rawPlan) return { ok: false, status: 404, error: t.errNoCurrentPlan };

  const reviews = await loadPlanReviews(db, row.id);
  const prepared = prepareMemberPlanForDate(rawPlan, row, reviews, todayKst, {
    isAdmin: opts?.isAdmin,
    nowMs: opts?.nowMs ?? Date.now(),
  });
  const target = Number.isInteger(input.weekNumber) ? Number(input.weekNumber) : prepared.todayWeekNumber;
  if (target == null || target < 1 || target > prepared.release.totalWeeks) {
    return { ok: false, status: 400, error: prepared.todayWeekNumber == null ? t.errNotTrainingPeriod : t.errWeekInfoMissing };
  }
  if (prepared.release.deliveryMode === "weekly" && target > prepared.release.releasedUntilWeek) {
    return { ok: false, status: 403, error: t.errWeekLockedFeedback };
  }
  const week = rawPlan.weeks[target - 1];
  if (!week) return { ok: false, status: 400, error: t.errWeekInfoMissing };
  if (String(week.startDate).slice(0, 10) > todayKst) {
    return { ok: false, status: 400, error: t.errFeedbackNotStarted };
  }

  const memo = typeof input.memo === "string" ? input.memo.trim().slice(0, 300) || null : null;
  const nowIso = new Date().toISOString();
  const { error } = await db.from("assigned_plan_week_reviews").upsert(
    {
      plan_id: row.id,
      week_number: target,
      member_condition: input.condition,
      member_memo: memo,
      member_submitted_at: nowIso,
    },
    { onConflict: "plan_id,week_number" },
  );
  if (error) {
    if (isMissingWeekReviewTableError(error)) {
      return { ok: false, status: 503, error: t.errFeedbackDbMissing };
    }
    console.error("[assigned-plans] saveMemberWeekFeedback", error.message);
    return { ok: false, status: 500, error: t.errSaveFeedbackFailed };
  }

  // 엘리트 코칭 엔진 3단계 — 주간 피드백 신호 4종을 plan_json 루트 weeklySignalsByWeek[주차] 에 저장.
  //  · 최신 plan_json 을 다시 읽어 병합한다(관리자의 스케줄 수정과 겹쳐도 최신 본문 위에 얹는다).
  //  · 신호 저장은 실패해도 피드백 자체(컨디션·메모)는 이미 저장됐으므로 성공으로 돌려주고 로그만 남긴다.
  let savedSignals: RedsSignals | undefined;
  if (input.signals) {
    savedSignals = normalizeRedsSignals(input.signals);
    try {
      const { data: fresh } = await db
        .from("assigned_training_plans")
        .select("plan_json")
        .eq("id", row.id)
        .maybeSingle();
      const freshRaw = (fresh as { plan_json?: unknown } | null)?.plan_json;
      const freshPlan = parseAssignedPlanJson(freshRaw) ?? rawPlan;
      const mergedSignals = withRedsSignalsForWeek(freshPlan.weeklySignalsByWeek, target, savedSignals);
      const nextPlan = { ...freshPlan, weeklySignalsByWeek: mergedSignals };
      const { error: signalsError } = await db
        .from("assigned_training_plans")
        .update({ plan_json: nextPlan as unknown as Record<string, unknown> })
        .eq("id", row.id)
        .eq("member_id", memberId)
        .eq("status", "active");
      if (signalsError) {
        console.error("[assigned-plans] saveMemberWeekFeedback signals", signalsError.message);
      }
    } catch (err) {
      console.warn("[assigned-plans] saveMemberWeekFeedback signals threw", err instanceof Error ? err.message : err);
    }
  }

  return {
    ok: true,
    weekNumber: target,
    feedback: { condition: input.condition, memo, submittedAt: nowIso, ...(savedSignals ? { signals: savedSignals } : {}) },
  };
}

/* ------------------------------------------------------------------ */
/*  가민 실적 — 해당 주(월~일, KST 날짜) 실제 기록 집계                    */
/* ------------------------------------------------------------------ */

type GarminActivityLite = {
  activity_type: string | null;
  start_time_utc: string | null;
  duration_seconds: number | null;
  distance_meters: number | null;
  avg_hr: number | null;
};
type MileageLogLite = {
  activity_date: string | null;
  distance_km: number | null;
  duration_seconds: number | null;
  activity_type: string | null;
};

/**
 * 해당 주차 실적 요약 — 연동 회원은 garmin_activities 우선(심박 포함), 없으면 crew_mileage_logs 폴백.
 *  · 미연동이면 not_connected, 연동됐지만 기록 0건이면 no_runs — UI 에서 '정직하게 미표시'.
 */
export async function loadWeeklyGarminSummary(
  db: SupabaseClient,
  memberId: string,
  startDate: string,
  endDate: string,
): Promise<GarminWeekSummary> {
  let connected = false;
  let garminUserId: string | null = null;
  try {
    const { data, error } = await db
      .from("crew_garmin_connections")
      .select("garmin_user_id")
      .eq("member_id", memberId)
      .maybeSingle();
    if (!error && data) {
      connected = true;
      garminUserId = (data as { garmin_user_id?: string | null }).garmin_user_id ?? null;
    }
  } catch {
    // 연결 테이블 조회 실패는 미연동으로 처리
  }

  const startIso = new Date(`${startDate}T00:00:00+09:00`).toISOString();
  const endIso = new Date(`${addDaysToDateKey(endDate, 1)}T00:00:00+09:00`).toISOString();
  try {
    const filters = [`member_id.eq.${memberId}`];
    if (garminUserId) filters.push(`garmin_user_id.eq.${garminUserId}`);
    const { data, error } = await db
      .from("garmin_activities")
      .select("activity_type, start_time_utc, duration_seconds, distance_meters, avg_hr")
      .gte("start_time_utc", startIso)
      .lt("start_time_utc", endIso)
      .or(filters.join(","))
      .limit(200);
    if (!error && Array.isArray(data) && data.length > 0) {
      const samples = (data as GarminActivityLite[]).map((r) => ({
        date: isoToKstDateKey(r.start_time_utc),
        distanceKm: Number(r.distance_meters ?? 0) / 1000,
        durationSec: r.duration_seconds ?? null,
        avgHr: r.avg_hr ?? null,
        activityType: r.activity_type ?? null,
      }));
      const summary = summarizeWeeklyActivities(samples, { connected: true, source: "garmin" });
      if (summary.status === "ok") return summary;
    }
  } catch {
    // garmin_activities 조회 실패 → crew_mileage_logs 폴백
  }

  try {
    const { data, error } = await db
      .from("crew_mileage_logs")
      .select("activity_date, distance_km, duration_seconds, activity_type")
      .eq("member_id", memberId)
      .gte("activity_date", startDate)
      .lte("activity_date", endDate)
      .limit(200);
    if (!error && Array.isArray(data) && data.length > 0) {
      const samples = (data as MileageLogLite[]).map((r) => ({
        date: r.activity_date,
        distanceKm: Number(r.distance_km ?? 0),
        durationSec: r.duration_seconds ?? null,
        avgHr: null,
        activityType: r.activity_type ?? null,
      }));
      const summary = summarizeWeeklyActivities(samples, {
        connected: connected || samples.length > 0,
        source: "mileage_logs",
      });
      if (summary.status === "ok") return summary;
    }
  } catch {
    // 폴백 조회도 실패하면 아래에서 정직하게 0건 처리
  }

  return emptyGarminSummary(connected ? "no_runs" : "not_connected", connected ? "garmin" : null);
}

/* ------------------------------------------------------------------ */
/*  063 — 관리자 주간 리뷰 조회 · 다음 주 발행                           */
/* ------------------------------------------------------------------ */

export type AdminWeeklyPlanMeta = {
  id: string;
  title: string;
  memberId: string;
  memberName: string;
  status: AssignedPlanStatus;
  deliveryMode: PlanDeliveryMode;
  totalWeeks: number;
  releasedUntilWeek: number;
  nextLockedWeek: number | null;
  startDate: string;
  raceDate: string;
  today: string;
};

export type AdminWeeklyReviewPayload = {
  plan: AdminWeeklyPlanMeta;
  reviewWeek: {
    weekNumber: number;
    startDate: string;
    endDate: string;
    phase: string;
    phaseName: string;
    theme: string;
    focus: string;
    isDeload: boolean;
    totalKm: number;
    isAdjusted: boolean;
  };
  completion: {
    scheduledCount: number;
    completedCount: number;
    completionRate: number;
    percent: number;
  };
  feedback: {
    condition: MemberCondition | null;
    memo: string | null;
    submittedAt: string | null;
    /** 엘리트 코칭 엔진 3단계 — 그 주차 주간 피드백 신호 4종(없으면 null) */
    signals: RedsSignals | null;
  };
  garmin: GarminWeekSummary;
  nextWeek: null | {
    weekNumber: number;
    startDate: string;
    endDate: string;
    phase: string;
    phaseName: string;
    theme: string;
    focus: string;
    totalKm: number;
    isTaper: boolean;
    isPublished: boolean;
    publishedAt: string | null;
    adjustmentKind: AdjustmentKind;
    coachNote: string;
    existingAdjustedDays: PlannerDay[] | null;
    originalDays: PlannerDay[];
  };
  recommendation: AdaptiveRecommendation | null;
  weeks: { index: number; startDate: string; endDate: string; phaseName: string; theme: string; isReleased: boolean }[];
};

export type AdminWeeklyReviewResult =
  | { ok: true; data: AdminWeeklyReviewPayload }
  | { ok: false; status: number; error: string };

/** 관리자 「주간 피드백 · 다음 주 발행」 모달 데이터 — 완료율·컨디션·가민 실적·자동 조정 초안 */
export async function loadAdminWeeklyReview(
  db: SupabaseClient,
  planId: string,
  weekParam: number | null,
  todayKst: string,
  locale?: string | null,
): Promise<AdminWeeklyReviewResult> {
  const t = getMessages(locale).assignedPlanServer;
  if (!planId) return { ok: false, status: 400, error: t.errFindPlanFailed };
  const { data, error } = await db.from("assigned_training_plans").select("*").eq("id", planId).maybeSingle();
  if (error) {
    if (isMissingAssignedPlanTableError(error)) return { ok: false, status: 404, error: t.errPlanNotFound };
    console.error("[assigned-plans] weekly review plan lookup", error.message);
    return { ok: false, status: 500, error: t.errLoadPlanFailed };
  }
  const row = (data as AssignedPlanRow | null) ?? null;
  if (!row) return { ok: false, status: 404, error: t.errPlanNotFound };
  const plan = parseAssignedPlanJson(row.plan_json);
  if (!plan) return { ok: false, status: 422, error: t.errInvalidSavedSchedule };

  const totalWeeks = plan.weeks.length;
  const release = resolvePlanRelease(row, totalWeeks);
  const reviews = await loadPlanReviews(db, row.id);
  const byWeek = new Map<number, PlanWeekReviewLite>();
  for (const r of reviews) {
    const n = Number(r.week_number);
    if (Number.isInteger(n) && n >= 1) byWeek.set(n, r);
  }

  const defaultWeek = weekNumberContainingDate(plan.weeks, todayKst) ?? release.releasedUntilWeek ?? 1;
  const requested = Number.isInteger(weekParam) ? Number(weekParam) : defaultWeek;
  const reviewWeekNumber = Math.min(totalWeeks, Math.max(1, requested));
  const reviewWeek = plan.weeks[reviewWeekNumber - 1];

  const reviewRow = byWeek.get(reviewWeekNumber) ?? null;
  const adjustedCurrent = reviewRow ? normalizeAdjustedDays(reviewRow.adjusted_days_json) : null;
  const useAdjusted = Boolean(adjustedCurrent && adjustedDaysMatchWeek(adjustedCurrent, reviewWeek.days));
  const effectiveDays = useAdjusted ? (adjustedCurrent as PlannerDay[]) : reviewWeek.days;

  const start = String(row.start_date).slice(0, 10);
  const race = String(row.race_date).slice(0, 10);
  const completedDates = normalizeCompletedDates(row.completed_dates, start, race);
  const completion = summarizeWeekCompletion(effectiveDays, completedDates);
  const garmin = await loadWeeklyGarminSummary(db, row.member_id, reviewWeek.startDate, reviewWeek.endDate);

  const nextRaw = plan.weeks[reviewWeekNumber] ?? null;
  let nextWeek: AdminWeeklyReviewPayload["nextWeek"] = null;
  let recommendation: AdaptiveRecommendation | null = null;
  if (nextRaw) {
    const isTaper = isTaperWeek(nextRaw, totalWeeks);
    recommendation = buildAdaptiveRecommendation({
      currentWeekDays: effectiveDays,
      completedDates,
      memberCondition: reviewRow?.member_condition ?? null,
      nextWeekDays: nextRaw.days,
      isTaper,
    });
    const nextReviewRow = byWeek.get(nextRaw.index) ?? null;
    const existingAdjusted = nextReviewRow ? normalizeAdjustedDays(nextReviewRow.adjusted_days_json) : null;
    nextWeek = {
      weekNumber: nextRaw.index,
      startDate: nextRaw.startDate,
      endDate: nextRaw.endDate,
      phase: nextRaw.phase,
      phaseName: nextRaw.phaseName,
      theme: nextRaw.theme,
      focus: nextRaw.focus,
      totalKm: totalPlanKm(nextRaw.days),
      isTaper,
      isPublished: release.releasedUntilWeek >= nextRaw.index,
      publishedAt: nextReviewRow?.published_at ?? null,
      adjustmentKind:
        normalizeAdjustmentKind(nextReviewRow?.adjustment_kind) ?? recommendation.recommendedKind,
      coachNote: nextReviewRow?.coach_note ?? "",
      existingAdjustedDays:
        existingAdjusted && adjustedDaysMatchWeek(existingAdjusted, nextRaw.days) ? existingAdjusted : null,
      originalDays: nextRaw.days,
    };
  }

  let memberName = t.unknownMember;
  try {
    const { data: m } = await db.from("crew_members").select("name").eq("id", row.member_id).maybeSingle();
    if (m && (m as { name?: string }).name) memberName = String((m as { name: string }).name);
  } catch {
    // 이름 조회 실패 시 기본값
  }

  const dataPayload: AdminWeeklyReviewPayload = {
    plan: {
      id: row.id,
      title: row.title,
      memberId: row.member_id,
      memberName,
      status: row.status,
      deliveryMode: release.deliveryMode,
      totalWeeks: release.totalWeeks,
      releasedUntilWeek: release.releasedUntilWeek,
      nextLockedWeek: release.nextLockedWeek,
      startDate: start,
      raceDate: race,
      today: todayKst,
    },
    reviewWeek: {
      weekNumber: reviewWeekNumber,
      startDate: reviewWeek.startDate,
      endDate: reviewWeek.endDate,
      phase: reviewWeek.phase,
      phaseName: reviewWeek.phaseName,
      theme: reviewWeek.theme,
      focus: reviewWeek.focus,
      isDeload: reviewWeek.isDeload,
      totalKm: totalPlanKm(effectiveDays),
      isAdjusted: useAdjusted,
    },
    completion: {
      scheduledCount: completion.scheduledCount,
      completedCount: completion.completedCount,
      completionRate: completion.completionRate,
      percent: completion.percent,
    },
    feedback: {
      condition: reviewRow?.member_condition ?? null,
      memo: reviewRow?.member_memo ?? null,
      submittedAt: reviewRow?.member_submitted_at ?? null,
      signals: parseRedsSignalsByWeek(plan.weeklySignalsByWeek)[String(reviewWeekNumber)] ?? null,
    },
    garmin,
    nextWeek,
    recommendation,
    weeks: plan.weeks.map((w) => ({
      index: w.index,
      startDate: w.startDate,
      endDate: w.endDate,
      phaseName: w.phaseName,
      theme: w.theme,
      isReleased: w.index <= release.releasedUntilWeek,
    })),
  };
  return { ok: true, data: dataPayload };
}

export type PublishWeeklyResult =
  | {
      ok: true;
      planId: string;
      weekNumber: number;
      deliveryMode: PlanDeliveryMode;
      releasedUntilWeek: number;
      totalWeeks: number;
      publishedAt: string;
    }
  | { ok: false; status: number; error: string };

/**
 * 관리자 다음 주 발행 — 조정 종류·수정된 7일 일정·코치 메모 저장 + released_until_week 갱신.
 *  · weekNumber 미지정 + deliveryMode 지정이면 공개 방식 전환만 수행(전체 공개 ↔ 1주씩 공개).
 *  · adjustedDays 는 그 주차 원본과 같은 날짜의 7일(PlannerDay[])이어야 한다.
 */
export async function publishAdminWeeklyWeek(
  db: SupabaseClient,
  adminId: string,
  body: Record<string, unknown>,
  todayKst: string,
  locale?: string | null,
): Promise<PublishWeeklyResult> {
  const t = getMessages(locale).assignedPlanServer;
  void todayKst;
  const planId = String(body.planId ?? body.plan_id ?? "").trim();
  if (!planId) return { ok: false, status: 400, error: t.errFindPlanFailed };
  const { data, error } = await db.from("assigned_training_plans").select("*").eq("id", planId).maybeSingle();
  if (error) {
    if (isMissingAssignedPlanTableError(error)) return { ok: false, status: 404, error: t.errPlanNotFound };
    console.error("[assigned-plans] publish plan lookup", error.message);
    return { ok: false, status: 500, error: t.errLoadPlanFailed };
  }
  const row = (data as AssignedPlanRow | null) ?? null;
  if (!row) return { ok: false, status: 404, error: t.errPlanNotFound };
  const plan = parseAssignedPlanJson(row.plan_json);
  if (!plan) return { ok: false, status: 422, error: t.errInvalidSavedSchedule };

  const totalWeeks = plan.weeks.length;
  const currentRelease = resolvePlanRelease(row, totalWeeks);
  const nowIso = new Date().toISOString();

  const rawMode = body.deliveryMode ?? body.delivery_mode;
  let nextMode: PlanDeliveryMode = currentRelease.deliveryMode;
  if (rawMode !== undefined && rawMode !== null && rawMode !== "") {
    const m = String(rawMode).trim().toLowerCase();
    if (m !== "weekly" && m !== "full") return { ok: false, status: 400, error: t.errInvalidDeliveryMode };
    nextMode = m;
  }

  const rawWeek = body.weekNumber ?? body.week_number;
  const hasWeek = rawWeek !== undefined && rawWeek !== null && rawWeek !== "";
  const weekNumber = hasWeek ? Math.floor(Number(rawWeek)) : 0;

  // 공개 방식 전환만 (주차 발행 없이)
  if (!hasWeek) {
    if (rawMode === undefined || rawMode === null || rawMode === "") {
      return { ok: false, status: 400, error: t.errChoosePublishWeek };
    }
    // 전체 공개 → 1주씩 공개로 되돌리면 오늘(KST)이 속한 주차까지만 공개 상태로 맞춘다
    const todayWeek = weekNumberContainingDate(plan.weeks, todayKst) ?? 1;
    const nextReleased =
      nextMode === "full"
        ? totalWeeks
        : currentRelease.deliveryMode === "full"
          ? Math.min(totalWeeks, Math.max(1, todayWeek))
          : Math.min(totalWeeks, Math.max(1, currentRelease.releasedUntilWeek));
    const widens = nextReleased > currentRelease.releasedUntilWeek;
    let { error: upErr } = await db
      .from("assigned_training_plans")
      .update(
        widens
          ? // 공개 범위가 넓어지면(1주씩 → 전체 공개 등) 회원에게 알릴 새 변경(065)
            { delivery_mode: nextMode, released_until_week: nextReleased, last_notified_at: nowIso, updated_at: nowIso }
          : { delivery_mode: nextMode, released_until_week: nextReleased, updated_at: nowIso },
      )
      .eq("id", planId);
    if (upErr && widens && isMissingSeenColumnError(upErr)) {
      // 065 마이그레이션 전 — 알림 시각 없이 공개 방식만 바꾼다
      const retry = await db
        .from("assigned_training_plans")
        .update({ delivery_mode: nextMode, released_until_week: nextReleased, updated_at: nowIso })
        .eq("id", planId);
      upErr = retry.error;
    }
    if (upErr) {
      if (isMissingDeliveryColumnError(upErr)) {
        return { ok: false, status: 503, error: t.errWeeklyDbMissing };
      }
      console.error("[assigned-plans] delivery mode update", upErr.message);
      return { ok: false, status: 500, error: t.errChangeDeliveryFailed };
    }
    return {
      ok: true,
      planId,
      weekNumber: 0,
      deliveryMode: nextMode,
      releasedUntilWeek: nextReleased,
      totalWeeks,
      publishedAt: nowIso,
    };
  }

  if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > totalWeeks) {
    return { ok: false, status: 400, error: t.errInvalidPublishWeek };
  }
  const targetWeek = plan.weeks[weekNumber - 1];

  let days: PlannerDay[] | null = null;
  if (body.adjustedDays !== undefined && body.adjustedDays !== null) {
    const normalized = normalizeAdjustedDays(body.adjustedDays);
    if (!normalized || !adjustedDaysMatchWeek(normalized, targetWeek.days)) {
      return { ok: false, status: 400, error: t.errAdjustedMismatch };
    }
    days = normalized;
  }

  let adjustmentKind = normalizeAdjustmentKind(body.adjustmentKind ?? body.adjustment_kind);
  if (!adjustmentKind) {
    if (days) adjustmentKind = "custom";
    else return { ok: false, status: 400, error: t.errChooseAdjustKind };
  }
  if (!days && (adjustmentKind === "reduce_15" || adjustmentKind === "reduce_25_recovery" || adjustmentKind === "boost_5" || adjustmentKind === "custom")) {
    return { ok: false, status: 400, error: t.errAdjustedDaysRequired };
  }

  const coachNote = typeof body.coachNote === "string" || typeof body.coach_note === "string"
    ? String(body.coachNote ?? body.coach_note).trim().slice(0, 300) || null
    : null;

  const { error: upsertError } = await db.from("assigned_plan_week_reviews").upsert(
    {
      plan_id: planId,
      week_number: weekNumber,
      adjustment_kind: adjustmentKind,
      adjusted_days_json: days,
      coach_note: coachNote,
      published_at: nowIso,
      published_by: adminId,
    },
    { onConflict: "plan_id,week_number" },
  );
  if (upsertError) {
    if (isMissingWeekReviewTableError(upsertError)) {
      return { ok: false, status: 503, error: t.errCoachingDbMissing };
    }
    console.error("[assigned-plans] publish upsert review", upsertError.message);
    return { ok: false, status: 500, error: t.errSavePublishFailed };
  }

  const nextReleased =
    nextMode === "full" ? totalWeeks : Math.max(currentRelease.releasedUntilWeek, weekNumber);
  // 다음 주차 공개 · 코치 스케줄/근력 수정 발행 → 회원에게 알릴 새 변경(065)
  const { error: upErr } = await db
    .from("assigned_training_plans")
    .update({
      delivery_mode: nextMode,
      released_until_week: nextReleased,
      last_notified_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", planId);
  if (upErr) {
    if (isMissingSeenColumnError(upErr)) {
      // 065 마이그레이션 전 — 알림 시각 없이 공개 주차만 갱신
      const retry = await db
        .from("assigned_training_plans")
        .update({ delivery_mode: nextMode, released_until_week: nextReleased, updated_at: nowIso })
        .eq("id", planId);
      if (!retry.error) {
        return {
          ok: true,
          planId,
          weekNumber,
          deliveryMode: nextMode,
          releasedUntilWeek: nextReleased,
          totalWeeks,
          publishedAt: nowIso,
        };
      }
    }
    if (isMissingDeliveryColumnError(upErr)) {
      return { ok: false, status: 503, error: t.errWeeklyDbMissing };
    }
    console.error("[assigned-plans] publish release update", upErr.message);
    return { ok: false, status: 500, error: t.errUpdateReleaseFailed };
  }

  return {
    ok: true,
    planId,
    weekNumber,
    deliveryMode: nextMode,
    releasedUntilWeek: nextReleased,
    totalWeeks,
    publishedAt: nowIso,
  };
}
