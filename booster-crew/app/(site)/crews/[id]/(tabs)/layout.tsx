import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import { CrewRoomTabsShell } from "@/components/crew-room-tabs-shell";
import { CrewRoomSwipeArea } from "@/components/crew-room-swipe-area";
import { TabContentTransition } from "@/components/tab-content-transition";
import { approvedMemberships, getSession, isCrewAdmin, isPlatformAdmin, platformAdminViewerForCrew, sessionMemberForCrew } from "@/lib/auth";
import { getMembersByCrew } from "@/lib/data";
import { ROOM_TABS_TWO_ROW_COOKIE } from "@/lib/room-tabs";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * 크루방 공통 탭 레이아웃 — 크루방 · 주간 훈련표 · 챌린지 · 대회 일정(크루방 ?tab= 포함)이 공유한다.
 *  · 상단 메뉴 탭 줄을 페이지가 아니라 레이아웃에 한 번만 렌더 → 탭을 눌러 다녀도 메뉴 바가 다시 그려지지 않아
 *    위치·높이·가로 스크롤이 그대로 고정된다(네이티브 앱 상단 탭처럼).
 *  · 탭 바로 아래 본문(`children`)만 `TabContentTransition` 으로 살짝 떠오르며 바뀐다.
 *  · 1줄/2줄 설정은 쿠키로 서버에서 읽어 첫 HTML부터 같은 높이로 그린다(하이드레이션 뒤 높이 튐 없음).
 */
export default async function CrewTabsLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const db = getDb();
  const [{ data: crewData }, session, cookieStore] = await Promise.all([
    db.from("crews").select("id, name, room_tab_order, avatar_url").eq("id", id).maybeSingle(),
    getSession(),
    cookies(),
  ]);
  if (!crewData) notFound();
  const crew = crewData as Pick<CrewRow, "id" | "name" | "room_tab_order" | "avatar_url">;

  // 비로그인·가입 대기·미가입은 탭 없이 페이지의 안내 화면을 그대로 보여 준다(각 페이지가 로그인 안내/차단 담당)
  if (!session) return <>{children}</>;
  const scoped = sessionMemberForCrew(session, crew.id);
  const approvedScoped = scoped && (scoped.membership.joinStatus ?? "approved") === "approved" ? scoped : null;
  // 플랫폼 총관리자는 소속이 아닌 크루도 탭을 보고 관리할 수 있다
  const viewer = approvedScoped?.member ?? platformAdminViewerForCrew(session, crew.id);
  if (!viewer) return <>{children}</>;
  const canManage = isCrewAdmin(viewer) || isPlatformAdmin(viewer);
  const switchCrews = approvedMemberships(session).map((m) => ({
    id: m.crewId,
    name: m.crew.name,
    color: m.crew.color,
    avatarUrl: m.crew.avatar_url ?? null,
    role: m.role,
    isPrimary: m.isPrimary,
    isCompetitionCrew: m.isCompetitionCrew,
  }));
  const members = await getMembersByCrew(crew.id).catch(() => []);
  const initialTwoRow = cookieStore.get(ROOM_TABS_TWO_ROW_COOKIE)?.value === "2";

  return (
    <div className="space-y-5">
      <CrewRoomTabsShell
        crewId={crew.id}
        canManage={canManage}
        memberCount={members.length}
        tabOrder={crew.room_tab_order}
        switchCrews={switchCrews}
        activeCrewId={crew.id}
        initialTwoRow={initialTwoRow}
      />
      {/* 본문 좌우 스와이프 — 상단 메뉴바와 같은 순서(room_tab_order)대로 다음/이전 메뉴 탭으로 넘긴다(양 끝 순환) */}
      <CrewRoomSwipeArea crewId={crew.id} tabOrder={crew.room_tab_order}>
        <TabContentTransition>{children}</TabContentTransition>
      </CrewRoomSwipeArea>
    </div>
  );
}
