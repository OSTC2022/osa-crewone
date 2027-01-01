/**
 * lib/race-certificate-photo.ts — 완주 기록증 「사진 배경」 순수 계산 단위 테스트 (Canvas 없이)
 *   실행: node --test scripts/race-certificate-photo.test.mjs   (booster-crew 폴더에서)
 *
 *  · 기존 러닝 스티커 「사진에 붙이기」(run-sticker-overlay)와 같은 중앙 크롭 · 핀치 배율 규칙 재사용
 *  · 프레임 비율: 9:16 STORY · STICKER = 9:16 / 4:5 FEED = 4:5 — 어떤 배치·배율에서도 빈 곳(레터박스) 0
 *  · 드래그(판 모델) · 핀치 확대 · 사진 없는 STICKER 는 배경 α=0 유지(소스 회귀 가드)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
function tryFile(base) {
  for (const c of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), base]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const file = tryFile(path.join(ROOT, specifier.slice(2)));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const file = tryFile(path.resolve(parentDir, specifier));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const photo = await import("../lib/race-certificate-photo.ts");
const { CERT_FORMATS } = await import("../lib/race-certificate.ts");

const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const modalSrc = readSrc("components/race-certificate-modal.tsx");
const canvasSrc = readSrc("components/race-certificate-canvas.ts");
const loaderSrc = readSrc("lib/overlay-photo.ts");

const STORY = { frameW: 1080, frameH: 1920, format: "story" };
const FEED = { frameW: 1080, frameH: 1350, format: "feed" };
const STICKER = { frameW: 1080, frameH: 1920, format: "sticker" };
const CENTER = photo.CERT_PHOTO_PLACEMENT_CENTER;

/** 사진이 프레임을 빈틈없이 덮는지 (dx ≤ 0 · dy ≤ 0 · 오른쪽/아래 끝이 프레임 밖까지) */
function assertCovers(frame, frameW, frameH, label) {
  assert.ok(frame.dx <= 1e-6, `${label}: 왼쪽 빈 곳 없음 dx=${frame.dx}`);
  assert.ok(frame.dy <= 1e-6, `${label}: 위 빈 곳 없음 dy=${frame.dy}`);
  assert.ok(frame.dx + frame.dw >= frameW - 1e-6, `${label}: 오른쪽 빈 곳 없음 (${frame.dx + frame.dw} < ${frameW})`);
  assert.ok(frame.dy + frame.dh >= frameH - 1e-6, `${label}: 아래 빈 곳 없음 (${frame.dy + frame.dh} < ${frameH})`);
  assert.ok(Math.abs(frame.slackX - Math.max(0, frame.dw - frameW)) < 1e-9);
  assert.ok(Math.abs(frame.slackY - Math.max(0, frame.dh - frameH)) < 1e-9);
}

/* ── 상수 · 비율 · 배율 ─────────────────────────────────────── */

test("기본값 — 배율 1~3(기본 1) · 가운데(0.5, 0.5) · 범위 밖은 고정", () => {
  assert.equal(photo.CERT_PHOTO_ZOOM_MIN, 1);
  assert.equal(photo.CERT_PHOTO_ZOOM_MAX, 3);
  assert.equal(photo.CERT_PHOTO_ZOOM_DEFAULT, 1);
  assert.deepEqual(photo.CERT_PHOTO_PLACEMENT_CENTER, { x: 0.5, y: 0.5 });

  assert.equal(photo.clampCertPhotoZoom(0.2), 1); // 1 미만은 빈 곳이 생기므로 금지
  assert.equal(photo.clampCertPhotoZoom(5), 3);
  assert.equal(photo.clampCertPhotoZoom(1.75), 1.75);
  assert.equal(photo.clampCertPhotoZoom(Number.NaN), 1);
  assert.equal(photo.clampCertPhotoZoom(Number.POSITIVE_INFINITY), 1);
});

