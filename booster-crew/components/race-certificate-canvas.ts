/**
 * 크루원(CrewOne) 완주 기록증 카드 — 순수 Canvas 2D 렌더러 (클라이언트 전용, React 무관)
 *
 *  · 3포맷: 9:16 STORY(1080×1920) · 4:5 FEED(1080×1350) · STICKER(1080×1920 · 배경 완전 투명 α=0)
 *      - STORY/FEED 는 테마 그라데이션 + 시간 뒤 은은한 포인트 글로우 위에 미니멀 타이포 포스터
 *      - STICKER 는 clearRect 뒤 글자·라인·엠블럼만 그린다 → 사진 위에 얹는 투명 PNG (α=0)
 *  · 사진 배경(선택) — options.photo 가 있으면 테마 배경 대신 사진을 프레임에 꽉 채워 중앙 크롭(드래그·핀치 확대)하고,
 *    가독성 스크림 + 사진용 잉크(스티커와 같은 화이트/블랙 잉크 · 그림자)로 기록증을 그린다.
 *    사진이 없으면 기존 경로 그대로 — STICKER 는 배경 α=0 완전 투명.
 *  · 5테마: 블루(기본) · 화이트 · 블랙 · 오렌지 · 라임
 *  · 이미지 안 문구는 전부 영문 — FINISHER CERTIFICATE · AVERAGE PACE · CREWONE · crewone.co.kr
 *  · 브랜드 마크 자리에는 크루원 엠블럼(/crewone-symbol.png)을 오프스크린 캔버스 source-in 으로
 *    단색 실루엣 틴팅해 그린다 (타사 상표 없음).
 *  · 코스 라인: 대회 GPX 를 projectCertCourse 로 정규화한 좌표를 얇은 포인트 컬러 선으로 — 선택 항목.
 */

import {
  CERT_BRAND,
  CERT_EMBLEM_SRC,
  CERT_EMBLEM_WIDTH_RATIO,
  CERT_HEADER_LABEL,
  CERT_PACE_LABEL,
  CERT_WATERMARK,
  certFormatById,
  certThemeById,
  type CertCoursePoint,
  type CertFormatId,
  type CertThemeDef,
  type CertThemeId,
  type CertViewModel,
} from "@/lib/race-certificate";
import {
  CERT_PHOTO_TOP_SCRIM_RATIO,
  CERT_PHOTO_TOP_SCRIM_STOPS,
  certPhotoScrimColor,
  computeCertPhotoFrame,
  type CertPhotoPlacement,
} from "@/lib/race-certificate-photo";
import { OVERLAY_SCRIM_STOPS, OVERLAY_SCRIM_TOP_RATIO } from "@/lib/run-sticker-overlay";

/** 사진 배경(선택) — 이미 디코딩·EXIF 보정된 사진 소스와 배치·확대·음영 값 */
export type RaceCertPhotoRender = {
  /** ImageBitmap | HTMLImageElement */
  image: CanvasImageSource;
  srcW: number;
  srcH: number;
  /** 확대 배율 1~3 (1 = 프레임을 꼭 채우는 최소 크기) */
  zoom: number;
  /** 사진 위치 0~1 — 0.5,0.5 가운데 (CSS object-position 규칙) */
  placement: CertPhotoPlacement;
  /** 가독성 스크림 (기본 ON) */
  scrim: boolean;
};

export type RaceCertRenderOptions = {
  format: CertFormatId;
  theme: CertThemeId;
  vm: CertViewModel;
  /** 사진 배경 — 없으면(null) 배경은 포스터 그라데이션(STORY/FEED) 또는 완전 투명(STICKER, α=0) */
  photo?: RaceCertPhotoRender | null;
};

type Ctx = CanvasRenderingContext2D;

type Render = {
  ctx: Ctx;
  W: number;
  H: number;
  vm: CertViewModel;
  theme: CertThemeDef;
  format: CertFormatId;
  body: string;
  /** 글자색 (포스터=테마 글자색 · 스티커=잉크색) */
  fg: string;
  sub: string;
  accent: string;
  /** 사진·투명 배경 위 잉크 스타일(그림자 포함) — STICKER 이거나 사진 배경일 때 true */
  transparent: boolean;
  shadow: string;
};

