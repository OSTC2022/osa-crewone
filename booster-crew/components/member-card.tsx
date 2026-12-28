import Link from "next/link";

import { MemberBadgeMiniRow } from "@/components/badge-collection";
import { FlipPhotoBack } from "@/components/flip-photo-back";
import { InstagramIconButton } from "@/components/instagram-link";
import { MemberAvatar } from "@/components/member-avatar";
import { MemberSettingsGear, type MemberCardSettings } from "@/components/member-settings-gear";
import { MyCardSocial } from "@/components/my-card-social";
import { PbFlipCard } from "@/components/pb-flip-card";
import { RoomHeroFlip } from "@/components/room-hero-flip";
import type { MemberBadgeResult } from "@/lib/badges";
import {
  cardFrameClass,
  getTopColor,
  isCardDisplayItemHidden,
  resolveMemberCardDday,
  type CardDisplayItemId,
  type MemberCardCustomization,
} from "@/lib/card-custom";
import { formatKm } from "@/lib/format";
import { todayKstDateKey } from "@/lib/kst";
import type { MyCardRecentRun } from "@/lib/my-card-items";
import { canShowMyCardRecentRun } from "@/lib/my-card-items";
import type { PbDetail } from "@/lib/pb";
import { withFrom } from "@/lib/return-to";

export type MemberCardVdot = {
  vdotLabel: string;
  level: string;
  isFallback: boolean;
  /** /me 훈련 페이스표용 데이터 — MY CARD 겉면에는 표시하지 않는다 */
  zones: { key: string; fastPace: string; slowPace: string }[];
};

/** MY CARD 대표 크루 — 뱃지 줄 맨 앞 엠블럼(이미지 또는 블루톤 이니셜)으로만 보인다 */
export type MemberCardCrew = {
  name: string;
  color?: string | null;
  /** 크루 대표 사진(crews.avatar_url) — 없으면 블루톤 이니셜 엠블럼으로 폴백 */
  avatarUrl?: string | null;
};

/** MY CARD 뱃지 줄 칸 크기(px) — 대표 크루 엠블럼·기존 뱃지·`+N` 원형 배지 모두 동일 */
export const MY_CARD_BADGE_ROW_SIZE = 38;

/**
 * MY CARD 뱃지 줄 맨 앞 — 대표 크루 엠블럼 1개 (크루명 텍스트 없이 엠블럼만).
 *  · 크루 대표 사진(crews.avatar_url)을 깔끔한 원형 프레임(object-cover)으로 보여 준다(잘림 최소화).
 *  · 사진이 없는 크루는 같은 크기의 블루톤 이니셜 엠블럼으로 폴백한다.
 *  · 크루명은 aria-label·title 로 접근성만 유지한다.
 */
function MemberCardCrewEmblem({
  crew,
  size,
  testId,
}: {
  crew: MemberCardCrew;
  size: number;
  testId: string;
}) {
  const name = crew.name.trim();
  const initials = name.replace(/\s+/g, "").slice(0, 2) || "C";
  const avatarUrl = crew.avatarUrl?.trim() || null;
  return (
    <span
      role="img"
      aria-label={`대표 크루 · ${name}`}
      title={`대표 크루 · ${name}`}
      data-testid={testId}
      data-crew-name={name}
      data-has-image={avatarUrl ? "true" : "false"}
      className="relative inline-flex aspect-square shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-gradient-to-br from-sky-400 to-blue-600 align-top shadow-[0_4px_10px_-4px_rgba(37,99,235,0.55)] ring-1 ring-sky-200"
      style={{ width: size, height: size, minWidth: size, minHeight: size }}
    >
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatarUrl}
          alt=""
          draggable={false}
          className="block h-full w-full object-cover object-center"
        />
      ) : (
        <span
          aria-hidden="true"
          className="select-none font-extrabold tracking-tight text-white"
          style={{ fontSize: Math.max(11, Math.round(size * 0.34)) }}
        >
          {initials}
        </span>
      )}
    </span>
  );
}

