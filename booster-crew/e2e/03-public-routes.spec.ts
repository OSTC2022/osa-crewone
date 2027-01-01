import { expect, test } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — ③ /api/version · 공개 페이지(/live, /terms, /ranking) 390×844 읽기 전용 점검
 *  · 실DB 없이(더미 env) 빈 목록이라도 200 으로 정상 렌더링돼야 하고, 가로 넘침·콘솔 에러가 없어야 한다.
 */

test.describe("공개 API · 공개 라우트 (390×844)", () => {
  test("/api/version — 200 · ok:true · 버전 값(빌드 SHA) 일치 · no-store 캐시 금지", async ({ request }) => {
    const res = await request.get("/api/version");
    expect(res.status(), "/api/version HTTP 200").toBe(200);
    expect(res.headers()["cache-control"], "버전 API 는 캐시 금지").toContain("no-store");
    const json = (await res.json()) as { ok?: boolean; version?: string };
    expect(json.ok, "ok:true").toBe(true);
    expect(typeof json.version, "version 문자열").toBe("string");
    expect((json.version ?? "").length, "version 비어 있지 않음").toBeGreaterThan(0);

    // CI 는 VERCEL_GIT_COMMIT_SHA=github.sha 로 빌드·실행하므로 버전이 커밋 SHA 와 일치해야 한다
    const expectedSha = process.env.VERCEL_GIT_COMMIT_SHA?.trim();
    if (expectedSha) {
      expect(json.version, "/api/version 버전 = 빌드 커밋 SHA").toBe(expectedSha);
    }
  });

  const PUBLIC_ROUTES: Array<{ path: string; heading: string; testId?: string }> = [
    { path: "/live", heading: "🏃 대회 라이브 트래킹", testId: "live-list-page" },
    { path: "/terms", heading: "이용약관" },
    { path: "/ranking", heading: "🎽 공식기록 랭킹" },
    { path: "/guides", heading: "크루원 러닝 가이드", testId: "guides-hub" },
    {
      path: "/guides/marathon-vdot-pace-guide",
      heading: "마라톤 VDOT 훈련 페이스 계산과 E·M·T·I·R 강도 배분법",
      testId: "guide-article",
    },
  ];

  for (const route of PUBLIC_ROUTES) {
    test(`공개 라우트 ${route.path} — 200 · 레이아웃/헤딩 정상 렌더 · 콘솔/런타임 에러 0 · 가로 넘침 0`, async ({
      page,
    }) => {
      const issues = trackPageIssues(page);

      const res = await page.goto(route.path, { waitUntil: "networkidle" });
      expect(res?.status(), `${route.path} HTTP 200`).toBe(200);

      // 공통 레이아웃(크루원 로고) + 페이지 대표 헤딩
      await expect(page.locator('[data-testid="crewone-wordmark"]').first()).toBeVisible();
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.locator("h1")).toContainText(route.heading);
      if (route.testId) {
        await expect(page.locator(`[data-testid="${route.testId}"]`)).toBeVisible();
      }

      // 390px 가로 넘침 0 + 콘솔/런타임/네트워크 에러 0
      await expectNoHorizontalOverflow(page, route.path);
      expectNoPageIssues(issues, route.path);
    });
  }
});

/**
 * 2단계 QA — 광장 대회 일정(/lounge?tab=marathon) 비로그인 공개 보기
 *  · 전국 대회 일정은 누구나 보고, 참여 명단·카운트는 로그인한 회원에게만 보인다
 */
test.describe("광장 대회 일정 공개 보기 (390×844)", () => {
  test("/lounge?tab=marathon — 비로그인 200 · 전국 일정 공개 · 내 참여/명단 영역 비노출 · 가로 넘침 0", async ({
    page,
  }) => {
    const issues = trackPageIssues(page);

    const res = await page.goto("/lounge?tab=marathon", { waitUntil: "networkidle" });
    expect(res?.status(), "/lounge?tab=marathon HTTP 200 (비로그인)").toBe(200);

    await expect(page.locator('[data-testid="shared-marathon-board"]')).toBeVisible();
    await expect(page.locator('[data-testid="shared-marathon-header"]')).toContainText("전국 마라톤 대회 일정");
    await expect(page.locator('[data-testid="shared-marathon-header"]')).toContainText("누구나 볼 수 있어요");
    // 비로그인 — 참여 현황 스코프 칩·내 참여 카운트 비노출
    await expect(page.locator('[data-testid="shared-marathon-viewer-scope"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="shared-marathon-header"]')).not.toContainText("내 참여");

    await expectNoHorizontalOverflow(page, "/lounge?tab=marathon");
    expectNoPageIssues(issues, "/lounge?tab=marathon");
  });
});

