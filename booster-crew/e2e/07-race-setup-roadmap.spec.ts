import { expect, test, type Page } from "@playwright/test";

import { expandMyPlanHero, expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — 069 「내 대회 설정(풀/하프/10km) · 서브 대회 훈련 연결 · 대회 로드맵」 390×844 모바일 E2E
 *
 *  · CI(로컬 next start · VERCEL_ENV 미설정)에서만 열리는 /my-plan/preview 를 검증한다(실DB 0).
 *  · 기본 미리보기: 로드맵에 메인 대회(🏆) · 서브 대회 배지 없음 · 내 대회 설정 카드(종목 3개) 노출.
 *  · ?demo=10k-subs: 10km 종목 + 서브 대회 2개(2027-01-03 10km · 2027-03-14 하프)로 다시 짠 결정론 시연.
 *      - 로드맵: 서브 10km → 서브 하프 → 메인 10km
 *      - 1주차 훈련표: 🏁 서브 대회 (훈련 연결) 배지, 1/3 서브 대회로 대체, 1/1~1/2 미니 테이퍼, 1/4~1/5 회복 조깅
 *      - 내 대회 설정 폼: 종목 버튼 3개 · 메인 대회 목록/직접 입력 · 서브 대회 2행 · 강도 요약
 */

async function stubPlanApis(page: Page) {
  await page.route("**/api/training-plans/me/seen", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, state: "off" }) });
  });
  await page.route("**/api/training-plans/me/state", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, state: null }) });
  });
}

