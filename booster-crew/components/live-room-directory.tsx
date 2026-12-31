"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { HChipStrip, type HChipItem } from "@/components/h-scroll-chips";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import { LiveDistanceChip, LiveStatusPill } from "@/components/live-badges";
import { formatKoreanDate } from "@/lib/kst";
import {
  LIVE_REGION_GROUPS,
  liveRegionBadge,
  liveRegionGroupId,
  liveRegionGroupLabel,
  liveRoomMatchesQuery,
  type LiveRegionGroupId,
} from "@/lib/live-region";
import type { LiveRoomListItem } from "@/lib/live-tracking";

type EnrichedRoom = LiveRoomListItem & {
  groupId: LiveRegionGroupId;
  groupLabel: string;
  regionBadge: string;
  region: string | null;
  location: string | null;
};

/**
 * 라이브 트래킹 응원방 목록 — 검색창 + 지역별 가로 슬라이드 필터 칩 + 카드 지역 배지
 *  · 대회명·지역·장소를 실시간 클라이언트 필터링 (지우기 × 버튼)
 *  · 지역 칩은 실제로 응원방이 있는 지역 묶음만 건수와 함께 표시 (예: 서울 10)
 *  · 서버에서 온 목록을 그대로 필터만 하므로 새 응원방을 만들거나 데이터를 바꾸지 않는다
 */
