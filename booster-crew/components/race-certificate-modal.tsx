"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import {
  canvasToCertPngBlob,
  preloadCertEmblem,
  renderRaceCertificate,
  type RaceCertPhotoRender,
} from "@/components/race-certificate-canvas";
import {
  CERT_DEFAULT_THEME,
  CERT_EVENTS,
  CERT_FORMATS,
  CERT_SAMPLE,
  CERT_THEMES,
  buildCertViewModel,
  calcCertPaceSeconds,
  certCustomEvent,
  certEventById,
  certEventFromDistanceKm,
  certFileName,
  certFormatById,
  certRankingHref,
  formatCertPace,
  parseCertTime,
  projectCertCourse,
  type CertFormatId,
  type CertThemeId,
} from "@/lib/race-certificate";
import {
  CERT_PHOTO_PLACEMENT_CENTER,
  CERT_PHOTO_ZOOM_DEFAULT,
  CERT_PHOTO_ZOOM_MAX,
  CERT_PHOTO_ZOOM_MIN,
  clampCertPhotoZoom,
  panCertPhoto,
  pinchCertPhotoZoom,
  type CertPhotoPlacement,
} from "@/lib/race-certificate-photo";
import { loadOverlayPhoto, type LoadedOverlayPhoto } from "@/lib/overlay-photo";

/**
 * 미리보기 체크보드 — CSS 배경일 뿐 실제 저장 PNG(canvas → toBlob)는 항상 완전 투명(α=0)이다.
 *  · 스티커 잉크가 화이트 → 다크 슬레이트 체크보드 (흰 글자가 밝은 배경에 묻히지 않게)
 *  · 스티커 잉크가 블랙 → 밝은 체크보드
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

export type RaceCertificatePrefill = {
  raceName?: string;
  dateKey?: string;
  eventId?: string;
  /** 대회 거리(km) — 프리셋(FULL/HALF/10K/5K/ULTRA)에 없으면 직접입력 칩이 생긴다 */
  eventKm?: number;
  finishTime?: string;
  runnerName?: string;
  bibNumber?: string;
  crewName?: string;
  /** 대회 코스 GPX — [[lat, lng, km], ...] (있으면 코스 라인 토글 활성) */
  courseGpx?: unknown;
  /** 모달 상단에 보여 줄 맥락 한 줄 (예: 대회명 · 날짜) */
  contextLabel?: string;
};

function resolveInitialEvent(prefill?: RaceCertificatePrefill): { id: string; customKm: number | null } {
  const km = Number(prefill?.eventKm ?? 0);
  if (Number.isFinite(km) && km > 0) {
    const preset = certEventFromDistanceKm(km);
    if (preset) return { id: preset.id, customKm: null };
    return { id: "custom", customKm: Math.round(km * 100) / 100 };
  }
  const id = String(prefill?.eventId ?? "");
  if (CERT_EVENTS.some((e) => e.id === id)) return { id, customKm: null };
  return { id: "full", customKm: null };
}

/**
 * 크루원 완주 기록증 카드 만들기 모달 — 인스타 자랑용 감성 디지털 기록증 (순수 클라이언트 Canvas · 비용 0)
 *
 *  · 3포맷: 9:16 STORY(1080×1920) · 4:5 FEED(1080×1350) · STICKER(투명 PNG 1080×1920 · α=0)
 *  · 5테마: 블루(기본) · 화이트 · 블랙 · 오렌지 · 라임
 *  · 비로그인도 직접 입력으로 체험 가능 — 대회명·종목·완주 기록만 있으면 기록증이 완성된다.
 *  · 평균 페이스 자동 계산 · 대회 GPX 코스 라인 삽입(선택) · PNG 저장 · Web Share · 공식랭킹 인증 1탭.
 *  · 사진 배경(선택) — 기존 러닝 스티커 「사진에 붙이기」와 같은 방식: 사진을 넣으면 3포맷 모두 사진 위에 기록증을 합성한다
 *    (끌어서 위치 · 두 손가락 핀치/슬라이더 크기 · 음영 · 가운데로 · 사진 빼기). 사진은 100% 클라이언트 Canvas 합성(업로드 없음).
 *    사진을 넣지 않으면 기존 그대로 — STICKER 는 배경 완전 투명 PNG(α=0).
 *  · createPortal(document.body) → 스크롤 위치와 무관하게 화면 정중앙 고정.
 */
