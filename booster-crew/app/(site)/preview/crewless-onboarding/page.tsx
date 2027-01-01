import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CrewlessHome } from "@/components/crewless-home";
import { MemberCard } from "@/components/member-card";
import { cardUnlockStats, parseCardCustomization, resolveCardCustomization } from "@/lib/card-custom";
import { cardBorderClass, cardFontClass } from "@/lib/card-styles";
import { DEFAULT_CREW_CARD_CUSTOMIZATION } from "@/lib/crew-card-custom";
import type { CrewDirectoryData, CrewDirectoryEntry } from "@/lib/crew-directory";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "무소속 온보딩 미리보기 · CrewOne",
  robots: { index: false, follow: false },
};

/**
 * /preview/crewless-onboarding — QA·E2E 전용 결정론적 미리보기 (실DB·실회원 데이터 0)
 *  · Vercel production(VERCEL_ENV=production)에서는 404 — CI(로컬 next start)·개발에서만 열린다.
 *  · 무소속 신규 가입자가 /home 에서 보는 첫 화면을 그대로 렌더한다:
 *      1) 상단 카드 캐러셀 — 1번 카드 MY CARD(이름·⚙ 꾸미기) ↔ 2번 카드 빈 MY CREW CARD
 *      2) 좌우 스와이프 2장 — 「무소속 러너 + 내 가입 신청 현황」 통합 카드 ↔ 「지역별 인기 크루」
 *  · ?state=pending 이면 가입 승인 대기 회원 변형
 */

/** 샘플 크루 2곳 — 중립 예시 데이터(실제 크루 아님) */
function previewEntry(
  id: string,
  name: string,
  color: string,
  region: string,
  regionCity: string | null,
  memberCount: number,
  monthlyKm: number,
  score: number,
): CrewDirectoryEntry {
  return {
    id,
    name,
    tagline: "같이 달리는 사람들",
    color,
    avatarUrl: null,
    coverImageUrl: null,
    memberAvatars: [],
    instagramHandle: null,
    region,
    regionCity,
    mainSpot: regionCity ? `${regionCity} 호수공원` : "오산 호수공원",
    extraRegions: [],
    description: null,
    regularRunInfo: "매주 토요일 07:00",
    acceptingMembers: true,
    borderStyle: "default",
    fontStyle: "default",
    borderClass: cardBorderClass(null),
    fontClass: cardFontClass(null),
    cardCustomization: DEFAULT_CREW_CARD_CUSTOMIZATION,
    memberCount,
    recentRunCount: 3,
    recentKm: monthlyKm,
    recentPostCount: 2,
    recentRsvpCount: 3,
    score,
    breakdown: { members: 10, runs: 6, km: 6, posts: 4, rsvps: 4 },
    seasonTotalKm: monthlyKm,
    seasonAvgPerMemberKm: Math.round((monthlyKm / Math.max(1, memberCount)) * 10) / 10,
    seasonRank: null,
    monthlyKm,
    monthlyTargetKm: 300,
    sub3Count: 0,
    badges: [],
    dday: null,
    emblemFrame: null,
    emblemStats: {
      memberCount,
      totalKm: monthlyKm,
      regularRunCount: 3,
      attendanceCount: 10,
      earnedBadges: 1,
      scoreRank: null,
      totalCrews: 2,
    },
  };
}

const PREVIEW_DIRECTORY: CrewDirectoryData = {
  entries: [
    previewEntry("preview-crew-a", "데모 러닝클럽", "#2563eb", "경기", "오산시", 24, 412.5, 88),
    previewEntry("preview-crew-b", "샘플 마라톤 크루", "#059669", "서울", "송파구", 41, 736.2, 76),
  ],
  seasonName: "2027 1분기 크루대항전",
  seasonCrewCount: 2,
  windowDays: 28,
};

export default async function CrewlessOnboardingPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string }>;
}) {
  if (process.env.VERCEL_ENV === "production") notFound();
  const sp = await searchParams;
  const pending = sp.state === "pending";

  const cardStats = cardUnlockStats({
    badges: [],
    monthKm: 0,
    pbFull: null,
    totalKm: 0,
    totalRuns: 0,
    attendanceCount: 0,
  });
  const cardCustomization = resolveCardCustomization(parseCardCustomization(null), cardStats);

  return (
    <div data-testid="crewless-onboarding-preview" data-preview-state={pending ? "pending" : "solo"}>
      <p className="mb-3 text-[10.5px] font-extrabold text-blue-600">
        미리보기 · QA 전용 ({pending ? "가입 승인 대기" : "무소속 신규 가입"})
      </p>
      <CrewlessHome
        memberName="무소속 러너"
        memberStatus={pending ? "pending" : "approved"}
        pendingCrewName={pending ? "데모 러닝클럽" : null}
        applications={[]}
        directory={PREVIEW_DIRECTORY}
        myCard={
          <MemberCard
            testIdPrefix="home-my-card"
            memberId="preview-member"
            name="무소속 러너"
            avatarUrl={null}
            coverPhotoUrl={null}
            bio={null}
            instagramHandle={null}
            roleLabel={null}
            team={null}
            featuredPb={{ label: "PB", value: null, detail: null }}
            monthKm={0}
            todayKm={0}
            todayCount={0}
            garminConnected={false}
            vdot={null}
            badges={[]}
            cardCustomization={cardCustomization}
            crew={null}
            defaultShoe={null}
            social={{ likeCount: 0, likedByMe: false, subscriberCount: 0 }}
            settings={{
              recordsPublic: true,
              garmin: { connected: false, connectedAt: null },
              suunto: { configured: false, connected: false, username: null, connectedAt: null },
              coros: { configured: false, connected: false, connectedAt: null },
              cardStats,
              ddayRaces: [],
            }}
            coverUploadHref="/account#cover-photo"
            vdotHref="/pace"
          />
        }
      />
    </div>
  );
}
