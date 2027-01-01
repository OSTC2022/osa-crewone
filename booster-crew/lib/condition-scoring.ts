/**
 * 크루원 「일별 컨디션 체크 → 주간 점수 → 다음 주 훈련 자동 조정」 순수 엔진
 *
 *  · 회원이 날짜별로 남긴 컨디션(좋음/보통/피곤/통증) · 증상 4종 · 통증 부위를 모아
 *    주간 0~100점과 다음 주 훈련 볼륨/강도 조정안을 계산한다.
 *  · 새 SQL 없음: 일별 기록은 plan_json 루트 `dailyConditionsByDate` 에 저장한다.
 *  · 화면에는 점수·등급·조정 결과만 노출하고 내부 계산식(가중치·근거)은 노출하지 않는다.
 *  · 서버·클라이언트·단위 테스트 공용(부수효과 없음, DB·네트워크 접근 없음).
 */
import type { PlannerDay, PlannerDayKind } from "@/lib/training-planner";
import { roundKm } from "@/lib/training-planner-adaptive";

/** 페이스 문구를 addSec 초만큼 느리게 — `4:35` 와 `4'35"` 두 형식을 모두 지원 */
function shiftPaceTextLoose(text: string | null | undefined, addSec: number): string | null {
  if (!text) return text ?? null;
  if (!addSec || !Number.isFinite(addSec)) return text;
  const withColon = text.replace(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g, (whole, a: string, b: string, c?: string) => {
    if (c) {
      const sec = Number(a) * 3600 + Number(b) * 60 + Number(c) + addSec;
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      const s = sec % 60;
      return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }
    const total = Number(a) * 60 + Number(b) + addSec;
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  });
  return withColon.replace(/\b(\d{1,2})'(\d{2})("|”|″)?/g, (_whole, a: string, b: string, quote?: string) => {
    const total = Number(a) * 60 + Number(b) + addSec;
    return `${Math.floor(total / 60)}'${String(total % 60).padStart(2, "0")}${quote ?? ""}`;
  });
}

/* ------------------------------------------------------------------ */
/*  상수 · 타입                                                        */
/* ------------------------------------------------------------------ */

export const DAILY_CONDITIONS = ["good", "normal", "tired", "pain"] as const;
export type DailyConditionLevel = (typeof DAILY_CONDITIONS)[number];

/** 매일 체크하는 몸의 신호 4종 — 기존 RED-S 주간 신호와 같은 키를 쓴다 */
export const CONDITION_SYMPTOM_KEYS = ["sleep", "morningFatigue", "niggle", "performanceDrop"] as const;
export type ConditionSymptomKey = (typeof CONDITION_SYMPTOM_KEYS)[number];

export const PAIN_AREAS = ["calf", "stress_fracture", "plantar", "achilles", "knee", "hamstring", "other"] as const;
export type PainAreaKey = (typeof PAIN_AREAS)[number];

/** 하체 부상 중 실내 자전거(저충격) 대체운동을 자동 생성하는 부위 */
export const CROSS_TRAINING_PAIN_AREAS = ["calf", "stress_fracture", "plantar", "achilles"] as const;
export type CrossTrainingPainArea = (typeof CROSS_TRAINING_PAIN_AREAS)[number];

/** 통증 부위별 회복(대체운동) 기간(일) — 기록일 포함 */
export const PAIN_AREA_RECOVERY_DAYS: Record<CrossTrainingPainArea, number> = {
  calf: 4,
  plantar: 7,
  achilles: 7,
  stress_fracture: 28,
};

export const PAIN_AREA_LABELS_KO: Record<PainAreaKey, string> = {
  calf: "종아리",
  stress_fracture: "피로골절 의심",
  plantar: "발바닥·족저근막",
  achilles: "아킬레스",
  knee: "무릎",
  hamstring: "햄스트링",
  other: "기타",
};

export const PAIN_AREA_LABELS_EN: Record<PainAreaKey, string> = {
  calf: "Calf",
  stress_fracture: "Suspected stress fracture",
  plantar: "Plantar fascia",
  achilles: "Achilles",
  knee: "Knee",
  hamstring: "Hamstring",
  other: "Other",
};

