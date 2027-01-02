import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";

import { KakaoInAppBrowserBar } from "@/components/kakao-inapp-browser-bar";
import { PublicCalendarRsvp } from "@/components/public-calendar-rsvp";
import { PublicGrowthCta } from "@/components/public-growth-cta";
import { getSession, isCrewAdmin, isPlatformAdmin, sessionMemberForCrew } from "@/lib/auth";
import { getOAuthProviderStatus } from "@/lib/oauth";
import { parseAutoRsvpKey } from "@/lib/crew-rsvp";
import { resolveCrewCalendarShareByToken } from "@/lib/crew-calendar-share";
import { loadPublicRsvpWeek } from "@/lib/crew-rsvp-server";
import { isCalendarMonthKey } from "@/lib/crew-events";
import { loadCrewCalendarMonth } from "@/lib/crew-events-server";
import { COUNTRY_COOKIE, getLocaleFromCountry, normalizeCountryCode, todayDateKeyForCountry } from "@/lib/i18n/countries";
import { formatMessage, getMessages } from "@/lib/i18n/messages";
import {
  buildEntryOgDescription,
  buildEntryOgTitle,
  clampEntryDescription,
  entryRunFromRsvpItem,
  pickNextEntryRun,
  type EntryLocale,
  type EntryRunInfo,
} from "@/lib/kakao-entry";
import { isDateKey } from "@/lib/kst";
import {
  CREW_OG_HEIGHT,
  CREW_OG_WIDTH,
  buildCrewOgImageUrl,
  crewOgAltText,
  crewOgVersion,
} from "@/lib/crew-og";
import { SITE_LOCALE, SITE_NAME_EN, SITE_URL } from "@/lib/site-brand";

export const dynamic = "force-dynamic";

const getShared = cache(async (token: string) => resolveCrewCalendarShareByToken(token));

/** 이번 주(오늘~+6일) 참여 체크 항목 — 메타데이터와 페이지가 같은 요청 안에서 한 번만 읽는다 */
const getRsvpWeek = cache(async (token: string, todayKey: string) => {
  const found = await getShared(token);
  if (!found) return null;
  return loadPublicRsvpWeek(found.crew, found.share, { todayKey });
});

type PageProps = {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ month?: string; date?: string; event?: string; autoRsvp?: string }>;
};

/**
 * 카톡·문자 미리보기 — 다음 정기런 일시·장소·지금 참석 인원(실데이터)을 제목/설명에 그대로 담는다.
 *  · 예) 제목   "남문부지런크루 정기런 · 1월 2일 (토) 07:00"
 *        설명   "다음 정기런 1월 2일 (토) 07:00 · 진해루 · 지금 12명 참석 중 — 로그인 없이 이름만 남기면 참석 체크!"
 *  · 이번 주 일정이 없거나 참여 체크가 꺼져 있으면 기존 크루 캘린더 안내 문구로 돌아간다.
 */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { token } = await params;
  const [found, jar] = await Promise.all([getShared(token), cookies()]);
  // 🌐 본문과 같은 기준 — 방문자 국가 쿠키(crewone_country)의 시간대로 "오늘"을 계산한다.
  //  · 자정 경계에서 미리보기(메타)의 다음 정기런과 본문 목록이 하루 어긋나지 않게 한다.
  //  · 쿠키가 없거나 KR 이면 Asia/Seoul 그대로(기존과 동일) · SG/MY/PH 는 Asia/Singapore · Kuala_Lumpur · Manila
  const visitorCountry = normalizeCountryCode(jar.get(COUNTRY_COOKIE)?.value);
  const locale = getLocaleFromCountry(visitorCountry);
  const todayKey = todayDateKeyForCountry(visitorCountry);
  const mt = getMessages(locale).cal;
  if (!found) {
    return {
      title: mt.metaTitle,
      description: mt.metaMissing,
      alternates: { canonical: "/" },
    };
  }
  const { crew, share } = found;
  const uiLocale: EntryLocale = locale === "en" ? "en" : "ko";

  let nextRun: EntryRunInfo | null = null;
  try {
    const week = await getRsvpWeek(token, todayKey);
    if (week) {
      const picked = pickNextEntryRun(week.items.map(entryRunFromRsvpItem), week.todayKey);
      if (picked) nextRun = picked;
    }
  } catch (error) {
    console.error("[cal] metadata next run", error instanceof Error ? error.message : error);
  }

  const url = `${SITE_URL}/cal/${share.token}`;
  const shareInput = nextRun ? { crewName: crew.name, ...nextRun, url, locale: uiLocale } : null;
  // 브라우저 탭 제목 — 루트 레이아우스 title.template 이 " · 크루원" 을 붙인다
  const title = shareInput ? buildEntryOgTitle(shareInput) : formatMessage(mt.metaCrewTitle, { crew: crew.name });
  const description = shareInput
    ? clampEntryDescription(buildEntryOgDescription(shareInput))
    : mt.metaDescription;
  // 카톡 미리보기 이미지 — 기본 크루원 배너 대신 그 크루의 엠블럼 + 크루 이름 + 다음 정기런 카드
  const ogImage = buildCrewOgImageUrl(SITE_URL, {
    type: "cal",
    key: share.token,
    version: crewOgVersion({
      crewName: crew.name,
      crewColor: crew.color,
      avatarUrl: crew.avatar_url,
      updatedAt: crew.updated_at,
      extra: nextRun ? `cal:${nextRun.dateKey ?? ""}:${nextRun.startTime ?? ""}` : "cal",
    }),
  });
  const ogAlt = crewOgAltText(crew.name, "calendar");
  return {
    title,
    description,
    // 추측 불가능한 공유 토큰 페이지 — 검색엔진 색인은 막고 카톡·문자 미리보기만 허용
    robots: { index: false, follow: false },
    alternates: { canonical: `/cal/${share.token}` },
    openGraph: {
      title,
      description,
      url,
      siteName: SITE_NAME_EN,
      locale: locale === "en" ? "en_US" : SITE_LOCALE,
      type: "website",
      ...(ogImage
        ? { images: [{ url: ogImage, width: CREW_OG_WIDTH, height: CREW_OG_HEIGHT, alt: ogAlt }] }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(ogImage ? { images: [ogImage] } : {}),
    },
  };
}

