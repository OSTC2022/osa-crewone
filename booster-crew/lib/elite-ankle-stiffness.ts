/**
 * 크루원 엘리트 코칭 엔진 — 2단계: 아킬레스·발목 강성 & 짧은 접지시간(GCT) 프로토콜 (순수 계산 모듈)
 *
 *  · 새 SQL 없이 기존 assigned_training_plans / plan_json 구조를 그대로 재사용한다(plan_json.eliteStrengthMode).
 *  · 근거: Tsai et al.(2024) 고부하 등척성 아킬레스 부하 · Kubo et al.(2017) 등척성→건 강성 · Fouré et al.(2010) 플라이오→아킬레스
 *    · Van Hooren et al.(2024) 수직·다리 강성↑=에너지 비용↓ · Folland et al.(2017) 짧은 GCT·낮은 듀티팩터 · Blagrove et al.(2017) 근력 트레이닝.
 *  · 주 2회 · 최소 48시간 간격 · 4주차 deload · 테이퍼 자동 해제(홀드·플라이오 해제 → 드릴로 탄성 유지 / 레이스 주 전체 해제).
 *  · 노하우 보호: 처방 파라미터·근거·비율은 총관리자 화면(/pace/planner) 요약에만. 회원 화면(/my-plan)에는
 *    그날 실행할 동작·세트·시간·큐잉과 1줄 안전 큐만 넘긴다(근거·논문·공식 없음).
 *  · 서버·클라이언트 공용(부수효과 없음, DB 접근 없음).
 */

import {
  PLANNER_WEIGHT_TIERS,
  resolveWeightTier,
  type PlannerMuscleCondition,
  type PlannerPhaseId,
  type PlannerWeightTier,
} from '@/lib/training-planner-patterns'

/* ------------------------------------------------------------------ */
/*  타입                                                               */
/* ------------------------------------------------------------------ */

export type AnkleStiffnessTier = PlannerWeightTier // 'general' | 'competitive' | 'elite'

/** 훈련 단계 — 플래너 주차(phase)를 탄력·역학 관점으로 압축한 5단계 */
export type AnkleTrainingPhase = 'base' | 'build' | 'peak' | 'taper' | 'race'

/** 도입 단계 — 1~2주 등척성+드릴만 → 3~8주 플라이오 정량 → 9주+ 플라이오 +1세트 */
export type AnkleProgressionStage = 'intro' | 'develop' | 'peak'

/** 이번 주 루틴 모드 — 정상 / deload(세트 1/2) / 테이퍼(탄성 유지) / 레이스 주(전체 해제) / 근육·부상 보류 */
export type AnkleRoutineMode = 'full' | 'deload' | 'taper_maintain' | 'race_release' | 'held'

/** 아킬레스·발목 아침 안전 기준 3단계(초록/노랑/빨강) */
export type AnkleSafetyLevel = 'green' | 'yellow' | 'red'

export type AnkleExerciseBlockId = 'isometric' | 'plyo' | 'drill'

export type AnkleExercise = {
  /** 동작 고유 키 */
  id: string
  /** 회원 화면 표시 이름(간결) */
  name: string
  /** 총관리자 화면 표시 이름(해부학적 부위 포함) */
  adminName: string
  /** 처방 — 예: "30~45초 × 3세트" */
  dose: string
  /** 핵심 큐잉 1줄 */
  cue: string
  /** 기존 보강운동 라이브러리(99종)에 같은 동작이 있으면 안전 매핑 — 없으면 null(텍스트 루틴 전용) */
  libraryId: string | null
}

export type AnkleRoutineBlock = {
  id: AnkleExerciseBlockId
  /** 총관리자 화면 블록 제목 */
  title: string
  /** 회원 화면 블록 제목(짧게) */
  memberTitle: string
  exercises: AnkleExercise[]
}

export type AnkleRoutineSession = {
  date: string
  weekday: string
  /** 세션 A(주초) · B(주말 전) */
  code: 'A' | 'B'
  /** 회원 화면 배지 — '세션 A' 등 */
  badge: string
  /** 세션 주제 1줄 */
  focus: string
  blocks: AnkleRoutineBlock[]
}

/** 플래너 주간 스케줄 계산에 쓰는 최소 일(Day) 형태 */
export type AnkleScheduleDay = {
  date: string
  kind: string
  isRace?: boolean | null
}

