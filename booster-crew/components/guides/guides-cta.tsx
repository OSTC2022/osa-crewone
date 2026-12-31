"use client";

import Link from "next/link";

import { useI18n } from "@/components/i18n/locale-provider";

/**
 * 가이드 허브·상세 하단 공용 CTA — 확인된 크루원 기능만 안내한다.
 *  · 맞춤 훈련 스케줄 신청(/plan-request) — 비로그인 공개
 *  · 회원가입(/login?tab=signup) — 무료 베이직 플랜
 */
export function GuidesCta() {
  const { m } = useI18n();
  const gt = m.guides;
  return (
    <section className="panel relative mt-8 overflow-hidden p-5 sm:mt-10 sm:p-8" aria-label={gt.ctaAria}>
      <div
        className="pointer-events-none absolute -top-24 right-0 h-48 w-72 rounded-full bg-sky-200/50 blur-3xl"
        aria-hidden="true"
      />
      <div className="relative">
        <div className="text-[10.5px] font-extrabold tracking-[0.2em] text-blue-600">CREW ONE</div>
        <h2 className="mt-1 text-[20px] leading-tight font-extrabold tracking-tight text-slate-900 sm:text-[24px]">
          {gt.ctaTitle}
        </h2>
        <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-slate-500">
          {gt.ctaBody}
        </p>
        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <Link
            href="/plan-request"
            data-testid="guides-cta-plan-request"
            className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-brand-600 px-5 py-3 text-[13.5px] font-extrabold text-white transition hover:bg-brand-700"
          >
            {gt.ctaPlan}
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </Link>
          <Link
            href="/login?tab=signup"
            data-testid="guides-cta-signup"
            className="inline-flex items-center justify-center rounded-2xl border border-slate-200 bg-white px-5 py-3 text-[13.5px] font-extrabold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
          >
            {gt.ctaSignup}
          </Link>
        </div>
        <p className="mt-4 text-[11.5px] leading-relaxed text-slate-400">
          {gt.ctaDisclaimer}
        </p>
      </div>
    </section>
  );
}
