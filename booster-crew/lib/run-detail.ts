/**
 * /me?tab=logs 「최근 러닝」 3장 상세 카드(개요 · 랩타임 · 차트·통계) — 순수 데이터 · 뷰모델 헬퍼
 *
 *  · 가민 raw_payload · garmin_activities · garmin_activity_details 에 실제로 저장된 값만 사용한다.
 *    (기록에 없는 값은 null → UI 에서 `-` 또는 안내 한 줄. 가짜 숫자·추정치를 만들지 않는다.)
 *  · 가민 커넥트의 검정 배경을 복사하지 않고, 크루원의 아이스 블루·화이트·포인트 블루 톤을 쓴다.
 *  · `@/` 별칭 import 없이 단독으로 동작하게 둔다 (node --test 타입 스트리핑 단위 테스트용).
 */

/* ── 카드 구성 ─────────────────────────────────────────────── */

export const RUN_DETAIL_TABS = [
  { id: "overview", label: "개요" },
  { id: "laps", label: "랩타임" },
  { id: "charts", label: "차트·통계" },
] as const;

export type RunDetailTabId = (typeof RUN_DETAIL_TABS)[number]["id"];

/** 스플릿(랩)이 없는 기록 — 정직한 안내 (가짜로 1km 쪼개기 금지) */
export const RUN_DETAIL_NO_LAPS_TITLE = "이 기록엔 랩·스플릿 데이터가 없어요";
export const RUN_DETAIL_NO_LAPS_HINT = "가민 상세 랩이 저장된 기록부터 구간별 페이스·심박이 표시돼요.";
/** GPS 좌표가 없는 기록 — 실내·트레드밀 안내 */
export const RUN_DETAIL_NO_ROUTE_INDOOR = "실내·트레드밀 러닝이라 GPS 경로가 없어요";
export const RUN_DETAIL_NO_ROUTE_GENERIC = "이 기록엔 GPS 경로 데이터가 없어요";
/** 차트·통계 — 시계열(랩)이 2개 미만이면 그래프를 그리지 않는다 */
export const RUN_DETAIL_NO_CHART_TITLE = "표시할 페이스·심박 추이가 아직 없어요";
export const RUN_DETAIL_NO_CHART_HINT = "랩(스플릿)이 2개 이상인 가민 기록부터 추이 그래프가 그려져요.";
/** 지도 저작권 표기 (OpenStreetMap 무료 타일) */
export const RUN_DETAIL_MAP_ATTRIBUTION = "© OpenStreetMap contributors";
/** 지도 위 페이스 색 범례 보조 문구 — 좌표에 시각이 없어 km 랩 페이스를 거리 비례로 입힌다 */
export const RUN_DETAIL_ROUTE_PACE_NOTE = "랩 페이스 기준 · 거리 비례";
export const RUN_DETAIL_MISSING_NOTE = "`-` 표시는 이 기록에 해당 데이터가 저장되지 않았어요.";

/* ── 색 — 크루원 블루·시안·민트 ─────────────────────────────── */

export type RunDetailTone = "fast" | "steady" | "slow";

export const RUN_DETAIL_TONES: Record<RunDetailTone, { id: RunDetailTone; label: string; color: string; bg: string }> = {
  fast: { id: "fast", label: "평균보다 빠름", color: "#2563eb", bg: "#dbeafe" },
  steady: { id: "steady", label: "평균과 비슷", color: "#0891b2", bg: "#cffafe" },
  slow: { id: "slow", label: "평균보다 느림", color: "#0d9488", bg: "#ccfbf1" },
};

/** 경로 페이스 그라데이션 — 더 느림(민트) → 중간(스카이) → 더 빠름(포인트 블루) */
export const RUN_ROUTE_PACE_STOPS: ReadonlyArray<{ t: number; rgb: [number, number, number] }> = [
  { t: 0, rgb: [94, 234, 212] }, // #5eead4
  { t: 0.5, rgb: [56, 189, 248] }, // #38bdf8
  { t: 1, rgb: [37, 99, 235] }, // #2563eb
];

export const RUN_ROUTE_SOLID_COLOR = "#2563eb";

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/** 0(느림) ~ 1(빠름) → hex 색 (민트 → 스카이 → 블루) */
export function runRoutePaceColor(ratio: number): string {
  const t = clamp01(Number.isFinite(ratio) ? ratio : 0.5);
  const stops = RUN_ROUTE_PACE_STOPS;
  for (let i = 0; i < stops.length - 1; i += 1) {
    const a = stops[i];
    const b = stops[i + 1];
    if (t <= b.t) {
      const local = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
      const r = Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * local);
      const g = Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * local);
      const bl = Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * local);
      return `#${[r, g, bl].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
    }
  }
  const last = stops[stops.length - 1];
  return `#${last.rgb.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

/* ── 타입 ─────────────────────────────────────────────────── */

export type RunDetailRoutePoint = [number, number];

export type RunDetailLap = {
  index?: number | null;
  distanceKm?: number | null;
  durationSeconds?: number | null;
  paceSecPerKm?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
  elevationDiffM?: number | null;
};

