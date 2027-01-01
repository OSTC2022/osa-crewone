/**
 * 크루원(CrewOne) 대회 완주 기록증 카드 — 순수 데이터·포맷·페이스·코스 투영 (서버·클라이언트·단위 테스트 공용)
 *
 *  · 브라우저 Canvas 렌더러(components/race-certificate-canvas.ts)가 이 모듈의 뷰모델만 보고
 *    완주 기록증 PNG 3포맷을 그린다:
 *      1) 9:16 STORY(1080×1920)  2) 4:5 FEED(1080×1350)  3) STICKER(1080×1920 · 배경 완전 투명 α=0)
 *  · 디자인: 영문 미니멀 타이포 + 여백 + 크루원 ∞ 엠블럼 + crewone.co.kr 워터마크 (큰 박스·과한 장식 금지)
 *  · 대회방(/live/[key])의 완주 기록 목록도 이 모듈의 순수 함수로 만든다:
 *      - live_runners + live_splits(골인 지점 통과) → 완주 타임
 *      - crew_official_records(대회명·날짜·종목 매칭) → 공식 기록
 *  · `@/` 별칭 import 없이 단독으로 동작하게 둔다 (node --test 타입 스트리핑 단위 테스트용).
 */

export const CERT_WIDTH = 1080;
/** 하단 브랜드 워드마크 — 타 브랜드 로고·이름은 절대 쓰지 않는다 */
export const CERT_BRAND = "CREWONE";
/** 바이럴 워터마크 */
export const CERT_WATERMARK = "crewone.co.kr";
/** 크루원 엠블럼 자산(무한루프 C·O 심볼 · 투명 PNG 512×512) — 캔버스에서 단색 실루엣으로 틴팅해 그린다 */
export const CERT_EMBLEM_SRC = "/crewone-symbol.png";
/** 엠블럼 PNG 안에서 실제 그림이 차지하는 가로 비율(19..494 / 512) — 시각 폭 → drawImage 크기 환산용 */
export const CERT_EMBLEM_WIDTH_RATIO = 0.93;

/** 이미지 안 문구 — 전부 영문 */
export const CERT_HEADER_LABEL = "FINISHER CERTIFICATE";
export const CERT_PACE_LABEL = "AVERAGE PACE";
export const CERT_PLACEHOLDER_RACE = "RACE NAME";
export const CERT_PLACEHOLDER_NAME = "YOUR NAME";
export const CERT_PLACEHOLDER_TIME = "--:--:--";
export const CERT_PLACEHOLDER_PACE = "--:--";

/** 예시로 채우기 — 비로그인 체험용 샘플 기록 (실제 회원·운영자 이름이 아닌 중립 예시: 홍길동) */
export const CERT_SAMPLE = {
  raceName: "SEOUL MARATHON 2027",
  eventId: "full",
  time: "3:14:22",
  dateKey: "2027-03-21",
  runnerName: "HONG GILDONG",
  bibNumber: "1225",
  crewName: "RUNNING CREW",
} as const;

/* ── 3포맷 ───────────────────────────────────────────────────── */

export type CertFormatId = "story" | "feed" | "sticker";

export type CertFormatDef = {
  id: CertFormatId;
  /** 버튼에 표시하는 이름 (영문) */
  name: string;
  /** 짧은 한글 설명 */
  sub: string;
  width: number;
  height: number;
  /** 배경이 완전히 투명한 PNG (α=0) */
  transparent: boolean;
};

export const CERT_FORMATS: readonly CertFormatDef[] = [
  { id: "story", name: "9:16 STORY", sub: "인스타 스토리", width: 1080, height: 1920, transparent: false },
  { id: "feed", name: "4:5 FEED", sub: "인스타 피드", width: 1080, height: 1350, transparent: false },
  { id: "sticker", name: "STICKER (PNG)", sub: "투명 PNG · 사진 위에", width: 1080, height: 1920, transparent: true },
];

export function certFormatById(id: string | null | undefined): CertFormatDef {
  return CERT_FORMATS.find((f) => f.id === id) ?? CERT_FORMATS[0];
}

/* ── 5테마 (포인트 컬러) ─────────────────────────────────────── */

export type CertThemeId = "blue" | "white" | "black" | "orange" | "lime";

