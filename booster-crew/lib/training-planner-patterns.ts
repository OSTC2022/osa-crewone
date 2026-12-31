/**
 * 크루원(원스텝) 트레이닝 엑셀 62개(2023~2025)에서 추출한 주기화 · 요일 배치 · 코칭 규칙 패턴.
 *
 * 출처: attachments/2026-12-27/*.xlsx — 원스텝 썸머 19개 · 넥스트스탭 12개 · 넥스트 선수반 1기 31개.
 * 분석 요약은 tmp/training-patterns/analysis-summary.md 참고.
 * 이 파일은 수치·문구 데이터만 담는다(순수 데이터, 부수효과 없음).
 */

export type PlannerGoalDistance = '5k' | '10k' | 'half' | 'full'

/** 선택 기간 — 26주 / 22주 / 17주 / 13주 / 9주 / 4주 */
export type PlannerDurationKey = '6m' | '5m' | '4m' | '3m' | '2m' | '1m'

export type PlannerPhaseId = 'base' | 'hills' | 'endurance' | 'vo2' | 'specific' | 'taper'

export type PlannerWeekday = '월' | '화' | '수' | '목' | '금' | '토' | '일'

export type PlannerStrengthLevel = 1 | 2 | 3 | 4 | 5

export type PlannerMuscleCondition = 'good' | 'fatigued' | 'sore' | 'recovering'

export type PlannerGender = 'male' | 'female'

export const PLANNER_WEEKDAYS: readonly PlannerWeekday[] = ['월', '화', '수', '목', '금', '토', '일']

export const PLANNER_GOAL_DISTANCES: Record<
  PlannerGoalDistance,
  { label: string; shortLabel: string; km: number; presets: Array<{ label: string; seconds: number }> }
> = {
  full: {
    label: '풀 마라톤',
    shortLabel: '풀',
    km: 42.195,
    presets: [
      { label: 'Sub 2:50', seconds: 2 * 3600 + 50 * 60 },
      { label: 'Sub 3:00', seconds: 3 * 3600 },
      { label: 'Sub 3:15', seconds: 3 * 3600 + 15 * 60 },
      { label: 'Sub 3:30', seconds: 3 * 3600 + 30 * 60 },
      { label: 'Sub 3:45', seconds: 3 * 3600 + 45 * 60 },
      { label: 'Sub 4:00', seconds: 4 * 3600 },
      { label: 'Sub 4:30', seconds: 4 * 3600 + 30 * 60 },
    ],
  },
  half: {
    label: '하프 마라톤',
    shortLabel: '하프',
    km: 21.0975,
    presets: [
      { label: 'Sub 1:20', seconds: 1 * 3600 + 20 * 60 },
      { label: 'Sub 1:30', seconds: 1 * 3600 + 30 * 60 },
      { label: 'Sub 1:40', seconds: 1 * 3600 + 40 * 60 },
      { label: 'Sub 1:50', seconds: 1 * 3600 + 50 * 60 },
      { label: 'Sub 2:00', seconds: 2 * 3600 },
      { label: 'Sub 2:15', seconds: 2 * 3600 + 15 * 60 },
    ],
  },
  '10k': {
    label: '10km',
    shortLabel: '10K',
    km: 10,
    presets: [
      { label: 'Sub 38:00', seconds: 38 * 60 },
      { label: 'Sub 42:00', seconds: 42 * 60 },
      { label: 'Sub 45:00', seconds: 45 * 60 },
      { label: 'Sub 50:00', seconds: 50 * 60 },
      { label: 'Sub 55:00', seconds: 55 * 60 },
      { label: 'Sub 60:00', seconds: 60 * 60 },
    ],
  },
  '5k': {
    label: '5km',
    shortLabel: '5K',
    km: 5,
    presets: [
      { label: 'Sub 18:00', seconds: 18 * 60 },
      { label: 'Sub 20:00', seconds: 20 * 60 },
      { label: 'Sub 22:00', seconds: 22 * 60 },
      { label: 'Sub 25:00', seconds: 25 * 60 },
      { label: 'Sub 28:00', seconds: 28 * 60 },
      { label: 'Sub 30:00', seconds: 30 * 60 },
    ],
  },
}

