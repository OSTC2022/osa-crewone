/**
 * 크루원 러닝 가이드(/guides · /guides/[slug]) — 데이터·구조·SEO 가드 단위 테스트
 *   실행: node --test scripts/guides.test.mjs   (booster-crew 폴더에서)
 *
 *  · lib/guides.ts — 초기 6편 슬러그·카테고리·섹션(3~5)·핵심 요약·체크리스트·FAQ(2~3)·관련 글
 *  · 내부 링크 — 허용 라우트 화이트리스트 + 실제 라우트 파일 존재 확인 (외부 URL 금지)
 *  · 허위 표현 가드 — 가짜 후기·회원 수·수상·제휴·과장 표현 금지
 *  · 보강운동 수치 — lib/training-strength-library.ts 실제 개수(100종·부위별)와 가이드 문구 일치
 *  · 라우트·SEO — (site) 레이아웃 아래 공개(비로그인 200) · generateStaticParams · sitemap · robots · 푸터 링크
 *  · JSON-LD — 허브 CollectionPage/ItemList/BreadcrumbList, 상세 Article/BreadcrumbList/FAQPage
 */
import * as i18nMod from "../lib/i18n/messages.ts";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tryFile(base) {
  for (const c of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), base]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const file = tryFile(path.join(ROOT, specifier.slice(2)));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const file = tryFile(path.resolve(parentDir, specifier));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const guidesMod = await import("../lib/guides.ts");
const brand = await import("../lib/site-brand.ts");
const jsonld = await import("../lib/guides-jsonld.ts");

const { GUIDES, GUIDE_CATEGORIES, GUIDE_INTERNAL_ROUTE_PATHS } = guidesMod;
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const fileExists = (rel) => fs.existsSync(path.join(ROOT, rel));

const EXPECTED_SLUGS = [
  "running-crew-schedule-management",
  "marathon-vdot-pace-guide",
  "runner-strength-routine-100",
  "half-marathon-12-week-plan",
  "running-crew-onboarding-guide",
  "crewone-features-guide",
];

/** 라우트 경로 → 실제 페이지 파일 (Next App Router) — 화이트리스트가 실재하는 라우트인지 확인용 */
const ROUTE_FILES = {
  "/": "app/page.tsx",
  "/lounge": "app/(site)/lounge/page.tsx",
  "/lounge?tab=marathon": "app/(site)/lounge/page.tsx",
  "/live": "app/(site)/live/page.tsx",
  "/ranking": "app/(site)/ranking/page.tsx",
  "/board": "app/(site)/board/page.tsx",
  "/hall": "app/(site)/hall/page.tsx",
  "/shop": "app/(site)/shop/page.tsx",
  "/plan-request": "app/plan-request/page.tsx",
  "/login": "app/(site)/login/page.tsx",
  "/login?tab=signup": "app/(site)/login/page.tsx",
  "/login?tab=login": "app/(site)/login/page.tsx",
  "/pace": "app/(vdot)/pace/page.tsx",
  "/pace/planner": "app/(vdot)/pace/planner/page.tsx",
  "/strength": "app/(vdot)/strength/page.tsx",
  "/my-plan": "app/(vdot)/my-plan/page.tsx",
  "/guides": "app/(guides)/guides/page.tsx",
  "/terms": "app/(site)/terms/page.tsx",
  "/privacy": "app/(site)/privacy/page.tsx",
};

/* ------------------------------------------------------------------ */
/*  1. 초기 6편 · 슬러그 · 카테고리                                     */
/* ------------------------------------------------------------------ */

