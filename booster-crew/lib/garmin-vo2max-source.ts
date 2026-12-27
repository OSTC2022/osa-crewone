import type { SupabaseClient } from "@supabase/supabase-js";

import {
  parseVo2MaxNumber,
  pickLatestVo2Max,
  type GarminVo2Max,
  type GarminVo2MaxReading,
} from "@/lib/garmin-vo2max";
import { isoToKstDateKey } from "@/lib/kst";
import { withTtlCache } from "@/lib/server-cache";

/**
 * 원스텝(OneStep-Coach) 가민 테이블에서 회원의 실제 가민 VO2 Max 를 읽는다 — 읽기 전용.
 *
 *  · 원스텝 garmin_connections 로 이어진 회원(members.id)이 크루원 회원과 같은 이메일·전화번호일 때만 조회한다
 *    (garmin-vdot-source 의 원스텝 회원 매칭 결과 oneStepMemberIds 를 그대로 넘겨받는다).
 *  · 1순위 garmin_wellness_daily.vo2max — 가민 dailies·userMetrics push, Personal API 일별 VO2 Max
 *  · 2순위 garmin_activities.vo2max — 가민 활동 push·활동별 백필 값
 *  · 3순위 garmin_activities(WELLNESS_DAILY) raw_payload.vo2max — 웰니스 폴백 저장분
 *  · 테이블·컬럼이 없거나 조회가 실패하면 조용히 건너뛴다(값 없음 = null).
 */

type WellnessRow = { metric_date: string | null; vo2max: number | string | null };
type ActivityVo2Row = { start_time_utc: string | null; vo2max: number | string | null };
type WellnessRawRow = { start_time_utc: string | null; raw_payload: unknown };

async function loadUncached(db: SupabaseClient, oneStepMemberIds: string[]): Promise<GarminVo2Max | null> {
  const readings: GarminVo2MaxReading[] = [];

  const wellnessP = (async () => {
    try {
      const { data, error } = await db
        .from("garmin_wellness_daily")
        .select("metric_date, vo2max")
        .in("member_id", oneStepMemberIds)
        .not("vo2max", "is", null)
        .order("metric_date", { ascending: false })
        .limit(10);
      if (error) {
        console.warn("[garmin-vo2max] garmin_wellness_daily lookup failed", error.message);
        return;
      }
      for (const row of (data as WellnessRow[] | null) ?? []) {
        const value = parseVo2MaxNumber(row.vo2max);
        const dateKey = String(row.metric_date ?? "").slice(0, 10);
        if (value != null) readings.push({ value, dateKey, source: "wellness_daily" });
      }
    } catch (error) {
      console.warn("[garmin-vo2max] garmin_wellness_daily lookup threw", error instanceof Error ? error.message : error);
    }
  })();

  const activityP = (async () => {
    try {
      const { data, error } = await db
        .from("garmin_activities")
        .select("start_time_utc, vo2max")
        .in("member_id", oneStepMemberIds)
        .not("vo2max", "is", null)
        .order("start_time_utc", { ascending: false })
        .limit(10);
      if (error) {
        console.warn("[garmin-vo2max] garmin_activities.vo2max lookup failed", error.message);
        return;
      }
      for (const row of (data as ActivityVo2Row[] | null) ?? []) {
        const value = parseVo2MaxNumber(row.vo2max);
        const dateKey = isoToKstDateKey(row.start_time_utc) ?? "";
        if (value != null) readings.push({ value, dateKey, source: "garmin_activity" });
      }
    } catch (error) {
      console.warn("[garmin-vo2max] garmin_activities.vo2max lookup threw", error instanceof Error ? error.message : error);
    }
  })();

  const wellnessRawP = (async () => {
    try {
      const { data, error } = await db
        .from("garmin_activities")
        .select("start_time_utc, raw_payload")
        .in("member_id", oneStepMemberIds)
        .eq("activity_type", "WELLNESS_DAILY")
        .order("start_time_utc", { ascending: false })
        .limit(10);
      if (error) {
        console.warn("[garmin-vo2max] garmin_activities WELLNESS_DAILY lookup failed", error.message);
        return;
      }
      for (const row of (data as WellnessRawRow[] | null) ?? []) {
        const raw = (row.raw_payload && typeof row.raw_payload === "object" ? row.raw_payload : {}) as Record<string, unknown>;
        const value = parseVo2MaxNumber(raw.vo2max ?? raw.vo2Max ?? raw.vO2Max);
        const dateKey = isoToKstDateKey(row.start_time_utc) ?? "";
        if (value != null) readings.push({ value, dateKey, source: "wellness_daily" });
      }
    } catch (error) {
      console.warn("[garmin-vo2max] garmin_activities WELLNESS_DAILY lookup threw", error instanceof Error ? error.message : error);
    }
  })();

  await Promise.all([wellnessP, activityP, wellnessRawP]);
  return pickLatestVo2Max(readings);
}

/** 회원의 원스텝 가민 테이블 기준 VO2 Max — 20초 TTL 캐시 */
export async function loadGarminVo2MaxFromOneStep(
  db: SupabaseClient,
  oneStepMemberIds: string[],
): Promise<GarminVo2Max | null> {
  const ids = Array.from(new Set(oneStepMemberIds.filter(Boolean))).sort();
  if (ids.length === 0) return null;
  return withTtlCache("garmin-vo2max", ids.join(","), 20_000, () => loadUncached(db, ids));
}
