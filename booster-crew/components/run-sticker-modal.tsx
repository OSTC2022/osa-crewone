"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useI18n } from "@/components/i18n/locale-provider";
import {
  canvasToStickerExportBlob,
  canvasToStickerPngBlob,
  preloadRunStickerEmblem,
  preloadRunStickerMap,
  renderRunSticker,
  renderRunStickerPhotoComposite,
} from "@/components/run-sticker-canvas";
import {
  STICKER_ACCENTS,
  STICKER_DEFAULT_ACCENT,
  STICKER_HEIGHT,
  STICKER_TEMPLATES,
  STICKER_TEXT_THEMES,
  STICKER_WIDTH,
  buildStickerViewModel,
  stickerFileName,
  stickerTemplateNotice,
  type StickerAccentId,
  type StickerRunRecord,
  type StickerTextThemeId,
} from "@/lib/run-sticker";
import {
  OVERLAY_DEFAULT_FRAME_RATIO,
  OVERLAY_FRAME_RATIOS,
  OVERLAY_PLACEMENT_CENTER,
  OVERLAY_SCRIM_HEIGHT_PCT,
  OVERLAY_SCALE_DEFAULT,
  OVERLAY_SCALE_MAX,
  OVERLAY_SCALE_MIN,
  clampOverlayCenter,
  clampOverlayScale,
  computeOverlayOutput,
  fitOverlayStage,
  fitPhotoLoadSize,
  overlayFileName,
  overlayFrameRatioById,
  overlayPhotoAspect,
  overlayScrimCss,
  type OverlayFrameRatioId,
  type OverlayPlacement,
} from "@/lib/run-sticker-overlay";
import { formatMessage } from "@/lib/i18n/messages";

/**
 * 미리보기 체크보드 — CSS 배경일 뿐 실제 저장 PNG(canvas → toBlob)는 항상 완전 투명(α=0)이다.
 *  · 텍스트: 블랙 → 밝은 체크보드(기존)
 *  · 텍스트: 화이트 → 어두운 다크 슬레이트 체크보드 (흰 글자가 밝은 배경에 묻혀 빈 화면처럼 보이지 않게)
 */
function checkerStyle(dark: boolean): React.CSSProperties {
  const base = dark ? "#2f333a" : "#f1f5f9";
  const tile = dark ? "#3b4048" : "#cbd5e1";
  return {
    backgroundColor: base,
    backgroundImage: `linear-gradient(45deg,${tile} 25%,transparent 25%),linear-gradient(-45deg,${tile} 25%,transparent 25%),linear-gradient(45deg,transparent 75%,${tile} 75%),linear-gradient(-45deg,transparent 75%,${tile} 75%)`,
    backgroundSize: "18px 18px",
    backgroundPosition: "0 0,0 9px,9px -9px,-9px 0",
  };
}

const SLIDE_COUNT = STICKER_TEMPLATES.length;

type CarouselSlide = {
  key: string;
  template: (typeof STICKER_TEMPLATES)[number];
  isClone: boolean;
};

/**
 * 무한 순환 캐러셀 — [마지막 복제, 1..N 실제, 첫 복제] N+2장.
 *  · 1번에서 왼쪽(‹ · 오른쪽으로 당기기) → 0번 자리(마지막 복제)를 보여 주고, 스냅이 멈추면 실제 N번으로 순간 이동.
 *  · N번에서 오른쪽(› · 왼쪽으로 밀기) → N+1번 자리(첫 복제)를 보여 주고, 실제 1번으로 순간 이동.
 */
const CAROUSEL_SLIDES: readonly CarouselSlide[] = [
  { key: "clone-last", template: STICKER_TEMPLATES[SLIDE_COUNT - 1], isClone: true },
  ...STICKER_TEMPLATES.map((t) => ({ key: t.id, template: t, isClone: false })),
  { key: "clone-first", template: STICKER_TEMPLATES[0], isClone: true },
];

/** 캐러셀 위치(0=마지막 복제 · 1..N=실제 · N+1=첫 복제) → 템플릿 번호(0..N-1) */
function toLogicalIndex(slidePos: number): number {
  if (slidePos < 1) return SLIDE_COUNT - 1;
  if (slidePos > SLIDE_COUNT) return 0;
  return slidePos - 1;
}

function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ── 사진에 붙이기 — 사진 로드 (100% 클라이언트 · 업로드 없음) ──────── */

type LoadedOverlayPhoto = {
  /** EXIF 방향이 보정된 사진 소스 (ImageBitmap 우선, 미지원 시 HTMLImageElement) */
  bitmap: CanvasImageSource;
  width: number;
  height: number;
  /** 미리보기 <img> 용 object URL */
  url: string;
  release: () => void;
};

/**
 * 사진 파일을 읽어 EXIF 회전을 보정한다 — 일반 휴대폰 원본(12MP · 3000×4000 등)은 축소 없이 그대로 쓰고,
 * 50MP/100MP 같은 초고화질만 안전 한계(긴 변 4096px · 16MP)로 줄여 둔다 (메모리 안전).
 *  · createImageBitmap({ imageOrientation: "from-image" }) 우선 — 실패(미지원)하면 <img> 디코딩으로 폴백.
 */
async function loadOverlayPhoto(file: File): Promise<LoadedOverlayPhoto> {
  if (file.type && !file.type.startsWith("image/")) throw new Error("not an image");
  const url = URL.createObjectURL(file);
  let bitmap: CanvasImageSource | null = null;
  let width = 0;
  let height = 0;
  try {
    if (typeof createImageBitmap === "function") {
      let bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const fit = fitPhotoLoadSize(bmp.width, bmp.height);
      if (fit) {
        try {
          const resized = await createImageBitmap(bmp, {
            resizeWidth: fit.width,
            resizeHeight: fit.height,
            resizeQuality: "high",
          });
          bmp.close();
          bmp = resized;
        } catch {
          // resize 옵션 미지원 — 원본 그대로 두고 출력 시 4096px/16MP 안전 상한으로 다시 줄인다
        }
      }
      if (bmp.width > 0 && bmp.height > 0) {
        bitmap = bmp;
        width = bmp.width;
        height = bmp.height;
      }
    }
  } catch {
    bitmap = null;
  }
  if (!bitmap) {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    width = img.naturalWidth;
    height = img.naturalHeight;
    if (!(width > 0) || !(height > 0)) {
      URL.revokeObjectURL(url);
      throw new Error("invalid image");
    }
    bitmap = img;
  }
  const source = bitmap;
  return {
    bitmap: source,
    width,
    height,
    url,
    release: () => {
      if (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) source.close();
    },
  };
}

