import type { Metadata } from "next";

import { LocaleProvider } from "@/components/i18n/locale-provider";
import { PlanRequestForm } from "@/components/plan-request/plan-request-form";
import { CrewOneMark } from "@/components/crewone-logo";
import { getSession } from "@/lib/auth";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestCountry, getRequestLocale } from "@/lib/i18n/server";
import { todayKstDateKey } from "@/lib/kst";
import { loadPlanRequestRaceOptions } from "@/lib/plan-requests-server";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const pm = getMessages(await getRequestLocale()).planRequest;
  return { title: pm.metaTitle, description: pm.metaDesc, robots: { index: false, follow: false } };
}

/**
 * /plan-request — 간편 스케줄 신청 링크 (비로그인 · 로그인 모두 접근 가능)
 *  · /pace/planner 상단 「🔗 스케줄 신청 링크 복사」로 공유하는 신청 전용 화면
 *  · 작성자가 어지럽지 않게 — 사이트 헤더/푸터 없는 단일 카드 · 390px 모바일 중심
 *  · 로그인 회원이면 이름을 미리 채워 주고, 제출 시 세션 회원(memberId)으로 연결된다
 *  · 목표 대회 연관검색: 공용 대회 일정(crew_shared_marathons, 오늘 이후 · 숨김/취소 제외)을 서버에서 읽어 전달
 */
export default async function PlanRequestPage() {
  const today = todayKstDateKey();
  const session = await getSession().catch(() => null);
  const raceOptions = await loadPlanRequestRaceOptions(getDb(), today).catch(() => []);
  const [locale, initialCountry] = await Promise.all([getRequestLocale(), getRequestCountry()]);
  const msgs = getMessages(locale);
  const pm = msgs.planRequest;
  const pb = msgs.planBasis;

  return (
    <LocaleProvider initialCountry={initialCountry}>
    <div
      data-testid="plan-request-page"
      className="min-h-svh bg-[linear-gradient(180deg,#eff7ff_0%,#ffffff_42%)] text-slate-900"
    >
      <main className="mx-auto flex w-full max-w-[440px] flex-col px-4 pt-5 pb-12">
        <header className="mb-4 flex items-center gap-2 px-0.5">
          <CrewOneMark className="h-8 w-8" />
          <div className="min-w-0">
            <h1 className="text-[16px] leading-tight font-extrabold tracking-tight text-slate-900">
              {pm.pageTitle}
            </h1>
            <p className="mt-0.5 text-[11.5px] leading-snug font-semibold text-slate-500">
              {pm.pageSub}
            </p>
            <p
              data-testid="plan-request-basis"
              className="mt-1.5 inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-emerald-800"
            >
              📚 {pb.line}
            </p>
          </div>
        </header>

        <PlanRequestForm
          viewerName={session?.member.name ?? ""}
          loggedIn={Boolean(session)}
          todayKst={today}
          raceOptions={raceOptions}
        />
      </main>
    </div>
    </LocaleProvider>
  );
}