export function RaceCertificateModal({
  open,
  onClose,
  prefill,
}: {
  open: boolean;
  onClose: () => void;
  prefill?: RaceCertificatePrefill;
}) {
  const initialEvent = useMemo(() => resolveInitialEvent(prefill), [prefill]);
  const coursePoints = useMemo(() => projectCertCourse(prefill?.courseGpx ?? null), [prefill]);

  const [format, setFormat] = useState<CertFormatId>("story");
  const [theme, setTheme] = useState<CertThemeId>(CERT_DEFAULT_THEME);
  const [raceName, setRaceName] = useState(prefill?.raceName ?? "");
  const [eventId, setEventId] = useState(initialEvent.id);
  const [customKm] = useState<number | null>(initialEvent.customKm);
  const [time, setTime] = useState(prefill?.finishTime ?? "");
  const [dateKey, setDateKey] = useState(prefill?.dateKey ?? "");
  const [runnerName, setRunnerName] = useState(prefill?.runnerName ?? "");
  const [bibNumber, setBibNumber] = useState(prefill?.bibNumber ?? "");
  const [crewName, setCrewName] = useState(prefill?.crewName ?? "");
  const [useCourse, setUseCourse] = useState(coursePoints.length >= 2);

  // 사진 배경(선택) — 기존 스티커 「사진에 붙이기」와 같은 방식 (100% 클라이언트 Canvas · 업로드 없음)
  const [photo, setPhoto] = useState<LoadedOverlayPhoto | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoZoom, setPhotoZoom] = useState(CERT_PHOTO_ZOOM_DEFAULT);
  const [photoPlacement, setPhotoPlacement] = useState<CertPhotoPlacement>(CERT_PHOTO_PLACEMENT_CENTER);
  const [photoScrim, setPhotoScrim] = useState(true);
  const [photoDragging, setPhotoDragging] = useState(false);

  const [busy, setBusy] = useState<null | "download" | "share">(null);
  const [message, setMessage] = useState<string | null>(null);
  const [emblemTick, setEmblemTick] = useState(0);
  const emblemReadyRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const photoRef = useRef<LoadedOverlayPhoto | null>(null);
  const photoZoomRef = useRef(CERT_PHOTO_ZOOM_DEFAULT);
  const photoPlacementRef = useRef<CertPhotoPlacement>(CERT_PHOTO_PLACEMENT_CENTER);
  const photoPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const photoDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const photoPinchRef = useRef<{
    d0: number;
    zoom0: number;
    midX: number;
    midY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const eventOptions = useMemo(() => {
    const list = [...CERT_EVENTS];
    if (customKm != null && !certEventFromDistanceKm(customKm)) list.push(certCustomEvent(customKm));
    return list;
  }, [customKm]);
  const eventDef = eventOptions.find((e) => e.id === eventId) ?? certEventById("full");

  const fmt = certFormatById(format);
  const themeDef = CERT_THEMES.find((t) => t.id === theme) ?? CERT_THEMES[0];
  const isSticker = fmt.transparent;

  const vm = useMemo(
    () =>
      buildCertViewModel({
        raceName,
        eventLabel: eventDef.label,
        eventKm: eventDef.km,
        dateKey,
        finishTime: time,
        runnerName,
        bibNumber,
        crewName,
        coursePoints,
        useCourse,
      }),
    [raceName, eventDef.label, eventDef.km, dateKey, time, runnerName, bibNumber, crewName, coursePoints, useCourse],
  );

  const timeSeconds = parseCertTime(time);
  const paceValue = formatCertPace(calcCertPaceSeconds(timeSeconds, eventDef.km));
  const hasPhoto = photo != null;

  // 캔버스에 넘길 사진 배경 옵션 — 사진이 없으면 null (기존 렌더 그대로)
  const photoRender = useMemo<RaceCertPhotoRender | null>(
    () =>
      photo
        ? {
            image: photo.bitmap,
            srcW: photo.width,
            srcH: photo.height,
            zoom: photoZoom,
            placement: photoPlacement,
            scrim: photoScrim,
          }
        : null,
    [photo, photoZoom, photoPlacement, photoScrim],
  );

  // 드래그·핀치 처리에서 바로 읽도록 최신값 동기화
  useEffect(() => {
    photoPlacementRef.current = photoPlacement;
  }, [photoPlacement]);
  useEffect(() => {
    photoZoomRef.current = photoZoom;
  }, [photoZoom]);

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

  // Esc 닫기 + 배경 스크롤 잠금
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose, busy]);

  // 미리보기 캔버스 — 포맷·테마·입력값·사진 배경이 바뀔 때마다 다시 그린다
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderRaceCertificate(canvas, { format, theme, vm, photo: photoRender });
    if (!emblemReadyRef.current) {
      void preloadCertEmblem().then(() => {
        emblemReadyRef.current = true;
        setEmblemTick((v) => v + 1);
      });
    }
  }, [open, format, theme, vm, emblemTick, photoRender]);

  const buildBlob = useCallback(async (): Promise<{ blob: Blob; fileName: string } | null> => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    // 엠블럼 이미지가 아직 안 왔으면 로드를 기다린 뒤 그려서 다운로드 PNG 에 엠블럼이 빠지지 않게 한다
    await preloadCertEmblem();
    emblemReadyRef.current = true;
    renderRaceCertificate(canvas, { format, theme, vm, photo: photoRender });
    const blob = await canvasToCertPngBlob(canvas);
    const fileName = certFileName({ raceName: vm.raceName, timeLabel: vm.timeLabel, format });
    return { blob, fileName };
  }, [format, theme, vm, photoRender]);

  async function onDownload() {
    if (busy) return;
    if (!vm.ready) {
      setMessage("대회명과 완주 기록을 입력하면 기록증을 저장할 수 있어요. (예: 3:14:22)");
      return;
    }
    setBusy("download");
    setMessage(null);
    try {
      const out = await buildBlob();
      if (!out) throw new Error("no canvas");
      triggerDownload(out.blob, out.fileName);
      setMessage(
        hasPhoto
          ? `사진 배경으로 합성한 PNG 를 저장했어요 (${fmt.width}×${fmt.height} · ${out.fileName})`
          : isSticker
            ? `투명 PNG 를 저장했어요 (배경 α=0 · ${fmt.width}×${fmt.height} · ${out.fileName})`
            : `기록증 PNG 를 저장했어요 (${fmt.width}×${fmt.height} · ${out.fileName})`,
      );
    } catch {
      setMessage("이미지 저장에 실패했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(null);
    }
  }

  async function onShare() {
    if (busy) return;
    if (!vm.ready) {
      setMessage("대회명과 완주 기록을 입력하면 공유할 수 있어요. (예: 3:14:22)");
      return;
    }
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
            title: "CrewOne 완주 기록증",
            text: `${vm.raceName} ${vm.eventLabel} · ${vm.timeLabel} 완주 기록증`,
          });
          setMessage("공유 창을 열었어요. 인스타 스토리·카톡으로 바로 자랑해 보세요.");
          return;
        } catch (err) {
          if ((err as Error)?.name === "AbortError") return;
          // 공유 실패 → 아래 다운로드 폴백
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

  function fillSample() {
    setRaceName(CERT_SAMPLE.raceName);
    setEventId(CERT_SAMPLE.eventId);
    setTime(CERT_SAMPLE.time);
    setDateKey(CERT_SAMPLE.dateKey);
    setRunnerName(CERT_SAMPLE.runnerName);
    setBibNumber(CERT_SAMPLE.bibNumber);
    setCrewName(CERT_SAMPLE.crewName);
    setMessage(null);
  }

  /* ── 사진 배경 — 업로드 · 드래그 · 핀치 · 크기 · 음영 ───────────── */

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
      setPhotoPlacement(CERT_PHOTO_PLACEMENT_CENTER);
      setPhotoZoom(CERT_PHOTO_ZOOM_DEFAULT);
    } catch {
      setMessage("사진을 불러오지 못했어요. 다른 사진으로 다시 시도해 주세요.");
    } finally {
      setPhotoBusy(false);
    }
  }

  function removePhoto() {
    applyPhoto(null);
    setPhotoPlacement(CERT_PHOTO_PLACEMENT_CENTER);
    setPhotoZoom(CERT_PHOTO_ZOOM_DEFAULT);
    photoPointersRef.current.clear();
    photoDragRef.current = null;
    photoPinchRef.current = null;
    setPhotoDragging(false);
    setMessage(null);
  }

  /** 사진 드래그 · 두 손가락 핀치 — pointer 이벤트는 미리보기에 캡처해 손가락이 밖으로 나가도 따라간다 (기존 스티커 「사진에 붙이기」와 같은 방식) */
  function onPreviewPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!photo) return;
    const el = previewRef.current;
    if (!el) return;
    photoPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* 포인터 캡처 미지원 — 무시 */
    }
    if (photoPointersRef.current.size === 1) {
      photoDragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originX: photoPlacementRef.current.x,
        originY: photoPlacementRef.current.y,
      };
      setPhotoDragging(true);
      e.preventDefault();
    } else if (photoPointersRef.current.size === 2) {
      const pts = [...photoPointersRef.current.values()];
      photoPinchRef.current = {
        d0: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        zoom0: photoZoomRef.current,
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
        originX: photoPlacementRef.current.x,
        originY: photoPlacementRef.current.y,
      };
      photoDragRef.current = null;
      setPhotoDragging(false);
    }
  }

  function onPreviewPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!photo || !photoPointersRef.current.has(e.pointerId)) return;
    photoPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const el = previewRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    // 화면 px → 기록증 프레임 px
    const kx = fmt.width / rect.width;
    const ky = fmt.height / rect.height;
    const pinch = photoPinchRef.current;
    if (pinch && photoPointersRef.current.size >= 2) {
      const pts = [...photoPointersRef.current.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const nextZoom = pinchCertPhotoZoom(pinch.zoom0, pinch.d0, d);
      setPhotoZoom(nextZoom);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      setPhotoPlacement(
        panCertPhoto({
          placement: { x: pinch.originX, y: pinch.originY },
          deltaX: (midX - pinch.midX) * kx,
          deltaY: (midY - pinch.midY) * ky,
          frameW: fmt.width,
          frameH: fmt.height,
          srcW: photo.width,
          srcH: photo.height,
          format,
          zoom: nextZoom,
        }),
      );
      return;
    }
    const drag = photoDragRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      setPhotoPlacement(
        panCertPhoto({
          placement: { x: drag.originX, y: drag.originY },
          deltaX: (e.clientX - drag.startX) * kx,
          deltaY: (e.clientY - drag.startY) * ky,
          frameW: fmt.width,
          frameH: fmt.height,
          srcW: photo.width,
          srcH: photo.height,
          format,
          zoom: photoZoomRef.current,
        }),
      );
    }
  }

  function onPreviewPointerEnd(e: React.PointerEvent<HTMLDivElement>) {
    photoPointersRef.current.delete(e.pointerId);
    if (photoPinchRef.current && photoPointersRef.current.size < 2) photoPinchRef.current = null;
    if (photoDragRef.current && photoDragRef.current.pointerId === e.pointerId) photoDragRef.current = null;
    if (photoPointersRef.current.size === 0) {
      photoDragRef.current = null;
      photoPinchRef.current = null;
      setPhotoDragging(false);
    }
  }

  if (!open) return null;
  if (typeof document === "undefined") return null;

  const rankingHref = certRankingHref({ eventId: eventDef.id, raceName, finishTime: time, dateKey });
  const fileName = certFileName({ raceName: vm.raceName, timeLabel: vm.timeLabel, format });

  return createPortal(
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/60 p-2.5 backdrop-blur-sm sm:p-4"
      onClick={onClose}
      role="presentation"
      data-testid="cert-modal"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="완주 기록증 카드 만들기"
        data-testid="cert-dialog"
        className="max-h-[96vh] w-full max-w-[940px] overflow-y-auto rounded-3xl bg-white p-3.5 shadow-2xl sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[16px] leading-tight font-extrabold tracking-tight text-slate-900">
              🏅 완주 기록증 카드
            </h2>
            <p className="mt-0.5 text-[11px] leading-snug font-semibold text-slate-500">
              대회 완주 기록으로 인스타 자랑용 기록증을 만들어요 · 로그인 없이도 바로 OK
            </p>
            {prefill?.contextLabel ? (
              <p className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[10.5px] font-extrabold text-blue-700">
                <span className="truncate">🏁 {prefill.contextLabel}</span>
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-testid="cert-sample-fill"
              onClick={fillSample}
              className="rounded-lg border border-sky-200 bg-white px-2 py-1 text-[10.5px] font-extrabold text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-50"
            >
              예시로 채우기
            </button>
            <button
              type="button"
              data-testid="cert-close"
              aria-label="닫기"
              className="rounded-xl px-2.5 py-1 text-[20px] leading-none text-slate-500 hover:bg-sky-50 hover:text-blue-700"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </div>

        {/* ① 포맷 3종 */}
        <div className="mt-3 grid grid-cols-3 gap-1.5" role="group" aria-label="기록증 포맷 선택">
          {CERT_FORMATS.map((f) => {
            const on = format === f.id;
            return (
              <button
                key={f.id}
                type="button"
                data-testid={`cert-format-${f.id}`}
                aria-pressed={on}
                data-active={on ? "true" : "false"}
                onClick={() => {
                  setFormat(f.id);
                  setMessage(null);
                }}
                className={`rounded-xl border px-1.5 py-1.5 text-center transition-colors ${
                  on
                    ? "border-blue-500 bg-blue-50 text-blue-700"
                    : "border-sky-100 bg-white text-slate-600 hover:border-sky-300"
                }`}
              >
                <span className="block text-[11px] leading-tight font-extrabold whitespace-nowrap">{f.name}</span>
                <span className="block text-[9.5px] leading-tight font-semibold text-slate-400">{f.sub}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 grid gap-3 md:grid-cols-[264px_minmax(0,1fr)] md:items-start lg:grid-cols-[300px_minmax(0,1fr)]">
          {/* ② 미리보기 + 테마 5종 */}
          <div className="mx-auto w-full max-w-[260px] md:sticky md:top-0 md:max-w-none">
            <div
              ref={previewRef}
              data-testid="cert-preview"
              data-preview-bg={isSticker ? (themeDef.stickerInk === "white" ? "dark" : "light") : hasPhoto ? "photo" : "poster"}
              data-photo-zoom={hasPhoto ? Math.round(photoZoom * 100) : undefined}
              data-photo-x={hasPhoto ? photoPlacement.x.toFixed(3) : undefined}
              data-photo-y={hasPhoto ? photoPlacement.y.toFixed(3) : undefined}
              onPointerDown={onPreviewPointerDown}
              onPointerMove={onPreviewPointerMove}
              onPointerUp={onPreviewPointerEnd}
              onPointerCancel={onPreviewPointerEnd}
              className={`relative mx-auto w-full max-w-[228px] overflow-hidden rounded-2xl ring-1 ring-slate-200 md:max-w-[272px] ${
                hasPhoto ? "cursor-grab touch-none select-none active:cursor-grabbing" : ""
              }`}
              style={{
                aspectRatio: `${fmt.width} / ${fmt.height}`,
                ...(isSticker
                  ? checkerStyle(themeDef.stickerInk === "white")
                  : { backgroundColor: themeDef.bgBottom }),
              }}
            >
              <canvas
                ref={canvasRef}
                width={fmt.width}
                height={fmt.height}
                className="block h-full w-full"
                data-testid="cert-canvas"
                aria-label={`${fmt.name} 완주 기록증 미리보기`}
              />
              {photoDragging ? (
                <div className="pointer-events-none absolute inset-x-0 bottom-1.5 text-center text-[10px] font-bold text-white/85">
                  끌어서 위치를 옮기는 중
                </div>
              ) : null}
            </div>
            <div
              data-testid="cert-file-info"
              className="mt-1.5 text-center text-[10.5px] leading-snug font-semibold text-slate-400"
            >
              {fmt.width}×{fmt.height} ·{" "}
              {hasPhoto
                ? "사진 배경 합성 PNG"
                : isSticker
                  ? "배경 완전 투명 PNG (α=0)"
                  : "PNG 포스터"}
            </div>

            <div className="mt-2 grid grid-cols-5 gap-1.5" role="group" aria-label="테마 포인트 선택">
              {CERT_THEMES.map((t) => {
                const on = theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    data-testid={`cert-theme-${t.id}`}
                    aria-pressed={on}
                    title={`${t.name} 테마`}
                    onClick={() => {
                      setTheme(t.id);
                      setMessage(null);
                    }}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-1 py-1.5 text-[10px] font-extrabold transition-colors ${
                      on
                        ? "border-blue-500 bg-blue-50 text-blue-700"
                        : "border-slate-200 bg-white text-slate-600 hover:border-blue-200"
                    }`}
                  >
                    <span
                      className="inline-block h-3.5 w-3.5 rounded-full ring-1 ring-black/10"
                      style={{ backgroundColor: t.swatch }}
                    />
                    {t.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* ③ 입력 + 액션 */}
          <div className="min-w-0 space-y-2.5">
            {/* ③-0 사진 배경(선택) — 기존 스티커 「사진에 붙이기」와 같은 방식 (사진은 기기 안에서만 합성) */}
            <div data-testid="cert-photo-panel" className="rounded-2xl border border-sky-100 bg-sky-50/60 p-2.5">
              <input
                id="cert-photo-input"
                type="file"
                accept="image/*"
                className="sr-only"
                data-testid="cert-photo-input"
                onChange={onPhotoChange}
              />
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="cert-photo-input"
                  data-testid="cert-photo-pick"
                  className="shrink-0 cursor-pointer rounded-xl border border-sky-200 bg-white px-2.5 py-1.5 text-[11.5px] font-extrabold text-blue-700 hover:bg-blue-50"
                >
                  📷 {photoBusy ? "사진 불러오는 중…" : hasPhoto ? "사진 바꾸기" : "사진 넣기"}
                </label>
                {hasPhoto ? (
                  <button
                    type="button"
                    data-testid="cert-photo-remove"
                    onClick={removePhoto}
                    className="shrink-0 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11.5px] font-extrabold text-slate-600 hover:border-slate-300"
                  >
                    사진 빼기
                  </button>
                ) : (
                  <span className="min-w-0 flex-1 text-right text-[10px] leading-tight font-semibold text-slate-400">
                    선택 · 사진은 기기 안에서만 합성
                  </span>
                )}
              </div>
              {hasPhoto ? (
                <>
                  <p className="mt-1.5 text-[10px] leading-tight font-semibold text-slate-400">
                    미리보기에서 사진을 끌어 위치를 옮기고, 두 손가락으로 크기를 조절해요.
                  </p>
                  <div className="mt-2 flex items-center gap-1.5">
                    <span className="w-[34px] shrink-0 text-[10.5px] font-extrabold text-slate-600">음영</span>
                    <button
                      type="button"
                      data-testid="cert-photo-scrim-toggle"
                      aria-pressed={photoScrim}
                      onClick={() => {
                        setPhotoScrim((v) => !v);
                        setMessage(null);
                      }}
                      className={`min-w-0 flex-1 rounded-xl border px-2 py-1.5 text-[11px] font-extrabold transition-colors ${
                        photoScrim
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-slate-200 bg-white text-slate-600 hover:border-blue-200"
                      }`}
                    >
                      어둡게 덮기 {photoScrim ? "ON" : "OFF"}
                    </button>
                    <button
                      type="button"
                      data-testid="cert-photo-reset"
                      onClick={() => {
                        setPhotoPlacement(CERT_PHOTO_PLACEMENT_CENTER);
                        setMessage(null);
                      }}
                      className="shrink-0 rounded-xl border border-sky-200 bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-blue-700 hover:bg-blue-50"
                    >
                      가운데로
                    </button>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <span className="w-[34px] shrink-0 text-[10.5px] font-extrabold text-slate-600">크기</span>
                    <input
                      type="range"
                      min={Math.round(CERT_PHOTO_ZOOM_MIN * 100)}
                      max={Math.round(CERT_PHOTO_ZOOM_MAX * 100)}
                      step={1}
                      value={Math.round(photoZoom * 100)}
                      data-testid="cert-photo-scale"
                      aria-label="사진 크기 조절"
                      onChange={(e) => setPhotoZoom(clampCertPhotoZoom(Number(e.target.value) / 100))}
                      className="h-1.5 min-w-0 flex-1 cursor-pointer accent-blue-600"
                    />
                    <span
                      data-testid="cert-photo-scale-value"
                      className="w-[38px] shrink-0 text-right text-[11.5px] font-extrabold text-slate-700 tabular-nums"
                    >
                      {Math.round(photoZoom * 100)}%
                    </span>
                  </div>
                </>
              ) : null}
            </div>

            <label className="block text-[11.5px] font-bold text-slate-600">
              대회명
              <input
                value={raceName}
                onChange={(e) => {
                  setRaceName(e.target.value);
                  setMessage(null);
                }}
                maxLength={48}
                placeholder="예: SEOUL MARATHON 2027 (영문 권장)"
                data-testid="cert-input-race"
                className="field mt-1 !py-2 !text-[13px]"
              />
            </label>

            <div>
              <span className="block text-[11.5px] font-bold text-slate-600">종목</span>
              <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="종목 선택">
                {eventOptions.map((e) => {
                  const on = eventId === e.id;
                  return (
                    <button
                      key={e.id}
                      type="button"
                      data-testid={`cert-event-${e.id}`}
                      aria-pressed={on}
                      onClick={() => setEventId(e.id)}
                      className={`rounded-xl border px-2.5 py-1.5 text-[11.5px] font-extrabold transition-colors ${
                        on
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-sky-100 bg-white text-slate-600 hover:border-sky-300"
                      }`}
                    >
                      {e.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-[11.5px] font-bold text-slate-600">
                완주 기록 *
                <input
                  value={time}
                  onChange={(e) => {
                    setTime(e.target.value);
                    setMessage(null);
                  }}
                  placeholder="예: 3:14:22"
                  inputMode="numeric"
                  data-testid="cert-input-time"
                  className="field mt-1 !py-2 font-mono !text-[13px]"
                />
              </label>
              <label className="block text-[11.5px] font-bold text-slate-600">
                대회 날짜 (선택)
                <input
                  type="date"
                  value={dateKey}
                  onChange={(e) => setDateKey(e.target.value)}
                  data-testid="cert-input-date"
                  className="field mt-1 !py-2 !text-[13px]"
                />
              </label>
            </div>

            {/* 평균 페이스 자동 계산 */}
            <div
              data-testid="cert-auto-pace"
              className="flex flex-wrap items-center justify-between gap-1 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2 text-[11.5px] font-extrabold"
            >
              <span className="text-slate-500">
                평균 페이스{" "}
                <span data-testid="cert-auto-pace-value" className={paceValue ? "text-blue-600" : "text-slate-400"}>
                  {paceValue ? `${paceValue} /KM` : "기록 입력 시 자동 계산"}
                </span>
              </span>
              <span className="text-[10.5px] font-bold text-slate-400">
                {eventDef.label} · {eventDef.distanceLabel}
              </span>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-[11.5px] font-bold text-slate-600">
                러너 이름
                <input
                  value={runnerName}
                  onChange={(e) => setRunnerName(e.target.value)}
                  maxLength={28}
                  placeholder="예: HONG GILDONG"
                  data-testid="cert-input-name"
                  className="field mt-1 !py-2 !text-[13px] uppercase"
                />
              </label>
              <label className="block text-[11.5px] font-bold text-slate-600">
                배번 (선택)
                <input
                  value={bibNumber}
                  onChange={(e) => setBibNumber(e.target.value)}
                  maxLength={12}
                  placeholder="예: 1225"
                  data-testid="cert-input-bib"
                  className="field mt-1 !py-2 !text-[13px]"
                />
              </label>
              <label className="block text-[11.5px] font-bold text-slate-600 sm:col-span-2">
                크루명 (선택)
                <input
                  value={crewName}
                  onChange={(e) => setCrewName(e.target.value)}
                  maxLength={28}
                  placeholder="예: RUNNING CREW"
                  data-testid="cert-input-crew"
                  className="field mt-1 !py-2 !text-[13px] uppercase"
                />
              </label>
            </div>

            {coursePoints.length >= 2 ? (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-sky-100 bg-white px-3 py-2 text-[11.5px] font-extrabold text-slate-700">
                <input
                  type="checkbox"
                  checked={useCourse}
                  onChange={(e) => setUseCourse(e.target.checked)}
                  data-testid="cert-input-course"
                  className="h-4 w-4 accent-blue-600"
                />
                대회 코스 라인 넣기
                <span className="text-[10.5px] font-semibold text-slate-400">이 대회 GPX 코스를 미니멀 라인으로</span>
              </label>
            ) : null}

            {/* 액션 3종 */}
            <div className="grid gap-1.5 sm:grid-cols-3">
              <button
                type="button"
                data-testid="cert-download"
                disabled={busy != null}
                onClick={() => void onDownload()}
                className="rounded-xl bg-blue-600 px-2 py-2.5 text-[12.5px] font-extrabold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-50"
              >
                {busy === "download" ? "저장 중…" : "⬇ PNG 저장"}
              </button>
              <button
                type="button"
                data-testid="cert-share"
                disabled={busy != null}
                onClick={() => void onShare()}
                className="rounded-xl border border-sky-200 bg-white px-2 py-2.5 text-[12.5px] font-extrabold text-blue-700 shadow-sm transition-colors hover:bg-blue-50 disabled:opacity-50"
              >
                {busy === "share" ? "여는 중…" : "📤 공유하기"}
              </button>
              <Link
                href={rankingHref}
                data-testid="cert-ranking-link"
                onClick={onClose}
                className="inline-flex items-center justify-center rounded-xl border border-sky-200 bg-white px-2 py-2.5 text-center text-[12.5px] font-extrabold text-blue-700 shadow-sm transition-colors hover:bg-blue-50"
              >
                🏆 공식랭킹 인증하러 가기
              </Link>
            </div>

            <p
              data-testid="cert-message"
              aria-live="polite"
              className="min-h-[15px] text-center text-[11px] leading-snug font-bold text-blue-700 sm:text-left"
            >
              {message}
            </p>
            <p className="text-center text-[10.5px] font-semibold text-slate-400 sm:text-left">
              {hasPhoto ? "사진 배경 합성 PNG" : isSticker ? "완전 투명 PNG (α=0)" : "미니멀 포스터 PNG"} · {fmt.width}×{fmt.height} · {fileName}
              {!vm.ready ? " · 대회명과 완주 기록을 입력하면 완성!" : ""}
            </p>
            <p className="text-[10px] leading-relaxed text-slate-400">
              평균 페이스는 완주 기록 ÷ 종목 거리로 자동 계산돼요. 이미지 안 문구는 영문 기준으로 디자인됐어요.
            </p>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * 「🏅 완주 기록증 만들기」 버튼 + 모달 — /live 상단 등에서 비로그인도 바로 체험.
 *  · hint 를 주면 「제목 + 보조 설명 + ›」 2줄 카드형 버튼으로 그린다 (사진 배경 합성 가치를 한눈에).
 */
export function RaceCertificateLauncher({
  prefill,
  label = "🏅 완주 기록증 만들기",
  hint,
  className,
  testId = "live-cert-launcher",
}: {
  prefill?: RaceCertificatePrefill;
  label?: ReactNode;
  hint?: ReactNode;
  className?: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-testid={testId}
        onClick={() => setOpen(true)}
        className={
          className ??
          "btn-ghost shrink-0 !px-3.5 !py-2 !text-[12.5px] whitespace-nowrap sm:!px-4 sm:!py-2.5 sm:!text-[13px]"
        }
      >
        {hint ? (
          <span className="flex w-full items-center justify-between gap-2">
            <span className="min-w-0">
              <span className="block text-[13px] leading-tight font-extrabold text-blue-700">{label}</span>
              <span className="mt-0.5 block text-[10.5px] leading-snug font-semibold text-slate-500">{hint}</span>
            </span>
            <span aria-hidden="true" className="shrink-0 text-[18px] leading-none font-bold text-blue-500">
              ›
            </span>
          </span>
        ) : (
          label
        )}
      </button>
      {open ? (
        <RaceCertificateModal key={prefill?.raceName ?? "free"} open onClose={() => setOpen(false)} prefill={prefill} />
      ) : null}
    </>
  );
}