test("기록증 포맷 → 사진 프레임 비율 (STORY·STICKER 9:16 · FEED 4:5)", () => {
  assert.equal(photo.certPhotoFrameRatio("story"), "9:16");
  assert.equal(photo.certPhotoFrameRatio("sticker"), "9:16");
  assert.equal(photo.certPhotoFrameRatio("feed"), "4:5");
  assert.equal(photo.certPhotoFrameRatio("unknown"), "9:16");
  // 기록증 포맷 3종 모두 실제 캔버스 비율이 위 규칙과 같아야 한다
  for (const f of CERT_FORMATS) {
    const ratio = photo.certPhotoFrameRatio(f.id);
    const actual = f.width / f.height;
    const expected = ratio === "4:5" ? 4 / 5 : 9 / 16;
    assert.ok(Math.abs(actual - expected) < 1e-9, `${f.id} ${f.width}×${f.height} ↔ ${ratio}`);
  }
});

/* ── 사진이 놓이는 사각형 ───────────────────────────────────── */

test("세로 3:4 사진(900×1200) — 9:16 프레임: 가운데 크롭 · zoom 1 이면 가로만 움직인다", () => {
  const f = photo.computeCertPhotoFrame({ ...STICKER, srcW: 900, srcH: 1200, zoom: 1, placement: CENTER });
  // 덮는 배율 = 1080 / (1200 × 9/16 = 675) = 1.6 → 1440 × 1920
  assert.ok(Math.abs(f.dw - 1440) < 1e-6, `dw=${f.dw}`);
  assert.ok(Math.abs(f.dh - 1920) < 1e-6, `dh=${f.dh}`);
  assert.ok(Math.abs(f.slackX - 360) < 1e-6);
  assert.ok(Math.abs(f.slackY) < 1e-6);
  assert.ok(Math.abs(f.dx + 180) < 1e-6, `가운데 dx=${f.dx}`);
  assert.ok(Math.abs(f.dy) < 1e-6);
  assertCovers(f, 1080, 1920, "sticker/3:4/zoom1/center");

  // 왼쪽 끝 → dx 0 · 오른쪽 끝 → dx −360 · 세로 위치는 움직일 여유가 없어 그대로
  const left = photo.computeCertPhotoFrame({ ...STICKER, srcW: 900, srcH: 1200, zoom: 1, placement: { x: 0, y: 0.9 } });
  assert.ok(Math.abs(left.dx) < 1e-6);
  assert.ok(Math.abs(left.dy) < 1e-6);
  const right = photo.computeCertPhotoFrame({ ...STICKER, srcW: 900, srcH: 1200, zoom: 1, placement: { x: 1, y: 0.1 } });
  assert.ok(Math.abs(right.dx + 360) < 1e-6);
  // 범위 밖 입력도 0~1 로 고정
  const over = photo.computeCertPhotoFrame({ ...STICKER, srcW: 900, srcH: 1200, zoom: 1, placement: { x: 9, y: -4 } });
  assert.ok(Math.abs(over.dx + 360) < 1e-6);
});

test("zoom 2배 — 사진이 2배 커지고 세로로도 움직인다 · STORY 와 STICKER 는 같은 9:16", () => {
  const f = photo.computeCertPhotoFrame({ ...STORY, srcW: 900, srcH: 1200, zoom: 2, placement: CENTER });
  assert.ok(Math.abs(f.dw - 2880) < 1e-6);
  assert.ok(Math.abs(f.dh - 3840) < 1e-6);
  assert.ok(Math.abs(f.slackX - 1800) < 1e-6);
  assert.ok(Math.abs(f.slackY - 1920) < 1e-6);
  assert.ok(Math.abs(f.dx + 900) < 1e-6);
  assert.ok(Math.abs(f.dy + 960) < 1e-6);
  assertCovers(f, 1080, 1920, "story/zoom2/center");

  const same = photo.computeCertPhotoFrame({ ...STICKER, srcW: 900, srcH: 1200, zoom: 2, placement: CENTER });
  assert.deepEqual(same, f);
});

