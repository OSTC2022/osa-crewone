import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { MyPlanView } from "@/components/my-plan-view";
import { loadMemberAssignedPlan, loadMemberMileageLogsForRange, loadRaceOptionsForPlan } from "@/lib/assigned-training-plans-server";
import { getSession, isPlatformAdmin } from "@/lib/auth";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { todayKstDateKey } from "@/lib/kst";
import { summarizeActualLogs } from "@/lib/plan-actual-match";
import { loadStrengthGuideOverrides } from "@/lib/strength-guide-overrides-server";
import { loadStrengthMotionOverrides } from "@/lib/strength-motion-overrides-server";
import { loadHiddenStrengthExerciseIdsForMembers } from "@/lib/strength-visibility-server";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "내 훈련 플랜 · CrewOne",
  description: "주간 훈련 스케줄과 페이스 코칭 가이드 — 오늘의 훈련과 완료 체크",
  // 로그인 회원 전용(배정된 본인만) — 검색엔진 수집 금지
  robots: { index: false, follow: false },
};

/**
 * /my-plan — 회원 배정 맞춤 훈련 전용 화면
 *  · 비로그인 → /login?next=/my-plan (vdot 레이아웃이라 실제 307 리다이렉트)
 *  · 활성 + 비만료(race_date >= 오늘 KST) 플랜이 없으면 안내만 표시 — 만료·중지·타인 플랜은 절대 노출하지 않는다.
 */
export default async function MyPlanPage() {
  const session = await getSession();
  if (!session) redirect("/login?next=/my-plan");

  const today = todayKstDateKey();
  const db = getDb();
  const isAdmin = isPlatformAdmin(session.member);
  // 066 — 일반 회원은 토요일 18:00 KST 공개 게이트 적용(미공개 미래 주차는 서버에서 제거·미전송), 관리자는 전체 검수
  const plan = await loadMemberAssignedPlan(db, session.member.id, today, { isAdmin });

  // 계획 vs 실제 — 회원 mileage 로그 읽기 전용 조인 (KST activity_date · 자동 완료 덮어쓰기 없음)
  const mileageLogs = plan
    ? await loadMemberMileageLogsForRange(db, session.member.id, plan.startDate, plan.raceDate)
    : [];
  const actualsByDate = summarizeActualLogs(mileageLogs);

  if (!plan) {
    const sp = getMessages(await getRequestLocale()).selfPlan;
    return (
      <div
        className="panel mx-auto max-w-lg px-6 py-12 text-center sm:py-16"
        data-testid="my-plan-empty"
      >
        <span className="text-[42px]" aria-hidden="true">
          🏁
        </span>
        <h1 className="mt-2 text-[18px] leading-snug font-extrabold text-slate-900">
          아직 내 훈련 플랜이 없어요
        </h1>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-500">
          목표 대회를 고르면 주간 스케줄표와 페이스 코칭 가이드를 만들어 드려요.
        </p>
        {/* 일반 회원 러닝 전용 셀프 주간 프로그램 — 배정이 없어도 바로 만들 수 있다 */}
        <div className="mt-4 rounded-xl border border-sky-100 bg-sky-50/60 px-3.5 py-3">
          <Link
            href="/my-plan/create"
            data-testid="my-plan-self-create-link"
            className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-sky-600 px-4 text-[13px] font-extrabold text-white shadow-sm transition-colors hover:bg-sky-700"
          >
            {sp.emptyCta}
          </Link>
          <p className="mt-2 text-[11px] leading-relaxed font-semibold text-slate-500">{sp.emptyHint}</p>
        </div>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Link href="/home" className="btn-primary !px-5 !py-2.5 !text-[13px]">
            홈으로
          </Link>
          <Link href="/pace" className="btn-ghost !px-5 !py-2.5 !text-[13px]">
            트레이닝 랩
          </Link>
        </div>
      </div>
    );
  }

  // 🔒 보강운동 블라인드 — 관리자에게만 자세 가이드 수정값·3D 모션·공개/비공개 목록을 내려보낸다(일반 회원 응답에 보강운동 데이터 미포함)
  const guideOverrides = plan && isAdmin ? (await loadStrengthGuideOverrides()).overrides : {};
  const motionOverrides = plan && isAdmin ? (await loadStrengthMotionOverrides()).overrides : {};
  // 보강운동 공개/비공개 목록(crew_site_settings · 없으면 기본 15종 숨김 → 공개 85종) — 관리자 추천 루틴 생성에 반영
  const hiddenIds = plan && isAdmin ? await loadHiddenStrengthExerciseIdsForMembers() : undefined;
  // 069 — 「내 대회 설정」 메인 대회 선택지(공용 대회 일정, 오늘 이후)
  const raceOptions = await loadRaceOptionsForPlan(db, today);

  return (
    <MyPlanView
      plan={plan}
      today={today}
      memberName={session.member.name}
      actualsByDate={actualsByDate}
      memberId={session.member.id}
      isAdmin={isAdmin}
      initialGuideOverrides={guideOverrides}
      initialMotionOverrides={motionOverrides}
      initialHiddenIds={hiddenIds}
      raceOptions={raceOptions}
    />
  );
}
