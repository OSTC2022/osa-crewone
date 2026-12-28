"use client";

import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import {
  RUN_CHART_HEIGHT,
  RUN_CHART_WIDTH,
  RUN_DETAIL_MAP_ATTRIBUTION,
  RUN_DETAIL_MISSING_NOTE,
  RUN_DETAIL_NO_CHART_HINT,
  RUN_DETAIL_NO_CHART_TITLE,
  RUN_DETAIL_NO_LAPS_HINT,
  RUN_DETAIL_NO_LAPS_TITLE,
  RUN_DETAIL_ROUTE_PACE_NOTE,
  RUN_DETAIL_TABS,
  RUN_DETAIL_TONES,
  buildRunDetailViewModel,
  buildRunRouteLayout,
  buildRunRouteSegments,
  runRoutePaceColor,
  type RunDetailInput,
  type RunDetailSeriesChart,
  type RunDetailTone,
  type RunDetailViewModel,
} from "@/lib/run-detail";

/**
 * /me?tab=logs 「최근 러닝」 가민 커넥트 스타일 3장 카드 — 개요 | 랩타임 | 차트·통계
 *  · 크루원의 아이스 블루·화이트·포인트 블루 톤 (가민 검정 배경 복사 X)
 *  · 상단 세그먼트 탭 + 좌우 스와이프(터치/포인터) + 점 인디케이터로 3장 전환
 *  · 가민 실데이터(raw_payload · garmin_activities · garmin_activity_details)만 사용하고
 *    없는 값은 `-` 또는 안내 한 줄 (가짜 수치 금지)
 *  · 상세 슬라이드 안의 좌우 스와이프는 바깥 /me 2장 슬라이더로 전파되지 않게 stopPropagation
 */

const TONE_ORDER: RunDetailTone[] = ["fast", "steady", "slow"];
const TONE_SHORT: Record<RunDetailTone, string> = { fast: "빠름", steady: "비슷", slow: "느림" };

function chipLabel(r: RunDetailInput): string {
  const date = String(r.activity_date ?? "").slice(5, 10).replace("-", ".");
  const km = Number(r.distance_km ?? 0);
  const kmText = Number.isFinite(km) && km > 0 ? String(Math.round(km * 100) / 100) : "-";
  return `${date || "-"} · ${kmText}km`;
}

