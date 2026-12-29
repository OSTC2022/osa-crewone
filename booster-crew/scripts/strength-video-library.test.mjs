/**
 * lib/strength-video-library.ts 단위 테스트 — 보강운동 영상 보관함 카드 목록·필터·검색
 *   실행: node --test scripts/strength-video-library.test.mjs   (booster-crew 폴더에서)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const base = path.join(root, specifier.slice(2));
      for (const ext of ["", ".ts", ".tsx", "/index.ts"]) {
        if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const lib = await import("../lib/strength-video-library.ts");
const sv = await import("../lib/strength-video-assets.ts");

test("필터 칩 — 전체 · 하체 · 발목/종아리 · 코어 · 워밍업 · 스트레칭/회복", () => {
  assert.deepEqual(
    lib.STRENGTH_LIBRARY_CHIPS.map((c) => c.label),
    ["전체", "하체", "발목/종아리", "코어", "워밍업", "스트레칭/회복"],
  );
  assert.deepEqual(
    lib.STRENGTH_LIBRARY_CHIPS.map((c) => c.key),
    ["all", "lower", "ankle", "core", "warmup", "stretch"],
  );
});

test("보관함 카드 목록 — 실사 영상 등록 운동 수와 일치 · 포스터·영상 파일 실제 존재", () => {
  const entries = lib.buildStrengthLibraryEntries();
  assert.equal(entries.length, sv.STRENGTH_VIDEO_IDS.length, "영상 등록 운동 수와 일치");
  assert.equal(entries.length, 25, "3차 배치까지 25종");
  assert.equal(new Set(entries.map((e) => e.id)).size, entries.length, "중복 id 0");
  for (const e of entries) {
    assert.equal(e.videoUrl, `/strength/videos/${e.id}.mp4`);
    assert.equal(e.poster, `/strength/videos/${e.id}.webp`);
    assert.ok(existsSync(path.join(root, "public", e.videoUrl)), `${e.id}.mp4 존재`);
    assert.ok(existsSync(path.join(root, "public", e.poster)), `${e.id}.webp 존재`);
    assert.ok(e.shortName.length > 0 && e.bodyPart.length > 0, `${e.id} 이름·부위 있음`);
    assert.ok(e.sets >= 1 && e.reps.length > 0, `${e.id} 권장 세트/횟수 있음`);
  }
  // 부위 순서 유지 — 하체가 먼저, 스트레칭/회복이 뒤
  assert.equal(entries[0].category, "lower");
  assert.equal(entries[entries.length - 1].category, "stretch");
});

test("부위 필터 칩 — 카테고리별로 정확히 걸러진다", () => {
  const all = lib.buildStrengthLibraryEntries();
  for (const chip of ["lower", "ankle", "core", "warmup", "stretch"]) {
    const filtered = lib.filterStrengthLibraryEntries(all, "", chip);
    assert.ok(filtered.length > 0, `${chip} 결과 있음`);
    assert.ok(filtered.every((e) => e.category === chip), `${chip} 만 나온다`);
    assert.ok(filtered.length < all.length, `${chip} 는 전체보다 적다`);
  }
  assert.equal(lib.filterStrengthLibraryEntries(all, "", "all").length, all.length);
  // 새로 추가된 하체 6종 + 발목 2종이 그 칩에 들어 있다
  const lowerIds = lib.filterStrengthLibraryEntries(all, "", "lower").map((e) => e.id);
  for (const id of ["step-down", "lunge", "reverse-lunge", "bulgarian-split-squat", "glute-bridge", "wall-sit"]) {
    assert.ok(lowerIds.includes(id), `하체 칩에 ${id}`);
  }
  const ankleIds = lib.filterStrengthLibraryEntries(all, "", "ankle").map((e) => e.id);
  for (const id of ["calf-raise-bent", "single-leg-calf-raise"]) assert.ok(ankleIds.includes(id), `발목 칩에 ${id}`);
});

test("검색 — 운동명·부위 키워드 즉시 필터 · 공백 여러 단어 AND · 칩과 함께 적용", () => {
  const all = lib.buildStrengthLibraryEntries();
  // 운동명
  const lunge = lib.filterStrengthLibraryEntries(all, "런지", "all").map((e) => e.id);
  assert.ok(lunge.includes("lunge") && lunge.includes("reverse-lunge"));
  assert.ok(!lunge.includes("squat"));
  // 부위 키워드 (카테고리 검색어)
  const calf = lib.filterStrengthLibraryEntries(all, "종아리", "all").map((e) => e.id);
  assert.ok(calf.includes("single-leg-calf-raise") && calf.includes("calf-raise-bent"));
  assert.ok(calf.includes("calf-stretch-wall"), "부위에 종아리가 있는 스트레칭도 함께");
  assert.ok(!calf.includes("lunge"), "종아리와 무관한 운동은 제외");
  // 여러 단어 AND
  const multi = lib.filterStrengthLibraryEntries(all, "하체 월싯", "all").map((e) => e.id);
  assert.deepEqual(multi, ["wall-sit"]);
  // 칩 + 검색 함께
  const coreSearch = lib.filterStrengthLibraryEntries(all, "플랭크", "core");
  assert.equal(coreSearch.length, 0, "플랭크 영상은 아직 없음(4차 배치)");
  // 없는 검색어 → 빈 배열
  assert.equal(lib.filterStrengthLibraryEntries(all, "없는운동이름zzz", "all").length, 0);
});
