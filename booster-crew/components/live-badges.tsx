"use client";

import { useI18n } from "@/components/i18n/locale-provider";
import { distanceShortLabel, getRoomBadge, type LiveRoom } from "@/lib/live-tracking";

const badgeStyle: Record<string, string> = {
  live: "border-emerald-200 bg-emerald-50 text-emerald-700",
  dday: "border-rose-200 bg-rose-50 text-rose-600",
  ddaySoon: "border-blue-200 bg-blue-50 text-blue-700",
  upcoming: "border-sky-200 bg-sky-50 text-sky-700",
  ended: "border-slate-200 bg-slate-100 text-slate-500",
  past: "border-slate-200 bg-slate-100 text-slate-500",
};

/** D-Day / ● LIVE / 종료 알약 배지 — 목록 카드·응원방 상단 공용 */
export function LiveStatusPill({
  room,
  todayKey,
  size = "sm",
  className = "",
}: {
  room: Pick<LiveRoom, "status" | "race_date">;
  todayKey?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const { locale } = useI18n();
  const badge = getRoomBadge(room, todayKey, locale);
  const sizeClass = size === "md" ? "px-2.5 py-1 text-[11.5px]" : "px-2 py-0.5 text-[10.5px]";
  return (
    <span
      data-testid="live-status-pill"
      data-live-badge={badge.kind}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border font-extrabold whitespace-nowrap ${sizeClass} ${badgeStyle[badge.kind]} ${className}`}
    >
      {badge.kind === "live" ? (
        <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-live-pulse rounded-full bg-emerald-500" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
        </span>
      ) : null}
      {badge.label}
    </span>
  );
}

/** 거리 칩 — 5K / 10K / 하프 / 풀 / 그 외 12.5K */
export function LiveDistanceChip({ distanceKm, className = "" }: { distanceKm: number; className?: string }) {
  const { locale } = useI18n();
  return (
    <span
      data-testid="live-distance-chip"
      className={`inline-flex shrink-0 items-center rounded-lg bg-sky-50 px-2 py-0.5 text-[10.5px] font-extrabold text-slate-600 ${className}`}
    >
      {distanceShortLabel(distanceKm, locale)}
    </span>
  );
}
