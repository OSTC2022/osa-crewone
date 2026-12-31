import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Noto_Sans_KR } from "next/font/google";

import { InviteTracker } from "@/components/invite-tracker";
import { getRequestLocale } from "@/lib/i18n/server";

import {
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_LANG,
  SITE_LOCALE,
  SITE_LOGO_PATH,
  SITE_NAME,
  SITE_NAME_EN,
  SITE_OG_IMAGE,
  SITE_OG_IMAGE_ALT,
  SITE_OG_IMAGE_HEIGHT,
  SITE_OG_IMAGE_WIDTH,
  SITE_TITLE,
  SITE_URL,
} from "@/lib/site-brand";
import "./globals.css";

const geistSans = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

const notoSansKr = Noto_Sans_KR({
  subsets: ["latin"],
  weight: ["400", "500", "700", "800"],
  variable: "--font-noto-sans-kr",
  display: "swap",
});

/**
 * 네이버 서치어드바이저 소유확인 코드.
 * Vercel 환경변수 NEXT_PUBLIC_NAVER_SITE_VERIFICATION 이 없어도 crewone.co.kr 기본 코드를 항상 출력한다.
 */
const NAVER_SITE_VERIFICATION =
  process.env.NEXT_PUBLIC_NAVER_SITE_VERIFICATION?.trim() || "d54b310226cb040a79c9cdf5d5d266cbebd76910";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  const siteName = locale === "en" ? SITE_NAME_EN : SITE_NAME;
  return {
  metadataBase: new URL(SITE_URL),
  title: {
    default: locale === "en" ? SITE_NAME_EN : SITE_TITLE,
    template: `%s · ${siteName}`,
  },
  description: SITE_DESCRIPTION,
  keywords: SITE_KEYWORDS,
  applicationName: SITE_NAME,
  authors: [{ name: SITE_NAME, url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  alternates: { canonical: "/" },
  ...(NAVER_SITE_VERIFICATION
    ? { verification: { other: { "naver-site-verification": NAVER_SITE_VERIFICATION } } }
    : {}),
  // 파비콘·홈 화면 아이콘 — Google Search 파비콘 안내(정사각 1:1, 48px 보다 큰 아이콘 권장, 안정된 URL)에 맞춰
  //  검색용 <link rel="icon">은 쿼리 없는 정적 PNG(32·48·96·192)와 /favicon.ico 안정 경로로 노출한다.
  //  · favicon.ico — app/favicon.ico 파일 규약으로 Next 가 자동 출력(브라우저 탭·직접 요청 /favicon.ico)
  //  · shortcut "/favicon.ico" — /favicon.ico 안정 URL 명시
  //  · apple-touch-icon.png — iOS 홈 화면 아이콘 1개
  //  · PWA 홈 화면 아이콘(192·512·maskable)은 app/manifest.ts(manifest.webmanifest)가 참조하고,
  //    public/ 아이콘 파일은 그대로 유지한다.
  icons: {
    icon: [
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-48x48.png", sizes: "48x48", type: "image/png" },
      { url: "/favicon-96x96.png", sizes: "96x96", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  manifest: "/manifest.webmanifest",
  openGraph: {
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    siteName: SITE_NAME,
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
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [SITE_OG_IMAGE],
  },
  };
}

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
};

/** WebSite · Organization JSON-LD — 네이버·구글 검색에 사이트명·로고·공식 주소를 알려 준다 */
const SITE_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: `${SITE_URL}/`,
      name: SITE_NAME,
      alternateName: [SITE_NAME_EN, `${SITE_NAME} ${SITE_NAME_EN}`],
      description: SITE_DESCRIPTION,
      inLanguage: SITE_LOCALE.replace("_", "-"),
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      alternateName: SITE_NAME_EN,
      url: SITE_URL,
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}${SITE_LOGO_PATH}`,
        width: 512,
        height: 512,
      },
    },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang={SITE_LANG} className={`${geistSans.variable} ${geistMono.variable} ${notoSansKr.variable} h-full`}>
      <body className="flex min-h-full flex-col bg-[#f2f7ff] font-sans text-slate-900 antialiased">
        <InviteTracker />
        {children}
        <script
          type="application/ld+json"
          // JSON 안의 '<' 가 HTML 로 해석되지 않도록 이스케이프한다
          dangerouslySetInnerHTML={{ __html: JSON.stringify(SITE_JSON_LD).replace(/</g, "\\u003c") }}
        />
      </body>
    </html>
  );
}
