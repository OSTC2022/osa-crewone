import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { GuideArticleView } from "@/components/guides/guide-article-view";
import { GUIDES, getGuideBySlug, getRelatedGuides, toGuideCardData } from "@/lib/guides";
import { buildGuideDetailJsonLd, serializeJsonLd } from "@/lib/guides-jsonld";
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

/** 초기 6편은 빌드 시 정적 생성 — GUIDES 에 없는 슬러그는 404 */
export const dynamicParams = false;

export function generateStaticParams() {
  return GUIDES.map((guide) => ({ slug: guide.slug }));
}

type GuidePageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: GuidePageProps): Promise<Metadata> {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) return { title: getMessages(await getRequestLocale()).guides.notFoundTitle };

  const url = `/guides/${guide.slug}`;
  return {
    title: guide.title,
    description: guide.description,
    keywords: guide.keywords,
    alternates: { canonical: url },
    openGraph: {
      title: guide.title,
      description: guide.description,
      url,
      siteName: SITE_NAME,
      locale: SITE_LOCALE,
      type: "article",
      publishedTime: guide.publishedAt,
      modifiedTime: guide.updatedAt,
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
      title: guide.title,
      description: guide.description,
      images: [SITE_OG_IMAGE],
    },
  };
}

/**
 * /guides/[slug] — 러닝 가이드 상세 (비로그인 200 · (site) 레이아웃 안)
 *  · Article + BreadcrumbList + FAQPage JSON-LD
 *  · 관련 글 2~3편
 */
export default async function GuideDetailPage({ params }: GuidePageProps) {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) notFound();

  const related = getRelatedGuides(guide, 3).map(toGuideCardData);

  return (
    <>
      <GuideArticleView guide={guide} related={related} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildGuideDetailJsonLd(guide)) }}
      />
    </>
  );
}