test.describe("069 대회 설정 · 서브 대회 · 로드맵 (390×844)", () => {
  test("기본 미리보기 — 대회 로드맵(메인 대회) + 내 대회 설정 카드 · 390px 넘침 0", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);

    const res = await page.goto("/my-plan/preview", { waitUntil: "networkidle" });
    expect(res?.status(), "/my-plan/preview HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();
    await expandMyPlanHero(page);

    // 로드맵 — 기본 플랜은 메인 대회만 (서브 대회 없음)
    const roadmap = page.locator('[data-testid="race-roadmap"]');
    await expect(roadmap).toBeVisible();
    await expect(page.locator('[data-testid="race-roadmap-main"]')).toContainText("🏆");
    await expect(page.locator('[data-testid="race-roadmap-main"]')).toContainText("메인 풀코스");
    await expect(page.locator('[data-testid^="race-roadmap-sub-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="week-subrace-badge"]')).toHaveCount(0);

    // 내 대회 설정 카드 — 종목 · 대회 · 서브 개요
    await expect(page.locator('[data-testid="race-setup-card"]')).toBeVisible();
    await expect(page.locator('[data-testid="race-setup-current-event"]')).toHaveText("풀코스");
    await page.locator('[data-testid="race-setup-toggle"]').click();
    await expect(page.locator('[data-testid="race-setup-form"]')).toBeVisible();
    await expect(page.locator('[data-testid="race-event-full"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="race-event-half"]')).toBeVisible();
    await expect(page.locator('[data-testid="race-event-10k"]')).toBeVisible();

    await expectNoHorizontalOverflow(page, "기본 미리보기");
    expectNoPageIssues(issues, "기본 미리보기");
  });

  test("10km + 서브 대회 2개 — 로드맵 · 주간 훈련표 자동 조절(서브 대회 · 미니 테이퍼 · 회복) · 설정 폼", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);

    const res = await page.goto("/my-plan/preview?demo=10k-subs", { waitUntil: "networkidle" });
    expect(res?.status(), "/my-plan/preview?demo=10k-subs HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();
    await expandMyPlanHero(page);

    // 로드맵: 서브 10km(1/3) → 서브 하프(3/14) → 메인 10km(4/25)
    const roadmap = page.locator('[data-testid="race-roadmap"]');
    await expect(roadmap).toContainText("🏁 대회 로드맵");
    await expect(page.locator('[data-testid^="race-roadmap-sub-"]')).toHaveCount(2);
    const subItems = page.locator('[data-testid^="race-roadmap-sub-"]');
    await expect(subItems.nth(0)).toContainText("서브 10km");
    await expect(subItems.nth(0)).toContainText("신년 10km");
    await expect(subItems.nth(0)).toContainText("D-6");
    await expect(subItems.nth(1)).toContainText("서브 하프");
    await expect(subItems.nth(1)).toContainText("봄 하프");
    await expect(page.locator('[data-testid="race-roadmap-main"]')).toContainText("🏆");
    await expect(page.locator('[data-testid="race-roadmap-main"]')).toContainText("메인 10km");
    await expect(page.locator('[data-testid="race-roadmap-main"]')).toContainText("2027 봄 마라톤");
    await expect(page.locator('[data-testid="race-roadmap-main"]')).toContainText("D-118");

    // 내 대회 설정 요약 — 10km · 서브 2개
    await expect(page.locator('[data-testid="race-setup-current-event"]')).toHaveText("10km");
    const setupText = await page.locator('[data-testid="race-setup-card"]').innerText();
    expect(setupText).toContain("서브 2개");

    // 1주차 훈련표: 🏁 서브 대회 (훈련 연결) 배지 + 자동 조절된 날들
    await expect(page.locator('[data-testid="week-subrace-badge"]')).toHaveText("🏁 서브 대회 (훈련 연결)");
    const subDay = page.locator('[data-testid="plan-day-2027-01-03"]');
    await expect(subDay).toHaveAttribute("data-subrace", "1");
    await expect(subDay).toHaveAttribute("data-race", "0");
    await expect(subDay).toContainText("🏁 서브");
    await expect(subDay).toContainText("10k");
    // 직전 미니 테이퍼(1/1 가벼운 조깅 · 1/2 휴식)
    const d2 = page.locator('[data-testid="plan-day-2027-01-01"]');
    await expect(d2).toHaveAttribute("data-race-adjust", "mini_taper");
    const d1 = page.locator('[data-testid="plan-day-2027-01-02"]');
    await expect(d1).toHaveAttribute("data-race-adjust", "mini_taper");
    await expect(d1).toContainText("휴식");

    // 서브 대회 상세 시트 — 훈련 연결 배지 · 목표 강도 · 자동 조절 안내
    await subDay.click();
    const sheet = page.locator('[data-testid="my-plan-day-sheet"]');
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("🏁 서브 대회 (훈련 연결)");
    await expect(page.locator('[data-testid="day-sheet-subrace-intensity"]')).toHaveText("훈련 페이스");
    await expect(sheet).toContainText("서브 대회 (훈련 연결)");
    await page.locator('[data-testid="my-plan-day-sheet-close"]').click();
    await expect(sheet).toHaveCount(0);

    // 내 대회 설정 폼 — 종목 10km 선택됨 · 서브 대회 2행 · 10km 강도 안내(테이퍼 1주)
    await page.locator('[data-testid="race-setup-toggle"]').click();
    await expect(page.locator('[data-testid="race-setup-form"]')).toBeVisible();
    await expect(page.locator('[data-testid="race-event-10k"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="race-event-full"]')).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator('[data-testid="race-event-intensity-note"]')).toContainText("테이퍼 1주");
    // 일반 회원은 공개된 주차(1주차)만 내려오므로 요약은 공개 주차 기준으로 표시된다
    await expect(page.locator('[data-testid="race-current-summary"]')).toContainText("공개 주차 기준");
    await expect(page.locator('[data-testid="race-main-name"]')).toHaveValue("2027 봄 마라톤");
    await expect(page.locator('[data-testid="race-main-date"]')).toHaveValue("2027-04-25");
    await expect(page.locator('[data-testid="subrace-row-0"]')).toBeVisible();
    await expect(page.locator('[data-testid="subrace-row-1"]')).toBeVisible();
    await expect(page.locator('[data-testid="subrace-name-0"]')).toHaveValue("신년 10km");
    await expect(page.locator('[data-testid="subrace-distance-0"]')).toHaveValue("10k");
    await expect(page.locator('[data-testid="subrace-intensity-0"]')).toHaveValue("training");
    await expect(page.locator('[data-testid="subrace-distance-1"]')).toHaveValue("half");
    await expect(page.locator('[data-testid="subrace-intensity-1"]')).toHaveValue("check");
    await expect(page.locator('[data-testid="race-setup-save"]')).toBeEnabled();

    await expectNoHorizontalOverflow(page, "10km + 서브 대회 2개");
    expectNoPageIssues(issues, "10km + 서브 대회 2개");
  });

  test("대회 이름 연관검색 — 메인(직접 입력) · 서브 대회 이름 입력 → 공용 대회 드롭다운 → 탭하면 이름·날짜·종목 자동 채움", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);

    const res = await page.goto("/my-plan/preview?demo=10k-subs", { waitUntil: "networkidle" });
    expect(res?.status(), "/my-plan/preview?demo=10k-subs HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();
    await expandMyPlanHero(page);
    await page.locator('[data-testid="race-setup-toggle"]').click();
    await expect(page.locator('[data-testid="race-setup-form"]')).toBeVisible();

    // ① 메인 대회 이름 직접 입력 — "서울" → 연관검색 목록 → 탭 → 이름·날짜 자동 채움
    const mainName = page.locator('[data-testid="race-main-name"]');
    await mainName.click();
    await mainName.fill("서울");
    await expect(page.locator('[data-testid="main-race-search-results"]')).toBeVisible();
    await expect(page.locator('[data-testid="main-race-search-item-preview-race-1"]')).toContainText("2027 서울 국제마라톤");
    await page.locator('[data-testid="main-race-search-item-preview-race-1"]').click();
    await expect(mainName).toHaveValue("2027 서울 국제마라톤");
    await expect(page.locator('[data-testid="race-main-date"]')).toHaveValue("2027-04-18");
    await expect(page.locator('[data-testid="race-main-select"]')).toHaveValue("preview-race-1");
    await expect(page.locator('[data-testid="main-race-search-results"]')).toHaveCount(0);

    // 종목 자동 채움 — 풀코스를 골라 둔 상태에서 풀이 없는 하프 대회(동탄, half·10km)를 고르면 하프로 바뀐다
    await page.locator('[data-testid="race-event-full"]').click();
    await mainName.click();
    await mainName.fill("동탄");
    await expect(page.locator('[data-testid="main-race-search-item-preview-race-5"]')).toBeVisible();
    await page.locator('[data-testid="main-race-search-item-preview-race-5"]').click();
    await expect(mainName).toHaveValue("2027 동탄 하프마라톤");
    await expect(page.locator('[data-testid="race-main-date"]')).toHaveValue("2027-03-07");
    await expect(page.locator('[data-testid="race-event-half"]')).toHaveAttribute("aria-pressed", "true");

    // ② 서브 대회 이름 — "수원경기"(공백 없이) → 공백 무시 일치 → 탭 → 이름·날짜·종목(10km) 자동 채움
    await page.locator('[data-testid="add-subrace"]').click();
    const subName = page.locator('[data-testid="subrace-name-2"]');
    await subName.click();
    await subName.fill("수원경기");
    await expect(page.locator('[data-testid="subrace-2-search-results"]')).toBeVisible();
    await expect(page.locator('[data-testid="subrace-2-search-item-preview-race-4"]')).toContainText("2027 수원 경기 10km 마라톤");
    await page.locator('[data-testid="subrace-2-search-item-preview-race-4"]').click();
    await expect(subName).toHaveValue("2027 수원 경기 10km 마라톤");
    await expect(page.locator('[data-testid="subrace-date-2"]')).toHaveValue("2027-02-21");
    await expect(page.locator('[data-testid="subrace-distance-2"]')).toHaveValue("10k");
    await expect(page.locator('[data-testid="subrace-2-search-results"]')).toHaveCount(0);

    // ③ 서브 대회 — 메인 대회(2027-03-07) 이후 대회(부산 2027-05-16)는 목록에 없다 → 직접 입력 유지
    await subName.click();
    await subName.fill("부산");
    await expect(page.locator('[data-testid="subrace-2-search-empty"]')).toBeVisible();
    await expect(page.locator('[data-testid="subrace-2-search-item-preview-race-6"]')).toHaveCount(0);
    await subName.fill("직접 입력 대회");
    await subName.press("Escape");
    await page.locator('[data-testid="subrace-date-2"]').fill("2027-02-28");
    await expect(subName).toHaveValue("직접 입력 대회");
    await expect(page.locator('[data-testid="subrace-date-2"]')).toHaveValue("2027-02-28");

    await expectNoHorizontalOverflow(page, "대회 이름 연관검색");
    expectNoPageIssues(issues, "대회 이름 연관검색");
  });
});


