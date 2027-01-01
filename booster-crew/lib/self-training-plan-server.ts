/**
 * 일반 회원 러닝 전용 셀프 주간 훈련 프로그램 — 서버(Supabase service role) 헬퍼
 *
 *  · 회원 본인(member_id = 세션 회원)의 활성 플랜만 교체한다 — 타인 member_id 는 절대 건드리지 않는다.
 *  · 새 active 를 넣기 전에 본인의 기존 active 행만 status='archived' 로 보관(회원당 active 1건 유니크 인덱스).
 *  · 저장은 기존 assigned_training_plans 테이블 구조 그대로(새 SQL 없음).
 *  · delivery_mode='weekly' · released_until_week=1 → 기존 토요일 18:00 KST 주차별 공개 게이트 자동 적용.
 *  · includeStrength=false(러닝 전용) — buildSelfTrainingPlan 이 요청과 무관하게 서버에서 강제한다.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { loadActiveAssignedPlanRow } from "@/lib/assigned-training-plans-server";
import { getMessages } from "@/lib/i18n/messages";
import { buildSelfPlanInsertRow, buildSelfTrainingPlan, stripStrengthFromPlan } from "@/lib/self-training-plan";
import {
  SELF_PLAN_DEFAULT_CONDITION,
  normalizeSelfPlanCondition,
  type SelfPlanCondition,
} from "@/lib/self-plan-v2";
import {
  applyRaceSetupToPlan,
  readStoredRaceSetup,
  type PlanRaceSetup,
  type SubRaceDistance,
  type SubRaceIntensity,
} from "@/lib/training-plan-race-setup";
import {
  PLANNER_WEEKDAYS,
  type PlannerGender,
} from "@/lib/training-planner-patterns";
import {
  buildTrainingPlan,
  isPlannerIntensityMode,
  isPlannerInjuryStatus,
  isPlannerRunningExperience,
  normalizePlannerIntensityMode,
  type PlannerDurationKey,
  type PlannerInput,
  type PlannerIntensityMode,
  type PlannerInjuryStatus,
  type PlannerRunningExperience,
  type PlannerWeekday,
  type TrainingPlan,
} from "@/lib/training-planner";

type DbError = { message?: string; code?: string } | null | undefined;

function isMissingAssignedPlanTableError(error: DbError): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST202") return true;
  return /assigned_training_plans/i.test(error.message ?? "") && /does not exist|not find|schema cache/i.test(error.message ?? "");
}

function isMissingDeliveryColumnError(error: DbError): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  return /(delivery_mode|released_until_week)/i.test(error.message ?? "");
}

function isMissingSeenColumnError(error: DbError): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  return /(member_seen_at|member_seen_date|last_notified_at)/i.test(error.message ?? "");
}

function isUniqueViolation(error: DbError): boolean {
  return Boolean(error && (error.code === "23505" || /duplicate key|unique constraint/i.test(error.message ?? "")));
}

function parsePlanJsonRecord(raw: unknown): Record<string, unknown> | null {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export type SelfPlanActiveBrief = {
  id: string;
  title: string;
  selfGenerated: boolean;
  createdAt: string | null;
};

/** 세션 회원 본인의 활성(active) 플랜 1건 요약 — 만료 여부와 무관하게 active 행을 찾는다(유니크 인덱스 대비). */
export async function loadActiveSelfPlanBrief(
  db: SupabaseClient,
  memberId: string,
): Promise<SelfPlanActiveBrief | null> {
  if (!memberId) return null;
  try {
    const { data, error } = await db
      .from("assigned_training_plans")
      .select("id, title, plan_json, created_at")
      .eq("member_id", memberId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      if (!isMissingAssignedPlanTableError(error)) {
        console.warn("[self-plan] loadActiveSelfPlanBrief", error.message);
      }
      return null;
    }
    if (!data) return null;
    const row = data as { id: string; title: string; plan_json?: unknown; created_at?: string | null };
    const planJson = parsePlanJsonRecord(row.plan_json);
    return {
      id: row.id,
      title: row.title,
      selfGenerated: planJson?.selfGenerated === true,
      createdAt: row.created_at ?? null,
    };
  } catch (err) {
    console.warn("[self-plan] loadActiveSelfPlanBrief threw", err instanceof Error ? err.message : err);
    return null;
  }
}

