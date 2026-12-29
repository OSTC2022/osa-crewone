/**
 * 크루원 「3D 모션 스튜디오」 — 기본 프리셋 4종 (정확한 생체역학 키프레임)
 *
 *  1) bird-dog              네발기기 — 반대팔·반대다리 교차 신전(오른팔+왼다리 → 복귀 → 왼팔+오른다리)
 *  2) seated-calf-raise     스텝박스 앉아 무릎 90° — 뒤꿈치만 확실히 올라갔다 내려오기
 *  3) single-leg-calf-raise 한 발 서기 — 서 있는 발 뒤꿈치가 확실히 들림
 *  4) single-leg-hip-thrust 견갑골 벤치 지지 — 정점에서 어깨–골반–무릎 일직선, 반대 다리 들기
 *
 *  · 좌표·관절 정의는 lib/strength-motion-types.ts, 검증은 scripts/strength-motion-engine.test.mjs.
 *  · 각도는 도(°), 오일러 XYZ. 무대 소품(prop)도 프리셋에 포함.
 *  · 순수 모듈 — 클라이언트·단위 테스트 공용. (three.js 무관)
 */
import {
  cloneMotionPose,
  createDefaultMotionPose,
  type JointEuler,
  type JointId,
  type MotionClip,
  type MotionKeyframe,
  type MotionPose,
} from "@/lib/strength-motion-types";

type PosePatch = Partial<Record<JointId, JointEuler>>;

function pose(patch: PosePatch, height: number, foreAft = 0): MotionPose {
  const base = createDefaultMotionPose();
  for (const [id, euler] of Object.entries(patch) as Array<[JointId, JointEuler]>) {
    base.joints[id] = [euler[0], euler[1], euler[2]];
  }
  base.pelvisOffset = { height, foreAft };
  return base;
}

function kf(id: string, time: number, label: string, p: MotionPose): MotionKeyframe {
  return { id, time, pose: cloneMotionPose(p), label };
}

/* ------------------------------------------------------------------ */
/*  1) 버드독 — 네발기기 반대팔·반대다리 교차 신전                       */
/* ------------------------------------------------------------------ */

// 네발기기: 손목·무릎이 바닥에 닿도록 골반 높이 -0.466m, 몸통은 수평(~80°)에 가슴을 살짝 들어 어깨가 손목 위
const BIRD_DOG_QUADRUPED: PosePatch = {
  pelvis: [80, 0, 0],
  spine: [-15, 0, 0],
  chest: [-15, 0, 0],
  neck: [-40, 0, 0],
  head: [-5, 0, 0],
  leftShoulder: [-50, 0, 0],
  leftElbow: [0, 0, 0],
  leftWrist: [0, 0, 0],
  rightShoulder: [-50, 0, 0],
  rightElbow: [0, 0, 0],
  rightWrist: [0, 0, 0],
  leftHip: [-80, 0, 0],
  leftKnee: [90, 0, 0],
  leftAnkle: [85, 0, 0],
  rightHip: [-80, 0, 0],
  rightKnee: [90, 0, 0],
  rightAnkle: [85, 0, 0],
};

const BIRD_DOG_HEIGHT = -0.466;

// 오른팔 신전(어깨 로컬 -145° → 팔이 앞으로 수평 살짝 위) + 왼다리 신전(고관절 +10° → 엉덩이 높이로 곧게 뒤로)
const BIRD_DOG_EXTEND_RIGHT_ARM_LEFT_LEG: PosePatch = {
  ...BIRD_DOG_QUADRUPED,
  rightShoulder: [-145, 0, 0],
  rightElbow: [0, 0, 0],
  rightWrist: [0, 0, 0],
  leftHip: [10, 0, 0],
  leftKnee: [0, 0, 0],
  leftAnkle: [80, 0, 0],
};

// 왼팔 신전 + 오른다리 신전 (정확한 좌우 거울상)
const BIRD_DOG_EXTEND_LEFT_ARM_RIGHT_LEG: PosePatch = {
  ...BIRD_DOG_QUADRUPED,
  leftShoulder: [-145, 0, 0],
  leftElbow: [0, 0, 0],
  leftWrist: [0, 0, 0],
  rightHip: [10, 0, 0],
  rightKnee: [0, 0, 0],
  rightAnkle: [80, 0, 0],
};

