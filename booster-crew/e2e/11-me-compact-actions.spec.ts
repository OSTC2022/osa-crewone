import { expect, test } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — ⑪ /me 「내 훈련 러닝 기록」 상단 컴팩트 액션 바 390×844 모바일 E2E
 *
 *  · /preview/me-compact 는 QA 전용(프로덕션 404) 결정론 미리보기 — 실제 MeView 를 그대로 렌더한다(실DB 0).
 *  · 세로 3줄(신발장 접힘 바 · 월 공유 배너 · .FIT/.GPX 올리기 바)이던 액션 영역이
 *    카드 최상단 가로 한 줄 3등분 버튼 [👟 신발장 5] [📅 월 공유] [📁 파일 올리기] 로 바뀐 것을 검증한다.
 *  · ① 신발장 탭 → 기존 신발장 패널 펼침/접기  ② 월 공유 탭 → 기존 월 마일리지 공유 모달
 *    ③ 파일 올리기 탭 → 기존 .fit/.gpx multiple 파일 선택기 바로 열림 (파일 선택 취소 — 쓰기 0)
 *  · 타이틀 · 공개/비공개 토글 · 기록 개수 배지 · 최근 러닝 카드 그대로 유지
 */

type Box = { top: number; bottom: number; left: number; right: number; width: number; height: number };

async function readBarLayout(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const ids = ["shoe-collapsed-bar", "monthly-share-button", "activity-import-button"] as const;
    const rect = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
    };
    const row = document.querySelector('[data-testid="me-quick-actions"]');
    const heading = Array.from(document.querySelectorAll('[data-testid="training-records-section"] h2')).find((h) =>
      (h.textContent ?? "").includes("내 훈련 러닝 기록"),
    );
    return {
      buttons: ids.map((id) => rect(document.querySelector(`[data-testid="${id}"]`))),
      row: rect(row),
      heading: rect(heading ?? null),
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
}

