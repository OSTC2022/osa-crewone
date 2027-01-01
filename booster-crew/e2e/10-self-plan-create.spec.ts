import { expect, test, type Page } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — ⑩ /my-plan/create 심플 「내 훈련 플랜」 슬라이드형 입력 (390×844 · 실DB 쓰기 0)
 *
 *  · CI(로컬 next start · VERCEL_ENV 미설정)에서만 열리는 `?preview=1` 미리보기로 로그인 없이 폼을 검증한다.
 *  · 4스텝: ① 목표(대회 검색·날짜 → 기간 자동, 달성 기록, 서브 대회) → ② 훈련 요일 → ③ 몸·경력 → ④ 강도·컨디션
 *  · 4단계 훈련 강도·양 버튼(보수적·보통·공격적·매우 공격적) · very_aggressive 경고 배너 · 힌트 전환
 *  · 컨디션 피드백(객관식 4개) 선택에 따라 강도 자동 조절 (약간 피곤=한 단계 아래 · 회복 필요=보수적 상한)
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

async function goToStep(page: Page, step: 2 | 3 | 4) {
  for (let current = Number(await page.locator('[data-testid="self-plan-form"]').getAttribute("data-step")); current < step; current += 1) {
    await page.locator('[data-testid="self-plan-next"]').click();
  }
  await expect(page.locator('[data-testid="self-plan-form"]')).toHaveAttribute("data-step", String(step));
}

