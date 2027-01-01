import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { GuideArticleView } from "@/components/guides/guide-article-view";
import { getSession, isPlatformAdmin } from "@/lib/auth";
import {
  GUIDES,
  filterGuidesForViewer,
  getGuideBySlug,
  getRelatedGuides,
  isStrengthBlindGuide,
  toGuideCardData,
} from "@/lib/guides";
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
  searchParams?: Promise<{ preview?: string }>;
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
 *  · 🔒 보강운동 블라인드 — 일반 회원(비로그인 포함)에게는 「보강운동」 가이드 상세를 404 로 숨긴다(관련 글·/strength 링크도 제외).
 *    관리자(platform_role === 'admin')에게만 그대로 보인다. QA 전용: 비프로덕션에서 ?preview=admin.
 */
export default async function GuideDetailPage({ params, searchParams }: GuidePageProps) {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) notFound();

  const sp = searchParams ? await searchParams : {};
  const preview = process.env.VERCEL_ENV === "production" ? null : sp.preview;
  const session = await getSession();
  const isAdmin = preview === "admin" || isPlatformAdmin(session?.member);
  if (!isAdmin && isStrengthBlindGuide(guide)) notFound();

  const related = filterGuidesForViewer(getRelatedGuides(guide, 3), isAdmin).map(toGuideCardData);

  return (
    <>
      <GuideArticleView guide={guide} related={related} hideStrength={!isAdmin} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildGuideDetailJsonLd(guide)) }}
      />
    </>
  );
}