export function isPainAreaKey(value: unknown): value is PainAreaKey {
  return typeof value === "string" && (PAIN_AREAS as readonly string[]).includes(value);
}

export function isCrossTrainingPainArea(value: unknown): value is CrossTrainingPainArea {
  return typeof value === "string" && (CROSS_TRAINING_PAIN_AREAS as readonly string[]).includes(value);
}

export function isDailyConditionLevel(value: unknown): value is DailyConditionLevel {
  return typeof value === "string" && (DAILY_CONDITIONS as readonly string[]).includes(value);
}

export function isConditionSymptomKey(value: unknown): value is ConditionSymptomKey {
  return typeof value === "string" && (CONDITION_SYMPTOM_KEYS as readonly string[]).includes(value);
}

export type DailyConditionRecord = {
  date: string;
  condition: DailyConditionLevel | null;
  symptoms: ConditionSymptomKey[];
  painAreas: PainAreaKey[];
  updatedAt: string;
};

export type DailyConditionsByDate = Record<string, DailyConditionRecord>;

export const CONDITION_GRADES = ["steady", "caution", "high_caution", "recovery"] as const;
export type ConditionGrade = (typeof CONDITION_GRADES)[number];

export const CONDITION_GRADE_LABELS: Record<ConditionGrade, string> = {
  steady: "안정",
  caution: "주의",
  high_caution: "높은 주의",
  recovery: "회복 필요",
};

export type ConditionIntensityAction = "keep" | "soften" | "recovery";

export type ConditionAdjustment = {
  grade: ConditionGrade;
  gradeLabel: string;
  /** 다음 주 볼륨 비율(%) — 100 = 그대로 */
  volumePct: number;
  intensityAction: ConditionIntensityAction;
  intensityLabel: string;
  /** "볼륨 90% · 강도 유지" 같은 한 줄 요약 */
  shortLabel: string;
  headline: string;
  detail: string;
  isRecoveryWeek: boolean;
  medicalReferral: boolean;
};

export type ConditionFlags = {
  lowerBodyPain: boolean;
  crossTrainingPain: boolean;
  persistentPain: boolean;
  hasStressFracture: boolean;
  accumulatedFatigue: boolean;
};

export type WeeklyConditionSummary = {
  hasData: boolean;
  weekStart: string;
  weekEnd: string;
  recordedDays: number;
  totalScore: number;
  score: number | null;
  grade: ConditionGrade | null;
  gradeLabel: string;
  adjustment: ConditionAdjustment | null;
  daily: Array<{ date: string; score: number }>;
  flags: ConditionFlags;
  painAreas: PainAreaKey[];
};

/* ------------------------------------------------------------------ */
/*  일별 점수                                                            */
/* ------------------------------------------------------------------ */

const CONDITION_BASE_SCORE: Record<DailyConditionLevel, number> = {
  good: 90,
  normal: 75,
  tired: 55,
  pain: 35,
};

const SYMPTOM_PENALTY: Record<ConditionSymptomKey, number> = {
  sleep: 6,
  morningFatigue: 6,
  niggle: 6,
  performanceDrop: 8,
};

const PAIN_AREA_PENALTY = 8;
const STRESS_FRACTURE_EXTRA_PENALTY = 12;
const PAIN_AREA_SCORE_CAP = 55;
const STRESS_FRACTURE_SCORE_CAP = 25;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/** 기록이 유효한지 — 아무것도 선택하지 않은 빈 기록은 무시한다 */
export function hasConditionContent(record: DailyConditionRecord | null | undefined): boolean {
  if (!record) return false;
  return Boolean(record.condition) || (record.symptoms?.length ?? 0) > 0 || (record.painAreas?.length ?? 0) > 0;
}

