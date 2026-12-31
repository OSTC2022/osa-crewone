/**
 * lib/strength-motion-engine.ts 단위 테스트 — 쿼터니언/Slerp 보간 · 좌우 미러링 · JSON 스키마 검증 · 루프 샘플링 · 프리셋 생체역학
 *   실행: node --test scripts/strength-motion-engine.test.mjs   (booster-crew 폴더에서)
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

const types = await import("../lib/strength-motion-types.ts");
const engine = await import("../lib/strength-motion-engine.ts");
const presets = await import("../lib/strength-motion-presets.ts");
const storage = await import("../lib/strength-motion-storage.ts");

function near(actual, expected, tol, label) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label ?? "near"}: expected ${expected} ± ${tol}, got ${actual}`,
  );
}

function poseWith(joints, height = 0, foreAft = 0) {
  const p = types.createDefaultMotionPose();
  for (const [id, e] of Object.entries(joints)) p.joints[id] = e;
  p.pelvisOffset = { height, foreAft };
  return p;
}

function makeClip(keyframes, duration = 4, interpolation = "smooth") {
  return {
    version: 1,
    exerciseId: "test",
    name: "테스트",
    duration,
    interpolation,
    prop: "none",
    keyframes,
    updatedAt: "2026-12-29T00:00:00.000Z",
  };
}

// ── 리깅 타입 ─────────────────────────────────────────────────────────
test("관절 17개 — 필수 계층 id · 부모가 항상 자식보다 앞 · 좌우 대칭 쌍 6개", () => {
  assert.equal(types.MOTION_JOINT_IDS.length, 17);
  assert.equal(types.MOTION_JOINTS.length, 17);
  for (const required of [
    "pelvis",
    "spine",
    "chest",
    "neck",
    "head",
    "leftShoulder",
    "leftElbow",
    "leftWrist",
    "rightShoulder",
    "rightElbow",
    "rightWrist",
    "leftHip",
    "leftKnee",
    "leftAnkle",
    "rightHip",
    "rightKnee",
    "rightAnkle",
  ]) {
    assert.ok(types.MOTION_JOINT_IDS.includes(required), `${required} 존재`);
  }
  assert.equal(new Set(types.MOTION_JOINT_IDS).size, 17, "중복 0");
  const seen = new Set();
  for (const j of types.MOTION_JOINTS) {
    if (j.parent) {
      assert.ok(seen.has(j.parent), `${j.id} 의 부모 ${j.parent} 가 먼저 정의됨`);
    }
    seen.add(j.id);
  }
  assert.equal(types.MOTION_JOINTS[0].id, "pelvis");
  assert.equal(types.MOTION_JOINTS[0].parent, null);
  assert.equal(types.MIRROR_PAIRS.length, 6);
  assert.deepEqual(types.MOTION_PROP_IDS, [
    "none",
    "mat",
    "flat-bench",
    "step-box",
    "back-extension-bench",
    "barbell",
    "barbell-bench",
    "dumbbells",
    "kettlebell",
  ]);
  // 「바벨 + 플랫 벤치」 소품 — 골반에 얹은 패드 바벨 부착 위치·패드 반지름
  assert.equal(types.HIP_THRUST_BARBELL_ANCHOR.length, 3);
  assert.ok(types.HIP_THRUST_BARBELL_ANCHOR[2] > 0.1, "바벨은 골반 앞면(+Z) 위");
  assert.ok(types.HIP_THRUST_BARBELL_PAD_RADIUS > 0.03 && types.HIP_THRUST_BARBELL_PAD_RADIUS < 0.1);
  assert.equal(types.MOTION_CAMERA_PRESET_IDS.length, 5);
});

test("기본 자세 — 17개 관절 모두 [0,0,0] · 골반 오프셋 0 · 선 자세 발바닥 높이 ≈ 0", () => {
  const p = types.createDefaultMotionPose();
  assert.equal(Object.keys(p.joints).length, 17);
  for (const id of types.MOTION_JOINT_IDS) assert.deepEqual(p.joints[id], [0, 0, 0]);
  assert.deepEqual(p.pelvisOffset, { height: 0, foreAft: 0 });
  const pos = engine.computeJointWorldPositions(p);
  near(pos.pelvis[1], 0.95, 1e-9, "골반 높이");
  near(pos.leftAnkle[1], 0.07, 1e-9, "발목 높이(화이트 러닝화 밑창이 바닥에 닿는 높이)");
  near(pos.leftKnee[1], 0.47, 1e-9, "무릎 높이");
  near(pos.leftShoulder[1], 1.36, 1e-9, "어깨 높이");
  near(pos.head[1], 1.51, 1e-9, "머리 높이");
});

// ── 오일러 ↔ 쿼터니언 · Slerp ─────────────────────────────────────────
test("오일러(도) → 쿼터니언 → 오일러 왕복 — 단위 쿼터니언 · XYZ 순서 정확", () => {
  const q0 = engine.eulerDegToQuat([0, 0, 0]);
  assert.deepEqual(q0.map((v) => Math.round(v * 1e9) / 1e9), [0, 0, 0, 1]);
  const qx = engine.eulerDegToQuat([90, 0, 0]);
  near(qx[0], Math.SQRT1_2, 1e-9, "90° X → x = sin45");
  near(qx[3], Math.SQRT1_2, 1e-9, "90° X → w = cos45");
  near(qx[1], 0, 1e-9);
  near(qx[2], 0, 1e-9);

  for (const euler of [
    [30, 0, 0],
    [0, 45, 0],
    [0, 0, 60],
    [30, -45, 60],
    [-145, 0, 0],
    [-90, 12, -5],
    [80, -20, 15],
    [-65, 0, 25],
  ]) {
    const q = engine.eulerDegToQuat(euler);
    const len = Math.hypot(q[0], q[1], q[2], q[3]);
    near(len, 1, 1e-9, "단위 쿼터니언");
    const back = engine.quatToEulerDeg(q);
    for (let i = 0; i < 3; i++) near(back[i], euler[i], 0.02, `왕복 ${euler} 축 ${i}`);
  }
});

test("quatSlerp — 등속 회전 · 최단 호(170° → −170° 는 180° 경유) · 끝점 정확", () => {
  const a = engine.eulerDegToQuat([0, 0, 0]);
  const b = engine.eulerDegToQuat([90, 0, 0]);
  const mid = engine.quatSlerp(a, b, 0.5);
  const midEuler = engine.quatToEulerDeg(mid);
  near(midEuler[0], 45, 0.02, "0°→90° 절반은 45°");
  near(engine.quatDot(a, b), engine.quatDot(a, b), 1e-9);

  const qa = engine.eulerDegToQuat([170, 0, 0]);
  const qb = engine.eulerDegToQuat([-170, 0, 0]);
  const m2 = engine.quatToEulerDeg(engine.quatSlerp(qa, qb, 0.5));
  near(Math.abs(m2[0]), 180, 0.05, "최단 호 180° 경유");

  const qEnd = engine.quatSlerp(qa, qb, 1);
  near(Math.abs(engine.quatDot(qEnd, qb)), 1, 1e-6, "t=1 이면 b 와 같은 회전(q 와 −q 동일)");
  const qStart = engine.quatSlerp(qa, qb, 0);
  near(engine.quatDot(qStart, qa), 1, 1e-6, "t=0 이면 a 와 같은 회전");
  assert.equal(engine.smoothstep(0), 0);
  assert.equal(engine.smoothstep(0.5), 0.5);
  assert.equal(engine.smoothstep(1), 1);
  near(engine.smoothstep(0.25), 0.15625, 1e-9, "smoothstep(0.25)");
});

// ── 루프 샘플링 ───────────────────────────────────────────────────────
test("sampleMotionPose — 키프레임 시각 정확 · smooth(Slerp) 와 linear(오일러) 차이 · 루프 wrap", () => {
  const clip = makeClip(
    [
      { id: "k0", time: 0, pose: poseWith({ leftShoulder: [0, 0, 0] }) },
      { id: "k1", time: 2, pose: poseWith({ leftShoulder: [90, 0, 0] }) },
    ],
    4,
    "smooth",
  );
  // 키프레임 시각
  near(engine.quatToEulerDeg(engine.sampleMotionPose(clip, 0).joints.leftShoulder)[0], 0, 1e-6);
  near(engine.quatToEulerDeg(engine.sampleMotionPose(clip, 2).joints.leftShoulder)[0], 90, 1e-4);
  // smooth 중간(t=1 → u=0.5 → smoothstep 0.5 → 45°)
  near(engine.quatToEulerDeg(engine.sampleMotionPose(clip, 1).joints.leftShoulder)[0], 45, 0.05, "smooth t=1");
  // smooth t=0.5 → u=0.25 → eased 0.15625 → 14.0625°
  near(engine.quatToEulerDeg(engine.sampleMotionPose(clip, 0.5).joints.leftShoulder)[0], 14.0625, 0.1, "smooth t=0.5");
  // linear t=0.5 → 22.5°
  const linear = { ...clip, interpolation: "linear" };
  near(engine.quatToEulerDeg(engine.sampleMotionPose(linear, 0.5).joints.leftShoulder)[0], 22.5, 0.05, "linear t=0.5");
  near(engine.quatToEulerDeg(engine.sampleMotionPose(linear, 1).joints.leftShoulder)[0], 45, 0.05, "linear t=1");
  // wrap: 2초 → 4초(0초 자세로 복귀) 구간의 중간 t=3 은 45°
  near(engine.quatToEulerDeg(engine.sampleMotionPose(clip, 3).joints.leftShoulder)[0], 45, 0.05, "wrap t=3");
  // 음수·범위 밖 시간도 같은 루프로 접힌다
  near(engine.quatToEulerDeg(engine.sampleMotionPose(clip, -1).joints.leftShoulder)[0], 90 - 45, 0.05, "t=-1 == t=3");
  near(engine.quatToEulerDeg(engine.sampleMotionPose(clip, 5).joints.leftShoulder)[0], engine.quatToEulerDeg(engine.sampleMotionPose(clip, 1).joints.leftShoulder)[0], 1e-5, "t=5 == t=1");
  // 모든 관절 쿼터니언은 단위 쿼터니언
  const sampled = engine.sampleMotionPose(clip, 1.3);
  for (const id of types.MOTION_JOINT_IDS) {
    const q = sampled.joints[id];
    near(Math.hypot(q[0], q[1], q[2], q[3]), 1, 1e-6, `${id} 단위 쿼터니언`);
  }
});

test("sampleMotionPose — 키프레임 1개 · 골반 오프셋 보간 · 키프레임 없는 클립 폴백", () => {
  const single = makeClip([{ id: "k0", time: 1, pose: poseWith({ pelvis: [10, 0, 0] }, -0.3, 0.2) }], 5, "smooth");
  for (const t of [0, 1, 2.5, 4.99]) {
    near(engine.quatToEulerDeg(engine.sampleMotionPose(single, t).joints.pelvis)[0], 10, 1e-4, `단일 키프레임 t=${t}`);
    near(engine.sampleMotionPose(single, t).pelvisOffset.height, -0.3, 1e-9);
    near(engine.sampleMotionPose(single, t).pelvisOffset.foreAft, 0.2, 1e-9);
  }
  const offsets = makeClip(
    [
      { id: "k0", time: 0, pose: poseWith({}, 0, 0) },
      { id: "k1", time: 2, pose: poseWith({}, -0.4, 0.2) },
    ],
    4,
    "linear",
  );
  near(engine.sampleMotionPose(offsets, 1).pelvisOffset.height, -0.2, 1e-9);
  near(engine.sampleMotionPose(offsets, 1).pelvisOffset.foreAft, 0.1, 1e-9);

  const empty = makeClip([], 4, "smooth");
  const fallback = engine.sampleMotionPose(empty, 1.2);
  near(engine.quatDot(fallback.joints.leftShoulder, [0, 0, 0, 1]), 1, 1e-9, "빈 클립 → 기본 자세");
});

test("sampleMotionPoseEuler — 보간된 자세를 오일러(도)로 반환 · 현재 자세 캡처에 사용", () => {
  const clip = makeClip(
    [
      { id: "k0", time: 0, pose: poseWith({ leftHip: [0, 10, 0] }) },
      { id: "k1", time: 2, pose: poseWith({ leftHip: [-90, 10, 0] }) },
    ],
    4,
    "linear",
  );
  const e = engine.sampleMotionPoseEuler(clip, 1);
  near(e.joints.leftHip[0], -45, 0.05);
  near(e.joints.leftHip[1], 10, 0.05);
  near(e.joints.rightHip[0], 0, 1e-6);
});

// ── 좌우 대칭 미러링 ──────────────────────────────────────────────────
test("mirrorPoseSide — 좌→우 / 우→좌 복사 · (x, -y, -z) 반사 · 몸통·원본 불변 · 왕복 대칭", () => {
  const src = poseWith({
    pelvis: [5, 10, -20],
    spine: [0, 15, 0],
    leftShoulder: [30, 20, 40],
    leftElbow: [-60, 5, 0],
    leftHip: [10, -5, 15],
    rightShoulder: [-10, 0, -12],
  });

  const l2r = engine.mirrorPoseSide(src, "left-to-right");
  assert.deepEqual(l2r.joints.rightShoulder, [30, -20, -40], "왼쪽 어깨 → 오른쪽 거울상");
  assert.deepEqual(l2r.joints.rightElbow, [-60, -5, 0]);
  assert.deepEqual(l2r.joints.rightHip, [10, 5, -15]);
  assert.deepEqual(l2r.joints.leftShoulder, [30, 20, 40], "원본(왼쪽)은 그대로");
  assert.deepEqual(l2r.joints.pelvis, [5, 10, -20], "몸통은 그대로");
  assert.deepEqual(l2r.joints.spine, [0, 15, 0]);

  // 원본 불변
  assert.deepEqual(src.joints.rightShoulder, [-10, 0, -12]);

  const r2l = engine.mirrorPoseSide(src, "right-to-left");
  assert.deepEqual(r2l.joints.leftShoulder, [-10, 0, 12], "오른쪽 어깨 → 왼쪽 거울상");
  assert.deepEqual(r2l.joints.rightShoulder, [-10, 0, -12], "원본(오른쪽)은 그대로");

  // 좌→우 복사 후 우→좌 복사하면 양쪽이 거울 대칭 그대로 유지된다(멱등)
  const twice = engine.mirrorPoseSide(l2r, "right-to-left");
  assert.deepEqual(twice.joints.leftShoulder, [30, 20, 40]);
  assert.deepEqual(twice.joints.rightShoulder, [30, -20, -40]);
  assert.deepEqual(twice.joints.leftHip, [10, -5, 15]);
  assert.deepEqual(twice.joints.rightHip, [10, 5, -15]);
  assert.deepEqual(twice.joints.leftElbow, [-60, 5, 0]);
  assert.deepEqual(twice.joints.rightElbow, [-60, -5, 0]);
  // 쿼터니언 반사: 미러한 오일러의 쿼터니언 = 원본 쿼터니언 (w, x, -y, -z)
  const qa = engine.eulerDegToQuat([30, 20, 40]);
  const qm = engine.eulerDegToQuat([30, -20, -40]);
  near(qm[3], qa[3], 1e-9);
  near(qm[0], qa[0], 1e-9);
  near(qm[1], -qa[1], 1e-9);
  near(qm[2], -qa[2], 1e-9);
});

// ── JSON 스키마 검증 ──────────────────────────────────────────────────
test("parseMotionClipJSON — 유효한 클립(프리셋 직렬화) 왕복 · 키프레임 시각 정렬", () => {
  for (const preset of presets.MOTION_PRESETS) {
    const text = engine.serializeMotionClip(preset);
    const parsed = engine.parseMotionClipJSON(text);
    assert.ok(parsed, `${preset.exerciseId} 파싱 성공`);
    assert.equal(parsed.exerciseId, preset.exerciseId);
    assert.equal(parsed.duration, preset.duration);
    assert.equal(parsed.interpolation, preset.interpolation);
    assert.equal(parsed.prop, preset.prop);
    assert.equal(parsed.keyframes.length, preset.keyframes.length);
    for (let i = 0; i < parsed.keyframes.length; i++) {
      assert.equal(parsed.keyframes[i].time, preset.keyframes[i].time);
      assert.deepEqual(parsed.keyframes[i].pose, preset.keyframes[i].pose);
      assert.equal(parsed.keyframes[i].label, preset.keyframes[i].label);
    }
  }

  // 순서가 뒤섞인 키프레임도 시각 순으로 정렬해 보정
  const raw = JSON.parse(engine.serializeMotionClip(presets.MOTION_PRESETS[0]));
  raw.keyframes = [raw.keyframes[2], raw.keyframes[0], raw.keyframes[3], raw.keyframes[1]];
  const sorted = engine.parseMotionClipJSON(raw);
  assert.ok(sorted);
  assert.deepEqual(
    sorted.keyframes.map((k) => k.time),
    [0, 1.5, 3, 4.5],
  );
  // 알 수 없는 prop · version 없음 · 라벨 없음도 관대하게 보정
  const loose = JSON.parse(engine.serializeMotionClip(presets.MOTION_PRESETS[1]));
  delete loose.version;
  loose.prop = "weird-prop";
  delete loose.keyframes[0].label;
  const parsedLoose = engine.parseMotionClipJSON(loose);
  assert.ok(parsedLoose);
  assert.equal(parsedLoose.prop, "none");
  assert.equal(parsedLoose.version, 1);
  assert.equal(parsedLoose.keyframes[0].label, undefined);
});

test("parseMotionClipJSON — 잘못된 입력은 null (누락 관절 · NaN · 길이 범위 밖 · 빈 키프레임)", () => {
  const base = JSON.parse(engine.serializeMotionClip(presets.MOTION_PRESETS[0]));
  assert.equal(engine.parseMotionClipJSON(null), null);
  assert.equal(engine.parseMotionClipJSON("not json"), null);
  assert.equal(engine.parseMotionClipJSON("{}"), null);
  assert.equal(engine.parseMotionClipJSON([]), null);

  const badInterp = structuredClone(base);
  badInterp.interpolation = "ease";
  assert.equal(engine.parseMotionClipJSON(badInterp), null);

  const durLow = structuredClone(base);
  durLow.duration = 1;
  assert.equal(engine.parseMotionClipJSON(durLow), null);
  const durHigh = structuredClone(base);
  durHigh.duration = 11;
  assert.equal(engine.parseMotionClipJSON(durHigh), null);

  const noKf = structuredClone(base);
  noKf.keyframes = [];
  assert.equal(engine.parseMotionClipJSON(noKf), null);

  const missingJoint = structuredClone(base);
  delete missingJoint.keyframes[0].pose.joints.leftKnee;
  assert.equal(engine.parseMotionClipJSON(missingJoint), null);

  const nanJoint = structuredClone(base);
  nanJoint.keyframes[0].pose.joints.pelvis = [0, "abc", 0];
  assert.equal(engine.parseMotionClipJSON(nanJoint), null);

  const shortJoint = structuredClone(base);
  shortJoint.keyframes[0].pose.joints.pelvis = [0, 0];
  assert.equal(engine.parseMotionClipJSON(shortJoint), null);

  const timeOut = structuredClone(base);
  timeOut.keyframes[0].time = 99;
  assert.equal(engine.parseMotionClipJSON(timeOut), null);

  const badVersion = structuredClone(base);
  badVersion.version = 2;
  assert.equal(engine.parseMotionClipJSON(badVersion), null);

  // 경계값 2초·10초는 통과, 값 범위는 보정
  const minDur = structuredClone(base);
  minDur.duration = 2;
  minDur.keyframes = [minDur.keyframes[0], { ...minDur.keyframes[1], time: 1 }];
  assert.ok(engine.parseMotionClipJSON(minDur));
  const maxDur = structuredClone(base);
  maxDur.duration = 10;
  assert.ok(engine.parseMotionClipJSON(maxDur));
  const huge = structuredClone(base);
  huge.keyframes[0].pose.joints.pelvis = [999, -999, 450];
  huge.keyframes[0].pose.pelvisOffset = { height: -99, foreAft: 99 };
  const clampParsed = engine.parseMotionClipJSON(huge);
  assert.ok(clampParsed);
  assert.deepEqual(clampParsed.keyframes[0].pose.joints.pelvis, [360, -360, 360]);
  assert.deepEqual(clampParsed.keyframes[0].pose.pelvisOffset, {
    height: types.MOTION_LIMITS.pelvisHeightMin,
    foreAft: types.MOTION_LIMITS.pelvisForeAftMax,
  });
});

// ── 키프레임 편집 불변 함수 ───────────────────────────────────────────
test("키프레임 편집 — 추가(빈 자리로 밀기) · 복제 · 삭제(최소 1개) · 시간 이동 · 루프 길이", () => {
  const base = presets.getMotionPreset("bird-dog");
  assert.ok(base);

  // t=0 자리에 추가하려 하면 겹치지 않는 다음 빈 자리로 밀림
  const added = engine.addKeyframe(base, 0, poseWith({ head: [10, 0, 0] }), "새 자세");
  assert.equal(added.keyframes.length, base.keyframes.length + 1);
  assert.equal(new Set(added.keyframes.map((k) => k.id)).size, added.keyframes.length, "id 유일");
  assert.ok(added.keyframes.some((k) => k.label === "새 자세" && k.time > 0.1), "빈 자리로 이동");
  assert.deepEqual(
    added.keyframes.map((k) => k.time),
    [...added.keyframes.map((k) => k.time)].sort((a, b) => a - b),
    "시각 순 정렬",
  );
  assert.equal(base.keyframes.length, 4, "원본 불변");

  // 복제 — 새 id, 시각 다름
  const dup = engine.duplicateKeyframe(base, 0);
  assert.equal(dup.keyframes.length, 5);
  const copy = dup.keyframes.find((k) => !base.keyframes.some((b) => b.id === k.id));
  assert.ok(copy);
  assert.deepEqual(copy.pose, base.keyframes[0].pose);
  assert.notEqual(copy.time, base.keyframes[0].time);

  // 삭제 — 1개가 될 때까지 가능, 그 뒤엔 그대로
  let cur = base;
  for (let i = 0; i < 3; i++) cur = engine.removeKeyframe(cur, 0);
  assert.equal(cur.keyframes.length, 1);
  const same = engine.removeKeyframe(cur, 0);
  assert.equal(same, cur, "마지막 1개는 삭제 불가");
  assert.equal(engine.removeKeyframe(base, 99), base);

  // 시간 이동 — 범위 제한 + 정렬 재계산
  const moved = engine.moveKeyframeTime(base, 0, 2.2);
  const movedKf = moved.keyframes.find((k) => k.id === base.keyframes[0].id);
  near(movedKf.time, 2.2, 1e-9);
  assert.equal(moved.keyframes.length, 4);
  const clampedNeg = engine.moveKeyframeTime(base, 0, -5);
  near(clampedNeg.keyframes.find((k) => k.id === base.keyframes[0].id).time, 0, 1e-9);
  const clampedMax = engine.moveKeyframeTime(base, 0, 99);
  near(clampedMax.keyframes.find((k) => k.id === base.keyframes[0].id).time, base.duration - 0.01, 1e-9);

  // 라벨 · 포즈 수정
  const labeled = engine.setKeyframeLabel(base, 0, "  네발  ");
  assert.equal(labeled.keyframes.find((k) => k.id === base.keyframes[0].id).label, "네발");
  const blanked = engine.setKeyframeLabel(base, 0, "   ");
  assert.equal(blanked.keyframes.find((k) => k.id === base.keyframes[0].id).label, undefined);
  const posed = engine.updateKeyframePose(base, 0, poseWith({ head: [25, 0, 0] }));
  assert.deepEqual(posed.keyframes.find((k) => k.id === base.keyframes[0].id).pose.joints.head, [25, 0, 0]);
  assert.deepEqual(base.keyframes[0].pose.joints.head, [-5, 0, 0], "원본 불변");

  // 루프 길이 — 2~10 제한, 범위 밖 키프레임은 안쪽으로 당김
  assert.equal(engine.clampClipDuration(0.5), 2);
  assert.equal(engine.clampClipDuration(99), 10);
  assert.equal(engine.clampClipDuration(Number.NaN), 5);
  const shortened = engine.setClipDuration(base, 3);
  assert.equal(shortened.duration, 3);
  for (const k of shortened.keyframes) assert.ok(k.time <= 3 - 0.01 + 1e-9, `키프레임 ${k.time} < 3`);
  assert.equal(engine.setClipDuration(base, 4).duration, 4);
  assert.equal(engine.setClipDuration(base, 20).duration, 10);
  assert.equal(engine.setClipInterpolation(base, "linear").interpolation, "linear");
  assert.equal(engine.setClipProp(base, "kettlebell").prop, "kettlebell");
  assert.equal(engine.findNearestKeyframeIndex(base, 4.6), 3);
  assert.equal(engine.findNearestKeyframeIndex(base, 0.05), 0);
});

// ── 프리셋 5종 ───────────────────────────────────────────────────────
test("기본 프리셋 21종 — 정확한 id · JSON 검증 통과 · 깊은 복사 반환", () => {
  assert.deepEqual(presets.MOTION_PRESET_EXERCISE_IDS, [
    "bird-dog",
    "seated-calf-raise",
    "single-leg-calf-raise",
    "single-leg-hip-thrust",
    "barbell-hip-thrust",
    "glute-bridge",
    "single-leg-glute-bridge",
    "glute-bridge-march",
    "frog-pump",
    "squat",
    "goblet-squat",
    "barbell-back-squat",
    "kettlebell-sumo-squat",
    "wall-sit",
    "sit-to-stand",
    "lunge",
    "reverse-lunge",
    "bulgarian-split-squat",
    "split-squat",
    "dumbbell-reverse-lunge",
    "dumbbell-split-squat",
  ]);
  assert.equal(presets.MOTION_PRESETS.length, 21);
  assert.equal(new Set(presets.MOTION_PRESET_EXERCISE_IDS).size, 21, "운동 id 중복 0");
  assert.equal(presets.hasMotionPreset("barbell-hip-thrust"), true);
  assert.equal(presets.hasMotionPreset("squat"), true);
  for (const preset of presets.MOTION_PRESETS) {
    assert.ok(engine.parseMotionClipJSON(engine.serializeMotionClip(preset)), `${preset.exerciseId} 스키마 통과`);
    assert.ok(preset.duration >= 2 && preset.duration <= 10, "루프 길이 2~10초");
    assert.ok(preset.keyframes.length >= 4, "키프레임 4개 이상");
    for (let i = 1; i < preset.keyframes.length; i++) {
      assert.ok(preset.keyframes[i].time > preset.keyframes[i - 1].time, "시각 오름차순");
    }
    assert.equal(preset.interpolation, "smooth");
    const clone = presets.getMotionPreset(preset.exerciseId);
    assert.ok(clone);
    clone.keyframes[0].pose.joints.pelvis[0] += 99;
    assert.notEqual(clone.keyframes[0].pose.joints.pelvis[0], preset.keyframes[0].pose.joints.pelvis[0], "깊은 복사");
  }
  assert.equal(presets.getMotionPreset("kettlebell-swing"), null, "아직 프리셋 없는 운동은 null");
  assert.equal(presets.hasMotionPreset("kettlebell-swing"), false);
  assert.equal(presets.hasMotionPreset("bird-dog"), true);
});

test("프리셋 · 버드독 — 네발기기에서 반대팔·반대다리 교차 신전 (오른팔+왼다리 ↔ 왼팔+오른다리)", () => {
  const clip = presets.getMotionPreset("bird-dog");
  const kf = (labelPart) => clip.keyframes.find((k) => (k.label ?? "").includes(labelPart));
  const base = kf("네발기기");
  const right = kf("오른팔+왼다리");
  const left = kf("왼팔+오른다리");
  assert.ok(base && right && left, "네발기기 · 오른팔+왼다리 · 왼팔+오른다리 키프레임 존재");

  // 기준(네발기기): 양 무릎·양 손목이 바닥에 닿는다
  const posBase = engine.computeJointWorldPositions(base.pose);
  near(posBase.leftKnee[1], 0.07, 0.02, "왼무릎 바닥");
  near(posBase.rightKnee[1], 0.07, 0.02, "오른무릎 바닥");
  near(posBase.leftWrist[1], 0.112, 0.03, "왼손목 손바닥이 바닥");
  near(posBase.rightWrist[1], 0.112, 0.03, "오른손목 손바닥이 바닥");

  // 오른팔+왼다리 신전: 오른팔은 앞으로 수평, 왼다리는 엉덩이 높이로 곧게 뒤로
  assert.ok(right.pose.joints.rightShoulder[0] <= -130, "오른쪽 어깨 앞으로 들어올림");
  assert.ok(right.pose.joints.leftHip[0] >= 0, "왼쪽 고관절 뒤로 신전");
  near(right.pose.joints.leftKnee[0], 0, 1e-9, "왼쪽 무릎 폄");
  assert.ok(right.pose.joints.leftShoulder[0] >= -60, "왼쪽 어깨는 바닥 지지 유지");
  near(right.pose.joints.rightKnee[0], 90, 1e-9, "오른쪽 무릎은 바닥 지지 유지");
  const posRight = engine.computeJointWorldPositions(right.pose);
  assert.ok(posRight.rightWrist[1] > 0.6, "오른손이 바닥에서 들어올려짐");
  assert.ok(posRight.rightWrist[2] > 0.8, "오른손이 앞(+Z)으로 뻗음");
  near(posRight.leftKnee[1], posRight.leftHip[1], 0.03, "왼다리가 엉덩이 높이로 수평");
  assert.ok(posRight.leftAnkle[2] < posRight.leftHip[2] - 0.5, "왼발이 뒤(-Z)로 뻗음");
  near(posRight.rightKnee[1], 0.07, 0.02, "오른무릎 바닥 지지");
  near(posRight.leftWrist[1], 0.112, 0.03, "왼손목 바닥 지지");

  // 왼팔+오른다리 신전: 정확한 반대 — 종합적으로 거울 대칭
  assert.ok(left.pose.joints.leftShoulder[0] <= -130);
  assert.ok(left.pose.joints.rightHip[0] >= 0);
  near(left.pose.joints.rightKnee[0], 0, 1e-9);
  const posLeft = engine.computeJointWorldPositions(left.pose);
  assert.ok(posLeft.leftWrist[1] > 0.6 && posLeft.leftWrist[2] > 0.8);
  assert.ok(posLeft.rightAnkle[2] < posLeft.rightHip[2] - 0.5);
  near(posLeft.rightKnee[1], posLeft.rightHip[1], 0.03);

  // 교차(반대팔·반대다리) 확인 — 같은 쪽 팔·다리가 함께 들리지 않는다
  assert.ok(right.pose.joints.leftShoulder[0] > -100 && right.pose.joints.rightKnee[0] > 60);
  assert.ok(left.pose.joints.rightShoulder[0] > -100 && left.pose.joints.leftKnee[0] > 60);
});

test("프리셋 · 시티드 카프레이즈 — 무릎 90° 고정, 뒤꿈치만 확실히 올라갔다 내려온다", () => {
  const clip = presets.getMotionPreset("seated-calf-raise");
  assert.equal(clip.prop, "step-box");
  const down = clip.keyframes.find((k) => (k.label ?? "").includes("내림"));
  const up = clip.keyframes.find((k) => (k.label ?? "").includes("최대"));
  assert.ok(down && up);
  for (const k of [down, up]) {
    near(k.pose.joints.leftHip[0], -90, 1e-9, "고관절 90° 굴곡");
    near(k.pose.joints.leftKnee[0], 90, 1e-9, "무릎 90°");
    near(k.pose.joints.rightHip[0], -90, 1e-9);
    near(k.pose.joints.rightKnee[0], 90, 1e-9);
  }
  near(down.pose.joints.leftAnkle[0], 0, 1e-9, "내릴 때 발목 중립");
  assert.ok(up.pose.joints.leftAnkle[0] >= 25, "올릴 때 발목 뒤꿈치 들기 각도");
  assert.ok(up.pose.joints.rightAnkle[0] >= 25, "양발 동일");

  // FK: 발바닥 뒤꿈치(ankle 기준 (0,-0.07,-0.06)) 가 충분히 올라가고, 발가락은 바닥 가까이 유지
  const heelLift = (k) => {
    const pos = engine.computeJointWorldPositions(k.pose);
    const quats = engine.computeJointWorldQuats(k.pose);
    const a = pos.leftAnkle;
    const q = quats.leftAnkle;
    const heel = engine.rotateVecByQuat([0, -0.07, -0.06], q);
    const toe = engine.rotateVecByQuat([0, -0.07, 0.16], q);
    return { heelY: a[1] + heel[1], toeY: a[1] + toe[1], kneeY: pos.leftKnee[1], hipY: pos.leftHip[1] };
  };
  const d = heelLift(down);
  const u = heelLift(up);
  near(d.heelY, 0, 0.02, "내릴 때 뒤꿈치가 바닥");
  near(d.toeY, 0, 0.02, "내릴 때 발가락이 바닥");
  near(u.toeY, 0, 0.02, "올릴 때 발가락은 바닥 유지");
  assert.ok(u.heelY - d.heelY >= 0.08, `뒤꿈치가 8cm 이상 올라감 (${(u.heelY - d.heelY).toFixed(3)}m)`);
  // 앉은 자세 — 무릎이 골반보다 앞(+Z), 허벅지 수평, 정강이 수직
  const posUp = engine.computeJointWorldPositions(up.pose);
  assert.ok(posUp.leftKnee[2] > posUp.leftHip[2] + 0.35, "허벅지가 앞으로 수평");
  near(posUp.leftKnee[1], posUp.leftHip[1], 0.1, "허벅지 수평 높이");
  near(posUp.leftAnkle[1], posUp.leftKnee[1] - 0.4, 0.01, "정강이 수직(무릎 90°)");
});

test("프리셋 · 싱글 레그 카프레이즈 — 한 발 서기, 딛는 발 뒤꿈치가 확실히 들린다", () => {
  const clip = presets.getMotionPreset("single-leg-calf-raise");
  const down = clip.keyframes.find((k) => (k.label ?? "").includes("내림"));
  const up = clip.keyframes.find((k) => (k.label ?? "").includes("최대"));
  assert.ok(down && up);
  near(down.pose.joints.leftAnkle[0], 0, 1e-9);
  assert.ok(up.pose.joints.leftAnkle[0] >= 25, "딛는 왼발 발목 들기");
  // 딛는 다리(왼)는 무릎을 펴고 서 있고, 오른다리는 들어서 발이 바닥에서 떨어져 있다
  near(down.pose.joints.leftHip[0], 0, 1e-9);
  near(down.pose.joints.leftKnee[0], 0, 1e-9);
  const posDown = engine.computeJointWorldPositions(down.pose);
  const posUp = engine.computeJointWorldPositions(up.pose);
  const quatsDown = engine.computeJointWorldQuats(down.pose);
  const quatsUp = engine.computeJointWorldQuats(up.pose);
  const foot = (pos, quats, side) => {
    const a = pos[`${side}Ankle`];
    const q = quats[`${side}Ankle`];
    const heel = engine.rotateVecByQuat([0, -0.07, -0.06], q);
    const toe = engine.rotateVecByQuat([0, -0.07, 0.16], q);
    return { heelY: a[1] + heel[1], toeY: a[1] + toe[1] };
  };
  near(foot(posDown, quatsDown, "left").heelY, 0, 0.02, "내릴 때 왼 뒤꿈치 바닥");
  near(foot(posDown, quatsDown, "left").toeY, 0, 0.02, "내릴 때 왼 발가락 바닥");
  near(foot(posUp, quatsUp, "left").toeY, 0, 0.02, "올릴 때 왼 발가락 바닥 유지");
  assert.ok(
    foot(posUp, quatsUp, "left").heelY - foot(posDown, quatsDown, "left").heelY >= 0.08,
    "왼 뒤꿈치가 8cm 이상 올라감",
  );
  assert.ok(foot(posDown, quatsDown, "right").toeY > 0.05, "드는 오른발은 바닥에서 떨어짐");
  assert.ok(posUp.pelvis[1] > posDown.pelvis[1] + 0.04, "뒤꿈치 들 때 몸이 함께 올라감");
});

test("프리셋 · 싱글 레그 힙 쓰러스트 — 정점에서 어깨–골반–무릎 일직선, 반대 다리 들기, 딛는 발 바닥 유지, 양손 바닥 짚기", () => {
  const clip = presets.getMotionPreset("single-leg-hip-thrust");
  assert.equal(clip.prop, "flat-bench");
  const top = clip.keyframes.find((k) => (k.label ?? "").includes("정점"));
  const bottom = clip.keyframes.find((k) => (k.label ?? "").includes("바닥"));
  assert.ok(top && bottom);

  // 양손은 바닥에 짚는다 — 정점·바닥 모두 양 손목이 바닥 높이(y≈0.06m)까지 내려오고, 손바닥(손 중심)이 지면(y≈0)에 닿는다
  //  (실사 영상·1단계 설명 "양손은 바닥에 짚어요"와 일치 · 손은 어깨보다 앞(+Z)·골반 옆에 놓여 바닥에 평평하게 눕는다)
  for (const k of [top, bottom]) {
    const pos = engine.computeJointWorldPositions(k.pose);
    const quats = engine.computeJointWorldQuats(k.pose);
    for (const side of ["left", "right"]) {
      const w = pos[`${side}Wrist`];
      near(w[1], 0.06, 0.03, `${k.label}: ${side} 손목이 바닥 높이`);
      const palm = engine.rotateVecByQuat([0, -0.062, 0.008], quats[`${side}Wrist`]);
      near(w[1] + palm[1] - 0.056, 0, 0.03, `${k.label}: ${side} 손바닥이 바닥에 닿음`);
      assert.ok(Math.abs(w[0]) > 0.2 && Math.abs(w[0]) < 0.32, `${k.label}: ${side} 손이 골반 옆 바깥쪽`);
      assert.ok(w[2] > pos[`${side}Shoulder`][2] + 0.2, `${k.label}: ${side} 손이 어깨보다 앞(골반 옆)`);
      const handDir = engine.rotateVecByQuat([0, -1, 0], quats[`${side}Wrist`]);
      assert.ok(handDir[2] > 0.9, `${k.label}: ${side} 손이 앞(+Z)을 향해 바닥에 평평하게 눕는다`);
    }
  }
  // 루프 중간(보간)에서도 손은 바닥에서 들리지 않는다
  for (const t of [0.6, 1.8, 2.8]) {
    const pos = engine.computeJointWorldPositions(engine.sampleMotionPoseEuler(clip, t));
    near(pos.leftWrist[1], 0.06, 0.03, `t=${t}초 왼손목 바닥 유지`);
    near(pos.rightWrist[1], 0.06, 0.03, `t=${t}초 오른손목 바닥 유지`);
  }

  const posTop = engine.computeJointWorldPositions(top.pose);
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const shoulder = mid(posTop.leftShoulder, posTop.rightShoulder);
  const hip = mid(posTop.leftHip, posTop.rightHip);
  const knee = posTop.rightKnee; // 딛는 오른다리 무릎
  // 일직선 검증은 시상면(Y·Z 평면)에서 한다 — 좌우 고관절 x 오프셋은 정렬을 벗어나지 않는다
  const v1 = [shoulder[1] - hip[1], shoulder[2] - hip[2]];
  const v2 = [knee[1] - hip[1], knee[2] - hip[2]];
  const len1 = Math.hypot(...v1);
  const len2 = Math.hypot(...v2);
  const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (len1 * len2);
  assert.ok(cos <= -0.999, `정점 어깨–골반–무릎 일직선 (cos=${cos.toFixed(4)})`);
  near(shoulder[1], hip[1], 0.02, "정점 어깨·골반 높이 같음(몸통 수평)");
  near(knee[1], hip[1], 0.02, "정점 무릎·골반 높이 같음(허벅지 수평)");
  near(shoulder[1], 0.48, 0.02, "정점 높이 (벤치 0.42m 위 어깨)");

  // 딛는 오른발은 정점·바닥 모두 바닥에 평평하게
  for (const k of [top, bottom]) {
    const pos = engine.computeJointWorldPositions(k.pose);
    const quats = engine.computeJointWorldQuats(k.pose);
    const a = pos.rightAnkle;
    const heel = engine.rotateVecByQuat([0, -0.07, -0.06], quats.rightAnkle);
    const toe = engine.rotateVecByQuat([0, -0.07, 0.16], quats.rightAnkle);
    near(a[1] + heel[1], 0, 0.03, "딛는 발 뒤꿈치 바닥");
    near(a[1] + toe[1], 0, 0.03, "딛는 발 발가락 바닥");
  }

  // 반대(왼) 다리는 들어서 발이 바닥에서 확실히 떨어짐
  for (const k of [top, bottom]) {
    const pos = engine.computeJointWorldPositions(k.pose);
    assert.ok(pos.leftAnkle[1] > 0.25, `드는 왼발이 바닥에서 떨어짐 (${pos.leftAnkle[1].toFixed(2)}m)`);
    assert.ok(pos.leftKnee[1] > pos.rightKnee[1] - 0.02, "드는 왼무릎이 딛는 무릎보다 높거나 같음");
  }
  assert.ok(top.pose.joints.leftHip[0] < top.pose.joints.rightHip[0], "왼쪽 고관절이 굴곡(다리 들기)");
  near(top.pose.joints.rightHip[0], 0, 1e-9);
  near(top.pose.joints.rightKnee[0], 90, 1e-9);

  // 바닥 자세: 골반이 정점보다 확실히 낮고, 어깨는 벤치 높이 유지(견갑골 지지)
  const posBottom = engine.computeJointWorldPositions(bottom.pose);
  const shoulderB = mid(posBottom.leftShoulder, posBottom.rightShoulder);
  assert.ok(posBottom.pelvis[1] < posTop.pelvis[1] - 0.15, "바닥에서 골반이 15cm 이상 내려옴");
  near(shoulderB[1], shoulder[1], 0.03, "어깨(견갑골)는 벤치에 지지된 채 높이 유지");
  assert.ok(bottom.pose.joints.rightKnee[0] > 100, "바닥에서 딛는 무릎 더 굽음");
});

test("프리셋 · 바벨 힙 쓰러스트 — 벤치에 견갑골·정점 일직선·양발 바닥·골반 위 패드 바벨을 양손으로 잡기", () => {
  const clip = presets.getMotionPreset("barbell-hip-thrust");
  assert.equal(clip.prop, "barbell-bench");
  assert.equal(clip.duration, 4);
  assert.equal(clip.keyframes.length, 4);
  const bottom = clip.keyframes[0];
  const top = clip.keyframes[1];
  assert.ok((bottom.label ?? "").includes("내림"));
  assert.ok((top.label ?? "").includes("정점"));
  assert.deepEqual(clip.keyframes[2].pose, top.pose, "2초 정점 유지 — 키프레임 1과 같은 자세");
  assert.deepEqual(clip.keyframes[3].pose, bottom.pose, "3초 천천히 내림 — 키프레임 0과 같은 자세");

  const posTop = engine.computeJointWorldPositions(top.pose);
  const posBottom = engine.computeJointWorldPositions(bottom.pose);
  const quatsTop = engine.computeJointWorldQuats(top.pose);
  const quatsBottom = engine.computeJointWorldQuats(bottom.pose);
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const barAt = (pos, quats) => {
    const off = engine.rotateVecByQuat(types.HIP_THRUST_BARBELL_ANCHOR, quats.pelvis);
    return [pos.pelvis[0] + off[0], pos.pelvis[1] + off[1], pos.pelvis[2] + off[2]];
  };
  const handAt = (pos, quats, side) => {
    const w = pos[`${side}Wrist`];
    const off = engine.rotateVecByQuat([0, -0.062, 0.008], quats[`${side}Wrist`]);
    return [w[0] + off[0], w[1] + off[1], w[2] + off[2]];
  };

  // 정점: 어깨–골반–무릎 일직선 (어깨·골반·무릎 y=0.47m) · 정강이 수직
  const shoulderTop = mid(posTop.leftShoulder, posTop.rightShoulder);
  const hipTop = mid(posTop.leftHip, posTop.rightHip);
  const kneeTop = mid(posTop.leftKnee, posTop.rightKnee);
  near(shoulderTop[1], hipTop[1], 0.01, "정점 어깨·골반 높이 같음(몸통 수평)");
  near(kneeTop[1], hipTop[1], 0.01, "정점 무릎·골반 높이 같음(허벅지 수평)");
  near(shoulderTop[1], 0.47, 0.02, "정점 높이 — 벤치 패드(0.42m) 위에 어깨가 얹힘");
  const v1 = [shoulderTop[1] - hipTop[1], shoulderTop[2] - hipTop[2]];
  const v2 = [kneeTop[1] - hipTop[1], kneeTop[2] - hipTop[2]];
  const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2));
  assert.ok(cos <= -0.999, `정점 어깨–골반–무릎 일직선 (cos=${cos.toFixed(4)})`);
  near(posTop.leftAnkle[2], posTop.leftKnee[2], 0.01, "정점 왼 정강이 수직");
  near(posTop.rightAnkle[2], posTop.rightKnee[2], 0.01, "정점 오른 정강이 수직");

  // 견갑골 하단(어깨)은 벤치 앞 가장자리(z=-0.11) 안쪽 패드 위 — 골반은 벤치 밖(앞)
  assert.ok(shoulderTop[2] < -0.11 && shoulderTop[2] > -0.32, `어깨가 벤치 가장자리 안쪽 (${shoulderTop[2].toFixed(2)}m)`);
  assert.ok(shoulderTop[1] > 0.42, "어깨가 벤치 패드 윗면(0.42m)보다 높음");
  assert.ok(posTop.pelvis[2] > -0.11 + 0.2, "골반은 벤치 밖(앞쪽)");

  // 양발바닥: 정점·내림 모두에서 양발 뒤꿈치·발끝이 바닥 y=0에 평평하게 붙어 있다 (양발)
  for (const [k, pos, quats] of [["정점", posTop, quatsTop], ["내림", posBottom, quatsBottom]]) {
    for (const side of ["left", "right"]) {
      const a = pos[`${side}Ankle`];
      const q = quats[`${side}Ankle`];
      const heel = engine.rotateVecByQuat([0, -0.07, -0.06], q);
      const toe = engine.rotateVecByQuat([0, -0.07, 0.16], q);
      near(a[1] + heel[1], 0, 0.02, `${k}: ${side} 뒤꿈치 바닥`);
      near(a[1] + toe[1], 0, 0.02, `${k}: ${side} 발끝 바닥`);
      assert.ok(a[2] > 0.5, `${k}: ${side} 발이 골반 앞(+Z)`);
    }
  }
  // 발이 미끄러지지 않는다 — 정점·내림 양 발목 위치가 같다
  for (const side of ["left", "right"]) {
    near(posBottom[`${side}Ankle`][1], posTop[`${side}Ankle`][1], 0.005, `${side} 발 높이 고정`);
    near(posBottom[`${side}Ankle`][2], posTop[`${side}Ankle`][2], 0.005, `${side} 발 앞뒤 고정`);
    near(posBottom[`${side}Knee`][2], posTop[`${side}Knee`][2], 0.005, `${side} 무릎 앞뒤 고정`);
  }

  // 내림: 골반이 12cm 이상 내려오고, 양 무릎은 더 굽고, 어깨는 벤치 위에 남는다
  assert.ok(posTop.pelvis[1] - posBottom.pelvis[1] >= 0.12, `내림에서 골반이 12cm 이상 내려옴 (${(posTop.pelvis[1] - posBottom.pelvis[1]).toFixed(3)}m)`);
  assert.ok(bottom.pose.joints.leftKnee[0] > 100 && bottom.pose.joints.rightKnee[0] > 100, "내림에서 양 무릎 더 굽힘");
  near(bottom.pose.joints.leftHip[0], bottom.pose.joints.rightHip[0], 1e-9, "양 고관절 같은 각도");
  near(bottom.pose.joints.leftKnee[0], bottom.pose.joints.rightKnee[0], 1e-9, "양 무릎 같은 각도");
  const shoulderBottom = mid(posBottom.leftShoulder, posBottom.rightShoulder);
  assert.ok(shoulderBottom[2] < -0.11, `내림에서도 어깨는 벤치 패드 위 (${shoulderBottom[2].toFixed(2)}m)`);
  assert.ok(shoulderBottom[1] > 0.44 && shoulderBottom[1] < 0.54, "내림에서 어깨 높이 유지(벤치 지지)");
  assert.ok(posBottom.pelvis[1] > 0.25, "내림에서도 골반은 바닥에 닿기 전");

  // 머리: 정점·내림 모두 벤치 패드(윗면 0.42m · z<-0.11) 위에 대인다 — 내림에서 목·머리를 접어 머리가 공중에 뜨지 않는다
  for (const [k, pos, quats] of [["정점", posTop, quatsTop], ["내림", posBottom, quatsBottom]]) {
    const hc = engine.rotateVecByQuat([0, 0.1, 0], quats.head);
    const headCenter = [pos.head[0] + hc[0], pos.head[1] + hc[1], pos.head[2] + hc[2]];
    assert.ok(headCenter[1] > 0.45 && headCenter[1] < 0.56, `${k}: 머리가 벤치 패드 위 높이 (${headCenter[1].toFixed(3)}m)`);
    assert.ok(headCenter[2] < -0.11, `${k}: 머리가 벤치 패드 위(z=${headCenter[2].toFixed(3)})`);
  }

  // 패드 바벨: 골반에 붙어 함께 움직이고 골반 윗면(몸통 위)에 얹힌다
  const barTop = barAt(posTop, quatsTop);
  const barBottom = barAt(posBottom, quatsBottom);
  assert.ok(barTop[1] > posTop.pelvis[1] + 0.1, "정점 바벨이 골반 위");
  assert.ok(barBottom[1] < barTop[1] - 0.12, "바벨이 골반과 함께 내려옴");
  assert.ok(barBottom[1] > posBottom.pelvis[1] + 0.1, "내림 바벨이 골반 위");
  near(barTop[0], 0, 0.02, "바벨 중심 좌우 0");
  near(barTop[2], posTop.pelvis[2] + 0.03, 0.05, "바벨이 골반 앞쪽(힙 접힌 곳)");

  // 양손: 골반 위 바벨을 위에서 감싸 잡는다 — 손 중심이 바벨 중심 바로 위(1~5cm)·앞 3cm 안쪽
  for (const [k, pos, quats, bar] of [["정점", posTop, quatsTop, barTop], ["내림", posBottom, quatsBottom, barBottom]]) {
    for (const side of ["left", "right"]) {
      const hc = handAt(pos, quats, side);
      near(hc[1] - bar[1], 0.02, 0.035, `${k}: ${side} 손이 바벨 위에 얹힘`);
      near(hc[2] - bar[2], 0.03, 0.04, `${k}: ${side} 손이 바벨 앞쪽을 감쌈`);
      assert.ok(Math.abs(hc[0]) > 0.2 && Math.abs(hc[0]) < 0.3, `${k}: ${side} 손이 바벨 패드 바깥 날`);
      assert.ok(Math.sign(hc[0]) === (side === "left" ? 1 : -1), `${k}: ${side} 손 좌우`);
      // 팔꿈치는 몸통 옆(어깨보다 낮게) — 허공·몸통 관통 없음
      assert.ok(pos[`${side}Elbow`][1] < pos[`${side}Shoulder`][1] + 0.02, `${k}: ${side} 팔꿈치가 어깨보다 높지 않음`);
      assert.ok(Math.abs(pos[`${side}Elbow`][0]) > 0.19, `${k}: ${side} 팔꿈치가 몸통 바깥`);
    }
  }
  // 루프 중간(보간)에서도 손이 바벨에서 떨어지지 않는다
  for (const t of [0.25, 0.5, 0.75, 2.5, 3.5]) {
    const p = engine.sampleMotionPoseEuler(clip, t);
    const pos = engine.computeJointWorldPositions(p);
    const quats = engine.computeJointWorldQuats(p);
    const bar = barAt(pos, quats);
    for (const side of ["left", "right"]) {
      const hc = handAt(pos, quats, side);
      near(hc[1] - bar[1], 0.02, 0.04, `t=${t}: ${side} 손이 바벨 위 유지`);
      near(hc[2] - bar[2], 0.03, 0.05, `t=${t}: ${side} 손이 바벨 앞 유지`);
    }
  }

  // 팔은 좌우 대칭
  for (const k of clip.keyframes) {
    for (const j of ["Shoulder", "Elbow", "Wrist"]) {
      assert.deepEqual(k.pose.joints[`right${j}`], engine.mirrorJointEuler(k.pose.joints[`left${j}`]), `${k.label} ${j} 좌우 대칭`);
    }
  }
});

// ── 1차 배치 16종 프리셋 (하체 핵심: 브릿지·힙 4 · 스쿼트 6 · 런지·스플릿 6) ──
const BATCH1_IDS = [
  "glute-bridge",
  "single-leg-glute-bridge",
  "glute-bridge-march",
  "frog-pump",
  "squat",
  "goblet-squat",
  "barbell-back-squat",
  "kettlebell-sumo-squat",
  "wall-sit",
  "sit-to-stand",
  "lunge",
  "reverse-lunge",
  "bulgarian-split-squat",
  "split-squat",
  "dumbbell-reverse-lunge",
  "dumbbell-split-squat",
];

const vMid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/** 신발(박스 + 앞코 구 + 밑창)의 가장 낮은 월드 y — 바닥(y=0) 접지 검증용 */
function shoeLowest(pos, quats, side) {
  const a = pos[`${side}Ankle`];
  const q = quats[`${side}Ankle`];
  let minY = Infinity;
  for (const [hx, hy, hz, c] of [
    [0.0525, 0.031, 0.1125, [0, -0.036, 0.05]],
    [0.056, 0.009, 0.125, [0, -0.062, 0.052]],
  ]) {
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          const r = engine.rotateVecByQuat([c[0] + sx * hx, c[1] + sy * hy, c[2] + sz * hz], q);
          minY = Math.min(minY, a[1] + r[1]);
        }
  }
  for (const dz of [-0.03, 0, 0.03]) {
    const r = engine.rotateVecByQuat([0, -0.03, 0.16 + dz], q);
    minY = Math.min(minY, a[1] + r[1]);
  }
  return minY;
}
const shoeLow = (pose, side) => shoeLowest(engine.computeJointWorldPositions(pose), engine.computeJointWorldQuats(pose), side);
const handCenter = (pos, quats, side) => {
  const w = pos[`${side}Wrist`];
  const o = engine.rotateVecByQuat([0, -0.062, 0.008], quats[`${side}Wrist`]);
  return [w[0] + o[0], w[1] + o[1], w[2] + o[2]];
};
const pelvisBottomY = (pos, quats) => pos.pelvis[1] + engine.rotateVecByQuat([0, -0.116, -0.015], quats.pelvis)[1];
const headCenter = (pos, quats) => {
  const o = engine.rotateVecByQuat([0, 0.1, 0], quats.head);
  return [pos.head[0] + o[0], pos.head[1] + o[1], pos.head[2] + o[2]];
};
const kfByTime = (clip, t) => clip.keyframes.find((k) => Math.abs(k.time - t) < 1e-6);
const kfFirst = (clip, part) => clip.keyframes.find((k) => (k.label ?? "").includes(part));

