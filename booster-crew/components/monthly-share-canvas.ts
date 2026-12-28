/**
 * 크루원 월 마일리지 공유 — 순수 Canvas 2D 렌더러 (클라이언트 전용, React 무관)
 *
 *  · 1080×1920(인스타 스토리 9:16) 캔버스를 완전히 지우고(clearRect) 글자·도형만 그린다 → 배경 α=0.
 *    (사진 위에 얹는 투명 PNG 스티커 — 사진·그라데이션 배경을 절대 칠하지 않는다)
 *  · 템플릿 4종 (월간 합계 전용 · 단일 코스 경로 배경 없음):
 *      1) Month Stack — 중앙 302 km 히어로 + 좌우 2×2 지표 스택
 *      2) Big Number  — 에디토리얼 초대형 거리 숫자 + 강조선 + 하단 한 줄 요약
 *      3) Arc Ring    — 포인트 컬러 그라디언트 원형 링 + 중앙 날짜/거리 + 좌우 RUNS/TIME + 하단 AVG PACE·PERIOD
 *      4) Story Bar   — 사진 옆 여백에 얹는 슬림 좌측 정렬 세로 컬럼
 *  · 색상: 텍스트 테마(화이트/블랙) × 포인트 컬러(블루 기본 · 오렌지 · 라임).
 *  · 텍스트는 100% 영문, 브랜드는 크루원 ∞ 심볼 + CREWONE 만 사용한다 (타사 명칭·로고 없음).
 */

import {
  drawEmblemSilhouette,
  getStickerBodyFont,
  renderStickerPhotoWithLayer,
  type StickerPhotoCompositeBase,
} from "@/components/run-sticker-canvas";
import {
  monthlySummaryLine,
  type MonthlyShareSummary,
  type MonthlyShareTemplateId,
} from "@/lib/monthly-share";
import {
  STICKER_BRAND,
  STICKER_DEFAULT_ACCENT,
  STICKER_HEIGHT,
  STICKER_WIDTH,
  stickerAccentById,
  stickerAccentForTheme,
  stickerThemeById,
  type StickerAccentDef,
  type StickerAccentId,
  type StickerTextThemeId,
} from "@/lib/run-sticker";

export type MonthlyShareRenderOptions = {
  summary: MonthlyShareSummary;
  template: MonthlyShareTemplateId;
  theme: StickerTextThemeId;
  /** 포인트 컬러 — 블루(기본) · 오렌지 · 라임 */
  accent?: StickerAccentId;
};

type Ctx = CanvasRenderingContext2D;

type Palette = ReturnType<typeof stickerAccentForTheme>;

type MonthlyDraw = {
  ctx: Ctx;
  W: number;
  H: number;
  s: MonthlyShareSummary;
  body: string;
  fg: string;
  shadow: string;
  theme: StickerTextThemeId;
  accent: StickerAccentDef;
  pal: Palette;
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

function accentGradient(
  d: MonthlyDraw,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): CanvasGradient | string {
  const { ctx, pal } = d;
  if (typeof ctx.createLinearGradient !== "function") return pal.start;
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, pal.start);
  g.addColorStop(0.52, pal.mid);
  g.addColorStop(1, pal.end);
  return g;
}

function drawEmblemAt(d: MonthlyDraw, cx: number, cy: number, visibleWidth: number, color: string): void {
  drawEmblemSilhouette(d.ctx, cx, cy, visibleWidth, color, {
    shadowColor: d.shadow,
    shadowBlur: d.theme === "white" ? 18 : 12,
    shadowOffsetY: d.theme === "white" ? 3 : 0,
  });
}

/** 포인트 컬러 그라디언트 짧은 강조선 (가로 가운데 정렬) */
function drawGradientDash(d: MonthlyDraw, cx: number, y: number, w = 156, h = 8): void {
  const { ctx } = d;
  ctx.save();
  roundRectPath(ctx, cx - w / 2, y, w, h, h / 2);
  ctx.fillStyle = accentGradient(d, cx - w / 2, 0, cx + w / 2, 0);
  ctx.fill();
  ctx.restore();
}