/* ── 저수준 헬퍼 ─────────────────────────────────────────────── */

function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fillRoundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.restore();
}

function tracked(ctx: Ctx, spacing: number, fn: () => void): void {
  const c = ctx as Ctx & { letterSpacing?: string };
  const prev = c.letterSpacing;
  c.letterSpacing = `${spacing}px`;
  try {
    fn();
  } finally {
    c.letterSpacing = prev ?? "0px";
  }
}

function measure(ctx: Ctx, text: string, font: string, spacing = 0): number {
  let w = 0;
  ctx.save();
  ctx.font = font;
  if (spacing) {
    tracked(ctx, spacing, () => {
      w = ctx.measureText(text).width;
    });
  } else {
    w = ctx.measureText(text).width;
  }
  ctx.restore();
  return w;
}

function fitSize(
  ctx: Ctx,
  text: string,
  weight: number,
  baseSize: number,
  family: string,
  maxWidth: number,
  minSize = 20,
): number {
  let size = baseSize;
  ctx.save();
  ctx.font = `${weight} ${size}px ${family}`;
  while (ctx.measureText(text).width > maxWidth && size > minSize) {
    size -= 4;
    ctx.font = `${weight} ${size}px ${family}`;
  }
  ctx.restore();
  return size;
}

const bodyFontCache = new WeakMap<Ctx, string>();
function getBodyFont(ctx: Ctx): string {
  const cached = bodyFontCache.get(ctx);
  if (cached) return cached;
  let fam = "sans-serif";
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    fam = getComputedStyle(document.body).fontFamily || "sans-serif";
  }
  bodyFontCache.set(ctx, fam);
  return fam;
}

type TextOpts = {
  font: string;
  color?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  spacing?: number;
  alpha?: number;
};

function drawText(r: Render, text: string, x: number, y: number, opts: TextOpts): void {
  const { ctx } = r;
  ctx.save();
  if (opts.alpha != null) ctx.globalAlpha *= opts.alpha;
  ctx.font = opts.font;
  ctx.textAlign = opts.align ?? "center";
  ctx.textBaseline = opts.baseline ?? "alphabetic";
  ctx.fillStyle = opts.color ?? r.fg;
  if (r.transparent) {
    ctx.shadowColor = r.shadow;
    ctx.shadowBlur = r.theme.stickerInk === "white" ? 18 : 8;
    ctx.shadowOffsetY = r.theme.stickerInk === "white" ? 3 : 0;
  }
  const draw = () => {
    ctx.fillText(text, x, y);
  };
  if (opts.spacing) tracked(ctx, opts.spacing, draw);
  else draw();
  ctx.restore();
}

/* ── 크루원 엠블럼 (/crewone-symbol.png) — source-in 단색 실루엣 틴팅 ── */

type CertEmblemEntry = {
  status: "loading" | "loaded" | "error";
  img: HTMLImageElement | null;
  promise: Promise<void>;
};

let certEmblemEntry: CertEmblemEntry | null = null;
const emblemTintCache = new Map<string, HTMLCanvasElement>();

function ensureCertEmblem(): CertEmblemEntry {
  if (certEmblemEntry) return certEmblemEntry;
  const entry: CertEmblemEntry = { status: "loading", img: null, promise: Promise.resolve() };
  entry.promise = new Promise<void>((resolve) => {
    if (typeof Image === "undefined") {
      entry.status = "error";
      resolve();
      return;
    }
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      entry.img = img;
      entry.status = img.naturalWidth > 0 ? "loaded" : "error";
      resolve();
    };
    img.onerror = () => {
      entry.status = "error";
      resolve();
    };
    img.src = CERT_EMBLEM_SRC;
  });
  certEmblemEntry = entry;
  return entry;
}

