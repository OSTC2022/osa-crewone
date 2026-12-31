"use client";

/**
 * 크루원 「3D 모션 스튜디오」 — three.js 절차적 아바타 뷰어 (외부 CDN · GLB 파일 의존 0)
 *
 *  · next/dynamic(..., { ssr: false }) 로만 불러온다 (일반 회원 페이지 번들에 three.js 0).
 *  · 라이트 스튜디오(#F1F5F9~#FFFFFF) + 블루 그리드 매트 위 애슬레틱 피규어
 *    (피부톤 · 네이비 기능성 티 · 블랙 쇼츠 · 화이트 러닝화 · 블루 관절 조인트 마커).
 *  · 17개 관절 클릭 선택(Raycaster) · OrbitControls 회전/줌 · 카메라 프리셋 5종.
 *  · 60fps 루프: 매 프레임 lib/strength-motion-engine.ts sampleMotionPose 로
 *    Quaternion Slerp 자세를 계산해 관절 쿼터니언에 반영한다.
 *  · 소품 토글: 매트 · 플랫 벤치 · 40cm 스텝박스 · 백익스텐션 벤치 · 바벨 · 덤벨(양손) · 케틀벨.
 *  · 영상 녹화는 부모가 ref.getCanvas().captureStream(30) 으로 이 캔버스를 그대로 잡는다.
 */

import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

import { computeJointWorldPositions, sampleMotionPose, sampleMotionPoseEuler } from "@/lib/strength-motion-engine";
import {
  HIP_THRUST_BARBELL_ANCHOR,
  HIP_THRUST_BARBELL_PAD_RADIUS,
  MOTION_JOINT_IDS,
  MOTION_JOINTS,
  MOTION_PELVIS_REST_Y,
  MOTION_PROP_IDS,
  type JointId,
  type MotionCameraPresetId,
  type MotionClip,
  type MotionPropId,
} from "@/lib/strength-motion-types";

export type StrengthMotionViewerHandle = {
  getCanvas: () => HTMLCanvasElement | null;
  getTime: () => number;
  seek: (time: number) => void;
  /**
   * 지정 시각(초)의 자세를 즉시 렌더하고 캔버스를 PNG data URL 로 돌려준다 — 실사 재현 3컷 캡처용.
   *  · same task 안에서 렌더 → toDataURL 을 동기로 끝내므로 재생 중에도 그 시점의 프레임이 경합 없이 잡힌다.
   *  · 뷰어가 아직 준비되지 않았거나 캡처에 실패하면 null.
   */
  captureFrame: (time: number) => string | null;
};

export type StrengthMotionViewerProps = {
  clip: MotionClip;
  playing: boolean;
  /** 시킹할 시각(초) — seekToken 이 바뀔 때 적용 */
  seekTime: number;
  /** 시킹 토큰 (증가할 때마다 seekTime 으로 이동) */
  seekToken: number;
  selectedJoint: JointId | null;
  onSelectJoint?: (joint: JointId) => void;
  cameraPreset: MotionCameraPresetId;
  /** 재생 중 시간 통지(약 15fps) · 시킹/일시정지 시 즉시 */
  onTimeChange?: (time: number) => void;
  /**
   * 읽기 전용 전시 모드(자세 가이드 모달) — 기본 true.
   *  false 면 OrbitControls(시점 회전·줌)·관절 클릭 선택을 끄고 캔버스가 포인터 이벤트를 받지 않는다(카드 스와이프 통과).
   */
  interactive?: boolean;
  /** 관절 조인트 마커(파란 구) 표시 — 기본 true. 모달 전시에서는 false 로 깔끔한 마네킹만 보여 준다 */
  showMarkers?: boolean;
  className?: string;
  ref?: Ref<StrengthMotionViewerHandle>;
};

const VIEWS: Record<MotionCameraPresetId, { position: [number, number, number]; target: [number, number, number] }> = {
  front: { position: [0, 1.08, 3.1], target: [0, 0.8, 0] },
  left: { position: [3.1, 1.0, 0.02], target: [0, 0.8, 0] },
  right: { position: [-3.1, 1.0, 0.02], target: [0, 0.8, 0] },
  back: { position: [0, 1.08, -3.1], target: [0, 0.8, 0] },
  "three-quarter": { position: [2.3, 1.42, 2.45], target: [0, 0.68, -0.04] },
};

const COLORS = {
  skin: 0xd8a273,
  tee: 0x1e3a8a,
  teeDark: 0x172554,
  shorts: 0x0f172a,
  shoe: 0xf8fafc,
  sole: 0xcbd5e1,
  accent: 0x2563eb,
  accentSoft: 0x93c5fd,
  hair: 0x1e293b,
  marker: 0x2563eb,
  steel: 0x94a3b8,
  steelDark: 0x475569,
  pad: 0x0f172a,
  matInner: 0xeff6ff,
  matBorder: 0x93c5fd,
  boxBody: 0xdbeafe,
  boxTop: 0xbfdbfe,
  plate: 0x1d4ed8,
  kettle: 0x111827,
} as const;