export const PLANNER_DURATIONS: Record<
  PlannerDurationKey,
  { label: string; months: number; weeks: number; note: string }
> = {
  '6m': { label: '6개월', months: 6, weeks: 26, note: '기초부터 특화·테이퍼링까지 전 과정' },
  '5m': { label: '5개월', months: 5, weeks: 22, note: '기초 적응을 줄이고 핵심 빌드에 집중' },
  '4m': { label: '4개월', months: 4, weeks: 17, note: '표준 16~17주 마라톤 사이클' },
  '3m': { label: '3개월', months: 3, weeks: 13, note: '이미 주간 러닝 베이스가 있는 러너용' },
  '2m': { label: '2개월', weeks: 9, months: 2, note: '핵심 빌드·특화·테이퍼링 압축' },
  '1m': { label: '1개월', months: 1, weeks: 4, note: '점검·특화·테이퍼링 중심(베이스 전제)' },
}

/** 기간 별 단계 배분(합 = 해당 주수). 엑셀 3개 시리즈의 흐름을 기간에 맞게 압축·확장한 비율. */
export const DURATION_PHASE_SPLIT: Record<PlannerDurationKey, Array<{ phase: PlannerPhaseId; weeks: number }>> = {
  '6m': [
    { phase: 'base', weeks: 6 },
    { phase: 'hills', weeks: 4 },
    { phase: 'endurance', weeks: 5 },
    { phase: 'vo2', weeks: 5 },
    { phase: 'specific', weeks: 4 },
    { phase: 'taper', weeks: 2 },
  ],
  '5m': [
    { phase: 'base', weeks: 4 },
    { phase: 'hills', weeks: 4 },
    { phase: 'endurance', weeks: 4 },
    { phase: 'vo2', weeks: 4 },
    { phase: 'specific', weeks: 4 },
    { phase: 'taper', weeks: 2 },
  ],
  '4m': [
    { phase: 'base', weeks: 3 },
    { phase: 'hills', weeks: 3 },
    { phase: 'endurance', weeks: 3 },
    { phase: 'vo2', weeks: 3 },
    { phase: 'specific', weeks: 3 },
    { phase: 'taper', weeks: 2 },
  ],
  '3m': [
    { phase: 'base', weeks: 2 },
    { phase: 'hills', weeks: 2 },
    { phase: 'endurance', weeks: 2 },
    { phase: 'vo2', weeks: 3 },
    { phase: 'specific', weeks: 2 },
    { phase: 'taper', weeks: 2 },
  ],
  '2m': [
    { phase: 'base', weeks: 1 },
    { phase: 'endurance', weeks: 2 },
    { phase: 'vo2', weeks: 2 },
    { phase: 'specific', weeks: 2 },
    { phase: 'taper', weeks: 2 },
  ],
  '1m': [
    { phase: 'endurance', weeks: 1 },
    { phase: 'vo2', weeks: 1 },
    { phase: 'specific', weeks: 1 },
    { phase: 'taper', weeks: 1 },
  ],
}

export type PlannerPhaseDef = {
  id: PlannerPhaseId
  name: string
  shortName: string
  focus: string
  /** 단계 시작 → 끝까지 목표 VDOT 갭에서 소화하는 비율 (기본 2개 포인트 요일 기준) */
  gapFraction: [number, number]
  /** 주간 볼륨 프로파일(피크 = 1 기준) 시작 → 끝 */
  volumeProfile: [number, number]
  /** 단계 대표 포인트 훈련(엑셀에서 가져온 표기) */
  sourceSessions: string[]
  /** 단계 코칭 한 줄 */
  coachNote: string
}