test("초기 6편 — 슬러그·순서·형식·카테고리", () => {
  assert.equal(GUIDES.length, 6, "초기 가이드는 6편");
  assert.deepEqual(
    GUIDES.map((g) => g.slug),
    EXPECTED_SLUGS,
    "초기 6편 슬러그가 브리프와 일치",
  );
  assert.equal(new Set(GUIDES.map((g) => g.slug)).size, GUIDES.length, "슬러그 중복 없음");
  for (const guide of GUIDES) {
    assert.match(guide.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `슬러그 형식: ${guide.slug}`);
    assert.ok(
      GUIDE_CATEGORIES.some((c) => c.id === guide.category),
      `카테고리 유효: ${guide.slug}`,
    );
  }
  assert.deepEqual(
    GUIDE_CATEGORIES.map((c) => c.id),
    ["crew", "running", "strength", "service"],
    "카테고리 4종: 크루 운영 · 러닝·마라톤 · 보강운동 · 서비스 안내",
  );
  assert.deepEqual(
    GUIDE_CATEGORIES.map((c) => c.label),
    ["크루 운영", "러닝·마라톤", "보강운동", "서비스 안내"],
  );
  const countBy = (id) => GUIDES.filter((g) => g.category === id).length;
  assert.equal(countBy("crew"), 2);
  assert.equal(countBy("running"), 2);
  assert.equal(countBy("strength"), 1);
  assert.equal(countBy("service"), 1);
});

/* ------------------------------------------------------------------ */
/*  2. 각 글 구조                                                      */
/* ------------------------------------------------------------------ */

test("각 글 구조 — 소제목 3~5 · 핵심 요약 · 체크리스트 · FAQ 2~3 · 관련 글 2~3", () => {
  for (const guide of GUIDES) {
    const where = guide.slug;
    assert.ok(guide.title.length >= 12 && guide.title.length <= 70, `${where}: 제목 길이`);
    assert.ok(guide.description.length >= 60 && guide.description.length <= 200, `${where}: 설명 길이`);
    assert.ok(guide.lead.length >= 60, `${where}: 리드 문단`);
    assert.ok(guide.readingMinutes >= 5 && guide.readingMinutes <= 12, `${where}: 읽는 시간`);
    assert.match(guide.publishedAt, /^\d{4}-\d{2}-\d{2}$/, `${where}: publishedAt`);
    assert.match(guide.updatedAt, /^\d{4}-\d{2}-\d{2}$/, `${where}: updatedAt`);
    assert.ok(guide.keywords.length >= 4, `${where}: 키워드 4개 이상`);

    // 소제목 3~5개
    assert.ok(
      guide.sections.length >= 3 && guide.sections.length <= 5,
      `${where}: 소제목 ${guide.sections.length}개 (3~5개여야 함)`,
    );
    const sectionIds = guide.sections.map((s) => s.id);
    assert.equal(new Set(sectionIds).size, sectionIds.length, `${where}: 섹션 id 고유`);
    for (const section of guide.sections) {
      assert.match(section.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `${where}: 섹션 id 형식 ${section.id}`);
      assert.ok(section.heading.length >= 4, `${where}: 섹션 제목 ${section.id}`);
      const hasBody = Boolean(
        (section.paragraphs && section.paragraphs.length) ||
          (section.bullets && section.bullets.length) ||
          (section.numbered && section.numbered.length) ||
          section.table,
      );
      assert.ok(hasBody, `${where}: 섹션 ${section.id} 본문 있음`);
      if (section.table) {
        assert.ok(section.table.headers.length >= 2, `${where}: 표 헤더`);
        for (const row of section.table.rows) {
          assert.equal(row.length, section.table.headers.length, `${where}: 표 행 열 수 일치`);
        }
      }
    }

    // 핵심 요약
    assert.ok(guide.keyPoints.length >= 3, `${where}: 핵심 요약 3개 이상`);

    // 체크리스트
    assert.ok(guide.checklist.title.length >= 4, `${where}: 체크리스트 제목`);
    assert.ok(guide.checklist.items.length >= 5, `${where}: 체크리스트 5개 이상`);

    // FAQ 2~3개
    assert.ok(guide.faqs.length >= 2 && guide.faqs.length <= 3, `${where}: FAQ 2~3개`);
    for (const faq of guide.faqs) {
      assert.ok(faq.question.endsWith("?") || faq.question.endsWith("요") || faq.question.endsWith("까요"), `${where}: FAQ 질문`);
      assert.ok(faq.answer.length >= 30, `${where}: FAQ 답변 충분히 설명`);
    }

    // 관련 글 2~3편
    assert.ok(guide.related.length >= 2 && guide.related.length <= 3, `${where}: 관련 글 2~3편`);
    assert.equal(new Set(guide.related).size, guide.related.length, `${where}: 관련 글 중복 없음`);
    assert.ok(!guide.related.includes(guide.slug), `${where}: 관련 글에 자기 자신 없음`);
    for (const slug of guide.related) {
      assert.ok(guidesMod.getGuideBySlug(slug), `${where}: 관련 글 실재 ${slug}`);
    }
  }
});

