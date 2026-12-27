/**
 * 활동 파일(.FIT / .GPX) 파서 — 순수 TypeScript · 외부 의존성 0 · 서버/브라우저 공용
 *
 *  · 가민·애플워치·코로스·스트라바 등에서 내려받은 .fit / .gpx 파일을 읽어
 *    크루원 3장 기록 카드(개요 · 랩타임 · 차트·통계)와 공유 카드가 바로 읽는
 *    raw_payload(laps · routePoints · 심박 · 케이던스 · 고도 · 시작 시각)로 정규화한다.
 *  · 실제 측정값만 사용한다 — 값이 없으면 null, 추정해서 만들지 않는다.
 *  · GPX 는 DTD/엔티티를 해석하지 않는 스캔 파서(XXE 불가)이고,
 *    FIT 은 FIT 프로토콜 헤더·정의·압축 타임스탬프·CRC 를 직접 검증하는 바이너리 파서다.
 *  · `@/` 별칭 import 없이 단독으로 동작한다 (node --test 타입 스트리핑 · 브라우저 번들 공용).
 */

export const MAX_ACTIVITY_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_ACTIVITY_FILES_PER_UPLOAD = 20;
export const MAX_ACTIVITY_ROUTE_POINTS = 200;
const MAX_GPX_TRACKPOINTS = 200_000;
const MAX_FIT_RECORDS = 500_000;

export type ActivityFileKind = "fit" | "gpx";
export type FileActivityCategory = "OUTDOOR_RUN" | "TREADMILL_RUN" | "TRAIL_RUN" | "TRACK_RUN";

export type ParsedActivityLap = {
  index: number;
  distanceKm: number;
  durationSeconds: number;
  paceSecPerKm: number;
  avgHr: number | null;
  maxHr: number | null;
  elevationDiffM: number | null;
};

export type ParsedActivityFile = {
  kind: ActivityFileKind;
  fileName: string;
  fileSize: number;
  category: FileActivityCategory;
  rawActivityType: string;
  /** 활동 시작 시각 (UTC ISO) */
  startTimeUtc: string;
  /** 한국 시간(Asia/Seoul) 기준 활동 날짜 yyyy-MM-dd */
  activityDate: string;
  distanceKm: number;
  distanceMeters: number;
  durationSeconds: number;
  avgHr: number | null;
  maxHr: number | null;
  cadenceSpm: number | null;
  caloriesKcal: number | null;
  elevationGainM: number | null;
  elevationLossM: number | null;
  steps: number | null;
  /** 기록에 표시할 기기명 — "FIT 파일" / "GPX 파일" */
  deviceName: string;
  /** 메모 자리에 저장할 파일 이름 (원본 파일명) */
  memo: string;
  laps: ParsedActivityLap[];
  /** [lat, lng] 최대 200점 */
  routePoints: Array<[number, number]>;
  /** crew_mileage_logs.raw_payload 에 그대로 저장하는 구조 (기존 추출기 호환) */
  rawPayload: Record<string, unknown>;
};

export type ActivityFileParseResult =
  | { ok: true; activity: ParsedActivityFile }
  | { ok: false; error: string };

export type ActivityRoutePoint = [number, number];

/* ── 공통 수학 · 날짜 ─────────────────────────────────────────── */

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLng = (lng2 - lng1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** UTC epoch(ms) → KST 날짜 키 yyyy-MM-dd (서머타임 없는 UTC+9 고정) */
export function kstDateKeyFromUtcMs(ms: number): string {
  return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

export function roundKm(value: number): number {
  return Math.round(value * 100) / 100;
}

function round5(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}

function validHr(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const n = Math.round(value);
  return n > 30 && n < 260 ? n : null;
}

function validCadenceSpm(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value) || value <= 0) return null;
  // 가민 FIT 케이던스는 분당 스트라이드(예: 85) → spm 은 ×2 (170). 이미 spm 이면 그대로.
  const spm = value < 110 ? value * 2 : value;
  const rounded = Math.round(spm);
  return rounded >= 100 && rounded <= 260 ? rounded : null;
}

/** 균등 리샘플 — points.length <= max 면 그대로, 아니면 양 끝을 포함해 균등 추출 */
export function sampleRoutePoints(
  points: ReadonlyArray<ActivityRoutePoint>,
  max = MAX_ACTIVITY_ROUTE_POINTS,
): Array<[number, number]> {
  if (points.length < 2) return [];
  const out: Array<[number, number]> = [];
  if (points.length <= max) {
    for (const p of points) out.push([round5(p[0]), round5(p[1])]);
    return out;
  }
  for (let i = 0; i < max; i += 1) {
    const idx = Math.round((i * (points.length - 1)) / (max - 1));
    const p = points[idx];
    out.push([round5(p[0]), round5(p[1])]);
  }
  return out;
}

/* ── GPX 파서 ────────────────────────────────────────────────── */

type GpxPoint = {
  lat: number;
  lng: number;
  ele: number | null;
  timeMs: number | null;
  hr: number | null;
  cad: number | null;
};

type TrackSample = {
  lat: number;
  lng: number;
  cumM: number;
  timeMs: number | null;
  hr: number | null;
  ele: number | null;
};

