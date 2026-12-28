"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  renderMonthlySharePhotoComposite,
  renderMonthlyShareSticker,
  type MonthlyShareRenderOptions,
} from "@/components/monthly-share-canvas";
import {
  canvasToStickerExportBlob,
  canvasToStickerPngBlob,
  preloadRunStickerEmblem,
} from "@/components/run-sticker-canvas";
import {
  MONTHLY_SHARE_TEMPLATES,
  buildMonthlyShare,
  listShareMonths,
  monthlyOverlayFileName,
  monthlyShareFileName,
  monthlyShareTemplateById,
  neighborShareMonths,
  type MonthlyShareRecordLike,
  type MonthlyShareTemplateId,
} from "@/lib/monthly-share";
import {
  STICKER_ACCENTS,
  STICKER_DEFAULT_ACCENT,
  STICKER_HEIGHT,
  STICKER_TEXT_THEMES,
  STICKER_WIDTH,
  type StickerAccentId,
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
  overlayFrameRatioById,
  overlayPhotoAspect,
  overlayScrimCss,
  type OverlayFrameRatioId,
  type OverlayPlacement,
} from "@/lib/run-sticker-overlay";

/** 미리보기 체크보드 — CSS 배경일 뿐 실제 저장 PNG(canvas → toBlob)는 항상 완전 투명(α=0)이다 */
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
  bitmap: CanvasImageSource;
  width: number;
  height: number;
  url: string;
  release: () => void;
};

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

type ShareMode = "sticker" | "overlay";

/**
 * /me — 월 마일리지 공유 스튜디오 (모달)
 *  · 선택한 월(기본: 현재 KST 월)의 개인 러닝 기록을 원거리 100% 그대로 합산한 월간 카드·투명 스티커.
 *  · 템플릿 4종(Month Stack · Big Number · Arc Ring · Story Bar) × 텍스트 테마(화이트/블랙) ×
 *    포인트 컬러(블루 기본 · 오렌지 · 라임) × 이전/다음 달(데이터 있는 달) 전환.
 *  · 투명 PNG 저장(1080×1920) · 클립보드 복사 · Web Share 공유 · 사진에 붙이기(오버레이) 합성.
 */
