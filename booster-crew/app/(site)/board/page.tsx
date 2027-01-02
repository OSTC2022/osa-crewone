import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { BoardSeasonHero } from "@/components/board-season-hero";
import { EndedSeasonBars, type EndedSeasonSummary } from "@/components/ended-season-bars";
import { MemberNameButton } from "@/components/member-profile-modal";
import { SeasonCountdown } from "@/components/season-countdown";
import { DefendingChampionBanner, SeasonPodium } from "@/components/season-podium";
import { getBattleAdjustments, orderByAdjustments } from "@/lib/battle-adjustments";
import { rankCrewStats, type PodiumEntry } from "@/lib/season-ranking";
import { getSession, isPendingCrewMember } from "@/lib/auth";
import { withCrewAvatarProxy } from "@/lib/avatar-proxy-server";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";
import { getCrewDirectory } from "@/lib/crew-directory";
import {
  getCurrentSeason,
  getEndedSeasons,
  getSeasonEntries,
  getSeasonLogs,
} from "@/lib/data";
import { formatDuration, formatKm, formatKm2 } from "@/lib/format";
import { diffDateKeys, formatKstDateTime, formatShortDate, todayKstDateKey } from "@/lib/kst";
import {
  CATEGORY_EMOJI,
  CATEGORY_LABELS,
  isActivityCategory,
  ruleChipLabels,
  toRuleConfig,
} from "@/lib/rules";
import { seasonPhase, seasonWindow, type SeasonPhase } from "@/lib/season";
import { buildCrewStats, buildMemberStats, type CrewSeasonStats } from "@/lib/stats";
import { getDb } from "@/lib/supabase";
import { formatMessage, type Messages } from "@/lib/i18n/messages";
import { getRequestMessages } from "@/lib/i18n/server";
import type { CrewMemberRow, CrewMileageLogRow, CrewRow, CrewSeasonRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const bd = (await getRequestMessages()).board;
  return {
    title: bd.metaTitle,
    description: bd.metaDescription,
    alternates: { canonical: "/board" },
  };
}

function seasonPeriodLabel(season: CrewSeasonRow): string {
  const { startsAt, endsAt } = seasonWindow(season);
  const fmt = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .format(d)
      .replace(/-/g, ".");
  return `${fmt(startsAt)} ~ ${fmt(new Date(endsAt.getTime() - 1))}`;
}

function seasonRuleChips(season: CrewSeasonRow): string[] {
  // 설정하지 않은 룰(NULL)은 "없음"으로 표시한다 — 시즌/대항전 점수에만 적용되는 룰이다.
  return ruleChipLabels(toRuleConfig(season)).map((label) =>
    label.startsWith("인정 종목 ")
      ? `인정 종목 ${label
          .slice("인정 종목 ".length)
          .split(" · ")
          .map((t) => (isActivityCategory(t) ? CATEGORY_LABELS[t] : t))
          .join(" · ")}`
      : label,
  );
}