export const PLANNER_PHASES: Record<PlannerPhaseId, PlannerPhaseDef> = {
  base: {
    id: 'base',
    name: '기초 적응',
    shortName: '기초',
    focus: '조깅 습관·유산소 베이스·근질개선. 강도보다 꾸준함, 스트라이드로 폼 정리',
    gapFraction: [0, 0.12],
    volumeProfile: [0.68, 0.84],
    sourceSessions: ['조깅 70~80분 (6:30~7:30/km) + 스트라이드 100m × 3', '빌드업 조깅 20바퀴 (10바퀴마다 페이스 상승)', 'LSD 70~80분 → LSD 20km'],
    coachNote: '욕심내지 말고 대화 가능한 호흡(E 페이스)으로. 주 2회 스트라이드로 다리 회전을 깨운다.',
  },
  hills: {
    id: 'hills',
    name: '근질 · 언덕',
    shortName: '근질',
    focus: '언덕·빌드업으로 근력·탄성·러닝 이코노미 강화. 웨이트는 3세트 이하로 병행',
    gapFraction: [0.12, 0.28],
    volumeProfile: [0.84, 0.94],
    sourceSessions: ['200m 업힐 × 10~15 (회복 90초, 시작 페이스 75~85%)', '400m 업힐 × 8', '빌드업 조깅 25바퀴 (8레인) + 질주 × 3'],
    coachNote: '업힐은 페이스보다 노력도(85~90%) 기준. 내리막은 가볍게, 무릎·종아리 통증 있으면 즉시 강도 하향.',
  },
  endurance: {
    id: 'endurance',
    name: '유산소 지구력',
    shortName: '지구력',
    focus: 'LSD 시간·거리 확장 + 템포·역치 훈련으로 젖산 역치를 끌어올림',
    gapFraction: [0.28, 0.5],
    volumeProfile: [0.92, 1.0],
    sourceSessions: ['LSD 2시간 (후반 2~3km 빌드업)', '템포주 20,000m (Sub 330 5:20/km)', '1000R200 × 10 (r 70~95")'],
    coachNote: 'LSD 페이스는 본인이 편하게 느끼는 페이스. 후반에 느려져도 견디되, 5km마다 물·에너지젤 보급.',
  },
  vo2: {
    id: 'vo2',
    name: '템포 · VO₂max',
    shortName: 'VO₂',
    focus: '인터벌(I 페이스)·스피드(R 페이스)·템포를 교차해 최대산소섭취량과 기록을 끌어올림',
    gapFraction: [0.5, 0.78],
    volumeProfile: [0.98, 1.08],
    sourceSessions: ['1000R200 × 10 (Sub 330 2:00~2:02)', '400R200 × 20 (p110초, r90)', '200R200 × 30~50 (r90)', '400m × 20 (r 60~90초)'],
    coachNote: '인터벌은 앞 페이스를 끝까지 유지하며 「힘듦의 크기를 유지」. 스파이크는 인터벌 데이에.',
  },
  specific: {
    id: 'specific',
    name: '레이스 특화 · 거리주',
    shortName: '특화',
    focus: '목표 페이스 감각(M·T) + 최장 거리주. 대회 리듬과 페이스·영양 플랜을 몸에 익힘',
    gapFraction: [0.78, 1.0],
    volumeProfile: [1.06, 0.96],
    sourceSessions: ['거리주 30km (10km 4:40 → 4:30 → 4:20)', '2000R400 × 4~5 (회복 400m 6분)', '1000R400 × 6 (회복 400m 3분)'],
    coachNote: '거리주는 시합처럼 임하기. 카본화·에너지젤·복장까지 대회와 동일하게 리허설.',
  },
  taper: {
    id: 'taper',
    name: '테이퍼링',
    shortName: '테이퍼',
    focus: '볼륨을 줄이고 짧은 자극만 남겨 피로를 털어내며 레이스 컨디션을 만듦',
    gapFraction: [1.0, 1.0],
    volumeProfile: [0.66, 0.42],
    sourceSessions: ['1000R400 × 6 (회복 3분) → 400m × 3~4 자극', '200m × 3 (90~95%)', '레이스 데이: 목표 기록 도전'],
    coachNote: '줄인 거리가 아쉬워도 절대 늘리지 않는다. 마사지·스트레칭은 가볍게, 식단은 시합 패턴과 똑같이.',
  },
}