export type AnkleWeekPlanInput = {
  /** 플랜 주차(1-based) */
  weekIndex: number
  totalWeeks: number
  /** 플래너 주차의 phase (base/hills/endurance/vo2/specific/taper) */
  phase?: PlannerPhaseId | string | null
  /** 그 주의 일 목록(월~일) — 세션 요일을 고르는 데 쓴다 */
  days: AnkleScheduleDay[]
  /** 체중 기준 수준 — general(초중급 기본형) / competitive(기록형) / elite(엘리트) */
  tier?: PlannerWeightTier | string | null
  /** 배정 당시 근육·부상 상태 — recovering/sore 면 탄력 모드 미적용 */
  muscleCondition?: PlannerMuscleCondition | string | null
  /** 회원이 그 날짜에 표시한 아픈 부위(calf / sore_all 이면 그날 세션 보류) */
  sorePartsByDate?: Record<string, string[] | null | undefined> | null
}

export type AnkleWeekPlan = {
  weekIndex: number
  tier: AnkleStiffnessTier
  tierProtocolLabel: string
  phase: AnkleTrainingPhase
  phaseLabel: string
  stage: AnkleProgressionStage
  stageLabel: string
  mode: AnkleRoutineMode
  modeLabel: string
  /** 루틴이 해제되어 세션이 없는가 */
  released: boolean
  heldReason: 'muscle_condition' | 'taper_release' | 'race_release' | null
  isDeload: boolean
  sessions: AnkleRoutineSession[]
  /** '월 · 금' — 세션이 2개일 때 */
  weekdayLabel: string
  /** '72시간 간격' — 세션 간 최소 48시간 보장 */
  intervalLabel: string
  note: string
}

/* ------------------------------------------------------------------ */
/*  상수 · 처방 데이터                                                  */
/* ------------------------------------------------------------------ */

/** 최소 세션 간격(시간) — 건(tendon) 적응은 48시간 회복을 요구한다 */
export const ANKLE_MIN_GAP_HOURS = 48

/** deload 주기 — 플래너 스케줄과 같은 4주차 deload */
export const ANKLE_DELOAD_EVERY_WEEKS = 4

/** 플라이오 도입 — 첫 2주는 등척성 + 드릴만 */
export const ANKLE_INTRO_WEEKS = 2
/** 플라이오 +1세트 강화 시작 주차 */
export const ANKLE_PEAK_FROM_WEEK = 9

/** 아킬레스·발목 아침 안전 기준 3단계(초록/노랑/빨강) + 다음 주 deload 권고 */
export const ANKLE_SAFETY_RAIL: ReadonlyArray<{
  level: AnkleSafetyLevel
  label: string
  criteria: string
  action: string
  nextWeek: 'continue' | 'deload' | 'hold'
}> = [
  {
    level: 'green',
    label: '🟢 초록 — 계획대로',
    criteria: '아침 첫발 뻣뻣함이 평소와 같고 통증 없음',
    action: '예정대로 등척성 카프 홀드 + 플라이오 + 드릴 진행',
    nextWeek: 'continue',
  },
  {
    level: 'yellow',
    label: '🟡 노랑 — 그날 홉·점프 중단',
    criteria: '아침 뻣뻣함이 평소보다 심하거나 24~48시간 남는 아킬레스 통증 · 통증 3/10 이하',
    action: '그날은 플라이오·홉 중단(등척성 카프 홀드·드릴만) · 다음 주 세트 한 단계 ↓ (deload)',
    nextWeek: 'deload',
  },
  {
    level: 'red',
    label: '🔴 빨강 — 탄력 모드 전체 휴식',
    criteria: '통증 3/10 초과 · 2일 이상 지속 · 걷기·계단에서 아픔 · 붓기·열감',
    action: '탄력 모드 전체 휴식 → 회복되면 한 단계 낮춰 재개 · 계속되면 전문가 상담',
    nextWeek: 'hold',
  },
]

/** 회원 화면 1줄 안전 큐 — 근거·비율 없이 오늘 행동만 */
export const ANKLE_MEMBER_SAFETY_CUE =
  '아침에 발목이 뻣뻣하거나 아프면 오늘은 홉·점프를 건너뛰고 등척성만 하세요.'

/** 총관리자 화면 전용 근거 1줄 */
export const ANKLE_EVIDENCE_LINE =
  'Tsai et al.(2024) · Kubo et al.(2017) · Fouré et al.(2010) · Van Hooren et al.(2024) · Folland et al.(2017) — 총관리자 화면 전용 요약'