export type RunDetailInput = {
  id: string;
  activity_date?: string | null;
  distance_km?: number | string | null;
  duration_seconds?: number | null;
  activity_type?: string | null;
  source?: string | null;
  memo?: string | null;
  avg_hr?: number | null;
  max_hr?: number | null;
  cadence_spm?: number | null;
  calories_kcal?: number | null;
  elevation_gain_m?: number | null;
  elevation_loss_m?: number | null;
  laps?: RunDetailLap[] | null;
  route_points?: RunDetailRoutePoint[] | null;
  /** 활동 시작 시각 ISO(UTC 또는 오프셋) — 없으면 날짜만 표시 */
  start_time?: string | null;
  device_name?: string | null;
  steps?: number | null;
  vo2max?: number | null;
  training_effect?: number | null;
  training_effect_label?: string | null;
};

export type RunDetailMeta = {
  startTimeIso: string | null;
  deviceName: string | null;
  steps: number | null;
  vo2max: number | null;
  trainingEffect: number | null;
  trainingEffectLabel: string | null;
};

export type RunDetailLapView = {
  index: number;
  label: string;
  distanceKm: number;
  distanceLabel: string;
  isPartial: boolean;
  paceSecPerKm: number;
  paceLabel: string;
  avgHr: number | null;
  maxHr: number | null;
  elevationDiffM: number | null;
  /** 속도 비교 가로 막대 길이 % (빠를수록 길다) */
  barPct: number;
  tone: RunDetailTone;
  color: string;
  bg: string;
};

export type RunDetailCoreStat = {
  key: "avgHr" | "avgPace" | "duration" | "calories";
  label: string;
  value: string;
  unit: string | null;
  available: boolean;
};

export type RunDetailStatCell = {
  key: string;
  label: string;
  value: string;
  unit: string | null;
  sub: string | null;
  available: boolean;
  wide: boolean;
};

export type RunDetailSeriesChart = {
  kind: "pace" | "hr";
  values: Array<number | null>;
  min: number | null;
  max: number | null;
  avg: number | null;
  /** min = 가장 빠른(페이스) / 최저(심박) 값 라벨 */
  minLabel: string;
  avgLabel: string;
  maxLabel: string;
  path: string;
  areaPath: string;
  dots: Array<{ x: number; y: number; index: number; value: number }>;
  xTicks: Array<{ x: number; label: string }>;
  avgY: number | null;
  top: number;
  bottom: number;
  left: number;
  right: number;
};

export type RunDetailViewModel = {
  id: string;
  dateKey: string;
  title: string;
  dateLabel: string;
  memo: string | null;
  sourceLabel: string;
  distanceKm: number;
  distanceLabel: string;
  paceLabel: string;
  durationLabel: string;
  isIndoor: boolean;
  hasRoute: boolean;
  routePoints: RunDetailRoutePoint[];
  headerLabel: string;
  noRouteNote: string | null;
  hasLaps: boolean;
  laps: RunDetailLapView[];
  hasLapHr: boolean;
  hasLapElevation: boolean;
  hasHr: boolean;
  lapSummary: {
    count: number;
    fastest: { index: number; paceLabel: string } | null;
    slowest: { index: number; paceLabel: string } | null;
    avgPaceLabel: string | null;
  } | null;
  chart: { pace: RunDetailSeriesChart | null; hr: RunDetailSeriesChart | null; basisLabel: string } | null;
  coreStats: RunDetailCoreStat[];
  stats: RunDetailStatCell[];
  trainingEffect: { value: string; label: string | null; text: string } | null;
  hasMissingStat: boolean;
};

/* ── raw_payload → 메타 추출 (실제 값만) ───────────────────── */

function isObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

/** raw + 중첩 summary(activityDetails.summary · summary · activitySummary) 를 우선순위대로 펼친다 */
function collectSources(raw: unknown): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const visit = (v: unknown, depth: number) => {
    if (!isObj(v) || depth > 3) return;
    out.push(v);
    for (const key of ["activityDetails", "summary", "activitySummary"]) {
      if (v[key]) visit(v[key], depth + 1);
    }
  };
  visit(raw, 0);
  return out;
}

