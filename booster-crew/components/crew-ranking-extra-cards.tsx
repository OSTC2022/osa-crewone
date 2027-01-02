"use client";

import Link from "next/link";

import { MemberAvatar } from "@/components/member-avatar";
import { MemberNameButton } from "@/components/member-profile-modal";
import type { CrewRankingMember } from "@/lib/crew-ranking";
import { formatMessage, getMessages } from "@/lib/i18n/messages";
import type { RoomEventSummary } from "@/lib/room-event";
import { buildSub3Battle, type Sub3BattleMember, type Sub3BattleSide } from "@/lib/room-ranking-slides";

/**
 * 크루방 월간 랭킹 캐러셀의 추가 슬라이드 카드 2종 (클라이언트)
 *
 *  1) 👑 Sub-3 vs 크루원 — 이번 달 마일리지 기준 크루 내 맞대결
 *      · Sub-3 주자 팀(풀코스 3:00:00 미만 · lib/crew-sub3.ts) vs 나머지 크루원 팀
 *      · 1인 평균 km 로 우세 판정 · 합계 비중 분할 바 · 양쪽 상위 3명
 *      · Sub-3 주자가 없으면 빈 상태 안내 (가짜 수치 0)
 *  2) 🔥 이벤트 — 진행 중인 챌린지 요약 (status='active', lib/room-event.ts 요약 사용)
 *      · D-day · 기간 진행률 · 합계/참여 · 팀전은 상위 2팀 VS · 개인전은 상위 3명 · 보상 문구 · 챌린지 링크
 */

function formatKm(km: number): string {
  const n = Number.isFinite(km) ? km : 0;
  return (Math.round(n * 10) / 10).toLocaleString("ko-KR", { maximumFractionDigits: 1 });
}

/* -------------------------------------------------------------------------- */
/*  👑 Sub-3 vs 크루원                                                          */
/* -------------------------------------------------------------------------- */

function SideTopList({
  side,
  viewerId,
  emptyText,
  testBase,
}: {
  side: Sub3BattleSide;
  viewerId: string;
  emptyText: string;
  testBase: string;
}) {
  if (side.top.length === 0) {
    return <p className="mt-1.5 text-[10.5px] leading-snug text-slate-400">{emptyText}</p>;
  }
  return (
    <ol className="mt-1.5 space-y-1" data-testid={`${testBase}-top`}>
      {side.top.map((m: Sub3BattleMember, i: number) => {
        const isSelf = m.id === viewerId;
        return (
          <li key={m.id} data-testid={`${testBase}-top-${i + 1}`}>
            <MemberNameButton memberId={m.id} name={m.name} avatarUrl={m.avatarUrl} className="w-full">
              <span className="flex w-full items-center gap-1.5">
                <MemberAvatar
                  name={m.name}
                  avatarUrl={m.avatarUrl}
                  size={22}
                  ring={false}
                  frame={m.avatarFrame ?? null}
                  testId={`${testBase}-top-avatar-${i + 1}`}
                />
                <span
                  className={`min-w-0 flex-1 truncate text-[11.5px] font-extrabold ${
                    isSelf ? "text-blue-700" : "text-slate-800"
                  }`}
                >
                  {m.name}
                </span>
                <span className="shrink-0 font-mono text-[11px] font-extrabold whitespace-nowrap text-blue-600 tabular-nums">
                  {m.monthlyKm.toFixed(1)}
                  <span className="ml-0.5 text-[9px] font-bold text-slate-500">km</span>
                </span>
              </span>
            </MemberNameButton>
          </li>
        );
      })}
    </ol>
  );
}

