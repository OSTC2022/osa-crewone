/**
 * 크루원(CrewOne) 관리자 전용 맞춤 훈련 스케줄 — 스타일 엑셀(.xlsx) 생성기
 *
 *  · 브라우저에서만 생성한다(서버 API·DB 쓰기 0건). exceljs 는 호출 시점에 동적 import 로 불러와
 *    초기 번들 부담을 최소화한다.
 *  · 시트 3개
 *      1) 요약          — 블루 배너 · 회원/목표/갭/기간 카드 · 추천 감량 · 페이스/랩타임 · 심박 7구간 · 월간 요약
 *      2) 주간 스케줄 표 — 월~일 달력형 표(유형별 파스텔 배경색 · 디로딩 · RACE WEEK 배너 · 색상 범례 · 인쇄 A4 가로)
 *      3) 일간 상세      — 깔끔한 헤더 · 틀 고정 · 자동 필터 · 줄무늬 · 구분 열 파스텔 색
 *  · 모든 계산 값은 lib/training-planner.ts 의 TrainingPlan 을 그대로 사용한다(문구·수치 재계산 없음).
 */

import type { BorderStyle, Cell, RichText, Worksheet } from 'exceljs'
import { PLANNER_DURATIONS } from '@/lib/training-planner-patterns'
import {
  buildPaceTable,
  formatDurationLabel,
  formatKm,
  formatRaceTime,
  type PlannerDay,
  type PlannerDayKind,
  type TrainingPlan,
} from '@/lib/training-planner'

type ExcelJSModule = typeof import('exceljs')

const FONT = 'Malgun Gothic'

/* ------------------------------------------------------------------ */
/*  색상 팔레트 (크루원 블루톤 + 유형별 파스텔)                            */
/* ------------------------------------------------------------------ */

const C = {
  blue900: '0C4A6E',
  blue800: '075985',
  blue700: '0369A1',
  blue600: '0284C7',
  blue500: '0EA5E9',
  blue200: 'BAE6FD',
  blue100: 'E0F2FE',
  blue50: 'F0F9FF',
  slate900: '0F172A',
  slate800: '1E293B',
  slate700: '334155',
  slate600: '475569',
  slate500: '64748B',
  slate400: '94A3B8',
  slate200: 'E2E8F0',
  slate100: 'F1F5F9',
  slate50: 'F8FAFC',
  white: 'FFFFFF',
  amber700: 'B45309',
  amber200: 'FDE68A',
  amber100: 'FEF3C7',
  amber50: 'FFFBEB',
  green700: '047857',
  green100: 'DCFCE7',
  teal700: '0F766E',
  teal100: 'CCFBF1',
  purple700: '6D28D9',
  purple100: 'EDE9FE',
  red700: 'B91C1C',
  red600: 'DC2626',
  red200: 'FECACA',
  red100: 'FEE2E2',
  rose700: 'BE123C',
  rose200: 'FECDD3',
  rose50: 'FFF1F2',
} as const

const argb = (hex: string) => `FF${hex.replace('#', '').toUpperCase()}`

type KindStyle = { fill: string; ink: string; legendFill: string; legendInk: string }

/** 요일 칸 배경색 — 휴식 · 이지런 · 포인트 · LSD/장거리 · RACE */
const KIND_STYLE: Record<PlannerDayKind, KindStyle> = {
  rest: { fill: C.slate100, ink: C.slate500, legendFill: C.slate100, legendInk: C.slate500 },
  recovery: { fill: C.blue100, ink: C.blue700, legendFill: C.blue100, legendInk: C.blue700 },
  easy: { fill: C.blue100, ink: C.blue700, legendFill: C.blue100, legendInk: C.blue700 },
  hills: { fill: C.amber100, ink: C.amber700, legendFill: C.amber100, legendInk: C.amber700 },
  tempo: { fill: C.amber100, ink: C.amber700, legendFill: C.amber100, legendInk: C.amber700 },
  threshold: { fill: C.amber100, ink: C.amber700, legendFill: C.amber100, legendInk: C.amber700 },
  interval: { fill: C.amber100, ink: C.amber700, legendFill: C.amber100, legendInk: C.amber700 },
  speed: { fill: C.amber100, ink: C.amber700, legendFill: C.amber100, legendInk: C.amber700 },
  long: { fill: C.green100, ink: C.green700, legendFill: C.green100, legendInk: C.green700 },
  race: { fill: C.red100, ink: C.red700, legendFill: C.red600, legendInk: C.white },
}

/* ------------------------------------------------------------------ */
/*  텍스트 조각(리치 텍스트) · 높이 추정 도우미                            */
/* ------------------------------------------------------------------ */

type Run = { text: string; size: number; color: string; bold?: boolean; italic?: boolean }
type Para = Run[]

function run(text: string, size: number, color: string, opts: { bold?: boolean; italic?: boolean } = {}): Run {
  return { text, size, color, bold: opts.bold, italic: opts.italic }
}

/** 글자 폭을 엑셀 열 너비 단위(11pt 기준)로 근사 — 한글·전각 2, 좁은 기호 0.6, 그 외 1 */
function glyphUnits(ch: string): number {
  const code = ch.codePointAt(0) ?? 0
  if (code >= 0x2e80) return 2.0
  if (code >= 0x1100 && code <= 0x115f) return 2.0
  if (ch === ' ') return 0.55
  if ('.,:;·\'"/()[]~-+×=|'.includes(ch)) return 0.62
  return 1.03
}

function paraUnits(p: Para): number {
  let u = 0
  for (const r of p) {
    let ru = 0
    for (const ch of r.text) ru += glyphUnits(ch)
    u += ru * (r.size / 11)
  }
  return u
}

const LINE_FACTOR = 1.45 // 줄 높이(pt) ≈ 글자 크기 × 1.45 (Malgun Gothic·대체 글꼴 모두 여유 있게)

/** 문단 배열이 열 너비 안에서 차지할 높이(pt) — 줄바꿈으로 늘어난 줄 수까지 계산 */
function estimateParasHeight(paras: Para[], colWidth: number, pad = 6): number {
  const cap = Math.max(4, colWidth - 2.8)
  let h = 0
  for (const p of paras) {
    const text = p.map((r) => r.text).join('')
    const maxSize = p.reduce((m, r) => Math.max(m, r.size), 8)
    if (!text) {
      h += maxSize * LINE_FACTOR
      continue
    }
    const lines = Math.max(1, Math.ceil(paraUnits(p) / cap))
    h += lines * maxSize * LINE_FACTOR
  }
  return Math.min(409, Math.ceil(h + pad))
}

/** 일반 문자열 셀의 높이 추정 (줄바꿈 포함) */
function estimateTextHeight(text: string | null | undefined, colWidth: number, size = 9): number {
  if (!text) return 0
  const cap = Math.max(4, colWidth - 2.8)
  let h = 0
  for (const line of String(text).split('\n')) {
    let u = 0
    for (const ch of line) u += glyphUnits(ch)
    u *= size / 11
    h += Math.max(1, Math.ceil(u / cap)) * size * LINE_FACTOR
  }
  return Math.ceil(h + 5)
}

/* ------------------------------------------------------------------ */
/*  셀 스타일 · 작성 도우미                                              */
/* ------------------------------------------------------------------ */

function richValue(paras: Para[]): { richText: RichText[] } {
  const runs: RichText[] = []
  paras.forEach((p, pi) => {
    if (p.length === 0) {
      runs.push({ font: { name: FONT, size: 9, color: { argb: argb(C.slate600) } }, text: '\n' })
      return
    }
    p.forEach((r, ri) => {
      runs.push({
        font: {
          name: FONT,
          size: r.size,
          bold: Boolean(r.bold),
          italic: Boolean(r.italic),
          color: { argb: argb(r.color) },
        },
        text: (ri === 0 && pi > 0 ? '\n' : '') + r.text,
      })
    })
  })
  return { richText: runs }
}

