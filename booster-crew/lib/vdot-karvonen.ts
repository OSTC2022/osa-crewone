import {
  RACE_DISTANCES,
  formatRaceTime,
  oxygenCost,
  paceSecPerKmFromVelocity,
  raceSecondsForVdot,
  type RaceDistanceKey,
} from "@/lib/vdot";

/**
 * 최근 가민 기록 기반 「카르보넨(%HRR) VDOT 추정」 — 순수 함수 (서버·클라이언트 공용)
 *
 *  · Swain et al.(1994): %HRR ≈ %VO2R (심박여유량 ≈ 산소섭취량 여유량)
 *      %HRR  = (평균심박 − 안정시심박) / (최대심박 − 안정시심박)
 *      VO2R  = VO2 − VO2rest (VO2rest = 3.5 ml/kg/min, 1 MET)
 *  · Daniels–Gilbert 산소요구량식: VO2(v) = −4.6 + 0.182258·v + 0.000104·v²  (v: m/min)
 *      → 그 러닝이 요구한 VO2(v) 를 %HRR(%VO2R) 로 나눠 그 러너의 VO2max(=VDOT 추정치)를 역산
 *      VO2max ≈ 3.5 + (VO2(v) − 3.5) / %HRR
 *  · 과장·뻥튀기 방지 장치
 *      ① %HRR 60% 미만(회복·이지런)은 역산에 쓰지 않는다(가중치 0) — 저심박에서 1/%HRR 이 폭발하는 것을 차단
 *      ② %HRR 95% 초과(전력 질주·스프린트 구간)도 제외
 *      ③ 2km 미만 기록 제외, 3km 미만은 가중치 ×0.25
 *      ④ 트레드밀은 공기저항 없음(통상 1~2% 이점) 보정으로 산소비용 ×0.98 (추정치를 낮추는 방향 = 보수적)
 *      ⑤ 야외 고도 보정(GAP) — 순상승(gain − loss) 기준, +6% / −3% 상한, 왕복 코스는 사실상 0%
 *      ⑥ 인터벌·파틀렉(랩 페이스 CV > 10%)은 랩별 역산 대신 러닝 전체 평균으로 안전하게 계산
 *      ⑦ 상·하위 20% 트림 가중평균(가중치 = 최신성 반감기 30일 × 구간 길이 × 짧은 거리 페널티)
 *      ⑧ 하프·풀은 주간 볼륨·최장거리(LSD)·에어로빅 디커플링으로 지구력 보정(%)
 *      ⑨ 케이던스·보폭은 러닝 이코노미 "효율 지표"로 투명 표시 + 보행/비정상 데이터 거르기 용도.
 *        근거 없는 가산점(VDOT 뻥튀기)은 하지 않는다.
 *      ⑩ 가민 VO₂ Max 와 크게 어긋나면 신뢰도만 낮춘다(값을 억지로 맞추지 않는다).
 *
 *  ※ 결과는 모두 "생리학 추정치(참고용)" 이며 개인별 심폐 지구력 검사가 아니다.
 */

export const VO2_REST = 3.5;
/** 추정에 쓰는 가민 기록 기간(오늘 포함 최근 90일) */
export const KARVONEN_WINDOW_DAYS = 90;
/** %HRR 유효 구간 — 이 밖은 역산에 쓰지 않는다 */
export const KARVONEN_HRR_MIN = 0.6;
export const KARVONEN_HRR_MAX = 0.95;
/** 이보다 짧은 기록은 제외 */
export const KARVONEN_MIN_RUN_KM = 2;
/** 3km 미만은 노이즈 위험 → 가중치 이만큼만 */
export const KARVONEN_SHORT_RUN_KM = 3;
export const KARVONEN_SHORT_RUN_WEIGHT = 0.25;
/** 트레드밀 공기저항 부재 보정(산소비용 ×) */
export const KARVONEN_TREADMILL_COST_FACTOR = 0.98;
/** 고도 보정: ACSM 수평 0.2 · 수직 0.9 ml/kg/m → 순경사 1% 당 +4.5% 산소비용 */
export const KARVONEN_GAP_COEF = 4.5;
export const KARVONEN_GAP_MIN = 0.97;
export const KARVONEN_GAP_MAX = 1.06;
/** 최신성 가중치 반감기(일) */
export const KARVONEN_RECENCY_HALF_LIFE_DAYS = 30;
/** 등속 러닝 판정 — 랩 페이스 변동계수 상한 */
export const KARVONEN_STEADY_PACE_CV_MAX = 0.1;
/** 랩을 구간으로 쓸 최소 크기 */
export const KARVONEN_LAP_MIN_KM = 0.4;
export const KARVONEN_LAP_MIN_SEC = 120;
/** 랩 거리 합이 러닝 거리의 이 비율 이상이어야 랩을 쓴다 */
export const KARVONEN_LAP_COVERAGE_MIN = 0.7;
/** 달리기로 볼 최소 속도 (m/min) — 그보다 느리면 보행 */
export const KARVONEN_MIN_SPEED_MPM = 120;
/** 케이던스·보폭 신뢰 범위 (보폭 = 속도/케이던스, m/step) */
export const KARVONEN_CADENCE_MIN = 130;
export const KARVONEN_CADENCE_MAX = 230;
export const KARVONEN_STRIDE_MIN_M = 0.7;
export const KARVONEN_STRIDE_MAX_M = 1.8;
/** 기본 안정시 심박 추정값 (성인 일반값 — 입력 전까지 사용) */
export const KARVONEN_DEFAULT_HR_REST = 60;
/** 기본 최대심박 (나이·가민 관측값도 없을 때) */
export const KARVONEN_FALLBACK_HR_MAX = 175;
/** 관측 최고 심박 스파이크 판정: 러닝 평균 대비 이만큼 넘게 튀면 센서 오류로 보고 버린다 */
export const KARVONEN_HR_SPIKE_GAP = 40;
/** 디커플링(Pa:HR) 주의 기준(%) */
export const KARVONEN_DECOUPLING_THRESHOLD_PCT = 8;

