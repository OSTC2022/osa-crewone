import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CrewTrainingBoard } from "@/components/crew-training-board";
import { getSession, isPendingCrewMember, platformAdminViewerForCrew, sessionMemberForCrew } from "@/lib/auth";
import { loadTrainingWeekBundle } from "@/lib/crew-training-data";
import { getMondayKeyForDateKey, normalizeDateKey } from "@/lib/training-shared";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const gt = getMessages(await getRequestLocale()).crewGate;
  return { title: gt.metaTraining };
}

export default async function CrewTrainingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ week?: string; editDate?: string; date?: string }>;
}) {
  const gt = getMessages(await getRequestLocale()).crewGate;
  const { id } = await params;
  const sp = await searchParams;
  // 딥링크 — ?date=YYYY-MM-DD 면 그 날짜가 속한 주를 열고 그 날 카드로 바로 스크롤·강조
  const focusDate = normalizeDateKey(sp.date);
  const weekParam = normalizeDateKey(sp.week) ?? (focusDate ? getMondayKeyForDateKey(focusDate) : null);
  const db = getDb();
  // 크루 정보와 로그인 세션을 병렬 조회
  const [{ data: crewData }, session] = await Promise.all([
    db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("id", id).maybeSingle(),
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
        <h1 className="text-lg font-extrabold text-slate-900">{gt.title}</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          <b className="text-slate-800">{crew.name}</b>{gt.noteTraining}
          {session
            ? gt.joinTraining
            : gt.loginNote}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {session ? (
            <Link href={`/crews/${crew.id}`} className="btn-ghost">
              {gt.backToCrew}
            </Link>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(`/crews/${crew.id}/training`)}`}
              className="btn-primary"
            >
              {gt.loginJoin}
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