/* ------------------------------------------------------------------ */
/*  3. 내부 링크 — 허용 라우트 + 실제 라우트 파일 존재                   */
/* ------------------------------------------------------------------ */

test("허용 내부 링크 화이트리스트 — 모든 경로가 실제 라우트 파일로 존재", () => {
  assert.deepEqual(
    [...GUIDE_INTERNAL_ROUTE_PATHS].sort(),
    Object.keys(ROUTE_FILES).sort(),
    "화이트리스트와 라우트 파일 매핑이 1:1",
  );
  for (const [route, file] of Object.entries(ROUTE_FILES)) {
    assert.ok(fileExists(file), `${route} → ${file} 실재`);
  }
  // 가이드 상세 페이지 파일도 존재
  assert.ok(fileExists("app/(guides)/guides/[slug]/page.tsx"));
});

test("각 글의 내부 링크(resources) — 허용 경로만 · 외부 URL 금지 · 2개 이상", () => {
  for (const guide of GUIDES) {
    assert.ok(guide.resources.length >= 2, `${guide.slug}: 내부 링크 2개 이상`);
    for (const resource of guide.resources) {
      assert.ok(resource.label.length >= 2, `${guide.slug}: 링크 라벨`);
      assert.ok(resource.description.length >= 10, `${guide.slug}: 링크 설명`);
      assert.ok(resource.href.startsWith("/") && !resource.href.startsWith("//"), `${guide.slug}: 내부 경로 ${resource.href}`);
      assert.doesNotMatch(resource.href, /^https?:\/\//, `${guide.slug}: 외부 URL 금지 ${resource.href}`);
      assert.ok(guidesMod.isAllowedGuideHref(resource.href), `${guide.slug}: 허용 라우트 ${resource.href}`);
    }
  }
});

test("isAllowedGuideHref — 허용/거부 경계", () => {
  const { isAllowedGuideHref } = guidesMod;
  assert.equal(isAllowedGuideHref("/pace"), true);
  assert.equal(isAllowedGuideHref("/pace/planner"), true);
  assert.equal(isAllowedGuideHref("/strength"), true);
  assert.equal(isAllowedGuideHref("/plan-request"), true);
  assert.equal(isAllowedGuideHref("/guides"), true);
  assert.equal(isAllowedGuideHref("/guides/marathon-vdot-pace-guide"), true);
  assert.equal(isAllowedGuideHref("/guides/not-a-real-guide"), false);
  assert.equal(isAllowedGuideHref("/admin"), false);
  assert.equal(isAllowedGuideHref("/api/version"), false);
  assert.equal(isAllowedGuideHref("https://example.com"), false);
  assert.equal(isAllowedGuideHref("//evil.example/x"), false);
  assert.equal(isAllowedGuideHref("javascript:alert(1)"), false);
});

/* ------------------------------------------------------------------ */
/*  4. 허위·과장 표현 가드                                              */
/* ------------------------------------------------------------------ */

test("허위·과장 표현 가드 — 가짜 후기·허위 회원 수·수상·제휴·1위 금지", () => {
  // 링크 href 를 뺀 모든 문구를 검사한다 (href 의 숫자 오탐 방지)
  const content = JSON.stringify(
    GUIDES.map((g) => ({
      ...g,
      resources: g.resources.map((r) => ({ label: r.label, description: r.description })),
    })),
  );
  const banned = [
    /후기/,
    /리뷰/,
    /별점/,
    /수상/,
    /제휴/,
    /1위/,
    /최고의/,
    /최상의/,
    /유일한/,
    /베스트셀러/,
    /(회원|크루원|러너|사용자|가입자)\s*[0-9,.]+\s*(명|만|천)/,
    /[0-9,]+\s*명\s*(이상\s*)?(사용|이용|가입)/,
  ];
  for (const pattern of banned) {
    assert.doesNotMatch(content, pattern, `금지 표현 ${pattern}`);
  }
});

test("보강운동 공개 85종 수치 — lib/training-strength-library.ts 실제 개수와 가이드 문구 일치", async () => {
  const src = readSrc("lib/training-strength-library.ts");
  const count = (re) => (src.match(re) ?? []).length;
  const lower = count(/category: "lower"/g);
  const ankle = count(/category: "ankle"/g);
  const core = count(/category: "core"/g);
  const warmup = count(/category: "warmup"/g);
  const stretch = count(/category: "stretch"/g);
  assert.equal(lower + ankle + core + warmup + stretch, 100, "라이브러리 운동 100종");
  assert.deepEqual({ lower, ankle, core, warmup, stretch }, { lower: 37, ankle: 16, core: 21, warmup: 12, stretch: 14 });

  // 비공개 15종을 뺀 공개 85종 — 부위별 분포와 가이드 문구가 정확히 맞는다
  const sl = await import("../lib/training-strength-library.ts");
  const publicList = sl.getPublicStrengthExercises();
  assert.equal(publicList.length, 85, "공개 85종");
  const pubCounts = {};
  for (const ex of publicList) pubCounts[ex.category] = (pubCounts[ex.category] ?? 0) + 1;
  assert.deepEqual(pubCounts, { lower: 33, ankle: 10, core: 19, warmup: 12, stretch: 11 }, "공개 85종 부위별 분포");

  const strengthGuide = guidesMod.getGuideBySlug("runner-strength-routine-100");
  const featuresGuide = guidesMod.getGuideBySlug("crewone-features-guide");
  const text = JSON.stringify(strengthGuide) + JSON.stringify(featuresGuide);
  assert.match(text, /85종/);
  assert.match(text, /하체 33/);
  assert.match(text, /발목\/종아리 10/);
  assert.match(text, /코어\/골반 19/);
  assert.match(text, /워밍업 12/);
  assert.match(text, /스트레칭\/회복 11/);
  // 예전 100종 공개 문구가 남아 있지 않는다 (비공개 15종 관리 안내의 「전체 100종」만 허용)
  assert.equal(/보강운동 100종/.test(text), false, "보강운동 100종 문구 잔존 0");
  assert.equal(/하체 37|발목\/종아리 16|코어\/골반 21|스트레칭\/회복 14/.test(text), false, "예전 부위별 수치 잔존 0");
});

/* ------------------------------------------------------------------ */
/*  5. 라우트·SEO 연동                                                  */
/* ------------------------------------------------------------------ */

test("/guides 허브 페이지 — (guides) 공개 레이아웃 · 비로그인 200 · canonical · CollectionPage JSON-LD", () => {
  assert.ok(fileExists("app/(guides)/guides/page.tsx"), "허브 페이지는 (guides) 그룹 안에 있어야 함");
  assert.ok(!fileExists("app/(vdot)/guides/page.tsx"), "(vdot) 그룹(로그인 redirect 경계)에 두지 않음");
  assert.ok(!fileExists("app/(guides)/loading.tsx"), "(guides) 그룹에는 loading.tsx 스트리밍 경계를 두지 않는다(진짜 404)");
  const layout = readSrc("app/(guides)/layout.tsx");
  assert.match(layout, /SiteHeader/);
  assert.match(layout, /SiteFooter/);
  assert.doesNotMatch(layout, /redirect\(/);
  assert.doesNotMatch(layout, /getSession/);
  const src = readSrc("app/(guides)/guides/page.tsx");
  assert.match(src, /GuidesHub/);
  assert.match(src, /buildGuidesHubJsonLd/);
  assert.match(src, /serializeJsonLd/);
  assert.match(src, /alternates:\s*\{\s*canonical:\s*"\/guides"/);
  assert.match(src, /openGraph:/);
  assert.match(src, /application\/ld\+json/);
  // 비로그인 200 공개 — redirect·noindex 금지
  assert.doesNotMatch(src, /redirect\(/);
  assert.doesNotMatch(src, /index:\s*false/);
  // GuidesHub (클라이언트) 카테고리 필터: 전체 + 4개 카테고리
  const hub = readSrc("components/guides/guides-hub.tsx");
  assert.match(hub, /guide-filter-all/);
  assert.match(hub, /gt\.allLabel/);
  assert.match(hub, /categories\.map/);
  assert.match(hub, /aria-pressed/);
  assert.match(hub, /GuidesCta/);
});

test("/guides/[slug] 상세 — 정적 생성 · generateMetadata · Article/BreadcrumbList/FAQPage · 관련 글", () => {
  const src = readSrc("app/(guides)/guides/[slug]/page.tsx");
  assert.match(src, /export const dynamicParams = false/);
  assert.match(src, /export function generateStaticParams\(\)/);
  assert.match(src, /GUIDES\.map\(\(guide\) => \(\{ slug: guide\.slug \}\)\)/);
  assert.match(src, /export async function generateMetadata/);
  assert.match(src, /alternates:\s*\{\s*canonical:\s*url\s*\}/);
  assert.match(src, /type:\s*"article"/);
  assert.match(src, /buildGuideDetailJsonLd/);
  assert.match(src, /getRelatedGuides\(guide,\s*3\)/);
  assert.match(src, /notFound\(\)/);
  assert.match(src, /application\/ld\+json/);
  assert.doesNotMatch(src, /redirect\(/);
  assert.doesNotMatch(src, /index:\s*false/);

  // 상세 본문 컴포넌트 — Article · BreadcrumbList · FAQPage 텍스트가 화면에 노출됨
  const view = readSrc("components/guides/guide-article-view.tsx");
  assert.match(view, /data-testid="guide-article"/);
  // 화면 문구는 i18n 사전(guides 네임스페이스 · 한국어 원문 유지)으로 옮겨졌다
  assert.match(view, /gt\.keyPoints/);
  assert.match(view, /gt\.faqTitle/);
  assert.match(view, /<details/);
  assert.match(view, /gt\.relatedTitle/);
  assert.match(view, /isAllowedGuideHref\(resource\.href\)/);
  assert.match(view, /gt\.loginRequired/);
  assert.match(view, /gt\.adminOnly/);
});

test("sitemap.xml — /guides 허브 + 6편 상세 자동 포함 · robots 허용", () => {
  const sitemap = readSrc("app/sitemap.ts");
  assert.match(sitemap, /import \{ GUIDES \} from "@\/lib\/guides"/);
  assert.match(sitemap, /\{ path: "\/guides", changeFrequency: "weekly", priority: 0\.8 \}/);
  assert.match(sitemap, /GUIDES\.map\(\(guide\) => \(\{/);
  assert.match(sitemap, /url: `\$\{SITE_URL\}\/guides\/\$\{guide\.slug\}`/);

  const robots = readSrc("app/robots.ts");
  const disallowMatch = robots.match(/const DISALLOW = \[([^\]]*)\]/);
  assert.ok(disallowMatch, "robots.ts DISALLOW 배열");
  assert.doesNotMatch(disallowMatch[1], /guides/, "robots.txt 에서 /guides 를 막지 않는다");
});

test("공개 푸터·홈에 러닝 가이드(/guides) 링크 — 자연스럽게 1곳씩", () => {
  const footer = readSrc("components/site-footer.tsx");
  // (i18n Batch 1) 푸터 문구는 lib/i18n/messages.ts 로 분기한다 — 링크 자체와 한국어 문구가 그대로 있는지 확인
  assert.match(footer, /<Link href="\/guides" data-testid="footer-guides"[^>]*>\s*\{t\.guides\}\s*<\/Link>/);
  assert.equal(i18nMod.KO.footer.guides, "러닝 가이드");
  const home = readSrc("app/page.tsx");
  assert.match(home, /<Link href="\/guides" data-testid="footer-guides"[^>]*>\s*러닝 가이드\s*<\/Link>/);
  // 보호 영역(헤더 내비)은 건드리지 않는다
  const nav = readSrc("components/site-nav.tsx");
  assert.doesNotMatch(nav, /\/guides/);
});

/* ------------------------------------------------------------------ */
/*  6. JSON-LD                                                         */
/* ------------------------------------------------------------------ */

test("허브 JSON-LD — CollectionPage · ItemList · BreadcrumbList", () => {
  const data = jsonld.buildGuidesHubJsonLd();
  assert.equal(data["@context"], "https://schema.org");
  const types = data["@graph"].map((n) => n["@type"]);
  assert.deepEqual(types, ["CollectionPage", "ItemList", "BreadcrumbList"]);

  const collection = data["@graph"][0];
  assert.equal(collection.url, `${brand.SITE_URL}/guides`);
  assert.equal(collection.inLanguage, "ko-KR");

  const list = data["@graph"][1];
  assert.equal(list.numberOfItems, GUIDES.length);
  assert.equal(list.itemListElement.length, GUIDES.length);
  list.itemListElement.forEach((item, index) => {
    assert.equal(item["@type"], "ListItem");
    assert.equal(item.position, index + 1);
    assert.equal(item.url, `${brand.SITE_URL}/guides/${GUIDES[index].slug}`);
    assert.equal(item.name, GUIDES[index].title);
  });

  const crumbs = data["@graph"][2].itemListElement;
  assert.equal(crumbs.length, 2);
  assert.equal(crumbs[0].item, `${brand.SITE_URL}/`);
  assert.equal(crumbs[1].item, `${brand.SITE_URL}/guides`);
});

test("상세 JSON-LD — Article · BreadcrumbList · FAQPage (6편 전부)", () => {
  for (const guide of GUIDES) {
    const url = `${brand.SITE_URL}/guides/${guide.slug}`;
    const data = jsonld.buildGuideDetailJsonLd(guide);
    assert.equal(data["@context"], "https://schema.org");
    const graph = data["@graph"];
    assert.deepEqual(
      graph.map((n) => n["@type"]),
      ["Article", "BreadcrumbList", "FAQPage"],
      `${guide.slug}: Article + BreadcrumbList + FAQPage`,
    );

    const article = graph[0];
    assert.equal(article["@id"], `${url}#article`);
    assert.equal(article.headline, guide.title);
    assert.equal(article.description, guide.description);
    assert.equal(article.articleSection, guidesMod.getGuideCategory(guide.category).label);
    assert.equal(article.inLanguage, "ko-KR");
    assert.equal(article.datePublished, guide.publishedAt);
    assert.equal(article.dateModified, guide.updatedAt);
    assert.equal(article.url, url);
    assert.equal(article.mainEntityOfPage["@id"], url);
    assert.equal(article.keywords, guide.keywords.join(", "));
    assert.equal(article.publisher["@id"], `${brand.SITE_URL}/#organization`);
    assert.ok(article.image[0].url.startsWith("https://") || article.image[0].url.startsWith("http://"));
    assert.equal(article.isPartOf["@id"], `${brand.SITE_URL}/guides#collection`);

    const crumbs = graph[1].itemListElement;
    assert.equal(crumbs.length, 3);
    assert.deepEqual(
      crumbs.map((c) => [c.position, c.item]),
      [
        [1, `${brand.SITE_URL}/`],
        [2, `${brand.SITE_URL}/guides`],
        [3, url],
      ],
    );
    assert.equal(crumbs[2].name, guide.title);

    const faq = graph[2];
    assert.equal(faq.mainEntity.length, guide.faqs.length);
    faq.mainEntity.forEach((entity, index) => {
      assert.equal(entity["@type"], "Question");
      assert.equal(entity.name, guide.faqs[index].question);
      assert.equal(entity.acceptedAnswer["@type"], "Answer");
      assert.equal(entity.acceptedAnswer.text, guide.faqs[index].answer);
    });

    // 직렬화 — 그대로 JSON.parse 가능하고 '<' 가 남지 않는다
    const serialized = jsonld.serializeJsonLd(data);
    assert.equal(JSON.parse(serialized)["@context"], "https://schema.org");
    assert.doesNotMatch(serialized, /</);
  }
  assert.equal(jsonld.serializeJsonLd({ x: "<script>" }), '{"x":"\\u003cscript>"}');
});

/* ------------------------------------------------------------------ */
/*  7. 헬퍼                                                             */
/* ------------------------------------------------------------------ */

test("getRelatedGuides · toGuideCardData · 카테고리 라벨", () => {
  for (const guide of GUIDES) {
    const related = guidesMod.getRelatedGuides(guide, 3);
    assert.equal(related.length, 3, `${guide.slug}: 관련 글 3편`);
    assert.ok(related.every((r) => r.slug !== guide.slug), `${guide.slug}: 자기 자신 제외`);
    for (const r of related) {
      const card = guidesMod.toGuideCardData(r);
      assert.equal(card.categoryLabel, guidesMod.getGuideCategory(r.category).label);
      assert.equal(card.title, r.title);
      assert.equal(card.slug, r.slug);
    }
  }
  // 관련 글이 비면 같은 카테고리 글에서 보충한다 (크루 운영은 전체 2편 → 다른 1편)
  const onlyOne = { ...GUIDES[0], related: [] };
  const filled = guidesMod.getRelatedGuides(onlyOne, 3);
  assert.equal(filled.length, 1);
  assert.equal(filled[0].category, onlyOne.category);
  assert.ok(filled.every((g) => g.slug !== onlyOne.slug));
});

test("🔒 보강운동 블라인드 — filterGuidesForViewer · filterGuideCategoriesForViewer (일반 회원은 strength 카테고리·글 제외, 관리자는 그대로)", () => {
  const memberGuides = guidesMod.filterGuidesForViewer(GUIDES, false);
  assert.equal(memberGuides.length, GUIDES.length - 1);
  assert.equal(memberGuides.some((g) => g.category === "strength"), false);
  assert.equal(memberGuides.some((g) => g.slug === "runner-strength-routine-100"), false);
  assert.equal(guidesMod.isStrengthBlindGuide({ category: "strength" }), true);
  assert.equal(guidesMod.isStrengthBlindGuide({ category: "running" }), false);
  // 관리자(또는 ?preview=admin)는 원본 그대로
  assert.equal(guidesMod.filterGuidesForViewer(GUIDES, true).length, GUIDES.length);
  const memberCats = guidesMod.filterGuideCategoriesForViewer(GUIDE_CATEGORIES, false);
  assert.deepEqual(memberCats.map((c) => c.id), ["crew", "running", "service"]);
  assert.equal(guidesMod.filterGuideCategoriesForViewer(GUIDE_CATEGORIES, true).length, 4);
  assert.equal(guidesMod.STRENGTH_BLIND_HREF, "/strength");
  // 허브 JSON-LD 도 필터된 목록 기준 (일반 회원 5편 · 관리자 6편)
  assert.equal(jsonld.buildGuidesHubJsonLd(memberGuides)["@graph"][1].numberOfItems, GUIDES.length - 1);
  assert.equal(jsonld.buildGuidesHubJsonLd()["@graph"][1].numberOfItems, GUIDES.length);
});

test("URL·사이트 상수 — SITE_URL 은 crewone.co.kr 기준", () => {
  // 테스트 환경(NEXT_PUBLIC_SITE_URL 이 로컬이 아니면) 공식 도메인으로 수렴한다
  assert.ok(brand.SITE_URL.startsWith("http"), "SITE_URL 절대 주소");
  assert.equal(brand.SITE_NAME, "크루원");
});