test("1차 배치 16종 — 전부 프리셋 존재 · 스키마 통과 · 키프레임 4개 이상 · 시각 오름차순(0초 시작) · 2~10초 루프", () => {
  assert.equal(presets.MOTION_PRESETS.length, 21);
  for (const id of BATCH1_IDS) {
    const clip = presets.getMotionPreset(id);
    assert.ok(clip, `${id} 프리셋 존재`);
    assert.equal(clip.exerciseId, id);
    assert.ok(engine.parseMotionClipJSON(engine.serializeMotionClip(clip)), `${id} 스키마 통과`);
    assert.ok(clip.duration >= 2 && clip.duration <= 10, `${id} 루프 길이`);
    assert.ok(clip.keyframes.length >= 4, `${id} 키프레임 4개 이상`);
    assert.equal(clip.keyframes[0].time, 0, `${id} 첫 키프레임 0초`);
    for (let i = 1; i < clip.keyframes.length; i++) {
      assert.ok(clip.keyframes[i].time > clip.keyframes[i - 1].time, `${id} 시각 오름차순`);
      assert.ok(clip.keyframes[i].time < clip.duration, `${id} 키프레임 시각 < 루프 길이`);
    }
    // 키프레임 사이에 실제 자세 변화가 있어야 한다 (정지 자세 금지)
    let maxDelta = 0;
    for (const k of clip.keyframes) {
      for (const j of types.MOTION_JOINT_IDS) {
        for (let a = 0; a < 3; a++) maxDelta = Math.max(maxDelta, Math.abs(k.pose.joints[j][a] - clip.keyframes[0].pose.joints[j][a]));
      }
      maxDelta = Math.max(maxDelta, Math.abs(k.pose.pelvisOffset.height - clip.keyframes[0].pose.pelvisOffset.height) * 400);
    }
    assert.ok(maxDelta >= 30, `${id} 프레임 변화 충분 (${maxDelta.toFixed(1)}°)`);
    // 선 자세([0,0,0] 관절 + 골반 오프셋 0) 그대로인 프리셋은 없다
    assert.ok(
      clip.keyframes.some((k) => types.MOTION_JOINT_IDS.some((j) => k.pose.joints[j].some((v) => Math.abs(v) > 5)) || Math.abs(k.pose.pelvisOffset.height) > 0.05),
      `${id} 선 자세 고정 아님`,
    );
  }
});