type Align = {
  h?: 'left' | 'center' | 'right'
  v?: 'top' | 'middle' | 'bottom'
  indent?: number
  wrap?: boolean
}

function setAlignment(cell: Cell, a: Align = {}) {
  cell.alignment = {
    vertical: a.v ?? 'middle',
    horizontal: a.h ?? 'left',
    wrapText: a.wrap ?? true,
    indent: a.indent ?? 0,
  }
}

function setRich(cell: Cell, paras: Para[], align: Align = {}) {
  cell.value = richValue(paras)
  setAlignment(cell, { v: 'top', indent: 1, ...align })
}

function paint(cell: Cell, hex: string) {
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } }
}

function edge(color: string, style: BorderStyle = 'thin') {
  return { style, color: { argb: argb(color) } }
}

function boxBorder(cell: Cell, color: string, style: BorderStyle = 'thin') {
  const e = edge(color, style)
  cell.border = { top: e, left: e, bottom: e, right: e }
}

/** 위쪽 테두리만 굵게(월 경계선) 할 수 있는 박스 테두리 */
function gridBorder(cell: Cell, color: string, top?: { color: string; style: BorderStyle }) {
  const e = edge(color, 'thin')
  cell.border = {
    top: top ? edge(top.color, top.style) : e,
    left: e,
    bottom: e,
    right: e,
  }
}

function styleRegion(
  ws: Worksheet,
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  opts: { fill?: string; border?: string; borderStyle?: BorderStyle },
) {
  for (let r = r1; r <= r2; r += 1) {
    for (let c = c1; c <= c2; c += 1) {
      const cell = ws.getCell(r, c)
      if (opts.fill) paint(cell, opts.fill)
      if (opts.border) boxBorder(cell, opts.border, opts.borderStyle ?? 'thin')
    }
  }
}

type MergedRichOpts = {
  fill?: string
  border?: string
  borderStyle?: BorderStyle
  h?: Align['h']
  v?: Align['v']
  indent?: number
}

/** 병합 + 리치 텍스트 셀 */
function mergedRich(
  ws: Worksheet,
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  paras: Para[],
  opts: MergedRichOpts = {},
): Cell {
  if (r2 > r1 || c2 > c1) ws.mergeCells(r1, c1, r2, c2)
  const cell = ws.getCell(r1, c1)
  setRich(cell, paras, { h: opts.h, v: opts.v ?? 'middle', indent: opts.indent ?? 1 })
  if (opts.fill || opts.border) {
    styleRegion(ws, r1, c1, r2, c2, { fill: opts.fill, border: opts.border, borderStyle: opts.borderStyle })
  }
  return cell
}

/** 병합 + 일반 문자열 셀 */
function mergedText(
  ws: Worksheet,
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  text: string,
  opts: MergedRichOpts & { size?: number; color?: string; bold?: boolean; italic?: boolean } = {},
): Cell {
  if (r2 > r1 || c2 > c1) ws.mergeCells(r1, c1, r2, c2)
  const cell = ws.getCell(r1, c1)
  cell.value = text
  cell.font = {
    name: FONT,
    size: opts.size ?? 9,
    bold: Boolean(opts.bold),
    italic: Boolean(opts.italic),
    color: { argb: argb(opts.color ?? C.slate700) },
  }
  setAlignment(cell, { h: opts.h ?? 'left', v: opts.v ?? 'middle', indent: opts.indent ?? 1 })
  if (opts.fill || opts.border) {
    styleRegion(ws, r1, c1, r2, c2, { fill: opts.fill, border: opts.border, borderStyle: opts.borderStyle })
  }
  return cell
}

function setWidths(ws: Worksheet, widths: number[]) {
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w
  })
}

function compactDate(dateKey: string): string {
  const [, mm, dd] = dateKey.split('-')
  return `${Number(mm)}/${Number(dd)}`
}

function weekMonthIndex(plan: TrainingPlan, weekIndex: number): number {
  const m = plan.months.find((month) => weekIndex >= month.startWeek && weekIndex <= month.endWeek)
  return m?.index ?? 1
}

function hrSourceTextOf(plan: TrainingPlan): string {
  if (plan.hr.hrMaxSource === 'input') return '최대심박수 직접 입력'
  if (plan.hr.hrMaxSource === 'age') return `나이 ${plan.input.age}세 추정 (208 − 0.7×나이)`
  return '기본값 175 (나이·최대심박수 미입력)'
}

/* ------------------------------------------------------------------ */
/*  시트 1 · 요약                                                       */
/* ------------------------------------------------------------------ */

const SUMMARY_W = [20, 15, 15, 13, 13, 13, 16, 14]

type KpiCard = { span: number; label: string; value: string; sub: string }

function kpiCards(
  ws: Worksheet,
  r: number,
  cards: KpiCard[],
  widths: number[],
): number {
  let col = 1
  let maxHeight = 0
  for (const card of cards) {
    const c1 = col
    const c2 = col + card.span - 1
    const w = widths.slice(c1 - 1, c2).reduce((a, b) => a + b, 0)
    const paras: Para[] = [
      [run(card.label, 8.5, C.blue700, { bold: true })],
      [run(card.value, 13, C.slate900, { bold: true })],
      [run(card.sub, 8, C.slate500)],
    ]
    mergedRich(ws, r, c1, r + 1, c2, paras, { fill: C.blue50, border: C.blue200, v: 'middle', indent: 1 })
    maxHeight = Math.max(maxHeight, estimateParasHeight(paras, w, 8))
    col = c2 + 1
  }
  const top = Math.max(20, Math.min(34, Math.round(maxHeight * 0.45)))
  ws.getRow(r).height = top
  ws.getRow(r + 1).height = Math.min(72, Math.max(24, maxHeight - top))
  return r + 2
}

function sectionHeader(ws: Worksheet, r: number, title: string, lastCol = 8): number {
  mergedRich(ws, r, 1, r, lastCol, [[run(title, 10.5, C.blue900, { bold: true })]], {
    fill: C.blue100,
    border: C.blue200,
    indent: 1,
  })
  ws.getRow(r).height = 24
  return r + 1
}

