import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { RoomUnifiedHeader } from "@/components/room-unified-header";
import { parseCrewCardCustomization } from "@/lib/crew-card-custom";
import type { CrewDirectoryEntry } from "@/lib/crew-directory";
import type { CrewBadgeStats } from "@/lib/crew-badges";
import {
  DEFAULT_ROOM_TAB_ORDER,
  isRoomTabKey,
  normalizeRoomTabOrder,
  roomTabLabel,
  type RoomTabKey,
} from "@/lib/room-tabs";
import type { RoomHeroExtras } from "@/lib/room-hero";

import { RoomSwipePreview } from "./room-swipe-preview";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "크루방 메뉴 스와이프 · 카드 3장 슬라이드 미리보기 · CrewOne",
  robots: { index: false, follow: false },
};

/**
 * /preview/room-swipe — QA·E2E 전용 결정론 미리보기 (실DB·실회원 데이터 0)
 *  · Vercel production(VERCEL_ENV=production)에서는 404 — CI(로컬 next start)·개발에서만 열린다.
 *  · 실제 크루방 구성요소를 그대로 렌더한다:
 *      - 상단 메뉴 칩(저장된 순서 그대로) + CrewRoomSwipeArea(본문 좌우 스와이프 · 양 끝 순환 · 안쪽 가로 스크롤 가드)
 *      - 크루방(ranking) 탭 본문: 실제 RoomUnifiedHeader(MY CREW CARD) — 하단은 마일리지 → 출석 → 크루 메인 대회 3장 슬라이드
 *  · ?tab=<RoomTabKey>  → 처음 활성 메뉴 (기본: 순서의 첫 탭 = 크루방)
 *  · ?order=alt         → 크루장이 순서를 바꿔 저장한 상태(크루방 → 주간 훈련표 → 캘린더 → 챌린지 → 게시판 → 대회 일정 → 투표 → 멤버 → 마일리지)
 *  · ?empty=1           → 이달 출석 0회 · 고정된 메인 대회 없음(빈 상태 문구 검증)
 */

/** 크루장이 순서 편집으로 저장한 예시 — 화면 스크린샷 순서(크루방·주간 훈련표·캘린더·챌린지·게시판…) */
const ALT_ORDER: RoomTabKey[] = [
  "ranking",
  "training",
  "calendar",
  "challenge",
  "board",
  "marathon",
  "votes",
  "members",
  "mileage",
];

const PREVIEW_CREW_ID = "preview-crew";

function previewEntry(): CrewDirectoryEntry {
  return {
    id: PREVIEW_CREW_ID,
    name: "부스터 러닝크루",
    tagline: "오산을 달리는 부스터 러닝크루",
    color: "#2563eb",
    avatarUrl: null,
    coverImageUrl: null,
    memberAvatars: [],
    instagramHandle: null,
    region: "경기 오산시",
    regionCity: "오산시",
    mainSpot: null,
    extraRegions: [],
    description: null,
    regularRunInfo: null,
    acceptingMembers: true,
    borderStyle: "gold",
    fontStyle: "default",
    borderClass: "crew-card--gold",
    fontClass: "",
    cardCustomization: parseCrewCardCustomization(null),
    memberCount: 22,
    recentRunCount: 0,
    recentKm: 0,
    recentPostCount: 0,
    recentRsvpCount: 0,
    score: 1604,
    breakdown: { members: 0, runs: 0, km: 0, posts: 0, rsvps: 0 },
    seasonTotalKm: null,
    seasonAvgPerMemberKm: null,
    seasonRank: null,
    monthlyKm: 61,
    monthlyTargetKm: 100,
    monthlyTargetIsCustom: true,
    sub3Count: 3,
    badges: [],
    dday: null,
    emblemFrame: null,
    emblemStats: {
      memberCount: 22,
      totalKm: 1604,
      regularRunCount: 12,
      attendanceCount: 30,
      earnedBadges: 6,
      scoreRank: 1,
      totalCrews: 13,
    },
  };
}

function previewHero(empty: boolean): RoomHeroExtras {
  return {
    coverImageUrl: null,
    regionRank: 1,
    regionCrewCount: 4,
    nationalRank: 1,
    nationalCrewCount: 13,
    monthlyAttendanceCount: empty ? 0 : 12,
    monthlyAttendanceMemberCount: empty ? 0 : 8,
    mainRaces: empty
      ? []
      : [
          {
            id: "race-1",
            title: "여수해양마라톤",
            eventDate: "2027-01-10",
            dateShort: "01.10",
            weekdayLabel: "일",
            daysUntil: 8,
            ddayLabel: "D-8",
            locationLabel: "여수",
          },
          {
            id: "race-2",
            title: "오산독산성 전국하프마라톤",
            eventDate: "2027-03-21",
            dateShort: "03.21",
            weekdayLabel: "일",
            daysUntil: 78,
            ddayLabel: "D-78",
            locationLabel: "오산",
          },
          {
            id: "race-3",
            title: "서울국제마라톤",
            eventDate: "2027-03-28",
            dateShort: "03.28",
            weekdayLabel: "일",
            daysUntil: 85,
            ddayLabel: "D-85",
            locationLabel: "서울",
          },
        ],
    memberBadgeTotal: 77,
    nextRegularRun: null,
    todayRunnerCount: 1,
    memberAvatars: [],
  };
}