test("1차 배치 16종 — 모든 키프레임에서 신발이 바닥(y=0)을 뚫지 않는다 · 루프 전체(보간 포함)에서도 2.5cm 이내", () => {
  for (const id of BATCH1_IDS) {
    const clip = presets.getMotionPreset(id);
    for (const k of clip.keyframes) {
      for (const side of ["left", "right"]) {
        const y = shoeLow(k.pose, side);
        assert.ok(y >= -0.012, `${id} t=${k.time} ${side} 신발이 바닥을 뚫음 (${y.toFixed(3)}m)`);
      }
    }
    // 보간(재생) 중간 프레임에서도 크게 뚫리지 않는다 (미끄러짐 보정 키프레임 포함)
    for (let i = 0; i < 64; i++) {
      const p = engine.sampleMotionPoseEuler(clip, (clip.duration * i) / 64);
      for (const side of ["left", "right"]) {
        const y = shoeLow(p, side);
        assert.ok(y >= -0.025, `${id} 보간 t=${((clip.duration * i) / 64).toFixed(2)} ${side} 신발 뚫림 (${y.toFixed(3)}m)`);
      }
    }
  }
});

test("1차 배치 16종 — 좌우 대칭 프리셋은 모든 키프레임에서 왼/오른 팔·다리가 mirrorJointEuler 거울상", () => {
  const symmetric = ["glute-bridge", "frog-pump", "squat", "goblet-squat", "barbell-back-squat", "kettlebell-sumo-squat", "wall-sit", "sit-to-stand"];
  for (const id of symmetric) {
    const clip = presets.getMotionPreset(id);
    for (const k of clip.keyframes) {
      for (const j of ["Shoulder", "Elbow", "Wrist", "Hip", "Knee", "Ankle"]) {
        assert.deepEqual(
          k.pose.joints[`right${j}`],
          engine.mirrorJointEuler(k.pose.joints[`left${j}`]),
          `${id} t=${k.time} ${j} 좌우 대칭`,
        );
      }
    }
  }
});

