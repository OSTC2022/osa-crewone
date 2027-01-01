import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { SelfPlanForm } from "@/components/self-plan/self-plan-form";
import { getSession } from "@/lib/auth";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { todayKstDateKey } from "@/lib/kst";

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
 * /my-plan/create — 일반 회원 러닝 전용 셀프 주간 프로그램 생성 화면
 *  · 비로그인 → /login?next=/my-plan/create (vdot 레이아웃이라 실제 307 리다이렉트)
 *  · QA·E2E 전용: Vercel production 이 아닌 로컬/CI 에서는 `?preview=1` 로 로그인 없이 폼만 미리 볼 수 있다(저장은 API 가 401).
 *  · 390px 모바일 단일 카드 · 로그인 회원 본인 이름만 사용(대상 회원은 서버가 세션으로 고정).
 *  · 근력·보강운동은 포함되지 않는다 — 생성 API 가 includeStrength=false 를 서버에서 강제.
 */
export default async function MyPlanCreatePage({
  searchParams,
}: {
  searchParams?: Promise<{ preview?: string }>;
}) {
  const session = await getSession();
  let previewMode = false;
  if (!session) {
    const sp = searchParams ? await searchParams : {};
    previewMode = sp.preview === "1" && process.env.VERCEL_ENV !== "production";
    if (!previewMode) redirect("/login?next=/my-plan/create");
  }

  const locale = await getRequestLocale();
  const t = getMessages(locale).selfPlan;
  const pb = getMessages(locale).planBasis;
  const today = todayKstDateKey();
  const memberName = session?.member.name ?? (locale === "en" ? "Test Runner" : "테스트회원");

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
          {t.pageTitle}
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
        <SelfPlanForm memberName={memberName} todayKst={today} />
      </div>
    </div>
  );
}