/** 모달 모드 — 기존 투명 스티커 / 신규 사진에 붙이기 */
type StickerMode = "sticker" | "overlay";

/**
 * 크루원 투명 PNG 오버레이 스티커 공유 모달 (순수 클라이언트 Canvas · 추가 비용 0)
 *
 *  · 1080×1920(인스타 스토리 9:16) — 실제 저장·복사 PNG 는 완전 투명 배경(α=0).
 *  · 체크보드 미리보기(화이트 텍스트=다크 슬레이트 #2f333a/#3b4048 · 블랙 텍스트=밝은 체크) + 좌우 스와이프 캐러셀 + 하단 점 인디케이터 — 템플릿 12종, 양 끝은 무한 순환(1↔12).
 *  · 「지도 + 기록 카드」는 OpenStreetMap 무료 타일을 비동기 로드해 포스터로 합성(실패 시 자동 폴백 배경).
 *  · 텍스트 테마(화이트/블랙) · 포인트 컬러(블루/오렌지/라임 · 기본 블루).
 *  · 다운로드 · 이미지 클립보드 복사 · Web Share 시트(미지원 시 다운로드 폴백).
 *  · createPortal(document.body) → 스크롤 위치와 무관하게 화면 정중앙 고정.
 */
export function RunStickerModal({
  open,
  record,
  hrMax,
  memberName,
  onClose,
  initialMode = "sticker",
}: {
  open: boolean;
  record: StickerRunRecord | null;
  hrMax?: number | null;
  memberName?: string;
  onClose: () => void;
  /** 열릴 때 시작할 모드 — "sticker"(투명 스티커, 기본) | "overlay"(사진에 붙이기) */
  initialMode?: StickerMode;
}) {
  const { locale, m } = useI18n();
  const sr = m.runSticker;
  // 캐러셀 위치 — 1..9 이 실제 템플릿, 0·10 는 양 끝 복제 슬라이드 (열릴 때 항상 1번에서 시작)
  const [slidePos, setSlidePos] = useState(1);
  const [theme, setTheme] = useState<StickerTextThemeId>("white");
  const [accent, setAccent] = useState<StickerAccentId>(STICKER_DEFAULT_ACCENT);
  const [busy, setBusy] = useState<null | "download" | "copy" | "share" | "photo-download" | "photo-share">(null);
  const [message, setMessage] = useState<string | null>(null);
  // 모드 — 기존 투명 스티커 / 신규 사진에 붙이기(오버레이)
  //  · 부모가 기록 id 로 key 를 다시 마운트하므로 initialMode 로 1탭 진입이 된다(사진 버튼 → 사진에 붙이기)
  const [mode, setMode] = useState<StickerMode>(initialMode);
  // 사진에 붙이기 상태 (100% 클라이언트 Canvas · 업로드 없음)
  const [photo, setPhoto] = useState<LoadedOverlayPhoto | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [frameRatio, setFrameRatio] = useState<OverlayFrameRatioId>(OVERLAY_DEFAULT_FRAME_RATIO);
  const [placement, setPlacement] = useState<OverlayPlacement>(OVERLAY_PLACEMENT_CENTER);
  const [scale, setScale] = useState(OVERLAY_SCALE_DEFAULT);
  const [scrim, setScrim] = useState(true);
  const [dragging, setDragging] = useState(false);
  // 미리보기 무대 래퍼 실측 크기 — 프레임 비율에 맞춰 무대 크기를 계산
  const [stageWrap, setStageWrap] = useState({ w: 0, h: 0 });
  // 크루원 엠블럼 이미지가 로드되면 다시 그려 미리보기에도 엠블럼이 들어간다
  const [emblemVersion, setEmblemVersion] = useState(0);
  const emblemReadyRef = useRef(false);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const canvasRefs = useRef<Array<HTMLCanvasElement | null>>([]);
  const slidePosRef = useRef(1);
  const pendingTargetRef = useRef<number | null>(null);
  const wrapTimerRef = useRef<number | null>(null);
  const photoRef = useRef<LoadedOverlayPhoto | null>(null);
  const overlayStickerRef = useRef<HTMLCanvasElement | null>(null);
  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const stageElRef = useRef<HTMLDivElement | null>(null);
  const placementRef = useRef<OverlayPlacement>(OVERLAY_PLACEMENT_CENTER);
  const scaleRef = useRef(OVERLAY_SCALE_DEFAULT);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const pinchRef = useRef<{
    d0: number;
    scale0: number;
    midX: number;
    midY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const index = toLogicalIndex(slidePos);
  const templateId = STICKER_TEMPLATES[index].id;

  // 모달은 부모가 key(기록 id)로 다시 마운트하므로 열릴 때마다 첫 템플릿부터 시작한다
  // (열림 상태에서 setState 하는 effect 없이 초기화)

  // Esc 닫기 + 배경 스크롤 잠금
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  const vm = useMemo(
    () => (record ? buildStickerViewModel(record, { hrMax: hrMax ?? 175 }) : null),
    [record, hrMax],
  );

  // 활성 템플릿 ±1 슬라이드 + 복제에서 실제로 넘어갈 자리만 그린다 (9장 전체 렌더 부담 최소화)
  useEffect(() => {
    if (!open || !record || mode !== "sticker") return;
    const logical = toLogicalIndex(slidePos);
    const targets = new Set<number>([slidePos - 1, slidePos, slidePos + 1, logical + 1]);
    let cancelled = false;
    for (const i of targets) {
      if (i < 0 || i > SLIDE_COUNT + 1) continue;
      const canvas = canvasRefs.current[i];
      if (!canvas) continue;
      const opts = {
        template: CAROUSEL_SLIDES[i].template.id,
        theme,
        accent,
        record,
        hrMax: hrMax ?? 175,
      };
      renderRunSticker(canvas, opts);
      // 지도 포스터는 타일 로드가 끝나면 다시 그려 지도 위에 코스를 합성한다 (실패 타일은 폴백 배경)
      if (opts.template === "mapPoster") {
        void preloadRunStickerMap(opts).then(() => {
          if (!cancelled) renderRunSticker(canvas, opts);
        });
      }
    }
    if (!emblemReadyRef.current) {
      void preloadRunStickerEmblem().then(() => {
        emblemReadyRef.current = true;
        if (!cancelled) setEmblemVersion((v) => v + 1);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [open, mode, record, slidePos, theme, accent, hrMax, emblemVersion]);

  // 열릴 때·투명 스티커 탭으로 돌아올 때 현재 템플릿의 실제 슬라이드에 맞춘다 (0번 복제가 아니라)
  useEffect(() => {
    if (!open || mode !== "sticker") return;
    pendingTargetRef.current = null;
    const align = () => {
      const el = scrollerRef.current;
      if (el && el.clientWidth > 0) el.scrollLeft = slidePosRef.current * el.clientWidth;
    };
    align();
    const raf = window.requestAnimationFrame(align);
    return () => window.cancelAnimationFrame(raf);
  }, [open, mode]);

  // 사진에 붙이기 — 스티커 배치·크기 최신값을 포인터 핸들러에서 바로 읽도록 동기화
  useEffect(() => {
    placementRef.current = placement;
  }, [placement]);
  useEffect(() => {
    scaleRef.current = scale;
  }, [scale]);

  // 모달이 사라질 때 사진 object URL·ImageBitmap 정리 (누수 방지)
  useEffect(
    () => () => {
      const cur = photoRef.current;
      if (cur) {
        URL.revokeObjectURL(cur.url);
        cur.release();
        photoRef.current = null;
      }
    },
    [],
  );

  // 사진에 붙이기 — 미리보기 무대 래퍼(가변 높이) 실측 → 프레임 비율에 맞는 무대 크기 계산
  useEffect(() => {
    if (!open || mode !== "overlay") return;
    const el = stageWrapRef.current;
    if (!el) return;
    const measure = () => setStageWrap({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [open, mode]);

  // 사진에 붙이기 — 사진 위에 얹을 스티커 레이어를 현재 템플릿·테마·포인트로 그린다
  //  · photo 가 있어야 레이어 캔버스가 마운트된다 — 사진을 첨부하는 순간(hasPhoto)에 반드시 다시 그린다
  const hasPhoto = photo != null;
  useEffect(() => {
    if (!open || !record || mode !== "overlay" || !hasPhoto) return;
    const canvas = overlayStickerRef.current;
    if (!canvas) return;
    let cancelled = false;
    const opts = { template: templateId, theme, accent, record, hrMax: hrMax ?? 175 };
    renderRunSticker(canvas, opts);
    if (opts.template === "mapPoster") {
      void preloadRunStickerMap(opts).then(() => {
        if (!cancelled) renderRunSticker(canvas, opts);
      });
    }
    if (!emblemReadyRef.current) {
      void preloadRunStickerEmblem().then(() => {
        emblemReadyRef.current = true;
        if (!cancelled) setEmblemVersion((v) => v + 1);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [open, mode, hasPhoto, record, templateId, theme, accent, hrMax, emblemVersion]);

  // 창 너비가 바뀌면 현재 슬라이드 위치를 유지하도록 다시 맞춘다
  useEffect(() => {
    if (!open) return;
    const onResize = () => {
      const el = scrollerRef.current;
      if (el && el.clientWidth > 0) el.scrollLeft = slidePosRef.current * el.clientWidth;
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      if (wrapTimerRef.current != null) window.clearTimeout(wrapTimerRef.current);
    };
  }, [open]);

  // 버튼·점 이동 — 중간 스크롤 값이 점·템플릿 이름을 깜빡이지 않게 목표에 닿기 전에는 무시한다
  const scrollToPos = useCallback((pos: number, smooth: boolean) => {
    const el = scrollerRef.current;
    if (!el || el.clientWidth <= 0) return;
    slidePosRef.current = pos;
    setSlidePos(pos);
    if (!smooth) {
      pendingTargetRef.current = null;
      el.scrollLeft = pos * el.clientWidth;
      return;
    }
    pendingTargetRef.current = pos;
    if (typeof el.scrollTo === "function") el.scrollTo({ left: pos * el.clientWidth, behavior: "smooth" });
    else el.scrollLeft = pos * el.clientWidth;
    window.setTimeout(() => {
      if (pendingTargetRef.current === pos) pendingTargetRef.current = null;
    }, 900);
  }, []);

  // 양 끝 복제 슬라이드(0=마지막 복제 · 9=첫 복제)에서 멈추면 소리 없이 진짜 슬라이드로 순간 이동
  const snapToReal = useCallback((pos: number) => {
    const el = scrollerRef.current;
    if (!el || el.clientWidth <= 0) return;
    if (pos !== 0 && pos !== SLIDE_COUNT + 1) return;
    const real = pos === 0 ? SLIDE_COUNT : 1;
    pendingTargetRef.current = null;
    el.scrollLeft = real * el.clientWidth;
    slidePosRef.current = real;
    setSlidePos(real);
  }, []);

  const onScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || el.clientWidth <= 0) return;
    const pos = Math.max(0, Math.min(SLIDE_COUNT + 1, Math.round(el.scrollLeft / el.clientWidth)));
    if (pendingTargetRef.current != null && pos !== pendingTargetRef.current) return;
    pendingTargetRef.current = null;
    slidePosRef.current = pos;
    setSlidePos((prev) => (prev === pos ? prev : pos));
    if (wrapTimerRef.current != null) window.clearTimeout(wrapTimerRef.current);
    if (pos === 0 || pos === SLIDE_COUNT + 1) {
      // 터치 드래그 중에는 건드리지 않고, 스냅이 멈춘 뒤에만 복제 → 실제 슬라이드로 순간 이동
      wrapTimerRef.current = window.setTimeout(() => {
        const e2 = scrollerRef.current;
        if (!e2 || e2.clientWidth <= 0) return;
        if (Math.round(e2.scrollLeft / e2.clientWidth) !== pos) return;
        snapToReal(pos);
      }, 150);
    }
  }, [snapToReal]);

  // 사용자가 직접 드래그를 시작하면 진행 중이던 프로그램 이동·복제 정리 예약을 물린다
  const onCarouselInteract = useCallback(() => {
    if (wrapTimerRef.current != null) {
      window.clearTimeout(wrapTimerRef.current);
      wrapTimerRef.current = null;
    }
    pendingTargetRef.current = null;
  }, []);

  /** 복제 자리(0·9)에 머무는 중이면 먼저 실제 자리로 조용히 옮기고 그 위치를 돌려준다 */
  const settleClone = useCallback((): number => {
    const cur = slidePosRef.current;
    if (cur >= 1 && cur <= SLIDE_COUNT) return cur;
    const real = cur < 1 ? SLIDE_COUNT : 1;
    const el = scrollerRef.current;
    if (el && el.clientWidth > 0) el.scrollLeft = real * el.clientWidth;
    slidePosRef.current = real;
    setSlidePos(real);
    return real;
  }, []);

  const goTo = useCallback(
    (next: number) => {
      const target = Math.max(0, Math.min(SLIDE_COUNT - 1, next));
      setMessage(null);
      const cur = settleClone();
      // 현재 위치에서 가장 가까운 자리로 — 1 ↔ 8 도 옆의 복제 슬라이드를 거쳐 한 칸만 넘는다
      const candidates = [target + 1];
      if (target === SLIDE_COUNT - 1) candidates.push(0);
      if (target === 0) candidates.push(SLIDE_COUNT + 1);
      let best = candidates[0];
      for (const c of candidates) {
        if (Math.abs(c - cur) < Math.abs(best - cur)) best = c;
      }
      scrollToPos(best, true);
    },
    [scrollToPos, settleClone],
  );

  const goStep = useCallback(
    (dir: -1 | 1) => {
      setMessage(null);
      const cur = settleClone();
      const target = Math.max(0, Math.min(SLIDE_COUNT + 1, cur + dir));
      scrollToPos(target, true);
    },
    [scrollToPos, settleClone],
  );

  const buildBlob = useCallback(async (): Promise<{ blob: Blob; fileName: string } | null> => {
    if (!record) return null;
    const canvas = canvasRefs.current[index + 1];
    if (!canvas) return null;
    // 화면에 덜 그려진 슬라이드여도 내보내기 직전에 현재 옵션으로 한 번 더 그린다
    // 엠블럼 이미지가 아직 안 왔으면 로드를 기다린 뒤 그려서 다운로드 PNG 에 엠블럼이 빠지지 않게 한다
    await preloadRunStickerEmblem();
    emblemReadyRef.current = true;
    const opts = {
      template: STICKER_TEMPLATES[index].id,
      theme,
      accent,
      record,
      hrMax: hrMax ?? 175,
    };
    renderRunSticker(canvas, opts);
    // 지도 포스터는 타일이 모두 로드된 뒤 다시 그려서 지도까지 담아 저장한다
    if (opts.template === "mapPoster") {
      await preloadRunStickerMap(opts);
      renderRunSticker(canvas, opts);
    }
    const blob = await canvasToStickerPngBlob(canvas);
    return { blob, fileName: stickerFileName(record.dateKey) };
  }, [record, index, theme, accent, hrMax]);

  async function onDownload() {
    if (busy) return;
    setBusy("download");
    setMessage(null);
    try {
      const out = await buildBlob();
      if (!out) throw new Error("no canvas");
      triggerDownload(out.blob, out.fileName);
      setMessage(
        formatMessage(STICKER_TEMPLATES[index].id === "mapPoster" ? sr.msgSavedMap : sr.msgSavedTransparent, {
          w: STICKER_WIDTH,
          h: STICKER_HEIGHT,
          file: out.fileName,
        }),
      );
    } catch {
      setMessage(sr.errDownload);
    } finally {
      setBusy(null);
    }
  }

  async function onCopy() {
    if (busy) return;
    setBusy("copy");
    setMessage(null);
    try {
      const out = await buildBlob();
      if (!out) throw new Error("no canvas");
      const ClipboardItemCtor = typeof window !== "undefined" ? window.ClipboardItem : undefined;
      if (!ClipboardItemCtor || !navigator.clipboard?.write) {
        setMessage(sr.errCopyUnsupported);
        return;
      }
      await navigator.clipboard.write([new ClipboardItemCtor({ "image/png": out.blob })]);
      setMessage(sr.msgCopied);
    } catch {
      setMessage(sr.errCopyUnsupported);
    } finally {
      setBusy(null);
    }
  }

  async function onShare() {
    if (busy) return;
    setBusy("share");
    setMessage(null);
    try {
      const out = await buildBlob();
      if (!out) throw new Error("no canvas");
      const file = new File([out.blob], out.fileName, { type: "image/png" });
      const canShareFiles =
        typeof navigator !== "undefined" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] });
      if (canShareFiles) {
        try {
          const distance = vm?.distanceText ?? "";
          await navigator.share({
            files: [file],
            title: sr.shareTitle,
            text: memberName
              ? formatMessage(sr.shareTextMember, { name: memberName, distance })
              : formatMessage(sr.shareTextCrew, { distance }),
          });
          setMessage(sr.msgShared);
          return;
        } catch (err) {
          if ((err as Error)?.name === "AbortError") return;
          // 공유 실패 → 아래 다운로드 폴백
        }
      }
      triggerDownload(out.blob, out.fileName);
      setMessage(sr.msgShareFallbackPng);
    } catch {
      setMessage(sr.errShare);
    } finally {
      setBusy(null);
    }
  }

  /* ── 사진에 붙이기(오버레이) 핸들러 ────────────────────────── */

  /** 오버레이 모드의 템플릿 선택 — 캐러셀 없이 slidePos 를 바로 옮긴다 */
  const setTemplateIndex = useCallback((next: number) => {
    setMessage(null);
    const pos = Math.max(0, Math.min(SLIDE_COUNT - 1, next)) + 1;
    slidePosRef.current = pos;
    pendingTargetRef.current = null;
    setSlidePos(pos);
    const el = scrollerRef.current;
    if (el && el.clientWidth > 0) el.scrollLeft = pos * el.clientWidth;
  }, []);

  const applyPhoto = useCallback((next: LoadedOverlayPhoto | null) => {
    const prev = photoRef.current;
    photoRef.current = next;
    if (prev) {
      URL.revokeObjectURL(prev.url);
      prev.release();
    }
    setPhoto(next);
  }, []);

  async function onPhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // 같은 사진을 다시 골라도 반응하게
    if (!file) return;
    setPhotoBusy(true);
    setMessage(null);
    try {
      const next = await loadOverlayPhoto(file);
      applyPhoto(next);
      // 새 사진은 가운데·100% 에서 시작
      setPlacement(OVERLAY_PLACEMENT_CENTER);
      setScale(OVERLAY_SCALE_DEFAULT);
    } catch {
      setMessage(sr.errPhotoLoad);
    } finally {
      setPhotoBusy(false);
    }
  }

  function resetPlacement() {
    setPlacement(OVERLAY_PLACEMENT_CENTER);
    setMessage(null);
  }

  /* 스티커 드래그 · 두 손가락 핀치 — pointer 이벤트는 무대에 캡처해 손가락이 밖으로 나가도 따라간다 */
  function onStagePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!photo) return;
    const stage = stageElRef.current;
    if (!stage) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      stage.setPointerCapture(e.pointerId);
    } catch {
      /* 포인터 캡처 미지원 — 무시 */
    }
    if (pointersRef.current.size === 1) {
      const target = e.target as Element | null;
      if (target && target.closest('[data-testid="overlay-sticker"]')) {
        dragRef.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          originX: placementRef.current.x,
          originY: placementRef.current.y,
        };
        setDragging(true);
        e.preventDefault();
      }
    } else if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      pinchRef.current = {
        d0: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        scale0: scaleRef.current,
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
        originX: placementRef.current.x,
        originY: placementRef.current.y,
      };
      dragRef.current = null;
      setDragging(false);
    }
  }

  function onStagePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const stage = stageElRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const pinch = pinchRef.current;
    if (pinch && pointersRef.current.size >= 2) {
      const pts = [...pointersRef.current.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinch.d0 > 0) setScale(clampOverlayScale(pinch.scale0 * (d / pinch.d0)));
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      setPlacement({
        x: clampOverlayCenter(pinch.originX + (midX - pinch.midX) / rect.width),
        y: clampOverlayCenter(pinch.originY + (midY - pinch.midY) / rect.height),
      });
      return;
    }
    const drag = dragRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      setPlacement({
        x: clampOverlayCenter(drag.originX + (e.clientX - drag.startX) / rect.width),
        y: clampOverlayCenter(drag.originY + (e.clientY - drag.startY) / rect.height),
      });
    }
  }

  function onStagePointerEnd(e: React.PointerEvent<HTMLDivElement>) {
    pointersRef.current.delete(e.pointerId);
    if (pinchRef.current && pointersRef.current.size < 2) pinchRef.current = null;
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) dragRef.current = null;
    if (pointersRef.current.size === 0) {
      dragRef.current = null;
      pinchRef.current = null;
      setDragging(false);
    }
  }

  const buildOverlayBlob = useCallback(async (): Promise<{
    blob: Blob;
    fileName: string;
    outW: number;
    outH: number;
  } | null> => {
    if (!record || !photo) return null;
    // 엠블럼이 아직 안 왔으면 로드를 기다린 뒤 그려서 저장 사진에 엠블럼이 빠지지 않게 한다
    await preloadRunStickerEmblem();
    emblemReadyRef.current = true;
    const opts = { template: templateId, theme, accent, record, hrMax: hrMax ?? 175 };
    // 지도 포스터는 타일 로드 후 합성해야 지도가 빠지지 않는다
    if (opts.template === "mapPoster") await preloadRunStickerMap(opts);
    const canvas = document.createElement("canvas");
    const size = renderRunStickerPhotoComposite(canvas, {
      photo: photo.bitmap,
      srcW: photo.width,
      srcH: photo.height,
      frameRatio,
      placement,
      scale,
      scrim,
      sticker: opts,
    });
    if (size.outW <= 0 || size.outH <= 0) return null;
    const exported = await canvasToStickerExportBlob(canvas);
    // 원본 해상도 PNG 인코딩이 실패(null)한 경우에만 JPEG 등 폴백이 온다 — 확장자·MIME 을 실제 blob 에 맞춘다
    const isJpeg = exported.blob.type === "image/jpeg";
    return {
      blob: exported.blob,
      fileName: overlayFileName(record.dateKey, isJpeg ? "jpg" : "png"),
      outW: exported.width,
      outH: exported.height,
    };
  }, [record, photo, templateId, theme, accent, hrMax, frameRatio, placement, scale, scrim]);

  async function onOverlayDownload() {
    if (busy || !photo) return;
    setBusy("photo-download");
    setMessage(null);
    try {
      const out = await buildOverlayBlob();
      if (!out) throw new Error("no canvas");
      triggerDownload(out.blob, out.fileName);
      setMessage(formatMessage(sr.msgSavedPhoto, { w: out.outW, h: out.outH, file: out.fileName }));
    } catch {
      setMessage(sr.errPhotoSave);
    } finally {
      setBusy(null);
    }
  }

  async function onOverlayShare() {
    if (busy || !photo) return;
    setBusy("photo-share");
    setMessage(null);
    try {
      const out = await buildOverlayBlob();
      if (!out) throw new Error("no canvas");
      const file = new File([out.blob], out.fileName, { type: out.blob.type || "image/png" });
      const canShareFiles =
        typeof navigator !== "undefined" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] });
      if (canShareFiles) {
        try {
          const distance = vm?.distanceText ?? "";
          await navigator.share({
            files: [file],
            title: sr.shareTitle,
            text: memberName
              ? formatMessage(sr.sharePhotoTextMember, { name: memberName, distance })
              : formatMessage(sr.sharePhotoTextCrew, { distance }),
          });
          setMessage(sr.msgShared);
          return;
        } catch (err) {
          if ((err as Error)?.name === "AbortError") return;
          // 공유 실패 → 아래 사진 저장 폴백
        }
      }
      triggerDownload(out.blob, out.fileName);
      setMessage(sr.msgShareFallbackPhoto);
    } catch {
      setMessage(sr.errSharePhoto);
    } finally {
      setBusy(null);
    }
  }

  function switchMode(next: StickerMode) {
    if (next === mode) return;
    setMessage(null);
    setDragging(false);
    pointersRef.current.clear();
    dragRef.current = null;
    pinchRef.current = null;
    setMode(next);
  }

  if (!open || !record || !vm) return null;
  if (typeof document === "undefined") return null;

  const active = STICKER_TEMPLATES[index];
  const noticeFromLib = stickerTemplateNotice(active.id, vm);
  const notice = noticeFromLib
    ? active.id === "route"
      ? sr.noticeNoRoute
      : active.id === "mapPoster"
        ? sr.noticeNoMap
        : sr.noticeNoSplit
    : null;
  const stageAspect = photo ? overlayPhotoAspect(photo.width, photo.height, frameRatio) : 4 / 5;
  const stageBox = fitOverlayStage(stageWrap.w, stageWrap.h, stageAspect);
  const overlayOut = photo ? computeOverlayOutput(photo.width, photo.height, frameRatio) : null;
  const scrimStyle = overlayScrimCss();
  const ratioLabel =
    locale === "en" && frameRatio === "original" ? sr.ratioOriginal : overlayFrameRatioById(frameRatio).label;
  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
      data-testid="run-sticker-modal"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={sr.dialogAria}
        data-testid="run-sticker-dialog"
        className="flex max-h-[95dvh] w-full max-w-[420px] flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
      <div data-testid="run-sticker-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3.5 pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[15px] leading-tight font-extrabold tracking-tight text-slate-900">
              {sr.title}
            </h2>
            <p className="mt-0.5 text-[11px] leading-snug font-semibold text-slate-500">
              {mode === "sticker"
                ? formatMessage(sr.subSticker, { count: SLIDE_COUNT })
                : sr.subOverlay}
            </p>
          </div>
          <button
            type="button"
            data-testid="run-sticker-close"
            aria-label={m.common.close}
            className="shrink-0 rounded-xl px-2.5 py-0.5 text-[20px] leading-none text-slate-500 hover:bg-sky-50 hover:text-blue-700"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        {/* 모드 탭 — 기존 투명 스티커 / 신규 사진에 붙이기 */}
        <div
          role="tablist"
          aria-label={sr.modeAria}
          data-testid="sticker-mode-tabs"
          className="mt-2 grid grid-cols-2 gap-1 rounded-2xl bg-sky-50 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "sticker"}
            data-testid="sticker-mode-sticker"
            onClick={() => switchMode("sticker")}
            className={`rounded-xl px-2 py-1.5 text-[12.5px] font-extrabold transition-colors ${
              mode === "sticker"
                ? "bg-white text-blue-700 shadow-sm ring-1 ring-sky-100"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            {sr.tabSticker}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "overlay"}
            data-testid="sticker-mode-overlay"
            onClick={() => switchMode("overlay")}
            className={`rounded-xl px-2 py-1.5 text-[12.5px] font-extrabold transition-colors ${
              mode === "overlay"
                ? "bg-white text-blue-700 shadow-sm ring-1 ring-sky-100"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            {sr.tabOverlay}
          </button>
        </div>

        {mode === "sticker" ? (
        <>
        {/* 체크보드 미리보기 + 좌우 스와이프 캐러셀 */}
        <div className="relative mt-2">
          <div
            ref={scrollerRef}
            onScroll={onScroll}
            onTouchStart={onCarouselInteract}
            onPointerDown={onCarouselInteract}
            data-testid="sticker-carousel"
            className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-2xl"
          >
            {CAROUSEL_SLIDES.map((s, i) => {
              const t = s.template;
              return (
                <div
                  key={`${s.key}-${i}`}
                  data-testid={s.isClone ? `sticker-clone-slide-${t.id}` : `sticker-slide-${t.id}`}
                  className="w-full shrink-0 snap-center px-0.5"
                >
                  <div
                    className="relative mx-auto aspect-[9/16] h-[min(45dvh,520px)] max-h-[calc(95dvh_-_365px)] w-auto max-w-full overflow-hidden rounded-2xl ring-1 ring-slate-200"
                    style={checkerStyle(theme === "white")}
                    data-preview-bg={theme === "white" ? "dark" : "light"}
                    data-testid={s.isClone ? `sticker-clone-preview-${t.id}` : `sticker-preview-${t.id}`}
                  >
                    <canvas
                      ref={(el) => {
                        canvasRefs.current[i] = el;
                      }}
                      width={STICKER_WIDTH}
                      height={STICKER_HEIGHT}
                      className="block h-full w-full"
                      data-testid={s.isClone ? `sticker-clone-canvas-${t.id}` : `sticker-canvas-${t.id}`}
                      aria-label={formatMessage(sr.previewAria, { name: t.name })}
                      aria-hidden={s.isClone ? true : undefined}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            data-testid="sticker-prev"
            aria-label={sr.prevTemplate}
            onClick={() => goStep(-1)}
            className="absolute top-1/2 left-0.5 -translate-y-1/2 rounded-full border border-sky-100 bg-white/90 px-2 py-1 text-[16px] leading-none font-bold text-blue-700 shadow-sm"
          >
            ‹
          </button>
          <button
            type="button"
            data-testid="sticker-next"
            aria-label={sr.nextTemplate}
            onClick={() => goStep(1)}
            className="absolute top-1/2 right-0.5 -translate-y-1/2 rounded-full border border-sky-100 bg-white/90 px-2 py-1 text-[16px] leading-none font-bold text-blue-700 shadow-sm"
          >
            ›
          </button>
        </div>
        </>
        ) : (
        <div className="mt-2">
          {/* 사진에 붙이기 — 사진 미리보기 무대 (스티커를 끌어서 옮긴다) */}
          <div
            ref={stageWrapRef}
            data-testid="overlay-stage-wrap"
            className="relative mx-auto flex w-full items-center justify-center"
            style={{ height: "min(42dvh, 400px)" }}
          >
            {photo ? (
              <div
                ref={stageElRef}
                data-testid="overlay-stage"
                data-ratio={frameRatio}
                className="relative touch-none overflow-hidden rounded-2xl bg-slate-900 ring-1 ring-slate-200 select-none"
                style={{ width: stageBox.w, height: stageBox.h }}
                onPointerDown={onStagePointerDown}
                onPointerMove={onStagePointerMove}
                onPointerUp={onStagePointerEnd}
                onPointerCancel={onStagePointerEnd}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photo.url}
                  alt={sr.photoAlt}
                  draggable={false}
                  data-testid="overlay-photo"
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                />
                {scrim ? (
                  <div
                    data-testid="overlay-scrim"
                    className="pointer-events-none absolute inset-x-0 bottom-0"
                    style={{ height: `${OVERLAY_SCRIM_HEIGHT_PCT}%`, background: scrimStyle }}
                  />
                ) : null}
                <canvas
                  ref={overlayStickerRef}
                  width={STICKER_WIDTH}
                  height={STICKER_HEIGHT}
                  data-testid="overlay-sticker"
                  aria-label={formatMessage(sr.stickerAria, { name: active.name })}
                  className={`absolute block cursor-grab touch-none rounded-md active:cursor-grabbing ${
                    dragging ? "ring-1 ring-white/70" : ""
                  }`}
                  style={{
                    left: `${placement.x * 100}%`,
                    top: `${placement.y * 100}%`,
                    width: `${scale * 100}%`,
                    height: "auto",
                    transform: "translate(-50%, -50%)",
                  }}
                />
                {dragging ? (
                  <div className="pointer-events-none absolute inset-x-0 bottom-1.5 text-center text-[10px] font-bold text-white/85">
                    {sr.dragHint}
                  </div>
                ) : null}
              </div>
            ) : (
              <label
                htmlFor="run-sticker-overlay-photo-input"
                data-testid="overlay-empty"
                className="flex h-full max-h-[330px] w-full max-w-[280px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-sky-200 bg-sky-50/60 px-4 text-center"
              >
                <span className="text-[28px] leading-none">🖼</span>
                <span className="text-[13px] font-extrabold text-slate-800">{sr.photoEmptyTitle}</span>
                <span className="text-[11px] leading-snug font-semibold text-slate-500">
                  {sr.photoEmptyDesc}
                </span>
                <span className="mt-1 rounded-xl bg-blue-600 px-3 py-1.5 text-[12px] font-extrabold text-white shadow-sm">
                  {photoBusy ? sr.photoLoading : sr.photoPick}
                </span>
              </label>
            )}
          </div>
        </div>
        )}

        {/* 하단 점 인디케이터 ●○○○○○○○○ */}
        <div className="mt-1.5 flex items-center justify-center gap-1.5" data-testid="sticker-dots">
          {STICKER_TEMPLATES.map((t, i) => (
            <button
              key={t.id}
              type="button"
              data-testid={`sticker-dot-${i}`}
              aria-label={formatMessage(sr.dotAria, { n: i + 1, name: t.name })}
              aria-current={i === index ? "true" : undefined}
              onClick={() => (mode === "sticker" ? goTo(i) : setTemplateIndex(i))}
              className={`h-2.5 rounded-full transition-all ${
                i === index ? "w-5 bg-blue-600" : "w-2.5 bg-slate-300 hover:bg-slate-400"
              }`}
            />
          ))}
        </div>

        <div className="mt-1">
          {mode === "overlay" ? (
            <div className="flex items-center gap-2" data-testid="overlay-template-nav">
              <button
                type="button"
                data-testid="overlay-template-prev"
                aria-label={sr.prevTemplate}
                onClick={() => setTemplateIndex((index - 1 + SLIDE_COUNT) % SLIDE_COUNT)}
                className="shrink-0 rounded-xl border border-sky-100 bg-white px-3 py-1 text-[16px] leading-none font-bold text-blue-700 shadow-sm hover:bg-blue-50"
              >
                ‹
              </button>
              <div className="min-w-0 flex-1 text-center">
                <div className="text-[12.5px] font-extrabold text-slate-800" data-testid="sticker-template-name">
                  {index + 1}/{SLIDE_COUNT} · {active.name}
                </div>
                <div className="truncate text-[10.5px] font-semibold text-slate-500">{active.sub}</div>
              </div>
              <button
                type="button"
                data-testid="overlay-template-next"
                aria-label={sr.nextTemplate}
                onClick={() => setTemplateIndex((index + 1) % SLIDE_COUNT)}
                className="shrink-0 rounded-xl border border-sky-100 bg-white px-3 py-1 text-[16px] leading-none font-bold text-blue-700 shadow-sm hover:bg-blue-50"
              >
                ›
              </button>
            </div>
          ) : (
            <div className="text-center">
              <div className="text-[12.5px] font-extrabold text-slate-800" data-testid="sticker-template-name">
                {index + 1}/{SLIDE_COUNT} · {active.name}
              </div>
              <div className="text-[11px] font-semibold text-slate-500">{active.sub}</div>
            </div>
          )}
          {notice ? (
            <p
              data-testid="sticker-empty-notice"
              className="mt-1.5 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-snug font-bold text-amber-800"
            >
              {notice}
            </p>
          ) : null}
          {mode === "overlay" && active.id === "mapPoster" ? (
            <p
              data-testid="overlay-map-notice"
              className="mt-1.5 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-2 text-[11px] leading-snug font-bold text-sky-800"
            >
              {sr.overlayMapNotice}
            </p>
          ) : null}
        </div>

        {/* 사진에 붙이기 — 사진·비율 · 음영 · 크기 */}
        {mode === "overlay" ? (
          <div data-testid="overlay-controls">
            <input
              id="run-sticker-overlay-photo-input"
              type="file"
              accept="image/*"
              className="sr-only"
              data-testid="overlay-photo-input"
              onChange={onPhotoChange}
            />
            <div className="mt-2.5 flex items-center gap-2">
              <span className="w-[44px] shrink-0 text-[11px] font-extrabold text-slate-700">{sr.labelPhoto}</span>
              <label
                htmlFor="run-sticker-overlay-photo-input"
                data-testid="overlay-photo-pick"
                className="shrink-0 cursor-pointer rounded-xl border border-sky-200 bg-white px-2.5 py-1.5 text-[11.5px] font-extrabold text-blue-700 hover:bg-blue-50"
              >
                📷 {photoBusy ? sr.photoLoading : photo ? sr.photoChange : sr.photoSelect}
              </label>
              <div className="grid min-w-0 flex-1 grid-cols-3 gap-1">
                {OVERLAY_FRAME_RATIOS.map((r) => {
                  const on = frameRatio === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      data-testid={`overlay-ratio-${r.id}`}
                      aria-pressed={on}
                      title={
                        locale === "en"
                          ? r.id === "original"
                            ? sr.ratioOriginalHint
                            : r.id === "4:5"
                              ? sr.ratio45Hint
                              : sr.ratio916Hint
                          : r.hint
                      }
                      onClick={() => {
                        setFrameRatio(r.id);
                        setMessage(null);
                      }}
                      className={`rounded-xl border px-1 py-1.5 text-[11.5px] font-extrabold transition-colors ${
                        on
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-slate-200 bg-white text-slate-600 hover:border-blue-200"
                      }`}
                    >
                      {locale === "en" && r.id === "original" ? sr.ratioOriginal : r.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {photo ? (
              <>
                <div className="mt-2 flex items-center gap-2">
                  <span className="w-[44px] shrink-0 text-[11px] font-extrabold text-slate-700">{sr.labelScrim}</span>
                  <button
                    type="button"
                    data-testid="overlay-scrim-toggle"
                    aria-pressed={scrim}
                    onClick={() => {
                      setScrim((v) => !v);
                      setMessage(null);
                    }}
                    className={`min-w-0 flex-1 rounded-xl border px-2 py-1.5 text-[11.5px] font-extrabold transition-colors ${
                      scrim
                        ? "border-blue-500 bg-blue-50 text-blue-700"
                        : "border-slate-200 bg-white text-slate-600 hover:border-blue-200"
                    }`}
                  >
                    {formatMessage(sr.scrimToggle, { state: scrim ? "ON" : "OFF" })}
                  </button>
                  <button
                    type="button"
                    data-testid="overlay-reset"
                    onClick={resetPlacement}
                    className="shrink-0 rounded-xl border border-sky-200 bg-white px-2.5 py-1.5 text-[11.5px] font-extrabold text-blue-700 hover:bg-blue-50"
                  >
                    {sr.resetPosition}
                  </button>
                </div>

                <div className="mt-2 flex items-center gap-2">
                  <span className="w-[44px] shrink-0 text-[11px] font-extrabold text-slate-700">{sr.labelSize}</span>
                  <input
                    type="range"
                    min={Math.round(OVERLAY_SCALE_MIN * 100)}
                    max={Math.round(OVERLAY_SCALE_MAX * 100)}
                    step={1}
                    value={Math.round(scale * 100)}
                    data-testid="overlay-scale"
                    aria-label={sr.scaleAria}
                    onChange={(e) => setScale(clampOverlayScale(Number(e.target.value) / 100))}
                    className="h-1.5 min-w-0 flex-1 cursor-pointer accent-blue-600"
                  />
                  <span
                    data-testid="overlay-scale-value"
                    className="w-[42px] shrink-0 text-right text-[12px] font-extrabold text-slate-700 tabular-nums"
                  >
                    {Math.round(scale * 100)}%
                  </span>
                </div>
              </>
            ) : null}
          </div>
        ) : null}

        {/* 스타일 토글 — 텍스트 테마 */}
        <div className="mt-2 flex items-center gap-2">
          <span className="w-[44px] shrink-0 text-[11px] font-extrabold text-slate-700">{sr.labelText}</span>
          <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5">
            {STICKER_TEXT_THEMES.map((t) => {
              const on = theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`sticker-theme-${t.id}`}
                  aria-pressed={on}
                  title={
                    locale === "en" ? (t.id === "white" ? sr.themeWhiteHint : sr.themeBlackHint) : t.hint
                  }
                  onClick={() => {
                    setTheme(t.id);
                    setMessage(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-[12px] font-extrabold transition-colors ${
                    on
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-slate-200 bg-white text-slate-600 hover:border-blue-200"
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 rounded-full border ${
                      t.id === "white" ? "border-slate-300 bg-white" : "border-slate-800 bg-slate-900"
                    }`}
                  />
                  {locale === "en" ? (t.id === "white" ? sr.themeWhite : sr.themeBlack) : t.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* 스타일 토글 — 포인트 컬러 */}
        <div className="mt-1.5 flex items-center gap-2">
          <span className="w-[44px] shrink-0 text-[11px] font-extrabold text-slate-700">{sr.labelAccent}</span>
          <div className="grid min-w-0 flex-1 grid-cols-3 gap-1.5">
            {STICKER_ACCENTS.map((a) => {
              const on = accent === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  data-testid={`sticker-accent-${a.id}`}
                  aria-pressed={on}
                  onClick={() => {
                    setAccent(a.id);
                    setMessage(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-[12px] font-extrabold transition-colors ${
                    on
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-slate-200 bg-white text-slate-600 hover:border-blue-200"
                  }`}
                >
                  <span
                    className="inline-block h-3 w-3 rounded-full ring-1 ring-black/10"
                    style={{ backgroundColor: a.color }}
                  />
                  {locale === "en"
                    ? a.id === "blue"
                      ? sr.accentBlue
                      : a.id === "orange"
                        ? sr.accentOrange
                        : sr.accentLime
                    : a.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* 하단 고정 액션 바 — 스크롤 영역 밖에 고정되어 저장·공유 버튼이 항상 보인다 */}
      </div>

      <div
        data-testid="sticker-action-bar"
        className="shrink-0 border-t border-sky-100 bg-white px-3.5 pt-2 pb-2.5"
      >
        {/* 액션 — 투명 스티커: 3종 / 사진에 붙이기: 사진 저장·공유 */}
        {mode === "sticker" ? (
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              data-testid="sticker-download"
              disabled={busy != null}
              onClick={onDownload}
              className="rounded-xl bg-blue-600 px-2 py-2 text-[12px] font-extrabold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-50"
            >
              {busy === "download" ? m.common.saving : sr.download}
            </button>
            <button
              type="button"
              data-testid="sticker-copy"
              disabled={busy != null}
              onClick={onCopy}
              className="rounded-xl border border-sky-200 bg-white px-2 py-2 text-[12px] font-extrabold text-blue-700 shadow-sm transition-colors hover:bg-blue-50 disabled:opacity-50"
            >
              {busy === "copy" ? sr.copying : sr.copy}
            </button>
            <button
              type="button"
              data-testid="sticker-share"
              disabled={busy != null}
              onClick={onShare}
              className="rounded-xl border border-sky-200 bg-white px-2 py-2 text-[12px] font-extrabold text-blue-700 shadow-sm transition-colors hover:bg-blue-50 disabled:opacity-50"
            >
              {busy === "share" ? sr.opening : sr.share}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="overlay-download"
              disabled={busy != null || !photo || photoBusy}
              onClick={onOverlayDownload}
              className="rounded-xl bg-blue-600 px-2 py-2 text-[12px] font-extrabold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-50"
            >
              {busy === "photo-download" ? m.common.saving : sr.savePhoto}
            </button>
            <button
              type="button"
              data-testid="overlay-share"
              disabled={busy != null || !photo || photoBusy}
              onClick={onOverlayShare}
              className="rounded-xl border border-sky-200 bg-white px-2 py-2 text-[12px] font-extrabold text-blue-700 shadow-sm transition-colors hover:bg-blue-50 disabled:opacity-50"
            >
              {busy === "photo-share" ? sr.opening : sr.share}
            </button>
          </div>
        )}

        <p
          data-testid="sticker-message"
          aria-live="polite"
          className="mt-1.5 min-h-[15px] text-center text-[11px] leading-snug font-bold text-blue-700"
        >
          {message}
        </p>
        <p className="mt-0.5 text-center text-[10.5px] font-semibold text-slate-400">
          {mode === "sticker" ? (
            <>
              {active.id === "mapPoster" ? sr.mapPosterPng : sr.transparentPng} · {STICKER_WIDTH}×{STICKER_HEIGHT} ·{" "}
              {stickerFileName(record.dateKey)}
            </>
          ) : (
            <>
              {overlayOut
                ? formatMessage(sr.photoComposite, { w: overlayOut.outW, h: overlayOut.outH, ratio: ratioLabel })
                : sr.photoSelectToSave}{" "}
              · {overlayFileName(record.dateKey)}
            </>
          )}
        </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