test("프리셋 · 글루트 브릿지 — 누워서(골반 · 등 · 머리 매트) 엉덩이 들어 올려 어깨–골반–무릎 일직선, 양발 고정", () => {
  const clip = presets.getMotionPreset("glute-bridge");
  assert.equal(clip.prop, "mat");
  const down = kfFirst(clip, "내림");
  const up = kfFirst(clip, "정점");
  assert.ok(down && up);
  const d = { pos: engine.computeJointWorldPositions(down.pose), q: engine.computeJointWorldQuats(down.pose) };
  const u = { pos: engine.computeJointWorldPositions(up.pose), q: engine.computeJointWorldQuats(up.pose) };

  // 내림: 등을 대고 눕는다 — 골반·등 뒤·머리가 매트에 (y≈0.11~0.13), 무릎은 세워 높이 올라옴
  near(d.pos.pelvis[1], 0.125, 0.02, "내림 골반 높이(매트에 누움)");
  assert.ok(d.pos.chest[1] + engine.rotateVecByQuat([0, 0, -0.125], d.q.chest)[1] <= 0.04, "내림 등이 매트에 닿음");
  assert.ok(headCenter(d.pos, d.q)[1] - 0.113 <= 0.03 && headCenter(d.pos, d.q)[1] - 0.113 >= -0.02, "내림 머리가 매트에 닿음");
  assert.ok(d.pos.leftKnee[1] > 0.35, "내림 무릎 세움");
  near(shoeLow(down.pose, "left"), 0, 0.012, "내림 왼발 바닥");
  near(shoeLow(down.pose, "right"), 0, 0.012, "내림 오른발 바닥");

  // 정점: 어깨–골반–무릎 일직선 (y 0.094 → 0.301 → 0.47), 골반이 12cm 이상 올라감
  const sh = vMid(u.pos.leftShoulder, u.pos.rightShoulder);
  const hip = vMid(u.pos.leftHip, u.pos.rightHip);
  const knee = vMid(u.pos.leftKnee, u.pos.rightKnee);
  const v1 = [sh[1] - hip[1], sh[2] - hip[2]];
  const v2 = [knee[1] - hip[1], knee[2] - hip[2]];
  const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2));
  assert.ok(cos <= -0.998, `정점 어깨–골반–무릎 일직선 (cos=${cos.toFixed(4)})`);
  assert.ok(u.pos.pelvis[1] - d.pos.pelvis[1] >= 0.12, "정점에서 골반이 12cm 이상 올라감");
  assert.ok(sh[1] < 0.14, "정점에서 어깨(위등)는 매트에 지지");
  near(u.pos.leftKnee[2], u.pos.leftAnkle[2], 0.01, "정점 정강이 수직");
  near(u.pos.pelvis[2], 0, 0.01, "골반 위치 고정(앞뒤 미끄러짐 없음)");
  near(headCenter(u.pos, u.q)[1] - 0.113, 0, 0.03, "정점에서도 머리가 매트 위(뚫지 않음)");

  // 양발은 정점·내림 같은 자리 (미끄러지지 않음) + 바닥 평평
  for (const side of ["left", "right"]) {
    for (let a = 0; a < 3; a++) near(u.pos[`${side}Ankle`][a], d.pos[`${side}Ankle`][a], 0.005, `${side} 발 고정`);
    near(shoeLow(up.pose, side), 0, 0.012, `정점 ${side} 발 바닥`);
  }
});

