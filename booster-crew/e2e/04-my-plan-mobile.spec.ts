import { expect, test, type Page } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — ④ /my-plan 맞춤 훈련 390×844 모바일 E2E (결정론적 미리보기 라우트 · 실DB 0)
 *
 *  · CI(로컬 next start · VERCEL_ENV 미설정)에서만 열리는 /my-plan/preview 를 검증한다 (Vercel production 은 404).
 *  · 중복 배지 제거(D-118 · 1주차는 상단 요약에만) · 통합 근력·보강 섹션(완료 체크 위)
 *  · 주간 달력 7칸 3단 가독성(줄바꿈·겹침·가로 넘침 0) · 계획 vs 실제 매칭 배지
 *  · 근력 로테이션(오늘 이지런 / 1/1 스피드 다음날 / 1/3 LSD → 서로 다른 루틴)
 *  · 뻐근한 부위 1탭 칩 → 즉시 루틴 전환 · 근육통 심함 → 회복 루틴
 *  · 새 운동 일러스트 썸네일 + 자세 가이드 모달(실사 영상 50/50 전량) · 이럴 땐 건너뛰세요 · 영양 팁
 */

async function stubPlanApis(page: Page) {
  // 미리보기(비로그인)에서는 읽음/상태 API 가 401 이므로 네트워크 단에서 안전하게 응답한다 (쓰기 0)
  await page.route("**/api/training-plans/me/seen", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, state: "off" }) });
  });
  await page.route("**/api/training-plans/me/state", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, state: null }) });
  });
}

