/**
 * 크루원 엘리트 코칭 엔진 — 3단계: RED-S 브레이크 신호 · 자동 리퓨얼 전환 (순수 계산 모듈)
 *
 *  · 원칙: **진단이 아니라 "브레이크"** 다.
 *      주간 피드백의 4가지 신호(수면 질 · 아침 피로 · 잔부상 · 포인트 페이스/심박 저하)가 쌓이면
 *      자동으로 「리퓨얼(먹이기)」 방향으로 전환을 권고하고, 가장 먼저 적자(컷)를 멈춘다.
 *      회원의 확정 플랜을 임의로 바꾸지 않는다 — 배지 · 권고만 보여 주고 코치가 공개 주간에서 조정한다.
 *  · 판정 규칙
 *      - 0~1개              → normal (평소 유지)
 *      - 2개 이상 (1주차)    → yellow — 2~3일 +400kcal 탄수 리퓨얼 · 적자(컷) 즉시 중단 권고 ·
 *                              다음 주 강도 세션 1회 → 이지 전환 · LSD −20~30% · 2단계 탄력 모드 hold 권고
 *      - 3개 이상 또는 2주 연속 2개 이상 → orange — +400kcal × 3일 + 회복 주간 · 적자 완전 중단 ·
 *                              강도/탄력 모드 hold · 정기 점검 안내 1줄 + 코치 알림
 *      - 아무 신호도 없는 기존 피드백(신호 저장 이전) · 비정상 입력은 NaN·에러 없이 normal 로 처리한다.
 *  · 근거: 2023 IOC consensus statement on Relative Energy Deficiency in Sport (REDs) —
 *      Mountjoy et al., Br J Sports Med 2023;57(17):1073–1098 (REDs CAT2 신호등: 녹/노랑/주황/빨강).
 *  · 노하우 보호: REDs CAT2 용어 · 기준 · 근거 문헌은 총관리자 화면(/pace/planner) 전용이다.
 *      일반 회원 화면(/my-plan)에는 실행 문구(buildRedsMemberRefuel)만 넘긴다.
 *  · 새 SQL 없음: 주차별 신호는 plan_json 루트의 `weeklySignalsByWeek` 에 저장한다(기존 주간 피드백 API 재사용).
 *  · 서버·클라이언트 공용(부수효과 없음, DB 접근 없음).
 */
import { EN, KO, formatMessage, getMessages, type Messages } from "@/lib/i18n/messages";

/* ------------------------------------------------------------------ */
/*  상수 · 타입                                                        */
/* ------------------------------------------------------------------ */

/** 회원이 1탭으로 체크하는 4가지 신호 키 */
export const REDS_SIGNAL_KEYS = ['sleep', 'morningFatigue', 'niggle', 'performanceDrop'] as const
export type RedsSignalKey = (typeof REDS_SIGNAL_KEYS)[number]

/** 주차별 신호 — 4개 불리언 */
export type RedsSignals = {
  sleep: boolean
  morningFatigue: boolean
  niggle: boolean
  performanceDrop: boolean
}

/** plan_json 루트에 저장하는 주차별 신호 맵 — 키는 주차 번호 문자열("1", "2", …) */
export type RedsSignalsByWeek = Record<string, RedsSignals>

/** plan_json 루트에서 주차별 신호 맵을 담는 필드 이름(새 SQL 없음) */
export const REDS_WEEKLY_SIGNALS_FIELD = 'weeklySignalsByWeek'

export const REDS_BRAKE_LEVELS = ['normal', 'yellow', 'orange'] as const
export type RedsBrakeLevel = (typeof REDS_BRAKE_LEVELS)[number]

/** 노랑 임계값 — 신호 2개 이상 (1주차) */
export const REDS_YELLOW_MIN = 2
/** 주황 임계값 — 신호 3개 이상 */
export const REDS_ORANGE_MIN = 3

export type RedsSignalDef = {
  key: RedsSignalKey
  /** 회원 화면 1탭 체크 칩 라벨 */
  label: string
  /** 회원 화면 칩 아래 기준 문구 */
  hint: string
  /** 총관리자 화면 요약 라벨(노하우 보호 — 회원 화면에는 쓰지 않는다) */
  adminLabel: string
  /** English chip label (locale === "en") */
  labelEn: string
  /** English hint under the chip */
  hintEn: string
  /** English admin summary label */
  adminLabelEn: string
}

