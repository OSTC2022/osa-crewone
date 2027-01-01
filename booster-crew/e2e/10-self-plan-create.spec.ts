import { expect, test, type Page } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — ⑩ /my-plan/create 일반 회원 러닝 전용 셀프 주간 프로그램 폼 (390×844 · 실DB 쓰기 0)
 *
 *  · CI(로컬 next start · VERCEL_ENV 미설정)에서만 열리는 `?preview=1` 미리보기로 로그인 없이 폼을 검증한다.
 *  · 4단계 훈련 강도·양 버튼(보수적·보통·공격적·매우 공격적) · very_aggressive 경고 배너 · 힌트 전환
 *  · 대회 날짜 → 주수 자동 안내 / 너무 가까운 날짜는 즉시 안내
 *  · 390px 단일 카드 가로 넘침 0 · 콘솔/런타임/HTTP 오류 0
 *  · 제출 → 409(active_plan_exists) 교체 확인 모달 → replace:true 재요청 · includeStrength 는 보내지 않는다
 */

async function fillFutureRaceDate(page: Page) {
  const future = new Date(Date.now() + 70 * 24 * 3600 * 1000);
  const key = future.toISOString().slice(0, 10);
  await page.locator('[data-testid="self-race-date"]').fill(key);
  return key;
}