function buildSummarySheet(ws: Worksheet, plan: TrainingPlan) {
  setWidths(ws, SUMMARY_W)
  const TOTAL_W = SUMMARY_W.reduce((a, b) => a + b, 0)
  const input = plan.input
  const w = plan.weight
  const v = plan.vdot
  const dur = PLANNER_DURATIONS[input.duration]
  const first = plan.weeks[0].startDate
  const last = plan.weeks[plan.weeks.length - 1].endDate
  const name = input.athleteName?.trim() || '크루원'
  const gapMode = v.currentVdot != null && Math.abs(v.endVdot - v.startVdot) > 0.05
  let r = 1

  /* ── 타이틀 블루 배너 ─────────────────────────────────────── */
  ws.mergeCells(1, 1, 3, 8)
  styleRegion(ws, 1, 1, 3, 8, { fill: C.blue700 })
  setRich(
    ws.getCell(1, 1),
    [
      [run('CrewOne 맞춤 훈련 스케줄', 22, C.white, { bold: true })],
      [
        run(`${name} · ${plan.goal.label} ${plan.goal.timeLabel}`, 12, C.blue100, { bold: true }),
        run(`   평균 ${plan.goal.paceLabel}`, 10, C.blue200, { bold: true }),
      ],
      [
        run(`${dur.label} · ${plan.weeksCount}주 · ${first} ~ ${last}`, 9.5, C.blue100),
        run('     |     CrewOne 트레이닝 랩 · 크루원 맞춤 훈련', 9, C.blue200),
      ],
    ],
    { v: 'middle', indent: 2 },
  )
  ws.getRow(1).height = 34
  ws.getRow(2).height = 24
  ws.getRow(3).height = 20
  r = 4
  ws.getRow(r).height = 6
  r += 1

  /* ── ① 회원 · 목표 · 갭 · 기간 ─────────────────────────────── */
  r = sectionHeader(ws, r, '① 회원 · 목표 · 갭 · 기간')

  const currentLabel =
    v.currentVdot != null && input.currentSeconds != null && input.currentDistance
      ? `${plan.input.currentDistance === 'half' ? '하프' : plan.input.currentDistance === 'full' ? '풀' : plan.input.currentDistance === '10k' ? '10km' : '5km'} ${formatRaceTime(Number(input.currentSeconds))}`
      : '미입력'
  const gapText =
    v.currentVdot != null
      ? `갭 ${v.gap != null && v.gap > 0 ? `+${v.gap.toFixed(1)}` : (v.gap?.toFixed(1) ?? '-')} · ${
          v.shortfall > 0 ? `기간 내 상한 +${v.achievableGain.toFixed(1)}` : `도달 가능 (+${v.achievableGain.toFixed(1)})`
        }`
      : '목표 기록 기준 페이스로 처방'

  r = kpiCards(
    ws,
    r,
    [
      {
        span: 2,
        label: '회원 · 목표',
        value: `${name} · ${plan.goal.label} ${plan.goal.timeLabel}`,
        sub: `평균 ${plan.goal.paceLabel} · 목표 지수 ${v.goalVdot.toFixed(1)} (${v.goalLevel})`,
      },
      {
        span: 2,
        label: '현재 기록 · 갭',
        value: v.currentVdot != null ? `현재 ${v.currentVdot.toFixed(1)} → 목표 ${v.goalVdot.toFixed(1)}` : '현재 기록 미입력',
        sub: gapText,
      },
      {
        span: 2,
        label: '훈련 기간',
        value: `${dur.label} · ${plan.weeksCount}주`,
        sub: `${first} ~ ${last}`,
      },
      {
        span: 2,
        label: '체중 계획',
        value:
          w.recommendedLossKg > 0
            ? `−${w.recommendedLossKg}kg → ${w.targetKg}kg`
            : w.status === 'underweight'
              ? `유지 (저체중)`
              : `유지 (${w.currentKg}kg)`,
        sub:
          w.recommendedLossKg > 0
            ? `현재 ${w.currentKg}kg · 주당 ${w.weeklyRateKg}kg · BMI ${w.bmi.toFixed(1)}`
            : `현재 ${w.currentKg}kg · 감량 불필요 · BMI ${w.bmi.toFixed(1)}`,
      },
    ],
    SUMMARY_W,
  )

  const infoText = `목표 ${plan.goal.label} ${plan.goal.timeLabel} (평균 ${plan.goal.paceLabel}) · 현재 기록 ${currentLabel}${
    v.currentVdot != null ? ` (VDOT ${v.currentVdot.toFixed(1)})` : ''
  } · 주당 ${input.daysPerWeek}일 (포인트 ${input.pointDays.join('·')}) · 키 ${input.heightCm}cm · 체중 ${input.weightKg}kg · ${
    input.gender === 'male' ? '남' : '여'
  }${input.age ? ` · ${input.age}세` : ''}`
  const infoCell = mergedText(ws, r, 1, r, 8, infoText, {
    size: 9,
    color: C.slate700,
    fill: C.white,
    border: C.blue200,
  })
  infoCell.alignment = { ...infoCell.alignment, wrapText: true }
  ws.getRow(r).height = estimateTextHeight(infoText, TOTAL_W, 9)
  r += 1

  for (const warn of plan.warnings) {
    const fill = warn.level === 'danger' ? C.rose50 : warn.level === 'warn' ? C.amber50 : C.blue50
    const ink = warn.level === 'danger' ? C.rose700 : warn.level === 'warn' ? C.amber700 : C.blue700
    const prefix = warn.level === 'info' ? 'ℹ ' : '⚠ '
    const paras: Para[] = [[run(`${prefix}${warn.text}`, 9.5, ink, { bold: true })]]
    mergedRich(ws, r, 1, r, 8, paras, { fill, border: C.blue200, indent: 1 })
    ws.getRow(r).height = estimateParasHeight(paras, TOTAL_W, 8)
    r += 1
  }
  ws.getRow(r).height = 6
  r += 1

  /* ── ② 추천 감량 · 컨디션 분석 ─────────────────────────────── */
  r = sectionHeader(ws, r, '② 추천 감량 · 컨디션 분석')
  r = kpiCards(
    ws,
    r,
    [
      { span: 2, label: 'BMI', value: w.bmi.toFixed(1), sub: `${w.bmiLabel} · 현재 ${w.currentKg}kg` },
      {
        span: 2,
        label: '러너 적정 체중',
        value: `${w.band.lowKg}~${w.band.highKg}kg`,
        sub: `BMI ${w.band.lowBmi}~${w.band.highBmi}`,
      },
      {
        span: 2,
        label: '권장 감량',
        value: w.recommendedLossKg > 0 ? `−${w.recommendedLossKg}kg` : '0kg',
        sub: `목표 ${w.targetKg}kg`,
      },
      {
        span: 2,
        label: '주당 감량',
        value: w.recommendedLossKg > 0 ? `${w.weeklyRateKg}kg/주` : '0kg/주',
        sub: `안전 상한 ${w.maxSafeWeeklyRateKg}kg/주`,
      },
    ],
    SUMMARY_W,
  )

  const statusFill =
    w.status === 'loss' ? C.green100 : w.status === 'underweight' ? C.red100 : w.status === 'hold' ? C.amber100 : C.blue100
  const statusInk =
    w.status === 'loss' ? C.green700 : w.status === 'underweight' ? C.red700 : w.status === 'hold' ? C.amber700 : C.blue700
  mergedRich(ws, r, 1, r, 8, [[run(w.statusLabel, 10, statusInk, { bold: true })]], {
    fill: statusFill,
    border: C.blue200,
  })
  ws.getRow(r).height = 24
  r += 1

  const gainParas: Para[] = [[run(w.paceGainNote, 9, C.slate700)]]
  mergedRich(ws, r, 1, r, 8, gainParas, { fill: C.white, border: C.blue200 })
  ws.getRow(r).height = estimateParasHeight(gainParas, TOTAL_W, 6)
  r += 1

  const safeParas: Para[] = [[run(w.safeRateNote, 8.5, C.slate500)]]
  mergedRich(ws, r, 1, r, 8, safeParas, { fill: C.white, border: C.blue200 })
  ws.getRow(r).height = estimateParasHeight(safeParas, TOTAL_W, 6)
  r += 1

  if (w.rationale.length > 0) {
    const ratParas: Para[] = w.rationale.map((line) => [run(`· ${line}`, 8.5, C.slate600)])
    mergedRich(ws, r, 1, r, 8, ratParas, { fill: C.white, border: C.blue200, v: 'top' })
    ws.getRow(r).height = estimateParasHeight(ratParas, TOTAL_W, 6)
    r += 1
  }
  for (const text of w.warnings) {
    const paras: Para[] = [[run(`· ${text}`, 8.5, C.amber700, { bold: true })]]
    mergedRich(ws, r, 1, r, 8, paras, { fill: C.amber50, border: C.amber200 })
    ws.getRow(r).height = estimateParasHeight(paras, TOTAL_W, 6)
    r += 1
  }

  if (w.monthlyMilestones.length > 0) {
    mergedRich(ws, r, 1, r, 8, [[run('월별 권장 체중 마일스톤', 9.5, C.blue700, { bold: true })]], {
      fill: C.white,
      border: C.blue200,
    })
    ws.getRow(r).height = 20
    r += 1
    const headCell = ws.getCell(r, 1)
    headCell.value = '개월차'
    headCell.font = { name: FONT, size: 9, bold: true, color: { argb: argb(C.blue900) } }
    setAlignment(headCell, { h: 'center' })
    paint(headCell, C.blue100)
    boxBorder(headCell, C.blue200)
    w.monthlyMilestones.forEach((m, i) => {
      const cell = ws.getCell(r, 2 + i)
      cell.value = `${m.month}개월차\n${m.endWeek}주말`
      cell.font = { name: FONT, size: 8.5, bold: true, color: { argb: argb(C.blue900) } }
      setAlignment(cell, { h: 'center' })
      paint(cell, C.blue100)
      boxBorder(cell, C.blue200)
    })
    for (let c = 2 + w.monthlyMilestones.length; c <= 8; c += 1) {
      paint(ws.getCell(r, c), C.white)
      boxBorder(ws.getCell(r, c), C.blue200)
    }
    ws.getRow(r).height = 30
    r += 1
    const valLabel = ws.getCell(r, 1)
    valLabel.value = '권장 체중'
    valLabel.font = { name: FONT, size: 9, bold: true, color: { argb: argb(C.blue900) } }
    setAlignment(valLabel, { h: 'center' })
    paint(valLabel, C.blue50)
    boxBorder(valLabel, C.blue200)
    w.monthlyMilestones.forEach((m, i) => {
      const cell = ws.getCell(r, 2 + i)
      cell.value = `${m.weightKg}kg`
      cell.font = { name: FONT, size: 11, bold: true, color: { argb: argb(C.slate900) } }
      setAlignment(cell, { h: 'center' })
      paint(cell, C.blue50)
      boxBorder(cell, C.blue200)
    })
    for (let c = 2 + w.monthlyMilestones.length; c <= 8; c += 1) {
      paint(ws.getCell(r, c), C.white)
      boxBorder(ws.getCell(r, c), C.blue200)
    }
    ws.getRow(r).height = 24
    r += 1
  }
  ws.getRow(r).height = 6
  r += 1

  /* ── ③ 트레이닝 랩 페이스 · 랩타임 ─────────────────────────── */
  r = sectionHeader(ws, r, '③ 트레이닝 랩 페이스 · 랩타임 (E · M · T · I · R)')
  const hintParas: Para[] = [
    [
      run(
        gapMode
          ? `주차별 지수 ${v.startVdot.toFixed(1)} → ${v.endVdot.toFixed(1)} · 주차가 진행될수록 페이스가 빨라집니다 (주차별 페이스는 「일간 상세」 페이스 열 참고)`
          : `${plan.goal.label} ${plan.goal.timeLabel} 기준 · 지수 ${v.goalVdot.toFixed(1)} (${v.goalLevel})`,
        8.5,
        C.slate500,
      ),
    ],
  ]
  mergedRich(ws, r, 1, r, 8, hintParas, { fill: C.white, border: C.blue200 })
  ws.getRow(r).height = estimateParasHeight(hintParas, TOTAL_W, 6)
  r += 1

  const goalTable = buildPaceTable(v.goalResult, plan.hr.zones)
  const startTable = buildPaceTable(v.startResult, plan.hr.zones)

  // 헤더: [구간, 목표 페이스, (시작 페이스), 400m, 1,000m, 2,000m, 심박 목표]
  const paceCols: Array<{ label: string; c1: number; c2: number }> = gapMode
    ? [
        { label: '구간', c1: 1, c2: 1 },
        { label: '목표 페이스', c1: 2, c2: 2 },
        { label: '시작 페이스', c1: 3, c2: 3 },
        { label: '400m', c1: 4, c2: 4 },
        { label: '1,000m', c1: 5, c2: 5 },
        { label: '2,000m', c1: 6, c2: 6 },
        { label: '심박 목표', c1: 7, c2: 8 },
      ]
    : [
        { label: '구간', c1: 1, c2: 1 },
        { label: '목표 페이스', c1: 2, c2: 2 },
        { label: '400m', c1: 3, c2: 3 },
        { label: '1,000m', c1: 4, c2: 4 },
        { label: '2,000m', c1: 5, c2: 5 },
        { label: '심박 목표', c1: 6, c2: 8 },
      ]
  for (const col of paceCols) {
    if (col.c2 > col.c1) ws.mergeCells(r, col.c1, r, col.c2)
    const cell = ws.getCell(r, col.c1)
    cell.value = col.label
    cell.font = { name: FONT, size: 9.5, bold: true, color: { argb: argb(C.white) } }
    setAlignment(cell, { h: 'center', v: 'middle' })
    for (let c = col.c1; c <= col.c2; c += 1) {
      paint(ws.getCell(r, c), C.blue600)
      boxBorder(ws.getCell(r, c), C.white)
    }
  }
  ws.getRow(r).height = 22
  r += 1

  goalTable.forEach((row, i) => {
    const stripe = i % 2 === 1 ? C.slate50 : C.white
    const aCell = ws.getCell(r, 1)
    setRich(
      aCell,
      [[run(row.key, 12, C.blue700, { bold: true }), run(` ${row.name}`, 9.5, C.slate800, { bold: true })], [run(row.purpose, 8, C.slate500)]],
      { h: 'left', v: 'middle', indent: 1 },
    )
    paint(aCell, C.blue50)
    boxBorder(aCell, C.blue200)

    const rangeCell = ws.getCell(r, 2)
    rangeCell.value = row.rangeLabel
    rangeCell.font = { name: FONT, size: 9.5, bold: true, color: { argb: argb(C.slate900) } }
    setAlignment(rangeCell, { h: 'center' })
    paint(rangeCell, stripe)
    boxBorder(rangeCell, C.blue200)

    const lapCells: Array<[number, string]> = gapMode
      ? [
          [3, startTable[i].rangeLabel],
          [4, row.lap400.replace('400m ', '')],
          [5, row.lap1000.replace('1km ', '')],
          [6, row.lap2000.replace('2km ', '')],
        ]
      : [
          [3, row.lap400.replace('400m ', '')],
          [4, row.lap1000.replace('1km ', '')],
          [5, row.lap2000.replace('2km ', '')],
        ]
    for (const [c, text] of lapCells) {
      const cell = ws.getCell(r, c)
      cell.value = text
      cell.font = { name: FONT, size: 9, bold: false, color: { argb: argb(c === 3 && gapMode ? C.slate500 : C.slate700) } }
      setAlignment(cell, { h: 'center' })
      paint(cell, stripe)
      boxBorder(cell, C.blue200)
    }
    const hrC1 = gapMode ? 7 : 6
    ws.mergeCells(r, hrC1, r, 8)
    const hrCell = ws.getCell(r, hrC1)
    hrCell.value = row.hrLabel
    hrCell.font = { name: FONT, size: 9, bold: true, color: { argb: argb(C.rose700) } }
    setAlignment(hrCell, { h: 'center' })
    for (let c = hrC1; c <= 8; c += 1) {
      paint(ws.getCell(r, c), stripe)
      boxBorder(ws.getCell(r, c), C.blue200)
    }
    const aParas: Para[] = [
      [run(row.key, 12, C.blue700, { bold: true }), run(` ${row.name}`, 9.5, C.slate800, { bold: true })],
      [run(row.purpose, 8, C.slate500)],
    ]
    ws.getRow(r).height = Math.max(
      30,
      estimateParasHeight(aParas, SUMMARY_W[0], 8),
      estimateTextHeight(row.hrLabel, SUMMARY_W.slice(hrC1 - 1).reduce((a, b) => a + b, 0), 9),
    )
    r += 1
  })
  ws.getRow(r).height = 6
  r += 1

  /* ── ④ 심박 7구간 · LT1 / LT2 ─────────────────────────────── */
  r = sectionHeader(ws, r, '④ 심박 7구간 · LT1 / LT2')
  const hrHintParas: Para[] = [
    [run(`최대심박수 ${plan.hr.hrMax} bpm · ${hrSourceTextOf(plan)} · Z1~VO₂max 7구간`, 8.5, C.slate500)],
  ]
  mergedRich(ws, r, 1, r, 8, hrHintParas, { fill: C.white, border: C.blue200 })
  ws.getRow(r).height = 20
  r += 1

  const hrCols: Array<{ label: string; c1: number; c2: number }> = [
    { label: '구간', c1: 1, c2: 1 },
    { label: '심박 (bpm)', c1: 2, c2: 2 },
    { label: '최대심박 비율', c1: 3, c2: 3 },
    { label: '연동 페이스', c1: 4, c2: 4 },
    { label: '강도 활용', c1: 5, c2: 8 },
  ]
  for (const col of hrCols) {
    if (col.c2 > col.c1) ws.mergeCells(r, col.c1, r, col.c2)
    const cell = ws.getCell(r, col.c1)
    cell.value = col.label
    cell.font = { name: FONT, size: 9.5, bold: true, color: { argb: argb(C.white) } }
    setAlignment(cell, { h: 'center', v: 'middle' })
    for (let c = col.c1; c <= col.c2; c += 1) {
      paint(ws.getCell(r, c), C.blue600)
      boxBorder(ws.getCell(r, c), C.white)
    }
  }
  ws.getRow(r).height = 22
  r += 1

  for (const z of plan.hr.zones) {
    const stripe = C.white
    const nameCell = ws.getCell(r, 1)
    nameCell.value = z.name
    nameCell.font = { name: FONT, size: 9, bold: true, color: { argb: argb(C.white) } }
    setAlignment(nameCell, { h: 'left', indent: 1 })
    paint(nameCell, z.color.replace('#', ''))
    boxBorder(nameCell, C.white)

    const bpmCell = ws.getCell(r, 2)
    bpmCell.value = `${z.low}~${z.high} bpm`
    bpmCell.font = { name: FONT, size: 9.5, bold: true, color: { argb: argb(C.slate900) } }
    setAlignment(bpmCell, { h: 'center' })
    paint(bpmCell, stripe)
    boxBorder(bpmCell, C.blue200)

    const pctCell = ws.getCell(r, 3)
    pctCell.value = `${z.loPct}~${z.hiPct}%`
    pctCell.font = { name: FONT, size: 9, color: { argb: argb(C.slate600) } }
    setAlignment(pctCell, { h: 'center' })
    paint(pctCell, stripe)
    boxBorder(pctCell, C.blue200)

    const paceCell = ws.getCell(r, 4)
    paceCell.value = `${z.paceKey} · ${z.paceName}`
    paceCell.font = { name: FONT, size: 9, color: { argb: argb(C.slate700) } }
    setAlignment(paceCell, { h: 'center' })
    paint(paceCell, stripe)
    boxBorder(paceCell, C.blue200)

    ws.mergeCells(r, 5, r, 8)
    const estCell = ws.getCell(r, 5)
    estCell.value = z.estimateLabel
    estCell.font = { name: FONT, size: 9, color: { argb: argb(C.slate600) } }
    setAlignment(estCell, { h: 'left', indent: 1 })
    for (let c = 5; c <= 8; c += 1) {
      paint(ws.getCell(r, c), stripe)
      boxBorder(ws.getCell(r, c), C.blue200)
    }
    ws.getRow(r).height = 20
    r += 1
  }

  const lt = plan.hr.lt
  const ltRows: Array<[string, string]> = [
    [
      `LT1 (유산소 역치 · 75~82%)   —   ${lt.lt1.low}~${lt.lt1.high} bpm`,
      '· 이 강도 아래(Z2)에서 긴 거리를 편하게 소화합니다.',
    ],
    [
      `LT2 (젖산 역치 · 88~92%)   —   ${lt.lt2.low}~${lt.lt2.high} bpm`,
      '· 템포·역치 훈련(T 페이스)의 목표 구간입니다.',
    ],
  ]
  for (const [head, desc] of ltRows) {
    mergedRich(
      ws,
      r,
      1,
      r,
      8,
      [[run(head, 9.5, C.blue900, { bold: true }), run(`   ${desc}`, 9, C.slate700)]],
      { fill: C.blue50, border: C.blue200 },
    )
    ws.getRow(r).height = 22
    r += 1
  }
  mergedRich(ws, r, 1, r, 8, [[run('※ 최대심박수 비율 기반 추정치로, 개인별 역치 측정 결과가 아닙니다.', 8, C.slate400)]], {
    fill: C.white,
    border: C.blue200,
  })
  ws.getRow(r).height = 18
  r += 1
  ws.getRow(r).height = 6
  r += 1

  /* ── ⑤ 월간 요약 ─────────────────────────────────────────── */
  r = sectionHeader(ws, r, '⑤ 월간 요약')
  const monthCols: Array<{ label: string; c1: number; c2: number }> = [
    { label: '월차', c1: 1, c2: 1 },
    { label: '기간', c1: 2, c2: 2 },
    { label: '단계', c1: 3, c2: 3 },
    { label: '평균 주간 거리', c1: 4, c2: 4 },
    { label: '피크 주간 거리', c1: 5, c2: 5 },
    { label: '월말 권장 체중', c1: 6, c2: 6 },
    { label: '핵심 포인트 · 주요 훈련', c1: 7, c2: 8 },
  ]
  for (const col of monthCols) {
    if (col.c2 > col.c1) ws.mergeCells(r, col.c1, r, col.c2)
    const cell = ws.getCell(r, col.c1)
    cell.value = col.label
    cell.font = { name: FONT, size: 9.5, bold: true, color: { argb: argb(C.white) } }
    setAlignment(cell, { h: 'center', v: 'middle' })
    for (let c = col.c1; c <= col.c2; c += 1) {
      paint(ws.getCell(r, c), C.blue600)
      boxBorder(ws.getCell(r, c), C.white)
    }
  }
  ws.getRow(r).height = 22
  r += 1

  plan.months.forEach((m, i) => {
    const stripe = i % 2 === 1 ? C.slate50 : C.white
    const aCell = ws.getCell(r, 1)
    setRich(
      aCell,
      [[run(`${m.index}개월차`, 10.5, C.slate900, { bold: true })], [run(`${m.startWeek}~${m.endWeek}주`, 8, C.slate500)]],
      { h: 'left', v: 'middle', indent: 1 },
    )
    paint(aCell, C.blue50)
    boxBorder(aCell, C.blue200)

    const periodCell = ws.getCell(r, 2)
    periodCell.value = `${m.startDate}\n~ ${m.endDate}`
    periodCell.font = { name: FONT, size: 8.5, color: { argb: argb(C.slate600) } }
    setAlignment(periodCell, { h: 'center' })
    paint(periodCell, stripe)
    boxBorder(periodCell, C.blue200)

    const phaseCell = ws.getCell(r, 3)
    phaseCell.value = m.phaseNames.join(' → ')
    phaseCell.font = { name: FONT, size: 8.5, bold: true, color: { argb: argb(C.slate700) } }
    setAlignment(phaseCell, { h: 'center' })
    paint(phaseCell, stripe)
    boxBorder(phaseCell, C.blue200)

    const nums: Array<[number, string, string]> = [
      [4, `${m.avgWeeklyKm}km`, C.slate800],
      [5, `${m.peakWeeklyKm}km`, C.slate800],
      [6, `${m.weightMilestoneKg}kg`, C.blue700],
    ]
    for (const [c, text, ink] of nums) {
      const cell = ws.getCell(r, c)
      cell.value = text
      cell.font = { name: FONT, size: 9.5, bold: true, color: { argb: argb(ink) } }
      setAlignment(cell, { h: 'center' })
      paint(cell, stripe)
      boxBorder(cell, C.blue200)
    }

    const focusParas: Para[] = [
      [run(m.focus, 9, C.slate800, { bold: true })],
      ...m.keySessions.map((k) => [run(`· ${k}`, 8, C.slate600)] as Para),
    ]
    ws.mergeCells(r, 7, r, 8)
    const focusCell = ws.getCell(r, 7)
    setRich(focusCell, focusParas, { h: 'left', v: 'top', indent: 1 })
    for (let c = 7; c <= 8; c += 1) {
      paint(ws.getCell(r, c), stripe)
      boxBorder(ws.getCell(r, c), C.blue200)
    }
    ws.getRow(r).height = Math.max(
      34,
      estimateTextHeight(periodCell.value as string, SUMMARY_W[1], 8.5),
      estimateParasHeight(focusParas, SUMMARY_W[6] + SUMMARY_W[7], 8),
    )
    r += 1
  })
  ws.getRow(r).height = 6
  r += 1

  /* ── ⑥ 코칭 원칙 (엑셀 62개 분석) ──────────────────────────── */
  r = sectionHeader(ws, r, '⑥ 코칭 원칙 — 엑셀 62개 분석 근거')
  const srcParas: Para[] = [
    [
      run(
        `시리즈 ${plan.sourceTotals.seriesCount}개 · 파일 ${plan.sourceTotals.files}개 · 고유 내용 ${plan.sourceTotals.uniqueContents}개 · 완전 중복 ${plan.sourceTotals.exactDuplicatePairs}쌍 · 변형 ${plan.sourceTotals.variantWeeks}개 주차`,
        8.5,
        C.slate500,
      ),
    ],
  ]
  mergedRich(ws, r, 1, r, 8, srcParas, { fill: C.white, border: C.blue200 })
  ws.getRow(r).height = 20
  r += 1

  const leftW = SUMMARY_W.slice(0, 4).reduce((a, b) => a + b, 0)
  const rightW = SUMMARY_W.slice(4, 8).reduce((a, b) => a + b, 0)
  for (let i = 0; i < plan.principles.length; i += 2) {
    const slots: Array<{ c1: number; c2: number; width: number; rule: (typeof plan.principles)[number] | undefined }> = [
      { c1: 1, c2: 4, width: leftW, rule: plan.principles[i] },
      { c1: 5, c2: 8, width: rightW, rule: plan.principles[i + 1] },
    ]
    let h = 22
    for (const slot of slots) {
      if (!slot.rule) continue
      const paras: Para[] = [
        [run(slot.rule.title, 9, C.slate900, { bold: true })],
        [run(slot.rule.detail, 8, C.slate600)],
        [run(`출처: ${slot.rule.source}`, 7.5, C.slate400, { italic: true })],
      ]
      mergedRich(ws, r, slot.c1, r, slot.c2, paras, { fill: C.white, border: C.blue200, v: 'top' })
      h = Math.max(h, estimateParasHeight(paras, slot.width, 8))
    }
    ws.getRow(r).height = h
    r += 1
  }

  const footParas: Para[] = [
    [
      run(
        '※ 이 스케줄은 엑셀 훈련 데이터의 패턴과 CrewOne 트레이닝 랩 계산 로직을 바탕으로 자동 생성한 참고안입니다. 통증·질환이 있으면 전문가와 상담하세요.',
        8,
        C.slate400,
      ),
    ],
  ]
  mergedRich(ws, r, 1, r, 8, footParas, { fill: C.white, border: C.blue200 })
  ws.getRow(r).height = estimateParasHeight(footParas, TOTAL_W, 8)

  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: { left: 0.35, right: 0.35, top: 0.45, bottom: 0.45, header: 0.15, footer: 0.2 },
  }
  ws.headerFooter = { oddFooter: '&CCrewOne 맞춤 훈련 스케줄 · 요약 · &P / &N' }
}

