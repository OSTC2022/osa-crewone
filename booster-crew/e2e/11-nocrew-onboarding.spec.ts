import { expect, test } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — 🎴 무소속 /home 최종 레이아웃 (390×844 · 실DB 0)
 *
 *  · /preview/crewless-onboarding 는 QA 전용(프로덕션 404) 결정론적 미리보기 — 실크루·실회원 데이터 없음
 *  · (A) 첫 카드 = MY CARD(이름 · ⚙ 내 카드 설정 꾸미기 버튼) → 옆 카드로 넘기면
 *        빈 MY CREW CARD + 무소속 러너 배지 + 📮 내 가입 신청 현황(목록·크루 코드 입력)
 *        ("아직 소속 크루가 없어요" + [🏟️ 광장에서 크루 탐색](/lounge?tab=crews) + [+ 크루 생성](/crew?create=1))
 *  · (B) 그 아래 = 크루원 홈과 같은 가로 카드 스트립 — [이번 주 스케줄 가로 카드(empty → /my-plan/create)]
 *        → [내가 참가신청한 대회(데모 마라톤 배너 카드)] · 큰 2탭 없음 · 점 인디케이터
 *  · 「지역별 인기 크루」(CrewDirectory · 크루 검색)는 /home 무소속 화면에 없다
 *  · 390px 가로 넘침 0 · 콘솔/런타임 에러 0 · 실DB 쓰기 0
 */