function RankBadge({ rank }: { rank: number }) {
  const style =
    rank === 1
      ? "bg-gradient-to-br from-gold-300 to-gold-500 text-slate-900"
      : rank === 2
        ? "bg-slate-300 text-slate-900"
        : rank === 3
          ? "bg-amber-500 text-white"
          : "bg-sky-50 text-slate-700";
  return (
    <span
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold ${style}`}
    >
      {rank}
    </span>
  );
}

function CrewBar({ pct, color }: { pct: number; color: string }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-sky-50">
      <div
        className="h-full rounded-full transition-all"
        style={{ width: `${Math.min(100, Math.max(pct > 0 ? 4 : 0, pct))}%`, background: color }}
      />
    </div>
  );
}

function CrewRankingRow({
  rank,
  stat,
  value,
  maxValue,
  valueLabel,
  bd,
}: {
  rank: number;
  stat: CrewSeasonStats;
  value: number;
  maxValue: number;
  valueLabel: string;
  bd: Messages["board"];
}) {
  const pct = maxValue > 0 ? (value / maxValue) * 100 : 0;
  return (
    <Link
      href={`/crews/${stat.crew.id}`}
      className="group flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-sky-50"
    >
      <RankBadge rank={rank} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[14px] font-bold text-slate-900 group-hover:text-blue-600">
            {stat.crew.name}
          </span>
          <span className="shrink-0 font-mono text-[13px] font-bold text-blue-600">
            {valueLabel}
          </span>
        </div>
        <div className="mt-1.5">
          <CrewBar pct={pct} color={stat.crew.color} />
        </div>
        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
          <span>{formatMessage(bd.statMembers, { count: stat.memberCount })}</span>
          <span>·</span>
          <span>{formatMessage(bd.statTotalKm, { km: formatKm(stat.totalKm) })}</span>
          <span>·</span>
          <span>{formatMessage(bd.statAvgKm, { km: formatKm(stat.avgPerMemberKm) })}</span>
        </div>
      </div>
    </Link>
  );
}

function CrewCard({ stat, rank, bd }: { stat: CrewSeasonStats; rank: number | null; bd: Messages["board"] }) {
  return (
    <Link
      href={`/crews/${stat.crew.id}`}
      className="panel group relative overflow-hidden p-4 transition-transform hover:-translate-y-0.5"
    >
      <div className="absolute inset-x-0 top-0 h-1" style={{ background: stat.crew.color }} />
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold text-slate-500">{rank ? `#${rank}` : bd.upcoming}</span>
        <span
          className="inline-flex h-6 items-center rounded-full px-2 text-[10px] font-bold"
          style={{ background: `${stat.crew.color}22`, color: stat.crew.color }}
        >
          {stat.crew.name}
        </span>
      </div>
      <div className="mt-3 text-[17px] font-extrabold text-slate-900 group-hover:text-blue-600">
        {stat.crew.name}
      </div>
      <div className="mt-0.5 line-clamp-1 text-[12px] text-slate-500">
        {stat.crew.tagline ?? bd.defaultTagline}
      </div>
      <div className="mt-4 flex items-end justify-between">
        <div>
          <div className="text-[10px] font-semibold text-slate-500">{bd.totalDistanceLabel}</div>
          <div className="text-2xl font-extrabold text-blue-600">
            {formatKm(stat.totalKm)}
            <span className="ml-0.5 text-[12px] font-bold text-slate-500">km</span>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[10px] font-semibold text-slate-500">{bd.avgLabel}</div>
          <div className="text-[15px] font-bold text-slate-900">
            {formatKm(stat.avgPerMemberKm)}km
          </div>
        </div>
      </div>
      {stat.targetKm ? (
        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between text-[10px] text-slate-500">
            <span>{formatMessage(bd.statTeamGoal, { km: formatKm(stat.targetKm) })}</span>
            <span className="font-bold text-blue-600">
              {Math.round(stat.achievementPct ?? 0)}%
            </span>
          </div>
          <CrewBar pct={stat.achievementPct ?? 0} color={stat.crew.color} />
        </div>
      ) : null}
      <div className="mt-3 flex items-center gap-3 text-[11px] text-slate-500">
        <span>{formatMessage(bd.statMembers, { count: stat.memberCount })}</span>
        <span>·</span>
        <span>{formatMessage(bd.statRuns, { count: stat.runCount })}</span>
        <span>·</span>
        <span>{formatMessage(bd.statActive, { count: stat.activeMemberCount })}</span>
      </div>
    </Link>
  );
}

