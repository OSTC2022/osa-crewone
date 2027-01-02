"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { AutoRefresh } from "@/components/auto-refresh";
import { CrewModal } from "@/components/crew-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import { MemberNameButton } from "@/components/member-profile-modal";
import { formatKm, formatKm2 } from "@/lib/format";
import { addDaysToDateKey } from "@/lib/kst";
import type {
  ChallengeBoard,
  ChallengeEventView,
  ChallengeMemberStanding,
  ChallengeTeamStanding,
} from "@/lib/challenges";
import { CHALLENGE_MIN_DISTANCE_OPTIONS } from "@/lib/challenges";

const TEAM_COLORS = ["#2563eb", "#3b82f6", "#22c55e", "#a855f7", "#ec4899", "#06b6d4"];

export type ChallengeTeamOption = {
  id: string;
  name: string;
  color: string;
  description?: string | null;
  memberCount: number;
};

export type ChallengeMemberOption = {
  id: string;
  name: string;
  avatarUrl: string | null;
  crewRole: string;
  teamId: string | null;
};

type Props = {
  crewId: string;
  viewerId: string;
  canManage: boolean;
  today: string;
  boards: ChallengeBoard[];
  teams: ChallengeTeamOption[];
  members: ChallengeMemberOption[];
  /** 크루의 깜짝 이벤트·선물 (활성 = 상단 배너, 전체 = 관리 패널) */
  events: ChallengeEventView[];
};

type ChallengeFormState = {
  title: string;
  mode: "individual" | "team";
  startDate: string;
  endDate: string;
  targetKm: string;
  minDistanceKm: string;
  dailyMaxKm: string;
  scope: "all" | "outdoor";
  rewardText: string;
};

type ChallengeEventFormState = {
  kind: "event" | "gift";
  title: string;
  description: string;
  eventDate: string;
  unlockDailyLimit: boolean;
};

type AdjustmentFormState = {
  targetType: "member" | "team";
  targetId: string;
  km: string;
  reason: string;
};

function defaultForm(today: string): ChallengeFormState {
  return {
    title: "",
    mode: "individual",
    startDate: today,
    endDate: addDaysToDateKey(today, 13),
    targetKm: "100",
    minDistanceKm: "0",
    dailyMaxKm: "",
    scope: "all",
    rewardText: "",
  };
}

function defaultEventForm(): ChallengeEventFormState {
  return { kind: "event", title: "", description: "", eventDate: "", unlockDailyLimit: false };
}

function defaultAdjustForm(): AdjustmentFormState {
  return { targetType: "member", targetId: "", km: "", reason: "" };
}

/** +5km / −3km 형태의 보정 표기 */
function signedKm(km: number): string {
  const abs = Math.abs(km);
  const num = Number.isInteger(abs) ? String(abs) : abs.toFixed(1).replace(/\.0$/, "");
  return `${km > 0 ? "+" : "−"}${num}km`;
}

function medal(rank: number | null): string {
  if (rank === 1) return "🥇";
  if (rank === 2) return "🥈";
  if (rank === 3) return "🥉";
  return "";
}

function RankBadge({ rank }: { rank: number | null }) {
  if (!rank) {
    return (
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-extrabold text-slate-400">
        –
      </span>
    );
  }
  const cls =
    rank === 1
      ? "bg-gradient-to-br from-amber-400 to-yellow-500 text-white shadow-[0_6px_14px_-6px_rgba(245,158,11,0.9)]"
      : rank === 2
        ? "bg-gradient-to-br from-slate-300 to-slate-400 text-white"
        : rank === 3
          ? "bg-gradient-to-br from-orange-300 to-amber-600 text-white"
          : "bg-sky-50 text-blue-700";
  return (
    <span
      data-rank-badge={rank}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold ${cls}`}
    >
      {rank <= 3 ? medal(rank) : rank}
    </span>
  );
}

function roleBadge(role: string, labels: { roleOwner: string; roleManager: string }) {
  if (role === "owner") {
    return (
      <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
        {labels.roleOwner}
      </span>
    );
  }
  if (role === "manager") {
    return (
      <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-extrabold text-blue-700">
        {labels.roleManager}
      </span>
    );
  }
  return null;
}

function ProgressBar({
  pct,
  color = "#2563eb",
  heightClass = "h-2",
}: {
  pct: number;
  color?: string;
  heightClass?: string;
}) {
  return (
    <div className={`${heightClass} w-full overflow-hidden rounded-full bg-sky-100/70`}>
      <div
        className="h-full rounded-full transition-all duration-500"
        style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }}
      />
    </div>
  );
}

function AdjustmentChip({ km }: { km: number }) {
  const { m } = useI18n();
  const rb = m.challengeBoard;
  if (!km) return null;
  const handicap = km > 0;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
        handicap ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-600"
      }`}
    >
      ⚖️ {handicap ? rb.handicap : rb.penalty} {signedKm(km)}
    </span>
  );
}

