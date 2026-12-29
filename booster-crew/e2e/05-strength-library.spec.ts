import { expect, test, type Page } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — ⑤ 보강운동 영상 보관함(/strength · 관리자 전용) · 보강운동 불러오기(관리자)
 *
 *  · /strength
 *      - 비로그인 → /login?next=/strength 이동 (그리드 비노출)
 *      - 일반 회원(preview=member) → 그리드 없이 「관리자 전용 메뉴예요.」 + ← 내 플랜 / ← 홈
 *      - 관리자(preview=admin) → 50/50 카드 그리드 · 필터 칩 · 검색 · 모달 영상 재생 · 오늘 루틴 담기
 *  · /my-plan/preview (일반 회원)
 *      - 보관함 링크 · ＋ 보강운동 불러오기 버튼/피커 숨김
 *      - 본인 스케줄 루틴에 뜬 운동(수건 집기 포함)의 영상 모달은 정상 재생
 *  · /my-plan/preview?admin=1 (관리자)
 *      - 보관함 링크 · ＋ 보강운동 불러오기 피커 → 다중 선택 → 그 날 루틴에 추가 → 체크 → 새로고침 유지 → 제거 ×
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

test.describe("보강운동 영상 보관함(관리자 전용) · 불러오기 (390×844)", () => {
  test("비로그인 /strength — 그리드 대신 /login?next=/strength 로 이동", async ({ page }) => {
    const issues = trackPageIssues(page);
    await page.goto("/strength", { waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/login\?next=%2Fstrength|\/login\?next=\/strength/);
    await expect(page.locator("#login-form")).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-grid"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="strength-library-admin-only"]')).toHaveCount(0);
    await expectNoHorizontalOverflow(page, "/strength 비로그인");
    expectNoPageIssues(issues, "/login?next=/strength");
  });

  test("일반 회원 /strength?preview=member — 「관리자 전용 메뉴예요.」 안내만 · 그리드 비노출", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/strength?preview=member", { waitUntil: "networkidle" });
    expect(res?.status(), "HTTP 200").toBe(200);

    const notice = page.locator('[data-testid="strength-library-admin-only"]');
    await expect(notice).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-admin-only-title"]')).toHaveText("관리자 전용 메뉴예요.");
    // 영상 보관함 그리드·카드·검색·필터 모두 노출되지 않는다
    await expect(page.locator('[data-testid="strength-library-grid"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="strength-library-card-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="strength-library-search"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="strength-library-chips"]')).toHaveCount(0);

    // ← 내 플랜 / ← 홈 버튼
    const myPlanLink = page.locator('[data-testid="strength-library-admin-only-my-plan"]');
    const homeLink = page.locator('[data-testid="strength-library-admin-only-home"]');
    await expect(myPlanLink).toBeVisible();
    await expect(myPlanLink).toContainText("← 내 플랜");
    expect(await myPlanLink.getAttribute("href")).toBe("/my-plan");
    await expect(homeLink).toBeVisible();
    await expect(homeLink).toContainText("← 홈");
    expect(await homeLink.getAttribute("href")).toBe("/home");

    await expectNoHorizontalOverflow(page, "/strength 일반 회원");
    expectNoPageIssues(issues, "/strength?preview=member");
  });

  test("관리자 /strength?preview=admin — 50/50 그리드·필터 칩·검색·모달 영상 재생·오늘 루틴 담기", async ({ page }) => {
    const issues = trackPageIssues(page);

    const res = await page.goto("/strength?preview=admin", { waitUntil: "networkidle" });
    expect(res?.status(), "/strength HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="strength-library-view"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-title"]')).toContainText("보강운동 영상 50종");
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 50종 / 전체 50종");

    // 2열 그리드 — 카드 50개, 카드 폭이 2열(약 절반)인지 확인
    const grid = page.locator('[data-testid="strength-library-grid"]');
    const cards = grid.locator('[data-testid^="strength-library-card-"]');
    await expect(cards).toHaveCount(50);
    const firstBox = await page.locator('[data-testid="strength-library-card-step-down"]').boundingBox();
    const secondBox = await page.locator('[data-testid="strength-library-card-lunge"]').boundingBox();
    expect(firstBox && secondBox, "첫 두 카드 위치").toBeTruthy();
    expect(Math.abs((firstBox?.y ?? 0) - (secondBox?.y ?? 0)), "첫 줄 2열").toBeLessThan(4);
    expect(secondBox!.x, "두 번째 카드가 오른쪽 열").toBeGreaterThan(firstBox!.x + 100);
    // 하체 영상 카드 — 포스터 webp · 「▶ 영상」 배지 · 부위 태그 · 권장 세트/횟수
    const card = page.locator('[data-testid="strength-library-card-step-down"]');
    await expect(card.locator('[data-testid="strength-library-video-badge-step-down"]')).toHaveText("▶ 영상");
    await expect(card).toContainText("허벅지 · 엉덩이");
    await expect(card).toContainText("2세트 × 8회(좌우)");
    const poster = page.locator('[data-testid="strength-library-poster-step-down"]');
    await expect.poll(async () => poster.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 8000 }).toBeGreaterThan(0);
    expect(await poster.getAttribute("src")).toBe("/strength/videos/step-down.webp");
    const fit = await poster.evaluate((el) => getComputedStyle(el).objectFit);
    expect(fit, "썸네일 object-contain").toBe("contain");

    // 4차 배치로 복원된 카드 — 수건 집기(towel-toe-curl) · 무릎 들기(high-knees)가 50종 그리드에 있다
    const towelCard = page.locator('[data-testid="strength-library-card-towel-toe-curl"]');
    await towelCard.scrollIntoViewIfNeeded();
    await expect(towelCard).toBeVisible();
    await expect(towelCard.locator('[data-testid="strength-library-video-badge-towel-toe-curl"]')).toHaveText("▶ 영상");
    expect(await page.locator('[data-testid="strength-library-poster-towel-toe-curl"]').getAttribute("src")).toBe(
      "/strength/videos/towel-toe-curl.webp",
    );
    const highKneesCard = page.locator('[data-testid="strength-library-card-high-knees"]');
    await highKneesCard.scrollIntoViewIfNeeded();
    await expect(highKneesCard).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-poster-high-knees"]')).toHaveAttribute(
      "src",
      "/strength/videos/high-knees.webp",
    );

    // 5차 웨이트 17종 — 고블릿 스쿼트(goblet-squat) · 파머스 캐리(dumbbell-farmer-carry)가 50종 그리드에 있다
    const gobletCard = page.locator('[data-testid="strength-library-card-goblet-squat"]');
    await gobletCard.scrollIntoViewIfNeeded();
    await expect(gobletCard).toBeVisible();
    await expect(gobletCard.locator('[data-testid="strength-library-video-badge-goblet-squat"]')).toHaveText("▶ 영상");
    expect(await page.locator('[data-testid="strength-library-poster-goblet-squat"]').getAttribute("src")).toBe(
      "/strength/videos/goblet-squat.webp",
    );
    const farmerCard = page.locator('[data-testid="strength-library-card-dumbbell-farmer-carry"]');
    await farmerCard.scrollIntoViewIfNeeded();
    await expect(farmerCard).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-poster-dumbbell-farmer-carry"]')).toHaveAttribute(
      "src",
      "/strength/videos/dumbbell-farmer-carry.webp",
    );

    // 필터 칩 — 하체 22 · 발목/종아리 8 · 코어 9 · 워밍업 4 · 스트레칭/회복 7 (합 50)
    await page.locator('[data-testid="strength-library-chip-lower"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 22종 / 전체 50종");
    await expect(page.locator('[data-testid="strength-library-card-wall-sit"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-step-down"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-squat"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="strength-library-card-goblet-squat"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-kettlebell-swing"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-leg-press"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-chip-ankle"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 8종 / 전체 50종");
    await expect(page.locator('[data-testid="strength-library-card-calf-raise-bent"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-single-leg-calf-raise"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-towel-toe-curl"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-pogo-hop"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-standing-dumbbell-calf-raise"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-weighted-seated-calf-raise"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-squat"]')).toHaveCount(0);
    await page.locator('[data-testid="strength-library-chip-core"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 9종 / 전체 50종");
    await expect(page.locator('[data-testid="strength-library-card-side-plank"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-plank"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-shoulder-tap-plank"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-dead-bug"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-dumbbell-russian-twist"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-cable-pallof-press"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-dumbbell-farmer-carry"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-chip-warmup"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 4종 / 전체 50종");
    await expect(page.locator('[data-testid="strength-library-card-leg-swing"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-ankle-circle"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-high-knees"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-hip-circle"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-chip-stretch"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 7종 / 전체 50종");
    await expect(page.locator('[data-testid="strength-library-card-pigeon-stretch"]')).toBeVisible();

    // 검색 — 칩과 함께 적용 · 결과 없음 안내 · 검색어 지우기
    await page.locator('[data-testid="strength-library-chip-all"]').click();
    await page.locator('[data-testid="strength-library-search"]').fill("월싯");
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 1종 / 전체 50종");
    await expect(page.locator('[data-testid="strength-library-card-wall-sit"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-search"]').fill("플랭크");
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 3종 / 전체 50종");
    await expect(page.locator('[data-testid="strength-library-card-plank"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-side-plank"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-shoulder-tap-plank"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-search"]').fill("종아리");
    await expect(page.locator('[data-testid="strength-library-card-calf-raise-bent"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-wall-sit"]')).toHaveCount(0);
    // 웨이트 검색 키워드 — 웨이트 17 · 덤벨 · 바벨 2 · 케틀벨 · 머신
    await page.locator('[data-testid="strength-library-search"]').fill("웨이트");
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 17종 / 전체 50종");
    await expect(page.locator('[data-testid="strength-library-card-goblet-squat"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-squat"]')).toHaveCount(0);
    await page.locator('[data-testid="strength-library-search"]').fill("바벨");
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 2종 / 전체 50종");
    await expect(page.locator('[data-testid="strength-library-card-barbell-back-squat"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-barbell-hip-thrust"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-search"]').fill("머신");
    await expect(page.locator('[data-testid="strength-library-card-leg-press"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-seated-leg-curl"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-cable-pallof-press"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-search"]').fill("없는운동zzz");
    await expect(page.locator('[data-testid="strength-library-empty"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-search-clear"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 50종 / 전체 50종");
    // 검색어를 지우면 4차 배치 카드(수건 집기) 가 그리드에 그대로 남아 있다
    await expect(page.locator('[data-testid="strength-library-card-towel-toe-curl"]')).toHaveCount(1);

    // 카드 탭 → 자세 가이드 모달 (영상 5초 루프 + 따라 하는 법 + 체크포인트 + 자주 하는 실수)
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

    // 4차 배치 영상 — 코어(사이드 플랭크) 모달도 실사 영상 재생 후 오늘 루틴에 담기
    await page.locator('[data-testid="pose-guide-close"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toHaveCount(0);
    await page.locator('[data-testid="strength-library-search"]').fill("사이드 플랭크");
    await page.locator('[data-testid="strength-library-open-side-plank"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toBeVisible();
    const coreVideo = page.locator('[data-testid="pose-video"]');
    await expect(coreVideo).toHaveAttribute("src", "/strength/videos/side-plank.mp4");
    await expect(coreVideo).toHaveAttribute("poster", "/strength/videos/side-plank.webp");
    await expect.poll(async () => coreVideo.evaluate((el) => (el as HTMLVideoElement).readyState), { timeout: 10000 }).toBeGreaterThanOrEqual(2);
    await expect.poll(async () => coreVideo.evaluate((el) => (el as HTMLVideoElement).currentTime), { timeout: 6000 }).toBeGreaterThan(0);
    // 관리자 — 담기 버튼은 「+ 오늘 루틴에 담기」 로 동작한다
    const addBtn = page.locator('[data-testid="pose-add-routine-btn"]');
    await expect(addBtn).toContainText("+ 오늘 루틴에 담기");
    await addBtn.click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="strength-library-toast"]')).toContainText("사이드 플랭크");
    const stored = await page.evaluate(() => window.localStorage.getItem("crewone:strength-imports:preview-admin"));
    expect(Object.values(JSON.parse(stored ?? "{}")).flat()).toContain("side-plank");

    await expectNoHorizontalOverflow(page, "/strength");
    expectNoPageIssues(issues, "/strength");
  });

  test("일반 회원 /my-plan/preview — 보관함 링크·＋ 보강운동 불러오기 숨김 · 스케줄에 뜬 운동 영상 모달은 정상 재생", async ({
    page,
  }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    const res = await page.goto("/my-plan/preview", { waitUntil: "networkidle" });
    expect(res?.status(), "/my-plan/preview HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();

    // 영상 보관함 링크 · 오늘의 루틴 불러오기 버튼은 비관리자에게 노출되지 않는다
    await expect(page.locator('[data-testid="my-plan-video-library-link"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-video-library-wrap"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-today-import-btn"]')).toHaveCount(0);

    // 날짜 상세 시트 — ＋ 보강운동 불러오기 버튼도 숨김
    await page.locator('[data-testid="plan-day-2026-12-28"]').click();
    const sheet = page.locator('[data-testid="my-plan-day-sheet"]');
    await expect(sheet).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-sheet-import-btn"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-sheet-import"]')).toHaveCount(0);

    // 본인 스케줄 루틴에 뜬 운동 — 4차 배치로 영상이 붙은 수건 집기(index 1) 영상 모달이 정상 재생된다
    const towelThumb = sheet.locator('[data-testid="strength-exercise-thumb-2026-12-28-1"] img');
    await expect(towelThumb).toHaveAttribute("src", "/strength/videos/towel-toe-curl.webp");
    await expect(sheet.locator('[data-testid="strength-exercise-video-badge-2026-12-28-1"]')).toHaveText("▶ 영상");
    await sheet.locator('[data-testid="strength-exercise-2026-12-28-1"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toBeVisible();
    const video = page.locator('[data-testid="pose-video"]');
    await expect(video).toBeVisible();
    await expect(page.locator('[data-testid="pose-video-badge"]')).toContainText("실사 영상");
    await expect(video).toHaveAttribute("src", "/strength/videos/towel-toe-curl.mp4");
    await expect(video).toHaveAttribute("poster", "/strength/videos/towel-toe-curl.webp");
    await expect.poll(async () => video.evaluate((el) => (el as HTMLVideoElement).readyState), { timeout: 10000 }).toBeGreaterThanOrEqual(2);
    await expect.poll(async () => video.evaluate((el) => (el as HTMLVideoElement).currentTime), { timeout: 6000 }).toBeGreaterThan(0);
    await page.locator('[data-testid="pose-guide-close"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toHaveCount(0);

    // 스케줄에 뜬 다른 운동(양발 카프레이즈)도 그대로 영상 모달
    await sheet.locator('[data-testid="strength-exercise-2026-12-28-0"]').click();
    await expect(page.locator('[data-testid="pose-video"]')).toHaveAttribute("src", "/strength/videos/calf-raise-straight.mp4");
    await page.locator('[data-testid="pose-guide-close"]').click();
    await page.locator('[data-testid="my-plan-day-sheet-close"]').click();
    await expect(sheet).toHaveCount(0);

    await expectNoHorizontalOverflow(page, "/my-plan/preview 일반 회원");
    expectNoPageIssues(issues, "/my-plan/preview");
  });

  test("관리자 /my-plan/preview?admin=1 — 보관함 링크 · ＋ 보강운동 불러오기 피커 → 추가 → 체크 → 새로고침 유지 → 제거 ×", async ({
    page,
  }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    await page.goto("/my-plan/preview?admin=1", { waitUntil: "networkidle" });

    // 보관함 진입 버튼 — 상단 헤더 (관리자만)
    const libLink = page.locator('[data-testid="my-plan-video-library-link"]');
    await expect(libLink).toBeVisible();
    await expect(libLink).toContainText("🎬 보강운동 영상");
    await expect(libLink).toContainText("50종");
    expect(await libLink.getAttribute("href")).toBe("/strength");
    // 오늘의 루틴 불러오기 버튼 · 날짜 상세 시트 불러오기 버튼도 관리자에게 보인다
    await expect(page.locator('[data-testid="my-plan-today-import-btn"]')).toBeVisible();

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
    // 기본 추천 루틴에 이미 있는 운동은 「담김」 — 선택 불가 (4차 배치로 영상이 붙은 수건 집기도 포함)
    await expect(page.locator('[data-testid="strength-library-card-calf-raise-straight"]')).toHaveAttribute("data-existing", "1");
    await expect(page.locator('[data-testid="strength-library-add-calf-raise-straight"]')).toBeDisabled();
    await expect(page.locator('[data-testid="strength-library-card-towel-toe-curl"]')).toHaveAttribute("data-existing", "1");
    await expect(page.locator('[data-testid="strength-library-add-towel-toe-curl"]')).toBeDisabled();
    await expect(page.locator('[data-testid="strength-library-card-dead-bug"]')).toHaveAttribute("data-existing", "1");
    await expect(page.locator('[data-testid="strength-library-card-hip-circle"]')).toHaveAttribute("data-existing", "1");
    // 피커도 50/50 전량 — 5차 웨이트 배치 카드가 들어 있다
    await expect(picker.locator('[data-testid^="strength-library-card-"]')).toHaveCount(50);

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

    await page.goto("/my-plan/preview?admin=1", { waitUntil: "networkidle" });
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

    await expectNoHorizontalOverflow(page, "보강운동 불러오기 (관리자)");
    expectNoPageIssues(issues, "/my-plan/preview?admin=1");
  });
});
