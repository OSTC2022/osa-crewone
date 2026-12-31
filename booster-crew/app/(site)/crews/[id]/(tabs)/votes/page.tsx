import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CrewVoteBoard } from "@/components/crew-vote-board";
import { getSession, isCrewAdmin, isPendingCrewMember, isPlatformAdmin, platformAdminViewerForCrew, sessionMemberForCrew } from "@/lib/auth";
import { loadCrewVotes } from "@/lib/crew-votes-server";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "크루 투표" };

/**
 * 크루방 투표 탭 — 크루원 누구나 투표를 만들고 투표·결과 확인 (마감/다시 열기/삭제는 작성자·운영진)
 *  · 서버에서 투표 목록(선택지별 득표·투표자·내 선택)을 먼저 그려 첫 화면 깜빡임이 없다
 *  · 투표하기·만들기·마감·삭제는 /api/crew/votes ... 에서 갱신 후 최신 목록으로 교체
 */
export default async function CrewVotesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ vote?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  // 딥링크 — ?vote={투표 id} 그 투표 카드로 바로 스크롤·강조
  const focusVoteId = typeof sp.vote === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(sp.vote) ? sp.vote : null;
  const db = getDb();
  const [{ data: crewData }, session] = await Promise.all([
    db.from("crews").select("*").eq("id", id).maybeSingle(),
    getSession(),
  ]);
  if (!crewData) notFound();
  const crew = crewData as CrewRow;

  if (!session) redirect(`/login?next=${encodeURIComponent(`/crews/${crew.id}/votes`)}`);
  if (isPendingCrewMember(session) && session.crew?.id === crew.id) redirect("/home");
  const scoped = sessionMemberForCrew(session, crew.id);
  const approvedScoped = scoped && (scoped.membership.joinStatus ?? "approved") === "approved" ? scoped : null;
  // 플랫폼 총관리자는 소속이 아닌 크루의 투표도 관리·열람할 수 있다
  const adminViewer = approvedScoped ? null : platformAdminViewerForCrew(session, crew.id);
  if (!approvedScoped && !adminViewer) {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">🔒 크루원 전용 공간입니다</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          <b className="text-slate-800">{crew.name}</b> 투표는 이 크루의 크루원만 볼 수 있습니다.
          {session
            ? " 크루 코드로 이 크루에 합류하면 크루 투표를 만들고 참여할 수 있어요."
            : " 로그인 후 크루원만 이용할 수 있어요."}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {session ? (
            <Link href={`/crews/${crew.id}`} className="btn-ghost">
              크루 페이지로
            </Link>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(`/crews/${crew.id}/votes`)}`}
              className="btn-primary"
            >
              로그인 / 크루 합류
            </Link>
          )}
          <Link href="/lounge?tab=crews" className="btn-ghost">
            🏟️ 전체 광장 가기 →
          </Link>
        </div>
      </div>
    );
  }

  const viewer = approvedScoped?.member ?? adminViewer!;
  const canManageCrew = isCrewAdmin(viewer) || isPlatformAdmin(viewer);
  const votes = await loadCrewVotes(crew.id, viewer.id, { isCrewAdmin: canManageCrew });

  return (
    <div className="space-y-5">
      <CrewVoteBoard crewId={crew.id} initialVotes={votes} focusVoteId={focusVoteId} />
    </div>
  );
}