const JOINT_HIT_RADIUS: Record<JointId, number> = {
  pelvis: 0.11,
  spine: 0.145,
  chest: 0.16,
  neck: 0.075,
  head: 0.12,
  leftShoulder: 0.085,
  leftElbow: 0.075,
  leftWrist: 0.085,
  rightShoulder: 0.085,
  rightElbow: 0.075,
  rightWrist: 0.085,
  leftHip: 0.095,
  leftKnee: 0.085,
  leftAnkle: 0.085,
  rightHip: 0.095,
  rightKnee: 0.085,
  rightAnkle: 0.085,
};

const JOINT_MARKER_RADIUS: Record<JointId, number> = {
  pelvis: 0.032,
  spine: 0.03,
  chest: 0.03,
  neck: 0.03,
  head: 0.03,
  leftShoulder: 0.075,
  leftElbow: 0.052,
  leftWrist: 0.043,
  rightShoulder: 0.075,
  rightElbow: 0.052,
  rightWrist: 0.043,
  leftHip: 0.089,
  leftKnee: 0.065,
  leftAnkle: 0.047,
  rightHip: 0.089,
  rightKnee: 0.065,
  rightAnkle: 0.047,
};

function std(color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.04, ...extra });
}

function mesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position?: [number, number, number],
  rotation?: [number, number, number],
  scale?: [number, number, number],
): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  if (position) m.position.set(position[0], position[1], position[2]);
  if (rotation) m.rotation.set(rotation[0], rotation[1], rotation[2]);
  if (scale) m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function box(w: number, h: number, d: number, material: THREE.Material): THREE.Mesh {
  return mesh(new THREE.BoxGeometry(w, h, d), material);
}

function capsule(radius: number, length: number, material: THREE.Material): THREE.Mesh {
  return mesh(new THREE.CapsuleGeometry(radius, length, 6, 14), material);
}

function addAt(parent: THREE.Object3D, obj: THREE.Object3D, position: [number, number, number], rotation?: [number, number, number]): THREE.Object3D {
  obj.position.set(position[0], position[1], position[2]);
  if (rotation) obj.rotation.set(rotation[0], rotation[1], rotation[2]);
  parent.add(obj);
  return obj;
}

/* ------------------------------------------------------------------ */
/*  아바타 (17관절 계층)                                                 */
/* ------------------------------------------------------------------ */

type AvatarRig = {
  jointGroups: Record<JointId, THREE.Group>;
  markers: Record<JointId, { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial }>;
  hitTargets: THREE.Mesh[];
  halo: THREE.Mesh;
};