/** 단계별(수준별) 처방 — 초중급 일반 / 기록형 / 엘리트 */
type TierProtocol = {
  /** 프로토콜 단계 이름 */
  protocolLabel: string
  iso: {
    secondsLabel: string
    sets: number
    /** 엘리트 한발 옵션 */
    singleLegOption: boolean
  }
  plyo: {
    id: string
    name: string
    adminName: string
    repsLabel: string
    sets: number
    cue: string
    libraryId: string | null
  }
  /** 세션 B 고속 드릴 — general 은 항상 100m 스트라이드, 기록형·엘리트는 홀수 주 언덕 전력 */
  hillPower: boolean
}

export const ANKLE_TIER_PROTOCOLS: Record<AnkleStiffnessTier, TierProtocol> = {
  general: {
    protocolLabel: '초중급 기본형',
    iso: { secondsLabel: '20~30초', sets: 2, singleLegOption: false },
    plyo: {
      id: 'plyo-pogo-two',
      name: '양발 포고 홉',
      adminName: '양발 포고 홉 (발목만으로 제자리 튕기기)',
      repsLabel: '10회',
      sets: 2,
      cue: '뜨거운 바닥 — 발목만으로 최대한 빨리 튕기기 · 무릎은 살짝 굽힘',
      // 기본 비공개(검수 전) 보강운동 'pogo-hop' 은 라이브러리 매핑을 두지 않는다 —
      // 발목 프로토콜은 별도 큐레이션 텍스트 루틴으로만 제공(숨김 운동 ID·가이드 노출 0)
      libraryId: null,
    },
    hillPower: false,
  },
  competitive: {
    protocolLabel: '기록형',
    iso: { secondsLabel: '30~45초', sets: 3, singleLegOption: false },
    plyo: {
      id: 'plyo-pogo-single',
      name: '한발 포고 홉 (좌·우 각)',
      adminName: '한발 포고 홉 (좌·우 각각 · 발목 고정)',
      repsLabel: '8~10회',
      sets: 2,
      cue: '발목 고정 · 발뒤꿈치 높이 유지 · 같은 자리에서만',
      libraryId: null,
    },
    hillPower: true,
  },
  elite: {
    protocolLabel: '엘리트',
    iso: { secondsLabel: '30~45초', sets: 4, singleLegOption: true },
    plyo: {
      id: 'plyo-low-drop-jump',
      name: '로우 드롭 점프 (15~30cm)',
      adminName: '로우 드롭 점프 (15~30cm 박스 · 최소 접지시간)',
      repsLabel: '5~6회',
      sets: 2,
      cue: '낮은 박스에서 떨어져 착지 즉시 최소 접지로 점프 · 무릎·고관절 부드럽게',
      libraryId: null,
    },
    hillPower: true,
  },
}

/** 등척성 카프 홀드 2동작 — 무릎 편(비복근) / 무릎 굽힌(가자미근) */
const ISO_MOVES: ReadonlyArray<{
  id: string
  name: string
  adminName: string
  cue: string
  libraryId: string | null
}> = [
  {
    id: 'iso-gastrocnemius',
    name: '무릎 편 카프 홀드',
    adminName: '무릎 편 카프 홀드 (비복근)',
    cue: '벽·난간 잡고 발끝으로 끝까지 밀어 올려 그대로 버티기',
    // 기본 비공개(검수 전) 보강운동 'calf-raise-straight' 는 라이브러리 매핑을 두지 않는다
    libraryId: null,
  },
  {
    id: 'iso-soleus',
    name: '무릎 굽힌 카프 홀드',
    adminName: '무릎 굽힌 카프 홀드 (가자미근)',
    cue: '무릎 90° 굽히고 앉아서 발끝으로 밀어 버티기',
    libraryId: 'calf-raise-bent',
  },
]

/** 전방 회복 드릴 — normal(정상) / reduced(deload) / light(테이퍼 탄성 유지) */
type DrillDose = { normal: string; reduced: string; light: string }
const DRILL_MOVES: Record<
  string,
  { id: string; name: string; adminName: string; cue: string; libraryId: string | null; dose: DrillDose }
