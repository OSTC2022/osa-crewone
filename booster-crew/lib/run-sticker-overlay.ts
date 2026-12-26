/**
 * 크루원 러닝 스티커 — 「사진에 붙이기」 오버레이 모드의 순수 계산 (Canvas/DOM 무관, 단위 테스트 대상)
 *
 *  · 사진은 100% 클라이언트에서만 처리한다(서버 업로드·저장 비용 0, DB 변경 없음).
 *  · 프레임 비율(원본 / 4:5 / 9:16)은 항상 중앙 크롭(object-cover)이다 — 미리보기(<img object-cover>)와
 *    합성(drawImage src crop)이 같은 크롭 사각형을 쓰도록 계산을 한 곳에 모은다.
 *  · 스티커 배치는 프레임 기준 정규화 좌표(0~1 중심점) + 크기 배율(50%~180%)로 저장하고,
 *    미리보기 CSS 와 내보내기 Canvas 가 같은 숫자를 그대로 사용한다.
 */

/* 이 모듈은 단위 테스트(node --test)에서 별칭 없이 바로 import 된다 — 외부 의존성 0을 유지한다.
 * 스티커 캔버스 비율은 lib/run-sticker.ts 의 STICKER_WIDTH(1080)×STICKER_HEIGHT(1920) 와 같은 9:16 */
export const OVERLAY_STICKER_ASPECT = 9 / 16;

/* ── 프레임 비율 ─────────────────────────────────────────────── */

export type OverlayFrameRatioId = "original" | "4:5" | "9:16";

export type OverlayFrameRatioDef = {
  id: OverlayFrameRatioId;
  /** 칩에 보이는 짧은 라벨 */
  label: string;
  /** 가로/세로 비율 — null 이면 사진 원본 비율 그대로 */
  ratio: number | null;
  hint: string;
};

export const OVERLAY_FRAME_RATIOS: readonly OverlayFrameRatioDef[] = [
  { id: "original", label: "원본", ratio: null, hint: "사진 비율 그대로" },
  { id: "4:5", label: "4:5", ratio: 4 / 5, hint: "피드 4:5 중앙 크롭" },
  { id: "9:16", label: "9:16", ratio: 9 / 16, hint: "스토리 9:16 중앙 크롭" },
];

/** 기본 프레임 — 찍어 둔 사진을 그대로 쓴다 */
export const OVERLAY_DEFAULT_FRAME_RATIO: OverlayFrameRatioId = "original";

export function overlayFrameRatioById(id: OverlayFrameRatioId): OverlayFrameRatioDef {
  return OVERLAY_FRAME_RATIOS.find((r) => r.id === id) ?? OVERLAY_FRAME_RATIOS[0];
}

/* ── 스티커 배치 · 크기 ───────────────────────────────────────── */

export const OVERLAY_SCALE_MIN = 0.5;
export const OVERLAY_SCALE_MAX = 1.8;
export const OVERLAY_SCALE_DEFAULT = 1;

/** 스티커 중심의 정규화 좌표 (0~1) — 0.5, 0.5 가 프레임 정중앙 */
export type OverlayPlacement = { x: number; y: number };
export const OVERLAY_PLACEMENT_CENTER: OverlayPlacement = { x: 0.5, y: 0.5 };

export function clampOverlayScale(scale: number): number {
  if (!Number.isFinite(scale)) return OVERLAY_SCALE_DEFAULT;
  return Math.min(OVERLAY_SCALE_MAX, Math.max(OVERLAY_SCALE_MIN, scale));
}

/** 중심 좌표를 프레임 안(0~1)으로 제한한다 — 0·1 이면 스티커 절반이 프레임 밖으로 나간다 */
export function clampOverlayCenter(v: number): number {
  if (!Number.isFinite(v)) return 0.5;
  return Math.min(1, Math.max(0, v));
}

/** 지금 보이는 사진 + 비율의 가로/세로 비율 */
export function overlayPhotoAspect(
  srcW: number,
  srcH: number,
  ratioId: OverlayFrameRatioId,
): number {
  const def = overlayFrameRatioById(ratioId);
  if (def.ratio != null) return def.ratio;
  if (!(srcW > 0) || !(srcH > 0)) return 4 / 5;
  return srcW / srcH;
}

/* ── 사진 크롭 · 출력 해상도 ─────────────────────────────────── */

export type OverlayCrop = { sx: number; sy: number; sw: number; sh: number };
export type OverlayOutput = OverlayCrop & { outW: number; outH: number };

/**
 * 출력 긴 변 상한 — 일반 휴대폰 원본(12MP · 3000×4000 · 4032×3024)은 100% 그대로 저장하고,
 * 50MP/100MP 같은 초고화질 사진만 iOS/모바일 Safari 안전 한계에서 자른다.
 */
