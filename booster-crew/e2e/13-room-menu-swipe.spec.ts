import { expect, test, type Page } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 크루방 메뉴 순환 스와이프 & MY CREW CARD 하단 3장 슬라이드 390×844 E2E
 *
 *  · /preview/room-swipe 는 QA 전용(프로덕션 404) 결정론 미리보기 — 실제 레이아웃 구성요소
 *    (CrewRoomSwipeArea · RoomUnifiedHeader · RoomHeroCardSlider)를 그대로 렌더한다(실DB 0).
 *  · 검증:
 *      1) 카드 하단 3장(마일리지 → 출석 → 크루 메인 대회) · 무한 순환(양 끝) · 균일 높이 · 중첩 스와이프 방어
 *      2) 본문 좌우 스와이프가 상단 메뉴 순서대로 다음/이전 탭으로 이동 + URL ?tab= 동기화 + 양 끝 순환
 *      3) 크루장이 저장한 순서(?order=alt)를 스와이프가 그대로 따름 · 메뉴 칩 클릭 동기화
 *      4) 안쪽 가로 스크롤(게시판 가로 카드) · 세로 스와이프 · 짧은 스와이프는 메뉴를 넘기지 않음
 *      5) 빈 상태(출석 0회 · 고정 대회 없음) 안내
 */

const DEFAULT_ORDER = "ranking,board,training,marathon,calendar,votes,challenge,members,mileage";
const ALT_ORDER = "ranking,training,calendar,challenge,board,marathon,votes,members,mileage";

/** Chromium CDP 로 실제 터치 이벤트(touchstart → touchmove → touchend)를 보낸다 */
async function swipeTouch(page: Page, fromX: number, fromY: number, toX: number, toY: number, steps = 5) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: fromX, y: fromY, id: 1 }],
    });
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: fromX + (toX - fromX) * t, y: fromY + (toY - fromY) * t, id: 1 }],
      });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await cdp.detach().catch(() => {});
  }
}

function swipeArea(page: Page) {
  return page.locator('[data-testid="crew-room-swipe-area"]');
}

