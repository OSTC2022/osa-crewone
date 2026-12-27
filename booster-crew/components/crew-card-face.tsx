"use client";

import type { ReactNode } from "react";

import { CrewBadgeSummary } from "@/components/crew-badge-summary";
import { CrewDdayPill } from "@/components/crew-dday-pill";
import { CrewEmblem } from "@/components/crew-emblem";
import { InstagramIconButton } from "@/components/instagram-link";
import { MemberAvatarStack, MileageThemeBox, MonthlyMileageGauge, Sub3Badge } from "@/components/crew-card";
import { crewAchievementGlow } from "@/components/crew-card-utils";
import { countEarnedCrewBadges, type CrewBadgeResult } from "@/lib/crew-badges";
import {
  resolveCrewEmblemDisplay,
  type CrewEmblemFrameId,
  type CrewEmblemStats,
} from "@/lib/crew-emblem-frames";
import {
  CREW_CARD_MIN_HEIGHT_CLASS,
  crewCardGlowClass,
  crewCardTopBarBackground,
  parseCrewCardCustomization,
  resolveCrewCardCustomization,
  type CrewCardCustomization,
  type CrewMemberVisibility,
} from "@/lib/crew-card-custom";
import type { CrewDirectoryEntry } from "@/lib/crew-directory";

/**
 * 정식 크루 카드(MY CREW 카드) 앞면 — 광장 크루 소개 모달(CrewIntroModal)과
 * 회원 프로필 모달의 「크루 카드」 슬라이드가 **똑같은 비주얼**을 쓰도록 분리한 공용 컴포넌트.
 *
 *  · 커버 사진/그라데이션 · 상단 포인트 바 · 원형 엠블럼(테두리) · 이름·태그라인·D-Day·모집 마감
 *  · 크루원 수 · 아바타 스택 · Sub-3 배지 · 메탈릭 크루 뱃지 줄 · 3칸 지표 · 마일리지 게이지
 *  · 우측 상단 [인스타] [actions(예: ⚙)] [↻ 플립] — 실제 뒤집힘(3D 플립)은 쓰는 쪽(onFlip)이 처리한다
 */

export type CrewCardFaceExtras = {
  badges: CrewBadgeResult[];
  /** 크루 뱃지 실측 통계 — 마일리지 창 색상 해금 미션 진행률용 (memberCount 는 hidden 시 null) */
  stats?: {
    memberCount?: number | null;
    attendanceCount?: number;
    totalKm?: number;
  } | null;
  /** 크루원 정보 공개 범위 반영 결과 (서버 응답 — 최신값) */
  memberCount?: number | null;
  memberAvatars?: { id: string; name: string; avatarUrl: string | null; avatarFrame?: string | null }[];
  memberVisibility?: string;
  /** 신규 크루원 모집 여부 — false 면 '모집 마감' 배지 */
  acceptingMembers?: boolean;
  /** 원형 엠블럼 테두리 저장값 · 해금 통계 (공개 API 응답 — 최신값) */
  emblemFrame?: string | null;
  emblemStats?: CrewEmblemStats;
  hero?: {
    regionRank: number;
    regionCrewCount: number;
    nationalRank: number;
    nationalCrewCount: number;
    monthlyAttendanceCount: number;
    memberBadgeTotal: number;
  } | null;
};

export type CrewCardFaceInput = {
  entry: CrewDirectoryEntry;
  extras: CrewCardFaceExtras | null;
  /** ⚙ 크루 설정 저장 직후 즉시 반영용 로컬 오버라이드 */
  customOverride?: CrewCardCustomization | null;
  coverOverride?: string;
  emblemOverride?: CrewEmblemFrameId | null | undefined;
};

export type CrewCardFaceStat = {
  key: string;
  hideKey: string;
  label: string;
  value: string;
  sub: string;
  title: string;
  testId: string;
};

