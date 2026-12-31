"use client";

import Link from "next/link";

import { MemberBadgeMiniRow } from "@/components/badge-collection";
import { useI18n } from "@/components/i18n/locale-provider";
import { FlipPhotoBack } from "@/components/flip-photo-back";
import { InstagramIconButton } from "@/components/instagram-link";
import { MemberAvatar } from "@/components/member-avatar";
import { MemberSettingsGear, type MemberCardSettings } from "@/components/member-settings-gear";
import { MileageShoeBadge } from "@/components/mileage-shoe-badge";
import { MyCardCrewEmblem } from "@/components/my-card-crew-emblem";
import { MyCardSocial } from "@/components/my-card-social";
import { PbFlipCard } from "@/components/pb-flip-card";
import { RoomHeroFlip } from "@/components/room-hero-flip";
import type { MemberBadgeResult } from "@/lib/badges";
import {
  CARD_MAX_PICKED_BADGES,
  cardFrameClass,
  getTopColor,
  isCardDisplayItemHidden,
  resolveMemberCardDday,
  type CardDisplayItemId,
  type MemberCardCustomization,
} from "@/lib/card-custom";
import { formatKm } from "@/lib/format";
import { formatMessage } from "@/lib/i18n/messages";
import { todayKstDateKey } from "@/lib/kst";
import type { MyCardDefaultShoe } from "@/lib/my-card-items";
import type { PbDetail } from "@/lib/pb";
import { withFrom } from "@/lib/return-to";

export type MemberCardVdot = {
  vdotLabel: string;
  level: string;
  isFallback: boolean;
  /** /me 훈련 페이스표용 데이터 — MY CARD 겉면에는 표시하지 않는다 */
  zones: { key: string; fastPace: string; slowPace: string }[];
};

/** MY CARD 대표 크루 — 뱃지 줄 맨 앞 엠블럼(이미지 또는 블루톤 이니셜) · 탭하면 크루 정보 모달을 연다 */
export type MemberCardCrew = {
  /** 크루 id — 대표 크루 엠블럼 탭 시 크루 정보 모달(GET /api/crews/[id]/card) 조회에 사용 */
  id: string;
  name: string;
  color?: string | null;
  /** 크루 대표 사진(crews.avatar_url) — 없으면 블루톤 이니셜 엠블럼으로 폴백 */
  avatarUrl?: string | null;
};