/**
 * 공개 크루 캘린더 — `/cal/{token}` (카톡방에 던진 링크 하나로 1탭 진입하는 첫 화면 · 원스텝 캘린더 스타일)
 *  · 크루방 캘린더의 [🔗 링크 복사] 로 만든 공유 링크 · 로그인 없이 열람
 *  · 크루 일정(제목·종류·날짜·시간·장소·메모·반복·정기런) + 정기런만 공개
 *    — 작성자 이름 · 크루원 이름 · 대회 참가자 명단은 표시하지 않는다
 *  · 레이아웃(위→아래): ① 카톡 인앱 브라우저일 때만 얇은 [외부 브라우저로 열기] 바
 *      ② 크루명 + 월간 달력(< 2027년 1월 > 오늘) — 날짜 셀 탭 즉시 선택
 *      ③ 선택한 날짜의 「참여(투표) 박스」 하나 — 같은 날 일정이 여러 개면 눌러서 전환
 *  · 카톡 인앱 브라우저로 열면 [외부 브라우저로 열기] 한 탭 — 이미 로그인된 폰 브라우저 세션으로 이어 간다
 *  · 비로그인 게스트: [💬 카카오로 1초 참여] → 카카오 로그인 후 ?autoRsvp=<일정>&from=kakao 로 돌아오면 회원 이름으로 참석 체크 자동 완료
 *      · 이름만 남기고 싶으면 [이름만 입력하고 참석] · [1초 가입하고 참석 →] → 가입 후 이 화면으로 복귀
 *    로그인한 비크루원: [🙋 참여 체크] + [크루 가입 신청 →]
 *    승인 크루원: 참석 상태에 따라 [🙋 참여 체크] / [✅ 참석 완료 · 취소]
 *  · 달 이동(< > · 오늘)은 GET /api/public/calendar/{token}?month=YYYY-MM · 선택한 날짜·일정은 ?month=&date=&event= 로 동기화
 *  · 동적 OG 메타데이터(다음 정기런·엠블럼 이미지)는 기존 그대로
 */