test("프리셋 · 한 발 브릿지 — 오른발로 딛고 왼 무릎을 가슴으로, 왼발은 바닥에서 뜬다", () => {
  const clip = presets.getMotionPreset("single-leg-glute-bridge");
  assert.equal(clip.prop, "mat");
  const down = clip.keyframes[0];
  const up = clip.keyframes[1];
  for (const [k, name] of [[down, "내림"], [up, "정점"]]) {
    assert.ok(shoeLow(k.pose, "right") <= 0.012, `${name} 오른발 바닥`);
    assert.ok(shoeLow(k.pose, "left") > 0.25, `${name} 왼발 바닥에서 뜸 (${shoeLow(k.pose, "left").toFixed(2)}m)`);
    const pos = engine.computeJointWorldPositions(k.pose);
    assert.ok(pos.leftKnee[1] > pos.rightKnee[1] + 0.03, `${name} 왼무릎이 오른무릎보다 위(가슴 쪽으로 당김)`);
  }
  assert.ok(up.pose.pelvisOffset.height - down.pose.pelvisOffset.height >= 0.12, "정점에서 골반 상승");
  near(down.pose.joints.pelvis[0], -90, 1e-9);
  near(down.pose.joints.leftHip[0], -100, 1e-9, "왼 고관절 굴곡(무릎 가슴으로)");
  near(down.pose.joints.rightKnee[0], 126.63, 0.01, "오른 무릎 126.63°(딛는 다리)");
  near(up.pose.joints.rightHip[0], 0, 1e-9, "정점 오른 고관절 신전(일직선)");
  // 정점: 오른 어깨–골반–오른 무릎 일직선
  const pos = engine.computeJointWorldPositions(up.pose);
  const sh = vMid(pos.leftShoulder, pos.rightShoulder);
  const hip = vMid(pos.leftHip, pos.rightHip);
  const v1 = [sh[1] - hip[1], sh[2] - hip[2]];
  const v2 = [pos.rightKnee[1] - hip[1], pos.rightKnee[2] - hip[2]];
  const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2));
  assert.ok(cos <= -0.998, `정점 일직선 (cos=${cos.toFixed(4)})`);
});