export type CrewCardFaceModel = {
  achievementGlow: "blue" | "gold" | null;
  storedEmblemFrame: string | null;
  emblemStatsEff: CrewEmblemStats;
  emblemHighlighted: boolean;
  emblemDisplay: ReturnType<typeof resolveCrewEmblemDisplay>;
  accepting: boolean;
  cardCustom: CrewCardCustomization;
  glowClass: string;
  coverUrl: string;
  hasCover: boolean;
  heroExtras: CrewCardFaceExtras["hero"] | null;
  hideCrewItem: (id: string) => boolean;
  showRegion: boolean;
  showPlace: boolean;
  showAbout: boolean;
  showRegularRun: boolean;
  showSeason: boolean;
  memberVis: CrewMemberVisibility;
  memberCountEff: number;
  memberAvatarsEff: { id: string; name: string; avatarUrl: string | null; avatarFrame?: string | null }[];
  showMemberCount: boolean;
  showMemberAvatars: boolean;
  showMemberNames: boolean;
  detailStats: CrewCardFaceStat[];
  detailStatCols: string;
};

/** entry(+ 최신 공개 API 응답 extras · 로컬 오버라이드)에서 크루 카드 앞면 표시값을 모두 계산 */
export function resolveCrewCardFace({
  entry,
  extras,
  customOverride,
  coverOverride,
  emblemOverride,
}: CrewCardFaceInput): CrewCardFaceModel {
  const achievementGlow = crewAchievementGlow(entry);
  // 원형 엠블럼 테두리 — 최신 공개 API 응답(extras) 우선, 저장 직후에는 로컬 오버라이드
  const storedEmblemFrame =
    emblemOverride !== undefined
      ? emblemOverride
      : extras && extras.emblemFrame !== undefined
        ? extras.emblemFrame
        : entry.emblemFrame;
  const emblemStatsEff: CrewEmblemStats = {
    ...entry.emblemStats,
    ...(extras?.emblemStats ?? {}),
  };
  const emblemHighlighted = entry.score > 0 && (emblemStatsEff.scoreRank ?? 99) <= 3;
  const emblemDisplay = resolveCrewEmblemDisplay({
    stored: storedEmblemFrame,
    stats: emblemStatsEff,
    highlighted: emblemHighlighted,
    glow: achievementGlow,
  });
  // 모집 마감 여부 — 최신 공개 API 응답(extras)을 우선 사용
  const accepting = extras?.acceptingMembers ?? entry.acceptingMembers;
  // MY CREW 카드 꾸미기 — 포인트 색상 · 글로우 · 대표 뱃지 (해금 해석: 불러오기 전에는 저장값 그대로)
  const cardCustom = resolveCrewCardCustomization(
    customOverride ?? entry.cardCustomization ?? parseCrewCardCustomization(null),
    {
      earnedBadges: extras ? countEarnedCrewBadges(extras.badges) : 99,
      memberCount: extras?.stats?.memberCount ?? entry.memberCount,
      attendanceCount: extras?.stats?.attendanceCount ?? 0,
      totalKm: extras?.stats?.totalKm ?? 0,
    },
  );
  const glow = crewCardGlowClass(cardCustom.glow) ? cardCustom.glow : achievementGlow;
  const glowClass = glow ? `crew-card-glow crew-card-glow--${glow}` : "";
  const coverUrl = coverOverride !== undefined ? coverOverride : (entry.coverImageUrl ?? "");
  const hasCover = Boolean(coverUrl);
  const heroExtras = extras?.hero ?? null;
  // ⚙ 크루 설정 — 표시 항목 ON/OFF (hidden 에 들어 있는 항목은 카드에서도 숨김)
  const hideCrewItem = (id: string) => cardCustom.hidden.includes(id);
  const showRegion = !hideCrewItem("region");
  const showPlace = !hideCrewItem("place");
  const showAbout = !hideCrewItem("about");
  const showRegularRun = !hideCrewItem("regularRun");
  const showSeason = !hideCrewItem("season");
  // 크루원 정보 공개 범위 (full · avatars · count · hidden) — 최신 API 응답(extras)의 인원수·아바타를 우선 사용
  const memberVis = cardCustom.memberVisibility;
  const memberCountEff =
    extras && extras.memberCount !== undefined ? (extras.memberCount ?? 0) : entry.memberCount;
  const memberAvatarsEff =
    extras && Array.isArray(extras.memberAvatars) ? extras.memberAvatars : (entry.memberAvatars ?? []);
  const showMembersBlock = !hideCrewItem("members") && memberVis !== "hidden";
  const showMemberCount =
    showMembersBlock && (memberVis === "full" || memberVis === "avatars" || memberVis === "count");
  const showMemberAvatars =
    showMembersBlock && (memberVis === "full" || memberVis === "avatars") && memberAvatarsEff.length > 0;
  const showMemberNames = memberVis === "full";
  const rankAlone = heroExtras ? heroExtras.regionCrewCount <= 1 && heroExtras.regionRank === 1 : false;
  const allDetailStats: CrewCardFaceStat[] = [
    {
      key: "region-rank",
      hideKey: "regionRank",
      label: "지역 순위",
      value: heroExtras ? (rankAlone ? (showRegion ? `${entry.region} 1위` : "1위") : `${heroExtras.regionRank}위`) : "—",
      sub: heroExtras
        ? rankAlone
          ? `전국 ${heroExtras.nationalRank}위 · ${heroExtras.nationalCrewCount}크루`
          : showRegion
            ? `${entry.region} ${heroExtras.regionCrewCount}크루 · 전국 ${heroExtras.nationalRank}위`
            : `${heroExtras.regionCrewCount}크루 · 전국 ${heroExtras.nationalRank}위`
        : "",
      title: heroExtras
        ? `${showRegion ? `${entry.region} ` : ""}${heroExtras.regionRank}위 / ${heroExtras.regionCrewCount}크루 · 전국 ${heroExtras.nationalRank}위 / ${heroExtras.nationalCrewCount}크루 (이번 달 마일리지 기준)`
        : "지역 순위",
      testId: "crew-detail-stat-region-rank",
    },
    {
      key: "monthly-attendance",
      hideKey: "attendance",
      label: "이달 출석",
      value: heroExtras ? `${heroExtras.monthlyAttendanceCount}회` : "—",
      sub: "정기런 출석 인정",
      title: "이번 달(KST) 정기런 출석 인정 총 횟수",
      testId: "crew-detail-stat-monthly-attendance",
    },
    {
      key: "member-badges",
      hideKey: "badgeCount",
      label: "크루 뱃지",
      value: heroExtras ? `총 ${heroExtras.memberBadgeTotal}개` : "—",
      sub: memberVis === "hidden" ? "전체 합계" : `크루원 ${memberCountEff}명 합계`,
      title: "크루원 전체가 획득한 뱃지 수 합계",
      testId: "crew-detail-stat-member-badges",
    },
  ];
  const detailStats = allDetailStats.filter((st) => !hideCrewItem(st.hideKey));
  const detailStatCols =
    detailStats.length >= 3 ? "grid-cols-3" : detailStats.length === 2 ? "grid-cols-2" : "grid-cols-1";

  return {
    achievementGlow,
    storedEmblemFrame: storedEmblemFrame ?? null,
    emblemStatsEff,
    emblemHighlighted,
    emblemDisplay,
    accepting,
    cardCustom,
    glowClass,
    coverUrl,
    hasCover,
    heroExtras,
    hideCrewItem,
    showRegion,
    showPlace,
    showAbout,
    showRegularRun,
    showSeason,
    memberVis,
    memberCountEff,
    memberAvatarsEff,
    showMemberCount,
    showMemberAvatars,
    showMemberNames,
    detailStats,
    detailStatCols,
  };
}

