import { expect, test } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — ① 랜딩(/) · 로그인(/login) 390×844 모바일 렌더링 검증
 *  · 읽기 전용: 어떤 쓰기 API 도 호출하지 않는다.
 */

test.describe("랜딩 · 로그인 페이지 (390×844)", () => {
  test("랜딩 / — 크루원 로고·헤드라인이 정상 렌더링되고 콘솔·런타임 에러 0, 가로 넘침 0", async ({ page }) => {
    const issues = trackPageIssues(page);

    const res = await page.goto("/", { waitUntil: "networkidle" });
    expect(res?.status(), "랜딩 HTTP 200").toBe(200);

    // 크루원 로고(워드마크) · 대표 헤드라인 · 헤더 CTA(로그인/회원가입)
    await expect(page.locator('[data-testid="crewone-wordmark"]').first()).toBeVisible();
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator("h1")).toContainText("크루원");
    await expect(page.getByRole("link", { name: "회원가입" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "로그인" }).first()).toBeVisible();

    await expectNoHorizontalOverflow(page, "랜딩 /");
    expectNoPageIssues(issues, "랜딩 /");
  });

  test("/login — 로그인 탭에 크루원 워드마크·로그인 폼·소셜 버튼이 렌더링되고 에러 0, 가로 넘침 0", async ({
    page,
  }) => {
    const issues = trackPageIssues(page);

    const res = await page.goto("/login", { waitUntil: "networkidle" });
    expect(res?.status(), "/login HTTP 200").toBe(200);

    // 로고 · 제목 · 로그인 탭 활성 · 로그인 폼 · 소셜 로그인 버튼
    await expect(page.locator('[data-testid="crewone-wordmark"]').first()).toBeVisible();
    await expect(page.locator("h1")).toHaveText("크루원 로그인");
    await expect(page.locator("#tab-login")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#tab-signup")).toHaveAttribute("aria-selected", "false");
    await expect(page.locator("#login-form")).toBeVisible();
    await expect(page.locator("#login-username")).toBeVisible();
    await expect(page.locator("#login-password")).toBeVisible();
    await expect(page.locator("#login-submit")).toBeVisible();
    await expect(page.locator('[data-testid="oauth-circle-row"]')).toBeVisible();
    await expect(page.locator('[data-testid="oauth-kakao"]')).toBeVisible();
    await expect(page.locator('[data-testid="oauth-google"]')).toBeVisible();
    // 로그인 탭에서는 회원가입 폼이 렌더링되지 않는다
    await expect(page.locator("#signup-form")).toHaveCount(0);

    await expectNoHorizontalOverflow(page, "/login");
    expectNoPageIssues(issues, "/login");
  });
});
