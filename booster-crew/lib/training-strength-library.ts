/**
 * 크루원 「근력·보강 라이브러리」 — 일반인 러너 눈높이 · 체계적 주기화 · 3컷 스톱모션 자세 가이드
 *
 *  · 모든 운동은 쉬운 한글 이름 · 부위 · 세트×횟수 · 휴식 · 장비 · 따라 하는 법 · 체크포인트 · 집 대체법을 갖는다.
 *  · 헬스장 용어(RDL·RPE·중둔근·대퇴사두근 등)는 쓰지 않고 일반인이 바로 따라 할 수 있는 표현만 쓴다.
 *  · 자세 가이드는 저작권 안전한 자체 제작 일러스트(public/images/exercises/*.webp) 2~3컷 스톱모션.
 *    각 컷에 부하 근육 빨간 강조(이미지) + loadLevel(low|peak|hold) + 쉬운 targetMuscleLabel 배지를 함께 보여 준다.
 *  · 단계(기반 base → 빌드 build → 피크 peak → 테이퍼 taper)에 따라 세트·횟수가 체계적으로 올라가고,
 *    컨디션(pain / tired / 수행률<70% / 테이퍼)에 따라 자동 완화된다.
 *  · 관리자 주간 발행 모달에서 운동을 추가·수정·제외한 결과는 그 주차 adjusted_days_json 의
 *    day.strength_plan(PlannedStrengthItem[]) 에 저장되어 회원 /my-plan 에 그대로 반영된다.
 *
 *  순수 모듈(부수효과·DB·네트워크 없음) — 서버·클라이언트·단위 테스트 공용.
 */
import { getStrengthVideoAsset } from "@/lib/strength-video-assets";
import type { PlannerDay, PlannerDayKind, PlannerWeek } from "@/lib/training-planner";

/* ------------------------------------------------------------------ */
/*  타입 · 상수                                                         */
/* ------------------------------------------------------------------ */

export const STRENGTH_CATEGORIES = ["lower", "ankle", "core", "warmup", "stretch"] as const;
export type StrengthCategory = (typeof STRENGTH_CATEGORIES)[number];

export const STRENGTH_CATEGORY_LABELS: Record<StrengthCategory, string> = {
  lower: "하체·무릎",
  ankle: "발목·종아리",
  core: "코어·골반",
  warmup: "워밍업",
  stretch: "스트레칭·회복",
};

export const STRENGTH_CATEGORY_PICKER_LABELS: Record<StrengthCategory | "all", string> = {
  all: "전체",
  lower: "하체",
  ankle: "발목·종아리",
  core: "코어·골반",
  warmup: "워밍업",
  stretch: "스트레칭",
};

/**
 * 비공개(기본 숨김) 보강운동 15종 — 보류 4종 + 주의 11종.
 *  · 검수 완료 전까지 회원 노출(목록·검색·추천·루틴 생성)을 막는 기본값(fallback)이다.
 *  · 데이터 원본(SEEDS·영상·포스터·3컷·3D 프리셋)은 그대로 유지하므로, 이 목록에서 빼면 바로 다시 열린다.
 *  · 플랫폼 관리자가 /strength 「공개 관리」에서 저장한 목록이 있으면 그 저장값이 우선한다
 *    (crew_site_settings key = "strength_hidden_exercise_ids", value = 운동 id 배열).
 */
export const DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS = [
  // 보류 4종
  "frog-pump",
  "bodyweight-step-up",
  "heel-drop-eccentric",
  "foam-roller-calf",
  // 주의 11종
  "calf-raise-straight",
  "pogo-hop",
  "bird-dog",
  "step-down",
  "tibialis-raise",
  "band-ankle-eversion",
  "short-foot",
  "copenhagen-plank",
  "foot-ball-roll",
  "dumbbell-romanian-deadlift",
  "recovery-breathing",
] as const;

/** crew_site_settings 테이블에서 관리자 저장 비공개 목록을 보관하는 key (value = 운동 id 배열) */
export const STRENGTH_HIDDEN_EXERCISE_SETTING_KEY = "strength_hidden_exercise_ids";

export const STRENGTH_PHASE_GROUPS = ["base", "build", "peak", "taper"] as const;
export type StrengthPhaseGroup = (typeof STRENGTH_PHASE_GROUPS)[number];

export const STRENGTH_PHASE_LABELS: Record<StrengthPhaseGroup, string> = {
  base: "기반",
  build: "빌드",
  peak: "피크",
  taper: "테이퍼",
};

export type StrengthLoadLevel = "low" | "peak" | "hold";

/** 부위별 피로(근육군) — 세션 부하·회원 선택(뻐근한 부위)에 따라 운동을 자동 회피·보완한다 */
export type StrengthMuscleGroup =
  | "quad"
  | "hamstring"
  | "calf"
  | "foot"
  | "glute"
  | "hip"
  | "core"
  | "upper";

export const STRENGTH_MUSCLE_GROUP_LABELS: Record<StrengthMuscleGroup, string> = {
  quad: "허벅지 앞",
  hamstring: "허벅지 뒤",
  calf: "종아리",
  foot: "발바닥",
  glute: "엉덩이",
  hip: "고관절",
  core: "코어",
  upper: "상체(어깨)",
};

/** 회원 1탭 「오늘 뻐근한 부위」 선택지 */
export type SorePartKey = "calf" | "quad" | "hamstring" | "core_upper" | "sore_all";

export const SORE_PART_OPTIONS: Array<{ key: SorePartKey; label: string; avoid: StrengthMuscleGroup[] }> = [
  { key: "calf", label: "종아리", avoid: ["calf", "foot"] },
  { key: "quad", label: "허벅지", avoid: ["quad"] },
  { key: "hamstring", label: "햄스트링", avoid: ["hamstring"] },
  { key: "core_upper", label: "코어/상체", avoid: ["core", "upper"] },
  { key: "sore_all", label: "근육통 심함", avoid: ["quad", "hamstring", "calf", "foot", "glute", "hip", "core", "upper"] },
];

/** 루틴 초점 — 오늘 달리기 세션 타입 */
export type StrengthRoutineFocus = "easy" | "quality" | "long" | "rest" | "taper";

export const STRENGTH_FOCUS_LABELS: Record<StrengthRoutineFocus, string> = {
  easy: "이지런 날 · 발목·종아리 안정 + 코어·고관절 모빌리티 중심",
  quality: "스피드·템포 날 · 둔근 활성 + 스트라이드 파워 중심",
  long: "LSD·장거리 날 · 하체 버티기 + 무릎 보호 중심",
  rest: "휴식일 · 하체·코어 기초 체력 중심",
  taper: "테이퍼 · 저부하 가동성·활성화 중심",
};

/** 루틴별 개인차·부상 예방 변수 1줄 — 이럴 땐 건너뛰세요 */
export const STRENGTH_FOCUS_CAUTIONS: Record<StrengthRoutineFocus | "recovery", string> = {
  easy: "무릎 앞쪽이 불편하거나 수면이 부족하고 계단 내려갈 때 뻐근하면 세트 수를 절반으로 줄이거나 쉬어 가세요.",
  quality: "햄스트링 뒤쪽이 뻣뻣하거나 찌릿하면 하체 보강을 건너뛰고 회복 루틴으로 전환하세요.",
  long: "일반 러너에겐 LSD도 종아리·아킬레스건 부담이 클 수 있어요. 종아리가 당기거나 묵직하면 종아리 보강은 생략하고 폼롤러·스트레칭만 하세요.",
  rest: "수면이 부족하거나 몸이 무거우면 세트 수를 절반으로 줄이거나 5분 가동성으로 가볍게 바꾸세요.",
  taper: "대회 1~3주 전엔 새로운 동작·무리한 세트 금지. 근육통이 남으면 바로 가동성·호흡으로 낮추세요.",
  recovery: "찌릿한 통증·붓기가 있으면 스트레칭도 멈추고 진료를 먼저 받으세요. 가벼운 호흡만 해도 충분해요.",
};
export const STRENGTH_LOAD_LEVEL_LABELS: Record<StrengthLoadLevel, string> = {
  low: "준비 — 근육이 살짝 긴장되는 자세",
  peak: "최대 부하 — 가장 힘이 들어가는 자세",
  hold: "버티기 — 힘을 유지하는 자세",
};

export type RoutineCondition = "good" | "normal" | "tired" | "pain" | null | undefined;

export type StrengthFrame = {
  /** "1. 준비" · "2. 동작" · "3. 마무리" */
  label: string;
  /** 그 순간의 핵심 한 줄 설명 */
  caption: string;
  /** /images/exercises/*.webp */
  imageUrl: string;
  /** low = 옅은 강조(준비) / peak = 최대 부하 / hold = 버티기 */
  loadLevel: StrengthLoadLevel;
};

export type StrengthSpec = {
  sets: number;
  /** "10회" · "20초" · "8회(좌우)" */
  reps: string;
  /** 세트 사이 휴식(초) */
  restSec: number;
};

export type StrengthExercise = {
  id: string;
  /** 쉬운 이름 (예: "스텝다운 (계단 한 발 내려가기)") */
  name: string;
  shortName: string;
  category: StrengthCategory;
  /** 부위 (예: "허벅지 · 엉덩이") */
  bodyPart: string;
  /** 힘 들어가는 곳 — 쉬운 한글 부위명만 (예: "앞허벅지 · 엉덩이 옆쪽") */
  targetMuscleLabel: string;
  equipment: string;
  difficulty: 1 | 2 | 3;
  howTo: [string, string, string] | string[];
  /** 핵심 체크포인트 1줄 */
  checkpoint: string;
  /** 자주 하는 실수 1줄 */
  mistake: string;
  /** 집에서 더 쉽게 하는 대체법 */
  homeAlternative: string;
  /** 대표 컷(= frames[0].imageUrl) — 하위호환 */
  imageUrl: string;
  frames: StrengthFrame[];
  specs: Record<StrengthPhaseGroup, StrengthSpec>;
  /** 고부하 동작 여부 — 통증(pain)·테이퍼에서 제외 */
  highLoad: boolean;
  /** 점프 동작 여부 — 통증(pain)·테이퍼에서 제외 */
  jump: boolean;
  /** 러닝 전(before) / 러닝 후(after) / 아무 때나(any) */
  timing: "before" | "after" | "any";
  /** 이 운동이 부하를 주는 근육군 — 피로 회피(로드 밸런싱) 판단에 쓴다 */
  muscleGroups: StrengthMuscleGroup[];
};

/** 한 주차 일정(adjusted_days_json)의 day.strength_plan 에 저장되는 한 줄 */
export type PlannedStrengthItem = {
  /** 라이브러리 운동 id — 코치가 직접 만든 운동이면 null */
  exerciseId: string | null;
  name: string;
  category: StrengthCategory;
  bodyPart: string;
  targetMuscleLabel: string;
  sets: number;
  reps: string;
  restSec: number;
  /** 코치 한 줄 팁 */
  tip: string | null;
};

/* ------------------------------------------------------------------ */
/*  라이브러리 (100종 = 기존 93종 + 9차 7종)                             */
/* ------------------------------------------------------------------ */

function frames(id: string, list: Array<[StrengthFrame["label"], string, StrengthLoadLevel]>): StrengthFrame[] {
  return list.map(([label, caption, loadLevel], i) => ({
    label,
    caption,
    imageUrl: `/images/exercises/${id}-${i + 1}.webp`,
    loadLevel,
  }));
}

function same(spec: StrengthSpec): Record<StrengthPhaseGroup, StrengthSpec> {
  return { base: spec, build: spec, peak: spec, taper: spec };
}

type ExerciseSeed = Omit<StrengthExercise, "imageUrl" | "frames" | "muscleGroups"> & {
  frameSeeds: Array<[StrengthFrame["label"], string, StrengthLoadLevel]>;
};