function MemberRow({
  row,
  viewerId,
  targetKm,
  targetLabel,
  showProgress = true,
  mvp = false,
}: {
  row: ChallengeMemberStanding;
  viewerId: string;
  targetKm: number;
  targetLabel: string;
  showProgress?: boolean;
  mvp?: boolean;
}) {
  const { m } = useI18n();
  const rb = m.challengeBoard;
  const isMe = row.memberId === viewerId;
  return (
    <li
      data-testid={`challenge-member-row-${row.memberId}`}
      className={`rounded-2xl border px-3 py-3 ${
        mvp
          ? "border-amber-300 bg-gradient-to-r from-amber-50 via-white to-sky-50 shadow-[0_8px_24px_-16px_rgba(245,158,11,0.8)]"
          : isMe
            ? "border-blue-300 bg-blue-50/70"
            : "border-sky-100 bg-white"
      }`}
    >
      <div className="flex items-center gap-2.5">
        <RankBadge rank={row.rank} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-bold text-slate-900">
            <MemberNameButton
              memberId={row.memberId}
              name={row.name}
              avatarUrl={row.avatarUrl}
              avatarSize={24}
              className="min-w-0 truncate font-bold text-slate-900"
            />
            {mvp ? (
              <span
                data-testid="challenge-mvp-badge"
                className="rounded-full bg-gradient-to-r from-amber-500 to-orange-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white"
              >
                👑 MVP
              </span>
            ) : null}
            {roleBadge(row.crewRole, rb)}
            {isMe ? (
              <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">{rb.me}</span>
            ) : null}
            {row.teamName ? (
              <span
                className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                style={{ background: `${row.teamColor ?? "#64748b"}22`, color: row.teamColor ?? "#475569" }}
              >
                {row.teamName}
              </span>
            ) : null}
            <AdjustmentChip km={row.adjustmentKm} />
          </div>
          {showProgress ? (
            <div className="mt-1.5 flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <ProgressBar pct={row.progressPct} color={row.teamColor ?? "#2563eb"} heightClass="h-2.5" />
              </div>
              <span className="shrink-0 text-[10.5px] font-bold text-slate-500">
                {row.progressPct}% · {targetLabel} {formatKm(targetKm)}km
              </span>
            </div>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <div className="font-mono text-[15px] font-extrabold text-blue-600">{formatKm2(row.totalKm)}km</div>
          <div className="text-[10.5px] text-slate-500">{formatMessage(rb.runCount, { n: row.runCount })}</div>
        </div>
      </div>
    </li>
  );
}

function TeamCard({
  team,
  viewerTeamId,
  viewerId,
  targetKm,
  onOpen,
}: {
  team: ChallengeTeamStanding;
  viewerTeamId: string | null;
  viewerId: string;
  targetKm: number;
  onOpen: (team: ChallengeTeamStanding) => void;
}) {
  const { m } = useI18n();
  const rb = m.challengeBoard;
  const isMyTeam = team.teamId === viewerTeamId;
  const ranked = team.contributors.filter((c) => c.totalKm > 0);
  const mvpId = ranked.length > 0 ? ranked[0].memberId : null;
  const maxContrib = ranked.length > 0 ? Math.max(...ranked.map((c) => c.totalKm), 0.01) : 0.01;
  return (
    <article
      data-testid={`challenge-team-card-${team.teamId}`}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest("button,a")) return;
        onOpen(team);
      }}
      className={`cursor-pointer rounded-2xl border p-4 transition-shadow hover:shadow-[0_14px_34px_-22px_rgba(37,99,235,0.65)] ${
        isMyTeam ? "border-blue-300 bg-blue-50/50" : "border-sky-100 bg-white"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-2 text-[15px] font-extrabold text-slate-900">
          <RankBadge rank={team.rank} />
          <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: team.color }} />
          <span className="truncate">{team.name}</span>
          {isMyTeam ? (
            <span className="shrink-0 rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
              {rb.myTeam}
            </span>
          ) : null}
        </span>
        <span className="shrink-0 text-[12px] font-extrabold text-slate-500">
          {team.rank ? formatMessage(rb.rankNth, { mark: medal(team.rank) || `#${team.rank}`, n: team.rank }) : rb.noRecord}
        </span>
      </div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="font-mono text-3xl font-extrabold" style={{ color: team.color }}>
          {formatKm(team.totalKm)}
        </span>
        <span className="text-[12px] font-bold text-slate-500">km</span>
        {team.adjustmentKm !== 0 ? (
          <span className="ml-1 text-[11px] font-extrabold text-slate-500">
            {formatMessage(rb.adjustParen, { km: signedKm(team.adjustmentKm) })}
          </span>
        ) : null}
        <span className="ml-auto text-[11.5px] font-bold text-slate-500">{formatMessage(rb.teamGoalPct, { pct: team.progressPct })}</span>
      </div>
      <div className="mt-2">
        <ProgressBar pct={team.progressPct} color={team.color} heightClass="h-2.5" />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
        <span>{formatMessage(rb.teamMembers, { n: team.memberCount })}</span>
        <span>{formatMessage(rb.avgPerMember, { km: formatKm(team.avgPerMemberKm) })}</span>
        <span>{formatMessage(rb.runCount, { n: team.runCount })}</span>
        <span>{formatMessage(rb.goalKm, { km: formatKm(targetKm) })}</span>
      </div>
      {team.description ? (
        <p className="mt-2 line-clamp-2 rounded-lg bg-sky-50/70 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-slate-600">
          {team.description}
        </p>
      ) : null}

      <div className="mt-3 border-t border-sky-100 pt-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-extrabold text-slate-500">{rb.contribRank}</span>
          <button
            type="button"
            data-testid={`challenge-team-open-${team.teamId}`}
            className="rounded-lg border border-sky-200 bg-white px-2 py-0.5 text-[10.5px] font-bold text-blue-700 hover:bg-sky-50"
            onClick={() => onOpen(team)}
          >
            {rb.teamDetailArrow}
          </button>
        </div>
        {team.contributors.length === 0 ? (
          <p className="py-2 text-[11.5px] text-slate-500">{rb.noTeamMembers}</p>
        ) : (
          <ul className="space-y-1.5">
            {team.contributors.map((row) => {
              const idx = ranked.findIndex((c) => c.memberId === row.memberId);
              const isMvp = row.memberId === mvpId;
              return (
                <li
                  key={row.memberId}
                  data-testid={`challenge-contributor-${team.teamId}-${row.memberId}`}
                  className={`rounded-lg px-2 py-1.5 text-[12px] ${
                    isMvp
                      ? "bg-gradient-to-r from-amber-50 to-white ring-1 ring-amber-200"
                      : row.memberId === viewerId
                        ? "bg-blue-50"
                        : "bg-sky-50/50"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="w-6 shrink-0 text-center text-[12px] font-extrabold text-slate-500">
                      {idx >= 0 ? medal(idx + 1) || `#${idx + 1}` : "–"}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      <MemberNameButton
                        memberId={row.memberId}
                        name={row.name}
                        avatarUrl={row.avatarUrl}
                        avatarSize={20}
                        className="min-w-0 truncate font-bold text-slate-900"
                      />
                      {isMvp ? (
                        <span className="ml-1 rounded-full bg-amber-500 px-1.5 py-0.5 text-[9.5px] font-extrabold text-white">
                          👑 MVP
                        </span>
                      ) : null}
                    </span>
                    <AdjustmentChip km={row.adjustmentKm} />
                    <span className="shrink-0 font-mono text-[12px] font-bold text-blue-600">
                      {formatKm2(row.totalKm)}km
                    </span>
                    <span className="w-8 shrink-0 text-right text-[10.5px] text-slate-500">{formatMessage(rb.runCount, { n: row.runCount })}</span>
                  </div>
                  <div className="mt-1 pl-8">
                    <ProgressBar
                      pct={(row.totalKm / maxContrib) * 100}
                      color={team.color}
                      heightClass="h-1.5"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </article>
  );
}

function TeamDetailModal({
  team,
  board,
  viewerId,
  onClose,
}: {
  team: ChallengeTeamStanding | null;
  board: ChallengeBoard;
  viewerId: string;
  onClose: () => void;
}) {
  const { m } = useI18n();
  const rb = m.challengeBoard;
  const teamAdjustments = team
    ? board.adjustments.filter((a) =>
        a.targetType === "team" ? a.targetId === team.teamId : a.teamId === team.teamId,
      )
    : [];
  const activeAdjustments = teamAdjustments.filter((a) => !a.revoked);
  const maxContrib =
    team && team.contributors.length > 0 ? Math.max(...team.contributors.map((c) => c.totalKm), 0.01) : 0.01;
  const ranked = team ? team.contributors.filter((c) => c.totalKm > 0) : [];
  const mvpId = ranked.length > 0 ? ranked[0].memberId : null;

  return (
    <CrewModal
      open={Boolean(team)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      maxWidthClass="max-w-lg"
      title={
        team ? (
          <span className="inline-flex items-center gap-2">
            <span className="h-3.5 w-3.5 rounded-full" style={{ background: team.color }} />
            <span data-testid="challenge-team-detail-name">{team.name}</span>
            {team.rank ? (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-extrabold text-amber-700">
                {formatMessage(rb.rankNth, { mark: medal(team.rank) || `#${team.rank}`, n: team.rank })}
              </span>
            ) : null}
          </span>
        ) : (
          rb.teamDetailTitle
        )
      }
      description={team ? `${board.title} · ${board.periodLabel}` : undefined}
    >
      {team ? (
        <div className="space-y-4" data-testid="challenge-team-detail-modal">
          <div className="rounded-xl border border-sky-100 bg-sky-50/60 px-3.5 py-2.5">
            <div className="text-[10.5px] font-extrabold text-slate-500">{rb.teamDescLabel}</div>
            <p
              data-testid="challenge-team-detail-desc"
              className={`mt-0.5 text-[12.5px] leading-relaxed ${
                team.description ? "text-slate-700" : "text-slate-400"
              }`}
            >
              {team.description ?? rb.noTeamDesc}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-sky-100 bg-white p-3">
              <div className="text-[10px] font-bold text-slate-500">{rb.teamTotal}</div>
              <div data-testid="challenge-team-detail-total" className="mt-0.5 font-mono text-[18px] font-extrabold" style={{ color: team.color }}>
                {formatKm(team.totalKm)}
                <span className="ml-0.5 text-[11px] font-bold text-slate-500">km</span>
              </div>
            </div>
            <div className="rounded-xl border border-sky-100 bg-white p-3">
              <div className="text-[10px] font-bold text-slate-500">{rb.avgLabel}</div>
              <div className="mt-0.5 font-mono text-[18px] font-extrabold text-slate-900">
                {formatKm(team.avgPerMemberKm)}
                <span className="ml-0.5 text-[11px] font-bold text-slate-500">km</span>
              </div>
            </div>
            <div className="rounded-xl border border-sky-100 bg-white p-3">
              <div className="text-[10px] font-bold text-slate-500">{rb.membersRunsLabel}</div>
              <div className="mt-0.5 text-[16px] font-extrabold text-slate-900">
                {formatMessage(rb.membersRunsValue, { members: team.memberCount, runs: team.runCount })}
              </div>
            </div>
            <div className="rounded-xl border border-sky-100 bg-white p-3">
              <div className="text-[10px] font-bold text-slate-500">{rb.teamGoalProgress}</div>
              <div className="mt-0.5 text-[16px] font-extrabold text-blue-600">{team.progressPct}%</div>
            </div>
          </div>
          <div>
            <ProgressBar pct={team.progressPct} color={team.color} heightClass="h-3" />
            <div className="mt-1 flex justify-between text-[10.5px] font-bold text-slate-500">
              <span>{formatMessage(rb.goalKm, { km: formatKm(board.targetKm) })}</span>
              <span>
                {formatMessage(rb.adjustSumLine, {
                  km: signedKm(team.adjustmentKm),
                  n: activeAdjustments.length,
                })}
              </span>
            </div>
          </div>

          <div>
            <div className="mb-1 text-[12px] font-extrabold text-slate-900">{rb.adjustListTitle}</div>
            {teamAdjustments.length === 0 ? (
              <p className="rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-2.5 text-[11.5px] text-slate-500">
                {rb.noAdjustments}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {teamAdjustments.map((adj) => (
                  <li
                    key={adj.id}
                    data-testid={`challenge-team-detail-adjustment-${adj.id}`}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11.5px] ${
                      adj.revoked
                        ? "border-slate-200 bg-slate-50 text-slate-400 line-through"
                        : adj.km > 0
                          ? "border-emerald-200 bg-emerald-50/60 text-emerald-800"
                          : "border-rose-200 bg-rose-50/60 text-rose-700"
                    }`}
                  >
                    <span className="font-bold">
                      {adj.targetType === "team" ? formatMessage(rb.teamPrefix, { name: adj.targetName }) : adj.targetName}
                      {adj.reason ? ` · ${adj.reason}` : ""}
                      {adj.revoked ? rb.revokedParen : ""}
                    </span>
                    <span className="font-mono font-extrabold">
                      {adj.km > 0 ? `${rb.handicap} ` : `${rb.penalty} `}
                      {signedKm(adj.km)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <div className="mb-1 text-[12px] font-extrabold text-slate-900">{rb.teamContribTitle}</div>
            {team.contributors.length === 0 ? (
              <p className="rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-2.5 text-[11.5px] text-slate-500">
                {rb.noTeamMembers}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {team.contributors.map((row) => (
                  <li
                    key={row.memberId}
                    data-testid={`challenge-team-detail-contributor-${row.memberId}`}
                    className={`rounded-xl px-3 py-2 text-[12px] ${
                      row.memberId === viewerId ? "bg-blue-50" : "bg-sky-50/50"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-bold text-slate-900">
                        {row.name}
                        {row.memberId === mvpId ? (
                          <span className="ml-1 rounded-full bg-amber-500 px-1.5 py-0.5 text-[9.5px] font-extrabold text-white">
                            👑 MVP
                          </span>
                        ) : null}
                      </span>
                      <AdjustmentChip km={row.adjustmentKm} />
                      <span className="shrink-0 font-mono font-extrabold text-blue-600">
                        {formatKm2(row.totalKm)}km
                      </span>
                      <span className="w-8 shrink-0 text-right text-[10.5px] text-slate-500">{formatMessage(rb.runCount, { n: row.runCount })}</span>
                    </div>
                    <div className="mt-1">
                      <ProgressBar pct={(row.totalKm / maxContrib) * 100} color={team.color} heightClass="h-1.5" />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </CrewModal>
  );
}

function ChallengeBoardView({
  board,
  viewerId,
  viewerTeamId,
}: {
  board: ChallengeBoard;
  viewerId: string;
  viewerTeamId: string | null;
}) {
  const { m } = useI18n();
  const rb = m.challengeBoard;
  const [detailTeam, setDetailTeam] = useState<ChallengeTeamStanding | null>(null);
  const myRow = board.individual.find((r) => r.memberId === viewerId) ?? null;
  const topTeams = board.teams.slice(0, 2);
  const teamTotal = board.teams.reduce((sum, t) => sum + t.totalKm, 0);
  const activeAdjustments = board.adjustments.filter((a) => !a.revoked);
  const individualWithKm = board.individual.filter((r) => r.totalKm > 0);
  const top3 = board.individual.slice(0, 3);

  return (
    <section
      className="panel p-5"
      data-testid={board.status === "active" ? "challenge-active" : `challenge-ended-board-${board.id}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-blue-600 px-2.5 py-1 text-[11px] font-extrabold text-white">
              {board.status === "active" ? rb.activeBadge : rb.endedState}
            </span>
            <span
              data-testid="challenge-mode-badge"
              className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                board.mode === "team" ? "bg-violet-50 text-violet-700" : "bg-emerald-50 text-emerald-700"
              }`}
            >
              {board.mode === "team" ? rb.modeTeam : rb.modeIndividual}
            </span>
            <span
              data-testid="challenge-day-badge"
              className="rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-700"
            >
              {board.dayLabel}
            </span>
          </div>
          <h2 data-testid="challenge-title" className="mt-2.5 text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
            {board.title}
          </h2>
          <p className="mt-1 text-[12.5px] font-semibold text-slate-600">{board.periodLabel}</p>
        </div>
        <div className="text-right">
          <div className="text-[10.5px] font-bold text-slate-500">{rb.totalKmLabel}</div>
          <div data-testid="challenge-total-km" className="font-mono text-2xl font-extrabold text-blue-600">
            {formatKm(board.totalKm)}
            <span className="ml-0.5 text-[12px] font-bold text-slate-500">km</span>
          </div>
          <div className="text-[10.5px] text-slate-500">
            {formatMessage(rb.runsParticipation, {
              runs: board.totalRuns,
              active: board.activeMemberCount,
              total: board.memberCount,
            })}
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5">
        <span className="chip">
          {formatMessage(rb.goalChip, {
            goal: board.mode === "team" ? rb.teamGoal : rb.personalGoal,
            km: formatKm(board.targetKm),
          })}
        </span>
        <span className="chip">
          {formatMessage(rb.minChip, {
            cond: board.minDistanceKm > 0 ? formatMessage(rb.minOptionKm, { km: board.minDistanceKm }) : rb.noLimit,
          })}
        </span>
        <span className="chip">🏃 {board.scope === "all" ? rb.scopeAll : rb.scopeOutdoor}</span>
        {board.dailyMaxKm !== null ? (
          <span data-testid="challenge-daily-cap-chip" className="chip">
            {formatMessage(rb.dailyCapChip, { km: formatKm(board.dailyMaxKm) })}
          </span>
        ) : null}
        {board.unlockedDates.length > 0 ? (
          <span data-testid="challenge-unlocked-chip" className="chip !bg-amber-50 !text-amber-800">
            {formatMessage(rb.unlockedChip, { dates: board.unlockedDates.join(", ") })}
          </span>
        ) : null}
        {activeAdjustments.length > 0 ? (
          <span className="chip !bg-rose-50 !text-rose-700">{formatMessage(rb.adjustReflectedChip, { n: activeAdjustments.length })}</span>
        ) : null}
      </div>

      {board.rewardText ? (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] leading-relaxed font-semibold text-amber-900">
          🎁 {board.rewardText}
        </div>
      ) : null}

      {activeAdjustments.length > 0 ? (
        <div className="mt-3 rounded-xl border border-rose-100 bg-rose-50/50 px-3.5 py-2.5" data-testid="challenge-adjustment-notice">
          <div className="text-[11px] font-extrabold text-rose-700">{rb.adjustReflectTitle}</div>
          <ul className="mt-1 space-y-0.5">
            {activeAdjustments.map((adj) => (
              <li key={adj.id} className="text-[11.5px] font-semibold text-slate-700">
                {adj.targetType === "team" ? formatMessage(rb.teamPrefix, { name: adj.targetName }) : adj.targetName} ·{" "}
                {signedKm(adj.km)}
                {adj.reason ? ` · ${adj.reason}` : ""}
                {adj.createdByName ? ` (${adj.createdByName})` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {board.status === "active" ? (
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-[11.5px] font-semibold text-slate-500">
            <span>{rb.periodProgress}</span>
            <span className="font-extrabold text-blue-600">{formatMessage(rb.percentElapsed, { pct: board.periodPct })}</span>
          </div>
          <ProgressBar pct={board.periodPct} color="#38bdf8" />
        </div>
      ) : board.winner ? (
        <div
          data-testid="challenge-winner"
          className="mt-4 rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-600 to-sky-500 px-4 py-3 text-white"
        >
          <div className="text-[11px] font-extrabold tracking-wide text-blue-50">{rb.winnerTitle}</div>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
            <span className="text-[18px] font-extrabold">
              {board.winner.kind === "team" ? formatMessage(rb.teamWinner, { name: board.winner.name }) : board.winner.name}
            </span>
            <span className="font-mono text-[14px] font-bold text-blue-50">
              {formatKm(board.winner.totalKm)}km
            </span>
          </div>
        </div>
      ) : board.status === "ended" ? (
        <p className="mt-4 rounded-xl border border-dashed border-sky-200 bg-sky-50/50 px-3.5 py-3 text-[12.5px] text-slate-500">
          {rb.endedNoRecords}
        </p>
      ) : null}

      {board.mode === "team" ? (
        <div className="mt-5" data-testid="challenge-team-board">
          {board.teams.length > 0 && teamTotal > 0 ? (
            <div
              data-testid="challenge-versus"
              className="mb-4 overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-r from-sky-50 via-white to-violet-50 p-4"
            >
              {topTeams.length >= 2 ? (
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[12.5px] font-extrabold" style={{ color: topTeams[0].color }}>
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: topTeams[0].color }} />
                      <span className="truncate">{topTeams[0].name}</span>
                    </div>
                    <div className="mt-0.5 font-mono text-[22px] font-extrabold text-slate-900">
                      {formatKm(topTeams[0].totalKm)}
                      <span className="ml-0.5 text-[11px] font-bold text-slate-500">km</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-center">
                    <span className="rounded-full bg-slate-900 px-3 py-1 text-[12px] font-extrabold tracking-wider text-white">
                      VS
                    </span>
                    <span className="mt-1 text-[10px] font-bold text-slate-500">
                      {topTeams[0].totalKm > topTeams[1].totalKm
                        ? formatMessage(rb.leading, { name: topTeams[0].name })
                        : topTeams[0].totalKm === topTeams[1].totalKm
                          ? rb.tiedVs
                          : formatMessage(rb.leading, { name: topTeams[1].name })}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1 text-right">
                    <div className="flex items-center justify-end gap-1.5 text-[12.5px] font-extrabold" style={{ color: topTeams[1].color }}>
                      <span className="truncate">{topTeams[1].name}</span>
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: topTeams[1].color }} />
                    </div>
                    <div className="mt-0.5 font-mono text-[22px] font-extrabold text-slate-900">
                      {formatKm(topTeams[1].totalKm)}
                      <span className="ml-0.5 text-[11px] font-bold text-slate-500">km</span>
                    </div>
                  </div>
                </div>
              ) : null}
              <div className="mt-3 flex h-4 w-full overflow-hidden rounded-full bg-sky-100">
                {board.teams.map((t) => (
                  <div
                    key={t.teamId}
                    title={`${t.name} ${formatKm(t.totalKm)}km`}
                    className="h-full transition-all duration-500"
                    style={{
                      width: `${(t.totalKm / Math.max(teamTotal, 0.01)) * 100}%`,
                      background: t.color,
                    }}
                  />
                ))}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                {board.teams.map((t) => (
                  <span key={t.teamId} className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600">
                    <span className="h-2 w-2 rounded-full" style={{ background: t.color }} />
                    {t.name} <b className="text-slate-900">{formatKm(t.totalKm)}km</b>
                    <span className="text-slate-400">
                      {Math.round((t.totalKm / Math.max(teamTotal, 0.01)) * 100)}%
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {board.teams.length === 0 ? (
            <p className="rounded-xl border border-dashed border-sky-200 bg-sky-50/50 px-3.5 py-5 text-center text-[12.5px] text-slate-500">
              {rb.noTeamsBoard}
            </p>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {board.teams.map((team) => (
                <TeamCard
                  key={team.teamId}
                  team={team}
                  viewerTeamId={viewerTeamId}
                  viewerId={viewerId}
                  targetKm={board.targetKm}
                  onOpen={(t) => setDetailTeam(t)}
                />
              ))}
            </div>
          )}
          {board.unassignedCount > 0 ? (
            <p className="mt-2.5 text-[11.5px] font-semibold text-amber-700">
              {formatMessage(rb.unassignedNote, { n: board.unassignedCount })}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="mt-5" data-testid="challenge-individual-board">
          {individualWithKm.length > 0 ? (
            <div className="mb-3 grid grid-cols-3 gap-2" data-testid="challenge-podium">
              {top3.map((row) => (
                <div
                  key={row.memberId}
                  data-testid={`challenge-podium-${row.rank ?? "none"}`}
                  className={`rounded-2xl border px-3 py-3 text-center ${
                    row.rank === 1
                      ? "border-amber-300 bg-gradient-to-b from-amber-50 to-white"
                      : row.rank === 2
                        ? "border-slate-200 bg-slate-50/70"
                        : row.rank === 3
                          ? "border-orange-200 bg-orange-50/60"
                          : "border-sky-100 bg-white"
                  }`}
                >
                  <div className="mx-auto flex justify-center">
                    <RankBadge rank={row.rank} />
                  </div>
                  <div className="mt-1.5 truncate text-[12px] font-extrabold text-slate-900">{row.name}</div>
                  <div className="font-mono text-[16px] font-extrabold text-blue-600">
                    {formatKm2(row.totalKm)}km
                  </div>
                  <div className="mt-1">
                    <ProgressBar pct={row.progressPct} color="#2563eb" heightClass="h-1.5" />
                  </div>
                  <div className="mt-0.5 text-[10px] font-bold text-slate-500">
                    {formatMessage(rb.pctRuns, { pct: row.progressPct, runs: row.runCount })}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[14px] font-extrabold text-slate-900">{rb.individualRankTitle}</h3>
            <span className="text-[11px] text-slate-500">{rb.individualRankSub}</span>
          </div>
          {board.individual.length === 0 ? (
            <p className="rounded-xl border border-dashed border-sky-200 bg-sky-50/50 px-3.5 py-5 text-center text-[12.5px] text-slate-500">
              {rb.noMembersYet}
            </p>
          ) : (
            <ol className="space-y-2">
              {board.individual.map((row) => (
                <MemberRow
                  key={row.memberId}
                  row={row}
                  viewerId={viewerId}
                  targetKm={board.targetKm}
                  targetLabel={rb.targetLabel}
                  mvp={row.rank === 1 && row.totalKm > 0}
                />
              ))}
            </ol>
          )}
        </div>
      )}

      {myRow && board.mode === "team" && myRow.teamName ? (
        <p className="mt-3 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-[12px] font-semibold text-blue-900">
          {rb.myContribution} <b>{formatKm2(myRow.totalKm)}km</b> ·{" "}
          {formatMessage(rb.runCount, { n: myRow.runCount })} · {myRow.teamName}
          {rb.myTeamSuffix}
        </p>
      ) : null}

      <TeamDetailModal
        team={detailTeam}
        board={board}
        viewerId={viewerId}
        onClose={() => setDetailTeam(null)}
      />
    </section>
  );
}

export function CrewChallengeBoard({
  crewId,
  viewerId,
  canManage,
  today,
  boards,
  teams,
  members,
  events,
}: Props) {
  const { m } = useI18n();
  const rb = m.challengeBoard;
  const router = useRouter();
  const active = boards.find((b) => b.status === "active") ?? null;
  const history = boards.filter((b) => b.status === "ended");

  const [form, setForm] = useState<ChallengeFormState>(() => defaultForm(today));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  // 네이티브 confirm()/alert() 대신 자체 확인 모달 + 토스트 (삼성인터넷·사파리 팝업 차단으로 무반응이 되는 일 방지)
  const [pendingConfirm, setPendingConfirm] = useState<{
    busyKey: string;
    title: string;
    description: string;
    confirmLabel: string;
    run: () => Promise<{ ok: boolean; text: string }>;
  } | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(t);
  }, [toast]);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [openHistoryId, setOpenHistoryId] = useState<string | null>(null);
  const [newTeamName, setNewTeamName] = useState("");
  const [newTeamColor, setNewTeamColor] = useState(TEAM_COLORS[1]);
  // 팀명 인라인 수정·삭제
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [teamNameDraft, setTeamNameDraft] = useState("");
  const [teamDescDraft, setTeamDescDraft] = useState("");
  // 깜짝 이벤트·선물 / 핸디캡·패널티
  const [eventForm, setEventForm] = useState<ChallengeEventFormState>(() => defaultEventForm());
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [adjForm, setAdjForm] = useState<AdjustmentFormState>(() => defaultAdjustForm());
  // 팀 배정 낙관적(즉시 반영) 오버라이드 — 서버 응답을 기다리지 않고 UI를 먼저 바꾼다
  const [teamOverrides, setTeamOverrides] = useState<Record<string, string | null>>({});
  const teamReqSeq = useRef<Record<string, number>>({});

  function effectiveTeamId(memberId: string): string | null {
    if (Object.prototype.hasOwnProperty.call(teamOverrides, memberId)) return teamOverrides[memberId];
    return members.find((m) => m.id === memberId)?.teamId ?? null;
  }

  const effectiveTeams = teams.map((t) => ({
    ...t,
    memberCount: members.filter((m) => effectiveTeamId(m.id) === t.id).length,
  }));

  const viewerTeamId = effectiveTeamId(viewerId);
  const editing = editingId !== null;
  const showingForm = canManage && (!active || editing);
  const effectiveMode = showingForm ? form.mode : (active?.mode ?? form.mode);
  const showTeamSetup = canManage && effectiveMode === "team";
  const activeChallengeId = active?.id ?? null;
  const activeEvents = events.filter((ev) => ev.challengeId === activeChallengeId);
  const activeEventBanners = activeEvents.filter((ev) => ev.isActive);
  const activeAdjustments = (active?.adjustments ?? []).filter((a) => !a.revoked);
  const adjTargetType: "member" | "team" = active?.mode === "team" && adjForm.targetType === "team" ? "team" : "member";

  async function callApiResult(
    url: string,
    payload: Record<string, unknown>,
    key: string,
    okText: string,
  ): Promise<{ ok: boolean; text: string }> {
    setBusy(key);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : rb.errRequest);
      }
      setMessage({ type: "ok", text: okText });
      setToast({ type: "ok", text: okText });
      router.refresh();
      return { ok: true, text: okText };
    } catch (err) {
      const text = err instanceof Error ? err.message : rb.errRequest;
      setMessage({ type: "err", text });
      setToast({ type: "err", text });
      return { ok: false, text };
    } finally {
      setBusy(null);
    }
  }

  async function callApi(url: string, payload: Record<string, unknown>, key: string, okText: string) {
    return (await callApiResult(url, payload, key, okText)).ok;
  }

  /** 자체 확인 모달 — [취소]/[확인] 후에만 실행되고, 처리 중에는 버튼을 잠근다 */
  async function runPendingConfirm() {
    if (!pendingConfirm || busy !== null) return;
    setConfirmError(null);
    const res = await pendingConfirm.run();
    if (res.ok) {
      setPendingConfirm(null);
    } else {
      setConfirmError(res.text);
    }
  }

  function fillFormFromBoard(board: ChallengeBoard) {
    setForm({
      title: board.title,
      mode: board.mode,
      startDate: board.startDate,
      endDate: board.endDate,
      targetKm: String(board.targetKm),
      minDistanceKm: String(board.minDistanceKm),
      dailyMaxKm: board.dailyMaxKm !== null ? String(board.dailyMaxKm) : "",
      scope: board.scope,
      rewardText: board.rewardText ?? "",
    });
  }

  async function submitForm(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      crewId,
      title: form.title,
      mode: form.mode,
      startDate: form.startDate,
      endDate: form.endDate,
      targetKm: Number(form.targetKm),
      minDistanceKm: Number(form.minDistanceKm),
      dailyMaxKm: form.dailyMaxKm.trim() === "" ? null : Number(form.dailyMaxKm),
      scope: form.scope,
      rewardText: form.rewardText,
    };
    if (editingId) {
      const done = await callApi(
        "/api/crew/challenges",
        { action: "update", challengeId: editingId, ...payload },
        "update",
        rb.toastRulesUpdated,
      );
      if (done) setEditingId(null);
      return;
    }
    const done = await callApi(
      "/api/crew/challenges",
      { action: "create", ...payload },
      "create",
      rb.toastStarted,
    );
    if (done) setForm(defaultForm(today));
  }

  async function endChallenge() {
    if (!active) return;
    const done = await callApi(
      "/api/crew/challenges",
      { crewId, action: "end", challengeId: active.id },
      "end",
      rb.toastEnded,
    );
    if (done) {
      setConfirmEnd(false);
      setEditingId(null);
    }
  }

  function startEdit(board: ChallengeBoard) {
    fillFormFromBoard(board);
    setEditingId(board.id);
    setConfirmEnd(false);
    setMessage(null);
    setOpenHistoryId(null);
  }

  async function performDeleteChallenge(challengeId: string, title: string) {
    const res = await callApiResult(
      "/api/crew/challenges",
      { crewId, action: "delete", challengeId },
      "delete",
      formatMessage(rb.toastChallengeDeleted, { title }),
    );
    if (res.ok) {
      if (editingId === challengeId) setEditingId(null);
      if (openHistoryId === challengeId) setOpenHistoryId(null);
    }
    return res;
  }

  function deleteChallenge(challengeId: string, title: string) {
    setConfirmError(null);
    setPendingConfirm({
      busyKey: "delete",
      title: rb.delChallengeTitle,
      description: formatMessage(rb.delChallengeDesc, { title }),
      confirmLabel: rb.delConfirmLabel,
      run: () => performDeleteChallenge(challengeId, title),
    });
  }

  async function addTeam() {
    const name = newTeamName.trim();
    if (!name) return;
    const done = await callApi(
      "/api/crew/teams",
      { name, color: newTeamColor },
      "team-add",
      formatMessage(rb.toastTeamCreated, { name }),
    );
    if (done) setNewTeamName("");
  }

  async function assignTeam(memberId: string, memberName: string, teamId: string) {
    const prev = effectiveTeamId(memberId);
    const nextId = teamId || null;
    if (prev === nextId) return;
    // 즉시 반영(낙관적 업데이트) — 서버 응답·새로고침을 기다리지 않는다
    setTeamOverrides((o) => ({ ...o, [memberId]: nextId }));
    const seq = (teamReqSeq.current[memberId] ?? 0) + 1;
    teamReqSeq.current[memberId] = seq;
    setMessage(null);
    try {
      const res = await fetch("/api/crew/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, teamId: nextId }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : rb.errTeamAssign);
      }
      if (teamReqSeq.current[memberId] !== seq) return;
      setMessage({
        type: "ok",
        text: nextId
          ? formatMessage(rb.toastTeamAssigned, { name: memberName, team: teams.find((t) => t.id === nextId)?.name ?? rb.teamFallback })
          : formatMessage(rb.toastTeamUnassigned, { name: memberName }),
      });
      router.refresh();
    } catch (err) {
      if (teamReqSeq.current[memberId] !== seq) return;
      setTeamOverrides((o) => ({ ...o, [memberId]: prev }));
      setMessage({ type: "err", text: err instanceof Error ? err.message : rb.errTeamAssign });
    }
  }

  async function renameTeam(teamId: string, color: string) {
    const name = teamNameDraft.trim();
    if (!name) {
      setMessage({ type: "err", text: rb.errTeamNameRequired });
      return;
    }
    const done = await callApi(
      "/api/crew/teams",
      { action: "rename", teamId, name, color, description: teamDescDraft },
      "team-rename",
      formatMessage(rb.toastTeamRenamed, { name }),
    );
    if (done) setEditingTeamId(null);
  }

  async function performDeleteTeam(teamId: string, name: string) {
    const res = await callApiResult(
      "/api/crew/teams",
      { action: "delete", teamId },
      "team-delete",
      formatMessage(rb.toastTeamDeleted, { name }),
    );
    if (res.ok) {
      setTeamOverrides((o) => {
        const next = { ...o };
        for (const m of members) {
          if (effectiveTeamId(m.id) === teamId) next[m.id] = null;
        }
        return next;
      });
      if (editingTeamId === teamId) setEditingTeamId(null);
      router.refresh();
    }
    return res;
  }

  function deleteTeam(teamId: string, name: string) {
    setConfirmError(null);
    setPendingConfirm({
      busyKey: "team-delete",
      title: rb.delTeamTitle,
      description: formatMessage(rb.delTeamDesc, { name }),
      confirmLabel: rb.delConfirmLabel,
      run: () => performDeleteTeam(teamId, name),
    });
  }

  function startEditEvent(ev: ChallengeEventView) {
    setEditingEventId(ev.id);
    setEventForm({
      kind: ev.kind,
      title: ev.title,
      description: ev.description ?? "",
      eventDate: ev.eventDate ?? "",
      unlockDailyLimit: ev.unlockDailyLimit,
    });
    setMessage(null);
  }

  async function submitEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!active) return;
    const done = await callApi(
      "/api/crew/challenges",
      {
        crewId,
        action: editingEventId ? "updateEvent" : "createEvent",
        challengeId: active.id,
        eventId: editingEventId ?? undefined,
        kind: eventForm.kind,
        title: eventForm.title,
        description: eventForm.description,
        eventDate: eventForm.eventDate || null,
        unlockDailyLimit: eventForm.unlockDailyLimit,
      },
      "event-save",
      editingEventId
        ? rb.toastEventUpdated
        : eventForm.kind === "gift"
          ? rb.toastGiftAdded
          : rb.toastEventAdded,
    );
    if (done) {
      setEditingEventId(null);
      setEventForm(defaultEventForm());
    }
  }

  async function performEndEvent(ev: ChallengeEventView) {
    return callApiResult(
      "/api/crew/challenges",
      { crewId, action: "endEvent", eventId: ev.id },
      "event-end",
      formatMessage(rb.toastEventEnded, { title: ev.title }),
    );
  }

  function endEvent(ev: ChallengeEventView) {
    setConfirmError(null);
    setPendingConfirm({
      busyKey: "event-end",
      title: rb.delEventTitle,
      description: formatMessage(rb.delEventDesc, { title: ev.title }),
      confirmLabel: rb.endConfirmLabel,
      run: () => performEndEvent(ev),
    });
  }

  async function submitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!active) return;
    if (!adjForm.targetId) {
      setMessage({ type: "err", text: rb.errAdjustTarget });
      return;
    }
    const km = Number(adjForm.km);
    if (!Number.isFinite(km) || km === 0) {
      setMessage({ type: "err", text: rb.errAdjustKm });
      return;
    }
    const targetName =
      adjTargetType === "team"
        ? formatMessage(rb.teamWinner, {
            name: effectiveTeams.find((t) => t.id === adjForm.targetId)?.name ?? rb.teamFallback,
          })
        : members.find((mem) => mem.id === adjForm.targetId)?.name ?? rb.memberFallback;
    const done = await callApi(
      "/api/crew/challenges",
      {
        crewId,
        action: "addAdjustment",
        challengeId: active.id,
        targetType: adjTargetType,
        targetId: adjForm.targetId,
        km,
        reason: adjForm.reason,
      },
      "adjust-save",
      formatMessage(rb.toastAdjustAdded, { target: targetName, kind: km > 0 ? rb.handicap : rb.penalty, km: signedKm(km) }),
    );
    if (done) setAdjForm((f) => ({ ...defaultAdjustForm(), targetType: f.targetType }));
  }

  async function performCancelAdjustment(id: string) {
    return callApiResult(
      "/api/crew/challenges",
      { crewId, action: "cancelAdjustment", adjustmentId: id },
      "adjust-cancel",
      rb.toastAdjustCancelled,
    );
  }

  function cancelAdjustment(id: string, label: string) {
    setConfirmError(null);
    setPendingConfirm({
      busyKey: "adjust-cancel",
      title: rb.cancelAdjustTitle,
      description: formatMessage(rb.cancelAdjustDesc, { label }),
      confirmLabel: rb.cancelAdjustLabel,
      run: () => performCancelAdjustment(id),
    });
  }

  return (
    <div className="space-y-5" data-testid="crew-challenge-board">
      <section className="panel relative overflow-hidden p-5 sm:p-6">
        <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-blue-100/60 blur-3xl" />
        <div className="relative flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[19px] font-extrabold tracking-tight text-slate-900 sm:text-[22px]">
                {rb.pageTitle}
              </h1>
              <AutoRefresh intervalMs={180000} />
            </div>
            <p className="mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-slate-600">
              {rb.pageIntro}
            </p>
          </div>
          {canManage && active ? (
            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                data-testid="challenge-edit-btn"
                className="btn-ghost !px-3 !py-2 !text-[12px]"
                disabled={busy !== null || editing}
                onClick={() => startEdit(active)}
              >
                {rb.editBtn}
              </button>
              <button
                type="button"
                data-testid="challenge-delete-btn"
                className="btn-ghost !px-3 !py-2 !text-[12px] !text-rose-600"
                disabled={busy !== null || editing}
                onClick={() => void deleteChallenge(active.id, active.title)}
              >
                {rb.deleteBtn}
              </button>
              {confirmEnd ? (
                <>
                  <button
                    type="button"
                    data-testid="challenge-end-confirm"
                    className="btn-danger !px-3 !py-2 !text-[12px]"
                    disabled={busy === "end"}
                    onClick={endChallenge}
                  >
                    {busy === "end" ? rb.ending : rb.endConfirmBtn}
                  </button>
                  <button
                    type="button"
                    data-testid="challenge-end-cancel"
                    className="btn-ghost !px-3 !py-2 !text-[12px]"
                    onClick={() => setConfirmEnd(false)}
                  >
                    {m.common.cancel}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  data-testid="challenge-end-btn"
                  className="btn-danger !px-3 !py-2 !text-[12px]"
                  disabled={busy !== null}
                  onClick={() => setConfirmEnd(true)}
                >
                  {rb.endChallengeBtn}
                </button>
              )}
            </div>
          ) : null}
        </div>
        {canManage && active && confirmEnd ? (
          <p className="relative mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[12px] font-semibold text-rose-700">
            {formatMessage(rb.endChallengeAsk, { title: active.title })}
          </p>
        ) : null}
        {message ? (
          <p
            data-testid="challenge-message"
            className={`relative mt-3 rounded-xl px-3.5 py-2.5 text-[12.5px] font-semibold ${
              message.type === "ok" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-600"
            }`}
          >
            {message.text}
          </p>
        ) : null}
      </section>

      {activeEventBanners.length > 0 ? (
        <section className="space-y-2" data-testid="challenge-event-banners">
          {activeEventBanners.map((ev) => (
            <div
              key={ev.id}
              data-testid={`challenge-event-banner-${ev.id}`}
              className="relative overflow-hidden rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-400 via-orange-400 to-rose-400 px-4 py-3 text-white shadow-[0_14px_30px_-18px_rgba(234,88,12,0.9)]"
            >
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold">
                <span className="rounded-full bg-white/25 px-2 py-0.5">
                  {ev.kind === "gift" ? rb.bannerGift : rb.bannerEvent}
                </span>
                {ev.eventDate ? (
                  <span className="rounded-full bg-white/20 px-2 py-0.5">📅 {ev.eventDate}</span>
                ) : null}
                {ev.unlockDailyLimit ? (
                  <span className="rounded-full bg-slate-900/35 px-2 py-0.5">{rb.bannerUnlock}</span>
                ) : null}
              </div>
              <div className="mt-1 text-[15px] font-extrabold leading-snug">{ev.title}</div>
              {ev.description ? (
                <p className="mt-0.5 text-[12px] font-semibold leading-relaxed text-white/95">{ev.description}</p>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}

      {active ? (
        <ChallengeBoardView board={active} viewerId={viewerId} viewerTeamId={viewerTeamId} />
      ) : (
        <section className="panel p-6 text-center" data-testid="challenge-empty">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-2xl">
            🔥
          </div>
          <h2 className="mt-3 text-[15px] font-extrabold text-slate-900">
            {canManage ? rb.emptyTitleManage : rb.emptyTitleView}
          </h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-slate-500">
            {canManage ? rb.emptyDescManage : rb.emptyDescView}
          </p>
        </section>
      )}

      {canManage && showingForm ? (
        <section className="panel p-5" data-testid="challenge-form-panel">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-extrabold text-slate-900">
              {editing ? rb.formEditTitle : rb.formNewTitle}
            </h2>
            {editing ? (
              <button
                type="button"
                className="btn-ghost !px-3 !py-1.5 !text-[12px]"
                onClick={() => {
                  setEditingId(null);
                  setForm(defaultForm(today));
                  setMessage(null);
                }}
              >
                {m.common.cancel}
              </button>
            ) : (
              <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[10.5px] font-bold text-slate-600">
                {rb.staffOnlyBadge}
              </span>
            )}
          </div>

          <form onSubmit={submitForm} className="mt-4 space-y-4" data-testid="challenge-form">
            <div>
              <label htmlFor="challenge-title-input" className="mb-1 block text-[12px] font-bold text-slate-700">
                {rb.labelTitle}
              </label>
              <input
                id="challenge-title-input"
                data-testid="challenge-title-input"
                className="field"
                value={form.title}
                maxLength={50}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder={rb.phTitle}
                required
              />
            </div>

            <div>
              <label htmlFor="challenge-reward-text" className="mb-1 block text-[12px] font-bold text-slate-700">
                {rb.labelReward}
              </label>
              <textarea
                id="challenge-reward-text"
                data-testid="challenge-reward-text"
                className="field min-h-[64px] resize-y"
                maxLength={300}
                value={form.rewardText}
                onChange={(e) => setForm((f) => ({ ...f, rewardText: e.target.value }))}
                placeholder={rb.phReward}
              />
            </div>

            <div>
              <span className="mb-1 block text-[12px] font-bold text-slate-700">{rb.labelMode}</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="challenge-mode-individual"
                  aria-pressed={form.mode === "individual"}
                  onClick={() => setForm((f) => ({ ...f, mode: "individual" }))}
                  className={`rounded-xl border px-3 py-2.5 text-[12.5px] font-extrabold transition-colors ${
                    form.mode === "individual"
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-sky-100 bg-white text-slate-600 hover:border-sky-300"
                  }`}
                >
                  {rb.modeIndividualBtn}
                  <span className="mt-0.5 block text-[10.5px] font-semibold text-slate-500">{rb.modeIndividualDesc}</span>
                </button>
                <button
                  type="button"
                  data-testid="challenge-mode-team"
                  aria-pressed={form.mode === "team"}
                  onClick={() => setForm((f) => ({ ...f, mode: "team" }))}
                  className={`rounded-xl border px-3 py-2.5 text-[12.5px] font-extrabold transition-colors ${
                    form.mode === "team"
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-sky-100 bg-white text-slate-600 hover:border-sky-300"
                  }`}
                >
                  {rb.modeTeamBtn}
                  <span className="mt-0.5 block text-[10.5px] font-semibold text-slate-500">{rb.modeTeamDesc}</span>
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="challenge-start-date" className="mb-1 block text-[12px] font-bold text-slate-700">
                  {rb.labelStartDate}
                </label>
                <input
                  id="challenge-start-date"
                  data-testid="challenge-start-date"
                  type="date"
                  className="field"
                  value={form.startDate}
                  onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label htmlFor="challenge-end-date" className="mb-1 block text-[12px] font-bold text-slate-700">
                  {rb.labelEndDate}
                </label>
                <input
                  id="challenge-end-date"
                  data-testid="challenge-end-date"
                  type="date"
                  className="field"
                  value={form.endDate}
                  min={form.startDate}
                  onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
                  required
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="challenge-target-km" className="mb-1 block text-[12px] font-bold text-slate-700">
                  {formatMessage(rb.labelTargetKm, { goal: form.mode === "team" ? rb.teamGoal : rb.personalGoal })}
                </label>
                <input
                  id="challenge-target-km"
                  data-testid="challenge-target-km"
                  type="number"
                  min={1}
                  step={1}
                  className="field"
                  value={form.targetKm}
                  onChange={(e) => setForm((f) => ({ ...f, targetKm: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label htmlFor="challenge-min-distance" className="mb-1 block text-[12px] font-bold text-slate-700">
                  {rb.labelMinDistance}
                </label>
                <select
                  id="challenge-min-distance"
                  data-testid="challenge-min-distance"
                  className="field"
                  value={form.minDistanceKm}
                  onChange={(e) => setForm((f) => ({ ...f, minDistanceKm: e.target.value }))}
                >
                  {CHALLENGE_MIN_DISTANCE_OPTIONS.map((km) => (
                    <option key={km} value={String(km)}>
                      {km === 0 ? rb.minOptionNone : formatMessage(rb.minOptionKm, { km })}
                    </option>
                  ))}
                  {!CHALLENGE_MIN_DISTANCE_OPTIONS.some((km) => String(km) === form.minDistanceKm) ? (
                    <option value={form.minDistanceKm}>{formatMessage(rb.minOptionKm, { km: form.minDistanceKm })}</option>
                  ) : null}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="challenge-daily-max-km" className="mb-1 block text-[12px] font-bold text-slate-700">
                {rb.labelDailyMax}
              </label>
              <input
                id="challenge-daily-max-km"
                data-testid="challenge-daily-max-km"
                type="number"
                min={1}
                step={1}
                className="field"
                value={form.dailyMaxKm}
                onChange={(e) => setForm((f) => ({ ...f, dailyMaxKm: e.target.value }))}
                placeholder={rb.phDailyMax}
              />
              <p className="mt-1 text-[11px] text-slate-500">
                {rb.dailyMaxHint}
              </p>
            </div>

            <div>
              <label htmlFor="challenge-scope" className="mb-1 block text-[12px] font-bold text-slate-700">
                {rb.labelScope}
              </label>
              <select
                id="challenge-scope"
                data-testid="challenge-scope"
                className="field"
                value={form.scope}
                onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value as "all" | "outdoor" }))}
              >
                <option value="all">{rb.scopeAll}</option>
                <option value="outdoor">{rb.scopeOutdoor}</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] leading-relaxed text-slate-500">
                {rb.formNoteBefore}
                <b className="text-slate-700">{rb.formNoteBold}</b>
                {rb.formNoteAfter}
              </p>
              <button
                type="submit"
                data-testid="challenge-submit"
                className="btn-primary shrink-0"
                disabled={busy !== null}
              >
                {busy === "create"
                  ? rb.submitStarting
                  : busy === "update"
                    ? m.common.saving
                    : editing
                      ? rb.submitSaveEdit
                      : rb.submitStart}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {canManage && active ? (
        <section className="panel p-5" data-testid="challenge-events-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-extrabold text-slate-900">{rb.eventsTitle}</h2>
              <p className="mt-0.5 text-[12px] text-slate-500">
                {rb.eventsDesc}
              </p>
            </div>
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10.5px] font-bold text-amber-700">
              {formatMessage(rb.eventsActiveCount, { n: activeEventBanners.length })}
            </span>
          </div>

          {activeEvents.length > 0 ? (
            <ul className="mt-3 space-y-1.5">
              {activeEvents.map((ev) => (
                <li
                  key={ev.id}
                  data-testid={`challenge-event-row-${ev.id}`}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[12px] ${
                    ev.isActive ? "border-amber-200 bg-amber-50/60" : "border-slate-200 bg-slate-50 opacity-70"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 font-extrabold text-slate-900">
                      <span>{ev.kind === "gift" ? rb.bannerGift : rb.bannerEvent}</span>
                      <span className="truncate">{ev.title}</span>
                      {ev.eventDate ? (
                        <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                          📅 {ev.eventDate}
                        </span>
                      ) : null}
                      {ev.unlockDailyLimit ? (
                        <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-700">
                          {rb.unlockShort}
                        </span>
                      ) : null}
                      {!ev.isActive ? (
                        <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                          {rb.endedBadge}
                        </span>
                      ) : null}
                    </div>
                    {ev.description ? (
                      <div className="mt-0.5 text-[11.5px] text-slate-600">{ev.description}</div>
                    ) : null}
                  </div>
                  {ev.isActive ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        data-testid={`challenge-event-edit-${ev.id}`}
                        className="rounded-lg border border-sky-200 bg-white px-2 py-1 text-[10.5px] font-bold text-blue-700 hover:bg-sky-50"
                        onClick={() => startEditEvent(ev)}
                      >
                        {rb.actionEdit}
                      </button>
                      <button
                        type="button"
                        data-testid={`challenge-event-end-${ev.id}`}
                        className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-[10.5px] font-bold text-rose-600 hover:bg-rose-50"
                        disabled={busy === "event-end"}
                        onClick={() => void endEvent(ev)}
                      >
                        {rb.actionEnd}
                      </button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}

          <form
            onSubmit={submitEvent}
            className="mt-3 space-y-2.5 rounded-xl border border-sky-100 bg-sky-50/40 p-3"
            data-testid="challenge-event-form"
          >
            <div className="grid gap-2 sm:grid-cols-3">
              <div>
                <label htmlFor="challenge-event-kind" className="mb-1 block text-[11.5px] font-bold text-slate-700">
                  {rb.labelKind}
                </label>
                <select
                  id="challenge-event-kind"
                  data-testid="challenge-event-kind"
                  className="field !py-1.5 !text-[12px]"
                  value={eventForm.kind}
                  onChange={(e) => setEventForm((f) => ({ ...f, kind: e.target.value as "event" | "gift" }))}
                >
                  <option value="event">{rb.optionEvent}</option>
                  <option value="gift">{rb.optionGift}</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="challenge-event-title" className="mb-1 block text-[11.5px] font-bold text-slate-700">
                  {rb.labelEventTitle}
                </label>
                <input
                  id="challenge-event-title"
                  data-testid="challenge-event-title"
                  className="field !py-1.5 !text-[12px]"
                  value={eventForm.title}
                  maxLength={60}
                  onChange={(e) => setEventForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder={rb.phEventTitle}
                  required
                />
              </div>
            </div>
            <div>
              <label htmlFor="challenge-event-desc" className="mb-1 block text-[11.5px] font-bold text-slate-700">
                {rb.labelEventDesc}
              </label>
              <input
                id="challenge-event-desc"
                data-testid="challenge-event-desc"
                className="field !py-1.5 !text-[12px]"
                value={eventForm.description}
                maxLength={200}
                onChange={(e) => setEventForm((f) => ({ ...f, description: e.target.value }))}
                placeholder={rb.phEventDesc}
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label htmlFor="challenge-event-date" className="mb-1 block text-[11.5px] font-bold text-slate-700">
                  {rb.labelEventDate}
                </label>
                <input
                  id="challenge-event-date"
                  data-testid="challenge-event-date"
                  type="date"
                  className="field !py-1.5 !text-[12px]"
                  value={eventForm.eventDate}
                  min={active.startDate}
                  max={active.endDate}
                  onChange={(e) => setEventForm((f) => ({ ...f, eventDate: e.target.value }))}
                />
              </div>
              <label className="flex items-center gap-2 self-end rounded-xl border border-sky-100 bg-white px-3 py-2 text-[12px] font-bold text-slate-700">
                <input
                  type="checkbox"
                  data-testid="challenge-event-unlock"
                  checked={eventForm.unlockDailyLimit}
                  onChange={(e) => setEventForm((f) => ({ ...f, unlockDailyLimit: e.target.checked }))}
                />
                {rb.unlockCheck}
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {editingEventId ? (
                <button
                  type="button"
                  className="btn-ghost !px-3 !py-1.5 !text-[12px]"
                  onClick={() => {
                    setEditingEventId(null);
                    setEventForm(defaultEventForm());
                  }}
                >
                  {m.common.cancel}
                </button>
              ) : null}
              <button
                type="submit"
                data-testid="challenge-event-submit"
                className="btn-primary !px-3.5 !py-1.5 !text-[12px]"
                disabled={busy === "event-save" || !eventForm.title.trim()}
              >
                {busy === "event-save" ? m.common.saving : editingEventId ? rb.eventEditSave : rb.eventRegister}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {canManage && active ? (
        <section className="panel p-5" data-testid="challenge-adjustments-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-extrabold text-slate-900">{rb.adjustTitle}</h2>
              <p className="mt-0.5 text-[12px] text-slate-500">
                {rb.adjustDesc}
              </p>
            </div>
            <span className="rounded-full bg-rose-50 px-2.5 py-1 text-[10.5px] font-bold text-rose-700">
              {formatMessage(rb.adjustActiveCount, { n: activeAdjustments.length })}
            </span>
          </div>

          {(active.adjustments ?? []).length > 0 ? (
            <ul className="mt-3 space-y-1.5">
              {(active.adjustments ?? []).map((adj) => (
                <li
                  key={adj.id}
                  data-testid={`challenge-adjustment-row-${adj.id}`}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[12px] ${
                    adj.revoked
                      ? "border-slate-200 bg-slate-50 text-slate-400"
                      : adj.km > 0
                        ? "border-emerald-200 bg-emerald-50/60"
                        : "border-rose-200 bg-rose-50/60"
                  }`}
                >
                  <div className="min-w-0">
                    <span className={`font-extrabold ${adj.revoked ? "line-through" : "text-slate-900"}`}>
                      {adj.targetType === "team" ? formatMessage(rb.teamPrefix, { name: adj.targetName }) : adj.targetName}
                    </span>{" "}
                    <span className={`font-mono font-extrabold ${adj.revoked ? "" : adj.km > 0 ? "text-emerald-700" : "text-rose-600"}`}>
                      {adj.km > 0 ? `${rb.handicap} ` : `${rb.penalty} `}
                      {signedKm(adj.km)}
                    </span>
                    {adj.reason ? <span className="ml-1.5 text-[11.5px] text-slate-600">· {adj.reason}</span> : null}
                    <span className="ml-1.5 text-[10.5px] text-slate-400">
                      {adj.createdAtLabel}
                      {adj.createdByName ? ` · ${adj.createdByName}` : ""}
                      {adj.revoked ? rb.revokedSuffix : ""}
                    </span>
                  </div>
                  {!adj.revoked ? (
                    <button
                      type="button"
                      data-testid={`challenge-adjustment-cancel-${adj.id}`}
                      className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-[10.5px] font-bold text-rose-600 hover:bg-rose-50"
                      disabled={busy === "adjust-cancel"}
                      onClick={() =>
                        void cancelAdjustment(
                          adj.id,
                          `${adj.targetType === "team" ? formatMessage(rb.teamPrefix, { name: adj.targetName }) : adj.targetName} ${signedKm(adj.km)}`,
                        )
                      }
                    >
                      {m.common.cancel}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}

          <form
            onSubmit={submitAdjustment}
            className="mt-3 space-y-2.5 rounded-xl border border-sky-100 bg-sky-50/40 p-3"
            data-testid="challenge-adjust-form"
          >
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="challenge-adjust-target-type" className="mb-1 block text-[11.5px] font-bold text-slate-700">
                  {rb.labelTargetKind}
                </label>
                <select
                  id="challenge-adjust-target-type"
                  data-testid="challenge-adjust-target-type"
                  className="field !py-1.5 !text-[12px]"
                  value={adjTargetType}
                  onChange={(e) =>
                    setAdjForm((f) => ({ ...f, targetType: e.target.value as "member" | "team", targetId: "" }))
                  }
                >
                  <option value="member">{rb.optionMember}</option>
                  {active.mode === "team" ? <option value="team">{rb.optionTeam}</option> : null}
                </select>
              </div>
              <div>
                <label htmlFor="challenge-adjust-target" className="mb-1 block text-[11.5px] font-bold text-slate-700">
                  {rb.labelTarget}
                </label>
                <select
                  id="challenge-adjust-target"
                  data-testid="challenge-adjust-target"
                  className="field !py-1.5 !text-[12px]"
                  value={adjForm.targetId}
                  onChange={(e) => setAdjForm((f) => ({ ...f, targetId: e.target.value }))}
                >
                  <option value="">{rb.targetSelect}</option>
                  {adjTargetType === "team"
                    ? effectiveTeams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))
                    : members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                </select>
              </div>
              <div>
                <label htmlFor="challenge-adjust-km" className="mb-1 block text-[11.5px] font-bold text-slate-700">
                  {rb.labelAdjustKm}
                </label>
                <input
                  id="challenge-adjust-km"
                  data-testid="challenge-adjust-km"
                  type="number"
                  step={0.5}
                  className="field !py-1.5 !text-[12px]"
                  value={adjForm.km}
                  onChange={(e) => setAdjForm((f) => ({ ...f, km: e.target.value }))}
                  placeholder={rb.phAdjustKm}
                />
              </div>
              <div>
                <label htmlFor="challenge-adjust-reason" className="mb-1 block text-[11.5px] font-bold text-slate-700">
                  {rb.labelReason}
                </label>
                <input
                  id="challenge-adjust-reason"
                  data-testid="challenge-adjust-reason"
                  className="field !py-1.5 !text-[12px]"
                  value={adjForm.reason}
                  maxLength={120}
                  onChange={(e) => setAdjForm((f) => ({ ...f, reason: e.target.value }))}
                  placeholder={rb.phReason}
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                data-testid="challenge-adjust-submit"
                className="btn-primary !px-3.5 !py-1.5 !text-[12px]"
                disabled={busy === "adjust-save" || !adjForm.targetId || !adjForm.km}
              >
                {busy === "adjust-save" ? rb.applying : Number(adjForm.km) < 0 ? rb.applyPenalty : rb.applyHandicap}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {showTeamSetup ? (
        <section className="panel p-5" data-testid="challenge-team-setup">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-extrabold text-slate-900">{rb.teamSetupTitle}</h2>
              <p className="mt-0.5 text-[12px] text-slate-500">
                {rb.teamSetupDesc}
              </p>
            </div>
            <span className="rounded-full bg-violet-50 px-2.5 py-1 text-[10.5px] font-bold text-violet-700">
              {formatMessage(rb.teamCount, { n: effectiveTeams.length })}
            </span>
          </div>

          {effectiveTeams.length > 0 ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {effectiveTeams.map((t) => (
                <div
                  key={t.id}
                  data-testid={`challenge-team-chip-${t.id}`}
                  className="panel-soft flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                >
                  {editingTeamId === t.id ? (
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                      <input
                        data-testid={`challenge-team-rename-input-${t.id}`}
                        aria-label={formatMessage(rb.renameAria, { name: t.name })}
                        className="field min-w-0 flex-1 !px-2 !py-1 !text-[12px]"
                        value={teamNameDraft}
                        maxLength={20}
                        onChange={(e) => setTeamNameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void renameTeam(t.id, t.color);
                          }
                        }}
                      />
                      <input
                        data-testid={`challenge-team-rename-desc-${t.id}`}
                        aria-label={formatMessage(rb.descAria, { name: t.name })}
                        className="field min-w-[160px] flex-1 !px-2 !py-1 !text-[11.5px]"
                        value={teamDescDraft}
                        maxLength={200}
                        onChange={(e) => setTeamDescDraft(e.target.value)}
                        placeholder={rb.phTeamDesc}
                      />
                      <button
                        type="button"
                        data-testid={`challenge-team-rename-save-${t.id}`}
                        className="btn-primary shrink-0 !px-2.5 !py-1 !text-[11.5px]"
                        disabled={busy === "team-rename" || !teamNameDraft.trim()}
                        onClick={() => void renameTeam(t.id, t.color)}
                      >
                        {busy === "team-rename" ? m.common.saving : m.common.save}
                      </button>
                      <button
                        type="button"
                        data-testid={`challenge-team-rename-cancel-${t.id}`}
                        className="btn-ghost shrink-0 !px-2.5 !py-1 !text-[11.5px]"
                        onClick={() => setEditingTeamId(null)}
                      >
                        {m.common.cancel}
                      </button>
                    </div>
                  ) : (
                    <>
                      <span className="inline-flex min-w-0 items-center gap-2 text-[13px] font-extrabold text-slate-900">
                        <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: t.color }} />
                        <span className="truncate">{t.name}</span>
                        <span className="shrink-0 text-[11px] font-bold text-slate-500">{formatMessage(rb.memberCount, { n: t.memberCount })}</span>
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          data-testid={`challenge-team-edit-${t.id}`}
                          className="rounded-lg border border-sky-200 bg-white px-2 py-1 text-[10.5px] font-bold text-blue-700 hover:bg-sky-50"
                          onClick={() => {
                            setEditingTeamId(t.id);
                            setTeamNameDraft(t.name);
                            setTeamDescDraft(t.description ?? "");
                            setMessage(null);
                          }}
                        >
                          {rb.renameBtn}
                        </button>
                        <button
                          type="button"
                          data-testid={`challenge-team-delete-${t.id}`}
                          className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-[10.5px] font-bold text-rose-600 hover:bg-rose-50"
                          disabled={busy === "team-delete"}
                          onClick={() => void deleteTeam(t.id, t.name)}
                        >
                          {rb.deleteBtn}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3.5 py-3 text-[12px] text-slate-500">
              {rb.noTeamsHint}
            </p>
          )}

          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label htmlFor="new-challenge-team-name" className="mb-1 block text-[12px] font-bold text-slate-700">
                {rb.labelNewTeam}
              </label>
              <input
                id="new-challenge-team-name"
                data-testid="challenge-new-team-name"
                className="field"
                value={newTeamName}
                maxLength={20}
                onChange={(e) => setNewTeamName(e.target.value)}
                placeholder={rb.phNewTeam}
              />
            </div>
            <div>
              <span className="mb-1 block text-[12px] font-bold text-slate-700">{rb.labelColor}</span>
              <div className="flex gap-1.5">
                {TEAM_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={formatMessage(rb.colorAria, { c })}
                    onClick={() => setNewTeamColor(c)}
                    className={`h-8 w-8 rounded-full ring-2 ring-offset-2 ring-offset-white ${
                      newTeamColor === c ? "ring-blue-500" : "ring-transparent"
                    }`}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </div>
            <button
              type="button"
              data-testid="challenge-team-add"
              className="btn-primary"
              disabled={busy === "team-add" || !newTeamName.trim()}
              onClick={addTeam}
            >
              {busy === "team-add" ? rb.adding : rb.addTeamBtn}
            </button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[12px]">
              <thead className="text-[11px] text-slate-500">
                <tr className="border-b border-sky-100">
                  <th className="py-2 pr-3 font-bold">{rb.thMember}</th>
                  <th className="py-2 pr-3 font-bold">{rb.thRole}</th>
                  <th className="py-2 font-bold">{rb.thTeam}</th>
                </tr>
              </thead>
              <tbody>
                {members.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-5 text-center text-slate-500">
                      {rb.noMembersRow}
                    </td>
                  </tr>
                ) : (
                  members.map((m) => (
                    <tr key={m.id} className="border-b border-sky-100">
                      <td className="py-2 pr-3">
                        <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                          {m.name}
                          {m.id === viewerId ? (
                            <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-600">
                              {rb.me}
                            </span>
                          ) : null}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-[11.5px] font-semibold text-slate-500">
                        {m.crewRole === "owner" ? rb.roleOwner : m.crewRole === "manager" ? rb.roleManager : rb.roleMember}
                      </td>
                      <td className="py-2">
                        <select
                          data-testid={`challenge-team-select-${m.id}`}
                          aria-label={formatMessage(rb.teamAssignAria, { name: m.name })}
                          className="field !w-36 !px-2 !py-1.5 !text-[12px]"
                          value={effectiveTeamId(m.id) ?? ""}
                          onChange={(e) => void assignTeam(m.id, m.name, e.target.value)}
                        >
                          <option value="">{rb.unassigned}</option>
                          {effectiveTeams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {history.length > 0 ? (
        <section className="panel p-5" data-testid="challenge-history">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-extrabold text-slate-900">{rb.historyTitle}</h2>
            <span className="text-[11px] text-slate-500">{formatMessage(rb.historyTotal, { n: history.length })}</span>
          </div>
          <ul className="mt-3 space-y-2.5">
            {history.map((board) => {
              const open = openHistoryId === board.id;
              return (
                <li
                  key={board.id}
                  data-testid={`challenge-history-item-${board.id}`}
                  className="rounded-2xl border border-sky-100 bg-white"
                >
                  <div className="flex items-start justify-between gap-3 px-4 py-3">
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      aria-expanded={open}
                      onClick={() => setOpenHistoryId(open ? null : board.id)}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13.5px] font-extrabold text-slate-900">{board.title}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                              board.mode === "team" ? "bg-violet-50 text-violet-700" : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {board.mode === "team" ? rb.modeTeam : rb.modeIndividual}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-slate-500">
                          {formatMessage(rb.historyLine, {
                            period: board.periodLabel,
                            km: formatKm(board.totalKm),
                            runs: board.totalRuns,
                          })}
                          {board.endedAtLabel ? formatMessage(rb.historyEndedSuffix, { label: board.endedAtLabel }) : ""}
                        </div>
                        <div className="mt-1 text-[12px] font-bold text-blue-700">
                          {board.winner
                            ? formatMessage(rb.historyWinner, {
                                name:
                                  board.winner.kind === "team"
                                    ? formatMessage(rb.teamWinner, { name: board.winner.name })
                                    : board.winner.name,
                                km: formatKm(board.winner.totalKm),
                              })
                            : rb.historyNoRecords}
                        </div>
                      </div>
                    </button>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <span className="text-[11.5px] font-bold text-blue-600">
                        {open ? rb.collapse : rb.details}
                      </span>
                      {canManage ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            data-testid={`challenge-history-edit-${board.id}`}
                            className="rounded-lg border border-sky-200 bg-white px-2 py-1 text-[10.5px] font-bold text-blue-700 hover:bg-sky-50"
                            disabled={busy !== null}
                            onClick={() => startEdit(board)}
                          >
                            {rb.editBtn}
                          </button>
                          <button
                            type="button"
                            data-testid={`challenge-history-delete-${board.id}`}
                            className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-[10.5px] font-bold text-rose-600 hover:bg-rose-50"
                            disabled={busy !== null}
                            onClick={() => void deleteChallenge(board.id, board.title)}
                          >
                            {rb.deleteBtn}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                  {open ? (
                    <div className="border-t border-sky-100 p-3">
                      <ChallengeBoardView board={board} viewerId={viewerId} viewerTeamId={viewerTeamId} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* 자체 확인 모달 — window.confirm() 대신 [취소]/[확인] + 처리 중 상태 + 실패 안내 */}
      <CrewModal
        open={pendingConfirm != null}
        onOpenChange={(open) => {
          if (!open && busy === null) setPendingConfirm(null);
        }}
        maxWidthClass="max-w-md"
        title={pendingConfirm?.title ?? ""}
        description={pendingConfirm?.description ?? ""}
      >
        <div className="space-y-3" data-testid="challenge-confirm-modal" data-confirm-key={pendingConfirm?.busyKey ?? ""}>
          {confirmError ? (
            <p
              role="alert"
              data-testid="challenge-confirm-error"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[12px] font-semibold text-rose-600"
            >
              {confirmError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              data-testid="challenge-confirm-cancel"
              disabled={busy !== null}
              onClick={() => setPendingConfirm(null)}
              className="btn-ghost !py-2 !text-[12.5px]"
            >
              {m.common.cancel}
            </button>
            <button
              type="button"
              data-testid="challenge-confirm-ok"
              disabled={busy !== null}
              onClick={() => void runPendingConfirm()}
              className="rounded-xl bg-rose-500 px-4 py-2 text-[12.5px] font-extrabold text-white transition hover:bg-rose-600 disabled:opacity-60"
            >
              {busy !== null ? rb.processing : pendingConfirm?.confirmLabel}
            </button>
          </div>
        </div>
      </CrewModal>

      {/* 성공·실패 토스트 — 화면 어디서든 결과를 바로 확인 */}
      {toast ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="challenge-toast"
          data-toast-type={toast.type}
          className={`pointer-events-none fixed inset-x-4 bottom-5 z-[80] mx-auto max-w-md rounded-2xl px-4 py-3 text-center text-[12.5px] font-extrabold text-white shadow-[0_18px_40px_-16px_rgba(15,23,42,0.55)] ${
            toast.type === "ok" ? "bg-emerald-600" : "bg-rose-600"
          }`}
        >
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}