test.describe("/my-plan 맞춤 훈련 (390×844)", () => {
  test("상단 요약·중복 배지 제거·통합 근력 카드·계획 vs 실제·영양 팁 — 390px 넘침/에러 0 (관리자 미리보기)", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);

    const res = await page.goto("/my-plan/preview?admin=1", { waitUntil: "networkidle" });
    expect(res?.status(), "/my-plan/preview?admin=1 HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();

    // ③ 중복 배지 다이어트 — D-118 · 주차 배지는 상단 요약 카드에만, 오늘의 훈련 카드는 비운다
    await expect(page.locator('[data-testid="my-plan-dday"]')).toHaveText("D-118");
    await expect(page.locator('[data-testid="my-plan-header-week"]')).toContainText("1주차 · 기초 적응");
    const todayCard = page.locator('[data-testid="my-plan-today-card"]');
    await expect(todayCard.locator('[data-testid="my-plan-today-dday"]')).toHaveCount(0);
    await expect(todayCard).not.toContainText("D-118");
    await expect(todayCard.locator("text=1주차 · 기초 적응")).toHaveCount(0);

    // ④ 계획 vs 실제 매칭 배지 — 실제 7.66km · 계획 9km (85%) + 시간·평균 페이스
    const actualLine = page.locator('[data-testid="my-plan-today-actual-line"]');
    await expect(actualLine).toHaveText("실제 7.66km 완료 · 계획 9km (85%)");
    await expect(page.locator('[data-testid="my-plan-today-actual"]')).toContainText("45분 30초");
    await expect(page.locator('[data-testid="my-plan-today-actual"]')).toContainText("5'56\"/km");

    // ① 통합 근력·보강 카드 — 오늘의 훈련 카드 안, 완료 체크 버튼 위, 카드 1개만 (중복 박스 0)
    const card = page.locator('[data-testid="strength-routine-card-2026-12-28"]');
    await expect(card).toBeVisible();
    await expect(todayCard.locator('[data-testid^="strength-routine-card-"]')).toHaveCount(1);
    const checkBtn = page.locator('[data-testid="my-plan-today-check"]');
    const cardBox = await card.boundingBox();
    const btnBox = await checkBtn.boundingBox();
    expect(cardBox && btnBox && cardBox.y + cardBox.height <= btnBox.y + 1, "근력 카드는 완료 체크 버튼 위에 있어야 함").toBe(
      true,
    );
    // 기존 초록 자유 텍스트 박스("보강 · 근력: …")는 단독 박스로 남지 않는다
    await expect(todayCard.locator("p", { hasText: /^보강 · / })).toHaveCount(0);

    // 펼치기 → 초점 라벨 · 참고 웨이트 가이드(접힘) · 썸네일 4개 · 이럴 땐 건너뛰세요
    await page.locator('[data-testid="strength-routine-toggle-2026-12-28"]').click();
    await expect(page.locator('[data-testid="strength-routine-body-2026-12-28"]')).toBeVisible();
    await expect(page.locator('[data-testid="strength-focus-2026-12-28"]')).toContainText("이지런 날");
    await expect(page.locator('[data-testid="coach-memo-2026-12-28"]')).toContainText("참고 웨이트 가이드");
    await expect(card).toContainText("오늘의");
    await expect(card).toContainText("완료 0/4");
    await expect(page.locator('[data-testid="strength-routine-body-2026-12-28"]')).not.toContainText("피곤");
    await expect(page.locator('[data-testid="strength-caution-2026-12-28"]')).toContainText("이럴 땐 건너뛰세요");
    await expect(page.locator('[data-testid="strength-caution-2026-12-28"]')).toContainText("무릎");
    for (let i = 0; i < 4; i += 1) {
      const thumb = page.locator(`[data-testid="strength-exercise-thumb-2026-12-28-${i}"] img`);
      await expect(thumb).toBeVisible();
      await expect
        .poll(async () => thumb.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 6000 })
        .toBeGreaterThan(0);
      const src = await thumb.getAttribute("src");
      // 오늘 이지런 조합 A(공개 85종 기준): 0 한 발 카프레이즈 · 1 수건 집기 · 2 데드버그 · 3 힙 서클 — 전량 실사 영상
      //  4차 배치로 수건 집기(towel-toe-curl)까지 영상이 붙어 4종 모두 중간 프레임 poster + 「▶ 영상」 배지
      expect(src, "영상 포스터 webp 경로").toContain("/strength/videos/");
      await expect(page.locator(`[data-testid="strength-exercise-video-badge-2026-12-28-${i}"]`)).toHaveText("▶ 영상");
    }

    // ⑤ 자세 가이드 모달 — 1차 실사 영상(한 발 카프레이즈)은 <video> 즉시 자동·무한 루프 재생
    await page.locator('[data-testid="strength-exercise-2026-12-28-0"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toBeVisible();
    const video = page.locator('[data-testid="pose-video"]');
    await expect(video).toBeVisible();
    await expect(page.locator('[data-testid="pose-video-badge"]')).toContainText("실사 영상");
    await expect(video).toHaveAttribute("src", "/strength/videos/single-leg-calf-raise.mp4");
    await expect(video).toHaveAttribute("poster", "/strength/videos/single-leg-calf-raise.webp");
    const videoAttrs = await video.evaluate((el) => {
      const v = el as HTMLVideoElement;
      return { muted: v.muted, loop: v.loop, playsInline: v.playsInline, autoPlay: v.autoplay };
    });
    expect(videoAttrs).toEqual({ muted: true, loop: true, playsInline: true, autoPlay: true });
    await expect
      .poll(async () => video.evaluate((el) => (el as HTMLVideoElement).readyState), { timeout: 10000 })
      .toBeGreaterThanOrEqual(2);
    await expect
      .poll(async () => video.evaluate((el) => (el as HTMLVideoElement).currentTime), { timeout: 6000 })
      .toBeGreaterThan(0);
    await expect(page.locator('[data-testid="pose-muscle-badge"]')).toContainText("힘 들어가는 곳");
    await page.locator('[data-testid="pose-guide-close"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toHaveCount(0);

    // ⑤-b 모든 운동이 실사 영상(50/50) — 4차 배치로 영상이 붙은 수건 집기(index 1)도 영상 모달로 재생된다
    await page.locator('[data-testid="strength-exercise-2026-12-28-1"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toBeVisible();
    const towelVideo = page.locator('[data-testid="pose-video"]');
    await expect(towelVideo).toBeVisible();
    await expect(page.locator('[data-testid="pose-video-badge"]')).toContainText("실사 영상");
    await expect(towelVideo).toHaveAttribute("src", "/strength/videos/towel-toe-curl.mp4");
    await expect(towelVideo).toHaveAttribute("poster", "/strength/videos/towel-toe-curl.webp");
    await expect
      .poll(async () => towelVideo.evaluate((el) => (el as HTMLVideoElement).readyState), { timeout: 10000 })
      .toBeGreaterThanOrEqual(2);
    await expect
      .poll(async () => towelVideo.evaluate((el) => (el as HTMLVideoElement).currentTime), { timeout: 6000 })
      .toBeGreaterThan(0);
    await expect(page.locator('[data-testid="pose-muscle-badge"]')).toContainText("힘 들어가는 곳");
    await page.locator('[data-testid="pose-guide-close"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toHaveCount(0);

    // 영양 팁 — 1줄 요약 + 펼치기 근거(한국식 메뉴)
    const tip = page.locator('[data-testid="my-plan-nutrition-tip"]');
    await expect(tip).toContainText("오늘의 영양 팁");
    await expect(tip).toContainText("이지런 · 회복");
    await expect(tip).toContainText("집밥");
    await page.locator('[data-testid="my-plan-nutrition-toggle"]').click();
    await expect(page.locator('[data-testid="my-plan-nutrition-details"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-nutrition-details"]')).toContainText("보리차");

    await expectNoHorizontalOverflow(page, "/my-plan/preview");
    expectNoPageIssues(issues, "/my-plan/preview");
  });

  test("세로형 주간 달력 — 요일·날짜·유형 배지·거리·완료/실제 표시 · 💪는 진짜 근력일만 (관리자 미리보기)", async ({
    page,
  }) => {
    await stubPlanApis(page);
    await page.goto("/my-plan/preview?admin=1", { waitUntil: "networkidle" });
    const grid = page.locator('[data-testid="my-plan-week-grid"]');
    await grid.scrollIntoViewIfNeeded();
    await expect(grid).toBeVisible();

    // 주간 운동생리학 근거 1줄 (관리자만)
    await expect(page.locator('[data-testid="my-plan-week-why"]')).toContainText("기초 적응기");
    await expect(page.locator('[data-testid="my-plan-week-why"]')).toContainText("주 3회");

    const rows = grid.locator('button[data-testid^="plan-day-"]');
    await expect(rows).toHaveCount(7);
    const dates = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];
    for (const d of dates) {
      const row = page.locator(`[data-testid="plan-day-${d}"]`);
      await expect(row).toBeVisible();
      const metrics = await row.evaluate((el) => ({ w: el.clientWidth, sw: el.scrollWidth }));
      expect(metrics.sw, `${d} 행 가로 넘침 없음`).toBeLessThanOrEqual(metrics.w + 1);
    }

    // 세로 행 — 요일 · 날짜(월 바뀜 1/1) · 유형 배지 · 거리
    const mon = page.locator('[data-testid="plan-day-2026-12-28"]');
    await expect(mon).toContainText("월");
    await expect(mon).toContainText("28");
    await expect(mon).toContainText("이지런");
    await expect(mon).toContainText("9k");
    await expect(page.locator('[data-testid="plan-day-2026-12-29"]')).toContainText("휴식");
    await expect(page.locator('[data-testid="plan-day-2027-01-01"]')).toContainText("1/1");
    await expect(page.locator('[data-testid="plan-day-2027-01-03"]')).toContainText("LSD");
    await expect(page.locator('[data-testid="plan-day-2027-01-03"]')).toContainText("14k");

    // 완료 체크(퀵 체크) 버튼 7개 — 행 오른쪽에 표시
    await expect(grid.locator('button[data-testid^="plan-quickcheck-"]')).toHaveCount(7);

    // ② 48시간 규칙 — 연속 이틀 💪 0건 (월·금·일만 💪)
    const strengthFlags = {
      "2026-12-28": "1",
      "2026-12-29": "0",
      "2026-12-30": "0",
      "2026-12-31": "0",
      "2027-01-01": "1",
      "2027-01-02": "0",
      "2027-01-03": "1",
    };
    for (const [d, flag] of Object.entries(strengthFlags)) {
      await expect(page.locator(`[data-testid="plan-day-${d}"]`)).toHaveAttribute("data-strength", flag);
    }
    // ④ 실제 기록 점 — 12/28 · 1/1만
    await expect(page.locator('[data-testid="plan-day-actual-2026-12-28"]')).toBeVisible();
    await expect(page.locator('[data-testid="plan-day-actual-2027-01-01"]')).toBeVisible();
    await expect(page.locator('[data-testid="plan-day-actual-2026-12-29"]')).toHaveCount(0);

    await expectNoHorizontalOverflow(page, "주간 달력");
  });

  test("근력 로테이션 · 뻐근한 부위 1탭 전환 · 다른 세션(스피드 다음날/LSD) 선택 시 다른 루틴 (관리자 미리보기)", async ({ page }) => {
    await stubPlanApis(page);
    await page.goto("/my-plan/preview?admin=1", { waitUntil: "networkidle" });

    // 오늘(월·이지런) 루틴 펼치기
    await page.locator('[data-testid="strength-routine-toggle-2026-12-28"]').click();
    const body = page.locator('[data-testid="strength-routine-body-2026-12-28"]');
    await expect(body).toBeVisible();
    const todayText = (await body.innerText()).replace(/\s+/g, " ");

    // 뻐근한 부위: 종아리 선택 → 즉시 루틴 교체 + 이유 1줄
    await page.locator('[data-testid="sore-chip-2026-12-28-calf"]').click();
    await expect(page.locator('[data-testid="strength-why-2026-12-28"]')).toContainText("종아리 피로 반영");
    await expect(page.locator('[data-testid="strength-why-2026-12-28"]')).toContainText("바꿨어요");
    const afterCalf = await body.innerText();
    expect(afterCalf).not.toContain("카프레이즈");
    expect(afterCalf).toContain("괜찮음(자동)");

    // 근육통 심함 → 근력 자동 스킵 · 회복 루틴 (💪 아님)
    await page.locator('[data-testid="sore-chip-2026-12-28-sore_all"]').click();
    const recoveryCard = page.locator('[data-testid="strength-routine-card-2026-12-28"]');
    await expect(recoveryCard).toHaveAttribute("data-routine-kind", "recovery");
    await expect(recoveryCard).toContainText("오늘의 회복 루틴");
    await expect(recoveryCard).toContainText("근육통 심함");
    // 달력 💪 도 꺼진다
    await expect(page.locator('[data-testid="plan-day-2026-12-28"]')).toHaveAttribute("data-strength", "0");
    await expect(page.locator('[data-testid="plan-day-2026-12-28"]')).toHaveAttribute("data-actual", "1");

    // 괜찮음(자동) 으로 되돌리기
    await page.locator('[data-testid="sore-chip-2026-12-28-auto"]').click();
    await expect(page.locator('[data-testid="strength-routine-card-2026-12-28"]')).toHaveAttribute("data-routine-kind", "strength");
    await expect(page.locator('[data-testid="plan-day-2026-12-28"]')).toHaveAttribute("data-strength", "1");

    // 스피드 다음날(1/1 금) — 햄스트링·종아리 제외 · 코어·상체 위주로 바뀐 루틴
    await page.locator('[data-testid="plan-day-2027-01-01"]').click();
    const sheet = page.locator('[data-testid="my-plan-day-sheet"]');
    await expect(sheet).toBeVisible();
    const friCard = page.locator('[data-testid="strength-routine-card-2027-01-01"]');
    await expect(friCard).toBeVisible();
    await expect(page.locator('[data-testid="strength-why-2027-01-01"]')).toContainText("스피드");
    await expect(page.locator('[data-testid="strength-why-2027-01-01"]')).toContainText("코어·상체");
    const friText = await friCard.innerText();
    expect(friText).not.toContain("카프레이즈");
    // 1/1 실제 기록 비교 1줄 (계획 vs 실제)
    await expect(page.locator('[data-testid="my-plan-sheet-actual"]')).toContainText("실제 7.1km 완료");
    await expect(page.locator('[data-testid="my-plan-sheet-actual"]')).toContainText("계획 8km (89%)");
    await page.locator('[data-testid="my-plan-day-sheet-close"]').click();
    await expect(sheet).toHaveCount(0);

    // LSD 날(1/3 일) — 오늘(이지런)과 다른 초점·다른 운동 구성
    await page.locator('[data-testid="plan-day-2027-01-03"]').click();
    await expect(sheet).toBeVisible();
    const sunCard = page.locator('[data-testid="strength-routine-card-2027-01-03"]');
    await expect(sunCard).toBeVisible();
    await expect(sunCard).toContainText("LSD");
    await expect(page.locator('[data-testid="strength-caution-2027-01-03"]')).toContainText("아킬레스");
    await expect(page.locator('[data-testid="strength-why-2027-01-03"]')).toContainText("LSD");
    const sunText = (await sunCard.innerText()).replace(/\s+/g, " ");
    expect(sunText).not.toEqual(todayText);

    // 48시간 회복일(12/30 수·토) — 「오늘 근력 휴식 (근육 회복 중)」 안내
    await page.locator('[data-testid="my-plan-day-sheet-close"]').click();
    await page.locator('[data-testid="plan-day-2026-12-30"]').click();
    await expect(page.locator('[data-testid="my-plan-sheet-strength-off"]')).toContainText("오늘 근력 휴식 (근육 회복 중)");
    await expect(page.locator('[data-testid="my-plan-sheet-strength-off"]')).toContainText("스피드 전날");
    await expect(page.locator('[data-testid="my-plan-sheet-strength-off"]')).toContainText("5분 폼롤러/가동성 회복(선택)");

    await expectNoHorizontalOverflow(page, "루틴 전환");
  });
});

test("날짜 상세 시트 카드 넘김 — ‹/› 버튼 · 좌우 스와이프 · 키보드 ←/→ · 넘긴 날 데이터 전환 · 영상 object-contain (관리자 미리보기)", async ({
  page,
}) => {
  await stubPlanApis(page);
  const issues = trackPageIssues(page);
  await page.goto("/my-plan/preview?admin=1", { waitUntil: "networkidle" });

  // 12/28(월) 상세 시트 열기 — 플랜 첫날이라 ‹ 비활성, › 활성
  await page.locator('[data-testid="plan-day-2026-12-28"]').click();
  const sheet = page.locator('[data-testid="my-plan-day-sheet"]');
  await expect(sheet).toBeVisible();
  const dateLine = page.locator('[data-testid="my-plan-day-sheet-date"]');
  await expect(dateLine).toContainText("2026년 12월 28일");
  await expect(page.locator('[data-testid="my-plan-day-sheet-prev"]')).toBeDisabled();
  await expect(page.locator('[data-testid="my-plan-day-sheet-next"]')).toBeEnabled();
  await expect(page.locator('[data-testid="my-plan-day-sheet-swipe-hint"]')).toContainText("좌우 스와이프");

  // › 버튼 → 12/29(화), 시트는 닫히지 않고 내용만 카드처럼 슬라이드 전환
  await page.locator('[data-testid="my-plan-day-sheet-next"]').click();
  await expect(sheet).toBeVisible();
  await expect(dateLine).toContainText("2026년 12월 29일");
  await expect(page.locator('[data-testid="my-plan-day-sheet-content"]')).toHaveAttribute("data-slide-dir", "next");
  await expect(page.locator('[data-testid="my-plan-day-sheet-prev"]')).toBeEnabled();

  // ‹ 버튼 → 12/28(월) 복귀
  await page.locator('[data-testid="my-plan-day-sheet-prev"]').click();
  await expect(dateLine).toContainText("2026년 12월 28일");
  await expect(page.locator('[data-testid="my-plan-day-sheet-content"]')).toHaveAttribute("data-slide-dir", "prev");

  // 키보드 → / ← : 12/28 → 12/29 → 12/30
  await page.keyboard.press("ArrowRight");
  await expect(dateLine).toContainText("2026년 12월 29일");
  await page.keyboard.press("ArrowRight");
  await expect(dateLine).toContainText("2026년 12월 30일");
  await page.keyboard.press("ArrowLeft");
  await expect(dateLine).toContainText("2026년 12월 29일");

  // 좌우 스와이프(포인터 드래그) — 왼쪽으로 밀면 다음 날(12/30), 오른쪽으로 밀면 전날(12/28)
  const dragSheet = async (dx: number) => {
    const box = await sheet.boundingBox();
    const h3 = await sheet.locator("h3").first().boundingBox();
    expect(box && h3, "시트·제목 위치").toBeTruthy();
    const sx = Math.round(h3!.x + h3!.width * 0.5);
    const sy = Math.round(h3!.y + h3!.height / 2);
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + Math.sign(dx) * 24, sy, { steps: 4 });
    await page.mouse.move(sx + dx, sy, { steps: 10 });
    await page.mouse.up();
  };
  await dragSheet(-150);
  await expect(dateLine).toContainText("2026년 12월 30일");
  await dragSheet(150);
  await expect(dateLine).toContainText("2026년 12월 29일");

  // 첫날(12/28)에서 오른쪽 스와이프 → 그대로 12/28(에지 저항)
  await page.keyboard.press("ArrowLeft");
  await expect(dateLine).toContainText("2026년 12월 28일");
  await dragSheet(150);
  await expect(dateLine).toContainText("2026년 12월 28일");

  // 넘긴 날 데이터 전환 — 12/28 에서 →×4 → 1/1(금) 실제 기록 비교 1줄, ← → 12/31 목은 비교 없음
  for (let i = 0; i < 4; i += 1) await page.keyboard.press("ArrowRight");
  await expect(dateLine).toContainText("2027년 1월 1일");
  await expect(page.locator('[data-testid="my-plan-sheet-actual"]')).toContainText("실제 7.1km 완료");
  await page.keyboard.press("ArrowLeft");
  await expect(dateLine).toContainText("2026년 12월 31일");
  await expect(page.locator('[data-testid="my-plan-sheet-actual"]')).toHaveCount(0);

  // 12/28 로 돌아와 완료 체크 버튼 라벨 확인 (해당 날짜 그대로) — 실제 저장 요청은 스텁
  await page.locator('[data-testid="my-plan-day-sheet-close"]').click();
  await expect(sheet).toHaveCount(0);
  await page.locator('[data-testid="plan-day-2026-12-28"]').click();
  await expect(page.locator('[data-testid="my-plan-sheet-check"]')).toContainText("이 날 완료 체크");

  // 영상 모달 — object-contain + 밝은 슬레이트 스테이지(전신 미잘림)
  await page.locator('[data-testid="strength-exercise-2026-12-28-0"]').click();
  await expect(page.locator('[data-testid="pose-guide-modal"]')).toBeVisible();
  const video = page.locator('[data-testid="pose-video"]');
  await expect(video).toBeVisible();
  const fit = await video.evaluate((el) => {
    const v = el as HTMLVideoElement;
    const stage = el.parentElement as HTMLElement;
    return {
      objectFit: getComputedStyle(v).objectFit,
      stageBg: getComputedStyle(stage).backgroundColor,
      stageRadius: getComputedStyle(stage).borderRadius,
    };
  });
  expect(fit.objectFit, "모달 영상 object-contain").toBe("contain");
  // Tailwind v4 는 계산된 배경색을 lab()/oklab() 로 돌려줄 수 있어 흰색·투명이 아닌 밝은 슬레이트인지만 확인
  expect(fit.stageBg, "밝은 슬레이트 스테이지").not.toBe("rgba(0, 0, 0, 0)");
  expect(fit.stageBg, "순백 아님").not.toBe("rgb(255, 255, 255)");
  expect(fit.stageRadius, "둥근 스테이지").not.toBe("0px");
  // 스테이지 16:9 유지(세로 flex 압축 없음) · 「힘 들어가는 곳」 배지가 재생 버튼에 가리지 않음
  const stageBox = await page.locator('[data-testid="pose-video-stage"]').boundingBox();
  expect(stageBox && Math.abs(stageBox.width * (9 / 16) - stageBox.height), "스테이지 16:9").toBeLessThan(2);
  const badgeBox = await page.locator('[data-testid="pose-muscle-badge"]').boundingBox();
  const toggleBox = await page.locator('[data-testid="pose-play-toggle"]').boundingBox();
  expect(
    badgeBox && toggleBox && badgeBox.y + badgeBox.height <= toggleBox.y + 1,
    "힘 들어가는 곳 배지가 재생 버튼에 가리지 않음",
  ).toBe(true);
  await page.locator('[data-testid="pose-guide-close"]').click();
  await expect(page.locator('[data-testid="pose-guide-modal"]')).toHaveCount(0);

  await expectNoHorizontalOverflow(page, "날짜 카드 넘김");
  expectNoPageIssues(issues, "/my-plan/preview");
});

