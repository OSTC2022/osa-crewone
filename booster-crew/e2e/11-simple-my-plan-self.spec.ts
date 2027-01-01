import { expect, test, type Page } from "@playwright/test";

import { expandMyPlanHero, expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — ⑪ /my-plan 「내 훈련 플랜」(셀프 생성) 결과 화면 (390×844 · 실DB 쓰기 0)
 *
 *  · /my-plan/preview?demo=self — 결정론적 셀프 플랜(17주 · 풀 3:30 · 주 5일 · 표준 · 주간 공개)
 *  · 상단 통합 컴팩트 카드: 기본 접힘 [🎯 목표 · D-N · 주N일 · 강도] + 오늘/첫 훈련 요약 1줄 + [펼치기]
 *  · 펼치면: 강도 4단계 컨트롤(안정·표준·강화·집중 → PATCH /api/training-plans/me/self) ·
 *    [수정] → /my-plan/create?edit=1 · 대회 로드맵 · 오늘의 훈련
 *  · 훈련 달력 가로 슬라이드 3장: 세로형 주간 → 월간(회원은 잠금 안내) → 페이스 코칭 가이드(E·M·T·I·R)
 *  · 중복 강조 토글(스케줄표 ↔ 페이스 가이드)·하단 중복 페이스 가이드 없음 · 탭·도트·스와이프 이동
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
  test("접힘 통합 카드 + 펼침 강도 4단계 · 3장 슬라이드(주간→월간 잠금→페이스 가이드) · 중복 제거 · 넘침/에러 0", async ({ page }) => {
    const patchBodies: Array<Record<string, unknown>> = [];
    await stubPlanApis(page, patchBodies);
    const issues = trackPageIssues(page);

    const res = await page.goto("/my-plan/preview?demo=self", { waitUntil: "networkidle" });
    expect(res?.status(), "/my-plan/preview?demo=self HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();

    // ① 상단 통합 컴팩트 카드 — 기본은 접힘(핵심 2줄 + 펼치기)
    const summary = page.locator('[data-testid="self-plan-summary"]');
    await expect(summary).toBeVisible();
    await expect(summary).toHaveAttribute("data-expanded", "0");
    const line = page.locator('[data-testid="self-plan-summary-line"]');
    await expect(line).toContainText("2027 서울 국제마라톤");
    await expect(line).toContainText("D-118");
    await expect(line).toContainText("주 5일");
    await expect(line).toContainText("표준");
    await expect(page.locator('[data-testid="my-plan-hero-subline"]')).toContainText("오늘의 훈련");
    await expect(page.locator('[data-testid="my-plan-hero-toggle"]')).toHaveText(/펼치기/);
    // 접힘 상태에서는 강도 컨트롤·수정·오늘의 훈련·대회 로드맵이 DOM 에 없다
    await expect(page.locator('[data-testid="self-plan-intensity-control"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="self-plan-summary-edit"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-today-card"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="race-roadmap"]')).toHaveCount(0);
    // 관리자형 큰 헤더·대회 설정 입력 카드는 숨김
    await expect(page.locator('[data-testid="my-plan-header"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="race-setup-card"]')).toHaveCount(0);

    // ② 펼치기 — 강도 4단계 · [수정] · 대회 로드맵 · 오늘의 훈련
    await expandMyPlanHero(page);
    await expect(summary).toHaveAttribute("data-expanded", "1");
    await expect(page.locator('[data-testid="my-plan-hero-toggle"]')).toHaveText(/접기/);
    await expect(page.locator('[data-testid="self-plan-summary-edit"]')).toHaveAttribute("href", "/my-plan/create?edit=1");
    await expect(page.locator('[data-testid="self-plan-summary-basis"]')).toContainText("원스텝 현장 커리큘럼 + 주기화 기반");
    await expect(page.locator('[data-testid="race-roadmap"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-today-card"]')).toBeVisible();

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

    // 접기 다시
    await page.locator('[data-testid="my-plan-hero-toggle"]').click();
    await expect(summary).toHaveAttribute("data-expanded", "0");
    await expect(page.locator('[data-testid="my-plan-today-card"]')).toHaveCount(0);

    // ③ 훈련 달력 가로 슬라이드 3장 — 주간(세로형) → 월간(회원 잠금 안내) → 페이스 코칭 가이드
    await expect(page.locator('[data-testid="my-plan-schedule-wrap"]')).toBeVisible();
    const slider = page.locator('[data-testid="my-plan-slider"]');
    await expect(slider).toHaveAttribute("data-active-slide", "week");
    await expect(page.locator('[data-testid="my-plan-tab-schedule"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="self-plan-emphasis"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-week-view"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-week-grid"] button[data-testid^="plan-day-"]')).toHaveCount(7);
    await expect(page.locator('[data-testid="my-plan-week-grid"]')).toContainText("이지런");
    // 페이스 가이드는 이 슬라이드에만 — 페이지 하단 중복 없음
    await expect(page.locator('[data-testid="self-pace-guide"]')).toHaveCount(0);

    // 월간 슬라이드 — 일반 회원은 잠금 안내(미공개 주차 미노출)
    await page.locator('[data-testid="my-plan-slide-tab-month"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "month");
    await expect(page.locator('[data-testid="my-plan-month-locked"]')).toContainText("월간 달력은 잠겨 있어요");
    await expect(page.locator('[data-testid="my-plan-month-view"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="plan-day-2027-01-04"]')).toHaveCount(0);

    // 페이스 가이드 슬라이드 — E·M·T·I·R + 트레이닝 랩 링크
    await page.locator('[data-testid="my-plan-slide-tab-guide"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "guide");
    const guide = page.locator('[data-testid="self-pace-guide"]');
    await expect(guide).toBeVisible();
    await expect(page.locator('[data-testid="self-pace-guide"]')).toHaveCount(1);
    for (const key of ["E", "M", "T", "I", "R"]) {
      await expect(page.locator(`[data-testid="self-pace-guide-${key}"]`)).toBeVisible();
    }
    await expect(page.locator('[data-testid="self-pace-guide-more"]')).toHaveAttribute("href", "/pace");
    // 도트 인디케이터 — 3개, 현재 guide 활성
    await expect(page.locator('[data-testid="my-plan-slider-dots"] button')).toHaveCount(3);
    await expect(page.locator('[data-testid="my-plan-slide-dot-guide"]')).toHaveAttribute("aria-current", "true");
    await page.locator('[data-testid="my-plan-slide-dot-week"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "week");

    // 좌우 스와이프 — 주간에서 왼쪽으로 밀면 월간(잠금), 월간에서 오른쪽으로 밀면 주간
    const swipe = async (dx: number) => {
      const box = (await page.locator('[data-testid="my-plan-slider-viewport"]').boundingBox())!;
      const sx = Math.round(box.x + box.width / 2);
      const sy = Math.round(box.y + 80);
      await page.mouse.move(sx, sy);
      await page.mouse.down();
      await page.mouse.move(sx + Math.sign(dx) * 24, sy, { steps: 3 });
      await page.mouse.move(sx + dx, sy, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(320);
    };
    await swipe(-150);
    await expect(slider).toHaveAttribute("data-active-slide", "month");
    await expect(page.locator('[data-testid="my-plan-month-locked"]')).toBeVisible();
    await swipe(150);
    await expect(slider).toHaveAttribute("data-active-slide", "week");

    // 양방향 순환 — 첫 장(주간)에서 오른쪽(이전) → 마지막 장(페이스 가이드), 마지막 장에서 왼쪽(다음) → 첫 장(주간)
    await swipe(150);
    await expect(slider).toHaveAttribute("data-active-slide", "guide");
    await swipe(-150);
    await expect(slider).toHaveAttribute("data-active-slide", "week");

    await expectNoHorizontalOverflow(page, "/my-plan/preview?demo=self");
    expectNoPageIssues(issues, "/my-plan/preview?demo=self");
  });
});
