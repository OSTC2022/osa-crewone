"use client";

import Link from "next/link";

import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";

/**
 * 공개 화면 → 크루원 자연 유입 CTA (과하지 않게 한 줄 카드)
 *  · calendar : 공개 크루 캘린더(/cal/{token}) 하단 — "이 크루 참여하기" · "내 크루 캘린더 무료로 만들기"
 *  · live     : 대회 라이브 응원방(/live/{key}) 하단 — "크루원 무료로 시작하기" · "다른 응원방 구경하기"
 *  · 비로그인 방문자에게만 보여 준다(로그인한 크루원에겐 상단 메뉴가 있다)
 *  · 문구는 방문자의 국가 쿠키(crewone_country) 언어(ko/en)로 표시한다.
 */
export function PublicGrowthCta({
  variant,
  crewId,
  crewName,
}: {
  variant: "calendar" | "live";
  crewId?: string;
  crewName?: string;
}) {
  const { m } = useI18n();
  const t = m.growthCta;

  if (variant === "calendar" && crewId) {
    const joinHref = `/login?next=${encodeURIComponent(`/lounge?tab=crews&crew=${crewId}`)}`;
    const createHref = "/login?mode=create";
    return (
      <section
        className="panel relative overflow-hidden border-blue-100 bg-gradient-to-br from-blue-50/80 via-white to-emerald-50/60 p-4 sm:p-5"
        data-testid="public-growth-cta"
        data-cta-variant="calendar"
      >
        <div className="pointer-events-none absolute -top-14 -right-10 h-36 w-36 rounded-full bg-blue-100/70 blur-3xl" />
        <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[10.5px] font-extrabold tracking-[0.16em] text-blue-600">{t.brand}</p>
            <h2 className="mt-0.5 text-[15px] leading-snug font-extrabold tracking-tight break-keep text-slate-900 sm:text-[16px]">
              {crewName ? formatMessage(t.calendarTitleCrew, { crew: crewName }) : t.calendarTitle}
            </h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">{t.calendarBody}</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <Link
              href={joinHref}
              data-testid="public-cta-join-crew"
              className="btn-primary !h-9 !px-3.5 !py-0 !text-[12.5px] whitespace-nowrap"
            >
              {t.joinCrew}
            </Link>
            <Link
              href={createHref}
              data-testid="public-cta-create-crew"
              className="inline-flex h-9 items-center justify-center rounded-xl border border-sky-200 bg-white px-3.5 text-[12px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
            >
              {t.createCalendar}
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const createHref = "/login?mode=create";
  return (
    <section
      className="panel relative overflow-hidden border-blue-100 bg-gradient-to-br from-blue-50/80 via-white to-emerald-50/60 p-4 sm:p-5"
      data-testid="public-growth-cta"
      data-cta-variant="live"
    >
      <div className="pointer-events-none absolute -top-14 -right-10 h-36 w-36 rounded-full bg-blue-100/70 blur-3xl" />
      <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-[10.5px] font-extrabold tracking-[0.16em] text-blue-600">{t.brand}</p>
          <h2 className="mt-0.5 text-[15px] leading-snug font-extrabold tracking-tight break-keep text-slate-900 sm:text-[16px]">
            {t.liveTitle}
          </h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">{t.liveBody}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Link
            href={createHref}
            data-testid="public-cta-create-crew"
            className="btn-primary !h-9 !px-3.5 !py-0 !text-[12.5px] whitespace-nowrap"
          >
            {t.startFree}
          </Link>
          <Link
            href="/live"
            data-testid="public-cta-more-live"
            className="inline-flex h-9 items-center justify-center rounded-xl border border-sky-200 bg-white px-3.5 text-[12px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
          >
            {t.moreLive}
          </Link>
        </div>
      </div>
    </section>
  );
}
