import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CrewCalendarBoard } from "@/components/crew-calendar-board";
import { PublicCalendarRsvp } from "@/components/public-calendar-rsvp";
import {
  DEFAULT_CREW_DDAY_SETTING,
  type CrewCalendarEventItem,
  type CrewCalendarMonth,
  type CrewCalendarRaceItem,
  type CrewCalendarRegularItem,
} from "@/lib/crew-events";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "고무줄 달력 미리보기 · CrewOne",
  robots: { index: false, follow: false },
};

/**
 * /preview/calendar-elastic — QA·E2E 전용 결정론적 미리보기 (실DB·실회원 데이터 0)
 *  · Vercel production(VERCEL_ENV=production)에서는 404 — CI(로컬 next start)·개발에서만 열린다.
 *  · 고무줄 달력(드래그 리사이즈 핸들)을 실제 컴포넌트 그대로 렌더한다.
 *      - 기본: 크루 캘린더(components/crew-calendar-board.tsx)
 *      - ?surface=public: 공개 캘린더 /cal/{token}(components/public-calendar-rsvp.tsx)
 *  · 아래로 끌기 → 주(행) 높이 증가(제목 미리보기) · 위로 끌어 1주 접힘 · 경계 밖 러버밴드 · localStorage 기억
 *  · 샘플 이름·일정은 모두 가상(홍길동 등)이다.
 */

const PREVIEW_TODAY = "2027-01-02";
const PREVIEW_MONTH_KEY = "2027-01";

function previewEvent(n: number, over: Partial<CrewCalendarEventItem>): CrewCalendarEventItem {
  const dateKey = over.dateKey ?? "2027-01-02";
  return {
    id: `preview-event-${n}`,
    title: over.title ?? `샘플 일정 ${n}`,
    eventType: over.eventType ?? "훈련",
    dateKey,
    seriesDateKey: over.seriesDateKey ?? dateKey,
    startTime: over.startTime ?? null,
    location: over.location ?? null,
    memo: over.memo ?? null,
    isPinnedDday: over.isPinnedDday ?? false,
    isRegularRun: over.isRegularRun ?? false,
    recurrence: over.recurrence ?? "none",
    recurrenceUntil: over.recurrenceUntil ?? null,
    createdByName: over.createdByName ?? "홍길동",
    createdBy: "preview-member-1",
    guestRsvps: [],
    participation: null,
  };
}

function previewRegular(n: number, dateKey: string, time: string, summary: string): CrewCalendarRegularItem {
  return {
    id: `preview-regular-${n}`,
    dateKey,
    summary,
    time,
    location: "오산종합운동장",
    targetDistance: "10km",
    pace: "5'30\"/km",
    memo: null,
    guestRsvps: [],
  };
}

const PREVIEW_EVENTS: CrewCalendarEventItem[] = [
  previewEvent(1, { dateKey: "2027-01-02", title: "신년 인사 정모", eventType: "정모", startTime: "09:00", location: "오산종합운동장" }),
  previewEvent(2, { dateKey: "2027-01-02", title: "400m 인터벌 훈련", eventType: "훈련", startTime: "11:00", location: "트랙" }),
  previewEvent(3, { dateKey: "2027-01-02", title: "하남 야간 번개런", eventType: "번개", startTime: "20:00" }),
  previewEvent(4, { dateKey: "2027-01-05", title: "화요일 조깅 모임", eventType: "번개", startTime: "20:00" }),
  previewEvent(5, { dateKey: "2027-01-09", title: "LSD 20km 장거리", eventType: "훈련", startTime: "08:00", location: "오산천" }),
  previewEvent(6, { dateKey: "2027-01-12", title: "월간 훈련 점검", eventType: "정모", startTime: "19:30" }),
  previewEvent(7, { dateKey: "2027-01-16", title: "1월 정기 모임", eventType: "정모", startTime: "18:00", memo: "신년 목표 공유" }),
  previewEvent(8, { dateKey: "2027-01-19", title: "페어런 훈련", eventType: "훈련", startTime: "20:00" }),
  previewEvent(9, { dateKey: "2027-01-23", title: "토요 장거리런", eventType: "훈련", startTime: "07:30" }),
  previewEvent(10, { dateKey: "2027-01-24", title: "신년 10K 대회 출전", eventType: "대회", startTime: "09:00" }),
  previewEvent(11, { dateKey: "2027-01-27", title: "수요 인터벌", eventType: "훈련", startTime: "20:00" }),
  previewEvent(12, { dateKey: "2027-01-30", title: "1월 마무리 번개런", eventType: "번개", startTime: "08:00" }),
];

