import { formatDuration } from "@/lib/format";
import { formatRunDateLabelsEn } from "@/lib/i18n/labels";
import { pickLatestVo2Max, pickNewerVo2Max, pickVo2MaxFromRawPayload, type GarminVo2Max, type GarminVo2MaxReading } from "@/lib/garmin-vo2max";
import { loadGarminVo2MaxFromOneStep } from "@/lib/garmin-vo2max-source";
import { loadVdotGarminLogs } from "@/lib/garmin-vdot-source";
import { extractRoutePointsFromRaw, extractStickerMetricsFromRaw, type StickerRoutePoint } from "@/lib/run-sticker";
import { extractLapsFromRaw, type ShareLap } from "@/lib/share-card";
import { addDaysToDateKey, isoToKstDateKey, todayKstDateKey } from "@/lib/kst";
import { getDb } from "@/lib/supabase";
import { classifyGarminRunningType, computeVdotTrainingSummary } from "@/lib/training-vdot";
import { computePbVdot, formatPbBasisLine, formatPace, formatRaceTime, type RaceDistanceKey } from "@/lib/vdot";
import {
  KARVONEN_FALLBACK_HR_MAX,
  KARVONEN_WINDOW_DAYS,
  resolveObservedHrMax,
  tanakaHrMax,
  type KarvonenHrMaxSource,
  type KarvonenRun,
  type KarvonenRunLap,
} from "@/lib/vdot-karvonen";
import { clampHrMax } from "@/lib/vdot-hr-zones";
import type { CrewMemberRow } from "@/lib/types";

/**
 * CrewOne 트레이닝 랩 (/pace) 서버 데이터 — 로그인한 회원 본인의 기록만 불러온다.
 *
 *  · 가민 기록은 crew_mileage_logs(source='garmin') 의 raw_payload 에서
 *    평균/최대 심박수·평균 페이스·시작 시각을 꺼내 최신순으로 정리한다.
 *  · VDOT 는 기존 가민 VDOT 산출(loadVdotGarminLogs → computeVdotTrainingSummary)을 그대로 재사용한다.
 *  · 읽기 전용 — 어떤 테이블도 수정하지 않는다.
 */

export type VdotDetailRun = {
  id: string;
  /** 활동 날짜 키 (YYYY-MM-DD, KST) — 스티커 파일명·날짜 표시용 */
  dateKey: string;
  /** 가민 raw_payload 에 저장된 실제 랩 배열 (없으면 빈 배열 — 가짜 스플릿을 만들지 않는다) */
  laps: ShareLap[];
  /** 가민 raw_payload.routePoints — GPS 코스 [lat, lng][] (없으면 빈 배열) */
  routePoints: StickerRoutePoint[];
  /** 평균 케이던스 (spm) — 없으면 null */
  cadenceSpm: number | null;
  /** 활동 칼로리 (kcal) — 없으면 null */
  caloriesKcal: number | null;
  /** 오르막 상승 누적 (m) — 없으면 null */
  elevationGainM: number | null;
  /** 내리막 하강 누적 (m) — 없으면 null */
  elevationLossM: number | null;
  /** 시작 시각 epoch (초, UTC) — 정렬용 */
  startEpoch: number;
  /** "12월 24일 (수) 20:41" */
  dateLabel: string;
  /** "12/24 (수) 20:41" */
  shortDateLabel: string;
  /** "트레드밀 러닝" · "야외 러닝" 등 */
  activityLabel: string;
  distanceKm: number;
  durationSec: number;
  /** 초/km */
  paceSecPerKm: number;
  avgHr: number | null;
  maxHr: number | null;
  deviceName: string | null;
};

