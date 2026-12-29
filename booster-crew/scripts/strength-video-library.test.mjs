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
const access = await import("../lib/strength-library-access.ts");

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
  assert.equal(entries.length, 50, "1~5차 배치(기존 33 + 웨이트 17) 전원 50종");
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
  // 3차 하체 6종 + 발목 2종 · 4차 발목·발바닥 2종 + 코어 3종 + 워밍업 3종 · 5차 웨이트 17종이 그 칩에 들어 있다
  const lowerIds = lib.filterStrengthLibraryEntries(all, "", "lower").map((e) => e.id);
  for (const id of ["step-down", "lunge", "reverse-lunge", "bulgarian-split-squat", "glute-bridge", "wall-sit"]) {
    assert.ok(lowerIds.includes(id), `하체 칩에 ${id}`);
  }
  for (const id of [
    "goblet-squat",
    "dumbbell-romanian-deadlift",
    "single-leg-dumbbell-rdl",
    "dumbbell-reverse-lunge",
    "dumbbell-step-up",
    "dumbbell-split-squat",
    "barbell-back-squat",
    "barbell-hip-thrust",
    "kettlebell-swing",
    "kettlebell-sumo-squat",
    "leg-press",
    "seated-leg-curl",
  ]) {
    assert.ok(lowerIds.includes(id), `하체 칩에 웨이트 ${id}`);
  }
  assert.equal(lowerIds.length, 22, "하체 칩 22종 (기존 10 + 웨이트 12)");
  const ankleIds = lib.filterStrengthLibraryEntries(all, "", "ankle").map((e) => e.id);
  for (const id of [
    "calf-raise-bent",
    "single-leg-calf-raise",
    "towel-toe-curl",
    "pogo-hop",
    "standing-dumbbell-calf-raise",
    "weighted-seated-calf-raise",
  ]) {
    assert.ok(ankleIds.includes(id), `발목 칩에 ${id}`);
  }
  assert.equal(ankleIds.length, 8, "발목/종아리 칩 8종 (기존 6 + 웨이트 2)");
  const coreIds = lib.filterStrengthLibraryEntries(all, "", "core").map((e) => e.id);
  for (const id of [
    "dead-bug",
    "clamshell",
    "bird-dog",
    "side-plank",
    "plank",
    "shoulder-tap-plank",
    "dumbbell-russian-twist",
    "cable-pallof-press",
    "dumbbell-farmer-carry",
  ]) {
    assert.ok(coreIds.includes(id), `코어 칩에 ${id}`);
  }
  assert.equal(coreIds.length, 9, "코어 칩 9종 (기존 6 + 웨이트 3)");
  const warmupIds = lib.filterStrengthLibraryEntries(all, "", "warmup").map((e) => e.id);
  for (const id of ["hip-circle", "leg-swing", "ankle-circle", "high-knees"]) {
    assert.ok(warmupIds.includes(id), `워밍업 칩에 ${id}`);
  }
  assert.equal(warmupIds.length, 4, "워밍업 칩 4종");
  const stretchIds = lib.filterStrengthLibraryEntries(all, "", "stretch").map((e) => e.id);
  assert.equal(stretchIds.length, 7, "스트레칭/회복 칩 7종");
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
  // 칩 + 검색 함께 — 4차 배치 코어 3종
  const coreSearch = lib.filterStrengthLibraryEntries(all, "플랭크", "core").map((e) => e.id).sort();
  assert.deepEqual(coreSearch, ["plank", "shoulder-tap-plank", "side-plank"], "플랭크 3종");
  // 없는 검색어 → 빈 배열
  assert.equal(lib.filterStrengthLibraryEntries(all, "없는운동이름zzz", "all").length, 0);
});

