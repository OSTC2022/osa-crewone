import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CrewRouletteBoard } from "@/components/crew-roulette-board";
import { getSession, isPendingCrewMember, platformAdminViewerForCrew, sessionMemberForCrew } from "@/lib/auth";
import { resolveRouletteRole } from "@/lib/crew-roulette";
import { loadCrewRouletteBoard } from "@/lib/crew-roulette-server";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "크루 룰렛 추첨" };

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
  const { id } = await params;
  const sp = await searchParams;
  const db = getDb();
  const [{ data: crewData }, session] = await Promise.all([
    db.from("crews").select("*").eq("id", id).maybeSingle(),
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
        <h1 className="text-lg font-extrabold text-slate-900">🔒 크루원 전용 공간입니다</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          <b className="text-slate-800">{crew.name}</b> 룰렛 추첨판은 이 크루의 크루원만 볼 수 있습니다.
          {session
            ? " 크루 코드로 이 크루에 합류하면 룰렛판·당첨 확률·이전 당첨 내역을 볼 수 있어요."
            : " 로그인 후 크루원만 이용할 수 있어요."}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {session ? (
            <Link href={`/crews/${crew.id}`} className="btn-ghost">
              크루 페이지로
            </Link>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(`/crews/${crew.id}/roulette`)}`}
              className="btn-primary"
            >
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

  const viewer = approvedScoped?.member ?? adminViewer!;
  const role = resolveRouletteRole({
    crewRole: viewer.crew_role,
    platformRole: viewer.platform_role,
    joinStatus: approvedScoped?.membership.joinStatus ?? "approved",
  });
  if (role === "none") {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">⏳ 승인된 크루원만 이용할 수 있어요</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          크루 가입이 승인되면 룰렛 추첨판을 볼 수 있습니다.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Link href="/home" className="btn-primary">
            내 가입 신청 현황 보기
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
