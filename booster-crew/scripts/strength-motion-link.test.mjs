/**
 * 3D 모션 스튜디오 「좌우 묶기(양팔·양다리·양쪽 다)」 단위 테스트
 *   실행: node --test scripts/strength-motion-link.test.mjs   (booster-crew 폴더에서)
 *
 *  · 양팔 묶기 = 어깨·팔꿈치·손목, 양다리 묶기 = 고관절·무릎·발목 좌우 연동
 *  · 반대쪽은 기존 mirrorPoseSide 와 같은 mirrorJointEuler(X 유지 · Y·Z 부호 반전) 규칙으로 즉시 바뀐다
 *  · 묶기 상태는 편집기 UI 상태일 뿐 클립·저장 스키마에는 들어가지 않는다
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

function poseWith(joints) {
  const p = types.createDefaultMotionPose();
  for (const [id, e] of Object.entries(joints)) p.joints[id] = e;
  return p;
}

test("묶기 그룹 — 양팔(어깨·팔꿈치·손목) 3쌍 · 양다리(고관절·무릎·발목) 3쌍 · 몸통은 그룹 없음", () => {
  const arms = engine.JOINT_LINK_GROUP_PAIRS.arms.map((p) => p.left);
  const legs = engine.JOINT_LINK_GROUP_PAIRS.legs.map((p) => p.left);
  assert.deepEqual(arms, ["leftShoulder", "leftElbow", "leftWrist"]);
  assert.deepEqual(legs, ["leftHip", "leftKnee", "leftAnkle"]);
  assert.deepEqual(engine.JOINT_LINK_GROUP_IDS.arms, [
    "leftShoulder",
    "rightShoulder",
    "leftElbow",
    "rightElbow",
    "leftWrist",
    "rightWrist",
  ]);
  assert.deepEqual(engine.JOINT_LINK_GROUP_IDS.legs, [
    "leftHip",
    "rightHip",
    "leftKnee",
    "rightKnee",
    "leftAnkle",
    "rightAnkle",
  ]);
  for (const id of ["pelvis", "spine", "chest", "neck", "head"]) {
    assert.equal(engine.linkGroupForJoint(id), null, `${id} 은 묶기 그룹 밖`);
  }
  for (const id of engine.JOINT_LINK_GROUP_IDS.arms) assert.equal(engine.linkGroupForJoint(id), "arms");
  for (const id of engine.JOINT_LINK_GROUP_IDS.legs) assert.equal(engine.linkGroupForJoint(id), "legs");
  // 모든 대칭 쌍 6개가 빠짐없이 묶기 그룹에 들어간다
  const allPairs = [...engine.JOINT_LINK_GROUP_PAIRS.arms, ...engine.JOINT_LINK_GROUP_PAIRS.legs];
  assert.equal(allPairs.length, types.MIRROR_PAIRS.length);
  for (const pair of types.MIRROR_PAIRS) {
    assert.ok(allPairs.some((p) => p.left === pair.left && p.right === pair.right), `${pair.left}/${pair.right} 포함`);
  }
});

test("mirrorJointPartner — 좌우 짝꿍을 양방향으로 찾고 몸통은 null", () => {
  assert.equal(engine.mirrorJointPartner("leftShoulder"), "rightShoulder");
  assert.equal(engine.mirrorJointPartner("rightShoulder"), "leftShoulder");
  assert.equal(engine.mirrorJointPartner("leftElbow"), "rightElbow");
  assert.equal(engine.mirrorJointPartner("rightWrist"), "leftWrist");
  assert.equal(engine.mirrorJointPartner("leftHip"), "rightHip");
  assert.equal(engine.mirrorJointPartner("rightKnee"), "leftKnee");
  assert.equal(engine.mirrorJointPartner("leftAnkle"), "rightAnkle");
  for (const id of ["pelvis", "spine", "chest", "neck", "head"]) assert.equal(engine.mirrorJointPartner(id), null);
});

test("토글 — 양팔/양다리 개별 · 「양쪽 다 묶기」는 둘 다 켜져 있으면 끄고 아니면 둘 다 켠다", () => {
  const off = engine.EMPTY_JOINT_LINK_STATE;
  assert.deepEqual(off, { arms: false, legs: false });

  const arms = engine.toggleJointLink(off, "arms");
  assert.deepEqual(arms, { arms: true, legs: false });
  assert.deepEqual(off, { arms: false, legs: false }, "원본 상태 불변");
  assert.deepEqual(engine.toggleJointLink(arms, "arms"), { arms: false, legs: false });

  const legs = engine.toggleJointLink(off, "legs");
  assert.deepEqual(legs, { arms: false, legs: true });

  // 양쪽 다: 하나만 켜져 있어도 → 둘 다 ON
  assert.deepEqual(engine.toggleAllJointLinks(off), { arms: true, legs: true });
  assert.deepEqual(engine.toggleAllJointLinks(arms), { arms: true, legs: true });
  assert.deepEqual(engine.toggleAllJointLinks(legs), { arms: true, legs: true });
  // 둘 다 ON 에서 한 번 더 누르면 → 둘 다 OFF
  assert.deepEqual(engine.toggleAllJointLinks({ arms: true, legs: true }), { arms: false, legs: false });
});

test("isJointLinked — 켜진 그룹의 좌우 관절만 연동 · 다른 그룹·몸통은 그대로", () => {
  const armsOnly = { arms: true, legs: false };
  assert.equal(engine.isJointLinked("leftShoulder", armsOnly), true);
  assert.equal(engine.isJointLinked("rightWrist", armsOnly), true);
  assert.equal(engine.isJointLinked("leftHip", armsOnly), false);
  assert.equal(engine.isJointLinked("rightAnkle", armsOnly), false);
  assert.equal(engine.isJointLinked("pelvis", armsOnly), false);

  const legsOnly = { arms: false, legs: true };
  assert.equal(engine.isJointLinked("leftKnee", legsOnly), true);
  assert.equal(engine.isJointLinked("rightAnkle", legsOnly), true);
  assert.equal(engine.isJointLinked("rightElbow", legsOnly), false);

  const both = { arms: true, legs: true };
  assert.equal(engine.isJointLinked("leftShoulder", both), true);
  assert.equal(engine.isJointLinked("rightAnkle", both), true);
  assert.equal(engine.isJointLinked("chest", both), false);
});

test("양팔 묶기 — 왼쪽 어깨 X/Y/Z 변경 시 오른쪽 어깨가 mirrorJointEuler 로 즉시 대칭 · 원본 pose 불변", () => {
  const links = { arms: true, legs: false };
  const src = poseWith({
    leftShoulder: [10, 20, 30],
    rightShoulder: [-5, 0, 12],
    leftElbow: [0, 0, 0],
    rightElbow: [0, 0, 0],
  });

  // X 만 바꾼다 — 왼쪽의 기존 Y·Z 는 유지되고, 오른쪽은 왼쪽 전체의 거울상(X 유지 · Y·Z 반전)
  const x = engine.setJointAxisWithLink(src, "leftShoulder", 0, 45, links);
  assert.deepEqual(x.joints.leftShoulder, [45, 20, 30]);
  assert.deepEqual(x.joints.rightShoulder, [45, -20, -30]);
  assert.deepEqual(x.joints.leftShoulder, engine.mirrorJointEuler(x.joints.rightShoulder), "좌우 거울 대칭 불변식");
  assert.deepEqual(src.joints.leftShoulder, [10, 20, 30], "원본 pose 불변");
  assert.deepEqual(src.joints.rightShoulder, [-5, 0, 12], "원본 pose 불변");
  assert.deepEqual(x.joints.leftElbow, [0, 0, 0], "같은 그룹의 다른 관절은 건드리지 않는다");

  // Y · Z 변경
  const y = engine.setJointAxisWithLink(src, "leftShoulder", 1, -35, links);
  assert.deepEqual(y.joints.leftShoulder, [10, -35, 30]);
  assert.deepEqual(y.joints.rightShoulder, [10, 35, -30]);

  const z = engine.setJointAxisWithLink(src, "leftShoulder", 2, 60, links);
  assert.deepEqual(z.joints.leftShoulder, [10, 20, 60]);
  assert.deepEqual(z.joints.rightShoulder, [10, -20, -60]);

  // 결과는 mirrorPoseSide("left-to-right") 와 같은 대칭 규칙을 따른다
  assert.deepEqual(x.joints.rightShoulder, engine.mirrorJointEuler(x.joints.leftShoulder));
});

test("양팔 묶기 — 오른쪽에서 바꿔도 왼쪽이 같은 규칙으로 대칭 (양방향)", () => {
  const links = { arms: true, legs: false };
  const src = poseWith({ rightElbow: [15, 10, -25], leftElbow: [0, 0, 0] });

  const x = engine.setJointAxisWithLink(src, "rightElbow", 0, -75, links);
  assert.deepEqual(x.joints.rightElbow, [-75, 10, -25]);
  assert.deepEqual(x.joints.leftElbow, [-75, -10, 25]);
  assert.deepEqual(x.joints.rightElbow, engine.mirrorJointEuler(x.joints.leftElbow));

  // 손목 쌍
  const w = engine.setJointAxisWithLink(src, "rightWrist", 2, 40, links);
  assert.deepEqual(w.joints.rightWrist, [0, 0, 40]);
  assert.deepEqual(w.joints.leftWrist, [0, 0, -40]);

  // 거울 대칭은 계속 유지된다(오른쪽 → 왼쪽 → 오른쪽 왕복 멱등)
  const flip = engine.setJointAxisWithLink(x, "leftElbow", 0, -75, links);
  assert.deepEqual(flip.joints.leftElbow, [-75, -10, 25]);
  assert.deepEqual(flip.joints.rightElbow, [-75, 10, -25]);
});

test("양다리 묶기 — 고관절·무릎·발목 쌍이 좌우 대칭으로 함께 움직이고 팔은 그대로", () => {
  const links = { arms: false, legs: true };
  const src = poseWith({
    leftShoulder: [30, 20, 40],
    leftHip: [10, 5, -15],
    rightHip: [0, 0, 0],
    leftKnee: [0, 0, 0],
    rightKnee: [0, 0, 0],
    leftAnkle: [0, 0, 0],
    rightAnkle: [0, 0, 0],
  });

  const hip = engine.setJointAxisWithLink(src, "leftHip", 0, 55, links);
  assert.deepEqual(hip.joints.leftHip, [55, 5, -15]);
  assert.deepEqual(hip.joints.rightHip, [55, -5, 15]);
  assert.deepEqual(hip.joints.leftShoulder, [30, 20, 40], "팔은 그대로");
  assert.deepEqual(hip.joints.rightShoulder, [0, 0, 0], "팔은 그대로");

  const knee = engine.setJointAxisWithLink(src, "rightKnee", 0, -90, links);
  assert.deepEqual(knee.joints.rightKnee, [-90, 0, 0]);
  assert.deepEqual(knee.joints.leftKnee, [-90, 0, 0]);

  const ankle = engine.setJointAxisWithLink(src, "leftAnkle", 2, 25, links);
  assert.deepEqual(ankle.joints.leftAnkle, [0, 0, 25]);
  assert.deepEqual(ankle.joints.rightAnkle, [0, 0, -25]);
});

test("양쪽 다 묶기(팔+다리 ON) — 팔·다리 모두 연동 · 몸통 관절은 연동 없음", () => {
  const links = { arms: true, legs: true };
  const src = poseWith({ pelvis: [0, 0, 0], leftShoulder: [0, 0, 0], leftHip: [0, 0, 0] });

  const a = engine.setJointAxisWithLink(src, "leftShoulder", 2, 80, links);
  assert.deepEqual(a.joints.rightShoulder, [0, 0, -80]);
  assert.deepEqual(a.joints.leftHip, [0, 0, 0], "다른 그룹은 안 바뀐다");

  const l = engine.setJointAxisWithLink(src, "leftHip", 0, 40, links);
  assert.deepEqual(l.joints.rightHip, [40, 0, 0]);

  // 몸통(골반·가슴)은 짝꿍이 없어서 그대로 한쪽만 바뀐다
  const c = engine.setJointAxisWithLink(src, "pelvis", 1, 30, links);
  assert.deepEqual(c.joints.pelvis, [0, 30, 0]);
  assert.deepEqual(c.joints.spine, [0, 0, 0]);
  assert.deepEqual(c.joints.chest, [0, 0, 0]);
});

test("묶기 OFF — 반대쪽은 바뀌지 않는다 (기존 단일 관절 편집과 동일)", () => {
  const links = { arms: false, legs: false };
  const src = poseWith({ leftShoulder: [10, 20, 30], rightShoulder: [1, 2, 3], leftHip: [4, 5, 6], rightHip: [7, 8, 9] });

  const a = engine.setJointAxisWithLink(src, "leftShoulder", 0, 45, links);
  assert.deepEqual(a.joints.leftShoulder, [45, 20, 30]);
  assert.deepEqual(a.joints.rightShoulder, [1, 2, 3], "양팔 묶기 OFF → 그대로");

  const l = engine.setJointAxisWithLink(src, "leftHip", 2, 50, links);
  assert.deepEqual(l.joints.leftHip, [4, 5, 50]);
  assert.deepEqual(l.joints.rightHip, [7, 8, 9], "양다리 묶기 OFF → 그대로");

  // 팔만 묶인 상태에서 다리를 바꾸면 다리 짝꿍은 그대로
  const armsOnly = { arms: true, legs: false };
  const m = engine.setJointAxisWithLink(src, "leftHip", 0, 20, armsOnly);
  assert.deepEqual(m.joints.rightHip, [7, 8, 9]);
});

test("0 값 정규화 — −0 이 저장되지 않는다 · 0° 로 바꾸면 짝꿍도 0°", () => {
  const links = { arms: true, legs: false };
  const src = poseWith({ leftShoulder: [30, -20, 15], rightShoulder: [30, 20, -15] });

  const zero = engine.setJointAxisWithLink(src, "leftShoulder", 0, -0, links);
  assert.deepEqual(zero.joints.leftShoulder, [0, -20, 15]);
  assert.ok(Object.is(zero.joints.leftShoulder[0], 0), "−0 정규화");
  assert.deepEqual(zero.joints.rightShoulder, [0, 20, -15]);

  // Y 를 0 으로 → 짝꿍 Y 는 −0 이 아니라 0
  const yZero = engine.setJointAxisWithLink(src, "leftShoulder", 1, 0, links);
  assert.deepEqual(yZero.joints.leftShoulder, [30, 0, 15]);
  assert.deepEqual(yZero.joints.rightShoulder, [30, 0, -15]);
  assert.ok(Object.is(yZero.joints.rightShoulder[1], 0), "짝꿍 −0 정규화");
});

test("선택 관절 0° 리셋 — 묶여 있으면 짝꿍도 함께 0° · 꺼져 있으면 선택 관절만", () => {
  const src = poseWith({
    leftShoulder: [30, 20, 40],
    rightShoulder: [30, -20, -40],
    leftHip: [10, 5, 15],
    rightHip: [10, -5, -15],
  });

  const linked = engine.resetJointWithLink(src, "leftShoulder", { arms: true, legs: false });
  assert.deepEqual(linked.joints.leftShoulder, [0, 0, 0]);
  assert.deepEqual(linked.joints.rightShoulder, [0, 0, 0], "짝꿍도 함께 0°");
  assert.deepEqual(linked.joints.leftHip, [10, 5, 15], "다른 관절은 그대로");
  assert.deepEqual(linked.joints.rightHip, [10, -5, -15]);
  assert.deepEqual(src.joints.leftShoulder, [30, 20, 40], "원본 pose 불변");

  const unlinked = engine.resetJointWithLink(src, "leftShoulder", { arms: false, legs: false });
  assert.deepEqual(unlinked.joints.leftShoulder, [0, 0, 0]);
  assert.deepEqual(unlinked.joints.rightShoulder, [30, -20, -40], "묶기 OFF → 짝꿍 유지");

  // 다리 묶기 ON 일 때는 반대쪽 다리만 함께 리셋
  const legReset = engine.resetJointWithLink(src, "rightHip", { arms: false, legs: true });
  assert.deepEqual(legReset.joints.rightHip, [0, 0, 0]);
  assert.deepEqual(legReset.joints.leftHip, [0, 0, 0]);
  assert.deepEqual(legReset.joints.leftShoulder, [30, 20, 40], "팔은 그대로");

  // 몸통은 짝꿍이 없어 선택 관절만 0
  const core = poseWith({ pelvis: [5, 10, 15] });
  const coreReset = engine.resetJointWithLink(core, "pelvis", { arms: true, legs: true });
  assert.deepEqual(coreReset.joints.pelvis, [0, 0, 0]);
});

test("기존 좌우 대칭 복사(mirrorPoseSide)와 충돌 없음 — 복사 뒤 연동 편집해도 대칭 유지", () => {
  const links = { arms: true, legs: true };
  const src = poseWith({ leftShoulder: [30, 20, 40], leftHip: [10, -5, 15] });
  const copied = engine.mirrorPoseSide(src, "left-to-right");
  const edited = engine.setJointAxisWithLink(copied, "rightShoulder", 0, -45, links);
  assert.deepEqual(edited.joints.rightShoulder, [-45, -20, -40]);
  assert.deepEqual(edited.joints.leftShoulder, [-45, 20, 40]);
  assert.deepEqual(edited.joints.rightHip, [10, 5, -15], "다리 쌍은 복사된 대칭 그대로");
});

test("linkReferenceSide — 선택 관절이 그 그룹의 오른쪽 관절이면 오른쪽 기준, 그 외(왼쪽·몸통·다른 그룹)는 왼쪽 기준", () => {
  for (const id of ["rightShoulder", "rightElbow", "rightWrist"]) {
    assert.equal(engine.linkReferenceSide("arms", id), "right");
    assert.equal(engine.linkReferenceSide("legs", id), "left", "오른팔 선택 중 양다리 기준은 왼다리");
  }
  for (const id of ["rightHip", "rightKnee", "rightAnkle"]) {
    assert.equal(engine.linkReferenceSide("legs", id), "right");
    assert.equal(engine.linkReferenceSide("arms", id), "left", "오른다리 선택 중 양팔 기준은 왼팔");
  }
  for (const id of ["leftShoulder", "leftElbow", "leftWrist", "leftHip", "leftKnee", "leftAnkle", "pelvis", "spine", "chest", "neck", "head"]) {
    assert.equal(engine.linkReferenceSide("arms", id), "left");
    assert.equal(engine.linkReferenceSide("legs", id), "left");
  }
  assert.equal(engine.linkReferenceSide("arms", null), "left");
  assert.equal(engine.linkReferenceSide("legs", undefined), "left");
});

test("양팔 묶기 ON(왼팔·몸통·다리 선택) — 서로 다른 자세여도 왼팔 전체(어깨·팔꿈치·손목) 기준으로 오른팔 전체가 즉시 대칭 정렬", () => {
  const poseA = poseWith({
    leftShoulder: [30, 20, 45],
    rightShoulder: [-15, 10, -25],
    leftElbow: [12, 0, -30],
    rightElbow: [55, 40, 20],
    leftWrist: [5, 10, 0],
    rightWrist: [-70, -15, 35],
    leftHip: [10, 5, -15],
    rightHip: [20, 10, 30],
    pelvis: [3, 4, 5],
  });
  const links = engine.toggleJointLink(engine.EMPTY_JOINT_LINK_STATE, "arms");
  assert.deepEqual(links, { arms: true, legs: false });

  for (const selected of ["leftShoulder", "leftElbow", "leftWrist", "pelvis", "leftHip", "rightHip"]) {
    const aligned = engine.alignLinkedLimbsOnEnable(poseA, links, selected);
    for (const pair of engine.JOINT_LINK_GROUP_PAIRS.arms) {
      assert.deepEqual(
        aligned.joints[pair.right],
        engine.mirrorJointEuler(poseA.joints[pair.left]),
        `${selected} 선택 → ${pair.right} 가 ${pair.left} 의 거울 대칭`,
      );
      assert.deepEqual(aligned.joints[pair.left], poseA.joints[pair.left], `${selected} 선택 → ${pair.left} 기준 유지`);
    }
    // 다리·몸통은 그대로
    assert.deepEqual(aligned.joints.leftHip, [10, 5, -15]);
    assert.deepEqual(aligned.joints.rightHip, [20, 10, 30]);
    assert.deepEqual(aligned.joints.pelvis, [3, 4, 5]);
    assert.deepEqual(aligned.joints.leftKnee, [0, 0, 0]);
  }

  // 값 확인 — 왼팔 전체 [어깨 30,20,45 · 팔꿈치 12,0,-30 · 손목 5,10,0] 이 오른팔로 거울 복사
  const aligned = engine.alignLinkedLimbsOnEnable(poseA, links, "leftWrist");
  assert.deepEqual(aligned.joints.rightShoulder, [30, -20, -45]);
  assert.deepEqual(aligned.joints.rightElbow, [12, 0, 30]);
  assert.deepEqual(aligned.joints.rightWrist, [5, -10, 0]);
  // 원본 pose 불변
  assert.deepEqual(poseA.joints.rightShoulder, [-15, 10, -25]);
  assert.deepEqual(poseA.joints.rightElbow, [55, 40, 20]);
  assert.deepEqual(poseA.joints.rightWrist, [-70, -15, 35]);
});

test("양팔 묶기 ON(오른팔 선택) — 오른팔 전체(어깨·팔꿈치·손목) 기준으로 왼팔 전체가 즉시 대칭 정렬", () => {
  const poseB = poseWith({
    leftShoulder: [10, 20, 30],
    rightShoulder: [-40, 25, 15],
    leftElbow: [0, 5, -10],
    rightElbow: [35, -15, 50],
    leftWrist: [1, 2, 3],
    rightWrist: [20, 30, -40],
    leftHip: [8, 4, 12],
    rightHip: [-6, 3, 9],
  });
  const links = engine.toggleJointLink(engine.EMPTY_JOINT_LINK_STATE, "arms");

  for (const selected of ["rightShoulder", "rightElbow", "rightWrist"]) {
    const aligned = engine.alignLinkedLimbsOnEnable(poseB, links, selected);
    for (const pair of engine.JOINT_LINK_GROUP_PAIRS.arms) {
      assert.deepEqual(
        aligned.joints[pair.left],
        engine.mirrorJointEuler(poseB.joints[pair.right]),
        `${selected} 선택 → ${pair.left} 가 ${pair.right} 의 거울 대칭`,
      );
      assert.deepEqual(aligned.joints[pair.right], poseB.joints[pair.right], `${selected} 선택 → ${pair.right} 기준 유지`);
    }
    // 다리는 그대로 · 왼팔·오른팔 서로 거울 대칭 불변식
    assert.deepEqual(aligned.joints.leftHip, [8, 4, 12]);
    assert.deepEqual(aligned.joints.rightHip, [-6, 3, 9]);
    for (const pair of engine.JOINT_LINK_GROUP_PAIRS.arms) {
      assert.deepEqual(aligned.joints[pair.left], engine.mirrorJointEuler(aligned.joints[pair.right]));
    }
  }

  const aligned = engine.alignLinkedLimbsOnEnable(poseB, links, "rightElbow");
  assert.deepEqual(aligned.joints.leftShoulder, [-40, -25, -15]);
  assert.deepEqual(aligned.joints.leftElbow, [35, 15, -50]);
  assert.deepEqual(aligned.joints.leftWrist, [20, -30, 40]);
  assert.deepEqual(aligned.joints.rightShoulder, [-40, 25, 15], "기준인 오른팔은 유지");
});

test("양다리 묶기 ON — 오른다리 선택은 오른다리 기준→왼다리, 그 외는 왼다리 기준→오른다리로 고관절·무릎·발목 전체 즉시 정렬", () => {
  const pose = poseWith({
    leftShoulder: [30, 20, 40],
    rightShoulder: [-10, -20, 5],
    leftHip: [10, 5, -15],
    rightHip: [-25, 12, 35],
    leftKnee: [20, 0, 0],
    rightKnee: [-55, 8, 10],
    leftAnkle: [5, 10, -20],
    rightAnkle: [-15, -5, 30],
  });
  const links = engine.toggleJointLink(engine.EMPTY_JOINT_LINK_STATE, "legs");
  assert.deepEqual(links, { arms: false, legs: true });

  // 왼다리 기준 — 왼다리 관절 · 몸통 · 팔(왼/오른) 선택 모두 왼다리가 기준
  for (const selected of ["leftHip", "leftKnee", "leftAnkle", "pelvis", "leftShoulder", "rightShoulder"]) {
    const aligned = engine.alignLinkedLimbsOnEnable(pose, links, selected);
    for (const pair of engine.JOINT_LINK_GROUP_PAIRS.legs) {
      assert.deepEqual(
        aligned.joints[pair.right],
        engine.mirrorJointEuler(pose.joints[pair.left]),
        `${selected} 선택 → ${pair.right} 가 ${pair.left} 의 거울 대칭`,
      );
      assert.deepEqual(aligned.joints[pair.left], pose.joints[pair.left]);
    }
    assert.deepEqual(aligned.joints.leftShoulder, [30, 20, 40], "팔은 그대로");
    assert.deepEqual(aligned.joints.rightShoulder, [-10, -20, 5], "팔은 그대로");
  }

  // 오른다리 기준
  for (const selected of ["rightHip", "rightKnee", "rightAnkle"]) {
    const aligned = engine.alignLinkedLimbsOnEnable(pose, links, selected);
    for (const pair of engine.JOINT_LINK_GROUP_PAIRS.legs) {
      assert.deepEqual(
        aligned.joints[pair.left],
        engine.mirrorJointEuler(pose.joints[pair.right]),
        `${selected} 선택 → ${pair.left} 가 ${pair.right} 의 거울 대칭`,
      );
      assert.deepEqual(aligned.joints[pair.right], pose.joints[pair.right]);
    }
    assert.deepEqual(aligned.joints.leftShoulder, [30, 20, 40], "팔은 그대로");
  }

  const rightRef = engine.alignLinkedLimbsOnEnable(pose, links, "rightHip");
  assert.deepEqual(rightRef.joints.leftHip, [-25, -12, -35]);
  assert.deepEqual(rightRef.joints.leftKnee, [-55, -8, -10]);
  assert.deepEqual(rightRef.joints.leftAnkle, [-15, 5, -30]);
  // 원본 pose 불변
  assert.deepEqual(pose.joints.leftHip, [10, 5, -15]);
  assert.deepEqual(pose.joints.leftAnkle, [5, 10, -20]);
});

test("양쪽 다 묶기 ON — 팔·다리 모두 즉시 정렬 · 선택 관절이 속한 사지가 기준, 다른 사지는 왼쪽 기준", () => {
  const pose = poseWith({
    leftShoulder: [30, 20, 40],
    rightShoulder: [-10, 0, 5],
    leftElbow: [10, 0, -20],
    rightElbow: [-60, 15, 25],
    leftWrist: [0, 5, 0],
    rightWrist: [45, -30, 10],
    leftHip: [10, 5, -15],
    rightHip: [-25, 12, 35],
    leftKnee: [20, 0, 0],
    rightKnee: [-55, 8, 10],
    leftAnkle: [5, 10, -20],
    rightAnkle: [-15, -5, 30],
  });
  const links = engine.toggleAllJointLinks(engine.EMPTY_JOINT_LINK_STATE);
  assert.deepEqual(links, { arms: true, legs: true });

  // 1) 오른어깨 선택 → 양팔은 오른팔 기준, 양다리는 (오른다리가 아니므로) 왼다리 기준
  const rightArmSel = engine.alignLinkedLimbsOnEnable(pose, links, "rightShoulder");
  for (const pair of engine.JOINT_LINK_GROUP_PAIRS.arms) {
    assert.deepEqual(rightArmSel.joints[pair.left], engine.mirrorJointEuler(pose.joints[pair.right]));
    assert.deepEqual(rightArmSel.joints[pair.right], pose.joints[pair.right]);
  }
  for (const pair of engine.JOINT_LINK_GROUP_PAIRS.legs) {
    assert.deepEqual(rightArmSel.joints[pair.right], engine.mirrorJointEuler(pose.joints[pair.left]));
    assert.deepEqual(rightArmSel.joints[pair.left], pose.joints[pair.left]);
  }

  // 2) 오른무릎 선택 → 양다리는 오른다리 기준, 양팔은 왼팔 기준
  const rightLegSel = engine.alignLinkedLimbsOnEnable(pose, links, "rightKnee");
  for (const pair of engine.JOINT_LINK_GROUP_PAIRS.arms) {
    assert.deepEqual(rightLegSel.joints[pair.right], engine.mirrorJointEuler(pose.joints[pair.left]));
    assert.deepEqual(rightLegSel.joints[pair.left], pose.joints[pair.left]);
  }
  for (const pair of engine.JOINT_LINK_GROUP_PAIRS.legs) {
    assert.deepEqual(rightLegSel.joints[pair.left], engine.mirrorJointEuler(pose.joints[pair.right]));
    assert.deepEqual(rightLegSel.joints[pair.right], pose.joints[pair.right]);
  }

  // 3) 골반 선택 → 팔·다리 모두 왼쪽 기준으로 정렬
  const coreSel = engine.alignLinkedLimbsOnEnable(pose, links, "pelvis");
  for (const pair of [...engine.JOINT_LINK_GROUP_PAIRS.arms, ...engine.JOINT_LINK_GROUP_PAIRS.legs]) {
    assert.deepEqual(coreSel.joints[pair.right], engine.mirrorJointEuler(pose.joints[pair.left]));
    assert.deepEqual(coreSel.joints[pair.left], pose.joints[pair.left]);
  }
  assert.deepEqual(coreSel.joints.pelvis, [0, 0, 0], "몸통 관절은 그대로");
});

test("묶기 OFF 에서는 alignLinkedLimbsOnEnable 이 자세를 바꾸지 않는다 · 정렬은 멱등 · 켠 뒤 편집도 대칭 유지", () => {
  const pose = poseWith({
    leftShoulder: [30, 20, 40],
    rightShoulder: [-10, 0, 5],
    leftElbow: [12, 0, -30],
    rightElbow: [55, 40, 20],
    leftHip: [10, 5, -15],
    rightHip: [-25, 12, 35],
  });

  // OFF — 아무것도 바꾸지 않는다
  const off = engine.alignLinkedLimbsOnEnable(pose, { arms: false, legs: false }, "rightShoulder");
  assert.deepEqual(off, pose);

  // 켜기 → 정렬 → 다시 정렬해도 같다(멱등)
  const links = engine.toggleJointLink(engine.EMPTY_JOINT_LINK_STATE, "arms");
  const aligned = engine.alignLinkedLimbsOnEnable(pose, links, "leftShoulder");
  assert.deepEqual(engine.alignLinkedLimbsOnEnable(aligned, links, "leftShoulder"), aligned);

  // 켠 뒤에는 반대쪽(오른팔)을 편집해도 왼팔이 즉시 대칭으로 따라온다
  const edited = engine.setJointAxisWithLink(aligned, "rightElbow", 2, 33, links);
  assert.deepEqual(edited.joints.rightElbow, [12, 0, 33]);
  assert.deepEqual(edited.joints.leftElbow, engine.mirrorJointEuler(edited.joints.rightElbow));
  assert.deepEqual(edited.joints.leftElbow, [12, 0, -33]);
});

test("묶기 상태는 편집기 UI 상태 — 클립 직렬화·저장 스키마에 들어가지 않는다", () => {
  const typesKeys = Object.keys(types.createDefaultMotionPose());
  assert.deepEqual(typesKeys.sort(), ["joints", "pelvisOffset"]);
  const clip = engine.createDefaultMotionClip("bird-dog", "버드독");
  assert.ok(!("links" in clip) && !("linkState" in clip), "클립에 묶기 상태 없음");
  const json = JSON.parse(engine.serializeMotionClip(clip));
  assert.ok(!("links" in json) && !("linkState" in json), "직렬화 JSON 에 묶기 상태 없음");
});