/** 하프·풀 지구력 보정 목표 — 충분할 때 기준 */
export const KARVONEN_ENDURANCE_TARGETS: Record<
  RaceDistanceKey,
  { weeklyKm: number; longestKm: number; maxPenalty: number } | null
> = {
  "5k": null,
  "10k": { weeklyKm: 25, longestKm: 10, maxPenalty: 0.015 },
  half: { weeklyKm: 45, longestKm: 18, maxPenalty: 0.05 },
  full: { weeklyKm: 60, longestKm: 28, maxPenalty: 0.09 },
};

export type KarvonenHrMaxSource = "user" | "garmin_observed" | "age_estimate" | "default";
export type KarvonenHrRestSource = "user" | "garmin_wellness" | "default";

export type KarvonenRunLap = {
  distanceKm: number;
  durationSec: number;
  avgHr: number | null;
  maxHr?: number | null;
};

/** 예상 완주 기록 추정에 쓰는 경량 러닝 기록 1건 */
export type KarvonenRun = {
  id: string;
  /** 활동 날짜 키 (YYYY-MM-DD, KST) */
  dateKey: string;
  distanceKm: number;
  durationSec: number;
  avgHr: number | null;
  maxHr: number | null;
  /** 평균 케이던스 (spm) */
  cadenceSpm: number | null;
  /** 야외 오르막 상승 누적 (m) */
  elevationGainM: number | null;
  /** 야외 내리막 하강 누적 (m) */
  elevationLossM: number | null;
  isTreadmill: boolean;
  laps: KarvonenRunLap[];
};

export type KarvonenRunNote = {
  id: string;
  dateKey: string;
  distanceKm: number;
  durationSec: number;
  avgHr: number | null;
  maxHr: number | null;
  cadenceSpm: number | null;
  strideM: number | null;
  isTreadmill: boolean;
  daysAgo: number;
  method: "lap" | "run" | "none";
  paceCvPct: number | null;
  decouplingPct: number | null;
  gapPct: number;
  segmentsUsed: number;
  status: "used" | "excluded";
  /** 제외 사유(짧은 한국어) — 사용된 기록이면 null */
  reason: string | null;
};

export type KarvonenSegmentUsed = {
  dateKey: string;
  method: "lap" | "run";
  km: number;
  sec: number;
  hr: number;
  /** %HRR (0~100) */
  hrrPct: number;
  speedMPerMin: number;
  /** 보정 후 산소비용 (ml/kg/min) */
  vo2Run: number;
  /** 구간이 시사하는 VO2max = VDOT 추정치 */
  vo2max: number;
  weight: number;
  isTreadmill: boolean;
  gapPct: number;
};

export type KarvonenPrediction = {
  key: RaceDistanceKey;
  label: string;
  seconds: number;
  paceSecPerKm: number;
  /** 지구력 보정 (%) — 0 이면 보정 없음 */
  penaltyPct: number;
  rangeLowSec: number;
  rangeHighSec: number;
  rangeLow: string;
  rangeHigh: string;
  time: string;
};

export type KarvonenConfidence = "high" | "medium" | "low";

export type KarvonenEstimate = {
  vdot: number;
  vdotLabel: string;
  confidence: KarvonenConfidence;
  confidenceLabel: string;
  confidenceScore: number;
  usedRuns: number;
  usedSegments: number;
  windowRuns: number;
  hrMax: number;
  hrMaxSource: KarvonenHrMaxSource;
  hrRest: number;
  hrRestSource: KarvonenHrRestSource;
  /** 가중 평균심박 (bpm) — 유효 구간 */
  avgHr: number | null;
  /** 가중 평균 %HRR */
  avgHrrPct: number | null;
  cadenceSpm: number | null;
  strideM: number | null;
  /** 유효 구간 중 트레드밀 비율 (%) */
  treadmillPct: number;
  /** 가중 평균 고도 보정 (%) */
  gapPct: number;
  decouplingPct: number | null;
  weeklyKm: number | null;
  longestKm: number | null;
  dataSpanDays: number;
  /** 거리별 지구력 보정 (%) */
  penalties: Record<RaceDistanceKey, number>;
  garminVo2Max: number | null;
  garminDiffPct: number | null;
  garminCheck: "ok" | "mismatch" | "none";
  /** 구간 추정치 분산 (가중 표준편차 / 평균, %) */
  dispersionPct: number;
  trimmedCount: number;
  predictions: KarvonenPrediction[];
  runs: KarvonenRunNote[];
  segments: KarvonenSegmentUsed[];
  basisLine: string;
  detailLine: string;
  adjustLine: string;
};