/* ------------------------------------------------------------------ */
/*  시트 2 · 주간 스케줄 표 (월~일 달력형)                                 */
/* ------------------------------------------------------------------ */

const WEEKLY_W = [13, 14, 22, 22, 22, 22, 22, 22, 22]
const DAY_COL_WIDTH = WEEKLY_W[2]

function dayCellParas(day: PlannerDay): Para[] {
  const st = KIND_STYLE[day.kind]
  const paras: Para[] = []

  const head: Para = [
    run(`${compactDate(day.date)} ${day.weekday}`, 8.5, st.ink, { bold: true }),
    run(`  ${day.kindLabel}`, 8.5, st.ink, { bold: true }),
  ]
  if (day.isRace) head.push(run('  ★ RACE DAY', 8, C.red700, { bold: true }))
  else if (day.isKey) head.push(run('  ★ 포인트', 8, C.amber700, { bold: true }))
  paras.push(head)

  paras.push([run(day.title, 9.5, day.kind === 'rest' ? C.slate500 : C.slate900, { bold: true })])

  if (day.kind !== 'rest') {
    const parts = [formatKm(day.distanceKm)]
    if (day.durationMin) parts.push(formatDurationLabel(day.durationMin))
    paras.push([run(parts.join(' · '), 8.5, st.ink, { bold: true })])
  }
  for (const m of day.main) paras.push([run(`· ${m}`, 8, C.slate700)])
  if (day.kind !== 'rest' && day.paceText) paras.push([run(`페이스  ${day.paceText}`, 7.5, C.blue700, { bold: true })])
  if (day.kind !== 'rest' && day.hrText) paras.push([run(`심박  ${day.hrText}`, 7.5, C.rose700, { bold: true })])
  if (day.strength) paras.push([run(`＋ 보강  ${day.strength}`, 7.5, C.purple700, { bold: true })])
  if (day.note) paras.push([run(`※ ${day.note}`, 7.5, C.slate500, { italic: true })])

  return paras
}

