import { expect, test, type Page } from "@playwright/test";

import { expandMyPlanHero, expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — ⑬ /my-plan 리디자인 (390×844 · 실DB 쓰기 0)
 *
 *  · 상단 통합 컴팩트 카드: 기본 접힘(핵심 1~2줄 + [펼치기]) → 펼치면 강도·로드맵·오늘의 훈련
 *  · 훈련 달력 3장 가로 슬라이드: 세로형 주간 → 월간(관리자 전체 / 회원 잠금) → 페이스 가이드
 *  · 일별 컨디션 자동 저장(낙관적 UI + 저장됨) → 주간 점수 → 다음 주 볼륨·강도 자동 조정
 *  · 하체 부상(아킬레스·피로골절 의심) → 실내 자전거 · 일립티컬 대체운동 + 안전 구분 + 명칭 통일
 */

async function stubPlanApis(page: Page) {
  await page.route("**/api/training-plans/me/seen", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, state: "off" }) });
  });
  await page.route("**/api/training-plans/me/state", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, state: null }) });
  });
}

test.describe("/my-plan 리디자인 — 통합 컴팩트 카드 · 가로 슬라이드 · 일별 컨디션 · 대체운동 (390×844)", () => {
  test("상단 통합 카드 — 기본 접힘(2줄) + [펼치기] 로 강도·로드맵·내 대회 설정·오늘의 훈련", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    await page.goto("/my-plan/preview?admin=1&hero=collapsed", { waitUntil: "networkidle" });

    const hero = page.locator('[data-testid="my-plan-header"]');
    await expect(hero).toBeVisible();
    await expect(hero).toHaveAttribute("data-expanded", "0");
    const line = page.locator('[data-testid="my-plan-hero-line"]');
    await expect(line).toContainText("풀 마라톤 3:30:00");
    await expect(line).toContainText("D-118");
    await expect(line).toContainText("주 5일");
    await expect(line).toContainText("표준");
    await expect(page.locator('[data-testid="my-plan-hero-subline"]')).toContainText("오늘의 훈련");
    await expect(page.locator('[data-testid="my-plan-hero-subline"]')).toContainText("이지런");
    await expect(page.locator('[data-testid="my-plan-hero-toggle"]')).toHaveText(/펼치기/);

    // 접힘 — 세부 카드·오늘의 훈련이 DOM 에 없다
    await expect(page.locator('[data-testid="my-plan-today-card"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="race-roadmap"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="race-setup-card"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-dday"]')).toHaveCount(0);

    // 펼침 — 하나의 카드 안에 로드맵 · 내 대회 설정 · 오늘의 훈련이 모두 들어온다
    await expandMyPlanHero(page);
    await expect(hero).toHaveAttribute("data-expanded", "1");
    await expect(page.locator('[data-testid="my-plan-hero-toggle"]')).toHaveText(/접기/);
    await expect(page.locator('[data-testid="my-plan-dday"]')).toHaveText("D-118");
    await expect(page.locator('[data-testid="my-plan-header-week"]')).toContainText("1주차 · 기초 적응");
    await expect(page.locator('[data-testid="race-roadmap"]')).toBeVisible();
    await expect(page.locator('[data-testid="race-setup-card"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-today-card"]')).toBeVisible();

    // 다시 접기
    await page.locator('[data-testid="my-plan-hero-toggle"]').click();
    await expect(hero).toHaveAttribute("data-expanded", "0");
    await expect(page.locator('[data-testid="my-plan-today-card"]')).toHaveCount(0);

    await expectNoHorizontalOverflow(page, "통합 컴팩트 카드");
    expectNoPageIssues(issues, "/my-plan/preview?admin=1&hero=collapsed");
  });

  test("훈련 달력 가로 슬라이드 3장 — 세로형 주간 → 월간(관리자) → 페이스 가이드 · 탭/도트/스와이프", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    await page.goto("/my-plan/preview?admin=1&hero=collapsed", { waitUntil: "networkidle" });

    const slider = page.locator('[data-testid="my-plan-slider"]');
    await expect(slider).toHaveAttribute("data-active-slide", "week");
    await expect(page.locator('[data-testid="my-plan-slide-tab-week"]')).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('[data-testid="my-plan-slide-tab-month"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-slide-tab-guide"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-slider-dots"] button')).toHaveCount(3);

    // 1번 — 세로형 주간 달력: 요일 행 7개 · 행을 누르면 상세 시트
    const week = page.locator('[data-testid="my-plan-week-view"]');
    await expect(week).toBeVisible();
    const rows = page.locator('[data-testid="my-plan-week-grid"] button[data-testid^="plan-day-"]');
    await expect(rows).toHaveCount(7);
    await expect(page.locator('[data-testid="plan-day-2026-12-28"]')).toContainText("이지런");
    await expect(page.locator('[data-testid="plan-day-2026-12-28"]')).toContainText("월");
    await expect(page.locator('[data-testid="plan-day-2026-12-28"]')).toContainText("28");
    await expect(page.locator('[data-testid="plan-day-2027-01-03"]')).toContainText("LSD");
    // 페이스 가이드는 슬라이드 안에만 — 하단 중복 0
    await expect(page.locator('[data-testid="my-plan-guide"]')).toHaveCount(0);

    // 2번 — 월간 달력 (관리자는 전체 주차)
    await page.locator('[data-testid="my-plan-slide-tab-month"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "month");
    const month = page.locator('[data-testid="my-plan-month-view"]');
    await expect(month).toBeVisible();
    await expect(month).toContainText("2026년 12월");
    await page.locator('[data-testid="my-plan-month-next"]').click();
    await expect(month).toContainText("2027년 1월");
    await expect(page.locator('[data-testid="plan-day-2027-01-04"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-slide-dot-month"]')).toHaveAttribute("aria-current", "true");

    // 3번 — 페이스 가이드 (별도 하단 영역 제거, 슬라이드 1장만)
    await page.locator('[data-testid="my-plan-slide-dot-guide"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "guide");
    const guide = page.locator('[data-testid="my-plan-guide"]');
    await expect(guide).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-guide"]')).toHaveCount(1);
    await expect(guide).toContainText("트레이닝 랩 페이스 & 코칭 가이드");
    await expect(page.locator('[data-testid="my-plan-week-view"]')).toHaveCount(0);

    // 도트 인터랙션 — week 로 복귀 후 탭·스와이프로 이동
    await page.locator('[data-testid="my-plan-slide-dot-week"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "week");
    const swipe = async (dx: number) => {
      const vp = page.locator('[data-testid="my-plan-slider-viewport"]');
      await vp.scrollIntoViewIfNeeded();
      const box = (await vp.boundingBox())!;
      const sx = Math.round(box.x + box.width * 0.75);
      const sy = Math.round(box.y + Math.min(90, box.height / 2));
      await page.mouse.move(sx, sy);
      await page.mouse.down();
      await page.mouse.move(sx + Math.sign(dx) * 24, sy, { steps: 3 });
      await page.mouse.move(sx + dx, sy, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(320);
    };
    await swipe(-150);
    await expect(slider).toHaveAttribute("data-active-slide", "month");
    await swipe(-150);
    await expect(slider).toHaveAttribute("data-active-slide", "guide");
    await swipe(150);
    await expect(slider).toHaveAttribute("data-active-slide", "month");
    // 양방향 순환 — 월간에서 오른쪽(이전) → 주간(첫 장), 주간에서 오른쪽(이전) → 페이스 가이드(마지막 장) → 왼쪽(다음) → 주간
    await swipe(150);
    await expect(slider).toHaveAttribute("data-active-slide", "week");
    await swipe(150);
    await expect(slider).toHaveAttribute("data-active-slide", "guide");
    await swipe(-150);
    await expect(slider).toHaveAttribute("data-active-slide", "week");

    await expectNoHorizontalOverflow(page, "훈련 달력 슬라이드");
    expectNoPageIssues(issues, "/my-plan/preview?admin=1&hero=collapsed");
  });

  test("일별 컨디션 자동 저장 → 주간 점수 → 다음 주 자동 조정 · 새로고침 유지 · 하체 통증 시 대체운동", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    await page.goto("/my-plan/preview?admin=1&hero=collapsed", { waitUntil: "networkidle" });

    const card = page.locator('[data-testid="my-plan-condition-card"]');
    await expect(card).toBeVisible();
    await expect(page.locator('[data-testid="condition-save-state"]')).toContainText("탭하면 자동 저장");
    await expect(page.locator('[data-testid="condition-no-data"]')).toBeVisible();

    // 좋음 탭 → 즉시 자동 저장(낙관적 UI) + localStorage + 주간 점수 90점 안정 → 다음 주 100% 유지
    await page.locator('[data-testid="condition-good"]').click();
    await expect(page.locator('[data-testid="condition-save-state"]')).toContainText("저장됨 ✓");
    await expect(page.locator('[data-testid="condition-good"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="condition-week-score"]')).toHaveText("90점");
    await expect(page.locator('[data-testid="condition-grade"]')).toHaveText("안정");
    await expect(page.locator('[data-testid="condition-next-week-adjustment"]')).toContainText("다음 주(2주차) 훈련에 자동 반영");
    await expect(page.locator('[data-testid="condition-adjust-volume"]')).toHaveText("볼륨 100%");
    await expect(page.locator('[data-testid="condition-adjust-intensity"]')).toContainText("강도 유지");
    const saved1 = await page.evaluate(() => window.localStorage.getItem("crewone:daily-condition:preview-member"));
    expect(JSON.parse(saved1 ?? "{}")["2026-12-28"].condition).toBe("good");

    // 피곤 + 잠 부족 + 아침 무거움 → 점수 하락 · 높은 주의 · 다음 주 볼륨 85% · 고강도 완화 → 2주차에 자동 반영
    await page.locator('[data-testid="condition-tired"]').click();
    await page.locator('[data-testid="feedback-signal-sleep"]').click();
    await page.locator('[data-testid="feedback-signal-morningFatigue"]').click();
    await expect(page.locator('[data-testid="condition-week-score"]')).toHaveText("43점");
    await expect(page.locator('[data-testid="condition-grade"]')).toHaveText("높은 주의");
    await expect(page.locator('[data-testid="condition-adjust-volume"]')).toHaveText("볼륨 85%");
    await expect(page.locator('[data-testid="condition-adjust-intensity"]')).toContainText("고강도 완화");
    await expect(page.locator('[data-testid="condition-applied-badge"]')).toContainText("2주차 스케줄에 반영됨");

    // 통증 부위 선택(종아리) → 컨디션 자동 '통증' · 회복 주간 · 대체운동 카드 표시
    await page.locator('[data-testid="condition-pain-calf"]').click();
    await expect(page.locator('[data-testid="condition-pain"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="condition-grade"]')).toHaveText("회복 필요");
    await expect(page.locator('[data-testid="condition-adjust-volume"]')).toHaveText("볼륨 75%");
    await expect(page.locator('[data-testid="condition-adjust-intensity"]')).toContainText("회복 주간");

    const cross = page.locator('[data-testid="cross-training-card"]');
    await expect(cross).toBeVisible();
    await expect(cross).toContainText("실내 자전거");
    await expect(cross).toContainText("일립티컬");
    await expect(cross).toContainText("10~15bpm");
    await expect(cross).toContainText("85~95 rpm");
    await expect(cross).toContainText("RPE");
    await expect(cross).toContainText("브랜드·모델마다");
    await expect(cross).toContainText("발바닥 중앙");
    await expect(cross).toContainText("통증이 생기면 즉시 중단");
    await expect(cross).toContainText("실내 자전거로 전환");
    await expect(page.locator('[data-testid="stress-fracture-alert"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="cross-training-machine-indoor_bike"]')).toHaveAttribute("data-available", "1");
    await expect(page.locator('[data-testid="cross-training-machine-elliptical"]')).toHaveAttribute("data-available", "1");
    await expect(page.locator('[data-testid="cross-training-other-days"]')).toBeVisible();
    await expect(page.locator('[data-testid="plan-day-2026-12-28"]')).toHaveAttribute("data-cross-training", "1");
    await expect(page.locator('[data-testid="plan-day-cross-2026-12-28"]')).toContainText("실내 자전거");

    // 2주차(자동 조정된 주) — 주차 넘기면 자동 반영 배지 + 날짜 상세에 조정 메모
    await page.locator('[data-testid="my-plan-week-next"]').click();
    await expect(page.locator('[data-testid="my-plan-week-view"]')).toContainText("2주차");
    await expect(page.locator('[data-testid="my-plan-week-condition-note"]')).toContainText("컨디션 자동 반영");
    await page.locator('[data-testid="plan-day-2027-01-04"]').click();
    await expect(page.locator('[data-testid="my-plan-day-sheet"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-day-sheet-body"]')).toContainText("컨디션 자동 조절");
    await page.locator('[data-testid="my-plan-day-sheet-close"]').click();

    // 새로고침 후에도 자동 저장 기록이 유지된다(서버 미적용이어도 localStorage 폴백)
    await page.goto("/my-plan/preview?admin=1&hero=collapsed", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="condition-pain-calf"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="condition-save-state"]')).toContainText("저장됨 ✓");
    await expect(page.locator('[data-testid="cross-training-card"]')).toBeVisible();

    await expectNoHorizontalOverflow(page, "일별 컨디션 · 자동 조정");
    expectNoPageIssues(issues, "/my-plan/preview?admin=1&hero=collapsed");
  });

  test("피로골절 의심 — 즉시 러닝 중단·전문의 진료 안내 · 일립티컬 보류 · 실내 자전거/휴식만", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    await page.goto("/my-plan/preview?conditions=stress_fracture", { waitUntil: "networkidle" });

    await expect(page.locator('[data-testid="stress-fracture-alert"]')).toContainText("즉시 러닝을 중단");
    await expect(page.locator('[data-testid="stress-fracture-alert"]')).toContainText("정형외과·재활의학과");
    await expect(page.locator('[data-testid="cross-training-machine-indoor_bike"]')).toHaveAttribute("data-available", "1");
    await expect(page.locator('[data-testid="cross-training-machine-elliptical"]')).toHaveAttribute("data-available", "0");
    await expect(page.locator('[data-testid="cross-training-hold-elliptical"]')).toContainText("피로골절");
    await expect(page.locator('[data-testid="cross-training-hold-elliptical"]')).toContainText("전문의");
    await expect(page.locator('[data-testid="condition-grade"]')).toHaveText("회복 필요");
    await expect(page.locator('[data-testid="condition-week-score"]')).toHaveText("15점");
    await expect(page.locator('[data-testid="condition-adjust-volume"]')).toHaveText("볼륨 75%");
    await expect(page.locator('[data-testid="condition-adjust-intensity"]')).toContainText("회복 주간");

    // 회원 월간 슬라이드는 잠금 안내 유지
    await page.locator('[data-testid="my-plan-slide-tab-month"]').click();
    await expect(page.locator('[data-testid="my-plan-month-locked"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-month-view"]')).toHaveCount(0);

    // 명칭 통일 — 스피닝/바이크 금지, 단독 '자전거' 없음(실내 자전거만)
    const text = await page.locator("body").innerText();
    expect(text).not.toContain("스피닝");
    expect(text).not.toContain("바이크");
    expect(text.replaceAll("실내 자전거", "")).not.toContain("자전거");

    await expectNoHorizontalOverflow(page, "피로골절 의심 대체운동");
    expectNoPageIssues(issues, "/my-plan/preview?conditions=stress_fracture");
  });

  test("아킬레스 — 실내 자전거·일립티컬 둘 다 가능 · 통증 시 실내 자전거로 전환 · 날짜 상세 시트 대체운동 카드", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    await page.goto("/my-plan/preview?conditions=achilles", { waitUntil: "networkidle" });

    const cross = page.locator('[data-testid="cross-training-card"]');
    await expect(cross).toBeVisible();
    await expect(page.locator('[data-testid="stress-fracture-alert"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="cross-training-machine-indoor_bike"]')).toHaveAttribute("data-available", "1");
    await expect(page.locator('[data-testid="cross-training-machine-elliptical"]')).toHaveAttribute("data-available", "1");
    await expect(cross).toContainText("아킬레스");
    await expect(cross).toContainText("일립티컬 대신 실내 자전거로 전환");
    await expect(cross).toContainText("목표 심박");
    await expect(cross).toContainText("10~15bpm 낮게");
    await expect(cross).toContainText("적당한(가벼운~중간) 저항");

    // 주간 행에 대체운동 표시 · 행을 누르면 날짜 상세 시트에 대체운동 카드
    await expect(page.locator('[data-testid="plan-day-2026-12-28"]')).toHaveAttribute("data-cross-training", "1");
    await page.locator('[data-testid="plan-day-2026-12-28"]').click();
    const sheet = page.locator('[data-testid="my-plan-day-sheet"]');
    await expect(sheet).toBeVisible();
    const sheetCross = page.locator('[data-testid="my-plan-sheet-cross-training"]');
    await expect(sheetCross).toBeVisible();
    await expect(sheetCross).toContainText("실내 자전거");
    await expect(sheetCross).toContainText("일립티컬");
    await page.locator('[data-testid="my-plan-day-sheet-close"]').click();
    await expect(sheet).toHaveCount(0);

    const text = await page.locator("body").innerText();
    expect(text).not.toContain("스피닝");
    expect(text).not.toContain("바이크");
    expect(text.replaceAll("실내 자전거", "")).not.toContain("자전거");

    await expectNoHorizontalOverflow(page, "아킬레스 대체운동");
    expectNoPageIssues(issues, "/my-plan/preview?conditions=achilles");
  });
});