export function clampValue(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/** Tanaka et al.(2001) 나이 기반 최대심박 추정: 208 − 0.7 × 나이 */
export function tanakaHrMax(ageYears: number | null | undefined): number | null {
  if (ageYears == null || !Number.isFinite(ageYears) || ageYears < 10 || ageYears > 100) return null;
  return Math.round(208 - 0.7 * ageYears);
}

/**
 * 가민 기록에서 "관측 최고 심박"을 구한다.
 *  · 러닝 평균심박보다 40 bpm 넘게 튀는 값은 광학 센서 스파이크로 보고 버린다(예: 평균 142 · 최대 208).
 *  · 남은 값이 없으면 null.
 */
export function resolveObservedHrMax(
  runs: Array<{ avgHr?: number | null; maxHr?: number | null }>,
): number | null {
  let best: number | null = null;
  for (const run of runs) {
    const avg = Number(run.avgHr);
    const max = Number(run.maxHr);
    if (!Number.isFinite(avg) || !Number.isFinite(max)) continue;
    if (avg <= 0 || max <= 0 || max > 230) continue;
    if (max - avg > KARVONEN_HR_SPIKE_GAP) continue;
    if (best == null || max > best) best = max;
  }
  return best;
}

/** 카르보넨 %HRR (0~1). 최대심박 > 안정시심박 이고 심박이 유효할 때만. */
export function karvonenHrrFraction(
  avgHr: number | null | undefined,
  hrMax: number,
  hrRest: number,
): number | null {
  const hr = Number(avgHr);
  if (!Number.isFinite(hr) || hr <= 0) return null;
  if (!Number.isFinite(hrMax) || !Number.isFinite(hrRest)) return null;
  if (hrMax <= hrRest + 20) return null;
  if (hr >= hrMax) return null;
  return (hr - hrRest) / (hrMax - hrRest);
}

/**
 * 야외 고도 보정(GAP) 계수.
 *  · 순상승 = gain − loss (loss 가 없으면 gain 의 절반이 돌아온다고 보수적으로 가정)
 *  · ACSM: 수평 0.2 ml/kg/m · 수직 0.9 ml/kg/m → 순경사 1% 당 산소비용 +4.5%
 *  · 상한 +6% / 하한 −3% 로 과보정을 막는다. 왕복 코스(gain≈loss)는 사실상 1.0.
 */
export function elevationAdjustFactor(input: {
  elevationGainM: number | null | undefined;
  elevationLossM: number | null | undefined;
  distanceKm: number;
  isTreadmill: boolean;
}): number {
  if (input.isTreadmill) return 1;
  const gain = Number(input.elevationGainM);
  if (!Number.isFinite(gain) || gain <= 0) return 1;
  const km = Number(input.distanceKm);
  if (!Number.isFinite(km) || km <= 0) return 1;
  const lossRaw = Number(input.elevationLossM);
  const loss = Number.isFinite(input.elevationLossM) && input.elevationLossM != null ? Math.max(0, lossRaw) : gain * 0.5;
  const netMeters = gain - loss;
  const grade = netMeters / (km * 1000);
  return clampValue(1 + KARVONEN_GAP_COEF * grade, KARVONEN_GAP_MIN, KARVONEN_GAP_MAX);
}

/** 구간 하나(또는 러닝 전체)가 시사하는 VO2max 추정치 */
export function vo2MaxFromSegment(input: {
  speedMPerMin: number;
  hrrFraction: number;
  isTreadmill: boolean;
  gapFactor: number;
}): number {
  const base = oxygenCost(input.speedMPerMin);
  const adjusted = base * (input.isTreadmill ? KARVONEN_TREADMILL_COST_FACTOR : 1) * input.gapFactor;
  return VO2_REST + (adjusted - VO2_REST) / input.hrrFraction;
}

/** 랩 페이스 변동계수 (초/km 기준, 모표준편차/평균). 랩이 2개 미만이면 null */
export function lapPaceCv(laps: KarvonenRunLap[]): number | null {
  const paces: number[] = [];
  for (const lap of laps) {
    if (!lap || !Number.isFinite(lap.distanceKm) || lap.distanceKm <= 0.2) continue;
    if (!Number.isFinite(lap.durationSec) || lap.durationSec <= 0) continue;
    paces.push(lap.durationSec / lap.distanceKm);
  }
  if (paces.length < 2) return null;
  const mean = paces.reduce((s, v) => s + v, 0) / paces.length;
  if (mean <= 0) return null;
  const variance = paces.reduce((s, v) => s + (v - mean) * (v - mean), 0) / paces.length;
  return Math.sqrt(variance) / mean;
}

/**
 * 에어로빅 디커플링(Pa:HR) — 전반 대비 후반의 (속도 / %HRR) 효율 저하율(%).
 *  · 양수 = 후반에 같은 강도에서 속도가 떨어짐(또는 같은 속도에서 심박이 더 오름) → 지구력 주의
 *  · 같은 조건이면 0%.
 */
export function computeDecouplingPct(
  laps: KarvonenRunLap[],
  hrMax: number,
  hrRest: number,
): number | null {
  const valid = laps.filter(
    (l) =>
      l &&
      Number.isFinite(l.distanceKm) &&
      l.distanceKm > 0.2 &&
      Number.isFinite(l.durationSec) &&
      l.durationSec > 0 &&
      l.avgHr != null &&
      Number.isFinite(Number(l.avgHr)),
  );
  if (valid.length < 4) return null;
  const totalKm = valid.reduce((s, l) => s + l.distanceKm, 0);
  if (totalKm <= 0) return null;
  const half = totalKm / 2;
  const first: KarvonenRunLap[] = [];
  const second: KarvonenRunLap[] = [];
  let acc = 0;
  for (const lap of valid) {
    if (acc + lap.distanceKm / 2 <= half) first.push(lap);
    else second.push(lap);
    acc += lap.distanceKm;
  }
  if (first.length === 0 || second.length === 0) return null;
  const eff = (ls: KarvonenRunLap[]): number | null => {
    const km = ls.reduce((s, l) => s + l.distanceKm, 0);
    const sec = ls.reduce((s, l) => s + l.durationSec, 0);
    if (km <= 0 || sec <= 0) return null;
    const hr = ls.reduce((s, l) => s + Number(l.avgHr) * l.distanceKm, 0) / km;
    const hrr = (hr - hrRest) / (hrMax - hrRest);
    if (!Number.isFinite(hrr) || hrr <= 0) return null;
    const speed = (km * 1000) / (sec / 60);
    return speed / hrr;
  };
  const e1 = eff(first);
  const e2 = eff(second);
  if (e1 == null || e2 == null || e1 <= 0) return null;
  return ((e1 - e2) / e1) * 100;
}

/** 가중 중앙값 */
export function weightedMedian(pairs: Array<[number, number]>): number | null {
  if (pairs.length === 0) return null;
  const sorted = [...pairs].sort((a, b) => a[0] - b[0]);
  const total = sorted.reduce((s, [, w]) => s + w, 0);
  if (total <= 0) return sorted[sorted.length - 1][0];
  let acc = 0;
  for (const [value, weight] of sorted) {
    acc += weight;
    if (acc >= total / 2) return value;
  }
  return sorted[sorted.length - 1][0];
}

/**
 * 트림 가중평균 — 상·하위 꼬리를 잘라 이상치 1건에 휘둘리지 않게 한다.
 *  · n ≥ 5 이면 양쪽에서 max(1, floor(n × trimFraction)) 개씩 제거
 */
export function trimmedWeightedMean(
  pairs: Array<[number, number]>,
  trimFraction = 0.2,
): { value: number | null; trimmed: number } {
  if (pairs.length === 0) return { value: null, trimmed: 0 };
  const sorted = [...pairs].sort((a, b) => a[0] - b[0]);
  const n = sorted.length;
  const cut = n >= 5 ? Math.max(1, Math.floor(n * trimFraction)) : 0;
  const kept = n - 2 * cut > 0 ? sorted.slice(cut, n - cut) : sorted;
  const totalW = kept.reduce((s, [, w]) => s + w, 0);
  if (totalW <= 0) return { value: null, trimmed: 0 };
  const value = kept.reduce((s, [v, w]) => s + v * w, 0) / totalW;
  return { value, trimmed: cut };
}

/** 가중 표준편차(%) — 구간 추정치 분산 */
export function weightedDispersionPct(pairs: Array<[number, number]>, mean: number): number {
  if (pairs.length === 0 || !Number.isFinite(mean) || mean <= 0) return 0;
  const totalW = pairs.reduce((s, [, w]) => s + w, 0);
  if (totalW <= 0) return 0;
  const variance = pairs.reduce((s, [v, w]) => s + w * (v - mean) * (v - mean), 0) / totalW;
  return (Math.sqrt(variance) / mean) * 100;
}

function dayEpoch(dateKey: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const t = Date.parse(`${dateKey}T00:00:00Z`);
  return Number.isFinite(t) ? Math.floor(t / 86400000) : null;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatSignedPct(value: number): string {
  const rounded = round1(value);
  if (Math.abs(rounded) < 0.05) return "0%";
  return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded)}%`;
}

export function hrMaxSourceLabel(source: KarvonenHrMaxSource, ageYears?: number | null): string {
  if (source === "user") return "내 설정값";
  if (source === "garmin_observed") return "가민 실측 최고";
  if (source === "age_estimate") return ageYears != null ? `나이 ${ageYears}세 추정` : "나이 추정";
  return "기본값";
}

export function hrRestSourceLabel(source: KarvonenHrRestSource): string {
  if (source === "user") return "입력값";
  if (source === "garmin_wellness") return "가민 안정시 심박";
  return "기본 추정";
}

export const KARVONEN_CONFIDENCE_LABEL: Record<KarvonenConfidence, string> = {
  high: "신뢰도 높음",
  medium: "신뢰도 보통",
  low: "신뢰도 낮음 (참고치)",
};

export function confidenceFromScore(score: number): KarvonenConfidence {
  if (score >= 70) return "high";
  if (score >= 45) return "medium";
  return "low";
}

/**
 * 최근 가민 러닝(90일) + 최대·안정시 심박 → 카르보넨(%HRR) 기반 VDOT·예상 완주 기록 추정.
 * 유효 구간이 하나도 없으면 null (호출부에서 기존 최고 기록 기준 VDOT 로 폴백).
 */
export function computeKarvonenVdotEstimate(input: {
  runs: KarvonenRun[];
  /** 기준일 KST 날짜 키 (YYYY-MM-DD) */
  today: string;
  hrMax: number;
  hrMaxSource: KarvonenHrMaxSource;
  hrRest: number;
  hrRestSource: KarvonenHrRestSource;
  garminVo2Max?: number | null;
  /** 최대심박 나이 추정 라벨용 (선택) */
  ageYears?: number | null;
}): KarvonenEstimate | null {
  const todayEpoch = dayEpoch(input.today);
  if (todayEpoch == null) return null;
  const hrMax = Number(input.hrMax);
  const hrRest = Number(input.hrRest);
  if (!Number.isFinite(hrMax) || !Number.isFinite(hrRest) || hrMax <= hrRest + 20) return null;

  const windowRuns: Array<{ run: KarvonenRun; daysAgo: number }> = [];
  for (const run of input.runs ?? []) {
    const epoch = dayEpoch(String(run.dateKey ?? "").slice(0, 10));
    if (epoch == null) continue;
    const daysAgo = todayEpoch - epoch;
    if (daysAgo < 0 || daysAgo > KARVONEN_WINDOW_DAYS - 1) continue;
    windowRuns.push({ run, daysAgo });
  }

  const notes: KarvonenRunNote[] = [];
  const segments: KarvonenSegmentUsed[] = [];
  const pairs: Array<[number, number]> = [];
  const decouplings: number[] = [];

  for (const { run, daysAgo } of windowRuns) {
    const km = Number(run.distanceKm);
    const sec = Number(run.durationSec);
    const baseNote: KarvonenRunNote = {
      id: run.id,
      dateKey: run.dateKey,
      distanceKm: km,
      durationSec: sec,
      avgHr: run.avgHr ?? null,
      maxHr: run.maxHr ?? null,
      cadenceSpm: run.cadenceSpm ?? null,
      strideM: null,
      isTreadmill: Boolean(run.isTreadmill),
      daysAgo,
      method: "none",
      paceCvPct: null,
      decouplingPct: null,
      gapPct: 0,
      segmentsUsed: 0,
      status: "excluded",
      reason: null,
    };
    if (!Number.isFinite(km) || km <= 0 || !Number.isFinite(sec) || sec <= 0) {
      notes.push({ ...baseNote, reason: "기록 형식 오류" });
      continue;
    }

    const speedMps = (km * 1000) / sec;
    const strideM = run.cadenceSpm && run.cadenceSpm > 0 ? (speedMps * 60) / run.cadenceSpm : null;
    baseNote.strideM = strideM != null ? Math.round(strideM * 100) / 100 : null;

    if (run.avgHr == null || !Number.isFinite(Number(run.avgHr)) || Number(run.avgHr) <= 0) {
      notes.push({ ...baseNote, reason: "심박 기록 없음" });
      continue;
    }
    if (km < KARVONEN_MIN_RUN_KM) {
      notes.push({ ...baseNote, reason: `${KARVONEN_MIN_RUN_KM}km 미만` });
      continue;
    }
    if (
      run.cadenceSpm != null &&
      (run.cadenceSpm < KARVONEN_CADENCE_MIN ||
        run.cadenceSpm > KARVONEN_CADENCE_MAX ||
        (strideM != null && (strideM < KARVONEN_STRIDE_MIN_M || strideM > KARVONEN_STRIDE_MAX_M)))
    ) {
      notes.push({ ...baseNote, reason: "보행·비정상 케이던스" });
      continue;
    }
    if (Number(run.avgHr) >= hrMax) {
      notes.push({ ...baseNote, reason: "평균심박 ≥ 최대심박(데이터 오류)" });
      continue;
    }

    const gapFactor = elevationAdjustFactor({
      elevationGainM: run.elevationGainM,
      elevationLossM: run.elevationLossM,
      distanceKm: km,
      isTreadmill: Boolean(run.isTreadmill),
    });
    const gapPct = (gapFactor - 1) * 100;
    const recency = 0.5 ** (daysAgo / KARVONEN_RECENCY_HALF_LIFE_DAYS);
    const shortFactor = km < KARVONEN_SHORT_RUN_KM ? KARVONEN_SHORT_RUN_WEIGHT : 1;

    const laps = Array.isArray(run.laps) ? run.laps : [];
    const lapSumKm = laps.reduce((s, l) => s + (Number.isFinite(l?.distanceKm) ? l.distanceKm : 0), 0);
    const cv = laps.length >= 2 ? lapPaceCv(laps) : null;
    const useLaps =
      laps.length >= 2 && lapSumKm >= km * KARVONEN_LAP_COVERAGE_MIN && cv != null && cv <= KARVONEN_STEADY_PACE_CV_MAX;

    // 디커플링(Pa:HR) — 등속(랩 CV ≤ 10%)이고 유산소 영역(평균 %HRR 60~90%)인 러닝만
    let decouplingPct: number | null = null;
    const runHrr = karvonenHrrFraction(run.avgHr, hrMax, hrRest);
    if (laps.length >= 4 && cv != null && cv <= KARVONEN_STEADY_PACE_CV_MAX && runHrr != null && runHrr >= 0.6 && runHrr <= 0.9) {
      decouplingPct = computeDecouplingPct(laps, hrMax, hrRest);
      if (decouplingPct != null) decouplings.push(decouplingPct);
    }

    type RawSeg = { km: number; sec: number; hr: number | null };
    let rawSegs: RawSeg[];
    if (useLaps) {
      rawSegs = laps
        .filter((l) => l && Number.isFinite(l.distanceKm) && Number.isFinite(l.durationSec) && l.distanceKm >= KARVONEN_LAP_MIN_KM && l.durationSec >= KARVONEN_LAP_MIN_SEC)
        .map((l) => ({ km: l.distanceKm, sec: l.durationSec, hr: l.avgHr ?? null }));
    } else if (km >= KARVONEN_MIN_RUN_KM) {
      rawSegs = [{ km, sec, hr: run.avgHr }];
    } else {
      rawSegs = [];
    }

    let usedSegments = 0;
    let sawLowHrr = false;
    let sawHighHrr = false;
    let sawSlow = false;
    for (const seg of rawSegs) {
      if (seg.hr == null || !Number.isFinite(Number(seg.hr))) continue;
      const hr = Number(seg.hr);
      if (hr < 40 || hr >= hrMax) continue;
      const hrr = (hr - hrRest) / (hrMax - hrRest);
      if (hrr < KARVONEN_HRR_MIN) {
        sawLowHrr = true;
        continue;
      }
      if (hrr > KARVONEN_HRR_MAX) {
        sawHighHrr = true;
        continue;
      }
      const speedMPerMin = (seg.km * 1000) / (seg.sec / 60);
      if (speedMPerMin < KARVONEN_MIN_SPEED_MPM) {
        sawSlow = true;
        continue;
      }
      const vo2Run = oxygenCost(speedMPerMin) * (run.isTreadmill ? KARVONEN_TREADMILL_COST_FACTOR : 1) * gapFactor;
      const vo2max = VO2_REST + (vo2Run - VO2_REST) / hrr;
      if (!Number.isFinite(vo2max) || vo2max < 18 || vo2max > 90) continue;
      const weight = recency * shortFactor * clampValue(seg.sec / 600, 0.35, 1);
      segments.push({
        dateKey: run.dateKey,
        method: useLaps ? "lap" : "run",
        km: seg.km,
        sec: seg.sec,
        hr,
        hrrPct: hrr * 100,
        speedMPerMin,
        vo2Run,
        vo2max,
        weight,
        isTreadmill: Boolean(run.isTreadmill),
        gapPct,
      });
      pairs.push([vo2max, weight]);
      usedSegments += 1;
    }

    if (usedSegments > 0) {
      notes.push({
        ...baseNote,
        method: useLaps ? "lap" : "run",
        paceCvPct: cv != null ? cv * 100 : null,
        decouplingPct,
        gapPct,
        segmentsUsed: usedSegments,
        status: "used",
        reason: null,
      });
    } else {
      const reason = sawLowHrr
        ? "이지런 (<60% HRR)"
        : sawHighHrr
          ? "고강도 (>95% HRR)"
          : sawSlow
            ? "보행 수준 속도"
            : "유효 구간 없음";
      notes.push({
        ...baseNote,
        method: useLaps ? "lap" : "run",
        paceCvPct: cv != null ? cv * 100 : null,
        decouplingPct,
        gapPct,
        segmentsUsed: 0,
        status: "excluded",
        reason,
      });
    }
  }

  if (pairs.length === 0) return null;

  const trimmed = trimmedWeightedMean(pairs, 0.2);
  if (trimmed.value == null || !Number.isFinite(trimmed.value)) return null;
  const vdotRaw = trimmed.value;
  const vdot = round1(vdotRaw);

  // 트림 후 남은 구간 기준 분산
  const sortedPairs = [...pairs].sort((a, b) => a[0] - b[0]);
  const cut = trimmed.trimmed;
  const keptPairs = sortedPairs.length - 2 * cut > 0 ? sortedPairs.slice(cut, sortedPairs.length - cut) : sortedPairs;
  const dispersionPct = round1(weightedDispersionPct(keptPairs, vdotRaw));

  const usedNotes = notes.filter((n) => n.status === "used");
  const usedSegments = segments.length;
  const usedRuns = usedNotes.length;

  // 가중 평균 심박 · %HRR · 케이던스 · 보폭 · 트레드밀 비율 · 고도 보정
  const totalW = segments.reduce((s, x) => s + x.weight, 0);
  const avgHr = totalW > 0 ? segments.reduce((s, x) => s + x.hr * x.weight, 0) / totalW : null;
  const avgHrrPct = totalW > 0 ? segments.reduce((s, x) => s + x.hrrPct * x.weight, 0) / totalW : null;
  const treadmillPct = totalW > 0 ? (segments.reduce((s, x) => s + (x.isTreadmill ? x.weight : 0), 0) / totalW) * 100 : 0;
  const gapPct = totalW > 0 ? segments.reduce((s, x) => s + x.gapPct * x.weight, 0) / totalW : 0;

  let cadenceNum = 0;
  let cadenceDen = 0;
  let strideNum = 0;
  let strideDen = 0;
  for (const n of usedNotes) {
    const w = Math.max(0.05, n.daysAgo >= 0 ? 0.5 ** (n.daysAgo / KARVONEN_RECENCY_HALF_LIFE_DAYS) : 0.05);
    if (n.cadenceSpm != null) {
      cadenceNum += n.cadenceSpm * w;
      cadenceDen += w;
    }
    if (n.strideM != null) {
      strideNum += n.strideM * w;
      strideDen += w;
    }
  }
  const cadenceSpm = cadenceDen > 0 ? Math.round(cadenceNum / cadenceDen) : null;
  const strideM = strideDen > 0 ? Math.round((strideNum / strideDen) * 100) / 100 : null;

  const decouplingMedian =
    decouplings.length > 0
      ? [...decouplings].sort((a, b) => a - b).length % 2 === 1
        ? [...decouplings].sort((a, b) => a - b)[Math.floor(decouplings.length / 2)]
        : (() => {
            const s = [...decouplings].sort((a, b) => a - b);
            return (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
          })()
      : null;
  const decouplingPct = decouplingMedian != null ? round1(decouplingMedian) : null;

  // 주간 볼륨 · 최장거리 (유효 구간과 무관하게 90일 러닝 전체 기준)
  const last28 = windowRuns.filter((w) => w.daysAgo < 28);
  const total28Km = last28.reduce((s, w) => s + (Number(w.run.distanceKm) || 0), 0);
  let spanDays = 1;
  if (windowRuns.length > 0) {
    const maxDays = Math.max(...windowRuns.map((w) => w.daysAgo));
    spanDays = maxDays + 1;
  }
  const weeks = clampValue(spanDays / 7, 1, 4);
  const weeklyKm = windowRuns.length > 0 ? total28Km / weeks : null;
  const longestKm = windowRuns.length > 0 ? Math.max(...windowRuns.map((w) => Number(w.run.distanceKm) || 0)) : null;

  // 지구력 보정 — 충분한 주간 볼륨·LSD 가 아니면 하프/풀을 보수적으로 늦춘다
  const decouplingFactor =
    decouplingPct != null && decouplingPct > KARVONEN_DECOUPLING_THRESHOLD_PCT
      ? clampValue(1 - (decouplingPct - KARVONEN_DECOUPLING_THRESHOLD_PCT) / 30, 0.65, 1)
      : 1;
  const penalties: Record<RaceDistanceKey, number> = { "5k": 0, "10k": 0, half: 0, full: 0 };
  for (const key of Object.keys(KARVONEN_ENDURANCE_TARGETS) as RaceDistanceKey[]) {
    const target = KARVONEN_ENDURANCE_TARGETS[key];
    if (!target) continue;
    const weeklyReady = weeklyKm != null && target.weeklyKm > 0 ? clampValue(weeklyKm / target.weeklyKm, 0, 1) : 0;
    const longReady = longestKm != null && target.longestKm > 0 ? clampValue(longestKm / target.longestKm, 0, 1) : 0;
    const readiness = Math.min(weeklyReady, longReady) * decouplingFactor;
    penalties[key] = target.maxPenalty * (1 - readiness);
  }

  // 가민 VO₂ Max 교차 검증
  const garminVo2Max = input.garminVo2Max != null && Number.isFinite(Number(input.garminVo2Max)) && Number(input.garminVo2Max) > 0
    ? Number(input.garminVo2Max)
    : null;
  const garminDiffPct = garminVo2Max != null ? round1(((vdotRaw - garminVo2Max) / garminVo2Max) * 100) : null;
  const garminCheck: "ok" | "mismatch" | "none" =
    garminDiffPct == null ? "none" : Math.abs(garminDiffPct) > 15 ? "mismatch" : "ok";

  // 신뢰도 점수
  let score = 100;
  if (usedRuns < 3) score -= 40;
  else if (usedRuns < 5) score -= 15;
  if (usedSegments < 6) score -= 20;
  if (input.hrMaxSource === "age_estimate" || input.hrMaxSource === "default") score -= 20;
  if (input.hrRestSource === "default") score -= 12;
  if (dispersionPct > 12) score -= 25;
  else if (dispersionPct > 7) score -= 10;
  if (decouplingPct != null && decouplingPct > 10) score -= 10;
  if (garminDiffPct != null) {
    const absDiff = Math.abs(garminDiffPct);
    if (absDiff > 15) score -= 25;
    else if (absDiff > 8) score -= 10;
  }
  score = clampValue(Math.round(score), 0, 100);
  const confidence = confidenceFromScore(score);

  // 거리별 예상 기록 + 예상 범위
  const baseHalfWidth = clampValue(1.5 + 0.35 * dispersionPct, 1.5, 10);
  const confMul = confidence === "high" ? 0.75 : confidence === "medium" ? 1.15 : 1.6;
  const distMul: Record<RaceDistanceKey, number> = { "5k": 0.7, "10k": 0.85, half: 1.05, full: 1.3 };
  const predictions: KarvonenPrediction[] = [];
  for (const key of ["5k", "10k", "half", "full"] as RaceDistanceKey[]) {
    const meters = RACE_DISTANCES[key].meters;
    const baseSeconds = raceSecondsForVdot(meters, vdotRaw);
    const seconds = baseSeconds * (1 + penalties[key]);
    const halfWidthPct = clampValue(baseHalfWidth * confMul * distMul[key], 1.0, 12);
    const rangeLowSec = seconds * (1 - halfWidthPct / 100);
    const rangeHighSec = seconds * (1 + halfWidthPct / 100);
    predictions.push({
      key,
      label: key === "full" ? "풀" : RACE_DISTANCES[key].label,
      seconds,
      paceSecPerKm: paceSecPerKmFromVelocity(meters / (seconds / 60)),
      penaltyPct: round1(penalties[key] * 100),
      rangeLowSec,
      rangeHighSec,
      rangeLow: formatRaceTime(rangeLowSec),
      rangeHigh: formatRaceTime(rangeHighSec),
      time: formatRaceTime(seconds),
    });
  }

  const hrMaxLabel = hrMaxSourceLabel(input.hrMaxSource, input.ageYears);
  const hrRestLabel = hrRestSourceLabel(input.hrRestSource);
  const basisLine = `최근 ${KARVONEN_WINDOW_DAYS}일 가민 ${windowRuns.length}건 중 유효 ${usedRuns}세션(${usedSegments}구간) · 카르보넨 %HRR 역산`;
  const detailParts: string[] = [
    `최대심박 ${Math.round(hrMax)}(${hrMaxLabel})`,
    `안정시 ${Math.round(hrRest)}(${hrRestLabel})`,
  ];
  if (avgHr != null) detailParts.push(`평균심박 ${Math.round(avgHr)}bpm`);
  if (avgHrrPct != null) detailParts.push(`%HRR ${round1(avgHrrPct)}%`);
  if (cadenceSpm != null) detailParts.push(`케이던스 ${cadenceSpm}spm`);
  if (strideM != null) detailParts.push(`보폭 ${strideM.toFixed(2)}m`);
  const detailLine = detailParts.join(" · ");

  const adjustParts: string[] = [];
  if (treadmillPct > 0) adjustParts.push(`트레드밀 ${Math.round(treadmillPct)}% −2%`);
  if (Math.abs(gapPct) >= 0.05) adjustParts.push(`고도 ${formatSignedPct(gapPct)}`);
  const penHalf = round1(penalties.half * 100);
  const penFull = round1(penalties.full * 100);
  const weeklyText = weeklyKm != null ? `${round1(weeklyKm)}km` : "—";
  const longestText = longestKm != null ? `${round1(longestKm)}km` : "—";
  adjustParts.push(`지구력 보정 하프 ${formatSignedPct(penHalf)} · 풀 ${formatSignedPct(penFull)} (주간 ${weeklyText} · 최장 ${longestText})`);
  if (decouplingPct != null) adjustParts.push(`디커플링 ${round1(decouplingPct)}%`);
  const adjustLine = adjustParts.join(" · ");

  return {
    vdot,
    vdotLabel: vdot.toFixed(1),
    confidence,
    confidenceLabel: KARVONEN_CONFIDENCE_LABEL[confidence],
    confidenceScore: score,
    usedRuns,
    usedSegments,
    windowRuns: windowRuns.length,
    hrMax,
    hrMaxSource: input.hrMaxSource,
    hrRest,
    hrRestSource: input.hrRestSource,
    avgHr: avgHr != null ? round1(avgHr) : null,
    avgHrrPct: avgHrrPct != null ? round1(avgHrrPct) : null,
    cadenceSpm,
    strideM,
    treadmillPct: round1(treadmillPct),
    gapPct: round1(gapPct),
    decouplingPct,
    weeklyKm: weeklyKm != null ? round1(weeklyKm) : null,
    longestKm: longestKm != null ? round1(longestKm) : null,
    dataSpanDays: spanDays,
    penalties: {
      "5k": round1(penalties["5k"] * 100),
      "10k": round1(penalties["10k"] * 100),
      half: round1(penalties.half * 100),
      full: round1(penalties.full * 100),
    },
    garminVo2Max,
    garminDiffPct,
    garminCheck,
    dispersionPct,
    trimmedCount: trimmed.trimmed,
    predictions,
    runs: notes,
    segments,
    basisLine,
    detailLine,
    adjustLine,
  };
}