/** 포인트 컬러 그라디언트 강조선 (왼쪽 정렬 · 시작 x) */
function drawGradientBar(d: MonthlyDraw, x: number, y: number, w: number, h: number): void {
  const { ctx } = d;
  ctx.save();
  roundRectPath(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = accentGradient(d, x, 0, x + w, 0);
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

/** 히어로 총 거리 — 왼쪽 정렬 (Story Bar) */
function drawLeftHeroDistance(d: MonthlyDraw, x: number, baseline: number, baseNumSize: number, maxNumWidth: number): void {
  const { ctx } = d;
  const numText = d.s.totalKmText;
  const numSize = fitSize(ctx, numText, 800, baseNumSize, d.body, maxNumWidth, Math.round(baseNumSize * 0.45));
  const numFont = `800 ${numSize}px ${d.body}`;
  const unitSize = Math.round(baseNumSize * 0.32);
  const unitFont = `700 ${unitSize}px ${d.body}`;
  const numW = measure(ctx, numText, numFont, 2);
  drawText(d, numText, x, baseline, { font: numFont, color: d.fg, align: "left", spacing: 2 });
  drawText(d, "km", x + numW + Math.round(unitSize * 0.28), baseline, {
    font: unitFont,
    color: alphaFg(d, 0.86),
    align: "left",
    spacing: 2,
  });
}

function drawBrandWordmark(
  d: MonthlyDraw,
  cx: number,
  baseline: number,
  size = 30,
  alpha = 0.72,
  align: CanvasTextAlign = "center",
): void {
  drawText(d, STICKER_BRAND, cx, baseline, {
    font: `800 ${size}px ${d.body}`,
    color: alphaFg(d, alpha),
    align,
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

/** 월간 공통 지표 4칸 — RUNS · TIME · AVG PACE(있을 때) · PERIOD */
function monthlyStatPairs(s: MonthlyShareSummary): Array<{ label: string; value: string }> {
  const pairs: Array<{ label: string; value: string }> = [
    { label: "RUNS", value: String(s.runCount) },
    { label: "TIME", value: s.hasDuration ? s.durationText : "-" },
  ];
  if (s.paceText) pairs.push({ label: "AVG PACE", value: s.paceText });
  pairs.push({ label: "PERIOD", value: s.periodText });
  return pairs;
}

/* ── 템플릿 1: Month Stack ─────────────────────────────────── */

function drawMonthStack(d: MonthlyDraw): void {
  const cx = d.W / 2;
  drawEmblemAt(d, cx, 356, 118, d.pal.emblem);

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

  drawStatColumns(d, monthlyStatPairs(d.s), [1106, 1304], 58);

  drawBrandWordmark(d, cx, 1742, 30, 0.7);
}

/* ── 템플릿 2: Big Number ──────────────────────────────────── */

function drawBigNumber(d: MonthlyDraw): void {
  const { ctx } = d;
  const pad = 96;
  const maxW = d.W - pad * 2;

  // 상단 바 — 좌: ∞ 심볼 + CREWONE
  const topY = 250;
  const emblemW = 56;
  drawEmblemAt(d, pad + emblemW / 2, topY - 2, emblemW, d.pal.emblem);
  drawText(d, STICKER_BRAND, pad + emblemW + 20, topY + 8, {
    font: `800 28px ${d.body}`,
    color: alphaFg(d, 0.9),
    align: "left",
    spacing: 8,
  });

  // 월 라벨 — 작게 왼쪽 정렬
  drawText(d, d.s.monthLabel, pad, 520, {
    font: `600 42px ${d.body}`,
    color: alphaFg(d, 0.78),
    align: "left",
    spacing: 12,
  });

  // 에디토리얼 초대형 거리 숫자 + km
  const numText = d.s.totalKmText;
  const numSize = fitSize(ctx, numText, 800, 520, d.body, maxW - 120, 180);
  const numFont = `800 ${numSize}px ${d.body}`;
  const numW = measure(ctx, numText, numFont, 2);
  const unitSize = Math.round(numSize * 0.2);
  const unitFont = `700 ${unitSize}px ${d.body}`;
  const baseline = 1060;
  drawText(d, numText, pad, baseline, { font: numFont, color: d.fg, align: "left", spacing: 2 });
  drawText(d, "km", pad + numW + Math.round(unitSize * 0.22), baseline, {
    font: unitFont,
    color: alphaFg(d, 0.82),
    align: "left",
    spacing: 2,
  });

  // 강조선 — 포인트 컬러 그라디언트
  drawGradientBar(d, pad, 1126, 280, 14);

  // 하단 한 줄 요약 — 32 RUNS · 24h 35m · 4'53"/km
  const summary = monthlySummaryLine(d.s);
  const sumSize = fitSize(ctx, summary, 600, 46, d.body, maxW, 24);
  drawText(d, summary, pad, 1680, {
    font: `600 ${sumSize}px ${d.body}`,
    color: alphaFg(d, 0.94),
    align: "left",
    spacing: 3,
  });

  // 하단 브랜드
  drawBrandWordmark(d, d.W - pad, 1792, 24, 0.55, "right");
}

/* ── 템플릿 3: Arc Ring ────────────────────────────────────── */

function drawArcRing(d: MonthlyDraw): void {
  const { ctx } = d;
  const cx = d.W / 2;
  const ringCy = 840;
  const radius = 330;
  const stroke = 42;

  // 상단 — ∞ 심볼 + CREWONE
  drawEmblemAt(d, cx, 250, 82, d.pal.emblem);
  drawBrandWordmark(d, cx, 360, 28, 0.68);

  // 원형 트랙 (은은한 베이스 링)
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, ringCy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = alphaFg(d, 0.14);
  ctx.lineWidth = stroke;
  ctx.stroke();
  ctx.restore();

  // 포인트 컬러 그라디언트 링 — 위(−90°)에서 시작해 한 바퀴, 둥근 캡 + 은은한 글로우
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, ringCy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 - 0.001, false);
  ctx.lineCap = "round";
  ctx.lineWidth = stroke;
  ctx.strokeStyle = accentGradient(d, cx - radius, ringCy - radius, cx + radius, ringCy + radius);
  ctx.shadowColor = d.pal.glow;
  ctx.shadowBlur = 36;
  ctx.stroke();
  ctx.restore();

  // 얇은 안쪽 헤어라인 링
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, ringCy, radius - stroke - 22, 0, Math.PI * 2);
  ctx.strokeStyle = alphaFg(d, 0.12);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // 링 중앙 — DECEMBER 2026 / 302 / km
  const labelSize = fitSize(ctx, d.s.monthLabel, 600, 42, d.body, 440, 24);
  drawText(d, d.s.monthLabel, cx, 764, {
    font: `600 ${labelSize}px ${d.body}`,
    color: alphaFg(d, 0.86),
    spacing: 10,
  });
  const numText = d.s.totalKmText;
  const numSize = fitSize(ctx, numText, 800, 224, d.body, 470, 110);
  drawText(d, numText, cx, 946, { font: `800 ${numSize}px ${d.body}`, color: d.fg, spacing: 2 });
  drawText(d, "km", cx, 1008, {
    font: `700 44px ${d.body}`,
    color: alphaFg(d, 0.84),
    spacing: 4,
  });

  // 좌우 RUNS / TIME
  const pad = 96;
  const colW = (d.W - pad * 2) / 2 - 28;
  const statRows = [
    { label: "RUNS", value: String(d.s.runCount), x: pad, align: "left" as CanvasTextAlign },
    { label: "TIME", value: d.s.hasDuration ? d.s.durationText : "-", x: d.W - pad, align: "right" as CanvasTextAlign },
  ];
  for (const row of statRows) {
    drawText(d, row.label, row.x, 1322, {
      font: `600 24px ${d.body}`,
      color: alphaFg(d, 0.68),
      align: row.align,
      spacing: 6,
    });
    const size = fitSize(ctx, row.value, 700, 60, d.body, colW, 34);
    drawText(d, row.value, row.x, 1388, { font: `700 ${size}px ${d.body}`, align: row.align });
  }

  // 구분 헤어라인
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pad, 1448);
  ctx.lineTo(d.W - pad, 1448);
  ctx.strokeStyle = alphaFg(d, 0.16);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // 하단 — AVG PACE · PERIOD
  drawText(d, "AVG PACE", cx, 1522, {
    font: `600 24px ${d.body}`,
    color: alphaFg(d, 0.68),
    spacing: 8,
  });
  const paceVal = d.s.paceText ?? "-";
  const paceSize = fitSize(ctx, paceVal, 700, 50, d.body, 600, 28);
  drawText(d, paceVal, cx, 1584, { font: `700 ${paceSize}px ${d.body}`, spacing: 1 });

  drawText(d, "PERIOD", cx, 1668, {
    font: `600 24px ${d.body}`,
    color: alphaFg(d, 0.68),
    spacing: 8,
  });
  const periodSize = fitSize(ctx, d.s.periodText, 600, 42, d.body, 700, 24);
  drawText(d, d.s.periodText, cx, 1726, {
    font: `600 ${periodSize}px ${d.body}`,
    color: alphaFg(d, 0.94),
    spacing: 2,
  });

  drawBrandWordmark(d, cx, 1830, 24, 0.5);
}

/* ── 템플릿 4: Story Bar ───────────────────────────────────── */

function drawStoryBar(d: MonthlyDraw): void {
  const { ctx } = d;
  const pad = 96;
  const contentX = 150;

  // 슬림 좌측 정렬 세로 컬럼 — 왼쪽 포인트 컬러 수직 바
  const rows: string[] = [`${d.s.runCount} RUNS`];
  if (d.s.hasDuration) rows.push(d.s.durationText);
  if (d.s.paceText) rows.push(d.s.paceText);
  const rowStart = 1110;
  const rowStep = 116;
  const rowsEnd = rowStart + (rows.length - 1) * rowStep + 46;
  const barTop = 478;
  const barBottom = Math.max(rowsEnd + 40, 1410);

  ctx.save();
  roundRectPath(ctx, pad, barTop, 10, barBottom - barTop, 5);
  ctx.fillStyle = accentGradient(d, 0, barTop, 0, barBottom);
  ctx.fill();
  ctx.restore();

  // ∞ 심볼
  drawEmblemAt(d, contentX + 36, 528, 72, d.pal.emblem);

  // 2026.12
  drawText(d, d.s.shortLabel, contentX, 668, {
    font: `600 44px ${d.body}`,
    color: alphaFg(d, 0.82),
    align: "left",
    spacing: 10,
  });

  // 302 km
  drawLeftHeroDistance(d, contentX, 900, 224, 680);

  // 짧은 강조선
  drawGradientBar(d, contentX, 950, 168, 10);

  // 32 RUNS / 24h 35m / 4'53" /km — 세로로 쌓는 슬림 스택
  rows.forEach((text, i) => {
    const size = fitSize(ctx, text, 700, 64, d.body, 760, 34);
    drawText(d, text, contentX, rowStart + i * rowStep, {
      font: `700 ${size}px ${d.body}`,
      color: alphaFg(d, i === 0 ? 0.96 : 0.86),
      align: "left",
      spacing: 2,
    });
  });

  // 하단 브랜드 — 왼쪽 정렬
  drawBrandWordmark(d, contentX, 1778, 26, 0.56, "left");
}

/* ── 메인 렌더 ─────────────────────────────────────────────── */

function paintMonthlyShare(ctx: Ctx, options: MonthlyShareRenderOptions): void {
  const theme = stickerThemeById(options.theme);
  const accent = stickerAccentById(options.accent ?? STICKER_DEFAULT_ACCENT);
  const d: MonthlyDraw = {
    ctx,
    W: STICKER_WIDTH,
    H: STICKER_HEIGHT,
    s: options.summary,
    body: getStickerBodyFont(ctx),
    fg: theme.color,
    shadow: theme.shadow,
    theme: options.theme,
    accent,
    pal: stickerAccentForTheme(accent, options.theme),
  };
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  switch (options.template) {
    case "bigNumber":
      drawBigNumber(d);
      break;
    case "arcRing":
      drawArcRing(d);
      break;
    case "storyBar":
      drawStoryBar(d);
      break;
    case "monthStack":
    default:
      drawMonthStack(d);
      break;
  }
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
