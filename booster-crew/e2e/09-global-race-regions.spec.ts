import { expect, test, type Page } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — 🌏 국가별(지구본 지역별) 대회 일정 · 공식 접수처 스트립 (390×844 · 읽기 전용)
 *
 *  · 지구본 쿠키(crewone_country)로 고른 국가가 대회 일정의 기본 국가 필터가 된다.
 *  · 미리 넣어 둔 정적 시드(PH·SG·MY 2027 — URL 검증 완료분)만으로 동작하므로 더미 env(실DB 없음)에서도 검사한다.
 *  · KR 은 DB 자동 동기화 대회가 없으면 "0건 폴백"(안내 + 전체 보기 버튼 + 공식 일정·접수처 스트립)을 보여준다.
 *  · 쓰기 API 는 하나도 호출하지 않는다.
 */

const AYALA_SEED_ID = "seed-PH-raceroster-ayala-philippine-marathon-2027";

async function setCountryCookie(page: Page, code: "KR" | "PH" | "SG" | "MY") {
  const baseURL = test.info().project.use.baseURL as string;
  await page.context().addCookies([{ name: "crewone_country", value: code, url: baseURL }]);
}

test.describe("국가별 대회 일정 · 공식 접수처 (390×844)", () => {
  test("KR 기본 — 0건이면 폴백 안내 + 전체(글로벌) 보기 버튼 + KR 공식 일정 스트립, 가로 넘침 0", async ({ page }) => {
    const issues = trackPageIssues(page);
    await setCountryCookie(page, "KR");

    const res = await page.goto("/lounge?tab=marathon", { waitUntil: "networkidle" });
    expect(res?.status(), "/lounge?tab=marathon HTTP 200").toBe(200);

    await expect(page.locator('[data-testid="shared-marathon-board"]')).toBeVisible();
    // 지구본 국가(KR)가 기본 선택
    await expect(page.locator('[data-testid="shared-marathon-country-KR"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="shared-marathon-country-PH"]')).toHaveAttribute("aria-pressed", "false");
    // 한국 시/도 필터는 KR 일 때 보인다
    await expect(page.locator('[data-testid="shared-marathon-region"]')).toBeVisible();

    // 공식 일정·접수처 스트립은 항상 노출 — KR 4곳 모두 새 탭 아웃링크
    const strip = page.locator('[data-testid="global-race-sources"]');
    await expect(strip).toBeVisible();
    await expect(strip).toHaveAttribute("data-country", "KR");
    for (const id of ["gorunning", "runninglife", "runningon", "toge"]) {
      const link = page.locator(`[data-testid="global-race-source-${id}"]`);
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", "noopener noreferrer");
      await expect(link).toHaveAttribute("href", /^https:\/\//);
    }

    // 실DB 가 없는 CI(더미 env)에서는 KR 대회 0건 → 0건 폴백 + 전체(글로벌) 보기 버튼
    await expect(page.locator('[data-testid="shared-marathon-country-empty"]')).toBeVisible();
    await expect(page.locator('[data-testid="shared-marathon-country-empty"]')).toContainText("한국 대회 일정이 아직 등록되지 않았어요");
    await expect(page.locator('[data-testid="shared-marathon-show-all"]')).toContainText("전체(글로벌) 대회 보기");

    await expectNoHorizontalOverflow(page, "/lounge?tab=marathon (KR)");
    expectNoPageIssues(issues, "/lounge?tab=marathon (KR)");
  });

  test("0건 폴백의 전체(글로벌) 대회 보기 — PH·SG·MY 시드 카드 + 접수 플랫폼 배지 + 공식 신청 아웃링크", async ({ page }) => {
    const issues = trackPageIssues(page);
    await setCountryCookie(page, "KR");
    await page.goto("/lounge?tab=marathon", { waitUntil: "networkidle" });

    await page.locator('[data-testid="shared-marathon-show-all"]').click();
    await expect(page.locator('[data-testid="shared-marathon-country-ALL"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="shared-marathon-country-empty"]')).toHaveCount(0);

    // 시드 대회 카드가 글로벌 목록에 보인다
    const ayalaCard = page.locator(`[data-testid="shared-marathon-event-${AYALA_SEED_ID}"]`);
    await ayalaCard.scrollIntoViewIfNeeded();
    await expect(ayalaCard).toBeVisible();
    await expect(ayalaCard).toContainText("Ayala Philippine Marathon 2027");
    await expect(ayalaCard).toContainText("공식 일정");

    // 접수 플랫폼 배지 — Race Roster
    const badge = page.locator(`[data-testid="shared-marathon-platform-${AYALA_SEED_ID}"]`);
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText("Race Roster 접수");

    // 공식 신청 아웃링크 — 새 탭 + Race Roster 접수 페이지
    const apply = ayalaCard.locator('a[href="https://raceroster.com/events/2027/167164/ayala-philippine-marathon-2027"]');
    await expect(apply).toBeVisible();
    await expect(apply).toHaveAttribute("target", "_blank");
    await expect(apply).toHaveAttribute("rel", "noopener noreferrer");
    await expect(apply).toContainText("공식 신청 ↗");

    // 시드 카드는 참여 신청 버튼이 없다(공식 접수 아웃링크만)
    await expect(ayalaCard.locator(`[data-testid="shared-marathon-toggle-${AYALA_SEED_ID}"]`)).toHaveCount(0);

    // 공식 접수처 스트립은 지구본 국가(KR) 기준 그대로 유지
    await expect(page.locator('[data-testid="global-race-sources"]')).toHaveAttribute("data-country", "KR");

    await expectNoHorizontalOverflow(page, "/lounge?tab=marathon (ALL)");
    expectNoPageIssues(issues, "/lounge?tab=marathon (ALL)");
  });

  test("PH 쿠키 — 필리핀 대회가 기본 필터 · 시/도 필터 숨김 · Race Roster 접수 배지 · PH 공식 접수처 스트립", async ({ page }) => {
    const issues = trackPageIssues(page);
    await setCountryCookie(page, "PH");

    const res = await page.goto("/lounge?tab=marathon", { waitUntil: "networkidle" });
    expect(res?.status(), "PH /lounge?tab=marathon HTTP 200").toBe(200);

    await expect(page.locator('[data-testid="shared-marathon-country-PH"]')).toHaveAttribute("aria-pressed", "true");
    // 한국 시/도 select 는 KR 전용 — 해외 국가에서는 숨김
    await expect(page.locator('[data-testid="shared-marathon-region"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="shared-marathon-country-empty"]')).toHaveCount(0);

    // PH 공식 일정·접수처 스트립 (영문 locale)
    const strip = page.locator('[data-testid="global-race-sources"]');
    await expect(strip).toHaveAttribute("data-country", "PH");
    await expect(strip).toContainText("Official calendars & entry");
    for (const id of ["pinoyfitness", "takbo", "runrio", "raceroster"]) {
      await expect(page.locator(`[data-testid="global-race-source-${id}"]`)).toBeVisible();
    }

    const ayalaCard = page.locator(`[data-testid="shared-marathon-event-${AYALA_SEED_ID}"]`);
    await ayalaCard.scrollIntoViewIfNeeded();
    await expect(ayalaCard).toBeVisible();
    await expect(page.locator(`[data-testid="shared-marathon-platform-${AYALA_SEED_ID}"]`)).toHaveText("via Race Roster");
    await expect(ayalaCard.locator('a[href^="https://raceroster.com/events/2027/"]')).toHaveAttribute("target", "_blank");

    await expectNoHorizontalOverflow(page, "PH /lounge?tab=marathon");
    expectNoPageIssues(issues, "PH /lounge?tab=marathon");
  });

  test("SG 쿠키 — 2XU 대회 + JustRunLah Connect 접수 배지 · SG 공식 접수처 스트립", async ({ page }) => {
    const issues = trackPageIssues(page);
    await setCountryCookie(page, "SG");

    await page.goto("/lounge?tab=marathon", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="shared-marathon-country-SG"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="shared-marathon-region"]')).toHaveCount(0);

    const strip = page.locator('[data-testid="global-race-sources"]');
    await expect(strip).toHaveAttribute("data-country", "SG");
    for (const id of ["justrunlah", "justrunlah-connect", "runsociety", "sihm", "2xurun"]) {
      await expect(page.locator(`[data-testid="global-race-source-${id}"]`)).toBeVisible();
    }

    const twoXu = page.locator('[data-testid="shared-marathon-event-seed-SG-justrunlah-connect-2xu-compression-run-singapore-2027"]');
    await twoXu.scrollIntoViewIfNeeded();
    await expect(twoXu).toBeVisible();
    await expect(twoXu).toContainText("2XU Compression Run Singapore 2027");
    await expect(
      page.locator('[data-testid="shared-marathon-platform-seed-SG-justrunlah-connect-2xu-compression-run-singapore-2027"]'),
    ).toHaveText("via JustRunLah Connect");
    await expect(
      twoXu.locator('a[href="https://connect.justrunlah.com/event/2xu-compression-run-singapore-2027/"]'),
    ).toHaveAttribute("target", "_blank");

    await expectNoHorizontalOverflow(page, "SG /lounge?tab=marathon");
    expectNoPageIssues(issues, "SG /lounge?tab=marathon");
  });

  test("MY 쿠키 — RaceXasia·Howei·JomRun·CheckPointSpot 접수 배지가 모두 보인다 · MY 접수처 스트립", async ({ page }) => {
    const issues = trackPageIssues(page);
    await setCountryCookie(page, "MY");

    await page.goto("/lounge?tab=marathon", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="shared-marathon-country-MY"]')).toHaveAttribute("aria-pressed", "true");

    const strip = page.locator('[data-testid="global-race-sources"]');
    await expect(strip).toHaveAttribute("data-country", "MY");
    for (const id of ["checkpointspot", "racexasia", "jomrun", "howei", "klscm"]) {
      await expect(page.locator(`[data-testid="global-race-source-${id}"]`)).toBeVisible();
    }

    // 말레이시아는 경쟁 접수처 4곳이 함께 보여야 빈틈이 없다
    const platforms = await page.locator('[data-testid^="shared-marathon-platform-"]').allTextContents();
    for (const platform of ["RaceXasia", "Howei", "JomRun", "CheckPointSpot"]) {
      expect(platforms, `MY 접수 배지: ${platform}`).toContain(`via ${platform}`);
    }

    // 접수 마감된 대회는 접수마감 상태로 표시된다 (Subang Jaya Half Marathon 2027 · 2026-12-31 마감)
    const sjhm = page.locator('[data-testid="shared-marathon-event-seed-MY-racexasia-sjhm27"]');
    await sjhm.scrollIntoViewIfNeeded();
    await expect(sjhm).toContainText("Subang Jaya Half Marathon 2027");
    await expect(sjhm).toContainText("Closed");

    await expectNoHorizontalOverflow(page, "MY /lounge?tab=marathon");
    expectNoPageIssues(issues, "MY /lounge?tab=marathon");
  });

  test("지구본 국가 변경 이벤트(crewone:country-change) — 새로고침 없이 기본 필터·소스 스트립·언어가 따라간다", async ({ page }) => {
    const issues = trackPageIssues(page);
    await setCountryCookie(page, "KR");
    await page.goto("/lounge?tab=marathon", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="shared-marathon-country-KR"]')).toHaveAttribute("aria-pressed", "true");

    // 사용자가 먼저 "전체" 칩을 눌러 둔 상태
    await page.locator('[data-testid="shared-marathon-country-ALL"]').click();
    await expect(page.locator('[data-testid="shared-marathon-country-ALL"]')).toHaveAttribute("aria-pressed", "true");

    // 지구본에서 싱가포르를 누른 것과 같은 이벤트 — 기본 필터가 SG 로 따라간다
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent("crewone:country-change", { detail: "SG" }));
    });
    await expect(page.locator('[data-testid="shared-marathon-country-SG"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="global-race-sources"]')).toHaveAttribute("data-country", "SG");
    await expect(page.locator('[data-testid="global-race-sources"]')).toContainText("Official calendars & entry");
    await expect(page.locator('[data-testid="global-race-source-justrunlah-connect"]')).toBeVisible();

    expectNoPageIssues(issues, "country-change SG");
  });

  test("?event= 딥링크 — 지구본이 KR 이어도 공유된 PH 대회의 국가로 열리고 그 카드가 강조된다", async ({ page }) => {
    const issues = trackPageIssues(page);
    await setCountryCookie(page, "KR");

    await page.goto(`/lounge?tab=marathon&event=${AYALA_SEED_ID}`, { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="shared-marathon-country-PH"]')).toHaveAttribute("aria-pressed", "true");
    const ayalaCard = page.locator(`[data-testid="shared-marathon-event-${AYALA_SEED_ID}"]`);
    await expect(ayalaCard).toBeVisible();
    await expect(ayalaCard).toHaveAttribute("data-focus", "true");

    await expectNoHorizontalOverflow(page, "deep link PH");
    expectNoPageIssues(issues, "deep link PH");
  });
});
