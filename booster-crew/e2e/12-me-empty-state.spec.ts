import { expect, test } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * /me 「러닝 기록 · 마일리지」 빈 화면 P0 회귀 방지 + ⌚ 시계 연동/파일 올리기 빈 상태 카드 390×844 E2E
 *
 *  · /preview/me-compact 는 QA 전용(프로덕션 404) 결정론 미리보기 — 실제 MeView 를 그대로 렌더한다(실DB 0).
 *  · ?crewless=1  → 무소속 회원(시계 미연동 · 러닝 기록 0건) — 실서버 crewless 분기와 같은 값
 *  · ?records=empty → 크루원이지만 시계 미연동 · 러닝 기록 0건
 *
 *  회귀 당시: 무소속 회원이 MY CARD 「마일리지」(/me?tab=logs&focus=1)로 들어오면
 *    헤더(← 러닝 기록)와 푸터 사이가 완전히 빈 흰 화면이었다.
 *  이제는 어느 조합(일반 · focus · tab=vdot/records/badges)에서도 본문이 비지 않고,
 *  기록 0건이면 「⌚ 아직 연동된 시계·러닝 기록이 없어요」 + [⌚ 시계 연동하기] + [📁 .FIT / .GPX 파일 올리기]
 *  단일 카드가 보이며 — 시계 연동 버튼은 기존 시계 연동 모달(가민 · 순토 · 코로스)을 열고,
 *  파일 올리기 버튼은 .fit/.gpx multiple 파일 선택기를 바로 연다(파일 선택 취소 — 쓰기 0).
 */