export type CreateSelfAssignedPlanResult =
  | {
      ok: true;
      id: string | null;
      title: string;
      goalEvent: string;
      goalTimeSec: number;
      weeks: number;
      startDate: string;
      raceDate: string;
      intensityMode: PlannerIntensityMode;
      condition: SelfPlanCondition;
      intensityChoice: PlannerIntensityMode | null;
      includeStrength: false;
      selfGenerated: true;
      deliveryMode: "weekly";
      releasedUntilWeek: number;
      replaced: { id: string; title: string } | null;
    }
  | {
      ok: false;
      status: number;
      error: string;
      code?: string;
      activePlan?: SelfPlanActiveBrief;
    };

/**
 * 회원 본인의 러닝 전용 주간 프로그램 생성·저장.
 *  · body.replace === true 이고 이미 active 플랜이 있으면 본인 active 행만 archived 후 새 active 삽입.
 *  · replace 없이 active 플랜이 있으면 409 + activePlan 요약(클라이언트가 교체 확인 후 다시 요청).
 *  · includeStrength 는 요청과 무관하게 항상 false(러닝 전용).
 */
export async function createSelfAssignedPlan(
  db: SupabaseClient,
  member: { id: string; name: string },
  rawBody: unknown,
  todayKst: string,
  locale?: string | null,
): Promise<CreateSelfAssignedPlanResult> {
  const t = getMessages(locale).selfPlan;
  if (!member?.id) return { ok: false, status: 401, error: t.errorLogin };

  const built = buildSelfTrainingPlan(rawBody, {
    memberName: member.name,
    todayKey: todayKst,
    locale,
  });
  if (!built.ok) return { ok: false, status: 400, error: built.error };

  const body =
    rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {};
  const replaceRequested = body.replace === true || body.replace === "true";

  // 본인(member_id = 세션 회원)의 active 행만 조회 — 타인 플랜은 읽지도 건드리지도 않는다.
  const existing = await loadActiveSelfPlanBrief(db, member.id);
  if (existing && !replaceRequested) {
    return {
      ok: false,
      status: 409,
      error: t.errorActivePlanExists,
      code: "active_plan_exists",
      activePlan: existing,
    };
  }

  const nowIso = new Date().toISOString();
  let replaced: { id: string; title: string } | null = null;
  if (existing) {
    const { error: archiveError } = await db
      .from("assigned_training_plans")
      .update({ status: "archived", updated_at: nowIso })
      .eq("member_id", member.id)
      .eq("status", "active");
    if (archiveError) {
      if (isMissingAssignedPlanTableError(archiveError)) {
        return { ok: false, status: 503, error: t.errorGeneric };
      }
      console.error("[self-plan] archive previous active", archiveError.message);
      return { ok: false, status: 500, error: t.errorGeneric };
    }
    replaced = { id: existing.id, title: existing.title };
  }

  const row = buildSelfPlanInsertRow(built.plan, member.id, nowIso);

  const insertWithFallback = async (rows: Record<string, unknown>[]) => {
    const res = await db.from("assigned_training_plans").insert(rows).select("id, member_id");
    return { data: res.data, error: res.error as DbError };
  };

  let inserted: unknown = null;
  let insertError: DbError = null;
  {
    const res = await insertWithFallback([row as unknown as Record<string, unknown>]);
    inserted = res.data;
    insertError = res.error;
  }
  if (insertError && isMissingSeenColumnError(insertError)) {
    const noSeen = { ...row } as Record<string, unknown>;
    delete noSeen.last_notified_at;
    const retry = await insertWithFallback([noSeen]);
    inserted = retry.data;
    insertError = retry.error;
    if (insertError && isMissingDeliveryColumnError(insertError)) {
      const legacy = { ...noSeen };
      delete legacy.delivery_mode;
      delete legacy.released_until_week;
      const retry2 = await insertWithFallback([legacy]);
      inserted = retry2.data;
      insertError = retry2.error;
    }
  } else if (insertError && isMissingDeliveryColumnError(insertError)) {
    const legacy = { ...row } as Record<string, unknown>;
    delete legacy.delivery_mode;
    delete legacy.released_until_week;
    const retry = await insertWithFallback([legacy]);
    inserted = retry.data;
    insertError = retry.error;
  }

  if (insertError) {
    if (isUniqueViolation(insertError)) {
      return { ok: false, status: 409, error: t.errorActivePlanExists, code: "active_plan_exists" };
    }
    if (isMissingAssignedPlanTableError(insertError)) {
      return { ok: false, status: 503, error: t.errorGeneric };
    }
    console.error("[self-plan] insert self plan", insertError.message);
    return { ok: false, status: 500, error: t.errorGeneric };
  }

  const insertedRow = (Array.isArray(inserted) ? inserted[0] : inserted) as { id?: string } | null | undefined;
  return {
    ok: true,
    id: insertedRow?.id ?? null,
    title: built.title,
    goalEvent: built.goalEvent,
    goalTimeSec: built.goalTimeSec,
    weeks: built.weeks,
    startDate: built.startDate,
    raceDate: built.raceDate,
    intensityMode: built.intensityMode,
    condition: built.condition,
    intensityChoice: built.intensityChoice,
    includeStrength: false,
    selfGenerated: true,
    deliveryMode: "weekly",
    releasedUntilWeek: 1,
    replaced,
  };
}

