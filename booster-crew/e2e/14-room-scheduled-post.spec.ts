import { expect, test } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * ⏰ 크루방 공지·게시물 예약 발행 390×844 E2E
 *
 *  · /preview/room-scheduled 는 QA 전용(프로덕션 404) 결정론 미리보기 — 실제 컴포넌트
 *    (PostForm · RoomBoardList · RoomPostAdminActions)를 그대로 렌더한다(실DB 0).
 *  · ?view=form  : 크루장·운영진 글쓰기 — 예약 발행 토글 ON · 날짜·시간 선택기(KST) · 과거 시각 거부
 *  · ?view=board : 크루장·운영진 게시판 — `⏰ 예약됨 · 1월 5일 (화) 09:00` 배지·`🚀 지금 발행` 메뉴
 */

test.describe("크루방 예약 발행 (390×844)", () => {
  test("운영진 글쓰기 — 예약 발행 토글 ON · KST 날짜·시간 선택기 · 과거 시각은 거부한다", async ({ page }) => {
    const issues = trackPageIssues(page);
    const writes: string[] = [];
    page.on("request", (req) => {
      if (req.method() === "POST") writes.push(req.url());
    });
    const res = await page.goto("/preview/room-scheduled?view=form", { waitUntil: "networkidle" });
    expect(res?.status(), "/preview/room-scheduled?view=form HTTP 200").toBe(200);

    // 운영진에게만 보이는 예약 발행 영역 — 토글 ON · 날짜·시간 선택기 노출
    const box = page.locator('[data-testid="post-schedule-box"]');
    await expect(box).toBeVisible();
    const toggle = page.locator('[data-testid="post-schedule-toggle"]');
    await expect(toggle).toBeChecked();
    const input = page.locator('[data-testid="post-scheduled-at"]');
    await expect(input).toBeVisible();
    await expect(input).toHaveAttribute("type", "datetime-local");
    await expect(input).toHaveValue("2027-01-05T09:00");
    await expect(page.locator('[data-testid="post-schedule-preview"]')).toContainText("1월 5일 (화) 09:00");
    await expect(page.locator('[data-testid="post-form-submit"]')).toContainText("예약 발행");

    // 토글 OFF → 날짜·시간 선택기 숨김, 다시 ON → 기본값(지금부터 1시간 뒤)으로 채워진다
    await toggle.uncheck();
    await expect(input).toHaveCount(0);
    await expect(page.locator('[data-testid="post-form-submit"]')).toContainText("글 올리기");
    await toggle.check();
    await expect(input).toBeVisible();
    await expect(input).not.toHaveValue("");

    // 과거 시각으로 저장 시도 → "미래 시간을 선택해 주세요" 안내, 서버 요청 0건
    await input.fill("2020-01-01T09:00");
    await page.locator('[data-testid="post-form-submit"]').click();
    await expect(page.locator('[data-testid="post-form-error"]')).toContainText("미래 시간을 선택해 주세요");
    expect(writes, "과거 예약 시각은 서버로 보내지 않는다").toEqual([]);
    expect(new URL(page.url()).pathname, "페이지 이동 없음").toBe("/preview/room-scheduled");

    await expectNoHorizontalOverflow(page, "/preview/room-scheduled?view=form");
    expectNoPageIssues(issues, "/preview/room-scheduled?view=form");
  });

  test("운영진 게시판 — 예약됨 배지가 상단에 보이고 ⋯ 메뉴에 지금 발행이 있다", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/preview/room-scheduled?view=board", { waitUntil: "networkidle" });
    expect(res?.status(), "/preview/room-scheduled?view=board HTTP 200").toBe(200);

    // 예약 대기 글 2건 — `⏰ 예약됨 · 1월 5일 (화) 09:00` 배지 (데스크톱 표·모바일 목록이 함께 렌더되므로 :visible)
    const badges = page.locator('[data-testid="room-post-scheduled-preview-scheduled-notice"]:visible');
    await expect(badges).toBeVisible();
    await expect(badges).toHaveText("⏰ 예약됨 · 1월 5일 (화) 09:00");
    await expect(page.locator('[data-testid="room-post-scheduled-preview-scheduled-free"]:visible')).toHaveText(
      "⏰ 예약됨 · 1월 5일 (화) 09:00",
    );

    // 예약 대기 글이 고정·일반 글보다 위에 온다
    const scheduledY = await page.locator('[data-testid="room-post-preview-scheduled-notice"]:visible').boundingBox();
    const pinnedY = await page.locator('[data-testid="room-post-preview-pinned"]:visible').boundingBox();
    const regularY = await page.locator('[data-testid="room-post-preview-free"]:visible').boundingBox();
    expect(scheduledY && pinnedY && regularY).toBeTruthy();
    expect(scheduledY!.y).toBeLessThan(pinnedY!.y);
    expect(pinnedY!.y).toBeLessThan(regularY!.y);
    await expect(page.locator('[data-testid="room-post-preview-scheduled-notice"]:visible')).toHaveAttribute(
      "data-scheduled",
      "true",
    );

    // ⋯ 메뉴 — 예약 대기 글에는 `🚀 지금 발행` 이 보인다
    await page.locator('[data-testid="room-manage-m-menu-preview-scheduled-notice"]').click();
    await expect(page.locator('[data-testid="room-manage-m-publish-preview-scheduled-notice"]')).toBeVisible();
    await expect(page.locator('[data-testid="room-manage-m-publish-preview-scheduled-notice"]')).toContainText(
      "지금 발행",
    );
    await page.keyboard.press("Escape");

    await expectNoHorizontalOverflow(page, "/preview/room-scheduled?view=board");
    expectNoPageIssues(issues, "/preview/room-scheduled?view=board");
  });
});
