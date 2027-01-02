import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PostDetail } from "@/components/post-detail";
import Link from "next/link";

import { getSession, isCrewManagerOrAdmin, isPendingCrewMember, sessionMemberForCrew } from "@/lib/auth";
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
  return { title: gt.metaPost };
}

export default async function RoomPostPage({
  params,
}: {
  params: Promise<{ id: string; postId: string }>;
}) {
  const { id, postId } = await params;
  const db = getDb();
  const [{ data: crewData }, session] = await Promise.all([
    db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("id", id).maybeSingle(),
    getSession(),
  ]);
  if (!crewData) notFound();
  const crew = crewData as CrewRow;

  const detail = await getCrewPostDetail(postId, session?.member.id ?? null);
  if (!detail || detail.post.crew_id !== crew.id) notFound();

  if (!session) redirect(`/login?next=${encodeURIComponent(`/crews/${crew.id}/room/${postId}`)}`);
  if (isPendingCrewMember(session) && session.crew?.id === crew.id) redirect("/home");
  const scoped = sessionMemberForCrew(session, crew.id);
  if (!scoped || (scoped.membership.joinStatus ?? "approved") !== "approved") {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">🔒 크루원 전용 공간입니다</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          <b className="text-slate-800">{crew.name}</b> 크루방 글은 이 크루의 크루원만 볼 수 있습니다.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {session ? (
            <Link href={`/crews/${crew.id}`} className="btn-ghost">
              크루 페이지로
            </Link>
          ) : (
            <Link href={`/login?next=${encodeURIComponent(`/crews/${crew.id}/room/${postId}`)}`} className="btn-primary">
              로그인 / 크루 합류
            </Link>
          )}
          <Link href="/lounge" className="btn-ghost">
            🏟️ 전체 광장 가기 →
          </Link>
        </div>
      </div>
    );
  }
  const canManage = isCrewManagerOrAdmin(scoped.member);
  // ⏰ 예약 대기 글은 크루장·운영진(및 총관리자)만 볼 수 있다 — 일반 크루원에게는 없는 글로 404
  const scheduledPending = isScheduledPostPending(detail.post.scheduled_at);
  if (scheduledPending && !canManage) notFound();
  const viewer = {
    memberId: session.member.id,
    name: session.member.name,
    isMember: true,
    isCrewAdmin: canManage,
  };

  return (
    <PostDetail
      crew={{ id: crew.id, name: crew.name, color: crew.color }}
      post={detail.post}
      author={detail.author}
      comments={detail.comments}
      likeCount={detail.likeCount}
      likedByMe={Boolean(viewer.memberId && detail.likedMemberIds.includes(viewer.memberId))}
      rsvps={detail.rsvps}
      viewer={viewer}
      scheduledPending={scheduledPending}
    />
  );
}