const PREVIEW_REGULAR_RUNS: CrewCalendarRegularItem[] = [
  previewRegular(1, "2027-01-02", "08:00", "정기런 · 10km"),
  previewRegular(2, "2027-01-06", "20:00", "정기런 · 8km"),
  previewRegular(3, "2027-01-09", "08:00", "정기런 · 15km"),
  previewRegular(4, "2027-01-13", "20:00", "정기런 · 8km"),
  previewRegular(5, "2027-01-16", "08:00", "정기런 · 12km"),
  previewRegular(6, "2027-01-20", "20:00", "정기런 · 8km"),
  previewRegular(7, "2027-01-23", "08:00", "정기런 · 18km"),
  previewRegular(8, "2027-01-27", "20:00", "정기런 · 10km"),
  previewRegular(9, "2027-01-30", "08:00", "정기런 · 12km"),
];

const PREVIEW_RACES: CrewCalendarRaceItem[] = [
  {
    id: "preview-race-1",
    title: "2027 신년 하프마라톤",
    dateKey: "2027-01-17",
    region: "경기",
    location: "수원종합운동장",
    distances: ["하프", "10km"],
    participants: [{ id: "preview-member-1", name: "홍길동", avatarUrl: null, distances: ["하프"] }],
    pinned: false,
    source: "crew",
  },
  {
    id: "preview-race-2",
    title: "2027 동탄 10K",
    dateKey: "2027-01-24",
    region: "경기",
    location: "동탄 호수공원",
    distances: ["10km"],
    participants: [],
    pinned: false,
    source: "signup",
  },
];

const PREVIEW_MONTH: CrewCalendarMonth = {
  crewId: "preview-crew-1",
  crewName: "원스텝 러닝크루",
  monthKey: PREVIEW_MONTH_KEY,
  from: "2026-12-27",
  to: "2027-02-07",
  todayKey: PREVIEW_TODAY,
  events: PREVIEW_EVENTS,
  races: PREVIEW_RACES,
  regularRuns: PREVIEW_REGULAR_RUNS,
  pinnedEventId: null,
  canManage: true,
  members: [
    { id: "preview-member-1", name: "홍길동", crew_role: "owner" },
    { id: "preview-member-2", name: "김철수", crew_role: "member" },
  ],
};

export default async function CalendarElasticPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ surface?: string }>;
}) {
  if (process.env.VERCEL_ENV === "production") notFound();
  const params = await searchParams;
  const surface = params.surface === "public" ? "public" : "board";

  return (
    <div className="space-y-4" data-testid="calendar-elastic-preview" data-surface={surface}>
      {surface === "public" ? (
        <PublicCalendarRsvp
          token="preview-token-000000000000"
          crewId={PREVIEW_MONTH.crewId}
          crewName={PREVIEW_MONTH.crewName ?? "크루"}
          initialTodayKey={PREVIEW_TODAY}
          initialEnabled
          initialItems={[]}
          initialMonth={PREVIEW_MONTH}
          initialSelectedDate={PREVIEW_TODAY}
          canManage={false}
          viewer={{
            mode: "guest",
            memberName: null,
            loginHref: "/preview/calendar-elastic?surface=public",
            signupHref: "/preview/calendar-elastic?surface=public",
            joinHref: "/preview/calendar-elastic?surface=public",
            selfHref: "/preview/calendar-elastic?surface=public",
            kakaoOAuthReady: false,
          }}
        />
      ) : (
        <CrewCalendarBoard
          initialMonth={PREVIEW_MONTH}
          initialDdaySetting={DEFAULT_CREW_DDAY_SETTING}
          initialDday={null}
          initialShareToken="preview-token-000000000000"
          initialSelectedDate={PREVIEW_TODAY}
        />
      )}
    </div>
  );
}
