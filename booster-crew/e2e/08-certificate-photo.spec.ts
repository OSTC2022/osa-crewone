import { deflateSync } from "node:zlib";
import fs from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { expectNoHorizontalOverflow, expectNoPageIssues, trackPageIssues } from "./helpers";

/**
 * 2단계 QA — ⑧ 🏅 완주 기록증 카드 (390×844 · 비로그인 체험)
 *  · 예시로 채우기 = 중립 예시(HONG GILDONG · RUNNING CREW) — 운영자·실제 회원 이름 0건
 *  · 사진 배경(기존 스티커 「사진에 붙이기」와 같은 방식): 업로드 → 끌어서 위치 · 크기 · 음영 → PNG 저장(사진 합성) → 사진 빼기
 *  · 사진 없는 STICKER(PNG) 는 배경 완전 투명(α=0) 그대로 — 모서리 픽셀로 확인
 *  · 실DB/업로드 없음: 사진은 브라우저 안에서만 Canvas 로 합성된다
 */

/* ── 테스트용 사진 PNG (외부 파일 없이 메모리에서 생성) ─────────── */

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    let c = (crc ^ buf[i]) & 0xff;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/** 세로 3:4 사진 — 왼쪽 절반 주황 줄무늬 · 오른쪽 절반 파랑 그라데이션(움직임을 픽셀로 구분) */
function makePhotoPng(w: number, h: number): Buffer {
  const rowLen = w * 3 + 1;
  const raw = Buffer.alloc(rowLen * h);
  for (let y = 0; y < h; y += 1) {
    const row = y * rowLen;
    raw[row] = 0; // filter: none
    for (let x = 0; x < w; x += 1) {
      const i = row + 1 + x * 3;
      const stripes = Math.floor((x / w) * 6) % 2 === 0;
      raw[i] = stripes ? 236 : 28;
      raw[i + 1] = Math.round((y / h) * 180) + 30;
      raw[i + 2] = stripes ? 44 : 228;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ── 기록증 캔버스 픽셀 도우미 ─────────────────────────────────── */

async function openCertModal(page: Page) {
  await page.goto("/live", { waitUntil: "networkidle" });
  await page.locator('[data-testid="live-cert-launcher"]').click();
  await expect(page.locator('[data-testid="cert-dialog"]')).toBeVisible();
  await expect(page.locator('[data-testid="cert-canvas"]')).toBeVisible();
}

async function canvasPixel(page: Page, x: number, y: number): Promise<number[] | null> {
  return page.evaluate(
    ({ px, py }) => {
      const c = document.querySelector('[data-testid="cert-canvas"]') as HTMLCanvasElement | null;
      if (!c) return null;
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      return Array.from(ctx.getImageData(px, py, 1, 1).data);
    },
    { px: x, py: y },
  );
}

/** 캔버스 전체를 성기게 샘플링한 픽셀 — 드래그·확대 전후 비교용 */
async function canvasSample(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const c = document.querySelector('[data-testid="cert-canvas"]') as HTMLCanvasElement;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    const out: number[] = [];
    for (let gy = 0; gy < 12; gy += 1) {
      for (let gx = 0; gx < 8; gx += 1) {
        const x = Math.floor(((gx + 0.5) * c.width) / 8);
        const y = Math.floor(((gy + 0.5) * c.height) / 12);
        out.push(...ctx.getImageData(x, y, 1, 1).data);
      }
    }
    return out;
  });
}

async function canvasSize(page: Page): Promise<{ w: number; h: number }> {
  return page.evaluate(() => {
    const c = document.querySelector('[data-testid="cert-canvas"]') as HTMLCanvasElement;
    return { w: c.width, h: c.height };
  });
}

test.describe("🏅 완주 기록증 카드 — 예시 이름 정화 · 사진 배경 합성 (390×844)", () => {
  test("예시로 채우기 → HONG GILDONG · RUNNING CREW (운영자 이름 0건) · 사진 없는 STICKER 는 α=0 유지", async ({
    page,
  }) => {
    const issues = trackPageIssues(page);
    await openCertModal(page);

    // STICKER(PNG) 탭 + 예시로 채우기 — 첨부 화면과 같은 상태
    await page.locator('[data-testid="cert-format-sticker"]').click();
    await page.locator('[data-testid="cert-sample-fill"]').click();

    await expect(page.locator('[data-testid="cert-input-name"]')).toHaveValue("HONG GILDONG");
    await expect(page.locator('[data-testid="cert-input-crew"]')).toHaveValue("RUNNING CREW");
    await expect(page.locator('[data-testid="cert-input-name"]')).toHaveAttribute("placeholder", "예: HONG GILDONG");
    await expect(page.locator('[data-testid="cert-input-crew"]')).toHaveAttribute("placeholder", "예: RUNNING CREW");

    // 운영자·실제 회원 이름이 모달 어디에도 남지 않는다
    const dialogHtml = await page.locator('[data-testid="cert-dialog"]').innerHTML();
    for (const re of [/GYOJIK/i, /BOOSTER RC/i, /이교직/, /교직/, /allakj/i]) {
      expect(dialogHtml, `${re} 잔존 0건`).not.toMatch(re);
    }
    await expect(page.locator("body")).not.toContainText("GYOJIK");
    await expect(page.locator("body")).not.toContainText("BOOSTER RC");

    // 사진 없는 STICKER — 모서리는 완전 투명(α=0), 글자는 그려져 있다
    await expect.poll(async () => (await canvasPixel(page, 4, 4))?.[3], { message: "STICKER 모서리 α=0" }).toBe(0);
    const inked = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="cert-canvas"]') as HTMLCanvasElement;
      const y0 = Math.floor(c.height * 0.4);
      const d = c.getContext("2d")!.getImageData(0, y0, c.width, 60).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n += 1;
      return n;
    });
    expect(inked, "STICKER 글자가 그려져 있다").toBeGreaterThan(0);
    await expect(page.locator('[data-testid="cert-file-info"]')).toContainText("배경 완전 투명 PNG (α=0)");
    await expect(page.locator('[data-testid="cert-preview"]')).toHaveAttribute("data-preview-bg", "dark");

    // STORY(포스터)는 배경이 꽉 채워진 불투명 PNG
    await page.locator('[data-testid="cert-format-story"]').click();
    await expect.poll(async () => (await canvasPixel(page, 4, 4))?.[3], { message: "STORY 포스터 불투명" }).toBe(255);
    expect(await canvasSize(page)).toEqual({ w: 1080, h: 1920 });

    // 사진 없음 — 사진 조절 UI 는 숨김
    await expect(page.locator('[data-testid="cert-photo-scale"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="cert-photo-pick"]')).toBeVisible();

    await expectNoHorizontalOverflow(page, "/live + 기록증 모달");
    expectNoPageIssues(issues, "/live + 기록증 모달");
  });

  test("사진 배경 — 업로드 · 드래그 · 크기 · 음영 → 사진 합성 PNG 저장 → 사진 빼면 다시 α=0", async ({ page }) => {
    const issues = trackPageIssues(page);
    await openCertModal(page);
    await page.locator('[data-testid="cert-format-sticker"]').click();
    await page.locator('[data-testid="cert-sample-fill"]').click();
    await expect.poll(async () => (await canvasPixel(page, 4, 4))?.[3]).toBe(0);

    // ① 사진 넣기 (900×1200 · 3:4 세로)
    await page
      .locator('[data-testid="cert-photo-input"]')
      .setInputFiles({ name: "race-photo.png", mimeType: "image/png", buffer: makePhotoPng(900, 1200) });

    await expect(page.locator('[data-testid="cert-photo-scale"]')).toBeVisible();
    await expect(page.locator('[data-testid="cert-photo-scale-value"]')).toHaveText("100%");
    await expect(page.locator('[data-testid="cert-preview"]')).toHaveAttribute("data-photo-zoom", "100");
    await expect(page.locator('[data-testid="cert-preview"]')).toHaveAttribute("data-photo-x", "0.500");
    await expect(page.locator('[data-testid="cert-preview"]')).toHaveAttribute("data-photo-y", "0.500");
    // 사진이 배경을 꽉 채운 합성 미리보기 — 모서리 불투명(α=255)
    await expect.poll(async () => (await canvasPixel(page, 4, 4))?.[3], { message: "사진 배경 모서리 불투명" }).toBe(255);
    await expect(page.locator('[data-testid="cert-file-info"]')).toContainText("사진 배경 합성 PNG");

    // ② 끌어서 위치 이동 — 가로 여유(1.33배)가 있어 100% 에서도 움직인다
    const beforeDrag = await canvasSample(page);
    const box = await page.locator('[data-testid="cert-preview"]').boundingBox();
    expect(box, "미리보기 박스").not.toBeNull();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 48, cy, { steps: 8 });
    await page.mouse.up();
    await expect
      .poll(async () => Number(await page.locator('[data-testid="cert-preview"]').getAttribute("data-photo-x")))
      .toBeGreaterThan(0.55);
    const afterDrag = await canvasSample(page);
    expect(afterDrag, "드래그 후 미리보기 픽셀이 달라진다").not.toEqual(beforeDrag);

    // ③ 크기 슬라이더 180% — 확대되고 세로로도 움직일 수 있게 된다
    await page.locator('[data-testid="cert-photo-scale"]').fill("180");
    await expect(page.locator('[data-testid="cert-photo-scale-value"]')).toHaveText("180%");
    await expect(page.locator('[data-testid="cert-preview"]')).toHaveAttribute("data-photo-zoom", "180");
    const zoomed = await canvasSample(page);
    expect(zoomed, "확대 후 미리보기 픽셀이 달라진다").not.toEqual(afterDrag);

    // ④ 가운데로 — 위치 초기화 (확대 배율은 그대로)
    await page.locator('[data-testid="cert-photo-reset"]').click();
    await expect(page.locator('[data-testid="cert-preview"]')).toHaveAttribute("data-photo-x", "0.500");
    await expect(page.locator('[data-testid="cert-photo-scale-value"]')).toHaveText("180%");

    // 5) 음영 토글 OFF
    await expect(page.locator('[data-testid="cert-photo-scrim-toggle"]')).toHaveAttribute("aria-pressed", "true");
    await page.locator('[data-testid="cert-photo-scrim-toggle"]').click();
    await expect(page.locator('[data-testid="cert-photo-scrim-toggle"]')).toHaveAttribute("aria-pressed", "false");

    // ⑥ PNG 저장 — 사진이 합성된 1080×1920 PNG
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator('[data-testid="cert-download"]').click(),
    ]);
    expect(download.suggestedFilename()).toBe("crewone-finisher-seoul-marathon-2027-31422-sticker.png");
    const filePath = await download.path();
    expect(filePath, "다운로드 파일 경로").toBeTruthy();
    const buf = fs.readFileSync(filePath as string);
    expect(buf.subarray(0, 8).toString("hex"), "PNG 시그니처").toBe("89504e470d0a1a0a");
    expect(buf.readUInt32BE(16), "IHDR 폭").toBe(1080);
    expect(buf.readUInt32BE(20), "IHDR 높이").toBe(1920);
    expect(buf.length, "사진 합성 PNG 크기").toBeGreaterThan(30_000);

    // 저장된 PNG 를 다시 그려 — 사진이 들어가 모서리가 불투명(α=255) 인지 확인 (사진 없는 STICKER 였다면 0)
    const cornerAlpha = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext("2d") as CanvasRenderingContext2D;
      g.drawImage(img, 0, 0);
      return g.getImageData(4, 4, 1, 1).data[3];
    }, buf.toString("base64"));
    expect(cornerAlpha, "저장된 PNG 모서리 = 사진(불투명)").toBe(255);

    // ⑦ 4:5 FEED — 같은 사진이 4:5 프레임(1080×1350)으로 크롭 합성된다
    await page.locator('[data-testid="cert-format-feed"]').click();
    await expect.poll(async () => canvasSize(page)).toEqual({ w: 1080, h: 1350 });
    await expect.poll(async () => (await canvasPixel(page, 4, 4))?.[3]).toBe(255);

    // ⑧ 사진 빼기 → STICKER 는 다시 완전 투명(α=0)
    await page.locator('[data-testid="cert-format-sticker"]').click();
    await page.locator('[data-testid="cert-photo-remove"]').click();
    await expect(page.locator('[data-testid="cert-photo-scale"]')).toHaveCount(0);
    await expect.poll(async () => (await canvasPixel(page, 4, 4))?.[3], { message: "사진 뺀 STICKER α=0" }).toBe(0);
    await expect(page.locator('[data-testid="cert-file-info"]')).toContainText("배경 완전 투명 PNG (α=0)");

    await expectNoHorizontalOverflow(page, "/live + 기록증 모달(사진)");
    expectNoPageIssues(issues, "/live + 기록증 모달(사진)");
  });

  test("/live 1탭 기록증 CTA — 사진 넣기 가치 문구가 보이고 한 번 탭으로 사진 배경 기록증 모달이 열린다", async ({ page }) => {
    const issues = trackPageIssues(page);
    await page.goto("/live", { waitUntil: "networkidle" });
    const launcher = page.locator('[data-testid="live-cert-launcher"]');
    await expect(launcher).toBeVisible();
    await expect(launcher).toContainText("📷 사진 넣어 완주 기록증 만들기");
    await expect(launcher).toContainText("내 사진 한 장 + 완주 기록 → 인스타 스토리용 기록증 카드");
    await launcher.click();
    await expect(page.locator('[data-testid="cert-dialog"]')).toBeVisible();
    await expect(page.locator('[data-testid="cert-photo-pick"]')).toBeVisible();
    await expectNoHorizontalOverflow(page, "/live + 기록증 1탭 CTA");
    expectNoPageIssues(issues, "/live + 기록증 1탭 CTA");
  });
});