test("프리셋 · 브릿지 마치 — 브릿지 높이를 유지한 채 왼발·오른발 번갈아 든다", () => {
  const clip = presets.getMotionPreset("glute-bridge-march");
  assert.equal(clip.prop, "mat");
  assert.equal(clip.duration, 6);
  const hold = kfByTime(clip, 0);
  const left = kfByTime(clip, 1.5);
  const right = kfByTime(clip, 4.5);
  assert.ok(hold && left && right);
  near(hold.pose.pelvisOffset.height, left.pose.pelvisOffset.height - 0, 1e-9, "브릿지 높이 유지(왼)");
  near(hold.pose.pelvisOffset.height, right.pose.pelvisOffset.height - 0, 1e-9, "브릿지 높이 유지(오른)");
  assert.ok(shoeLow(hold.pose, "left") <= 0.012 && shoeLow(hold.pose, "right") <= 0.012, "유지 프레임 양발 바닥");
  assert.ok(shoeLow(left.pose, "left") > 0.15, "왼발 들기");
  assert.ok(shoeLow(left.pose, "right") <= 0.012, "왼발 들 때 오른발 딛고 유지");
  assert.ok(shoeLow(right.pose, "right") > 0.15, "오른발 들기");
  assert.ok(shoeLow(right.pose, "left") <= 0.012, "오른발 들 때 왼발 딛고 유지");
  // 왼쪽 들기 프레임과 오른쪽 들기 프레임은 정확한 거울상 (든 다리 ↔ 든 다리)
  for (const j of ["Hip", "Knee", "Ankle"]) {
    assert.deepEqual(left.pose.joints[`left${j}`], engine.mirrorJointEuler(right.pose.joints[`right${j}`]), `왼 들기 ${j} ↔ 오른 들기 ${j} 거울상`);
    assert.deepEqual(left.pose.joints[`right${j}`], engine.mirrorJointEuler(right.pose.joints[`left${j}`]), `딛는 다리 ${j} 거울상`);
  }
  // 브릿지 유지 프레임은 좌우 대칭
  for (const j of ["Hip", "Knee", "Ankle"]) {
    assert.deepEqual(hold.pose.joints[`right${j}`], engine.mirrorJointEuler(hold.pose.joints[`left${j}`]), `유지 ${j} 좌우 대칭`);
  }
});

test("프리셋 · 개구리 펌프 — 발바닥 맞대고 무릎 벌린 채(개구리) 엉덩이 들어 올리기", () => {
  const clip = presets.getMotionPreset("frog-pump");
  assert.equal(clip.prop, "mat");
  const down = clip.keyframes[0];
  const up = clip.keyframes[1];
  for (const [k, name] of [[down, "내림"], [up, "정점"]]) {
    const pos = engine.computeJointWorldPositions(k.pose);
    const q = engine.computeJointWorldQuats(k.pose);
    // 발바닥이 서로 마주본다 — 왼발 바닥 법선이 안쪽(−X)
    const soleL = engine.rotateVecByQuat([0, -1, 0], q.leftAnkle);
    const soleR = engine.rotateVecByQuat([0, -1, 0], q.rightAnkle);
    assert.ok(soleL[0] < -0.9, `${name} 왼 발바닥 안쪽을 봄 (${soleL[0].toFixed(2)})`);
    assert.ok(soleR[0] > 0.9, `${name} 오른 발바닥 안쪽을 봄 (${soleR[0].toFixed(2)})`);
    // 양 발은 가운데에서 맞대고 있다
    assert.ok(Math.abs(pos.leftAnkle[0]) > 0.04 && Math.abs(pos.leftAnkle[0]) < 0.10, `${name} 왼 발목 가운데`);
    assert.ok(pos.leftAnkle[0] > 0 && pos.rightAnkle[0] < 0, `${name} 좌우 발 위치`);
    // 무릎을 활짝 벌린 개구리 자세
    assert.ok(pos.leftKnee[0] > 0.35 && pos.rightKnee[0] < -0.35, `${name} 무릎 바깥으로 벌림`);
    assert.ok(shoeLow(k.pose, "left") <= 0.03 && shoeLow(k.pose, "left") >= -0.012, `${name} 왼발 바닥 근처`);
  }
  assert.ok(up.pose.pelvisOffset.height - down.pose.pelvisOffset.height >= 0.12, "정점에서 골반 12cm 이상 상승");
  assert.ok(up.pose.joints.leftHip[0] - down.pose.joints.leftHip[0] >= 40, "정점에서 고관절 신전(‑72° → ‑12°)");
  near(up.pose.joints.pelvis[0], -115, 1e-9, "정점 몸통 기울기");
  assert.ok(shoeLow(up.pose, "left") <= 0.03, "정점에서도 발이 바닥에");
});

test("프리셋 · 스쿼트 — 선 자세 → 허벅지 수평 이하 최저(고관절 < 무릎) → 선 자세, 발 고정·팔 앞으로 나란히", () => {
  const clip = presets.getMotionPreset("squat");
  assert.equal(clip.prop, "none");
  const stand = kfFirst(clip, "선 자세");
  const bottom = kfFirst(clip, "최저");
  assert.ok(stand && bottom);
  near(stand.pose.pelvisOffset.height, 0, 1e-9);
  near(stand.pose.joints.leftHip[0], 0, 1e-9);
  const s = engine.computeJointWorldPositions(stand.pose);
  const b = engine.computeJointWorldPositions(bottom.pose);
  // 선 자세: 다리 펴고 서 있음
  near(s.pelvis[1], 0.95, 1e-9);
  near(s.leftKnee[1], 0.47, 0.005);
  // 최저: 깊게 앉음 — 고관절이 무릎보다 낮고(허벅지 수평 아래), 무릎 114.9°, 상체 42° 앞으로
  assert.ok(b.pelvis[1] < 0.55, `최저 골반 높이 (${b.pelvis[1].toFixed(3)}m)`);
  assert.ok(b.leftHip[1] < b.leftKnee[1] - 0.01, `최저 고관절이 무릎보다 낮음 (hip ${b.leftHip[1].toFixed(3)} < knee ${b.leftKnee[1].toFixed(3)})`);
  assert.ok(bottom.pose.joints.leftKnee[0] >= 105, "최저 무릎 굴곡 105° 이상");
  assert.ok(bottom.pose.joints.pelvis[0] >= 35, "최저 상체 앞 기울기 35° 이상");
  // 발 고정: 모든 키프레임에서 발목 위치 같음 (미끄러지지 않음) + 발바닥 평평
  for (const k of clip.keyframes) {
    const p = engine.computeJointWorldPositions(k.pose);
    for (let a = 0; a < 3; a++) near(p.leftAnkle[a], s.leftAnkle[a], 0.006, `t=${k.time} 왼발 고정`);
    near(shoeLow(k.pose, "left"), 0, 0.012, `t=${k.time} 왼발 바닥`);
  }
  // 팔: 최저에서 앞으로 나란히 (손이 어깨보다 0.4m 이상 앞)
  const q = engine.computeJointWorldQuats(bottom.pose);
  const bsh = vMid(b.leftShoulder, b.rightShoulder);
  const bh = vMid(handCenter(b, q, "left"), handCenter(b, q, "right"));
  assert.ok(bh[2] > bsh[2] + 0.4, "최저에서 팔이 앞으로 나란히 뻗음");
  assert.ok(Math.abs(bh[1] - bsh[1]) < 0.25, "팔이 어깨 높이 부근 수평");
});

test("프리셋 · 고블릿 스쿼트 — 케틀벨을 가슴 앞에 안고 상체 세워 앉기 · 깊이는 스쿼트와 같은 수준", () => {
  const clip = presets.getMotionPreset("goblet-squat");
  assert.equal(clip.prop, "kettlebell");
  const stand = kfFirst(clip, "선 자세");
  const bottom = kfFirst(clip, "최저");
  const q = engine.computeJointWorldQuats(bottom.pose);
  const b = engine.computeJointWorldPositions(bottom.pose);
  assert.ok(b.leftHip[1] < b.leftKnee[1], "최저 고관절이 무릎보다 낮음");
  assert.ok(bottom.pose.joints.leftKnee[0] >= 105, "최저 무릎 굴곡");
  assert.ok(bottom.pose.joints.pelvis[0] <= 32, "상체를 세움 (스쿼트보다 덜 기울임)");
  // 케틀벨(오른 손목에 부착) 중심: 가슴 앞·가운데에서 매닮 (좌우 |x|<0.12)
  for (const [k, name] of [[stand, "선 자세"], [bottom, "최저"]]) {
    const pos = engine.computeJointWorldPositions(k.pose);
    const qq = engine.computeJointWorldQuats(k.pose);
    const off = engine.rotateVecByQuat([0, -0.15, 0.015], qq.rightWrist);
    const bell = [pos.rightWrist[0] + off[0], pos.rightWrist[1] + off[1], pos.rightWrist[2] + off[2]];
    assert.ok(Math.abs(bell[0]) < 0.12, `${name} 케틀벨이 몸 가운데`);
    assert.ok(bell[2] > pos.chest[2] + 0.12, `${name} 케틀벨이 가슴 앞`);
    assert.ok(bell[1] > pos.pelvis[1] + 0.05 && bell[1] < pos.chest[1] + 0.1, `${name} 케틀벨이 배·가슴 높이`);
    // 두 손이 가운데에서 모여 손잡이를 잡는다
    const hl = handCenter(pos, qq, "left"), hr = handCenter(pos, qq, "right");
    assert.ok(Math.abs(hl[0] - hr[0]) < 0.2 && Math.abs(hl[1] - hr[1]) < 0.02 && Math.abs(hl[2] - hr[2]) < 0.03, `${name} 양손이 모여 잡음`);
  }
  void q;
});