function buildAvatar(): AvatarRig {
  const jointGroups = {} as Record<JointId, THREE.Group>;
  const markers = {} as Record<JointId, { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial }>;
  const hitTargets: THREE.Mesh[] = [];
  const root = new THREE.Group();

  for (const j of MOTION_JOINTS) {
    const g = new THREE.Group();
    g.name = `joint:${j.id}`;
    g.position.set(j.offset[0], j.offset[1], j.offset[2]);
    if (j.parent) jointGroups[j.parent].add(g);
    else root.add(g);
    jointGroups[j.id] = g;
  }

  const skin = std(COLORS.skin, { roughness: 0.7 });
  const tee = std(COLORS.tee, { roughness: 0.78 });
  const shorts = std(COLORS.shorts, { roughness: 0.8 });
  const shoe = std(COLORS.shoe, { roughness: 0.5 });
  const sole = std(COLORS.sole, { roughness: 0.85 });
  const accent = std(COLORS.accent, { roughness: 0.45 });
  const hair = std(COLORS.hair, { roughness: 0.88 });

  // ── 골반 · 몸통 ──
  jointGroups.pelvis.add(
    mesh(new THREE.SphereGeometry(0.135, 24, 16), shorts, [0, -0.015, 0], undefined, [1.06, 0.86, 0.84]),
  );
  jointGroups.spine.add(mesh(new THREE.CylinderGeometry(0.152, 0.138, 0.2, 24), tee, [0, 0.085, 0], undefined, [1, 1, 0.72]));
  jointGroups.chest.add(mesh(new THREE.CylinderGeometry(0.178, 0.152, 0.25, 24), tee, [0, 0.065, 0], undefined, [1, 1, 0.7]));
  // 가슴 상단 어깨선(옷 깃) — 네이비 톤 차이로 기능성 티 느낌
  jointGroups.chest.add(mesh(new THREE.CylinderGeometry(0.182, 0.178, 0.035, 24), std(COLORS.teeDark, { roughness: 0.78 }), [0, 0.165, 0], undefined, [1, 1, 0.7]));
  jointGroups.neck.add(mesh(new THREE.CylinderGeometry(0.047, 0.054, 0.115, 16), skin, [0, 0.045, 0]));

  // ── 머리 ──
  jointGroups.head.add(mesh(new THREE.SphereGeometry(0.105, 28, 20), skin, [0, 0.1, 0], undefined, [0.92, 1.08, 0.96]));
  jointGroups.head.add(
    mesh(new THREE.SphereGeometry(0.11, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, [0, 0.112, -0.004], undefined, [0.93, 1.06, 0.97]),
  );
  jointGroups.head.add(mesh(new THREE.TorusGeometry(0.099, 0.012, 8, 26), accent, [0, 0.142, 0], [Math.PI / 2, 0, 0], [0.95, 1, 1.02]));

  // ── 팔 (양쪽) ──
  for (const side of ["left", "right"] as const) {
    const sign = side === "left" ? 1 : -1;
    const shoulder = jointGroups[`${side}Shoulder`];
    const elbow = jointGroups[`${side}Elbow`];
    const wrist = jointGroups[`${side}Wrist`];
    // 민소매 기능성 티의 어깨 소매
    shoulder.add(mesh(new THREE.SphereGeometry(0.068, 20, 14), tee, [sign * 0.005, 0, 0], undefined, [1.05, 1, 1]));
    addAt(shoulder, capsule(0.053, 0.09, tee), [0, -0.085, 0]);
    addAt(shoulder, capsule(0.043, 0.105, skin), [0, -0.19, 0]);
    elbow.add(mesh(new THREE.SphereGeometry(0.045, 18, 12), skin));
    addAt(elbow, capsule(0.038, 0.12, skin), [0, -0.135, 0]);
    wrist.add(mesh(new THREE.SphereGeometry(0.036, 16, 10), skin));
    wrist.add(mesh(new THREE.SphereGeometry(0.049, 18, 12), skin, [0, -0.062, 0.008], undefined, [0.82, 1.15, 0.72]));
  }

  // ── 다리 (양쪽) ──
  for (const side of ["left", "right"] as const) {
    const hip = jointGroups[`${side}Hip`];
    const knee = jointGroups[`${side}Knee`];
    const ankle = jointGroups[`${side}Ankle`];
    hip.add(mesh(new THREE.CylinderGeometry(0.083, 0.074, 0.2, 18), shorts, [0, -0.085, 0]));
    addAt(hip, capsule(0.06, 0.078, skin), [0, -0.292, 0]);
    knee.add(mesh(new THREE.SphereGeometry(0.058, 18, 12), skin));
    addAt(knee, capsule(0.048, 0.145, skin), [0, -0.205, 0]);
    ankle.add(mesh(new THREE.SphereGeometry(0.04, 14, 10), skin));
    // 화이트 러닝화 — 토 캡 + 블루 힐 액센트 + 밑창
    addAt(ankle, box(0.105, 0.062, 0.225, shoe), [0, -0.036, 0.05]);
    ankle.add(mesh(new THREE.SphereGeometry(0.052, 16, 12), shoe, [0, -0.045, 0.16], undefined, [1, 0.58, 1]));
    addAt(ankle, box(0.112, 0.018, 0.25, sole), [0, -0.062, 0.052]);
    addAt(ankle, box(0.086, 0.032, 0.02, accent), [0, -0.022, -0.064]);
    addAt(ankle, box(0.108, 0.012, 0.052, accent), [0, -0.004, 0.10]);
  }

  // ── 관절 조인트 마커 + 클릭 히트 구 ──
  // 팔·다리 관절은 매니퀸처럼 깔끔한 블루 구형 조인트, 몸통 관절은 클릭 히트 구 + 선택 시 헤일로로 표시
  for (const j of MOTION_JOINTS) {
    const markerMat = std(COLORS.accent, { roughness: 0.38, metalness: 0.08, emissive: 0x1d4ed8, emissiveIntensity: 0.18 });
    const marker = new THREE.Mesh(new THREE.SphereGeometry(JOINT_MARKER_RADIUS[j.id], 18, 12), markerMat);
    marker.castShadow = true;
    marker.renderOrder = 4;
    jointGroups[j.id].add(marker);
    markers[j.id] = { mesh: marker, material: markerMat };

    const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
    const hit = new THREE.Mesh(new THREE.SphereGeometry(JOINT_HIT_RADIUS[j.id], 10, 8), hitMat);
    hit.userData.jointId = j.id;
    jointGroups[j.id].add(hit);
    hitTargets.push(hit);
  }

  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(1, 22, 16),
    new THREE.MeshBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.26, depthWrite: false, depthTest: false }),
  );
  halo.renderOrder = 10;
  halo.visible = false;

  return { jointGroups, markers, hitTargets, halo };
}

/* ------------------------------------------------------------------ */
/*  소품                                                                */
/* ------------------------------------------------------------------ */

type PropSet = {
  /** 씬(월드)에 붙는 소품 — visible 로 토글 */
  world: Partial<Record<MotionPropId, THREE.Object3D>>;
  /** 아바타 관절에 붙어 같이 움직이는 소품 */
  held: Partial<Record<MotionPropId, THREE.Object3D>>;
};

