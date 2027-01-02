import type { SupabaseClient } from "@supabase/supabase-js";

import {
  normalizeStrengthMotionOverridesSetting,
  strengthMotionOverridesSettingValue,
  STRENGTH_MOTION_OVERRIDES_SETTING_KEY,
  type StrengthMotionOverrides,
} from "@/lib/strength-motion-overrides";
import type { MotionClip } from "@/lib/strength-motion-types";
import { invalidateCrewSiteSetting, readCrewSiteSetting } from "@/lib/crew-site-settings";
import { getDb, isDbConfigured } from "@/lib/supabase";

/**
 * 크루원 「보강운동 3D 모션」 관리자 저장값 — 서버 저장소 (서버 전용)
 *
 *  · 저장 위치: 자세 가이드 글 수정(lib/strength-guide-overrides-server.ts)과 같은 crew_site_settings 테이블
 *      key = "strength_motion_overrides" · value = { overrides: { [exerciseId]: MotionClip } }
 *    → 새 테이블·마이그레이션이 필요 없다. crew_site_settings 는 RLS ON + anon/authenticated 권한 회수 상태라
 *      서버(service role)만 읽고 쓴다.
 *  · 전 회원 공통 반영: 관리자가 3D 모션 스튜디오에서 저장하면 모든 회원의 자세 가이드 모달이
 *    그 운동의 실사 영상 대신 저장된 3D 모션을 먼저 보여 준다 (모달에서 「실사 영상」 토글로 원본 영상 전환 가능).
 *  · 저장소에 닿지 못하면(테이블 미존재 · 환경변수 없음 · 네트워크 오류) throw 하지 않고
 *    "저장값 없음(실사 영상 기본 유지) + storage: 'unavailable'" 을 돌려준다.
 */

export type StrengthMotionOverridesLoad = {
  overrides: StrengthMotionOverrides;
  /** "db" = crew_site_settings 에서 읽음 · "unavailable" = 저장소에 닿지 못해 저장값 없음으로 동작 */
  storage: "db" | "unavailable";
};

type DbErrorLike = { code?: string | null; message?: string | null } | null | undefined;

/** 테이블이 아직 없는 경우(마이그레이션 전) — 오류로 치지 않고 빈 맵으로 조용히 내려간다 */
function isMissingTableError(error: DbErrorLike): boolean {
  const code = error?.code ?? "";
  return code === "42P01" || code === "PGRST205";
}

/** crew_site_settings 에서 저장된 3D 모션 맵을 읽는다 — 실패해도 절대 throw 하지 않는다 */
export async function loadStrengthMotionOverrides(): Promise<StrengthMotionOverridesLoad> {
  if (!isDbConfigured()) return { overrides: {}, storage: "unavailable" };
  try {
    const res = await readCrewSiteSetting(STRENGTH_MOTION_OVERRIDES_SETTING_KEY);
    if (!res.ok) {
      if (res.error && !isMissingTableError(res.error)) {
        console.error("[strength-motion-overrides] load failed", res.error.code, res.error.message);
      }
      return { overrides: {}, storage: "unavailable" };
    }
    return {
      overrides: normalizeStrengthMotionOverridesSetting(res.value),
      storage: "db",
    };
  } catch (error) {
    console.error("[strength-motion-overrides] load failed", error instanceof Error ? error.message : error);
    return { overrides: {}, storage: "unavailable" };
  }
}

type WriteOutcome = { ok: true } | { ok: false; code: string | null; message: string };

async function writeStrengthMotionOverrides(db: SupabaseClient, overrides: StrengthMotionOverrides): Promise<WriteOutcome> {
  const { error } = await db.from("crew_site_settings").upsert(
    {
      key: STRENGTH_MOTION_OVERRIDES_SETTING_KEY,
      value: strengthMotionOverridesSettingValue(overrides),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" },
  );
  if (error) return { ok: false, code: error.code ?? null, message: error.message };
  invalidateCrewSiteSetting(STRENGTH_MOTION_OVERRIDES_SETTING_KEY);
  return { ok: true };
}

/** 저장소에 닿지 못했을 때의 안내 (500 이 아니라 503 + 사람이 읽을 수 있는 문장) */
const STORAGE_UNAVAILABLE_MESSAGE = "3D 모션 저장소에 지금 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요.";

type SaveResult = { ok: true; saved: StrengthMotionOverrides } | { ok: false; error: string; status: number };

/** 운동 1종의 3D 모션 저장(덮어쓰기) — 관리자 API 가 호출. 저장 뒤의 전체 맵을 돌려준다 */
export async function saveStrengthMotionOverride(input: {
  exerciseId: string;
  clip: MotionClip;
}): Promise<SaveResult> {
  if (!isDbConfigured()) return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  try {
    const current = await loadStrengthMotionOverrides();
    if (current.storage !== "db") return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    const next: StrengthMotionOverrides = { ...current.overrides, [input.exerciseId]: input.clip };
    const saved = await writeStrengthMotionOverrides(getDb(), next);
    if (!saved.ok) {
      console.error("[strength-motion-overrides] save failed", saved.code, saved.message);
      return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    }
    return { ok: true, saved: next };
  } catch (error) {
    console.error("[strength-motion-overrides] save failed", error instanceof Error ? error.message : error);
    return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  }
}

/** 운동 1종의 3D 모션 삭제 = 실사 영상 기본값으로 되돌리기 (관리자 API 가 호출) */
export async function deleteStrengthMotionOverride(input: { exerciseId: string }): Promise<SaveResult> {
  if (!isDbConfigured()) return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  try {
    const current = await loadStrengthMotionOverrides();
    if (current.storage !== "db") return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    if (!(input.exerciseId in current.overrides)) return { ok: true, saved: current.overrides };
    const next: StrengthMotionOverrides = { ...current.overrides };
    delete next[input.exerciseId];
    const saved = await writeStrengthMotionOverrides(getDb(), next);
    if (!saved.ok) {
      console.error("[strength-motion-overrides] delete failed", saved.code, saved.message);
      return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    }
    return { ok: true, saved: next };
  } catch (error) {
    console.error("[strength-motion-overrides] delete failed", error instanceof Error ? error.message : error);
    return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  }
}
