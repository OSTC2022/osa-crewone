/**
 * 크루원 투명 PNG 오버레이 스티커 — 순수 Canvas 2D 렌더러 (클라이언트 전용, React 무관)
 *
 *  · 1080×1920(인스타 스토리 9:16) 캔버스를 완전히 지우고(clearRect) 글자·막대·코스 선만 그린다 → 배경 α=0.
 *  · 사진 위에 얹는 스티커라서 사진·그라데이션 배경을 절대 칠하지 않는다.
 *  · 디자인: 크루원 오리지널 감성의 깔끔·미니멀 영문 스티커 7종(Full Vertical Stack · Left 3-Stat Row ·
 *    Outline Pill Cloud 태그 클라우드 · Classic 3-Stat + Emblem · Race Pass Ticket(좌우 펀칭 가로 패스) ·
 *    Left 3×2 Grid · Hero Big Emblem) + 특화 5종(KM Splits · Lap Splits · GPS Route · Map Poster · Route Overlay).
 *  · 브랜드 마크 자리에는 크루원 엠블럼(/crewone-symbol.png)을 오프스크린 캔버스 source-in 으로
 *    테마색(화이트/블랙) 또는 포인트 컬러 단색 실루엣으로 틴팅해 그린다. (타사 상표·신발 모양 없음)
 *  · 예외: 「지도 + 기록 카드」(mapPoster)는 사진 위 스티커가 아니라 그 자체로 완성된 포스터 —
 *    OpenStreetMap 무료 표준 타일을 1080×1920 전체에 합성한다(화이트 글자=다크 지도 필터 · 블랙 글자=라이트 지도 ·
 *    타일 실패 시 테마 그라데이션 + 미세 격자로 자동 폴백).
 *  · 텍스트 테마(화이트/블랙) × 포인트 컬러(블루/오렌지/라임) × 템플릿 12종.
 *  · Route Overlay(12번)도 선택한 포인트 컬러 그라디언트로 경로 라인 · 외곽 글로우 · 시작/종료 마커 ·
 *    거리 아래 강조선 · ∞ 심볼이 함께 바뀐다 (기본 블루).
 */

import {
  STICKER_BRAND,
  STICKER_EMBLEM_SRC,
  STICKER_EMBLEM_WIDTH_RATIO,
  STICKER_HEIGHT,
  STICKER_MAP_ATTRIBUTION,
  STICKER_MAP_DARK_FILTER,
  STICKER_QUIET_BLOCK_H,
  STICKER_QUIET_BRAND_GAP,
  STICKER_QUIET_DASH_H,
  STICKER_QUIET_DASH_TO_TITLE,
  STICKER_QUIET_DASH_W,
  STICKER_QUIET_MSG_SIZE,
  STICKER_QUIET_TITLE_SIZE,
  STICKER_QUIET_TITLE_TO_MSG,
  STICKER_SPLIT_BRAND_SIZE,
  STICKER_SPLIT_MAX_ROWS,
  STICKER_SPLIT_SUB_SIZE,
  STICKER_SPLIT_TITLE_SIZE,
  STICKER_WIDTH,
  buildStickerViewModel,
  computeSplitColumns,
  computeSplitGroup,
  computeSplitLayout,
  computeStickerMapLayout,
  projectStickerRoute,
  splitPaceText,
  routeOverlayStatPairs,
  stickerAccentById,
  stickerAccentForTheme,
  stickerGridCells,
  stickerStatRows,
  stickerTagCloudRows,
  stickerThemeById,
  type StickerAccentDef,
  type StickerAccentId,
  type StickerRunRecord,
  type StickerStatPair,
  type StickerTagPill,
  type StickerTemplateId,
  type StickerTextThemeId,
  type StickerViewModel,
} from "@/lib/run-sticker";
import {
  STICKER_CANVAS_NO_MAP_SUB,
  STICKER_CANVAS_NO_MAP_TITLE,
  STICKER_CANVAS_NO_ROUTE_SUB,
  STICKER_CANVAS_NO_ROUTE_TITLE,
  STICKER_CANVAS_NO_SPLIT_SUB,
  STICKER_CANVAS_NO_SPLIT_TITLE,
} from "@/lib/run-sticker";
import {
  OVERLAY_SCRIM_STOPS,
  OVERLAY_SCRIM_TOP_RATIO,
  computeOverlayOutput,
  computeOverlayStickerBox,
  overlayScrimColor,
  type OverlayFrameRatioId,
  type OverlayPlacement,
} from "@/lib/run-sticker-overlay";

export type RunStickerRenderOptions = {
  template: StickerTemplateId;
  theme: StickerTextThemeId;
  accent: StickerAccentId;
  record: StickerRunRecord;
  /** 훈련 존 배지 계산용 최대심박수 (기본 175) */
  hrMax?: number | null;
};

type Ctx = CanvasRenderingContext2D;

