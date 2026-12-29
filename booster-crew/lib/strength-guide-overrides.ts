/**
 * 크루원 「보강운동 자세 가이드」 관리자 글 수정 — 오버라이드 순수 모듈
 *
 *  · 자세 가이드 모달(제목 · 상단 배지 · 힘 들어가는 곳 · 따라 하는 법 · 핵심 체크포인트 · 자주 하는 실수 · 집에서 더 쉽게)의
 *    문구를 플랫폼 관리자(platform_role === "admin")가 앱 안에서 고칠 수 있게, 운동 id 별 수정값(override)을 다룬다.
 *  · 저장 위치는 이미 운영 중인 crew_site_settings(key = "strength_guide_overrides") JSONB —
 *    { overrides: { [exerciseId]: StrengthGuideOverride } } · 서버(service role)만 읽고 쓴다.
 *  · 오버라이드에 없는 필드는 항상 라이브러리 기본값(lib/training-strength-library.ts)을 그대로 쓴다.
 *    (관리자가 손댄 필드만 저장하므로, 나중에 기본 문구를 고쳐도 손대지 않은 부분은 자동으로 따라온다.)
 *  · 순수 모듈(부수효과·DB·네트워크 없음) — 서버 API·클라이언트·단위 테스트 공용.
 */

/** crew_site_settings 테이블에서 자세 가이드 수정값을 보관하는 key */
export const STRENGTH_GUIDE_OVERRIDES_SETTING_KEY = "strength_guide_overrides";

/** 운동 id 별로 저장된 자세 가이드 문구 수정값 — 값이 있는 필드만 기본값을 덮어쓴다 */
export type StrengthGuideOverride = {
  /** 모달 제목 (예: "복식호흡 연습 (엎드려 배로 숨쉬기)") */
  name?: string;
  /** 짧은 이름 — /strength 그리드 카드·검색·목록에서 쓰는 이름 */
  shortName?: string;
  /** 상단 배지: 부위/카테고리 (예: "전신 · 호흡") */
  bodyPart?: string;
  /** 힘 들어가는 곳 배지 문구 (예: "복부 · 횡격막 (지면 밀어내기 · 복식호흡 힘)") */
  targetMuscleLabel?: string;
  /** 상단 배지: 장비 (예: "맨몸 (매트)") */
  equipment?: string;
  /** 상단 배지: 세트 수 (모든 주기화 단계에 같은 값으로 적용) */
  sets?: number;
  /** 상단 배지: 횟수/시간 (예: "5회 호흡") */
  reps?: string;
  /** 상단 배지: 휴식(초) */
  restSec?: number;
  /** 따라 하는 법 단계 목록 (1~8단계) */
  howTo?: string[];
  /** 핵심 체크포인트 1줄 */
  checkpoint?: string;
  /** 자주 하는 실수 1줄 */
  mistake?: string;
  /** 집에서 더 쉽게 1줄 */
  homeAlternative?: string;
};

/** 운동 id → 수정값 */
export type StrengthGuideOverrides = Record<string, StrengthGuideOverride>;

/** 오버라이드가 덮어쓸 수 있는 필드 목록 (적용·비교 순서 고정) */
export const STRENGTH_GUIDE_OVERRIDE_FIELDS = [
  "name",
  "shortName",
  "bodyPart",
  "targetMuscleLabel",
  "equipment",
  "sets",
  "reps",
  "restSec",
  "howTo",
  "checkpoint",
  "mistake",
  "homeAlternative",
] as const;

export type StrengthGuideOverrideField = (typeof STRENGTH_GUIDE_OVERRIDE_FIELDS)[number];

/** 글자 수 상한 — 한 화면(390px 모달)에서 읽을 수 있는 분량으로 제한한다 */
export const STRENGTH_GUIDE_TEXT_LIMITS = {
  name: 80,
  shortName: 30,
  bodyPart: 30,
  targetMuscleLabel: 60,
  equipment: 30,
  reps: 20,
  checkpoint: 300,
  mistake: 300,
  homeAlternative: 300,
  howToStep: 300,
  howToMaxSteps: 8,
  setsMin: 1,
  setsMax: 20,
  restSecMin: 0,
  restSecMax: 600,
} as const;