const BIRD_DOG_PRESET: MotionClip = {
  version: 1,
  exerciseId: "bird-dog",
  name: "버드독 (네발기기 반대팔·반대다리)",
  duration: 6,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-29T00:00:00.000Z",
  keyframes: [
    kf("bird-dog-0", 0, "네발기기", pose(BIRD_DOG_QUADRUPED, BIRD_DOG_HEIGHT)),
    kf("bird-dog-1", 1.5, "오른팔+왼다리 신전", pose(BIRD_DOG_EXTEND_RIGHT_ARM_LEFT_LEG, BIRD_DOG_HEIGHT)),
    kf("bird-dog-2", 3, "복귀", pose(BIRD_DOG_QUADRUPED, BIRD_DOG_HEIGHT)),
    kf("bird-dog-3", 4.5, "왼팔+오른다리 신전", pose(BIRD_DOG_EXTEND_LEFT_ARM_RIGHT_LEG, BIRD_DOG_HEIGHT)),
  ],
};

/* ------------------------------------------------------------------ */
/*  2) 시티드 카프레이즈 — 앉아서 무릎 90°, 뒤꿈치만 올리기               */
/* ------------------------------------------------------------------ */

// 40cm 스텝박스에 앉아 허벅지 수평(고관절 -90°), 무릎 90°(정강이 수직), 손은 무릎 쪽으로 살짝 내림
const SEATED_CALF_BASE: PosePatch = {
  pelvis: [-5, 0, 0],
  spine: [5, 0, 0],
  chest: [5, 0, 0],
  neck: [-5, 0, 0],
  head: [0, 0, 0],
  leftShoulder: [-25, 0, 0],
  leftElbow: [-60, 0, 0],
  leftWrist: [0, 0, 0],
  rightShoulder: [-25, 0, 0],
  rightElbow: [-60, 0, 0],
  rightWrist: [0, 0, 0],
  leftHip: [-90, 0, 0],
  leftKnee: [90, 0, 0],
  leftAnkle: [0, 0, 0],
  rightHip: [-90, 0, 0],
  rightKnee: [90, 0, 0],
  rightAnkle: [0, 0, 0],
};

// 뒤꿈치가 내려가 발바닥이 바닥에 붙은 자세 (골반 높이 -0.44m → 박스 40cm)
const SEATED_CALF_DOWN = pose(SEATED_CALF_BASE, -0.44);
// 뒤꿈치를 최대로 든 자세 — 발목 배측굴곡 +30°, 발가락이 바닥에 남도록 골반을 7cm 올림
const SEATED_CALF_UP = pose(
  {
    ...SEATED_CALF_BASE,
    leftAnkle: [30, 0, 0],
    rightAnkle: [30, 0, 0],
  },
  -0.37,
);

const SEATED_CALF_RAISE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "seated-calf-raise",
  name: "시티드 카프레이즈 (뒤꿈치 들기)",
  duration: 4,
  interpolation: "smooth",
  prop: "step-box",
  updatedAt: "2026-12-29T00:00:00.000Z",
  keyframes: [
    kf("seated-calf-raise-0", 0, "뒤꿈치 내림", SEATED_CALF_DOWN),
    kf("seated-calf-raise-1", 1, "뒤꿈치 최대", SEATED_CALF_UP),
    kf("seated-calf-raise-2", 2, "뒤꿈치 내림", SEATED_CALF_DOWN),
    kf("seated-calf-raise-3", 3, "뒤꿈치 최대", SEATED_CALF_UP),
  ],
};

/* ------------------------------------------------------------------ */
/*  3) 싱글 레그 카프레이즈 — 한 발 서기, 딛는 발 뒤꿈치 들기             */
/* ------------------------------------------------------------------ */

// 왼발로 서고 오른다리는 살짝 들어(고관절 +14°, 무릎 50°, 발목 25°) 균형을 잡는다
const SINGLE_LEG_CALF_BASE: PosePatch = {
  pelvis: [0, 0, 0],
  spine: [0, 0, 0],
  chest: [0, 0, 0],
  neck: [0, 0, 0],
  head: [0, 0, 0],
  leftShoulder: [-5, 0, 12],
  leftElbow: [-10, 0, 0],
  leftWrist: [0, 0, 0],
  rightShoulder: [-5, 0, -12],
  rightElbow: [-10, 0, 0],
  rightWrist: [0, 0, 0],
  leftHip: [0, 0, 0],
  leftKnee: [0, 0, 0],
  leftAnkle: [0, 0, 0],
  rightHip: [14, 0, 0],
  rightKnee: [50, 0, 0],
  rightAnkle: [25, 0, 0],
};

const SINGLE_LEG_CALF_DOWN = pose(SINGLE_LEG_CALF_BASE, 0);
// 딛는 왼발 뒤꿈치 최대 — 발목 +32°, 발가락이 바닥에 남도록 골반 +7.4cm
const SINGLE_LEG_CALF_UP = pose(
  {
    ...SINGLE_LEG_CALF_BASE,
    leftAnkle: [32, 0, 0],
  },
  0.074,
);