/** 엠블럼 이미지 로드를 보장한다 — 다운로드 직전에 await 하면 엠블럼까지 담긴 PNG 가 저장된다 */
export function preloadCertEmblem(): Promise<void> {
  return ensureCertEmblem().promise;
}

function getTintedEmblem(color: string): HTMLCanvasElement | null {
  const entry = ensureCertEmblem();
  if (entry.status !== "loaded" || !entry.img) return null;
  const key = color.toLowerCase();
  const cached = emblemTintCache.get(key);
  if (cached) return cached;
  if (typeof document === "undefined") return null;
  const size = 512;
  const off = document.createElement("canvas");
  off.width = size;
  off.height = size;
  const g = off.getContext("2d");
  if (!g) return null;
  g.clearRect(0, 0, size, size);
  g.drawImage(entry.img, 0, 0, size, size);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = color;
  g.fillRect(0, 0, size, size);
  g.globalCompositeOperation = "source-over";
  emblemTintCache.set(key, off);
  return off;
}

function drawEmblem(r: Render, cx: number, cy: number, visibleWidth: number, color: string): boolean {
  const tinted = getTintedEmblem(color);
  if (!tinted) return false;
  const size = visibleWidth / CERT_EMBLEM_WIDTH_RATIO;
  const { ctx } = r;
  ctx.save();
  if (r.transparent) {
    ctx.shadowColor = r.shadow;
    ctx.shadowBlur = r.theme.stickerInk === "white" ? 18 : 8;
    ctx.shadowOffsetY = r.theme.stickerInk === "white" ? 3 : 0;
  }
  ctx.drawImage(tinted, cx - size / 2, cy - size / 2, size, size);
  ctx.restore();
  return true;
}

/* ── 레이아웃 ────────────────────────────────────────────────── */

type Layout = {
  headerY: number;
  dashY: number;
  raceY: number;
  infoY: number;
  timeY: number;
  paceLabelY: number;
  paceY: number;
  courseBox: { x: number; y: number; w: number; h: number };
  runnerY: number;
  detailY: number;
  /** 코스 라인이 없을 때 러너 블록이 올라오는 자리 */
  runnerYNoCourse: number;
  detailYNoCourse: number;
  footerY: number;
  watermarkY: number;
  maxTextW: number;
  headerSize: number;
  labelSize: number;
  raceSize: number;
  timeSize: number;
  paceSize: number;
  runnerSize: number;
  detailSize: number;
  footerWordSize: number;
  footerEmblemW: number;
  watermarkSize: number;
  glowCy: number;
  glowR: number;
};

const STORY_LAYOUT: Layout = {
  headerY: 168,
  dashY: 212,
  raceY: 336,
  infoY: 398,
  timeY: 776,
  paceLabelY: 858,
  paceY: 922,
  courseBox: { x: 210, y: 996, w: 660, h: 330 },
  runnerY: 1452,
  detailY: 1518,
  runnerYNoCourse: 1150,
  detailYNoCourse: 1216,
  footerY: 1772,
  watermarkY: 1838,
  maxTextW: 888,
  headerSize: 26,
  labelSize: 22,
  raceSize: 72,
  timeSize: 244,
  paceSize: 42,
  runnerSize: 70,
  detailSize: 30,
  footerWordSize: 30,
  footerEmblemW: 56,
  watermarkSize: 26,
  glowCy: 772,
  glowR: 930,
};

const FEED_LAYOUT: Layout = {
  headerY: 104,
  dashY: 140,
  raceY: 238,
  infoY: 294,
  timeY: 566,
  paceLabelY: 640,
  paceY: 698,
  courseBox: { x: 250, y: 760, w: 580, h: 230 },
  runnerY: 1068,
  detailY: 1124,
  runnerYNoCourse: 860,
  detailYNoCourse: 916,
  footerY: 1204,
  watermarkY: 1258,
  maxTextW: 900,
  headerSize: 23,
  labelSize: 20,
  raceSize: 60,
  timeSize: 198,
  paceSize: 36,
  runnerSize: 56,
  detailSize: 27,
  footerWordSize: 26,
  footerEmblemW: 48,
  watermarkSize: 23,
  glowCy: 580,
  glowR: 720,
};

