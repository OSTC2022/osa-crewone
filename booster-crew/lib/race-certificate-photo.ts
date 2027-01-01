/**
 * 크루원 완주 기록증 카드 — 「사진 배경」 합성용 순수 계산 (Canvas/DOM 무관 · 단위 테스트 대상)
 *
 *  · 기존 러닝 스티커 「사진에 붙이기」(lib/run-sticker-overlay.ts)의 중앙 크롭(cover) · 안전 상한 ·
 *    핀치 확대 규칙을 그대로 재사용한다 — 사진은 100% 클라이언트에서만 처리한다(업로드 없음 · 서버 비용 0).
 *  · 프레임 비율은 기록증 포맷이 정한다: 9:16 STORY · STICKER = 9:16 / 4:5 FEED = 4:5 (항상 중앙 크롭).
 *  · 사진 배치는 CSS object-position 과 같은 "판(pan)" 모델이다:
 *      placement.x · y = 0(사진 왼쪽/위 끝이 프레임 왼쪽/위 끝에 붙음) ~ 0.5(가운데) ~ 1(오른쪽/아래 끝)
 *      zoom 1 = 프레임을 빈틈없이 덮는 최소 크기, 1~3배 확대 — 빈 곳(레터박스)이 절대 생기지 않는다.
 *  · 사진을 넣지 않았을 때의 STICKER(배경 α=0)는 이 모듈을 거치지 않는다(기존 렌더 그대로).
 *
 *  이 모듈은 단위 테스트(node --test)에서 상대경로로 바로 import 된다 — `@/` 별칭을 쓰지 않는다.
 */
import { certFormatById, type CertFormatId } from "./race-certificate";
import { clampOverlayCenter, computeOverlayCrop, type OverlayFrameRatioId } from "./run-sticker-overlay";

/* ── 확대 배율 · 위치 ────────────────────────────────────────── */

/** 사진 확대 배율 — 1 = 프레임을 꽉 채우는 최소 크기(빈 곳 없음) */
export const CERT_PHOTO_ZOOM_MIN = 1;
export const CERT_PHOTO_ZOOM_MAX = 3;
export const CERT_PHOTO_ZOOM_DEFAULT = 1;

/** 사진 중심 기준의 기본 위치 — 0.5, 0.5 가 가운데 */
export type CertPhotoPlacement = { x: number; y: number };
export const CERT_PHOTO_PLACEMENT_CENTER: CertPhotoPlacement = { x: 0.5, y: 0.5 };

export function clampCertPhotoZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return CERT_PHOTO_ZOOM_DEFAULT;
  return Math.min(CERT_PHOTO_ZOOM_MAX, Math.max(CERT_PHOTO_ZOOM_MIN, zoom));
}

/** 기록증 포맷 → 사진 프레임 비율 (STORY·STICKER 9:16 · FEED 4:5) */
export function certPhotoFrameRatio(format: CertFormatId | string | null | undefined): OverlayFrameRatioId {
  return certFormatById(String(format ?? "")).id === "feed" ? "4:5" : "9:16";
}

/* ── 사진이 놓이는 사각형 (프레임 px) ────────────────────────── */

export type CertPhotoFrame = {
  /** 프레임 왼쪽 기준 사진 왼쪽 좌표 (≤ 0) */
  dx: number;
  /** 프레임 위 기준 사진 위 좌표 (≤ 0) */
  dy: number;
  /** 그려지는 사진 크기 — 항상 프레임보다 크거나 같다 */
  dw: number;
  dh: number;
  /** 이 배율에서 움직일 수 있는 가로·세로 여유 (픽셀) */
  slackX: number;
  slackY: number;
};

export type CertPhotoFrameInput = {
  /** 기록증 캔버스(=프레임) 크기 */
  frameW: number;
  frameH: number;
  /** 사진 원본(EXIF 보정 후) 크기 */
  srcW: number;
  srcH: number;
  format: CertFormatId | string;
  /** 확대 배율 1~3 (범위 밖은 고정) */
  zoom: number;
  placement: CertPhotoPlacement;
};

const EMPTY_FRAME: CertPhotoFrame = { dx: 0, dy: 0, dw: 0, dh: 0, slackX: 0, slackY: 0 };

/**
 * 사진 한 장이 프레임(기록증 캔버스)을 빈틈없이 덮도록 그려질 사각형을 계산한다.
 *  · 기본 크롭(computeOverlayCrop)으로 덮는 배율을 구한 뒤 zoom 배 — 두 축 중 큰 쪽을 써서 반올림 오차로도 빈 곳이 생기지 않게 한다.
 *  · placement.x/y 로 남는 여유(slack) 안에서 사진을 민다: 0 = 왼쪽/위 끝, 0.5 = 가운데, 1 = 오른쪽/아래 끝.
 */
