/** Jack Daniels & Jimmy Gilbert VDOT — Daniels' Running Formula */

export const RACE_DISTANCES = {
  '5k': { meters: 5000, label: '5K', fullLabel: '5K (5,000m)' },
  '10k': { meters: 10000, label: '10K', fullLabel: '10K (10,000m)' },
  half: { meters: 21097.5, label: '하프', fullLabel: '하프 (21,097.5m)' },
  full: { meters: 42195, label: '풀코스', fullLabel: '풀코스 (42,195m)' },
} as const

export type RaceDistanceKey = keyof typeof RACE_DISTANCES

/** 남자 세계기록보다 빠른 입력 차단용 하한(초). 기록 갱신 여지를 조금 둔다. */
export const WORLD_RECORD_FLOOR_SEC: Record<RaceDistanceKey, number> = {
  '5k': 12 * 60 + 30,
  '10k': 26 * 60,
  half: 56 * 60,
  full: 1 * 3600 + 59 * 60 + 30,
}

export type VdotValidation =
  | { ok: true; distance: RaceDistanceKey; seconds: number }
  | { ok: false; message: string }

export type RacePrediction = {
  key: RaceDistanceKey
  label: string
  seconds: number
  paceSecPerKm: number
}

export type PaceZone = {
  key: 'E' | 'M' | 'T' | 'I' | 'R'
  name: string
  purpose: string
  detail: string
  slowSecPerKm: number
  fastSecPerKm: number
  laps: Array<{ label: string; slowSec: number; fastSec: number }>
}

export type VdotResult = {
  vdot: number
  vdotLabel: string
  level: string
  levelHint: string
  predictions: RacePrediction[]
  zones: PaceZone[]
  coachNote: string | null
}

const COACH_NOTE_SHORT =
  '예상 풀코스 기록은 충분한 주간 마일리지와 30km 이상 장거리주(LSD)를 소화했을 때의 기준치입니다. 지구력 베이스가 부족하다면 목표 마라톤 페이스를 5~10초/km 보수적으로 잡는 것을 권장합니다.'

export function isRaceDistanceKey(value: string | null | undefined): value is RaceDistanceKey {
  return value === '5k' || value === '10k' || value === 'half' || value === 'full'
}

/**
 * 수기 PB 기록 문자열("19:08" · "1:33:40" · "03:06:36")을 초로 변환한다.
 * 형식이 어긋나면(콜론 없음 · 초 60 이상 · 분 60 이상 · "1:1807" 같은 오입력) null.
 */
export function parseRaceTimeText(raw: string | null | undefined): number | null {
  const text = String(raw ?? '').trim()
  if (!text) return null
  const parts = text.split(':').map((p) => p.trim())
  if (parts.length === 2) {
    // 분:초 (예: 19:08 · 40:48)
    if (!/^\d{1,3}$/.test(parts[0]) || !/^\d{2}$/.test(parts[1])) return null
    const minutes = Number(parts[0])
    const seconds = Number(parts[1])
    if (seconds >= 60) return null
    return minutes * 60 + seconds
  }
  if (parts.length === 3) {
    // 시:분:초 (예: 1:33:40 · 03:06:36)
    if (!/^\d{1,2}$/.test(parts[0]) || !/^\d{2}$/.test(parts[1]) || !/^\d{2}$/.test(parts[2])) return null
    const hours = Number(parts[0])
    const minutes = Number(parts[1])
    const seconds = Number(parts[2])
    if (minutes >= 60 || seconds >= 60) return null
    return hours * 3600 + minutes * 60 + seconds
  }
  return null
}

export type PbVdotBasis = {
  key: RaceDistanceKey
  label: string
  /** 프로필에 입력된 원래 문자열 (예: "19:08") */
  raw: string
  seconds: number
  vdot: number
}

