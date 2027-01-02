import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { KakaoInAppBrowserBar } from "@/components/kakao-inapp-browser-bar";
import { LoginView } from "@/components/login-view";
import { getSession } from "@/lib/auth";
import {
  CREW_OG_HEIGHT,
  CREW_OG_WIDTH,
  buildCrewOgImageUrl,
  crewOgAltText,
  crewOgVersion,
} from "@/lib/crew-og";
import { findCrewByInviteCode } from "@/lib/crew-training-data";
import { SITE_NAME_EN, SITE_URL } from "@/lib/site-brand";
import {
  COUNTRY_COOKIE,
  getLocaleFromCountry,
  isCountryCode,
  normalizeCountryCode,
  type CountryCode,
} from "@/lib/i18n/countries";
import { getOAuthProviderStatus, isOAuthProvider, oauthErrorMessage } from "@/lib/oauth";

export const dynamic = "force-dynamic";

/**
 * 탭 제목도 화면과 같은 국가 기준으로 — ?country= 우선, 없으면 crewone_country 쿠키.
 *  · KR(ko): "로그인 · 회원가입 · CrewOne" · 해외(en): "Log in · Sign up · CrewOne"
 *    (" · CrewOne" 접미사는 루트 레이아웃 title.template 이 붙인다)
 */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ country?: string; code?: string }>;
}): Promise<Metadata> {
  const sp = await searchParams;
  const cookieCountryRaw = (await cookies()).get(COUNTRY_COOKIE)?.value;
  const country: CountryCode = isCountryCode(sp.country?.toUpperCase())
    ? (sp.country!.toUpperCase() as CountryCode)
    : normalizeCountryCode(cookieCountryRaw);
  const title = getLocaleFromCountry(country) === "en" ? "Log in · Sign up" : "로그인 · 회원가입";
  const en = title === "Log in · Sign up";
  // 크루 초대 링크(/login?code={초대코드}) — 카톡에 붙이면 기본 배너 대신 그 크루 엠블럼 + 초대 카드
  const inviteCode = (sp.code ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  let crew: Awaited<ReturnType<typeof findCrewByInviteCode>> = null;
  if (inviteCode) {
    try {
      crew = await findCrewByInviteCode(inviteCode);
    } catch (error) {
      console.error("[login] invite metadata", error instanceof Error ? error.message : error);
    }
  }
  if (!crew) return { title };
  const crewCode = (crew.invite_code ?? inviteCode).toUpperCase();
  const inviteTitle = en ? `Join ${crew.name} on CrewOne` : `${crew.name} 크루 초대`;
  const inviteDescription = en
    ? `Tap the link and sign up to join ${crew.name}`
    : "링크 누르고 가입하면 바로 크루에 합류할 수 있어요";
  const ogImage = buildCrewOgImageUrl(SITE_URL, {
    type: "invite",
    key: crewCode,
    version: crewOgVersion({
      crewName: crew.name,
      crewColor: crew.color,
      avatarUrl: crew.avatar_url,
      updatedAt: crew.updated_at,
      extra: "invite",
    }),
  });
  const ogAlt = crewOgAltText(crew.name, "invite");
  return {
    title: inviteTitle,
    description: inviteDescription,
    openGraph: {
      title: inviteTitle,
      description: inviteDescription,
      url: `${SITE_URL}/login?code=${encodeURIComponent(crewCode)}`,
      siteName: SITE_NAME_EN,
      type: "website",
      ...(ogImage
        ? { images: [{ url: ogImage, width: CREW_OG_WIDTH, height: CREW_OG_HEIGHT, alt: ogAlt }] }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: inviteTitle,
      description: inviteDescription,
      ...(ogImage ? { images: [ogImage] } : {}),
    },
  };
}

function sanitizeNext(value: string | undefined): string {
  if (!value) return "";
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/login")) return "";
  return value;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    code?: string;
    next?: string;
    tab?: string;
    mode?: string;
    reset?: string;
    oauth_error?: string;
    provider?: string;
    country?: string;
  }>;
}) {
  const sp = await searchParams;
  const session = await getSession();
  const nextPath = sanitizeNext(sp.next);
  // 이미 로그인한 크루원은 크루원 메인 홈으로 자동 이동 (next가 있으면 그곳으로)
  if (session) redirect(nextPath || "/home");

  const initialCode = (sp.code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  const initialMode: "solo" | "join" | "create" =
    sp.mode === "create" || sp.tab === "create"
      ? "create"
      : sp.mode === "join" || sp.tab === "join" || initialCode
        ? "join"
        : "solo";
  const initialTab: "login" | "signup" =
    sp.tab === "login" ? "login" : sp.tab === "signup" || sp.tab === "create" || sp.tab === "join" || initialCode
      ? "signup"
      : "login";
  // 🌐 지구본 국가 선택 — ?country=SG 우선, 없으면 crewone_country 쿠키, 둘 다 없으면 KR
  const cookieCountryRaw = (await cookies()).get(COUNTRY_COOKIE)?.value;
  const initialCountry: CountryCode = isCountryCode(sp.country?.toUpperCase())
    ? (sp.country!.toUpperCase() as CountryCode)
    : normalizeCountryCode(cookieCountryRaw);
  const notice =
    sp.reset === "1"
      ? initialCountry === "KR"
        ? "비밀번호를 변경했습니다. 새 비밀번호로 로그인해 주세요."
        : "Password changed. Please log in with your new password."
      : "";
  // 카카오톡 인앱 브라우저(KAKAOTALK UA)로 /login?next=/pace 를 열었을 때만 짧은 「브라우저에서 열기」 안내 1줄
  const userAgent = (await headers()).get("user-agent") ?? "";
  const kakaoHint = /KAKAOTALK/i.test(userAgent) && (nextPath === "/pace" || nextPath.startsWith("/pace?"));

  // 소셜 로그인(카카오·구글) — 키가 등록된 provider 여부만 전달한다(키 값은 절대 내보내지 않음)
  const oauthProviders = getOAuthProviderStatus();
  const oauthError = oauthErrorMessage(sp.oauth_error);
  const oauthProvider = isOAuthProvider(sp.provider) ? sp.provider : null;

  return (
    <div className="mx-auto max-w-xl py-4">
      {/* 카톡 인앱 브라우저일 때만 — 이미 로그인한 폰 브라우저로 이어 열도록 [외부 브라우저로 열기] 안내 */}
      <KakaoInAppBrowserBar className="mb-4" />
      <LoginView
        initialCode={initialCode}
        nextPath={nextPath}
        initialTab={initialTab}
        initialMode={initialMode}
        notice={notice}
        kakaoHint={kakaoHint}
        oauthProviders={oauthProviders}
        oauthError={oauthError}
        oauthErrorProvider={oauthProvider}
        initialCountry={initialCountry}
      />
    </div>
  );
}