export function computeCertPhotoFrame(input: CertPhotoFrameInput): CertPhotoFrame {
  const frameW = Number(input.frameW);
  const frameH = Number(input.frameH);
  const srcW = Number(input.srcW);
  const srcH = Number(input.srcH);
  if (!(frameW > 0) || !(frameH > 0) || !(srcW > 0) || !(srcH > 0)) return EMPTY_FRAME;
  const crop = computeOverlayCrop(srcW, srcH, certPhotoFrameRatio(input.format));
  if (crop.sw <= 0 || crop.sh <= 0) return EMPTY_FRAME;

  const zoom = clampCertPhotoZoom(Number(input.zoom));
  const baseScale = Math.max(frameW / crop.sw, frameH / crop.sh);
  const scale = baseScale * zoom;
  const dw = srcW * scale;
  const dh = srcH * scale;
  const slackX = Math.max(0, dw - frameW);
  const slackY = Math.max(0, dh - frameH);
  const px = clampOverlayCenter(input.placement?.x);
  const py = clampOverlayCenter(input.placement?.y);
  return {
    dx: -slackX * px,
    dy: -slackY * py,
    dw,
    dh,
    slackX,
    slackY,
  };
}

/* ── 드래그(위치 이동) · 핀치(크기) ──────────────────────────── */

export type CertPhotoPanInput = {
  /** 드래그를 시작한 시점의 위치 */
  placement: CertPhotoPlacement;
  /** 손가락이 움직인 양 — 프레임 px 기준 (오른쪽·아래가 +) */
  deltaX: number;
  deltaY: number;
  frameW: number;
  frameH: number;
  srcW: number;
  srcH: number;
  format: CertFormatId | string;
  zoom: number;
};

/**
 * 드래그로 사진을 민 뒤의 위치 — 손가락을 따라 사진이 1:1 로 움직인다(프레임 px 그대로).
 *  · 남는 여유(slack)가 없는 축은 움직이지 않는다 — 사진이 프레임 밖으로 비어 보이지 않게.
 *  · 값은 0~1 로 고정된다.
 */
export function panCertPhoto(input: CertPhotoPanInput): CertPhotoPlacement {
  const px = clampOverlayCenter(input.placement?.x);
  const py = clampOverlayCenter(input.placement?.y);
  const frame = computeCertPhotoFrame({
    frameW: input.frameW,
    frameH: input.frameH,
    srcW: input.srcW,
    srcH: input.srcH,
    format: input.format,
    zoom: input.zoom,
    placement: { x: px, y: py },
  });
  const dx = Number(input.deltaX) || 0;
  const dy = Number(input.deltaY) || 0;
  // 오른쪽으로 밀면 사진 왼쪽 끝이 오른쪽으로 → placement.x 감소
  const nx = frame.slackX > 0.5 ? clampOverlayCenter(px - dx / frame.slackX) : px;
  const ny = frame.slackY > 0.5 ? clampOverlayCenter(py - dy / frame.slackY) : py;
  return { x: nx, y: ny };
}

/** 두 손가락 핀치 — 처음 거리 d0 → 현재 거리 d 비율만큼 배율을 조절한다 (1~3배 고정) */
export function pinchCertPhotoZoom(zoom0: number, d0: number, d: number): number {
  const raw = Number(zoom0);
  if (!Number.isFinite(raw)) return CERT_PHOTO_ZOOM_DEFAULT;
  const start = clampCertPhotoZoom(raw);
  const a = Number(d0);
  const b = Number(d);
  if (!(a > 0) || !Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return start;
  return clampCertPhotoZoom(start * (b / a));
}

/* ── 가독성 스크림 ──────────────────────────────────────────── */

/**
 * 사진 배경 위 글자 가독성 스크림.
 *  · 아래쪽 밴드는 러닝 스티커 「사진에 붙이기」와 같은 스톱(OVERLAY_SCRIM_*)을 그대로 쓴다 (같은 농도).
 *  · 기록증은 머리글(FINISHER CERTIFICATE)·대회명이 위쪽에 있어서, 위쪽에도 옅은 그늘 밴드를 하나 더 깐다.
 *  · 색은 잉크를 따른다 — 흰 잉크(블루·화이트·오렌지·라임)는 슬레이트 950 어두운 그늘,
 *    검정 잉크(블랙 테마)는 밝은 그늘(슬레이트 50) — 어두운 그늘 위 검정 글자가 묻히지 않게.
 *  · t: 밴드 위(0) → 아래(1), alpha: 0~1
 */
export const CERT_PHOTO_TOP_SCRIM_RATIO = 0.3;
export const CERT_PHOTO_TOP_SCRIM_STOPS: readonly { t: number; alpha: number }[] = [
  { t: 0, alpha: 0.46 },
  { t: 0.55, alpha: 0.2 },
  { t: 1, alpha: 0 },
];

/** 어두운 그늘 RGB — 러닝 스티커 오버레이 스크림과 같은 슬레이트 950 */
export const CERT_PHOTO_SCRIM_RGB_DARK = "2, 6, 23";
/** 밝은 그늘 RGB — 검정 잉크(블랙 테마)용 슬레이트 50 */
export const CERT_PHOTO_SCRIM_RGB_LIGHT = "248, 250, 252";

/** 스크림 한 색의 CSS rgba — light=true 면 밝은 그늘(검정 잉크용) */
export function certPhotoScrimColor(alpha: number, light = false): string {
  return `rgba(${light ? CERT_PHOTO_SCRIM_RGB_LIGHT : CERT_PHOTO_SCRIM_RGB_DARK}, ${alpha})`;
}