test("4:5 FEED — 900×1200(3:4) 사진은 가로가 꽉 차고 세로만 남는다 (1080×1350)", () => {
  const f = photo.computeCertPhotoFrame({ ...FEED, srcW: 900, srcH: 1200, zoom: 1, placement: CENTER });
  assert.ok(Math.abs(f.dw - 1080) < 1e-6, `dw=${f.dw}`);
  assert.ok(Math.abs(f.dh - 1440) < 1e-6, `dh=${f.dh}`);
  assert.ok(Math.abs(f.slackX) < 1e-6);
  assert.ok(Math.abs(f.slackY - 90) < 1e-6);
  assert.ok(Math.abs(f.dy + 45) < 1e-6);
  assertCovers(f, 1080, 1350, "feed/3:4/zoom1");

  const bottom = photo.computeCertPhotoFrame({ ...FEED, srcW: 900, srcH: 1200, zoom: 1, placement: { x: 0.2, y: 1 } });
  assert.ok(Math.abs(bottom.dy + 90) < 1e-6);
  assert.ok(Math.abs(bottom.dx) < 1e-6);
  assertCovers(bottom, 1080, 1350, "feed/bottom");
});

test("비율이 다른 사진들도 어떤 배치·배율에서도 빈 곳이 생기지 않는다 (반올림 오차 포함)", () => {
  const photos = [
    [3000, 4000], // 3:4 세로 (12MP)
    [4032, 3024], // 4:3 가로
    [4000, 3000], // 4:3 가로
    [1080, 1920], // 9:16 그대로
    [1080, 1350], // 4:5 그대로
    [1000, 1000], // 정사각형
    [5000, 4000], // 초고화질 가로
    [600, 1800], // 아주 긴 세로
  ];
  const placements = [
    { x: 0, y: 0 },
    { x: 0.5, y: 0.5 },
    { x: 1, y: 1 },
    { x: 0.25, y: 0.8 },
  ];
  for (const [srcW, srcH] of photos) {
    for (const fmt of [STORY, FEED, STICKER]) {
      for (const zoom of [1, 1.37, 2, 3]) {
        for (const placement of placements) {
          const f = photo.computeCertPhotoFrame({ ...fmt, srcW, srcH, zoom, placement });
          const label = `${fmt.format} ${srcW}×${srcH} zoom ${zoom} @${placement.x},${placement.y}`;
          assertCovers(f, fmt.frameW, fmt.frameH, label);
          // 사진 비율은 그대로 유지된다
          assert.ok(Math.abs(f.dw / f.dh - srcW / srcH) < 1e-9, `${label}: 사진 비율 유지`);
        }
      }
    }
  }
});

test("잘못된 입력 — 크기 0 · NaN 이면 그리지 않는다(0 사각형)", () => {
  const zero = photo.computeCertPhotoFrame({ ...STORY, srcW: 0, srcH: 1000, zoom: 1, placement: CENTER });
  assert.equal(zero.dw, 0);
  assert.equal(zero.dh, 0);
  const noFrame = photo.computeCertPhotoFrame({ frameW: 0, frameH: 0, format: "story", srcW: 900, srcH: 1200, zoom: 1, placement: CENTER });
  assert.equal(noFrame.dw, 0);
  // NaN 위치는 가운데(0.5)로 본다
  const nan = photo.computeCertPhotoFrame({ ...STICKER, srcW: 900, srcH: 1200, zoom: 1, placement: { x: Number.NaN, y: Number.NaN } });
  const center = photo.computeCertPhotoFrame({ ...STICKER, srcW: 900, srcH: 1200, zoom: 1, placement: CENTER });
  assert.deepEqual(nan, center);
});

/* ── 드래그(판 모델) ─────────────────────────────────────────── */

