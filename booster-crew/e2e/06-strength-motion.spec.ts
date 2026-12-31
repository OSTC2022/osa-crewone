import { expect, test, type Download, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 3D 모션 — 저장본 서버 반영 · 자세 가이드 모달 3D 재생 (390×844)
 *
 *  · /strength/studio?preview=admin&exercise=single-leg-hip-thrust
 *      - 한발 힙쓰러스트 프리셋(4 키프레임)이 열리고 3D 뷰어(canvas)가 뜬다
 *      - 관절 각도를 고치면 「● 저장 안 됨」 → 💾 저장(PATCH /api/strength/motions, 관리자 전용) →
 *        응답의 클립으로 「저장됨」 배지·전 회원 반영 안내(🟢 live note) 즉시 갱신
 *      - 🗑 저장된 모션 삭제(2단계 확인 · DELETE) → 기본 프리셋으로 복귀
 *  · /strength?preview=admin&motion=single-leg-hip-thrust (서버 저장값 = QA 픽스처)
 *      - 보관함 카드 「🧊 3D」 배지 · 모달은 저장된 3D 모션을 먼저 재생(실사 영상 아님)
 *      - 「🧊 3D 모션 | 🎬 실사 영상」 토글 → 원본 mp4 재생 → 3D 모션 복귀 · 재생/일시정지 동작
 *      - 관리자 「↺ 3D 모션 해제」(DELETE) → 모달·카드가 실사 영상 기본값으로 되돌아감
 *  · /my-plan/preview?motion=plank (일반 회원)
 *      - 루틴의 플랭크 모달이 3D 모션을 먼저 재생 · 실사 영상 토글 · 관리자 버튼(해제·글 수정)은 안 보임
 *  · /api/strength/motions — 비로그인 쓰기는 401 로 거절 (실DB 0 — E2E 는 PATCH/DELETE 응답만 가로챈다)
 *  · 저장된 3D 모션이 없는 운동은 기존처럼 실사 영상이 기본값(전환 토글 없음)
 */

async function stubPlanApis(page: Page) {
  await page.route("**/api/training-plans/me/seen", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, state: "off" }) });
  });
  await page.route("**/api/training-plans/me/state", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, state: null }) });
  });
}