function buildWeeklySheet(ws: Worksheet, plan: TrainingPlan) {
  setWidths(ws, WEEKLY_W)
  const input = plan.input
  const w = plan.weight
  const v = plan.vdot
  const dur = PLANNER_DURATIONS[input.duration]
  const first = plan.weeks[0].startDate
  const last = plan.weeks[plan.weeks.length - 1].endDate
  const name = input.athleteName?.trim() || '크루원'
  const weekdays = ['월', '화', '수', '목', '금', '토', '일']

  ws.views = [{ state: 'frozen', ySplit: 5, xSplit: 2, showGridLines: false }]

  /* ── 1행: 타이틀 배너 ─────────────────────────────────────── */
  mergedRich(
    ws,
    1,
    1,
    1,
    9,
    [
      [
        run('CrewOne 주간 스케줄 표', 18, C.white, { bold: true }),
        run(`     ${name} · ${plan.goal.label} ${plan.goal.timeLabel} (${plan.goal.paceLabel})`, 11, C.blue100, { bold: true }),
      ],
    ],
    { fill: C.blue700, h: 'left', v: 'middle', indent: 1 },
  )
  ws.getRow(1).height = 36

  /* ── 2행: 부제 (기간·체중·지수) ─────────────────────────────── */
  mergedRich(
    ws,
    2,
    1,
    2,
    9,
    [
      [
        run(
          `${dur.label} · ${plan.weeksCount}주 · ${first} ~ ${last}  ·  체중 ${input.weightKg}kg → ${w.targetKg}kg  ·  지수 ${v.startVdot.toFixed(1)} → ${v.endVdot.toFixed(1)}  ·  주당 ${input.daysPerWeek}일 (포인트 ${input.pointDays.join('·')})`,
          9.5,
          C.slate600,
        ),
      ],
    ],
    { fill: C.blue50, border: C.blue200, h: 'left', v: 'middle', indent: 1 },
  )
  ws.getRow(2).height = 22

  /* ── 3행: 색상 범례 ───────────────────────────────────────── */
  const legendHead = ws.getCell(3, 1)
  legendHead.value = '색상 범례'
  legendHead.font = { name: FONT, size: 9.5, bold: true, color: { argb: argb(C.blue900) } }
  setAlignment(legendHead, { h: 'center', v: 'middle' })
  paint(legendHead, C.white)
  boxBorder(legendHead, C.blue200)

  const legend: Array<{ label: string; fill: string; ink: string }> = [
    { label: '휴식', fill: C.slate100, ink: C.slate500 },
    { label: '이지런 · 회복', fill: C.blue100, ink: C.blue700 },
    { label: '포인트 훈련', fill: C.amber100, ink: C.amber700 },
    { label: 'LSD · 장거리', fill: C.green100, ink: C.green700 },
    { label: '＋ 근력 · 보강', fill: C.purple100, ink: C.purple700 },
    { label: '디로딩 주차', fill: C.teal100, ink: C.teal700 },
    { label: '★ RACE DAY', fill: C.red600, ink: C.white },
    { label: '★ = 포인트 훈련', fill: C.white, ink: C.amber700 },
  ]
  legend.forEach((item, i) => {
    const cell = ws.getCell(3, 2 + i)
    cell.value = item.label
    cell.font = { name: FONT, size: 8.5, bold: true, color: { argb: argb(item.ink) } }
    setAlignment(cell, { h: 'center', v: 'middle', wrap: true })
    paint(cell, item.fill)
    boxBorder(cell, C.blue200)
  })
  ws.getRow(3).height = 26

  /* ── 4행: 여백 ────────────────────────────────────────────── */
  mergedText(ws, 4, 1, 4, 9, '', { fill: C.white })
  ws.getRow(4).height = 6

  /* ── 5행: 요일 헤더 ───────────────────────────────────────── */
  const headerLabels = ['주차 / 단계', '주간 거리 · 체중', ...weekdays]
  headerLabels.forEach((label, i) => {
    const cell = ws.getCell(5, 1 + i)
    cell.value = label
    cell.font = { name: FONT, size: 10.5, bold: true, color: { argb: argb(C.white) } }
    setAlignment(cell, { h: 'center', v: 'middle' })
    paint(cell, C.blue600)
    boxBorder(cell, C.white)
  })
  ws.getRow(5).height = 26

  /* ── 6행~: 주차별 달력 행 ──────────────────────────────────── */
  const monthStartWeeks = new Set(plan.months.map((m) => m.startWeek))
  let r = 6

  for (const week of plan.weeks) {
    const startsMonth = monthStartWeeks.has(week.index)
    const topBorder = startsMonth ? { color: C.blue500, style: 'medium' as BorderStyle } : undefined

    if (week.isRaceWeek) {
      const raceDay = week.days.find((d) => d.isRace)
      const text = `★ RACE WEEK — ${week.index}주차 · ${plan.goal.label} 레이스 데이${
        raceDay ? ` ${compactDate(raceDay.date)} (${raceDay.weekday})` : ''
      } · 목표 ${plan.goal.timeLabel} ${plan.goal.paceLabel}`
      mergedRich(ws, r, 1, r, 9, [[run(text, 10.5, C.white, { bold: true })]], {
        fill: C.red600,
        h: 'center',
        v: 'middle',
        indent: 0,
      })
      for (let c = 1; c <= 9; c += 1) boxBorder(ws.getCell(r, c), C.red600)
      ws.getRow(r).height = 24
      r += 1
    }

    /* 주차 메타 셀 A */
    const aParas: Para[] = [
      [run(`${week.index}주차`, 12, week.isDeload ? C.teal700 : C.blue700, { bold: true })],
      [run(`${week.phaseName} ${week.phaseWeek}/${week.phaseWeeks}`, 8.5, C.slate700, { bold: true })],
      [run(`${compactDate(week.startDate)}~${compactDate(week.endDate)}`, 8, C.slate500)],
    ]
    if (week.isDeload) aParas.push([run('디로딩 주차', 8, C.teal700, { bold: true })])
    if (week.isRaceWeek) aParas.push([run('레이스 위크', 8, C.red700, { bold: true })])
    const aCell = ws.getCell(r, 1)
    setRich(aCell, aParas, { h: 'center', v: 'middle', indent: 0 })
    paint(aCell, week.isDeload ? C.teal100 : C.blue50)
    gridBorder(aCell, C.blue200, topBorder)

    /* 주간 거리 · 체중 셀 B */
    const bParas: Para[] = [[run(`주간 ${formatKm(week.totalKm)}`, 11, C.slate900, { bold: true })]]
    if (Math.abs(week.trainingKm - week.totalKm) > 0.5 && week.totalKm - week.trainingKm > 0.5) {
      bParas.push([run(`훈련 ${formatKm(week.trainingKm)}`, 8, C.slate500)])
    }
    bParas.push([run(`체중 ${week.weightKg}kg`, 9, C.slate800, { bold: true })])
    bParas.push([run(`지수 ${week.vdot.toFixed(1)}`, 8, C.slate500)])
    const bCell = ws.getCell(r, 2)
    setRich(bCell, bParas, { h: 'center', v: 'middle', indent: 0 })
    paint(bCell, week.isDeload ? C.teal100 : C.white)
    gridBorder(bCell, C.blue200, topBorder)

    /* 월~일 7칸 */
    let maxHeight = Math.max(
      estimateParasHeight(aParas, WEEKLY_W[0], 8),
      estimateParasHeight(bParas, WEEKLY_W[1], 8),
    )
    week.days.forEach((day, i) => {
      const st = KIND_STYLE[day.kind]
      const paras = dayCellParas(day)
      const cell = ws.getCell(r, 3 + i)
      setRich(cell, paras, { h: 'left', v: 'top', indent: 1 })
      paint(cell, st.fill)
      gridBorder(cell, day.isRace ? C.red200 : C.blue200, topBorder ?? (day.isRace ? { color: C.red200, style: 'thin' } : undefined))
      maxHeight = Math.max(maxHeight, estimateParasHeight(paras, DAY_COL_WIDTH, 8))
    })
    ws.getRow(r).height = Math.min(409, Math.max(56, maxHeight))
    r += 1
  }

  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: '1:5',
    horizontalCentered: true,
    margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.15, footer: 0.2 },
  }
  ws.headerFooter = { oddFooter: '&CCrewOne 맞춤 훈련 주간 스케줄 · &P / &N' }
}

