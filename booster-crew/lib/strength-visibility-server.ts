import {
  DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS,
  STRENGTH_HIDDEN_EXERCISE_SETTING_KEY,
  normalizeHiddenStrengthExerciseIds,
  resolveHiddenStrengthExerciseIdsSetting,
} from "@/lib/training-strength-library";
import { invalidateCrewSiteSetting, readCrewSiteSetting } from "@/lib/crew-site-settings";
import { getDb, isDbConfigured } from "@/lib/supabase";

/**
 * 크루원 「보강운동 공개/비공개 목록」 관리자 저장값 — 서버 저장소 (서버 전용)
 *
 *  · 저장 위치: 자세 가이드 글 수정(lib/strength-guide-overrides-server.ts)과 같은 crew_site_settings 테이블
 *      key = "strength_hidden_exercise_ids" · value = 운동 id 배열 (예: ["bird-dog", "step-down", ...])
 *    → 새 테이블·마이그레이션이 필요 없다. crew_site_settings 는 RLS ON + anon/authenticated 권한 회수 상태라
 *      서버(service role)만 읽고 쓴다.
 *  · 저장값이 없으면 기본 15종(DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS)을 숨긴다 → 공개 85종.
 *  · 관리자가 전부 공개([])로 저장하면 그 빈 배열이 그대로 저장되어 숨김 0종이 된다.
 *  · 저장소에 닿지 못하면(테이블 미존재 · 환경변수 없음 · 네트워크 오류) throw 하지 않고
 *    기본 15종 숨김 + storage: "unavailable" 을 돌려준다 (회원에게 검수 안 된 운동이 노출되지 않게).
 */

export type StrengthVisibilityLoad = {
  /** 회원에게 숨길 운동 id 목록 (라이브러리 순서 · 중복 없음) */
  hiddenIds: string[];
  /** "db" = crew_site_settings 를 읽음 · "unavailable" = 저장소에 닿지 못해 기본값 사용 */
  storage: "db" | "unavailable";
  /** "saved" = 관리자가 저장한 목록 · "default" = 저장값 없음(기본 15종 숨김) */
  source: "saved" | "default";
};

type DbErrorLike = { code?: string | null; message?: string | null } | null | undefined;

/** 테이블이 아직 없는 경우(마이그레이션 전) — 오류로 치지 않고 기본값으로 조용히 내려간다 */
function isMissingTableError(error: DbErrorLike): boolean {
  const code = error?.code ?? "";
  return code === "42P01" || code === "PGRST205";
}

function defaultLoad(storage: "db" | "unavailable"): StrengthVisibilityLoad {
  return { hiddenIds: [...DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS], storage, source: "default" };
}

/** crew_site_settings 에서 관리자 저장 비공개 목록을 읽는다 — 실패해도 절대 throw 하지 않는다 */
export async function loadStrengthHiddenExerciseIds(): Promise<StrengthVisibilityLoad> {
  if (!isDbConfigured()) return defaultLoad("unavailable");
  try {
    const res = await readCrewSiteSetting(STRENGTH_HIDDEN_EXERCISE_SETTING_KEY);
    if (!res.ok) {
      if (res.error && !isMissingTableError(res.error)) {
        console.error("[strength-visibility] load failed", res.error.code, res.error.message);
      }
      return defaultLoad("unavailable");
    }
    const raw = res.value;
    if (raw === undefined || raw === null) return defaultLoad("db");
    return { hiddenIds: resolveHiddenStrengthExerciseIdsSetting(raw), storage: "db", source: "saved" };
  } catch (error) {
    console.error("[strength-visibility] load failed", error instanceof Error ? error.message : error);
    return defaultLoad("unavailable");
  }
}

/** 회원 노출용 — 저장된 비공개 목록(없으면 기본 15종)만 돌려준다 */
export async function loadHiddenStrengthExerciseIdsForMembers(): Promise<string[]> {
  return (await loadStrengthHiddenExerciseIds()).hiddenIds;
}

const STORAGE_UNAVAILABLE_MESSAGE = "공개 설정 저장소에 지금 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요.";

export type StrengthVisibilitySaveResult =
  | { ok: true; hiddenIds: string[] }
  | { ok: false; error: string; status: number };

/** 관리자 저장 — 비공개 목록 전체를 덮어쓴다 ([]) 이면 전부 공개) */
export async function saveStrengthHiddenExerciseIds(hiddenIds: string[]): Promise<StrengthVisibilitySaveResult> {
  if (!isDbConfigured()) return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  try {
    const normalized = normalizeHiddenStrengthExerciseIds(hiddenIds);
    const db = getDb();
    const { error } = await db.from("crew_site_settings").upsert(
      {
        key: STRENGTH_HIDDEN_EXERCISE_SETTING_KEY,
        value: normalized,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );
    if (error) {
      console.error("[strength-visibility] save failed", error.code, error.message);
      return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    }
    invalidateCrewSiteSetting(STRENGTH_HIDDEN_EXERCISE_SETTING_KEY);
    return { ok: true, hiddenIds: normalized };
  } catch (error) {
    console.error("[strength-visibility] save failed", error instanceof Error ? error.message : error);
    return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  }
}