const STICKER_LAYOUT: Layout = {
  headerY: 260,
  dashY: 316,
  raceY: 456,
  infoY: 524,
  timeY: 892,
  paceLabelY: 978,
  paceY: 1044,
  courseBox: { x: 210, y: 1110, w: 660, h: 330 },
  runnerY: 1556,
  detailY: 1624,
  runnerYNoCourse: 1240,
  detailYNoCourse: 1308,
  footerY: 1708,
  watermarkY: 1768,
  maxTextW: 888,
  headerSize: 27,
  labelSize: 22,
  raceSize: 72,
  timeSize: 246,
  paceSize: 44,
  runnerSize: 68,
  detailSize: 31,
  footerWordSize: 30,
  footerEmblemW: 56,
  watermarkSize: 26,
  glowCy: 0,
  glowR: 0,
};

/* ── 그리기 ──────────────────────────────────────────────────── */

function paintPosterBackground(r: Render, L: Layout): void {
  const { ctx, W, H, theme } = r;
  ctx.save();
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, theme.bgTop);
  g.addColorStop(1, theme.bgBottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // 시간(hero) 뒤 은은한 포인트 컬러 글로우 — 과한 장식 없이 깊이만 준다
  const glow = ctx.createRadialGradient(W / 2, L.glowCy, 0, W / 2, L.glowCy, L.glowR);
  glow.addColorStop(0, theme.glow);
  glow.addColorStop(1, theme.glowFade);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

function drawCourse(r: Render, pts: CertCoursePoint[], box: { x: number; y: number; w: number; h: number }): void {
  if (pts.length < 2) return;
  const { ctx } = r;
  const size = Math.min(box.w, box.h);
  const ox = box.x + (box.w - size) / 2;
  const oy = box.y + (box.h - size) / 2;
  const map = pts.map((p) => ({ x: ox + p.x * size, y: oy + p.y * size }));

  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const trace = () => {
    ctx.beginPath();
    map.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
  };

  if (r.transparent) {
    ctx.shadowColor = r.shadow;
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = r.theme.stickerInk === "white" ? 2 : 0;
  } else {
    // 포스터 — 은은한 글로우 한 겹 + 얇은 본선
    ctx.globalAlpha = 0.2;
    ctx.strokeStyle = r.accent;
    ctx.lineWidth = 20;
    trace();
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.strokeStyle = r.accent;
  ctx.lineWidth = r.transparent ? 6 : 5;
  trace();
  ctx.stroke();

  const first = map[0];
  const last = map[map.length - 1];
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  // 출발점 — 작은 속 빈 점
  ctx.beginPath();
  ctx.arc(first.x, first.y, 8, 0, Math.PI * 2);
  ctx.fillStyle = r.transparent ? r.accent : r.theme.bgBottom;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = r.accent;
  ctx.stroke();
  // 골인점 — 포인트 컬러 점 + 가운데 작은 점
  ctx.beginPath();
  ctx.arc(last.x, last.y, 15, 0, Math.PI * 2);
  ctx.fillStyle = r.accent;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(last.x, last.y, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = r.transparent ? r.fg : r.theme.bgTop;
  ctx.fill();
  ctx.restore();
}

/* ── 사진 배경 + 가독성 스크림 ───────────────────────────────── */

/** 사진 배경 위 가독성 스크림 — 아래 밴드(러닝 스티커 오버레이와 같은 스톱) + 위 밴드(머리글·대회명 뒤 옅은 그늘) */
function drawCertPhotoScrim(ctx: Ctx, w: number, h: number, light: boolean): void {
  ctx.save();
  const bottomY = Math.round(h * OVERLAY_SCRIM_TOP_RATIO);
  const bottom = ctx.createLinearGradient(0, bottomY, 0, h);
  for (const s of OVERLAY_SCRIM_STOPS) bottom.addColorStop(s.t, certPhotoScrimColor(s.alpha, light));
  ctx.fillStyle = bottom;
  ctx.fillRect(0, bottomY, w, h - bottomY);

  const topH = Math.round(h * CERT_PHOTO_TOP_SCRIM_RATIO);
  const top = ctx.createLinearGradient(0, 0, 0, topH);
  for (const s of CERT_PHOTO_TOP_SCRIM_STOPS) top.addColorStop(s.t, certPhotoScrimColor(s.alpha, light));
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, w, topH);
  ctx.restore();
}

/** 사진을 프레임에 꽉 채워(중앙 크롭 · 드래그 위치 · 핀치 확대) 그리고, 켜져 있으면 스크림을 덮는다 */
function drawCertificatePhoto(r: Render, photo: RaceCertPhotoRender): void {
  const { ctx, W, H } = r;
  const frame = computeCertPhotoFrame({
    frameW: W,
    frameH: H,
    srcW: photo.srcW,
    srcH: photo.srcH,
    format: r.format,
    zoom: photo.zoom,
    placement: photo.placement,
  });
  if (!(frame.dw > 0) || !(frame.dh > 0)) return;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(photo.image, frame.dx, frame.dy, frame.dw, frame.dh);
  ctx.restore();
  // 검정 잉크(블랙 테마)는 밝은 그늘, 그 외는 어두운 그늘 — 글자가 묻히지 않게
  if (photo.scrim) drawCertPhotoScrim(ctx, W, H, r.theme.stickerInk === "black");
}

function drawCertificate(r: Render, L: Layout): void {
  const { ctx, W, vm } = r;
  const cx = W / 2;

  // 1) 상단 라벨 + 짧은 포인트 강조선
  drawText(r, CERT_HEADER_LABEL, cx, L.headerY, {
    font: `600 ${L.headerSize}px ${r.body}`,
    color: r.sub,
    align: "center",
    spacing: Math.round(L.headerSize * 0.4),
  });
  fillRoundRect(ctx, cx - 28, L.dashY, 56, 4, 2, r.accent);

  // 2) 대회명 (한 줄에 맞게 자동 축소)
  const raceSize = fitSize(ctx, vm.raceName, 800, L.raceSize, r.body, L.maxTextW, 34);
  drawText(r, vm.raceName, cx, L.raceY, {
    font: `800 ${raceSize}px ${r.body}`,
    color: r.fg,
    align: "center",
    spacing: 2,
  });

  // 3) 종목 · 거리 · 날짜
  const info = [vm.eventLabel, vm.distanceLabel, vm.dateLabel].filter(Boolean).join("  ·  ");
  if (info) {
    const infoSize = fitSize(ctx, info, 500, L.labelSize + 6, r.body, L.maxTextW, 18);
    drawText(r, info, cx, L.infoY, {
      font: `500 ${infoSize}px ${r.body}`,
      color: r.sub,
      align: "center",
      spacing: 2,
    });
  }

  // 4) 완주 타임 — 얇고 큰 hero 숫자
  const timeSize = fitSize(ctx, vm.timeLabel, 200, L.timeSize, r.body, L.maxTextW + 16, 96);
  drawText(r, vm.timeLabel, cx, L.timeY, {
    font: `200 ${timeSize}px ${r.body}`,
    color: r.fg,
    align: "center",
    spacing: 2,
  });

  // 5) 평균 페이스 (자동 계산)
  drawText(r, CERT_PACE_LABEL, cx, L.paceLabelY, {
    font: `600 ${L.labelSize}px ${r.body}`,
    color: r.sub,
    align: "center",
    spacing: 8,
  });
  drawText(r, vm.paceLabel, cx, L.paceY, {
    font: `700 ${L.paceSize}px ${r.body}`,
    color: r.accent,
    align: "center",
    spacing: 2,
  });

  // 6) 코스 라인 (대회 GPX 가 있을 때만 — 선택)
  const hasCourse = vm.course.length >= 2;
  if (hasCourse) drawCourse(r, vm.course, L.courseBox);

  // 7) 러너 이름 + 배번 · 크루
  const runnerY = hasCourse ? L.runnerY : L.runnerYNoCourse;
  const detailY = hasCourse ? L.detailY : L.detailYNoCourse;
  const runnerSize = fitSize(ctx, vm.runnerName, 700, L.runnerSize, r.body, L.maxTextW, 36);
  drawText(r, vm.runnerName, cx, runnerY, {
    font: `700 ${runnerSize}px ${r.body}`,
    color: r.fg,
    align: "center",
    spacing: 4,
  });
  const detail = [vm.bibLabel, vm.crewLabel].filter(Boolean).join("  ·  ");
  if (detail) {
    const detailSize = fitSize(ctx, detail, 600, L.detailSize, r.body, L.maxTextW, 18);
    drawText(r, detail, cx, detailY, {
      font: `600 ${detailSize}px ${r.body}`,
      color: r.sub,
      align: "center",
      spacing: 3,
    });
  }

  // 8) 하단 — 크루원 ∞ 엠블럼 + CREWONE + crewone.co.kr 워터마크
  const wordSpacing = Math.round(L.footerWordSize * 0.34);
  const wordFont = `700 ${L.footerWordSize}px ${r.body}`;
  const wordW = measure(ctx, CERT_BRAND, wordFont, wordSpacing);
  const gap = 18;
  const total = L.footerEmblemW + gap + wordW;
  const startX = cx - total / 2;
  drawEmblem(r, startX + L.footerEmblemW / 2, L.footerY - Math.round(L.footerWordSize * 0.32), L.footerEmblemW, r.accent);
  drawText(r, CERT_BRAND, startX + L.footerEmblemW + gap, L.footerY, {
    font: wordFont,
    color: r.fg,
    align: "left",
    spacing: wordSpacing,
  });
  drawText(r, CERT_WATERMARK, cx, L.watermarkY, {
    font: `500 ${L.watermarkSize}px ${r.body}`,
    color: r.sub,
    align: "center",
    spacing: 3,
  });
}

/* ── 메인 렌더 ───────────────────────────────────────────────── */

export function renderRaceCertificate(canvas: HTMLCanvasElement, options: RaceCertRenderOptions): void {
  const fmt = certFormatById(options.format);
  const theme = certThemeById(options.theme);
  const W = fmt.width;
  const H = fmt.height;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  const L = options.format === "feed" ? FEED_LAYOUT : options.format === "sticker" ? STICKER_LAYOUT : STORY_LAYOUT;
  const photo = options.photo ?? null;
  // 사진 배경이 있으면 포스터(STORY/FEED)도 투명 스티커와 같은 "사진 위 잉크" 스타일로 그린다
  const inkOverBackdrop = fmt.transparent || photo != null;
  const r: Render = {
    ctx,
    W,
    H,
    vm: options.vm,
    theme,
    format: options.format,
    body: getBodyFont(ctx),
    fg: inkOverBackdrop ? theme.stickerInkColor : theme.posterFg,
    sub: inkOverBackdrop ? theme.stickerSubColor : theme.posterSub,
    accent: inkOverBackdrop ? theme.stickerAccent : theme.accent,
    transparent: inkOverBackdrop,
    shadow: theme.stickerShadow,
  };

  // 엠블럼은 비동기 로드 — 아직 없으면 로드를 시작하고, 로드되면 모달이 다시 그린다
  ensureCertEmblem();

  // 배경 — ① 사진 배경이 있으면 사진(+스크림) ② 없으면 STORY/FEED 만 포스터 그라데이션
  //        ③ 사진 없는 STICKER 는 clearRect 그대로 α=0 유지
  if (photo) drawCertificatePhoto(r, photo);
  else if (!fmt.transparent) paintPosterBackground(r, L);

  drawCertificate(r, L);
  ctx.restore();
}

export function canvasToCertPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG 생성에 실패했습니다."));
    }, "image/png");
  });
}
