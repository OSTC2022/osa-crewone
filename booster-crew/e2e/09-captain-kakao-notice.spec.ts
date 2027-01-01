import { expect, test } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — 💬 크루장 첫 3초 카톡 공지 CTA (390×844 · 결정론적 미리보기 라우트 · 실DB 0)
 *
 *  · /preview/captain-kakao-notice 는 QA 전용(프로덕션 404) 라우트 — 실크루·실회원 데이터 없음
 *  · 공개 공유 OFF: [💬 이번 주 정기런 카톡 공지] 1탭 →
 *      POST /api/crew/calendar-share(기존 공개 공유 API · 네트워크 단 가짜 응답) → 공유 ON
 *      → 카톡 공지 문구 + /cal/{token}?date=… 1탭 링크가 클립보드에 복사 · 두 줄 토스트
 *  · 공개 공유 ON: 가벼운 [💬 카톡 공지 복사] 한 줄 — 새 토큰 요청 없이(네트워크 0) 바로 복사
 *  · 일반 크루원(member): 크루장 CTA 미노출
 */

const SHARE_TOKEN = "e2ecaptaintoken0123456789ab";
/** 미리보기 페이지가 ON 상태에 미리 넣어 두는 토큰(/preview/captain-kakao-notice PREVIEW_TOKEN) */
const PREVIEW_TOKEN = "previewtoken0123456789abcdef";
const CREW_ID = "preview-crew-1";

test.describe("💬 크루장 첫 3초 카톡 공지 CTA (390×844)", () => {
  test("공개 공유 OFF → 1탭으로 ON + 카톡 공지 문구·/cal 링크 복사 + 두 줄 토스트", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const issues = trackPageIssues(page);
    const sharePosts: unknown[] = [];
    await page.route("**/api/crew/calendar-share*", async (route) => {
      const req = route.request();
      if (req.method() !== "POST") return route.continue();
      sharePosts.push(req.postDataJSON());
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          enabled: true,
          share: { token: SHARE_TOKEN, path: `/cal/${SHARE_TOKEN}`, createdAt: "2027-01-01T00:00:00.000Z", rsvpEnabled: true },
        }),
      });
    });

    const res = await page.goto("/preview/captain-kakao-notice?state=off", { waitUntil: "networkidle" });
    expect(res?.status(), "미리보기 HTTP 200").toBe(200);

    const cta = page.locator('[data-testid="captain-kakao-notice-cta"]');
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute("data-state", "off");
    const button = page.locator('[data-testid="captain-kakao-notice-button"]');
    await expect(button).toHaveText("💬 이번 주 정기런 카톡 공지");
    await expect(cta).toContainText("이번 주 정기런 카톡 공지");
    await expect(cta).toContainText("공개 캘린더가 켜지고 안내 문구·링크가 복사돼요");
    await expectNoHorizontalOverflow(page, "크루장 CTA OFF");

    await button.click();

    // 1탭 → 공개 공유 ON 상태로 전환 + 기존 공개 공유 API 1회 호출
    await expect(cta).toHaveAttribute("data-state", "on");
    await expect(page.locator('[data-testid="captain-kakao-notice-copy"]')).toBeVisible();
    await expect(cta).toContainText("공개 캘린더 켜짐");
    expect(sharePosts).toHaveLength(1);
    expect(sharePosts[0]).toEqual({ crewId: CREW_ID });

    // 완료 토스트 — 줄바꿈 2줄 그대로
    const toast = page.locator('[data-testid="captain-kakao-notice-toast"]');
    await expect(toast).toBeVisible();
    await expect(toast).toHaveAttribute("data-toast-tone", "ok");
    expect(await toast.innerText()).toBe("✅ 공개 캘린더 ON · 카톡 공지 복사 완료\n카톡방에 붙여넣기만 하면 돼요");

    // 클립보드 — 실제 정기런 데이터 + /cal/{token} 1탭 링크가 한 문구에
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("🏃 데모 러닝크루 정기런");
    expect(copied).toContain("📅 1월 2일 (토) 07:00");
    expect(copied).toContain("📍 오산 호수공원");
    expect(copied).toContain("🎯 10km · 5'30\"/km");
    expect(copied).toContain("🙋 지금 12명 참석 중");
    expect(copied).toContain(`/cal/${SHARE_TOKEN}?month=2027-01&date=2027-01-02`);
    expect(copied).toContain("이름만 남기면 참석 체크 완료");
    expect(copied.trim().endsWith(`/cal/${SHARE_TOKEN}?month=2027-01&date=2027-01-02`)).toBe(true);

    await expectNoHorizontalOverflow(page, "크루장 CTA ON");
    await expectNoPageIssues(issues, "크루장 CTA OFF→ON");
  });

  test("공개 공유 ON → 가벼운 복사 버튼 한 줄 · 네트워크 없이 바로 복사", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const issues = trackPageIssues(page);
    const shareRequests: string[] = [];
    await page.route("**/api/crew/calendar-share*", async (route) => {
      shareRequests.push(`${route.request().method()} ${route.request().url()}`);
      await route.abort();
    });

    await page.goto("/preview/captain-kakao-notice?state=on", { waitUntil: "networkidle" });

    const cta = page.locator('[data-testid="captain-kakao-notice-cta"]');
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute("data-state", "on");
    await expect(page.locator('[data-testid="captain-kakao-notice-button"]')).toHaveCount(0);
    const copyBtn = page.locator('[data-testid="captain-kakao-notice-copy"]');
    await expect(copyBtn).toHaveText("💬 카톡 공지 복사");
    await expect(cta).toContainText("공개 캘린더 켜짐");
    await expectNoHorizontalOverflow(page, "크루장 CTA ON");

    await copyBtn.click();
    const toast = page.locator('[data-testid="captain-kakao-notice-toast"]');
    await expect(toast).toBeVisible();
    expect(await toast.innerText()).toBe("✅ 카톡 공지 복사 완료\n카톡방에 붙여넣기만 하면 돼요");

    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("🏃 데모 러닝크루 정기런");
    // 이미 받은 토큰(PREVIEW_TOKEN)을 그대로 재사용 — 새 토큰을 만들지 않는다
    expect(copied).toContain(`/cal/${PREVIEW_TOKEN}?month=2027-01&date=2027-01-02`);
    expect(shareRequests, "이미 켜진 상태 복사는 공유 API 를 다시 부르지 않는다").toEqual([]);
    await expect(cta).toHaveAttribute("data-state", "on");
    await expectNoPageIssues(issues, "크루장 CTA ON 복사");
  });

  test("일반 크루원(member) → 크루장 CTA 미노출", async ({ page }) => {
    const issues = trackPageIssues(page);
    await page.goto("/preview/captain-kakao-notice?state=member", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="captain-notice-member-note"]')).toBeVisible();
    await expect(page.locator('[data-testid="captain-kakao-notice-cta"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="captain-kakao-notice-button"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="captain-kakao-notice-copy"]')).toHaveCount(0);
    await expect(page.getByText("이번 주 정기런 카톡 공지")).toHaveCount(0);
    await expectNoHorizontalOverflow(page, "일반 크루원");
    await expectNoPageIssues(issues, "일반 크루원");
  });
});
