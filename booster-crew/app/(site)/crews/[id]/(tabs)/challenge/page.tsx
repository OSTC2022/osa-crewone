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
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const gt = getMessages(await getRequestLocale()).crewGate;
  return { title: gt.metaChallenge };
}

export default async function CrewChallengePage({ params }: { params: Promise<{ id: string }> }) {
  const gt = getMessages(await getRequestLocale()).crewGate;
  const { id } = await params;
  const db = getDb();
  // 크루 정보와 로그인 세션을 병렬로 조회
  const [{ data: crewData }, session] = await Promise.all([
    db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("id", id).maybeSingle(),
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
        <h1 className="text-lg font-extrabold text-slate-900">{gt.title}</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          <b className="text-slate-800">{crew.name}</b>{gt.noteChallenge}
          {session
            ? gt.joinChallenge
            : gt.loginNote}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {session ? (
            <Link href={`/crews/${crew.id}`} className="btn-ghost">
              {gt.backToCrew}
            </Link>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(`/crews/${crew.id}/challenge`)}`}
              className="btn-primary"
            >
              {gt.loginJoin}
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
