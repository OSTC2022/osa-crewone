import type { Metadata } from "next";

import { GuidesHub } from "@/components/guides/guides-hub";
import { GUIDES, GUIDE_CATEGORIES, toGuideCardData } from "@/lib/guides";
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
 */
export default function GuidesPage() {
  return (
    <>
      <GuidesHub guides={GUIDES.map(toGuideCardData)} categories={GUIDE_CATEGORIES} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildGuidesHubJsonLd()) }}
      />
    </>
  );
}