test.describe("/me 상단 컴팩트 액션 바 (390×844)", () => {
  test("신발장 · 월 공유 · 파일 올리기 가로 한 줄 3등분 — 390px 넘침/에러 0 · 기존 기능 3종 보존", async ({ page }) => {
    const issues = trackPageIssues(page);

    const res = await page.goto("/preview/me-compact", { waitUntil: "networkidle" });
    expect(res?.status(), "/preview/me-compact HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="me-quick-actions"]')).toBeVisible();

    const shoe = page.locator('[data-testid="shoe-collapsed-bar"]');
    const monthly = page.locator('[data-testid="monthly-share-button"]');
    const upload = page.locator('[data-testid="activity-import-button"]');
    await expect(shoe).toBeVisible();
    await expect(monthly).toBeVisible();
    await expect(upload).toBeVisible();

    // ── 한 줄 정렬 · 3등분 폭 · 압축 높이 (액션 영역 = 38px 한 줄, 타이틀 위) ──
    const layout = await readBarLayout(page);
    const [shoeBox, monthlyBox, uploadBox] = layout.buttons as Array<Box | null>;
    expect(shoeBox, "신발장 버튼").not.toBeNull();
    expect(monthlyBox, "월 공유 버튼").not.toBeNull();
    expect(uploadBox, "파일 올리기 버튼").not.toBeNull();
    const boxes = [shoeBox!, monthlyBox!, uploadBox!];
    const topSpread = Math.max(...boxes.map((b) => b.top)) - Math.min(...boxes.map((b) => b.top));
    const bottomSpread = Math.max(...boxes.map((b) => b.bottom)) - Math.min(...boxes.map((b) => b.bottom));
    expect(topSpread, "세 버튼이 같은 줄(상단 정렬)").toBeLessThanOrEqual(1);
    expect(bottomSpread, "세 버튼이 같은 줄(하단 정렬)").toBeLessThanOrEqual(1);
    for (const b of boxes) {
      expect(b.height, "컴팩트 버튼 높이 38px 한 줄").toBeGreaterThanOrEqual(36);
      expect(b.height, "컴팩트 버튼 높이 38px 한 줄").toBeLessThanOrEqual(40);
    }
    const widthSpread = Math.max(...boxes.map((b) => b.width)) - Math.min(...boxes.map((b) => b.width));
    expect(widthSpread, "3등분(같은 폭)").toBeLessThanOrEqual(1.5);
    expect(layout.row!, "그리드 전체가 한 줄 높이").not.toBeNull();
    expect(layout.row!.height, "액션 바 세로 높이 = 한 줄").toBeLessThanOrEqual(40);
    expect(layout.heading, "내 훈련 러닝 기록 타이틀").not.toBeNull();
    expect(layout.heading!.top, "액션 바가 타이틀 위에 컴팩트하게").toBeGreaterThan(layout.row!.bottom);
    expect(layout.heading!.top - layout.row!.bottom, "바와 타이틀 사이 간격 ≤ 20px").toBeLessThanOrEqual(20);

    // ── 버튼 문구 · 신발 켤레 수 배지 ──
    await expect(shoe).toContainText("신발장");
    await expect(page.locator('[data-testid="shoe-collapsed-count"]')).toHaveText("5");
    await expect(monthly).toContainText("월 공유");
    await expect(upload).toContainText("파일 올리기");
    // .fit/.gpx 안내는 aria-label · title 로 유지
    await expect(upload).toHaveAttribute("aria-label", /\.FIT \/ \.GPX 올리기.*20개까지/);
    await expect(shoe).toHaveAttribute("aria-label", /내 신발장 5켤레 · 기본 ASICS Superblast 3 59\.6km/);
    await expect(monthly).toHaveAttribute("aria-label", /월 마일리지 공유 — 10\.08km · 1회 · 46m/);

    // ── 기존 영역 그대로: 타이틀 · 공개/비공개 토글 · 개수 배지 · 최근 러닝 카드 ──
    await expect(page.locator('[data-testid="training-records-section"] h2', { hasText: "내 훈련 러닝 기록" })).toBeVisible();
    await expect(page.locator('[data-testid="records-visibility-toggle"]')).toBeVisible();
    await expect(page.locator('[data-testid="records-visibility-public"]')).toBeVisible();
    await expect(page.locator('[data-testid="records-visibility-private"]')).toBeVisible();
    await expect(page.locator('[data-testid="records-count"]')).toHaveText("13개");
    await expect(page.locator('[data-testid="run-detail-card"]')).toBeVisible();
    // 예전 세로 3줄의 흔적(카드 안 별도 업로드 바 · 월 공유 배너 문구) 없음
    await expect(page.getByText("최대 10MB · 한 번에 20개까지")).toHaveCount(0);
    await expect(page.getByText("2027년 1월 10.08km · 1회 · 46m")).toHaveCount(0);

    await expectNoHorizontalOverflow(page, "/preview/me-compact");
    expectNoPageIssues(issues, "/preview/me-compact");

    // ── ① [👟 신발장] 탭 → 기존 신발장 패널 펼침 (추가·목록 그대로) → 접기 ──
    await expect(shoe).toHaveAttribute("aria-expanded", "false");
    await shoe.click();
    await expect(shoe).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator('[data-testid="shoe-closet"]')).toBeVisible();
    await expect(page.locator('[data-testid="shoe-add-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="shoe-list-active"]')).toBeVisible();
    await expect(page.locator(`[data-testid="shoe-card-preview-shoe-1"]`)).toBeVisible();
    // 패널은 액션 바 바로 아래 · 타이틀은 그 아래로 밀린다
    const opened = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="me-quick-actions"]')!.getBoundingClientRect();
      const panel = document.querySelector('[data-testid="shoe-closet"]')!.getBoundingClientRect();
      // 신발장 패널이 열리면 기록 섹션 안에 신발장 h2(👟 내 신발장)가 먼저 생기므로 텍스트로 찾는다
      const heading = Array.from(document.querySelectorAll('[data-testid="training-records-section"] h2')).find((h) =>
        (h.textContent ?? "").includes("내 훈련 러닝 기록"),
      ) as HTMLElement | undefined;
      const headingRect = heading ? heading.getBoundingClientRect() : null;
      return { gap: panel.top - bar.bottom, headingBelowPanel: headingRect ? headingRect.top >= panel.bottom : false };
    });
    expect(opened.gap, "신발장 패널은 액션 바 바로 아래").toBeGreaterThanOrEqual(0);
    expect(opened.gap, "신발장 패널은 액션 바 바로 아래").toBeLessThanOrEqual(20);
    expect(opened.headingBelowPanel, "펼친 패널 아래에 러닝 기록 타이틀").toBe(true);
    await expectNoHorizontalOverflow(page, "/preview/me-compact 신발장 펼침");
    // 접기 (패널 헤더의 '접기' 버튼 → 다시 컴팩트 한 줄만)
    await page.locator('[data-testid="shoe-collapse-button"]').click();
    await expect(page.locator('[data-testid="shoe-closet"]')).toHaveCount(0);
    await expect(shoe).toHaveAttribute("aria-expanded", "false");

    // ── ② [📅 월 공유] 탭 → 기존 월 마일리지 공유 모달 ──
    await monthly.click();
    await expect(page.locator('[data-testid="monthly-share-modal"]')).toBeVisible();
    await expect(page.locator('[data-testid="monthly-share-dialog"]')).toBeVisible();
    await page.locator('[data-testid="monthly-share-close"]').click();
    await expect(page.locator('[data-testid="monthly-share-modal"]')).toHaveCount(0);

    // ── ③ [📁 파일 올리기] 탭 → 기존 .fit/.gpx multiple 파일 선택기 바로 열림 ──
    const input = page.locator('[data-testid="activity-import-input"]');
    await expect(input).toHaveAttribute("accept", ".fit,.gpx");
    await expect(input).toHaveAttribute("multiple", "");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), upload.click()]);
    expect(chooser.isMultiple(), "여러 파일 동시 선택").toBe(true);
    // 파일을 고르지 않고 닫는다 — 업로드 요청 0 (실DB 쓰기 0)
    await chooser.setFiles([]);
    await expect(page.locator('[data-testid="activity-import-summary"]')).toHaveCount(0);
  });

  test("신발장 0켤레 — 버튼은 그대로(배지 없음) · 탭하면 빈 신발장 안내 + 첫 신발 추가", async ({ page }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/preview/me-compact?shoes=empty", { waitUntil: "networkidle" });
    expect(res?.status(), "/preview/me-compact?shoes=empty HTTP 200").toBe(200);

    const shoe = page.locator('[data-testid="shoe-collapsed-bar"]');
    await expect(shoe).toBeVisible();
    await expect(page.locator('[data-testid="monthly-share-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="activity-import-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="shoe-collapsed-count"]')).toHaveCount(0);
    await expect(shoe).toHaveAttribute("aria-label", /아직 등록한 러닝화가 없어요/);

    const layout = await readBarLayout(page);
    const topSpread =
      Math.max(...layout.buttons.map((b) => b!.top)) - Math.min(...layout.buttons.map((b) => b!.top));
    expect(topSpread, "빈 신발장도 같은 한 줄").toBeLessThanOrEqual(1);

    await shoe.click();
    await expect(page.locator('[data-testid="shoe-empty"]')).toBeVisible();
    await expect(page.locator('[data-testid="shoe-empty-add"]')).toBeVisible();
    await expectNoHorizontalOverflow(page, "/preview/me-compact?shoes=empty 신발장 펼침");
    expectNoPageIssues(issues, "/preview/me-compact?shoes=empty");
  });

  test("파일 올리기 칩 — 파일을 고르면 기존 업로드 흐름(진행·결과 요약)이 그리드 아래 전체 폭으로 펼침", async ({ page }) => {
    // 실DB 쓰기 0 — 업로드 API 는 네트워크 단에서 가로채 가짜 성공 응답을 준다
    await page.route("**/api/activities/import", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          summary: { total: 1, success: 1, duplicate: 0, failed: 0 },
          results: [{ fileName: "preview-run.gpx", status: "success", activityDate: "2026-12-31", distanceKm: 5.02 }],
        }),
      });
    });

    await page.goto("/preview/me-compact", { waitUntil: "networkidle" });
    const upload = page.locator('[data-testid="activity-import-button"]');
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), upload.click()]);
    await chooser.setFiles({ name: "preview-run.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from("<gpx></gpx>") });

    const summary = page.locator('[data-testid="activity-import-summary"]');
    await expect(summary).toBeVisible();
    await expect(summary).toHaveAttribute("data-success", "1");
    await expect(page.locator('[data-testid="activity-import-result-0"]')).toContainText("preview-run.gpx");
    await expect(page.locator('[data-testid="activity-import-result-0"]')).toContainText("5.02km");
    // 결과는 버튼과 같은 그리드의 아래 전체 폭(col-span-full) — 액션 버튼 줄은 그대로 한 줄 38px
    const layout = await readBarLayout(page);
    const summaryBox = await summary.boundingBox();
    expect(summaryBox, "결과 요약 박스").not.toBeNull();
    expect(Math.round(summaryBox!.width), "그리드 전체 폭").toBe(Math.round(layout.row!.width));
    const buttonBottom = Math.max(...layout.buttons.map((b) => b!.bottom));
    expect(summaryBox!.y, "결과는 버튼 줄 아래").toBeGreaterThanOrEqual(buttonBottom - 1);
    for (const b of layout.buttons) expect(b!.height, "버튼 줄은 그대로 한 줄").toBeLessThanOrEqual(40);
    await expectNoHorizontalOverflow(page, "업로드 결과 표시");
  });

  test("포커스 모드(?focus=1) — 러닝 기록 카드 상단에 같은 한 줄 · VDOT 카드에는 액션 바 없음", async ({ page }) => {
    await page.goto("/preview/me-compact?focus=1", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="me-focus-records"]')).toBeVisible();
    await expect(page.locator('[data-testid="me-quick-actions"]')).toBeVisible();
    await expect(page.locator('[data-testid="me-quick-actions"] [data-testid="shoe-collapsed-bar"]')).toBeVisible();
    await expectNoHorizontalOverflow(page, "포커스 모드");

    await page.goto("/preview/me-compact?tab=vdot", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="me-tab-vdot"]')).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('[data-testid="me-quick-actions"]')).toHaveCount(0);
  });
});
