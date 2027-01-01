import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { LoginView } from "@/components/login-view";
import { getSession } from "@/lib/auth";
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
  searchParams: Promise<{ country?: string }>;
}): Promise<Metadata> {
  const sp = await searchParams;
  const cookieCountryRaw = (await cookies()).get(COUNTRY_COOKIE)?.value;
  const country: CountryCode = isCountryCode(sp.country?.toUpperCase())
    ? (sp.country!.toUpperCase() as CountryCode)
    : normalizeCountryCode(cookieCountryRaw);
  return { title: getLocaleFromCountry(country) === "en" ? "Log in · Sign up" : "로그인 · 회원가입" };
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
