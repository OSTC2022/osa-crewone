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

import { getMessages } from "@/lib/i18n/messages";
import { buildSelfPlanInsertRow, buildSelfTrainingPlan } from "@/lib/self-training-plan";
import type { PlannerIntensityMode } from "@/lib/training-planner";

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
    includeStrength: false,
    selfGenerated: true,
    deliveryMode: "weekly",
    releasedUntilWeek: 1,
    replaced,
  };
}
