/**
 * 크루원 월 마일리지 공유 — 순수 Canvas 2D 렌더러 (클라이언트 전용, React 무관)
 *
 *  · 1080×1920(인스타 스토리 9:16) 캔버스를 완전히 지우고(clearRect) 글자·코스 선만 그린다 → 배경 α=0.
 *    (사진 위에 얹는 투명 PNG 스티커 — 사진·그라데이션 배경을 절대 칠하지 않는다)
 *  · 템플릿 2종: Month Stack(월간 합계 세로 스택) · Route Month(이 달 최장 GPS 코스 라인 배경 + 월간 합계)
 *  · 색상은 크루원 시그니처 블루(#2563EB → #38BDF8) 고정 · 화이트 글자(어두운 사진) / 블랙 글자(밝은 사진) 토글.
 *  · 텍스트는 100% 영문, 브랜드는 크루원 ∞ 심볼 + CREWONE 만 사용한다 (타사 명칭·로고 없음).
 *  · Route Month 는 이 달에 GPS 경로가 없으면 경로 선 없이 Month Stack 으로 자동 폴백한다.
 */

import {
  drawEmblemSilhouette,
  getStickerBodyFont,
  renderStickerPhotoWithLayer,
  type StickerPhotoCompositeBase,
} from "@/components/run-sticker-canvas";
import type { MonthlyShareSummary, MonthlyShareTemplateId } from "@/lib/monthly-share";
import {
  STICKER_BRAND,
  STICKER_HEIGHT,
  STICKER_WIDTH,
  projectStickerRoute,
  stickerThemeById,
  type StickerTextThemeId,
} from "@/lib/run-sticker";

export type MonthlyShareRenderOptions = {
  summary: MonthlyShareSummary;
  template: MonthlyShareTemplateId;
  theme: StickerTextThemeId;
};

type Ctx = CanvasRenderingContext2D;

type MonthlyDraw = {
  ctx: Ctx;
  W: number;
  H: number;
  s: MonthlyShareSummary;
  body: string;
  fg: string;
  shadow: string;
  theme: StickerTextThemeId;
};

const BLUE_START = "#2563EB";
const BLUE_MID = "#2B8BF3";
const BLUE_END = "#38BDF8";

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