function parseIsoTimeMs(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  // GPX 시각은 UTC(Z)가 표준 — 시간대 표기가 없는 값은 UTC 로 해석한다.
  const withTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text}Z`;
  const ms = Date.parse(withTz);
  return Number.isFinite(ms) ? ms : null;
}

function classifyFromText(...values: Array<string | null | undefined>): FileActivityCategory | null {
  const joined = values.filter(Boolean).join(" ").toUpperCase();
  if (!joined.trim()) return null;
  if (/(^|[^A-Z])(CYCL|BIKE|RIDE|SWIM|WALK|HIK|YOGA|STRENGTH|PADDLE|SUP|SKI|ROW)/i.test(joined)) return null;
  if (/TREADMILL|INDOOR|VIRTUAL|실내/.test(joined)) return "TREADMILL_RUN";
  if (/TRAIL|트레일/.test(joined)) return "TRAIL_RUN";
  if (/TRACK|트랙/.test(joined)) return "TRACK_RUN";
  return "OUTDOOR_RUN";
}

function parseGpxNumber(raw: string | undefined | null): number | null {
  if (raw == null) return null;
  const n = Number(String(raw).trim());
  return Number.isFinite(n) ? n : null;
}

function parseGpxTrackpoints(text: string, tag: "trkpt" | "rtept"): { points: GpxPoint[]; truncated: boolean } {
  const re = new RegExp(`<${tag}\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/${tag}>)`, "gi");
  const points: GpxPoint[] = [];
  let truncated = false;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (points.length >= MAX_GPX_TRACKPOINTS) {
      truncated = true;
      break;
    }
    const attrs = m[1] ?? "";
    const body = m[2] ?? "";
    const latM = /\blat\s*=\s*["']\s*([-+]?\d+(?:\.\d+)?)\s*["']/i.exec(attrs);
    const lonM = /\b(?:lon|lng)\s*=\s*["']\s*([-+]?\d+(?:\.\d+)?)\s*["']/i.exec(attrs);
    const lat = parseGpxNumber(latM?.[1]);
    const lng = parseGpxNumber(lonM?.[1]);
    if (lat == null || lng == null || lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;

    const eleM = /<ele\b[^>]*>\s*([-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)\s*<\/ele>/i.exec(body);
    const timeM = /<time\b[^>]*>\s*([^<]+?)\s*<\/time>/i.exec(body);
    const hrM = /<(?:[A-Za-z0-9_-]+:)?hr\b[^>]*>\s*(\d+(?:\.\d+)?)\s*<\/(?:[A-Za-z0-9_-]+:)?hr>/i.exec(body);
    const cadM = /<(?:[A-Za-z0-9_-]+:)?cad\b[^>]*>\s*(\d+(?:\.\d+)?)\s*<\/(?:[A-Za-z0-9_-]+:)?cad>/i.exec(body);
    const hr = parseGpxNumber(hrM?.[1]);
    points.push({
      lat,
      lng,
      ele: parseGpxNumber(eleM?.[1]),
      timeMs: timeM ? parseIsoTimeMs(timeM[1]) : null,
      hr: validHr(hr),
      cad: parseGpxNumber(cadM?.[1]),
    });
  }
  return { points, truncated };
}

function interpolateTimeAt(timed: TrackSample[], targetM: number): number | null {
  if (timed.length < 2) return null;
  if (targetM <= timed[0].cumM) return timed[0].timeMs;
  const last = timed[timed.length - 1];
  if (targetM >= last.cumM) return last.timeMs;
  let lo = 0;
  let hi = timed.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (timed[mid].cumM <= targetM) lo = mid;
    else hi = mid;
  }
  const a = timed[lo];
  const b = timed[hi];
  if (a.timeMs == null || b.timeMs == null) return null;
  const span = b.cumM - a.cumM;
  if (span <= 0) return a.timeMs;
  const ratio = (targetM - a.cumM) / span;
  return a.timeMs + (b.timeMs - a.timeMs) * ratio;
}

function hrStatsForRange(
  timed: TrackSample[],
  startM: number,
  endM: number,
  isLast: boolean,
): { avgHr: number | null; maxHr: number | null } {
  let sum = 0;
  let count = 0;
  let max = 0;
  for (const s of timed) {
    const inRange = isLast ? s.cumM >= startM - 0.001 && s.cumM <= endM + 0.001 : s.cumM >= startM - 0.001 && s.cumM < endM - 0.001;
    if (!inRange || s.hr == null) continue;
    sum += s.hr;
    count += 1;
    if (s.hr > max) max = s.hr;
  }
  return { avgHr: count > 0 ? Math.round(sum / count) : null, maxHr: count > 0 ? max : null };
}

function elevationDiffForRange(timed: TrackSample[], startM: number, endM: number, isLast: boolean): number | null {
  let first: number | null = null;
  let last: number | null = null;
  for (const s of timed) {
    const inRange = isLast ? s.cumM >= startM - 0.001 && s.cumM <= endM + 0.001 : s.cumM >= startM - 0.001 && s.cumM < endM - 0.001;
    if (!inRange || s.ele == null) continue;
    if (first == null) first = s.ele;
    last = s.ele;
  }
  if (first == null || last == null) return null;
  return Math.round(last - first);
}

/** 1km 단위 랩 분할 — 실제 거리 누적값과 시각 보간으로 계산한다 (추정치 없음) */
export function buildKmSplits(samples: TrackSample[], totalMeters: number): ParsedActivityLap[] {
  const timed = samples.filter((s) => s.timeMs != null && Number.isFinite(s.timeMs));
  if (timed.length < 2 || totalMeters <= 0) return [];
  const laps: ParsedActivityLap[] = [];
  let startM = 0;
  let index = 1;
  while (startM < totalMeters - 0.001) {
    const remaining = totalMeters - startM;
    const isLastRemainder = remaining <= 1000;
    // 마지막 자투리가 50m 미만이면 버린다 (1랩도 없을 때는 유지)
    if (!isLastRemainder || remaining >= 50 || index === 1) {
      const endM = isLastRemainder ? totalMeters : startM + 1000;
      const startT = interpolateTimeAt(timed, startM);
      const endT = interpolateTimeAt(timed, endM);
      if (startT != null && endT != null) {
        const durSec = Math.round((endT - startT) / 1000);
        const distKm = (endM - startM) / 1000;
        if (durSec > 0 && distKm > 0.001) {
          const { avgHr, maxHr } = hrStatsForRange(timed, startM, endM, isLastRemainder);
          laps.push({
            index,
            distanceKm: Math.round(distKm * 1000) / 1000,
            durationSeconds: durSec,
            paceSecPerKm: durSec / distKm,
            avgHr,
            maxHr,
            elevationDiffM: elevationDiffForRange(timed, startM, endM, isLastRemainder),
          });
          index += 1;
        }
      }
      startM = endM;
    } else {
      break;
    }
    if (index > 500) break;
  }
  return laps;
}

function parseGpx(bytes: Uint8Array, fileName: string): ActivityFileParseResult {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^\uFEFF/, "");
  if (!/<gpx\b/i.test(text)) {
    return { ok: false, error: "GPX 파일 형식이 올바르지 않습니다. (.gpx 루트 태그가 없어요)" };
  }
  if (/<!ENTITY/i.test(text)) {
    return { ok: false, error: "GPX 파일에 허용되지 않는 엔티티 선언(<!ENTITY>)이 포함되어 있습니다." };
  }

  let { points, truncated } = parseGpxTrackpoints(text, "trkpt");
  if (points.length === 0) {
    const alt = parseGpxTrackpoints(text, "rtept");
    points = alt.points;
    truncated = alt.truncated;
  }
  if (truncated) {
    return { ok: false, error: "트랙포인트가 너무 많아 처리할 수 없습니다 (최대 200,000개)." };
  }
  if (points.length < 2) {
    return { ok: false, error: "경로 좌표(트랙포인트)가 2개 미만이라 거리·경로를 계산할 수 없습니다." };
  }

  // 운동 종목 — <type> 태그(있으면) 와 파일명으로 판단한다.
  const typeMatches = Array.from(text.matchAll(/<type\b[^>]*>\s*([^<]+?)\s*<\/type>/gi)).map((m) => m[1]);
  const typeText = typeMatches.join(" ");
  if (typeText && /CYCL|BIKE|RIDE|SWIM|WALK|HIK|YOGA|STRENGTH|PADDLE|SKI|ROW/i.test(typeText) && !/RUN/i.test(typeText)) {
    return {
      ok: false,
      error: `러닝 활동이 아닌 파일입니다 (종목: ${typeText.trim().slice(0, 30)}). 러닝 기록만 올릴 수 있어요.`,
    };
  }
  const category = classifyFromText(typeText, fileName) ?? "OUTDOOR_RUN";
  const rawActivityType = typeText.trim() ? typeText.trim().slice(0, 40) : category;

  // 누적 거리 + 시간 + 심박/고도 샘플
  const samples: TrackSample[] = [];
  let cumM = 0;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    if (i > 0) {
      const prev = points[i - 1];
      const d = haversineMeters(prev.lat, prev.lng, p.lat, p.lng);
      // 좌표 튐·중복점(같은 위치)은 0m 로 잡힌다 — 그대로 누적.
      cumM += Number.isFinite(d) ? d : 0;
    }
    samples.push({ lat: p.lat, lng: p.lng, cumM, timeMs: p.timeMs, hr: p.hr, ele: p.ele });
  }
  const totalMeters = cumM;
  if (totalMeters < 1) {
    return { ok: false, error: "이 파일의 이동 거리가 0m입니다. GPS 경로가 있는 러닝 파일을 올려 주세요." };
  }

  const timedPoints = points.filter((p) => p.timeMs != null);
  if (timedPoints.length < 2) {
    return {
      ok: false,
      error: "시간 정보(<time>)가 없어 날짜·운동 시간을 계산할 수 없습니다. 시간이 포함된 GPX 파일을 올려 주세요.",
    };
  }
  const startMs = Math.min(...timedPoints.map((p) => p.timeMs as number));
  const endMs = Math.max(...timedPoints.map((p) => p.timeMs as number));
  const durationSec = Math.round((endMs - startMs) / 1000);
  if (!(durationSec > 0)) {
    return { ok: false, error: "운동 시간이 0초로 계산되어 저장할 수 없습니다." };
  }

  let hrSum = 0;
  let hrCount = 0;
  let hrMax = 0;
  let cadSum = 0;
  let cadCount = 0;
  for (const p of points) {
    if (p.hr != null) {
      hrSum += p.hr;
      hrCount += 1;
      if (p.hr > hrMax) hrMax = p.hr;
    }
    if (p.cad != null && p.cad > 0 && p.cad < 400) {
      cadSum += p.cad;
      cadCount += 1;
    }
  }
  const avgHr = hrCount > 0 ? Math.round(hrSum / hrCount) : null;
  const maxHr = hrCount > 0 ? validHr(hrMax) : null;
  // GPX 케이던스는 보통 spm(예: 172). 추출기와 같은 기준(100~260)으로 검증한다.
  const cadRaw = cadCount > 0 ? cadSum / cadCount : null;
  const cadenceSpm = validCadenceSpm(cadRaw);

  let elevGain = 0;
  let elevLoss = 0;
  let elevCount = 0;
  let prevEle: number | null = null;
  for (const p of points) {
    if (p.ele == null) continue;
    elevCount += 1;
    if (prevEle != null) {
      const diff = p.ele - prevEle;
      if (diff > 0) elevGain += diff;
      else elevLoss += -diff;
    }
    prevEle = p.ele;
  }
  const elevationGainM = elevCount >= 2 && elevGain > 0 ? Math.round(elevGain) : null;
  const elevationLossM = elevCount >= 2 && elevLoss > 0 ? Math.round(elevLoss) : null;

  const laps = buildKmSplits(samples, totalMeters);
  const routePoints = sampleRoutePoints(
    points.map((p) => [p.lat, p.lng] as ActivityRoutePoint),
    MAX_ACTIVITY_ROUTE_POINTS,
  );
  const distanceKm = roundKm(totalMeters / 1000);
  if (distanceKm <= 0) {
    return { ok: false, error: "이 파일의 이동 거리가 0m입니다." };
  }

  const activity: ParsedActivityFile = {
    kind: "gpx",
    fileName,
    fileSize: bytes.length,
    category,
    rawActivityType,
    startTimeUtc: new Date(startMs).toISOString(),
    activityDate: kstDateKeyFromUtcMs(startMs),
    distanceKm,
    distanceMeters: Math.round(totalMeters * 10) / 10,
    durationSeconds: durationSec,
    avgHr,
    maxHr,
    cadenceSpm,
    caloriesKcal: null,
    elevationGainM,
    elevationLossM,
    steps: null,
    deviceName: "GPX 파일",
    memo: fileName.slice(0, 120),
    laps,
    routePoints,
    rawPayload: {},
  };
  activity.rawPayload = buildActivityRawPayload(activity);
  return { ok: true, activity };
}

/* ── FIT 파서 (FIT Protocol 2.0 바이너리) ────────────────────── */

const FIT_EPOCH_UNIX_OFFSET = 631_065_600; // 1989-12-31T00:00:00Z (unix seconds)
const FIT_SEMICIRCLE_TO_DEG = 180 / 2 ** 31;
const FIT_CRC_TABLE = [
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000,
  0x9c01, 0x8801, 0x4400,
];

function fitCrc16(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0;
  for (let i = start; i < end; i += 1) {
    const b = bytes[i];
    let tmp = FIT_CRC_TABLE[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ FIT_CRC_TABLE[b & 0xf];
    tmp = FIT_CRC_TABLE[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ FIT_CRC_TABLE[(b >> 4) & 0xf];
  }
  return crc & 0xffff;
}

type FitFieldDef = { num: number; size: number; baseType: number };
type FitMessageDef = {
  global: number;
  little: boolean;
  fields: FitFieldDef[];
  devSize: number;
  dataSize: number;
};

type FitRecord = {
  timestamp: number | null;
  lat: number | null;
  lng: number | null;
  distM: number | null;
  hr: number | null;
  cadence: number | null;
  fractionalCadence: number | null;
  altitudeM: number | null;
  speedMps: number | null;
};

function readFitBase(dv: DataView, offset: number, size: number, baseTypeByte: number, little: boolean): number | null {
  const type = baseTypeByte & 0x1f;
  if (size <= 0) return null;
  try {
    switch (type) {
      case 0: {
        const v = dv.getUint8(offset);
        return v === 0xff ? null : v;
      }
      case 1: {
        const v = dv.getInt8(offset);
        return v === 0x7f ? null : v;
      }
      case 2: {
        const v = dv.getUint8(offset);
        return v === 0xff ? null : v;
      }
      case 3: {
        if (size < 2) return null;
        const v = dv.getInt16(offset, little);
        return v === 0x7fff ? null : v;
      }
      case 4: {
        if (size < 2) return null;
        const v = dv.getUint16(offset, little);
        return v === 0xffff ? null : v;
      }
      case 5: {
        if (size < 4) return null;
        const v = dv.getInt32(offset, little);
        return v === 0x7fffffff ? null : v;
      }
      case 6: {
        if (size < 4) return null;
        const v = dv.getUint32(offset, little);
        return v === 0xffffffff ? null : v;
      }
      case 8: {
        if (size < 4) return null;
        const v = dv.getFloat32(offset, little);
        return Number.isFinite(v) ? v : null;
      }
      case 9: {
        if (size < 8) return null;
        const v = dv.getFloat64(offset, little);
        return Number.isFinite(v) ? v : null;
      }
      case 10: {
        const v = dv.getUint8(offset);
        return v === 0 ? null : v;
      }
      case 11: {
        if (size < 2) return null;
        const v = dv.getUint16(offset, little);
        return v === 0 ? null : v;
      }
      case 12: {
        if (size < 4) return null;
        const v = dv.getUint32(offset, little);
        return v === 0 ? null : v;
      }
      case 13: {
        return dv.getUint8(offset);
      }
      case 14:
      case 15:
      case 16:
        return null; // 64비트 정수 필드는 이 파서가 쓰지 않는다
      default:
        return null; // string(7) 등
    }
  } catch {
    return null;
  }
}

function fitEpochToUtcMs(fitSeconds: number): number {
  return (fitSeconds + FIT_EPOCH_UNIX_OFFSET) * 1000;
}

const FIT_SPORT_LABEL_KO: Record<number, string> = {
  2: "사이클",
  3: "전환",
  4: "피트니스 장비",
  5: "수영",
  6: "농구",
  7: "축구",
  8: "테니스",
  9: "미식축구",
  10: "트레이닝",
  11: "걷기",
  12: "크로스컨트리 스키",
  13: "알파인 스키",
  14: "스노보드",
  15: "조정",
  16: "등산",
  17: "하이킹",
  18: "멀티스포츠",
  19: "패들링",
  20: "승마",
  21: "골프",
  22: "헌팅",
  23: "낚시",
  25: "스노클링",
  26: "경마",
  27: "카약",
  28: "세일링",
  29: "아이스스케이팅",
  37: "패들보드(SUP)",
};

function parseFit(bytes: Uint8Array, fileName: string): ActivityFileParseResult {
  if (bytes.length < 14) {
    return { ok: false, error: "FIT 파일이 손상되었습니다 (파일이 너무 짧습니다)." };
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = bytes[0];
  const dataSize = dv.getUint32(4, true);
  const dataType = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if ((headerSize !== 12 && headerSize !== 14) || dataType !== ".FIT") {
    return { ok: false, error: "FIT 파일 형식이 올바르지 않습니다 (헤더의 .FIT 서명을 확인할 수 없어요)." };
  }
  const dataEnd = headerSize + dataSize;
  if (dataEnd > bytes.length || dataEnd <= headerSize) {
    return { ok: false, error: "FIT 파일이 손상되었습니다 (데이터 크기가 파일 길이와 맞지 않습니다)." };
  }
  // 14바이트 헤더의 헤더 CRC 검증 (값이 0이면 생략된 파일도 있음)
  if (headerSize === 14) {
    const headerCrc = dv.getUint16(12, true);
    if (headerCrc !== 0 && fitCrc16(bytes, 0, 12) !== headerCrc) {
      return { ok: false, error: "FIT 파일이 손상되었습니다 (헤더 CRC 불일치)." };
    }
  }
  // 파일 CRC 검증 — 데이터 뒤 2바이트가 남아 있으면 검사한다.
  if (dataEnd + 2 <= bytes.length) {
    const storedCrc = dv.getUint16(dataEnd, true);
    const computedCrc = fitCrc16(bytes, 0, dataEnd);
    if (storedCrc !== 0 && storedCrc !== computedCrc) {
      return { ok: false, error: "FIT 파일이 손상되었습니다 (파일 CRC 불일치)." };
    }
  }

  const defs: Array<FitMessageDef | undefined> = [];
  let pos = headerSize;
  let lastTimestamp: number | null = null;
  const records: FitRecord[] = [];
  const lapRows: Array<Record<number, number | null>> = [];
  let sessionRow: Record<number, number | null> | null = null;
  const sportRows: Record<number, number | null>[] = [];

  while (pos < dataEnd) {
    const headerByte = bytes[pos];
    pos += 1;

    if (headerByte & 0x80) {
      // 압축 타임스탬프 헤더
      const localType = (headerByte >> 5) & 0x03;
      const offset = headerByte & 0x1f;
      const def = defs[localType];
      if (!def) return { ok: false, error: "FIT 파일이 손상되었습니다 (압축 레코드의 정의를 찾을 수 없습니다)." };
      if (lastTimestamp == null) return { ok: false, error: "FIT 파일이 손상되었습니다 (압축 타임스탬프 기준 시각이 없습니다)." };
      const prevOffset = lastTimestamp & 0x1f;
      const ts: number = lastTimestamp - prevOffset + offset + (offset < prevOffset ? 0x20 : 0);
      lastTimestamp = ts;
      if (def.global === 20) {
        if (records.length >= MAX_FIT_RECORDS) {
          return { ok: false, error: "FIT 레코드가 너무 많아 처리할 수 없습니다 (최대 500,000개)." };
        }
        // 압축 헤더 레코드는 정의에 timestamp 필드가 없으므로 필드만 읽는다.
        const values = readFitFields(dv, pos, def);
        records.push(buildFitRecord(values, ts));
      }
      pos += def.dataSize;
      continue;
    }

    if (headerByte & 0x40) {
      // 정의 메시지
      if (pos + 5 > dataEnd) return { ok: false, error: "FIT 파일이 손상되었습니다 (정의 메시지가 잘렸습니다)." };
      const localType = headerByte & 0x0f;
      const hasDevData = (headerByte & 0x20) !== 0;
      const little = bytes[pos + 1] === 0;
      const global = dv.getUint16(pos + 2, little);
      const numFields = bytes[pos + 4];
      const fieldsStart = pos + 5;
      if (fieldsStart + numFields * 3 > dataEnd) {
        return { ok: false, error: "FIT 파일이 손상되었습니다 (정의 필드가 잘렸습니다)." };
      }
      const fields: FitFieldDef[] = [];
      let dataSizeOfFields = 0;
      for (let i = 0; i < numFields; i += 1) {
        const o = fieldsStart + i * 3;
        const f: FitFieldDef = { num: bytes[o], size: bytes[o + 1], baseType: bytes[o + 2] };
        fields.push(f);
        dataSizeOfFields += f.size;
      }
      let devSize = 0;
      let defLen = 5 + numFields * 3;
      if (hasDevData) {
        const ndPos = fieldsStart + numFields * 3;
        if (ndPos + 1 > dataEnd) return { ok: false, error: "FIT 파일이 손상되었습니다 (개발자 필드 정의가 잘렸습니다)." };
        const numDev = bytes[ndPos];
        if (ndPos + 1 + numDev * 3 > dataEnd) {
          return { ok: false, error: "FIT 파일이 손상되었습니다 (개발자 필드 정의가 잘렸습니다)." };
        }
        for (let i = 0; i < numDev; i += 1) devSize += bytes[ndPos + 1 + i * 3 + 1];
        defLen += 1 + numDev * 3;
      }
      defs[localType] = { global, little, fields, devSize, dataSize: dataSizeOfFields + devSize };
      pos += defLen;
      continue;
    }

    // 데이터 메시지
    const localType = headerByte & 0x0f;
    const def = defs[localType];
    if (!def) return { ok: false, error: "FIT 파일이 손상되었습니다 (알 수 없는 레코드 정의입니다)." };
    if (pos + def.dataSize > dataEnd) {
      return { ok: false, error: "FIT 파일이 손상되었습니다 (레코드 데이터가 잘렸습니다)." };
    }
    const values = readFitFields(dv, pos, def);
    pos += def.dataSize;
    const ts = typeof values[253] === "number" ? (values[253] as number) : null;
    if (ts != null) lastTimestamp = ts;

    if (def.global === 20) {
      if (records.length >= MAX_FIT_RECORDS) {
        return { ok: false, error: "FIT 레코드가 너무 많아 처리할 수 없습니다 (최대 500,000개)." };
      }
      records.push(buildFitRecord(values, ts));
    } else if (def.global === 19) {
      lapRows.push(values);
    } else if (def.global === 18) {
      sessionRow = values;
    } else if (def.global === 12) {
      sportRows.push(values);
    }
  }

  // ── 세션 · 종목 ──
  const session = sessionRow as Record<number, number | null> | null;
  const sportRaw = session?.[5] ?? lapRows[0]?.[25] ?? sportRows[0]?.[0] ?? null;
  if (sportRaw != null && sportRaw !== 1) {
    const label = FIT_SPORT_LABEL_KO[sportRaw] ?? `종목 코드 ${sportRaw}`;
    return { ok: false, error: `러닝 활동이 아닌 파일입니다 (종목: ${label}). 러닝 기록만 올릴 수 있어요.` };
  }
  if (sportRaw == null) {
    return { ok: false, error: "러닝 활동인지 확인할 수 없는 FIT 파일입니다 (종목 정보가 없습니다)." };
  }
  const subSport = session?.[6] ?? lapRows[0]?.[39] ?? null;
  const category: FileActivityCategory =
    subSport === 1 ? "TREADMILL_RUN" : subSport === 3 ? "TRAIL_RUN" : subSport === 4 ? "TRACK_RUN" : "OUTDOOR_RUN";
  const rawActivityType = `FIT_RUNNING${subSport != null ? `:${subSport}` : ""}`;

  // ── 시작 시각 · 거리 · 시간 ──
  const sessionStart = typeof session?.[2] === "number" ? (session[2] as number) : null;
  const recordTimes = records.map((r) => r.timestamp).filter((t): t is number => t != null && t > 0);
  const firstRecordTs = recordTimes.length > 0 ? Math.min(...recordTimes) : null;
  const lastRecordTs = recordTimes.length > 0 ? Math.max(...recordTimes) : null;
  const startFitSec = sessionStart ?? firstRecordTs;
  if (startFitSec == null || startFitSec <= 0) {
    return { ok: false, error: "활동 시작 시각 정보가 없어 날짜를 계산할 수 없습니다." };
  }
  const startMs = fitEpochToUtcMs(startFitSec);

  // 누적 거리(m) — 세션 total_distance → 마지막 record distance → GPS haversine
  let totalMeters: number | null = null;
  if (typeof session?.[9] === "number" && (session[9] as number) > 0) totalMeters = (session[9] as number) / 100;
  if (totalMeters == null && lapRows.length > 0) {
    const lapDist = lapRows.reduce((s, l) => s + (typeof l[9] === "number" ? (l[9] as number) / 100 : 0), 0);
    if (lapDist > 0) totalMeters = lapDist;
  }
  if (totalMeters == null) {
    const recDists = records.map((r) => r.distM).filter((d): d is number => d != null && d >= 0);
    if (recDists.length > 0) {
      const lastDist = Math.max(...recDists);
      if (lastDist > 0) totalMeters = lastDist;
    }
  }
  const gpsTrack = buildFitGpsTrack(records);
  if (totalMeters == null && gpsTrack.length >= 2) {
    totalMeters = gpsTrack[gpsTrack.length - 1].cumM;
  }
  if (totalMeters == null || !(totalMeters >= 1)) {
    return { ok: false, error: "이 파일의 이동 거리가 0m입니다. 거리·GPS 데이터가 있는 러닝 파일을 올려 주세요." };
  }

  // 운동 시간(초)
  let durationSeconds: number | null = null;
  const timerRaw = typeof session?.[8] === "number" ? (session[8] as number) : null;
  const elapsedRaw = typeof session?.[7] === "number" ? (session[7] as number) : null;
  if (timerRaw != null && timerRaw > 0) durationSeconds = Math.round(timerRaw / 1000);
  else if (elapsedRaw != null && elapsedRaw > 0) durationSeconds = Math.round(elapsedRaw / 1000);
  else if (firstRecordTs != null && lastRecordTs != null && lastRecordTs > firstRecordTs) {
    durationSeconds = lastRecordTs - firstRecordTs;
  }
  if (durationSeconds == null || !(durationSeconds > 0)) {
    return { ok: false, error: "운동 시간이 0초로 계산되어 저장할 수 없습니다." };
  }

  // ── 심박 · 케이던스 · 칼로리 · 고도 ──
  let recHrSum = 0;
  let recHrCount = 0;
  let recHrMax = 0;
  for (const r of records) {
    if (r.hr != null) {
      recHrSum += r.hr;
      recHrCount += 1;
      if (r.hr > recHrMax) recHrMax = r.hr;
    }
  }
  const avgHr = validHr(typeof session?.[16] === "number" ? (session[16] as number) : recHrCount > 0 ? recHrSum / recHrCount : null);
  const maxHr = validHr(
    typeof session?.[17] === "number" ? (session[17] as number) : recHrCount > 0 ? recHrMax : null,
  );

  let cadenceSpm: number | null = null;
  if (typeof session?.[18] === "number" && (session[18] as number) > 0) {
    cadenceSpm = validCadenceSpm(session[18] as number);
  }
  if (cadenceSpm == null) {
    let cadSum = 0;
    let cadCount = 0;
    for (const r of records) {
      if (r.cadence != null && r.cadence > 0) {
        cadSum += r.cadence + (r.fractionalCadence != null ? r.fractionalCadence / 128 : 0);
        cadCount += 1;
      }
    }
    if (cadCount > 0) cadenceSpm = validCadenceSpm(cadSum / cadCount);
  }
  const caloriesKcal =
    typeof session?.[11] === "number" && (session[11] as number) > 0 ? Math.round(session[11] as number) : null;
  const ascentRaw = typeof session?.[22] === "number" ? (session[22] as number) : null;
  const descentRaw = typeof session?.[23] === "number" ? (session[23] as number) : null;
  const elevationGainM = ascentRaw != null && ascentRaw > 0 ? Math.round(ascentRaw) : null;
  const elevationLossM = descentRaw != null && descentRaw > 0 ? Math.round(descentRaw) : null;

  // ── 랩 — FIT lap 메시지 우선, 없으면 km 분할 계산 ──
  const laps: ParsedActivityLap[] = [];
  for (const l of lapRows) {
    const distM = typeof l[9] === "number" ? (l[9] as number) / 100 : 0;
    const timerS = typeof l[8] === "number" ? (l[8] as number) / 1000 : typeof l[7] === "number" ? (l[7] as number) / 1000 : 0;
    const dur = Math.round(timerS);
    if (!(distM > 0) || !(dur > 0)) continue;
    const distKm = distM / 1000;
    const asc = typeof l[21] === "number" ? (l[21] as number) : null;
    const desc = typeof l[22] === "number" ? (l[22] as number) : null;
    laps.push({
      index: laps.length + 1,
      distanceKm: Math.round(distKm * 1000) / 1000,
      durationSeconds: dur,
      paceSecPerKm: dur / distKm,
      avgHr: validHr(typeof l[15] === "number" ? (l[15] as number) : null),
      maxHr: validHr(typeof l[16] === "number" ? (l[16] as number) : null),
      elevationDiffM: asc != null || desc != null ? Math.round((asc ?? 0) - (desc ?? 0)) : null,
    });
  }
  let finalLaps = laps;
  if (finalLaps.length === 0) {
    // record 누적 거리(또는 GPS) 로 km 랩 계산
    const track = buildFitDistanceTrack(records, gpsTrack, totalMeters);
    finalLaps = buildKmSplits(track, totalMeters);
  }

  // ── GPS 경로 ──
  const routePoints = sampleRoutePoints(
    gpsTrack.map((p) => [p.lat, p.lng] as ActivityRoutePoint),
    MAX_ACTIVITY_ROUTE_POINTS,
  );
  const distanceKm = roundKm(totalMeters / 1000);
  if (distanceKm <= 0) {
    return { ok: false, error: "이 파일의 이동 거리가 0m입니다." };
  }

  const activity: ParsedActivityFile = {
    kind: "fit",
    fileName,
    fileSize: bytes.length,
    category,
    rawActivityType,
    startTimeUtc: new Date(startMs).toISOString(),
    activityDate: kstDateKeyFromUtcMs(startMs),
    distanceKm,
    distanceMeters: Math.round(totalMeters * 10) / 10,
    durationSeconds,
    avgHr,
    maxHr,
    cadenceSpm,
    caloriesKcal,
    elevationGainM,
    elevationLossM,
    steps: null,
    deviceName: "FIT 파일",
    memo: fileName.slice(0, 120),
    laps: finalLaps,
    routePoints,
    rawPayload: {},
  };
  activity.rawPayload = buildActivityRawPayload(activity);
  return { ok: true, activity };
}

function readFitFields(dv: DataView, pos: number, def: FitMessageDef): Record<number, number | null> {
  const values: Record<number, number | null> = {};
  let p = pos;
  for (const f of def.fields) {
    values[f.num] = readFitBase(dv, p, f.size, f.baseType, def.little);
    p += f.size;
  }
  return values;
}

function buildFitRecord(values: Record<number, number | null>, ts: number | null): FitRecord {
  const latRaw = typeof values[0] === "number" ? (values[0] as number) : null;
  const lngRaw = typeof values[1] === "number" ? (values[1] as number) : null;
  let lat: number | null = null;
  let lng: number | null = null;
  if (latRaw != null && lngRaw != null) {
    const la = latRaw * FIT_SEMICIRCLE_TO_DEG;
    const lo = lngRaw * FIT_SEMICIRCLE_TO_DEG;
    // (0,0) 은 GPS 미수신 기본값 — 유효 좌표로 쓰지 않는다.
    if (la >= -90 && la <= 90 && lo >= -180 && lo <= 180 && !(Math.abs(la) < 1e-6 && Math.abs(lo) < 1e-6)) {
      lat = la;
      lng = lo;
    }
  }
  const altitudeRaw = typeof values[78] === "number" ? (values[78] as number) : typeof values[2] === "number" ? (values[2] as number) : null;
  const speedRaw = typeof values[73] === "number" ? (values[73] as number) : typeof values[6] === "number" ? (values[6] as number) : null;
  const distanceRaw = typeof values[5] === "number" ? (values[5] as number) : null;
  return {
    timestamp: ts,
    lat,
    lng,
    distM: distanceRaw != null ? distanceRaw / 100 : null,
    hr: validHr(typeof values[3] === "number" ? (values[3] as number) : null),
    cadence: typeof values[4] === "number" ? (values[4] as number) : null,
    fractionalCadence: typeof values[53] === "number" ? (values[53] as number) : null,
    altitudeM: altitudeRaw != null ? altitudeRaw / 5 - 500 : null,
    speedMps: speedRaw != null ? speedRaw / 1000 : null,
  };
}

type FitGpsPoint = { lat: number; lng: number; cumM: number; timeMs: number | null; hr: number | null; ele: number | null };

function buildFitGpsTrack(records: FitRecord[]): FitGpsPoint[] {
  const out: FitGpsPoint[] = [];
  let cumM = 0;
  let prev: FitRecord | null = null;
  for (const r of records) {
    if (r.lat == null || r.lng == null) continue;
    if (prev) cumM += haversineMeters(prev.lat!, prev.lng!, r.lat, r.lng);
    out.push({
      lat: r.lat,
      lng: r.lng,
      cumM,
      timeMs: r.timestamp != null ? fitEpochToUtcMs(r.timestamp) : null,
      hr: r.hr,
      ele: r.altitudeM,
    });
    prev = r;
  }
  return out;
}

/** km 분할용 트랙 — record 누적 distance(m) 가 있으면 그것을, 없으면 GPS 누적 거리를 쓴다 */
function buildFitDistanceTrack(records: FitRecord[], gps: FitGpsPoint[], totalMeters: number): TrackSample[] {
  const hasDist = records.some((r) => r.distM != null && r.distM > 0);
  const out: TrackSample[] = [];
  if (hasDist) {
    let lastCum = 0;
    for (const r of records) {
      const cum = r.distM != null && r.distM >= lastCum ? r.distM : lastCum;
      lastCum = cum;
      out.push({
        lat: r.lat ?? 0,
        lng: r.lng ?? 0,
        cumM: cum,
        timeMs: r.timestamp != null ? fitEpochToUtcMs(r.timestamp) : null,
        hr: r.hr,
        ele: r.altitudeM,
      });
    }
    // 누적 거리가 totalMeters 까지 닿지 않으면 마지막 지점으로 보정하지 않는다(실제 값만).
    if (out.length >= 2 && out[out.length - 1].cumM > 0) return out;
  }
  // GPS 누적 거리 스케일을 세션 total_distance 에 맞춘다 (GPS 오차 보정, 비율만 적용)
  if (gps.length >= 2 && gps[gps.length - 1].cumM > 0) {
    const scale = totalMeters > 0 ? totalMeters / gps[gps.length - 1].cumM : 1;
    return gps.map((g) => ({
      lat: g.lat,
      lng: g.lng,
      cumM: g.cumM * scale,
      timeMs: g.timeMs,
      hr: g.hr,
      ele: g.ele,
    }));
  }
  return out;
}

/* ── raw_payload 생성 (기존 추출기가 읽는 키) ─────────────────── */

export function buildActivityRawPayload(a: ParsedActivityFile): Record<string, unknown> {
  return {
    averageHR: a.avgHr,
    maxHR: a.maxHr,
    averageRunCadenceInStepsPerMinute: a.cadenceSpm,
    activeKilocalories: a.caloriesKcal,
    totalElevationGainInMeters: a.elevationGainM,
    totalElevationLossInMeters: a.elevationLossM,
    steps: a.steps,
    startTimeInSeconds: Math.floor(new Date(a.startTimeUtc).getTime() / 1000),
    deviceName: a.deviceName,
    distanceInMeters: a.distanceMeters,
    durationInSeconds: a.durationSeconds,
    activityType: a.category,
    activityName: a.memo,
    laps: a.laps.map((l) => ({
      lapIndex: l.index,
      distanceKm: l.distanceKm,
      durationSeconds: l.durationSeconds,
      paceSecPerKm: l.paceSecPerKm,
      averageHR: l.avgHr,
      maxHR: l.maxHr,
      elevationDiffM: l.elevationDiffM,
    })),
    routePoints: a.routePoints,
    routePointsCount: a.routePoints.length,
  };
}

/* ── 공개 진입점 ─────────────────────────────────────────────── */

export function parseActivityFile(input: {
  fileName: string;
  bytes: Uint8Array;
  maxBytes?: number;
}): ActivityFileParseResult {
  const fileName = String(input.fileName ?? "").trim();
  const maxBytes = input.maxBytes ?? MAX_ACTIVITY_FILE_BYTES;
  if (!fileName) return { ok: false, error: "파일 이름이 비어 있습니다." };
  const extMatch = /\.([A-Za-z0-9]+)$/.exec(fileName);
  const ext = extMatch ? extMatch[1].toLowerCase() : "";
  if (ext !== "fit" && ext !== "gpx") {
    return { ok: false, error: "지원하지 않는 파일 형식입니다. .fit 또는 .gpx 파일만 올릴 수 있어요." };
  }
  const bytes = input.bytes;
  if (!bytes || bytes.length === 0) {
    return { ok: false, error: "빈 파일입니다." };
  }
  if (bytes.length > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    return { ok: false, error: `파일 크기가 ${mb}MB를 넘습니다.` };
  }
  try {
    return ext === "gpx" ? parseGpx(bytes, fileName) : parseFit(bytes, fileName);
  } catch (error) {
    console.error("[activity-file-parser] parse failed", fileName, error instanceof Error ? error.message : error);
    return { ok: false, error: "파일을 읽는 중 오류가 발생했습니다. 파일이 손상되지 않았는지 확인해 주세요." };
  }
}
