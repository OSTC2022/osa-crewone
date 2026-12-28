import { expect, test } from "@playwright/test";

import {
  createWriteTracker,
  expectNoPageIssues,
  expectScrolledIntoView,
  trackPageIssues,
} from "./helpers";

/**
 * 2단계 QA — ② 회원가입 폼 클라이언트 검증(무반응 금지) 390×844 모바일 E2E
 *
 *  · 회원가입 탭 전환 → 빈 폼 클릭: noValidate, 첫 누락 칸 스크롤·포커스·붉은 강조·한글 인라인 안내·버튼 위 1줄 요약
 *  · 이메일 인증 미완료 상태 클릭: `인증번호 발송` 버튼으로 스크롤·강조·안내
 *  · 실DB·실메일 보호: 가입/인증 쓰기 API 는 네트워크 단에서 차단하고, 호출 0건임을 검증한다.
 *    (인증번호 발송 버튼은 절대 클릭하지 않는다)
 */

const ERROR_BORDER_RGB = "rgb(251, 113, 133)"; // app/globals.css .field-error / .field-error-outline: #fb7185

test.describe("회원가입 검증 (390×844)", () => {
  test("회원가입 탭 전환 → 빈 폼 제출: noValidate · 첫 누락 항목 스크롤/포커스/붉은 강조 · 한글 인라인 안내 · 버튼 위 1줄 요약 · 쓰기 요청 0건", async ({
    page,
  }) => {
    const issues = trackPageIssues(page);
    const tracker = createWriteTracker(page);
    await tracker.install();

    await page.goto("/login", { waitUntil: "networkidle" });

    // ① 회원가입 탭 전환
    await page.locator("#tab-signup").click();
    await expect(page.locator("h1")).toHaveText("크루원 회원가입");
    await expect(page.locator("#tab-signup")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#tab-login")).toHaveAttribute("aria-selected", "false");
    const form = page.locator("#signup-form");
    await expect(form).toBeVisible();

    // ② 브라우저 기본 검증 말풍선을 쓰지 않고(noValidate) 앱 자체 안내를 띄운다
    await expect(form).toHaveAttribute("novalidate", "");
    await expect(page.locator("#signup-error-summary")).toHaveCount(0);

    // ③ 빈 폼 그대로 [회원가입] 클릭
    await page.locator("#signup-submit").click();

    // ④ 첫 누락 항목(아이디)으로 스크롤 · 포커스 · 붉은 강조
    const username = page.locator("#signup-username");
    const usernameError = page.locator("#signup-error-username");
    await expect(usernameError).toBeVisible();
    await expect(usernameError).toContainText("아이디를 입력해 주세요.");
    await expect(username).toHaveAttribute("aria-invalid", "true");
    await expect(username).toHaveAttribute("aria-describedby", "signup-error-username");
    await expect(username).toHaveClass(/field-error/);
    // 붉은 강조 (field-error: border #fb7185) — 테두리 색 전환(transition)이 끝날 때까지 기다렸다가 확인
    await expect
      .poll(async () => username.evaluate((el) => getComputedStyle(el).borderColor), {
        message: "첫 누락 칸 붉은 테두리",
        timeout: 3000,
      })
      .toBe(ERROR_BORDER_RGB);
    await expectScrolledIntoView(page, username, "첫 누락 항목(아이디)");
    await expect(username).toBeFocused();

    // ⑤ 모든 누락 항목에 한글 인라인 안내 표시 (빈 solo 폼 기준 9개)
    const expectedInlineErrors: Array<[string, string]> = [
      ["signup-error-username", "아이디를 입력해 주세요."],
      ["signup-error-name", "이름을 입력해 주세요."],
      ["signup-error-password", "비밀번호를 입력해 주세요. (6자 이상)"],
      ["signup-error-password2", "비밀번호를 한 번 더 입력해 주세요."],
      ["signup-error-birth6", "생년월일 앞 6자리(예: 900101)를 입력해 주세요."],
      ["signup-error-gender", "생년월일 뒷자리 1자리(성별, 1~4)를 입력해 주세요."],
      ["signup-error-phone", "연락처를 입력해 주세요."],
      ["signup-error-email", "이메일을 입력해 주세요. (필수 · 비밀번호 찾기용)"],
      ["signup-error-terms", "[필수] 이용약관 및 개인정보처리방침에 동의해 주세요."],
    ];
    for (const [testId, message] of expectedInlineErrors) {
      const el = page.locator(`[data-testid="${testId}"]`);
      await expect(el, `${testId} 인라인 안내`).toBeVisible();
      await expect(el).toContainText(message);
      expect(message, `${testId} 한글 안내`).toMatch(/[가-힣]/);
    }
    const inlineErrorCount = await form.locator('p[id^="signup-error-"]').count();
    expect(inlineErrorCount, "인라인 안내 개수 = 누락 항목 수").toBe(expectedInlineErrors.length);

    // ⑥ 제출 버튼 바로 위 1줄 요약 (항목 수와 일치)
    const summary = page.locator("#signup-error-summary");
    await expect(summary).toBeVisible();
    await expect(summary).toContainText(`확인되지 않은 항목 ${expectedInlineErrors.length}개가 있어요`);
    await expect(summary).toContainText("위 표시된 칸을 확인해 주세요");
    await expect(summary).toHaveAttribute("role", "alert");

    const summaryBox = await summary.boundingBox();
    const submitBox = await page.locator("#signup-submit").boundingBox();
    expect(summaryBox && submitBox, "요약·제출 버튼 위치 측정").toBeTruthy();
    if (summaryBox && submitBox) {
      const gap = submitBox.y - (summaryBox.y + summaryBox.height);
      expect(gap, "요약은 제출 버튼 바로 위에 붙어 있어야 함").toBeGreaterThanOrEqual(0);
      expect(gap, "요약과 제출 버튼 사이 간격은 한 줄 이내").toBeLessThanOrEqual(40);
    }

    // ⑦ 무반응 금지 + 실DB 보호: 쓰기 요청·가입/메일 API 호출 0건, 페이지 이동 없음
    expect(tracker.writes, "빈 폼 제출 시 네트워크 쓰기 요청 0건").toEqual([]);
    expect(tracker.authWrites, "가입/인증 API 호출 0건").toEqual([]);
    expect(new URL(page.url()).pathname, "페이지 이동 없음").toBe("/login");
    await expect(page.locator("#signup-form")).toBeVisible();

    expectNoPageIssues(issues, "회원가입 빈 폼 검증");
  });

  test("이메일 인증 미완료 상태 제출: [인증번호 발송] 버튼으로 스크롤·강조·안내 표시, 발송 API 호출 0건", async ({
    page,
  }) => {
    const issues = trackPageIssues(page);
    const tracker = createWriteTracker(page);
    await tracker.install();

    await page.goto("/login?tab=signup", { waitUntil: "networkidle" });
    await expect(page.locator("#tab-signup")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#signup-form")).toBeVisible();

    // ① 이메일 인증을 제외한 모든 필수 항목을 올바르게 입력 (클라이언트 입력만 — 네트워크 호출 없음)
    await page.locator("#signup-username").fill("ci_qa_runner");
    await page.locator("#signup-name").fill("품질검사");
    await page.locator("#signup-password").fill("qa1234");
    await page.locator("#signup-password2").fill("qa1234");
    await page.locator("#signup-birth6").fill("900101");
    await page.locator("#signup-gender").fill("1");
    await page.locator("#signup-phone").fill("01012345678");
    await expect(page.locator("#signup-phone"), "연락처 자동 하이픈 형식").toHaveValue("010-1234-5678");
    await page.locator("#signup-email").fill("qa-ci@example.com");
    await page.locator("#signup-agree-terms").check();
    await expect(page.locator("#signup-agree-terms")).toBeChecked();

    // 발송 버튼은 아직 한 번도 누르지 않았다
    const sendBtn = page.locator("#signup-email-send-btn");
    await expect(sendBtn).toHaveText("인증번호 발송");
    await expect(page.locator("#signup-email-code")).toHaveCount(0);

    // ② [회원가입] 클릭 → 인증번호 발송 버튼으로 스크롤 · 포커스 · 붉은 강조 · 한글 안내
    await page.locator("#signup-submit").click();

    const verifyError = page.locator("#signup-error-emailVerify");
    await expect(verifyError).toBeVisible();
    await expect(verifyError).toContainText(
      "이메일 인증을 완료해 주세요. [인증번호 발송]을 눌러 인증번호를 받아 주세요.",
    );
    await expect(sendBtn).toHaveClass(/field-error-outline/);
    await expect
      .poll(async () => sendBtn.evaluate((el) => getComputedStyle(el).borderColor), {
        message: "발송 버튼 붉은 강조",
        timeout: 3000,
      })
      .toBe(ERROR_BORDER_RGB);
    await expectScrolledIntoView(page, sendBtn, "인증번호 발송 버튼");
    await expect(sendBtn).toBeFocused();

    // ③ 이 누락 항목 1개만 안내 + 제출 버튼 위 1줄 요약
    const inlineErrors = page.locator('#signup-form p[id^="signup-error-"]');
    await expect(inlineErrors).toHaveCount(1);
    const summary = page.locator("#signup-error-summary");
    await expect(summary).toBeVisible();
    await expect(summary).toHaveText(/확인되지 않은 항목이 있어요 · 위 표시된 칸을 확인해 주세요/);

    // ④ 실제 발송·가입 호출 0건 — 발송 버튼은 여전히 "인증번호 발송" 상태 (클릭·발송 없음)
    await expect(sendBtn).toHaveText("인증번호 발송");
    await expect(sendBtn).toBeEnabled();
    await expect(page.locator("#signup-email-code")).toHaveCount(0);
    await expect(page.locator('[data-testid="signup-email-code-notice"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="signup-error-banner"]')).toHaveCount(0);
    expect(tracker.countMatching("/api/auth/send-email-code"), "인증번호 발송 API 호출 0건").toBe(0);
    expect(tracker.authWrites, "가입/인증 API 호출 0건").toEqual([]);
    expect(tracker.writes, "네트워크 쓰기 요청 0건").toEqual([]);

    expectNoPageIssues(issues, "이메일 인증 미완료 검증");
  });
});