export const PHASE_ORDER: readonly PlannerPhaseId[] = ['base', 'hills', 'endurance', 'vo2', 'specific', 'taper']

/** 엑셀 62개에서 반복된 코칭 규칙 — 모든 스케줄 코멘트·원칙 목록에 사용 */
export const ONESTEP_COACHING_RULES: Array<{ id: string; title: string; detail: string; source: string }> = [
  {
    id: 'foam-roller',
    title: '1일 1폼롤러 + 스트레칭 30분',
    detail: '스테이징 강도 5~8, 20~30초 × 3세트. 아픈 느낌 나는 강한 스트레칭·오래 잡는 스트레칭 금지.',
    source: '썸머 1주차 · 넥스트스탭 2주차',
  },
  {
    id: 'adjust-intensity',
    title: '근육통·피로도에 따라 강도 조절',
    detail: '중간에 페이스가 힘들면 한 템포 낮춰 그대로 유지. 피로 80~90% 이상이면 휴식·수영·바이크로 대체.',
    source: '넥스트스탭 2주차 수 · 선수반 8주차',
  },
  {
    id: 'energy-gel',
    title: '다이어트 시 에너지젤·카드 지참',
    detail: '출발 전·후 체중 체크, 훈련 중 힘이 빠지거나 구역질 나면 편의점에서 보충. 폭식 주의.',
    source: '썸머 3주차 · 선수반 25주차',
  },
  {
    id: 'pre-massage',
    title: '포인트 훈련 전날 마사지·스트레칭 미리',
    detail: '당일에는 몸을 풀 만큼만 가볍게. 근육통이 심하면 스트레칭도 보수적으로.',
    source: '썸머 3주차',
  },
  {
    id: 'strength',
    title: '웨이트는 3세트 이하 · 6~8회 이하',
    detail: '체중 80~100% 강도, 세트 휴식 2분. 스쿼트·데드·레그컬 + V싯업·사이드 플랭크 코어.',
    source: '선수반 7주차 · 10주차',
  },
  {
    id: 'weather-alt',
    title: '날씨 대체안',
    detail: '비 오면 언덕 인터벌 → 터널·실내 트레드밀, 추운 날은 센터 실내 훈련으로 전환. 단 너무 더운 날은 강도 하향.',
    source: '썸머 7주차 · 넥스트스탭 5주차',
  },
  {
    id: 'gear',
    title: '스파이크·카본화 착용일',
    detail: '스파이크는 인터벌(포인트 품질) 데이, 카본화는 거리주·레이스 데이에.',
    source: '선수반 8·10주차',
  },
  {
    id: 'weekend-once',
    title: '주말 조깅은 토·일 중 1회만',
    detail: '토·일 연속으로 무리하지 않는다. 무리했으면 월요일은 휴식·회복 조깅.',
    source: '썸머 12~14주차',
  },
  {
    id: 'build-up',
    title: '점진 빌드업 · 하체 리듬 유지',
    detail: '10바퀴(4km)마다 페이스 상승, 거리주 후반 2~4km 빌드업. 질주 출발은 제자리 스타트 대신 가속.',
    source: '썸머 11주차 · 넥스트스탭 2주차',
  },
  {
    id: 'tier-pace',
    title: '본인 수준(티어) 페이스로 처방',
    detail: '엑셀의 Sub 3:00 / 3:30 / 4:00, S~E 티어처럼 입력한 목표·현재 기록의 VDOT 페이스로 환산해 제시.',
    source: '썸머 10~14주차 · 넥스트스탭 전 주차',
  },
]

