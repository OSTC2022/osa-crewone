import { cookies } from "next/headers";

import { SiteNav } from "@/components/site-nav";
import { loadPlanNavStateForMember } from "@/lib/assigned-training-plans-server";
import { approvedMemberships, canCreateCrewNow, getSession, isCrewAdmin, isPendingCrewMember, isPlatformAdmin } from "@/lib/auth";
import { countMemberCrews } from "@/lib/crew-memberships";
import { COUNTRY_COOKIE, normalizeCountryCode } from "@/lib/i18n/countries";
import { todayKstDateKey } from "@/lib/kst";
import { getSellerByMember } from "@/lib/seller-server";
import { getUnreadNotificationCount } from "@/lib/social";
import { getDb } from "@/lib/supabase";

export async function SiteHeader() {
  const session = await getSession();
  // 🌐 공개 헤더 지구본 국가 스위처 초기값 — 쿠키(crewone_country) 기준(없으면 KR)
  const initialCountry = normalizeCountryCode((await cookies()).get(COUNTRY_COOKIE)?.value);
  const member = session?.member ?? null;
  const crew = session?.crew ?? null;
  // 소속 크루(최대 2개) 전환 메뉴용
  const crews = approvedMemberships(session).map((m) => ({
    id: m.crewId,
    name: m.crew.name,
    color: m.crew.color,
    role: m.role,
    isPrimary: m.isPrimary,
    isCompetitionCrew: m.isCompetitionCrew,
  }));
  // 헤더 우측 경량 조회 4가지를 병렬로 — 종(🔔) 미읽음 count · 소속 크루 수 · 판매자 여부 · 오늘의 훈련 불 상태
  const [unreadCount, crewCount, seller, planNavState] = member
    ? await Promise.all([
        getUnreadNotificationCount(member.id),
        countMemberCrews(member.id).catch(() => session?.memberships.length ?? 0),
        getSellerByMember(member.id).catch(() => null),
        loadPlanNavStateForMember(getDb(), member.id, todayKstDateKey(), { isAdmin: isPlatformAdmin(member) }).catch(() => null),
      ])
    : [0, 0, null, null];
  const canCreateCrew = canCreateCrewNow(session, crewCount);
  // 스토어 판매자 지정 여부 — 활성 판매자면 메뉴·프로필에 🏪 판매자 센터 링크 자동 노출
  const isSeller = Boolean(seller && seller.status === "active");

  return (
    <SiteNav
      isLoggedIn={Boolean(member)}
      pendingCrew={isPendingCrewMember(session)}
      crewId={crew?.id ?? null}
      isCrewAdmin={isCrewAdmin(member) || isPlatformAdmin(member)}
      isPlatformAdmin={isPlatformAdmin(member)}
      memberName={member?.name ?? ""}
      crewName={crew?.name ?? ""}
      unreadCount={unreadCount}
      crews={crews}
      activeCrewId={crew?.id ?? null}
      canCreateCrew={canCreateCrew}
      isSeller={isSeller}
      planNavState={planNavState}
      country={initialCountry}
    />
  );
}