> = {
  'drill-a-skip': {
    id: 'drill-a-skip',
    name: 'A-skip',
    adminName: 'A-skip (사전 강성 · 전방 정렬)',
    cue: '발목을 미리 잠그고 무릎을 앞으로 — 발이 몸 뒤로 밀리지 않게',
    libraryId: null,
    dose: { normal: '20~30m × 4~6회', reduced: '20m × 2~3회', light: '20m × 2회' },
  },
  'drill-stiff-ankle-bound': {
    id: 'drill-stiff-ankle-bound',
    name: '스티프 앵클 바운드',
    adminName: '스티프 앵클 바운드 (짧은 접지)',
    cue: '발목 경직 유지 · 짧은 접지 · 수직 반동 최소',
    libraryId: null,
    dose: { normal: '20~30m × 4~6회', reduced: '20m × 2~3회', light: '20m × 2회' },
  },
  'drill-hill-power': {
    id: 'drill-hill-power',
    name: '언덕 전력 8~12초',
    adminName: '언덕 전력 8~12초 (12° 언덕 · 전방 추진)',
    cue: '12° 언덕 · 몸이 뒤로 흐르지 않게 앞으로 밀기',
    libraryId: null,
    dose: { normal: '8~12초 × 4~6회 · 세트 간 2~3분', reduced: '8~12초 × 3회', light: '8~12초 × 2회' },
  },
  'drill-stride-100m': {
    id: 'drill-stride-100m',
    name: '100m 스트라이드',
    adminName: '100m 스트라이드 (가속 · 폼 유지)',
    cue: '여유 있게 가속 · 폼 유지(전력 아님) · 2분 회복',
    libraryId: null,
    dose: { normal: '100m × 4~6회 · 2분 회복', reduced: '100m × 2~3회', light: '100m × 2회' },
  },
}

const BLOCK_TITLES: Record<AnkleExerciseBlockId, { admin: string; member: string }> = {
  isometric: { admin: '고부하 등척성 카프 홀드', member: '등척성 카프 홀드' },
  plyo: { admin: '저접지 탄성 플라이오', member: '저접지 탄성 플라이오' },
  drill: { admin: '전방 회복 드릴', member: '전방 회복 드릴' },
}

const QUALITY_KINDS = new Set(['hills', 'tempo', 'threshold', 'interval', 'speed', 'race'])

/* ------------------------------------------------------------------ */
/*  작은 도우미                                                        */
/* ------------------------------------------------------------------ */

function normalizeTier(tier: PlannerWeightTier | string | null | undefined): AnkleStiffnessTier {
  return resolveWeightTier(tier)
}

function weekdayOf(dateKey: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateKey ?? ''))
  if (!m) return ''
  const wd = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay()
  return ['일', '월', '화', '수', '목', '금', '토'][wd] ?? ''
}

function isQualityDay(day: AnkleScheduleDay): boolean {
  return day.isRace === true || QUALITY_KINDS.has(day.kind)
}

function isLongDay(day: AnkleScheduleDay): boolean {
  return day.kind === 'long'
}

/** 플래너 주차 phase → 탄력·역학 단계(5단계) */
export function resolveAnkleTrainingPhase(args: {
  phase?: PlannerPhaseId | string | null
  weekIndex: number
  totalWeeks: number
}): AnkleTrainingPhase {
  const total = Math.max(1, Math.round(Number(args.totalWeeks) || 1))
  const idx = Math.min(total, Math.max(1, Math.round(Number(args.weekIndex) || 1)))
  const phase = args.phase
  if (phase === 'taper' && idx >= total) return 'race'
  if (idx >= total) return 'race'
  if (phase === 'taper') return 'taper'
  if (phase === 'base') return 'base'
  if (phase === 'hills' || phase === 'endurance') return 'build'
  if (phase === 'vo2' || phase === 'specific') return 'peak'
  if (phase === 'build' || phase === 'peak' || phase === 'race') return phase
  return 'base'
}

/** 주차 → 도입 단계 (1~2주 intro / 3~8주 develop / 9주+ peak) */
export function resolveAnkleProgressionStage(weekIndex: number): AnkleProgressionStage {
  const w = Math.max(1, Math.round(Number(weekIndex) || 1))
  if (w <= ANKLE_INTRO_WEEKS) return 'intro'
  if (w < ANKLE_PEAK_FROM_WEEK) return 'develop'
  return 'peak'
}

/** 아침 뻣뻣함·통증 단계 → deload 권고 판정 */
export function ankleSafetyRecommendation(level: AnkleSafetyLevel | null | undefined): {
  level: AnkleSafetyLevel
  label: string
  criteria: string
  action: string
  nextWeek: 'continue' | 'deload' | 'hold'
  deloadRecommended: boolean
} {
  const hit = ANKLE_SAFETY_RAIL.find((r) => r.level === level) ?? ANKLE_SAFETY_RAIL[0]
  return { ...hit, deloadRecommended: hit.nextWeek !== 'continue' }
}

