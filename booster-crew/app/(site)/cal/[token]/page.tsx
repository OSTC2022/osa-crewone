import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { CrewCalendarBoard } from "@/components/crew-calendar-board";
import { PublicCalendarRsvp } from "@/components/public-calendar-rsvp";
import { PublicGrowthCta } from "@/components/public-growth-cta";
import { getSession, isCrewAdmin, isPlatformAdmin, sessionMemberForCrew } from "@/lib/auth";
import { resolveCrewCalendarShareByToken } from "@/lib/crew-calendar-share";
import { loadPublicRsvpWeek } from "@/lib/crew-rsvp-server";
import { isCalendarMonthKey } from "@/lib/crew-events";
import { loadCrewCalendarMonth } from "@/lib/crew-events-server";
import { COUNTRY_COOKIE, getLocaleFromCountry, normalizeCountryCode, todayDateKeyForCountry } from "@/lib/i18n/countries";
import { formatMessage, getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { isDateKey } from "@/lib/kst";
import {
  SITE_LOCALE,
  SITE_NAME,
  SITE_NAME_EN,
  SITE_OG_IMAGE,
  SITE_OG_IMAGE_ALT,
  SITE_OG_IMAGE_HEIGHT,
  SITE_OG_IMAGE_WIDTH,
  SITE_TITLE,
  SITE_URL,
} from "@/lib/site-brand";

export const dynamic = "force-dynamic";

const getShared = cache(async (token: string) => resolveCrewCalendarShareByToken(token));

type PageProps = {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ month?: string; date?: string; event?: string }>;
};

/** 카톡·문자 미리보기 — `[크루명] 크루 캘린더` */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { token } = await params;
  const [found, locale] = await Promise.all([getShared(token), getRequestLocale()]);
  const mt = getMessages(locale).cal;
  if (!found) {
    return {
      title: mt.metaTitle,
      description: mt.metaMissing,
      alternates: { canonical: "/" },
    };
  }
  const { crew, share } = found;
  const title = formatMessage(mt.metaCrewTitle, { crew: crew.name });
  const description = mt.metaDescription;
  const url = `${SITE_URL}/cal/${share.token}`;
  return {
    title: `${title} · ${SITE_NAME}`,
    description,
    // 추측 불가능한 공유 토큰 페이지 — 검색엔진 색인은 막고 카톡·문자 미리보기만 허용
    robots: { index: false, follow: false },
    alternates: { canonical: `/cal/${share.token}` },
    openGraph: {
      title: `${title} · ${SITE_TITLE}`,
      description,
      url,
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
    twitter: {
      card: "summary_large_image",
      title: `${title} · ${SITE_NAME}`,
      description,
      images: [SITE_OG_IMAGE],
    },
  };
}

/**
 * 공개 크루 캘린더 — `/cal/{token}`
 *  · 크루방 캘린더의 [🔗 링크 복사] 로 만든 공유 링크 · 로그인 없이 열람(읽기 전용)
 *  · 크루 일정(제목·종류·날짜·시간·장소·메모·반복·정기런) + 정기런만 공개
 *    — 작성자 이름 · 크루원 이름 · 대회 참가자 명단은 표시하지 않는다
 *  · 이번 주 정기런·일정은 이름(닉네임)만으로 간편 참여 체크(RSVP) — 현재 인원·닉네임 목록 바로 표시
 *    (레이트 리밋·중복 방지·운영진 삭제, 전화번호 등 개인정보 없음 · 크루장·운영진이 받기를 끌 수 있음)
 *  · 비로그인 방문자에게는 크루 참여 / 내 크루 캘린더 무료로 만들기 CTA 를 하단에 조용히 연결
 *  · 달 이동(< > · 좌우 스와이프 · 오늘)은 GET /api/public/calendar/{token}?month=YYYY-MM
 */