test("웨이트 17종 검색 키워드 — 웨이트·덤벨·바벨·케틀벨·머신이 잘 걸린다", () => {
  const all = lib.buildStrengthLibraryEntries();
  const ids = (q, chip = "all") => lib.filterStrengthLibraryEntries(all, q, chip).map((e) => e.id);
  // 「웨이트」 — 기구·중량 운동 17종 전부
  const weighted = ids("웨이트");
  assert.equal(weighted.length, 17, "웨이트 검색 = 신규 웨이트 17종");
  for (const id of ["goblet-squat", "leg-press", "dumbbell-farmer-carry"]) assert.ok(weighted.includes(id), `웨이트 검색에 ${id}`);
  assert.ok(!weighted.includes("squat"), "맨몸 스쿼트는 웨이트가 아니다");
  // 「덤벨」 — 덤벨 운동 전부 (바벨·케틀벨 제외)
  const dumbbell = ids("덤벨");
  for (const id of [
    "goblet-squat",
    "dumbbell-romanian-deadlift",
    "single-leg-dumbbell-rdl",
    "dumbbell-reverse-lunge",
    "dumbbell-step-up",
    "dumbbell-split-squat",
    "standing-dumbbell-calf-raise",
    "weighted-seated-calf-raise",
    "dumbbell-russian-twist",
    "dumbbell-farmer-carry",
  ]) {
    assert.ok(dumbbell.includes(id), `덤벨 검색에 ${id}`);
  }
  assert.ok(!dumbbell.includes("barbell-back-squat") && !dumbbell.includes("kettlebell-swing"), "바벨·케틀벨은 덤벨 검색에서 제외");
  // 「바벨」「케틀벨」「머신」
  assert.deepEqual(ids("바벨").sort(), ["barbell-back-squat", "barbell-hip-thrust"], "바벨 2종");
  assert.deepEqual(ids("케틀벨").sort(), ["goblet-squat", "kettlebell-sumo-squat", "kettlebell-swing"], "케틀벨 검색 — 스윙·스모 + 고블릿(덤벨 또는 케틀벨)");
  const machine = ids("머신");
  for (const id of ["leg-press", "seated-leg-curl", "cable-pallof-press"]) assert.ok(machine.includes(id), `머신 검색에 ${id}`);
  // 칩과 함께 — 하체 + 덤벨
  assert.ok(ids("덤벨", "lower").includes("goblet-squat"));
  assert.ok(!ids("덤벨", "lower").includes("dumbbell-russian-twist"));
  // 운동명으로도 — 「고블릿」「스윙」「팔로프」
  assert.ok(ids("고블릿").includes("goblet-squat"));
  assert.ok(ids("스윙").includes("kettlebell-swing"));
  assert.ok(ids("팔로프").includes("cable-pallof-press"));
});

test("보관함 접근 정책 — 비로그인·일반 회원은 차단, 관리자(platform_role === 'admin')만 열람", () => {
  // 비로그인 → /login?next=/strength 로 보낸다
  assert.equal(access.resolveStrengthLibraryAccess({ hasSession: false, isPlatformAdmin: false }), "login");
  // 일반 회원(비관리자) → 관리자 전용 안내만
  assert.equal(access.resolveStrengthLibraryAccess({ hasSession: true, isPlatformAdmin: false }), "member");
  // 플랫폼 총관리자 → 50/50 보관함 열람
  assert.equal(access.resolveStrengthLibraryAccess({ hasSession: true, isPlatformAdmin: true }), "admin");
  assert.equal(access.STRENGTH_LIBRARY_ADMIN_ONLY_MESSAGE, "관리자 전용 메뉴예요.");
  // 보관함 링크 · ＋ 보강운동 불러오기 피커는 관리자에게만
  assert.equal(access.canUseStrengthLibraryTools(true), true);
  assert.equal(access.canUseStrengthLibraryTools(false), false);
  // 이 정책은 기존 isPlatformAdmin(member) 의 판별식(platform_role === 'admin')과 같다
  const isPlatformAdmin = (m) => Boolean(m && m.platform_role === "admin");
  assert.equal(isPlatformAdmin({ platform_role: "admin" }), true);
  assert.equal(isPlatformAdmin({ platform_role: "member" }), false);
  assert.equal(isPlatformAdmin(null), false);
  // 관리자도 50종 전부 열람 가능 (관리자 전용 보관함 카드 목록)
  const adminEntries = lib.buildStrengthLibraryEntries();
  assert.equal(adminEntries.length, 50);
  assert.ok(adminEntries.some((e) => e.id === "towel-toe-curl"));
  assert.ok(adminEntries.some((e) => e.id === "high-knees"));
  assert.ok(adminEntries.some((e) => e.id === "goblet-squat"));
  assert.ok(adminEntries.some((e) => e.id === "dumbbell-farmer-carry"));
});