const SINGLE_LEG_CALF_RAISE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "single-leg-calf-raise",
  name: "싱글 레그 카프레이즈 (한 발 뒤꿈치 들기)",
  duration: 4,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-29T00:00:00.000Z",
  keyframes: [
    kf("single-leg-calf-raise-0", 0, "뒤꿈치 내림", SINGLE_LEG_CALF_DOWN),
    kf("single-leg-calf-raise-1", 1, "뒤꿈치 최대", SINGLE_LEG_CALF_UP),
    kf("single-leg-calf-raise-2", 2, "뒤꿈치 내림", SINGLE_LEG_CALF_DOWN),
    kf("single-leg-calf-raise-3", 3, "뒤꿈치 최대", SINGLE_LEG_CALF_UP),
  ],
};

/* ------------------------------------------------------------------ */
/*  4) 싱글 레그 힙 쓰러스트 — 정점 어깨–골반–무릎 일직선, 반대 다리 들기   */
/* ------------------------------------------------------------------ */

// 정점: 골반 -90°(몸통 수평) · 오른(딛는) 다리 고관절 0°·무릎 90° → 어깨·골반·무릎이 y=0.48m 일직선
// 왼(드는) 다리: 고관절 -40°(허벅지 위로 40°), 무릎 72° 접어 듦 — 발이 바닥에서 50cm 이상 떠 있음
const HIP_THRUST_TOP = pose(
  {
    pelvis: [-90, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [8, 0, 0],
    head: [0, 0, 0],
    leftShoulder: [0, 0, 10],
    leftElbow: [-8, 0, 0],
    leftWrist: [0, 0, 0],
    rightShoulder: [0, 0, -10],
    rightElbow: [-8, 0, 0],
    rightWrist: [0, 0, 0],
    rightHip: [0, 0, 0],
    rightKnee: [90, 0, 0],
    rightAnkle: [0, 0, 0],
    leftHip: [-40, 0, 0],
    leftKnee: [72, 0, 0],
    leftAnkle: [15, 0, 0],
  },
  -0.47,
);

// 바닥: 골반 -65°(몸통이 벤치에서 25° 내려옴), 딛는 오른다리 고관절 -56°·무릎 121° → 발바닥은 바닥 그대로
const HIP_THRUST_BOTTOM = pose(
  {
    pelvis: [-65, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [8, 0, 0],
    head: [0, 0, 0],
    leftShoulder: [0, 0, 10],
    leftElbow: [-8, 0, 0],
    leftWrist: [0, 0, 0],
    rightShoulder: [0, 0, -10],
    rightElbow: [-8, 0, 0],
    rightWrist: [0, 0, 0],
    rightHip: [-56, 0, 0],
    rightKnee: [121, 0, 0],
    rightAnkle: [0, 0, 0],
    leftHip: [-65, 0, 0],
    leftKnee: [72, 0, 0],
    leftAnkle: [15, 0, 0],
  },
  -0.64,
  -0.02,
);

const SINGLE_LEG_HIP_THRUST_PRESET: MotionClip = {
  version: 1,
  exerciseId: "single-leg-hip-thrust",
  name: "싱글 레그 힙 쓰러스트",
  duration: 4,
  interpolation: "smooth",
  prop: "flat-bench",
  updatedAt: "2026-12-29T00:00:00.000Z",
  keyframes: [
    kf("single-leg-hip-thrust-0", 0, "바닥", HIP_THRUST_BOTTOM),
    kf("single-leg-hip-thrust-1", 1.2, "정점 (일직선)", HIP_THRUST_TOP),
    kf("single-leg-hip-thrust-2", 2.2, "정점 유지", HIP_THRUST_TOP),
    kf("single-leg-hip-thrust-3", 3.4, "바닥", HIP_THRUST_BOTTOM),
  ],
};

/** 기본 프리셋 4종 (운동 id 오름차순 아님 — 보관함 노출 순서) */
export const MOTION_PRESETS: MotionClip[] = [
  BIRD_DOG_PRESET,
  SEATED_CALF_RAISE_PRESET,
  SINGLE_LEG_CALF_RAISE_PRESET,
  SINGLE_LEG_HIP_THRUST_PRESET,
];

export const MOTION_PRESET_EXERCISE_IDS: string[] = MOTION_PRESETS.map((p) => p.exerciseId);

/** 운동 id 에 맞는 프리셋을 깊은 복사본으로 반환 (편집해도 원본 불변) */
export function getMotionPreset(exerciseId: string | null | undefined): MotionClip | null {
  if (!exerciseId) return null;
  const found = MOTION_PRESETS.find((p) => p.exerciseId === exerciseId);
  if (!found) return null;
  return JSON.parse(JSON.stringify(found)) as MotionClip;
}

export function hasMotionPreset(exerciseId: string | null | undefined): boolean {
  return Boolean(exerciseId && MOTION_PRESETS.some((p) => p.exerciseId === exerciseId));
}