export const OVERLAY_MAX_LONG_SIDE = 4096;
/** 출력 총 픽셀 상한 (약 16MP) — Safari 캔버스 면적 한계(16,777,216px) 아래로 안전하게 */
export const OVERLAY_MAX_PIXELS = 16_000_000;
/** 원본 사진을 읽을 때의 긴 변 상한 — 4096px 이하이면 원본을 그대로 들고 있는다 */
export const OVERLAY_PHOTO_LOAD_MAX_SIDE = 4096;

/** 중앙 크롭(object-cover) 원본 사각형 — 원본 비율이면 사진 전체 */
export function computeOverlayCrop(
  srcW: number,
  srcH: number,
  ratioId: OverlayFrameRatioId,
): OverlayCrop {
  if (!(srcW > 0) || !(srcH > 0)) return { sx: 0, sy: 0, sw: 0, sh: 0 };
  const def = overlayFrameRatioById(ratioId);
  if (def.ratio == null) {
    return { sx: 0, sy: 0, sw: Math.round(srcW), sh: Math.round(srcH) };
  }
  const target = def.ratio;
  const srcAspect = srcW / srcH;
  let sw: number;
  let sh: number;
  if (srcAspect > target) {
    // 가로가 더 긴 사진 → 높이를 꽉 채우고 좌우를 잘라낸다
    sh = srcH;
    sw = srcH * target;
  } else {
    sw = srcW;
    sh = srcW / target;
  }
  sw = Math.max(1, Math.round(sw));
  sh = Math.max(1, Math.round(sh));
  return {
    sx: Math.round((srcW - sw) / 2),
    sy: Math.round((srcH - sh) / 2),
    sw,
    sh,
  };
}

/**
 * 상한(긴 변 ≤ maxLong, 총 픽셀 ≤ maxPixels) 안에 들어오도록 비율을 유지한 크기를 구한다.
 *  · 이미 상한 이하면 그대로(무축소, scaled=false) — 3000×4000 · 4032×3024 같은 12MP 원본은 손대지 않는다.
 *  · 상한을 넘을 때만 줄인다(업스케일 없음).
 */
export function capOverlaySize(
  w: number,
  h: number,
  maxLong: number = OVERLAY_MAX_LONG_SIDE,
  maxPixels: number = OVERLAY_MAX_PIXELS,
): { width: number; height: number; scaled: boolean } {
  const width0 = Math.max(1, Math.round(w));
  const height0 = Math.max(1, Math.round(h));
  const long = Math.max(width0, height0);
  const area = width0 * height0;
  const overLong = maxLong > 0 && long > maxLong;
  const overPixels = maxPixels > 0 && area > maxPixels;
  if (!overLong && !overPixels) return { width: width0, height: height0, scaled: false };
  let width = width0;
  let height = height0;
  if (overLong) {
    if (width0 >= height0) {
      width = maxLong;
      height = Math.max(1, Math.round((height0 * maxLong) / width0));
    } else {
      height = maxLong;
      width = Math.max(1, Math.round((width0 * maxLong) / height0));
    }
  }
  if (overPixels && width * height > maxPixels) {
    const k = Math.sqrt(maxPixels / (width * height));
    width = Math.max(1, Math.floor(width * k));
    height = Math.max(1, Math.floor(height * k));
  }
  // 반올림 오차로 상한을 살짝 넘지 않게 마지막 확인
  while (maxPixels > 0 && width * height > maxPixels) width = Math.max(1, width - 1);
  return { width, height, scaled: true };
}

/**
 * 최종 사진 저장 크기 — 크롭 영역의 실제 픽셀 크기를 그대로 쓴다(작은 사진은 확대하지 않는다).
 *  · 원본 비율: 3000×4000 → 3000×4000, 4032×3024 → 4032×3024 무축소.
 *  · 4:5 / 9:16: 중앙 크롭한 최대 해상도(역시 긴 변 4096px · 16MP 안전 상한만 적용).
 * outW/outH 는 크롭 비율을 그대로 유지한다.
 */
export function computeOverlayOutput(
  srcW: number,
  srcH: number,
  ratioId: OverlayFrameRatioId,
  maxLong: number = OVERLAY_MAX_LONG_SIDE,
  maxPixels: number = OVERLAY_MAX_PIXELS,
): OverlayOutput {
  const crop = computeOverlayCrop(srcW, srcH, ratioId);
  if (crop.sw <= 0 || crop.sh <= 0) return { ...crop, outW: 0, outH: 0 };
  const size = capOverlaySize(crop.sw, crop.sh, maxLong, maxPixels);
  return { ...crop, outW: size.width, outH: size.height };
}