function buildProps(rig: AvatarRig): PropSet {
  const world: PropSet["world"] = {};
  const held: PropSet["held"] = {};
  const padMat = std(COLORS.pad, { roughness: 0.82 });
  const steel = std(COLORS.steel, { roughness: 0.4, metalness: 0.55 });
  const steelDark = std(COLORS.steelDark, { roughness: 0.45, metalness: 0.5 });
  const plateMat = std(COLORS.plate, { roughness: 0.55 });
  const accent = std(COLORS.accent, { roughness: 0.45 });

  // ── 매트 ──
  {
    const g = new THREE.Group();
    addAt(g, box(2.5, 0.016, 1.6, std(COLORS.matBorder, { roughness: 0.7 })), [0, 0.008, 0]);
    addAt(g, box(2.38, 0.02, 1.48, std(COLORS.matInner, { roughness: 0.8 })), [0, 0.011, 0]);
    world.mat = g;
  }

  // ── 플랫 벤치 (힙 쓰러스트 어깨 지지 — 앞쪽 가장자리 z=-0.11, 패드 윗면 y=0.42) ──
  const buildFlatBench = () => {
    const g = new THREE.Group();
    g.position.set(0, 0, -0.62);
    addAt(g, box(0.36, 0.07, 1.02, padMat), [0, 0.385, 0]);
    addAt(g, box(0.3, 0.008, 0.9, std(COLORS.accent, { roughness: 0.6 })), [0, 0.423, 0]);
    for (const x of [-0.14, 0.14]) {
      for (const z of [-0.42, 0.42]) addAt(g, box(0.05, 0.35, 0.05, steelDark), [x, 0.175, z]);
      addAt(g, box(0.05, 0.04, 0.88, steelDark), [x, 0.06, 0]);
    }
    return g;
  };
  world["flat-bench"] = buildFlatBench();

  // ── 바벨 + 플랫 벤치 (바벨 힙 쓰러스트 — 벤치 + 골반에 얹은 패드 바벨) ──
  {
    world["barbell-bench"] = buildFlatBench();
    // 바벨은 골반 관절에 붙어 함께 회전한다 — 골반 접힌 곳(앞면) 위에 패드가 눌려 앉는다
    const g = new THREE.Group();
    g.position.set(...HIP_THRUST_BARBELL_ANCHOR);
    g.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.95, 12), steel, [0, 0, 0], [0, 0, Math.PI / 2]));
    // 스폰지 패드 — 바벨 중심을 감싸는 블루 패드(양손이 패드 옆 날을 잡는다)
    g.add(mesh(new THREE.CylinderGeometry(HIP_THRUST_BARBELL_PAD_RADIUS, HIP_THRUST_BARBELL_PAD_RADIUS, 0.26, 22), accent, [0, 0, 0], [0, 0, Math.PI / 2]));
    for (const sign of [-1, 1]) {
      g.add(mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.03, 18), padMat, [sign * 0.145, 0, 0], [0, 0, Math.PI / 2]));
      g.add(mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.045, 26), plateMat, [sign * 0.68, 0, 0], [0, 0, Math.PI / 2]));
      g.add(mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.055, 22), steelDark, [sign * 0.74, 0, 0], [0, 0, Math.PI / 2]));
      g.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 12), steel, [sign * 0.8, 0, 0], [0, 0, Math.PI / 2]));
    }
    rig.jointGroups.pelvis.add(g);
    held["barbell-bench"] = g;
  }

  // ── 40cm 스텝박스 (시티드 카프레이즈 착석면 0.40m) ──
  {
    const g = new THREE.Group();
    addAt(g, box(0.5, 0.38, 0.5, std(COLORS.boxBody, { roughness: 0.75 })), [0, 0.19, 0]);
    addAt(g, box(0.52, 0.025, 0.52, std(COLORS.boxTop, { roughness: 0.7 })), [0, 0.392, 0]);
    addAt(g, box(0.52, 0.012, 0.52, std(COLORS.accent, { roughness: 0.6 })), [0, 0.012, 0]);
    world["step-box"] = g;
  }

  // ── 백익스텐션 벤치 (45° 하이퍼익스텐션) ──
  {
    const g = new THREE.Group();
    g.position.set(0.05, 0, -0.35);
    addAt(g, box(0.62, 0.05, 0.95, steelDark), [0, 0.08, 0.05]);
    for (const z of [-0.35, 0.45]) addAt(g, box(0.56, 0.06, 0.06, steelDark), [0, 0.05, z]);
    addAt(g, box(0.05, 0.72, 0.05, steel), [0, 0.44, -0.32]);
    addAt(g, box(0.05, 0.36, 0.05, steel), [0, 0.26, 0.38]);
    // 무릎·허벅지 패드 (앞쪽 수평) + 몸통 받침 패드 (뒤쪽 45° 아래)
    addAt(g, box(0.42, 0.07, 0.36, padMat), [0, 0.68, 0.24]);
    addAt(g, box(0.42, 0.07, 0.5, padMat), [0, 0.56, -0.2], [-Math.PI / 4, 0, 0]);
    // 발목 롤러 2개
    for (const y of [0.24, 0.4]) {
      g.add(mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.34, 18), padMat, [0, y, -0.66], [0, 0, Math.PI / 2]));
    }
    world["back-extension-bench"] = g;
  }

  // ── 바벨 (가슴·어깨 뒤 — 몸통을 따라 움직임) ──
  {
    const g = new THREE.Group();
    g.position.set(0, 0.128, -0.015);
    g.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.95, 12), steel, [0, 0, 0], [0, 0, Math.PI / 2]));
    for (const sign of [-1, 1]) {
      g.add(mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.045, 26), plateMat, [sign * 0.68, 0, 0], [0, 0, Math.PI / 2]));
      g.add(mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.055, 22), steelDark, [sign * 0.74, 0, 0], [0, 0, Math.PI / 2]));
      g.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 12), steel, [sign * 0.8, 0, 0], [0, 0, Math.PI / 2]));
    }
    rig.jointGroups.chest.add(g);
    held.barbell = g;
  }

  // ── 덤벨 (양손 — 손목 관절에 붙어 같이 움직임) ──
  for (const side of ["left", "right"] as const) {
    const g = new THREE.Group();
    g.position.set(0, -0.068, 0.01);
    g.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.2, 12), steel, [0, 0, 0], [0, 0, Math.PI / 2]));
    for (const sign of [-1, 1]) {
      g.add(mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.055, 18), std(COLORS.kettle, { roughness: 0.5 }), [sign * 0.092, 0, 0], [0, 0, Math.PI / 2]));
      g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 12), accent, [sign * 0.092, 0, 0], [0, 0, Math.PI / 2]));
    }
    rig.jointGroups[`${side}Wrist`].add(g);
    if (side === "left") held.dumbbells = g;
    else {
      // 양손을 하나의 토글로 제어 — left/right 그룹을 묶은 부모 그룹을 사용
      const both = new THREE.Group();
      const leftGroup = held.dumbbells;
      if (leftGroup) {
        // leftGroup 은 wrist 에 붙어 있어 위치 이동 없이 visible 만 함께 관리한다
        both.userData.left = leftGroup;
      }
      both.userData.right = g;
      held.dumbbells = both;
    }
  }

  // ── 케틀벨 (오른손) ──
  {
    const g = new THREE.Group();
    g.position.set(0, -0.15, 0.015);
    g.add(mesh(new THREE.SphereGeometry(0.085, 22, 16), std(COLORS.kettle, { roughness: 0.5 }), [0, 0, 0], undefined, [1, 0.95, 1]));
    g.add(mesh(new THREE.TorusGeometry(0.052, 0.016, 10, 22), std(COLORS.kettle, { roughness: 0.5 }), [0, 0.078, 0], [0, Math.PI / 2, 0]));
    rig.jointGroups.rightWrist.add(g);
    held.kettlebell = g;
  }

  return { world, held };
}

