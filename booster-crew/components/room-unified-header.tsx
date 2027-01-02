import Link from "next/link";

import { CrewEmblem } from "@/components/crew-emblem";
import { CrewDdayPill } from "@/components/crew-dday-pill";
import { CrewBadgeSummary } from "@/components/crew-badge-summary";
import { MileageThemeBox, MonthlyMileageGauge, Sub3Badge } from "@/components/crew-card";
import { crewAchievementGlow } from "@/components/crew-card-utils";
import { RoomHeroCardSlider } from "@/components/room-hero-card-slider";
import { RoomHeaderCollapsible } from "@/components/room-header-collapsible";
import { CrewSettingsGear } from "@/components/crew-settings-gear";
import { CrewCardFlipBack } from "@/components/crew-card-flip-back";
import { CompetitionStarButton } from "@/components/competition-star-button";
import { InstagramIconButton } from "@/components/instagram-link";
import { MemberAvatar } from "@/components/member-avatar";
import { RoomHeroFlip } from "@/components/room-hero-flip";
import {
  CREW_CARD_MIN_HEIGHT_CLASS,
  crewCardGlowClass,
  crewCardTopBarBackground,
  parseCrewCardCustomization,
  resolveCrewCardCustomization,
} from "@/lib/crew-card-custom";
import { countEarnedCrewBadges } from "@/lib/crew-badges";
import { getCrewMileageTheme } from "@/lib/crew-mileage-themes";
import { resolveCrewEmblemDisplay, type CrewEmblemStats } from "@/lib/crew-emblem-frames";
import { formatMessage, getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { resolveSiteUrl } from "@/lib/site-url";
import type { CrewBadgeResult, CrewBadgeStats } from "@/lib/crew-badges";
import type { CrewDirectoryEntry } from "@/lib/crew-directory";
import type { RoomHeroExtras } from "@/lib/room-hero";

/**
 * 크루방 상단 통합 히어로 카드
 * · 홈·탐색 크루 카드와 같은 꾸미기(대표 색상 스트라이프·테두리/글씨체·목표 달성 글로우·뱃지)
 * · 은은한 크루 단체사진 커버 배경(있을 때) + 가독성 그라데이션 스크림
 * · 좌측 원형 대표사진·크루명·지역/활성·크루원 수 + 겹침 아바타 스택 + ● 오늘 N명 달림 펄스
 * · 카드 하단 미니 지표 3칸 — 지역 순위 · 이달 출석 · 크루 뱃지 → 맨 아래 마일리지 게이지
 * · 크루 목표 뱃지 · 다음 정기런 D-day 슬림 바
 * · 우측 상단 모서리 `↻` 아이콘 전용 버튼 → 3D 카드 플립, 뒷면에 크루 단체사진(커버) 풀블리드
 * · 크루장·운영진에게는 `↻` 바로 왼쪽에 `⚙` 설정 버튼(32×32) — 클릭 시 크루 코드·입장 링크·커버 사진 모달
 */
export async function RoomUnifiedHeader({
  entry: e,
  crew,
  windowDays,
  pending,
  hero,
  crewBadges,
  crewBadgeStats,
  canManage = false,
  isCompetitionCrew = false,
  defaultExpanded = false,
}: {
  entry: CrewDirectoryEntry;
  crew: { id: string; name: string; invite_code: string; approval_status?: string | null };
  windowDays: number;
  pending?: boolean;
  hero: RoomHeroExtras;
  crewBadges: CrewBadgeResult[];
  /** 크루 미션 해금(마일리지 창 색상) 진행률용 — loadCrewBadges 실측 통계 */
  crewBadgeStats?: CrewBadgeStats;
  canManage?: boolean;
  /** 이 크루가 로그인 회원의 메인(대항전 대표) 크루인지 — 좌측 상단 별표(★/☆) */
  isCompetitionCrew?: boolean;
  /** 기본값 false = 컴팩트 요약 바만(접힘). true 면 처음부터 전체 카드가 펼쳐진 상태 (QA 미리보기 전용) */
  defaultExpanded?: boolean;
}) {
  const locale = await getRequestLocale();
  const rh = getMessages(locale).roomHeader;
  const achievementGlow = crewAchievementGlow(e);
  // MY CREW 카드 꾸미기 — 크루 뱃지 해금 해석 후 상단 바·글로우·대표 뱃지에 반영
  const cardCustom = resolveCrewCardCustomization(
    e.cardCustomization ?? parseCrewCardCustomization(null),
    {
      earnedBadges: countEarnedCrewBadges(crewBadges),
      memberCount: crewBadgeStats?.memberCount ?? 0,
      attendanceCount: crewBadgeStats?.attendanceCount ?? 0,
      totalKm: crewBadgeStats?.totalKm ?? 0,
    },
  );
  const glow = crewCardGlowClass(cardCustom.glow) ? cardCustom.glow : achievementGlow;
  // MY CREW CARD 하단 3장 슬라이드(마일리지 → 출석 → 크루 메인 대회) — 테마 박스 색을 세 장이 함께 쓴다
  const mileageTheme = getCrewMileageTheme(cardCustom.mileageTheme);
  const attendanceCount = hero.monthlyAttendanceCount;
  const attendanceMembers = hero.monthlyAttendanceMemberCount ?? 0;
  const crewMemberTotal = e.memberCount > 0 ? e.memberCount : 0;
  const attendanceRatePct =
    crewMemberTotal > 0 ? Math.min(100, Math.round((attendanceMembers / crewMemberTotal) * 100)) : 0;
  const mainRaces = hero.mainRaces ?? [];
  const cardSlideBoxStyle = {
    background: mileageTheme.boxBackground,
    borderColor: mileageTheme.boxBorder,
    boxShadow: mileageTheme.boxShadow,
  };
  const glowClass = glow ? `crew-card-glow crew-card-glow--${glow}` : "";
  // 원형 엠블럼 테두리 — 저장된 업적 테두리 또는 기존 자동(TOP 3 골드 · 목표 달성 글로우 · 화이트)
  const emblemStatsEff: CrewEmblemStats = {
    memberCount: crewBadgeStats?.memberCount ?? e.emblemStats.memberCount ?? 0,
    totalKm: crewBadgeStats?.totalKm ?? e.emblemStats.totalKm ?? 0,
    regularRunCount: crewBadgeStats?.regularRunCount ?? e.emblemStats.regularRunCount ?? 0,
    attendanceCount: crewBadgeStats?.attendanceCount ?? e.emblemStats.attendanceCount ?? 0,
    earnedBadges: Math.max(countEarnedCrewBadges(crewBadges), e.emblemStats.earnedBadges ?? 0),
    scoreRank: e.emblemStats.scoreRank ?? null,
    totalCrews: e.emblemStats.totalCrews ?? null,
    ...(e.emblemStats.unlockAll ? { unlockAll: true } : {}),
  };
  const emblemHighlighted = e.score > 0 && (emblemStatsEff.scoreRank ?? 99) <= 3;
  const emblemDisplay = resolveCrewEmblemDisplay({
    stored: e.emblemFrame,
    stats: emblemStatsEff,
    highlighted: emblemHighlighted,
    glow: achievementGlow,
  });
  const hasCover = Boolean(hero.coverImageUrl);
  const rankAlone = hero.regionCrewCount <= 1 && hero.regionRank === 1;
  // ⚙ 크루 설정 — 표시 항목 ON/OFF (hidden 에 들어 있는 항목은 히어로에서 숨김)
  const hideCrewItem = (id: string) => cardCustom.hidden.includes(id);
  const showRegion = !hideCrewItem("region");
  const memberVis = cardCustom.memberVisibility;
  const showMembersBlock = !hideCrewItem("members") && memberVis !== "hidden";
  const showMemberCount = showMembersBlock && (memberVis === "full" || memberVis === "avatars" || memberVis === "count");
  const showMemberAvatars =
    showMembersBlock && (memberVis === "full" || memberVis === "avatars") && hero.memberAvatars.length > 0;
  const regionRankValue = rankAlone
    ? showRegion
      ? formatMessage(rh.rankFirstRegion, { region: e.region })
      : rh.rankFirstNoRegion
    : formatMessage(rh.rankValue, { rank: hero.regionRank });
  const regionRankSub = rankAlone
    ? formatMessage(rh.rankSubAlone, { national: hero.nationalRank, crews: hero.nationalCrewCount })
    : showRegion
      ? formatMessage(rh.rankSubRegion, { region: e.region, crews: hero.regionCrewCount, national: hero.nationalRank })
      : formatMessage(rh.rankSubNoRegion, { crews: hero.regionCrewCount, national: hero.nationalRank });
  const regionRankTitle = formatMessage(rh.rankTitle, {
    prefix: showRegion ? `${e.region} ` : "",
    rank: hero.regionRank,
    crews: hero.regionCrewCount,
    national: hero.nationalRank,
    nationalCrews: hero.nationalCrewCount,
  });
  const stats = [
    {
      key: "region-rank",
      hideKey: "regionRank",
      icon: "",
      label: rh.statRegionRank,
      value: regionRankValue,
      sub: regionRankSub,
      title: regionRankTitle,
      testId: "room-stat-region-rank",
    },
    {
      key: "monthly-attendance",
      hideKey: "attendance",
      icon: "",
      label: rh.statAttendance,
      value: formatMessage(rh.statAttendanceValue, { count: hero.monthlyAttendanceCount }),
      sub: rh.statAttendanceSub,
      title: rh.statAttendanceTitle,
      testId: "room-stat-monthly-attendance",
    },
    {
      key: "member-badges",
      hideKey: "badgeCount",
      icon: "",
      label: rh.statBadges,
      value: formatMessage(rh.statBadgesValue, { count: hero.memberBadgeTotal }),
      sub: memberVis === "hidden" ? rh.statBadgesSubHidden : formatMessage(rh.statBadgesSub, { count: e.memberCount }),
      title: rh.statBadgesTitle,
      testId: "room-stat-member-badges",
    },
  ];

  const visibleStats = stats.filter((st) => !hideCrewItem(st.hideKey));
  const statGridCols =
    visibleStats.length >= 3 ? "grid-cols-3" : visibleStats.length === 2 ? "grid-cols-2" : "grid-cols-1";
  const run = hero.nextRegularRun;
  const runTitle = run
    ? [
        rh.nextRegularRun,
        `${run.weekdayLabel} ${run.dateShort}`,
        run.time ?? "",
        run.location ?? "",
        run.ddayLabel,
        formatMessage(rh.participants, { count: run.signupCount }),
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;

  return (
    <RoomHeaderCollapsible
      defaultExpanded={defaultExpanded}
      crewName={e.name}
      crewColor={e.color}
      avatarUrl={e.avatarUrl}
      emblemVisualId={emblemDisplay.visualId}
      memberCount={e.memberCount}
      showMemberCount={showMemberCount}
      nextRun={run ? { ddayLabel: run.ddayLabel, dateLabel: `${run.weekdayLabel} ${run.dateShort}` } : null}
    >
    <section
      data-testid="room-unified-header"
      data-has-cover={hasCover ? "true" : "false"}
      data-achieved-glow={achievementGlow ?? "false"}
      data-crew-glow={cardCustom.glow}
      data-competition-crew={isCompetitionCrew ? "true" : "false"}
      className={`crew-card ${e.borderClass} ${glowClass} relative flex flex-col overflow-hidden [perspective:1600px]`}
    >
      <span
        className="absolute inset-x-0 top-0 z-10 h-1.5"
        style={{ background: crewCardTopBarBackground(cardCustom.topColor, e.color) }}
        aria-hidden="true"
        data-testid="room-hero-topbar"
      />
      <RoomHeroFlip
        className="flex flex-1 flex-col"
        clickToFlip
        innerClassName="flex flex-1 flex-col"
        frontClassName="flex flex-1 flex-col"
        frontLeftAction={
          <CompetitionStarButton
            crewId={crew.id}
            isCompetitionCrew={isCompetitionCrew}
            testIdPrefix="room-hero-star"
          />
        }
        frontActions={
          <>
            <InstagramIconButton handle={e.instagramHandle} testId="room-header-instagram" />
            {canManage ? (
              <CrewSettingsGear
                crewId={crew.id}
                inviteCode={crew.invite_code}
                inviteLink={`${resolveSiteUrl()}/login?code=${crew.invite_code}`}
                coverUrl={hero.coverImageUrl ?? ""}
                crewBadges={crewBadges}
                crewName={e.name}
                crewTagline={e.tagline ?? rh.defaultTaglineShort}
                crewColor={e.color}
                crewAvatarUrl={e.avatarUrl}
                crewBorderClass={e.borderClass}
                crewFontClass={e.fontClass}
                cardCustomization={cardCustom}
                monthlyKm={e.monthlyKm}
                monthlyTargetKm={e.monthlyTargetKm}
                mileageStats={{
                  memberCount: crewBadgeStats?.memberCount ?? 0,
                  attendanceCount: crewBadgeStats?.attendanceCount ?? 0,
                  totalKm: crewBadgeStats?.totalKm ?? 0,
                }}
                emblemFrame={e.emblemFrame}
                emblemStats={emblemStatsEff}
                emblemHighlighted={emblemHighlighted}
                emblemGlow={achievementGlow}
                testIdPrefix="room-hero-gear"
              />
            ) : null}
          </>
        }
        front={
          <>
      {hasCover ? (
        <div className="pointer-events-none absolute inset-0" aria-hidden="true" data-testid="room-hero-cover">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={hero.coverImageUrl ?? ""}
            alt=""
            className="h-full w-full object-cover object-center"
          />
          <div className="room-hero-cover-scrim absolute inset-0" />
        </div>
      ) : (
        <>
          <div
            className="pointer-events-none absolute inset-x-0 top-1.5 h-28"
            style={{ background: `linear-gradient(135deg, ${e.color}22, transparent 72%)` }}
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-sky-200/25 blur-3xl"
            aria-hidden="true"
          />
        </>
      )}

      <div className={`relative flex flex-1 flex-col p-4 pt-12 sm:p-5 sm:pt-12 ${CREW_CARD_MIN_HEIGHT_CLASS}`}>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <CrewEmblem
              name={e.name}
              color={e.color}
              avatarUrl={e.avatarUrl}
              visualId={emblemDisplay.visualId}
              size={64}
            />
            <div className="min-w-0 flex-1">
              <div className="min-w-0">
                <h1
                  className={`min-w-0 max-w-full overflow-visible pr-1.5 pb-0.5 leading-snug break-words text-[21px] font-extrabold tracking-tight text-slate-900 sm:text-[25px] ${e.fontClass}`}
                >
                  {e.name}{rh.titleSuffix}
                </h1>
              </div>
              <p className={`mt-0.5 text-[12px] text-slate-500 ${e.fontClass}`}>
                {e.tagline ?? rh.defaultTagline}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5" data-testid="room-header-members" data-member-visibility={memberVis}>
                {showMembersBlock ? (
                  <div className="flex items-end gap-1.5" data-testid="room-header-member-count">
                    {showMemberCount ? (
                      <>
                        <span className="text-[18px] leading-none font-extrabold tabular-nums text-slate-900">
                          {e.memberCount}
                        </span>
                        <span className="text-[11px] leading-none font-bold text-slate-400">{rh.memberCountUnit}</span>
                      </>
                    ) : null}
                  </div>
                ) : null}
                {showMemberAvatars ? (
                  <div
                    className="flex items-center"
                    data-testid="room-header-avatar-stack"
                    title={memberVis === "full" ? hero.memberAvatars.map((m) => m.name).join(", ") : undefined}
                  >
                    <div className="flex -space-x-2">
                      {hero.memberAvatars.slice(0, 5).map((m, i) => (
                        <MemberAvatar
                          key={m.id}
                          name={m.name}
                          avatarUrl={m.avatarUrl}
                          frame={m.avatarFrame ?? null}
                          size={24}
                          testId={`room-header-avatar-${i}`}
                          hideName={memberVis !== "full"}
                        />
                      ))}
                      {hero.memberAvatars.length > 5 ? (
                        <span
                          data-testid="room-header-avatar-more"
                          className="inline-flex h-6 w-6 aspect-square shrink-0 items-center justify-center rounded-full bg-slate-100 p-0 text-[9.5px] leading-none font-extrabold text-slate-500 ring-2 ring-white"
                        >
                          +{hero.memberAvatars.length - 5}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                {hero.todayRunnerCount > 0 ? (
                  <span
                    data-testid="room-today-runners"
                    className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-1 text-[10.5px] leading-none font-extrabold text-emerald-700 ring-1 ring-emerald-200"
                  >
                    <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                      <span className="absolute inline-flex h-full w-full animate-live-pulse rounded-full bg-emerald-500" />
                      <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    </span>
                    {formatMessage(rh.todayRunning, { count: hero.todayRunnerCount })}
                  </span>
                ) : null}
                {!hideCrewItem("sub3") && e.sub3Count > 0 ? <Sub3Badge count={e.sub3Count} compact /> : null}
              </div>
            </div>
          </div>

        </div>

        {/* 크루 카드 D-Day 배지 — 다가오는 일정·대회·정기런 (과거·숨김이면 미표시) */}
        {e.dday ? (
          <div className="mt-2.5 flex" data-testid="room-hero-dday-row">
            <CrewDdayPill dday={e.dday} testId="room-hero-dday" />
          </div>
        ) : null}

        {/* 활성 뱃지 · 승인 대기 뱃지 (지역 알약 제거) */}
        {(!hideCrewItem("active") || pending) ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5" data-testid="room-header-badge-row">
            {!hideCrewItem("active") ? (
              <span
                className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] font-extrabold whitespace-nowrap text-blue-700"
                title={formatMessage(rh.activeScoreTitle, { days: windowDays })}
              >
                {formatMessage(rh.activeScore, { score: e.score })}
              </span>
            ) : null}
            {pending ? (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap text-amber-700">
                {rh.pendingBadge}
              </span>
            ) : null}
          </div>
        ) : null}

        {!hideCrewItem("badges") ? (
          <CrewBadgeSummary badges={crewBadges} pickedIds={cardCustom.badgeIds} testId="room-hero-badges" className="mt-3" />
        ) : null}

        {/* 다음 정기런 D-day 슬림 1줄 바 — 없으면 일반 크루원 숨김, 크루장·운영진은 등록 링크만 */}
        {run ? (
          <Link
            href={`/crews/${crew.id}/training`}
            data-testid="room-next-regular-run"
            title={runTitle}
            className="mt-3 flex items-center gap-2 rounded-xl border border-blue-100 bg-gradient-to-r from-blue-50 via-sky-50/70 to-white px-3 py-2 text-[11.5px] font-bold text-slate-700 transition-colors hover:border-blue-300 hover:from-blue-100"
          >
            <span className="min-w-0 flex-1 truncate">
              <span className="font-extrabold text-blue-700">{rh.nextRegularRun}</span>
              <span className="mx-1 text-slate-300">·</span>
              {run.weekdayLabel} {run.dateShort}
              {run.time ? ` ${run.time}` : ""}
              {run.location ? ` ${run.location}` : ""}
            </span>
            <span className="shrink-0 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] leading-none font-extrabold text-white tabular-nums">
              {run.ddayLabel}
            </span>
            <span className="shrink-0 text-[10.5px] leading-none font-bold whitespace-nowrap text-slate-500">
              {formatMessage(rh.participants, { count: run.signupCount })}
            </span>
            <span className="hidden shrink-0 text-blue-500 sm:inline" aria-hidden="true">
              →
            </span>
          </Link>
        ) : canManage ? (
          <Link
            href={`/crews/${crew.id}/training`}
            data-testid="room-next-regular-run-empty"
            className="mt-3 inline-flex items-center gap-1 rounded-lg px-1 py-0.5 text-[11.5px] font-bold text-slate-500 transition-colors hover:text-blue-700"
          >
            {rh.registerRegularRun}
          </Link>
        ) : null}

        {/* 하단 고정 블록 — 3칸 지표 → 마일리지 게이지 (mt-auto 로 카드 맨 바닥에 바짝 붙힘) */}
        <div className="mt-auto pt-3" data-testid="room-hero-bottom">
        {/* 미니 지표 3칸 — 지역 순위 · 이달 출석 · 크루 뱃지 (카드 하단) */}
        {visibleStats.length > 0 ? (
        <div className={`grid ${statGridCols} gap-1.5 sm:gap-2`} data-testid="room-hero-stats">
          {visibleStats.map((s) => (
            <div
              key={s.key}
              data-testid={s.testId}
              title={s.title}
              className="flex min-w-0 flex-col items-center justify-center rounded-xl border border-sky-100/90 bg-white/85 px-1.5 py-2 text-center backdrop-blur-sm sm:rounded-2xl sm:px-2 sm:py-2.5 sm:shadow-[0_8px_20px_-18px_rgba(37,99,235,0.55)]"
            >
              <span className="text-[9.5px] leading-none font-bold whitespace-nowrap text-slate-500 sm:text-[10.5px]">
                {s.label}
              </span>
              <span className="mt-1 text-[13.5px] leading-none font-extrabold tracking-tight whitespace-nowrap text-slate-900 tabular-nums sm:mt-1.5 sm:text-[17.5px]">
                {s.value}
              </span>
              <span className="mt-1 hidden w-full truncate text-[9.5px] leading-none font-semibold text-slate-400 sm:mt-1.5 sm:block">
                {s.sub}
              </span>
            </div>
          ))}
        </div>
        ) : null}

        {/* MY CREW CARD 하단 3장 슬라이드 — 마일리지 → 출석 → 크루 메인 대회 (양 끝 순환 · 점 인디케이터 · 좌우 스와이프) */}
        {!hideCrewItem("gauge") ? (
          <RoomHeroCardSlider
            slides={[
              {
                id: "mileage",
                label: rh.cardSlideMileage,
                content: (
                  <MileageThemeBox
                    theme={cardCustom.mileageTheme}
                    href={`/crews/${crew.id}/room?tab=mileage`}
                    data-testid="room-hero-gauge"
                    className="!mt-0 flex h-full flex-col justify-center"
                  >
                    <MonthlyMileageGauge
                      km={e.monthlyKm}
                      targetKm={e.monthlyTargetKm}
                      large
                      variant="simple"
                      theme={cardCustom.mileageTheme}
                    />
                  </MileageThemeBox>
                ),
              },
              {
                id: "attendance",
                label: rh.cardSlideAttendance,
                content: (
                  <Link
                    href={`/crews/${crew.id}/room?tab=members`}
                    data-testid="room-hero-card-attendance"
                    aria-label={rh.cardAttendanceCta}
                    title={rh.cardAttendanceCta}
                    className="flex h-full flex-col justify-center rounded-2xl border px-3.5 py-3 backdrop-blur-sm transition duration-150 hover:brightness-[0.97] active:scale-[0.99]"
                    style={cardSlideBoxStyle}
                  >
                    <span className="text-[13px] leading-none font-semibold" style={{ color: mileageTheme.labelColor }}>
                      {rh.cardAttendanceTitle}
                    </span>
                    <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 tabular-nums">
                      <span className="text-[15px] leading-none font-extrabold" style={{ color: mileageTheme.targetColor }}>
                        {formatMessage(rh.cardAttendanceValue, { count: attendanceCount })}
                      </span>
                      <span className="text-[12px] leading-none font-bold" style={{ color: mileageTheme.subColor }}>
                        {attendanceCount > 0
                          ? formatMessage(rh.cardAttendanceMembers, {
                              count: attendanceMembers,
                              pct: attendanceRatePct,
                            })
                          : rh.cardAttendanceEmpty}
                      </span>
                    </div>
                    <div
                      className="mt-2 h-3 w-full overflow-hidden rounded-full"
                      style={{ background: mileageTheme.trackColor }}
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={attendanceRatePct}
                      aria-label={rh.cardAttendanceTitle}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${attendanceRatePct > 0 ? Math.max(attendanceRatePct, 4) : 0}%`,
                          background: mileageTheme.barBackground,
                          ...(mileageTheme.barGlow !== "none" ? { boxShadow: mileageTheme.barGlow } : {}),
                        }}
                      />
                    </div>
                  </Link>
                ),
              },
              {
                id: "main-races",
                label: rh.cardSlideMainRaces,
                content: (
                  <Link
                    href={`/crews/${crew.id}/marathon`}
                    data-testid="room-hero-card-races"
                    aria-label={rh.cardRacesCta}
                    title={rh.cardRacesCta}
                    className="flex h-full flex-col justify-center rounded-2xl border px-3.5 py-3 backdrop-blur-sm transition duration-150 hover:brightness-[0.97] active:scale-[0.99]"
                    style={cardSlideBoxStyle}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] leading-none font-semibold" style={{ color: mileageTheme.labelColor }}>
                        {rh.cardRacesTitle}
                      </span>
                      <span className="shrink-0 text-[11px] leading-none font-extrabold" style={{ color: mileageTheme.pctColor }}>
                        {rh.cardRacesCta}
                      </span>
                    </div>
                    {mainRaces.length > 0 ? (
                      <ul className="mt-1.5 space-y-1" data-testid="room-hero-card-races-list">
                        {mainRaces.map((race) => (
                          <li
                            key={race.id}
                            data-testid={`room-hero-card-race-${race.id}`}
                            className="flex min-w-0 items-center gap-1.5 text-[12px] leading-none"
                          >
                            <span
                              className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] leading-none font-extrabold tabular-nums"
                              style={{ background: mileageTheme.trackColor, color: mileageTheme.pctColor }}
                            >
                              {race.ddayLabel}
                            </span>
                            <span
                              className="min-w-0 flex-1 truncate font-bold"
                              style={{ color: mileageTheme.targetColor }}
                            >
                              {race.title}
                            </span>
                            <span
                              className="shrink-0 text-[10.5px] leading-none font-bold tabular-nums"
                              style={{ color: mileageTheme.subColor }}
                            >
                              {race.dateShort}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="mt-1.5" data-testid="room-hero-card-races-empty">
                        <p className="text-[12.5px] leading-tight font-bold" style={{ color: mileageTheme.targetColor }}>
                          {rh.cardRacesEmpty}
                        </p>
                        <p className="mt-1 text-[10.5px] leading-tight font-semibold" style={{ color: mileageTheme.subColor }}>
                          {rh.cardRacesEmptyHint}
                        </p>
                      </div>
                    )}
                  </Link>
                ),
              },
            ]}
          />
        ) : null}
        </div>
      </div>
          </>
        }
        back={
          <CrewCardFlipBack
            crewId={crew.id}
            coverUrl={hero.coverImageUrl}
            crewName={e.name}
            canManage={canManage}
            testIdPrefix="room-hero"
            emptyHint={canManage ? rh.emptyCoverHintManage : rh.emptyCoverHintMember}
          />
        }
      />
    </section>
    </RoomHeaderCollapsible>
  );
}
