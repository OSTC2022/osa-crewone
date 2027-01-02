import type { SupabaseClient } from "@supabase/supabase-js";

import {
  CREW_REGULAR_RUN_SETTING_PREFIX,
  crewRegularRunSettingKey,
  crewRegularRunSettingValue,
  normalizeCrewRegularRunSetting,
  type CrewRegularRunSchedule,
} from "@/lib/crew-regular-run";
import { invalidateCrewSiteSetting, readCrewSiteSetting } from "@/lib/crew-site-settings";
import { invalidateTtlCache, withTtlCache } from "@/lib/server-cache";
import { getDb, isDbConfigured } from "@/lib/supabase";

/**
 * 크루원(CrewOne) — 매주 정기런 고정 설정 서버 저장소 (서버 전용)
 *
 *  · 저장 위치: 이미 운영 중인 플랫폼 설정 테이블 crew_site_settings
 *      key = "crew_regular_run_schedule:<crewId>" · value = { enabled, weekdays, time, ... }
 *    → 새 테이블·마이그레이션이 필요 없다. crew_site_settings 는 RLS ON + anon/authenticated 권한 회수 상태라
 *      서버(service role)만 읽고 쓴다 (lib/strength-motion-overrides-server.ts 와 같은 방식).
 *  · 크루별 격리: key 에 crew id 가 들어가고, 읽기·쓰기 모두 그 크루 id 로만 한다.
 *  · 저장소가 없거나(테이블 미존재 · 환경변수 없음 · 네트워크 오류) 읽지 못하면 throw 하지 않고
 *    "설정 없음(빈 설정) + storage: 'unavailable'" 을 돌려준다 — 화면은 정기런 고정 없이 그대로 동작한다.
 */

export type CrewRegularRunLoad = {
  schedule: CrewRegularRunSchedule;
  /** "db" = crew_site_settings 에서 읽음 · "unavailable" = 저장소에 닿지 못해 빈 설정으로 동작 */
  storage: "db" | "unavailable";
};

type DbErrorLike = { code?: string | null; message?: string | null } | null | undefined;

/** 테이블이 아직 없는 경우(마이그레이션 전) — 오류로 치지 않고 빈 설정으로 조용히 내려간다 */
function isMissingTableError(error: DbErrorLike): boolean {
  const code = error?.code ?? "";
  return code === "42P01" || code === "PGRST205";
}

/** 이 크루의 매주 정기런 설정을 읽는다 — 실패해도 절대 throw 하지 않는다 */
export async function loadCrewRegularRunSchedule(crewId: string): Promise<CrewRegularRunLoad> {
  if (!crewId || !isDbConfigured()) {
    return { schedule: normalizeCrewRegularRunSetting(null), storage: "unavailable" };
  }
  try {
    // 거의 바뀌지 않는 설정 — 60초 TTL 서버 캐시 (저장 시 즉시 무효화)
    const res = await readCrewSiteSetting(crewRegularRunSettingKey(crewId));
    if (!res.ok) {
      if (res.error && !isMissingTableError(res.error)) {
        console.error("[crew-regular-run] load failed", res.error.code, res.error.message);
      }
      return { schedule: normalizeCrewRegularRunSetting(null), storage: "unavailable" };
    }
    return {
      schedule: normalizeCrewRegularRunSetting(res.value),
      storage: "db",
    };
  } catch (error) {
    console.error("[crew-regular-run] load failed", error instanceof Error ? error.message : error);
    return { schedule: normalizeCrewRegularRunSetting(null), storage: "unavailable" };
  }
}

/** 모든 크루의 매주 정기런 설정을 한 번에 (크루 카드 D-Day 일괄 계산용) — key 접두사로만 읽는다 */
export async function loadAllCrewRegularRunSchedules(): Promise<Map<string, CrewRegularRunSchedule>> {
  if (!isDbConfigured()) return new Map();
  // 크루 카드 D-Day 일괄 계산 — 60초 TTL 캐시 (저장 시 무효화)
  return withTtlCache("crew-regular-run-all", "all", 60_000, async () => {
    const out = new Map<string, CrewRegularRunSchedule>();
    try {
      const db = getDb();
      const { data, error } = await db
        .from("crew_site_settings")
        .select("key, value")
        .like("key", `${CREW_REGULAR_RUN_SETTING_PREFIX}%`);
      if (error) {
        if (!isMissingTableError(error)) {
          console.error("[crew-regular-run] load all failed", error.code, error.message);
        }
        return out;
      }
      for (const row of (data ?? []) as { key: string; value?: unknown }[]) {
        if (typeof row.key !== "string" || !row.key.startsWith(CREW_REGULAR_RUN_SETTING_PREFIX)) continue;
        const crewId = row.key.slice(CREW_REGULAR_RUN_SETTING_PREFIX.length);
        if (!crewId) continue;
        out.set(crewId, normalizeCrewRegularRunSetting(row.value));
      }
      return out;
    } catch (error) {
      console.error("[crew-regular-run] load all failed", error instanceof Error ? error.message : error);
      return out;
    }
  });
}

type WriteOutcome = { ok: true } | { ok: false; code: string | null; message: string };

async function writeCrewRegularRunSchedule(
  db: SupabaseClient,
  crewId: string,
  schedule: CrewRegularRunSchedule,
): Promise<WriteOutcome> {
  const { error } = await db.from("crew_site_settings").upsert(
    {
      key: crewRegularRunSettingKey(crewId),
      value: crewRegularRunSettingValue(schedule),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" },
  );
  if (error) return { ok: false, code: error.code ?? null, message: error.message };
  return { ok: true };
}

/** 저장소에 닿지 못했을 때의 안내 (500 이 아니라 503 + 사람이 읽을 수 있는 문장) */
const STORAGE_UNAVAILABLE_MESSAGE = "정기런 설정 저장소에 지금 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요.";

export type SaveCrewRegularRunResult =
  | { ok: true; schedule: CrewRegularRunSchedule }
  | { ok: false; error: string; status: number };

/** 매주 정기런 설정 저장(덮어쓰기) — API 가 권한 확인 뒤 호출한다 */
export async function saveCrewRegularRunSchedule(
  crewId: string,
  schedule: CrewRegularRunSchedule,
): Promise<SaveCrewRegularRunResult> {
  if (!crewId || !isDbConfigured()) {
    return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  }
  try {
    const saved = await writeCrewRegularRunSchedule(getDb(), crewId, schedule);
    if (!saved.ok) {
      console.error("[crew-regular-run] save failed", saved.code, saved.message);
      return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    }
    invalidateCrewSiteSetting(crewRegularRunSettingKey(crewId));
    invalidateTtlCache("crew-regular-run-all", "all");
    return { ok: true, schedule };
  } catch (error) {
    console.error("[crew-regular-run] save failed", error instanceof Error ? error.message : error);
    return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  }
}