/**
 * MY CARD 3개 박스(마일리지 · 내 VDOT · 내 뱃지) 공용 우측 파란 화살표.
 *  · 3개 박스의 화살표 크기·색·굵기·우측 끝 위치를 완전히 동일하게 맞춘다.
 */
function MyCardSectionArrow({ label }: { label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex h-4 w-4 shrink-0 items-center justify-end text-blue-600"
    >
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-4 w-4"
        aria-hidden="true"
      >
        <path d="M2.5 8h11" />
        <path d="M9 3.5 13.5 8 9 12.5" />
      </svg>
    </span>
  );
}

/**
 * MY CARD — /home 홈 카드와 /account 실시간 미리보기 공용 카드.
 *  · 꾸미기(cardCustomization): 상단 포인트 바 색상 · 카드 테두리/글로우 · 대표 PB 배너 톤 · 대표 뱃지 1개
 *  · 뱃지 줄(팔로워 아래): [대표 크루 엠블럼] → [기존 뱃지 1개] → [+N] — 엠블럼·뱃지 크기 동일(38px)
 *  · 배경·뒷면 사진(coverPhotoUrl)이 있을 때만 은은하게 깔고, 없으면 깔끔한 블루톤 기본 배경
 *  · testIdPrefix: "home-my-card" 는 기존 홈 testid 그대로, "account-my-card" 는 account-my-card-* 로 생성
 */