test.describe("3D 모션 저장본 → 자세 가이드 모달 반영 (390×844)", () => {
  test("3D 모션 스튜디오 — 한발 힙쓰러스트 저장(PATCH) → 전 회원 반영 상태 → 삭제(DELETE) → 기본 프리셋 복귀", async ({
    page,
  }) => {
    const issues = trackPageIssues(page);
    const patchBodies: Array<{ exerciseId?: string; clip?: { exerciseId?: string; keyframes?: Array<{ pose: { joints: Record<string, number[]> } }> } }> = [];
    let deleteCount = 0;
    await page.route("**/api/strength/motions*", async (route) => {
      const req = route.request();
      if (req.method() === "PATCH") {
        const body = JSON.parse(req.postData() ?? "{}");
        patchBodies.push(body);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, exerciseId: body.exerciseId, clip: body.clip }),
        });
        return;
      }
      if (req.method() === "DELETE") {
        deleteCount += 1;
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, exerciseId: "single-leg-hip-thrust" }) });
        return;
      }
      await route.continue();
    });

    const res = await page.goto("/strength/studio?preview=admin&exercise=single-leg-hip-thrust", { waitUntil: "networkidle" });
    expect(res?.status(), "/strength/studio HTTP 200").toBe(200);
    await expect(page.locator('[data-testid="motion-studio"]')).toBeVisible();
    await page.waitForSelector('[data-testid="motion-viewer-card"] canvas', { timeout: 20000 });

    // 한발 힙쓰러스트 프리셋 — 4 키프레임 · 아직 저장 전
    await expect(page.locator('[data-testid="motion-viewer-exercise"]')).toHaveText("한발 힙쓰러스트");
    await expect(page.locator('[data-testid="motion-viewer-card"]')).toContainText("4 키프레임 · 4초 루프");
    await page.locator('[data-testid="motion-tab-keyframe"]').click();
    await expect(page.locator('[data-testid="motion-kf-list"] button')).toHaveCount(4);
    await page.locator('[data-testid="motion-tab-save"]').click();
    await expect(page.locator('[data-testid="motion-saved-badge"]')).toHaveText("기본 프리셋 (아직 저장 전)");
    await expect(page.locator('[data-testid="motion-live-note"]')).toHaveCount(0);

    // 관절 각도 수정(왼쪽 어깨 X −65.3 → 55) → 저장 안 됨 → 저장(PATCH)
    await page.locator('[data-testid="motion-tab-joint"]').click();
    await page.locator('[data-testid="motion-joint-chip-leftShoulder"]').click();
    await page.locator('[data-testid="motion-rot-num-x"]').fill("55");
    await page.locator('[data-testid="motion-tab-save"]').click();
    await expect(page.locator('[data-testid="motion-saved-badge"]')).toHaveText("● 저장 안 됨");
    await page.locator('[data-testid="motion-save-btn"]').click();

    await expect.poll(() => patchBodies.length).toBe(1);
    const body = patchBodies[0];
    expect(body.exerciseId).toBe("single-leg-hip-thrust");
    expect(body.clip?.exerciseId).toBe("single-leg-hip-thrust");
    expect(body.clip?.keyframes?.length).toBe(4);
    expect(body.clip?.keyframes?.[0].pose.joints.leftShoulder).toEqual([55, -65.1, -16.2]);
    // 양팔은 가슴 앞 X자 교차 각도(프리셋 수정값 유지) — 손목 로컬 회전 0
    expect(body.clip?.keyframes?.[0].pose.joints.leftWrist).toEqual([0, 0, 0]);

    // 저장 즉시 — 배지 · 전 회원 반영 상태 · live note
    await expect(page.locator('[data-testid="motion-saved-badge"]')).toContainText("저장됨");
    await expect(page.locator('[data-testid="motion-status"]')).toContainText("모든 회원의 자세 가이드에 3D 모션으로 바로 보여요");
    await expect(page.locator('[data-testid="motion-live-note"]')).toBeVisible();
    await expect(page.locator('[data-testid="motion-live-note"]')).toContainText("모든 회원의 자세 가이드 모달");

    // 삭제 — 2단계 확인 → DELETE 1회 → 기본 프리셋 복귀
    await page.locator('[data-testid="motion-delete-btn"]').click();
    await expect(page.locator('[data-testid="motion-delete-btn"]')).toContainText("정말 삭제할까요");
    expect(deleteCount).toBe(0);
    await page.locator('[data-testid="motion-delete-btn"]').click();
    await expect.poll(() => deleteCount).toBe(1);
    await expect(page.locator('[data-testid="motion-saved-badge"]')).toHaveText("기본 프리셋 (아직 저장 전)");
    await expect(page.locator('[data-testid="motion-live-note"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="motion-status"]')).toContainText("실사 영상으로 돌아가");

    await expectNoHorizontalOverflow(page, "3D 모션 스튜디오");
    expectNoPageIssues(issues, "/strength/studio?preview=admin");
  });

  test("관리자 보관함 모달 — 저장된 3D 모션 먼저 재생 · 실사 영상 전환 · 재생/일시정지 · 3D 모션 해제(DELETE)", async ({
    page,
  }) => {
    const issues = trackPageIssues(page);
    let deleteCount = 0;
    await page.route("**/api/strength/motions*", async (route) => {
      const req = route.request();
      if (req.method() === "DELETE") {
        deleteCount += 1;
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, exerciseId: "single-leg-hip-thrust" }) });
        return;
      }
      await route.continue();
    });

    await page.goto("/strength?preview=admin&motion=single-leg-hip-thrust", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="strength-library-view"]')).toBeVisible();
    // 저장된 3D 모션이 있는 카드 — 「🧊 3D」 배지 (전체 67종 목록 그대로 · 카드 넘기기 검증을 위해 검색은 나중에)
    const hipCard = page.locator('[data-testid="strength-library-card-single-leg-hip-thrust"]');
    await hipCard.scrollIntoViewIfNeeded();
    await expect(page.locator('[data-testid="strength-library-3d-badge-single-leg-hip-thrust"]')).toHaveText("🧊 3D");
    // 다른 운동 카드에는 배지가 없다
    await expect(page.locator('[data-testid^="strength-library-3d-badge-"]')).toHaveCount(1);

    await page.locator('[data-testid="strength-library-open-single-leg-hip-thrust"]').click();
    const modal = page.locator('[data-testid="pose-guide-modal"]');
    await expect(modal).toBeVisible();
    // 모달은 실사 영상이 아니라 저장된 3D 모션을 먼저 보여 준다
    await expect(page.locator('[data-testid="pose-motion-badge"]')).toHaveText("🧊 3D 모션 · 자동 반복");
    await expect(page.locator('[data-testid="pose-motion-caption"]')).toContainText("3D 자세 모션");
    await page.waitForSelector('[data-testid="pose-motion-stage"] canvas', { timeout: 20000 });
    await expect(page.locator('[data-testid="pose-video"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="pose-video-badge"]')).toHaveCount(0);
    // 전환 토글 — 3D 모션 선택 상태 · 실사 영상 버튼
    await expect(page.locator('[data-testid="pose-media-toggle-motion"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="pose-media-toggle-video"]')).toHaveText("🎬 실사 영상");
    await expect(page.locator('[data-testid="pose-media-toggle-video"]')).toHaveAttribute("aria-pressed", "false");
    // 3D 뷰어는 읽기 전용(카드 스와이프 방해 0) — 캔버스가 포인터를 받지 않는다
    const canvasPointerEvents = await page
      .locator('[data-testid="pose-motion-stage"] canvas')
      .evaluate((el) => (el as HTMLCanvasElement).style.pointerEvents);
    expect(canvasPointerEvents).toBe("none");

    // 재생 / 일시정지 (3D 모션)
    const playBtn = page.locator('[data-testid="pose-play-toggle"]');
    await expect(playBtn).toContainText("일시정지");
    await expect(playBtn).toHaveAttribute("aria-pressed", "true");
    await playBtn.click();
    await expect(playBtn).toContainText("재생");
    await expect(playBtn).toHaveAttribute("aria-pressed", "false");
    await playBtn.click();
    await expect(playBtn).toContainText("일시정지");

    // 「🎬 실사 영상」으로 전환 → 원본 mp4 재생
    await page.locator('[data-testid="pose-media-toggle-video"]').click();
    const video = page.locator('[data-testid="pose-video"]');
    await expect(video).toBeVisible();
    await expect(video).toHaveAttribute("src", "/strength/videos/single-leg-hip-thrust.mp4");
    await expect(video).toHaveAttribute("poster", "/strength/videos/single-leg-hip-thrust.webp");
    await expect(page.locator('[data-testid="pose-video-badge"]')).toContainText("실사 영상");
    await expect(page.locator('[data-testid="pose-motion-stage"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="pose-media-toggle-video"]')).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => video.evaluate((el) => (el as HTMLVideoElement).readyState), { timeout: 10000 }).toBeGreaterThanOrEqual(2);
    await expect.poll(async () => video.evaluate((el) => (el as HTMLVideoElement).currentTime), { timeout: 6000 }).toBeGreaterThan(0);
    // 실사 영상 일시정지 → 정지 확인
    await playBtn.click();
    await expect(playBtn).toHaveAttribute("aria-pressed", "false");
    await expect.poll(async () => video.evaluate((el) => (el as HTMLVideoElement).paused)).toBe(true);

    // 다시 「🧊 3D 모션」 — 3D 스테이지 복귀
    await page.locator('[data-testid="pose-media-toggle-motion"]').click();
    await page.waitForSelector('[data-testid="pose-motion-stage"] canvas', { timeout: 20000 });
    await expect(page.locator('[data-testid="pose-motion-badge"]')).toHaveText("🧊 3D 모션 · 자동 반복");
    await expect(page.locator('[data-testid="pose-video"]')).toHaveCount(0);

    // 카드 넘김 — 저장된 3D 모션이 없는 다음 운동은 실사 영상 그대로 · 전환 토글 없음
    await page.locator('[data-testid="pose-next-btn"]').click();
    await expect(page.locator('[data-testid="pose-guide-name"]')).not.toContainText("한발 힙쓰러스트");
    await expect(page.locator('[data-testid="pose-media-toggle"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="pose-video"]')).toBeVisible();
    await expect(page.locator('[data-testid="pose-video-badge"]')).toContainText("실사 영상");
    // 이전으로 돌아오면 다시 3D 모션
    await page.locator('[data-testid="pose-prev-btn"]').click();
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("한발 힙쓰러스트");
    await page.waitForSelector('[data-testid="pose-motion-stage"] canvas', { timeout: 20000 });

    // 관리자 — 「↺ 3D 모션 해제」 → DELETE → 모달이 실사 영상 기본값으로 돌아간다
    await expect(page.locator('[data-testid="pose-motion-reset"]')).toBeVisible();
    await page.locator('[data-testid="pose-motion-reset"]').click();
    await expect.poll(() => deleteCount).toBe(1);
    await expect(page.locator('[data-testid="pose-video"]')).toBeVisible();
    await expect(page.locator('[data-testid="pose-video"]')).toHaveAttribute("src", "/strength/videos/single-leg-hip-thrust.mp4");
    await expect(page.locator('[data-testid="pose-video-badge"]')).toContainText("실사 영상");
    await expect(page.locator('[data-testid="pose-media-toggle"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="pose-motion-reset"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="pose-guide-saved-toast"]')).toContainText("3D 모션을 해제하고 실사 영상으로 되돌렸어요");

    // 모달을 닫으면 보관함 카드의 「🧊 3D」 배지도 사라진다
    await page.locator('[data-testid="pose-guide-close"]').click();
    await expect(modal).toHaveCount(0);
    await expect(page.locator('[data-testid="strength-library-3d-badge-single-leg-hip-thrust"]')).toHaveCount(0);

    // 저장된 3D 모션이 없는 운동은 기존처럼 실사 영상만 (전환 토글 없음)
    await page.locator('[data-testid="strength-library-search"]').fill("월싯");
    await page.locator('[data-testid="strength-library-open-wall-sit"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toBeVisible();
    await expect(page.locator('[data-testid="pose-video"]')).toHaveAttribute("src", "/strength/videos/wall-sit.mp4");
    await expect(page.locator('[data-testid="pose-media-toggle"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="pose-motion-reset"]')).toHaveCount(0);
    await page.locator('[data-testid="pose-guide-close"]').click();

    await expectNoHorizontalOverflow(page, "보관함 3D 모션 모달");
    expectNoPageIssues(issues, "/strength?preview=admin&motion=single-leg-hip-thrust");
  });

  test("일반 회원 /my-plan/preview — 루틴 모달이 저장된 3D 모션을 먼저 재생 · 실사 영상 전환 · 관리자 도구 비노출", async ({
    page,
  }) => {
    await stubPlanApis(page);
    const issues = trackPageIssues(page);
    await page.goto("/my-plan/preview?motion=plank", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="my-plan-view"]')).toBeVisible();

    // 2027-01-01 루틴(공개 85종 조합) — 클램쉘 · 플랭크 업다운 · 발목 돌리기 · 플랭크(3D 모션 저장본)
    await page.locator('[data-testid="plan-day-2027-01-01"]').click();
    const sheet = page.locator('[data-testid="my-plan-day-sheet"]');
    await expect(sheet).toBeVisible();
    await sheet.locator('[data-testid="strength-exercise-2027-01-01-3"]').click();
    const modal = page.locator('[data-testid="pose-guide-modal"]');
    await expect(modal).toBeVisible();
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("플랭크");

    // 3D 모션 먼저 재생 — 실사 영상 아님 · 관리자 버튼 없음
    await expect(page.locator('[data-testid="pose-motion-badge"]')).toHaveText("🧊 3D 모션 · 자동 반복");
    await page.waitForSelector('[data-testid="pose-motion-stage"] canvas', { timeout: 20000 });
    await expect(page.locator('[data-testid="pose-video"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="pose-guide-edit-btn"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="pose-motion-reset"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="pose-studio-link"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="pose-media-toggle-motion"]')).toHaveAttribute("aria-pressed", "true");

    // 3D 모션 재생/일시정지
    const playBtn = page.locator('[data-testid="pose-play-toggle"]');
    await playBtn.click();
    await expect(playBtn).toHaveAttribute("aria-pressed", "false");
    await expect(playBtn).toContainText("재생");
    await playBtn.click();
    await expect(playBtn).toContainText("일시정지");

    // 「🎬 실사 영상」 전환 → 플랭크 원본 mp4 재생
    await page.locator('[data-testid="pose-media-toggle-video"]').click();
    const video = page.locator('[data-testid="pose-video"]');
    await expect(video).toBeVisible();
    await expect(video).toHaveAttribute("src", "/strength/videos/plank.mp4");
    await expect(page.locator('[data-testid="pose-video-badge"]')).toContainText("실사 영상");
    await expect.poll(async () => video.evaluate((el) => (el as HTMLVideoElement).readyState), { timeout: 10000 }).toBeGreaterThanOrEqual(2);
    await expect.poll(async () => video.evaluate((el) => (el as HTMLVideoElement).currentTime), { timeout: 6000 }).toBeGreaterThan(0);
    // 다시 3D 모션
    await page.locator('[data-testid="pose-media-toggle-motion"]').click();
    await page.waitForSelector('[data-testid="pose-motion-stage"] canvas', { timeout: 20000 });
    await expect(page.locator('[data-testid="pose-motion-badge"]')).toHaveText("🧊 3D 모션 · 자동 반복");

    // 모달을 닫고 카드를 넘어가면 — 저장된 3D 모션이 없는 운동은 실사 영상 그대로
    await page.locator('[data-testid="pose-guide-close"]').click();
    await expect(modal).toHaveCount(0);
    await sheet.locator('[data-testid="strength-exercise-2027-01-01-0"]').click();
    await expect(page.locator('[data-testid="pose-guide-modal"]')).toBeVisible();
    await expect(page.locator('[data-testid="pose-guide-name"]')).toContainText("클램쉘");
    await expect(page.locator('[data-testid="pose-video"]')).toBeVisible();
    await expect(page.locator('[data-testid="pose-video-badge"]')).toContainText("실사 영상");
    await expect(page.locator('[data-testid="pose-media-toggle"]')).toHaveCount(0);
    await page.locator('[data-testid="pose-guide-close"]').click();

    await expectNoHorizontalOverflow(page, "일반 회원 3D 모션 모달");
    expectNoPageIssues(issues, "/my-plan/preview?motion=plank");
  });

  test("실사 재현 3컷 저장 — 참조 시트·개별 3컷 PNG + manifest JSON 다운로드 · 원래 재생 상태 복원", async ({ page }) => {
    const issues = trackPageIssues(page);
    const downloads: Download[] = [];
    page.on("download", (d) => downloads.push(d));

    const res = await page.goto("/strength/studio?preview=admin&exercise=single-leg-hip-thrust", { waitUntil: "networkidle" });
    expect(res?.status(), "/strength/studio HTTP 200").toBe(200);
    await page.waitForSelector('[data-testid="motion-viewer-card"] canvas', { timeout: 20000 });
    await page.locator('[data-testid="motion-tab-save"]').click();

    // 버튼은 저장 영역에 있고, 기존 1루프 영상·JSON 내보내기와 나란히 있다
    const btn = page.locator('[data-testid="motion-export-ref-btn"]');
    await expect(btn).toBeVisible();
    await expect(btn).toContainText("실사 재현 3컷 저장");
    await expect(page.locator('[data-testid="motion-record-btn"]')).toBeVisible();
    await expect(page.locator('[data-testid="motion-export-json"]')).toBeVisible();
    // 누르기 전에는 재생 중
    const playBtn = page.locator('[data-testid="motion-play-toggle"]');
    await expect(playBtn).toHaveAttribute("aria-pressed", "true");

    await btn.click();

    // 완료 안내(진행 패널 → 완료 문구 · 저장 파일 목록)와 루루에게 전달할 요청 문구
    const status = page.locator('[data-testid="motion-ref-export-status"]');
    await expect(status).toHaveAttribute("data-phase", "done", { timeout: 20000 });
    await expect(page.locator('[data-testid="motion-ref-export-message"]')).toContainText(
      "실사 재현용 3컷 + 참조 시트 + manifest JSON 저장 완료",
    );
    await expect(page.locator('[data-testid="motion-ref-export-message"]')).toContainText(
      "방금 수정한 한발 힙쓰러스트 실사로 바꿔줘",
    );
    await expect(page.locator('[data-testid="motion-ref-export-files"]')).toContainText("single-leg-hip-thrust-ref-sheet.png");
    await expect(page.locator('[data-testid="motion-status"]')).toContainText("실사 재현용 3컷");

    // 다운로드 5개 — 합성 시트 · 개별 3컷 PNG · manifest JSON
    const expectedNames = [
      "single-leg-hip-thrust-ref-sheet.png",
      "single-leg-hip-thrust-ref-start.png",
      "single-leg-hip-thrust-ref-peak.png",
      "single-leg-hip-thrust-ref-end.png",
      "single-leg-hip-thrust-ref-manifest.json",
    ];
    await expect
      .poll(() => new Set(downloads.map((d) => d.suggestedFilename())).size, { timeout: 15000 })
      .toBe(expectedNames.length);
    const byName = new Map(downloads.map((d) => [d.suggestedFilename(), d]));
    for (const name of expectedNames) expect(byName.has(name), `${name} 다운로드`).toBe(true);

    const buffers = new Map<string, Buffer>();
    for (const name of expectedNames) buffers.set(name, readFileSync((await byName.get(name)!.path())!));
    // PNG 4장은 PNG 시그니처로 시작하고, 합성 시트는 낱개 컷보다 3컷 폭(3배) 만큼 넓다
    const pngSig = "89504e470d0a1a0a";
    for (const name of expectedNames.slice(0, 4)) {
      const buf = buffers.get(name)!;
      expect(buf.subarray(0, 8).toString("hex"), `${name} PNG 시그니처`).toBe(pngSig);
      expect(buf.length, `${name} 크기`).toBeGreaterThan(1000);
    }
    const sheetBuf = buffers.get(expectedNames[0])!;
    const startBuf = buffers.get(expectedNames[1])!;
    const sheetW = sheetBuf.readUInt32BE(16);
    const sheetH = sheetBuf.readUInt32BE(20);
    const cellW = startBuf.readUInt32BE(16);
    const cellH = startBuf.readUInt32BE(20);
    expect(sheetW, "시트 너비 = 3컷 + 간격 + 여백").toBeGreaterThan(cellW * 3);
    expect(sheetH, "시트 높이 = 헤더 + 컷 + 라벨").toBeGreaterThan(cellH);

    const manifest = JSON.parse(buffers.get(expectedNames[4])!.toString("utf8"));
    expect(manifest.kind).toBe("crewone-strength-live-action-reference");
    expect(manifest.exerciseId).toBe("single-leg-hip-thrust");
    expect(manifest.exerciseName).toBe("한발 힙쓰러스트");
    expect(manifest.duration).toBe(4);
    expect(manifest.keyframes).toHaveLength(4);
    expect(manifest.cuts.map((c: { id: string }) => c.id)).toEqual(["start", "peak", "end"]);
    expect(manifest.cuts.map((c: { file: string }) => c.file)).toEqual(expectedNames.slice(1, 4));
    expect(manifest.sheet.file).toBe(expectedNames[0]);
    expect(manifest.files.manifest).toBe(expectedNames[4]);
    expect(manifest.camera.label).toBe("3/4 사선");
    expect(Object.keys(manifest.cuts[1].pose.joints)).toHaveLength(17);
    expect(manifest.liveActionGuide.assistantRequest).toBe("방금 수정한 한발 힙쓰러스트 실사로 바꿔줘");

    // 누르기 전 재생 중이었으므로 저장이 끝나면 다시 재생 상태로 돌아온다
    await expect(playBtn).toHaveAttribute("aria-pressed", "true");
    // 완료 안내는 모션을 편집하면 사라진다
    await page.locator('[data-testid="motion-tab-joint"]').click();
    await page.locator('[data-testid="motion-joint-chip-leftShoulder"]').click();
    await page.locator('[data-testid="motion-rot-num-x"]').fill("55");
    await page.locator('[data-testid="motion-tab-save"]').click();
    await expect(status).toHaveCount(0);

    await expectNoHorizontalOverflow(page, "3D 모션 스튜디오 · 실사 재현 3컷");
    expectNoPageIssues(issues, "/strength/studio?preview=admin (실사 재현 3컷)");
  });

  test("3D 모션 API — 비로그인 저장(PATCH)·삭제(DELETE)·조회(GET)는 401 로 거절", async ({ request }) => {
    const clip = { version: 1, exerciseId: "bird-dog", name: "test", duration: 4, interpolation: "smooth", prop: "mat", keyframes: [] };
    const patch = await request.patch("/api/strength/motions", { data: { exerciseId: "bird-dog", clip } });
    expect(patch.status(), "비로그인 PATCH 401").toBe(401);
    const del = await request.delete("/api/strength/motions?exerciseId=bird-dog");
    expect(del.status(), "비로그인 DELETE 401").toBe(401);
    const get = await request.get("/api/strength/motions");
    expect(get.status(), "비로그인 GET 401").toBe(401);
  });
});
