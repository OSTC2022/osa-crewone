import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import type { RaceOptionLite } from "@/components/my-plan-race-setup";
import { SelfPlanForm } from "@/components/self-plan/self-plan-form";
import { loadRaceOptionsForPlan } from "@/lib/assigned-training-plans-server";
import { getSession } from "@/lib/auth";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { todayKstDateKey } from "@/lib/kst";
import { loadSelfPlanPageData, type SelfPlanInitial } from "@/lib/self-training-plan-server";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = getMessages(await getRequestLocale()).selfPlan;
  return {
    title: t.metaTitle,
    description: t.metaDesc,
    robots: { index: false, follow: false },
  };
}

/**
 * /my-plan/create — 심플 「내 훈련 플랜」 슬라이드형 입력 화면
 *  · 비로그인 → /login?next=/my-plan/create (vdot 레이아웃이라 실제 307 리다이렉트)
 *  · QA·E2E 전용: Vercel production 이 아닌 로컬/CI 에서는 `?preview=1` 로 로그인 없이 폼만 미리 볼 수 있다(저장은 API 가 401).
 *  · 이미 진행 중인 내 훈련 플랜(활성 · 셀프 생성)이 있으면 /my-plan 으로 보낸다 —
 *    결과 화면에서 한 줄 요약 바 + 주간 스케줄표 + 페이스 코칭 가이드를 바로 보고, [수정]으로 `?edit=1` 에 들어와 고친다.
 *  · 저장된 입력(키·체중·요일·강도 등)은 initial 로 미리 채워져 그대로 기억·수정된다.
 *  · 근력·보강운동은 포함되지 않는다 — 생성 API 가 includeStrength=false 를 서버에서 강제.
 */
export default async function MyPlanCreatePage({
  searchParams,
}: {
  searchParams?: Promise<{ preview?: string; edit?: string }>;
}) {
  const session = await getSession();
  let previewMode = false;
  let editing = false;
  if (!session) {
    const sp = searchParams ? await searchParams : {};
    previewMode = sp.preview === "1" && process.env.VERCEL_ENV !== "production";
    editing = sp.edit === "1";
    if (!previewMode) redirect("/login?next=/my-plan/create");
  }

  const sp = searchParams ? await searchParams : {};
  editing = editing || sp.edit === "1";

  const locale = await getRequestLocale();
  const t = getMessages(locale).selfPlan;
  const pb = getMessages(locale).planBasis;
  const today = todayKstDateKey();
  const memberName = session?.member.name ?? (locale === "en" ? "Test Runner" : "테스트회원");

  // 로그인 회원: 저장된 「내 훈련 플랜」(활성·기억값) + 공용 대회 목록(목표 대회 검색)
  let raceOptions: RaceOptionLite[] = [];
  let initial: SelfPlanInitial | null = null;
  if (session) {
    const db = getDb();
    const [pageData, options] = await Promise.all([
      loadSelfPlanPageData(db, session.member.id, today).catch(() => ({ activePlan: null, initial: null })),
      loadRaceOptionsForPlan(db, today).catch(() => []),
    ]);
    raceOptions = options;
    initial = pageData.initial;
    if (pageData.activePlan && !editing) redirect("/my-plan");
  }

  return (
    <div className="mx-auto w-full max-w-[440px]" data-testid="my-plan-create-page">
      <header className="mb-3 px-0.5">
        <Link
          href="/my-plan"
          data-testid="self-plan-back"
          className="inline-flex h-8 items-center rounded-lg border border-sky-200 bg-white px-2.5 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50"
        >
          {t.backToMyPlan}
        </Link>
        <h1 className="mt-2 text-[19px] leading-snug font-extrabold tracking-tight text-slate-900">
          {editing ? t.editPageTitle : t.pageTitle}
        </h1>
        <p className="mt-0.5 text-[11.5px] leading-snug font-semibold text-slate-500">{t.pageSub}</p>
        <p
          data-testid="self-plan-basis"
          className="mt-1.5 inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-emerald-800"
        >
          📚 {pb.line}
        </p>
        {previewMode ? (
          <p
            data-testid="self-plan-preview-banner"
            className="mt-1.5 inline-flex rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[10.5px] leading-none font-bold text-amber-800"
          >
            미리보기 모드 (로그인 없음 · 저장되지 않아요)
          </p>
        ) : null}
      </header>

      <div className="panel p-3 sm:p-4">
        <SelfPlanForm
          memberName={memberName}
          todayKst={today}
          raceOptions={raceOptions}
          initial={initial}
          editing={editing}
        />
      </div>
    </div>
  );
}
