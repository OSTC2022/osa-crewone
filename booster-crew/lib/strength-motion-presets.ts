/**
 * 크루원 「3D 모션 스튜디오」 — 기본 프리셋 21종 (정확한 생체역학 키프레임)
 *
 *  기존 5종
 *  1) bird-dog              네발기기 — 반대팔·반대다리 교차 신전(오른팔+왼다리 → 복귀 → 왼팔+오른다리)
 *  2) seated-calf-raise     스텝박스 앉아 무릎 90° — 뒤꿈치만 확실히 올라갔다 내려오기
 *  3) single-leg-calf-raise 한 발 서기 — 서 있는 발 뒤꿈치가 확실히 들림
 *  4) single-leg-hip-thrust 견갑골 벤치 지지 — 정점에서 어깨–골반–무릎 일직선, 반대 다리 들기
 *  5) barbell-hip-thrust    벤치에 견갑골 하단 지지 + 골반 위 패드 바벨 — 양발 바닥, 정점 어깨–골반–무릎 일직선
 *
 *  1차 배치 16종 (나머지 62종 중 하체 핵심)
 *  6) glute-bridge / 7) single-leg-glute-bridge / 8) glute-bridge-march / 9) frog-pump   — 매트 브릿지·힙
 * 10) squat / 11) goblet-squat / 12) barbell-back-squat / 13) kettlebell-sumo-squat / 14) wall-sit / 15) sit-to-stand
 * 16) lunge / 17) reverse-lunge / 18) bulgarian-split-squat / 19) split-squat / 20) dumbbell-reverse-lunge / 21) dumbbell-split-squat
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
import { mirrorJointEuler } from "@/lib/strength-motion-engine";
import type { StrengthMotionOverrides } from "@/lib/strength-motion-overrides";

type PosePatch = Partial<Record<JointId, JointEuler>>;

/** 좌우 대칭 팔 — 왼쪽 오일러를 시상면 거울(mirrorJointEuler)로 오른쪽에 복사 */
function arms(sh: JointEuler, el: JointEuler, wr: JointEuler = [0, 0, 0]): PosePatch {
  return {
    leftShoulder: sh,
    leftElbow: el,
    leftWrist: wr,
    rightShoulder: mirrorJointEuler(sh),
    rightElbow: mirrorJointEuler(el),
    rightWrist: mirrorJointEuler(wr),
  };
}

/** 좌우 대칭 다리 — 왼쪽 오일러를 시상면 거울(mirrorJointEuler)로 오른쪽에 복사 */
function legs(hip: JointEuler, knee: JointEuler, ankle: JointEuler): PosePatch {
  return {
    leftHip: hip,
    leftKnee: knee,
    leftAnkle: ankle,
    rightHip: mirrorJointEuler(hip),
    rightKnee: mirrorJointEuler(knee),
    rightAnkle: mirrorJointEuler(ankle),
  };
}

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

// 양손은 바닥에 짚는다 — 견갑골을 벤치 모서리에 걸치고 앉은 자세에서 양팔을 뒤·아래로 뻗어
// 손바닥(손 중심)이 골반 옆 바닥(y≈0)에 평평하게 붙는다. 어깨 Z(±)는 바깥쪽으로 살짝 벌리고,
// 팔꿈치·손목 X 로 손목 관절을 바닥 높이(y≈0.06m)까지 내려 손(로컬 −Y)이 앞(+Z)을 향해 바닥에 눕는다.
//  · 정점(몸통 수평, 가슴 월드 X = −90°) · 바닥(가슴 월드 X = −65°) 모두 같은 바닥 위치에 손이 고정된다.
const HIP_THRUST_ARM_TOP = {
  leftShoulder: [54.4, 0, 6.8] as JointEuler,
  leftElbow: [-6.2, 0, 0] as JointEuler,
  leftWrist: [-41.4, 0, -4.6] as JointEuler,
  rightShoulder: [54.4, 0, -6.8] as JointEuler,
  rightElbow: [-6.2, 0, 0] as JointEuler,
  rightWrist: [-41.4, 0, 4.6] as JointEuler,
};
const HIP_THRUST_ARM_BOTTOM = {
  leftShoulder: [30.3, 0, 7.1] as JointEuler,
  leftElbow: [-6.3, 0, 0] as JointEuler,
  leftWrist: [-42.3, 0, -4.7] as JointEuler,
  rightShoulder: [30.3, 0, -7.1] as JointEuler,
  rightElbow: [-6.3, 0, 0] as JointEuler,
  rightWrist: [-42.3, 0, 4.7] as JointEuler,
};

