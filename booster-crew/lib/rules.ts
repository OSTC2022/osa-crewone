import {
  ACTIVITY_CATEGORIES,
  ruleChipLabels as ruleChipLabelsBase,
  type ActivityCategory,
  type RuleConfig,
  isActivityCategory,
} from "@/lib/rules-core";

export {
  ACTIVITY_CATEGORIES,
  CATEGORY_EMOJI,
  CATEGORY_LABELS,
  defaultRuleConfig,
  evaluateRules,
  isActivityCategory,
  parseRuleNumber,
  resolveRules,
  round2,
  toRuleConfig,
  type ActivityCategory,
  type RuleConfig,
  type RuleConfigSource,
  type RuleEvaluation,
} from "@/lib/rules-core";

/** 활동 종목 영문 라벨 — ko 는 기존 한국어 그대로 */
export const CATEGORY_LABELS_EN: Record<ActivityCategory, string> = {
  OUTDOOR_RUN: "Outdoor run",
  TREADMILL_RUN: "Treadmill",
  TRAIL_RUN: "Trail run",
  TRACK_RUN: "Track run",
};

export function categoryLabel(value: string | null | undefined, locale?: string | null): string {
  if (isActivityCategory(value)) {
    if (locale === "en") return CATEGORY_LABELS_EN[value];
    const labels: Record<ActivityCategory, string> = {
      OUTDOOR_RUN: "야외 러닝",
      TREADMILL_RUN: "트레드밀",
      TRAIL_RUN: "트레일 러닝",
      TRACK_RUN: "트랙 러닝",
    };
    return labels[value];
  }
  return locale === "en" ? "Run" : "러닝";
}

/** 시즌 룰 칩 라벨 — ko 는 기존 규칙 그대로, en 은 종목 라벨까지 영문으로 */
export function ruleChipLabels(rules: RuleConfig, locale?: string | null): string[] {
  if (locale !== "en") return ruleChipLabelsBase(rules);
  const types =
    rules.allowedTypes.length > 0
      ? rules.allowedTypes.map((t) => (isActivityCategory(t) ? CATEGORY_LABELS_EN[t] : t)).join(" · ")
      : "None";
  return [
    `Allowed types ${types}`,
    rules.minDistanceKm > 0 ? `Min distance ${rules.minDistanceKm} km` : "No minimum distance",
    rules.dailyMaxKm !== null ? `Daily max ${rules.dailyMaxKm} km` : "No daily cap",
    rules.weekendBonusMultiplier > 1 ? `Weekend bonus ${rules.weekendBonusMultiplier}×` : "No weekend bonus",
  ];
}

function normalizeToken(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
}

/**
 * Garmin 활동 종목을 크루대항전 4개 분류로 매핑한다.
 * 러닝이 아니면 null.
 */
export function classifyGarminActivity(
  activityType: string | null | undefined,
  activityName?: string | null,
): ActivityCategory | null {
  const raw = normalizeToken(activityType);
  const rawUpper = `${activityType ?? ""} ${activityName ?? ""}`.toUpperCase();

  if (raw) {
    // 휠체어 푸시런(WHEELCHAIR_PUSH_RUN)은 러닝이 아니다 — 문자열에 RUN 이 들어 있어도 먼저 제외한다.
    if (/WHEELCHAIR/.test(raw)) return null;
    if (/CYCLING|BIKE|SWIM|WALK|HIKING|YOGA|STRENGTH/.test(raw) && !raw.includes("RUN")) {
      return null;
    }
    if (/TREADMILL|INDOOR|VIRTUAL/.test(raw)) return "TREADMILL_RUN";
    if (/TRAIL/.test(raw)) return "TRAIL_RUN";
    if (/TRACK/.test(raw)) return "TRACK_RUN";
    if (
      raw === "RUN" ||
      raw === "RUNNING" ||
      /(^|_)RUN(NING)?($|_)/.test(raw) ||
      /ROAD_RUNNING|ULTRA_RUN|INTERVAL_RUNNING/.test(raw)
    ) {
      return "OUTDOOR_RUN";
    }
  }

  if (/트레드밀|실내\s*러닝|TREADMILL|INDOOR/i.test(rawUpper)) return "TREADMILL_RUN";
  if (/트레일|TRAIL/i.test(rawUpper)) return "TRAIL_RUN";
  if (/트랙|TRACK\s*RUN/i.test(rawUpper)) return "TRACK_RUN";
  if (
    /러닝|달리기|RUNNING|\bRUN\b/i.test(rawUpper) &&
    !/WALK|BIKE|CYCLE|SWIM|걷기|수영|사이클/i.test(rawUpper)
  ) {
    return "OUTDOOR_RUN";
  }
  return null;
}

export { ACTIVITY_CATEGORIES as ACTIVITY_CATEGORY_LIST };