const PREVIEW_BADGE_STATS: CrewBadgeStats = {
  memberCount: 22,
  monthlyKm: 61,
  totalKm: 1604,
  maxRaceTogether: 0,
  maxRaceTogetherLabel: null,
  sub3Count: 3,
  regularRunCount: 12,
  attendanceCount: 30,
  postCount: 0,
  seasonParticipated: false,
  seasonCount: 0,
  bestSeasonRank: null,
  top3Count: 0,
  championCount: 0,
};

export default async function RoomSwipePreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; order?: string; empty?: string }>;
}) {
  if (process.env.VERCEL_ENV === "production") notFound();
  const sp = await searchParams;
  const order = sp.order === "alt" ? normalizeRoomTabOrder(ALT_ORDER) : normalizeRoomTabOrder(null);
  const activeKey: RoomTabKey = isRoomTabKey(sp.tab) && order.includes(sp.tab) ? sp.tab : order[0];
  const empty = sp.empty === "1";
  const labels: Record<string, string> = {};
  for (const key of DEFAULT_ROOM_TAB_ORDER) labels[key] = roomTabLabel(key, 22);

  const entry = previewEntry();
  const hero = previewHero(empty);

  let content: React.ReactNode;
  if (activeKey === "ranking") {
    content = await RoomUnifiedHeader({
      entry,
      crew: { id: PREVIEW_CREW_ID, name: entry.name, invite_code: "PREVIEW", approval_status: "approved" },
      windowDays: 30,
      pending: false,
      hero,
      crewBadges: [],
      crewBadgeStats: PREVIEW_BADGE_STATS,
      canManage: false,
      isCompetitionCrew: true,
      // 미리보기·E2E 는 기존처럼 전체 카드(하단 3장 슬라이드)가 바로 보이는 펼칀 상태로 시작한다
      defaultExpanded: true,
    });
  } else if (activeKey === "board") {
    // 게시판 탭 — 안쪽에 가로 스크롤 스트립을 두어 "안쪽 가로 스와이프는 바깥 메뉴를 넘기지 않는다"를 검증한다
    content = (
      <section
        data-testid="room-swipe-tab-panel"
        data-tab={activeKey}
        className="panel space-y-3 p-4"
      >
        <h2 className="text-lg font-extrabold text-slate-900">{roomTabLabel("board")}</h2>
        <p className="text-[13px] text-slate-500">게시판 미리보기 — 안쪽 가로 스크롤 스트립을 좌우로 밀어도 메뉴는 그대로여야 합니다.</p>
        <div
          data-testid="preview-horizontal-strip"
          className="flex gap-2 overflow-x-auto rounded-xl border border-sky-100 bg-sky-50/50 p-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="flex h-16 w-36 shrink-0 items-center justify-center rounded-lg border border-sky-200 bg-white text-[12px] font-bold text-slate-500"
            >
              가로 카드 {i + 1}
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-sky-100 bg-white p-3 text-[13px] text-slate-600">
          <Link href={`/preview/room-swipe?tab=ranking`} className="font-bold text-blue-700">
            ← 크루방으로
          </Link>
        </div>
      </section>
    );
  } else {
    content = (
      <section data-testid="room-swipe-tab-panel" data-tab={activeKey} className="panel p-5">
        <div className="text-[11px] font-bold tracking-wide text-blue-600 uppercase">PREVIEW TAB</div>
        <h2 className="mt-1 text-lg font-extrabold text-slate-900">{roomTabLabel(activeKey, 22)}</h2>
        <p className="mt-1 text-[13px] text-slate-500">
          상단 메뉴 순서 그대로 좌우 스와이프하면 이 본문이 다음·이전 메뉴로 넘어갑니다(양 끝 순환).
        </p>
        <div className="mt-4 flex h-48 items-center justify-center rounded-2xl border border-dashed border-sky-200 bg-sky-50/40 text-[13px] font-bold text-slate-400">
          {roomTabLabel(activeKey, 22)} 본문 영역
        </div>
      </section>
    );
  }

  const querySuffix = [sp.order === "alt" ? "order=alt" : "", empty ? "empty=1" : ""].filter(Boolean).join("&");

  return (
    <div
      data-testid="room-swipe-preview-page"
      data-active-tab={activeKey}
      data-order-alt={sp.order === "alt" ? "1" : "0"}
      data-empty={empty ? "1" : "0"}
    >
      <RoomSwipePreview order={order} activeKey={activeKey} labels={labels} querySuffix={querySuffix}>
        {content}
      </RoomSwipePreview>
    </div>
  );
}
