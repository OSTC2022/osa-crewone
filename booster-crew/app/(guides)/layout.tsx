import { AppNavTracker } from "@/components/app-nav-tracker";
import { LocaleProvider } from "@/components/i18n/locale-provider";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { VersionUpdater } from "@/components/version-updater";
import { getRequestCountry } from "@/lib/i18n/server";

/**
 * 크루원 러닝 가이드(/guides · /guides/[slug]) 전용 레이아웃.
 *
 *  · (site) 레이아웃과 같은 헤더·푸터를 쓰되, (site)/loading.tsx 스트리밍 경계 밖에 두어
 *    없는 슬러그의 notFound() 가 실제 HTTP 404 로 나가게 한다 (soft 404 방지).
 *  · 로그인·redirect 없음 — 비로그인 방문자에게 항상 HTTP 200 으로 열린다(SEO 공개 라우트).
 */
export default async function GuidesLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const initialCountry = await getRequestCountry();
  return (
    <LocaleProvider initialCountry={initialCountry}>
      <div className="crewone-bg flex min-h-screen flex-col">
        <AppNavTracker />
        <VersionUpdater />
        <SiteHeader />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-7 sm:px-6 sm:pb-8 lg:px-8">{children}</main>
        <SiteFooter />
      </div>
    </LocaleProvider>
  );
}
