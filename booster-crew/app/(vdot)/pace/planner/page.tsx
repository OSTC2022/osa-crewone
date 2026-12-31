import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { TrainingPlannerApp } from "@/components/training-planner/training-planner-app";
import { getSession, isPlatformAdmin } from "@/lib/auth";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const pt = getMessages(await getRequestLocale()).pace;
  return { title: pt.plannerTitle, description: pt.plannerDesc, robots: { index: false, follow: false } };
}

/** 한국 시간 기준 오늘 (YYYY-MM-DD) */
function todayKst() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
}

/**
 * CrewOne 플랫폼 관리자(platform_admin) 전용 맞춤 훈련 스케줄 생성기 (/pace/planner).
 *  · 비로그인 → /login?next=/pace/planner 로 보내고 로그인 후 돌아온다.
 *  · 일반 회원·비관리자 → 차단 안내 패널(트레이닝 랩으로 돌아가기).
 *  · 서버 DB 읽기·쓰기 없음 — 모든 계산은 브라우저에서 순수 함수로 수행하고 프리셋만 localStorage 에 저장한다.
 */
export default async function TrainingPlannerPage() {
  const session = await getSession();
  if (!session) redirect("/login?next=/pace/planner");

  if (!isPlatformAdmin(session.member)) {
    const pt = getMessages(await getRequestLocale()).pace;
    return (
      <div
        className="panel mx-auto max-w-lg px-6 py-14 text-center"
        data-testid="planner-gate-non-admin"
      >
        <span className="text-[42px]" aria-hidden="true">
          🔒
        </span>
        <h1 className="mt-2 text-[18px] font-extrabold text-slate-900">{pt.plannerGateTitle}</h1>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-500">
          {pt.plannerGateDesc}
        </p>
        <Link href="/pace" className="btn-primary mt-4 !px-5 !py-2.5 !text-[13px]">
          {pt.plannerGateBack}
        </Link>
      </div>
    );
  }

  return <TrainingPlannerApp todayKst={todayKst()} />;
}
