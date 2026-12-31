import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { SharedMarathonBoard } from "@/components/shared-marathon-board";
import { approvedMemberships, getSession, isPendingCrewMember, sessionMemberForCrew } from "@/lib/auth";
import { loadSharedMarathonBundle } from "@/lib/shared-marathon-data";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "대회 일정" };

export default async function CrewMarathonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ event?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  // 딥링크 — ?event={대회 id} 그 대회 카드로 바로 스크롤·강조
  const focusEventId = typeof sp.event === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(sp.event) ? sp.event : null;
  const db = getDb();
  // 크루 정보와 로그인 세션을 병렬 조회
  const [{ data: crewData }, session] = await Promise.all([
    db.from("crews").select("*").eq("id", id).maybeSingle(),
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
        <h1 className="text-lg font-extrabold text-slate-900">🔒 크루원 전용 공간입니다</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          <b className="text-slate-800">{crew.name}</b> 대회 일정은 이 크루의 크루원만 볼 수 있습니다.
          {session
            ? " 크루 코드로 이 크루에 합류하면 대회 일정을 보고 참가 신청할 수 있어요."
            : " 로그인 후 크루원만 이용할 수 있어요."}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {session ? (
            <Link href={`/crews/${crew.id}`} className="btn-ghost">
              크루 페이지로
            </Link>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(`/crews/${crew.id}/marathon`)}`}
              className="btn-primary"
            >
              로그인 / 크루 합류
            </Link>
          )}
          <Link href="/lounge?tab=marathon" className="btn-ghost">
            🏆 광장 대회 일정 가기 →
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