test("날짜 상세 시트 슬라이드 상단 고정 · 높이 일정 — 내용량이 다른 날을 넘겨도 상단 좌표·카드 높이·하단 버튼이 흔들리지 않는다 (관리자 미리보기)", async ({
  page,
}) => {
  await stubPlanApis(page);
  const issues = trackPageIssues(page);
  await page.goto("/my-plan/preview?admin=1", { waitUntil: "networkidle" });

  // 12/28(월) 상세 시트 열기 — 이 주에서 내용이 가장 긴 날(보강 루틴 펼침 + 실제 기록)
  await page.locator('[data-testid="plan-day-2026-12-28"]').click();
  const sheet = page.locator('[data-testid="my-plan-day-sheet"]');
  await expect(sheet).toBeVisible();
  const dateLine = page.locator('[data-testid="my-plan-day-sheet-date"]');
  const head = page.locator('[data-testid="my-plan-day-sheet-head"]');
  const body = page.locator('[data-testid="my-plan-day-sheet-body"]');
  const footer = page.locator('[data-testid="my-plan-day-sheet-footer"]');
  const checkBtn = page.locator('[data-testid="my-plan-sheet-check"]');
  const viewport = page.viewportSize();
  expect(viewport, "390×844 뷰포트").toBeTruthy();

  type Snapshot = {
    date: string;
    y: number;
    height: number;
    bottom: number;
    headY: number;
    footerY: number;
    checkY: number;
    scrollH: number;
    clientH: number;
  };
  const readSheet = async (date: string): Promise<Snapshot> => {
    const box = await sheet.boundingBox();
    const headBox = await head.boundingBox();
    const footerBox = await footer.boundingBox();
    const checkBox = await checkBtn.boundingBox();
    expect(box && headBox && footerBox && checkBox, `${date} 시트·헤더·푸터·버튼 좌표`).toBeTruthy();
    const scroll = await body.evaluate((el) => ({ scrollH: el.scrollHeight, clientH: el.clientHeight }));
    return {
      date,
      y: box!.y,
      height: box!.height,
      bottom: box!.y + box!.height,
      headY: headBox!.y,
      footerY: footerBox!.y,
      checkY: checkBox!.y,
      ...scroll,
    };
  };

  // 내용량이 제각각인 7일을 차례로 넘긴다 — 긴 날(12/28·1/1·1/3)과 짧은 날(휴식 12/29·1/2)이 섞여 있다
  const days: Array<{ date: string; label: string }> = [
    { date: "2026-12-28", label: "2026년 12월 28일" },
    { date: "2026-12-29", label: "2026년 12월 29일" },
    { date: "2026-12-30", label: "2026년 12월 30일" },
    { date: "2026-12-31", label: "2026년 12월 31일" },
    { date: "2027-01-01", label: "2027년 1월 1일" },
    { date: "2027-01-02", label: "2027년 1월 2일" },
    { date: "2027-01-03", label: "2027년 1월 3일" },
  ];
  const scrollYBefore = await page.evaluate(() => window.scrollY);
  const snaps: Snapshot[] = [];
  for (let i = 0; i < days.length; i += 1) {
    if (i > 0) await page.keyboard.press("ArrowRight");
    await expect(dateLine).toContainText(days[i].label);
    snaps.push(await readSheet(days[i].date));
  }

  // 핵심 — 날짜를 넘겨도 시트 상단 좌표·높이·하단 끝, 헤더·하단 액션 버튼이 1px 도 흔들리지 않는다
  const base = snaps[0];
  for (const s of snaps) {
    expect(Math.abs(s.y - base.y), `${s.date} 시트 상단 좌표 고정`).toBeLessThanOrEqual(1);
    expect(Math.abs(s.height - base.height), `${s.date} 시트 높이 일정`).toBeLessThanOrEqual(1);
    expect(Math.abs(s.bottom - viewport!.height), `${s.date} 시트 하단은 뷰포트 하단에 고정`).toBeLessThanOrEqual(1);
    expect(Math.abs(s.headY - base.headY), `${s.date} 헤더 상단 고정`).toBeLessThanOrEqual(1);
    expect(Math.abs(s.footerY - base.footerY), `${s.date} 하단 액션 바 위치 고정`).toBeLessThanOrEqual(1);
    expect(Math.abs(s.checkY - base.checkY), `${s.date} 완료 체크 버튼 위치 고정`).toBeLessThanOrEqual(1);
  }
  // 시트 높이는 뷰포트의 86%(고정 틀) — 내용이 적은 날도 틀이 찌그러지지 않는다
  expect(base.height, "시트 높이는 뷰포트의 86% 고정 틀").toBeGreaterThan(viewport!.height * 0.8);
  expect(base.height, "시트 높이는 뷰포트의 86% 고정 틀").toBeLessThan(viewport!.height);

  // 내용량 차이는 시트 크기가 아니라 안쪽 본문 스크롤이 흡수한다 — 긴 날은 스크롤, 짧은 날은 스크롤 없음
  const longDay = snaps.find((s) => s.date === "2026-12-28")!;
  const restDay = snaps.find((s) => s.date === "2026-12-29")!;
  expect(longDay.scrollH, "긴 날(12/28)은 본문이 길어 내부 스크롤").toBeGreaterThan(longDay.clientH + 100);
  expect(restDay.scrollH, "짧은 날(12/29)은 내부 스크롤 없이 틀 안에 들어옴").toBeLessThanOrEqual(restDay.clientH + 1);

  // 긴 날로 돌아와 본문을 스크롤해도 시트·헤더·하단 바는 제자리 (스크롤은 본문 안에서만)
  await page.keyboard.press("ArrowLeft");
  await expect(dateLine).toContainText("2027년 1월 2일");
  await page.keyboard.press("ArrowLeft");
  await expect(dateLine).toContainText("2027년 1월 1일");
  await page.keyboard.press("ArrowLeft");
  await expect(dateLine).toContainText("2026년 12월 31일");
  await page.keyboard.press("ArrowLeft");
  await expect(dateLine).toContainText("2026년 12월 30일");
  await page.keyboard.press("ArrowLeft");
  await expect(dateLine).toContainText("2026년 12월 29일");
  await page.keyboard.press("ArrowLeft");
  await expect(dateLine).toContainText("2026년 12월 28일");
  await body.evaluate((el) => {
    el.scrollTop = 320;
  });
  expect(await body.evaluate((el) => el.scrollTop), "본문 내부 스크롤 동작").toBeGreaterThan(100);
  const afterScroll = await readSheet("2026-12-28-scrolled");
  expect(Math.abs(afterScroll.y - base.y), "본문 스크롤 후에도 시트 상단 고정").toBeLessThanOrEqual(1);
  expect(Math.abs(afterScroll.height - base.height), "본문 스크롤 후에도 시트 높이 고정").toBeLessThanOrEqual(1);
  expect(Math.abs(afterScroll.headY - base.headY), "본문 스크롤 후에도 헤더 고정").toBeLessThanOrEqual(1);
  expect(Math.abs(afterScroll.footerY - base.footerY), "본문 스크롤 후에도 하단 액션 바 고정").toBeLessThanOrEqual(1);
  // 문서(페이지 뒤 배경)는 본문을 스크롤해도 움직이지 않는다 (배경 스크롤 잠금)
  expect(await page.evaluate(() => window.scrollY), "배경 페이지 스크롤 위치 고정").toBe(scrollYBefore);

  // 다음 날로 넘기면 본문 스크롤은 맨 위로 리셋 — 넘긴 카드도 같은 자리에서 시작한다
  await page.keyboard.press("ArrowRight");
  await expect(dateLine).toContainText("2026년 12월 29일");
  expect(await body.evaluate((el) => el.scrollTop), "날짜를 넘기면 본문 스크롤 리셋").toBe(0);
  const afterNext = await readSheet("2026-12-29-after-scroll");
  expect(Math.abs(afterNext.y - base.y), "스크롤 후 넘긴 날도 시트 상단 고정").toBeLessThanOrEqual(1);
  expect(Math.abs(afterNext.height - base.height), "스크롤 후 넘긴 날도 시트 높이 고정").toBeLessThanOrEqual(1);

  // 좌우 스와이프로도 같은 자리 — 왼쪽으로 밀어 12/30, 오른쪽으로 밀어 12/29
  const dragSheet = async (dx: number) => {
    const h3 = await sheet.locator("h3").first().boundingBox();
    expect(h3, "시트 제목 위치").toBeTruthy();
    const sx = Math.round(h3!.x + h3!.width * 0.5);
    const sy = Math.round(h3!.y + h3!.height / 2);
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + Math.sign(dx) * 24, sy, { steps: 4 });
    await page.mouse.move(sx + dx, sy, { steps: 10 });
    await page.mouse.up();
  };
  await dragSheet(-150);
  await expect(dateLine).toContainText("2026년 12월 30일");
  const afterDrag = await readSheet("2026-12-30-drag");
  expect(Math.abs(afterDrag.y - base.y), "스와이프 후에도 시트 상단 고정").toBeLessThanOrEqual(1);
  expect(Math.abs(afterDrag.height - base.height), "스와이프 후에도 시트 높이 고정").toBeLessThanOrEqual(1);

  await page.locator('[data-testid="my-plan-day-sheet-close"]').click();
  await expect(sheet).toHaveCount(0);

  await expectNoHorizontalOverflow(page, "날짜 시트 고정 높이");
  expectNoPageIssues(issues, "/my-plan/preview");
});