export type CertThemeDef = {
  id: CertThemeId;
  name: string;
  /** 폼 칩 스와치 색 */
  swatch: string;
  /** 포스터 포인트 컬러 — 장식선·코스·페이스·엠블럼 */
  accent: string;
  /** 스티커(투명 PNG) 위 포인트 컬러 */
  stickerAccent: string;
  /** 포스터 배경 (위→아래 그라데이션) */
  bgTop: string;
  bgBottom: string;
  /** 시간(hero) 뒤 은은한 포인트 글로우 */
  glow: string;
  glowFade: string;
  /** 포스터 글자 */
  posterFg: string;
  posterSub: string;
  posterLine: string;
  /** 스티커(투명 PNG) 잉크 — 화이트 글자는 다크 체크보드, 블랙 글자는 라이트 체크보드 미리보기 */
  stickerInk: "white" | "black";
  stickerInkColor: string;
  stickerSubColor: string;
  stickerShadow: string;
};

/** 기본 테마 — 크루원 블루 */
export const CERT_DEFAULT_THEME: CertThemeId = "blue";

export const CERT_THEMES: readonly CertThemeDef[] = [
  {
    id: "blue",
    name: "블루",
    swatch: "#2563EB",
    accent: "#5B9BFF",
    stickerAccent: "#3B82F6",
    bgTop: "#060F26",
    bgBottom: "#0B1F52",
    glow: "rgba(37,99,235,0.50)",
    glowFade: "rgba(37,99,235,0)",
    posterFg: "#FFFFFF",
    posterSub: "rgba(219,234,254,0.80)",
    posterLine: "rgba(147,197,253,0.30)",
    stickerInk: "white",
    stickerInkColor: "#FFFFFF",
    stickerSubColor: "rgba(255,255,255,0.84)",
    stickerShadow: "rgba(2,6,23,0.55)",
  },
  {
    id: "white",
    name: "화이트",
    swatch: "#F8FAFC",
    accent: "#2563EB",
    stickerAccent: "#FFFFFF",
    bgTop: "#FFFFFF",
    bgBottom: "#EAF1FF",
    glow: "rgba(37,99,235,0.16)",
    glowFade: "rgba(37,99,235,0)",
    posterFg: "#0B1220",
    posterSub: "rgba(51,65,85,0.80)",
    posterLine: "rgba(15,23,42,0.14)",
    stickerInk: "white",
    stickerInkColor: "#FFFFFF",
    stickerSubColor: "rgba(255,255,255,0.84)",
    stickerShadow: "rgba(2,6,23,0.55)",
  },
  {
    id: "black",
    name: "블랙",
    swatch: "#0B0B0E",
    accent: "#F4F4F5",
    stickerAccent: "#0F172A",
    bgTop: "#050507",
    bgBottom: "#131318",
    glow: "rgba(255,255,255,0.10)",
    glowFade: "rgba(255,255,255,0)",
    posterFg: "#FFFFFF",
    posterSub: "rgba(244,244,245,0.62)",
    posterLine: "rgba(255,255,255,0.16)",
    stickerInk: "black",
    stickerInkColor: "#0F172A",
    stickerSubColor: "rgba(15,23,42,0.78)",
    stickerShadow: "rgba(255,255,255,0.9)",
  },
  {
    id: "orange",
    name: "오렌지",
    swatch: "#F95D1F",
    accent: "#F95D1F",
    stickerAccent: "#F95D1F",
    bgTop: "#140B06",
    bgBottom: "#2A1307",
    glow: "rgba(249,93,31,0.36)",
    glowFade: "rgba(249,93,31,0)",
    posterFg: "#FFFFFF",
    posterSub: "rgba(255,237,228,0.78)",
    posterLine: "rgba(253,186,116,0.26)",
    stickerInk: "white",
    stickerInkColor: "#FFFFFF",
    stickerSubColor: "rgba(255,255,255,0.84)",
    stickerShadow: "rgba(2,6,23,0.55)",
  },
  {
    id: "lime",
    name: "라임",
    swatch: "#A3E635",
    accent: "#A3E635",
    stickerAccent: "#A3E635",
    bgTop: "#080E05",
    bgBottom: "#14210A",
    glow: "rgba(163,230,53,0.28)",
    glowFade: "rgba(163,230,53,0)",
    posterFg: "#FFFFFF",
    posterSub: "rgba(236,252,203,0.78)",
    posterLine: "rgba(190,242,100,0.26)",
    stickerInk: "white",
    stickerInkColor: "#FFFFFF",
    stickerSubColor: "rgba(255,255,255,0.84)",
    stickerShadow: "rgba(2,6,23,0.55)",
  },
];

