import { expect, test, type Page } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — ⑤ 보강운동 영상 보관함(/strength · 관리자 전용) · 보강운동 불러오기(관리자)
 *
 *  · /strength
 *      - 비로그인 → /login?next=/strength 이동 (그리드 비노출)
 *      - 일반 회원(preview=member) → 그리드 없이 「관리자 전용 메뉴예요.」 + ← 내 플랜 / ← 홈
 *      - 관리자(preview=admin) → 100/100 카드 그리드 · 필터 칩 · 검색 · 모달 영상 재생 · 오늘 루틴 담기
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

  test("관리자 /strength?preview=admin — 100/100 그리드·필터 칩·검색·모달 영상 재생·오늘 루틴 담기", async ({ page }) => {
    const issues = trackPageIssues(page);

    const res = await page.goto("/strength?preview=admin", { waitUntil: "networkidle" });
    expect(res?.status(), "/strength HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="strength-library-view"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-title"]')).toContainText("보강운동 영상 100종");
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 100종 / 전체 100종");

    // 2열 그리드 — 카드 100개, 카드 폭이 2열(약 절반)인지 확인
    const grid = page.locator('[data-testid="strength-library-grid"]');
    const cards = grid.locator('[data-testid^="strength-library-card-"]');
    await expect(cards).toHaveCount(100);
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

    // 4차 배치로 복원된 카드 — 수건 집기(towel-toe-curl) · 무릎 들기(high-knees)가 100종 그리드에 있다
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

    // 5차 웨이트 16종 + 6차 맨몸·코어 8종 — 고블릿 스쿼트 · 파머스 캐리 · 의자 스쿼트가 100종 그리드에 있다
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

    // 필터 칩 — 하체 37 · 발목/종아리 16 · 코어 21 · 워밍업 12 · 스트레칭/회복 14 (합 100)
    await page.locator('[data-testid="strength-library-chip-lower"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 37종 / 전체 100종");
    await expect(page.locator('[data-testid="strength-library-card-wall-sit"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-step-down"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-squat"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="strength-library-card-goblet-squat"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-kettlebell-swing"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-leg-press"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-chip-ankle"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 16종 / 전체 100종");
    await expect(page.locator('[data-testid="strength-library-card-calf-raise-bent"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-single-leg-calf-raise"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-towel-toe-curl"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-pogo-hop"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-weighted-seated-calf-raise"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-squat"]')).toHaveCount(0);
    await page.locator('[data-testid="strength-library-chip-core"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 21종 / 전체 100종");
    await expect(page.locator('[data-testid="strength-library-card-side-plank"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-plank"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-shoulder-tap-plank"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-dead-bug"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-dumbbell-russian-twist"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-cable-pallof-press"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-dumbbell-farmer-carry"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-chip-warmup"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 12종 / 전체 100종");
    await expect(page.locator('[data-testid="strength-library-card-leg-swing"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-ankle-circle"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-high-knees"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-hip-circle"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-chip-stretch"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 14종 / 전체 100종");
    await expect(page.locator('[data-testid="strength-library-card-pigeon-stretch"]')).toBeVisible();

    // 검색 — 칩과 함께 적용 · 결과 없음 안내 · 검색어 지우기
    await page.locator('[data-testid="strength-library-chip-all"]').click();
    await page.locator('[data-testid="strength-library-search"]').fill("월싯");
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 1종 / 전체 100종");
    await expect(page.locator('[data-testid="strength-library-card-wall-sit"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-search"]').fill("플랭크");
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 6종 / 전체 100종");
    await expect(page.locator('[data-testid="strength-library-card-plank"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-side-plank"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-shoulder-tap-plank"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-copenhagen-plank"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-search"]').fill("종아리");
    await expect(page.locator('[data-testid="strength-library-card-calf-raise-bent"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-wall-sit"]')).toHaveCount(0);
    // 웨이트 검색 키워드 — 웨이트 20(5차 16 + 6차 케틀벨 데드리프트 + 8차 2 + 9차 덤벨 불가리안 1) · 덤벨 · 바벨 2 · 케틀벨 · 머신
    await page.locator('[data-testid="strength-library-search"]').fill("웨이트");
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 20종 / 전체 100종");
    await expect(page.locator('[data-testid="strength-library-card-goblet-squat"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-squat"]')).toHaveCount(0);
    await page.locator('[data-testid="strength-library-search"]').fill("바벨");
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 2종 / 전체 100종");
    await expect(page.locator('[data-testid="strength-library-card-barbell-back-squat"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-barbell-hip-thrust"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-search"]').fill("머신");
    await expect(page.locator('[data-testid="strength-library-card-leg-press"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-seated-leg-curl"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-card-cable-pallof-press"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-search"]').fill("없는운동zzz");
    await expect(page.locator('[data-testid="strength-library-empty"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-search-clear"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 100종 / 전체 100종");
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

    // 자세 가이드 카드 넘김 — 영상 보관함은 현재 목록(전체 100종) 순서로 페이지를 넘긴다 (월싯 = 7번째)
    const curveModal = page.locator('[data-testid="pose-guide-modal"]');
    const curveBox = await curveModal.boundingBox();
    await expect(page.locator('[data-testid="pose-pager-label"]')).toHaveText("7 / 100");
    await expect(page.locator('[data-testid="pose-prev-btn"]')).toBeEnabled();
    await expect(page.locator('[data-testid="pose-next-btn"]')).toBeEnabled();
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(page.locator('[data-testid="pose-pager-label"]')).toHaveText("8 / 100");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("스쿼트");
    await expect(page.locator('[data-testid="pose-video"]')).toHaveAttribute("src", "/strength/videos/squat.mp4");
    // 다른 운동으로 넘겨도 카드 외곽 너비·높이는 그대로
    const curveBoxNext = await curveModal.boundingBox();
    expect(Math.abs(curveBoxNext!.width - curveBox!.width), "넘김 후 카드 너비 동일").toBeLessThan(0.5);
    expect(Math.abs(curveBoxNext!.height - curveBox!.height), "넘김 후 카드 높이 동일").toBeLessThan(0.5);
    await page.locator('[data-testid="pose-prev-btn"]').click();
    await expect(page.locator('[data-testid="pose-pager-label"]')).toHaveText("7 / 100");
    await expect(page.locator('[data-testid="pose-video"]')).toHaveAttribute("src", "/strength/videos/wall-sit.mp4");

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

  test("일반 회원 /my-plan/preview — 보관함 링크 숨김 · ＋ 보강운동 불러오기 잠금(disabled·관리자 권한 필요) · 스케줄에 뜬 운동 영상 모달은 정상 재생", async ({
    page,
  }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    const res = await page.goto("/my-plan/preview", { waitUntil: "networkidle" });
    expect(res?.status(), "/my-plan/preview HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();

    // 영상 보관함 링크는 비관리자에게 노출되지 않는다
    await expect(page.locator('[data-testid="my-plan-video-library-link"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-video-library-wrap"]')).toHaveCount(0);

    // 오늘의 루틴 불러오기 버튼 — 숨기지 않고 잠금(disabled) 상태로 보여 주며 관리자 권한 안내를 띄운다
    const todayImportBtn = page.locator('[data-testid="my-plan-today-import-btn"]');
    await expect(todayImportBtn).toBeVisible();
    await expect(todayImportBtn).toBeDisabled();
    await expect(todayImportBtn).toHaveAttribute("data-locked", "1");
    await expect(page.locator('[data-testid="my-plan-today-import-lock"]')).toHaveText("🔒 관리자 권한 필요 (준비 중)");
    // 비활성 버튼 — 강제로 눌러도 피커가 열리지 않는다
    await todayImportBtn.click({ force: true });
    await expect(page.locator('[data-testid="strength-picker-modal"]')).toHaveCount(0);

    // 날짜 상세 시트 — ＋ 보강운동 불러오기 버튼도 잠금 · 안내 문구는 관리자 권한 안내로 교체
    await page.locator('[data-testid="plan-day-2026-12-28"]').click();
    const sheet = page.locator('[data-testid="my-plan-day-sheet"]');
    await expect(sheet).toBeVisible();
    const sheetImportBtn = page.locator('[data-testid="my-plan-sheet-import-btn"]');
    await expect(sheetImportBtn).toBeVisible();
    await expect(sheetImportBtn).toBeDisabled();
    await expect(sheetImportBtn).toHaveAttribute("data-locked", "1");
    await expect(page.locator('[data-testid="my-plan-sheet-import-note"]')).toHaveText("🔒 관리자 권한 필요 (준비 중)");
    await expect(sheet.locator('[data-testid="my-plan-sheet-import"]')).not.toContainText("영상 보관함에서");
    await sheetImportBtn.click({ force: true });
    await expect(page.locator('[data-testid="strength-picker-modal"]')).toHaveCount(0);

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
    // 일반 회원에게는 관리자 「✏️ 글 수정」 버튼이 절대 보이지 않는다
    await expect(page.locator('[data-testid="pose-guide-edit-btn"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="pose-guide-edit-card"]')).toHaveCount(0);
    await expect.poll(async () => video.evaluate((el) => (el as HTMLVideoElement).readyState), { timeout: 10000 }).toBeGreaterThanOrEqual(2);
    await expect.poll(async () => video.evaluate((el) => (el as HTMLVideoElement).currentTime), { timeout: 6000 }).toBeGreaterThan(0);
    await page.locator('[data-testid="pose-guide-close"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toHaveCount(0);

    // 스케줄에 뜬 다른 운동(한 발 카프레이즈 · 공개 85종 조합)도 그대로 영상 모달 — 비공개 양발 카프레이즈는 뜨지 않는다
    await sheet.locator('[data-testid="strength-exercise-2026-12-28-0"]').click();
    await expect(page.locator('[data-testid="pose-video"]')).toHaveAttribute("src", "/strength/videos/single-leg-calf-raise.mp4");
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
    await expect(libLink).toContainText("100종");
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
    // 기본 추천 루틴(공개 85종 조합)에 이미 있는 운동은 「담김」 — 선택 불가 (한 발 카프레이즈 · 수건 집기 포함)
    await expect(page.locator('[data-testid="strength-library-card-single-leg-calf-raise"]')).toHaveAttribute("data-existing", "1");
    await expect(page.locator('[data-testid="strength-library-add-single-leg-calf-raise"]')).toBeDisabled();
    // 관리자 피커는 100종 전부 — 비공개 15종에는 「비공개」 배지가 붙는다 (양발 카프레이즈는 담김 아님)
    await expect(page.locator('[data-testid="strength-library-card-calf-raise-straight"]')).toHaveAttribute("data-existing", "0");
    await expect(page.locator('[data-testid="strength-library-hidden-badge-calf-raise-straight"]')).toHaveText("비공개");
    await expect(page.locator('[data-testid="strength-library-hidden-badge-step-down"]')).toHaveText("비공개");
    await expect(page.locator('[data-testid="strength-library-card-towel-toe-curl"]')).toHaveAttribute("data-existing", "1");
    await expect(page.locator('[data-testid="strength-library-add-towel-toe-curl"]')).toBeDisabled();
    await expect(page.locator('[data-testid="strength-library-card-dead-bug"]')).toHaveAttribute("data-existing", "1");
    await expect(page.locator('[data-testid="strength-library-card-hip-circle"]')).toHaveAttribute("data-existing", "1");
    // 피커도 100/100 전량 — 5차 웨이트 배치 카드가 들어 있다
    await expect(picker.locator('[data-testid^="strength-library-card-"]')).toHaveCount(100);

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
    // 관리자에게는 자세 가이드 모달에 「✏️ 글 수정」 버튼이 보인다
    await expect(page.locator('[data-testid="pose-guide-edit-btn"]')).toBeVisible();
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

  test("자세 가이드 카드 넘김 — 루틴 카드 ‹/› 버튼·키보드 ←/→·좌우 스와이프·카드 크기 고정·완료 체크 연동·스크롤 초기화", async ({
    page,
  }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    await page.goto("/my-plan/preview", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();
    await page.locator('[data-testid="strength-routine-toggle-2026-12-28"]').click();
    await page.locator('[data-testid="strength-exercise-2026-12-28-0"]').click();

    const modal = page.locator('[data-testid="pose-guide-modal"]');
    await expect(modal).toBeVisible();
    const pager = page.locator('[data-testid="pose-pager-label"]');
    const name = page.locator('[data-testid="pose-guide-name"]');
    const body = page.locator('[data-testid="pose-guide-body"]');
    const footer = page.locator('[data-testid="pose-guide-footer"]');
    const prevBtn = page.locator('[data-testid="pose-prev-btn"]');
    const nextBtn = page.locator('[data-testid="pose-next-btn"]');
    const doneBtn = page.locator('[data-testid="pose-done-btn"]');

    // 12/28 루틴 4종(공개 85종 조합) — 첫 카드는 한 발 카프레이즈, 이전 비활성 · 다음 활성 · 1 / 4
    await expect(name).toContainText("한 발 카프레이즈");
    await expect(pager).toHaveText("1 / 4");
    await expect(prevBtn).toBeDisabled();
    await expect(nextBtn).toBeEnabled();
    // 카드 외곽은 내용과 상관없이 고정: 390px 화면에서 폭 390 · 높이 86dvh(844 × 0.86 = 725.8px)
    const box1 = await modal.boundingBox();
    expect(box1, "자세 가이드 카드 박스").toBeTruthy();
    expect(Math.round(box1!.width), "카드 폭").toBe(390);
    expect(Math.abs(box1!.height - 844 * 0.86), "카드 높이 86dvh 고정").toBeLessThan(1.5);
    const footerBox1 = await footer.boundingBox();
    const nextBox1 = await nextBtn.boundingBox();

    // 다음 › → 수건 집기 — 내용이 달라도 카드 너비·높이·하단 넘기기 버튼/바 위치가 그대로
    await nextBtn.click();
    await expect(pager).toHaveText("2 / 4");
    await expect(name).toContainText("수건 집기");
    await expect(page.locator('[data-testid="pose-video"]')).toHaveAttribute("src", "/strength/videos/towel-toe-curl.mp4");
    await expect(prevBtn).toBeEnabled();
    const box2 = await modal.boundingBox();
    expect(Math.abs(box2!.width - box1!.width), "넘김 후 카드 너비 동일").toBeLessThan(0.5);
    expect(Math.abs(box2!.height - box1!.height), "넘김 후 카드 높이 동일").toBeLessThan(0.5);
    const footerBox2 = await footer.boundingBox();
    const nextBox2 = await nextBtn.boundingBox();
    expect(Math.abs(footerBox2!.y - footerBox1!.y), "하단 바 위치 고정").toBeLessThan(0.5);
    expect(Math.abs(nextBox2!.y - nextBox1!.y), "다음 버튼 위치 고정").toBeLessThan(0.5);

    // 내용이 넘치는 카드에서 스크롤을 내린 뒤 다음으로 넘기면 스크롤이 맨 위로 초기화된다
    await body.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    expect(await body.evaluate((el) => el.scrollTop), "카드 안 스크롤 가능").toBeGreaterThan(0);
    await nextBtn.click();
    await expect(pager).toHaveText("3 / 4");
    await expect(name).toContainText("데드버그");
    expect(await body.evaluate((el) => el.scrollTop), "넘긴 카드 스크롤 맨 위").toBe(0);

    // 완료 체크는 지금 보고 있는 운동(데드버그, index 2) 기준으로만 켜진다
    await expect(doneBtn).toContainText("이 운동 완료 체크");
    await expect(doneBtn).toHaveAttribute("aria-pressed", "false");
    await doneBtn.click();
    await expect(doneBtn).toHaveAttribute("aria-pressed", "true");
    await expect(doneBtn).toContainText("완료 ✓");
    await expect(page.locator('[data-testid="strength-exercise-check-2026-12-28-2"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="strength-exercise-check-2026-12-28-0"]')).toHaveAttribute("aria-pressed", "false");

    // 마지막 카드(4 / 4 힙 써클) — 다음 비활성 · 완료 상태는 그 카드 기준으로 다시 계산
    await nextBtn.click();
    await expect(pager).toHaveText("4 / 4");
    await expect(name).toContainText("힙 써클");
    await expect(nextBtn).toBeDisabled();
    await expect(doneBtn).toHaveAttribute("aria-pressed", "false");
    await expect(doneBtn).toContainText("이 운동 완료 체크");
    const box4 = await modal.boundingBox();
    expect(Math.abs(box4!.width - box1!.width), "마지막 카드도 너비 동일").toBeLessThan(0.5);
    expect(Math.abs(box4!.height - box1!.height), "마지막 카드도 높이 동일").toBeLessThan(0.5);

    // 데스크톱 키보드 ←/→ 카드 넘김 · 마지막/처음에서는 그대로
    await page.keyboard.press("ArrowLeft");
    await expect(pager).toHaveText("3 / 4");
    await expect(doneBtn).toContainText("완료 ✓");
    await page.keyboard.press("ArrowRight");
    await expect(pager).toHaveText("4 / 4");
    await page.keyboard.press("ArrowRight");
    await expect(pager).toHaveText("4 / 4");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(pager).toHaveText("2 / 4");
    await page.keyboard.press("ArrowLeft");
    await expect(pager).toHaveText("1 / 4");
    await page.keyboard.press("ArrowLeft");
    await expect(pager).toHaveText("1 / 4");
    await nextBtn.click();
    await expect(pager).toHaveText("2 / 4");

    // 모바일 좌/우 스와이프(터치) — 왼쪽으로 밀면 다음 운동, 오른쪽으로 밀면 이전 운동
    await swipeTouch(page, 320, 500, 120, 500);
    await expect(pager).toHaveText("3 / 4");
    await expect(name).toContainText("데드버그");
    await swipeTouch(page, 120, 500, 320, 500);
    await expect(pager).toHaveText("2 / 4");
    await expect(name).toContainText("수건 집기");
    // 세로로 미는 스와이프(스크롤 의도)는 페이지를 넘기지 않는다
    await swipeTouch(page, 195, 350, 215, 560);
    await expect(pager).toHaveText("2 / 4");
    // 첫 카드에서 오른쪽 스와이프 → 그대로 1 / 4 (이전 카드 없음)
    await page.keyboard.press("ArrowLeft");
    await expect(pager).toHaveText("1 / 4");
    await swipeTouch(page, 120, 500, 320, 500);
    await expect(pager).toHaveText("1 / 4");

    await expectNoHorizontalOverflow(page, "자세 가이드 카드 넘김 (루틴)");
    await page.locator('[data-testid="pose-guide-close"]').click();
    await expect(modal).toHaveCount(0);
    expectNoPageIssues(issues, "/my-plan/preview");
  });

  test("자세 가이드 카드 넘김 — 영상 보관함 필터 결과 기준 페이지 · 담기 상태 연동", async ({ page }) => {
    const issues = trackPageIssues(page);
    await page.goto("/strength?preview=admin", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="strength-library-view"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-chip-ankle"]').click();
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 16종 / 전체 100종");

    // 발목/종아리 16종 중 5번째 수건 집기 → 5 / 16
    await page.locator('[data-testid="strength-library-open-towel-toe-curl"]').click();
    const modal = page.locator('[data-testid="pose-guide-modal"]');
    await expect(modal).toBeVisible();
    const pager = page.locator('[data-testid="pose-pager-label"]');
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("수건 집기");
    await expect(pager).toHaveText("5 / 16");
    const boxTowel = await modal.boundingBox();
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("6 / 16");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("포고 점프");
    const boxPogo = await modal.boundingBox();
    expect(Math.abs(boxPogo!.width - boxTowel!.width), "필터 목록 넘김 후 카드 너비 동일").toBeLessThan(0.5);
    expect(Math.abs(boxPogo!.height - boxTowel!.height), "필터 목록 넘김 후 카드 높이 동일").toBeLessThan(0.5);
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("7 / 16");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("중량 시티드 카프레이즈");
    // 7차 배치 발목 3종 — 정강이 앞 들기 · 천천히 내려가는 카프레이즈 · 한 발 서서 균형 잡기
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("8 / 16");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("정강이 앞 들기");
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("9 / 16");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("천천히 내려가는 카프레이즈");
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("10 / 16");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("한 발 서서 균형 잡기");
    await expect(page.locator('[data-testid="pose-next-btn"]')).toBeEnabled();
    await expect(page.locator('[data-testid="pose-prev-btn"]')).toBeEnabled();
    // 8차 배치 발목 2종 — 뒤꿈치로 걷기 · 발끝으로 걷기
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("11 / 16");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("뒤꿈치로 걷기");
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("12 / 16");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("발끝으로 걷기");
    await expect(page.locator('[data-testid="pose-next-btn"]')).toBeEnabled();
    await expect(page.locator('[data-testid="pose-prev-btn"]')).toBeEnabled();
    // 9차 배치 발목 4종 — 무릎 벽으로 · 발 아치 만들기 · 밴드로 발목 바깥으로 돌리기 · 엄지발가락만 들기
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("13 / 16");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("무릎 벽으로");
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("14 / 16");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("발 아치 만들기");
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("15 / 16");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("밴드로 발목 바깥으로 돌리기");
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("16 / 16");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("엄지발가락만 들기");
    await expect(page.locator('[data-testid="pose-next-btn"]')).toBeDisabled();
    await expect(page.locator('[data-testid="pose-prev-btn"]')).toBeEnabled();
    // ‹ 이전으로 발끝으로 걷기(12 / 16)로 돌아와 오늘 루틴에 담는다
    for (let step = 0; step < 4; step += 1) await page.locator('[data-testid="pose-prev-btn"]').click();
    await expect(pager).toHaveText("12 / 16");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("발끝으로 걷기");

    // 담기 전 — 「+ 오늘 루틴에 담기」 · 담으면 토스트와 함께 목록 카드에 「담김」 이 표시된다
    const addBtn = page.locator('[data-testid="pose-add-routine-btn"]');
    await expect(addBtn).toContainText("+ 오늘 루틴에 담기");
    await addBtn.click();
    await expect(modal).toHaveCount(0);
    await expect(page.locator('[data-testid="strength-library-toast"]')).toContainText("발끝 걷기");
    await expect(page.locator('[data-testid="strength-library-card-toe-walk"]')).toHaveAttribute("data-existing", "1");

    await expectNoHorizontalOverflow(page, "자세 가이드 카드 넘김 (보관함)");
    expectNoPageIssues(issues, "/strength");
  });

  test("자세 가이드 카드 넘김 — 불러오기 피커의 담기(addedToRoutine) 상태가 현재 운동 기준으로 연동", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    await page.goto("/my-plan/preview?admin=1", { waitUntil: "networkidle" });
    await page.locator('[data-testid="plan-day-2026-12-28"]').click();
    await page.locator('[data-testid="my-plan-sheet-import-btn"]').click();
    await expect(page.locator('[data-testid="strength-picker-modal"]')).toBeVisible();

    // 검색 「플랭크」 → 6종(사이드 플랭크 · 플랭크 · 플랭크 어깨 터치 · 사이드 플랭크 힙 딥 · 플랭크 업다운 · 코펜하겐 플랭크). 카드 넘김은 이 6종 안에서만.
    await page.locator('[data-testid="strength-picker-search"]').fill("플랭크");
    await expect(page.locator('[data-testid="strength-picker-status"]')).toBeVisible();
    await page.locator('[data-testid="strength-library-open-side-plank"]').click();
    const modal = page.locator('[data-testid="pose-guide-modal"]');
    await expect(modal).toBeVisible();
    const pager = page.locator('[data-testid="pose-pager-label"]');
    const addBtn = page.locator('[data-testid="pose-add-routine-btn"]');
    await expect(pager).toHaveText("1 / 6");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("사이드 플랭크");
    await expect(addBtn).toContainText("+ 이 날 루틴에 담기");
    const box1 = await modal.boundingBox();

    // 다음 › → 플랭크 — 「+ 이 날 루틴에 담기」로 지금 보고 있는 운동만 선택된다
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("2 / 6");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("플랭크 (팔꿈치로 바닥 버티기)");
    await expect(addBtn).toContainText("+ 이 날 루틴에 담기");
    await addBtn.click();
    await expect(addBtn).toHaveAttribute("aria-pressed", "true");
    await expect(addBtn).toContainText("루틴에 담김 ✓");
    await expect(page.locator('[data-testid="strength-picker-status"]')).toHaveText("1개 선택됨");
    const box2 = await modal.boundingBox();
    expect(Math.abs(box2!.width - box1!.width), "피커 카드 너비 동일").toBeLessThan(0.5);
    expect(Math.abs(box2!.height - box1!.height), "피커 카드 높이 동일").toBeLessThan(0.5);

    // 다음 › → 플랭크 어깨 터치 — 아직 안 담긴 운동이라 버튼은 다시 「+ 이 날 루틴에 담기」
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("3 / 6");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("플랭크 어깨 터치");
    await expect(page.locator('[data-testid="pose-next-btn"]')).toBeEnabled();
    await expect(addBtn).toHaveAttribute("aria-pressed", "false");
    await expect(addBtn).toContainText("+ 이 날 루틴에 담기");

    // 8차 배치 플랭크 2종 — 사이드 플랭크 힙 딥 · 플랭크 업다운
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("4 / 6");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("사이드 플랭크 힙 딥");
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("5 / 6");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("플랭크 업다운");
    // 9차 배치 코펜하겐 플랭크가 마지막
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(pager).toHaveText("6 / 6");
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("코펜하겐 플랭크");
    await expect(page.locator('[data-testid="pose-next-btn"]')).toBeDisabled();

    // ‹ 이전 → 플랭크 — 담김 상태가 그 운동 기준으로 다시 표시된다
    await page.locator('[data-testid="pose-prev-btn"]').click();
    await page.locator('[data-testid="pose-prev-btn"]').click();
    await page.locator('[data-testid="pose-prev-btn"]').click();
    await page.locator('[data-testid="pose-prev-btn"]').click();
    await expect(pager).toHaveText("2 / 6");
    await expect(addBtn).toHaveAttribute("aria-pressed", "true");
    await expect(addBtn).toContainText("루틴에 담김 ✓");

    // 가이드만 닫고 피커로 복귀 — 선택 1개 유지
    await page.locator('[data-testid="pose-guide-close"]').click();
    await expect(modal).toHaveCount(0);
    await expect(page.locator('[data-testid="strength-picker-modal"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-picker-status"]')).toHaveText("1개 선택됨");
    await page.locator('[data-testid="strength-picker-close"]').click();
    await expect(page.locator('[data-testid="strength-picker-modal"]')).toHaveCount(0);

    await expectNoHorizontalOverflow(page, "자세 가이드 카드 넘김 (피커)");
    expectNoPageIssues(issues, "/my-plan/preview?admin=1");
  });

  test("관리자 자세 가이드 글 수정 — ✏️ 글 수정 → 편집 → 저장 즉시 모달·목록 반영 → 기본값으로 되돌리기 (E2E는 PATCH/DELETE 가로채기)", async ({
    page,
  }) => {
    const issues = trackPageIssues(page);
    // E2E 환경은 더미 Supabase(실DB 없음) — 저장(PATCH)·되돌리기(DELETE) 응답만 가짜 성공으로 가로채 UI 흐름을 검증한다
    const patchBodies: Array<{ exerciseId?: string; override?: Record<string, unknown> }> = [];
    let deleteCount = 0;
    await page.route("**/api/strength/guides*", async (route) => {
      const req = route.request();
      if (req.method() === "PATCH") {
        const body = JSON.parse(req.postData() ?? "{}") as { exerciseId?: string; override?: Record<string, unknown> };
        patchBodies.push(body);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, exerciseId: body.exerciseId, override: body.override }),
        });
        return;
      }
      if (req.method() === "DELETE") {
        deleteCount += 1;
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, exerciseId: "recovery-breathing" }) });
        return;
      }
      await route.continue();
    });

    await page.goto("/strength?preview=admin", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="strength-library-view"]')).toBeVisible();
    // 복식호흡 연습(교정 문구) — 검색 1건 → 모달
    await page.locator('[data-testid="strength-library-search"]').fill("복식호흡");
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 1종 / 전체 100종");
    const card = page.locator('[data-testid="strength-library-card-recovery-breathing"]');
    await expect(card).toContainText("복식호흡 연습");
    await page.locator('[data-testid="strength-library-open-recovery-breathing"]').click();
    const modal = page.locator('[data-testid="pose-guide-modal"]');
    await expect(modal).toBeVisible();
    await expect(page.locator('[data-testid="pose-guide-name"]')).toHaveText("복식호흡 연습 (엎드려 배로 숨쉬기)");
    await expect(modal).toContainText("전신 · 호흡");
    await expect(modal).toContainText("복부 · 횡격막 (지면 밀어내기 · 복식호흡 힘)");
    await expect(modal).toContainText("복부 호흡근(횡격막)의 힘이 커져서");
    await expect(modal).not.toContainText("회복 호흡");

    // 관리자 — ✏️ 글 수정 버튼 → 편집 시트
    await expect(page.locator('[data-testid="pose-guide-edit-btn"]')).toBeVisible();
    await page.locator('[data-testid="pose-guide-edit-btn"]').click();
    const editCard = page.locator('[data-testid="pose-guide-edit-card"]');
    await expect(editCard).toBeVisible();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toHaveCount(0);
    // 저장된 수정값이 없으므로 기본값으로 되돌리기는 비활성 · 폼은 현재 문구로 채워진다
    await expect(page.locator('[data-testid="guide-edit-reset"]')).toBeDisabled();
    await expect(page.locator('[data-testid="guide-edit-name"]')).toHaveValue("복식호흡 연습 (엎드려 배로 숨쉬기)");
    await expect(page.locator('[data-testid="guide-edit-short-name"]')).toHaveValue("복식호흡 연습");
    await expect(page.locator('[data-testid="guide-edit-body-part"]')).toHaveValue("전신 · 호흡");
    await expect(page.locator('[data-testid="guide-edit-sets"]')).toHaveValue("2");
    await expect(page.locator('[data-testid="guide-edit-reps"]')).toHaveValue("5회 호흡");
    await expect(page.locator('[data-testid="guide-edit-rest"]')).toHaveValue("20");
    await expect(page.locator('[data-testid="guide-edit-equipment"]')).toHaveValue("맨몸 (매트)");
    await expect(page.locator('[data-testid="guide-edit-muscle"]')).toHaveValue("복부 · 횡격막 (지면 밀어내기 · 복식호흡 힘)");
    await expect(page.locator('[data-testid="guide-edit-step-0"]')).toHaveValue(
      "매트에 엎드려(배를 바닥에 대고) 이마를 손등 위에 올려요. 두 팔은 편하게 굽혀 팔꿈치를 옆으로 둬요.",
    );
    await expect(page.locator('[data-testid="guide-edit-step-1"]')).toBeVisible();
    await expect(page.locator('[data-testid="guide-edit-step-2"]')).toBeVisible();
    await expectNoHorizontalOverflow(page, "자세 가이드 글 수정 시트");

    // 빈 제목은 저장되지 않고 안내가 뜨고, 취소하면 아무것도 저장되지 않는다
    await page.locator('[data-testid="guide-edit-name"]').fill("  ");
    await page.locator('[data-testid="guide-edit-save"]').click();
    await expect(page.locator('[data-testid="guide-edit-error"]')).toContainText("제목을(를) 비워 둘 수 없어요");
    expect(patchBodies.length).toBe(0);
    await page.locator('[data-testid="guide-edit-cancel"]').click();
    await expect(editCard).toHaveCount(0);
    await expect(page.locator('[data-testid="pose-guide-name"]')).toHaveText("복식호흡 연습 (엎드려 배로 숨쉬기)");
    expect(patchBodies.length).toBe(0);

    // 다시 열어 제목 · 짧은 이름 · 체크포인트 · 단계(추가·삭제) 수정 → 저장
    await page.locator('[data-testid="pose-guide-edit-btn"]').click();
    await page.locator('[data-testid="guide-edit-name"]').fill("복식호흡 연습 (E2E 수정)");
    await page.locator('[data-testid="guide-edit-short-name"]').fill("복식호흡 E2E");
    await page.locator('[data-testid="guide-edit-checkpoint"]').fill("E2E 체크포인트 문구");
    // 단계 추가 → 새 단계 입력 → 첫 단계 삭제
    await page.locator('[data-testid="guide-edit-step-add"]').click();
    await expect(page.locator('[data-testid="guide-edit-step-3"]')).toBeVisible();
    await page.locator('[data-testid="guide-edit-step-3"]').fill("E2E 새 단계");
    await page.locator('[data-testid="guide-edit-step-remove-0"]').click();
    await expect(page.locator('[data-testid="guide-edit-step-3"]')).toHaveCount(0);
    await page.locator('[data-testid="guide-edit-save"]').click();

    // 저장 즉시 모달 문구가 바뀐다 (PATCH 본문은 바뀐 필드만)
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toBeVisible();
    await expect(page.locator('[data-testid="pose-guide-name"]')).toHaveText("복식호흡 연습 (E2E 수정)");
    const body = page.locator('[data-testid="pose-guide-body"]');
    await expect(body).toContainText("E2E 체크포인트 문구");
    await expect(body).toContainText("E2E 새 단계");
    await expect(body).not.toContainText("이마를 손등 위에 올려요. 두 팔은"); // 삭제한 1단계는 사라진다
    await expect(page.locator('[data-testid="pose-guide-saved-toast"]')).toContainText("저장");
    expect(patchBodies.length).toBe(1);
    expect(patchBodies[0].exerciseId).toBe("recovery-breathing");
    const savedOverride = patchBodies[0].override ?? {};
    expect(savedOverride.name).toBe("복식호흡 연습 (E2E 수정)");
    expect(savedOverride.shortName).toBe("복식호흡 E2E");
    expect(savedOverride.checkpoint).toBe("E2E 체크포인트 문구");
    expect(Array.isArray(savedOverride.howTo)).toBe(true);
    expect((savedOverride.howTo as string[]).length).toBe(3);
    expect((savedOverride.howTo as string[])[2]).toBe("E2E 새 단계");
    // 건드리지 않은 필드는 담지 않는다 (기본값 유지)
    expect("bodyPart" in savedOverride).toBe(false);
    expect("sets" in savedOverride).toBe(false);
    expect("mistake" in savedOverride).toBe(false);

    // 모달을 닫으면 /strength 목록 카드도 즉시 반영된다 (짧은 이름)
    await page.locator('[data-testid="pose-guide-close"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toHaveCount(0);
    await expect(card).toContainText("복식호흡 E2E");

    // 다시 열어도 수정값 유지 · 이제 기본값으로 되돌리기 활성 → 누르면 DELETE 후 기본 문구 복귀
    await page.locator('[data-testid="strength-library-open-recovery-breathing"]').click();
    await expect(page.locator('[data-testid="pose-guide-name"]')).toHaveText("복식호흡 연습 (E2E 수정)");
    await page.locator('[data-testid="pose-guide-edit-btn"]').click();
    await expect(page.locator('[data-testid="guide-edit-reset"]')).toBeEnabled();
    await page.locator('[data-testid="guide-edit-reset"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toBeVisible();
    await expect(page.locator('[data-testid="pose-guide-name"]')).toHaveText("복식호흡 연습 (엎드려 배로 숨쉬기)");
    await expect(page.locator('[data-testid="pose-guide-body"]')).not.toContainText("E2E 체크포인트 문구");
    await expect(page.locator('[data-testid="pose-guide-body"]')).toContainText("복부 호흡근(횡격막)의 힘이 커져서");
    expect(deleteCount).toBe(1);
    await page.locator('[data-testid="pose-guide-close"]').click();
    await expect(card).toContainText("복식호흡 연습");
    await expect(card).not.toContainText("복식호흡 E2E");

    await expectNoHorizontalOverflow(page, "자세 가이드 글 수정");
    expectNoPageIssues(issues, "/strength?preview=admin");
  });

  test("관리자 공개 관리 — 100종 표시 · 비공개 15종 필터 · 토글 → 저장(PATCH /api/strength/visibility) → 요약 갱신", async ({
    page,
  }) => {
    const issues = trackPageIssues(page);
    const patchBodies: Array<{ hiddenIds?: string[] }> = [];
    await page.route("**/api/strength/visibility", async (route) => {
      const req = route.request();
      if (req.method() === "PATCH") {
        const body = JSON.parse(req.postData() ?? "{}") as { hiddenIds?: string[] };
        patchBodies.push(body);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, hiddenIds: body.hiddenIds }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/strength?preview=admin", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="strength-library-visibility-summary"]')).toHaveText("공개 85종 · 비공개 15종");
    await expect(page.locator('[data-testid="strength-library-visibility-panel"]')).toHaveCount(0);

    // 공개 관리 열기 — 초안은 지금 저장값 그대로 · 변경 0건 · 저장 비활성
    await page.locator('[data-testid="strength-library-manage-btn"]').click();
    const panel = page.locator('[data-testid="strength-library-visibility-panel"]');
    await expect(panel).toBeVisible();
    await expect(page.locator('[data-testid="strength-library-visibility-changes"]')).toHaveText("변경 0건");
    await expect(page.locator('[data-testid="strength-library-visibility-draft-count"]')).toHaveText("공개 85종 · 비공개 15종");
    await expect(page.locator('[data-testid="strength-library-visibility-save"]')).toBeDisabled();
    // 100종 전부 카드 + 카드마다 공개/비공개 토글 버튼
    await expect(page.locator('[data-testid^="strength-library-card-"]')).toHaveCount(100);
    await expect(page.locator('[data-testid^="strength-library-visibility-toggle-"]')).toHaveCount(100);
    await expect(page.locator('[data-testid="strength-library-hidden-badge-bird-dog"]')).toHaveText("비공개");

    // 「비공개」 필터 → 15종만
    await page.locator('[data-testid="strength-library-visibility-filter-hidden"]').click();
    await expect(page.locator('[data-testid^="strength-library-card-"]')).toHaveCount(15);
    await expect(page.locator('[data-testid="strength-library-count"]')).toHaveText("영상 15종 / 전체 100종");
    await expect(page.locator('[data-testid="strength-library-card-bird-dog"]')).toBeVisible();

    // 버드독을 공개로 토글 → 초안 공개 86 · 비공개 14 · 변경 1건
    const birdDogToggle = page.locator('[data-testid="strength-library-visibility-toggle-bird-dog"]');
    await expect(birdDogToggle).toHaveAttribute("aria-pressed", "true");
    await birdDogToggle.click();
    await expect(page.locator('[data-testid^="strength-library-card-"]')).toHaveCount(14);
    await expect(page.locator('[data-testid="strength-library-visibility-draft-count"]')).toHaveText("공개 86종 · 비공개 14종");
    await expect(page.locator('[data-testid="strength-library-visibility-changes"]')).toHaveText("변경 1건");
    const saveBtn = page.locator('[data-testid="strength-library-visibility-save"]');
    await expect(saveBtn).toBeEnabled();
    await expect(saveBtn).toContainText("저장 (1건)");

    // 저장 → PATCH body hiddenIds 14종(bird-dog 제외) → 저장 완료 문구 · 요약 갱신
    await saveBtn.click();
    await expect.poll(() => patchBodies.length).toBe(1);
    expect(patchBodies[0].hiddenIds ?? []).toHaveLength(14);
    expect(patchBodies[0].hiddenIds).not.toContain("bird-dog");
    expect(patchBodies[0].hiddenIds).toContain("step-down");
    await expect(page.locator('[data-testid="strength-library-visibility-status"]')).toHaveText(
      "저장했어요 — 공개 86종 · 비공개 14종",
    );
    await expect(page.locator('[data-testid="strength-library-visibility-summary"]')).toHaveText("공개 86종 · 비공개 14종");
    await expect(saveBtn).toBeDisabled();

    // 취소로 닫기 → 저장된 상태 유지(버드독 비공개 배지 사라짐 · 스텝다운은 그대로) · 100종 그리드
    await page.locator('[data-testid="strength-library-visibility-cancel"]').click();
    await expect(panel).toHaveCount(0);
    await expect(page.locator('[data-testid^="strength-library-card-"]')).toHaveCount(100);
    await expect(page.locator('[data-testid="strength-library-hidden-badge-bird-dog"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="strength-library-hidden-badge-step-down"]')).toHaveText("비공개");

    await expectNoHorizontalOverflow(page, "/strength 공개 관리");
    expectNoPageIssues(issues, "/strength?preview=admin 공개 관리");
  });

  test("공개 설정 API — 비로그인 조회(GET)·저장(PATCH)은 401 로 거절", async ({ request }) => {
    const patch = await request.patch("/api/strength/visibility", { data: { hiddenIds: [] } });
    expect(patch.status(), "비로그인 PATCH 401").toBe(401);
    const get = await request.get("/api/strength/visibility");
    expect(get.status(), "비로그인 GET 401").toBe(401);
  });

  test("일반 회원 공개 85종 — /my-plan/preview 추천 루틴에 비공개 15종 미노출 · 공개 가이드는 검수 85종 문구", async ({
    page,
  }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    await page.goto("/my-plan/preview", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();
    await page.locator('[data-testid="plan-day-2026-12-28"]').click();
    const sheet = page.locator('[data-testid="my-plan-day-sheet"]');
    await expect(sheet).toBeVisible();
    const card = sheet.locator('[data-testid="strength-routine-card-2026-12-28"]');
    await expect(card).toContainText("완료 0/4");
    // 공개 85종 조합 A — 한 발 카프레이즈 · 수건 집기 · 데드버그 · 힙 서클
    await expect(sheet.locator('[data-testid="strength-exercise-item-2026-12-28-0"]')).toContainText("한 발 카프레이즈");
    await expect(sheet.locator('[data-testid="strength-exercise-item-2026-12-28-1"]')).toContainText("수건 집기");
    await expect(sheet.locator('[data-testid="strength-exercise-item-2026-12-28-2"]')).toContainText("데드버그");
    await expect(sheet.locator('[data-testid="strength-exercise-item-2026-12-28-3"]')).toContainText("힙 써클");
    // 비공개 15종(양발 카프레이즈·버드독·스텝다운 등)은 회원 루틴에 없다
    for (const hiddenName of ["양발 카프레이즈", "버드독", "스텝다운", "포고 점프", "복식호흡 연습"]) {
      await expect(sheet).not.toContainText(hiddenName);
    }
    await page.locator('[data-testid="my-plan-day-sheet-close"]').click();
    await expect(sheet).toHaveCount(0);

    // 비로그인 공개 가이드 — 검수 완료 85종 수치 안내
    const res = await page.goto("/guides/runner-strength-routine-100", { waitUntil: "networkidle" });
    expect(res?.status(), "/guides 보강운동 가이드 HTTP 200").toBe(200);
    const article = page.locator('[data-testid="guide-article"]');
    await expect(article).toContainText("85종");
    await expect(article).toContainText("하체 33");
    await expect(article).not.toContainText("보강운동 100종");

    await expectNoHorizontalOverflow(page, "일반 회원 85종");
    expectNoPageIssues(issues, "/my-plan/preview (85종)");
  });
});

/**
 * 모바일 터치 좌우 스와이프 — Chromium CDP 로 실제 터치 이벤트(touchstart → touchmove → touchend)를 보낸다.
 * 자세 가이드 카드 넘김은 |dx| > 48 && |dx| > |dy| * 1.4 일 때만 동작한다.
 */
async function swipeTouch(page: Page, fromX: number, fromY: number, toX: number, toY: number) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: fromX, y: fromY, id: 1 }],
    });
    const steps = 4;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: fromX + (toX - fromX) * t, y: fromY + (toY - fromY) * t, id: 1 }],
      });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await cdp.detach().catch(() => {});
  }
}
