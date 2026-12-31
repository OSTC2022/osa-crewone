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
test("기본 프리셋 69종 — 정확한 id · JSON 검증 통과 · 깊은 복사 반환", () => {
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
    "dumbbell-romanian-deadlift",
    "single-leg-dumbbell-rdl",
    "kettlebell-swing",
    "kettlebell-deadlift",
    "step-down",
    "dumbbell-step-up",
    "bodyweight-step-up",
    "calf-raise-straight",
    "calf-raise-bent",
    "weighted-seated-calf-raise",
    "heel-drop-eccentric",
    "tibialis-raise",
    "single-leg-balance",
    "pogo-hop",
    "dead-bug",
    "hollow-body-hold",
    "dumbbell-russian-twist",
    "plank",
    "shoulder-tap-plank",
    "mountain-climber",
    "side-plank",
    "donkey-kick",
    "box-squat-touch",
    "squat-jump",
    "single-leg-hip-hinge",
    "hip-airplane",
    "lateral-lunge",
    "curtsy-lunge",
    "rotational-back-extension",
    "heel-walk",
    "toe-walk",
    "clamshell",
    "dumbbell-farmer-carry",
    "suitcase-carry",
    "dumbbell-side-bend",
    "side-plank-hip-dip",
    "superman",
    "plank-up-down",
    "reverse-crunch",
    "bicycle-crunch",
    "side-lying-leg-lift",
    "hip-circle",
    "high-knees",
    "cat-cow",
    "butt-kick",
    "arm-circle",
    "toy-soldier",
    "ankle-circle",
  ]);
  assert.equal(presets.MOTION_PRESETS.length, 69);
  assert.equal(new Set(presets.MOTION_PRESET_EXERCISE_IDS).size, 69, "운동 id 중복 0");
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
  assert.equal(presets.getMotionPreset("leg-press"), null, "아직 프리셋 없는 운동은 null");
  assert.equal(presets.hasMotionPreset("leg-press"), false);
  assert.equal(presets.hasMotionPreset("kettlebell-swing"), true, "2차 배치 프리셋 존재");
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

