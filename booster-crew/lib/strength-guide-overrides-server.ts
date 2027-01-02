import type { SupabaseClient } from "@supabase/supabase-js";

import {
  normalizeStrengthGuideOverridesSetting,
  strengthGuideOverridesSettingValue,
  STRENGTH_GUIDE_OVERRIDES_SETTING_KEY,
  type StrengthGuideOverride,
  type StrengthGuideOverrides,
} from "@/lib/strength-guide-overrides";
import { invalidateCrewSiteSetting, readCrewSiteSetting } from "@/lib/crew-site-settings";
import { getDb, isDbConfigured } from "@/lib/supabase";

/**
 * 크루원 「보강운동 자세 가이드」 관리자 글 수정 — 서버 저장소 (서버 전용)
 *
 *  · 저장 위치: 이미 운영 중인 플랫폼 설정 테이블 crew_site_settings
 *      key = "strength_guide_overrides" · value = { overrides: { [exerciseId]: StrengthGuideOverride } }
 *    → 새 테이블·마이그레이션이 필요 없다. crew_site_settings 는 RLS ON + anon/authenticated 권한 회수 상태라
 *      서버(service role)만 읽고 쓴다 (lib/platform-settings.ts 와 같은 방식).
 *  · 전 회원 공통 반영: 관리자가 저장하면 모든 회원의 자세 가이드 모달 · /strength · /my-plan 이 같은 값을 본다.
 *  · 저장소가 없거나(테이블 미존재 · 환경변수 없음 · 네트워크 오류) 읽지 못하면 throw 하지 않고
 *    "수정값 없음(정적 기본값 유지) + storage: 'unavailable'" 을 돌려준다 — 화면은 기본 문구로 그대로 동작한다.
 */

export type StrengthGuideOverridesLoad = {
  overrides: StrengthGuideOverrides;
  /** "db" = crew_site_settings 에서 읽음 · "unavailable" = 저장소에 닿지 못해 기본값만 사용 */
  storage: "db" | "unavailable";
};

type DbErrorLike = { code?: string | null; message?: string | null } | null | undefined;

/** 테이블이 아직 없는 경우(마이그레이션 전) — 오류로 치지 않고 기본값으로 조용히 내려간다 */
function isMissingTableError(error: DbErrorLike): boolean {
  const code = error?.code ?? "";
  return code === "42P01" || code === "PGRST205";
}

/** crew_site_settings 에서 자세 가이드 수정값을 읽는다 — 실패해도 절대 throw 하지 않는다 */
export async function loadStrengthGuideOverrides(): Promise<StrengthGuideOverridesLoad> {
  if (!isDbConfigured()) return { overrides: {}, storage: "unavailable" };
  try {
    const res = await readCrewSiteSetting(STRENGTH_GUIDE_OVERRIDES_SETTING_KEY);
    if (!res.ok) {
      if (res.error && !isMissingTableError(res.error)) {
        console.error("[strength-guide-overrides] load failed", res.error.code, res.error.message);
      }
      return { overrides: {}, storage: "unavailable" };
    }
    return { overrides: normalizeStrengthGuideOverridesSetting(res.value), storage: "db" };
  } catch (error) {
    console.error("[strength-guide-overrides] load failed", error instanceof Error ? error.message : error);
    return { overrides: {}, storage: "unavailable" };
  }
}

type WriteOutcome = { ok: true } | { ok: false; code: string | null; message: string };

async function writeStrengthGuideOverrides(db: SupabaseClient, overrides: StrengthGuideOverrides): Promise<WriteOutcome> {
  const { error } = await db.from("crew_site_settings").upsert(
    {
      key: STRENGTH_GUIDE_OVERRIDES_SETTING_KEY,
      value: strengthGuideOverridesSettingValue(overrides),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" },
  );
  if (error) return { ok: false, code: error.code ?? null, message: error.message };
  invalidateCrewSiteSetting(STRENGTH_GUIDE_OVERRIDES_SETTING_KEY);
  return { ok: true };
}

/** 저장소에 닿지 못했을 때의 안내 (500 이 아니라 503 + 사람이 읽을 수 있는 문장) */
const STORAGE_UNAVAILABLE_MESSAGE = "자세 가이드 저장소에 지금 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요.";

type SaveResult = { ok: true } | { ok: false; error: string; status: number };

/** 운동 1종의 자세 가이드 글 수정값 저장 (관리자 API 가 호출) */
export async function saveStrengthGuideOverride(input: {
  exerciseId: string;
  override: StrengthGuideOverride;
}): Promise<SaveResult> {
  if (!isDbConfigured()) return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  try {
    const current = await loadStrengthGuideOverrides();
    if (current.storage !== "db") return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    const next: StrengthGuideOverrides = { ...current.overrides, [input.exerciseId]: input.override };
    const saved = await writeStrengthGuideOverrides(getDb(), next);
    if (!saved.ok) {
      console.error("[strength-guide-overrides] save failed", saved.code, saved.message);
      return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    }
    return { ok: true };
  } catch (error) {
    console.error("[strength-guide-overrides] save failed", error instanceof Error ? error.message : error);
    return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  }
}

/** 운동 1종의 자세 가이드 글 수정값 삭제 = 기본값으로 되돌리기 (관리자 API 가 호출) */
export async function deleteStrengthGuideOverride(input: { exerciseId: string }): Promise<SaveResult> {
  if (!isDbConfigured()) return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  try {
    const current = await loadStrengthGuideOverrides();
    if (current.storage !== "db") return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    if (!(input.exerciseId in current.overrides)) return { ok: true };
    const next: StrengthGuideOverrides = { ...current.overrides };
    delete next[input.exerciseId];
    const saved = await writeStrengthGuideOverrides(getDb(), next);
    if (!saved.ok) {
      console.error("[strength-guide-overrides] delete failed", saved.code, saved.message);
      return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    }
    return { ok: true };
  } catch (error) {
    console.error("[strength-guide-overrides] delete failed", error instanceof Error ? error.message : error);
    return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  }
}
