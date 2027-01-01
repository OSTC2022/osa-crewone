import { expect, test } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — 🎴 무소속 온보딩: MY CARD 먼저 → 빈 MY CREW CARD + 무소속 러너 2장 슬라이드 (390×844 · 실DB 0)
 *
 *  · /preview/crewless-onboarding 는 QA 전용(프로덕션 404) 결정론적 미리보기 — 실크루·실회원 데이터 없음
 *  · (A) 첫 카드 = MY CARD(이름 · ⚙ 내 카드 설정 꾸미기 버튼) → 옆 카드로 넘기면 빈 MY CREW CARD
 *        ("아직 소속 크루가 없어요" + [🏟️ 광장에서 크루 탐색](/lounge?tab=crews) + [+ 크루 생성](/crew?create=1))
 *  · (B) 「무소속 러너 + 📮 내 가입 신청 현황」 통합 카드 1장 ↔ 「지역별 인기 크루」 1장 — 좌우 스와이프 2장
 *        (헤더 탭 2개 · 점 인디케이터 2개 · 통합 카드는 한 section 안에 무소속 안내 + 가입 신청 폼)
 *  · 두 상태 모두 390px 가로 넘침 0 · 콘솔/런타임 에러 0 · 실DB 쓰기 0
 */

test.describe("🎴 무소속 온보딩 — MY CARD 먼저 → 빈 MY CREW CARD + 2장 슬라이드 (390×844)", () => {
  test("(A) 첫 카드 MY CARD(이름·⚙ 꾸미기) → 넘기면 빈 MY CREW CARD(광장 탐색·크루 생성 연결)", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/preview/crewless-onboarding", { waitUntil: "networkidle" });
    expect(res?.status(), "미리보기 HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="crewless-onboarding-preview"]')).toBeVisible();
    await expectNoHorizontalOverflow(page, "무소속 온보딩 첫 화면");

    // 상단 카드 캐러셀 — 모바일 스와이프 2장 (MY CARD ↔ 빈 MY CREW CARD)
    const carousel = page.locator('[data-testid="home-dual-cards"]');
    await expect(carousel).toBeVisible();
    await expect(carousel).toHaveAttribute("data-slide-count", "2");
    await expect(page.locator('[data-testid="home-card-dot-0"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="home-card-dot-1"]')).toHaveCount(1);

    // 1번 카드(기본 표시) = MY CARD — 본인 이름이 첫 화면에 보인다
    const mySlide = page.locator('[data-testid="home-card-slide-0"]');
    await expect(mySlide).toHaveAttribute("data-slide-id", "my");
    await expect(mySlide).toBeInViewport();
    const nameLink = mySlide.locator('[data-testid="home-my-name-link"]');
    await expect(nameLink).toHaveText("무소속 러너");
    await expect(nameLink).toBeInViewport();
    // ⚙ 내 카드 설정(꾸미기) 버튼 — 누르면 카드 꾸미기 모달이 열린다
    const gear = mySlide.locator('[data-testid="home-my-card-gear-button"]');
    await expect(gear).toBeVisible();
    await expect(gear).toBeInViewport();
    await gear.click();
    await expect(page.locator('[data-testid="home-my-card-gear-modal"]')).toBeVisible();
    await expect(page.locator('[data-testid="home-my-card-gear-style-section"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-testid="home-my-card-gear-modal"]')).toHaveCount(0);

    // 2번 카드(옆으로 넘기면) = 빈 MY CREW CARD — 기본 상태에서는 화면 밖
    const crewSlide = page.locator('[data-testid="home-card-slide-1"]');
    await expect(crewSlide).toHaveAttribute("data-slide-kind", "crew");
    const emptyCard = crewSlide.locator('[data-testid="home-my-crew-card-empty"]');
    await expect(emptyCard).toHaveCount(1);

    await page.locator('[data-testid="home-card-dot-1"]').click();
    await expect(crewSlide).toBeInViewport();
    await expect(mySlide).not.toBeInViewport();
    await expect(emptyCard).toBeInViewport();
    await expect(crewSlide.locator('[data-testid="home-my-crew-empty-label"]')).toHaveText("MY CREW CARD");
    await expect(crewSlide.locator('[data-testid="home-my-crew-empty"]')).toContainText("아직 소속 크루가 없어요");
    // 광장으로 크루 탐색 — /lounge?tab=crews 로 넘어가는 길
    const browse = crewSlide.locator('[data-testid="crewless-empty-browse"]');
    await expect(browse).toBeVisible();
    await expect(browse).toHaveAttribute("href", "/lounge?tab=crews");
    await expect(browse).toContainText("광장에서 크루 탐색");
    // 보조 [+ 크루 생성] 링크
    const create = crewSlide.locator('[data-testid="crewless-empty-create"]');
    await expect(create).toHaveAttribute("href", "/crew?create=1");
    await expect(create).toContainText("+ 크루 생성");
    await expectNoHorizontalOverflow(page, "빈 MY CREW CARD 카드");

    // 다시 1번 카드로
    await page.locator('[data-testid="home-card-dot-0"]').click();
    await expect(mySlide).toBeInViewport();

    expectNoPageIssues(issues, "무소속 온보딩 (A)");
  });

  test("(B) 무소속 러너+가입 신청 현황 통합 1장 ↔ 지역별 인기 크루 1장 — 탭·점 2개, 390px 넘침 0", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/preview/crewless-onboarding", { waitUntil: "networkidle" });
    expect(res?.status(), "미리보기 HTTP 200").toBe(200);

    // 슬라이더 — 2장 · snap-x snap-mandatory
    const slider = page.locator('[data-testid="crewless-slider"]');
    await slider.scrollIntoViewIfNeeded();
    await expect(slider).toBeVisible();
    await expect(slider).toHaveAttribute("data-slide-count", "2");
    await expect(slider).toHaveClass(/snap-x/);
    await expect(slider).toHaveClass(/snap-mandatory/);
    // 헤더 탭 2개 + 점 인디케이터 2개
    await expect(page.locator('[data-testid="crewless-tabs"] [role="tab"]')).toHaveCount(2);
    await expect(page.locator('[data-testid="crewless-tab-0"]')).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('[data-testid="crewless-tab-1"]')).toHaveAttribute("aria-selected", "false");
    await expect(page.locator('[data-testid="crewless-dot-0"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="crewless-dot-1"]')).toHaveCount(1);

    // 슬라이드 1(기본 표시) = 「무소속 러너 + 📮 내 가입 신청 현황」 1개 카드로 통합
    const slide0 = page.locator('[data-testid="crewless-slide-0"]');
    const slide1 = page.locator('[data-testid="crewless-slide-1"]');
    await expect(slide0).toHaveAttribute("data-slide-id", "runner");
    await expect(slide0).toBeInViewport();
    const runnerCard = slide0.locator('[data-testid="crewless-runner-card"]');
    await expect(runnerCard).toBeVisible();
    await expect(runnerCard).toBeInViewport();
    // 상단: 무소속 배지 + 안내 + [광장에서 크루 탐색] + [+ 크루 생성]
    await expect(runnerCard.locator('[data-testid="crewless-runner-badge"]')).toContainText("무소속 러너");
    await expect(runnerCard.locator('[data-testid="crewless-runner-title"]')).toContainText("아직 소속 크루가 없어요");
    const browse = runnerCard.locator('[data-testid="crewless-browse-crews"]');
    await expect(browse).toHaveAttribute("href", "/lounge?tab=crews");
    await expect(browse).toContainText("광장에서 크루 탐색");
    await expect(runnerCard.locator('[data-testid="open-create-crew"]')).toContainText("+ 크루 생성");
    // 하단(같은 카드 안 구분선 아래): 내 가입 신청 현황 — ONE section 안에 함께 들어 있다
    const joinApps = runnerCard.locator('[data-testid="my-join-applications"]');
    await expect(joinApps).toHaveCount(1);
    await expect(joinApps).toBeVisible();
    await expect(joinApps).toContainText("📮 내 가입 신청 현황");
    await expect(joinApps.locator('[data-testid="apply-code-input"]')).toBeVisible();
    await expect(joinApps.locator('[data-testid="apply-code-btn"]')).toHaveText("가입 신청");
    const sameSection = await joinApps.evaluate(
      (el) => el.closest('section[data-testid="crewless-runner-card"]') !== null,
    );
    expect(sameSection, "가입 신청 현황은 무소속 러너 카드와 같은 카드(section) 안에 있어야 함").toBe(true);
    // 예전처럼 따로 떨어진 panel 카드가 아니다 (패널 클래스 없음)
    const joinClass = (await joinApps.getAttribute("class")) ?? "";
    expect(joinClass.includes("panel"), "통합 카드 안에서는 자체 panel 상자를 쓰지 않는다").toBe(false);
    await expectNoHorizontalOverflow(page, "무소속 러너 통합 카드");

    // + 크루 생성 토글 → 개설 폼이 같은 카드 안에 펼쳐진다
    await runnerCard.locator('[data-testid="open-create-crew"]').click();
    await expect(runnerCard.locator('[data-testid="create-crew-box"]')).toBeVisible();
    await expect(runnerCard.locator('[data-testid="new-crew-name"]')).toBeVisible();
    await runnerCard.locator('[data-testid="open-create-crew"]').click();
    await expect(runnerCard.locator('[data-testid="create-crew-box"]')).toHaveCount(0);

    // 슬라이드 2(옆으로 넘기면) = 지역별 인기 크루 — 기본 상태에서는 화면 밖
    await expect(slide1).toHaveAttribute("data-slide-id", "directory");
    await expect(slide1).not.toBeInViewport();

    await page.locator('[data-testid="crewless-tab-1"]').click();
    await expect(slide1).toBeInViewport();
    await expect(slide0).not.toBeInViewport();
    await expect(page.locator('[data-testid="crewless-tab-1"]')).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('[data-testid="crewless-tab-0"]')).toHaveAttribute("aria-selected", "false");
    const directory = slide1.locator("#crews");
    await expect(directory).toBeVisible();
    await expect(directory).toContainText("지역별 인기 크루");
    // 기존 광장 크루 탐색 기능 그대로 — 검색 · 지역 필터 · 크루 타일
    await expect(directory.locator('[data-testid="crew-search"]')).toBeVisible();
    await expect(directory.locator('[data-testid="crew-symbol-tile-preview-crew-a"]')).toBeVisible();
    await expect(directory.locator('[data-testid="crew-symbol-tile-preview-crew-b"]')).toBeVisible();
    await expect(directory).toContainText("데모 러닝클럽");
    await expect(directory).toContainText("샘플 마라톤 크루");
    await expectNoHorizontalOverflow(page, "지역별 인기 크루 슬라이드");

    // 검색이 그 자리에서 동작한다 (크루명 필터)
    await directory.locator('[data-testid="crew-search"]').fill("데모");
    await expect(directory.locator('[data-testid="crew-symbol-tile-preview-crew-a"]')).toBeVisible();
    await expect(directory.locator('[data-testid="crew-symbol-tile-preview-crew-b"]')).toHaveCount(0);
    await directory.locator('[data-testid="crew-search"]').fill("");
    await expect(directory.locator('[data-testid="crew-symbol-tile-preview-crew-b"]')).toBeVisible();

    // 점 인디케이터로 다시 슬라이드 1 로
    await page.locator('[data-testid="crewless-dot-0"]').click();
    await expect(slide0).toBeInViewport();
    await expect(page.locator('[data-testid="crewless-tab-0"]')).toHaveAttribute("aria-selected", "true");
    await expectNoHorizontalOverflow(page, "무소속 러너 슬라이드 복귀");

    expectNoPageIssues(issues, "무소속 온보딩 (B)");
  });

  test("가입 승인 대기 회원 변형 — 빈 MY CREW CARD 에 대기 문구 · 크루 생성 링크 숨김", async ({ page }) => {
    const res = await page.goto("/preview/crewless-onboarding?state=pending", { waitUntil: "networkidle" });
    expect(res?.status(), "미리보기 HTTP 200").toBe(200);
    const crewSlide = page.locator('[data-testid="home-card-slide-1"]');
    await page.locator('[data-testid="home-card-dot-1"]').click();
    await expect(crewSlide).toBeInViewport();
    await expect(crewSlide.locator('[data-testid="home-my-crew-empty"]')).toContainText("가입 승인을 기다리고 있어요");
    await expect(crewSlide.locator('[data-testid="crewless-empty-create"]')).toHaveCount(0);
    await expect(crewSlide.locator('[data-testid="crewless-empty-browse"]')).toHaveAttribute("href", "/lounge?tab=crews");
    await expectNoHorizontalOverflow(page, "승인 대기 빈 MY CREW CARD");
  });
});
