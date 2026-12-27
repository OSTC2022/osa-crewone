/**
 * 크루원 「주간 적응형 코칭」 — 순수 조정 엔진 (서버·클라이언트·단위 테스트 공용)
 *
 *   입력: 이번 주(기준 주차) 일정 · 완료 체크 날짜 목록 · 회원 컨디션 · (선택) 가민 실적 요약 · 다음 주 원본 일정 · 테이퍼 여부
 *   출력: completionRate · recommendedKind · reason · draftDays(다음 주 7일 초안)
 *
 *   규칙 (사용자 확정 · 2026-12-27):
 *     · pain                         → reduce_25_recovery  (볼륨 -25%, 고강도/인터벌 → 회복 조깅·이지·휴식, 통증 체크 안내)
 *     · tired 또는 completionRate<0.7 → reduce_15          (볼륨 -15%, 템포/인터벌 강도 1단계 완화 · 페이스 +10초/km)
 *     · good && completionRate>=0.9 && !isTaper → boost_5  (볼륨 +5%)
 *     · 그 외                        → keep
 *     · 테이퍼 주차(대회 직전 2주)에서는 절대 증량하지 않는다(keep 이하).
 *
 *   부작용 없는 순수 함수만 둔다 — DB·네트워크 접근 없음.
 */
import type { PlannerDay, PlannerDayKind, PlannerWeek } from "@/lib/training-planner";

/* ------------------------------------------------------------------ */
/*  상수 · 타입                                                         */
/* ------------------------------------------------------------------ */

export const MEMBER_CONDITIONS = ["good", "normal", "tired", "pain"] as const;
export type MemberCondition = (typeof MEMBER_CONDITIONS)[number];

export const MEMBER_CONDITION_LABELS: Record<MemberCondition, string> = {
  good: "😊 좋음",
  normal: "🙂 보통",
  tired: "😓 피곤",
  pain: "🩹 통증",
};

export const MEMBER_CONDITION_SHORT: Record<MemberCondition, string> = {
  good: "좋음",
  normal: "보통",
  tired: "피곤",
  pain: "통증",
};

export const ADJUSTMENT_KINDS = ["keep", "reduce_15", "reduce_25_recovery", "boost_5", "custom"] as const;
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number];
export type RecommendedAdjustmentKind = Exclude<AdjustmentKind, "custom">;

export const ADJUSTMENT_KIND_LABELS: Record<AdjustmentKind, string> = {
  keep: "유지",
  reduce_15: "-15% 완화",
  reduce_25_recovery: "회복 -25%",
  boost_5: "+5% 증량",
  custom: "직접 조정",
};

export const ADJUSTMENT_KIND_DESCRIPTIONS: Record<AdjustmentKind, string> = {
  keep: "다음 주 원본 일정을 그대로 공개",
  reduce_15: "볼륨 -15% · 템포·인터벌 강도 1단계 완화",
  reduce_25_recovery: "볼륨 -25% · 고강도 → 회복 조깅/휴식 · 통증 체크",
  boost_5: "볼륨 +5% (테이퍼 주차에는 적용 안 함)",
  custom: "코치가 직접 수정한 일정",
};

/** 원클릭 프리셋 4종 (표시 순서) */
export const ADJUSTMENT_PRESETS: RecommendedAdjustmentKind[] = ["keep", "reduce_15", "reduce_25_recovery", "boost_5"];

/** 고강도 계열 — 완화 시 대체/다운그레이드 대상 */
export const HIGH_INTENSITY_KINDS: PlannerDayKind[] = ["hills", "tempo", "threshold", "interval", "speed"];

/** 강도 1단계 완화 매핑 (reduce_15) */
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

/** 거리 반올림 단위 — 0.5km */
export const KM_ROUND_STEP = 0.5;

/* ------------------------------------------------------------------ */
/*  숫자 · 문자열 헬퍼                                                  */
/* ------------------------------------------------------------------ */

export function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/** 0.5km 단위로 깔끔하게 반올림 (0보다 크면 최소 0.5km) */
export function roundKm(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  const rounded = Math.round(v / KM_ROUND_STEP) * KM_ROUND_STEP;
  const safe = rounded < KM_ROUND_STEP ? KM_ROUND_STEP : rounded;
  return Math.round(safe * 10) / 10;
}

