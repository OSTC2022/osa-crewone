/**
 * 크루원 「하체 부상 시 저충격 대체운동」 순수 모듈
 *
 *  · 종아리 · 피로골절(의심) · 발바닥(족저근막) · 아킬레스 통증이 선택되면
 *    회복 기간 동안의 러닝 세션을 저충격 기구 2종(실내 자전거 · 일립티컬) 가이드로 변환한다.
 *  · 원래 러닝 훈련의 종류(이지/템포/역치/인터벌/LSD/회복)와 시간에 맞춰
 *    시간 · 케이던스 · 저항 · 목표 심박 · RPE(체감 강도)를 제시한다.
 *  · 생리학 보정: 실내 자전거·일립티컬은 체중이 지지돼 같은 운동 강도에서도
 *    러닝보다 심박수·숨참이 보통 10~15bpm 낮게 나온다. 목표 심박도 러닝 기준보다 -10~15bpm 낮춘다.
 *  · 과저항 금지: 러닝만큼 숨차게 하려고 저항을 무겁게 올리면 허벅지·종아리가 먼저 지친다.
 *    적당한 저항 + 높은 회전수(실내 자전거 약 85~95rpm, 일립티컬은 부드러운 리듬)와 총 시간을 맞춘다.
 *  · 머신별 숫자(저항 레벨·RPM·속도·와트·칼로리·거리 환산)는 브랜드마다 달라 숫자가 아니라
 *    시간 + 보정 심박(-10~15bpm) + 체감 강도(RPE) 기준으로 맞춘다.
 *  · 피로골절(의심)은 즉시 러닝 중단 · 전문의(정형외과/재활의학과) 진료 권장. 일립티컬은 보류.
 *  · 서버·클라이언트·단위 테스트 공용(부수효과 없음, DB·네트워크 접근 없음).
 */
import { addDaysToDateKey } from "@/lib/kst";
import type { PlannerDay, PlannerDayKind } from "@/lib/training-planner";
import {
  PAIN_AREA_LABELS_EN,
  PAIN_AREA_LABELS_KO,
  PAIN_AREA_RECOVERY_DAYS,
  isCrossTrainingPainArea,
  normalizeDailyConditionsByDate,
  type CrossTrainingPainArea,
  type DailyConditionsByDate,
} from "@/lib/condition-scoring";

/* ------------------------------------------------------------------ */
/*  타입                                                                */
/* ------------------------------------------------------------------ */

export type CrossTrainingMachine = "indoor_bike" | "elliptical";

export const CROSS_TRAINING_MACHINES: readonly CrossTrainingMachine[] = ["indoor_bike", "elliptical"];

export type CrossTrainingMachineGuide = {
  machine: CrossTrainingMachine;
  machineLabel: string;
  machineHint: string;
  /** 일립티컬은 피로골절(의심)에서 보류 */
  available: boolean;
  holdReason: string | null;
  durationMin: number;
  cadenceText: string;
  resistanceText: string;
  rpeText: string;
  targetHrText: string;
  structure: string[];
  machineCaution: string;
};

export type CrossTrainingSession = {
  date: string;
  area: CrossTrainingPainArea;
  areaLabel: string;
  originalKind: PlannerDayKind;
  originalKindLabel: string;
  originalTitle: string;
  originalDistanceKm: number;
  originalDurationMin: number;
  originalHrText: string | null;
  intensityLabel: string;
  isRaceDay: boolean;
  stopRunning: boolean;
  medicalReferral: boolean;
  /** 실내 자전거 → 일립티컬 순서 2종 */
  machines: CrossTrainingMachineGuide[];
  summary: string;
  commonCaution: string;
  safetyNotes: string[];
};

type LocaleOpt = { locale?: string | null };

function isEn(locale?: string | null): boolean {
  return String(locale ?? "").toLowerCase().startsWith("en");
}

export function crossTrainingAreaLabel(area: CrossTrainingPainArea, locale?: string | null): string {
  return isEn(locale) ? PAIN_AREA_LABELS_EN[area] : PAIN_AREA_LABELS_KO[area];
}

