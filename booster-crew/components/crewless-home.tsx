"use client";

import type { ReactNode } from "react";

import { CrewlessCrewCard } from "@/components/crewless-crew-card";
import { HomeDualCarousel } from "@/components/home-dual-carousel";
import { HomeScheduleRaceSlider } from "@/components/home-schedule-race-slider";
import { useI18n } from "@/components/i18n/locale-provider";
import type { HomeRaceItem } from "@/lib/home-races";
import type { HomeWeeklyScheduleModel } from "@/lib/home-weekly-schedule";
import type { MyJoinApplicationItem } from "@/lib/join-requests";

/**
 * 무소속·승인 대기 회원의 /home 첫 화면
 *
 *  1) 상단 카드 캐러셀 — 첫 카드 = MY CARD(본인 이름·프로필·⚙ 꾸미기), 옆으로 넘기면 =
 *     빈 MY CREW CARD + 무소속 러너 + 📮 내 가입 신청 현황(크루 코드 입력)
 *     ("아직 소속 크루가 없어요" + [🏟️ 광장에서 크루 탐색] + [+ 크루 생성])
 *  2) 그 아래 — 크루원 홈과 같은 「이번 주 훈련 스케줄 ↔ 내가 참가신청한 대회」 좌우 스와이프 2장
 *     (크루 디렉터리 목록은 /home 에 두지 않는다 — 광장에서 크루 검색)
 */
export function CrewlessHome({
  memberStatus,
  pendingCrewName,
  applications,
  myCard,
  weekly,
  races,
}: {
  memberStatus: "pending" | "approved" | "rejected";
  pendingCrewName: string | null;
  applications: MyJoinApplicationItem[];
  /** 서버에서 내려 주는 MY CARD (MemberCard · ⚙ 내 카드 설정 포함) */
  myCard: ReactNode;
  /** 이번 주 훈련 스케줄 모델 (플랜 없으면 empty · 토 18:00 KST 공개 게이트 준수) */
  weekly: HomeWeeklyScheduleModel;
  /** 내가 참가신청한 대회 목록 */
  races: HomeRaceItem[];
}) {
  const { m } = useI18n();
  const hm = m.home;

  return (
    <div className="space-y-5">
      {/* 상단 — MY CARD(첫 카드) ↔ 빈 MY CREW CARD + 무소속 러너 + 내 가입 신청 현황(옆으로 넘기면) */}
      <HomeDualCarousel
        myCard={myCard}
        crewCards={[
          {
            id: "nocrew",
            name: hm.clCrewCardLabel,
            label: hm.carNoCrewCard,
            node: (
              <CrewlessCrewCard
                memberStatus={memberStatus}
                pendingCrewName={pendingCrewName}
                applications={applications}
              />
            ),
          },
        ]}
      />

      {/* 하단 — 크루원 홈과 동일한 2장 슬라이드: ① 이번 주 주간 스케줄(기본) ↔ ② 내가 참가신청한 대회 */}
      <HomeScheduleRaceSlider weekly={weekly} races={races} />
    </div>
  );
}