function setPropVisible(propsRef: PropSet | null, prop: MotionPropId) {
  if (!propsRef) return;
  for (const id of MOTION_PROP_IDS) {
    const w = propsRef.world[id];
    if (w) w.visible = id === prop;
  }
  // 덤벨은 좌·우 두 그룹을 함께 토글
  const both = propsRef.held.dumbbells;
  if (both) {
    const left = both.userData.left as THREE.Object3D | undefined;
    const right = both.userData.right as THREE.Object3D | undefined;
    if (left) left.visible = prop === "dumbbells";
    if (right) right.visible = prop === "dumbbells";
  }
  for (const id of MOTION_PROP_IDS) {
    if (id === "dumbbells") continue;
    const h = propsRef.held[id];
    if (h) h.visible = id === prop;
  }
}

/* ------------------------------------------------------------------ */
/*  전시(읽기 전용) 모드 자동 프레이밍                                    */
/* ------------------------------------------------------------------ */

/**
 * 클립의 모든 키프레임을 샘플링한 관절 위치 바운딩 범위에 맞춰 카메라 거리·시선을 잡는다.
 *  · 시선 방향은 기존 카메라 구도(three-quarter 등)를 그대로 쓰고, 몸이 화면(세로·가로 FOV)에 꽉 차게 당긴다.
 *  · 자세 가이드 모달의 작은 390px 스테이지에서도 동작이 또렷하게 보이도록 하는 용도.
 */