test("프리셋 · 바벨 백 스쿼트 — 승모근 위 바벨을 양손으로 넓게 잡고 앉기 · 손이 바벨에 붙어 함께 움직임", () => {
  const clip = presets.getMotionPreset("barbell-back-squat");
  assert.equal(clip.prop, "barbell");
  const stand = kfFirst(clip, "선 자세");
  const bottom = kfFirst(clip, "최저");
  for (const [k, name] of [[stand, "선 자세"], [bottom, "최저"]]) {
    const pos = engine.computeJointWorldPositions(k.pose);
    const q = engine.computeJointWorldQuats(k.pose);
    // 바벨(가슴 부착) 중심 — 승모근 위, 목 뒤 어깨선
    const off = engine.rotateVecByQuat([0, 0.128, -0.015], q.chest);
    const bar = [pos.chest[0] + off[0], pos.chest[1] + off[1], pos.chest[2] + off[2]];
    for (const side of ["left", "right"]) {
      const h = handCenter(pos, q, side);
      assert.ok(Math.abs(h[1] - bar[1]) < 0.04, `${name} ${side} 손이 바벨 높이 (dy=${(h[1] - bar[1]).toFixed(3)})`);
      assert.ok(Math.abs(h[2] - bar[2]) < 0.04, `${name} ${side} 손이 바벨 앞뒤 (dz=${(h[2] - bar[2]).toFixed(3)})`);
      assert.ok(Math.abs(h[0]) > 0.28 && Math.abs(h[0]) < 0.5, `${name} ${side} 손이 어깨보다 넓게`);
      assert.ok(Math.sign(h[0]) === (side === "left" ? 1 : -1), `${name} ${side} 손 좌우`);
    }
    const b = pos;
    if (name === "최저") {
      assert.ok(b.leftHip[1] < b.leftKnee[1], "최저 고관절이 무릎보다 낮음");
      assert.ok(k.pose.joints.leftKnee[0] >= 105, "최저 무릎 굴곡");
    }
  }
  // 바벨은 몸통을 따라 움직인다: 최저에서 선 자세보다 0.4m 이상 내려감
  const bs = engine.computeJointWorldPositions(stand.pose), qs = engine.computeJointWorldQuats(stand.pose);
  const bb = engine.computeJointWorldPositions(bottom.pose), qb = engine.computeJointWorldQuats(bottom.pose);
  const barY = (pos, q) => pos.chest[1] + engine.rotateVecByQuat([0, 0.128, -0.015], q.chest)[1];
  assert.ok(barY(bs, qs) - barY(bb, qb) > 0.4, "최저에서 바벨이 0.4m 이상 내려감");
});

test("프리셋 · 케틀벨 스모 스쿼트 — 다리 넓게·발끝 바깥으로 앉고 케틀벨은 다리 사이에", () => {
  const clip = presets.getMotionPreset("kettlebell-sumo-squat");
  assert.equal(clip.prop, "kettlebell");
  const stand = kfFirst(clip, "선 자세");
  const bottom = kfFirst(clip, "최저");
  const s = engine.computeJointWorldPositions(stand.pose);
  const b = engine.computeJointWorldPositions(bottom.pose);
  const qb = engine.computeJointWorldQuats(bottom.pose);
  // 스탠스: 발목 x ±0.285 (어깨 1.5배) — 스쿼트(±0.165)보다 훨씬 넓다
  assert.ok(Math.abs(s.leftAnkle[0]) >= 0.26 && Math.abs(b.leftAnkle[0]) >= 0.26, "넓은 스탠스");
  // 발끝이 바깥(왼발 +X · 오른발 −X) 34° — 모든 키프레임
  for (const k of clip.keyframes) {
    const q = engine.computeJointWorldQuats(k.pose);
    const tl = engine.rotateVecByQuat([0, 0, 1], q.leftAnkle);
    const tr = engine.rotateVecByQuat([0, 0, 1], q.rightAnkle);
    assert.ok(tl[0] > 0.45 && tr[0] < -0.45, `t=${k.time} 발끝 바깥 회전`);
    near(shoeLow(k.pose, "left"), 0, 0.012, `t=${k.time} 왼발 바닥`);
    near(shoeLow(k.pose, "right"), 0, 0.012, `t=${k.time} 오른발 바닥`);
  }
  // 최저: 고관절이 무릎보다 낮고(수평 이하) 무릎이 바깥(x 0.35 이상)으로 벌어짐
  assert.ok(b.leftHip[1] < b.leftKnee[1], "최저 고관절 < 무릎");
  assert.ok(b.leftKnee[0] > 0.35, "무릎 바깥으로 벌림");
  assert.ok(bottom.pose.joints.leftKnee[0] >= 105, "최저 무릎 굴곡");
  // 케틀벨: 다리 사이 가운데, 바닥에서 떠 있다
  for (const [k, name] of [[stand, "선 자세"], [bottom, "최저"]]) {
    const pos = engine.computeJointWorldPositions(k.pose);
    const q = engine.computeJointWorldQuats(k.pose);
    const off = engine.rotateVecByQuat([0, -0.15, 0.015], q.rightWrist);
    const bell = [pos.rightWrist[0] + off[0], pos.rightWrist[1] + off[1], pos.rightWrist[2] + off[2]];
    assert.ok(Math.abs(bell[0]) < 0.12, `${name} 케틀벨이 좌우 가운데`);
    assert.ok(bell[1] > 0.18, `${name} 케틀벨이 바닥 위`);
    assert.ok(Math.abs(bell[0]) < Math.abs(pos.leftKnee[0]) && Math.abs(bell[0]) < Math.abs(pos.rightKnee[0]), `${name} 케틀벨이 다리 사이`);
  }
  void qb;
});

test("프리셋 · 월싯 — 등 벽에 세운 채 미끄러져 내려가 허벅지 수평·무릎 90°로 버티기, 발 고정", () => {
  const clip = presets.getMotionPreset("wall-sit");
  assert.equal(clip.prop, "none");
  const stand = kfByTime(clip, 0);
  const hold = kfByTime(clip, 3);
  assert.ok(stand && hold);
  near(stand.pose.pelvisOffset.height, 0, 1e-9);
  const s = engine.computeJointWorldPositions(stand.pose);
  const h = engine.computeJointWorldPositions(hold.pose);
  // 월싯: 무릎 90° · 허벅지 수평(고관절 = 무릎 높이 0.47) · 정강이 수직 · 몸통 세로
  near(hold.pose.joints.leftHip[0], -90, 1e-9);
  near(hold.pose.joints.leftKnee[0], 90, 1e-9);
  near(h.leftKnee[1], h.leftHip[1], 0.005, "허벅지 수평");
  near(h.leftAnkle[2], h.leftKnee[2], 0.005, "정강이 수직");
  near(h.pelvis[1], 0.55, 0.005, "골반 높이(무릎 90° 의자 높이)");
  assert.ok(hold.pose.joints.pelvis[0] === 0, "등·몸통은 벽에 세로");
  // 발 고정: 모든 키프레임에서 발목 z=0.40 · y=0.07, 평평
  for (const k of clip.keyframes) {
    const p = engine.computeJointWorldPositions(k.pose);
    near(p.leftAnkle[2], 0.4, 0.005, `t=${k.time} 발 앞뒤 고정`);
    near(p.leftAnkle[1], 0.07, 0.005, `t=${k.time} 발 높이 고정`);
    near(shoeLow(k.pose, "left"), 0, 0.012, `t=${k.time} 발바닥`);
  }
  // 골반은 뒤로(벽 쪽) 빠지며 내려간다 · 유지 구간 동안 같은 자리
  assert.ok(hold.pose.pelvisOffset.foreAft < s.pelvis[2] - 0.35, "골반이 벽 쪽(뒤)으로 빠지며 내려감");
  assert.deepEqual(kfByTime(clip, 4.8).pose, hold.pose, "3~4.8초 월싯 유지");
  assert.ok(kfByTime(clip, 5.7).pose.pelvisOffset.height > hold.pose.pelvisOffset.height + 0.1, "5.7초 다시 일어서기");
});

test("프리셋 · 의자 스쿼트(스텝박스) — 박스에 앉아 손 없이 일어나기, 발 고정 · 앉으면 골반이 박스 윗면에", () => {
  const clip = presets.getMotionPreset("sit-to-stand");
  assert.equal(clip.prop, "step-box");
  assert.equal(clip.duration, 6);
  const seat = kfByTime(clip, 0);
  const rise = kfByTime(clip, 1.3);
  const stand = kfByTime(clip, 2.6);
  const s = engine.computeJointWorldPositions(stand.pose);
  const st = engine.computeJointWorldPositions(seat.pose);
  const qst = engine.computeJointWorldQuats(seat.pose);
  // 앉음: 골반 아래가 스텝박스 윗면(0.4045m)에 살짝 닿는다
  near(pelvisBottomY(st, qst), 0.4045, 0.02, "앉았을 때 골반 아래 = 스텝박스 윗면");
  near(seat.pose.joints.leftKnee[0], 95.1, 0.01, "앉은 자세 무릎 95°");
  assert.ok(st.leftKnee[2] > st.pelvis[2] + 0.3, "허벅지가 앞으로 나옴");
  // 일어선 자세: 다리 폄 · 골반이 발 위(앞)로 이동
  near(stand.pose.pelvisOffset.height, 0, 1e-9);
  near(stand.pose.joints.leftHip[0], 0, 1e-9);
  near(s.pelvis[1], 0.95, 1e-9);
  assert.ok(stand.pose.pelvisOffset.foreAft > seat.pose.pelvisOffset.foreAft + 0.3, "일어나며 골반이 앞으로");
  // 일어서는 중: 상체를 앞으로 기울임 (무게 중심을 발 위로)
  assert.ok(rise.pose.joints.pelvis[0] >= 25, "일어서는 중 상체 앞 기울기");
  assert.ok(rise.pose.pelvisOffset.height > seat.pose.pelvisOffset.height + 0.1 && rise.pose.pelvisOffset.height < 0.9, "중간 높이");
  // 발 고정(박스 앞 z=0.40) · 모든 키프레임 발바닥 평평
  for (const k of clip.keyframes) {
    const p = engine.computeJointWorldPositions(k.pose);
    near(p.leftAnkle[2], 0.4, 0.006, `t=${k.time} 발 앞뒤 고정`);
    near(p.leftAnkle[1], 0.07, 0.005, `t=${k.time} 발 높이 고정`);
    near(shoeLow(k.pose, "left"), 0, 0.012, `t=${k.time} 발바닥`);
  }
  // 손을 쓰지 않는다 — 팔은 앞으로 뻗은 자세 유지(어깨 X 음수), 2.6~4초 선 자세 유지
  for (const k of clip.keyframes) assert.ok(k.pose.joints.leftShoulder[0] <= -80, `t=${k.time} 팔 앞으로 뻗음`);
  assert.deepEqual(kfByTime(clip, 4).pose, stand.pose, "2.6~4초 일어선 자세 유지");
});

test("프리셋 · 런지 — 왼발 앞으로 내딛어 앞무릎 90°·뒷무릎 바닥 7.5cm, 상체 세움", () => {
  const clip = presets.getMotionPreset("lunge");
  assert.equal(clip.prop, "none");
  const bottom = kfFirst(clip, "최저");
  const b = engine.computeJointWorldPositions(bottom.pose);
  // 앞(왼) 다리: 무릎 약 90°, 허벅지 수평·정강이 수직, 발바닥 평평
  assert.ok(bottom.pose.joints.leftKnee[0] >= 85 && bottom.pose.joints.leftKnee[0] <= 92, `앞무릎 90° (${bottom.pose.joints.leftKnee[0]})`);
  near(b.leftKnee[1], b.leftHip[1], 0.02, "앞 허벅지 수평");
  near(b.leftAnkle[2], b.leftKnee[2], 0.02, "앞 정강이 수직");
  near(shoeLow(bottom.pose, "left"), 0, 0.012, "앞발 바닥");
  // 뒤(오른) 다리: 무릎이 바닥 7.5cm 위, 앞꿈치로 서 있음(뒤꿈치 들림)
  near(b.rightKnee[1], 0.075, 0.02, "뒷무릎 바닥 7.5cm 위");
  assert.ok(b.rightAnkle[1] > 0.14, "뒷발 뒤꿈치 들림");
  const q = engine.computeJointWorldQuats(bottom.pose);
  const heelR = engine.rotateVecByQuat([0, -0.071, -0.070], q.rightAnkle);
  assert.ok(b.rightAnkle[1] + heelR[1] > 0.04, "뒷발 뒤꿈치는 바닥에서 떠 있음");
  near(shoeLow(bottom.pose, "right"), 0, 0.012, "뒷발 앞꿈치 바닥");
  // 상체는 곧게 세움
  const sh = vMid(b.leftShoulder, b.rightShoulder);
  assert.ok(sh[2] - b.pelvis[2] < 0.12 && sh[1] - b.pelvis[1] > 0.37, "상체 세움");
  // 앞발은 선 자세(z=0)에서 앞으로 내디뎌 z≈0.89로 · 뒷발은 제자리(앞뒤 ±0.05)
  const stand = kfByTime(clip, 0);
  const st = engine.computeJointWorldPositions(stand.pose);
  assert.ok(b.leftAnkle[2] - st.leftAnkle[2] > 0.7, "앞발이 크게 앞으로");
  assert.ok(Math.abs(b.rightAnkle[2] - st.rightAnkle[2]) < 0.08, "뒷발은 거의 제자리");
  // 손은 허리에 (손 중심이 골반 옆 · 골반 높이 부근)
  const hc = handCenter(b, q, "left");
  assert.ok(Math.abs(hc[0]) > 0.13 && Math.abs(hc[0]) < 0.26, "손이 골반 옆");
  assert.ok(Math.abs(hc[1] - b.pelvis[1]) < 0.08, "손이 허리 높이");
});