export function certThemeById(id: string | null | undefined): CertThemeDef {
  return CERT_THEMES.find((t) => t.id === id) ?? CERT_THEMES[0];
}

/* ── 종목 ────────────────────────────────────────────────────── */

export type CertEventDef = {
  id: string;
  /** 이미지 안 종목 표기 (영문 대문자) */
  label: string;
  /** 폼 안내용 한글 이름 */
  name: string;
  km: number;
  distanceLabel: string;
};

export const CERT_EVENTS: readonly CertEventDef[] = [
  { id: "full", label: "FULL", name: "풀코스", km: 42.195, distanceLabel: "42.195 KM" },
  { id: "half", label: "HALF", name: "하프", km: 21.0975, distanceLabel: "21.0975 KM" },
  { id: "10k", label: "10K", name: "10K", km: 10, distanceLabel: "10 KM" },
  { id: "5k", label: "5K", name: "5K", km: 5, distanceLabel: "5 KM" },
  { id: "ultra", label: "ULTRA", name: "울트라 100K", km: 100, distanceLabel: "100 KM" },
];

export function certEventById(id: string | null | undefined): CertEventDef {
  return CERT_EVENTS.find((e) => e.id === id) ?? CERT_EVENTS[0];
}

/** 대회 거리(km) → 가까운 종목 프리셋 (±0.5km 또는 2% 이내만 인정, 아니면 null → 직접입력 칩) */
export function certEventFromDistanceKm(km: number | null | undefined): CertEventDef | null {
  const v = Number(km);
  if (!Number.isFinite(v) || v <= 0) return null;
  let best: CertEventDef | null = null;
  let bestDiff = Infinity;
  for (const e of CERT_EVENTS) {
    const diff = Math.abs(e.km - v);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = e;
    }
  }
  if (!best) return null;
  const tol = Math.max(0.5, best.km * 0.02);
  return bestDiff <= tol ? best : null;
}

export function certCustomEvent(km: number): CertEventDef {
  const v = Math.round(Number(km) * 100) / 100;
  return {
    id: "custom",
    label: `${v}K`,
    name: `대회 거리 ${v}km`,
    km: v,
    distanceLabel: certDistanceLabel(v),
  };
}

export function certDistanceLabel(km: number | null | undefined): string {
  const v = Number(km);
  if (!Number.isFinite(v) || v <= 0) return "";
  if (Math.abs(v - 42.195) < 0.01) return "42.195 KM";
  if (Math.abs(v - 21.0975) < 0.01) return "21.0975 KM";
  const rounded = Math.round(v * 100) / 100;
  return `${rounded} KM`;
}

/* ── 완주 타임 · 평균 페이스 · 날짜 ─────────────────────────── */

/**
 * 완주 기록 문자열 파싱 → 초
 *  · "3:14:22" / "3.14.22" / "3:14'22\"" / "3h14m22s" / "38:12"(분:초) 허용
 *  · 콜론 없이 숫자만 있는 "31422" 같은 모호한 입력은 거부한다.
 */