/** 시리즈 메타 — 생성기 「근거」 패널과 분석 요약에 표시 */
export const PLANNER_SOURCE_SERIES: Array<{
  id: string
  name: string
  files: number
  uniqueContents: number
  weeks: string
  period: string
  tiers: string
  weeklyLayout: string
}> = [
  {
    id: 'summer',
    name: '원스텝 썸머 (2025)',
    files: 19,
    uniqueContents: 19,
    weeks: '1~14주차 (6주차 없음)',
    period: '2025-07-14 ~ 2025-10-13',
    tiers: 'Sub 300 / Sub 330 / Sub 400',
    weeklyLayout: '월 LSD·조깅 → 화·수 회복 → 목 포인트(업힐·인터벌·템포) → 금 회복 → 토 휴식/LSD → 일 센터 훈련·근력',
  },
  {
    id: 'nextstep',
    name: '넥스트스탭 (2023)',
    files: 12,
    uniqueContents: 12,
    weeks: '2~12주차 (1주차 없음)',
    period: '2023-01-02 ~ 2023-03-19 (동아마라톤)',
    tiers: 'S · A · B · C · D · E 6티어',
    weeklyLayout: '월 조깅+질주 → 화 인터벌 → 수 회복 → 목 지속주 → 금 조깅+질주 → 토 휴식/시간주 → 일 LSD·빌드업',
  },
  {
    id: 'elite',
    name: '넥스트 선수반 1기 (2023)',
    files: 31,
    uniqueContents: 27,
    weeks: '3~25주차 (6주차 없음)',
    period: '2023-05-15 ~ 2023-10-16',
    tiers: 'NSP elite (선수 그룹)',
    weeklyLayout: '월 빌드업 조깅 → 화 스파이크 인터벌 → 수 회복+웨이트 → 목 회복 → 금 스피드 세트 → 토 LSD 2~3시간 → 일 휴식',
  },
]

export const PLANNER_SOURCE_TOTALS = {
  files: 62,
  uniqueContents: 58,
  exactDuplicatePairs: 4,
  variantWeeks: 12,
  seriesCount: 3,
} as const

/** 체중 마일스톤·권장 감량 문구에 쓰는 러너 적정 BMI 밴드(일반 건강 = general, 하위호환) */
export const RUNNER_BMI_BAND: Record<PlannerGender, { low: number; high: number }> = {
  male: { low: 20.0, high: 23.0 },
  female: { low: 19.0, high: 22.0 },
}

export const HEALTHY_BMI_FLOOR = 18.5

/** 엘리트·선수권 수준의 레이싱 하한(세계 실측 마라토너 범위) */
export const ELITE_BMI_FLOOR = 17.5

/** 수준별 러너 적정 체중 기준 — 일반 건강 / 기록형·서브3 / 엘리트·선수권 */
export type PlannerWeightTier = 'general' | 'competitive' | 'elite'

export type WeightTierBand = {
  low: number
  high: number
  /** 참고 체지방률(%) 범위 — BMI는 근육량을 구분하지 못하므로 함께 참고 */
  bodyFatLow: number
  bodyFatHigh: number
  /** 이 수준에서 감량을 유도하지 않는 안전 BMI 하한 */
  floor: number
}

export const PLANNER_WEIGHT_TIER_IDS: readonly PlannerWeightTier[] = ['general', 'competitive', 'elite']

export const PLANNER_WEIGHT_TIERS: Record<
  PlannerWeightTier,
  {
    id: PlannerWeightTier
    label: string
    hint: string
    bands: Record<PlannerGender, WeightTierBand>
  }
> = {
  general: {
    id: 'general',
    label: '일반 건강',
    hint: '일반 건강 러너 — 건강 체중 관리 기준',
    bands: {
      male: { low: 20.0, high: 23.0, bodyFatLow: 12, bodyFatHigh: 18, floor: HEALTHY_BMI_FLOOR },
      female: { low: 19.0, high: 22.0, bodyFatLow: 20, bodyFatHigh: 26, floor: HEALTHY_BMI_FLOOR },
    },
  },
  competitive: {
    id: 'competitive',
    label: '기록형 · 서브3',
    hint: '기록형 러너 — 서브3 목표 기준',
    bands: {
      male: { low: 19.0, high: 21.0, bodyFatLow: 8, bodyFatHigh: 12, floor: HEALTHY_BMI_FLOOR },
      female: { low: 18.5, high: 20.5, bodyFatLow: 16, bodyFatHigh: 20, floor: HEALTHY_BMI_FLOOR },
    },
  },
  elite: {
    id: 'elite',
    label: '엘리트 · 선수권',
    hint: '엘리트·선수권 — 세계 실측 마라토너 레이싱 범위(공격적 기준)',
    bands: {
      male: { low: 17.5, high: 19.2, bodyFatLow: 5, bodyFatHigh: 8, floor: ELITE_BMI_FLOOR },
      female: { low: 17.5, high: 19.0, bodyFatLow: 10, bodyFatHigh: 14, floor: ELITE_BMI_FLOOR },
    },
  },
}