test.describe("/my-plan/create 심플 「내 훈련 플랜」 (390×844)", () => {
  test("4스텝 슬라이드 폼 · 4단계 강도 선택/경고/힌트 · 컨디션 자동 조절 · 대회 날짜 주수 안내 · 390px 넘침/에러 0", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/my-plan/create?preview=1", { waitUntil: "networkidle" });
    expect(res?.status(), "/my-plan/create?preview=1 HTTP 200").toBe(200);

    await expect(page.locator('[data-testid="my-plan-create-page"]')).toBeVisible();
    await expect(page.locator('[data-testid="self-plan-preview-banner"]')).toBeVisible();
    await expect(page.locator('[data-testid="self-plan-form"]')).toBeVisible();
    await expect(page.locator('[data-testid="self-plan-running-only-note"]')).toContainText("러닝 전용");
    // 🔒 보강운동 블라인드 — 안내 문구에 근력·보강운동 표현이 없다
    await expect(page.locator('[data-testid="self-plan-running-only-note"]')).not.toContainText("보강운동");
    await expect(page.locator('[data-testid="self-plan-running-only-note"]')).not.toContainText("근력");
    // 「맞춤 훈련 생성기」 같은 관리자 표현은 없다
    await expect(page.locator('[data-testid="my-plan-create-page"]')).not.toContainText("생성기");
    // 근거 한 줄
    await expect(page.locator('[data-testid="self-plan-basis"]')).toContainText("원스텝 현장 커리큘럼 + VDOT 주기화 기반");

    // ① 목표 스텝
    await expect(page.locator('[data-testid="self-plan-step"]')).toContainText("1 / 4");
    for (const d of ["10k", "half", "full"]) {
      await expect(page.locator(`[data-testid="self-goal-${d}"]`)).toBeVisible();
    }
    await expect(page.locator('[data-testid="self-race-search"]')).toBeVisible();
    await expect(page.locator('[data-testid="self-sub-add"]')).toBeVisible();
    // 서브 대회 추가 → 입력 행 1개
    await page.locator('[data-testid="self-sub-add"]').click();
    await expect(page.locator('[data-testid="self-sub-row-0"]')).toBeVisible();

    // 대회 날짜 → 주수 자동 안내 (오늘 + 70일 → 10~11주)
    await fillFutureRaceDate(page);
    await expect(page.locator('[data-testid="self-race-weeks"]')).toContainText("주 프로그램으로 맞춰요");
    await expect(page.locator('[data-testid="self-race-weeks"]')).toContainText(/대회일까지 \d+주/);

    // 너무 가까운 대회 날짜(오늘 + 3일) → 즉시 안내
    const soon = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    await page.locator('[data-testid="self-race-date"]').fill(soon);
    await expect(page.locator('[data-testid="self-race-weeks"]')).toContainText("최소 4주");

    // 대회 지우기 → 기간 버튼이 다시 보이고 누르면 대회 날짜 기준이 풀린다
    await page.locator('[data-testid="self-race-clear"]').click();
    await page.locator('[data-testid="self-duration-3m"]').click();
    await expect(page.locator('[data-testid="self-duration-3m"]')).toHaveAttribute("aria-pressed", "true");

    // ② 훈련 요일 스텝
    await goToStep(page, 2);
    await expect(page.locator('[data-testid="self-plan-step"]')).toContainText("2 / 4");
    await page.locator('[data-testid="self-days-4"]').click();
    await expect(page.locator('[data-testid="self-days-4"]')).toHaveAttribute("aria-pressed", "true");

    // ③ 몸 · 경력 스텝
    await goToStep(page, 3);
    await expect(page.locator('[data-testid="self-plan-step"]')).toContainText("3 / 4");
    await expect(page.locator('[data-testid="self-height-cm"]')).toBeVisible();
    await expect(page.locator('[data-testid="self-weight-kg"]')).toBeVisible();
    await page.locator('[data-testid="self-experience-intermediate"]').click();
    await expect(page.locator('[data-testid="self-experience-intermediate"]')).toHaveAttribute("aria-pressed", "true");

    // ④ 강도 · 컨디션 스텝
    await goToStep(page, 4);
    await expect(page.locator('[data-testid="self-plan-step"]')).toContainText("4 / 4");
    for (const mode of ["conservative", "balanced", "aggressive", "very_aggressive"]) {
      await expect(page.locator(`[data-testid="self-intensity-${mode}"]`)).toBeVisible();
    }
    for (const cond of ["good", "slightly_tired", "sore", "recovery"]) {
      await expect(page.locator(`[data-testid="self-condition-${cond}"]`)).toBeVisible();
    }

    // 기본 = 보통(balanced) + 컨디션 좋음 · 경고 없음
    await expect(page.locator('[data-testid="self-intensity-balanced"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="self-condition-good"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="self-intensity-hint"]')).toContainText("기본 균형");
    await expect(page.locator('[data-testid="self-intensity-warning"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="self-effective-intensity-label"]')).toHaveText("보통");

    // 매우 공격적 → 부상 주의 경고 배너
    await page.locator('[data-testid="self-intensity-very_aggressive"]').click();
    await expect(page.locator('[data-testid="self-intensity-very_aggressive"]')).toHaveAttribute("aria-pressed", "true");
    const warning = page.locator('[data-testid="self-intensity-warning"]');
    await expect(warning).toBeVisible();
    await expect(warning).toContainText("부상 위험이 높아요");
    await expect(page.locator('[data-testid="self-intensity-hint"]')).toContainText("1.25×");

    // 컨디션 「약간 피곤」 → 한 단계 아래로 자동 조절 (매우 공격적 → 공격적)
    await page.locator('[data-testid="self-condition-slightly_tired"]').click();
    await expect(page.locator('[data-testid="self-effective-intensity-label"]')).toHaveText("공격적");
    await expect(page.locator('[data-testid="self-condition-note"]')).toHaveAttribute("data-adjusted", "1");
    await expect(page.locator('[data-testid="self-condition-note"]')).toContainText("한 단계 낮춰서");
    await expect(page.locator('[data-testid="self-intensity-warning"]')).toHaveCount(0);

    // 컨디션 「회복 필요」 → 보수적 상한으로 자동 조절
    await page.locator('[data-testid="self-condition-recovery"]').click();
    await expect(page.locator('[data-testid="self-effective-intensity-label"]')).toHaveText("보수적");
    await expect(page.locator('[data-testid="self-condition-note"]')).toContainText("보수적 상한");
    await expect(page.locator('[data-testid="self-intensity-hint"]')).toContainText("0.85×");

    // 컨디션 좋음으로 되돌리면 선택한 강도 그대로
    await page.locator('[data-testid="self-condition-good"]').click();
    await page.locator('[data-testid="self-intensity-conservative"]').click();
    await expect(page.locator('[data-testid="self-intensity-warning"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="self-intensity-hint"]')).toContainText("완주와 부상 방지 우선");
    await expect(page.locator('[data-testid="self-intensity-hint"]')).toContainText("0.85×");
    await page.locator('[data-testid="self-intensity-aggressive"]').click();
    await expect(page.locator('[data-testid="self-intensity-hint"]')).toContainText("기록 단축 집중");
    await expect(page.locator('[data-testid="self-intensity-hint"]')).toContainText("1.12×");

    // 뒤로 가기 → 이전 스텝 유지
    await page.locator('[data-testid="self-plan-prev"]').click();
    await expect(page.locator('[data-testid="self-plan-step"]')).toContainText("3 / 4");

    await expectNoHorizontalOverflow(page, "/my-plan/create 미리보기");
    expectNoPageIssues(issues, "/my-plan/create 미리보기");
  });

  test("제출 → 409 활성 플랜 교체 확인 모달 → replace:true 재요청 (condition·includeStrength 미전송)", async ({ page }) => {
    const posts: Array<Record<string, unknown>> = [];
    await page.route("**/api/training-plans/me/self", async (route) => {
      if (route.request().method() !== "POST") {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
        return;
      }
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
    await page.locator('[data-testid="self-goal-half"]').click();
    await page.locator('[data-testid="self-duration-3m"]').click();
    await goToStep(page, 2);
    await page.locator('[data-testid="self-days-4"]').click();
    await goToStep(page, 4);
    await page.locator('[data-testid="self-intensity-aggressive"]').click();
    await page.locator('[data-testid="self-condition-good"]').click();
    await page.locator('[data-testid="self-plan-submit"]').click();

    // 1차 요청 — 강도·일정·컨디션이 그대로 실리고, includeStrength 같은 근력 필드는 보내지 않는다
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0].goalDistance).toBe("half");
    expect(posts[0].daysPerWeek).toBe(4);
    expect(posts[0].duration).toBe("3m");
    expect(posts[0].intensityMode).toBe("aggressive");
    expect(posts[0].condition).toBe("good");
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