/**
 * 로드 시 축소할 크기 — 긴 변 ≤ maxSide(4096) 이고 총 픽셀 ≤ maxPixels(16MP) 이면 null(원본 그대로 사용).
 *  · 12MP 원본(3000×4000 · 4032×3024)은 null → 축소 없이 원본 해상도 유지.
 *  · 5000×4000 · 8000×8000 같은 초고화질만 안전 한계로 축소한다.
 */
export function fitPhotoLoadSize(
  srcW: number,
  srcH: number,
  maxSide: number = OVERLAY_PHOTO_LOAD_MAX_SIDE,
  maxPixels: number = OVERLAY_MAX_PIXELS,
): { width: number; height: number } | null {
  if (!(srcW > 0) || !(srcH > 0)) return null;
  const capped = capOverlaySize(srcW, srcH, maxSide, maxPixels);
  if (!capped.scaled) return null;
  return { width: capped.width, height: capped.height };
}

/* ── 스티커 박스 (출력 px) ────────────────────────────────────── */

export type OverlayStickerBox = { cx: number; cy: number; w: number; h: number };

/**
 * 스티커 캔버스(1080×1920)가 출력 프레임에서 차지하는 박스.
 *  · 가로 = 출력 폭 × 크기 배율 (100% = 사진 폭과 같음) · 세로는 9:16 비율 유지
 *  · 중심 = 정규화 좌표 × 출력 크기
 */
export function computeOverlayStickerBox(
  outW: number,
  outH: number,
  placement: OverlayPlacement,
  scale: number,
): OverlayStickerBox {
  const w = outW * clampOverlayScale(scale);
  const h = w / OVERLAY_STICKER_ASPECT;
  return {
    cx: outW * clampOverlayCenter(placement.x),
    cy: outH * clampOverlayCenter(placement.y),
    w,
    h,
  };
}

/* ── 하단 배경 음영 (스크림) ──────────────────────────────────── */

/** 스크림 RGB — 슬레이트 950 (화면·저장 동일) */
export const OVERLAY_SCRIM_RGB = "2, 6, 23";
/** 그라데이션이 시작되는 프레임 높이 비율 (위쪽 42% 는 깨끗하게 둔다) */
export const OVERLAY_SCRIM_TOP_RATIO = 0.42;
/** t = 0(위·투명) → 1(맨 아래) */
export const OVERLAY_SCRIM_STOPS: readonly { t: number; alpha: number }[] = [
  { t: 0, alpha: 0 },
  { t: 0.45, alpha: 0.34 },
  { t: 0.8, alpha: 0.66 },
  { t: 1, alpha: 0.86 },
];

/** CSS rgba 문자열 */
export function overlayScrimColor(alpha: number): string {
  return `rgba(${OVERLAY_SCRIM_RGB}, ${alpha})`;
}

/**
 * 미리보기 CSS — Canvas 와 같은 스톱을 뒤집어(to top) 만든다.
 *  · 그라데이션 요소는 프레임 아래 (1 - OVERLAY_SCRIM_TOP_RATIO) 만큼의 밴드 자체이므로
 *    밴드 안의 위치는 그냥 1 - t (아래 0% → 위 100%) 이다.
 */
export function overlayScrimCss(
  stops: readonly { t: number; alpha: number }[] = OVERLAY_SCRIM_STOPS,
): string {
  const parts = [...stops]
    .sort((a, b) => b.t - a.t)
    .map((s) => `${overlayScrimColor(s.alpha)} ${((1 - s.t) * 100).toFixed(1)}%`);
  return `linear-gradient(to top, ${parts.join(", ")})`;
}

/** 미리보기 스크림 요소 높이(%) — 그라데이션 밴드는 프레임 아래 (1 - topRatio) */
export const OVERLAY_SCRIM_HEIGHT_PCT = Math.round((1 - OVERLAY_SCRIM_TOP_RATIO) * 1000) / 10;

/* ── 미리보기 무대 크기 ──────────────────────────────────────── */

/** 주어진 박스(maxW×maxH) 안에 비율(aspect=가로/세로)을 유지한 최대 크기로 맞춘다 */
export function fitOverlayStage(maxW: number, maxH: number, aspect: number): { w: number; h: number } {
  if (!(maxW > 0) || !(maxH > 0) || !(aspect > 0)) return { w: 0, h: 0 };
  const h = Math.min(maxH, maxW / aspect);
  const w = h * aspect;
  return { w: Math.round(w * 10) / 10, h: Math.round(h * 10) / 10 };
}

/* ── 파일 이름 ───────────────────────────────────────────────── */

export function overlayFileName(
  dateKey: string | null | undefined,
  ext: "png" | "jpg" = "png",
): string {
  const fallback = `crewone-run-overlay.${ext}`;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateKey ?? ""));
  if (!m) return fallback;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return fallback;
  return `crewone-run-overlay-${m[1]}-${m[2]}-${m[3]}.${ext}`;
}