/** 일별 0~100점 — 컨디션이 비어 있어도 증상·통증이 있으면 반영한다 */
export function scoreDailyCondition(record: DailyConditionRecord): number {
  if (!hasConditionContent(record)) return 0;
  const painAreas = Array.from(new Set((record.painAreas ?? []).filter(isPainAreaKey)));
  const symptoms = Array.from(new Set((record.symptoms ?? []).filter(isConditionSymptomKey)));
  const level: DailyConditionLevel = record.condition ?? (painAreas.length > 0 ? "pain" : "normal");
  let score = CONDITION_BASE_SCORE[level];
  for (const key of symptoms) score -= SYMPTOM_PENALTY[key];
  score -= painAreas.length * PAIN_AREA_PENALTY;
  if (painAreas.includes("stress_fracture")) {
    score -= STRESS_FRACTURE_EXTRA_PENALTY;
    score = Math.min(score, STRESS_FRACTURE_SCORE_CAP);
  }
  if (painAreas.length > 0) score = Math.min(score, PAIN_AREA_SCORE_CAP);
  return Math.round(clamp(score, 0, 100));
}

/* ------------------------------------------------------------------ */
/*  정규화                                                              */
/* ------------------------------------------------------------------ */

function toRecordObject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return toRecordObject(parsed);
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function uniqueValid<T extends string>(list: unknown, guard: (v: unknown) => v is T): T[] {
  if (!Array.isArray(list)) return [];
  const out: T[] = [];
  for (const item of list) {
    if (guard(item) && !out.includes(item)) out.push(item);
  }
  return out;
}

export function normalizeDailyConditionRecord(raw: unknown, dateKey?: string): DailyConditionRecord | null {
  const obj = toRecordObject(raw);
  if (!obj) return null;
  const date = typeof obj.date === "string" && DATE_KEY_RE.test(obj.date.slice(0, 10)) ? obj.date.slice(0, 10) : dateKey;
  if (!date || !DATE_KEY_RE.test(date)) return null;
  const condition = isDailyConditionLevel(obj.condition) ? obj.condition : null;
  const symptoms = uniqueValid(obj.symptoms, isConditionSymptomKey);
  const painAreas = uniqueValid(obj.painAreas, isPainAreaKey);
  const updatedAt =
    typeof obj.updatedAt === "string" && obj.updatedAt.trim() ? obj.updatedAt.trim().slice(0, 40) : new Date(0).toISOString();
  const record: DailyConditionRecord = { date, condition, symptoms, painAreas, updatedAt };
  return hasConditionContent(record) ? record : null;
}

