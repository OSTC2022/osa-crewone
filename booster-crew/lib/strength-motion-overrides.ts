/**
 * 크루원 「보강운동 3D 모션」 관리자 저장값 — 오버라이드 순수 모듈
 *
 *  · 3D 모션 스튜디오(/strength/studio)에서 관리자가 만든 모션(MotionClip)을 운동 id 별로 보관해,
 *    자세 가이드 모달(「자세 가이드」)이 저장된 3D 모션을 실사 영상 대신 먼저 보여 주게 한다.
 *  · 저장 위치는 자세 가이드 글 수정(lib/strength-guide-overrides.ts)과 같은 crew_site_settings 테이블의
 *    key = "strength_motion_overrides" JSONB — { overrides: { [exerciseId]: MotionClip } } · 서버(service role)만 읽고 쓴다.
 *    → 새 테이블·마이그레이션이 필요 없다.
 *  · 저장된 3D 모션이 없는 운동은 아무것도 덮어쓰지 않는다 — 기존 실사 영상(.mp4)이 그대로 기본값이다.
 *  · 순수 모듈(부수효과·DB·네트워크 없음) — 서버 API·클라이언트·단위 테스트 공용.
 */
import { parseMotionClipJSON } from "@/lib/strength-motion-engine";
import type { MotionClip } from "@/lib/strength-motion-types";

/** crew_site_settings 테이블에서 3D 모션 저장값을 보관하는 key */
export const STRENGTH_MOTION_OVERRIDES_SETTING_KEY = "strength_motion_overrides";

/** 운동 id → 저장된 3D 모션 클립 (자세 가이드 모달에서 실사 영상보다 먼저 재생) */
export type StrengthMotionOverrides = Record<string, MotionClip>;

export const STRENGTH_MOTION_LIMITS = {
  /** JSON 한 덩어리 최대 길이(문자) — 관리자 저장 요청 남용·용량 폭주 방지 */
  clipJsonMaxChars: 120_000,
  /** 운동 id 길이 (스튜디오·운동 선택과 동일한 64자 규칙) */
  exerciseIdMax: 64,
} as const;

const EXERCISE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function normalizeMotionExerciseId(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export type StrengthMotionValidationResult =
  | { ok: true; value: { exerciseId: string; clip: MotionClip } }
  | { ok: false; error: string };

/**
 * 관리자 저장 요청(PATCH) 검증 — 서버 API·정규화가 같은 규칙을 쓴다.
 *  · exerciseId: 비어 있지 않고 운동 id 형식(영문·숫자·-·_)만 허용.
 *  · clip: lib/strength-motion-engine.ts parseMotionClipJSON 스키마(17관절·2~10초·키프레임 1~80개) 통과분만.
 *  · 클립의 exerciseId 는 항상 저장 대상 운동 id 로 고정한다 (다른 운동 id 가 섞여 들어오지 않게).
 */
export function validateStrengthMotionInput(rawExerciseId: unknown, rawClip: unknown): StrengthMotionValidationResult {
  const exerciseId = normalizeMotionExerciseId(rawExerciseId);
  if (!exerciseId || exerciseId.length > STRENGTH_MOTION_LIMITS.exerciseIdMax || !EXERCISE_ID_PATTERN.test(exerciseId)) {
    return { ok: false, error: "3D 모션을 저장할 운동을 찾을 수 없어요." };
  }
  const parsed = parseMotionClipJSON(rawClip);
  if (!parsed) {
    return { ok: false, error: "3D 모션 데이터 형식이 올바르지 않아요 — 키프레임·관절 값을 확인해 주세요." };
  }
  const clip: MotionClip = { ...parsed, exerciseId };
  if (JSON.stringify(clip).length > STRENGTH_MOTION_LIMITS.clipJsonMaxChars) {
    return { ok: false, error: "3D 모션 데이터가 너무 커서 저장할 수 없어요." };
  }
  return { ok: true, value: { exerciseId, clip } };
}

/**
 * DB(crew_site_settings.value)에 저장된 값 → 정규화된 모션 맵.
 *  · { overrides: { [exerciseId]: MotionClip } } 형태. 형식이 어긋난 항목은 조용히 버린다(절대 throw 하지 않는다).
 *  · 운동 id 키와 클립의 exerciseId 가 다르면 키 기준으로 맞춘다.
 */
export function normalizeStrengthMotionOverridesSetting(value: unknown): StrengthMotionOverrides {
  if (!isPlainObject(value)) return {};
  const source = value.overrides;
  if (!isPlainObject(source)) return {};
  const out: StrengthMotionOverrides = {};
  for (const [key, raw] of Object.entries(source)) {
    const checked = validateStrengthMotionInput(key, raw);
    if (checked.ok) out[checked.value.exerciseId] = checked.value.clip;
  }
  return out;
}

/** DB에 저장할 value JSON — 맵을 그대로 { overrides } 로 감싼다 */
export function strengthMotionOverridesSettingValue(overrides: StrengthMotionOverrides): {
  overrides: StrengthMotionOverrides;
} {
  return { overrides };
}

/** 오버라이드 맵에서 운동 1종의 저장된 3D 모션 꺼내기 — 없으면 null */
export function getStrengthMotionOverride(
  overrides: StrengthMotionOverrides | null | undefined,
  exerciseId: string | null | undefined,
): MotionClip | null {
  if (!overrides || !exerciseId) return null;
  return overrides[exerciseId] ?? null;
}

/**
 * 보관함 카드 목록처럼 { id } 를 가진 항목 목록에 "저장된 3D 모션이 있는 운동 id" 집합을 채운다.
 *  · 새 배열을 만들지 않는다 — 화면은 이 집합으로 카드 배지(🧊 3D 모션)를 표시한다.
 */
export function savedMotionExerciseIds(overrides: StrengthMotionOverrides | null | undefined): Set<string> {
  return new Set(Object.keys(overrides ?? {}));
}
