import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { BackButton } from "@/components/back-button";
import { CrewProfileHeader } from "@/components/crew-profile-header";
import { MemberAvatarStack } from "@/components/crew-card";
import { MemberNameButton } from "@/components/member-profile-modal";
import { getSession, isPendingCrewMember, sessionMemberForCrew } from "@/lib/auth";
import { cardBorderClass, cardFontClass } from "@/lib/card-styles";
import { getCrewDirectory } from "@/lib/crew-directory";
import { crewRegionEntries, regionEntryLabel, regionLabel } from "@/lib/regions";
import { getCurrentSeason, getMembersByCrew, getSeasonLogs, getTeamsByCrew } from "@/lib/data";
import { getCrewRoomPreview } from "@/lib/room-data";
import { categoryBadgeClass, formatKstShort, roomCategoryMeta } from "@/lib/room";
import { formatDuration, formatKm, formatKm2 } from "@/lib/format";
import { formatKoreanDate, formatShortDate } from "@/lib/kst";
import {
  CATEGORY_EMOJI,
  CATEGORY_LABELS,
  isActivityCategory,
  resolveRules,
  ruleChipLabels,
} from "@/lib/rules";
import { buildCrewStats, buildMemberStats, buildTeamStats } from "@/lib/stats";
import { getDb } from "@/lib/supabase";
import type { CrewMileageLogRow, CrewRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function CrewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const db = getDb();
  // 크루 · 대표 시즌 · 세션을 병렬로 조회
  const [{ data: crewData }, current, session] = await Promise.all([
    db.from("crews").select("*").eq("id", id).maybeSingle(),
    getCurrentSeason(),
    getSession(),
  ]);
  if (!crewData) notFound();
  const crew = crewData as CrewRow;

  const season = current?.season ?? null;
  const seasonPhase = current?.phase ?? null;
  const entry = current?.entries.find((e) => e.crew_id === crew.id) ?? null;
  if (!session) redirect(`/login?next=${encodeURIComponent(`/crews/${id}`)}`);
  if (isPendingCrewMember(session) && session.crew?.id === crew.id) redirect("/home");
  const crewScoped = sessionMemberForCrew(session, crew.id);
  const isRoomMember = Boolean(crewScoped && (crewScoped.membership.joinStatus ?? "approved") === "approved");

  const [teams, members, logs, roomPreview, directory] = await Promise.all([
    getTeamsByCrew(crew.id),
    getMembersByCrew(crew.id),
    season ? getSeasonLogs(season, crew.id) : Promise.resolve([] as CrewMileageLogRow[]),
    isRoomMember ? getCrewRoomPreview(crew.id, session?.member.id ?? null) : Promise.resolve([]),
    getCrewDirectory(),
  ]);
  const crewEntry = directory.entries.find((e) => e.id === crew.id) ?? null;

  const stat = buildCrewStats({
    crews: [crew],
    entries: entry ? [entry] : [],
    members,
    logs,
  })[0];
  const teamStats = buildTeamStats({ teams, members, logs });
  const memberStats = buildMemberStats({ members, logs });
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const memberById = new Map(members.map((m) => [m.id, m]));
  const rules = season ? resolveRules(season, entry) : null;
  const teamTotal = teamStats.reduce((sum, t) => sum + t.totalKm, 0);
  const topTwo = teamStats.slice(0, 2);

  return (
    <div className="space-y-5">
      {crewEntry ? <CrewProfileHeader entry={crewEntry} windowDays={directory.windowDays} /> : null}
      {/* Crew hero */}
      <section className="panel relative overflow-hidden p-5 sm:p-7">
        <div
          className="absolute inset-x-0 top-0 h-1.5"
          style={{ background: crew.color }}
        />
        <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full blur-3xl opacity-25" style={{ background: crew.color }} />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-bold">
              <BackButton fallbackHref="/board" testId="crew-page-back" />
              <span className="rounded-full px-2.5 py-1" style={{ background: `${crew.color}22`, color: crew.color }}>
                {entry
                  ? seasonPhase === "ended"
                    ? "지난 시즌 참전"
                    : seasonPhase === "scheduled"
                      ? "이번 시즌 참전 예정"
                      : "이번 시즌 참전 중"
                  : seasonPhase === "ended"
                    ? "지난 시즌 미참전"
                    : "이번 시즌 미참전"}
              </span>
              <AutoRefresh />
            </div>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
              {crew.name}
            </h1>
            <p className="mt-1.5 text-[13px] text-slate-700">{crew.tagline ?? "러닝 크루"}</p>
            {season && (
              <p className="mt-2 text-[12px] text-slate-500">
                {season.name} · {formatKoreanDate(season.start_date)} ~ {formatKoreanDate(season.end_date)}
              </p>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="panel-soft px-3 py-3 text-center">
              <div className="text-[10px] font-semibold text-slate-500">총 누적</div>
              <div className="mt-0.5 text-xl font-extrabold text-blue-600">{formatKm(stat.totalKm)}</div>
              <div className="text-[10px] text-slate-500">km</div>
            </div>
            <div className="panel-soft px-3 py-3 text-center">
              <div className="text-[10px] font-semibold text-slate-500">1인 평균</div>
              <div className="mt-0.5 text-xl font-extrabold text-slate-900">{formatKm(stat.avgPerMemberKm)}</div>
              <div className="text-[10px] text-slate-500">km</div>
            </div>
            <div className="panel-soft px-3 py-3 text-center">
              <div className="text-[10px] font-semibold text-slate-500">크루원</div>
              <div className="mt-0.5 text-xl font-extrabold text-slate-900">{stat.memberCount}</div>
              <div className="text-[10px] text-slate-500">명</div>
            </div>
          </div>
        </div>

        {entry && stat.targetKm ? (
          <div className="relative mt-5">
            <div className="mb-1.5 flex items-center justify-between text-[12px]">
              <span className="font-semibold text-slate-700">팀 목표 {formatKm(stat.targetKm)}km</span>
              <span className="font-extrabold text-blue-600">
                {Math.round(stat.achievementPct ?? 0)}% 달성
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-sky-50">
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.min(100, stat.achievementPct ?? 0)}%`, background: crew.color }}
              />
            </div>
          </div>
        ) : null}

        {rules && (
          <div className="relative mt-4 flex flex-wrap gap-1.5">
            {ruleChipLabels(rules).map((label) => (
              <span key={label} className="chip">
                {label.startsWith("인정 종목 ")
                  ? `인정 종목 ${label
                      .slice("인정 종목 ".length)
                      .split(" · ")
                      .map((t) => (isActivityCategory(t) ? CATEGORY_LABELS[t] : t))
                      .join(" · ")}`
                  : label}
              </span>
            ))}
            <span className="chip">시즌 점수에만 적용</span>
          </div>
        )}
      </section>

      {/* 크루 소개 카드 (구독 꾸미기 반영) */}
      <section className={`crew-card ${cardBorderClass(crew.card_border_style)} p-5 sm:p-6`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold tracking-wide text-blue-600">CREW INTRO</span>
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-slate-800">
              📍 {regionLabel(crew.region, crew.region_city)}
            </span>
            {crewRegionEntries(crew)
              .slice(1)
              .map((r, idx) => (
                <span
                  key={`${r.region}-${r.regionCity ?? idx}`}
                  data-testid={`crew-intro-extra-region-${idx}`}
                  title={regionEntryLabel(r)}
                  className="rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 ring-1 ring-sky-100"
                >
                  📍 {regionLabel(r.region, r.regionCity)}
                </span>
              ))}
          </span>
        </div>
        <h2 className={`mt-2.5 text-[19px] font-extrabold tracking-tight text-slate-900 sm:text-[21px] ${cardFontClass(crew.card_font_style)}`}>
          {crew.name}
        </h2>
        {crew.tagline && <p className="mt-0.5 text-[13px] font-semibold text-slate-700">{crew.tagline}</p>}
        <p className={`mt-3 text-[13.5px] leading-[1.8] whitespace-pre-line text-slate-800 ${cardFontClass(crew.card_font_style)}`}>
          {crew.description ?? "아직 크루 소개글이 등록되지 않았습니다."}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-sky-100 pt-3.5 text-[12px] text-slate-500">
          <span>
            📍 메인 활동 장소 <b className="font-semibold text-slate-800">{crew.main_spot ?? "미등록"}</b>
            {crewRegionEntries(crew).length > 1 ? (
              <span className="ml-1 text-slate-500">
                · 추가 {crewRegionEntries(crew)
                  .slice(1)
                  .map(regionEntryLabel)
                  .join(" / ")}
              </span>
            ) : null}
          </span>
          <span>
            🏃 정기런 <b className="font-semibold text-slate-800">{crew.regular_run_info ?? "미등록"}</b>
          </span>
          <span className="inline-flex flex-wrap items-center gap-2">
            👥 크루원 <b className="font-semibold text-slate-800">{stat.memberCount}명</b>
            <MemberAvatarStack
              avatars={crewEntry?.memberAvatars ?? []}
              total={stat.memberCount}
              size={22}
              testIdPrefix="crew-page"
            />
          </span>
          <span>
            📅 결성 <b className="font-semibold text-slate-800">{formatKoreanDate(crew.created_at.slice(0, 10))}</b>
          </span>
        </div>
      </section>

      {/* 크루방 (카페) */}
      <section className="panel p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-[15px] font-extrabold text-slate-900">🏠 {crew.name} 크루방</h2>
            <p className="mt-0.5 text-[12px] text-slate-500">
              공지 · 정기런·번개 참석 · 훈련인증·자유 · 코스·대회 · 장비·질문
            </p>
          </div>
          <Link href={`/crews/${crew.id}/room`} className="btn-primary !py-2 !text-[13px]">
            크루방 들어가기 →
          </Link>
        </div>
        {!isRoomMember ? (
          <p className="mt-3 rounded-xl border border-sky-100 bg-sky-50 px-3.5 py-3 text-[12px] text-slate-700">
            🔒 크루방은 <b className="text-slate-900">{crew.name}</b> 크루원 전용 공간입니다.{" "}
            <Link href={`/login?next=${encodeURIComponent(`/crews/${crew.id}/room`)}`} className="font-bold text-blue-600 hover:underline">
              로그인 · 크루 합류 후 이용 →
            </Link>
          </p>
        ) : roomPreview.length > 0 ? (
          <ul className="mt-3 divide-y divide-sky-100">
            {roomPreview.map((p) => {
              const meta = roomCategoryMeta(p.category);
              return (
                <li key={p.id}>
                  <Link
                    href={`/crews/${crew.id}/room/${p.id}`}
                    className="flex items-center gap-2 py-2.5 hover:opacity-90"
                  >
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${categoryBadgeClass(p.category)}`}>
                      {meta.icon} {meta.label}
                    </span>
                    {p.pinned && <span className="shrink-0 text-[11px]">📌</span>}
                    <span className="min-w-0 flex-1 truncate text-[13px] font-bold text-slate-900">
                      {p.title}
                    </span>
                    <span className="shrink-0 text-[11px] text-slate-500">
                      💬 {p.commentCount} · {formatKstShort(p.created_at)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-3 text-[12px] text-slate-500">아직 글이 없습니다. 첫 글을 남겨 크루방을 열어 보세요.</p>
        )}
      </section>

      {/* 크루 내부 팀전 */}
      <section className="panel p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-extrabold text-slate-900">⚔️ 크루 내부 팀전</h2>
          <span className="text-[11px] text-slate-500">팀별 총 인정 거리</span>
        </div>
        {teamStats.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-slate-500">
            아직 팀이 없습니다. 크루 관리 화면에서 팀을 만들고 크루원을 배정하세요.
          </p>
        ) : (
          <>
            {topTwo.length === 2 && teamTotal > 0 && (
              <div className="mb-5">
                <div className="mb-2 flex items-center justify-between text-[13px] font-bold">
                  <span style={{ color: topTwo[0].team.color }}>
                    {topTwo[0].totalKm > topTwo[1].totalKm
                      ? `${topTwo[0].team.name} 리드 중 🏁`
                      : topTwo[0].totalKm === topTwo[1].totalKm && topTwo[0].totalKm > 0
                        ? "동점! 팽팽한 승부"
                        : `${topTwo[1].team.name} 리드 중 🏁`}
                  </span>
                  <span className="text-slate-500">
                    {formatKm(topTwo[0].totalKm)}km vs {formatKm(topTwo[1].totalKm)}km
                  </span>
                </div>
                <div className="flex h-4 w-full overflow-hidden rounded-full bg-sky-50">
                  <div
                    className="h-full transition-all"
                    style={{
                      width: `${(topTwo[0].totalKm / Math.max(teamTotal, 0.01)) * 100}%`,
                      background: topTwo[0].team.color,
                    }}
                  />
                  <div
                    className="h-full transition-all"
                    style={{
                      width: `${(topTwo[1].totalKm / Math.max(teamTotal, 0.01)) * 100}%`,
                      background: topTwo[1].team.color,
                    }}
                  />
                </div>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {teamStats.map((t, i) => (
                <div key={t.team.id} className="panel-soft p-4">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-[14px] font-extrabold text-slate-900">
                      <span className="h-3 w-3 rounded-full" style={{ background: t.team.color }} />
                      {t.team.name}
                    </span>
                    <span className="text-[11px] font-bold text-slate-500">#{i + 1}</span>
                  </div>
                  <div className="mt-2 text-2xl font-extrabold" style={{ color: t.team.color }}>
                    {formatKm(t.totalKm)}
                    <span className="ml-1 text-[12px] font-bold text-slate-500">km</span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    팀원 {t.memberCount}명 · 1인 평균 {formatKm(t.avgPerMemberKm)}km · {t.runCount}회
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-5">
        {/* 크루원 랭킹 */}
        <section className="panel min-w-0 p-5 lg:col-span-2">
          <h2 className="mb-3 text-[15px] font-extrabold text-slate-900">🥇 크루원 랭킹</h2>
          {memberStats.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-slate-500">아직 크루원이 없습니다.</p>
          ) : (
            <ol className="space-y-2.5">
              {memberStats.map((m, i) => {
                const team = m.member.team_id ? teamById.get(m.member.team_id) : null;
                return (
                  <li key={m.member.id} className="flex min-w-0 items-center gap-3">
                    <span className="w-5 shrink-0 text-center text-[12px] font-extrabold text-slate-500">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-bold text-slate-900">
                        <MemberNameButton memberId={m.member.id} name={m.member.name} className="min-w-0 truncate font-bold text-slate-900" />
                        {team && (
                          <span
                            className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ background: `${team.color}22`, color: team.color }}
                          >
                            {team.name}
                          </span>
                        )}
                        {m.member.crew_role && m.member.crew_role !== "member" && (
                          <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] text-slate-700">
                            {m.member.crew_role === "owner" ? "크루장" : "운영진"}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-sky-50">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, (m.totalKm / Math.max(memberStats[0]?.totalKm ?? 1, 0.01)) * 100)}%`,
                            background: team?.color ?? crew.color,
                          }}
                        />
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-[13px] font-bold text-blue-600">
                        {formatKm(m.totalKm)}km
                      </div>
                      <div className="text-[10px] text-slate-500">{m.runCount}회</div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* 최근 피드 */}
        <section className="panel min-w-0 p-5 lg:col-span-3">
          <h2 className="mb-3 text-[15px] font-extrabold text-slate-900">🔥 최근 러닝 피드</h2>
          {logs.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-slate-500">
              이번 시즌 기록이 아직 없습니다.
            </p>
          ) : (
            <ul className="divide-y divide-sky-100">
              {logs.slice(0, 15).map((log) => {
                const member = memberById.get(log.member_id);
                const team = log.team_id ? teamById.get(log.team_id) : null;
                const garmin = log.source === "garmin";
                const suunto = log.source === "suunto";
                const coros = log.source === "coros";
                const fileUpload = log.source === "file_upload";
                return (
                  <li key={log.id} className="flex items-center gap-3 py-3">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base"
                      style={{ background: `${team?.color ?? crew.color}22` }}
                    >
                      {isActivityCategory(log.activity_type)
                        ? CATEGORY_EMOJI[log.activity_type]
                        : "🏃"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-1.5 text-[13px]">
                        {member ? (
                          <MemberNameButton memberId={member.id} name={member.name} className="font-bold text-slate-900" />
                        ) : (
                          <span className="font-bold text-slate-900">크루원</span>
                        )}
                        {team && (
                          <span className="text-[11px]" style={{ color: team.color }}>
                            {team.name}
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
                          {garmin ? "⌚ 가민 자동 인증" : suunto ? "⌚ 순토 자동 인증" : coros ? "⌚ 코로스 자동 인증" : fileUpload ? "📁 파일 업로드" : "✍️ 직접 입력"}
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
                          실제 {formatKm2(log.distance_km)}km
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