const KO_RB = KO.redsBrake
const EN_RB = EN.redsBrake

export const REDS_SIGNAL_DEFS: readonly RedsSignalDef[] = [
  {
    key: 'sleep',
    label: KO_RB.signalSleepLabel,
    hint: KO_RB.signalSleepHint,
    adminLabel: KO_RB.signalSleepAdminLabel,
    labelEn: EN_RB.signalSleepLabel,
    hintEn: EN_RB.signalSleepHint,
    adminLabelEn: EN_RB.signalSleepAdminLabel,
  },
  {
    key: 'morningFatigue',
    label: KO_RB.signalMorningFatigueLabel,
    hint: KO_RB.signalMorningFatigueHint,
    adminLabel: KO_RB.signalMorningFatigueAdminLabel,
    labelEn: EN_RB.signalMorningFatigueLabel,
    hintEn: EN_RB.signalMorningFatigueHint,
    adminLabelEn: EN_RB.signalMorningFatigueAdminLabel,
  },
  {
    key: 'niggle',
    label: KO_RB.signalNiggleLabel,
    hint: KO_RB.signalNiggleHint,
    adminLabel: KO_RB.signalNiggleAdminLabel,
    labelEn: EN_RB.signalNiggleLabel,
    hintEn: EN_RB.signalNiggleHint,
    adminLabelEn: EN_RB.signalNiggleAdminLabel,
  },
  {
    key: 'performanceDrop',
    label: KO_RB.signalPerformanceDropLabel,
    hint: KO_RB.signalPerformanceDropHint,
    adminLabel: KO_RB.signalPerformanceDropAdminLabel,
    labelEn: EN_RB.signalPerformanceDropLabel,
    hintEn: EN_RB.signalPerformanceDropHint,
    adminLabelEn: EN_RB.signalPerformanceDropAdminLabel,
  },
]

/* ------------------------------------------------------------------ */
/*  문구 — 회원 화면 (실행만 · 노하우 미노출)                             */
/* ------------------------------------------------------------------ */

/** 회원 리퓨얼 카드 대표 1줄 — 노랑·주황 공통 */
export const REDS_MEMBER_HEADLINE = KO_RB.memberHeadline

/** 주황 — 정기 점검 안내 고정 1줄 (진단 아님) */
export const REDS_MEMBER_CHECKUP_LINE = KO_RB.memberCheckupLine

/* ------------------------------------------------------------------ */
/*  문구 — 총관리자 화면 전용 (REDs CAT2 기준 · 근거 · 상세 권고)          */
/* ------------------------------------------------------------------ */

export const REDS_ADMIN_CRITERIA_LINE = KO_RB.adminCriteriaLine

export const REDS_ADMIN_EVIDENCE_LINE = KO_RB.adminEvidenceLine

export const REDS_ADMIN_CHECKUP_LINE = KO_RB.adminCheckupLine

/** 노랑 상세 권고 — 2개 이상(1주차) */
export const REDS_ADMIN_ACTIONS_YELLOW: readonly string[] = [...KO_RB.adminActionsYellow]

/** 주황 상세 권고 — 3개 이상 또는 2주 연속 2개 이상 */
export const REDS_ADMIN_ACTIONS_ORANGE: readonly string[] = [...KO_RB.adminActionsOrange]

/* ------------------------------------------------------------------ */
/*  신호 정규화 · 저장 맵                                               */
/* ------------------------------------------------------------------ */

function truthyFlag(value: unknown): boolean {
  if (value === true) return true
  if (typeof value === 'number') return Number.isFinite(value) && value !== 0
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase()
    return v === 'true' || v === '1' || v === 'y' || v === 'yes' || v === 'on'
  }
  return false
}

export function emptyRedsSignals(): RedsSignals {
  return { sleep: false, morningFatigue: false, niggle: false, performanceDrop: false }
}

/** 어떤 입력이든 4개 불리언으로 안전 정규화 — 없음 · 비정상 입력은 모두 false */
export function normalizeRedsSignals(raw: unknown): RedsSignals {
  const out = emptyRedsSignals()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  const rec = raw as Record<string, unknown>
  for (const key of REDS_SIGNAL_KEYS) out[key] = truthyFlag(rec[key])
  return out
}

/** 켜진 신호 개수(0~4) — 비정상 입력은 0 */
export function countRedsSignals(signals: unknown): number {
  const s = normalizeRedsSignals(signals)
  let n = 0
  for (const key of REDS_SIGNAL_KEYS) if (s[key]) n += 1
  return n
}