const SEEDS: ExerciseSeed[] = [
  /* ---------------- A. 하체 · 무릎 보호 (10종) ---------------- */
  {
    id: "step-down",
    name: "스텝다운 (계단 한 발 내려가기)",
    shortName: "스텝다운",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이 옆쪽",
    equipment: "맨몸 (계단·낮은 발판)",
    difficulty: 2,
    howTo: [
      "낮은 계단(또는 박스) 위에 두 발을 나란히 두고, 발을 박스 뒤쪽 끝에 걸친 채 똑바로 서요.",
      "박스 위 앞허벅지에 힘을 준 채 무릎을 굽히며, 반대 발은 뒤로 내려 박스 바로 뒤 바닥에 발끝만 살짝 톡 닿게 해요. 멀리 뻗지 말고, 상체는 살짝 앞으로 숙이며 두 팔은 앞으로 뻗어요.",
      "바닥을 밀어 차지 않고, 박스 위 다리의 허벅지 힘으로 천천히 올라와 두 발 모두 박스 위로 돌아와요.",
    ],
    checkpoint: "뒷발은 박스 바로 뒤에 발끝만 살짝! 발이 멀리 뻗어 런지처럼 보이면 안 되고, 박스 위 앞허벅지 긴장은 끝까지 유지하세요.",
    mistake: "뒷발을 멀리 뻗어 런지처럼 하거나, 바닥을 밀어 차며 올라오는 것. 몸을 뒤로 젖히지 말고 배에 힘을 주세요!",
    homeAlternative: "계단이 없으면 두꺼운 책·낮은 발판을 쓰거나, 한 발로 서기(3초 유지)부터 해 보세요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "박스 뒤쪽 끝에 두 발을 나란히 두고 똑바로 서요.", "low"],
      ["2. 동작", "박스 위 앞허벅지 긴장 유지! 다른 발은 박스 바로 뒤에 발끝만 살짝 톡, 상체는 살짝 숙이고 두 팔은 앞으로.", "peak"],
      ["3. 마무리", "바닥을 밀지 말고 박스 위 허벅지 힘으로 천천히 올라와 두 발 모두 박스 위로.", "hold"],
    ],
  },
  {
    id: "lunge",
    name: "런지 (앞으로 전진하며 좌우 번갈아 내딛기)",
    shortName: "런지",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "맨몸",
    difficulty: 2,
    howTo: [
      "두 발을 골반 너비로 서서 허리에 손을 올리고, 시선은 정면을 보며 상체를 곧게 세워요.",
      "한 발(왼발)을 앞으로 크게 내디디며 몸을 수직으로 내려요. 앞무릎은 90도로 굽혀 앞정강이가 거의 세로가 되고, 뒷무릎도 90도로 굽혀 바닥에 닿기 직전(2cm 위)에 멈춰요. 발바닥 전체로 바닥을 꾹 눌러요.",
      "앞발 뒤꿈치와 뒷발 앞부분으로 바닥을 밀어 일어나며 뒷발을 앞으로 끌어와, 다음 발(오른발)을 앞으로 내디뎌요. 왼발→오른발 순서로 전진하며 좌우를 번갈아요.",
    ],
    checkpoint: "앞무릎이 발끝 방향을 보고 안쪽으로 무너지지 않게 하세요. 상체는 곧게 세우고, 뒷무릎이 바닥에 닿기 직전까지 깊게 내려가 앞허벅지와 엉덩이에 힘이 들어가면 OK!",
    mistake: "상체가 앞으로 푹 숙여지거나 앞무릎이 안쪽으로 모이는 것, 뒷무릎이 바닥에 쾅 부딪히는 것. 제자리에서 뒷발만 빼는 리버스 런지처럼 하지 말고 앞으로 내디뎌요.",
    homeAlternative: "균형이 어려우면 벽을 한 손으로 잡거나, 의자 옆에서 해 보세요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 60 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 60 },
      peak: { sets: 3, reps: "10회(좌우)", restSec: 60 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 60 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "허리에 손을 올리고 상체를 곧게 세운 채 깊은 런지 바텀 자세를 잡아요.", "low"],
      ["2. 동작", "앞무릎·뒷무릎 90도, 뒷무릎은 바닥 직전까지 깊게 내려가요.", "peak"],
      ["3. 마무리", "앞발 뒤꿈치로 밀어 일어나며 반대 발을 앞으로 내디뎌 좌우 번갈아요.", "hold"],
    ],
  },
  {
    id: "reverse-lunge",
    name: "리버스 런지 (뒤로 내딛는 런지)",
    shortName: "리버스 런지",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "맨몸",
    difficulty: 2,
    howTo: [
      "두 발을 모으고 서서 허리에 손을 올려요.",
      "한 발을 뒤로 길게 내딛으며 두 무릎을 90도 가까이 굽혀 내려가요.",
      "앞발 뒤꿈치로 바닥을 밀며 뒷발을 끌어와 처음 자세로 돌아와요.",
    ],
    checkpoint: "무릎 부담이 적어 무릎이 약한 분께 좋아요. 앞무릎이 발끝과 같은 방향을 보게 하세요.",
    mistake: "뒷다리에 힘을 다 빼고 앞무릎에만 체중을 싣는 것.",
    homeAlternative: "한 손으로 벽·의자를 잡고 하거나, 내려가는 깊이를 절반만 해 보세요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 60 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 60 },
      peak: { sets: 3, reps: "12회(좌우)", restSec: 60 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 60 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "두 발을 모으고 서서 허리에 손을 올려요.", "low"],
      ["2. 동작", "뒤로 길게 내딛으며 앞무릎·뒷무릎을 굽혀 내려가요.", "peak"],
      ["3. 마무리", "앞발 뒤꿈치로 밀며 뒷발을 끌어와 일어서요.", "hold"],
    ],
  },
  {
    id: "bulgarian-split-squat",
    name: "의자에 뒷발 올린 스플릿 스쿼트",
    shortName: "불가리안 스쿼트",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "맨몸 (튼튼한 의자)",
    difficulty: 3,
    howTo: [
      "의자 앞에 서서 한 발 등쪽을 의자 앉는 곳에 올려요. (앞발은 의자와 한 걸음 거리)",
      "상체를 곧게 세운 채 수직으로 천천히 내려가요. 앞무릎은 90도까지.",
      "앞발 뒤꿈치로 바닥을 밀며 다시 올라와요.",
    ],
    checkpoint: "앞무릎이 안쪽으로 무너지지 않게 발끝 방향을 보세요. 엉덩이와 앞허벅지가 타는 느낌이 정상!",
    mistake: "뒷발로 바닥을 차며 일어나는 것. 앞다리로만 밀어 올라가요.",
    homeAlternative: "의자가 낮거나 불편하면 뒷발을 바닥에 두는 일반 런지로 바꿔도 좋아요.",
    specs: {
      base: { sets: 2, reps: "6회(좌우)", restSec: 60 },
      build: { sets: 2, reps: "8회(좌우)", restSec: 60 },
      peak: { sets: 3, reps: "8회(좌우)", restSec: 60 },
      taper: { sets: 1, reps: "6회(좌우)", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "의자 앞에 서서 한 발 등쪽을 의자 위에 올려요.", "low"],
      ["2. 동작", "상체를 세운 채 수직으로 내려가 앞무릎 90도를 만들어요.", "peak"],
      ["3. 마무리", "앞발 뒤꿈치로 밀며 올라와요. 앞다리로만 힘을 내요!", "hold"],
    ],
  },
  {
    id: "glute-bridge",
    name: "글루트 브릿지 (누워서 엉덩이 들어 올리기)",
    shortName: "글루트 브릿지",
    category: "lower",
    bodyPart: "엉덩이 · 허벅지 뒤",
    targetMuscleLabel: "엉덩이 · 허벅지 뒤쪽",
    equipment: "맨몸 (매트·수건)",
    difficulty: 1,
    howTo: [
      "바닥에 누워 무릎을 세우고, 발바닥을 골반 너비로 바닥에 붙여요.",
      "엉덩이를 조이며 엉덩이를 천장으로 들어 올려요. 어깨·엉덩이·무릎이 일직선!",
      "1초 멈췄다가 천천히 엉덩이를 내려요.",
    ],
    checkpoint: "허리를 꺾지 말고 엉덩이를 조여서 들어 올리세요. 엉덩이와 허벅지 뒤가 뻐근해야 해요!",
    mistake: "배에 힘을 빼서 허리가 과하게 꺾이는 것.",
    homeAlternative: "매트가 없으면 수건을 깔거나, 발을 벽에 대고 가볍게 해 보세요.",
    specs: {
      base: { sets: 2, reps: "10회", restSec: 45 },
      build: { sets: 3, reps: "12회", restSec: 45 },
      peak: { sets: 3, reps: "15회", restSec: 45 },
      taper: { sets: 2, reps: "10회", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "바닥에 누워 무릎을 세우고 발바닥을 골반 너비로 붙여요.", "low"],
      ["2. 동작", "엉덩이를 조이며 천장으로 들어 올려 일직선을 만들어요.", "peak"],
      ["3. 마무리", "천천히 엉덩이를 바닥으로 내려요.", "hold"],
    ],
  },
  {
    id: "single-leg-hip-thrust",
    name: "한발 힙쓰러스트 (한 발로 엉덩이 밀어 올리기)",
    shortName: "한발 힙쓰러스트",
    category: "lower",
    bodyPart: "엉덩이 · 허벅지 뒤 · 골반",
    targetMuscleLabel: "엉덩이 · 허벅지 뒤쪽",
    equipment: "맨몸 (벤치·소파)",
    difficulty: 2,
    howTo: [
      "벤치 앞에 등을 대고 앉아 견갑골 하단(등 상단)만 벤치 모서리에 걸치고, 양손은 바닥에 대지 않고 가슴 앞에 X자로 교차해요(손이 불편하면 골반 위에 가볍게 올려 둬요). 한 발(오른발)은 무릎 90도로 굽혀 발바닥 전체를 바닥에 붙여요.",
      "반대쪽(왼쪽) 다리는 무릎 90도로 들어 올려 허벅지는 세로·정강이는 바닥과 수평이 되게 하고, 발은 공중에 둬요. 골반은 좌우로 기울지 않게 정면을 유지해요.",
      "엉덩이를 조이며 골반을 끝까지 밀어 올려 정점에서 어깨·골반·지지 무릎이 일직선이 되게 해요. 지지 정강이는 세로! 1초 멈췄다가 천천히 골반을 내려요. 한쪽이 끝나면 반대쪽도 반복해요.",
    ],
    checkpoint: "정점에서 어깨–골반–지지 무릎이 일직선이고 지지 정강이는 바닥과 수직이에요. 양손은 바닥을 짚지 않고 가슴 위 교차(또는 골반 위)를 유지하고, 갈비뼈를 내리고 배에 힘을 준 채 허리를 꺾지 말고 엉덩이로 밀어 올리세요. 골반이 옆으로 기울지 않으면 OK!",
    mistake: "양손으로 바닥을 짚어 몸을 밀어 버리는 것, 허리를 과하게 꺾어 가슴을 치켜들며 올리거나 골반이 한쪽으로 기울어지는 것, 지지 발이 뒤꿈치로 밀려나는 것.",
    homeAlternative: "벤치가 없으면 침대·소파 모서리에 어깨를 걸치고, 어려우면 두 발로 하는 글루트 브릿지로 바꿔요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "12회(좌우)", restSec: 45 },
      taper: { sets: 1, reps: "8회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "견갑골 하단을 벤치 모서리에 대고 양손은 가슴 앞에 교차, 한 발로 바닥을 딛어요.", "low"],
      ["2. 동작", "엉덩이로 골반을 끝까지 밀어 어깨–골반–무릎 일직선, 지지 정강이는 세로!", "peak"],
      ["3. 마무리", "천천히 골반을 내렸다가 다시 올려요. 반대쪽도 반복!", "hold"],
    ],
  },
  {
    id: "wall-sit",
    name: "월싯 (벽에 등 대고 의자 앉기)",
    shortName: "월싯",
    category: "lower",
    bodyPart: "허벅지 · 무릎",
    targetMuscleLabel: "앞허벅지",
    equipment: "맨몸 (벽)",
    difficulty: 2,
    howTo: [
      "벽에 등을 붙이고 서서 발을 벽에서 한 뼘 정도 앞으로 옮겨요.",
      "등을 벽에 붙인 채 천천히 미끄러져 내려가 무릎을 90도로 만들어요.",
      "등을 벽에 붙인 채 버티다가, 천천히 다시 일어나요.",
    ],
    checkpoint: "무릎이 발끝보다 앞으로 나가지 않게! 앞허벅지가 타는 느낌이 들면 잘하고 있어요.",
    mistake: "허리가 벽에서 떨어지거나 숨을 참는 것. 숨을 쉬면서 버텨요.",
    homeAlternative: "버티기 힘들면 의자에 앉았다 일어나기를 천천히 5회 해 보세요.",
    specs: {
      base: { sets: 2, reps: "20초", restSec: 45 },
      build: { sets: 3, reps: "30초", restSec: 60 },
      peak: { sets: 3, reps: "40초", restSec: 60 },
      taper: { sets: 1, reps: "20초", restSec: 45 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "벽에 등을 붙이고 서서 발을 한 뼘 앞으로 옮겨요.", "low"],
      ["2. 동작", "벽을 따라 내려가 무릎 90도로 앉아요. (앞허벅지에 힘!)", "peak"],
      ["3. 마무리", "등을 벽에 붙인 채 천천히 일어나요.", "hold"],
    ],
  },
  {
    id: "squat",
    name: "스쿼트 (제자리 앉았다 일어나기)",
    shortName: "스쿼트",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "맨몸",
    difficulty: 1,
    howTo: [
      "두 발을 어깨너비로 벌리고 발끝을 살짝 바깥(15도)으로 둔 채 서서, 팔을 앞으로 나란히 뻗어요.",
      "엉덩이를 뒤로 빼며 무릎과 엉덩이를 깊게 굽혀, 엉덩이 접힌 주름이 무릎 아래(허벅지가 수평보다 아래)까지 내려가요. 뒤꿈치는 바닥에 붙이고 등은 평평하게, 무릎은 발끝 방향을 보게 해요.",
      "발바닥 전체와 뒤꿈치로 바닥을 밀며 엉덩이와 허벅지에 힘을 주어 무릎과 고관절을 끝까지 완전히 펴고 일어나요.",
    ],
    checkpoint: "허벅지가 바닥과 수평보다 더 내려가는 풀 스쿼트까지 내려가요. 뒤꿈치가 들리지 않고, 등이 평평하며 무릎이 발끝과 같은 방향을 보면 OK!",
    mistake: "무릎이 안쪽으로 모이거나 뒤꿈치가 들리는 것, 살짝만 앉았다 일어나는 얕은 스쿼트. 아랫배에 힘을 주고 천천히 끝까지 내려가요!",
    homeAlternative: "깊게 내려가기 힘들면 의자 앞에서 의자에 살짝 닿을 만큼만 앉았다 일어나요.",
    specs: {
      base: { sets: 2, reps: "10회", restSec: 45 },
      build: { sets: 3, reps: "12회", restSec: 45 },
      peak: { sets: 3, reps: "15회", restSec: 45 },
      taper: { sets: 2, reps: "8회", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "두 발을 어깨너비로 벌리고 서서 팔을 앞으로 나란히 뻗어요.", "low"],
      ["2. 동작", "엉덩이 주름이 무릎 아래까지 깊게 내려가요. 뒤꿈치 붙이고 등은 평평!", "peak"],
      ["3. 마무리", "발뒤꿈치로 바닥을 밀며 끝까지 완전히 일어나요.", "hold"],
    ],
  },
  {
    id: "split-squat",
    name: "스플릿 스쿼트 (한 발 앞뒤로 서서 내려가기)",
    shortName: "스플릿 스쿼트",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이 · 한쪽 다리 안정",
    targetMuscleLabel: "앞허벅지 · 엉덩이 (한쪽 다리 안정)",
    equipment: "맨몸",
    difficulty: 2,
    howTo: [
      "한 발을 앞에, 반대 발을 뒤에 두고 좌우로 넓게 선 스플릿 자세를 만들어요. (두 발 모두 바닥에)",
      "상체를 곧게 세운 채 두 무릎을 굽혀 수직으로 천천히 내려가요. 앞무릎은 90도까지.",
      "앞발 뒤꿈치로 바닥을 밀며 처음 자세로 올라와요. 한쪽이 끝나면 반대쪽도 반복해요.",
    ],
    checkpoint: "앞무릎이 안쪽으로 무너지지 않게 발끝 방향을 보세요. 앞허벅지와 엉덩이에 힘이 들어가면 잘한 거예요!",
    mistake: "뒷발에 힘을 다 싣거나 상체가 앞으로 푹 숙여지는 것. 앞다리로 밀어 올라와요.",
    homeAlternative: "균형이 어려우면 벽·의자를 한 손으로 잡고, 내려가는 깊이를 절반만 해 보세요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "한 발 앞, 한 발 뒤로 서서 상체를 곧게 세워요.", "low"],
      ["2. 동작", "두 무릎을 굽혀 수직으로 내려가요. 앞무릎은 발끝 방향!", "peak"],
      ["3. 마무리", "앞발 뒤꿈치로 바닥을 밀며 올라와요.", "hold"],
    ],
  },
  {
    id: "rotational-back-extension",
    name: "백익스텐션 (엎드려 좌우로 회전하며 상체 들기)",
    shortName: "백익스텐션 회전",
    category: "lower",
    bodyPart: "엉덩이 · 허벅지 뒤 · 허리",
    targetMuscleLabel: "엉덩이 · 허벅지 뒤쪽",
    equipment: "백익스텐션 벤치 (파트너 발목 고정)",
    difficulty: 3,
    howTo: [
      "파트너가 발목을 잡아주거나 고정 장치에 발목을 건 엎드린 자세를 만들어요.",
      "반동을 이용해 상체를 들면서 좌우로 번갈아 회전해요. (일본 육상선수들이 하는 방식!)",
      "허리보다 엉덩이·허벅지 뒤 힘으로 올라오고, 발끝이 바닥을 보게 유지해요.",
    ],
    checkpoint: "발끝이 바닥을 보게 유지하세요! 허리를 꺾지 말고 엉덩이·허벅지 뒤 힘으로 올라오며 좌우로 번갈아 회전해요.",
    mistake: "허리를 과하게 꺾어 올리거나, 발끝이 바깥으로 돌아가는 것. 한쪽 방향으로만 계속 회전하지 말고 좌우 번갈아 회전하세요. 반동도 너무 세게 주지 마요.",
    homeAlternative: "벤치가 없으면 바닥에 엎드려 손을 머리 옆에 두고 천천히 좌우 회전을 해 보세요. 파트너가 없으면 발목을 무거운 소파 다리 밑에 끼워 고정해도 좋아요.",
    specs: {
      base: { sets: 2, reps: "왕복 10~20회", restSec: 60 },
      build: { sets: 3, reps: "왕복 10~20회", restSec: 60 },
      peak: { sets: 3, reps: "왕복 10~30회", restSec: 60 },
      taper: { sets: 1, reps: "왕복 10회", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "발목을 고정하고 엎드린 자세에서 상체를 내려 준비해요.", "low"],
      ["2. 동작", "반동을 이용해 상체를 들며 한쪽으로 회전해요. (엉덩이·허벅지 뒤에 힘!)", "peak"],
      ["3. 마무리", "반대쪽으로도 번갈아 회전하며 발끝이 바닥을 보게 유지해요.", "hold"],
    ],
  },

  /* ---------------- A-2. 웨이트 하체 (추가 12종) ---------------- */
  {
    id: "goblet-squat",
    name: "고블릿 스쿼트 (덤벨을 가슴 앞에 안고 앉기)",
    shortName: "고블릿 스쿼트",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "덤벨 또는 케틀벨",
    difficulty: 2,
    howTo: [
      "두 발을 어깨너비로 벌리고 발끝을 살짝 바깥으로 돌린 뒤, 덤벨 한 개를 세로로 세워 양손으로 윗부분을 감싸 가슴 한가운데에 붙여 안아요.",
      "가슴을 세우고 배에 힘을 준 채 엉덩이를 아래·뒤로 앉히며 무릎을 굽혀, 허벅지가 바닥과 수평 이하가 될 때까지(엉덩이 접힌 주름이 무릎보다 낮게) 깊게 내려가요.",
      "뒤꿈치와 발바닥 전체로 바닥을 밀며 천천히 일어나요. 올라가는 동안에도 무릎은 발끝과 같은 방향을 봐요.",
    ],
    checkpoint: "덤벨을 가슴에 붙인 채 가슴을 들고, 허벅지가 수평 이하까지 깊게 내려가세요. 뒤꿈치가 들리지 않고 무릎이 발끝 바깥·같은 방향을 보면 OK!",
    mistake: "허리를 둥글게 말거나 반동으로 살짝만 앉는 반쯤 스쿼트, 뒤꿈치가 들리거나 무릎이 안쪽으로 모이는 것.",
    homeAlternative: "덤벨이 없으면 물을 담은 페트병이나 가방을 가슴 앞에 안고 해 보세요.",
    specs: {
      base: { sets: 2, reps: "8회", restSec: 60 },
      build: { sets: 3, reps: "10회", restSec: 60 },
      peak: { sets: 3, reps: "12회", restSec: 60 },
      taper: { sets: 2, reps: "8회", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "두 발을 어깨너비로 벌리고 덤벨을 가슴 앞에 안아요.", "low"],
      ["2. 동작", "가슴을 세운 채 허벅지가 수평 이하까지 깊게 앉아요. 허벅지·엉덩이에 힘!", "peak"],
      ["3. 마무리", "발바닥 전체와 뒤꿈치로 바닥을 밀며 일어나요.", "hold"],
    ],
  },
  {
    id: "dumbbell-romanian-deadlift",
    name: "덤벨 루마니안 데드리프트 (덤벨을 다리 앞으로 내리기)",
    shortName: "덤벨 데드리프트",
    category: "lower",
    bodyPart: "허벅지 뒤 · 엉덩이 · 허리",
    targetMuscleLabel: "허벅지 뒤쪽 · 엉덩이",
    equipment: "덤벨 (한 손에 하나씩)",
    difficulty: 2,
    howTo: [
      "두 발을 골반 너비로 서서 양손에 덤벨을 들고 허벅지 앞에 둬요. 무릎은 15~20도만 살짝 굽혀 정강이를 거의 세로로 세워요.",
      "어깨를 뒤로 누르고 가슴을 든 채 엉덩이를 벽 뒤로 밀듯 뒤로 빼며 상체를 앞으로 접어요. 등을 평평하게 유지하고 덤벨을 허벅지·무릎에 붙여 정강이 앞쪽까지 천천히 내려요.",
      "허벅지 뒤가 당기는 지점에서 멈췄다가, 엉덩이를 앞으로 밀며 등 곧게 일어나요. 시선은 바닥 쪽을 봐요.",
    ],
    checkpoint: "무릎을 많이 굽히지 말고 엉덩이만 뒤로 빼는 힙 힌지! 덤벨이 다리에 붙어 내려가고 등이 평평하며 허벅지 뒤가 당기면 OK!",
    mistake: "무릎을 많이 굽혀 스쿼트처럼 하거나 허리를 둥글게 굽히고, 덤벨을 몸에서 멀리 내리는 것.",
    homeAlternative: "덤벨이 무거우면 작은 생수병 두 개나 장바구니로 바꿔도 좋아요.",
    specs: {
      base: { sets: 2, reps: "8회", restSec: 60 },
      build: { sets: 3, reps: "10회", restSec: 60 },
      peak: { sets: 3, reps: "12회", restSec: 60 },
      taper: { sets: 2, reps: "8회", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "양손에 덤벨을 들고 허벅지 앞에 똑바로 서요.", "low"],
      ["2. 동작", "엉덩이를 뒤로 빼며 덤벨을 다리에 붙여 정강이 앞까지 내려요. (허벅지 뒤 당김!)", "peak"],
      ["3. 마무리", "엉덩이를 앞으로 밀며 등 곧게 일어나요.", "hold"],
    ],
  },
  {
    id: "single-leg-dumbbell-rdl",
    name: "한 발 덤벨 데드리프트 (한 다리로 엉덩이 접기)",
    shortName: "한 발 덤벨 데드리프트",
    category: "lower",
    bodyPart: "허벅지 뒤 · 엉덩이 · 한쪽 다리 안정",
    targetMuscleLabel: "허벅지 뒤쪽 · 엉덩이 (한쪽 다리 안정)",
    equipment: "덤벨 (한 손) · 매트",
    difficulty: 3,
    howTo: [
      "한 발로 서서 서 있는 다리와 반대쪽 손에 덤벨을 들고, 든 팔은 자연스럽게 아래로 늘어뜨려요. 다른 팔은 균형을 위해 옆으로 뻗어요.",
      "지지하는 다리 무릎을 15~20도만 살짝 굽힌 채 골반을 정면으로 평평하게 두고 엉덩이를 뒤로 접어요. 상체를 앞으로 숙여 몸통과 뒤로 든 다리가 모두 바닥과 거의 수평이 되는 T자 모양까지 내려가고, 덤벨은 정강이 중간까지 다리 가까이 늘어뜨려요.",
      "서 있는 다리의 엉덩이와 허벅지 뒤에 힘을 주며 엉덩이를 앞으로 밀어 천천히 일어나요. 한쪽이 끝나면 반대쪽도 반복해요.",
    ],
    checkpoint: "엉덩이를 뒤로 접어 몸통과 뒤 다리가 바닥과 거의 수평(T자)이 될 때까지 내려가세요. 지지 정강이는 세로, 골반은 정면, 등은 평평! 지지하는 발 엉덩이·허벅지 뒤가 당기면 OK!",
    mistake: "등을 둥글게 말거나 골반이 옆으로 돌아가는 것, 뒤 다리를 굽히거나 지지 발의 뒤꿈치가 들리는 것, 살짝만 숙이는 얕은 동작.",
    homeAlternative: "균형이 어려우면 한 손으로 벽을 잡고, 두 발로 하는 덤벨 데드리프트부터 해 보세요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 60 },
      build: { sets: 3, reps: "8회(좌우)", restSec: 60 },
      peak: { sets: 3, reps: "10회(좌우)", restSec: 60 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "한 발로 서서 반대쪽 손에 덤벨을 들고 골반을 정면으로 맞춰요.", "low"],
      ["2. 동작", "엉덩이를 접어 몸통·뒤 다리가 바닥과 수평인 T자까지 내려가요. 덤벨은 정강이 중간까지!", "peak"],
      ["3. 마무리", "엉덩이와 허벅지 뒤 힘으로 천천히 일어나요.", "hold"],
    ],
  },
  {
    id: "dumbbell-reverse-lunge",
    name: "덤벨 리버스 런지 (덤벨 들고 뒤로 내딛기)",
    shortName: "덤벨 리버스 런지",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "덤벨 (한 손에 하나씩)",
    difficulty: 2,
    howTo: [
      "양손에 덤벨을 들고 두 발을 골반 너비로 서서 가슴을 펴요. 시선은 정면, 어깨는 뒤·아래로 누르고 팔은 몸 옆에 내려요.",
      "한 발을 뒤로 크게 내디뎌 뒷발 앞부분만 바닥에 대고, 상체를 세운 채 앞무릎·뒷무릎이 모두 90도가 될 때까지 내려가요. 앞정강이는 세로, 뒷무릎은 바닥 2cm 위에서 1초 멈춰요.",
      "앞발 전체와 뒤꿈치로 바닥을 밀어 일어나며 뒷발을 앞으로 끌어와 두 발을 모아요. 1초 서서 균형을 잡은 뒤 다시 뒤로 내디뎌요(또는 반대쪽도 반복해요).",
    ],
    checkpoint: "내려갔을 때 앞정강이는 거의 세로, 앞무릎은 발끝 방향, 뒷무릎은 바닥 2cm 위까지 내려가요. 일어나면 두 발을 완전히 모아요. 앞발 뒤꿈치가 바닥에 붙은 채 앞허벅지·엉덩이에 힘이 들어가면 OK!",
    mistake: "몸을 앞으로 푹 숙이거나 앞발 뒤꿈치가 들리는 것, 뒷무릎이 바닥에 쾅 부딪히거나 뒷발로 밀어 일어나는 것, 두 발을 모으지 않고 대충 끝내는 것.",
    homeAlternative: "덤벨이 없으면 맨몸으로, 균형이 어려우면 벽을 한 손으로 잡고 해 보세요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 60 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 60 },
      peak: { sets: 3, reps: "10회(좌우)", restSec: 60 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "양손에 덤벨을 들고 한 발을 뒤로 내디뎌요.", "low"],
      ["2. 동작", "앞·뒤 무릎 90도로 깊게 내려가 뒷무릎을 바닥 2cm 위에서 1초 멈춰요.", "peak"],
      ["3. 마무리", "앞발로 밀어 일어나 두 발을 완전히 모았다가 다시 내디뎌요.", "hold"],
    ],
  },
  {
    id: "dumbbell-step-up",
    name: "덤벨 스텝업 (박스 위로 올라서기)",
    shortName: "덤벨 스텝업",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "덤벨 (한 손에 하나씩) · 박스(계단)",
    difficulty: 2,
    howTo: [
      "박스(무릎 높이 정도) 앞에 서서 양손에 덤벨을 들고 어깨를 뒤·아래로 누른 채 팔을 몸 옆에 내려요.",
      "한 발을 박스 위에 발 전체로 올리고, 앞발 뒤꿈치로 박스를 꾹 눌러 몸을 수직으로 올려 박스 위에 두 발을 나란히 디뎌요. 그대로 무릎과 고관절을 끝까지 완전히 펴고 엉덩이를 조여 1초 서요.",
      "무릎을 굽혀 반대 발부터 천천히 박스 아래로 내려와요. 한쪽이 끝나면 반대쪽도 반복해요.",
    ],
    checkpoint: "올라간 뒤 다리를 반쯤 굽힌 채 멈추지 말고 무릎과 고관절을 끝까지 완전히 펴고 엉덩이를 조여요. 박스 위 발에 체중만 싣고 반대 발로 차며 뛰지 마세요!",
    mistake: "반대 발로 바닥을 차며 뛰어오르거나 몸을 앞으로 숙여 버티는 것, 다리를 끝까지 펴지 않고 내려오는 것, 내려올 때 쿵 떨어뜨리는 것.",
    homeAlternative: "박스가 없으면 계단이나 두꺼운 책을 쓰고, 어려우면 덤벨 없이 맨몸으로 해 보세요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 60 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 60 },
      peak: { sets: 3, reps: "10회(좌우)", restSec: 60 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "박스 앞에 서서 한 발을 박스 위에 올리고 양손에 덤벨을 들어요.", "low"],
      ["2. 동작", "박스 위 발뒤꿈치로 밀어 무릎·고관절을 끝까지 펴고 엉덩이를 조여요!", "peak"],
      ["3. 마무리", "올라온 발로 버티며 반대 발부터 천천히 내려와요.", "hold"],
    ],
  },
  {
    id: "dumbbell-split-squat",
    name: "덤벨 스플릿 스쿼트 (앞뒤로 서서 덤벨 들고 앉기)",
    shortName: "덤벨 스플릿 스쿼트",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이 · 한쪽 다리 안정",
    targetMuscleLabel: "앞허벅지 · 엉덩이 (한쪽 다리 안정)",
    equipment: "덤벨 (한 손에 하나씩)",
    difficulty: 2,
    howTo: [
      "한 발을 앞에, 반대 발을 뒤에 두고 앞뒤로 넓게 서요. 양손에 덤벨을 들고 뒷발 뒤꿈치는 살짝 들어 앞부분으로만 균형을 잡아요.",
      "상체를 곧게 세우고 골반을 정면으로 둔 채 두 무릎을 굽혀 수직으로 내려가요. 앞무릎은 발목 위에서 90도, 뒷무릎은 바닥 가까이까지.",
      "앞발 전체와 뒤꿈치로 바닥을 밀며 올라와요. 한쪽이 끝나면 반대쪽도 반복해요.",
    ],
    checkpoint: "뒤꿈치는 살짝 들고 뒷발은 균형만 잡아 주세요. 앞무릎이 발끝 방향을 보며 발목 위에 있고, 앞다리 엉덩이·허벅지에 힘이 몰리면 OK!",
    mistake: "앞무릎이 안쪽으로 무너지거나 발끝보다 훨씬 앞으로 나가는 것, 상체가 앞으로 푹 숙여지는 것.",
    homeAlternative: "덤벨이 부담되면 맨몸으로, 균형이 어려우면 벽을 잡고 해 보세요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 60 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 60 },
      peak: { sets: 3, reps: "10회(좌우)", restSec: 60 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "한 발 앞, 한 발 뒤로 서서 양손에 덤벨을 들어요.", "low"],
      ["2. 동작", "상체를 세운 채 뒷무릎을 바닥 가까이 내리고 앞무릎은 발목 위에 둬요.", "peak"],
      ["3. 마무리", "앞발 뒤꿈치로 바닥을 밀며 올라와요.", "hold"],
    ],
  },
  {
    id: "barbell-back-squat",
    name: "바벨 백 스쿼트 (어깨에 바벨 얹고 앉기)",
    shortName: "바벨 백 스쿼트",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이 · 허리",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "바벨 · 스쿼트 랙",
    difficulty: 3,
    howTo: [
      "스쿼트 랙 안에서 바벨을 목뼈가 아닌 승모근 위(어깨 뒤쪽)에 얹고, 손목을 곧게 세워 양손으로 바벨보다 약간 넓게 잡아요. 가슴을 들고 숨을 마신 뒤 배에 힘을 꽉 주세요.",
      "엉덩이를 뒤·아래로 앉히며 무릎을 굽혀, 엉덩이 접힌 주름이 무릎 높이보다 낮아질 때까지 내려가요. 무릎은 발끝과 같은 방향(살짝 바깥)을 보고 등은 곧게 유지해요.",
      "발바닥 전체와 뒤꿈치로 바닥을 밀며 숨을 내쉬며 일어나요. 시선은 정면을 봐요.",
    ],
    checkpoint: "가슴을 들고 배에 힘을 준 채 무릎이 발끝 방향과 같게 하세요. 엉덩이 접힌 주름이 무릎 높이 이하로 내려가고 발바닥 전체가 바닥에 붙으면 OK!",
    mistake: "허리가 둥글게 말리거나 뒤꿈치가 들리는 것, 무릎이 안쪽으로 모이거나 바벨이 목을 누르는 것. 무게 욕심을 내지 마세요.",
    homeAlternative: "바벨이 없으면 덤벨을 가슴 앞에 안고 하는 고블릿 스쿼트로 대신해요.",
    specs: {
      base: { sets: 3, reps: "6회", restSec: 90 },
      build: { sets: 3, reps: "8회", restSec: 90 },
      peak: { sets: 4, reps: "8회", restSec: 90 },
      taper: { sets: 2, reps: "6회", restSec: 90 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "바벨을 어깨에 얹고 가슴을 든 채 서요.", "low"],
      ["2. 동작", "엉덩이 주름이 무릎 높이 아래로 내려가고 무릎은 발끝 방향을 봐요.", "peak"],
      ["3. 마무리", "발바닥 전체로 바닥을 밀며 가슴을 들고 일어나요.", "hold"],
    ],
  },
  {
    id: "barbell-hip-thrust",
    name: "바벨 힙 쓰러스트 (벤치에 기대어 엉덩이 밀기)",
    shortName: "바벨 힙 쓰러스트",
    category: "lower",
    bodyPart: "엉덩이 · 허벅지 뒤",
    targetMuscleLabel: "엉덩이 · 허벅지 뒤쪽",
    equipment: "바벨 · 벤치",
    difficulty: 3,
    howTo: [
      "견갑골 아래쪽(날개뼈 하단)만 벤치 가장자리에 기대고, 무릎을 굽혀 발 어깨너비로 발바닥을 바닥에 붙여요. 패드를 끼운 바벨을 골반 접힌 곳에 얹고 양손으로 잡아 고정해요.",
      "턱을 살짝 당겨 목을 중립으로 두고, 발뒤꿈치로 바닥을 밀며 엉덩이를 조여 골반을 들어 올려요. 정점에서 어깨·골반·무릎이 일직선, 정강이는 바닥과 수직이 돼요.",
      "허리를 꺾지 말고 엉덩이에 힘을 준 채 1초 멈췄다가, 엉덩이가 바닥에 닿기 직전까지 천천히 내려요.",
    ],
    checkpoint: "견갑골 하단만 벤치에 대고 턱을 당긴 채, 정점에서 어깨·골반·무릎이 일직선이고 정강이가 수직인지 확인하세요. 허리 대신 엉덩이에 강하게 힘이 들어가야 OK!",
    mistake: "배에 힘을 빼고 허리를 과하게 꺾어 올리는 것, 무릎이 안쪽으로 모이거나 발뒤꿈치가 들리는 것.",
    homeAlternative: "바벨이 부담되면 맨몸 또는 한발 힙쓰러스트로 먼저 자세를 익혀요.",
    specs: {
      base: { sets: 2, reps: "8회", restSec: 60 },
      build: { sets: 3, reps: "10회", restSec: 60 },
      peak: { sets: 3, reps: "12회", restSec: 60 },
      taper: { sets: 2, reps: "8회", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "견갑골 하단을 벤치에 대고 바벨을 골반 접힌 곳에 얹어요.", "low"],
      ["2. 동작", "발뒤꿈치로 밀어 골반을 들어 어깨·골반·무릎 일직선을 만들어요.", "peak"],
      ["3. 마무리", "허리를 꺾지 않고 천천히 골반을 내려요.", "hold"],
    ],
  },
  {
    id: "kettlebell-swing",
    name: "케틀벨 스윙 (케틀벨 앞뒤로 흔들기)",
    shortName: "케틀벨 스윙",
    category: "lower",
    bodyPart: "엉덩이 · 허벅지 뒤 · 코어",
    targetMuscleLabel: "엉덩이 · 허벅지 뒤쪽",
    equipment: "케틀벨",
    difficulty: 3,
    howTo: [
      "케틀벨을 양손으로 잡고 두 발을 어깨너비로 벌려, 무릎을 15~20도만 살짝 굽힌 채 정강이를 거의 세로로 세워요.",
      "스쿼트처럼 앉지 말고 엉덩이를 뒤로 깊게 접으며 케틀벨을 무릎 사이로 뒤(허벅지 뒤쪽)로 크게 보내요. 팔은 길게 늘어뜨리고 등을 곧게!",
      "엉덩이를 힘차게 앞으로 스냅하며 케틀벨을 팔을 편 채 크게 가슴·어깨 높이까지 올려요. 팔로 들지 말고 엉덩이 힘으로, 정점에서 몸이 일직선이 되게 서고 허리를 꺾지 않아요.",
    ],
    checkpoint: "무게는 엉덩이와 허벅지 뒤 스냅으로 크게 올려요. 팔은 굽히지 않고 길게, 케틀벨은 가슴·어깨 높이까지 크게 올라갔다가 뒤로 깊게 내려가면 OK!",
    mistake: "스쿼트처럼 무릎을 깊게 굽히는 것, 팔로 어깨 높이 이상 끌어올리거나 정점에서 허리를 젖히는 것, 어깨를 으쓱하는 것, 살짝만 흔드는 작은 동작.",
    homeAlternative: "케틀벨이 없으면 덤벨 두 개를 세워 잡고, 어려우면 엉덩이 접기 연습부터 해 보세요.",
    specs: {
      base: { sets: 2, reps: "12회", restSec: 45 },
      build: { sets: 3, reps: "15회", restSec: 45 },
      peak: { sets: 3, reps: "15회", restSec: 45 },
      taper: { sets: 2, reps: "10회", restSec: 45 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "엉덩이를 뒤로 깊게 접고 케틀벨을 무릎 사이 뒤로 보내요. (스쿼트 아님!)", "low"],
      ["2. 동작", "엉덩이 스냅으로 케틀벨을 가슴·어깨 높이까지 크게 올려요. 팔은 길게!", "peak"],
      ["3. 마무리", "케틀벨이 내려오는 흐름에 맞춰 엉덩이를 뒤로 접어요.", "hold"],
    ],
  },
  {
    id: "kettlebell-sumo-squat",
    name: "케틀벨 스모 스쿼트 (다리 넓게 벌려 앉기)",
    shortName: "케틀벨 스모 스쿼트",
    category: "lower",
    bodyPart: "엉덩이 · 허벅지 안쪽 · 무릎",
    targetMuscleLabel: "엉덩이 · 허벅지 안쪽",
    equipment: "케틀벨",
    difficulty: 2,
    howTo: [
      "두 발을 어깨 1.5배 너비로 벌리고 발끝을 30~45도 바깥으로 돌려 서요. 케틀벨을 양손으로 잡아 다리 사이에 수직으로 늘어뜨려요.",
      "가슴을 세우고 무릎이 발끝 방향(바깥)을 보게 하며, 엉덩이를 아래로 내려 허벅지가 바닥과 수평 이하가 될 때까지 앉아요.",
      "발바닥 전체와 뒤꿈치로 바닥을 밀며 일어나요.",
    ],
    checkpoint: "무릎이 안쪽으로 모이지 않고 발끝 방향을 유지하세요. 허벅지가 수평 이하까지 내려가고 케틀벨이 다리 사이에 수직으로 걸리면 OK!",
    mistake: "등을 앞으로 숙이거나 케틀벨을 놓아 버리는 것, 무릎이 안쪽으로 모이거나 뒤꿈치가 들리는 것.",
    homeAlternative: "케틀벨이 없으면 덤벨 하나를 두 손으로 세워 잡고 해 보세요.",
    specs: {
      base: { sets: 2, reps: "10회", restSec: 60 },
      build: { sets: 3, reps: "12회", restSec: 60 },
      peak: { sets: 3, reps: "12회", restSec: 60 },
      taper: { sets: 2, reps: "8회", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "어깨 1.5배 넓이로 발끝 45도 바깥, 케틀벨을 다리 사이에 들어요.", "low"],
      ["2. 동작", "무릎이 발끝 방향을 보게 하며 허벅지 수평 이하까지 앉아요.", "peak"],
      ["3. 마무리", "발바닥 전체와 뒤꿈치로 밀며 일어나요.", "hold"],
    ],
  },
  {
    id: "leg-press",
    name: "레그 프레스 (머신에 앉아 다리로 밀기)",
    shortName: "레그 프레스",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "레그 프레스 머신",
    difficulty: 2,
    howTo: [
      "레그 프레스 머신에 앉아 머리·등·엉덩이·허리를 패드에 빈틈없이 붙이고, 발을 어깨너비로 발판 위쪽(높은 위치)에 발바닥 전체를 올려요. 손잡이를 가볍게 잡아요.",
      "복부에 힘을 준 채 무릎을 깊게 굽혀 발판을 가슴 쪽으로 천천히 내려요. 무릎이 90도를 넘어 깊게 접히면서 내려오는 동안 내 발이 무릎보다 위에 있게 되고, 엉덩이·허리가 패드에서 뜨기 시작하면 그 전에 멈춰요.",
      "발바닥 전체와 뒤꿈치로 발판을 밀며 다리를 펴요. 무릎을 끝까지 쭉 펴서 잠그지 말고 살짝 굽힌 채 멈춰요.",
    ],
    checkpoint: "내릴 때 발이 무릎보다 위에 있도록 발을 발판 위쪽에 두고 무릎을 90도 이상 깊게 굽혀요. 엉덩이·허리가 패드에 붙어 있고, 밀 때 무릎을 잠그지 않으면 OK!",
    mistake: "발을 발판 아래쪽에 두고 무릎만 살짝 굽히는 얕은 동작, 엉덩이와 허리가 들리거나 무릎을 쭉 잠그는 것, 무릎이 안쪽으로 모이는 것.",
    homeAlternative: "머신이 없으면 의자에 앉아 일어서기(스쿼트)나 덤벨 스쿼트로 대신해요.",
    specs: {
      base: { sets: 2, reps: "10회", restSec: 60 },
      build: { sets: 3, reps: "12회", restSec: 60 },
      peak: { sets: 3, reps: "12회", restSec: 60 },
      taper: { sets: 2, reps: "10회", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "발을 발판 위쪽에 높게 올리고 패드에 허리·엉덩이를 붙여요.", "low"],
      ["2. 동작", "무릎을 90도 이상 깊게 굽혀 내려요. 내려올 때 발이 무릎보다 위!", "peak"],
      ["3. 마무리", "발바닥 전체로 밀며 무릎을 잠그지 않고 펴요.", "hold"],
    ],
  },
  {
    id: "seated-leg-curl",
    name: "시티드 레그 컬 (머신에 앉아 다리 뒤로 접기)",
    shortName: "시티드 레그 컬",
    category: "lower",
    bodyPart: "허벅지 뒤 · 무릎",
    targetMuscleLabel: "허벅지 뒤쪽",
    equipment: "레그 컬 머신",
    difficulty: 2,
    howTo: [
      "레그 컬 머신에 앉아 등을 대고, 무릎 회전축과 무릎이 맞추어져 있게 좌석을 조절해요. 패드를 발목 뒤(종아리 아래)에 걸고 허벅지 고정 패드를 위에서 밀착시켜요.",
      "손잡이를 잡고 상체를 세운 채, 무릎을 굽혀 패드를 아래로·뒤로 누르며 발뒤꿈치를 엉덩이 쪽으로 천천히 당겨요. 무릎은 90도 이상(발뒤꿈치가 엉덩이에 가까워질 때까지) 깊게 굽혀요.",
      "허벅지 뒤에 힘을 주며 무릎이 거의 다 펴질 때까지 천천히 되돌아와요. 시작과 끝에서 무릎이 거의 완전히 펴진 상태까지 올라와요.",
    ],
    checkpoint: "되돌아올 때 무릎이 거의 완전히 펴질 때까지(다 펴지게) 올라와야 해요. 패드는 발목 뒤에 걸고, 엉덩이가 들리지 않고 허벅지 뒤에만 힘이 들어가면 OK!",
    mistake: "무게를 튕기듯 반동을 이용하거나 엉덩이가 들리는 것, 패드를 발 앞쪽으로 차는 것, 무릎을 다 펴지 않고 반쯤에서 돌아서는 것.",
    homeAlternative: "머신이 없으면 엎드려 무릎 굽혔다 펴기나 수건을 발로 당기는 대체법이 좋아요.",
    specs: {
      base: { sets: 2, reps: "10회", restSec: 45 },
      build: { sets: 3, reps: "12회", restSec: 45 },
      peak: { sets: 3, reps: "15회", restSec: 45 },
      taper: { sets: 2, reps: "10회", restSec: 45 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "머신에 앉아 발목 뒤에 패드를 걸고 무릎을 거의 다 편 상태로 시작해요.", "low"],
      ["2. 동작", "패드를 아래·뒤로 당겨 무릎을 90도 이상 깊게 굽혀요.", "peak"],
      ["3. 마무리", "천천히 무릎을 거의 다 펴질 때까지 되돌아와요.", "hold"],
    ],
  },

  /* ---------------- B. 발목 · 종아리 탄성 (6종) ---------------- */
  {
    id: "calf-raise-straight",
    name: "양발 카프레이즈 (서서 종아리 들기)",
    shortName: "양발 카프레이즈",
    category: "ankle",
    bodyPart: "종아리 · 아킬레스",
    targetMuscleLabel: "종아리 뒤쪽",
    equipment: "맨몸 (벽)",
    difficulty: 1,
    howTo: [
      "벽을 가볍게 짚고 두 발을 골반 너비로 서요.",
      "두 발 뒤꿈치를 높이 들어 올려 발가락으로 서요.",
      "3초에 걸쳐 천천히 발뒤꿈치를 내려요.",
    ],
    checkpoint: "올라갈 때 1초 멈췄다가 천천히 내려오세요. 종아리와 아킬레스가 뻐근해야 해요.",
    mistake: "발목이 바깥으로 꺾이거나, 내려올 때 쿵 하고 떨어뜨리는 것.",
    homeAlternative: "균형이 어려우면 벽에 두 손을 대고, 의자 등받이를 잡고 해도 좋아요.",
    specs: {
      base: { sets: 2, reps: "10회", restSec: 30 },
      build: { sets: 3, reps: "12회", restSec: 30 },
      peak: { sets: 3, reps: "15회", restSec: 30 },
      taper: { sets: 2, reps: "10회", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "벽을 가볍게 짚고 두 발을 골반 너비로 서요.", "low"],
      ["2. 동작", "발뒤꿈치를 높이 들어 발가락으로 서요. (종아리에 힘!)", "peak"],
      ["3. 마무리", "3초에 걸쳐 천천히 발뒤꿈치를 내려요.", "hold"],
    ],
  },
  {
    id: "calf-raise-bent",
    name: "계단 카프레이즈 (무릎 살짝 굽힌 종아리 들기)",
    shortName: "계단 카프레이즈",
    category: "ankle",
    bodyPart: "종아리 · 아킬레스",
    targetMuscleLabel: "종아리 안쪽",
    equipment: "맨몸 (계단 모서리)",
    difficulty: 2,
    howTo: [
      "계단(또는 스텝박스) 모서리에 발 앞부분(발가락·볼)만 걸치고 뒤꿈치는 계단 밖으로 나오게 서요. 무릎은 15~20도만 살짝 굽혀요. 필요하면 벽에 손을 가볍게 짚어요.",
      "무릎을 살짝 굽힌 그대로 발 앞부분으로 계단을 꾹 밀며 발뒤꿈치를 최대한 높이 들어 올려요(발가락 끝으로 서는 느낌). 정점에서 1초 멈춰요.",
      "발뒤꿈치를 계단 아래로 깊게 천천히 내려 종아리를 최대한 늘여요. 계단 모서리보다 뒤꿈치가 아래로 내려가요.",
    ],
    checkpoint: "뒤꿈치는 계단 아래까지 푹 내려가고, 올라갈 때는 발끝으로 최대한 높이 올라가요. 무릎은 살짝 굽힌 그대로 유지! 종아리 안쪽(아래쪽)이 뻐근하면 OK!",
    mistake: "계단 위에 발 전체를 올리거나 무릎을 깊게 굽혔다 펴며 반동을 주는 것, 뒤꿈치를 너무 세게 떨어뜨리는 것.",
    homeAlternative: "계단이 없으면 두꺼운 책 위에서 발 앞부분만 걸쳐 해 보세요.",
    specs: {
      base: { sets: 2, reps: "8회", restSec: 30 },
      build: { sets: 2, reps: "10회", restSec: 30 },
      peak: { sets: 3, reps: "12회", restSec: 30 },
      taper: { sets: 1, reps: "8회", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "계단 모서리에 발 앞부분만 걸치고 뒤꿈치를 계단 아래로 깊게 내려요.", "low"],
      ["2. 동작", "무릎을 살짝 굽힌 채 발가락으로 서서 뒤꿈치를 최대한 높이 들어요!", "peak"],
      ["3. 마무리", "뒤꿈치를 계단 아래로 천천히 내려 종아리를 길게 늘여요.", "hold"],
    ],
  },
  {
    id: "single-leg-calf-raise",
    name: "한 발 카프레이즈",
    shortName: "한 발 카프레이즈",
    category: "ankle",
    bodyPart: "종아리 · 발목 안정",
    targetMuscleLabel: "종아리 뒤쪽",
    equipment: "맨몸 (벽)",
    difficulty: 2,
    howTo: [
      "계단(또는 스텝박스) 모서리에 한 발(오른발) 앞부분만 걸치고 뒤꿈치는 계단 밖으로 나오게 서요. 반대쪽 무릎은 살짝 굽혀 뒤로 들어 올리고, 벽을 한 손으로 가볍게 짚어요.",
      "서 있는 발 앞부분으로 계단을 꾹 밀며 뒤꿈치를 최대한 높이 들어 올려요(발가락 끝으로 서는 느낌). 정점에서 1초 멈춰요.",
      "발뒤꿈치를 계단 아래로 깊게 천천히 내려 종아리를 최대한 늘여요. 한쪽씩 10회.",
    ],
    checkpoint: "서 있는 발 뒤꿈치가 계단 모서리보다 아래로 푹 내려갔다가 발끝으로 최대한 높이 올라가요. 들어 올린 반대쪽 발은 허벅지 뒤에 두고, 종아리가 타는 느낌이 들면 OK!",
    mistake: "몸을 벽 쪽으로 기대며 체중을 싣는 것, 평평한 바닥에서 발뒤꿈치만 살짝 드는 것, 발목이 흔들리는 것.",
    homeAlternative: "한 발로 버티기 어려우면 양발 카프레이즈를 더 해 주세요.",
    specs: {
      base: { sets: 2, reps: "6회(좌우)", restSec: 30 },
      build: { sets: 2, reps: "8회(좌우)", restSec: 30 },
      peak: { sets: 3, reps: "10회(좌우)", restSec: 30 },
      taper: { sets: 1, reps: "6회(좌우)", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "계단 모서리에 한 발 앞부분만 걸치고 반대 발은 뒤로 들어요.", "low"],
      ["2. 동작", "서 있는 발 뒤꿈치를 최대한 높이 들어요. (종아리에 힘!)", "peak"],
      ["3. 마무리", "뒤꿈치를 계단 아래로 깊게 내려 종아리를 늘여요.", "hold"],
    ],
  },
  {
    id: "seated-calf-raise",
    name: "시티드 카프레이즈 (앉아서 종아리 들기)",
    shortName: "시티드 카프레이즈",
    category: "ankle",
    bodyPart: "종아리 · 발목 안정",
    targetMuscleLabel: "종아리 안쪽",
    equipment: "맨몸 (의자·스텝박스)",
    difficulty: 1,
    howTo: [
      "의자에 앉아 무릎을 90도로 굽히고, 발 앞부분(발가락·볼)만 앞에 놓은 스텝박스 모서리(의자 가까운 쪽)에 걸쳐요. 뒤꿈치는 박스 아래로 내려가게 둬요.",
      "발 앞부분으로 스텝박스를 꾹 누르며 발뒤꿈치를 최대한 높이 들어 올려요(무릎도 살짝 올라와요). 1초 멈춰요.",
      "2초에 걸쳐 발뒤꿈치를 박스 아래로 천천히 내려 종아리 안쪽을 늘여요. 끝까지 내렸다가 다시 올려요.",
    ],
    checkpoint: "발 앞부분은 스텝박스 위에, 뒤꿈치는 박스 아래까지 내려갔다가 최대한 높이 올라가요. 발 앞부분으로 박스를 꾹 누른 채 종아리 안쪽이 뻐근하면 OK!",
    mistake: "박스 없이 평평한 바닥에서 발뒤꿈치만 들거나, 무릎으로 몸을 앞뒤로 흔들거나, 뒤꿈치를 쿵 하고 떨어뜨리는 것.",
    homeAlternative: "스텝박스가 없으면 의자 앞에 두꺼운 책을 놓고 발 앞부분만 걸쳐 해 보세요.",
    specs: {
      base: { sets: 2, reps: "12회", restSec: 45 },
      build: { sets: 3, reps: "15회", restSec: 45 },
      peak: { sets: 3, reps: "15회", restSec: 45 },
      taper: { sets: 1, reps: "10회", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "의자에 앉아 발 앞부분만 스텝박스 모서리에 걸치고 뒤꿈치를 아래로 내려요.", "low"],
      ["2. 동작", "발 앞부분으로 박스를 꾹 눌러 뒤꿈치를 높이 들어 올려요!", "peak"],
      ["3. 마무리", "2초에 걸쳐 발뒤꿈치를 박스 아래로 천천히 내려요.", "hold"],
    ],
  },
  {
    id: "towel-toe-curl",
    name: "발가락 수건 집기",
    shortName: "수건 집기",
    category: "ankle",
    bodyPart: "발바닥 · 발가락",
    targetMuscleLabel: "발바닥 아치",
    equipment: "수건 (맨발)",
    difficulty: 1,
    howTo: [
      "의자에 앉아 수건을 바닥에 펴고, 한쪽 발을 그 위에 올려요.",
      "발가락만 구부려 수건을 꼬깃꼬깃 집으며 발 쪽으로 당겨요.",
      "다 집었으면 다시 펴 주고 반대 발도 반복해요.",
    ],
    checkpoint: "발뒤꿈치는 바닥에 붙인 채 발가락으로만 수건을 집어요. 발바닥 아치가 뻐근하면 잘한 거예요!",
    mistake: "발 전체로 수건을 긁어 당기는 것. 발가락만 사용해요.",
    homeAlternative: "수건이 없으면 바닥에 놓은 양말·휴지라도 좋아요.",
    specs: same({ sets: 2, reps: "10회", restSec: 20 }),
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "의자에 앉아 수건 위에 한쪽 발을 올려요.", "low"],
      ["2. 동작", "발가락만 구부려 수건을 꼬깃꼬깃 집어 당겨요.", "peak"],
    ],
  },
  {
    id: "pogo-hop",
    name: "포고 점프 (발목 탄성으로 제자리 통통)",
    shortName: "포고 점프",
    category: "ankle",
    bodyPart: "종아리 · 발바닥",
    targetMuscleLabel: "종아리 · 발바닥",
    equipment: "맨몸",
    difficulty: 3,
    howTo: [
      "두 발을 살짝 벌리고 서서 무릎을 거의 편 채(아주 살짝만 굽혀) 힙(엉덩이)과 배에 힘을 주고 몸을 곧게 세워요. 무릎은 스프링처럼 쓰지 않아요.",
      "공중에서 두 발끝을 정강이 쪽으로 당기고(발목을 접고), 지면을 발 앞부분으로 아주 짧게 톡 차고 튀어 올라요. 무릎은 거의 펴진 그대로!",
      "다시 공중에서 발끝을 당겨요. 이 '공중에서 발끝 당기기 → 짧게 톡 차기 → 튀어오르기'를 반복해요.",
    ],
    checkpoint: "무릎 반동 없이 발목 탄성만으로! 공중에서 발끝을 정강이 쪽으로 뚜렷하게 당기고, 땅에 닿는 순간은 아주 짧게 톡. 힙과 코어에 힘을 주고 몸이 곧게 선 채면 OK!",
    mistake: "무릎을 굽혔다 펴며 푹푹 뛰는 것, 뒤꿈치로 쾅 내려앉거나 높이 점프하는 것, 발끝을 당기지 않고 축 늘어뜨리는 것.",
    homeAlternative: "발목이 약하면 제자리 걷기 또는 양발 카프레이즈로 대체하세요.",
    specs: {
      base: { sets: 2, reps: "10회", restSec: 30 },
      build: { sets: 2, reps: "12회", restSec: 30 },
      peak: { sets: 3, reps: "15회", restSec: 30 },
      taper: { sets: 1, reps: "8회", restSec: 30 },
    },
    highLoad: true,
    jump: true,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "무릎을 거의 편 채 힙과 배에 힘을 주고 곧게 서요.", "low"],
      ["2. 동작", "공중에서 발끝을 정강이 쪽으로 당기고 지면을 짧게 톡 차요!", "peak"],
      ["3. 마무리", "다시 공중에서 발끝을 당겨요. 무릎 반동 없이 발목 탄성만!", "hold"],
    ],
  },

  /* ---------------- B-2. 웨이트 발목·종아리 (추가 1종) ---------------- */
  {
    id: "weighted-seated-calf-raise",
    name: "중량 시티드 카프레이즈 (무릎 위에 덤벨 얹고 종아리 들기)",
    shortName: "중량 시티드 카프레이즈",
    category: "ankle",
    bodyPart: "종아리 · 발목",
    targetMuscleLabel: "종아리 안쪽",
    equipment: "덤벨 (무릎 위) · 의자 · 스텝박스",
    difficulty: 2,
    howTo: [
      "의자에 앉아 등을 세우고 무릎을 90도로 굽혀요. 발 앞부분(발가락·볼)만 의자 앞 스텝박스 모서리에 걸치고 뒤꿈치는 박스 아래로 나오게 둬요. 덤벨을 허벅지 위 무릎 가까이에 얹고 양손으로 잡아 고정해요.",
      "덤벨을 허벅지로 받친 채 발 앞부분을 꾹 밀어 발뒤꿈치를 최대한 높이 들어 올려요(무릎과 덤벨이 함께 올라가요). 정점에서 1초 멈춰요.",
      "2초에 걸쳐 발뒤꿈치를 박스 아래로 천천히 내려 종아리 안쪽을 늘여요.",
    ],
    checkpoint: "발 앞부분은 스텝박스 위에, 뒤꿈치는 박스 아래까지 내려갔다가 최대한 높이 올라가요. 덤벨이 굴러떨어지지 않게 양손으로 받치고, 허벅지·무릎으로 덤벨을 밀어 올리면 OK!",
    mistake: "몸을 앞뒤로 흔들거나 뒤꿈치를 쿵 떨어뜨리는 것, 팔로만 덤벨을 들어 올리는 것, 박스 없이 평평한 바닥에서 하는 것.",
    homeAlternative: "덤벨이 없으면 책이나 물병을 무릎 위에 얹고 해 보세요.",
    specs: {
      base: { sets: 2, reps: "12회", restSec: 45 },
      build: { sets: 3, reps: "15회", restSec: 45 },
      peak: { sets: 3, reps: "15회", restSec: 45 },
      taper: { sets: 2, reps: "10회", restSec: 45 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "무릎 90도로 앉아 발 앞부분만 스텝박스에 걸치고 덤벨을 허벅지에 얹어요.", "low"],
      ["2. 동작", "발뒤꿈치를 최대한 높이 들어 올려 허벅지와 덤벨을 함께 올려요.", "peak"],
      ["3. 마무리", "2초에 걸쳐 발뒤꿈치를 박스 아래로 천천히 내려요.", "hold"],
    ],
  },

  /* ---------------- C. 코어 · 골반 안정 (6종) ---------------- */
  {
    id: "dead-bug",
    name: "데드버그 (누워서 팔다리 번갈아 뻗기)",
    shortName: "데드버그",
    category: "core",
    bodyPart: "배 · 허리",
    targetMuscleLabel: "아랫배 코어",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "등을 대고 누워 팔을 천장으로 뻗고, 두 무릎을 90도로 들어 올려요. 허벅지는 세로, 정강이는 바닥과 수평(테이블탑)이 되게 해요. 발끝이 무릎과 같은 높이에 있어요.",
      "허리를 바닥에 완전히 붙이고 아랫배에 힘을 준 채, 오른팔은 머리 쪽으로, 왼다리는 쭉 펴서 바닥 쪽으로 천천히 뻗어요. 허리가 바닥에서 뜨지 않게 하세요.",
      "원래 자리로 돌아오고, 반대쪽(왼팔·오른다리)도 똑같이 반복해요.",
    ],
    checkpoint: "허리와 바닥 사이에 틈이 생기지 않게 배에 힘을 주세요. 시작 자세에서 발끝이 무릎 높이만큼 들리고, 뻗는 동안에도 허리가 뜨지 않으면 OK!",
    mistake: "허리가 바닥에서 떠오르거나 숨을 참는 것, 다리를 펴지 않고 굽힌 채 내리는 것, 발을 처음부터 바닥에 두는 것.",
    homeAlternative: "팔다리를 완전히 펴기 힘들면 무릎을 굽힌 채 발만 살짝 내려놓고 해 보세요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "12회(좌우)", restSec: 45 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "등을 대고 누워 팔은 천장, 무릎 90도 테이블탑 자세(발끝=무릎 높이)로 들어요.", "low"],
      ["2. 동작", "허리를 바닥에 붙인 채 오른팔·왼다리를 길게 뻗어요.", "peak"],
      ["3. 마무리", "반대쪽 팔·다리도 번갈아 뻗어요. (배에 힘 유지!)", "hold"],
    ],
  },
  {
    id: "side-plank",
    name: "사이드 플랭크 (옆으로 버티기)",
    shortName: "사이드 플랭크",
    category: "core",
    bodyPart: "옆구리 · 골반",
    targetMuscleLabel: "옆구리 · 엉덩이 옆쪽",
    equipment: "맨몸 (매트)",
    difficulty: 2,
    howTo: [
      "옆으로 누워 팔꿈치를 어깨 아래에 두고 무릎을 살짝 굽혀요.",
      "엉덩이를 들어 올려 머리부터 발끝까지 일직선을 만들어요.",
      "그 자세로 버티다가 천천히 엉덩이를 내려요. 반대쪽도 반복해요.",
    ],
    checkpoint: "엉덩이가 뒤로 빠지지 않게 몸을 곧게! 옆구리와 엉덩이 옆쪽이 뻐근해야 해요.",
    mistake: "어깨가 무너지거나 목이 아래로 떨어지는 것.",
    homeAlternative: "무릎을 바닥에 대고(무릎 대고 사이드 플랭크) 버텨도 충분한 효과가 있어요.",
    specs: {
      base: { sets: 2, reps: "15초(좌우)", restSec: 30 },
      build: { sets: 3, reps: "20초(좌우)", restSec: 30 },
      peak: { sets: 3, reps: "30초(좌우)", restSec: 30 },
      taper: { sets: 2, reps: "15초(좌우)", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "옆으로 누워 팔꿈치를 어깨 아래에 두고 무릎을 굽혀요.", "low"],
      ["2. 동작", "엉덩이를 들어 머리부터 발끝까지 일직선을 만들어요.", "peak"],
      ["3. 마무리", "천천히 엉덩이를 내려 처음 자세로 돌아와요.", "hold"],
    ],
  },
  {
    id: "bird-dog",
    name: "버드독 (네발기기에서 팔다리 뻗기)",
    shortName: "버드독",
    category: "core",
    bodyPart: "허리 · 코어 · 엉덩이",
    targetMuscleLabel: "아랫배 코어 · 엉덩이",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "손과 무릎을 바닥에 대고 네발로 엎드려요. 등은 평평하게!",
      "오른팔을 앞으로, 왼다리를 뒤로 길게 뻗어 몸통과 일직선을 만들어요.",
      "원래 자세로 돌아오고, 반대쪽(왼팔·오른다리)도 반복해요.",
    ],
    checkpoint: "허리가 흔들리지 않게 배에 힘주고, 손끝·발끝을 멀리 뻗는 느낌으로! 엉덩이와 아랫배가 뻐근해요.",
    mistake: "다리를 너무 높이 들어 허리가 꺾이는 것. 엉덩이 높이면 충분해요.",
    homeAlternative: "매트가 없으면 수건을 깔고, 무릎을 댄 채 팔만 앞으로 뻗어도 좋아요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "12회(좌우)", restSec: 45 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "손과 무릎을 바닥에 대고 등은 평평하게 엎드려요.", "low"],
      ["2. 동작", "오른팔과 왼다리를 길게 뻗어 일직선을 만들어요.", "peak"],
      ["3. 마무리", "반대쪽 팔·다리도 번갈아 뻗어요. (허리는 흔들리지 않게)", "peak"],
    ],
  },
  {
    id: "plank",
    name: "플랭크 (팔꿈치로 바닥 버티기)",
    shortName: "플랭크",
    category: "core",
    bodyPart: "배 · 어깨",
    targetMuscleLabel: "아랫배 코어 · 어깨",
    equipment: "맨몸 (매트)",
    difficulty: 2,
    howTo: [
      "매트에 무릎과 팔꿈치를 대고 엎드려요. 팔꿈치는 어깨 바로 아래!",
      "한 발씩 뒤로 뻗어 머리부터 발끝까지 일직선을 만들어요.",
      "배에 힘을 주고 버텨요. 엉덩이가 올라가거나 내려가지 않게!",
    ],
    checkpoint: "배를 살짝 당겨 허리를 평평하게! 어깨로 바닥을 밀어내는 느낌으로 버텨요.",
    mistake: "엉덩이가 하늘로 올라가거나 허리가 쳐지는 것.",
    homeAlternative: "무릎을 바닥에 댄 '무릎 플랭크'로 20초부터 시작해도 충분해요.",
    specs: {
      base: { sets: 2, reps: "20초", restSec: 45 },
      build: { sets: 3, reps: "30초", restSec: 45 },
      peak: { sets: 3, reps: "45초", restSec: 45 },
      taper: { sets: 2, reps: "20초", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "매트에 무릎과 팔꿈치를 대고 엎드려요. 팔꿈치는 어깨 아래!", "low"],
      ["2. 동작", "한 발씩 뒤로 뻗어 머리부터 발끝까지 일직선으로 버텨요.", "peak"],
    ],
  },
  {
    id: "clamshell",
    name: "클램쉘 (옆으로 누워 조개 열기)",
    shortName: "클램쉘",
    category: "core",
    bodyPart: "엉덩이 옆 · 골반",
    targetMuscleLabel: "엉덩이 옆쪽",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "옆으로 누워 무릎을 90도 굽히고 발을 나란히 붙여요. 머리는 아래팔 위에 올려요.",
      "발은 붙인 채 위쪽 무릎만 조개처럼 위로 열어요.",
      "천천히 무릎을 내려요. 반대쪽도 반복해요.",
    ],
    checkpoint: "골반이 뒤로 굴러가지 않게 옆구리로 바닥을 누르세요. 엉덩이 옆쪽이 뻐근하면 잘한 거예요!",
    mistake: "발이 떨어지거나 몸이 뒤로 넘어가는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고, 벽에 등(허리)을 대고 서서 해도 좋아요.",
    specs: {
      base: { sets: 2, reps: "10회(좌우)", restSec: 30 },
      build: { sets: 3, reps: "12회(좌우)", restSec: 30 },
      peak: { sets: 3, reps: "15회(좌우)", restSec: 30 },
      taper: { sets: 2, reps: "10회(좌우)", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "옆으로 누워 무릎 90도, 발을 붙여요.", "low"],
      ["2. 동작", "발은 붙인 채 위쪽 무릎만 조개처럼 열어요.", "peak"],
    ],
  },
  {
    id: "shoulder-tap-plank",
    name: "플랭크 어깨 터치",
    shortName: "어깨 터치",
    category: "core",
    bodyPart: "배 · 어깨 · 옆구리",
    targetMuscleLabel: "아랫배 코어 · 옆구리",
    equipment: "맨몸 (매트)",
    difficulty: 2,
    howTo: [
      "손과 발끝을 바닥에 대고 팔을 편 상태의 플랭크 자세를 만들어요.",
      "엉덩이가 흔들리지 않게 한 손을 들어 반대쪽 어깨를 살짝 터치해요.",
      "손을 다시 바닥에 대고 반대쪽도 번갈아 해요.",
    ],
    checkpoint: "엉덩이가 좌우로 흔들리지 않게 배에 힘! 발을 살짝 벌리면 더 안정적이에요.",
    mistake: "엉덩이를 너무 높이 들거나 몸이 좌우로 크게 흔들리는 것.",
    homeAlternative: "무릎을 바닥에 댄 채 어깨 터치를 하면 훨씬 쉽게 할 수 있어요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "12회(좌우)", restSec: 45 },
      taper: { sets: 1, reps: "6회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "손과 발끝으로 플랭크 자세를 만들어요.", "low"],
      ["2. 동작", "엉덩이를 고정한 채 오른손으로 왼쪽 어깨를 터치해요.", "peak"],
      ["3. 마무리", "반대쪽 손도 번갈아 터치해요.", "peak"],
    ],
  },

  /* ---------------- C-2. 웨이트 코어·밸런스 (추가 3종) ---------------- */
  {
    id: "dumbbell-russian-twist",
    name: "덤벨 러시안 트위스트 (앉아서 몸통 좌우로 돌리기)",
    shortName: "러시안 트위스트",
    category: "core",
    bodyPart: "배 · 옆구리 · 허리",
    targetMuscleLabel: "옆구리 코어",
    equipment: "덤벨 (한 개) · 매트",
    difficulty: 2,
    howTo: [
      "매트에 앉아 무릎을 90도로 굽히고 발바닥을 바닥에 붙여요. 엉덩이로 앉아 상체를 뒤로 45도쯤 기울이고, 허리를 곧게 세워 가슴을 들어요.",
      "덤벨을 양손으로 잡고 가슴 앞에 모은 채, 골반과 무릎은 고정하고 갈비뼈·어깨(흉추)를 한쪽으로 돌려 덤벨을 엉덩이 옆으로 가져가요.",
      "허리를 구부려 덤벨을 바닥에 대지 말고, 중심을 거쳐 반대쪽으로도 같은 각도만큼 돌려요. 좌우로 번갈아 반복해요.",
    ],
    checkpoint: "팔로 휘두르지 말고 가슴과 갈비뼈를 돌려요. 상체 기울기 45도와 곧은 등을 유지하고, 골반과 무릎은 정면에 고정되면 OK! 숨을 참지 마세요.",
    mistake: "허리를 둥글게 말거나 옆으로 꺾으며 덤벨을 바닥까지 내리는 것, 팔만 좌우로 흔들거나 반동을 쓰는 것.",
    homeAlternative: "덤벨이 없으면 양손을 모아 깍지 끼고, 또는 물병을 잡고 해 보세요.",
    specs: {
      base: { sets: 2, reps: "10회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "12회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "15회(좌우)", restSec: 45 },
      taper: { sets: 2, reps: "10회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "무릎 90도, 발바닥 바닥, 상체 45도로 기울이고 덤벨을 가슴 앞에 들어요.", "low"],
      ["2. 동작", "골반은 고정한 채 흉추를 돌려 덤벨을 엉덩이 옆으로 가져가요. (옆구리!)", "peak"],
      ["3. 마무리", "허리를 곧게 유지한 채 반대쪽으로도 같은 만큼 돌려요.", "hold"],
    ],
  },
  {
    id: "cable-pallof-press",
    name: "케이블 팔로프 프레스 (옆으로 당기는 힘에 버티며 밀기)",
    shortName: "팔로프 프레스",
    category: "core",
    bodyPart: "배 · 옆구리 · 코어",
    targetMuscleLabel: "옆구리 코어",
    equipment: "케이블 머신",
    difficulty: 2,
    howTo: [
      "케이블 도르래를 가슴 높이(명치·중간가슴)에 맞춰요. 머신과 몸이 직각이 되게 옆으로 서서(머신이 몸 옆에 오게) 발을 어깨너비로 벌리고 무릎을 살짝 굽혀요.",
      "손잡이를 양손으로 가슴 한가운데(명치 앞)에 붙이고 갈비뼈를 골반 위에 수직으로 포갠 뒤 복부에 힘을 꽉 줘요.",
      "몸통이 케이블 쪽으로 돌아가지 않게 버티며, 두 팔을 가슴 앞으로 곧게 뻗어 1~2초 멈춰요. 그 다음 천천히 손잡이를 가슴으로 당겨요. 한쪽이 끝나면 반대쪽도 반복해요.",
    ],
    checkpoint: "도르래는 가슴 높이, 몸은 머신과 직각(옆으로 서기)! 손은 명치 앞에서 직선으로 앞으로 나가고, 어깨와 골반이 정면을 유지하면 OK!",
    mistake: "도르래를 어깨 위·아래로 옮기거나 머신을 정면으로 보는 것, 몸통을 케이블 쪽으로 비틀거나 옆으로 기우는 것, 숨을 참는 것.",
    homeAlternative: "케이블이 없으면 벽 옆에 서서 고무 밴드를 벽에 고정해 똑같이 밀어 보세요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "가슴 높이 케이블과 직각으로 서서 손잡이를 명치 앞에 붙여요.", "low"],
      ["2. 동작", "몸통은 정면으로 고정한 채 두 팔을 가슴 앞으로 곧게 밀어요.", "peak"],
      ["3. 마무리", "몸이 돌아가지 않게 버티며 손잡이를 가슴으로 천천히 당겨요.", "hold"],
    ],
  },
  {
    id: "dumbbell-farmer-carry",
    name: "덤벨 파머스 홀드·스텝 (양손에 덤벨 들고 걷기)",
    shortName: "파머스 캐리",
    category: "core",
    bodyPart: "코어 · 등 · 악력",
    targetMuscleLabel: "코어 · 상체 안정",
    equipment: "덤벨 (한 손에 하나씩, 무거운 것)",
    difficulty: 2,
    howTo: [
      "양손에 무거운 덤벨을 들고 두 발을 골반 너비로 벌려 서요. 팔은 몸 옆에 길게 늘어뜨리고 손바닥은 몸쪽·앞쪽을 보게 중립으로 잡아요.",
      "어깨를 뒤·아래로 누르고(으쓱하지 않기) 갈비뼈를 내린 채 배에 힘을 주고, 시선은 정면을 보며 작은 걸음으로 앞으로 걸어요.",
      "좌우로 기울거나 흔들리지 않게 자세를 유지하며 정해진 거리를 계속 앞으로 걸어요. 숨은 참지 않고 계속 쉬어요.",
    ],
    checkpoint: "어깨가 한쪽으로 기울거나 으쓱하지 않게, 키가 커진다는 느낌으로 팔을 길게 늘어뜨리세요. 갈비뼈가 내려가고 배·옆구리가 단단하면 OK! 제자리에 서 있지 말고 앞으로 계속 걸어요.",
    mistake: "어깨를 움츠리고 허리를 굽힌 채 무게에 끌려 뒤뚱거리며 걷는 것, 제자리에 서서 버티기만 하는 것, 숨을 참는 것.",
    homeAlternative: "무거운 덤벨이 없으면 장바구니에 생수를 담아 양손에 나눠 들고 해 보세요.",
    specs: {
      base: { sets: 2, reps: "20초", restSec: 60 },
      build: { sets: 3, reps: "30초", restSec: 60 },
      peak: { sets: 3, reps: "40초", restSec: 60 },
      taper: { sets: 2, reps: "20초", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "양손에 덤벨을 들고 어깨를 뒤·아래로 누른 채 키를 곧게 세워요.", "low"],
      ["2. 동작", "배에 힘을 주고 어깨 높이를 유지한 채 작은 걸음으로 앞으로 걸어요.", "peak"],
      ["3. 마무리", "기울지 않고 자세를 유지하며 계속 전진해요.", "hold"],
    ],
  },

  /* ---------------- D. 동적 워밍업 (4종) ---------------- */
  {
    id: "leg-swing",
    name: "레그 스윙 (다리 앞뒤로 흔들기)",
    shortName: "레그 스윙",
    category: "warmup",
    bodyPart: "엉덩이 · 허벅지",
    targetMuscleLabel: "엉덩이 · 허벅지 앞뒤",
    equipment: "맨몸 (벽)",
    difficulty: 1,
    howTo: [
      "옆으로 서서 벽을 한 손(왼손)으로 잡고, 오른발로 바닥을 디뎌요. 왼발은 살짝 들어요.",
      "왼발을 앞으로 크게 차올리며, 같은 순간 오른손도 앞으로 뻗어 왼발 끝(발끝)을 터치해요. 왼손은 벽을 잡은 채, 상체는 곧게!",
      "다리를 뒤로 다시 흔들어 내리고, 다시 앞으로 차올리며 오른손으로 발끝 터치를 반복해요. 반대쪽도 반복해요.",
    ],
    checkpoint: "왼손은 벽을 잡은 채, 오른발로 바닥을 딛고 왼발을 앞으로 차올릴 때 오른손이 같이 움직여 왼발 끝을 터치해요. 상체는 곧게! 허리를 젖히지 않고 편하게 크게 흔들어요.",
    mistake: "허리를 젖히거나 다리를 억지로 높이 차는 것, 손이 발끝에 닿지 않고 제자리에 있는 것, 벽을 잡은 손까지 놓는 것.",
    homeAlternative: "벽이 없으면 의자 등받이를 잡고 해도 좋아요.",
    specs: same({ sets: 2, reps: "10회(좌우)", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "before",
    frameSeeds: [
      ["1. 준비", "왼손으로 벽을 잡고 오른발로 바닥을 딛은 채 왼발을 앞으로 크게 차올려요.", "low"],
      ["2. 동작", "왼발을 차올릴 때 오른손도 함께 뻗어 왼발 끝을 터치!", "peak"],
      ["3. 마무리", "다리를 뒤로 흔들었다가 다시 앞으로 차올려 터치를 반복해요.", "hold"],
    ],
  },
  {
    id: "ankle-circle",
    name: "발목 돌리기",
    shortName: "발목 돌리기",
    category: "warmup",
    bodyPart: "발목",
    targetMuscleLabel: "발목 둘레",
    equipment: "맨몸 (의자)",
    difficulty: 1,
    howTo: [
      "의자에 앉아 한쪽 다리(오른발)를 앞으로 쭉 뻗어 바닥에서 띄워요. 무릎은 곧게 펴고 발목·발끝이 한눈에 보이게 들어요. 왼발은 바닥에 두고 손은 의자 위에 올려요.",
      "정강이는 움직이지 말고 발끝으로 천천히 크고 둥글게 원을 그리며 발목을 돌려요. 발끝이 위 → 앞 → 아래 → 뒤 순서로 큰 원을 그려요.",
      "10바퀴 돌린 뒤 반대 방향으로도 돌리고, 반대 발도 반복해요.",
    ],
    checkpoint: "정강이는 고정! 발끝으로 크고 둥근 원이 보일 만큼 천천히 굴려요. 발목에서 뻣뻣한 느낌이 풀리면 잘하고 있어요.",
    mistake: "무릎까지 크게 흔드는 것, 발목만 살짝 꺾고 원을 그리지 않는 것. 발목만 둥글게 돌려요.",
    homeAlternative: "의자가 없으면 서서 벽을 한 손으로 짚고 한 발을 앞으로 뻗어 돌려도 좋아요.",
    specs: same({ sets: 2, reps: "10바퀴(좌우)", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "before",
    frameSeeds: [
      ["1. 준비", "의자에 앉아 한쪽 다리를 앞으로 쭉 뻗어 발목·발끝을 들어요.", "low"],
      ["2. 동작", "정강이는 고정한 채 발끝으로 크고 천천히 원을 그려요.", "peak"],
      ["3. 마무리", "반대 방향으로도 돌리고 반대 발도 반복해요.", "hold"],
    ],
  },
  {
    id: "hip-circle",
    name: "힙 써클 (앉아서 두 다리로 크게 원 그리기)",
    shortName: "힙 써클",
    category: "warmup",
    bodyPart: "복부 · 고관절",
    targetMuscleLabel: "복부 · 고관절 주변",
    equipment: "요가매트 (맨몸)",
    difficulty: 1,
    howTo: [
      "매트에 앉아 두 손을 엉덩이 뒤 바닥에 짚고 팔을 펴서 상체를 뒤로 기대며 가슴을 펴요.",
      "두 다리를 곧게 펴고 모은 채 사선 위쪽(약 60도)으로 들어 올려요.",
      "코어와 고관절에 힘을 주고 두 다리를 함께 크게 천천히 원을 그리며 돌려요. 다리가 위 → 앞 → 아래 순서로 큰 원을 그려요(양방향).",
    ],
    checkpoint: "허리가 무너지거나 어깨가 움츠러들지 않게 가슴을 열고 복부 힘으로 두 다리를 컨트롤해요. 발이 바닥 가까이 내려갔다가 위로 크게 원을 그리면 OK!",
    mistake: "무릎이 구부러지거나 반동으로만 다리를 살짝 흔드는 것, 원이 작아 회전하는 느낌이 안 나는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해도 좋아요. 팔꿈치가 불편하면 상체를 더 세워 지지해요.",
    specs: same({ sets: 2, reps: "10바퀴(좌우)", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "before",
    frameSeeds: [
      ["1. 준비", "매트에 앉아 양손을 뒤로 짚고 상체를 뒤로 기대 가슴을 펴요.", "low"],
      ["2. 동작", "두 다리를 곧게 펴고 모아 사선 위로 들어 올려요.", "peak"],
      ["3. 원 그리기", "복부 힘으로 두 다리를 함께 크게 천천히 원을 그려요.", "hold"],
    ],
  },
  {
    id: "high-knees",
    name: "제자리 무릎 들기 (한쪽 무릎 90도 정지 버티기)",
    shortName: "무릎 들기",
    category: "warmup",
    bodyPart: "엉덩이 · 허벅지",
    targetMuscleLabel: "앞허벅지 · 엉덩이 앞쪽",
    equipment: "맨몸",
    difficulty: 1,
    howTo: [
      "두 발을 골반 너비로 서서 배와 엉덩이에 힘을 주고 상체를 곧게 세워요. 뛰지 않아요!",
      "한쪽 무릎을 골반(허리)보다 높이 들어 올려 허벅지가 수평보다 위에 오게 하고 무릎을 90도로 굽혀요. 지지하는 다리 무릎은 완전히 펴고, 상체는 뒤로 눕지 않게 세로로 유지해요.",
      "든 무릎을 그대로 15초 동안 정지해 버텨요. 지지 다리 엉덩이와 무릎 드는 힘(허벅지 앞·엉덩이 앞쪽)에 힘을 주고, 반대쪽도 반복해요.",
    ],
    checkpoint: "뛰지 말고 한쪽 무릎을 높이 든 그대로 정지! 지지하는 다리 무릎이 굽혀지지 않고, 상체가 뒤로 눕지 않으며, 든 무릎이 조금도 내려가지 않게 버티면 OK!",
    mistake: "제자리 뛰듯 무릎을 번갈아 들었다 내리는 것, 지지 무릎이 굽혀지거나 상체가 뒤로 젖혀지는 것, 허리를 둥글게 말고 무릎을 억지로 끌어올리는 것.",
    homeAlternative: "버티기 힘들면 무릎 높이를 허리 높이로 낮추고 5초부터 버텨 보세요.",
    specs: same({ sets: 2, reps: "20초", restSec: 20 }),
    highLoad: false,
    jump: false,
    timing: "before",
    frameSeeds: [
      ["1. 준비", "한쪽 무릎을 골반보다 높이 들어 무릎 90도로 굽혀요.", "low"],
      ["2. 동작", "지지 다리 무릎은 펴고 상체는 세운 채, 든 무릎을 그대로 정지해 버텨요!", "peak"],
      ["3. 마무리", "천천히 발을 내려 서고, 반대쪽 무릎도 똑같이 버텨요.", "hold"],
    ],
  },

  /* ---------------- E. 스트레칭 · 회복 (7종) ---------------- */
  {
    id: "hamstring-stretch",
    name: "햄스트링 스트레칭 (앉아서 다리 뒤 늘리기)",
    shortName: "햄스트링 스트레칭",
    category: "stretch",
    bodyPart: "허벅지 뒤 · 종아리",
    targetMuscleLabel: "허벅지 뒤쪽",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "바닥에 앉아 한쪽 다리를 앞으로 쭉 펴고, 반대쪽 무릎은 세워요.",
      "등을 곧게 세운 채 허리부터 천천히 앞으로 숙여요.",
      "손을 정강이·발끝 쪽으로 뻗으며 20초 유지해요. 반대쪽도!",
    ],
    checkpoint: "등이 둥글게 굽지 않게! 허벅지 뒤가 당기면 그 자리에서 멈춰 숨을 쉬어요.",
    mistake: "아프게 잡아당기며 반동을 주는 것. 천천히, 편안하게!",
    homeAlternative: "앉기 어려우면 의자에 앉아 한쪽 다리를 앞으로 펴고 허리부터 숙여요.",
    specs: same({ sets: 2, reps: "20초(좌우)", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "after",
    frameSeeds: [
      ["1. 준비", "바닥에 앉아 한쪽 다리를 앞으로 쭉 펴요.", "low"],
      ["2. 동작", "등을 곧게 세운 채 허리부터 천천히 앞으로 숙여요.", "peak"],
    ],
  },
  {
    id: "calf-stretch-wall",
    name: "종아리 벽 스트레칭",
    shortName: "종아리 벽 스트레칭",
    category: "stretch",
    bodyPart: "종아리 · 아킬레스",
    targetMuscleLabel: "종아리 뒤쪽",
    equipment: "맨몸 (벽)",
    difficulty: 1,
    howTo: [
      "벽을 보고 서서 두 손을 벽에 가슴 높이로 대요. 한 발은 앞에 굽혀 두고, 다른 발(뒤쪽 발)을 뒤로 길게 빼요.",
      "뒤쪽 다리 무릎을 완전히 펴고 뒤꿈치를 바닥에 꾹 붙인 채 몸을 벽 쪽으로 천천히 기울여 20초 유지해요. (긴 종아리 — 종아리 위쪽이 당겨요)",
      "뒤꿈치를 바닥에 붙인 그대로 뒤쪽 무릎만 살짝 굽히며 엉덩이를 조금 더 아래로 내려 20초 유지해요. (짧은 종아리 — 아킬레스건·종아리 아래쪽이 당겨요)",
      "두 방법을 번갈아 하고, 반대쪽 다리도 반복해요.",
    ],
    checkpoint: "뒤꿈치가 바닥에서 떨어지지 않게! 무릎을 편 채 늘리면 종아리 위쪽(긴 종아리)이, 무릎을 살짝 굽혀 늘리면 아킬레스건·종아리 아래쪽(짧은 종아리)이 당겨요.",
    mistake: "발뒤꿈치가 들리거나 뒤꿈치가 바깥으로 돌아가는 것, 무릎을 편 채로만 늘리고 짧은 종아리(무릎 굽힌 자세)를 빼먹는 것.",
    homeAlternative: "벽이 없으면 계단 모서리에서 뒤꿈치를 살짝 내려 늘여도 좋아요.",
    specs: same({ sets: 2, reps: "20초(좌우)", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "after",
    frameSeeds: [
      ["1. 긴 종아리", "뒤쪽 다리 무릎을 펴고 뒤꿈치를 바닥에 붙인 채 벽 쪽으로 기울여요.", "low"],
      ["2. 짧은 종아리", "뒤꿈치를 붙인 그대로 뒤쪽 무릎만 살짝 굽혀 아킬레스건을 늘여요.", "peak"],
    ],
  },
  {
    id: "quad-stretch",
    name: "앞허벅지 스트레칭",
    shortName: "앞허벅지 스트레칭",
    category: "stretch",
    bodyPart: "앞허벅지",
    targetMuscleLabel: "앞허벅지",
    equipment: "맨몸 (벽)",
    difficulty: 1,
    howTo: [
      "벽을 한 손으로 잡고 두 무릎을 나란히 모아 서요.",
      "한쪽 무릎을 굽혀 발목을 같은 손으로 잡고 발뒤꿈치를 엉덩이 쪽으로 가져와요.",
      "골반을 살짝 앞으로 내밀며 앞허벅지가 당기면 20초 유지해요.",
    ],
    checkpoint: "무릎이 벌어지지 않게 붙이고, 허리를 젖히지 말고 골반만 살짝 앞으로!",
    mistake: "무릎을 옆으로 크게 벌리거나 허리를 뒤로 젖히는 것.",
    homeAlternative: "서 있기 어려우면 옆으로 누워 위쪽 다리 발목을 잡고 늘여도 좋아요.",
    specs: same({ sets: 2, reps: "20초(좌우)", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "after",
    frameSeeds: [
      ["1. 준비", "벽을 짚고 두 무릎을 모아 서요.", "low"],
      ["2. 동작", "발목을 뒤로 잡고 골반을 살짝 앞으로 내밀어 앞허벅지를 늘여요.", "peak"],
    ],
  },
  {
    id: "pigeon-stretch",
    name: "비둘기 엉덩이 스트레칭",
    shortName: "비둘기 스트레칭",
    category: "stretch",
    bodyPart: "엉덩이 · 고관절",
    targetMuscleLabel: "엉덩이 · 엉덩이 옆쪽",
    equipment: "맨몸 (매트)",
    difficulty: 2,
    howTo: [
      "네발로 엎드려 한쪽 무릎을 앞으로 가져와 몸 앞에 비스듬히 놓아요.",
      "반대쪽 다리는 뒤로 길게 펴고, 골반을 바닥 쪽으로 천천히 내려요.",
      "팔꿈치를 바닥에 대고 상체를 편하게 얹어 20초 유지해요.",
    ],
    checkpoint: "골반이 옆으로 기울지 않게 정면을 보고! 엉덩이 바깥쪽이 당기면 잘 늘이고 있어요.",
    mistake: "자세를 무리해서 내려앉아 무릎이 아픈 것. 무릎에 베개·수건을 받쳐요.",
    homeAlternative: "바닥이 부담스러우면 의자에 앉아 한쪽 발목을 반대 무릎 위에 올리고 상체를 숙여요.",
    specs: same({ sets: 2, reps: "20초(좌우)", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "after",
    frameSeeds: [
      ["1. 준비", "네발로 엎드려 한쪽 다리를 앞으로 준비해요.", "low"],
      ["2. 동작", "앞무릎을 몸 앞에 두고 뒤다리는 길게 뻗어 골반을 내려요.", "peak"],
    ],
  },
  {
    id: "knee-hug-stretch",
    name: "무릎 가슴으로 당기기",
    shortName: "무릎 당기기",
    category: "stretch",
    bodyPart: "허리 · 엉덩이",
    targetMuscleLabel: "허리 · 엉덩이",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "등을 대고 누워 두 다리를 쭉 펴요. 한쪽 무릎을 굽혀 두 손으로 정강이(무릎 아래)를 감싸요.",
      "한쪽 무릎을 두 손으로 감싸 허벅지가 배에 닿고 무릎이 가슴에 완전히 붙을 때까지 부드럽게 당겨요.",
      "반대쪽 다리는 구부러지지 않고 바닥에 쭉 펴진 상태를 유지해요. 허리·엉덩이가 편안하게 늘어나면 20초 유지하고 반대쪽도 반복해요.",
    ],
    checkpoint: "드는 무릎은 가슴에 완전히 붙이고, 반대쪽 다리는 무릎을 펴서 바닥에 쭉 붙여 두세요! 어깨와 목에 힘을 빼고 숨을 편하게 쉬면 OK!",
    mistake: "반대쪽 다리가 굽혀지거나 바닥에서 들리는 것, 머리와 목을 들어 올리며 힘을 주는 것, 무릎을 가슴까지 당기지 않고 반쯤에서 멈추는 것.",
    homeAlternative: "매트가 없으면 바닥에 수건을 깔고 해도 좋아요.",
    specs: same({ sets: 2, reps: "20초(좌우)", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "after",
    frameSeeds: [
      ["1. 준비", "등을 대고 누워 한쪽 다리는 쭉 펴고, 다른 쪽 무릎을 가슴으로 당겨요.", "low"],
      ["2. 동작", "무릎이 가슴에 완전히 붙을 때까지 당기고, 반대쪽 다리는 바닥에 쭉 펴요.", "hold"],
    ],
  },
  {
    id: "foam-roller-thigh",
    name: "폼롤러 허벅지 풀기",
    shortName: "폼롤러 허벅지",
    category: "stretch",
    bodyPart: "허벅지 바깥 · 앞",
    targetMuscleLabel: "허벅지 바깥쪽",
    equipment: "폼롤러 (또는 두꺼운 수건 롤)",
    difficulty: 1,
    howTo: [
      "폼롤러를 바닥에 놓고 옆으로 누워 허벅지 바깥쪽을 롤러 위에 올려요.",
      "팔꿈치로 바닥을 짚고 체중을 살짝 싣고, 엉덩이부터 무릎 쪽까지 천천히 굴려요.",
      "뻐근한 곳에서 멈춰 10초 버텨요. 반대쪽도 똑같이!",
    ],
    checkpoint: "아프면 체중을 덜 싣고 천천히! 허벅지 바깥쪽이 시원하게 풀리면 잘하고 있어요.",
    mistake: "무릎이나 뼈 위를 세게 굴리는 것. 근육 부분만 부드럽게!",
    homeAlternative: "폼롤러가 없으면 두꺼운 수건을 돌돌 말거나 베개를 써도 좋아요.",
    specs: same({ sets: 2, reps: "30초(좌우)", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "after",
    frameSeeds: [
      ["1. 준비", "옆으로 누워 폼롤러를 허벅지 바깥쪽 아래에 올려요.", "low"],
      ["2. 동작", "팔꿈치로 바닥을 짚고 엉덩이부터 무릎 쪽까지 천천히 굴려요.", "hold"],
    ],
  },
  {
    id: "recovery-breathing",
    // 「회복 호흡」이 아니라 복식호흡(횡격막) 연습 — 배로 지면을 밀어내며 버티는 힘을 기르는 운동
    name: "복식호흡 연습 (엎드려 배로 숨쉬기)",
    shortName: "복식호흡 연습",
    category: "stretch",
    bodyPart: "전신 · 호흡",
    targetMuscleLabel: "복부 · 횡격막 (지면 밀어내기 · 복식호흡 힘)",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "매트에 엎드려(배를 바닥에 대고) 이마를 손등 위에 올려요. 두 팔은 편하게 굽혀 팔꿈치를 옆으로 둬요.",
      "코와 입을 동시에 벌려 숨을 깊게 들이마시며, 배를 부풀려 지면을 힘 있게 밀어내요. 어깨는 올리지 않고 등·허리도 편하게 둬요.",
      "배로 지면을 밀어낸 힘을 그대로 유지하며 30초 버텨요. 이렇게 견디다 보면 복부 호흡근(횡격막)의 힘이 커져서, 호흡할 때 더 깊은 들숨이 가능해져요. 숨을 천천히 내쉬며 배를 가라앉히고 다시 반복해요.",
    ],
    checkpoint: "이마는 손등 위, 배가 부풀어 지면을 밀어내는 힘이 끝까지 느껴져야 해요. 어깨·목에 힘을 빼고 코와 입으로 함께 깊게 들이마시며 버티면 OK!",
    mistake: "숨을 참거나 가슴·어깨만 들썩이는 것, 배로 지면을 밀지 않고 대충 누워만 있는 것, 엎드리지 않고 등을 대고 누워서 하는 것.",
    homeAlternative: "엎드리기 힘들면 의자에 편히 앉아서 배로 숨쉬기만 해도 좋아요. 배에 손을 올려 지면을 밀어내는 느낌을 확인해 보세요.",
    specs: same({ sets: 2, reps: "5회 호흡", restSec: 20 }),
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "매트에 엎드려 이마를 손등 위에 올려요.", "low"],
      ["2. 동작", "배로 지면을 밀어내며 버텨요 — 복부 호흡근이 강해져 더 깊은 들숨이 가능해져요.", "hold"],
    ],
  },
  /* ---------------- A-6. 6차 배치 (8종) — 맨몸 하체·코어·워밍업·스트레칭 ---------------- */
  {
    id: "sit-to-stand",
    name: "의자 앉았다 일어나기 (박스 스쿼트)",
    shortName: "의자 스쿼트",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "맨몸 (튼튼한 의자·박스)",
    difficulty: 1,
    howTo: [
      "튼튼한 의자를 등 뒤에 두고, 두 발을 골반 너비로 벌려 의자 앞에 서요. 발바닥 전체가 바닥에 붙어야 해요.",
      "가슴을 세우고 엉덩이를 뒤로 빼며 천천히 앉아요. 엉덩이가 의자에 살짝 닿는 순간 1초 멈춰요. 쿵 하고 떨어지지 않아요.",
      "손을 쓰지 않고 발바닥 전체로 바닥을 밀며 일어나요. 무릎은 발끝과 같은 방향을 보고, 다 일어나면 엉덩이를 한 번 조여요.",
    ],
    checkpoint: "손으로 허벅지나 의자를 짚지 않고 일어나세요. 앉을 때도 일어날 때도 가슴은 들고 허리는 곧게, 무릎이 안쪽으로 모이지 않아야 해요!",
    mistake: "의자에 쿵 떨어지듯 앉거나, 손으로 밀어 일어나는 것, 무릎이 발끝보다 훨씬 앞으로 나가는 것.",
    homeAlternative: "의자가 없으면 침대 끝이나 두꺼운 책 더미를 의자처럼 써요. 높을수록 쉬워요.",
    specs: {
      base: { sets: 2, reps: "10회", restSec: 45 },
      build: { sets: 3, reps: "12회", restSec: 45 },
      peak: { sets: 3, reps: "15회", restSec: 45 },
      taper: { sets: 2, reps: "8회", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "의자 앞에 서서 두 발을 골반 너비로, 발바닥 전체를 붙여요.", "low"],
      ["2. 동작", "엉덩이를 뒤로 빼며 의자에 천천히 앉아요. 쿵 떨어지지 않기!", "peak"],
      ["3. 마무리", "손을 쓰지 않고 발바닥으로 밀어 일어나요.", "hold"],
    ],
  },
  {
    id: "kettlebell-deadlift",
    name: "케틀벨 데드리프트 (바닥에서 들어 올리기)",
    shortName: "케틀벨 데드리프트",
    category: "lower",
    bodyPart: "엉덩이 · 허벅지 뒤",
    targetMuscleLabel: "엉덩이 · 허벅지 뒤쪽",
    equipment: "케틀벨 (또는 덤벨)",
    difficulty: 2,
    howTo: [
      "케틀벨을 두 발 사이 바닥에 놓고, 두 발을 골반 너비로 벌려 서요.",
      "무릎을 굽히고 엉덩이를 뒤로 빼며 앉아 양손으로 손잡이를 잡아요. 등은 평평하게, 가슴은 들고, 정강이는 세로로 세워요.",
      "발바닥으로 바닥을 밀며 엉덩이에 힘을 주어 일어나요. 내려갈 때도 같은 길로 천천히, 허리를 굽히지 않아요.",
    ],
    checkpoint: "드는 힘은 팔이 아니라 엉덩이와 다리! 등이 평평하고 케틀벨이 몸에 가깝게 붙어 있으면 OK예요.",
    mistake: "허리를 둥글게 굽힌 채 당기거나, 팔 힘으로 번쩍 들어 올리는 것, 무릎을 너무 많이 굽혀 스쿼트처럼 하는 것.",
    homeAlternative: "케틀벨이 없으면 무거운 생수통이나 물건을 담은 가방으로 대신해요.",
    specs: {
      base: { sets: 2, reps: "8회", restSec: 60 },
      build: { sets: 3, reps: "10회", restSec: 60 },
      peak: { sets: 3, reps: "12회", restSec: 60 },
      taper: { sets: 2, reps: "8회", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "케틀벨을 두 발 사이에 두고 앉아 등은 평평하게 잡아요.", "low"],
      ["2. 동작", "발바닥으로 바닥을 밀며 엉덩이 힘으로 일어나요.", "peak"],
      ["3. 마무리", "가슴을 펴고 케틀벨을 몸 가까이에 두고 서요.", "hold"],
    ],
  },
  {
    id: "single-leg-glute-bridge",
    name: "한 발 글루트 브릿지 (한 다리로 엉덩이 들기)",
    shortName: "한 발 브릿지",
    category: "lower",
    bodyPart: "엉덩이 · 허벅지 뒤",
    targetMuscleLabel: "엉덩이 한쪽 · 허벅지 뒤",
    equipment: "맨몸 (매트)",
    difficulty: 2,
    howTo: [
      "등을 대고 누워 무릎을 세우고, 한쪽 발만 바닥에 붙여요. 다른 쪽 무릎은 가슴 쪽으로 당겨요.",
      "바닥에 붙인 발 뒤꿈치로 밀며 엉덩이를 들어 올려요. 어깨·골반·무릎이 일직선이 될 때까지!",
      "1초 멈췄다가 천천히 내려요. 한쪽을 다 하고 발을 바꿔 반대쪽도 해요.",
    ],
    checkpoint: "골반이 옆으로 기울거나 떨어지지 않게! 허리가 아니라 엉덩이에 힘이 들어가야 해요.",
    mistake: "허리를 꺾어서 올리거나, 들어 올린 다리로 바닥을 차며 반동을 쓰는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해도 돼요. 너무 어려우면 두 발로 하는 글루트 브릿지부터 해요.",
    specs: {
      base: { sets: 2, reps: "6회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "8회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      taper: { sets: 2, reps: "6회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "누워서 한쪽 발만 붙이고 반대 무릎은 가슴으로 당겨요.", "low"],
      ["2. 동작", "붙인 발 뒤꿈치로 밀어 엉덩이를 들어 올려요.", "peak"],
      ["3. 마무리", "어깨·골반·무릎 일직선에서 1초 멈췄다가 천천히 내려요.", "hold"],
    ],
  },
  {
    id: "donkey-kick",
    name: "네발기기 다리 들기 (도니키 킥)",
    shortName: "도니키 킥",
    category: "lower",
    bodyPart: "엉덩이",
    targetMuscleLabel: "엉덩이",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "손과 무릎을 바닥에 대고 네발로 엎드려요. 손은 어깨 아래, 무릎은 골반 아래, 등은 평평하게!",
      "배에 힘을 준 채 한쪽 무릎을 90도로 굽힌 모양 그대로 뒤·위로 들어 올려요. 발바닥은 천장을 봐요.",
      "허리가 꺾이지 않는 높이까지만 올렸다가 천천히 내려요. 한쪽을 다 하고 반대쪽도 반복해요.",
    ],
    checkpoint: "허리를 젖히지 말고 엉덩이 힘으로만 다리를 들어 올려요. 골반이 돌아가지 않게 배에 힘을 주세요!",
    mistake: "허리를 꺾어 다리를 높이 차 올리는 것, 골반이 옆으로 돌아가는 것, 반동을 쓰는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해요. 허리가 아프면 다리를 아주 낮게만 들어 올려요.",
    specs: {
      base: { sets: 2, reps: "10회(좌우)", restSec: 30 },
      build: { sets: 3, reps: "12회(좌우)", restSec: 30 },
      peak: { sets: 3, reps: "15회(좌우)", restSec: 30 },
      taper: { sets: 2, reps: "10회(좌우)", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "네발로 엎드려 등은 평평하게, 배에 힘을 줘요.", "low"],
      ["2. 동작", "무릎을 굽힌 채 다리를 뒤·위로 들어 올려요.", "peak"],
      ["3. 마무리", "허리를 젖히지 않고 천천히 내려요.", "hold"],
    ],
  },
  {
    id: "hollow-body-hold",
    name: "할로우 바디 홀드 (누워서 배에 힘주고 버티기)",
    shortName: "할로우 홀드",
    category: "core",
    bodyPart: "배 · 허리",
    targetMuscleLabel: "아랫배 · 코어",
    equipment: "맨몸 (매트)",
    difficulty: 3,
    howTo: [
      "등을 대고 누워 허리를 바닥에 붙이고, 두 팔을 머리 위로 길게 뻗어요.",
      "두 다리를 곧게 펴서 발뒤꿈치를 바닥에서 15cm 정도만 띄워요. 허리는 계속 바닥에 붙어 있어야 해요.",
      "배에 힘을 준 채 정해진 시간 동안 버텨요. 허리가 바닥에서 뜨면 다리를 조금 더 높여 다시 해요.",
    ],
    checkpoint: "허리와 바닥 사이에 틈이 없어야 해요! 배가 떨리면 제대로 하고 있는 거예요.",
    mistake: "허리를 꺾어 다리를 낮게 내리거나, 목에 힘이 들어가 턱을 치켜드는 것, 숨을 참는 것.",
    homeAlternative: "어려우면 무릎을 굽힌 채(무릎이 90도) 발만 바닥에서 띄우는 쉬운 버전으로 시작해요.",
    specs: {
      base: { sets: 2, reps: "10초", restSec: 45 },
      build: { sets: 3, reps: "15초", restSec: 45 },
      peak: { sets: 3, reps: "20초", restSec: 45 },
      taper: { sets: 2, reps: "10초", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "누워서 허리를 바닥에 붙이고 팔을 머리 위로 뻗어요.", "low"],
      ["2. 동작", "다리를 곧게 펴 15cm 띄워 배에 힘을 주고 버텨요.", "peak"],
      ["3. 마무리", "허리는 바닥에 붙인 채 천천히 다리와 팔을 내려요.", "hold"],
    ],
  },
  {
    id: "mountain-climber",
    name: "마운틴 클라이머 (무릎 가슴으로 당기기)",
    shortName: "마운틴 클라이머",
    category: "core",
    bodyPart: "배 · 어깨",
    targetMuscleLabel: "아랫배 · 코어",
    equipment: "맨몸 (매트)",
    difficulty: 2,
    howTo: [
      "손을 어깨 아래 두고 팔을 편 플랭크 자세를 만들어요. 머리부터 발끝까지 일직선!",
      "엉덩이가 들리거나 처지지 않게 배에 힘을 준 채, 한쪽 무릎을 가슴 쪽으로 당겼다가 되돌려요.",
      "왼발·오른발을 번갈아 리듬 있게 반복해요. 정해진 시간 동안 빠르되 자세는 유지해요.",
    ],
    checkpoint: "엉덩이가 위아래로 흔들리지 않게! 어깨는 손 위에 두고 목은 길게 빼요.",
    mistake: "엉덩이를 하늘로 치켜들거나 바닥으로 처지는 것, 발을 바닥에 끌며 대충 하는 것.",
    homeAlternative: "손목이 불편하면 주먹을 쥐고 하거나, 무릎을 바닥에 댄 쉬운 버전으로 해요.",
    specs: {
      base: { sets: 2, reps: "20초", restSec: 45 },
      build: { sets: 3, reps: "25초", restSec: 45 },
      peak: { sets: 3, reps: "30초", restSec: 45 },
      taper: { sets: 2, reps: "20초", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "손을 어깨 아래 두고 팔을 편 플랭크로 몸을 일직선으로 만들어요.", "low"],
      ["2. 동작", "한쪽 무릎을 가슴 쪽으로 당겨요. 엉덩이는 그대로!", "peak"],
      ["3. 마무리", "발을 번갈아 리듬 있게 반복해요.", "hold"],
    ],
  },
  {
    id: "inchworm",
    name: "인치웜 (숙여서 손으로 걸어가기)",
    shortName: "인치웜",
    category: "warmup",
    bodyPart: "전신 · 어깨 · 허벅지 뒤",
    targetMuscleLabel: "어깨 · 등 · 허벅지 뒤",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "두 발을 골반 너비로 서서 천천히 앞으로 숙여 두 손을 발 앞 바닥에 짚어요. 무릎은 살짝 굽혀도 돼요.",
      "손을 한 번씩 앞으로 걸어가며 플랭크 자세까지 나가요. 엉덩이가 처지지 않게 배에 힘을 줘요.",
      "이번엔 발을 손 쪽으로 조금씩 걸어와 다시 접힌 자세가 되면 천천히 일어나요.",
    ],
    checkpoint: "다리가 최대한 펴지게, 손으로 걷는 동안 팔은 쭉 펴고 어깨로 바닥을 밀어요.",
    mistake: "무릎을 크게 굽혀 허리를 둥글게 만드는 것, 플랭크에서 엉덩이가 푹 꺼지는 것.",
    homeAlternative: "매트 없이도 돼요. 어지러우면 아주 천천히, 벽을 짚고 하는 변형으로 해도 좋아요.",
    specs: same({ sets: 2, reps: "6회", restSec: 30 }),
    highLoad: false,
    jump: false,
    timing: "before",
    frameSeeds: [
      ["1. 준비", "서서 천천히 숙여 두 손을 발 앞 바닥에 짚어요.", "low"],
      ["2. 동작", "손으로 걸어가 플랭크 자세까지 나가요.", "peak"],
      ["3. 마무리", "발을 손 쪽으로 걸어와 접힌 뒤 천천히 일어나요.", "hold"],
    ],
  },
  {
    id: "kneeling-hip-flexor-stretch",
    name: "무릎 꿇고 앞허벅지·고관절 스트레칭",
    shortName: "무릎 꿇고 고관절",
    category: "stretch",
    bodyPart: "고관절 앞 · 허벅지 앞",
    targetMuscleLabel: "고관절 앞쪽",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "한 발은 앞으로 내딛어 발바닥을 붙이고, 반대쪽 무릎은 바닥에 대요. 상체는 곧게 세워요.",
      "꼬리뼈를 살짝 말아 엉덩이에 힘을 주고, 골반을 앞으로 천천히 밀어요.",
      "고관절 앞이 당기면 그 자리에서 20초 유지하고 숨을 편하게 쉬어요. 반대쪽도 똑같이 해요.",
    ],
    checkpoint: "허리를 젖히지 말고 골반만 앞으로! 앞무릎은 발목 위에, 상체는 세워요.",
    mistake: "허리를 뒤로 젖혀 버티는 것, 골반을 틀어 한쪽으로 돌리는 것, 숨을 참는 것.",
    homeAlternative: "무릎이 아프면 수건을 대고 해요. 그래도 불편하면 서서 한 발을 뒤로 빼는 변형으로 해요.",
    specs: same({ sets: 2, reps: "20초(좌우)", restSec: 20 }),
    highLoad: false,
    jump: false,
    timing: "after",
    frameSeeds: [
      ["1. 준비", "한 발 앞, 반대 무릎은 바닥에 대고 상체를 세워요.", "low"],
      ["2. 동작", "꼬리뼈를 말아 골반을 앞으로 천천히 밀어요.", "peak"],
      ["3. 마무리", "고관절 앞이 당기는 지점에서 20초 숨 쉬며 유지해요.", "hold"],
    ],
  },
  /* ---------------- A-7. 7차 배치 (10종) — 맨몸 하체 3 + 발목·종아리 3 + 워밍업 1 + 스트레칭 3 ---------------- */
  {
    id: "frog-pump",
    name: "개구리 펌프 (발바닥 붙여 엉덩이 들기)",
    shortName: "개구리 펌프",
    category: "lower",
    bodyPart: "엉덩이 · 허벅지 뒤",
    targetMuscleLabel: "엉덩이",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "등을 대고 누워 두 발바닥을 마주 붙이고, 무릎을 양옆으로 벌려 개구리처럼 만들어요. 발뒤꿈치는 엉덩이 가까이에 둬요.",
      "발 바깥쪽과 뒤꿈치로 바닥을 밀며 엉덩이에 힘을 주어 들어 올려요. 무릎·골반·어깨가 일직선이 되면 1초 멈춰요.",
      "엉덩이를 천천히 내렸다가 다시 올리기를 반복해요. 무릎이 벌어진 각도는 끝까지 그대로 유지해요.",
    ],
    checkpoint: "무릎을 붙이지 말고 벌린 채로! 엉덩이와 허벅지 뒤 안쪽이 조여야 하고, 허리를 꺾지 말고 엉덩이 힘으로 올려요.",
    mistake: "무릎을 붙여 일반 브릿지처럼 하는 것, 허리를 꺾어 배가 앞으로 튀어나오는 것, 반동으로 튕기듯 올리는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해요. 엉덩이에 힘이 잘 안 들어가면 두 발을 골반 너비로 둔 일반 글루트 브릿지부터 해요.",
    specs: {
      base: { sets: 2, reps: "10회", restSec: 30 },
      build: { sets: 3, reps: "12회", restSec: 30 },
      peak: { sets: 3, reps: "15회", restSec: 30 },
      taper: { sets: 2, reps: "10회", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "누워서 두 발바닥을 붙이고 무릎을 양옆으로 벌려요.", "low"],
      ["2. 동작", "뒤꿈치로 바닥을 밀며 엉덩이를 들어 올려요.", "peak"],
      ["3. 마무리", "일직선에서 1초 멈췄다가 천천히 내려요.", "hold"],
    ],
  },
  {
    id: "glute-bridge-march",
    name: "브릿지 마치 (브릿지에서 발 번갈아 들기)",
    shortName: "브릿지 마치",
    category: "lower",
    bodyPart: "엉덩이 · 허벅지 뒤",
    targetMuscleLabel: "엉덩이 · 코어",
    equipment: "맨몸 (매트)",
    difficulty: 2,
    howTo: [
      "등을 대고 누워 무릎을 세우고 두 발을 골반 너비로 붙여요. 두 팔은 몸 옆에 편하게 둬요.",
      "뒤꿈치로 바닥을 밀며 엉덩이를 들어 올려 어깨·골반·무릎이 일직선이 되게 해요. 이 높이를 유지한 채 한쪽 발을 떼어 무릎을 가슴 쪽으로 천천히 당겼다가 내려요.",
      "반대쪽 발도 번갈아 들었다 내려요. 양쪽을 다 했으면 엉덩이를 천천히 바닥에 내려요.",
    ],
    checkpoint: "발을 들 때 골반이 옆으로 기울거나 떨어지지 않게 배에 힘을 주세요. 엉덩이는 계속 높게 유지해요!",
    mistake: "발을 너무 높이 차 올려 허리가 꺾이는 것, 골반이 옆으로 흔들리는 것, 발을 들 때마다 엉덩이를 내렸다가 다시 올리는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해요. 균형이 흔들리면 두 발로 엉덩이를 든 채 발뒤꿈치만 살짝 드는 쉬운 변형으로 해요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "12회(좌우)", restSec: 45 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "누워서 무릎을 세우고 두 발을 골반 너비로 붙여요.", "low"],
      ["2. 동작", "엉덩이를 들어 올린 채 한쪽 무릎을 가슴 쪽으로 당겨요.", "peak"],
      ["3. 마무리", "골반을 편평하게 유지하며 발을 번갈아 들었다 내려요.", "hold"],
    ],
  },
  {
    id: "bodyweight-step-up",
    name: "맨몸 박스 스텝업",
    shortName: "박스 스텝업",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "맨몸 (박스·계단)",
    difficulty: 2,
    howTo: [
      "무릎 높이 정도의 튼튼한 박스나 계단 앞에 서요. 두 발을 골반 너비로 두고 가슴을 세워요.",
      "한쪽 발을 박스 위에 완전히 올리고, 발바닥 전체로 박스를 밀며 그 다리 힘으로 몸을 곧게 올라서요.",
      "박스 위에 두 발이 다 올라와 섰으면 한 발씩 천천히 내려와요. 다리를 바꿔 가며 반복해요.",
    ],
    checkpoint: "박스를 차거나 반동으로 뛰어오르지 말고, 올라가는 다리의 엉덩이와 허벅지 힘으로 밀어 올라가세요. 무릎은 발끝 방향으로!",
    mistake: "뒤꿈치를 들고 발끝으로만 밟는 것, 반대 발로 바닥을 차서 올라가는 것, 내려올 때 쿵 하고 떨어지는 것.",
    homeAlternative: "박스가 없으면 단단한 계단이나 낮은 의자를 써요. 낮을수록 쉬워요. 손에 물건을 들면 더 어려워져요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "12회(좌우)", restSec: 45 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "박스 앞에 서서 두 발을 골반 너비로 두고 가슴을 세워요.", "low"],
      ["2. 동작", "한쪽 발을 박스에 올리고 발바닥으로 밀어 올라가요.", "peak"],
      ["3. 마무리", "박스 위에 두 발로 곧게 섰다가 천천히 내려와요.", "hold"],
    ],
  },
  {
    id: "tibialis-raise",
    name: "정강이 앞 들기 (발끝 들기)",
    shortName: "정강이 들기",
    category: "ankle",
    bodyPart: "정강이 · 발목",
    targetMuscleLabel: "정강이 앞 · 발목",
    equipment: "맨몸 (벽)",
    difficulty: 1,
    howTo: [
      "벽에 등과 엉덩이를 기대고 서요. 발뒤꿈치는 벽에서 30~40cm 앞에 두고 무릎은 펴요.",
      "발뒤꿈치는 바닥에 붙인 채, 발끝과 발 앞쪽을 최대한 위로 들어 올려 정강이 앞이 당기는 느낌을 받아요.",
      "1초 멈췄다가 발끝을 천천히 내려요. 발뒤꿈치가 뜨지 않게 하며 반복해요.",
    ],
    checkpoint: "발뒤꿈치는 바닥에 붙어 있어야 해요! 정강이 앞이 뻐근하게 당기면 제대로 하고 있는 거예요.",
    mistake: "발뒤꿈치까지 같이 들려 카프레이즈처럼 되는 것, 무릎을 굽히는 것, 발끝을 살짝만 들고 동작이 너무 작아지는 것.",
    homeAlternative: "벽이 없으면 책상이나 기둥에 기대도 돼요. 익숙해지면 발뒤꿈치를 벽에 더 가까이 대고, 한 발씩 해요.",
    specs: {
      base: { sets: 2, reps: "12회", restSec: 30 },
      build: { sets: 3, reps: "15회", restSec: 30 },
      peak: { sets: 3, reps: "20회", restSec: 30 },
      taper: { sets: 2, reps: "10회", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "벽에 등을 기대고 서서 발뒤꿈치를 30~40cm 앞에 둬요.", "low"],
      ["2. 동작", "발뒤꿈치를 붙인 채 발끝을 위로 최대한 들어 올려요.", "peak"],
      ["3. 마무리", "1초 멈췄다가 발끝을 천천히 내려요.", "hold"],
    ],
  },
  {
    id: "heel-drop-eccentric",
    name: "천천히 내려가는 카프레이즈 (종아리 힘 기르기)",
    shortName: "천천히 카프레이즈",
    category: "ankle",
    bodyPart: "종아리 · 아킬레스",
    targetMuscleLabel: "종아리 · 아킬레스건",
    equipment: "맨몸 (박스·계단)",
    difficulty: 2,
    howTo: [
      "박스나 계단 끝에 발 앞쪽을 걸치고 두 발로 올라서요. 발뒤꿈치는 박스 밖 공중에 놓여야 해요.",
      "두 발끝으로 바닥을 밀어 뒤꿈치를 최대한 높이 들어 올려요.",
      "뒤꿈치를 박스 아래로 아주 천천히, 3초에 걸쳐 내려 종아리가 길게 늘어나게 해요. 다시 발끝으로 밀어 올라가며 반복해요.",
    ],
    checkpoint: "내려갈 때가 진짜 훈련이에요! 천천히 버티며 내리고, 종아리가 당기는 느낌이 들 때까지 내려요.",
    mistake: "내려갈 때 툭 떨어뜨리는 것, 뒤꿈치를 조금만 내리고 끝내는 것, 무릎을 굽혀 스쿼트처럼 앉는 것.",
    homeAlternative: "계단이나 두꺼운 책을 발판으로 써요. 균형이 흔들리면 벽이나 손잡이를 한 손으로 가볍게 짚어도 돼요.",
    specs: {
      base: { sets: 2, reps: "10회", restSec: 30 },
      build: { sets: 3, reps: "12회", restSec: 30 },
      peak: { sets: 3, reps: "15회", restSec: 30 },
      taper: { sets: 2, reps: "8회", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "박스 끝에 발 앞쪽을 걸치고 두 발로 올라서요.", "low"],
      ["2. 동작", "뒤꿈치를 3초에 걸쳐 아주 천천히 내려요.", "peak"],
      ["3. 마무리", "다시 발끝으로 밀어 뒤꿈치를 높이 올라가요.", "hold"],
    ],
  },
  {
    id: "single-leg-balance",
    name: "한 발 서서 균형 잡기",
    shortName: "한 발 균형",
    category: "ankle",
    bodyPart: "발목 · 종아리 · 균형",
    targetMuscleLabel: "발목 · 종아리",
    equipment: "맨몸",
    difficulty: 1,
    howTo: [
      "두 발을 골반 너비로 벌리고 서서 시선을 앞쪽 한 점에 두고, 배와 엉덩이에 살짝 힘을 줘요.",
      "한쪽 발을 바닥에서 5~10cm 정도 들어 올리고, 선 다리 발목으로 균형을 잡으며 서 있어요.",
      "손을 살짝 벌려 균형을 도와도 좋아요. 발을 바꿔 반대쪽도 똑같이 해요.",
    ],
    checkpoint: "선 다리 무릎은 살짝 유연하게 두고, 발바닥 세 점(엄지·새끼발가락·뒤꿈치)으로 바닥을 느끼며 서요.",
    mistake: "허리를 젖혀 몸을 뒤로 기울이는 것, 선 다리 무릎을 똑바로 굳게 잠그는 것, 시선을 이리저리 돌리는 것.",
    homeAlternative: "매트 없이도 돼요. 불안정하면 벽이나 의자를 한 손으로 짚고, 익숙해지면 눈을 감거나 무릎을 살짝 들어 더 어렵게 해요.",
    specs: {
      base: { sets: 2, reps: "20초(좌우)", restSec: 20 },
      build: { sets: 3, reps: "30초(좌우)", restSec: 20 },
      peak: { sets: 3, reps: "45초(좌우)", restSec: 20 },
      taper: { sets: 2, reps: "20초(좌우)", restSec: 20 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "두 발을 골반 너비로 두고 시선은 앞쪽 한 점에 고정해요.", "low"],
      ["2. 동작", "한쪽 발을 살짝 들고 선 다리로 균형을 잡아요.", "peak"],
      ["3. 마무리", "반대쪽 발로 바꿔 똑같이 균형을 잡아요.", "hold"],
    ],
  },
  {
    id: "cat-cow",
    name: "고양이-소 스트레칭 (등 굽히고 펴기)",
    shortName: "고양이-소",
    category: "warmup",
    bodyPart: "등 · 허리 · 배",
    targetMuscleLabel: "등 · 허리 · 복부",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "매트에 손과 무릎을 대고 네발로 엎드려요. 손은 어깨 아래, 무릎은 골반 아래에 두고 등은 평평하게 만들어요.",
      "숨을 내쉬며 등을 천장 쪽으로 둥글게 말아 올리고 턱을 가슴 쪽으로 당겨요.",
      "숨을 들이쉬며 가슴과 머리를 들어 올리고 꼬리뼈를 위로 살짝 올려 등이 아래로 오목해지게 해요. 천천히 번갈아 반복해요.",
    ],
    checkpoint: "팔과 허벅지는 바닥에 고정한 채 등만 움직여요. 등을 말 때는 배를 등 쪽으로 끌어올리고, 펼 때는 어깨를 귀에서 멀리 내려요.",
    mistake: "팔꿈치를 굽히거나 엉덩이를 크게 흔들며 반동으로 빠르게 움직이는 것, 목만 꺾는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해도 돼요. 손목이 불편하면 손을 주먹 쥐고 해요.",
    specs: same({ sets: 2, reps: "8회 호흡", restSec: 20 }),
    highLoad: false,
    jump: false,
    timing: "before",
    frameSeeds: [
      ["1. 준비", "네발기기로 손과 무릎을 어깨·골반 아래에 두고 등은 평평하게.", "low"],
      ["2. 동작", "숨을 내쉬며 등을 천장으로 둥글게 말아 올려요.", "peak"],
      ["3. 마무리", "숨을 들이쉬며 가슴과 꼬리뼈를 들어 등이 오목해지게 펴요.", "hold"],
    ],
  },
  {
    id: "figure-four-stretch",
    name: "누워서 4자 엉덩이 스트레칭",
    shortName: "4자 엉덩이 스트레칭",
    category: "stretch",
    bodyPart: "엉덩이 · 고관절",
    targetMuscleLabel: "엉덩이 바깥쪽",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "등을 대고 누워 무릎을 세우고, 한쪽 발목을 반대쪽 허벅지 위에 4자 모양으로 올려요.",
      "양손을 허벅지 뒤에 깍지 끼고, 그 허벅지를 가슴 쪽으로 천천히 당겨요.",
      "엉덩이 바깥쪽이 당기면 그 자리에서 숨을 편하게 쉬며 머물러요. 반대쪽도 똑같이 해요.",
    ],
    checkpoint: "머리와 어깨는 바닥에 편히 붙이고, 당길 때 허리가 뜨지 않게 배에 살짝 힘을 줘요. 무릎은 손으로 누르지 않아요.",
    mistake: "목을 들어 상체를 일으키는 것, 무릎을 세게 눌러 무릎이 아픈 것, 숨을 참는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 하고, 손이 닿지 않으면 수건을 허벅지에 걸어 당겨요.",
    specs: same({ sets: 2, reps: "20초(좌우)", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "after",
    frameSeeds: [
      ["1. 준비", "등을 대고 누워 한쪽 발목을 반대 허벅지 위에 4자 모양으로 올려요.", "low"],
      ["2. 동작", "양손을 허벅지 뒤에 깍지 끼고 가슴 쪽으로 천천히 당겨요.", "peak"],
      ["3. 마무리", "엉덩이 바깥이 당기는 지점에서 숨 쉬며 유지해요.", "hold"],
    ],
  },
  {
    id: "child-pose",
    name: "차일드 포즈 (아이 자세)",
    shortName: "차일드 포즈",
    category: "stretch",
    bodyPart: "허리 · 등 · 어깨",
    targetMuscleLabel: "허리 · 등 · 어깨",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "매트에 무릎을 꿇고 앉아 엉덩이를 뒤꿈치 가까이 내려요. 두 무릎은 골반 너비 정도로 벌려도 좋아요.",
      "숨을 내쉬며 상체를 앞으로 숙여 이마를 바닥 가까이 내리고, 두 팔을 앞으로 길게 뻗어요.",
      "손바닥으로 바닥을 누르고 어깨를 귀에서 멀리 늘여, 허리와 등이 길게 펴지는 걸 느끼며 숨을 쉬어요.",
    ],
    checkpoint: "엉덩이는 뒤꿈치에 붙인 채로, 어깨가 귀 쪽으로 올라가지 않게 손으로 바닥을 길게 밀어요. 호흡은 배로 편하게 쉬어요.",
    mistake: "엉덩이를 들고 무릎을 펴는 것, 목을 세게 숙여 어깨가 뼈에 걸리는 것, 숨을 참는 것.",
    homeAlternative: "매트가 없으면 침대 위나 수건을 깔고 해도 돼요. 이마가 닿지 않으면 팔꿈치를 굽혀 손등 위에 이마를 올려요.",
    specs: same({ sets: 2, reps: "30초", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "after",
    frameSeeds: [
      ["1. 준비", "무릎을 꿇고 엉덩이를 뒤꿈치로 내려요.", "low"],
      ["2. 동작", "상체를 숙여 이마를 내리고 두 팔을 앞으로 길게 뻗어요.", "peak"],
      ["3. 마무리", "손으로 바닥을 밀며 허리와 등을 길게 늘여 숨 쉬어요.", "hold"],
    ],
  },
  {
    id: "foam-roller-calf",
    name: "폼롤러 종아리 풀기",
    shortName: "폼롤러 종아리",
    category: "stretch",
    bodyPart: "종아리 · 아킬레스",
    targetMuscleLabel: "종아리",
    equipment: "폼롤러",
    difficulty: 1,
    howTo: [
      "매트에 앉아 두 다리를 앞으로 뻗고, 양손을 뒤로 짚어 상체를 받쳐요. 폼롤러를 한쪽 종아리 뒤에 대요.",
      "엉덩이를 살짝 들고, 종아리를 폼롤러 위에 올린 채 몸을 앞뒤로 밀며 발목 위부터 무릎 아래까지 천천히 구릅니다.",
      "아픈 지점에서는 잠시 멈춰 20~30초 누르듯 버틴 뒤, 반대쪽 종아리도 똑같이 풀어요.",
    ],
    checkpoint: "통증이 '아프다'가 아니라 '시원하게 뭉친다' 정도여야 해요. 발목 근처 뼈와 아킬레스건은 피하고 종아리 살만 천천히 굴러요.",
    mistake: "정강이·발목뼈처럼 뼈가 있는 곳을 세게 누르는 것, 엉덩이를 들지 않아 롤러가 밀리지 않는 것, 아픈 걸 참으며 빠르게 굴리는 것.",
    homeAlternative: "폼롤러가 없으면 테니스공이나 생수병에 물을 채워 굴려요. 서서 하는 게 편하면 벽에 기대 앉아 종아리만 올렸다 내렸다 해요.",
    specs: same({ sets: 2, reps: "왕복 30초(좌우)", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "after",
    frameSeeds: [
      ["1. 준비", "매트에 앉아 다리를 뻗고 양손을 뒤로 짚어 종아리에 롤러를 대요.", "low"],
      ["2. 동작", "엉덩이를 살짝 들고 종아리를 폼롤러 위에서 천천히 굴러요.", "peak"],
      ["3. 마무리", "아픈 지점에서 잠시 멈춰 천천히 압박을 풀어요.", "hold"],
    ],
  },
  /* ---------------- A-8. 8차 배치 (26종) — 하체 7 + 발목·종아리 2 + 코어 8 + 워밍업 6 + 스트레칭 3 ---------------- */
  {
    id: "box-squat-touch",
    name: "터치 앤 고 박스 스쿼트",
    shortName: "박스 스쿼트",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "맨몸 (박스·의자)",
    difficulty: 2,
    howTo: [
      "무릎 높이 정도의 튼튼한 박스나 의자 앞에 서서 두 발을 어깨너비로 벌리고 가슴을 세워요.",
      "엉덩이를 뒤로 빼며 천천히 앉아서 엉덩이가 박스 윗면에 살짝 닿을 때까지만 내려가요. 이때 두 팔은 앞으로 나란히 뻗어요.",
      "박스에 닿는 순간 반동 없이 발바닥으로 바닥을 밀어 곧바로 일어나요. 앉았다 일어나기를 반복해요.",
    ],
    checkpoint: "박스에 툭 앉아 쉬지 말고 닿자마자 올라와요! 무릎은 발끝 방향으로, 등은 곧게 펴고 허리를 굽히지 않아요.",
    mistake: "박스에 떨어지듯 앉는 것, 반동으로 튕겨 일어나는 것, 뒤꿈치가 들리는 것.",
    homeAlternative: "박스가 없으면 낮은 의자나 두꺼운 책을 쌓아 써요. 낮을수록 쉽고, 깊이 앉을수록 힘들어요.",
    specs: {
      base: { sets: 2, reps: "8회", restSec: 45 },
      build: { sets: 3, reps: "10회", restSec: 45 },
      peak: { sets: 3, reps: "12회", restSec: 45 },
      taper: { sets: 2, reps: "8회", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "박스 앞에 서서 두 발을 어깨너비로 벌리고 가슴을 세워요.", "low"],
      ["2. 동작", "엉덩이를 뒤로 빼며 앉아 엉덩이가 박스에 살짝 닿게 내려가요.", "peak"],
      ["3. 마무리", "박스에 닿자마자 발바닥으로 밀어 곧바로 일어나요.", "hold"],
    ],
  },
  {
    id: "squat-jump",
    name: "스쿼트 점프",
    shortName: "스쿼트 점프",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이 · 종아리",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "맨몸",
    difficulty: 3,
    howTo: [
      "두 발을 어깨너비로 벌리고 서서, 엉덩이를 뒤로 빼며 스쿼트 자세로 내려가요. 두 팔은 뒤로 보내요.",
      "발바닥 전체로 바닥을 힘껏 밀며 두 팔을 앞위로 휘저어 공중으로 높이 뛰어요. 공중에서 무릎과 발목을 쭉 펴요.",
      "발 앞쪽으로 먼저 가볍게 착지한 뒤 무릎을 굽혀 부드럽게 스쿼트 자세로 내려와 충격을 흡수해요.",
    ],
    checkpoint: "착지할 때 쿵 소리 나지 않게 무릎을 굽혀 부드럽게 받아요! 무릎이 안쪽으로 모이지 않게 발끝 방향으로 둬요.",
    mistake: "등을 굽힌 채 뛰는 것, 착지 때 무릎을 뻣뻣하게 펴고 떨어지는 것, 뒤꿈치로 먼저 착지하는 것.",
    homeAlternative: "점프가 부담스러우면 발뒤꿈치를 들지 않고 빠르게 일어서는 동작만 해요. 매트를 깔면 소리와 충격이 줄어요.",
    specs: {
      base: { sets: 2, reps: "6회", restSec: 60 },
      build: { sets: 3, reps: "8회", restSec: 60 },
      peak: { sets: 3, reps: "10회", restSec: 60 },
      taper: { sets: 2, reps: "6회", restSec: 60 },
    },
    highLoad: true,
    jump: true,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "스쿼트 자세로 내려가며 두 팔을 뒤로 보내요.", "low"],
      ["2. 동작", "발바닥으로 바닥을 밀며 팔을 앞위로 휘저어 높이 뛰어요.", "peak"],
      ["3. 마무리", "발 앞쪽으로 착지해 무릎을 굽히며 부드럽게 내려와요.", "hold"],
    ],
  },
  {
    id: "curtsy-lunge",
    name: "뒤로 교차 내딛는 런지 (커시 런지)",
    shortName: "커시 런지",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "맨몸",
    difficulty: 2,
    howTo: [
      "두 발을 골반 너비로 두고 반듯하게 서요. 두 손은 가슴 앞에서 모아요.",
      "한쪽 다리를 다른 쪽 다리 뒤로 대각선으로 교차해 내딛으면서, 양쪽 무릎을 굽혀 몸을 수직으로 내려가요. 상체는 곧게 세워요.",
      "앞다리 발바닥으로 바닥을 밀어 처음 자리로 돌아와요. 다리를 바꿔 가며 반복해요.",
    ],
    checkpoint: "내려갈 때 앞무릎이 안쪽으로 쓰러지지 않게 발끝 방향을 지켜요. 두 무릎이 90도 가까이 굽혀질 때까지 내려가요.",
    mistake: "상체를 앞으로 숙이는 것, 무릎이 안쪽으로 무너지는 것, 뒷발에 체중을 많이 싣는 것.",
    homeAlternative: "균형이 흔들리면 벽이나 의자를 한 손으로 짚고 해요. 처음에는 뒤로 교차하지 않고 그냥 뒤로 내딛는 런지로 해도 좋아요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "12회(좌우)", restSec: 45 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "두 발을 골반 너비로 두고 두 손을 가슴 앞에 모아요.", "low"],
      ["2. 동작", "한쪽 다리를 뒤로 교차해 내딛고 양 무릎을 굽혀 내려가요.", "peak"],
      ["3. 마무리", "앞다리로 바닥을 밀어 처음 자리로 돌아와요.", "hold"],
    ],
  },
  {
    id: "lateral-lunge",
    name: "옆으로 내딛는 런지 (사이드 런지)",
    shortName: "사이드 런지",
    category: "lower",
    bodyPart: "허벅지 안쪽 · 엉덩이",
    targetMuscleLabel: "허벅지 안쪽 · 엉덩이",
    equipment: "맨몸",
    difficulty: 2,
    howTo: [
      "두 발을 모으고 반듯하게 서요. 두 팔은 가슴 앞으로 나란히 들어요.",
      "한쪽 발을 옆으로 크게 내딛으면서 그쪽 무릎을 굽히고 엉덩이를 뒤로 빼며 앉아요. 반대쪽 다리는 쭉 펴요.",
      "내딛은 발로 바닥을 밀어 가운데로 돌아와요. 반대쪽도 똑같이 내딛어요.",
    ],
    checkpoint: "앉을 때 무릎이 발끝보다 앞으로 나가지 않게 엉덩이를 뒤로 빼요! 펴고 있는 다리는 무릎을 쭉 펴고 발바닥이 바닥에 붙어 있어야 해요.",
    mistake: "상체를 깊게 숙이는 것, 무릎이 안쪽으로 무너지는 것, 두 발이 바닥에서 떨어지는 것.",
    homeAlternative: "옆으로 내딛는 폭을 줄이면 쉬워져요. 손에 물건을 들거나 벽을 짚으면 균형이 잡혀요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "12회(좌우)", restSec: 45 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "두 발을 모으고 서서 두 팔을 가슴 앞으로 들어요.", "low"],
      ["2. 동작", "한쪽 발을 옆으로 크게 내딛고 엉덩이를 뒤로 빼며 앉아요.", "peak"],
      ["3. 마무리", "내딛은 발로 바닥을 밀어 가운데로 돌아와요.", "hold"],
    ],
  },
  {
    id: "band-lateral-walk",
    name: "밴드 옆걸음 (몬스터 워크)",
    shortName: "밴드 옆걸음",
    category: "lower",
    bodyPart: "엉덩이 옆 · 허벅지 바깥",
    targetMuscleLabel: "엉덩이 옆쪽",
    equipment: "미니 밴드",
    difficulty: 2,
    howTo: [
      "미니 밴드를 무릎 위 허벅지에 걸고, 두 발을 골반 너비로 벌린 채 살짝 앉아요. 무릎과 발끝은 앞을 봐요.",
      "밴드가 늘어난 상태를 유지한 채 한쪽 발을 옆으로 내딛고, 다른 발은 밴드에 끌려오지 않게 천천히 따라 붙여요.",
      "같은 방향으로 몇 걸음 옆으로 이동한 뒤, 반대로 돌아와요. 앉은 자세와 등은 끝까지 유지해요.",
    ],
    checkpoint: "무릎이 안쪽으로 모이지 않게 밴드를 옆으로 밀며 벌려요! 상체가 좌우로 흔들리지 않게 배에 힘을 주세요.",
    mistake: "두 발을 모아 밴드를 느슨하게 만드는 것, 상체를 옆으로 기울이며 따라가는 것, 무릎이 안쪽으로 무너지는 것.",
    homeAlternative: "미니 밴드가 없으면 긴 수건을 무릎에 걸고 옆으로 당기며 해요. 밴드를 무릎 아래 종아리 쪽에 걸면 더 쉬워요.",
    specs: {
      base: { sets: 2, reps: "10걸음", restSec: 30 },
      build: { sets: 3, reps: "12걸음", restSec: 30 },
      peak: { sets: 3, reps: "15걸음", restSec: 30 },
      taper: { sets: 2, reps: "10걸음", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "미니 밴드를 무릎 위에 걸고 두 발을 벌려 살짝 앉아요.", "low"],
      ["2. 동작", "밴드를 늘린 채 한 발을 옆으로 내딛고 다른 발을 따라 붙여요.", "peak"],
      ["3. 마무리", "같은 방향으로 몇 걸음 옆으로 이동한 뒤 반대로 돌아와요.", "hold"],
    ],
  },
  {
    id: "single-leg-hip-hinge",
    name: "한 발 맨몸 힙 힌지",
    shortName: "한 발 힙 힌지",
    category: "lower",
    bodyPart: "엉덩이 · 허벅지 뒤",
    targetMuscleLabel: "엉덩이 · 허벅지 뒤",
    equipment: "맨몸",
    difficulty: 2,
    howTo: [
      "한 발로 서서 무릎을 살짝 굽히고 배에 힘을 줘요. 다른 쪽 발은 바닥에서 살짝 들어요.",
      "뒤로 든 다리와 상체를 일직선으로 유지한 채, 엉덩이를 뒤로 밀며 상체를 바닥과 나란해질 때까지 숙여요. 두 팔은 아래로 늘어뜨려요.",
      "엉덩이에 힘을 주며 엉덩이를 앞으로 밀어 처음 서 있는 자세로 돌아와요. 한쪽을 다 하면 다리를 바꿔요.",
    ],
    checkpoint: "등이 동그랗게 말리지 않게 허리를 곧게 펴요! 균형이 흔들려도 골반이 옆으로 돌지 않게 두 엉덩이 높이를 맞춰요.",
    mistake: "무릎만 굽혀 스쿼트처럼 하는 것, 허리를 둥글게 말아 숙이는 것, 뒤로 든 발이 땅에 닿는 것.",
    homeAlternative: "균형이 어려우면 벽을 한 손으로 짚고 해요. 무릎을 조금 굽힌 상태로 작게 숙여도 좋아요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "12회(좌우)", restSec: 45 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "한 발로 서서 다른 발을 살짝 들고 배에 힘을 줘요.", "low"],
      ["2. 동작", "엉덩이를 뒤로 밀며 상체와 든 다리를 일직선으로 숙여요.", "peak"],
      ["3. 마무리", "엉덩이에 힘을 주며 처음 서 있는 자세로 돌아와요.", "hold"],
    ],
  },
  {
    id: "hip-airplane",
    name: "힙 에어플레인 (한 발로 골반 회전)",
    shortName: "힙 에어플레인",
    category: "lower",
    bodyPart: "엉덩이 · 고관절",
    targetMuscleLabel: "엉덩이 · 골반",
    equipment: "맨몸",
    difficulty: 3,
    howTo: [
      "한 발로 서서 상체를 앞으로 숙이고 뒤로 든 다리를 일직선으로 펴요. 두 손은 바닥을 향해 늘어뜨려요.",
      "선 다리는 그대로 두고, 상체와 골반을 한 덩어리처럼 돌려 뒤로 든 다리를 옆으로 살짝 들어 올리며 배와 가슴이 옆으로 열리게 해요.",
      "잠시 멈췄다가 골반을 다시 아래로 천천히 돌려 처음 자세로 돌아와요. 한쪽을 다 하면 다리를 바꿔요.",
    ],
    checkpoint: "선 다리 무릎과 발목이 흔들리지 않게 축을 단단히 잡아요! 허리를 꺾지 말고 골반과 어깨가 함께 돌아가야 해요.",
    mistake: "허리만 심하게 꺾어 다리를 올리는 것, 골반이 옆으로 무너지는 것, 선 다리 무릎이 완전히 잠기는 것.",
    homeAlternative: "벽을 한 손으로 짚고 회전 폭을 작게 시작해요. 균형이 잘 잡히면 손을 등 뒤로 보내요.",
    specs: {
      base: { sets: 2, reps: "6회(좌우)", restSec: 45 },
      build: { sets: 3, reps: "6회(좌우)", restSec: 45 },
      peak: { sets: 3, reps: "8회(좌우)", restSec: 45 },
      taper: { sets: 2, reps: "6회(좌우)", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "한 발로 서서 상체를 숙이고 뒤로 든 다리를 곧게 펴요.", "low"],
      ["2. 동작", "골반과 상체를 함께 돌려 뒤로 든 다리를 옆으로 열어요.", "peak"],
      ["3. 마무리", "골반을 천천히 아래로 돌려 처음 자세로 돌아와요.", "hold"],
    ],
  },
  {
    id: "heel-walk",
    name: "뒤꿈치로 걷기",
    shortName: "뒤꿈치 걷기",
    category: "ankle",
    bodyPart: "정강이 · 발목",
    targetMuscleLabel: "정강이 앞 · 발목",
    equipment: "맨몸",
    difficulty: 1,
    howTo: [
      "두 발을 골반 너비로 두고 반듯하게 서서 시선은 앞을 봐요.",
      "두 발의 앞부분과 발가락을 최대한 위로 들어 올려 뒤꿈치에만 체중을 실어요.",
      "발가락을 든 채로 뒤꿈치부터 내디디며 제자리에서 걷거나 천천히 앞으로 걸어요.",
    ],
    checkpoint: "발가락이 바닥에 닿지 않게 계속 위로 들어 올린 채로 걸어요! 정강이 앞이 뻐근하게 느껴지면 제대로 하는 거예요.",
    mistake: "발가락을 조금만 들고 금방 바닥에 닿는 것, 상체를 뒤로 젖히는 것, 무릎을 굽혀 걷는 것.",
    homeAlternative: "균형이 어려우면 벽을 한 손으로 짚고 해요. 발가락을 들기 힘들면 작게 시작해도 괜찮아요.",
    specs: {
      base: { sets: 2, reps: "10걸음", restSec: 30 },
      build: { sets: 3, reps: "15걸음", restSec: 30 },
      peak: { sets: 3, reps: "20걸음", restSec: 30 },
      taper: { sets: 2, reps: "10걸음", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "두 발을 골반 너비로 두고 반듯하게 서요.", "low"],
      ["2. 동작", "두 발의 앞부분과 발가락을 위로 최대한 들어 올려요.", "peak"],
      ["3. 마무리", "발가락을 든 채로 뒤꿈치부터 내디디며 걸어요.", "hold"],
    ],
  },
  {
    id: "toe-walk",
    name: "발끝으로 걷기",
    shortName: "발끝 걷기",
    category: "ankle",
    bodyPart: "종아리 · 발목",
    targetMuscleLabel: "종아리 · 발바닥",
    equipment: "맨몸",
    difficulty: 1,
    howTo: [
      "두 발을 골반 너비로 두고 반듯하게 서서 배에 살짝 힘을 줘요.",
      "두 발의 뒤꿈치를 최대한 높이 들어 올려 발볼과 발가락으로만 서요.",
      "뒤꿈치를 계속 높이 든 채로 발끝부터 내디디며 제자리에서 걷거나 천천히 앞으로 걸어요.",
    ],
    checkpoint: "뒤꿈치가 바닥에 닿지 않게 높이 들고 걸어요! 발목이 바깥으로 꺾이지 않게 정면을 향하게 두세요.",
    mistake: "걸을 때마다 뒤꿈치가 바닥에 닿는 것, 발목이 안쪽이나 바깥쪽으로 꺾이는 것, 상체가 좌우로 흔들리는 것.",
    homeAlternative: "균형이 어려우면 벽을 한 손으로 짚고 해요. 발가락에 힘이 잘 안 들어가면 발끝을 살짝만 들고 작게 걸어요.",
    specs: {
      base: { sets: 2, reps: "10걸음", restSec: 30 },
      build: { sets: 3, reps: "15걸음", restSec: 30 },
      peak: { sets: 3, reps: "20걸음", restSec: 30 },
      taper: { sets: 2, reps: "10걸음", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "두 발을 골반 너비로 두고 반듯하게 서요.", "low"],
      ["2. 동작", "두 발의 뒤꿈치를 높이 들어 올려 발끝으로만 서요.", "peak"],
      ["3. 마무리", "뒤꿈치를 높이 든 채로 발끝부터 내디디며 걸어요.", "hold"],
    ],
  },
  {
    id: "side-plank-hip-dip",
    name: "사이드 플랭크 힙 딥",
    shortName: "사이드 플랭크 힙 딥",
    category: "core",
    bodyPart: "옆구리 · 허리",
    targetMuscleLabel: "옆구리 · 코어",
    equipment: "맨몸 (매트)",
    difficulty: 2,
    howTo: [
      "옆으로 누워 아래쪽 팔꿈치를 어깨 바로 아래에 두고, 두 다리를 포개어 곧게 펴요. 위쪽 손은 허리에 올려요.",
      "팔꿈치와 발 옆면으로 바닥을 밀어 골반을 높이 들어 올려, 머리부터 발까지 일직선이 되는 사이드 플랭크를 만들어요.",
      "어깨는 그대로 두고 골반만 아래로 천천히 내려 바닥에 살짝 닿기 직전까지 갔다가 다시 높이 올려요. 반대쪽도 똑같이 해요.",
    ],
    checkpoint: "내려가고 올라갈 때 어깨와 팔꿈치 위치가 흔들리지 않게 해요! 골반이 앞뒤로 돌지 않게 몸을 옆으로 반듯하게 세워요.",
    mistake: "골반을 살짝만 움직여 동작이 작아지는 것, 몸이 앞이나 뒤로 기우는 것, 목을 축 늘어뜨리는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해요. 힘들면 두 무릎을 굽혀 무릎을 바닥에 대고 하는 쉬운 변형으로 해요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 30 },
      build: { sets: 3, reps: "10회(좌우)", restSec: 30 },
      peak: { sets: 3, reps: "12회(좌우)", restSec: 30 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "옆으로 누워 팔꿈치를 어깨 아래에 두고 다리를 포개요.", "low"],
      ["2. 동작", "팔꿈치로 바닥을 밀어 골반을 높이 들어 사이드 플랭크를 해요.", "peak"],
      ["3. 마무리", "어깨는 그대로 두고 골반만 아래로 천천히 내렸다 올려요.", "hold"],
    ],
  },
  {
    id: "superman",
    name: "슈퍼맨 (엎드려 팔다리 들기)",
    shortName: "슈퍼맨",
    category: "core",
    bodyPart: "허리 · 엉덩이 · 등",
    targetMuscleLabel: "허리 · 엉덩이",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "매트에 엎드려 두 팔을 머리 위로 길게 뻗고 두 다리도 곧게 펴요. 이마는 바닥을 봐요.",
      "숨을 내쉬며 두 팔과 가슴, 두 다리를 동시에 바닥에서 높이 들어 올려요. 시선은 아래를 유지해요.",
      "1~2초 멈췄다가 천천히 바닥에 내려놓아요. 반복해요.",
    ],
    checkpoint: "고개를 쳐들지 말고 목과 등을 일직선으로 유지해요! 엉덩이에 힘을 주고 허리로만 꺾어 올리지 않아요.",
    mistake: "고개를 위로 꺾어 목이 아픈 것, 팔만 들고 다리는 그대로 두는 것, 반동으로 휙 들어 올리는 것.",
    homeAlternative: "매트가 없으면 수건을 깔거나 침대 위에서 해요. 허리가 불편하면 팔과 다리를 번갈아 가며 들어요.",
    specs: {
      base: { sets: 2, reps: "10회", restSec: 30 },
      build: { sets: 3, reps: "12회", restSec: 30 },
      peak: { sets: 3, reps: "15회", restSec: 30 },
      taper: { sets: 2, reps: "10회", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "매트에 엎드려 두 팔을 머리 위로 뻗고 두 다리를 펴요.", "low"],
      ["2. 동작", "두 팔과 가슴, 두 다리를 동시에 바닥에서 들어 올려요.", "peak"],
      ["3. 마무리", "1~2초 멈췄다가 천천히 바닥에 내려놓아요.", "hold"],
    ],
  },
  {
    id: "plank-up-down",
    name: "플랭크 업다운",
    shortName: "플랭크 업다운",
    category: "core",
    bodyPart: "코어 · 어깨",
    targetMuscleLabel: "코어 · 어깨",
    equipment: "맨몸 (매트)",
    difficulty: 2,
    howTo: [
      "매트에 손을 어깨 바로 아래에 두고 두 팔을 곧게 편 높은 플랭크 자세를 만들어요. 머리부터 발끝까지 일직선이에요.",
      "골반이 흔들리지 않게 배에 힘을 준 채, 한쪽 팔꿈치를 바닥에 내려놓고 다른 쪽 팔꿈치도 내려놓아 전완 플랭크가 돼요.",
      "다시 한쪽 손바닥부터 바닥을 밀어 높은 플랭크로 올라와요. 손 순서를 바꿔 가며 반복해요.",
    ],
    checkpoint: "골반이 아래로 축 처지거나 위로 솟지 않게 배와 엉덩이에 힘을 주세요! 엉덩이를 좌우로 흔들지 말고 천천히 해요.",
    mistake: "엉덩이가 위로 솟는 것, 손을 대끼며 세게 내려놓는 것, 허리가 꺾여 배가 아래로 떨어지는 것.",
    homeAlternative: "벽에 손을 대고 서서 하는 쉬운 업다운이나, 무릎을 바닥에 댄 플랭크로 대신해요. 매트가 없으면 수건을 깔아요.",
    specs: {
      base: { sets: 2, reps: "6회", restSec: 45 },
      build: { sets: 3, reps: "8회", restSec: 45 },
      peak: { sets: 3, reps: "10회", restSec: 45 },
      taper: { sets: 2, reps: "6회", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "손을 어깨 아래에 두고 머리부터 발끝까지 일직선인 플랭크를 해요.", "low"],
      ["2. 동작", "한쪽 팔꿈치씩 바닥에 내려놓아 전완 플랭크로 내려가요.", "peak"],
      ["3. 마무리", "한쪽 손바닥씩 바닥을 밀어 높은 플랭크로 올라와요.", "hold"],
    ],
  },
  {
    id: "reverse-crunch",
    name: "리버스 크런치",
    shortName: "리버스 크런치",
    category: "core",
    bodyPart: "배 · 허리",
    targetMuscleLabel: "복부 아래쪽",
    equipment: "맨몸 (매트)",
    difficulty: 2,
    howTo: [
      "등을 대고 누워 두 팔을 몸 옆 바닥에 붙이고, 두 무릎을 굽혀 90도로 들어 올려요.",
      "배에 힘을 주며 무릎을 가슴 쪽으로 당기면서 골반과 허리 아래쪽을 바닥에서 살짝 말아 올려요.",
      "잠시 멈췄다가 두 무릎을 천천히 바닥 쪽으로 내려요. 발이 바닥에 닿기 전에 다시 올려요.",
    ],
    checkpoint: "무릎을 당길 때 반동으로 다리를 휙 휘두르지 말고, 골반이 말려 올라가는 느낌으로 배 아래쪽에 힘을 주세요!",
    mistake: "다리만 앞뒤로 차는 것, 허리를 바닥에서 과하게 젖히며 내리는 것, 목으로 힘을 주는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해요. 허리가 불편하면 골반을 살짝만 들어 올려 동작을 작게 해요.",
    specs: {
      base: { sets: 2, reps: "8회", restSec: 30 },
      build: { sets: 3, reps: "10회", restSec: 30 },
      peak: { sets: 3, reps: "12회", restSec: 30 },
      taper: { sets: 2, reps: "8회", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "누워서 두 팔을 바닥에 붙이고 무릎을 90도로 들어 올려요.", "low"],
      ["2. 동작", "무릎을 가슴 쪽으로 당기며 골반과 허리 아래를 말아 올려요.", "peak"],
      ["3. 마무리", "두 무릎을 천천히 내리다가 바닥에 닿기 전에 다시 올려요.", "hold"],
    ],
  },
  {
    id: "bicycle-crunch",
    name: "바이시클 크런치",
    shortName: "바이시클 크런치",
    category: "core",
    bodyPart: "복부 · 옆구리",
    targetMuscleLabel: "복부 · 옆구리",
    equipment: "맨몸 (매트)",
    difficulty: 2,
    howTo: [
      "등을 대고 누워 두 손을 머리 뒤에 가볍게 얹고, 두 다리를 들어 무릎을 90도로 굽혀요.",
      "한쪽 무릎을 가슴 쪽으로 당기면서 반대쪽 팔꿈치를 그 무릎 쪽으로 비틀어 뻗어요. 다른 다리는 쭉 펴요.",
      "다리를 바꿔 가며 자전거를 타듯 번갈아 굴려요. 머리는 손으로 밀지 말고 배의 힘으로 들어 올려요.",
    ],
    checkpoint: "상체를 크게 일으키지 말고 어깨와 등 위쪽만 바닥에서 띄워요! 팔꿈치로 무릎을 당기 듯 몸통을 비틀어요.",
    mistake: "목을 손으로 잡아당기는 것, 다리만 빠르게 번갈아 차는 것, 등이 바닥에 붙어 굽혀지지 않는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해요. 목이 불편하면 두 손을 머리 뒤가 아니라 가슴 앞에 모으고 해요.",
    specs: {
      base: { sets: 2, reps: "10회(좌우)", restSec: 30 },
      build: { sets: 3, reps: "12회(좌우)", restSec: 30 },
      peak: { sets: 3, reps: "15회(좌우)", restSec: 30 },
      taper: { sets: 2, reps: "10회(좌우)", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "누워서 두 손을 머리 뒤에 얹고 두 무릎을 90도로 들어요.", "low"],
      ["2. 동작", "한쪽 무릎을 당기며 반대쪽 팔꿈치를 무릎 쪽으로 비틀어요.", "peak"],
      ["3. 마무리", "다리를 바꿔 가며 자전거 타듯 번갈아 굴려요.", "hold"],
    ],
  },
  {
    id: "side-lying-leg-lift",
    name: "옆으로 누워 다리 들기",
    shortName: "옆누워 다리 들기",
    category: "core",
    bodyPart: "엉덩이 옆 · 허벅지 바깥",
    targetMuscleLabel: "엉덩이 옆쪽",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "옆으로 누워 머리를 아래쪽 팔 위에 올리고, 두 다리를 곧게 펴서 포개요. 몸은 일직선으로 세워요.",
      "골반이 뒤로 굴러가지 않게 배에 힘을 준 채, 위쪽 다리를 곧게 편 상태로 45도 정도 천천히 들어 올려요.",
      "1초 멈췄다가 천천히 아래 다리 위에 내려놓아요. 반대쪽도 똑같이 해요.",
    ],
    checkpoint: "다리를 들어 올릴 때 골반이 뒤로 젖혀지지 않게 배 앞쪽이 바닥을 향하게 해요! 발끝은 정면을 향하게 둬요.",
    mistake: "골반을 뒤로 굴리며 다리를 앞으로 차는 것, 허리를 꺾어 다리를 높이 올리는 것, 반동으로 빠르게 흔드는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해요. 벽에 등을 대고 누워 벽을 따라 다리를 미끄러뜨려 올려도 좋아요.",
    specs: {
      base: { sets: 2, reps: "12회(좌우)", restSec: 30 },
      build: { sets: 3, reps: "15회(좌우)", restSec: 30 },
      peak: { sets: 3, reps: "18회(좌우)", restSec: 30 },
      taper: { sets: 2, reps: "12회(좌우)", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "옆으로 누워 머리를 팔 위에 올리고 두 다리를 곧게 펴요.", "low"],
      ["2. 동작", "골반을 세운 채 위쪽 다리를 곧게 펴서 45도로 들어 올려요.", "peak"],
      ["3. 마무리", "1초 멈췄다가 아래 다리 위에 천천히 내려놓아요.", "hold"],
    ],
  },
  {
    id: "suitcase-carry",
    name: "한 손 무게 들고 걷기 (수트케이스 캐리)",
    shortName: "수트케이스 캐리",
    category: "core",
    bodyPart: "옆구리 · 코어 · 악력",
    targetMuscleLabel: "옆구리 · 코어",
    equipment: "덤벨·케틀벨",
    difficulty: 2,
    howTo: [
      "한 손에 덤벨이나 케틀벨을 들고 팔을 몸 옆에 곧게 늘어뜨린 채 반듯하게 서요. 다른 손은 편하게 둬요.",
      "무게가 한쪽에 쏠려도 어깨가 기울지 않게, 배와 옆구리에 힘을 주며 곧은 자세를 유지해요.",
      "천천히 앞으로 걸어요. 몸이 무게 쪽으로 기울지 않는 것이 핵심이에요. 한쪽을 다 하면 손을 바꿔요.",
    ],
    checkpoint: "무게를 든 쪽 어깨가 아래로 처지지 않게 양쪽 어깨 높이를 같게 유지해요! 몸이 무게 쪽으로 기울지 않게 배에 힘을 주세요.",
    mistake: "몸을 무게 반대쪽으로 크게 기울이는 것, 어깨를 으쓱하게 올리는 것, 걸을 때 상체를 흔드는 것.",
    homeAlternative: "무게가 부담스러우면 생수병에 물을 담아 써요. 걷기 공간이 없으면 제자리에서 한 발씩 무릎을 들어 올리며 서 있어도 좋아요.",
    specs: {
      base: { sets: 2, reps: "20걸음", restSec: 45 },
      build: { sets: 3, reps: "25걸음", restSec: 45 },
      peak: { sets: 3, reps: "30걸음", restSec: 45 },
      taper: { sets: 2, reps: "20걸음", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "한 손에 무게를 들고 팔을 늘어뜨린 채 반듯하게 서요.", "low"],
      ["2. 동작", "어깨 높이를 같게 유지하며 배와 옆구리에 힘을 줘요.", "peak"],
      ["3. 마무리", "몸이 무게 쪽으로 기울지 않게 천천히 걸어요.", "hold"],
    ],
  },
  {
    id: "dumbbell-side-bend",
    name: "덤벨 옆구리 굽히기",
    shortName: "덤벨 사이드 벤드",
    category: "core",
    bodyPart: "옆구리 · 허리",
    targetMuscleLabel: "옆구리",
    equipment: "덤벨",
    difficulty: 1,
    howTo: [
      "한 손에 덤벨을 들고 팔을 몸 옆에 늘어뜨린 채 발을 골반 너비로 벌리고 서요. 다른 손은 허리에 올려요.",
      "골반과 다리는 그대로 두고, 상체를 무게 든 쪽 옆으로 천천히 굽혀 덤벨이 무릎 옆까지 내려가게 해요.",
      "옆구리에 힘을 주며 상체를 다시 반듯하게 세워요. 반복한 뒤 손을 바꿔요.",
    ],
    checkpoint: "허리를 앞뒤로 굽히지 말고 몸을 옆으로만 움직여요! 올라올 때 반동으로 튕기지 말고 옆구리 힘으로 천천히 세워요.",
    mistake: "상체를 앞으로 숙이는 것, 골반을 옆으로 밀며 굽히는 것, 무게를 들지 않은 채 빨리 흔드는 것.",
    homeAlternative: "무게가 없으면 생수병에 물을 담거나 아예 맨손으로 엉덩이에 손을 대고 해요. 허리가 아프면 중량 없이 작게 해요.",
    specs: {
      base: { sets: 2, reps: "12회(좌우)", restSec: 30 },
      build: { sets: 3, reps: "12회(좌우)", restSec: 30 },
      peak: { sets: 3, reps: "15회(좌우)", restSec: 30 },
      taper: { sets: 2, reps: "12회(좌우)", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "한 손에 덤벨을 들고 발을 골반 너비로 벌려 서요.", "low"],
      ["2. 동작", "상체를 무게 든 쪽 옆으로 천천히 굽혀 내려가요.", "peak"],
      ["3. 마무리", "옆구리 힘으로 상체를 다시 반듯하게 세워요.", "hold"],
    ],
  },
  {
    id: "worlds-greatest-stretch",
    name: "월즈 그레이티스트 스트레칭",
    shortName: "월즈 그레이티스트",
    category: "warmup",
    bodyPart: "고관절 · 허벅지 · 등",
    targetMuscleLabel: "고관절 · 허벅지 안쪽",
    equipment: "맨몸 (매트)",
    difficulty: 2,
    howTo: [
      "앞으로 크게 내딛어 앞무릎을 90도로 굽히고 뒷무릎을 바닥 가까이 내려 깊은 런지 자세를 만들어요.",
      "앞발 안쪽과 바깥쪽 바닥에 양손을 짚고, 가슴을 열며 한쪽 팔을 위로 뻗어 시선이 손을 따라가게 해요.",
      "잠시 멈췄다가 손을 다시 바닥에 내려놓고 상체를 세워요. 반대쪽도 똑같이 해요.",
    ],
    checkpoint: "골반이 위로 솟지 않게 배에 힘을 주고, 팔을 뻗을 때 가슴이 천장을 향하도록 크게 열어요!",
    mistake: "등을 굽힌 채 팔만 드는 것, 뒷무릎이 바닥에서 너무 떠 있는 것, 반동으로 빠르게 움직이는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해요. 바닥에 손이 닿기 어려우면 앞발 위에 손을 짚고 팔만 위로 뻗어요.",
    specs: same({ sets: 2, reps: "6회(좌우)", restSec: 20 }),
    highLoad: false,
    jump: false,
    timing: "before",
    frameSeeds: [
      ["1. 준비", "앞으로 크게 내딛어 뒷무릎을 바닥 가까이 내린 깊은 런지를 해요.", "low"],
      ["2. 동작", "양손을 바닥에 짚고 한쪽 팔을 위로 뻗어 가슴을 열어요.", "peak"],
      ["3. 마무리", "손을 바닥에 내려놓고 상체를 세워 반대쪽으로 바꿔요.", "hold"],
    ],
  },
  {
    id: "knee-hug-walk",
    name: "무릎 안아 올리며 걷기",
    shortName: "무릎 안아 걷기",
    category: "warmup",
    bodyPart: "고관절 · 엉덩이",
    targetMuscleLabel: "엉덩이 · 고관절",
    equipment: "맨몸",
    difficulty: 1,
    howTo: [
      "두 발을 골반 너비로 두고 반듯하게 서서 배에 살짝 힘을 줘요.",
      "한쪽 무릎을 가슴 높이로 크게 들어 올리고, 양손을 깍지 끼어 무릎 아래를 감싼 뒤 가슴 쪽으로 천천히 당겨요.",
      "잠시 멈췄다가 발을 바닥에 내려놓고 반대쪽 무릎도 똑같이 들어 올려요. 번갈아 가며 걸어요.",
    ],
    checkpoint: "무릎을 당길 때 등을 굽히지 말고 곧게 세워요! 서 있는 다리는 곧게 펴고 발바닥 전체로 바닥을 단단히 밀어요.",
    mistake: "등을 굽혀 상체로 무릎을 가져오는 것, 서 있는 다리의 무릎이 굽는 것, 반동으로 무릎을 튀기듯 올리는 것.",
    homeAlternative: "균형이 어려우면 벽을 한 손으로 짚고 해요. 걷기 공간이 없으면 제자리에서 번갈아 해요.",
    specs: same({ sets: 2, reps: "8회(좌우)", restSec: 20 }),
    highLoad: false,
    jump: false,
    timing: "before",
    frameSeeds: [
      ["1. 준비", "두 발을 골반 너비로 두고 반듯하게 서요.", "low"],
      ["2. 동작", "한쪽 무릎을 가슴 높이로 올리고 양손으로 감싸 가슴 쪽으로 당겨요.", "peak"],
      ["3. 마무리", "발을 내려놓고 반대쪽 무릎도 번갈아 들어 올려요.", "hold"],
    ],
  },
  {
    id: "butt-kick",
    name: "뒤꿈치로 엉덩이 차며 걷기",
    shortName: "엉덩이 차기",
    category: "warmup",
    bodyPart: "허벅지 앞 · 허벅지 뒤",
    targetMuscleLabel: "허벅지 뒤",
    equipment: "맨몸",
    difficulty: 1,
    howTo: [
      "두 발을 골반 너비로 두고 반듯하게 서서 두 팔은 몸 옆에 가볍게 둬요.",
      "상체는 곧게 세우고 한쪽 무릎을 굽혀 뒤꿈치를 엉덩이 쪽으로 가볍게 차 올려요.",
      "발을 바닥에 내려놓고 반대쪽 뒤꿈치도 똑같이 차 올려요. 제자리에서 가볍게 걷거나 천천히 앞으로 걸어요.",
    ],
    checkpoint: "허벅지가 앞으로 올라오지 않게 몸 옆에 수직으로 두고, 뒤꿈치만 엉덩이 쪽으로 당겨요! 상체를 앞으로 숙이지 않아요.",
    mistake: "등을 굽히고 허리를 뒤로 젖히는 것, 무릎을 크게 앞으로 들어 올리는 것, 발이 엉덩이에 닿지 않게 대충 차는 것.",
    homeAlternative: "균형이 어려우면 벽을 한 손으로 짚고 해요. 뛰지 말고 천천히 제자리에서 해도 좋아요.",
    specs: same({ sets: 2, reps: "10회(좌우)", restSec: 20 }),
    highLoad: false,
    jump: false,
    timing: "before",
    frameSeeds: [
      ["1. 준비", "두 발을 골반 너비로 두고 반듯하게 서요.", "low"],
      ["2. 동작", "무릎을 굽혀 뒤꿈치를 엉덩이 쪽으로 가볍게 차 올려요.", "peak"],
      ["3. 마무리", "발을 내려놓고 반대쪽 뒤꿈치도 번갈아 차 올려요.", "hold"],
    ],
  },
  {
    id: "arm-circle",
    name: "팔 돌리기",
    shortName: "팔 돌리기",
    category: "warmup",
    bodyPart: "어깨 · 팔",
    targetMuscleLabel: "어깨",
    equipment: "맨몸",
    difficulty: 1,
    howTo: [
      "두 발을 어깨너비로 벌리고 반듯하게 서요. 두 팔은 옆으로 나란히 들어 어깨 높이로 맞춰요.",
      "두 팔을 곧게 편 채 앞으로 크게 원을 그리며 천천히 돌려요. 팔이 앞, 위, 뒤 순서로 지나가요.",
      "같은 방향으로 여러 번 돌린 뒤, 반대로도 돌려요. 몸통은 흔들리지 않게 고정해요.",
    ],
    checkpoint: "어깨가 으쓱 올라가지 않게 내리고, 팔을 곧게 편 채 크고 천천히 돌려요! 배와 등은 흔들리지 않게 잡아요.",
    mistake: "팔을 구부린 채 작게 빙빙 도는 것, 허리를 젖히며 몸을 흔드는 것, 너무 빠르게 팔을 휘두르는 것.",
    homeAlternative: "어깨가 불편하면 팔을 앞으로 나란히 뻗은 채 작은 원만 그려도 좋아요. 앉아서 해도 돼요.",
    specs: same({ sets: 2, reps: "10회(앞·뒤)", restSec: 20 }),
    highLoad: false,
    jump: false,
    timing: "before",
    frameSeeds: [
      ["1. 준비", "두 발을 어깨너비로 벌리고 두 팔을 옆으로 들어요.", "low"],
      ["2. 동작", "두 팔을 곧게 편 채 앞위로 크게 원을 그리며 돌려요.", "peak"],
      ["3. 마무리", "반대 방향으로도 천천히 크게 돌려요.", "hold"],
    ],
  },
  {
    id: "leg-cradle",
    name: "다리 안아 흔들기 (레그 크래들)",
    shortName: "레그 크래들",
    category: "warmup",
    bodyPart: "고관절 · 엉덩이",
    targetMuscleLabel: "엉덩이 · 고관절",
    equipment: "맨몸",
    difficulty: 2,
    howTo: [
      "두 발을 골반 너비로 두고 서서 배에 살짝 힘을 줘요.",
      "한쪽 무릎을 들어 올려 양손을 깍지 끼고, 무릎 아래와 정강이를 감싸 다리를 가슴 쪽으로 당겨요. 발목은 살짝 바깥으로 돌려요.",
      "그 자세로 다리를 좌우로 부드럽게 흔들어 고관절을 풀어 준 뒤 발을 내려놓고 반대쪽도 똑같이 해요.",
    ],
    checkpoint: "등을 곧게 세우고 서 있는 다리로 바닥을 단단히 밟아요! 다리를 당길 때 목과 어깨에 힘이 들어가지 않게 해요.",
    mistake: "등을 굽혀 무릎을 억지로 끌어오는 것, 서 있는 다리의 무릎이 굽는 것, 다리를 거칠게 흔드는 것.",
    homeAlternative: "균형이 어려우면 벽을 한 손으로 짚고 해요. 서서 흔들기 어려우면 매트에 누워서 양손으로 무릎을 안고 흔들어요.",
    specs: same({ sets: 2, reps: "6회(좌우)", restSec: 20 }),
    highLoad: false,
    jump: false,
    timing: "before",
    frameSeeds: [
      ["1. 준비", "두 발을 골반 너비로 두고 반듯하게 서요.", "low"],
      ["2. 동작", "한쪽 무릎을 들고 양손을 깍지 끼어 가슴 쪽으로 당겨요.", "peak"],
      ["3. 마무리", "다리를 좌우로 부드럽게 흔들어 고관절을 풀어요.", "hold"],
    ],
  },
  {
    id: "toy-soldier",
    name: "토이 솔저 (앞차기 걷기)",
    shortName: "토이 솔저",
    category: "warmup",
    bodyPart: "허벅지 뒤 · 고관절",
    targetMuscleLabel: "허벅지 뒤 · 고관절",
    equipment: "맨몸",
    difficulty: 2,
    howTo: [
      "두 발을 골반 너비로 두고 반듯하게 서요. 두 팔은 몸 옆에 둬요.",
      "한쪽 다리를 무릎을 편 채로 앞으로 높이 차 올리며, 반대쪽 팔을 뻗어 발끝에 가볍게 닿게 해요.",
      "차 올린 다리를 바닥에 내려놓고 반대쪽 다리와 팔도 번갈아 앞으로 차 올려요. 걸으며 반복해요.",
    ],
    checkpoint: "차 올리는 다리의 무릎을 끝까지 펴고, 등은 굽히지 말고 약간 뒤로 젖히며 가슴을 펴요! 서 있는 다리는 곧게 세워요.",
    mistake: "무릎을 굽힌 채 발만 앞으로 내미는 것, 등을 둥글게 굽히는 것, 반동으로 몸을 뒤로 젖히며 다리를 휘두르는 것.",
    homeAlternative: "균형이 어려우면 벽을 한 손으로 짚고 차는 높이를 낮춰요. 허벅지 뒤가 뻐근하면 넘어지지 않게 천천히 해요.",
    specs: same({ sets: 2, reps: "8회(좌우)", restSec: 20 }),
    highLoad: false,
    jump: false,
    timing: "before",
    frameSeeds: [
      ["1. 준비", "두 발을 골반 너비로 두고 반듯하게 서요.", "low"],
      ["2. 동작", "한쪽 다리를 무릎을 편 채 앞으로 높이 차 올려요.", "peak"],
      ["3. 마무리", "반대쪽 다리도 번갈아 차 올리며 걸어요.", "hold"],
    ],
  },
  {
    id: "butterfly-stretch",
    name: "나비 스트레칭 (안쪽 허벅지)",
    shortName: "나비 스트레칭",
    category: "stretch",
    bodyPart: "허벅지 안쪽 · 고관절",
    targetMuscleLabel: "허벅지 안쪽",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "매트에 앉아 두 무릎을 굽히고 두 발바닥을 마주 붙여요. 두 손으로 발을 잡아요.",
      "등을 곧게 세운 채 상체를 허리에서부터 천천히 앞으로 숙이며 두 무릎을 바닥 쪽으로 내려요.",
      "허벅지 안쪽이 당기면 그 자리에서 숨을 편하게 쉬며 머물러요. 20~30초 유지해요.",
    ],
    checkpoint: "등을 굽히지 말고 골반부터 앞으로 기울여요! 무릎을 손으로 세게 누르지 말고 무게만 살짝 실어요.",
    mistake: "등을 둥글게 말아 고개만 숙이는 것, 무릎을 세게 눌러 통증이 나는 것, 숨을 참는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해요. 허리가 굽어지면 엉덩이 아래에 수건을 접어 깔고 앉아요.",
    specs: same({ sets: 2, reps: "30초", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "after",
    frameSeeds: [
      ["1. 준비", "매트에 앉아 두 발바닥을 붙이고 두 손으로 발을 잡아요.", "low"],
      ["2. 동작", "등을 곧게 세운 채 상체를 앞으로 숙이며 무릎을 내려요.", "peak"],
      ["3. 마무리", "허벅지 안쪽이 당기는 지점에서 숨 쉬며 유지해요.", "hold"],
    ],
  },
  {
    id: "foot-ball-roll",
    name: "골프볼로 발바닥 풀기",
    shortName: "발바닥 볼 마사지",
    category: "stretch",
    bodyPart: "발바닥 · 아치",
    targetMuscleLabel: "발바닥",
    equipment: "골프볼·테니스볼",
    difficulty: 1,
    howTo: [
      "의자에 앉아 한쪽 발을 바닥에 두고 발바닥 아치 아래에 골프공이나 테니스공을 놓아요.",
      "발로 공을 가볍게 누른 채 앞뒤로 천천히 굴려요. 발가락 아래부터 뒤꿈치 앞까지 골고루 굴려요.",
      "아픈 지점이 나오면 그 위에 잠시 멈춰 누르듯 버틴 뒤, 반대쪽 발도 똑같이 해요.",
    ],
    checkpoint: "통증이 '아프다'가 아니라 '시원하게 뭉친다' 정도가 되게 힘을 조절해요! 뒤꿈치 뼈와 발목은 피하고 발바닥 살만 굴려요.",
    mistake: "뼈가 있는 뒤꿈치를 세게 누르는 것, 아픈 걸 참으며 빠르게 굴리는 것, 서서 체중을 다 실어 누르는 것.",
    homeAlternative: "골프공이 없으면 테니스공이나 뚜껑이 뾰족한 생수병을 얼려 굴려요. 너무 아프면 수건을 한 겹 깔고 굴려요.",
    specs: same({ sets: 2, reps: "왕복 30초(좌우)", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "after",
    frameSeeds: [
      ["1. 준비", "의자에 앉아 발바닥 아치 아래에 공을 놓아요.", "low"],
      ["2. 동작", "발로 공을 가볍게 누른 채 앞뒤로 천천히 굴려요.", "peak"],
      ["3. 마무리", "아픈 지점에서 잠시 멈춰 누르듯 버틴 뒤 발을 바꿔요.", "hold"],
    ],
  },
  {
    id: "supine-twist",
    name: "누워서 허리 비틀기",
    shortName: "누워 허리 비틀기",
    category: "stretch",
    bodyPart: "허리 · 옆구리 · 엉덩이",
    targetMuscleLabel: "허리 · 옆구리",
    equipment: "맨몸 (매트)",
    difficulty: 1,
    howTo: [
      "등을 대고 누워 두 팔을 옆으로 벌리고 손바닥을 바닥에 붙여요. 두 무릎은 굽혀 붙여요.",
      "숨을 내쉬며 두 무릎을 한쪽 옆 바닥 쪽으로 천천히 넘겨요. 고개는 반대쪽으로 돌려요.",
      "허리와 옆구리가 당기면 숨 쉬며 20초 머문 뒤 무릎을 가운데로 돌려 반대쪽도 똑같이 해요.",
    ],
    checkpoint: "어깨는 바닥에 붙인 채로 두고, 무릎이 바닥에 닿지 않아도 괜찮으니 허리 옆이 당기는 만큼만 비틀어요!",
    mistake: "반동으로 무릎을 세게 바닥에 내리치는 것, 어깨까지 따라 돌아가는 것, 숨을 참는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해요. 허리가 불편하면 무릎 사이에 베개를 끼워 작게 비틀어요.",
    specs: same({ sets: 2, reps: "20초(좌우)", restSec: 15 }),
    highLoad: false,
    jump: false,
    timing: "after",
    frameSeeds: [
      ["1. 준비", "누워서 두 팔을 벌리고 두 무릎을 굽혀 붙여요.", "low"],
      ["2. 동작", "숨을 내쉬며 두 무릎을 한쪽 옆으로 천천히 넘겨요.", "peak"],
      ["3. 마무리", "고개는 반대쪽으로 돌리고 허리가 당기는 만큼 머물러요.", "hold"],
    ],
  },
  // 9차 배치 (7종) — 하체 1종 + 발목·발바닥 4종 + 코어 2종 → 100종 완주
  {
    id: "dumbbell-bulgarian-split-squat",
    name: "덤벨 불가리안 스플릿 스쿼트",
    shortName: "덤벨 불가리안",
    category: "lower",
    bodyPart: "허벅지 · 엉덩이",
    targetMuscleLabel: "앞허벅지 · 엉덩이",
    equipment: "덤벨·의자",
    difficulty: 3,
    howTo: [
      "의자 앞에 서서 한 발 등쪽을 의자 앉는 곳에 올리고, 양손에 덤벨을 하나씩 들어 팔을 몸 옆에 늘어뜨려요.",
      "상체를 곧게 세우고 시선은 앞을 본 채, 앞무릎이 90도가 될 때까지 수직으로 천천히 내려가요. 덤벨은 내내 아래로 늘어뜨려요.",
      "앞발 뒤꿈치로 바닥을 밀며 일어나 처음 자세로 돌아와요. 한쪽을 다 하면 다리를 바꿔요.",
    ],
    checkpoint: "앞무릎이 안쪽으로 무너지지 않게 발끝 방향을 지켜요! 덤벨이 몸에서 흔들리지 않게 팔을 곧게 늘어뜨리고, 뒷발로 밀지 말고 앞다리로만 밀어 올려요.",
    mistake: "덤벨을 어깨에 얹거나 몸 앞으로 흔드는 것, 뒷발로 바닥을 차며 일어나는 것, 상체를 앞으로 숙이는 것.",
    homeAlternative: "덤벨이 없으면 생수병 두 개를 손에 들어도 좋아요. 균형이 어려우면 덤벨 없이 맨몸으로 먼저 해요.",
    specs: {
      base: { sets: 2, reps: "6회(좌우)", restSec: 60 },
      build: { sets: 2, reps: "8회(좌우)", restSec: 60 },
      peak: { sets: 3, reps: "8회(좌우)", restSec: 60 },
      taper: { sets: 1, reps: "6회(좌우)", restSec: 60 },
    },
    highLoad: true,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "의자에 뒷발을 올리고 양손에 덤벨을 들어 옆에 늘어뜨려요.", "low"],
      ["2. 동작", "상체를 세운 채 앞무릎이 90도가 될 때까지 수직으로 내려가요.", "peak"],
      ["3. 마무리", "앞발 뒤꿈치로 바닥을 밀며 덤벨을 든 채 올라와요.", "hold"],
    ],
  },
  {
    id: "ankle-rock-dorsiflexion",
    name: "무릎 벽으로 (발목 앞쪽 가동성)",
    shortName: "무릎 벽 닿기",
    category: "ankle",
    bodyPart: "발목 · 종아리",
    targetMuscleLabel: "발목 앞쪽 · 종아리",
    equipment: "맨몸 (벽)",
    difficulty: 1,
    howTo: [
      "벽을 마주 보고 서서 한 발을 앞에 두고 반쯤 무릎을 꿇어요. 앞 발가락 끝이 벽에서 손가락 두 마디쯤 떨어지게 해요.",
      "앞발 뒤꿈치를 바닥에 붙인 채, 앞무릎을 발끝 방향으로 천천히 앞으로 밀어 벽 쪽으로 보내요.",
      "무릎이 벽에 가깝게 닿으면 1초 멈췄다가 천천히 뒤로 돌아와요. 발을 바꿔서 반복해요.",
    ],
    checkpoint: "앞발 뒤꿈치가 절대 바닥에서 떨어지지 않게 해요! 무릎이 발 안쪽이나 바깥쪽으로 꺾이지 말고 발끝을 향하게 해요.",
    mistake: "뒤꿈치가 들려서 발목이 아니라 종아리만 당기는 것, 허리를 꺾어 상체로 밀어 넣는 것, 무릎이 발끝 방향에서 벗어나는 것.",
    homeAlternative: "벽이 없으면 문틀이나 무거운 소파 옆면을 이용해요. 무릎이 벽에 닿기 어려우면 발을 벽에서 조금 더 뒤로 옮겨 작게 해요.",
    specs: {
      base: { sets: 2, reps: "8회(좌우)", restSec: 20 },
      build: { sets: 2, reps: "10회(좌우)", restSec: 20 },
      peak: { sets: 3, reps: "10회(좌우)", restSec: 20 },
      taper: { sets: 2, reps: "8회(좌우)", restSec: 20 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "벽을 마주 보고 앞발을 벽 가까이 두고 반쯤 무릎을 꿇어요.", "low"],
      ["2. 동작", "뒤꿈치를 붙인 채 앞무릎을 앞으로 밀어 벽에 가깝게 보내요.", "peak"],
      ["3. 마무리", "무릎이 벽에 닿기 직전에 멈췄다가 천천히 뒤로 돌아와요.", "hold"],
    ],
  },
  {
    id: "copenhagen-plank",
    name: "코펜하겐 플랭크 (옆구리·안쪽 허벅지)",
    shortName: "코펜하겐 플랭크",
    category: "core",
    bodyPart: "옆구리 · 허벅지 안쪽",
    targetMuscleLabel: "옆구리 · 허벅지 안쪽",
    equipment: "맨몸 (의자·매트)",
    difficulty: 3,
    howTo: [
      "옆으로 누워 아래쪽 팔꿈치를 어깨 바로 아래에 대고, 발 옆에 의자를 놓아요. 위쪽 발과 정강이를 의자 앉는 곳에 올려요.",
      "아래쪽 팔꿈치와 위쪽 발로 바닥을 밀며 골반을 들어 올려, 머리부터 발까지 일직선이 되는 옆 플랭크 자세를 만들어요. 위쪽 손은 허리에 올려요.",
      "골반을 천천히 바닥 가까이 내렸다가 다시 들어 올려요. 한쪽을 다 하면 반대쪽도 똑같이 해요.",
    ],
    checkpoint: "위쪽 발이 의자에서 미끄러지지 않게 정강이 안쪽으로 단단히 걸쳐요! 어깨가 팔꿈치 위에서 벗어나지 않게 하고, 골반이 앞뒤로 돌지 않게 해요.",
    mistake: "골반을 살짝만 움직여 동작이 작아지는 것, 위쪽 다리로 의자를 차며 버티는 것, 몸이 앞이나 뒤로 기우는 것.",
    homeAlternative: "의자가 없으면 침대나 소파 모서리에 발을 올려요. 힘들면 위쪽 무릎을 굽혀 의자에 올리고 무릎으로 버텨요.",
    specs: {
      base: { sets: 2, reps: "6회(좌우)", restSec: 30 },
      build: { sets: 3, reps: "8회(좌우)", restSec: 30 },
      peak: { sets: 3, reps: "10회(좌우)", restSec: 30 },
      taper: { sets: 2, reps: "6회(좌우)", restSec: 30 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "옆으로 누워 위쪽 발을 의자에 올리고 팔꿈치를 어깨 아래에 둬요.", "low"],
      ["2. 동작", "골반을 들어 올려 머리부터 발까지 일직선 옆 플랭크를 만들어요.", "peak"],
      ["3. 마무리", "골반을 천천히 내렸다가 다시 올리며 반복해요.", "hold"],
    ],
  },
  {
    id: "short-foot",
    name: "발 아치 만들기 (숏 풋)",
    shortName: "발 아치 만들기",
    category: "ankle",
    bodyPart: "발바닥 · 아치",
    targetMuscleLabel: "발바닥 · 아치",
    equipment: "맨몸",
    difficulty: 2,
    howTo: [
      "의자에 앉아 한쪽 발을 바닥에 두고, 발가락은 접지 않은 채 발바닥 전체를 바닥에 붙여요.",
      "발가락 끝은 바닥에서 떼지 않고, 엄지발가락 밑 볼을 뒤꿈치 쪽으로 살짝 끌어당기며 발 중간 아치를 위로 올려요.",
      "아치가 올라간 상태를 2초 버틴 뒤 천천히 풀어요. 한쪽을 다 하면 발을 바꿔요.",
    ],
    checkpoint: "발가락이 위로 들리거나 말리지 않게 바닥에 붙인 채로 해요! 발 아치가 높아지면서 발이 짧아지는 느낌이 나면 제대로 하는 거예요.",
    mistake: "발가락을 위로 들거나 접는 것, 뒤꿈치가 바닥에서 떨어지는 것, 발바닥에 힘을 못 주고 발목만 꺾는 것.",
    homeAlternative: "의자에 앉아 하기 어려우면 선 자세로 벽을 짚고 해요. 아치가 잘 안 올라오면 발볼 쪽을 손으로 살짝 눌러 감각을 잡아요.",
    specs: {
      base: { sets: 2, reps: "10회(좌우)", restSec: 20 },
      build: { sets: 3, reps: "12회(좌우)", restSec: 20 },
      peak: { sets: 3, reps: "15회(좌우)", restSec: 20 },
      taper: { sets: 2, reps: "10회(좌우)", restSec: 20 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "의자에 앉아 한쪽 발바닥 전체를 바닥에 붙여요.", "low"],
      ["2. 동작", "발가락을 붙인 채 볼을 뒤꿈치 쪽으로 당겨 아치를 올려요.", "peak"],
      ["3. 마무리", "아치를 2초 버틴 뒤 천천히 풀어요.", "hold"],
    ],
  },
  {
    id: "band-ankle-eversion",
    name: "밴드로 발목 바깥으로 돌리기",
    shortName: "밴드 발목 바깥 돌리기",
    category: "ankle",
    bodyPart: "발목 바깥 · 종아리",
    targetMuscleLabel: "발목 바깥쪽",
    equipment: "미니 밴드",
    difficulty: 1,
    howTo: [
      "의자에 앉아 두 발을 골반 너비로 벌리고, 미니 밴드를 두 발 앞부분(발가락 바로 뒤)에 걸어 팽팽하게 만들어요.",
      "두 발 뒤꿈치를 바닥에 붙인 채, 두 발 앞부분을 서로 바깥쪽(새끼발가락 쪽)으로 돌려 밴드를 밀어내요.",
      "1초 버틴 뒤 천천히 처음 자세로 돌아와요. 천천히 반복해요.",
    ],
    checkpoint: "뒤꿈치가 바닥에서 떨어지지 않게 고정해요! 다리는 가만히 두고 발 앞부분만 바깥으로 돌려요.",
    mistake: "무릎이나 다리 전체를 옆으로 돌리는 것, 밴드가 느슨해지게 두는 것, 뒤꿈치가 들리는 것.",
    homeAlternative: "미니 밴드가 없으면 긴 고무줄이나 수건을 발 앞부분에 걸고 반대쪽 손으로 당기며 해요. 밴드를 발 중간에 걸면 더 쉬워요.",
    specs: {
      base: { sets: 2, reps: "12회", restSec: 20 },
      build: { sets: 3, reps: "12회", restSec: 20 },
      peak: { sets: 3, reps: "15회", restSec: 20 },
      taper: { sets: 2, reps: "12회", restSec: 20 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "의자에 앉아 두 발 앞부분에 미니 밴드를 걸어요.", "low"],
      ["2. 동작", "뒤꿈치를 붙인 채 두 발 앞부분을 바깥으로 돌려 밴드를 밀어요.", "peak"],
      ["3. 마무리", "1초 버틴 뒤 천천히 처음 자세로 돌아와요.", "hold"],
    ],
  },
  {
    id: "toe-lift",
    name: "엄지발가락만 들기",
    shortName: "엄지발가락 들기",
    category: "ankle",
    bodyPart: "발가락 · 발바닥",
    targetMuscleLabel: "엄지발가락 · 발바닥",
    equipment: "맨몸",
    difficulty: 2,
    howTo: [
      "두 발을 골반 너비로 두고 반듯하게 서요. 의자에 앉아서 해도 좋아요.",
      "나머지 네 발가락은 바닥에 붙인 채, 양쪽 엄지발가락만 천장을 향해 천천히 최대한 들어 올려요.",
      "1초 버틴 뒤 천천히 엄지발가락을 내려요. 작은 발가락이 바닥에서 떨어지지 않게 해요.",
    ],
    checkpoint: "작은 발가락이 절대 들리지 않게 바닥에 눌러 붙여요! 발목이 흔들리지 않게 발바닥 전체로 바닥을 단단히 밟아요.",
    mistake: "모든 발가락을 같이 드는 것, 발 전체를 들어 올리는 것, 발목이 안쪽으로 기우는 것.",
    homeAlternative: "서서 하기 어려우면 의자에 앉아서 해요. 엄지발가락이 잘 안 들리면 손으로 살짝 들어 올리는 느낌을 잡아요.",
    specs: {
      base: { sets: 2, reps: "10회", restSec: 20 },
      build: { sets: 3, reps: "12회", restSec: 20 },
      peak: { sets: 3, reps: "15회", restSec: 20 },
      taper: { sets: 2, reps: "10회", restSec: 20 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "두 발을 골반 너비로 두고 발바닥을 바닥에 붙여요.", "low"],
      ["2. 동작", "작은 발가락은 붙인 채 양쪽 엄지발가락만 위로 들어요.", "peak"],
      ["3. 마무리", "1초 버틴 뒤 엄지발가락을 천천히 내려요.", "hold"],
    ],
  },
  {
    id: "bear-crawl",
    name: "베어 크롤 (무릎 띄우고 네발 걷기)",
    shortName: "베어 크롤",
    category: "core",
    bodyPart: "코어 · 어깨 · 엉덩이",
    targetMuscleLabel: "코어 · 어깨",
    equipment: "맨몸 (매트)",
    difficulty: 3,
    howTo: [
      "매트에 손을 어깨 바로 아래에 짚고 네발로 엎드려요. 발가락을 세워 바닥을 딛고, 무릎을 바닥에서 5cm 이상 띄워요.",
      "무릎이 바닥에 닿지 않게 유지한 채, 반대쪽 손과 발을 짝지어 짧게 앞으로 옮기며 천천히 기어가요.",
      "등이 곧게 평평하게 유지되게 하고, 같은 방법으로 뒤로 기어 돌아와요.",
    ],
    checkpoint: "무릎이 바닥에 닿지 않게 계속 띄우고, 골반이 좌우로 흔들리지 않게 해요! 허리가 아래로 축 처지지 않게 배에 힘을 줘요.",
    mistake: "무릎을 바닥에 끌며 기는 것, 엉덩이를 너무 높이 들거나 허리를 축 처지게 하는 것, 손과 발을 같은 쪽으로 함께 움직이는 것.",
    homeAlternative: "매트가 없으면 수건을 깔고 해요. 무릎 띄우기가 힘들면 제자리에서 손과 발만 번갈아 짧게 옮기며 버텨요.",
    specs: {
      base: { sets: 2, reps: "6걸음", restSec: 45 },
      build: { sets: 3, reps: "8걸음", restSec: 45 },
      peak: { sets: 3, reps: "10걸음", restSec: 45 },
      taper: { sets: 2, reps: "6걸음", restSec: 45 },
    },
    highLoad: false,
    jump: false,
    timing: "any",
    frameSeeds: [
      ["1. 준비", "손을 어깨 아래에 짚고 무릎을 바닥에서 띄워 네발 자세를 만들어요.", "low"],
      ["2. 동작", "무릎을 띄운 채 반대쪽 손과 발을 짝지어 앞으로 옮겨요.", "peak"],
      ["3. 마무리", "등을 평평하게 유지한 채 천천히 기어 돌아와요.", "hold"],
    ],
  },
];

/** 운동 id → 부하 근육군 (부위별 피로 분산·회피 매트릭스의 기준) */
export const EXERCISE_MUSCLE_GROUPS: Record<string, StrengthMuscleGroup[]> = {
  "step-down": ["quad", "glute"],
  lunge: ["quad", "glute"],
  "reverse-lunge": ["quad", "glute"],
  "bulgarian-split-squat": ["quad", "glute"],
  squat: ["quad", "glute"],
  "split-squat": ["quad", "glute"],
  "glute-bridge": ["glute", "hamstring"],
  "single-leg-hip-thrust": ["glute", "hamstring"],
  "rotational-back-extension": ["hamstring", "glute", "core"],
  "wall-sit": ["quad"],
  "calf-raise-straight": ["calf"],
  "calf-raise-bent": ["calf"],
  "single-leg-calf-raise": ["calf"],
  "seated-calf-raise": ["calf"],
  "towel-toe-curl": ["foot"],
  "pogo-hop": ["calf", "foot"],
  "dead-bug": ["core"],
  "side-plank": ["core"],
  "bird-dog": ["core", "glute"],
  plank: ["core", "upper"],
  clamshell: ["glute", "hip"],
  "shoulder-tap-plank": ["core", "upper"],
  "leg-swing": ["hip", "hamstring"],
  "ankle-circle": ["foot"],
  "hip-circle": ["core", "hip"],
  "high-knees": ["quad", "calf", "hip"],
  "hamstring-stretch": ["hamstring"],
  "calf-stretch-wall": ["calf"],
  "quad-stretch": ["quad"],
  "pigeon-stretch": ["glute", "hip"],
  "knee-hug-stretch": ["hip", "glute"],
  "foam-roller-thigh": ["quad"],
  "recovery-breathing": [],
  "goblet-squat": ["quad", "glute"],
  "dumbbell-romanian-deadlift": ["hamstring", "glute"],
  "single-leg-dumbbell-rdl": ["hamstring", "glute", "hip"],
  "dumbbell-reverse-lunge": ["quad", "glute"],
  "dumbbell-step-up": ["quad", "glute"],
  "dumbbell-split-squat": ["quad", "glute"],
  "barbell-back-squat": ["quad", "glute"],
  "barbell-hip-thrust": ["glute", "hamstring"],
  "kettlebell-swing": ["hamstring", "glute", "core"],
  "kettlebell-sumo-squat": ["glute", "quad"],
  "leg-press": ["quad", "glute"],
  "seated-leg-curl": ["hamstring"],
  "weighted-seated-calf-raise": ["calf"],
  "dumbbell-russian-twist": ["core"],
  "cable-pallof-press": ["core"],
  "dumbbell-farmer-carry": ["core", "upper"],
  "sit-to-stand": ["quad", "glute"],
  "kettlebell-deadlift": ["hamstring", "glute"],
  "single-leg-glute-bridge": ["glute", "hamstring", "core"],
  "donkey-kick": ["glute", "core"],
  "hollow-body-hold": ["core"],
  "mountain-climber": ["core", "upper", "hip"],
  inchworm: ["upper", "core", "hamstring", "hip"],
  "kneeling-hip-flexor-stretch": ["hip", "quad"],
  "frog-pump": ["glute"],
  "glute-bridge-march": ["glute", "hamstring", "core"],
  "bodyweight-step-up": ["quad", "glute"],
  "tibialis-raise": ["calf", "foot"],
  "heel-drop-eccentric": ["calf"],
  "single-leg-balance": ["calf", "foot"],
  "cat-cow": ["core", "hip"],
  "figure-four-stretch": ["glute", "hip"],
  "child-pose": ["core", "upper"],
  "foam-roller-calf": ["calf"],
  "box-squat-touch": ["quad", "glute"],
  "squat-jump": ["quad", "glute", "calf"],
  "curtsy-lunge": ["quad", "glute"],
  "lateral-lunge": ["quad", "glute", "hip"],
  "band-lateral-walk": ["glute", "hip"],
  "single-leg-hip-hinge": ["hamstring", "glute", "core"],
  "hip-airplane": ["glute", "hip"],
  "heel-walk": ["calf", "foot"],
  "toe-walk": ["calf", "foot"],
  "side-plank-hip-dip": ["core", "hip"],
  superman: ["core", "glute", "hamstring"],
  "plank-up-down": ["core", "upper"],
  "reverse-crunch": ["core", "hip"],
  "bicycle-crunch": ["core", "hip"],
  "side-lying-leg-lift": ["glute", "hip"],
  "suitcase-carry": ["core", "upper"],
  "dumbbell-side-bend": ["core", "hip"],
  "worlds-greatest-stretch": ["hip", "hamstring", "quad", "core"],
  "knee-hug-walk": ["hip", "glute", "hamstring"],
  "butt-kick": ["hamstring", "quad", "hip"],
  "arm-circle": ["upper", "core"],
  "leg-cradle": ["hip", "glute", "hamstring"],
  "toy-soldier": ["hamstring", "hip", "quad"],
  "butterfly-stretch": ["hip", "hamstring"],
  "foot-ball-roll": ["foot", "calf"],
  "supine-twist": ["core", "hip", "glute"],
  "dumbbell-bulgarian-split-squat": ["quad", "glute"],
  "ankle-rock-dorsiflexion": ["calf", "foot"],
  "copenhagen-plank": ["core", "hip"],
  "short-foot": ["foot"],
  "band-ankle-eversion": ["foot", "calf"],
  "toe-lift": ["foot"],
  "bear-crawl": ["core", "upper", "hip"],
};

export const STRENGTH_EXERCISES: StrengthExercise[] = SEEDS.map((seed) => {
  const { frameSeeds, ...rest } = seed;
  const fs = frames(seed.id, frameSeeds);
  return {
    ...rest,
    frames: fs,
    imageUrl: fs[0]?.imageUrl ?? `/images/exercises/${seed.id}-1.webp`,
    muscleGroups: EXERCISE_MUSCLE_GROUPS[seed.id] ?? [],
  };
});

const EXERCISE_BY_ID = new Map(STRENGTH_EXERCISES.map((e) => [e.id, e]));

export function getStrengthExerciseById(id: string | null | undefined): StrengthExercise | null {
  if (!id) return null;
  return EXERCISE_BY_ID.get(id) ?? null;
}

/* ------------------------------------------------------------------ */
/*  공개/비공개(숨김) 목록 — 기본 15종 숨김 · 관리자 저장값 우선            */
/* ------------------------------------------------------------------ */

/** 존재하는 라이브러리 운동 id 만 남기고 중복을 제거해 라이브러리 순서로 정리한다 (모르는 값은 조용히 버림) */
export function normalizeHiddenStrengthExerciseIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const hidden = new Set<string>();
  for (const v of raw) {
    if (typeof v !== "string") continue;
    const id = v.trim();
    if (EXERCISE_BY_ID.has(id)) hidden.add(id);
  }
  return STRENGTH_EXERCISES.filter((ex) => hidden.has(ex.id)).map((ex) => ex.id);
}

/**
 * crew_site_settings.value 로 저장된 비공개 목록을 해석한다.
 *  · 저장값이 없으면(undefined/null) 기본 15종(DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS).
 *  · 배열이면 정규화(모르는 id·중복 제거) — 빈 배열 [] 이면 「전부 공개」.
 *  · { hiddenIds: [...] } · { hidden: [...] } 형태도 허용한다.
 */
export function resolveHiddenStrengthExerciseIdsSetting(value: unknown): string[] {
  if (value === undefined || value === null) return [...DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS];
  if (Array.isArray(value)) return normalizeHiddenStrengthExerciseIds(value);
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const inner = Array.isArray(obj.hiddenIds) ? obj.hiddenIds : Array.isArray(obj.hidden) ? obj.hidden : null;
    if (inner) return normalizeHiddenStrengthExerciseIds(inner);
  }
  return [...DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS];
}

export type HiddenStrengthIdsInput = readonly string[] | null | undefined;

/** 숨김 id 집합 — 인자를 생략(undefined)하면 기본 15종, 빈 배열 [] 이면 숨김 0종 */
export function hiddenStrengthExerciseIdSet(hiddenIds?: HiddenStrengthIdsInput): Set<string> {
  const list = hiddenIds === undefined ? [...DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS] : (hiddenIds ?? []);
  return new Set(list);
}

/** 이 운동이 지금 비공개(회원 비노출)인가 */
export function isStrengthExerciseHidden(id: string, hiddenIds?: HiddenStrengthIdsInput): boolean {
  return hiddenStrengthExerciseIdSet(hiddenIds).has(id);
}

/** 회원에게 공개된 보강운동 — 기본 85종 (숨김 15종 제외, 라이브러리 순서 유지) */
export function getPublicStrengthExercises(hiddenIds?: HiddenStrengthIdsInput): StrengthExercise[] {
  const hidden = hiddenStrengthExerciseIdSet(hiddenIds);
  return STRENGTH_EXERCISES.filter((ex) => !hidden.has(ex.id));
}

/** 지금 비공개로 내려간 보강운동 (라이브러리 순서 유지) */
export function getHiddenStrengthExercises(hiddenIds?: HiddenStrengthIdsInput): StrengthExercise[] {
  const hidden = hiddenStrengthExerciseIdSet(hiddenIds);
  return STRENGTH_EXERCISES.filter((ex) => hidden.has(ex.id));
}

export type HiddenStrengthValidationResult =
  | { ok: true; hiddenIds: string[] }
  | { ok: false; error: string };

/**
 * 관리자 저장 요청(PATCH /api/strength/visibility) 검증 — 배열만 허용, 모르는 id·형식 오류는 400.
 */
export function validateHiddenStrengthExerciseIdsInput(raw: unknown): HiddenStrengthValidationResult {
  if (!Array.isArray(raw)) return { ok: false, error: "비공개 목록은 운동 id 배열이어야 해요." };
  if (raw.length > STRENGTH_EXERCISES.length) return { ok: false, error: "비공개 목록이 너무 많아요." };
  const unknown: string[] = [];
  for (const v of raw) {
    if (typeof v !== "string" || !EXERCISE_BY_ID.has(v.trim())) unknown.push(String(v));
  }
  if (unknown.length > 0) return { ok: false, error: `알 수 없는 운동 id 가 있어요: ${unknown.slice(0, 5).join(", ")}` };
  return { ok: true, hiddenIds: normalizeHiddenStrengthExerciseIds(raw) };
}

/* ------------------------------------------------------------------ */
/*  루틴 템플릿 (주기화 단계별)                                          */
/* ------------------------------------------------------------------ */

export type StrengthTemplate = {
  kind: "main" | "warmup_cooldown" | "recovery";
  title: string;
  summary: string;
  bodyParts: string[];
  exerciseIds: string[];
};

export const MAIN_STRENGTH_TEMPLATES: Record<StrengthPhaseGroup, StrengthTemplate> = {
  base: {
    kind: "main",
    title: "하체 버티기 & 무릎 보호 (기반)",
    summary: "러너 필수 기본기 — 엉덩이·허벅지로 무릎을 보호하고, 종아리·코어를 함께 깨워요.",
    bodyParts: ["하체", "무릎", "발목", "코어"],
    exerciseIds: ["glute-bridge", "step-down", "calf-raise-straight", "dead-bug"],
  },
  build: {
    kind: "main",
    title: "하체 + 코어 안정 강화 (빌드)",
    summary: "한 발 지지와 코어 안정을 더해 달리는 동안 자세가 무너지지 않게 만들어요.",
    bodyParts: ["하체", "발목", "코어"],
    exerciseIds: ["lunge", "glute-bridge", "calf-raise-bent", "dead-bug", "bird-dog"],
  },
  peak: {
    kind: "main",
    title: "탄력·코어 집중 (피크)",
    summary: "피크 구간 — 하체 탄력과 코어 지구력을 최고치로 끌어올려요.",
    bodyParts: ["하체", "탄력", "코어"],
    exerciseIds: ["reverse-lunge", "step-down", "single-leg-calf-raise", "side-plank", "plank"],
  },
  taper: {
    kind: "main",
    title: "가벼운 가동성·코어 (테이퍼)",
    summary: "대회 직전엔 근육 피로를 남기지 않아요 — 가볍게 움직이고 코어만 깨우는 루틴.",
    bodyParts: ["가동성", "코어", "회복"],
    exerciseIds: ["leg-swing", "bird-dog", "clamshell", "foam-roller-thigh", "calf-stretch-wall"],
  },
};

export const WARMUP_COOLDOWN_TEMPLATE: StrengthTemplate = {
  kind: "warmup_cooldown",
  title: "러닝 전 5분 워밍업 · 후 5분 스트레칭",
  summary: "달리기 전엔 가볍게 관절을 깨우고, 달린 뒤엔 종아리·허벅지 뒤를 부드럽게 늘여요.",
  bodyParts: ["워밍업", "회복"],
  exerciseIds: ["leg-swing", "ankle-circle", "hip-circle", "calf-stretch-wall", "hamstring-stretch"],
};

export const RECOVERY_STRETCH_TEMPLATE: StrengthTemplate = {
  kind: "recovery",
  title: "통증 회복 — 부담 없는 가벼운 스트레칭·호흡",
  summary: "고부하·점프는 모두 빼고, 통증 부위에 부담 없는 호흡과 가벼운 스트레칭만 해요.",
  bodyParts: ["회복", "이완"],
  exerciseIds: ["recovery-breathing", "knee-hug-stretch", "calf-stretch-wall"],
};

/** 플래너 phase(6단계) → 근력 주기화 4단계 */
export function phaseGroupForPhase(phase: string | null | undefined): StrengthPhaseGroup {
  switch (phase) {
    case "base":
      return "base";
    case "hills":
    case "endurance":
      return "build";
    case "vo2":
    case "specific":
      return "peak";
    case "taper":
      return "taper";
    default:
      return "base";
  }
}

/** 단계별 기본 spec (운동 id + 단계 → StrengthSpec) */
export function defaultSpecFor(exerciseId: string, phaseGroup: StrengthPhaseGroup): StrengthSpec | null {
  const ex = getStrengthExerciseById(exerciseId);
  if (!ex) return null;
  return ex.specs[phaseGroup] ?? ex.specs.base;
}

/** 라이브러리 운동 → 기본 PlannedStrengthItem */
export function makeDefaultItem(exerciseId: string, phaseGroup: StrengthPhaseGroup): PlannedStrengthItem | null {
  const ex = getStrengthExerciseById(exerciseId);
  if (!ex) return null;
  const spec = ex.specs[phaseGroup] ?? ex.specs.base;
  return {
    exerciseId: ex.id,
    name: ex.name,
    category: ex.category,
    bodyPart: ex.bodyPart,
    targetMuscleLabel: ex.targetMuscleLabel,
    sets: spec.sets,
    reps: spec.reps,
    restSec: spec.restSec,
    tip: null,
  };
}

/** 단계·요일에 맞는 기본 근력·보강 목록 (관리자 모달 초기값) — 비공개 종목은 기본 제안에서 뺀다 */
export function defaultStrengthPlanForDay(
  week: { phase: string | null | undefined; index: number },
  day: Pick<PlannerDay, "kind" | "isRace" | "strength">,
  hiddenIds?: HiddenStrengthIdsInput,
): PlannedStrengthItem[] {
  if (!day || day.isRace || day.kind === "race") return [];
  const phaseGroup = phaseGroupForPhase(week.phase);
  const template = day.strength
    ? MAIN_STRENGTH_TEMPLATES[phaseGroup]
    : day.kind !== "rest"
      ? WARMUP_COOLDOWN_TEMPLATE
      : null;
  if (!template) return [];
  const hidden = hiddenStrengthExerciseIdSet(hiddenIds);
  return template.exerciseIds
    .filter((id) => !hidden.has(id))
    .map((id) => makeDefaultItem(id, phaseGroup))
    .filter((v): v is PlannedStrengthItem => Boolean(v));
}

/* ------------------------------------------------------------------ */
/*  PlannedStrengthItem 검증 · 정규화                                    */
/* ------------------------------------------------------------------ */

export function normalizeStrengthItem(raw: unknown): PlannedStrengthItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 80) : "";
  if (!name) return null;
  const category = (STRENGTH_CATEGORIES as readonly string[]).includes(String(r.category))
    ? (r.category as StrengthCategory)
    : "lower";
  const setsRaw = Number(r.sets);
  const sets = Number.isFinite(setsRaw) ? Math.min(10, Math.max(1, Math.round(setsRaw))) : 2;
  const restRaw = Number(r.restSec);
  const restSec = Number.isFinite(restRaw) ? Math.min(300, Math.max(0, Math.round(restRaw))) : 45;
  const reps = typeof r.reps === "string" && r.reps.trim() ? r.reps.trim().slice(0, 40) : "10회";
  const exerciseId = typeof r.exerciseId === "string" && r.exerciseId.trim() ? r.exerciseId.trim() : null;
  const libEx = getStrengthExerciseById(exerciseId);
  return {
    exerciseId: libEx ? libEx.id : null,
    name,
    category,
    bodyPart: typeof r.bodyPart === "string" && r.bodyPart.trim() ? r.bodyPart.trim().slice(0, 60) : (libEx?.bodyPart ?? "전신"),
    targetMuscleLabel:
      typeof r.targetMuscleLabel === "string" && r.targetMuscleLabel.trim()
        ? r.targetMuscleLabel.trim().slice(0, 60)
        : (libEx?.targetMuscleLabel ?? "전신"),
    sets,
    reps,
    restSec,
    tip: typeof r.tip === "string" && r.tip.trim() ? r.tip.trim().slice(0, 200) : null,
  };
}