/**
 * 세션 요일 고르기 — 주 2회 · 최소 48시간 간격(날짜 차 ≥ 2일).
 *  · 품질(포인트)일·LSD(거리주)일·레이스일 제외
 *  · 품질일·LSD일 "전날" 제외(주행 세션 전날 고중량·플라이오 금지)
 *  · 가능한 두 날 중 두 번째 세션이 가장 이른 조합 → 같으면 간격이 넓은 조합
 */
export function pickAnkleSessionDays(days: AnkleScheduleDay[]): number[] {
  const list = Array.isArray(days) ? days : []
  const eligible: number[] = []
  for (let i = 0; i < list.length; i += 1) {
    const d = list[i]
    if (!d) continue
    if (isQualityDay(d) || isLongDay(d)) continue
    const next = list[i + 1]
    if (next && (isQualityDay(next) || isLongDay(next))) continue
    eligible.push(i)
  }
  if (eligible.length === 0) return []
  let best: [number, number] | null = null
  for (const a of eligible) {
    for (const b of eligible) {
      if (b - a < 2) continue
      if (
        !best ||
        b < best[1] ||
        (b === best[1] && b - a > best[1] - best[0])
      ) {
        best = [a, b]
      }
    }
  }
  if (best) return [best[0], best[1]]
  // 48시간 간격을 지킬 두 날이 없으면 가장 이른 가능일 하루만
  return [eligible[0]]
}

/* ------------------------------------------------------------------ */
/*  블록 조립                                                          */
/* ------------------------------------------------------------------ */

function isoBlock(args: {
  tier: AnkleStiffnessTier
  sets: number
}): AnkleRoutineBlock {
  const proto = ANKLE_TIER_PROTOCOLS[args.tier]
  const exercises: AnkleExercise[] = ISO_MOVES.map((m) => ({
    id: m.id,
    name: m.name,
    adminName: m.adminName,
    dose: `${proto.iso.secondsLabel} × ${args.sets}세트${proto.iso.singleLegOption ? ' (한발 옵션)' : ''}`,
    cue: m.cue,
    libraryId: m.libraryId,
  }))
  return {
    id: 'isometric',
    title: BLOCK_TITLES.isometric.admin,
    memberTitle: BLOCK_TITLES.isometric.member,
    exercises,
  }
}

function plyoBlock(args: { tier: AnkleStiffnessTier; sets: number }): AnkleRoutineBlock {
  const proto = ANKLE_TIER_PROTOCOLS[args.tier]
  const p = proto.plyo
  return {
    id: 'plyo',
    title: BLOCK_TITLES.plyo.admin,
    memberTitle: BLOCK_TITLES.plyo.member,
    exercises: [
      {
        id: p.id,
        name: p.name,
        adminName: p.adminName,
        dose: `${args.sets}세트 × ${p.repsLabel}`,
        cue: p.cue,
        libraryId: p.libraryId,
      },
    ],
  }
}

function drillExercise(id: keyof typeof DRILL_MOVES, volume: 'normal' | 'reduced' | 'light'): AnkleExercise {
  const m = DRILL_MOVES[id]
  return {
    id: m.id,
    name: m.name,
    adminName: m.adminName,
    dose: m.dose[volume],
    cue: m.cue,
    libraryId: m.libraryId,
  }
}

/* ------------------------------------------------------------------ */
/*  주간 플랜 만들기                                                   */
/* ------------------------------------------------------------------ */

const PHASE_LABEL: Record<AnkleTrainingPhase, string> = {
  base: '기초기',
  build: '빌드기',
  peak: '피크기',
  taper: '테이퍼',
  race: '레이스 주',
}

const STAGE_LABEL: Record<AnkleProgressionStage, string> = {
  intro: '도입 1~2주 — 등척성 + 드릴만',
  develop: '적응 3~8주 — 플라이오 정량',
  peak: '강화 9주+ — 플라이오 +1세트',
}

const MODE_LABEL: Record<AnkleRoutineMode, string> = {
  full: '정상 진행',
  deload: 'deload — 세트 1/2',
  taper_maintain: '테이퍼 — 홀드·플라이오 해제 · 드릴로 탄성 유지',
  race_release: '레이스 주 — 자동 해제',
  held: '근육·부상 상태 — 미적용',
}

