/**
 * 「사진에 붙이기」 오버레이 스티커 — 순수 계산 단위 테스트 (Canvas 없이)
 *   실행: node --test scripts/run-sticker-overlay.test.mjs   (booster-crew 폴더에서)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  OVERLAY_DEFAULT_FRAME_RATIO,
  OVERLAY_FRAME_RATIOS,
  OVERLAY_MAX_LONG_SIDE,
  OVERLAY_PHOTO_LOAD_MAX_SIDE,
  OVERLAY_PLACEMENT_CENTER,
  OVERLAY_SCALE_DEFAULT,
  OVERLAY_SCALE_MAX,
  OVERLAY_SCALE_MIN,
  OVERLAY_SCRIM_HEIGHT_PCT,
  OVERLAY_SCRIM_STOPS,
  OVERLAY_SCRIM_TOP_RATIO,
  OVERLAY_STICKER_ASPECT,
  clampOverlayCenter,
  clampOverlayScale,
  computeOverlayCrop,
  computeOverlayOutput,
  computeOverlayStickerBox,
  fitOverlayStage,
  fitPhotoLoadSize,
  overlayFileName,
  overlayFrameRatioById,
  overlayPhotoAspect,
  overlayScrimColor,
  overlayScrimCss,
} from "../lib/run-sticker-overlay.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const modalSrc = readFileSync(path.join(ROOT, "components/run-sticker-modal.tsx"), "utf8");
const canvasSrc = readFileSync(path.join(ROOT, "components/run-sticker-canvas.ts"), "utf8");

/* ── 프레임 비율 ─────────────────────────────────────────── */

test("프레임 비율 3종 — 원본(기본) / 4:5 / 9:16", () => {
  assert.deepEqual(
    OVERLAY_FRAME_RATIOS.map((r) => r.id),
    ["original", "4:5", "9:16"],
  );
  assert.deepEqual(
    OVERLAY_FRAME_RATIOS.map((r) => r.label),
    ["원본", "4:5", "9:16"],
  );
  assert.equal(OVERLAY_DEFAULT_FRAME_RATIO, "original");
  assert.equal(overlayFrameRatioById("original").ratio, null);
  assert.equal(overlayFrameRatioById("4:5").ratio, 4 / 5);
  assert.equal(overlayFrameRatioById("9:16").ratio, 9 / 16);
  assert.equal(overlayFrameRatioById("nope").id, "original");
});

test("overlayPhotoAspect — 원본은 사진 비율, 고정 비율은 프레임 비율", () => {
  assert.equal(overlayPhotoAspect(4000, 3000, "original"), 4000 / 3000);
  assert.equal(overlayPhotoAspect(4000, 3000, "4:5"), 4 / 5);
  assert.equal(overlayPhotoAspect(4000, 3000, "9:16"), 9 / 16);
  assert.equal(overlayPhotoAspect(0, 0, "original"), 4 / 5);
});

/* ── 중앙 크롭( object-cover ) ─────────────────────────────── */

test("computeOverlayCrop — 원본 비율은 사진 전체", () => {
  assert.deepEqual(computeOverlayCrop(4000, 3000, "original"), { sx: 0, sy: 0, sw: 4000, sh: 3000 });
});

test("computeOverlayCrop — 가로 사진(4000×3000)을 4:5 / 9:16 로 중앙 크롭", () => {
  const c45 = computeOverlayCrop(4000, 3000, "4:5");
  assert.equal(c45.sh, 3000);
  assert.equal(c45.sw, 2400);
  assert.equal(c45.sy, 0);
  assert.equal(c45.sx, 800);
  assert.ok(Math.abs(c45.sx + c45.sw / 2 - 2000) <= 0.5, "중앙 유지");

  const c916 = computeOverlayCrop(4000, 3000, "9:16");
  assert.equal(c916.sh, 3000);
  assert.equal(c916.sw, 1688); // 3000 * 9/16 = 1687.5 → 반올림
  assert.equal(c916.sy, 0);
  assert.ok(Math.abs(c916.sx + c916.sw / 2 - 2000) <= 1, "중앙 유지");
  assert.ok(Math.abs(c916.sw / c916.sh - 9 / 16) < 0.001, "9:16 비율 유지");
});