/** day.strength_plan 정규화 — undefined(없음) 와 [](코치가 전부 제외) 를 구분하려고 null 을 돌려줌 */
export function normalizeStrengthPlan(raw: unknown): PlannedStrengthItem[] | null {
  if (raw === undefined || raw === null) return null;
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(value)) return null;
  const out: PlannedStrengthItem[] = [];
  for (const item of value) {
    const n = normalizeStrengthItem(item);
    if (n) out.push(n);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  회원 · 관리자 공용 루틴 해석                                         */
/* ------------------------------------------------------------------ */

export type ResolvedRoutineExercise = PlannedStrengthItem & {
  shortName: string;
  equipment: string;
  difficulty: 1 | 2 | 3;
  howTo: string[];
  checkpoint: string;
  mistake: string;
  homeAlternative: string;
  timing: "before" | "after" | "any";
  frames: StrengthFrame[];
  imageUrl: string | null;
  /** 실사 루프 영상 (1차 배치 7종) — 없으면 기존 일러스트 스톱모션으로 폴백 */
  videoUrl: string | null;
  videoPosterUrl: string | null;
  isCustom: boolean;
  /** 보강운동 불러오기(영상 보관함 피커)로 이 날 루틴에 추가된 운동 — 카드에서 제거 × 버튼 노출 */
  imported?: boolean;
  /** 이 운동의 `힘 들어가는 곳` 배지 */
  loadBadgeLabel: string;
};

export type StrengthRoutineAdjustedKind = "normal" | "tired_reduced" | "pain_recovery" | "sore_recovery" | "taper_light" | "custom";

export type StrengthRoutine = {
  dayDate: string;
  phaseGroup: StrengthPhaseGroup;
  phaseLabel: string;
  kind: StrengthTemplate["kind"] | "custom";
  title: string;
  summary: string;
  bodyParts: string[];
  totalMin: number;
  adjustedKind: StrengthRoutineAdjustedKind;
  adjustedLabel: string | null;
  isCustom: boolean;
  exercises: ResolvedRoutineExercise[];
  /** 오늘 루틴 초점(세션 타입) — 라이브러리 회전·피로 회피로 정해진다 */
  focus?: StrengthRoutineFocus | null;
  /** 왜 오늘 이 루틴인지 1줄 */
  focusLabel?: string | null;
  /** 부위 피로 회피 반영 등 실제 변경 이유 1줄 (없으면 null) */
  whyLine?: string | null;
  /** 개인차·부상 예방 변수 1줄 (이럴 땐 건너뛰세요) */
  caution?: string | null;
  /** 이번 로테이션 조합(A·B·C·D) */
  comboKey?: string | null;
  /** 피로로 제외한 근육군 */
  avoidedGroups?: StrengthMuscleGroup[];
};

function routineMinutes(items: Array<{ sets: number; restSec: number }>, extraMin = 2): number {
  const sec = items.reduce((sum, it) => sum + it.sets * (30 + Math.max(0, it.restSec)), 0);
  return Math.max(5, Math.round(sec / 60) + extraMin);
}

function resolveItem(item: PlannedStrengthItem): ResolvedRoutineExercise {
  const lib = getStrengthExerciseById(item.exerciseId);
  if (lib) {
    const video = getStrengthVideoAsset(lib.id);
    return {
      ...item,
      name: item.name || lib.name,
      shortName: lib.shortName,
      equipment: lib.equipment,
      difficulty: lib.difficulty,
      howTo: lib.howTo,
      checkpoint: lib.checkpoint,
      mistake: lib.mistake,
      homeAlternative: lib.homeAlternative,
      timing: lib.timing,
      frames: lib.frames,
      imageUrl: lib.imageUrl,
      videoUrl: video?.src ?? null,
      videoPosterUrl: video?.poster ?? null,
      isCustom: false,
      imported: false,
      loadBadgeLabel: `힘 들어가는 곳: ${item.targetMuscleLabel || lib.targetMuscleLabel}`,
    };
  }
  return {
    ...item,
    shortName: item.name,
    equipment: "맨몸",
    difficulty: 1,
    howTo: [
      "코치님이 직접 추가한 운동이에요. 코치님 설명을 따라 천천히 진행해요.",
      "통증이 생기면 바로 멈추고 코치님께 알려 주세요.",
      "호흡을 참지 말고 편하게 숨을 쉬며 해요.",
    ],
    checkpoint: "아프지 않은 범위에서 천천히! 자세가 어려우면 코치님께 물어보세요.",
    mistake: "너무 무리해서 횟수를 채우려는 것.",
    homeAlternative: "도구 없이 맨몸으로 천천히 같은 동작을 해 보세요.",
    timing: "any",
    frames: [],
    imageUrl: null,
    videoUrl: null,
    videoPosterUrl: null,
    isCustom: true,
    imported: false,
    loadBadgeLabel: `힘 들어가는 곳: ${item.targetMuscleLabel}`,
  };
}

/**
 * 보강운동 영상 보관함 · 불러오기 피커 — 라이브러리 운동 1종을 자세 가이드 모달 운동으로 해석한다.
 *  · weights/세트는 단계(phaseGroup, 기본 base)의 권장 세트×횟수를 그대로 쓴다.
 */
export function resolveLibraryExerciseForGuide(
  exerciseId: string | null | undefined,
  phaseGroup: StrengthPhaseGroup = "base",
): ResolvedRoutineExercise | null {
  if (!exerciseId) return null;
  const item = makeDefaultItem(exerciseId, phaseGroup);
  if (!item) return null;
  return resolveItem(item);
}

/**
 * 보강운동 불러오기 — 날짜별로 추가한 운동 id 목록을 그 날 루틴 뒤에 붙인다.
 *  · 기본 추천 루틴에 이미 있는 운동·중복 id·라이브러리에 없는 id 는 무시(중복 추가 방지)
 *  · 기본 루틴이 없는 날(휴식·회복 안내일)이면 불러온 운동만으로 「내가 불러온 보강 루틴」을 만든다.
 *  · 원본 routine 객체는 바꾸지 않고 새 객체를 돌려준다.
 */
export function applyImportedExercises(
  routine: StrengthRoutine | null,
  dayDate: string,
  importedIds: string[] | null | undefined,
  fallbackPhaseGroup: StrengthPhaseGroup = "base",
): StrengthRoutine | null {
  const ids: string[] = [];
  for (const raw of importedIds ?? []) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const id = raw.trim();
    if (ids.includes(id)) continue;
    if (!getStrengthExerciseById(id)) continue;
    ids.push(id);
  }
  if (ids.length === 0) return routine;

  const phaseGroup = routine?.phaseGroup ?? fallbackPhaseGroup;
  const existing = new Set(
    (routine?.exercises ?? []).map((e) => e.exerciseId).filter((v): v is string => Boolean(v)),
  );
  const added: ResolvedRoutineExercise[] = [];
  for (const id of ids) {
    if (existing.has(id)) continue;
    const item = makeDefaultItem(id, phaseGroup);
    if (!item) continue;
    added.push({ ...resolveItem(item), imported: true });
  }
  if (added.length === 0) return routine;

  if (!routine) {
    return {
      dayDate: String(dayDate).slice(0, 10),
      phaseGroup,
      phaseLabel: STRENGTH_PHASE_LABELS[phaseGroup],
      kind: "custom",
      title: "내가 불러온 보강 루틴",
      summary: "보강운동 영상 보관함에서 불러온 운동이에요. 영상을 보며 천천히 따라 해요.",
      bodyParts: Array.from(new Set(added.map((e) => e.bodyPart))).slice(0, 4),
      totalMin: routineMinutes(added),
      adjustedKind: "custom",
      adjustedLabel: null,
      isCustom: true,
      exercises: added,
      focus: null,
      focusLabel: null,
      whyLine: null,
      caution: null,
      comboKey: "가져온 운동",
      avoidedGroups: [],
    };
  }

  const exercises = [...routine.exercises, ...added];
  return {
    ...routine,
    exercises,
    totalMin: routineMinutes(exercises),
    bodyParts: Array.from(new Set([...routine.bodyParts, ...added.map((e) => e.bodyPart)])).slice(0, 5),
  };
}