export function MonthlyShareModal({
  open,
  records,
  defaultMonthKey,
  memberName,
  onClose,
}: {
  open: boolean;
  records: readonly MonthlyShareRecordLike[];
  /** 기본 선택 월 — 현재 KST 월(YYYY-MM) */
  defaultMonthKey: string;
  memberName?: string;
  onClose: () => void;
}) {
  const [monthKey, setMonthKey] = useState(defaultMonthKey);
  const [mode, setMode] = useState<ShareMode>("sticker");
  const [template, setTemplate] = useState<MonthlyShareTemplateId>("monthStack");
  const [theme, setTheme] = useState<StickerTextThemeId>("white");
  const [accent, setAccent] = useState<StickerAccentId>(STICKER_DEFAULT_ACCENT);
  const [busy, setBusy] = useState<null | "download" | "copy" | "share" | "photo-download" | "photo-share">(null);
  const [message, setMessage] = useState<string | null>(null);
  // 사진에 붙이기 상태 (100% 클라이언트 Canvas · 업로드 없음)
  const [photo, setPhoto] = useState<LoadedOverlayPhoto | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [frameRatio, setFrameRatio] = useState<OverlayFrameRatioId>(OVERLAY_DEFAULT_FRAME_RATIO);
  const [placement, setPlacement] = useState<OverlayPlacement>(OVERLAY_PLACEMENT_CENTER);
  const [scale, setScale] = useState(OVERLAY_SCALE_DEFAULT);
  const [scrim, setScrim] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [stageWrap, setStageWrap] = useState({ w: 0, h: 0 });
  const [emblemVersion, setEmblemVersion] = useState(0);

  const emblemReadyRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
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

  const months = useMemo(
    () => listShareMonths(records, { includeMonthKey: defaultMonthKey }),
    [records, defaultMonthKey],
  );
  const summary = useMemo(() => buildMonthlyShare(records, monthKey), [records, monthKey]);
  const nav = useMemo(() => neighborShareMonths(months, monthKey), [months, monthKey]);
  const tplDef = monthlyShareTemplateById(template);
  const canExport = summary.runCount > 0;

  // 모달은 부모가 열림 상태에서만 마운트한다 — 열릴 때마다 기본 월·템플릿으로 새로 시작한다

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

  // 사진 ObjectURL · ImageBitmap 정리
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

  useEffect(() => {
    placementRef.current = placement;
  }, [placement]);
  useEffect(() => {
    scaleRef.current = scale;
  }, [scale]);

  // 투명 스티커 미리보기 렌더
  useEffect(() => {
    if (!open || mode !== "sticker") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderMonthlyShareSticker(canvas, { summary, template, theme, accent });
    if (!emblemReadyRef.current) {
      void preloadRunStickerEmblem().then(() => {
        emblemReadyRef.current = true;
        setEmblemVersion((v) => v + 1);
      });
    }
  }, [open, mode, summary, template, theme, accent, emblemVersion]);

  // 사진에 붙이기 — 무대 실측 크기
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

  // 사진에 붙이기 — 사진 위 스티커 레이어 렌더
  const hasPhoto = photo != null;
  useEffect(() => {
    if (!open || mode !== "overlay" || !hasPhoto) return;
    const canvas = overlayStickerRef.current;
    if (!canvas) return;
    renderMonthlyShareSticker(canvas, { summary, template, theme, accent });
    if (!emblemReadyRef.current) {
      void preloadRunStickerEmblem().then(() => {
        emblemReadyRef.current = true;
        setEmblemVersion((v) => v + 1);
      });
    }
  }, [open, mode, hasPhoto, summary, template, theme, accent, emblemVersion]);

  const stickerOptions = useCallback(
    (): MonthlyShareRenderOptions => ({ summary, template, theme, accent }),
    [summary, template, theme, accent],
  );

  const buildBlob = useCallback(async (): Promise<{ blob: Blob; fileName: string } | null> => {
    if (!canExport) return null;
    const canvas = canvasRef.current;
    if (!canvas) return null;
    await preloadRunStickerEmblem();
    emblemReadyRef.current = true;
    renderMonthlyShareSticker(canvas, stickerOptions());
    const blob = await canvasToStickerPngBlob(canvas);
    return { blob, fileName: monthlyShareFileName(monthKey) };
  }, [canExport, monthKey, stickerOptions]);

  async function onDownload() {
    if (busy || !canExport) return;
    setBusy("download");
    setMessage(null);
    try {
      const out = await buildBlob();
      if (!out) throw new Error("no canvas");
      triggerDownload(out.blob, out.fileName);
      setMessage(`투명 PNG 를 저장했어요 (${STICKER_WIDTH}×${STICKER_HEIGHT} · ${out.fileName})`);
    } catch {
      setMessage("이미지 저장에 실패했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(null);
    }
  }

  async function onCopy() {
    if (busy || !canExport) return;
    setBusy("copy");
    setMessage(null);
    try {
      const out = await buildBlob();
      if (!out) throw new Error("no canvas");
      const ClipboardItemCtor = typeof window !== "undefined" ? window.ClipboardItem : undefined;
      if (!ClipboardItemCtor || !navigator.clipboard?.write) {
        setMessage("이 브라우저는 이미지 복사가 지원되지 않아요. 다운로드를 이용해 주세요.");
        return;
      }
      await navigator.clipboard.write([new ClipboardItemCtor({ "image/png": out.blob })]);
      setMessage("이미지를 클립보드에 복사했어요. 카톡·인스타에 붙여넣어 보세요.");
    } catch {
      setMessage("이 브라우저는 이미지 복사가 지원되지 않아요. 다운로드를 이용해 주세요.");
    } finally {
      setBusy(null);
    }
  }

  async function onShare() {
    if (busy || !canExport) return;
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
          await navigator.share({
            files: [file],
            title: "CrewOne 월 마일리지",
            text: memberName
              ? `${memberName} · ${summary.titleKo} ${summary.totalKmText}km · ${summary.runCount}회`
              : `CrewOne · ${summary.titleKo} ${summary.totalKmText}km · ${summary.runCount}회`,
          });
          setMessage("공유 창을 열었어요. 인스타 스토리·카톡으로 바로 보내 보세요.");
          return;
        } catch (err) {
          if ((err as Error)?.name === "AbortError") return;
        }
      }
      triggerDownload(out.blob, out.fileName);
      setMessage("이 기기에서는 공유 API를 지원하지 않아 PNG 로 저장했어요.");
    } catch {
      setMessage("공유용 이미지를 만들지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(null);
    }
  }

  /* ── 사진에 붙이기(오버레이) 핸들러 ────────────────────────── */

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
    e.target.value = "";
    if (!file) return;
    setPhotoBusy(true);
    setMessage(null);
    try {
      const next = await loadOverlayPhoto(file);
      applyPhoto(next);
      setPlacement(OVERLAY_PLACEMENT_CENTER);
      setScale(OVERLAY_SCALE_DEFAULT);
    } catch {
      setMessage("사진을 불러오지 못했어요. 다른 사진으로 다시 시도해 주세요.");
    } finally {
      setPhotoBusy(false);
    }
  }

  function resetPlacement() {
    setPlacement(OVERLAY_PLACEMENT_CENTER);
    setMessage(null);
  }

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
      if (target && target.closest('[data-testid="monthly-overlay-sticker"]')) {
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
    if (!photo || !canExport) return null;
    await preloadRunStickerEmblem();
    emblemReadyRef.current = true;
    const canvas = document.createElement("canvas");
    const size = renderMonthlySharePhotoComposite(canvas, {
      photo: photo.bitmap,
      srcW: photo.width,
      srcH: photo.height,
      frameRatio,
      placement,
      scale,
      scrim,
      sticker: stickerOptions(),
    });
    if (size.outW <= 0 || size.outH <= 0) return null;
    const exported = await canvasToStickerExportBlob(canvas);
    const isJpeg = exported.blob.type === "image/jpeg";
    return {
      blob: exported.blob,
      fileName: monthlyOverlayFileName(monthKey, isJpeg ? "jpg" : "png"),
      outW: exported.width,
      outH: exported.height,
    };
  }, [photo, canExport, frameRatio, placement, scale, scrim, monthKey, stickerOptions]);

  async function onOverlayDownload() {
    if (busy || !photo || photoBusy || !canExport) return;
    setBusy("photo-download");
    setMessage(null);
    try {
      const out = await buildOverlayBlob();
      if (!out) throw new Error("no canvas");
      triggerDownload(out.blob, out.fileName);
      setMessage(`사진 위에 월간 카드를 얹어 저장했어요 (${out.outW}×${out.outH} · ${out.fileName})`);
    } catch {
      setMessage("사진 저장에 실패했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(null);
    }
  }

  async function onOverlayShare() {
    if (busy || !photo || photoBusy || !canExport) return;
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
          await navigator.share({
            files: [file],
            title: "CrewOne 월 마일리지",
            text: memberName
              ? `${memberName} · ${summary.titleKo} ${summary.totalKmText}km 사진 카드`
              : `CrewOne · ${summary.titleKo} ${summary.totalKmText}km 사진 카드`,
          });
          setMessage("공유 창을 열었어요. 인스타 스토리·카톡으로 바로 보내 보세요.");
          return;
        } catch (err) {
          if ((err as Error)?.name === "AbortError") return;
        }
      }
      triggerDownload(out.blob, out.fileName);
      setMessage("이 기기에서는 공유 API를 지원하지 않아 사진으로 저장했어요.");
    } catch {
      setMessage("공유용 사진을 만들지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(null);
    }
  }

  function switchMonth(next: string | null) {
    if (!next || next === monthKey) return;
    setMonthKey(next);
    setMessage(null);
  }

  function switchMode(next: ShareMode) {
    if (next === mode) return;
    setMessage(null);
    setDragging(false);
    pointersRef.current.clear();
    dragRef.current = null;
    pinchRef.current = null;
    setMode(next);
  }

  if (!open) return null;
  if (typeof document === "undefined") return null;

  const stageAspect = photo ? overlayPhotoAspect(photo.width, photo.height, frameRatio) : 4 / 5;
  const stageBox = fitOverlayStage(stageWrap.w, stageWrap.h, stageAspect);
  const overlayOut = photo ? computeOverlayOutput(photo.width, photo.height, frameRatio) : null;
  const scrimStyle = overlayScrimCss();
  const ratioLabel = overlayFrameRatioById(frameRatio).label;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
      data-testid="monthly-share-modal"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="월 마일리지 공유"
        data-testid="monthly-share-dialog"
        className="flex max-h-[95dvh] w-full max-w-[420px] flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
      <div data-testid="monthly-share-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3.5 pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[15px] leading-tight font-extrabold tracking-tight text-slate-900">
              📅 월 마일리지 공유
            </h2>
            <p className="mt-0.5 text-[11px] leading-snug font-semibold text-slate-500">
              이 달 기록을 원거리 100% 그대로 합산한 월간 카드 · 투명 스티커
            </p>
          </div>
          <button
            type="button"
            data-testid="monthly-share-close"
            aria-label="닫기"
            className="shrink-0 rounded-xl px-2.5 py-0.5 text-[20px] leading-none text-slate-500 hover:bg-sky-50 hover:text-blue-700"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        {/* 월 전환 — 데이터 있는 달만 이동 */}
        <div
          data-testid="monthly-share-month-nav"
          className="mt-2 grid grid-cols-[38px_1fr_38px] items-center gap-1 rounded-2xl bg-sky-50 p-1"
        >
          <button
            type="button"
            data-testid="monthly-share-prev"
            aria-label="이전 달"
            disabled={!nav.older}
            onClick={() => switchMonth(nav.older)}
            className="h-9 rounded-xl bg-white text-[18px] leading-none font-extrabold text-blue-700 shadow-sm ring-1 ring-sky-100 disabled:cursor-not-allowed disabled:opacity-35"
          >
            ‹
          </button>
          <div className="min-w-0 text-center">
            <div data-testid="monthly-share-month-label" className="text-[13.5px] leading-tight font-extrabold text-slate-900">
              {summary.titleKo}
            </div>
            <div data-testid="monthly-share-summary" className="truncate text-[10.5px] leading-snug font-semibold text-slate-500">
              {summary.totalKmText}km · {summary.runCount}회
              {summary.hasDuration ? ` · ${summary.durationText}` : ""}
              {summary.paceText ? ` · ${summary.paceText}` : ""}
            </div>
          </div>
          <button
            type="button"
            data-testid="monthly-share-next"
            aria-label="다음 달"
            disabled={!nav.newer}
            onClick={() => switchMonth(nav.newer)}
            className="h-9 rounded-xl bg-white text-[18px] leading-none font-extrabold text-blue-700 shadow-sm ring-1 ring-sky-100 disabled:cursor-not-allowed disabled:opacity-35"
          >
            ›
          </button>
        </div>

        {/* 모드 탭 — 투명 스티커 / 사진에 붙이기 */}
        <div
          role="tablist"
          aria-label="월간 공유 모드"
          data-testid="monthly-mode-tabs"
          className="mt-1.5 grid grid-cols-2 gap-1 rounded-2xl bg-sky-50 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "sticker"}
            data-testid="monthly-mode-sticker"
            onClick={() => switchMode("sticker")}
            className={`rounded-xl px-2 py-1.5 text-[12.5px] font-extrabold transition-colors ${
              mode === "sticker"
                ? "bg-white text-blue-700 shadow-sm ring-1 ring-sky-100"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            투명 스티커
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "overlay"}
            data-testid="monthly-mode-overlay"
            onClick={() => switchMode("overlay")}
            className={`rounded-xl px-2 py-1.5 text-[12.5px] font-extrabold transition-colors ${
              mode === "overlay"
                ? "bg-white text-blue-700 shadow-sm ring-1 ring-sky-100"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            사진에 붙이기
          </button>
        </div>

        {/* 미리보기 */}
        {mode === "sticker" ? (
          <div className="relative mt-2 flex items-center justify-center">
            <div
              className="relative aspect-[9/16] h-[min(42dvh,480px)] max-h-[calc(95dvh_-_405px)] w-auto max-w-full overflow-hidden rounded-2xl ring-1 ring-slate-200"
              style={checkerStyle(theme === "white")}
              data-preview-bg={theme === "white" ? "dark" : "light"}
              data-testid="monthly-share-preview"
            >
              <canvas
                ref={canvasRef}
                width={STICKER_WIDTH}
                height={STICKER_HEIGHT}
                className="block h-full w-full"
                data-testid="monthly-share-canvas"
                aria-label={`${tplDef.name} 월간 공유 스티커 미리보기`}
              />
            </div>
          </div>
        ) : (
          <div className="mt-2">
            <div
              ref={stageWrapRef}
              data-testid="monthly-overlay-stage-wrap"
              className="relative mx-auto flex w-full items-center justify-center"
              style={{ height: "min(40dvh, 380px)" }}
            >
              {photo ? (
                <div
                  ref={stageElRef}
                  data-testid="monthly-overlay-stage"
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
                    alt="첨부한 사진"
                    draggable={false}
                    data-testid="monthly-overlay-photo"
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                  />
                  {scrim ? (
                    <div
                      data-testid="monthly-overlay-scrim"
                      className="pointer-events-none absolute inset-x-0 bottom-0"
                      style={{ height: `${OVERLAY_SCRIM_HEIGHT_PCT}%`, background: scrimStyle }}
                    />
                  ) : null}
                  <canvas
                    ref={overlayStickerRef}
                    width={STICKER_WIDTH}
                    height={STICKER_HEIGHT}
                    data-testid="monthly-overlay-sticker"
                    aria-label={`${tplDef.name} 월간 스티커 — 끌어서 이동, 슬라이더로 크기 조절`}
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
                      끌어서 이동 · 두 손가락으로 크기
                    </div>
                  ) : null}
                </div>
              ) : (
                <label
                  htmlFor="monthly-overlay-photo-input"
                  data-testid="monthly-overlay-empty"
                  className="flex h-full max-h-[330px] w-full max-w-[280px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-sky-200 bg-sky-50/60 px-4 text-center"
                >
                  <span className="text-[28px] leading-none">🖼</span>
                  <span className="text-[13px] font-extrabold text-slate-800">러닝 사진을 불러와 주세요</span>
                  <span className="text-[11px] leading-snug font-semibold text-slate-500">
                    사진은 기기 안에서만 처리돼요 · 서버 업로드 없음
                  </span>
                  <span className="mt-1 rounded-xl bg-blue-600 px-3 py-1.5 text-[12px] font-extrabold text-white shadow-sm">
                    {photoBusy ? "불러오는 중…" : "📷 사진 선택"}
                  </span>
                </label>
              )}
            </div>
          </div>
        )}

        {/* 템플릿 선택 — 4종 컴팩트 세그먼트 탭 */}
        <div
          className="mt-2 grid grid-cols-4 gap-1 rounded-2xl bg-sky-50 p-1"
          data-testid="monthly-template-grid"
          role="tablist"
          aria-label="월간 템플릿 4종"
        >
          {MONTHLY_SHARE_TEMPLATES.map((t) => {
            const selected = template === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                data-testid={`monthly-template-${t.id}`}
                aria-selected={selected}
                onClick={() => {
                  setTemplate(t.id);
                  setMessage(null);
                }}
                className={`rounded-xl px-1 py-1.5 text-[10.5px] leading-tight font-extrabold whitespace-nowrap transition-colors ${
                  selected
                    ? "bg-white text-blue-700 shadow-sm ring-1 ring-sky-100"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {t.name}
              </button>
            );
          })}
        </div>
        <div className="mt-1 text-center">
          <div className="text-[12px] leading-tight font-extrabold text-slate-800" data-testid="monthly-template-name">
            {tplDef.name}
          </div>
          <div className="text-[10.5px] leading-snug font-semibold text-slate-500" data-testid="monthly-template-sub">
            {tplDef.sub}
          </div>
        </div>

        {!canExport ? (
          <p
            data-testid="monthly-empty-note"
            className="mt-1.5 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-center text-[11px] leading-snug font-bold text-amber-800"
          >
            {summary.titleKo}에는 기록이 없어요. 다른 달로 이동해 보세요.
          </p>
        ) : null}

        {/* 사진에 붙이기 — 사진·비율 · 음영 · 크기 */}
        {mode === "overlay" ? (
          <div data-testid="monthly-overlay-controls">
            <input
              id="monthly-overlay-photo-input"
              type="file"
              accept="image/*"
              className="sr-only"
              data-testid="monthly-overlay-photo-input"
              onChange={onPhotoChange}
            />
            <div className="mt-2.5 flex items-center gap-2">
              <span className="w-[44px] shrink-0 text-[11px] font-extrabold text-slate-700">사진</span>
              <label
                htmlFor="monthly-overlay-photo-input"
                data-testid="monthly-overlay-photo-pick"
                className="shrink-0 cursor-pointer rounded-xl border border-sky-200 bg-white px-2.5 py-1.5 text-[11.5px] font-extrabold text-blue-700 hover:bg-blue-50"
              >
                📷 {photoBusy ? "불러오는 중…" : photo ? "바꾸기" : "선택"}
              </label>
              <div className="grid min-w-0 flex-1 grid-cols-3 gap-1">
                {OVERLAY_FRAME_RATIOS.map((r) => {
                  const on = frameRatio === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      data-testid={`monthly-overlay-ratio-${r.id}`}
                      aria-pressed={on}
                      title={r.hint}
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
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {photo ? (
              <>
                <div className="mt-2 flex items-center gap-2">
                  <span className="w-[44px] shrink-0 text-[11px] font-extrabold text-slate-700">음영</span>
                  <button
                    type="button"
                    data-testid="monthly-overlay-scrim-toggle"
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
                    하단 배경 음영 {scrim ? "ON" : "OFF"}
                  </button>
                  <button
                    type="button"
                    data-testid="monthly-overlay-reset"
                    onClick={resetPlacement}
                    className="shrink-0 rounded-xl border border-sky-200 bg-white px-2.5 py-1.5 text-[11.5px] font-extrabold text-blue-700 hover:bg-blue-50"
                  >
                    위치 초기화
                  </button>
                </div>

                <div className="mt-2 flex items-center gap-2">
                  <span className="w-[44px] shrink-0 text-[11px] font-extrabold text-slate-700">크기</span>
                  <input
                    type="range"
                    min={Math.round(OVERLAY_SCALE_MIN * 100)}
                    max={Math.round(OVERLAY_SCALE_MAX * 100)}
                    step={1}
                    value={Math.round(scale * 100)}
                    data-testid="monthly-overlay-scale"
                    aria-label="스티커 크기"
                    onChange={(e) => setScale(clampOverlayScale(Number(e.target.value) / 100))}
                    className="h-1.5 min-w-0 flex-1 cursor-pointer accent-blue-600"
                  />
                  <span
                    data-testid="monthly-overlay-scale-value"
                    className="w-[42px] shrink-0 text-right text-[12px] font-extrabold text-slate-700 tabular-nums"
                  >
                    {Math.round(scale * 100)}%
                  </span>
                </div>
              </>
            ) : null}
          </div>
        ) : null}

        {/* 텍스트 테마 — 화이트(어두운 사진) / 블랙(밝은 사진) */}
        <div className="mt-2 flex items-center gap-2">
          <span className="w-[44px] shrink-0 text-[11px] font-extrabold text-slate-700">텍스트</span>
          <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5">
            {STICKER_TEXT_THEMES.map((t) => {
              const on = theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`monthly-theme-${t.id}`}
                  aria-pressed={on}
                  title={t.hint}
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
                  {t.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* 포인트 컬러 — 블루(기본) / 오렌지 / 라임 */}
        <div className="mt-1.5 flex items-center gap-2" data-testid="monthly-accent-row">
          <span className="w-[44px] shrink-0 text-[11px] font-extrabold text-slate-700">포인트</span>
          <div className="grid min-w-0 flex-1 grid-cols-3 gap-1.5">
            {STICKER_ACCENTS.map((a) => {
              const on = accent === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  data-testid={`monthly-accent-${a.id}`}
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
                  {a.name}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 하단 고정 액션 바 — 스크롤 영역 밖에 고정되어 어떤 높이에서도 저장·복사·공유 버튼이 보인다 */}
      <div
        data-testid="monthly-action-bar"
        className="shrink-0 border-t border-sky-100 bg-white px-3.5 pt-2 pb-2.5"
      >
          {mode === "sticker" ? (
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                data-testid="monthly-share-download"
                disabled={busy != null || !canExport}
                onClick={onDownload}
                className="rounded-xl bg-blue-600 px-2 py-2 text-[12px] font-extrabold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-50"
              >
                {busy === "download" ? "저장 중…" : "⬇ 다운로드"}
              </button>
              <button
                type="button"
                data-testid="monthly-share-copy"
                disabled={busy != null || !canExport}
                onClick={onCopy}
                className="rounded-xl border border-sky-200 bg-white px-2 py-2 text-[12px] font-extrabold text-blue-700 shadow-sm transition-colors hover:bg-blue-50 disabled:opacity-50"
              >
                {busy === "copy" ? "복사 중…" : "📋 복사"}
              </button>
              <button
                type="button"
                data-testid="monthly-share-share"
                disabled={busy != null || !canExport}
                onClick={onShare}
                className="rounded-xl border border-sky-200 bg-white px-2 py-2 text-[12px] font-extrabold text-blue-700 shadow-sm transition-colors hover:bg-blue-50 disabled:opacity-50"
              >
                {busy === "share" ? "여는 중…" : "📤 공유하기"}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid="monthly-overlay-download"
                disabled={busy != null || !photo || photoBusy || !canExport}
                onClick={onOverlayDownload}
                className="rounded-xl bg-blue-600 px-2 py-2 text-[12px] font-extrabold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-50"
              >
                {busy === "photo-download" ? "저장 중…" : "💾 사진 저장하기"}
              </button>
              <button
                type="button"
                data-testid="monthly-overlay-share"
                disabled={busy != null || !photo || photoBusy || !canExport}
                onClick={onOverlayShare}
                className="rounded-xl border border-sky-200 bg-white px-2 py-2 text-[12px] font-extrabold text-blue-700 shadow-sm transition-colors hover:bg-blue-50 disabled:opacity-50"
              >
                {busy === "photo-share" ? "여는 중…" : "📤 공유하기"}
              </button>
            </div>
          )}

          <p
            data-testid="monthly-share-message"
            aria-live="polite"
            className="mt-1.5 min-h-[15px] text-center text-[11px] leading-snug font-bold text-blue-700"
          >
            {message}
          </p>
          <p className="mt-0.5 text-center text-[10.5px] font-semibold text-slate-400">
            {mode === "sticker" ? (
              <>
                완전 투명 PNG · {STICKER_WIDTH}×{STICKER_HEIGHT} · {monthlyShareFileName(monthKey)}
              </>
            ) : (
              <>
                {overlayOut
                  ? `사진 합성 PNG · ${overlayOut.outW}×${overlayOut.outH} (${ratioLabel})`
                  : "사진 선택 후 저장"}{" "}
                · {monthlyOverlayFileName(monthKey)}
              </>
            )}
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
