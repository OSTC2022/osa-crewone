/**
 * 크루원 「3D 모션 스튜디오」 — 순수 모션 엔진 (부수효과·DB·네트워크·three.js 의존 0)
 *
 *  · 오일러(도) ↔ 쿼터니언, Quaternion Slerp 보간(smooth) · 오일러 선형 보간(linear)
 *  · 루프 샘플링(sampleMotionPose — 60fps 재생·영상 녹화가 매 프레임 호출)
 *  · 좌우 대칭 미러링(좌→우 / 우→좌 복사)
 *  · 모션 JSON 스키마 검증(validate·정규화) — localStorage 저장·JSON 가져오기 공용
 *  · 키프레임 편집(추가·복제·삭제·시간 이동·루프 길이) 불변 함수
 *  · 순방향 기구학(computeJointWorldPositions) — 프리셋 생체역학 검증·단위 테스트용
 *
 *  좌표계·관절 정의는 lib/strength-motion-types.ts 참고. 서버·클라이언트·단위 테스트 공용.
 */
import {
  MOTION_JOINT_IDS,
  MOTION_JOINTS,
  MOTION_LIMITS,
  MOTION_PROP_IDS,
  MIRROR_PAIRS,
  MOTION_PELVIS_REST_Y,
  cloneMotionPose,
  createDefaultMotionPose,
  type JointEuler,
  type JointId,
  type MotionClip,
  type MotionInterpolation,
  type MotionKeyframe,
  type MotionPose,
  type MotionPropId,
  type MotionQuat,
  type SampledMotionPose,
} from "@/lib/strength-motion-types";

/* ------------------------------------------------------------------ */
/*  스칼라 · 각도 · 쿼터니언                                             */
/* ------------------------------------------------------------------ */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function degToRad(deg: number): number {
  return deg * DEG2RAD;
}

export function radToDeg(rad: number): number {
  return rad * RAD2DEG;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function roundTo(value: number, digits = 2): number {
  const p = 10 ** digits;
  return Math.round(value * p) / p;
}

/** 오일러 XYZ(도) → 쿼터니언 [x, y, z, w] (three.js Euler 'XYZ' 와 동일 공식) */
export function eulerDegToQuat(euler: JointEuler): MotionQuat {
  const x = euler[0] * DEG2RAD;
  const y = euler[1] * DEG2RAD;
  const z = euler[2] * DEG2RAD;
  const c1 = Math.cos(x / 2);
  const c2 = Math.cos(y / 2);
  const c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2);
  const s2 = Math.sin(y / 2);
  const s3 = Math.sin(z / 2);
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ];
}

/** 쿼터니언 [x, y, z, w] → 오일러 XYZ(도) (three.js Euler.setFromQuaternion 'XYZ' 와 동일) */
export function quatToEulerDeg(q: MotionQuat): JointEuler {
  const [x, y, z, w] = q;
  const m11 = 1 - 2 * (y * y + z * z);
  const m12 = 2 * (x * y - z * w);
  const m13 = 2 * (x * z + y * w);
  const m22 = 1 - 2 * (x * x + z * z);
  const m23 = 2 * (y * z - x * w);
  const m32 = 2 * (y * z + x * w);
  const m33 = 1 - 2 * (x * x + y * y);
  const ey = Math.asin(clamp(m13, -1, 1));
  let ex: number;
  let ez: number;
  if (Math.abs(m13) < 0.9999999) {
    ex = Math.atan2(-m23, m33);
    ez = Math.atan2(-m12, m11);
  } else {
    ex = Math.atan2(m32, m22);
    ez = 0;
  }
  return [roundTo(ex * RAD2DEG, 2), roundTo(ey * RAD2DEG, 2), roundTo(ez * RAD2DEG, 2)];
}

export function quatNormalize(q: MotionQuat): MotionQuat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

export function quatDot(a: MotionQuat, b: MotionQuat): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
}

