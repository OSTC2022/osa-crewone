import type { MetadataRoute } from "next";

import { GUIDES } from "@/lib/guides";
import { SITE_URL } from "@/lib/site-brand";

type SitemapEntry = {
  path: string;
  changeFrequency: NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>;
  priority: number;
};

/** 검색에 노출할 공개 페이지 — 로그인·관리자·API 경로는 넣지 않는다 */
const PUBLIC_PAGES: SitemapEntry[] = [
  { path: "/", changeFrequency: "daily", priority: 1.0 },
  // 🌏 English landing (SG · MY · PH) — 한국어 홈과 hreflang 상호 연결
  { path: "/en", changeFrequency: "daily", priority: 0.8 },
  { path: "/lounge", changeFrequency: "daily", priority: 0.8 },
  { path: "/live", changeFrequency: "daily", priority: 0.7 },
  { path: "/ranking", changeFrequency: "daily", priority: 0.8 },
  { path: "/guides", changeFrequency: "weekly", priority: 0.8 },
  { path: "/board", changeFrequency: "daily", priority: 0.7 },
  { path: "/shop", changeFrequency: "weekly", priority: 0.6 },
  { path: "/hall", changeFrequency: "weekly", priority: 0.5 },
  { path: "/terms", changeFrequency: "yearly", priority: 0.3 },
  { path: "/privacy", changeFrequency: "yearly", priority: 0.3 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  const fixedPages: MetadataRoute.Sitemap = PUBLIC_PAGES.map((page) => ({
    url: page.path === "/" ? SITE_URL : `${SITE_URL}${page.path}`,
    lastModified,
    changeFrequency: page.changeFrequency,
    priority: page.priority,
    // 홈 ↔ /en 은 같은 서비스의 한/영 랜딩 — hreflang 로 서로를 가리킨다
    ...(page.path === "/" || page.path === "/en"
      ? {
          alternates: {
            languages: {
              ko: SITE_URL,
              en: `${SITE_URL}/en`,
              "x-default": SITE_URL,
            },
          },
        }
      : {}),
  }));
  // 러닝 가이드 상세 — lib/guides.ts GUIDES 배열에 글을 추가하면 사이트맵에도 자동으로 들어온다.
  const guidePages: MetadataRoute.Sitemap = GUIDES.map((guide) => ({
    url: `${SITE_URL}/guides/${guide.slug}`,
    lastModified: new Date(`${guide.updatedAt}T00:00:00+09:00`),
    changeFrequency: "monthly",
    priority: 0.7,
  }));
  return [...fixedPages, ...guidePages];
}
