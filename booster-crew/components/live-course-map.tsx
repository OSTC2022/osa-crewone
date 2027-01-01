"use client";

import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

import { resolveCoursePins, type CoursePinKind } from "@/lib/live-course-pin";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import {
  interpolateCoursePoint,
  type LiveRoom,
  type LiveRunner,
  type RunnerProjection,
} from "@/lib/live-tracking";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    if (ch === "&") return "&amp;";
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    if (ch === '"') return "&quot;";
    return "&#39;";
  });
}

function makeLabelIcon(label: string, background: string, kind: CoursePinKind): L.DivIcon {
  // 왕복 코스 통합 핀은 글자가 조금 길어(「출발 · 골인」) 좌우 여백을 살짝 줄여 다른 핀과 높이를 맞춘다
  const pad = kind === "round-trip" ? "4px 8px" : "4px 7px";
  return L.divIcon({
    className: "live-map-pin",
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    html: `<div data-live-pin="${kind}" aria-label="${escapeHtml(label)}" style="transform:translate(-50%,-130%);display:inline-flex;align-items:center;justify-content:center;background:${background};color:#fff;font-weight:800;font-size:10.5px;line-height:1;padding:${pad};border-radius:999px;border:2px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,.3);white-space:nowrap">${escapeHtml(label)}</div>`,
  });
}

/**
 * GPX 코스가 있을 때의 OpenStreetMap(Leaflet) 코스 지도 —
 * 코스 폴리라인·출발/골인(왕복 코스는 「출발 · 골인」 통합 핀 1개)·실측 통과 지점(흰 원)·러너 예상 위치 핀(배번)을 표시한다.
 * next/dynamic(..., { ssr: false }) 으로만 불러온다.
 */
export default function LiveCourseMap({
  room,
  runners,
  projections,
  selectedRunnerId,
  onSelectRunner,
}: {
  room: LiveRoom;
  runners: LiveRunner[];
  projections: Record<string, RunnerProjection>;
  selectedRunnerId?: string | null;
  onSelectRunner?: (runnerId: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const fitKeyRef = useRef<string>("");
  const selectRef = useRef(onSelectRunner);
  const { m, locale } = useI18n();
  const lr = m.liveRoom;
  useEffect(() => {
    selectRef.current = onSelectRunner;
  }, [onSelectRunner]);

  const points = useMemo(() => room.course_gpx_json ?? [], [room.course_gpx_json]);

  // 지도 초기화 (1회)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;
    const map = L.map(el, {
      zoomControl: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      dragging: !L.Browser.mobile,
      touchZoom: false,
      attributionControl: true,
    });
    map.attributionControl.setPrefix(false);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      fitKeyRef.current = "";
    };
  }, []);

  // 코스·러너·예상 위치 변화 시 레이어 다시 그리기
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer || points.length < 2) return;
    layer.clearLayers();

    const latlngs: L.LatLngExpression[] = points.map((p) => [p[0], p[1]]);
    // 흰 테두리 위에 파란 코스 선
    L.polyline(latlngs, { color: "#ffffff", weight: 8, opacity: 0.95 }).addTo(layer);
    L.polyline(latlngs, { color: "#2563eb", weight: 4, opacity: 0.9 }).addTo(layer);

    const finish = points[points.length - 1];
    // 출발·골인이 150m 이내인 왕복 코스는 「출발 · 골인」 통합 핀 1개, 편도 코스는 2개 핀 (EN 은 Start · Finish)
    for (const pin of resolveCoursePins(points, { locale })) {
      L.marker([pin.lat, pin.lng], {
        icon: makeLabelIcon(pin.label, pin.color, pin.kind),
        interactive: false,
      }).addTo(layer);
    }

    // 러너별: 실측 통과 지점(흰 원 + 러너 색 테두리), 현재 예상 위치 핀(배번)
    for (const runner of runners) {
      const proj = projections[runner.id];
      if (!proj) continue;
      for (const s of proj.splits) {
        const pos = interpolateCoursePoint(points, s.checkpointKm);
        if (!pos) continue;
        L.circleMarker([pos.lat, pos.lng], {
          radius: 4.5,
          color: runner.color,
          weight: 2.5,
          fillColor: "#ffffff",
          fillOpacity: 1,
        })
          .bindTooltip(escapeHtml(formatMessage(lr.mapTipPassed, { name: runner.display_name, label: s.checkpointLabel })), { direction: "top", offset: [0, -6] })
          .addTo(layer);
      }
      const pos = interpolateCoursePoint(points, proj.progressKm);
      if (!pos) continue;
      const selected = selectedRunnerId === runner.id;
      const badge = L.divIcon({
        className: "live-map-pin",
        iconSize: [0, 0],
        iconAnchor: [0, 0],
        html: `<div style="transform:translate(-50%,-115%);display:inline-flex;align-items:center;gap:3px;background:${runner.color};color:#fff;font-weight:800;font-size:11px;line-height:1;padding:4px 7px;border-radius:999px;border:2px solid #fff;box-shadow:0 2px 8px rgba(15,23,42,.35)${
          selected ? ";outline:3px solid rgba(37,99,235,.35)" : ""
        };white-space:nowrap">#${escapeHtml(runner.bib_number)}</div>`,
      });
      const marker = L.marker([pos.lat, pos.lng], { icon: badge, zIndexOffset: selected ? 500 : 0 })
        .bindTooltip(
          escapeHtml(
            formatMessage(lr.mapTipPos, {
              name: runner.display_name,
              km: proj.progressKm.toFixed(1),
              status: proj.progressIsActual ? lr.badgeMeasured : lr.badgeEstimated,
            }),
          ),
          {
            direction: "top",
            offset: [0, -26],
          },
        )
        .addTo(layer);
      marker.on("click", () => selectRef.current?.(runner.id));
    }

    const key = `${points.length}:${points[0][0]},${points[0][1]}:${finish[0]},${finish[1]}`;
    if (fitKeyRef.current !== key) {
      fitKeyRef.current = key;
      const bounds = L.latLngBounds(latlngs);
      map.fitBounds(bounds, { padding: [36, 44], maxZoom: 15 });
    }
    map.invalidateSize();
  }, [points, runners, projections, selectedRunnerId, locale, lr]);

  return (
    <div
      ref={containerRef}
      className="live-map h-[240px] w-full sm:h-[340px]"
      data-testid="live-course-map"
      aria-label={locale === "en" ? "Course map" : "코스 지도"}
    />
  );
}