/* ------------------------------------------------------------------ */
/*  내 훈련 플랜 v2 — /my-plan 에서 강도 바로 바꾸기 · 생성 화면 초기값     */
/* ------------------------------------------------------------------ */

export type UpdateSelfPlanIntensityResult =
  | { ok: true; intensityMode: PlannerIntensityMode; title: string; condition: SelfPlanCondition | null }
  | { ok: false; status: number; error: string };

/**
 * 회원이 /my-plan 에서 「내 훈련 플랜」 강도(4단계)만 바로 바꾼다.
 *  · 본인(member_id) 의 활성 셀프 플랜(selfGenerated=true)만 대상 — 관리자 배정 플랜·타인 플랜은 건드리지 않는다.
 *  · 저장된 plan.input 으로 같은 기간·같은 대회 설정 그대로 다시 계산한다(날짜·완료 체크·공개 주차 유지).
 *  · 새 SQL 없음 — plan_json 루트의 intensityMode 만 다시 계산해 업데이트한다.
 */
export async function updateSelfPlanIntensity(
  db: SupabaseClient,
  memberId: string,
  rawIntensity: unknown,
  todayKst: string,
  locale?: string | null,
): Promise<UpdateSelfPlanIntensityResult> {
  const t = getMessages(locale).selfPlan;
  if (!memberId) return { ok: false, status: 401, error: t.errorLogin };
  const nextModeRaw = rawIntensity ?? null;
  if (!isPlannerIntensityMode(nextModeRaw)) return { ok: false, status: 400, error: t.errorIntensity };
  const nextMode: PlannerIntensityMode = nextModeRaw;

  const row = await loadActiveAssignedPlanRow(db, memberId, todayKst);
  if (!row) return { ok: false, status: 404, error: t.errorSelfPlanMissing };
  const stored = parsePlanJsonRecord(row.plan_json);
  if (!stored || stored.selfGenerated !== true) {
    return { ok: false, status: 403, error: t.errorSelfPlanOnly };
  }
  const rawInput = stored.input;
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return { ok: false, status: 422, error: t.errorGeneric };
  }
  const input = rawInput as PlannerInput;
  let rebuilt;
  try {
    rebuilt = buildTrainingPlan({ ...input, intensityMode: nextMode });
  } catch (err) {
    console.error('[self-plan] rebuild intensity failed', err);
    return { ok: false, status: 500, error: t.errorGeneric };
  }
  // /my-plan 에서 직접 고른 강도가 우선한다 — 이전 컨디션 자동 조절 표시는 해제
  const condition: SelfPlanCondition = SELF_PLAN_DEFAULT_CONDITION;
  rebuilt.strengthIncluded = false;
  rebuilt.eliteStrengthMode = false;
  rebuilt.includeStrength = false;
  rebuilt.selfGenerated = true;
  rebuilt.source = 'self';
  rebuilt.intensityMode = nextMode;
  rebuilt.intensityChoice = null;
  rebuilt.conditionFeedback = condition;
  // 주차별 주간 피드백 신호(엘리트 코칭 엔진) · 안전 경고는 저장값 그대로 유지
  if (stored.weeklySignalsByWeek && typeof stored.weeklySignalsByWeek === 'object') {
    rebuilt.weeklySignalsByWeek = stored.weeklySignalsByWeek as TrainingPlanWeeklySignals;
  }
  // 일별 컨디션 체크 기록도 강도 재계산에서 그대로 유지한다(다음 주 자동 조정 근거)
  if (stored.dailyConditionsByDate && typeof stored.dailyConditionsByDate === 'object') {
    rebuilt.dailyConditionsByDate = stored.dailyConditionsByDate as NonNullable<TrainingPlan['dailyConditionsByDate']>;
  }
  const setup = readStoredRaceSetup(stored) as PlanRaceSetup | null;
  const finalPlan = setup ? applyRaceSetupToPlan(rebuilt, setup) : rebuilt;
  finalPlan.strengthIncluded = false;
  finalPlan.eliteStrengthMode = false;
  finalPlan.includeStrength = false;
  finalPlan.selfGenerated = true;
  finalPlan.source = 'self';
  finalPlan.intensityMode = nextMode;
  finalPlan.intensityChoice = null;
  finalPlan.conditionFeedback = condition;
  stripStrengthFromPlan(finalPlan);

  const nowIso = new Date().toISOString();
  const title = `${finalPlan.goal.label} ${finalPlan.goal.timeLabel} (${finalPlan.weeksCount}주)`.slice(0, 120);
  const { error } = await db
    .from('assigned_training_plans')
    .update({
      title,
      goal_event: finalPlan.goal.distance,
      goal_time_sec: Math.round(finalPlan.goal.seconds),
      plan_json: finalPlan as unknown as Record<string, unknown>,
      updated_at: nowIso,
    })
    .eq('id', row.id)
    .eq('member_id', memberId)
    .eq('status', 'active');
  if (error) {
    if (isMissingAssignedPlanTableError(error)) return { ok: false, status: 404, error: t.errorSelfPlanMissing };
    console.error('[self-plan] update intensity', error.message);
    return { ok: false, status: 500, error: t.errorGeneric };
  }
  return { ok: true, intensityMode: nextMode, title, condition };
}