/* ------------------------------------------------------------------ */
/*  시트 3 · 일간 상세                                                  */
/* ------------------------------------------------------------------ */

const DAILY_W = [11, 5, 6.5, 6, 11, 11, 20, 30, 8, 8, 22, 22, 54, 30, 42]
const DAILY_HEADERS = [
  '날짜',
  '요일',
  '개월차',
  '주차',
  '단계',
  '구분',
  '주제',
  '훈련',
  '거리(km)',
  '시간(분)',
  '페이스',
  '심박',
  '메인 내용',
  '보강',
  '코칭 메모',
]

function buildDailySheet(ws: Worksheet, plan: TrainingPlan) {
  setWidths(ws, DAILY_W)
  const input = plan.input
  const dur = PLANNER_DURATIONS[input.duration]
  const first = plan.weeks[0].startDate
  const last = plan.weeks[plan.weeks.length - 1].endDate
  const name = input.athleteName?.trim() || '크루원'

  ws.views = [{ state: 'frozen', ySplit: 2, xSplit: 2, showGridLines: false }]

  /* 1행 타이틀 배너 */
  mergedRich(
    ws,
    1,
    1,
    1,
    15,
    [
      [
        run('일간 상세', 14, C.white, { bold: true }),
        run(`     ${name} · ${plan.goal.label} ${plan.goal.timeLabel} · ${dur.label} ${plan.weeksCount}주 (${first} ~ ${last})`, 10, C.blue100),
        run(`     ·  ${plan.weeks.length * 7}일`, 9, C.blue200),
      ],
    ],
    { fill: C.blue700, h: 'left', v: 'middle', indent: 1 },
  )
  ws.getRow(1).height = 28

  /* 2행 헤더 */
  DAILY_HEADERS.forEach((label, i) => {
    const cell = ws.getCell(2, 1 + i)
    cell.value = label
    cell.font = { name: FONT, size: 9.5, bold: true, color: { argb: argb(C.white) } }
    setAlignment(cell, { h: 'center', v: 'middle' })
    paint(cell, C.blue600)
    boxBorder(cell, C.white)
  })
  ws.getRow(2).height = 26

  let r = 3
  let rowIndex = 0

  for (const week of plan.weeks) {
    const monthIdx = weekMonthIndex(plan, week.index)
    const weekStart = true

    for (const day of week.days) {
      const st = KIND_STYLE[day.kind]
      const stripe = rowIndex % 2 === 1 ? C.slate50 : C.white
      const topBorder = weekStart && day.weekday === '월' ? { color: C.blue500, style: 'medium' as BorderStyle } : undefined
      const mainText = day.main.length > 0 ? day.main.map((m) => `· ${m}`).join('\n') : ''
      const values: Array<string | number | null> = [
        day.date,
        day.weekday,
        monthIdx,
        week.index,
        week.phaseName,
        day.kindLabel,
        week.theme,
        day.title,
        day.kind === 'rest' ? null : day.distanceKm,
        day.durationMin ?? null,
        day.paceText ?? '',
        day.hrText ?? '',
        mainText,
        day.strength ?? '',
        day.note ?? '',
      ]

      values.forEach((val, i) => {
        const c = 1 + i
        const cell = ws.getCell(r, c)
        if (val !== null) cell.value = val
        cell.font = {
          name: FONT,
          size: i === 7 || i === 12 ? 9 : 8.5,
          bold: i === 5 || i === 7 || i === 0,
          color: { argb: argb(i === 12 ? C.slate700 : C.slate800) },
        }
        const centered = i === 0 || i === 1 || i === 2 || i === 3 || i === 5 || i === 8 || i === 9
        setAlignment(cell, { h: centered ? 'center' : 'left', v: 'top', indent: centered ? 0 : 1 })
        paint(cell, i === 5 ? st.fill : stripe)
        gridBorder(cell, C.slate200, topBorder)
      })

      /* 구분 열 강조 */
      const kindCell = ws.getCell(r, 6)
      kindCell.font = { name: FONT, size: 9, bold: true, color: { argb: argb(st.ink) } }

      /* 주차 열: 디로딩 · 레이스 위크 표시 */
      if (week.isDeload || week.isRaceWeek) {
        const wCell = ws.getCell(r, 4)
        paint(wCell, week.isRaceWeek ? C.red100 : C.teal100)
        wCell.font = { name: FONT, size: 8.5, bold: true, color: { argb: argb(week.isRaceWeek ? C.red700 : C.teal700) } }
      }

      /* 숫자 서식 */
      const distCell = ws.getCell(r, 9)
      if (day.kind !== 'rest') distCell.numFmt = '#,##0.#'
      const durCell = ws.getCell(r, 10)
      if (day.durationMin != null) durCell.numFmt = '0'

      /* 행 높이 */
      const heights = [
        estimateTextHeight(week.theme, DAILY_W[6], 8.5),
        estimateTextHeight(day.title, DAILY_W[7], 9),
        estimateTextHeight(day.paceText, DAILY_W[10], 8.5),
        estimateTextHeight(day.hrText, DAILY_W[11], 8.5),
        estimateTextHeight(mainText, DAILY_W[12], 9),
        estimateTextHeight(day.strength, DAILY_W[13], 8.5),
        estimateTextHeight(day.note, DAILY_W[14], 8.5),
      ]
      ws.getRow(r).height = Math.min(409, Math.max(22, Math.max(...heights)))
      r += 1
      rowIndex += 1
    }
  }

  const lastRow = r - 1
  ws.autoFilter = {
    from: { row: 2, column: 1 },
    to: { row: lastRow, column: 15 },
  }

  ws.pageSetup = {
    paperSize: 9,
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: '2:2',
    horizontalCentered: true,
    margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.15, footer: 0.2 },
  }
  ws.headerFooter = { oddFooter: '&CCrewOne 맞춤 훈련 일간 상세 · &P / &N' }
}