function finiteNum(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** "2026-09-28 06:22:24" → ISO (GMT=UTC · Local=+09:00) */
function parseGarminDateString(value: unknown, assumeOffset: string): string | null {
  if (typeof value !== "string") return null;
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const [, y, mo, d, hh, mm, ss] = m;
  const iso = `${y}-${mo}-${d}T${hh}:${mm}:${ss ?? "00"}${assumeOffset}`;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/**
 * 가민 raw_payload(요약 + activityDetails.summary)에서 활동 시작 시각 · 기기명 · 걸음 수 · VO₂ Max · 훈련 효과를 꺼낸다.
 *  · 값이 없으면 null — 추정해서 채우지 않는다.
 */
export function extractRunDetailMetaFromRaw(raw: unknown): RunDetailMeta {
  const sources = collectSources(raw);
  let startTimeIso: string | null = null;
  let deviceName: string | null = null;
  let steps: number | null = null;
  let vo2max: number | null = null;
  let trainingEffect: number | null = null;
  let trainingEffectLabel: string | null = null;

  for (const src of sources) {
    if (!startTimeIso) {
      const epoch = finiteNum(src.startTimeInSeconds);
      if (epoch != null && epoch > 946684800 && epoch < 4102444800) {
        startTimeIso = new Date(epoch * 1000).toISOString();
      } else if (src.startTimeGMT) {
        startTimeIso = parseGarminDateString(src.startTimeGMT, "Z");
      } else if (src.startTimeLocal) {
        startTimeIso = parseGarminDateString(src.startTimeLocal, "+09:00");
      }
    }
    if (!deviceName && typeof src.deviceName === "string" && src.deviceName.trim()) {
      deviceName = src.deviceName.trim().slice(0, 60);
    }
    if (steps == null) {
      const s = finiteNum(src.steps);
      if (s != null && s > 0 && s < 500000) steps = Math.round(s);
    }
    if (vo2max == null) {
      const v = finiteNum(src.vO2Max ?? src.vo2Max ?? src.vo2max ?? src.VO2Max);
      if (v != null && v >= 10 && v <= 100) vo2max = Math.round(v * 10) / 10;
    }
    if (trainingEffect == null) {
      const te = finiteNum(src.aerobicTrainingEffect ?? src.trainingEffect ?? src.trainingEffectAerobic);
      if (te != null && te > 0 && te <= 5) trainingEffect = Math.round(te * 10) / 10;
    }
    if (!trainingEffectLabel) {
      const rawLabel = src.trainingEffectLabel ?? src.aerobicTrainingEffectMessage;
      if (typeof rawLabel === "string" && rawLabel.trim()) {
        trainingEffectLabel = trainingEffectLabelKo(rawLabel);
      }
    }
  }

  return { startTimeIso, deviceName, steps, vo2max, trainingEffect, trainingEffectLabel };
}

/** 가민 훈련 효과 문구 코드 → 한글 (코드가 아니면 원문 유지) */
export function trainingEffectLabelKo(raw: string | null | undefined): string | null {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  const upper = v.toUpperCase();
  const map: Record<string, string> = {
    NO_BENEFIT: "효과 없음",
    MINOR_BENEFIT: "약한 효과",
    MAINTAINING: "유지",
    MAINTAINING_AEROBIC_BASE: "기초 체력 유지",
    IMPROVING: "향상",
    IMPROVING_AEROBIC_BASE: "기초 체력 향상",
    HIGHLY_IMPROVING: "크게 향상",
    HIGHLY_IMPROVING_AEROBIC_BASE: "기초 체력 크게 향상",
    OVERREACHING: "과훈련 주의",
    TEMPO: "템포",
    THRESHOLD: "역치",
    VO2MAX: "VO₂ Max",
    ANAEROBIC_CAPACITY: "무산소",
    SPEED: "스피드",
  };
  if (map[upper]) return map[upper];
  return v.slice(0, 30);
}

/* ── 표시 포맷 ─────────────────────────────────────────────── */

/** "12월 26일 @ 오후 7:14" (KST) — 시작 시각이 없으면 날짜만 "12월 26일" */
export function formatRunStartLabel(dateKey: string | null | undefined, startTimeIso: string | null | undefined): string {
  const key = String(dateKey ?? "").slice(0, 10);
  let m: number | null = null;
  let d: number | null = null;
  const dk = key.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dk) {
    m = Number(dk[2]);
    d = Number(dk[3]);
  }
  if (startTimeIso) {
    const t = new Date(startTimeIso).getTime();
    if (Number.isFinite(t)) {
      // KST = UTC+9 (서머타임 없음) — 서버/클라이언트 시간대와 무관하게 같은 문자열
      const k = new Date(t + 9 * 3600 * 1000);
      const km = k.getUTCMonth() + 1;
      const kd = k.getUTCDate();
      const hour24 = k.getUTCHours();
      const min = k.getUTCMinutes();
      const ampm = hour24 < 12 ? "오전" : "오후";
      const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
      return `${km}월 ${kd}일 @ ${ampm} ${hour12}:${pad2(min)}`;
    }
  }
  if (m != null && d != null) return `${m}월 ${d}일`;
  return "-";
}

/** 초/km → 4'55" (값이 없으면 "-") */
export function formatRunPace(secPerKm: number | null | undefined): string {
  if (secPerKm == null || !Number.isFinite(Number(secPerKm)) || Number(secPerKm) <= 0) return "-";
  const total = Math.round(Number(secPerKm));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}'${pad2(s)}"`;
}