test("panCertPhoto — 손가락을 민 만큼 사진이 그대로 따라 움직인다 (프레임 px 1:1)", () => {
  const base = { ...STICKER, srcW: 900, srcH: 1200, zoom: 1 };
  // 가로 여유 360px — 오른쪽으로 180px 밀면 사진 왼쪽 끝이 +180 (placement.x 0.5 → 0)
  const moved = photo.panCertPhoto({ ...base, placement: CENTER, deltaX: 180, deltaY: 0 });
  assert.ok(Math.abs(moved.x) < 1e-9, `x=${moved.x}`);
  assert.equal(moved.y, 0.5);
  const f = photo.computeCertPhotoFrame({ ...base, zoom: 1, placement: moved });
  assert.ok(Math.abs(f.dx) < 1e-6, "민 만큼 왼쪽 끝이 0 에 붙는다");

  // 반대(-90px)면 x = 0.5 + 0.25 = 0.75
  const back = photo.panCertPhoto({ ...base, placement: CENTER, deltaX: -90, deltaY: 0 });
  assert.ok(Math.abs(back.x - 0.75) < 1e-9);

  // 범위 밖으로 밀어도 0~1 고정 (빈 곳이 생기지 않는다)
  assert.equal(photo.panCertPhoto({ ...base, placement: CENTER, deltaX: 9999, deltaY: 0 }).x, 0);
  assert.equal(photo.panCertPhoto({ ...base, placement: CENTER, deltaX: -9999, deltaY: 0 }).x, 1);

  // 세로는 zoom 1 에서 여유가 없어 그대로
  assert.equal(photo.panCertPhoto({ ...base, placement: CENTER, deltaX: 0, deltaY: 300 }).y, 0.5);

  // zoom 2 — 세로 여유 1920px: 아래로 480px 밀면 y = 0.5 − 0.25 = 0.25
  const zoomed = photo.panCertPhoto({ ...base, zoom: 2, placement: CENTER, deltaX: 0, deltaY: 480 });
  assert.equal(zoomed.y, 0.25);
  assert.equal(zoomed.x, 0.5);
  assert.equal(photo.panCertPhoto({ ...base, zoom: 2, placement: CENTER, deltaY: Number.NaN }).y, 0.5);
});

/* ── 핀치 확대 ──────────────────────────────────────────────── */

test("pinchCertPhotoZoom — 손가락 거리 비율만큼 배율 · 1~3배 고정 · 잘못된 값은 그대로", () => {
  assert.equal(photo.pinchCertPhotoZoom(1, 100, 150), 1.5);
  assert.equal(photo.pinchCertPhotoZoom(1.5, 200, 100), 1);
  assert.equal(photo.pinchCertPhotoZoom(1, 100, 25), 1); // 1 미만 금지
  assert.equal(photo.pinchCertPhotoZoom(1, 100, 900), 3); // 3 초과 금지
  assert.equal(photo.pinchCertPhotoZoom(1.7, 0, 100), 1.7); // d0=0 무시
  assert.equal(photo.pinchCertPhotoZoom(2, 100, 0), 2); // d=0 은 잘못된 값 → 그대로
  assert.equal(photo.pinchCertPhotoZoom(Number.NaN, 100, 200), 1);
});

/* ── 스크림 ─────────────────────────────────────────────────── */

test("위 스크림 — 맨 위가 가장 진하고 아래로 갈수록 투명해진다 · 잉크가 검정이면 밝은 그늘", () => {
  assert.ok(photo.CERT_PHOTO_TOP_SCRIM_RATIO > 0 && photo.CERT_PHOTO_TOP_SCRIM_RATIO < 0.5);
  const stops = photo.CERT_PHOTO_TOP_SCRIM_STOPS;
  assert.ok(stops.length >= 2);
  assert.ok(stops[0].alpha > 0.3, "맨 위 그늘");
  assert.equal(stops[stops.length - 1].alpha, 0, "밴드 끝은 투명");
  for (let i = 1; i < stops.length; i += 1) {
    assert.ok(stops[i].t > stops[i - 1].t);
    assert.ok(stops[i].alpha < stops[i - 1].alpha);
  }
  // 흰 잉크 → 어두운 그늘(스티커 오버레이와 같은 슬레이트 950) · 검정 잉크 → 밝은 그늘
  assert.equal(photo.certPhotoScrimColor(0.5), "rgba(2, 6, 23, 0.5)");
  assert.equal(photo.certPhotoScrimColor(0.5, false), "rgba(2, 6, 23, 0.5)");
  assert.equal(photo.certPhotoScrimColor(0.5, true), "rgba(248, 250, 252, 0.5)");
});

/* ── 소스 회귀 가드 ─────────────────────────────────────────── */