export type VdotChecklistData = {
  pb5k: string | null;
  pb10k: string | null;
  pbHalf: string | null;
  pbFull: string | null;
  /** 가민 기록 중 가장 높은 최대심박수(실제 최대심박수 측정값은 아님) */
  maxObservedHr: number | null;
  /** 20분 이상 지속 + 심박 기록이 있는 러닝 수 */
  longRunCount: number;
  /** 그중 가장 긴 기록 요약 (예: "13.6km · 1시간 · 평균 128 / 최대 147 bpm") */
  longRunSummary: string | null;
  /** 가민 raw_payload 에 젖산역치(lactate threshold) 값이 있는지 */
  hasGarminLactate: boolean;
  /** 가민 트레드밀 러닝 기록 수 */
  treadmillRunCount: number;
  /** 트레드밀 raw_payload 에 경사도(grade/incline) 값이 있는지 */
  hasTreadmillSlope: boolean;
  /** 심박 데이터가 있는 최근 러닝 수 */
  runsWithHr: number;
};

/** 최근 가민 기준 VDOT 산출 메타 — 예상 완주 기록 카드의 배지·산출 근거용 */
export type VdotSourceInfo = {
  lowSample: boolean;
  lowSampleBadge: string | null;
  basisLine: string;
  lowSampleNote: string | null;
  analyzedRuns: number;
  usedTreadmill: boolean;
  outdoorRunCount: number;
  sourceDetail: string;
};

/** 수기 PB 기준 VDOT 예상 완주 기록 (PB 기준 탭) */
export type VdotPbSummary = {
  vdot: number;
  vdotLabel: string;
  level: string;
  predictions: Array<{ key: RaceDistanceKey; label: string; time: string; pace: string }>;
  /** 예: "입력 PB 4종 중 최고 (5K 19:08 기준)" */
  basisLine: string;
  validCount: number;
  excludedCount: number;
};

export type VdotDetailData = {
  runs: VdotDetailRun[];
  vdot: number | null;
  vdotLevel: string | null;
  vdotHint: string | null;
  /** 최근 가민 기준 VDOT 산출 메타 (기록이 없어 VDOT가 null 이면 null) */
  vdotSource: VdotSourceInfo | null;
  /** 수기 PB 기준 VDOT (유효한 PB가 없으면 null) */
  pbVdot: VdotPbSummary | null;
  checklist: VdotChecklistData;
  /** 최신 기록 중 심박이 있는 첫 기록 id (기본 선택) */
  defaultRunId: string | null;
  defaultHrMax: number;
  /** 본인 가민 기록 중 최고 최대심박수(max_hr) — HRmax 1탭 제안용 (타인 기록 절대 미포함) */
  garminMaxHr: number | null;
  /** 로그인한 본인이 가민 연동을 마쳤는지 (crew_garmin_connections · 본인 행만) */
  isGarminConnected: boolean;
  /**
   * 실제 가민 VO2 Max (가민이 기록·전송한 값만) — 최근 측정값과 측정일.
   * 가민 VO2 Max 가 없으면 null (VDOT 등 추정치로 채우지 않는다).
   */
  garminVo2Max: GarminVo2Max | null;
  /**
   * 카르보넨(%HRR) VDOT 추정용 최근 90일 러닝 기록 — 평균/최대 심박·케이던스·랩·고도 포함.
   * (가민 활동 테이블로 심박이 비어 있는 기록을 보강한다)
   */
  predictionRuns: KarvonenRun[];
  /** 가민 웰니스(원스텝) 저장 안정시 심박 — 현재 저장값이 없으면 null (추정치로 채우지 않는다) */
  garminRestingHr: number | null;
  /** 사용자가 직접 입력한 심박 설정이 없을 때의 기본 최대심박 출처 */
  defaultHrMaxSource: KarvonenHrMaxSource;
  /** 나이(세) — birth_date6 가 있을 때만 (최대심박 나이 추정 라벨용) */
  ageYears: number | null;
};

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** 영문 시간 요약 — "1h 05m" · "46m 08s" · "38m" */
function formatDurationEn(seconds: number): string {
  const total = Math.max(0, Math.round(Number(seconds ?? 0)));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return s > 0 ? `${m}m ${String(s).padStart(2, "0")}s` : `${m}m`;
  return `${s}s`;
}

