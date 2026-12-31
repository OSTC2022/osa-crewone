/**
 * lib/strength-motion-overrides.ts 단위 테스트 — 보강운동 3D 모션 관리자 저장값(오버라이드) 순수 로직
 *   실행: node --test scripts/strength-motion-overrides.test.mjs   (booster-crew 폴더에서)
 *
 *  · 검증: 운동 id 형식 · MotionClip 스키마(17관절·2~10초·키프레임) 통과분만 · 클립 exerciseId 는 저장 대상 id 로 고정
 *  · 저장값 정규화: { overrides: { [exerciseId]: MotionClip } } — 잘못된 항목은 조용히 버림(절대 throw 없음)
 *  · 설정 JSON 값 왕복 · 운동 id 별 꺼내기 · 저장된 운동 id 집합 · QA 미리보기 픽스처(프리셋)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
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

const lib = await import("../lib/strength-motion-overrides.ts");
const presets = await import("../lib/strength-motion-presets.ts");
const types = await import("../lib/strength-motion-types.ts");

function sampleClip(exerciseId = "single-leg-hip-thrust") {
  return presets.getMotionPreset("single-leg-hip-thrust") && { ...presets.getMotionPreset("single-leg-hip-thrust"), exerciseId };
}

/* ------------------------------------------------------------------ */
/*  검증                                                               */
/* ------------------------------------------------------------------ */

test("validate — 프리셋 클립은 통과하고 exerciseId 는 저장 대상 운동 id 로 고정된다", () => {
  const clip = sampleClip("single-leg-hip-thrust");
  const res = lib.validateStrengthMotionInput("  bird-dog  ", clip);
  assert.equal(res.ok, true);
  assert.equal(res.value.exerciseId, "bird-dog");
  assert.equal(res.value.clip.exerciseId, "bird-dog", "클립의 exerciseId 도 저장 대상으로 고정");
  assert.equal(res.value.clip.keyframes.length, clip.keyframes.length);
  assert.deepEqual(res.value.clip.keyframes[0].pose.joints.pelvis, clip.keyframes[0].pose.joints.pelvis);
  // 원본 불변
  assert.equal(clip.exerciseId, "single-leg-hip-thrust");
});

test("validate — 잘못된 운동 id · 잘못된 클립은 한국어 안내와 함께 거절한다", () => {
  const clip = sampleClip();
  const badIds = ["", "   ", null, undefined, 123, "한글운동", "a b", "../etc", "a".repeat(65), "-leading"];
  for (const id of badIds) {
    const res = lib.validateStrengthMotionInput(id, clip);
    assert.equal(res.ok, false, `운동 id ${JSON.stringify(id)} 거절`);
    assert.match(res.error, /운동/);
  }
  const badClips = [
    null,
    undefined,
    "not-json",
    {},
    { version: 1 },
    { ...clip, duration: 1 }, // 2초 미만
    { ...clip, duration: 11 }, // 10초 초과
    { ...clip, interpolation: "cubic" },
    { ...clip, keyframes: [] },
    { ...clip, keyframes: [{ id: "k", time: 0, pose: { joints: {}, pelvisOffset: { height: 0, foreAft: 0 } } }] },
  ];
  for (const bad of badClips) {
    const res = lib.validateStrengthMotionInput("single-leg-hip-thrust", bad);
    assert.equal(res.ok, false, `잘못된 클립 거절: ${JSON.stringify(bad)?.slice(0, 40)}`);
    assert.match(res.error, /3D 모션/);
  }
});

/* ------------------------------------------------------------------ */
/*  저장값 정규화 · 직렬화                                             */
/* ------------------------------------------------------------------ */

test("normalize — { overrides: { [exerciseId]: MotionClip } } 만 살리고 깨진 항목·다른 형태는 조용히 버린다", () => {
  const clip = sampleClip();
  const normalized = lib.normalizeStrengthMotionOverridesSetting({
    overrides: {
      "single-leg-hip-thrust": clip,
      "bad id!": clip,
      "broken-clip": { duration: 5 },
      "wrong-type": "nope",
    },
  });
  assert.deepEqual(Object.keys(normalized).sort(), ["single-leg-hip-thrust"]);
  assert.equal(normalized["single-leg-hip-thrust"].exerciseId, "single-leg-hip-thrust");
  assert.deepEqual(normalized["single-leg-hip-thrust"].keyframes[0].pose.joints.leftShoulder, [-65.3, -65.1, -16.2]);

  // 형태가 다르면 빈 맵 — 절대 throw 하지 않는다
  for (const raw of [null, undefined, "x", 42, [], {}, { overrides: null }, { overrides: [] }, { motions: {} }]) {
    assert.deepEqual(lib.normalizeStrengthMotionOverridesSetting(raw), {});
  }
});