export type BuildStrengthRoutineArgs = {
  week: Pick<PlannerWeek, "phase" | "index"> & Partial<Pick<PlannerWeek, "phaseName" | "isRaceWeek" | "days">>;
  day: PlannerDay & { strength_plan?: unknown };
  /** 회원 컨디션(그 주차 피드백) */
  condition?: RoutineCondition;
  /** 그 주차 완료율(0~1) — 0.7 미만이면 세트 -1 */
  completionRate?: number | null;
  /** 회원이 고른 오늘 뻐근한 부위 */
  soreParts?: SorePartKey[];
  /** 직전 주 마지막 근력 배치일 (48시간 간격 유지용) */
  prevLastStrengthDate?: string | null;
  /** 직전 주 마지막 최대 3일 세션 종류 (월요일 피로 계산용) */
  prevDayKinds?: PlannerDayKind[];
  /** 회원 비노출(비공개) 운동 id 목록 — 생략하면 기본 15종 숨김 */
  hiddenIds?: HiddenStrengthIdsInput;
};

/* ------------------------------------------------------------------ */
/*  세션 타입 · 회전 조합 · 부위별 피로 회피 엔진                         */
/* ------------------------------------------------------------------ */

const QUALITY_KINDS: PlannerDayKind[] = ["hills", "tempo", "threshold", "interval", "speed"];
const HIGH_INTENSITY_OR_RACE_KINDS: PlannerDayKind[] = [...QUALITY_KINDS, "race"];