/** 주차별 주간 피드백 신호(엘리트 코칭 엔진) — plan_json 루트 저장값 그대로 유지 */
type TrainingPlanWeeklySignals = NonNullable<TrainingPlan['weeklySignalsByWeek']>;

/** 생성·수정 화면 초기값 — 저장된 「내 훈련 플랜」(활성 또는 최근 보관)에서 키·체중·요일 등 모든 선택을 그대로 복원한다 */
export type SelfPlanInitial = {
  goalDistance: '10k' | 'half' | 'full';
  goalSeconds: number;
  currentDistance: '5k' | '10k' | 'half' | 'full' | null;
  currentSeconds: number | null;
  daysPerWeek: number;
  pointDays: PlannerWeekday[];
  duration: PlannerDurationKey;
  raceDate: string;
  mainName: string;
  mainRaceId: string | null;
  subs: Array<{ name: string; date: string; distance: SubRaceDistance; intensity: SubRaceIntensity }>;
  /** 컨디션 자동 조절 전 회원이 고른 강도 */
  intensityChoice: PlannerIntensityMode;
  /** 실제 저장된(컨디션 조절 반영) 강도 */
  intensityMode: PlannerIntensityMode;
  condition: SelfPlanCondition;
  runningExperience: PlannerRunningExperience | null;
  injuryStatus: PlannerInjuryStatus | null;
  gender: PlannerGender;
  heightCm: number | null;
  weightKg: number | null;
  title: string;
};

export type SelfPlanPageData = {
  /** 지금 진행 중인 내 훈련 플랜(활성 · 비만료 · 셀프 생성) — 없으면 null */
  activePlan: {
    id: string;
    title: string;
    raceDate: string;
    daysPerWeek: number;
    intensityMode: PlannerIntensityMode;
    goalEventLabel: string | null;
  } | null;
  /** 저장된 값으로 복원한 초기값(활성 셀프 플랜 → 없으면 최근 셀프 플랜 보관본의 신체·요일 기억값) */
  initial: SelfPlanInitial | null;
};