type Draw = {
  ctx: Ctx;
  W: number;
  H: number;
  vm: StickerViewModel;
  body: string;
  fg: string;
  sub: string;
  shadow: string;
  panel: string;
  panelStroke: string;
  accent: string;
  onAccent: string;
  accentDef: StickerAccentDef;
  theme: StickerTextThemeId;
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

/** 테마 글자색의 투명도 버전 — 라벨·구분선용 */
function alphaFg(d: Draw, a: number): string {
  return d.theme === "white" ? `rgba(255,255,255,${a})` : `rgba(15,23,42,${a})`;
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

/** 캔버스 글꼴 패밀리 — 월간 공유 렌더러(monthly-share-canvas)도 같은 본문 글꼴을 쓴다 */
export function getStickerBodyFont(ctx: Ctx): string {
  return getBodyFont(ctx);
}

type TextOpts = {
  font: string;
  color?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  spacing?: number;
  shadow?: boolean;
  alpha?: number;
};

/** 테마 그림자(어두운 사진=검정, 밝은 사진=흰색)가 붙은 글자 — 폭을 돌려준다 */
function drawText(d: Draw, text: string, x: number, y: number, opts: TextOpts): number {
  const { ctx } = d;
  ctx.save();
  if (opts.alpha != null) ctx.globalAlpha *= opts.alpha;
  ctx.font = opts.font;
  ctx.textAlign = opts.align ?? "center";
  ctx.textBaseline = opts.baseline ?? "alphabetic";
  ctx.fillStyle = opts.color ?? d.fg;
  if (opts.shadow !== false) {
    ctx.shadowColor = d.shadow;
    ctx.shadowBlur = d.theme === "white" ? 16 : 12;
    ctx.shadowOffsetY = d.theme === "white" ? 3 : 0;
  }
  let width = 0;
  if (opts.spacing) {
    tracked(ctx, opts.spacing, () => {
      ctx.fillText(text, x, y);
      width = ctx.measureText(text).width;
    });
  } else {
    ctx.fillText(text, x, y);
    width = ctx.measureText(text).width;
  }
  ctx.restore();
  return width;
}

/** 작은 대문자 라벨 (DISTANCE · PACE · TIME) — 넉넉한 자간 · 옅은 투명도 */
function drawLabel(
  d: Draw,
  text: string,
  x: number,
  y: number,
  opts?: { size?: number; align?: CanvasTextAlign; alpha?: number; spacing?: number; shadow?: boolean },
): void {
  const size = opts?.size ?? 24;
  drawText(d, text, x, y, {
    font: `700 ${size}px ${d.body}`,
    color: alphaFg(d, opts?.alpha ?? 0.74),
    align: opts?.align ?? "left",
    spacing: opts?.spacing ?? Math.round(size * 0.2),
    shadow: opts?.shadow ?? true,
  });
}

function fillBar(d: Draw, x: number, y: number, w: number, h: number, color: string, alpha = 1, r?: number): void {
  const { ctx } = d;
  ctx.save();
  ctx.globalAlpha = alpha;
  roundRectPath(ctx, x, y, w, h, r ?? h / 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function fillCircle(ctx: Ctx, cx: number, cy: number, r: number, color: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

/** 얇은 구분선 (1px hairline 느낌) */
function hairline(d: Draw, x1: number, x2: number, y: number, alpha = 0.26, width = 2): void {
  const { ctx } = d;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = d.theme === "white" ? "#FFFFFF" : "#0F172A";
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

/** 포인트 컬러 짧은 강조선 — 절제된 유일한 장식 */
function accentDash(d: Draw, cx: number, y: number, w = 48, h = 4, alpha = 0.95): void {
  fillBar(d, cx - w / 2, y, w, h, d.accent, alpha);
}

/** 작지만 또렷한 브랜드 마크 — 700 굵기 · 자간 0.3em */
function drawBrand(
  d: Draw,
  y: number,
  opts?: { x?: number; align?: CanvasTextAlign; size?: number; alpha?: number; shadow?: boolean },
): void {
  const size = opts?.size ?? 26;
  drawText(d, STICKER_BRAND, opts?.x ?? d.W / 2, y, {
    font: `700 ${size}px ${d.body}`,
    color: alphaFg(d, opts?.alpha ?? 0.68),
    align: opts?.align ?? "center",
    spacing: Math.round(size * 0.3),
    shadow: opts?.shadow ?? true,
  });
}

/* ── 크루원 엠블럼 (/crewone-symbol.png) — source-in 단색 실루엣 틴팅 ── */

type StickerEmblemEntry = {
  status: "loading" | "loaded" | "error";
  img: HTMLImageElement | null;
  promise: Promise<void>;
};

let stickerEmblemEntry: StickerEmblemEntry | null = null;
const emblemTintCache = new Map<string, HTMLCanvasElement>();

function ensureStickerEmblem(): StickerEmblemEntry {
  if (stickerEmblemEntry) return stickerEmblemEntry;
  const entry: StickerEmblemEntry = { status: "loading", img: null, promise: Promise.resolve() };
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
    img.src = STICKER_EMBLEM_SRC;
  });
  stickerEmblemEntry = entry;
  return entry;
}

/** 엠블럼 이미지 로드를 보장한다 — 다운로드 직전에 await 하면 엠블럼까지 담긴 PNG 가 저장된다 */
export function preloadRunStickerEmblem(): Promise<void> {
  return ensureStickerEmblem().promise;
}

/** 엠블럼 원본을 오프스크린 캔버스에서 단색 실루엣으로 틴팅한다 (globalCompositeOperation = source-in) */
function getTintedEmblem(color: string): HTMLCanvasElement | null {
  const entry = ensureStickerEmblem();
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

/**
 * 크루원 ∞ 심볼 실루엣 — 테마/브랜드 색으로 틴팅해 그린다 (월간 공유 렌더러도 재사용).
 *  · visibleWidth 는 그림이 실제로 보이는 가로 폭(px) · 엠블럼 로드 전이면 false
 */
export function drawEmblemSilhouette(
  ctx: Ctx,
  cx: number,
  cy: number,
  visibleWidth: number,
  color: string,
  opts?: { shadowColor?: string; shadowBlur?: number; shadowOffsetY?: number },
): boolean {
  const tinted = getTintedEmblem(color);
  if (!tinted) return false;
  const size = visibleWidth / STICKER_EMBLEM_WIDTH_RATIO;
  ctx.save();
  if (opts?.shadowColor) {
    ctx.shadowColor = opts.shadowColor;
    ctx.shadowBlur = opts.shadowBlur ?? 14;
    ctx.shadowOffsetY = opts.shadowOffsetY ?? 0;
  }
  ctx.drawImage(tinted, cx - size / 2, cy - size / 2, size, size);
  ctx.restore();
  return true;
}

/** 단색 실루엣 엠블럼 — visibleWidth 는 그림이 실제로 보이는 가로 폭(px) */
function drawEmblem(
  d: Draw,
  cx: number,
  cy: number,
  visibleWidth: number,
  color: string,
  opts?: { shadow?: boolean },
): boolean {
  return drawEmblemSilhouette(d.ctx, cx, cy, visibleWidth, color, {
    shadowColor: opts?.shadow === false ? undefined : d.shadow,
    shadowBlur: d.theme === "white" ? 18 : 12,
    shadowOffsetY: d.theme === "white" ? 3 : 0,
  });
}

type InlineItem = { text: string; weight: number; size: number; color: string; spacing?: number };

/** "16.25 km · 5'21"/km · 1:27:03" 처럼 가운뎃점으로 이어지는 한 줄 — 가운데 정렬 */
function drawInlineRow(
  d: Draw,
  items: InlineItem[],
  cx: number,
  baseline: number,
  opts?: { gap?: number; maxW?: number; shadow?: boolean; dotAlpha?: number },
): void {
  const { ctx } = d;
  const maxW = opts?.maxW ?? 900;
  const shadow = opts?.shadow ?? true;
  const widths = items.map((it) =>
    measure(ctx, it.text, `${it.weight} ${it.size}px ${d.body}`, it.spacing ?? 0),
  );
  const dotSize = Math.round(Math.max(...items.map((i) => i.size)) * 0.56);
  const dotW = measure(ctx, "·", `600 ${dotSize}px ${d.body}`);
  let gap = opts?.gap ?? 20;
  const total = () => widths.reduce((a, b) => a + b, 0) + Math.max(0, items.length - 1) * (dotW + gap * 2);
  while (total() > maxW && gap > 4) gap -= 2;
  let x = cx - total() / 2;
  items.forEach((it, i) => {
    if (i > 0) {
      drawText(d, "·", x + gap + dotW / 2, baseline, {
        font: `600 ${dotSize}px ${d.body}`,
        color: alphaFg(d, opts?.dotAlpha ?? 0.45),
        shadow,
      });
      x += dotW + gap * 2;
    }
    drawText(d, it.text, x, baseline, {
      font: `${it.weight} ${it.size}px ${d.body}`,
      color: it.color,
      align: "left",
      spacing: it.spacing ?? 0,
      shadow,
    });
    x += widths[i];
  });
}

/** 빈 상태 안내 블록 — 강조선 · 제목(40px 800) · 문구(28px 600). top 은 강조선 상단 y */
function drawQuietNoticeBlock(d: Draw, title: string, message: string, top: number): void {
  const { ctx } = d;
  const cx = d.W / 2;
  accentDash(d, cx, top, STICKER_QUIET_DASH_W, STICKER_QUIET_DASH_H);
  const fit1 = fitSize(ctx, title, 800, STICKER_QUIET_TITLE_SIZE, d.body, 900, 26);
  drawText(d, title, cx, top + STICKER_QUIET_DASH_TO_TITLE, {
    font: `800 ${fit1}px ${d.body}`,
    color: alphaFg(d, 0.96),
    spacing: 8,
  });
  const fit2 = fitSize(ctx, message, 600, STICKER_QUIET_MSG_SIZE, d.body, 900, 20);
  drawText(d, message, cx, top + STICKER_QUIET_DASH_TO_TITLE + STICKER_QUIET_TITLE_TO_MSG, {
    font: `600 ${fit2}px ${d.body}`,
    color: alphaFg(d, 0.84),
  });
}

/** 데이터 없음 안내 — 빈 상태 블록 + 브랜드를 한 묶음으로 캔버스 중앙에 조용히 */
function drawQuietNotice(d: Draw, title: string, message: string): void {
  const brandSize = STICKER_SPLIT_BRAND_SIZE;
  const totalH = STICKER_QUIET_BLOCK_H + STICKER_QUIET_BRAND_GAP + brandSize + 8;
  const top = Math.round(d.H / 2 - totalH / 2);
  drawQuietNoticeBlock(d, title, message, top);
  drawBrand(d, top + STICKER_QUIET_BLOCK_H + STICKER_QUIET_BRAND_GAP, { size: brandSize });
}

/* ── 템플릿 1~7: 스트라바식 공식 스티커풍 (전부 투명 배경 · 영문 전용 · 크루원 엠블럼 틴팅) ── */

function themeEmblemColor(d: Draw): string {
  return d.theme === "white" ? "#FFFFFF" : "#0F172A";
}

/** 굵은 CREWONE 워드마크 (스트라바 로고 자리 — 크루원 브랜드만) */
function drawWordmark(
  d: Draw,
  x: number,
  y: number,
  opts?: { align?: CanvasTextAlign; size?: number },
): void {
  const size = opts?.size ?? 40;
  drawText(d, STICKER_BRAND, x, y, {
    font: `800 ${size}px ${d.body}`,
    color: d.fg,
    align: opts?.align ?? "center",
    spacing: Math.round(size * 0.22),
  });
}

/* ── 1) Full Vertical Stack — 중앙 정렬 세로 스택 (값 없는 항목 자동 생략) ── */

function drawFullStack(d: Draw): void {
  const { ctx } = d;
  const cx = d.W / 2;
  const rows = stickerStatRows(d.vm);
  const headerH = 196;
  const rowH = rows.length > 4 ? 138 : 154;
  const total = headerH + rows.length * rowH;
  const top = Math.round(d.H / 2 - total / 2);

  drawEmblem(d, cx, top + 42, 96, themeEmblemColor(d));
  drawWordmark(d, cx, top + 138, { size: 40 });

  let y = top + headerH;
  for (const r of rows) {
    drawText(d, r.label, cx, y + 30, {
      font: `600 30px ${d.body}`,
      color: alphaFg(d, 0.9),
    });
    const size = fitSize(ctx, r.value, 700, 68, d.body, 920, 36);
    drawText(d, r.value, cx, y + 100, { font: `700 ${size}px ${d.body}` });
    y += rowH;
  }
}

/* ── 2) Left 3-Stat Row — 왼쪽 엠블럼 + 3열 (Distance · Pace · Time) ── */

function drawLeftStats(d: Draw): void {
  const { ctx } = d;
  const x = 96;
  const top = 856;
  drawEmblem(d, x + 32, top + 26, 64, themeEmblemColor(d));
  drawWordmark(d, x + 84, top + 40, { align: "left", size: 40 });

  const cols: StickerStatPair[] = [
    { label: "Distance", value: d.vm.distanceText },
    { label: "Pace", value: d.vm.paceColonText },
    { label: "Time", value: d.vm.timeCompact },
  ];
  const colW = (d.W - x * 2) / 3;
  cols.forEach((c, i) => {
    const colX = x + i * colW;
    drawText(d, c.label, colX, top + 128, {
      font: `600 28px ${d.body}`,
      color: alphaFg(d, 0.86),
      align: "left",
    });
    const size = fitSize(ctx, c.value, 700, 50, d.body, colW - 18, 28);
    drawText(d, c.value, colX, top + 186, { font: `700 ${size}px ${d.body}`, align: "left" });
  });
}

/* ── 3) Outline Pill Cloud — 좌측 정렬 3줄 컴팩트 태그 클라우드 (채우기 없음) ──
 *      맨 앞 [∞ CREWONE] 태그만 포인트 컬러 테두리·엠블럼 · 나머지는 테마색 얇은 알약 */

function drawPillCloud(d: Draw): void {
  const { ctx } = d;
  const x0 = 96;
  const rows: StickerTagPill[][] = stickerTagCloudRows(d.vm);

  const emblemDim = (h: number) => Math.round(h * 0.5);
  const emblemGap = (h: number) => Math.round(h * 0.16);
  const fontFor = (p: StickerTagPill, f: number) =>
    `${p.bold ? 800 : 600} ${Math.round((p.bold ? 34 : 30) * f)}px ${d.body}`;

  const measureRow = (row: StickerTagPill[], f: number) => {
    const gap = Math.round(16 * f);
    const padX = Math.round(30 * f);
    const h = Math.round(68 * f);
    const widths = row.map((p) => {
      const textW = p.text ? Math.ceil(measure(ctx, p.text, fontFor(p, f), Math.round(3 * f))) : 0;
      let w = textW + padX * 2;
      if (p.emblem) w += emblemDim(h) + (p.text ? emblemGap(h) : 0);
      return w;
    });
    const total = widths.reduce((a, b) => a + b, 0) + gap * (row.length - 1);
    return { widths, gap, h, total };
  };

  // 좌우 여백 96px 동일 — 가장 긴 줄이 넘치면 전체를 균등 축소
  const maxRowW = d.W - x0 * 2;
  let f = 1;
  let metrics = rows.map((r) => measureRow(r, f));
  while (Math.max(...metrics.map((m) => m.total)) > maxRowW && f > 0.5) {
    f = Math.round((f - 0.04) * 100) / 100;
    metrics = rows.map((r) => measureRow(r, f));
  }
  const gapY = Math.round(18 * f);
  const h = Math.round(68 * f);
  const totalH = rows.length * h + (rows.length - 1) * gapY;
  let y = Math.round(d.H / 2 - totalH / 2);

  rows.forEach((row, ri) => {
    const m = metrics[ri];
    let x = x0;
    row.forEach((p, pi) => {
      const w = m.widths[pi];
      // 알약 테두리만 — 채우기는 없다(투명) · 화이트 테마는 사진 위 가독성용 옅은 그림자
      ctx.save();
      if (d.theme === "white") {
        ctx.shadowColor = d.shadow;
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 2;
      }
      ctx.lineWidth = Math.max(2.5, 3 * f);
      ctx.strokeStyle = p.accent ? d.accent : alphaFg(d, 0.9);
      roundRectPath(ctx, x, y, w, h, h / 2);
      ctx.stroke();
      ctx.restore();

      const font = fontFor(p, f);
      const emblemColor = p.accent ? d.accent : themeEmblemColor(d);
      if (p.emblem && p.text) {
        // 엠블럼 + 글자가 한 알약 안 — 엠블럼 왼쪽 · 글자 오른쪽
        const ew = emblemDim(h);
        const eg = emblemGap(h);
        const tw = measure(ctx, p.text, font, Math.round(3 * f));
        const startX = x + (w - (ew + eg + tw)) / 2;
        drawEmblem(d, startX + ew / 2, y + h / 2, ew, emblemColor, { shadow: false });
        drawText(d, p.text, startX + ew + eg, y + h / 2 + 1, {
          font,
          color: d.fg,
          align: "left",
          baseline: "middle",
          spacing: Math.round(3 * f),
          shadow: false,
        });
      } else if (p.emblem) {
        drawEmblem(d, x + w / 2, y + h / 2, emblemDim(h), emblemColor, { shadow: false });
      } else {
        drawText(d, p.text ?? "", x + w / 2, y + h / 2 + 1, {
          font,
          color: d.fg,
          baseline: "middle",
          spacing: Math.round(3 * f),
          shadow: false,
        });
      }
      x += w + m.gap;
    });
    y += h + gapY;
  });
}

/* ── 4) Classic 3-Stat + Accent Emblem — 중앙 3스탯 + 포인트 컬러 엠블럼 ── */

function drawClassic3(d: Draw): void {
  const { ctx } = d;
  const cx = d.W / 2;
  const rows: StickerStatPair[] = [
    { label: "Distance", value: d.vm.distanceText },
    { label: "Pace", value: d.vm.paceColonText },
    { label: "Time", value: d.vm.timeCompact },
  ];
  const rowH = 150;
  const emblemBlock = 196;
  const brandBlock = 62;
  const total = rows.length * rowH + emblemBlock + brandBlock;
  let y = Math.round(d.H / 2 - total / 2);
  for (const r of rows) {
    drawText(d, r.label, cx, y + 32, { font: `600 30px ${d.body}`, color: alphaFg(d, 0.9) });
    const size = fitSize(ctx, r.value, 700, 72, d.body, 920, 36);
    drawText(d, r.value, cx, y + 104, { font: `700 ${size}px ${d.body}` });
    y += rowH;
  }
  drawEmblem(d, cx, y + emblemBlock / 2 - 4, 190, d.accent);
  y += emblemBlock;
  drawWordmark(d, cx, y + 44, { size: 40 });
}

/* ── 5) Race Pass Ticket — 좌우 반원 펀칭 가로형 레이스 패스 (네모·지그재그 프레임 없음) ──
 *      왼쪽 스텁: NO. 1225 · 포인트 컬러 ∞ 엠블럼 + CREWONE  |  점선 절취선  |  오른쪽: FRIDAY · DEC 25 · 거리 · 페이스 */

function drawRacePass(d: Draw): void {
  const { ctx } = d;
  const cx = d.W / 2;
  const cy = d.H / 2;
  const w = 880;
  const h = 460;
  const r = 76;
  const notch = 32;
  const left = cx - w / 2;
  const right = cx + w / 2;
  const top = cy - h / 2;
  const bottom = cy + h / 2;
  const splitX = left + 316;

  // 가로형 둥근 패스 외곽 — 좌·우 중앙에 반원 펀칭 홈(안쪽으로 파인 호)
  ctx.save();
  if (d.theme === "white") {
    ctx.shadowColor = d.shadow;
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 2;
  }
  ctx.lineWidth = 4.5;
  ctx.lineJoin = "round";
  ctx.strokeStyle = alphaFg(d, 0.92);
  ctx.beginPath();
  ctx.moveTo(left + r, top);
  ctx.lineTo(right - r, top);
  ctx.arcTo(right, top, right, top + r, r);
  ctx.lineTo(right, cy - notch);
  ctx.arc(right, cy, notch, -Math.PI / 2, Math.PI / 2, true);
  ctx.lineTo(right, bottom - r);
  ctx.arcTo(right, bottom, right - r, bottom, r);
  ctx.lineTo(left + r, bottom);
  ctx.arcTo(left, bottom, left, bottom - r, r);
  ctx.lineTo(left, cy + notch);
  ctx.arc(left, cy, notch, Math.PI / 2, -Math.PI / 2, true);
  ctx.lineTo(left, top + r);
  ctx.arcTo(left, top, left + r, top, r);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  // 절취선 — 얇은 세로 점선 (스텁 | 본문)
  ctx.save();
  ctx.setLineDash([12, 14]);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = alphaFg(d, 0.46);
  ctx.beginPath();
  ctx.moveTo(splitX, top + 46);
  ctx.lineTo(splitX, bottom - 46);
  ctx.stroke();
  ctx.restore();

  // 왼쪽 스텁 — NO. 1225 · 포인트 컬러 ∞ 엠블럼 + CREWONE
  const stubCx = (left + splitX) / 2;
  drawText(d, d.vm.passNo, stubCx, top + 98, {
    font: `700 30px ${d.body}`,
    color: alphaFg(d, 0.8),
    spacing: 5,
  });
  drawEmblem(d, stubCx, cy, 148, d.accent);
  drawWordmark(d, stubCx, top + 374, { size: 34 });

  // 오른쪽 본문 — FRIDAY · DEC 25 · 거리 · 페이스
  const bodyCx = (splitX + right) / 2;
  const bodyW = right - splitX - 96;
  const wd = d.vm.weekdayFullEn;
  const wdSize = fitSize(ctx, wd, 700, 68, d.body, bodyW, 34);
  drawText(d, wd, bodyCx, top + 128, { font: `700 ${wdSize}px ${d.body}`, spacing: 3 });
  drawText(d, d.vm.monthDayUpper, bodyCx, top + 190, {
    font: `600 42px ${d.body}`,
    color: alphaFg(d, 0.9),
    spacing: 4,
  });
  fillBar(d, bodyCx - 28, top + 222, 56, 5, d.accent, 0.95);
  const distStr = `${d.vm.distance.toUpperCase()} KM`;
  const distSize = fitSize(ctx, distStr, 700, 66, d.body, bodyW, 34);
  drawText(d, distStr, bodyCx, top + 322, { font: `700 ${distSize}px ${d.body}`, spacing: 2 });
  if (d.vm.paceColonText !== "-") {
    const paceStr = d.vm.paceColonText.toUpperCase();
    const paceSize = fitSize(ctx, paceStr, 700, 44, d.body, bodyW, 28);
    drawText(d, paceStr, bodyCx, top + 388, {
      font: `700 ${paceSize}px ${d.body}`,
      color: alphaFg(d, 0.92),
      spacing: 2,
    });
  }
}

/* ── 6) Left 3×2 Grid — 왼쪽 엠블럼 + 2행 3열 6지표 그리드 ── */

function drawLeftGrid(d: Draw): void {
  const { ctx } = d;
  const x = 96;
  const colW = (d.W - x * 2) / 3;
  const cells = stickerGridCells(d.vm);
  const top = 790;
  drawEmblem(d, x + 30, top + 26, 60, themeEmblemColor(d));
  drawWordmark(d, x + 80, top + 40, { align: "left", size: 40 });

  const rowLabelY = [top + 136, top + 286];
  rowLabelY.forEach((ry, r) => {
    for (let c = 0; c < 3; c += 1) {
      const cell = cells[r * 3 + c];
      if (!cell) continue;
      const colX = x + c * colW;
      drawText(d, cell.label, colX, ry, {
        font: `600 28px ${d.body}`,
        color: alphaFg(d, 0.86),
        align: "left",
      });
      const size = fitSize(ctx, cell.value, 700, 52, d.body, colW - 18, 28);
      drawText(d, cell.value, colX, ry + 60, { font: `700 ${size}px ${d.body}`, align: "left" });
    }
  });
}

/* ── 7) Hero Big Emblem + 3-Stat Row — 큰 포인트 컬러 엠블럼 + 하단 3열 ── */

function drawHeroEmblem(d: Draw): void {
  const { ctx } = d;
  const cx = d.W / 2;
  drawEmblem(d, cx, 812, 520, d.accent);
  drawWordmark(d, cx, 1140, { size: 40 });

  const cols: StickerStatPair[] = [
    { label: "Distance", value: d.vm.distanceText },
    { label: "Pace", value: d.vm.paceColonText },
    { label: "Time", value: d.vm.timeCompact },
  ];
  const colStep = 312;
  cols.forEach((c, i) => {
    const colCx = cx + (i - 1) * colStep;
    drawText(d, c.label, colCx, 1212, {
      font: `600 28px ${d.body}`,
      color: alphaFg(d, 0.9),
    });
    const size = fitSize(ctx, c.value, 700, 52, d.body, 290, 28);
    drawText(d, c.value, colCx, 1274, { font: `700 ${size}px ${d.body}` });
  });
}

/* ── 템플릿 6·7: KM Splits · 랩타임 스플릿 ─────────────────── */

/** 스플릿 헤더 — 제목(40px 800) · 포인트 강조선 · 부제(29px 700) */
function drawSplitsHeader(
  d: Draw,
  title: string,
  sub: string,
  titleY: number,
  dashY: number,
  subY: number,
): void {
  const { ctx } = d;
  const cx = d.W / 2;
  const titleSize = fitSize(ctx, title, 800, STICKER_SPLIT_TITLE_SIZE, d.body, 900, 28);
  drawText(d, title, cx, titleY, {
    font: `800 ${titleSize}px ${d.body}`,
    color: alphaFg(d, 0.96),
    spacing: 14,
  });
  accentDash(d, cx, dashY, 56, 5, 0.96);
  const subSize = fitSize(ctx, sub, 700, STICKER_SPLIT_SUB_SIZE, d.body, 900, 22);
  drawText(d, sub, cx, subY, {
    font: `700 ${subSize}px ${d.body}`,
    color: alphaFg(d, 0.84),
    spacing: 1.5,
  });
}

function drawSplits(d: Draw, kind: "km" | "lap"): void {
  const { ctx } = d;
  const cx = d.W / 2;
  const splits = kind === "km" ? d.vm.kmSplits : d.vm.lapSplits;
  const title = kind === "km" ? "KM SPLITS" : "LAP SPLITS";
  const sub =
    kind === "km"
      ? `${d.vm.distanceText} · ${d.vm.dateShort} · ${d.vm.activityLabel}`
      : `${splits.length > 0 ? `${splits.length} LAPS` : "LAPS"} · ${d.vm.distanceText} · ${d.vm.dateShort}`;

  if (splits.length === 0) {
    // 데이터가 없으면 가짜 숫자를 만들지 않는다 — 헤더·안내·브랜드를 한 묶음으로 중앙에
    const group = computeSplitGroup(STICKER_QUIET_BLOCK_H);
    drawSplitsHeader(d, title, sub, group.titleY, group.dashY, group.subY);
    drawQuietNoticeBlock(d, STICKER_CANVAS_NO_SPLIT_TITLE, STICKER_CANVAS_NO_SPLIT_SUB, group.bodyTop);
    drawBrand(d, group.brandY);
    return;
  }

  const shown = splits.length > STICKER_SPLIT_MAX_ROWS ? splits.slice(0, STICKER_SPLIT_MAX_ROWS) : splits;
  const hasOverflow = splits.length > STICKER_SPLIT_MAX_ROWS;
  const layout = computeSplitLayout(shown.length, { hasOverflow });
  const { rowH, barH, labelSize, paceSize, startY, overflowNoteY, brandY } = layout;
  drawSplitsHeader(d, title, sub, layout.titleY, layout.dashY, layout.subY);

  // 오른쪽 라벨이 길어도(4'08" · 0.05km 등) 막대 끝과 절대 겹치지 않게 실측 폭으로 컬럼을 동적 계산
  const paceFont = `700 ${paceSize}px ${d.body}`;
  const paceStrs = shown.map((s) => splitPaceText(s));
  const maxLabelW = Math.max(...paceStrs.map((t) => measure(ctx, t, paceFont)));
  const cols = computeSplitColumns(maxLabelW);
  const barX = cols.barX;
  const barMaxW = cols.barMaxW;
  const paceX = cols.rightEdge;
  const labelX = barX - 32;

  shown.forEach((s, i) => {
    const cy = startY + i * rowH + rowH / 2;
    const isPartial = s.isPartial;
    // 행 라벨 (1 · LAP 1) — 막대 왼쪽에 우맞춤, 왼쪽 여백(96px) 안에 들어오게 자동 축소
    const lblSize = fitSize(ctx, s.label, 600, labelSize, d.body, labelX - 96, 20);
    drawText(d, s.label, labelX, cy + 1, {
      font: `600 ${lblSize}px ${d.body}`,
      color: alphaFg(d, isPartial ? 0.55 : 0.9),
      align: "right",
      baseline: "middle",
    });
    // 막대 — 트랙·박스 없이 포인트 컬러 막대만
    const barW = Math.max(barH, (barMaxW * s.barPct) / 100);
    fillBar(d, barX, cy - barH / 2, Math.min(barW, barMaxW), barH, d.accent, isPartial ? 0.42 : 0.94, barH / 2);
    // 페이스 — 오른쪽 정렬, 가장 긴 라벨도 막대 끝에서 32px 이상 떨어짐
    drawText(d, paceStrs[i], paceX, cy + 1, {
      font: paceFont,
      color: alphaFg(d, isPartial ? 0.6 : 0.98),
      align: "right",
      baseline: "middle",
    });
  });

  if (hasOverflow && overflowNoteY != null) {
    drawText(d, `… +${splits.length - STICKER_SPLIT_MAX_ROWS} LAPS`, cx, overflowNoteY, {
      font: `700 26px ${d.body}`,
      color: alphaFg(d, 0.74),
    });
  }
  drawBrand(d, brandY);
}

/* ── 템플릿 8: GPS 코스 라인 (지도 없이 코스 선만) ─────────── */

/** 코스 선을 투영할 영역 — 투영 뒤 실제 경로 범위를 기준으로 글씨와 함께 중앙 정렬한다 */
const ROUTE_AREA = { x: 120, y: 360, w: 840, h: 840 } as const;

/** 코스 아래 수치·날짜·브랜드 타이포와 간격 — 서로 붙어 한 덩어리로 읽히게 */
const ROUTE_TEXT = {
  /** 코스 선 두께 여유 (실제 점 범위 밖으로 넘치는 만큼) */
  strokePad: 8,
  /** 경로 아래끝 → 수치 기준선 */
  rowGap: 84,
  /** 메인 거리 글자 크기 (800 굵기) */
  rowSize: 72,
  /** 보조 지표(페이스·시간) 글자 크기 (700 굵기) */
  subSize: 54,
  /** 수치 기준선 → 날짜 기준선 */
  dateGap: 56,
  dateSize: 30,
  /** 날짜 기준선 → CREWONE 기준선 */
  brandGap: 58,
  brandSize: 26,
} as const;

function strokeRoutePath(ctx: Ctx, pts: Array<{ x: number; y: number }>): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
}

function drawRoute(d: Draw): void {
  const { ctx } = d;

  const shape = projectStickerRoute(d.vm.routePoints, ROUTE_AREA);
  if (!shape) {
    // 트레드밀·좌표 없는 기록 → 가짜 코스를 만들지 않고 안내 상태만
    drawQuietNotice(d, STICKER_CANVAS_NO_ROUTE_TITLE, STICKER_CANVAS_NO_ROUTE_SUB);
    return;
  }

  // 실제로 그려진 코스의 세로 범위를 재서 수치·날짜·브랜드를 바로 아래에 붙이고,
  // 그룹 전체(코스 + 글씨)가 캔버스 세로 중앙에 오도록 함께 이동한다
  let topY = Infinity;
  let bottomY = -Infinity;
  for (const p of shape.points) {
    if (p.y < topY) topY = p.y;
    if (p.y > bottomY) bottomY = p.y;
  }
  topY -= ROUTE_TEXT.strokePad;
  bottomY += ROUTE_TEXT.strokePad;
  const rowY = bottomY + ROUTE_TEXT.rowGap;
  const dateY = rowY + ROUTE_TEXT.dateGap;
  const brandY = dateY + ROUTE_TEXT.brandGap;
  const dy = Math.round(d.H / 2 - (topY + brandY + 10) / 2);
  const pts = shape.points.map((p) => ({ x: p.x, y: p.y + dy }));
  const rowBaseline = rowY + dy;
  const dateBaseline = dateY + dy;
  const brandBaseline = brandY + dy;

  const lineShadow = d.theme === "white" ? "rgba(2,6,23,0.42)" : "rgba(15,23,42,0.28)";
  const halo = d.theme === "white" ? "rgba(2,6,23,0.34)" : "rgba(255,255,255,0.9)";

  // 얇고 유려한 코스 선 — 글씨를 키운 만큼 선도 살짝 정돈 (헤일로 17 · 본선 9.5)
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = halo;
  ctx.lineWidth = 17;
  strokeRoutePath(ctx, pts);
  ctx.restore();

  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.shadowColor = lineShadow;
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;
  ctx.strokeStyle = d.accent;
  ctx.lineWidth = 9.5;
  strokeRoutePath(ctx, pts);
  ctx.restore();

  // 출발점 — 작은 빈 링 · 도착점 — 작은 점
  const start = pts[0];
  const end = pts[pts.length - 1];
  ctx.save();
  ctx.beginPath();
  ctx.arc(start.x, start.y, 11, 0, Math.PI * 2);
  ctx.strokeStyle = halo;
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.strokeStyle = d.accent;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.shadowColor = lineShadow;
  ctx.shadowBlur = 8;
  fillCircle(ctx, end.x, end.y, 10, halo);
  fillCircle(ctx, end.x, end.y, 7.5, d.accent);
  ctx.restore();

  // 바로 아래 한 줄: 7.66 km · 5'14"/km · 40:09 — 거리 72px 800 · 페이스·시간 54px 700
  drawInlineRow(
    d,
    [
      { text: d.vm.distanceText, weight: 800, size: ROUTE_TEXT.rowSize, color: d.fg },
      { text: d.vm.paceText, weight: 700, size: ROUTE_TEXT.subSize, color: alphaFg(d, 0.94) },
      { text: d.vm.clock, weight: 700, size: ROUTE_TEXT.subSize, color: alphaFg(d, 0.94) },
    ],
    d.W / 2,
    rowBaseline,
    { gap: 22, maxW: 900, dotAlpha: 0.6 },
  );
  drawText(d, d.vm.dateDot, d.W / 2, dateBaseline, {
    font: `600 ${ROUTE_TEXT.dateSize}px ${d.body}`,
    color: alphaFg(d, 0.84),
    spacing: 3,
  });

  drawBrand(d, brandBaseline, { size: ROUTE_TEXT.brandSize, alpha: 0.7 });
}

/* ── 템플릿 12: Route Overlay — GPS 경로 라인 배경 + 거리 하이라이트 2열 스택 ──
 *  · 포인트 컬러(블루 기본 · 오렌지 · 라임)의 그라디언트가 경로 라인 · 외곽 글로우 · 시작/종료 마커 ·
 *    거리 아래 강조선 · ∞ 심볼에 그대로 반영된다.
 *  · 경로 선은 뒤(배경 레이어), 글자는 앞 — 시작(빈 링) · 종료(찬 점) 마커 2개.
 *  · GPS 데이터가 없는 실내/트레드밀 기록은 경로 선만 자동 생략하고 깔끔한 세로 스택으로 그린다. */

const ROUTE_OVERLAY_BOX = { x: 46, y: 250, w: 988, h: 1120 } as const;

function routeAccentGradient(ctx: Ctx, pal: { start: string; mid: string; end: string }, x0: number, y0: number, x1: number, y1: number): CanvasGradient | string {
  if (typeof ctx.createLinearGradient !== "function") return pal.start;
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, pal.start);
  g.addColorStop(0.52, pal.mid);
  g.addColorStop(1, pal.end);
  return g;
}

function routeEmblemColor(d: Draw): string {
  return stickerAccentForTheme(d.accentDef, d.theme).emblem;
}

/** 히어로 거리 — 숫자 크게 + km 단위 작게 (가운데 정렬) */
function drawRouteHeroDistance(d: Draw, cx: number, baseline: number, maxNumWidth: number): void {
  const { ctx } = d;
  const kmText = d.vm.distance;
  const numSize = fitSize(ctx, kmText, 800, 168, d.body, maxNumWidth, 80);
  const numFont = `800 ${numSize}px ${d.body}`;
  const unitFont = `700 54px ${d.body}`;
  const numW = measure(ctx, kmText, numFont, 2);
  const unitW = measure(ctx, "km", unitFont, 2);
  const gap = 22;
  const startX = cx - (numW + gap + unitW) / 2;
  drawText(d, kmText, startX, baseline, { font: numFont, color: d.fg, align: "left", spacing: 2 });
  drawText(d, "km", startX + numW + gap, baseline, {
    font: unitFont,
    color: alphaFg(d, 0.86),
    align: "left",
    spacing: 2,
  });
}

/** 포인트 컬러 그라디언트 짧은 강조선 */
function drawRouteGradientDash(d: Draw, cx: number, y: number, w = 144, h = 7): void {
  const { ctx } = d;
  const pal = stickerAccentForTheme(d.accentDef, d.theme);
  ctx.save();
  roundRectPath(ctx, cx - w / 2, y, w, h, h / 2);
  if (typeof ctx.createLinearGradient === "function") {
    const g = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
    g.addColorStop(0, pal.start);
    g.addColorStop(1, pal.end);
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = pal.start;
  }
  ctx.fill();
  ctx.restore();
}

/** 좌우 2열 오프셋 카드리스 스택 — 홀수 항목 왼쪽 정렬 · 짝수 항목 오른쪽 정렬 */
function drawRouteStatColumns(d: Draw, pairs: StickerStatPair[], labelYs: [number, number]): void {
  const { ctx } = d;
  const pad = 96;
  const colW = (d.W - pad * 2) / 2 - 28;
  const rowLabelY = labelYs;
  const rowValueDy = 58;
  pairs.forEach((s, i) => {
    const col = i % 2;
    const row = Math.min(1, Math.floor(i / 2));
    const x = col === 0 ? pad : d.W - pad;
    const align: CanvasTextAlign = col === 0 ? "left" : "right";
    const labelY = rowLabelY[row];
    drawText(d, s.label, x, labelY, {
      font: `700 26px ${d.body}`,
      color: alphaFg(d, 0.78),
      align,
      spacing: 5,
    });
    const size = fitSize(ctx, s.value, 700, 56, d.body, colW, 32);
    drawText(d, s.value, x, labelY + rowValueDy, { font: `700 ${size}px ${d.body}`, align });
  });
}

/** GPS 경로가 없는 기록용 — 경로 선 없이 깔끔한 세로 스택 */
function drawRouteOverlayStackOnly(d: Draw): void {
  const cx = d.W / 2;
  drawEmblem(d, cx, 512, 116, routeEmblemColor(d));
  drawText(d, "DISTANCE", cx, 724, {
    font: `700 28px ${d.body}`,
    color: alphaFg(d, 0.78),
    spacing: 12,
  });
  drawRouteHeroDistance(d, cx, 880, 780);
  drawRouteGradientDash(d, cx, 914);
  drawRouteStatColumns(d, routeOverlayStatPairs(d.vm), [1124, 1274]);
  drawText(d, d.vm.dateDot, cx, 1446, {
    font: `600 26px ${d.body}`,
    color: alphaFg(d, 0.7),
    spacing: 3,
  });
  drawBrand(d, 1690, { alpha: 0.55 });
}

function drawRouteOverlay(d: Draw): void {
  const { ctx } = d;
  const W = d.W;
  const cx = W / 2;
  const shape = d.vm.hasRoute ? projectStickerRoute(d.vm.routePoints, ROUTE_OVERLAY_BOX) : null;

  // 0) GPS 경로 데이터가 없으면 경로 라인만 생략 — 어디에도 깨지지 않는 스택으로 렌더
  if (!shape) {
    drawRouteOverlayStackOnly(d);
    return;
  }

  const pts = shape.points;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const pal = stickerAccentForTheme(d.accentDef, d.theme);
  const grad = routeAccentGradient(ctx, pal, minX, minY, maxX, maxY);
  const glow = pal.glow;
  const ringHalo = d.theme === "white" ? "rgba(2,6,23,0.55)" : "rgba(255,255,255,0.96)";

  // 1) 배경 레이어 — 은은한 반투명 외곽 글로우 (넓게) → 중간 헤일로 → 그라디언트 본선 → 밝은 코어
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = grad;
  ctx.globalAlpha = 0.1;
  ctx.lineWidth = 50;
  ctx.shadowColor = glow;
  ctx.shadowBlur = 48;
  strokeRoutePath(ctx, pts);
  ctx.restore();

  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = grad;
  ctx.globalAlpha = 0.18;
  ctx.lineWidth = 24;
  ctx.shadowColor = glow;
  ctx.shadowBlur = 22;
  strokeRoutePath(ctx, pts);
  ctx.restore();

  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = grad;
  ctx.lineWidth = 12;
  ctx.shadowColor = d.theme === "white" ? "rgba(2,6,23,0.42)" : "rgba(255,255,255,0.65)";
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 2;
  strokeRoutePath(ctx, pts);
  ctx.restore();

  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = pal.core;
  ctx.lineWidth = 3.5;
  ctx.shadowColor = glow;
  ctx.shadowBlur = 8;
  strokeRoutePath(ctx, pts);
  ctx.restore();

  // 시작 · 종료 포인트 마커 2개 — 시작: 빈 링 · 종료: 찬 점
  const start = pts[0];
  const end = pts[pts.length - 1];
  ctx.save();
  ctx.shadowColor = ringHalo;
  ctx.shadowBlur = 10;
  fillCircle(ctx, start.x, start.y, 20, ringHalo);
  ctx.restore();
  fillCircle(ctx, start.x, start.y, 15, "#FFFFFF");
  ctx.save();
  ctx.lineWidth = 6;
  ctx.strokeStyle = pal.start;
  ctx.beginPath();
  ctx.arc(start.x, start.y, 10.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.shadowColor = d.theme === "white" ? "rgba(2,6,23,0.5)" : "rgba(255,255,255,0.9)";
  ctx.shadowBlur = 14;
  fillCircle(ctx, end.x, end.y, 19, ringHalo);
  ctx.restore();
  fillCircle(ctx, end.x, end.y, 14, pal.endDot);
  fillCircle(ctx, end.x, end.y, 7, "#FFFFFF");

  // 2) 상단 바 — 좌: 크루원 ∞ 심볼 + CREWONE (작게) · 우: 활동명
  const topY = 170;
  const emblemW = 52;
  drawEmblem(d, 96 + emblemW / 2, topY - 2, emblemW, routeEmblemColor(d));
  drawText(d, STICKER_BRAND, 96 + emblemW + 18, topY + 8, {
    font: `800 30px ${d.body}`,
    color: alphaFg(d, 0.94),
    align: "left",
    spacing: 9,
  });
  const act = (d.vm.activityLabel || "RUN").toUpperCase();
  drawText(d, act, W - 96, topY + 6, {
    font: `700 26px ${d.body}`,
    color: alphaFg(d, 0.8),
    align: "right",
    spacing: 5,
  });

  // 3) 히어로 — 상단 DISTANCE 볼드 하이라이트 + 거리 숫자
  drawText(d, "DISTANCE", cx, 436, {
    font: `700 28px ${d.body}`,
    color: alphaFg(d, 0.78),
    spacing: 12,
  });
  drawRouteHeroDistance(d, cx, 590, 820);
  drawRouteGradientDash(d, cx, 630);

  // 4) 지표 — 좌우 2열 오프셋 카드리스 스택
  drawRouteStatColumns(d, routeOverlayStatPairs(d.vm), [1452, 1602]);

  // 5) 하단 날짜
  drawText(d, d.vm.dateDot, cx, 1786, {
    font: `600 26px ${d.body}`,
    color: alphaFg(d, 0.7),
    spacing: 3,
  });
}

/* ── 템플릿 9: 지도 + 기록 카드 (포스터 · 실제 지도 타일) ──────── */

type StickerTileEntry = {
  status: "loading" | "loaded" | "error";
  img: HTMLImageElement | null;
  promise: Promise<void>;
};

/** 타일 캐시 — 같은 URL 은 다시 요청하지 않고, 로드 실패도 기억해 같은 실패를 반복하지 않는다 */
const stickerTileCache = new Map<string, StickerTileEntry>();

function ensureStickerTile(url: string): StickerTileEntry {
  const hit = stickerTileCache.get(url);
  if (hit) return hit;
  const entry: StickerTileEntry = { status: "loading", img: null, promise: Promise.resolve() };
  entry.promise = new Promise<void>((resolve) => {
    if (typeof Image === "undefined") {
      entry.status = "error";
      resolve();
      return;
    }
    const img = new Image();
    // Canvas 가 오염되어 저장(toBlob)이 막히지 않도록 CORS 요청 — 허용하지 않으면 onerror → 폴백 배경이 대신한다
    img.crossOrigin = "anonymous";
    img.onload = () => {
      entry.img = img;
      entry.status = img.naturalWidth > 0 ? "loaded" : "error";
      resolve();
    };
    img.onerror = () => {
      entry.status = "error";
      resolve();
    };
    img.src = url;
  });
  stickerTileCache.set(url, entry);
  return entry;
}

/** 지도 포스터 타일을 미리 불러온다 — 성공·실패 무관하게 모두 끝나면 resolve(실패 타일은 폴백 배경) */
export function preloadRunStickerMap(options: Pick<RunStickerRenderOptions, "record" | "theme">): Promise<void> {
  const layout = computeStickerMapLayout(options.record.routePoints, options.theme);
  if (!layout) return Promise.resolve();
  return Promise.all(layout.tiles.map((t) => ensureStickerTile(t.url).promise)).then(() => undefined);
}

/** 지도 타일이 없거나 실패했을 때의 폴백 — 테마에 맞는 그라데이션 + 미세 격자 + 은은한 블루 글로우 */
function paintMapFallback(d: Draw): void {
  const { ctx } = d;
  const W = d.W;
  const H = d.H;
  const g = ctx.createLinearGradient(0, 0, W, H);
  if (d.theme === "white") {
    g.addColorStop(0, "#0B1324");
    g.addColorStop(0.5, "#14233F");
    g.addColorStop(1, "#0A101E");
  } else {
    g.addColorStop(0, "#F5F9FF");
    g.addColorStop(0.5, "#E4EDFB");
    g.addColorStop(1, "#F2F6FD");
  }
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // 미세 그리드 — 지도 도면 느낌의 여백
  const step = 120;
  ctx.strokeStyle = d.theme === "white" ? "rgba(148,163,184,0.10)" : "rgba(37,99,235,0.09)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = step / 2; x < W; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let y = step / 2; y < H; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();

  const radial = ctx.createRadialGradient(W / 2, H * 0.48, 60, W / 2, H * 0.48, 720);
  radial.addColorStop(0, d.theme === "white" ? "rgba(37,99,235,0.22)" : "rgba(37,99,235,0.10)");
  radial.addColorStop(1, "rgba(37,99,235,0)");
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

function drawMapPoster(d: Draw): void {
  const { ctx } = d;
  const W = d.W;
  const H = d.H;
  const cx = W / 2;
  const pad = 72;

  // 0) 폴백 배경 먼저 — 타일이 로드되면 위에 덮이고, 로딩 중·실패(CORS)·타일 없음에도 절대 깨지지 않는다
  paintMapFallback(d);

  const layout = computeStickerMapLayout(d.vm.routePoints, d.theme);
  if (!layout) {
    // 트레드밀·좌표 없는 기록 → 가짜 지도를 만들지 않고 안내 상태만
    drawQuietNotice(d, STICKER_CANVAS_NO_MAP_TITLE, STICKER_CANVAS_NO_MAP_SUB);
    return;
  }

  // 1) 로드된 지도 타일 — 이음매가 생기지 않게 픽셀 경계로 정렬해 그린다
  //    화이트 글자 테마는 OSM 타일을 잉크 인버전 필터로 다크 맵으로 바꿔 그린다 (블랙 글자 = 라이트 맵 원본)
  ctx.save();
  if (d.theme === "white") ctx.filter = STICKER_MAP_DARK_FILTER;
  for (const t of layout.tiles) {
    const entry = stickerTileCache.get(t.url);
    if (!entry || entry.status !== "loaded" || !entry.img) continue;
    const x0 = Math.floor(t.dx);
    const y0 = Math.floor(t.dy);
    const x1 = Math.ceil(t.dx + layout.tileSize);
    const y1 = Math.ceil(t.dy + layout.tileSize);
    ctx.drawImage(entry.img, x0, y0, x1 - x0, y1 - y0);
  }
  ctx.restore();

  // 2) 상단·하단 가독성 그라데이션 — 미니멀 헤더·스탯을 위한 은은한 페이드
  const topFade = ctx.createLinearGradient(0, 0, 0, 420);
  topFade.addColorStop(0, d.theme === "white" ? "rgba(2,6,23,0.82)" : "rgba(248,250,255,0.92)");
  topFade.addColorStop(1, d.theme === "white" ? "rgba(2,6,23,0)" : "rgba(248,250,255,0)");
  ctx.fillStyle = topFade;
  ctx.fillRect(0, 0, W, 420);
  const botFade = ctx.createLinearGradient(0, 1160, 0, H);
  botFade.addColorStop(0, d.theme === "white" ? "rgba(2,6,23,0)" : "rgba(248,250,255,0)");
  botFade.addColorStop(0.55, d.theme === "white" ? "rgba(2,6,23,0.58)" : "rgba(248,250,255,0.8)");
  botFade.addColorStop(1, d.theme === "white" ? "rgba(2,6,23,0.95)" : "rgba(248,250,255,0.97)");
  ctx.fillStyle = botFade;
  ctx.fillRect(0, 1160, W, H - 1160);

  // 3) 상단 — 날짜 · 활동 유형 · 절제된 CREWONE · 존 텍스트
  drawText(d, d.vm.dateDot, pad, 112, {
    font: `600 25px ${d.body}`,
    color: alphaFg(d, 0.84),
    align: "left",
    spacing: 2.5,
  });
  const actSize = fitSize(ctx, d.vm.activityLabel, 700, 36, d.body, 560, 22);
  drawText(d, d.vm.activityLabel, pad, 166, {
    font: `700 ${actSize}px ${d.body}`,
    color: alphaFg(d, 0.96),
    align: "left",
    spacing: 6,
  });
  drawBrand(d, 112, { x: W - pad, align: "right", size: 23, alpha: 0.78 });
  if (d.vm.zone && d.vm.avgHrText) {
    const zoneLabel = `${d.vm.zone.label} · ${d.vm.zone.percent}%`;
    const zFont = `700 24px ${d.body}`;
    const tw = measure(ctx, zoneLabel, zFont, 2);
    drawText(d, zoneLabel, W - pad, 164, {
      font: zFont,
      color: alphaFg(d, 0.92),
      align: "right",
      spacing: 2,
    });
    fillCircle(ctx, W - pad - tw - 16, 156, 6, d.accent);
  }

  // 4) 코스 — 얇은 헤일로 + 크루원 포인트 컬러 본선 (과한 글로우 없이)
  const pts = layout.points;
  const halo = d.theme === "white" ? "rgba(226,232,240,0.85)" : "rgba(255,255,255,0.96)";
  const lineShadow = d.theme === "white" ? "rgba(2,6,23,0.55)" : "rgba(15,23,42,0.3)";

  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = halo;
  ctx.lineWidth = 19;
  strokeRoutePath(ctx, pts);
  ctx.restore();

  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.shadowColor = lineShadow;
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;
  ctx.strokeStyle = d.accent;
  ctx.lineWidth = 10;
  strokeRoutePath(ctx, pts);
  ctx.restore();

  // 출발점 — 작은 빈 링, 도착점 — 작은 점
  const start = pts[0];
  const end = pts[pts.length - 1];
  ctx.save();
  ctx.beginPath();
  ctx.arc(start.x, start.y, 12, 0, Math.PI * 2);
  ctx.strokeStyle = halo;
  ctx.lineWidth = 9;
  ctx.stroke();
  ctx.strokeStyle = d.accent;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.shadowColor = lineShadow;
  ctx.shadowBlur = 8;
  fillCircle(ctx, end.x, end.y, 11, halo);
  fillCircle(ctx, end.x, end.y, 8, d.accent);
  ctx.restore();

  // 5) 하단 스탯 — 무거운 유리 박스 없이 hairline + 조용한 타이포
  hairline(d, pad, W - pad, 1500, 0.3);
  const stats: Array<{ label: string; value: string }> = [
    { label: "DISTANCE", value: d.vm.distanceText },
    { label: "AVG PACE", value: d.vm.paceText },
    { label: "TIME", value: d.vm.clock },
  ];
  const colW = (W - pad * 2) / stats.length;
  stats.forEach((s, i) => {
    const colCx = pad + colW * i + colW / 2;
    drawLabel(d, s.label, colCx, 1556, { size: 22, align: "center", alpha: 0.76, spacing: 4.5 });
    const size = fitSize(ctx, s.value, 700, 54, d.body, colW - 24, 28);
    drawText(d, s.value, colCx, 1628, { font: `700 ${size}px ${d.body}` });
  });

  if (d.vm.extraLine) {
    const extraSize = fitSize(ctx, d.vm.extraLine, 600, 25, d.body, W - pad * 2, 18);
    drawText(d, d.vm.extraLine, cx, 1704, {
      font: `600 ${extraSize}px ${d.body}`,
      color: alphaFg(d, 0.78),
    });
  }

  // 6) 지도 타일 크레딧 — 아주 작고 단정하게
  drawText(d, STICKER_MAP_ATTRIBUTION, cx, 1868, {
    font: `500 18px ${d.body}`,
    color: alphaFg(d, 0.55),
    spacing: 1,
    shadow: false,
  });
}

/* ── 메인 렌더 ─────────────────────────────────────────────── */

/**
 * 스티커를 「현재 좌표계의 1080×1920 논리 공간」에 그린다 — 캔버스 크기·지우기·변환은 호출자가 준비한다.
 *  · 투명 스티커: renderRunSticker 가 1080×1920 캔버스를 지운 뒤 그대로 호출.
 *  · 사진 합성: 사진 위 스티커 박스에 translate/scale 한 좌표계에서 그대로 호출 → 목표 크기와 무관하게
 *    글자가 벡터 해상도로(업스케일 흐림 없이) 그려진다.
 */
function paintRunSticker(ctx: Ctx, options: RunStickerRenderOptions): void {
  const W = STICKER_WIDTH;
  const H = STICKER_HEIGHT;
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  const theme = stickerThemeById(options.theme);
  const accent = stickerAccentById(options.accent);
  const vm = buildStickerViewModel(options.record, { hrMax: options.hrMax ?? 175 });
  const d: Draw = {
    ctx,
    W,
    H,
    vm,
    body: getBodyFont(ctx),
    fg: theme.color,
    sub: theme.subColor,
    shadow: theme.shadow,
    panel: theme.panel,
    panelStroke: theme.panelStroke,
    accent: accent.color,
    onAccent: accent.onColor,
    accentDef: accent,
    theme: options.theme,
  };

  // 엠블럼은 비동기 로드 — 아직 없으면 로드를 시작하고, 로드되면 모달이 emblemVersion 으로 다시 그린다
  ensureStickerEmblem();

  switch (options.template) {
    case "fullStack":
      drawFullStack(d);
      break;
    case "leftStats":
      drawLeftStats(d);
      break;
    case "pillCloud":
      drawPillCloud(d);
      break;
    case "classic3":
      drawClassic3(d);
      break;
    case "racePass":
      drawRacePass(d);
      break;
    case "leftGrid":
      drawLeftGrid(d);
      break;
    case "heroEmblem":
      drawHeroEmblem(d);
      break;
    case "kmSplits":
      drawSplits(d, "km");
      break;
    case "lapSplits":
      drawSplits(d, "lap");
      break;
    case "route":
      drawRoute(d);
      break;
    case "mapPoster":
      drawMapPoster(d);
      break;
    case "routeOverlay":
      drawRouteOverlay(d);
      break;
    default:
      drawFullStack(d);
      break;
  }
  ctx.restore();
}

export function renderRunSticker(canvas: HTMLCanvasElement, options: RunStickerRenderOptions): void {
  const W = STICKER_WIDTH;
  const H = STICKER_HEIGHT;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  paintRunSticker(ctx, options);
}

/* ── 사진에 붙이기(오버레이) 합성 ───────────────────────────── */

export type RunStickerPhotoCompositeOptions = {
  /** 이미 디코딩·EXIF 보정된 사진 (ImageBitmap | HTMLImageElement) */
  photo: CanvasImageSource;
  srcW: number;
  srcH: number;
  /** 프레임 비율 (원본 / 4:5 / 9:16 — 중앙 크롭) */
  frameRatio: OverlayFrameRatioId;
  /** 스티커 중심 정규화 좌표 (0~1) */
  placement: OverlayPlacement;
  /** 스티커 크기 배율 (0.5~1.8 — 1 = 사진 폭) */
  scale: number;
  /** 하단 어두운 그라데이션 (기본 ON) */
  scrim: boolean;
  sticker: RunStickerRenderOptions;
};

export type StickerPhotoCompositeBase = Omit<RunStickerPhotoCompositeOptions, "sticker">;

/** 하단 가독성 스크림 — 미리보기 CSS(overlayScrimCss)와 같은 스톱 */
export function drawOverlayScrim(ctx: Ctx, w: number, h: number): void {
  const y0 = Math.round(h * OVERLAY_SCRIM_TOP_RATIO);
  const g = ctx.createLinearGradient(0, y0, 0, h);
  for (const s of OVERLAY_SCRIM_STOPS) g.addColorStop(s.t, overlayScrimColor(s.alpha));
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(0, y0, w, h - y0);
  ctx.restore();
}

/**
 * 사진 + 하단 스크림 + 1080×1920 논리 좌표 레이어(스티커)를 한 장의 PNG 로 합성한다.
 *  · 스티커 박스 크기에 맞춰 좌표계를 변환한 뒤 paintLayer(ctx) 를 호출 — 글자가 벡터 해상도로 그려진다.
 *  · 월간 공유 렌더러(monthly-share-canvas)도 이 함수를 그대로 재사용한다.
 */
export function renderStickerPhotoWithLayer(
  canvas: HTMLCanvasElement,
  options: StickerPhotoCompositeBase,
  paintLayer: (ctx: Ctx, base: StickerPhotoCompositeBase) => void,
): { outW: number; outH: number } {
  const out = computeOverlayOutput(options.srcW, options.srcH, options.frameRatio);
  if (out.outW <= 0 || out.outH <= 0) return { outW: 0, outH: 0 };
  if (canvas.width !== out.outW) canvas.width = out.outW;
  if (canvas.height !== out.outH) canvas.height = out.outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { outW: out.outW, outH: out.outH };

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, out.outW, out.outH);

  // 1) 사진 — 중앙 크롭
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(options.photo, out.sx, out.sy, out.sw, out.sh, 0, 0, out.outW, out.outH);
  ctx.restore();

  // 2) 하단 어두운 그라데이션 (글이 선명해지게)
  if (options.scrim) drawOverlayScrim(ctx, out.outW, out.outH);

  // 3) 스티커 — 박스 중심·크기로 좌표계를 옮긴 뒤 1080×1920 논리 좌표로 그린다
  const box = computeOverlayStickerBox(out.outW, out.outH, options.placement, options.scale);
  ctx.save();
  ctx.translate(box.cx - box.w / 2, box.cy - box.h / 2);
  ctx.scale(box.w / STICKER_WIDTH, box.h / STICKER_HEIGHT);
  paintLayer(ctx, options);
  ctx.restore();
  return { outW: out.outW, outH: out.outH };
}

/**
 * 사진 + 하단 스크림 + 스티커를 한 장의 PNG 로 합성한다 (원본 해상도 유지 · 안전 상한 긴 변 4096px / 16MP).
 *  · 미리보기와 같은 크롭·좌표·크기·음영을 사용한다.
 *  · 스티커는 박스 크기에 맞춰 좌표계를 변환한 뒤 paintRunSticker 로 그린다(출력 폭에 비례한 벡터 해상도).
 */
export function renderRunStickerPhotoComposite(
  canvas: HTMLCanvasElement,
  options: RunStickerPhotoCompositeOptions,
): { outW: number; outH: number } {
  return renderStickerPhotoWithLayer(canvas, options, (ctx) => {
    ensureStickerEmblem();
    paintRunSticker(ctx, options.sticker);
  });
}

function canvasToBlobSafe(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob ?? null), type, quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * 합성 캔버스를 이미지 Blob 으로 내보낸다 — 실제 결과 크기(width/height)도 함께 돌려준다.
 *  · 원본 해상도(12MP) PNG 는 8~15MB 수준 — toBlob 이 정상 동작하면 그대로 PNG.
 *  · toBlob 이 null(메모리 부족 등)로 실패할 때만 폴백: ① JPEG 0.95 → ② 절반 크기로 축소한 PNG.
 *    폴백 결과의 실제 MIME 은 blob.type, 실제 크기는 반환된 width/height 로 확인할 수 있다.
 */
export type StickerExportBlob = { blob: Blob; width: number; height: number };

export async function canvasToStickerExportBlob(canvas: HTMLCanvasElement): Promise<StickerExportBlob> {
  const png = await canvasToBlobSafe(canvas, "image/png");
  if (png) return { blob: png, width: canvas.width, height: canvas.height };
  // ① JPEG 0.95 로 한 번 더 시도
  const jpeg = await canvasToBlobSafe(canvas, "image/jpeg", 0.95);
  if (jpeg) return { blob: jpeg, width: canvas.width, height: canvas.height };
  // ② 그래도 실패 — 절반 크기로 안전 축소 후 PNG 재시도
  const fallback = document.createElement("canvas");
  fallback.width = Math.max(1, Math.round(canvas.width / 2));
  fallback.height = Math.max(1, Math.round(canvas.height / 2));
  const fctx = fallback.getContext("2d");
  if (fctx) {
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = "high";
    fctx.drawImage(canvas, 0, 0, fallback.width, fallback.height);
    const retry = await canvasToBlobSafe(fallback, "image/png");
    if (retry) return { blob: retry, width: fallback.width, height: fallback.height };
    const retryJpeg = await canvasToBlobSafe(fallback, "image/jpeg", 0.95);
    if (retryJpeg) return { blob: retryJpeg, width: fallback.width, height: fallback.height };
  }
  throw new Error("PNG 생성에 실패했습니다.");
}

/** PNG Blob (실패 시에만 JPEG/축소 폴백) — 투명 스티커 경로 호환용 */
export async function canvasToStickerPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return (await canvasToStickerExportBlob(canvas)).blob;
}