async function center(locator: ReturnType<Page["locator"]>) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("element has no bounding box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

/** 카드 슬라이드 트랙이 해당 트랙 칸(1 … 3)에 멈춰 있을 때까지 기다린다 — 스무스 스크롤이 끝난 뒤 터치해야 한다 */
async function waitForCardTrack(page: Page, trackIndex: number) {
  await expect
    .poll(
      async () =>
        page.evaluate((idx) => {
          const track = document.querySelector('[data-testid="room-hero-card-track"]') as HTMLElement | null;
          if (!track || track.clientWidth <= 0) return false;
          return Math.abs(track.scrollLeft - track.clientWidth * idx) < 2;
        }, trackIndex),
      { message: `카드 슬라이드 트랙 ${trackIndex}번 칸 정착` },
    )
    .toBe(true);
}

test.describe("크루방 메뉴 순환 스와이프 & 카드 3장 슬라이드 (390×844)", () => {
  test("MY CREW CARD 하단 3장 — 마일리지 → 출석 → 크루 메인 대회 · 양 끝 순환 · 균일 높이 · 중첩 스와이프 방어", async ({
    page,
  }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/preview/room-swipe", { waitUntil: "networkidle" });
    expect(res?.status(), "/preview/room-swipe HTTP 200").toBe(200);

    const slider = page.locator('[data-testid="room-hero-card-slider"]');
    await expect(slider).toBeVisible();
    await expect(slider).toHaveAttribute("data-slide-count", "3");
    await expect(slider).toHaveAttribute("data-active-slide", "mileage");
    await expect(slider).toHaveAttribute("data-active-index", "1");
    // 카드 하단 3장 슬라이드는 바깥 메뉴 스와이프에 잡히지 않도록 data-room-swipe-ignore 를 단다
    await expect(slider).toHaveAttribute("data-room-swipe-ignore", "1");

    // 1장 — 마일리지: 기존 목표·진행률·게이지 그대로
    const gauge = page.locator('[data-testid="room-hero-gauge"]');
    await expect(gauge).toBeVisible();
    await expect(gauge).toContainText("목표");
    await expect(gauge).toContainText("100km");
    await expect(gauge).toContainText("61.0km");
    await expect(gauge).toContainText("61%");
    await expect(page.locator('[data-testid="room-hero-card-dot-1"]')).toHaveAttribute("aria-selected", "true");

    // 3장 균일 높이 — 복제 2장 포함 5칸 트랙이 모두 같은 높이
    const heights = await page.evaluate(() => {
      const slots = Array.from(document.querySelectorAll('[data-testid="room-hero-card-track"] > [data-testid]'));
      const boxes = Array.from(document.querySelectorAll('[data-testid="room-hero-card-track"] [data-testid="room-hero-gauge"], [data-testid="room-hero-card-track"] [data-testid="room-hero-card-attendance"], [data-testid="room-hero-card-track"] [data-testid="room-hero-card-races"]'));
      return {
        slotHeights: slots.map((el) => Math.round(el.getBoundingClientRect().height)),
        boxHeights: boxes.filter((el) => !el.closest('[data-clone="1"]')).map((el) => Math.round(el.getBoundingClientRect().height)),
      };
    });
    expect(heights.slotHeights.length, "트랙 5칸(3장 + 복제 2장)").toBe(5);
    const uniqSlots = new Set(heights.slotHeights);
    expect(uniqSlots.size, `슬라이드 칸 높이 균일: ${heights.slotHeights.join(",")}`).toBe(1);
    expect(heights.boxHeights.length, "실제 슬라이드 박스 3장").toBe(3);
    expect(new Set(heights.boxHeights).size, `3장 박스 높이 균일: ${heights.boxHeights.join(",")}`).toBe(1);
    expect(heights.boxHeights[0]).toBeGreaterThan(70);

    // › 버튼: 2장 출석 (실제 집계 — 이달 12회 · 크루원 8명 참여 · 36%)
    await page.locator('[data-testid="room-hero-card-next"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "attendance");
    await expect(slider).toHaveAttribute("data-active-index", "2");
    const attendance = page.locator('[data-testid="room-hero-card-attendance"]');
    await expect(attendance).toBeVisible();
    await expect(attendance).toContainText("이달 출석");
    await expect(attendance).toContainText("12회");
    await expect(attendance).toContainText("크루원 8명 참여 · 36%");

    // › 버튼: 3장 크루 메인 대회 (실제 고정 대회 3개 — 날짜순)
    await page.locator('[data-testid="room-hero-card-next"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "main-races");
    const races = page.locator('[data-testid="room-hero-card-races"]');
    await expect(races).toBeVisible();
    await expect(races).toContainText("크루 메인 대회");
    const raceItems = page.locator('[data-testid="room-hero-card-races-list"] li');
    await expect(raceItems).toHaveCount(3);
    await expect(raceItems.nth(0)).toContainText("여수해양마라톤");
    await expect(raceItems.nth(0)).toContainText("D-8");
    await expect(raceItems.nth(0)).toContainText("01.10");
    await expect(raceItems.nth(2)).toContainText("서울국제마라톤");

    // 3번에서 다음 → 다시 1번(양 끝 순환)
    await page.locator('[data-testid="room-hero-card-next"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "mileage");
    await expect(slider).toHaveAttribute("data-active-index", "1");
    // 1번에서 이전 → 반대 끝 3번(양 끝 순환)
    await page.locator('[data-testid="room-hero-card-prev"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "main-races");
    await expect(slider).toHaveAttribute("data-active-index", "3");

    // 점 인디케이터로 2번 이동
    await page.locator('[data-testid="room-hero-card-dot-2"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "attendance");
    await waitForCardTrack(page, 2);
    await page.locator('[data-testid="room-hero-card-dot-1"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "mileage");
    await waitForCardTrack(page, 1);

    // 슬라이드 안에서 가로 스와이프 → 슬라이드만 넘어가고 바깥 크루방 메뉴는 그대로(중첩 스와이프 방어)
    const gaugeCenter = await center(page.locator('[data-testid="room-hero-gauge"]'));
    await swipeTouch(page, gaugeCenter.x + 110, gaugeCenter.y, gaugeCenter.x - 110, gaugeCenter.y);
    await expect(slider).toHaveAttribute("data-active-slide", "attendance");
    await waitForCardTrack(page, 2);
    await expect(slider).toHaveAttribute("data-active-index", "2");
    await expect(swipeArea(page)).toHaveAttribute("data-active-tab", "ranking");
    expect(new URL(page.url()).searchParams.get("tab"), "바깥 메뉴는 넘어가지 않는다").toBeNull();

    // 반대 방향(오른쪽으로 밀기) → 1번 마일리지로 돌아오고 바깥 메뉴는 그대로
    const box2 = await center(page.locator('[data-testid="room-hero-card-attendance"]'));
    await swipeTouch(page, box2.x - 110, box2.y, box2.x + 110, box2.y);
    await expect(slider).toHaveAttribute("data-active-slide", "mileage");
    await waitForCardTrack(page, 1);
    await expect(swipeArea(page)).toHaveAttribute("data-active-tab", "ranking");

    await expectNoHorizontalOverflow(page, "/preview/room-swipe (크루방)");
    expectNoPageIssues(issues, "/preview/room-swipe (크루방)");
  });

  test("본문 좌우 스와이프 — 상단 메뉴 순서대로 · 양 끝 순환 · URL ?tab= · 메뉴 칩 동기화", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/preview/room-swipe", { waitUntil: "networkidle" });
    expect(res?.status(), "/preview/room-swipe HTTP 200").toBe(200);

    const area = swipeArea(page);
    await expect(area).toHaveAttribute("data-active-tab", "ranking");
    await expect(area).toHaveAttribute("data-tab-order", DEFAULT_ORDER);
    await expect(page.locator('[data-testid="crew-tab-ranking"]')).toHaveAttribute("aria-selected", "true");

    // 통계 3칸(가로 스크롤 아님) 위에서 왼쪽으로 스와이프 → 메뉴 두 번째 탭(게시판)
    const stats = await center(page.locator('[data-testid="room-hero-stats"]'));
    await swipeTouch(page, stats.x + 120, stats.y, stats.x - 120, stats.y);
    await page.waitForURL(/tab=board/);
    await expect(area).toHaveAttribute("data-active-tab", "board");
    await expect(page.locator('[data-testid="room-swipe-tab-panel"]')).toHaveAttribute("data-tab", "board");
    await expect(page.locator('[data-testid="crew-tab-board"]')).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('[data-testid="crew-tab-ranking"]')).toHaveAttribute("aria-selected", "false");

    // 게시판에서 오른쪽으로 스와이프 → 이전 메뉴(크루방)
    const panel = await center(page.locator('[data-testid="room-swipe-tab-panel"]'));
    await swipeTouch(page, panel.x - 120, panel.y + 60, panel.x + 120, panel.y + 60);
    await page.waitForURL(/tab=ranking/);
    await expect(area).toHaveAttribute("data-active-tab", "ranking");
    await expect(page.locator('[data-testid="room-hero-card-slider"]')).toBeVisible();

    // 첫 탭(크루방)에서 오른쪽으로 스와이프 → 반대 끝 마지막 메뉴(마일리지)
    const stats2 = await center(page.locator('[data-testid="room-hero-stats"]'));
    await swipeTouch(page, stats2.x - 120, stats2.y, stats2.x + 120, stats2.y);
    await page.waitForURL(/tab=mileage/);
    await expect(area).toHaveAttribute("data-active-tab", "mileage");
    await expect(page.locator('[data-testid="room-swipe-tab-panel"]')).toHaveAttribute("data-tab", "mileage");
    await expect(page.locator('[data-testid="crew-tab-mileage"]')).toHaveAttribute("aria-selected", "true");

    // 마지막 메뉴에서 왼쪽으로 스와이프 → 다시 첫 메뉴(크루방)로 순환
    const panel2 = await center(page.locator('[data-testid="room-swipe-tab-panel"]'));
    await swipeTouch(page, panel2.x + 120, panel2.y, panel2.x - 120, panel2.y);
    await page.waitForURL(/tab=ranking/);
    await expect(area).toHaveAttribute("data-active-tab", "ranking");

    // 뒤로가기 — URL·활성 메뉴가 함께 되돌아간다
    await page.goBack();
    await expect(area).toHaveAttribute("data-active-tab", "mileage");

    await expectNoHorizontalOverflow(page, "/preview/room-swipe (스와이프)");
    expectNoPageIssues(issues, "/preview/room-swipe (스와이프)");
  });

  test("저장된 메뉴 순서(?order=alt)를 스와이프가 그대로 따르고 · 메뉴 칩 클릭과 동기화된다", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/preview/room-swipe?order=alt", { waitUntil: "networkidle" });
    expect(res?.status(), "/preview/room-swipe?order=alt HTTP 200").toBe(200);

    const area = swipeArea(page);
    await expect(area).toHaveAttribute("data-tab-order", ALT_ORDER);
    await expect(area).toHaveAttribute("data-active-tab", "ranking");

    // 저장된 순서: 크루방 → 주간 훈련표 (기본 순서의 게시판이 아니다)
    const stats = await center(page.locator('[data-testid="room-hero-stats"]'));
    await swipeTouch(page, stats.x + 120, stats.y, stats.x - 120, stats.y);
    await page.waitForURL(/tab=training/);
    await expect(area).toHaveAttribute("data-active-tab", "training");
    await expect(page.locator('[data-testid="room-swipe-tab-panel"]')).toHaveAttribute("data-tab", "training");

    // 다음 스와이프 → 캘린더
    const p1 = await center(page.locator('[data-testid="room-swipe-tab-panel"]'));
    await swipeTouch(page, p1.x + 120, p1.y, p1.x - 120, p1.y);
    await page.waitForURL(/tab=calendar/);
    await expect(area).toHaveAttribute("data-active-tab", "calendar");

    // 메뉴 칩 클릭 → 같은 상태로 동기화(게시판)
    await page.locator('[data-testid="crew-tab-board"]').click();
    await page.waitForURL(/tab=board/);
    await expect(area).toHaveAttribute("data-active-tab", "board");
    await expect(page.locator('[data-testid="crew-tab-board"]')).toHaveAttribute("aria-selected", "true");

    // 게시판에서 오른쪽 스와이프 → 저장된 순서의 이전 메뉴는 챌린지
    const p2 = await center(page.locator('[data-testid="room-swipe-tab-panel"]'));
    await swipeTouch(page, p2.x - 120, p2.y + 60, p2.x + 120, p2.y + 60);
    await page.waitForURL(/tab=challenge/);
    await expect(area).toHaveAttribute("data-active-tab", "challenge");

    // 첫 메뉴(크루방)로 돌아가 오른쪽 스와이프 → 마지막 메뉴(마일리지)
    await page.locator('[data-testid="crew-tab-ranking"]').click();
    await page.waitForURL(/tab=ranking/);
    const stats2 = await center(page.locator('[data-testid="room-hero-stats"]'));
    await swipeTouch(page, stats2.x - 120, stats2.y, stats2.x + 120, stats2.y);
    await page.waitForURL(/tab=mileage/);
    await expect(area).toHaveAttribute("data-active-tab", "mileage");

    await expectNoHorizontalOverflow(page, "/preview/room-swipe?order=alt");
    expectNoPageIssues(issues, "/preview/room-swipe?order=alt");
  });

  test("안쪽 가로 스크롤 · 세로 스와이프 · 짧은 스와이프는 메뉴를 넘기지 않는다", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/preview/room-swipe?tab=board", { waitUntil: "networkidle" });
    expect(res?.status(), "/preview/room-swipe?tab=board HTTP 200").toBe(200);
    const area = swipeArea(page);
    await expect(area).toHaveAttribute("data-active-tab", "board");

    // 안쪽 가로 스크롤 스트립 위에서 왼쪽으로 스와이프 → 스트립만 스크롤, 메뉴는 그대로
    const strip = page.locator('[data-testid="preview-horizontal-strip"]');
    const stripCenter = await center(strip);
    const before = await strip.evaluate((el) => el.scrollLeft);
    expect(before).toBe(0);
    await swipeTouch(page, stripCenter.x + 110, stripCenter.y, stripCenter.x - 110, stripCenter.y);
    await expect
      .poll(async () => strip.evaluate((el) => el.scrollLeft), { message: "안쪽 가로 스트립이 스크롤된다" })
      .toBeGreaterThan(0);
    await expect(area).toHaveAttribute("data-active-tab", "board");
    expect(new URL(page.url()).searchParams.get("tab")).toBe("board");

    // 세로 스와이프(위로 밀어 스크롤) → 메뉴 전환 없음
    const heading = await center(page.locator('[data-testid="room-swipe-tab-panel"] h2'));
    await swipeTouch(page, heading.x, heading.y + 60, heading.x + 10, heading.y - 100);
    await page.waitForTimeout(250);
    await expect(area).toHaveAttribute("data-active-tab", "board");

    // 기준(56px) 미만 짧은 가로 스와이프 → 전환 없음
    await swipeTouch(page, heading.x + 30, heading.y, heading.x - 18, heading.y);
    await page.waitForTimeout(250);
    await expect(area).toHaveAttribute("data-active-tab", "board");

    // 가로로 충분히(명확히 우세) 밀면 다음 메뉴(기본 순서: 게시판 → 주간 훈련표)로 넘어간다
    //  · 게시판 패널 가운데는 안쪽 가로 스트립이라, 스트립이 아닌 제목 줄 위에서 민다
    const titleLine = await center(page.locator('[data-testid="room-swipe-tab-panel"] h2'));
    await swipeTouch(page, titleLine.x + 120, titleLine.y, titleLine.x - 120, titleLine.y);
    await page.waitForURL(/tab=training/);
    await expect(area).toHaveAttribute("data-active-tab", "training");

    await expectNoHorizontalOverflow(page, "/preview/room-swipe?tab=board");
    expectNoPageIssues(issues, "/preview/room-swipe?tab=board");
  });

  test("빈 상태 — 이달 출석 0회 · 고정된 메인 대회 없음 안내(가짜 수치 없음)", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/preview/room-swipe?empty=1", { waitUntil: "networkidle" });
    expect(res?.status(), "/preview/room-swipe?empty=1 HTTP 200").toBe(200);

    const slider = page.locator('[data-testid="room-hero-card-slider"]');
    await expect(slider).toBeVisible();

    await page.locator('[data-testid="room-hero-card-dot-2"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "attendance");
    const attendance = page.locator('[data-testid="room-hero-card-attendance"]');
    await expect(attendance).toContainText("출석");
    await expect(attendance).toContainText("0회");
    await expect(attendance).toContainText("아직 이달 출석 기록이 없어요");

    await page.locator('[data-testid="room-hero-card-dot-3"]').click();
    await expect(slider).toHaveAttribute("data-active-slide", "main-races");
    const races = page.locator('[data-testid="room-hero-card-races"]');
    await expect(races).toContainText("크루 메인 대회");
    await expect(page.locator('[data-testid="room-hero-card-races-empty"]')).toBeVisible();
    await expect(races).toContainText("아직 고정된 메인 대회가 없어요");

    await expectNoHorizontalOverflow(page, "/preview/room-swipe?empty=1");
    expectNoPageIssues(issues, "/preview/room-swipe?empty=1");
  });
});