/* ------------------------------------------------------------------ */
/*  진입점                                                              */
/* ------------------------------------------------------------------ */

let modulePromise: Promise<ExcelJSModule> | null = null

/** exceljs 는 필요할 때만 동적으로 불러온다(초기 번들 0). */
function loadExcelJS(): Promise<ExcelJSModule> {
  if (!modulePromise) {
    modulePromise = import('exceljs').then((mod) => {
      const m = mod as unknown as { default?: ExcelJSModule } & ExcelJSModule
      return (m.default ?? m) as ExcelJSModule
    })
  }
  return modulePromise
}

/** 크루원 맞춤 훈련 스케줄 워크북(시트 3개) 생성 */
export async function buildPlanWorkbook(plan: TrainingPlan): Promise<InstanceType<ExcelJSModule['Workbook']>> {
  const ExcelJS = await loadExcelJS()
  const wb = new ExcelJS.Workbook()
  wb.creator = 'CrewOne'
  wb.lastModifiedBy = 'CrewOne'
  wb.company = 'CrewOne'
  wb.title = `크루원 맞춤 훈련 — ${plan.goal.label} ${plan.goal.timeLabel}`
  wb.subject = 'CrewOne 맞춤 훈련 스케줄'
  wb.description = '크루원 트레이닝 랩(VDOT® 기반) 맞춤 훈련 스케줄 — 요약 · 주간 스케줄 표 · 일간 상세'
  wb.created = new Date()

  const summary = wb.addWorksheet('요약', {
    properties: { tabColor: { argb: argb(C.blue700) } },
    views: [{ showGridLines: false }],
  })
  buildSummarySheet(summary, plan)

  const weekly = wb.addWorksheet('주간 스케줄 표', {
    properties: { tabColor: { argb: argb(C.blue500) } },
  })
  buildWeeklySheet(weekly, plan)

  const daily = wb.addWorksheet('일간 상세', {
    properties: { tabColor: { argb: argb(C.blue200) } },
  })
  buildDailySheet(daily, plan)

  return wb
}

/** 브라우저 다운로드용 ArrayBuffer (exceljs 런타임에 따라 Uint8Array/Buffer 가 돌아오면 ArrayBuffer 로 정규화) */
export async function buildPlanXlsxBuffer(plan: TrainingPlan): Promise<ArrayBuffer> {
  const wb = await buildPlanWorkbook(plan)
  const out = (await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer | ArrayBufferView
  if (out instanceof ArrayBuffer) return out
  const view = out as ArrayBufferView
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer
}

/** 파일명 예: 크루원_맞춤훈련_홍길동_풀_목표3-30_26주.xlsx */
export function buildPlanXlsxFileName(plan: TrainingPlan): string {
  const who = (plan.input.athleteName ?? '크루원').replace(/[\\/:*?"<>|\s]+/g, '') || '크루원'
  const goal = plan.goal.label.replace(/\s+/g, '')
  const time = plan.goal.timeLabel.replace(/:/g, '-')
  return `크루원_맞춤훈련_${who}_${goal}_${time}_${plan.weeksCount}주.xlsx`
}

export const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
