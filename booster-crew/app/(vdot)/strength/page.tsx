import type { Metadata } from "next";

import { StrengthVideoLibraryView } from "@/components/strength-video-library";
import { getSession } from "@/lib/auth";
import { todayKstDateKey } from "@/lib/kst";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "보강운동 영상 보관함 · CrewOne",
  description: "러너 보강운동 실사 루프 영상 모음 — 부위별 필터·검색으로 찾아 보고 오늘 루틴에 바로 담기",
  robots: { index: false, follow: false },
};

/**
 * /strength — 보강운동 영상만 모아 둔 전용 보관함
 *  · 33종 라이브러리 중 실사 루프 영상이 등록된 운동을 2열 카드 그리드로 보여 준다.
 *  · 부위/카테고리 필터 칩 · 검색 · 카드 탭 → 자세 가이드 모달(영상 + 따라 하는 법 + 체크포인트)
 *  · 로그인 회원은 모달에서 「+ 오늘 루틴에 담기」 → localStorage(userId + 오늘 날짜) → /my-plan 오늘 루틴에 그대로 표시
 *  · 비로그인도 보관함 열람은 가능하고, 담기 버튼은 /login?next=/strength 로 안내한다. DB 쓰기 0.
 */
export default async function StrengthVideosPage() {
  const session = await getSession();
  return <StrengthVideoLibraryView memberId={session?.member.id ?? null} today={todayKstDateKey()} />;
}