test("프리셋 · 싱글 레그 힙 쓰러스트 — 정점에서 어깨–골반–무릎 일직선, 반대 다리 들기, 딛는 발 바닥 유지, 양팔은 가슴 앞 X자 교차(바닥 짚지 않음)", () => {
  const clip = presets.getMotionPreset("single-leg-hip-thrust");
  assert.equal(clip.prop, "flat-bench");
  const top = clip.keyframes.find((k) => (k.label ?? "").includes("정점"));
  const bottom = clip.keyframes.find((k) => (k.label ?? "").includes("바닥"));
  assert.ok(top && bottom);

  // 양손은 바닥을 짚지 않고 가슴 앞에 X자로 교차한다(ExRx·ACE Fitness 정석) —
  //  · 가슴 로컬 좌표(가슴 관절 원점 · +X 왼쪽 · +Y 머리쪽 · +Z 가슴 앞면)에서 왼손목은 -X(오른가슴), 오른손목은 +X(왼가슴)로 건너가고
  //  · 두 손목 모두 가슴 앞면(z>0.15m)에 떠 있어 몸통을 뚫지 않는다. 손끝은 반대쪽 어깨·가슴까지 닿는다.
  //  · 지지하는 견갑골을 빼면 팔·손은 바닥(y=0)과 전혀 닿지 않는다(가장 가까운 손목도 y>0.5m).
  const chestLocal = (pos, quats, p) => {
    const pc = pos.chest;
    const qc = quats.chest;
    return engine.rotateVecByQuat([p[0] - pc[0], p[1] - pc[1], p[2] - pc[2]], [-qc[0], -qc[1], -qc[2], qc[3]]);
  };
  const handTip = (pos, quats, side) => {
    const w = pos[`${side}Wrist`];
    const tip = engine.rotateVecByQuat([0, -0.11, 0.008], quats[`${side}Wrist`]);
    return [w[0] + tip[0], w[1] + tip[1], w[2] + tip[2]];
  };
  for (const k of [top, bottom]) {
    const pos = engine.computeJointWorldPositions(k.pose);
    const quats = engine.computeJointWorldQuats(k.pose);
    for (const side of ["left", "right"]) {
      const sign = side === "left" ? 1 : -1;
      const w = pos[`${side}Wrist`];
      const wl = chestLocal(pos, quats, w);
      const el = chestLocal(pos, quats, pos[`${side}Elbow`]);
      const tl = chestLocal(pos, quats, handTip(pos, quats, side));
      assert.ok(sign * wl[0] < -0.005, `${k.label}: ${side} 손목이 가슴 반대쪽으로 교차 (x=${wl[0].toFixed(3)})`);
      assert.ok(Math.abs(wl[0]) < 0.1, `${k.label}: ${side} 손목은 몸통 중앙 부근`);
      assert.ok(wl[2] > 0.15, `${k.label}: ${side} 손목이 가슴 앞면 밖(z=${wl[2].toFixed(3)})`);
      assert.ok(el[2] > 0.14, `${k.label}: ${side} 팔꿈치가 가슴 앞쪽(z=${el[2].toFixed(3)})`);
      assert.ok(sign * tl[0] < -0.05, `${k.label}: ${side} 손끝이 반대쪽 가슴까지 교차 (x=${tl[0].toFixed(3)})`);
      assert.ok(tl[1] > -0.1 && tl[1] < 0.25, `${k.label}: ${side} 손끝이 가슴 높이`);
      // 바닥과 전혀 닿지 않는다 — 손목·손끝·팔꿈치 모두 지면에서 0.5m 이상 위
      assert.ok(w[1] > 0.5, `${k.label}: ${side} 손목이 바닥에서 떨어짐 (y=${w[1].toFixed(3)}m)`);
      assert.ok(handTip(pos, quats, side)[1] > 0.5, `${k.label}: ${side} 손끝이 바닥에서 떨어짐`);
      assert.ok(pos[`${side}Elbow`][1] > 0.5, `${k.label}: ${side} 팔꿈치가 바닥에서 떨어짐`);
    }
    // 왼팔이 오른팔 위(가슴 앞쪽)로 살짝 얹혀 두 전완이 서로 겹치지 않는다
    const wlL = chestLocal(pos, quats, pos.leftWrist);
    const wlR = chestLocal(pos, quats, pos.rightWrist);
    assert.ok(wlL[2] > wlR[2] + 0.02, `${k.label}: 왼손목이 오른손목보다 가슴 앞(위)쪽`);
    assert.ok(wlL[1] > wlR[1] + 0.03, `${k.label}: 왼손은 윗가슴·오른손은 아랫가슴`);
  }
  // 루프 중간(보간)에서도 팔이 가슴 위 교차 자세를 유지하고 바닥과 멀다
  for (const t of [0.6, 1.8, 2.8]) {
    const pose = engine.sampleMotionPoseEuler(clip, t);
    const pos = engine.computeJointWorldPositions(pose);
    const quats = engine.computeJointWorldQuats(pose);
    assert.ok(pos.leftWrist[1] > 0.5, `t=${t}초 왼손목이 바닥에서 떨어짐`);
    assert.ok(pos.rightWrist[1] > 0.5, `t=${t}초 오른손목이 바닥에서 떨어짐`);
    assert.ok(chestLocal(pos, quats, pos.leftWrist)[0] < -0.005, `t=${t}초 왼손이 오른가슴 위 교차 유지`);
    assert.ok(chestLocal(pos, quats, pos.rightWrist)[0] > 0.005, `t=${t}초 오른손이 왼가슴 위 교차 유지`);
    assert.ok(chestLocal(pos, quats, pos.leftWrist)[2] > 0.15, `t=${t}초 왼손이 가슴 앞 유지`);
    assert.ok(chestLocal(pos, quats, pos.rightWrist)[2] > 0.15, `t=${t}초 오른손이 가슴 앞 유지`);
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
  assert.equal(presets.MOTION_PRESETS.length, 69);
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
// ── 2차 배치 22종 프리셋 (힌지·스텝업·카프·점프·코어·플랭크) ──
const BATCH2_IDS = [
  "dumbbell-romanian-deadlift",
  "single-leg-dumbbell-rdl",
  "kettlebell-swing",
  "kettlebell-deadlift",
  "step-down",
  "dumbbell-step-up",
  "bodyweight-step-up",
  "calf-raise-straight",
  "calf-raise-bent",
  "weighted-seated-calf-raise",
  "heel-drop-eccentric",
  "tibialis-raise",
  "single-leg-balance",
  "pogo-hop",
  "dead-bug",
  "hollow-body-hold",
  "dumbbell-russian-twist",
  "plank",
  "shoulder-tap-plank",
  "mountain-climber",
  "side-plank",
  "donkey-kick",
];
const BATCH2_STEPBOX_IDS = ["step-down", "dumbbell-step-up", "bodyweight-step-up", "calf-raise-bent", "weighted-seated-calf-raise", "heel-drop-eccentric"];
const BATCH2_SYMMETRIC = [
  "dumbbell-romanian-deadlift",
  "dumbbell-russian-twist",
  "calf-raise-straight",
  "calf-raise-bent",
  "weighted-seated-calf-raise",
  "heel-drop-eccentric",
  "tibialis-raise",
  "pogo-hop",
  "hollow-body-hold",
  "plank",
];
const BOX_TOP = 0.4045;

const kfById = (clip, id) => clip.keyframes.find((k) => k.id === id);
const jw = (pose) => ({ pos: engine.computeJointWorldPositions(pose), q: engine.computeJointWorldQuats(pose) });
const ptOff = (pos, q, joint, local) => {
  const o = engine.rotateVecByQuat(local, q[joint]);
  return [pos[joint][0] + o[0], pos[joint][1] + o[1], pos[joint][2] + o[2]];
};
/** 신발 점들 중 스텝박스(윗면 0.4045·x/z ±0.26) 부피 안으로 뚫고 들어간 최대 깊이 */
function boxPenetration(pose, side) {
  const pos = engine.computeJointWorldPositions(pose);
  const q = engine.computeJointWorldQuats(pose);
  const a = pos[`${side}Ankle`];
  const qq = q[`${side}Ankle`];
  let worst = 0;
  const pts = [];
  for (const [hx, hy, hz, c] of [
    [0.0525, 0.031, 0.1125, [0, -0.036, 0.05]],
    [0.056, 0.009, 0.125, [0, -0.062, 0.052]],
  ]) {
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          const r = engine.rotateVecByQuat([c[0] + sx * hx, c[1] + sy * hy, c[2] + sz * hz], qq);
          pts.push([a[0] + r[0], a[1] + r[1], a[2] + r[2]]);
        }
  }
  for (const dz of [-0.03, 0, 0.03]) {
    const r = engine.rotateVecByQuat([0, -0.030, 0.16 + dz], qq);
    pts.push([a[0] + r[0], a[1] + r[1], a[2] + r[2]]);
  }
  for (const p of pts) {
    if (Math.abs(p[0]) < 0.26 && Math.abs(p[2]) < 0.26 && p[1] < BOX_TOP && p[1] > 0.02) worst = Math.max(worst, BOX_TOP - p[1]);
  }
  return worst;
}

test("2차 배치 22종 — 전부 프리셋 존재 · 스키마 통과 · 시각 오름차순(0초 시작) · 2~10초 루프 · 서 있는 기본 자세 고정 아님", () => {
  for (const id of BATCH2_IDS) {
    const clip = presets.getMotionPreset(id);
    assert.ok(clip, `${id} 프리셋 존재`);
    assert.equal(clip.exerciseId, id);
    assert.ok(engine.parseMotionClipJSON(engine.serializeMotionClip(clip)), `${id} 스키마 통과`);
    assert.ok(clip.duration >= 2 && clip.duration <= 10, `${id} 루프 길이 2~10초`);
    assert.ok(clip.keyframes.length >= 4, `${id} 키프레임 4개 이상`);
    assert.equal(clip.keyframes[0].time, 0, `${id} 첫 키프레임 0초`);
    for (let i = 1; i < clip.keyframes.length; i++) {
      assert.ok(clip.keyframes[i].time > clip.keyframes[i - 1].time, `${id} 시각 오름차순`);
      assert.ok(clip.keyframes[i].time < clip.duration, `${id} 키프레임 시각 < 루프 길이`);
    }
    // 선 자세(모든 관절 0 · 골반 오프셋 0) 그대로인 프레임은 없다 — 운동 자세가 어딘가에는 크게 잡혀 있다
    const hasRealPose = clip.keyframes.some(
      (k) =>
        types.MOTION_JOINT_IDS.some((j) => k.pose.joints[j].some((v) => Math.abs(v) >= 15)) || Math.abs(k.pose.pelvisOffset.height) >= 0.1,
    );
    assert.ok(hasRealPose, `${id} 운동 자세가 잡혀 있다 (선 자세 아님)`);
    // 키프레임 사이에 실제 자세 변화가 있어야 한다 (완전 정지 클립 금지)
    let maxDelta = 0;
    for (const k of clip.keyframes) {
      for (const j of types.MOTION_JOINT_IDS) {
        for (let a = 0; a < 3; a++) maxDelta = Math.max(maxDelta, Math.abs(k.pose.joints[j][a] - clip.keyframes[0].pose.joints[j][a]));
      }
      maxDelta = Math.max(maxDelta, Math.abs(k.pose.pelvisOffset.height - clip.keyframes[0].pose.pelvisOffset.height) * 400);
    }
    assert.ok(maxDelta >= 1.5, `${id} 프레임 변화 있음 (${maxDelta.toFixed(1)}°)`);
  }
  assert.equal(new Set(BATCH2_IDS).size, 22, "2차 배치 id 중복 0");
  assert.equal(presets.MOTION_PRESETS.length, 69, "전체 프리셋 69종 (5 기존 + 16 1차 + 22 2차 + 26 3차)");
});

test("2차 배치 22종 — 모든 키프레임에서 신발이 바닥(y=0)을 뚫지 않는다 · 루프 전체(보간 포함)에서도 2.5cm 이내 · 스텝박스 관통 3cm 이내", () => {
  for (const id of BATCH2_IDS) {
    const clip = presets.getMotionPreset(id);
    for (const k of clip.keyframes) {
      for (const side of ["left", "right"]) {
        const y = shoeLow(k.pose, side);
        assert.ok(y >= -0.012, `${id} t=${k.time} ${side} 신발이 바닥을 뚫음 (${y.toFixed(3)}m)`);
      }
    }
    for (let i = 0; i < 96; i++) {
      const p = engine.sampleMotionPoseEuler(clip, (clip.duration * i) / 96);
      for (const side of ["left", "right"]) {
        const y = shoeLow(p, side);
        assert.ok(y >= -0.025, `${id} 보간 t=${((clip.duration * i) / 96).toFixed(2)} ${side} 신발 뚫림 (${y.toFixed(3)}m)`);
      }
    }
  }
  for (const id of BATCH2_STEPBOX_IDS) {
    const clip = presets.getMotionPreset(id);
    assert.equal(clip.prop, "step-box", `${id} 소품 = 40cm 스텝박스`);
    for (let i = 0; i < 160; i++) {
      const p = engine.sampleMotionPoseEuler(clip, (clip.duration * i) / 160);
      for (const side of ["left", "right"]) {
        const pen = boxPenetration(p, side);
        assert.ok(pen <= 0.03, `${id} 보간 t=${((clip.duration * i) / 160).toFixed(2)} ${side} 스텝박스 관통 (${pen.toFixed(3)}m)`);
      }
    }
  }
});

test("2차 배치 22종 — 좌우 대칭 프리셋은 모든 키프레임에서 왼/오른 팔·다리가 mirrorJointEuler 거울상", () => {
  for (const id of BATCH2_SYMMETRIC) {
    const clip = presets.getMotionPreset(id);
    for (const k of clip.keyframes) {
      for (const j of ["Shoulder", "Elbow", "Wrist", "Hip", "Knee", "Ankle"]) {
        const m = engine.mirrorJointEuler(k.pose.joints[`left${j}`]);
        const r = k.pose.joints[`right${j}`];
        for (let a = 0; a < 3; a++) assert.ok(Math.abs(m[a] - r[a]) < 0.02, `${id} t=${k.time} ${j} 좌우 대칭 (${m} vs ${r})`);
      }
    }
  }
});

test("프리셋 · 덤벨 루마니안 데드리프트 — 힙 힌지(상체 70°+)에 무릎 20°만 굽히고, 덤벨이 무릎 앞에 붙는다", () => {
  const clip = presets.getMotionPreset("dumbbell-romanian-deadlift");
  assert.equal(clip.prop, "dumbbells");
  const top = kfById(clip, "rdl-0");
  const bot = kfById(clip, "rdl-1");
  assert.ok(top && bot);
  // 선 자세: 골반 오프셋 0, 골반 기울기 0
  near(top.pose.pelvisOffset.height, 0, 1e-9, "선 자세 높이 0");
  near(top.pose.joints.pelvis[0], 0, 1e-9, "선 자세 골반 0°");
  // 최저: 상체를 72° 숙이고 무릎 19.5° 굽힘 — 정강이 거의 세로
  near(bot.pose.joints.pelvis[0], 72, 0.01, "최저 골반 기울기 72°");
  near(bot.pose.joints.leftKnee[0], 19.5, 0.15, "최저 무릎 굽힘 19.5°");
  assert.ok(bot.pose.pelvisOffset.foreAft <= -0.04, "엉덩이가 벽 뒤로 밀림(뒤로 -0.06m)");
  const { pos, q } = jw(bot.pose);
  const db = handCenter(pos, q, "left");
  // 덤벨 중심이 무릎 관절 높이(0.47) 부근 · 정강이 앞 (z 0.13m)
  near(db[1], pos.leftKnee[1], 0.06, "덤벨이 무릎 높이에 붙음");
  assert.ok(db[2] > 0.05 && db[2] < 0.17, `덤벨이 무릎·정강이 앞 (z=${db[2].toFixed(3)})`);
  near(shoeLow(bot.pose, "left"), 0, 0.005, "최저에서도 발바닥 고정");
  near(pos.leftAnkle[2], 0, 0.005, "발 고정(미끄러짐 없음)");
});

test("프리셋 · 한 발 덤벨 데드리프트 — 한 발 서서 몸통·든 다리가 T자 수평, 무게는 정강이 앞·반대팔은 옆으로", () => {
  const clip = presets.getMotionPreset("single-leg-dumbbell-rdl");
  const top = kfById(clip, "slrdl-0");
  const bot = kfById(clip, "slrdl-1");
  assert.ok(top && bot);
  near(top.pose.joints.pelvis[0], 0, 1e-9, "선 자세");
  assert.ok(shoeLow(top.pose, "right") > 0.02, "시작부터 든 발이 살짝 뜸");
  near(shoeLow(top.pose, "left"), 0, 0.005, "딛는 왼발 바닥");
  const { pos } = jw(bot.pose);
  near(bot.pose.joints.pelvis[0], 70, 0.01, "최저 골반 기울기 70°");
  // 뒤로 든 오른 다리가 엉덩이 높이로 수평
  near(pos.rightKnee[1], pos.leftHip[1], 0.05, "든 다리 엉덩이 높이(수평)");
  assert.ok(pos.rightAnkle[2] < -0.8, `든 발이 뒤로 길게 뻗음 (z=${pos.rightAnkle[2].toFixed(2)})`);
  assert.ok(shoeLow(bot.pose, "right") > 0.5, "든 발이 바닥에서 높이 뜸");
  near(shoeLow(bot.pose, "left"), 0, 0.005, "딛는 왼발 고정");
  // Balanced arm out to side, weight arm low
  assert.ok(pos.leftWrist[0] > 0.5, "균형 팔이 옆으로 뻗음");
  assert.ok(pos.rightWrist[1] < 0.6, "무게 든 팔이 정강이 앞까지 내려옴");
});

test("프리셋 · 케틀벨 스윙 — 뒤로 스윙(무릎 뒤) → 엉덩이 스냅으로 팔을 편 채 가슴·어깨 높이 정점", () => {
  const clip = presets.getMotionPreset("kettlebell-swing");
  assert.equal(clip.prop, "kettlebell");
  const bot = kfById(clip, "swing-0");
  const top = kfById(clip, "swing-1");
  assert.ok(bot && top);
  const B = jw(bot.pose);
  const T = jw(top.pose);
  const bellB = ptOff(B.pos, B.q, "rightWrist", [0, -0.15, 0.015]);
  const bellT = ptOff(T.pos, T.q, "rightWrist", [0, -0.15, 0.015]);
  // 뒤로 스윙: 상체 62° 힌지 · 무릎 34° · 케틀벨이 무릎 뒤(허벅지 뒤쪽, z<0)
  near(bot.pose.joints.pelvis[0], 62, 0.01, "뒤로 스윙 상체 62°");
  near(bot.pose.joints.leftKnee[0], 34, 0.2, "무릎 34°");
  assert.ok(Math.abs(bellB[0]) < 0.05, "케틀벨이 몸 가운데");
  assert.ok(bellB[2] < -0.05, `뒤로 스윙 케틀벨이 무릎 뒤 (z=${bellB[2].toFixed(3)})`);
  assert.ok(bellB[1] > 0.4 && bellB[1] < 0.62, `뒤로 스윙 케틀벨 높이 (${bellB[1].toFixed(2)})`);
  // 정점: 몸 일직선(골반 0°) · 팔을 편 채 · 케틀벨이 가슴·어깨 높이
  near(top.pose.joints.pelvis[0], 0, 0.01, "정점 몸 일직선(골반 0°)");
  assert.ok(Math.abs(top.pose.joints.rightElbow[0]) < 10, "정점 팔을 폄(팔꿈치 굽힘 10° 미만)");
  near(bellT[1], T.pos.rightShoulder[1], 0.08, "정점 케틀벨이 어깨 높이");
  assert.ok(bellT[2] > 0.45, `정점 케틀벨이 앞으로 크게 (z=${bellT[2].toFixed(2)})`);
  // 두 손이 함께 손잡이를 잡음
  assert.ok(Math.hypot(B.pos.leftWrist[0] - B.pos.rightWrist[0], B.pos.leftWrist[1] - B.pos.rightWrist[1]) < 0.12, "뒤로 스윙 두 손 모임");
  assert.ok(Math.hypot(T.pos.leftWrist[0] - T.pos.rightWrist[0], T.pos.leftWrist[1] - T.pos.rightWrist[1]) < 0.12, "정점 두 손 모임");
  near(shoeLow(bot.pose, "left"), 0, 0.01, "뒤로 스윙 발바닥");
  near(shoeLow(top.pose, "left"), 0, 0.01, "정점 발바닥");
});

test("프리셋 · 케틀벨 데드리프트 — 케틀벨을 두 발 사이 바닥에 내렸다가 등 평평하게 들어 올린다", () => {
  const clip = presets.getMotionPreset("kettlebell-deadlift");
  assert.equal(clip.prop, "kettlebell");
  const top = kfById(clip, "kbdl-0");
  const bot = kfById(clip, "kbdl-1");
  assert.ok(top && bot);
  const B = jw(bot.pose);
  const T = jw(top.pose);
  const bellB = ptOff(B.pos, B.q, "rightWrist", [0, -0.15, 0.015]);
  const bellT = ptOff(T.pos, T.q, "rightWrist", [0, -0.15, 0.015]);
  // 바닥: 케틀벨 구(반지름 0.085) 밑면이 바닥에 닿음 · 두 발 사이 가운데
  near(bellB[1], 0.085, 0.02, "케틀벨이 바닥에 놓임(구 중심 y=0.085)");
  assert.ok(Math.abs(bellB[0]) < 0.05, "케틀벨이 두 발 사이 가운데");
  assert.ok(bellB[2] > -0.05 && bellB[2] < 0.12, "케틀벨이 발 앞쪽");
  near(bot.pose.joints.pelvis[0], 78, 0.01, "최저 상체 78° 힌지");
  assert.ok(bot.pose.joints.leftKnee[0] > 85, "최저에서 무릎 깊게 굽힘(바닥까지 앉음)");
  near(shoeLow(bot.pose, "left"), 0, 0.01, "최저 발바닥");
  // 선 자세: 몸 upright, 케틀벨이 허벅지 높이
  near(bot.pose.pelvisOffset.height, top.pose.pelvisOffset.height - 0.39, 0.02, "최저에서 골반 39cm 내려감");
  near(top.pose.joints.pelvis[0], 0, 1e-9, "선 자세 골반 0°");
  assert.ok(bellT[1] > 0.55 && bellT[1] < 0.8, `선 자세 케틀벨 허벅지 높이 (${bellT[1].toFixed(2)})`);
  assert.ok(top.pose.joints.leftKnee[0] < 10, "선 자세 무릎 폄");
});

test("프리셋 · 스텝다운 — 박스 위 한 발로 버티며 반대 발끝을 박스 바로 뒤 바닥에 톡", () => {
  const clip = presets.getMotionPreset("step-down");
  assert.equal(clip.prop, "step-box");
  const start = kfById(clip, "step-down-0");
  const bot = kfById(clip, "step-down-1");
  assert.ok(start && bot);
  near(shoeLow(start.pose, "left"), BOX_TOP, 0.01, "시작 왼발 박스 위");
  near(shoeLow(start.pose, "right"), BOX_TOP, 0.01, "시작 오른발 박스 위");
  near(start.pose.pelvisOffset.height, 0.395, 0.02, "박스 위에 선 골반 높이(+0.4m)");
  // 최저: 왼발은 박스 위 그대로 · 오른발 발끝만 바닥 · 박스 뒤(z<-0.26)
  near(shoeLow(bot.pose, "left"), BOX_TOP, 0.01, "최저 왼발 박스 위 유지");
  near(shoeLow(bot.pose, "right"), 0, 0.01, "최저 오른발 발끝이 바닥에 톡");
  const B = jw(bot.pose);
  const toeR = ptOff(B.pos, B.q, "rightAnkle", [0, -0.071, 0.177]);
  assert.ok(toeR[2] < -0.26, `발끝이 박스 바로 뒤 (z=${toeR[2].toFixed(3)})`);
  assert.ok(toeR[2] > -0.42, "박스에서 멀리 뻗지 않음");
  assert.ok(bot.pose.joints.leftKnee[0] > 95, "박스 위 무릎 깊게 굽힘(지지 다리)");
  // 상체 살짝 앞 + 두 팔 앞으로
  assert.ok(bot.pose.joints.pelvis[0] > 10 && bot.pose.joints.pelvis[0] < 30, "상체 살짝 앞으로");
  assert.ok(B.pos.leftWrist[2] > B.pos.leftShoulder[2] + 0.3, "두 팔 앞으로 뻗음");
  assert.ok(bot.pose.pelvisOffset.height < start.pose.pelvisOffset.height - 0.3, "골반이 30cm 이상 내려감");
});

test("프리셋 · 덤벨/맨몸 스텝업 — 한 발 박스 위 → 밀어 올라 두 발 나란히(무릎 폄) → 반대 발부터 내려오기", () => {
  for (const id of ["dumbbell-step-up", "bodyweight-step-up"]) {
    const clip = presets.getMotionPreset(id);
    assert.equal(clip.prop, "step-box", `${id} 소품 스텝박스`);
    const s = kfById(clip, `${id}-0`);
    const split = kfById(clip, `${id}-1`);
    const push = kfById(clip, `${id}-2`);
    const top = kfById(clip, `${id}-3`);
    const end = kfById(clip, `${id}-6`);
    assert.ok(s && split && push && top && end, `${id} 주요 키프레임`);
    near(shoeLow(s.pose, "left"), 0, 0.01, `${id} 시작 왼발 바닥`);
    near(shoeLow(s.pose, "right"), 0, 0.01, `${id} 시작 오른발 바닥`);
    near(s.pose.pelvisOffset.height, 0, 0.01, `${id} 시작 골반 높이 0`);
    near(shoeLow(split.pose, "left"), BOX_TOP, 0.01, `${id} 왼발 박스 위`);
    near(shoeLow(split.pose, "right"), 0, 0.01, `${id} 오른발 바닥 유지`);
    assert.ok(shoeLow(push.pose, "right") > 0.05, `${id} 밀어 올라갈 때 오른발이 바닥에서 뜸`);
    near(shoeLow(push.pose, "left"), BOX_TOP, 0.01, `${id} 왼발은 박스 위`);
    near(shoeLow(top.pose, "left"), BOX_TOP, 0.01, `${id} 정점 왼발 박스 위`);
    near(shoeLow(top.pose, "right"), BOX_TOP, 0.01, `${id} 정점 오른발 박스 위`);
    near(top.pose.pelvisOffset.height, 0.405, 0.015, `${id} 정점 골반 +0.4m`);
    assert.ok(top.pose.joints.leftKnee[0] < 8 && top.pose.joints.rightKnee[0] < 8, `${id} 정점에서 무릎 끝까지 폄`);
    near(shoeLow(end.pose, "left"), 0, 0.01, `${id} 끝 왼발 바닥`);
    near(shoeLow(end.pose, "right"), 0, 0.01, `${id} 끝 오른발 바닥`);
  }
});

test("프리셋 · 양발 카프레이즈 / 정강이 앞 들기 / 한 발 균형 — 발끝·뒤꿈치 축 접지로 발목만 움직인다", () => {
  // 양발 카프레이즈: 서서 두 뒤꿈치 최대(+30°대) → 3초 천천히 내림
  const crs = presets.getMotionPreset("calf-raise-straight");
  const d = kfById(crs, "crs-0");
  const u = kfById(crs, "crs-1");
  assert.ok(d && u);
  assert.ok(u.pose.joints.leftAnkle[0] > 25, "뒤꿈치 최대 들기(발목 30°+)");
  near(u.pose.joints.rightAnkle[0], u.pose.joints.leftAnkle[0], 0.01, "양발 대칭");
  near(shoeLow(u.pose, "left"), 0, 0.005, "올렸을 때도 발끝은 바닥");
  const heelUp = ptOff(...Object.values(jw(u.pose)), "leftAnkle", [0, -0.071, -0.073])[1];
  const heelDown = ptOff(...Object.values(jw(d.pose)), "leftAnkle", [0, -0.071, -0.073])[1];
  assert.ok(heelUp - heelDown > 0.1, `뒤꿈치가 10cm 이상 올라감 (${(heelUp - heelDown).toFixed(3)}m)`);
  assert.ok(u.pose.pelvisOffset.height - d.pose.pelvisOffset.height > 0.06, "골반도 함께 올라감");
  const slow = crs.keyframes.find((k) => k.time === 4.3);
  assert.ok(slow && 4.3 - 1.4 >= 2.8, "정점 유지 후 3초에 걸쳐 천천히 내려옴");

  // 정강이 앞 들기: 뒤꿈치는 바닥 고정, 발끝만 최대로 올림
  const tib = presets.getMotionPreset("tibialis-raise");
  const tf = kfById(tib, "tib-0");
  const tu = kfById(tib, "tib-1");
  const Tu = jw(tu.pose);
  const Tf = jw(tf.pose);
  near(ptOff(Tu.pos, Tu.q, "leftAnkle", [0, -0.071, -0.073])[1], 0, 0.005, "정강이 들기 — 뒤꿈치는 바닥");
  near(ptOff(Tf.pos, Tf.q, "leftAnkle", [0, -0.071, -0.073])[1], 0, 0.005, "내렸을 때 뒤꿈치도 바닥");
  const toeUp = ptOff(Tu.pos, Tu.q, "leftAnkle", [0, -0.071, 0.177])[1];
  const toeDn = ptOff(Tf.pos, Tf.q, "leftAnkle", [0, -0.071, 0.177])[1];
  assert.ok(toeUp - toeDn > 0.08, `발끝이 8cm 이상 올라감 (${(toeUp - toeDn).toFixed(3)}m)`);
  near(shoeLow(tu.pose, "left"), 0, 0.005, "정강이 들기에서도 신발이 바닥을 뚫지 않음");

  // 한 발 서서 균형: 왼발 서기(오른발 9cm) → 오른발 서기(왼발 9cm)
  const slb = presets.getMotionPreset("single-leg-balance");
  const lb = kfById(slb, "slb-1");
  const rb = kfById(slb, "slb-4");
  assert.ok(lb && rb);
  near(shoeLow(lb.pose, "left"), 0, 0.01, "왼발로 지지");
  assert.ok(shoeLow(lb.pose, "right") > 0.05 && shoeLow(lb.pose, "right") < 0.16, `오른발 5~16cm 들기 (${shoeLow(lb.pose, "right").toFixed(3)})`);
  near(shoeLow(rb.pose, "right"), 0, 0.01, "오른발로 지지");
  assert.ok(shoeLow(rb.pose, "left") > 0.05 && shoeLow(rb.pose, "left") < 0.16, "왼발 들기");
  assert.ok(lb.pose.joints.leftShoulder[2] >= 28, "균형 팔을 살짝 벌림");
});

test("프리셋 · 계단 카프레이즈 / 천천히 내려가는 카프레이즈 — 박스 뒤 모서리에 발끝만 걸치고 뒤꿈치가 박스 아래로 깊게", () => {
  const crb = presets.getMotionPreset("calf-raise-bent");
  const down = kfById(crb, "crb-0");
  const up = kfById(crb, "crb-1");
  assert.ok(down && up);
  for (const [nm, k] of [["내림", down], ["최대", up]]) {
    const J = jw(k.pose);
    const toe = ptOff(J.pos, J.q, "leftAnkle", [0, -0.071, 0.177]);
    near(toe[1], BOX_TOP, 0.01, `${nm} — 발끝(앞부분)이 박스 윗면에`);
    near(toe[2], -0.25, 0.02, `${nm} — 발끝이 박스 뒤 모서리에`);
    assert.ok(k.pose.joints.leftKnee[0] > 12 && k.pose.joints.leftKnee[0] < 25, `${nm} — 무릎 15~20° 살짝 굽힘`);
  }
  const heelUp = ptOff(...Object.values(jw(up.pose)), "leftAnkle", [0, -0.071, -0.073])[1];
  const heelDown = ptOff(...Object.values(jw(down.pose)), "leftAnkle", [0, -0.071, -0.073])[1];
  assert.ok(heelUp > BOX_TOP + 0.05, `정점 뒤꿈치가 박스 위로 (${heelUp.toFixed(3)})`);
  assert.ok(heelDown < BOX_TOP - 0.05, `내림 뒤꿈치가 박스 아래로 깊게 (${heelDown.toFixed(3)})`);
  assert.ok(heelUp - heelDown > 0.15, "뒤꿈치 가동 범위 15cm 이상");

  const hde = presets.getMotionPreset("heel-drop-eccentric");
  const hu = kfById(hde, "hde-0");
  const hd = kfById(hde, "hde-2");
  assert.ok(hu && hd);
  assert.ok(hu.pose.joints.leftKnee[0] < 8, "무릎 곧게(이심 수축 카프레이즈)");
  const heelHu = ptOff(...Object.values(jw(hu.pose)), "leftAnkle", [0, -0.071, -0.073])[1];
  const heelHd = ptOff(...Object.values(jw(hd.pose)), "leftAnkle", [0, -0.071, -0.073])[1];
  assert.ok(heelHu > BOX_TOP + 0.08, "정점 뒤꿈치 높이");
  assert.ok(heelHd < BOX_TOP - 0.06, "내림 뒤꿈치가 박스 아래로");
  assert.ok(hd.time - 0.6 >= 2.9, "정점 유지 후 3초에 걸쳐 천천히 내려옴");
  near(shoeLow(hu.pose, "left"), BOX_TOP, 0.01, "정점 발끝은 박스 위");
  near(shoeLow(hd.pose, "left"), BOX_TOP - 0.094, 0.02, "내림 — 신발 가장 낮은 곳은 박스 아래 뒤꿈치");
});

test("프리셋 · 중량 시티드 카프레이즈 — 박스에 앉아 무릎 90°, 손은 무릎 위에 얹고 뒤꿈치만 들기", () => {
  const clip = presets.getMotionPreset("weighted-seated-calf-raise");
  assert.equal(clip.prop, "step-box");
  const down = kfById(clip, "wscr-0");
  const up = kfById(clip, "wscr-1");
  assert.ok(down && up);
  for (const [nm, k] of [["내림", down], ["최대", up]]) {
    near(k.pose.joints.leftHip[0], -90, 0.01, `${nm} 고관절 90°`);
    near(k.pose.joints.leftKnee[0], 90, 0.01, `${nm} 무릎 90°`);
    const J = jw(k.pose);
    // 앉은 골반이 박스 윗면 부근 · 손은 무릎 위 허벅지에
    assert.ok(k.pose.pelvisOffset.height > -0.46 && k.pose.pelvisOffset.height < -0.33, `${nm} 앉은 높이`);
    const palm = ptOff(J.pos, J.q, "leftWrist", [0, -0.062, 0.008]);
    assert.ok(Math.abs(palm[0] - 0.09) < 0.05 && palm[2] > 0.2 && palm[2] < 0.42, `${nm} 손이 무릎 위 허벅지 (${palm.map((v) => v.toFixed(2))})`);
  }
  assert.ok(up.pose.joints.leftAnkle[0] > 28, "정점 발목 30°+ (뒤꿈치 최대)");
  assert.ok(up.pose.pelvisOffset.height - down.pose.pelvisOffset.height > 0.06, "뒤꿈치와 함께 무릎·골반이 올라감");
  near(shoeLow(down.pose, "left"), 0, 0.005, "내림 발바닥");
  near(shoeLow(up.pose, "left"), 0, 0.005, "정점 발끝은 바닥");
});

test("프리셋 · 포고 점프 — 무릎 거의 편 채 발 앞부분으로 톡 튀고 공중에서 발끝을 당긴다", () => {
  const clip = presets.getMotionPreset("pogo-hop");
  assert.equal(clip.duration, 2);
  const ground = clip.keyframes.filter((k) => k.label.includes("접지"));
  const air = clip.keyframes.filter((k) => k.label.includes("공중"));
  assert.equal(ground.length, 4, "접지 4회");
  assert.equal(air.length, 4, "공중 4회");
  for (const k of ground) {
    near(shoeLow(k.pose, "left"), 0, 0.005, "접지 — 발 앞부분 바닥");
    assert.ok(k.pose.joints.leftAnkle[0] > 20, "접지 — 발목으로 밀어 올림(발뒤꿈치 듦)");
    assert.ok(k.pose.joints.leftKnee[0] < 12, "접지 — 무릎 거의 폄");
  }
  for (const k of air) {
    assert.ok(shoeLow(k.pose, "left") > 0.06, "공중 — 발이 바닥에서 뜸");
    assert.ok(k.pose.joints.leftAnkle[0] < -8, "공중 — 발끝을 정강이 쪽으로 당김(배측굴곡)");
    assert.ok(k.pose.joints.leftKnee[0] < 12, "공중 — 무릎 거의 폄 유지");
  }
});

test("프리셋 · 데드버그 — 누워 테이블탑 → 오른팔+왼다리 → 복귀 → 왼팔+오른다리 교차 신전", () => {
  const clip = presets.getMotionPreset("dead-bug");
  assert.equal(clip.prop, "mat");
  const tt = kfById(clip, "dead-bug-0");
  const rl = kfById(clip, "dead-bug-1");
  const lr = kfById(clip, "dead-bug-3");
  assert.ok(tt && rl && lr);
  for (const k of [tt, rl, lr]) near(k.pose.joints.pelvis[0], -90, 0.01, "등을 매트에 대고 누움");
  const T = jw(tt.pose);
  // 테이블탑: 허벅지 세로(무릎이 엉덩이 위) · 정강이 수평(발목이 무릎과 같은 높이) · 팔은 천장으로
  assert.ok(T.pos.leftKnee[1] > 0.45, "테이블탑 — 무릎 들어 올림");
  near(T.pos.leftAnkle[1], T.pos.leftKnee[1], 0.03, "테이블탑 — 정강이 수평");
  assert.ok(T.pos.leftAnkle[2] > T.pos.leftKnee[2] + 0.3, "테이블탑 — 무릎보다 앞에 정강이");
  assert.ok(T.pos.leftWrist[1] > 0.55, "팔을 천장으로 뻗음");
  // 오른팔 + 왼다리: 오른팔은 머리 쪽(어깨 -176° → 팔이 머리 뒤로), 왼다리는 펴서 바닥 쪽(무릎 낮게)
  const R = jw(rl.pose);
  assert.ok(rl.pose.joints.rightShoulder[0] < -160, "오른팔을 머리 쪽으로 ");
  assert.ok(R.pos.rightWrist[2] < -0.8, `오른손이 머리 위로 뻗음 (z=${R.pos.rightWrist[2].toFixed(2)})`);
  assert.ok(R.pos.leftKnee[1] < 0.22, "왼다리를 바닥 쪽으로 낮게 폄");
  near(rl.pose.joints.leftKnee[0], 0, 0.01, "왼 무릎 폄");
  assert.ok(shoeLow(rl.pose, "left") > 0.03, "왼발이 바닥을 뚫지 않고 떠 있음");
  // 반대쪽은 그대로(거울상)
  assert.ok(rl.pose.joints.leftShoulder[0] > -100 && rl.pose.joints.rightKnee[0] > 80, "반대 팔·다리는 테이블탑 유지");
  assert.ok(lr.pose.joints.leftShoulder[0] < -160 && lr.pose.joints.rightKnee[0] < 1, "왼팔+오른다리 교대");
});

test("프리셋 · 할로우 바디 홀드 — 허리·등을 매트에 붙이고 팔은 머리 위, 다리 펴서 뒤꿈치 15cm", () => {
  const clip = presets.getMotionPreset("hollow-body-hold");
  assert.equal(clip.prop, "mat");
  for (const k of clip.keyframes) {
    near(k.pose.joints.pelvis[0], -90, 0.01, "등을 매트에 대고 누움");
    const J = jw(k.pose);
    // 허리·등 뒤가 매트에 붙어 있음 (y≈0)
    const back = ptOff(J.pos, J.q, "chest", [0, 0.02, -0.125]);
    near(back[1], 0, 0.03, "등이 매트에 붙음");
    assert.ok(k.pose.joints.leftShoulder[0] < -165, "두 팔을 머리 위로 길게 뻗음");
    near(k.pose.joints.leftKnee[0], 0, 1, "두 다리를 곧게 폄");
  }
  const k0 = kfById(clip, "hollow-0");
  const heel = shoeLow(k0.pose, "left");
  assert.ok(heel > 0.11 && heel < 0.2, `뒤꿈치가 바닥에서 약 15cm (${heel.toFixed(3)}m)`);
  near(k0.pose.joints.leftHip[0], -6.5, 0.5, "다리를 살짝 든 각도");
});

test("프리셋 · 덤벨 러시안 트위스트 — 앉아 상체 45°·무릎 90°, 가슴 앞 무게를 흉추로 좌우로 돌린다", () => {
  const clip = presets.getMotionPreset("dumbbell-russian-twist");
  const c = kfById(clip, "twist-0");
  const r = kfById(clip, "twist-1");
  const l = kfById(clip, "twist-4");
  assert.ok(c && r && l);
  for (const k of [c, r, l]) {
    near(k.pose.joints.pelvis[0], -45, 0.01, "상체 뒤로 45° 기울임");
    near(k.pose.joints.leftKnee[0], 101, 0.01, "무릎 90° 굽힘 고정");
    near(shoeLow(k.pose, "left"), 0, 0.01, "발바닥 바닥 고정");
    near(k.pose.joints.leftKnee[0], c.pose.joints.leftKnee[0], 0.01, "무릎 고정");
  }
  const C = jw(c.pose), R = jw(r.pose), L = jw(l.pose);
  const hc = [handCenter(C.pos, C.q, "left"), handCenter(C.pos, C.q, "right")];
  near((hc[0][0] + hc[1][0]) / 2, 0, 0.03, "가운데일 때 무게가 몸 가운데");
  // 오른쪽: 흉추가 돌아 두 손이 오른쪽(-x)으로
  assert.ok(r.pose.joints.spine[1] < -8 && r.pose.joints.chest[1] < -8, "오른쪽 — 흉추 회전");
  assert.ok(R.pos.leftWrist[0] < -0.05 && R.pos.rightWrist[0] < -0.15, "오른쪽 — 두 손이 오른쪽(-x)으로");
  assert.ok(l.pose.joints.spine[1] > 8 && l.pose.joints.chest[1] > 8, "왼쪽 — 흉추 반대로 회전");
  assert.ok(L.pos.leftWrist[0] > 0.15 && L.pos.rightWrist[0] > 0.05, "왼쪽 — 두 손이 왼쪽(+x)으로");
  // 두 손은 가슴 앞에 모여 있음
  for (const [nm, J] of [["가운데", C], ["오른쪽", R], ["왼쪽", L]]) {
    assert.ok(Math.hypot(J.pos.leftWrist[0] - J.pos.rightWrist[0], J.pos.leftWrist[1] - J.pos.rightWrist[1]) < 0.2, `${nm} 두 손이 함께`);
  }
});

test("프리셋 · 플랭크 / 어깨 터치 / 마운틴 클라이머 — 팔꿈치·손·발끝 접지 위에서 몸이 일직선", () => {
  // 플랭크: 팔꿈치 어깨 바로 아래 · 팔뚝 바닥 · 발끝 접지 · 몸통(어깨–골반–발목) 일직선
  const plank = presets.getMotionPreset("plank");
  const p0 = kfById(plank, "plank-0");
  const J = jw(p0.pose);
  near(J.pos.leftElbow[0], J.pos.leftShoulder[0], 0.02, "팔꿈치가 어깨 바로 아래");
  near(J.pos.leftElbow[1], 0.058, 0.02, "팔꿈치(팔뚝)가 바닥에");
  assert.ok(Math.abs(J.pos.leftWrist[2] - J.pos.leftElbow[2] - 0.26) < 0.03, "팔뚝이 앞으로 바닥에");
  near(shoeLow(p0.pose, "left"), 0, 0.01, "발끝이 바닥에");
  const sh = vMid(J.pos.leftShoulder, J.pos.rightShoulder);
  const hip = vMid(J.pos.leftHip, J.pos.rightHip);
  const ank = vMid(J.pos.leftAnkle, J.pos.rightAnkle);
  const cosPlank = ((hip[1] - sh[1]) * (ank[1] - hip[1]) + (hip[2] - sh[2]) * (ank[2] - hip[2])) / (Math.hypot(hip[1] - sh[1], hip[2] - sh[2]) * Math.hypot(ank[1] - hip[1], ank[2] - hip[2]));
  assert.ok(cosPlank > 0.995, `머리–어깨–골반–발끝 일직선 (cos=${cosPlank.toFixed(4)})`);
  assert.ok(hip[1] > 0.25 && hip[1] < 0.33, "엉덩이가 처지거나 솟지 않음");

  // 어깨 터치: 하이 플랭크(팔 폄·손바닥 바닥) → 한 손으로 반대 어깨 터치
  const stp = presets.getMotionPreset("shoulder-tap-plank");
  const base = kfById(stp, "stp-0");
  const tapR = kfById(stp, "stp-1");
  const tapL = kfById(stp, "stp-4");
  assert.ok(base && tapR && tapL);
  const B = jw(base.pose);
  near(ptOff(B.pos, B.q, "leftWrist", [0, -0.062, 0.008])[1] - 0.056, 0, 0.01, "하이 플랭크 — 왼손바닥 바닥");
  near(ptOff(B.pos, B.q, "rightWrist", [0, -0.062, 0.008])[1] - 0.056, 0, 0.01, "하이 플랭크 — 오른손바닥 바닥");
  assert.ok(base.pose.joints.leftElbow[0] === 0 && base.pose.joints.rightElbow[0] === 0, "팔을 편 상태");
  near(shoeLow(base.pose, "left"), 0, 0.01, "하이 플랭크 — 발끝 접지");
  const TR = jw(tapR.pose);
  const palmR = ptOff(TR.pos, TR.q, "rightWrist", [0, -0.062, 0.008]);
  near(ptOff(TR.pos, TR.q, "leftWrist", [0, -0.062, 0.008])[1] - 0.056, 0, 0.01, "터치 중 왼손은 바닥 지지");
  assert.ok(palmR[1] > 0.55, "오른손을 들어 올림");
  const dR = Math.hypot(palmR[0] - TR.pos.leftShoulder[0], palmR[1] - TR.pos.leftShoulder[1], palmR[2] - TR.pos.leftShoulder[2]);
  assert.ok(dR < 0.12, `오른손이 왼쪽 어깨에 터치 (거리 ${dR.toFixed(3)}m)`);
  const TL = jw(tapL.pose);
  const palmL = ptOff(TL.pos, TL.q, "leftWrist", [0, -0.062, 0.008]);
  near(ptOff(TL.pos, TL.q, "rightWrist", [0, -0.062, 0.008])[1] - 0.056, 0, 0.01, "반대 터치 중 오른손은 바닥 지지");
  assert.ok(palmL[1] > 0.55, "왼손을 들어 올림");
  const dL = Math.hypot(palmL[0] - TL.pos.rightShoulder[0], palmL[1] - TL.pos.rightShoulder[1], palmL[2] - TL.pos.rightShoulder[2]);
  assert.ok(dL < 0.12, `왼손이 오른쪽 어깨에 터치 (거리 ${dL.toFixed(3)}m)`);

  // 마운틴 클라이머: 하이 플랭크에서 무릎을 가슴으로 번갈아 당김
  const mc = presets.getMotionPreset("mountain-climber");
  const m0 = kfById(mc, "mc-0");
  const mL = kfById(mc, "mc-1");
  const mR = kfById(mc, "mc-3");
  assert.ok(m0 && mL && mR);
  const ML = jw(mL.pose);
  assert.ok(ML.pos.leftKnee[1] > 0.28 && ML.pos.leftKnee[2] > 0.2, "왼 무릎이 가슴 쪽으로 당겨짐");
  assert.ok(mL.pose.joints.leftKnee[0] > 100, "왼 무릎 접힘");
  near(shoeLow(mL.pose, "right"), 0, 0.01, "오른발은 접지 유지");
  assert.ok(shoeLow(mL.pose, "left") > -0.01, "왼발도 바닥을 뚫지 않음");
  const MR = jw(mR.pose);
  assert.ok(MR.pos.rightKnee[1] > 0.28 && MR.pos.rightKnee[2] > 0.2, "오른 무릎이 가슴 쪽으로");
  near(shoeLow(mR.pose, "left"), 0, 0.01, "왼발은 접지 유지");
});

test("프리셋 · 사이드 플랭크 / 도니키 킥 — 옆으로 버티며 발 옆날·팔꿈치 접지, 네발기기에서 다리 뒤·위로", () => {
  const sp = presets.getMotionPreset("side-plank");
  const s0 = kfById(sp, "sp-0");
  const s1 = kfById(sp, "sp-1");
  assert.ok(s0 && s1);
  const S = jw(s0.pose);
  // 옆으로 — 왼쪽이 아래: 왼 어깨가 오른 어깨보다 낮고, 왼 팔꿈치·왼발 옆날이 매트에
  assert.ok(S.pos.leftShoulder[1] < S.pos.rightShoulder[1] - 0.25, "왼쪽이 아래로 누움(어깨 수직 포개짐)");
  near(S.pos.leftElbow[1], 0.058, 0.025, "왼 팔꿈치가 바닥에");
  near(S.pos.leftWrist[1], 0.058, 0.02, "왼 팔뚝이 바닥에");
  near(shoeLow(s0.pose, "left"), 0.02, 0.015, "왼발 옆날이 매트에");
  assert.ok(shoeLow(s0.pose, "right") > 0.08, "위쪽 발은 떠 있음");
  assert.ok(S.pos.leftAnkle[1] > 0.06 && S.pos.leftAnkle[1] < 0.14, "발이 바닥 가까이");
  // 엉덩이 올림 → 일직선 (골반·어깨·발 높이 관계)
  assert.ok(s1.pose.pelvisOffset.height > s0.pose.pelvisOffset.height, "엉덩이 올림");
  const S1 = jw(s1.pose);
  const hipMid = vMid(S1.pos.leftHip, S1.pos.rightHip);
  assert.ok(Math.abs(hipMid[1] - S1.pos.leftAnkle[1]) < 0.4, "몸이 옆으로 길게 누움");
  // 오른팔은 위로 살짝 들거나 몸 옆에
  assert.ok(S1.pos.rightWrist[1] > S1.pos.leftShoulder[1], "위쪽 팔은 몸 위쪽으로");

  // 도니키 킥: 네발기기 → 한쪽 무릎 90° 유지한 채 뒤·위로, 발바닥이 천장을 봄
  const dk = presets.getMotionPreset("donkey-kick");
  assert.equal(dk.prop, "mat");
  const q0 = kfById(dk, "donkey-0");
  const kr = kfById(dk, "donkey-1");
  const kl = kfById(dk, "donkey-3");
  assert.ok(q0 && kr && kl);
  const Q = jw(q0.pose);
  near(Q.pos.leftKnee[1] - 0.058, 0.012, 0.02, "네발기기 — 무릎이 바닥에");
  assert.ok(Q.pos.leftWrist[1] < 0.12, "네발기기 — 손이 바닥에");
  for (const [nm, k, side] of [["오른", kr, "right"], ["왼", kl, "left"]]) {
    const J = jw(k.pose);
    near(J.pos[`${side}Knee`][1], J.pos[`${side}Hip`][1], 0.03, `${nm} 다리 — 허벅지가 엉덩이 높이로 수평`);
    near(k.pose.joints[`${side}Knee`][0], 90, 0.01, `${nm} 다리 — 무릎 90° 유지`);
    assert.ok(J.pos[`${side}Ankle`][1] > 0.8, `${nm} 다리 — 정강이가 위로 올라감`);
    const sole = engine.rotateVecByQuat([0, -1, 0], J.q[`${side}Ankle`]);
    assert.ok(sole[1] > 0.95, `${nm} 다리 — 발바닥이 천장을 봄 (sole.y=${sole[1].toFixed(3)})`);
    // 반대 다리는 네발기기 유지
    const other = side === "right" ? "left" : "right";
    near(J.pos[`${other}Knee`][1] - 0.058, 0.012, 0.02, `${nm} 킥 — 반대 무릎은 바닥 유지`);
  }
});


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

// ── 3차 배치 26종 프리셋 (하체·발목·코어·워밍업) ──
const BATCH3_IDS = [
  "box-squat-touch",
  "squat-jump",
  "single-leg-hip-hinge",
  "hip-airplane",
  "lateral-lunge",
  "curtsy-lunge",
  "rotational-back-extension",
  "heel-walk",
  "toe-walk",
  "clamshell",
  "dumbbell-farmer-carry",
  "suitcase-carry",
  "dumbbell-side-bend",
  "side-plank-hip-dip",
  "superman",
  "plank-up-down",
  "reverse-crunch",
  "bicycle-crunch",
  "side-lying-leg-lift",
  "hip-circle",
  "high-knees",
  "cat-cow",
  "butt-kick",
  "arm-circle",
  "toy-soldier",
  "ankle-circle",
];
const BATCH3_STEPBOX_IDS = ["box-squat-touch", "ankle-circle"];
const BATCH3_SYMMETRIC = ["box-squat-touch", "squat-jump", "arm-circle", "superman", "reverse-crunch", "hip-circle", "cat-cow"];

test("3차 배치 26종 — 전부 프리셋 존재 · 스키마 통과 · 시각 오름차순(0초 시작) · 2~10초 루프 · 서 있는 기본 자세 고정 아님", () => {
  for (const id of BATCH3_IDS) {
    const clip = presets.getMotionPreset(id);
    assert.ok(clip, `${id} 프리셋 존재`);
    assert.equal(clip.exerciseId, id);
    assert.ok(engine.parseMotionClipJSON(engine.serializeMotionClip(clip)), `${id} 스키마 통과`);
    assert.ok(clip.duration >= 2 && clip.duration <= 10, `${id} 루프 길이 2~10초`);
    assert.ok(clip.keyframes.length >= 4, `${id} 키프레임 4개 이상`);
    assert.equal(clip.keyframes[0].time, 0, `${id} 첫 키프레임 0초`);
    for (let i = 1; i < clip.keyframes.length; i++) {
      assert.ok(clip.keyframes[i].time > clip.keyframes[i - 1].time, `${id} 시각 오름차순`);
      assert.ok(clip.keyframes[i].time < clip.duration, `${id} 키프레임 시각 < 루프 길이`);
    }
    const hasRealPose = clip.keyframes.some(
      (k) =>
        types.MOTION_JOINT_IDS.some((j) => k.pose.joints[j].some((v) => Math.abs(v) >= 20)) || Math.abs(k.pose.pelvisOffset.height) >= 0.1,
    );
    assert.ok(hasRealPose, `${id} 운동 자세가 잡혀 있다 (선 자세 아님)`);
    let maxDelta = 0;
    for (const k of clip.keyframes) {
      for (const j of types.MOTION_JOINT_IDS) {
        for (let a = 0; a < 3; a++) maxDelta = Math.max(maxDelta, Math.abs(k.pose.joints[j][a] - clip.keyframes[0].pose.joints[j][a]));
      }
      maxDelta = Math.max(maxDelta, Math.abs(k.pose.pelvisOffset.height - clip.keyframes[0].pose.pelvisOffset.height) * 400);
    }
    assert.ok(maxDelta >= 5, `${id} 프레임 변화 있음 (${maxDelta.toFixed(1)}°)`);
  }
  assert.equal(new Set(BATCH3_IDS).size, 26, "3차 배치 id 중복 0");
  assert.equal(presets.MOTION_PRESETS.length, 69, "전체 프리셋 69종 (5 기존 + 16 1차 + 22 2차 + 26 3차)");
  for (const id of ["dumbbell-farmer-carry", "suitcase-carry", "dumbbell-side-bend"]) {
    assert.ok(["dumbbells", "kettlebell"].includes(presets.getMotionPreset(id).prop), `${id} 손 소품`);
  }
  assert.equal(presets.getMotionPreset("box-squat-touch").prop, "step-box");
  assert.equal(presets.getMotionPreset("ankle-circle").prop, "step-box");
  for (const id of ["heel-walk", "toe-walk", "arm-circle", "high-knees", "butt-kick", "toy-soldier", "squat-jump", "lateral-lunge", "curtsy-lunge", "single-leg-hip-hinge", "hip-airplane"]) {
    assert.equal(presets.getMotionPreset(id).prop, "none", `${id} 맨몸 (소품 없음)`);
  }
});

test("3차 배치 26종 — 모든 키프레임에서 신발이 바닥(y=0)을 뚫지 않는다 · 루프 전체(보간 포함)에서도 2.5cm 이내 · 스텝박스 관통 3cm 이내", () => {
  for (const id of BATCH3_IDS) {
    const clip = presets.getMotionPreset(id);
    for (const k of clip.keyframes) {
      for (const side of ["left", "right"]) {
        const y = shoeLow(k.pose, side);
        assert.ok(y >= -0.012, `${id} t=${k.time} ${side} 신발이 바닥을 뚫음 (${y.toFixed(3)}m)`);
      }
    }
    for (let i = 0; i < 96; i++) {
      const p = engine.sampleMotionPoseEuler(clip, (clip.duration * i) / 96);
      for (const side of ["left", "right"]) {
        const y = shoeLow(p, side);
        assert.ok(y >= -0.025, `${id} 보간 t=${((clip.duration * i) / 96).toFixed(2)} ${side} 신발 뚫림 (${y.toFixed(3)}m)`);
      }
    }
  }
  for (const id of BATCH3_STEPBOX_IDS) {
    const clip = presets.getMotionPreset(id);
    for (let i = 0; i < 160; i++) {
      const p = engine.sampleMotionPoseEuler(clip, (clip.duration * i) / 160);
      for (const side of ["left", "right"]) {
        const pen = boxPenetration(p, side);
        assert.ok(pen <= 0.03, `${id} 보간 t=${((clip.duration * i) / 160).toFixed(2)} ${side} 스텝박스 관통 (${pen.toFixed(3)}m)`);
      }
    }
  }
});

test("3차 배치 26종 — 좌우 대칭 프리셋은 모든 키프레임에서 왼/오른 팔·다리가 mirrorJointEuler 거울상", () => {
  for (const id of BATCH3_SYMMETRIC) {
    const clip = presets.getMotionPreset(id);
    for (const k of clip.keyframes) {
      for (const j of ["Shoulder", "Elbow", "Wrist", "Hip", "Knee", "Ankle"]) {
        const m = engine.mirrorJointEuler(k.pose.joints[`left${j}`]);
        const r = k.pose.joints[`right${j}`];
        for (let a = 0; a < 3; a++) assert.ok(Math.abs(m[a] - r[a]) < 0.02, `${id} t=${k.time} ${j} 좌우 대칭 (${m} vs ${r})`);
      }
    }
  }
});

test("프리셋 · 터치 앤 고 박스 스쿼트 — 엉덩이가 박스 윗면에 살짝 닿자마자 일어서고 팔은 앞으로 뻗는다", () => {
  const clip = presets.getMotionPreset("box-squat-touch");
  const stand = kfById(clip, "bst-0");
  const bot = kfById(clip, "bst-1");
  assert.ok(stand && bot);
  near(stand.pose.pelvisOffset.height, 0, 1e-9, "시작 선 자세 높이 0");
  near(stand.pose.pelvisOffset.foreAft, 0.4, 1e-9, "시작 박스 앞(전방 0.4m)");
  const B = jw(bot.pose);
  near(pelvisBottomY(B.pos, B.q), BOX_TOP, 0.015, "최저에서 엉덩이가 박스 윗면(0.4045)에 살짝 닿음");
  assert.ok(Math.abs(B.pos.pelvis[2]) < 0.26, "엉덩이가 박스 안쪽(앞 모서리 안)");
  assert.ok(bot.pose.joints.leftKnee[0] > 90, "무릎 깊게 굽힘");
  assert.ok(B.pos.leftWrist[2] - B.pos.leftShoulder[2] > 0.4, "두 팔 앞으로 뻗음");
  near(shoeLow(bot.pose, "left"), 0, 0.005, "최저에서 발바닥 고정");
  near(shoeLow(bot.pose, "right"), 0, 0.005, "최저에서 발바닥 고정");
});

test("프리셋 · 스쿼트 점프 — 스쿼트(팔 뒤) → 밀어 올라 공중(무릎 폄) → 발 앞쪽 착지 → 무릎 굽혀 흡수", () => {
  const clip = presets.getMotionPreset("squat-jump");
  const Q = kfById(clip, "sj-1"), L = kfById(clip, "sj-2"), A = kfById(clip, "sj-3"), T = kfById(clip, "sj-4"), AB = kfById(clip, "sj-5");
  assert.ok(Q && L && A && T && AB);
  assert.ok(Q.pose.pelvisOffset.height < -0.4, "스쿼트 최저에서 골반 40cm 이상 내려감");
  assert.ok(Q.pose.joints.leftShoulder[0] > 10, "스쿼트에서 두 팔 뒤로");
  near(shoeLow(L.pose, "left"), 0, 0.01, "밀어 올라 발끝 접지");
  assert.ok(L.pose.joints.leftAnkle[0] > 15, "밀 때 발목 펴짐(발끝 디딤)");
  assert.ok(shoeLow(A.pose, "left") > 0.2, `공중에서 발이 20cm 이상 뜸 (${shoeLow(A.pose, "left").toFixed(3)})`);
  assert.ok(A.pose.pelvisOffset.height > 0.25, "공중 정점 골반 +25cm 이상");
  assert.ok(A.pose.joints.leftKnee[0] < 8, "공중에서 무릎 쭉 폄");
  assert.ok(A.pose.joints.leftShoulder[0] < -140, "공중에서 팔 위로");
  near(shoeLow(T.pose, "left"), 0, 0.01, "착지 순간 발 접지");
  assert.ok(T.pose.joints.leftAnkle[0] > 15, "발 앞쪽으로 먼저 착지");
  assert.ok(AB.pose.pelvisOffset.height < -0.3, "착지 후 무릎 굽혀 충격 흡수");
});

test("프리셋 · 한 발 맨몸 힙 힌지 / 힙 에어플레인 — 한 발로 서서 몸통·든 다리 일직선, 에어플레인은 골반을 돌려 뒤 다리를 옆으로 연다", () => {
  const hh = presets.getMotionPreset("single-leg-hip-hinge");
  const top = kfById(hh, "slhh-0"), bot = kfById(hh, "slhh-1");
  assert.ok(top && bot);
  near(shoeLow(top.pose, "left"), 0, 0.005, "한 발(왼발) 서기");
  assert.ok(shoeLow(top.pose, "right") > 0.02, "시작부터 오른발 살짝 듦");
  near(bot.pose.joints.pelvis[0], 70, 0.01, "최저 골반 기울기 70°");
  const B = jw(bot.pose);
  near(B.pos.rightKnee[1], B.pos.leftHip[1], 0.05, "든 다리 엉덩이 높이(수평)");
  assert.ok(B.pos.rightAnkle[2] < -0.8 && B.pos.rightAnkle[1] > 0.7, "든 다리 뒤·위로 일직선");
  assert.ok(B.pos.leftWrist[1] - B.pos.leftShoulder[1] < -0.45, "두 팔 아래로 늘어뜨림");
  near(shoeLow(bot.pose, "left"), 0, 0.005, "딛는 왼발 고정");

  const ha = presets.getMotionPreset("hip-airplane");
  const hinge = kfById(ha, "ha-1"), open = kfById(ha, "ha-2");
  assert.ok(hinge && open);
  near(hinge.pose.joints.pelvis[0], 68, 0.01, "힌지 골반 기울기 68°");
  const H = jw(hinge.pose), O = jw(open.pose);
  assert.ok(H.pos.rightAnkle[1] > 0.7 && H.pos.rightAnkle[2] < -0.85, "힌지에서 뒤 다리 수평");
  assert.ok(open.pose.joints.pelvis[1] > 20, "골반을 돌려 열기(에어플레인)");
  assert.ok(O.pos.rightAnkle[0] < -0.2, `연 자세에서 뒤 다리가 오른쪽 옆으로 (x=${O.pos.rightAnkle[0].toFixed(2)})`);
  near(O.pos.leftAnkle[0], 0.095, 0.02, "선 왼발은 축 고정(흔들림 없음)");
  near(O.pos.leftAnkle[2], 0, 0.02, "선 왼발은 축 고정(흔들림 없음)");
  near(shoeLow(hinge.pose, "left"), 0, 0.006, "힌지 선 발 접지");
  near(shoeLow(open.pose, "left"), 0, 0.006, "열기 선 발 접지");
});

test("프리셋 · 사이드 런지 / 커시 런지 — 한쪽 무릎 굽혀 앉고 반대 다리 펴기, 커시는 뒤로 교차해 두 무릎 90°", () => {
  const ll = presets.getMotionPreset("lateral-lunge");
  const lowR = kfFirst(ll, "오른쪽 사이드 런지"), lowL = kfFirst(ll, "왼쪽 사이드 런지");
  assert.ok(lowR && lowL);
  for (const [k, bentSide, trailSide] of [[lowR, "right", "left"], [lowL, "left", "right"]]) {
    const J = jw(k.pose);
    assert.ok(k.pose.joints[`${bentSide}Knee`][0] > 80, `${k.label} 굽힌 무릎 80° 이상`);
    assert.ok(k.pose.joints[`${trailSide}Knee`][0] < 10, `${k.label} 반대 다리는 폄`);
    assert.ok(Math.abs(J.pos[`${bentSide}Ankle`][0]) > 0.28, `${k.label} 내딛은 발 옆으로 크게`);
    assert.ok(Math.abs(J.pos[`${trailSide}Ankle`][0]) > 0.6, `${k.label} 반대 발은 멀리 옆`);
    near(shoeLow(k.pose, "left"), 0, 0.01, `${k.label} 왼발 접지`);
    near(shoeLow(k.pose, "right"), 0, 0.01, `${k.label} 오른발 접지`);
    assert.ok(J.pos.leftWrist[2] - J.pos.leftShoulder[2] > 0.35, `${k.label} 두 팔 가슴 앞으로`);
    assert.ok(J.pos.leftWrist[1] < J.pos.leftShoulder[1] + 0.05, `${k.label} 팔은 가슴 높이 이하`);
  }

  const cl = presets.getMotionPreset("curtsy-lunge");
  const leftBack = kfFirst(cl, "왼쪽 커시 런지"), rightBack = kfFirst(cl, "오른쪽 커시 런지");
  assert.ok(leftBack && rightBack);
  for (const [k, back, front] of [[leftBack, "left", "right"], [rightBack, "right", "left"]]) {
    const J = jw(k.pose);
    const fs = front === "right" ? -1 : 1;
    assert.ok(fs * J.pos[`${back}Ankle`][0] > 0.2, `${k.label} 뒷발이 반대쪽으로 교차`);
    assert.ok(J.pos[`${back}Ankle`][2] < -0.15, `${k.label} 뒷발이 뒤로`);
    assert.ok(k.pose.joints[`${back}Knee`][0] > 78, `${k.label} 뒷 무릎 90° 가까이`);
    assert.ok(k.pose.joints[`${front}Knee`][0] > 90, `${k.label} 앞 무릎 90° 이상`);
    assert.ok(k.pose.joints.pelvis[0] < 12, `${k.label} 상체 곧게 세움`);
    assert.ok(Math.abs(J.pos.leftWrist[0] - J.pos.rightWrist[0]) < 0.12, `${k.label} 두 손 가슴 앞 모음`);
    assert.ok(J.pos.leftWrist[2] - J.pos.leftShoulder[2] > 0.15, `${k.label} 손이 몸 앞`);
    near(shoeLow(k.pose, "left"), 0, 0.01, `${k.label} 왼발 접지`);
    near(shoeLow(k.pose, "right"), 0, 0.01, `${k.label} 오른발 접지`);
  }
});

test("프리셋 · 백익스텐션(좌우 회전) — 상체 들며 왼쪽·오른쪽 번갈아 회전, 발끝은 바닥 유지", () => {
  const clip = presets.getMotionPreset("rotational-back-extension");
  assert.equal(clip.prop, "mat");
  const down = kfById(clip, "rbe-0"), L = kfById(clip, "rbe-1"), R = kfById(clip, "rbe-3");
  assert.ok(down && L && R);
  const D = jw(down.pose), Lw = jw(L.pose), Rw = jw(R.pose);
  assert.ok(headCenter(Lw.pos, Lw.q)[1] > 0.35, "왼쪽 회전에서 가슴·머리가 바닥에서 높이 듦");
  assert.ok(headCenter(Rw.pos, Rw.q)[1] > 0.35, "오른쪽 회전에서 가슴·머리가 바닥에서 높이 듦");
  assert.ok(headCenter(Lw.pos, Lw.q)[1] - headCenter(D.pos, D.q)[1] > 0.18, "내린 자세 대비 상체가 확실히 올라감");
  assert.ok(L.pose.joints.spine[1] < -8, "왼쪽 회전 — 척추 비틀림(왼쪽)");
  assert.ok(R.pose.joints.spine[1] > 8, "오른쪽 회전 — 척추 비틀림(오른쪽)");
  // 좌우 회전은 서로 거울(부호 반대)
  near(L.pose.joints.spine[1], -R.pose.joints.spine[1], 0.01, "좌우 회전 대칭");
  assert.ok(Lw.pos.rightShoulder[1] - Lw.pos.leftShoulder[1] > 0.08, "왼쪽 회전에서 왼 어깨가 낮고 오른 어깨가 높음");
  assert.ok(Rw.pos.leftShoulder[1] - Rw.pos.rightShoulder[1] > 0.08, "오른쪽 회전에서 오른 어깨가 낮고 왼 어깨가 높음");
  // 발은 바닥 근처 유지(들지 않음)
  assert.ok(shoeLow(L.pose, "left") < 0.2 && shoeLow(R.pose, "left") < 0.2, "발은 바닥 근처 유지");
});

test("프리셋 · 뒤꿈치로 걷기 / 발끝으로 걷기 — 발목 각도 유지한 채 번갈아 내디딤", () => {
  const hw = presets.getMotionPreset("heel-walk");
  const hb = kfById(hw, "hw-0"), hl = kfById(hw, "hw-1");
  assert.ok(hb && hl);
  assert.ok(hb.pose.joints.leftAnkle[0] < -20 && hb.pose.joints.rightAnkle[0] < -20, "헬워크 — 두 발목 배측굴곡(발끝 위로)");
  const Hb = jw(hb.pose);
  const toeB = ptOff(Hb.pos, Hb.q, "leftAnkle", [0, -0.071, 0.177]);
  const heelB = ptOff(Hb.pos, Hb.q, "leftAnkle", [0, -0.071, -0.073]);
  assert.ok(toeB[1] > 0.09, `발끝 9cm 이상 들림 (${toeB[1].toFixed(3)})`);
  near(heelB[1], 0, 0.008, "뒤꿈치는 바닥");
  assert.ok(shoeLow(hl.pose, "left") > 0.04, "걷는 동안 든 발은 바닥에서 뜸");
  near(shoeLow(hl.pose, "right"), 0, 0.006, "디딘 발 뒤꿈치 접지");

  const tw = presets.getMotionPreset("toe-walk");
  const tb = kfById(tw, "tw-0"), tl = kfById(tw, "tw-1");
  assert.ok(tb && tl);
  assert.ok(tb.pose.joints.leftAnkle[0] > 30 && tb.pose.joints.rightAnkle[0] > 30, "토워크 — 두 발목 저측굴곡(뒤꿈치 최대)");
  const Tb = jw(tb.pose);
  const heelT = ptOff(Tb.pos, Tb.q, "leftAnkle", [0, -0.071, -0.073]);
  assert.ok(heelT[1] > 0.12, `뒤꿈치 12cm 이상 듦 (${heelT[1].toFixed(3)})`);
  near(shoeLow(tb.pose, "left"), 0, 0.006, "발볼·발끝은 바닥");
  assert.ok(shoeLow(tl.pose, "left") > 0.02, "걷는 동안 든 발은 바닥에서 뜸");
  near(shoeLow(tl.pose, "right"), 0, 0.006, "디딘 발 접지");
});

test("프리셋 · 클램쉘 / 옆으로 누워 다리 들기 — 옆으로 누워 위쪽 무릎만 열기, 다리는 45° 들어 올리기", () => {
  const clam = presets.getMotionPreset("clamshell");
  const c0 = kfById(clam, "clam-0"), c1 = kfById(clam, "clam-1");
  assert.ok(c0 && c1);
  const A = jw(c0.pose), B = jw(c1.pose);
  // 옆으로 누움: 두 어깨의 높이 차가 크고(왼쪽이 아래), 무릎은 90° 굽힘
  assert.ok(A.pos.rightShoulder[1] - A.pos.leftShoulder[1] > 0.25, "왼쪽 옆으로 누운 자세");
  near(c0.pose.joints.leftKnee[0], 92, 0.01, "무릎 90° 굽힘");
  assert.ok(B.pos.rightKnee[1] - A.pos.rightKnee[1] > 0.09, `위쪽 무릎이 위로 열림 (${(B.pos.rightKnee[1] - A.pos.rightKnee[1]).toFixed(3)}m)`);
  assert.ok(B.pos.rightKnee[1] - B.pos.leftKnee[1] > 0.25, "열었을 때 위 무릎이 아래 무릎보다 25cm 이상 위");
  assert.ok(B.pos.rightAnkle[1] - B.pos.leftAnkle[1] < 0.13, "발은 붙어 있음(발목 높이차 13cm 미만)");
  assert.ok(A.pos.leftKnee[1] - 0.058 < 0.05, "아래쪽 무릎이 매트에 닿음");
  assert.ok(B.pos.leftKnee[1] - 0.058 < 0.05, "열어도 아래 무릎은 매트에 그대로");

  const sll = presets.getMotionPreset("side-lying-leg-lift");
  const d0 = kfById(sll, "slll-0"), u1 = kfById(sll, "slll-1");
  assert.ok(d0 && u1);
  const D = jw(d0.pose), U = jw(u1.pose);
  near(u1.pose.joints.rightKnee[0], 0, 1e-9, "위쪽 다리 무릎 폄 유지");
  assert.ok(U.pos.rightAnkle[1] - D.pos.rightAnkle[1] > 0.4, `위쪽 다리 40cm 이상 들어 올림 (${(U.pos.rightAnkle[1] - D.pos.rightAnkle[1]).toFixed(3)})`);
  assert.ok(U.pos.rightKnee[1] - D.pos.rightKnee[1] > 0.2, "무릎도 함께 올라감");
  near(D.pos.rightAnkle[1] - D.pos.leftAnkle[1], 0.18, 0.02, "내렸을 때 두 다리 포갬");
});

test("프리셋 · 덤벨 파머스 캐리 / 수트케이스 캐리 / 덤벨 옆구리 굽히기 — 무게 들고 곧은 자세로 걷기·옆 굽히기", () => {
  const fc = presets.getMotionPreset("dumbbell-farmer-carry");
  const f0 = kfById(fc, "fc-0"), f1 = kfById(fc, "fc-1");
  assert.ok(f0 && f1);
  const F = jw(f0.pose);
  assert.ok(F.pos.leftWrist[1] - F.pos.leftShoulder[1] < -0.45, "두 팔 몸 옆에 길게 늘어뜨림");
  assert.ok(F.pos.rightWrist[1] - F.pos.rightShoulder[1] < -0.45, "두 팔 몸 옆에 길게 늘어뜨림");
  near(f0.pose.joints.pelvis[0], 0, 1e-9, "상체 곧게");
  assert.ok(shoeLow(f1.pose, "left") > 0.03, "걷기 — 왼발 들림");
  near(shoeLow(f1.pose, "right"), 0, 0.006, "디딘 발 접지");

  const sc = presets.getMotionPreset("suitcase-carry");
  const s0 = kfById(sc, "sc-0"), s1 = kfById(sc, "sc-1");
  assert.ok(s0 && s1);
  const S = jw(s0.pose);
  assert.ok(S.pos.rightWrist[1] - S.pos.rightShoulder[1] < -0.45, "무게 든 오른팔 몸 옆에 곧게");
  near(S.pos.leftShoulder[1], S.pos.rightShoulder[1], 0.01, "어깨 수평 유지");
  near(s0.pose.joints.pelvis[0], 0, 1e-9, "몸을 무게 쪽으로 기울이지 않음");
  assert.ok(s0.pose.joints.chest[2] === 0 && s0.pose.joints.spine[2] === 0, "척추 옆 기울기 없음");
  assert.ok(shoeLow(s1.pose, "left") > 0.03, "걷기 — 왼발 들림");

  const sb = presets.getMotionPreset("dumbbell-side-bend");
  const u0 = kfById(sb, "sb-0"), b1 = kfById(sb, "sb-1");
  assert.ok(u0 && b1);
  const B = jw(b1.pose);
  const bend = b1.pose.joints.spine[2] + b1.pose.joints.chest[2];
  assert.ok(bend > 25, `상체 옆으로 25° 이상 굽힘 (${bend.toFixed(1)}°)`);
  assert.equal(b1.pose.joints.pelvis[2], 0, "골반·다리는 그대로");
  const kb = ptOff(B.pos, B.q, "rightWrist", [0, -0.15, 0.015]);
  assert.ok(kb[1] < 0.62, `무게가 무릎 옆까지 내려감 (y=${kb[1].toFixed(3)})`);
  assert.ok(Math.abs(kb[0] - B.pos.rightKnee[0]) < 0.1, "무게가 무릎 옆(옆구리 굽힌 쪽)");
  assert.ok(Math.abs(b1.pose.joints.leftKnee[0]) < 8, "무릎 폄 유지");
  near(shoeLow(b1.pose, "left"), 0, 0.006, "발 고정");
});

test("프리셋 · 사이드 플랭크 힙 딥 — 어깨·팔꿈치 고정, 골반만 바닥 직전까지 내렸다 올린다", () => {
  const clip = presets.getMotionPreset("side-plank-hip-dip");
  const hi = kfById(clip, "spd-0"), lo = kfById(clip, "spd-1");
  assert.ok(hi && lo);
  const H = jw(hi.pose), L = jw(lo.pose);
  assert.ok(H.pos.leftHip[1] - L.pos.leftHip[1] > 0.12, `골반이 12cm 이상 내려감 (${(H.pos.leftHip[1] - L.pos.leftHip[1]).toFixed(3)}m)`);
  near(L.pos.leftElbow[1], 0.058, 0.02, "팔꿈치 어깨 아래 바닥");
  near(H.pos.leftElbow[1], 0.058, 0.025, "팔꿈치 어깨 아래 바닥");
  assert.ok(Math.abs(H.pos.leftShoulder[2] - L.pos.leftShoulder[2]) < 0.05, "어깨 위치 고정");
  assert.ok(L.pos.leftHip[1] - 0.06 > 0.02 && L.pos.leftHip[1] - 0.06 < 0.13, "최저에서 골반이 바닥 직전");
  assert.ok(lo.pose.joints.pelvis[0] - hi.pose.joints.pelvis[0] > 8, "몸통 기울기로 골반을 내림");
  for (const k of [hi, lo]) {
    assert.ok(shoeLow(k.pose, "left") > 0.01 && shoeLow(k.pose, "left") < 0.08, "발 옆날 매트");
  }
});

test("프리셋 · 슈퍼맨 — 엎드려 팔·가슴·다리 동시에 들어 올려 유지", () => {
  const clip = presets.getMotionPreset("superman");
  const d0 = kfById(clip, "sm-0"), u1 = kfById(clip, "sm-1");
  assert.ok(d0 && u1);
  const D = jw(d0.pose), U = jw(u1.pose);
  near(d0.pose.joints.pelvis[0], 90, 0.01, "엎드린 자세(골반 90°)");
  assert.ok(U.pos.leftWrist[1] - D.pos.leftWrist[1] > 0.25, "두 팔 들어 올림");
  assert.ok(shoeLow(u1.pose, "left") - shoeLow(d0.pose, "left") > 0.18, "두 다리 들어 올림");
  assert.ok(U.pos.chest[1] - D.pos.chest[1] > 0.03, "가슴 들어 올림");
  assert.ok(u1.pose.joints.leftHip[0] > 10, "엉덩이 신전으로 다리 듦");
  assert.ok(u1.pose.joints.spine[0] < -10, "등 신전");
  assert.ok(shoeLow(d0.pose, "left") < 0.12 && D.pos.leftWrist[1] < 0.09, "시작은 팔다리 바닥");
});

test("프리셋 · 플랭크 업다운 — 한쪽 팔꿈치씩 내려 전완 플랭크, 한쪽 손바닥씩 밀어 높은 플랭크", () => {
  const clip = presets.getMotionPreset("plank-up-down");
  const H = kfById(clip, "pud-0"), MR = kfById(clip, "pud-1"), L = kfById(clip, "pud-2"), ML = kfById(clip, "pud-4");
  assert.ok(H && MR && L && ML);
  near(jw(H.pose).pos.leftShoulder[1], 0.659, 0.01, "높은 플랭크 어깨 높이");
  near(jw(L.pose).pos.leftShoulder[1], 0.338, 0.02, "전완 플랭크 어깨 높이");
  // 중간(오른 팔꿈치부터 내림): 오른 팔뚝은 바닥에 대고, 왼 손은 바닥을 짚은 채 지지
  const m = jw(MR.pose).pos;
  near(m.rightWrist[1], 0.076, 0.03, "오른 손목 바닥에 짚음");
  assert.ok(m.rightElbow[1] < 0.26, "오른 팔꿈치 바닥 쪽으로 내려옴");
  near(m.leftWrist[1], 0.105, 0.02, "왼 손바닥 바닥");
  assert.ok(m.leftElbow[1] > 0.2, "왼 팔은 굽혀 지지(팔꿈치는 아직 바닥 아님)");
  // 반대 순서도 대칭
  const ml = jw(ML.pose).pos;
  near(ml.leftWrist[1], 0.076, 0.03, "왼 손목 바닥에 짚음(반대 순서)");
  assert.ok(ml.leftElbow[1] < 0.26, "왼 팔꿈치 바닥 쪽으로 내려옴(반대 순서)");
  near(ml.rightWrist[1], 0.105, 0.02, "오른 손바닥 바닥(반대 순서)");
  // 전완 플랭크: 두 팔꿈치·손목 바닥
  const l = jw(L.pose).pos;
  near(l.leftElbow[1], 0.058, 0.015, "전완 플랭크 왼 팔꿈치 바닥");
  near(l.rightElbow[1], 0.058, 0.015, "전완 플랭크 오른 팔꿈치 바닥");
  near(shoeLow(MR.pose, "left"), 0, 0.01, "발끝 접지 유지");
});

test("프리셋 · 리버스 크런치 / 바이시클 크런치 — 골반 말아 올리기, 무릎·반대 팔꿈치 비틀기", () => {
  const rc = presets.getMotionPreset("reverse-crunch");
  const r0 = kfById(rc, "rc-0"), r1 = kfById(rc, "rc-1"), r3 = kfById(rc, "rc-3");
  assert.ok(r0 && r1 && r3);
  const R0 = jw(r0.pose), R1 = jw(r1.pose), R3 = jw(r3.pose);
  const pb = (o) => ptOff(o.pos, o.q, "pelvis", [0, 0, -0.116]);
  near(pb(R0)[1], 0.009, 0.02, "시작 — 허리·골반 바닥 밀착");
  assert.ok(pb(R1)[1] - pb(R0)[1] > 0.03, "당길 때 골반이 말려 올라감");
  assert.ok(R1.pos.leftKnee[2] < R0.pos.leftKnee[2] - 0.1, "무릎이 가슴 쪽으로 당겨짐");
  assert.ok(R1.pos.leftKnee[1] > 0.45, "무릎 당긴 높이 유지");
  assert.ok(R3.pos.leftAnkle[1] < R0.pos.leftAnkle[1] - 0.05 && shoeLow(r3.pose, "left") > 0.2, "내릴 때 바닥에 닿기 전에 멈춤");
  assert.ok(shoeLow(r1.pose, "left") > 0.3 && shoeLow(r0.pose, "left") > 0.3, "발은 계속 공중");

  const bc = presets.getMotionPreset("bicycle-crunch");
  const a0 = kfById(bc, "bc-0"), b1 = kfById(bc, "bc-1");
  assert.ok(a0 && b1);
  const A = jw(a0.pose), B = jw(b1.pose);
  assert.ok(A.pos.leftKnee[2] < -0.05 && A.pos.leftKnee[1] > 0.4, "왼 무릎 가슴으로 당김");
  assert.ok(A.pos.rightAnkle[2] > 0.6, "오른 다리는 뻗음");
  assert.ok(A.pos.rightElbow[0] > -0.05, "오른 팔꿈치가 몸 가운데(왼 무릎 쪽)로 비틀림");
  assert.ok(a0.pose.joints.chest[2] > 5, "몸통 비틀림");
  assert.ok(A.pos.leftShoulder[1] > 0.2 && A.pos.rightShoulder[1] > 0.15, "어깨·등 위쪽만 바닥에서 띄움");
  assert.ok(shoeLow(a0.pose, "left") > 0.3 && shoeLow(a0.pose, "right") > 0.3, "두 다리 공중");
  // 반대쪽은 좌우 반전
  near(B.pos.rightKnee[2], A.pos.leftKnee[2], 0.12, "반대쪽 무릎 당김 대칭");
  assert.ok(B.pos.leftElbow[0] < 0.05, "왼 팔꿈치가 오른 무릎 쪽으로");
  assert.ok(b1.pose.joints.chest[2] < -5, "반대로 몸통 비틀림");
});

test("프리셋 · 힙 써클 — 앉아서 손 뒤로 짚고 두 다리로 큰 원 그리기", () => {
  const clip = presets.getMotionPreset("hip-circle");
  const t0 = kfById(clip, "hc-0"), low = kfById(clip, "hc-2");
  assert.ok(t0 && low);
  const T = jw(t0.pose), Lw = jw(low.pose);
  near(T.pos.pelvis[1] - 0.116, 0.02, 0.03, "골반·엉덩이 매트에 앉음");
  assert.ok(T.pos.leftWrist[1] < 0.1 && T.pos.leftWrist[2] < -0.45, "두 손을 엉덩이 뒤 바닥에 짚음");
  assert.ok(T.pos.leftAnkle[1] > 0.65, "다리 위(60°)로 들어 올림");
  assert.ok(T.pos.leftAnkle[1] - Lw.pos.leftAnkle[1] > 0.5, "원을 그리며 바닥 가까이 크게 내려감");
  assert.ok(shoeLow(low.pose, "left") > 0.02, "바닥에 닿지 않고 원을 그리며 내려감");
  assert.ok(Math.abs(T.pos.leftAnkle[0] - T.pos.rightAnkle[0]) < 0.08, "두 다리 모은 채");
  near(t0.pose.joints.leftKnee[0], 0, 1e-9, "무릎 폄 유지(원 상단)");
});

test("프리셋 · 제자리 무릎 들기 — 한쪽 무릎 골반보다 높이 90° 정지, 지지 다리·상체 곧게", () => {
  const clip = presets.getMotionPreset("high-knees");
  const s0 = kfById(clip, "hk-0"), l1 = kfById(clip, "hk-1"), l2 = kfById(clip, "hk-2"), r4 = kfById(clip, "hk-4");
  assert.ok(s0 && l1 && l2 && r4);
  const L = jw(l1.pose);
  assert.ok(L.pos.leftKnee[1] > L.pos.leftHip[1] + 0.08, "무릎이 고관절(골반)보다 높이");
  near(l1.pose.joints.leftKnee[0], 106, 0.01, "무릎 90° 굽힘");
  near(L.pos.leftAnkle[2], L.pos.leftKnee[2], 0.03, "정강이 수직");
  assert.ok(l1.pose.joints.pelvis[0] === 0, "상체 세로(뒤로 눕지 않음)");
  near(shoeLow(l1.pose, "right"), 0, 0.005, "지지 다리 발바닥");
  assert.ok(Math.abs(l1.pose.joints.rightKnee[0]) < 8, "지지 다리 무릎 폄");
  assert.ok(Math.abs(l2.pose.joints.leftHip[0] - l1.pose.joints.leftHip[0]) < 3, "정지 유지(무릎이 내려가지 않음)");
  assert.ok(jw(r4.pose).pos.rightKnee[1] > jw(r4.pose).pos.rightHip[1] + 0.08, "반대쪽(오른) 무릎도 골반 위로");
});

test("프리셋 · 고양이-소 스트레칭 — 고양이(등 둥글게·턱 당김) ↔ 소(가슴·머리 들고 등 오목), 손·무릎 고정", () => {
  const clip = presets.getMotionPreset("cat-cow");
  const n0 = kfById(clip, "cc-0"), cat = kfById(clip, "cc-1"), cow = kfById(clip, "cc-3");
  assert.ok(n0 && cat && cow);
  const N = jw(n0.pose), C = jw(cat.pose), W = jw(cow.pose);
  assert.ok(C.pos.chest[1] < N.pos.chest[1] - 0.1, "고양이 — 가슴이 내려가 등이 둥글게");
  assert.ok(headCenter(C.pos, C.q)[1] < 0.2, "고양이 — 턱을 가슴 쪽으로 당김");
  assert.ok(cat.pose.joints.spine[0] > 15 && cat.pose.joints.chest[0] > 15, "고양이 — 척추 굽힘");
  assert.ok(W.pos.chest[1] > C.pos.chest[1] + 0.1, "소 — 가슴이 들려 올라감");
  assert.ok(headCenter(W.pos, W.q)[1] > 0.8, "소 — 머리 들어 올림");
  assert.ok(cow.pose.joints.spine[0] < -15 && cow.pose.joints.chest[0] < -15, "소 — 척추 신전");
  // 손·무릎 고정
  for (const [nm, k] of [["고양이", cat], ["소", cow]]) {
    const J = jw(k.pose);
    near(J.pos.leftWrist[0], N.pos.leftWrist[0], 0.02, `${nm} 왼손 고정`);
    near(J.pos.leftWrist[2], N.pos.leftWrist[2], 0.02, `${nm} 왼손 고정`);
    near(J.pos.rightWrist[2], N.pos.rightWrist[2], 0.02, `${nm} 오른손 고정`);
    near(k.pose.joints.leftKnee[0], 90, 0.01, `${nm} 무릎 90° 고정`);
    near(J.pos.leftKnee[2], N.pos.leftKnee[2], 0.05, `${nm} 무릎 위치 고정`);
    assert.ok(shoeLow(k.pose, "left") > 0.02, `${nm} 발끝은 매트 위`);
  }
  near(N.pos.leftWrist[1], 0.113, 0.02, "네발기기 손목이 매트에 닿음");
});

test("프리셋 · 뒤꿈치로 엉덩이 차기 / 팔 돌리기 / 토이 솔저 / 발목 돌리기", () => {
  // butt-kick
  const bk = presets.getMotionPreset("butt-kick");
  const b1 = kfById(bk, "bk-1"), b0 = kfById(bk, "bk-0");
  assert.ok(b0 && b1);
  const B = jw(b1.pose);
  const heel = ptOff(B.pos, B.q, "leftAnkle", [0, -0.071, -0.073]);
  assert.ok(heel[1] > 0.75 && heel[2] < -0.3, "뒤꿈치를 엉덩이 쪽으로 높이·뒤로 올림");
  assert.ok(Math.abs(B.pos.leftKnee[2] - B.pos.leftHip[2]) < 0.08, "허벅지는 몸 옆에 수직");
  assert.ok(b1.pose.joints.leftKnee[0] > 110, "무릎 110° 이상 굽힘");
  near(b1.pose.joints.pelvis[0], 0, 1e-9, "상체 곧게");
  near(shoeLow(b1.pose, "right"), 0, 0.006, "지지 발 접지");

  // arm-circle
  const ac = presets.getMotionPreset("arm-circle");
  const a0 = kfById(ac, "ac-0"), a1 = kfById(ac, "ac-1"), a2 = kfById(ac, "ac-2"), a3 = kfById(ac, "ac-3");
  assert.ok(a0 && a1 && a2 && a3);
  const A0 = jw(a0.pose).pos, A1 = jw(a1.pose).pos, A2 = jw(a2.pose).pos, A3 = jw(a3.pose).pos;
  assert.ok(A0.leftWrist[2] - A0.leftShoulder[2] > 0.4, "시작 — 팔 앞으로 나란히");
  assert.ok(A1.leftWrist[1] - A1.leftShoulder[1] > 0.4, "위로 — 팔이 머리 위로");
  assert.ok(A2.leftWrist[2] - A2.leftShoulder[2] < -0.4, "뒤로 — 팔이 뒤로");
  assert.ok(A3.leftWrist[1] - A3.leftShoulder[1] < -0.4, "아래로 — 팔이 아래로");
  near(a0.pose.joints.pelvis[0], 0, 1e-9, "몸통 흔들림 없음");
  // 원 반경이 일정(손목이 어깨에서 0.45~0.55m)
  const rad = Math.hypot(0.0, A1.leftWrist[1] - A1.leftShoulder[1], A1.leftWrist[2] - A1.leftShoulder[2]);
  assert.ok(rad > 0.42 && rad < 0.55, `팔을 편 채 큰 원 (반경 ${rad.toFixed(2)}m)`);

  // toy-soldier
  const ts = presets.getMotionPreset("toy-soldier");
  const l1 = kfById(ts, "ts-1"), l0 = kfById(ts, "ts-0");
  assert.ok(l0 && l1);
  const T = jw(l1.pose);
  assert.ok(T.pos.leftAnkle[1] > 1.0, "앞차기 — 다리 높이 올라감");
  near(l1.pose.joints.leftKnee[0], 0, 1e-9, "차는 다리 무릎 끝까지 폄");
  assert.ok(T.pos.leftKnee[1] > T.pos.leftHip[1], "허벅지가 골반보다 위");
  const gap = Math.hypot(T.pos.rightWrist[0] - T.pos.leftKnee[0], T.pos.rightWrist[1] - T.pos.leftKnee[1], T.pos.rightWrist[2] - T.pos.leftKnee[2]);
  assert.ok(gap < 0.25, `반대 팔이 차 올린 다리(정강이)에 닿을 만큼 뻗음 (${gap.toFixed(3)}m)`);
  near(shoeLow(l1.pose, "right"), 0, 0.006, "서 있는 다리 발바닥");

  // ankle-circle
  const an = presets.getMotionPreset("ankle-circle");
  const k0 = kfById(an, "anc-0");
  const K = jw(k0.pose);
  near(pelvisBottomY(K.pos, K.q), BOX_TOP, 0.01, "스텝박스에 앉음");
  near(shoeLow(k0.pose, "left"), 0, 0.006, "왼발 바닥");
  near(k0.pose.joints.rightKnee[0], 0, 1e-9, "오른 무릎 곧게 폄");
  assert.ok(K.pos.rightAnkle[1] > 0.35 && K.pos.rightAnkle[2] > 0.6, "오른다리를 앞으로 뻗어 바닥에서 띄움");
  near(K.pos.leftWrist[1], 0.465, 0.02, "손은 박스 위");
  const toes = an.keyframes.map((k) => { const J = jw(k.pose); return ptOff(J.pos, J.q, "rightAnkle", [0, -0.071, 0.177]); });
  const span = (idx) => Math.max(...toes.map((t) => t[idx])) - Math.min(...toes.map((t) => t[idx]));
  assert.ok(span(0) > 0.05 && span(1) > 0.04 && span(2) > 0.1, `발끝이 원을 그리며 움직임 (x ${span(0).toFixed(2)} · y ${span(1).toFixed(2)} · z ${span(2).toFixed(2)})`);
  assert.ok(an.keyframes.every((k) => k.pose.joints.rightHip[0] === k0.pose.joints.rightHip[0]), "정강이·무릎 고정 — 발목만 회전");
});