const DAY_KIND_KO: Record<PlannerDayKind, string> = {
  rest: "휴식",
  recovery: "회복 조깅",
  easy: "이지런",
  hills: "언덕",
  tempo: "템포",
  threshold: "역치(LT)",
  interval: "인터벌",
  speed: "스피드",
  long: "LSD",
  race: "레이스",
};

export function isQualitySessionKind(kind: PlannerDayKind | null | undefined): boolean {
  return Boolean(kind && QUALITY_KINDS.includes(kind));
}

const FOCUS_BY_DAY_KIND: Record<PlannerDayKind, StrengthRoutineFocus> = {
  rest: "rest",
  recovery: "easy",
  easy: "easy",
  long: "long",
  hills: "quality",
  tempo: "quality",
  threshold: "quality",
  interval: "quality",
  speed: "quality",
  race: "quality",
};

const COMBO_KEYS = ["A", "B", "C", "D", "E", "F"] as const;

/** 세션 타입별 회전 조합 — [A~F] 각 4개 운동 (주차·배치 순서로 결정론적 순환) */
export const STRENGTH_FOCUS_COMBOS: Record<StrengthRoutineFocus, string[][]> = {
  // 이지런·회복: 발목·종아리 안정화 + 코어 + 고관절 모빌리티
  //  · 비공개(기본 숨김 15종) 운동은 조합에서 검수 완료 공개 운동으로 대체해 두었다
  easy: [
    ["single-leg-calf-raise", "towel-toe-curl", "dead-bug", "hip-circle"],
    ["single-leg-calf-raise", "clamshell", "plank-up-down", "ankle-circle"],
    ["calf-raise-bent", "dead-bug", "side-plank", "leg-swing"],
    ["seated-calf-raise", "towel-toe-curl", "shoulder-tap-plank", "pigeon-stretch"],
    ["calf-raise-bent", "clamshell", "plank", "knee-hug-stretch"],
    ["calf-raise-bent", "side-plank-hip-dip", "glute-bridge", "hip-circle"],
  ],
  // 템포·스피드·인터벌: 둔근 활성 + 힙 힌지 + 스트라이드 파워 (과부하 금지 — 고부하 제외)
  quality: [
    ["glute-bridge", "clamshell", "dead-bug", "high-knees"],
    ["glute-bridge", "plank-up-down", "plank", "leg-swing"],
    ["single-leg-hip-thrust", "shoulder-tap-plank", "high-knees", "glute-bridge"],
    ["glute-bridge", "dead-bug", "single-leg-hip-thrust", "high-knees"],
  ],
  // LSD·장거리: 하체 버티기(근지구력) + 무릎 보호 + 편측 안정(런지·스플릿 스쿼트)
  long: [
    ["wall-sit", "reverse-lunge", "glute-bridge", "dead-bug"],
    ["reverse-lunge", "calf-raise-bent", "side-plank", "plank-up-down"],
    ["bulgarian-split-squat", "curtsy-lunge", "single-leg-calf-raise", "plank"],
    ["squat", "wall-sit", "single-leg-hip-thrust", "dead-bug"],
    ["split-squat", "reverse-lunge", "rotational-back-extension", "shoulder-tap-plank"],
    ["split-squat", "calf-raise-bent", "side-plank-hip-dip", "hip-circle"],
  ],
  // 휴식일: 하체·코어 기초 체력
  rest: [
    ["squat", "reverse-lunge", "dead-bug", "plank-up-down"],
    ["lunge", "calf-raise-bent", "side-plank", "clamshell"],
    ["split-squat", "seated-calf-raise", "plank", "hip-circle"],
    ["rotational-back-extension", "calf-raise-bent", "bulgarian-split-squat", "shoulder-tap-plank"],
    ["lunge", "single-leg-hip-thrust", "dead-bug", "ankle-circle"],
    ["squat", "single-leg-calf-raise", "reverse-lunge", "plank"],
  ],
  // 테이퍼: 저부하 가동성·활성화 (고부하·점프 제외, DOMS 방지)
  taper: [
    ["leg-swing", "plank-up-down", "clamshell", "foam-roller-thigh"],
    ["hip-circle", "ankle-circle", "dead-bug", "calf-stretch-wall"],
    ["leg-swing", "glute-bridge", "dead-bug", "calf-stretch-wall"],
    ["hip-circle", "clamshell", "ankle-circle", "pigeon-stretch"],
    ["foam-roller-thigh", "knee-hug-stretch", "dead-bug", "quad-stretch"],
    ["hamstring-stretch", "hip-circle", "plank-up-down", "child-pose"],
  ],
};

