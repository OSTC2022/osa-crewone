import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { SharedMarathonBoard } from "@/components/shared-marathon-board";
import { approvedMemberships, getSession, isPendingCrewMember, sessionMemberForCrew } from "@/lib/auth";
import { loadSharedMarathonBundle } from "@/lib/shared-marathon-data";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const gt = getMessages(await getRequestLocale()).crewGate;
  return { title: gt.metaMarathon };
}

export default async function CrewMarathonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ event?: string }>;
}) {
  const gt = getMessages(await getRequestLocale()).crewGate;
  const { id } = await params;
  const sp = await searchParams;
  // 딥링크 — ?event={대회 id} 그 대회 카드로 바로 스크롤·강조
  const focusEventId = typeof sp.event === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(sp.event) ? sp.event : null;
  const db = getDb();
  // 크루 정보와 로그인 세션을 병렬 조회
  const [{ data: crewData }, session] = await Promise.all([
    db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("id", id).maybeSingle(),
    getSession(),
  ]);
  if (!crewData) notFound();
  const crew = crewData as CrewRow;

  if (!session) redirect(`/login?next=${encodeURIComponent(`/crews/${crew.id}/marathon`)}`);
  if (isPendingCrewMember(session) && session.crew?.id === crew.id) redirect("/home");
  const scoped = sessionMemberForCrew(session, crew.id);
  if (!scoped || (scoped.membership.joinStatus ?? "approved") !== "approved") {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">{gt.title}</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          <b className="text-slate-800">{crew.name}</b>{gt.noteMarathon}
          {session
            ? gt.joinMarathon
            : gt.loginNote}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {session ? (
            <Link href={`/crews/${crew.id}`} className="btn-ghost">
              {gt.backToCrew}
            </Link>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(`/crews/${crew.id}/marathon`)}`}
              className="btn-primary"
            >
              {gt.loginJoin}
            </Link>
          )}
          <Link href="/lounge?tab=marathon" className="btn-ghost">
            {gt.marathonLoungeCta}
          </Link>
        </div>
      </div>
    );
  }

  const viewer = scoped.member;
  // 내 승인 크루 목록(최대 2개) — 참여 모달의 '현재 크루방으로 참여' 안내·광장 후보에 사용
  const viewerCrews = approvedMemberships(session).map((ms) => ({
    id: ms.crewId,
    name: ms.crew.name,
    color: ms.crew.color ?? null,
    isPrimary: ms.isPrimary,
  }));
  // 이 크루방의 참여 명단·카운트는 오직 이 크루(crew.id) 스코프 참여자만 보인다
  const bundle = await loadSharedMarathonBundle(viewer, crew, viewerCrews);

  return (
    <div className="space-y-5">
      <SharedMarathonBoard initialBundle={bundle} focusEventId={focusEventId} />
    </div>
  );
}