/** 글(문자열) 필드 — 라벨·상한 */
const TEXT_FIELD_RULES: Array<{ key: Exclude<StrengthGuideOverrideField, "sets" | "restSec" | "howTo">; label: string; max: number }> = [
  { key: "name", label: "제목", max: STRENGTH_GUIDE_TEXT_LIMITS.name },
  { key: "shortName", label: "짧은 이름", max: STRENGTH_GUIDE_TEXT_LIMITS.shortName },
  { key: "bodyPart", label: "부위", max: STRENGTH_GUIDE_TEXT_LIMITS.bodyPart },
  { key: "targetMuscleLabel", label: "힘 들어가는 곳", max: STRENGTH_GUIDE_TEXT_LIMITS.targetMuscleLabel },
  { key: "equipment", label: "장비", max: STRENGTH_GUIDE_TEXT_LIMITS.equipment },
  { key: "reps", label: "횟수/시간", max: STRENGTH_GUIDE_TEXT_LIMITS.reps },
  { key: "checkpoint", label: "핵심 체크포인트", max: STRENGTH_GUIDE_TEXT_LIMITS.checkpoint },
  { key: "mistake", label: "자주 하는 실수", max: STRENGTH_GUIDE_TEXT_LIMITS.mistake },
  { key: "homeAlternative", label: "집에서 더 쉽게", max: STRENGTH_GUIDE_TEXT_LIMITS.homeAlternative },
];

const TEXT_FIELD_LABEL: Record<string, string> = Object.fromEntries(TEXT_FIELD_RULES.map((r) => [r.key, r.label]));

export type StrengthGuideValidationResult =
  | { ok: true; value: StrengthGuideOverride }
  | { ok: false; error: string };