export default async function BoardPage() {
  const m = await getRequestMessages();
  const bd = m.board;
  const db = getDb();
  const today = todayKstDateKey();
  const session = await getSession();
  if (!session) redirect("/login?next=/board");
  if (isPendingCrewMember(session)) redirect("/home");
  // 1차 — 디렉터리·시즌·크루·멤버·지난 시즌을 한 번에 병렬 조회 (기존 3단계 → 2단계)
  const [directory, current, crewsRes, membersRes, endedSeasons] = await Promise.all([
    getCrewDirectory(),
    getCurrentSeason(),
    db.from("crews").select(CREW_PUBLIC_COLUMNS).order("created_at", { ascending: true }),
    db.from("crew_members").select("id, crew_id, name, team_id").eq("join_status", "approved").order("created_at", { ascending: true }),
    getEndedSeasons(),
  ]);
  const entryMap = Object.fromEntries(directory.entries.map((e) => [e.id, e]));
  const modalViewer = {
    loggedIn: Boolean(session),
    myCrewId: session?.crew?.id ?? null,
    memberStatus: session?.member.join_status ?? "approved",
  };
  const season = current?.season ?? null;
  const phase: SeasonPhase | null = current?.phase ?? null;
  const entries = current?.entries ?? [];

  // 2차 — 시즌 기록·운영자 순위조정 (크루 디렉터리가 이미 불러온 시즌 기록은 TTL 캐시에서 즉시 반환)
  const [logs, adjustments] = await Promise.all([
    season ? getSeasonLogs(season) : Promise.resolve([] as CrewMileageLogRow[]),
    season ? getBattleAdjustments(season.id) : Promise.resolve(new Map()),
  ]);
  const crewsData = crewsRes.data;
  const membersData = membersRes.data;
  const crews = await withCrewAvatarProxy(
    ((crewsData as CrewRow[]) ?? []).filter((c) => (c.approval_status ?? "approved") === "approved"),
  );
  const members = (membersData as Pick<CrewMemberRow, "id" | "crew_id" | "name" | "team_id">[]) ?? [];

  const crewStats = buildCrewStats({ crews, entries, members, logs });
  // 운영자 사이드바 설정 — 순위 제외(숨김) / 순위 조정
  const ranked: PodiumEntry[] = orderByAdjustments(
    rankCrewStats(crewStats).map((r) => r.stat),
    adjustments,
  ).map((stat, i) => ({ stat, rank: i + 1 }));
  const baseParticipating = crewStats
    .filter((s) => s.entry !== null)
    .sort((a, b) => b.totalKm - a.totalKm || b.avgPerMemberKm - a.avgPerMemberKm);
  const participating = orderByAdjustments(baseParticipating, adjustments);
  const prize = season
    ? {
        badge: (season.prize_badge ?? "").trim(),
        title: (season.prize_title ?? "").trim(),
        body: (season.prize_body ?? "").trim(),
      }
    : null;

  const byAvg = [...participating].sort(
    (a, b) => b.avgPerMemberKm - a.avgPerMemberKm || b.totalKm - a.totalKm,
  );
  const maxTotal = participating[0]?.totalKm ?? 0;
  const maxAvg = byAvg[0]?.avgPerMemberKm ?? 0;

  const topRunners = buildMemberStats({ members, logs }).slice(0, 5);
  const recentLogs = logs.slice(0, 12);
  const memberById = new Map(members.map((m) => [m.id, m]));
  const crewById = new Map(crews.map((c) => [c.id, c]));

  const rules = season ? toRuleConfig(season) : null;
  const { startsAt, endsAt } = season ? seasonWindow(season) : { startsAt: new Date(), endsAt: new Date() };
  const daysLeft = season ? diffDateKeys(today, season.end_date) : null;
  const started = Boolean(season && seasonPhase(season) !== "scheduled");
  const seasonLen = started ? diffDateKeys(season!.start_date, season!.end_date) + 1 : 1;
  const elapsed = started ? diffDateKeys(season!.start_date, today) + 1 : 0;
  const seasonPct =
    phase === "scheduled" ? 0 : Math.min(100, Math.max(0, (elapsed / Math.max(1, seasonLen)) * 100));

  // 시즌 히어로 카드(앞면 ↔ 참전 크루 전체 목록 3D 플립)용 데이터
  const heroRuleChips = rules
    ? ruleChipLabels(rules).map((label) =>
        label.startsWith("인정 종목 ")
          ? `인정 종목 ${label
              .slice("인정 종목 ".length)
              .split(" · ")
              .map((t) => (isActivityCategory(t) ? CATEGORY_LABELS[t] : t))
              .join(" · ")}`
          : label,
      )
    : [];
  const heroParticipants = participating.map((stat) => {
    const dir = entryMap[stat.crew.id];
    return {
      id: stat.crew.id,
      name: stat.crew.name,
      color: stat.crew.color,
      avatarUrl: dir?.avatarUrl ?? stat.crew.avatar_url ?? null,
      region: dir?.region ?? stat.crew.region,
      regionCity: dir?.regionCity ?? stat.crew.region_city ?? null,
      memberCount: stat.memberCount,
      totalKmLabel: `${formatKm(stat.totalKm)} km`,
    };
  });

  // 지난 시즌 — 하단 슬림 바로 보여 줄 요약 + (진행 중/예정 시즌이 있을 때) 디펜딩 챔피언 배너
  // · 가장 최근에 끝난 시즌부터 거슬러 올라가며, 실제 기록(1위 총 거리 > 0)이 있는 시즌을 찾는다.
  const endedSummaries: EndedSeasonSummary[] = [];
  let defending: { season: CrewSeasonRow; ranked: PodiumEntry[] } | null = null;
  for (const previous of endedSeasons) {
    const [prevEntries, prevLogs, prevAdjustments] = await Promise.all([
      getSeasonEntries(previous.id),
      getSeasonLogs(previous),
      getBattleAdjustments(previous.id),
    ]);
    const prevStats = buildCrewStats({ crews, entries: prevEntries, members, logs: prevLogs });
    const prevParticipating = prevStats.filter((s) => s.entry !== null);
    const prevRanked: PodiumEntry[] = orderByAdjustments(
      rankCrewStats(prevStats).map((r) => r.stat),
      prevAdjustments,
    ).map((stat, i) => ({ stat, rank: i + 1 }));
    const prevChampion = prevRanked.length > 0 ? prevRanked[0].stat.crew.name : null;
    endedSummaries.push({
      id: previous.id,
      name: previous.name,
      periodLabel: seasonPeriodLabel(previous),
      crewCount: prevParticipating.length,
      championName: prevChampion,
      ruleChips: seasonRuleChips(previous),
      ranked: prevRanked.map((e) => ({
        rank: e.rank,
        crewId: e.stat.crew.id,
        crewName: e.stat.crew.name,
        totalKmLabel: `${formatKm(e.stat.totalKm)} km`,
        avgLabel: `${formatKm(e.stat.avgPerMemberKm)}km`,
        memberCount: e.stat.memberCount,
      })),
    });
    if (
      !defending &&
      season &&
      phase !== "ended" &&
      previous.id !== season.id &&
      prevRanked.length > 0 &&
      prevRanked[0].stat.totalKm > 0
    ) {
      defending = { season: previous, ranked: prevRanked };
    }
  }

  return (
    <div className="space-y-5">
      {/* 시즌 경품·보상 배너 (운영자 사이드바에서 설정) */}
      {prize && (prize.title || prize.body) && (
        <section
          className="panel relative overflow-hidden border-amber-200 bg-gradient-to-r from-amber-50 via-white to-sky-50 p-4 sm:p-5"
          data-testid="battle-prize-banner"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-[22px]">
              🏆
            </span>
            <div className="min-w-0">
              <span className="inline-flex rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-700">
                {prize.badge || bd.prizeBadge}
              </span>
              {prize.title ? (
                <h2 className="mt-1.5 text-[16px] font-extrabold tracking-tight text-slate-900 sm:text-[18px]">
                  {prize.title}
                </h2>
              ) : null}
              {prize.body ? (
                <p className="mt-1 whitespace-pre-line text-[12.5px] leading-relaxed text-slate-600">
                  {prize.body}
                </p>
              ) : null}
            </div>
          </div>
        </section>
      )}

      {defending && defending.ranked.length > 0 && (
        <DefendingChampionBanner
          season={defending.season}
          ranked={defending.ranked}
          upcoming={phase === "scheduled"}
        />
      )}

      {/* Hero — 진행 중/예정 시즌만 크게 노출. 종료된 시즌은 하단 슬림 블루 바로 간소화한다. */}
      {season && phase && phase !== "ended" ? (
        <BoardSeasonHero
          phase={phase}
          seasonName={season.name}
          periodLabel={`${formatKstDateTime(startsAt.toISOString())} ~ ${formatKstDateTime(new Date(endsAt.getTime() - 1).toISOString())}`}
          startsAtIso={startsAt.toISOString()}
          daysLeft={daysLeft}
          seasonPct={seasonPct}
          ruleChips={heroRuleChips}
          participants={heroParticipants}
          entryMap={entryMap}
          viewer={modalViewer}
          windowDays={directory.windowDays}
        />
      ) : phase === "ended" ? (
        <section
          className="panel flex flex-wrap items-center justify-between gap-2 px-4 py-3"
          data-testid="board-no-active-notice"
        >
          <p className="min-w-0 text-[13px] font-bold text-slate-700">
            {bd.noActive}
            <span className="ml-1 font-semibold text-slate-500">{bd.noActiveHint}</span>
          </p>
          <Link href="/hall" className="whitespace-nowrap text-[11.5px] font-extrabold text-blue-600 hover:underline">
            {bd.hall}
          </Link>
        </section>
      ) : null}

      {!season || !phase ? (
        <section className="panel p-8 text-center">
          <p className="text-[15px] font-bold text-slate-900">{bd.noSeasonTitle}</p>
          <p className="mt-1 text-[13px] text-slate-500">
            {bd.noSeasonBody}
          </p>
          <Link href="/login" className="btn-primary mt-4">
            {bd.loginSignup}
          </Link>
        </section>
      ) : phase === "scheduled" ? (
        <>
          {/* 시작 전 — 집계 차단 안내 + 카운트다운 */}
          <section className="panel relative overflow-hidden border-amber-200 p-6 text-center sm:p-8">
            <div className="pointer-events-none absolute -top-20 left-1/2 h-48 w-[420px] -translate-x-1/2 rounded-full bg-amber-50 blur-3xl" />
            <div className="relative">
              <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-extrabold text-amber-600">
                {bd.scheduledBadge}
              </span>
              <div className="mt-4 text-[13px] font-semibold text-slate-700">{bd.untilStart}</div>
              <SeasonCountdown
                targetIso={startsAt.toISOString()}
                className="mt-1 block text-[30px] font-extrabold tracking-tight text-slate-900 sm:text-[44px]"
                doneLabel={bd.startNow}
              />
              <p className="mx-auto mt-3 max-w-xl text-[13px] leading-relaxed text-slate-500">
                {formatMessage(bd.scheduledNote, { date: formatKstDateTime(startsAt.toISOString()) })}
              </p>
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-end justify-between">
              <h2 className="text-[15px] font-extrabold text-slate-900">{bd.upcomingCrews}</h2>
              <span className="text-[11px] text-slate-500">{bd.upcomingCrewsHint}</span>
            </div>
            {participating.length === 0 ? (
              <div className="panel p-8 text-center">
                <p className="text-[14px] font-bold text-slate-900">{bd.noUpcomingCrews}</p>
                <p className="mt-1 text-[12px] text-slate-500">
                  {bd.noUpcomingCrewsBody}
                </p>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {participating.map((stat) => (
                  <CrewCard key={stat.crew.id} stat={stat} rank={null} bd={bd} />
                ))}
              </div>
            )}
          </section>
        </>
      ) : phase === "ended" ? (
        <>
          <SeasonPodium
            season={season}
            ranked={ranked}
            entryMap={entryMap}
            viewer={modalViewer}
            seasonName={directory.seasonName}
            seasonCrewCount={directory.seasonCrewCount}
            windowDays={directory.windowDays}
          />

          {endedSeasons.length > 1 && (
            <div className="flex justify-center">
              <Link href="/hall" className="btn-ghost !text-[12.5px]">
                {bd.hallAll}
              </Link>
            </div>
          )}

          {participating.length > 0 && (
            <section className="grid gap-4 lg:grid-cols-5">
              <div className="panel p-5 lg:col-span-3">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-[15px] font-extrabold text-slate-900">{bd.recentFeedSeason}</h2>
                  <span className="text-[11px] text-slate-500">{bd.feedHint}</span>
                </div>
                <FeedList logs={recentLogs} memberById={memberById} crewById={crewById} bd={bd} />
              </div>
              <div className="panel p-5 lg:col-span-2">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-[15px] font-extrabold text-slate-900">{bd.top5}</h2>
                </div>
                <TopRunners topRunners={topRunners} crewById={crewById} bd={bd} />
              </div>
            </section>
          )}
        </>
      ) : (
        <>
          {participating.length === 0 ? (
            <section className="panel p-8 text-center">
              <p className="text-[15px] font-bold text-slate-900">{bd.noCrewsTitle}</p>
              <p className="mt-1 text-[13px] text-slate-500">
                {bd.noCrewsBody}
              </p>
              <Link href="/login" className="btn-primary mt-4">
                {bd.loginSignup}
              </Link>
            </section>
          ) : (
            <>
              {/* 크루 랭킹 2종 */}
              <section className="grid gap-4 lg:grid-cols-2">
                <div className="panel p-5">
                  <div className="mb-2 flex items-center justify-between">
                    <h2 className="text-[15px] font-extrabold text-slate-900">{bd.totalRanking}</h2>
                    <span className="text-[11px] text-slate-500">{bd.totalRankingHint}</span>
                  </div>
                  <div className="space-y-0.5">
                    {participating.map((stat, i) => (
                      <CrewRankingRow
                        key={stat.crew.id}
                        rank={i + 1}
                        stat={stat}
                        value={stat.totalKm}
                        maxValue={maxTotal}
                        valueLabel={`${formatKm(stat.totalKm)} km`}
                        bd={bd}
                      />
                    ))}
                  </div>
                </div>

                <div className="panel p-5">
                  <div className="mb-2 flex items-center justify-between">
                    <h2 className="text-[15px] font-extrabold text-slate-900">{bd.avgRanking}</h2>
                    <span className="text-[11px] text-slate-500">{bd.avgRankingHint}</span>
                  </div>
                  <div className="space-y-0.5">
                    {byAvg.map((stat, i) => (
                      <CrewRankingRow
                        key={stat.crew.id}
                        rank={i + 1}
                        stat={stat}
                        value={stat.avgPerMemberKm}
                        maxValue={maxAvg}
                        valueLabel={`${formatKm(stat.avgPerMemberKm)} km`}
                        bd={bd}
                      />
                    ))}
                  </div>
                </div>
              </section>

              {/* 크루 카드 */}
              <section>
                <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                  <h2 className="text-[15px] font-extrabold text-slate-900">{bd.crewsTitle}</h2>
                  <div className="flex items-center gap-3 text-[11px] text-slate-500">
                    <span>{bd.crewsHint}</span>
                    {endedSeasons.length > 0 && (
                      <Link href="/hall" className="font-bold text-blue-600 hover:underline">
                        {bd.hall}
                      </Link>
                    )}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {participating.map((stat, i) => (
                    <CrewCard key={stat.crew.id} stat={stat} rank={i + 1} bd={bd} />
                  ))}
                </div>
              </section>

              {/* 피드 + 개인 랭킹 */}
              <section className="grid gap-4 lg:grid-cols-5">
                <div className="panel p-5 lg:col-span-3">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-[15px] font-extrabold text-slate-900">{bd.recentFeed}</h2>
                    <span className="text-[11px] text-slate-500">{bd.feedHint}</span>
                  </div>
                  <FeedList logs={recentLogs} memberById={memberById} crewById={crewById} bd={bd} />
                </div>

                <div className="panel p-5 lg:col-span-2">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-[15px] font-extrabold text-slate-900">{bd.top5}</h2>
                  </div>
                  <TopRunners topRunners={topRunners} crewById={crewById} bd={bd} />

                  <div className="mt-5 rounded-xl border border-blue-200 bg-blue-50 p-4">
                    <div className="text-[13px] font-extrabold text-blue-700">
                      {bd.garminTitle}
                    </div>
                    <p className="mt-1 text-[12px] leading-relaxed text-slate-700">
                      {bd.garminBody}
                    </p>
                    <Link href="/login" className="btn-primary mt-3 w-full !py-2.5 !text-[13px]">
                      {bd.join}
                    </Link>
                  </div>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {/* 페이지 최하단 — 종료된 시즌 슬림 블루 그라데이션 바 (탭하면 인정 규칙·최종 포디움 모달) */}
      <EndedSeasonBars items={endedSummaries} />
    </div>
  );
}

function FeedList({
  logs,
  memberById,
  crewById,
  bd,
}: {
  logs: CrewMileageLogRow[];
  memberById: Map<string, Pick<CrewMemberRow, "id" | "crew_id" | "name" | "team_id">>;
  crewById: Map<string, CrewRow>;
  bd: Messages["board"];
}) {
  if (logs.length === 0) {
    return (
      <p className="py-8 text-center text-[13px] text-slate-500">
        {bd.noRecords}
      </p>
    );
  }
  return (
    <ul className="divide-y divide-sky-100">
      {logs.map((log: CrewMileageLogRow) => {
        const member = memberById.get(log.member_id);
        const crew = crewById.get(log.crew_id);
        const garmin = log.source === "garmin";
        const suunto = log.source === "suunto";
        const coros = log.source === "coros";
        const fileUpload = log.source === "file_upload";
        return (
          <li key={log.id} className="flex items-center gap-3 py-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base"
              style={{ background: `${crew?.color ?? "#2563eb"}22` }}
            >
              {isActivityCategory(log.activity_type) ? CATEGORY_EMOJI[log.activity_type] : "🏃"}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px]">
                {member ? (
                  <MemberNameButton memberId={member.id} name={member.name} className="font-bold text-slate-900" />
                ) : (
                  <span className="font-bold text-slate-900">{bd.memberFallback}</span>
                )}
                {crew && (
                  <span className="text-[11px]" style={{ color: crew.color }}>
                    {crew.name}
                  </span>
                )}
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    garmin
                      ? "bg-emerald-50 text-emerald-700"
                      : suunto
                        ? "bg-sky-100 text-sky-700"
                        : coros
                          ? "bg-orange-100 text-orange-700"
                          : fileUpload
                            ? "bg-indigo-50 text-indigo-700"
                            : "bg-amber-50 text-amber-600"
                  }`}
                >
                  {garmin ? bd.sourceGarmin : suunto ? bd.sourceSuunto : coros ? bd.sourceCoros : fileUpload ? bd.sourceFile : bd.sourceManual}
                </span>
              </div>
              <div className="mt-0.5 truncate text-[11px] text-slate-500">
                {formatShortDate(log.activity_date)} ·{" "}
                {isActivityCategory(log.activity_type)
                  ? CATEGORY_LABELS[log.activity_type]
                  : log.activity_type}
                {log.duration_seconds ? ` · ${formatDuration(log.duration_seconds)}` : ""}
                {log.memo ? ` · ${log.memo}` : ""}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="font-mono text-[14px] font-bold text-blue-600">
                +{formatKm2(log.season_counted_km ?? 0)}km
              </div>
              {log.season_counted_km != null && Number(log.distance_km) !== Number(log.season_counted_km) && (
                <div className="text-[10px] text-slate-500">
                  {formatMessage(bd.actualKm, { km: formatKm2(log.distance_km) })}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function TopRunners({
  topRunners,
  crewById,
  bd,
}: {
  topRunners: ReturnType<typeof buildMemberStats>;
  crewById: Map<string, CrewRow>;
  bd: Messages["board"];
}) {
  if (topRunners.length === 0) {
    return <p className="py-8 text-center text-[13px] text-slate-500">{bd.noLogs}</p>;
  }
  return (
    <ol className="space-y-2">
      {topRunners.map((stat, i) => {
        const crew = crewById.get(stat.member.crew_id);
        return (
          <li key={stat.member.id} className="flex items-center gap-3">
            <RankBadge rank={i + 1} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-bold text-slate-900">
                <MemberNameButton
                  memberId={stat.member.id}
                  name={stat.member.name}
                  className="max-w-full truncate font-bold text-slate-900"
                />
              </div>
              <div className="text-[11px]" style={{ color: crew?.color ?? "#94a3b8" }}>
                {crew?.name ?? bd.crewFallback} · {formatMessage(bd.runsCount, { count: stat.runCount })}
              </div>
            </div>
            <span className="font-mono text-[13px] font-bold text-blue-600">
              {formatKm(stat.totalKm)}km
            </span>
          </li>
        );
      })}
    </ol>
  );
}
