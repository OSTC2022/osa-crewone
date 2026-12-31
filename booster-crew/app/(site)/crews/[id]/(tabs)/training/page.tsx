import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CrewTrainingBoard } from "@/components/crew-training-board";
import { getSession, isPendingCrewMember, platformAdminViewerForCrew, sessionMemberForCrew } from "@/lib/auth";
import { loadTrainingWeekBundle } from "@/lib/crew-training-data";
import { getMondayKeyForDateKey, normalizeDateKey } from "@/lib/training-shared";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "주간 훈련표" };

export default async function CrewTrainingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ week?: string; editDate?: string; date?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  // 딥링크 — ?date=YYYY-MM-DD 면 그 날짜가 속한 주를 열고 그 날 카드로 바로 스크롤·강조
  const focusDate = normalizeDateKey(sp.date);
  const weekParam = normalizeDateKey(sp.week) ?? (focusDate ? getMondayKeyForDateKey(focusDate) : null);
  const db = getDb();
  // 크루 정보와 로그인 세션을 병렬 조회
  const [{ data: crewData }, session] = await Promise.all([
    db.from("crews").select("*").eq("id", id).maybeSingle(),
    getSession(),
  ]);
  if (!crewData) notFound();
  const crew = crewData as CrewRow;

  if (!session) redirect(`/login?next=${encodeURIComponent(`/crews/${crew.id}/training`)}`);
  if (isPendingCrewMember(session) && session.crew?.id === crew.id) redirect("/home");
  const scoped = sessionMemberForCrew(session, crew.id);
  const approvedScoped = scoped && (scoped.membership.joinStatus ?? "approved") === "approved" ? scoped : null;
  // 플랫폼 총관리자는 소속이 아닌 크루의 훈련표도 관리·열람할 수 있다
  const adminViewer = approvedScoped ? null : platformAdminViewerForCrew(session, crew.id);
  if (!approvedScoped && !adminViewer) {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">🔒 크루원 전용 공간입니다</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          <b className="text-slate-800">{crew.name}</b> 주간 훈련표는 이 크루의 크루원만 볼 수 있습니다.
          {session
            ? " 크루 코드로 이 크루에 합류하면 주간 훈련표를 보고 참여 신청할 수 있어요."
            : " 로그인 후 크루원만 이용할 수 있어요."}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {session ? (
            <Link href={`/crews/${crew.id}`} className="btn-ghost">
              크루 페이지로
            </Link>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(`/crews/${crew.id}/training`)}`}
              className="btn-primary"
            >
              로그인 / 크루 합류
            </Link>
          )}
        </div>
      </div>
    );
  }

  const viewer = approvedScoped?.member ?? adminViewer!;
  const bundle = await loadTrainingWeekBundle(crew, viewer, weekParam);

  return (
    <div className="space-y-5">
      <CrewTrainingBoard initialBundle={bundle} initialEditDate={sp.editDate ?? null} focusDate={focusDate} />
    </div>
  );
}
