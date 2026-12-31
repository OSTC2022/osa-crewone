import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CrewChallengeBoard } from "@/components/crew-challenge-board";
import { getSession, isCrewAdmin, isPendingCrewMember, isPlatformAdmin, platformAdminViewerForCrew, sessionMemberForCrew } from "@/lib/auth";
import {
  buildChallengeBoard,
  getChallengeAdjustmentsByCrew,
  getChallengeEventsByCrew,
  getChallengeSourceLogs,
  getChallengesByCrew,
  toChallengeEventView,
} from "@/lib/challenges";
import { getMembersByCrew, getTeamsByCrew } from "@/lib/data";
import { todayKstDateKey } from "@/lib/kst";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "챌린지" };

export default async function CrewChallengePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  // 크루 정보와 로그인 세션을 병렬로 조회
  const [{ data: crewData }, session] = await Promise.all([
    db.from("crews").select("*").eq("id", id).maybeSingle(),
    getSession(),
  ]);
  if (!crewData) notFound();
  const crew = crewData as CrewRow;
  if (!session) redirect(`/login?next=${encodeURIComponent(`/crews/${crew.id}/challenge`)}`);
  if (isPendingCrewMember(session) && session.crew?.id === crew.id) redirect("/home");
  const scoped = sessionMemberForCrew(session, crew.id);
  const approvedScoped = scoped && (scoped.membership.joinStatus ?? "approved") === "approved" ? scoped : null;
  // 플랫폼 총관리자는 소속이 아닌 크루의 챌린지도 관리·열람할 수 있다
  const adminViewer = approvedScoped ? null : platformAdminViewerForCrew(session, crew.id);
  if (!approvedScoped && !adminViewer) {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">🔒 크루원 전용 공간입니다</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          <b className="text-slate-800">{crew.name}</b> 크루 챌린지는 이 크루의 크루원만 볼 수 있습니다.
          {session
            ? " 크루 코드로 이 크루에 합류하면 크루 내부 챌린지에 참여할 수 있어요."
            : " 로그인 후 크루원만 이용할 수 있어요."}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {session ? (
            <Link href={`/crews/${crew.id}`} className="btn-ghost">
              크루 페이지로
            </Link>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(`/crews/${crew.id}/challenge`)}`}
              className="btn-primary"
            >
              로그인 / 크루 합류
            </Link>
          )}
        </div>
      </div>
    );
  }

  const [members, teams, challenges, logs, events, adjustments] = await Promise.all([
    getMembersByCrew(crew.id),
    getTeamsByCrew(crew.id),
    getChallengesByCrew(crew.id),
    getChallengeSourceLogs(crew.id),
    getChallengeEventsByCrew(crew.id),
    getChallengeAdjustmentsByCrew(crew.id),
  ]);
  const today = todayKstDateKey();
  const boards = challenges.map((challenge) =>
    buildChallengeBoard({ challenge, members, teams, logs, adjustments, events, today }),
  );
  const viewer = approvedScoped?.member ?? adminViewer!;
  const canManage = isCrewAdmin(viewer) || isPlatformAdmin(viewer);

  return (
    <div className="space-y-5">
      <CrewChallengeBoard
        crewId={crew.id}
        viewerId={viewer.id}
        canManage={canManage}
        today={today}
        boards={boards}
        events={events.map(toChallengeEventView)}
        teams={teams.map((t) => ({
          id: t.id,
          name: t.name,
          color: t.color,
          description: t.description ?? null,
          memberCount: members.filter((m) => m.team_id === t.id).length,
        }))}
        members={members.map((m) => ({
          id: m.id,
          name: m.name,
          avatarUrl: m.avatar_url ?? null,
          crewRole: m.crew_role,
          teamId: m.team_id ?? null,
        }))}
      />
    </div>
  );
}