test("날짜 상세 시트 카드 슬라이드 — 3장 트랙(전날·현재·다음 날) · 인접 카드 비침 · 드래그 실시간 따라오기 · 임계치·플릭 전환 · 경계 저항 · reduced-motion", async ({
  page,
}) => {
  await stubPlanApis(page);
  const issues = trackPageIssues(page);
  await page.goto("/my-plan/preview", { waitUntil: "networkidle" });

  // 12/29(화) — 앞뒤로 12/28·12/30 이 있는 가운데 날
  await page.locator('[data-testid="plan-day-2026-12-29"]').click();
  const sheet = page.locator('[data-testid="my-plan-day-sheet"]');
  await expect(sheet).toBeVisible();
  const track = page.locator('[data-testid="my-plan-day-sheet-content"]');
  const activeCard = page.locator('[data-testid="my-plan-day-card-active"]');
  const peekCards = page.locator('[data-testid="my-plan-day-card-peek"]');
  const dateLine = page.locator('[data-testid="my-plan-day-sheet-date"]');

  // ① 카드 트랙 — 활성 카드 1장 + 양옆 비침 카드 2장(12/28 · 12/30)이 가로로 나란히
  await expect(activeCard).toHaveCount(1);
  await expect(peekCards).toHaveCount(2);
  await expect(activeCard).toHaveAttribute("data-day", "2026-12-29");
  const peekDays = await peekCards.evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.day));
  expect(peekDays).toEqual(["2026-12-28", "2026-12-30"]);

  // ② 카드 느낌 — 흰 배경 · 둥근 모서리 · 부드러운 그림자 · 테두리, 시트 배경은 라이트 블루 그라데이션
  const look = await activeCard.evaluate((el) => {
    const cs = getComputedStyle(el);
    const sheetEl = document.querySelector('[data-testid="my-plan-day-sheet"]') as HTMLElement;
    return {
      bg: cs.backgroundColor,
      radius: Number.parseFloat(cs.borderTopLeftRadius),
      shadow: cs.boxShadow,
      border: Number.parseFloat(cs.borderTopWidth),
      sheetBg: getComputedStyle(sheetEl).backgroundImage,
    };
  });
  expect(look.bg, "카드 흰 배경").toBe("rgb(255, 255, 255)");
  expect(look.radius, "둥근 모서리").toBeGreaterThanOrEqual(12);
  expect(look.shadow, "부드러운 그림자").not.toBe("none");
  expect(look.border, "테두리").toBeGreaterThanOrEqual(1);
  expect(look.sheetBg, "시트는 라이트 블루 그라데이션 배경").toContain("linear-gradient");

  // ③ 양옆 인접 카드가 뷰포트 좌우 여백에 살짝 비쳐 보인다
  const vp = page.locator('[data-testid="my-plan-day-sheet-viewport"]');
  const viewportBox = (await vp.boundingBox())!;
  const activeBox = (await activeCard.boundingBox())!;
  const centeredX = activeBox.x;
  const peeks = await peekCards.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { day: (el as HTMLElement).dataset.day, left: r.left, right: r.right };
    }),
  );
  const prevPeek = peeks.find((p) => p.day === "2026-12-28")!;
  const nextPeek = peeks.find((p) => p.day === "2026-12-30")!;
  expect(prevPeek.right, "이전 카드가 왼쪽 여백에 비침").toBeGreaterThan(viewportBox.x + 4);
  expect(prevPeek.right, "이전 카드는 활성 카드 왼쪽").toBeLessThanOrEqual(centeredX + 1);
  expect(nextPeek.left, "다음 카드가 오른쪽 여백에 비침").toBeLessThan(viewportBox.x + viewportBox.width - 4);
  expect(nextPeek.left, "다음 카드는 활성 카드 오른쪽").toBeGreaterThanOrEqual(centeredX + activeBox.width - 1);

  const cardX = async () => (await activeCard.boundingBox())!.x;
  const titleCenter = async () => {
    const b = (await activeCard.locator("h3").boundingBox())!;
    return { x: Math.round(b.x + b.width * 0.5), y: Math.round(b.y + b.height / 2) };
  };
  // 손가락(마우스)으로 잡고 dx 만큼 천천히(속도 낮게) 이동 — 임계치·저항 판정용
  const slowDrag = async (dx: number, hold?: () => Promise<void>) => {
    const c = await titleCenter();
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    const steps = 8;
    for (let i = 1; i <= steps; i += 1) {
      await page.mouse.move(c.x + (dx * i) / steps, c.y);
      await page.waitForTimeout(45);
      if (i === Math.floor(steps / 2) && hold) await hold();
    }
  };

  // ④ 드래그 실시간 따라오기 — 임계치 미만(45px)으로 천천히 밀면 카드가 손가락 이동량만큼 왼쪽으로 따라온다
  await slowDrag(-45, async () => {
    await expect(track).toHaveAttribute("data-slide-dragging", "1");
  });
  expect(Math.abs((await cardX()) - (centeredX - 45)), "카드가 손가락 이동량(45px)만큼 따라온다").toBeLessThanOrEqual(4);
  await page.mouse.up();
  // 임계치 미달 → 제자리로 부드럽게 복귀, 날짜 그대로
  await expect.poll(async () => Math.abs((await cardX()) - centeredX), { timeout: 3000 }).toBeLessThanOrEqual(1);
  await expect.poll(async () => track.evaluate((el) => getComputedStyle(el).transform), { timeout: 3000 }).toBe("none");
  await expect(dateLine).toContainText("2026년 12월 29일");
  await expect(track).toHaveAttribute("data-slide-dragging", "0");

  // ⑤ 임계치(카드 폭의 22% ≈ 77px) 이상 — 120px 를 밀면 다음 날 카드가 280ms ease-out 으로 넘어온다
  await slowDrag(-120);
  expect((await cardX()) - centeredX, "넘기기 전 드래그 중 카드 위치").toBeLessThan(-90);
  await page.mouse.up();
  await expect(dateLine).toContainText("2026년 12월 30일");
  await expect(activeCard).toHaveAttribute("data-day", "2026-12-30");
  await expect(track).toHaveAttribute("data-slide-dir", "next");
  // 새 카드가 가운데 자리(기준 x)에 자리 잡고, 트랙은 기준 위치로 되돌아간다
  await expect.poll(async () => Math.abs((await cardX()) - centeredX), { timeout: 3000 }).toBeLessThanOrEqual(1);
  await expect.poll(async () => track.evaluate((el) => getComputedStyle(el).transform), { timeout: 3000 }).toBe("none");
  const peekDaysAfter = await page.locator('[data-testid="my-plan-day-card-peek"]').evaluateAll((els) =>
    els.map((el) => (el as HTMLElement).dataset.day),
  );
  expect(peekDaysAfter, "넘긴 뒤 양옆 카드 — 12/29 · 12/31").toEqual(["2026-12-29", "2026-12-31"]);

  // ⑥ 빠른 플릭 — 짧게(44px)라도 빠르게 밀면 다음 날로 넘어간다
  const c6 = await titleCenter();
  await page.mouse.move(c6.x, c6.y);
  await page.mouse.down();
  await page.waitForTimeout(30);
  await page.mouse.move(c6.x - 14, c6.y);
  await page.waitForTimeout(16);
  await page.mouse.move(c6.x - 44, c6.y);
  await page.mouse.up();
  await expect(dateLine).toContainText("2026년 12월 31일");
  await expect(activeCard).toHaveAttribute("data-day", "2026-12-31");
  await expect.poll(async () => Math.abs((await cardX()) - centeredX), { timeout: 3000 }).toBeLessThanOrEqual(1);

  // ⑦ ‹ 버튼 — 같은 방향(prev) 슬라이드로 12/30 복귀
  await page.locator('[data-testid="my-plan-day-sheet-prev"]').click();
  await expect(dateLine).toContainText("2026년 12월 30일");
  await expect(track).toHaveAttribute("data-slide-dir", "prev");
  await expect.poll(async () => Math.abs((await cardX()) - centeredX), { timeout: 3000 }).toBeLessThanOrEqual(1);

  // ⑧ 첫날 경계 — 이전 카드가 없으면 오른쪽으로 당겨도 0.25배 저항 + 제자리 복귀
  await page.locator('[data-testid="my-plan-day-sheet-close"]').click();
  await expect(sheet).toHaveCount(0);
  await page.locator('[data-testid="plan-day-2026-12-28"]').click();
  await expect(activeCard).toHaveAttribute("data-day", "2026-12-28");
  await expect(page.locator('[data-testid="my-plan-day-card-peek"]')).toHaveCount(1);
  const firstCenteredX = (await activeCard.boundingBox())!.x;
  await slowDrag(120);
  const resistedDx = (await cardX()) - firstCenteredX;
  expect(resistedDx, "첫날 바깥 방향은 0.25배 저항(120px → 약 30px)").toBeGreaterThan(12);
  expect(resistedDx, "첫날 바깥 방향은 0.25배 저항(120px → 약 30px)").toBeLessThanOrEqual(45);
  await page.mouse.up();
  await expect.poll(async () => Math.abs((await cardX()) - firstCenteredX), { timeout: 3000 }).toBeLessThanOrEqual(1);
  await expect(dateLine).toContainText("2026년 12월 28일");

  // ⑨ prefers-reduced-motion: reduce — 전환 없이 즉시 카드가 바뀐다
  await page.emulateMedia({ reducedMotion: "reduce" });
  const reducedTransition = await track.evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(reducedTransition === "0s" || reducedTransition === "none").toBe(true);
  await page.locator('[data-testid="my-plan-day-sheet-next"]').click();
  await expect(dateLine).toContainText("2026년 12월 29일");
  await expect(activeCard).toHaveAttribute("data-day", "2026-12-29");
  expect(await track.evaluate((el) => getComputedStyle(el).transform), "reduced-motion 후에도 transform 없음").toBe(
    "none",
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });

  await expectNoHorizontalOverflow(page, "카드 슬라이드");
  expectNoPageIssues(issues, "/my-plan/preview 카드 슬라이드");
});

