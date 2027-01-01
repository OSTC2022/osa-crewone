import { NextResponse, type NextRequest } from "next/server";

import { COUNTRY_COOKIE } from "@/lib/i18n/countries";
import { INVITE_COOKIE, INVITE_COOKIE_MAX_AGE, sanitizeInviteSlug } from "@/lib/invite-links";

/** 국가 쿠키 유지 기간 — components/global/country-globe-switcher.tsx 의 persistCountryPreference 와 같은 1년 */
const COUNTRY_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
/** 🌏 /en 영문 랜딩 첫 방문의 기본 국가 — English 로케일(SG · MY · PH 중 기본 화면 국가) */
const EN_LANDING_DEFAULT_COUNTRY = "SG";

/**
 * 크루원(CrewOne) 프록시(Next 16 구 middleware) — 초대 링크 ?from=<slug> 첫 유입 캡처 +
 * 🌏 /en 영문 랜딩 첫 방문의 기본 국가 쿠키를 담당한다.
 *
 *  · 어느 경로든 쿼리 파라미터 from 이 있으면 [a-z0-9_-]{1,40}(소문자 변환)으로 정제해
 *    First-touch 쿠키 crewone_from(30일 · Path=/ · SameSite=Lax)에 저장한다.
 *  · 이미 유효한 슬러그가 쿠키에 있으면 덮어쓰지 않는다(첫 유입 유지 — 빈 값·잘못된 값일 때만 새로 저장).
 *  · /en(영문 랜딩)을 국가 쿠키 없이 처음 열면 crewone_country=SG 를 저장한다 —
 *    같은 요청부터 <html lang="en"> · 영문 메타데이터 · 영문 헤더/푸터로 렌더되고,
 *    방문자가 국가를 고르면(예: /login?country=MY) 그 값이 우선한다.
 *  · 화면 렌더링은 절대 막지 않는다 — 응답을 그대로 통과시키고 쿠키만 얹는다.
 *  · 방문 카운트는 InviteTracker(클라이언트)가 POST /api/track/invite 로 세션당 1회 기록한다.
 *  · 보안 헤더·인증·API 라우트는 건드리지 않는다(api·정적 파일은 matcher 에서 제외).
 */
export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isEnLanding = pathname === "/en" || pathname === "/en/";
  const hasCountryCookie = Boolean(request.cookies.get(COUNTRY_COOKIE)?.value?.trim());
  const setEnLandingCountry = isEnLanding && !hasCountryCookie;

  const fromParam = request.nextUrl.searchParams.get("from");
  const slug = fromParam === null ? null : sanitizeInviteSlug(fromParam);
  // First-touch — 기존 값이 있으면 유지
  const existing = sanitizeInviteSlug(request.cookies.get(INVITE_COOKIE)?.value);
  const setInviteCookie = Boolean(slug) && !existing;

  if (!setEnLandingCountry && !setInviteCookie) return NextResponse.next();

  if (setEnLandingCountry) request.cookies.set(COUNTRY_COOKIE, EN_LANDING_DEFAULT_COUNTRY);
  const response = NextResponse.next({ request: { headers: request.headers } });

  if (setEnLandingCountry) {
    response.cookies.set(COUNTRY_COOKIE, EN_LANDING_DEFAULT_COUNTRY, {
      maxAge: COUNTRY_COOKIE_MAX_AGE,
      path: "/",
      sameSite: "lax",
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
    });
  }

  if (setInviteCookie && slug) {
    response.cookies.set(INVITE_COOKIE, slug, {
      maxAge: INVITE_COOKIE_MAX_AGE,
      path: "/",
      sameSite: "lax",
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
    });
  }
  return response;
}

export const config = {
  matcher: [
    // API·정적 파일·이미지 등 확장자가 있는 경로는 제외 — 페이지만 본다
    "/((?!api|_next/static|_next/image|favicon.ico|manifest.webmanifest|robots.txt|sitemap.xml|sw.js|.*\\..*).*)",
  ],
};