export function buildAnkleWeekPlan(input: AnkleWeekPlanInput): AnkleWeekPlan {
  const tier = normalizeTier(input.tier)
  const proto = ANKLE_TIER_PROTOCOLS[tier]
  const totalWeeks = Math.max(1, Math.round(Number(input.totalWeeks) || 1))
  const weekIndex = Math.min(totalWeeks, Math.max(1, Math.round(Number(input.weekIndex) || 1)))
  const phase = resolveAnkleTrainingPhase({ phase: input.phase, weekIndex, totalWeeks })
  const stage = resolveAnkleProgressionStage(weekIndex)
  const isDeload = weekIndex % ANKLE_DELOAD_EVERY_WEEKS === 0 && phase !== 'taper' && phase !== 'race'

  const days = Array.isArray(input.days) ? input.days : []
  const indexes = pickAnkleSessionDays(days)

  let mode: AnkleRoutineMode = 'full'
  let heldReason: AnkleWeekPlan['heldReason'] = null
  let released = false
  let note = ''

  const muscle = input.muscleCondition
  if (muscle === 'recovering' || muscle === 'sore') {
    mode = 'held'
    heldReason = 'muscle_condition'
    released = true
    note = '근육통·부상 복귀 상태 — 탄력 모드 미적용(회복 루틴만)'
  } else if (phase === 'race') {
    mode = 'race_release'
    heldReason = 'race_release'
    released = true
    note = '레이스 주 — 탄력 루틴 자동 해제'
  } else if (phase === 'taper') {
    mode = 'taper_maintain'
    note = '테이퍼 — 홀드·플라이오 해제 · 드릴로 탄성만 유지(볼륨 ↓)'
  } else if (isDeload) {
    mode = 'deload'
    note = '4주차 deload — 세트 1/2'
  }

  const sessions: AnkleRoutineSession[] = []
  if (!released) {
    const soreMap = input.sorePartsByDate ?? null
    indexes.forEach((dayIdx, n) => {
      const day = days[dayIdx]
      if (!day) return
      const sore = soreMap ? soreMap[day.date] : null
      if (Array.isArray(sore) && (sore.includes('calf') || sore.includes('sore_all'))) return
      const code: 'A' | 'B' = n === 0 ? 'A' : 'B'
      const weekend = weekdayOf(day.date)
      const blocks: AnkleRoutineBlock[] = []

      if (mode === 'taper_maintain') {
        // 테이퍼 — 홀드·플라이오 해제, 전방 회복 드릴로 탄성만 유지
        blocks.push({
          id: 'drill',
          title: BLOCK_TITLES.drill.admin,
          memberTitle: BLOCK_TITLES.drill.member,
          exercises:
            code === 'A'
              ? [drillExercise('drill-a-skip', 'light'), drillExercise('drill-stiff-ankle-bound', 'light')]
              : [drillExercise('drill-stride-100m', 'light')],
        })
      } else {
        // ① 고부하 등척성 카프 홀드 (매 세션)
        const isoBase = proto.iso.sets
        const isoSets = mode === 'deload' ? Math.max(1, Math.ceil(isoBase / 2)) : isoBase
        blocks.push(isoBlock({ tier, sets: isoSets }))

        // ② 저접지 탄성 플라이오 (도입 1~2주는 생략, 9주+ 1세트 추가)
        if (stage !== 'intro') {
          let plyoSets = proto.plyo.sets
          if (stage === 'peak') plyoSets += 1
          if (mode === 'deload') plyoSets = 1
          blocks.push(plyoBlock({ tier, sets: plyoSets }))
        }

        // ③ 전방 회복 드릴 — 세션 A: A-skip + 스티프 앵클 바운드 / 세션 B: 고속(언덕 전력 또는 100m 스트라이드)
        const volume: 'normal' | 'reduced' = mode === 'deload' ? 'reduced' : 'normal'
        if (code === 'A') {
          blocks.push({
            id: 'drill',
            title: BLOCK_TITLES.drill.admin,
            memberTitle: BLOCK_TITLES.drill.member,
            exercises: [drillExercise('drill-a-skip', volume), drillExercise('drill-stiff-ankle-bound', volume)],
          })
        } else {
          const useHill = proto.hillPower && weekIndex % 2 === 1
          blocks.push({
            id: 'drill',
            title: BLOCK_TITLES.drill.admin,
            memberTitle: BLOCK_TITLES.drill.member,
            exercises: [drillExercise(useHill ? 'drill-hill-power' : 'drill-stride-100m', volume)],
          })
        }
      }

      const focus =
        mode === 'taper_maintain'
          ? '테이퍼 — 탄성 유지 (드릴만)'
          : code === 'A'
            ? '등척성 카프 홀드 + 짧은 접지 + 전방 정렬'
            : stage === 'intro'
              ? '등척성 카프 홀드 + 가속·전방 추진'
              : '등척성 카프 홀드 + 짧은 접지 + 고속 드릴'

      sessions.push({
        date: day.date,
        weekday: weekend,
        code,
        badge: `세션 ${code}`,
        focus,
        blocks,
      })
    })
  }

  const weekdayLabel = sessions.map((s) => s.weekday).filter(Boolean).join(' · ')
  let intervalLabel = ''
  if (indexes.length === 2) {
    const gapHours = (indexes[1] - indexes[0]) * 24
    intervalLabel = `${gapHours}시간 간격`
  }

  if (!released && sessions.length === 0) {
    note = note || '이번 주는 가능한 훈련일이 없어 탄력 세션을 배치하지 않았어요'
  }

  return {
    weekIndex,
    tier,
    tierProtocolLabel: proto.protocolLabel,
    phase,
    phaseLabel: PHASE_LABEL[phase],
    stage,
    stageLabel: STAGE_LABEL[stage],
    mode,
    modeLabel: MODE_LABEL[mode],
    released,
    heldReason,
    isDeload,
    sessions,
    weekdayLabel,
    intervalLabel,
    note,
  }
}