export default async function SharedCrewCalendarPage({ params, searchParams }: PageProps) {
  const [{ token }, sp, session] = await Promise.all([params, searchParams, getSession()]);
  const found = await getShared(token);
  if (!found) notFound();
  const { crew, share } = found;
  // ?autoRsvp=<targetType>:<targetId>:<YYYY-MM-DD> (카카오 로그인 복귀) 가 있으면 그 일정·날짜를 바로 선택한다
  const autoRsvpKey = parseAutoRsvpKey(sp.autoRsvp);
  const autoRsvpParts = autoRsvpKey ? autoRsvpKey.split(":") : null;
  const autoRsvpDate = autoRsvpKey ? autoRsvpKey.slice(-10) : null;
  // 딥링크 — ?date=YYYY-MM-DD 로 그 날을 바로 선택, 달이 없으면 그 날의 달을 연다 (?event= 는 그 일정을 선택)
  const selectedDate = isDateKey(sp.date) ? sp.date : autoRsvpDate && isDateKey(autoRsvpDate) ? autoRsvpDate : null;
  const monthParam = isCalendarMonthKey(sp.month) ? sp.month : (selectedDate ? selectedDate.slice(0, 7) : null);
  const eventParam = typeof sp.event === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(sp.event) ? sp.event : null;
  const autoTargetId = autoRsvpParts && autoRsvpParts[1] && /^[A-Za-z0-9_-]{1,64}$/.test(autoRsvpParts[1]) ? autoRsvpParts[1] : null;
  const focusEventId = eventParam ?? autoTargetId;
  const crewLite = { id: crew.id, card_customization: crew.card_customization, name: crew.name };

  // 🌐 공유 캘린더 UTC+8 대응 — 방문자의 국가 쿠키(crewone_country) 시간대로 "오늘"을 계산한다.
  //  · 쿠키가 없거나 KR 이면 Asia/Seoul 그대로 · SG/MY/PH 는 Asia/Singapore · Kuala_Lumpur · Manila
  const visitorCountry = normalizeCountryCode((await cookies()).get(COUNTRY_COOKIE)?.value);
  const todayKey = todayDateKeyForCountry(visitorCountry);

  const [initialMonth, cachedWeek] = await Promise.all([
    loadCrewCalendarMonth(crewLite, monthParam, { canManage: false, publicView: true, todayKey }),
    getRsvpWeek(token, todayKey),
  ]);
  const rsvpWeek = cachedWeek ?? (await loadPublicRsvpWeek(crewLite, share, { todayKey }));

  // 로그인한 해당 크루 크루장·운영진(또는 플랫폼 관리자)이면 공개 캘린더에서도 참여 체크를 삭제할 수 있다
  const scoped = session ? sessionMemberForCrew(session, crew.id) : null;
  const approvedScoped = scoped && (scoped.membership.joinStatus ?? "approved") === "approved" ? scoped : null;
  const canManageRsvps = Boolean(
    approvedScoped && (isCrewAdmin(approvedScoped.member) || isPlatformAdmin(approvedScoped.member)),
  );

  // 크루원이 공유 링크로 들어왔을 때 같은 날짜의 크루방 캘린더(참석 버튼 있음)로 바로 이어지게 — 로그인 링크 복귀 대상
  const deepParams = new URLSearchParams();
  if (monthParam) deepParams.set("month", monthParam);
  if (selectedDate) deepParams.set("date", selectedDate);
  if (focusEventId) deepParams.set("event", focusEventId);
  const roomCalendarHref = `/crews/${crew.id}/calendar${deepParams.toString() ? `?${deepParams.toString()}` : ""}`;
  // 로그인 후에는 원래 보던 크루방 캘린더(날짜·일정 포함)로 바로 복귀한다
  const loginHref = `/login?next=${encodeURIComponent(roomCalendarHref)}`;
  // 1초 가입 후에는 이 공개 캘린더(보던 날짜·일정)로 다시 돌아온다 — 로그인하면 이름이 채워져 바로 1탭 참석
  const selfHref = `/cal/${share.token}${deepParams.toString() ? `?${deepParams.toString()}` : ""}`;
  const signupHref = `/login?tab=signup&next=${encodeURIComponent(selfHref)}`;
  // 로그인했지만 이 크루 크루원이 아니면 — 광장 크루 소개 모달의 가입 신청으로 바로 연결
  const joinHref = `/lounge?tab=crews&crew=${encodeURIComponent(crew.id)}`;

  const viewerMode: "guest" | "member" | "nonMember" = !session ? "guest" : approvedScoped ? "member" : "nonMember";
  // [💬 카카오로 1초 참여] 버튼 — 카카오 OAuth 키가 등록된 환경에서만 실제 로그인으로 넘어간다
  const kakaoOAuthReady = getOAuthProviderStatus().kakao;

  return (
    <div className="space-y-4" data-testid="shared-calendar-page">
      {/* ① 카톡 인앱 브라우저일 때만 보이는 [외부 브라우저로 열기] 안내 바 (일반 브라우저·PWA 에서는 렌더 안 함) */}
      <KakaoInAppBrowserBar />
      {/* ② 크루 캘린더(최상단 달력) → ③ 선택한 날짜의 참여 박스 */}
      <PublicCalendarRsvp
        token={share.token}
        crewId={crew.id}
        crewName={crew.name}
        initialTodayKey={rsvpWeek.todayKey}
        initialEnabled={rsvpWeek.enabled}
        initialItems={rsvpWeek.items}
        initialMonth={initialMonth}
        initialSelectedDate={selectedDate}
        initialFocusEvent={focusEventId}
        canManage={canManageRsvps}
        viewer={{
          mode: viewerMode,
          memberName: session?.member.name ?? null,
          loginHref,
          signupHref,
          joinHref,
          selfHref,
          kakaoOAuthReady,
        }}
      >
        {!session ? <PublicGrowthCta variant="calendar" crewId={crew.id} crewName={crew.name} /> : null}
      </PublicCalendarRsvp>
    </div>
  );
}
