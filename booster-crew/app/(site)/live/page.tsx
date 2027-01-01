import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { LiveCreateRoom } from "@/components/live-create-room";
import { RaceCertificateLauncher } from "@/components/race-certificate-modal";
import { LiveRoomDirectory } from "@/components/live-room-directory";
import { getSession, isPendingCrewMember } from "@/lib/auth";
import { todayKstDateKey } from "@/lib/kst";
import {
  SITE_KEYWORDS,
  SITE_LOCALE,
  SITE_NAME,
  SITE_NAME_EN,
  SITE_OG_IMAGE,
  SITE_OG_IMAGE_ALT,
  SITE_OG_IMAGE_HEIGHT,
  SITE_OG_IMAGE_WIDTH,
  SITE_URL,
} from "@/lib/site-brand";
import { loadLiveRoomList, loadUpcomingSharedMarathons } from "@/lib/live-tracking-data";
import { formatMessage, getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  const lv = getMessages(locale).live;
  return {
    title: lv.metaTitle,
    description: lv.metaDescription,
    keywords: [...SITE_KEYWORDS, ...(locale === "en" ? ["live tracking", "marathon cheering"] : ["라이브 트래킹", "마라톤 응원", "배번 응원방"])],
    alternates: { canonical: "/live" },
    openGraph: {
      title: formatMessage(lv.ogTitle, { site: locale === "en" ? SITE_NAME_EN : SITE_NAME }),
      description: lv.ogDescription,
      url: `${SITE_URL}/live`,
      siteName: SITE_NAME_EN,
      locale: SITE_LOCALE,
      type: "website",
      images: [
        {
          url: SITE_OG_IMAGE,
          width: SITE_OG_IMAGE_WIDTH,
          height: SITE_OG_IMAGE_HEIGHT,
          alt: SITE_OG_IMAGE_ALT,
        },
      ],
    },
  };
}