/** 날짜 하나의 세션(회원 화면 오늘 카드·날짜 상세 카드) — 없으면 null */
export function ankleRoutineSessionForDate(weekPlan: AnkleWeekPlan, dateKey: string): AnkleRoutineSession | null {
  return weekPlan.sessions.find((s) => s.date === dateKey) ?? null
}

/** 편의 — 주간 플랜 계산 + 특정 날짜 세션 조회 */
export function ankleRoutineForDate(
  input: AnkleWeekPlanInput & { date: string },
): { week: AnkleWeekPlan; session: AnkleRoutineSession | null } {
  const week = buildAnkleWeekPlan(input)
  return { week, session: ankleRoutineSessionForDate(week, input.date) }
}

/* ------------------------------------------------------------------ */
/*  총관리자 /pace/planner 미리보기 카드 요약                           */
/* ------------------------------------------------------------------ */

export type AnklePlannerSummary = {
  tier: AnkleStiffnessTier
  tierLabel: string
  protocolLabel: string
  stageLabel: string
  /** 예: "월 · 금 (72시간 간격 · 최소 48시간)" */
  scheduleLabel: string
  /** 3축 — 등척성 카프 홀드 / 저접지 탄성 플라이오 / 전방 회복 드릴 */
  axes: Array<{ id: AnkleExerciseBlockId; title: string; detail: string }>
  phaseRail: string
  progressionNote: string
  safety: Array<{ level: AnkleSafetyLevel; label: string; criteria: string; action: string }>
  safetyNote: string
  evidence: string
}

/**
 * 플래너 「엘리트 탄력·발목 강성 모드」 미리보기 카드용 요약.
 *  · 요일 배치는 plan 첫 주의 day 구성(월~일)에서 계산한다.
 *  · 3축 처방은 대표 주차(가능하면 3주차 — 도입 이후 정상 처방) 기준으로 보여 준다.
 */