/** 조합이 피로 회피로 3개 미만이 될 때 채우는 같은 초점 대체 풀 */
const FOCUS_FALLBACK_POOLS: Record<StrengthRoutineFocus, string[]> = {
  easy: ["calf-raise-bent", "dead-bug", "side-plank", "clamshell", "plank", "shoulder-tap-plank", "hip-circle", "glute-bridge", "pigeon-stretch", "knee-hug-stretch", "calf-stretch-wall"],
  quality: ["dead-bug", "side-plank", "plank", "shoulder-tap-plank", "plank-up-down", "clamshell", "glute-bridge", "hip-circle", "leg-swing", "calf-stretch-wall"],
  long: ["calf-raise-bent", "dead-bug", "plank-up-down", "side-plank", "plank", "clamshell", "glute-bridge", "hip-circle", "shoulder-tap-plank", "calf-stretch-wall"],
  rest: ["dead-bug", "plank-up-down", "side-plank", "plank", "shoulder-tap-plank", "clamshell", "glute-bridge", "hip-circle", "calf-raise-bent", "towel-toe-curl", "calf-stretch-wall"],
  taper: ["hip-circle", "ankle-circle", "dead-bug", "clamshell", "foam-roller-thigh", "leg-swing", "calf-stretch-wall", "glute-bridge", "pigeon-stretch"],
};