export default async function SharedCrewCalendarPage({ params, searchParams }: PageProps) {
  const [{ token }, sp, session] = await Promise.all([params, searchParams, getSession()]);
  const found = await getShared(token);
  if (!found) notFound();
  const { crew, share } = found;
  // 딥링크 — ?date=YYYY-MM-DD 로 그 날을 바로 선택, 달이 없으면 그 날의 달을 연다 (?event= 는 그 일정 카드로 스크롤)
  const selectedDate = isDateKey(sp.date) ? sp.date : null;
  const monthParam = isCalendarMonthKey(sp.month) ? sp.month : (selectedDate ? selectedDate.slice(0, 7) : null);
  const focusEventId = typeof sp.event === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(sp.event) ? sp.event : null;
  const crewLite = { id: crew.id, card_customization: crew.card_customization, name: crew.name };

  // 🌐 공유 캘린더 UTC+8 대응 — 방문자의 국가 쿠키(crewone_country) 시간대로 "오늘"을 계산한다.
  //  · 쿠키가 없거나 KR 이면 Asia/Seoul 그대로(기존과 완전히 같음) · SG/MY/PH 는 Asia/Singapore · Kuala_Lumpur · Manila
  const visitorCountry = normalizeCountryCode((await cookies()).get(COUNTRY_COOKIE)?.value);
  const todayKey = todayDateKeyForCountry(visitorCountry);
  const locale = getLocaleFromCountry(visitorCountry);
  const ct = getMessages(locale).cal;

  const [initialMonth, rsvpWeek] = await Promise.all([
    loadCrewCalendarMonth(crewLite, monthParam, { canManage: false, publicView: true, todayKey }),
    loadPublicRsvpWeek(crewLite, share, { todayKey }),
  ]);

  // 로그인한 해당 크루 크루장·운영진(또는 플랫폼 관리자)이면 공개 캘린더에서도 참여 체크를 삭제할 수 있다
  const scoped = session ? sessionMemberForCrew(session, crew.id) : null;
  const approvedScoped = scoped && (scoped.membership.joinStatus ?? "approved") === "approved" ? scoped : null;
  const canManageRsvps = Boolean(
    approvedScoped && (isCrewAdmin(approvedScoped.member) || isPlatformAdmin(approvedScoped.member)),
  );

  // 크루원이 공유 링크로 들어왔을 때 같은 날짜의 크루방 캘린더(참여 버튼 있음)로 바로 이어지게
  const deepParams = new URLSearchParams();
  if (monthParam) deepParams.set("month", monthParam);
  if (selectedDate) deepParams.set("date", selectedDate);
  const roomCalendarHref = `/crews/${crew.id}/calendar${deepParams.toString() ? `?${deepParams.toString()}` : ""}`;
  const loginHref = `/login?next=${encodeURIComponent(roomCalendarHref)}`;

  return (
    <div className="space-y-4" data-testid="shared-calendar-page">
      <div
        className="panel flex flex-wrap items-center justify-between gap-2 p-3.5"
        data-testid="shared-calendar-guest-banner"
      >
        <div className="min-w-0">
          <p className="text-[13.5px] font-extrabold text-slate-900">
            {formatMessage(ct.bannerTitle, { crew: crew.name })}
          </p>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">
            {ct.bannerDescription}
          </p>
        </div>
        {session ? (
          <Link
            href={roomCalendarHref}
            data-testid="shared-calendar-room-link"
            className="btn-primary !h-9 !px-3.5 !py-0 !text-[12.5px]"
          >
            {ct.goRoom}
          </Link>
        ) : (
          <Link
            href={loginHref}
            data-testid="shared-calendar-login-button"
            className="btn-primary !h-9 !px-3.5 !py-0 !text-[12.5px]"
          >
            {ct.loginAndGo}
          </Link>
        )}
      </div>

      <PublicCalendarRsvp
        token={share.token}
        crewId={crew.id}
        crewName={crew.name}
        initialTodayKey={rsvpWeek.todayKey}
        initialEnabled={rsvpWeek.enabled}
        initialFrom={rsvpWeek.from}
        initialTo={rsvpWeek.to}
        initialItems={rsvpWeek.items}
        canManage={canManageRsvps}
      />

      <CrewCalendarBoard
        initialMonth={initialMonth}
        initialDdaySetting={{ enabled: false, sourceType: "auto" }}
        initialDday={null}
        publicToken={token}
        initialSelectedDate={selectedDate}
        initialFocusEventId={focusEventId}
      />

      {!session ? <PublicGrowthCta variant="calendar" crewId={crew.id} crewName={crew.name} /> : null}
    </div>
  );
}