test.describe("🎴 무소속 /home — MY CARD ↔ 빈 MY CREW CARD + 가입신청, 하단 주간 스케줄 ↔ 참가 대회 (390×844)", () => {
  test("(A) 첫 카드 MY CARD → 넘기면 빈 MY CREW CARD + 무소속 러너 + 내 가입 신청 현황(크루 코드 입력)", async ({ page }) => {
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

    // 2번 카드(옆으로 넘기면) = 빈 MY CREW CARD + 무소속 러너 + 내 가입 신청 현황 — 기본 상태에서는 화면 밖
    const crewSlide = page.locator('[data-testid="home-card-slide-1"]');
    await expect(crewSlide).toHaveAttribute("data-slide-kind", "crew");
    const emptyCard = crewSlide.locator('[data-testid="home-my-crew-card-empty"]');
    await expect(emptyCard).toHaveCount(1);

    await page.locator('[data-testid="home-card-dot-1"]').click();
    await expect(crewSlide).toBeInViewport();
    await expect(mySlide).not.toBeInViewport();
    await expect(emptyCard).toBeInViewport();
    await expect(crewSlide.locator('[data-testid="home-my-crew-empty-label"]')).toHaveText("MY CREW CARD");
    // 무소속 러너 배지 — 같은 헤더 줄에 함께
    await expect(crewSlide.locator('[data-testid="crewless-empty-status-badge"]')).toContainText("무소속 러너");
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

    // 같은 카드 안 구분선 아래 — 📮 내 가입 신청 현황(목록 + 크루 코드 입력 + 가입 신청 버튼)
    const joinApps = emptyCard.locator('[data-testid="my-join-applications"]');
    await expect(joinApps).toHaveCount(1);
    await expect(joinApps).toBeVisible();
    await expect(joinApps).toContainText("📮 내 가입 신청 현황");
    await expect(joinApps.locator('[data-testid="apply-code-input"]')).toBeVisible();
    await expect(joinApps.locator('[data-testid="apply-code-btn"]')).toHaveText("가입 신청");
    // 빈 MY CREW CARD 와 가입 신청 현황이 한 카드(article) 안에 함께 있다 — 예전처럼 따로 떨어진 panel 아님
    const sameCard = await joinApps.evaluate(
      (el) => el.closest('article[data-testid="home-my-crew-card-empty"]') !== null,
    );
    expect(sameCard, "가입 신청 현황은 빈 MY CREW CARD 와 같은 카드 안에 있어야 함").toBe(true);
    const joinClass = (await joinApps.getAttribute("class")) ?? "";
    expect(joinClass.includes("panel"), "통합 카드 안에서는 자체 panel 상자를 쓰지 않는다").toBe(false);
    await expectNoHorizontalOverflow(page, "빈 MY CREW CARD + 가입 신청 현황 카드");

    // 지역별 인기 크루(크루 디렉터리·크루 검색)는 /home 무소속 화면에서 완전히 제거됐다
    await expect(page.locator("#crews")).toHaveCount(0);
    await expect(page.locator('[data-testid="crew-search"]')).toHaveCount(0);
    await expect(page.getByText("지역별 인기 크루")).toHaveCount(0);
    await expect(page.locator('[data-testid="crewless-slider"]')).toHaveCount(0);

    // 다시 1번 카드로
    await page.locator('[data-testid="home-card-dot-0"]').click();
    await expect(mySlide).toBeInViewport();

    expectNoPageIssues(issues, "무소속 /home (A)");
  });

  test("(B) 하단 가로 카드 스트립 — [주간 스케줄 가로 카드] → [데모 마라톤 대회 카드] · 스와이프/점 이동", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/preview/crewless-onboarding", { waitUntil: "networkidle" });
    expect(res?.status(), "미리보기 HTTP 200").toBe(200);

    const slider = page.locator('[data-testid="home-schedule-race-slider"]');
    await slider.scrollIntoViewIfNeeded();
    await expect(slider).toBeVisible();
    await expect(slider).toHaveAttribute("data-active-slide", "schedule");
    await expect(slider).toHaveAttribute("data-slide-count", "2");
    await expect(slider.locator('[data-testid="home-slider-track"]')).toHaveClass(/snap-x/);
    await expect(slider.locator('[data-testid="home-slider-track"]')).toHaveClass(/snap-mandatory/);

    // 큰 2탭 제거 → 섹션 헤더 하나(이번 주 스케줄 · 참가 대회 | 전체 → /me) + 점 인디케이터
    await expect(page.locator('[role="tab"], [role="tablist"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="home-slider-tab-"]')).toHaveCount(0);
    await expect(slider.locator("h2")).toHaveText("이번 주 스케줄 · 참가 대회");
    await expect(page.locator('[data-testid="home-slider-all"]')).toHaveAttribute("href", "/me");
    await expect(page.locator('[data-testid="home-slider-dot-0"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="home-slider-dot-1"]')).toHaveCount(1);

    // 카드 1(기본 표시) — 주간 스케줄 없음 안내 + [만들기 →] → /my-plan/create
    const cardSchedule = page.locator('[data-testid="home-slider-card-schedule"]');
    const cardRace = page.locator('[data-testid^="home-slider-card-race-"]');
    await expect(cardRace).toHaveCount(1);
    await expect(cardSchedule).toBeInViewport();
    // 다음 카드(대회)는 오른쪽 가장자리에 살짝만 보인다(peek) — 절반 이상은 화면 밖
    await expect(cardRace).not.toBeInViewport({ ratio: 0.5 });
    const weeklyEmpty = cardSchedule.locator('[data-testid="home-weekly-empty"]');
    await expect(weeklyEmpty).toBeVisible();
    await expect(weeklyEmpty).toContainText("주간 러닝 스케줄이 없어요");
    await expect(weeklyEmpty).toContainText("토 18시 1주씩 공개");
    await expect(weeklyEmpty).toHaveAttribute("href", "/my-plan/create");
    await expect(cardSchedule.locator('[data-testid="home-weekly-create"]')).toContainText("만들기 →");

    // 점 인디케이터로 카드 2(대회) → 데모 마라톤 카드가 화면에 들어온다
    await page.locator('[data-testid="home-slider-dot-1"]').click();
    await expect(slider).toHaveAttribute("data-active-index", "1");
    await expect(slider).toHaveAttribute("data-active-slide", /^race-/);
    await expect(cardRace).toBeInViewport();
    await expect(cardSchedule).not.toBeInViewport({ ratio: 0.5 });
    const raceBar = cardRace.locator('[data-testid="home-race-bar-regular"]');
    await expect(raceBar).toBeVisible();
    await expect(raceBar).toContainText("데모 마라톤");
    await expectNoHorizontalOverflow(page, "참가 대회 카드");

    // 점 인디케이터로 다시 카드 1(주간 스케줄)로
    await page.locator('[data-testid="home-slider-dot-0"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "schedule");
    await expect(cardSchedule).toBeInViewport();
    await expectNoHorizontalOverflow(page, "주간 스케줄 카드 복귀");

    expectNoPageIssues(issues, "무소속 /home (B)");
  });

  test("가입 승인 대기 회원 변형 — 2번 카드에 대기 배지·대기 문구 · 크루 생성 링크·코드 입력 폼 숨김", async ({ page }) => {
    const res = await page.goto("/preview/crewless-onboarding?state=pending", { waitUntil: "networkidle" });
    expect(res?.status(), "미리보기 HTTP 200").toBe(200);
    const crewSlide = page.locator('[data-testid="home-card-slide-1"]');
    await page.locator('[data-testid="home-card-dot-1"]').click();
    await expect(crewSlide).toBeInViewport();
    await expect(crewSlide.locator('[data-testid="crewless-empty-status-badge"]')).toContainText("가입 승인 대기");
    await expect(crewSlide.locator('[data-testid="home-my-crew-empty"]')).toContainText("가입 승인을 기다리고 있어요");
    await expect(crewSlide.locator('[data-testid="crewless-empty-create"]')).toHaveCount(0);
    await expect(crewSlide.locator('[data-testid="crewless-empty-browse"]')).toHaveAttribute("href", "/lounge?tab=crews");
    // 승인 대기 중에는 크루 코드 입력 폼을 숨긴다 (가입 신청 현황 목록은 그대로)
    await expect(crewSlide.locator('[data-testid="my-join-applications"]')).toHaveCount(1);
    await expect(crewSlide.locator('[data-testid="apply-code-input"]')).toHaveCount(0);
    await expectNoHorizontalOverflow(page, "승인 대기 빈 MY CREW CARD");
  });
});