test("settingValue · getStrengthMotionOverride · savedMotionExerciseIds 왕복", () => {
  const clip = sampleClip("bird-dog");
  const one = lib.validateStrengthMotionInput("bird-dog", clip);
  assert.equal(one.ok, true);
  const map = { "bird-dog": one.value.clip };
  const value = lib.strengthMotionOverridesSettingValue(map);
  assert.deepEqual(Object.keys(value), ["overrides"]);
  // JSONB 왕복(직렬화 → 파싱) 후에도 그대로
  const roundtrip = lib.normalizeStrengthMotionOverridesSetting(JSON.parse(JSON.stringify(value)));
  assert.deepEqual(Object.keys(roundtrip), ["bird-dog"]);
  assert.deepEqual(roundtrip["bird-dog"].keyframes.map((k) => k.time), clip.keyframes.map((k) => k.time));
  assert.deepEqual(roundtrip["bird-dog"].keyframes[1].pose.joints.rightShoulder, clip.keyframes[1].pose.joints.rightShoulder);
  assert.deepEqual(roundtrip["bird-dog"].keyframes[1].pose.joints.rightWrist, clip.keyframes[1].pose.joints.rightWrist);

  assert.equal(lib.getStrengthMotionOverride(roundtrip, "bird-dog")?.exerciseId, "bird-dog");
  assert.equal(lib.getStrengthMotionOverride(roundtrip, "squat"), null);
  assert.equal(lib.getStrengthMotionOverride(roundtrip, null), null);
  assert.equal(lib.getStrengthMotionOverride(undefined, "bird-dog"), null);

  assert.deepEqual([...lib.savedMotionExerciseIds(roundtrip)], ["bird-dog"]);
  assert.equal(lib.savedMotionExerciseIds(undefined).size, 0);
});

/* ------------------------------------------------------------------ */
/*  QA 미리보기 픽스처                                                  */
/* ------------------------------------------------------------------ */

test("previewMotionOverrides — 프리셋이 있는 운동 id 만 \"저장된 3D 모션\"으로 돌려준다", () => {
  const overrides = presets.previewMotionOverrides("single-leg-hip-thrust");
  assert.deepEqual(Object.keys(overrides), ["single-leg-hip-thrust"]);
  assert.equal(overrides["single-leg-hip-thrust"].keyframes.length, 4);
  // 새로 만든 클립으로 검증 통과분
  const checked = lib.validateStrengthMotionInput("single-leg-hip-thrust", overrides["single-leg-hip-thrust"]);
  assert.equal(checked.ok, true);

  // 프리셋이 없는 운동 · 빈 값 · 이상한 값은 빈 맵
  for (const id of ["leg-press", "calf-stretch-wall", "", null, undefined, "../x"]) {
    assert.deepEqual(presets.previewMotionOverrides(id), {});
  }
});

test("한발 힙쓰러스트 프리셋 — 미리보기 픽스처와 같은 클립", () => {
  const clip = sampleClip();
  assert.ok(clip);
  assert.equal(types.MOTION_JOINT_IDS.length, 17);
  // 어깨·팔꿈치·손목 관절값이 모두 유한한 각도로 정의돼 있다
  for (const k of clip.keyframes) {
    for (const id of ["leftShoulder", "leftElbow", "leftWrist", "rightShoulder", "rightElbow", "rightWrist"]) {
      assert.equal(k.pose.joints[id].every((v) => Number.isFinite(v)), true, `${k.label} ${id}`);
    }
  }
  // 양팔은 가슴 앞 X자 교차 — 좌우 거울 대칭이 아니라 왼팔을 오른팔 위로 살짝 얹는다(전완끼리 겹침 방지)
  for (const k of clip.keyframes) {
    // 양팔 모두 어깨·팔꿈치 X가 음수(가슴 앞쪽으로 접힘), 손목 관절 회전은 0
    assert.ok(k.pose.joints.leftShoulder[0] < 0 && k.pose.joints.rightShoulder[0] < 0, `${k.label} 어깨 가슴 앞 굽힘`);
    assert.ok(k.pose.joints.leftElbow[0] < -90 && k.pose.joints.rightElbow[0] < -90, `${k.label} 팔꿈치 깊게 굽힘`);
    assert.deepEqual(k.pose.joints.leftWrist, [0, 0, 0]);
    assert.deepEqual(k.pose.joints.rightWrist, [0, 0, 0]);
    assert.notEqual(k.pose.joints.leftShoulder[1], -k.pose.joints.rightShoulder[1], `${k.label} 왼팔을 위로 얹은 비대칭 교차`);
  }
});
