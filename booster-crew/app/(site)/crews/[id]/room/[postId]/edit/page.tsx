import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { PostForm } from "@/components/post-form";
import { getSession, isCrewManagerOrAdmin, isPendingCrewMember, sessionMemberForCrew } from "@/lib/auth";
import { isoToKstLocalInput } from "@/lib/room";
import { getCrewPostDetail } from "@/lib/room-data";
import { isScheduledPostPending } from "@/lib/room-schedule";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const gt = getMessages(await getRequestLocale()).crewGate;
  return { title: gt.metaEditPost };
}

export default async function RoomPostEditPage({
  params,
}: {
  params: Promise<{ id: string; postId: string }>;
}) {
  const { id, postId } = await params;
  const db = getDb();
  const { data: crewData } = await db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("id", id).maybeSingle();
  if (!crewData) notFound();
  const crew = crewData as CrewRow;

  const detail = await getCrewPostDetail(postId);
  if (!detail || detail.post.crew_id !== crew.id) notFound();

  const session = await getSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/crews/${crew.id}/room/${postId}/edit`)}`);
  if (isPendingCrewMember(session) && session.crew?.id === crew.id) redirect("/home");
  const scoped = sessionMemberForCrew(session, crew.id);
  if (!scoped || (scoped.membership.joinStatus ?? "approved") !== "approved") {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">이 크루의 크루원만 글을 수정할 수 있습니다</h1>
        <Link href={`/crews/${crew.id}/room/${postId}`} className="btn-primary mt-5">
          글로 돌아가기
        </Link>
      </div>
    );
  }
  const admin = isCrewManagerOrAdmin(scoped.member);
  if (detail.post.author_id !== session.member.id && !admin) {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">작성자 또는 크루 운영진만 수정할 수 있습니다</h1>
        <Link href={`/crews/${crew.id}/room/${postId}`} className="btn-primary mt-5">
          글로 돌아가기
        </Link>
      </div>
    );
  }
  // ⏰ 예약 대기 글은 운영진만 수정할 수 있다(일반 크루원에게는 없는 글)
  if (isScheduledPostPending(detail.post.scheduled_at) && !admin) notFound();

  const post = detail.post;
  // 이미 공개된(예약 시각이 지난) 글은 예약 토글을 끈 상태로 연다 — 저장할 때 과거 시각으로 막히지 않게
  const pendingSchedule = isScheduledPostPending(post.scheduled_at);
  return (
    <PostForm
      mode="edit"
      crewId={crew.id}
      crewName={crew.name}
      crewColor={crew.color}
      postId={postId}
      canNotice={admin}
      canSchedule={admin}
      initial={{
        category: post.category,
        title: post.title,
        content: post.content,
        pinned: post.pinned,
        images: post.images ?? [],
        meetupAt: isoToKstLocalInput(post.meetup_at),
        meetupPlace: post.meetup_place ?? "",
        meetupPace: post.meetup_pace ?? "",
        meetupCapacity: post.meetup_capacity != null ? String(post.meetup_capacity) : "",
        courseKm: post.course_km != null ? String(post.course_km) : "",
        scheduledAt: pendingSchedule ? isoToKstLocalInput(post.scheduled_at) : "",
      }}
    />
  );
}