function roundPositive(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function toInitialFromStored(stored: Record<string, unknown>): SelfPlanInitial | null {
  const rawInput = stored.input;
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) return null;
  const input = rawInput as Partial<PlannerInput>;
  const goalDistance = input.goalDistance === 'half' || input.goalDistance === 'full' ? input.goalDistance : '10k';
  const goalSeconds = roundPositive(input.goalSeconds);
  if (!goalSeconds) return null;
  const setup = readStoredRaceSetup(stored);
  const savedDays = Number(input.daysPerWeek);
  const daysPerWeek = Number.isInteger(savedDays) && savedDays >= 3 && savedDays <= 6 ? savedDays : 5;
  const rawPoint = Array.isArray(input.pointDays) ? input.pointDays : [];
  let pointDays: PlannerWeekday[] = PLANNER_WEEKDAYS.filter((d) => rawPoint.includes(d));
  if (pointDays.length < 2 || pointDays.length > 3) pointDays = ['목', '일'];
  const duration = (input.duration && typeof input.duration === 'string' ? input.duration : '4m') as PlannerDurationKey;
  const currentDistance =
    input.currentDistance === '5k' || input.currentDistance === '10k' || input.currentDistance === 'half' || input.currentDistance === 'full'
      ? input.currentDistance
      : null;
  const intensityMode = normalizePlannerIntensityMode(stored.intensityMode ?? input.intensityMode);
  const choiceRaw = stored.intensityChoice;
  const intensityChoice = isPlannerIntensityMode(choiceRaw) ? choiceRaw : intensityMode;
  const gender: PlannerGender = input.gender === 'female' ? 'female' : 'male';
  const heightCm = roundPositive(input.heightCm);
  const weightKg = roundPositive(input.weightKg);
  const raceDate = setup && /^\d{4}-\d{2}-\d{2}$/.test(setup.mainDate) ? setup.mainDate : '';
  return {
    goalDistance,
    goalSeconds,
    currentDistance,
    currentSeconds: currentDistance ? roundPositive(input.currentSeconds) : null,
    daysPerWeek,
    pointDays,
    duration,
    raceDate,
    mainName: setup?.mainName ?? '',
    mainRaceId: setup?.mainRaceId ?? null,
    subs: (setup?.subs ?? []).map((s) => ({ name: s.name, date: s.date, distance: s.distance, intensity: s.intensity })),
    intensityChoice,
    intensityMode,
    condition: normalizeSelfPlanCondition(stored.conditionFeedback ?? SELF_PLAN_DEFAULT_CONDITION),
    runningExperience: isPlannerRunningExperience(input.runningExperience) ? input.runningExperience : null,
    injuryStatus: isPlannerInjuryStatus(input.injuryStatus) ? input.injuryStatus : null,
    gender,
    heightCm,
    weightKg,
    title: '',
  };
}

/**
 * /my-plan/create 페이지 데이터 — 활성 셀프 플랜(있으면 요약) + 저장된 입력(키·체중·요일·강도 기억값).
 *  · 본인(member_id) 행만 읽는다 — 실패해도 null 로 안전 폴백(화면은 기본값으로 뜬다).
 */
export async function loadSelfPlanPageData(db: SupabaseClient, memberId: string, todayKst: string): Promise<SelfPlanPageData> {
  const empty: SelfPlanPageData = { activePlan: null, initial: null };
  if (!memberId) return empty;
  try {
    const { data, error } = await db
      .from('assigned_training_plans')
      .select('id, member_id, title, race_date, plan_json, completed_dates, status, created_at, updated_at')
      .eq('member_id', memberId)
      .order('created_at', { ascending: false })
      .limit(6);
    if (error) {
      if (!isMissingAssignedPlanTableError(error)) console.warn('[self-plan] loadSelfPlanPageData', error.message);
      return empty;
    }
    const rows = ((data as Array<Record<string, unknown>> | null) ?? []).filter(Boolean);
    let activePlan: SelfPlanPageData['activePlan'] = null;
    let initial: SelfPlanInitial | null = null;
    for (const row of rows) {
      const stored = parsePlanJsonRecord(row.plan_json);
      if (!stored || stored.selfGenerated !== true) continue;
      const raceDate = String(row.race_date ?? '').slice(0, 10);
      const isActive = String(row.status ?? '') === 'active' && raceDate >= todayKst;
      if (isActive && !activePlan) {
        const initialFromActive = toInitialFromStored(stored);
        const raceSetup = readStoredRaceSetup(stored);
        activePlan = {
          id: String(row.id ?? ''),
          title: String(row.title ?? ''),
          raceDate,
          daysPerWeek: initialFromActive?.daysPerWeek ?? 5,
          intensityMode: normalizePlannerIntensityMode(stored.intensityMode),
          goalEventLabel: raceSetup?.mainName?.trim() ? raceSetup.mainName.trim() : null,
        };
        if (initialFromActive) initial = { ...initialFromActive, raceDate, title: String(row.title ?? '') };
      }
      if (!initial) {
        const fromStored = toInitialFromStored(stored);
        if (fromStored) initial = { ...fromStored, raceDate: '', title: String(row.title ?? '') };
      }
      if (activePlan && initial) break;
    }
    return { activePlan, initial };
  } catch (err) {
    console.warn('[self-plan] loadSelfPlanPageData threw', err instanceof Error ? err.message : err);
    return empty;
  }
}