test.describe("066 주간 공개 게이트 · 월간 달력 숨김 (390×844)", () => {
  test("일반 회원 — 월간 달력 제거 · 다음 주 잠금(토요일 18:00) · 날짜 넘김/스와이프/키보드로 미공개 날짜 접근 불가", async ({
    page,
  }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    const res = await page.goto("/my-plan/preview", { waitUntil: "networkidle" });
    expect(res?.status()).toBe(200);
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();

    // ① 월간 달력 숨김 — 주간 달력 단일 표시, 월간 전환 버튼·월간 뷰 없음
    await expect(page.locator('[data-testid="my-plan-slider"]')).toHaveAttribute("data-active-slide", "week");
    await expect(page.locator('[data-testid="my-plan-slide-tab-week"]')).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('[data-testid="my-plan-slide-tab-month"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-slide-tab-guide"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-month-view"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-admin-gate-note"]')).toHaveCount(0);
    // 월간 슬라이드는 잠금 안내 — 미공개 미래 주차 날짜가 DOM 에 없다
    await page.locator('[data-testid="my-plan-slide-tab-month"]').click();
    await expect(page.locator('[data-testid="my-plan-month-locked"]')).toContainText("월간 달력은 잠겨 있어요");
    await expect(page.locator('[data-testid="my-plan-month-view"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="plan-day-2027-01-04"]')).toHaveCount(0);
    await page.locator('[data-testid="my-plan-slide-tab-week"]').click();
    await expect(page.locator('[data-testid="my-plan-slider"]')).toHaveAttribute("data-active-slide", "week");

    // ② 공개 범위 — 1주차(12/28~1/3)만 내려오고 2주차(1/4~) 날짜는 DOM 에 없다
    await expect(page.locator('[data-testid="my-plan-week-grid"] button[data-testid^="plan-day-"]')).toHaveCount(7);
    await expect(page.locator('[data-testid="plan-day-2027-01-04"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="plan-day-2027-01-10"]')).toHaveCount(0);

    // ③ 다음 주 → 버튼은 잠금 상태(토요일 저녁 공개) · 탭하면 안내 · 주차는 그대로 1주차
    const nextBtn = page.locator('[data-testid="my-plan-week-next"]');
    await expect(nextBtn).toHaveAttribute("data-locked", "1");
    await expect(nextBtn).toContainText("토요일 저녁 공개");
    await nextBtn.click();
    await expect(page.locator('[data-testid="my-plan-week-lock-notice"]')).toContainText("1월 2일 (토) 18:00");
    await expect(page.locator('[data-testid="my-plan-week-view"]')).toContainText("1주차 · 기초 적응");
    await expect(page.locator('[data-testid="plan-day-2027-01-04"]')).toHaveCount(0);

    // 잠금 카드 문구 — 다음 주 공개 시각 안내
    await expect(page.locator('[data-testid="my-plan-locked-next-title"]')).toContainText("2주차 훈련은 토요일 저녁 18:00에 공개돼요");
    await expect(page.locator('[data-testid="my-plan-locked-next-detail"]')).toContainText("1월 2일 (토) 18:00");

    // ④ 날짜 상세 시트 — 마지막 공개일(1/3)에서 › 비활성 · 키보드 → · 왼쪽 스와이프 모두 머문다
    await page.locator('[data-testid="plan-day-2027-01-03"]').click();
    const sheet = page.locator('[data-testid="my-plan-day-sheet"]');
    await expect(sheet).toBeVisible();
    const dateLine = page.locator('[data-testid="my-plan-day-sheet-date"]');
    await expect(dateLine).toContainText("2027년 1월 3일");
    await expect(page.locator('[data-testid="my-plan-day-sheet-next"]')).toBeDisabled();
    await page.keyboard.press("ArrowRight");
    await expect(dateLine).toContainText("2027년 1월 3일");
    const box = await sheet.boundingBox();
    const h3 = await sheet.locator("h3").first().boundingBox();
    expect(box && h3, "시트·제목 위치").toBeTruthy();
    const sx = Math.round(h3!.x + h3!.width * 0.5);
    const sy = Math.round(h3!.y + h3!.height / 2);
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx - 24, sy, { steps: 4 });
    await page.mouse.move(sx - 150, sy, { steps: 10 });
    await page.mouse.up();
    await expect(dateLine).toContainText("2027년 1월 3일");
    await expect(sheet).not.toContainText("1월 4일");
    await page.locator('[data-testid="my-plan-day-sheet-close"]').click();
    await expect(sheet).toHaveCount(0);

    // ⑤ URL 파라미터(?date=미공개 날짜·?week=2)로도 미공개 주차에 접근할 수 없다(페이지는 날짜 쿼리를 읽지 않고 서버가 미공개 주차를 내려보내지 않는다)
    const resQuery = await page.goto("/my-plan/preview?date=2027-01-05&week=2", { waitUntil: "networkidle" });
    expect(resQuery?.status()).toBe(200);
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-day-sheet"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="plan-day-2027-01-05"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="my-plan-week-view"]')).toContainText("1주차 · 기초 적응");

    await expectNoHorizontalOverflow(page, "회원 주간 달력 잠금");
    expectNoPageIssues(issues, "/my-plan/preview 회원");
  });

  test("관리자(?admin=1) — 월간 달력·미래 주차 전체 검수 가능", async ({ page }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    const res = await page.goto("/my-plan/preview?admin=1", { waitUntil: "networkidle" });
    expect(res?.status()).toBe(200);
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();

    // 관리자 안내 · 주간/월간 전환 · 월간 달력 보임
    await expect(page.locator('[data-testid="my-plan-admin-gate-note"]')).toContainText("회원 화면에서는 월간 달력이 숨겨지고");
    await expect(page.locator('[data-testid="my-plan-slide-tab-week"]')).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('[data-testid="my-plan-slide-tab-month"]')).toBeVisible();

    // 월간 달력 슬라이드 — 12월 → 다음 달(2027-01) 로 이동하면 미래 주차 날짜(1/4~)까지 보인다
    await page.locator('[data-testid="my-plan-slide-tab-month"]').click();
    await expect(page.locator('[data-testid="my-plan-month-view"]')).toBeVisible();
    await expect(page.locator('[data-testid="my-plan-month-view"]')).toContainText("2026년 12월");
    await page.locator('[data-testid="my-plan-month-next"]').click();
    await expect(page.locator('[data-testid="my-plan-month-view"]')).toContainText("2027년 1월");
    await expect(page.locator('[data-testid="plan-day-2027-01-04"]')).toBeVisible();

    // 주간 달력 슬라이드 복귀 → 다음 주 → 활성 → 2주차로 이동(미래 주차 열람)
    await page.locator('[data-testid="my-plan-slide-tab-week"]').click();
    await expect(page.locator('[data-testid="my-plan-week-view"]')).toBeVisible();
    const nextBtn = page.locator('[data-testid="my-plan-week-next"]');
    await expect(nextBtn).toBeEnabled();
    await expect(nextBtn).not.toHaveAttribute("data-locked", "1");
    await nextBtn.click();
    await expect(page.locator('[data-testid="my-plan-week-view"]')).toContainText("2주차");
    await expect(page.locator('[data-testid="plan-day-2027-01-04"]')).toBeVisible();

    await expectNoHorizontalOverflow(page, "관리자 월간 달력");
    expectNoPageIssues(issues, "/my-plan/preview?admin=1");
  });
});
