import { expect, test, type Page } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — ⑪ /my-plan 「내 훈련 플랜」(셀프 생성) 결과 화면 (390×844 · 실DB 쓰기 0)
 *
 *  · /my-plan/preview?demo=self — 결정론적 셀프 플랜(17주 · 풀 3:30 · 주 5일 · 보통 · 주간 공개)
 *  · 한 줄 요약 바 [목표 · D-N · 주N일 · 강도] + [수정] → /my-plan/create?edit=1
 *  · 강도 4단계 컨트롤(보수적·보통·공격적·매우 공격적) → PATCH /api/training-plans/me/self
 *  · 스케줄표와 페이스 코칭 가이드(E·M·T·I·R)가 탭 없이 함께 보인다 · 강조 조절(순서) 토글
 *  · 큰 관리자형 헤더·대회 설정 입력 카드 숨김 · 390px 가로 넘침 0 · 콘솔/런타임 에러 0
 */

async function stubPlanApis(page: Page, patchBodies: Array<Record<string, unknown>> = []) {
  await page.route("**/api/training-plans/me/seen", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, state: "off" }) });
  });
  await page.route("**/api/training-plans/me/state", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, state: "off" }) });
  });
  await page.route("**/api/training-plans/me/self", async (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      patchBodies.push(body);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, intensityMode: body.intensityMode, selfGenerated: true, includeStrength: false }),
      });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ ok: false }) });
  });
}

test.describe("/my-plan 내 훈련 플랜(셀프) 결과 화면 (390×844)", () => {
  test("한 줄 요약 바 + 강도 4단계 컨트롤 + 스케줄표·페이스 가이드 함께 · 강조 조절 · 넘침/에러 0", async ({ page }) => {
    const patchBodies: Array<Record<string, unknown>> = [];
    await stubPlanApis(page, patchBodies);
    const issues = trackPageIssues(page);

    const res = await page.goto("/my-plan/preview?demo=self", { waitUntil: "networkidle" });
    expect(res?.status(), "/my-plan/preview?demo=self HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();

    // 한 줄 요약 바 [목표 · D-N · 주N일 · 강도] + [수정]
    const summary = page.locator('[data-testid="self-plan-summary"]');
    await expect(summary).toBeVisible();
    const line = page.locator('[data-testid="self-plan-summary-line"]');
    await expect(line).toContainText("2027 서울 국제마라톤");
    await expect(line).toContainText("D-118");
    await expect(line).toContainText("주 5일");
    await expect(line).toContainText("보통");
    await expect(page.locator('[data-testid="self-plan-summary-edit"]')).toHaveAttribute("href", "/my-plan/create?edit=1");
    await expect(summary.locator('[data-testid="self-plan-summary-basis"]')).toContainText("원스텝 현장 커리큘럼 + VDOT 주기화 기반");
    // 관리자형 큰 헤더·대회 설정 입력 카드는 숨김
    await expect(page.locator('[data-testid="my-plan-header"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="race-setup-card"]')).toHaveCount(0);

    // 강도 4단계 컨트롤 — 현재 보통, 누르면 PATCH
    const control = page.locator('[data-testid="self-plan-intensity-control"]');
    await expect(control).toBeVisible();
    for (const mode of ["conservative", "balanced", "aggressive", "very_aggressive"]) {
      await expect(page.locator(`[data-testid="self-plan-intensity-${mode}"]`)).toBeVisible();
    }
    await expect(page.locator('[data-testid="self-plan-intensity-balanced"]')).toHaveAttribute("aria-pressed", "true");
    await page.locator('[data-testid="self-plan-intensity-aggressive"]').click();
    await expect.poll(() => patchBodies.length).toBe(1);
    expect(patchBodies[0].intensityMode).toBe("aggressive");
    await expect(page.locator('[data-testid="self-plan-intensity-aggressive"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="self-plan-intensity-balanced"]')).toHaveAttribute("aria-pressed", "false");

    // 탭 없이 스케줄표 + 페이스 코칭 가이드가 함께 보인다
    await expect(page.locator('[data-testid="my-plan-tab-schedule"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-schedule-wrap"]')).toBeVisible();
    const guide = page.locator('[data-testid="self-pace-guide"]');
    await expect(guide).toBeVisible();
    for (const key of ["E", "M", "T", "I", "R"]) {
      await expect(page.locator(`[data-testid="self-pace-guide-${key}"]`)).toBeVisible();
    }
    await expect(page.locator('[data-testid="self-pace-guide-more"]')).toHaveAttribute("href", "/pace");

    // 강조 조절 — 페이스 가이드를 강조하면 위로 올라오고 emphasized 표시
    const scheduleBoxBefore = await page.locator('[data-testid="my-plan-schedule-wrap"]').boundingBox();
    const guideBoxBefore = await guide.boundingBox();
    expect(scheduleBoxBefore && guideBoxBefore && scheduleBoxBefore.y < guideBoxBefore.y, "기본은 스케줄표가 위").toBe(true);
    await page.locator('[data-testid="self-plan-emphasis-guide"]').click();
    await expect(page.locator('[data-testid="self-plan-emphasis-guide"]')).toHaveAttribute("aria-pressed", "true");
    await expect(guide).toHaveAttribute("data-emphasized", "1");
    await expect.poll(async () => {
      const s = await page.locator('[data-testid="my-plan-schedule-wrap"]').boundingBox();
      const g = await guide.boundingBox();
      return Boolean(s && g && g.y < s.y);
    }).toBe(true);
    await page.locator('[data-testid="self-plan-emphasis-schedule"]').click();
    await expect(guide).toHaveAttribute("data-emphasized", "0");

    await expectNoHorizontalOverflow(page, "/my-plan/preview?demo=self");
    expectNoPageIssues(issues, "/my-plan/preview?demo=self");
  });
});
