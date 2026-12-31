import { formatDuration } from "@/lib/format";
import { addDaysToDateKey, formatShortDate, todayKstDateKey } from "@/lib/kst";
import { buildVdotResultFromVdot, formatPace, formatRaceTime, vdotFromRace } from "@/lib/vdot";

export type VdotTrainingSummary = {
  vdot: number;
  vdotLabel: string;
  level: string;
  levelHint: string;
  /** VDOT는 가민 실제 러닝 기록만으로 산출한다 (수기 PB 미사용) */
  source: "garmin";
  sourceDetail: string;
  garminVdot: number | null;
  garminDetail: string | null;
  analyzedRuns: number;
  recentWeeklyKm: number | null;
  /** 트레드밀(실내) 기록을 기준으로 산출했는지 (야외 기록이 부족할 때만 사용) */
  usedTreadmill: boolean;
  /** 1 = 최근 90일 3km+ 실외 / 2 = 최근 90일 1.5km+ 폴백 / 3 = 전체 기간 1km+ 폴백 */
  tier: 1 | 2 | 3;
  /** 2·3순위 폴백(보유 가민 기록 기반 참고치) 여부 */
  isFallback: boolean;
  /** 표본이 부족해 참고치로 보여 줘야 하는지 (계산에 쓰인 기록 1~2건 또는 야외 기록 1~2건) */
  lowSample: boolean;
  /** 표본 부족 배지 문구 ("표본 부족 (참고치)") — 표본이 충분하면 null */
  lowSampleBadge: string | null;
  /** 한 줄 산출 근거 (예: "최근 90일 가민 4건 중 최고 (12/27 트레드밀 21.11km · 5:49/km 기준)") */
  basisLine: string;
  /** 표본 부족 시 안내 문구 — 표본이 충분하면 null */
  lowSampleNote: string | null;
  /** 최근 90일 야외(3km 이상) 러닝 기록 수 */
  outdoorRunCount: number;
  weeklyTips: string[];
  zones: {
    key: string;
    name: string;
    purpose: string;
    detail: string;
    fastPace: string;
    slowPace: string;
  }[];
  predictions: {
    key: string;
    label: string;
    time: string;
    pace: string;
  }[];
};

export type GarminTrainingLog = {
  activity_date: string;
  distance_km: number | string | null;
  duration_seconds: number | null;
  activity_type?: string | null;
};

/** VDOT 산출에 사용하는 가민 기록 기간(오늘 포함 최근 90일) */
export const VDOT_WINDOW_DAYS = 90;
/** 1순위: 최소 거리(km) */
export const VDOT_MIN_DISTANCE_KM = 3;
/** 2순위 폴백(최근 90일) 최소 거리(km) */
export const VDOT_FALLBACK_MIN_DISTANCE_KM = 1.5;
/** 3순위 폴백(전체 기간) 최소 거리(km) — 이보다 짧은 기록만 있으면 VDOT를 표시하지 않는다 */
export const VDOT_ALLTIME_MIN_DISTANCE_KM = 1;
/** 신뢰도가 높은 5km 이상 기록을 우선 사용 */
export const VDOT_PREFERRED_DISTANCE_KM = 5;
/** 야외 기록이 이 수 이상이면 기존처럼 야외 기록만으로 산출한다 (1~2건이면 트레드밀도 함께 포함) */
export const VDOT_OUTDOOR_ONLY_MIN_RUNS = 3;
/** 표본 부족(참고치) 판정 기준 — 계산에 쓰인 기록 수가 이보다 적으면 표본 부족 */
export const VDOT_MIN_SAMPLE_RUNS = 3;
/** 표본 부족 배지 문구 */
export const VDOT_LOW_SAMPLE_BADGE = "표본 부족 (참고치)";
/** 야외 기록이 1~2건뿐이라 트레드밀을 포함해 계산했을 때의 안내 문구 */
export const VDOT_LOW_SAMPLE_TREADMILL_NOTE =
  "참고치 · 야외 기록이 적어 트레드밀을 포함해 계산했어요. 전력주·대회 기록이 쌓이면 더 정확해져요.";

type RunningKind = "outdoor" | "treadmill";

export type VdotBasisWinner = {
  date: string;
  km: number;
  sec: number;
  kind: RunningKind;
};