/** 주차 번호 키 정규화 — 1 이상 정수만 허용, 아니면 null */
export function normalizeRedsWeekNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isInteger(raw) && raw >= 1 ? raw : null
  if (typeof raw === 'string') {
    const t = raw.trim()
    if (!/^\d+$/.test(t)) return null
    const n = Number(t)
    return Number.isInteger(n) && n >= 1 ? n : null
  }
  return null
}

/** plan_json.weeklySignalsByWeek 원본(JSON 문자열 포함)을 안전하게 파싱 — 잘못된 항목은 버린다 */
export function parseRedsSignalsByWeek(raw: unknown): RedsSignalsByWeek {
  const out: RedsSignalsByWeek = {}
  let value = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return out
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const n = normalizeRedsWeekNumber(k)
    if (n == null) continue
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue
    out[String(n)] = normalizeRedsSignals(v)
  }
  return out
}

/**
 * 주차 하나의 신호를 기존 맵에 합쳐 새 맵을 돌려준다(불변).
 *  · 같은 주차를 다시 보내면 덮어쓴다 — 모두 false 로 다시 보내면 그 주차의 브레이크가 풀린다.
 *  · 주차 오름차순으로 키를 정렬해 저장 모양을 결정론적으로 유지한다.
 */
export function withRedsSignalsForWeek(
  existingRaw: unknown,
  weekNumber: unknown,
  signals: unknown,
): RedsSignalsByWeek {
  const map = parseRedsSignalsByWeek(existingRaw)
  const n = normalizeRedsWeekNumber(weekNumber)
  if (n == null) return sortSignalsByWeek(map)
  map[String(n)] = normalizeRedsSignals(signals)
  return sortSignalsByWeek(map)
}

function sortSignalsByWeek(map: RedsSignalsByWeek): RedsSignalsByWeek {
  const sorted: RedsSignalsByWeek = {}
  for (const k of Object.keys(map).sort((a, b) => Number(a) - Number(b))) sorted[k] = map[k]
  return sorted
}

function parseDateKeyMs(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim())
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null
  const ms = Date.UTC(y, mo - 1, d)
  return Number.isFinite(ms) ? ms : null
}

/**
 * 플랜 시작일(월요일) 기준 오늘(KST)이 속한 주차(1-based) — 주차는 시작일부터 7일씩이다.
 *  · 날짜가 올바르지 않으면 null. 시작 전이면 1주차로 본다. 끝난 뒤에는 주차가 계속 올라간다(오래된 신호 판정용).
 */
export function redsWeekNumberForDate(startDate: unknown, todayKst: unknown): number | null {
  const start = parseDateKeyMs(startDate)
  const today = parseDateKeyMs(todayKst)
  if (start == null || today == null) return null
  const diffDays = Math.floor((today - start) / 86_400_000)
  const week = Math.floor(diffDays / 7) + 1
  return week >= 1 ? week : 1
}

/* ------------------------------------------------------------------ */
/*  판정                                                               */
/* ------------------------------------------------------------------ */

export type RedsEvaluateInput = {
  /** 오늘이 속한 플랜 주차(1-based). null·없음이면 가장 최근 제출 주차를 기준으로 판정한다 */
  currentWeek?: number | null
  /** 주차별 신호 맵 — plan_json.weeklySignalsByWeek 원본(어떤 모양이어도 안전) */
  signalsByWeek?: unknown
}

export type RedsBrakeResult = {
  level: RedsBrakeLevel
  /** level !== "normal" */
  active: boolean
  /** 판정 기준이 된 마지막 제출 주차 — 없으면 null */
  activeWeek: number | null
  /** 그 주차에 켜진 신호 개수(0~4) */
  count: number
  /** 직전 주차 — 신호가 없는 주차면 null */
  previousWeek: number | null
  previousCount: number
  /** 2주 연속 2개 이상 */
  consecutive: boolean
  /** 켜진 신호 키(순서 고정: sleep → morningFatigue → niggle → performanceDrop) */
  activeKeys: RedsSignalKey[]
}

/**
 * 주차별 신호 맵 → 브레이크 단계.
 *  · 마지막으로 제출한 주차의 신호 개수로 판정한다(이번 주 또는 지난 주 제출만 유효 — 그보다 오래되면 해제).
 *  · 3개 이상 또는 (이번·지난 주가 모두 2개 이상 = 2주 연속 2개 이상) → orange.
 *  · 2개 이상 → yellow. 그 외(0~1개 · 신호 없음 · 비정상 입력) → normal.
 */