test.describe("070 보강운동 포함 선택 — 러닝만 배정 회원 화면", () => {
  test("?strength=off (러닝만) — 근력·보강운동 블록·루틴·불러오기·달력 표시가 모두 숨겨지고 러닝 훈련만 보인다", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);

    const res = await page.goto("/my-plan/preview?strength=off", { waitUntil: "networkidle" });
    expect(res?.status(), "/my-plan/preview?strength=off HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();
    await expandMyPlanHero(page);

    // 러닝 훈련은 그대로 — 오늘의 훈련 카드 · 주간 훈련표 · 완료 체크
    await expect(page.locator('[data-testid="my-plan-today-card"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-week-grid"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-today-check"]')).toBeVisible();

    // 근력·보강운동 관련 블록·버튼·표시는 모두 0
    await expect(page.locator('[data-testid="my-plan-strength-section"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="strength-routine-card-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-today-import-btn"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-week-why"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="plan-day-strength-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-week-grid"]')).not.toContainText("💪");
    const todayCardText = await page.locator('[data-testid="my-plan-today-card"]').innerText();
    expect(todayCardText).not.toContain("보강운동");
    expect(todayCardText).not.toContain("근력");

    // 날짜 상세 시트도 보강 루틴·불러오기 없음
    await page.locator('[data-testid="plan-day-2026-12-28"]').click();
    await expect(page.locator('[data-testid="my-plan-day-sheet"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-day-sheet"] [data-testid^="strength-routine-card-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-sheet-import"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-sheet-strength-off"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-day-sheet"]')).not.toContainText("보강");
    await page.locator('[data-testid="my-plan-day-sheet-close"]').click();

    await expectNoHorizontalOverflow(page, "러닝만 미리보기");
    expectNoPageIssues(issues, "러닝만 미리보기");
  });

  test("🔒 일반 회원 기본 미리보기(러닝+보강운동 포함 플랜) — 보강운동 관련 UI가 모두 블라인드된다", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);

    const res = await page.goto("/my-plan/preview", { waitUntil: "networkidle" });
    expect(res?.status()).toBe(200);
    await expandMyPlanHero(page);
    await expect(page.locator('[data-testid="my-plan-today-card"]')).toBeVisible();
    // 보강운동 카드·불러오기·주간 근거·달력 표시·보관함 링크 전부 0
    await expect(page.locator('[data-testid="my-plan-strength-section"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="strength-routine-card-2026-12-28"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-today-import-btn"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-video-library-link"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-week-why"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="plan-day-strength-2026-12-28"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-week-grid"]')).not.toContainText("💪");

    // 날짜 상세 시트에도 보강 루틴·불러오기 없음
    await page.locator('[data-testid="plan-day-2026-12-28"]').click();
    const sheet = page.locator('[data-testid="my-plan-day-sheet"]');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('[data-testid^="strength-routine-card-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-sheet-import"]')).toHaveCount(0);
    await expect(sheet).not.toContainText("보강");
    await expect(sheet).not.toContainText("근력");
    await page.locator('[data-testid="my-plan-day-sheet-close"]').click();

    expectNoPageIssues(issues, "일반 회원 보강운동 블라인드 미리보기");
  });

  test("관리자(?admin=1) 미리보기(러닝+보강운동 포함) — 근력·보강운동 카드가 기존과 동일하게 보인다(대조군)", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);

    const res = await page.goto("/my-plan/preview?admin=1", { waitUntil: "networkidle" });
    expect(res?.status()).toBe(200);
    await expect(page.locator('[data-testid="my-plan-strength-section"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-routine-card-2026-12-28"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-week-why"]')).toBeVisible();
    await expect(page.locator('[data-testid="plan-day-strength-2026-12-28"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="my-plan-today-import-btn"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-video-library-link"]')).toBeVisible();

    expectNoPageIssues(issues, "관리자 보강운동 포함 미리보기");
  });
});
