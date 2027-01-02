import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { PostForm } from "@/components/post-form";
import { getSession, isCrewManagerOrAdmin, isPendingCrewMember, sessionMemberForCrew } from "@/lib/auth";
import { isRoomCategory } from "@/lib/room";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const gt = getMessages(await getRequestLocale()).crewGate;
  return { title: gt.metaNewPost };
}

export default async function RoomPostNewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ category?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const db = getDb();
  const { data: crewData } = await db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("id", id).maybeSingle();
  if (!crewData) notFound();
  const crew = crewData as CrewRow;

  const session = await getSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/crews/${crew.id}/room/new`)}`);
  if (isPendingCrewMember(session) && session.crew?.id === crew.id) redirect("/home");
  const scoped = sessionMemberForCrew(session, crew.id);
  if (!scoped || (scoped.membership.joinStatus ?? "approved") !== "approved") {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">이 크루의 크루원만 글을 쓸 수 있습니다</h1>
        <p className="mt-2 text-[13px] text-slate-500">
          크루 코드로 {crew.name}에 합류하면 공지·정기런·훈련인증 글을 쓸 수 있습니다.
        </p>
        <Link href={`/crews/${crew.id}/room`} className="btn-primary mt-5">
          크루방으로 돌아가기
        </Link>
      </div>
    );
  }

  const canManage = isCrewManagerOrAdmin(scoped.member);
  return (
    <PostForm
      mode="create"
      crewId={crew.id}
      crewName={crew.name}
      crewColor={crew.color}
      canNotice={canManage}
      canSchedule={canManage}
      initialCategory={isRoomCategory(sp.category) ? sp.category : undefined}
    />
  );
}