/** 초 → 1:00:00 / 59:58 (값이 없으면 "-") */
export function formatRunClock(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(Number(seconds)) || Number(seconds) <= 0) return "-";
  const total = Math.round(Number(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${pad2(m)}:${pad2(s)}`;
  return `${m}:${pad2(s)}`;
}

export function formatRunDistanceKm(km: number | null | undefined): string {
  const n = Number(km ?? 0);
  if (!Number.isFinite(n) || n <= 0) return "0.00";
  return n.toFixed(2);
}

/** 활동 종목 코드 → 카드 제목 (예: 트레드밀 러닝 · 야외 러닝) */
export function runActivityTitle(activityType: string | null | undefined): string {
  const token = String(activityType ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
  if (token === "OUTDOOR_RUN" || token === "RUNNING") return "야외 러닝";
  if (token === "TREADMILL_RUN" || token === "TREADMILL_RUNNING") return "트레드밀 러닝";
  if (token === "TRACK_RUN") return "트랙 러닝";
  if (token === "TRAIL_RUN") return "트레일 러닝";
  if (token.includes("TREADMILL")) return "트레드밀 러닝";
  if (token.includes("TRAIL")) return "트레일 러닝";
  if (token.includes("TRACK")) return "트랙 러닝";
  if (token.includes("INDOOR")) return "실내 러닝";
  if (token.includes("OUTDOOR")) return "야외 러닝";
  return "러닝";
}

function runSourceLabel(source: string | null | undefined): string {
  if (source === "garmin") return "가민";
  if (source === "suunto") return "순토";
  if (source === "coros") return "코로스";
  if (source === "file_upload") return "파일 업로드";
  if (source === "manual") return "직접 입력";
  return "러닝";
}

/* ── GPS 경로 지도 — OpenStreetMap 무료 타일 + SVG 코스 투영 ──── */

export const RUN_ROUTE_TILE_SIZE = 256;
export const RUN_ROUTE_MIN_ZOOM = 2;
export const RUN_ROUTE_MAX_ZOOM = 18;

export type RunRouteTile = { x: number; y: number; z: number; dx: number; dy: number; url: string };
export type RunRouteLayout = {
  zoom: number;
  tileSize: number;
  tiles: RunRouteTile[];
  points: Array<{ x: number; y: number }>;
};

export function runRouteTileUrl(x: number, y: number, z: number): string {
  return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
}

function validPoint(p: unknown): p is RunDetailRoutePoint {
  if (!Array.isArray(p) || p.length < 2) return false;
  const lat = Number(p[0]);
  const lng = Number(p[1]);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/** 실제 좌표([lat, lng])를 카드 지도(viewBox width×height) 위 Web Mercator 좌표로 투영 + 덮는 타일 계산 */
export function buildRunRouteLayout(
  points: readonly RunDetailRoutePoint[] | null | undefined,
  width: number,
  height: number,
  opts?: { padding?: number; tileSize?: number },
): RunRouteLayout | null {
  if (!Array.isArray(points)) return null;
  const valid = points.filter(validPoint);
  if (valid.length < 2) return null;
  const tileSize = opts?.tileSize ?? RUN_ROUTE_TILE_SIZE;
  const padding = Math.max(6, opts?.padding ?? 18);
  const boxW = Math.max(10, width - padding * 2);
  const boxH = Math.max(10, height - padding * 2);

  const mercX = (lng: number) => (lng + 180) / 360;
  const mercY = (lat: number) => {
    const c = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const rad = (c * Math.PI) / 180;
    return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
  };

  let minMx = Infinity;
  let maxMx = -Infinity;
  let minMy = Infinity;
  let maxMy = -Infinity;
  for (const p of valid) {
    const mx = mercX(Number(p[1]));
    const my = mercY(Number(p[0]));
    if (mx < minMx) minMx = mx;
    if (mx > maxMx) maxMx = mx;
    if (my < minMy) minMy = my;
    if (my > maxMy) maxMy = my;
  }
  const spanX = maxMx - minMx;
  const spanY = maxMy - minMy;
  let zoom: number;
  if (spanX > 1e-12 || spanY > 1e-12) {
    const fitX = spanX > 1e-12 ? boxW / (spanX * tileSize) : Infinity;
    const fitY = spanY > 1e-12 ? boxH / (spanY * tileSize) : Infinity;
    const fit = Math.max(1e-9, Math.min(fitX, fitY));
    zoom = Math.floor(Math.log2(fit));
  } else {
    zoom = 15;
  }
  zoom = Math.max(RUN_ROUTE_MIN_ZOOM, Math.min(RUN_ROUTE_MAX_ZOOM, zoom));

  const world = tileSize * 2 ** zoom;
  const centerMx = (minMx + maxMx) / 2;
  const centerMy = (minMy + maxMy) / 2;
  const originX = centerMx * world - width / 2;
  const originY = centerMy * world - height / 2;

  const tileCount = 2 ** zoom;
  const tiles: RunRouteTile[] = [];
  const tx0 = Math.floor(originX / tileSize);
  const tx1 = Math.floor((originX + width) / tileSize);
  const ty0 = Math.max(0, Math.floor(originY / tileSize));
  const ty1 = Math.min(tileCount - 1, Math.floor((originY + height) / tileSize));
  for (let ty = ty0; ty <= ty1; ty += 1) {
    for (let tx = tx0; tx <= tx1; tx += 1) {
      const wrappedX = ((tx % tileCount) + tileCount) % tileCount;
      tiles.push({
        x: tx,
        y: ty,
        z: zoom,
        dx: tx * tileSize - originX,
        dy: ty * tileSize - originY,
        url: runRouteTileUrl(wrappedX, ty, zoom),
      });
    }
  }

  const outPoints = valid.map((p) => ({
    x: mercX(Number(p[1])) * world - originX,
    y: mercY(Number(p[0])) * world - originY,
  }));
  return { zoom, tileSize, tiles, points: outPoints };
}

export type RunRouteColoredSegment = { d: string; color: string };

/**
 * 투영된 경로를 페이스 색 세그먼트로 나눈다.
 *  · 좌표에는 시각이 없으므로, km 랩의 실제 페이스를 경로 거리 비율에 맞춰 입힌다 (거리 비례 매핑 · 라벨로 명시).
 *  · 랩이 없으면 단색(블루) — 페이스인 척하지 않는다.
 */
export function buildRunRouteSegments(
  points: ReadonlyArray<{ x: number; y: number }>,
  laps: ReadonlyArray<{ distanceKm: number; paceSecPerKm: number }> | null | undefined,
): { segments: RunRouteColoredSegment[]; hasPaceColor: boolean } {
  if (!Array.isArray(points) || points.length < 2) return { segments: [], hasPaceColor: false };

  const validLaps = (laps ?? []).filter(
    (l) => l && Number(l.distanceKm) > 0 && Number(l.paceSecPerKm) > 0 && Number.isFinite(Number(l.paceSecPerKm)),
  );

  // 경로 누적 길이(px) → 각 세그먼트 중간 지점의 거리 비율
  const segLen: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const dx = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    const len = Math.hypot(dx, dy);
    segLen.push(len);
    totalLen += len;
  }
  if (totalLen <= 0) return { segments: [], hasPaceColor: false };

  if (validLaps.length === 0) {
    const d = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
    return { segments: [{ d, color: RUN_ROUTE_SOLID_COLOR }], hasPaceColor: false };
  }

  const totalLapKm = validLaps.reduce((s, l) => s + Number(l.distanceKm), 0);
  const cumFrac: number[] = [];
  let acc = 0;
  for (const l of validLaps) {
    acc += Number(l.distanceKm);
    cumFrac.push(totalLapKm > 0 ? acc / totalLapKm : 1);
  }
  const paces = validLaps.map((l) => Number(l.paceSecPerKm));
  const fastest = Math.min(...paces);
  const slowest = Math.max(...paces);
  const span = slowest - fastest;

  type Chunk = { color: string; pts: Array<{ x: number; y: number }> };
  const chunks: Chunk[] = [];
  let cum = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const midFrac = totalLen > 0 ? (cum + segLen[i] / 2) / totalLen : 0;
    cum += segLen[i];
    let lapIdx = cumFrac.findIndex((f) => midFrac <= f);
    if (lapIdx < 0) lapIdx = validLaps.length - 1;
    const pace = paces[lapIdx];
    const ratio = span < 0.5 ? 0.5 : (slowest - pace) / span;
    // 색 계단 12단계로 양자화해 인접 세그먼트를 합친다
    const q = Math.round(clamp01(ratio) * 12) / 12;
    const color = runRoutePaceColor(q);
    const last = chunks[chunks.length - 1];
    if (last && last.color === color) {
      last.pts.push(points[i + 1]);
    } else {
      chunks.push({ color, pts: [points[i], points[i + 1]] });
    }
  }
  const segments: RunRouteColoredSegment[] = chunks
    .filter((c) => c.pts.length >= 2)
    .map((c) => ({
      color: c.color,
      d: c.pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" "),
    }));
  return { segments, hasPaceColor: true };
}

/* ── 차트 — 페이스·심박 추이 SVG (랩 평균 기준) ─────────────── */

export const RUN_CHART_WIDTH = 320;
export const RUN_CHART_HEIGHT = 88;
const CHART_PAD = { left: 4, right: 4, top: 10, bottom: 16 };

export function buildRunSeriesChart(
  values: ReadonlyArray<number | null>,
  opts: {
    kind: "pace" | "hr";
    labels: ReadonlyArray<string>;
    /** 가중 평균용 가중치(랩 시간 또는 거리) — 없으면 단순 평균 */
    weights?: ReadonlyArray<number | null> | null;
    width?: number;
    height?: number;
  },
): RunDetailSeriesChart {
  const width = opts.width ?? RUN_CHART_WIDTH;
  const height = opts.height ?? RUN_CHART_HEIGHT;
  const left = CHART_PAD.left;
  const right = width - CHART_PAD.right;
  const top = CHART_PAD.top;
  const bottom = height - CHART_PAD.bottom;
  const plotW = Math.max(1, right - left);
  const plotH = Math.max(1, bottom - top);
  const n = values.length;

  const nums = values.filter((v): v is number => v != null && Number.isFinite(v));
  if (n === 0 || nums.length === 0) {
    return {
      kind: opts.kind,
      values: [...values],
      min: null,
      max: null,
      avg: null,
      minLabel: "-",
      avgLabel: "-",
      maxLabel: "-",
      path: "",
      areaPath: "",
      dots: [],
      xTicks: [],
      avgY: null,
      top,
      bottom,
      left,
      right,
    };
  }
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  let weighted = 0;
  let weightSum = 0;
  values.forEach((v, i) => {
    if (v == null || !Number.isFinite(v)) return;
    const wRaw = opts.weights?.[i];
    const w = wRaw != null && Number.isFinite(Number(wRaw)) && Number(wRaw) > 0 ? Number(wRaw) : 1;
    weighted += v * w;
    weightSum += w;
  });
  const avg = weightSum > 0 ? weighted / weightSum : nums.reduce((s, v) => s + v, 0) / nums.length;

  const span = max - min;
  const padSpan = span < 1e-9 ? Math.max(1, Math.abs(min) * 0.05) : span * 0.14;
  const domMin = min - padSpan;
  const domMax = max + padSpan;
  const domSpan = domMax - domMin || 1;

  const xOf = (i: number) => (n === 1 ? left + plotW / 2 : left + (i / (n - 1)) * plotW);
  // 페이스: 작을수록(빠를수록) 위 · 심박: 클수록 위
  const yOf = (v: number) => {
    if (opts.kind === "pace") return top + ((v - domMin) / domSpan) * plotH;
    return top + ((domMax - v) / domSpan) * plotH;
  };

  let path = "";
  let run: string[] = [];
  const flush = () => {
    if (run.length > 0) {
      path += `${path ? " " : ""}${run.join(" ")}`;
      run = [];
    }
  };
  const dots: Array<{ x: number; y: number; index: number; value: number }> = [];
  values.forEach((v, i) => {
    if (v == null || !Number.isFinite(v)) {
      flush();
      return;
    }
    const x = xOf(i);
    const y = yOf(v);
    run.push(`${run.length === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`);
    dots.push({ x, y, index: i, value: v });
  });
  flush();

  let areaPath = "";
  if (dots.length === n && dots.length >= 2) {
    const first = dots[0];
    const last = dots[dots.length - 1];
    areaPath = `${path} L${last.x.toFixed(1)} ${bottom} L${first.x.toFixed(1)} ${bottom} Z`;
  }

  const tickStep = n <= 8 ? 1 : Math.ceil(n / 8);
  const xTicks: Array<{ x: number; label: string }> = [];
  for (let i = 0; i < n; i += tickStep) {
    xTicks.push({ x: xOf(i), label: opts.labels[i] ?? String(i + 1) });
  }
  if (n > 0 && xTicks[xTicks.length - 1]?.label !== (opts.labels[n - 1] ?? String(n))) {
    xTicks.push({ x: xOf(n - 1), label: opts.labels[n - 1] ?? String(n) });
  }

  const fmt = opts.kind === "pace" ? (v: number) => formatRunPace(v) : (v: number) => String(Math.round(v));
  return {
    kind: opts.kind,
    values: [...values],
    min,
    max,
    avg,
    minLabel: fmt(min),
    avgLabel: fmt(avg),
    maxLabel: fmt(max),
    path,
    areaPath,
    dots,
    xTicks,
    avgY: yOf(avg),
    top,
    bottom,
    left,
    right,
  };
}

/* ── 뷰모델 ───────────────────────────────────────────────── */

function validHr(v: number | null | undefined): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 30 && n < 260 ? Math.round(n) : null;
}

function validPositive(v: number | null | undefined, max: number): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n <= max ? n : null;
}

export function buildRunDetailViewModel(record: RunDetailInput): RunDetailViewModel {
  const dateKey = String(record.activity_date ?? "").slice(0, 10);
  const distanceKm = Number(record.distance_km ?? 0);
  const safeDistanceKm = Number.isFinite(distanceKm) && distanceKm > 0 ? distanceKm : 0;
  const durationSec = record.duration_seconds && Number(record.duration_seconds) > 0 ? Math.round(Number(record.duration_seconds)) : null;
  const paceSec = durationSec && safeDistanceKm > 0 ? durationSec / safeDistanceKm : null;

  const title = runActivityTitle(record.activity_type);
  const token = String(record.activity_type ?? "").toUpperCase();
  const isIndoor = token.includes("TREADMILL") || token.includes("INDOOR") || title.includes("트레드밀") || title.includes("실내");

  const routePoints: RunDetailRoutePoint[] = (record.route_points ?? [])
    .filter(validPoint)
    .map((p) => [Number(p[0]), Number(p[1])] as RunDetailRoutePoint);
  const hasRoute = routePoints.length >= 2;

  const avgHr = validHr(record.avg_hr);
  const maxHr = validHr(record.max_hr);
  const cadence = validPositive(record.cadence_spm, 260);
  const calories = validPositive(record.calories_kcal, 9999);
  const elevGain = validPositive(record.elevation_gain_m, 9999);
  const elevLoss = validPositive(record.elevation_loss_m, 9999);
  const steps = validPositive(record.steps, 500000);
  const vo2max = validPositive(record.vo2max, 100);
  const trainingEffectValue = validPositive(record.training_effect, 5);
  const trainingEffectLabelRaw = record.training_effect_label ? trainingEffectLabelKo(record.training_effect_label) : null;

  /* 랩타임 */
  const rawLaps = (record.laps ?? [])
    .map((l) => {
      const dist = Number(l.distanceKm ?? 0);
      let dur = l.durationSeconds != null && Number(l.durationSeconds) > 0 ? Number(l.durationSeconds) : null;
      let pace = l.paceSecPerKm != null && Number(l.paceSecPerKm) > 0 ? Number(l.paceSecPerKm) : null;
      if (pace == null && dur != null && dist > 0) pace = dur / dist;
      if (dur == null && pace != null && dist > 0) dur = pace * dist;
      if (!Number.isFinite(dist) || dist <= 0 || pace == null || !Number.isFinite(pace) || pace <= 0) return null;
      return {
        indexRaw: l.index != null && Number(l.index) > 0 ? Number(l.index) : null,
        distanceKm: dist,
        durationSeconds: dur,
        paceSecPerKm: pace,
        avgHr: validHr(l.avgHr),
        maxHr: validHr(l.maxHr),
        elevationDiffM: l.elevationDiffM != null && Number.isFinite(Number(l.elevationDiffM)) ? Math.round(Number(l.elevationDiffM)) : null,
      };
    })
    .filter((l): l is NonNullable<typeof l> => l !== null)
    .sort((a, b) => (a.indexRaw ?? 0) - (b.indexRaw ?? 0));

  const hasLaps = rawLaps.length > 0;
  const hasLapHr = rawLaps.some((l) => l.avgHr != null);
  const hasLapElevation = rawLaps.some((l) => l.elevationDiffM != null);

  const lapPaces = rawLaps.map((l) => l.paceSecPerKm);
  const lapFastest = hasLaps ? Math.min(...lapPaces) : 0;
  const lapSlowest = hasLaps ? Math.max(...lapPaces) : 0;
  const lapPaceSpan = lapSlowest - lapFastest;
  // 평균 페이스 기준 — 기록의 전체 평균 페이스(시간/거리)를 우선 사용
  const toneBasePace =
    paceSec && paceSec > 0
      ? paceSec
      : hasLaps
        ? (() => {
            const d = rawLaps.reduce((s, l) => s + l.distanceKm, 0);
            const t = rawLaps.reduce((s, l) => s + (l.durationSeconds ?? l.paceSecPerKm * l.distanceKm), 0);
            return d > 0 ? t / d : lapFastest;
          })()
        : 0;

  const laps: RunDetailLapView[] = rawLaps.map((l, i) => {
    const tone: RunDetailTone =
      toneBasePace > 0 && l.paceSecPerKm < toneBasePace * 0.97
        ? "fast"
        : toneBasePace > 0 && l.paceSecPerKm > toneBasePace * 1.03
          ? "slow"
          : "steady";
    const barPct = lapPaceSpan < 0.5 ? 82 : Math.round(35 + ((lapSlowest - l.paceSecPerKm) / lapPaceSpan) * 65);
    const toneDef = RUN_DETAIL_TONES[tone];
    return {
      index: i + 1,
      label: String(i + 1),
      distanceKm: Math.round(l.distanceKm * 100) / 100,
      distanceLabel: `${(Math.round(l.distanceKm * 100) / 100).toFixed(2)} km`,
      isPartial: l.distanceKm < 0.9,
      paceSecPerKm: l.paceSecPerKm,
      paceLabel: formatRunPace(l.paceSecPerKm),
      avgHr: l.avgHr,
      maxHr: l.maxHr,
      elevationDiffM: l.elevationDiffM,
      barPct: Math.max(35, Math.min(100, barPct)),
      tone,
      color: toneDef.color,
      bg: toneDef.bg,
    };
  });

  let lapSummary: RunDetailViewModel["lapSummary"] = null;
  if (hasLaps) {
    const fastestLap = laps.reduce((a, b) => (b.paceSecPerKm < a.paceSecPerKm ? b : a));
    const slowestLap = laps.reduce((a, b) => (b.paceSecPerKm > a.paceSecPerKm ? b : a));
    lapSummary = {
      count: laps.length,
      fastest: { index: fastestLap.index, paceLabel: fastestLap.paceLabel },
      slowest: { index: slowestLap.index, paceLabel: slowestLap.paceLabel },
      avgPaceLabel: toneBasePace > 0 ? formatRunPace(toneBasePace) : null,
    };
  }

  /* 차트 — 랩이 2개 이상일 때만 (랩 평균 기준) */
  let chart: RunDetailViewModel["chart"] = null;
  if (laps.length >= 2) {
    const labels = laps.map((l) => l.label);
    const weights = rawLaps.map((l) => l.durationSeconds ?? l.distanceKm);
    const paceChart = buildRunSeriesChart(
      laps.map((l) => l.paceSecPerKm),
      { kind: "pace", labels, weights },
    );
    const hrValues = laps.map((l) => l.avgHr);
    const hrCount = hrValues.filter((v) => v != null).length;
    const hrChart = hrCount >= 2 ? buildRunSeriesChart(hrValues, { kind: "hr", labels, weights }) : null;
    chart = { pace: paceChart, hr: hrChart, basisLabel: `랩 평균 기준 · ${laps.length}랩` };
  }

  /* 2×2 핵심 지표 */
  const coreStats: RunDetailCoreStat[] = [
    {
      key: "avgHr",
      label: "평균 심박수",
      value: avgHr != null ? String(avgHr) : "-",
      unit: avgHr != null ? "bpm" : null,
      available: avgHr != null,
    },
    {
      key: "avgPace",
      label: "평균 페이스",
      value: formatRunPace(paceSec),
      unit: paceSec != null ? "/km" : null,
      available: paceSec != null,
    },
    {
      key: "duration",
      label: "총 시간",
      value: formatRunClock(durationSec),
      unit: null,
      available: durationSec != null,
    },
    {
      key: "calories",
      label: "총 칼로리",
      value: calories != null ? String(Math.round(calories)) : "-",
      unit: calories != null ? "kcal" : null,
      available: calories != null,
    },
  ];

  /* 상세 통계 그리드 — 실제 값이 없으면 `-`, VO₂ Max·훈련 효과는 실제 측정값이 있을 때만 */
  const strideM = steps != null && safeDistanceKm > 0 ? (safeDistanceKm * 1000) / steps : null;
  const strideAvailable = strideM != null && Number.isFinite(strideM) && strideM > 0.3 && strideM < 3;
  const elevAny = elevGain != null || elevLoss != null;
  const elevValue = `${elevGain != null ? `+${Math.round(elevGain)}` : "-"} / ${elevLoss != null ? `-${Math.round(elevLoss)}` : "-"}`;
  const stats: RunDetailStatCell[] = [
    { key: "avg-hr", label: "평균 심박수", value: avgHr != null ? String(avgHr) : "-", unit: avgHr != null ? "bpm" : null, sub: null, available: avgHr != null, wide: false },
    { key: "max-hr", label: "최고 심박수", value: maxHr != null ? String(maxHr) : "-", unit: maxHr != null ? "bpm" : null, sub: null, available: maxHr != null, wide: false },
    { key: "cadence", label: "평균 케이던스", value: cadence != null ? String(Math.round(cadence)) : "-", unit: cadence != null ? "spm" : null, sub: null, available: cadence != null, wide: false },
    {
      key: "stride",
      label: "평균 보폭",
      value: strideAvailable ? strideM!.toFixed(2) : "-",
      unit: strideAvailable ? "m" : null,
      sub: strideAvailable ? `${steps!.toLocaleString("en-US")}걸음 기준` : null,
      available: strideAvailable,
      wide: false,
    },
    {
      key: "elevation",
      label: "총 상승 / 하강 고도",
      value: elevAny ? elevValue : "-",
      unit: elevAny ? "m" : null,
      sub: null,
      available: elevAny,
      wide: false,
    },
    { key: "calories", label: "칼로리", value: calories != null ? String(Math.round(calories)) : "-", unit: calories != null ? "kcal" : null, sub: null, available: calories != null, wide: false },
  ];
  if (vo2max != null) {
    stats.push({
      key: "vo2max",
      label: "VO₂ Max",
      value: Number.isInteger(vo2max) ? String(vo2max) : vo2max.toFixed(1),
      unit: null,
      sub: "가민 측정값",
      available: true,
      wide: false,
    });
  }
  const trainingEffect =
    trainingEffectValue != null
      ? (() => {
          const valueText = trainingEffectValue.toFixed(1);
          return {
            value: valueText,
            label: trainingEffectLabelRaw,
            text: `유산소 훈련 효과 ${valueText}${trainingEffectLabelRaw ? ` · ${trainingEffectLabelRaw}` : ""}`,
          };
        })()
      : null;
  if (trainingEffect) {
    stats.push({
      key: "training-effect",
      label: "훈련 효과",
      value: trainingEffect.value,
      unit: null,
      sub: trainingEffect.label ?? "유산소",
      available: true,
      wide: false,
    });
  }
  const deviceName = record.device_name ? String(record.device_name).trim() : "";
  stats.push({
    key: "device",
    label: "기기",
    value: deviceName || "-",
    unit: null,
    sub: null,
    available: Boolean(deviceName),
    wide: true,
  });

  const hasMissingStat = coreStats.some((c) => !c.available) || stats.some((c) => !c.available);

  return {
    id: String(record.id),
    dateKey,
    title,
    dateLabel: formatRunStartLabel(dateKey, record.start_time ?? null),
    memo: record.memo ? String(record.memo).trim() : null,
    sourceLabel: runSourceLabel(record.source),
    distanceKm: safeDistanceKm,
    distanceLabel: formatRunDistanceKm(safeDistanceKm),
    paceLabel: formatRunPace(paceSec),
    durationLabel: formatRunClock(durationSec),
    isIndoor,
    hasRoute,
    routePoints,
    headerLabel: hasRoute ? title : isIndoor ? "실내 러닝" : title,
    noRouteNote: hasRoute ? null : isIndoor ? RUN_DETAIL_NO_ROUTE_INDOOR : RUN_DETAIL_NO_ROUTE_GENERIC,
    hasLaps,
    laps,
    hasLapHr,
    hasLapElevation,
    hasHr: avgHr != null || maxHr != null,
    lapSummary,
    chart,
    coreStats,
    stats,
    trainingEffect,
    hasMissingStat,
  };
}