// 정점: 골반 -90°(몸통 수평) · 오른(딛는) 다리 고관절 0°·무릎 90° → 어깨·골반·무릎이 y=0.48m 일직선
// 왼(드는) 다리: 고관절 -40°(허벅지 위로 40°), 무릎 72° 접어 듦 — 발이 바닥에서 50cm 이상 떠 있음
const HIP_THRUST_TOP = pose(
  {
    pelvis: [-90, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [8, 0, 0],
    head: [0, 0, 0],
    ...HIP_THRUST_ARM_TOP,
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
    ...HIP_THRUST_ARM_BOTTOM,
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

/* ------------------------------------------------------------------ */
/*  5) 바벨 힙 쓰러스트 — 벤치에 견갑골 하단, 골반 위 패드 바벨 밀기       */
/* ------------------------------------------------------------------ */

// 양손은 골반 위 패드 바벨을 위에서 감싸 잡는다 — 팔꿈치는 몸통 옆(어깨보다 낮게), 전완은 바벨 위로 올라가고
// 손(손목 로컬 −Y)은 바벨 앞쪽으로 30° 내려 눕는다. 정점·내림 모두 손 중심이 바벨 중심 위에 붙는다.
//  · 손목 X 가 91°(정점)~66°(내림)로 접히는 것은 바벨 위에 손을 얹고 감싸는 실제 그립과 같은 모양.
const BARBELL_HIP_THRUST_ARM_TOP = {
  leftShoulder: [6.7, 0, 6.8] as JointEuler,
  leftElbow: [-68, 0, 0] as JointEuler,
  leftWrist: [91.4, 0, 0] as JointEuler,
  rightShoulder: [6.7, 0, -6.8] as JointEuler,
  rightElbow: [-68, 0, 0] as JointEuler,
  rightWrist: [91.4, 0, 0] as JointEuler,
};
const BARBELL_HIP_THRUST_ARM_BOTTOM = {
  leftShoulder: [12.3, 0, 7.6] as JointEuler,
  leftElbow: [-76.8, 0, 0] as JointEuler,
  leftWrist: [66.4, 0, 0] as JointEuler,
  rightShoulder: [12.3, 0, -7.6] as JointEuler,
  rightElbow: [-76.8, 0, 0] as JointEuler,
  rightWrist: [66.4, 0, 0] as JointEuler,
};

// 정점: 골반 −90°(몸통 수평) · 양 고관절 0° · 양 무릎 90° → 어깨·골반·무릎이 y=0.47m 일직선, 정강이 수직
//  · 견갑골 하단(어깨)이 벤치 앞 가장자리(z=-0.11) 안쪽 z=-0.22에 얹히고, 머리는 벤치 패드 위(z=-0.48).
//  · 양발바닥은 바닥 y=0에 평평(뒤꿈치 z=0.61 · 발끝 z=0.83).
const BARBELL_HIP_THRUST_TOP = pose(
  {
    pelvis: [-90, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [8, 0, 0],
    head: [0, 0, 0],
    ...BARBELL_HIP_THRUST_ARM_TOP,
    leftHip: [0, 0, 0],
    leftKnee: [90, 0, 0],
    leftAnkle: [0, 0, 0],
    rightHip: [0, 0, 0],
    rightKnee: [90, 0, 0],
    rightAnkle: [0, 0, 0],
  },
  -0.48,
  0.19,
);

// 내림: 골반 −62°(몸통이 벤치에서 28° 내려옴) · 양 고관절 −56° · 양 무릎 118° · 양 발목 0°(발바닥은 바닥 그대로)
//  · 골반은 무릎 위에서 28° 회전해 15cm 내려오고, 양발·무릎 위치는 정점과 같다(발이 미끄러지지 않음).
//  · 어깨는 벤치 위(z=-0.12)에 남아 상체가 살짝 말려 올라가고, 목·머리를 벤치 쪽으로 −47°(목 −25°·머리 −22°) 접어
//    머리가 정점과 같은 높이(y≈0.51m)로 패드 위에 대니다(턱을 당겨 목을 중립으로 두는 실제 힙 쓰러스트 자세).
const BARBELL_HIP_THRUST_BOTTOM = pose(
  {
    pelvis: [-62, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-25, 0, 0],
    head: [-22, 0, 0],
    ...BARBELL_HIP_THRUST_ARM_BOTTOM,
    leftHip: [-56, 0, 0],
    leftKnee: [118, 0, 0],
    leftAnkle: [0, 0, 0],
    rightHip: [-56, 0, 0],
    rightKnee: [118, 0, 0],
    rightAnkle: [0, 0, 0],
  },
  -0.63,
  0.246,
);

const BARBELL_HIP_THRUST_PRESET: MotionClip = {
  version: 1,
  exerciseId: "barbell-hip-thrust",
  name: "바벨 힙 쓰러스트",
  duration: 4,
  interpolation: "smooth",
  prop: "barbell-bench",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("barbell-hip-thrust-0", 0, "내림", BARBELL_HIP_THRUST_BOTTOM),
    kf("barbell-hip-thrust-1", 1, "정점 (일직선)", BARBELL_HIP_THRUST_TOP),
    kf("barbell-hip-thrust-2", 2, "정점 유지", BARBELL_HIP_THRUST_TOP),
    kf("barbell-hip-thrust-3", 3, "천천히 내림", BARBELL_HIP_THRUST_BOTTOM),
  ],
};

/* ================================================================== */
/*  1차 배치 16종 — 하체 핵심 (브릿지·힙 4 · 스쿼트 6 · 런지·스플릿 6)      */
/*  · 접지는 FK(computeJointWorldPositions)로 검증: 발바닥 y≈0, 팔꿈치·무릎·   */
/*    등·머리·골반이 바닥을 뚫지 않음. 좌우 대칭 운동은 mirrorJointEuler.     */
/* ================================================================== */

/* ------------------------------------------------------------------ */
/*  6) 글루트 브릿지 — 누워서 무릎 세우고 엉덩이 들어 올리기 (매트)          */
/* ------------------------------------------------------------------ */

// 내림(시작): 골반 −90°(등을 매트에 대고 누움, 골반 중심 y=0.125m) · 고관절 −54.5° · 무릎 126.6° · 발목 +17.9°(발바닥 평평)
//  · 양발 뒤꿈치 z=0.365 · 발끝 z=0.605(발목 z=0.435) — 정점에서도 같은 자리(미끄러지지 않음).
//  · 양팔은 몸 옆 매트에 편하게: 어깨 X +12°(손이 매트에 닿게 아래로), 벌림 Z ±14°, 팔꿈치 −6°.
const GLUTE_BRIDGE_DOWN = pose(
  {
    pelvis: [-90, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    ...arms([12, 0, 14], [-6, 0, 0]),
    ...legs([-54.51, 0, 0], [126.63, 0, 0], [17.88, 0, 0]),
  },
  -0.825,
);

// 정점: 골반 −115°(몸통이 바닥과 25° 기울어 어깨·위등이 매트에 닿음) · 고관절 0°(몸통과 일직선) · 무릎 115°(정강이 수직)
//  · 어깨(y=0.094) – 골반(y=0.301) – 무릎(y=0.47)이 일직선, 골반은 내림보다 17.6cm 올라감.
//  · 목 +32°·머리 +10°: 몸통이 기울어도 머리가 매트에 대이고 턱은 살짝 당겨진 자세.
//  · 양팔: 어깨 X +36°(팔이 매트를 누른 채 몸 옆에 깔림), 벌림 Z ±14°.
const GLUTE_BRIDGE_UP = pose(
  {
    pelvis: [-115, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [32, 0, 0],
    head: [10, 0, 0],
    ...arms([36, 0, 14], [-8, 0, 0]),
    ...legs([0, 0, 0], [115, 0, 0], [0, 0, 0]),
  },
  -0.683,
);

const GLUTE_BRIDGE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "glute-bridge",
  name: "글루트 브릿지",
  duration: 4,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("glute-bridge-0", 0, "내림", GLUTE_BRIDGE_DOWN),
    kf("glute-bridge-1", 1, "정점 (일직선)", GLUTE_BRIDGE_UP),
    kf("glute-bridge-2", 2, "정점 유지", GLUTE_BRIDGE_UP),
    kf("glute-bridge-3", 3, "천천히 내림", GLUTE_BRIDGE_DOWN),
  ],
};

/* ------------------------------------------------------------------ */
/*  7) 한 발 브릿지 — 오른발로 딛고 왼 무릎을 가슴으로 (매트)               */
/* ------------------------------------------------------------------ */

// 내림: 왼 다리는 무릎을 가슴 쪽으로 당김(고관절 −100° → 허벅지가 복부 위로, 무릎 100° 접음), 오른발은 글루트 브릿지와 같은 딛는 발
const SINGLE_LEG_BRIDGE_DOWN = pose(
  {
    pelvis: [-90, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    ...arms([12, 0, 14], [-6, 0, 0]),
    leftHip: [-100, 0, 0],
    leftKnee: [100, 0, 0],
    leftAnkle: [10, 0, 0],
    rightHip: [-54.51, 0, 0],
    rightKnee: [126.63, 0, 0],
    rightAnkle: [17.88, 0, 0],
  },
  -0.825,
);

// 정점: 오른발 뒤꿈치로 밀어 골반을 올려 어깨–골반–오른무릎 일직선, 왼 무릎은 가슴 쪽에 그대로(고관절 −85°·무릎 105°)
const SINGLE_LEG_BRIDGE_UP = pose(
  {
    pelvis: [-115, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [32, 0, 0],
    head: [10, 0, 0],
    ...arms([36, 0, 14], [-8, 0, 0]),
    leftHip: [-85, 0, 0],
    leftKnee: [105, 0, 0],
    leftAnkle: [10, 0, 0],
    rightHip: [0, 0, 0],
    rightKnee: [115, 0, 0],
    rightAnkle: [0, 0, 0],
  },
  -0.683,
);

const SINGLE_LEG_GLUTE_BRIDGE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "single-leg-glute-bridge",
  name: "한 발 브릿지",
  duration: 4,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("single-leg-glute-bridge-0", 0, "내림 (왼무릎 가슴으로)", SINGLE_LEG_BRIDGE_DOWN),
    kf("single-leg-glute-bridge-1", 1, "정점 (일직선)", SINGLE_LEG_BRIDGE_UP),
    kf("single-leg-glute-bridge-2", 2, "정점 유지", SINGLE_LEG_BRIDGE_UP),
    kf("single-leg-glute-bridge-3", 3, "천천히 내림", SINGLE_LEG_BRIDGE_DOWN),
  ],
};

/* ------------------------------------------------------------------ */
/*  8) 브릿지 마치 — 브릿지 유지한 채 발 번갈아 들기 (매트)                 */
/* ------------------------------------------------------------------ */

// 브릿지 유지(양발 딛기): 글루트 브릿지 정점과 같은 자세
const BRIDGE_MARCH_HOLD = GLUTE_BRIDGE_UP;

// 왼 무릎 당기기: 골반 높이를 유지한 채 왼 고관절 −40°·무릎 115° → 왼발이 바닥에서 25cm 이상 떠오름
const BRIDGE_MARCH_LEFT = pose(
  {
    pelvis: [-115, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [32, 0, 0],
    head: [10, 0, 0],
    ...arms([36, 0, 14], [-8, 0, 0]),
    leftHip: [-40, 0, 0],
    leftKnee: [115, 0, 0],
    leftAnkle: [5, 0, 0],
    rightHip: [0, 0, 0],
    rightKnee: [115, 0, 0],
    rightAnkle: [0, 0, 0],
  },
  -0.683,
);

// 오른 무릎 당기기: 왼 무릎 당기기의 정확한 거울상
const BRIDGE_MARCH_RIGHT = pose(
  {
    pelvis: [-115, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [32, 0, 0],
    head: [10, 0, 0],
    ...arms([36, 0, 14], [-8, 0, 0]),
    leftHip: [0, 0, 0],
    leftKnee: [115, 0, 0],
    leftAnkle: [0, 0, 0],
    rightHip: [-40, 0, 0],
    rightKnee: [115, 0, 0],
    rightAnkle: [5, 0, 0],
  },
  -0.683,
);

const GLUTE_BRIDGE_MARCH_PRESET: MotionClip = {
  version: 1,
  exerciseId: "glute-bridge-march",
  name: "브릿지 마치",
  duration: 6,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("glute-bridge-march-0", 0, "브릿지 유지", BRIDGE_MARCH_HOLD),
    kf("glute-bridge-march-1", 1.5, "왼 무릎 당기기", BRIDGE_MARCH_LEFT),
    kf("glute-bridge-march-2", 3, "브릿지 유지", BRIDGE_MARCH_HOLD),
    kf("glute-bridge-march-3", 4.5, "오른 무릎 당기기", BRIDGE_MARCH_RIGHT),
  ],
};

/* ------------------------------------------------------------------ */
/*  9) 개구리 펌프 — 발바닥 붙이고 무릎 벌려 엉덩이 들기 (매트)              */
/* ------------------------------------------------------------------ */

// 내림: 누워서 양 발바닥을 맞대고(발목 x=±0.06·바닥) 무릎을 양옆으로 활짝 벌림 — 왼 고관절 (−71.7°, Y 25°, Z 64.9°), 무릎 142.4°
//  · 발바닥은 서로 마주보게(-X/+X), 발끝은 위·앞. 신발 바깥 날이 매트에 닿음. 무릎은 바깥(x≈±0.42)으로 벌어짐.
const FROG_PUMP_DOWN = pose(
  {
    pelvis: [-90, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    ...arms([12, 0, 16], [-6, 0, 0]),
    ...legs([-71.7, 25, 64.9], [142.4, 0, 0], [-6.1, -21.4, -41.1]),
  },
  -0.825,
);

// 정점: 발바닥을 맞댄 채 뒤꿈치로 밀어 골반을 올림(골반 −115°·y=0.267m) — 무릎·골반·어깨 일직선, 고관절 신전(−12.3°)
const FROG_PUMP_UP = pose(
  {
    pelvis: [-115, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [32, 0, 0],
    head: [10, 0, 0],
    ...arms([36, 0, 16], [-8, 0, 0]),
    ...legs([-12.3, 25.1, 56.6], [129.1, 0, 0], [-20.5, -41.7, -63.7]),
  },
  -0.683,
);

const FROG_PUMP_PRESET: MotionClip = {
  version: 1,
  exerciseId: "frog-pump",
  name: "개구리 펌프",
  duration: 4,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("frog-pump-0", 0, "내림 (발바닥 맞댐)", FROG_PUMP_DOWN),
    kf("frog-pump-1", 1, "정점 (일직선)", FROG_PUMP_UP),
    kf("frog-pump-2", 2, "정점 유지", FROG_PUMP_UP),
    kf("frog-pump-3", 3, "천천히 내림", FROG_PUMP_DOWN),
  ],
};

/* ------------------------------------------------------------------ */
/* 10) 스쿼트 — 맨몸, 팔 앞으로 나란히 뻗고 앉았다 일어나기                 */
/* ------------------------------------------------------------------ */

// 발: 양발 어깨너비(발목 x=±0.165 · y=0.07 · z=0), 발끝 14° 바깥 — 모든 키프레임에서 발이 같은 자리(미끄러지지 않음).
const SQUAT_STAND_LEGS = legs([0, 0, 5.02], [0, 0, 0], [1.25, 13.95, -5.18]);

const SQUAT_STAND = pose(
  {
    pelvis: [0, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    ...arms([-88, 0, 6], [0, 0, 0]),
    ...SQUAT_STAND_LEGS,
  },
  0,
);

// 내려가는 중: 골반 22° 앞으로 기울고 높이 −0.21m · 고관절 −79.2° · 무릎 80.2° · 발목 −27°(정강이가 앞으로)
const SQUAT_MID = pose(
  {
    pelvis: [22, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-11, 0, 0],
    head: [0, 0, 0],
    ...arms([-110, 0, 6], [0, 0, 0]),
    ...legs([-79.17, 17.56, 25.05], [80.2, 0, 0], [-26.99, -16.26, 0.01]),
  },
  -0.21,
  -0.09,
);

// 최저: 골반 42° 기울고 높이 −0.48m · 고관절 −137° · 무릎 114.9° — 고관절(y=0.411)이 무릎(y=0.446)보다 낮아 허벅지가 수평 아래
//  · 팔은 앞으로 나란히(어깨 −132° = 몸통 기울기만큼 더 들어 올림 → 세계 수평), 뒤꿈치·발바닥 전체가 바닥
const SQUAT_BOTTOM = pose(
  {
    pelvis: [42, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-20, 0, 0],
    head: [0, 0, 0],
    ...arms([-132, 0, 6], [0, 0, 0]),
    ...legs([-136.96, -1.37, 15.38], [114.9, 0, 0], [-19.78, -1.44, 0]),
  },
  -0.48,
  -0.2,
);

// 보간 접지 보정 0.25s — 발을 같은 자리에 고정한 중간 자세
const SQUAT_C1 = pose({ pelvis: [3.4, 0.0, 0.0], neck: [-1.7, 0.0, 0.0], leftShoulder: [-91.4, 0.0, 6.0], rightShoulder: [-91.4, 0.0, -6.0], leftHip: [-59.41, 64.41, 53.22], leftKnee: [31.19, 0.0, 0.0], leftAnkle: [-10.2, -61.02, 0.0], rightHip: [-59.41, -64.41, -53.22], rightKnee: [31.19, 0.0, 0.0], rightAnkle: [-10.2, 61.02, 0.0] }, -0.033, -0.014);
// 보간 접지 보정 0.5s — 발을 같은 자리에 고정한 중간 자세
const SQUAT_C2 = pose({ pelvis: [11.0, 0.0, 0.0], neck: [-5.5, 0.0, 0.0], leftShoulder: [-99.0, 0.0, 6.0], rightShoulder: [-99.0, 0.0, -6.0], leftHip: [-59.21, 37.74, 34.4], leftKnee: [57.15, 0.0, 0.0], leftAnkle: [-21.02, -35.27, 0.0], rightHip: [-59.21, -37.74, -34.4], rightKnee: [57.15, 0.0, 0.0], rightAnkle: [-21.02, 35.27, 0.0] }, -0.105, -0.045);
// 보간 접지 보정 0.75s — 발을 같은 자리에 고정한 중간 자세
const SQUAT_C3 = pose({ pelvis: [18.6, 0.0, 0.0], neck: [-9.3, 0.0, 0.0], leftShoulder: [-106.6, 0.0, 6.0], rightShoulder: [-106.6, 0.0, -6.0], leftHip: [-72.14, 22.28, 27.16], leftKnee: [73.93, 0.0, 0.0], leftAnkle: [-25.84, -20.59, 0.0], rightHip: [-72.14, -22.28, -27.16], rightKnee: [73.93, 0.0, 0.0], rightAnkle: [-25.84, 20.59, 0.0] }, -0.177, -0.076);
// 보간 접지 보정 1.25s — 발을 같은 자리에 고정한 중간 자세
const SQUAT_C4 = pose({ pelvis: [25.1, 0.0, 0.0], neck: [-12.4, 0.0, 0.0], leftShoulder: [-113.4, 0.0, 6.0], rightShoulder: [-113.4, 0.0, -6.0], leftHip: [-87.39, 13.0, 23.19], leftKnee: [87.6, 0.0, 0.0], leftAnkle: [-27.98, -12.41, 0.0], rightHip: [-87.39, -13.0, -23.19], rightKnee: [87.6, 0.0, 0.0], rightAnkle: [-27.98, 12.41, 0.0] }, -0.252, -0.107);
// 보간 접지 보정 1.5s — 발을 같은 자리에 고정한 중간 자세
const SQUAT_C5 = pose({ pelvis: [32.0, 0.0, 0.0], neck: [-15.5, 0.0, 0.0], leftShoulder: [-121.0, 0.0, 6.0], rightShoulder: [-121.0, 0.0, -6.0], leftHip: [-106.72, 5.62, 19.73], leftKnee: [101.13, 0.0, 0.0], leftAnkle: [-27.38, -6.48, 0.0], rightHip: [-106.72, -5.62, -19.73], rightKnee: [101.13, 0.0, 0.0], rightAnkle: [-27.38, 6.48, 0.0] }, -0.345, -0.145);
// 보간 접지 보정 1.75s — 발을 같은 자리에 고정한 중간 자세
const SQUAT_C6 = pose({ pelvis: [38.9, 0.0, 0.0], neck: [-18.6, 0.0, 0.0], leftShoulder: [-128.6, 0.0, 6.0], rightShoulder: [-128.6, 0.0, -6.0], leftHip: [-127.32, 0.48, 16.7], leftKnee: [111.35, 0.0, 0.0], leftAnkle: [-23.0, -2.71, 0.01], rightHip: [-127.32, -0.48, -16.7], rightKnee: [111.35, 0.0, 0.0], rightAnkle: [-23.0, 2.71, -0.01] }, -0.438, -0.183);
// 보간 접지 보정 2.25s — 발을 같은 자리에 고정한 중간 자세
const SQUAT_C7 = pose({ pelvis: [38.9, 0.0, 0.0], neck: [-18.6, 0.0, 0.0], leftShoulder: [-128.6, 0.0, 6.0], rightShoulder: [-128.6, 0.0, -6.0], leftHip: [-127.32, 0.48, 16.7], leftKnee: [111.35, 0.0, 0.0], leftAnkle: [-23.0, -2.71, 0.01], rightHip: [-127.32, -0.48, -16.7], rightKnee: [111.35, 0.0, 0.0], rightAnkle: [-23.0, 2.71, -0.01] }, -0.438, -0.183);
// 보간 접지 보정 2.5s — 발을 같은 자리에 고정한 중간 자세
const SQUAT_C8 = pose({ pelvis: [32.0, 0.0, 0.0], neck: [-15.5, 0.0, 0.0], leftShoulder: [-121.0, 0.0, 6.0], rightShoulder: [-121.0, 0.0, -6.0], leftHip: [-106.72, 5.62, 19.73], leftKnee: [101.13, 0.0, 0.0], leftAnkle: [-27.38, -6.48, 0.0], rightHip: [-106.72, -5.62, -19.73], rightKnee: [101.13, 0.0, 0.0], rightAnkle: [-27.38, 6.48, 0.0] }, -0.345, -0.145);
// 보간 접지 보정 2.75s — 발을 같은 자리에 고정한 중간 자세
const SQUAT_C9 = pose({ pelvis: [25.1, 0.0, 0.0], neck: [-12.4, 0.0, 0.0], leftShoulder: [-113.4, 0.0, 6.0], rightShoulder: [-113.4, 0.0, -6.0], leftHip: [-87.39, 13.0, 23.19], leftKnee: [87.6, 0.0, 0.0], leftAnkle: [-27.98, -12.41, 0.0], rightHip: [-87.39, -13.0, -23.19], rightKnee: [87.6, 0.0, 0.0], rightAnkle: [-27.98, 12.41, 0.0] }, -0.252, -0.107);
// 보간 접지 보정 3.25s — 발을 같은 자리에 고정한 중간 자세
const SQUAT_C10 = pose({ pelvis: [18.6, 0.0, 0.0], neck: [-9.3, 0.0, 0.0], leftShoulder: [-106.6, 0.0, 6.0], rightShoulder: [-106.6, 0.0, -6.0], leftHip: [-72.14, 22.28, 27.16], leftKnee: [73.93, 0.0, 0.0], leftAnkle: [-25.84, -20.59, 0.0], rightHip: [-72.14, -22.28, -27.16], rightKnee: [73.93, 0.0, 0.0], rightAnkle: [-25.84, 20.59, 0.0] }, -0.177, -0.076);
// 보간 접지 보정 3.5s — 발을 같은 자리에 고정한 중간 자세
const SQUAT_C11 = pose({ pelvis: [11.0, 0.0, 0.0], neck: [-5.5, 0.0, 0.0], leftShoulder: [-99.0, 0.0, 6.0], rightShoulder: [-99.0, 0.0, -6.0], leftHip: [-59.21, 37.74, 34.4], leftKnee: [57.15, 0.0, 0.0], leftAnkle: [-21.02, -35.27, 0.0], rightHip: [-59.21, -37.74, -34.4], rightKnee: [57.15, 0.0, 0.0], rightAnkle: [-21.02, 35.27, 0.0] }, -0.105, -0.045);
// 보간 접지 보정 3.75s — 발을 같은 자리에 고정한 중간 자세
const SQUAT_C12 = pose({ pelvis: [3.4, 0.0, 0.0], neck: [-1.7, 0.0, 0.0], leftShoulder: [-91.4, 0.0, 6.0], rightShoulder: [-91.4, 0.0, -6.0], leftHip: [-59.41, 64.41, 53.22], leftKnee: [31.19, 0.0, 0.0], leftAnkle: [-10.2, -61.02, 0.0], rightHip: [-59.41, -64.41, -53.22], rightKnee: [31.19, 0.0, 0.0], rightAnkle: [-10.2, 61.02, 0.0] }, -0.033, -0.014);

const SQUAT_PRESET: MotionClip = {
  version: 1,
  exerciseId: "squat",
  name: "스쿼트",
  duration: 4,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("squat-0", 0, "선 자세", SQUAT_STAND),
    kf("squat-c1", 0.25, "내려가는 중", SQUAT_C1),
    kf("squat-c2", 0.5, "내려가는 중", SQUAT_C2),
    kf("squat-c3", 0.75, "내려가는 중", SQUAT_C3),
    kf("squat-1", 1, "내려가는 중", SQUAT_MID),
    kf("squat-c4", 1.25, "더 내려감", SQUAT_C4),
    kf("squat-c5", 1.5, "더 내려감", SQUAT_C5),
    kf("squat-c6", 1.75, "더 내려감", SQUAT_C6),
    kf("squat-2", 2, "최저 (허벅지 수평 이하)", SQUAT_BOTTOM),
    kf("squat-c7", 2.25, "올라오는 중", SQUAT_C7),
    kf("squat-c8", 2.5, "올라오는 중", SQUAT_C8),
    kf("squat-c9", 2.75, "올라오는 중", SQUAT_C9),
    kf("squat-3", 3, "올라가는 중", SQUAT_MID),
    kf("squat-c10", 3.25, "일어서는 중", SQUAT_C10),
    kf("squat-c11", 3.5, "일어서는 중", SQUAT_C11),
    kf("squat-c12", 3.75, "일어서는 중", SQUAT_C12),
  ],
};

/* ------------------------------------------------------------------ */
/* 11) 고블릿 스쿼트 — 케틀벨을 가슴 앞에 안고 앉기                        */
/* ------------------------------------------------------------------ */

// 양손은 가슴 한가운데에서 케틀벨 손잡이를 감싼다(손 중심 x=±0.06 · y=1.285 · z=0.265) — 케틀벨(오른손목 부착)은 가슴·배 앞에 매달림
const GOBLET_ARM = arms([-34.2, -41.9, 16], [-117.5, 0, 0], [115.8, -31.2, -38.8]);

const GOBLET_STAND = pose(
  {
    pelvis: [0, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    ...GOBLET_ARM,
    ...SQUAT_STAND_LEGS,
  },
  0,
);

// 내려가는 중: 가슴을 세우고(골반 15°) — 무릎 72.3°, 고관절 −67.6°
const GOBLET_MID = pose(
  {
    pelvis: [15, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-8, 0, 0],
    head: [0, 0, 0],
    ...GOBLET_ARM,
    ...legs([-67.56, 21.03, 25.11], [72.3, 0, 0], [-24.43, -16.31, 0]),
  },
  -0.17,
  -0.09,
);

// 최저: 골반 30°(스쿼트보다 상체를 세움) · 높이 −0.46m · 고관절 −122.8° · 무릎 114.9° — 고관절(y=0.421)이 무릎(y=0.441)보다 낮음
const GOBLET_BOTTOM = pose(
  {
    pelvis: [30, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-15, 0, 0],
    head: [0, 0, 0],
    ...GOBLET_ARM,
    ...legs([-122.79, -0.81, 16.24], [114.9, 0, 0], [-21.94, -0.26, 0]),
  },
  -0.46,
  -0.2,
);

// 보간 접지 보정 0.25s — 발을 같은 자리에 고정한 중간 자세
const GOBLET_C1 = pose({ pelvis: [2.3, 0.0, 0.0], neck: [-1.3, 0.0, 0.0], leftShoulder: [-34.2, -41.9, 16.0], leftElbow: [-117.5, 0.0, 0.0], leftWrist: [115.8, -31.2, -38.8], rightShoulder: [-34.2, 41.9, -16.0], rightElbow: [-117.5, 0.0, 0.0], rightWrist: [115.8, 31.2, 38.8], leftHip: [-57.98, 66.44, 53.32], leftKnee: [27.89, 0.0, 0.0], leftAnkle: [-8.62, -62.19, 0.0], rightHip: [-57.98, -66.44, -53.32], rightKnee: [27.89, 0.0, 0.0], rightAnkle: [-8.62, 62.19, 0.0] }, -0.027, -0.014);
// 보간 접지 보정 0.5s — 발을 같은 자리에 고정한 중간 자세
const GOBLET_C2 = pose({ pelvis: [7.5, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [-34.2, -41.9, 16.0], leftElbow: [-117.5, 0.0, 0.0], leftWrist: [115.8, -31.2, -38.8], rightShoulder: [-34.2, 41.9, -16.0], rightElbow: [-117.5, 0.0, 0.0], rightWrist: [115.8, 31.2, 38.8], leftHip: [-53.51, 41.25, 34.33], leftKnee: [51.28, 0.0, 0.0], leftAnkle: [-18.53, -37.62, 0.01], rightHip: [-53.51, -41.25, -34.33], rightKnee: [51.28, 0.0, 0.0], rightAnkle: [-18.53, 37.62, -0.01] }, -0.085, -0.045);
// 보간 접지 보정 0.75s — 발을 같은 자리에 고정한 중간 자세
const GOBLET_C3 = pose({ pelvis: [12.7, 0.0, 0.0], neck: [-6.8, 0.0, 0.0], leftShoulder: [-34.2, -41.9, 16.0], leftElbow: [-117.5, 0.0, 0.0], leftWrist: [115.8, -31.2, -38.8], rightShoulder: [-34.2, 41.9, -16.0], rightElbow: [-117.5, 0.0, 0.0], rightWrist: [115.8, 31.2, 38.8], leftHip: [-62.32, 25.85, 27.15], leftKnee: [66.44, 0.0, 0.0], leftAnkle: [-23.17, -22.79, 0.0], rightHip: [-62.32, -25.85, -27.15], rightKnee: [66.44, 0.0, 0.0], rightAnkle: [-23.17, 22.79, 0.0] }, -0.143, -0.076);
// 보간 접지 보정 1.25s — 발을 같은 자리에 고정한 중간 자세
const GOBLET_C4 = pose({ pelvis: [17.3, 0.0, 0.0], neck: [-9.1, 0.0, 0.0], leftShoulder: [-34.2, -41.9, 16.0], leftElbow: [-117.5, 0.0, 0.0], leftWrist: [115.8, -31.2, -38.8], rightShoulder: [-34.2, 41.9, -16.0], rightElbow: [-117.5, 0.0, 0.0], rightWrist: [115.8, 31.2, 38.8], leftHip: [-75.41, 15.79, 23.62], leftKnee: [81.29, 0.0, 0.0], leftAnkle: [-26.5, -14.16, 0.0], rightHip: [-75.41, -15.79, -23.62], rightKnee: [81.29, 0.0, 0.0], rightAnkle: [-26.5, 14.16, 0.0] }, -0.215, -0.107);
// 보간 접지 보정 1.5s — 발을 같은 자리에 고정한 중간 자세
const GOBLET_C5 = pose({ pelvis: [22.5, 0.0, 0.0], neck: [-11.5, 0.0, 0.0], leftShoulder: [-34.2, -41.9, 16.0], leftElbow: [-117.5, 0.0, 0.0], leftWrist: [115.8, -31.2, -38.8], rightShoulder: [-34.2, 41.9, -16.0], rightElbow: [-117.5, 0.0, 0.0], rightWrist: [115.8, 31.2, 38.8], leftHip: [-93.75, 7.3, 20.52], leftKnee: [97.74, 0.0, 0.0], leftAnkle: [-27.81, -7.72, 0.0], rightHip: [-93.75, -7.3, -20.52], rightKnee: [97.74, 0.0, 0.0], rightAnkle: [-27.81, 7.72, 0.0] }, -0.315, -0.145);
// 보간 접지 보정 1.75s — 발을 같은 자리에 고정한 중간 자세
const GOBLET_C6 = pose({ pelvis: [27.7, 0.0, 0.0], neck: [-13.9, 0.0, 0.0], leftShoulder: [-34.2, -41.9, 16.0], leftElbow: [-117.5, 0.0, 0.0], leftWrist: [115.8, -31.2, -38.8], rightShoulder: [-34.2, 41.9, -16.0], rightElbow: [-117.5, 0.0, 0.0], rightWrist: [115.8, 31.2, 38.8], leftHip: [-113.46, 1.35, 17.59], leftKnee: [110.34, 0.0, 0.0], leftAnkle: [-24.79, -3.64, 0.0], rightHip: [-113.46, -1.35, -17.59], rightKnee: [110.34, 0.0, 0.0], rightAnkle: [-24.79, 3.64, 0.0] }, -0.415, -0.183);
// 보간 접지 보정 2.25s — 발을 같은 자리에 고정한 중간 자세
const GOBLET_C7 = pose({ pelvis: [27.7, 0.0, 0.0], neck: [-13.9, 0.0, 0.0], leftShoulder: [-34.2, -41.9, 16.0], leftElbow: [-117.5, 0.0, 0.0], leftWrist: [115.8, -31.2, -38.8], rightShoulder: [-34.2, 41.9, -16.0], rightElbow: [-117.5, 0.0, 0.0], rightWrist: [115.8, 31.2, 38.8], leftHip: [-113.46, 1.35, 17.59], leftKnee: [110.34, 0.0, 0.0], leftAnkle: [-24.79, -3.64, 0.0], rightHip: [-113.46, -1.35, -17.59], rightKnee: [110.34, 0.0, 0.0], rightAnkle: [-24.79, 3.64, 0.0] }, -0.415, -0.183);
// 보간 접지 보정 2.5s — 발을 같은 자리에 고정한 중간 자세
const GOBLET_C8 = pose({ pelvis: [22.5, 0.0, 0.0], neck: [-11.5, 0.0, 0.0], leftShoulder: [-34.2, -41.9, 16.0], leftElbow: [-117.5, 0.0, 0.0], leftWrist: [115.8, -31.2, -38.8], rightShoulder: [-34.2, 41.9, -16.0], rightElbow: [-117.5, 0.0, 0.0], rightWrist: [115.8, 31.2, 38.8], leftHip: [-93.75, 7.3, 20.52], leftKnee: [97.74, 0.0, 0.0], leftAnkle: [-27.81, -7.72, 0.0], rightHip: [-93.75, -7.3, -20.52], rightKnee: [97.74, 0.0, 0.0], rightAnkle: [-27.81, 7.72, 0.0] }, -0.315, -0.145);
// 보간 접지 보정 2.75s — 발을 같은 자리에 고정한 중간 자세
const GOBLET_C9 = pose({ pelvis: [17.3, 0.0, 0.0], neck: [-9.1, 0.0, 0.0], leftShoulder: [-34.2, -41.9, 16.0], leftElbow: [-117.5, 0.0, 0.0], leftWrist: [115.8, -31.2, -38.8], rightShoulder: [-34.2, 41.9, -16.0], rightElbow: [-117.5, 0.0, 0.0], rightWrist: [115.8, 31.2, 38.8], leftHip: [-75.41, 15.79, 23.62], leftKnee: [81.29, 0.0, 0.0], leftAnkle: [-26.5, -14.16, 0.0], rightHip: [-75.41, -15.79, -23.62], rightKnee: [81.29, 0.0, 0.0], rightAnkle: [-26.5, 14.16, 0.0] }, -0.215, -0.107);
// 보간 접지 보정 3.25s — 발을 같은 자리에 고정한 중간 자세
const GOBLET_C10 = pose({ pelvis: [12.7, 0.0, 0.0], neck: [-6.8, 0.0, 0.0], leftShoulder: [-34.2, -41.9, 16.0], leftElbow: [-117.5, 0.0, 0.0], leftWrist: [115.8, -31.2, -38.8], rightShoulder: [-34.2, 41.9, -16.0], rightElbow: [-117.5, 0.0, 0.0], rightWrist: [115.8, 31.2, 38.8], leftHip: [-62.32, 25.85, 27.15], leftKnee: [66.44, 0.0, 0.0], leftAnkle: [-23.17, -22.79, 0.0], rightHip: [-62.32, -25.85, -27.15], rightKnee: [66.44, 0.0, 0.0], rightAnkle: [-23.17, 22.79, 0.0] }, -0.143, -0.076);
// 보간 접지 보정 3.5s — 발을 같은 자리에 고정한 중간 자세
const GOBLET_C11 = pose({ pelvis: [7.5, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [-34.2, -41.9, 16.0], leftElbow: [-117.5, 0.0, 0.0], leftWrist: [115.8, -31.2, -38.8], rightShoulder: [-34.2, 41.9, -16.0], rightElbow: [-117.5, 0.0, 0.0], rightWrist: [115.8, 31.2, 38.8], leftHip: [-53.51, 41.25, 34.33], leftKnee: [51.28, 0.0, 0.0], leftAnkle: [-18.53, -37.62, 0.01], rightHip: [-53.51, -41.25, -34.33], rightKnee: [51.28, 0.0, 0.0], rightAnkle: [-18.53, 37.62, -0.01] }, -0.085, -0.045);
// 보간 접지 보정 3.75s — 발을 같은 자리에 고정한 중간 자세
const GOBLET_C12 = pose({ pelvis: [2.3, 0.0, 0.0], neck: [-1.3, 0.0, 0.0], leftShoulder: [-34.2, -41.9, 16.0], leftElbow: [-117.5, 0.0, 0.0], leftWrist: [115.8, -31.2, -38.8], rightShoulder: [-34.2, 41.9, -16.0], rightElbow: [-117.5, 0.0, 0.0], rightWrist: [115.8, 31.2, 38.8], leftHip: [-57.98, 66.44, 53.32], leftKnee: [27.89, 0.0, 0.0], leftAnkle: [-8.62, -62.19, 0.0], rightHip: [-57.98, -66.44, -53.32], rightKnee: [27.89, 0.0, 0.0], rightAnkle: [-8.62, 62.19, 0.0] }, -0.027, -0.014);

const GOBLET_SQUAT_PRESET: MotionClip = {
  version: 1,
  exerciseId: "goblet-squat",
  name: "고블릿 스쿼트",
  duration: 4,
  interpolation: "smooth",
  prop: "kettlebell",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("goblet-squat-0", 0, "선 자세", GOBLET_STAND),
    kf("goblet-squat-c1", 0.25, "내려가는 중", GOBLET_C1),
    kf("goblet-squat-c2", 0.5, "내려가는 중", GOBLET_C2),
    kf("goblet-squat-c3", 0.75, "내려가는 중", GOBLET_C3),
    kf("goblet-squat-1", 1, "내려가는 중", GOBLET_MID),
    kf("goblet-squat-c4", 1.25, "더 내려감", GOBLET_C4),
    kf("goblet-squat-c5", 1.5, "더 내려감", GOBLET_C5),
    kf("goblet-squat-c6", 1.75, "더 내려감", GOBLET_C6),
    kf("goblet-squat-2", 2, "최저 (허벅지 수평 이하)", GOBLET_BOTTOM),
    kf("goblet-squat-c7", 2.25, "올라오는 중", GOBLET_C7),
    kf("goblet-squat-c8", 2.5, "올라오는 중", GOBLET_C8),
    kf("goblet-squat-c9", 2.75, "올라오는 중", GOBLET_C9),
    kf("goblet-squat-3", 3, "올라가는 중", GOBLET_MID),
    kf("goblet-squat-c10", 3.25, "일어서는 중", GOBLET_C10),
    kf("goblet-squat-c11", 3.5, "일어서는 중", GOBLET_C11),
    kf("goblet-squat-c12", 3.75, "일어서는 중", GOBLET_C12),
  ],
};

/* ------------------------------------------------------------------ */
/* 12) 바벨 백 스쿼트 — 승모근 위에 바벨 얹고 앉기                        */
/* ------------------------------------------------------------------ */

// 양손은 어깨 뒤 승모근 위 바벨(가슴 기준 x=±0.37 · y=+0.128 · z=−0.015)을 넓게 잡음 — 팔꿈치를 몸통 옆·뒤로 내리고 손목은 곧게 세움
const BACK_SQUAT_ARM = arms([-117.6, 37, 103], [-133.2, 0, 0], [-85.4, 51.9, -71.3]);

const BACK_SQUAT_STAND = pose(
  {
    pelvis: [0, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    ...BACK_SQUAT_ARM,
    ...SQUAT_STAND_LEGS,
  },
  0,
);

// 내려가는 중: 골반 18° · 높이 −0.18m · 고관절 −71.7° · 무릎 74.2°
const BACK_SQUAT_MID = pose(
  {
    pelvis: [18, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-10, 0, 0],
    head: [0, 0, 0],
    ...BACK_SQUAT_ARM,
    ...legs([-71.65, 19.88, 24.8], [74.2, 0, 0], [-24.93, -15.39, 0]),
  },
  -0.18,
  -0.09,
);

// 최저: 골반 36° · 높이 −0.47m · 고관절 −129.9° · 무릎 114.9° — 고관절(y=0.415)이 무릎(y=0.444)보다 낮고 가슴·시선은 정면
const BACK_SQUAT_BOTTOM = pose(
  {
    pelvis: [36, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-18, 0, 0],
    head: [0, 0, 0],
    ...BACK_SQUAT_ARM,
    ...legs([-129.94, -1.12, 15.78], [114.9, 0, 0], [-20.83, 0.19, 0]),
  },
  -0.47,
  -0.2,
);

// 보간 접지 보정 0.25s — 발을 같은 자리에 고정한 중간 자세
const BACK_SQUAT_C1 = pose({ pelvis: [2.8, 0.0, 0.0], neck: [-1.6, 0.0, 0.0], leftShoulder: [-117.6, 37.0, 103.0], leftElbow: [-133.2, 0.0, 0.0], leftWrist: [-85.4, 51.9, -71.3], rightShoulder: [-117.6, -37.0, -103.0], rightElbow: [-133.2, 0.0, 0.0], rightWrist: [-85.4, -51.9, 71.3], leftHip: [-57.92, 65.9, 52.63], leftKnee: [28.45, 0.0, 0.0], leftAnkle: [-8.88, -61.65, 0.0], rightHip: [-57.92, -65.9, -52.63], rightKnee: [28.45, 0.0, 0.0], rightAnkle: [-8.88, 61.65, 0.0] }, -0.028, -0.014);
// 보간 접지 보정 0.5s — 발을 같은 자리에 고정한 중간 자세
const BACK_SQUAT_C2 = pose({ pelvis: [9.0, 0.0, 0.0], neck: [-5.0, 0.0, 0.0], leftShoulder: [-117.6, 37.0, 103.0], leftElbow: [-133.2, 0.0, 0.0], leftWrist: [-85.4, 51.9, -71.3], rightShoulder: [-117.6, -37.0, -103.0], rightElbow: [-133.2, 0.0, 0.0], rightWrist: [-85.4, -51.9, 71.3], leftHip: [-55.34, 40.04, 33.99], leftKnee: [52.75, 0.0, 0.0], leftAnkle: [-19.11, -36.59, 0.0], rightHip: [-55.34, -40.04, -33.99], rightKnee: [52.75, 0.0, 0.0], rightAnkle: [-19.11, 36.59, 0.0] }, -0.09, -0.045);
// 보간 접지 보정 0.75s — 발을 같은 자리에 고정한 중간 자세
const BACK_SQUAT_C3 = pose({ pelvis: [15.2, 0.0, 0.0], neck: [-8.4, 0.0, 0.0], leftShoulder: [-117.6, 37.0, 103.0], leftElbow: [-133.2, 0.0, 0.0], leftWrist: [-85.4, 51.9, -71.3], rightShoulder: [-117.6, -37.0, -103.0], rightElbow: [-133.2, 0.0, 0.0], rightWrist: [-85.4, -51.9, 71.3], leftHip: [-65.78, 24.62, 26.88], leftKnee: [68.39, 0.0, 0.0], leftAnkle: [-23.78, -21.82, 0.0], rightHip: [-65.78, -24.62, -26.88], rightKnee: [68.39, 0.0, 0.0], rightAnkle: [-23.78, 21.82, 0.0] }, -0.152, -0.076);
// 보간 접지 보정 1.25s — 발을 같은 자리에 고정한 중간 자세
const BACK_SQUAT_C4 = pose({ pelvis: [20.8, 0.0, 0.0], neck: [-11.3, 0.0, 0.0], leftShoulder: [-117.6, 37.0, 103.0], leftElbow: [-133.2, 0.0, 0.0], leftWrist: [-85.4, 51.9, -71.3], rightShoulder: [-117.6, -37.0, -103.0], rightElbow: [-133.2, 0.0, 0.0], rightWrist: [-85.4, -51.9, 71.3], leftHip: [-80.0, 14.82, 23.23], leftKnee: [82.84, 0.0, 0.0], leftAnkle: [-26.7, -13.33, 0.0], rightHip: [-80.0, -14.82, -23.23], rightKnee: [82.84, 0.0, 0.0], rightAnkle: [-26.7, 13.33, 0.0] }, -0.225, -0.107);
// 보간 접지 보정 1.5s — 발을 같은 자리에 고정한 중간 자세
const BACK_SQUAT_C5 = pose({ pelvis: [27.0, 0.0, 0.0], neck: [-14.0, 0.0, 0.0], leftShoulder: [-117.6, 37.0, 103.0], leftElbow: [-133.2, 0.0, 0.0], leftWrist: [-85.4, 51.9, -71.3], rightShoulder: [-117.6, -37.0, -103.0], rightElbow: [-133.2, 0.0, 0.0], rightWrist: [-85.4, -51.9, 71.3], leftHip: [-99.41, 6.66, 20.08], leftKnee: [98.67, 0.0, 0.0], leftAnkle: [-27.44, -7.11, 0.0], rightHip: [-99.41, -6.66, -20.08], rightKnee: [98.67, 0.0, 0.0], rightAnkle: [-27.44, 7.11, 0.0] }, -0.325, -0.145);
// 보간 접지 보정 1.75s — 발을 같은 자리에 고정한 중간 자세
const BACK_SQUAT_C6 = pose({ pelvis: [33.2, 0.0, 0.0], neck: [-16.8, 0.0, 0.0], leftShoulder: [-117.6, 37.0, 103.0], leftElbow: [-133.2, 0.0, 0.0], leftWrist: [-85.4, 51.9, -71.3], rightShoulder: [-117.6, -37.0, -103.0], rightElbow: [-133.2, 0.0, 0.0], rightWrist: [-85.4, -51.9, 71.3], leftHip: [-120.14, 0.94, 17.13], leftKnee: [110.69, 0.0, 0.0], leftAnkle: [-23.89, -3.15, 0.0], rightHip: [-120.14, -0.94, -17.13], rightKnee: [110.69, 0.0, 0.0], rightAnkle: [-23.89, 3.15, 0.0] }, -0.425, -0.183);
// 보간 접지 보정 2.25s — 발을 같은 자리에 고정한 중간 자세
const BACK_SQUAT_C7 = pose({ pelvis: [33.2, 0.0, 0.0], neck: [-16.8, 0.0, 0.0], leftShoulder: [-117.6, 37.0, 103.0], leftElbow: [-133.2, 0.0, 0.0], leftWrist: [-85.4, 51.9, -71.3], rightShoulder: [-117.6, -37.0, -103.0], rightElbow: [-133.2, 0.0, 0.0], rightWrist: [-85.4, -51.9, 71.3], leftHip: [-120.14, 0.94, 17.13], leftKnee: [110.69, 0.0, 0.0], leftAnkle: [-23.89, -3.15, 0.0], rightHip: [-120.14, -0.94, -17.13], rightKnee: [110.69, 0.0, 0.0], rightAnkle: [-23.89, 3.15, 0.0] }, -0.425, -0.183);
// 보간 접지 보정 2.5s — 발을 같은 자리에 고정한 중간 자세
const BACK_SQUAT_C8 = pose({ pelvis: [27.0, 0.0, 0.0], neck: [-14.0, 0.0, 0.0], leftShoulder: [-117.6, 37.0, 103.0], leftElbow: [-133.2, 0.0, 0.0], leftWrist: [-85.4, 51.9, -71.3], rightShoulder: [-117.6, -37.0, -103.0], rightElbow: [-133.2, 0.0, 0.0], rightWrist: [-85.4, -51.9, 71.3], leftHip: [-99.41, 6.66, 20.08], leftKnee: [98.67, 0.0, 0.0], leftAnkle: [-27.44, -7.11, 0.0], rightHip: [-99.41, -6.66, -20.08], rightKnee: [98.67, 0.0, 0.0], rightAnkle: [-27.44, 7.11, 0.0] }, -0.325, -0.145);
// 보간 접지 보정 2.75s — 발을 같은 자리에 고정한 중간 자세
const BACK_SQUAT_C9 = pose({ pelvis: [20.8, 0.0, 0.0], neck: [-11.3, 0.0, 0.0], leftShoulder: [-117.6, 37.0, 103.0], leftElbow: [-133.2, 0.0, 0.0], leftWrist: [-85.4, 51.9, -71.3], rightShoulder: [-117.6, -37.0, -103.0], rightElbow: [-133.2, 0.0, 0.0], rightWrist: [-85.4, -51.9, 71.3], leftHip: [-80.0, 14.82, 23.23], leftKnee: [82.84, 0.0, 0.0], leftAnkle: [-26.7, -13.33, 0.0], rightHip: [-80.0, -14.82, -23.23], rightKnee: [82.84, 0.0, 0.0], rightAnkle: [-26.7, 13.33, 0.0] }, -0.225, -0.107);
// 보간 접지 보정 3.25s — 발을 같은 자리에 고정한 중간 자세
const BACK_SQUAT_C10 = pose({ pelvis: [15.2, 0.0, 0.0], neck: [-8.4, 0.0, 0.0], leftShoulder: [-117.6, 37.0, 103.0], leftElbow: [-133.2, 0.0, 0.0], leftWrist: [-85.4, 51.9, -71.3], rightShoulder: [-117.6, -37.0, -103.0], rightElbow: [-133.2, 0.0, 0.0], rightWrist: [-85.4, -51.9, 71.3], leftHip: [-65.78, 24.62, 26.88], leftKnee: [68.39, 0.0, 0.0], leftAnkle: [-23.78, -21.82, 0.0], rightHip: [-65.78, -24.62, -26.88], rightKnee: [68.39, 0.0, 0.0], rightAnkle: [-23.78, 21.82, 0.0] }, -0.152, -0.076);
// 보간 접지 보정 3.5s — 발을 같은 자리에 고정한 중간 자세
const BACK_SQUAT_C11 = pose({ pelvis: [9.0, 0.0, 0.0], neck: [-5.0, 0.0, 0.0], leftShoulder: [-117.6, 37.0, 103.0], leftElbow: [-133.2, 0.0, 0.0], leftWrist: [-85.4, 51.9, -71.3], rightShoulder: [-117.6, -37.0, -103.0], rightElbow: [-133.2, 0.0, 0.0], rightWrist: [-85.4, -51.9, 71.3], leftHip: [-55.34, 40.04, 33.99], leftKnee: [52.75, 0.0, 0.0], leftAnkle: [-19.11, -36.59, 0.0], rightHip: [-55.34, -40.04, -33.99], rightKnee: [52.75, 0.0, 0.0], rightAnkle: [-19.11, 36.59, 0.0] }, -0.09, -0.045);
// 보간 접지 보정 3.75s — 발을 같은 자리에 고정한 중간 자세
const BACK_SQUAT_C12 = pose({ pelvis: [2.8, 0.0, 0.0], neck: [-1.6, 0.0, 0.0], leftShoulder: [-117.6, 37.0, 103.0], leftElbow: [-133.2, 0.0, 0.0], leftWrist: [-85.4, 51.9, -71.3], rightShoulder: [-117.6, -37.0, -103.0], rightElbow: [-133.2, 0.0, 0.0], rightWrist: [-85.4, -51.9, 71.3], leftHip: [-57.92, 65.9, 52.63], leftKnee: [28.45, 0.0, 0.0], leftAnkle: [-8.88, -61.65, 0.0], rightHip: [-57.92, -65.9, -52.63], rightKnee: [28.45, 0.0, 0.0], rightAnkle: [-8.88, 61.65, 0.0] }, -0.028, -0.014);

const BARBELL_BACK_SQUAT_PRESET: MotionClip = {
  version: 1,
  exerciseId: "barbell-back-squat",
  name: "바벨 백 스쿼트",
  duration: 4,
  interpolation: "smooth",
  prop: "barbell",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("barbell-back-squat-0", 0, "선 자세 (바벨 얹음)", BACK_SQUAT_STAND),
    kf("barbell-back-squat-c1", 0.25, "내려가는 중", BACK_SQUAT_C1),
    kf("barbell-back-squat-c2", 0.5, "내려가는 중", BACK_SQUAT_C2),
    kf("barbell-back-squat-c3", 0.75, "내려가는 중", BACK_SQUAT_C3),
    kf("barbell-back-squat-1", 1, "내려가는 중", BACK_SQUAT_MID),
    kf("barbell-back-squat-c4", 1.25, "더 내려감", BACK_SQUAT_C4),
    kf("barbell-back-squat-c5", 1.5, "더 내려감", BACK_SQUAT_C5),
    kf("barbell-back-squat-c6", 1.75, "더 내려감", BACK_SQUAT_C6),
    kf("barbell-back-squat-2", 2, "최저 (허벅지 수평 이하)", BACK_SQUAT_BOTTOM),
    kf("barbell-back-squat-c7", 2.25, "올라오는 중", BACK_SQUAT_C7),
    kf("barbell-back-squat-c8", 2.5, "올라오는 중", BACK_SQUAT_C8),
    kf("barbell-back-squat-c9", 2.75, "올라오는 중", BACK_SQUAT_C9),
    kf("barbell-back-squat-3", 3, "올라가는 중", BACK_SQUAT_MID),
    kf("barbell-back-squat-c10", 3.25, "일어서는 중", BACK_SQUAT_C10),
    kf("barbell-back-squat-c11", 3.5, "일어서는 중", BACK_SQUAT_C11),
    kf("barbell-back-squat-c12", 3.75, "일어서는 중", BACK_SQUAT_C12),
  ],
};

/* ------------------------------------------------------------------ */
/* 13) 케틀벨 스모 스쿼트 — 다리 넓게 벌리고 케틀벨을 다리 사이에          */
/* ------------------------------------------------------------------ */

// 발: 어깨의 1.5배 너비(발목 x=±0.285), 발끝 34° 바깥 — 무릎도 발끝 방향(바깥·앞)으로 굽힘
// 양손은 몸 가운데에서 케틀벨 손잡이를 잡아 다리 사이에 수직으로 매닮(손 중심 x=±0.03 · y≈0.84)
const SUMO_ARM = arms([0.3, -73.2, 5.8], [-46, 0, 0], [49.7, -146.4, 6.7]);

const SUMO_STAND = pose(
  {
    pelvis: [4, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    ...SUMO_ARM,
    ...legs([-9.6, 15, 14.6], [2.7, 0, 0], [7, 17.2, -13.7]),
  },
  -0.025,
);

// 내려가는 중: 골반 12° · 높이 −0.19m · 고관절 −65.5° · 무릎 73°
const SUMO_MID = pose(
  {
    pelvis: [12, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-6, 0, 0],
    head: [0, 0, 0],
    ...SUMO_ARM,
    ...legs([-65.5, 17, 37.6], [73, 0, 0], [-22.7, -5.5, -10.3]),
  },
  -0.19,
  -0.04,
);

// 최저: 골반 20° · 높이 −0.47m · 고관절 −107° · 무릎 120.1° — 고관절(y=0.405)이 무릎(y=0.423)보다 낮아 허벅지가 수평 아래, 무릎은 바깥(x≈±0.41)
const SUMO_BOTTOM = pose(
  {
    pelvis: [20, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-10, 0, 0],
    head: [0, 0, 0],
    ...SUMO_ARM,
    ...legs([-107, -5.8, 51.3], [120.1, 0, 0], [-29.3, -17.2, -6.3]),
  },
  -0.47,
  -0.08,
);

// 보간 접지 보정 0.25s — 발을 같은 자리에 고정한 중간 자세
const SUMO_C1 = pose({ pelvis: [5.3, 0.0, 0.0], neck: [-0.9, 0.0, 0.0], leftShoulder: [0.3, -73.2, 5.8], leftElbow: [-46.0, 0.0, 0.0], leftWrist: [-130.3, -33.6, -173.3], rightShoulder: [0.3, 73.2, -5.8], rightElbow: [-46.0, 0.0, 0.0], rightWrist: [-130.3, 33.6, 173.3], leftHip: [-88.11, 60.6, 81.77], leftKnee: [29.76, 0.0, 0.0], leftAnkle: [-0.62, -51.97, -0.01], rightHip: [-88.11, -60.6, -81.77], rightKnee: [29.76, 0.0, 0.0], rightAnkle: [-0.62, 51.97, 0.01] }, -0.051, -0.006);
// 보간 접지 보정 0.5s — 발을 같은 자리에 고정한 중간 자세
const SUMO_C2 = pose({ pelvis: [8.0, 0.0, 0.0], neck: [-3.0, 0.0, 0.0], leftShoulder: [0.3, -73.2, 5.8], leftElbow: [-46.0, 0.0, 0.0], leftWrist: [-130.3, -33.6, -173.3], rightShoulder: [0.3, 73.2, -5.8], rightElbow: [-46.0, 0.0, 0.0], rightWrist: [-130.3, 33.6, 173.3], leftHip: [-87.65, 47.62, 76.12], leftKnee: [52.0, 0.0, 0.0], leftAnkle: [-10.47, -46.7, -0.01], rightHip: [-87.65, -47.62, -76.12], rightKnee: [52.0, 0.0, 0.0], rightAnkle: [-10.47, 46.7, 0.01] }, -0.108, -0.02);
// 보간 접지 보정 0.75s — 발을 같은 자리에 고정한 중간 자세
const SUMO_C3 = pose({ pelvis: [10.8, 0.0, 0.0], neck: [-5.1, 0.0, 0.0], leftShoulder: [0.3, -73.2, 5.8], leftElbow: [-46.0, 0.0, 0.0], leftWrist: [-130.3, -33.6, -173.3], rightShoulder: [0.3, 73.2, -5.8], rightElbow: [-46.0, 0.0, 0.0], rightWrist: [-130.3, 33.6, 173.3], leftHip: [-89.22, 37.89, 71.56], leftKnee: [67.05, 0.0, 0.0], leftAnkle: [-16.41, -41.54, -0.01], rightHip: [-89.22, -37.89, -71.56], rightKnee: [67.05, 0.0, 0.0], rightAnkle: [-16.41, 41.54, 0.01] }, -0.164, -0.034);
// 보간 접지 보정 1.25s — 발을 같은 자리에 고정한 중간 자세
const SUMO_C4 = pose({ pelvis: [13.3, 0.0, 0.0], neck: [-6.6, 0.0, 0.0], leftShoulder: [0.3, -73.2, 5.8], leftElbow: [-46.0, 0.0, 0.0], leftWrist: [-130.3, -33.6, -173.3], rightShoulder: [0.3, 73.2, -5.8], rightElbow: [-46.0, 0.0, 0.0], rightWrist: [-130.3, 33.6, 173.3], leftHip: [-93.04, 27.72, 68.74], leftKnee: [82.27, 0.0, 0.0], leftAnkle: [-21.69, -37.28, 0.0], rightHip: [-93.04, -27.72, -68.74], rightKnee: [82.27, 0.0, 0.0], rightAnkle: [-21.69, 37.28, 0.0] }, -0.234, -0.046);
// 보간 접지 보정 1.5s — 발을 같은 자리에 고정한 중간 자세
const SUMO_C5 = pose({ pelvis: [16.0, 0.0, 0.0], neck: [-8.0, 0.0, 0.0], leftShoulder: [0.3, -73.2, 5.8], leftElbow: [-46.0, 0.0, 0.0], leftWrist: [-130.3, -33.6, -173.3], rightShoulder: [0.3, 73.2, -5.8], rightElbow: [-46.0, 0.0, 0.0], rightWrist: [-130.3, 33.6, 173.3], leftHip: [-99.27, 15.18, 65.75], leftKnee: [99.6, 0.0, 0.0], leftAnkle: [-26.17, -32.65, 0.0], rightHip: [-99.27, -15.18, -65.75], rightKnee: [99.6, 0.0, 0.0], rightAnkle: [-26.17, 32.65, 0.0] }, -0.33, -0.06);
// 보간 접지 보정 1.75s — 발을 같은 자리에 고정한 중간 자세
const SUMO_C6 = pose({ pelvis: [18.8, 0.0, 0.0], neck: [-9.4, 0.0, 0.0], leftShoulder: [0.3, -73.2, 5.8], leftElbow: [-46.0, 0.0, 0.0], leftWrist: [-130.3, -33.6, -173.3], rightShoulder: [0.3, 73.2, -5.8], rightElbow: [-46.0, 0.0, 0.0], rightWrist: [-130.3, 33.6, 173.3], leftHip: [-107.23, 2.98, 62.25], leftKnee: [114.14, 0.0, 0.0], leftAnkle: [-27.51, -28.29, -0.01], rightHip: [-107.23, -2.98, -62.25], rightKnee: [114.14, 0.0, 0.0], rightAnkle: [-27.51, 28.29, 0.01] }, -0.426, -0.074);
// 보간 접지 보정 2.25s — 발을 같은 자리에 고정한 중간 자세
const SUMO_C7 = pose({ pelvis: [18.8, 0.0, 0.0], neck: [-9.4, 0.0, 0.0], leftShoulder: [0.3, -73.2, 5.8], leftElbow: [-46.0, 0.0, 0.0], leftWrist: [-130.3, -33.6, -173.3], rightShoulder: [0.3, 73.2, -5.8], rightElbow: [-46.0, 0.0, 0.0], rightWrist: [-130.3, 33.6, 173.3], leftHip: [-107.23, 2.98, 62.25], leftKnee: [114.14, 0.0, 0.0], leftAnkle: [-27.51, -28.29, -0.01], rightHip: [-107.23, -2.98, -62.25], rightKnee: [114.14, 0.0, 0.0], rightAnkle: [-27.51, 28.29, 0.01] }, -0.426, -0.074);
// 보간 접지 보정 2.5s — 발을 같은 자리에 고정한 중간 자세
const SUMO_C8 = pose({ pelvis: [16.0, 0.0, 0.0], neck: [-8.0, 0.0, 0.0], leftShoulder: [0.3, -73.2, 5.8], leftElbow: [-46.0, 0.0, 0.0], leftWrist: [-130.3, -33.6, -173.3], rightShoulder: [0.3, 73.2, -5.8], rightElbow: [-46.0, 0.0, 0.0], rightWrist: [-130.3, 33.6, 173.3], leftHip: [-99.27, 15.18, 65.75], leftKnee: [99.6, 0.0, 0.0], leftAnkle: [-26.17, -32.65, 0.0], rightHip: [-99.27, -15.18, -65.75], rightKnee: [99.6, 0.0, 0.0], rightAnkle: [-26.17, 32.65, 0.0] }, -0.33, -0.06);
// 보간 접지 보정 2.75s — 발을 같은 자리에 고정한 중간 자세
const SUMO_C9 = pose({ pelvis: [13.3, 0.0, 0.0], neck: [-6.6, 0.0, 0.0], leftShoulder: [0.3, -73.2, 5.8], leftElbow: [-46.0, 0.0, 0.0], leftWrist: [-130.3, -33.6, -173.3], rightShoulder: [0.3, 73.2, -5.8], rightElbow: [-46.0, 0.0, 0.0], rightWrist: [-130.3, 33.6, 173.3], leftHip: [-93.04, 27.72, 68.74], leftKnee: [82.27, 0.0, 0.0], leftAnkle: [-21.69, -37.28, 0.0], rightHip: [-93.04, -27.72, -68.74], rightKnee: [82.27, 0.0, 0.0], rightAnkle: [-21.69, 37.28, 0.0] }, -0.234, -0.046);
// 보간 접지 보정 3.25s — 발을 같은 자리에 고정한 중간 자세
const SUMO_C10 = pose({ pelvis: [10.8, 0.0, 0.0], neck: [-5.1, 0.0, 0.0], leftShoulder: [0.3, -73.2, 5.8], leftElbow: [-46.0, 0.0, 0.0], leftWrist: [-130.3, -33.6, -173.3], rightShoulder: [0.3, 73.2, -5.8], rightElbow: [-46.0, 0.0, 0.0], rightWrist: [-130.3, 33.6, 173.3], leftHip: [-89.22, 37.89, 71.56], leftKnee: [67.05, 0.0, 0.0], leftAnkle: [-16.41, -41.54, -0.01], rightHip: [-89.22, -37.89, -71.56], rightKnee: [67.05, 0.0, 0.0], rightAnkle: [-16.41, 41.54, 0.01] }, -0.164, -0.034);
// 보간 접지 보정 3.5s — 발을 같은 자리에 고정한 중간 자세
const SUMO_C11 = pose({ pelvis: [8.0, 0.0, 0.0], neck: [-3.0, 0.0, 0.0], leftShoulder: [0.3, -73.2, 5.8], leftElbow: [-46.0, 0.0, 0.0], leftWrist: [-130.3, -33.6, -173.3], rightShoulder: [0.3, 73.2, -5.8], rightElbow: [-46.0, 0.0, 0.0], rightWrist: [-130.3, 33.6, 173.3], leftHip: [-87.59, 47.8, 76.07], leftKnee: [51.68, 0.0, 0.0], leftAnkle: [-10.33, -46.69, 0.0], rightHip: [-87.59, -47.8, -76.07], rightKnee: [51.68, 0.0, 0.0], rightAnkle: [-10.33, 46.69, 0.0] }, -0.107, -0.02);
// 보간 접지 보정 3.75s — 발을 같은 자리에 고정한 중간 자세
const SUMO_C12 = pose({ pelvis: [5.3, 0.0, 0.0], neck: [-0.9, 0.0, 0.0], leftShoulder: [0.3, -73.2, 5.8], leftElbow: [-46.0, 0.0, 0.0], leftWrist: [-130.3, -33.6, -173.3], rightShoulder: [0.3, 73.2, -5.8], rightElbow: [-46.0, 0.0, 0.0], rightWrist: [-130.3, 33.6, 173.3], leftHip: [-88.11, 60.6, 81.77], leftKnee: [29.76, 0.0, 0.0], leftAnkle: [-0.62, -51.97, -0.01], rightHip: [-88.11, -60.6, -81.77], rightKnee: [29.76, 0.0, 0.0], rightAnkle: [-0.62, 51.97, 0.01] }, -0.051, -0.006);

const KETTLEBELL_SUMO_SQUAT_PRESET: MotionClip = {
  version: 1,
  exerciseId: "kettlebell-sumo-squat",
  name: "케틀벨 스모 스쿼트",
  duration: 4,
  interpolation: "smooth",
  prop: "kettlebell",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("kettlebell-sumo-squat-0", 0, "선 자세 (다리 넓게)", SUMO_STAND),
    kf("kettlebell-sumo-squat-c1", 0.25, "내려가는 중", SUMO_C1),
    kf("kettlebell-sumo-squat-c2", 0.5, "내려가는 중", SUMO_C2),
    kf("kettlebell-sumo-squat-c3", 0.75, "내려가는 중", SUMO_C3),
    kf("kettlebell-sumo-squat-1", 1, "내려가는 중", SUMO_MID),
    kf("kettlebell-sumo-squat-c4", 1.25, "더 내려감", SUMO_C4),
    kf("kettlebell-sumo-squat-c5", 1.5, "더 내려감", SUMO_C5),
    kf("kettlebell-sumo-squat-c6", 1.75, "더 내려감", SUMO_C6),
    kf("kettlebell-sumo-squat-2", 2, "최저 (허벅지 수평 이하)", SUMO_BOTTOM),
    kf("kettlebell-sumo-squat-c7", 2.25, "올라오는 중", SUMO_C7),
    kf("kettlebell-sumo-squat-c8", 2.5, "올라오는 중", SUMO_C8),
    kf("kettlebell-sumo-squat-c9", 2.75, "올라오는 중", SUMO_C9),
    kf("kettlebell-sumo-squat-3", 3, "올라가는 중", SUMO_MID),
    kf("kettlebell-sumo-squat-c10", 3.25, "일어서는 중", SUMO_C10),
    kf("kettlebell-sumo-squat-c11", 3.5, "일어서는 중", SUMO_C11),
    kf("kettlebell-sumo-squat-c12", 3.75, "일어서는 중", SUMO_C12),
  ],
};

/* ------------------------------------------------------------------ */
/* 14) 월싯 — 벽에 등 대고 의자 앉기 (무릎 90° 유지)                       */
/* ------------------------------------------------------------------ */

// 발은 벽(뒤)에서 40cm 앞(z=0.40)에 고정 — 골반이 뒤로 빠지며 내려감(등은 벽에 붙은 채)
// 팔은 몸 옆에 편하게 내림(어깨 X −8° · 벌림 Z ±10°)
const WALL_SIT_ARM = arms([-8, 0, 10], [-8, 0, 0]);

const WALL_SIT_STAND = pose(
  {
    pelvis: [0, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    ...WALL_SIT_ARM,
    ...legs([0, 0, 0], [0, 0, 0], [0, 8, 0]),
  },
  0,
  0.4,
);

// 미끄러져 내려가는 중: 높이 −0.23m · 고관절 −59.2° · 무릎 83.3° · 발목 −24.1°(정강이가 앞으로 기울며 발바닥은 바닥)
const WALL_SIT_MID = pose(
  {
    pelvis: [0, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...WALL_SIT_ARM,
    ...legs([-59.18, 0, 0], [83.3, 0, 0], [-24.13, 8, 0]),
  },
  -0.23,
  0.22,
);

// 월싯: 높이 −0.40m · 고관절 −90°(허벅지 수평) · 무릎 90°(정강이 수직) · 등은 벽에 세로, 발바닥 평평
const WALL_SIT_HOLD = pose(
  {
    pelvis: [0, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...WALL_SIT_ARM,
    ...legs([-90, 0, 0], [90, 0, 0], [0, 8, 0]),
  },
  -0.4,
);

// 보간 접지 보정 0.3799999999999999s — 발을 같은 자리에 고정한 중간 자세
const WALL_SIT_C1 = pose({ neck: [-0.6, 0.0, 0.0], leftShoulder: [-8.0, 0.0, 10.0], leftElbow: [-8.0, 0.0, 0.0], rightShoulder: [-8.0, 0.0, -10.0], rightElbow: [-8.0, 0.0, 0.0], leftHip: [-19.54, 0.0, 0.0], leftKnee: [34.73, 0.0, 0.0], leftAnkle: [-15.19, 8.0, 0.0], rightHip: [-19.54, 0.0, 0.0], rightKnee: [34.73, 0.0, 0.0], rightAnkle: [-15.19, -8.0, 0.0] }, -0.037, 0.371);
// 보간 접지 보정 0.75s — 발을 같은 자리에 고정한 중간 자세
const WALL_SIT_C2 = pose({ neck: [-2.0, 0.0, 0.0], leftShoulder: [-8.0, 0.0, 10.0], leftElbow: [-8.0, 0.0, 0.0], rightShoulder: [-8.0, 0.0, -10.0], rightElbow: [-8.0, 0.0, 0.0], leftHip: [-37.76, 0.0, 0.0], leftKnee: [60.55, 0.0, 0.0], leftAnkle: [-22.79, 8.0, 0.0], rightHip: [-37.76, 0.0, 0.0], rightKnee: [60.55, 0.0, 0.0], rightAnkle: [-22.79, -8.0, 0.0] }, -0.115, 0.31);
// 보간 접지 보정 1.129999999999999s — 발을 같은 자리에 고정한 중간 자세
const WALL_SIT_C3 = pose({ neck: [-3.4, 0.0, 0.0], leftShoulder: [-8.0, 0.0, 10.0], leftElbow: [-8.0, 0.0, 0.0], rightShoulder: [-8.0, 0.0, -10.0], rightElbow: [-8.0, 0.0, 0.0], leftHip: [-52.93, 0.0, 0.0], leftKnee: [77.47, 0.0, 0.0], leftAnkle: [-24.54, 8.0, 0.0], rightHip: [-52.93, 0.0, 0.0], rightKnee: [77.47, 0.0, 0.0], rightAnkle: [-24.54, -8.0, 0.0] }, -0.195, 0.247);
// 보간 접지 보정 1.879999999999999s — 발을 같은 자리에 고정한 중간 자세
const WALL_SIT_C4 = pose({ neck: [-4.0, 0.0, 0.0], leftShoulder: [-8.0, 0.0, 10.0], leftElbow: [-8.0, 0.0, 0.0], rightShoulder: [-8.0, 0.0, -10.0], rightElbow: [-8.0, 0.0, 0.0], leftHip: [-64.71, 0.0, 0.0], leftKnee: [86.22, 0.0, 0.0], leftAnkle: [-21.51, 8.0, 0.0], rightHip: [-64.71, 0.0, 0.0], rightKnee: [86.22, 0.0, 0.0], rightAnkle: [-21.51, -8.0, 0.0] }, -0.257, 0.185);
// 보간 접지 보정 2.25s — 발을 같은 자리에 고정한 중간 자세
const WALL_SIT_C5 = pose({ neck: [-4.0, 0.0, 0.0], leftShoulder: [-8.0, 0.0, 10.0], leftElbow: [-8.0, 0.0, 0.0], rightShoulder: [-8.0, 0.0, -10.0], rightElbow: [-8.0, 0.0, 0.0], leftHip: [-75.94, 0.0, 0.0], leftKnee: [90.12, 0.0, 0.0], leftAnkle: [-14.18, 8.0, 0.0], rightHip: [-75.94, 0.0, 0.0], rightKnee: [90.12, 0.0, 0.0], rightAnkle: [-14.18, -8.0, 0.0] }, -0.315, 0.11);
// 보간 접지 보정 2.629999999999999s — 발을 같은 자리에 고정한 중간 자세
const WALL_SIT_C6 = pose({ neck: [-4.0, 0.0, 0.0], leftShoulder: [-8.0, 0.0, 10.0], leftElbow: [-8.0, 0.0, 0.0], rightShoulder: [-8.0, 0.0, -10.0], rightElbow: [-8.0, 0.0, 0.0], leftHip: [-86.08, 0.0, 0.0], leftKnee: [90.82, 0.0, 0.0], leftAnkle: [-4.74, 8.0, 0.0], rightHip: [-86.08, 0.0, 0.0], rightKnee: [90.82, 0.0, 0.0], rightAnkle: [-4.74, -8.0, 0.0] }, -0.374, 0.034);
// 보간 접지 보정 5.030000000000001s — 발을 같은 자리에 고정한 중간 자세
const WALL_SIT_C7 = pose({ neck: [-4.0, 0.0, 0.0], leftShoulder: [-8.0, 0.0, 10.0], leftElbow: [-8.0, 0.0, 0.0], rightShoulder: [-8.0, 0.0, -10.0], rightElbow: [-8.0, 0.0, 0.0], leftHip: [-85.77, 0.0, 0.0], leftKnee: [90.78, 0.0, 0.0], leftAnkle: [-5.01, 8.0, 0.0], rightHip: [-85.77, 0.0, 0.0], rightKnee: [90.78, 0.0, 0.0], rightAnkle: [-5.01, -8.0, 0.0] }, -0.372, 0.036);
// 보간 접지 보정 5.25s — 발을 같은 자리에 고정한 중간 자세
const WALL_SIT_C8 = pose({ neck: [-4.0, 0.0, 0.0], leftShoulder: [-8.0, 0.0, 10.0], leftElbow: [-8.0, 0.0, 0.0], rightShoulder: [-8.0, 0.0, -10.0], rightElbow: [-8.0, 0.0, 0.0], leftHip: [-75.94, 0.0, 0.0], leftKnee: [90.12, 0.0, 0.0], leftAnkle: [-14.18, 8.0, 0.0], rightHip: [-75.94, 0.0, 0.0], rightKnee: [90.12, 0.0, 0.0], rightAnkle: [-14.18, -8.0, 0.0] }, -0.315, 0.11);
// 보간 접지 보정 5.469999999999999s — 발을 같은 자리에 고정한 중간 자세
const WALL_SIT_C9 = pose({ neck: [-4.0, 0.0, 0.0], leftShoulder: [-8.0, 0.0, 10.0], leftElbow: [-8.0, 0.0, 0.0], rightShoulder: [-8.0, 0.0, -10.0], rightElbow: [-8.0, 0.0, 0.0], leftHip: [-64.9, 0.0, 0.0], leftKnee: [86.34, 0.0, 0.0], leftAnkle: [-21.44, 8.0, 0.0], rightHip: [-64.9, 0.0, 0.0], rightKnee: [86.34, 0.0, 0.0], rightAnkle: [-21.44, -8.0, 0.0] }, -0.258, 0.184);
// 보간 접지 보정 6.030000000000001s — 발을 같은 자리에 고정한 중간 자세
const WALL_SIT_C10 = pose({ neck: [-3.4, 0.0, 0.0], leftShoulder: [-8.0, 0.0, 10.0], leftElbow: [-8.0, 0.0, 0.0], rightShoulder: [-8.0, 0.0, -10.0], rightElbow: [-8.0, 0.0, 0.0], leftHip: [-52.54, 0.0, 0.0], leftKnee: [77.14, 0.0, 0.0], leftAnkle: [-24.6, 8.0, 0.0], rightHip: [-52.54, 0.0, 0.0], rightKnee: [77.14, 0.0, 0.0], rightAnkle: [-24.6, -8.0, 0.0] }, -0.193, 0.249);
// 보간 접지 보정 6.35s — 발을 같은 자리에 고정한 중간 자세
const WALL_SIT_C11 = pose({ neck: [-2.0, 0.0, 0.0], leftShoulder: [-8.0, 0.0, 10.0], leftElbow: [-8.0, 0.0, 0.0], rightShoulder: [-8.0, 0.0, -10.0], rightElbow: [-8.0, 0.0, 0.0], leftHip: [-37.76, 0.0, 0.0], leftKnee: [60.55, 0.0, 0.0], leftAnkle: [-22.79, 8.0, 0.0], rightHip: [-37.76, 0.0, 0.0], rightKnee: [60.55, 0.0, 0.0], rightAnkle: [-22.79, -8.0, 0.0] }, -0.115, 0.31);
// 보간 접지 보정 6.67s — 발을 같은 자리에 고정한 중간 자세
const WALL_SIT_C12 = pose({ neck: [-0.6, 0.0, 0.0], leftShoulder: [-8.0, 0.0, 10.0], leftElbow: [-8.0, 0.0, 0.0], rightShoulder: [-8.0, 0.0, -10.0], rightElbow: [-8.0, 0.0, 0.0], leftHip: [-19.54, 0.0, 0.0], leftKnee: [34.73, 0.0, 0.0], leftAnkle: [-15.19, 8.0, 0.0], rightHip: [-19.54, 0.0, 0.0], rightKnee: [34.73, 0.0, 0.0], rightAnkle: [-15.19, -8.0, 0.0] }, -0.037, 0.371);

const WALL_SIT_PRESET: MotionClip = {
  version: 1,
  exerciseId: "wall-sit",
  name: "월싯",
  duration: 7,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("wall-sit-0", 0, "벽에 기대 서기", WALL_SIT_STAND),
    kf("wall-sit-c1", 0.38, "미끄러져 내려가기", WALL_SIT_C1),
    kf("wall-sit-c2", 0.75, "미끄러져 내려가기", WALL_SIT_C2),
    kf("wall-sit-c3", 1.13, "미끄러져 내려가기", WALL_SIT_C3),
    kf("wall-sit-1", 1.5, "미끄러져 내려가기", WALL_SIT_MID),
    kf("wall-sit-c4", 1.88, "미끄러져 내려가기", WALL_SIT_C4),
    kf("wall-sit-c5", 2.25, "미끄러져 내려가기", WALL_SIT_C5),
    kf("wall-sit-c6", 2.63, "미끄러져 내려가기", WALL_SIT_C6),
    kf("wall-sit-2", 3, "월싯 (무릎 90°)", WALL_SIT_HOLD),
    kf("wall-sit-3", 4.8, "월싯 유지", WALL_SIT_HOLD),
    kf("wall-sit-c7", 5.03, "다시 일어서기", WALL_SIT_C7),
    kf("wall-sit-c8", 5.25, "다시 일어서기", WALL_SIT_C8),
    kf("wall-sit-c9", 5.47, "다시 일어서기", WALL_SIT_C9),
    kf("wall-sit-4", 5.7, "다시 일어서기", WALL_SIT_MID),
    kf("wall-sit-c10", 6.03, "일어서는 중", WALL_SIT_C10),
    kf("wall-sit-c11", 6.35, "일어서는 중", WALL_SIT_C11),
    kf("wall-sit-c12", 6.67, "일어서는 중", WALL_SIT_C12),
  ],
};

/* ------------------------------------------------------------------ */
/* 15) 의자 스쿼트 — 스텝박스(40cm)에 앉았다 손 없이 일어나기               */
/* ------------------------------------------------------------------ */

// 스텝박스(윗면 0.4045m)를 의자로 쓴다 — 앉으면 골반 아래(0.404m)가 박스 윗면에 살짝 닿고, 발은 박스 앞(z=0.40)에 고정
// 팔은 손을 쓰지 않고 앞으로 나란히: 어깨 X = −88° − 몸통 기울기(세계 기준 수평)
const SIT_TO_STAND_ARM = (sh: number) => arms([sh, 0, 6], [0, 0, 0]);

// 앉음: 골반 −5°(살짝 젖힘) + 허리 +5°(가슴 세움) · 높이 −0.43m(골반 중심 y=0.52 · 아래 0.404m) · 고관절 −89.3° · 무릎 95.1°
const SIT_TO_STAND_SEAT = pose(
  {
    pelvis: [-5, 0, 0],
    spine: [5, 0, 0],
    chest: [0, 0, 0],
    neck: [2, 0, 0],
    head: [0, 0, 0],
    ...SIT_TO_STAND_ARM(-83),
    ...legs([-89.25, 0, 0], [95.1, 0, 0], [-0.84, 8, 0]),
  },
  -0.43,
);

// 일어서는 중: 상체를 앞으로(골반 30°) 기울여 무게 중심을 발 위로 — 높이 −0.23m · 고관절 −92.1° · 무릎 72.6° · 골반은 앞(z=0.16)으로
const SIT_TO_STAND_RISE = pose(
  {
    pelvis: [30, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-14, 0, 0],
    head: [0, 0, 0],
    ...SIT_TO_STAND_ARM(-118),
    ...legs([-92.05, 0, 0], [72.6, 0, 0], [-10.56, 8, 0]),
  },
  -0.23,
  0.16,
);

// 일어선 자세: 완전히 편 다리(고관절·무릎 0°) · 골반은 발 위(z=0.40) · 높이 0
const SIT_TO_STAND_STAND = pose(
  {
    pelvis: [0, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    ...SIT_TO_STAND_ARM(-88),
    ...legs([0, 0, 0], [0, 0, 0], [0, 8, 0]),
  },
  0,
  0.4,
);

// 보간 접지 보정 0.33000000000000007s — 발을 같은 자리에 고정한 중간 자세
const SIT_TO_STAND_C1 = pose({ pelvis: [0.6, 0.0, 0.0], spine: [4.2, 0.0, 0.0], neck: [-0.6, 0.0, 0.0], leftShoulder: [-88.6, 0.0, 6.0], rightShoulder: [-88.6, 0.0, -6.0], leftHip: [-90.2, 0.0, 0.0], leftKnee: [93.21, 0.0, 0.0], leftAnkle: [-3.61, 8.0, 0.0], rightHip: [-90.2, 0.0, 0.0], rightKnee: [93.21, 0.0, 0.0], rightAnkle: [-3.61, -8.0, 0.0] }, -0.398, 0.026);
// 보간 접지 보정 0.6500000000000004s — 발을 같은 자리에 고정한 중간 자세
const SIT_TO_STAND_C2 = pose({ pelvis: [12.5, 0.0, 0.0], spine: [2.5, 0.0, 0.0], neck: [-6.0, 0.0, 0.0], leftShoulder: [-100.5, 0.0, 6.0], rightShoulder: [-100.5, 0.0, -6.0], leftHip: [-91.58, 0.0, 0.0], leftKnee: [87.05, 0.0, 0.0], leftAnkle: [-7.97, 8.0, 0.0], rightHip: [-91.58, 0.0, 0.0], rightKnee: [87.05, 0.0, 0.0], rightAnkle: [-7.97, -8.0, 0.0] }, -0.33, 0.08);
// 보간 접지 보정 0.9800000000000004s — 발을 같은 자리에 고정한 중간 자세
const SIT_TO_STAND_C3 = pose({ pelvis: [24.7, 0.0, 0.0], spine: [0.8, 0.0, 0.0], neck: [-11.6, 0.0, 0.0], leftShoulder: [-112.7, 0.0, 6.0], rightShoulder: [-112.7, 0.0, -6.0], leftHip: [-92.08, 0.0, 0.0], leftKnee: [77.72, 0.0, 0.0], leftAnkle: [-10.34, 8.0, 0.0], rightHip: [-92.08, 0.0, 0.0], rightKnee: [77.72, 0.0, 0.0], rightAnkle: [-10.34, -8.0, 0.0] }, -0.26, 0.136);
// 보간 접지 보정 1.63s — 발을 같은 자리에 고정한 중간 자세
const SIT_TO_STAND_C4 = pose({ pelvis: [25.2, 0.0, 0.0], neck: [-11.8, 0.0, 0.0], leftShoulder: [-113.2, 0.0, 6.0], rightShoulder: [-113.2, 0.0, -6.0], leftHip: [-80.79, 0.0, 0.0], leftKnee: [69.32, 0.0, 0.0], leftAnkle: [-13.73, 8.0, 0.0], rightHip: [-80.79, 0.0, 0.0], rightKnee: [69.32, 0.0, 0.0], rightAnkle: [-13.73, -8.0, 0.0] }, -0.193, 0.199);
// 보간 접지 보정 1.9500000000000002s — 발을 같은 자리에 고정한 중간 자세
const SIT_TO_STAND_C5 = pose({ pelvis: [15.0, 0.0, 0.0], neck: [-7.0, 0.0, 0.0], leftShoulder: [-103.0, 0.0, 6.0], rightShoulder: [-103.0, 0.0, -6.0], leftHip: [-55.22, 0.0, 0.0], leftKnee: [57.32, 0.0, 0.0], leftAnkle: [-17.1, 8.0, 0.0], rightHip: [-55.22, 0.0, 0.0], rightKnee: [57.32, 0.0, 0.0], rightAnkle: [-17.1, -8.0, 0.0] }, -0.115, 0.28);
// 보간 접지 보정 2.2799999999999994s — 발을 같은 자리에 고정한 중간 자세
const SIT_TO_STAND_C6 = pose({ pelvis: [4.6, 0.0, 0.0], neck: [-2.1, 0.0, 0.0], leftShoulder: [-92.6, 0.0, 6.0], rightShoulder: [-92.6, 0.0, -6.0], leftHip: [-24.43, 0.0, 0.0], leftKnee: [33.31, 0.0, 0.0], leftAnkle: [-13.48, 8.0, 0.0], rightHip: [-24.43, 0.0, 0.0], rightKnee: [33.31, 0.0, 0.0], rightAnkle: [-13.48, -8.0, 0.0] }, -0.035, 0.364);
// 보간 접지 보정 4.25s — 발을 같은 자리에 고정한 중간 자세
const SIT_TO_STAND_C7 = pose({ pelvis: [4.7, 0.0, 0.0], neck: [-2.2, 0.0, 0.0], leftShoulder: [-92.7, 0.0, 6.0], rightShoulder: [-92.7, 0.0, -6.0], leftHip: [-24.85, 0.0, 0.0], leftKnee: [33.77, 0.0, 0.0], leftAnkle: [-13.62, 8.0, 0.0], rightHip: [-24.85, 0.0, 0.0], rightKnee: [33.77, 0.0, 0.0], rightAnkle: [-13.62, -8.0, 0.0] }, -0.036, 0.363);
// 보간 접지 보정 4.5s — 발을 같은 자리에 고정한 중간 자세
const SIT_TO_STAND_C8 = pose({ pelvis: [15.0, 0.0, 0.0], neck: [-7.0, 0.0, 0.0], leftShoulder: [-103.0, 0.0, 6.0], rightShoulder: [-103.0, 0.0, -6.0], leftHip: [-55.22, 0.0, 0.0], leftKnee: [57.32, 0.0, 0.0], leftAnkle: [-17.1, 8.0, 0.0], rightHip: [-55.22, 0.0, 0.0], rightKnee: [57.32, 0.0, 0.0], rightAnkle: [-17.1, -8.0, 0.0] }, -0.115, 0.28);
// 보간 접지 보정 4.75s — 발을 같은 자리에 고정한 중간 자세
const SIT_TO_STAND_C9 = pose({ pelvis: [25.3, 0.0, 0.0], neck: [-11.8, 0.0, 0.0], leftShoulder: [-113.3, 0.0, 6.0], rightShoulder: [-113.3, 0.0, -6.0], leftHip: [-81.07, 0.0, 0.0], leftKnee: [69.44, 0.0, 0.0], leftAnkle: [-13.67, 8.0, 0.0], rightHip: [-81.07, 0.0, 0.0], rightKnee: [69.44, 0.0, 0.0], rightAnkle: [-13.67, -8.0, 0.0] }, -0.194, 0.198);
// 보간 접지 보정 5.25s — 발을 같은 자리에 고정한 중간 자세
const SIT_TO_STAND_C10 = pose({ pelvis: [24.5, 0.0, 0.0], spine: [0.8, 0.0, 0.0], neck: [-11.5, 0.0, 0.0], leftShoulder: [-112.5, 0.0, 6.0], rightShoulder: [-112.5, 0.0, -6.0], leftHip: [-92.06, 0.0, 0.0], leftKnee: [77.86, 0.0, 0.0], leftAnkle: [-10.3, 8.0, 0.0], rightHip: [-92.06, 0.0, 0.0], rightKnee: [77.86, 0.0, 0.0], rightAnkle: [-10.3, -8.0, 0.0] }, -0.261, 0.135);
// 보간 접지 보정 5.5s — 발을 같은 자리에 고정한 중간 자세
const SIT_TO_STAND_C11 = pose({ pelvis: [12.5, 0.0, 0.0], spine: [2.5, 0.0, 0.0], neck: [-6.0, 0.0, 0.0], leftShoulder: [-100.5, 0.0, 6.0], rightShoulder: [-100.5, 0.0, -6.0], leftHip: [-91.58, 0.0, 0.0], leftKnee: [87.05, 0.0, 0.0], leftAnkle: [-7.97, 8.0, 0.0], rightHip: [-91.58, 0.0, 0.0], rightKnee: [87.05, 0.0, 0.0], rightAnkle: [-7.97, -8.0, 0.0] }, -0.33, 0.08);
// 보간 접지 보정 5.75s — 발을 같은 자리에 고정한 중간 자세
const SIT_TO_STAND_C12 = pose({ pelvis: [0.5, 0.0, 0.0], spine: [4.2, 0.0, 0.0], neck: [-0.5, 0.0, 0.0], leftShoulder: [-88.5, 0.0, 6.0], rightShoulder: [-88.5, 0.0, -6.0], leftHip: [-90.25, 0.0, 0.0], leftKnee: [93.23, 0.0, 0.0], leftAnkle: [-3.48, 8.0, 0.0], rightHip: [-90.25, 0.0, 0.0], rightKnee: [93.23, 0.0, 0.0], rightAnkle: [-3.48, -8.0, 0.0] }, -0.399, 0.025);

const SIT_TO_STAND_PRESET: MotionClip = {
  version: 1,
  exerciseId: "sit-to-stand",
  name: "의자 스쿼트",
  duration: 6,
  interpolation: "smooth",
  prop: "step-box",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("sit-to-stand-0", 0, "의자에 앉음", SIT_TO_STAND_SEAT),
    kf("sit-to-stand-c1", 0.33, "일어서는 중", SIT_TO_STAND_C1),
    kf("sit-to-stand-c2", 0.65, "일어서는 중", SIT_TO_STAND_C2),
    kf("sit-to-stand-c3", 0.98, "일어서는 중", SIT_TO_STAND_C3),
    kf("sit-to-stand-1", 1.3, "일어서는 중", SIT_TO_STAND_RISE),
    kf("sit-to-stand-c4", 1.63, "거의 일어섬", SIT_TO_STAND_C4),
    kf("sit-to-stand-c5", 1.95, "거의 일어섬", SIT_TO_STAND_C5),
    kf("sit-to-stand-c6", 2.28, "거의 일어섬", SIT_TO_STAND_C6),
    kf("sit-to-stand-2", 2.6, "일어선 자세", SIT_TO_STAND_STAND),
    kf("sit-to-stand-3", 4, "일어선 자세 유지", SIT_TO_STAND_STAND),
    kf("sit-to-stand-c7", 4.25, "다시 앉는 중", SIT_TO_STAND_C7),
    kf("sit-to-stand-c8", 4.5, "다시 앉는 중", SIT_TO_STAND_C8),
    kf("sit-to-stand-c9", 4.75, "다시 앉는 중", SIT_TO_STAND_C9),
    kf("sit-to-stand-4", 5, "다시 앉는 중", SIT_TO_STAND_RISE),
    kf("sit-to-stand-c10", 5.25, "의자에 앉기", SIT_TO_STAND_C10),
    kf("sit-to-stand-c11", 5.5, "의자에 앉기", SIT_TO_STAND_C11),
    kf("sit-to-stand-c12", 5.75, "의자에 앉기", SIT_TO_STAND_C12),
  ],
};

/* ------------------------------------------------------------------ */
/* 16) 런지 — 왼발 앞으로 내딛고 두 무릎 90° (허리에 손)                    */
/* ------------------------------------------------------------------ */

// 허리에 손: 팔꿈치를 양옆으로 벌리고 손 중심을 골반 옆(±0.175 · y=0.99)에 얹음
const HANDS_ON_HIPS = arms([72.3, -32.5, 67.8], [-104.8, 0, 0], [-22.1, -66.5, -30]);

const LUNGE_STAND = pose(
  {
    pelvis: [0, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    ...HANDS_ON_HIPS,
  },
  0,
);

// 앞발 내딛으며 내려가는 중: 골반 16° · 높이 −0.17m · 왼(앞) 고관절 −70.3°·무릎 56.2°, 오른(뒤) 고관절 −37.4°·무릎 90.7°
//  · 앞발은 z=0.56에 평평, 뒷발은 앞꿈치로 밂(발목 +60° → 발목 y=0.189)
const LUNGE_MID_DOWN = pose(
  {
    pelvis: [16, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-8, 0, 0],
    head: [0, 0, 0],
    ...HANDS_ON_HIPS,
    leftHip: [-70.3, 0, 0],
    leftKnee: [56.2, 0, 0],
    leftAnkle: [-1.8, 0, 0],
    rightHip: [-37.4, 0, 0],
    rightKnee: [90.7, 0, 0],
    rightAnkle: [-9.3, 0, 0],
  },
  -0.17,
  0.27,
);

// 최저: 앞무릎 90°(앞 허벅지 수평·정강이 수직, 앞발목 z=0.89) · 뒷무릎 97.3°로 바닥 7.5cm 위(y=0.075) · 상체는 곧게 8°
const LUNGE_BOTTOM = pose(
  {
    pelvis: [8, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...HANDS_ON_HIPS,
    leftHip: [-97.9, 0, 0],
    leftKnee: [88.3, 0, 0],
    leftAnkle: [1.6, 0, 0],
    rightHip: [0.3, 0, 0],
    rightKnee: [97.3, 0, 0],
    rightAnkle: [-5.5, 0, 0],
  },
  -0.4,
  0.49,
);

// 앞발로 밀어 일어서는 중: 골반 10° · 높이 −0.15m · 앞 고관절 −61°·무릎 53.5°, 뒤 고관절 −15.9°·무릎 76.6°
const LUNGE_MID_UP = pose(
  {
    pelvis: [10, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...HANDS_ON_HIPS,
    leftHip: [-61, 0, 0],
    leftKnee: [53.5, 0, 0],
    leftAnkle: [-2.5, 0, 0],
    rightHip: [-15.9, 0, 0],
    rightKnee: [76.6, 0, 0],
    rightAnkle: [4.3, 0, 0],
  },
  -0.15,
  0.36,
);

// 보간 접지 보정 0.25s — 발을 같은 자리에 고정한 중간 자세
const LUNGE_C1 = pose({ pelvis: [2.5, 0.0, 0.0], neck: [-1.3, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-31.03, 0.0, 0.0], leftKnee: [41.47, 0.0, 0.0], leftAnkle: [-12.94, 0.0, 0.0], rightHip: [-24.04, 0.0, 0.0], rightKnee: [48.35, 0.0, 0.0], rightAnkle: [-11.81, 0.0, 0.0] }, -0.027, 0.042);
// 보간 접지 보정 0.5s — 발을 같은 자리에 고정한 중간 자세
const LUNGE_C2 = pose({ pelvis: [8.0, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-51.69, 0.0, 0.0], leftKnee: [61.17, 0.0, 0.0], leftAnkle: [-17.48, 0.0, 0.0], rightHip: [-34.01, 0.0, 0.0], rightKnee: [72.32, 0.0, 0.0], rightAnkle: [-16.31, 0.0, 0.0] }, -0.085, 0.135);
// 보간 접지 보정 0.75s — 발을 같은 자리에 고정한 중간 자세
const LUNGE_C3 = pose({ pelvis: [13.5, 0.0, 0.0], neck: [-6.8, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-66.24, 0.0, 0.0], leftKnee: [68.36, 0.0, 0.0], leftAnkle: [-15.62, 0.0, 0.0], rightHip: [-36.95, 0.0, 0.0], rightKnee: [85.54, 0.0, 0.0], rightAnkle: [-17.09, 0.0, 0.0] }, -0.143, 0.228);
// 보간 접지 보정 1.25s — 발을 같은 자리에 고정한 중간 자세
const LUNGE_C4 = pose({ pelvis: [14.8, 0.0, 0.0], neck: [-7.4, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-75.33, 0.0, 0.0], leftKnee: [59.0, 0.0, 0.0], leftAnkle: [1.53, 0.0, 0.0], rightHip: [-33.54, 0.0, 0.0], rightKnee: [94.73, 0.0, 0.0], rightAnkle: [-5.99, 0.0, 0.0] }, -0.206, 0.304);
// 보간 접지 보정 1.5s — 발을 같은 자리에 고정한 중간 자세
const LUNGE_C5 = pose({ pelvis: [12.0, 0.0, 0.0], neck: [-6.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-84.95, 0.0, 0.0], leftKnee: [75.93, 0.0, 0.0], leftAnkle: [-2.98, 0.0, 0.0], rightHip: [-21.3, 0.0, 0.0], rightKnee: [99.3, 0.0, 0.0], rightAnkle: [-10.0, 0.0, 0.0] }, -0.285, 0.38);
// 보간 접지 보정 1.75s — 발을 같은 자리에 고정한 중간 자세
const LUNGE_C6 = pose({ pelvis: [9.3, 0.0, 0.0], neck: [-4.6, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-93.78, 0.0, 0.0], leftKnee: [89.32, 0.0, 0.0], leftAnkle: [-4.84, 0.0, 0.0], rightHip: [-6.48, 0.0, 0.0], rightKnee: [99.08, 0.0, 0.0], rightAnkle: [-11.9, 0.0, 0.0] }, -0.364, 0.456);
// 보간 접지 보정 2.25s — 발을 같은 자리에 고정한 중간 자세
const LUNGE_C7 = pose({ pelvis: [8.3, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-92.43, 0.0, 0.0], leftKnee: [88.27, 0.0, 0.0], leftAnkle: [-4.14, 0.0, 0.0], rightHip: [-3.09, 0.0, 0.0], rightKnee: [95.82, 0.0, 0.0], rightAnkle: [-7.28, 0.0, 0.0] }, -0.361, 0.47);
// 보간 접지 보정 2.5s — 발을 같은 자리에 고정한 중간 자세
const LUNGE_C8 = pose({ pelvis: [9.0, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-80.51, 0.0, 0.0], leftKnee: [75.36, 0.0, 0.0], leftAnkle: [-3.85, 0.0, 0.0], rightHip: [-10.5, 0.0, 0.0], rightKnee: [90.77, 0.0, 0.0], rightAnkle: [-1.77, 0.0, 0.0] }, -0.275, 0.425);
// 보간 접지 보정 2.75s — 발을 같은 자리에 고정한 중간 자세
const LUNGE_C9 = pose({ pelvis: [9.7, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-67.67, 0.0, 0.0], leftKnee: [58.42, 0.0, 0.0], leftAnkle: [-0.45, 0.0, 0.0], rightHip: [-15.33, 0.0, 0.0], rightKnee: [82.32, 0.0, 0.0], rightAnkle: [4.56, 0.0, 0.0] }, -0.189, 0.38);
// 보간 접지 보정 3.25s — 발을 같은 자리에 고정한 중간 자세
const LUNGE_C10 = pose({ pelvis: [8.4, 0.0, 0.0], neck: [-3.4, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-57.96, 0.0, 0.0], leftKnee: [66.53, 0.0, 0.0], leftAnkle: [-16.97, 0.0, 0.0], rightHip: [-19.88, 0.0, 0.0], rightKnee: [77.14, 0.0, 0.0], rightAnkle: [-9.41, 0.0, 0.0] }, -0.127, 0.304);
// 보간 접지 보정 3.5s — 발을 같은 자리에 고정한 중간 자세
const LUNGE_C11 = pose({ pelvis: [5.0, 0.0, 0.0], neck: [-2.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-46.73, 0.0, 0.0], leftKnee: [59.08, 0.0, 0.0], leftAnkle: [-17.35, 0.0, 0.0], rightHip: [-25.35, 0.0, 0.0], rightKnee: [70.51, 0.0, 0.0], rightAnkle: [-12.66, 0.0, 0.0] }, -0.075, 0.18);
// 보간 접지 보정 3.75s — 발을 같은 자리에 고정한 중간 자세
const LUNGE_C12 = pose({ pelvis: [1.6, 0.0, 0.0], neck: [-0.6, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-29.5, 0.0, 0.0], leftKnee: [39.58, 0.0, 0.0], leftAnkle: [-11.68, 0.0, 0.0], rightHip: [-22.58, 0.0, 0.0], rightKnee: [50.07, 0.0, 0.0], rightAnkle: [-10.34, 0.0, 0.0] }, -0.023, 0.056);

const LUNGE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "lunge",
  name: "런지",
  duration: 4,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("lunge-0", 0, "선 자세", LUNGE_STAND),
    kf("lunge-c1", 0.25, "앞발 내딛기", LUNGE_C1),
    kf("lunge-c2", 0.5, "앞발 내딛기", LUNGE_C2),
    kf("lunge-c3", 0.75, "앞발 내딛기", LUNGE_C3),
    kf("lunge-1", 1, "앞발 내딛기", LUNGE_MID_DOWN),
    kf("lunge-c4", 1.25, "런지로 내려감", LUNGE_C4),
    kf("lunge-c5", 1.5, "런지로 내려감", LUNGE_C5),
    kf("lunge-c6", 1.75, "런지로 내려감", LUNGE_C6),
    kf("lunge-2", 2, "런지 최저 (앞무릎 90°)", LUNGE_BOTTOM),
    kf("lunge-c7", 2.25, "밀어 올라옴", LUNGE_C7),
    kf("lunge-c8", 2.5, "밀어 올라옴", LUNGE_C8),
    kf("lunge-c9", 2.75, "밀어 올라옴", LUNGE_C9),
    kf("lunge-3", 3, "밀어 일어서기", LUNGE_MID_UP),
    kf("lunge-c10", 3.25, "뒤발 앞으로", LUNGE_C10),
    kf("lunge-c11", 3.5, "뒤발 앞으로", LUNGE_C11),
    kf("lunge-c12", 3.75, "뒤발 앞으로", LUNGE_C12),
  ],
};

/* ------------------------------------------------------------------ */
/* 17) 리버스 런지 — 한 발 뒤로 내딛고 두 무릎 90° (허리에 손)               */
/* ------------------------------------------------------------------ */

const REVERSE_LUNGE_STAND = LUNGE_STAND;

// 뒷발(오른발) 내딛는 중: 골반 14° · 높이 −0.15m · 앞(왼)발 z=0에 평평 · 뒷발은 z=−0.38로 밂(발목 +60°)
const REVERSE_LUNGE_MID_DOWN = pose(
  {
    pelvis: [14, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...HANDS_ON_HIPS,
    leftHip: [-61.6, 0, 0],
    leftKnee: [64.5, 0, 0],
    leftAnkle: [-16.9, 0, 0],
    rightHip: [-38, 0, 0],
    rightKnee: [89.2, 0, 0],
    rightAnkle: [-5.2, 0, 0],
  },
  -0.15,
  -0.16,
);

// 최저: 앞무릎 89.9°(앞 정강이 수직·허벅지 수평) · 뒷무릎 113.8°로 바닥 7.5cm 위(y=0.075, z=−0.343) · 상체 8° 세움
const REVERSE_LUNGE_BOTTOM = pose(
  {
    pelvis: [8, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...HANDS_ON_HIPS,
    leftHip: [-97.9, 0, 0],
    leftKnee: [89.9, 0, 0],
    leftAnkle: [0, 0, 0],
    rightHip: [-16.3, 0, 0],
    rightKnee: [113.8, 0, 0],
    rightAnkle: [-5.5, 0, 0],
  },
  -0.4,
  -0.389,
);

// 앞발 뒤꿈치로 밀어 뒷발을 끌어오는 중: 골반 10° · 높이 −0.15m · 앞 고관절 −59.2°·무릎 62.1°, 뒷발은 z=−0.42
const REVERSE_LUNGE_MID_UP = pose(
  {
    pelvis: [10, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...HANDS_ON_HIPS,
    leftHip: [-59.2, 0, 0],
    leftKnee: [62.1, 0, 0],
    leftAnkle: [-12.9, 0, 0],
    rightHip: [-33.4, 0, 0],
    rightKnee: [89.3, 0, 0],
    rightAnkle: [9.1, 0, 0],
  },
  -0.15,
  -0.2,
);

// 보간 접지 보정 0.25s — 발을 같은 자리에 고정한 중간 자세
const REVERSE_LUNGE_C1 = pose({ pelvis: [2.2, 0.0, 0.0], neck: [-0.6, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-17.87, 0.0, 0.0], leftKnee: [27.2, 0.0, 0.0], leftAnkle: [-11.53, 0.0, 0.0], rightHip: [-23.48, 0.0, 0.0], rightKnee: [53.31, 0.0, 0.0], rightAnkle: [-17.03, 0.0, 0.0] }, -0.023, -0.025);
// 보간 접지 보정 0.5s — 발을 같은 자리에 고정한 중간 자세
const REVERSE_LUNGE_C2 = pose({ pelvis: [7.0, 0.0, 0.0], neck: [-2.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-38.0, 0.0, 0.0], leftKnee: [47.9, 0.0, 0.0], leftAnkle: [-16.9, 0.0, 0.0], rightHip: [-36.52, 0.0, 0.0], rightKnee: [77.54, 0.0, 0.0], rightAnkle: [-18.02, 0.0, 0.0] }, -0.075, -0.08);
// 보간 접지 보정 0.75s — 발을 같은 자리에 고정한 중간 자세
const REVERSE_LUNGE_C3 = pose({ pelvis: [11.8, 0.0, 0.0], neck: [-3.4, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-54.64, 0.0, 0.0], leftKnee: [60.39, 0.0, 0.0], leftAnkle: [-17.55, 0.0, 0.0], rightHip: [-43.22, 0.0, 0.0], rightKnee: [90.23, 0.0, 0.0], rightAnkle: [-13.81, 0.0, 0.0] }, -0.127, -0.135);
// 보간 접지 보정 1.25s — 발을 같은 자리에 고정한 중간 자세
const REVERSE_LUNGE_C4 = pose({ pelvis: [13.1, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-68.09, 0.0, 0.0], leftKnee: [71.47, 0.0, 0.0], leftAnkle: [-16.48, 0.0, 0.0], rightHip: [-32.15, 0.0, 0.0], rightKnee: [92.49, 0.0, 0.0], rightAnkle: [-3.44, 0.0, 0.0] }, -0.189, -0.196);
// 보간 접지 보정 1.5s — 발을 같은 자리에 고정한 중간 자세
const REVERSE_LUNGE_C5 = pose({ pelvis: [11.0, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-81.15, 0.0, 0.0], leftKnee: [82.56, 0.0, 0.0], leftAnkle: [-12.41, 0.0, 0.0], rightHip: [-30.77, 0.0, 0.0], rightKnee: [105.75, 0.0, 0.0], rightAnkle: [-5.98, 0.0, 0.0] }, -0.275, -0.275);
// 보간 접지 보정 1.75s — 발을 같은 자리에 고정한 중간 자세
const REVERSE_LUNGE_C6 = pose({ pelvis: [8.9, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-92.98, 0.0, 0.0], leftKnee: [88.74, 0.0, 0.0], leftAnkle: [-4.66, 0.0, 0.0], rightHip: [-26.29, 0.0, 0.0], rightKnee: [116.27, 0.0, 0.0], rightAnkle: [-8.88, 0.0, 0.0] }, -0.361, -0.353);
// 보간 접지 보정 2.25s — 발을 같은 자리에 고정한 중간 자세
const REVERSE_LUNGE_C7 = pose({ pelvis: [8.3, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-92.45, 0.0, 0.0], leftKnee: [88.07, 0.0, 0.0], leftAnkle: [-3.92, 0.0, 0.0], rightHip: [-24.98, 0.0, 0.0], rightKnee: [115.5, 0.0, 0.0], rightAnkle: [-5.07, 0.0, 0.0] }, -0.361, -0.359);
// 보간 접지 보정 2.5s — 발을 같은 자리에 고정한 중간 자세
const REVERSE_LUNGE_C8 = pose({ pelvis: [9.0, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-79.68, 0.0, 0.0], leftKnee: [80.9, 0.0, 0.0], leftAnkle: [-10.22, 0.0, 0.0], rightHip: [-28.21, 0.0, 0.0], rightKnee: [105.3, 0.0, 0.0], rightAnkle: [1.41, 0.0, 0.0] }, -0.275, -0.294);
// 보간 접지 보정 2.75s — 발을 같은 자리에 고정한 중간 자세
const REVERSE_LUNGE_C9 = pose({ pelvis: [9.7, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-65.95, 0.0, 0.0], leftKnee: [69.12, 0.0, 0.0], leftAnkle: [-12.87, 0.0, 0.0], rightHip: [-28.74, 0.0, 0.0], rightKnee: [92.78, 0.0, 0.0], rightAnkle: [7.51, 0.0, 0.0] }, -0.189, -0.23);
// 보간 접지 보정 3.25s — 발을 같은 자리에 고정한 중간 자세
const REVERSE_LUNGE_C10 = pose({ pelvis: [8.4, 0.0, 0.0], neck: [-3.4, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-52.71, 0.0, 0.0], leftKnee: [58.6, 0.0, 0.0], leftAnkle: [-14.29, 0.0, 0.0], rightHip: [-41.65, 0.0, 0.0], rightKnee: [95.38, 0.0, 0.0], rightAnkle: [-5.88, 0.0, 0.0] }, -0.127, -0.169);
// 보간 접지 보정 3.5s — 발을 같은 자리에 고정한 중간 자세
const REVERSE_LUNGE_C11 = pose({ pelvis: [5.0, 0.0, 0.0], neck: [-2.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-36.98, 0.0, 0.0], leftKnee: [47.18, 0.0, 0.0], leftAnkle: [-15.2, 0.0, 0.0], rightHip: [-37.39, 0.0, 0.0], rightKnee: [84.88, 0.0, 0.0], rightAnkle: [-14.99, 0.0, 0.0] }, -0.075, -0.1);
// 보간 접지 보정 3.75s — 발을 같은 자리에 고정한 중간 자세
const REVERSE_LUNGE_C12 = pose({ pelvis: [1.6, 0.0, 0.0], neck: [-0.6, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-17.6, 0.0, 0.0], leftKnee: [27.1, 0.0, 0.0], leftAnkle: [-11.1, 0.0, 0.0], rightHip: [-25.84, 0.0, 0.0], rightKnee: [60.4, 0.0, 0.0], rightAnkle: [-17.41, 0.0, 0.0] }, -0.023, -0.031);

const REVERSE_LUNGE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "reverse-lunge",
  name: "리버스 런지",
  duration: 4,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("reverse-lunge-0", 0, "선 자세", REVERSE_LUNGE_STAND),
    kf("reverse-lunge-c1", 0.25, "뒷발 내딛기", REVERSE_LUNGE_C1),
    kf("reverse-lunge-c2", 0.5, "뒷발 내딛기", REVERSE_LUNGE_C2),
    kf("reverse-lunge-c3", 0.75, "뒷발 내딛기", REVERSE_LUNGE_C3),
    kf("reverse-lunge-1", 1, "뒷발 내딛기", REVERSE_LUNGE_MID_DOWN),
    kf("reverse-lunge-c4", 1.25, "런지로 내려감", REVERSE_LUNGE_C4),
    kf("reverse-lunge-c5", 1.5, "런지로 내려감", REVERSE_LUNGE_C5),
    kf("reverse-lunge-c6", 1.75, "런지로 내려감", REVERSE_LUNGE_C6),
    kf("reverse-lunge-2", 2, "최저 (앞무릎 90°)", REVERSE_LUNGE_BOTTOM),
    kf("reverse-lunge-c7", 2.25, "밀어 올라옴", REVERSE_LUNGE_C7),
    kf("reverse-lunge-c8", 2.5, "밀어 올라옴", REVERSE_LUNGE_C8),
    kf("reverse-lunge-c9", 2.75, "밀어 올라옴", REVERSE_LUNGE_C9),
    kf("reverse-lunge-3", 3, "밀어 복귀", REVERSE_LUNGE_MID_UP),
    kf("reverse-lunge-c10", 3.25, "뒷발 끌어옴", REVERSE_LUNGE_C10),
    kf("reverse-lunge-c11", 3.5, "뒷발 끌어옴", REVERSE_LUNGE_C11),
    kf("reverse-lunge-c12", 3.75, "뒷발 끌어옴", REVERSE_LUNGE_C12),
  ],
};

/* ------------------------------------------------------------------ */
/* 18) 불가리안 스쿼트 — 플랫 벤치에 뒷발 올리고 앞 다리로 앉기              */
/* ------------------------------------------------------------------ */

// 플랫 벤치(윗면 0.424m · 앞 가장자리 z=−0.11)에 오른발을 올린다 — 오른 발목 y=0.495m · z=−0.24
// 왼(앞)발은 바닥 z=0.46에 평평 — 모든 키프레임에서 두 발 위치 고정
const BULGARIAN_TOP = pose(
  {
    pelvis: [5, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...HANDS_ON_HIPS,
    leftHip: [-21.4, 0, 0],
    leftKnee: [23.9, 0, 0],
    leftAnkle: [-7.6, 0, 0],
    rightHip: [32.2, 0, 0],
    rightKnee: [47.6, 0, 0],
    rightAnkle: [-84.8, 0, 0],
  },
  -0.02,
  0.407,
);

// 내려가는 중: 골반 7° · 높이 −0.21m · 앞 고관절 −65.9°·무릎 75.2°, 뒤 고관절 12.1°·무릎 102.9°(뒷무릎 y=0.283)
const BULGARIAN_MID = pose(
  {
    pelvis: [7, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...HANDS_ON_HIPS,
    leftHip: [-65.9, 0, 0],
    leftKnee: [75.2, 0, 0],
    leftAnkle: [-16.4, 0, 0],
    rightHip: [12.1, 0, 0],
    rightKnee: [102.9, 0, 0],
    rightAnkle: [-122, 0, 0],
  },
  -0.21,
  0.24,
);

// 최저: 상체 세로(8°) · 앞무릎 89.9°(허벅지 수평·정강이 수직) · 뒷무릎 135.8°로 바닥 11.3cm 위(y=0.113 · 벤치 앞 가장자리 밖 z=−0.12)
const BULGARIAN_BOTTOM = pose(
  {
    pelvis: [8, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...HANDS_ON_HIPS,
    leftHip: [-97.9, 0, 0],
    leftKnee: [89.9, 0, 0],
    leftAnkle: [0, 0, 0],
    rightHip: [18.7, 0, 0],
    rightKnee: [135.8, 0, 0],
    rightAnkle: [-162.5, 0, 0],
  },
  -0.4,
  0.071,
);

// 보간 접지 보정 0.25s — 발을 같은 자리에 고정한 중간 자세
const BULGARIAN_C1 = pose({ pelvis: [5.3, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-31.11, 0.0, 0.0], leftKnee: [38.49, 0.0, 0.0], leftAnkle: [-12.68, 0.0, 0.0], rightHip: [27.01, 0.0, 0.0], rightKnee: [59.51, 0.0, 0.0], rightAnkle: [-91.82, 0.0, 0.0] }, -0.05, 0.381);
// 보간 접지 보정 0.5s — 발을 같은 자리에 고정한 중간 자세
const BULGARIAN_C2 = pose({ pelvis: [6.0, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-46.78, 0.0, 0.0], leftKnee: [57.77, 0.0, 0.0], leftAnkle: [-16.99, 0.0, 0.0], rightHip: [18.98, 0.0, 0.0], rightKnee: [79.82, 0.0, 0.0], rightAnkle: [-104.8, 0.0, 0.0] }, -0.115, 0.324);
// 보간 접지 보정 0.75s — 발을 같은 자리에 고정한 중간 자세
const BULGARIAN_C3 = pose({ pelvis: [6.7, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-60.13, 0.0, 0.0], leftKnee: [70.58, 0.0, 0.0], leftAnkle: [-17.15, 0.0, 0.0], rightHip: [13.66, 0.0, 0.0], rightKnee: [96.3, 0.0, 0.0], rightAnkle: [-116.66, 0.0, 0.0] }, -0.18, 0.266);
// 보간 접지 보정 1.25s — 발을 같은 자리에 고정한 중간 자세
const BULGARIAN_C4 = pose({ pelvis: [7.2, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-71.35, 0.0, 0.0], leftKnee: [79.21, 0.0, 0.0], leftAnkle: [-15.06, 0.0, 0.0], rightHip: [11.28, 0.0, 0.0], rightKnee: [109.06, 0.0, 0.0], rightAnkle: [-127.54, 0.0, 0.0] }, -0.24, 0.214);
// 보간 접지 보정 1.5s — 발을 같은 자리에 고정한 중간 자세
const BULGARIAN_C5 = pose({ pelvis: [7.5, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-82.71, 0.0, 0.0], leftKnee: [85.48, 0.0, 0.0], leftAnkle: [-10.27, 0.0, 0.0], rightHip: [11.34, 0.0, 0.0], rightKnee: [121.49, 0.0, 0.0], rightAnkle: [-140.33, 0.0, 0.0] }, -0.305, 0.155);
// 보간 접지 보정 1.75s — 발을 같은 자리에 고정한 중간 자세
const BULGARIAN_C6 = pose({ pelvis: [7.8, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-93.28, 0.0, 0.0], leftKnee: [89.05, 0.0, 0.0], leftAnkle: [-3.57, 0.0, 0.0], rightHip: [15.25, 0.0, 0.0], rightKnee: [131.88, 0.0, 0.0], rightAnkle: [-154.93, 0.0, 0.0] }, -0.37, 0.097);
// 보간 접지 보정 2.3s — 발을 같은 자리에 고정한 중간 자세
const BULGARIAN_C7 = pose({ pelvis: [7.5, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-88.51, 0.0, 0.0], leftKnee: [87.85, 0.0, 0.0], leftAnkle: [-6.84, 0.0, 0.0], rightHip: [13.17, 0.0, 0.0], rightKnee: [127.43, 0.0, 0.0], rightAnkle: [-148.1, 0.0, 0.0] }, -0.341, 0.123);
// 보간 접지 보정 2.5999999999999996s — 발을 같은 자리에 고정한 중간 자세
const BULGARIAN_C8 = pose({ pelvis: [6.5, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-65.4, 0.0, 0.0], leftKnee: [75.22, 0.0, 0.0], leftAnkle: [-16.32, 0.0, 0.0], rightHip: [12.62, 0.0, 0.0], rightKnee: [102.96, 0.0, 0.0], rightAnkle: [-122.08, 0.0, 0.0] }, -0.21, 0.239);
// 보간 접지 보정 2.9000000000000004s — 발을 같은 자리에 고정한 중간 자세
const BULGARIAN_C9 = pose({ pelvis: [5.5, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-38.5, 0.0, 0.0], leftKnee: [48.25, 0.0, 0.0], leftAnkle: [-15.25, 0.0, 0.0], rightHip: [23.04, 0.0, 0.0], rightKnee: [69.36, 0.0, 0.0], rightAnkle: [-97.9, 0.0, 0.0] }, -0.079, 0.355);

const BULGARIAN_SPLIT_SQUAT_PRESET: MotionClip = {
  version: 1,
  exerciseId: "bulgarian-split-squat",
  name: "불가리안 스쿼트",
  duration: 4,
  interpolation: "smooth",
  prop: "flat-bench",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("bulgarian-split-squat-0", 0, "벤치에 뒷발 올리고 서기", BULGARIAN_TOP),
    kf("bulgarian-split-squat-c1", 0.25, "내려가는 중", BULGARIAN_C1),
    kf("bulgarian-split-squat-c2", 0.5, "내려가는 중", BULGARIAN_C2),
    kf("bulgarian-split-squat-c3", 0.75, "내려가는 중", BULGARIAN_C3),
    kf("bulgarian-split-squat-1", 1, "내려가는 중", BULGARIAN_MID),
    kf("bulgarian-split-squat-c4", 1.25, "더 내려감", BULGARIAN_C4),
    kf("bulgarian-split-squat-c5", 1.5, "더 내려감", BULGARIAN_C5),
    kf("bulgarian-split-squat-c6", 1.75, "더 내려감", BULGARIAN_C6),
    kf("bulgarian-split-squat-2", 2, "최저 (앞무릎 90°)", BULGARIAN_BOTTOM),
    kf("bulgarian-split-squat-c7", 2.3, "올라오는 중", BULGARIAN_C7),
    kf("bulgarian-split-squat-c8", 2.6, "올라오는 중", BULGARIAN_C8),
    kf("bulgarian-split-squat-c9", 2.9, "올라오는 중", BULGARIAN_C9),
    kf("bulgarian-split-squat-3", 3.2, "올라오기", BULGARIAN_TOP),
  ],
};

/* ------------------------------------------------------------------ */
/* 19) 스플릿 스쿼트 — 한 발 앞뒤 스플릿 자세로 수직으로 앉기                 */
/* ------------------------------------------------------------------ */

// 두 발 모두 바닥: 왼발 앞 z=0.40 평평 · 오른발 뒤 z=−0.25 앞꿈치로 섬(발목 +90° → 발목 y=0.19)
const SPLIT_SQUAT_TOP = pose(
  {
    pelvis: [4, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...HANDS_ON_HIPS,
    leftHip: [-31.5, 0, 0],
    leftKnee: [18.7, 0, 0],
    leftAnkle: [8.8, 0, 0],
    rightHip: [8.1, 0, 0],
    rightKnee: [41.2, 0, 0],
    rightAnkle: [36.7, 0, 0],
  },
  -0.05,
  0.16,
);

// 내려가는 중: 골반 6° · 높이 −0.21m · 앞 고관절 −67.5°·무릎 64.8°, 뒤 고관절 −16.2°·무릎 89.1°
const SPLIT_SQUAT_MID = pose(
  {
    pelvis: [6, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...HANDS_ON_HIPS,
    leftHip: [-67.5, 0, 0],
    leftKnee: [64.8, 0, 0],
    leftAnkle: [-3.3, 0, 0],
    rightHip: [-16.2, 0, 0],
    rightKnee: [89.1, 0, 0],
    rightAnkle: [11.1, 0, 0],
  },
  -0.21,
  0.08,
);

// 최저: 상체 세로(8°) · 앞무릎 89°(앞 허벅지 수평·정강이 수직) · 뒷무릎 124.6°로 바닥 9.8cm 위(y=0.098)
const SPLIT_SQUAT_BOTTOM = pose(
  {
    pelvis: [8, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...HANDS_ON_HIPS,
    leftHip: [-97.9, 0, 0],
    leftKnee: [89, 0, 0],
    leftAnkle: [0.9, 0, 0],
    rightHip: [-29.3, 0, 0],
    rightKnee: [124.6, 0, 0],
    rightAnkle: [-13.3, 0, 0],
  },
  -0.4,
  0.005,
);

// 보간 접지 보정 0.25s — 발을 같은 자리에 고정한 중간 자세
const SPLIT_SQUAT_C1 = pose({ pelvis: [4.3, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-39.67, 0.0, 0.0], leftKnee: [31.43, 0.0, 0.0], leftAnkle: [3.94, 0.0, 0.0], rightHip: [2.81, 0.0, 0.0], rightKnee: [51.51, 0.0, 0.0], rightAnkle: [31.38, 0.0, 0.0] }, -0.075, 0.147);
// 보간 접지 보정 0.5s — 발을 같은 자리에 고정한 중간 자세
const SPLIT_SQUAT_C2 = pose({ pelvis: [5.0, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-52.47, 0.0, 0.0], leftKnee: [48.59, 0.0, 0.0], leftAnkle: [-1.12, 0.0, 0.0], rightHip: [-6.09, 0.0, 0.0], rightKnee: [69.01, 0.0, 0.0], rightAnkle: [22.08, 0.0, 0.0] }, -0.13, 0.12);
// 보간 접지 보정 0.75s — 발을 같은 자리에 고정한 중간 자세
const SPLIT_SQUAT_C3 = pose({ pelvis: [5.7, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-63.03, 0.0, 0.0], leftKnee: [60.31, 0.0, 0.0], leftAnkle: [-2.98, 0.0, 0.0], rightHip: [-13.39, 0.0, 0.0], rightKnee: [83.36, 0.0, 0.0], rightAnkle: [14.33, 0.0, 0.0] }, -0.185, 0.092);
// 보간 접지 보정 1.25s — 발을 같은 자리에 고정한 중간 자세
const SPLIT_SQUAT_C4 = pose({ pelvis: [6.3, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-72.52, 0.0, 0.0], leftKnee: [69.84, 0.0, 0.0], leftAnkle: [-3.62, 0.0, 0.0], rightHip: [-18.95, 0.0, 0.0], rightKnee: [95.44, 0.0, 0.0], rightAnkle: [7.21, 0.0, 0.0] }, -0.24, 0.068);
// 보간 접지 보정 1.5s — 발을 같은 자리에 고정한 중간 자세
const SPLIT_SQUAT_C5 = pose({ pelvis: [7.0, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-83.09, 0.0, 0.0], leftKnee: [79.17, 0.0, 0.0], leftAnkle: [-3.08, 0.0, 0.0], rightHip: [-23.96, 0.0, 0.0], rightKnee: [107.96, 0.0, 0.0], rightAnkle: [-1.0, 0.0, 0.0] }, -0.305, 0.043);
// 보간 접지 보정 1.75s — 발을 같은 자리에 고정한 중간 자세
const SPLIT_SQUAT_C6 = pose({ pelvis: [7.7, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-93.29, 0.0, 0.0], leftKnee: [86.32, 0.0, 0.0], leftAnkle: [-0.73, 0.0, 0.0], rightHip: [-27.95, 0.0, 0.0], rightKnee: [119.54, 0.0, 0.0], rightAnkle: [-9.29, 0.0, 0.0] }, -0.37, 0.017);
// 보간 접지 보정 2.3s — 발을 같은 자리에 고정한 중간 자세
const SPLIT_SQUAT_C7 = pose({ pelvis: [7.4, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-89.36, 0.0, 0.0], leftKnee: [84.08, 0.0, 0.0], leftAnkle: [-2.12, 0.0, 0.0], rightHip: [-26.21, 0.0, 0.0], rightKnee: [114.98, 0.0, 0.0], rightAnkle: [-6.17, 0.0, 0.0] }, -0.345, 0.029);
// 보간 접지 보정 2.5999999999999996s — 발을 같은 자리에 고정한 중간 자세
const SPLIT_SQUAT_C8 = pose({ pelvis: [6.0, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-69.78, 0.0, 0.0], leftKnee: [68.44, 0.0, 0.0], leftAnkle: [-4.66, 0.0, 0.0], rightHip: [-16.3, 0.0, 0.0], rightKnee: [91.4, 0.0, 0.0], rightAnkle: [8.9, 0.0, 0.0] }, -0.225, 0.082);
// 보간 접지 보정 2.9000000000000004s — 발을 같은 자리에 고정한 중간 자세
const SPLIT_SQUAT_C9 = pose({ pelvis: [4.6, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [72.3, -32.5, 67.8], leftElbow: [-104.8, 0.0, 0.0], leftWrist: [-22.1, -66.5, -30.0], rightShoulder: [72.3, 32.5, -67.8], rightElbow: [-104.8, 0.0, 0.0], rightWrist: [-22.1, 66.5, 30.0], leftHip: [-47.03, 0.0, 0.0], leftKnee: [42.35, 0.0, 0.0], leftAnkle: [0.08, 0.0, 0.0], rightHip: [-1.69, 0.0, 0.0], rightKnee: [61.02, 0.0, 0.0], rightAnkle: [26.07, 0.0, 0.0] }, -0.105, 0.136);

const SPLIT_SQUAT_PRESET: MotionClip = {
  version: 1,
  exerciseId: "split-squat",
  name: "스플릿 스쿼트",
  duration: 4,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("split-squat-0", 0, "스플릿 자세", SPLIT_SQUAT_TOP),
    kf("split-squat-c1", 0.25, "내려가는 중", SPLIT_SQUAT_C1),
    kf("split-squat-c2", 0.5, "내려가는 중", SPLIT_SQUAT_C2),
    kf("split-squat-c3", 0.75, "내려가는 중", SPLIT_SQUAT_C3),
    kf("split-squat-1", 1, "내려가는 중", SPLIT_SQUAT_MID),
    kf("split-squat-c4", 1.25, "더 내려감", SPLIT_SQUAT_C4),
    kf("split-squat-c5", 1.5, "더 내려감", SPLIT_SQUAT_C5),
    kf("split-squat-c6", 1.75, "더 내려감", SPLIT_SQUAT_C6),
    kf("split-squat-2", 2, "최저 (앞무릎 90°)", SPLIT_SQUAT_BOTTOM),
    kf("split-squat-c7", 2.3, "올라오는 중", SPLIT_SQUAT_C7),
    kf("split-squat-c8", 2.6, "올라오는 중", SPLIT_SQUAT_C8),
    kf("split-squat-c9", 2.9, "올라오는 중", SPLIT_SQUAT_C9),
    kf("split-squat-3", 3.2, "올라오기", SPLIT_SQUAT_TOP),
  ],
};

/* ------------------------------------------------------------------ */
/* 20) 덤벨 리버스 런지 — 덤벨을 양손에 들고 뒤로 내딛기                    */
/* ------------------------------------------------------------------ */

// 양손에 덤벨을 들고 팔은 몸 옆에 자연스럽게 내림(어깨 0° · 벌림 Z ±10° · 팔꿈치 −6° → 덤벨이 허벅지 바깥으로 수직 낙하)
const DUMBBELL_ARMS = arms([0, 0, 10], [-6, 0, 0]);

const DB_REVERSE_STAND = pose(
  {
    pelvis: [0, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    ...DUMBBELL_ARMS,
  },
  0,
);

const DB_REVERSE_MID_DOWN = pose(
  {
    pelvis: [14, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...DUMBBELL_ARMS,
    leftHip: [-61.6, 0, 0],
    leftKnee: [64.5, 0, 0],
    leftAnkle: [-16.9, 0, 0],
    rightHip: [-38, 0, 0],
    rightKnee: [89.2, 0, 0],
    rightAnkle: [-5.2, 0, 0],
  },
  -0.15,
  -0.16,
);

const DB_REVERSE_BOTTOM = pose(
  {
    pelvis: [8, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...DUMBBELL_ARMS,
    leftHip: [-97.9, 0, 0],
    leftKnee: [89.9, 0, 0],
    leftAnkle: [0, 0, 0],
    rightHip: [-16.3, 0, 0],
    rightKnee: [113.8, 0, 0],
    rightAnkle: [-5.5, 0, 0],
  },
  -0.4,
  -0.389,
);

const DB_REVERSE_MID_UP = pose(
  {
    pelvis: [10, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...DUMBBELL_ARMS,
    leftHip: [-59.2, 0, 0],
    leftKnee: [62.1, 0, 0],
    leftAnkle: [-12.9, 0, 0],
    rightHip: [-33.4, 0, 0],
    rightKnee: [89.3, 0, 0],
    rightAnkle: [9.1, 0, 0],
  },
  -0.15,
  -0.2,
);

// 보간 접지 보정 0.25s — 발을 같은 자리에 고정한 중간 자세
const DB_REVERSE_C1 = pose({ pelvis: [2.2, 0.0, 0.0], neck: [-0.6, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-17.87, 0.0, 0.0], leftKnee: [27.2, 0.0, 0.0], leftAnkle: [-11.53, 0.0, 0.0], rightHip: [-23.48, 0.0, 0.0], rightKnee: [53.31, 0.0, 0.0], rightAnkle: [-17.03, 0.0, 0.0] }, -0.023, -0.025);
// 보간 접지 보정 0.5s — 발을 같은 자리에 고정한 중간 자세
const DB_REVERSE_C2 = pose({ pelvis: [7.0, 0.0, 0.0], neck: [-2.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-38.0, 0.0, 0.0], leftKnee: [47.9, 0.0, 0.0], leftAnkle: [-16.9, 0.0, 0.0], rightHip: [-36.52, 0.0, 0.0], rightKnee: [77.54, 0.0, 0.0], rightAnkle: [-18.02, 0.0, 0.0] }, -0.075, -0.08);
// 보간 접지 보정 0.75s — 발을 같은 자리에 고정한 중간 자세
const DB_REVERSE_C3 = pose({ pelvis: [11.8, 0.0, 0.0], neck: [-3.4, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-54.64, 0.0, 0.0], leftKnee: [60.39, 0.0, 0.0], leftAnkle: [-17.55, 0.0, 0.0], rightHip: [-43.22, 0.0, 0.0], rightKnee: [90.23, 0.0, 0.0], rightAnkle: [-13.81, 0.0, 0.0] }, -0.127, -0.135);
// 보간 접지 보정 1.25s — 발을 같은 자리에 고정한 중간 자세
const DB_REVERSE_C4 = pose({ pelvis: [13.1, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-68.09, 0.0, 0.0], leftKnee: [71.47, 0.0, 0.0], leftAnkle: [-16.48, 0.0, 0.0], rightHip: [-32.15, 0.0, 0.0], rightKnee: [92.49, 0.0, 0.0], rightAnkle: [-3.44, 0.0, 0.0] }, -0.189, -0.196);
// 보간 접지 보정 1.5s — 발을 같은 자리에 고정한 중간 자세
const DB_REVERSE_C5 = pose({ pelvis: [11.0, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-81.15, 0.0, 0.0], leftKnee: [82.56, 0.0, 0.0], leftAnkle: [-12.41, 0.0, 0.0], rightHip: [-30.77, 0.0, 0.0], rightKnee: [105.75, 0.0, 0.0], rightAnkle: [-5.98, 0.0, 0.0] }, -0.275, -0.275);
// 보간 접지 보정 1.75s — 발을 같은 자리에 고정한 중간 자세
const DB_REVERSE_C6 = pose({ pelvis: [8.9, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-92.98, 0.0, 0.0], leftKnee: [88.74, 0.0, 0.0], leftAnkle: [-4.66, 0.0, 0.0], rightHip: [-26.29, 0.0, 0.0], rightKnee: [116.27, 0.0, 0.0], rightAnkle: [-8.88, 0.0, 0.0] }, -0.361, -0.353);
// 보간 접지 보정 2.25s — 발을 같은 자리에 고정한 중간 자세
const DB_REVERSE_C7 = pose({ pelvis: [8.3, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-92.45, 0.0, 0.0], leftKnee: [88.07, 0.0, 0.0], leftAnkle: [-3.92, 0.0, 0.0], rightHip: [-24.98, 0.0, 0.0], rightKnee: [115.5, 0.0, 0.0], rightAnkle: [-5.07, 0.0, 0.0] }, -0.361, -0.359);
// 보간 접지 보정 2.5s — 발을 같은 자리에 고정한 중간 자세
const DB_REVERSE_C8 = pose({ pelvis: [9.0, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-79.68, 0.0, 0.0], leftKnee: [80.9, 0.0, 0.0], leftAnkle: [-10.22, 0.0, 0.0], rightHip: [-28.21, 0.0, 0.0], rightKnee: [105.3, 0.0, 0.0], rightAnkle: [1.41, 0.0, 0.0] }, -0.275, -0.294);
// 보간 접지 보정 2.75s — 발을 같은 자리에 고정한 중간 자세
const DB_REVERSE_C9 = pose({ pelvis: [9.7, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-65.95, 0.0, 0.0], leftKnee: [69.12, 0.0, 0.0], leftAnkle: [-12.87, 0.0, 0.0], rightHip: [-28.74, 0.0, 0.0], rightKnee: [92.78, 0.0, 0.0], rightAnkle: [7.51, 0.0, 0.0] }, -0.189, -0.23);
// 보간 접지 보정 3.25s — 발을 같은 자리에 고정한 중간 자세
const DB_REVERSE_C10 = pose({ pelvis: [8.4, 0.0, 0.0], neck: [-3.4, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-52.71, 0.0, 0.0], leftKnee: [58.6, 0.0, 0.0], leftAnkle: [-14.29, 0.0, 0.0], rightHip: [-41.65, 0.0, 0.0], rightKnee: [95.38, 0.0, 0.0], rightAnkle: [-5.88, 0.0, 0.0] }, -0.127, -0.169);
// 보간 접지 보정 3.5s — 발을 같은 자리에 고정한 중간 자세
const DB_REVERSE_C11 = pose({ pelvis: [5.0, 0.0, 0.0], neck: [-2.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-36.98, 0.0, 0.0], leftKnee: [47.18, 0.0, 0.0], leftAnkle: [-15.2, 0.0, 0.0], rightHip: [-37.39, 0.0, 0.0], rightKnee: [84.88, 0.0, 0.0], rightAnkle: [-14.99, 0.0, 0.0] }, -0.075, -0.1);
// 보간 접지 보정 3.75s — 발을 같은 자리에 고정한 중간 자세
const DB_REVERSE_C12 = pose({ pelvis: [1.6, 0.0, 0.0], neck: [-0.6, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-17.6, 0.0, 0.0], leftKnee: [27.1, 0.0, 0.0], leftAnkle: [-11.1, 0.0, 0.0], rightHip: [-25.84, 0.0, 0.0], rightKnee: [60.4, 0.0, 0.0], rightAnkle: [-17.41, 0.0, 0.0] }, -0.023, -0.031);

const DUMBBELL_REVERSE_LUNGE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "dumbbell-reverse-lunge",
  name: "덤벨 리버스 런지",
  duration: 4,
  interpolation: "smooth",
  prop: "dumbbells",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("dumbbell-reverse-lunge-0", 0, "선 자세 (덤벨 들고)", DB_REVERSE_STAND),
    kf("dumbbell-reverse-lunge-c1", 0.25, "뒷발 내딛기", DB_REVERSE_C1),
    kf("dumbbell-reverse-lunge-c2", 0.5, "뒷발 내딛기", DB_REVERSE_C2),
    kf("dumbbell-reverse-lunge-c3", 0.75, "뒷발 내딛기", DB_REVERSE_C3),
    kf("dumbbell-reverse-lunge-1", 1, "뒷발 내딛기", DB_REVERSE_MID_DOWN),
    kf("dumbbell-reverse-lunge-c4", 1.25, "런지로 내려감", DB_REVERSE_C4),
    kf("dumbbell-reverse-lunge-c5", 1.5, "런지로 내려감", DB_REVERSE_C5),
    kf("dumbbell-reverse-lunge-c6", 1.75, "런지로 내려감", DB_REVERSE_C6),
    kf("dumbbell-reverse-lunge-2", 2, "최저 (앞무릎 90°)", DB_REVERSE_BOTTOM),
    kf("dumbbell-reverse-lunge-c7", 2.25, "밀어 올라옴", DB_REVERSE_C7),
    kf("dumbbell-reverse-lunge-c8", 2.5, "밀어 올라옴", DB_REVERSE_C8),
    kf("dumbbell-reverse-lunge-c9", 2.75, "밀어 올라옴", DB_REVERSE_C9),
    kf("dumbbell-reverse-lunge-3", 3, "밀어 복귀", DB_REVERSE_MID_UP),
    kf("dumbbell-reverse-lunge-c10", 3.25, "뒷발 끌어옴", DB_REVERSE_C10),
    kf("dumbbell-reverse-lunge-c11", 3.5, "뒷발 끌어옴", DB_REVERSE_C11),
    kf("dumbbell-reverse-lunge-c12", 3.75, "뒷발 끌어옴", DB_REVERSE_C12),
  ],
};

/* ------------------------------------------------------------------ */
/* 21) 덤벨 스플릿 스쿼트 — 덤벨 들고 앞뒤 스플릿 자세로 앉기                */
/* ------------------------------------------------------------------ */

const DB_SPLIT_TOP = pose(
  {
    pelvis: [4, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...DUMBBELL_ARMS,
    leftHip: [-31.5, 0, 0],
    leftKnee: [18.7, 0, 0],
    leftAnkle: [8.8, 0, 0],
    rightHip: [8.1, 0, 0],
    rightKnee: [41.2, 0, 0],
    rightAnkle: [36.7, 0, 0],
  },
  -0.05,
  0.16,
);

const DB_SPLIT_MID = pose(
  {
    pelvis: [6, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...DUMBBELL_ARMS,
    leftHip: [-67.5, 0, 0],
    leftKnee: [64.8, 0, 0],
    leftAnkle: [-3.3, 0, 0],
    rightHip: [-16.2, 0, 0],
    rightKnee: [89.1, 0, 0],
    rightAnkle: [11.1, 0, 0],
  },
  -0.21,
  0.08,
);

const DB_SPLIT_BOTTOM = pose(
  {
    pelvis: [8, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [-4, 0, 0],
    head: [0, 0, 0],
    ...DUMBBELL_ARMS,
    leftHip: [-97.9, 0, 0],
    leftKnee: [89, 0, 0],
    leftAnkle: [0.9, 0, 0],
    rightHip: [-29.3, 0, 0],
    rightKnee: [124.6, 0, 0],
    rightAnkle: [-13.3, 0, 0],
  },
  -0.4,
  0.005,
);

// 보간 접지 보정 0.25s — 발을 같은 자리에 고정한 중간 자세
const DB_SPLIT_C1 = pose({ pelvis: [4.3, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-39.67, 0.0, 0.0], leftKnee: [31.43, 0.0, 0.0], leftAnkle: [3.94, 0.0, 0.0], rightHip: [2.81, 0.0, 0.0], rightKnee: [51.51, 0.0, 0.0], rightAnkle: [31.38, 0.0, 0.0] }, -0.075, 0.147);
// 보간 접지 보정 0.5s — 발을 같은 자리에 고정한 중간 자세
const DB_SPLIT_C2 = pose({ pelvis: [5.0, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-52.47, 0.0, 0.0], leftKnee: [48.59, 0.0, 0.0], leftAnkle: [-1.12, 0.0, 0.0], rightHip: [-6.09, 0.0, 0.0], rightKnee: [69.01, 0.0, 0.0], rightAnkle: [22.08, 0.0, 0.0] }, -0.13, 0.12);
// 보간 접지 보정 0.75s — 발을 같은 자리에 고정한 중간 자세
const DB_SPLIT_C3 = pose({ pelvis: [5.7, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-63.03, 0.0, 0.0], leftKnee: [60.31, 0.0, 0.0], leftAnkle: [-2.98, 0.0, 0.0], rightHip: [-13.39, 0.0, 0.0], rightKnee: [83.36, 0.0, 0.0], rightAnkle: [14.33, 0.0, 0.0] }, -0.185, 0.092);
// 보간 접지 보정 1.25s — 발을 같은 자리에 고정한 중간 자세
const DB_SPLIT_C4 = pose({ pelvis: [6.3, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-72.52, 0.0, 0.0], leftKnee: [69.84, 0.0, 0.0], leftAnkle: [-3.62, 0.0, 0.0], rightHip: [-18.95, 0.0, 0.0], rightKnee: [95.44, 0.0, 0.0], rightAnkle: [7.21, 0.0, 0.0] }, -0.24, 0.068);
// 보간 접지 보정 1.5s — 발을 같은 자리에 고정한 중간 자세
const DB_SPLIT_C5 = pose({ pelvis: [7.0, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-83.09, 0.0, 0.0], leftKnee: [79.17, 0.0, 0.0], leftAnkle: [-3.08, 0.0, 0.0], rightHip: [-23.96, 0.0, 0.0], rightKnee: [107.96, 0.0, 0.0], rightAnkle: [-1.0, 0.0, 0.0] }, -0.305, 0.043);
// 보간 접지 보정 1.75s — 발을 같은 자리에 고정한 중간 자세
const DB_SPLIT_C6 = pose({ pelvis: [7.7, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-93.29, 0.0, 0.0], leftKnee: [86.32, 0.0, 0.0], leftAnkle: [-0.73, 0.0, 0.0], rightHip: [-27.95, 0.0, 0.0], rightKnee: [119.54, 0.0, 0.0], rightAnkle: [-9.29, 0.0, 0.0] }, -0.37, 0.017);
// 보간 접지 보정 2.3s — 발을 같은 자리에 고정한 중간 자세
const DB_SPLIT_C7 = pose({ pelvis: [7.4, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-89.36, 0.0, 0.0], leftKnee: [84.08, 0.0, 0.0], leftAnkle: [-2.12, 0.0, 0.0], rightHip: [-26.21, 0.0, 0.0], rightKnee: [114.98, 0.0, 0.0], rightAnkle: [-6.17, 0.0, 0.0] }, -0.345, 0.029);
// 보간 접지 보정 2.5999999999999996s — 발을 같은 자리에 고정한 중간 자세
const DB_SPLIT_C8 = pose({ pelvis: [6.0, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-69.78, 0.0, 0.0], leftKnee: [68.44, 0.0, 0.0], leftAnkle: [-4.66, 0.0, 0.0], rightHip: [-16.3, 0.0, 0.0], rightKnee: [91.4, 0.0, 0.0], rightAnkle: [8.9, 0.0, 0.0] }, -0.225, 0.082);
// 보간 접지 보정 2.9000000000000004s — 발을 같은 자리에 고정한 중간 자세
const DB_SPLIT_C9 = pose({ pelvis: [4.6, 0.0, 0.0], neck: [-4.0, 0.0, 0.0], leftShoulder: [0.0, 0.0, 10.0], leftElbow: [-6.0, 0.0, 0.0], rightShoulder: [0.0, 0.0, -10.0], rightElbow: [-6.0, 0.0, 0.0], leftHip: [-47.03, 0.0, 0.0], leftKnee: [42.35, 0.0, 0.0], leftAnkle: [0.08, 0.0, 0.0], rightHip: [-1.69, 0.0, 0.0], rightKnee: [61.02, 0.0, 0.0], rightAnkle: [26.07, 0.0, 0.0] }, -0.105, 0.136);

const DUMBBELL_SPLIT_SQUAT_PRESET: MotionClip = {
  version: 1,
  exerciseId: "dumbbell-split-squat",
  name: "덤벨 스플릿 스쿼트",
  duration: 4,
  interpolation: "smooth",
  prop: "dumbbells",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("dumbbell-split-squat-0", 0, "스플릿 자세 (덤벨 들고)", DB_SPLIT_TOP),
    kf("dumbbell-split-squat-c1", 0.25, "내려가는 중", DB_SPLIT_C1),
    kf("dumbbell-split-squat-c2", 0.5, "내려가는 중", DB_SPLIT_C2),
    kf("dumbbell-split-squat-c3", 0.75, "내려가는 중", DB_SPLIT_C3),
    kf("dumbbell-split-squat-1", 1, "내려가는 중", DB_SPLIT_MID),
    kf("dumbbell-split-squat-c4", 1.25, "더 내려감", DB_SPLIT_C4),
    kf("dumbbell-split-squat-c5", 1.5, "더 내려감", DB_SPLIT_C5),
    kf("dumbbell-split-squat-c6", 1.75, "더 내려감", DB_SPLIT_C6),
    kf("dumbbell-split-squat-2", 2, "최저 (앞무릎 90°)", DB_SPLIT_BOTTOM),
    kf("dumbbell-split-squat-c7", 2.3, "올라오는 중", DB_SPLIT_C7),
    kf("dumbbell-split-squat-c8", 2.6, "올라오는 중", DB_SPLIT_C8),
    kf("dumbbell-split-squat-c9", 2.9, "올라오는 중", DB_SPLIT_C9),
    kf("dumbbell-split-squat-3", 3.2, "올라오기", DB_SPLIT_TOP),
  ],
};

/** 기본 프리셋 21종 (운동 id 오름차순 아님 — 보관함 노출 순서: 기존 5종 → 1차 배치 16종) */
export const MOTION_PRESETS: MotionClip[] = [
  BIRD_DOG_PRESET,
  SEATED_CALF_RAISE_PRESET,
  SINGLE_LEG_CALF_RAISE_PRESET,
  SINGLE_LEG_HIP_THRUST_PRESET,
  BARBELL_HIP_THRUST_PRESET,
  // ── 1차 배치 16종 ──
  GLUTE_BRIDGE_PRESET,
  SINGLE_LEG_GLUTE_BRIDGE_PRESET,
  GLUTE_BRIDGE_MARCH_PRESET,
  FROG_PUMP_PRESET,
  SQUAT_PRESET,
  GOBLET_SQUAT_PRESET,
  BARBELL_BACK_SQUAT_PRESET,
  KETTLEBELL_SUMO_SQUAT_PRESET,
  WALL_SIT_PRESET,
  SIT_TO_STAND_PRESET,
  LUNGE_PRESET,
  REVERSE_LUNGE_PRESET,
  BULGARIAN_SPLIT_SQUAT_PRESET,
  SPLIT_SQUAT_PRESET,
  DUMBBELL_REVERSE_LUNGE_PRESET,
  DUMBBELL_SPLIT_SQUAT_PRESET,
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

/**
 * QA 미리보기(Vercel production 외 ?preview=admin · /my-plan/preview) 전용 —
 * ?motion=<exerciseId> 값이 기본 프리셋이 있는 운동이면 그 프리셋을 "관리자가 저장한 3D 모션"으로 돌려준다.
 * 실DB 없이 자세 가이드 모달의 3D 모션 표시·실사 영상 전환을 결정론적으로 검증할 때만 쓴다.
 */
export function previewMotionOverrides(exerciseId: string | null | undefined): StrengthMotionOverrides {
  const preset = getMotionPreset((exerciseId ?? "").trim());
  return preset ? { [preset.exerciseId]: preset } : {};
}