export default async function LiveListPage() {
  const locale = await getRequestLocale();
  const lv = getMessages(locale).live;
  const STEPS = [
    { title: lv.step1Title, desc: lv.step1Desc },
    { title: lv.step2Title, desc: lv.step2Desc },
    { title: lv.step3Title, desc: lv.step3Desc },
  ];
  const session = await getSession();
  if (isPendingCrewMember(session)) redirect("/home");

  const [rooms, races] = await Promise.all([loadLiveRoomList(), loadUpcomingSharedMarathons()]);
  const todayKey = todayKstDateKey();
  const loggedIn = Boolean(session);

  return (
    <div className="space-y-4 sm:space-y-5" data-testid="live-list-page">
      {/* 상단 안내 — 3단계 초간결 가이드 + 새 응원방 만들기 */}
      <section className="panel overflow-hidden p-4 sm:p-6" data-testid="live-hero">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-700">{lv.chipTracking}</span>
              <span className="rounded-full bg-sky-50 px-2.5 py-1 text-slate-600">{lv.chipRoom}</span>
            </div>
            <h1 className="mt-2 text-[22px] leading-tight font-extrabold tracking-tight text-slate-900 sm:text-[28px]">
              {lv.heading}
            </h1>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-500 sm:text-[13px]">
              {locale === "ko" ? (
                <>
                  대회 배번과 통과 기록으로 러너의 <b className="text-slate-700">예상 위치</b>와{" "}
                  <b className="text-slate-700">완주 시각</b>을 가족·친구와 함께 보며 응원해요.
                </>
              ) : (
                lv.intro
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:flex-col sm:items-stretch sm:pt-1">
            <LiveCreateRoom loggedIn={loggedIn} races={races} />
          </div>
        </div>

        {/* ① 응원방 만들기 → ② 가족·친구에게 링크 공유 → ③ 배번 등록 */}
        <ol className="mt-4 grid grid-cols-3 gap-1.5 sm:gap-2" aria-label={lv.stepsAria} data-testid="live-steps">
          {STEPS.map((step, idx) => (
            <li key={step.title} className="panel-soft flex items-center gap-1 px-1.5 py-2 sm:gap-2 sm:px-3 sm:py-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10.5px] font-extrabold text-white sm:h-6 sm:w-6 sm:text-[11.5px]">
                {idx + 1}
              </span>
              <span className="min-w-0">
                {/* 영문은 3열 좁은 칩에서 "Create a roor"처럼 글자가 잘려 → 줄바꿈을 허용한다 (한국어는 한 줄 유지) */}
                <span
                  className={`block text-[10.5px] leading-tight font-extrabold text-slate-800 sm:text-[12.5px] ${
                    locale === "ko" ? "whitespace-nowrap" : "break-words"
                  }`}
                >
                  {step.title}
                </span>
                <span className="hidden text-[10.5px] leading-tight font-semibold text-slate-500 sm:block">{step.desc}</span>
              </span>
            </li>
          ))}
        </ol>

        {/* 📷 사진 넣어 완주 기록증 — 대회 당일·직후 1탭으로 사진 배경 기록증 모달 열기 (PR #85 사진 합성 연결) */}
        <RaceCertificateLauncher
          testId="live-cert-launcher"
          label={
            locale === "ko" ? "📷 사진 넣어 완주 기록증 만들기" : "📷 Make a finish certificate with your photo"
          }
          hint={
            locale === "ko"
              ? "내 사진 한 장 + 완주 기록 → 인스타 스토리용 기록증 카드"
              : "Your photo + finish time → story-ready certificate card"
          }
          className="mt-3 flex w-full items-center rounded-2xl border border-sky-200 bg-gradient-to-r from-sky-50 via-white to-blue-50 px-3.5 py-2.5 text-left shadow-[0_10px_24px_-20px_rgba(37,99,235,0.65)] transition-colors hover:border-blue-300 hover:from-sky-100 hover:to-blue-100 sm:px-4"
        />

        <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
          {locale === "ko" ? (
            <>
              <span className="font-bold text-blue-600">실측</span>은 실제 통과 기록,{" "}
              <span className="font-bold text-slate-600">예상</span>은 최근 페이스로 계산한 위치예요. 휴대폰 GPS 실시간 추적은 준비 중이에요.
            </>
          ) : (
            lv.legendNote
          )}
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400" data-testid="live-cert-entry-note">
          {locale === "ko" ? (
            <>
              대회가 끝나면 각 대회방의 <b className="font-bold text-blue-600">🏅 완주 기록 · 기록증</b>에서 공식 기록을 조회할 수 있어요.{" "}
            </>
          ) : (
            lv.certNote + " "
          )}
          <Link
            href="/ranking?submit=1"
            data-testid="live-ranking-entry"
            className="font-extrabold text-blue-600 hover:underline"
          >
            {lv.rankingSubmit}
          </Link>
        </p>
      </section>

      {/* 응원방 목록 — 검색창 + 지역별 필터 칩 + 카드 지역 배지 (클라이언트 필터) */}
      {rooms.length === 0 ? (
        <section className="space-y-2.5" data-testid="live-room-list-section">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-[14px] font-extrabold text-slate-800">
              {lv.roomsTitle} <span className="text-blue-600">0</span>
            </h2>
            <span className="text-[11px] font-bold text-slate-400">{lv.roomsMeta}</span>
          </div>
          <div className="panel flex flex-col items-center gap-3 px-5 py-10 text-center" data-testid="live-empty">
            <div className="text-[30px]" aria-hidden="true">
              📡
            </div>
            <div>
              <div className="text-[14.5px] font-extrabold text-slate-800">{lv.emptyTitle}</div>
              <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
                {lv.emptyBody}
              </p>
            </div>
            <LiveCreateRoom loggedIn={loggedIn} races={races} variant="empty" />
          </div>
        </section>
      ) : (
        <LiveRoomDirectory items={rooms} todayKey={todayKey} />
      )}

      <p className="px-1 text-center text-[10.5px] text-slate-400">
        {lv.shareNote}
      </p>
    </div>
  );
}