/** plan_json.dailyConditionsByDate-like 값을 안전하게 정규화한다(잘못된 값은 버림) */
export function normalizeDailyConditionsByDate(raw: unknown): DailyConditionsByDate {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: DailyConditionsByDate = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const date = DATE_KEY_RE.test(key.slice(0, 10)) ? key.slice(0, 10) : undefined;
    const record = normalizeDailyConditionRecord(item, date);
    if (record) out[record.date] = record;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  주간 합산 · 조정안                                                   */
/* ------------------------------------------------------------------ */

const LOWER_BODY_PAIN_AREAS: readonly PainAreaKey[] = [
  "calf",
  "stress_fracture",
  "plantar",
  "achilles",
  "knee",
  "hamstring",
];

function emptySummary(weekStart: string, weekEnd: string): WeeklyConditionSummary {
  return {
    hasData: false,
    weekStart,
    weekEnd,
    recordedDays: 0,
    totalScore: 0,
    score: null,
    grade: null,
    gradeLabel: "기록 없음",
    adjustment: null,
    daily: [],
    flags: {
      lowerBodyPain: false,
      crossTrainingPain: false,
      persistentPain: false,
      hasStressFracture: false,
      accumulatedFatigue: false,
    },
    painAreas: [],
  };
}

function buildAdjustment(input: {
  grade: ConditionGrade;
  accumulatedFatigue: boolean;
  persistentPain: boolean;
  hasStressFracture: boolean;
}): ConditionAdjustment {
  const { grade, accumulatedFatigue, persistentPain, hasStressFracture } = input;
  if (grade === "steady") {
    return {
      grade,
      gradeLabel: CONDITION_GRADE_LABELS[grade],
      volumePct: 100,
      intensityAction: "keep",
      intensityLabel: "강도 유지",
      shortLabel: "볼륨 100% · 강도 유지",
      headline: "정상 진행 — 다음 주 볼륨 100%",
      detail: "컨디션이 안정적이에요. 다음 주 훈련을 계획대로 진행해요.",
      isRecoveryWeek: false,
      medicalReferral: false,
    };
  }
  if (grade === "caution") {
    const volumePct = accumulatedFatigue ? 90 : 95;
    return {
      grade,
      gradeLabel: CONDITION_GRADE_LABELS[grade],
      volumePct,
      intensityAction: "keep",
      intensityLabel: "강도 유지",
      shortLabel: `볼륨 ${volumePct}% · 강도 유지`,
      headline: `볼륨 ${volumePct}% · 강도 유지`,
      detail: accumulatedFatigue
        ? "피로 신호가 조금 쌓였어요. 다음 주는 강도는 그대로 두고 볼륨을 10% 줄여요."
        : "컨디션이 조금 무거워요. 다음 주는 강도는 그대로 두고 볼륨을 5%만 줄여요.",
      isRecoveryWeek: false,
      medicalReferral: false,
    };
  }
  if (grade === "high_caution") {
    const volumePct = accumulatedFatigue ? 80 : 85;
    return {
      grade,
      gradeLabel: CONDITION_GRADE_LABELS[grade],
      volumePct,
      intensityAction: "soften",
      intensityLabel: "고강도 완화",
      shortLabel: `볼륨 ${volumePct}% · 고강도 완화`,
      headline: `볼륨 ${volumePct}% · 고강도 완화`,
      detail: "피로가 쌓였어요. 다음 주는 볼륨을 줄이고 템포·인터벌은 한 단계 완화해요.",
      isRecoveryWeek: false,
      medicalReferral: false,
    };
  }
  return {
    grade,
    gradeLabel: CONDITION_GRADE_LABELS[grade],
    volumePct: 75,
    intensityAction: "recovery",
    intensityLabel: "회복 주간",
    shortLabel: "볼륨 75% · 회복 주간",
    headline: "회복 주간 권고 — 볼륨 75% · 고강도 → 회복 조깅/휴식",
    detail: hasStressFracture
      ? "피로골절(의심)은 러닝을 중단하고 진료가 우선이에요. 의료진 허락 후 실내 자전거 같은 저충격 운동으로 이어가세요."
      : persistentPain
        ? "통증이 이어지고 있어요. 다음 주는 회복 주간으로 고강도 훈련을 회복 조깅·휴식으로 바꿔요."
        : "컨디션 점수가 낮아요. 다음 주는 회복 주간으로 볼륨을 75%로 줄이고 고강도 훈련을 회복 조깅·휴식으로 바꿔요.",
    isRecoveryWeek: true,
    medicalReferral: hasStressFracture,
  };
}

/** [startDate, endDate] 구간(YYYY-MM-DD 포함)의 일별 기록으로 주간 점수·조정안을 계산한다 */
export function summarizeConditionWindow(input: {
  startDate: string;
  endDate: string;
  records: DailyConditionsByDate | null | undefined;
  isTaper?: boolean;
}): WeeklyConditionSummary {
  const { startDate, endDate } = input;
  const records = normalizeDailyConditionsByDate(input.records);
  const entries = Object.values(records)
    .filter((r) => r.date >= startDate && r.date <= endDate && hasConditionContent(r))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (entries.length === 0) return emptySummary(startDate, endDate);

  const daily = entries.map((r) => ({ date: r.date, score: scoreDailyCondition(r) }));
  const totalScore = daily.reduce((sum, d) => sum + d.score, 0);
  const recordedDays = daily.length;
  const rawAverage = Math.round(totalScore / recordedDays);

  const painRecords = entries.filter((r) => r.condition === "pain" || (r.painAreas?.length ?? 0) > 0);
  const tiredDays = entries.filter((r) => r.condition === "tired").length;
  const symptomTotal = entries.reduce((sum, r) => sum + (r.symptoms?.length ?? 0), 0);
  const painAreas = Array.from(
    new Set(entries.flatMap((r) => (r.painAreas ?? []).filter(isPainAreaKey))),
  ) as PainAreaKey[];
  const hasStressFracture = painAreas.includes("stress_fracture");
  const lowerBodyPain = painAreas.some((a) => LOWER_BODY_PAIN_AREAS.includes(a));
  const crossTrainingPain = painAreas.some(isCrossTrainingPainArea);
  const persistentPain = hasStressFracture || painRecords.length >= 2;
  const accumulatedFatigue = symptomTotal + tiredDays * 1.5 + painRecords.length * 1.5 >= 4;

  let score = rawAverage;
  if (accumulatedFatigue) score = Math.max(0, score - 8);
  if (persistentPain) score = Math.min(score, 39);
  if (hasStressFracture) score = Math.min(score, 25);
  score = Math.round(clamp(score, 0, 100));

  let grade: ConditionGrade;
  if (hasStressFracture || persistentPain) grade = "recovery";
  else if (score >= 80) grade = "steady";
  else if (score >= 60) grade = "caution";
  else if (score >= 40) grade = "high_caution";
  else grade = "recovery";

  // 테이퍼 주차에는 증량하지 않는다 — steady 는 100% 유지 그대로
  const adjustment = buildAdjustment({ grade, accumulatedFatigue, persistentPain, hasStressFracture });

  return {
    hasData: true,
    weekStart: startDate,
    weekEnd: endDate,
    recordedDays,
    totalScore,
    score,
    grade,
    gradeLabel: CONDITION_GRADE_LABELS[grade],
    adjustment,
    daily,
    flags: {
      lowerBodyPain,
      crossTrainingPain,
      persistentPain,
      hasStressFracture,
      accumulatedFatigue,
    },
    painAreas,
  };
}

/** 날짜 키 더하기(YYYY-MM-DD) — 순수 계산용 자체 구현 */
function shiftDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map((v) => Number(v));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * 특정 주차(적용 대상 주)에 반영할 컨디션 요약.
 *  · index === 1 (이전 주 없음): 훈련 시작 전 14일 ~ 하루 전 기록(시작 전 컨디션)을 모아 첫 주에 반영
 *  · index >= 2: 직전 주(previousWeek)의 일별 기록을 모아 이번 주에 반영
 */
export function summarizeConditionForTargetWeek(input: {
  targetWeek: { index?: number; startDate: string; endDate: string };
  previousWeek?: { startDate: string; endDate: string } | null;
  records: DailyConditionsByDate | null | undefined;
  isTaper?: boolean;
}): WeeklyConditionSummary {
  const { targetWeek, previousWeek, records, isTaper } = input;
  if (previousWeek) {
    return summarizeConditionWindow({
      startDate: previousWeek.startDate,
      endDate: previousWeek.endDate,
      records,
      isTaper,
    });
  }
  return summarizeConditionWindow({
    startDate: shiftDateKey(targetWeek.startDate, -14),
    endDate: shiftDateKey(targetWeek.startDate, -1),
    records,
    isTaper,
  });
}

/* ------------------------------------------------------------------ */
/*  다음 주 일정(PlannerDay[]) 자동 조정                                  */
/* ------------------------------------------------------------------ */

const HIGH_INTENSITY_KINDS: PlannerDayKind[] = ["hills", "tempo", "threshold", "interval", "speed"];

const ONE_STEP_SOFTER: Partial<Record<PlannerDayKind, PlannerDayKind>> = {
  speed: "interval",
  interval: "tempo",
  threshold: "tempo",
  tempo: "easy",
  hills: "easy",
};

const DAY_KIND_KO: Record<PlannerDayKind, string> = {
  rest: "휴식",
  recovery: "회복 조깅",
  easy: "이지런",
  hills: "언덕",
  tempo: "템포",
  threshold: "역치",
  interval: "인터벌",
  speed: "스피드",
  long: "LSD·거리주",
  race: "레이스",
};

function cloneDay(day: PlannerDay): PlannerDay {
  return { ...day, main: Array.isArray(day.main) ? [...day.main] : [] };
}

function appendNote(note: string | null | undefined, extra: string): string {
  const base = (note ?? "").trim();
  if (!extra) return base;
  if (base.includes(extra)) return base;
  return base ? `${base} ${extra}` : extra;
}

function scaleDurationMin(durationMin: number | null, factor: number): number | null {
  if (durationMin == null || !Number.isFinite(durationMin) || durationMin <= 0) return null;
  if (factor === 1) return durationMin;
  return Math.max(10, Math.round((durationMin * factor) / 5) * 5);
}

/** 조정안을 7일 일정에 적용해 새 배열을 돌려준다(원본 불변). 점수·통증이 안정이면 그대로 복사본 */
export function applyConditionAdjustmentToDays(
  days: PlannerDay[],
  adjustment: ConditionAdjustment | null | undefined,
): PlannerDay[] {
  const list = Array.isArray(days) ? days : [];
  if (!adjustment) return list.map(cloneDay);
  const factor = clamp(adjustment.volumePct, 0, 100) / 100;
  const note = `📊 컨디션 자동 조절 — ${adjustment.shortLabel}.`;

  return list.map((day) => {
    if (!day || day.kind === "rest" || day.isRace || day.isSubRace) return cloneDay(day);
    const next = cloneDay(day);
    const before = Number(next.distanceKm) || 0;

    if (adjustment.intensityAction === "recovery" && HIGH_INTENSITY_KINDS.includes(next.kind)) {
      const asRest = before > 0 && before <= 3;
      if (asRest) {
        next.kind = "rest";
        next.kindLabel = DAY_KIND_KO.rest;
        next.isKey = false;
        next.title = "휴식 — 컨디션 회복 우선";
        next.main = [
          "컨디션 점수가 낮아 예정된 고강도 훈련을 휴식으로 바꿨어요.",
          "통증이 가라앉으면 10~15분 가벼운 스트레칭만 해요.",
        ];
        next.paceText = null;
        next.hrText = null;
        next.distanceKm = 0;
        next.durationMin = null;
      } else {
        const recoveryKm = roundKm(before * 0.6);
        next.kind = "recovery";
        next.kindLabel = DAY_KIND_KO.recovery;
        next.isKey = false;
        next.title = "회복 조깅 — 컨디션 확인하며 아주 가볍게";
        next.main = [
          `예정된 ${DAY_KIND_KO[day.kind]} 대신 회복 조깅 ${recoveryKm}km로 바꿨어요.`,
          "숨이 차지 않을 정도로 아주 편하게 — 통증이 커지면 즉시 멈추고 쉬어 주세요.",
        ];
        next.paceText = null;
        next.hrText = null;
        next.distanceKm = recoveryKm;
        next.durationMin = scaleDurationMin(next.durationMin, factor * 0.8);
      }
      next.strength = null;
      next.note = appendNote(next.note, note);
      return next;
    }

    if (adjustment.intensityAction === "soften") {
      const softer = ONE_STEP_SOFTER[next.kind];
      if (softer) {
        const originalKo = DAY_KIND_KO[next.kind];
        const softerKo = DAY_KIND_KO[softer];
        next.kind = softer;
        next.kindLabel = softerKo;
        next.title = `완화 · ${originalKo} 대신 ${softerKo}`;
        next.main = [
          `원래 ${originalKo} 대신 ${softerKo}으로 한 단계 완화해서 진행해요.`,
          "페이스는 원래 계획보다 10초/km 천천히 — 숨이 편해지는 속도로 유지해 주세요.",
        ];
        next.paceText = shiftPaceTextLoose(next.paceText, 10);
        next.isKey = softer === "tempo" ? next.isKey : false;
      }
    }

    if (factor !== 1 && before > 0) {
      const after = roundKm(before * factor);
      next.distanceKm = after;
      next.durationMin = scaleDurationMin(next.durationMin, factor);
    }
    next.note = appendNote(next.note, note);
    return next;
  });
}

/* ------------------------------------------------------------------ */
/*  화면용 오버뷰 — 지금 보고 있는 주의 점수와 적용 대상 주 계산            */
/* ------------------------------------------------------------------ */

export type ConditionWeekRef = {
  index: number;
  startDate: string;
  endDate: string;
  isAdjusted?: boolean;
  conditionAdjusted?: boolean;
};

export type ConditionOverview = {
  /** 오늘이 속한 주차(플랜 시작 전이면 null) */
  currentWeekIndex: number | null;
  /** 컨디션 조정이 적용될 주차 — 진행 중이면 다음 주, 시작 전이면 첫 주 */
  targetWeekIndex: number | null;
  targetWeekStart: string | null;
  targetWeekEnd: string | null;
  /** 점수 산정에 쓰인 기록 구간 라벨용 시작·끝 */
  windowStart: string | null;
  windowEnd: string | null;
  isLastWeek: boolean;
  isPreStart: boolean;
  /** 지금 주차(또는 시작 전) 기록으로 계산한 요약 — 다음 주(또는 첫 주)에 반영될 내용 */
  summary: WeeklyConditionSummary | null;
  /** 적용 대상 주차가 지금 화면에 이미 반영돼 있는지(서버 조정 또는 표시용 계산) */
  appliedToTargetWeek: boolean;
};

export function buildConditionOverview(input: {
  weeks: ConditionWeekRef[];
  totalWeeks?: number | null;
  today: string;
  records: DailyConditionsByDate | null | undefined;
}): ConditionOverview {
  const weeks = Array.isArray(input.weeks) ? input.weeks : [];
  const totalWeeks = input.totalWeeks ?? weeks[weeks.length - 1]?.index ?? 0;
  if (weeks.length === 0) {
    return {
      currentWeekIndex: null,
      targetWeekIndex: null,
      targetWeekStart: null,
      targetWeekEnd: null,
      windowStart: null,
      windowEnd: null,
      isLastWeek: false,
      isPreStart: false,
      summary: null,
      appliedToTargetWeek: false,
    };
  }
  const current = weeks.find((w) => input.today >= w.startDate && input.today <= w.endDate) ?? null;
  const todayBeforeStart = !current && input.today < weeks[0].startDate;

  if (!current || todayBeforeStart) {
    const target = weeks[0];
    const summary = summarizeConditionForTargetWeek({
      targetWeek: target,
      previousWeek: null,
      records: input.records,
    });
    return {
      currentWeekIndex: null,
      targetWeekIndex: target.index,
      targetWeekStart: target.startDate,
      targetWeekEnd: target.endDate,
      windowStart: shiftDateKey(target.startDate, -14),
      windowEnd: shiftDateKey(target.startDate, -1),
      isLastWeek: false,
      isPreStart: true,
      summary,
      appliedToTargetWeek: Boolean(target.conditionAdjusted || target.isAdjusted),
    };
  }

  const nextNumber = current.index + 1;
  const hasNext = nextNumber <= totalWeeks;
  const target = hasNext ? weeks.find((w) => w.index === nextNumber) ?? null : null;
  const summary = hasNext
    ? summarizeConditionForTargetWeek({
        targetWeek: target ?? { index: nextNumber, startDate: "", endDate: "" },
        previousWeek: current,
        records: input.records,
      })
    : summarizeConditionWindow({
        startDate: current.startDate,
        endDate: current.endDate,
        records: input.records,
      });

  return {
    currentWeekIndex: current.index,
    targetWeekIndex: hasNext ? nextNumber : null,
    targetWeekStart: target?.startDate ?? null,
    targetWeekEnd: target?.endDate ?? null,
    windowStart: current.startDate,
    windowEnd: current.endDate,
    isLastWeek: !hasNext,
    isPreStart: false,
    summary,
    appliedToTargetWeek: Boolean(target?.conditionAdjusted || target?.isAdjusted),
  };
}
