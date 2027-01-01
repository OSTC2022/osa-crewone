import type { Metadata } from "next";

import { GuidesHub } from "@/components/guides/guides-hub";
import { getSession, isPlatformAdmin } from "@/lib/auth";
import {
  GUIDES,
  GUIDE_CATEGORIES,
  filterGuideCategoriesForViewer,
  filterGuidesForViewer,
  toGuideCardData,
} from "@/lib/guides";
import { buildGuidesHubJsonLd, serializeJsonLd } from "@/lib/guides-jsonld";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import {
  SITE_LOCALE,
  SITE_NAME,
  SITE_OG_IMAGE,
  SITE_OG_IMAGE_ALT,
  SITE_OG_IMAGE_HEIGHT,
  SITE_OG_IMAGE_WIDTH,
} from "@/lib/site-brand";

export async function generateMetadata(): Promise<Metadata> {
  const gt = getMessages(await getRequestLocale()).guides;
  const keywords =
    gt.metaKeywords === ""
      ? undefined
      : gt.metaKeywords.split(",").map((k) => k.trim()).filter(Boolean);
  return {
    title: gt.metaTitle,
    description: gt.metaDesc,
    keywords,
    alternates: { canonical: "/guides" },
    openGraph: {
      title: `${gt.metaTitle} · ${SITE_NAME}`,
      description: gt.metaDesc,
      url: "/guides",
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
      title: `${gt.metaTitle} · ${SITE_NAME}`,
      description: gt.metaDesc,
      images: [SITE_OG_IMAGE],
    },
  };
}

/**
 * /guides — 크루원 공개 러닝 가이드 허브 (비로그인 200 · (site) 레이아웃 안)
 *  · 카테고리 필터: 전체 · 크루 운영 · 러닝·마라톤 · 보강운동 · 서비스 안내
 *  · CollectionPage + ItemList + BreadcrumbList JSON-LD
 *  · 🔒 보강운동 블라인드 — 일반 회원(비로그인 포함)에게는 「보강운동」 카테고리·글 카드를 숨긴다.
 *    관리자(platform_role === 'admin')에게만 그대로 보인다. QA 전용: 비프로덕션에서 ?preview=admin.
 */
export default async function GuidesPage({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string }>;
}) {
  const sp = await searchParams;
  const preview = process.env.VERCEL_ENV === "production" ? null : sp.preview;
  const session = await getSession();
  const isAdmin = preview === "admin" || isPlatformAdmin(session?.member);
  const guides = filterGuidesForViewer(GUIDES, isAdmin);
  const categories = filterGuideCategoriesForViewer(GUIDE_CATEGORIES, isAdmin);
  return (
    <>
      <GuidesHub guides={guides.map(toGuideCardData)} categories={categories} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildGuidesHubJsonLd(guides)) }}
      />
    </>
  );
}
