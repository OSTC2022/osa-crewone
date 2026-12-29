/**
 * 크루원 투명 PNG 오버레이 스티커 — 순수 데이터·템플릿 매핑 (서버·클라이언트·단위 테스트 공용)
 *
 *  · 브라우저 Canvas 렌더러(components/run-sticker-canvas.ts)가 이 모듈의 뷰모델만 보고 1080×1920 PNG 를 그린다.
 *  · 배경은 완전 투명(α=0) — 사진·인스타 스토리 위에 얹는 오버레이 전용이다.
 *  · 실제 가민 스플릿/랩 데이터가 없는 기록에는 가짜 숫자를 만들지 않는다 (빈 배열 → 안내 상태).
 *  · `@/` 별칭 import 없이 단독으로 동작하게 둔다 (node --test 타입 스트리핑 단위 테스트용).
 */

export const STICKER_WIDTH = 1080;
export const STICKER_HEIGHT = 1920;
/** 하단 워드마크 — 타 브랜드 로고·이름은 절대 쓰지 않는다 */
export const STICKER_BRAND = "CREWONE";

/** 구간/랩 상세 데이터가 없는 기록 — 모달 안내 배너 문구(한글). 캔버스(PNG) 안내는 아래 영문 상수 */
export const STICKER_NO_SPLIT_TITLE = "이 기록엔 구간/랩 상세 데이터가 없어요";
/** 캔버스 보조 문구 · 하단 안내 배너 */
export const STICKER_NO_SPLIT_MESSAGE = "앞으로 새로 뛰는 가민 러닝부터 자동으로 채워져요";

export const STICKER_NO_HR_MESSAGE = "이 기록엔 심박 데이터가 없어요";

/** GPS 코스 데이터가 없는 기록(트레드밀·실내 러닝 등) — 캔버스 안내 제목 */
export const STICKER_NO_ROUTE_TITLE = "이 기록엔 GPS 코스 데이터가 없어요";
/** 캔버스 보조 문구 · 하단 안내 배너 */
export const STICKER_NO_ROUTE_MESSAGE = "야외 러닝을 가민으로 뛰면 코스 선이 자동으로 그려져요";

/* ── 캔버스(PNG 이미지) 안내 문구 — 이미지 안은 100% 영문 ─────── */
export const STICKER_CANVAS_NO_SPLIT_TITLE = "NO SPLIT DATA";
export const STICKER_CANVAS_NO_SPLIT_SUB = "New Garmin runs fill this in automatically";
export const STICKER_CANVAS_NO_HR_TITLE = "NO HEART RATE DATA";
export const STICKER_CANVAS_NO_ROUTE_TITLE = "NO GPS DATA";
export const STICKER_CANVAS_NO_ROUTE_SUB = "Outdoor runs on Garmin draw the course automatically";
export const STICKER_CANVAS_NO_MAP_TITLE = "NO GPS DATA";
export const STICKER_CANVAS_NO_MAP_SUB = "Outdoor runs on Garmin build the map poster automatically";

/** GPS 지도 데이터가 없는 기록(트레드밀·좌표 없음) — 지도 포스터 안내 제목 */
export const STICKER_NO_MAP_TITLE = "이 기록엔 GPS 지도 데이터가 없어요";
/** 지도 포스터 보조 문구 · 하단 안내 배너 */
export const STICKER_NO_MAP_MESSAGE = "야외 러닝을 가민으로 뛰면 지도 포스터가 자동으로 만들어져요";
/** 지도 타일 저작권 표기 (OpenStreetMap 라이선스 준수) */
export const STICKER_MAP_ATTRIBUTION = "© OpenStreetMap contributors";

/** 크루원 엠블럼 자산(무한루프 C·O 심볼 · 투명 PNG 512×512) — 캔버스에서 단색 실루엣으로 틴팅해 그린다 */
export const STICKER_EMBLEM_SRC = "/crewone-symbol.png";
/** 엠블럼 PNG 안에서 실제 그림이 차지하는 가로 비율(19..494 / 512) — 시각 폭 → drawImage 크기 환산용 */
export const STICKER_EMBLEM_WIDTH_RATIO = 0.93;

/** [위도, 경도] — 웹훅이 raw_payload.routePoints 에 저장하는 [lat, lng][] 튜플 */
export type StickerRoutePoint = [number, number];

/** 지도 위에 그릴 최대 경로 점 수 (웹훅 압축 상한과 같음 — 넘치면 균등 리샘플) */
export const STICKER_ROUTE_MAX_POINTS = 200;

/* ── 템플릿 12종 (크루원 오리지널 미니멀 7종 + 특화 5종) ─────── */

export type StickerTemplateId =
  | "fullStack"
  | "leftStats"
  | "pillCloud"
  | "classic3"
  | "racePass"
  | "leftGrid"
  | "heroEmblem"
  | "kmSplits"
  | "lapSplits"
  | "route"
  | "mapPoster"
  | "routeOverlay";

export type StickerTemplateDef = {
  id: StickerTemplateId;
  name: string;
  /** 한 줄 소개 */
  sub: string;
};

/** 스와이프 순서 그대로 — 점 인디케이터 12개 (스크롤로 넘김) */
export const STICKER_TEMPLATES: readonly StickerTemplateDef[] = [
  { id: "fullStack", name: "Full Vertical Stack", sub: "중앙 정렬 세로 스택 — 거리·페이스·시간·칼로리·심박·케이던스" },
  { id: "leftStats", name: "Left 3-Stat Row", sub: "왼쪽 정렬 — 엠블럼 + 거리 · 페이스 · 시간 3열" },
  { id: "pillCloud", name: "Outline Pill Cloud", sub: "좌측 정렬 태그 클라우드 — 엠블럼 · 날짜 · 기록" },
  { id: "classic3", name: "Classic 3-Stat + Emblem", sub: "중앙 정렬 3스탯 + 포인트 컬러 엠블럼" },
  { id: "racePass", name: "Race Pass Ticket", sub: "좌우 펀칭 레이스 패스 — 엠블럼·날짜·거리" },
  { id: "leftGrid", name: "Left 3×2 Grid", sub: "왼쪽 정렬 — 엠블럼 + 2행 3열 6지표 그리드" },
  { id: "heroEmblem", name: "Hero Big Emblem", sub: "큰 포인트 컬러 엠블럼 + 3열 스탯" },
  { id: "kmSplits", name: "KM Splits 구간 막대", sub: "실제 1km별 페이스 가로 막대 그래프" },
  { id: "lapSplits", name: "랩타임 스플릿", sub: "실제 워치 랩별 페이스 가로 막대 그래프" },
  { id: "route", name: "GPS 코스 라인", sub: "지도 없이 뛴 코스 선만 투명하게" },
  { id: "mapPoster", name: "지도 + 기록 카드", sub: "실제 지도 위에 코스와 기록을 9:16 포스터로" },
  { id: "routeOverlay", name: "Route Overlay", sub: "GPS 경로 배경 + 거리·2열 지표" },
];

export function stickerTemplateById(id: StickerTemplateId): StickerTemplateDef {
  return STICKER_TEMPLATES.find((t) => t.id === id) ?? STICKER_TEMPLATES[0];
}

/* ── 스타일 토글이 고르는 것 (사진 밝기 대응) ─────────────────── */

export type StickerTextThemeId = "white" | "black";

export type StickerTextThemeDef = {
  id: StickerTextThemeId;
  name: string;
  hint: string;
  /** 글자색 */
  color: string;
  /** 보조 글자색 */
  subColor: string;
  /** 글자 뒤 그림자 — 어두운 사진=검정 그림자, 밝은 사진=흰 그림자 */
  shadow: string;
  /** 반투명 판(미니멀 바·카드·안내 박스) 배경 */
  panel: string;
  /** 판 테두리 */
  panelStroke: string;
};