function alphaFg(d: MonthlyDraw, a: number): string {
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

type TextOpts = {
  font: string;
  color?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  spacing?: number;
  shadow?: boolean;
  alpha?: number;
};

function drawText(d: MonthlyDraw, text: string, x: number, y: number, opts: TextOpts): number {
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

function fillCircle(ctx: Ctx, cx: number, cy: number, r: number, color: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function strokeRoutePath(ctx: Ctx, pts: Array<{ x: number; y: number }>): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
}

function blueGradient(ctx: Ctx, x0: number, y0: number, x1: number, y1: number): CanvasGradient | string {
  if (typeof ctx.createLinearGradient !== "function") return BLUE_START;
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, BLUE_START);
  g.addColorStop(0.52, BLUE_MID);
  g.addColorStop(1, BLUE_END);
  return g;
}

function emblemBlue(d: MonthlyDraw): string {
  return d.theme === "white" ? BLUE_END : BLUE_START;
}

function drawEmblemAt(d: MonthlyDraw, cx: number, cy: number, visibleWidth: number, color: string): void {
  drawEmblemSilhouette(d.ctx, cx, cy, visibleWidth, color, {
    shadowColor: d.shadow,
    shadowBlur: d.theme === "white" ? 18 : 12,
    shadowOffsetY: d.theme === "white" ? 3 : 0,
  });
}

/** 블루 → 스카이 그라디언트 짧은 강조선 */
function drawGradientDash(d: MonthlyDraw, cx: number, y: number, w = 156, h = 8): void {
  const { ctx } = d;
  ctx.save();
  roundRectPath(ctx, cx - w / 2, y, w, h, h / 2);
  const g = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
  g.addColorStop(0, BLUE_START);
  g.addColorStop(1, BLUE_END);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
}

/** 히어로 총 거리 — 숫자 크게 + km 단위 작게 (가운데 정렬 · 베이스라인 정렬) */
function drawHeroDistance(d: MonthlyDraw, cx: number, baseline: number, baseNumSize: number, maxNumWidth: number): void {
  const { ctx } = d;
  const numText = d.s.totalKmText;
  const numSize = fitSize(ctx, numText, 800, baseNumSize, d.body, maxNumWidth, Math.round(baseNumSize * 0.45));
  const numFont = `800 ${numSize}px ${d.body}`;
  const unitSize = Math.round(baseNumSize * 0.3);
  const unitFont = `700 ${unitSize}px ${d.body}`;
  const numW = measure(ctx, numText, numFont, 2);
  const unitW = measure(ctx, "km", unitFont, 2);
  const gap = Math.round(unitSize * 0.42);
  const startX = cx - (numW + gap + unitW) / 2;
  drawText(d, numText, startX, baseline, { font: numFont, color: d.fg, align: "left", spacing: 2 });
  drawText(d, "km", startX + numW + gap, baseline, {
    font: unitFont,
    color: alphaFg(d, 0.86),
    align: "left",
    spacing: 2,
  });
}

function drawBrandWordmark(d: MonthlyDraw, cx: number, baseline: number, size = 30, alpha = 0.72): void {
  drawText(d, STICKER_BRAND, cx, baseline, {
    font: `800 ${size}px ${d.body}`,
    color: alphaFg(d, alpha),
    spacing: Math.round(size * 0.3),
  });
}

/** 좌우 2열 카드리스 스택 — 홀수 항목 왼쪽 정렬 · 짝수 항목 오른쪽 정렬 */
function drawStatColumns(
  d: MonthlyDraw,
  pairs: Array<{ label: string; value: string }>,
  labelYs: [number, number],
  valueSize = 56,
): void {
  const { ctx } = d;
  const pad = 96;
  const colW = (d.W - pad * 2) / 2 - 28;
  const valueDy = Math.round(valueSize * 1.12);
  pairs.forEach((s, i) => {
    const col = i % 2;
    const row = Math.min(1, Math.floor(i / 2));
    const x = col === 0 ? pad : d.W - pad;
    const align: CanvasTextAlign = col === 0 ? "left" : "right";
    const labelY = labelYs[row];
    drawText(d, s.label, x, labelY, {
      font: `600 24px ${d.body}`,
      color: alphaFg(d, 0.68),
      align,
      spacing: 6,
    });
    const size = fitSize(ctx, s.value, 700, valueSize, d.body, colW, Math.round(valueSize * 0.55));
    drawText(d, s.value, x, labelY + valueDy, { font: `700 ${size}px ${d.body}`, align });
  });
}

/** 월간 공통 지표 4칸 — RUNS · TIME · AVG PACE(있을 때) · 세 번째 칸(템플릿별) */
function monthlyStatPairs(
  s: MonthlyShareSummary,
  fourth: { label: string; value: string } | null,
): Array<{ label: string; value: string }> {
  const pairs: Array<{ label: string; value: string }> = [
    { label: "RUNS", value: String(s.runCount) },
    { label: "TIME", value: s.hasDuration ? s.durationText : "-" },
  ];
  if (s.paceText) pairs.push({ label: "AVG PACE", value: s.paceText });
  if (fourth) pairs.push(fourth);
  return pairs;
}

/** 이 달 GPS 경로 배경 — 은은한 반투명 외곽 글로우 + 블루 그라디언트 본선 + 시작/종료 마커 2개 */
function drawMonthRouteBackdrop(d: MonthlyDraw, box: { x: number; y: number; w: number; h: number }): void {
  const { ctx } = d;
  const shape = projectStickerRoute(d.s.routePoints, box);
  if (!shape) return;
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
  const grad = blueGradient(ctx, minX, minY, maxX, maxY);
  const glow = d.theme === "white" ? "rgba(56,189,248,0.55)" : "rgba(37,99,235,0.38)";
  const ringHalo = d.theme === "white" ? "rgba(2,6,23,0.55)" : "rgba(255,255,255,0.96)";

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
  ctx.strokeStyle = "rgba(224,242,254,0.55)";
  ctx.lineWidth = 3.5;
  ctx.shadowColor = glow;
  ctx.shadowBlur = 8;
  strokeRoutePath(ctx, pts);
  ctx.restore();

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
  ctx.strokeStyle = BLUE_START;
  ctx.beginPath();
  ctx.arc(start.x, start.y, 10.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.shadowColor = d.theme === "white" ? "rgba(2,6,23,0.5)" : "rgba(255,255,255,0.9)";
  ctx.shadowBlur = 14;
  fillCircle(ctx, end.x, end.y, 19, ringHalo);
  ctx.restore();
  fillCircle(ctx, end.x, end.y, 14, "#0EA5E9");
  fillCircle(ctx, end.x, end.y, 7, "#FFFFFF");
}

/* ── 템플릿 1: Month Stack ─────────────────────────────────── */

function drawMonthStack(d: MonthlyDraw): void {
  const cx = d.W / 2;
  drawEmblemAt(d, cx, 356, 118, emblemBlue(d));

  drawText(d, d.s.monthLabel, cx, 536, {
    font: `600 46px ${d.body}`,
    color: alphaFg(d, 0.94),
    spacing: 14,
  });

  drawText(d, "TOTAL DISTANCE", cx, 672, {
    font: `600 27px ${d.body}`,
    color: alphaFg(d, 0.68),
    spacing: 12,
  });
  drawHeroDistance(d, cx, 846, 204, 820);
  drawGradientDash(d, cx, 892);

  drawStatColumns(d, monthlyStatPairs(d.s, { label: "PERIOD", value: d.s.periodText }), [1106, 1304], 58);

  drawBrandWordmark(d, cx, 1742, 30, 0.7);
}

/* ── 템플릿 2: Route Month ─────────────────────────────────── */

const MONTH_ROUTE_BOX = { x: 40, y: 300, w: 1000, h: 1120 } as const;

function drawRouteMonth(d: MonthlyDraw): void {
  // GPS 경로가 없는 달이면 경로 선 없이 깔끔한 스택으로 자동 폴백
  if (!d.s.hasRoute) {
    drawMonthStack(d);
    return;
  }
  const cx = d.W / 2;
  const W = d.W;

  // 1) 배경 레이어 — 이 달 최장 야외 코스
  drawMonthRouteBackdrop(d, MONTH_ROUTE_BOX);

  // 2) 상단 바 — 좌: 크루원 ∞ 심볼 + CREWONE · 우: 월 라벨
  const topY = 170;
  const emblemW = 52;
  drawEmblemAt(d, 96 + emblemW / 2, topY - 2, emblemW, emblemBlue(d));
  drawText(d, STICKER_BRAND, 96 + emblemW + 18, topY + 8, {
    font: `800 30px ${d.body}`,
    color: alphaFg(d, 0.94),
    align: "left",
    spacing: 9,
  });
  drawText(d, d.s.monthLabel, W - 96, topY + 6, {
    font: `600 24px ${d.body}`,
    color: alphaFg(d, 0.74),
    align: "right",
    spacing: 5,
  });

  // 3) 히어로 — TOTAL DISTANCE 볼드 하이라이트
  drawText(d, "TOTAL DISTANCE", cx, 470, {
    font: `600 27px ${d.body}`,
    color: alphaFg(d, 0.72),
    spacing: 12,
  });
  drawHeroDistance(d, cx, 628, 164, 780);
  drawGradientDash(d, cx, 668, 144, 7);

  // 4) 지표 — 좌우 2열 스택 (RUNS · TIME · AVG PACE · LONG ROUTE)
  const longRoute =
    d.s.routeDistanceKm != null && d.s.routeDistanceKm > 0
      ? { label: "LONG ROUTE", value: `${d.s.routeDistanceKm} km` }
      : null;
  drawStatColumns(d, monthlyStatPairs(d.s, longRoute), [1452, 1602], 50);

  // 5) 하단 기간
  drawText(d, d.s.periodText, cx, 1786, {
    font: `500 24px ${d.body}`,
    color: alphaFg(d, 0.58),
    spacing: 3,
  });
}

/* ── 메인 렌더 ─────────────────────────────────────────────── */

function paintMonthlyShare(ctx: Ctx, options: MonthlyShareRenderOptions): void {
  const theme = stickerThemeById(options.theme);
  const d: MonthlyDraw = {
    ctx,
    W: STICKER_WIDTH,
    H: STICKER_HEIGHT,
    s: options.summary,
    body: getStickerBodyFont(ctx),
    fg: theme.color,
    shadow: theme.shadow,
    theme: options.theme,
  };
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  if (options.template === "routeMonth") drawRouteMonth(d);
  else drawMonthStack(d);
  ctx.restore();
}

/** 1080×1920 투명 PNG 스티커로 그린다 (배경 α=0) */
export function renderMonthlyShareSticker(canvas: HTMLCanvasElement, options: MonthlyShareRenderOptions): void {
  const W = STICKER_WIDTH;
  const H = STICKER_HEIGHT;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  paintMonthlyShare(ctx, options);
}

export type MonthlySharePhotoCompositeOptions = StickerPhotoCompositeBase & {
  sticker: MonthlyShareRenderOptions;
};

/** 사진 + 하단 스크림 + 월간 스티커를 한 장의 PNG 로 합성한다 (원본 해상도 유지) */
export function renderMonthlySharePhotoComposite(
  canvas: HTMLCanvasElement,
  options: MonthlySharePhotoCompositeOptions,
): { outW: number; outH: number } {
  return renderStickerPhotoWithLayer(canvas, options, (ctx) => {
    paintMonthlyShare(ctx, options.sticker);
  });
}
