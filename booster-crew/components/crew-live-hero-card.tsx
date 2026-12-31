"use client";

import { CrewAvatar } from "@/components/crew-avatar";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import { CrewDdayPill } from "@/components/crew-dday-pill";
import { CrewBadgeSummary } from "@/components/crew-badge-summary";
import { CrewCardFlipBack } from "@/components/crew-card-flip-back";
import { CrewCodeReveal } from "@/components/crew-code-reveal";
import { MileageThemeBox, MonthlyMileageGauge, Sub3Badge } from "@/components/crew-card";
import { CompetitionStarButton } from "@/components/competition-star-button";
import { InstagramIconButton } from "@/components/instagram-link";
import { MemberAvatar } from "@/components/member-avatar";
import { RoomHeroFlip } from "@/components/room-hero-flip";
import { cardBorderClass, cardFontClass } from "@/lib/card-styles";
import {
  CREW_CARD_MIN_HEIGHT_CLASS,
  crewCardGlowClass,
  crewCardTopBarBackground,
  parseCrewCardCustomization,
  resolveCrewCardCustomization,
  type CrewCardCustomization,
} from "@/lib/crew-card-custom";
import { countEarnedCrewBadges, type CrewBadgeResult } from "@/lib/crew-badges";
import type { CrewDday } from "@/lib/crew-events";

export type CrewLiveHeroStat = {
  key: string;
  icon: string;
  label: string;
  value: string;
  sub: string;
  title: string;
  testId: string;
};

/**
 * /crew 최상단 — /home · 크루방과 동일한 MY CREW 히어로 카드의 실시간 라이브 미리보기
 *  · 아래 설정 탭에서 이름·한 줄 소개·대표 색상·활동 지역·대표 사진·커버 사진·인스타·카드 꾸미기를
 *    수정·업로드하면 저장 전에도 이 카드가 즉시 반영된다 (CrewConsole 의 live state 전달).
 *  · 우측 상단 `↻` 아이콘 전용 뒤집기 버튼 → 뒷면에 커버 단체사진(FlipPhotoBack: object-contain + 블러 배경) 동일 적용.
 *  · 크루 뱃지는 대표 획득 최대 3개 + `+N` + `전체 보기 ›` (기본 접힘).
 */