export function CrewCardFace({
  entry,
  extras,
  customOverride,
  coverOverride,
  emblemOverride,
  model,
  canManage = false,
  actions = null,
  showInstagram = true,
  instagramTestId = "crew-intro-instagram",
  onFlip,
  onCardClick,
  titleId = "crew-intro-title",
  testIdPrefix = "crew-detail",
  className = "",
}: {
  entry: CrewDirectoryEntry;
  extras: CrewCardFaceExtras | null;
  customOverride?: CrewCardCustomization | null;
  coverOverride?: string;
  emblemOverride?: CrewEmblemFrameId | null | undefined;
  /** 이미 계산해 둔 표시값(모달이 같은 값을 ⚙·안내 문구에 함께 쓸 때) — 없으면 내부에서 계산 */
  model?: CrewCardFaceModel;
  /** 크루장·운영진·총관리자 — 커버가 없어도 ↻(관리자 설정용) 노출 (기존 동작 유지) */
  canManage?: boolean;
  /** 우측 상단 액션 줄의 추가 노드(예: ⚙ CrewSettingsGear) — [인스타] 오른쪽, [↻] 왼쪽에 놓인다 */
  actions?: ReactNode;
  showInstagram?: boolean;
  instagramTestId?: string;
  onFlip?: () => void;
  onCardClick?: () => void;
  titleId?: string;
  testIdPrefix?: string;
  className?: string;
}) {
  const m =
    model ??
    resolveCrewCardFace({ entry, extras, customOverride, coverOverride, emblemOverride });
  const {
    cardCustom,
    emblemDisplay,
    glowClass,
    coverUrl,
    hasCover,
    accepting,
    memberVis,
    memberCountEff,
    memberAvatarsEff,
    showMemberCount,
    showMemberAvatars,
    showMemberNames,
    hideCrewItem,
    detailStats,
    detailStatCols,
  } = m;
  const tid = (suffix: string) => `${testIdPrefix}-${suffix}`;
  const showFlipButton = Boolean(onFlip) && (hasCover || canManage);

  return (
    <article
      data-testid={tid("card")}
      data-has-cover={hasCover ? "true" : "false"}
      data-member-visibility={memberVis}
      onClick={(e) => {
        if (!onCardClick) return;
        // 카드 본문(제목·빈 곳)을 눌러도 뒤집힌다 — 버튼·링크·입력 등 인터랙티브 요소 클릭은 제외
        const target = e.target as HTMLElement | null;
        if (target && target.closest('button, a, input, textarea, select, label, [role="button"], [data-no-flip]')) return;
        onCardClick();
      }}
      className={`crew-card ${entry.borderClass} ${glowClass} relative overflow-hidden !rounded-b-none !border-0 !border-b !border-b-sky-100 !p-0 !shadow-none ${
        onCardClick ? "cursor-pointer" : ""
      } ${className}`}
    >
      <span
        className="absolute inset-x-0 top-0 z-10 h-1.5"
        style={{ background: crewCardTopBarBackground(cardCustom.topColor, entry.color) }}
        aria-hidden="true"
        data-testid={tid("topbar")}
      />
      {/* 우측 상단 액션 — [인스타] [⚙] [↻] 기존 자리 그대로 (↻ 는 커버가 있거나 관리자일 때) */}
      <div
        data-testid={tid("front-actions")}
        className="absolute top-1.5 right-1.5 z-20 flex items-center gap-2"
      >
        {showInstagram ? (
          <InstagramIconButton handle={entry.instagramHandle} testId={instagramTestId} stopPropagation />
        ) : null}
        {actions}
        {showFlipButton ? (
          <button
            type="button"
            data-testid={tid("flip-button")}
            aria-label="카드 뒤집기"
            title="뒤집어서 크루 단체사진(커버) 크게 보기"
            onClick={() => onFlip?.()}
            className="inline-flex h-8 w-8 shrink-0 aspect-square items-center justify-center rounded-full border border-white/80 bg-white/85 text-slate-600 shadow-[0_6px_16px_-10px_rgba(15,23,42,0.55)] backdrop-blur-sm transition hover:border-blue-300 hover:bg-white hover:text-blue-700 active:scale-95"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          </button>
        ) : null}
      </div>
      {hasCover ? (
        <div className="pointer-events-none absolute inset-0" aria-hidden="true" data-testid={tid("cover")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={coverUrl} alt="" className="h-full w-full object-cover object-center" />
          <div className="room-hero-cover-scrim absolute inset-0" />
        </div>
      ) : (
        <>
          <div
            className="pointer-events-none absolute inset-x-0 top-1.5 h-28"
            style={{ background: `linear-gradient(135deg, ${entry.color}22, transparent 72%)` }}
            aria-hidden="true"
          />
          <div className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-sky-200/25 blur-3xl" aria-hidden="true" />
        </>
      )}

      <div className={`relative flex flex-1 flex-col p-5 ${CREW_CARD_MIN_HEIGHT_CLASS}`}>
        {/* 상단 여백 — 우측 상단 [인스타] [⚙] [↻] 아이콘 자리 */}
        <div className="flex min-h-[30px] items-center justify-end pr-[84px]" />

        <div className="mt-1 flex items-start gap-3">
          <span data-testid={tid("avatar")} className="flex shrink-0">
            <CrewEmblem
              name={entry.name}
              color={entry.color}
              avatarUrl={entry.avatarUrl}
              visualId={emblemDisplay.visualId}
              size={56}
              outerTestId={tid(`avatar-ring-${entry.id}`)}
            />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id={titleId}
              className={`min-w-0 max-w-full pr-8 leading-snug break-words text-[22px] font-extrabold tracking-tight text-slate-900 sm:text-[24px] ${entry.fontClass}`}
            >
              {entry.name}
            </h2>
            <p className={`mt-0.5 text-[12.5px] text-slate-500 ${entry.fontClass}`}>
              {entry.tagline ?? "같이 달리는 사람들"}
            </p>
            {entry.dday ? (
              <div className="mt-1.5" data-testid={tid("dday-row")}>
                <CrewDdayPill dday={entry.dday} testId={tid("dday")} />
              </div>
            ) : null}
            {!accepting ? (
              <span
                data-testid={tid("recruiting-closed")}
                className="mt-1.5 inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-extrabold text-slate-600 ring-1 ring-slate-200"
              >
                모집 마감
              </span>
            ) : null}
            <div
              className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5"
              data-testid={tid("members")}
              data-member-visibility={memberVis}
            >
              {showMemberCount ? (
                <div className="flex items-end gap-1.5">
                  <span className="text-[17px] leading-none font-extrabold tabular-nums text-slate-900">
                    {memberCountEff}
                  </span>
                  <span className="text-[11px] leading-none font-bold text-slate-400">크루원</span>
                </div>
              ) : null}
              {showMemberAvatars ? (
                <MemberAvatarStack
                  avatars={memberAvatarsEff}
                  total={memberCountEff}
                  size={24}
                  testIdPrefix={testIdPrefix}
                  hideNames={!showMemberNames}
                />
              ) : null}
              {!hideCrewItem("sub3") && entry.sub3Count > 0 ? (
                <span data-testid="crew-sub3-banner" className="inline-flex">
                  <Sub3Badge count={entry.sub3Count} compact />
                </span>
              ) : null}
            </div>
            {showMemberNames && showMemberAvatars ? (
              <p
                data-testid={tid("member-names")}
                className="mt-1.5 line-clamp-1 text-[10.5px] font-bold text-slate-500"
              >
                {memberAvatarsEff.map((m) => m.name).join(" · ")}
                {memberCountEff > memberAvatarsEff.length
                  ? ` 외 ${memberCountEff - memberAvatarsEff.length}명`
                  : ""}
              </p>
            ) : null}
          </div>
        </div>

        {/* 메탈릭 크루 뱃지 아이콘 줄 — MY CREW 카드와 동일 (호버·터치 툴팁) */}
        {extras && !hideCrewItem("badges") ? (
          <CrewBadgeSummary
            badges={extras.badges}
            pickedIds={cardCustom.badgeIds}
            testId={tid("badges")}
            className="mt-3"
          />
        ) : null}

        {/* 하단 고정 블록 — 3칸 지표 → 마일리지 게이지 (mt-auto 로 카드 맨 바닥에 고정) */}
        <div className="mt-auto pt-3" data-testid={tid("bottom")}>
          {/* 하단 3칸 지표 — 지역 순위 · 이달 출석 · 크루 뱃지 (MY CREW 카드와 동일) */}
          {detailStats.length > 0 ? (
            <div className={`grid ${detailStatCols} gap-1.5`} data-testid={tid("stats")}>
              {detailStats.map((s) => (
                <div
                  key={s.key}
                  data-testid={`${testIdPrefix}-stat-${s.key}`}
                  title={s.title}
                  className="min-w-0 rounded-xl border border-sky-100 bg-white/85 px-1.5 py-2 text-center backdrop-blur-sm"
                >
                  <div className="truncate text-[9.5px] leading-none font-bold text-slate-500">{s.label}</div>
                  <div className="mt-1 truncate text-[14px] leading-none font-extrabold tracking-tight text-slate-900 tabular-nums">
                    {s.value}
                  </div>
                  <div className="mt-1 truncate text-[9px] leading-none font-semibold text-slate-400">{s.sub}</div>
                </div>
              ))}
            </div>
          ) : null}

          {/* 마일리지 게이지 — MY CREW 카드와 같은 2줄 표기 (마일리지 / 목표 Nkm · Nkm N%) — 마일리지 창 색상 테마 적용 */}
          {!hideCrewItem("gauge") ? (
            <MileageThemeBox theme={cardCustom.mileageTheme} data-testid={tid("gauge")}>
              <MonthlyMileageGauge
                km={entry.monthlyKm}
                targetKm={entry.monthlyTargetKm}
                large
                variant="simple"
                theme={cardCustom.mileageTheme}
              />
            </MileageThemeBox>
          ) : null}
        </div>
      </div>
    </article>
  );
}