/** 두 쿼터니언 사이 최단 호 구면 선형 보간(Slerp) — three.js Quaternion.slerp 와 동일 결과 */
export function quatSlerp(a: MotionQuat, b: MotionQuat, t: number): MotionQuat {
  const u = clamp(t, 0, 1);
  let bx = b[0];
  let by = b[1];
  let bz = b[2];
  let bw = b[3];
  let cosHalfTheta = quatDot(a, [bx, by, bz, bw]);
  if (cosHalfTheta < 0) {
    cosHalfTheta = -cosHalfTheta;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  if (cosHalfTheta >= 0.9995) {
    // 거의 같은 회전 — 선형 보간 후 정규화
    return quatNormalize([
      a[0] + (bx - a[0]) * u,
      a[1] + (by - a[1]) * u,
      a[2] + (bz - a[2]) * u,
      a[3] + (bw - a[3]) * u,
    ]);
  }
  const halfTheta = Math.acos(cosHalfTheta);
  const sinHalfTheta = Math.sqrt(1 - cosHalfTheta * cosHalfTheta);
  const ratioA = Math.sin((1 - u) * halfTheta) / sinHalfTheta;
  const ratioB = Math.sin(u * halfTheta) / sinHalfTheta;
  return [a[0] * ratioA + bx * ratioB, a[1] * ratioA + by * ratioB, a[2] * ratioA + bz * ratioB, a[3] * ratioA + bw * ratioB];
}

/** 0~1 구간을 부드럽게 가속·감속(3t² − 2t³) */
export function smoothstep(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

/* ------------------------------------------------------------------ */
/*  루프 샘플링                                                         */
/* ------------------------------------------------------------------ */

function poseToSampled(pose: MotionPose): SampledMotionPose {
  const joints = {} as Record<JointId, MotionQuat>;
  for (const id of MOTION_JOINT_IDS) joints[id] = eulerDegToQuat(pose.joints[id] ?? [0, 0, 0]);
  return {
    joints,
    pelvisOffset: { height: pose.pelvisOffset?.height ?? 0, foreAft: pose.pelvisOffset?.foreAft ?? 0 },
  };
}

function sortedKeyframes(clip: MotionClip): MotionKeyframe[] {
  return [...clip.keyframes].sort((a, b) => a.time - b.time);
}

type Segment = {
  from: MotionKeyframe;
  to: MotionKeyframe;
  /** 0~1 진행률 (easing 전) */
  u: number;
};

function segmentAt(keyframes: MotionKeyframe[], duration: number, time: number): Segment | null {
  const n = keyframes.length;
  if (n === 0) return null;
  if (n === 1) return { from: keyframes[0], to: keyframes[0], u: 0 };
  const dur = Math.max(duration, 0.001);
  const t = ((time % dur) + dur) % dur;
  // 마지막으로 time <= t 인 키프레임
  let idx = -1;
  for (let i = 0; i < n; i++) {
    if (keyframes[i].time <= t + 1e-9) idx = i;
    else break;
  }
  if (idx === -1) {
    // 첫 키프레임보다 이른 시각 → 마지막 키프레임에서 첫 키프레임으로 루프를 넘어가는 구간
    const from = keyframes[n - 1];
    const to = keyframes[0];
    const span = to.time + dur - from.time;
    const u = span <= 1e-6 ? 1 : (t + dur - from.time) / span;
    return { from, to, u: clamp(u, 0, 1) };
  }
  if (idx === n - 1) {
    const from = keyframes[n - 1];
    const to = keyframes[0];
    const span = to.time + dur - from.time;
    const u = span <= 1e-6 ? 1 : (t - from.time) / span;
    return { from, to, u: clamp(u, 0, 1) };
  }
  const from = keyframes[idx];
  const to = keyframes[idx + 1];
  const span = to.time - from.time;
  const u = span <= 1e-6 ? 1 : (t - from.time) / span;
  return { from, to, u: clamp(u, 0, 1) };
}

/**
 * 시간 t(초)에서의 모션 자세를 쿼터니언으로 샘플링한다.
 *  · time 은 duration 으로 자동 루프(wrap)된다.
 *  · smooth: smoothstep 가속·감속 + Quaternion Slerp · linear: 오일러 각 선형 보간
 */
export function sampleMotionPose(clip: MotionClip, time: number): SampledMotionPose {
  const kfs = sortedKeyframes(clip);
  const seg = segmentAt(kfs, clip.duration, time);
  if (!seg) return poseToSampled(createDefaultMotionPose());
  const eased = clip.interpolation === "smooth" ? smoothstep(seg.u) : seg.u;
  const fromPose = seg.from.pose;
  const toPose = seg.to.pose;
  const joints = {} as Record<JointId, MotionQuat>;
  for (const id of MOTION_JOINT_IDS) {
    const a = fromPose.joints[id] ?? [0, 0, 0];
    const b = toPose.joints[id] ?? [0, 0, 0];
    if (clip.interpolation === "linear") {
      const e: JointEuler = [a[0] + (b[0] - a[0]) * seg.u, a[1] + (b[1] - a[1]) * seg.u, a[2] + (b[2] - a[2]) * seg.u];
      joints[id] = eulerDegToQuat(e);
    } else {
      joints[id] = quatSlerp(eulerDegToQuat(a), eulerDegToQuat(b), eased);
    }
  }
  const ah = fromPose.pelvisOffset?.height ?? 0;
  const bh = toPose.pelvisOffset?.height ?? 0;
  const az = fromPose.pelvisOffset?.foreAft ?? 0;
  const bz = toPose.pelvisOffset?.foreAft ?? 0;
  return {
    joints,
    pelvisOffset: {
      height: ah + (bh - ah) * eased,
      foreAft: az + (bz - az) * eased,
    },
  };
}

/** 시간 t(초)에서의 자세를 오일러(도)로 반환 — 편집 UI·현재 자세 캡처용 */
export function sampleMotionPoseEuler(clip: MotionClip, time: number): MotionPose {
  const sampled = sampleMotionPose(clip, time);
  const joints = {} as Record<JointId, JointEuler>;
  for (const id of MOTION_JOINT_IDS) joints[id] = quatToEulerDeg(sampled.joints[id]);
  return { joints, pelvisOffset: sampled.pelvisOffset };
}

/* ------------------------------------------------------------------ */
/*  좌우 대칭 미러링                                                    */
/* ------------------------------------------------------------------ */

/** 거울상(시상면 X=0 반사) 회전 — X 유지 · Y·Z 부호 반전 */
export function mirrorJointEuler(euler: JointEuler): JointEuler {
  const x = roundTo(euler[0], 2);
  const y = roundTo(-euler[1], 2);
  const z = roundTo(-euler[2], 2);
  // −0 을 0 으로 정규화한다(JSON·비교 일관성)
  return [x === 0 ? 0 : x, y === 0 ? 0 : y, z === 0 ? 0 : z];
}

export type MirrorDirection = "left-to-right" | "right-to-left";

/**
 * 좌우 대칭 복사 — 한쪽 팔·다리 관절의 회전을 반대쪽으로 거울 복사한다.
 *  · 원본 쪽 관절과 몸통(골반·척추·가슴·목·머리)은 그대로 둔다.
 *  · 반사 공식: 회전각 (x, y, z) → (x, -y, -z) — 시상면 거울에서 팔·다리 굽힘은 같은 방향, 벌림·비틀림은 반대.
 */
export function mirrorPoseSide(pose: MotionPose, direction: MirrorDirection): MotionPose {
  const next = cloneMotionPose(pose);
  for (const pair of MIRROR_PAIRS) {
    const src = direction === "left-to-right" ? pair.left : pair.right;
    const dst = direction === "left-to-right" ? pair.right : pair.left;
    next.joints[dst] = mirrorJointEuler(pose.joints[src]);
  }
  return next;
}

/* ------------------------------------------------------------------ */
/*  좌우 묶기(연동) — 편집기 UI 상태 · 순수 로직                           */
/* ------------------------------------------------------------------ */

/** 묶기 그룹 — 양팔(어깨·팔꿈치·손목) / 양다리(고관절·무릎·발목) */
export type JointLinkGroup = "arms" | "legs";

/** 편집기에서 켜고 끄는 묶기 상태(저장 데이터·클립 스키마에는 넣지 않는다) */
export type JointLinkState = { arms: boolean; legs: boolean };

export const EMPTY_JOINT_LINK_STATE: JointLinkState = { arms: false, legs: false };

export const JOINT_LINK_GROUP_PAIRS: Record<JointLinkGroup, Array<{ left: JointId; right: JointId }>> = {
  arms: [
    { left: "leftShoulder", right: "rightShoulder" },
    { left: "leftElbow", right: "rightElbow" },
    { left: "leftWrist", right: "rightWrist" },
  ],
  legs: [
    { left: "leftHip", right: "rightHip" },
    { left: "leftKnee", right: "rightKnee" },
    { left: "leftAnkle", right: "rightAnkle" },
  ],
};

/** 그룹에 속한 좌우 관절 id (칩 연동 표시용) */
export const JOINT_LINK_GROUP_IDS: Record<JointLinkGroup, JointId[]> = {
  arms: JOINT_LINK_GROUP_PAIRS.arms.flatMap((p) => [p.left, p.right]),
  legs: JOINT_LINK_GROUP_PAIRS.legs.flatMap((p) => [p.left, p.right]),
};

/** 관절이 어느 묶기 그룹에 속하는지 — 몸통(골반·척추·가슴·목·머리)은 null */
export function linkGroupForJoint(joint: JointId): JointLinkGroup | null {
  for (const group of ["arms", "legs"] as const) {
    if (JOINT_LINK_GROUP_PAIRS[group].some((p) => p.left === joint || p.right === joint)) return group;
  }
  return null;
}

/** 좌우 짝꿍 관절 — leftShoulder ↔ rightShoulder … 몸통은 null */
export function mirrorJointPartner(joint: JointId): JointId | null {
  for (const pair of MIRROR_PAIRS) {
    if (pair.left === joint) return pair.right;
    if (pair.right === joint) return pair.left;
  }
  return null;
}

/** 이 관절이 지금 묶여서 반대쪽과 같이 움직이는 상태인가 */
export function isJointLinked(joint: JointId, links: JointLinkState): boolean {
  const group = linkGroupForJoint(joint);
  return group ? Boolean(links[group]) : false;
}

/** 묶기 버튼 하나(양팔 / 양다리) 토글 */
export function toggleJointLink(links: JointLinkState, group: JointLinkGroup): JointLinkState {
  return { ...links, [group]: !links[group] };
}

/** 「양쪽 다 묶기」 토글 — 둘 다 켜져 있으면 둘 다 끄고, 아니면 둘 다 켠다 */
export function toggleAllJointLinks(links: JointLinkState): JointLinkState {
  const next = !(links.arms && links.legs);
  return { arms: next, legs: next };
}

/**
 * 묶기를 켤 때 기준이 되는 쪽 — 선택한 관절이 그 그룹(양팔/양다리)의 오른쪽 관절이면 "right",
 * 그 외(왼쪽 관절 · 몸통 · 다른 그룹 관절 선택 중)면 "left".
 */
export function linkReferenceSide(
  group: JointLinkGroup,
  selectedJoint: JointId | null | undefined,
): "left" | "right" {
  if (!selectedJoint) return "left";
  return JOINT_LINK_GROUP_PAIRS[group].some((p) => p.right === selectedJoint) ? "right" : "left";
}

/**
 * 묶기 ON 순간 — 켜진 그룹의 전체 사지(팔=어깨+팔꿈치+손목, 다리=고관절+무릎+발목)를 즉시 대칭 정렬한다.
 *  · 「양팔 묶기」를 켤 때 선택 관절이 오른팔(rightShoulder/rightElbow/rightWrist)이면 오른팔 전체가 기준
 *    → 왼팔 전체를 mirrorJointEuler 로 복사. 그 외(왼팔 · 몸통 · 다리 선택)면 왼팔 전체가 기준 → 오른팔 전체 복사.
 *  · 「양다리 묶기」는 rightHip/rightKnee/rightAnkle 이면 오른다리 기준, 그 외는 왼다리 기준.
 *  · 「양쪽 다 묶기」는 팔·다리 모두 위 규칙대로 정렬한다.
 *  · 대칭 규칙은 기존 mirrorPoseSide 와 같은 mirrorJointEuler(X 유지 · Y·Z 부호 반전, 소수 2자리).
 *  · 원본 pose 는 변경하지 않고 새 pose 를 반환한다.
 */
export function alignLinkedLimbsOnEnable(
  pose: MotionPose,
  links: JointLinkState,
  selectedJoint: JointId | null | undefined,
): MotionPose {
  const next = cloneMotionPose(pose);
  for (const group of ["arms", "legs"] as const) {
    if (!links[group]) continue;
    const useRightRef = linkReferenceSide(group, selectedJoint) === "right";
    for (const pair of JOINT_LINK_GROUP_PAIRS[group]) {
      if (useRightRef) {
        next.joints[pair.left] = mirrorJointEuler(pose.joints[pair.right] ?? [0, 0, 0]);
      } else {
        next.joints[pair.right] = mirrorJointEuler(pose.joints[pair.left] ?? [0, 0, 0]);
      }
    }
  }
  return next;
}

/**
 * 관절 한 축(X/Y/Z)을 바꾸면서, 묶여 있으면 반대쪽 짝꿍도 mirrorJointEuler 대칭 규칙으로 즉시 맞춘다.
 *  · 대칭 규칙은 기존 mirrorPoseSide 와 완전히 같은 함수(mirrorJointEuler)를 재사용한다 — X 유지 · Y·Z 부호 반전.
 *  · 원본 pose 는 변경하지 않고 새 pose 를 반환한다.
 */
export function setJointAxisWithLink(
  pose: MotionPose,
  joint: JointId,
  axis: 0 | 1 | 2,
  value: number,
  links: JointLinkState,
): MotionPose {
  const next = cloneMotionPose(pose);
  const cur = next.joints[joint] ?? [0, 0, 0];
  const euler: JointEuler = [cur[0], cur[1], cur[2]];
  euler[axis] = value === 0 ? 0 : value;
  next.joints[joint] = euler;
  const partner = mirrorJointPartner(joint);
  if (partner && isJointLinked(joint, links)) {
    next.joints[partner] = mirrorJointEuler(euler);
  }
  return next;
}

/** 선택 관절 0° 리셋 — 묶여 있으면 반대쪽 짝꿍도 함께 0°로 되돌린다 */
export function resetJointWithLink(pose: MotionPose, joint: JointId, links: JointLinkState): MotionPose {
  const next = cloneMotionPose(pose);
  next.joints[joint] = [0, 0, 0];
  const partner = mirrorJointPartner(joint);
  if (partner && isJointLinked(joint, links)) next.joints[partner] = [0, 0, 0];
  return next;
}

/* ------------------------------------------------------------------ */
/*  순방향 기구학 (프리셋 검증·테스트)                                   */
/* ------------------------------------------------------------------ */

export type Vec3 = [number, number, number];

export function rotateVecByQuat(v: Vec3, q: MotionQuat): Vec3 {
  const [qx, qy, qz, qw] = q;
  const [vx, vy, vz] = v;
  // t = 2 * cross(q.xyz, v)
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  // v' = v + w*t + cross(q.xyz, t)
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

export function quatMultiply(a: MotionQuat, b: MotionQuat): MotionQuat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

/** 관절별 월드 위치(미터) — 아바타 리그와 같은 계층·오프셋으로 계산 */
export function computeJointWorldPositions(pose: MotionPose): Record<JointId, Vec3> {
  const positions = {} as Record<JointId, Vec3>;
  const quats = {} as Record<JointId, MotionQuat>;
  for (const joint of MOTION_JOINTS) {
    const local = eulerDegToQuat(pose.joints[joint.id] ?? [0, 0, 0]);
    if (!joint.parent) {
      positions[joint.id] = [0, MOTION_PELVIS_REST_Y + (pose.pelvisOffset?.height ?? 0), pose.pelvisOffset?.foreAft ?? 0];
      quats[joint.id] = local;
    } else {
      const pp = positions[joint.parent];
      const pq = quats[joint.parent];
      const off = rotateVecByQuat(joint.offset, pq);
      positions[joint.id] = [pp[0] + off[0], pp[1] + off[1], pp[2] + off[2]];
      quats[joint.id] = quatMultiply(pq, local);
    }
  }
  return positions;
}

/** 관절 월드 회전 쿼터니언 */
export function computeJointWorldQuats(pose: MotionPose): Record<JointId, MotionQuat> {
  const quats = {} as Record<JointId, MotionQuat>;
  for (const joint of MOTION_JOINTS) {
    const local = eulerDegToQuat(pose.joints[joint.id] ?? [0, 0, 0]);
    if (!joint.parent) quats[joint.id] = local;
    else quats[joint.id] = quatMultiply(quats[joint.parent], local);
  }
  return quats;
}

/* ------------------------------------------------------------------ */
/*  기본 클립 · 키프레임 편집                                           */
/* ------------------------------------------------------------------ */

export function createMotionId(prefix = "kf"): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createKeyframe(pose: MotionPose, time: number, label?: string, id?: string): MotionKeyframe {
  const kf: MotionKeyframe = { id: id ?? createMotionId(), time: roundTo(Math.max(0, time), 2), pose: cloneMotionPose(pose) };
  if (label) kf.label = label;
  return kf;
}

export function createDefaultMotionClip(exerciseId: string, name = "새 모션"): MotionClip {
  return {
    version: 1,
    exerciseId,
    name,
    duration: 5,
    interpolation: "smooth",
    prop: "none",
    keyframes: [createKeyframe(createDefaultMotionPose(), 0, "기본 자세", "kf-0")],
    updatedAt: new Date().toISOString(),
  };
}

export function clampClipDuration(seconds: number): number {
  if (!Number.isFinite(seconds)) return 5;
  return roundTo(clamp(seconds, MOTION_LIMITS.durationMin, MOTION_LIMITS.durationMax), 2);
}

function touchClip(clip: MotionClip, keyframes: MotionKeyframe[], patch?: Partial<MotionClip>): MotionClip {
  return {
    ...clip,
    ...patch,
    keyframes: [...keyframes].sort((a, b) => a.time - b.time),
    updatedAt: new Date().toISOString(),
  };
}

/** 같은 시각(±0.03초)에 이미 키프레임이 있는지 */
export function keyframeIndexAtTime(clip: MotionClip, time: number, tolerance = 0.03): number {
  let best = -1;
  let bestDiff = Infinity;
  clip.keyframes.forEach((kf, i) => {
    const d = Math.abs(kf.time - time);
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  });
  return bestDiff <= tolerance ? best : -1;
}

export function findNearestKeyframeIndex(clip: MotionClip, time: number): number {
  if (clip.keyframes.length === 0) return -1;
  const dur = Math.max(clip.duration, 0.001);
  const t = ((time % dur) + dur) % dur;
  let best = 0;
  let bestDiff = Infinity;
  clip.keyframes.forEach((kf, i) => {
    const raw = Math.abs(kf.time - t);
    const d = Math.min(raw, dur - raw);
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  });
  return best;
}

/** 현재 시각에 새 키프레임을 추가한다 — 같은 시각이면 겹치지 않는 다음 빈 자리(0.25초 간격)로 민다 */
export function addKeyframe(clip: MotionClip, time: number, pose: MotionPose, label?: string): MotionClip {
  const dur = clip.duration;
  let t = roundTo(clamp(((time % dur) + dur) % dur, 0, Math.max(0, dur - 0.01)), 2);
  let guard = 0;
  while (keyframeIndexAtTime(clip, t, 0.06) >= 0 && guard < 60) {
    t = roundTo((t + 0.25) % Math.max(0.01, dur - 0.01), 2);
    guard += 1;
  }
  if (keyframeIndexAtTime(clip, t, 0.06) >= 0) return clip;
  const kf = createKeyframe(pose, t, label);
  return touchClip(clip, [...clip.keyframes, kf]);
}

/** 선택 키프레임을 반대쪽 절반(또는 +0.5초) 자리로 복제한다 */
export function duplicateKeyframe(clip: MotionClip, index: number): MotionClip {
  const src = clip.keyframes[index];
  if (!src) return clip;
  const dur = clip.duration;
  let t = roundTo((src.time + 0.5) % Math.max(0.01, dur - 0.01), 2);
  let guard = 0;
  while (keyframeIndexAtTime(clip, t, 0.06) >= 0 && guard < 60) {
    t = roundTo((t + 0.25) % Math.max(0.01, dur - 0.01), 2);
    guard += 1;
  }
  if (keyframeIndexAtTime(clip, t, 0.06) >= 0) return clip;
  const copy = createKeyframe(src.pose, t, src.label);
  return touchClip(clip, [...clip.keyframes, copy]);
}

/** 키프레임 삭제 — 최소 1개는 남긴다 */
export function removeKeyframe(clip: MotionClip, index: number): MotionClip {
  if (clip.keyframes.length <= 1) return clip;
  if (index < 0 || index >= clip.keyframes.length) return clip;
  return touchClip(
    clip,
    clip.keyframes.filter((_, i) => i !== index),
  );
}

/** 키프레임 시각 이동 — 0 이상 duration 미만으로 제한 */
export function moveKeyframeTime(clip: MotionClip, index: number, time: number): MotionClip {
  const kf = clip.keyframes[index];
  if (!kf) return clip;
  const maxT = Math.max(0, clip.duration - 0.01);
  const t = roundTo(clamp(Number.isFinite(time) ? time : kf.time, 0, maxT), 2);
  const next = clip.keyframes.map((k, i) => (i === index ? { ...k, time: t } : k));
  return touchClip(clip, next);
}

export function updateKeyframePose(clip: MotionClip, index: number, pose: MotionPose): MotionClip {
  const kf = clip.keyframes[index];
  if (!kf) return clip;
  const next = clip.keyframes.map((k, i) => (i === index ? { ...k, pose: cloneMotionPose(pose) } : k));
  return touchClip(clip, next);
}

export function setKeyframeLabel(clip: MotionClip, index: number, label: string): MotionClip {
  const kf = clip.keyframes[index];
  if (!kf) return clip;
  const clean = label.trim().slice(0, 24);
  const next = clip.keyframes.map((k, i) => {
    if (i !== index) return k;
    const copy = { ...k };
    if (clean) copy.label = clean;
    else delete copy.label;
    return copy;
  });
  return touchClip(clip, next);
}

/** 루프 길이 변경 — 2~10초로 제한하고 범위를 벗어난 키프레임 시각은 안쪽으로 당긴다 */
export function setClipDuration(clip: MotionClip, seconds: number): MotionClip {
  const duration = clampClipDuration(seconds);
  const maxT = Math.max(0, duration - 0.01);
  const kfs = clip.keyframes.map((k) => (k.time > maxT ? { ...k, time: roundTo(maxT, 2) } : k));
  return touchClip(clip, kfs, { duration });
}

export function setClipInterpolation(clip: MotionClip, interpolation: MotionInterpolation): MotionClip {
  return { ...clip, interpolation, updatedAt: new Date().toISOString() };
}

export function setClipProp(clip: MotionClip, prop: MotionPropId): MotionClip {
  return { ...clip, prop, updatedAt: new Date().toISOString() };
}

export function setClipExercise(clip: MotionClip, exerciseId: string, name: string): MotionClip {
  return { ...clip, exerciseId, name, updatedAt: new Date().toISOString() };
}

/* ------------------------------------------------------------------ */
/*  JSON 스키마 검증 · 직렬화                                           */
/* ------------------------------------------------------------------ */

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parsePose(raw: unknown): MotionPose | null {
  if (!isRecord(raw)) return null;
  const rawJoints = raw.joints;
  if (!isRecord(rawJoints)) return null;
  const joints = {} as Record<JointId, JointEuler>;
  for (const id of MOTION_JOINT_IDS) {
    const v = rawJoints[id];
    if (!Array.isArray(v) || v.length !== 3) return null;
    const nums = v.map((n) => (typeof n === "number" ? n : Number.NaN));
    if (nums.some((n) => !Number.isFinite(n))) return null;
    joints[id] = [
      roundTo(clamp(nums[0], MOTION_LIMITS.rotationMin, MOTION_LIMITS.rotationMax), 2),
      roundTo(clamp(nums[1], MOTION_LIMITS.rotationMin, MOTION_LIMITS.rotationMax), 2),
      roundTo(clamp(nums[2], MOTION_LIMITS.rotationMin, MOTION_LIMITS.rotationMax), 2),
    ];
  }
  const rawOffset = isRecord(raw.pelvisOffset) ? raw.pelvisOffset : {};
  const heightRaw = typeof rawOffset.height === "number" && Number.isFinite(rawOffset.height) ? rawOffset.height : 0;
  const foreAftRaw = typeof rawOffset.foreAft === "number" && Number.isFinite(rawOffset.foreAft) ? rawOffset.foreAft : 0;
  return {
    joints,
    pelvisOffset: {
      height: roundTo(clamp(heightRaw, MOTION_LIMITS.pelvisHeightMin, MOTION_LIMITS.pelvisHeightMax), 3),
      foreAft: roundTo(clamp(foreAftRaw, MOTION_LIMITS.pelvisForeAftMin, MOTION_LIMITS.pelvisForeAftMax), 3),
    },
  };
}

/**
 * 저장(localStorage)·가져오기(JSON 파일) 공용 검증.
 *  · 문자열이면 JSON.parse 시도, 객체면 그대로 검사.
 *  · 필수: duration 2~10 · interpolation(smooth|linear) · keyframes 1개 이상 · 17개 관절 3축 유한수.
 *  · 선택/관대: version·prop·label·updatedAt — 알 수 없으면 기본값으로 보정, 키프레임은 시각 순 정렬.
 *  · 하나라도 어긋나면 null (조용히 일부만 살리지 않는다).
 */
export function parseMotionClipJSON(input: unknown): MotionClip | null {
  let raw: unknown = input;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!isRecord(raw)) return null;
  if (raw.version !== undefined && raw.version !== 1) return null;
  if (raw.interpolation !== "smooth" && raw.interpolation !== "linear") return null;
  const duration = typeof raw.duration === "number" ? raw.duration : Number.NaN;
  if (!Number.isFinite(duration) || duration < MOTION_LIMITS.durationMin || duration > MOTION_LIMITS.durationMax) return null;
  if (!Array.isArray(raw.keyframes) || raw.keyframes.length < 1 || raw.keyframes.length > 80) return null;

  const maxT = Math.max(0, duration - 0.01);
  const keyframes: MotionKeyframe[] = [];
  for (let i = 0; i < raw.keyframes.length; i++) {
    const k = raw.keyframes[i];
    if (!isRecord(k)) return null;
    const timeRaw = typeof k.time === "number" ? k.time : Number.NaN;
    if (!Number.isFinite(timeRaw) || timeRaw < -0.001 || timeRaw > duration + 0.001) return null;
    const pose = parsePose(k.pose);
    if (!pose) return null;
    const id = typeof k.id === "string" && k.id.trim() ? k.id.trim().slice(0, 64) : `kf-${i}`;
    const label = typeof k.label === "string" && k.label.trim() ? k.label.trim().slice(0, 24) : undefined;
    const kf: MotionKeyframe = { id, time: roundTo(clamp(timeRaw, 0, maxT), 2), pose };
    if (label) kf.label = label;
    keyframes.push(kf);
  }
  keyframes.sort((a, b) => a.time - b.time);

  const propRaw = typeof raw.prop === "string" ? raw.prop : "none";
  const prop: MotionPropId = (MOTION_PROP_IDS as readonly string[]).includes(propRaw) ? (propRaw as MotionPropId) : "none";
  const exerciseId = typeof raw.exerciseId === "string" ? raw.exerciseId.slice(0, 64) : "";
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 80) : "커스텀 모션";
  const updatedAt = typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt.slice(0, 40) : new Date().toISOString();

  return {
    version: 1,
    exerciseId,
    name,
    duration: roundTo(duration, 2),
    interpolation: raw.interpolation,
    prop,
    keyframes,
    updatedAt,
  };
}

export function serializeMotionClip(clip: MotionClip): string {
  return JSON.stringify(clip, null, 2);
}

/** 저장 파일 이름용 슬러그 (예: "bird-dog-motion") */
export function motionExportFileName(clip: MotionClip): string {
  const base = (clip.exerciseId || clip.name || "motion")
    .toLowerCase()
    .replace(/[^a-z0-9가-힣_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${base || "motion"}-motion.json`;
}
