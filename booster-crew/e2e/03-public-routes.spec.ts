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