function cleanText(value: string): string {
  return value.replace(/\r\n/g, "\n").trim();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * 관리자 저장 요청(override) 검증 — 서버 API(PATCH)와 클라이언트(빌드 직후)가 같은 규칙을 쓴다.
 *  · 값이 있는 필드만 담긴 객체를 돌려준다 (없는 필드는 기본값 유지).
 *  · 빈 문자열·너무 긴 문구·범위 밖 숫자는 한국어 안내와 함께 거절한다.
 */
export function validateStrengthGuideOverrideInput(raw: unknown): StrengthGuideValidationResult {
  if (!isPlainObject(raw)) return { ok: false, error: "수정할 내용이 없어요." };
  const out: StrengthGuideOverride = {};

  for (const rule of TEXT_FIELD_RULES) {
    if (!(rule.key in raw)) continue;
    const value = raw[rule.key];
    if (typeof value !== "string") return { ok: false, error: `${rule.label} 값을 확인해 주세요.` };
    const text = cleanText(value);
    if (!text) return { ok: false, error: `${rule.label}을(를) 비워 둘 수 없어요.` };
    if (text.length > rule.max) return { ok: false, error: `${rule.label}은(는) ${rule.max}자 이내로 적어 주세요.` };
    out[rule.key] = text;
  }

  if ("howTo" in raw) {
    const stepsRaw = raw.howTo;
    if (!Array.isArray(stepsRaw)) return { ok: false, error: "따라 하는 법 단계를 확인해 주세요." };
    if (stepsRaw.length === 0) return { ok: false, error: "따라 하는 법은 1단계 이상 있어야 해요." };
    if (stepsRaw.length > STRENGTH_GUIDE_TEXT_LIMITS.howToMaxSteps) {
      return { ok: false, error: `따라 하는 법은 최대 ${STRENGTH_GUIDE_TEXT_LIMITS.howToMaxSteps}단계까지 넣을 수 있어요.` };
    }
    const steps: string[] = [];
    for (const stepRaw of stepsRaw) {
      if (typeof stepRaw !== "string") return { ok: false, error: "따라 하는 법 단계를 확인해 주세요." };
      const step = cleanText(stepRaw);
      if (!step) return { ok: false, error: "따라 하는 법 단계를 비워 둘 수 없어요." };
      if (step.length > STRENGTH_GUIDE_TEXT_LIMITS.howToStep) {
        return { ok: false, error: `따라 하는 법 단계는 한 줄에 ${STRENGTH_GUIDE_TEXT_LIMITS.howToStep}자 이내로 적어 주세요.` };
      }
      steps.push(step);
    }
    out.howTo = steps;
  }

  if ("sets" in raw) {
    const sets = raw.sets;
    if (typeof sets !== "number" || !Number.isInteger(sets) || sets < STRENGTH_GUIDE_TEXT_LIMITS.setsMin || sets > STRENGTH_GUIDE_TEXT_LIMITS.setsMax) {
      return { ok: false, error: `세트 수는 ${STRENGTH_GUIDE_TEXT_LIMITS.setsMin}~${STRENGTH_GUIDE_TEXT_LIMITS.setsMax} 사이 숫자로 적어 주세요.` };
    }
    out.sets = sets;
  }

  if ("restSec" in raw) {
    const restSec = raw.restSec;
    if (
      typeof restSec !== "number" ||
      !Number.isInteger(restSec) ||
      restSec < STRENGTH_GUIDE_TEXT_LIMITS.restSecMin ||
      restSec > STRENGTH_GUIDE_TEXT_LIMITS.restSecMax
    ) {
      return { ok: false, error: `휴식은 ${STRENGTH_GUIDE_TEXT_LIMITS.restSecMin}~${STRENGTH_GUIDE_TEXT_LIMITS.restSecMax}초 사이 숫자로 적어 주세요.` };
    }
    out.restSec = restSec;
  }

  if (Object.keys(out).length === 0) return { ok: false, error: "수정할 내용이 없어요." };
  return { ok: true, value: out };
}

/**
 * DB(crew_site_settings.value)에 저장된 값 → 정규화된 오버라이드 맵.
 *  · { overrides: { [exerciseId]: {...} } } 형태. 형식이 어긋난 항목은 조용히 버린다(절대 throw 하지 않는다).
 */
export function normalizeStrengthGuideOverridesSetting(value: unknown): StrengthGuideOverrides {
  if (!isPlainObject(value)) return {};
  const source = value.overrides;
  if (!isPlainObject(source)) return {};
  const out: StrengthGuideOverrides = {};
  for (const [exerciseId, raw] of Object.entries(source)) {
    if (!exerciseId.trim()) continue;
    const checked = validateStrengthGuideOverrideInput(raw);
    if (checked.ok) out[exerciseId] = checked.value;
  }
  return out;
}

/** DB에 저장할 value JSON — 맵을 그대로 { overrides } 로 감싼다 */
export function strengthGuideOverridesSettingValue(overrides: StrengthGuideOverrides): { overrides: StrengthGuideOverrides } {
  return { overrides };
}

/** 오버라이드가 실제로 덮어쓸 필드가 하나라도 있는가 */
export function hasStrengthGuideOverride(override: StrengthGuideOverride | null | undefined): boolean {
  if (!override) return false;
  for (const field of STRENGTH_GUIDE_OVERRIDE_FIELDS) {
    const value = override[field];
    if (value === undefined || value === null) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    return true;
  }
  return false;
}

/**
 * 자세 가이드 대상(모달 운동 · 루틴 운동 · 보관함 카드)에 오버라이드를 덮어쓴 새 객체를 돌려준다.
 *  · 원본은 바꾸지 않는다. 덮어쓸 필드가 없거나 대상에 없는 필드(예: 보관함 카드의 howTo)는 그대로 둔다.
 */
export function applyStrengthGuideOverride<T extends object>(target: T, override: StrengthGuideOverride | null | undefined): T {
  if (!hasStrengthGuideOverride(override) || !override) return target;
  const out: Record<string, unknown> = { ...(target as Record<string, unknown>) };
  let changed = false;
  for (const field of STRENGTH_GUIDE_OVERRIDE_FIELDS) {
    const value = override[field];
    if (value === undefined || value === null) continue;
    if (!(field in out)) continue;
    out[field] = Array.isArray(value) ? [...value] : value;
    changed = true;
    if (field === "targetMuscleLabel" && "loadBadgeLabel" in out) {
      out.loadBadgeLabel = `힘 들어가는 곳: ${String(value)}`;
    }
  }
  return changed ? (out as T) : target;
}

/** 보관함 카드 목록(/strength 그리드)에 오버라이드를 적용한다 — 바뀐 게 없으면 같은 배열을 돌려준다 */
export function applyStrengthGuideOverridesToLibraryEntries<T extends { id: string }>(
  entries: T[],
  overrides: StrengthGuideOverrides | null | undefined,
): T[] {
  if (!overrides) return entries;
  let changed = false;
  const out = entries.map((entry) => {
    const next = applyStrengthGuideOverride(entry, overrides[entry.id]);
    if (next !== entry) changed = true;
    return next;
  });
  return changed ? out : entries;
}

/* ------------------------------------------------------------------ */
/*  편집 폼 ↔ 오버라이드 (관리자 편집 시트 공용)                         */
/* ------------------------------------------------------------------ */

/** 자세 가이드에서 글을 고칠 수 있는 대상의 필드 (모달 운동 · 루틴 운동 해석 결과) */
export type StrengthGuideTextSource = {
  name: string;
  shortName: string;
  bodyPart: string;
  targetMuscleLabel: string;
  equipment: string;
  sets: number;
  reps: string;
  restSec: number;
  howTo: string[];
  checkpoint: string;
  mistake: string;
  homeAlternative: string;
};

/** 편집 시트 입력값 — 숫자 필드도 문자열로 들고 있다가 저장할 때 검사한다 */
export type StrengthGuideDraft = {
  name: string;
  shortName: string;
  bodyPart: string;
  targetMuscleLabel: string;
  equipment: string;
  sets: string;
  reps: string;
  restSec: string;
  howTo: string[];
  checkpoint: string;
  mistake: string;
  homeAlternative: string;
};

/** 지금 화면에 보이는 값(기본값 + 저장된 오버라이드) → 편집 폼 초기값 */
export function guideDraftFromExercise(source: StrengthGuideTextSource): StrengthGuideDraft {
  return {
    name: source.name,
    shortName: source.shortName,
    bodyPart: source.bodyPart,
    targetMuscleLabel: source.targetMuscleLabel,
    equipment: source.equipment,
    sets: String(source.sets),
    reps: source.reps,
    restSec: String(source.restSec),
    howTo: source.howTo.length > 0 ? [...source.howTo] : [""],
    checkpoint: source.checkpoint,
    mistake: source.mistake,
    homeAlternative: source.homeAlternative,
  };
}

export type StrengthGuideDraftBuildResult =
  | { ok: true; override: StrengthGuideOverride; changed: boolean }
  | { ok: false; error: string };

/**
 * 편집 폼(draft)과 화면에 보이던 값(displayed)을 비교해 "바뀐 필드만" 오버라이드로 만든다.
 *  · 기존 오버라이드(existing)가 있으면 그 위에 바뀐 필드만 갈아 끼운다 — 손대지 않은 다른 필드의 수정은 유지.
 *  · changed=false 면 저장할 변경이 없다는 뜻(저장 호출 생략 안내용).
 */
export function buildStrengthGuideOverrideFromDraft(
  displayed: StrengthGuideDraft,
  draft: StrengthGuideDraft,
  existing: StrengthGuideOverride | null | undefined,
): StrengthGuideDraftBuildResult {
  const candidate: StrengthGuideOverride = { ...(existing ?? {}) };
  let changed = false;

  for (const rule of TEXT_FIELD_RULES) {
    const prev = cleanText(displayed[rule.key]);
    const next = cleanText(draft[rule.key]);
    if (next === prev) continue;
    if (!next) return { ok: false, error: `${rule.label}을(를) 비워 둘 수 없어요.` };
    if (next.length > rule.max) return { ok: false, error: `${rule.label}은(는) ${rule.max}자 이내로 적어 주세요.` };
    candidate[rule.key] = next;
    changed = true;
  }

  const nextSteps = draft.howTo.map((step) => cleanText(step));
  const prevSteps = displayed.howTo.map((step) => cleanText(step));
  if (nextSteps.some((step) => !step)) return { ok: false, error: "따라 하는 법 단계를 비워 둘 수 없어요." };
  if (nextSteps.length === 0) return { ok: false, error: "따라 하는 법은 1단계 이상 있어야 해요." };
  if (nextSteps.length > STRENGTH_GUIDE_TEXT_LIMITS.howToMaxSteps) {
    return { ok: false, error: `따라 하는 법은 최대 ${STRENGTH_GUIDE_TEXT_LIMITS.howToMaxSteps}단계까지 넣을 수 있어요.` };
  }
  if (nextSteps.some((step) => step.length > STRENGTH_GUIDE_TEXT_LIMITS.howToStep)) {
    return { ok: false, error: `따라 하는 법 단계는 한 줄에 ${STRENGTH_GUIDE_TEXT_LIMITS.howToStep}자 이내로 적어 주세요.` };
  }
  if (nextSteps.join("\n") !== prevSteps.join("\n")) {
    candidate.howTo = nextSteps;
    changed = true;
  }

  const nextSets = parseWholeNumber(draft.sets);
  if (nextSets === null || nextSets < STRENGTH_GUIDE_TEXT_LIMITS.setsMin || nextSets > STRENGTH_GUIDE_TEXT_LIMITS.setsMax) {
    return {
      ok: false,
      error: `세트 수는 ${STRENGTH_GUIDE_TEXT_LIMITS.setsMin}~${STRENGTH_GUIDE_TEXT_LIMITS.setsMax} 사이 숫자로 적어 주세요.`,
    };
  }
  if (String(nextSets) !== cleanText(displayed.sets)) {
    candidate.sets = nextSets;
    changed = true;
  }

  const nextRest = parseWholeNumber(draft.restSec);
  if (nextRest === null || nextRest < STRENGTH_GUIDE_TEXT_LIMITS.restSecMin || nextRest > STRENGTH_GUIDE_TEXT_LIMITS.restSecMax) {
    return {
      ok: false,
      error: `휴식은 ${STRENGTH_GUIDE_TEXT_LIMITS.restSecMin}~${STRENGTH_GUIDE_TEXT_LIMITS.restSecMax}초 사이 숫자로 적어 주세요.`,
    };
  }
  if (String(nextRest) !== cleanText(displayed.restSec)) {
    candidate.restSec = nextRest;
    changed = true;
  }

  if (!changed) return { ok: true, override: candidate, changed: false };
  const checked = validateStrengthGuideOverrideInput(candidate);
  if (!checked.ok) return checked;
  return { ok: true, override: checked.value, changed: true };
}

/** "3" · " 3 " → 3, "3.5" · "abc" · "" → null */
function parseWholeNumber(raw: string): number | null {
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return Number.isInteger(n) ? n : null;
}

/** 오류 문구용 필드 라벨 (편집 시트 안내에 쓴다) */
export function strengthGuideFieldLabel(field: StrengthGuideOverrideField): string {
  if (field === "howTo") return "따라 하는 법";
  if (field === "sets") return "세트 수";
  if (field === "restSec") return "휴식(초)";
  return TEXT_FIELD_LABEL[field] ?? field;
}
