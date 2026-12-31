import type { Metadata } from "next";

import { GuidesHub } from "@/components/guides/guides-hub";
import { GUIDES, GUIDE_CATEGORIES, toGuideCardData } from "@/lib/guides";
import { buildGuidesHubJsonLd, serializeJsonLd } from "@/lib/guides-jsonld";
import {
  SITE_LOCALE,
  SITE_NAME,
  SITE_OG_IMAGE,
  SITE_OG_IMAGE_ALT,
  SITE_OG_IMAGE_HEIGHT,
  SITE_OG_IMAGE_WIDTH,
} from "@/lib/site-brand";

const TITLE = "러닝 가이드 — 크루 운영·마라톤 VDOT·보강운동";
const DESCRIPTION =
  "러닝 크루 정기런·출석 관리 팁, 마라톤 VDOT 훈련 페이스, 하프마라톤 12주 훈련 계획, 러너 보강운동 루틴, 크루원(CrewOne) 무료 기능 안내를 한곳에서 무료로 읽어 보세요.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "러닝 가이드",
    "러닝 크루 운영",
    "러닝 크루 정기런",
    "마라톤 VDOT",
    "VDOT 훈련 페이스",
    "하프마라톤 12주",
    "러너 보강운동",
    "크루원",
    "CrewOne",
  ],
  alternates: { canonical: "/guides" },
  openGraph: {
    title: `${TITLE} · ${SITE_NAME}`,
    description: DESCRIPTION,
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
    title: `${TITLE} · ${SITE_NAME}`,
    description: DESCRIPTION,
    images: [SITE_OG_IMAGE],
  },
};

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