export const STICKER_TEXT_THEMES: readonly StickerTextThemeDef[] = [
  {
    id: "white",
    name: "화이트",
    hint: "어두운 사진 위",
    color: "#FFFFFF",
    subColor: "rgba(255,255,255,0.84)",
    shadow: "rgba(2,6,23,0.55)",
    panel: "rgba(15,23,42,0.42)",
    panelStroke: "rgba(255,255,255,0.62)",
  },
  {
    id: "black",
    name: "블랙",
    hint: "밝은 사진 위",
    color: "#0F172A",
    subColor: "rgba(15,23,42,0.78)",
    shadow: "rgba(255,255,255,0.9)",
    panel: "rgba(255,255,255,0.82)",
    panelStroke: "rgba(15,23,42,0.5)",
  },
];

export function stickerThemeById(id: StickerTextThemeId): StickerTextThemeDef {
  return STICKER_TEXT_THEMES.find((t) => t.id === id) ?? STICKER_TEXT_THEMES[0];
}

export type StickerAccentId = "orange" | "blue" | "lime";

export type StickerAccentDef = {
  id: StickerAccentId;
  name: string;
  color: string;
  /** 포인트 컬러 위에 얹는 글자색 */
  onColor: string;
  /** 포인트 컬러 그라디언트 [진한 시작, 중간, 밝은 끝] — 경로 라인 · 강조선 · 원형 링 */
  gradient: readonly [string, string, string];
  /** 어두운 사진(화이트 글자) 위 외곽 글로우 rgba */
  glowWhite: string;
  /** 밝은 사진(블랙 글자) 위 외곽 글로우 rgba */
  glowBlack: string;
  /** 경로 위에 얹는 밝은 코어 스트로크 rgba */
  core: string;
  /** 경로 종료 마커의 찬 점 색 */
  endDot: string;
};

/** 기본 포인트 컬러 — 크루원 브랜드 블루 (배열 1번째 = 기본값) */
export const STICKER_DEFAULT_ACCENT: StickerAccentId = "blue";

export const STICKER_ACCENTS: readonly StickerAccentDef[] = [
  {
    id: "blue",
    name: "블루",
    color: "#2563EB",
    onColor: "#FFFFFF",
    gradient: ["#2563EB", "#2B8BF3", "#38BDF8"],
    glowWhite: "rgba(56,189,248,0.55)",
    glowBlack: "rgba(37,99,235,0.38)",
    core: "rgba(224,242,254,0.55)",
    endDot: "#0EA5E9",
  },
  {
    id: "orange",
    name: "오렌지",
    color: "#F95D1F",
    onColor: "#FFFFFF",
    gradient: ["#EA4C0F", "#F95D1F", "#FDBA74"],
    glowWhite: "rgba(253,140,60,0.55)",
    glowBlack: "rgba(234,76,15,0.4)",
    core: "rgba(255,237,213,0.6)",
    endDot: "#FB923C",
  },
  {
    id: "lime",
    name: "라임",
    color: "#A3E635",
    onColor: "#0F172A",
    gradient: ["#65A30D", "#A3E635", "#D9F99D"],
    glowWhite: "rgba(190,242,100,0.55)",
    glowBlack: "rgba(101,163,13,0.35)",
    core: "rgba(236,252,203,0.6)",
    endDot: "#84CC16",
  },
];

export function stickerAccentById(id: StickerAccentId): StickerAccentDef {
  return STICKER_ACCENTS.find((a) => a.id === id) ?? STICKER_ACCENTS[0];
}

/** 테마별 포인트 컬러 파생값 — 글자 테마(화이트/블랙)에 맞는 외곽 글로우·엠블럼 색 */
export function stickerAccentForTheme(
  accent: StickerAccentDef,
  theme: StickerTextThemeId,
): { start: string; mid: string; end: string; glow: string; core: string; endDot: string; emblem: string } {
  return {
    start: accent.gradient[0],
    mid: accent.gradient[1],
    end: accent.gradient[2],
    glow: theme === "white" ? accent.glowWhite : accent.glowBlack,
    core: accent.core,
    endDot: accent.endDot,
    emblem: theme === "white" ? accent.gradient[2] : accent.gradient[0],
  };
}

/* ── 랩 · 스플릿 ───────────────────────────────────────────── */

export type StickerLap = {
  index: number;
  distanceKm: number;
  durationSeconds: number;
  paceSecPerKm: number;
  avgHr?: number | null;
};