/**
 * 2단계 QA — 러닝 가이드(/guides) 허브 · 상세 비로그인 공개
 *  · /guides 는 (site) 레이아웃 아래 비로그인 200 — SEO 핵심 라우트
 *  · 허브: 카테고리 필터(전체 · 크루 운영 · 러닝·마라톤 · 서비스 안내)가 카드 목록을 거른다
 *  · 🔒 보강운동 블라인드 — 일반(비로그인)에게는 「보강운동」 카테고리·가이드가 숨고(상세 404),
 *    관리자 미리보기(?preview=admin)에는 그대로 보인다.
 */
test.describe("러닝 가이드 허브 · 상세 (390×844 · 비로그인 200)", () => {
  const GUIDE_SLUGS = [
    "running-crew-schedule-management",
    "marathon-vdot-pace-guide",
    "half-marathon-12-week-plan",
    "running-crew-onboarding-guide",
    "crewone-features-guide",
  ];

  test("/guides 허브 — 카테고리 필터가 카드 목록을 거른다 · 🔒 보강운동 카테고리/카드 비노출 · 390px 가로 넘침 0", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/guides", { waitUntil: "networkidle" });
    expect(res?.status(), "/guides HTTP 200 (비로그인)").toBe(200);

    await expect(page.locator('[data-testid="guides-hub"]')).toBeVisible();
    await expect(page.locator('[data-testid="guides-count"]')).toContainText("전체 · 5편");
    await expect(page.locator('[data-testid^="guide-card-"]')).toHaveCount(5);
    // 🔒 보강운동 필터 칩·카드가 없다
    await expect(page.locator('[data-testid="guide-filter-strength"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="guide-card-runner-strength-routine-100"]')).toHaveCount(0);

    await page.locator('[data-testid="guide-filter-crew"]').click();
    await expect(page.locator('[data-testid="guides-count"]')).toContainText("크루 운영 · 2편");
    await expect(page.locator('[data-testid^="guide-card-"]')).toHaveCount(2);

    await page.locator('[data-testid="guide-filter-all"]').click();
    await expect(page.locator('[data-testid^="guide-card-"]')).toHaveCount(5);

    // 공개 푸터에 러닝 가이드 링크
    await expect(page.locator('[data-testid="footer-guides"]').first()).toBeVisible();

    await expectNoHorizontalOverflow(page, "/guides");
    expectNoPageIssues(issues, "/guides");
  });

  test("가이드 상세 5편 — 모두 비로그인 200 · Article/BreadcrumbList/FAQPage JSON-LD · 🔒 보강운동 가이드는 404", async ({ request }) => {
    for (const slug of GUIDE_SLUGS) {
      const res = await request.get(`/guides/${slug}`);
      expect(res.status(), `/guides/${slug} HTTP 200`).toBe(200);
      const html = await res.text();
      expect(html, `${slug}: Article JSON-LD`).toContain('"@type":"Article"');
      expect(html, `${slug}: BreadcrumbList JSON-LD`).toContain('"@type":"BreadcrumbList"');
      expect(html, `${slug}: FAQPage JSON-LD`).toContain('"@type":"FAQPage"');
      expect(html, `${slug}: canonical`).toContain(`/guides/${slug}`);
    }
    // 🔒 보강운동 가이드 상세는 일반(비로그인)에게 404
    const hiddenStrength = await request.get("/guides/runner-strength-routine-100");
    expect(hiddenStrength.status(), "보강운동 가이드 비로그인 404").toBe(404);
    // 없는 슬러그는 404
    const missing = await request.get("/guides/not-a-real-guide");
    expect(missing.status(), "없는 슬러그 404").toBe(404);
  });

  test("관리자 미리보기(?preview=admin) /guides — 🔒 보강운동 카테고리·가이드 6편 그대로 보인다(대조군)", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/guides?preview=admin", { waitUntil: "networkidle" });
    expect(res?.status(), "/guides?preview=admin HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="guides-count"]')).toContainText("전체 · 6편");
    await expect(page.locator('[data-testid^="guide-card-"]')).toHaveCount(6);
    await page.locator('[data-testid="guide-filter-strength"]').click();
    await expect(page.locator('[data-testid="guides-count"]')).toContainText("보강운동 · 1편");
    await expect(page.locator('[data-testid="guide-card-runner-strength-routine-100"]')).toBeVisible();

    const articleRes = await page.goto("/guides/runner-strength-routine-100?preview=admin", { waitUntil: "networkidle" });
    expect(articleRes?.status(), "관리자 보강운동 가이드 HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="guide-article"]')).toContainText("85종");

    await expectNoHorizontalOverflow(page, "/guides?preview=admin");
    expectNoPageIssues(issues, "/guides?preview=admin");
  });
});