type RawPayload = Record<string, unknown>;

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function activityLabelFromType(rawType: string | null | undefined, memo: string | null | undefined): string {
  const t = String(rawType ?? "").toUpperCase();
  if (t.includes("TREADMILL") || t.includes("INDOOR")) return "트레드밀 러닝";
  if (t.includes("TRAIL")) return "트레일 러닝";
  if (t.includes("TRACK")) return "트랙 러닝";
  if (t.includes("RUN")) return "야외 러닝";
  const m = String(memo ?? "");
  if (/트레드밀|TREADMILL/i.test(m)) return "트레드밀 러닝";
  if (/러닝|달리기/.test(m)) return "야외 러닝";
  return "러닝";
}

function isRunningType(rawType: string | null | undefined, memo: string | null | undefined): boolean {
  const t = String(rawType ?? "").toUpperCase();
  if (t) {
    if (/WALK|HIKE|BIKE|CYCLE|SWIM|STRENGTH|YOGA|ELLIPTICAL|ROWING|WHEELCHAIR|MULTI_SPORT/.test(t) && !/RUN/.test(t)) {
      return false;
    }
    return /RUN|TREADMILL/.test(t);
  }
  return /러닝|달리기/.test(String(memo ?? ""));
}

function hasAnyKey(raw: RawPayload, needles: string[]): boolean {
  return Object.keys(raw).some((k) => needles.some((n) => k.toLowerCase().includes(n)));
}

type CrewMileageLogRow = {
  id: string;
  activity_date: string;
  distance_km: number | string | null;
  duration_seconds: number | null;
  activity_type: string | null;
  raw_activity_type: string | null;
  memo: string | null;
  source: string | null;
  raw_payload: unknown;
};

type GarminActRow = {
  summary_id?: string | null;
  activity_type: string | null;
  start_time_utc: string | null;
  duration_seconds: number | null;
  distance_meters: number | string | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_cadence: number | null;
};

/** 가민 케이던스 값 정규화 — 110 미만이면 편측(사이클) 값으로 보고 ×2, 범위 밖은 null */
function normalizeCadenceSpm(value: number | null | undefined): number | null {
  const raw = Number(value);
  if (!Number.isFinite(raw) || raw <= 0) return null;
  const spm = raw < 110 ? raw * 2 : raw;
  if (spm < 100 || spm > 260) return null;
  return Math.round(spm);
}

function validHrValue(value: number | null | undefined): number | null {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 30 || n >= 250) return null;
  return Math.round(n);
}

/** 랩 배열 → 예상 기록 추정용 경량 랩 (거리·시간·평균/최대 심박만) */
function compactLaps(laps: ShareLap[]): KarvonenRunLap[] {
  return laps
    .filter((l) => Number.isFinite(l.distanceKm) && l.distanceKm > 0 && Number.isFinite(l.durationSeconds) && l.durationSeconds > 0)
    .map((l) => ({
      distanceKm: l.distanceKm,
      durationSec: l.durationSeconds,
      avgHr: validHrValue(l.avgHr),
      maxHr: validHrValue(l.maxHr),
    }));
}