export type PbVdotResult = {
  source: 'pb'
  vdot: number
  vdotLabel: string
  level: string
  levelHint: string
  /** 여러 PB 중 가장 높은 VDOT로 환산된 기준 기록 */
  basis: PbVdotBasis
  /** 입력된 PB 개수 (검증 전) */
  enteredCount: number
  /** 계산에 사용한 유효 PB 개수 */
  validCount: number
  /** 형식·범위 검증에서 제외한 비정상 PB 개수 */
  excludedCount: number
  predictions: RacePrediction[]
}

/**
 * 수기 PB(5K · 10K · 하프 · 풀)로 "PB 기준 VDOT"를 계산한다.
 *  · 세계기록 하한(WORLD_RECORD_FLOOR_SEC) · 12시간 상한 · VDOT 18~95 범위를 통과한 기록만 사용
 *    → "1:48"(하프) 같은 오입력이 VDOT 13725 같은 비정상 값이 되는 것을 차단한다.
 *  · 여러 개가 유효하면 가장 높은 VDOT로 환산되는 PB를 기준으로 삼는다.
 *  · 유효한 PB가 없으면 null.
 */
export function computePbVdot(pbs: {
  pb5k?: string | null
  pb10k?: string | null
  pbHalf?: string | null
  pbFull?: string | null
}): PbVdotResult | null {
  const entries: Array<[RaceDistanceKey, string | null | undefined]> = [
    ['5k', pbs.pb5k],
    ['10k', pbs.pb10k],
    ['half', pbs.pbHalf],
    ['full', pbs.pbFull],
  ]
  let enteredCount = 0
  let validCount = 0
  let excludedCount = 0
  let best: PbVdotBasis | null = null
  for (const [key, rawValue] of entries) {
    const raw = String(rawValue ?? '').trim()
    if (!raw) continue
    enteredCount += 1
    const seconds = parseRaceTimeText(raw)
    if (seconds == null) {
      excludedCount += 1
      continue
    }
    const validation = validateRaceInput(key, seconds)
    if (!validation.ok) {
      excludedCount += 1
      continue
    }
    const vdot = vdotFromRace(RACE_DISTANCES[key].meters, seconds)
    if (!Number.isFinite(vdot) || vdot < 18 || vdot > 95) {
      excludedCount += 1
      continue
    }
    validCount += 1
    if (!best || vdot > best.vdot) {
      best = { key, label: RACE_DISTANCES[key].label, raw, seconds, vdot }
    }
  }
  if (!best) return null
  const result = buildVdotResultFromVdot(best.vdot)
  return {
    source: 'pb',
    vdot: result.vdot,
    vdotLabel: result.vdotLabel,
    level: result.level,
    levelHint: result.levelHint,
    basis: best,
    enteredCount,
    validCount,
    excludedCount,
    predictions: result.predictions,
  }
}

/** 예상 완주 기록 카드의 PB 기준 산출 근거 한 줄 (예: "입력 PB 4종 중 최고 (5K 19:08 기준)") */
export function formatPbBasisLine(result: PbVdotResult): string {
  return `입력 PB ${result.validCount}종 중 최고 (${result.basis.label} ${result.basis.raw} 기준)`
}

export function parseRaceDistanceParam(value: string | null | undefined): RaceDistanceKey | null {
  const raw = value?.trim().toLowerCase()
  if (!raw) return null
  if (raw === '5k' || raw === '5km' || raw === '5000') return '5k'
  if (raw === '10k' || raw === '10km' || raw === '10000') return '10k'
  if (raw === 'half' || raw === 'h' || raw === '21k' || raw === '21.1') return 'half'
  if (raw === 'full' || raw === 'marathon' || raw === '42k' || raw === '42.2') return 'full'
  return null
}

/** 속도 v (m/min)에서의 산소요구량 */
export function oxygenCost(velocityMPerMin: number): number {
  return -4.6 + 0.182258 * velocityMPerMin + 0.000104 * velocityMPerMin * velocityMPerMin
}

/** 지속시간 t(분)에 따른 VO2max 활용률 */
export function percentMax(durationMin: number): number {
  return (
    0.8 +
    0.1894393 * Math.exp(-0.012778 * durationMin) +
    0.2989558 * Math.exp(-0.1932605 * durationMin)
  )
}

