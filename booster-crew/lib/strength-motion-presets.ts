/**
 * 크루원 「3D 모션 스튜디오」 — 기본 프리셋 69종 (정확한 생체역학 키프레임)
 *
 *  기존 5종
 *  1) bird-dog              네발기기 — 반대팔·반대다리 교차 신전(오른팔+왼다리 → 복귀 → 왼팔+오른다리)
 *  2) seated-calf-raise     스텝박스 앉아 무릎 90° — 뒤꿈치만 확실히 올라갔다 내려오기
 *  3) single-leg-calf-raise 한 발 서기 — 서 있는 발 뒤꿈치가 확실히 들림
 *  4) single-leg-hip-thrust 견갑골 벤치 지지 — 정점에서 어깨–골반–무릎 일직선, 반대 다리 들기, 양팔 가슴 앞 X자 교차
 *  5) barbell-hip-thrust    벤치에 견갑골 하단 지지 + 골반 위 패드 바벨 — 양발 바닥, 정점 어깨–골반–무릎 일직선
 *
 *  1차 배치 16종 (나머지 62종 중 하체 핵심)
 *  6) glute-bridge / 7) single-leg-glute-bridge / 8) glute-bridge-march / 9) frog-pump   — 매트 브릿지·힙
 * 10) squat / 11) goblet-squat / 12) barbell-back-squat / 13) kettlebell-sumo-squat / 14) wall-sit / 15) sit-to-stand
 * 16) lunge / 17) reverse-lunge / 18) bulgarian-split-squat / 19) split-squat / 20) dumbbell-reverse-lunge / 21) dumbbell-split-squat
 *
 *  2차 배치 22종 (힌지·스텝업·카프·점프·코어·플랭크)
 * 22) dumbbell-romanian-deadlift / 23) single-leg-dumbbell-rdl / 24) kettlebell-swing / 25) kettlebell-deadlift
 * 26) step-down / 27) dumbbell-step-up / 28) bodyweight-step-up
 * 29) calf-raise-straight / 30) calf-raise-bent / 31) weighted-seated-calf-raise / 32) heel-drop-eccentric / 33) tibialis-raise / 34) single-leg-balance
 * 35) pogo-hop
 * 36) dead-bug / 37) hollow-body-hold / 38) dumbbell-russian-twist
 * 39) plank / 40) shoulder-tap-plank / 41) mountain-climber / 42) side-plank / 43) donkey-kick
 *
 *  3차 배치 26종 (하체·발목·코어·워밍업)
 * 44) box-squat-touch / 45) squat-jump / 46) single-leg-hip-hinge / 47) hip-airplane / 48) lateral-lunge / 49) curtsy-lunge / 50) rotational-back-extension
 * 51) heel-walk / 52) toe-walk
 * 53) clamshell / 54) dumbbell-farmer-carry / 55) suitcase-carry / 56) dumbbell-side-bend / 57) side-plank-hip-dip / 58) superman / 59) plank-up-down
 * 60) reverse-crunch / 61) bicycle-crunch / 62) side-lying-leg-lift
 * 63) hip-circle / 64) high-knees / 65) cat-cow / 66) butt-kick / 67) arm-circle / 68) toy-soldier / 69) ankle-circle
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

// 양손은 바닥을 짚지 않고 가슴 앞에 X자로 교차한다(ExRx·ACE Fitness 정석) — 양팔을 가슴 앞으로 모아
// 전완을 가슴 위로 대각선으로 포갠다. 왼팔을 오른팔 위에 살짝 얹어(가슴 로컬 Z +0.22 vs +0.165) 전완이
// 서로 겹치거나 몸통을 뚫지 않는다. 팔 각도는 가슴 로컬 좌표 기준이라 정점·바닥 모두 가슴 위에 그대로 붙어 있다.
//  · 왼쪽 손목: 가슴 로컬 (−0.027, +0.096, +0.22) — 몸통 반대쪽(오른쪽 가슴)으로 교차, 손끝은 오른 어깨 쪽.
//  · 오른쪽 손목: 가슴 로컬 (+0.015, +0.047, +0.165) — 왼팔 아래에서 왼쪽 가슴으로 교차.
//  · 어깨–손목 거리 0.30m(< 팔 길이 0.54m), 손목은 모두 가슴 앞면(z≥0.165m)에서 떠 바닥(y≈0)과 무관하다.
const HIP_THRUST_ARM_TOP = {
  leftShoulder: [-65.3, -65.1, -16.2] as JointEuler,
  leftElbow: [-113.4, 9.2, 11.2] as JointEuler,
  leftWrist: [0, 0, 0] as JointEuler,
  rightShoulder: [-34, 19.1, -3.1] as JointEuler,
  rightElbow: [-109.8, -14.9, 47.9] as JointEuler,
  rightWrist: [0, 0, 0] as JointEuler,
};
const HIP_THRUST_ARM_BOTTOM = {
  leftShoulder: [-65.3, -65.1, -16.2] as JointEuler,
  leftElbow: [-113.4, 9.2, 11.2] as JointEuler,
  leftWrist: [0, 0, 0] as JointEuler,
  rightShoulder: [-34, 19.1, -3.1] as JointEuler,
  rightElbow: [-109.8, -14.9, 47.9] as JointEuler,
  rightWrist: [0, 0, 0] as JointEuler,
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


/* ================================================================== */
/*  2차 배치 22종 — 힌지·스텝업·카프·점프·코어·플랭크                     */
/*  · 접지는 FK(computeJointWorldPositions)로 검증: 발바닥 지지면(y≈0 또는   */
/*    스텝박스 윗면 y=0.4045)에 붙고 뚫지 않음. 좌우 대칭 운동은 mirrorJointEuler. */
/* ================================================================== */

/* ------------------------------------------------------------------ */
/*  22) 덤벨 루마니안 데드리프트 — dumbbell-romanian-deadlift
/*  힌지 — 고관절을 뒤로 접고 덤벨을 무릎·정강이 앞으로. 무릎은 20°만 굽혀 정강이 세로, 등 평평 · 덤벨이 무릎 앞(knee front)에 붙는다
/* ------------------------------------------------------------------ */
const DUMBBELL_ROMANIAN_DEADLIFT_PRESET: MotionClip = {
  version: 1,
  exerciseId: "dumbbell-romanian-deadlift",
  name: "덤벨 루마니안 데드리프트",
  duration: 4,
  interpolation: "smooth",
  prop: "dumbbells",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("rdl-0", 0, "선 자세 (덤벨 들고)", pose({ leftShoulder: [-3, 0, 8], leftElbow: [-5, 0, 0], rightShoulder: [-3, 0, -8], rightElbow: [-5, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
    kf("dumbbell-romanian-deadlift-m50", 0.5, "최저 (햄스트링 당김)", pose({ pelvis: [11.25, 0, 0], spine: [-0.47, 0, 0], chest: [-0.47, 0, 0], neck: [-1.88, 0, 0], leftShoulder: [-9.41, 0, 8], leftElbow: [-4.84, 0, 0], rightShoulder: [-9.41, 0, -8], rightElbow: [-4.84, 0, 0], leftHip: [-22.28, 0, 0], leftKnee: [18.4, 0, 0], leftAnkle: [-7.38, 0, 0], rightHip: [-22.28, 0, 0], rightKnee: [18.4, 0, 0], rightAnkle: [-7.38, 0, 0] }, -0.012, -0.01)),
    kf("dumbbell-romanian-deadlift-m100", 1, "최저 (햄스트링 당김)", pose({ pelvis: [36, 0, 0], spine: [-1.5, 0, 0], chest: [-1.5, 0, 0], neck: [-6, 0, 0], leftShoulder: [-23.5, 0, 8], leftElbow: [-4.5, 0, 0], rightShoulder: [-23.5, 0, -8], rightElbow: [-4.5, 0, 0], leftHip: [-54.64, 0, 0], leftKnee: [25.86, 0, 0], leftAnkle: [-7.23, 0, 0], rightHip: [-54.64, 0, 0], rightKnee: [25.86, 0, 0], rightAnkle: [-7.23, 0, 0] }, -0.04, -0.03)),
    kf("dumbbell-romanian-deadlift-m150", 1.5, "최저 (햄스트링 당김)", pose({ pelvis: [60.75, 0, 0], spine: [-2.53, 0, 0], chest: [-2.53, 0, 0], neck: [-10.13, 0, 0], leftShoulder: [-37.59, 0, 8], leftElbow: [-4.16, 0, 0], rightShoulder: [-37.59, 0, -8], rightElbow: [-4.16, 0, 0], leftHip: [-81.21, 0, 0], leftKnee: [23.12, 0, 0], leftAnkle: [-2.66, 0, 0], rightHip: [-81.21, 0, 0], rightKnee: [23.12, 0, 0], rightAnkle: [-2.66, 0, 0] }, -0.067, -0.051)),
    kf("rdl-1", 2, "최저 (햄스트링 당김)", pose({ pelvis: [72, 0, 0], spine: [-3, 0, 0], chest: [-3, 0, 0], neck: [-12, 0, 0], leftShoulder: [-44, 0, 8], leftElbow: [-4, 0, 0], rightShoulder: [-44, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-91.81, 0, 0], leftKnee: [19.6, 0, 0], leftAnkle: [0.22, 0, 0], rightHip: [-91.81, 0, 0], rightKnee: [19.6, 0, 0], rightAnkle: [0.22, 0, 0] }, -0.079, -0.061)),
    kf("rdl-2", 2.6, "최저 유지", pose({ pelvis: [72, 0, 0], spine: [-3, 0, 0], chest: [-3, 0, 0], neck: [-12, 0, 0], leftShoulder: [-44, 0, 8], leftElbow: [-4, 0, 0], rightShoulder: [-44, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-91.81, 0, 0], leftKnee: [19.6, 0, 0], leftAnkle: [0.22, 0, 0], rightHip: [-91.81, 0, 0], rightKnee: [19.6, 0, 0], rightAnkle: [0.22, 0, 0] }, -0.079, -0.061)),
    kf("dumbbell-romanian-deadlift-m285", 2.85, "선 자세", pose({ pelvis: [60.75, 0, 0], spine: [-2.53, 0, 0], chest: [-2.53, 0, 0], neck: [-10.13, 0, 0], leftShoulder: [-37.59, 0, 8], leftElbow: [-4.16, 0, 0], rightShoulder: [-37.59, 0, -8], rightElbow: [-4.16, 0, 0], leftHip: [-81.21, 0, 0], leftKnee: [23.12, 0, 0], leftAnkle: [-2.66, 0, 0], rightHip: [-81.21, 0, 0], rightKnee: [23.12, 0, 0], rightAnkle: [-2.66, 0, 0] }, -0.067, -0.051)),
    kf("dumbbell-romanian-deadlift-m310", 3.1, "선 자세", pose({ pelvis: [36, 0, 0], spine: [-1.5, 0, 0], chest: [-1.5, 0, 0], neck: [-6, 0, 0], leftShoulder: [-23.5, 0, 8], leftElbow: [-4.5, 0, 0], rightShoulder: [-23.5, 0, -8], rightElbow: [-4.5, 0, 0], leftHip: [-54.64, 0, 0], leftKnee: [25.86, 0, 0], leftAnkle: [-7.23, 0, 0], rightHip: [-54.64, 0, 0], rightKnee: [25.86, 0, 0], rightAnkle: [-7.23, 0, 0] }, -0.04, -0.031)),
    kf("dumbbell-romanian-deadlift-m335", 3.35, "선 자세", pose({ pelvis: [11.25, 0, 0], spine: [-0.47, 0, 0], chest: [-0.47, 0, 0], neck: [-1.88, 0, 0], leftShoulder: [-9.41, 0, 8], leftElbow: [-4.84, 0, 0], rightShoulder: [-9.41, 0, -8], rightElbow: [-4.84, 0, 0], leftHip: [-22.28, 0, 0], leftKnee: [18.4, 0, 0], leftAnkle: [-7.38, 0, 0], rightHip: [-22.28, 0, 0], rightKnee: [18.4, 0, 0], rightAnkle: [-7.38, 0, 0] }, -0.012, -0.01)),
    kf("rdl-3", 3.6, "선 자세", pose({ leftShoulder: [-3, 0, 8], leftElbow: [-5, 0, 0], rightShoulder: [-3, 0, -8], rightElbow: [-5, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  23) 한 발 덤벨 데드리프트 — single-leg-dumbbell-rdl
/*  한 발(왼발)로 서서 오른 다리를 뒤·위로 — 몸통과 든 다리가 T자로 수평(정점), 오른손(케틀벨 소품)이 정강이 앞, 왼팔은 균형을 위해 옆으로
/* ------------------------------------------------------------------ */
const SINGLE_LEG_DUMBBELL_RDL_PRESET: MotionClip = {
  version: 1,
  exerciseId: "single-leg-dumbbell-rdl",
  name: "한 발 덤벨 데드리프트",
  duration: 4,
  interpolation: "smooth",
  prop: "kettlebell",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("slrdl-0", 0, "한 발 서기 (덤벨 들고)", pose({ leftShoulder: [0, 0, 62], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -8], rightElbow: [-4, 0, 0], rightHip: [12, 0, 0], rightKnee: [40, 0, 0], rightAnkle: [15, 0, 0] }, 0, 0)),
    kf("single-leg-dumbbell-rdl-m45", 0.45, "최저 (T자 · 몸통·다리 수평)", pose({ pelvis: [10.94, 0, 0], spine: [-0.47, 0, 0], chest: [-0.47, 0, 0], neck: [-1.56, 0, 0], leftShoulder: [0, 0, 62], leftElbow: [-6, 0, 0], rightShoulder: [-8.88, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-21.88, 0, 0], leftKnee: [18.27, 0, 0], leftAnkle: [-7.33, 0, 0], rightHip: [13.09, 0, 0], rightKnee: [34.69, 0, 0], rightAnkle: [16.56, 0, 0] }, -0.012, -0.01)),
    kf("single-leg-dumbbell-rdl-m90", 0.9, "최저 (T자 · 몸통·다리 수평)", pose({ pelvis: [35, 0, 0], spine: [-1.5, 0, 0], chest: [-1.5, 0, 0], neck: [-5, 0, 0], leftShoulder: [0, 0, 62], leftElbow: [-6, 0, 0], rightShoulder: [-24, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-53.55, 0, 0], leftKnee: [25.79, 0, 0], leftAnkle: [-7.24, 0, 0], rightHip: [15.5, 0, 0], rightKnee: [23, 0, 0], rightAnkle: [20, 0, 0] }, -0.039, -0.031)),
    kf("single-leg-dumbbell-rdl-m135", 1.35, "최저 (T자 · 몸통·다리 수평)", pose({ pelvis: [59.06, 0, 0], spine: [-2.53, 0, 0], chest: [-2.53, 0, 0], neck: [-8.44, 0, 0], leftShoulder: [0, 0, 62], leftElbow: [-6, 0, 0], rightShoulder: [-39.12, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-79.66, 0, 0], leftKnee: [23.44, 0, 0], leftAnkle: [-2.84, 0, 0], rightHip: [17.91, 0, 0], rightKnee: [11.31, 0, 0], rightAnkle: [23.44, 0, 0] }, -0.065, -0.052)),
    kf("slrdl-1", 1.8, "최저 (T자 · 몸통·다리 수평)", pose({ pelvis: [70, 0, 0], spine: [-3, 0, 0], chest: [-3, 0, 0], neck: [-10, 0, 0], leftShoulder: [0, 0, 62], leftElbow: [-6, 0, 0], rightShoulder: [-46, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-90.07, 0, 0], leftKnee: [20.08, 0, 0], leftAnkle: [-0.01, 0, 0], rightHip: [19, 0, 0], rightKnee: [6, 0, 0], rightAnkle: [25, 0, 0] }, -0.077, -0.062)),
    kf("slrdl-2", 2.4, "최저 유지", pose({ pelvis: [70, 0, 0], spine: [-3, 0, 0], chest: [-3, 0, 0], neck: [-10, 0, 0], leftShoulder: [0, 0, 62], leftElbow: [-6, 0, 0], rightShoulder: [-46, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-90.07, 0, 0], leftKnee: [20.08, 0, 0], leftAnkle: [-0.01, 0, 0], rightHip: [19, 0, 0], rightKnee: [6, 0, 0], rightAnkle: [25, 0, 0] }, -0.077, -0.062)),
    kf("single-leg-dumbbell-rdl-m270", 2.7, "한 발 서기", pose({ pelvis: [59.06, 0, 0], spine: [-2.53, 0, 0], chest: [-2.53, 0, 0], neck: [-8.44, 0, 0], leftShoulder: [0, 0, 62], leftElbow: [-6, 0, 0], rightShoulder: [-39.12, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-79.66, 0, 0], leftKnee: [23.44, 0, 0], leftAnkle: [-2.84, 0, 0], rightHip: [17.91, 0, 0], rightKnee: [11.31, 0, 0], rightAnkle: [23.44, 0, 0] }, -0.065, -0.052)),
    kf("single-leg-dumbbell-rdl-m300", 3, "한 발 서기", pose({ pelvis: [35, 0, 0], spine: [-1.5, 0, 0], chest: [-1.5, 0, 0], neck: [-5, 0, 0], leftShoulder: [0, 0, 62], leftElbow: [-6, 0, 0], rightShoulder: [-24, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-53.55, 0, 0], leftKnee: [25.79, 0, 0], leftAnkle: [-7.24, 0, 0], rightHip: [15.5, 0, 0], rightKnee: [23, 0, 0], rightAnkle: [20, 0, 0] }, -0.038, -0.031)),
    kf("single-leg-dumbbell-rdl-m330", 3.3, "한 발 서기", pose({ pelvis: [10.94, 0, 0], spine: [-0.47, 0, 0], chest: [-0.47, 0, 0], neck: [-1.56, 0, 0], leftShoulder: [0, 0, 62], leftElbow: [-6, 0, 0], rightShoulder: [-8.88, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-21.88, 0, 0], leftKnee: [18.27, 0, 0], leftAnkle: [-7.33, 0, 0], rightHip: [13.09, 0, 0], rightKnee: [34.69, 0, 0], rightAnkle: [16.56, 0, 0] }, -0.012, -0.01)),
    kf("slrdl-3", 3.6, "한 발 서기", pose({ leftShoulder: [0, 0, 62], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -8], rightElbow: [-4, 0, 0], rightHip: [12, 0, 0], rightKnee: [40, 0, 0], rightAnkle: [15, 0, 0] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  24) 케틀벨 스윙 — kettlebell-swing
/*  힙 스냅 — 뒤로 스윙(무릎 뒤 허벅지 쪽) → 엉덩이를 앞으로 스냅해 팔을 편 채 가슴·어깨 높이 정점(몸 일직선) × 2회
/* ------------------------------------------------------------------ */
const KETTLEBELL_SWING_PRESET: MotionClip = {
  version: 1,
  exerciseId: "kettlebell-swing",
  name: "케틀벨 스윙",
  duration: 3,
  interpolation: "smooth",
  prop: "kettlebell",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("swing-0", 0, "뒤로 스윙 (힙 힌지)", pose({ pelvis: [62, 0, 0], spine: [-4, 0, 0], chest: [-4, 0, 0], neck: [-6, 0, 0], leftShoulder: [-2.34, 0.06, -12.64], leftElbow: [-19.12, 0, 0], rightShoulder: [-11.62, 0.04, 20.06], rightElbow: [-0.35, 0, 0], rightWrist: [-40.26, 13.34, -15.12], leftHip: [-96.04, 0, 0], leftKnee: [34.08, 0, 0], leftAnkle: [-0.04, 0, 0], rightHip: [-96.04, 0, 0], rightKnee: [34.08, 0, 0], rightAnkle: [-0.04, 0, 0] }, -0.111, -0.153)),
    kf("kettlebell-swing-m13", 0.13, "힙 스냅 — 정점", pose({ pelvis: [52.31, 0, 0], spine: [-3.84, 0, 0], chest: [-3.53, 0, 0], neck: [-5.38, 0, 0], leftShoulder: [-15.51, 0.12, -12.56], leftElbow: [-16.3, 0, 0], rightShoulder: [-23.39, -0.03, 19.99], rightElbow: [-0.34, 0, 0], rightWrist: [-34.11, 10.61, -13.41], leftHip: [-84.62, 0, 0], leftKnee: [35.38, 0, 0], leftAnkle: [-3.07, 0, 0], rightHip: [-84.62, 0, 0], rightKnee: [35.38, 0, 0], rightAnkle: [-3.07, 0, 0] }, -0.094, -0.129)),
    kf("kettlebell-swing-m25", 0.25, "힙 스냅 — 정점", pose({ pelvis: [31, 0, 0], spine: [-3.5, 0, 0], chest: [-2.5, 0, 0], neck: [-4, 0, 0], leftShoulder: [-44.46, 0.19, -12.36], leftElbow: [-10.08, 0, 0], rightShoulder: [-49.28, -0.14, 19.8], rightElbow: [-0.32, 0, 0], rightWrist: [-20.45, 5.34, -8.71], leftHip: [-56.84, 0, 0], leftKnee: [33.98, 0, 0], leftAnkle: [-8.14, 0, 0], rightHip: [-56.84, 0, 0], rightKnee: [33.98, 0, 0], rightAnkle: [-8.14, 0, 0] }, -0.056, -0.076)),
    kf("kettlebell-swing-m38", 0.38, "힙 스냅 — 정점", pose({ pelvis: [9.69, 0, 0], spine: [-3.16, 0, 0], chest: [-1.47, 0, 0], neck: [-2.63, 0, 0], leftShoulder: [-73.42, 0.15, -12.16], leftElbow: [-3.87, 0, 0], rightShoulder: [-75.17, -0.15, 19.58], rightElbow: [-0.29, 0, 0], rightWrist: [-6.47, 1.33, -2.92], leftHip: [-23.62, 0, 0], leftKnee: [22.4, 0, 0], leftAnkle: [-8.47, 0, 0], rightHip: [-23.62, 0, 0], rightKnee: [22.4, 0, 0], rightAnkle: [-8.47, 0, 0] }, -0.017, -0.024)),
    kf("swing-1", 0.5, "힙 스냅 — 정점", pose({ spine: [-3, 0, 0], chest: [-1, 0, 0], neck: [-2, 0, 0], leftShoulder: [-86.58, 0.1, -12.08], leftElbow: [-1.04, 0, 0], rightShoulder: [-86.93, -0.12, 19.48], rightElbow: [-0.28, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
    kf("swing-2", 0.8, "정점 유지 (몸 일직선)", pose({ spine: [-3, 0, 0], chest: [-1, 0, 0], neck: [-2, 0, 0], leftShoulder: [-86.58, 0.1, -12.08], leftElbow: [-1.04, 0, 0], rightShoulder: [-86.93, -0.12, 19.48], rightElbow: [-0.28, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
    kf("kettlebell-swing-m98", 0.98, "뒤로 스윙", pose({ pelvis: [9.69, 0, 0], spine: [-3.16, 0, 0], chest: [-1.47, 0, 0], neck: [-2.63, 0, 0], leftShoulder: [-73.42, 0.15, -12.16], leftElbow: [-3.87, 0, 0], rightShoulder: [-75.17, -0.15, 19.58], rightElbow: [-0.29, 0, 0], rightWrist: [-6.47, 1.33, -2.92], leftHip: [-23.62, 0, 0], leftKnee: [22.4, 0, 0], leftAnkle: [-8.47, 0, 0], rightHip: [-23.62, 0, 0], rightKnee: [22.4, 0, 0], rightAnkle: [-8.47, 0, 0] }, -0.017, -0.024)),
    kf("kettlebell-swing-m115", 1.15, "뒤로 스윙", pose({ pelvis: [31, 0, 0], spine: [-3.5, 0, 0], chest: [-2.5, 0, 0], neck: [-4, 0, 0], leftShoulder: [-44.46, 0.19, -12.36], leftElbow: [-10.08, 0, 0], rightShoulder: [-49.28, -0.14, 19.8], rightElbow: [-0.32, 0, 0], rightWrist: [-20.45, 5.34, -8.71], leftHip: [-56.84, 0, 0], leftKnee: [33.98, 0, 0], leftAnkle: [-8.14, 0, 0], rightHip: [-56.84, 0, 0], rightKnee: [33.98, 0, 0], rightAnkle: [-8.14, 0, 0] }, -0.056, -0.077)),
    kf("kettlebell-swing-m133", 1.32, "뒤로 스윙", pose({ pelvis: [52.31, 0, 0], spine: [-3.84, 0, 0], chest: [-3.53, 0, 0], neck: [-5.38, 0, 0], leftShoulder: [-15.51, 0.12, -12.56], leftElbow: [-16.3, 0, 0], rightShoulder: [-23.39, -0.03, 19.99], rightElbow: [-0.34, 0, 0], rightWrist: [-34.11, 10.61, -13.41], leftHip: [-84.62, 0, 0], leftKnee: [35.38, 0, 0], leftAnkle: [-3.07, 0, 0], rightHip: [-84.62, 0, 0], rightKnee: [35.38, 0, 0], rightAnkle: [-3.07, 0, 0] }, -0.094, -0.129)),
    kf("swing-3", 1.5, "뒤로 스윙", pose({ pelvis: [62, 0, 0], spine: [-4, 0, 0], chest: [-4, 0, 0], neck: [-6, 0, 0], leftShoulder: [-2.34, 0.06, -12.64], leftElbow: [-19.12, 0, 0], rightShoulder: [-11.62, 0.04, 20.06], rightElbow: [-0.35, 0, 0], rightWrist: [-40.26, 13.34, -15.12], leftHip: [-96.04, 0, 0], leftKnee: [34.08, 0, 0], leftAnkle: [-0.04, 0, 0], rightHip: [-96.04, 0, 0], rightKnee: [34.08, 0, 0], rightAnkle: [-0.04, 0, 0] }, -0.111, -0.153)),
    kf("kettlebell-swing-m163", 1.63, "힙 스냅 — 정점", pose({ pelvis: [52.31, 0, 0], spine: [-3.84, 0, 0], chest: [-3.53, 0, 0], neck: [-5.38, 0, 0], leftShoulder: [-15.51, 0.12, -12.56], leftElbow: [-16.3, 0, 0], rightShoulder: [-23.39, -0.03, 19.99], rightElbow: [-0.34, 0, 0], rightWrist: [-34.11, 10.61, -13.41], leftHip: [-84.62, 0, 0], leftKnee: [35.38, 0, 0], leftAnkle: [-3.07, 0, 0], rightHip: [-84.62, 0, 0], rightKnee: [35.38, 0, 0], rightAnkle: [-3.07, 0, 0] }, -0.094, -0.129)),
    kf("kettlebell-swing-m175", 1.75, "힙 스냅 — 정점", pose({ pelvis: [31, 0, 0], spine: [-3.5, 0, 0], chest: [-2.5, 0, 0], neck: [-4, 0, 0], leftShoulder: [-44.46, 0.19, -12.36], leftElbow: [-10.08, 0, 0], rightShoulder: [-49.28, -0.14, 19.8], rightElbow: [-0.32, 0, 0], rightWrist: [-20.45, 5.34, -8.71], leftHip: [-56.84, 0, 0], leftKnee: [33.98, 0, 0], leftAnkle: [-8.14, 0, 0], rightHip: [-56.84, 0, 0], rightKnee: [33.98, 0, 0], rightAnkle: [-8.14, 0, 0] }, -0.056, -0.076)),
    kf("kettlebell-swing-m188", 1.88, "힙 스냅 — 정점", pose({ pelvis: [9.69, 0, 0], spine: [-3.16, 0, 0], chest: [-1.47, 0, 0], neck: [-2.63, 0, 0], leftShoulder: [-73.42, 0.15, -12.16], leftElbow: [-3.87, 0, 0], rightShoulder: [-75.17, -0.15, 19.58], rightElbow: [-0.29, 0, 0], rightWrist: [-6.47, 1.33, -2.92], leftHip: [-23.62, 0, 0], leftKnee: [22.4, 0, 0], leftAnkle: [-8.47, 0, 0], rightHip: [-23.62, 0, 0], rightKnee: [22.4, 0, 0], rightAnkle: [-8.47, 0, 0] }, -0.017, -0.024)),
    kf("swing-4", 2, "힙 스냅 — 정점", pose({ spine: [-3, 0, 0], chest: [-1, 0, 0], neck: [-2, 0, 0], leftShoulder: [-86.58, 0.1, -12.08], leftElbow: [-1.04, 0, 0], rightShoulder: [-86.93, -0.12, 19.48], rightElbow: [-0.28, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
    kf("swing-5", 2.3, "정점 유지", pose({ spine: [-3, 0, 0], chest: [-1, 0, 0], neck: [-2, 0, 0], leftShoulder: [-86.58, 0.1, -12.08], leftElbow: [-1.04, 0, 0], rightShoulder: [-86.93, -0.12, 19.48], rightElbow: [-0.28, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
    kf("kettlebell-swing-m247", 2.47, "뒤로 스윙 (힙 힌지)", pose({ pelvis: [9.69, 0, 0], spine: [-3.16, 0, 0], chest: [-1.47, 0, 0], neck: [-2.63, 0, 0], leftShoulder: [-73.42, 0.15, -12.16], leftElbow: [-3.87, 0, 0], rightShoulder: [-75.17, -0.15, 19.58], rightElbow: [-0.29, 0, 0], rightWrist: [-6.47, 1.33, -2.92], leftHip: [-23.62, 0, 0], leftKnee: [22.4, 0, 0], leftAnkle: [-8.47, 0, 0], rightHip: [-23.62, 0, 0], rightKnee: [22.4, 0, 0], rightAnkle: [-8.47, 0, 0] }, -0.017, -0.024)),
    kf("kettlebell-swing-m265", 2.65, "뒤로 스윙 (힙 힌지)", pose({ pelvis: [31, 0, 0], spine: [-3.5, 0, 0], chest: [-2.5, 0, 0], neck: [-4, 0, 0], leftShoulder: [-44.46, 0.19, -12.36], leftElbow: [-10.08, 0, 0], rightShoulder: [-49.28, -0.14, 19.8], rightElbow: [-0.32, 0, 0], rightWrist: [-20.45, 5.34, -8.71], leftHip: [-56.84, 0, 0], leftKnee: [33.98, 0, 0], leftAnkle: [-8.14, 0, 0], rightHip: [-56.84, 0, 0], rightKnee: [33.98, 0, 0], rightAnkle: [-8.14, 0, 0] }, -0.056, -0.077)),
    kf("kettlebell-swing-m283", 2.83, "뒤로 스윙 (힙 힌지)", pose({ pelvis: [52.31, 0, 0], spine: [-3.84, 0, 0], chest: [-3.53, 0, 0], neck: [-5.38, 0, 0], leftShoulder: [-15.51, 0.12, -12.56], leftElbow: [-16.3, 0, 0], rightShoulder: [-23.39, -0.03, 19.99], rightElbow: [-0.34, 0, 0], rightWrist: [-34.11, 10.61, -13.41], leftHip: [-84.62, 0, 0], leftKnee: [35.38, 0, 0], leftAnkle: [-3.07, 0, 0], rightHip: [-84.62, 0, 0], rightKnee: [35.38, 0, 0], rightAnkle: [-3.07, 0, 0] }, -0.094, -0.129)),
  ],
};

/* ------------------------------------------------------------------ */
/*  25) 케틀벨 데드리프트 — kettlebell-deadlift
/*  딥 힌지 — 케틀벨을 두 발 사이 바닥(구 중심 y=0.085)에 내렸다 등 평평하게 들어 올려 허벅지 앞에서 선다
/* ------------------------------------------------------------------ */
const KETTLEBELL_DEADLIFT_PRESET: MotionClip = {
  version: 1,
  exerciseId: "kettlebell-deadlift",
  name: "케틀벨 데드리프트",
  duration: 4,
  interpolation: "smooth",
  prop: "kettlebell",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("kbdl-0", 0, "선 자세 (케틀벨 들고)", pose({ leftShoulder: [-3, 0.02, -14.02], leftElbow: [-0.35, 0, 0], leftWrist: [3.26, 0.71, 14], rightShoulder: [-3, -0.02, 14.02], rightElbow: [-0.35, 0, 0], rightWrist: [3.26, -0.71, -14], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
    kf("kettlebell-deadlift-f22", 0.22, "접지 보정", pose({ pelvis: [5.89, 0, 0], spine: [-0.3, 0, 0], chest: [-0.3, 0, 0], neck: [-1.06, 0, 0], leftShoulder: [-4.48, 0.02, -13.89], leftElbow: [-3.13, 0, 0], leftWrist: [2.33, -0.05, 13.67], rightShoulder: [-5.25, 0.11, 14.53], rightElbow: [-1.5, 0, 0], rightWrist: [1.51, 0.23, -14.41], leftHip: [-22.6, 0, 0], leftKnee: [30.84, 0, 0], leftAnkle: [-14.13, 0, 0], rightHip: [-22.6, 0, 0], rightKnee: [30.84, 0, 0], rightAnkle: [-14.13, 0, 0] }, -0.029, -0.009)),
    kf("kettlebell-deadlift-m45", 0.45, "최저 (케틀벨 바닥)", pose({ pelvis: [12.19, 0, 0], spine: [-0.63, 0, 0], chest: [-0.63, 0, 0], neck: [-2.19, 0, 0], leftShoulder: [-6.07, 0.01, -13.75], leftElbow: [-6.11, 0, 0], leftWrist: [1.33, -0.86, 13.31], rightShoulder: [-7.66, 0.23, 15.09], rightElbow: [-2.73, 0, 0], rightWrist: [-0.36, 1.25, -14.81], leftHip: [-36.94, 0, 0], leftKnee: [44, 0, 0], leftAnkle: [-19.24, 0, 0], rightHip: [-36.94, 0, 0], rightKnee: [44, 0, 0], rightAnkle: [-19.24, 0, 0] }, -0.061, -0.019)),
    kf("kettlebell-deadlift-f67", 0.67, "접지 보정", pose({ pelvis: [25.15, 0, 0], spine: [-1.29, 0, 0], chest: [-1.29, 0, 0], neck: [-4.51, 0, 0], leftShoulder: [-9.33, -0.02, -13.47], leftElbow: [-12.24, 0, 0], leftWrist: [-0.74, -2.5, 12.52], rightShoulder: [-12.62, 0.39, 16.24], rightElbow: [-5.26, 0, 0], rightWrist: [-4.18, 3.39, -15.53], leftHip: [-62.25, 0, 0], leftKnee: [62.01, 0, 0], leftAnkle: [-24.91, 0, 0], rightHip: [-62.25, 0, 0], rightKnee: [62.01, 0, 0], rightAnkle: [-24.91, 0, 0] }, -0.126, -0.039)),
    kf("kettlebell-deadlift-m90", 0.9, "최저 (케틀벨 바닥)", pose({ pelvis: [39, 0, 0], spine: [-2, 0, 0], chest: [-2, 0, 0], neck: [-7, 0, 0], leftShoulder: [-12.81, -0.07, -13.17], leftElbow: [-18.8, 0, 0], leftWrist: [-2.98, -4.22, 11.6], rightShoulder: [-17.92, 0.46, 17.49], rightElbow: [-7.97, 0, 0], rightWrist: [-8.24, 5.73, -16.15], leftHip: [-86.8, 0, 0], leftKnee: [75.51, 0, 0], leftAnkle: [-27.71, 0, 0], rightHip: [-86.8, 0, 0], rightKnee: [75.51, 0, 0], rightAnkle: [-27.71, 0, 0] }, -0.195, -0.06)),
    kf("kettlebell-deadlift-m135", 1.35, "최저 (케틀벨 바닥)", pose({ pelvis: [65.81, 0, 0], spine: [-3.38, 0, 0], chest: [-3.38, 0, 0], neck: [-11.81, 0, 0], leftShoulder: [-19.55, -0.21, -12.61], leftElbow: [-31.48, 0, 0], leftWrist: [-7.42, -7.45, 9.63], rightShoulder: [-28.17, 0.25, 19.9], rightElbow: [-13.21, 0, 0], rightWrist: [-16.11, 10.35, -16.87], leftHip: [-131.29, 0, 0], leftKnee: [93.79, 0, 0], leftAnkle: [-28.31, 0, 0], rightHip: [-131.29, 0, 0], rightKnee: [93.79, 0, 0], rightAnkle: [-28.31, 0, 0] }, -0.329, -0.101)),
    kf("kbdl-1", 1.8, "최저 (케틀벨 바닥)", pose({ pelvis: [78, 0, 0], spine: [-4, 0, 0], chest: [-4, 0, 0], neck: [-14, 0, 0], leftShoulder: [-22.62, -0.29, -12.36], leftElbow: [-37.25, 0, 0], leftWrist: [-9.49, -8.86, 8.65], rightShoulder: [-32.83, 0.02, 20.97], rightElbow: [-15.59, 0, 0], rightWrist: [-19.71, 12.47, -16.99], leftHip: [-150.82, 0, 0], leftKnee: [100.19, 0, 0], leftAnkle: [-27.37, 0, 0], rightHip: [-150.82, 0, 0], rightKnee: [100.19, 0, 0], rightAnkle: [-27.37, 0, 0] }, -0.39, -0.12)),
    kf("kbdl-2", 2.2, "최저 유지", pose({ pelvis: [78, 0, 0], spine: [-4, 0, 0], chest: [-4, 0, 0], neck: [-14, 0, 0], leftShoulder: [-22.62, -0.29, -12.36], leftElbow: [-37.25, 0, 0], leftWrist: [-9.49, -8.86, 8.65], rightShoulder: [-32.83, 0.02, 20.97], rightElbow: [-15.59, 0, 0], rightWrist: [-19.71, 12.47, -16.99], leftHip: [-150.82, 0, 0], leftKnee: [100.19, 0, 0], leftAnkle: [-27.37, 0, 0], rightHip: [-150.82, 0, 0], rightKnee: [100.19, 0, 0], rightAnkle: [-27.37, 0, 0] }, -0.39, -0.12)),
    kf("kettlebell-deadlift-m255", 2.55, "선 자세", pose({ pelvis: [65.81, 0, 0], spine: [-3.38, 0, 0], chest: [-3.38, 0, 0], neck: [-11.81, 0, 0], leftShoulder: [-19.55, -0.21, -12.61], leftElbow: [-31.48, 0, 0], leftWrist: [-7.42, -7.45, 9.63], rightShoulder: [-28.17, 0.25, 19.9], rightElbow: [-13.21, 0, 0], rightWrist: [-16.11, 10.35, -16.87], leftHip: [-131.29, 0, 0], leftKnee: [93.79, 0, 0], leftAnkle: [-28.31, 0, 0], rightHip: [-131.29, 0, 0], rightKnee: [93.79, 0, 0], rightAnkle: [-28.31, 0, 0] }, -0.329, -0.101)),
    kf("kettlebell-deadlift-m290", 2.9, "선 자세", pose({ pelvis: [39, 0, 0], spine: [-2, 0, 0], chest: [-2, 0, 0], neck: [-7, 0, 0], leftShoulder: [-12.81, -0.07, -13.17], leftElbow: [-18.8, 0, 0], leftWrist: [-2.98, -4.22, 11.6], rightShoulder: [-17.92, 0.46, 17.49], rightElbow: [-7.97, 0, 0], rightWrist: [-8.24, 5.73, -16.15], leftHip: [-86.8, 0, 0], leftKnee: [75.51, 0, 0], leftAnkle: [-27.71, 0, 0], rightHip: [-86.8, 0, 0], rightKnee: [75.51, 0, 0], rightAnkle: [-27.71, 0, 0] }, -0.195, -0.06)),
    kf("kettlebell-deadlift-f308", 3.08, "접지 보정", pose({ pelvis: [25.02, 0, 0], spine: [-1.29, 0, 0], chest: [-1.29, 0, 0], neck: [-4.49, 0, 0], leftShoulder: [-9.3, -0.02, -13.47], leftElbow: [-12.18, 0, 0], leftWrist: [-0.72, -2.48, 12.52], rightShoulder: [-12.57, 0.39, 16.23], rightElbow: [-5.24, 0, 0], rightWrist: [-4.14, 3.37, -15.53], leftHip: [-62.01, 0, 0], leftKnee: [61.86, 0, 0], leftAnkle: [-24.87, 0, 0], rightHip: [-62.01, 0, 0], rightKnee: [61.86, 0, 0], rightAnkle: [-24.87, 0, 0] }, -0.125, -0.039)),
    kf("kettlebell-deadlift-m325", 3.25, "선 자세", pose({ pelvis: [12.19, 0, 0], spine: [-0.63, 0, 0], chest: [-0.63, 0, 0], neck: [-2.19, 0, 0], leftShoulder: [-6.07, 0.01, -13.75], leftElbow: [-6.11, 0, 0], leftWrist: [1.33, -0.86, 13.31], rightShoulder: [-7.66, 0.23, 15.09], rightElbow: [-2.73, 0, 0], rightWrist: [-0.36, 1.25, -14.81], leftHip: [-36.94, 0, 0], leftKnee: [44, 0, 0], leftAnkle: [-19.24, 0, 0], rightHip: [-36.94, 0, 0], rightKnee: [44, 0, 0], rightAnkle: [-19.24, 0, 0] }, -0.061, -0.019)),
    kf("kettlebell-deadlift-f342", 3.42, "접지 보정", pose({ pelvis: [6.36, 0, 0], spine: [-0.33, 0, 0], chest: [-0.33, 0, 0], neck: [-1.14, 0, 0], leftShoulder: [-4.6, 0.02, -13.88], leftElbow: [-3.35, 0, 0], leftWrist: [2.26, -0.11, 13.65], rightShoulder: [-5.43, 0.12, 14.58], rightElbow: [-1.59, 0, 0], rightWrist: [1.37, 0.31, -14.44], leftHip: [-23.77, 0, 0], leftKnee: [32.02, 0, 0], leftAnkle: [-14.61, 0, 0], rightHip: [-23.77, 0, 0], rightKnee: [32.02, 0, 0], rightAnkle: [-14.61, 0, 0] }, -0.032, -0.01)),
    kf("kbdl-3", 3.6, "선 자세", pose({ leftShoulder: [-3, 0.02, -14.02], leftElbow: [-0.35, 0, 0], leftWrist: [3.26, 0.71, 14], rightShoulder: [-3, -0.02, 14.02], rightElbow: [-0.35, 0, 0], rightWrist: [3.26, -0.71, -14], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  26) 스텝다운 — step-down
/*  40cm 스텝박스 위에서 한 발(왼발)로 지지 — 반대 발(오른발)을 박스 바로 뒤로 내려 발끝만 톡(뒤꿈치 z≈-0.33), 상체 살짝 앞으로·두 팔 앞으로
/* ------------------------------------------------------------------ */
const STEP_DOWN_PRESET: MotionClip = {
  version: 1,
  exerciseId: "step-down",
  name: "스텝다운",
  duration: 4,
  interpolation: "smooth",
  prop: "step-box",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("step-down-0", 0, "박스 위에 서기 (발 뒤쪽 끝)", pose({ leftShoulder: [-2, 0, 8], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -8], rightElbow: [-6, 0, 0], leftHip: [1.25, 0, 0], leftKnee: [11.94, 0, 0], leftAnkle: [-13.19, 0, 0], rightHip: [1.25, 0, 0], rightKnee: [11.94, 0, 0], rightAnkle: [-13.19, 0, 0] }, 0.395, 0)),
    kf("step-down-m20", 0.2, "뒷발을 박스 뒤로 뺌", pose({ pelvis: [4, 0, 0], spine: [-0.5, 0, 0], chest: [-0.5, 0, 0], neck: [-3, 0, 0], leftShoulder: [-31, 0, 8], leftElbow: [-5.5, 0, 0], rightShoulder: [-31, 0, -8], rightElbow: [-5.5, 0, 0], leftHip: [-20.66, 0, 0], leftKnee: [47.33, 0, 0], leftAnkle: [-30.68, 0, 0], rightHip: [-14.71, 0, 0], rightKnee: [45.47, 0, 0], rightAnkle: [-26.77, 0, 0] }, 0.332, -0.005)),
    kf("step-down-wa", 0.4, "뒷발을 박스 뒤로 뺌", pose({ pelvis: [8, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6, 0, 0], leftShoulder: [-60, 0, 8], leftElbow: [-5, 0, 0], rightShoulder: [-60, 0, -8], rightElbow: [-5, 0, 0], leftHip: [-34.37, 0, 0], leftKnee: [66.26, 0, 0], leftAnkle: [-39.89, 0, 0], rightHip: [-30.66, 0, 0], rightKnee: [79, 0, 0], rightAnkle: [-40.35, 0, 0] }, 0.27, -0.01)),
    kf("step-down-m50", 0.5, "뒷발을 박스 뒤에 둠", pose({ pelvis: [8.75, 0, 0], spine: [-1.25, 0, 0], chest: [-1.25, 0, 0], neck: [-6.5, 0, 0], leftShoulder: [-62, 0, 8], leftElbow: [-5, 0, 0], rightShoulder: [-62, 0, -8], rightElbow: [-5, 0, 0], leftHip: [-37.21, 0, 0], leftKnee: [70.14, 0, 0], leftAnkle: [-41.67, 0, 0], rightHip: [-16.32, 0, 0], rightKnee: [66.19, 0, 0], rightAnkle: [-43.12, 0, 0] }, 0.255, -0.013)),
    kf("step-down-wd", 0.6, "뒷발을 박스 뒤에 둠", pose({ pelvis: [9.5, 0, 0], spine: [-1.5, 0, 0], chest: [-1.5, 0, 0], neck: [-7, 0, 0], leftShoulder: [-64, 0, 8], leftElbow: [-5, 0, 0], rightShoulder: [-64, 0, -8], rightElbow: [-5, 0, 0], leftHip: [-39.97, 0, 0], leftKnee: [73.82, 0, 0], leftAnkle: [-43.36, 0, 0], rightHip: [-1.98, 0, 0], rightKnee: [53.38, 0, 0], rightAnkle: [-45.9, 0, 0] }, 0.24, -0.015)),
    kf("step-down-m70", 0.7, "뒷발 내려가는 중", pose({ pelvis: [10.5, 0, 0], spine: [-1.5, 0, 0], chest: [-1.5, 0, 0], neck: [-7.5, 0, 0], leftShoulder: [-67, 0, 8], leftElbow: [-4.75, 0, 0], rightShoulder: [-67, 0, -8], rightElbow: [-4.75, 0, 0], leftHip: [-44.95, 0, 0], leftKnee: [81.8, 0, 0], leftAnkle: [-47.35, 0, 0], rightHip: [0.53, 0, 0], rightKnee: [44.67, 0, 0], rightAnkle: [-20.7, 0, 0] }, 0.205, -0.018)),
    kf("step-down-wd2", 0.8, "뒷발 내려가는 중", pose({ pelvis: [11.5, 0, 0], spine: [-1.5, 0, 0], chest: [-1.5, 0, 0], neck: [-8, 0, 0], leftShoulder: [-70, 0, 8], leftElbow: [-4.5, 0, 0], rightShoulder: [-70, 0, -8], rightElbow: [-4.5, 0, 0], leftHip: [-49.63, 0, 0], leftKnee: [89.18, 0, 0], leftAnkle: [-51.05, 0, 0], rightHip: [3.04, 0, 0], rightKnee: [35.95, 0, 0], rightAnkle: [4.5, 0, 0] }, 0.17, -0.02)),
    kf("step-down-m95", 0.95, "뒷발 내려가는 중", pose({ pelvis: [13, 0, 0], spine: [-1.75, 0, 0], chest: [-1.75, 0, 0], neck: [-9, 0, 0], leftShoulder: [-75, 0, 8], leftElbow: [-4.25, 0, 0], rightShoulder: [-75, 0, -8], rightElbow: [-4.25, 0, 0], leftHip: [-54.23, 0, 0], leftKnee: [95.12, 0, 0], leftAnkle: [-53.89, 0, 0], rightHip: [2.06, 0, 0], rightKnee: [31.19, 0, 0], rightAnkle: [6.25, 0, 0] }, 0.14, -0.023)),
    kf("step-down-wb", 1.1, "뒷발 내려가는 중", pose({ pelvis: [14.5, 0, 0], spine: [-2, 0, 0], chest: [-2, 0, 0], neck: [-10, 0, 0], leftShoulder: [-80, 0, 8], leftElbow: [-4, 0, 0], rightShoulder: [-80, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-58.71, 0, 0], leftKnee: [100.79, 0, 0], leftAnkle: [-56.58, 0, 0], rightHip: [1.07, 0, 0], rightKnee: [26.43, 0, 0], rightAnkle: [8, 0, 0] }, 0.11, -0.025)),
    kf("step-down-m130", 1.3, "최저 (뒷발 발끝 톡)", pose({ pelvis: [16.25, 0, 0], spine: [-2, 0, 0], chest: [-2, 0, 0], neck: [-11, 0, 0], leftShoulder: [-86, 0, 8], leftElbow: [-4, 0, 0], rightShoulder: [-86, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-64, 0, 0], leftKnee: [106.29, 0, 0], leftAnkle: [-58.54, 0, 0], rightHip: [1.04, 0, 0], rightKnee: [16.66, 0, 0], rightAnkle: [18.55, 0, 0] }, 0.08, -0.032)),
    kf("step-down-1", 1.5, "최저 (뒷발 발끝 톡)", pose({ pelvis: [18, 0, 0], spine: [-2, 0, 0], chest: [-2, 0, 0], neck: [-12, 0, 0], leftShoulder: [-92, 0, 8], leftElbow: [-4, 0, 0], rightShoulder: [-92, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-69.29, 0, 0], leftKnee: [111.58, 0, 0], leftAnkle: [-60.29, 0, 0], rightHip: [1.02, 0, 0], rightKnee: [6.89, 0, 0], rightAnkle: [29.09, 0, 0] }, 0.05, -0.04)),
    kf("step-down-2", 1.9, "최저 유지", pose({ pelvis: [18, 0, 0], spine: [-2, 0, 0], chest: [-2, 0, 0], neck: [-12, 0, 0], leftShoulder: [-92, 0, 8], leftElbow: [-4, 0, 0], rightShoulder: [-92, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-69.29, 0, 0], leftKnee: [111.58, 0, 0], leftAnkle: [-60.29, 0, 0], rightHip: [1.02, 0, 0], rightKnee: [6.89, 0, 0], rightAnkle: [29.09, 0, 0] }, 0.05, -0.04)),
    kf("step-down-m217", 2.17, "밀어 올라오는 중", pose({ pelvis: [16.25, 0, 0], spine: [-2, 0, 0], chest: [-2, 0, 0], neck: [-11, 0, 0], leftShoulder: [-86, 0, 8], leftElbow: [-4, 0, 0], rightShoulder: [-86, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-64, 0, 0], leftKnee: [106.29, 0, 0], leftAnkle: [-58.54, 0, 0], rightHip: [1.04, 0, 0], rightKnee: [16.66, 0, 0], rightAnkle: [18.55, 0, 0] }, 0.08, -0.033)),
    kf("step-down-wb2", 2.45, "밀어 올라오는 중", pose({ pelvis: [14.5, 0, 0], spine: [-2, 0, 0], chest: [-2, 0, 0], neck: [-10, 0, 0], leftShoulder: [-80, 0, 8], leftElbow: [-4, 0, 0], rightShoulder: [-80, 0, -8], rightElbow: [-4, 0, 0], leftHip: [-58.71, 0, 0], leftKnee: [100.79, 0, 0], leftAnkle: [-56.58, 0, 0], rightHip: [1.07, 0, 0], rightKnee: [26.43, 0, 0], rightAnkle: [8, 0, 0] }, 0.11, -0.025)),
    kf("step-down-m258", 2.58, "뒷발을 위로 들며", pose({ pelvis: [13, 0, 0], spine: [-1.75, 0, 0], chest: [-1.75, 0, 0], neck: [-9, 0, 0], leftShoulder: [-75, 0, 8], leftElbow: [-4.25, 0, 0], rightShoulder: [-75, 0, -8], rightElbow: [-4.25, 0, 0], leftHip: [-54.23, 0, 0], leftKnee: [95.12, 0, 0], leftAnkle: [-53.89, 0, 0], rightHip: [2.06, 0, 0], rightKnee: [31.19, 0, 0], rightAnkle: [6.25, 0, 0] }, 0.14, -0.022)),
    kf("step-down-wd2b", 2.7, "뒷발을 위로 들며", pose({ pelvis: [11.5, 0, 0], spine: [-1.5, 0, 0], chest: [-1.5, 0, 0], neck: [-8, 0, 0], leftShoulder: [-70, 0, 8], leftElbow: [-4.5, 0, 0], rightShoulder: [-70, 0, -8], rightElbow: [-4.5, 0, 0], leftHip: [-49.63, 0, 0], leftKnee: [89.18, 0, 0], leftAnkle: [-51.05, 0, 0], rightHip: [3.04, 0, 0], rightKnee: [35.95, 0, 0], rightAnkle: [4.5, 0, 0] }, 0.17, -0.02)),
    kf("step-down-m283", 2.83, "뒷발을 위로 들며", pose({ pelvis: [10.5, 0, 0], spine: [-1.5, 0, 0], chest: [-1.5, 0, 0], neck: [-7.5, 0, 0], leftShoulder: [-67, 0, 8], leftElbow: [-4.75, 0, 0], rightShoulder: [-67, 0, -8], rightElbow: [-4.75, 0, 0], leftHip: [-45.92, 0, 0], leftKnee: [83.95, 0, 0], leftAnkle: [-48.54, 0, 0], rightHip: [-0.62, 0, 0], rightKnee: [48.36, 0, 0], rightAnkle: [-23.24, 0, 0] }, 0.195, -0.018)),
    kf("step-down-wc", 2.95, "뒷발을 위로 들며", pose({ pelvis: [9.5, 0, 0], spine: [-1.5, 0, 0], chest: [-1.5, 0, 0], neck: [-7, 0, 0], leftShoulder: [-64, 0, 8], leftElbow: [-5, 0, 0], rightShoulder: [-64, 0, -8], rightElbow: [-5, 0, 0], leftHip: [-42.07, 0, 0], leftKnee: [78.44, 0, 0], leftAnkle: [-45.87, 0, 0], rightHip: [-4.28, 0, 0], rightKnee: [60.76, 0, 0], rightAnkle: [-50.99, 0, 0] }, 0.22, -0.015)),
    kf("step-down-m308", 3.08, "뒷발을 박스 위로", pose({ pelvis: [8.75, 0, 0], spine: [-1.25, 0, 0], chest: [-1.25, 0, 0], neck: [-6.5, 0, 0], leftShoulder: [-62, 0, 8], leftElbow: [-5, 0, 0], rightShoulder: [-62, 0, -8], rightElbow: [-5, 0, 0], leftHip: [-38.33, 0, 0], leftKnee: [72.58, 0, 0], leftAnkle: [-43, 0, 0], rightHip: [-17.47, 0, 0], rightKnee: [69.88, 0, 0], rightAnkle: [-45.67, 0, 0] }, 0.245, -0.013)),
    kf("step-down-wa2", 3.2, "뒷발을 박스 위로", pose({ pelvis: [8, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6, 0, 0], leftShoulder: [-60, 0, 8], leftElbow: [-5, 0, 0], rightShoulder: [-60, 0, -8], rightElbow: [-5, 0, 0], leftHip: [-34.37, 0, 0], leftKnee: [66.26, 0, 0], leftAnkle: [-39.89, 0, 0], rightHip: [-30.66, 0, 0], rightKnee: [79, 0, 0], rightAnkle: [-40.35, 0, 0] }, 0.27, -0.01)),
    kf("step-down-m340", 3.4, "박스 위로 올라와 서기", pose({ pelvis: [4, 0, 0], spine: [-0.5, 0, 0], chest: [-0.5, 0, 0], neck: [-3, 0, 0], leftShoulder: [-31, 0, 8], leftElbow: [-5.5, 0, 0], rightShoulder: [-31, 0, -8], rightElbow: [-5.5, 0, 0], leftHip: [-20.66, 0, 0], leftKnee: [47.33, 0, 0], leftAnkle: [-30.68, 0, 0], rightHip: [-14.71, 0, 0], rightKnee: [45.47, 0, 0], rightAnkle: [-26.77, 0, 0] }, 0.333, -0.005)),
    kf("step-down-3", 3.6, "박스 위로 올라와 서기", pose({ leftShoulder: [-2, 0, 8], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -8], rightElbow: [-6, 0, 0], leftHip: [1.25, 0, 0], leftKnee: [11.94, 0, 0], leftAnkle: [-13.19, 0, 0], rightHip: [1.25, 0, 0], rightKnee: [11.94, 0, 0], rightAnkle: [-13.19, 0, 0] }, 0.395, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  27) 덤벨 스텝업 — dumbbell-step-up
/*  박스 앞 → 왼발을 박스 위로 → 밀어 올라 두 발 나란히(무릎 폄) → 반대 발부터 내려오기 (덤벨 소품 대신 스텝박스 소품 — 덤벨은 양손에 든 자세)
/* ------------------------------------------------------------------ */
const DUMBBELL_STEP_UP_PRESET: MotionClip = {
  version: 1,
  exerciseId: "dumbbell-step-up",
  name: "덤벨 스텝업",
  duration: 4,
  interpolation: "smooth",
  prop: "step-box",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("dumbbell-step-up-0", 0, "박스 앞에 서기", pose({ leftShoulder: [-3, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-3, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0.4)),
    kf("dumbbell-step-up-m8", 0.08, "발 들어 올리기", pose({ pelvis: [3, 0, 0], spine: [-0.5, 0, 0], chest: [-0.5, 0, 0], neck: [-1, 0, 0], leftShoulder: [-6.5, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-6.5, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-25.91, 0, 0], leftKnee: [42.17, 0, 0], leftAnkle: [-14.26, 0, 0], rightHip: [-10.51, 0, 0], rightKnee: [12.26, 0, 0], rightAnkle: [-4.75, 0, 0] }, -0.005, 0.385)),
    kf("dumbbell-step-up-l1", 0.16, "발 들어 올리기", pose({ pelvis: [6, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-2, 0, 0], leftShoulder: [-10, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-10, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-50.89, 0, 0], leftKnee: [82.46, 0, 0], leftAnkle: [-27.57, 0, 0], rightHip: [-17.15, 0, 0], rightKnee: [16.75, 0, 0], rightAnkle: [-5.6, 0, 0] }, -0.01, 0.37)),
    kf("dumbbell-step-up-m24", 0.23, "무릎 들며 발 올림", pose({ pelvis: [7, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-3, 0, 0], leftShoulder: [-11, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-11, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-64.68, 0, 0], leftKnee: [107.12, 0, 0], leftAnkle: [-37.44, 0, 0], rightHip: [-19.44, 0, 0], rightKnee: [18.75, 0, 0], rightAnkle: [-6.31, 0, 0] }, -0.013, 0.367)),
    kf("dumbbell-step-up-l1b", 0.31, "무릎 들며 발 올림", pose({ pelvis: [8, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-4, 0, 0], leftShoulder: [-12, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-12, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-78.47, 0, 0], leftKnee: [131.77, 0, 0], leftAnkle: [-47.3, 0, 0], rightHip: [-21.63, 0, 0], rightKnee: [20.53, 0, 0], rightAnkle: [-6.91, 0, 0] }, -0.015, 0.365)),
    kf("dumbbell-step-up-m39", 0.39, "박스 위로 발", pose({ pelvis: [8.5, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-4, 0, 0], leftShoulder: [-12.5, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-12.5, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-57.18, 0, 0], leftKnee: [126.9, 0, 0], leftAnkle: [-67.21, 0, 0], rightHip: [-23.9, 0, 0], rightKnee: [21.4, 0, 0], rightAnkle: [-6.01, 0, 0] }, -0.017, 0.348)),
    kf("dumbbell-step-up-l2", 0.46, "박스 위로 발", pose({ pelvis: [9, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-4, 0, 0], leftShoulder: [-13, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-13, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-35.89, 0, 0], leftKnee: [122.02, 0, 0], leftAnkle: [-87.13, 0, 0], rightHip: [-26, 0, 0], rightKnee: [21.94, 0, 0], rightAnkle: [-4.94, 0, 0] }, -0.02, 0.33)),
    kf("dumbbell-step-up-m53", 0.53, "한 발 박스 위 (스플릿)", pose({ pelvis: [10.5, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-5, 0, 0], leftShoulder: [-14.5, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-14.5, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-33.17, 0, 0], leftKnee: [115.46, 0, 0], leftAnkle: [-88.79, 0, 0], rightHip: [-27.71, 0, 0], rightKnee: [20.62, 0, 0], rightAnkle: [-3.41, 0, 0] }, -0.02, 0.32)),
    kf("dumbbell-step-up-1", 0.6, "한 발 박스 위 (스플릿)", pose({ pelvis: [12, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6, 0, 0], leftShoulder: [-16, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-16, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-30.45, 0, 0], leftKnee: [108.91, 0, 0], leftAnkle: [-90.46, 0, 0], rightHip: [-29.25, 0, 0], rightKnee: [18.98, 0, 0], rightAnkle: [-1.72, 0, 0] }, -0.02, 0.31)),
    kf("dumbbell-step-up-m85", 0.85, "밀어 올라가는 중", pose({ pelvis: [13, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-7, 0, 0], leftShoulder: [-18, 0, 9], leftElbow: [-7, 0, 0], rightShoulder: [-18, 0, -9], rightElbow: [-7, 0, 0], leftHip: [-36.62, 0, 0], leftKnee: [99.13, 0, 0], leftAnkle: [-75.51, 0, 0], rightHip: [-37.99, 0, 0], rightKnee: [29.94, 0, 0], rightAnkle: [7.55, 0, 0] }, 0.07, 0.265)),
    kf("dumbbell-step-up-2", 1.1, "밀어 올라가는 중", pose({ pelvis: [14, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-8, 0, 0], leftShoulder: [-20, 0, 9], leftElbow: [-8, 0, 0], rightShoulder: [-20, 0, -9], rightElbow: [-8, 0, 0], leftHip: [-38.99, 0, 0], leftKnee: [85.92, 0, 0], leftAnkle: [-60.93, 0, 0], rightHip: [-46.73, 0, 0], rightKnee: [40.91, 0, 0], rightAnkle: [16.82, 0, 0] }, 0.16, 0.22)),
    kf("dumbbell-step-up-m123", 1.23, "뒷발을 박스 위로 올림", pose({ pelvis: [12, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6.5, 0, 0], leftShoulder: [-18, 0, 9], leftElbow: [-8, 0, 0], rightShoulder: [-18, 0, -9], rightElbow: [-8, 0, 0], leftHip: [-36.25, 0, 0], leftKnee: [73.42, 0, 0], leftAnkle: [-49.17, 0, 0], rightHip: [-53.94, 0, 0], rightKnee: [52.35, 0, 0], rightAnkle: [9.08, 0, 0] }, 0.23, 0.175)),
    kf("dumbbell-step-up-2b", 1.35, "뒷발을 박스 위로 올림", pose({ pelvis: [10, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-5, 0, 0], leftShoulder: [-16, 0, 9], leftElbow: [-8, 0, 0], rightShoulder: [-16, 0, -9], rightElbow: [-8, 0, 0], leftHip: [-30.74, 0, 0], leftKnee: [57.21, 0, 0], leftAnkle: [-36.47, 0, 0], rightHip: [-61.15, 0, 0], rightKnee: [63.8, 0, 0], rightAnkle: [1.35, 0, 0] }, 0.3, 0.13)),
    kf("dumbbell-step-up-m155", 1.55, "박스 위에 두 발 (무릎 폄)", pose({ pelvis: [5, 0, 0], spine: [-0.5, 0, 0], chest: [-0.5, 0, 0], neck: [-2.5, 0, 0], leftShoulder: [-9.5, 0, 9], leftElbow: [-7, 0, 0], rightShoulder: [-9.5, 0, -9], rightElbow: [-7, 0, 0], leftHip: [-20.54, 0, 0], leftKnee: [40.73, 0, 0], leftAnkle: [-25.19, 0, 0], rightHip: [-30.21, 0, 0], rightKnee: [33.31, 0, 0], rightAnkle: [-1.11, 0, 0] }, 0.352, 0.09)),
    kf("dumbbell-step-up-3", 1.75, "박스 위에 두 발 (무릎 폄)", pose({ leftShoulder: [-3, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-3, 0, -9], rightElbow: [-6, 0, 0], leftHip: [0.74, 0, 0], leftKnee: [2.83, 0, 0], leftAnkle: [-3.56, 0, 0], rightHip: [0.74, 0, 0], rightKnee: [2.83, 0, 0], rightAnkle: [-3.56, 0, 0] }, 0.405, 0.05)),
    kf("dumbbell-step-up-4", 2.2, "정점 유지 (1초)", pose({ leftShoulder: [-3, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-3, 0, -9], rightElbow: [-6, 0, 0], leftHip: [0.74, 0, 0], leftKnee: [2.83, 0, 0], leftAnkle: [-3.56, 0, 0], rightHip: [0.74, 0, 0], rightKnee: [2.83, 0, 0], rightAnkle: [-3.56, 0, 0] }, 0.405, 0.05)),
    kf("dumbbell-step-up-m235", 2.35, "반대 발 내려놓는 중", pose({ pelvis: [3.5, 0, 0], spine: [-0.5, 0, 0], chest: [-0.5, 0, 0], neck: [-2, 0, 0], leftShoulder: [-7.5, 0, 9], leftElbow: [-6.5, 0, 0], rightShoulder: [-7.5, 0, -9], rightElbow: [-6.5, 0, 0], leftHip: [-20.26, 0, 0], leftKnee: [41.2, 0, 0], leftAnkle: [-24.44, 0, 0], rightHip: [-29.63, 0, 0], rightKnee: [27.17, 0, 0], rightAnkle: [4.96, 0, 0] }, 0.353, 0.075)),
    kf("dumbbell-step-up-d1", 2.5, "반대 발 내려놓는 중", pose({ pelvis: [7, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-4, 0, 0], leftShoulder: [-12, 0, 9], leftElbow: [-7, 0, 0], rightShoulder: [-12, 0, -9], rightElbow: [-7, 0, 0], leftHip: [-30.38, 0, 0], leftKnee: [58.31, 0, 0], leftAnkle: [-34.93, 0, 0], rightHip: [-60, 0, 0], rightKnee: [51.52, 0, 0], rightAnkle: [13.48, 0, 0] }, 0.3, 0.1)),
    kf("dumbbell-step-up-m261", 2.61, "반대 발 내려놓는 중", pose({ pelvis: [9, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-5, 0, 0], leftShoulder: [-14, 0, 9], leftElbow: [-7, 0, 0], rightShoulder: [-14, 0, -9], rightElbow: [-7, 0, 0], leftHip: [-35.6, 0, 0], leftKnee: [80.12, 0, 0], leftAnkle: [-53.52, 0, 0], rightHip: [-49.75, 0, 0], rightKnee: [40.41, 0, 0], rightAnkle: [15.34, 0, 0] }, 0.2, 0.175)),
    kf("dumbbell-step-up-d2", 2.72, "반대 발 내려놓는 중", pose({ pelvis: [11, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6, 0, 0], leftShoulder: [-16, 0, 9], leftElbow: [-7, 0, 0], rightShoulder: [-16, 0, -9], rightElbow: [-7, 0, 0], leftHip: [-35.09, 0, 0], leftKnee: [95, 0, 0], leftAnkle: [-70.91, 0, 0], rightHip: [-39.5, 0, 0], rightKnee: [29.29, 0, 0], rightAnkle: [17.2, 0, 0] }, 0.1, 0.25)),
    kf("dumbbell-step-up-m284", 2.83, "한 발 박스 위 (내려오기)", pose({ pelvis: [11.5, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6, 0, 0], leftShoulder: [-16, 0, 9], leftElbow: [-6.5, 0, 0], rightShoulder: [-16, 0, -9], rightElbow: [-6.5, 0, 0], leftHip: [-33.61, 0, 0], leftKnee: [102.68, 0, 0], leftAnkle: [-80.57, 0, 0], rightHip: [-34.38, 0, 0], rightKnee: [24.13, 0, 0], rightAnkle: [7.74, 0, 0] }, 0.04, 0.28)),
    kf("dumbbell-step-up-5", 2.95, "한 발 박스 위 (내려오기)", pose({ pelvis: [12, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6, 0, 0], leftShoulder: [-16, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-16, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-30.45, 0, 0], leftKnee: [108.91, 0, 0], leftAnkle: [-90.46, 0, 0], rightHip: [-29.25, 0, 0], rightKnee: [18.98, 0, 0], rightAnkle: [-1.72, 0, 0] }, -0.02, 0.31)),
    kf("dumbbell-step-up-m308", 3.08, "마지막 발 내려놓기", pose({ pelvis: [9, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-4.5, 0, 0], leftShoulder: [-13.5, 0, 9], leftElbow: [-6.5, 0, 0], rightShoulder: [-13.5, 0, -9], rightElbow: [-6.5, 0, 0], leftHip: [-27.32, 0, 0], leftKnee: [96.72, 0, 0], leftAnkle: [-74.41, 0, 0], rightHip: [-14.3, 0, 0], rightKnee: [0.01, 0, 0], rightAnkle: [5.28, 0, 0] }, 0.09, 0.33)),
    kf("dumbbell-step-up-d3", 3.2, "마지막 발 내려놓기", pose({ pelvis: [6, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-3, 0, 0], leftShoulder: [-11, 0, 9], leftElbow: [-7, 0, 0], rightShoulder: [-11, 0, -9], rightElbow: [-7, 0, 0], leftHip: [-24.18, 0, 0], leftKnee: [84.54, 0, 0], leftAnkle: [-58.36, 0, 0], rightHip: [-9.34, 0, 0], rightKnee: [0.01, 0, 0], rightAnkle: [3.33, 0, 0] }, 0.2, 0.35)),
    kf("dumbbell-step-up-m328", 3.28, "마지막 발 내려놓기", pose({ pelvis: [6, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-3, 0, 0], leftShoulder: [-11, 0, 9], leftElbow: [-7, 0, 0], rightShoulder: [-11, 0, -9], rightElbow: [-7, 0, 0], leftHip: [-35.14, 0, 0], leftKnee: [78.95, 0, 0], leftAnkle: [-38.81, 0, 0], rightHip: [-9.72, 0, 0], rightAnkle: [3.72, 0, 0] }, 0.25, 0.34)),
    kf("dumbbell-step-up-d3b", 3.36, "마지막 발 내려놓기", pose({ pelvis: [6, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-3, 0, 0], leftShoulder: [-11, 0, 9], leftElbow: [-7, 0, 0], rightShoulder: [-11, 0, -9], rightElbow: [-7, 0, 0], leftHip: [-46.11, 0, 0], leftKnee: [73.36, 0, 0], leftAnkle: [-19.25, 0, 0], rightHip: [-10.08, 0, 0], rightKnee: [0.01, 0, 0], rightAnkle: [4.07, 0, 0] }, 0.3, 0.33)),
    kf("dumbbell-step-up-m345", 3.45, "마지막 발 내려놓기", pose({ pelvis: [5, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-2.5, 0, 0], leftShoulder: [-9, 0, 9], leftElbow: [-6.5, 0, 0], rightShoulder: [-9, 0, -9], rightElbow: [-6.5, 0, 0], leftHip: [-43.72, 0, 0], leftKnee: [73.52, 0, 0], leftAnkle: [-21.8, 0, 0], rightHip: [-8.06, 0, 0], rightKnee: [0.01, 0, 0], rightAnkle: [3.05, 0, 0] }, 0.175, 0.355)),
    kf("dumbbell-step-up-d4", 3.54, "마지막 발 내려놓기", pose({ pelvis: [4, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-2, 0, 0], leftShoulder: [-7, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-7, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-41.34, 0, 0], leftKnee: [73.69, 0, 0], leftAnkle: [-24.34, 0, 0], rightHip: [-5.74, 0, 0], rightKnee: [0.03, 0, 0], rightAnkle: [1.71, 0, 0] }, 0.05, 0.38)),
    kf("dumbbell-step-up-m364", 3.64, "박스 앞에 서기", pose({ pelvis: [2, 0, 0], spine: [-0.5, 0, 0], chest: [-0.5, 0, 0], neck: [-1, 0, 0], leftShoulder: [-5, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-5, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-21.14, 0, 0], leftKnee: [37.78, 0, 0], leftAnkle: [-12.64, 0, 0], rightHip: [-2.91, 0, 0], rightKnee: [0.05, 0, 0], rightAnkle: [0.87, 0, 0] }, 0.025, 0.39)),
    kf("dumbbell-step-up-6", 3.74, "박스 앞에 서기", pose({ leftShoulder: [-3, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-3, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0.4)),
  ],
};

/* ------------------------------------------------------------------ */
/*  28) 맨몸 박스 스텝업 — bodyweight-step-up
/*  맨몸 스텝업 — 스텝업과 같은 동작, 팔을 앞으로 흔들어 올라가는 느낌
/* ------------------------------------------------------------------ */
const BODYWEIGHT_STEP_UP_PRESET: MotionClip = {
  version: 1,
  exerciseId: "bodyweight-step-up",
  name: "맨몸 박스 스텝업",
  duration: 4,
  interpolation: "smooth",
  prop: "step-box",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("bodyweight-step-up-0", 0, "박스 앞에 서기", pose({ leftShoulder: [-2, 0, 8], leftElbow: [-8, 0, 0], rightShoulder: [-2, 0, -8], rightElbow: [-8, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0.4)),
    kf("bodyweight-step-up-m8", 0.08, "발 들어 올리기", pose({ pelvis: [3, 0, 0], spine: [-0.5, 0, 0], chest: [-0.5, 0, 0], neck: [-1, 0, 0], leftShoulder: [-18, 0.07, 8.5], leftElbow: [-13, 0, 0], rightShoulder: [-18, -0.07, -8.5], rightElbow: [-13, 0, 0], leftHip: [-25.91, 0, 0], leftKnee: [42.17, 0, 0], leftAnkle: [-14.26, 0, 0], rightHip: [-10.51, 0, 0], rightKnee: [12.26, 0, 0], rightAnkle: [-4.75, 0, 0] }, -0.005, 0.385)),
    kf("bodyweight-step-up-l1", 0.16, "발 들어 올리기", pose({ pelvis: [6, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-2, 0, 0], leftShoulder: [-34, 0, 9], leftElbow: [-18, 0, 0], rightShoulder: [-34, 0, -9], rightElbow: [-18, 0, 0], leftHip: [-50.89, 0, 0], leftKnee: [82.46, 0, 0], leftAnkle: [-27.57, 0, 0], rightHip: [-17.15, 0, 0], rightKnee: [16.75, 0, 0], rightAnkle: [-5.6, 0, 0] }, -0.01, 0.37)),
    kf("bodyweight-step-up-m24", 0.23, "무릎 들며 발 올림", pose({ pelvis: [7, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-3, 0, 0], leftShoulder: [-35, 0, 9], leftElbow: [-18, 0, 0], rightShoulder: [-35, 0, -9], rightElbow: [-18, 0, 0], leftHip: [-64.68, 0, 0], leftKnee: [107.12, 0, 0], leftAnkle: [-37.44, 0, 0], rightHip: [-19.44, 0, 0], rightKnee: [18.75, 0, 0], rightAnkle: [-6.31, 0, 0] }, -0.013, 0.367)),
    kf("bodyweight-step-up-l1b", 0.31, "무릎 들며 발 올림", pose({ pelvis: [8, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-4, 0, 0], leftShoulder: [-36, 0, 9], leftElbow: [-18, 0, 0], rightShoulder: [-36, 0, -9], rightElbow: [-18, 0, 0], leftHip: [-78.47, 0, 0], leftKnee: [131.77, 0, 0], leftAnkle: [-47.3, 0, 0], rightHip: [-21.63, 0, 0], rightKnee: [20.53, 0, 0], rightAnkle: [-6.91, 0, 0] }, -0.015, 0.365)),
    kf("bodyweight-step-up-m39", 0.39, "박스 위로 발", pose({ pelvis: [8.5, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-4, 0, 0], leftShoulder: [-36.5, 0, 9], leftElbow: [-18, 0, 0], rightShoulder: [-36.5, 0, -9], rightElbow: [-18, 0, 0], leftHip: [-57.18, 0, 0], leftKnee: [126.9, 0, 0], leftAnkle: [-67.21, 0, 0], rightHip: [-23.9, 0, 0], rightKnee: [21.4, 0, 0], rightAnkle: [-6.01, 0, 0] }, -0.017, 0.348)),
    kf("bodyweight-step-up-l2", 0.46, "박스 위로 발", pose({ pelvis: [9, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-4, 0, 0], leftShoulder: [-37, 0, 9], leftElbow: [-18, 0, 0], rightShoulder: [-37, 0, -9], rightElbow: [-18, 0, 0], leftHip: [-35.89, 0, 0], leftKnee: [122.02, 0, 0], leftAnkle: [-87.13, 0, 0], rightHip: [-26, 0, 0], rightKnee: [21.94, 0, 0], rightAnkle: [-4.94, 0, 0] }, -0.02, 0.33)),
    kf("bodyweight-step-up-m53", 0.53, "한 발 박스 위 (스플릿)", pose({ pelvis: [10.5, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-5, 0, 0], leftShoulder: [-38.5, 0, 9], leftElbow: [-18, 0, 0], rightShoulder: [-38.5, 0, -9], rightElbow: [-18, 0, 0], leftHip: [-33.17, 0, 0], leftKnee: [115.46, 0, 0], leftAnkle: [-88.79, 0, 0], rightHip: [-27.71, 0, 0], rightKnee: [20.62, 0, 0], rightAnkle: [-3.41, 0, 0] }, -0.02, 0.32)),
    kf("bodyweight-step-up-1", 0.6, "한 발 박스 위 (스플릿)", pose({ pelvis: [12, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6, 0, 0], leftShoulder: [-40, 0, 9], leftElbow: [-18, 0, 0], rightShoulder: [-40, 0, -9], rightElbow: [-18, 0, 0], leftHip: [-30.45, 0, 0], leftKnee: [108.91, 0, 0], leftAnkle: [-90.46, 0, 0], rightHip: [-29.25, 0, 0], rightKnee: [18.98, 0, 0], rightAnkle: [-1.72, 0, 0] }, -0.02, 0.31)),
    kf("bodyweight-step-up-m85", 0.85, "밀어 올라가는 중", pose({ pelvis: [13, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-7, 0, 0], leftShoulder: [-46, 0, 9], leftElbow: [-19, 0, 0], rightShoulder: [-46, 0, -9], rightElbow: [-19, 0, 0], leftHip: [-36.62, 0, 0], leftKnee: [99.13, 0, 0], leftAnkle: [-75.51, 0, 0], rightHip: [-37.99, 0, 0], rightKnee: [29.94, 0, 0], rightAnkle: [7.55, 0, 0] }, 0.07, 0.265)),
    kf("bodyweight-step-up-2", 1.1, "밀어 올라가는 중", pose({ pelvis: [14, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-8, 0, 0], leftShoulder: [-52, 0, 9], leftElbow: [-20, 0, 0], rightShoulder: [-52, 0, -9], rightElbow: [-20, 0, 0], leftHip: [-38.99, 0, 0], leftKnee: [85.92, 0, 0], leftAnkle: [-60.93, 0, 0], rightHip: [-46.73, 0, 0], rightKnee: [40.91, 0, 0], rightAnkle: [16.82, 0, 0] }, 0.16, 0.22)),
    kf("bodyweight-step-up-m123", 1.23, "뒷발을 박스 위로 올림", pose({ pelvis: [12, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6.5, 0, 0], leftShoulder: [-50, 0, 9], leftElbow: [-20, 0, 0], rightShoulder: [-50, 0, -9], rightElbow: [-20, 0, 0], leftHip: [-36.25, 0, 0], leftKnee: [73.42, 0, 0], leftAnkle: [-49.17, 0, 0], rightHip: [-53.94, 0, 0], rightKnee: [52.35, 0, 0], rightAnkle: [9.08, 0, 0] }, 0.23, 0.175)),
    kf("bodyweight-step-up-2b", 1.35, "뒷발을 박스 위로 올림", pose({ pelvis: [10, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-5, 0, 0], leftShoulder: [-48, 0, 9], leftElbow: [-20, 0, 0], rightShoulder: [-48, 0, -9], rightElbow: [-20, 0, 0], leftHip: [-30.74, 0, 0], leftKnee: [57.21, 0, 0], leftAnkle: [-36.47, 0, 0], rightHip: [-61.15, 0, 0], rightKnee: [63.8, 0, 0], rightAnkle: [1.35, 0, 0] }, 0.3, 0.13)),
    kf("bodyweight-step-up-m155", 1.55, "박스 위에 두 발 (무릎 폄)", pose({ pelvis: [5, 0, 0], spine: [-0.5, 0, 0], chest: [-0.5, 0, 0], neck: [-2.5, 0, 0], leftShoulder: [-25.5, 0.1, 8.5], leftElbow: [-14, 0, 0], rightShoulder: [-25.5, -0.1, -8.5], rightElbow: [-14, 0, 0], leftHip: [-20.54, 0, 0], leftKnee: [40.73, 0, 0], leftAnkle: [-25.19, 0, 0], rightHip: [-30.21, 0, 0], rightKnee: [33.31, 0, 0], rightAnkle: [-1.11, 0, 0] }, 0.352, 0.09)),
    kf("bodyweight-step-up-3", 1.75, "박스 위에 두 발 (무릎 폄)", pose({ leftShoulder: [-3, 0, 8], leftElbow: [-8, 0, 0], rightShoulder: [-3, 0, -8], rightElbow: [-8, 0, 0], leftHip: [0.74, 0, 0], leftKnee: [2.83, 0, 0], leftAnkle: [-3.56, 0, 0], rightHip: [0.74, 0, 0], rightKnee: [2.83, 0, 0], rightAnkle: [-3.56, 0, 0] }, 0.405, 0.05)),
    kf("bodyweight-step-up-4", 2.2, "정점 유지 (1초)", pose({ leftShoulder: [-3, 0, 8], leftElbow: [-8, 0, 0], rightShoulder: [-3, 0, -8], rightElbow: [-8, 0, 0], leftHip: [0.74, 0, 0], leftKnee: [2.83, 0, 0], leftAnkle: [-3.56, 0, 0], rightHip: [0.74, 0, 0], rightKnee: [2.83, 0, 0], rightAnkle: [-3.56, 0, 0] }, 0.405, 0.05)),
    kf("bodyweight-step-up-m235", 2.35, "반대 발 내려놓는 중", pose({ pelvis: [3.5, 0, 0], spine: [-0.5, 0, 0], chest: [-0.5, 0, 0], neck: [-2, 0, 0], leftShoulder: [-15, 0.05, 8.5], leftElbow: [-11, 0, 0], rightShoulder: [-15, -0.05, -8.5], rightElbow: [-11, 0, 0], leftHip: [-20.26, 0, 0], leftKnee: [41.2, 0, 0], leftAnkle: [-24.44, 0, 0], rightHip: [-29.63, 0, 0], rightKnee: [27.17, 0, 0], rightAnkle: [4.96, 0, 0] }, 0.353, 0.075)),
    kf("bodyweight-step-up-d1", 2.5, "반대 발 내려놓는 중", pose({ pelvis: [7, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-4, 0, 0], leftShoulder: [-27, 0, 9], leftElbow: [-14, 0, 0], rightShoulder: [-27, 0, -9], rightElbow: [-14, 0, 0], leftHip: [-30.38, 0, 0], leftKnee: [58.31, 0, 0], leftAnkle: [-34.93, 0, 0], rightHip: [-60, 0, 0], rightKnee: [51.52, 0, 0], rightAnkle: [13.48, 0, 0] }, 0.3, 0.1)),
    kf("bodyweight-step-up-m261", 2.61, "반대 발 내려놓는 중", pose({ pelvis: [9, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-5, 0, 0], leftShoulder: [-29, 0, 9], leftElbow: [-14, 0, 0], rightShoulder: [-29, 0, -9], rightElbow: [-14, 0, 0], leftHip: [-35.6, 0, 0], leftKnee: [80.12, 0, 0], leftAnkle: [-53.52, 0, 0], rightHip: [-49.75, 0, 0], rightKnee: [40.41, 0, 0], rightAnkle: [15.34, 0, 0] }, 0.2, 0.175)),
    kf("bodyweight-step-up-d2", 2.72, "반대 발 내려놓는 중", pose({ pelvis: [11, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6, 0, 0], leftShoulder: [-31, 0, 9], leftElbow: [-14, 0, 0], rightShoulder: [-31, 0, -9], rightElbow: [-14, 0, 0], leftHip: [-35.09, 0, 0], leftKnee: [95, 0, 0], leftAnkle: [-70.91, 0, 0], rightHip: [-39.5, 0, 0], rightKnee: [29.29, 0, 0], rightAnkle: [17.2, 0, 0] }, 0.1, 0.25)),
    kf("bodyweight-step-up-m284", 2.83, "한 발 박스 위 (내려오기)", pose({ pelvis: [11.5, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6, 0, 0], leftShoulder: [-35.5, 0, 9], leftElbow: [-16, 0, 0], rightShoulder: [-35.5, 0, -9], rightElbow: [-16, 0, 0], leftHip: [-33.61, 0, 0], leftKnee: [102.68, 0, 0], leftAnkle: [-80.57, 0, 0], rightHip: [-34.38, 0, 0], rightKnee: [24.13, 0, 0], rightAnkle: [7.74, 0, 0] }, 0.04, 0.28)),
    kf("bodyweight-step-up-5", 2.95, "한 발 박스 위 (내려오기)", pose({ pelvis: [12, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6, 0, 0], leftShoulder: [-40, 0, 9], leftElbow: [-18, 0, 0], rightShoulder: [-40, 0, -9], rightElbow: [-18, 0, 0], leftHip: [-30.45, 0, 0], leftKnee: [108.91, 0, 0], leftAnkle: [-90.46, 0, 0], rightHip: [-29.25, 0, 0], rightKnee: [18.98, 0, 0], rightAnkle: [-1.72, 0, 0] }, -0.02, 0.31)),
    kf("bodyweight-step-up-m308", 3.08, "마지막 발 내려놓기", pose({ pelvis: [9, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-4.5, 0, 0], leftShoulder: [-33, 0, 9], leftElbow: [-16, 0, 0], rightShoulder: [-33, 0, -9], rightElbow: [-16, 0, 0], leftHip: [-27.32, 0, 0], leftKnee: [96.72, 0, 0], leftAnkle: [-74.41, 0, 0], rightHip: [-14.3, 0, 0], rightKnee: [0.01, 0, 0], rightAnkle: [5.28, 0, 0] }, 0.09, 0.33)),
    kf("bodyweight-step-up-d3", 3.2, "마지막 발 내려놓기", pose({ pelvis: [6, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-3, 0, 0], leftShoulder: [-26, 0, 9], leftElbow: [-14, 0, 0], rightShoulder: [-26, 0, -9], rightElbow: [-14, 0, 0], leftHip: [-24.18, 0, 0], leftKnee: [84.54, 0, 0], leftAnkle: [-58.36, 0, 0], rightHip: [-9.34, 0, 0], rightKnee: [0.01, 0, 0], rightAnkle: [3.33, 0, 0] }, 0.2, 0.35)),
    kf("bodyweight-step-up-m328", 3.28, "마지막 발 내려놓기", pose({ pelvis: [6, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-3, 0, 0], leftShoulder: [-26, 0, 9], leftElbow: [-14, 0, 0], rightShoulder: [-26, 0, -9], rightElbow: [-14, 0, 0], leftHip: [-35.14, 0, 0], leftKnee: [78.95, 0, 0], leftAnkle: [-38.81, 0, 0], rightHip: [-9.72, 0, 0], rightAnkle: [3.72, 0, 0] }, 0.25, 0.34)),
    kf("bodyweight-step-up-d3b", 3.36, "마지막 발 내려놓기", pose({ pelvis: [6, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-3, 0, 0], leftShoulder: [-26, 0, 9], leftElbow: [-14, 0, 0], rightShoulder: [-26, 0, -9], rightElbow: [-14, 0, 0], leftHip: [-46.11, 0, 0], leftKnee: [73.36, 0, 0], leftAnkle: [-19.25, 0, 0], rightHip: [-10.08, 0, 0], rightKnee: [0.01, 0, 0], rightAnkle: [4.07, 0, 0] }, 0.3, 0.33)),
    kf("bodyweight-step-up-m345", 3.45, "마지막 발 내려놓기", pose({ pelvis: [5, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-2.5, 0, 0], leftShoulder: [-16, 0.04, 8.5], leftElbow: [-11, 0, 0], rightShoulder: [-16, -0.04, -8.5], rightElbow: [-11, 0, 0], leftHip: [-43.72, 0, 0], leftKnee: [73.52, 0, 0], leftAnkle: [-21.8, 0, 0], rightHip: [-8.06, 0, 0], rightKnee: [0.01, 0, 0], rightAnkle: [3.05, 0, 0] }, 0.175, 0.355)),
    kf("bodyweight-step-up-d4", 3.54, "마지막 발 내려놓기", pose({ pelvis: [4, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-2, 0, 0], leftShoulder: [-6, 0, 8], leftElbow: [-8, 0, 0], rightShoulder: [-6, 0, -8], rightElbow: [-8, 0, 0], leftHip: [-41.34, 0, 0], leftKnee: [73.69, 0, 0], leftAnkle: [-24.34, 0, 0], rightHip: [-5.74, 0, 0], rightKnee: [0.03, 0, 0], rightAnkle: [1.71, 0, 0] }, 0.05, 0.38)),
    kf("bodyweight-step-up-m364", 3.64, "박스 앞에 서기", pose({ pelvis: [2, 0, 0], spine: [-0.5, 0, 0], chest: [-0.5, 0, 0], neck: [-1, 0, 0], leftShoulder: [-4, 0, 8], leftElbow: [-8, 0, 0], rightShoulder: [-4, 0, -8], rightElbow: [-8, 0, 0], leftHip: [-21.14, 0, 0], leftKnee: [37.78, 0, 0], leftAnkle: [-12.64, 0, 0], rightHip: [-2.91, 0, 0], rightKnee: [0.05, 0, 0], rightAnkle: [0.87, 0, 0] }, 0.025, 0.39)),
    kf("bodyweight-step-up-6", 3.74, "박스 앞에 서기", pose({ leftShoulder: [-2, 0, 8], leftElbow: [-8, 0, 0], rightShoulder: [-2, 0, -8], rightElbow: [-8, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0.4)),
  ],
};

/* ------------------------------------------------------------------ */
/*  29) 양발 카프레이즈 — calf-raise-straight
/*  서서 두 발 뒤꿈치 최대(+30°) → 3초 천천히 내림. 발끝을 축으로 발뒤꿈치·골반이 함께 올라간다
/* ------------------------------------------------------------------ */
const CALF_RAISE_STRAIGHT_PRESET: MotionClip = {
  version: 1,
  exerciseId: "calf-raise-straight",
  name: "양발 카프레이즈",
  duration: 5,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("crs-0", 0, "뒤꿈치 내림", pose({ leftShoulder: [0, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0.001, 0)),
    kf("calf-raise-straight-m15", 0.15, "뒤꿈치 최대", pose({ leftShoulder: [0, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-1.71, 0, 0], leftKnee: [2.1, 0, 0], leftAnkle: [4.3, 0, 0], rightHip: [-1.71, 0, 0], rightKnee: [2.1, 0, 0], rightAnkle: [4.3, 0, 0] }, 0.015, -0.003)),
    kf("calf-raise-straight-m30", 0.3, "뒤꿈치 최대", pose({ leftShoulder: [0, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-3.42, 0, 0], leftKnee: [2.59, 0, 0], leftAnkle: [15.83, 0, 0], rightHip: [-3.42, 0, 0], rightKnee: [2.59, 0, 0], rightAnkle: [15.83, 0, 0] }, 0.044, -0.005)),
    kf("calf-raise-straight-m45", 0.45, "뒤꿈치 최대", pose({ leftShoulder: [0, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-5.12, 0, 0], leftKnee: [3.08, 0, 0], leftAnkle: [27.35, 0, 0], rightHip: [-5.12, 0, 0], rightKnee: [3.08, 0, 0], rightAnkle: [27.35, 0, 0] }, 0.068, -0.003)),
    kf("crs-1", 0.6, "뒤꿈치 최대", pose({ leftShoulder: [0, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-5.89, 0, 0], leftKnee: [3.3, 0, 0], leftAnkle: [32.59, 0, 0], rightHip: [-5.89, 0, 0], rightKnee: [3.3, 0, 0], rightAnkle: [32.59, 0, 0] }, 0.078, 0)),
    kf("crs-2", 1.4, "정점 유지", pose({ leftShoulder: [0, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-5.89, 0, 0], leftKnee: [3.3, 0, 0], leftAnkle: [32.59, 0, 0], rightHip: [-5.89, 0, 0], rightKnee: [3.3, 0, 0], rightAnkle: [32.59, 0, 0] }, 0.078, 0)),
    kf("calf-raise-straight-m213", 2.13, "천천히 내림 (3초)", pose({ leftShoulder: [0, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-5.12, 0, 0], leftKnee: [3.08, 0, 0], leftAnkle: [27.35, 0, 0], rightHip: [-5.12, 0, 0], rightKnee: [3.08, 0, 0], rightAnkle: [27.35, 0, 0] }, 0.068, -0.003)),
    kf("calf-raise-straight-m285", 2.85, "천천히 내림 (3초)", pose({ leftShoulder: [0, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-3.42, 0, 0], leftKnee: [2.59, 0, 0], leftAnkle: [15.83, 0, 0], rightHip: [-3.42, 0, 0], rightKnee: [2.59, 0, 0], rightAnkle: [15.83, 0, 0] }, 0.044, -0.005)),
    kf("calf-raise-straight-m358", 3.57, "천천히 내림 (3초)", pose({ leftShoulder: [0, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-1.71, 0, 0], leftKnee: [2.1, 0, 0], leftAnkle: [4.3, 0, 0], rightHip: [-1.71, 0, 0], rightKnee: [2.1, 0, 0], rightAnkle: [4.3, 0, 0] }, 0.015, -0.003)),
    kf("crs-3", 4.3, "천천히 내림 (3초)", pose({ leftShoulder: [0, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0.001, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  30) 계단 카프레이즈 (무릎 살짝 굽힘) — calf-raise-bent
/*  박스 뒤 모서리에 발 앞부분만 걸치고 무릎 18° 굽힘 — 뒤꿈치 최대(박스 위로) ↔ 박스 아래로 깊게 내림
/* ------------------------------------------------------------------ */
const CALF_RAISE_BENT_PRESET: MotionClip = {
  version: 1,
  exerciseId: "calf-raise-bent",
  name: "계단 카프레이즈 (무릎 살짝 굽힘)",
  duration: 5,
  interpolation: "smooth",
  prop: "step-box",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("crb-0", 0, "뒤꿈치 내림 (박스 아래로)", pose({ leftShoulder: [0, 0, 12], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -12], rightElbow: [-14, 0, 0], leftHip: [-6.14, 0, 0], leftKnee: [18.04, 0, 0], leftAnkle: [-27.9, 0, 0], rightHip: [-6.14, 0, 0], rightKnee: [18.04, 0, 0], rightAnkle: [-27.9, 0, 0] }, 0.343, -0.4)),
    kf("calf-raise-bent-m20", 0.2, "뒤꿈치 최대", pose({ leftShoulder: [0, 0, 12], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -12], rightElbow: [-14, 0, 0], leftHip: [-6.81, 0, 0], leftKnee: [17.99, 0, 0], leftAnkle: [-20.61, 0, 0], rightHip: [-6.81, 0, 0], rightKnee: [17.99, 0, 0], rightAnkle: [-20.61, 0, 0] }, 0.365, -0.406)),
    kf("calf-raise-bent-m40", 0.4, "뒤꿈치 최대", pose({ leftShoulder: [0, 0, 12], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -12], rightElbow: [-14, 0, 0], leftHip: [-8.29, 0, 0], leftKnee: [17.87, 0, 0], leftAnkle: [-4.58, 0, 0], rightHip: [-8.29, 0, 0], rightKnee: [17.87, 0, 0], rightAnkle: [-4.58, 0, 0] }, 0.411, -0.411)),
    kf("calf-raise-bent-m60", 0.6, "뒤꿈치 최대", pose({ leftShoulder: [0, 0, 12], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -12], rightElbow: [-14, 0, 0], leftHip: [-9.77, 0, 0], leftKnee: [17.76, 0, 0], leftAnkle: [11.45, 0, 0], rightHip: [-9.77, 0, 0], rightKnee: [17.76, 0, 0], rightAnkle: [11.45, 0, 0] }, 0.451, -0.406)),
    kf("crb-1", 0.8, "뒤꿈치 최대", pose({ leftShoulder: [0, 0, 12], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -12], rightElbow: [-14, 0, 0], leftHip: [-10.45, 0, 0], leftKnee: [17.71, 0, 0], leftAnkle: [18.74, 0, 0], rightHip: [-10.45, 0, 0], rightKnee: [17.71, 0, 0], rightAnkle: [18.74, 0, 0] }, 0.466, -0.4)),
    kf("crb-2", 1.8, "정점 유지 (1초)", pose({ leftShoulder: [0, 0, 12], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -12], rightElbow: [-14, 0, 0], leftHip: [-10.45, 0, 0], leftKnee: [17.71, 0, 0], leftAnkle: [18.74, 0, 0], rightHip: [-10.45, 0, 0], rightKnee: [17.71, 0, 0], rightAnkle: [18.74, 0, 0] }, 0.466, -0.4)),
    kf("calf-raise-bent-m240", 2.4, "천천히 내림 (박스 아래로)", pose({ leftShoulder: [0, 0, 12], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -12], rightElbow: [-14, 0, 0], leftHip: [-9.77, 0, 0], leftKnee: [17.76, 0, 0], leftAnkle: [11.45, 0, 0], rightHip: [-9.77, 0, 0], rightKnee: [17.76, 0, 0], rightAnkle: [11.45, 0, 0] }, 0.451, -0.406)),
    kf("calf-raise-bent-m300", 3, "천천히 내림 (박스 아래로)", pose({ leftShoulder: [0, 0, 12], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -12], rightElbow: [-14, 0, 0], leftHip: [-8.29, 0, 0], leftKnee: [17.87, 0, 0], leftAnkle: [-4.58, 0, 0], rightHip: [-8.29, 0, 0], rightKnee: [17.87, 0, 0], rightAnkle: [-4.58, 0, 0] }, 0.411, -0.411)),
    kf("calf-raise-bent-m360", 3.6, "천천히 내림 (박스 아래로)", pose({ leftShoulder: [0, 0, 12], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -12], rightElbow: [-14, 0, 0], leftHip: [-6.81, 0, 0], leftKnee: [17.99, 0, 0], leftAnkle: [-20.61, 0, 0], rightHip: [-6.81, 0, 0], rightKnee: [17.99, 0, 0], rightAnkle: [-20.61, 0, 0] }, 0.365, -0.406)),
    kf("crb-3", 4.2, "천천히 내림 (박스 아래로)", pose({ leftShoulder: [0, 0, 12], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -12], rightElbow: [-14, 0, 0], leftHip: [-6.14, 0, 0], leftKnee: [18.04, 0, 0], leftAnkle: [-27.9, 0, 0], rightHip: [-6.14, 0, 0], rightKnee: [18.04, 0, 0], rightAnkle: [-27.9, 0, 0] }, 0.343, -0.4)),
  ],
};

/* ------------------------------------------------------------------ */
/*  31) 중량 시티드 카프레이즈 — weighted-seated-calf-raise
/*  스텝박스에 앉아 무릎 90° — 두 손을 무릎 위 허벅지에 얹고(무게) 발뒤꿈치 최대 → 2초 천천히 내림
/* ------------------------------------------------------------------ */
const WEIGHTED_SEATED_CALF_RAISE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "weighted-seated-calf-raise",
  name: "중량 시티드 카프레이즈",
  duration: 4,
  interpolation: "smooth",
  prop: "step-box",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("wscr-0", 0, "뒤꿈치 내림", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], chest: [5, 0, 0], neck: [-5, 0, 0], leftShoulder: [-15.49, -0.37, -14.8], leftElbow: [-66.11, 0, 0], rightShoulder: [-15.49, 0.37, 14.8], rightElbow: [-66.11, 0, 0], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [5, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [5, 0, 0] }, -0.436, 0)),
    kf("weighted-seated-calf-raise-m18", 0.17, "뒤꿈치 최대", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], chest: [5, 0, 0], neck: [-5, 0, 0], leftShoulder: [-16.78, -0.32, -14.32], leftElbow: [-61.55, 0, 0], rightShoulder: [-16.78, 0.32, 14.32], rightElbow: [-61.55, 0, 0], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [9.69, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [9.69, 0, 0] }, -0.421, 0.006)),
    kf("weighted-seated-calf-raise-m35", 0.35, "뒤꿈치 최대", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], chest: [5, 0, 0], neck: [-5, 0, 0], leftShoulder: [-19.62, -0.25, -13.28], leftElbow: [-51.51, 0, 0], rightShoulder: [-19.62, 0.25, 13.28], rightElbow: [-51.51, 0, 0], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [20, 0, 0] }, -0.392, 0.024)),
    kf("weighted-seated-calf-raise-m52", 0.52, "뒤꿈치 최대", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], chest: [5, 0, 0], neck: [-5, 0, 0], leftShoulder: [-22.46, -0.23, -12.23], leftElbow: [-41.48, 0, 0], rightShoulder: [-22.46, 0.23, 12.23], rightElbow: [-41.48, 0, 0], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [30.31, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [30.31, 0, 0] }, -0.367, 0.047)),
    kf("wscr-1", 0.7, "뒤꿈치 최대", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], chest: [5, 0, 0], neck: [-5, 0, 0], leftShoulder: [-23.75, -0.23, -11.75], leftElbow: [-36.91, 0, 0], rightShoulder: [-23.75, 0.23, 11.75], rightElbow: [-36.91, 0, 0], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [35, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [35, 0, 0] }, -0.357, 0)),
    kf("wscr-2", 1.7, "정점 유지 (1초)", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], chest: [5, 0, 0], neck: [-5, 0, 0], leftShoulder: [-23.75, -0.23, -11.75], leftElbow: [-36.91, 0, 0], rightShoulder: [-23.75, 0.23, 11.75], rightElbow: [-36.91, 0, 0], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [35, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [35, 0, 0] }, -0.357, 0)),
    kf("weighted-seated-calf-raise-m213", 2.13, "천천히 내림 (2초)", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], chest: [5, 0, 0], neck: [-5, 0, 0], leftShoulder: [-22.46, -0.23, -12.23], leftElbow: [-41.48, 0, 0], rightShoulder: [-22.46, 0.23, 12.23], rightElbow: [-41.48, 0, 0], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [30.31, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [30.31, 0, 0] }, -0.367, 0.047)),
    kf("weighted-seated-calf-raise-m255", 2.55, "천천히 내림 (2초)", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], chest: [5, 0, 0], neck: [-5, 0, 0], leftShoulder: [-19.62, -0.25, -13.28], leftElbow: [-51.51, 0, 0], rightShoulder: [-19.62, 0.25, 13.28], rightElbow: [-51.51, 0, 0], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [20, 0, 0] }, -0.392, 0.024)),
    kf("weighted-seated-calf-raise-m297", 2.97, "천천히 내림 (2초)", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], chest: [5, 0, 0], neck: [-5, 0, 0], leftShoulder: [-16.78, -0.32, -14.32], leftElbow: [-61.55, 0, 0], rightShoulder: [-16.78, 0.32, 14.32], rightElbow: [-61.55, 0, 0], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [9.69, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [9.69, 0, 0] }, -0.421, 0.006)),
    kf("wscr-3", 3.4, "천천히 내림 (2초)", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], chest: [5, 0, 0], neck: [-5, 0, 0], leftShoulder: [-15.49, -0.37, -14.8], leftElbow: [-66.11, 0, 0], rightShoulder: [-15.49, 0.37, 14.8], rightElbow: [-66.11, 0, 0], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [5, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [5, 0, 0] }, -0.436, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  32) 천천히 내려가는 카프레이즈 — heel-drop-eccentric
/*  박스 모서리 발끝으로 최대 정점 → 3초 천천히 뒤꿈치를 박스 아래로 깊게(이심 수축) → 밀어 올림
/* ------------------------------------------------------------------ */
const HEEL_DROP_ECCENTRIC_PRESET: MotionClip = {
  version: 1,
  exerciseId: "heel-drop-eccentric",
  name: "천천히 내려가는 카프레이즈",
  duration: 5,
  interpolation: "smooth",
  prop: "step-box",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("hde-0", 0, "정점 (발끝으로 최대)", pose({ leftShoulder: [0, 0, 10], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-8, 0, 0], leftHip: [-3.75, 0, 0], leftKnee: [3.61, 0, 0], leftAnkle: [28.14, 0, 0], rightHip: [-3.75, 0, 0], rightKnee: [3.61, 0, 0], rightAnkle: [28.14, 0, 0] }, 0.48, -0.4)),
    kf("hde-1", 0.6, "정점 유지", pose({ leftShoulder: [0, 0, 10], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-8, 0, 0], leftHip: [-3.75, 0, 0], leftKnee: [3.61, 0, 0], leftAnkle: [28.14, 0, 0], rightHip: [-3.75, 0, 0], rightKnee: [3.61, 0, 0], rightAnkle: [28.14, 0, 0] }, 0.48, -0.4)),
    kf("heel-drop-eccentric-m138", 1.38, "3초 천천히 내림 (뒤꿈치 아래로)", pose({ leftShoulder: [0, 0, 10], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-8, 0, 0], leftHip: [-3.02, 0, 0], leftKnee: [3.68, 0, 0], leftAnkle: [19.53, 0, 0], rightHip: [-3.02, 0, 0], rightKnee: [3.68, 0, 0], rightAnkle: [19.53, 0, 0] }, 0.462, -0.408)),
    kf("heel-drop-eccentric-m215", 2.15, "3초 천천히 내림 (뒤꿈치 아래로)", pose({ leftShoulder: [0, 0, 10], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-8, 0, 0], leftHip: [-1.43, 0, 0], leftKnee: [3.84, 0, 0], leftAnkle: [0.59, 0, 0], rightHip: [-1.43, 0, 0], rightKnee: [3.84, 0, 0], rightAnkle: [0.59, 0, 0] }, 0.414, -0.416)),
    kf("heel-drop-eccentric-m293", 2.93, "3초 천천히 내림 (뒤꿈치 아래로)", pose({ leftShoulder: [0, 0, 10], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-8, 0, 0], leftHip: [0.16, 0, 0], leftKnee: [3.99, 0, 0], leftAnkle: [-18.34, 0, 0], rightHip: [0.16, 0, 0], rightKnee: [3.99, 0, 0], rightAnkle: [-18.34, 0, 0] }, 0.359, -0.409)),
    kf("hde-2", 3.7, "3초 천천히 내림 (뒤꿈치 아래로)", pose({ leftShoulder: [0, 0, 10], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-8, 0, 0], leftHip: [0.88, 0, 0], leftKnee: [4.07, 0, 0], leftAnkle: [-26.95, 0, 0], rightHip: [0.88, 0, 0], rightKnee: [4.07, 0, 0], rightAnkle: [-26.95, 0, 0] }, 0.333, -0.4)),
    kf("heel-drop-eccentric-m388", 3.88, "발끝으로 밀어 올림", pose({ leftShoulder: [0, 0, 10], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-8, 0, 0], leftHip: [0.16, 0, 0], leftKnee: [3.99, 0, 0], leftAnkle: [-18.34, 0, 0], rightHip: [0.16, 0, 0], rightKnee: [3.99, 0, 0], rightAnkle: [-18.34, 0, 0] }, 0.359, -0.409)),
    kf("heel-drop-eccentric-m405", 4.05, "발끝으로 밀어 올림", pose({ leftShoulder: [0, 0, 10], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-8, 0, 0], leftHip: [-1.43, 0, 0], leftKnee: [3.84, 0, 0], leftAnkle: [0.59, 0, 0], rightHip: [-1.43, 0, 0], rightKnee: [3.84, 0, 0], rightAnkle: [0.59, 0, 0] }, 0.414, -0.416)),
    kf("heel-drop-eccentric-m423", 4.23, "발끝으로 밀어 올림", pose({ leftShoulder: [0, 0, 10], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-8, 0, 0], leftHip: [-3.02, 0, 0], leftKnee: [3.68, 0, 0], leftAnkle: [19.53, 0, 0], rightHip: [-3.02, 0, 0], rightKnee: [3.68, 0, 0], rightAnkle: [19.53, 0, 0] }, 0.462, -0.408)),
    kf("hde-3", 4.4, "발끝으로 밀어 올림", pose({ leftShoulder: [0, 0, 10], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-8, 0, 0], leftHip: [-3.75, 0, 0], leftKnee: [3.61, 0, 0], leftAnkle: [28.14, 0, 0], rightHip: [-3.75, 0, 0], rightKnee: [3.61, 0, 0], rightAnkle: [28.14, 0, 0] }, 0.48, -0.4)),
  ],
};

/* ------------------------------------------------------------------ */
/*  33) 정강이 앞 들기 (발끝 들기) — tibialis-raise
/*  벽에 등·엉덩이를 기대고 발뒤꿈치는 바닥 고정 — 발끝만 최대로 들어 올려 정강이 앞 수축 → 1초 유지 → 내림
/* ------------------------------------------------------------------ */
const TIBIALIS_RAISE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "tibialis-raise",
  name: "정강이 앞 들기 (발끝 들기)",
  duration: 4,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("tib-0", 0, "발끝 내림 (평평)", pose({ pelvis: [-4, 0, 0], spine: [2, 0, 0], chest: [2, 0, 0], leftShoulder: [0, 0, 9], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-8, 0, 0], leftHip: [-14.99, 0, 0], leftKnee: [5.38, 0, 0], leftAnkle: [13.62, 0, 0], rightHip: [-14.99, 0, 0], rightKnee: [5.38, 0, 0], rightAnkle: [13.62, 0, 0] }, -0.032, -0.05)),
    kf("tibialis-raise-m13", 0.13, "발끝 최대 (정강이 당김)", pose({ pelvis: [-4, 0, 0], spine: [2, 0, 0], chest: [2, 0, 0], leftShoulder: [0, 0, 9], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-8, 0, 0], leftHip: [-14.52, 0, 0], leftKnee: [5.4, 0, 0], leftAnkle: [8.75, 0, 0], rightHip: [-14.52, 0, 0], rightKnee: [5.4, 0, 0], rightAnkle: [8.75, 0, 0] }, -0.025, -0.049)),
    kf("tibialis-raise-m25", 0.25, "발끝 최대 (정강이 당김)", pose({ pelvis: [-4, 0, 0], spine: [2, 0, 0], chest: [2, 0, 0], leftShoulder: [0, 0, 9], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-8, 0, 0], leftHip: [-13.47, 0, 0], leftKnee: [5.43, 0, 0], leftAnkle: [-1.96, 0, 0], rightHip: [-13.47, 0, 0], rightKnee: [5.43, 0, 0], rightAnkle: [-1.96, 0, 0] }, -0.011, -0.048)),
    kf("tibialis-raise-m38", 0.38, "발끝 최대 (정강이 당김)", pose({ pelvis: [-4, 0, 0], spine: [2, 0, 0], chest: [2, 0, 0], leftShoulder: [0, 0, 9], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-8, 0, 0], leftHip: [-12.42, 0, 0], leftKnee: [5.47, 0, 0], leftAnkle: [-12.67, 0, 0], rightHip: [-12.42, 0, 0], rightKnee: [5.47, 0, 0], rightAnkle: [-12.67, 0, 0] }, 0.001, -0.049)),
    kf("tib-1", 0.5, "발끝 최대 (정강이 당김)", pose({ pelvis: [-4, 0, 0], spine: [2, 0, 0], chest: [2, 0, 0], leftShoulder: [0, 0, 9], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-8, 0, 0], leftHip: [-11.94, 0, 0], leftKnee: [5.49, 0, 0], leftAnkle: [-17.54, 0, 0], rightHip: [-11.94, 0, 0], rightKnee: [5.49, 0, 0], rightAnkle: [-17.54, 0, 0] }, 0.005, -0.05)),
    kf("tib-2", 1.5, "정점 유지 (1초)", pose({ pelvis: [-4, 0, 0], spine: [2, 0, 0], chest: [2, 0, 0], leftShoulder: [0, 0, 9], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-8, 0, 0], leftHip: [-11.94, 0, 0], leftKnee: [5.49, 0, 0], leftAnkle: [-17.54, 0, 0], rightHip: [-11.94, 0, 0], rightKnee: [5.49, 0, 0], rightAnkle: [-17.54, 0, 0] }, 0.005, -0.05)),
    kf("tibialis-raise-m195", 1.95, "천천히 내림", pose({ pelvis: [-4, 0, 0], spine: [2, 0, 0], chest: [2, 0, 0], leftShoulder: [0, 0, 9], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-8, 0, 0], leftHip: [-12.42, 0, 0], leftKnee: [5.47, 0, 0], leftAnkle: [-12.67, 0, 0], rightHip: [-12.42, 0, 0], rightKnee: [5.47, 0, 0], rightAnkle: [-12.67, 0, 0] }, 0.001, -0.049)),
    kf("tibialis-raise-m240", 2.4, "천천히 내림", pose({ pelvis: [-4, 0, 0], spine: [2, 0, 0], chest: [2, 0, 0], leftShoulder: [0, 0, 9], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-8, 0, 0], leftHip: [-13.47, 0, 0], leftKnee: [5.43, 0, 0], leftAnkle: [-1.96, 0, 0], rightHip: [-13.47, 0, 0], rightKnee: [5.43, 0, 0], rightAnkle: [-1.96, 0, 0] }, -0.011, -0.048)),
    kf("tibialis-raise-m285", 2.85, "천천히 내림", pose({ pelvis: [-4, 0, 0], spine: [2, 0, 0], chest: [2, 0, 0], leftShoulder: [0, 0, 9], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-8, 0, 0], leftHip: [-14.52, 0, 0], leftKnee: [5.4, 0, 0], leftAnkle: [8.75, 0, 0], rightHip: [-14.52, 0, 0], rightKnee: [5.4, 0, 0], rightAnkle: [8.75, 0, 0] }, -0.025, -0.049)),
    kf("tib-3", 3.3, "천천히 내림", pose({ pelvis: [-4, 0, 0], spine: [2, 0, 0], chest: [2, 0, 0], leftShoulder: [0, 0, 9], leftElbow: [-8, 0, 0], rightShoulder: [0, 0, -9], rightElbow: [-8, 0, 0], leftHip: [-14.99, 0, 0], leftKnee: [5.38, 0, 0], leftAnkle: [13.62, 0, 0], rightHip: [-14.99, 0, 0], rightKnee: [5.38, 0, 0], rightAnkle: [13.62, 0, 0] }, -0.032, -0.05)),
  ],
};

/* ------------------------------------------------------------------ */
/*  34) 한 발 서서 균형 잡기 — single-leg-balance
/*  두 발 서기 → 왼발 서기(오른발 9cm 들기·팔 살짝 벌림) → 두 발 → 오른발 서기(왼발 들기)
/* ------------------------------------------------------------------ */
const SINGLE_LEG_BALANCE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "single-leg-balance",
  name: "한 발 서서 균형 잡기",
  duration: 6,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("slb-0", 0, "두 발 서기", pose({ leftShoulder: [0, 0, 12], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -12], rightElbow: [-10, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m23", 0.23, "왼발 서기 (오른발 들기)", pose({ leftShoulder: [0, 0, 14.81], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -14.81], rightElbow: [-10, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-2.04, 0, 0], rightKnee: [4.08, 0, 0], rightAnkle: [-2.04, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m45", 0.45, "왼발 서기 (오른발 들기)", pose({ leftShoulder: [0, 0, 21], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -21], rightElbow: [-10, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-13.47, 0, 0], rightKnee: [30.94, 0, 0], rightAnkle: [-14.97, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m68", 0.68, "왼발 서기 (오른발 들기)", pose({ leftShoulder: [0, 0, 27.19], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -27.19], rightElbow: [-10, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-22.08, 0, 0], rightKnee: [50.92, 0, 0], rightAnkle: [-24.62, 0, 0] }, 0, 0)),
    kf("slb-1", 0.9, "왼발 서기 (오른발 들기)", pose({ leftShoulder: [0, 0, 30], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -30], rightElbow: [-10, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-26, 0, 0], rightKnee: [60, 0, 0], rightAnkle: [-29, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m125", 1.25, "균형 유지", pose({ pelvis: [0, 0, 0.23], leftShoulder: [0, 0, 30.94], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -30.94], rightElbow: [-10, 0, 0], leftHip: [-0.85, 0, 0], leftKnee: [1.7, 0, 0], leftAnkle: [-0.85, 0, 0], rightHip: [-26, 0, 0], rightKnee: [60, 0, 0], rightAnkle: [-29, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m160", 1.6, "균형 유지", pose({ pelvis: [0, 0, 0.75], leftShoulder: [0, 0, 33], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -33], rightElbow: [-10, 0, 0], leftHip: [-0.64, 0, 0], leftKnee: [1.29, 0, 0], leftAnkle: [-0.64, 0, 0], rightHip: [-26, 0, 0], rightKnee: [60, 0, 0], rightAnkle: [-29, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m195", 1.95, "균형 유지", pose({ pelvis: [0, 0, 1.27], leftShoulder: [0, 0, 35.06], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -35.06], rightElbow: [-10, 0, 0], leftHip: [-0.28, 0, 0], leftKnee: [0.56, 0, 0], leftAnkle: [-0.28, 0, 0], rightHip: [-26, 0, 0], rightKnee: [60, 0, 0], rightAnkle: [-29, 0, 0] }, 0, 0)),
    kf("slb-2", 2.3, "균형 유지", pose({ pelvis: [0, 0, 1.5], leftShoulder: [0, 0, 36], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -36], rightElbow: [-10, 0, 0], leftHip: [-0.36, 0, 0], leftKnee: [0.73, 0, 0], leftAnkle: [-0.36, 0, 0], rightHip: [-26, 0, 0], rightKnee: [60, 0, 0], rightAnkle: [-29, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m250", 2.5, "두 발 서기", pose({ pelvis: [0, 0, 1.27], leftShoulder: [0, 0, 32.25], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -32.25], rightElbow: [-10, 0, 0], leftHip: [-0.28, 0, 0], leftKnee: [0.56, 0, 0], leftAnkle: [-0.28, 0, 0], rightHip: [-4.06, 0, 0], rightKnee: [8.11, 0, 0], rightAnkle: [-4.06, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m270", 2.7, "두 발 서기", pose({ pelvis: [0, 0, 0.75], leftShoulder: [0, 0, 24], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -24], rightElbow: [-10, 0, 0], leftHip: [-0.64, 0, 0], leftKnee: [1.29, 0, 0], leftAnkle: [-0.64, 0, 0], rightHip: [-3.37, 0, 0], rightKnee: [6.74, 0, 0], rightAnkle: [-3.37, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m290", 2.9, "두 발 서기", pose({ pelvis: [0, 0, 0.23], leftShoulder: [0, 0, 15.75], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -15.75], rightElbow: [-10, 0, 0], leftHip: [-0.85, 0, 0], leftKnee: [1.7, 0, 0], leftAnkle: [-0.85, 0, 0], rightHip: [-2.53, 0, 0], rightKnee: [5.07, 0, 0], rightAnkle: [-2.53, 0, 0] }, 0, 0)),
    kf("slb-3", 3.1, "두 발 서기", pose({ leftShoulder: [0, 0, 12], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -12], rightElbow: [-10, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m333", 3.33, "오른발 서기 (왼발 들기)", pose({ leftShoulder: [0, 0, 14.81], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -14.81], rightElbow: [-10, 0, 0], leftHip: [-4.85, 0, 0], leftKnee: [10.96, 0, 0], leftAnkle: [-5.32, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m355", 3.55, "오른발 서기 (왼발 들기)", pose({ leftShoulder: [0, 0, 21], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -21], rightElbow: [-10, 0, 0], leftHip: [-13.47, 0, 0], leftKnee: [30.94, 0, 0], leftAnkle: [-14.97, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m378", 3.77, "오른발 서기 (왼발 들기)", pose({ leftShoulder: [0, 0, 27.19], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -27.19], rightElbow: [-10, 0, 0], leftHip: [-22.08, 0, 0], leftKnee: [50.92, 0, 0], leftAnkle: [-24.62, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
    kf("slb-4", 4, "오른발 서기 (왼발 들기)", pose({ leftShoulder: [0, 0, 30], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -30], rightElbow: [-10, 0, 0], leftHip: [-26, 0, 0], leftKnee: [60, 0, 0], leftAnkle: [-29, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m435", 4.35, "균형 유지", pose({ pelvis: [0, 0, -0.23], leftShoulder: [0, 0, 30.63], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -30.63], rightElbow: [-10, 0, 0], leftHip: [-26, 0, 0], leftKnee: [60, 0, 0], leftAnkle: [-29, 0, 0], rightHip: [-0.85, 0, 0], rightKnee: [1.7, 0, 0], rightAnkle: [-0.85, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m470", 4.7, "균형 유지", pose({ pelvis: [0, 0, -0.75], leftShoulder: [0, 0, 32], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -32], rightElbow: [-10, 0, 0], leftHip: [-26, 0, 0], leftKnee: [60, 0, 0], leftAnkle: [-29, 0, 0], rightHip: [-0.64, 0, 0], rightKnee: [1.29, 0, 0], rightAnkle: [-0.64, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m505", 5.05, "균형 유지", pose({ pelvis: [0, 0, -1.27], leftShoulder: [0, 0, 33.38], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -33.38], rightElbow: [-10, 0, 0], leftHip: [-26, 0, 0], leftKnee: [60, 0, 0], leftAnkle: [-29, 0, 0], rightHip: [-0.28, 0, 0], rightKnee: [0.56, 0, 0], rightAnkle: [-0.28, 0, 0] }, 0, 0)),
    kf("slb-5", 5.4, "균형 유지", pose({ pelvis: [0, 0, -1.5], leftShoulder: [0, 0, 34], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -34], rightElbow: [-10, 0, 0], leftHip: [-26, 0, 0], leftKnee: [60, 0, 0], leftAnkle: [-29, 0, 0], rightHip: [-0.36, 0, 0], rightKnee: [0.73, 0, 0], rightAnkle: [-0.36, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m550", 5.5, "두 발 서기", pose({ pelvis: [0, 0, -1.27], leftShoulder: [0, 0, 30.56], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -30.56], rightElbow: [-10, 0, 0], leftHip: [-22.08, 0, 0], leftKnee: [50.92, 0, 0], leftAnkle: [-24.62, 0, 0], rightHip: [-0.28, 0, 0], rightKnee: [0.56, 0, 0], rightAnkle: [-0.28, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m560", 5.6, "두 발 서기", pose({ pelvis: [0, 0, -0.75], leftShoulder: [0, 0, 23], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -23], rightElbow: [-10, 0, 0], leftHip: [-3.37, 0, 0], leftKnee: [6.74, 0, 0], leftAnkle: [-3.37, 0, 0], rightHip: [-0.65, 0, 0], rightKnee: [1.3, 0, 0], rightAnkle: [-0.65, 0, 0] }, 0, 0)),
    kf("single-leg-balance-m570", 5.7, "두 발 서기", pose({ pelvis: [0, 0, -0.23], leftShoulder: [0, 0, 15.44], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -15.44], rightElbow: [-10, 0, 0], leftHip: [-2.53, 0, 0], leftKnee: [5.07, 0, 0], leftAnkle: [-2.53, 0, 0], rightHip: [-0.85, 0, 0], rightKnee: [1.7, 0, 0], rightAnkle: [-0.85, 0, 0] }, 0, 0)),
    kf("slb-6", 5.8, "두 발 서기", pose({ leftShoulder: [0, 0, 12], leftElbow: [-10, 0, 0], rightShoulder: [0, 0, -12], rightElbow: [-10, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  35) 포고 점프 — pogo-hop
/*  무릎 거의 편 채 발 앞부분으로 톡 튀어 공중에서 발끝 당기기(배측굴곡) × 4회 — 2초 루프
/* ------------------------------------------------------------------ */
const POGO_HOP_PRESET: MotionClip = {
  version: 1,
  exerciseId: "pogo-hop",
  name: "포고 점프",
  duration: 2,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("pogo-0", 0, "발 앞부분으로 톡 (접지)", pose({ leftShoulder: [0, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-6.99, 0, 0], leftKnee: [6.21, 0, 0], leftAnkle: [28.78, 0, 0], rightHip: [-6.99, 0, 0], rightKnee: [6.21, 0, 0], rightAnkle: [28.78, 0, 0] }, 0.073, 0)),
    kf("pogo-1", 0.25, "공중 — 발끝 당기기", pose({ leftShoulder: [0, 0, 11], leftElbow: [-16, 0, 0], rightShoulder: [0, 0, -11], rightElbow: [-16, 0, 0], leftHip: [-3, 0, 0], leftKnee: [4, 0, 0], leftAnkle: [-16, 0, 0], rightHip: [-3, 0, 0], rightKnee: [4, 0, 0], rightAnkle: [-16, 0, 0] }, 0.135, 0)),
    kf("pogo-2", 0.5, "발 앞부분으로 톡 (접지)", pose({ leftShoulder: [0, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-6.99, 0, 0], leftKnee: [6.21, 0, 0], leftAnkle: [28.78, 0, 0], rightHip: [-6.99, 0, 0], rightKnee: [6.21, 0, 0], rightAnkle: [28.78, 0, 0] }, 0.073, 0)),
    kf("pogo-3", 0.75, "공중 — 발끝 당기기", pose({ leftShoulder: [0, 0, 11], leftElbow: [-16, 0, 0], rightShoulder: [0, 0, -11], rightElbow: [-16, 0, 0], leftHip: [-3, 0, 0], leftKnee: [4, 0, 0], leftAnkle: [-16, 0, 0], rightHip: [-3, 0, 0], rightKnee: [4, 0, 0], rightAnkle: [-16, 0, 0] }, 0.135, 0)),
    kf("pogo-4", 1, "발 앞부분으로 톡 (접지)", pose({ leftShoulder: [0, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-6.99, 0, 0], leftKnee: [6.21, 0, 0], leftAnkle: [28.78, 0, 0], rightHip: [-6.99, 0, 0], rightKnee: [6.21, 0, 0], rightAnkle: [28.78, 0, 0] }, 0.073, 0)),
    kf("pogo-5", 1.25, "공중 — 발끝 당기기", pose({ leftShoulder: [0, 0, 11], leftElbow: [-16, 0, 0], rightShoulder: [0, 0, -11], rightElbow: [-16, 0, 0], leftHip: [-3, 0, 0], leftKnee: [4, 0, 0], leftAnkle: [-16, 0, 0], rightHip: [-3, 0, 0], rightKnee: [4, 0, 0], rightAnkle: [-16, 0, 0] }, 0.135, 0)),
    kf("pogo-6", 1.5, "발 앞부분으로 톡 (접지)", pose({ leftShoulder: [0, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-6.99, 0, 0], leftKnee: [6.21, 0, 0], leftAnkle: [28.78, 0, 0], rightHip: [-6.99, 0, 0], rightKnee: [6.21, 0, 0], rightAnkle: [28.78, 0, 0] }, 0.073, 0)),
    kf("pogo-7", 1.75, "공중 — 발끝 당기기", pose({ leftShoulder: [0, 0, 11], leftElbow: [-16, 0, 0], rightShoulder: [0, 0, -11], rightElbow: [-16, 0, 0], leftHip: [-3, 0, 0], leftKnee: [4, 0, 0], leftAnkle: [-16, 0, 0], rightHip: [-3, 0, 0], rightKnee: [4, 0, 0], rightAnkle: [-16, 0, 0] }, 0.135, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  36) 데드버그 — dead-bug
/*  누워 팔 천장·무릎 90° 테이블탑 → 오른팔+왼다리 뻗기 → 테이블탑 → 왼팔+오른다리 뻗기 (등·허리 매트 밀착)
/* ------------------------------------------------------------------ */
const DEAD_BUG_PRESET: MotionClip = {
  version: 1,
  exerciseId: "dead-bug",
  name: "데드버그",
  duration: 6,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("dead-bug-0", 0, "테이블탑 (팔 천장·무릎 90°)", pose({ pelvis: [-90, 0, 0], leftShoulder: [-90, 0, 9], rightShoulder: [-90, 0, -9], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0] }, -0.825, 0)),
    kf("dead-bug-m38", 0.38, "오른팔+왼다리 뻗기", pose({ pelvis: [-90, 0, 0], leftShoulder: [-90, 0, 9], rightShoulder: [-103.44, 0, -9], leftHip: [-76.41, 0, 0], leftKnee: [75.94, 0, 0], leftAnkle: [-0.31, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0] }, -0.825, 0)),
    kf("dead-bug-m75", 0.75, "오른팔+왼다리 뻗기", pose({ pelvis: [-90, 0, 0], leftShoulder: [-90, 0, 9], rightShoulder: [-133, 0, -9], leftHip: [-46.5, 0, 0], leftKnee: [45, 0, 0], leftAnkle: [-1, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0] }, -0.825, 0)),
    kf("dead-bug-m113", 1.13, "오른팔+왼다리 뻗기", pose({ pelvis: [-90, 0, 0], leftShoulder: [-90, 0, 9], rightShoulder: [-162.56, 0, -9], leftHip: [-16.59, 0, 0], leftKnee: [14.06, 0, 0], leftAnkle: [-1.69, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0] }, -0.825, 0)),
    kf("dead-bug-1", 1.5, "오른팔+왼다리 뻗기", pose({ pelvis: [-90, 0, 0], leftShoulder: [-90, 0, 9], rightShoulder: [-176, 0, -9], leftHip: [-3, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0] }, -0.825, 0)),
    kf("dead-bug-m188", 1.88, "테이블탑 복귀", pose({ pelvis: [-90, 0, 0], leftShoulder: [-90, 0, 9], rightShoulder: [-162.56, 0, -9], leftHip: [-16.59, 0, 0], leftKnee: [14.06, 0, 0], leftAnkle: [-1.69, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0] }, -0.825, 0)),
    kf("dead-bug-m225", 2.25, "테이블탑 복귀", pose({ pelvis: [-90, 0, 0], leftShoulder: [-90, 0, 9], rightShoulder: [-133, 0, -9], leftHip: [-46.5, 0, 0], leftKnee: [45, 0, 0], leftAnkle: [-1, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0] }, -0.825, 0)),
    kf("dead-bug-m263", 2.63, "테이블탑 복귀", pose({ pelvis: [-90, 0, 0], leftShoulder: [-90, 0, 9], rightShoulder: [-103.44, 0, -9], leftHip: [-76.41, 0, 0], leftKnee: [75.94, 0, 0], leftAnkle: [-0.31, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0] }, -0.825, 0)),
    kf("dead-bug-2", 3, "테이블탑 복귀", pose({ pelvis: [-90, 0, 0], leftShoulder: [-90, 0, 9], rightShoulder: [-90, 0, -9], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], rightHip: [-90, 0, 0], rightKnee: [90, 0, 0] }, -0.825, 0)),
    kf("dead-bug-m338", 3.38, "왼팔+오른다리 뻗기", pose({ pelvis: [-90, 0, 0], leftShoulder: [-103.44, 0, 9], rightShoulder: [-90, 0, -9], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], rightHip: [-76.41, 0, 0], rightKnee: [75.94, 0, 0], rightAnkle: [-0.31, 0, 0] }, -0.825, 0)),
    kf("dead-bug-m375", 3.75, "왼팔+오른다리 뻗기", pose({ pelvis: [-90, 0, 0], leftShoulder: [-133, 0, 9], rightShoulder: [-90, 0, -9], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], rightHip: [-46.5, 0, 0], rightKnee: [45, 0, 0], rightAnkle: [-1, 0, 0] }, -0.825, 0)),
    kf("dead-bug-m413", 4.13, "왼팔+오른다리 뻗기", pose({ pelvis: [-90, 0, 0], leftShoulder: [-162.56, 0, 9], rightShoulder: [-90, 0, -9], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], rightHip: [-16.59, 0, 0], rightKnee: [14.06, 0, 0], rightAnkle: [-1.69, 0, 0] }, -0.825, 0)),
    kf("dead-bug-3", 4.5, "왼팔+오른다리 뻗기", pose({ pelvis: [-90, 0, 0], leftShoulder: [-176, 0, 9], rightShoulder: [-90, 0, -9], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], rightHip: [-3, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("dead-bug-m488", 4.88, "테이블탑 (팔 천장·무릎 90°)", pose({ pelvis: [-90, 0, 0], leftShoulder: [-162.56, 0, 9], rightShoulder: [-90, 0, -9], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], rightHip: [-16.59, 0, 0], rightKnee: [14.06, 0, 0], rightAnkle: [-1.69, 0, 0] }, -0.825, 0)),
    kf("dead-bug-m525", 5.25, "테이블탑 (팔 천장·무릎 90°)", pose({ pelvis: [-90, 0, 0], leftShoulder: [-133, 0, 9], rightShoulder: [-90, 0, -9], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], rightHip: [-46.5, 0, 0], rightKnee: [45, 0, 0], rightAnkle: [-1, 0, 0] }, -0.825, 0)),
    kf("dead-bug-m563", 5.63, "테이블탑 (팔 천장·무릎 90°)", pose({ pelvis: [-90, 0, 0], leftShoulder: [-103.44, 0, 9], rightShoulder: [-90, 0, -9], leftHip: [-90, 0, 0], leftKnee: [90, 0, 0], rightHip: [-76.41, 0, 0], rightKnee: [75.94, 0, 0], rightAnkle: [-0.31, 0, 0] }, -0.825, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  37) 할로우 바디 홀드 — hollow-body-hold
/*  누워 팔 머리 위로 뻗고 두 다리 곧게 — 뒤꿈치 ≈15cm 띄워 버티기(허리 매트 밀착)
/* ------------------------------------------------------------------ */
const HOLLOW_BODY_HOLD_PRESET: MotionClip = {
  version: 1,
  exerciseId: "hollow-body-hold",
  name: "할로우 바디 홀드",
  duration: 5,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("hollow-0", 0, "할로우 홀드 (뒤꿈치 15cm)", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-176, 0, 8], rightShoulder: [-176, 0, -8], leftHip: [-6.5, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-6.5, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-body-hold-m31", 0.31, "버티기", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-175.38, 0, 8], rightShoulder: [-175.38, 0, -8], leftHip: [-6.66, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-6.66, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-body-hold-m63", 0.63, "버티기", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-174, 0, 8], rightShoulder: [-174, 0, -8], leftHip: [-7, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-7, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-body-hold-m94", 0.94, "버티기", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-172.63, 0, 8], rightShoulder: [-172.63, 0, -8], leftHip: [-7.34, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-7.34, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-1", 1.25, "버티기", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-172, 0, 8], rightShoulder: [-172, 0, -8], leftHip: [-7.5, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-7.5, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-body-hold-m156", 1.56, "버티기", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-172.63, 0, 8], rightShoulder: [-172.63, 0, -8], leftHip: [-7.34, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-7.34, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-body-hold-m188", 1.88, "버티기", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-174, 0, 8], rightShoulder: [-174, 0, -8], leftHip: [-7, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-7, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-body-hold-m219", 2.19, "버티기", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-175.38, 0, 8], rightShoulder: [-175.38, 0, -8], leftHip: [-6.66, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-6.66, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-2", 2.5, "버티기", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-176, 0, 8], rightShoulder: [-176, 0, -8], leftHip: [-6.5, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-6.5, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-body-hold-m281", 2.81, "버티기", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-175.38, 0, 8], rightShoulder: [-175.38, 0, -8], leftHip: [-6.66, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-6.66, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-body-hold-m313", 3.13, "버티기", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-174, 0, 8], rightShoulder: [-174, 0, -8], leftHip: [-7, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-7, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-body-hold-m344", 3.44, "버티기", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-172.63, 0, 8], rightShoulder: [-172.63, 0, -8], leftHip: [-7.34, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-7.34, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-3", 3.75, "버티기", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-172, 0, 8], rightShoulder: [-172, 0, -8], leftHip: [-7.5, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-7.5, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-body-hold-m406", 4.06, "할로우 홀드 (뒤꿈치 15cm)", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-172.63, 0, 8], rightShoulder: [-172.63, 0, -8], leftHip: [-7.34, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-7.34, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-body-hold-m438", 4.38, "할로우 홀드 (뒤꿈치 15cm)", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-174, 0, 8], rightShoulder: [-174, 0, -8], leftHip: [-7, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-7, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
    kf("hollow-body-hold-m469", 4.69, "할로우 홀드 (뒤꿈치 15cm)", pose({ pelvis: [-90, 0, 0], neck: [6, 0, 0], leftShoulder: [-175.38, 0, 8], rightShoulder: [-175.38, 0, -8], leftHip: [-6.66, 0, 0], leftAnkle: [-2, 0, 0], rightHip: [-6.66, 0, 0], rightAnkle: [-2, 0, 0] }, -0.825, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  38) 덤벨 러시안 트위스트 — dumbbell-russian-twist
/*  매트에 앉아 상체 뒤로 45°·무릎 90°·발바닥 바닥 — 덤벨을 가슴 앞에 모으고 흉추를 좌우로 30° 돌린다
/* ------------------------------------------------------------------ */
const DUMBBELL_RUSSIAN_TWIST_PRESET: MotionClip = {
  version: 1,
  exerciseId: "dumbbell-russian-twist",
  name: "덤벨 러시안 트위스트",
  duration: 4,
  interpolation: "smooth",
  prop: "dumbbells",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("twist-0", 0, "가운데 (가슴 앞)", pose({ pelvis: [-45, 0, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("dumbbell-russian-twist-m20", 0.2, "오른쪽으로 돌림", pose({ pelvis: [-45, 0, 0], spine: [0, -2.58, 0], chest: [0, -2.11, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("dumbbell-russian-twist-m40", 0.4, "오른쪽으로 돌림", pose({ pelvis: [-45, 0, 0], spine: [0, -8.25, 0], chest: [0, -6.75, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("dumbbell-russian-twist-m60", 0.6, "오른쪽으로 돌림", pose({ pelvis: [-45, 0, 0], spine: [0, -13.92, 0], chest: [0, -11.39, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("twist-1", 0.8, "오른쪽으로 돌림", pose({ pelvis: [-45, 0, 0], spine: [0, -16.5, 0], chest: [0, -13.5, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("twist-2", 1.2, "오른쪽 유지", pose({ pelvis: [-45, 0, 0], spine: [0, -16.5, 0], chest: [0, -13.5, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("dumbbell-russian-twist-m140", 1.4, "가운데", pose({ pelvis: [-45, 0, 0], spine: [0, -13.92, 0], chest: [0, -11.39, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("dumbbell-russian-twist-m160", 1.6, "가운데", pose({ pelvis: [-45, 0, 0], spine: [0, -8.25, 0], chest: [0, -6.75, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("dumbbell-russian-twist-m180", 1.8, "가운데", pose({ pelvis: [-45, 0, 0], spine: [0, -2.58, 0], chest: [0, -2.11, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("twist-3", 2, "가운데", pose({ pelvis: [-45, 0, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("dumbbell-russian-twist-m220", 2.2, "왼쪽으로 돌림", pose({ pelvis: [-45, 0, 0], spine: [0, 2.58, 0], chest: [0, 2.11, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("dumbbell-russian-twist-m240", 2.4, "왼쪽으로 돌림", pose({ pelvis: [-45, 0, 0], spine: [0, 8.25, 0], chest: [0, 6.75, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("dumbbell-russian-twist-m260", 2.6, "왼쪽으로 돌림", pose({ pelvis: [-45, 0, 0], spine: [0, 13.92, 0], chest: [0, 11.39, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("twist-4", 2.8, "왼쪽으로 돌림", pose({ pelvis: [-45, 0, 0], spine: [0, 16.5, 0], chest: [0, 13.5, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("twist-5", 3.2, "왼쪽 유지", pose({ pelvis: [-45, 0, 0], spine: [0, 16.5, 0], chest: [0, 13.5, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("dumbbell-russian-twist-m335", 3.35, "가운데", pose({ pelvis: [-45, 0, 0], spine: [0, 13.92, 0], chest: [0, 11.39, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("dumbbell-russian-twist-m350", 3.5, "가운데", pose({ pelvis: [-45, 0, 0], spine: [0, 8.25, 0], chest: [0, 6.75, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("dumbbell-russian-twist-m365", 3.65, "가운데", pose({ pelvis: [-45, 0, 0], spine: [0, 2.58, 0], chest: [0, 2.11, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
    kf("twist-6", 3.8, "가운데", pose({ pelvis: [-45, 0, 0], neck: [18, 0, 0], leftShoulder: [-19.18, -0.49, -36.89], leftElbow: [-101.19, 0, 0], rightShoulder: [-19.18, 0.49, 36.89], rightElbow: [-101.19, 0, 0], leftHip: [-95, 0, 0], leftKnee: [101, 0, 0], leftAnkle: [39, 0, 0], rightHip: [-95, 0, 0], rightKnee: [101, 0, 0], rightAnkle: [39, 0, 0] }, -0.815, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  39) 플랭크 (팔꿈치 버티기) — plank
/*  팔꿈치 플랭크 — 팔꿈치는 어깨 바로 아래(팔뚝 바닥), 발끝 접지, 머리–어깨–골반–발끝 일직선
/* ------------------------------------------------------------------ */
const PLANK_PRESET: MotionClip = {
  version: 1,
  exerciseId: "plank",
  name: "플랭크 (팔꿈치 버티기)",
  duration: 4,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("plank-0", 0, "플랭크 (머리–발끝 일직선)", pose({ pelvis: [83.42, 0, 0], leftShoulder: [-83.4, 0, 0], leftElbow: [-90, 0, 0], rightShoulder: [-83.4, 0, 0], rightElbow: [-90, 0, 0], leftAnkle: [6.58, 0, 0], rightAnkle: [6.58, 0, 0] }, -0.659, 0)),
    kf("plank-m50", 0.5, "배에 힘 · 버티기", pose({ pelvis: [83.42, 0, 0], leftShoulder: [-83.4, 0, 0], leftElbow: [-90, 0, 0], rightShoulder: [-83.4, 0, 0], rightElbow: [-90, 0, 0], leftAnkle: [6.58, 0, 0], rightAnkle: [6.58, 0, 0] }, -0.657, 0)),
    kf("plank-1", 1, "배에 힘 · 버티기", pose({ pelvis: [83.42, 0, 0], leftShoulder: [-83.4, 0, 0], leftElbow: [-90, 0, 0], rightShoulder: [-83.4, 0, 0], rightElbow: [-90, 0, 0], leftAnkle: [6.58, 0, 0], rightAnkle: [6.58, 0, 0] }, -0.655, 0)),
    kf("plank-m150", 1.5, "버티기", pose({ pelvis: [83.42, 0, 0], leftShoulder: [-83.4, 0, 0], leftElbow: [-90, 0, 0], rightShoulder: [-83.4, 0, 0], rightElbow: [-90, 0, 0], leftAnkle: [6.58, 0, 0], rightAnkle: [6.58, 0, 0] }, -0.656, 0)),
    kf("plank-2", 2, "버티기", pose({ pelvis: [83.42, 0, 0], leftShoulder: [-83.4, 0, 0], leftElbow: [-90, 0, 0], rightShoulder: [-83.4, 0, 0], rightElbow: [-90, 0, 0], leftAnkle: [6.58, 0, 0], rightAnkle: [6.58, 0, 0] }, -0.657, 0)),
    kf("plank-m250", 2.5, "버티기", pose({ pelvis: [83.42, 0, 0], leftShoulder: [-83.4, 0, 0], leftElbow: [-90, 0, 0], rightShoulder: [-83.4, 0, 0], rightElbow: [-90, 0, 0], leftAnkle: [6.58, 0, 0], rightAnkle: [6.58, 0, 0] }, -0.655, 0)),
    kf("plank-3", 3, "버티기", pose({ pelvis: [83.42, 0, 0], leftShoulder: [-83.4, 0, 0], leftElbow: [-90, 0, 0], rightShoulder: [-83.4, 0, 0], rightElbow: [-90, 0, 0], leftAnkle: [6.58, 0, 0], rightAnkle: [6.58, 0, 0] }, -0.654, 0)),
    kf("plank-m350", 3.5, "플랭크 (머리–발끝 일직선)", pose({ pelvis: [83.42, 0, 0], leftShoulder: [-83.4, 0, 0], leftElbow: [-90, 0, 0], rightShoulder: [-83.4, 0, 0], rightElbow: [-90, 0, 0], leftAnkle: [6.58, 0, 0], rightAnkle: [6.58, 0, 0] }, -0.657, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  40) 플랭크 어깨 터치 — shoulder-tap-plank
/*  하이 플랭크(팔 편 상태) — 한 손을 들어 반대쪽 어깨를 터치, 번갈아 좌우
/* ------------------------------------------------------------------ */
const SHOULDER_TAP_PLANK_PRESET: MotionClip = {
  version: 1,
  exerciseId: "shoulder-tap-plank",
  name: "플랭크 어깨 터치",
  duration: 6,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("stp-0", 0, "하이 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("shoulder-tap-plank-m60", 0.6, "오른손", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-108.89, 45.97, 14.41], rightElbow: [-51.29, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("stp-1", 1.2, "왼쪽 어깨 터치", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-203.69, 52.01, 90], rightElbow: [-102.58, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("stp-2", 1.7, "터치 유지", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-203.69, 52.01, 90], rightElbow: [-102.58, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("shoulder-tap-plank-m225", 2.25, "하이 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-108.89, 45.97, 14.41], rightElbow: [-51.29, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("stp-3", 2.8, "하이 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("shoulder-tap-plank-m340", 3.4, "왼손", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-108.89, -45.97, -14.41], leftElbow: [-51.29, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("stp-4", 4, "오른쪽 어깨 터치", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-203.69, -52.01, -90], leftElbow: [-102.58, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("stp-5", 4.5, "터치 유지", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-203.69, -52.01, -90], leftElbow: [-102.58, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("shoulder-tap-plank-m505", 5.05, "하이 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-108.89, -45.97, -14.41], leftElbow: [-51.29, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("stp-6", 5.6, "하이 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  41) 마운틴 클라이머 — mountain-climber
/*  하이 플랭크 — 무릎을 가슴으로 교대로 당긴다(엉덩이 흔들림 없이)
/* ------------------------------------------------------------------ */
const MOUNTAIN_CLIMBER_PRESET: MotionClip = {
  version: 1,
  exerciseId: "mountain-climber",
  name: "마운틴 클라이머",
  duration: 2,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("mc-0", 0, "하이 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("mountain-climber-m13", 0.13, "왼 무릎 가슴으로", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftHip: [-21.09, 0, 0], leftKnee: [43.21, 0, 0], leftAnkle: [3.88, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("mountain-climber-m25", 0.25, "왼 무릎 가슴으로", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftHip: [-67.5, 0, 0], leftKnee: [108.66, 0, 0], leftAnkle: [-15.16, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("mountain-climber-m38", 0.38, "왼 무릎 가슴으로", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftHip: [-113.91, 0, 0], leftKnee: [137.75, 0, 0], leftAnkle: [2.16, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("mc-1", 0.5, "왼 무릎 가슴으로", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftHip: [-135, 0, 0], leftKnee: [137, 0, 0], leftAnkle: [19, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("mountain-climber-m63", 0.63, "하이 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftHip: [-113.91, 0, 0], leftKnee: [137.75, 0, 0], leftAnkle: [2.16, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("mountain-climber-m75", 0.75, "하이 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftHip: [-67.5, 0, 0], leftKnee: [108.66, 0, 0], leftAnkle: [-15.16, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("mountain-climber-m88", 0.88, "하이 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftHip: [-21.09, 0, 0], leftKnee: [43.21, 0, 0], leftAnkle: [3.88, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("mc-2", 1, "하이 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("mountain-climber-m113", 1.13, "오른 무릎 가슴으로", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightHip: [-21.09, 0, 0], rightKnee: [43.21, 0, 0], rightAnkle: [3.88, 0, 0] }, -0.44, 0)),
    kf("mountain-climber-m125", 1.25, "오른 무릎 가슴으로", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightHip: [-67.5, 0, 0], rightKnee: [108.66, 0, 0], rightAnkle: [-15.16, 0, 0] }, -0.44, 0)),
    kf("mountain-climber-m138", 1.38, "오른 무릎 가슴으로", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightHip: [-113.91, 0, 0], rightKnee: [137.75, 0, 0], rightAnkle: [2.16, 0, 0] }, -0.44, 0)),
    kf("mc-3", 1.5, "오른 무릎 가슴으로", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightHip: [-135, 0, 0], rightKnee: [137, 0, 0], rightAnkle: [19, 0, 0] }, -0.44, 0)),
    kf("mountain-climber-m163", 1.63, "하이 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightHip: [-113.91, 0, 0], rightKnee: [137.75, 0, 0], rightAnkle: [2.16, 0, 0] }, -0.44, 0)),
    kf("mountain-climber-m175", 1.75, "하이 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightHip: [-67.5, 0, 0], rightKnee: [108.66, 0, 0], rightAnkle: [-15.16, 0, 0] }, -0.44, 0)),
    kf("mountain-climber-m188", 1.88, "하이 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightHip: [-21.09, 0, 0], rightKnee: [43.21, 0, 0], rightAnkle: [3.88, 0, 0] }, -0.44, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  42) 사이드 플랭크 — side-plank
/*  왼쪽 옆으로 — 왼 팔꿈치 어깨 아래·발 옆날 접지, 머리–발끝 일직선, 엉덩이 살짝 올렸다 천천히 내림
/* ------------------------------------------------------------------ */
const SIDE_PLANK_PRESET: MotionClip = {
  version: 1,
  exerciseId: "side-plank",
  name: "사이드 플랭크",
  duration: 5,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("sp-0", 0, "사이드 플랭크 (머리–발끝 일직선)", pose({ pelvis: [75, -90, 0], leftShoulder: [-90, 6, 90], leftElbow: [-81, 0, 0], rightHip: [0, 0, 5] }, -0.538, -0.5)),
    kf("side-plank-m50", 0.5, "엉덩이 살짝 올림 (일직선 유지)", pose({ pelvis: [74.7, -90, 0], leftShoulder: [-90, 10.8, 90], leftElbow: [-84.35, 0, 0], rightHip: [0, 0, 5] }, -0.534, -0.5)),
    kf("sp-1", 1, "엉덩이 살짝 올림 (일직선 유지)", pose({ pelvis: [74.4, -90, 0], leftShoulder: [-90, 15.6, 90], leftElbow: [-87.7, 0, 0], rightHip: [0, 0, 5] }, -0.529, -0.5)),
    kf("sp-2", 2.4, "버티기", pose({ pelvis: [74.4, -90, 0], leftShoulder: [-90, 15.6, 90], leftElbow: [-87.7, 0, 0], rightHip: [0, 0, 5] }, -0.529, -0.5)),
    kf("side-plank-m300", 3, "천천히 내림", pose({ pelvis: [75, -90, 0], leftShoulder: [-90, 4.95, 90], leftElbow: [-78.8, 0, 0], rightHip: [0, 0, 5] }, -0.538, -0.5)),
    kf("sp-3", 3.6, "천천히 내림", pose({ pelvis: [75.6, -90, 0], leftShoulder: [-90, -5.7, 90], leftElbow: [-69.9, 0, 0], rightHip: [0, 0, 5] }, -0.547, -0.5)),
    kf("side-plank-m400", 4, "일직선으로 다시", pose({ pelvis: [75.3, -90, 0], leftShoulder: [-90, 0.15, 90], leftElbow: [-75.45, 0, 0], rightHip: [0, 0, 5] }, -0.543, -0.5)),
    kf("sp-4", 4.4, "일직선으로 다시", pose({ pelvis: [75, -90, 0], leftShoulder: [-90, 6, 90], leftElbow: [-81, 0, 0], rightHip: [0, 0, 5] }, -0.538, -0.5)),
  ],
};

/* ------------------------------------------------------------------ */
/*  43) 네발기기 다리 들기 (도니키 킥) — donkey-kick
/*  네발기기 — 한쪽 무릎을 90° 굽힌 채 뒤·위로(허벅지 수평), 발바닥이 천장을 본다, 좌우 번갈아
/* ------------------------------------------------------------------ */
const DONKEY_KICK_PRESET: MotionClip = {
  version: 1,
  exerciseId: "donkey-kick",
  name: "네발기기 다리 들기 (도니키 킥)",
  duration: 6,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("donkey-0", 0, "네발기기", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-80, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [85, 0, 0], rightHip: [-80, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [85, 0, 0] }, -0.466, 0)),
    kf("donkey-kick-m38", 0.38, "오른 다리 뒤·위로 (발바닥 천장)", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-80, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [85, 0, 0], rightHip: [-65.94, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [71.72, 0, 0] }, -0.466, 0)),
    kf("donkey-kick-m75", 0.75, "오른 다리 뒤·위로 (발바닥 천장)", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-80, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [85, 0, 0], rightHip: [-35, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [42.5, 0, 0] }, -0.466, 0)),
    kf("donkey-kick-m113", 1.13, "오른 다리 뒤·위로 (발바닥 천장)", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-80, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [85, 0, 0], rightHip: [-4.06, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [13.28, 0, 0] }, -0.466, 0)),
    kf("donkey-1", 1.5, "오른 다리 뒤·위로 (발바닥 천장)", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-80, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [85, 0, 0], rightHip: [10, 0, 0], rightKnee: [90, 0, 0] }, -0.466, 0)),
    kf("donkey-kick-m188", 1.88, "네발기기", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-80, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [85, 0, 0], rightHip: [-4.06, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [13.28, 0, 0] }, -0.466, 0)),
    kf("donkey-kick-m225", 2.25, "네발기기", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-80, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [85, 0, 0], rightHip: [-35, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [42.5, 0, 0] }, -0.466, 0)),
    kf("donkey-kick-m263", 2.63, "네발기기", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-80, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [85, 0, 0], rightHip: [-65.94, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [71.72, 0, 0] }, -0.466, 0)),
    kf("donkey-2", 3, "네발기기", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-80, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [85, 0, 0], rightHip: [-80, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [85, 0, 0] }, -0.466, 0)),
    kf("donkey-kick-m338", 3.38, "왼 다리 뒤·위로 (발바닥 천장)", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-65.94, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [71.72, 0, 0], rightHip: [-80, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [85, 0, 0] }, -0.466, 0)),
    kf("donkey-kick-m375", 3.75, "왼 다리 뒤·위로 (발바닥 천장)", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-35, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [42.5, 0, 0], rightHip: [-80, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [85, 0, 0] }, -0.466, 0)),
    kf("donkey-kick-m413", 4.13, "왼 다리 뒤·위로 (발바닥 천장)", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-4.06, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [13.28, 0, 0], rightHip: [-80, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [85, 0, 0] }, -0.466, 0)),
    kf("donkey-3", 4.5, "왼 다리 뒤·위로 (발바닥 천장)", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [10, 0, 0], leftKnee: [90, 0, 0], rightHip: [-80, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [85, 0, 0] }, -0.466, 0)),
    kf("donkey-kick-m488", 4.88, "네발기기", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-4.06, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [13.28, 0, 0], rightHip: [-80, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [85, 0, 0] }, -0.466, 0)),
    kf("donkey-kick-m525", 5.25, "네발기기", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-35, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [42.5, 0, 0], rightHip: [-80, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [85, 0, 0] }, -0.466, 0)),
    kf("donkey-kick-m563", 5.63, "네발기기", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-50, 0, 0], rightShoulder: [-50, 0, 0], leftHip: [-65.94, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [71.72, 0, 0], rightHip: [-80, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [85, 0, 0] }, -0.466, 0)),
  ],
};


/* ================================================================== */
/*  3차 배치 26종 — 하체·발목·코어·워밍업                                */
/*  · 접지는 FK(computeJointWorldPositions)로 검증: 발바닥 지지면(y≈0 또는   */
/*    스텝박스 윗면 y=0.4045)에 붙고 뚫지 않음. 좌우 대칭 운동은 mirrorJointEuler. */
/* ================================================================== */

/* ------------------------------------------------------------------ */
/*  44) 터치 앤 고 박스 스쿼트 — box-squat-touch
/*  무릎 높이 스텝박스 앞에 서서 힙 힌지로 앉아 엉덩이가 박스 윗면에 살짝 닿자마자 발바닥으로 밀어 일어선다 — 팔은 앞으로 나란히
/* ------------------------------------------------------------------ */
const BOX_SQUAT_TOUCH_PRESET: MotionClip = {
  version: 1,
  exerciseId: "box-squat-touch",
  name: "터치 앤 고 박스 스쿼트",
  duration: 4,
  interpolation: "smooth",
  prop: "step-box",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("bst-0", 0, "박스 앞에 서기", pose({ leftShoulder: [-30, 0, 8], leftElbow: [-14, 0, 0], rightShoulder: [-30, 0, -8], rightElbow: [-14, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0.4)),
    kf("box-squat-touch-f14", 0.14, "접지 보정", pose({ pelvis: [2.11, 0, 0], spine: [-0.14, 0, 0], chest: [-0.14, 0, 0], neck: [-0.84, 0, 0], leftShoulder: [-35.2, -0.17, 7.75], leftElbow: [-13.3, 0, 0], rightShoulder: [-35.2, 0.17, -7.75], rightElbow: [-13.3, 0, 0], leftHip: [-19.64, 0, 0], leftKnee: [32.35, 0, 0], leftAnkle: [-14.81, 0, 0], rightHip: [-19.64, 0, 0], rightKnee: [32.35, 0, 0], rightAnkle: [-14.81, 0, 0] }, -0.031, 0.385)),
    kf("box-squat-touch-m30", 0.3, "박스에 엉덩이 톡 (팔 앞으로)", pose({ pelvis: [4.69, 0, 0], spine: [-0.31, 0, 0], chest: [-0.31, 0, 0], neck: [-1.87, 0, 0], leftShoulder: [-41.56, -0.35, 7.43], leftElbow: [-12.44, 0, 0], rightShoulder: [-41.56, 0.35, -7.43], rightElbow: [-12.44, 0, 0], leftHip: [-31.84, 0, 0], leftKnee: [47.91, 0, 0], leftAnkle: [-20.76, 0, 0], rightHip: [-31.84, 0, 0], rightKnee: [47.91, 0, 0], rightAnkle: [-20.76, 0, 0] }, -0.069, 0.366)),
    kf("box-squat-touch-m60", 0.6, "박스에 엉덩이 톡 (팔 앞으로)", pose({ pelvis: [15, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6, 0, 0], leftShoulder: [-67, -0.67, 6], leftElbow: [-9, 0, 0], rightShoulder: [-67, 0.67, -6], rightElbow: [-9, 0, 0], leftHip: [-69.7, 0, 0], leftKnee: [84.08, 0, 0], leftAnkle: [-29.38, 0, 0], rightHip: [-69.7, 0, 0], rightKnee: [84.08, 0, 0], rightAnkle: [-29.38, 0, 0] }, -0.222, 0.291)),
    kf("box-squat-touch-m90", 0.9, "박스에 엉덩이 톡 (팔 앞으로)", pose({ pelvis: [25.31, 0, 0], spine: [-1.69, 0, 0], chest: [-1.69, 0, 0], neck: [-10.13, 0, 0], leftShoulder: [-92.44, -0.35, 4.57], leftElbow: [-5.56, 0, 0], rightShoulder: [-92.44, 0.35, -4.57], rightElbow: [-5.56, 0, 0], leftHip: [-104.93, 0, 0], leftKnee: [105.48, 0, 0], leftAnkle: [-25.86, 0, 0], rightHip: [-104.93, 0, 0], rightKnee: [105.48, 0, 0], rightAnkle: [-25.86, 0, 0] }, -0.375, 0.215)),
    kf("bst-1", 1.2, "박스에 엉덩이 톡 (팔 앞으로)", pose({ pelvis: [30, 0, 0], spine: [-2, 0, 0], chest: [-2, 0, 0], neck: [-12, 0, 0], leftShoulder: [-104, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-104, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-121.24, 0, 0], leftKnee: [111.86, 0, 0], leftAnkle: [-20.63, 0, 0], rightHip: [-121.24, 0, 0], rightKnee: [111.86, 0, 0], rightAnkle: [-20.63, 0, 0] }, -0.444, 0.181)),
    kf("bst-2", 1.5, "닿자마자 일어나기", pose({ pelvis: [30, 0, 0], spine: [-2, 0, 0], chest: [-2, 0, 0], neck: [-12, 0, 0], leftShoulder: [-104, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-104, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-121.24, 0, 0], leftKnee: [111.86, 0, 0], leftAnkle: [-20.63, 0, 0], rightHip: [-121.24, 0, 0], rightKnee: [111.86, 0, 0], rightAnkle: [-20.63, 0, 0] }, -0.444, 0.181)),
    kf("box-squat-touch-m193", 1.93, "선 자세", pose({ pelvis: [25.31, 0, 0], spine: [-1.69, 0, 0], chest: [-1.69, 0, 0], neck: [-10.13, 0, 0], leftShoulder: [-92.44, -0.35, 4.57], leftElbow: [-5.56, 0, 0], rightShoulder: [-92.44, 0.35, -4.57], rightElbow: [-5.56, 0, 0], leftHip: [-104.93, 0, 0], leftKnee: [105.48, 0, 0], leftAnkle: [-25.86, 0, 0], rightHip: [-104.93, 0, 0], rightKnee: [105.48, 0, 0], rightAnkle: [-25.86, 0, 0] }, -0.375, 0.215)),
    kf("box-squat-touch-m235", 2.35, "선 자세", pose({ pelvis: [15, 0, 0], spine: [-1, 0, 0], chest: [-1, 0, 0], neck: [-6, 0, 0], leftShoulder: [-67, -0.67, 6], leftElbow: [-9, 0, 0], rightShoulder: [-67, 0.67, -6], rightElbow: [-9, 0, 0], leftHip: [-69.7, 0, 0], leftKnee: [84.08, 0, 0], leftAnkle: [-29.38, 0, 0], rightHip: [-69.7, 0, 0], rightKnee: [84.08, 0, 0], rightAnkle: [-29.38, 0, 0] }, -0.222, 0.29)),
    kf("box-squat-touch-m278", 2.78, "선 자세", pose({ pelvis: [4.69, 0, 0], spine: [-0.31, 0, 0], chest: [-0.31, 0, 0], neck: [-1.87, 0, 0], leftShoulder: [-41.56, -0.35, 7.43], leftElbow: [-12.44, 0, 0], rightShoulder: [-41.56, 0.35, -7.43], rightElbow: [-12.44, 0, 0], leftHip: [-31.84, 0, 0], leftKnee: [47.91, 0, 0], leftAnkle: [-20.76, 0, 0], rightHip: [-31.84, 0, 0], rightKnee: [47.91, 0, 0], rightAnkle: [-20.76, 0, 0] }, -0.069, 0.366)),
    kf("box-squat-touch-f300", 3, "접지 보정", pose({ pelvis: [2.18, 0, 0], spine: [-0.14, 0, 0], chest: [-0.14, 0, 0], neck: [-0.87, 0, 0], leftShoulder: [-35.37, -0.18, 7.74], leftElbow: [-13.28, 0, 0], rightShoulder: [-35.37, 0.18, -7.74], rightElbow: [-13.28, 0, 0], leftHip: [-20, 0, 0], leftKnee: [32.84, 0, 0], leftAnkle: [-15.01, 0, 0], rightHip: [-20, 0, 0], rightKnee: [32.84, 0, 0], rightAnkle: [-15.01, 0, 0] }, -0.032, 0.384)),
    kf("bst-3", 3.2, "선 자세", pose({ leftShoulder: [-30, 0, 8], leftElbow: [-14, 0, 0], rightShoulder: [-30, 0, -8], rightElbow: [-14, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0.4)),
  ],
};

/* ------------------------------------------------------------------ */
/*  45) 스쿼트 점프 — squat-jump
/*  스쿼트(팔 뒤로) → 발바닥으로 힘껏 밀어 점프(팔 앞위로) → 공중에서 무릎·발목 폄 → 발 앞쪽 착지 → 무릎 굽혀 충격 흡수
/* ------------------------------------------------------------------ */
const SQUAT_JUMP_PRESET: MotionClip = {
  version: 1,
  exerciseId: "squat-jump",
  name: "스쿼트 점프",
  duration: 3,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("sj-0", 0, "선 자세", pose({ leftShoulder: [0, 0, 8], leftElbow: [-6, 0, 0], rightShoulder: [0, 0, -8], rightElbow: [-6, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
    kf("squat-jump-f2", 0.02, "접지 보정", pose({ pelvis: [1.45, 0, 0], neck: [-0.69, 0, 0], leftShoulder: [1.14, 0, 8], leftElbow: [-6.23, 0, 0], rightShoulder: [1.14, 0, -8], rightElbow: [-6.23, 0, 0], leftHip: [-14.27, 0, 0], leftKnee: [24.55, 0, 0], leftAnkle: [-11.72, 0, 0], rightHip: [-14.27, 0, 0], rightKnee: [24.55, 0, 0], rightAnkle: [-11.72, 0, 0] }, -0.018, -0.006)),
    kf("squat-jump-f4", 0.04, "접지 보정", pose({ pelvis: [2.89, 0, 0], neck: [-1.37, 0, 0], leftShoulder: [2.28, 0, 8], leftElbow: [-6.46, 0, 0], rightShoulder: [2.28, 0, -8], rightElbow: [-6.46, 0, 0], leftHip: [-21.15, 0, 0], leftKnee: [34.35, 0, 0], leftAnkle: [-16.09, 0, 0], rightHip: [-21.15, 0, 0], rightKnee: [34.35, 0, 0], rightAnkle: [-16.09, 0, 0] }, -0.035, -0.011)),
    kf("squat-jump-f8", 0.08, "접지 보정", pose({ pelvis: [5.79, 0, 0], neck: [-2.74, 0, 0], leftShoulder: [4.56, 0, 8], leftElbow: [-6.91, 0, 0], rightShoulder: [4.56, 0, -8], rightElbow: [-6.91, 0, 0], leftHip: [-32.22, 0, 0], leftKnee: [48.23, 0, 0], leftAnkle: [-21.8, 0, 0], rightHip: [-32.22, 0, 0], rightKnee: [48.23, 0, 0], rightAnkle: [-21.8, 0, 0] }, -0.07, -0.021)),
    kf("squat-jump-f15", 0.15, "접지 보정", pose({ pelvis: [10.52, 0, 0], neck: [-4.98, 0, 0], leftShoulder: [8.3, 0, 8], leftElbow: [-7.66, 0, 0], rightShoulder: [8.3, 0, -8], rightElbow: [-7.66, 0, 0], leftHip: [-47.49, 0, 0], leftKnee: [64.88, 0, 0], leftAnkle: [-27.91, 0, 0], rightHip: [-47.49, 0, 0], rightKnee: [64.88, 0, 0], rightAnkle: [-27.91, 0, 0] }, -0.127, -0.039)),
    kf("squat-jump-m28", 0.28, "스쿼트로 내려가기", pose({ pelvis: [19, 0, 0], neck: [-9, 0, 0], leftShoulder: [15, 0, 8], leftElbow: [-9, 0, 0], rightShoulder: [15, 0, -8], rightElbow: [-9, 0, 0], leftHip: [-71.9, 0, 0], leftKnee: [86.78, 0, 0], leftAnkle: [-33.88, 0, 0], rightHip: [-71.9, 0, 0], rightKnee: [86.78, 0, 0], rightAnkle: [-33.88, 0, 0] }, -0.23, -0.07)),
    kf("squat-jump-f40", 0.4, "접지 보정", pose({ pelvis: [26.92, 0, 0], neck: [-12.75, 0, 0], leftShoulder: [21.26, 0, 8], leftElbow: [-10.25, 0, 0], rightShoulder: [21.26, 0, -8], rightElbow: [-10.25, 0, 0], leftHip: [-93.9, 0, 0], leftKnee: [102.56, 0, 0], leftAnkle: [-35.58, 0, 0], rightHip: [-93.9, 0, 0], rightKnee: [102.56, 0, 0], rightAnkle: [-35.58, 0, 0] }, -0.326, -0.099)),
    kf("sj-1", 0.55, "스쿼트로 내려가기", pose({ pelvis: [38, 0, 0], neck: [-18, 0, 0], leftShoulder: [30, 0, 8], leftElbow: [-12, 0, 0], rightShoulder: [30, 0, -8], rightElbow: [-12, 0, 0], leftHip: [-125.73, 0, 0], leftKnee: [119.48, 0, 0], leftAnkle: [-31.74, 0, 0], rightHip: [-125.73, 0, 0], rightKnee: [119.48, 0, 0], rightAnkle: [-31.74, 0, 0] }, -0.46, -0.14)),
    kf("squat-jump-f63", 0.63, "접지 보정", pose({ pelvis: [29.2, 0, 0], neck: [-14.15, 0, 0], leftShoulder: [-9.04, -0.55, 7.56], leftElbow: [-10.9, 0, 0], rightShoulder: [-9.04, 0.55, -7.56], rightElbow: [-10.9, 0, 0], leftHip: [-94.63, 0, 0], leftKnee: [99.36, 0, 0], leftAnkle: [-33.93, 0, 0], rightHip: [-94.63, 0, 0], rightKnee: [99.36, 0, 0], rightAnkle: [-33.93, 0, 0] }, -0.311, -0.102)),
    kf("squat-jump-m70", 0.7, "밀어 올라 점프", pose({ pelvis: [22, 0, 0], neck: [-11, 0, 0], leftShoulder: [-41, -0.71, 7], leftElbow: [-10, 0, 0], rightShoulder: [-41, 0.71, -7], rightElbow: [-10, 0, 0], leftHip: [-69.98, 0, 0], leftKnee: [77.51, 0, 0], leftAnkle: [-29.53, 0, 0], rightHip: [-69.98, 0, 0], rightKnee: [77.51, 0, 0], rightAnkle: [-29.53, 0, 0] }, -0.189, -0.07)),
    kf("squat-jump-f77", 0.77, "접지 보정", pose({ pelvis: [14.8, 0, 0], neck: [-7.85, 0, 0], leftShoulder: [-72.96, -0.55, 6.44], leftElbow: [-9.1, 0, 0], rightShoulder: [-72.96, 0.55, -6.44], rightElbow: [-9.1, 0, 0], leftHip: [-42.27, 0, 0], leftKnee: [45.77, 0, 0], leftAnkle: [-18.3, 0, 0], rightHip: [-42.27, 0, 0], rightKnee: [45.77, 0, 0], rightAnkle: [-18.3, 0, 0] }, -0.067, -0.038)),
    kf("squat-jump-f79", 0.79, "접지 보정", pose({ pelvis: [12.6, 0, 0], neck: [-6.89, 0, 0], leftShoulder: [-82.72, -0.44, 6.29], leftElbow: [-8.83, 0, 0], rightShoulder: [-82.72, 0.44, -6.29], rightElbow: [-8.83, 0, 0], leftHip: [-30.96, 0, 0], leftKnee: [29.9, 0, 0], leftAnkle: [-11.54, 0, 0], rightHip: [-30.96, 0, 0], rightKnee: [29.9, 0, 0], rightAnkle: [-11.54, 0, 0] }, -0.029, -0.028)),
    kf("squat-jump-f81", 0.81, "접지 보정", pose({ pelvis: [10.4, 0, 0], neck: [-5.93, 0, 0], leftShoulder: [-92.48, -0.31, 6.17], leftElbow: [-8.55, 0, 0], rightShoulder: [-92.48, 0.31, -6.17], rightElbow: [-8.55, 0, 0], leftHip: [-12.99, 0, 0], leftKnee: [0.44, 0, 0], leftAnkle: [2.15, 0, 0], rightHip: [-12.99, 0, 0], rightKnee: [0.44, 0, 0], rightAnkle: [2.15, 0, 0] }, 0.008, -0.019)),
    kf("sj-2", 0.85, "밀어 올라 점프", pose({ pelvis: [6, 0, 0], neck: [-4, 0, 0], leftShoulder: [-112, 0, 6], leftElbow: [-8, 0, 0], rightShoulder: [-112, 0, -6], rightElbow: [-8, 0, 0], leftHip: [-4, 0, 0], leftKnee: [4, 0, 0], leftAnkle: [26, 0, 0], rightHip: [-4, 0, 0], rightKnee: [4, 0, 0], rightAnkle: [26, 0, 0] }, 0.082, 0)),
    kf("squat-jump-m100", 1, "공중 — 다리 쭉 펴기", pose({ pelvis: [3, 0, 0], neck: [-4, 0, 0], leftShoulder: [-140, 0, 6], leftElbow: [-6, 0, 0], rightShoulder: [-140, 0, -6], rightElbow: [-6, 0, 0], leftHip: [-3, 0, 0], leftKnee: [3, 0, 0], leftAnkle: [24, 0, 0], rightHip: [-3, 0, 0], rightKnee: [3, 0, 0], rightAnkle: [24, 0, 0] }, 0.211, 0.01)),
    kf("sj-3", 1.15, "공중 — 다리 쭉 펴기", pose({ neck: [-4, 0, 0], leftShoulder: [-168, 0, 6], leftElbow: [-4, 0, 0], rightShoulder: [-168, 0, -6], rightElbow: [-4, 0, 0], leftHip: [-2, 0, 0], leftKnee: [2, 0, 0], leftAnkle: [22, 0, 0], rightHip: [-2, 0, 0], rightKnee: [2, 0, 0], rightAnkle: [22, 0, 0] }, 0.34, 0.02)),
    kf("squat-jump-m127", 1.27, "발 앞쪽 착지", pose({ pelvis: [6, 0, 0], neck: [-5, 0, 0], leftShoulder: [-122, 0, 6], leftElbow: [-7, 0, 0], rightShoulder: [-122, 0, -6], rightElbow: [-7, 0, 0], leftHip: [-6, 0, 0], leftKnee: [9, 0, 0], leftAnkle: [23, 0, 0], rightHip: [-6, 0, 0], rightKnee: [9, 0, 0], rightAnkle: [23, 0, 0] }, 0.21, 0.01)),
    kf("sj-4", 1.4, "발 앞쪽 착지", pose({ pelvis: [12, 0, 0], neck: [-6, 0, 0], leftShoulder: [-76, 0, 6], leftElbow: [-10, 0, 0], rightShoulder: [-76, 0, -6], rightElbow: [-10, 0, 0], leftHip: [-10, 0, 0], leftKnee: [16, 0, 0], leftAnkle: [24, 0, 0], rightHip: [-10, 0, 0], rightKnee: [16, 0, 0], rightAnkle: [24, 0, 0] }, 0.08, 0)),
    kf("squat-jump-f144", 1.44, "접지 보정", pose({ pelvis: [14.51, 0, 0], neck: [-6.91, 0, 0], leftShoulder: [-76.69, 0, 6], leftElbow: [-9.55, 0, 0], rightShoulder: [-76.69, 0, -6], rightElbow: [-9.55, 0, 0], leftHip: [-16.57, 0, 0], leftKnee: [0.12, 0, 0], leftAnkle: [1.95, 0, 0], rightHip: [-16.57, 0, 0], rightKnee: [0.12, 0, 0], rightAnkle: [1.95, 0, 0] }, 0.03, -0.009)),
    kf("squat-jump-f148", 1.48, "접지 보정", pose({ pelvis: [17.02, 0, 0], neck: [-7.82, 0, 0], leftShoulder: [-77.37, 0, 6], leftElbow: [-9.09, 0, 0], rightShoulder: [-77.37, 0, -6], rightElbow: [-9.09, 0, 0], leftHip: [-31.84, 0, 0], leftKnee: [23.54, 0, 0], leftAnkle: [-8.72, 0, 0], rightHip: [-31.84, 0, 0], rightKnee: [23.54, 0, 0], rightAnkle: [-8.72, 0, 0] }, -0.02, -0.018)),
    kf("squat-jump-f152", 1.52, "접지 보정", pose({ pelvis: [19.51, 0, 0], neck: [-8.73, 0, 0], leftShoulder: [-78.05, 0, 6], leftElbow: [-8.64, 0, 0], rightShoulder: [-78.05, 0, -6], rightElbow: [-8.64, 0, 0], leftHip: [-46.86, 0, 0], leftKnee: [46.3, 0, 0], leftAnkle: [-18.95, 0, 0], rightHip: [-46.86, 0, 0], rightKnee: [46.3, 0, 0], rightAnkle: [-18.95, 0, 0] }, -0.07, -0.027)),
    kf("squat-jump-m158", 1.57, "무릎 굽혀 충격 흡수", pose({ pelvis: [23, 0, 0], neck: [-10, 0, 0], leftShoulder: [-79, 0, 6], leftElbow: [-8, 0, 0], rightShoulder: [-79, 0, -6], rightElbow: [-8, 0, 0], leftHip: [-62.34, 0, 0], leftKnee: [66.45, 0, 0], leftAnkle: [-27.11, 0, 0], rightHip: [-62.34, 0, 0], rightKnee: [66.45, 0, 0], rightAnkle: [-27.11, 0, 0] }, -0.14, -0.04)),
    kf("squat-jump-f167", 1.67, "접지 보정", pose({ pelvis: [29.41, 0, 0], neck: [-12.33, 0, 0], leftShoulder: [-80.75, 0, 6], leftElbow: [-6.83, 0, 0], rightShoulder: [-80.75, 0, -6], rightElbow: [-6.83, 0, 0], leftHip: [-86.65, 0, 0], leftKnee: [93, 0, 0], leftAnkle: [-35.76, 0, 0], rightHip: [-86.65, 0, 0], rightKnee: [93, 0, 0], rightAnkle: [-35.76, 0, 0] }, -0.268, -0.063)),
    kf("sj-5", 1.75, "무릎 굽혀 충격 흡수", pose({ pelvis: [34, 0, 0], neck: [-14, 0, 0], leftShoulder: [-82, 0, 6], leftElbow: [-6, 0, 0], rightShoulder: [-82, 0, -6], rightElbow: [-6, 0, 0], leftHip: [-103.47, 0, 0], leftKnee: [108.12, 0, 0], leftAnkle: [-38.65, 0, 0], rightHip: [-103.47, 0, 0], rightKnee: [108.12, 0, 0], rightAnkle: [-38.65, 0, 0] }, -0.36, -0.08)),
    kf("squat-jump-m217", 2.17, "선 자세", pose({ pelvis: [17, 0, 0], neck: [-7, 0, 0], leftShoulder: [-41, -0.37, 7], leftElbow: [-6, 0, 0], rightShoulder: [-41, 0.37, -7], rightElbow: [-6, 0, 0], leftHip: [-61.36, 0, 0], leftKnee: [77.09, 0, 0], leftAnkle: [-32.73, 0, 0], rightHip: [-61.36, 0, 0], rightKnee: [77.09, 0, 0], rightAnkle: [-32.73, 0, 0] }, -0.18, -0.04)),
    kf("squat-jump-f240", 2.4, "접지 보정", pose({ pelvis: [7.61, 0, 0], neck: [-3.13, 0, 0], leftShoulder: [-18.36, -0.25, 7.59], leftElbow: [-6, 0, 0], rightShoulder: [-18.36, 0.25, -7.59], rightElbow: [-6, 0, 0], leftHip: [-35.76, 0, 0], leftKnee: [51.77, 0, 0], leftAnkle: [-23.62, 0, 0], rightHip: [-35.76, 0, 0], rightKnee: [51.77, 0, 0], rightAnkle: [-23.62, 0, 0] }, -0.081, -0.018)),
    kf("squat-jump-f250", 2.5, "접지 보정", pose({ pelvis: [3.81, 0, 0], neck: [-1.56, 0, 0], leftShoulder: [-9.18, -0.14, 7.81], leftElbow: [-6, 0, 0], rightShoulder: [-9.18, 0.14, -7.81], rightElbow: [-6, 0, 0], leftHip: [-23.35, 0, 0], leftKnee: [36.91, 0, 0], leftAnkle: [-17.37, 0, 0], rightHip: [-23.35, 0, 0], rightKnee: [36.91, 0, 0], rightAnkle: [-17.37, 0, 0] }, -0.041, -0.009)),
    kf("squat-jump-f254", 2.54, "접지 보정", pose({ pelvis: [2.47, 0, 0], neck: [-1.01, 0, 0], leftShoulder: [-5.95, -0.09, 7.88], leftElbow: [-6, 0, 0], rightShoulder: [-5.95, 0.09, -7.88], rightElbow: [-6, 0, 0], leftHip: [-18.18, 0, 0], leftKnee: [30.05, 0, 0], leftAnkle: [-14.34, 0, 0], rightHip: [-18.18, 0, 0], rightKnee: [30.05, 0, 0], rightAnkle: [-14.34, 0, 0] }, -0.027, -0.006)),
    kf("sj-6", 2.6, "선 자세", pose({ leftShoulder: [0, 0, 8], leftElbow: [-6, 0, 0], rightShoulder: [0, 0, -8], rightElbow: [-6, 0, 0], leftHip: [-0.94, 0, 0], leftKnee: [1.88, 0, 0], leftAnkle: [-0.94, 0, 0], rightHip: [-0.94, 0, 0], rightKnee: [1.88, 0, 0], rightAnkle: [-0.94, 0, 0] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  46) 한 발 맨몸 힙 힌지 — single-leg-hip-hinge
/*  왼발로 서서 오른발 살짝 들고 힌지 — 몸통·든 다리 일직선 수평, 두 팔은 아래로 늘어뜨림, 엉덩이로 밀어 일어섬
/* ------------------------------------------------------------------ */
const SINGLE_LEG_HIP_HINGE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "single-leg-hip-hinge",
  name: "한 발 맨몸 힙 힌지",
  duration: 4,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("slhh-0", 0, "한 발 서기 (오른발 살짝 들기)", pose({ leftShoulder: [0, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-5, 0, 0], rightHip: [12, 0, 0], rightKnee: [40, 0, 0], rightAnkle: [15, 0, 0] }, 0, 0)),
    kf("single-leg-hip-hinge-m45", 0.45, "힌지 — 몸통·든 다리 일직선 수평", pose({ pelvis: [10.94, 0, 0], spine: [-0.47, 0, 0], chest: [-0.47, 0, 0], neck: [-1.56, 0, 0], leftShoulder: [-8.64, -0.36, 8.95], leftElbow: [-7.41, 0, 0], rightShoulder: [-8.64, 0.36, -8.95], rightElbow: [-7.41, 0, 0], leftHip: [-22.25, 0, 0], leftKnee: [19.02, 0, 0], leftAnkle: [-7.71, 0, 0], rightHip: [13.09, 0, 0], rightKnee: [34.69, 0, 0], rightAnkle: [16.56, 0, 0] }, -0.012, -0.01)),
    kf("single-leg-hip-hinge-m90", 0.9, "힌지 — 몸통·든 다리 일직선 수평", pose({ pelvis: [35, 0, 0], spine: [-1.5, 0, 0], chest: [-1.5, 0, 0], neck: [-5, 0, 0], leftShoulder: [-27.66, -0.59, 6.54], leftElbow: [-12.7, 0, 0], rightShoulder: [-27.66, 0.59, -6.54], rightElbow: [-12.7, 0, 0], leftHip: [-53.85, 0, 0], leftKnee: [26.37, 0, 0], leftAnkle: [-7.52, 0, 0], rightHip: [15.5, 0, 0], rightKnee: [23, 0, 0], rightAnkle: [20, 0, 0] }, -0.039, -0.031)),
    kf("single-leg-hip-hinge-m135", 1.35, "힌지 — 몸통·든 다리 일직선 수평", pose({ pelvis: [59.06, 0, 0], spine: [-2.53, 0, 0], chest: [-2.53, 0, 0], neck: [-8.44, 0, 0], leftShoulder: [-46.67, -0.01, 4.18], leftElbow: [-17.99, 0, 0], rightShoulder: [-46.67, 0.01, -4.18], rightElbow: [-17.99, 0, 0], leftHip: [-79.97, 0, 0], leftKnee: [24.04, 0, 0], leftAnkle: [-3.13, 0, 0], rightHip: [17.91, 0, 0], rightKnee: [11.31, 0, 0], rightAnkle: [23.44, 0, 0] }, -0.065, -0.052)),
    kf("slhh-1", 1.8, "힌지 — 몸통·든 다리 일직선 수평", pose({ pelvis: [70, 0, 0], spine: [-3, 0, 0], chest: [-3, 0, 0], neck: [-10, 0, 0], leftShoulder: [-55.3, 0.5, 3.2], leftElbow: [-20.4, 0, 0], rightShoulder: [-55.3, -0.5, -3.2], rightElbow: [-20.4, 0, 0], leftHip: [-90.07, 0, 0], leftKnee: [20.08, 0, 0], leftAnkle: [-0.01, 0, 0], rightHip: [19, 0, 0], rightKnee: [6, 0, 0], rightAnkle: [25, 0, 0] }, -0.077, -0.062)),
    kf("slhh-2", 2.4, "최저 유지", pose({ pelvis: [70, 0, 0], spine: [-3, 0, 0], chest: [-3, 0, 0], neck: [-10, 0, 0], leftShoulder: [-55.3, 0.5, 3.2], leftElbow: [-20.4, 0, 0], rightShoulder: [-55.3, -0.5, -3.2], rightElbow: [-20.4, 0, 0], leftHip: [-90.07, 0, 0], leftKnee: [20.08, 0, 0], leftAnkle: [-0.01, 0, 0], rightHip: [19, 0, 0], rightKnee: [6, 0, 0], rightAnkle: [25, 0, 0] }, -0.077, -0.062)),
    kf("single-leg-hip-hinge-m270", 2.7, "엉덩이 힘으로 일어서기", pose({ pelvis: [59.06, 0, 0], spine: [-2.53, 0, 0], chest: [-2.53, 0, 0], neck: [-8.44, 0, 0], leftShoulder: [-46.67, -0.01, 4.18], leftElbow: [-17.99, 0, 0], rightShoulder: [-46.67, 0.01, -4.18], rightElbow: [-17.99, 0, 0], leftHip: [-79.97, 0, 0], leftKnee: [24.04, 0, 0], leftAnkle: [-3.13, 0, 0], rightHip: [17.91, 0, 0], rightKnee: [11.31, 0, 0], rightAnkle: [23.44, 0, 0] }, -0.065, -0.052)),
    kf("single-leg-hip-hinge-m300", 3, "엉덩이 힘으로 일어서기", pose({ pelvis: [35, 0, 0], spine: [-1.5, 0, 0], chest: [-1.5, 0, 0], neck: [-5, 0, 0], leftShoulder: [-27.66, -0.59, 6.54], leftElbow: [-12.7, 0, 0], rightShoulder: [-27.66, 0.59, -6.54], rightElbow: [-12.7, 0, 0], leftHip: [-53.85, 0, 0], leftKnee: [26.37, 0, 0], leftAnkle: [-7.52, 0, 0], rightHip: [15.5, 0, 0], rightKnee: [23, 0, 0], rightAnkle: [20, 0, 0] }, -0.038, -0.031)),
    kf("single-leg-hip-hinge-m330", 3.3, "엉덩이 힘으로 일어서기", pose({ pelvis: [10.94, 0, 0], spine: [-0.47, 0, 0], chest: [-0.47, 0, 0], neck: [-1.56, 0, 0], leftShoulder: [-8.64, -0.36, 8.95], leftElbow: [-7.41, 0, 0], rightShoulder: [-8.64, 0.36, -8.95], rightElbow: [-7.41, 0, 0], leftHip: [-22.25, 0, 0], leftKnee: [19.02, 0, 0], leftAnkle: [-7.71, 0, 0], rightHip: [13.09, 0, 0], rightKnee: [34.69, 0, 0], rightAnkle: [16.56, 0, 0] }, -0.012, -0.01)),
    kf("slhh-3", 3.6, "엉덩이 힘으로 일어서기", pose({ leftShoulder: [0, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-5, 0, 0], rightHip: [12, 0, 0], rightKnee: [40, 0, 0], rightAnkle: [15, 0, 0] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  47) 힙 에어플레인 — hip-airplane
/*  한 발로 서서 상체 숙여 힌지 → 선 다리는 축 고정, 골반·상체 함께 돌려 뒤 다리를 옆·위로 열기 → 다시 아래로
/* ------------------------------------------------------------------ */
const HIP_AIRPLANE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "hip-airplane",
  name: "힙 에어플레인",
  duration: 5,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("ha-0", 0, "한 발 서기", pose({ leftShoulder: [0, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-5, 0, 0], rightHip: [12, 0, 0], rightKnee: [40, 0, 0], rightAnkle: [15, 0, 0] }, 0, 0)),
    kf("hip-airplane-m40", 0.4, "상체 숙여 힌지 (몸통·다리 일직선)", pose({ pelvis: [17.63, 0, 0], spine: [-1.56, 0, 0], chest: [-1.56, 0, 0], neck: [-3.11, 0, 0], leftShoulder: [-15.71, -0.53, 8.87], leftElbow: [-2.41, 0, 0], rightShoulder: [-15.71, 0.53, -8.87], rightElbow: [-2.41, 0, 0], leftHip: [-32.6, 6.7, 1.4], leftKnee: [23.9, 0, 0], leftAnkle: [-8.9, 1.1, 0.4], rightHip: [14.07, 0, 0], rightKnee: [30.93, 0, 0], rightAnkle: [17.33, 0, 0] }, -0.02, -0.016)),
    kf("hip-airplane-m80", 0.8, "상체 숙여 힌지 (몸통·다리 일직선)", pose({ pelvis: [50.37, 0, 0], spine: [-4.44, 0, 0], chest: [-4.44, 0, 0], neck: [-8.89, 0, 0], leftShoulder: [-44.89, -0.63, 6.57], leftElbow: [2.41, 0, 0], rightShoulder: [-44.89, 0.63, -6.57], rightElbow: [2.41, 0, 0], leftHip: [-73.3, 6.3, 1.7], leftKnee: [29.8, 0, 0], leftAnkle: [-7, 1.4, 0.9], rightHip: [17.93, 0, 0], rightKnee: [14.07, 0, 0], rightAnkle: [21.67, 0, 0] }, -0.063, -0.044)),
    kf("ha-1", 1.2, "상체 숙여 힌지 (몸통·다리 일직선)", pose({ pelvis: [68, 0, 0], spine: [-6, 0, 0], chest: [-6, 0, 0], neck: [-12, 0, 0], leftShoulder: [-60.6, -0.2, 5.4], leftElbow: [5, 0, 0], rightShoulder: [-60.6, 0.2, -5.4], rightElbow: [5, 0, 0], leftHip: [-92.1, 6.6, 1.6], leftKnee: [28, 0, 0], leftAnkle: [-4.1, 1.2, 1.2], rightHip: [20, 0, 0], rightKnee: [5, 0, 0], rightAnkle: [24, 0, 0] }, -0.085, -0.06)),
    kf("hip-airplane-m153", 1.53, "골반 열어 뒤 다리 옆으로 올리기", pose({ pelvis: [68, 7.78, 0], spine: [-6, 0, 0], chest: [-6, 0, 0], neck: [-12, 0, 0], leftShoulder: [-55.96, -0.59, -1.79], leftElbow: [-3.84, 0, 0], rightShoulder: [-59.56, 0.6, -12.55], rightElbow: [5, 0, 0], leftHip: [-91.2, 6.8, -6.2], leftKnee: [27.4, 0, 0], leftAnkle: [-3.4, 1.3, 1.1], rightHip: [20, 0, 0], rightKnee: [5, 0, 0], rightAnkle: [24, 0, 0] }, -0.096, -0.06)),
    kf("hip-airplane-m187", 1.87, "골반 열어 뒤 다리 옆으로 올리기", pose({ pelvis: [68, 22.22, 0], spine: [-6, 0, 0], chest: [-6, 0, 0], neck: [-12, 0, 0], leftShoulder: [-47.62, -2.83, -14.96], leftElbow: [-20.26, 0, 0], rightShoulder: [-57.52, 0.99, -25.84], rightElbow: [5, 0, 0], leftHip: [-89.8, 7, -20.3], leftKnee: [26.7, 0, 0], leftAnkle: [-2.4, 1.1, 0.8], rightHip: [20, 0, 0], rightKnee: [5, 0, 0], rightAnkle: [24, 0, 0] }, -0.119, -0.06)),
    kf("ha-2", 2.2, "골반 열어 뒤 다리 옆으로 올리기", pose({ pelvis: [68, 30, 0], spine: [-6, 0, 0], chest: [-6, 0, 0], neck: [-12, 0, 0], leftShoulder: [-43.4, -4.8, -21.9], leftElbow: [-29.1, 0, 0], rightShoulder: [-56.4, 1, -33], rightElbow: [5, 0, 0], leftHip: [-89.2, 7, -27.7], leftKnee: [26.8, 0, 0], leftAnkle: [-2.1, 1.1, 0.4], rightHip: [20, 0, 0], rightKnee: [5, 0, 0], rightAnkle: [24, 0, 0] }, -0.13, -0.06)),
    kf("ha-3", 2.6, "열기 유지", pose({ pelvis: [68, 30, 0], spine: [-6, 0, 0], chest: [-6, 0, 0], neck: [-12, 0, 0], leftShoulder: [-43.4, -4.8, -21.9], leftElbow: [-29.1, 0, 0], rightShoulder: [-56.4, 1, -33], rightElbow: [5, 0, 0], leftHip: [-89.2, 7, -27.7], leftKnee: [26.8, 0, 0], leftAnkle: [-2.1, 1.1, 0.4], rightHip: [20, 0, 0], rightKnee: [5, 0, 0], rightAnkle: [24, 0, 0] }, -0.13, -0.06)),
    kf("hip-airplane-m293", 2.93, "골반 다시 아래로", pose({ pelvis: [68, 22.22, 0], spine: [-6, 0, 0], chest: [-6, 0, 0], neck: [-12, 0, 0], leftShoulder: [-47.62, -2.83, -14.96], leftElbow: [-20.26, 0, 0], rightShoulder: [-57.52, 0.99, -25.84], rightElbow: [5, 0, 0], leftHip: [-89.8, 7, -20.3], leftKnee: [26.7, 0, 0], leftAnkle: [-2.4, 1.1, 0.8], rightHip: [20, 0, 0], rightKnee: [5, 0, 0], rightAnkle: [24, 0, 0] }, -0.119, -0.06)),
    kf("hip-airplane-m327", 3.27, "골반 다시 아래로", pose({ pelvis: [68, 7.78, 0], spine: [-6, 0, 0], chest: [-6, 0, 0], neck: [-12, 0, 0], leftShoulder: [-55.96, -0.59, -1.79], leftElbow: [-3.84, 0, 0], rightShoulder: [-59.56, 0.6, -12.55], rightElbow: [5, 0, 0], leftHip: [-91.2, 6.8, -6.2], leftKnee: [27.4, 0, 0], leftAnkle: [-3.4, 1.3, 1.1], rightHip: [20, 0, 0], rightKnee: [5, 0, 0], rightAnkle: [24, 0, 0] }, -0.096, -0.06)),
    kf("ha-4", 3.6, "골반 다시 아래로", pose({ pelvis: [68, 0, 0], spine: [-6, 0, 0], chest: [-6, 0, 0], neck: [-12, 0, 0], leftShoulder: [-60.6, -0.2, 5.4], leftElbow: [5, 0, 0], rightShoulder: [-60.6, 0.2, -5.4], rightElbow: [5, 0, 0], leftHip: [-92.1, 6.6, 1.6], leftKnee: [28, 0, 0], leftAnkle: [-4.1, 1.2, 1.2], rightHip: [20, 0, 0], rightKnee: [5, 0, 0], rightAnkle: [24, 0, 0] }, -0.085, -0.06)),
    kf("hip-airplane-m393", 3.93, "한 발 서기", pose({ pelvis: [50.37, 0, 0], spine: [-4.44, 0, 0], chest: [-4.44, 0, 0], neck: [-8.89, 0, 0], leftShoulder: [-44.89, -0.63, 6.57], leftElbow: [2.41, 0, 0], rightShoulder: [-44.89, 0.63, -6.57], rightElbow: [2.41, 0, 0], leftHip: [-73.3, 6.3, 1.7], leftKnee: [29.8, 0, 0], leftAnkle: [-7, 1.4, 0.9], rightHip: [17.93, 0, 0], rightKnee: [14.07, 0, 0], rightAnkle: [21.67, 0, 0] }, -0.063, -0.044)),
    kf("hip-airplane-m427", 4.27, "한 발 서기", pose({ pelvis: [17.63, 0, 0], spine: [-1.56, 0, 0], chest: [-1.56, 0, 0], neck: [-3.11, 0, 0], leftShoulder: [-15.71, -0.53, 8.87], leftElbow: [-2.41, 0, 0], rightShoulder: [-15.71, 0.53, -8.87], rightElbow: [-2.41, 0, 0], leftHip: [-32.6, 6.7, 1.4], leftKnee: [23.9, 0, 0], leftAnkle: [-8.9, 1.1, 0.4], rightHip: [14.07, 0, 0], rightKnee: [30.93, 0, 0], rightAnkle: [17.33, 0, 0] }, -0.02, -0.016)),
    kf("ha-5", 4.6, "한 발 서기", pose({ leftShoulder: [0, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [0, 0, -10], rightElbow: [-5, 0, 0], rightHip: [12, 0, 0], rightKnee: [40, 0, 0], rightAnkle: [15, 0, 0] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  48) 사이드 런지 — lateral-lunge
/*  두 발 모아 서서 한 발 옆으로 내딛고 그쪽 무릎 굽혀 앉기(반대 다리 폄) → 밀어 복귀, 좌우 번갈아
/* ------------------------------------------------------------------ */
const LATERAL_LUNGE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "lateral-lunge",
  name: "사이드 런지",
  duration: 6.7,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("ll-0", 0, "두 발 골반 너비로 서기 (팔 앞으로)", pose({ pelvis: [2, 0, 0], spine: [0, 0, -2], chest: [0, 0, -2], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-4.6, 6.3, -0.4], leftKnee: [4.8, 0, 0], leftAnkle: [-2.2, -0.3, 0.7], rightHip: [-4.6, -6.3, 0.4], rightKnee: [4.8, 0, 0], rightAnkle: [-2.2, 0.3, -0.7] }, 0, 0)),
    kf("ll-1", 0.12, "왼발 옆으로 내딛기", pose({ pelvis: [2, 0, 0], spine: [0, 0, -2], chest: [0, 0, -2], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-4.6, 6.3, -0.4], leftKnee: [4.8, 0, 0], leftAnkle: [-2.2, -0.3, 0.7], rightHip: [-4.6, -6.3, 0.4], rightKnee: [4.8, 0, 0], rightAnkle: [-2.2, 0.3, -0.7] }, 0, 0)),
    kf("ll-2", 0.28, "왼발 옆으로 내딛기", pose({ pelvis: [3, 0, 0], spine: [0, 0, -1], chest: [0, 0, -1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-18.5, 7.4, 16.8], leftKnee: [25.7, 0, 0], leftAnkle: [-11.1, -5.2, -14.2], rightHip: [-13.6, -9.7, -1.1], rightKnee: [19.9, 0, 0], rightAnkle: [-9.4, 3.6, -0.7] }, -0.012, -0.003)),
    kf("ll-3", 0.44, "왼발 옆으로 내딛기", pose({ pelvis: [4, 0, 0], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-7.5, 5.9, 29.6], leftKnee: [0.4, 0, 0], leftAnkle: [2.7, -1.5, -28.9], rightHip: [-19.6, -11.7, -2.4], rightKnee: [28.9, 0, 0], rightAnkle: [-13.4, 5.7, -0.8] }, -0.025, -0.007)),
    kf("ll-4", 0.6, "왼발 옆으로 내딛기", pose({ pelvis: [5, 0, 0], spine: [0, 0, 1], chest: [0, 0, 1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-9.8, 5.3, 42.6], leftKnee: [0.2, 0, 0], leftAnkle: [3.7, -2.7, -41.6], rightHip: [-24.4, -12.7, -3.5], rightKnee: [35.4, 0, 0], rightAnkle: [-16.3, 6.9, -0.9] }, -0.037, -0.01)),
    kf("ll-5", 0.72, "오른발 옆으로 내딛기", pose({ pelvis: [5, 0, 0], spine: [0, 0, 1], chest: [0, 0, 1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-9.8, 5.3, 42.6], leftKnee: [0.2, 0, 0], leftAnkle: [3.7, -2.7, -41.6], rightHip: [-24.4, -12.7, -3.5], rightKnee: [35.4, 0, 0], rightAnkle: [-16.3, 6.9, -0.9] }, -0.037, -0.01)),
    kf("ll-6", 0.89, "오른발 옆으로 내딛기", pose({ pelvis: [6.5, 0, 0], spine: [0, 0, 1], chest: [0, 0, 1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-11.8, 5.6, 40.9], leftKnee: [0.2, 0, 0], leftAnkle: [4.1, -3, -39.9], rightHip: [-37, -9.9, -14.3], rightKnee: [51.4, 0, 0], rightAnkle: [-22.1, 9.1, 7.3] }, -0.086, -0.015)),
    kf("ll-7", 1.05, "오른발 옆으로 내딛기", pose({ pelvis: [8, 0, 0], spine: [0, 0, 1], chest: [0, 0, 1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-13.4, 5.4, 39.3], leftKnee: [0.2, 0, 0], leftAnkle: [4.4, -2.9, -38.4], rightHip: [-44.1, -3.9, -23.1], rightKnee: [58.2, 0, 0], rightAnkle: [-23.2, 9.9, 16.4] }, -0.136, -0.02)),
    kf("ll-8", 1.17, "사이드 런지로 내려가기", pose({ pelvis: [8, 0, 0], spine: [0, 0, 1], chest: [0, 0, 1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-13.4, 5.4, 39.3], leftKnee: [0.2, 0, 0], leftAnkle: [4.4, -2.9, -38.4], rightHip: [-44.1, -3.9, -23.1], rightKnee: [58.2, 0, 0], rightAnkle: [-23.2, 9.9, 16.4] }, -0.136, -0.02)),
    kf("ll-9", 1.36, "사이드 런지로 내려가기", pose({ pelvis: [12, 0, 0], spine: [0, 0, 2], chest: [0, 0, 2], neck: [-6, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-19.5, 5.2, 43.6], leftKnee: [0.4, 0, 0], leftAnkle: [5.7, -4.4, -42.3], rightHip: [-57.2, 0.2, -24.8], rightKnee: [73.8, 0, 0], rightAnkle: [-28.9, 10.7, 17.4] }, -0.2, -0.03)),
    kf("ll-10", 1.56, "오른쪽 사이드 런지 (오른 무릎 굽힘·왼 다", pose({ pelvis: [16, 0, 0], spine: [0, 0, 3], chest: [0, 0, 3], neck: [-8, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-26, 4.2, 48.6], leftKnee: [1.1, 0, 0], leftAnkle: [7, -6.1, -46.9], rightHip: [-69.2, 4.8, -25.6], rightKnee: [86.7, 0, 0], rightAnkle: [-32.9, 11.1, 18.7] }, -0.266, -0.04)),
    kf("ll-11", 1.9, "최저 유지", pose({ pelvis: [16, 0, 0], spine: [0, 0, 3], chest: [0, 0, 3], neck: [-8, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-26, 4.2, 48.6], leftKnee: [1.1, 0, 0], leftAnkle: [7, -6.1, -46.9], rightHip: [-69.2, 4.8, -25.6], rightKnee: [86.7, 0, 0], rightAnkle: [-32.9, 11.1, 18.7] }, -0.266, -0.04)),
    kf("ll-12", 1.92, "밀어 일어서기", pose({ pelvis: [16, 0, 0], spine: [0, 0, 3], chest: [0, 0, 3], neck: [-8, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-26, 4.2, 48.6], leftKnee: [1.1, 0, 0], leftAnkle: [7, -6.1, -46.9], rightHip: [-69.2, 4.8, -25.6], rightKnee: [86.7, 0, 0], rightAnkle: [-32.9, 11.1, 18.7] }, -0.266, -0.04)),
    kf("ll-13", 2.11, "밀어 일어서기", pose({ pelvis: [12, 0, 0], spine: [0, 0, 2], chest: [0, 0, 2], neck: [-6, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-19.5, 5.2, 43.6], leftKnee: [0.4, 0, 0], leftAnkle: [5.7, -4.4, -42.3], rightHip: [-57.2, 0.2, -24.8], rightKnee: [73.8, 0, 0], rightAnkle: [-28.9, 10.7, 17.4] }, -0.2, -0.03)),
    kf("ll-14", 2.3, "밀어 일어서기", pose({ pelvis: [8, 0, 0], spine: [0, 0, 1], chest: [0, 0, 1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-13.4, 5.4, 39.3], leftKnee: [0.2, 0, 0], leftAnkle: [4.4, -2.9, -38.4], rightHip: [-44.1, -3.9, -23.1], rightKnee: [58.2, 0, 0], rightAnkle: [-23.2, 9.9, 16.4] }, -0.136, -0.02)),
    kf("ll-15", 2.42, "오른발 당기기", pose({ pelvis: [8, 0, 0], spine: [0, 0, 1], chest: [0, 0, 1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-13.4, 5.4, 39.3], leftKnee: [0.2, 0, 0], leftAnkle: [4.4, -2.9, -38.4], rightHip: [-44.1, -3.9, -23.1], rightKnee: [58.2, 0, 0], rightAnkle: [-23.2, 9.9, 16.4] }, -0.136, -0.02)),
    kf("ll-16", 2.58, "오른발 당기기", pose({ pelvis: [6.5, 0, 0], spine: [0, 0, 1], chest: [0, 0, 1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-11.8, 5.6, 40.9], leftKnee: [0.2, 0, 0], leftAnkle: [4.1, -3, -39.9], rightHip: [-37, -9.9, -14.3], rightKnee: [51.4, 0, 0], rightAnkle: [-22.1, 9.1, 7.3] }, -0.086, -0.015)),
    kf("ll-17", 2.75, "오른발 당기기", pose({ pelvis: [5, 0, 0], spine: [0, 0, 1], chest: [0, 0, 1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-9.8, 5.3, 42.6], leftKnee: [0.2, 0, 0], leftAnkle: [3.7, -2.7, -41.6], rightHip: [-24.4, -12.7, -3.5], rightKnee: [35.4, 0, 0], rightAnkle: [-16.3, 6.9, -0.9] }, -0.037, -0.01)),
    kf("ll-18", 2.87, "두 발 모아 서기", pose({ pelvis: [5, 0, 0], spine: [0, 0, 1], chest: [0, 0, 1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-9.8, 5.3, 42.6], leftKnee: [0.2, 0, 0], leftAnkle: [3.7, -2.7, -41.6], rightHip: [-24.4, -12.7, -3.5], rightKnee: [35.4, 0, 0], rightAnkle: [-16.3, 6.9, -0.9] }, -0.037, -0.01)),
    kf("ll-19", 3.01, "두 발 모아 서기", pose({ pelvis: [4, 0, 0], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-7.5, 5.9, 29.6], leftKnee: [0.4, 0, 0], leftAnkle: [2.7, -1.5, -28.9], rightHip: [-19.6, -11.7, -2.4], rightKnee: [28.9, 0, 0], rightAnkle: [-13.4, 5.7, -0.8] }, -0.025, -0.007)),
    kf("ll-20", 3.16, "두 발 모아 서기", pose({ pelvis: [3, 0, 0], spine: [0, 0, -1], chest: [0, 0, -1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-18.5, 7.4, 16.8], leftKnee: [25.7, 0, 0], leftAnkle: [-11.1, -5.2, -14.2], rightHip: [-13.6, -9.7, -1.1], rightKnee: [19.9, 0, 0], rightAnkle: [-9.4, 3.6, -0.7] }, -0.012, -0.003)),
    kf("ll-21", 3.3, "두 발 모아 서기", pose({ pelvis: [2, 0, 0], spine: [0, 0, -2], chest: [0, 0, -2], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-4.6, 6.3, -0.4], leftKnee: [4.8, 0, 0], leftAnkle: [-2.2, -0.3, 0.7], rightHip: [-4.6, -6.3, 0.4], rightKnee: [4.8, 0, 0], rightAnkle: [-2.2, 0.3, -0.7] }, 0, 0)),
    kf("ll-22", 3.42, "오른발 옆으로 내딛기", pose({ pelvis: [2, 0, 0], spine: [0, 0, 2], chest: [0, 0, 2], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-4.6, 6.3, -0.4], leftKnee: [4.8, 0, 0], leftAnkle: [-2.2, -0.3, 0.7], rightHip: [-4.6, -6.3, 0.4], rightKnee: [4.8, 0, 0], rightAnkle: [-2.2, 0.3, -0.7] }, 0, 0)),
    kf("ll-23", 3.58, "오른발 옆으로 내딛기", pose({ pelvis: [3, 0, 0], spine: [0, 0, 1], chest: [0, 0, 1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-13.6, 9.7, 1.1], leftKnee: [19.9, 0, 0], leftAnkle: [-9.4, -3.6, 0.7], rightHip: [-18.5, -7.4, -16.8], rightKnee: [25.7, 0, 0], rightAnkle: [-11.1, 5.2, 14.2] }, -0.012, -0.003)),
    kf("ll-24", 3.74, "오른발 옆으로 내딛기", pose({ pelvis: [4, 0, 0], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-19.7, 11.7, 2.4], leftKnee: [28.9, 0, 0], leftAnkle: [-13.4, -5.7, 0.8], rightHip: [-7.4, -5.8, -29.6], rightKnee: [0.4, 0, 0], rightAnkle: [2.7, 1.5, 28.9] }, -0.025, -0.007)),
    kf("ll-25", 3.9, "오른발 옆으로 내딛기", pose({ pelvis: [5, 0, 0], spine: [0, 0, -1], chest: [0, 0, -1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-24.4, 12.8, 3.5], leftKnee: [35.4, 0, 0], leftAnkle: [-16.3, -6.9, 0.9], rightHip: [-9.8, -5.4, -42.6], rightKnee: [0.2, 0, 0], rightAnkle: [3.7, 2.7, 41.6] }, -0.037, -0.01)),
    kf("ll-26", 4.02, "왼발 옆으로 내딛기", pose({ pelvis: [5, 0, 0], spine: [0, 0, -1], chest: [0, 0, -1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-24.4, 12.8, 3.5], leftKnee: [35.4, 0, 0], leftAnkle: [-16.3, -6.9, 0.9], rightHip: [-9.8, -5.4, -42.6], rightKnee: [0.2, 0, 0], rightAnkle: [3.7, 2.7, 41.6] }, -0.037, -0.01)),
    kf("ll-27", 4.18, "왼발 옆으로 내딛기", pose({ pelvis: [6.5, 0, 0], spine: [0, 0, -1], chest: [0, 0, -1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-37, 9.9, 14.3], leftKnee: [51.4, 0, 0], leftAnkle: [-22.1, -9.1, -7.3], rightHip: [-11.6, -5.4, -40.9], rightKnee: [0.2, 0, 0], rightAnkle: [4.1, 2.8, 40] }, -0.086, -0.015)),
    kf("ll-28", 4.35, "왼발 옆으로 내딛기", pose({ pelvis: [8, 0, 0], spine: [0, 0, -1], chest: [0, 0, -1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-44.1, 3.9, 23.1], leftKnee: [58.2, 0, 0], leftAnkle: [-23.2, -9.9, -16.4], rightHip: [-13.4, -5.4, -39.3], rightKnee: [0.2, 0, 0], rightAnkle: [4.4, 2.9, 38.4] }, -0.136, -0.02)),
    kf("ll-29", 4.47, "사이드 런지로 내려가기", pose({ pelvis: [8, 0, 0], spine: [0, 0, -1], chest: [0, 0, -1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-44.1, 3.9, 23.1], leftKnee: [58.2, 0, 0], leftAnkle: [-23.2, -9.9, -16.4], rightHip: [-13.4, -5.4, -39.3], rightKnee: [0.2, 0, 0], rightAnkle: [4.4, 2.9, 38.4] }, -0.136, -0.02)),
    kf("ll-30", 4.66, "사이드 런지로 내려가기", pose({ pelvis: [12, 0, 0], spine: [0, 0, -2], chest: [0, 0, -2], neck: [-6, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-57.2, -0.2, 24.8], leftKnee: [73.8, 0, 0], leftAnkle: [-28.9, -10.7, -17.4], rightHip: [-19.4, -5, -43.6], rightKnee: [0.4, 0, 0], rightAnkle: [5.7, 4.2, 42.3] }, -0.2, -0.03)),
    kf("ll-31", 4.86, "왼쪽 사이드 런지 (왼 무릎 굽힘·오른 다리", pose({ pelvis: [16, 0, 0], spine: [0, 0, -3], chest: [0, 0, -3], neck: [-8, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-69.2, -4.8, 25.6], leftKnee: [86.7, 0, 0], leftAnkle: [-32.9, -11.1, -18.7], rightHip: [-26, -4.2, -48.6], rightKnee: [1.1, 0, 0], rightAnkle: [7, 6.1, 46.9] }, -0.266, -0.04)),
    kf("ll-32", 5.2, "최저 유지", pose({ pelvis: [16, 0, 0], spine: [0, 0, -3], chest: [0, 0, -3], neck: [-8, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-69.2, -4.8, 25.6], leftKnee: [86.7, 0, 0], leftAnkle: [-32.9, -11.1, -18.7], rightHip: [-26, -4.2, -48.6], rightKnee: [1.1, 0, 0], rightAnkle: [7, 6.1, 46.9] }, -0.266, -0.04)),
    kf("ll-33", 5.22, "밀어 일어서기", pose({ pelvis: [16, 0, 0], spine: [0, 0, -3], chest: [0, 0, -3], neck: [-8, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-69.2, -4.8, 25.6], leftKnee: [86.7, 0, 0], leftAnkle: [-32.9, -11.1, -18.7], rightHip: [-26, -4.2, -48.6], rightKnee: [1.1, 0, 0], rightAnkle: [7, 6.1, 46.9] }, -0.266, -0.04)),
    kf("ll-34", 5.41, "밀어 일어서기", pose({ pelvis: [12, 0, 0], spine: [0, 0, -2], chest: [0, 0, -2], neck: [-6, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-57.2, -0.2, 24.8], leftKnee: [73.8, 0, 0], leftAnkle: [-28.9, -10.7, -17.4], rightHip: [-19.4, -5, -43.6], rightKnee: [0.4, 0, 0], rightAnkle: [5.7, 4.2, 42.3] }, -0.2, -0.03)),
    kf("ll-35", 5.6, "밀어 일어서기", pose({ pelvis: [8, 0, 0], spine: [0, 0, -1], chest: [0, 0, -1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-44.1, 3.9, 23.1], leftKnee: [58.2, 0, 0], leftAnkle: [-23.2, -9.9, -16.4], rightHip: [-13.4, -5.4, -39.3], rightKnee: [0.2, 0, 0], rightAnkle: [4.4, 2.9, 38.4] }, -0.136, -0.02)),
    kf("ll-36", 5.72, "왼발 당기기", pose({ pelvis: [8, 0, 0], spine: [0, 0, -1], chest: [0, 0, -1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-44.1, 3.9, 23.1], leftKnee: [58.2, 0, 0], leftAnkle: [-23.2, -9.9, -16.4], rightHip: [-13.4, -5.4, -39.3], rightKnee: [0.2, 0, 0], rightAnkle: [4.4, 2.9, 38.4] }, -0.136, -0.02)),
    kf("ll-37", 5.88, "왼발 당기기", pose({ pelvis: [6.5, 0, 0], spine: [0, 0, -1], chest: [0, 0, -1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-37, 9.9, 14.3], leftKnee: [51.4, 0, 0], leftAnkle: [-22.1, -9.1, -7.3], rightHip: [-11.6, -5.4, -40.9], rightKnee: [0.2, 0, 0], rightAnkle: [4.1, 2.8, 40] }, -0.086, -0.015)),
    kf("ll-38", 6.05, "왼발 당기기", pose({ pelvis: [5, 0, 0], spine: [0, 0, -1], chest: [0, 0, -1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-24.4, 12.8, 3.5], leftKnee: [35.4, 0, 0], leftAnkle: [-16.3, -6.9, 0.9], rightHip: [-9.8, -5.4, -42.6], rightKnee: [0.2, 0, 0], rightAnkle: [3.7, 2.7, 41.6] }, -0.037, -0.01)),
    kf("ll-39", 6.17, "두 발 모아 서기", pose({ pelvis: [5, 0, 0], spine: [0, 0, -1], chest: [0, 0, -1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-24.4, 12.8, 3.5], leftKnee: [35.4, 0, 0], leftAnkle: [-16.3, -6.9, 0.9], rightHip: [-9.8, -5.4, -42.6], rightKnee: [0.2, 0, 0], rightAnkle: [3.7, 2.7, 41.6] }, -0.037, -0.01)),
    kf("ll-40", 6.31, "두 발 모아 서기", pose({ pelvis: [4, 0, 0], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-19.7, 11.7, 2.4], leftKnee: [28.9, 0, 0], leftAnkle: [-13.4, -5.7, 0.8], rightHip: [-7.4, -5.8, -29.6], rightKnee: [0.4, 0, 0], rightAnkle: [2.7, 1.5, 28.9] }, -0.025, -0.007)),
    kf("ll-41", 6.46, "두 발 모아 서기", pose({ pelvis: [3, 0, 0], spine: [0, 0, 1], chest: [0, 0, 1], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-13.6, 9.7, 1.1], leftKnee: [19.9, 0, 0], leftAnkle: [-9.4, -3.6, 0.7], rightHip: [-18.5, -7.4, -16.8], rightKnee: [25.7, 0, 0], rightAnkle: [-11.1, 5.2, 14.2] }, -0.012, -0.003)),
    kf("ll-42", 6.6, "두 발 모아 서기", pose({ pelvis: [2, 0, 0], spine: [0, 0, 2], chest: [0, 0, 2], neck: [-4, 0, 0], leftShoulder: [-88, 0, 4], leftElbow: [-4, 0, 0], rightShoulder: [-88, 0, -4], rightElbow: [-4, 0, 0], leftHip: [-4.6, 6.3, -0.4], leftKnee: [4.8, 0, 0], leftAnkle: [-2.2, -0.3, 0.7], rightHip: [-4.6, -6.3, 0.4], rightKnee: [4.8, 0, 0], rightAnkle: [-2.2, 0.3, -0.7] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  49) 커시 런지 — curtsy-lunge
/*  손 가슴 앞으로 모으고 한 발을 반대 다리 뒤로 대각선 교차해 두 무릎 90°로 내려간 뒤 밀어 복귀, 좌우 번갈아
/* ------------------------------------------------------------------ */
const CURTSY_LUNGE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "curtsy-lunge",
  name: "커시 런지",
  duration: 4.9,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("cl-0", 0, "두 발 골반 너비 — 손 가슴 앞으로", pose({ neck: [-4, 0, 0], leftShoulder: [-11.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-11.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-2.7, 8.4, 0.4], leftKnee: [5.4, 0, 0], leftAnkle: [-2.6, -0.4, 0], rightHip: [-2.7, -6, -0.3], rightKnee: [5.4, 0, 0], rightAnkle: [-2.6, 0, 0] }, 0, 0)),
    kf("cl-1", 0.12, "왼발 들어 뒤로 교차", pose({ neck: [-4, 0, 0], leftShoulder: [-11.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-11.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-2.7, 8.4, 0.4], leftKnee: [5.4, 0, 0], leftAnkle: [-2.6, -0.4, 0], rightHip: [-2.7, -6, -0.3], rightKnee: [5.4, 0, 0], rightAnkle: [-2.6, 0, 0] }, 0, 0)),
    kf("cl-2", 0.25, "왼발 들어 뒤로 교차", pose({ pelvis: [1.33, 0, 0], neck: [-4, 0, 0], leftShoulder: [-13.2, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-13.2, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-13.5, 15.5, -1.3], leftKnee: [35.5, 0, 0], leftAnkle: [-23.6, -1.3, 4.4], rightHip: [-13.2, -5.4, -1.1], rightKnee: [23.2, 0, 0], rightAnkle: [-11.3, -0.5, 0] }, -0.015, 0)),
    kf("cl-3", 0.37, "왼발 들어 뒤로 교차", pose({ pelvis: [2.67, 0, 0], neck: [-4, 0, 0], leftShoulder: [-14.6, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-14.6, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-12.5, 17.8, -6.2], leftKnee: [44.9, 0, 0], leftAnkle: [-35.6, 2.5, 9], rightHip: [-19.3, -5, -1.5], rightKnee: [32.3, 0, 0], rightAnkle: [-15.7, -0.8, 0] }, -0.03, 0)),
    kf("cl-4", 0.5, "왼발 들어 뒤로 교차", pose({ pelvis: [4, 0, 0], neck: [-4, 0, 0], leftShoulder: [-15.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-15.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-7.4, 18.9, -12.9], leftKnee: [47.4, 0, 0], leftAnkle: [-45.3, 6.1, 13.9], rightHip: [-24.6, -4.7, -1.7], rightKnee: [39.9, 0, 0], rightAnkle: [-19.3, -0.9, 0] }, -0.047, 0)),
    kf("cl-5", 0.62, "왼발 뒤로 교차 — 내려가기", pose({ pelvis: [4, 0, 0], neck: [-4, 0, 0], leftShoulder: [-15.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-15.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-7.4, 18.9, -12.9], leftKnee: [47.4, 0, 0], leftAnkle: [-45.3, 6.1, 13.9], rightHip: [-24.6, -4.7, -1.7], rightKnee: [39.9, 0, 0], rightAnkle: [-19.3, -0.9, 0] }, -0.047, 0)),
    kf("cl-6", 0.76, "왼발 뒤로 교차 — 내려가기", pose({ pelvis: [4.67, 0, 0], neck: [-4, 0, 0], leftShoulder: [-16.6, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-16.6, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-11.8, 20.2, -18.8], leftKnee: [64, 0, 0], leftAnkle: [-59.2, 7.4, 21.1], rightHip: [-43, -3.8, -3], rightKnee: [76, 0, 0], rightAnkle: [-37.5, -1.1, 0] }, -0.168, 0.007)),
    kf("cl-7", 0.91, "왼발 뒤로 교차 — 내려가기", pose({ pelvis: [5.33, 0, 0], neck: [-4, 0, 0], leftShoulder: [-17.2, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-17.2, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-12.3, 21.6, -27.4], leftKnee: [74.2, 0, 0], leftAnkle: [-70.7, 7.6, 29.8], rightHip: [-56.1, -3, -3.7], rightKnee: [101.3, 0, 0], rightAnkle: [-50.3, -1.2, 0.1] }, -0.292, 0.013)),
    kf("cl-8", 1.06, "왼쪽 커시 런지 (두 무릎 90°)", pose({ pelvis: [6, 0, 0], neck: [-4, 0, 0], leftShoulder: [-17.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-17.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-9.9, 22, -38.6], leftKnee: [79.2, 0, 0], leftAnkle: [-79.7, 6.8, 39.9], rightHip: [-66.7, -2.1, -4.1], rightKnee: [122.4, 0, 0], rightAnkle: [-61.4, -1.3, 0.2] }, -0.413, 0.02)),
    kf("cl-9", 1.4, "최저 유지", pose({ pelvis: [6, 0, 0], neck: [-4, 0, 0], leftShoulder: [-17.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-17.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-9.9, 22, -38.6], leftKnee: [79.2, 0, 0], leftAnkle: [-79.7, 6.8, 39.9], rightHip: [-66.7, -2.1, -4.1], rightKnee: [122.4, 0, 0], rightAnkle: [-61.4, -1.3, 0.2] }, -0.413, 0.02)),
    kf("cl-10", 1.42, "밀고 올라오기", pose({ pelvis: [6, 0, 0], neck: [-4, 0, 0], leftShoulder: [-17.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-17.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-9.9, 22, -38.6], leftKnee: [79.2, 0, 0], leftAnkle: [-79.7, 6.8, 39.9], rightHip: [-66.7, -2.1, -4.1], rightKnee: [122.4, 0, 0], rightAnkle: [-61.4, -1.3, 0.2] }, -0.413, 0.02)),
    kf("cl-11", 1.56, "밀고 올라오기", pose({ pelvis: [5.33, 0, 0], neck: [-4, 0, 0], leftShoulder: [-17.2, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-17.2, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-12.3, 21.6, -27.4], leftKnee: [74.2, 0, 0], leftAnkle: [-70.7, 7.6, 29.8], rightHip: [-56.1, -3, -3.7], rightKnee: [101.3, 0, 0], rightAnkle: [-50.3, -1.2, 0.1] }, -0.292, 0.013)),
    kf("cl-12", 1.71, "밀고 올라오기", pose({ pelvis: [4.67, 0, 0], neck: [-4, 0, 0], leftShoulder: [-16.6, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-16.6, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-11.8, 20.2, -18.8], leftKnee: [64, 0, 0], leftAnkle: [-59.2, 7.4, 21.1], rightHip: [-43, -3.8, -3], rightKnee: [76, 0, 0], rightAnkle: [-37.5, -1.1, 0] }, -0.168, 0.007)),
    kf("cl-13", 1.85, "밀고 올라오기", pose({ pelvis: [4, 0, 0], neck: [-4, 0, 0], leftShoulder: [-15.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-15.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-7.4, 18.9, -12.9], leftKnee: [47.4, 0, 0], leftAnkle: [-45.3, 6.1, 13.9], rightHip: [-24.6, -4.7, -1.7], rightKnee: [39.9, 0, 0], rightAnkle: [-19.3, -0.9, 0] }, -0.047, 0)),
    kf("cl-14", 1.97, "두 발 서기", pose({ pelvis: [4, 0, 0], neck: [-4, 0, 0], leftShoulder: [-15.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-15.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-7.4, 18.9, -12.9], leftKnee: [47.4, 0, 0], leftAnkle: [-45.3, 6.1, 13.9], rightHip: [-24.6, -4.7, -1.7], rightKnee: [39.9, 0, 0], rightAnkle: [-19.3, -0.9, 0] }, -0.047, 0)),
    kf("cl-15", 2.1, "두 발 서기", pose({ pelvis: [2.67, 0, 0], neck: [-4, 0, 0], leftShoulder: [-14.6, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-14.6, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-12.5, 17.8, -6.2], leftKnee: [44.9, 0, 0], leftAnkle: [-35.6, 2.5, 9], rightHip: [-19.3, -5, -1.5], rightKnee: [32.3, 0, 0], rightAnkle: [-15.7, -0.8, 0] }, -0.03, 0)),
    kf("cl-16", 2.22, "두 발 서기", pose({ pelvis: [1.33, 0, 0], neck: [-4, 0, 0], leftShoulder: [-13.2, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-13.2, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-13.5, 15.5, -1.3], leftKnee: [35.5, 0, 0], leftAnkle: [-23.6, -1.3, 4.4], rightHip: [-13.2, -5.4, -1.1], rightKnee: [23.2, 0, 0], rightAnkle: [-11.3, -0.5, 0] }, -0.015, 0)),
    kf("cl-17", 2.35, "두 발 서기", pose({ neck: [-4, 0, 0], leftShoulder: [-11.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-11.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-2.7, 8.4, 0.4], leftKnee: [5.4, 0, 0], leftAnkle: [-2.6, -0.4, 0], rightHip: [-2.7, -6, -0.3], rightKnee: [5.4, 0, 0], rightAnkle: [-2.6, 0, 0] }, 0, 0)),
    kf("cl-18", 2.47, "오른발 들어 뒤로 교차", pose({ neck: [-4, 0, 0], leftShoulder: [-11.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-11.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-2.7, 6, 0.3], leftKnee: [5.4, 0, 0], leftAnkle: [-2.6, 0, 0], rightHip: [-2.7, -8.4, -0.4], rightKnee: [5.4, 0, 0], rightAnkle: [-2.6, 0.4, 0] }, 0, 0)),
    kf("cl-19", 2.6, "오른발 들어 뒤로 교차", pose({ pelvis: [1.33, 0, 0], neck: [-4, 0, 0], leftShoulder: [-13.2, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-13.2, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-13.2, 5.4, 1.1], leftKnee: [23.2, 0, 0], leftAnkle: [-11.3, 0.5, 0], rightHip: [-13.5, -15.5, 1.3], rightKnee: [35.5, 0, 0], rightAnkle: [-23.6, 1.3, -4.4] }, -0.015, 0)),
    kf("cl-20", 2.72, "오른발 들어 뒤로 교차", pose({ pelvis: [2.67, 0, 0], neck: [-4, 0, 0], leftShoulder: [-14.6, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-14.6, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-19.3, 5, 1.5], leftKnee: [32.3, 0, 0], leftAnkle: [-15.7, 0.8, 0], rightHip: [-12.5, -17.8, 6.2], rightKnee: [44.9, 0, 0], rightAnkle: [-35.6, -2.5, -9] }, -0.03, 0)),
    kf("cl-21", 2.85, "오른발 들어 뒤로 교차", pose({ pelvis: [4, 0, 0], neck: [-4, 0, 0], leftShoulder: [-15.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-15.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-24.6, 4.7, 1.7], leftKnee: [39.9, 0, 0], leftAnkle: [-19.3, 0.9, 0], rightHip: [-7.4, -18.9, 12.9], rightKnee: [47.4, 0, 0], rightAnkle: [-45.3, -6.1, -13.9] }, -0.047, 0)),
    kf("cl-22", 2.97, "오른발 뒤로 교차 — 내려가기", pose({ pelvis: [4, 0, 0], neck: [-4, 0, 0], leftShoulder: [-15.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-15.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-24.6, 4.7, 1.7], leftKnee: [39.9, 0, 0], leftAnkle: [-19.3, 0.9, 0], rightHip: [-7.4, -18.9, 12.9], rightKnee: [47.4, 0, 0], rightAnkle: [-45.3, -6.1, -13.9] }, -0.047, 0)),
    kf("cl-23", 3.11, "오른발 뒤로 교차 — 내려가기", pose({ pelvis: [4.67, 0, 0], neck: [-4, 0, 0], leftShoulder: [-16.6, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-16.6, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-43, 3.8, 3], leftKnee: [76, 0, 0], leftAnkle: [-37.5, 1.1, 0], rightHip: [-11.8, -20.2, 18.8], rightKnee: [64, 0, 0], rightAnkle: [-59.2, -7.4, -21.1] }, -0.168, 0.007)),
    kf("cl-24", 3.26, "오른발 뒤로 교차 — 내려가기", pose({ pelvis: [5.33, 0, 0], neck: [-4, 0, 0], leftShoulder: [-17.2, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-17.2, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-56.1, 3, 3.7], leftKnee: [101.3, 0, 0], leftAnkle: [-50.3, 1.2, -0.1], rightHip: [-12.3, -21.6, 27.4], rightKnee: [74.2, 0, 0], rightAnkle: [-70.7, -7.6, -29.8] }, -0.292, 0.013)),
    kf("cl-25", 3.41, "오른쪽 커시 런지 (두 무릎 90°)", pose({ pelvis: [6, 0, 0], neck: [-4, 0, 0], leftShoulder: [-17.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-17.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-66.7, 2.1, 4.1], leftKnee: [122.4, 0, 0], leftAnkle: [-61.4, 1.3, -0.2], rightHip: [-9.9, -22, 38.6], rightKnee: [79.2, 0, 0], rightAnkle: [-79.7, -6.8, -39.9] }, -0.413, 0.02)),
    kf("cl-26", 3.75, "최저 유지", pose({ pelvis: [6, 0, 0], neck: [-4, 0, 0], leftShoulder: [-17.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-17.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-66.7, 2.1, 4.1], leftKnee: [122.4, 0, 0], leftAnkle: [-61.4, 1.3, -0.2], rightHip: [-9.9, -22, 38.6], rightKnee: [79.2, 0, 0], rightAnkle: [-79.7, -6.8, -39.9] }, -0.413, 0.02)),
    kf("cl-27", 3.77, "밀고 올라오기", pose({ pelvis: [6, 0, 0], neck: [-4, 0, 0], leftShoulder: [-17.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-17.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-66.7, 2.1, 4.1], leftKnee: [122.4, 0, 0], leftAnkle: [-61.4, 1.3, -0.2], rightHip: [-9.9, -22, 38.6], rightKnee: [79.2, 0, 0], rightAnkle: [-79.7, -6.8, -39.9] }, -0.413, 0.02)),
    kf("cl-28", 3.91, "밀고 올라오기", pose({ pelvis: [5.33, 0, 0], neck: [-4, 0, 0], leftShoulder: [-17.2, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-17.2, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-56.1, 3, 3.7], leftKnee: [101.3, 0, 0], leftAnkle: [-50.3, 1.2, -0.1], rightHip: [-12.3, -21.6, 27.4], rightKnee: [74.2, 0, 0], rightAnkle: [-70.7, -7.6, -29.8] }, -0.292, 0.013)),
    kf("cl-29", 4.06, "밀고 올라오기", pose({ pelvis: [4.67, 0, 0], neck: [-4, 0, 0], leftShoulder: [-16.6, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-16.6, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-43, 3.8, 3], leftKnee: [76, 0, 0], leftAnkle: [-37.5, 1.1, 0], rightHip: [-11.8, -20.2, 18.8], rightKnee: [64, 0, 0], rightAnkle: [-59.2, -7.4, -21.1] }, -0.168, 0.007)),
    kf("cl-30", 4.2, "밀고 올라오기", pose({ pelvis: [4, 0, 0], neck: [-4, 0, 0], leftShoulder: [-15.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-15.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-24.6, 4.7, 1.7], leftKnee: [39.9, 0, 0], leftAnkle: [-19.3, 0.9, 0], rightHip: [-7.4, -18.9, 12.9], rightKnee: [47.4, 0, 0], rightAnkle: [-45.3, -6.1, -13.9] }, -0.047, 0)),
    kf("cl-31", 4.32, "두 발 서기", pose({ pelvis: [4, 0, 0], neck: [-4, 0, 0], leftShoulder: [-15.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-15.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-24.6, 4.7, 1.7], leftKnee: [39.9, 0, 0], leftAnkle: [-19.3, 0.9, 0], rightHip: [-7.4, -18.9, 12.9], rightKnee: [47.4, 0, 0], rightAnkle: [-45.3, -6.1, -13.9] }, -0.047, 0)),
    kf("cl-32", 4.45, "두 발 서기", pose({ pelvis: [2.67, 0, 0], neck: [-4, 0, 0], leftShoulder: [-14.6, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-14.6, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-19.3, 5, 1.5], leftKnee: [32.3, 0, 0], leftAnkle: [-15.7, 0.8, 0], rightHip: [-12.5, -17.8, 6.2], rightKnee: [44.9, 0, 0], rightAnkle: [-35.6, -2.5, -9] }, -0.03, 0)),
    kf("cl-33", 4.57, "두 발 서기", pose({ pelvis: [1.33, 0, 0], neck: [-4, 0, 0], leftShoulder: [-13.2, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-13.2, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-13.2, 5.4, 1.1], leftKnee: [23.2, 0, 0], leftAnkle: [-11.3, 0.5, 0], rightHip: [-13.5, -15.5, 1.3], rightKnee: [35.5, 0, 0], rightAnkle: [-23.6, 1.3, -4.4] }, -0.015, 0)),
    kf("cl-34", 4.7, "두 발 서기", pose({ neck: [-4, 0, 0], leftShoulder: [-11.9, -17.7, -15.9], leftElbow: [-103.4, 0, 0], rightShoulder: [-11.9, 17.7, 15.9], rightElbow: [-103.4, 0, 0], leftHip: [-2.7, 6, 0.3], leftKnee: [5.4, 0, 0], leftAnkle: [-2.6, 0, 0], rightHip: [-2.7, -8.4, -0.4], rightKnee: [5.4, 0, 0], rightAnkle: [-2.6, 0.4, 0] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  50) 백익스텐션 (좌우 회전하며 상체 들기) — rotational-back-extension
/*  엎드려 손 머리 뒤 — 상체 들며 왼쪽→오른쪽 번갈아 회전(발끝은 바닥 유지)하고 내리기 (매트 버전 · 백익스텐션 벤치 소품 대신)
/* ------------------------------------------------------------------ */
const ROTATIONAL_BACK_EXTENSION_PRESET: MotionClip = {
  version: 1,
  exerciseId: "rotational-back-extension",
  name: "백익스텐션 (좌우 회전하며 상체 들기)",
  duration: 4,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("rbe-0", 0, "엎드려 손 머리 뒤 (이마 아래)", pose({ pelvis: [90, 0, 0], neck: [-16, 0, 0], leftShoulder: [-85.3, 27, 81.8], leftElbow: [-246.7, 0, 0], rightShoulder: [-85.3, -27, -81.8], rightElbow: [-246.7, 0, 0], leftAnkle: [70, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("rotational-back-extension-m35", 0.35, "상체 들며 왼쪽으로 회전", pose({ pelvis: [90, 0, 0], spine: [-7.96, -5.5, 0.39], chest: [-6.48, -4.5, 0.26], neck: [-18.99, 3.5, -0.09], leftShoulder: [-163.46, -5.21, 105.66], leftElbow: [180, 0, 0], rightShoulder: [-163.81, -16.63, -116.3], rightElbow: [180, 0, 0], leftHip: [2, 0, 0], leftAnkle: [70, 0, 0], rightHip: [2, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("rbe-1", 0.7, "상체 들며 왼쪽으로 회전", pose({ pelvis: [90, 0, 0], spine: [-16, -11, 0], chest: [-13, -9, 0], neck: [-22, 7, 0], leftShoulder: [-247.2, -34.3, 76.6], leftElbow: [-113.3, 0, 0], rightShoulder: [-229.1, 16.9, -116.7], rightElbow: [-113.3, 0, 0], leftHip: [4, 0, 0], leftAnkle: [70, 0, 0], rightHip: [4, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("rotational-back-extension-m100", 1, "내리기", pose({ pelvis: [90, 0, 0], spine: [-7.96, -5.5, 0.39], chest: [-6.48, -4.5, 0.26], neck: [-18.99, 3.5, -0.09], leftShoulder: [-163.46, -5.21, 105.66], leftElbow: [-180, 0, 0], rightShoulder: [-163.81, -16.63, -116.3], rightElbow: [-180, 0, 0], leftHip: [2, 0, 0], leftAnkle: [70, 0, 0], rightHip: [2, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("rbe-2", 1.3, "내리기", pose({ pelvis: [90, 0, 0], neck: [-16, 0, 0], leftShoulder: [-85.3, 27, 81.8], leftElbow: [-246.7, 0, 0], rightShoulder: [-85.3, -27, -81.8], rightElbow: [-246.7, 0, 0], leftAnkle: [70, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("rotational-back-extension-m165", 1.65, "상체 들며 오른쪽으로 회전", pose({ pelvis: [90, 0, 0], spine: [-7.96, 5.5, -0.39], chest: [-6.48, 4.5, -0.26], neck: [-18.99, -3.5, 0.09], leftShoulder: [-163.81, 16.63, 116.3], leftElbow: [-180, 0, 0], rightShoulder: [-163.46, 5.21, -105.66], rightElbow: [-180, 0, 0], leftHip: [2, 0, 0], leftAnkle: [70, 0, 0], rightHip: [2, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("rbe-3", 2, "상체 들며 오른쪽으로 회전", pose({ pelvis: [90, 0, 0], spine: [-16, 11, 0], chest: [-13, 9, 0], neck: [-22, -7, 0], leftShoulder: [-229.1, -16.9, 116.7], leftElbow: [-113.3, 0, 0], rightShoulder: [-247.2, 34.3, -76.6], rightElbow: [-113.3, 0, 0], leftHip: [4, 0, 0], leftAnkle: [70, 0, 0], rightHip: [4, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("rotational-back-extension-m230", 2.3, "내리기", pose({ pelvis: [90, 0, 0], spine: [-7.96, 5.5, -0.39], chest: [-6.48, 4.5, -0.26], neck: [-18.99, -3.5, 0.09], leftShoulder: [-163.81, 16.63, 116.3], leftElbow: [-180, 0, 0], rightShoulder: [-163.46, 5.21, -105.66], rightElbow: [-180, 0, 0], leftHip: [2, 0, 0], leftAnkle: [70, 0, 0], rightHip: [2, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("rbe-4", 2.6, "내리기", pose({ pelvis: [90, 0, 0], neck: [-16, 0, 0], leftShoulder: [-85.3, 27, 81.8], leftElbow: [-246.7, 0, 0], rightShoulder: [-85.3, -27, -81.8], rightElbow: [-246.7, 0, 0], leftAnkle: [70, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("rotational-back-extension-m295", 2.95, "상체 들며 왼쪽으로 회전", pose({ pelvis: [90, 0, 0], spine: [-7.96, -5.5, 0.39], chest: [-6.48, -4.5, 0.26], neck: [-18.99, 3.5, -0.09], leftShoulder: [-163.46, -5.21, 105.66], leftElbow: [-180, 0, 0], rightShoulder: [-163.81, -16.63, -116.3], rightElbow: [-180, 0, 0], leftHip: [2, 0, 0], leftAnkle: [70, 0, 0], rightHip: [2, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("rbe-5", 3.3, "상체 들며 왼쪽으로 회전", pose({ pelvis: [90, 0, 0], spine: [-16, -11, 0], chest: [-13, -9, 0], neck: [-22, 7, 0], leftShoulder: [-247.2, -34.3, 76.6], leftElbow: [-113.3, 0, 0], rightShoulder: [-229.1, 16.9, -116.7], rightElbow: [-113.3, 0, 0], leftHip: [4, 0, 0], leftAnkle: [70, 0, 0], rightHip: [4, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("rotational-back-extension-m358", 3.58, "내리기", pose({ pelvis: [90, 0, 0], spine: [-7.96, -5.5, 0.39], chest: [-6.48, -4.5, 0.26], neck: [-18.99, 3.5, -0.09], leftShoulder: [-163.46, -5.21, 105.66], leftElbow: [180, 0, 0], rightShoulder: [-163.81, -16.63, -116.3], rightElbow: [180, 0, 0], leftHip: [2, 0, 0], leftAnkle: [70, 0, 0], rightHip: [2, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("rbe-6", 3.85, "내리기", pose({ pelvis: [90, 0, 0], neck: [-16, 0, 0], leftShoulder: [-85.3, 27, 81.8], leftElbow: [-246.7, 0, 0], rightShoulder: [-85.3, -27, -81.8], rightElbow: [-246.7, 0, 0], leftAnkle: [70, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  51) 뒤꿈치로 걷기 — heel-walk
/*  두 발 앞부분을 최대한 위로 들어 뒤꿈치로만 서서 좌우 번갈아 뒤꿈치부터 내디디기 (발가락이 바닥에 닿지 않게)
/* ------------------------------------------------------------------ */
const HEEL_WALK_PRESET: MotionClip = {
  version: 1,
  exerciseId: "heel-walk",
  name: "뒤꿈치로 걷기",
  duration: 4,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("hw-0", 0, "두 발 뒤꿈치로 서기 (발끝 최대 위로)", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [-28, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("heel-walk-m25", 0.25, "왼발 뒤꿈치 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-16, 0, 0], leftKnee: [21, 0, 0], leftAnkle: [-28, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("hw-1", 0.5, "왼발 뒤꿈치 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-32, 0, 0], leftKnee: [42, 0, 0], leftAnkle: [-28, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("heel-walk-m75", 0.75, "두 발 뒤꿈치", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-16, 0, 0], leftKnee: [21, 0, 0], leftAnkle: [-28, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("hw-2", 1, "두 발 뒤꿈치", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [-28, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("heel-walk-m125", 1.25, "오른발 뒤꿈치 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [-28, 0, 0], rightHip: [-16, 0, 0], rightKnee: [21, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("hw-3", 1.5, "오른발 뒤꿈치 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [-28, 0, 0], rightHip: [-32, 0, 0], rightKnee: [42, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("heel-walk-m175", 1.75, "두 발 뒤꿈치", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [-28, 0, 0], rightHip: [-16, 0, 0], rightKnee: [21, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("hw-4", 2, "두 발 뒤꿈치", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [-28, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("heel-walk-m225", 2.25, "왼발 뒤꿈치 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-16, 0, 0], leftKnee: [21, 0, 0], leftAnkle: [-28, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("hw-5", 2.5, "왼발 뒤꿈치 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-32, 0, 0], leftKnee: [42, 0, 0], leftAnkle: [-28, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("heel-walk-m275", 2.75, "두 발 뒤꿈치", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-16, 0, 0], leftKnee: [21, 0, 0], leftAnkle: [-28, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("hw-6", 3, "두 발 뒤꿈치", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [-28, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("heel-walk-m325", 3.25, "오른발 뒤꿈치 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [-28, 0, 0], rightHip: [-16, 0, 0], rightKnee: [21, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("hw-7", 3.5, "오른발 뒤꿈치 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [-28, 0, 0], rightHip: [-32, 0, 0], rightKnee: [42, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
    kf("heel-walk-m375", 3.75, "두 발 뒤꿈치로 서기 (발끝 최대 위로)", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [-28, 0, 0], rightHip: [-16, 0, 0], rightKnee: [21, 0, 0], rightAnkle: [-28, 0, 0] }, 0.026, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  52) 발끝으로 걷기 — toe-walk
/*  두 발 뒤꿈치를 최대한 높이 든 채 발볼·발가락으로 서서 좌우 번갈아 발끝으로 내디디기 (뒤꿈치가 내려앉지 않게)
/* ------------------------------------------------------------------ */
const TOE_WALK_PRESET: MotionClip = {
  version: 1,
  exerciseId: "toe-walk",
  name: "발끝으로 걷기",
  duration: 4,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("tw-0", 0, "두 발 발끝으로 서기 (뒤꿈치 최대 높이)", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [36, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("toe-walk-m25", 0.25, "왼발 발끝 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-13, 0, 0], leftKnee: [19, 0, 0], leftAnkle: [36, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("tw-1", 0.5, "왼발 발끝 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-26, 0, 0], leftKnee: [38, 0, 0], leftAnkle: [36, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("toe-walk-m75", 0.75, "두 발 발끝", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-13, 0, 0], leftKnee: [19, 0, 0], leftAnkle: [36, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("tw-2", 1, "두 발 발끝", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [36, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("toe-walk-m125", 1.25, "오른발 발끝 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [36, 0, 0], rightHip: [-13, 0, 0], rightKnee: [19, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("tw-3", 1.5, "오른발 발끝 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [36, 0, 0], rightHip: [-26, 0, 0], rightKnee: [38, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("toe-walk-m175", 1.75, "두 발 발끝", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [36, 0, 0], rightHip: [-13, 0, 0], rightKnee: [19, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("tw-4", 2, "두 발 발끝", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [36, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("toe-walk-m225", 2.25, "왼발 발끝 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-13, 0, 0], leftKnee: [19, 0, 0], leftAnkle: [36, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("tw-5", 2.5, "왼발 발끝 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-26, 0, 0], leftKnee: [38, 0, 0], leftAnkle: [36, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("toe-walk-m275", 2.75, "두 발 발끝", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftHip: [-13, 0, 0], leftKnee: [19, 0, 0], leftAnkle: [36, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("tw-6", 3, "두 발 발끝", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [36, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("toe-walk-m325", 3.25, "오른발 발끝 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [36, 0, 0], rightHip: [-13, 0, 0], rightKnee: [19, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("tw-7", 3.5, "오른발 발끝 내디디기", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [36, 0, 0], rightHip: [-26, 0, 0], rightKnee: [38, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
    kf("toe-walk-m375", 3.75, "두 발 발끝으로 서기 (뒤꿈치 최대 높이)", pose({ leftShoulder: [-2, 0, 9], leftElbow: [-6, 0, 0], rightShoulder: [-2, 0, -9], rightElbow: [-6, 0, 0], leftAnkle: [36, 0, 0], rightHip: [-13, 0, 0], rightKnee: [19, 0, 0], rightAnkle: [36, 0, 0] }, 0.092, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  53) 클램쉘 (옆으로 누워 조개 열기) — clamshell
/*  왼쪽 옆으로 누워 머리를 아래팔 위에, 무릎 90°·발 붙이고 위쪽 무릎만 조개처럼 열었다 닫기 (골반 뒤로 굴리지 않게)
/* ------------------------------------------------------------------ */
const CLAMSHELL_PRESET: MotionClip = {
  version: 1,
  exerciseId: "clamshell",
  name: "클램쉘 (옆으로 누워 조개 열기)",
  duration: 4.5,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("clam-0", 0, "옆으로 누워 무릎 90°·발 붙이기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-42, 0, 0], rightKnee: [92, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clamshell-m30", 0.3, "위쪽 무릎 조개처럼 열기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-40.97, -7.5, -4.25], rightKnee: [92.05, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clamshell-m60", 0.6, "위쪽 무릎 조개처럼 열기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-40.53, -21.55, -12.19], rightKnee: [92.15, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clam-1", 0.9, "위쪽 무릎 조개처럼 열기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-41.2, -29.1, -16.8], rightKnee: [92.2, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clam-2", 1.4, "열기 유지", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-41.2, -29.1, -16.8], rightKnee: [92.2, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clamshell-m173", 1.73, "천천히 무릎 내리기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-40.53, -21.55, -12.19], rightKnee: [92.15, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clamshell-m207", 2.07, "천천히 무릎 내리기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-40.97, -7.5, -4.25], rightKnee: [92.05, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clam-3", 2.4, "천천히 무릎 내리기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-42, 0, 0], rightKnee: [92, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clamshell-m263", 2.63, "위쪽 무릎 다시 열기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-40.97, -7.5, -4.25], rightKnee: [92.05, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clamshell-m287", 2.87, "위쪽 무릎 다시 열기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-40.53, -21.55, -12.19], rightKnee: [92.15, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clam-4", 3.1, "위쪽 무릎 다시 열기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-41.2, -29.1, -16.8], rightKnee: [92.2, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clam-5", 3.6, "열기 유지", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-41.2, -29.1, -16.8], rightKnee: [92.2, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clamshell-m387", 3.87, "무릎 내려 시작 자세", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-40.53, -21.55, -12.19], rightKnee: [92.15, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clamshell-m413", 4.13, "무릎 내려 시작 자세", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-40.97, -7.5, -4.25], rightKnee: [92.05, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
    kf("clam-6", 4.4, "무릎 내려 시작 자세", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-51.5, 12.5, 25.8], rightElbow: [-57.1, 0, 0], leftHip: [-42, 0, 0], leftKnee: [92, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-42, 0, 0], rightKnee: [92, 0, 0], rightAnkle: [-4, 0, 0] }, -0.69, -0.5)),
  ],
};

/* ------------------------------------------------------------------ */
/*  54) 덤벨 파머스 캐리 — dumbbell-farmer-carry
/*  양손에 덤벨 들고 팔을 몸 옆에 길게 늘어뜨린 채 어깨 내리고 곧은 자세로 제자리 작은 걸음 (어깨 으쓱·몸 기울임 없이)
/* ------------------------------------------------------------------ */
const DUMBBELL_FARMER_CARRY_PRESET: MotionClip = {
  version: 1,
  exerciseId: "dumbbell-farmer-carry",
  name: "덤벨 파머스 캐리",
  duration: 4,
  interpolation: "smooth",
  prop: "dumbbells",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("fc-0", 0, "덤벨 들고 서기 (팔 몸 옆에)", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("dumbbell-farmer-carry-m25", 0.25, "왼발 내딛기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-21.28, -2.91, -0.43], leftKnee: [26.5, 0, 0], leftAnkle: [2.75, -0.11, -0.2], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("fc-1", 0.5, "왼발 내딛기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-40, 0, 0], leftKnee: [48, 0, 0], leftAnkle: [8, 0, 0], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("dumbbell-farmer-carry-m75", 0.75, "두 발 서기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-21.28, -2.91, -0.43], leftKnee: [26.5, 0, 0], leftAnkle: [2.75, -0.11, -0.2], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("fc-2", 1, "두 발 서기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("dumbbell-farmer-carry-m125", 1.25, "오른발 내딛기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-21.28, 2.91, 0.43], rightKnee: [26.5, 0, 0], rightAnkle: [2.75, 0.11, 0.2] }, 0, 0)),
    kf("fc-3", 1.5, "오른발 내딛기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-40, 0, 0], rightKnee: [48, 0, 0], rightAnkle: [8, 0, 0] }, 0, 0)),
    kf("dumbbell-farmer-carry-m175", 1.75, "두 발 서기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-21.28, 2.91, 0.43], rightKnee: [26.5, 0, 0], rightAnkle: [2.75, 0.11, 0.2] }, 0, 0)),
    kf("fc-4", 2, "두 발 서기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("dumbbell-farmer-carry-m225", 2.25, "왼발 내딛기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-21.28, -2.91, -0.43], leftKnee: [26.5, 0, 0], leftAnkle: [2.75, -0.11, -0.2], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("fc-5", 2.5, "왼발 내딛기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-40, 0, 0], leftKnee: [48, 0, 0], leftAnkle: [8, 0, 0], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("dumbbell-farmer-carry-m275", 2.75, "두 발 서기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-21.28, -2.91, -0.43], leftKnee: [26.5, 0, 0], leftAnkle: [2.75, -0.11, -0.2], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("fc-6", 3, "두 발 서기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("dumbbell-farmer-carry-m325", 3.25, "오른발 내딛기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-21.28, 2.91, 0.43], rightKnee: [26.5, 0, 0], rightAnkle: [2.75, 0.11, 0.2] }, 0, 0)),
    kf("fc-7", 3.5, "오른발 내딛기", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-40, 0, 0], rightKnee: [48, 0, 0], rightAnkle: [8, 0, 0] }, 0, 0)),
    kf("dumbbell-farmer-carry-m375", 3.75, "덤벨 들고 서기 (팔 몸 옆에)", pose({ leftShoulder: [-2, 0, 13], leftElbow: [-5, 0, 0], rightShoulder: [-2, 0, -13], rightElbow: [-5, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-21.28, 2.91, 0.43], rightKnee: [26.5, 0, 0], rightAnkle: [2.75, 0.11, 0.2] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  55) 수트케이스 캐리 — suitcase-carry
/*  한 손에 무게(케틀벨 소품) 들고 팔을 몸 옆에 곧게 — 어깨 수평·몸을 무게 반대쪽으로 기울이지 않고 제자리 작은 걸음
/* ------------------------------------------------------------------ */
const SUITCASE_CARRY_PRESET: MotionClip = {
  version: 1,
  exerciseId: "suitcase-carry",
  name: "수트케이스 캐리",
  duration: 4,
  interpolation: "smooth",
  prop: "kettlebell",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("sc-0", 0, "한 손에 무게 들고 서기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("suitcase-carry-m25", 0.25, "왼발 내딛기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-21.28, -2.91, -0.43], leftKnee: [26.5, 0, 0], leftAnkle: [2.75, -0.11, -0.2], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("sc-1", 0.5, "왼발 내딛기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-40, 0, 0], leftKnee: [48, 0, 0], leftAnkle: [8, 0, 0], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("suitcase-carry-m75", 0.75, "두 발 서기 (어깨 수평)", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-21.28, -2.91, -0.43], leftKnee: [26.5, 0, 0], leftAnkle: [2.75, -0.11, -0.2], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("sc-2", 1, "두 발 서기 (어깨 수평)", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("suitcase-carry-m125", 1.25, "오른발 내딛기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-21.28, 2.91, 0.43], rightKnee: [26.5, 0, 0], rightAnkle: [2.75, 0.11, 0.2] }, 0, 0)),
    kf("sc-3", 1.5, "오른발 내딛기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-40, 0, 0], rightKnee: [48, 0, 0], rightAnkle: [8, 0, 0] }, 0, 0)),
    kf("suitcase-carry-m175", 1.75, "두 발 서기 (몸 기울지 않게)", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-21.28, 2.91, 0.43], rightKnee: [26.5, 0, 0], rightAnkle: [2.75, 0.11, 0.2] }, 0, 0)),
    kf("sc-4", 2, "두 발 서기 (몸 기울지 않게)", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("suitcase-carry-m225", 2.25, "왼발 내딛기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-21.28, -2.91, -0.43], leftKnee: [26.5, 0, 0], leftAnkle: [2.75, -0.11, -0.2], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("sc-5", 2.5, "왼발 내딛기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-40, 0, 0], leftKnee: [48, 0, 0], leftAnkle: [8, 0, 0], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("suitcase-carry-m275", 2.75, "두 발 서기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-21.28, -2.91, -0.43], leftKnee: [26.5, 0, 0], leftAnkle: [2.75, -0.11, -0.2], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("sc-6", 3, "두 발 서기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 5.8, -0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("suitcase-carry-m325", 3.25, "오른발 내딛기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-21.28, 2.91, 0.43], rightKnee: [26.5, 0, 0], rightAnkle: [2.75, 0.11, 0.2] }, 0, 0)),
    kf("sc-7", 3.5, "오른발 내딛기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-40, 0, 0], rightKnee: [48, 0, 0], rightAnkle: [8, 0, 0] }, 0, 0)),
    kf("suitcase-carry-m375", 3.75, "한 손에 무게 들고 서기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-5, 0, 0], rightShoulder: [-1, 0, -11], rightElbow: [-3, 0, 0], leftHip: [-2.5, -5.8, 0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-21.28, 2.91, 0.43], rightKnee: [26.5, 0, 0], rightAnkle: [2.75, 0.11, 0.2] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  56) 덤벨 옆구리 굽히기 — dumbbell-side-bend
/*  한 손에 무게(케틀벨 소품)·반대 손은 허리에 — 골반·다리 고정, 상체를 무게 쪽으로 옆으로 굽혀 무게가 무릎 옆까지 내려간 뒤 옆구리 힘으로 세우기
/* ------------------------------------------------------------------ */
const DUMBBELL_SIDE_BEND_PRESET: MotionClip = {
  version: 1,
  exerciseId: "dumbbell-side-bend",
  name: "덤벨 옆구리 굽히기",
  duration: 4.6,
  interpolation: "smooth",
  prop: "kettlebell",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("sb-0", 0, "서기 (한 손 무게·반대 손 허리)", pose({ leftShoulder: [34, 0.4, 0.6], leftElbow: [-86.6, 0, 0], rightShoulder: [8.9, -0.5, -3.2], rightElbow: [-20.7, 0, 0], leftHip: [-2.5, -4.8, 0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 4.8, -0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("dumbbell-side-bend-m40", 0.4, "무게 쪽으로 옆구리 굽히기", pose({ spine: [0, 0, 4.56], chest: [0, 0, 3.73], neck: [0, 0, -1.37], head: [0, 0, -1.12], leftShoulder: [29.75, -1.61, -2.73], leftElbow: [-76.96, 0, 0], rightShoulder: [4.75, -0.85, -7.32], rightElbow: [-15.59, 0, 0], leftHip: [-2.5, -4.8, 0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 4.8, -0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("dumbbell-side-bend-m80", 0.8, "무게 쪽으로 옆구리 굽히기", pose({ spine: [0, 0, 13.04], chest: [0, 0, 10.67], neck: [0, 0, -3.91], head: [0, 0, -3.2], leftShoulder: [21.56, -4.66, -9.29], leftElbow: [-59.04, 0, 0], rightShoulder: [-2.97, -0.7, -15], rightElbow: [-6.11, 0, 0], leftHip: [-2.5, -4.8, 0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 4.8, -0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("sb-1", 1.2, "무게 쪽으로 옆구리 굽히기", pose({ spine: [0, 0, 17.6], chest: [0, 0, 14.4], neck: [0, 0, -5.28], head: [0, 0, -4.32], leftShoulder: [17, -5.9, -13], leftElbow: [-49.4, 0, 0], rightShoulder: [-7.1, -0.2, -19.1], rightElbow: [-1, 0, 0], leftHip: [-2.5, -4.8, 0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 4.8, -0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("sb-2", 1.8, "최저 유지 (무게가 무릎 옆)", pose({ spine: [0, 0, 17.6], chest: [0, 0, 14.4], neck: [0, 0, -5.28], head: [0, 0, -4.32], leftShoulder: [17, -5.9, -13], leftElbow: [-49.4, 0, 0], rightShoulder: [-7.1, -0.2, -19.1], rightElbow: [-1, 0, 0], leftHip: [-2.5, -4.8, 0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 4.8, -0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("dumbbell-side-bend-m220", 2.2, "옆구리 힘으로 천천히 세우기", pose({ spine: [0, 0, 13.04], chest: [0, 0, 10.67], neck: [0, 0, -3.91], head: [0, 0, -3.2], leftShoulder: [21.56, -4.66, -9.29], leftElbow: [-59.04, 0, 0], rightShoulder: [-2.97, -0.7, -15], rightElbow: [-6.11, 0, 0], leftHip: [-2.5, -4.8, 0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 4.8, -0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("dumbbell-side-bend-m260", 2.6, "옆구리 힘으로 천천히 세우기", pose({ spine: [0, 0, 4.56], chest: [0, 0, 3.73], neck: [0, 0, -1.37], head: [0, 0, -1.12], leftShoulder: [29.75, -1.61, -2.73], leftElbow: [-76.96, 0, 0], rightShoulder: [4.75, -0.85, -7.32], rightElbow: [-15.59, 0, 0], leftHip: [-2.5, -4.8, 0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 4.8, -0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("sb-3", 3, "옆구리 힘으로 천천히 세우기", pose({ leftShoulder: [34, 0.4, 0.6], leftElbow: [-86.6, 0, 0], rightShoulder: [8.9, -0.5, -3.2], rightElbow: [-20.7, 0, 0], leftHip: [-2.5, -4.8, 0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 4.8, -0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
    kf("sb-4", 3.9, "서기", pose({ leftShoulder: [34, 0.4, 0.6], leftElbow: [-86.6, 0, 0], rightShoulder: [8.9, -0.5, -3.2], rightElbow: [-20.7, 0, 0], leftHip: [-2.5, -4.8, 0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, -0.4], rightHip: [-2.5, 4.8, -0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0.4] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  57) 사이드 플랭크 힙 딥 — side-plank-hip-dip
/*  왼쪽 사이드 플랭크(왼 팔꿈치 어깨 아래·오른손 허리에) — 어깨·팔꿈치 고정하고 골반만 바닥 직전까지 내렸다 다시 일직선으로
/* ------------------------------------------------------------------ */
const SIDE_PLANK_HIP_DIP_PRESET: MotionClip = {
  version: 1,
  exerciseId: "side-plank-hip-dip",
  name: "사이드 플랭크 힙 딥",
  duration: 5,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("spd-0", 0, "사이드 플랭크 (머리–발끝 일직선)", pose({ pelvis: [74.4, -90, 0], leftShoulder: [-90, 15.6, 90], leftElbow: [-87, 0, 0], rightShoulder: [15.1, 1, 2.7], rightElbow: [-36.2, 0, 0], rightHip: [0, 0, 5] }, -0.526, -0.5)),
    kf("side-plank-hip-dip-m33", 0.33, "어깨 고정·골반만 아래로 내리기", pose({ pelvis: [77.41, -90, 0], leftShoulder: [-90.5, -8.56, 89.53], leftElbow: [-66.62, 0, 0], rightShoulder: [13.78, 0.95, 2.88], rightElbow: [-33.37, 0, 0], rightHip: [0, 0, 5] }, -0.569, -0.5)),
    kf("side-plank-hip-dip-m67", 0.67, "어깨 고정·골반만 아래로 내리기", pose({ pelvis: [82.99, -90, 0], leftShoulder: [-92.77, -53.39, 87.32], leftElbow: [-28.78, 0, 0], rightShoulder: [11.32, 0.86, 3.22], rightElbow: [-28.13, 0, 0], rightHip: [0, 0, 5] }, -0.647, -0.5)),
    kf("spd-1", 1, "어깨 고정·골반만 아래로 내리기", pose({ pelvis: [86, -90, 0], leftShoulder: [-100.1, -77.4, 80], leftElbow: [-8.4, 0, 0], rightShoulder: [10, 0.8, 3.4], rightElbow: [-25.3, 0, 0], rightHip: [0, 0, 5] }, -0.69, -0.5)),
    kf("spd-2", 1.4, "골반 바닥 직전 최저", pose({ pelvis: [86, -90, 0], leftShoulder: [-100.1, -77.4, 80], leftElbow: [-8.4, 0, 0], rightShoulder: [10, 0.8, 3.4], rightElbow: [-25.3, 0, 0], rightHip: [0, 0, 5] }, -0.69, -0.5)),
    kf("side-plank-hip-dip-m173", 1.73, "다시 골반 올려 일직선", pose({ pelvis: [82.99, -90, 0], leftShoulder: [-92.77, -53.39, 87.32], leftElbow: [-28.78, 0, 0], rightShoulder: [11.32, 0.86, 3.22], rightElbow: [-28.13, 0, 0], rightHip: [0, 0, 5] }, -0.647, -0.5)),
    kf("side-plank-hip-dip-m207", 2.07, "다시 골반 올려 일직선", pose({ pelvis: [77.41, -90, 0], leftShoulder: [-90.5, -8.56, 89.53], leftElbow: [-66.62, 0, 0], rightShoulder: [13.78, 0.95, 2.88], rightElbow: [-33.37, 0, 0], rightHip: [0, 0, 5] }, -0.569, -0.5)),
    kf("spd-3", 2.4, "다시 골반 올려 일직선", pose({ pelvis: [74.4, -90, 0], leftShoulder: [-90, 15.6, 90], leftElbow: [-87, 0, 0], rightShoulder: [15.1, 1, 2.7], rightElbow: [-36.2, 0, 0], rightHip: [0, 0, 5] }, -0.526, -0.5)),
    kf("side-plank-hip-dip-m270", 2.7, "골반만 아래로 내리기", pose({ pelvis: [77.41, -90, 0], leftShoulder: [-90.5, -8.56, 89.53], leftElbow: [-66.62, 0, 0], rightShoulder: [13.78, 0.95, 2.88], rightElbow: [-33.37, 0, 0], rightHip: [0, 0, 5] }, -0.569, -0.5)),
    kf("side-plank-hip-dip-m300", 3, "골반만 아래로 내리기", pose({ pelvis: [82.99, -90, 0], leftShoulder: [-92.77, -53.39, 87.32], leftElbow: [-28.78, 0, 0], rightShoulder: [11.32, 0.86, 3.22], rightElbow: [-28.13, 0, 0], rightHip: [0, 0, 5] }, -0.647, -0.5)),
    kf("spd-4", 3.3, "골반만 아래로 내리기", pose({ pelvis: [86, -90, 0], leftShoulder: [-100.1, -77.4, 80], leftElbow: [-8.4, 0, 0], rightShoulder: [10, 0.8, 3.4], rightElbow: [-25.3, 0, 0], rightHip: [0, 0, 5] }, -0.69, -0.5)),
    kf("spd-5", 3.7, "최저 유지", pose({ pelvis: [86, -90, 0], leftShoulder: [-100.1, -77.4, 80], leftElbow: [-8.4, 0, 0], rightShoulder: [10, 0.8, 3.4], rightElbow: [-25.3, 0, 0], rightHip: [0, 0, 5] }, -0.69, -0.5)),
    kf("side-plank-hip-dip-m403", 4.03, "다시 골반 올려 일직선", pose({ pelvis: [82.99, -90, 0], leftShoulder: [-92.77, -53.39, 87.32], leftElbow: [-28.78, 0, 0], rightShoulder: [11.32, 0.86, 3.22], rightElbow: [-28.13, 0, 0], rightHip: [0, 0, 5] }, -0.647, -0.5)),
    kf("side-plank-hip-dip-m437", 4.37, "다시 골반 올려 일직선", pose({ pelvis: [77.41, -90, 0], leftShoulder: [-90.5, -8.56, 89.53], leftElbow: [-66.62, 0, 0], rightShoulder: [13.78, 0.95, 2.88], rightElbow: [-33.37, 0, 0], rightHip: [0, 0, 5] }, -0.569, -0.5)),
    kf("spd-6", 4.7, "다시 골반 올려 일직선", pose({ pelvis: [74.4, -90, 0], leftShoulder: [-90, 15.6, 90], leftElbow: [-87, 0, 0], rightShoulder: [15.1, 1, 2.7], rightElbow: [-36.2, 0, 0], rightHip: [0, 0, 5] }, -0.526, -0.5)),
  ],
};

/* ------------------------------------------------------------------ */
/*  58) 슈퍼맨 (엎드려 팔다리 들기) — superman
/*  엎드려 팔 머리 위로 뻗고 팔·가슴·다리 동시에 들어 올려 1~2초 유지(시선 아래) → 천천히 내리기
/* ------------------------------------------------------------------ */
const SUPERMAN_PRESET: MotionClip = {
  version: 1,
  exerciseId: "superman",
  name: "슈퍼맨 (엎드려 팔다리 들기)",
  duration: 5,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("sm-0", 0, "엎드려 팔 머리 위로 뻗기", pose({ pelvis: [90, 0, 0], neck: [-14, 0, 0], leftShoulder: [-172, 0, 8], rightShoulder: [-172, 0, -8], leftAnkle: [70, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("superman-m37", 0.37, "팔·가슴·다리 동시에 들어 올리기", pose({ pelvis: [90, 0, 0], spine: [-3.89, 0, 0], chest: [-3.37, 0, 0], neck: [-16.07, 0, 0], leftShoulder: [-172, 0, 8], rightShoulder: [-172, 0, -8], leftHip: [4.15, 0, 0], leftAnkle: [67.41, 0, 0], rightHip: [4.15, 0, 0], rightAnkle: [67.41, 0, 0] }, -0.82, 0)),
    kf("superman-m73", 0.73, "팔·가슴·다리 동시에 들어 올리기", pose({ pelvis: [90, 0, 0], spine: [-11.11, 0, 0], chest: [-9.63, 0, 0], neck: [-19.93, 0, 0], leftShoulder: [-172, 0, 8], rightShoulder: [-172, 0, -8], leftHip: [11.85, 0, 0], leftAnkle: [62.59, 0, 0], rightHip: [11.85, 0, 0], rightAnkle: [62.59, 0, 0] }, -0.82, 0)),
    kf("sm-1", 1.1, "팔·가슴·다리 동시에 들어 올리기", pose({ pelvis: [90, 0, 0], spine: [-15, 0, 0], chest: [-13, 0, 0], neck: [-22, 0, 0], leftShoulder: [-172, 0, 8], rightShoulder: [-172, 0, -8], leftHip: [16, 0, 0], leftAnkle: [60, 0, 0], rightHip: [16, 0, 0], rightAnkle: [60, 0, 0] }, -0.82, 0)),
    kf("superman-m160", 1.6, "1~2초 유지 (시선 아래)", pose({ pelvis: [90, 0, 0], spine: [-14.84, 0, 0], chest: [-12.87, 0, 0], neck: [-21.92, 0, 0], leftShoulder: [-172, 0, 8], rightShoulder: [-172, 0, -8], leftHip: [15.83, 0, 0], leftAnkle: [60.1, 0, 0], rightHip: [15.83, 0, 0], rightAnkle: [60.1, 0, 0] }, -0.82, 0)),
    kf("superman-m210", 2.1, "1~2초 유지 (시선 아래)", pose({ pelvis: [90, 0, 0], spine: [-14.56, 0, 0], chest: [-12.61, 0, 0], neck: [-21.76, 0, 0], leftShoulder: [-172, 0, 8], rightShoulder: [-172, 0, -8], leftHip: [15.53, 0, 0], leftAnkle: [60.3, 0, 0], rightHip: [15.53, 0, 0], rightAnkle: [60.3, 0, 0] }, -0.82, 0)),
    kf("sm-2", 2.6, "1~2초 유지 (시선 아래)", pose({ pelvis: [90, 0, 0], spine: [-14.4, 0, 0], chest: [-12.48, 0, 0], neck: [-21.68, 0, 0], leftShoulder: [-172, 0, 8], rightShoulder: [-172, 0, -8], leftHip: [15.36, 0, 0], leftAnkle: [60.4, 0, 0], rightHip: [15.36, 0, 0], rightAnkle: [60.4, 0, 0] }, -0.82, 0)),
    kf("superman-m303", 3.03, "천천히 내려놓기", pose({ pelvis: [90, 0, 0], spine: [-10.67, 0, 0], chest: [-9.24, 0, 0], neck: [-19.69, 0, 0], leftShoulder: [-172, 0, 8], rightShoulder: [-172, 0, -8], leftHip: [11.38, 0, 0], leftAnkle: [62.89, 0, 0], rightHip: [11.38, 0, 0], rightAnkle: [62.89, 0, 0] }, -0.82, 0)),
    kf("superman-m347", 3.47, "천천히 내려놓기", pose({ pelvis: [90, 0, 0], spine: [-3.73, 0, 0], chest: [-3.24, 0, 0], neck: [-15.99, 0, 0], leftShoulder: [-172, 0, 8], rightShoulder: [-172, 0, -8], leftHip: [3.98, 0, 0], leftAnkle: [67.51, 0, 0], rightHip: [3.98, 0, 0], rightAnkle: [67.51, 0, 0] }, -0.82, 0)),
    kf("sm-3", 3.9, "천천히 내려놓기", pose({ pelvis: [90, 0, 0], neck: [-14, 0, 0], leftShoulder: [-172, 0, 8], rightShoulder: [-172, 0, -8], leftAnkle: [70, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
    kf("sm-4", 4.6, "바닥에 이완", pose({ pelvis: [90, 0, 0], neck: [-14, 0, 0], leftShoulder: [-172, 0, 8], rightShoulder: [-172, 0, -8], leftAnkle: [70, 0, 0], rightAnkle: [70, 0, 0] }, -0.82, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  59) 플랭크 업다운 — plank-up-down
/*  높은 플랭크 → 한쪽 팔꿈치씩 바닥에 내려 전완 플랭크 → 한쪽 손바닥씩 밀어 높은 플랭크 (손 순서 번갈아, 골반 흔들림 없이)
/* ------------------------------------------------------------------ */
const PLANK_UP_DOWN_PRESET: MotionClip = {
  version: 1,
  exerciseId: "plank-up-down",
  name: "플랭크 업다운",
  duration: 6.2,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("pud-0", 0, "높은 플랭크 (팔 곧게)", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("plank-up-down-m40", 0.4, "오른 팔꿈치 바닥으로", pose({ pelvis: [72.38, 0, 0], leftShoulder: [-60.41, 2.57, 4.05], leftElbow: [-40.1, 0, 0], rightShoulder: [-74.05, 0, 0], rightElbow: [-26.45, 0, 0], leftAnkle: [17.63, 0, 0], rightAnkle: [17.63, 0, 0] }, -0.495, 0)),
    kf("pud-1", 0.8, "오른 팔꿈치 바닥으로", pose({ pelvis: [76.06, 0, 0], leftShoulder: [-52.3, 5.7, 7.7], leftElbow: [-80.2, 0, 0], rightShoulder: [-79.4, 0, 0], rightElbow: [-52.9, 0, 0], leftAnkle: [13.95, 0, 0], rightAnkle: [13.95, 0, 0] }, -0.549, 0)),
    kf("plank-up-down-m105", 1.05, "전완 플랭크", pose({ pelvis: [79.74, 0, 0], leftShoulder: [-67.77, 2.32, 4.24], leftElbow: [-85.1, 0, 0], rightShoulder: [-81.4, 0, 0], rightElbow: [-71.45, 0, 0], leftAnkle: [10.27, 0, 0], rightAnkle: [10.27, 0, 0] }, -0.604, 0)),
    kf("pud-2", 1.3, "전완 플랭크", pose({ pelvis: [83.42, 0, 0], leftShoulder: [-83.4, 0, 0], leftElbow: [-90, 0, 0], rightShoulder: [-83.4, 0, 0], rightElbow: [-90, 0, 0], leftAnkle: [6.58, 0, 0], rightAnkle: [6.58, 0, 0] }, -0.659, 0)),
    kf("pud-3", 1.7, "전완 유지", pose({ pelvis: [83.42, 0, 0], leftShoulder: [-83.4, 0, 0], leftElbow: [-90, 0, 0], rightShoulder: [-83.4, 0, 0], rightElbow: [-90, 0, 0], leftAnkle: [6.58, 0, 0], rightAnkle: [6.58, 0, 0] }, -0.659, 0)),
    kf("plank-up-down-m195", 1.95, "왼 손바닥부터 밀어 올리기", pose({ pelvis: [79.74, 0, 0], leftShoulder: [-81.4, 0, 0], leftElbow: [-71.45, 0, 0], rightShoulder: [-67.77, -2.32, -4.24], rightElbow: [-85.1, 0, 0], leftAnkle: [10.27, 0, 0], rightAnkle: [10.27, 0, 0] }, -0.604, 0)),
    kf("pud-4", 2.2, "왼 손바닥부터 밀어 올리기", pose({ pelvis: [76.06, 0, 0], leftShoulder: [-79.4, 0, 0], leftElbow: [-52.9, 0, 0], rightShoulder: [-52.3, -5.7, -7.7], rightElbow: [-80.2, 0, 0], leftAnkle: [13.95, 0, 0], rightAnkle: [13.95, 0, 0] }, -0.549, 0)),
    kf("plank-up-down-m250", 2.5, "높은 플랭크", pose({ pelvis: [72.38, 0, 0], leftShoulder: [-74.05, 0, 0], leftElbow: [-26.45, 0, 0], rightShoulder: [-60.41, -2.57, -4.05], rightElbow: [-40.1, 0, 0], leftAnkle: [17.63, 0, 0], rightAnkle: [17.63, 0, 0] }, -0.495, 0)),
    kf("pud-5", 2.8, "높은 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
    kf("plank-up-down-m330", 3.3, "왼 팔꿈치 바닥으로", pose({ pelvis: [72.38, 0, 0], leftShoulder: [-74.05, 0, 0], leftElbow: [-26.45, 0, 0], rightShoulder: [-60.41, -2.57, -4.05], rightElbow: [-40.1, 0, 0], leftAnkle: [17.63, 0, 0], rightAnkle: [17.63, 0, 0] }, -0.495, 0)),
    kf("pud-6", 3.8, "왼 팔꿈치 바닥으로", pose({ pelvis: [76.06, 0, 0], leftShoulder: [-79.4, 0, 0], leftElbow: [-52.9, 0, 0], rightShoulder: [-52.3, -5.7, -7.7], rightElbow: [-80.2, 0, 0], leftAnkle: [13.95, 0, 0], rightAnkle: [13.95, 0, 0] }, -0.549, 0)),
    kf("plank-up-down-m405", 4.05, "전완 플랭크", pose({ pelvis: [79.74, 0, 0], leftShoulder: [-81.4, 0, 0], leftElbow: [-71.45, 0, 0], rightShoulder: [-67.77, -2.32, -4.24], rightElbow: [-85.1, 0, 0], leftAnkle: [10.27, 0, 0], rightAnkle: [10.27, 0, 0] }, -0.604, 0)),
    kf("pud-7", 4.3, "전완 플랭크", pose({ pelvis: [83.42, 0, 0], leftShoulder: [-83.4, 0, 0], leftElbow: [-90, 0, 0], rightShoulder: [-83.4, 0, 0], rightElbow: [-90, 0, 0], leftAnkle: [6.58, 0, 0], rightAnkle: [6.58, 0, 0] }, -0.659, 0)),
    kf("pud-8", 4.7, "전완 유지", pose({ pelvis: [83.42, 0, 0], leftShoulder: [-83.4, 0, 0], leftElbow: [-90, 0, 0], rightShoulder: [-83.4, 0, 0], rightElbow: [-90, 0, 0], leftAnkle: [6.58, 0, 0], rightAnkle: [6.58, 0, 0] }, -0.659, 0)),
    kf("plank-up-down-m495", 4.95, "오른 손바닥부터 밀어 올리기", pose({ pelvis: [79.74, 0, 0], leftShoulder: [-67.77, 2.32, 4.24], leftElbow: [-85.1, 0, 0], rightShoulder: [-81.4, 0, 0], rightElbow: [-71.45, 0, 0], leftAnkle: [10.27, 0, 0], rightAnkle: [10.27, 0, 0] }, -0.604, 0)),
    kf("pud-9", 5.2, "오른 손바닥부터 밀어 올리기", pose({ pelvis: [76.06, 0, 0], leftShoulder: [-52.3, 5.7, 7.7], leftElbow: [-80.2, 0, 0], rightShoulder: [-79.4, 0, 0], rightElbow: [-52.9, 0, 0], leftAnkle: [13.95, 0, 0], rightAnkle: [13.95, 0, 0] }, -0.549, 0)),
    kf("plank-up-down-m550", 5.5, "높은 플랭크", pose({ pelvis: [72.38, 0, 0], leftShoulder: [-60.41, 2.57, 4.05], leftElbow: [-40.1, 0, 0], rightShoulder: [-74.05, 0, 0], rightElbow: [-26.45, 0, 0], leftAnkle: [17.63, 0, 0], rightAnkle: [17.63, 0, 0] }, -0.495, 0)),
    kf("pud-10", 5.8, "높은 플랭크", pose({ pelvis: [68.69, 0, 0], leftShoulder: [-68.69, 0, 0], rightShoulder: [-68.69, 0, 0], leftAnkle: [21.31, 0, 0], rightAnkle: [21.31, 0, 0] }, -0.44, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  60) 리버스 크런치 — reverse-crunch
/*  누워 팔 몸 옆·무릎 90° 들어 올리기 → 무릎을 가슴 쪽으로 당기며 골반을 말아 올려 정점 유지 → 무릎 천천히 내리기(발 닿기 전에 다시)
/* ------------------------------------------------------------------ */
const REVERSE_CRUNCH_PRESET: MotionClip = {
  version: 1,
  exerciseId: "reverse-crunch",
  name: "리버스 크런치",
  duration: 4.2,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("rc-0", 0, "누워 팔 몸 옆·무릎 90° 들어 올리기", pose({ pelvis: [-90, 0, 0], spine: [4, 0, 0], chest: [4, 0, 0], neck: [8, 0, 0], leftShoulder: [0, 0, 16], leftElbow: [-4, 0, 0], rightShoulder: [0, 0, -16], rightElbow: [-4, 0, 0], leftHip: [-90, 0, 0], leftKnee: [92, 0, 0], rightHip: [-90, 0, 0], rightKnee: [92, 0, 0] }, -0.825, 0)),
    kf("reverse-crunch-m38", 0.38, "무릎 당기며 골반 말아 올리기", pose({ pelvis: [-85.85, 0, 0], spine: [4, 0, 0], chest: [4, 0, 0], neck: [8, 0, 0], leftShoulder: [0, 0, 16], leftElbow: [-4, 0, 0], rightShoulder: [0, 0, -16], rightElbow: [-4, 0, 0], leftHip: [-99.85, 0, 0], leftKnee: [95.11, 0, 0], leftAnkle: [2.07, 0, 0], rightHip: [-99.85, 0, 0], rightKnee: [95.11, 0, 0], rightAnkle: [2.07, 0, 0] }, -0.813, 0)),
    kf("reverse-crunch-m77", 0.77, "무릎 당기며 골반 말아 올리기", pose({ pelvis: [-78.15, 0, 0], spine: [4, 0, 0], chest: [4, 0, 0], neck: [8, 0, 0], leftShoulder: [0, 0, 16], leftElbow: [-4, 0, 0], rightShoulder: [0, 0, -16], rightElbow: [-4, 0, 0], leftHip: [-118.15, 0, 0], leftKnee: [100.89, 0, 0], leftAnkle: [5.93, 0, 0], rightHip: [-118.15, 0, 0], rightKnee: [100.89, 0, 0], rightAnkle: [5.93, 0, 0] }, -0.792, 0)),
    kf("rc-1", 1.15, "무릎 당기며 골반 말아 올리기", pose({ pelvis: [-74, 0, 0], spine: [4, 0, 0], chest: [4, 0, 0], neck: [8, 0, 0], leftShoulder: [0, 0, 16], leftElbow: [-4, 0, 0], rightShoulder: [0, 0, -16], rightElbow: [-4, 0, 0], leftHip: [-128, 0, 0], leftKnee: [104, 0, 0], leftAnkle: [8, 0, 0], rightHip: [-128, 0, 0], rightKnee: [104, 0, 0], rightAnkle: [8, 0, 0] }, -0.78, 0)),
    kf("rc-2", 1.6, "정점 유지", pose({ pelvis: [-74, 0, 0], spine: [4, 0, 0], chest: [4, 0, 0], neck: [8, 0, 0], leftShoulder: [0, 0, 16], leftElbow: [-4, 0, 0], rightShoulder: [0, 0, -16], rightElbow: [-4, 0, 0], leftHip: [-128, 0, 0], leftKnee: [104, 0, 0], leftAnkle: [8, 0, 0], rightHip: [-128, 0, 0], rightKnee: [104, 0, 0], rightAnkle: [8, 0, 0] }, -0.78, 0)),
    kf("reverse-crunch-m202", 2.02, "무릎 천천히 내리기 (발 바닥 직전)", pose({ pelvis: [-78.15, 0, 0], spine: [4, 0, 0], chest: [4, 0, 0], neck: [8, 0, 0], leftShoulder: [0, 0, 16], leftElbow: [-4, 0, 0], rightShoulder: [0, 0, -16], rightElbow: [-4, 0, 0], leftHip: [-112.96, 0, 0], leftKnee: [98.3, 0, 0], leftAnkle: [5.93, 0, 0], rightHip: [-112.96, 0, 0], rightKnee: [98.3, 0, 0], rightAnkle: [5.93, 0, 0] }, -0.792, 0)),
    kf("reverse-crunch-m243", 2.43, "무릎 천천히 내리기 (발 바닥 직전)", pose({ pelvis: [-85.85, 0, 0], spine: [4, 0, 0], chest: [4, 0, 0], neck: [8, 0, 0], leftShoulder: [0, 0, 16], leftElbow: [-4, 0, 0], rightShoulder: [0, 0, -16], rightElbow: [-4, 0, 0], leftHip: [-85.04, 0, 0], leftKnee: [87.7, 0, 0], leftAnkle: [2.07, 0, 0], rightHip: [-85.04, 0, 0], rightKnee: [87.7, 0, 0], rightAnkle: [2.07, 0, 0] }, -0.813, 0)),
    kf("rc-3", 2.85, "무릎 천천히 내리기 (발 바닥 직전)", pose({ pelvis: [-90, 0, 0], spine: [4, 0, 0], chest: [4, 0, 0], neck: [8, 0, 0], leftShoulder: [0, 0, 16], leftElbow: [-4, 0, 0], rightShoulder: [0, 0, -16], rightElbow: [-4, 0, 0], leftHip: [-70, 0, 0], leftKnee: [82, 0, 0], rightHip: [-70, 0, 0], rightKnee: [82, 0, 0] }, -0.825, 0)),
    kf("reverse-crunch-m313", 3.13, "무릎 90°로 다시", pose({ pelvis: [-90, 0, 0], spine: [4, 0, 0], chest: [4, 0, 0], neck: [8, 0, 0], leftShoulder: [0, 0, 16], leftElbow: [-4, 0, 0], rightShoulder: [0, 0, -16], rightElbow: [-4, 0, 0], leftHip: [-75.19, 0, 0], leftKnee: [84.59, 0, 0], rightHip: [-75.19, 0, 0], rightKnee: [84.59, 0, 0] }, -0.825, 0)),
    kf("reverse-crunch-m342", 3.42, "무릎 90°로 다시", pose({ pelvis: [-90, 0, 0], spine: [4, 0, 0], chest: [4, 0, 0], neck: [8, 0, 0], leftShoulder: [0, 0, 16], leftElbow: [-4, 0, 0], rightShoulder: [0, 0, -16], rightElbow: [-4, 0, 0], leftHip: [-84.81, 0, 0], leftKnee: [89.41, 0, 0], rightHip: [-84.81, 0, 0], rightKnee: [89.41, 0, 0] }, -0.825, 0)),
    kf("rc-4", 3.7, "무릎 90°로 다시", pose({ pelvis: [-90, 0, 0], spine: [4, 0, 0], chest: [4, 0, 0], neck: [8, 0, 0], leftShoulder: [0, 0, 16], leftElbow: [-4, 0, 0], rightShoulder: [0, 0, -16], rightElbow: [-4, 0, 0], leftHip: [-90, 0, 0], leftKnee: [92, 0, 0], rightHip: [-90, 0, 0], rightKnee: [92, 0, 0] }, -0.825, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  61) 바이시클 크런치 — bicycle-crunch
/*  누워 손 머리 뒤·다리 들어 무릎 90° — 한쪽 무릎을 가슴으로 당기며 반대쪽 팔꿈치를 그 무릎 쪽으로 비틀기, 좌우 번갈아 (상체 위쪽만 띄움)
/* ------------------------------------------------------------------ */
const BICYCLE_CRUNCH_PRESET: MotionClip = {
  version: 1,
  exerciseId: "bicycle-crunch",
  name: "바이시클 크런치",
  duration: 4,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("bc-0", 0, "왼 무릎 당기며 오른 팔꿈치 비틀기", pose({ pelvis: [-90, 0, 0], spine: [12, 0, 10], chest: [16, 0, 12], neck: [10, 0, 0], leftShoulder: [-126.6, -4.4, 117.1], leftElbow: [-110.6, 0, 0], rightShoulder: [-136.6, 35.4, 103.8], rightElbow: [-100.6, 0, 0], leftHip: [-124, 0, 0], leftKnee: [112, 0, 0], leftAnkle: [4, 0, 0], rightHip: [-22, 0, 0], rightKnee: [8, 0, 0], rightAnkle: [-10, 0, 0] }, -0.825, 0)),
    kf("bicycle-crunch-m33", 0.33, "오른 무릎 당기며 왼 팔꿈치 비틀기", pose({ pelvis: [-90, 0, 0], spine: [12, 0, 4.81], chest: [16, 0, 5.78], neck: [10, 0, 0], leftShoulder: [-136.73, -8.22, 151.83], leftElbow: [-108.01, 0, 0], rightShoulder: [-143.38, 26.34, 143.14], rightElbow: [-103.19, 0, 0], leftHip: [-97.56, 0, 0], leftKnee: [85.04, 0, 0], leftAnkle: [0.37, 0, 0], rightHip: [-48.44, 0, 0], rightKnee: [34.96, 0, 0], rightAnkle: [-6.37, 0, 0] }, -0.825, 0)),
    kf("bicycle-crunch-m67", 0.67, "오른 무릎 당기며 왼 팔꿈치 비틀기", pose({ pelvis: [-90, 0, 0], spine: [12, 0, -4.81], chest: [16, 0, -5.78], neck: [10, 0, 0], leftShoulder: [-143.38, -26.34, -143.14], leftElbow: [-103.19, 0, 0], rightShoulder: [-136.73, 8.22, -151.83], rightElbow: [-108.01, 0, 0], leftHip: [-48.44, 0, 0], leftKnee: [34.96, 0, 0], leftAnkle: [-6.37, 0, 0], rightHip: [-97.56, 0, 0], rightKnee: [85.04, 0, 0], rightAnkle: [0.37, 0, 0] }, -0.825, 0)),
    kf("bc-1", 1, "오른 무릎 당기며 왼 팔꿈치 비틀기", pose({ pelvis: [-90, 0, 0], spine: [12, 0, -10], chest: [16, 0, -12], neck: [10, 0, 0], leftShoulder: [-136.6, -35.4, -103.8], leftElbow: [-100.6, 0, 0], rightShoulder: [-126.6, 4.4, -117.1], rightElbow: [-110.6, 0, 0], leftHip: [-22, 0, 0], leftKnee: [8, 0, 0], leftAnkle: [-10, 0, 0], rightHip: [-124, 0, 0], rightKnee: [112, 0, 0], rightAnkle: [4, 0, 0] }, -0.825, 0)),
    kf("bicycle-crunch-m133", 1.33, "왼 무릎·오른 팔꿈치", pose({ pelvis: [-90, 0, 0], spine: [12, 0, -4.81], chest: [16, 0, -5.78], neck: [10, 0, 0], leftShoulder: [-143.38, -26.34, -143.14], leftElbow: [-103.19, 0, 0], rightShoulder: [-136.73, 8.22, -151.83], rightElbow: [-108.01, 0, 0], leftHip: [-48.44, 0, 0], leftKnee: [34.96, 0, 0], leftAnkle: [-6.37, 0, 0], rightHip: [-97.56, 0, 0], rightKnee: [85.04, 0, 0], rightAnkle: [0.37, 0, 0] }, -0.825, 0)),
    kf("bicycle-crunch-m167", 1.67, "왼 무릎·오른 팔꿈치", pose({ pelvis: [-90, 0, 0], spine: [12, 0, 4.81], chest: [16, 0, 5.78], neck: [10, 0, 0], leftShoulder: [-136.73, -8.22, 151.83], leftElbow: [-108.01, 0, 0], rightShoulder: [-143.38, 26.34, 143.14], rightElbow: [-103.19, 0, 0], leftHip: [-97.56, 0, 0], leftKnee: [85.04, 0, 0], leftAnkle: [0.37, 0, 0], rightHip: [-48.44, 0, 0], rightKnee: [34.96, 0, 0], rightAnkle: [-6.37, 0, 0] }, -0.825, 0)),
    kf("bc-2", 2, "왼 무릎·오른 팔꿈치", pose({ pelvis: [-90, 0, 0], spine: [12, 0, 10], chest: [16, 0, 12], neck: [10, 0, 0], leftShoulder: [-126.6, -4.4, 117.1], leftElbow: [-110.6, 0, 0], rightShoulder: [-136.6, 35.4, 103.8], rightElbow: [-100.6, 0, 0], leftHip: [-124, 0, 0], leftKnee: [112, 0, 0], leftAnkle: [4, 0, 0], rightHip: [-22, 0, 0], rightKnee: [8, 0, 0], rightAnkle: [-10, 0, 0] }, -0.825, 0)),
    kf("bicycle-crunch-m233", 2.33, "오른 무릎·왼 팔꿈치", pose({ pelvis: [-90, 0, 0], spine: [12, 0, 4.81], chest: [16, 0, 5.78], neck: [10, 0, 0], leftShoulder: [-136.73, -8.22, 151.83], leftElbow: [-108.01, 0, 0], rightShoulder: [-143.38, 26.34, 143.14], rightElbow: [-103.19, 0, 0], leftHip: [-97.56, 0, 0], leftKnee: [85.04, 0, 0], leftAnkle: [0.37, 0, 0], rightHip: [-48.44, 0, 0], rightKnee: [34.96, 0, 0], rightAnkle: [-6.37, 0, 0] }, -0.825, 0)),
    kf("bicycle-crunch-m267", 2.67, "오른 무릎·왼 팔꿈치", pose({ pelvis: [-90, 0, 0], spine: [12, 0, -4.81], chest: [16, 0, -5.78], neck: [10, 0, 0], leftShoulder: [-143.38, -26.34, -143.14], leftElbow: [-103.19, 0, 0], rightShoulder: [-136.73, 8.22, -151.83], rightElbow: [-108.01, 0, 0], leftHip: [-48.44, 0, 0], leftKnee: [34.96, 0, 0], leftAnkle: [-6.37, 0, 0], rightHip: [-97.56, 0, 0], rightKnee: [85.04, 0, 0], rightAnkle: [0.37, 0, 0] }, -0.825, 0)),
    kf("bc-3", 3, "오른 무릎·왼 팔꿈치", pose({ pelvis: [-90, 0, 0], spine: [12, 0, -10], chest: [16, 0, -12], neck: [10, 0, 0], leftShoulder: [-136.6, -35.4, -103.8], leftElbow: [-100.6, 0, 0], rightShoulder: [-126.6, 4.4, -117.1], rightElbow: [-110.6, 0, 0], leftHip: [-22, 0, 0], leftKnee: [8, 0, 0], leftAnkle: [-10, 0, 0], rightHip: [-124, 0, 0], rightKnee: [112, 0, 0], rightAnkle: [4, 0, 0] }, -0.825, 0)),
    kf("bicycle-crunch-m333", 3.33, "왼 무릎 당기며 오른 팔꿈치 비틀기", pose({ pelvis: [-90, 0, 0], spine: [12, 0, -4.81], chest: [16, 0, -5.78], neck: [10, 0, 0], leftShoulder: [-143.38, -26.34, -143.14], leftElbow: [-103.19, 0, 0], rightShoulder: [-136.73, 8.22, -151.83], rightElbow: [-108.01, 0, 0], leftHip: [-48.44, 0, 0], leftKnee: [34.96, 0, 0], leftAnkle: [-6.37, 0, 0], rightHip: [-97.56, 0, 0], rightKnee: [85.04, 0, 0], rightAnkle: [0.37, 0, 0] }, -0.825, 0)),
    kf("bicycle-crunch-m367", 3.67, "왼 무릎 당기며 오른 팔꿈치 비틀기", pose({ pelvis: [-90, 0, 0], spine: [12, 0, 4.81], chest: [16, 0, 5.78], neck: [10, 0, 0], leftShoulder: [-136.73, -8.22, 151.83], leftElbow: [-108.01, 0, 0], rightShoulder: [-143.38, 26.34, 143.14], rightElbow: [-103.19, 0, 0], leftHip: [-97.56, 0, 0], leftKnee: [85.04, 0, 0], leftAnkle: [0.37, 0, 0], rightHip: [-48.44, 0, 0], rightKnee: [34.96, 0, 0], rightAnkle: [-6.37, 0, 0] }, -0.825, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  62) 옆으로 누워 다리 들기 — side-lying-leg-lift
/*  왼쪽 옆으로 누워 다리 포개고 머리를 아래팔 위에 — 골반 안 돌리고 위쪽 다리만 곧게 45° 들어 1초 정지 → 천천히 내리기
/* ------------------------------------------------------------------ */
const SIDE_LYING_LEG_LIFT_PRESET: MotionClip = {
  version: 1,
  exerciseId: "side-lying-leg-lift",
  name: "옆으로 누워 다리 들기",
  duration: 4.6,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("slll-0", 0, "옆으로 누워 다리 포개기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0] }, -0.69, -0.5)),
    kf("side-lying-leg-lift-m33", 0.33, "위쪽 다리 곧게 45° 들기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -11.15] }, -0.69, -0.5)),
    kf("side-lying-leg-lift-m67", 0.67, "위쪽 다리 곧게 45° 들기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -31.85] }, -0.69, -0.5)),
    kf("slll-1", 1, "위쪽 다리 곧게 45° 들기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -43] }, -0.69, -0.5)),
    kf("side-lying-leg-lift-m133", 1.33, "1초 정지", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -43.26] }, -0.69, -0.5)),
    kf("side-lying-leg-lift-m167", 1.67, "1초 정지", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -43.74] }, -0.69, -0.5)),
    kf("slll-2", 2, "1초 정지", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -44] }, -0.69, -0.5)),
    kf("side-lying-leg-lift-m240", 2.4, "천천히 내리기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -32.59] }, -0.69, -0.5)),
    kf("side-lying-leg-lift-m280", 2.8, "천천히 내리기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -11.41] }, -0.69, -0.5)),
    kf("slll-3", 3.2, "천천히 내리기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0] }, -0.69, -0.5)),
    kf("side-lying-leg-lift-m337", 3.37, "위쪽 다리 다시 들기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -11.15] }, -0.69, -0.5)),
    kf("side-lying-leg-lift-m353", 3.53, "위쪽 다리 다시 들기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -31.85] }, -0.69, -0.5)),
    kf("slll-4", 3.7, "위쪽 다리 다시 들기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -43] }, -0.69, -0.5)),
    kf("side-lying-leg-lift-m387", 3.87, "정지", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -43.26] }, -0.69, -0.5)),
    kf("side-lying-leg-lift-m403", 4.03, "정지", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -43.74] }, -0.69, -0.5)),
    kf("slll-5", 4.2, "정지", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -44] }, -0.69, -0.5)),
    kf("side-lying-leg-lift-m433", 4.33, "옆으로 누워 다리 포개기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -32.59] }, -0.69, -0.5)),
    kf("side-lying-leg-lift-m447", 4.47, "옆으로 누워 다리 포개기", pose({ pelvis: [90, -70, 0], neck: [0, 0, -14], head: [0, 0, -14], leftShoulder: [-133.2, 8.7, -7.2], leftElbow: [-103.7, 0, 0], rightShoulder: [-47, 10.5, 25.6], rightElbow: [-49.4, 0, 0], rightHip: [0, 0, -11.41] }, -0.69, -0.5)),
  ],
};

/* ------------------------------------------------------------------ */
/*  63) 힙 써클 (앉아서 두 다리로 원 그리기) — hip-circle
/*  매트에 앉아 손을 엉덩이 뒤에 짚고 상체 기대 — 두 다리를 모아 60°로 들어 위→앞→아래 큰 원 그리기 × 2회
/* ------------------------------------------------------------------ */
const HIP_CIRCLE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "hip-circle",
  name: "힙 써클 (앉아서 두 다리로 원 그리기)",
  duration: 4.4,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("hc-0", 0, "앉아 두 다리 60°로 들기 (손 뒤로)", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-112, 0, -5], leftAnkle: [20, 0, 0], rightHip: [-112, 0, 5], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hip-circle-m28", 0.28, "다리 앞으로 내리며 원", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-97, 0, -5], leftKnee: [8, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-97, 0, 5], rightKnee: [8, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hc-1", 0.55, "다리 앞으로 내리며 원", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-82, 0, -5], leftKnee: [16, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-82, 0, 5], rightKnee: [16, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hip-circle-m83", 0.83, "바닥 가까이 아래로", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-70, 0, -5], leftKnee: [10, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-70, 0, 5], rightKnee: [10, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hc-2", 1.1, "바닥 가까이 아래로", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-58, 0, -5], leftKnee: [4, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-58, 0, 5], rightKnee: [4, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hip-circle-m138", 1.38, "다시 위로 (원 완성)", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-69, 0, -5], leftKnee: [14, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-69, 0, 5], rightKnee: [14, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hc-3", 1.65, "다시 위로 (원 완성)", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-80, 0, -5], leftKnee: [24, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-80, 0, 5], rightKnee: [24, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hip-circle-m193", 1.93, "위 (60°)", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-96, 0, -5], leftKnee: [12, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-96, 0, 5], rightKnee: [12, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hc-4", 2.2, "위 (60°)", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-112, 0, -5], leftAnkle: [20, 0, 0], rightHip: [-112, 0, 5], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hip-circle-m248", 2.48, "다리 앞으로 내리며 원", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-97, 0, -5], leftKnee: [8, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-97, 0, 5], rightKnee: [8, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hc-5", 2.75, "다리 앞으로 내리며 원", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-82, 0, -5], leftKnee: [16, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-82, 0, 5], rightKnee: [16, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hip-circle-m303", 3.02, "바닥 가까이 아래로", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-70, 0, -5], leftKnee: [10, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-70, 0, 5], rightKnee: [10, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hc-6", 3.3, "바닥 가까이 아래로", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-58, 0, -5], leftKnee: [4, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-58, 0, 5], rightKnee: [4, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hip-circle-m358", 3.58, "다시 위로 (원 완성)", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-69, 0, -5], leftKnee: [14, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-69, 0, 5], rightKnee: [14, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hc-7", 3.85, "다시 위로 (원 완성)", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-80, 0, -5], leftKnee: [24, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-80, 0, 5], rightKnee: [24, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
    kf("hip-circle-m413", 4.13, "앉아 두 다리 60°로 들기 (손 뒤로)", pose({ pelvis: [-40, 0, 0], neck: [20, 0, 0], leftShoulder: [108.2, 2.5, 4.1], leftElbow: [-59.2, 0, 0], rightShoulder: [108.2, -2.5, -4.1], rightElbow: [-59.2, 0, 0], leftHip: [-96, 0, -5], leftKnee: [12, 0, 0], leftAnkle: [20, 0, 0], rightHip: [-96, 0, 5], rightKnee: [12, 0, 0], rightAnkle: [20, 0, 0] }, -0.83, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  64) 제자리 무릎 들기 — high-knees
/*  두 발 서서 한쪽 무릎을 골반(허리)보다 높이 90°로 들어 정지 유지(지지 다리 무릎 폄·상체 세로) → 내리고 반대쪽 반복
/* ------------------------------------------------------------------ */
const HIGH_KNEES_PRESET: MotionClip = {
  version: 1,
  exerciseId: "high-knees",
  name: "제자리 무릎 들기",
  duration: 5.6,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("hk-0", 0, "두 발 서기 (상체 세로)", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("high-knees-m23", 0.23, "왼 무릎 골반 위로 — 90° 들어 정지", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-29.38, -3.65, -1.04], leftKnee: [31.19, 0, 0], leftAnkle: [-0.81, -0.15, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("high-knees-m47", 0.47, "왼 무릎 골반 위로 — 90° 들어 정지", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-79.19, -1.08, -0.93], leftKnee: [79.81, 0, 0], leftAnkle: [2.31, -0.05, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("hk-1", 0.7, "왼 무릎 골반 위로 — 90° 들어 정지", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-106, 0, 0], leftKnee: [106, 0, 0], leftAnkle: [4, 0, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("high-knees-m120", 1.2, "왼 무릎 정지 유지", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-105.61, 0, 0], leftKnee: [106.39, 0, 0], leftAnkle: [4, 0, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("high-knees-m170", 1.7, "왼 무릎 정지 유지", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-104.89, 0, 0], leftKnee: [107.11, 0, 0], leftAnkle: [4, 0, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("hk-2", 2.2, "왼 무릎 정지 유지", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-104.5, 0, 0], leftKnee: [107.5, 0, 0], leftAnkle: [4, 0, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("high-knees-m237", 2.37, "두 발 서기", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-78.08, -1.08, -0.91], leftKnee: [80.93, 0, 0], leftAnkle: [2.31, -0.05, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("high-knees-m253", 2.53, "두 발 서기", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-28.99, -3.65, -1.02], leftKnee: [31.57, 0, 0], leftAnkle: [-0.81, -0.15, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("hk-3", 2.7, "두 발 서기", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("high-knees-m293", 2.93, "오른 무릎 골반 위로 — 90° 들어 정지", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-29.38, 3.65, 1.04], rightKnee: [31.19, 0, 0], rightAnkle: [-0.81, 0.15, 0] }, 0, 0)),
    kf("high-knees-m317", 3.17, "오른 무릎 골반 위로 — 90° 들어 정지", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-79.19, 1.08, 0.93], rightKnee: [79.81, 0, 0], rightAnkle: [2.31, 0.05, 0] }, 0, 0)),
    kf("hk-4", 3.4, "오른 무릎 골반 위로 — 90° 들어 정지", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-106, 0, 0], rightKnee: [106, 0, 0], rightAnkle: [4, 0, 0] }, 0, 0)),
    kf("high-knees-m390", 3.9, "오른 무릎 정지 유지", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-105.61, 0, 0], rightKnee: [106.39, 0, 0], rightAnkle: [4, 0, 0] }, 0, 0)),
    kf("high-knees-m440", 4.4, "오른 무릎 정지 유지", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-104.89, 0, 0], rightKnee: [107.11, 0, 0], rightAnkle: [4, 0, 0] }, 0, 0)),
    kf("hk-5", 4.9, "오른 무릎 정지 유지", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-104.5, 0, 0], rightKnee: [107.5, 0, 0], rightAnkle: [4, 0, 0] }, 0, 0)),
    kf("high-knees-m507", 5.07, "두 발 서기", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-78.08, 1.08, 0.91], rightKnee: [80.93, 0, 0], rightAnkle: [2.31, 0.05, 0] }, 0, 0)),
    kf("high-knees-m523", 5.23, "두 발 서기", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-28.99, 3.65, 1.02], rightKnee: [31.57, 0, 0], rightAnkle: [-0.81, 0.15, 0] }, 0, 0)),
    kf("hk-6", 5.4, "두 발 서기", pose({ leftShoulder: [-6, 0, 10], leftElbow: [-10, 0, 0], rightShoulder: [-6, 0, -10], rightElbow: [-10, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  65) 고양이-소 스트레칭 (등 굽히고 펴기) — cat-cow
/*  네발기기(손 어깨 아래·무릎 골반 아래) — 고양이(등 천장으로 둥글게·턱 당김) ↔ 소(가슴·머리 들고 등 오목하게), 손·무릎 고정
/* ------------------------------------------------------------------ */
const CAT_COW_PRESET: MotionClip = {
  version: 1,
  exerciseId: "cat-cow",
  name: "고양이-소 스트레칭 (등 굽히고 펴기)",
  duration: 4.5,
  interpolation: "smooth",
  prop: "mat",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("cc-0", 0, "네발기기 (손 어깨 아래·무릎 골반 아래)", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-45.7, 0, 0], leftElbow: [-8.9, 0, 0], leftWrist: [4.6, 0, 0], rightShoulder: [-45.7, 0, 0], rightElbow: [-8.9, 0, 0], rightWrist: [4.6, 0, 0], leftHip: [-80, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [85, 0, 0], rightHip: [-80, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [85, 0, 0] }, -0.466, 0)),
    kf("cat-cow-m30", 0.3, "고양이 — 등 천장으로 둥글게·턱 당기기", pose({ pelvis: [82.07, 0, 0], spine: [-5.41, 0, 0], chest: [-5.93, 0, 0], neck: [-20.81, 0, 0], head: [-1.11, 0, 0], leftShoulder: [-51.79, 0, 0], leftElbow: [-39.34, 0, 0], leftWrist: [20.39, 0, 0], rightShoulder: [-51.79, 0, 0], rightElbow: [-39.34, 0, 0], rightWrist: [20.39, 0, 0], leftHip: [-82.07, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [82.93, 0, 0], rightHip: [-82.07, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [82.93, 0, 0] }, -0.466, 0)),
    kf("cat-cow-m60", 0.6, "고양이 — 등 천장으로 둥글게·턱 당기기", pose({ pelvis: [85.93, 0, 0], spine: [12.41, 0, 0], chest: [10.93, 0, 0], neck: [14.81, 0, 0], head: [6.11, 0, 0], leftShoulder: [-63.11, 0, 0], leftElbow: [-95.86, 0, 0], leftWrist: [49.71, 0, 0], rightShoulder: [-63.11, 0, 0], rightElbow: [-95.86, 0, 0], rightWrist: [49.71, 0, 0], leftHip: [-85.93, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [79.07, 0, 0], rightHip: [-85.93, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [79.07, 0, 0] }, -0.466, 0)),
    kf("cc-1", 0.9, "고양이 — 등 천장으로 둥글게·턱 당기기", pose({ pelvis: [88, 0, 0], spine: [22, 0, 0], chest: [20, 0, 0], neck: [34, 0, 0], head: [10, 0, 0], leftShoulder: [-69.2, 0, 0], leftElbow: [-126.3, 0, 0], leftWrist: [65.5, 0, 0], rightShoulder: [-69.2, 0, 0], rightElbow: [-126.3, 0, 0], rightWrist: [65.5, 0, 0], leftHip: [-88, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [77, 0, 0], rightHip: [-88, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [77, 0, 0] }, -0.466, 0)),
    kf("cc-2", 1.7, "고양이 유지", pose({ pelvis: [88, 0, 0], spine: [22, 0, 0], chest: [20, 0, 0], neck: [34, 0, 0], head: [10, 0, 0], leftShoulder: [-69.2, 0, 0], leftElbow: [-126.3, 0, 0], leftWrist: [65.5, 0, 0], rightShoulder: [-69.2, 0, 0], rightElbow: [-126.3, 0, 0], rightWrist: [65.5, 0, 0], leftHip: [-88, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [77, 0, 0], rightHip: [-88, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [77, 0, 0] }, -0.466, 0)),
    kf("cat-cow-m203", 2.03, "소 — 가슴·머리 들고 등 오목하게", pose({ pelvis: [87.22, 0, 0], spine: [10.59, 0, 0], chest: [9.89, 0, 0], neck: [15.85, 0, 0], head: [4.81, 0, 0], leftShoulder: [-62.49, 0, 0], leftElbow: [-94.46, 0, 0], leftWrist: [49.24, 0, 0], rightShoulder: [-62.49, 0, 0], rightElbow: [-94.46, 0, 0], rightWrist: [49.24, 0, 0], leftHip: [-87.22, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [77.78, 0, 0], rightHip: [-87.22, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [77.78, 0, 0] }, -0.466, 0)),
    kf("cat-cow-m237", 2.37, "소 — 가슴·머리 들고 등 오목하게", pose({ pelvis: [85.78, 0, 0], spine: [-10.59, 0, 0], chest: [-8.89, 0, 0], neck: [-17.85, 0, 0], head: [-4.81, 0, 0], leftShoulder: [-50.01, 0, 0], leftElbow: [-35.34, 0, 0], leftWrist: [19.06, 0, 0], rightShoulder: [-50.01, 0, 0], rightElbow: [-35.34, 0, 0], rightWrist: [19.06, 0, 0], leftHip: [-85.78, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [79.22, 0, 0], rightHip: [-85.78, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [79.22, 0, 0] }, -0.466, 0)),
    kf("cc-3", 2.7, "소 — 가슴·머리 들고 등 오목하게", pose({ pelvis: [85, 0, 0], spine: [-22, 0, 0], chest: [-19, 0, 0], neck: [-36, 0, 0], head: [-10, 0, 0], leftShoulder: [-43.3, 0, 0], leftElbow: [-3.5, 0, 0], leftWrist: [2.8, 0, 0], rightShoulder: [-43.3, 0, 0], rightElbow: [-3.5, 0, 0], rightWrist: [2.8, 0, 0], leftHip: [-85, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [80, 0, 0], rightHip: [-85, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [80, 0, 0] }, -0.466, 0)),
    kf("cc-4", 3.5, "소 유지", pose({ pelvis: [85, 0, 0], spine: [-22, 0, 0], chest: [-19, 0, 0], neck: [-36, 0, 0], head: [-10, 0, 0], leftShoulder: [-43.3, 0, 0], leftElbow: [-3.5, 0, 0], leftWrist: [2.8, 0, 0], rightShoulder: [-43.3, 0, 0], rightElbow: [-3.5, 0, 0], rightWrist: [2.8, 0, 0], leftHip: [-85, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [80, 0, 0], rightHip: [-85, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [80, 0, 0] }, -0.466, 0)),
    kf("cat-cow-m377", 3.77, "네발기기", pose({ pelvis: [83.7, 0, 0], spine: [-20.19, 0, 0], chest: [-17.96, 0, 0], neck: [-37.04, 0, 0], head: [-8.7, 0, 0], leftShoulder: [-43.92, 0, 0], leftElbow: [-4.9, 0, 0], leftWrist: [3.27, 0, 0], rightShoulder: [-43.92, 0, 0], rightElbow: [-4.9, 0, 0], rightWrist: [3.27, 0, 0], leftHip: [-83.7, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [81.3, 0, 0], rightHip: [-83.7, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [81.3, 0, 0] }, -0.466, 0)),
    kf("cat-cow-m403", 4.03, "네발기기", pose({ pelvis: [81.3, 0, 0], spine: [-16.81, 0, 0], chest: [-16.04, 0, 0], neck: [-38.96, 0, 0], head: [-6.3, 0, 0], leftShoulder: [-45.08, 0, 0], leftElbow: [-7.5, 0, 0], leftWrist: [4.13, 0, 0], rightShoulder: [-45.08, 0, 0], rightElbow: [-7.5, 0, 0], rightWrist: [4.13, 0, 0], leftHip: [-81.3, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [83.7, 0, 0], rightHip: [-81.3, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [83.7, 0, 0] }, -0.466, 0)),
    kf("cc-5", 4.3, "네발기기", pose({ pelvis: [80, 0, 0], spine: [-15, 0, 0], chest: [-15, 0, 0], neck: [-40, 0, 0], head: [-5, 0, 0], leftShoulder: [-45.7, 0, 0], leftElbow: [-8.9, 0, 0], leftWrist: [4.6, 0, 0], rightShoulder: [-45.7, 0, 0], rightElbow: [-8.9, 0, 0], rightWrist: [4.6, 0, 0], leftHip: [-80, 0, 0], leftKnee: [90, 0, 0], leftAnkle: [85, 0, 0], rightHip: [-80, 0, 0], rightKnee: [90, 0, 0], rightAnkle: [85, 0, 0] }, -0.466, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  66) 뒤꿈치로 엉덩이 차기 — butt-kick
/*  두 발 서서 허벅지는 몸 옆에 수직, 한쪽 무릎만 굽혀 뒤꿈치를 엉덩이로 차 올리기 → 내리고 반대쪽 번갈아 (상체 앞으로 숙이지 않게)
/* ------------------------------------------------------------------ */
const BUTT_KICK_PRESET: MotionClip = {
  version: 1,
  exerciseId: "butt-kick",
  name: "뒤꿈치로 엉덩이 차기",
  duration: 4,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("bk-0", 0, "두 발 서기 (허벅지 수직)", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("butt-kick-f8", 0.08, "접지 보정", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-1.59, -4.13, -0.14], leftKnee: [22.15, 0, 0], leftAnkle: [-14.33, -0.17, -0.01], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("butt-kick-m23", 0.23, "왼 뒤꿈치 엉덩이로", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [0.75, -2.4, -0.03], leftKnee: [66.5, 0, 0], leftAnkle: [-16.25, -0.1, -0.01], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("bk-1", 0.45, "왼 뒤꿈치 엉덩이로", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [4, 0, 0], leftKnee: [128, 0, 0], leftAnkle: [-30, 0, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("butt-kick-m68", 0.68, "두 발 서기", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [0.75, -2.4, -0.03], leftKnee: [66.5, 0, 0], leftAnkle: [-16.25, -0.1, -0.01], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("butt-kick-f83", 0.83, "접지 보정", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-1.72, -4.23, -0.15], leftKnee: [19.72, 0, 0], leftAnkle: [-13.79, -0.18, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("bk-2", 0.9, "두 발 서기", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("butt-kick-f97", 0.97, "접지 보정", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-1.78, 4.27, 0.15], rightKnee: [18.62, 0, 0], rightAnkle: [-13.55, 0.18, 0] }, 0, 0)),
    kf("butt-kick-m113", 1.13, "오른 뒤꿈치 엉덩이로", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [0.75, 2.4, 0.03], rightKnee: [66.5, 0, 0], rightAnkle: [-16.25, 0.1, 0.01] }, 0, 0)),
    kf("bk-3", 1.35, "오른 뒤꿈치 엉덩이로", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [4, 0, 0], rightKnee: [128, 0, 0], rightAnkle: [-30, 0, 0] }, 0, 0)),
    kf("butt-kick-m158", 1.58, "두 발 서기", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [0.75, 2.4, 0.03], rightKnee: [66.5, 0, 0], rightAnkle: [-16.25, 0.1, 0.01] }, 0, 0)),
    kf("butt-kick-f172", 1.72, "접지 보정", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-1.52, 4.08, 0.13], rightKnee: [23.48, 0, 0], rightAnkle: [-14.63, 0.17, 0.01] }, 0, 0)),
    kf("bk-4", 1.8, "두 발 서기", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("butt-kick-f186", 1.86, "접지 보정", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-1.91, -4.36, -0.16], leftKnee: [16.23, 0, 0], leftAnkle: [-13.01, -0.18, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("butt-kick-m203", 2.02, "왼 뒤꿈치 엉덩이로", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [0.75, -2.4, -0.03], leftKnee: [66.5, 0, 0], leftAnkle: [-16.25, -0.1, -0.01], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("bk-5", 2.25, "왼 뒤꿈치 엉덩이로", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [4, 0, 0], leftKnee: [128, 0, 0], leftAnkle: [-30, 0, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("butt-kick-m248", 2.48, "두 발 서기", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [0.75, -2.4, -0.03], leftKnee: [66.5, 0, 0], leftAnkle: [-16.25, -0.1, -0.01], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("butt-kick-f264", 2.64, "접지 보정", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-1.91, -4.36, -0.16], leftKnee: [16.23, 0, 0], leftAnkle: [-13.01, -0.18, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("bk-6", 2.7, "두 발 서기", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("butt-kick-f278", 2.78, "접지 보정", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-1.52, 4.08, 0.13], rightKnee: [23.48, 0, 0], rightAnkle: [-14.63, 0.17, 0.01] }, 0, 0)),
    kf("butt-kick-m293", 2.92, "오른 뒤꿈치 엉덩이로", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [0.75, 2.4, 0.03], rightKnee: [66.5, 0, 0], rightAnkle: [-16.25, 0.1, 0.01] }, 0, 0)),
    kf("bk-7", 3.15, "오른 뒤꿈치 엉덩이로", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [4, 0, 0], rightKnee: [128, 0, 0], rightAnkle: [-30, 0, 0] }, 0, 0)),
    kf("butt-kick-m338", 3.38, "두 발 서기", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [0.75, 2.4, 0.03], rightKnee: [66.5, 0, 0], rightAnkle: [-16.25, 0.1, 0.01] }, 0, 0)),
    kf("butt-kick-f353", 3.53, "접지 보정", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-1.72, 4.23, 0.15], rightKnee: [19.72, 0, 0], rightAnkle: [-13.79, 0.18, 0] }, 0, 0)),
    kf("bk-8", 3.6, "두 발 서기", pose({ leftShoulder: [-4, 0, 10], leftElbow: [-14, 0, 0], rightShoulder: [-4, 0, -10], rightElbow: [-14, 0, 0], leftHip: [-2.5, -4.8, -0.2], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-2.5, 4.8, 0.2], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  67) 팔 돌리기 — arm-circle
/*  어깨너비로 서서 두 팔을 앞으로 나란히 어깨 높이 — 팔을 편 채 앞→위→뒤→아래로 크게 원 그리기, 같은 방향 후 반대로도
/* ------------------------------------------------------------------ */
const ARM_CIRCLE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "arm-circle",
  name: "팔 돌리기",
  duration: 5,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("ac-0", 0, "팔 앞으로 나란히 (어깨 높이)", pose({ leftShoulder: [-66.9, 6, 15.3], leftElbow: [-49.6, 0, 0], rightShoulder: [-66.9, -6, -15.3], rightElbow: [-49.6, 0, 0], leftHip: [0.2, -4, 3.2], leftAnkle: [-0.2, 0, -3.2], rightHip: [0.2, 4, -3.2], rightAnkle: [-0.2, 0, 3.2] }, -0.001, 0)),
    kf("ac-1", 0.63, "앞-위-뒤로 크게 원", pose({ leftShoulder: [-156.9, 6, 15.3], leftElbow: [-49.6, 0, 0], rightShoulder: [-156.9, -6, -15.3], rightElbow: [-49.6, 0, 0], leftHip: [0.2, -4, 3.2], leftAnkle: [-0.2, 0, -3.2], rightHip: [0.2, 4, -3.2], rightAnkle: [-0.2, 0, 3.2] }, -0.001, 0)),
    kf("ac-2", 1.25, "앞-위-뒤로 크게 원", pose({ leftShoulder: [87.6, -0.5, 16.4], leftElbow: [5, 0, 0], rightShoulder: [87.6, 0.5, -16.4], rightElbow: [5, 0, 0], leftHip: [0.2, -4, 3.2], leftAnkle: [-0.2, 0, -3.2], rightHip: [0.2, 4, -3.2], rightAnkle: [-0.2, 0, 3.2] }, -0.001, 0)),
    kf("ac-3", 1.88, "앞-위-뒤로 크게 원", pose({ leftShoulder: [-2.4, -0.5, 16.4], leftElbow: [5, 0, 0], rightShoulder: [-2.4, 0.5, -16.4], rightElbow: [5, 0, 0], leftHip: [0.2, -4, 3.2], leftAnkle: [-0.2, 0, -3.2], rightHip: [0.2, 4, -3.2], rightAnkle: [-0.2, 0, 3.2] }, -0.001, 0)),
    kf("ac-4", 2.5, "앞-위-뒤로 크게 원", pose({ leftShoulder: [-66.9, 6, 15.3], leftElbow: [-49.6, 0, 0], rightShoulder: [-66.9, -6, -15.3], rightElbow: [-49.6, 0, 0], leftHip: [0.2, -4, 3.2], leftAnkle: [-0.2, 0, -3.2], rightHip: [0.2, 4, -3.2], rightAnkle: [-0.2, 0, 3.2] }, -0.001, 0)),
    kf("ac-5", 3.13, "반대로 원 (뒤-위-앞)", pose({ leftShoulder: [-2.4, -0.5, 16.4], leftElbow: [5, 0, 0], rightShoulder: [-2.4, 0.5, -16.4], rightElbow: [5, 0, 0], leftHip: [0.2, -4, 3.2], leftAnkle: [-0.2, 0, -3.2], rightHip: [0.2, 4, -3.2], rightAnkle: [-0.2, 0, 3.2] }, -0.001, 0)),
    kf("ac-6", 3.75, "반대로 원 (뒤-위-앞)", pose({ leftShoulder: [87.6, -0.5, 16.4], leftElbow: [5, 0, 0], rightShoulder: [87.6, 0.5, -16.4], rightElbow: [5, 0, 0], leftHip: [0.2, -4, 3.2], leftAnkle: [-0.2, 0, -3.2], rightHip: [0.2, 4, -3.2], rightAnkle: [-0.2, 0, 3.2] }, -0.001, 0)),
    kf("ac-7", 4.38, "반대로 원 (뒤-위-앞)", pose({ leftShoulder: [-156.9, 6, 15.3], leftElbow: [-49.6, 0, 0], rightShoulder: [-156.9, -6, -15.3], rightElbow: [-49.6, 0, 0], leftHip: [0.2, -4, 3.2], leftAnkle: [-0.2, 0, -3.2], rightHip: [0.2, 4, -3.2], rightAnkle: [-0.2, 0, 3.2] }, -0.001, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  68) 토이 솔저 (앞차기 걷기) — toy-soldier
/*  한쪽 다리를 무릎 편 채 앞으로 높이 차 올리며 반대쪽 팔을 뻗어 정강이(무릎 아래)에 닿기 → 번갈아, 등 곧게·가슴 펴기
/* ------------------------------------------------------------------ */
const TOY_SOLDIER_PRESET: MotionClip = {
  version: 1,
  exerciseId: "toy-soldier",
  name: "토이 솔저 (앞차기 걷기)",
  duration: 4.5,
  interpolation: "smooth",
  prop: "none",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("ts-0", 0, "두 발 서기 (가슴 펴기)", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-8, 0, 0], rightShoulder: [-2, 0, -10], rightElbow: [-8, 0, 0], leftHip: [-2.6, -3.8, -0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-2.6, 3.8, 0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("toy-soldier-m30", 0.3, "왼 다리 곧게 앞차기 + 오른손 뻗기", pose({ spine: [2.33, 0, 0], chest: [1.81, 0, 0], neck: [-1.56, 0, 0], leftShoulder: [4.74, -0.17, 11.03], leftElbow: [-8, 0, 0], rightShoulder: [-11.08, 2.56, -5.21], rightElbow: [-20.42, 0, 0], leftHip: [-31.51, -2.92, -0.83], leftKnee: [3.7, 0, 0], leftAnkle: [-2.89, -0.15, 0], rightHip: [-2.6, 3.8, 0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("toy-soldier-m60", 0.6, "왼 다리 곧게 앞차기 + 오른손 뻗기", pose({ spine: [6.67, 0, 0], chest: [5.19, 0, 0], neck: [-4.44, 0, 0], leftShoulder: [17.26, -0.17, 12.97], leftElbow: [-8, 0, 0], rightShoulder: [-28.43, 5.16, 4.54], rightElbow: [-43.48, 0, 0], leftHip: [-85.13, -0.84, -0.78], leftKnee: [1.3, 0, 0], leftAnkle: [-3.61, -0.05, 0], rightHip: [-2.6, 3.8, 0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("ts-1", 0.9, "왼 다리 곧게 앞차기 + 오른손 뻗기", pose({ spine: [9, 0, 0], chest: [7, 0, 0], neck: [-6, 0, 0], leftShoulder: [24, 0, 14], leftElbow: [-8, 0, 0], rightShoulder: [-37.9, 5.3, 10], rightElbow: [-55.9, 0, 0], leftHip: [-114, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-2.6, 3.8, 0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("ts-2", 1.3, "발끝 닿기 유지", pose({ spine: [9, 0, 0], chest: [7, 0, 0], neck: [-6, 0, 0], leftShoulder: [24, 0, 14], leftElbow: [-8, 0, 0], rightShoulder: [-37.9, 5.3, 10], rightElbow: [-55.9, 0, 0], leftHip: [-114, 0, 0], leftAnkle: [-4, 0, 0], rightHip: [-2.6, 3.8, 0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("toy-soldier-m157", 1.57, "두 발 서기", pose({ spine: [6.67, 0, 0], chest: [5.19, 0, 0], neck: [-4.44, 0, 0], leftShoulder: [17.26, -0.17, 12.97], leftElbow: [-8, 0, 0], rightShoulder: [-28.43, 5.16, 4.54], rightElbow: [-43.48, 0, 0], leftHip: [-85.13, -0.84, -0.78], leftKnee: [1.3, 0, 0], leftAnkle: [-3.61, -0.05, 0], rightHip: [-2.6, 3.8, 0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("toy-soldier-m183", 1.83, "두 발 서기", pose({ spine: [2.33, 0, 0], chest: [1.81, 0, 0], neck: [-1.56, 0, 0], leftShoulder: [4.74, -0.17, 11.03], leftElbow: [-8, 0, 0], rightShoulder: [-11.08, 2.56, -5.21], rightElbow: [-20.42, 0, 0], leftHip: [-31.51, -2.92, -0.83], leftKnee: [3.7, 0, 0], leftAnkle: [-2.89, -0.15, 0], rightHip: [-2.6, 3.8, 0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("ts-3", 2.1, "두 발 서기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-8, 0, 0], rightShoulder: [-2, 0, -10], rightElbow: [-8, 0, 0], leftHip: [-2.6, -3.8, -0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-2.6, 3.8, 0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
    kf("toy-soldier-m240", 2.4, "오른 다리 곧게 앞차기 + 왼손 뻗기", pose({ spine: [2.33, 0, 0], chest: [1.81, 0, 0], neck: [-1.56, 0, 0], leftShoulder: [-18.06, -4.42, -0.22], leftElbow: [-5.59, 0, 0], rightShoulder: [4.74, 0.17, -11.03], rightElbow: [-8, 0, 0], leftHip: [-2.6, -3.8, -0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-31.51, 2.92, 0.83], rightKnee: [3.7, 0, 0], rightAnkle: [-2.89, 0.15, 0] }, 0, 0)),
    kf("toy-soldier-m270", 2.7, "오른 다리 곧게 앞차기 + 왼손 뻗기", pose({ spine: [6.67, 0, 0], chest: [5.19, 0, 0], neck: [-4.44, 0, 0], leftShoulder: [-48.96, -4.37, -20.8], leftElbow: [-1.11, 0, 0], rightShoulder: [17.26, 0.17, -12.97], rightElbow: [-8, 0, 0], leftHip: [-2.6, -3.8, -0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-85.13, 0.84, 0.78], rightKnee: [1.3, 0, 0], rightAnkle: [-3.61, 0.05, 0] }, 0, 0)),
    kf("ts-4", 3, "오른 다리 곧게 앞차기 + 왼손 뻗기", pose({ spine: [9, 0, 0], chest: [7, 0, 0], neck: [-6, 0, 0], leftShoulder: [-65, 0.1, -31], leftElbow: [1.3, 0, 0], rightShoulder: [24, 0, -14], rightElbow: [-8, 0, 0], leftHip: [-2.6, -3.8, -0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-114, 0, 0], rightAnkle: [-4, 0, 0] }, 0, 0)),
    kf("ts-5", 3.4, "발끝 닿기 유지", pose({ spine: [9, 0, 0], chest: [7, 0, 0], neck: [-6, 0, 0], leftShoulder: [-65, 0.1, -31], leftElbow: [1.3, 0, 0], rightShoulder: [24, 0, -14], rightElbow: [-8, 0, 0], leftHip: [-2.6, -3.8, -0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-114, 0, 0], rightAnkle: [-4, 0, 0] }, 0, 0)),
    kf("toy-soldier-m367", 3.67, "두 발 서기", pose({ spine: [6.67, 0, 0], chest: [5.19, 0, 0], neck: [-4.44, 0, 0], leftShoulder: [-48.96, -4.37, -20.8], leftElbow: [-1.11, 0, 0], rightShoulder: [17.26, 0.17, -12.97], rightElbow: [-8, 0, 0], leftHip: [-2.6, -3.8, -0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-85.13, 0.84, 0.78], rightKnee: [1.3, 0, 0], rightAnkle: [-3.61, 0.05, 0] }, 0, 0)),
    kf("toy-soldier-m393", 3.93, "두 발 서기", pose({ spine: [2.33, 0, 0], chest: [1.81, 0, 0], neck: [-1.56, 0, 0], leftShoulder: [-18.06, -4.42, -0.22], leftElbow: [-5.59, 0, 0], rightShoulder: [4.74, 0.17, -11.03], rightElbow: [-8, 0, 0], leftHip: [-2.6, -3.8, -0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-31.51, 2.92, 0.83], rightKnee: [3.7, 0, 0], rightAnkle: [-2.89, 0.15, 0] }, 0, 0)),
    kf("ts-6", 4.2, "두 발 서기", pose({ leftShoulder: [-2, 0, 10], leftElbow: [-8, 0, 0], rightShoulder: [-2, 0, -10], rightElbow: [-8, 0, 0], leftHip: [-2.6, -3.8, -0.1], leftKnee: [5, 0, 0], leftAnkle: [-2.5, -0.2, 0], rightHip: [-2.6, 3.8, 0.1], rightKnee: [5, 0, 0], rightAnkle: [-2.5, 0.2, 0] }, 0, 0)),
  ],
};

/* ------------------------------------------------------------------ */
/*  69) 발목 돌리기 — ankle-circle
/*  40cm 스텝박스에 앉아(손은 박스 위) 오른다리를 앞으로 곧게 뻗어 띄운 채 발끝으로 위→앞→아래→뒤 큰 원 그리기 (정강이는 고정)
/* ------------------------------------------------------------------ */
const ANKLE_CIRCLE_PRESET: MotionClip = {
  version: 1,
  exerciseId: "ankle-circle",
  name: "발목 돌리기",
  duration: 4,
  interpolation: "smooth",
  prop: "step-box",
  updatedAt: "2026-12-31T00:00:00.000Z",
  keyframes: [
    kf("anc-0", 0, "발끝 위", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], neck: [4, 0, 0], leftShoulder: [30.1, 4.2, 8.7], leftElbow: [-58.3, 0, 0], rightShoulder: [30.1, -4.2, -8.7], rightElbow: [-58.3, 0, 0], leftHip: [-89.25, 0, 0], leftKnee: [95.1, 0, 0], leftAnkle: [-0.84, 8, 0], rightHip: [-84, 0, 0], rightAnkle: [28, 0, 0] }, -0.43, 0)),
    kf("anc-1", 0.5, "발끝 앞·옆", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], neck: [4, 0, 0], leftShoulder: [30.1, 4.2, 8.7], leftElbow: [-58.3, 0, 0], rightShoulder: [30.1, -4.2, -8.7], rightElbow: [-58.3, 0, 0], leftHip: [-89.25, 0, 0], leftKnee: [95.1, 0, 0], leftAnkle: [-0.84, 8, 0], rightHip: [-84, 0, 0], rightAnkle: [20, 0, 24] }, -0.43, 0)),
    kf("anc-2", 1, "발끝 옆", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], neck: [4, 0, 0], leftShoulder: [30.1, 4.2, 8.7], leftElbow: [-58.3, 0, 0], rightShoulder: [30.1, -4.2, -8.7], rightElbow: [-58.3, 0, 0], leftHip: [-89.25, 0, 0], leftKnee: [95.1, 0, 0], leftAnkle: [-0.84, 8, 0], rightHip: [-84, 0, 0], rightAnkle: [0, 0, 34] }, -0.43, 0)),
    kf("anc-3", 1.5, "발끝 아래·옆", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], neck: [4, 0, 0], leftShoulder: [30.1, 4.2, 8.7], leftElbow: [-58.3, 0, 0], rightShoulder: [30.1, -4.2, -8.7], rightElbow: [-58.3, 0, 0], leftHip: [-89.25, 0, 0], leftKnee: [95.1, 0, 0], leftAnkle: [-0.84, 8, 0], rightHip: [-84, 0, 0], rightAnkle: [-20, 0, 24] }, -0.43, 0)),
    kf("anc-4", 2, "발끝 아래", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], neck: [4, 0, 0], leftShoulder: [30.1, 4.2, 8.7], leftElbow: [-58.3, 0, 0], rightShoulder: [30.1, -4.2, -8.7], rightElbow: [-58.3, 0, 0], leftHip: [-89.25, 0, 0], leftKnee: [95.1, 0, 0], leftAnkle: [-0.84, 8, 0], rightHip: [-84, 0, 0], rightAnkle: [-28, 0, 0] }, -0.43, 0)),
    kf("anc-5", 2.5, "발끝 아래·옆", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], neck: [4, 0, 0], leftShoulder: [30.1, 4.2, 8.7], leftElbow: [-58.3, 0, 0], rightShoulder: [30.1, -4.2, -8.7], rightElbow: [-58.3, 0, 0], leftHip: [-89.25, 0, 0], leftKnee: [95.1, 0, 0], leftAnkle: [-0.84, 8, 0], rightHip: [-84, 0, 0], rightAnkle: [-20, 0, -24] }, -0.43, 0)),
    kf("anc-6", 3, "발끝 옆", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], neck: [4, 0, 0], leftShoulder: [30.1, 4.2, 8.7], leftElbow: [-58.3, 0, 0], rightShoulder: [30.1, -4.2, -8.7], rightElbow: [-58.3, 0, 0], leftHip: [-89.25, 0, 0], leftKnee: [95.1, 0, 0], leftAnkle: [-0.84, 8, 0], rightHip: [-84, 0, 0], rightAnkle: [0, 0, -34] }, -0.43, 0)),
    kf("anc-7", 3.5, "발끝 앞·옆", pose({ pelvis: [-5, 0, 0], spine: [5, 0, 0], neck: [4, 0, 0], leftShoulder: [30.1, 4.2, 8.7], leftElbow: [-58.3, 0, 0], rightShoulder: [30.1, -4.2, -8.7], rightElbow: [-58.3, 0, 0], leftHip: [-89.25, 0, 0], leftKnee: [95.1, 0, 0], leftAnkle: [-0.84, 8, 0], rightHip: [-84, 0, 0], rightAnkle: [20, 0, -24] }, -0.43, 0)),
  ],
};

/** 기본 프리셋 69종 (운동 id 오름차순 아님 — 보관함 노출 순서: 기존 5종 → 1차 배치 16종 → 2차 배치 22종 → 3차 배치 26종) */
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
  // ── 2차 배치 22종 ──
  DUMBBELL_ROMANIAN_DEADLIFT_PRESET,
  SINGLE_LEG_DUMBBELL_RDL_PRESET,
  KETTLEBELL_SWING_PRESET,
  KETTLEBELL_DEADLIFT_PRESET,
  STEP_DOWN_PRESET,
  DUMBBELL_STEP_UP_PRESET,
  BODYWEIGHT_STEP_UP_PRESET,
  CALF_RAISE_STRAIGHT_PRESET,
  CALF_RAISE_BENT_PRESET,
  WEIGHTED_SEATED_CALF_RAISE_PRESET,
  HEEL_DROP_ECCENTRIC_PRESET,
  TIBIALIS_RAISE_PRESET,
  SINGLE_LEG_BALANCE_PRESET,
  POGO_HOP_PRESET,
  DEAD_BUG_PRESET,
  HOLLOW_BODY_HOLD_PRESET,
  DUMBBELL_RUSSIAN_TWIST_PRESET,
  PLANK_PRESET,
  SHOULDER_TAP_PLANK_PRESET,
  MOUNTAIN_CLIMBER_PRESET,
  SIDE_PLANK_PRESET,
  DONKEY_KICK_PRESET,
  // ── 3차 배치 26종 ──
  BOX_SQUAT_TOUCH_PRESET,
  SQUAT_JUMP_PRESET,
  SINGLE_LEG_HIP_HINGE_PRESET,
  HIP_AIRPLANE_PRESET,
  LATERAL_LUNGE_PRESET,
  CURTSY_LUNGE_PRESET,
  ROTATIONAL_BACK_EXTENSION_PRESET,
  HEEL_WALK_PRESET,
  TOE_WALK_PRESET,
  CLAMSHELL_PRESET,
  DUMBBELL_FARMER_CARRY_PRESET,
  SUITCASE_CARRY_PRESET,
  DUMBBELL_SIDE_BEND_PRESET,
  SIDE_PLANK_HIP_DIP_PRESET,
  SUPERMAN_PRESET,
  PLANK_UP_DOWN_PRESET,
  REVERSE_CRUNCH_PRESET,
  BICYCLE_CRUNCH_PRESET,
  SIDE_LYING_LEG_LIFT_PRESET,
  HIP_CIRCLE_PRESET,
  HIGH_KNEES_PRESET,
  CAT_COW_PRESET,
  BUTT_KICK_PRESET,
  ARM_CIRCLE_PRESET,
  TOY_SOLDIER_PRESET,
  ANKLE_CIRCLE_PRESET,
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