function durationText(min: number): string {
  return min > 0 ? `${min}분` : "0분";
}

/** "4:35" · "1:45:00" → 초 */
export function parsePaceToSec(text: string): number | null {
  const parts = text.split(":").map((p) => Number(p));
  if (parts.some((p) => !Number.isFinite(p))) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

export function formatPaceSec(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** "5:12/km" (페이스 요약 문구) */
export function formatPacePerKm(secPerKm: number | null | undefined): string | null {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return null;
  return `${formatPaceSec(secPerKm)}/km`;
}

/** 페이스 텍스트 안의 모든 m:ss (또는 h:mm:ss) 를 addSec 초만큼 느리게(숫자 증가) */
export function shiftPaceText(text: string | null | undefined, addSec: number): string | null {
  if (!text) return text ?? null;
  if (!addSec) return text;
  return text.replace(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?/g, (whole, a: string, b: string, c?: string) => {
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
}

function appendNote(note: string | null | undefined, extra: string): string {
  const base = (note ?? "").trim();
  if (!extra) return base;
  if (base.includes(extra)) return base;
  return base ? `${base} ${extra}` : extra;
}

function cloneDay(day: PlannerDay): PlannerDay {
  return {
    ...day,
    main: Array.isArray(day.main) ? [...day.main] : [],
  };
}

/* ------------------------------------------------------------------ */
/*  완료율                                                              */
/* ------------------------------------------------------------------ */

export type WeekCompletionSummary = {
  scheduledCount: number;
  completedCount: number;
  /** 0~1 */
  completionRate: number;
  /** 0~100 */
  percent: number;
  scheduledDates: string[];
  completedDates: string[];
};

/**
 * 해당 주차 완료율 — 휴식일(kind === 'rest')은 제외한 '실제 훈련일' 기준.
 *  · scheduled = kind !== 'rest' && distanceKm > 0 (레이스 데이 포함)
 *  · completionRate = 완료 체크된 훈련일 / 전체 훈련일 (0~1, 소수 셋째 자리)
 */
export function summarizeWeekCompletion(
  days: PlannerDay[],
  completedDates: string[] | Set<string>,
): WeekCompletionSummary {
  const doneSet = completedDates instanceof Set ? completedDates : new Set(completedDates);
  const scheduled = (days ?? []).filter((d) => d && d.kind !== "rest" && Number(d.distanceKm) > 0);
  const scheduledDates = scheduled.map((d) => String(d.date).slice(0, 10));
  const completed = scheduledDates.filter((d) => doneSet.has(d));
  const rate = scheduledDates.length > 0 ? Math.round((completed.length / scheduledDates.length) * 1000) / 1000 : 0;
  return {
    scheduledCount: scheduledDates.length,
    completedCount: completed.length,
    completionRate: rate,
    percent: Math.round(rate * 100),
    scheduledDates,
    completedDates: completed,
  };
}

export function totalPlanKm(days: PlannerDay[]): number {
  return round1((days ?? []).reduce((sum, d) => sum + (Number.isFinite(Number(d?.distanceKm)) ? Number(d.distanceKm) : 0), 0));
}

/* ------------------------------------------------------------------ */
/*  추천 규칙                                                           */
/* ------------------------------------------------------------------ */

export type RecommendInput = {
  completionRate: number;
  memberCondition: MemberCondition | null | undefined;
  isTaper: boolean;
};

export type RecommendResult = {
  kind: RecommendedAdjustmentKind;
  label: string;
  reason: string;
};

/** 규칙에 따른 다음 주 조정 종류 추천 */
export function recommendAdjustment(input: RecommendInput): RecommendResult {
  const condition = input.memberCondition ?? null;
  const rate = Number.isFinite(input.completionRate) ? input.completionRate : 0;
  const percent = Math.round(rate * 100);

  if (condition === "pain") {
    return {
      kind: "reduce_25_recovery",
      label: ADJUSTMENT_KIND_LABELS.reduce_25_recovery,
      reason:
        `회원이 '통증'을 선택했어요. 다음 주는 볼륨을 25% 줄이고 인터벌·템포 같은 고강도 훈련을 회복 조깅·이지런으로 바꾸는 회복 주간으로 제안해요.` +
        (percent > 0 ? ` (이번 주 수행률 ${percent}%)` : "") +
        ` 통증이 가라앉지 않으면 휴식과 가벼운 스트레칭만 하도록 안내해 주세요.`,
    };
  }

  if (condition === "tired") {
    return {
      kind: "reduce_15",
      label: ADJUSTMENT_KIND_LABELS.reduce_15,
      reason:
        `회원이 '피곤'을 선택했어요. 다음 주는 볼륨을 15% 줄이고 템포·인터벌 강도를 1단계 완화한 일정을 제안해요.` +
        (percent > 0 ? ` (이번 주 수행률 ${percent}%)` : ""),
    };
  }

  if (rate < 0.7) {
    return {
      kind: "reduce_15",
      label: ADJUSTMENT_KIND_LABELS.reduce_15,
      reason: `이번 주 수행률이 ${percent}%로 70% 미만이에요. 다음 주는 볼륨을 15% 줄이고 템포·인터벌 강도를 1단계 완화해 부담을 낮춘 일정을 제안해요.`,
    };
  }

  if (condition === "good" && rate >= 0.9 && !input.isTaper) {
    return {
      kind: "boost_5",
      label: ADJUSTMENT_KIND_LABELS.boost_5,
      reason: `컨디션 '좋음' + 수행률 ${percent}%로 계획을 충분히 소화했어요. 다음 주는 볼륨을 5%만 살짝 올린 일정을 제안해요.`,
    };
  }

  if (condition === "good" && rate >= 0.9 && input.isTaper) {
    return {
      kind: "keep",
      label: ADJUSTMENT_KIND_LABELS.keep,
      reason: `컨디션 '좋음' + 수행률 ${percent}%지만 대회 직전 테이퍼 주간이에요. 증량하지 않고 다음 주 계획을 그대로 유지해요.`,
    };
  }

  return {
    kind: "keep",
    label: ADJUSTMENT_KIND_LABELS.keep,
    reason: `컨디션과 수행률(${percent}%)이 안정적이에요. 다음 주 계획을 그대로 유지해요.`,
  };
}

/* ------------------------------------------------------------------ */
/*  일정 조정 (다음 주 초안)                                             */
/* ------------------------------------------------------------------ */

/** keep — 원본 그대로(복사본) */
function applyKeep(day: PlannerDay): PlannerDay {
  return cloneDay(day);
}

/** boost_5 — 휴식·레이스 제외 거리 +5% (0.5km 단위) */
function applyBoost5(day: PlannerDay): PlannerDay {
  const next = cloneDay(day);
  if (next.kind === "rest" || next.isRace || Number(next.distanceKm) <= 0) return next;
  const before = Number(next.distanceKm);
  const after = roundKm(before * 1.05);
  next.distanceKm = after;
  if (next.durationMin) {
    next.durationMin = Math.max(10, Math.round((next.durationMin * (after / before)) / 5) * 5);
  }
  next.note = appendNote(next.note, "📈 컨디션 좋음 → 다음 주 볼륨 5% 증량.");
  return next;
}

/** reduce_15 — 거리 -15%, 고강도 1단계 완화(페이스 +10초/km) */
function applyReduce15(day: PlannerDay): PlannerDay {
  const next = cloneDay(day);
  if (next.kind === "rest" || next.isRace || Number(next.distanceKm) <= 0) return next;
  const before = Number(next.distanceKm);
  const after = roundKm(before * 0.85);
  next.distanceKm = after;
  if (next.durationMin) {
    next.durationMin = Math.max(10, Math.round((next.durationMin * (after / before)) / 5) * 5);
  }

  const softer = ONE_STEP_SOFTER[next.kind];
  if (softer) {
    const originalKo = DAY_KIND_KO[next.kind];
    const softerKo = DAY_KIND_KO[softer];
    next.kind = softer;
    next.kindLabel = softerKo;
    next.title = `완화 · ${originalKo} 대신 ${softerKo}`;
    next.main = [
      `원래 ${originalKo} 대신 ${softerKo}으로 1단계 완화해서 진행해요.`,
      `페이스는 원래 계획보다 10초/km 천천히 — 숨이 편해지는 속도로 유지해 주세요.`,
    ];
    next.paceText = shiftPaceText(next.paceText, 10);
    next.isKey = softer === "tempo" ? next.isKey : false;
    next.note = appendNote(next.note, "🔽 피곤·수행률 70% 미만 → 볼륨 15% 완화 · 고강도 1단계 완화.");
  } else {
    next.note = appendNote(next.note, "🔽 피곤·수행률 70% 미만 → 거리 15% 완화.");
  }
  return next;
}

/** reduce_25_recovery — 거리 -25%, 고강도/인터벌은 회복 조깅(또는 휴식)으로 대체 */
function applyReduce25Recovery(day: PlannerDay): PlannerDay {
  const next = cloneDay(day);
  if (next.kind === "rest" || next.isRace) return next;

  if (HIGH_INTENSITY_KINDS.includes(next.kind)) {
    const before = Number(next.distanceKm) > 0 ? Number(next.distanceKm) : 0;
    const recoveryKm = before > 0 ? roundKm(before * 0.6) : 0;
    // 아주 짧은 고강도 세션은 아예 휴식으로 대체
    const asRest = before > 0 && before <= 3;
    if (asRest) {
      next.kind = "rest";
      next.kindLabel = DAY_KIND_KO.rest;
      next.isKey = false;
      next.title = "휴식 — 통증이 가라앉을 때까지 쉬어요";
      next.main = ["오늘 예정된 고강도 훈련은 휴식으로 대체해요.", "통증이 가라앉으면 10~15분 아주 가벼운 스트레칭만 해요."];
      next.paceText = null;
      next.hrText = null;
      next.distanceKm = 0;
      next.durationMin = null;
    } else {
      next.kind = "recovery";
      next.kindLabel = DAY_KIND_KO.recovery;
      next.isKey = false;
      next.title = "회복 조깅 — 통증 확인하며 아주 가볍게";
      next.main = [
        `예정된 ${DAY_KIND_KO[day.kind]} 대신 회복 조깅 ${recoveryKm}km로 대체해요.`,
        "숨이 차지 않을 정도로 아주 편하게 — 통증이 커지면 즉시 멈추고 휴식·냉찜질을 해 주세요.",
        "통증이 있는 날은 조깅도 건너뛰고 휴식으로 대체해요.",
      ];
      next.paceText = null;
      next.hrText = null;
      next.distanceKm = recoveryKm;
      next.durationMin = next.durationMin ? Math.max(10, Math.round((next.durationMin * 0.6) / 5) * 5) : null;
    }
    next.strength = null;
    next.note = appendNote(
      next.note,
      "🩹 통증 회복 주간 → 고강도 훈련을 회복 조깅·휴식으로 대체. 통증 체크 꼭 해 주세요.",
    );
    return next;
  }

  const before = Number(next.distanceKm);
  if (before > 0) {
    const after = roundKm(before * 0.75);
    next.distanceKm = after;
    if (next.durationMin) {
      next.durationMin = Math.max(10, Math.round((next.durationMin * (after / before)) / 5) * 5);
    }
  }
  next.note = appendNote(next.note, "🩹 통증 회복 주간 → 볼륨 25% 완화. 통증 체크 꼭 해 주세요.");
  return next;
}

export function applyAdjustmentToDay(day: PlannerDay, kind: RecommendedAdjustmentKind, opts?: { isTaper?: boolean }): PlannerDay {
  if (kind === "boost_5" && opts?.isTaper) return applyKeep(day);
  if (kind === "reduce_15") return applyReduce15(day);
  if (kind === "reduce_25_recovery") return applyReduce25Recovery(day);
  if (kind === "boost_5") return applyBoost5(day);
  return applyKeep(day);
}

/** 다음 주 7일 일정에 조정 종류 적용 → 새 배열(원본 불변) */
export function buildAdjustedDays(
  days: PlannerDay[],
  kind: RecommendedAdjustmentKind,
  opts?: { isTaper?: boolean },
): PlannerDay[] {
  return (days ?? []).map((day) => applyAdjustmentToDay(day, kind, opts));
}

export type AdaptiveRecommendationInput = {
  /** 기준 주차(이번 주) 실제 일정 — 조정본이 있으면 조정본 */
  currentWeekDays: PlannerDay[];
  completedDates: string[] | Set<string>;
  memberCondition: MemberCondition | null | undefined;
  /** 다음 주 원본 일정 (마지막 주차면 빈 배열) */
  nextWeekDays: PlannerDay[];
  /** 다음 주가 테이퍼 주차(대회 직전 2주)인지 */
  isTaper: boolean;
};

export type AdaptiveRecommendation = {
  completion: WeekCompletionSummary;
  completionRate: number;
  percent: number;
  recommendedKind: RecommendedAdjustmentKind;
  recommendedLabel: string;
  reason: string;
  draftDays: PlannerDay[];
  originalTotalKm: number;
  draftTotalKm: number;
  /** 원본 대비 초안 총 거리 변화율(%) — 반올림 */
  volumeChangePct: number;
};

/** 주간 리뷰 → 자동 조정 초안 생성 (한 번에) */
export function buildAdaptiveRecommendation(input: AdaptiveRecommendationInput): AdaptiveRecommendation {
  const completion = summarizeWeekCompletion(input.currentWeekDays, input.completedDates);
  const rec = recommendAdjustment({
    completionRate: completion.completionRate,
    memberCondition: input.memberCondition,
    isTaper: input.isTaper,
  });
  const draftDays = buildAdjustedDays(input.nextWeekDays, rec.kind, { isTaper: input.isTaper });
  const originalTotalKm = totalPlanKm(input.nextWeekDays);
  const draftTotalKm = totalPlanKm(draftDays);
  const volumeChangePct =
    originalTotalKm > 0 ? Math.round(((draftTotalKm - originalTotalKm) / originalTotalKm) * 100) : 0;
  return {
    completion,
    completionRate: completion.completionRate,
    percent: completion.percent,
    recommendedKind: rec.kind,
    recommendedLabel: rec.label,
    reason: rec.reason,
    draftDays,
    originalTotalKm,
    draftTotalKm,
    volumeChangePct,
  };
}

/** 테이퍼 주차(대회 직전 2주) 여부 */
export function isTaperWeek(
  week: Pick<PlannerWeek, "phase" | "index"> | null | undefined,
  totalWeeks: number,
): boolean {
  if (!week) return false;
  if (week.phase === "taper") return true;
  return totalWeeks > 0 && week.index >= totalWeeks - 1;
}

/* ------------------------------------------------------------------ */
/*  가민 실적 요약                                                       */
/* ------------------------------------------------------------------ */

export type WeeklyActivitySample = {
  date?: string | null;
  distanceKm: number;
  durationSec?: number | null;
  avgHr?: number | null;
  activityType?: string | null;
};

export type GarminWeekSummary = {
  status: "ok" | "not_connected" | "no_runs";
  source: "garmin" | "mileage_logs" | null;
  runCount: number;
  totalKm: number;
  avgPaceSecPerKm: number | null;
  avgPaceLabel: string | null;
  avgHr: number | null;
};

/** 러닝 계열 활동 타입인지 (가민 RUNNING / OUTDOOR_RUN / TREADMILL_RUN / TRAIL_RUNNING …) */
export function isRunningActivityType(type: string | null | undefined): boolean {
  const t = String(type ?? "").trim().toUpperCase();
  if (!t) return true; // 타입 미상(수동 기록)은 러닝으로 간주
  if (t.includes("WHEELCHAIR")) return false;
  return /RUN(NING)?$/.test(t) || t === "RUNNING" || t === "TREADMILL_RUNNING";
}

export function emptyGarminSummary(status: GarminWeekSummary["status"] = "not_connected", source: GarminWeekSummary["source"] = null): GarminWeekSummary {
  return {
    status,
    source,
    runCount: 0,
    totalKm: 0,
    avgPaceSecPerKm: null,
    avgPaceLabel: null,
    avgHr: null,
  };
}

/**
 * 해당 주 실제 실적 집계 — 미연동이면 not_connected, 연동됐지만 0건이면 no_runs (정직 표시).
 *  · 거리 합 · 러닝 횟수 · 평균 페이스(총 시간 ÷ 총 거리) · 평균 심박(값 있는 기록만 평균)
 */
export function summarizeWeeklyActivities(
  samples: WeeklyActivitySample[],
  opts?: { connected?: boolean; source?: GarminWeekSummary["source"] },
): GarminWeekSummary {
  const connected = opts?.connected !== false;
  const source = opts?.source ?? null;
  const runs = (samples ?? []).filter((s) => s && isRunningActivityType(s.activityType) && Number(s.distanceKm) > 0);
  if (runs.length === 0) {
    return { ...emptyGarminSummary(connected ? "no_runs" : "not_connected", source) };
  }
  const totalKmRaw = runs.reduce((sum, r) => sum + Number(r.distanceKm), 0);
  const totalSec = runs.reduce((sum, r) => sum + (Number.isFinite(Number(r.durationSec)) ? Number(r.durationSec) : 0), 0);
  const hrValues = runs
    .map((r) => (r.avgHr == null ? null : Number(r.avgHr)))
    .filter((v): v is number => v != null && Number.isFinite(v) && v > 0);
  const avgPaceSecPerKm =
    totalSec > 0 && totalKmRaw > 0 ? Math.round(totalSec / totalKmRaw) : null;
  const avgHr = hrValues.length > 0 ? Math.round(hrValues.reduce((a, b) => a + b, 0) / hrValues.length) : null;
  return {
    status: "ok",
    source,
    runCount: runs.length,
    totalKm: round1(totalKmRaw),
    avgPaceSecPerKm,
    avgPaceLabel: formatPacePerKm(avgPaceSecPerKm),
    avgHr,
  };
}

/* ------------------------------------------------------------------ */
/*  입력 정규화 · 검증                                                   */
/* ------------------------------------------------------------------ */

export function isMemberCondition(value: unknown): value is MemberCondition {
  return typeof value === "string" && (MEMBER_CONDITIONS as readonly string[]).includes(value);
}

export function normalizeMemberCondition(value: unknown): MemberCondition | null {
  if (isMemberCondition(value)) return value;
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (v === "good" || v === "normal" || v === "tired" || v === "pain") return v;
  }
  return null;
}

export function isAdjustmentKind(value: unknown): value is AdjustmentKind {
  return typeof value === "string" && (ADJUSTMENT_KINDS as readonly string[]).includes(value);
}

export function normalizeAdjustmentKind(value: unknown): AdjustmentKind | null {
  if (isAdjustmentKind(value)) return value;
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if ((ADJUSTMENT_KINDS as readonly string[]).includes(v)) return v as AdjustmentKind;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

const VALID_DAY_KINDS: PlannerDayKind[] = [
  "rest",
  "recovery",
  "easy",
  "hills",
  "tempo",
  "threshold",
  "interval",
  "speed",
  "long",
  "race",
];

/** 조정본 adjusted_days_json 검증 — PlannerDay[] 로 복원 (형식이 어긋나면 null) */
export function normalizeAdjustedDays(raw: unknown): PlannerDay[] | null {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(value) || value.length === 0) return null;
  const out: PlannerDay[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    const date = typeof item.date === "string" ? item.date.slice(0, 10) : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const kind = typeof item.kind === "string" && (VALID_DAY_KINDS as string[]).includes(item.kind)
      ? (item.kind as PlannerDayKind)
      : "rest";
    const distanceKm = Number(item.distanceKm);
    const title = typeof item.title === "string" && item.title.trim() ? item.title.trim().slice(0, 200) : DAY_KIND_KO[kind];
    const dayOut: PlannerDay & { strength_plan?: unknown } = {
      date,
      weekday: (typeof item.weekday === "string" ? item.weekday : "") as PlannerDay["weekday"],
      kind,
      kindLabel: typeof item.kindLabel === "string" && item.kindLabel ? item.kindLabel : DAY_KIND_KO[kind],
      isKey: Boolean(item.isKey),
      isRace: Boolean(item.isRace),
      title,
      main: Array.isArray(item.main) ? item.main.filter((l): l is string => typeof l === "string").map((l) => l.slice(0, 400)) : [],
      paceText: typeof item.paceText === "string" && item.paceText.trim() ? item.paceText.trim().slice(0, 120) : null,
      hrText: typeof item.hrText === "string" && item.hrText.trim() ? item.hrText.trim().slice(0, 120) : null,
      distanceKm: Number.isFinite(distanceKm) && distanceKm >= 0 ? round1(distanceKm) : 0,
      durationMin:
        item.durationMin == null || !Number.isFinite(Number(item.durationMin))
          ? null
          : Math.max(0, Math.round(Number(item.durationMin))),
      note: typeof item.note === "string" && item.note.trim() ? item.note.trim().slice(0, 600) : null,
      strength: typeof item.strength === "string" && item.strength.trim() ? item.strength.trim().slice(0, 400) : null,
    };
    // 관리자 주간 발행 모달에서 편성한 날짜별 근력·보강 목록(코치 커스텀 포함)을 그대로 보존
    if (item.strength_plan !== undefined) dayOut.strength_plan = item.strength_plan;
    out.push(dayOut);
  }
  return out;
}

/** 조정본이 해당 주차 원본과 같은 날짜 7일(또는 같은 날짜 집합)인지 확인 */
export function adjustedDaysMatchWeek(days: PlannerDay[] | null, originalDays: PlannerDay[]): boolean {
  if (!days || days.length === 0 || !originalDays || originalDays.length === 0) return false;
  if (days.length !== originalDays.length) return false;
  const orig = new Set(originalDays.map((d) => String(d.date).slice(0, 10)));
  for (const d of days) {
    if (!orig.has(String(d.date).slice(0, 10))) return false;
  }
  return true;
}

/** 다음 주가 있으면 그 주차(1-based) 번호 = 기준 주차 + 1 */
export function nextWeekNumber(reviewWeekNumber: number, totalWeeks: number): number | null {
  if (!Number.isInteger(reviewWeekNumber) || !Number.isInteger(totalWeeks)) return null;
  if (reviewWeekNumber < 1 || reviewWeekNumber >= totalWeeks) return null;
  return reviewWeekNumber + 1;
}

/** KST 오늘 날짜가 속한 주차(1-based) — 플랜 범위 밖이면 가장 가까운 주차로 clamp */
export function weekNumberContainingDate(
  weeks: Array<{ index: number; startDate: string; endDate: string }>,
  dateKey: string,
): number | null {
  if (!Array.isArray(weeks) || weeks.length === 0) return null;
  const key = String(dateKey ?? "").slice(0, 10);
  for (const w of weeks) {
    if (key >= String(w.startDate).slice(0, 10) && key <= String(w.endDate).slice(0, 10)) return w.index;
  }
  const parsed = Number(key.replace(/-/g, ""));
  if (!Number.isFinite(parsed)) return weeks[0].index;
  if (key < String(weeks[0].startDate).slice(0, 10)) return weeks[0].index;
  const last = weeks[weeks.length - 1];
  if (key > String(last.endDate).slice(0, 10)) return last.index;
  return weeks[0].index;
}

/** 요약 문구 — "이번 주 3/4회 완료 · 75%" */
export function formatCompletionLine(completion: Pick<WeekCompletionSummary, "completedCount" | "scheduledCount" | "percent">): string {
  return `${completion.completedCount}/${completion.scheduledCount}일 완료 · ${completion.percent}%`;
}

/** 가민 실적 한 줄 요약 — 표시 불가(미연동·0건)면 null (정직하게 미표시) */
export function formatGarminSummary(summary: GarminWeekSummary | null | undefined): string | null {
  if (!summary || summary.status !== "ok" || summary.runCount <= 0) return null;
  const parts = [`${summary.runCount}회`, `${round1(summary.totalKm)}km`];
  if (summary.avgPaceLabel) parts.push(`평균 페이스 ${summary.avgPaceLabel}`);
  if (summary.avgHr) parts.push(`평균 심박 ${summary.avgHr} bpm`);
  return parts.join(" · ");
}

/** durationMin 반올림 헬퍼 재노출(테스트용) */
export { durationText };
