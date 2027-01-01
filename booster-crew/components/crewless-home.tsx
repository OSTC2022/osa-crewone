"use client";

import type { ReactNode } from "react";

import { CrewlessCrewCard } from "@/components/crewless-crew-card";
import { CrewlessSlides } from "@/components/crewless-slides";
import { HomeDualCarousel } from "@/components/home-dual-carousel";
import { useI18n } from "@/components/i18n/locale-provider";
import type { CrewDirectoryData } from "@/lib/crew-directory";
import type { MyJoinApplicationItem } from "@/lib/join-requests";

/**
 * 무소속·승인 대기 회원의 /home 첫 화면
 *
 *  1) 상단 카드 캐러셀 — 첫 카드 = MY CARD(본인 이름·프로필·⚙ 꾸미기), 옆으로 넘기면 = 빈 MY CREW CARD
 *     ("아직 소속 크루가 없어요" + [🏟️ 광장에서 크루 탐색] + [+ 크루 생성])
 *  2) 그 아래 좌우 스와이프 2장 — 「무소속 러너 + 내 가입 신청 현황」 통합 카드 ↔ 「지역별 인기 크루」
 */
export function CrewlessHome({
  memberName,
  memberStatus,
  pendingCrewName,
  applications,
  directory,
  myCard,
}: {
  memberName: string;
  memberStatus: "pending" | "approved" | "rejected";
  pendingCrewName: string | null;
  applications: MyJoinApplicationItem[];
  directory: CrewDirectoryData;
  /** 서버에서 내려 주는 MY CARD (MemberCard · ⚙ 내 카드 설정 포함) */
  myCard: ReactNode;
}) {
  const { m } = useI18n();
  const hm = m.home;

  return (
    <div className="space-y-5">
      {/* 상단 — MY CARD(첫 카드) ↔ 빈 MY CREW CARD(옆으로 넘기면) */}
      <HomeDualCarousel
        myCard={myCard}
        crewCards={[
          {
            id: "nocrew",
            name: hm.clCrewCardLabel,
            label: hm.carNoCrewCard,
            node: <CrewlessCrewCard memberStatus={memberStatus} pendingCrewName={pendingCrewName} />,
          },
        ]}
      />

      {/* 좌우 스와이프 2장 — 무소속 러너+가입 신청 현황 통합 카드 ↔ 지역별 인기 크루 */}
      <CrewlessSlides
        memberName={memberName}
        memberStatus={memberStatus}
        pendingCrewName={pendingCrewName}
        applications={applications}
        directory={directory}
      />
    </div>
  );
}
