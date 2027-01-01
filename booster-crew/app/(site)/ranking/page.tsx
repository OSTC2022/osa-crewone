import type { Metadata } from "next";
import Link from "next/link";

import { MemberNameButton } from "@/components/member-profile-modal";
import { OfficialRecordDelete } from "@/components/official-record-delete";
import { OfficialRecordForm } from "@/components/official-record-form";
import { OpenOfficialRecordButton } from "@/components/open-official-record-button";
import { ProofImageLink } from "@/components/proof-image-link";
import { RankingFilterBar, type RankingCounts } from "@/components/ranking-filter-bar";
import { getSession, isApprovedMember, isPlatformAdmin, isPendingCrewMember } from "@/lib/auth";
import { isoToKstDateKey } from "@/lib/kst";
import { formatMessage, getMessages, type Messages } from "@/lib/i18n/messages";
import { localizeAgeGroupLabel, runnerCountLabel } from "@/lib/i18n/labels";
import { getRequestLocale, getRequestMessages } from "@/lib/i18n/server";
import {
  AGE_GROUP_TABS,
  OFFICIAL_DISTANCES,
  REGION_FILTER_ALL,
  REGION_FILTER_OPTIONS,
  normalizeAgeTab,
  normalizeGenderTab,
  normalizeOfficialDistance,
  normalizeRegionFilter,
  provinceShortLabel,
  type GenderTabId,
  type OfficialDistanceId,
} from "@/lib/official-records";
import {
  loadOfficialRecords,
  sortOfficialRecordsByTime,
  type OfficialRecordView,
} from "@/lib/official-records-data";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const rk = (await getRequestMessages()).ranking;
  return {
    title: rk.metaTitle,
    description: rk.metaDescription,
    alternates: { canonical: "/ranking" },
  };
}

const PAGE_SIZE = 100;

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

function formatDateKey(dateKey: string | null): string {
  if (!dateKey) return "-";
  return dateKey.replace(/-/g, ".");
}

function genderText(gender: OfficialRecordView["gender"], rk: Messages["ranking"]): string | null {
  return gender === "male" ? rk.male : gender === "female" ? rk.female : null;
}

