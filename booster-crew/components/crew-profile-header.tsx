"use client";

import { CrewEmblem } from "@/components/crew-emblem";
import { useI18n } from "@/components/i18n/locale-provider";
import { localizeRegionLabel } from "@/lib/i18n/labels";
import { formatMessage } from "@/lib/i18n/messages";
import { CrewDdayPill } from "@/components/crew-dday-pill";
import { CrewStatsRow, MonthlyMileageGauge, Sub3Badge } from "@/components/crew-card";
import { CREW_BADGE_TONES, crewAchievementGlow } from "@/components/crew-card-utils";
import { resolveCrewEmblemDisplay } from "@/lib/crew-emblem-frames";
import { InstagramIconButton } from "@/components/instagram-link";
import type { CrewDirectoryEntry } from "@/lib/crew-directory";

/** 크루방·크루 페이지 상단 — 인스타 프로필형 헤더 (대표사진 · 크루명 · 숫자 스탯 · 게이지 · 뱃지) */
export function CrewProfileHeader({ entry: e, windowDays }: { entry: CrewDirectoryEntry; windowDays: number }) {
  const { m, locale } = useI18n();
  const ch = m.crewHeader;
  const emblemDisplay = resolveCrewEmblemDisplay({
    stored: e.emblemFrame,
    stats: e.emblemStats,
    highlighted: e.score > 0 && (e.emblemStats.scoreRank ?? 99) <= 3,
    glow: crewAchievementGlow(e),
  });
  return (
    <section data-testid="crew-profile-header" className="panel relative overflow-hidden p-5 sm:p-6">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-28"
        style={{ background: `linear-gradient(135deg, ${e.color}33, transparent 72%)` }}
        aria-hidden="true"
      />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center">
        <CrewEmblem
          name={e.name}
          color={e.color}
          avatarUrl={e.avatarUrl}
          visualId={emblemDisplay.visualId}
          size={72}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h1
              className={`min-w-0 max-w-full overflow-visible pr-1.5 pb-1.5 leading-snug break-words text-[22px] font-extrabold tracking-tight text-slate-900 sm:text-[26px] ${e.fontClass}`}
            >
              {e.name}
            </h1>
            <span className="rounded-full bg-white/85 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
              📍 {localizeRegionLabel(e.region, e.regionCity, locale)}
              {(e.extraRegions ?? []).length > 0 ? formatMessage(ch.regionMore, { count: (e.extraRegions ?? []).length }) : ""}
            </span>
            <span
              className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-extrabold text-blue-700"
              title={formatMessage(ch.activeTitle, { days: windowDays })}
            >
              {formatMessage(ch.activeScore, { score: e.score })}
            </span>
            {e.dday ? <CrewDdayPill dday={e.dday} testId="crew-profile-dday" /> : null}
            {!e.acceptingMembers ? (
              <span
                data-testid="crew-profile-recruiting-closed"
                className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-extrabold text-slate-600 ring-1 ring-slate-200"
              >
                {ch.closed}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-[12.5px] text-slate-500">{e.tagline ?? ch.taglineFallback}</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <CrewStatsRow entry={e} size="lg" />
            {e.sub3Count > 0 ? <Sub3Badge count={e.sub3Count} compact /> : null}
            {e.instagramHandle ? (
              <InstagramIconButton handle={e.instagramHandle} testId="crew-profile-instagram" stopPropagation />
            ) : null}
          </div>
        </div>
      </div>

      <div className="relative mt-4 rounded-2xl border border-sky-100 bg-white/85 px-3.5 py-3">
        <MonthlyMileageGauge km={e.monthlyKm} targetKm={e.monthlyTargetKm} large />
      </div>

      {e.badges.length > 0 ? (
        <div className="relative mt-3 flex flex-wrap gap-1.5" data-testid="crew-badges">
          {e.badges.map((b) => (
            <span
              key={b.id}
              title={b.hint}
              data-testid={`crew-badge-${b.id}`}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-extrabold ${CREW_BADGE_TONES[b.tone]}`}
            >
              {b.icon} {b.label}
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}
