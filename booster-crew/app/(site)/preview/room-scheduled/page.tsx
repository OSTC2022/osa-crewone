import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PostForm } from "@/components/post-form";
import { RoomBoardList } from "@/components/room-board-list";
import type { RoomPostSummary } from "@/lib/room";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "크루방 예약 발행 미리보기 · CrewOne",
  robots: { index: false, follow: false },
};

/**
 * /preview/room-scheduled — QA·E2E 전용 결정론 미리보기 (실DB·실회원 데이터 0)
 *  · Vercel production(VERCEL_ENV=production)에서는 404 — CI(로컬 next start)·개발에서만 열린다.
 *  · 실제 컴포넌트를 그대로 렌더한다:
 *      - ?view=form (기본) : 크루장·운영진 글쓰기 — `예약 발행` 토글 ON + 날짜·시간 선택기(KST)
 *      - ?view=board       : 크루장·운영진 게시판 — 예약 대기 글 상단 `⏰ 예약됨 · 1월 5일 (화) 09:00` 배지
 *  · 예시 데이터는 모두 중립 예시(실제 크루·회원 아님)이며, 예약 시각은 2027-01-05 09:00 KST 로 고정한다.
 */

const PREVIEW_CREW_ID = "preview-crew";
const PREVIEW_CREW_NAME = "데모 러닝크루";
const PREVIEW_CREW_COLOR = "#2563eb";
const PREVIEW_MEMBER = "preview-member-1";
const PREVIEW_AUTHOR = "preview-member-2";

/** 2027-01-05 09:00 KST = 2027-01-05T00:00:00Z (화요일) */
const PENDING_ISO = "2027-01-05T00:00:00.000Z";
const PUBLISHED_ISO = "2027-01-01T01:00:00.000Z";
const PUBLISHED_ISO_2 = "2026-12-30T05:30:00.000Z";

function previewPost(overrides: Partial<RoomPostSummary> & Pick<RoomPostSummary, "id" | "title" | "category">): RoomPostSummary {
  return {
    id: overrides.id,
    crew_id: PREVIEW_CREW_ID,
    author_id: PREVIEW_AUTHOR,
    category: overrides.category,
    title: overrides.title,
    content: overrides.content ?? "예시 내용입니다. 실제 크루·회원과 관계없는 미리보기용 데이터입니다.",
    pinned: overrides.pinned ?? false,
    pin_order: overrides.pin_order ?? 0,
    images: overrides.images ?? [],
    meetup_at: overrides.meetup_at ?? null,
    meetup_place: overrides.meetup_place ?? null,
    meetup_pace: overrides.meetup_pace ?? null,
    meetup_capacity: overrides.meetup_capacity ?? null,
    course_km: overrides.course_km ?? null,
    scheduled_at: overrides.scheduled_at ?? null,
    created_at: overrides.created_at ?? PUBLISHED_ISO_2,
    updated_at: overrides.updated_at ?? overrides.created_at ?? PUBLISHED_ISO_2,
    authorName: overrides.authorName ?? "운영진",
    authorAvatarUrl: null,
    commentCount: overrides.commentCount ?? 0,
    likeCount: overrides.likeCount ?? 0,
    rsvpCount: overrides.rsvpCount ?? 0,
    scheduledPending: overrides.scheduledPending ?? false,
  };
}

const PREVIEW_POSTS: RoomPostSummary[] = [
  previewPost({
    id: "preview-scheduled-notice",
    category: "notice",
    title: "1월 첫 주 정기런 안내 (예약 공지)",
    content: "새해 첫 정기런 일정과 집결 장소를 안내드립니다.",
    pinned: true,
    scheduled_at: PENDING_ISO,
    scheduledPending: true,
    created_at: PUBLISHED_ISO,
    updated_at: PUBLISHED_ISO,
    commentCount: 2,
  }),
  previewPost({
    id: "preview-scheduled-free",
    category: "free",
    title: "이번 주 훈련 후기 이벤트 공지",
    content: "훈련 인증을 남겨 주신 분들께 소소한 선물을 준비했어요.",
    scheduled_at: PENDING_ISO,
    scheduledPending: true,
    created_at: PUBLISHED_ISO,
    updated_at: PUBLISHED_ISO,
    likeCount: 3,
  }),
  previewPost({
    id: "preview-pinned",
    category: "notice",
    title: "크루 필독 안내",
    pinned: true,
    pin_order: 0,
    created_at: PUBLISHED_ISO,
    updated_at: PUBLISHED_ISO,
    commentCount: 4,
    likeCount: 11,
  }),
  previewPost({
    id: "preview-regular-run",
    category: "regular",
    title: "토요일 정기런 — 호수공원 8K",
    meetup_at: "2027-01-09T07:00:00+09:00",
    meetup_place: "호수공원 주차장 앞",
    meetup_pace: "5:30~6:30/km 자유",
    meetup_capacity: 20,
    rsvpCount: 12,
    created_at: PUBLISHED_ISO_2,
    updated_at: PUBLISHED_ISO_2,
    likeCount: 5,
  }),
  previewPost({
    id: "preview-free",
    category: "free",
    title: "오늘 아침 러닝 후기",
    created_at: PUBLISHED_ISO_2,
    updated_at: PUBLISHED_ISO_2,
    likeCount: 2,
  }),
];

export default async function RoomScheduledPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  if (process.env.VERCEL_ENV === "production") notFound();
  const sp = await searchParams;
  const view = sp.view === "board" ? "board" : "form";

  return (
    <div className="space-y-4" data-testid="room-scheduled-preview" data-preview-view={view}>
      <section className="panel p-3.5">
        <p className="text-[10.5px] font-extrabold text-blue-600">미리보기 · QA 전용</p>
        <h1 className="mt-0.5 text-[15px] font-extrabold tracking-tight text-slate-900">
          {view === "board" ? "크루장·운영진 게시판 — ⏰ 예약됨 배지" : "크루장·운영진 글쓰기 — ⏰ 예약 발행"}
        </h1>
      </section>

      {view === "board" ? (
        <RoomBoardList
          posts={PREVIEW_POSTS}
          crewId={PREVIEW_CREW_ID}
          base={`/crews/${PREVIEW_CREW_ID}/room`}
          canManage
          isMember
          viewerId={PREVIEW_MEMBER}
        />
      ) : (
        <PostForm
          mode="create"
          crewId={PREVIEW_CREW_ID}
          crewName={PREVIEW_CREW_NAME}
          crewColor={PREVIEW_CREW_COLOR}
          canNotice
          canSchedule
          initialCategory="notice"
          initial={{
            category: "notice",
            title: "1월 첫 주 정기런 안내",
            content: "새해 첫 정기런 일정과 집결 장소를 안내드립니다.",
            pinned: true,
            scheduledAt: "2027-01-05T09:00",
          }}
        />
      )}
    </div>
  );
}