/** 스피드·인터벌 후(햄스트링·종아리 제외) → 코어·상체 우선 보완 순서 */
const CORE_UPPER_PRIORITY = ["plank", "shoulder-tap-plank", "side-plank", "dead-bug", "plank-up-down"];
const HIP_MOBILITY_POOL = ["hip-circle", "clamshell", "pigeon-stretch", "knee-hug-stretch", "ankle-circle", "glute-bridge", "figure-four-stretch"];

/** 근육통 심함·통증 → 근력 스킵 · 마사지·폼롤러·부드러운 스트레칭 회복 */
const RECOVERY_COMBOS: string[][] = [
  ["foam-roller-thigh", "hamstring-stretch", "calf-stretch-wall", "child-pose"],
  ["foam-roller-thigh", "quad-stretch", "pigeon-stretch", "child-pose"],
  ["knee-hug-stretch", "hamstring-stretch", "calf-stretch-wall", "child-pose"],
  ["foam-roller-thigh", "quad-stretch", "calf-stretch-wall", "child-pose"],
];

const FOCUS_TITLES: Record<StrengthRoutineFocus, string> = {
  easy: "발목·코어 안정 루틴 (이지런 날)",
  quality: "둔근 활성·스트라이드 파워 루틴",
  long: "하체 버티기·무릎 보호 루틴 (LSD·장거리 날)",
  rest: "하체·코어 기초 체력 루틴 (휴식일)",
  taper: "테이퍼 — 저부하 가동성·활성화 루틴",
};

/** 세션 타입별 부하 근육군 — 최근 3일 감쇠(1 · 0.75 · 0.45 · 0.2) 합산 */
export const SESSION_FATIGUE_LOAD: Record<PlannerDayKind, Partial<Record<StrengthMuscleGroup, number>>> = {
  interval: { hamstring: 1.2, calf: 1.0, quad: 0.5 },
  speed: { hamstring: 1.2, calf: 1.0, quad: 0.5 },
  hills: { quad: 1.1, calf: 1.0, hamstring: 0.6 },
  threshold: { hamstring: 1.1, calf: 1.0, quad: 0.9 },
  tempo: { hamstring: 1.0, calf: 0.9, quad: 0.9 },
  long: { quad: 1.0, hamstring: 1.0, calf: 0.3 },
  easy: { calf: 0.3, quad: 0.25 },
  recovery: { calf: 0.2, quad: 0.15 },
  rest: {},
  race: { quad: 1.3, hamstring: 1.2, calf: 1.1 },
};

const FATIGUE_DECAY = [1, 0.75, 0.45, 0.2];
export const FATIGUE_THRESHOLD = 0.75;
const MAJOR_GROUPS: StrengthMuscleGroup[] = ["quad", "hamstring", "calf", "core", "upper"];
const ALL_GROUPS: StrengthMuscleGroup[] = ["quad", "hamstring", "calf", "foot", "glute", "hip", "core", "upper"];

