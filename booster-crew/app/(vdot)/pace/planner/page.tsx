import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { TrainingPlannerApp } from "@/components/training-planner/training-planner-app";
import { getSession, isPlatformAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "맞춤 훈련 스케줄 생성기 · CrewOne",
  description: "크루원 플랫폼 관리자 전용 맞춤 훈련 스케줄 생성기",
  robots: { index: false, follow: false },
};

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
    return (
      <div
        className="panel mx-auto max-w-lg px-6 py-14 text-center"
        data-testid="planner-gate-non-admin"
      >
        <span className="text-[42px]" aria-hidden="true">
          🔒
        </span>
        <h1 className="mt-2 text-[18px] font-extrabold text-slate-900">플랫폼 관리자만 사용할 수 있습니다</h1>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-500">
          맞춤 훈련 스케줄 생성기는 크루원 운영자 계정에만 열려 있어요.
        </p>
        <Link href="/pace" className="btn-primary mt-4 !px-5 !py-2.5 !text-[13px]">
          트레이닝 랩으로 돌아가기
        </Link>
      </div>
    );
  }

  return <TrainingPlannerApp todayKst={todayKst()} />;
}