/** birth_date6(YYMMDD) → 기준일 기준 만 나이(세). 형식이 어그러지면 null */
function ageYearsFromBirthDate6(birthDate6: string | null | undefined, today: string): number | null {
  const raw = String(birthDate6 ?? "").trim();
  if (!/^\d{6}$/.test(raw)) return null;
  const yy = Number(raw.slice(0, 2));
  const mm = Number(raw.slice(2, 4));
  const dd = Number(raw.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const year = yy > 30 ? 1900 + yy : 2000 + yy;
  const [ty, tm, td] = today.split("-").map(Number);
  if (!ty || !tm || !td) return null;
  let age = ty - year;
  if (tm < mm || (tm === mm && td < dd)) age -= 1;
  if (age < 10 || age > 100) return null;
  return age;
}

function kstLabels(
  startEpochSec: number,
  offsetSec: number,
  locale?: string | null,
): { dateLabel: string; shortDateLabel: string } {
  const d = new Date((startEpochSec + offsetSec) * 1000);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth() + 1;
  const da = d.getUTCDate();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  if (locale === "en") return formatRunDateLabelsEn(startEpochSec, offsetSec);
  const wd = WEEKDAYS[d.getUTCDay()];
  return {
    dateLabel: `${mo}월 ${da}일 (${wd}) ${hh}:${mm}`,
    shortDateLabel: `${y === new Date().getUTCFullYear() ? "" : `${y}.`}${mo}/${da} (${wd}) ${hh}:${mm}`,
  };
}

/** 회원의 가민 러닝 최근 기록 + VDOT + 자료 체크리스트를 한 번에 불러온다 */
export async function loadVdotDetailData(member: CrewMemberRow, locale?: string | null): Promise<VdotDetailData> {
  const db = getDb();
  const today = todayKstDateKey();
  const isEn = locale === "en";

  const [logsRes, vdotSource, garminConnRes] = await Promise.all([
    db
      .from("crew_mileage_logs")
      .select("id, activity_date, distance_km, duration_seconds, activity_type, raw_activity_type, memo, source, raw_payload")
      .eq("member_id", member.id)
      // 러닝 페이지의 기록 목록(runs)은 가민 연동 기록만 보여 주고,
      // 예상 완주 기록(카르보넨 %HRR) 추정에는 수누토·코로스·FIT 업로드 기록의 심박·랩도 함께 쓴다.
      .in("source", ["garmin", "suunto", "coros", "file_upload"])
      .order("activity_date", { ascending: false })
      .limit(200),
    loadVdotGarminLogs(db, member),
    // 가민 연동 여부 — 로그인한 본인(member.id) 행만 조회한다 (타인 연결 정보 절대 미포함)
    db.from("crew_garmin_connections").select("id").eq("member_id", member.id).maybeSingle(),
  ]);

  const isGarminConnected = Boolean(garminConnRes.data);

  const allRows = ((logsRes.data as CrewMileageLogRow[] | null) ?? []).filter(
    (r) => r && r.id && r.distance_km != null && Number(r.distance_km) > 0,
  );
  // 러닝 기록 목록(runs)은 기존처럼 가민 연동 기록만 사용한다
  const rows = allRows.filter((r) => r.source === "garmin");

  let maxObservedHr: number | null = null;
  let hasGarminLactate = false;
  let hasTreadmillSlope = false;
  let treadmillRunCount = 0;

  const parsed: VdotDetailRun[] = [];
  // 실제 가민 VO2 Max 후보 — 크루원 가민 기록 raw_payload 의 vO2Max (값이 있을 때만)
  const crewVo2Readings: GarminVo2MaxReading[] = [];
  for (const r of rows) {
    const raw = (r.raw_payload && typeof r.raw_payload === "object" ? r.raw_payload : {}) as RawPayload;
    const rawType = String(raw.activityType ?? r.raw_activity_type ?? r.activity_type ?? "");
    const vo2Value = pickVo2MaxFromRawPayload(raw);
    if (vo2Value != null) {
      crewVo2Readings.push({
        value: vo2Value,
        dateKey: String(r.activity_date).slice(0, 10),
        source: "crew_payload",
      });
    }
    if (!isRunningType(rawType, r.memo)) continue;

    if (hasAnyKey(raw, ["lactate"])) hasGarminLactate = true;
    if (/TREADMILL|INDOOR/.test(rawType.toUpperCase())) {
      treadmillRunCount += 1;
      if (hasAnyKey(raw, ["grade", "incline", "elevationgain"])) hasTreadmillSlope = true;
    }

    const avgHrRaw = num(raw.averageHeartRateInBeatsPerMinute) ?? num(raw.averageHR);
    const maxHrRaw = num(raw.maxHeartRateInBeatsPerMinute) ?? num(raw.maxHR);
    const avgHr = avgHrRaw != null && avgHrRaw > 30 && avgHrRaw < 250 ? Math.round(avgHrRaw) : null;
    const maxHr = maxHrRaw != null && maxHrRaw > 30 && maxHrRaw < 250 ? Math.round(maxHrRaw) : null;
    if (maxHr != null) maxObservedHr = maxObservedHr == null ? maxHr : Math.max(maxObservedHr, maxHr);

    const startEpochRaw = num(raw.startTimeInSeconds);
    const durationSec = Math.round(Number(r.duration_seconds ?? raw.durationInSeconds ?? 0));
    const distanceKm = Number(r.distance_km);
    const offsetSec = num(raw.startTimeOffsetInSeconds) ?? 9 * 3600;
    // startTimeInSeconds 가 없으면 activity_date 기준으로만 정렬한다
    const dateEpoch = Math.floor(Date.parse(`${String(r.activity_date).slice(0, 10)}T00:00:00+09:00`) / 1000);
    const startEpoch = startEpochRaw ?? dateEpoch + offsetSec - 9 * 3600;
    const labels = kstLabels(startEpoch, startEpochRaw != null ? offsetSec : 9 * 3600, locale);

    const paceMinPerKmRaw = num(raw.averagePaceInMinutesPerKilometer);
    const paceSecPerKm =
      paceMinPerKmRaw != null && paceMinPerKmRaw > 0
        ? Math.round(paceMinPerKmRaw * 60)
        : durationSec > 0 && distanceKm > 0
          ? Math.round(durationSec / distanceKm)
          : 0;

    const metrics = extractStickerMetricsFromRaw(raw);

    parsed.push({
      id: r.id,
      dateKey: String(r.activity_date).slice(0, 10),
      laps: extractLapsFromRaw(raw),
      routePoints: extractRoutePointsFromRaw(raw),
      cadenceSpm: metrics.cadenceSpm,
      caloriesKcal: metrics.caloriesKcal,
      elevationGainM: metrics.elevationGainM,
      elevationLossM: metrics.elevationLossM,
      startEpoch,
      dateLabel: labels.dateLabel,
      shortDateLabel: labels.shortDateLabel,
      activityLabel: activityLabelFromType(rawType, r.memo),
      distanceKm,
      durationSec,
      paceSecPerKm,
      avgHr,
      maxHr,
      deviceName: typeof raw.deviceName === "string" ? raw.deviceName : null,
    });
  }

  // 최신순 정렬 후 1km 이상 기록을 드롭다운용으로 최대 12개
  parsed.sort((a, b) => b.startEpoch - a.startEpoch);
  const candidates = parsed.filter((r) => r.distanceKm >= 1 && r.durationSec > 0);
  const runs = candidates.slice(0, 12);

  // 20분 이상 지속 + 심박 기록 있는 러닝 (체크리스트용)
  const longRuns = candidates
    .filter((r) => r.durationSec >= 20 * 60 && r.avgHr != null)
    .sort((a, b) => b.durationSec - a.durationSec);
  const longest = longRuns[0] ?? null;
  const longRunSummary = longest
    ? isEn
      ? `${longest.distanceKm.toFixed(2).replace(/\.?0+$/, "")} km · ${formatDurationEn(longest.durationSec)} · avg ${longest.avgHr}${longest.maxHr != null ? ` / max ${longest.maxHr}` : ""} bpm`
      : `${longest.distanceKm.toFixed(2).replace(/\.?0+$/, "")} km · ${formatDuration(longest.durationSec)} · 평균 ${longest.avgHr}${longest.maxHr != null ? ` / 최대 ${longest.maxHr}` : ""} bpm`
    : null;

  let vdot: number | null = null;
  let vdotLevel: string | null = null;
  let vdotHint: string | null = null;
  let vdotSourceInfo: VdotSourceInfo | null = null;
  try {
    const summary = computeVdotTrainingSummary({ garminLogs: vdotSource.logs, today });
    if (summary) {
      vdot = summary.vdot;
      vdotLevel = summary.level;
      vdotHint = summary.levelHint;
      vdotSourceInfo = {
        lowSample: summary.lowSample,
        lowSampleBadge: summary.lowSampleBadge,
        basisLine: summary.basisLine,
        lowSampleNote: summary.lowSampleNote,
        analyzedRuns: summary.analyzedRuns,
        usedTreadmill: summary.usedTreadmill,
        outdoorRunCount: summary.outdoorRunCount,
        sourceDetail: summary.sourceDetail,
      };
    }
  } catch (error) {
    console.warn("[vdot-detail] vdot summary failed", error instanceof Error ? error.message : error);
  }

  // 수기 PB 기준 VDOT — 검증(세계기록 하한 등)을 통과한 PB만 사용해 별도 기준으로 보여 준다
  let pbVdot: VdotPbSummary | null = null;
  try {
    const pb = computePbVdot({
      pb5k: member.pb_5k ?? null,
      pb10k: member.pb_10k ?? null,
      pbHalf: member.pb_half ?? null,
      pbFull: member.pb_full ?? null,
    });
    if (pb) {
      pbVdot = {
        vdot: pb.vdot,
        vdotLabel: pb.vdotLabel,
        level: pb.level,
        predictions: pb.predictions.map((p) => ({
          key: p.key,
          label: p.key === "full" ? "풀" : p.label,
          time: formatRaceTime(p.seconds),
          pace: formatPace(p.paceSecPerKm),
        })),
        basisLine: formatPbBasisLine(pb),
        validCount: pb.validCount,
        excludedCount: pb.excludedCount,
      };
    }
  } catch (error) {
    console.warn("[vdot-detail] pb vdot failed", error instanceof Error ? error.message : error);
  }

  // 실제 가민 VO2 Max — 크루원 가민 기록 payload + 원스텝 가민 웰니스/활동 테이블 중 가장 최근 측정값
  let garminVo2Max: GarminVo2Max | null = pickLatestVo2Max(crewVo2Readings);
  try {
    const oneStepVo2 = await loadGarminVo2MaxFromOneStep(db, vdotSource.oneStepMemberIds);
    garminVo2Max = pickNewerVo2Max(oneStepVo2, garminVo2Max);
  } catch (error) {
    console.warn("[vdot-detail] garmin vo2max lookup failed", error instanceof Error ? error.message : error);
  }

  const runsWithHr = candidates.filter((r) => r.avgHr != null && r.maxHr != null).length;
  const defaultRunId = runs.find((r) => r.avgHr != null)?.id ?? runs[0]?.id ?? null;

  // ── 카르보넨(%HRR) VDOT 추정용 최근 90일 러닝 기록 ─────────────────────
  //  · crew_mileage_logs(raw_payload) 의 평균/최대 심박·케이던스·랩·고도
  //  · 원스텝 garmin_activities(가민 push 필드)의 평균/최대 심박·케이던스로 날짜·거리가 같은 기록을 보강한다.
  //  · 읽기 전용 — 어떤 테이블도 수정하지 않는다.
  let predictionRuns: KarvonenRun[] = [];
  let garminActs: GarminActRow[] = [];
  try {
    const filters: string[] = [];
    if (vdotSource.garminUserIds.length > 0) filters.push(`garmin_user_id.in.(${vdotSource.garminUserIds.join(",")})`);
    if (vdotSource.oneStepMemberIds.length > 0) filters.push(`member_id.in.(${vdotSource.oneStepMemberIds.join(",")})`);
    if (filters.length > 0) {
      const actRes = await db
        .from("garmin_activities")
        .select("summary_id, activity_type, start_time_utc, duration_seconds, distance_meters, avg_hr, max_hr, avg_cadence")
        .or(filters.join(","))
        .order("start_time_utc", { ascending: false })
        .limit(500);
      if (actRes.error) {
        console.warn("[vdot-detail] garmin_activities(enriched) lookup failed", actRes.error.message);
      } else {
        garminActs = (actRes.data as GarminActRow[] | null) ?? [];
      }
    }
  } catch (error) {
    console.warn("[vdot-detail] garmin_activities(enriched) lookup threw", error instanceof Error ? error.message : error);
  }
  try {
    const windowStart = addDaysToDateKey(today, -(KARVONEN_WINDOW_DAYS - 1));
    const actsByDate = new Map<string, GarminActRow[]>();
    for (const act of garminActs) {
      const dateKey = isoToKstDateKey(act.start_time_utc);
      if (!dateKey) continue;
      const list = actsByDate.get(dateKey) ?? [];
      list.push(act);
      actsByDate.set(dateKey, list);
    }
    const matchedActs = new Set<GarminActRow>();
    const out: KarvonenRun[] = [];
    for (const r of allRows) {
      const dateKey = String(r.activity_date ?? "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || dateKey < windowStart || dateKey > today) continue;
      const raw = (r.raw_payload && typeof r.raw_payload === "object" ? r.raw_payload : {}) as RawPayload;
      const rawType = String(raw.activityType ?? r.raw_activity_type ?? r.activity_type ?? "");
      if (!isRunningType(rawType, r.memo)) continue;
      const km = Number(r.distance_km);
      const sec = Math.round(Number(r.duration_seconds ?? raw.durationInSeconds ?? 0));
      if (!Number.isFinite(km) || km <= 0 || !Number.isFinite(sec) || sec <= 0) continue;
      const metrics = extractStickerMetricsFromRaw(raw);
      let avgHr = validHrValue(num(raw.averageHeartRateInBeatsPerMinute) ?? num(raw.averageHR));
      let maxHr = validHrValue(num(raw.maxHeartRateInBeatsPerMinute) ?? num(raw.maxHR));
      let cadenceSpm = normalizeCadenceSpm(num(raw.averageRunCadenceInStepsPerMinute) ?? metrics.cadenceSpm);
      let isTreadmill = /TREADMILL|INDOOR|VIRTUAL/.test(rawType.toUpperCase());
      // 같은 날짜·거리의 가민 활동 레코드를 찾아 두 가지를 한다:
      //  ① 비어 있는 심박·케이던스 보강  ② 이미 크루원 로그에 있는 활동이 중복 추가되지 않도록 matched 표시
      let best: GarminActRow | null = null;
      let bestDiff = Infinity;
      for (const act of actsByDate.get(dateKey) ?? []) {
        if (matchedActs.has(act)) continue;
        const akm = Number(act.distance_meters) / 1000;
        if (!Number.isFinite(akm) || akm <= 0) continue;
        const diff = Math.abs(akm - km);
        if (diff <= Math.max(0.1, km * 0.02) && diff < bestDiff) {
          best = act;
          bestDiff = diff;
        }
      }
      if (best) {
        matchedActs.add(best);
        if (avgHr == null) avgHr = validHrValue(best.avg_hr);
        if (maxHr == null) maxHr = validHrValue(best.max_hr);
        if (cadenceSpm == null) cadenceSpm = normalizeCadenceSpm(best.avg_cadence);
        if (/TREADMILL|INDOOR|VIRTUAL/.test(String(best.activity_type ?? "").toUpperCase())) isTreadmill = true;
      }
      out.push({
        id: r.id,
        dateKey,
        distanceKm: km,
        durationSec: sec,
        avgHr,
        maxHr,
        cadenceSpm,
        elevationGainM: metrics.elevationGainM,
        elevationLossM: metrics.elevationLossM,
        isTreadmill,
        laps: compactLaps(extractLapsFromRaw(raw)),
      });
    }
    // crew_mileage_logs 에 없는 가민 활동(원스텝 기록만 있는 경우)도 보탠다
    for (const act of garminActs) {
      if (matchedActs.has(act)) continue;
      if (classifyGarminRunningType(act.activity_type) === null) continue;
      const dateKey = isoToKstDateKey(act.start_time_utc);
      if (!dateKey || dateKey < windowStart || dateKey > today) continue;
      const km = Number(act.distance_meters) / 1000;
      const sec = Math.round(Number(act.duration_seconds ?? 0));
      if (!Number.isFinite(km) || km <= 0 || !Number.isFinite(sec) || sec <= 0) continue;
      out.push({
        id: `act-${act.summary_id ?? dateKey}`,
        dateKey,
        distanceKm: km,
        durationSec: sec,
        avgHr: validHrValue(act.avg_hr),
        maxHr: validHrValue(act.max_hr),
        cadenceSpm: normalizeCadenceSpm(act.avg_cadence),
        elevationGainM: null,
        elevationLossM: null,
        isTreadmill: /TREADMILL|INDOOR|VIRTUAL/.test(String(act.activity_type ?? "").toUpperCase()),
        laps: [],
      });
    }
    out.sort((a, b) => String(b.dateKey).localeCompare(String(a.dateKey)));
    predictionRuns = out.slice(0, 160);
  } catch (error) {
    console.warn("[vdot-detail] prediction runs build failed", error instanceof Error ? error.message : error);
  }

  // 가민 웰니스(원스텝)에 저장된 안정시 심박 — 현재 전 회원 미저장(null)이면 그대로 null
  let garminRestingHr: number | null = null;
  if (vdotSource.oneStepMemberIds.length > 0) {
    try {
      const wellRes = await db
        .from("garmin_wellness_daily")
        .select("resting_hr")
        .in("member_id", vdotSource.oneStepMemberIds)
        .not("resting_hr", "is", null)
        .order("metric_date", { ascending: false })
        .limit(5);
      if (wellRes.error) {
        console.warn("[vdot-detail] garmin_wellness_daily resting_hr lookup failed", wellRes.error.message);
      } else {
        for (const row of (wellRes.data as { resting_hr: number | string | null }[] | null) ?? []) {
          const v = Number(row.resting_hr);
          if (Number.isFinite(v) && v >= 30 && v <= 100) {
            garminRestingHr = Math.round(v);
            break;
          }
        }
      }
    } catch (error) {
      console.warn("[vdot-detail] garmin_wellness_daily resting_hr lookup threw", error instanceof Error ? error.message : error);
    }
  }

  // 기본 최대심박(사용자 설정이 없을 때)
  //  · 가민 기록에서 나온 "관측 최고 심박"(센서 스파이크 제외)이 나이 추정치보다 높으면 실측 최고를 쓴다
  //  · 그렇지 않으면 Tanaka(208 − 0.7 × 나이) 추정치, 나이도 없으면 관측 최고, 그것도 없으면 175
  const ageYears = ageYearsFromBirthDate6(member.birth_date6 ?? null, today);
  const observedHrClean = resolveObservedHrMax(predictionRuns);
  if (observedHrClean != null) maxObservedHr = observedHrClean;
  const tanaka = tanakaHrMax(ageYears);
  let defaultHrMax = KARVONEN_FALLBACK_HR_MAX;
  let defaultHrMaxSource: KarvonenHrMaxSource = "default";
  if (observedHrClean != null && (tanaka == null || observedHrClean > tanaka)) {
    defaultHrMax = observedHrClean;
    defaultHrMaxSource = "garmin_observed";
  } else if (tanaka != null) {
    defaultHrMax = tanaka;
    defaultHrMaxSource = "age_estimate";
  } else if (observedHrClean != null) {
    defaultHrMax = observedHrClean;
    defaultHrMaxSource = "garmin_observed";
  }
  defaultHrMax = clampHrMax(defaultHrMax);

  return {
    runs,
    vdot,
    vdotLevel,
    vdotHint,
    vdotSource: vdotSourceInfo,
    pbVdot,
    defaultRunId,
    defaultHrMax,
    defaultHrMaxSource,
    ageYears,
    garminMaxHr: maxObservedHr,
    isGarminConnected,
    garminVo2Max,
    predictionRuns,
    garminRestingHr,
    checklist: {
      pb5k: member.pb_5k ?? null,
      pb10k: member.pb_10k ?? null,
      pbHalf: member.pb_half ?? null,
      pbFull: member.pb_full ?? null,
      maxObservedHr,
      longRunCount: longRuns.length,
      longRunSummary,
      hasGarminLactate,
      treadmillRunCount,
      hasTreadmillSlope,
      runsWithHr,
    },
  };
}