function emptyFatigue(): Record<StrengthMuscleGroup, number> {
  return { quad: 0, hamstring: 0, calf: 0, foot: 0, glute: 0, hip: 0, core: 0, upper: 0 };
}

/** 회원 선택(뻐근한 부위) → 회피 근육군 */
export function sorePartsToAvoidGroups(parts: SorePartKey[] | null | undefined): StrengthMuscleGroup[] {
  const avoid = new Set<StrengthMuscleGroup>();
  for (const p of parts ?? []) {
    const opt = SORE_PART_OPTIONS.find((o) => o.key === p);
    if (opt) for (const g of opt.avoid) avoid.add(g);
  }
  return Array.from(avoid);
}

/** 최근 세션(0=오늘, 1=어제 …) 부하를 감쇠 합산한 근육군별 피로도 */
export function computeFatigueWeights(
  recentSessions: Array<{ daysAgo: number; kind: PlannerDayKind }>,
): Record<StrengthMuscleGroup, number> {
  const weights = emptyFatigue();
  for (const s of recentSessions) {
    if (s.daysAgo < 0 || s.daysAgo >= FATIGUE_DECAY.length) continue;
    const load = SESSION_FATIGUE_LOAD[s.kind] ?? {};
    const decay = FATIGUE_DECAY[s.daysAgo];
    for (const g of ALL_GROUPS) weights[g] += (load[g] ?? 0) * decay;
  }
  return weights;
}

/** 피로 임계값(0.6) 이상인 근육군 */
export function fatiguedGroupsFromRecentSessions(
  recentSessions: Array<{ daysAgo: number; kind: PlannerDayKind }>,
): StrengthMuscleGroup[] {
  const w = computeFatigueWeights(recentSessions);
  return ALL_GROUPS.filter((g) => w[g] >= FATIGUE_THRESHOLD);
}

/** 날짜 문자열 YYYY-MM-DD 차이(일) */
function dateDiffDays(from: string, to: string): number {
  const a = Date.parse(`${String(from).slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(to).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 99;
  return Math.round((b - a) / 86400000);
}

function rotateArray<T>(list: T[], offset: number): T[] {
  const n = list.length;
  if (n === 0) return [];
  const k = ((offset % n) + n) % n;
  return [...list.slice(k), ...list.slice(0, k)];
}

function exerciseAllowedForFocus(id: string, focus: StrengthRoutineFocus, avoid: Set<StrengthMuscleGroup>, hidden: Set<string>): boolean {
  const ex = getStrengthExerciseById(id);
  if (!ex) return false;
  if (hidden.has(ex.id)) return false;
  if (ex.muscleGroups.some((g) => avoid.has(g))) return false;
  if (focus === "taper" && (ex.highLoad || ex.jump)) return false;
  if (focus === "quality" && ex.highLoad) return false;
  return true;
}

function avoidGroupNamesText(avoid: StrengthMuscleGroup[]): string {
  const order: StrengthMuscleGroup[] = ["quad", "hamstring", "calf", "foot", "glute", "hip", "core", "upper"];
  const short: Record<StrengthMuscleGroup, string> = {
    quad: "허벅지",
    hamstring: "햄스트링",
    calf: "종아리",
    foot: "발바닥",
    glute: "둔근",
    hip: "고관절",
    core: "코어",
    upper: "상체",
  };
  return order.filter((g) => avoid.includes(g)).map((g) => short[g]).join("·");
}

/** 실제 선택된 운동의 주 부하 부위로 보완 초점 문구를 만든다 (예: 코어·상체, 종아리·코어, 고관절) */
function selectedTargetText(ids: string[]): string {
  const count: Record<string, number> = {};
  for (const id of ids) {
    const ex = getStrengthExerciseById(id);
    if (!ex) continue;
    for (const g of ex.muscleGroups) count[g] = (count[g] ?? 0) + 1;
  }
  const parts: string[] = [];
  if ((count.core ?? 0) > 0) parts.push("코어");
  if ((count.upper ?? 0) > 0) parts.push("상체");
  if ((count.calf ?? 0) > 0 || (count.foot ?? 0) > 0) parts.push("종아리");
  if ((count.quad ?? 0) > 0) parts.push("허벅지");
  if ((count.hamstring ?? 0) > 0 || (count.glute ?? 0) > 0) parts.push("둔근");
  if ((count.hip ?? 0) > 0) parts.push("고관절");
  if (parts.length === 0) return "가벼운 가동성";
  return parts.slice(0, 2).join("·");
}


export type StrengthDayStatus = "strength" | "recovery_only" | "off";

/** 하루치 근력·보강 계획 (주간 일정 엔진 결과) */
export type StrengthDayPlan = {
  date: string;
  weekday: number;
  status: StrengthDayStatus;
  /** 진짜 근력이 들어간 날(달력 💪 표시 기준) — 회복 전용일은 false */
  hasStrength: boolean;
  routine: StrengthRoutine | null;
  /** 근력 없는 날 표시 — "오늘 근력 휴식 (근육 회복 중)" + 이유 + 선택 가동성 */
  offNotice: { title: string; detail: string; optional: string | null } | null;
  /** 왜 오늘 이 루틴인지 / 왜 쉬는지 1줄 */
  reason: string;
  focus: StrengthRoutineFocus | null;
  avoidedGroups: StrengthMuscleGroup[];
};

export type WeekStrengthPlan = {
  weekIndex: number;
  phaseGroup: StrengthPhaseGroup;
  phaseLabel: string;
  /** 이번 주 실제 근력 배치 횟수 */
  placedCount: number;
  frequencyMin: number;
  frequencyMax: number;
  /** 코치 과학 근거 1줄 */
  whyLine: string;
  days: Record<string, StrengthDayPlan>;
  lastStrengthDate: string | null;
};

export type WeekStrengthPlanOptions = {
  condition?: RoutineCondition;
  completionRate?: number | null;
  sorePartsByDate?: Record<string, SorePartKey[]>;
  prevLastStrengthDate?: string | null;
  prevDayKinds?: PlannerDayKind[];
  /** 회원 비노출(비공개) 운동 id 목록 — 생략하면 기본 15종 숨김, [] 이면 전부 공개 */
  hiddenIds?: HiddenStrengthIdsInput;
};

/** 주차/페이즈별 주간 근력 빈도 — 기초 2~3 / 강화 1~2 / 절정·테이퍼 0~1 / 대회 주간 0 */
export function strengthFrequencyForWeek(
  week: Pick<PlannerWeek, "phase" | "days"> & { isRaceWeek?: boolean },
): { min: number; max: number; target: number; hasRace: boolean; qualityCount: number } {
  const qualityCount = week.days.filter((d) => QUALITY_KINDS.includes(d.kind)).length;
  const hasRace = Boolean(week.isRaceWeek) || week.days.some((d) => d.isRace || d.kind === "race");
  const phaseGroup = phaseGroupForPhase(week.phase);
  if (hasRace) return { min: 0, max: 0, target: 0, hasRace, qualityCount };
  if (phaseGroup === "base") {
    const target = qualityCount >= 2 ? 2 : 3;
    return { min: 2, max: 3, target, hasRace, qualityCount };
  }
  if (phaseGroup === "build") {
    const target = qualityCount >= 2 ? 1 : 2;
    return { min: 1, max: 2, target, hasRace, qualityCount };
  }
  if (phaseGroup === "peak") return { min: 0, max: 1, target: 1, hasRace, qualityCount };
  return { min: 0, max: 1, target: 1, hasRace, qualityCount };
}

function dayPreferenceCost(day: PlannerDay): number {
  if (day.strength) return 0; // 플래너가 원래 근력을 배치했던 날 우선
  if (day.kind === "rest") return 0.5;
  if (day.kind === "easy" || day.kind === "recovery") return 1.5;
  if (day.kind === "long") return 2.5;
  return 4; // 고강도 훈련일 자체 — 당일 가벼운 활성화만
}

function sameStrengthPlan(a: PlannedStrengthItem[], b: PlannedStrengthItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if ((a[i].exerciseId ?? "") !== (b[i].exerciseId ?? "") && a[i].name !== b[i].name) return false;
  }
  return true;
}

function resolveDefaultItems(ids: string[], phaseGroup: StrengthPhaseGroup): PlannedStrengthItem[] {
  return ids
    .map((id) => makeDefaultItem(id, phaseGroup))
    .filter((v): v is PlannedStrengthItem => Boolean(v));
}

function buildExerciseList(
  items: PlannedStrengthItem[],
  opts: { reduceSets: boolean; capSets2: boolean },
): ResolvedRoutineExercise[] {
  const out: ResolvedRoutineExercise[] = [];
  for (const item of items) {
    let next = item;
    if (opts.capSets2) next = { ...next, sets: Math.min(2, next.sets) };
    if (opts.reduceSets) next = { ...next, sets: Math.max(1, next.sets - 1) };
    const lib = getStrengthExerciseById(next.exerciseId);
    if (opts.capSets2 && lib && (lib.highLoad || lib.jump)) continue;
    out.push(resolveItem(next));
  }
  return out;
}

function buildCustomRoutine(day: PlannerDay, phaseGroup: StrengthPhaseGroup, items: PlannedStrengthItem[]): StrengthRoutine {
  const exercises = items.map(resolveItem);
  return {
    dayDate: String(day.date).slice(0, 10),
    phaseGroup,
    phaseLabel: STRENGTH_PHASE_LABELS[phaseGroup],
    kind: "custom",
    title: "코치님이 편성한 근력·보강",
    summary: "코치님이 이번 주에 맞춰 직접 고른 근력·보강이에요. 운동 이름을 누르면 자세를 볼 수 있어요.",
    bodyParts: Array.from(new Set(exercises.map((e) => e.bodyPart))).slice(0, 4),
    totalMin: routineMinutes(exercises),
    adjustedKind: "custom",
    adjustedLabel: null,
    isCustom: true,
    exercises,
    focus: null,
    focusLabel: "코치 편성 루틴",
    whyLine: null,
    caution: null,
    comboKey: "코치",
    avoidedGroups: [],
  };
}

function buildRecoveryRoutine(args: {
  day: PlannerDay;
  phaseGroup: StrengthPhaseGroup;
  comboIndex: number;
  pain: boolean;
  hidden: Set<string>;
}): StrengthRoutine {
  const { day, phaseGroup, comboIndex, pain, hidden } = args;
  const rawCombo = RECOVERY_COMBOS[comboIndex % RECOVERY_COMBOS.length];
  let combo = rawCombo.filter((id) => !hidden.has(id));
  if (combo.length === 0) {
    // 비공개 설정이 늘어 조합이 비면 공개된 스트레칭·회복 운동으로 대체
    combo = STRENGTH_EXERCISES.filter((ex) => ex.category === "stretch" && !hidden.has(ex.id))
      .slice(0, 4)
      .map((ex) => ex.id);
  }
  const items = resolveDefaultItems(combo, phaseGroup).map((it) => ({ ...it, sets: Math.min(2, it.sets) }));
  const exercises = items.map(resolveItem);
  const adjustedLabel = pain
    ? "🩹 통증 → 고부하·점프 제외 · 부담 없는 가벼운 스트레칭·복식호흡으로 자동 완화"
    : "😮‍💨 근육통 심함 선택 → 근력은 자동 건너뛰고 마사지·폼롤러·부드러운 스트레칭 회복으로 전환했어요";
  return {
    dayDate: String(day.date).slice(0, 10),
    phaseGroup,
    phaseLabel: STRENGTH_PHASE_LABELS[phaseGroup],
    kind: "recovery",
    title: pain ? "통증 회복 — 부담 없는 가벼운 스트레칭·호흡" : "근육통 회복 — 마사지·폼롤러·부드러운 스트레칭",
    summary: "고부하·점프 없이 부담 없는 스트레칭·폼롤러·호흡으로 근육을 풀어 주는 회복 루틴이에요. 오늘은 근력은 쉬어 가요.",
    bodyParts: ["회복", "이완"],
    totalMin: routineMinutes(exercises),
    adjustedKind: pain ? "pain_recovery" : "sore_recovery",
    adjustedLabel,
    isCustom: false,
    exercises,
    focus: null,
    focusLabel: "회복 · 마사지·폼롤러·부드러운 스트레칭",
    whyLine: pain ? null : "근육통 심함 선택 반영 · 근력 자동 스킵 → 회복 루틴으로 전환했어요",
    caution: STRENGTH_FOCUS_CAUTIONS.recovery,
    comboKey: "R",
    avoidedGroups: [],
  };
}

function buildScheduledRoutine(args: {
  day: PlannerDay;
  phaseGroup: StrengthPhaseGroup;
  focus: StrengthRoutineFocus;
  comboIndex: number;
  condition: RoutineCondition;
  completionRate: number | null;
  soreParts: SorePartKey[];
  autoAvoid: StrengthMuscleGroup[];
  autoCauseKind: PlannerDayKind | null;
  customItems: PlannedStrengthItem[] | null;
  hidden: Set<string>;
}): { routine: StrengthRoutine | null; hasStrength: boolean; reason: string; avoidedGroups: StrengthMuscleGroup[] } {
  const { day, phaseGroup, focus, comboIndex, condition, completionRate, soreParts, autoAvoid, autoCauseKind, customItems, hidden } = args;
  if (customItems) {
    const routine = buildCustomRoutine(day, phaseGroup, customItems);
    return { routine, hasStrength: true, reason: "코치님이 직접 편성한 근력·보강", avoidedGroups: [] };
  }
  const pain = condition === "pain";
  const soreAll = (soreParts ?? []).includes("sore_all");
  if (pain || soreAll) {
    const routine = buildRecoveryRoutine({ day, phaseGroup, comboIndex, pain, hidden });
    return { routine, hasStrength: false, reason: routine.whyLine ?? routine.focusLabel ?? "회복 루틴", avoidedGroups: [] };
  }

  const soreAvoid = sorePartsToAvoidGroups(soreParts);
  const avoid = new Set<StrengthMuscleGroup>([...autoAvoid, ...soreAvoid]);
  const userPicked = soreAvoid.length > 0;
  const allMajorAvoided = MAJOR_GROUPS.every((g) => avoid.has(g));
  const focusKey: StrengthRoutineFocus = phaseGroup === "taper" ? "taper" : focus;

  let ids: string[] = [];
  let comboKey: string = COMBO_KEYS[comboIndex % COMBO_KEYS.length];
  let hipMode = allMajorAvoided;
  if (!hipMode) {
    const combos = STRENGTH_FOCUS_COMBOS[focusKey];
    const combo = combos[comboIndex % combos.length];
    comboKey = COMBO_KEYS[comboIndex % combos.length];
    const allow = (id: string) => exerciseAllowedForFocus(id, focusKey, avoid, hidden);
    ids = combo.filter(allow);
    if (ids.length < 4) {
      const avoidCalfOrHam = avoid.has("calf") || avoid.has("hamstring") || avoid.has("foot");
      const fillOrder = avoidCalfOrHam && !(avoid.has("core") || avoid.has("upper"))
        ? [...CORE_UPPER_PRIORITY, ...rotateArray(FOCUS_FALLBACK_POOLS[focusKey], comboIndex)]
        : rotateArray(FOCUS_FALLBACK_POOLS[focusKey], comboIndex);
      for (const id of fillOrder) {
        if (ids.length >= 4) break;
        if (!ids.includes(id) && allow(id)) ids.push(id);
      }
    }
    if (ids.length < 2) {
      hipMode = true;
      for (const id of rotateArray(HIP_MOBILITY_POOL, comboIndex)) {
        if (ids.length >= 4) break;
        if (!ids.includes(id) && allow(id)) ids.push(id);
      }
    }
  } else {
    const allow = (id: string) => exerciseAllowedForFocus(id, "taper", avoid, hidden);
    for (const id of rotateArray(HIP_MOBILITY_POOL, comboIndex)) {
      if (ids.length >= 4) break;
      if (allow(id) && !ids.includes(id)) ids.push(id);
    }
  }
  ids = ids.slice(0, 4);
  if (ids.length === 0) return { routine: null, hasStrength: false, reason: "오늘은 회복에 집중하세요", avoidedGroups: Array.from(avoid) };

  const tired = condition === "tired" || (completionRate != null && Number.isFinite(completionRate) && completionRate < 0.7);
  const items = resolveDefaultItems(ids, phaseGroup);
  const exercises = items.map((item) => {
    let next = item;
    if (phaseGroup === "taper") next = { ...next, sets: Math.min(2, next.sets) };
    if (tired) next = { ...next, sets: Math.max(1, next.sets - 1) };
    return resolveItem(next);
  });
  if (exercises.length === 0) return { routine: null, hasStrength: false, reason: "오늘은 회복에 집중하세요", avoidedGroups: Array.from(avoid) };

  let adjustedKind: StrengthRoutineAdjustedKind = "normal";
  let adjustedLabel: string | null = null;
  if (phaseGroup === "taper") {
    adjustedKind = "taper_light";
    adjustedLabel = "🏁 테이퍼 주간 → 하체 고강도 제외 · 가동성·코어·스트레칭 위주로 가볍게";
  } else if (tired) {
    adjustedKind = "tired_reduced";
    adjustedLabel = "😓 피곤·수행률 70% 미만 → 세트를 1개씩 줄인 간편 버전";
  }

  const avoidedList = hipMode ? MAJOR_GROUPS.filter((g) => avoid.has(g)) : Array.from(avoid);
  const baseFocusLabel = STRENGTH_FOCUS_LABELS[focusKey];
  let whyLine: string | null = null;
  if (hipMode) {
    whyLine = userPicked
      ? "선택 반영 · 전신 피로 → 고관절 가동성·안정화 위주로 바꿨어요"
      : "전신 누적 피로 반영 → 고관절 가동성·안정화 위주로 바꿨어요";
  } else if (avoidedList.length > 0) {
    const suffix = `${avoidGroupNamesText(avoidedList)} 제외, ${selectedTargetText(ids)} 위주로 바꿨어요`;
    if (userPicked) {
      const labels = (soreParts ?? [])
        .map((k) => SORE_PART_OPTIONS.find((o) => o.key === k)?.label)
        .filter((v): v is string => Boolean(v));
      whyLine = `${labels.join("·")} 피로 반영 · ${suffix}`;
    } else {
      const cause = autoCauseKind && autoCauseKind !== "rest"
        ? `${autoCauseKind === day.kind ? "오늘" : "어제"} ${DAY_KIND_KO[autoCauseKind]} 여파 · `
        : "최근 훈련 여파 · ";      whyLine = `${cause}${suffix}`;
    }
  }

  const title = hipMode ? "고관절 가동성·안정화 루틴" : FOCUS_TITLES[focusKey];
  const routine: StrengthRoutine = {
    dayDate: String(day.date).slice(0, 10),
    phaseGroup,
    phaseLabel: STRENGTH_PHASE_LABELS[phaseGroup],
    kind: "main",
    title,
    summary: baseFocusLabel,
    bodyParts: Array.from(new Set(exercises.map((e) => e.bodyPart))).slice(0, 4),
    totalMin: routineMinutes(exercises),
    adjustedKind,
    adjustedLabel,
    isCustom: false,
    exercises,
    focus: focusKey,
    focusLabel: hipMode ? "전신 피로 · 고관절 가동성·안정화 중심" : baseFocusLabel,
    whyLine,
    caution: STRENGTH_FOCUS_CAUTIONS[phaseGroup === "taper" ? "taper" : focusKey],
    comboKey,
    avoidedGroups: avoidedList,
  };
  const reason = whyLine ?? baseFocusLabel;
  return { routine, hasStrength: true, reason, avoidedGroups: avoidedList };
}

function offNoticeForDay(args: {
  day: PlannerDay;
  dayIndex: number;
  days: PlannerDay[];
  chosenDates: Set<string>;
  phaseGroup: StrengthPhaseGroup;
  phaseLabel: string;
  placedCount: number;
  hasRace: boolean;
  forcedOff: boolean;
}): { title: string; detail: string; optional: string | null } | null {
  const { day, dayIndex, days, chosenDates, phaseGroup, phaseLabel, placedCount, hasRace, forcedOff } = args;
  if (day.isRace || day.kind === "race") return null;
  const next = days[dayIndex + 1] ?? null;
  const prev = days[dayIndex - 1] ?? null;
  const prevIsStrength = Boolean(prev && chosenDates.has(prev.date));
  const nextIsStrength = Boolean(next && chosenDates.has(next.date));
  const nextIsQuality = Boolean(next && HIGH_INTENSITY_OR_RACE_KINDS.includes(next.kind));
  const optional = "5분 폼롤러/가동성 회복(선택)";
  let detail: string;
  if (forcedOff) {
    detail = "코치님이 이번 주 근력에서 제외한 날이에요.";
  } else if (hasRace || phaseGroup === "taper" && placedCount === 0) {
    detail = hasRace ? "대회 주간 · 근력 OFF — 가동성·스트레칭으로 몸을 가볍게" : "테이퍼 주간 · 근력은 저부하 1회만 배치했어요";
  } else if (nextIsQuality) {
    detail = `내일 ${DAY_KIND_KO[next!.kind]} 전날 · 하체 피로를 남기지 않도록 오늘은 근력 OFF`;
  } else if (prevIsStrength) {
    detail = "어제 근력 후 48시간 근육 회복일이에요";
  } else if (nextIsStrength) {
    detail = "내일 근력 예정 · 오늘은 회복 (48시간 간격 유지)";
  } else if (placedCount > 0) {
    detail = `${phaseLabel} · 이번 주 근력 ${placedCount}회 배치 완료 — 남은 날은 근육 회복`;
  } else {
    detail = `${phaseLabel} · 이번 주는 근력 OFF (가동성·회복 위주)`;
  }
  return { title: "오늘 근력 휴식 (근육 회복 중)", detail, optional };
}

/**
 * 주간 근력·보강 일정 — 운동생리학 규칙(빈도·48시간·고강도 전날 보호·부위 피로 회피)으로
 * 7일 전체를 결정론적으로 배치한다.
 *   · 기초 2~3회 / 강화 1~2회 / 절정·테이퍼 0~1회 / 대회 주간 0회
 *   · 연속 이틀 금지 (직전 주 마지막 배치일과도 48시간 간격)
 *   · 고강도(인터벌·LT·템포·스피드·언덕·레이스) 전날 금지
 *   · 코치가 직접 수정한 strength_plan 만 덮어쓰기로 인정 (예전 기본값과 같으면 자동 로테이션)
 */
export function buildWeekStrengthPlan(
  week: Pick<PlannerWeek, "index" | "phase" | "phaseName" | "isRaceWeek" | "days">,
  opts: WeekStrengthPlanOptions = {},
): WeekStrengthPlan {
  const days = [...week.days].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const phaseGroup = phaseGroupForPhase(week.phase);
  const phaseLabel = STRENGTH_PHASE_LABELS[phaseGroup];
  const freq = strengthFrequencyForWeek({ phase: week.phase, days, isRaceWeek: week.isRaceWeek });
  const condition = opts.condition ?? null;
  const completionRate = opts.completionRate ?? null;
  const prevLast = opts.prevLastStrengthDate ?? null;
  // 비공개(숨김) 운동 — 기본 15종(또는 관리자 저장 목록). 생략 시 기본값을 쓴다
  const hiddenList = opts.hiddenIds === undefined ? [...DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS] : (opts.hiddenIds ?? []);
  const hidden = new Set<string>(hiddenList);

  // 1) 코치 커스텀 strength_plan / 강제 제외 판별
  const forcedCustom = new Map<string, PlannedStrengthItem[]>();
  const forcedOff = new Set<string>();
  for (const d of days) {
    const extra = d as PlannerDay & { strength_plan?: unknown };
    const stored = normalizeStrengthPlan(extra.strength_plan);
    if (stored === null) continue;
    const legacy = defaultStrengthPlanForDay({ phase: week.phase, index: week.index }, d, hiddenList);
    if (stored.length === 0) {
      if (legacy.length > 0) forcedOff.add(d.date);
      continue;
    }
    if (sameStrengthPlan(stored, legacy)) continue;
    forcedCustom.set(d.date, stored);
  }

  const forcedIdx: number[] = [];
  days.forEach((d, i) => {
    if (forcedCustom.has(d.date)) forcedIdx.push(i);
  });

  // 2) 자동 배치 후보
  const eligible: number[] = [];
  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    if (d.isRace || d.kind === "race") continue;
    if (forcedCustom.has(d.date) || forcedOff.has(d.date)) continue;
    const next = days[i + 1];
    if (next && HIGH_INTENSITY_OR_RACE_KINDS.includes(next.kind)) continue;
    if (i === 0 && prevLast && dateDiffDays(prevLast, d.date) < 2) continue;
    if (forcedIdx.some((j) => Math.abs(j - i) === 1)) continue;
    eligible.push(i);
  }

  const targetTotal = Math.min(freq.target, freq.max);
  const goalAdds = Math.max(0, targetTotal - forcedIdx.length);
  let bestMask: number | null = null;
  let bestSize = -1;
  let bestCost = Number.POSITIVE_INFINITY;
  const n = eligible.length;
  if (goalAdds > 0 && n > 0) {
    for (let mask = 0; mask < 1 << n; mask++) {
      let size = 0;
      let cost = 0;
      let prev = -99;
      let ok = true;
      for (let k = 0; k < n; k++) {
        if (!(mask & (1 << k))) continue;
        const i = eligible[k];
        if (i - prev === 1) {
          ok = false;
          break;
        }
        prev = i;
        size += 1;
        cost += dayPreferenceCost(days[i]);
      }
      if (!ok || size === 0 || size > goalAdds) continue;
      if (
        size > bestSize ||
        (size === bestSize && cost < bestCost) ||
        (size === bestSize && cost === bestCost && (bestMask === null || mask < bestMask))
      ) {
        bestMask = mask;
        bestSize = size;
        bestCost = cost;
      }
    }
  }

  const chosenIdx = new Set<number>(forcedIdx);
  if (bestMask !== null) {
    for (let k = 0; k < n; k++) if (bestMask & (1 << k)) chosenIdx.add(eligible[k]);
  }
  const chosenDates = new Set(days.filter((_, i) => chosenIdx.has(i)).map((d) => d.date));
  const placedCount = chosenIdx.size;

  // 3) 각 배치일 루틴
  const sortedChosen = Array.from(chosenIdx).sort((a, b) => a - b);
  const slotOf = new Map<number, number>();
  sortedChosen.forEach((i, slot) => slotOf.set(i, slot));

  const daysOut: Record<string, StrengthDayPlan> = {};
  const prevKindsTail = (opts.prevDayKinds ?? []).slice(-3);

  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    const dateKey = String(d.date).slice(0, 10);
    const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
    const wdNum = Math.max(0, weekdays.indexOf(d.weekday));
    const isChosen = chosenIdx.has(i);

    if (!isChosen) {
      const notice = offNoticeForDay({
        day: d,
        dayIndex: i,
        days,
        chosenDates,
        phaseGroup,
        phaseLabel,
        placedCount,
        hasRace: freq.hasRace,
        forcedOff: forcedOff.has(dateKey),
      });
      daysOut[dateKey] = {
        date: dateKey,
        weekday: wdNum,
        status: "off",
        hasStrength: false,
        routine: null,
        offNotice: notice,
        reason: notice ? notice.detail : d.isRace ? "레이스 데이" : "오늘은 근력 휴식",
        focus: null,
        avoidedGroups: [],
      };
      continue;
    }

    const slot = slotOf.get(i) ?? 0;
    const focus: StrengthRoutineFocus = phaseGroup === "taper" ? "taper" : (FOCUS_BY_DAY_KIND[d.kind] ?? "easy");
    const comboLen = STRENGTH_FOCUS_COMBOS[focus].length;
    const comboIndex = (week.index - 1 + slot) % comboLen; // 주차가 바뀌면 다른 조합부터 순환
    const recent: Array<{ daysAgo: number; kind: PlannerDayKind }> = [];
    for (let k = 0; k < prevKindsTail.length; k++) {
      const daysAgo = prevKindsTail.length - k + i;
      if (daysAgo < 4) recent.push({ daysAgo, kind: prevKindsTail[k] });
    }
    for (let j = Math.max(0, i - 3); j <= i; j++) recent.push({ daysAgo: i - j, kind: days[j].kind });
    const autoAvoid = fatiguedGroupsFromRecentSessions(recent);
    // 피로의 주 원인 세션 (같은 날 품질·장거리 > 어제 품질·장거리 > 같은 날 기타 > 어제 기타 > 직전 주 마지막)
    const causeCandidates: Array<PlannerDayKind | null> = [
      d.kind,
      i > 0 ? days[i - 1].kind : null,
      prevKindsTail.length > 0 ? prevKindsTail[prevKindsTail.length - 1] : null,
    ];
    const autoCauseKind =
      causeCandidates.find((k): k is PlannerDayKind => Boolean(k && k !== "rest" && isQualityOrLong(k))) ??
      causeCandidates.find((k): k is PlannerDayKind => Boolean(k && k !== "rest")) ??
      null;
    const soreParts = opts.sorePartsByDate?.[dateKey] ?? [];
    const built = buildScheduledRoutine({
      day: d,
      phaseGroup,
      focus,
      comboIndex,
      condition,
      completionRate,
      soreParts,
      autoAvoid,
      autoCauseKind,
      customItems: forcedCustom.get(dateKey) ?? null,
      hidden,
    });
    daysOut[dateKey] = {
      date: dateKey,
      weekday: wdNum,
      status: built.hasStrength ? "strength" : built.routine ? "recovery_only" : "off",
      hasStrength: built.hasStrength,
      routine: built.routine,
      offNotice: null,
      reason: built.reason,
      focus: built.hasStrength ? focus : null,
      avoidedGroups: built.avoidedGroups,
    };
  }

  const lastStrengthDate = sortedChosen.length > 0 ? days[sortedChosen[sortedChosen.length - 1]].date : null;

  const freqWord = `주 ${placedCount}회`;
  let whyLine: string;
  if (freq.hasRace) {
    whyLine = "대회 주간 · 근력 OFF — 가동성·스트레칭으로 몸을 가볍게";
  } else if (phaseGroup === "base") {
    whyLine = `기초 적응기 · 조깅 비중이 높은 주간이라 근력은 ${freqWord} 배치했어요 (48시간 회복 확보)`;
  } else if (phaseGroup === "build") {
    whyLine = freq.qualityCount >= 2
      ? `강화기 · 고강도(LT/인터벌) 주간이라 근력은 ${freqWord}만 배치했어요 (48시간 회복 확보)`
      : `강화기 · 근력은 ${freqWord} 배치했어요 (48시간 회복 확보)`;
  } else if (phaseGroup === "peak") {
    whyLine = `절정기 · 대회 1~3주 전이라 근력은 ${freqWord} 가볍게만 배치했어요 (DOMS 방지)`;
  } else {
    whyLine = `테이퍼기 · 근력은 ${freqWord} 저부하 활성화만 배치했어요 (DOMS 방지)`;
  }

  return {
    weekIndex: week.index,
    phaseGroup,
    phaseLabel,
    placedCount,
    frequencyMin: freq.min,
    frequencyMax: freq.max,
    whyLine,
    days: daysOut,
    lastStrengthDate,
  };
}

function isQualityOrLong(kind: PlannerDayKind): boolean {
  return kind === "long" || QUALITY_KINDS.includes(kind);
}

/**
 * 하루치 근력·보강 루틴 해석 (하위호환 래퍼).
 *  · 주간 일정 엔진(buildWeekStrengthPlan)의 그날 결과를 돌려준다.
 *  · 근력 배치일이 아니거나 레이스 데이면 null.
 *  · 통증·근육통 심함 → 회복 스트레칭 루틴(hasStrength=false) 반환.
 */
export function buildStrengthRoutine(args: BuildStrengthRoutineArgs): StrengthRoutine | null {
  const { week, day } = args;
  if (!day || day.isRace || day.kind === "race") return null;
  const days = week.days && week.days.length > 0 ? week.days : [day];
  const plan = buildWeekStrengthPlan(
    {
      index: week.index,
      phase: week.phase,
      phaseName: week.phaseName ?? "",
      isRaceWeek: week.isRaceWeek ?? days.some((d) => d.isRace),
      days,
    },
    {
      condition: args.condition,
      completionRate: args.completionRate,
      sorePartsByDate: args.soreParts ? { [String(day.date).slice(0, 10)]: args.soreParts } : undefined,
      prevLastStrengthDate: args.prevLastStrengthDate,
      prevDayKinds: args.prevDayKinds,
      hiddenIds: args.hiddenIds,
    },
  );
  return plan.days[String(day.date).slice(0, 10)]?.routine ?? null;
}

/* ------------------------------------------------------------------ */
/*  검색 (관리자 운동 추가 피커)                                          */
/* ------------------------------------------------------------------ */

/** 웨이트(기구·중량) 장비 키워드 — 검색어 「웨이트」로도 걸리게 한다 */
const WEIGHTED_EQUIPMENT_RE = /덤벨|바벨|케틀벨|머신|중량/;

export function searchStrengthExercises(
  query: string,
  category: StrengthCategory | "all",
  hiddenIds?: HiddenStrengthIdsInput,
): StrengthExercise[] {
  const q = query.trim().toLowerCase();
  const hidden = hiddenStrengthExerciseIdSet(hiddenIds);
  return STRENGTH_EXERCISES.filter((ex) => {
    if (hidden.has(ex.id)) return false;
    if (category !== "all" && ex.category !== category) return false;
    if (!q) return true;
    return (
      ex.name.toLowerCase().includes(q) ||
      ex.shortName.toLowerCase().includes(q) ||
      ex.bodyPart.toLowerCase().includes(q) ||
      ex.targetMuscleLabel.toLowerCase().includes(q) ||
      ex.equipment.toLowerCase().includes(q) ||
      (WEIGHTED_EQUIPMENT_RE.test(ex.equipment) && "웨이트".includes(q)) ||
      ex.id.toLowerCase().includes(q)
    );
  });
}

/** 운동의 모든 프레임 이미지 경로 (테스트·검증용) */
export function allStrengthFrameUrls(): string[] {
  const out: string[] = [];
  for (const ex of STRENGTH_EXERCISES) for (const f of ex.frames) out.push(f.imageUrl);
  return out;
}

/** 쉬운 말 원칙 위반 검사용 — 헬스장 전문 용어 목록 */
export const JARGON_TERMS = [
  "RDL",
  "RPE",
  "Eccentric",
  "플라이오",
  "중둔근",
  "대퇴사두근",
  "가자미근",
  "비복근",
  "햄스트링근",
  "VO2",
  "LT2",
  "GLP",
] as const;

export function findJargonTerms(text: string): string[] {
  const found: string[] = [];
  for (const term of JARGON_TERMS) {
    if (text.toLowerCase().includes(term.toLowerCase())) found.push(term);
  }
  return found;
}