test.describe("/me 빈 화면 P0 — 무소속 · 시계 미연동 · 기록 0건 (390×844)", () => {
  test("무소속 + 마일리지(포커스 러닝 기록) — 빈 화면 대신 ⌚ 시계 연동하기 + .FIT/.GPX 카드 · 모달 · 파일 선택기", async ({
    page,
  }) => {
    const issues = trackPageIssues(page);
    const res = await page.goto("/preview/me-compact?crewless=1&focus=1&tab=logs", { waitUntil: "networkidle" });
    expect(res?.status(), "/preview/me-compact?crewless=1&focus=1&tab=logs HTTP 200").toBe(200);

    // 상단 포커스 바(← · 러닝 기록)는 그대로 — 그 아래 본문이 비어 있지 않다
    const focusBar = page.locator('[data-testid="me-focus-bar"]');
    await expect(focusBar).toBeVisible();
    await expect(focusBar).toContainText("러닝 기록");
    await expect(page.locator('[data-testid="me-focus-records"] [data-testid="training-records-section"]')).toBeVisible();

    // 빈 상태 단일 카드 — ⌚ 아이콘 · 문구 · [⌚ 시계 연동하기] · [📁 .FIT / .GPX 파일 올리기]
    const card = page.locator('[data-testid="me-watch-empty"]');
    await expect(card).toBeVisible();
    await expect(card.locator('[data-testid="me-watch-empty-icon"]')).toHaveText("⌚");
    await expect(card.locator('[data-testid="me-watch-empty-title"]')).toHaveText("아직 연동된 시계·러닝 기록이 없어요");
    const connect = card.locator('[data-testid="me-watch-empty-connect"]');
    const upload = card.locator('[data-testid="me-empty-activity-import-button"]');
    await expect(connect).toBeVisible();
    await expect(connect).toContainText("⌚");
    await expect(connect).toContainText("시계 연동하기");
    await expect(upload).toBeVisible();
    await expect(upload).toContainText(".FIT / .GPX 파일 올리기");

    // 390px 단일 카드 — 가로 넘침 0 · 시계 연동하기가 주 버튼(위) · 파일 올리기가 보조 버튼(아래) 같은 폭
    const layout = await page.evaluate(() => {
      const rect = (sel: string) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
      };
      return {
        card: rect('[data-testid="me-watch-empty"]'),
        connect: rect('[data-testid="me-watch-empty-connect"]'),
        upload: rect('[data-testid="me-empty-activity-import-button"]'),
        bar: rect('[data-testid="me-quick-actions"]'),
        records: rect('[data-testid="training-records-section"]'),
        doc: { scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth },
      };
    });
    expect(layout.doc.scrollWidth, "390px 가로 넘침 없음").toBe(layout.doc.clientWidth);
    expect(layout.card, "빈 상태 카드").not.toBeNull();
    expect(layout.connect!.width, "시계 연동하기 — 카드 안 가득 찬 주 버튼").toBeGreaterThan(240);
    expect(layout.upload!.width, "파일 올리기 — 같은 폭 보조 버튼").toBeGreaterThan(240);
    expect(Math.abs(layout.connect!.width - layout.upload!.width), "두 버튼 같은 폭").toBeLessThanOrEqual(1.5);
    expect(layout.connect!.height, "주 버튼 높이 44px").toBeGreaterThanOrEqual(42);
    expect(layout.upload!.height, "보조 버튼 높이 44px").toBeGreaterThanOrEqual(42);
    expect(layout.upload!.top, "시계 연동하기 아래에 파일 올리기").toBeGreaterThan(layout.connect!.bottom - 1);
    expect(layout.bar, "기존 신발장/월 공유 액션 바 유지").not.toBeNull();
    expect(layout.card!.top, "액션 바 아래 · 기록 카드 안").toBeGreaterThan(layout.bar!.bottom);
    await expectNoHorizontalOverflow(page, "/preview/me-compact?crewless=1&focus=1&tab=logs");

    // ① [⌚ 시계 연동하기] → 기존 시계 연동 모달(가민 · 순토 · 코로스)
    await connect.click();
    const modal = page.locator('[data-testid="watch-connect-modal"]');
    await expect(modal).toBeVisible();
    await expect(modal.locator('[data-testid="garmin-section"]')).toBeVisible();
    await expect(modal.locator('[data-testid="garmin-section"] a[href="/api/me/garmin/start"]')).toBeVisible();
    await expect(modal.locator('[data-testid="suunto-section"]')).toBeVisible();
    await expect(modal.locator('[data-testid="coros-section"]')).toBeVisible();
    await expect(modal.locator('[data-testid="watch-activity-import"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);

    // ② [📁 .FIT / .GPX 파일 올리기] → 기존 .fit/.gpx multiple 파일 선택기 바로 열림 (파일 선택 취소 — 쓰기 0)
    const input = page.locator('[data-testid="me-empty-activity-import-input"]');
    await expect(input).toHaveAttribute("accept", ".fit,.gpx");
    await expect(input).toHaveAttribute("multiple", "");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), upload.click()]);
    expect(chooser.isMultiple(), "여러 파일 동시 선택").toBe(true);
    await chooser.setFiles([]);
    await expect(page.locator('[data-testid="me-empty-activity-import-summary"]')).toHaveCount(0);

    // 빈 상태에서는 액션 바의 [파일 올리기] 칩을 중복해서 두지 않는다 (빈 카드의 보조 버튼이 업로드 담당)
    await expect(page.locator('[data-testid="me-quick-actions"] [data-testid="activity-import-button"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="monthly-share-button"]')).toBeVisible();

    expectNoPageIssues(issues, "/preview/me-compact?crewless=1&focus=1&tab=logs");
  });

  test("무소속 일반 · 포커스 VDOT · 포커스 내 뱃지 — 모든 tab/focus 조합에서 본문이 비지 않는다", async ({ page }) => {
    const issues = trackPageIssues(page);

    // 무소속 일반(/me) — 0건이면 ⌚ 빈 상태 카드
    await page.goto("/preview/me-compact?crewless=1", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="me-watch-empty"]')).toBeVisible();
    await expect(page.locator('[data-testid="me-watch-empty-title"]')).toHaveText("아직 연동된 시계·러닝 기록이 없어요");
    await expect(page.locator('[data-testid="training-records-section"]')).toBeVisible();
    await expectNoHorizontalOverflow(page, "/preview/me-compact?crewless=1");

    // 무소속 + 포커스 VDOT — VDOT 카드(미연동 안내 + ⌚ 시계 연동하기)가 보인다
    await page.goto("/preview/me-compact?crewless=1&focus=1&tab=vdot", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="me-focus-bar"]')).toContainText("VDOT · 훈련 페이스");
    await expect(page.locator('[data-testid="me-focus-vdot"] [data-testid="vdot-card"]')).toBeVisible();
    await expect(page.locator('[data-testid="vdot-watch-connect-button"]')).toBeVisible();
    await expectNoHorizontalOverflow(page, "/preview/me-compact?crewless=1&focus=1&tab=vdot");

    // 무소속 + 포커스 내 뱃지(0개) — 빈 화면 대신 안내 카드 + ⌚ 시계 연동하기
    await page.goto("/preview/me-compact?crewless=1&focus=1&tab=badges", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="me-focus-bar"]')).toContainText("내 뱃지");
    await expect(page.locator('[data-testid="me-badges-empty"]')).toBeVisible();
    await expect(page.locator('[data-testid="me-badges-empty-connect"]')).toContainText("시계 연동하기");
    await expectNoHorizontalOverflow(page, "/preview/me-compact?crewless=1&focus=1&tab=badges");

    expectNoPageIssues(issues, "무소속 /me 모든 tab/focus");
  });

  test("크루원 + 시계 미연동 · 러닝 기록 0건(포커스 러닝 기록) — 같은 ⌚ 빈 상태 카드 · 신발장/월 공유 액션 바와 나란히", async ({
    page,
  }) => {
    const issues = trackPageIssues(page);
    await page.goto("/preview/me-compact?records=empty&focus=1", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="me-focus-records"]')).toBeVisible();
    await expect(page.locator('[data-testid="me-watch-empty"]')).toBeVisible();
    await expect(page.locator('[data-testid="me-watch-empty-connect"]')).toContainText("시계 연동하기");
    await expect(page.locator('[data-testid="me-empty-activity-import-button"]')).toContainText(".FIT / .GPX 파일 올리기");
    // 기존 신발장 · 월 공유 버튼은 한 줄에 나란히 그대로
    const bar = page.locator('[data-testid="me-quick-actions"]');
    await expect(bar.locator('[data-testid="shoe-collapsed-bar"]')).toBeVisible();
    await expect(bar.locator('[data-testid="monthly-share-button"]')).toBeVisible();
    const rows = await page.evaluate(() => {
      const rect = (sel: string) => document.querySelector(sel)?.getBoundingClientRect() ?? null;
      const shoe = rect('[data-testid="shoe-collapsed-bar"]');
      const monthly = rect('[data-testid="monthly-share-button"]');
      return { shoeTop: shoe?.top ?? null, monthlyTop: monthly?.top ?? null, shoeW: shoe?.width ?? null, monthlyW: monthly?.width ?? null };
    });
    expect(rows.shoeTop, "신발장 · 월 공유 같은 줄").not.toBeNull();
    expect(Math.abs(rows.shoeTop! - rows.monthlyTop!), "같은 줄 정렬").toBeLessThanOrEqual(1);
    expect(Math.abs(rows.shoeW! - rows.monthlyW!), "2등분 폭").toBeLessThanOrEqual(1.5);
    await expectNoHorizontalOverflow(page, "/preview/me-compact?records=empty&focus=1");
    expectNoPageIssues(issues, "/preview/me-compact?records=empty&focus=1");
  });

  test("무회귀 — 기록 13건 크루원 화면은 기존 컴팩트 액션 바(신발장 · 월 공유 · 파일 올리기 3등분)와 최근 러닝 카드 그대로", async ({
    page,
  }) => {
    await page.goto("/preview/me-compact", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="me-quick-actions"]')).toBeVisible();
    await expect(page.locator('[data-testid="me-quick-actions"] [data-testid="activity-import-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="activity-import-button"]')).toContainText("파일 올리기");
    await expect(page.locator('[data-testid="records-count"]')).toHaveText("13개");
    await expect(page.locator('[data-testid="run-detail-card"]')).toBeVisible();
    await expect(page.locator('[data-testid="me-watch-empty"]')).toHaveCount(0);
    await expectNoHorizontalOverflow(page, "/preview/me-compact");
  });
});