export function RunDetailCard({
  records,
  onOpenSticker,
}: {
  records: RunDetailInput[];
  /** 사진 = overlay(사진에 붙이기) · 공유 = sticker(투명 스티커) 모달을 이 기록으로 1탭 오픈 */
  onOpenSticker: (recordId: string, mode: "sticker" | "overlay") => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [slide, setSlide] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ pointerId: number; x: number; y: number; locked: "x" | "y" | null; dx: number } | null>(null);
  const suppressClick = useRef(false);

  const selected = records.find((r) => r.id === selectedId) ?? records[0];
  const vm = useMemo(() => (selected ? buildRunDetailViewModel(selected) : null), [selected]);

  if (!selected || !vm) return null;

  function go(next: number) {
    const clamped = Math.max(0, Math.min(RUN_DETAIL_TABS.length - 1, next));
    if (clamped === slide) return;
    setDir(clamped > slide ? 1 : -1);
    setSlide(clamped);
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    // 바깥 MeCardSlider(페이스표 ↔ 러닝 기록) 가 이 스와이프를 가로채지 않게 전파 중단
    e.stopPropagation();
    if (e.pointerType === "mouse" && e.button !== 0) return;
    drag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, locked: null, dx: 0 };
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.locked) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      d.locked = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
      if (d.locked === "x") {
        setDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* 포인터 캡처 미지원 환경 무시 */
        }
      }
    }
    if (d.locked !== "x") return;
    const atEdge = (slide === 0 && dx > 0) || (slide === RUN_DETAIL_TABS.length - 1 && dx < 0);
    const next = atEdge ? dx * 0.25 : dx;
    d.dx = next;
    setDragX(next);
  }

  function endDrag(e: ReactPointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    setDragging(false);
    setDragX(0);
    if (d.locked !== "x") return;
    if (Math.abs(d.dx) > 10) {
      suppressClick.current = true;
      window.setTimeout(() => {
        suppressClick.current = false;
      }, 80);
    }
    if (d.dx < -54) go(slide + 1);
    else if (d.dx > 54) go(slide - 1);
  }

  return (
    <section
      data-testid="run-detail-card"
      className="rounded-2xl border border-sky-100 bg-gradient-to-b from-white to-sky-50/50 p-3 shadow-[0_22px_48px_-36px_rgba(37,99,235,0.6)]"
    >
      <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-1.5">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-400 text-white">
            <IconActivity className="h-3.5 w-3.5" />
          </span>
          <h3 className="text-[14px] font-extrabold tracking-tight text-slate-900">최근 러닝</h3>
        </div>
        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[9.5px] font-extrabold text-blue-700 ring-1 ring-sky-100">
          가민 스타일 상세 카드
        </span>
      </div>

      {/* 기록 선택 칩 — 최근 기록부터 가로 스크롤 */}
      <div
        data-testid="run-detail-chips"
        role="group"
        aria-label="러닝 기록 선택"
        className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1.5"
      >
        {records.map((r, i) => {
          const active = r.id === selected.id;
          return (
            <button
              key={r.id}
              type="button"
              data-testid={`run-detail-chip-${i}`}
              data-record-id={r.id}
              aria-pressed={active}
              onClick={() => setSelectedId(r.id)}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[10.5px] font-extrabold whitespace-nowrap transition-colors ${
                active
                  ? "bg-blue-600 text-white shadow-sm"
                  : "border border-sky-100 bg-white text-slate-600 hover:border-blue-200 hover:text-blue-700"
              }`}
            >
              {chipLabel(r)}
            </button>
          );
        })}
      </div>

      {/* 세그먼트 탭 — 개요 | 랩타임 | 차트·통계 */}
      <div
        role="tablist"
        aria-label="최근 러닝 상세 카드 전환"
        data-testid="run-detail-tabs"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") {
            e.preventDefault();
            go(slide + 1);
            document.getElementById(`run-detail-tab-${Math.min(RUN_DETAIL_TABS.length - 1, slide + 1)}`)?.focus();
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            go(slide - 1);
            document.getElementById(`run-detail-tab-${Math.max(0, slide - 1)}`)?.focus();
          }
        }}
        className="grid grid-cols-3 gap-1 rounded-2xl border border-sky-100 bg-sky-100/70 p-1"
      >
        {RUN_DETAIL_TABS.map((t, i) => {
          const active = slide === i;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`run-detail-tab-${i}`}
              aria-selected={active}
              aria-controls={`run-detail-panel-${i}`}
              tabIndex={active ? 0 : -1}
              data-testid={`run-detail-tab-${t.id}`}
              onClick={() => go(i)}
              className={`min-w-0 truncate rounded-xl px-2 py-2 text-[12px] font-extrabold whitespace-nowrap transition-all ${
                active
                  ? "bg-white text-blue-700 shadow-[0_6px_16px_-12px_rgba(37,99,235,0.65)]"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* 3장 슬라이드 뷰포트 — 좌우 스와이프 */}
      <div
        data-testid="run-detail-viewport"
        className="mt-3 overflow-hidden"
        style={{ touchAction: "pan-y" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(e) => {
          if (suppressClick.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        <div
          key={`${selected.id}-${slide}`}
          role="tabpanel"
          id={`run-detail-panel-${slide}`}
          aria-labelledby={`run-detail-tab-${slide}`}
          data-testid={`run-detail-slide-${slide}`}
          data-slide-id={RUN_DETAIL_TABS[slide].id}
          className="will-change-transform"
          style={{
            transform: dragX !== 0 ? `translateX(${dragX}px)` : undefined,
            transition: dragging ? "none" : "transform 0.2s ease-out",
            animation:
              dragX === 0 && !dragging
                ? `${dir === 1 ? "me-card-in-right" : "me-card-in-left"} 0.24s cubic-bezier(0.22, 1, 0.36, 1) both`
                : undefined,
          }}
        >
          {slide === 0 ? (
            <OverviewSlide vm={vm} onOpenSticker={onOpenSticker} />
          ) : slide === 1 ? (
            <LapsSlide vm={vm} />
          ) : (
            <ChartsSlide vm={vm} />
          )}
        </div>
      </div>

      <div className="mt-3 flex items-center justify-center gap-2" data-testid="run-detail-dots">
        {RUN_DETAIL_TABS.map((t, i) => (
          <button
            key={t.id}
            type="button"
            aria-label={`${t.label} 카드 보기`}
            aria-pressed={slide === i}
            data-testid={`run-detail-dot-${i}`}
            onClick={() => go(i)}
            className={`h-2 rounded-full transition-all ${
              slide === i ? "w-5 bg-blue-600" : "w-2 bg-slate-300 hover:bg-slate-400"
            }`}
          />
        ))}
        <span className="ml-1 text-[10px] font-semibold text-slate-400">좌우로 넘겨 보세요</span>
      </div>
    </section>
  );
}

/* ── 1장 · 개요 ───────────────────────────────────────────── */

function OverviewSlide({
  vm,
  onOpenSticker,
}: {
  vm: RunDetailViewModel;
  onOpenSticker: (recordId: string, mode: "sticker" | "overlay") => void;
}) {
  const deviceCell = vm.stats.find((s) => s.key === "device");
  const deviceName = deviceCell?.available ? deviceCell.value : null;

  return (
    <div data-testid="run-detail-overview" className="space-y-3.5">
      {vm.hasRoute ? (
        <RunRouteMap vm={vm} />
      ) : (
        <div
          data-testid="run-detail-indoor-header"
          className="relative overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-blue-50 px-4 py-3.5"
        >
          <div className="pointer-events-none absolute -top-8 -right-8 h-24 w-24 rounded-full bg-sky-200/40 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-10 -left-6 h-24 w-24 rounded-full bg-cyan-200/40 blur-2xl" />
          <div className="relative flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-400 text-white shadow-[0_10px_22px_-12px_rgba(37,99,235,0.95)]">
              <IconActivity className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[12.5px] font-extrabold text-blue-700">{vm.headerLabel}</span>
                <span className="rounded-full bg-white/85 px-1.5 py-0.5 text-[9.5px] font-bold text-slate-500 ring-1 ring-sky-100">
                  GPS 경로 없음
                </span>
              </div>
            </div>
            <div className="shrink-0 rounded-xl bg-white/90 px-2.5 py-1.5 text-right ring-1 ring-sky-100">
              <div className="font-mono text-[15px] leading-none font-extrabold text-blue-600">
                {vm.distanceLabel}
                <span className="ml-0.5 text-[9.5px] font-bold text-slate-500">km</span>
              </div>
            </div>
          </div>
          <div className="relative mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-semibold text-slate-500">
            <span className="font-bold text-slate-600">{vm.dateLabel}</span>
            {deviceName ? <span className="text-slate-400">· {deviceName}</span> : null}
          </div>
          {vm.noRouteNote ? (
            <p className="relative mt-1 text-[10.5px] font-semibold text-slate-400">{vm.noRouteNote}</p>
          ) : null}
        </div>
      )}

      {/* 날짜·시간 · 제목 · 큰 거리 숫자 */}
      <div>
        {vm.hasRoute ? (
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] font-bold text-slate-500">
            <span>🏃 {vm.dateLabel}</span>
            {deviceName ? <span className="truncate text-slate-400">· {deviceName}</span> : null}
          </div>
        ) : null}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <h3
            data-testid="run-detail-title"
            className="text-[19px] leading-tight font-extrabold tracking-tight text-slate-900"
          >
            {vm.title}
          </h3>
          <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-extrabold text-blue-700 ring-1 ring-sky-100">
            {vm.sourceLabel === "파일 업로드" ? "📁" : "⌚"} {vm.sourceLabel}
          </span>
        </div>
        {vm.memo && vm.memo !== vm.title ? (
          <p className="mt-1 text-[11.5px] font-semibold text-slate-500">📝 {vm.memo}</p>
        ) : null}
      </div>

      <div className="flex items-end gap-1.5" data-testid="run-detail-distance">
        <span className="font-mono text-[42px] leading-none font-extrabold tracking-tight text-slate-900">
          {vm.distanceLabel}
        </span>
        <span className="pb-1 text-[15px] font-extrabold text-slate-500">km</span>
        <span className="ml-auto pb-1.5 text-[11px] font-semibold text-slate-400">거리</span>
      </div>

      {/* 2×2 핵심 지표 — 평균 심박수 · 평균 페이스 · 총 시간 · 총 칼로리 */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-3" data-testid="run-detail-core-stats">
        {vm.coreStats.map((c) => (
          <div key={c.key} data-testid={`run-detail-core-${c.key}`} className="border-t border-sky-100 pt-2.5">
            <div className="flex items-center gap-1.5">
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                  c.available ? "bg-sky-50 text-blue-600" : "bg-slate-50 text-slate-300"
                }`}
              >
                {c.key === "avgHr" ? (
                  <IconHeart className="h-3.5 w-3.5" />
                ) : c.key === "avgPace" ? (
                  <IconGauge className="h-3.5 w-3.5" />
                ) : c.key === "duration" ? (
                  <IconClock className="h-3.5 w-3.5" />
                ) : (
                  <IconFlame className="h-3.5 w-3.5" />
                )}
              </span>
              <span
                className={`font-mono text-[21px] leading-none font-extrabold whitespace-nowrap ${
                  c.available ? "text-slate-900" : "text-slate-300"
                }`}
              >
                {c.value}
              </span>
              {c.unit ? <span className="text-[11px] font-bold text-slate-500">{c.unit}</span> : null}
            </div>
            <div className="mt-1 text-[11px] font-semibold text-slate-500">{c.label}</div>
          </div>
        ))}
      </div>

      {/* 공유 · 사진 — 기존 스티커/사진 오버레이 모달로 1탭 연결 (아래 러닝 기록 목록 행과 같은 왼쪽 공유 · 오른쪽 사진 순서) */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          data-testid="run-detail-share-button"
          onClick={() => onOpenSticker(vm.id, "sticker")}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3 py-2.5 text-[13px] font-extrabold text-blue-700 shadow-sm transition hover:border-blue-300 hover:bg-sky-50 active:scale-[0.98]"
        >
          <IconShare className="h-4 w-4" /> 공유
        </button>
        <button
          type="button"
          data-testid="run-detail-photo-button"
          onClick={() => onOpenSticker(vm.id, "overlay")}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400 px-3 py-2.5 text-[13px] font-extrabold text-white shadow-[0_12px_24px_-14px_rgba(37,99,235,0.9)] transition hover:brightness-105 active:scale-[0.98]"
        >
          <IconPhoto className="h-4 w-4" /> 사진
        </button>
      </div>

      {vm.trainingEffect ? (
        <div
          data-testid="run-detail-training-effect"
          className="flex items-center gap-2 rounded-xl border border-sky-100 bg-sky-50/70 px-3 py-2 text-[11.5px] font-extrabold text-sky-800"
        >
          <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9.5px] text-white">훈련 효과</span>
          <span className="truncate">{vm.trainingEffect.text}</span>
        </div>
      ) : null}
    </div>
  );
}

/* ── GPS 경로 지도 — 실제 좌표 + OSM 무료 타일 + 페이스 색 ──── */

const MAP_W = 360;
const MAP_H = 176;

function RunRouteMap({ vm }: { vm: RunDetailViewModel }) {
  const layout = useMemo(
    () => buildRunRouteLayout(vm.routePoints, MAP_W, MAP_H, { padding: 22 }),
    [vm.routePoints],
  );
  const route = useMemo(
    () => (layout ? buildRunRouteSegments(layout.points, vm.laps) : { segments: [], hasPaceColor: false }),
    [layout, vm.laps],
  );
  if (!layout) return null;
  const first = layout.points[0];
  const last = layout.points[layout.points.length - 1];
  const legendGradient = `linear-gradient(90deg, ${runRoutePaceColor(0)}, ${runRoutePaceColor(0.5)}, ${runRoutePaceColor(1)})`;

  return (
    <div
      data-testid="run-detail-route-map"
      className="relative overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50 to-blue-50"
    >
      <svg
        viewBox={`0 0 ${MAP_W} ${MAP_H}`}
        className="pointer-events-none block h-auto w-full select-none"
        role="img"
        aria-label="러닝 GPS 경로 지도 — 페이스 색상"
      >
        <defs>
          <linearGradient id="runDetailMapTint" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#eff6ff" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#dbeafe" stopOpacity="0.34" />
          </linearGradient>
        </defs>
        {layout.tiles.map((t) => (
          <image
            key={`${t.z}-${t.x}-${t.y}`}
            href={t.url}
            x={t.dx}
            y={t.dy}
            width={layout.tileSize}
            height={layout.tileSize}
            preserveAspectRatio="none"
            opacity={0.94}
          />
        ))}
        <rect x={0} y={0} width={MAP_W} height={MAP_H} fill="url(#runDetailMapTint)" />
        {/* 코스 외곽 흰 테두리 → 페이스 색 코스 */}
        {route.segments.map((seg, i) => (
          <path
            key={`halo-${i}`}
            d={seg.d}
            fill="none"
            stroke="#ffffff"
            strokeWidth={6.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.9}
          />
        ))}
        {route.segments.map((seg, i) => (
          <path
            key={`line-${i}`}
            d={seg.d}
            fill="none"
            stroke={seg.color}
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        <circle cx={first.x} cy={first.y} r={5} fill="#ffffff" stroke="#2563eb" strokeWidth={2.2} />
        <circle cx={last.x} cy={last.y} r={5.2} fill="#2563eb" stroke="#ffffff" strokeWidth={2.2} />
      </svg>

      {route.hasPaceColor ? (
        <div className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1.5 rounded-full bg-white/92 px-2.5 py-1 shadow-sm ring-1 ring-sky-100 backdrop-blur-sm">
          <span className="text-[9.5px] font-extrabold text-slate-500">더 느림</span>
          <span className="h-1.5 w-16 rounded-full" style={{ background: legendGradient }} />
          <span className="text-[9.5px] font-extrabold text-blue-700">더 빠름</span>
        </div>
      ) : (
        <div className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-white/92 px-2.5 py-1 text-[9.5px] font-extrabold text-slate-500 shadow-sm ring-1 ring-sky-100">
          GPS 경로 · {vm.routePoints.length}포인트
        </div>
      )}
      {route.hasPaceColor ? (
        <div className="pointer-events-none absolute top-2 left-2 rounded-full bg-white/92 px-2 py-0.5 text-[9px] font-bold text-slate-500 shadow-sm ring-1 ring-sky-100">
          {RUN_DETAIL_ROUTE_PACE_NOTE}
        </div>
      ) : null}
      <div className="pointer-events-none absolute top-2 right-2 rounded-full bg-white/92 px-2 py-0.5 text-[8.5px] font-bold text-slate-400 shadow-sm ring-1 ring-sky-100">
        {RUN_DETAIL_MAP_ATTRIBUTION}
      </div>
    </div>
  );
}

/* ── 2장 · 랩타임 ─────────────────────────────────────────── */

function LapsSlide({ vm }: { vm: RunDetailViewModel }) {
  if (!vm.hasLaps || !vm.lapSummary) {
    return (
      <div
        data-testid="run-detail-laps-empty"
        className="rounded-2xl border border-dashed border-sky-200 bg-sky-50/50 px-4 py-9 text-center"
      >
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl bg-white text-blue-500 shadow-sm ring-1 ring-sky-100">
          <IconClock className="h-5 w-5" />
        </div>
        <p className="mt-2.5 text-[13px] font-extrabold text-slate-700">{RUN_DETAIL_NO_LAPS_TITLE}</p>
        <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">{RUN_DETAIL_NO_LAPS_HINT}</p>
      </div>
    );
  }
  const s = vm.lapSummary;
  return (
    <div data-testid="run-detail-laps" className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[14px] font-extrabold text-slate-900">랩타임 · 스플릿</div>
          <div className="mt-0.5 text-[11px] font-semibold text-slate-500">
            총 {s.count}랩{s.avgPaceLabel ? ` · 평균 ${s.avgPaceLabel}/km` : ""}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 pt-1">
          {TONE_ORDER.map((t) => (
            <span key={t} className="inline-flex items-center gap-1 text-[9.5px] font-bold text-slate-500">
              <span className="h-2 w-2 rounded-full" style={{ background: RUN_DETAIL_TONES[t].color }} />
              {TONE_SHORT[t]}
            </span>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2">
          <div className="text-[10px] font-bold text-slate-500">가장 빠른 랩</div>
          <div className="mt-0.5 font-mono text-[14px] leading-none font-extrabold text-blue-600">
            {s.fastest ? `${s.fastest.index}랩 · ${s.fastest.paceLabel}` : "-"}
          </div>
        </div>
        <div className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2">
          <div className="text-[10px] font-bold text-slate-500">가장 느린 랩</div>
          <div className="mt-0.5 font-mono text-[14px] leading-none font-extrabold text-teal-600">
            {s.slowest ? `${s.slowest.index}랩 · ${s.slowest.paceLabel}` : "-"}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between px-1 text-[10px] font-bold text-slate-400">
        <span>구간 · 페이스</span>
        <span>
          거리{vm.hasLapHr ? " · 심박" : ""}
          {vm.hasLapElevation ? " · 고도" : ""}
        </span>
      </div>

      <ol data-testid="run-detail-laps-table" className="space-y-1.5">
        {vm.laps.map((lap) => (
          <li
            key={lap.index}
            data-testid="run-detail-lap-row"
            data-lap-index={lap.index}
            data-tone={lap.tone}
            className="rounded-xl border border-sky-50 bg-white px-2.5 py-1.5"
          >
            <div className="flex items-center gap-2.5">
              <span
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10.5px] font-extrabold"
                style={{ background: lap.bg, color: lap.color }}
              >
                {lap.label}
                {lap.isPartial ? "*" : ""}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono text-[13px] leading-none font-extrabold" style={{ color: lap.color }}>
                    {lap.paceLabel}
                    <span className="ml-0.5 text-[9px] font-bold text-slate-400">/km</span>
                  </span>
                  <span className="font-mono text-[10.5px] font-bold text-slate-500">{lap.distanceLabel}</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-sky-50">
                  <div
                    data-testid="run-detail-lap-bar"
                    className="h-full rounded-full"
                    style={{ width: `${lap.barPct}%`, background: lap.color }}
                  />
                </div>
              </div>
              <div className="w-[56px] shrink-0 text-right">
                {vm.hasLapHr ? (
                  <div className="font-mono text-[11px] leading-tight font-bold text-slate-600">
                    {lap.avgHr != null ? lap.avgHr : "-"}
                    <span className="text-[8.5px] font-semibold text-slate-400"> bpm</span>
                  </div>
                ) : null}
                {vm.hasLapElevation ? (
                  <div className="font-mono text-[10px] leading-tight font-semibold text-slate-400">
                    {lap.elevationDiffM != null
                      ? `${lap.elevationDiffM > 0 ? "+" : ""}${lap.elevationDiffM} m`
                      : "-"}
                  </div>
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ol>

      {vm.laps.some((l) => l.isPartial) ? (
        <p className="px-1 text-[10px] text-slate-400">* 1km 미만 부분 랩</p>
      ) : null}
      <p className="px-1 text-[10px] leading-relaxed text-slate-400">
        막대가 길수록 빠른 구간이에요 · 색은 이 러닝 평균 페이스({s.avgPaceLabel ?? "-"}/km) 기준
      </p>
    </div>
  );
}

/* ── 3장 · 차트 · 통계 ────────────────────────────────────── */

function ChartsSlide({ vm }: { vm: RunDetailViewModel }) {
  const chart = vm.chart;
  return (
    <div data-testid="run-detail-charts" className="space-y-3">
      {chart && chart.pace ? (
        <div className="rounded-2xl border border-sky-100 bg-gradient-to-b from-sky-50/70 to-white p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[14px] font-extrabold text-slate-900">페이스 · 심박 추이</div>
            <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[9.5px] font-bold text-slate-500 ring-1 ring-sky-100">
              {chart.basisLabel}
            </span>
          </div>
          <ChartBlock
            chart={chart.pace}
            testId="run-detail-chart-pace"
            title="페이스"
            color="#2563eb"
            gradId="runDetailPaceFill"
            labels={{ min: "가장 빠름", avg: "평균", max: "가장 느림" }}
            unit="/km"
          />
          {chart.hr ? (
            <ChartBlock
              chart={chart.hr}
              testId="run-detail-chart-hr"
              title="심박"
              color="#0891b2"
              gradId="runDetailHrFill"
              labels={{ min: "최저", avg: "평균", max: "최고" }}
              unit="bpm"
            />
          ) : (
            <p className="mt-2.5 text-[10.5px] text-slate-400">이 기록엔 랩별 심박 데이터가 없어요.</p>
          )}
          <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
            가민 랩 평균값 기준 추이예요 · 초 단위 샘플 시계열은 아직 저장되지 않아요.
          </p>
        </div>
      ) : (
        <div
          data-testid="run-detail-chart-empty"
          className="rounded-2xl border border-dashed border-sky-200 bg-sky-50/50 px-4 py-7 text-center"
        >
          <p className="text-[12.5px] font-extrabold text-slate-700">{RUN_DETAIL_NO_CHART_TITLE}</p>
          <p className="mt-1 text-[11px] text-slate-500">{RUN_DETAIL_NO_CHART_HINT}</p>
        </div>
      )}

      <div className="flex items-center justify-between px-0.5">
        <div className="text-[13px] font-extrabold text-slate-900">상세 통계</div>
        <span className="text-[10px] font-semibold text-slate-400">가민 실데이터</span>
      </div>
      <dl data-testid="run-detail-stats-grid" className="grid grid-cols-2 gap-2">
        {vm.stats.map((st) => (
          <div
            key={st.key}
            data-testid={`run-detail-stat-${st.key}`}
            className={`rounded-xl border border-sky-100 bg-sky-50/40 px-3 py-2.5 ${st.wide ? "col-span-2" : ""}`}
          >
            <dt className="text-[10.5px] font-bold text-slate-500">{st.label}</dt>
            <dd className="mt-0.5 flex items-baseline gap-1">
              <span
                className={`truncate font-mono text-[15px] leading-tight font-extrabold ${
                  st.available ? "text-slate-900" : "text-slate-300"
                }`}
              >
                {st.value}
              </span>
              {st.unit ? <span className="shrink-0 text-[10px] font-bold text-slate-400">{st.unit}</span> : null}
            </dd>
            {st.sub ? <div className="mt-0.5 text-[9.5px] font-semibold text-slate-400">{st.sub}</div> : null}
          </div>
        ))}
      </dl>
      {vm.hasMissingStat ? (
        <p data-testid="run-detail-missing-note" className="px-1 text-[10px] leading-relaxed text-slate-400">
          {RUN_DETAIL_MISSING_NOTE}
        </p>
      ) : null}
    </div>
  );
}

function ChartBlock({
  chart,
  testId,
  title,
  color,
  gradId,
  labels,
  unit,
}: {
  chart: RunDetailSeriesChart;
  testId: string;
  title: string;
  color: string;
  gradId: string;
  labels: { min: string; avg: string; max: string };
  unit: string;
}) {
  const W = RUN_CHART_WIDTH;
  const H = RUN_CHART_HEIGHT;
  const suffix = unit === "/km" ? "/km" : ` ${unit}`;
  return (
    <div className="mt-2.5" data-testid={testId}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
        <span className="text-[11px] font-extrabold" style={{ color }}>
          {title}
        </span>
        <span className="text-[9.5px] font-semibold text-slate-500">
          {labels.min} <b className="font-mono text-slate-700">{chart.minLabel}{suffix}</b>
          {" · "}
          {labels.avg} <b className="font-mono text-slate-700">{chart.avgLabel}{suffix}</b>
          {" · "}
          {labels.max} <b className="font-mono text-slate-700">{chart.maxLabel}{suffix}</b>
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pointer-events-none mt-1 block h-auto w-full select-none"
        role="img"
        aria-label={`구간별 ${title} 추이 그래프`}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.24} />
            <stop offset="100%" stopColor={color} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((f) => {
          const y = chart.top + f * (chart.bottom - chart.top);
          return (
            <line key={f} x1={chart.left} x2={chart.right} y1={y} y2={y} stroke="#e0f2fe" strokeWidth={1} />
          );
        })}
        {chart.areaPath ? <path d={chart.areaPath} fill={`url(#${gradId})`} /> : null}
        {chart.avgY != null ? (
          <line
            x1={chart.left}
            x2={chart.right}
            y1={chart.avgY}
            y2={chart.avgY}
            stroke={color}
            strokeOpacity={0.32}
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        ) : null}
        <path d={chart.path} fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
        {chart.dots.map((d) => (
          <circle key={d.index} cx={d.x} cy={d.y} r={2.5} fill="#ffffff" stroke={color} strokeWidth={1.6} />
        ))}
        {chart.xTicks.map((t, i) => (
          <text
            key={`${t.label}-${i}`}
            x={t.x}
            y={H - 3}
            textAnchor="middle"
            fontSize={8.5}
            fontWeight={700}
            fill="#94a3b8"
          >
            {t.label}
          </text>
        ))}
      </svg>
    </div>
  );
}

/* ── 아이콘 (포인트 블루 라인) ─────────────────────────────── */

function IconActivity({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M3 12h3.2l2.3-5.5 4.2 11 2.4-5.5H21" />
    </svg>
  );
}

function IconHeart({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 20.5s-7.2-4.4-9.3-8.5C1.1 8.8 2.8 5.2 6.2 5.2c2 0 3.4 1.1 4.3 2.4.9-1.3 2.3-2.4 4.3-2.4 3.4 0 5.1 3.6 3.5 6.8-2.1 4.1-9.3 8.5-9.3 8.5z" />
    </svg>
  );
}

function IconGauge({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M4.5 16.5a8.5 8.5 0 1 1 15 0" />
      <path d="M12 13l3.5-3.5" />
      <circle cx="12" cy="13.5" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconClock({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

function IconFlame({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 21c3.9 0 6.5-2.6 6.5-6 0-3.3-2.4-5.3-3.9-7.4-.9-1.3-1.6-2.6-1.6-4.1-2.4 1.2-4 3.4-4 5.8 0 .8.2 1.5.5 2.1-1-.4-1.7-1.2-2.2-2.1C6.1 10.6 5.5 12.7 5.5 15c0 3.4 2.6 6 6.5 6z" />
    </svg>
  );
}

function IconPhoto({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="3" y="4.5" width="18" height="15" rx="3" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M21 15.5l-4.5-4.2-8.2 8.2" />
    </svg>
  );
}

function IconShare({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="6" cy="12" r="2.4" />
      <circle cx="17.5" cy="5.5" r="2.4" />
      <circle cx="17.5" cy="18.5" r="2.4" />
      <path d="M8.1 10.9l7.2-4.2M8.1 13.1l7.2 4.2" />
    </svg>
  );
}