test.describe("/my-plan/create 셀프 주간 러닝 프로그램 (390×844)", () => {
  test("미리보기 폼 렌더 · 4단계 강도 선택/경고/힌트 · 대회 날짜 주수 안내 · 390px 넘침/에러 0", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/my-plan/create?preview=1", { waitUntil: "networkidle" });
    expect(res?.status(), "/my-plan/create?preview=1 HTTP 200").toBe(200);

    await expect(page.locator('[data-testid="my-plan-create-page"]')).toBeVisible();
    await expect(page.locator('[data-testid="self-plan-preview-banner"]')).toBeVisible();
    await expect(page.locator('[data-testid="self-plan-form"]')).toBeVisible();
    await expect(page.locator('[data-testid="self-plan-running-only-note"]')).toContainText("러닝 전용");
    await expect(page.locator('[data-testid="self-plan-running-only-note"]')).toContainText("근력·보강운동은 포함되지 않아요");

    // 목표 거리 3버튼(10km·하프·풀) · 4단계 강도 버튼
    for (const d of ["10k", "half", "full"]) {
      await expect(page.locator(`[data-testid="self-goal-${d}"]`)).toBeVisible();
    }
    for (const mode of ["conservative", "balanced", "aggressive", "very_aggressive"]) {
      await expect(page.locator(`[data-testid="self-intensity-${mode}"]`)).toBeVisible();
    }

    // 기본 = 보통(balanced) · 경고 없음
    await expect(page.locator('[data-testid="self-intensity-balanced"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="self-intensity-hint"]')).toContainText("기본 균형");
    await expect(page.locator('[data-testid="self-intensity-warning"]')).toHaveCount(0);

    // 매우 공격적 → 부상 주의 경고 배너
    await page.locator('[data-testid="self-intensity-very_aggressive"]').click();
    await expect(page.locator('[data-testid="self-intensity-very_aggressive"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="self-intensity-balanced"]')).toHaveAttribute("aria-pressed", "false");
    const warning = page.locator('[data-testid="self-intensity-warning"]');
    await expect(warning).toBeVisible();
    await expect(warning).toContainText("부상 위험이 높아요");
    await expect(page.locator('[data-testid="self-intensity-hint"]')).toContainText("1.25×");

    // 보수적 → 경고 사라지고 0.85× 힌트
    await page.locator('[data-testid="self-intensity-conservative"]').click();
    await expect(page.locator('[data-testid="self-intensity-warning"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="self-intensity-hint"]')).toContainText("완주와 부상 방지 우선");
    await expect(page.locator('[data-testid="self-intensity-hint"]')).toContainText("0.85×");

    // 공격적 → 경고 없음 · 1.12× 힌트
    await page.locator('[data-testid="self-intensity-aggressive"]').click();
    await expect(page.locator('[data-testid="self-intensity-warning"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="self-intensity-hint"]')).toContainText("기록 단축 집중");
    await expect(page.locator('[data-testid="self-intensity-hint"]')).toContainText("1.12×");

    // 대회 날짜 → 주수 자동 안내 (오늘 + 70일 → 10~11주)
    await fillFutureRaceDate(page);
    await expect(page.locator('[data-testid="self-race-weeks"]')).toContainText("주 프로그램으로 맞춰요");
    await expect(page.locator('[data-testid="self-race-weeks"]')).toContainText(/대회일까지 \d+주/);

    // 너무 가까운 대회 날짜(오늘 + 3일) → 즉시 안내
    const soon = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    await page.locator('[data-testid="self-race-date"]').fill(soon);
    await expect(page.locator('[data-testid="self-race-weeks"]')).toContainText("최소 4주");

    // 기간 버튼을 누르면 대회 날짜 기준이 풀린다
    await page.locator('[data-testid="self-duration-3m"]').click();
    await expect(page.locator('[data-testid="self-race-weeks"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="self-duration-3m"]')).toHaveAttribute("aria-pressed", "true");

    await expectNoHorizontalOverflow(page, "/my-plan/create 미리보기");
    expectNoPageIssues(issues, "/my-plan/create 미리보기");
  });

  test("제출 → 409 활성 플랜 교체 확인 모달 → replace:true 재요청 (includeStrength 미전송)", async ({ page }) => {
    const posts: Array<Record<string, unknown>> = [];
    await page.route("**/api/training-plans/me/self", async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      posts.push(body);
      if (posts.length === 1) {
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            ok: false,
            error: "이미 진행 중인 훈련이 있어요. 새로 만들면 기존 훈련은 보관 처리돼요.",
            code: "active_plan_exists",
            activePlan: { id: "plan-old", title: "풀 마라톤 3:30:00 (17주)", selfGenerated: false },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, id: "plan-new", title: "하프 마라톤 1:50:00 (13주)", includeStrength: false }),
      });
    });

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/my-plan/create?preview=1", { waitUntil: "networkidle" });
    await page.locator('[data-testid="self-intensity-aggressive"]').click();
    await page.locator('[data-testid="self-goal-half"]').click();
    await page.locator('[data-testid="self-days-4"]').click();
    await page.locator('[data-testid="self-duration-3m"]').click();
    await page.locator('[data-testid="self-plan-submit"]').click();

    // 1차 요청 — 강도·일정이 그대로 실리고, includeStrength 같은 근력 필드는 보내지 않는다
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0].goalDistance).toBe("half");
    expect(posts[0].daysPerWeek).toBe(4);
    expect(posts[0].duration).toBe("3m");
    expect(posts[0].intensityMode).toBe("aggressive");
    expect(posts[0].replace).toBe(false);
    expect(Object.hasOwn(posts[0], "includeStrength")).toBe(false);
    expect(Object.hasOwn(posts[0], "strengthIncluded")).toBe(false);
    expect(Object.hasOwn(posts[0], "strengthLevel")).toBe(false);
    expect(Object.hasOwn(posts[0], "memberId")).toBe(false);

    // 교체 확인 모달 — 기존 플랜 제목 안내
    await expect(page.locator('[data-testid="self-plan-conflict-body"]')).toBeVisible();
    await expect(page.locator('[data-testid="self-plan-conflict-body"]')).toContainText("풀 마라톤 3:30:00 (17주)");
    await expect(page.locator('[data-testid="self-plan-conflict-replace"]')).toBeVisible();

    // replace:true 로 재요청 → 성공 후 /my-plan (미리보기는 비로그인이라 /login 으로 이어진다)
    await page.locator('[data-testid="self-plan-conflict-replace"]').click();
    await expect.poll(() => posts.length).toBe(2);
    expect(posts[1].replace).toBe(true);
    expect(posts[1].intensityMode).toBe("aggressive");
    expect(Object.hasOwn(posts[1], "includeStrength")).toBe(false);
    await page.waitForURL(/\/login|\/my-plan/, { timeout: 15_000 });
    expect(pageErrors, "런타임 에러 0").toEqual([]);
  });
});