test("캔버스 소스 — 사진은 배경으로 먼저 그리고(스크림) 사진용 잉크로 기록증을 그린다 · 사진 없는 STICKER 는 α=0 유지", () => {
  assert.ok(canvasSrc.includes("computeCertPhotoFrame("), "사진 사각형은 순수 모듈이 계산");
  assert.ok(canvasSrc.includes("ctx.drawImage(photo.image, frame.dx, frame.dy, frame.dw, frame.dh)"), "중앙 크롭·드래그·확대 그대로 그리기");
  assert.ok(canvasSrc.includes("imageSmoothingQuality = \"high\""));
  assert.ok(canvasSrc.includes("drawCertPhotoScrim("), "가독성 스크림");
  assert.ok(canvasSrc.includes("certPhotoScrimColor(") && canvasSrc.includes("r.theme.stickerInk === \"black\""), "잉크에 따른 스크림 색(검정 잉크 → 밝은 그늘)");
  assert.ok(canvasSrc.includes("OVERLAY_SCRIM_STOPS") && canvasSrc.includes("OVERLAY_SCRIM_TOP_RATIO"), "아래 밴드는 기존 스티커 오버레이와 같은 스톱");
  assert.ok(canvasSrc.includes("CERT_PHOTO_TOP_SCRIM_STOPS"), "위 밴드 그늘");
  // 배경 분기: 사진이 있으면 사진(+스크림), 없으면 STORY/FEED 포스터, 사진 없는 STICKER 는 clearRect 그대로
  assert.ok(canvasSrc.includes("if (photo) drawCertificatePhoto(r, photo);"));
  assert.ok(canvasSrc.includes("else if (!fmt.transparent) paintPosterBackground(r, L);"));
  assert.ok(canvasSrc.includes("const inkOverBackdrop = fmt.transparent || photo != null;"));
  const photoIdx = canvasSrc.indexOf("if (photo) drawCertificatePhoto(r, photo);");
  const certIdx = canvasSrc.indexOf("drawCertificate(r, L);", photoIdx);
  assert.ok(photoIdx > 0 && certIdx > photoIdx, "사진 → 기록증 글자 순서");
});

test("모달 소스 — 사진 넣기 · 빼기 · 드래그/핀치 · 크기 슬라이더 · 음영 · 가운데로 · 저장/공유", () => {
  for (const id of [
    "cert-photo-panel",
    "cert-photo-input",
    "cert-photo-pick",
    "cert-photo-remove",
    "cert-photo-scrim-toggle",
    "cert-photo-reset",
    "cert-photo-scale",
    "cert-photo-scale-value",
    "cert-preview",
    "cert-download",
    "cert-share",
    "cert-file-info",
  ]) {
    assert.ok(modalSrc.includes(`data-testid="${id}"`), id);
  }
  assert.ok(modalSrc.includes('accept="image/*"'), "파일 입력 accept");
  assert.ok(modalSrc.includes("onPointerDown={onPreviewPointerDown}"), "포인터 드래그");
  assert.ok(modalSrc.includes("onPointerMove={onPreviewPointerMove}"));
  assert.ok(modalSrc.includes("onPointerUp={onPreviewPointerEnd}"));
  assert.ok(modalSrc.includes("photoPinchRef"), "핀치 크기 조절");
  assert.ok(modalSrc.includes("touch-none"), "모바일 터치 스크롤 차단(touch-action: none)");
  assert.ok(modalSrc.includes("loadOverlayPhoto"), "기존 사진 로더와 같은 EXIF 보정·상한 규칙");
  assert.ok(modalSrc.includes("renderRaceCertificate(canvas, { format, theme, vm, photo: photoRender })"), "미리보기 = 저장 캔버스");
  assert.ok(modalSrc.includes("navigator.share") && modalSrc.includes("navigator.canShare"), "모바일 파일 공유 유지");
  // 사진이 없을 때의 문구는 기존 그대로 (STICKER 투명 α=0 안내)
  assert.ok(modalSrc.includes('"배경 완전 투명 PNG (α=0)"'));
  assert.ok(modalSrc.includes('"완전 투명 PNG (α=0)"'));
});

test("사진 로더 — 서버 업로드 없음 (클라이언트 전용 · 네트워크 호출 0)", () => {
  assert.ok(loaderSrc.includes("createImageBitmap"));
  assert.ok(loaderSrc.includes("fitPhotoLoadSize"));
  assert.equal(/fetch\(|\/api\/upload|supabase|XMLHttpRequest/i.test(loaderSrc), false, "업로드·네트워크 호출 없음");
});