export function buildAnkleStiffnessSummary(args: {
  weeks: Array<{ index: number; phase?: PlannerPhaseId | string | null; days: AnkleScheduleDay[] }>
  totalWeeks?: number
  tier?: PlannerWeightTier | string | null
  muscleCondition?: PlannerMuscleCondition | string | null
}): AnklePlannerSummary {
  const tier = normalizeTier(args.tier)
  const tierLabel = PLANNER_WEIGHT_TIERS[tier].label
  const proto = ANKLE_TIER_PROTOCOLS[tier]
  const weeks = Array.isArray(args.weeks) ? args.weeks : []
  const totalWeeks = Math.max(1, Math.round(Number(args.totalWeeks) || weeks.length || 1))
  const firstWeek = weeks[0] ?? { index: 1, phase: 'base', days: [] as AnkleScheduleDay[] }
  const sampleWeek =
    weeks.find((w) => w.index === 3) ??
    weeks.find((w) => w.index >= ANKLE_PEAK_FROM_WEEK) ??
    weeks.find((w) => w.index === 1) ??
    firstWeek

  const sample = buildAnkleWeekPlan({
    weekIndex: sampleWeek.index,
    totalWeeks,
    phase: sampleWeek.phase ?? firstWeek.phase,
    days: sampleWeek.days ?? firstWeek.days,
    tier,
    muscleCondition: 'good',
  })

  // 요일 배치 — 첫 주(가능하면 주 시작 주차) 기준
  const scheduleBase = buildAnkleWeekPlan({
    weekIndex: firstWeek.index,
    totalWeeks,
    phase: firstWeek.phase,
    days: firstWeek.days,
    tier,
    muscleCondition: 'good',
  })
  const scheduleLabel =
    scheduleBase.sessions.length > 0
      ? `${scheduleBase.weekdayLabel}${scheduleBase.intervalLabel ? ` (${scheduleBase.intervalLabel} · 최소 ${ANKLE_MIN_GAP_HOURS}시간)` : ` (최소 ${ANKLE_MIN_GAP_HOURS}시간 간격)`}`
      : `주 2회 · 최소 ${ANKLE_MIN_GAP_HOURS}시간 간격(가능한 훈련일 기준)`

  // 3축 처방 — 대표 주차 세션의 블록을 모아 보여 준다
  const firstBlock = (id: AnkleExerciseBlockId): AnkleRoutineBlock | null => {
    for (const s of sample.sessions) {
      const b = s.blocks.find((x) => x.id === id)
      if (b) return b
    }
    return null
  }
  const blockDetail = (block: AnkleRoutineBlock | null, fallback: string): string => {
    if (!block) return fallback
    return block.exercises
      .map((ex) => `${ex.adminName} ${ex.dose}`)
      .join(' · ')
  }

  const isoSample = firstBlock('isometric')
  const plyoSample = firstBlock('plyo')
  const drillA = sample.sessions[0]?.blocks.find((b) => b.id === 'drill') ?? null
  const drillB = sample.sessions[1]?.blocks.find((b) => b.id === 'drill') ?? null
  const drillDetail = [drillA, drillB]
    .filter((b): b is AnkleRoutineBlock => Boolean(b))
    .map((b) => b.exercises.map((ex) => `${ex.adminName} ${ex.dose}`).join(' · '))
    .join('  /  ')

  const axes: AnklePlannerSummary['axes'] = [
    {
      id: 'isometric',
      title: BLOCK_TITLES.isometric.admin,
      detail: blockDetail(
        isoSample,
        `무릎 편 카프 홀드(비복근) + 무릎 굽힌 카프 홀드(가자미근) ${proto.iso.secondsLabel} × ${proto.iso.sets}세트${proto.iso.singleLegOption ? ' (한발 옵션)' : ''} · 세트 간 60~90초`,
      ),
    },
    {
      id: 'plyo',
      title: BLOCK_TITLES.plyo.admin,
      detail:
        (plyoSample
          ? blockDetail(plyoSample, '')
          : `${proto.plyo.adminName} ${proto.plyo.sets}세트 × ${proto.plyo.repsLabel}`) +
        ' · 최소 접지시간 큐잉 · 세트 간 60~90초',
    },
    {
      id: 'drill',
      title: BLOCK_TITLES.drill.admin,
      detail: drillDetail || 'A-skip · 스티프 앵클 바운드 · 언덕 전력 8~12초 · 100m 스트라이드',
    },
  ]

  const phaseRail =
    '4주차 deload(세트 1/2) · 테이퍼: 홀드·플라이오 자동 해제 → 드릴·스트라이드만(탄성 유지) · 레이스 주: 전체 해제'
  const progressionNote = `도입 1~2주: 등척성 + 드릴만 → 3~8주: 플라이오 ${proto.plyo.name} 정량 → ${ANKLE_PEAK_FROM_WEEK}주+: 플라이오 +1세트`
  const safety = ANKLE_SAFETY_RAIL.map((r) => ({
    level: r.level,
    label: r.label,
    criteria: r.criteria,
    action: r.action,
  }))

  return {
    tier,
    tierLabel,
    protocolLabel: proto.protocolLabel,
    stageLabel: STAGE_LABEL[sample.stage],
    scheduleLabel,
    axes,
    phaseRail,
    progressionNote,
    safety,
    safetyNote: '아침 첫발 뻣뻣함·통증 기준 — 노랑이면 그날 홉·점프 중단 + 다음 주 볼륨 ↓, 빨강이면 탄력 모드 전체 휴식',
    evidence: ANKLE_EVIDENCE_LINE,
  }
}