export function CrewLiveHeroCard({
  crewId,
  name,
  tagline,
  color,
  avatarUrl,
  coverUrl,
  inviteCode,
  inviteLink,
  instagramHandle,
  cardBorderStyle,
  cardFontStyle,
  glow = null,
  teamName,
  teamColor,
  roleLabel,
  memberCount,
  memberAvatars,
  todayRunnerCount,
  sub3Count,
  monthlyKm,
  monthlyTargetKm,
  stats,
  crewBadges,
  cardCustomization,
  mileageStats,
  pending = false,
  isCompetitionCrew,
  dday = null,
}: {
  crewId: string;
  name: string;
  tagline: string;
  color: string;
  avatarUrl: string;
  coverUrl: string;
  inviteCode: string;
  inviteLink: string;
  instagramHandle: string;
  cardBorderStyle: string;
  cardFontStyle: string;
  glow?: "blue" | "gold" | null;
  teamName: string | null;
  teamColor: string | null;
  roleLabel: string | null;
  memberCount: number;
  memberAvatars: { id: string; name: string; avatarUrl: string | null; avatarFrame?: string | null }[];
  todayRunnerCount: number;
  sub3Count: number;
  monthlyKm: number;
  monthlyTargetKm: number;
  stats: CrewLiveHeroStat[];
  crewBadges: CrewBadgeResult[];
  /** MY CREW 카드 꾸미기 저장값 (없으면 기본값) */
  cardCustomization?: CrewCardCustomization;
  /** 마일리지 창 색상 해금 미션 진행률용 크루 통계 — 없으면 0으로 간주 */
  mileageStats?: {
    memberCount?: number;
    attendanceCount?: number;
    totalKm?: number;
  };
  pending?: boolean;
  /** 이 크루가 로그인 회원의 메인(대항전 대표) 크루인지 — undefined 면 별표를 그리지 않는다 */
  isCompetitionCrew?: boolean;
  /** 크루 카드 D-Day 배지 — 설정 저장 후 router.refresh() 로 갱신 */
  dday?: CrewDday | null;
}) {
  const borderClass = cardBorderClass(cardBorderStyle);
  const fontClass = cardFontClass(cardFontStyle);
  const { m } = useI18n();
  const ch = m.crewHeader;
  const hc = m.home;
  const displayName = name.trim() || ch.nameFallback;
  const displayTagline = tagline.trim() || ch.taglineFallback;
  const hasCover = Boolean(coverUrl);
  // MY CREW 카드 꾸미기 — 크루 뱃지 해금 해석 후 상단 바·글로우·대표 뱃지에 반영
  const cardCustom = resolveCrewCardCustomization(
    cardCustomization ?? parseCrewCardCustomization(null),
    {
      earnedBadges: countEarnedCrewBadges(crewBadges),
      memberCount: mileageStats?.memberCount ?? 0,
      attendanceCount: mileageStats?.attendanceCount ?? 0,
      totalKm: mileageStats?.totalKm ?? 0,
    },
  );
  const glowValue = crewCardGlowClass(cardCustom.glow) ? cardCustom.glow : glow;
  // ⚙ 크루 설정 — 표시 항목 ON/OFF · 크루원 정보 공개 범위
  const hideCrewItem = (id: string) => cardCustom.hidden.includes(id);
  const memberVis = cardCustom.memberVisibility;
  const showMembersBlock = !hideCrewItem("members") && memberVis !== "hidden";
  const showMemberCount = showMembersBlock && (memberVis === "full" || memberVis === "avatars" || memberVis === "count");
  const showMemberAvatars =
    showMembersBlock && (memberVis === "full" || memberVis === "avatars") && memberAvatars.length > 0;
  const visibleStats = stats.filter((st) =>
    !hideCrewItem(st.key === "region-rank" ? "regionRank" : st.key === "monthly-attendance" ? "attendance" : "badgeCount"),
  );
  const statGridCols =
    visibleStats.length >= 3 ? "grid-cols-3" : visibleStats.length === 2 ? "grid-cols-2" : "grid-cols-1";
  const glowClass = glowValue ? `crew-card-glow crew-card-glow--${glowValue}` : "";

  return (
    <article
      data-testid="crew-live-hero-card"
      data-crew-id={crewId}
      data-crew-border={borderClass}
      data-crew-font={fontClass}
      data-color={color}
      data-has-cover={hasCover ? "true" : "false"}
      data-achieved-glow={glow ?? "false"}
      data-crew-glow={cardCustom.glow}
      className={`crew-card ${borderClass} ${glowClass} relative flex w-full flex-1 flex-col overflow-hidden !p-0 [perspective:1600px]`}
    >
      <span
        className="absolute inset-x-0 top-0 z-10 h-1.5 transition-colors"
        style={{ background: crewCardTopBarBackground(cardCustom.topColor, color) }}
        aria-hidden="true"
        data-testid="crew-live-hero-topbar"
      />
      <RoomHeroFlip
        testIdPrefix="crew-live-hero"
        clickToFlip
        className="flex flex-1 flex-col"
        innerClassName="flex flex-1 flex-col"
        frontClassName="flex flex-1 flex-col"
        frontLeftAction={
          isCompetitionCrew === undefined ? undefined : (
            <CompetitionStarButton
              crewId={crewId}
              isCompetitionCrew={isCompetitionCrew}
              testIdPrefix="crew-live-hero-star"
            />
          )
        }
        frontActions={<InstagramIconButton handle={instagramHandle} testId="crew-live-hero-instagram" />}
        flipAriaLabel={hc.hcFlip}
        flipTitle={hc.hcFlipTitle}
        backAriaLabel={hc.hcBackAria}
        front={
          <>
            {/* 은은한 크루 단체사진 커버 + 가독성 스크림 — 업로드·교체 즉시 반영 */}
            {hasCover ? (
              <div className="pointer-events-none absolute inset-0" aria-hidden="true" data-testid="crew-live-hero-cover">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={coverUrl}
                  alt=""
                  className="h-full w-full object-cover object-center"
                />
                <div className="room-hero-cover-scrim absolute inset-0" />
              </div>
            ) : (
              <>
                <div
                  className="pointer-events-none absolute inset-x-0 top-1.5 h-28"
                  style={{ background: `linear-gradient(135deg, ${color}22, transparent 72%)` }}
                  aria-hidden="true"
                />
                <div className="pointer-events-none absolute -top-24 -right-20 h-56 w-56 rounded-full bg-sky-100 blur-3xl" aria-hidden="true" />
              </>
            )}

            <div className={`relative flex flex-1 flex-col p-5 sm:p-6 ${CREW_CARD_MIN_HEIGHT_CLASS}`}>
              {/* 상단 액션 행 — 우측 `↻`(+인스타 아이콘) 자리 확보 후 크루 코드·입장 링크 오른쪽 정렬 */}
              <div
                className={`flex min-h-[30px] items-center justify-end ${instagramHandle ? "pr-[68px] sm:pr-[64px]" : "pr-[44px]"}`}
                data-testid="crew-live-hero-action-row"
              >
                <CrewCodeReveal
                  code={inviteCode}
                  inviteLink={inviteLink}
                  testIdPrefix="crew-live-hero-code"
                  label={ch.crewCode}
                  linkLabel={ch.inviteLink}
                  className="justify-end"
                  buttonClassName="inline-flex h-[30px] items-center rounded-lg border border-sky-200 bg-white/95 px-2.5 text-[11px] font-extrabold leading-none text-slate-700 shadow-sm transition hover:border-blue-300 hover:text-blue-700"
                  linkButtonClassName="inline-flex h-[30px] items-center rounded-lg border border-sky-200 bg-white/95 px-2.5 text-[11px] font-extrabold leading-none text-slate-700 shadow-sm transition hover:border-blue-300 hover:text-blue-700"
                />
              </div>

              <div className="mt-3 flex items-start gap-3">
                <span data-testid="crew-live-hero-avatar" className="flex shrink-0">
                  <CrewAvatar name={displayName} color={color} avatarUrl={avatarUrl || null} size={56} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10.5px] font-extrabold tracking-[0.2em] text-blue-600" data-testid="crew-live-hero-label">
                      MY CREW
                    </span>
                    <span className="rounded-full border border-blue-200 bg-blue-50/90 px-2 py-0.5 text-[9.5px] font-extrabold text-blue-700">
                      {ch.livePreview}
                    </span>
                    {pending ? (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[9.5px] font-extrabold text-amber-700">
                        {ch.pendingApproval}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <span
                      data-testid="crew-live-hero-name"
                      className={`min-w-0 max-w-full truncate text-[22px] font-extrabold tracking-tight text-slate-900 sm:text-[24px] ${fontClass}`}
                    >
                      {displayName}
                    </span>
                    {teamName ? (
                      <span
                        className="rounded-full px-2.5 py-1 text-[11px] font-bold"
                        style={{ background: `${teamColor ?? "#2563eb"}1f`, color: teamColor ?? "#2563eb" }}
                      >
                        {teamName}
                      </span>
                    ) : null}
                    {roleLabel ? (
                      <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700">{roleLabel}</span>
                    ) : null}
                  </div>
                  <p data-testid="crew-live-hero-tagline" className={`mt-1 text-[12.5px] text-slate-500 ${fontClass}`}>
                    {displayTagline}
                  </p>
                  {dday ? (
                    <div className="mt-1.5" data-testid="crew-live-hero-dday-row">
                      <CrewDdayPill dday={dday} testId="crew-live-hero-dday" />
                    </div>
                  ) : null}

                  {/* 크루원 + 겹침 아바타 스택 + ● 오늘 N명 달림 */}
                  <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5" data-testid="crew-live-hero-members" data-member-visibility={memberVis}>
                    {showMemberCount ? (
                    <div className="flex items-end gap-1.5">
                      <span className="text-[17px] leading-none font-extrabold tabular-nums text-slate-900">
                        {memberCount}
                      </span>
                      <span className="text-[11px] leading-none font-bold text-slate-400">{ch.members}</span>
                    </div>
                    ) : null}
                    {showMemberAvatars ? (
                      <div
                        className="flex items-center"
                        data-testid="crew-live-hero-avatar-stack"
                        title={memberVis === "full" ? memberAvatars.map((m) => m.name).join(", ") : undefined}
                      >
                        <div className="flex -space-x-2">
                          {memberAvatars.slice(0, 5).map((m, i) => (
                            <MemberAvatar
                              key={m.id}
                              name={m.name}
                              avatarUrl={m.avatarUrl}
                              frame={m.avatarFrame ?? null}
                              size={24}
                              testId={`crew-live-hero-avatar-${i}`}
                              hideName={memberVis !== "full"}
                            />
                          ))}
                          {memberAvatars.length > 5 ? (
                            <span className="inline-flex h-6 w-6 aspect-square shrink-0 items-center justify-center rounded-full bg-slate-100 p-0 text-[9.5px] leading-none font-extrabold text-slate-500 ring-2 ring-white">
                              +{memberAvatars.length - 5}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                    {todayRunnerCount > 0 ? (
                      <span
                        data-testid="crew-live-hero-today-runners"
                        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-1 text-[10.5px] leading-none font-extrabold text-emerald-700 ring-1 ring-emerald-200"
                      >
                        <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                          <span className="absolute inline-flex h-full w-full animate-live-pulse rounded-full bg-emerald-500" />
                          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        </span>
                        {formatMessage(ch.todayRunners, { count: todayRunnerCount })}
                      </span>
                    ) : null}
                    {!hideCrewItem("sub3") && sub3Count > 0 ? <Sub3Badge count={sub3Count} compact /> : null}
                  </div>
                </div>
              </div>

              {!hideCrewItem("badges") ? (
                <CrewBadgeSummary badges={crewBadges} pickedIds={cardCustom.badgeIds} testId="crew-live-hero-badges" className="mt-3" />
              ) : null}

              {/* 하단 고정 블록 — 3칸 지표 → 마일리지 게이지 (mt-auto 로 카드 맨 바닥에 바짝 붙힘) */}
              <div className="mt-auto pt-3" data-testid="crew-live-hero-bottom">
              {/* 미니 지표 3칸 — 지역 순위 · 이달 출석 · 크루 뱃지 */}
              {visibleStats.length > 0 ? (
              <div className={`grid ${statGridCols} gap-1.5`} data-testid="crew-live-hero-stats">
                {visibleStats.map((s) => (
                  <div
                    key={s.key}
                    data-testid={s.testId}
                    title={s.title}
                    className="min-w-0 rounded-xl border border-sky-100 bg-white/85 px-1.5 py-2 text-center backdrop-blur-sm"
                  >
                    <div className="truncate text-[9.5px] leading-none font-bold text-slate-500">
                      {s.label}
                    </div>
                    <div className="mt-1 truncate text-[14px] leading-none font-extrabold tracking-tight text-slate-900 tabular-nums">
                      {s.value}
                    </div>
                    <div className="mt-1 truncate text-[9px] leading-none font-semibold text-slate-400">{s.sub}</div>
                  </div>
                ))}
              </div>
              ) : null}

              {/* 마일리지 게이지 — 카드 제일 하단 (마일리지 창 색상 테마 적용) */}
              {monthlyTargetKm > 0 && !hideCrewItem("gauge") ? (
                <MileageThemeBox theme={cardCustom.mileageTheme} data-testid="crew-live-hero-gauge">
                  <MonthlyMileageGauge
                    km={monthlyKm}
                    targetKm={monthlyTargetKm}
                    variant="simple"
                    theme={cardCustom.mileageTheme}
                  />
                </MileageThemeBox>
              ) : null}
              </div>
            </div>
          </>
        }
        back={
          <CrewCardFlipBack
            crewId={crewId}
            coverUrl={coverUrl}
            crewName={displayName}
            canManage={false}
            testIdPrefix="crew-live-hero"
            emptyHint={ch.coverHint}
          />
        }
      />
    </article>
  );
}