export function evaluateRedsBrake(input?: RedsEvaluateInput | null): RedsBrakeResult {
  const empty: RedsBrakeResult = {
    level: 'normal',
    active: false,
    activeWeek: null,
    count: 0,
    previousWeek: null,
    previousCount: 0,
    consecutive: false,
    activeKeys: [],
  }
  const map = parseRedsSignalsByWeek(input?.signalsByWeek)
  const weeks = Object.keys(map)
    .map((k) => Number(k))
    .filter((n) => Number.isInteger(n) && n >= 1)
    .sort((a, b) => a - b)
  if (weeks.length === 0) return empty

  const latestWeek = weeks[weeks.length - 1]
  const rawCw = input?.currentWeek
  const currentWeek = typeof rawCw === 'number' && Number.isFinite(rawCw) ? Math.floor(rawCw) : null
  if (currentWeek != null && currentWeek >= 1 && latestWeek < currentWeek - 1) {
    // 마지막 제출이 이번 주·지난 주 밖이면 오래된 신호 — 브레이크 해제
    return empty
  }

  const signals = map[String(latestWeek)] ?? emptyRedsSignals()
  const count = countRedsSignals(signals)
  const activeKeys = REDS_SIGNAL_KEYS.filter((k) => signals[k])
  const prevWeek = latestWeek - 1
  const prevSignals = prevWeek >= 1 ? map[String(prevWeek)] : undefined
  const previousCount = prevSignals ? countRedsSignals(prevSignals) : 0
  const consecutive = count >= REDS_YELLOW_MIN && previousCount >= REDS_YELLOW_MIN

  let level: RedsBrakeLevel = 'normal'
  if (count >= REDS_ORANGE_MIN || consecutive) level = 'orange'
  else if (count >= REDS_YELLOW_MIN) level = 'yellow'

  return {
    level,
    active: level !== 'normal',
    activeWeek: latestWeek,
    count,
    previousWeek: prevSignals ? prevWeek : null,
    previousCount,
    consecutive,
    activeKeys,
  }
}

/* ------------------------------------------------------------------ */
/*  회원 화면 — 리퓨얼 결과 카드 (실행 문구만 · 노하우 미노출)              */
/* ------------------------------------------------------------------ */

export type RedsMemberRefuel = {
  level: 'yellow' | 'orange'
  /** 대표 1줄 — 노랑·주황 같음 */
  headline: string
  /** 카드 제목 */
  title: string
  /** 주황일 때만 — 정기 점검 안내 1줄. 노랑이면 null */
  checkupLine: string | null
  /** 회원이 이번 주에 체크한 신호 이름(회원용 라벨) */
  signalLabels: string[]
}

/**
 * 회원 /my-plan 리퓨얼 결과 카드 문구.
 *  · yellow: 대표 1줄만. orange: 대표 1줄 + 정기 점검 안내 1줄.
 *  · REDs CAT2 용어 · 기준 · 근거 문헌 · 2단계 처방 값은 절대 포함하지 않는다(노하우 보호).
 */
export function buildRedsMemberRefuel(result?: RedsBrakeResult | null, locale?: string | null): RedsMemberRefuel | null {
  if (!result || (result.level !== 'yellow' && result.level !== 'orange')) return null
  const rb: Messages["redsBrake"] = getMessages(locale).redsBrake
  const en = locale === "en"
  const level = result.level
  const signalLabels = REDS_SIGNAL_DEFS.filter((d) => result.activeKeys.includes(d.key)).map((d) => (en ? d.labelEn : d.label))
  return {
    level,
    headline: rb.memberHeadline,
    title: level === 'orange' ? rb.memberTitleOrange : rb.memberTitleYellow,
    checkupLine: level === 'orange' ? rb.memberCheckupLine : null,
    signalLabels,
  }
}

/* ------------------------------------------------------------------ */
/*  총관리자 화면 — RED-S 신호 배지 · 상세 권고 (REDs CAT2 · 근거 포함)     */
/* ------------------------------------------------------------------ */