export function vdotFromRace(distanceMeters: number, timeSeconds: number): number {
  const timeMinutes = timeSeconds / 60
  const velocity = distanceMeters / timeMinutes
  return oxygenCost(velocity) / percentMax(timeMinutes)
}

/** VO2 요구량을 만드는 속도(m/min). Daniels 산소요구량 식의 역함수. */
export function velocityFromOxygenCost(vo2: number): number {
  const a = 0.000104
  const b = 0.182258
  const c = -4.6 - vo2
  const discriminant = b * b - 4 * a * c
  if (discriminant <= 0) return 0
  return (-b + Math.sqrt(discriminant)) / (2 * a)
}

export function paceSecPerKmFromVelocity(velocityMPerMin: number): number {
  if (velocityMPerMin <= 0) return 0
  return 60000 / velocityMPerMin
}

export function paceSecPerKmAtVdotPercent(vdot: number, percent: number): number {
  const velocity = velocityFromOxygenCost(vdot * percent)
  return paceSecPerKmFromVelocity(velocity)
}

/**
 * 목표 VDOT와 거리를 만족하는 완주 시간(초)을 이진 탐색으로 역산.
 * 같은 거리에서는 시간이 짧을수록 산출 VDOT가 커진다.
 */
export function raceSecondsForVdot(distanceMeters: number, vdot: number): number {
  let low = 8 * 60
  let high = 14 * 60 * 60

  for (let i = 0; i < 70; i += 1) {
    const mid = (low + high) / 2
    const estimated = vdotFromRace(distanceMeters, mid)
    if (estimated > vdot) low = mid
    else high = mid
  }

  return (low + high) / 2
}

export function runnerLevel(vdot: number): { level: string; hint: string } {
  if (vdot < 30) return { level: '스타터', hint: '달리기 습관을 만드는 단계' }
  if (vdot < 40) return { level: '클럽 러너', hint: '지구력 베이스를 쌓는 단계' }
  if (vdot < 50) return { level: '상급 러너', hint: '대회 기록을 끌어올리는 단계' }
  if (vdot < 60) return { level: '엘리트', hint: '전문 훈련이 기록을 가르는 단계' }
  if (vdot < 70) return { level: '국내 정상급', hint: '상위 대회권 퍼포먼스' }
  return { level: '월드클래스', hint: '세계 정상권 퍼포먼스' }
}

export function validateRaceInput(
  distance: RaceDistanceKey | null,
  seconds: number,
): VdotValidation {
  if (!distance) return { ok: false, message: '기준 종목을 선택해 주세요.' }
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return { ok: false, message: '기록은 0초보다 커야 합니다.' }
  }
  const floor = WORLD_RECORD_FLOOR_SEC[distance]
  if (seconds < floor) {
    return {
      ok: false,
      message: `${RACE_DISTANCES[distance].label} 세계기록보다 빠른 시간은 계산할 수 없습니다.`,
    }
  }
  if (seconds > 12 * 3600) {
    return { ok: false, message: '입력한 기록이 너무 깁니다. 시·분·초를 다시 확인해 주세요.' }
  }
  return { ok: true, distance, seconds }
}

function lapSeconds(paceSecPerKm: number, meters: number): number {
  return paceSecPerKm * (meters / 1000)
}

function zoneLaps(
  slowSecPerKm: number,
  fastSecPerKm: number,
  meters: number[],
): PaceZone['laps'] {
  return meters.map((meter) => ({
    label: meter === 1000 ? '1,000m' : `${meter}m`,
    slowSec: lapSeconds(slowSecPerKm, meter),
    fastSec: lapSeconds(fastSecPerKm, meter),
  }))
}

