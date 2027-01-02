import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CrewRouletteBoard } from "@/components/crew-roulette-board";
import { getSession, isPendingCrewMember, platformAdminViewerForCrew, sessionMemberForCrew } from "@/lib/auth";
import { resolveRouletteRole } from "@/lib/crew-roulette";
import { loadCrewRouletteBoard } from "@/lib/crew-roulette-server";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const gt = getMessages(await getRequestLocale()).crewGate;
  return { title: gt.metaRoulette };
}

/**
 * 크루 룰렛 추첨판 — /crews/[id]/roulette?mode=month|quarter&period=YYYY-MM|YYYY-Qn&kind=mileage|attendance
 *  · 서버에서 선택 기간의 실제 기록으로 룰렛 후보·확률·순위표·이전 추첨 이력·이달의 상품을 먼저 그린다
 *  · 승인된 크루원 누구나 조회 · 추첨·1등 확정·설정 저장은 크루장·운영진(및 플랫폼 총관리자)만
 *  · 크루원 전용 (비로그인 → 로그인, 타 크루·승인 대기 → 잠금 안내)
 */
export default async function CrewRoulettePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mode?: string; period?: string; kind?: string }>;
}) {
  const gt = getMessages(await getRequestLocale()).crewGate;
  const { id } = await params;
  const sp = await searchParams;
  const db = getDb();
  const [{ data: crewData }, session] = await Promise.all([
    db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("id", id).maybeSingle(),
    getSession(),
  ]);
  if (!crewData) notFound();
  const crew = crewData as CrewRow;

  if (!session) redirect(`/login?next=${encodeURIComponent(`/crews/${crew.id}/roulette`)}`);
  if (isPendingCrewMember(session) && session.crew?.id === crew.id) redirect("/home");
  const scoped = sessionMemberForCrew(session, crew.id);
  const approvedScoped = scoped && (scoped.membership.joinStatus ?? "approved") === "approved" ? scoped : null;
  // 플랫폼 총관리자는 소속이 아닌 크루의 룰렛 추첨판도 관리·열람할 수 있다
  const adminViewer = approvedScoped ? null : platformAdminViewerForCrew(session, crew.id);
  if (!approvedScoped && !adminViewer) {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">{gt.title}</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          <b className="text-slate-800">{crew.name}</b>{gt.noteRoulette}
          {session
            ? gt.joinRoulette
            : gt.loginNote}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {session ? (
            <Link href={`/crews/${crew.id}`} className="btn-ghost">
              {gt.backToCrew}
            </Link>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(`/crews/${crew.id}/roulette`)}`}
              className="btn-primary"
            >
              {gt.loginJoin}
            </Link>
          )}
          <Link href="/lounge" className="btn-ghost">
            {gt.loungeCta}
          </Link>
        </div>
      </div>
    );
  }

  const viewer = approvedScoped?.member ?? adminViewer!;
  const role = resolveRouletteRole({
    crewRole: viewer.crew_role,
    platformRole: viewer.platform_role,
    joinStatus: approvedScoped?.membership.joinStatus ?? "approved",
  });
  if (role === "none") {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">{gt.pendingTitle}</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          {gt.pendingRouletteBody}
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Link href="/home" className="btn-primary">
            {gt.pendingHomeLink}
          </Link>
        </div>
      </div>
    );
  }

  const board = await loadCrewRouletteBoard({
    crewId: crew.id,
    mode: sp.mode,
    period: sp.period,
    kind: sp.kind,
  });

  return (
    <div className="space-y-5">
      <CrewRouletteBoard
        initialBoard={board}
        canManage={role === "manage"}
        crewName={crew.name}
        viewerName={viewer.name}
      />
    </div>
  );
}