export type RedsAdminSummary = {
  level: RedsBrakeLevel
  active: boolean
  /** 배지 라벨 — "RED-S 2개↑ · 노랑" / "RED-S 3개↑ · 주황" / "RED-S 2주 연속 2개↑ · 주황" (normal 이면 빈 문자열) */
  badgeLabel: string
  /** 기준 라벨 — "노랑 — 신호 2개↑" 등 */
  levelLabel: string
  count: number
  consecutive: boolean
  activeWeek: number | null
  /** "3주차 · 3개 — 수면 질 저하 (2일 이상) · 아침 피로 (2일 이상) · 잔부상 — 뻐근함·아픔 지속" */
  signalLine: string
  /** 상세 권고 요약 */
  actions: string[]
  /** 정기 점검 안내 1줄(주황) — 노랑·정상이면 null */
  checkupLine: string | null
  /** 코치 알림 배지(주황) */
  coachAlert: boolean
  /** 2단계 탄력 모드(고중량·플라이오) hold 권고 */
  holdElasticMode: boolean
  /** 적자(컷) 중단 권고 */
  stopDeficit: boolean
  /** 구간 안내(선택) — 기초기·테이퍼·레이스 주에서도 같은 리퓨얼을 권고한다는 1줄 */
  phaseNote: string | null
  criteriaLine: string
  evidenceLine: string
}

function redsPhaseNote(trainingPhase: string | null | undefined, active: boolean, rb: Messages["redsBrake"]): string | null {
  if (!active) return null
  if (trainingPhase === 'base') return rb.phaseBase
  if (trainingPhase === 'taper') return rb.phaseTaper
  if (trainingPhase === 'race') return rb.phaseRace
  return null
}

/**
 * 총관리자 /pace/planner 카드용 RED-S 신호 배지 + 상세 권고 요약.
 *  · 여기서만 REDs CAT2 기준 · 근거 문헌(Mountjoy 2023) · 정기 점검 항목을 노출한다.
 *  · trainingPhase 는 선택 — 기초기·테이퍼·레이스 주에서도 같은 리퓨얼을 권고한다는 안내만 덧붙인다.
 */
export function buildRedsAdminSummary(
  result?: RedsBrakeResult | null,
  opts?: { trainingPhase?: string | null; locale?: string | null },
): RedsAdminSummary {
  const rb: Messages["redsBrake"] = getMessages(opts?.locale).redsBrake
  const en = opts?.locale === "en"
  const r = result ?? evaluateRedsBrake(null)
  const level = r.level
  const active = level !== 'normal'
  const phaseNote = redsPhaseNote(opts?.trainingPhase, active, rb)
  if (!active) {
    return {
      level,
      active: false,
      badgeLabel: '',
      levelLabel: '',
      count: r.count,
      consecutive: r.consecutive,
      activeWeek: r.activeWeek,
      signalLine: '',
      actions: [],
      checkupLine: null,
      coachAlert: false,
      holdElasticMode: false,
      stopDeficit: false,
      phaseNote,
      criteriaLine: rb.adminCriteriaLine,
      evidenceLine: rb.adminEvidenceLine,
    }
  }

  const labels = REDS_SIGNAL_DEFS.filter((d) => r.activeKeys.includes(d.key)).map((d) => (en ? d.adminLabelEn : d.adminLabel))
  const weekLabel = r.activeWeek != null ? formatMessage(rb.weekLabel, { week: r.activeWeek }) : rb.weekLabelLatest
  const consecutiveNote = r.consecutive ? rb.consecutiveNote : ''
  const signalLine = formatMessage(rb.signalLine, { week: weekLabel, count: r.count, labels: labels.join(' · '), consecutive: consecutiveNote })

  const orange = level === 'orange'
  const badgeLabel = orange
    ? r.count >= REDS_ORANGE_MIN
      ? rb.badgeOrange3
      : rb.badgeOrangeStreak
    : rb.badgeYellow
  const levelLabel = orange ? rb.levelOrange : rb.levelYellow

  return {
    level,
    active: true,
    badgeLabel,
    levelLabel,
    count: r.count,
    consecutive: r.consecutive,
    activeWeek: r.activeWeek,
    signalLine,
    actions: orange ? [...rb.adminActionsOrange] : [...rb.adminActionsYellow],
    checkupLine: orange ? rb.adminCheckupLine : null,
    coachAlert: orange,
    holdElasticMode: true,
    stopDeficit: true,
    phaseNote,
    criteriaLine: rb.adminCriteriaLine,
    evidenceLine: rb.adminEvidenceLine,
  }
}