/** 저장된 플랜·프리셋처럼 수준 값이 없는 경우 일반 건강으로 하위호환 */
export function resolveWeightTier(tier: unknown): PlannerWeightTier {
  return tier === 'competitive' || tier === 'elite' ? tier : 'general'
}

export function weightTierBandFor(tier: PlannerWeightTier, gender: PlannerGender): WeightTierBand {
  return PLANNER_WEIGHT_TIERS[resolveWeightTier(tier)].bands[gender === 'female' ? 'female' : 'male']
}

/** BMI와 함께 봐야 하는 한 줄 안내 */
export const BMI_BODYFAT_NOTE = 'BMI는 근육량을 구분하지 못하므로 체지방률과 함께 참고하세요.'

/** 엘리트·선수권에서 목표/권장 BMI가 18.5 미만일 때만 표시하는 1줄 안전 안내 */
export const ELITE_SAFETY_NOTE =
  '전문 선수권 레이싱 범위 — RED-S·피로골절 예방을 위해 주기적인 체성분·혈액·코치 모니터링 병행 권장'

export const STRENGTH_LEVEL_LABELS: Record<PlannerStrengthLevel, string> = {
  1: '하 — 근력 운동 경험 거의 없음',
  2: '중하 — 기초 체력은 되지만 근력은 약한 편',
  3: '중 — 주 1회 정도 근력 운동 가능',
  4: '중상 — 웨이트를 꾸준히 해 스쿼트·데드 가능',
  5: '상 — 무게·플라이오까지 소화',
}

export const MUSCLE_CONDITION_LABELS: Record<PlannerMuscleCondition, string> = {
  good: '좋음 — 통증·뻐근함 없음',
  fatigued: '피로 · 뻐근함 — 회복이 덜 됨',
  sore: '근육통 · 통증 주의 — 강도 조절 필요',
  recovering: '부상 복귀 — 아직 강한 훈련 전',
}

/** 목표 기록대별 피크 주간 거리(km, 주 5일 기준) — 엑셀의 주간 총량(45~95km)을 목표 수준별로 정리 */
export function peakWeeklyKmFor(goalDistance: PlannerGoalDistance, goalSeconds: number): number {
  if (goalDistance === 'full') {
    if (goalSeconds <= 3 * 3600) return 88
    if (goalSeconds <= 3 * 3600 + 15 * 60) return 78
    if (goalSeconds <= 3 * 3600 + 30 * 60) return 68
    if (goalSeconds <= 3 * 3600 + 45 * 60) return 60
    if (goalSeconds <= 4 * 3600) return 54
    return 46
  }
  if (goalDistance === 'half') {
    if (goalSeconds <= 1 * 3600 + 25 * 60) return 62
    if (goalSeconds <= 1 * 3600 + 35 * 60) return 56
    if (goalSeconds <= 1 * 3600 + 45 * 60) return 50
    if (goalSeconds <= 2 * 3600) return 44
    return 38
  }
  if (goalDistance === '10k') {
    if (goalSeconds <= 38 * 60) return 56
    if (goalSeconds <= 42 * 60) return 50
    if (goalSeconds <= 46 * 60) return 45
    if (goalSeconds <= 52 * 60) return 40
    return 34
  }
  if (goalSeconds <= 18 * 60) return 48
  if (goalSeconds <= 20 * 60) return 44
  if (goalSeconds <= 23 * 60) return 40
  if (goalSeconds <= 26 * 60) return 35
  return 30
}

export const DAYS_PER_WEEK_VOLUME_FACTOR: Record<number, number> = {
  3: 0.82,
  4: 0.91,
  5: 1.0,
  6: 1.06,
}