export default async function RankingPage({
  searchParams,
}: {
  searchParams: Promise<{
    event?: string;
    age?: string;
    gender?: string;
    region?: string;
    scope?: string;
    page?: string;
    me?: string;
    /** 완주 기록증에서 1탭으로 넘어오는 인증 제출 프리필 */
    submit?: string;
    race?: string;
    time?: string;
    date?: string;
  }>;
}) {
  const sp = await searchParams;
  const locale = await getRequestLocale();
  const m = getMessages(locale);
  const rk = m.ranking;
  const or = m.officialRecord;
  const distance: OfficialDistanceId = normalizeOfficialDistance(sp.event);
  const ageTab = normalizeAgeTab(sp.age);
  const genderTab: GenderTabId = normalizeGenderTab(sp.gender);
  const regionFilter = normalizeRegionFilter(sp.region);
  const scope: "all" | "crew" = sp.scope === "crew" ? "crew" : "all";
  const showMe = sp.me === "1";
  // 완주 기록증 → 공식랭킹 인증 제출 1탭 연결 — 폼 자동 열림 + 대회명·종목·기록·날짜 미리 채움
  const submitOpen = sp.submit === "1";
  const submitRace = submitOpen ? String(sp.race ?? "").trim().slice(0, 80) : "";
  const submitTime = submitOpen ? String(sp.time ?? "").trim().slice(0, 12) : "";
  const submitDate = submitOpen && /^\d{4}-\d{2}-\d{2}$/.test(String(sp.date ?? "")) ? String(sp.date) : "";
  const submitQs = new URLSearchParams();
  if (submitOpen) {
    submitQs.set("submit", "1");
    submitQs.set("event", distance);
    if (submitRace) submitQs.set("race", submitRace);
    if (submitTime) submitQs.set("time", submitTime);
    if (submitDate) submitQs.set("date", submitDate);
  }
  const submitLoginNext = submitOpen ? `/login?next=${encodeURIComponent(`/ranking?${submitQs.toString()}`)}` : undefined;

  // 로그인 세션과 활성 공식기록 전체를 병렬로 불러와 종목별 필터·카운트를 메모리에서 계산 (추가 쿼리 없음)
  const [session, all] = await Promise.all([getSession(), loadOfficialRecords({ includeDeleted: false })]);
  const member = session?.member ?? null;
  const crew = session?.crew ?? null;
  const myCrewId = crew?.id ?? null;
  const isAdmin = isPlatformAdmin(member);
  const pending = isPendingCrewMember(session);
  const myTotalCount = member ? all.filter((r) => r.memberId === member.id && r.status === "active").length : 0;

  const passScope = (r: OfficialRecordView) => scope === "all" || (myCrewId !== null && r.crewId === myCrewId);
  const passAge = (r: OfficialRecordView) => ageTab === "all" || r.ageGroupId === ageTab;
  const passGender = (r: OfficialRecordView) => genderTab === "all" || r.gender === genderTab;
  const passRegion = (r: OfficialRecordView) =>
    regionFilter === REGION_FILTER_ALL || r.crewProvinces.includes(regionFilter);
  const passEvent = (r: OfficialRecordView, d: string) => r.distance === d;

  const filtered = sortOfficialRecordsByTime(
    all.filter(
      (r) => passEvent(r, distance) && passScope(r) && passAge(r) && passGender(r) && passRegion(r),
    ),
  );
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const parsedPage = Number.parseInt(sp.page ?? "1", 10);
  const page = Math.min(Math.max(1, Number.isFinite(parsedPage) ? parsedPage : 1), totalPages);
  const startIdx = (page - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(startIdx, startIdx + PAGE_SIZE);
  const podiumRows = page === 1 ? filtered.slice(0, 3) : [];
  const listRows = page === 1 ? pageRows.slice(3) : pageRows;
  const listStartRank = page === 1 ? 4 : startIdx + 1;

  const myIdx = member ? filtered.findIndex((r) => r.memberId === member.id) : -1;
  const myRank = myIdx >= 0 ? myIdx + 1 : null;
  const myRecord = myIdx >= 0 ? filtered[myIdx] : null;
  const myPage = myRank ? Math.ceil(myRank / PAGE_SIZE) : null;

  // 필터별 카운트 — 해당 필터를 제외한 나머지 조건을 적용한 수
  const eventPool = all.filter((r) => passScope(r) && passAge(r) && passGender(r) && passRegion(r));
  const eventCounts: Record<string, number> = {};
  for (const d of OFFICIAL_DISTANCES) {
    eventCounts[d.id] = eventPool.filter((r) => r.distance === d.id).length;
  }
  const scopePool = all.filter((r) => passEvent(r, distance) && passAge(r) && passGender(r) && passRegion(r));
  const scopeCounts = {
    all: scopePool.length,
    crew: myCrewId ? scopePool.filter((r) => r.crewId === myCrewId).length : 0,
  };
  const agePool = all.filter((r) => passEvent(r, distance) && passScope(r) && passGender(r) && passRegion(r));
  const ageCounts: Record<string, number> = { all: agePool.length };
  for (const t of AGE_GROUP_TABS) {
    if (t.id !== "all") ageCounts[t.id] = agePool.filter((r) => r.ageGroupId === t.id).length;
  }
  const genderPool = all.filter((r) => passEvent(r, distance) && passScope(r) && passAge(r) && passRegion(r));
  const genderCounts: Record<string, number> = {
    all: genderPool.length,
    male: genderPool.filter((r) => r.gender === "male").length,
    female: genderPool.filter((r) => r.gender === "female").length,
  };
  const regionPool = all.filter((r) => passEvent(r, distance) && passScope(r) && passAge(r) && passGender(r));
  const regionCounts: Record<string, number> = {};
  for (const opt of REGION_FILTER_OPTIONS) {
    regionCounts[opt.id] = regionPool.filter((r) => r.crewProvinces.includes(opt.id)).length;
  }
  const counts: RankingCounts = {
    event: eventCounts,
    scope: scopeCounts,
    age: ageCounts,
    gender: genderCounts,
    region: regionCounts,
  };

  const canRegister = Boolean(
    member &&
      crew &&
      (crew.approval_status ?? "approved") === "approved" &&
      isApprovedMember(member),
  );
  let blockReason: string | null = null;
  if (member && !canRegister) {
    if (pending) blockReason = or.blockPending;
    else if (!crew) blockReason = or.blockNoCrew;
    else blockReason = or.blockCrewNotApproved;
  }

  const activeEvent = OFFICIAL_DISTANCES.find((d) => d.id === distance) ?? OFFICIAL_DISTANCES[0];

  function rankingHref(opts: { page?: number } = {}): string {
    const p = new URLSearchParams();
    p.set("event", distance);
    if (scope === "crew") p.set("scope", "crew");
    if (ageTab !== "all") p.set("age", ageTab);
    if (genderTab !== "all") p.set("gender", genderTab);
    if (regionFilter !== "all") p.set("region", regionFilter);
    const pg = opts.page ?? 1;
    if (pg > 1) p.set("page", String(pg));
    return `/ranking?${p.toString()}`;
  }
  const myRankHref = myRank && myPage ? `${rankingHref({ page: myPage })}&me=1#my-rank-row` : "#";

  const podiumItems = [
    { row: podiumRows[1], rank: 2 },
    { row: podiumRows[0], rank: 1 },
    { row: podiumRows[2], rank: 3 },
  ].filter((item): item is { row: OfficialRecordView; rank: number } => Boolean(item.row));

  return (
    <div className="space-y-5" data-testid="ranking-page">
      {/* 상단 한 줄 바 — 제목 + [＋ 기록 등록] (설명·안내 박스는 제거, 안내는 등록 팝업 안으로) */}
      <section
        className="panel flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5"
        data-testid="ranking-header"
      >
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">{rk.heading}</h1>
        <OpenOfficialRecordButton />
      </section>

      {/* 내 랭킹 요약 + [내 랭킹 바로가기] — 현재 필터 조건에 내 공식 기록이 있을 때만 */}
      {member && myRecord && myRank && myPage ? (
        <section
          data-testid="ranking-my-rank"
          className="flex flex-col gap-2.5 rounded-2xl border border-blue-200 bg-white px-4 py-3 shadow-soft sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <div className="text-[11px] font-extrabold text-blue-600">{rk.myRankLabel}</div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13px] font-bold text-slate-800">
              <span data-testid="ranking-my-position" className="text-[19px] font-extrabold text-blue-700">
                {formatMessage(rk.rankPlace, { rank: myRank })}
              </span>
              <span className="text-[12px] font-semibold text-slate-500">{runnerCountLabel(rk.totalPeople, rk.totalPeopleOne, total)}</span>
              <span className="font-mono text-[14px] font-extrabold text-slate-900">{myRecord.timeLabel}</span>
              <span className="truncate text-[12px] text-slate-500">{myRecord.raceName}</span>
              <span className="text-[11px] font-semibold text-slate-400">
                {formatMessage(rk.pageLabel, { page: myPage, range: startIdxOf(myPage, total, rk) })}
              </span>
            </div>
          </div>
          <Link
            href={myRankHref}
            data-testid="ranking-my-rank-link"
            className="btn-primary shrink-0 !px-4 !py-2 !text-[12.5px]"
          >
            {rk.goMyRank}
          </Link>
        </section>
      ) : null}

      {/* 다중 필터 — 범위 · 종목 · 나이대 · 성별 · 지역 */}
      <RankingFilterBar
        distance={distance}
        scope={scope}
        age={ageTab}
        gender={genderTab}
        region={regionFilter}
        hasCrew={Boolean(myCrewId)}
        myCrewName={crew?.name ?? null}
        counts={counts}
      />

      {/* 포디움 (1~3위) */}
      {podiumItems.length > 0 ? (
        <section
          data-testid="ranking-podium"
          aria-label={formatMessage(rk.podiumAria, { event: activeEvent.label })}
          className="grid grid-cols-3 items-end gap-2 sm:gap-3"
        >
          {podiumItems.map(({ row, rank }) => {
            const isMine = Boolean(member && row.memberId === member.id);
            const isTarget = isMine && showMe && myRank === rank;
            const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : "🥉";
            const cardTone =
              rank === 1
                ? "border-amber-300 bg-gradient-to-b from-amber-50 via-white to-white pt-5 pb-5 sm:pt-6 sm:pb-7"
                : rank === 2
                  ? "border-slate-200 bg-gradient-to-b from-slate-50 to-white mt-5 pt-4 pb-4 sm:mt-7"
                  : "border-orange-200 bg-gradient-to-b from-orange-50 to-white mt-5 pt-4 pb-4 sm:mt-7";
            const highlight = isTarget
              ? "ring-2 ring-blue-500 ring-offset-2 ring-offset-sky-50"
              : isMine
                ? "ring-1 ring-blue-300"
                : "";
            return (
              <article
                key={row.id}
                id={isMine && myRank === rank ? "my-rank-row" : undefined}
                data-testid={`ranking-podium-${rank}`}
                data-member-id={row.memberId}
                className={`relative flex min-w-0 flex-col items-center rounded-2xl border px-2 pt-4 pb-4 text-center shadow-soft sm:px-4 ${cardTone} ${highlight}`}
              >
                <div className="flex flex-col items-center">
                  <span className={rank === 1 ? "text-[30px] leading-none" : "text-[24px] leading-none"} aria-hidden>
                    {medal}
                  </span>
                  <span
                    className={`mt-1 rounded-full px-2 py-0.5 text-[10.5px] font-extrabold ${
                      rank === 1
                        ? "bg-amber-200 text-amber-900"
                        : rank === 2
                          ? "bg-slate-200 text-slate-700"
                          : "bg-orange-200 text-orange-800"
                    }`}
                  >
                    {formatMessage(rk.rankPlace, { rank })}
                  </span>
                </div>
                <div className="mt-1.5 flex max-w-full items-center justify-center">
                  <MemberNameButton
                    memberId={row.memberId}
                    name={row.memberName}
                    className={`max-w-full truncate ${rank === 1 ? "text-[15px]" : "text-[13.5px]"} font-extrabold text-slate-900`}
                    showAvatar={false}
                  />
                </div>
                <span
                  className="mt-0.5 inline-flex max-w-full items-center gap-1 truncate text-[10.5px] font-bold"
                  style={{ color: row.crewColor }}
                >
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: row.crewColor }} />
                  <span className="truncate">{row.crewName}</span>
                </span>
                <div
                  className={`mt-1.5 font-mono leading-none font-extrabold tracking-tight text-blue-600 ${
                    rank === 1 ? "text-[22px] sm:text-[26px]" : "text-[18px] sm:text-[21px]"
                  }`}
                >
                  {row.timeLabel}
                </div>
                <div className="mt-1.5 w-full truncate text-[10.5px] font-semibold text-slate-600" title={row.raceName}>
                  {row.raceName}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center justify-center gap-x-1.5 text-[10px] text-slate-400">
                  <span className="rounded-full bg-sky-50 px-1.5 py-0.5 font-bold text-slate-500">{localizeAgeGroupLabel(row.ageGroup, locale)}</span>
                  {genderText(row.gender, rk) ? (
                    <span className="rounded-full bg-sky-50 px-1.5 py-0.5 font-bold text-slate-500">
                      {genderText(row.gender, rk)}
                    </span>
                  ) : null}
                  {row.crewRegion ? (
                    <span className="rounded-full bg-sky-50 px-1.5 py-0.5 font-bold text-slate-500">
                      {rk.provinces[row.crewRegion] ?? provinceShortLabel(row.crewRegion)}
                    </span>
                  ) : null}
                </div>
              </article>
            );
          })}
        </section>
      ) : null}

      {/* 랭킹 리스트 (4위~ · 100명 단위 페이지) */}
      <section id="ranking-list" className="panel scroll-mt-20 p-4 sm:p-5" data-testid="ranking-list-section">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[14px] font-extrabold text-slate-900">
            {formatMessage(rk.listTitle, { event: activeEvent.label })}
            <span className="ml-1.5 text-[11.5px] font-bold text-slate-500">{runnerCountLabel(rk.listTotal, rk.listTotalOne, total)}</span>
          </h2>
          {total > 0 ? (
            <span className="text-[11px] font-semibold text-slate-400">
              {page === 1 && podiumRows.length > 0
                ? formatMessage(rk.rangePodium, { to: Math.min(page * PAGE_SIZE, total) })
                : formatMessage(rk.rangePlain, { from: startIdx + 1, to: Math.min(page * PAGE_SIZE, total) })}
            </span>
          ) : null}
        </div>

        <div className="mt-3 overflow-x-auto">
          {total === 0 ? (
            <div
              className="rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-4 py-10 text-center"
              data-testid="ranking-empty"
            >
              <p className="text-[14px] font-bold text-slate-800">
                {scope === "crew"
                  ? rk.emptyCrewTitle
                  : formatMessage(rk.emptyTitle, { event: activeEvent.label })}
              </p>
              <p className="mt-1 text-[12px] text-slate-500">
                {scope === "crew" ? rk.emptyCrewBody : rk.emptyBody}
              </p>
            </div>
          ) : listRows.length === 0 ? (
            <div
              className="rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-4 py-8 text-center text-[12.5px] font-semibold text-slate-500"
              data-testid="ranking-no-list-rows"
            >
              {page === 1 ? rk.allPodium : rk.noRows}
            </div>
          ) : (
            <table className="w-full min-w-[860px] border-collapse text-left" data-testid="ranking-table">
              <thead>
                <tr className="border-b border-sky-100 text-[11px] font-bold text-slate-500">
                  <th className="px-2 py-2.5 text-center">{rk.colRank}</th>
                  <th className="px-2 py-2.5">{rk.colName}</th>
                  <th className="px-2 py-2.5">{rk.colCrew}</th>
                  <th className="px-2 py-2.5">{rk.colRegion}</th>
                  <th className="px-2 py-2.5 text-center">{rk.colAgeGender}</th>
                  <th className="px-2 py-2.5 text-right">{rk.colRecord}</th>
                  <th className="px-2 py-2.5">{rk.colRace}</th>
                  <th className="px-2 py-2.5 text-center">{rk.colVerified}</th>
                  {isAdmin ? <th className="px-2 py-2.5 text-right">{rk.colManage}</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-sky-50">
                {listRows.map((r, i) => {
                  const rank = listStartRank + i;
                  const isMine = Boolean(member && r.memberId === member.id);
                  const isTarget = isMine && showMe && myRank === rank;
                  return (
                    <tr
                      key={r.id}
                      id={isMine && myRank === rank ? "my-rank-row" : undefined}
                      data-testid="ranking-row"
                      data-rank={rank}
                      data-member-id={r.memberId}
                      data-mine={isMine ? "true" : "false"}
                      className={`text-[13px] transition-colors ${
                        isTarget
                          ? "bg-blue-100/80 ring-2 ring-inset ring-blue-400"
                          : isMine
                            ? "bg-blue-50/70"
                            : "hover:bg-sky-50/60"
                      }`}
                    >
                      <td className="px-2 py-2.5 text-center">
                        <RankBadge rank={rank} />
                      </td>
                      <td className="px-2 py-2.5">
                        <MemberNameButton
                          memberId={r.memberId}
                          name={r.memberName}
                          className="font-bold text-slate-900"
                        />
                      </td>
                      <td className="px-2 py-2.5">
                        <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: r.crewColor }}>
                          <span className="h-2 w-2 rounded-full" style={{ background: r.crewColor }} />
                          {r.crewName}
                        </span>
                      </td>
                      <td className="px-2 py-2.5">
                        {r.crewRegion ? (
                          <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                            {rk.provinces[r.crewRegion] ?? provinceShortLabel(r.crewRegion)}
                            {r.crewProvinces.length > 1 ? formatMessage(rk.extraRegion, { count: r.crewProvinces.length - 1 }) : ""}
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-center">
                        <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                          {localizeAgeGroupLabel(r.ageGroup, locale)}
                        </span>
                        {genderText(r.gender, rk) ? (
                          <span className="ml-1 text-[11px] font-bold text-slate-500">{genderText(r.gender, rk)}</span>
                        ) : null}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <div className="font-mono text-[14px] font-extrabold text-blue-600">{r.timeLabel}</div>
                        <div className="font-mono text-[10.5px] text-slate-400">{formatMessage(rk.avgPace, { pace: r.paceLabel })}</div>
                      </td>
                      <td className="max-w-[220px] px-2 py-2.5">
                        <div className="truncate font-semibold text-slate-800">{r.raceName}</div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {r.proofUrl ? (
                            <a
                              href={r.proofUrl}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              data-testid={`ranking-proof-url-${r.id}`}
                              className="text-[10.5px] font-bold text-blue-600 underline"
                            >
                              {rk.proofLink}
                            </a>
                          ) : null}
                          {r.proofImageUrl ? (
                            <ProofImageLink
                              url={r.proofImageUrl}
                              testId={`ranking-proof-image-${r.id}`}
                              label={rk.proofImage}
                            />
                          ) : null}
                          {!r.proofUrl && !r.proofImageUrl && r.raceDate ? (
                            <div className="text-[10.5px] text-slate-400">{formatMessage(rk.raceDay, { date: formatDateKey(r.raceDate) })}</div>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-center">
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700">
                          {rk.verified}
                        </span>
                        <div className="mt-0.5 text-[10.5px] text-slate-500">
                          {formatDateKey(isoToKstDateKey(r.createdAt))}
                        </div>
                      </td>
                      {isAdmin ? (
                        <td className="px-2 py-2.5 text-right">
                          <OfficialRecordDelete recordId={r.id} memberName={r.memberName} />
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* 100명 단위 페이지네이션 */}
        {totalPages > 1 ? (
          <nav
            aria-label={rk.paginationAria}
            data-testid="ranking-pagination"
            className="mt-4 flex flex-wrap items-center justify-center gap-1.5"
          >
            {page > 1 ? (
              <Link
                href={`${rankingHref({ page: page - 1 })}#ranking-list`}
                data-testid="ranking-page-prev"
                className="rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-[12px] font-extrabold text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700"
              >
                {rk.prev}
              </Link>
            ) : null}
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => {
              const from = (p - 1) * PAGE_SIZE + 1;
              const to = Math.min(p * PAGE_SIZE, total);
              const isActive = p === page;
              return (
                <Link
                  key={p}
                  href={`${rankingHref({ page: p })}#ranking-list`}
                  data-testid={`ranking-page-${p}`}
                  aria-current={isActive ? "page" : undefined}
                  className={`rounded-lg px-2.5 py-1.5 text-[12px] font-extrabold transition-colors ${
                    isActive
                      ? "bg-blue-600 text-white shadow-sm"
                      : "border border-sky-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700"
                  }`}
                >
                  {formatMessage(rk.rangePlain, { from, to })}
                </Link>
              );
            })}
            {page < totalPages ? (
              <Link
                href={`${rankingHref({ page: page + 1 })}#ranking-list`}
                data-testid="ranking-page-next"
                className="rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-[12px] font-extrabold text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700"
              >
                {rk.next}
              </Link>
            ) : null}
          </nav>
        ) : null}

        <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
          {rk.note}
        </p>
      </section>

      {/* 공식 기록 등록 — 기본 닫힘 · 상단 [+ 기록 등록]을 누르면 이 하단 창이 열린다 · ?submit=1 이면 자동 열림 + 프리필 */}
      <OfficialRecordForm
        key={`${distance}-${submitOpen ? "submit" : "view"}`}
        defaultDistance={distance}
        loggedIn={Boolean(member)}
        canRegister={canRegister}
        blockReason={blockReason}
        crewName={crew?.name ?? null}
        recordCount={myTotalCount}
        autoOpen={submitOpen}
        loginNext={submitLoginNext}
        prefill={
          submitOpen ? { time: submitTime, raceName: submitRace, raceDate: submitDate } : undefined
        }
        myCardPb={
          member
            ? {
                full: member.pb_full ?? null,
                half: member.pb_half ?? null,
                "10k": member.pb_10k ?? null,
                "5k": member.pb_5k ?? null,
              }
            : undefined
        }
      />
    </div>
  );
}

function startIdxOf(page: number, total: number, rk: Messages["ranking"]): string {
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);
  return formatMessage(rk.rangePlain, { from, to });
}