export function parseCertTime(input: unknown): number | null {
  let raw = String(input ?? "")
    .trim()
    .replace(/\s+/g, "");
  if (!raw) return null;
  raw = raw
    .replace(/[′’']/g, ":")
    .replace(/[″”"]/g, "")
    .replace(/\./g, ":")
    .replace(/,/g, ":");
  const hm = /^(\d{1,2})h(\d{1,2})m(\d{1,2})s?$/i.exec(raw);
  if (hm) raw = `${Number(hm[1])}:${Number(hm[2])}:${Number(hm[3])}`;
  if (!/^\d{1,2}(:\d{1,2}){1,2}$/.test(raw)) return null;
  const parts = raw.split(":").map(Number);
  let h = 0;
  let m = 0;
  let s = 0;
  if (parts.length === 3) {
    [h, m, s] = parts;
    if (m > 59 || s > 59) return null;
  } else {
    [m, s] = parts;
    if (s > 59 || m > 599) return null;
  }
  if (h > 99) return null;
  const total = h * 3600 + m * 60 + s;
  return total > 0 ? total : null;
}

/** 초 → "3:14:22" (1시간 미만은 "38:12") · 유효하지 않으면 "" */
export function formatCertTime(seconds: number | null | undefined): string {
  const total = Math.round(Number(seconds ?? 0));
  if (!Number.isFinite(total) || total <= 0) return "";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** 평균 페이스(초/km) = 완주 시간 / 거리(km) */
export function calcCertPaceSeconds(timeSeconds: number | null | undefined, km: number | null | undefined): number | null {
  const t = Number(timeSeconds);
  const d = Number(km);
  if (!Number.isFinite(t) || !Number.isFinite(d) || t <= 0 || d <= 0) return null;
  return t / d;
}

/** 초/km → "4:36" (분:초) · 유효하지 않으면 "" */
export function formatCertPace(secondsPerKm: number | null | undefined): string {
  const v = Number(secondsPerKm);
  if (!Number.isFinite(v) || v <= 0) return "";
  const total = Math.round(v);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** "4:36 /KM" (값이 없으면 "") */
export function certPaceLabel(secondsPerKm: number | null | undefined): string {
  const p = formatCertPace(secondsPerKm);
  return p ? `${p} /KM` : "";
}

const MONTH_EN = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"] as const;

/** "2027-03-21" → "MAR 21 2027" (유효하지 않으면 "") */
export function formatCertDate(dateKey: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateKey ?? "").trim());
  if (!m) return "";
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return "";
  return `${MONTH_EN[mo - 1]} ${d} ${y}`;
}

/* ── 코스 라인 투영 (대회 GPX → 0..1 정규화 좌표) ────────────── */

export type CertCoursePoint = { x: number; y: number };

/**
 * 대회 GPX 좌표([[lat, lng, km], ...] 또는 [lat, lng][])를 정규화 0..1 좌표로 투영한다.
 *  · cos(평균 위도) 로 경도 왜곡을 보정하고, 긴 변을 1로 맞춰 가로세로 비율을 유지한다 (가운데 정렬).
 *  · 유효한 점이 2개 미만이면 빈 배열 — 가짜 코스를 그리지 않는다.
 */
export function projectCertCourse(input: unknown, maxPoints = 400): CertCoursePoint[] {
  if (!Array.isArray(input)) return [];
  const valid: Array<[number, number]> = [];
  for (const p of input) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const lat = Number(p[0]);
    const lng = Number(p[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    valid.push([lat, lng]);
  }
  if (valid.length < 2) return [];

  let sampled = valid;
  if (valid.length > maxPoints && maxPoints >= 2) {
    sampled = [];
    for (let i = 0; i < maxPoints; i += 1) {
      const idx = Math.round((i * (valid.length - 1)) / (maxPoints - 1));
      sampled.push(valid[idx]);
    }
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const [lat, lng] of sampled) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  const midLat = (minLat + maxLat) / 2;
  const midLng = (minLng + maxLng) / 2;
  const cosLat = Math.max(0.01, Math.cos((midLat * Math.PI) / 180));
  const spanX = (maxLng - minLng) * cosLat;
  const spanY = maxLat - minLat;
  const span = Math.max(spanX, spanY);
  if (!Number.isFinite(span) || span < 1e-12) return [];
  return sampled.map(([lat, lng]) => ({
    x: 0.5 + ((lng - midLng) * cosLat) / span,
    y: 0.5 + (midLat - lat) / span,
  }));
}

/* ── 뷰모델 ──────────────────────────────────────────────────── */

export type CertInput = {
  raceName?: string | null;
  eventLabel?: string | null;
  eventKm?: number | null;
  dateKey?: string | null;
  finishTime?: string | null;
  runnerName?: string | null;
  bibNumber?: string | null;
  crewName?: string | null;
  coursePoints?: readonly CertCoursePoint[] | null;
  useCourse?: boolean;
};

export type CertViewModel = {
  raceName: string;
  eventLabel: string;
  distanceLabel: string;
  dateLabel: string;
  timeLabel: string;
  paceValue: string;
  paceLabel: string;
  runnerName: string;
  bibLabel: string;
  crewLabel: string;
  course: CertCoursePoint[];
  timeSeconds: number | null;
  paceSecondsPerKm: number | null;
  /** 대회명과 유효한 완주 기록이 모두 있을 때만 true (저장 가능) */
  ready: boolean;
};

function upperClean(value: unknown): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

/** 배번 표시 — "1225" / "NO. 1225" / "#1225" → "NO. 1225" (비어 있으면 "") */
export function certBibLabel(input: unknown): string {
  const raw = String(input ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(no\.?|number|#)\s*/i, "")
    .replace(/^#/, "");
  if (!raw) return "";
  return `NO. ${raw.toUpperCase()}`;
}

export function buildCertViewModel(input: CertInput): CertViewModel {
  const raceName = upperClean(input.raceName);
  const eventLabel = upperClean(input.eventLabel) || "FULL";
  const eventKm = Number(input.eventKm);
  const km = Number.isFinite(eventKm) && eventKm > 0 ? eventKm : certEventById("full").km;
  const timeSeconds = parseCertTime(input.finishTime);
  const paceSecondsPerKm = calcCertPaceSeconds(timeSeconds, km);
  const paceValue = formatCertPace(paceSecondsPerKm);
  const runnerName = upperClean(input.runnerName);
  const crewLabel = upperClean(input.crewName);
  const course = input.useCourse === false ? [] : (input.coursePoints ?? []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  return {
    raceName: raceName || CERT_PLACEHOLDER_RACE,
    eventLabel,
    distanceLabel: certDistanceLabel(km),
    dateLabel: formatCertDate(input.dateKey),
    timeLabel: formatCertTime(timeSeconds) || CERT_PLACEHOLDER_TIME,
    paceValue: paceValue || CERT_PLACEHOLDER_PACE,
    paceLabel: paceValue ? `${paceValue} /KM` : `${CERT_PLACEHOLDER_PACE} /KM`,
    runnerName: runnerName || CERT_PLACEHOLDER_NAME,
    bibLabel: certBibLabel(input.bibNumber),
    crewLabel,
    course: course.length >= 2 ? [...course] : [],
    timeSeconds,
    paceSecondsPerKm,
    ready: raceName.length > 0 && timeSeconds != null,
  };
}

/** 다운로드 파일 이름 — crewone-finisher-{race}-{time}-{format}.png */
export function certFileName(input: { raceName?: string | null; timeLabel?: string | null; format: CertFormatId }): string {
  const rawSlug = String(input.raceName ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  // 영문 알파벳이 하나도 없으면(한글 대회명 등) "race" 로 — 숫자만 남는 어색한 이름 방지
  const slug = /[a-z]/.test(rawSlug) ? rawSlug : "race";
  const time = String(input.timeLabel ?? "").replace(/[^0-9]+/g, "") || "finish";
  return `crewone-finisher-${slug}-${time}-${input.format}.png`;
}

/**
 * 기록증 → 공식랭킹 인증 제출 폼 1탭 연결 URL.
 *  · /ranking?submit=1&event=...&race=...&date=...&time=... → 폼 자동 열림 + 값 미리 채움
 *  · 공식 랭킹 종목은 full/half/10k/5k 4개뿐 — ultra·custom 은 event 를 비운다.
 */
export function certRankingHref(input: {
  eventId?: string | null;
  raceName?: string | null;
  finishTime?: string | null;
  dateKey?: string | null;
}): string {
  const params = new URLSearchParams();
  params.set("submit", "1");
  const id = String(input.eventId ?? "");
  if (id === "full" || id === "half" || id === "10k" || id === "5k") params.set("event", id);
  const race = String(input.raceName ?? "").trim();
  if (race) params.set("race", race);
  const timeSeconds = parseCertTime(input.finishTime);
  if (timeSeconds != null && (id === "full" || id === "half" || id === "10k" || id === "5k")) {
    params.set("time", formatCertTime(timeSeconds));
  }
  const date = String(input.dateKey ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) params.set("date", date);
  return `/ranking?${params.toString()}`;
}

/* ── 대회방 완주 기록 (live_runners + live_splits · crew_official_records) ── */

export type RaceFinishRecord = {
  id: string;
  name: string;
  crewName: string | null;
  bibNumber: string | null;
  finishSeconds: number;
  timeLabel: string;
  paceValue: string;
  paceLabel: string;
  source: "live" | "official";
  memberId: string | null;
};

export type FinishRoomLite = {
  id: string;
  title: string;
  race_date: string;
  start_time: string;
  distance_km: number;
};

export type FinishRunnerLite = {
  id: string;
  display_name: string;
  bib_number: string;
  start_offset_sec: number;
  member_id?: string | null;
};

export type FinishSplitLite = {
  runner_id: string;
  checkpoint_km: number;
  passed_at: string;
};

export type OfficialFinishLite = {
  id: string;
  memberId?: string | null;
  memberName: string;
  crewName?: string | null;
  distance: string;
  recordSeconds: number;
  raceName: string;
  raceDate?: string | null;
};

/** KST 대회 출발 시각(YYYY-MM-DD + HH:MM) → epoch ms */
export function roomStartMsKst(raceDate: string, startTime: string): number {
  const dm = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(raceDate ?? "").trim());
  const tm = /^(\d{1,2}):(\d{2})/.exec(String(startTime ?? "").trim());
  if (!dm || !tm) return NaN;
  return Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]) - 9, Number(tm[2]));
}

function makeFinishRecord(args: {
  id: string;
  name: string;
  crewName: string | null;
  bibNumber: string | null;
  finishSeconds: number;
  km: number;
  source: "live" | "official";
  memberId: string | null;
}): RaceFinishRecord {
  const paceValue = formatCertPace(calcCertPaceSeconds(args.finishSeconds, args.km));
  return {
    id: args.id,
    name: args.name,
    crewName: args.crewName,
    bibNumber: args.bibNumber,
    finishSeconds: args.finishSeconds,
    timeLabel: formatCertTime(args.finishSeconds),
    paceValue,
    paceLabel: paceValue ? `${paceValue} /KM` : "",
    source: args.source,
    memberId: args.memberId,
  };
}

/** 완주 타임 오름차순 (같으면 이름 가나다순) */
export function sortFinishRecords(records: readonly RaceFinishRecord[]): RaceFinishRecord[] {
  return [...records].sort((a, b) => a.finishSeconds - b.finishSeconds || a.name.localeCompare(b.name, "ko"));
}

/**
 * 라이브 응원방 러너 중 골인 지점(대회 거리 이상) 통과 기록이 있는 러너 → 완주 기록.
 *  · 완주 타임 = 골인 통과 시각 − 대회 출발 시각(KST) − 러너 출발 오프셋(초)
 *  · 48시간을 넘거나 0 이하인 비정상 값은 버린다.
 */
export function buildLiveRoomFinishRecords(
  room: FinishRoomLite,
  runners: readonly FinishRunnerLite[],
  splits: readonly FinishSplitLite[],
): RaceFinishRecord[] {
  const startMs = roomStartMsKst(room.race_date, room.start_time);
  if (!Number.isFinite(startMs)) return [];
  const finishKm = Number(room.distance_km);
  if (!Number.isFinite(finishKm) || finishKm <= 0) return [];

  const finishAtByRunner = new Map<string, string>();
  for (const s of splits) {
    const km = Number(s.checkpoint_km);
    if (!Number.isFinite(km) || km < finishKm - 0.05) continue;
    const passedAt = String(s.passed_at ?? "");
    if (!passedAt) continue;
    const prev = finishAtByRunner.get(s.runner_id);
    if (!prev || passedAt < prev) finishAtByRunner.set(s.runner_id, passedAt);
  }

  const out: RaceFinishRecord[] = [];
  for (const r of runners) {
    const passedAt = finishAtByRunner.get(r.id);
    if (!passedAt) continue;
    const ms = Date.parse(passedAt);
    if (!Number.isFinite(ms)) continue;
    const offset = Math.max(0, Number(r.start_offset_sec) || 0);
    const seconds = Math.round((ms - startMs) / 1000) - offset;
    if (!(seconds > 0) || seconds > 48 * 3600) continue;
    out.push(
      makeFinishRecord({
        id: `live:${r.id}`,
        name: r.display_name,
        crewName: null,
        bibNumber: r.bib_number ? String(r.bib_number) : null,
        finishSeconds: seconds,
        km: finishKm,
        source: "live",
        memberId: r.member_id ?? null,
      }),
    );
  }
  return sortFinishRecords(out);
}

/** 대회명 비교용 키 — 공백·기호·연도·회차를 걷어낸다 ("제21회 2027 서울마라톤" → "서울마라톤") */
export function normalizeRaceKey(name: string | null | undefined): string {
  return String(name ?? "")
    .toLowerCase()
    .replace(/[\s\-_·.,()\[\]{}'"!?~]/g, "")
    .replace(/\d{4}/g, "")
    .replace(/제?\d+회/g, "");
}

function officialDistanceCategory(id: string | null | undefined): string | null {
  const d = String(id ?? "").toLowerCase();
  if (d === "full" || d === "half" || d === "10k" || d === "5k") return d;
  return null;
}

function roomDistanceCategory(km: number): string | null {
  if (!Number.isFinite(km) || km <= 0) return null;
  if (Math.abs(km - 42.195) <= 0.5) return "full";
  if (Math.abs(km - 21.0975) <= 0.4) return "half";
  if (Math.abs(km - 10) <= 0.3) return "10k";
  if (Math.abs(km - 5) <= 0.3) return "5k";
  return null;
}

/** 공식기록이 이 대회방의 기록인지 — 대회명 매칭(종목 일치) 또는 날짜 ±2일 + 종목 일치 */
export function officialRecordMatchesRoom(
  room: Pick<FinishRoomLite, "title" | "race_date" | "distance_km">,
  rec: Pick<OfficialFinishLite, "raceName" | "raceDate" | "distance">,
): boolean {
  const roomCat = roomDistanceCategory(Number(room.distance_km));
  const recCat = officialDistanceCategory(rec.distance);
  const distOk = !roomCat || !recCat || roomCat === recCat;
  if (!distOk) return false;
  const roomKey = normalizeRaceKey(room.title);
  const recKey = normalizeRaceKey(rec.raceName);
  if (roomKey.length >= 3 && recKey.length >= 3 && (roomKey === recKey || recKey.includes(roomKey) || roomKey.includes(recKey))) {
    return true;
  }
  const roomDate = String(room.race_date ?? "").slice(0, 10);
  const recDate = String(rec.raceDate ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(roomDate) || !/^\d{4}-\d{2}-\d{2}$/.test(recDate)) return false;
  const a = Date.parse(`${roomDate}T00:00:00Z`);
  const b = Date.parse(`${recDate}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) <= 2 * 86400000;
}

/** 공식기록 목록에서 이 대회방에 연결된 완주 기록만 골라 만든다 */
export function officialFinishRecordsForRoom(room: FinishRoomLite, official: readonly OfficialFinishLite[]): RaceFinishRecord[] {
  const out: RaceFinishRecord[] = [];
  for (const rec of official) {
    if (!officialRecordMatchesRoom(room, rec)) continue;
    const seconds = Math.round(Number(rec.recordSeconds));
    if (!Number.isFinite(seconds) || seconds <= 0) continue;
    out.push(
      makeFinishRecord({
        id: `official:${rec.id}`,
        name: rec.memberName,
        crewName: rec.crewName ?? null,
        bibNumber: null,
        finishSeconds: seconds,
        km: Number(room.distance_km),
        source: "official",
        memberId: rec.memberId ?? null,
      }),
    );
  }
  return sortFinishRecords(out);
}

/** 라이브 완주 기록 + 공식 기록 합치기 — 같은 이름·같은 타임은 하나로 합치고(실측 우선 + 빠진 크루명 보충) */
export function mergeFinishRecords(live: readonly RaceFinishRecord[], official: readonly RaceFinishRecord[]): RaceFinishRecord[] {
  const byKey = new Map<string, RaceFinishRecord>();
  for (const rec of [...live, ...official]) {
    const key = `${rec.name.trim().toLowerCase()}|${rec.finishSeconds}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, rec);
      continue;
    }
    byKey.set(key, {
      ...prev,
      crewName: prev.crewName ?? rec.crewName,
      bibNumber: prev.bibNumber ?? rec.bibNumber,
      memberId: prev.memberId ?? rec.memberId,
    });
  }
  return sortFinishRecords([...byKey.values()]);
}

/** 이름·크루·배번·타임 검색 (공백으로 여러 단어 AND) */
export function filterFinishRecords(records: readonly RaceFinishRecord[], query: string): RaceFinishRecord[] {
  const tokens = String(query ?? "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return [...records];
  return records.filter((r) => {
    const hay = [r.name, r.crewName ?? "", r.bibNumber ?? "", r.timeLabel, r.source === "official" ? "공식" : "실측"]
      .join(" ")
      .toLowerCase();
    return tokens.every((t) => hay.includes(t));
  });
}
