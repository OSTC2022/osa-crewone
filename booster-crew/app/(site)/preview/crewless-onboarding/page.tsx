import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CrewlessHome } from "@/components/crewless-home";
import { MemberCard } from "@/components/member-card";
import { cardUnlockStats, parseCardCustomization, resolveCardCustomization } from "@/lib/card-custom";
import { buildHomeRaces } from "@/lib/home-races";
import type { HomeWeeklyScheduleModel } from "@/lib/home-weekly-schedule";
import { getRequestLocale } from "@/lib/i18n/server";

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
 *         + 무소속 러너 + 📮 내 가입 신청 현황(크루 코드 입력)
 *      2) 하단 — 크루원 홈과 같은 「이번 주 훈련 스케줄 ↔ 내가 참가신청한 대회」 2장 슬라이드
 *  · ?state=pending 이면 가입 승인 대기 회원 변형
 */

const PREVIEW_TODAY = "2027-01-01";

/** 슬라이드 1번 — 아직 플랜이 없는 상태(empty: 안내 + [주간 러닝 스케줄 만들기] → /my-plan/create) */
const PREVIEW_WEEKLY: HomeWeeklyScheduleModel = { state: "empty" };

export default async function CrewlessOnboardingPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string }>;
}) {
  if (process.env.VERCEL_ENV === "production") notFound();
  const sp = await searchParams;
  const pending = sp.state === "pending";
  const locale = await getRequestLocale();

  const cardStats = cardUnlockStats({
    badges: [],
    monthKm: 0,
    pbFull: null,
    totalKm: 0,
    totalRuns: 0,
    attendanceCount: 0,
  });
  const cardCustomization = resolveCardCustomization(parseCardCustomization(null), cardStats);

  // 슬라이드 2번 — 내가 참가신청한 대회 (중립 예시 1건, 실제 대회·회원 아님)
  const previewRaces = buildHomeRaces({
    today: PREVIEW_TODAY,
    season: null,
    signups: [
      {
        eventId: "preview-race-1",
        distances: ["half"],
        event: {
          id: "preview-race-1",
          title: locale === "en" ? "Demo Marathon" : "데모 마라톤",
          event_date: "2027-03-21",
          location_label: locale === "en" ? "Osan Lake Park" : "오산 호수공원",
          region: locale === "en" ? "Gyeonggi" : "경기",
          distances: ["half"],
          status: "open",
          detail_url: null,
          homepage_url: null,
          registration_url: null,
          notes: null,
          custom_labels: null,
          is_hidden: false,
        },
      },
    ],
    officialRecords: [],
    maxItems: 5,
    locale,
  });

  return (
    <div data-testid="crewless-onboarding-preview" data-preview-state={pending ? "pending" : "solo"}>
      <p className="mb-3 text-[10.5px] font-extrabold text-blue-600">
        미리보기 · QA 전용 ({pending ? "가입 승인 대기" : "무소속 신규 가입"})
      </p>
      <CrewlessHome
        memberStatus={pending ? "pending" : "approved"}
        pendingCrewName={pending ? "데모 러닝클럽" : null}
        applications={[]}
        weekly={PREVIEW_WEEKLY}
        races={previewRaces}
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