export function MemberCard({
  testIdPrefix = "home-my-card",
  memberId,
  name,
  avatarUrl,
  coverPhotoUrl,
  bio,
  instagramHandle,
  roleLabel,
  team,
  featuredPb,
  monthKm,
  todayKm,
  todayCount,
  garminConnected,
  vdot,
  badges,
  cardCustomization,
  social,
  /** 카드에 표시할 항목 — 최근 러닝 요약(최신 기록 1건) */
  recentRun,
  /** 카드에 표시할 항목 — 대표 크루 (뱃지 줄 맨 앞 엠블럼 1개 · 없으면 카드에서 숨김) */
  crew,
  /** 카드에 표시할 항목 — 대표 신발 이름 (미등록이면 카드에서 숨김) */
  defaultShoeName,
  /** 내 러닝 기록 공개 여부 — viewerIsSelf=false(타인 화면)이고 false 면 최근 러닝 항목을 숨긴다 */
  recordsPublic = true,
  /** 보는 사람이 본인인지 — 기본 true(내 MY CARD). 타인에게 보여줄 때만 false */
  viewerIsSelf = true,
  coverUploadHref = "/account#cover-photo",
  nameHref = "/ranking",
  showSocial = true,
  mileageHref = "/me?tab=logs&focus=1",
  vdotHref = "/pace",
  settings,
  previewMode = false,
}: {
  testIdPrefix?: string;
  memberId: string;
  name: string;
  avatarUrl: string | null;
  coverPhotoUrl: string | null;
  bio: string | null;
  instagramHandle: string | null;
  roleLabel: string | null;
  team: { name: string; color: string } | null;
  featuredPb: { label: string; value: string | null; detail: PbDetail | null };
  monthKm: number;
  todayKm: number;
  todayCount: number;
  garminConnected: boolean;
  vdot: MemberCardVdot | null;
  badges: MemberBadgeResult[];
  cardCustomization: MemberCardCustomization;
  social?: { likeCount: number; likedByMe: boolean; subscriberCount: number };
  recentRun?: MyCardRecentRun | null;
  crew?: MemberCardCrew | null;
  defaultShoeName?: string | null;
  recordsPublic?: boolean;
  viewerIsSelf?: boolean;
  coverUploadHref?: string;
  nameHref?: string;
  showSocial?: boolean;
  /** 마일리지 박스 클릭 시 이동할 경로(기본: /me 러닝 기록 탭). null 이면 클릭 비활성(타인 카드·미리보기용) */
  mileageHref?: string | null;
  /** VDOT 박스 클릭 시 이동할 경로(기본: /pace CrewOne 트레이닝 랩). null 이면 클릭 비활성(미리보기용) */
  vdotHref?: string | null;
  /** 본인 /home MY CARD 전용 ⚙ 내 카드 설정 모달 초기값 — 전달될 때만 ⚙ 버튼이 보인다 (/account 미리보기에는 미전달) */
  settings?: MemberCardSettings;
  /** MY CARD 꾸미기 상단 라이브 미리보기용 — 뒤집기 버튼을 숨기고 링크 이동을 끈다(겉모습만). MY CREW ⚙ 모달 미리보기와 동일하게 'MY CARD' 라벨 줄 없이 p-4 pt-4 · 아바타 44px 로 카드 상단 바로 아래에 원형을 배치한다 */
  previewMode?: boolean;
}) {
  const isHome = testIdPrefix === "home-my-card";
  // MY CARD 3칸 링크 → /me focus 모드에서 ← 아이콘으로 원래 누른 화면(/home · /account)으로 바로 돌아오게 from 을 붙인다
  const focusFrom = testIdPrefix.startsWith("account") ? "account" : "home";
  const cardMileageHref = previewMode ? null : mileageHref;
  const cardVdotHref = previewMode ? null : vdotHref;
  const short = testIdPrefix.replace(/-my-card$/, "-my");
  const tid = {
    flip: testIdPrefix,
    actionRow: `${testIdPrefix}-action-row`,
    cover: `${testIdPrefix}-cover`,
    defaultBg: `${testIdPrefix}-default-bg`,
    photoBack: `${testIdPrefix}-photo-back`,
    photoBackEmpty: `${testIdPrefix}-photo-back-empty`,
    coverUploadLink: `${testIdPrefix}-cover-upload-link`,
    topBar: `${testIdPrefix}-top-bar`,
    avatar: `${short}-avatar`,
    label: `${short}-label`,
    nameLink: `${short}-name-link`,
    instagram: `${short}-instagram`,
    featuredPb: isHome ? "home-featured-pb" : `${testIdPrefix}-featured-pb`,
    mileageLink: isHome ? "home-mileage-link" : `${testIdPrefix}-mileage-link`,
    monthKm: isHome ? "home-month-km" : `${testIdPrefix}-month-km`,
    todayKm: isHome ? "home-today-km" : `${testIdPrefix}-today-km`,
    vdotCard: isHome ? "home-vdot-card" : `${testIdPrefix}-vdot-card`,
    vdotValue: isHome ? "home-vdot-value" : `${testIdPrefix}-vdot-value`,
    vdotEmpty: isHome ? "home-vdot-empty" : `${testIdPrefix}-vdot-empty`,
    badges: isHome ? "home-my-badges" : `${testIdPrefix}-badges`,
    badgesMini: isHome ? "home-badges-mini" : `${testIdPrefix}-badges-mini`,
    ddayRow: `${short}-dday-row`,
    ddayPill: `${short}-dday-pill`,
    extraChips: `${short}-extra-chips`,
    crewEmblem: `${short}-crew-emblem`,
    shoeBadge: `${short}-shoe-badge`,
    recentRun: `${short}-recent-run`,
    recentRunSummary: `${short}-recent-run-summary`,
  };

  const topColor = getTopColor(cardCustomization.topColor);
  const frameClass = cardFrameClass(cardCustomization.frame);
  const myBadgeEarned = badges.filter((b) => b.earned).length;
  // ⏳ MY CARD D-Day 알약 배지 — card_customization.dday (켜짐 + 제목 + 날짜일 때만 표시, 과거는 D+N)
  const myDday = resolveMemberCardDday(cardCustomization.dday, todayKstDateKey());
  // ⚙ 내 카드 설정 — 표시 항목 ON/OFF (hidden 에 들어 있는 항목, 그리고 구버전 저장값의 새 항목 기본값을 함께 해석)
  const hideItem = (id: CardDisplayItemId) => isCardDisplayItemHidden(cardCustomization, id);
  // 새 표시 항목 표시 조건 — 데이터가 없으면(기록·크루·신발 없음) 깔끔하게 숨김
  //  · 최근 러닝: 타인 화면(viewerIsSelf=false)에서는 러닝 기록 공개 설정(records_public=false)을 존중해 숨김
  //  · 소속 크루: 뱃지 줄 맨 앞 대표 크루 엠블럼 1개 (크루명 텍스트 없음) — `소속 크루` 토글로 독립 제어
  const showCrewEmblem = !hideItem("crew") && Boolean(crew && crew.name.trim());
  const showBadges = !hideItem("badges");
  const showBadgeRow = showCrewEmblem || showBadges;
  const showShoe = !hideItem("shoe") && Boolean(defaultShoeName && defaultShoeName.trim());
  const showRecentRun = canShowMyCardRecentRun({
    hidden: hideItem("recentRun"),
    hasRun: Boolean(recentRun),
    viewerIsSelf,
    recordsPublic,
  });

  // MY CARD 뱃지 줄 — [대표 크루 엠블럼] → [기존 뱃지 1개] → [+N] (엠블럼·뱃지 같은 38px 칸)
  const badgeRowCells = (
    <>
      {showCrewEmblem && crew ? (
        <MemberCardCrewEmblem crew={crew} size={MY_CARD_BADGE_ROW_SIZE} testId={tid.crewEmblem} />
      ) : null}
      {showBadges ? (
        <MemberBadgeMiniRow
          badges={badges}
          max={1}
          testId={tid.badgesMini}
          pickedIds={cardCustomization.badgeIds}
          showZero
          iconSize={MY_CARD_BADGE_ROW_SIZE}
          boxSize={MY_CARD_BADGE_ROW_SIZE}
          hideZeroMore
          gapClassName="gap-1.5"
        />
      ) : null}
    </>
  );

  return (
    <article
      data-testid={tid.flip}
      data-has-cover={coverPhotoUrl ? "true" : "false"}
      data-has-avatar={avatarUrl ? "true" : "false"}
      data-card-top-color={topColor.id}
      data-card-frame={cardCustomization.frame}
      data-card-pb-tone={cardCustomization.pbTone}
      data-card-avatar-frame={cardCustomization.avatarFrame}
      className={`panel ${frameClass} relative flex w-full flex-1 flex-col overflow-hidden !p-0 [perspective:1600px]`}
    >
      <span
        data-testid={tid.topBar}
        className="absolute inset-x-0 top-0 z-10 h-1.5"
        style={{ background: topColor.gradient }}
        aria-hidden="true"
      />
      <RoomHeroFlip
        testIdPrefix={testIdPrefix}
        className="flex flex-1 flex-col"
        innerClassName="flex flex-1 flex-col"
        frontClassName="flex flex-1 flex-col"
        frontActions={
          <>
            <InstagramIconButton handle={instagramHandle} testId={tid.instagram} />
            {settings ? (
              <MemberSettingsGear
                instagramHandle={instagramHandle ?? ""}
                coverUrl={coverPhotoUrl ?? ""}
                recordsPublic={settings.recordsPublic}
                garmin={settings.garmin}
                suunto={settings.suunto}
                coros={settings.coros}
                cardCustomization={cardCustomization}
                cardStats={settings.cardStats}
                badges={badges}
                ddayRaces={settings.ddayRaces ?? []}
                previewData={{
                  memberId,
                  name,
                  avatarUrl,
                  coverPhotoUrl,
                  bio,
                  instagramHandle,
                  roleLabel,
                  team,
                  featuredPb,
                  monthKm,
                  todayKm,
                  todayCount,
                  garminConnected,
                  vdot,
                  social,
                  recentRun: recentRun ?? null,
                  crew: crew ?? null,
                  defaultShoeName: defaultShoeName ?? null,
                }}
                testIdPrefix={`${testIdPrefix}-gear`}
              />
            ) : null}
          </>
        }
        flipAriaLabel="카드 뒤집기"
        flipTitle="뒤집어서 카드 배경 사진 보기"
        backAriaLabel="앞면으로 돌아가기"
        showFlipButton={!previewMode}
        front={
          <>
            {/* 카드 배경 사진이 있을 때만 은은하게 블러 배경으로 깔아 감성 업 — 흰색 소프트 스크림으로 가독성 유지 */}
            {coverPhotoUrl ? (
              <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true" data-testid={tid.cover}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={coverPhotoUrl}
                  alt=""
                  className="h-full w-full scale-110 object-cover object-center opacity-60 blur-[16px] saturate-125"
                />
                <div className="my-card-cover-scrim absolute inset-0" />
              </div>
            ) : (
              /* 카드 배경 사진이 없을 때 — 깔끔한 블루톤 라이트 기본 카드 배경 (포인트 색상이 은은하게 비친다) */
              <div
                className="pointer-events-none absolute inset-0 overflow-hidden bg-gradient-to-br from-sky-50 via-white to-blue-50"
                aria-hidden="true"
                data-testid={tid.defaultBg}
              >
                <div
                  className="absolute inset-x-0 top-1.5 h-28"
                  style={{ background: `linear-gradient(135deg, ${topColor.swatch}22, transparent 72%)` }}
                />
                <div className="absolute -right-16 -top-20 h-48 w-48 rounded-full bg-blue-100/70 blur-3xl" />
                <div className="absolute -left-14 bottom-0 h-40 w-40 rounded-full bg-sky-100/70 blur-3xl" />
              </div>
            )}
            <div className={`relative flex flex-1 flex-col ${previewMode ? "p-4 pt-4" : "p-5 sm:p-6"}`}>
              <div className="relative flex flex-1 flex-col">
                {/* 상단 액션 행 — 좌상단 MY CARD 라벨 · 우측 [인스타][⚙][↻] 아이콘 자리(30px) — MY CREW 와 같은 높이·여백으로 아바타·이름 라인을 맞춘다 */}
                {/* 설정 모달 미리보기(previewMode)는 MY CREW ⚙ 모달 미리보기와 동일하게 라벨 줄 없이 원형을 카드 상단 바로 아래에 배치한다 */}
                {!previewMode ? (
                  <div
                    className="flex min-h-[30px] items-center pr-[112px]"
                    data-testid={tid.actionRow}
                  >
                    <div className="text-[10.5px] font-extrabold tracking-[0.2em] text-blue-600" data-testid={tid.label}>
                      MY CARD
                    </div>
                  </div>
                ) : null}
                <div className={previewMode ? "flex items-start gap-2.5 pr-10" : "mt-3 flex items-start gap-3"}>
                  <MemberAvatar
                    name={name}
                    avatarUrl={avatarUrl}
                    size={previewMode ? 44 : 56}
                    frame={cardCustomization.avatarFrame}
                    testId={tid.avatar}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        href={nameHref}
                        data-testid={tid.nameLink}
                        title="개인전 공식기록 랭킹으로 이동"
                        className={`font-extrabold tracking-tight text-slate-900 transition-colors hover:text-blue-700 hover:underline ${
                          previewMode ? "text-[19px]" : "text-[22px] sm:text-[24px]"
                        }`}
                      >
                        {name}
                      </Link>
                      {roleLabel && (
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-bold text-blue-700">
                          {roleLabel}
                        </span>
                      )}
                      {team && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[10.5px] font-bold"
                          style={{ background: `${team.color}1f`, color: team.color }}
                        >
                          {team.name}
                        </span>
                      )}
                    </div>
                    {!hideItem("bio") ? (
                      <p className={previewMode ? "mt-0.5 text-[11.5px] text-slate-500" : "mt-1 text-[12.5px] text-slate-500"}>
                        {bio ? `“${bio}”` : "한 줄 소개는 계정 설정에서 채울 수 있어요"}
                      </p>
                    ) : null}
                    {/* ⏳ D-Day 알약 배지 — MY CREW 카드 D-Day 와 같은 톤·규격 (D-87 · 서울마라톤) */}
                    {myDday ? (
                      <div className={previewMode ? "mt-1" : "mt-1.5"} data-testid={tid.ddayRow}>
                        <span
                          data-testid={tid.ddayPill}
                          data-dday={myDday.ddayText}
                          data-dday-tone={myDday.tone}
                          data-dday-date={myDday.dateKey}
                          title={`${myDday.label} · ${myDday.dateKey} (${myDday.ddayText})`}
                          className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] leading-none font-extrabold whitespace-nowrap ${
                            myDday.tone === "urgent"
                              ? "border-blue-600 bg-blue-600 text-white"
                              : myDday.tone === "past"
                                ? "border-slate-200 bg-slate-50 text-slate-500"
                                : "border-blue-200 bg-blue-50 text-blue-700"
                          }`}
                        >
                          <span className="shrink-0 tabular-nums tracking-tight">{myDday.ddayText}</span>
                          <span
                            className={
                              myDday.tone === "urgent"
                                ? "text-blue-200"
                                : myDday.tone === "past"
                                  ? "text-slate-300"
                                  : "text-blue-300"
                            }
                            aria-hidden="true"
                          >
                            ·
                          </span>
                          <span className="min-w-0 max-w-[148px] truncate">{myDday.label}</span>
                        </span>
                      </div>
                    ) : null}
                    {/* 팔로워 — MY CREW 카드의 `N명 크루원` 줄과 같은 위치(아바타 우측 · 이름/소개 아래) */}
                    {showSocial && social && !hideItem("social") ? (
                      <MyCardSocial
                        memberId={memberId}
                        initialLikeCount={social.likeCount}
                        initialLikedByMe={social.likedByMe}
                        subscriberCount={social.subscriberCount}
                        testIdPrefix={testIdPrefix}
                        className={previewMode ? "mt-1.5" : "mt-2"}
                      />
                    ) : null}
                  </div>
                </div>

                {/* MY CREW 카드와 같은 위치 — 프로필/이름/한 줄 소개/팔로워 바로 아래, 메인 박스들(PB·마일리지·VDOT) 위
                    · 뱃지 줄: [대표 크루 엠블럼] → [기존 뱃지 최대 1개] → [+N] (엠블럼·뱃지 같은 크기)
                    · `소속 크루` 토글 → 맨 앞 크루 엠블럼만, `내 뱃지` 토글 → 뱃지 1개 + `+N` 만 독립 제어 */}
                {showBadgeRow ? (
                  !previewMode && showBadges ? (
                    <Link
                      href={withFrom("/me?tab=badges&focus=1", focusFrom)}
                      data-testid={tid.badges}
                      aria-label={`내 뱃지 전체 보기 (${myBadgeEarned}개 획득)`}
                      title="내 뱃지 전체 보기"
                      className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-full transition-opacity hover:opacity-80 active:scale-[0.98]"
                    >
                      {badgeRowCells}
                    </Link>
                  ) : (
                    <div
                      data-testid={tid.badges}
                      className={`${previewMode ? "mt-2.5" : "mt-3"} inline-flex w-fit items-center gap-1.5`}
                    >
                      {badgeRowCells}
                    </div>
                  )
                ) : null}

                {!hideItem("pb") ? (
                  <div className={previewMode ? "mt-2.5" : "mt-4"}>
                    <PbFlipCard
                      testId={tid.featuredPb}
                      label={featuredPb.label}
                      value={featuredPb.value}
                      detail={featuredPb.detail}
                      tone={cardCustomization.pbTone}
                    />
                  </div>
                ) : null}

                {/* 새 표시 항목 — 대표 신발 배지 (없으면 숨김 · 소속 크루는 뱃지 줄 맨 앞 엠블럼으로 이동) */}
                {showShoe ? (
                  <div
                    data-testid={tid.extraChips}
                    className={`flex flex-wrap items-center gap-1.5 ${previewMode ? "mt-2.5" : "mt-3"}`}
                  >
                    <span
                      data-testid={tid.shoeBadge}
                      title={`대표 신발 · ${defaultShoeName}`}
                      className="inline-flex max-w-full items-center gap-1 rounded-full border border-sky-200 bg-white/85 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-slate-700"
                    >
                      <span className="shrink-0" aria-hidden="true">
                        👟
                      </span>
                      <span className="shrink-0 text-slate-400">대표 신발</span>
                      <span className="min-w-0 truncate">{defaultShoeName}</span>
                    </span>
                  </div>
                ) : null}

                {/* 새 표시 항목 — 최근 러닝 1~2줄 요약 박스 (탭하면 러닝 기록으로 이동, 미리보기에서는 링크 없음) */}
                {showRecentRun && recentRun ? (
                  (() => {
                    const body = (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] leading-none font-extrabold text-slate-500">
                            <span aria-hidden="true">🏃</span> 최근 러닝
                          </span>
                          {previewMode ? null : <MyCardSectionArrow label="최근 러닝 보기" />}
                        </div>
                        <div
                          data-testid={tid.recentRunSummary}
                          className="mt-1.5 truncate text-[12.5px] leading-none font-extrabold tabular-nums text-slate-800"
                        >
                          {recentRun.summary}
                        </div>
                      </>
                    );
                    const cls = `block rounded-2xl border border-sky-200 bg-white/85 px-3.5 py-2.5 ${previewMode ? "mt-2.5" : "mt-3"}`;
                    return previewMode ? (
                      <div data-testid={tid.recentRun} className={cls}>
                        {body}
                      </div>
                    ) : (
                      <Link
                        href={withFrom("/me?tab=logs&focus=1", focusFrom)}
                        data-testid={tid.recentRun}
                        title="최근 러닝 기록으로 이동"
                        className={`${cls} transition-colors hover:border-blue-300 hover:bg-blue-50/70 active:scale-[0.99]`}
                      >
                        {body}
                      </Link>
                    );
                  })()
                ) : null}

                {/* 하단 3박스(마일리지 · VDOT · 뱃지) — 카드 맨 바닥에 바짝 붙힘(mt-auto) */}
                <div className={`mt-auto ${previewMode ? "pt-2.5" : "pt-3"}`} data-testid={`${testIdPrefix}-bottom`}>
                {/* 마일리지 — 클릭하면 /me 러닝 기록 탭으로 직행 (본인 카드일 때만 링크, mileageHref=null 이면 비활성) */}
                {(() => {
                  if (hideItem("mileage")) return null;
                  const mileageBody = (
                    <>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold text-slate-500">
                        <span>마일리지</span>
                        {cardMileageHref ? (
                          <MyCardSectionArrow label="러닝 기록 보기" />
                        ) : (
                          <span className="shrink-0 text-[10.5px] font-bold text-slate-400">이번 달 › 오늘</span>
                        )}
                      </div>
                      <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                        <div>
                          <div className="text-[10.5px] font-bold text-slate-500">이번 달</div>
                          <div data-testid={tid.monthKm} className="mt-0.5 text-[22px] leading-none font-extrabold text-blue-600">
                            {formatKm(monthKm)}
                            <span className="ml-0.5 text-[11.5px] font-bold text-slate-500">km</span>
                          </div>
                        </div>
                        <span className="text-[18px] font-extrabold text-sky-300" aria-hidden="true">
                          ›
                        </span>
                        <div className="text-right">
                          <div className="text-[10.5px] font-bold text-slate-500">오늘</div>
                          <div data-testid={tid.todayKm} className="mt-0.5 text-[22px] leading-none font-extrabold text-emerald-600">
                            {formatKm(todayKm)}
                            <span className="ml-0.5 text-[11.5px] font-bold text-slate-500">km</span>
                          </div>
                        </div>
                      </div>
                    </>
                  );
                  return cardMileageHref ? (
                    <Link
                      href={withFrom(cardMileageHref, focusFrom)}
                      data-testid={tid.mileageLink}
                      title="내 러닝 기록으로 이동"
                      className="block rounded-2xl border border-blue-200 bg-blue-50/70 px-3.5 py-3 transition-colors hover:border-blue-300 hover:bg-blue-50 active:scale-[0.99]"
                    >
                      {mileageBody}
                    </Link>
                  ) : (
                    <div className="rounded-2xl border border-blue-200 bg-blue-50/70 px-3.5 py-3">{mileageBody}</div>
                  );
                })()}

                {/* 가민 실제 러닝 데이터 기준 VDOT — MY CARD 하단 컴팩트 박스 → CrewOne 트레이닝 랩(/pace) */}
                {hideItem("vdot") ? null : (() => {
                  if (vdot) {
                    const body = (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold text-slate-500">VDOT</span>
                          <MyCardSectionArrow label="트레이닝 랩 보기" />
                        </div>
                        <div className="mt-1.5 flex items-baseline gap-1.5">
                          <span
                            data-testid={tid.vdotValue}
                            className="font-mono text-[26px] leading-none font-extrabold tracking-tight text-blue-700"
                          >
                            {vdot.vdotLabel}
                          </span>
                          <span className="text-[11.5px] font-extrabold text-blue-600">· {vdot.level}</span>
                        </div>
                      </>
                    );
                    const cls =
                      "mt-3 block rounded-2xl border border-blue-200 bg-blue-50/70 px-3.5 py-3 transition-colors hover:border-blue-300 hover:bg-blue-50";
                    return cardVdotHref ? (
                      <Link href={cardVdotHref} data-testid={tid.vdotCard} className={cls}>
                        {body}
                      </Link>
                    ) : (
                      <div data-testid={tid.vdotCard} className={cls}>
                        {body}
                      </div>
                    );
                  }
                  const emptyBody = (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-slate-500">VDOT</span>
                        <MyCardSectionArrow label="트레이닝 랩 보기" />
                      </div>
                      <div className="mt-1 text-[11.5px] font-bold text-slate-600">
                        시계 연동 시 최근 러닝 기준 VDOT 자동 계산
                      </div>
                    </>
                  );
                  const emptyCls =
                    "mt-3 block rounded-2xl border border-dashed border-blue-200 bg-blue-50/70 px-3.5 py-3 transition-colors hover:border-blue-300 hover:bg-blue-50";
                  return cardVdotHref ? (
                    <Link href={cardVdotHref} data-testid={tid.vdotEmpty} className={emptyCls}>
                      {emptyBody}
                    </Link>
                  ) : (
                    <div data-testid={tid.vdotEmpty} className={emptyCls}>
                      {emptyBody}
                    </div>
                  );
                })()}
                </div>
              </div>
            </div>
          </>
        }
        back={
          coverPhotoUrl ? (
            <FlipPhotoBack
              src={coverPhotoUrl}
              alt={`${name} 카드 배경 사진`}
              testId={tid.photoBack}
            />
          ) : (
            <div
              data-testid={tid.photoBackEmpty}
              className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-sky-100 via-white to-blue-50 px-4 text-center"
            >
              <span className="text-[28px] leading-none" aria-hidden="true">
                🖼️
              </span>
              <p className="text-[13px] font-extrabold text-slate-700">카드 배경 사진이 없어요</p>
              <p className="text-[11px] leading-relaxed font-semibold text-slate-500">
                카드 배경 사진을 올리면 MY CARD 앞면에 은은하게 깔리고, 뒤집었을 때 사진이 크게 보입니다.
              </p>
              <Link
                href={coverUploadHref}
                data-testid={tid.coverUploadLink}
                className="mt-1 inline-flex items-center gap-1 rounded-full bg-blue-600 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-sm transition hover:bg-blue-700"
              >
                + 카드 배경 사진 올리기
              </Link>
            </div>
          )
        }
      />
    </article>
  );
}