export function buildVdotResult(distance: RaceDistanceKey, seconds: number): VdotResult {
  const race = RACE_DISTANCES[distance]
  const vdot = vdotFromRace(race.meters, seconds)
  const level = runnerLevel(vdot)

  const predictions = (Object.keys(RACE_DISTANCES) as RaceDistanceKey[]).map((key) => {
    const predicted = raceSecondsForVdot(RACE_DISTANCES[key].meters, vdot)
    return {
      key,
      label: RACE_DISTANCES[key].label,
      seconds: predicted,
      paceSecPerKm: predicted / (RACE_DISTANCES[key].meters / 1000),
    }
  })

  const easySlow = paceSecPerKmAtVdotPercent(vdot, 0.59)
  const easyFast = paceSecPerKmAtVdotPercent(vdot, 0.74)
  const marathonSlow = paceSecPerKmAtVdotPercent(vdot, 0.75)
  const marathonFast = paceSecPerKmAtVdotPercent(vdot, 0.84)
  const thresholdSlow = paceSecPerKmAtVdotPercent(vdot, 0.83)
  const thresholdFast = paceSecPerKmAtVdotPercent(vdot, 0.88)
  const intervalSlow = paceSecPerKmAtVdotPercent(vdot, 0.95)
  const intervalFast = paceSecPerKmAtVdotPercent(vdot, 1)
  const repSlow = paceSecPerKmAtVdotPercent(vdot, 1.05)
  const repFast = paceSecPerKmAtVdotPercent(vdot, 1.2)

  const zones: PaceZone[] = [
    {
      key: 'E',
      name: 'Easy',
      purpose: '회복/유산소',
      detail: '주간 거리의 70% 이상, 대화 가능 강도',
      slowSecPerKm: easySlow,
      fastSecPerKm: easyFast,
      laps: zoneLaps(easySlow, easyFast, [400, 1000]),
    },
    {
      key: 'M',
      name: 'Marathon',
      purpose: '마라톤',
      detail: '예상 풀코스 페이스 중심',
      slowSecPerKm: marathonSlow,
      fastSecPerKm: marathonFast,
      laps: zoneLaps(marathonSlow, marathonFast, [400, 1000]),
    },
    {
      key: 'T',
      name: 'Threshold',
      purpose: '젖산역치/템포런',
      detail: '약 60분 전력 페이스, 20~40분 지속주 또는 크루즈 인터벌',
      slowSecPerKm: thresholdSlow,
      fastSecPerKm: thresholdFast,
      laps: zoneLaps(thresholdSlow, thresholdFast, [400, 1000]),
    },
    {
      key: 'I',
      name: 'Interval',
      purpose: 'VO2max',
      detail: '3~5분 고강도 반복',
      slowSecPerKm: intervalSlow,
      fastSecPerKm: intervalFast,
      laps: zoneLaps(intervalSlow, intervalFast, [400, 800, 1000]),
    },
    {
      key: 'R',
      name: 'Repetition',
      purpose: '스피드/러닝이코노미',
      detail: 'I 페이스 기준 400m당 약 6~10초 빠르게',
      slowSecPerKm: repSlow,
      fastSecPerKm: repFast,
      laps: zoneLaps(repSlow, repFast, [200, 400]),
    },
  ]

  return {
    vdot,
    vdotLabel: vdot.toFixed(1),
    level: level.level,
    levelHint: level.hint,
    predictions,
    zones,
    coachNote: distance === '5k' || distance === '10k' ? COACH_NOTE_SHORT : null,
  }
}