function formatBasisPace(secPerKm: number): string {
  const rounded = Math.max(0, Math.round(secPerKm));
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}/km`;
}

/**
 * 예상 완주 기록 카드 하단의 한 줄 산출 근거.
 *  예) "최근 90일 가민 4건 중 최고 (12/27 트레드밀 21.11km · 5:49/km 기준)"
 */
export function formatVdotBasisLine(input: {
  tier: 1 | 2 | 3;
  poolCount: number;
  winner: VdotBasisWinner | null;
}): string {
  const w = input.winner;
  if (!w) return "";
  const km = w.km.toFixed(2).replace(/\.?0+$/, "");
  const pace = formatBasisPace(w.sec / w.km);
  const kindLabel = w.kind === "treadmill" ? "트레드밀" : "야외";
  const record = `${formatShortDate(w.date)} ${kindLabel} ${km}km · ${pace} 기준`;
  if (input.tier === 1) return `최근 90일 가민 ${input.poolCount}건 중 최고 (${record})`;
  if (input.tier === 2) return `최근 90일 가민 ${input.poolCount}건 중 최고 (${record})`;
  return `전체 가민 기록 ${input.poolCount}건 중 최고 (${record})`;
}

/** 표본 부족 안내 문구 — 상황에 맞춰 한 줄 */
export function formatVdotLowSampleNote(input: {
  tier: 1 | 2 | 3;
  outdoorCount: number;
  usedTreadmill: boolean;
}): string {
  const tail = "전력주·대회 기록이 쌓이면 더 정확해져요.";
  if (input.tier !== 1) {
    return `참고치 · 최근 90일 기록이 적어 보유 가민 기록으로 계산했어요. ${tail}`;
  }
  if (input.outdoorCount >= 1 && input.outdoorCount < VDOT_OUTDOOR_ONLY_MIN_RUNS) {
    if (input.usedTreadmill) return VDOT_LOW_SAMPLE_TREADMILL_NOTE;
    return `참고치 · 야외 기록이 적어 참고치로 보여 줘요. ${tail}`;
  }
  return `참고치 · 최근 5km 이상 기록이 적어 참고치로 보여 줘요. ${tail}`;
}

/**
 * VDOT 산출에 쓸 수 있는 가민 러닝 종목인지 판별한다.
 *  · 야외 러닝(로드·트레일·트랙) → "outdoor"
 *  · 트레드밀·실내(가상) 러닝 → "treadmill" (야외 기록이 없을 때만 보조 기준으로 사용)
 *  · 걷기·자전거·수영·근력·휠체어 등 달리기가 아닌 종목은 제외 (null)
 */
export function classifyGarminRunningType(activityType: string | null | undefined): RunningKind | null {
  const raw = String(activityType ?? "").trim().toUpperCase();
  if (!raw) return "outdoor";
  if (/WHEELCHAIR/.test(raw)) return null;
  if (/TREADMILL|INDOOR|VIRTUAL/.test(raw)) {
    return /RUN|TREADMILL/.test(raw) ? "treadmill" : null;
  }
  if (
    /WALK|HIKE|HIKING|BIKE|CYCLE|CYCLING|SWIM|STRENGTH|YOGA|ELLIPTICAL|ROWING|MULTI_SPORT|SAMPLE/.test(raw) &&
    !/RUN/.test(raw)
  ) {
    return null;
  }
  if (/RUN|JOG/.test(raw)) return "outdoor";
  return null;
}

/**
 * 가민 실제 러닝 데이터로부터 VDOT를 자동 산정 → E·M·T·I·R 훈련 페이스 구성
 * · 수기 입력 PB는 VDOT 산출에 사용하지 않는다 (프로필 참고용).
 * · 단계적 폴백으로 "자료가 부족하면 부족한 만큼만이라도" 산출한다:
 *   1순위: 최근 90일 · 3km 이상 · 실외 러닝 (5km 이상 우선)
 *   2순위: 없으면 최근 90일 · 1.5km 이상 (실외 우선, 없으면 트레드밀·실내 포함)
 *   3순위: 없으면 전체 기간 · 1km 이상 (실외 우선, 없으면 트레드밀 포함) — 최고 기록 활용
 *   4순위: 가민 러닝 기록이 1km 이상 1건도 없을 때만 null → 화면에서 안내 문구 표시
 * · 2·3순위로 산출된 경우 isFallback = true ("보유 가민 기록 기반 참고치").
 */
export function computeVdotTrainingSummary(input: {
  garminLogs: GarminTrainingLog[];
  /** 기준일 KST 날짜 키(YYYY-MM-DD). 생략 시 오늘(KST) */
  today?: string;
}): VdotTrainingSummary | null {
  const today = input.today ?? todayKstDateKey();
  const startDate = addDaysToDateKey(today, -(VDOT_WINDOW_DAYS - 1));

  const base = input.garminLogs
    .map((log) => {
      const activityType = log.activity_type ?? null;
      return {
        date: String(log.activity_date ?? "").slice(0, 10),
        km: Number(log.distance_km ?? 0),
        sec: Number(log.duration_seconds ?? 0),
        kind: classifyGarminRunningType(activityType),
      };
    })
    .filter(
      (log): log is typeof log & { kind: RunningKind } =>
        /^\d{4}-\d{2}-\d{2}$/.test(log.date) &&
        log.date <= today &&
        log.kind !== null &&
        Number.isFinite(log.km) &&
        log.km > 0 &&
        Number.isFinite(log.sec) &&
        log.sec > 0,
    );

  if (base.length === 0) return null;

  const recent = base.filter(
    (log) => log.date >= startDate && log.km >= VDOT_ALLTIME_MIN_DISTANCE_KM,
  );

  type Candidate = (typeof base)[number];

  function pickPool(outdoorFirst: Candidate[], treadmillFallback: Candidate[]): { pool: Candidate[]; usedTreadmill: boolean } {
    const outdoorPreferred = outdoorFirst.filter((log) => log.km >= VDOT_PREFERRED_DISTANCE_KM);
    const outdoorAny = outdoorFirst;
    const treadmillPreferred = treadmillFallback.filter((log) => log.km >= VDOT_PREFERRED_DISTANCE_KM);
    if (outdoorPreferred.length > 0) return { pool: outdoorPreferred, usedTreadmill: false };
    if (outdoorAny.length > 0) return { pool: outdoorAny, usedTreadmill: false };
    if (treadmillPreferred.length > 0) return { pool: treadmillPreferred, usedTreadmill: true };
    if (treadmillFallback.length > 0) return { pool: treadmillFallback, usedTreadmill: true };
    return { pool: [], usedTreadmill: false };
  }

  let tier: 1 | 2 | 3 = 1;
  let pool: Candidate[] = [];
  let usedTreadmill = false;
  /** 최근 90일 야외(3km 이상) 기록 수 — 표본 부족 판정에 쓴다 */
  let outdoorRunCount = 0;

  // 1순위: 최근 90일 · 3km 이상 · 실외 러닝 (5km 이상 우선)
  //  · 야외 후보가 3건 이상이면 기존처럼 야외 기록만으로 산출한다.
  //  · 야외 후보가 1~2건뿐이면 트레드밀 후보(3km 이상 · 5km 이상 우선)도 풀에 넣어
  //    최댓값 VDOT를 고른다 (더 빠른 트레드밀 기록을 버리지 않는다).
  {
    const outdoor = recent.filter((log) => log.kind === "outdoor" && log.km >= VDOT_MIN_DISTANCE_KM);
    outdoorRunCount = outdoor.length;
    if (outdoor.length > 0) {
      const outdoorPref = outdoor.filter((log) => log.km >= VDOT_PREFERRED_DISTANCE_KM);
      const outdoorPool = outdoorPref.length > 0 ? outdoorPref : outdoor;
      if (outdoorPool.length >= VDOT_OUTDOOR_ONLY_MIN_RUNS) {
        pool = outdoorPool;
        usedTreadmill = false;
      } else {
        const treadmill = recent.filter(
          (log) => log.kind === "treadmill" && log.km >= VDOT_MIN_DISTANCE_KM,
        );
        const treadmillPref = treadmill.filter((log) => log.km >= VDOT_PREFERRED_DISTANCE_KM);
        const treadmillPool = treadmillPref.length > 0 ? treadmillPref : treadmill;
        pool = [...outdoorPool, ...treadmillPool];
        usedTreadmill = treadmillPool.length > 0;
      }
      tier = 1;
    }
  }

  // 2순위: 최근 90일 · 1.5km 이상 (실외 우선, 없으면 트레드밀·실내 포함)
  if (pool.length === 0) {
    const recent15 = recent.filter((log) => log.km >= VDOT_FALLBACK_MIN_DISTANCE_KM);
    const picked = pickPool(
      recent15.filter((log) => log.kind === "outdoor"),
      recent15.filter((log) => log.kind === "treadmill"),
    );
    pool = picked.pool;
    usedTreadmill = picked.usedTreadmill;
    tier = 2;
  }

  // 3순위: 전체 기간 · 1km 이상 (실외 우선, 없으면 트레드밀 포함)
  if (pool.length === 0) {
    const all1 = base.filter((log) => log.km >= VDOT_ALLTIME_MIN_DISTANCE_KM);
    const picked = pickPool(
      all1.filter((log) => log.kind === "outdoor"),
      all1.filter((log) => log.kind === "treadmill"),
    );
    pool = picked.pool;
    usedTreadmill = picked.usedTreadmill;
    tier = 3;
  }

  if (pool.length === 0) return null;

  let garminVdot: number | null = null;
  let garminDetail: string | null = null;
  let winner: Candidate | null = null;
  for (const log of pool) {
    const meters = log.km * 1000;
    const vdot = vdotFromRace(meters, log.sec);
    if (!Number.isFinite(vdot) || vdot < 18 || vdot > 95) continue;
    const pace = log.sec / log.km;
    if (garminVdot === null || vdot > garminVdot) {
      garminVdot = vdot;
      winner = log;
      garminDetail = `${formatShortDate(log.date)} · ${log.km.toFixed(2).replace(/\.?0+$/, "")}km · ${formatDuration(log.sec)} (${formatPace(pace)})${log.kind === "treadmill" ? " · 트레드밀" : ""}`;
    }
  }

  if (garminVdot === null) return null;

  const isFallback = tier !== 1;
  const lowSample =
    tier !== 1 ||
    pool.length < VDOT_MIN_SAMPLE_RUNS ||
    (outdoorRunCount >= 1 && outdoorRunCount < VDOT_OUTDOOR_ONLY_MIN_RUNS);
  const basisLine = formatVdotBasisLine({
    tier,
    poolCount: pool.length,
    winner: winner ? { date: winner.date, km: winner.km, sec: winner.sec, kind: winner.kind } : null,
  });
  const lowSampleNote = lowSample ? formatVdotLowSampleNote({ tier, outdoorCount: outdoorRunCount, usedTreadmill }) : null;

  // 최근 4주 가민 기록 평균 주간 거리
  const cutoff28 = addDaysToDateKey(today, -27);
  const last28 = recent.filter((log) => log.date >= cutoff28);
  const recentWeeklyKm =
    last28.length > 0
      ? Math.round((last28.reduce((sum, log) => sum + log.km, 0) / 4) * 10) / 10
      : tier === 1 && recent.length > 0
        ? 0
        : null;

  const result = buildVdotResultFromVdot(garminVdot);
  const zoneMap = new Map<string, (typeof result.zones)[number]>(
    result.zones.map((z) => [String(z.key), z]),
  );
  const paceRange = (key: string) => {
    const z = zoneMap.get(key);
    if (!z) return "";
    return `${formatPace(z.fastSecPerKm)} ~ ${formatPace(z.slowSecPerKm)}`;
  };
  const weeklyTips: string[] = [
    `이지런(E): 주 3~4회 · ${paceRange("E")} — 주간 거리의 약 70~75%, 대화 가능한 강도`,
    `템포/역치(T): 주 1회 · ${paceRange("T")} — 20~30분 지속주 또는 1km × 4~6세트`,
    `인터벌(I): 주 1회 · ${paceRange("I")} — 3~5분 × 4~6세트 (회복 조깅 2~3분)`,
    `주말 롱런: ${paceRange("E")} 수준으로 60~90분 (마라톤 준비 시 90~120분)`,
  ];
  if (recentWeeklyKm !== null && recentWeeklyKm > 0) {
    weeklyTips.push(`최근 4주 가민 평균 주 ${recentWeeklyKm}km — 무리 없이 주 5~10%씩 늘려 가세요.`);
  }

  const treadmillNote = usedTreadmill ? " (트레드밀 포함)" : "";
  let sourceDetail: string;
  if (tier === 1) {
    sourceDetail = `최근 90일 가민 러닝 ${pool.length}회 분석 기준${treadmillNote} · ${garminDetail ?? ""}`;
  } else if (tier === 2) {
    sourceDetail = `보유 가민 기록 기반 참고치 · 최근 90일 1.5km 이상 ${pool.length}회 분석${treadmillNote} · ${garminDetail ?? ""}`;
  } else {
    sourceDetail = `보유 가민 기록 기반 참고치 · 전체 기간 1km 이상 ${pool.length}회 중 최고 기록${treadmillNote} · ${garminDetail ?? ""}`;
  }

  return {
    vdot: result.vdot,
    vdotLabel: result.vdotLabel,
    level: result.level,
    levelHint: result.levelHint,
    source: "garmin",
    sourceDetail,
    garminVdot: Number(garminVdot.toFixed(1)),
    garminDetail,
    analyzedRuns: pool.length,
    recentWeeklyKm,
    usedTreadmill,
    tier,
    isFallback,
    lowSample,
    lowSampleBadge: lowSample ? VDOT_LOW_SAMPLE_BADGE : null,
    basisLine,
    lowSampleNote,
    outdoorRunCount,
    weeklyTips,
    zones: result.zones.map((z) => ({
      key: z.key,
      name: z.name,
      purpose: z.purpose,
      detail: z.detail,
      fastPace: formatPace(z.fastSecPerKm),
      slowPace: formatPace(z.slowSecPerKm),
    })),
    predictions: result.predictions.map((p) => ({
      key: p.key,
      label: p.label,
      time: formatRaceTime(p.seconds),
      pace: formatPace(p.paceSecPerKm),
    })),
  };
}
