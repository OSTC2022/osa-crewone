/**
 * 크루원 「3D 모션 스튜디오」 — 리깅 · 모션 데이터 타입 (외부 CDN 의존 0 · 자체 절차적 아바타)
 *
 *  · 17개 제어 관절 계층(pelvis → spine → chest → neck → head · 좌/우 팔 3관절 · 좌/우 다리 3관절)
 *  · 이 파일은 순수 타입·상수 모듈이다 (three.js 무관 — 서버·클라이언트·단위 테스트 공용).
 *  · 추후 CC0/Mixamo GLB 모델로 교체할 때도 이 인터페이스(관절 id · 로컬 회전각 · 골반 오프셋)를 그대로 쓰면
 *    저장된 모션 JSON·프리셋·엔진이 한 글자도 바뀌지 않는다.
 *
 *  좌표계 (three.js 기본): +Y 위 · +X 화면 오른쪽(= 아바타 왼쪽) · +Z 앞(정면 카메라 쪽).
 *  · 아바타는 +Z 를 바라본다. 왼쪽 팔·다리는 +X, 오른쪽은 -X.
 *  · 회전각 단위는 도(degree), 오일러 순서 XYZ (three.js Euler 기본).
 */

export const MOTION_JOINT_IDS = [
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
] as const;

export type JointId = (typeof MOTION_JOINT_IDS)[number];

export type JointGroup = "core" | "arm" | "leg";
export type JointSide = "center" | "left" | "right";

export type JointMeta = {
  id: JointId;
  /** UI 표시 이름 */
  label: string;
  group: JointGroup;
  side: JointSide;
  /** 부모 관절 (root pelvis = null) */
  parent: JointId | null;
  /** 부모 관절 기준 로컬 위치(미터) — 아바타가 똑바로 선 기본 자세 */
  offset: [number, number, number];
};

/** 아바타가 선 자세일 때 골반 중심의 월드 높이(미터) */
export const MOTION_PELVIS_REST_Y = 0.95;

/**
 * 17개 관절 리깅 트리 — 부모가 항상 자식보다 앞에 오는 순서(위상 정렬).
 *  · offset 은 부모 피벗에서 이 관절 피벗까지의 로컬 이동량(미터).
 */
export const MOTION_JOINTS: JointMeta[] = [
  { id: "pelvis", label: "골반", group: "core", side: "center", parent: null, offset: [0, 0, 0] },
  { id: "spine", label: "허리(척추)", group: "core", side: "center", parent: "pelvis", offset: [0, 0.12, 0] },
  { id: "chest", label: "가슴(흉추)", group: "core", side: "center", parent: "spine", offset: [0, 0.18, 0] },
  { id: "neck", label: "목", group: "core", side: "center", parent: "chest", offset: [0, 0.16, 0] },
  { id: "head", label: "머리", group: "core", side: "center", parent: "neck", offset: [0, 0.1, 0] },

  { id: "leftShoulder", label: "왼쪽 어깨", group: "arm", side: "left", parent: "chest", offset: [0.19, 0.11, 0] },
  { id: "leftElbow", label: "왼쪽 팔꿈치", group: "arm", side: "left", parent: "leftShoulder", offset: [0, -0.28, 0] },
  { id: "leftWrist", label: "왼쪽 손목", group: "arm", side: "left", parent: "leftElbow", offset: [0, -0.26, 0] },
  { id: "rightShoulder", label: "오른쪽 어깨", group: "arm", side: "right", parent: "chest", offset: [-0.19, 0.11, 0] },
  { id: "rightElbow", label: "오른쪽 팔꿈치", group: "arm", side: "right", parent: "rightShoulder", offset: [0, -0.28, 0] },
  { id: "rightWrist", label: "오른쪽 손목", group: "arm", side: "right", parent: "rightElbow", offset: [0, -0.26, 0] },

  { id: "leftHip", label: "왼쪽 고관절", group: "leg", side: "left", parent: "pelvis", offset: [0.095, -0.08, 0] },
  { id: "leftKnee", label: "왼쪽 무릎", group: "leg", side: "left", parent: "leftHip", offset: [0, -0.4, 0] },
  { id: "leftAnkle", label: "왼쪽 발목", group: "leg", side: "left", parent: "leftKnee", offset: [0, -0.4, 0] },
  { id: "rightHip", label: "오른쪽 고관절", group: "leg", side: "right", parent: "pelvis", offset: [-0.095, -0.08, 0] },
  { id: "rightKnee", label: "오른쪽 무릎", group: "leg", side: "right", parent: "rightHip", offset: [0, -0.4, 0] },
  { id: "rightAnkle", label: "오른쪽 발목", group: "leg", side: "right", parent: "rightKnee", offset: [0, -0.4, 0] },
];

export const MOTION_JOINT_MAP: Record<JointId, JointMeta> = Object.fromEntries(
  MOTION_JOINTS.map((j) => [j.id, j]),
) as Record<JointId, JointMeta>;

/** 좌우 대칭 쌍 — 미러링(좌→우 / 우→좌 복사)에 쓴다 */
export const MIRROR_PAIRS: Array<{ left: JointId; right: JointId }> = [
  { left: "leftShoulder", right: "rightShoulder" },
  { left: "leftElbow", right: "rightElbow" },
  { left: "leftWrist", right: "rightWrist" },
  { left: "leftHip", right: "rightHip" },
  { left: "leftKnee", right: "rightKnee" },
  { left: "leftAnkle", right: "rightAnkle" },
];