export type StickerSplit = {
  index: number;
  /** KM Splits: "1" · 랩 스플릿: "1랩" */
  label: string;
  distanceKm: number;
  paceSecPerKm: number;
  /** 4'32" */
  paceLabel: string;
  /** 35~100 — 빠를수록 긴 막대 */
  barPct: number;
  /** 1km 미만 부분 랩 (마지막 세션 종료 랩 등) */
  isPartial: boolean;
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function applyBars(items: StickerSplit[]): StickerSplit[] {
  if (items.length === 0) return [];
  const paces = items.map((i) => i.paceSecPerKm);
  const fastest = Math.min(...paces);
  const slowest = Math.max(...paces);
  return items.map((item) => {
    const pct =
      slowest - fastest < 0.5
        ? 82
        : 35 + ((slowest - item.paceSecPerKm) / (slowest - fastest)) * 65;
    return { ...item, barPct: Math.round(pct) };
  });
}

/**
 * KM Splits — 1km 자동 랩(distanceKm ≈ 1.0)만 골라 1km 구간 막대로 만든다.
 *  1km 랩이 없으면(간격주 400m 랩만 있는 경우 등) 빈 배열 — 가짜로 쪼개지 않는다.
 */
export function extractKmSplits(laps: StickerLap[] | null | undefined): StickerSplit[] {
  const picked = (laps ?? []).filter(
    (l) => l && l.distanceKm >= 0.9 && l.distanceKm <= 1.1 && l.paceSecPerKm > 0 && Number.isFinite(l.paceSecPerKm),
  );
  return applyBars(
    picked.map((l, i) => ({
      index: i + 1,
      label: String(i + 1),
      distanceKm: round2(l.distanceKm),
      paceSecPerKm: l.paceSecPerKm,
      paceLabel: formatStickerPace(l.paceSecPerKm),
      barPct: 0,
      isPartial: false,
    })),
  );
}

/** 랩타임 스플릿 — 실제 워치 랩 전체(부분 랩 포함)를 그대로 막대로 만든다 */
export function extractLapSplits(laps: StickerLap[] | null | undefined): StickerSplit[] {
  const picked = (laps ?? []).filter(
    (l) => l && l.distanceKm > 0 && l.paceSecPerKm > 0 && Number.isFinite(l.paceSecPerKm),
  );
  return applyBars(
    picked.map((l, i) => ({
      index: i + 1,
      label: `LAP ${i + 1}`,
      distanceKm: round2(l.distanceKm),
      paceSecPerKm: l.paceSecPerKm,
      paceLabel: formatStickerPace(l.paceSecPerKm),
      barPct: 0,
      isPartial: l.distanceKm < 0.9,
    })),
  );
}

/* ── GPS 코스 라인 — raw_payload.routePoints 추출 · 투영 ────── */

function isValidRoutePoint(p: unknown): p is [unknown, unknown] {
  if (!Array.isArray(p) || p.length < 2) return false;
  const lat = Number(p[0]);
  const lng = Number(p[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/** [lat, lng] 튜플 배열을 검증 · 5자리 반올림(~1m) · 최대 200점으로 균등 리샘플한다 */
function normalizeRoutePoints(input: unknown): StickerRoutePoint[] {
  if (!Array.isArray(input)) return [];
  const valid: StickerRoutePoint[] = [];
  for (const item of input) {
    if (!isValidRoutePoint(item)) continue;
    valid.push([
      Math.round(Number(item[0]) * 1e5) / 1e5,
      Math.round(Number(item[1]) * 1e5) / 1e5,
    ]);
  }
  // 점이 2개 미만이면 선을 그릴 수 없다 — 가짜 좌표를 만들지 않는다
  if (valid.length < 2) return [];
  if (valid.length <= STICKER_ROUTE_MAX_POINTS) return valid;
  const out: StickerRoutePoint[] = [];
  for (let i = 0; i < STICKER_ROUTE_MAX_POINTS; i += 1) {
    const idx = Math.round((i * (valid.length - 1)) / (STICKER_ROUTE_MAX_POINTS - 1));
    out.push(valid[idx]);
  }
  return out;
}

/** raw_payload.routePoints → [lat, lng][] (Array.isArray 검증 · 잘못된 점은 버림) */
export function extractRoutePointsFromRaw(raw: unknown): StickerRoutePoint[] {
  if (!raw || typeof raw !== "object") return [];
  return normalizeRoutePoints((raw as Record<string, unknown>).routePoints);
}

export type StickerRouteBox = { x: number; y: number; w: number; h: number };

export type StickerRouteShape = {
  /** box 안에 비율 유지로 중앙 배치된 화면 좌표 */
  points: Array<{ x: number; y: number }>;
  /** 실제 경로가 차지한 픽셀 폭 · 높이 */
  width: number;
  height: number;
};

/**
 * 위경도 코스를 box 안에 그대로 투영한다.
 *  · 경도 1도는 위도에 따라 좁아지므로 cos(평균 위도)로 동서/남북 비율을 보정한다.
 *  · 위도가 클수록 화면 위(작은 y)로 간다.
 */
export function projectStickerRoute(
  points: readonly StickerRoutePoint[] | null | undefined,
  box: StickerRouteBox,
): StickerRouteShape | null {
  if (!Array.isArray(points) || points.length < 2) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of points) {
    if (!isValidRoutePoint(p)) continue;
    const lat = Number(p[0]);
    const lng = Number(p[1]);
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  if (!Number.isFinite(minLat) || !Number.isFinite(minLng)) return null;

  const midLat = (minLat + maxLat) / 2;
  const midLng = (minLng + maxLng) / 2;
  const cosLat = Math.max(0.01, Math.cos((midLat * Math.PI) / 180));
  const spanX = (maxLng - minLng) * cosLat;
  const spanY = maxLat - minLat;
  const fitW = spanX > 1e-9 ? box.w / spanX : Infinity;
  const fitH = spanY > 1e-9 ? box.h / spanY : Infinity;
  const scale = Number.isFinite(Math.min(fitW, fitH)) ? Math.min(fitW, fitH) : 0;
  const width = spanX * scale;
  const height = spanY * scale;
  const left = box.x + (box.w - width) / 2;
  const top = box.y + (box.h - height) / 2;
  const out = points
    .filter((p): p is StickerRoutePoint => isValidRoutePoint(p))
    .map((p) => ({
      x: left + (Number(p[1]) - midLng) * cosLat * scale + width / 2,
      y: top + (midLat - Number(p[0])) * scale + height / 2,
    }));
  return { points: out, width, height };
}

/* ── 지도 포스터 — OpenStreetMap 무료 표준 타일 (비용 0원 · API 키 없음 · CORS 허용) ──── */

/** 한 타일(256px)이 1080×1920 캔버스에서 차지하는 표시 크기 — 1:1 원본 픽셀로 선명하게 */
export const STICKER_MAP_TILE_SIZE = 256;
export const STICKER_MAP_MIN_ZOOM = 2;
export const STICKER_MAP_MAX_ZOOM = 18;
/** 지도 위에 코스를 담는 영역 — 상단 헤더(y≈300) 아래 · 하단 유리 스탯 바(y≈1450) 위 */
export const STICKER_MAP_ROUTE_BOX: StickerRouteBox = { x: 120, y: 440, w: 840, h: 960 };
/** 화이트 글자(다크 지도)용 타일 필터 — OSM 표준 타일을 다크 맵으로(잉크 인버전) */
export const STICKER_MAP_DARK_FILTER = "invert(1) hue-rotate(180deg) brightness(0.86) contrast(1.08) saturate(0.5)";

export type StickerMapStyleId = "dark" | "light";

/** 텍스트 테마 → 지도 스타일 (화이트 글자 = 다크 지도 · 블랙 글자 = 라이트 지도) */
export function stickerMapStyle(theme: StickerTextThemeId): StickerMapStyleId {
  return theme === "white" ? "dark" : "light";
}

/** OpenStreetMap 표준 무료 타일 URL — API 키 불필요 · CORS 허용 · 다크/라이트는 드로잉 필터로 구분 */
export function stickerMapTileUrl(x: number, y: number, z: number): string {
  return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
}

export type StickerMapTile = {
  /** 타일 좌표 (요청 URL 기준) */
  x: number;
  y: number;
  z: number;
  /** 캔버스에서 drawImage 할 좌상단 픽셀 좌표 */
  dx: number;
  dy: number;
  url: string;
};

export type StickerMapLayout = {
  zoom: number;
  centerLat: number;
  centerLng: number;
  /** 한 타일의 표시 크기(px) */
  tileSize: number;
  /** 1080×1920 캔버스를 덮는 타일 목록 */
  tiles: StickerMapTile[];
  /** 캔버스 픽셀 좌표로 변환한 코스 (Web Mercator · cos(위도) 왜곡 자동 보정) */
  points: Array<{ x: number; y: number }>;
};

/** 경도 → Web Mercator 월드 x (0..1) */
function mercatorX(lng: number): number {
  return (lng + 180) / 360;
}

/** 위도 → Web Mercator 월드 y (0..1, 북쪽이 0) */
function mercatorY(lat: number): number {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const rad = (clamped * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

/** Web Mercator 월드 y (0..1) → 위도 */
function mercatorLat(y: number): number {
  const n = Math.PI * (1 - 2 * y);
  return (Math.atan(Math.sinh(n)) * 180) / Math.PI;
}

/**
 * 코스 bounding box + 여백을 담도록 줌을 고르고, 1080×1920 캔버스를 덮는 타일 목록과
 * 캔버스 좌표 코스를 계산한다. 코스 중심은 routeBox 중심에 놓인다.
 *  · 좌표가 2개 미만이면 null (가짜 지도를 만들지 않는다)
 */
export function computeStickerMapLayout(
  points: readonly StickerRoutePoint[] | null | undefined,
  theme: StickerTextThemeId,
  opts?: { width?: number; height?: number; routeBox?: StickerRouteBox; tileSize?: number },
): StickerMapLayout | null {
  if (!Array.isArray(points)) return null;
  const valid: StickerRoutePoint[] = [];
  for (const p of points) {
    if (!isValidRoutePoint(p)) continue;
    valid.push([Number(p[0]), Number(p[1])]);
  }
  if (valid.length < 2) return null;

  const W = opts?.width ?? STICKER_WIDTH;
  const H = opts?.height ?? STICKER_HEIGHT;
  const box = opts?.routeBox ?? STICKER_MAP_ROUTE_BOX;
  const tileSize = opts?.tileSize ?? STICKER_MAP_TILE_SIZE;

  let minMx = Infinity;
  let maxMx = -Infinity;
  let minMy = Infinity;
  let maxMy = -Infinity;
  for (const p of valid) {
    const mx = mercatorX(p[1]);
    const my = mercatorY(p[0]);
    if (mx < minMx) minMx = mx;
    if (mx > maxMx) maxMx = mx;
    if (my < minMy) minMy = my;
    if (my > maxMy) maxMy = my;
  }
  const spanX = maxMx - minMx;
  const spanY = maxMy - minMy;

  // world(zoom 0) = tileSize px → zoom z 일 때 한 바퀴가 tileSize * 2^z px
  let zoom: number;
  if (spanX > 1e-12 || spanY > 1e-12) {
    const fitX = spanX > 1e-12 ? box.w / (spanX * tileSize) : Infinity;
    const fitY = spanY > 1e-12 ? box.h / (spanY * tileSize) : Infinity;
    const fit = Math.max(1e-9, Math.min(fitX, fitY));
    zoom = Math.floor(Math.log2(fit));
  } else {
    // 한 지점에만 머문 기록 → 동네 스케일 고정
    zoom = 15;
  }
  zoom = Math.max(STICKER_MAP_MIN_ZOOM, Math.min(STICKER_MAP_MAX_ZOOM, zoom));

  const world = tileSize * 2 ** zoom;
  const centerMx = (minMx + maxMx) / 2;
  const centerMy = (minMy + maxMy) / 2;
  const centerLng = centerMx * 360 - 180;
  const centerLat = mercatorLat(centerMy);
  // 캔버스 중심이 아니라 routeBox 중심에 코스가 오도록 원점을 민다
  const originX = centerMx * world - (box.x + box.w / 2);
  const originY = centerMy * world - (box.y + box.h / 2);

  const tileCount = 2 ** zoom;
  const tiles: StickerMapTile[] = [];
  const tx0 = Math.floor(originX / tileSize);
  const tx1 = Math.floor((originX + W) / tileSize);
  const ty0 = Math.max(0, Math.floor(originY / tileSize));
  const ty1 = Math.min(tileCount - 1, Math.floor((originY + H) / tileSize));
  for (let ty = ty0; ty <= ty1; ty += 1) {
    for (let tx = tx0; tx <= tx1; tx += 1) {
      const wrappedX = ((tx % tileCount) + tileCount) % tileCount;
      tiles.push({
        x: tx,
        y: ty,
        z: zoom,
        dx: tx * tileSize - originX,
        dy: ty * tileSize - originY,
        url: stickerMapTileUrl(wrappedX, ty, zoom),
      });
    }
  }

  const outPoints = valid.map((p) => ({
    x: mercatorX(p[1]) * world - originX,
    y: mercatorY(p[0]) * world - originY,
  }));
  return { zoom, centerLat, centerLng, tileSize, tiles, points: outPoints };
}

/* ── 심박 훈련 존 배지 (HRmax 비율 기준, /pace 7구간과 같은 경계) ── */

export type StickerZoneDef = {
  key: string;
  label: string;
  lo: number;
  hi: number;
  color: string;
};

export const STICKER_HR_ZONES: readonly StickerZoneDef[] = [
  { key: "z1", label: "Z1 · RECOVERY", lo: 0, hi: 65, color: "#94a3b8" },
  { key: "z2", label: "Z2 · AEROBIC", lo: 65, hi: 75, color: "#3b82f6" },
  { key: "z3", label: "Z3 · TEMPO", lo: 75, hi: 82, color: "#22c55e" },
  { key: "sub", label: "Z4 · THRESHOLD", lo: 82, hi: 88, color: "#a3b018" },
  { key: "t", label: "Z5 · LACTATE THRESHOLD", lo: 88, hi: 92, color: "#f59e0b" },
  { key: "r10", label: "Z6 · 10K RACE", lo: 92, hi: 95, color: "#f97316" },
  { key: "vo2", label: "Z7 · VO2 MAX", lo: 95, hi: 101, color: "#ef4444" },
];

export type StickerZone = {
  key: string;
  /** "Z3 · 지속주" */
  label: string;
  /** 73 */
  percent: number;
};

export function computeStickerZone(
  avgHr: number | null | undefined,
  hrMax: number | null | undefined = 175,
): StickerZone | null {
  const hr = Number(avgHr);
  if (avgHr == null || !Number.isFinite(hr) || hr <= 30) return null;
  const max = hrMax != null && Number.isFinite(Number(hrMax)) && Number(hrMax) >= 100 ? Number(hrMax) : 175;
  const raw = (hr / max) * 100;
  const percent = Math.round(raw);
  const clamped = Math.max(0, Math.min(100, raw));
  const def =
    STICKER_HR_ZONES.find((z) => clamped >= z.lo && clamped < z.hi) ??
    STICKER_HR_ZONES[STICKER_HR_ZONES.length - 1];
  return { key: def.key, label: def.label, percent };
}

/* ── 포맷 ──────────────────────────────────────────────────── */

const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
const WEEKDAYS_FULL = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"] as const;

export type DateParts = { y: number; m: number; d: number; /** "TUE" */ wd: string; /** "TUESDAY" */ wdFull: string };

export function parseStickerDateKey(dateKey: string | null | undefined): DateParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateKey ?? ""));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return { y, m: mo, d, wd: WEEKDAYS[dow], wdFull: WEEKDAYS_FULL[dow] };
}

/** "2026.12.22 (TUE)" */
export function formatStickerDateDot(dateKey: string | null | undefined): string {
  const p = parseStickerDateKey(dateKey);
  if (!p) return "-";
  return `${p.y}.${String(p.m).padStart(2, "0")}.${String(p.d).padStart(2, "0")} (${p.wd})`;
}

/** "12.22" */
export function formatStickerMonthDay(dateKey: string | null | undefined): string {
  const p = parseStickerDateKey(dateKey);
  if (!p) return "-";
  return `${String(p.m).padStart(2, "0")}.${String(p.d).padStart(2, "0")}`;
}

/** "12/22 (TUE)" */
export function formatStickerShortDate(dateKey: string | null | undefined): string {
  const p = parseStickerDateKey(dateKey);
  if (!p) return "-";
  return `${String(p.m).padStart(2, "0")}/${String(p.d).padStart(2, "0")} (${p.wd})`;
}

/** "TUE" */
export function formatStickerWeekdayEn(dateKey: string | null | undefined): string {
  const p = parseStickerDateKey(dateKey);
  return p ? p.wd : "-";
}

/** "TUESDAY" */
export function formatStickerWeekdayFullEn(dateKey: string | null | undefined): string {
  const p = parseStickerDateKey(dateKey);
  return p ? p.wdFull : "-";
}

/** 초/km → 4'32" */
export function formatStickerPace(secPerKm: number | null | undefined): string {
  if (secPerKm == null || !Number.isFinite(Number(secPerKm)) || Number(secPerKm) <= 0) return "-";
  const total = Math.round(Number(secPerKm));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}'${String(s).padStart(2, "0")}"`;
}

const MONTHS_UPPER = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"] as const;

/** 초/km → 콜론식 "4:31" (스트라바식 페이스 표기) */
export function formatStickerPaceColon(secPerKm: number | null | undefined): string {
  if (secPerKm == null || !Number.isFinite(Number(secPerKm)) || Number(secPerKm) <= 0) return "-";
  const total = Math.round(Number(secPerKm));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** 초 → 컴팩트 "43m 37s" · 1시간 이상은 "1h 27m 3s" */
export function formatStickerDurationCompact(seconds: number | null | undefined): string {
  const total = Math.round(Number(seconds ?? 0));
  if (!Number.isFinite(total) || total <= 0) return "-";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}

/** "2026-12-25" → "DEC 25, 2026" */
export function formatStickerDateUpper(dateKey: string | null | undefined): string {
  const p = parseStickerDateKey(dateKey);
  if (!p) return "-";
  return `${MONTHS_UPPER[p.m - 1] ?? ""} ${p.d}, ${p.y}`;
}

/** "2026-12-25" → "DEC 25" */
export function formatStickerMonthDayUpper(dateKey: string | null | undefined): string {
  const p = parseStickerDateKey(dateKey);
  if (!p) return "-";
  return `${MONTHS_UPPER[p.m - 1] ?? ""} ${p.d}`;
}

/** "2026-12-25" → "NO. 1225" — 레이스 패스 티켓 번호 (월 2자리 + 일 2자리) */
export function formatStickerPassNo(dateKey: string | null | undefined): string {
  const p = parseStickerDateKey(dateKey);
  if (!p) return "NO. ----";
  return `NO. ${String(p.m).padStart(2, "0")}${String(p.d).padStart(2, "0")}`;
}

/** 초 → 1:00:01 · 45:13 */
export function formatStickerClock(seconds: number | null | undefined): string {
  const total = Math.round(Number(seconds ?? 0));
  if (!Number.isFinite(total) || total <= 0) return "-";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** km → 13.22 (100km 이상은 소수 1자리) */
export function formatStickerKm(km: number | null | undefined): string {
  const n = Number(km ?? 0);
  if (!Number.isFinite(n)) return "0";
  if (n >= 100) return (Math.round(n * 10) / 10).toString();
  return (Math.round(n * 100) / 100).toString();
}

/** 활동 코드/표시명 → 영문 표시 이름 (캔버스 이미지 안은 100% 영문) */
export function stickerActivityLabel(code: string | null | undefined): string {
  const t = String(code ?? "").toUpperCase();
  if (/TREADMILL|INDOOR|트레드밀|실내/.test(t)) return "TREADMILL RUN";
  if (/TRAIL|트레일/.test(t)) return "TRAIL RUN";
  if (/TRACK|트랙/.test(t)) return "TRACK RUN";
  if (/OUTDOOR|야외/.test(t)) return "OUTDOOR RUN";
  if (/RUN|러닝|달리기/.test(t)) return "RUN";
  return "RUN";
}

/** 앱 데이터의 한글 활동 표시명 → 영문 캔버스 라벨 */
const KO_ACTIVITY_LABELS: Record<string, string> = {
  "트레드밀 러닝": "TREADMILL RUN",
  "야외 러닝": "OUTDOOR RUN",
  "트레일 러닝": "TRAIL RUN",
  "트랙 러닝": "TRACK RUN",
  "러닝": "RUN",
};

/** 다운로드 파일명 — crewone-run-2026-12-22.png */
export function stickerFileName(dateKey: string | null | undefined): string {
  const p = parseStickerDateKey(dateKey);
  if (!p) return "crewone-run.png";
  return `crewone-run-${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}.png`;
}

/* ── 추가 지표 (가민 raw_payload) — 케이던스 · 칼로리 · 오르내리막 ── */

export type StickerExtraMetrics = {
  /** 평균 케이던스 (spm) */
  cadenceSpm: number | null;
  /** 활동 칼로리 (kcal) */
  caloriesKcal: number | null;
  /** 오르막 상승 누적 (m) */
  elevationGainM: number | null;
  /** 내리막 하강 누적 (m) */
  elevationLossM: number | null;
};

function rawFiniteNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function pickRawNumber(obj: Record<string, unknown>, keys: readonly string[]): number | null {
  for (const k of keys) {
    if (obj[k] === undefined || obj[k] === null) continue;
    const n = rawFiniteNumber(obj[k]);
    if (n !== null) return n;
  }
  return null;
}

/** raw_payload 본문 → summary · activitySummary · activityDetails.summary 순서로 숫자 키를 찾는다 */
function rawNumberFromSources(raw: unknown, keys: readonly string[], depth = 0): number | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || depth > 3) return null;
  const obj = raw as Record<string, unknown>;
  const direct = pickRawNumber(obj, keys);
  if (direct !== null) return direct;
  for (const nestedKey of ["summary", "activitySummary", "activityDetails"]) {
    const nested = obj[nestedKey];
    if (nested && typeof nested === "object") {
      const found = rawNumberFromSources(nested, keys, depth + 1);
      if (found !== null) return found;
    }
  }
  return null;
}

const RAW_CADENCE_KEYS = [
  "averageRunCadenceInStepsPerMinute",
  "averageRunningCadenceInStepsPerMinute",
  "runCadence",
  "averageCadence",
  "cadence",
] as const;
const RAW_CALORIE_KEYS = ["activeKilocalories", "totalCalories", "calories", "totalKilocalories"] as const;
const RAW_ELEV_GAIN_KEYS = [
  "totalElevationGainInMeters",
  "elevationGainInMeters",
  "totalElevationGain",
  "elevationGainMeters",
  "elevationGain",
] as const;
const RAW_ELEV_LOSS_KEYS = [
  "totalElevationLossInMeters",
  "elevationLossInMeters",
  "totalElevationLoss",
  "elevationLossMeters",
  "elevationLoss",
] as const;

/**
 * 가민 raw_payload 에서 케이던스 · 칼로리 · 오르막/내리막을 꺼낸다.
 *  · 값이 없으면 null — 가짜 수치를 만들지 않는다.
 *  · `runCadence` 가 분당 스트라이드(cycles, 예: 84)면 ×2 해서 spm 으로 맞춘다.
 */
export function extractStickerMetricsFromRaw(raw: unknown): StickerExtraMetrics {
  const cadenceRaw = rawNumberFromSources(raw, RAW_CADENCE_KEYS);
  let cadenceSpm: number | null = null;
  if (cadenceRaw != null && cadenceRaw > 0) {
    const spm = cadenceRaw < 110 ? cadenceRaw * 2 : cadenceRaw;
    if (spm >= 100 && spm <= 260) cadenceSpm = Math.round(spm);
  }
  const calRaw = rawNumberFromSources(raw, RAW_CALORIE_KEYS);
  const caloriesKcal = calRaw != null && calRaw > 0 && calRaw < 10000 ? Math.round(calRaw) : null;
  const gainRaw = rawNumberFromSources(raw, RAW_ELEV_GAIN_KEYS);
  const elevationGainM =
    gainRaw != null && gainRaw > 0 && gainRaw < 10000 ? Math.round(gainRaw) : null;
  const lossRaw = rawNumberFromSources(raw, RAW_ELEV_LOSS_KEYS);
  const elevationLossM =
    lossRaw != null && lossRaw > 0 && lossRaw < 10000 ? Math.round(lossRaw) : null;
  return { cadenceSpm, caloriesKcal, elevationGainM, elevationLossM };
}

/* ── 기록 → 스티커 기록 ────────────────────────────────────── */

export type StickerRunRecord = {
  id: string;
  /** YYYY-MM-DD (KST 활동 날짜) */
  dateKey: string;
  distanceKm: number;
  durationSec: number | null;
  /** 초/km */
  paceSecPerKm: number | null;
  avgHr: number | null;
  maxHr: number | null;
  /** 평균 케이던스 (spm) — 없으면 null */
  cadenceSpm: number | null;
  /** 활동 칼로리 (kcal) — 없으면 null */
  caloriesKcal: number | null;
  /** 오르막 상승 누적 (m) — 없으면 null */
  elevationGainM: number | null;
  /** 내리막 하강 누적 (m) — 없으면 null */
  elevationLossM: number | null;
  /** "트레드밀 러닝" · "야외 러닝" 등 */
  activityLabel: string;
  source: "garmin" | "manual" | "suunto" | "coros" | "file_upload";
  laps: StickerLap[];
  /** 가민 활동 상세 웹훅이 저장한 GPS 코스 [lat, lng][] (없으면 빈 배열) */
  routePoints: StickerRoutePoint[];
};

export type StickerRecordInput = {
  id: string;
  dateKey: string;
  distanceKm: number | string | null | undefined;
  durationSec?: number | null;
  paceSecPerKm?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
  cadenceSpm?: number | null;
  caloriesKcal?: number | null;
  elevationGainM?: number | null;
  elevationLossM?: number | null;
  activityLabel?: string | null;
  activityRaw?: string | null;
  source?: string | null;
  laps?: StickerLap[] | null;
  routePoints?: StickerRoutePoint[] | null;
};

function validHr(v: number | null | undefined): number | null {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 30 && n < 260 ? Math.round(n) : null;
}

function validMetric(v: number | null | undefined, min: number, max: number): number | null {
  if (v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return Math.round(n);
}

export function buildStickerRecord(input: StickerRecordInput): StickerRunRecord {
  const distanceKm = Number(input.distanceKm ?? 0);
  const durationSec =
    input.durationSec != null && Number(input.durationSec) > 0 ? Math.round(Number(input.durationSec)) : null;
  const paceSecPerKm =
    input.paceSecPerKm != null && Number(input.paceSecPerKm) > 0
      ? Math.round(Number(input.paceSecPerKm))
      : durationSec && distanceKm > 0
        ? Math.round(durationSec / distanceKm)
        : null;
  const rawLabel = (input.activityLabel ?? "").trim();
  const label = rawLabel
    ? KO_ACTIVITY_LABELS[rawLabel] ?? (/[가-힣]/.test(rawLabel) ? stickerActivityLabel(rawLabel) : rawLabel)
    : stickerActivityLabel(input.activityRaw);
  const source =
    input.source === "manual"
      ? "manual"
      : input.source === "suunto"
        ? "suunto"
        : input.source === "coros"
          ? "coros"
          : input.source === "file_upload"
            ? "file_upload"
            : "garmin";
  return {
    id: String(input.id ?? ""),
    dateKey: String(input.dateKey ?? "").slice(0, 10),
    distanceKm: Number.isFinite(distanceKm) ? distanceKm : 0,
    durationSec,
    paceSecPerKm,
    avgHr: validHr(input.avgHr),
    maxHr: validHr(input.maxHr),
    cadenceSpm: validMetric(input.cadenceSpm, 100, 260),
    caloriesKcal: validMetric(input.caloriesKcal, 1, 9999),
    elevationGainM: validMetric(input.elevationGainM, 1, 9999),
    elevationLossM: validMetric(input.elevationLossM, 1, 9999),
    activityLabel: label,
    source,
    laps: Array.isArray(input.laps) ? input.laps : [],
    routePoints: normalizeRoutePoints(input.routePoints),
  };
}

/* ── 뷰모델 ────────────────────────────────────────────────── */

export type StickerViewModel = {
  dateDot: string;
  dateShort: string;
  monthDay: string;
  /** "TUE" */
  weekdayEn: string;
  /** "TUESDAY" */
  weekdayFullEn: string;
  activityLabel: string;
  /** "13.22" */
  distance: string;
  /** "13.22 km" */
  distanceText: string;
  /** "4'32"" */
  pace: string;
  /** "4'32"/km" */
  paceText: string;
  /** "1:00:01" */
  clock: string;
  /** "4:31 /km" — 콜론식 페이스 (스트라바식) */
  paceColonText: string;
  /** "43m 37s" — 컴팩트 시간 */
  timeCompact: string;
  /** "DEC 25, 2026" */
  dateUpper: string;
  /** "DEC 25" */
  monthDayUpper: string;
  /** "NO. 1225" — Race Pass Ticket 티켓 번호 */
  passNo: string;
  avgHr: number | null;
  maxHr: number | null;
  /** "128 bpm" */
  avgHrText: string | null;
  /** "MAX 149 bpm" */
  maxHrText: string | null;
  cadenceSpm: number | null;
  /** "168 spm" */
  cadenceText: string | null;
  caloriesKcal: number | null;
  /** "412 kcal" */
  caloriesText: string | null;
  elevationGainM: number | null;
  elevationLossM: number | null;
  /** "↑ 42 m" → "ELEV +42 m" */
  elevationGainText: string | null;
  /** "↓ 38 m" → "LOSS -38 m" */
  elevationLossText: string | null;
  /** "ELEV +42 m / LOSS -38 m" (한쪽만 있으면 그 하나) */
  elevationText: string | null;
  hasCadence: boolean;
  hasCalories: boolean;
  hasElevation: boolean;
  /** 컴팩트 한 줄용 조각 (값이 있는 것만): ["CADENCE 168 spm", "CAL 412 kcal", "ELEV +42 m / LOSS -38 m"] */
  extraChips: string[];
  /** 지도 포스터 하단 컴팩트 줄: "HR 128 bpm · CADENCE 168 spm · CAL 412 kcal · ELEV +42 m / LOSS -38 m" (없으면 null) */
  extraLine: string | null;
  zone: StickerZone | null;
  kmSplits: StickerSplit[];
  lapSplits: StickerSplit[];
  hasKmSplits: boolean;
  hasLapSplits: boolean;
  hasHr: boolean;
  /** GPS 코스 [lat, lng][] */
  routePoints: StickerRoutePoint[];
  hasRoute: boolean;
};

export function buildStickerViewModel(
  record: StickerRunRecord,
  opts?: { hrMax?: number | null },
): StickerViewModel {
  const distance = formatStickerKm(record.distanceKm);
  const pace = formatStickerPace(record.paceSecPerKm);
  const clock = formatStickerClock(record.durationSec);
  const kmSplits = extractKmSplits(record.laps);
  const lapSplits = extractLapSplits(record.laps);
  const zone = computeStickerZone(record.avgHr, opts?.hrMax ?? 175);
  const cadenceText = record.cadenceSpm != null ? `${record.cadenceSpm} spm` : null;
  const caloriesText = record.caloriesKcal != null ? `${record.caloriesKcal} kcal` : null;
  const elevationGainText = record.elevationGainM != null ? `ELEV +${record.elevationGainM} m` : null;
  const elevationLossText = record.elevationLossM != null ? `LOSS -${record.elevationLossM} m` : null;
  const elevationText =
    elevationGainText && elevationLossText
      ? `${elevationGainText} / ${elevationLossText}`
      : (elevationGainText ?? elevationLossText);
  const extraChips = [
    cadenceText ? `CADENCE ${cadenceText}` : null,
    caloriesText ? `CAL ${caloriesText}` : null,
    elevationText,
  ].filter((s): s is string => s != null);
  const extraLineParts = [
    record.avgHr != null ? `HR ${record.avgHr} bpm` : null,
    ...extraChips,
  ].filter((s): s is string => s != null);
  const extraLine = extraLineParts.length > 0 ? extraLineParts.join(" · ") : null;
  return {
    dateDot: formatStickerDateDot(record.dateKey),
    dateShort: formatStickerShortDate(record.dateKey),
    monthDay: formatStickerMonthDay(record.dateKey),
    weekdayEn: formatStickerWeekdayEn(record.dateKey),
    weekdayFullEn: formatStickerWeekdayFullEn(record.dateKey),
    activityLabel: record.activityLabel,
    distance,
    distanceText: `${distance} km`,
    pace,
    paceText: pace === "-" ? "-" : `${pace}/km`,
    clock,
    paceColonText: pace === "-" ? "-" : `${formatStickerPaceColon(record.paceSecPerKm)} /km`,
    timeCompact: formatStickerDurationCompact(record.durationSec),
    dateUpper: formatStickerDateUpper(record.dateKey),
    monthDayUpper: formatStickerMonthDayUpper(record.dateKey),
    passNo: formatStickerPassNo(record.dateKey),
    avgHr: record.avgHr,
    maxHr: record.maxHr,
    avgHrText: record.avgHr != null ? `${record.avgHr} bpm` : null,
    maxHrText: record.maxHr != null ? `MAX ${record.maxHr} bpm` : null,
    cadenceSpm: record.cadenceSpm,
    cadenceText,
    caloriesKcal: record.caloriesKcal,
    caloriesText,
    elevationGainM: record.elevationGainM,
    elevationLossM: record.elevationLossM,
    elevationGainText,
    elevationLossText,
    elevationText,
    hasCadence: record.cadenceSpm != null,
    hasCalories: record.caloriesKcal != null,
    hasElevation: elevationText != null,
    extraChips,
    extraLine,
    zone,
    kmSplits,
    lapSplits,
    hasKmSplits: kmSplits.length > 0,
    hasLapSplits: lapSplits.length > 0,
    hasHr: record.avgHr != null,
    routePoints: record.routePoints,
    hasRoute: record.routePoints.length >= 2,
  };
}

/* ── KM Splits · 랩타임 스플릿 행 레이아웃 ──────────────────── */

/** 스플릿 막대 최대 표시 행 수 (초과분은 "… 외 N랩" 안내) */
export const STICKER_SPLIT_MAX_ROWS = 20;

/** 행 피치(막대 + 행 사이 간격) 상한 — 글씨를 키운 만큼 행 간격도 여유 있게 */
export const STICKER_SPLIT_MAX_ROW_STEP = 78;

/** 행 라벨·페이스 글자 크기 상한/하한 (36px 굵게) */
export const STICKER_SPLIT_FONT_MAX = 36;
export const STICKER_SPLIT_FONT_MIN = 26;
/** 막대 두께 상한/하한 */
export const STICKER_SPLIT_BAR_MAX_H = 30;
export const STICKER_SPLIT_BAR_MIN_H = 14;

/** 스플릿 헤더 타이포 — 제목 40px · 강조선 · 부제 29px */
export const STICKER_SPLIT_TITLE_SIZE = 40;
export const STICKER_SPLIT_SUB_SIZE = 29;
/** 제목 기준선 → 포인트 강조선 상단 */
export const STICKER_SPLIT_TITLE_TO_DASH = 20;
/** 제목 기준선 → 부제 기준선 */
export const STICKER_SPLIT_TITLE_TO_SUB = 66;
/** 부제 기준선 → 본문(막대·빈 안내) 상단 */
export const STICKER_SPLIT_SUB_TO_BODY = 72;
/** 본문 아래끝 → CREWONE 기준선 */
export const STICKER_SPLIT_BODY_TO_BRAND = 78;
/** 하단 CREWONE 글자 크기 */
export const STICKER_SPLIT_BRAND_SIZE = 26;
/** 제목 기준선 위 시각 여백(대문자 높이) · 브랜드 기준선 아래 여백 */
export const STICKER_SPLIT_HEADER_TOP_PAD = 44;
export const STICKER_SPLIT_BRAND_BOTTOM_PAD = 10;

/** 행 피치 계산용 상·하한 (20행까지도 캔버스 안에 들어오게) */
export const STICKER_SPLIT_AREA_TOP = 456;
export const STICKER_SPLIT_AREA_BOTTOM = 1608;
/** "… 외 N랩" 안내를 아래에 둘 때 행 블록 하한 */
export const STICKER_SPLIT_AREA_BOTTOM_OVERFLOW = 1556;
/** 헤더·본문·브랜드 한 묶음의 세로 중심 — 캔버스 정중앙(1080×1920) */
export const STICKER_SPLIT_CENTER_Y = 960;

/* ── 빈 상태 안내 (NO SPLIT DATA · NO GPS DATA) — 한 덩어리로 중앙 배치 ── */

export const STICKER_QUIET_TITLE_SIZE = 40;
export const STICKER_QUIET_MSG_SIZE = 28;
export const STICKER_QUIET_DASH_W = 56;
export const STICKER_QUIET_DASH_H = 5;
/** 강조선 상단 → 제목 기준선 */
export const STICKER_QUIET_DASH_TO_TITLE = 50;
/** 제목 기준선 → 안내 문구 기준선 */
export const STICKER_QUIET_TITLE_TO_MSG = 48;
/** 안내 블록 전체 높이 (강조선 상단 ~ 안내 문구 아래끝) */
export const STICKER_QUIET_BLOCK_H = 108;
/** 안내 블록 아래끝 → CREWONE 기준선 */
export const STICKER_QUIET_BRAND_GAP = 76;

export type StickerSplitGroup = {
  /** 제목 기준선 y */
  titleY: number;
  /** 포인트 컬러 강조선 상단 y */
  dashY: number;
  /** 부제 기준선 y */
  subY: number;
  /** 본문(막대 또는 빈 안내) 상단 y */
  bodyTop: number;
  /** 본문 아래끝 y */
  bodyBottom: number;
  /** CREWONE 기준선 y */
  brandY: number;
};

/**
 * 헤더(제목·강조선·부제) · 본문 · CREWONE 을 한 묶음으로 캔버스 중앙에 배치한다.
 *  · 본문 높이(bodyH)만 주면 나머지 기준선을 전부 계산한다 — 빈 상태도 같은 틀로 중앙에 모인다.
 */
export function computeSplitGroup(bodyH: number): StickerSplitGroup {
  const h = Math.max(0, Number(bodyH) || 0);
  const total =
    STICKER_SPLIT_HEADER_TOP_PAD +
    STICKER_SPLIT_TITLE_TO_SUB +
    STICKER_SPLIT_SUB_TO_BODY +
    h +
    STICKER_SPLIT_BODY_TO_BRAND +
    STICKER_SPLIT_BRAND_BOTTOM_PAD;
  const top = Math.round(STICKER_SPLIT_CENTER_Y - total / 2);
  const titleY = top + STICKER_SPLIT_HEADER_TOP_PAD;
  const dashY = titleY + STICKER_SPLIT_TITLE_TO_DASH;
  const subY = titleY + STICKER_SPLIT_TITLE_TO_SUB;
  const bodyTop = subY + STICKER_SPLIT_SUB_TO_BODY;
  return {
    titleY,
    dashY,
    subY,
    bodyTop,
    bodyBottom: bodyTop + h,
    brandY: bodyTop + h + STICKER_SPLIT_BODY_TO_BRAND,
  };
}

export type StickerSplitLayout = StickerSplitGroup & {
  /** 행 피치 (막대 높이 + 막대 사이 간격) */
  rowH: number;
  /** 막대 높이 */
  barH: number;
  /** 행 라벨(1 · 1랩) 글자 크기 */
  labelSize: number;
  /** 페이스 글자 크기 */
  paceSize: number;
  /** 첫 행 슬롯의 상단 y */
  startY: number;
  /** 막대 블록 전체 높이 */
  blockH: number;
  /** 마지막 행 슬롯의 하단 y */
  endY: number;
  /** "… 외 N랩" 기준선 y (초과 없으면 null) */
  overflowNoteY: number | null;
};

/** 행 수에 따라 행 피치·글자·막대 두께를 정하고, 헤더·본문·브랜드를 한 묶음으로 중앙 배치 */
export function computeSplitLayout(rowCount: number, opts?: { hasOverflow?: boolean }): StickerSplitLayout {
  const count = Math.max(1, Math.min(STICKER_SPLIT_MAX_ROWS, Math.floor(rowCount) || 1));
  const hasOverflow = Boolean(opts?.hasOverflow);
  const areaBottom = hasOverflow ? STICKER_SPLIT_AREA_BOTTOM_OVERFLOW : STICKER_SPLIT_AREA_BOTTOM;
  const rowH = Math.min(STICKER_SPLIT_MAX_ROW_STEP, Math.floor((areaBottom - STICKER_SPLIT_AREA_TOP) / count));
  // 막대는 행 피치의 약 38% — 두께 14~30px 범위
  const barH = Math.max(
    STICKER_SPLIT_BAR_MIN_H,
    Math.min(STICKER_SPLIT_BAR_MAX_H, Math.round(rowH * 0.38)),
  );
  const fontFloor = Math.max(STICKER_SPLIT_FONT_MIN, rowH - 20);
  const labelSize = Math.min(STICKER_SPLIT_FONT_MAX, fontFloor);
  const paceSize = labelSize;
  const blockH = rowH * count;
  const overflowNoteGap = hasOverflow ? 36 : 0;
  const group = computeSplitGroup(blockH + overflowNoteGap);
  return {
    ...group,
    rowH,
    barH,
    labelSize,
    paceSize,
    startY: group.bodyTop,
    blockH,
    endY: group.bodyTop + blockH,
    overflowNoteY: hasOverflow ? group.bodyTop + blockH + overflowNoteGap : null,
  };
}

/* ── 스플릿 가로 컬럼 — 막대와 오른쪽 페이스 라벨이 절대 겹치지 않게 동적 계산 ── */

/** 막대 시작 x — 굵어진 행 라벨(LAP 20 · 1~20)이 들어갈 왼쪽 칼럼 확보 */
export const STICKER_SPLIT_BAR_X = 264;
/** 오른쪽 페이스 라벨의 오른끝 x */
export const STICKER_SPLIT_RIGHT_EDGE = 1012;
/** 막대 끝과 라벨 왼끝 사이 최소 여백(px) */
export const STICKER_SPLIT_LABEL_GAP = 32;
/** 라벨이 짧을 때 막대 최대 폭 */
export const STICKER_SPLIT_BAR_MAX_W = 584;

/** 스플릿 오른쪽 라벨 문구 — 부분 랩은 거리(0.05km)까지 붙인다 */
export function splitPaceText(split: Pick<StickerSplit, "paceLabel" | "distanceKm" | "isPartial">): string {
  return split.isPartial ? `${split.paceLabel} · ${split.distanceKm}km` : split.paceLabel;
}

export type StickerSplitColumns = {
  barX: number;
  rightEdge: number;
  /** 표시된 행 중 가장 긴 라벨의 실측 폭 */
  maxLabelW: number;
  labelGap: number;
  /** 막대가 쓸 수 있는 최대 폭 */
  barMaxW: number;
  /** 가장 긴 막대의 오른쪽 끝 x */
  barRightMax: number;
  /** 가장 긴 라벨의 왼쪽 끝 x */
  labelLeftMin: number;
};

/**
 * 가장 긴 라벨 실측 폭(maxLabelW)에 맞춰 막대 최대 폭을 줄여
 * `barRightMax <= labelLeftMin - labelGap` 을 항상 보장한다.
 */
export function computeSplitColumns(maxLabelW: number): StickerSplitColumns {
  const labelW = Math.max(0, Number.isFinite(Number(maxLabelW)) ? Number(maxLabelW) : 0);
  const available = STICKER_SPLIT_RIGHT_EDGE - labelW - STICKER_SPLIT_LABEL_GAP - STICKER_SPLIT_BAR_X;
  const barMaxW = Math.max(0, Math.min(STICKER_SPLIT_BAR_MAX_W, Math.floor(available)));
  return {
    barX: STICKER_SPLIT_BAR_X,
    rightEdge: STICKER_SPLIT_RIGHT_EDGE,
    maxLabelW: labelW,
    labelGap: STICKER_SPLIT_LABEL_GAP,
    barMaxW,
    barRightMax: STICKER_SPLIT_BAR_X + barMaxW,
    labelLeftMin: STICKER_SPLIT_RIGHT_EDGE - labelW,
  };
}

/* ── 스트라바식 스탯 행 (값이 없는 항목은 자동 생략) ─────────── */

export type StickerStatPair = { label: string; value: string };

type StickerStatSource = Pick<
  StickerViewModel,
  "distanceText" | "paceColonText" | "timeCompact" | "caloriesKcal" | "avgHr" | "cadenceSpm"
>;

/** Full Vertical Stack 행 순서 — Distance · Pace · Time · Cal · Avg HR · Avg Cadence (값 없는 항목 생략) */
export function stickerStatRows(vm: StickerStatSource): StickerStatPair[] {
  const rows: StickerStatPair[] = [
    { label: "Distance", value: vm.distanceText },
    { label: "Pace", value: vm.paceColonText },
    { label: "Time", value: vm.timeCompact },
  ];
  if (vm.caloriesKcal != null) rows.push({ label: "Cal", value: `${vm.caloriesKcal} Cal` });
  if (vm.avgHr != null) rows.push({ label: "Avg HR", value: `${vm.avgHr} bpm` });
  if (vm.cadenceSpm != null) rows.push({ label: "Avg Cadence", value: `${vm.cadenceSpm} spm` });
  return rows;
}

/**
 * Route Overlay 2열 스택 지표 — 값이 있는 항목만 순서대로 고른다 (최대 4개)
 *   [PACE, TIME, AVG HR, CAL, CADENCE, ELEV] → 좌우 2열(홀수=왼쪽 · 짝수=오른쪽)에 배치
 *  · 값이 없으면 그 항목은 자동 생략 (가짜 0 금지) — 실내/트레드밀 기록도 스택이 깔끔하게 유지된다
 */
export function routeOverlayStatPairs(
  vm: Pick<StickerViewModel, "paceColonText" | "timeCompact" | "avgHr" | "caloriesKcal" | "cadenceSpm" | "elevationGainM">,
): StickerStatPair[] {
  const candidates: Array<StickerStatPair | null> = [
    vm.paceColonText && vm.paceColonText !== "-" ? { label: "PACE", value: vm.paceColonText } : null,
    vm.timeCompact && vm.timeCompact !== "-" ? { label: "TIME", value: vm.timeCompact } : null,
    vm.avgHr != null ? { label: "AVG HR", value: `${vm.avgHr} bpm` } : null,
    vm.caloriesKcal != null ? { label: "CAL", value: `${vm.caloriesKcal} kcal` } : null,
    vm.cadenceSpm != null ? { label: "CADENCE", value: `${vm.cadenceSpm} spm` } : null,
    vm.elevationGainM != null ? { label: "ELEV", value: `+${vm.elevationGainM} m` } : null,
  ];
  return candidates.filter((c): c is StickerStatPair => c !== null).slice(0, 4);
}

/** 3×2 그리드 6칸 — [Distance, Pace, Avg HR, Time, Cal, Avg Cadence] (값 없는 칸은 null) */
export function stickerGridCells(vm: StickerStatSource): Array<StickerStatPair | null> {
  return [
    { label: "Distance", value: vm.distanceText },
    { label: "Pace", value: vm.paceColonText },
    vm.avgHr != null ? { label: "Avg HR", value: `${vm.avgHr} bpm` } : null,
    { label: "Time", value: vm.timeCompact },
    vm.caloriesKcal != null ? { label: "Cal", value: `${vm.caloriesKcal} Cal` } : null,
    vm.cadenceSpm != null ? { label: "Avg Cadence", value: `${vm.cadenceSpm} spm` } : null,
  ];
}

/* ── 3번 Outline Pill Cloud — 좌측 정렬 3줄 컴팩트 태그 클라우드 ── */

export type StickerTagPill = {
  /** 표시 문구 (영문 대문자) — 엠블럼만 있는 태그면 생략 */
  text?: string;
  /** 크루원 ∞ 엠블럼 */
  emblem?: boolean;
  /** 포인트 컬러 강조 태그 (맨 앞 엠블럼 태그) */
  accent?: boolean;
  /** 굵은 강조 글자 */
  bold?: boolean;
};

export type StickerTagCloudSource = Pick<
  StickerViewModel,
  | "distance"
  | "paceColonText"
  | "timeCompact"
  | "monthDayUpper"
  | "avgHr"
  | "cadenceSpm"
  | "caloriesKcal"
  | "elevationGainM"
  | "elevationLossM"
>;

/**
 * Outline Pill Cloud 3줄 태그 (좌측 정렬 · 계단식 중앙 배열 탈피):
 *   1줄  [∞ CREWONE]  [DEC 25]
 *   2줄  [9.66 KM]  [4:31 /KM]  [43M 37S]
 *   3줄  [142 BPM]  [156 SPM]  [552 CAL]  (+ 오르내리막이 있으면 ELEV/LOSS 태그)
 * 값이 없는 태그는 자동 생략한다 (가짜 0 금지).
 */
export function stickerTagCloudRows(vm: StickerTagCloudSource): StickerTagPill[][] {
  const rows: StickerTagPill[][] = [];
  rows.push([
    { emblem: true, accent: true, bold: true, text: STICKER_BRAND },
    { text: vm.monthDayUpper },
  ]);
  const row2: StickerTagPill[] = [];
  if (vm.distance && vm.distance !== "-") row2.push({ text: `${vm.distance.toUpperCase()} KM` });
  if (vm.paceColonText && vm.paceColonText !== "-") row2.push({ text: vm.paceColonText.toUpperCase() });
  if (vm.timeCompact && vm.timeCompact !== "-") row2.push({ text: vm.timeCompact.toUpperCase() });
  if (row2.length > 0) rows.push(row2);
  const row3: StickerTagPill[] = [];
  if (vm.avgHr != null) row3.push({ text: `${vm.avgHr} BPM` });
  if (vm.cadenceSpm != null) row3.push({ text: `${vm.cadenceSpm} SPM` });
  if (vm.caloriesKcal != null) row3.push({ text: `${vm.caloriesKcal} CAL` });
  if (vm.elevationGainM != null) row3.push({ text: `ELEV +${vm.elevationGainM} M` });
  if (vm.elevationLossM != null) row3.push({ text: `LOSS -${vm.elevationLossM} M` });
  if (row3.length > 0) rows.push(row3);
  return rows;
}

/** 템플릿이 데이터 부족으로 안내 상태를 그려야 할 때의 문구 (없으면 null) */
export function stickerTemplateNotice(
  templateId: StickerTemplateId,
  vm: Pick<StickerViewModel, "kmSplits" | "lapSplits" | "hasHr" | "hasRoute">,
): string | null {
  if (templateId === "kmSplits" && vm.kmSplits.length === 0) return STICKER_NO_SPLIT_MESSAGE;
  if (templateId === "lapSplits" && vm.lapSplits.length === 0) return STICKER_NO_SPLIT_MESSAGE;
  if (templateId === "route" && !vm.hasRoute) return STICKER_NO_ROUTE_MESSAGE;
  if (templateId === "mapPoster" && !vm.hasRoute) return STICKER_NO_MAP_MESSAGE;
  return null;
}