export function formatRaceTime(totalSeconds: number): string {
  const rounded = Math.max(0, Math.round(totalSeconds))
  const hours = Math.floor(rounded / 3600)
  const minutes = Math.floor((rounded % 3600) / 60)
  const seconds = rounded % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

export function formatPace(secPerKm: number): string {
  const rounded = Math.max(0, Math.round(secPerKm))
  const minutes = Math.floor(rounded / 60)
  const seconds = rounded % 60
  return `${minutes}'${String(seconds).padStart(2, '0')}"/km`
}

export function formatLap(totalSeconds: number): string {
  const rounded = Math.max(0, Math.round(totalSeconds))
  const minutes = Math.floor(rounded / 60)
  const seconds = rounded % 60
  if (minutes <= 0) return `${seconds}초`
  return `${minutes}분 ${String(seconds).padStart(2, '0')}초`
}

export function splitHms(totalSeconds: number): { hours: number; minutes: number; seconds: number } {
  const rounded = Math.max(0, Math.round(totalSeconds))
  return {
    hours: Math.floor(rounded / 3600),
    minutes: Math.floor((rounded % 3600) / 60),
    seconds: rounded % 60,
  }
}

/** 이미 산출된 VDOT 수치로 예상 기록·훈련 페이스 구간(E/M/T/I/R)을 구성 */
export function buildVdotResultFromVdot(
  vdot: number,
  coachNote: string | null = null,
): VdotResult {
  const safeVdot = Math.max(20, Math.min(90, vdot));
  const level = runnerLevel(safeVdot);
  const predictions = (Object.keys(RACE_DISTANCES) as RaceDistanceKey[]).map((key) => {
    const predicted = raceSecondsForVdot(RACE_DISTANCES[key].meters, safeVdot);
    return {
      key,
      label: RACE_DISTANCES[key].label,
      seconds: predicted,
      paceSecPerKm: predicted / (RACE_DISTANCES[key].meters / 1000),
    };
  });

  const easySlow = paceSecPerKmAtVdotPercent(safeVdot, 0.59);
  const easyFast = paceSecPerKmAtVdotPercent(safeVdot, 0.74);
  const marathonSlow = paceSecPerKmAtVdotPercent(safeVdot, 0.75);
  const marathonFast = paceSecPerKmAtVdotPercent(safeVdot, 0.84);
  const thresholdSlow = paceSecPerKmAtVdotPercent(safeVdot, 0.83);
  const thresholdFast = paceSecPerKmAtVdotPercent(safeVdot, 0.88);
  const intervalSlow = paceSecPerKmAtVdotPercent(safeVdot, 0.95);
  const intervalFast = paceSecPerKmAtVdotPercent(safeVdot, 1);
  const repSlow = paceSecPerKmAtVdotPercent(safeVdot, 1.05);
  const repFast = paceSecPerKmAtVdotPercent(safeVdot, 1.2);

  const zones: PaceZone[] = [
    {
      key: 'E',
      name: 'Easy',
      purpose: '회복/유산소',
      detail: '주간 거리의 70% 이상, 대화 가능 강도',
      slowSecPerKm: easySlow,
      fastSecPerKm: easyFast,
      laps: zoneLaps(easySlow, easyFast, [400, 1000]),
    },
    {
      key: 'M',
      name: 'Marathon',
      purpose: '마라톤',
      detail: '예상 풀코스 페이스 중심',
      slowSecPerKm: marathonSlow,
      fastSecPerKm: marathonFast,
      laps: zoneLaps(marathonSlow, marathonFast, [400, 1000]),
    },
    {
      key: 'T',
      name: 'Threshold',
      purpose: '젖산역치/템포런',
      detail: '약 60분 전력 페이스, 20~40분 지속주 또는 크루즈 인터벌',
      slowSecPerKm: thresholdSlow,
      fastSecPerKm: thresholdFast,
      laps: zoneLaps(thresholdSlow, thresholdFast, [400, 1000]),
    },
    {
      key: 'I',
      name: 'Interval',
      purpose: 'VO2max',
      detail: '3~5분 고강도 반복',
      slowSecPerKm: intervalSlow,
      fastSecPerKm: intervalFast,
      laps: zoneLaps(intervalSlow, intervalFast, [400, 800, 1000]),
    },
    {
      key: 'R',
      name: 'Repetition',
      purpose: '스피드/러닝이코노미',
      detail: 'I 페이스 기준 400m당 약 6~10초 빠르게',
      slowSecPerKm: repSlow,
      fastSecPerKm: repFast,
      laps: zoneLaps(repSlow, repFast, [200, 400]),
    },
  ];

  return {
    vdot: safeVdot,
    vdotLabel: safeVdot.toFixed(1),
    level: level.level,
    levelHint: level.hint,
    predictions,
    zones,
    coachNote,
  };
}