export function crossTrainingRecoveryDays(area: CrossTrainingPainArea): number {
  return PAIN_AREA_RECOVERY_DAYS[area] ?? 0;
}

/* ------------------------------------------------------------------ */
/*  통증 기간(회복 윈도)                                                 */
/* ------------------------------------------------------------------ */

const AREA_PRIORITY: Record<CrossTrainingPainArea, number> = {
  stress_fracture: 3,
  achilles: 2,
  plantar: 2,
  calf: 1,
};

/**
 * 해당 날짜에 활성화된 대체운동 대상 통증 부위를 돌려준다.
 *  · 기록일 포함 회복 기간(종아리 4일 · 발바닥/아킬레스 7일 · 피로골절 의심 28일)
 *  · 여러 부위가 겹치면 더 주의가 필요한 부위(피로골절 > 아킬레스/발바닥 > 종아리)를 고른다.
 */
export function resolvePainAreaForDate(
  records: DailyConditionsByDate | null | undefined,
  dateKey: string,
): CrossTrainingPainArea | null {
  if (!dateKey) return null;
  const normalized = normalizeDailyConditionsByDate(records);
  let best: CrossTrainingPainArea | null = null;
  let bestPriority = 0;
  for (const record of Object.values(normalized)) {
    if (record.date > dateKey) continue;
    for (const area of record.painAreas) {
      if (!isCrossTrainingPainArea(area)) continue;
      const end = addDaysToDateKey(record.date, crossTrainingRecoveryDays(area) - 1);
      if (dateKey < record.date || dateKey > end) continue;
      const priority = AREA_PRIORITY[area];
      if (priority > bestPriority) {
        best = area;
        bestPriority = priority;
      }
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/*  원래 러닝 세션 → 시간·강도 프로필                                     */
/* ------------------------------------------------------------------ */

function round5(value: number): number {
  return Math.max(0, Math.round(value / 5) * 5);
}

/** 원래 러닝 세션의 예상 시간(분) — durationMin 이 없으면 거리 × 종류별 페이스로 추정 */
export function estimateRunDurationMin(day: Pick<PlannerDay, "kind" | "durationMin" | "distanceKm">): number {
  const given = Number(day.durationMin);
  if (Number.isFinite(given) && given > 0) return Math.round(given);
  const km = Number(day.distanceKm);
  if (!Number.isFinite(km) || km <= 0) return 30;
  const paceMinByKind: Record<PlannerDayKind, number> = {
    rest: 0,
    recovery: 7.2,
    easy: 6.5,
    hills: 6.6,
    tempo: 5.6,
    threshold: 5.3,
    interval: 5.0,
    speed: 5.0,
    long: 6.6,
    race: 5.2,
  };
  return Math.max(15, Math.min(240, round5(km * paceMinByKind[day.kind])));
}

function crossTrainDurationMin(day: PlannerDay, runMin: number): number {
  if (day.isRace || day.kind === "race") return 20;
  if (day.kind === "long") return Math.max(30, Math.min(120, round5(runMin * 0.85)));
  if (day.kind === "recovery") return Math.max(15, Math.min(60, round5(runMin * 0.9)));
  if (day.kind === "easy") return Math.max(20, Math.min(90, round5(runMin)));
  return Math.max(25, Math.min(90, round5(runMin)));
}

/** 러닝 심박 텍스트("140~155bpm (Z2)")에서 숫자 범위 추출 */
export function parseRunningHrRange(hrText: string | null | undefined): { low: number; high: number } | null {
  const text = String(hrText ?? "");
  if (!text) return null;
  const range = text.match(/(\d{2,3})\s*[~\-–]\s*(\d{2,3})/);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    if (a >= 80 && b <= 230 && a < b) return { low: a, high: b };
  }
  const single = text.match(/(\d{2,3})/);
  if (single) {
    const v = Number(single[1]);
    if (v >= 80 && v <= 230) return { low: Math.max(80, v - 3), high: Math.min(230, v + 3) };
  }
  return null;
}

export const CROSS_TRAINING_HR_OFFSET_TEXT = "러닝 기준보다 10~15bpm 낮게";
export const CROSS_TRAINING_COMMON_CAUTION_KO =
  "브랜드·모델마다 저항 단계·RPM·속도·와트·칼로리·거리 환산이 모두 달라요. 숫자(레벨·속도·거리)보다 시간 + 보정 심박(-10~15bpm) + 체감 강도(RPE) 기준으로 맞추세요.";
export const CROSS_TRAINING_COMMON_CAUTION_EN =
  "Resistance levels, RPM, speed, watts, calories and distance vary by brand and model. Match by time + adjusted heart rate (-10 to 15 bpm) + perceived effort (RPE) rather than the numbers.";

type IntensityProfile = {
  key: PlannerDayKind;
  labelKo: string;
  labelEn: string;
  rpe: string;
  rpeKo: string;
  rpeEn: string;
  bikeCadenceKo: string;
  bikeCadenceEn: string;
  ellipticalRhythmKo: string;
  ellipticalRhythmEn: string;
  resistanceKo: string;
  resistanceEn: string;
};

const PROFILES: Record<PlannerDayKind, IntensityProfile> = {
  rest: {
    key: "rest",
    labelKo: "휴식",
    labelEn: "Rest",
    rpe: "RPE 1~2",
    rpeKo: "RPE 1~2 · 아주 가볍게",
    rpeEn: "RPE 1–2 · very easy",
    bikeCadenceKo: "약 80~85 rpm",
    bikeCadenceEn: "about 80–85 rpm",
    ellipticalRhythmKo: "천천히 부드러운 리듬",
    ellipticalRhythmEn: "slow, smooth rhythm",
    resistanceKo: "최저 저항",
    resistanceEn: "lowest resistance",
  },
  recovery: {
    key: "recovery",
    labelKo: "회복",
    labelEn: "Recovery",
    rpe: "RPE 2~3",
    rpeKo: "RPE 2~3 · 대화가 아주 편한 정도",
    rpeEn: "RPE 2–3 · easy conversation",
    bikeCadenceKo: "약 80~85 rpm",
    bikeCadenceEn: "about 80–85 rpm",
    ellipticalRhythmKo: "부드러운 리듬 유지",
    ellipticalRhythmEn: "smooth, steady rhythm",
    resistanceKo: "가벼운 저항",
    resistanceEn: "light resistance",
  },
  easy: {
    key: "easy",
    labelKo: "이지",
    labelEn: "Easy",
    rpe: "RPE 3~4",
    rpeKo: "RPE 3~4 · 대화가 편하게 가능한 정도",
    rpeEn: "RPE 3–4 · can hold a conversation",
    bikeCadenceKo: "약 85~95 rpm",
    bikeCadenceEn: "about 85–95 rpm",
    ellipticalRhythmKo: "부드러운 리듬 유지",
    ellipticalRhythmEn: "smooth, steady rhythm",
    resistanceKo: "적당한(가벼운~중간) 저항",
    resistanceEn: "moderate (light–medium) resistance",
  },
  long: {
    key: "long",
    labelKo: "LSD·거리주",
    labelEn: "Long run",
    rpe: "RPE 3~5",
    rpeKo: "RPE 3~5 · 대화가 가능한 정도로 길게",
    rpeEn: "RPE 3–5 · conversational for the full duration",
    bikeCadenceKo: "약 85~95 rpm",
    bikeCadenceEn: "about 85–95 rpm",
    ellipticalRhythmKo: "일정한 리듬으로 길게",
    ellipticalRhythmEn: "steady rhythm for the full duration",
    resistanceKo: "적당한 저항",
    resistanceEn: "moderate resistance",
  },
  hills: {
    key: "hills",
    labelKo: "언덕",
    labelEn: "Hills",
    rpe: "RPE 5~6",
    rpeKo: "RPE 5~6 · 짧게 대화 가능한 정도",
    rpeEn: "RPE 5–6 · short sentences only",
    bikeCadenceKo: "오르는 구간 75~85 rpm · 내려오는 구간 90 rpm",
    bikeCadenceEn: "75–85 rpm on climbs · 90 rpm on recoveries",
    ellipticalRhythmKo: "저항을 약간 올려도 리듬은 부드럽게",
    ellipticalRhythmEn: "slightly higher resistance with a smooth rhythm",
    resistanceKo: "중간 저항 (무겁게 올리지 않기)",
    resistanceEn: "medium resistance (do not go heavy)",
  },
  tempo: {
    key: "tempo",
    labelKo: "템포",
    labelEn: "Tempo",
    rpe: "RPE 5~6",
    rpeKo: "RPE 5~6 · 대화는 짧게 가능한 정도",
    rpeEn: "RPE 5–6 · short sentences only",
    bikeCadenceKo: "약 88~95 rpm",
    bikeCadenceEn: "about 88–95 rpm",
    ellipticalRhythmKo: "빠르기보다 일정한 리듬 유지",
    ellipticalRhythmEn: "prioritise a steady rhythm over speed",
    resistanceKo: "중간 저항",
    resistanceEn: "medium resistance",
  },
  threshold: {
    key: "threshold",
    labelKo: "역치",
    labelEn: "Threshold",
    rpe: "RPE 6~7",
    rpeKo: "RPE 6~7 · 대화가 힘든 정도",
    rpeEn: "RPE 6–7 · talking is hard",
    bikeCadenceKo: "약 88~95 rpm",
    bikeCadenceEn: "about 88–95 rpm",
    ellipticalRhythmKo: "일정한 리듬 유지 · 손잡이에 기대지 않기",
    ellipticalRhythmEn: "steady rhythm · do not lean on the handles",
    resistanceKo: "중간 저항",
    resistanceEn: "medium resistance",
  },
  interval: {
    key: "interval",
    labelKo: "인터벌",
    labelEn: "Interval",
    rpe: "RPE 7~8",
    rpeKo: "RPE 7~8 · 한두 단어만 가능한 정도",
    rpeEn: "RPE 7–8 · one or two words only",
    bikeCadenceKo: "빠른 구간 90~95 rpm · 회복 구간 80~85 rpm",
    bikeCadenceEn: "90–95 rpm hard · 80–85 rpm recovery",
    ellipticalRhythmKo: "빠른 구간도 리듬은 부드럽게 유지",
    ellipticalRhythmEn: "keep the rhythm smooth even on hard blocks",
    resistanceKo: "중간 저항 (과저항 금지)",
    resistanceEn: "medium resistance (no heavy resistance)",
  },
  speed: {
    key: "speed",
    labelKo: "스피드",
    labelEn: "Speed",
    rpe: "RPE 7~8",
    rpeKo: "RPE 7~8 · 한두 단어만 가능한 정도",
    rpeEn: "RPE 7–8 · one or two words only",
    bikeCadenceKo: "빠른 구간 90~95 rpm · 회복 구간 80~85 rpm",
    bikeCadenceEn: "90–95 rpm hard · 80–85 rpm recovery",
    ellipticalRhythmKo: "빠른 구간도 리듬은 부드럽게 유지",
    ellipticalRhythmEn: "keep the rhythm smooth even on hard blocks",
    resistanceKo: "중간 저항 (과저항 금지)",
    resistanceEn: "medium resistance (no heavy resistance)",
  },
  race: {
    key: "race",
    labelKo: "레이스",
    labelEn: "Race",
    rpe: "RPE 2~3",
    rpeKo: "RPE 2~3 · 회복 페달링(선택)",
    rpeEn: "RPE 2–3 · recovery spin (optional)",
    bikeCadenceKo: "약 80~85 rpm",
    bikeCadenceEn: "about 80–85 rpm",
    ellipticalRhythmKo: "부드러운 리듬 유지",
    ellipticalRhythmEn: "smooth, steady rhythm",
    resistanceKo: "최저 저항",
    resistanceEn: "lowest resistance",
  },
};

/* ------------------------------------------------------------------ */
/*  세션 생성                                                            */
/* ------------------------------------------------------------------ */

function buildTargetHrText(profile: IntensityProfile, hrText: string | null | undefined, locale?: string | null): string {
  const en = isEn(locale);
  const range = parseRunningHrRange(hrText);
  if (range) {
    const low = Math.max(85, range.low - 15);
    const high = Math.max(low + 5, range.high - 10);
    if (en) {
      return `Target HR ${low}–${high} bpm (10–15 bpm lower than running target ${range.low}–${range.high} bpm)`;
    }
    return `목표 심박 ${low}~${high}bpm (러닝 기준 ${range.low}~${range.high}bpm보다 10~15bpm 낮게)`;
  }
  return en
    ? `${profile.rpeEn} · target HR 10–15 bpm lower than running`
    : `${profile.rpeKo} · 목표 심박은 러닝 기준보다 10~15bpm 낮게`;
}

function buildStructure(
  machine: CrossTrainingMachine,
  kind: PlannerDayKind,
  durationMin: number,
  profile: IntensityProfile,
  locale?: string | null,
): string[] {
  const en = isEn(locale);
  const isBike = machine === "indoor_bike";
  const machineWord = isBike ? (en ? "bike" : "실내 자전거") : en ? "elliptical" : "일립티컬";
  const cadence = isBike ? (en ? profile.bikeCadenceEn : profile.bikeCadenceKo) : en ? profile.ellipticalRhythmEn : profile.ellipticalRhythmKo;
  const resistance = en ? profile.resistanceEn : profile.resistanceKo;

  if (kind === "race" || durationMin <= 20) {
    return en
      ? [
          `Race day — hold the run. Optional ${durationMin}-min easy ${machineWord} at RPE 2–3`,
          `${cadence} · ${resistance}`,
          "Only if completely pain-free; otherwise rest",
        ]
      : [
          `레이스 당일 — 러닝 출전은 보류하고 ${durationMin}분 가볍게 ${machineWord}(선택)`,
          `${cadence} · ${resistance}`,
          "통증이 전혀 없을 때만 — 아니면 휴식",
        ];
  }

  const warm = kind === "recovery" ? 3 : 10;
  const cool = kind === "recovery" ? 3 : Math.max(5, Math.min(10, Math.round(durationMin * 0.15)));
  const main = Math.max(8, durationMin - warm - cool);

  if (kind === "interval" || kind === "speed") {
    const work = Math.min(12, Math.max(8, durationMin - warm - cool));
    const reps = Math.max(3, Math.min(8, Math.round(work / 4)));
    return en
      ? [
          `Warm-up ${warm} min · easy ${machineWord}, ${cadence}`,
          `Main ${reps} × 2 min hard (RPE 7–8, ${cadence}) + 2 min easy recovery between`,
          `Cool-down ${cool} min easy, then 2 min walking / stretching`,
        ]
      : [
          `워밍업 ${warm}분 — 가벼운 ${machineWord}, ${cadence}`,
          `본운동 ${reps}회 × 2분 힘들게 (RPE 7~8, ${cadence}) + 사이 2분 가볍게 회복`,
          `마무리 ${cool}분 — 저항 낮춰 천천히, 마지막 2분은 스트레칭`,
        ];
  }

  if (kind === "tempo" || kind === "threshold") {
    const blocks = main >= 30 ? 2 : 1;
    const blockMin = Math.max(8, Math.round(main / blocks / 5) * 5);
    if (blocks === 2) {
      return en
        ? [
            `Warm-up ${warm} min · easy ${machineWord}, ${cadence}`,
            `Main 2 × ${blockMin} min at RPE 6–7 (${cadence}, ${resistance}) + 3 min easy between`,
            `Cool-down ${cool} min easy`,
          ]
        : [
            `워밍업 ${warm}분 — 가벼운 ${machineWord}, ${cadence}`,
            `본운동 2회 × ${blockMin}분 (RPE 6~7 · ${cadence} · ${resistance}) + 사이 3분 가볍게`,
            `마무리 ${cool}분 — 저항 낮춰 천천히`,
          ];
    }
    return en
      ? [
          `Warm-up ${warm} min · easy ${machineWord}, ${cadence}`,
          `Main ${blockMin} min at RPE 6–7 (${cadence}, ${resistance})`,
          `Cool-down ${cool} min easy`,
        ]
      : [
          `워밍업 ${warm}분 — 가벼운 ${machineWord}, ${cadence}`,
          `본운동 ${blockMin}분 — RPE 6~7 · ${cadence} · ${resistance}`,
          `마무리 ${cool}분 — 저항 낮춰 천천히`,
        ];
  }

  if (kind === "hills") {
    return en
      ? [
          `Warm-up ${warm} min · easy ${machineWord}, ${cadence}`,
          `Main 3 × 3 min with slightly higher resistance (RPE 5–6, ${cadence}) + 2 min easy between`,
          `Cool-down ${cool} min easy`,
        ]
      : [
          `워밍업 ${warm}분 — 가벼운 ${machineWord}, ${cadence}`,
          `본운동 3회 × 3분 — 저항을 약간 올려 RPE 5~6 (${cadence}) + 사이 2분 가볍게`,
          `마무리 ${cool}분 — 저항 낮춰 천천히`,
        ];
  }

  // recovery / easy / long
  if (kind === "long") {
    return en
      ? [
          `Warm-up ${warm} min · easy ${machineWord}, ${cadence}`,
          `Main ${main} min steady at RPE 3–5 (${cadence}, ${resistance}) — sip water / electrolytes`,
          `Cool-down ${cool} min easy`,
        ]
      : [
          `워밍업 ${warm}분 — 가벼운 ${machineWord}, ${cadence}`,
          `본운동 ${main}분 — RPE 3~5 · ${cadence} · ${resistance} (수분·전해질 챙기기)`,
          `마무리 ${cool}분 — 저항 낮춰 천천히`,
        ];
  }
  if (kind === "recovery") {
    return en
      ? [
          `${durationMin} min easy ${machineWord} — ${cadence}, ${resistance}`,
          "Keep breathing comfortable; stop immediately if pain increases",
        ]
      : [
          `${durationMin}분 내내 가볍게 — ${machineWord}, ${cadence}, ${resistance}`,
          "호흡이 편한 정도로 유지 — 통증이 커지면 즉시 중단",
        ];
  }
  return en
    ? [
        `Warm-up ${warm} min · easy ${machineWord}, ${cadence}`,
        `Main ${main} min at RPE 3–4 (${cadence}, ${resistance}) — able to talk`,
        `Cool-down ${cool} min easy`,
      ]
    : [
        `워밍업 ${warm}분 — 가벼운 ${machineWord}, ${cadence}`,
        `본운동 ${main}분 — RPE 3~4 · ${cadence} · ${resistance} (대화 가능한 정도)`,
        `마무리 ${cool}분 — 저항 낮춰 천천히`,
      ];
}

const MACHINE_META: Record<
  CrossTrainingMachine,
  { ko: string; en: string; hintKo: string; hintEn: string; cautionKo: string; cautionEn: string }
> = {
  indoor_bike: {
    ko: "실내 자전거",
    en: "Indoor bike",
    hintKo: "앉아서 타는 실내 자전거 — 체중 부하 최소",
    hintEn: "Seated indoor bike — minimal weight-bearing load",
    cautionKo:
      "안장은 페달이 가장 낮을 때 무릎이 살짝 굽는 높이로 맞추세요. 페달은 발바닥 중앙으로 밟고 앞꿈치에 힘을 과하게 주지 마세요. 저항을 무겁게 올리면 허벅지·종아리가 먼저 지치니 적당한 저항 + 85~95rpm을 유지하세요.",
    cautionEn:
      "Set the saddle so the knee stays slightly bent at the bottom of the stroke. Push with the mid-foot, not the toes. Avoid heavy resistance — keep moderate resistance and 85–95 rpm so the legs do not fatigue first.",
  },
  elliptical: {
    ko: "일립티컬",
    en: "Elliptical",
    hintKo: "서서 타는 크로스 트레이너 — 러닝과 비슷한 전신·보폭 감각",
    hintEn: "Standing cross-trainer — full-body stride feel similar to running",
    cautionKo:
      "서서 타는 기구라 체중 부하가 있어요. 손잡이에 기대거나 몸을 흔들지 말고 부드러운 리듬을 유지하세요. 종아리·아킬레스·발바닥 통증이 생기면 즉시 중단하고 실내 자전거로 전환하세요. 페달은 발바닥 중앙으로 디디고 앞꿈치에 힘을 싣지 마세요.",
    cautionEn:
      "This is weight-bearing. Do not lean on the handles or swing the body; keep a smooth rhythm. If calf, Achilles or plantar pain appears, stop immediately and switch to the indoor bike. Keep weight through the mid-foot, not the toes.",
  },
};

function buildAreaSafetyNotes(area: CrossTrainingPainArea, locale?: string | null): string[] {
  const en = isEn(locale);
  if (area === "stress_fracture") {
    return en
      ? [
          "⚠️ Suspected stress fracture — stop running immediately and see an orthopaedic or rehabilitation medicine specialist.",
          "Until cleared by a doctor, hold the elliptical (weight-bearing) and prioritise pain-free indoor bike or rest.",
          "If pressing the bone or hopping hurts, imaging (bone scan / MRI) may be needed.",
        ]
      : [
          "⚠️ 피로골절(의심) — 즉시 러닝을 중단하고 정형외과·재활의학과 전문의 진료를 받으세요.",
          "전문의 확인 전에는 일립티컬(서서 타는 체중 부하 기구)은 보류하고, 통증 없는 범위의 실내 자전거 또는 휴식을 우선하세요.",
          "통증 부위를 누르거나 한 발로 뛸 때 아프면 골 스캔·MRI 등 정밀 검사가 필요할 수 있어요.",
        ];
  }
  if (area === "achilles") {
    return en
      ? [
          "Achilles — if pain increases, stop immediately and switch from the elliptical to the indoor bike.",
          "Do not load the forefoot or push off the toes; keep the pedal under the mid-foot.",
        ]
      : [
          "아킬레스 — 통증이 생기면 즉시 중단하고 일립티컬 대신 실내 자전거로 전환하세요.",
          "페달은 발바닥 중앙으로 밟고 앞꿈치로 미는 느낌을 피하세요.",
        ];
  }
  if (area === "plantar") {
    return en
      ? [
          "Plantar fascia — if pain appears, stop immediately and switch from the elliptical to the indoor bike.",
          "Push with the mid-foot, not the toes; if the first steps in the morning hurt badly, postpone the session.",
        ]
      : [
          "발바닥·족저근막 — 통증이 생기면 즉시 중단하고 일립티컬 대신 실내 자전거로 전환하세요.",
          "페달은 발바닥 중앙으로 밟고 앞꿈치에 힘을 싣지 마세요. 아침 첫발이 아프면 운동을 미루세요.",
        ];
  }
  return en
    ? [
        "Calf — if pain appears, stop immediately and switch from the elliptical to the indoor bike.",
        "Push with the mid-foot and avoid pushing off the toes or forefoot.",
      ]
    : [
        "종아리 — 통증이 생기면 즉시 중단하고 일립티컬 대신 실내 자전거로 전환하세요.",
        "페달은 발바닥 중앙으로 밟고 앞꿈치·발끝으로 미는 느낌을 피하세요.",
      ];
}

/** 러닝 세션 1일 → 저충격 대체운동 세션(기구 2종 가이드)으로 변환. 휴식일은 null */
export function buildCrossTrainingSession(
  day: PlannerDay,
  area: CrossTrainingPainArea,
  opts?: LocaleOpt,
): CrossTrainingSession | null {
  if (!day || day.kind === "rest") return null;
  const locale = opts?.locale ?? "ko";
  const en = isEn(locale);
  const profile = PROFILES[day.kind] ?? PROFILES.easy;
  const originalDuration = estimateRunDurationMin(day);
  const durationMin = crossTrainDurationMin(day, originalDuration);
  const isRaceDay = Boolean(day.isRace || day.kind === "race");
  const medicalReferral = area === "stress_fracture";
  const stopRunning = true;
  const areaLabel = crossTrainingAreaLabel(area, locale);

  const machines: CrossTrainingMachineGuide[] = CROSS_TRAINING_MACHINES.map((machine) => {
    const meta = MACHINE_META[machine];
    const blocked = medicalReferral && machine === "elliptical";
    return {
      machine,
      machineLabel: en ? meta.en : meta.ko,
      machineHint: en ? meta.hintEn : meta.hintKo,
      available: !blocked,
      holdReason: blocked
        ? en
          ? "Suspected stress fracture — hold the standing elliptical until a specialist clears you."
          : "피로골절(의심) — 서서 체중이 실리는 일립티컬은 보류하고 전문의 확인 후에 시작하세요."
        : null,
      durationMin,
      cadenceText: machine === "indoor_bike"
        ? en
          ? profile.bikeCadenceEn
          : profile.bikeCadenceKo
        : en
          ? profile.ellipticalRhythmEn
          : profile.ellipticalRhythmKo,
      resistanceText: en ? profile.resistanceEn : profile.resistanceKo,
      rpeText: en ? profile.rpeEn : profile.rpeKo,
      targetHrText: buildTargetHrText(profile, day.hrText, locale),
      structure: buildStructure(machine, day.kind, durationMin, profile, locale),
      machineCaution: en ? meta.cautionEn : meta.cautionKo,
    };
  });

  const safetyNotes = [
    ...buildAreaSafetyNotes(area, locale),
    ...(en
      ? [
          "At the same effort, heart rate and breathlessness are normally 10–15 bpm lower than running — this is expected.",
          "Do not raise resistance to match your running breathlessness; match time and cadence instead.",
          "If pain lasts more than 24 hours after a session, switch the next session to rest.",
        ]
      : [
          "같은 운동 강도에서도 러닝보다 심박수·숨참이 보통 10~15bpm 낮게 나오는 게 정상이에요.",
          "러닝만큼 숨차게 하려고 저항을 무겁게 올리지 말고, 시간과 회전수(리듬)로 맞추세요.",
          "운동 후 통증이 24시간 이상 남으면 다음 세션은 휴식으로 바꾸세요.",
        ]),
  ];

  const summary = en
    ? `${en ? "Indoor bike or elliptical" : "실내 자전거 또는 일립티컬"} ${durationMin} min · target HR 10–15 bpm below running`
    : `실내 자전거 또는 일립티컬 ${durationMin}분 · 목표 심박은 러닝보다 10~15bpm 낮게`;

  return {
    date: day.date,
    area,
    areaLabel,
    originalKind: day.kind,
    originalKindLabel: day.kindLabel,
    originalTitle: day.title,
    originalDistanceKm: Number(day.distanceKm) || 0,
    originalDurationMin: originalDuration,
    originalHrText: day.hrText ?? null,
    intensityLabel: en ? profile.labelEn : profile.labelKo,
    isRaceDay,
    stopRunning,
    medicalReferral,
    machines,
    summary,
    commonCaution: en ? CROSS_TRAINING_COMMON_CAUTION_EN : CROSS_TRAINING_COMMON_CAUTION_KO,
    safetyNotes,
  };
}

/** 보이는 일정 전체에서 날짜별 대체운동 세션을 만든다(통증 기록이 없는 날은 없음) */
export function buildCrossTrainingMap(
  days: PlannerDay[],
  records: DailyConditionsByDate | null | undefined,
  opts?: LocaleOpt,
): Map<string, CrossTrainingSession> {
  const map = new Map<string, CrossTrainingSession>();
  const normalized = normalizeDailyConditionsByDate(records);
  for (const day of days ?? []) {
    if (!day || day.kind === "rest") continue;
    const area = resolvePainAreaForDate(normalized, day.date);
    if (!area) continue;
    const session = buildCrossTrainingSession(day, area, opts);
    if (session) map.set(day.date, session);
  }
  return map;
}