function computeDisplayCamera(
  clip: MotionClip,
  view: { position: [number, number, number]; target: [number, number, number] },
  aspect: number,
  fovDeg: number,
): { position: [number, number, number]; target: [number, number, number] } {
  const samples = 16;
  const pts: Array<[number, number, number]> = [];
  for (let i = 0; i < samples; i++) {
    const t = (clip.duration * i) / samples;
    const pos = computeJointWorldPositions(sampleMotionPoseEuler(clip, t));
    for (const id of MOTION_JOINT_IDS) pts.push(pos[id]);
  }
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) {
    for (let a = 0; a < 3; a++) {
      if (p[a] < min[a]) min[a] = p[a];
      if (p[a] > max[a]) max[a] = p[a];
    }
  }
  const center = new THREE.Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  const dir = new THREE.Vector3(view.position[0] - view.target[0], view.position[1] - view.target[1], view.position[2] - view.target[2]).normalize();
  const forward = dir.clone().negate();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  let halfW = 0;
  let halfH = 0;
  let zMin = Infinity;
  let zMax = -Infinity;
  const v = new THREE.Vector3();
  for (const p of pts) {
    v.set(p[0], p[1], p[2]).sub(center);
    halfW = Math.max(halfW, Math.abs(v.dot(right)));
    halfH = Math.max(halfH, Math.abs(v.dot(up)));
    const z = v.dot(forward);
    zMin = Math.min(zMin, z);
    zMax = Math.max(zMax, z);
  }
  const pad = 0.16;
  const vfov = (fovDeg * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * Math.max(aspect, 0.6));
  const dist =
    Math.max((halfH + pad) / Math.tan(vfov / 2), (halfW + pad) / Math.tan(hfov / 2)) + (zMax - zMin) / 2 + 0.15;
  const lookAt = center.clone().addScaledVector(forward, (zMin + zMax) / 2);
  const position = lookAt.clone().addScaledVector(dir, Math.max(1.5, dist));
  return { position: [position.x, position.y, position.z], target: [lookAt.x, lookAt.y, lookAt.z] };
}

/* ------------------------------------------------------------------ */
/*  뷰어 컴포넌트                                                        */
/* ------------------------------------------------------------------ */