export function LiveRoomDirectory({
  items,
  todayKey,
}: {
  items: LiveRoomListItem[];
  todayKey: string;
}) {
  const { m, locale } = useI18n();
  const lv = m.live;
  const [query, setQuery] = useState("");
  const [regionGroup, setRegionGroup] = useState<LiveRegionGroupId | "all">("all");

  const rooms: EnrichedRoom[] = useMemo(
    () =>
      items.map((item) => {
        const region = item.raceRegion ?? null;
        const location = item.raceLocation ?? null;
        const groupId = liveRegionGroupId(region);
        return {
          ...item,
          region,
          location,
          groupId,
          groupLabel: liveRegionGroupLabel(groupId, locale),
          regionBadge: liveRegionBadge(region, item.room.title, location, locale),
        };
      }),
    [items, locale],
  );

  const groupCounts = useMemo(() => {
    const counts = new Map<LiveRegionGroupId, number>();
    for (const r of rooms) counts.set(r.groupId, (counts.get(r.groupId) ?? 0) + 1);
    return counts;
  }, [rooms]);

  const chipItems: HChipItem[] = useMemo(() => {
    const list: HChipItem[] = [
      {
        key: "all",
        label: formatMessage(lv.dirTotal, { count: rooms.length }),
        active: regionGroup === "all",
        testId: "live-region-chip-all",
      },
    ];
    for (const g of LIVE_REGION_GROUPS) {
      const count = groupCounts.get(g.id) ?? 0;
      if (count === 0) continue;
      list.push({
        key: g.id,
        label: `${liveRegionGroupLabel(g.id, locale)} ${count}`,
        active: regionGroup === g.id,
        testId: `live-region-chip-${g.id}`,
      });
    }
    return list;
  }, [groupCounts, regionGroup, rooms.length, locale, lv.dirTotal]);

  const trimmedQuery = query.trim();
  const isFiltering = trimmedQuery.length > 0 || regionGroup !== "all";

  const filtered = useMemo(() => {
    return rooms.filter((r) => {
      if (regionGroup !== "all" && r.groupId !== regionGroup) return false;
      if (!trimmedQuery) return true;
      return liveRoomMatchesQuery(trimmedQuery, {
        title: r.room.title,
        region: r.region,
        location: r.location,
        badge: r.regionBadge,
        groupLabel: r.groupLabel,
      });
    });
  }, [rooms, regionGroup, trimmedQuery]);

  function resetFilters() {
    setQuery("");
    setRegionGroup("all");
  }

  return (
    <section className="space-y-2.5" data-testid="live-room-list-section">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <h2 className="text-[14px] font-extrabold text-slate-800" data-testid="live-room-count-heading">
          {lv.roomsTitle} <span className="text-blue-600">{rooms.length}</span>
        </h2>
        <span className="text-[11px] font-bold text-slate-400" data-testid="live-room-filtered-count">
          {isFiltering ? formatMessage(lv.dirShown, { count: filtered.length }) : lv.roomsMeta}
        </span>
      </div>

      {/* 검색창 — 대회명·지역·장소 실시간 필터 */}
      <div className="relative" data-testid="live-search-box">
        <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[13px] text-slate-400" aria-hidden="true">
          🔍
        </span>
        <input
          type="text"
          role="searchbox"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          data-testid="live-search-input"
          aria-label={lv.searchAria}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={lv.searchPlaceholder}
          className="field !h-11 w-full !rounded-2xl !pr-10 !pl-9 !text-[13px] font-semibold"
        />
        {query ? (
          <button
            type="button"
            data-testid="live-search-clear"
            aria-label={lv.clearSearch}
            onClick={() => setQuery("")}
            className="absolute top-1/2 right-2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-sky-100 bg-white text-[12px] font-bold text-slate-500 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
          >
            ✕
          </button>
        ) : null}
      </div>

      {/* 지역별 가로 슬라이드 필터 칩 — 실제 응원방이 있는 지역만 건수와 함께 */}
      <HChipStrip
        items={chipItems}
        ariaLabel={lv.regionAria}
        testId="live-region-chips"
        onItemSelect={(key) => setRegionGroup(key === "all" ? "all" : (key as LiveRegionGroupId))}
      />

      {filtered.length === 0 ? (
        <div
          data-testid="live-search-empty"
          className="panel flex flex-col items-center gap-2 px-5 py-9 text-center"
        >
          <div className="text-[26px]" aria-hidden="true">
            🔍
          </div>
          <div className="text-[13.5px] font-extrabold text-slate-800">
            {trimmedQuery ? formatMessage(lv.noMatch, { query: trimmedQuery }) : lv.noRegion}
          </div>
          <p className="text-[11.5px] text-slate-500">{lv.emptyHint}</p>
          <button
            type="button"
            data-testid="live-search-reset"
            onClick={resetFilters}
            className="mt-1 inline-flex h-8 items-center rounded-lg border border-sky-200 bg-white px-3 text-[11.5px] font-bold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
          >
            {lv.viewAll}
          </button>
        </div>
      ) : (
        <ul className="grid gap-2.5" data-testid="live-room-list">
          {filtered.map(({ room, runnerCount, cheerCount, regionBadge, groupId, groupLabel }) => (
            <li key={room.id} data-region-group={groupId}>
              <Link
                href={`/live/${room.share_code}`}
                data-testid={`live-room-card-${room.share_code}`}
                data-region-group={groupId}
                data-region-label={groupLabel}
                className="panel group flex items-center gap-3 p-3.5 transition hover:border-blue-300 hover:shadow-[0_18px_40px_-24px_rgba(37,99,235,0.4)] sm:p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {regionBadge ? (
                      <span
                        data-testid={`live-room-region-${room.share_code}`}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-sky-100 bg-sky-50 px-2 py-0.5 text-[10.5px] font-extrabold whitespace-nowrap text-slate-600"
                      >
                        📍 {regionBadge}
                      </span>
                    ) : null}
                    <LiveStatusPill room={room} todayKey={todayKey} />
                    <LiveDistanceChip distanceKm={room.distance_km} />
                    <span className="text-[11px] font-bold text-slate-400">
                      {formatMessage(lv.runners, { count: runnerCount, cheer: cheerCount })}
                    </span>
                  </div>
                  <h3 className="mt-1.5 truncate text-[15px] font-extrabold tracking-tight text-slate-900 group-hover:text-blue-700 sm:text-[16.5px]">
                    {room.title}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] font-semibold text-slate-500">
                    <span>
                      {formatMessage(lv.startTime, { date: formatKoreanDate(room.race_date, locale), time: room.start_time })}
                    </span>
                    {room.course_gpx_json ? <span className="text-blue-600">{lv.courseMap}</span> : <span>{lv.rail}</span>}
                    <span
                      data-testid={`live-room-cert-badge-${room.share_code}`}
                      className="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-extrabold text-blue-700"
                    >
                      {lv.cert}
                    </span>
                  </div>
                </div>
                <span
                  className="shrink-0 text-[20px] leading-none text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-blue-500"
                  aria-hidden="true"
                >
                  ›
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