test("프리셋 · 리버스 런지 — 앞발 제자리, 한 발 뒤로 내딛어 앞무릎 90°·뒷무릎 바닥 7.5cm", () => {
  const clip = presets.getMotionPreset("reverse-lunge");
  assert.equal(clip.prop, "none");
  const bottom = kfFirst(clip, "최저");
  const b = engine.computeJointWorldPositions(bottom.pose);
  assert.ok(bottom.pose.joints.leftKnee[0] >= 85 && bottom.pose.joints.leftKnee[0] <= 93, `앞무릎 90° (${bottom.pose.joints.leftKnee[0]})`);
  near(b.leftKnee[1], b.leftHip[1], 0.02, "앞 허벅지 수평");
  near(b.leftAnkle[2], b.leftKnee[2], 0.02, "앞 정강이 수직");
  near(b.leftAnkle[2], 0, 0.005, "앞발은 제자리(z=0)");
  near(shoeLow(bottom.pose, "left"), 0, 0.012, "앞발 바닥");
  near(b.rightKnee[1], 0.075, 0.02, "뒷무릎 바닥 7.5cm 위");
  assert.ok(b.rightAnkle[2] < -0.6, "뒷발이 뒤로 크게");
  near(shoeLow(bottom.pose, "right"), 0, 0.012, "뒷발 앞꿈치 바닥");
  // 앞발은 모든 키프레임에서 제자리(z=0) · 평평
  for (const k of clip.keyframes) {
    const p = engine.computeJointWorldPositions(k.pose);
    near(p.leftAnkle[2], 0, 0.006, `t=${k.time} 앞발 고정`);
    near(shoeLow(k.pose, "left"), 0, 0.012, `t=${k.time} 앞발 바닥`);
  }
  const stand = kfByTime(clip, 0);
  assert.ok(Math.abs(engine.computeJointWorldPositions(stand.pose).rightAnkle[2]) < 0.005, "선 자세 두 발 모음");
});

test("프리셋 · 불가리안 스쿼트 — 플랫 벤치에 뒷발을 올리고 앞무릎 90°까지 앉기, 최저에서 뒷무릎이 바닥 가까이", () => {
  const clip = presets.getMotionPreset("bulgarian-split-squat");
  assert.equal(clip.prop, "flat-bench");
  const top = kfByTime(clip, 0);
  const bottom = kfFirst(clip, "최저");
  const t = engine.computeJointWorldPositions(top.pose);
  const b = engine.computeJointWorldPositions(bottom.pose);
  // 뒷발(오른발)은 플랫 벤치 윗면(0.424m) 위에 — 모든 키프레임에서 같은 자리
  for (const k of clip.keyframes) {
    const p = engine.computeJointWorldPositions(k.pose);
    near(shoeLow(k.pose, "right"), 0.424, 0.015, `t=${k.time} 뒷발이 벤치 위`);
    near(p.rightAnkle[2], -0.24, 0.01, `t=${k.time} 뒷발 앞뒤 고정`);
    near(p.leftAnkle[2], 0.46, 0.006, `t=${k.time} 앞발 고정`);
    near(shoeLow(k.pose, "left"), 0, 0.012, `t=${k.time} 앞발 바닥`);
  }
  // 최저: 앞무릎 90° · 앞 허벅지 수평 · 뒷무릎은 바닥 11cm 위 & 벤치 앞 가장자리(z=−0.11) 밖
  assert.ok(bottom.pose.joints.leftKnee[0] >= 86 && bottom.pose.joints.leftKnee[0] <= 93, `앞무릎 90° (${bottom.pose.joints.leftKnee[0]})`);
  near(b.leftKnee[1], b.leftHip[1], 0.02, "앞 허벅지 수평");
  assert.ok(b.rightKnee[1] < 0.16 && b.rightKnee[1] > 0.07, `뒷무릎 바닥 가까이 (${b.rightKnee[1].toFixed(3)}m)`);
  // 벤치 패드 아래는 비어 있다(패드 밑면 y=0.35) — 뒷무릎(y<0.16)이 패드보다 아래라 부딪히지 않는다
  assert.ok(b.rightKnee[2] > -0.18 && b.rightKnee[1] + 0.058 < 0.35, "뒷무릎이 벤치 패드 아래·앞 가장자리 부근(안 부딪힘)");
  assert.ok(top.pose.pelvisOffset.height - bottom.pose.pelvisOffset.height > 0.3, "위→아래 30cm 이상");
  assert.ok(t.pelvis[1] > 0.88, "위 자세에서 서 있음");
});

test("프리셋 · 스플릿 스쿼트 — 앞뒤 스플릿 자세(두 발 바닥), 상체 세우고 수직으로 내려 앞무릎 90°", () => {
  const clip = presets.getMotionPreset("split-squat");
  assert.equal(clip.prop, "none");
  const top = kfByTime(clip, 0);
  const bottom = kfFirst(clip, "최저");
  const b = engine.computeJointWorldPositions(bottom.pose);
  // 두 발 모두 바닥 · 모든 키프레임 같은 자리
  for (const k of clip.keyframes) {
    const p = engine.computeJointWorldPositions(k.pose);
    near(p.leftAnkle[2], 0.4, 0.006, `t=${k.time} 앞발 고정`);
    near(p.rightAnkle[2], -0.25, 0.006, `t=${k.time} 뒷발 고정`);
    near(shoeLow(k.pose, "left"), 0, 0.012, `t=${k.time} 앞발 바닥`);
    near(shoeLow(k.pose, "right"), 0, 0.012, `t=${k.time} 뒷발 앞꿈치 바닥`);
  }
  assert.ok(top.pose.pelvisOffset.height > bottom.pose.pelvisOffset.height + 0.3, "높이 변화 30cm 이상");
  assert.ok(bottom.pose.joints.leftKnee[0] >= 85 && bottom.pose.joints.leftKnee[0] <= 92, `최저 앞무릎 90° (${bottom.pose.joints.leftKnee[0]})`);
  near(b.leftKnee[1], b.leftHip[1], 0.02, "최저 앞 허벅지 수평");
  assert.ok(b.rightKnee[1] < 0.13 && b.rightKnee[1] > 0.07, `최저 뒷무릎 바닥 가까이 (${b.rightKnee[1].toFixed(3)}m)`);
  assert.ok(bottom.pose.joints.pelvis[0] <= 12, "상체 세움");
  // 최저에서 골반이 앞뒤로 수직으로 내려온다 (앞뒤 이동 ≤ 0.2m)
  assert.ok(Math.abs(top.pose.pelvisOffset.foreAft - bottom.pose.pelvisOffset.foreAft) <= 0.2, "수직 하강");
});

test("프리셋 · 덤벨 리버스 런지 / 덤벨 스플릿 스쿼트 — 덤벨을 양손에 들고(팔 몸 옆) 같은 하체 동작", () => {
  for (const [id, baseId] of [
    ["dumbbell-reverse-lunge", "reverse-lunge"],
    ["dumbbell-split-squat", "split-squat"],
  ]) {
    const clip = presets.getMotionPreset(id);
    const base = presets.getMotionPreset(baseId);
    assert.equal(clip.prop, "dumbbells", `${id} 소품 = 덤벨(양손)`);
    assert.equal(clip.keyframes.length, base.keyframes.length, `${id} 키프레임 수`);
    for (let i = 0; i < clip.keyframes.length; i++) {
      const k = clip.keyframes[i];
      const bk = base.keyframes[i];
      near(k.time, bk.time, 1e-9, `${id} 시각`);
      for (const j of ["pelvis", "leftHip", "leftKnee", "leftAnkle", "rightHip", "rightKnee", "rightAnkle"]) {
        assert.deepEqual(k.pose.joints[j], bk.pose.joints[j], `${id} t=${k.time} ${j} = ${baseId}`);
      }
      near(k.pose.pelvisOffset.height, bk.pose.pelvisOffset.height, 1e-9);
      near(k.pose.pelvisOffset.foreAft, bk.pose.pelvisOffset.foreAft, 1e-9);
      // 팔은 몸 옆에 내려 덤벨을 든다 — 손이 골반 바깥 옆(±0.24~0.34), 어깨보다 아래
      const pos = engine.computeJointWorldPositions(k.pose);
      const q = engine.computeJointWorldQuats(k.pose);
      for (const side of ["left", "right"]) {
        const h = handCenter(pos, q, side);
        assert.ok(Math.abs(h[0]) > 0.2 && Math.abs(h[0]) < 0.36, `${id} t=${k.time} ${side} 손이 몸 옆`);
        assert.ok(Math.sign(h[0]) === (side === "left" ? 1 : -1), `${id} ${side} 좌우`);
        assert.ok(h[1] < pos[`${side}Shoulder`][1] - 0.4, `${id} t=${k.time} ${side} 팔을 내림`);
      }
      near(shoeLow(k.pose, "left"), 0, 0.012, `${id} t=${k.time} 왼발 바닥`);
    }
    // 좌우 팔 대칭
    for (const k of clip.keyframes) {
      for (const j of ["Shoulder", "Elbow", "Wrist"]) {
        assert.deepEqual(k.pose.joints[`right${j}`], engine.mirrorJointEuler(k.pose.joints[`left${j}`]), `${id} ${j} 대칭`);
      }
    }
  }
});

// ── localStorage 저장소 헬퍼 ───────────────────────────────────────────
test("strength-motion-storage — 운동별 키 저장/불러오기/삭제/목록 · 깨진 값은 null", () => {
  const mem = new Map();
  const fake = {
    get length() {
      return mem.size;
    },
    key(i) {
      return Array.from(mem.keys())[i] ?? null;
    },
    getItem(k) {
      return mem.has(k) ? mem.get(k) : null;
    },
    setItem(k, v) {
      mem.set(k, String(v));
    },
    removeItem(k) {
      mem.delete(k);
    },
  };
  const clip = presets.getMotionPreset("bird-dog");
  assert.equal(storage.strengthMotionStorageKey("bird-dog"), "crewone:strength-motion:v1:bird-dog");
  assert.equal(storage.sanitizeMotionExerciseKey("  Bird Dog! "), "bird-dog");
  assert.equal(storage.sanitizeMotionExerciseKey(""), "custom");
  assert.equal(storage.loadStoredMotion("bird-dog", fake), null);
  assert.equal(storage.hasStoredMotion("bird-dog", fake), false);

  assert.equal(storage.saveStoredMotion(clip, fake), true);
  assert.equal(storage.hasStoredMotion("bird-dog", fake), true);
  const loaded = storage.loadStoredMotion("bird-dog", fake);
  assert.ok(loaded);
  assert.equal(loaded.exerciseId, "bird-dog");
  assert.equal(loaded.keyframes.length, clip.keyframes.length);
  assert.deepEqual(storage.listStoredMotionExerciseIds(fake), ["bird-dog"]);

  const second = { ...presets.getMotionPreset("seated-calf-raise") };
  assert.equal(storage.saveStoredMotion(second, fake), true);
  assert.deepEqual(storage.listStoredMotionExerciseIds(fake), ["bird-dog", "seated-calf-raise"]);

  // 깨진 JSON · 스키마 위반은 null
  fake.setItem(storage.strengthMotionStorageKey("broken"), "{not-json");
  assert.equal(storage.loadStoredMotion("broken", fake), null);
  fake.setItem(storage.strengthMotionStorageKey("bad-schema"), JSON.stringify({ duration: 5 }));
  assert.equal(storage.loadStoredMotion("bad-schema", fake), null);

  storage.removeStoredMotion("bird-dog", fake);
  assert.equal(storage.hasStoredMotion("bird-dog", fake), false);
  assert.equal(storage.loadStoredMotion("bird-dog", fake), null);
  assert.deepEqual(storage.listStoredMotionExerciseIds(fake), ["seated-calf-raise"]);

  // 저장소 차단(용량 초과) 시 false 반환
  const failing = {
    ...fake,
    setItem() {
      throw new Error("QuotaExceededError");
    },
  };
  assert.equal(storage.saveStoredMotion(clip, failing), false);
  assert.equal(storage.saveStoredMotion(clip, null), false);
  assert.equal(storage.loadStoredMotion("bird-dog", null), null);
  assert.deepEqual(storage.listStoredMotionExerciseIds(null), []);
});

test("motionExportFileName — 운동 id 기반 안전한 JSON 파일명", () => {
  const clip = presets.getMotionPreset("single-leg-hip-thrust");
  assert.equal(engine.motionExportFileName(clip), "single-leg-hip-thrust-motion.json");
  assert.equal(engine.motionExportFileName({ ...clip, exerciseId: "", name: "내 모션!" }), "내-모션-motion.json");
});