/** [X, Y, Z] 오일러 회전각(도) */
export type JointEuler = [number, number, number];

/** 관절별 회전 + 골반 오프셋(높낮이·전후) */
export type MotionPose = {
  joints: Record<JointId, JointEuler>;
  /** meters — height: + 위 / - 아래 (기본 0), foreAft: + 앞(+Z) / - 뒤(-Z) (기본 0) */
  pelvisOffset: { height: number; foreAft: number };
};

export type MotionInterpolation = "smooth" | "linear";

export type MotionKeyframe = {
  id: string;
  /** 0 이상 duration 미만(초) */
  time: number;
  pose: MotionPose;
  /** "정점" · "복귀" 같은 짧은 이름(선택) */
  label?: string;
};

/** 소품 토글 — 없음 / 매트 / 플랫 벤치 / 40cm 스텝박스 / 백익스텐션 벤치 / 바벨 / 바벨+플랫 벤치 / 덤벨(양손) / 케틀벨 */
export const MOTION_PROP_IDS = [
  "none",
  "mat",
  "flat-bench",
  "step-box",
  "back-extension-bench",
  "barbell",
  "barbell-bench",
  "dumbbells",
  "kettlebell",
] as const;
export type MotionPropId = (typeof MOTION_PROP_IDS)[number];

export const MOTION_PROP_LABELS: Record<MotionPropId, string> = {
  none: "없음",
  mat: "매트",
  "flat-bench": "플랫 벤치",
  "step-box": "40cm 스텝박스",
  "back-extension-bench": "백익스텐션 벤치",
  barbell: "바벨",
  "barbell-bench": "바벨 + 플랫 벤치",
  dumbbells: "덤벨 (양손)",
  kettlebell: "케틀벨",
};

/**
 * 「바벨 + 플랫 벤치」 소품 — 골반에 얹은 패드 바벨의 아바타 부착 위치.
 *  · pelvic(골반) 관절 로컬 좌표(미터): standing 자세에서 골반 중심보다 앞(+Z) 0.155m · 살짝 아래(−Y) 0.02m.
 *  · 골반과 함께 회전하므로 힙 쓰러스트 정점·내림 모두에서 골반 접힌 곳(앞면) 위에 놓인다.
 */
export const HIP_THRUST_BARBELL_ANCHOR: [number, number, number] = [0, -0.02, 0.155];
/** 패드 바벨의 스폰지 패드 반지름(m) — 아바타 골반 표면에 살짝 눌려 앉는다 */
export const HIP_THRUST_BARBELL_PAD_RADIUS = 0.055;

export const MOTION_CAMERA_PRESET_IDS = ["front", "left", "right", "back", "three-quarter"] as const;
export type MotionCameraPresetId = (typeof MOTION_CAMERA_PRESET_IDS)[number];

export const MOTION_CAMERA_PRESET_LABELS: Record<MotionCameraPresetId, string> = {
  front: "정면",
  left: "좌측면",
  right: "우측면",
  back: "후면",
  "three-quarter": "3/4 사선",
};

/** 저장·내보내기 단위 모션 클립 (운동 1종 = 모션 1개) */
export type MotionClip = {
  version: 1;
  /** 라이브러리 운동 id (예: "bird-dog") — 커스텀 이름이면 "" 가능 */
  exerciseId: string;
  name: string;
  /** 루프 길이(초) — 2 ~ 10, 기본 5 */
  duration: number;
  interpolation: MotionInterpolation;
  prop: MotionPropId;
  keyframes: MotionKeyframe[];
  /** ISO 문자열 */
  updatedAt: string;
};

/** 샘플링 결과 — 관절별 쿼터니언 [x, y, z, w] */
export type MotionQuat = [number, number, number, number];
export type SampledMotionPose = {
  joints: Record<JointId, MotionQuat>;
  pelvisOffset: { height: number; foreAft: number };
};

/** 슬라이더·검증 한계값 */
export const MOTION_LIMITS = {
  durationMin: 2,
  durationMax: 10,
  pelvisHeightMin: -0.85,
  // +0.55m: 40cm 스텝박스 위에 올라서거나(발끝으로 선 자세 포함) 박스 모서리 카프레이즈처럼
  // 골반이 바닥 기준 1.5m 안팎까지 올라가는 자세를 저장·검증에서 자르지 않도록 한다.
  pelvisHeightMax: 0.55,
  pelvisForeAftMin: -0.5,
  pelvisForeAftMax: 0.5,
  rotationMin: -360,
  rotationMax: 360,
} as const;

export const MOTION_DEFAULT_DURATION = 5;

/** 모든 관절 0° · 골반 오프셋 0 인 기본 자세 */
export function createDefaultMotionPose(): MotionPose {
  const joints = {} as Record<JointId, JointEuler>;
  for (const id of MOTION_JOINT_IDS) joints[id] = [0, 0, 0];
  return { joints, pelvisOffset: { height: 0, foreAft: 0 } };
}

export function cloneMotionPose(pose: MotionPose): MotionPose {
  const joints = {} as Record<JointId, JointEuler>;
  for (const id of MOTION_JOINT_IDS) {
    const j = pose.joints[id] ?? [0, 0, 0];
    joints[id] = [j[0], j[1], j[2]];
  }
  return {
    joints,
    pelvisOffset: { height: pose.pelvisOffset?.height ?? 0, foreAft: pose.pelvisOffset?.foreAft ?? 0 },
  };
}