/** MY CARD 뱃지 줄 칸 크기(px) — 대표 크루 엠블럼·기존 뱃지·`+N` 원형 배지 모두 동일 */
export const MY_CARD_BADGE_ROW_SIZE = 38;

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
 *  · 꾸미기(cardCustomization): 상단 포인트 바 색상 · 카드 테두리/글로우 · 대표 PB 배너 톤 · 대표 뱃지 최대 3개
 *  · 뱃지 줄(팔로워 아래): [대표 크루 엠블럼] → [기존 뱃지 최대 3개] → [+N] — 엠블럼·뱃지·+N 모두 같은 38px
 *    · 대표 크루 엠블럼을 탭하면 정식 크루 정보 모달(CrewIntroModal)을 연다 (미리보기에서는 비활성)
 *    · 「최근 러닝」 박스는 제거 — 마일리지 박스를 누르면 /me?tab=logs 상세로 이동한다
 *  · 마일리지 박스 안 기본 신발 운동화 아이콘(👟): 호버/탭 시 어떤 신발인지 툴팁 (기본 신발 없으면 미표시)
 *    · 「대표 신발」 텍스트 칩은 제거 — 아이콘만 박스 우측 「오늘」 라벨 옆에 작게 표시 (상단 헤더 줄은 「마일리지」와 → 화살표만)
 *  · 대표 PB 배너를 누르면 3D 플립 — 뒷면에 달성 대회명·달성 일시·신었던 신발 표시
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
  /** 카드에 표시할 항목 — 대표 크루 (뱃지 줄 맨 앞 엠블럼 1개 · 없으면 카드에서 숨김) */
  crew,
  /** 마일리지 박스 안 기본 신발 운동화 아이콘(👟) + 툴팁 — 기본 신발(is_default)이 없으면 아이콘 미표시 */
  defaultShoe,
  coverUploadHref = "/account#cover-photo",
  nameHref = "/ranking",
  showSocial = true,
  mileageHref = "/me?tab=logs&focus=1",
  vdotHref = "/pace",
  settings,
  viewerMode = false,
  crewEmblemOverlayClassName,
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
  crew?: MemberCardCrew | null;
  defaultShoe?: MyCardDefaultShoe | null;
  coverUploadHref?: string;
  /** 이름 클릭 이동 경로 — null 이면 링크 없이 이름만 표시(타인 카드) */
  nameHref?: string | null;
  showSocial?: boolean;
  /** 마일리지 박스 클릭 시 이동할 경로(기본: /me 러닝 기록 탭). null 이면 클릭 비활성 · 화살표 숨김(타인 카드) */
  mileageHref?: string | null;
  /** VDOT 박스 클릭 시 이동할 경로(기본: /pace CrewOne 트레이닝 랩). null 이면 클릭 비활성 · 화살표 숨김(타인 카드) */
  vdotHref?: string | null;
  /** 본인 /home MY CARD 전용 ⚙ 내 카드 설정 모달 초기값 — 전달될 때만 ⚙ 버튼이 보인다 (/account 미리보기에는 미전달) */
  settings?: MemberCardSettings;
  /** 다른 회원 프로필 모달에서 보는 읽기 전용 카드 — 소유자 전용 안내/이동(배경 사진 올리기 · 뱃지 전체 보기 · 이름 랭킹 링크)을 숨긴다. 편집 버튼은 settings 미전달로 이미 숨겨진다 */
  viewerMode?: boolean;
  /** 대표 크루 엠블럼 → 크루 정보 모달의 z-index (프로필 모달 안에서 열 때 상위로) */
  crewEmblemOverlayClassName?: string;
  /** MY CARD 꾸미기 상단 라이브 미리보기용 — 뒤집기 버튼을 숨기고 링크 이동을 끈다(겉모습만). MY CREW ⚙ 모달 미리보기와 동일하게 'MY CARD' 라벨 줄 없이 p-4 pt-4 · 아바타 44px 로 카드 상단 바로 아래에 원형을 배치한다 */
  previewMode?: boolean;
}) {
  const { m } = useI18n();
  const mc = m.myCard;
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
    mileageBox: isHome ? "home-my-mileage-box" : `${testIdPrefix}-mileage-box`,
    mileageLink: isHome ? "home-mileage-link" : `${testIdPrefix}-mileage-link`,
    mileageShoe: isHome ? "home-my-mileage-shoe" : `${testIdPrefix}-mileage-shoe`,
    monthKm: isHome ? "home-month-km" : `${testIdPrefix}-month-km`,
    todayKm: isHome ? "home-today-km" : `${testIdPrefix}-today-km`,
    vdotCard: isHome ? "home-vdot-card" : `${testIdPrefix}-vdot-card`,
    vdotValue: isHome ? "home-vdot-value" : `${testIdPrefix}-vdot-value`,
    vdotEmpty: isHome ? "home-vdot-empty" : `${testIdPrefix}-vdot-empty`,
    badges: isHome ? "home-my-badges" : `${testIdPrefix}-badges`,
    badgesLink: isHome ? "home-my-badges-link" : `${testIdPrefix}-badges-link`,
    badgesMini: isHome ? "home-badges-mini" : `${testIdPrefix}-badges-mini`,
    ddayRow: `${short}-dday-row`,
    ddayPill: `${short}-dday-pill`,
    crewEmblem: `${short}-crew-emblem`,
  };

  const topColor = getTopColor(cardCustomization.topColor);
  const frameClass = cardFrameClass(cardCustomization.frame);
  const myBadgeEarned = badges.filter((b) => b.earned).length;
  // 타인 카드(viewerMode)는 뒷면 사진(coverPhotoUrl)이 있을 때만 ↻ 뒤집기 버튼을 연다 — 없으면 빈 업로드 안내 뒷면이 보이지 않게 숨긴다
  const hasCoverPhoto = Boolean(coverPhotoUrl);
  const showFlipButton = !previewMode && (!viewerMode || hasCoverPhoto);
  // 타인 카드에서는 빈 한 줄 소개 안내(계정 설정 안내)를 렌더하지 않는다 — 본인 카드에서는 그대로 유지
  const hasBio = Boolean((bio ?? "").trim());
  // ⏳ MY CARD D-Day 알약 배지 — card_customization.dday (켜짐 + 제목 + 날짜일 때만 표시, 과거는 D+N)
  const myDday = resolveMemberCardDday(cardCustomization.dday, todayKstDateKey());
  // ⚙ 내 카드 설정 — 표시 항목 ON/OFF (hidden 에 들어 있는 항목, 그리고 구버전 저장값의 새 항목 기본값을 함께 해석)
  const hideItem = (id: CardDisplayItemId) => isCardDisplayItemHidden(cardCustomization, id);
  // 새 표시 항목 표시 조건 — 데이터가 없으면(크루 없음) 깔끔하게 숨김
  //  · 소속 크루: 뱃지 줄 맨 앞 대표 크루 엠블럼 1개 (크루명 텍스트 없음) — `소속 크루` 토글로 독립 제어
  const showCrewEmblem = !hideItem("crew") && Boolean(crew && crew.name.trim());
  const showBadges = !hideItem("badges");
  const showBadgeRow = showCrewEmblem || showBadges;

  // MY CARD 뱃지 줄 — [대표 크루 엠블럼] → [기존 뱃지 최대 3개] → [+N] (엠블럼·뱃지·+N 모두 같은 38px 칸)
  const badgeRowMini = (
    <MemberBadgeMiniRow
      badges={badges}
      max={CARD_MAX_PICKED_BADGES}
      testId={tid.badgesMini}
      pickedIds={cardCustomization.badgeIds}
      showZero
      iconSize={MY_CARD_BADGE_ROW_SIZE}
      boxSize={MY_CARD_BADGE_ROW_SIZE}
      hideZeroMore
      gapClassName="gap-1.5"
    />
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
                  crew: crew ?? null,
                  defaultShoe: defaultShoe ?? null,
                }}
                testIdPrefix={`${testIdPrefix}-gear`}
              />
            ) : null}
          </>
        }
        flipAriaLabel={mc.flipAria}
        flipTitle={mc.flipTitle}
        backAriaLabel={mc.backAria}
        showFlipButton={showFlipButton}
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
                      {nameHref ? (
                        <Link
                          href={nameHref}
                          data-testid={tid.nameLink}
                          title={mc.nameLinkTitle}
                          className={`font-extrabold tracking-tight text-slate-900 transition-colors hover:text-blue-700 hover:underline ${
                            previewMode ? "text-[19px]" : "text-[22px] sm:text-[24px]"
                          }`}
                        >
                          {name}
                        </Link>
                      ) : (
                        <span
                          data-testid={tid.nameLink}
                          className={`font-extrabold tracking-tight text-slate-900 ${
                            previewMode ? "text-[19px]" : "text-[22px] sm:text-[24px]"
                          }`}
                        >
                          {name}
                        </span>
                      )}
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
                    {!hideItem("bio") && (hasBio || !viewerMode) ? (
                      <p className={previewMode ? "mt-0.5 text-[11.5px] text-slate-500" : "mt-1 text-[12.5px] text-slate-500"}>
                        {hasBio ? `“${bio}”` : mc.bioEmpty}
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
                    · 뱃지 줄: [대표 크루 엠블럼] → [기존 뱃지 최대 3개] → [+N] (모두 같은 38px 크기)
                    · `소속 크루` 토글 → 맨 앞 크루 엠블럼만, `내 뱃지` 토글 → 뱃지 최대 3개 + `+N` 만 독립 제어
                    · 대표 크루 엠블럼은 button — 탭하면 정식 크루 정보 모달(CrewIntroModal), 미리보기에서는 열지 않음
                    · 뱃지 영역(Link)과 엠블럼(button)을 분리해 중첩 인터랙티브 요소 없이 각자 동작한다 */}
                {showBadgeRow ? (
                  !previewMode ? (
                    <div
                      data-testid={tid.badges}
                      className="mt-3 inline-flex w-fit items-center gap-1.5"
                    >
                      {showCrewEmblem && crew ? (
                        <MyCardCrewEmblem
                          crew={crew}
                          size={MY_CARD_BADGE_ROW_SIZE}
                          testId={tid.crewEmblem}
                          overlayClassName={crewEmblemOverlayClassName}
                        />
                      ) : null}
                      {showBadges ? (
                        viewerMode ? (
                          <span
                            data-testid={tid.badgesLink}
                            aria-label={formatMessage(mc.badgesEarnedAria, { count: myBadgeEarned })}
                            className="inline-flex items-center gap-1.5 rounded-full"
                          >
                            {badgeRowMini}
                          </span>
                        ) : (
                          <Link
                            href={withFrom("/me?tab=badges&focus=1", focusFrom)}
                            data-testid={tid.badgesLink}
                            aria-label={formatMessage(mc.myBadgesAria, { count: myBadgeEarned })}
                            title={mc.myBadgesTitle}
                            className="inline-flex items-center gap-1.5 rounded-full transition-opacity hover:opacity-80 active:scale-[0.98]"
                          >
                            {badgeRowMini}
                          </Link>
                        )
                      ) : null}
                    </div>
                  ) : (
                    <div
                      data-testid={tid.badges}
                      className={`${previewMode ? "mt-2.5" : "mt-3"} inline-flex w-fit items-center gap-1.5`}
                    >
                      {showCrewEmblem && crew ? (
                        <MyCardCrewEmblem crew={crew} size={MY_CARD_BADGE_ROW_SIZE} testId={tid.crewEmblem} previewMode />
                      ) : null}
                      {showBadges ? badgeRowMini : null}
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

                {/* 「대표 신발」 텍스트 칩 제거 — 기본 신발은 아래 마일리지 박스 안 운동화 아이콘(👟 툴팁)으로 이동 */}
                {/* 「최근 러닝」 요약 박스 제거 — 마일리지 박스를 누르면 /me?tab=logs 상세로 이동한다 */}

                {/* 하단 3박스(마일리지 · VDOT · 뱃지) — 카드 맨 바닥에 바짝 붙힘(mt-auto) */}
                <div className={`mt-auto ${previewMode ? "pt-2.5" : "pt-3"}`} data-testid={`${testIdPrefix}-bottom`}>
                {/* 마일리지 — 클릭하면 /me 러닝 기록 탭으로 직행 (본인 카드일 때만 링크, mileageHref=null 이면 비활성)
                    · 상단 헤더 줄은 「마일리지」 타이틀과 → 화살표만 · 기본 신발 운동화 아이콘(👟)은 아래 줄 「오늘」 라벨 옆에 표시 — 호버/탭 시 어떤 신발인지 툴팁
                    · 링크는 박스를 덮는 투명 레이어(absolute inset-0) · 내용은 pointer-events-none + 아이콘만 pointer-events-auto
                      로 중첩 인터랙티브 요소 없이 박스 클릭 이동과 아이콘 툴팁이 서로 충돌하지 않는다 */}
                {(() => {
                  if (hideItem("mileage")) return null;
                  const mileageBody = (
                    <>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold text-slate-500">
                        <span>{mc.mileage}</span>
                        {cardMileageHref ? (
                          <MyCardSectionArrow label={mc.viewRecordsArrow} />
                        ) : previewMode ? (
                          <span className="shrink-0 text-[10.5px] font-bold text-slate-400">{mc.monthToday}</span>
                        ) : null}
                      </div>
                      <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                        <div>
                          <div className="flex h-[22px] items-center text-[10.5px] font-bold text-slate-500">{mc.thisMonth}</div>
                          <div data-testid={tid.monthKm} className="mt-0.5 text-[22px] leading-none font-extrabold text-blue-600">
                            {formatKm(monthKm)}
                            <span className="ml-0.5 text-[11.5px] font-bold text-slate-500">km</span>
                          </div>
                        </div>
                        <span className="text-[18px] font-extrabold text-sky-300" aria-hidden="true">
                          ›
                        </span>
                        <div className="text-right">
                          <div className="flex h-[22px] items-center justify-end gap-1 text-[10.5px] font-bold text-slate-500">
                            {defaultShoe ? (
                              <MileageShoeBadge shoe={defaultShoe} testId={tid.mileageShoe} disabled={previewMode} />
                            ) : null}
                            <span>{mc.today}</span>
                          </div>
                          <div data-testid={tid.todayKm} className="mt-0.5 text-[22px] leading-none font-extrabold text-emerald-600">
                            {formatKm(todayKm)}
                            <span className="ml-0.5 text-[11.5px] font-bold text-slate-500">km</span>
                          </div>
                        </div>
                      </div>
                    </>
                  );
                  return (
                    <div
                      data-testid={tid.mileageBox}
                      className="relative rounded-2xl border border-blue-200 bg-blue-50/70 px-3.5 py-3 transition-colors hover:border-blue-300 hover:bg-blue-50"
                    >
                      {cardMileageHref ? (
                        <Link
                          href={withFrom(cardMileageHref, focusFrom)}
                          data-testid={tid.mileageLink}
                          title={mc.mileageLinkTitle}
                          aria-label={mc.mileageLinkAria}
                          className="absolute inset-0 z-0 rounded-2xl"
                        />
                      ) : null}
                      <div className="pointer-events-none relative z-10">{mileageBody}</div>
                    </div>
                  );
                })()}

                {/* 가민 실제 러닝 데이터 기준 VDOT — MY CARD 하단 컴팩트 박스 → CrewOne 트레이닝 랩(/pace) */}
                {hideItem("vdot") ? null : (() => {
                  if (vdot) {
                    const body = (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold text-slate-500">VDOT</span>
                          {cardVdotHref || previewMode ? <MyCardSectionArrow label={mc.viewTrainingLab} /> : null}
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
                        {cardVdotHref || previewMode ? <MyCardSectionArrow label={mc.viewTrainingLab} /> : null}
                      </div>
                      <div className="mt-1 text-[11.5px] font-bold text-slate-600">
                        {mc.vdotAutoNote}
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
          hasCoverPhoto ? (
            /* 뒷면 사진 — 타인 카드(viewerMode)도 순수 보기 전용: 사진만 표시하고 변경·업로드·삭제 버튼은 없다 */
            <FlipPhotoBack
              src={coverPhotoUrl ?? ""}
              alt={formatMessage(mc.coverAlt, { name })}
              testId={tid.photoBack}
            />
          ) : viewerMode ? null : (
            <div
              data-testid={tid.photoBackEmpty}
              className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-sky-100 via-white to-blue-50 px-4 text-center"
            >
              <span className="text-[28px] leading-none" aria-hidden="true">
                🖼️
              </span>
              <p className="text-[13px] font-extrabold text-slate-700">{mc.coverEmptyTitle}</p>
              <p className="text-[11px] leading-relaxed font-semibold text-slate-500">
                {mc.coverEmptyBody}
              </p>
              <Link
                href={coverUploadHref}
                data-testid={tid.coverUploadLink}
                className="mt-1 inline-flex items-center gap-1 rounded-full bg-blue-600 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-sm transition hover:bg-blue-700"
              >
                {mc.coverUpload}
              </Link>
            </div>
          )
        }
      />
    </article>
  );
}
