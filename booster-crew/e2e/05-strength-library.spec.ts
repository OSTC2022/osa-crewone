import { expect, test, type Page } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — ⑤ 보강운동 영상 보관함(/strength) · 보강운동 불러오기(/my-plan 날짜 상세 시트)
 *
 *  · /strength: 2열 카드 그리드 · 부위 필터 칩 · 검색 · 모달 영상 재생 · 게스트 담기 → 로그인 안내
 *  · /my-plan/preview: 날짜 상세 시트 「＋ 보강운동 불러오기」 → 피커 다중 선택 → 그 날 루틴에 추가
 *    → 완료 체크 → 새로고침 유지(localStorage) → 제거 × · 기본 루틴 중복 선택 불가
 *  · 실DB 0 — 미리보기 라우트 + 로컬 localStorage 만 사용한다.
 */

async function stubPlanApis(page: Page) {
  await page.route("**/api/training-plans/me/seen", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, state: "off" }) });
  });
  await page.route("**/api/training-plans/me/state", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, state: null }) });
  });
}

test.describe("보강운동 영상 보관함 · 불러오기 (390×844)", () => {
  test("/strength — 2열 카드 그리드·필터 칩·검색·모달 영상 재생·게스트 담기 로그인 안내", async ({ page }) => {
    const issues = trackPageIssues(page);

    const res = await page.goto("/strength", { waitUntil: "networkidle" });
    expect(res?.status(), "/strength HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="strength-library-view"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-title"]')).toContainText("보강운동 영상 25종");
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 25종 / 전체 25종");

    // 2열 그리드 — 카드 25개, 카드 폭이 2열(약 절반)인지 확인
    const grid = page.locator('[data-testid="strength-library-grid"]');
    const cards = grid.locator('[data-testid^="strength-library-card-"]');
    await expect(cards).toHaveCount(25);
    const firstBox = await page.locator('[data-testid="strength-library-card-step-down"]').boundingBox();
    const secondBox = await page.locator('[data-testid="strength-library-card-lunge"]').boundingBox();
    expect(firstBox && secondBox, "첫 두 카드 위치").toBeTruthy();
    expect(Math.abs((firstBox?.y ?? 0) - (secondBox?.y ?? 0)), "첫 줄 2열").toBeLessThan(4);
    expect(secondBox!.x, "두 번째 카드가 오른쪽 열").toBeGreaterThan(firstBox!.x + 100);
    // 새로 추가된 하체 영상 카드 — 포스터 webp · 「▶ 영상」 배지 · 부위 태그 · 권장 세트/횟수
    const card = page.locator('[data-testid="strength-library-card-step-down"]');
    await expect(card.locator('[data-testid="strength-library-video-badge-step-down"]')).toHaveText("▶ 영상");
    await expect(card).toContainText("허벅지 · 엉덩이");
    await expect(card).toContainText("2세트 × 8회(좌우)");
    const poster = page.locator('[data-testid="strength-library-poster-step-down"]');
    await expect.poll(async () => poster.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 8000 }).toBeGreaterThan(0);
    expect(await poster.getAttribute("src")).toBe("/strength/videos/step-down.webp");
    const fit = await poster.evaluate((el) => getComputedStyle(el).objectFit);
    expect(fit, "썸네일 object-contain").toBe("contain");

    // 필터 칩 — 하체 10종 · 발목/종아리 4종 (3차 배치까지)
    await page.locator('[data-testid="strength-library-chip-lower"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 10종 / 전체 25종");
    await expect(page.locator('[data-testid="strength-library-card-wall-sit"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-step-down"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-squat"]')).toHaveCount(1);
    await page.locator('[data-testid="strength-library-chip-ankle"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 4종 / 전체 25종");
    await expect(page.locator('[data-testid="strength-library-card-calf-raise-bent"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-single-leg-calf-raise"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-squat"]')).toHaveCount(0);

    // 검색 — 칩과 함께 적용 · 결과 없음 안내 · 검색어 지우기
    await page.locator('[data-testid="strength-library-chip-all"]').click();
    await page.locator('[data-testid="strength-library-search"]').fill("월싯");
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 1종 / 전체 25종");
    await expect(page.locator('[data-testid="strength-library-card-wall-sit"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-search"]').fill("종아리");
    await expect(page.locator('[data-testid="strength-library-card-calf-raise-bent"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-wall-sit"]')).toHaveCount(0);
    await page.locator('[data-testid="strength-library-search"]').fill("없는운동zzz");
    await expect(page.locator('[data-testid="strength-library-empty"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-search-clear"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 25종 / 전체 25종");

    // 칩 + 검색이 끝난 뒤 카드 탭 → 자세 가이드 모달 (영상 5초 루프 + 따라 하는 법 + 체크포인트 + 자주 하는 실수)
    await page.locator('[data-testid="strength-library-open-wall-sit"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toBeVisible();
    const video = page.locator('[data-testid="pose-video"]');
    await expect(video).toBeVisible();
    await expect(page.locator('[data-testid="pose-video-badge"]')).toContainText("실사 영상");
    await expect(video).toHaveAttribute("src", "/strength/videos/wall-sit.mp4");
    await expect(video).toHaveAttribute("poster", "/strength/videos/wall-sit.webp");
    await expect.poll(async () => video.evaluate((el) => (el as HTMLVideoElement).readyState), { timeout: 10000 }).toBeGreaterThanOrEqual(2);
    await expect.poll(async () => video.evaluate((el) => (el as HTMLVideoElement).currentTime), { timeout: 6000 }).toBeGreaterThan(0);
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toContainText("따라 하는 법");
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toContainText("핵심 체크포인트");
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toContainText("자주 하는 실수");
    // 게스트 — 담기 버튼은 로그인 안내로 동작한다
    const addBtn = page.locator('[data-testid="pose-add-routine-btn"]');
    await expect(addBtn).toContainText("로그인하고 오늘 루틴에 담기");
    await expectNoHorizontalOverflow(page, "/strength");
    expectNoPageIssues(issues, "/strength");
    await addBtn.click();
    await page.waitForURL("**/login?next=/strength", { timeout: 10000 });
    await expect(page.url()).toContain("/login?next=/strength");
  });

  test("/my-plan 날짜 상세 시트 — ＋ 보강운동 불러오기 → 피커 선택·추가 → 체크 → 새로고침 유지 → 제거 ×", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    await page.goto("/my-plan/preview", { waitUntil: "networkidle" });

    // 보관함 진입 버튼 — 상단 헤더
    const libLink = page.locator('[data-testid="my-plan-video-library-link"]');
    await expect(libLink).toBeVisible();
    await expect(libLink).toContainText("🎬 보강운동 영상");
    expect(await libLink.getAttribute("href")).toBe("/strength");

    // 12/28(월) 상세 시트 열기 — 기본 추천 루틴 4종
    await page.locator('[data-testid="plan-day-2026-12-28"]').click();
    const sheet = page.locator('[data-testid="my-plan-day-sheet"]');
    await expect(sheet).toBeVisible();
    const sheetCard = sheet.locator('[data-testid="strength-routine-card-2026-12-28"]');
    await expect(sheetCard).toContainText("완료 0/4");
    await expect(page.locator('[data-testid="my-plan-sheet-import-btn"]')).toContainText("＋ 보강운동 불러오기");

    // ＋ 보강운동 불러오기 → 영상 보관함 피커
    await page.locator('[data-testid="my-plan-sheet-import-btn"]').click();
    const picker = page.locator('[data-testid="strength-picker-modal"]');
    await expect(picker).toBeVisible();
    await expect(picker).toContainText("12월 28일 (월) 루틴에 담을 운동을 골라요");
    await expect(page.locator('[data-testid="strength-picker-confirm"]')).toBeDisabled();
    // 기본 추천 루틴에 이미 있는 운동은 「담김」 — 선택 불가
    await expect(page.locator('[data-testid="strength-library-card-calf-raise-straight"]')).toHaveAttribute("data-existing", "1");
    await expect(page.locator('[data-testid="strength-library-add-calf-raise-straight"]')).toBeDisabled();
    await expect(page.locator('[data-testid="strength-library-card-dead-bug"]')).toHaveAttribute("data-existing", "1");
    await expect(page.locator('[data-testid="strength-library-card-hip-circle"]')).toHaveAttribute("data-existing", "1");

    // 필터 칩(하체) → 검색(월싯) → 선택 2개(월싯 + 검색 지우고 런지)
    await page.locator('[data-testid="strength-picker-chip-lower"]').click();
    await page.locator('[data-testid="strength-picker-search"]').fill("월싯");
    await expect(page.locator('[data-testid="strength-library-card-wall-sit"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-add-wall-sit"]').click();
    await expect(page.locator('[data-testid="strength-picker-status"]')).toHaveText("1개 선택됨");
    await page.locator('[data-testid="strength-picker-search"]').fill("런지");
    await page.locator('[data-testid="strength-library-add-lunge"]').click();
    await expect(page.locator('[data-testid="strength-picker-status"]')).toHaveText("2개 선택됨");
    // 카드 탭 → 모달에서도 「이 날 루틴에 담기」
    await page.locator('[data-testid="strength-library-open-lunge"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toBeVisible();
    await expect(page.locator('[data-testid="pose-video"]')).toHaveAttribute("src", "/strength/videos/lunge.mp4");
    await expect(page.locator('[data-testid="pose-add-routine-btn"]')).toContainText("루틴에 담김");
    await page.locator('[data-testid="pose-guide-close"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toHaveCount(0);

    // 2개 루틴에 추가 → 피커 닫힘 · 루틴 카드 4 → 6종 · 불러온 운동 표시
    await page.locator('[data-testid="strength-picker-confirm"]').click();
    await expect(picker).toHaveCount(0);
    await expect(sheetCard).toContainText("완료 0/6");
    await expect(sheet.locator('[data-testid="strength-exercise-item-2026-12-28-4"]')).toContainText("월싯");
    await expect(sheet.locator('[data-testid="strength-exercise-item-2026-12-28-4"]')).toContainText("불러온 운동");
    await expect(sheet.locator('[data-testid="strength-exercise-video-badge-2026-12-28-4"]')).toHaveText("▶ 영상");
    await expect(sheet.locator('[data-testid="strength-exercise-item-2026-12-28-5"]')).toContainText("런지");
    expect(await sheet.locator('[data-testid="strength-exercise-thumb-2026-12-28-4"] img').getAttribute("src")).toBe(
      "/strength/videos/wall-sit.webp",
    );
    await expect(page.locator('[data-testid="my-plan-sheet-import-btn"]')).toContainText("2개 담음");

    // 불러온 운동 자세 보기 모달 — 영상 + 완료 체크
    await sheet.locator('[data-testid="strength-exercise-2026-12-28-4"]').click();
    await expect(page.locator('[data-testid="pose-video"]')).toHaveAttribute("src", "/strength/videos/wall-sit.mp4");
    await page.locator('[data-testid="pose-guide-close"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toHaveCount(0);

    // 완료 체크 → 새로고침 후에도 불러온 운동·완료 체크 유지 (localStorage: userId + 날짜)
    await sheet.locator('[data-testid="strength-exercise-check-2026-12-28-4"]').click();
    await expect(sheet.locator('[data-testid="strength-exercise-check-2026-12-28-4"]')).toHaveAttribute("aria-pressed", "true");
    const stored = await page.evaluate(() => window.localStorage.getItem("crewone:strength-imports:preview-member"));
    expect(JSON.parse(stored ?? "{}")).toEqual({ "2026-12-28": ["wall-sit", "lunge"] });

    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();
    await page.locator('[data-testid="plan-day-2026-12-28"]').click();
    await expect(sheet.locator('[data-testid="strength-routine-card-2026-12-28"]')).toContainText("완료 1/6");
    await expect(sheet.locator('[data-testid="strength-exercise-item-2026-12-28-4"]')).toContainText("월싯");
    await expect(sheet.locator('[data-testid="strength-exercise-check-2026-12-28-4"]')).toHaveAttribute("aria-pressed", "true");

    // 이미 담은 운동은 피커에서 다시 선택 불가 (중복 추가 방지)
    await page.locator('[data-testid="my-plan-sheet-import-btn"]').click();
    await expect(page.locator('[data-testid="strength-library-card-wall-sit"]')).toHaveAttribute("data-existing", "1");
    await expect(page.locator('[data-testid="strength-library-add-wall-sit"]')).toBeDisabled();
    await page.locator('[data-testid="strength-picker-close"]').click();
    await expect(page.locator('[data-testid="strength-picker-modal"]')).toHaveCount(0);

    // 제거 × — 불러온 운동만 빠지고 기본 루틴 4종은 그대로
    await sheet.locator('[data-testid="strength-exercise-remove-2026-12-28-5"]').click();
    await expect(sheet.locator('[data-testid="strength-exercise-item-2026-12-28-5"]')).toHaveCount(0);
    await expect(sheet.locator('[data-testid="strength-routine-card-2026-12-28"]')).toContainText("완료 1/5");
    await sheet.locator('[data-testid="strength-exercise-remove-2026-12-28-4"]').click();
    await expect(sheet.locator('[data-testid="strength-routine-card-2026-12-28"]')).toContainText("완료 0/4");
    await expect(sheet.locator('[data-testid="strength-exercise-remove-2026-12-28-4"]')).toHaveCount(0);
    const afterRemove = await page.evaluate(() => window.localStorage.getItem("crewone:strength-imports:preview-member"));
    expect(JSON.parse(afterRemove ?? "{}")).toEqual({});

    await expectNoHorizontalOverflow(page, "보강운동 불러오기");
    expectNoPageIssues(issues, "/my-plan/preview");
  });
});