test("computeOverlayCrop — 세로 사진(3000×4000)을 4:5 로 크롭하면 위아래를 자른다", () => {
  const c = computeOverlayCrop(3000, 4000, "4:5");
  assert.equal(c.sw, 3000);
  assert.equal(c.sh, 3750);
  assert.equal(c.sx, 0);
  assert.equal(c.sy, 125);
  assert.ok(Math.abs(c.sw / c.sh - 4 / 5) < 0.001);
});

test("computeOverlayCrop — 비정상 입력은 0 크롭", () => {
  assert.deepEqual(computeOverlayCrop(0, 1000, "4:5"), { sx: 0, sy: 0, sw: 0, sh: 0 });
});

/* ── 출력 해상도 (긴 변 ≤ 1920 · 업스케일 없음) ─────────────── */

test("computeOverlayOutput — 긴 변을 1920px 로 맞춘다 (원본 → 1920×1440)", () => {
  assert.ok(OVERLAY_MAX_LONG_SIDE >= 1600 && OVERLAY_MAX_LONG_SIDE <= 2048);
  const out = computeOverlayOutput(4000, 3000, "original");
  assert.equal(out.outW, 1920);
  assert.equal(out.outH, 1440);
  assert.equal(Math.max(out.outW, out.outH), OVERLAY_MAX_LONG_SIDE);
});

test("computeOverlayOutput — 4:5 → 1536×1920 · 9:16 → 1080×1920 (프레임 비율 일치)", () => {
  const o45 = computeOverlayOutput(4000, 3000, "4:5");
  assert.deepEqual({ w: o45.outW, h: o45.outH }, { w: 1536, h: 1920 });
  const o916 = computeOverlayOutput(4000, 3000, "9:16");
  assert.deepEqual({ w: o916.outW, h: o916.outH }, { w: 1080, h: 1920 });
  assert.ok(Math.abs(o45.outW / o45.outH - 4 / 5) < 0.002);
  assert.ok(Math.abs(o916.outW / o916.outH - 9 / 16) < 0.002);
});

test("computeOverlayOutput — 작은 사진은 확대하지 않는다 (800×600 그대로)", () => {
  const out = computeOverlayOutput(800, 600, "original");
  assert.equal(out.outW, 800);
  assert.equal(out.outH, 600);
});

test("computeOverlayOutput — maxLong 인자로 상한을 바꿀 수 있다", () => {
  const out = computeOverlayOutput(4000, 3000, "original", 1000);
  assert.equal(out.outW, 1000);
  assert.equal(out.outH, 750);
});

test("fitPhotoLoadSize — 2560 초과만 축소 (4000×3000 → 2560×1920), 이하는 null", () => {
  assert.equal(OVERLAY_PHOTO_LOAD_MAX_SIDE, 2560);
  assert.deepEqual(fitPhotoLoadSize(4000, 3000), { width: 2560, height: 1920 });
  assert.deepEqual(fitPhotoLoadSize(3000, 4000), { width: 1920, height: 2560 });
  assert.equal(fitPhotoLoadSize(2560, 1920), null);
  assert.equal(fitPhotoLoadSize(1000, 800), null);
  assert.equal(fitPhotoLoadSize(0, 0), null);
  // 3000×2250 를 2560 폭으로 줄인 뒤 4:5 / 9:16 중앙 크롭 → 긴 변 1920 상한이 온전히 나온다
  const loaded = fitPhotoLoadSize(3000, 2250);
  assert.deepEqual(computeOverlayOutput(loaded.width, loaded.height, "4:5", OVERLAY_MAX_LONG_SIDE).outW, 1536);
  assert.deepEqual(computeOverlayOutput(loaded.width, loaded.height, "9:16", OVERLAY_MAX_LONG_SIDE).outH, 1920);
});

/* ── 크기 · 위치 ─────────────────────────────────────────── */

test("크기 배율 — 50%~180% 로 제한, 기본 100%, NaN 은 기본값", () => {
  assert.equal(OVERLAY_SCALE_MIN, 0.5);
  assert.equal(OVERLAY_SCALE_MAX, 1.8);
  assert.equal(OVERLAY_SCALE_DEFAULT, 1);
  assert.equal(clampOverlayScale(0.1), 0.5);
  assert.equal(clampOverlayScale(5), 1.8);
  assert.equal(clampOverlayScale(1.3), 1.3);
  assert.equal(clampOverlayScale(Number.NaN), 1);
});