export function StrengthMotionViewer({
  clip,
  playing,
  seekTime,
  seekToken,
  selectedJoint,
  onSelectJoint,
  cameraPreset,
  onTimeChange,
  interactive = true,
  showMarkers = true,
  className,
  ref,
}: StrengthMotionViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const timeRef = useRef(seekTime);
  const applyPoseRef = useRef<((time: number) => void) | null>(null);
  const captureFrameRef = useRef<((time: number) => boolean) | null>(null);

  // 최신 props 를 rAF 루프가 안전하게 읽도록 ref 로 동기화
  const clipRef = useRef(clip);
  const playingRef = useRef(playing);
  const selectedRef = useRef<JointId | null>(selectedJoint);
  const onSelectRef = useRef(onSelectJoint);
  const onTimeChangeRef = useRef(onTimeChange);
  const cameraPresetRef = useRef(cameraPreset);
  const propRef = useRef<MotionPropId>(clip.prop);
  const interactiveRef = useRef(interactive);
  const showMarkersRef = useRef(showMarkers);
  const dirtyRef = useRef(true);

  // 최신 props 를 rAF 루프가 안전하게 읽도록 effect 에서 ref 로 동기화한다 (렌더 중 ref 쓰기 금지)
  useEffect(() => {
    clipRef.current = clip;
    playingRef.current = playing;
    selectedRef.current = selectedJoint;
    onSelectRef.current = onSelectJoint;
    onTimeChangeRef.current = onTimeChange;
    propRef.current = clip.prop;
    interactiveRef.current = interactive;
    showMarkersRef.current = showMarkers;
  });

  // 카메라 프리셋 전환 트윈
  const tweenRef = useRef<{
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    start: number;
  } | null>(null);
  const cameraObjRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      getCanvas: () => rendererRef.current?.domElement ?? null,
      getTime: () => timeRef.current,
      seek: (t: number) => {
        const dur = Math.max(clipRef.current.duration, 0.01);
        const wrapped = ((t % dur) + dur) % dur;
        timeRef.current = wrapped;
        applyPoseRef.current?.(wrapped);
        onTimeChangeRef.current?.(wrapped);
        dirtyRef.current = true;
      },
      captureFrame: (t: number) => {
        const renderer = rendererRef.current;
        const capture = captureFrameRef.current;
        if (!renderer || !capture) return null;
        try {
          if (!capture(t)) return null;
          return renderer.domElement.toDataURL("image/png");
        } catch {
          return null;
        }
      },
    }),
    [],
  );

  // ── 마운트: three.js 씬 · 아바타 · 소품 · 컨트롤 · 클릭 · rAF ──
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#f1f5f9");
    scene.fog = new THREE.Fog("#f1f5f9", 7.5, 14);

    const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);
    cameraObjRef.current = camera;
    const initialView = VIEWS[cameraPresetRef.current] ?? VIEWS.front;
    camera.position.set(...initialView.position);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    } catch {
      // WebGL 미지원 환경 — 안내 문구만 남긴다
      const msg = document.createElement("div");
      msg.className = "flex h-full w-full items-center justify-center px-4 text-center text-[12px] font-bold text-slate-500";
      msg.textContent = "이 브라우저에서는 3D(WebGL)를 표시할 수 없어요.";
      container.appendChild(msg);
      return () => {
        msg.remove();
      };
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.cursor = interactiveRef.current ? "grab" : "default";
    // 읽기 전용 전시 모드 — 캔버스가 포인터를 받지 않아 모달 스와이프·스크롤이 그대로 통과한다
    if (!interactiveRef.current) renderer.domElement.style.pointerEvents = "none";
    renderer.domElement.setAttribute("aria-label", "3D 모션 뷰어 — 드래그로 회전, 스크롤로 확대, 관절을 눌러 선택");
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // ── 조명 ──    scene.add(new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.35));
    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(2.6, 4.2, 3.4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 12;
    key.shadow.camera.left = -2.8;
    key.shadow.camera.right = 2.8;
    key.shadow.camera.top = 3.2;
    key.shadow.camera.bottom = -1.2;
    key.shadow.bias = -0.0006;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdbeafe, 0.75);
    fill.position.set(-3, 2.2, -2.4);
    scene.add(fill);

    // ── 바닥 + 블루 그리드 매트 ──
    const floor = mesh(new THREE.PlaneGeometry(10, 10), std(0xf8fbff, { roughness: 0.95 }), [0, -0.004, 0], [-Math.PI / 2, 0, 0]);
    floor.castShadow = false;
    floor.receiveShadow = true;
    scene.add(floor);
    const grid = new THREE.GridHelper(4.4, 22, 0x60a5fa, 0xbfdbfe);
    grid.position.y = 0.001;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.55;
    (grid.material as THREE.Material).depthWrite = false;
    scene.add(grid);
    const shadowCatcher = mesh(new THREE.PlaneGeometry(10, 10), new THREE.ShadowMaterial({ opacity: 0.16 }), [0, 0.002, 0], [-Math.PI / 2, 0, 0]);
    shadowCatcher.castShadow = false;
    shadowCatcher.receiveShadow = true;
    scene.add(shadowCatcher);

    // ── 아바타 · 소품 ──
    const rig = buildAvatar();
    // buildAvatar 의 최상위 root 그룹( pelvis 의 부모)을 씬에 붙인다
    const avatarRoot = rig.jointGroups.pelvis.parent ?? rig.jointGroups.pelvis;
    scene.add(avatarRoot);
    const props = buildProps(rig);
    for (const id of MOTION_PROP_IDS) {
      const w = props.world[id];
      if (w) {
        w.visible = false;
        scene.add(w);
      }
    }
    setPropVisible(props, propRef.current);

    // ── OrbitControls ──
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enabled = interactiveRef.current;
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.rotateSpeed = 0.85;
    controls.zoomSpeed = 0.9;
    controls.panSpeed = 0.7;
    controls.minDistance = 1.5;
    controls.maxDistance = 7.5;
    controls.maxPolarAngle = Math.PI * 0.52;
    controls.target.set(...initialView.target);
    controls.update();
    controlsRef.current = controls;

    // ── 자세 적용 ──
    const applyPose = (time: number) => {
      const sampled = sampleMotionPose(clipRef.current, time);
      for (const j of MOTION_JOINTS) {
        const q = sampled.joints[j.id];
        rig.jointGroups[j.id].quaternion.set(q[0], q[1], q[2], q[3]);
      }
      rig.jointGroups.pelvis.position.set(0, MOTION_PELVIS_REST_Y + sampled.pelvisOffset.height, sampled.pelvisOffset.foreAft);
    };
    applyPoseRef.current = applyPose;
    // 실사 재현 3컷 캡처 — 시각 t 의 자세를 지금 카메라 그대로 즉시 렌더한다(preserveDrawingBuffer 라 바로 읽힌다)
    captureFrameRef.current = (t: number) => {
      const dur = Math.max(clipRef.current.duration, 0.01);
      const wrapped = ((t % dur) + dur) % dur;
      timeRef.current = wrapped;
      applyPose(wrapped);
      renderer.render(scene, camera);
      return true;
    };
    applyPose(timeRef.current);

    // 관절 마커 표시 여부(전시 모드에서는 숨김)
    let lastShowMarkers: boolean | null = null;
    const syncMarkers = () => {
      const on = showMarkersRef.current;
      if (on === lastShowMarkers) return;
      lastShowMarkers = on;
      for (const j of MOTION_JOINTS) rig.markers[j.id].mesh.visible = on;
      dirtyRef.current = true;
    };
    syncMarkers();

    // ── 선택 관절 하이라이트 ──
    let lastSelected: JointId | null = null;
    const syncSelection = () => {
      const sel = selectedRef.current;
      if (sel === lastSelected) return;
      lastSelected = sel;
      for (const j of MOTION_JOINTS) {
        const m = rig.markers[j.id];
        const on = j.id === sel;
        m.material.color.setHex(on ? 0x60a5fa : COLORS.accent);
        m.material.emissiveIntensity = on ? 0.9 : 0.18;
        m.mesh.scale.setScalar(on ? 1.32 : 1);
      }
      if (sel) {
        const target = rig.jointGroups[sel];
        const r = JOINT_HIT_RADIUS[sel] * 0.72;
        target.add(rig.halo);
        rig.halo.position.set(0, 0, 0);
        rig.halo.scale.setScalar(r);
        rig.halo.visible = true;
      } else {
        rig.halo.visible = false;
      }
    };

    // ── 관절 클릭 선택 (Raycaster) ──
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let downId: number | null = null;
    const onPointerDown = (e: PointerEvent) => {
      if (!interactiveRef.current) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      downX = e.clientX;
      downY = e.clientY;
      downId = e.pointerId;
      renderer.domElement.style.cursor = "grabbing";
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!interactiveRef.current) return;
      renderer.domElement.style.cursor = "grab";
      if (downId === null || e.pointerId !== downId) return;
      downId = null;
      const dx = e.clientX - downX;
      const dy = e.clientY - downY;
      if (Math.hypot(dx, dy) > 7) return; // 드래그(회전)는 선택으로 보지 않는다
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      scene.updateMatrixWorld(true);
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(rig.hitTargets, false);
      if (hits.length > 0) {
        const id = hits[0].object.userData.jointId as JointId | undefined;
        if (id) onSelectRef.current?.(id);
      }
    };
    const onPointerCancel = () => {
      downId = null;
      renderer.domElement.style.cursor = "grab";
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerCancel);

    // ── 리사이즈 ──
    const resize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      // 읽기 전용 전시 모드 — 화면 비율에 맞춰 클립 전체가 꽉 차게 자동 프레이밍
      if (!interactiveRef.current) {
        const view = VIEWS[cameraPresetRef.current] ?? VIEWS["three-quarter"];
        const framed = computeDisplayCamera(clipRef.current, view, camera.aspect, camera.fov);
        camera.position.set(framed.position[0], framed.position[1], framed.position[2]);
        controls.target.set(framed.target[0], framed.target[1], framed.target[2]);
        camera.lookAt(controls.target);
      }
      dirtyRef.current = true;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    // ── rAF 루프 ──
    let raf = 0;
    let lastNow = performance.now();
    let lastNotify = 0;
    let lastProp: MotionPropId | null = null;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;

      if (propRef.current !== lastProp) {
        lastProp = propRef.current;
        setPropVisible(props, lastProp);
        dirtyRef.current = true;
      }
      syncMarkers();
      syncSelection();

      // 카메라 프리셋 전환(0.35s ease-out)
      const tw = tweenRef.current;
      if (tw) {
        const u = Math.min(1, (now - tw.start) / 350);
        const e = 1 - (1 - u) * (1 - u);
        camera.position.lerpVectors(tw.fromPos, tw.toPos, e);
        controls.target.lerpVectors(tw.fromTarget, tw.toTarget, e);
        if (u >= 1) tweenRef.current = null;
        dirtyRef.current = true;
      }

      if (playingRef.current) {
        const dur = Math.max(clipRef.current.duration, 0.01);
        timeRef.current = (timeRef.current + dt) % dur;
        applyPose(timeRef.current);
        if (interactiveRef.current) controls.update();
        renderer.render(scene, camera);
        if (now - lastNotify > 55) {
          lastNotify = now;
          onTimeChangeRef.current?.(timeRef.current);
        }
      } else {
        const moved = interactiveRef.current ? controls.update() : false;
        if (dirtyRef.current || moved) {
          applyPose(timeRef.current);
          renderer.render(scene, camera);
          dirtyRef.current = false;
        }
      }
    };
    raf = requestAnimationFrame(tick);

    // 마운트 직후 첫 렌더
    applyPose(timeRef.current);
    if (interactiveRef.current) controls.update();
    renderer.render(scene, camera);
    dirtyRef.current = false;

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerCancel);
      controls.dispose();
      controlsRef.current = null;
      cameraObjRef.current = null;
      applyPoseRef.current = null;
      captureFrameRef.current = null;
      rendererRef.current = null;
      scene.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else if (mat) mat.dispose();
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === container) container.removeChild(renderer.domElement);
    };
  }, []);

  // ── 시킹 (seekToken 변경 시) ──
  useEffect(() => {
    const dur = Math.max(clipRef.current.duration, 0.01);
    const wrapped = ((seekTime % dur) + dur) % dur;
    timeRef.current = wrapped;
    applyPoseRef.current?.(wrapped);
    onTimeChangeRef.current?.(wrapped);
    dirtyRef.current = true;
  }, [seekToken]);

  // ── 카메라 프리셋 ──
  useEffect(() => {
    const camera = cameraObjRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    // 전시 모드에서는 자동 프레이밍된 카메라를 그대로 둔다
    if (!interactiveRef.current) return;
    const view = VIEWS[cameraPreset] ?? VIEWS.front;
    tweenRef.current = {
      fromPos: camera.position.clone(),
      toPos: new THREE.Vector3(...view.position),
      fromTarget: controls.target.clone(),
      toTarget: new THREE.Vector3(...view.target),
      start: performance.now(),
    };
    dirtyRef.current = true;
  }, [cameraPreset]);

  // ── 편집·선택·소품 변경 시 다시 그리기 ──
  useEffect(() => {
    dirtyRef.current = true;
  }, [clip, selectedJoint, playing, interactive, showMarkers]);

  return <div ref={containerRef} data-testid="motion-viewer-canvas-wrap" className={className ?? "h-full w-full"} />;
}
