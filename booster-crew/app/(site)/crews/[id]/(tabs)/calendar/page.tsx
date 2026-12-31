import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CrewCalendarBoard } from "@/components/crew-calendar-board";
import { getSession, isCrewAdmin, isPendingCrewMember, isPlatformAdmin, platformAdminViewerForCrew, sessionMemberForCrew } from "@/lib/auth";
import { getCrewCalendarShare } from "@/lib/crew-calendar-share";
import { parseCrewCardCustomization } from "@/lib/crew-card-custom";
import { isCalendarMonthKey, parseCrewDdaySetting } from "@/lib/crew-events";
import { loadCrewCalendarMonth, loadCrewDdayContext } from "@/lib/crew-events-server";
import { isDateKey } from "@/lib/kst";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "크루 캘린더" };

/**
 * 크루방 캘린더 탭 — 크루 일정 · 크루원 대회 참가 · 정기런 월간 달력
 *  · 서버에서 이번 달(또는 ?month=YYYY-MM) 데이터를 먼저 그려 첫 화면 깜빡임이 없고,
 *    달 이동(화살표·좌우 스와이프·오늘)은 GET /api/crew/events 로 불러온다.
 *  · 일정 추가/수정/삭제·크루 카드 D-Day 고정은 크루장·운영진·플랫폼 관리자만
 */
export default async function CrewCalendarPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ month?: string; date?: string; event?: string }>;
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
  // 딥링크 — ?date=YYYY-MM-DD 로 그 날을 바로 선택, 달이 없으면 그 날의 달을 연다 (?event= 는 그 일정 카드로 스크롤)
  const selectedDate = isDateKey(sp.date) ? sp.date : null;
  const monthParam = isCalendarMonthKey(sp.month) ? sp.month : (selectedDate ? selectedDate.slice(0, 7) : null);
  const focusEventId = typeof sp.event === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(sp.event) ? sp.event : null;

  if (!session) redirect(`/login?next=${encodeURIComponent(`/crews/${crew.id}/calendar`)}`);
  if (isPendingCrewMember(session) && session.crew?.id === crew.id) redirect("/home");
  const scoped = sessionMemberForCrew(session, crew.id);
  const approvedScoped = scoped && (scoped.membership.joinStatus ?? "approved") === "approved" ? scoped : null;
  // 플랫폼 총관리자는 소속이 아닌 크루의 캘린더도 관리·열람할 수 있다
  const adminViewer = approvedScoped ? null : platformAdminViewerForCrew(session, crew.id);
  if (!approvedScoped && !adminViewer) {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-extrabold text-slate-900">🔒 크루원 전용 공간입니다</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          <b className="text-slate-800">{crew.name}</b> 캘린더는 이 크루의 크루원만 볼 수 있습니다.
          {session
            ? " 크루 코드로 이 크루에 합류하면 크루 일정과 대회 참가 현황을 확인할 수 있어요."
            : " 로그인 후 크루원만 이용할 수 있어요."}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {session ? (
            <Link href={`/crews/${crew.id}`} className="btn-ghost">
              크루 페이지로
            </Link>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(`/crews/${crew.id}/calendar`)}`}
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
  const canManage = isCrewAdmin(viewer) || isPlatformAdmin(viewer);
  const ddaySetting = parseCrewDdaySetting(parseCrewCardCustomization(crew.card_customization).ddaySetting);

  const [initialMonth, ddayContext, share] = await Promise.all([
    loadCrewCalendarMonth(crew, monthParam, { canManage, viewerMemberId: viewer.id }),
    loadCrewDdayContext(crew),
    getCrewCalendarShare(crew.id),
  ]);

  return (
    <div className="space-y-5">
      <CrewCalendarBoard
        initialMonth={initialMonth}
        initialDdaySetting={ddaySetting}
        initialDday={ddayContext.dday}
        initialShareToken={share?.token ?? null}
        initialShareRsvpEnabled={share?.rsvpEnabled ?? true}
        canManageShare={canManage}
        initialSelectedDate={selectedDate}
        initialFocusEventId={focusEventId}
      />
    </div>
  );
}