test("중심 좌표 — 프레임 안(0~1)으로 제한, NaN 은 가운데", () => {
  assert.deepEqual(OVERLAY_PLACEMENT_CENTER, { x: 0.5, y: 0.5 });
  assert.equal(clampOverlayCenter(-0.4), 0);
  assert.equal(clampOverlayCenter(1.4), 1);
  assert.equal(clampOverlayCenter(0.25), 0.25);
  assert.equal(clampOverlayCenter(Number.NaN), 0.5);
});

test("computeOverlayStickerBox — 100% = 사진 폭, 9:16 비율 유지, 중심 = 정규화 좌표", () => {
  const box = computeOverlayStickerBox(1080, 1920, { x: 0.5, y: 0.5 }, 1);
  assert.equal(box.cx, 540);
  assert.equal(box.cy, 960);
  assert.equal(box.w, 1080);
  assert.equal(box.h, 1920);
  assert.equal(OVERLAY_STICKER_ASPECT, 9 / 16);

  const half = computeOverlayStickerBox(1080, 1920, { x: 0.25, y: 0.8 }, 0.5);
  assert.equal(half.cx, 270);
  assert.equal(half.cy, 1536);
  assert.equal(half.w, 540);
  assert.equal(half.h, 960);

  const big = computeOverlayStickerBox(1536, 1920, { x: 1, y: 0 }, 1.8);
  assert.equal(big.cx, 1536);
  assert.equal(big.cy, 0);
  assert.ok(Math.abs(big.w / big.h - 9 / 16) < 1e-9);

  // 범위 밖 입력도 안전하게 고정
  const clamp = computeOverlayStickerBox(1080, 1920, { x: -3, y: 9 }, 99);
  assert.equal(clamp.cx, 0);
  assert.equal(clamp.cy, 1920);
  assert.equal(clamp.w, 1080 * 1.8);
});

/* ── 하단 스크림 ─────────────────────────────────────────── */

test("스크림 — 위는 투명, 아래로 갈수록 진해지고, 미리보기 CSS 와 Canvas 가 같은 스톱", () => {
  assert.equal(OVERLAY_SCRIM_STOPS[0].alpha, 0);
  assert.equal(OVERLAY_SCRIM_STOPS[OVERLAY_SCRIM_STOPS.length - 1].alpha, 0.86);
  for (let i = 1; i < OVERLAY_SCRIM_STOPS.length; i += 1) {
    assert.ok(OVERLAY_SCRIM_STOPS[i].t > OVERLAY_SCRIM_STOPS[i - 1].t);
    assert.ok(OVERLAY_SCRIM_STOPS[i].alpha > OVERLAY_SCRIM_STOPS[i - 1].alpha);
  }
  assert.equal(OVERLAY_SCRIM_TOP_RATIO, 0.42);
  assert.equal(OVERLAY_SCRIM_HEIGHT_PCT, 58);
  assert.equal(overlayScrimColor(0.34), "rgba(2, 6, 23, 0.34)");

  const css = overlayScrimCss();
  assert.ok(css.startsWith("linear-gradient(to top, "));
  // 미리보기 요소는 밴드(58%) 자체 → 아래(스톱 1.0)=0% · 스톱 0.8=20% · 스톱 0.45=55% · 위(스톱 0)=100%
  assert.ok(css.includes("rgba(2, 6, 23, 0.86) 0.0%"), css);
  assert.ok(css.includes("rgba(2, 6, 23, 0.66) 20.0%"), css);
  assert.ok(css.includes("rgba(2, 6, 23, 0.34) 55.0%"), css);
  assert.ok(css.includes("rgba(2, 6, 23, 0) 100.0%"), css);
});

/* ── 미리보기 무대 크기 ──────────────────────────────────── */

test("fitOverlayStage — 박스 안에 비율 유지한 최대 크기", () => {
  // 4:5 — 너비가 먼저 묶임 (338 / 0.8 = 422.5 ≤ 439)
  const p45 = fitOverlayStage(338, 439, 4 / 5);
  assert.equal(p45.w, 338);
  assert.ok(Math.abs(p45.h - 422.5) < 0.2);
  // 9:16 — 높이가 먼저 묶임 (439 * 9/16 = 246.9)
  const p916 = fitOverlayStage(338, 439, 9 / 16);
  assert.ok(Math.abs(p916.h - 439) < 0.2);
  assert.ok(Math.abs(p916.w - 246.9) < 0.3);
  // 가로 사진 4:3 — 너비가 묶이고 높이가 낮음
  const land = fitOverlayStage(338, 439, 4 / 3);
  assert.equal(land.w, 338);
  assert.ok(Math.abs(land.h - 253.5) < 0.2);
  // 아직 측정 전(0)에는 0
  assert.deepEqual(fitOverlayStage(0, 0, 0.8), { w: 0, h: 0 });
});

