/**
 * 크루원(CrewOne) 러닝 가이드 — JSON-LD 구조화 데이터 빌더
 *
 *  · 허브(/guides): CollectionPage + ItemList + BreadcrumbList
 *  · 상세(/guides/[slug]): Article + BreadcrumbList + FAQPage
 *  · 모든 URL 은 lib/site-brand.ts 의 SITE_URL · SITE_NAME 을 기준으로 만든다.
 *  · 순수 함수 모듈 — 단위 테스트가 직접 import 해 구조를 검증한다.
 */
import {
  SITE_LOCALE,
  SITE_LOGO_PATH,
  SITE_NAME,
  SITE_NAME_EN,
  SITE_OG_IMAGE,
  SITE_OG_IMAGE_HEIGHT,
  SITE_OG_IMAGE_WIDTH,
  SITE_URL,
} from "@/lib/site-brand";
import { GUIDES, getGuideCategory, type Guide } from "@/lib/guides";

const IN_LANGUAGE = SITE_LOCALE.replace("_", "-");

function guideUrl(slug: string): string {
  return `${SITE_URL}/guides/${slug}`;
}

/** 사이트 공통 Organization 노드 — 루트 레이아웃의 @id 와 맞춘다 */
function publisherNode() {
  return {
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
  };
}

/** /guides 허브 — CollectionPage + ItemList + BreadcrumbList (목록을 넘기면 그 부분집합 기준으로 만든다) */
export function buildGuidesHubJsonLd(guides: Guide[] = GUIDES) {
  const title = `${SITE_NAME} 러닝 가이드`;
  const hasStrength = guides.some((guide) => guide.category === "strength");
  const description = hasStrength
    ? "크루 운영, 러닝·마라톤, 보강운동, 서비스 안내까지 — 크루원이 정리한 러닝 가이드 모음."
    : "크루 운영, 러닝·마라톤, 서비스 안내까지 — 크루원이 정리한 러닝 가이드 모음.";
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${SITE_URL}/guides#collection`,
        name: title,
        description,
        url: `${SITE_URL}/guides`,
        inLanguage: IN_LANGUAGE,
        isPartOf: { "@id": `${SITE_URL}/#website` },
        publisher: { "@id": `${SITE_URL}/#organization` },
      },
      {
        "@type": "ItemList",
        "@id": `${SITE_URL}/guides#list`,
        name: `${SITE_NAME} 러닝 가이드 목록`,
        numberOfItems: guides.length,
        itemListElement: guides.map((guide, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: guideUrl(guide.slug),
          name: guide.title,
        })),
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${SITE_URL}/guides#breadcrumb`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
          { "@type": "ListItem", position: 2, name: "러닝 가이드", item: `${SITE_URL}/guides` },
        ],
      },
    ],
  };
}

/** /guides/[slug] — Article + BreadcrumbList + FAQPage */
export function buildGuideDetailJsonLd(guide: Guide) {
  const url = guideUrl(guide.slug);
  const category = getGuideCategory(guide.category);
  const imageUrl = `${SITE_URL}${SITE_OG_IMAGE}`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: guide.title,
        description: guide.description,
        articleSection: category.label,
        keywords: guide.keywords.join(", "),
        inLanguage: IN_LANGUAGE,
        datePublished: guide.publishedAt,
        dateModified: guide.updatedAt,
        mainEntityOfPage: { "@type": "WebPage", "@id": url },
        url,
        image: [
          {
            "@type": "ImageObject",
            url: imageUrl,
            width: SITE_OG_IMAGE_WIDTH,
            height: SITE_OG_IMAGE_HEIGHT,
          },
        ],
        author: { "@type": "Organization", "@id": `${SITE_URL}/#organization`, name: SITE_NAME, url: SITE_URL },
        publisher: publisherNode(),
        isPartOf: { "@type": "CollectionPage", "@id": `${SITE_URL}/guides#collection` },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
          { "@type": "ListItem", position: 2, name: "러닝 가이드", item: `${SITE_URL}/guides` },
          { "@type": "ListItem", position: 3, name: guide.title, item: url },
        ],
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        mainEntity: guide.faqs.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: { "@type": "Answer", text: faq.answer },
        })),
      },
    ],
  };
}

/** <script type="application/ld+json"> 에 넣을 문자열 — JSON 안의 '<' 를 이스케이프한다 */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