/** 카드 3 — 👑 Sub-3 vs 크루원 (이번 달 마일리지 맞대결) */
export function Sub3BattleCard({
  viewerId,
  members,
  locale,
}: {
  viewerId: string;
  /** 이번 달 마일리지 랭킹 멤버(ranked) — sub3=true 가 Sub-3 주자 */
  members: CrewRankingMember[];
  locale?: string | null;
}) {
  const rc = getMessages(locale).crewRanking;
  const battle = buildSub3Battle(members);

  if (battle.sub3Count === 0) {
    return (
      <div
        className="flex flex-col rounded-2xl border border-sky-100 bg-gradient-to-b from-sky-50/60 via-white to-white p-2.5 sm:p-3.5"
        data-testid="ranking-card-sub3"
      >
        <div
          data-testid="sub3-battle-empty"
          className="flex flex-col items-center justify-center rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-8 text-center"
        >
          <span className="text-[22px] leading-none" aria-hidden="true">
            👑
          </span>
          <p className="mt-2 text-[12.5px] font-extrabold text-slate-600">{rc.sub3EmptyTitle}</p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{rc.sub3EmptyBody}</p>
        </div>
      </div>
    );
  }

  const crewEmpty = battle.crew.memberCount === 0;
  const leaderText =
    battle.leader === "tie"
      ? rc.sub3Tie
      : formatMessage(rc.sub3Leads, { team: battle.leader === "sub3" ? rc.sub3NameSub3 : rc.sub3NameCrew });
  const crewSharePct = Math.max(0, 100 - battle.sub3SharePct);

  return (
    <div
      className="flex flex-col rounded-2xl border border-sky-100 bg-gradient-to-b from-sky-50/60 via-white to-white p-2.5 sm:p-3.5"
      data-testid="ranking-card-sub3"
      data-leader={battle.leader}
    >
      <div
        data-testid="sub3-battle-versus"
        className="overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-r from-indigo-50 via-white to-sky-50 p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 text-[12px] leading-none font-extrabold text-indigo-700">
              <span aria-hidden="true">👑</span>
              <span className="truncate">{rc.sub3NameSub3}</span>
            </div>
            <div className="mt-1.5 font-mono text-[21px] leading-none font-extrabold text-slate-900 tabular-nums" data-testid="sub3-avg">
              {battle.sub3.avgKm.toFixed(1)}
              <span className="ml-0.5 text-[10.5px] font-bold text-slate-500">km</span>
            </div>
            <div className="mt-1 text-[10px] leading-none font-semibold text-slate-500">
              {formatMessage(rc.sub3MemberCount, { count: battle.sub3.memberCount })} ·{" "}
              {formatMessage(rc.sub3Total, { km: battle.sub3.totalKm.toFixed(1) })}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-center px-0.5">
            <span className="rounded-full bg-slate-900 px-2.5 py-1 text-[11.5px] leading-none font-extrabold tracking-wider text-white">
              VS
            </span>
            <span
              data-testid="sub3-leader"
              className="mt-1 max-w-[104px] text-center text-[9.5px] leading-tight font-bold break-keep text-slate-500"
            >
              {leaderText}
            </span>
            {battle.leader !== "tie" ? (
              <span className="mt-0.5 text-[9.5px] leading-none font-extrabold text-blue-600 tabular-nums">
                {formatMessage(rc.sub3LeadDiff, { km: battle.leadKm.toFixed(1) })}
              </span>
            ) : null}
          </div>
          <div className="min-w-0 flex-1 text-right">
            <div className="flex items-center justify-end gap-1 text-[12px] leading-none font-extrabold text-sky-700">
              <span className="truncate">{rc.sub3NameCrew}</span>
              <span aria-hidden="true">🏃</span>
            </div>
            <div className="mt-1.5 font-mono text-[21px] leading-none font-extrabold text-slate-900 tabular-nums" data-testid="crew-avg">
              {battle.crew.avgKm.toFixed(1)}
              <span className="ml-0.5 text-[10.5px] font-bold text-slate-500">km</span>
            </div>
            <div className="mt-1 text-[10px] leading-none font-semibold text-slate-500">
              {formatMessage(rc.sub3MemberCount, { count: battle.crew.memberCount })} ·{" "}
              {formatMessage(rc.sub3Total, { km: battle.crew.totalKm.toFixed(1) })}
            </div>
          </div>
        </div>

        {/* 이번 달 합계 마일리지 비중 — Sub-3 주자 팀 ↔ 크루원 팀 */}
        <div
          className="mt-2.5 flex h-3.5 w-full overflow-hidden rounded-full bg-sky-100"
          role="img"
          aria-label={formatMessage(rc.sub3ShareAria, { sub3: battle.sub3SharePct, crew: crewSharePct })}
          data-testid="sub3-battle-bar"
        >
          <div className="h-full bg-gradient-to-r from-indigo-500 to-violet-400 transition-all duration-500" style={{ width: `${battle.sub3SharePct}%` }} />
          <div className="h-full bg-gradient-to-r from-sky-400 to-blue-500 transition-all duration-500" style={{ width: `${crewSharePct}%` }} />
        </div>
        <div className="mt-1.5 flex items-center justify-between text-[10px] font-bold text-slate-500 tabular-nums">
          <span>
            {formatMessage(rc.sub3ShareSub3, { pct: battle.sub3SharePct })}
          </span>
          <span>{formatMessage(rc.sub3ShareCrew, { pct: crewSharePct })}</span>
        </div>
      </div>

      {/* 양 팀 이번 달 상위 멤버 */}
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-xl border border-indigo-100 bg-white/85 px-2 py-2" data-testid="sub3-side-sub3">
          <p className="truncate text-[10.5px] leading-none font-extrabold text-indigo-700">👑 {rc.sub3NameSub3}</p>
          <SideTopList side={battle.sub3} viewerId={viewerId} emptyText={rc.sub3NoKm} testBase="sub3-side-sub3" />
        </div>
        <div className="min-w-0 rounded-xl border border-sky-100 bg-white/85 px-2 py-2" data-testid="sub3-side-crew">
          <p className="truncate text-[10.5px] leading-none font-extrabold text-sky-700">🏃 {rc.sub3NameCrew}</p>
          <SideTopList
            side={battle.crew}
            viewerId={viewerId}
            emptyText={crewEmpty ? rc.sub3EmptyCrewTitle : rc.sub3NoKm}
            testBase="sub3-side-crew"
          />
        </div>
      </div>

      <p className="mt-2.5 text-center text-[10px] text-slate-400">{rc.sub3Footnote}</p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  🔥 이벤트 (진행 중인 챌린지 요약)                                             */
/* -------------------------------------------------------------------------- */

/** 카드 4 — 🔥 이벤트 (진행 중 챌린지 요약 · 챌린지 페이지로 이동) */
export function RoomEventCard({
  crewId,
  event,
  locale,
}: {
  crewId: string;
  event: RoomEventSummary;
  locale?: string | null;
}) {
  const rc = getMessages(locale).crewRanking;
  const topTeams = event.topTeams.slice(0, 3);
  const teamSum = topTeams.reduce((sum, t) => sum + Math.max(0, t.totalKm), 0);
  const showVersus = event.mode === "team" && topTeams.length >= 2;
  const individuals = event.topIndividuals.slice(0, 3);

  return (
    <div
      className="flex flex-col rounded-2xl border border-sky-100 bg-gradient-to-b from-sky-50/60 via-white to-white p-2.5 sm:p-3.5"
      data-testid="ranking-card-event"
      data-event-mode={event.mode}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] leading-none font-extrabold text-rose-600 ring-1 ring-rose-100">
              <span aria-hidden="true">🔥</span>
              {rc.eventBadge}
            </span>
            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] leading-none font-bold text-sky-700 ring-1 ring-sky-100">
              {event.mode === "team" ? rc.eventModeTeam : rc.eventModeIndividual}
            </span>
          </div>
          <h3 className="mt-1.5 truncate text-[15px] leading-tight font-extrabold text-slate-900" data-testid="ranking-event-title">
            {event.title}
          </h3>
          <p className="mt-0.5 text-[11px] leading-none font-semibold text-slate-500">{event.periodLabel}</p>
        </div>
        <span
          data-testid="ranking-event-dday"
          className="shrink-0 rounded-full bg-blue-600 px-2.5 py-1 text-[11px] leading-none font-extrabold text-white tabular-nums"
        >
          {event.dayLabel}
        </span>
      </div>

      {/* 기간 진행률 */}
      <div className="mt-2.5">
        <div className="flex items-center justify-between text-[10.5px] leading-none font-bold text-slate-500">
          <span>{rc.eventPeriod}</span>
          <span className="font-extrabold text-blue-600 tabular-nums">{event.periodPct}%</span>
        </div>
        <div
          className="mt-1 h-2 w-full overflow-hidden rounded-full bg-sky-100"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={event.periodPct}
          aria-label={rc.eventPeriod}
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400"
            style={{ width: `${Math.max(0, Math.min(100, event.periodPct))}%` }}
          />
        </div>
      </div>

      {/* 합계 · 참여 */}
      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        <div className="flex min-w-0 flex-col items-center justify-center rounded-xl border border-sky-100 bg-white/85 px-1.5 py-2 text-center">
          <span className="text-[9.5px] leading-none font-bold text-slate-500">{rc.eventTotalKm}</span>
          <span className="mt-1 text-[15px] leading-none font-extrabold text-slate-900 tabular-nums">
            {formatKm(event.totalKm)}
            <span className="ml-0.5 text-[10px] font-bold text-slate-500">km</span>
          </span>
        </div>
        <div className="flex min-w-0 flex-col items-center justify-center rounded-xl border border-sky-100 bg-white/85 px-1.5 py-2 text-center">
          <span className="text-[9.5px] leading-none font-bold text-slate-500">{rc.eventParticipants}</span>
          <span className="mt-1 text-[15px] leading-none font-extrabold text-slate-900 tabular-nums">
            {formatMessage(rc.eventParticipantsValue, { active: event.activeMemberCount, total: event.memberCount })}
          </span>
        </div>
      </div>

      {/* 팀전: 상위 2팀 VS + 비중 바 / 개인전: 상위 3명 */}
      {showVersus ? (
        <div
          data-testid="ranking-event-versus"
          className="mt-2.5 overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-r from-sky-50 via-white to-violet-50 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[12px] leading-none font-extrabold" style={{ color: topTeams[0].color }}>
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: topTeams[0].color }} aria-hidden="true" />
                <span className="truncate">{topTeams[0].name}</span>
              </div>
              <div className="mt-1 font-mono text-[19px] leading-none font-extrabold text-slate-900 tabular-nums">
                {formatKm(topTeams[0].totalKm)}
                <span className="ml-0.5 text-[10px] font-bold text-slate-500">km</span>
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-center px-0.5">
              <span className="rounded-full bg-slate-900 px-2.5 py-1 text-[11px] leading-none font-extrabold tracking-wider text-white">
                VS
              </span>
              <span className="mt-1 max-w-[82px] text-center text-[9.5px] leading-tight font-bold text-slate-500">
                {topTeams[0].totalKm > topTeams[1].totalKm
                  ? formatMessage(rc.eventLeading, { team: topTeams[0].name })
                  : topTeams[0].totalKm === topTeams[1].totalKm
                    ? rc.eventTied
                    : formatMessage(rc.eventLeading, { team: topTeams[1].name })}
              </span>
            </div>
            <div className="min-w-0 flex-1 text-right">
              <div className="flex items-center justify-end gap-1.5 text-[12px] leading-none font-extrabold" style={{ color: topTeams[1].color }}>
                <span className="truncate">{topTeams[1].name}</span>
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: topTeams[1].color }} aria-hidden="true" />
              </div>
              <div className="mt-1 font-mono text-[19px] leading-none font-extrabold text-slate-900 tabular-nums">
                {formatKm(topTeams[1].totalKm)}
                <span className="ml-0.5 text-[10px] font-bold text-slate-500">km</span>
              </div>
            </div>
          </div>
          <div className="mt-2.5 flex h-3 w-full overflow-hidden rounded-full bg-sky-100">
            {topTeams.map((t) => (
              <div
                key={t.id}
                title={`${t.name} ${formatKm(t.totalKm)}km`}
                className="h-full transition-all duration-500"
                style={{ width: `${(Math.max(0, t.totalKm) / Math.max(teamSum, 0.01)) * 100}%`, background: t.color }}
              />
            ))}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {topTeams.map((t) => (
              <span key={t.id} className="inline-flex items-center gap-1 text-[10.5px] leading-none font-bold text-slate-600">
                <span className="h-2 w-2 rounded-full" style={{ background: t.color }} aria-hidden="true" />
                <span className="max-w-[92px] truncate">{t.name}</span>
                <span className="font-extrabold text-slate-900 tabular-nums">{formatKm(t.totalKm)}km</span>
              </span>
            ))}
          </div>
        </div>
      ) : individuals.length > 0 ? (
        <ol className="mt-2.5 space-y-1.5" data-testid="ranking-event-top">
          {individuals.map((m, i) => (
            <li
              key={m.id}
              data-testid={`ranking-event-top-${i + 1}`}
              className="flex items-center gap-2 rounded-xl border border-sky-100 bg-white/85 px-2 py-1.5"
            >
              <span className="w-4 shrink-0 text-center text-[11.5px] leading-none font-extrabold text-slate-500 tabular-nums">
                {i + 1}
              </span>
              <MemberAvatar name={m.name} avatarUrl={m.avatarUrl} size={24} ring={false} testId={`ranking-event-top-avatar-${i + 1}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] leading-none font-extrabold text-slate-900">{m.name}</span>
                {m.teamName ? (
                  <span className="mt-0.5 block truncate text-[10px] leading-none font-bold text-slate-500">{m.teamName}</span>
                ) : null}
              </span>
              <span className="shrink-0 font-mono text-[12.5px] leading-none font-extrabold text-blue-600 tabular-nums">
                {formatKm(m.totalKm)}
                <span className="ml-0.5 text-[9.5px] font-bold text-slate-500">km</span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-2.5 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-3 text-center text-[11.5px] font-semibold text-slate-500">
          {rc.eventNoRecords}
        </p>
      )}

      {event.rewardText ? (
        <p
          data-testid="ranking-event-reward"
          className="mt-2.5 rounded-xl border border-amber-100 bg-amber-50/60 px-2.5 py-1.5 text-[11px] leading-snug font-bold text-amber-800"
        >
          🎁 {event.rewardText}
        </p>
      ) : null}

      <Link
        href={`/crews/${crewId}/challenge`}
        data-testid="ranking-event-link"
        className="mt-2.5 flex h-9 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-[12px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-100"
      >
        {rc.eventMore}
      </Link>
    </div>
  );
}