/* ── 파일 이름 ───────────────────────────────────────────── */

test("overlayFileName — crewone-run-overlay-YYYY-MM-DD.png", () => {
  assert.equal(overlayFileName("2026-12-25"), "crewone-run-overlay-2026-12-25.png");
  assert.equal(overlayFileName("2026-12-25T10:00:00"), "crewone-run-overlay-2026-12-25.png");
  assert.equal(overlayFileName(null), "crewone-run-overlay.png");
  assert.equal(overlayFileName("2026-13-01"), "crewone-run-overlay.png");
});

/* ── 소스 회귀 가드 (기존 모드 100% 유지 + 신규 요구사항) ─────── */

test("모달 소스 — 기존 투명 스티커 3종 액션은 그대로 유지된다", () => {
  for (const id of ["sticker-download", "sticker-copy", "sticker-share", "sticker-carousel", "sticker-dots"]) {
    assert.ok(modalSrc.includes(`data-testid="${id}"`), id);
  }
});

test("모달 소스 — 2탭 · 사진 첨부 · 드래그/핀치 · 크기 슬라이더 · 음영 · 초기화 · 저장/공유", () => {
  for (const id of [
    "sticker-mode-tabs",
    "sticker-mode-sticker",
    "sticker-mode-overlay",
    "overlay-photo-input",
    "overlay-stage",
    "overlay-sticker",
    "overlay-scrim",
    "overlay-scrim-toggle",
    "overlay-scale",
    "overlay-reset",
    "overlay-download",
    "overlay-share",
    "overlay-ratio-original",
  ]) {
    // ratio 칩은 템플릿 리터럴로 그려진다
    if (id === "overlay-ratio-original") {
      assert.ok(modalSrc.includes("data-testid={`overlay-ratio-${r.id}`}"), id);
    } else {
      assert.ok(modalSrc.includes(`data-testid="${id}"`), id);
    }
  }
  assert.ok(modalSrc.includes('accept="image/*"'), "파일 입력 accept");
  assert.ok(modalSrc.includes("onPointerDown={onStagePointerDown}"), "포인터 드래그");
  assert.ok(modalSrc.includes("onPointerMove={onStagePointerMove}"));
  assert.ok(modalSrc.includes("onPointerUp={onStagePointerEnd}"));
  assert.ok(modalSrc.includes("pinchRef"), "핀치 크기 조절");
  assert.ok(modalSrc.includes("touch-none"), "모바일 터치 스크롤 차단(touch-action: none)");
  assert.ok(modalSrc.includes("navigator.share"), "모바일 파일 공유");
  assert.ok(modalSrc.includes("navigator.canShare"), "공유 지원 확인");
  assert.ok(modalSrc.includes("renderRunStickerPhotoComposite"), "고화질 합성 저장");
  assert.ok(modalSrc.includes('accept="image/*"') && !/fetch\(|\/api\/upload|supabase/i.test(modalSrc.slice(modalSrc.indexOf("loadOverlayPhoto"), modalSrc.indexOf("type StickerMode"))), "사진은 서버에 올리지 않는다(클라이언트 Canvas 전용)");
});

test("캔버스 소스 — 사진 합성은 스티커를 벡터 좌표계 변환으로 다시 그린다(업스케일 없음)", () => {
  assert.ok(canvasSrc.includes("export function renderRunStickerPhotoComposite"));
  assert.ok(canvasSrc.includes("export function drawOverlayScrim"));
  assert.ok(canvasSrc.includes("ctx.scale(box.w / STICKER_WIDTH, box.h / STICKER_HEIGHT)"));
  assert.ok(canvasSrc.includes("paintRunSticker(ctx, options.sticker)"));
  // 기존 투명 렌더러는 그대로 1080×1920 + clearRect
  assert.ok(canvasSrc.includes("export function renderRunSticker"));
  assert.ok(canvasSrc.includes("ctx.clearRect(0, 0, W, H)"));
});
