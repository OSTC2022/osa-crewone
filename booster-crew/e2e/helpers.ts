import { expect, type Locator, type Page } from "@playwright/test";

/**
 * 2단계 QA E2E 공용 도우미 — 390×844 모바일 브라우저에서
 *  · 콘솔 에러 · 페이지 런타임 에러 · 실패한 요청 · HTTP 4xx/5xx 를 모아 0건을 검증한다
 *  · 문서(documentElement) 가로 넘침(scrollWidth > clientWidth) 0 을 검증한다
 *  · 실DB 쓰기/메일 발송으로 이어질 수 있는 인증 API 는 네트워크 단에서 차단·기록한다
 */

export type PageIssues = {
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
  httpErrors: string[];
};

const IGNORED_CONSOLE_PATTERNS: RegExp[] = [
  // 브라우저 확장·네트워크 없는 CI 환경에서만 생길 수 있는 잡음 (현재 0건이지만 방어용)
  /Failed to load resource: the server responded with a status of 404 \(Not Found\)/,
];

export function trackPageIssues(page: Page): PageIssues {
  const issues: PageIssues = {
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
  };
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (IGNORED_CONSOLE_PATTERNS.some((re) => re.test(text))) return;
    issues.consoleErrors.push(text);
  });
  page.on("pageerror", (err) => {
    issues.pageErrors.push(err.message);
  });
  page.on("requestfailed", (req) => {
    const failure = req.failure()?.errorText ?? "failed";
    // 클라이언트 내비게이션 취소(ERR_ABORTED)는 오류가 아니다
    if (failure.includes("ERR_ABORTED")) return;
    issues.failedRequests.push(`${req.method()} ${req.url()} :: ${failure}`);
  });
  page.on("response", (res) => {
    if (res.status() >= 400) {
      issues.httpErrors.push(`HTTP ${res.status()} ${res.request().method()} ${res.url()}`);
    }
  });
  return issues;
}

/** 콘솔 에러·런타임 에러·실패 요청·HTTP 오류가 모두 0건인지 확인 */
export function expectNoPageIssues(issues: PageIssues, label: string) {
  expect(issues.pageErrors, `${label}: 페이지 런타임 에러`).toEqual([]);
  expect(issues.consoleErrors, `${label}: 콘솔 에러`).toEqual([]);
  expect(issues.failedRequests, `${label}: 실패한 네트워크 요청`).toEqual([]);
  expect(issues.httpErrors, `${label}: HTTP 4xx/5xx 응답`).toEqual([]);
}

/** 문서 전체 가로 넘침 0 (390px 뷰포트에서 scrollWidth === clientWidth)
 *  · 페이지 안의 가로 스크롤 컨테이너·장식(overflow-hidden) 은 문서 폭을 넘기지 않는다. */
export async function expectNoHorizontalOverflow(page: Page, label: string) {
  type Metrics = { scrollWidth: number; clientWidth: number; innerWidth: number; ok: boolean };
  const read = () =>
    page.evaluate((): Metrics => {
      const de = document.documentElement;
      const scrollWidth = de.scrollWidth;
      const clientWidth = de.clientWidth;
      const innerWidth = window.innerWidth;
      return { scrollWidth, clientWidth, innerWidth, ok: clientWidth === 390 && scrollWidth <= clientWidth };
    });
  await expect
    .poll(async () => (await read()).ok, { message: `${label}: 390px 가로 넘침 0`, timeout: 5000 })
    .toBe(true);
  const metrics = await read();
  expect(metrics.clientWidth, `${label}: 뷰포트 폭은 390px`).toBe(390);
  expect(metrics.scrollWidth, `${label}: 문서 가로 넘침 없음`).toBeLessThanOrEqual(390);
}

/** 요소가 현재 390×844 뷰포트 안(화면에 보이는 영역)으로 스크롤됐는지 기다렸다가 확인 */
export async function expectScrolledIntoView(page: Page, locator: Locator, label: string) {
  await expect
    .poll(
      async () => {
        const box = await locator.boundingBox();
        const vp = page.viewportSize();
        if (!box || !vp) return false;
        return box.y >= -1 && box.y + box.height <= vp.height + 1;
      },
      { message: `${label}: 390×844 뷰포트 안으로 스크롤되어야 함`, timeout: 6000 },
    )
    .toBe(true);
}

/**
 * 실DB 쓰기·인증 메일 발송으로 이어지는 가입/인증 API 를 네트워크 단에서 차단하고 기록한다.
 * (E2E 는 읽기 전용 클라이언트 검증만 한다 — 어떤 경우에도 실제 회원 생성·메일 발송 0건)
 */
export const AUTH_WRITE_PATTERNS = [
  "**/api/auth/signup*",
  "**/api/auth/send-email-code*",
  "**/api/auth/verify-email-code*",
  "**/api/auth/join*",
  "**/api/auth/create-crew*",
  "**/api/auth/login*",
  "**/api/auth/forgot-password*",
  "**/api/auth/reset-password*",
];

export type WriteTracker = {
  /** 모든 쓰기 메서드(POST/PUT/PATCH/DELETE) 요청 — 발생하면 실패 */
  writes: string[];
  /** 인증 쓰기 API 로 향한 요청(차단 전 기록) — 0건이어야 함 */
  authWrites: string[];
  /** 특정 경로 호출 횟수 확인용 */
  countMatching: (fragment: string) => number;
  /** 차단 핸들러 설치 */
  install: () => Promise<void>;
};

export function createWriteTracker(page: Page): WriteTracker {
  const writes: string[] = [];
  const authWrites: string[] = [];

  page.on("request", (req) => {
    const method = req.method().toUpperCase();
    if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
      writes.push(`${method} ${req.url()}`);
    }
  });

  return {
    writes,
    authWrites,
    countMatching: (fragment: string) => authWrites.filter((w) => w.includes(fragment)).length,
    install: async () => {
      for (const pattern of AUTH_WRITE_PATTERNS) {
        await page.route(pattern, async (route) => {
          const req = route.request();
          authWrites.push(`${req.method()} ${req.url()}`);
          await route.abort();
        });
      }
    },
  };
}

/** /my-plan 상단 통합 컴팩트 카드가 접혀 있으면 펼친다(펼침 영역이 보일 때까지) */
export async function expandMyPlanHero(page: Page) {
  const toggle = page.locator('[data-testid="my-plan-hero-toggle"]');
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  await expect(page.locator('[data-testid="my-plan-hero-expanded"]')).toBeVisible();
}
