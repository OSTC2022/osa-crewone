/**
 * 크루원(CrewOne) 맞춤 훈련 스케줄 — 스타일 엑셀(.xlsx) v2 내보내기 검증
 *   실행: node scripts/verify-training-planner-xlsx.mts [출력파일경로]
 *     출력파일경로를 주면 그 경로에 샘플 .xlsx(6개월 풀 마라톤 Sub 3:30)를 저장한다.
 *
 *  · 시트 4개(요약 / 주간 스케줄 표 / 일간 상세 / 코칭 가이드) 구성
 *  · 요약: A4 1페이지 — 배너 · 핵심 숫자 카드 4 · 트레이닝 랩 페이스(E~R) · 월별 목표·거리 (긴 설명 없음)
 *  · 주간 스케줄 표: 셀당 3~4줄(날짜 / 훈련명+거리 / 핵심 수치 / 짧은 태그) · ※·심박·보강 장문 0 ·
 *    유형별 파스텔 배경 · 디로딩/레이스 색 · RACE WEEK 배너 · 틀 고정 · A4 가로 한 장에 5~6주 이상
 *  · 일간 상세: 자동 필터 · 틀 고정 · 줄무늬 · 구분 열 파스텔 색 · 행 수 = 주수 × 7 · 보강/메모 전문
 *  · 코칭 가이드: 주의 안내 · 감량 근거 · 심박 7구간/LT1·LT2 · 단계별 가이드 · 코칭 원칙 10가지 · 상황별 대처
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const base = path.join(root, specifier.slice(2))
      for (const ext of ['', '.ts', '.tsx', '/index.ts']) {
        if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true }
      }
    }
    return nextResolve(specifier, context)
  },
})

const planner = await import('../lib/training-planner.ts')
const xlsx = await import('../lib/training-planner-xlsx.ts')

let passed = 0
function check(name: string, fn: () => void) {
  try {
    fn()
    passed += 1
    console.log(`  ✓ ${name}`)
  } catch (e) {
    console.error(`  ✗ ${name}`)
    throw e
  }
}

/** 셀 값에서 순수 텍스트 추출 (richText 포함) */
function cellText(cell: any): string {
  const v = cell?.value
  if (v == null) return ''
  if (typeof v === 'object' && Array.isArray(v.richText)) return v.richText.map((r: any) => r.text).join('')
  return String(v)
}
function cellFill(cell: any): string {
  return cell?.fill?.fgColor?.argb ?? ''
}
/** 리치 텍스트를 줄(문단)로 분리 */
function cellLines(cell: any): string[] {
  return cellText(cell).split('\n')
}
/** 한 줄의 (글자 크기, 굵기, 색) 런 목록 */
function lineRuns(cell: any, lineIdx: number): any[] {
  const rt = (cell?.value as any)?.richText
  if (!Array.isArray(rt)) return []
  const lines: any[][] = [[]]
  for (const r of rt) {
    if (r.text.startsWith('\n')) {
      lines.push([{ ...r, text: r.text.slice(1) }])
    } else if (r.text.includes('\n')) {
      const parts = r.text.split('\n')
      lines[lines.length - 1].push({ ...r, text: parts[0] })
      for (let i = 1; i < parts.length; i += 1) lines.push([{ ...r, text: parts[i] }])
    } else {
      lines[lines.length - 1].push(r)
    }
  }
  return lines[lineIdx] ?? []
}
function cellAllText(ws: any): string[] {
  const all: string[] = []
  for (let r = 1; r <= ws.rowCount; r += 1) {
    for (let c = 1; c <= ws.columnCount; c += 1) {
      const t = cellText(ws.getCell(r, c))
      if (t) all.push(t)
    }
  }
  return all
}
/** A4 인쇄 용지 크기(pt)·여백(in) 기준 */
const A4 = { w: 595.28, h: 841.89 }
const a4Printable = (orientation: 'portrait' | 'landscape', margins: { left: number; right: number; top: number; bottom: number }) => {
  const w = orientation === 'portrait' ? A4.w : A4.h
  const h = orientation === 'portrait' ? A4.h : A4.w
  return { w: w - (margins.left + margins.right) * 72, h: h - (margins.top + margins.bottom) * 72 }
}
/** 시트의 열 너비 합 → 인쇄 폭(pt) (엑셀 열 너비 단위 ≈ w*7+5 px @96dpi) */
const sheetWidthPt = (ws: any) => {
  let px = 0
  for (let c = 1; c <= ws.columnCount; c += 1) {
    const w = ws.getColumn(c).width ?? 8.43
    px += w * 7 + 5
  }
  return px * 0.75
}
const sheetHeightPt = (ws: any, r1 = 1, r2 = ws.rowCount) => {
  let h = 0
  for (let r = r1; r <= r2; r += 1) h += ws.getRow(r).height ?? 15
  return h
}

const baseInput = {
  athleteName: '홍길동',
  goalDistance: 'full',
  goalSeconds: 3 * 3600 + 30 * 60,
  currentDistance: 'half',
  currentSeconds: 1 * 3600 + 45 * 60,
  weeklyKm: 35,
  daysPerWeek: 5,
  pointDays: ['목', '일'],
  gender: 'male',
  heightCm: 175,
  weightKg: 80,
  strengthLevel: 3,
  muscleCondition: 'good',
  age: 40,
  bodyFatPct: null,
  maxHr: null,
  duration: '6m',
  startDate: '2026-12-28',
} as any

const plan = planner.buildTrainingPlan(baseInput)
const wb = await xlsx.buildPlanWorkbook(plan)
const summary = wb.getWorksheet('요약')!
const weekly = wb.getWorksheet('주간 스케줄 표')!
const daily = wb.getWorksheet('일간 상세')!
const guide = wb.getWorksheet('코칭 가이드')!

/* ---------------------------------------------------------------- */
console.log('\n[1] 시트 구성 · 파일명')
/* ---------------------------------------------------------------- */
check('시트 4개: 요약 · 주간 스케줄 표 · 일간 상세 · 코칭 가이드', () => {
  assert.deepEqual(wb.worksheets.map((ws) => ws.name), ['요약', '주간 스케줄 표', '일간 상세', '코칭 가이드'])
  assert.ok(summary && weekly && daily && guide)
})

check('파일명: 크루원_맞춤훈련_홍길동_풀마라톤_3-30-00_26주.xlsx', () => {
  const name = xlsx.buildPlanXlsxFileName(plan)
  assert.equal(name, '크루원_맞춤훈련_홍길동_풀마라톤_3-30-00_26주.xlsx')
  assert.ok(name.endsWith('.xlsx'))
  assert.ok(xlsx.XLSX_MIME_TYPE.includes('spreadsheetml.sheet'))
})

/* ---------------------------------------------------------------- */
console.log('\n[2] 요약 — 딱 A4 1페이지 · 핵심만')
/* ---------------------------------------------------------------- */
const summaryTexts = cellAllText(summary)

check('블루 타이틀 배너 · 섹션 ① 목표/기간/체중/지수 · ② 페이스 · ③ 월별 목표·거리', () => {
  assert.equal(cellFill(summary.getCell(1, 1)).toUpperCase(), 'FF0369A1')
  const colA: string[] = []
  for (let r = 1; r <= summary.rowCount; r += 1) colA.push(cellText(summary.getCell(r, 1)))
  for (const title of ['① 목표 · 기간 · 체중 · 지수', '② 트레이닝 랩 페이스', '③ 월별 목표 · 거리']) {
    assert.ok(colA.some((t) => t.startsWith(title)), title)
  }
})

check('핵심 숫자 카드 4개: 목표 기록 · 훈련 기간 · 체중 계획 · 지수 갭', () => {
  for (const label of ['목표 기록', '훈련 기간', '체중 계획', '지수 갭 (VDOT)']) {
    assert.ok(summaryTexts.some((t) => t.includes(label)), label)
  }
  assert.ok(summaryTexts.some((t) => t.includes('풀 마라톤 3:30:00')))
  assert.ok(summaryTexts.some((t) => t.includes('80kg → 70.5kg')))
  assert.ok(summaryTexts.some((t) => t.includes('42.6 → 44.6')))
})

check('복잡한 설명은 요약에서 제거 (감량 근거·심박 7구간·코칭 원칙·긴 경고 문장 없음)', () => {
  for (const banned of ['⑤ 코칭 원칙', '② 추천 감량', '③ 심박 7구간', 'LT1', '안전 상한', '감량 9.5kg 시 참고치', '1일 1폼롤러']) {
    assert.ok(!summaryTexts.some((t) => t.includes(banned)), `요약에 남아 있음: ${banned}`)
  }
  for (const warn of plan.warnings) {
    assert.ok(!summaryTexts.some((t) => t.includes(warn.text)), `요약에 경고 장문 남음: ${warn.text.slice(0, 20)}`)
  }
  // 뒷장 안내 한 줄은 남긴다
  assert.ok(summaryTexts.some((t) => t.includes('「일간 상세」') && t.includes('「코칭 가이드」')))
})

check('페이스 표(E~R 5행) · 월별 표(6개월) · 모든 월 행', () => {
  for (const key of ['E', 'M', 'T', 'I', 'R']) {
    assert.ok(summaryTexts.some((t) => t.startsWith(`${key} `)), `페이스 구간 ${key}`)
  }
  const goalTable = planner.buildPaceTable(plan.vdot.goalResult, plan.hr.zones)
  for (const row of goalTable) {
    assert.ok(summaryTexts.includes(row.rangeLabel), `목표 페이스 ${row.key} ${row.rangeLabel}`)
  }
  for (const m of plan.months) {
    assert.ok(summaryTexts.some((t) => t.startsWith(`${m.index}개월차`)), `${m.index}개월차`)
  }
  assert.ok(summaryTexts.includes(`${plan.months[0].avgWeeklyKm}km`))
  assert.ok(summaryTexts.includes(`${plan.months[0].weightMilestoneKg}kg`))
})

check('요약 인쇄 설정: A4 세로 · fitToWidth 1 · fitToHeight 1 (딱 1페이지)', () => {
  const ps = summary.pageSetup as any
  assert.equal(ps.paperSize, 9)
  assert.equal(ps.orientation, 'portrait')
  assert.equal(ps.fitToPage, true)
  assert.equal(ps.fitToWidth, 1)
  assert.equal(ps.fitToHeight, 1)
  // 실제 높이가 한 페이지에 들어오는지 기하 추정으로 확인
  const margins = ps.margins ?? { left: 0.35, right: 0.35, top: 0.45, bottom: 0.45 }
  const page = a4Printable('portrait', margins)
  const widthScale = Math.min(1, page.w / sheetWidthPt(summary))
  const needed = sheetHeightPt(summary) * widthScale
  assert.ok(needed <= page.h, `요약 높이 ${Math.round(needed)}pt > 인쇄 가능 ${Math.round(page.h)}pt`)
  console.log(`    → 요약 내용 높이 ${Math.round(needed)}pt / 인쇄 가능 ${Math.round(page.h)}pt (배율 ${(widthScale * 100).toFixed(0)}%)`)
})

/* ---------------------------------------------------------------- */
console.log('\n[3] 주간 스케줄 표 (핵심 · 초간결)')
/* ---------------------------------------------------------------- */
const W = weekly.columns.map((c: any) => c.width)
const FORBIDDEN = ['※', '심박', '근력:', '폼롤러', '가벼운 폼롤러', '수면 7시간', '조깅 35분']

check('요일 헤더: 주차 / 단계 · 주간 거리 · 체중 · 월~일 (블루 헤더)', () => {
  assert.equal(cellText(weekly.getCell(5, 1)), '주차 / 단계')
  assert.equal(cellText(weekly.getCell(5, 2)), '주간 거리 · 체중')
  const days = ['월', '화', '수', '목', '금', '토', '일']
  days.forEach((d, i) => {
    assert.equal(cellText(weekly.getCell(5, 3 + i)), d)
    assert.equal(cellFill(weekly.getCell(5, 3 + i)).toUpperCase(), 'FF0284C7')
  })
})

check('틀 고정(ySplit 5 · xSplit 2) + 인쇄 A4 가로 · fitToWidth 1 · 제목행 반복', () => {
  const view = weekly.views?.[0] as any
  assert.equal(view.state, 'frozen')
  assert.equal(view.ySplit, 5)
  assert.equal(view.xSplit, 2)
  const ps = weekly.pageSetup as any
  assert.equal(ps.orientation, 'landscape')
  assert.equal(ps.fitToPage, true)
  assert.equal(ps.fitToWidth, 1)
  assert.equal(ps.fitToHeight, 0)
  assert.equal(ps.printTitlesRow, '1:5')
  assert.equal(ps.paperSize, 9)
})

check('색상 범례 8칸 (휴식·이지런·포인트·LSD·보강·디로딩·RACE DAY·★ 포인트)', () => {
  const labels = [2, 3, 4, 5, 6, 7, 8, 9].map((c) => cellText(weekly.getCell(3, c)))
  assert.deepEqual(labels, [
    '휴식',
    '이지런 · 회복',
    '포인트 훈련',
    'LSD · 장거리',
    '＋ 근력 · 보강',
    '디로딩 주차',
    '★ RACE DAY',
    '★ = 포인트 훈련',
  ])
  assert.equal(cellFill(weekly.getCell(3, 2)).toUpperCase(), 'FFF1F5F9')
  assert.equal(cellFill(weekly.getCell(3, 3)).toUpperCase(), 'FFE0F2FE')
  assert.equal(cellFill(weekly.getCell(3, 4)).toUpperCase(), 'FFFEF3C7')
  assert.equal(cellFill(weekly.getCell(3, 5)).toUpperCase(), 'FFDCFCE7')
  assert.equal(cellFill(weekly.getCell(3, 6)).toUpperCase(), 'FFEDE9FE')
  assert.equal(cellFill(weekly.getCell(3, 7)).toUpperCase(), 'FFCCFBF1')
  assert.equal(cellFill(weekly.getCell(3, 8)).toUpperCase(), 'FFDC2626')
})

check('열 너비: 주차 13 / 주간거리 14 / 월~일 24', () => {
  assert.equal(W[0], 13)
  assert.equal(W[1], 14)
  for (let i = 2; i <= 8; i += 1) assert.equal(W[i], 24)
})

check('26주 전체가 달력 행으로 들어가고, 7일 칸 모두 2~4줄 · 금지 문구 0', () => {
  let cursor = 6
  for (const w of plan.weeks) {
    if (w.isRaceWeek) cursor += 1 // RACE WEEK 배너 행
    for (let d = 0; d < 7; d += 1) {
      const cell = weekly.getCell(cursor, 3 + d)
      const lines = cellLines(cell)
      const day = w.days[d]
      const where = `${w.index}주차 ${day.weekday}`
      assert.ok(lines.length >= 2 && lines.length <= 4, `${where}: ${lines.length}줄 ${JSON.stringify(lines)}`)
      assert.equal(lines[0], `${Number(day.date.slice(5, 7))}/${Number(day.date.slice(8, 10))}`, `${where} 날짜 줄`)
      assert.ok(lines[1].length > 0, `${where} 훈련명 줄 비어 있음`)
      if (day.kind !== 'rest') assert.ok(lines.length >= 3 && lines[2].length > 0, `${where} 핵심 수치 줄 없음`)
      const text = cellText(cell)
      for (const bad of FORBIDDEN) assert.ok(!text.includes(bad), `${where} 금지 문구 '${bad}': ${text}`)
    }
    cursor += 1
  }
  assert.equal(cursor - 1, weekly.rowCount)
})

check('셀 구성: ① 날짜(작고 회색) ② 훈련명+거리(굵고 10.5~11pt) ③ 핵심 수치 ④ 짧은 태그', () => {
  // 1주차 월요일 = 회복 조깅 6.5km + 보강
  const mon = weekly.getCell(6, 3)
  const ml = cellLines(mon)
  assert.deepEqual(ml, ['12/28', '회복 조깅 6.5km', 'E 5\'33"~6\'38"', '＋ 보강'])
  const dateRun = lineRuns(mon, 0)[0]
  assert.equal(dateRun.font.size, 8)
  assert.equal(dateRun.font.color.argb.toUpperCase(), 'FF64748B')
  const headRun = lineRuns(mon, 1)[0]
  assert.ok(headRun.font.size >= 10.5 && headRun.font.size <= 11, `헤드라인 ${headRun.font.size}pt`)
  assert.equal(headRun.font.bold, true)
  // 1주차 화요일 = 휴식
  assert.deepEqual(cellLines(weekly.getCell(6, 4)), ['12/29', '휴식', '가벼운 회복'])
  // 1주차 수요일 = 이지런 + 스트라이드 태그
  assert.deepEqual(cellLines(weekly.getCell(6, 5)), ['12/30', '이지런 6km', 'E 5\'33"~6\'38"', '＋ 스트라이드'])
  // 1주차 목요일 = 스트라이드 세트 (스피드)
  assert.deepEqual(cellLines(weekly.getCell(6, 6)), ['12/31', '스트라이드 100m × 6', 'R 3\'45"~4\'11"'])
  // 1주차 일요일 = LSD
  assert.deepEqual(cellLines(weekly.getCell(6, 9)), ['1/3', 'LSD 10.5km', 'E 5\'33"~6\'38"'])
})

check('인터벌 세트: 훈련명 + 핵심 페이스 · 회복 칩 (600m × 8 / I 4\'14"~4\'25" · r200m)', () => {
  // 19주차 목요일
  let cursor = 6
  for (const w of plan.weeks) {
    if (w.isRaceWeek) cursor += 1
    if (w.index === 19) {
      const lines = cellLines(weekly.getCell(cursor, 6))
      assert.equal(lines[1], '600m × 8')
      assert.equal(lines[2], 'I 4\'14"~4\'25" · r200m')
    }
    cursor += 1
  }
})

check('보강/스트라이드 태그: 보강 보라(#6D28D9) · 스트라이드 청록(#0F766E)', () => {
  const monRuns = lineRuns(weekly.getCell(6, 3), 3)
  const strengthRun = monRuns.find((r) => r.text.includes('＋ 보강'))
  assert.ok(strengthRun)
  assert.equal(strengthRun.font.color.argb.toUpperCase(), 'FF6D28D9')
  const wedRuns = lineRuns(weekly.getCell(6, 5), 3)
  const strideRun = wedRuns.find((r) => r.text.includes('＋ 스트라이드'))
  assert.ok(strideRun)
  assert.equal(strideRun.font.color.argb.toUpperCase(), 'FF0F766E')
})

check('RACE WEEK 강조 배너(빨간 배경 · 흰 글씨) + 레이스 칸 ★ 풀 마라톤 · 목표 페이스', () => {
  let bannerRow = -1
  for (let r = 6; r <= weekly.rowCount; r += 1) {
    if (cellFill(weekly.getCell(r, 1)).toUpperCase() === 'FFDC2626') bannerRow = r
  }
  assert.ok(bannerRow > 0, 'RACE WEEK 배너 행 존재')
  const text = cellText(weekly.getCell(bannerRow, 1))
  assert.ok(text.includes('RACE WEEK'))
  assert.ok(text.includes('목표 3:30:00'))
  const raceCell = weekly.getCell(bannerRow + 1, 9)
  assert.equal(cellFill(raceCell).toUpperCase(), 'FFFEE2E2')
  assert.deepEqual(cellLines(raceCell), ['6/27', '★ 풀 마라톤', '목표 4\'56"~5\'02"'])
  const raceRun = lineRuns(raceCell, 1)[0]
  assert.equal(raceRun.font.size >= 10.5 && raceRun.font.size <= 11, true)
})

check('디로딩 주차: 주차 칸 청록 배경 + 라벨', () => {
  let cursor = 6
  let found = 0
  for (const w of plan.weeks) {
    if (w.isRaceWeek) cursor += 1
    if (w.isDeload) {
      found += 1
      assert.equal(cellFill(weekly.getCell(cursor, 1)).toUpperCase(), 'FFCCFBF1')
      assert.ok(cellText(weekly.getCell(cursor, 1)).includes('디로딩 주차'))
      assert.equal(cellFill(weekly.getCell(cursor, 2)).toUpperCase(), 'FFCCFBF1')
    }
    cursor += 1
  }
  assert.ok(found >= 3, '디로딩 주차가 여러 번 있다')
})

check('행 높이 슬림 + A4 가로 1장에 5~6주 이상', () => {
  let cursor = 6
  let maxWeekRow = 0
  for (const w of plan.weeks) {
    if (w.isRaceWeek) cursor += 1
    const h = weekly.getRow(cursor).height ?? 0
    assert.ok(h >= 44 && h <= 110, `${w.index}주차 행 높이 ${h}`)
    maxWeekRow = Math.max(maxWeekRow, h)
    cursor += 1
  }
  const ps = weekly.pageSetup as any
  const margins = ps.margins ?? { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4 }
  const page = a4Printable('landscape', margins)
  const widthScale = Math.min(1, page.w / sheetWidthPt(weekly))
  const pageCapacity = page.h / widthScale // 한 페이지에 들어가는 행 높이 합(pt)
  const headerH = sheetHeightPt(weekly, 1, 5)
  let used = headerH
  let weeksPerPage = 0
  let c2 = 6
  for (const w of plan.weeks) {
    if (w.isRaceWeek) {
      const bh = weekly.getRow(c2).height ?? 0
      if (used + bh + (weekly.getRow(c2 + 1).height ?? 0) > pageCapacity) break
      used += bh
      c2 += 1
    }
    const h = weekly.getRow(c2).height ?? 0
    if (used + h > pageCapacity) break
    used += h
    weeksPerPage += 1
    c2 += 1
  }
  assert.ok(weeksPerPage >= 5, `한 장에 ${weeksPerPage}주만 들어감`)
  console.log(`    → 최대 주차 행 높이 ${maxWeekRow}pt · A4 가로 한 장에 ${weeksPerPage}주 (배율 ${(widthScale * 100).toFixed(0)}%) · 전체 ${Math.ceil((sheetHeightPt(weekly) * widthScale) / page.h)}장`)
})

/* ---------------------------------------------------------------- */
console.log('\n[4] 일간 상세 (세부 설명 전부)')
/* ---------------------------------------------------------------- */
check('헤더 15열 · 자동 필터 · 틀 고정 · 줄무늬 · 구분 열 파스텔', () => {
  const headers = Array.from({ length: 15 }, (_, i) => cellText(daily.getCell(2, 1 + i)))
  assert.deepEqual(headers.slice(0, 8), ['날짜', '요일', '개월차', '주차', '단계', '구분', '주제', '훈련'])
  assert.equal(headers[14], '코칭 메모')
  assert.equal(daily.rowCount, 2 + plan.weeks.length * 7)
  const af = daily.autoFilter as any
  assert.equal(af.from.row, 2)
  assert.equal(af.from.column, 1)
  assert.equal(af.to.row, daily.rowCount)
  assert.equal(af.to.column, 15)
  const view = daily.views?.[0] as any
  assert.equal(view.state, 'frozen')
  assert.equal(view.ySplit, 2)
  assert.equal(view.xSplit, 2)
  assert.equal(cellFill(daily.getCell(3, 1)).toUpperCase(), 'FFFFFFFF')
  assert.equal(cellFill(daily.getCell(4, 1)).toUpperCase(), 'FFF8FAFC')
  assert.equal(cellFill(daily.getCell(3, 6)).toUpperCase(), 'FFE0F2FE')
  assert.equal(cellFill(daily.getCell(4, 6)).toUpperCase(), 'FFF1F5F9')
})

check('일간 상세에 세부 세트 · 보강 루틴 전문 · 코칭 메모(※) 전문이 빠짐없이 들어간다', () => {
  const firstDay = plan.weeks[0].days[0]
  assert.ok(cellText(daily.getCell(3, 13)).includes('· 조깅 40분'))
  assert.equal(cellText(daily.getCell(3, 14)), firstDay.strength)
  assert.ok(cellText(daily.getCell(3, 14)).startsWith('근력:'))
  assert.ok(cellText(daily.getCell(3, 15)).startsWith('※ '))
  assert.ok(cellText(daily.getCell(3, 15)).includes(firstDay.note!))
  // 19주차 목요일 인터벌: 메인 내용 전문
  let row = 3
  for (const w of plan.weeks) {
    for (const d of w.days) {
      if (w.index === 19 && d.weekday === '목') {
        const main = cellText(daily.getCell(row, 13))
        assert.ok(main.includes('본훈련: 600m × 8'))
        assert.ok(main.includes('워밍업: 조깅 15분'))
        assert.equal(cellText(daily.getCell(row, 11)), d.paceText)
        assert.equal(cellText(daily.getCell(row, 12)), d.hrText)
      }
      row += 1
    }
  }
})

/* ---------------------------------------------------------------- */
console.log('\n[5] 코칭 가이드 (긴 설명 전용 뒷장)')
/* ---------------------------------------------------------------- */
const guideTexts = cellAllText(guide)
const guideColA: string[] = []
for (let r = 1; r <= guide.rowCount; r += 1) guideColA.push(cellText(guide.getCell(r, 1)))

check('섹션 ①~⑥: 주의·안내 / 추천 감량 / 심박 7구간 / 단계별 가이드 / 코칭 원칙 / 상황별 대처', () => {
  for (const title of [
    '① 주의 · 안내',
    '② 추천 감량 · 컨디션 분석',
    '③ 심박 7구간 · LT1 / LT2',
    '④ 단계별 가이드',
    '⑤ 코칭 원칙 — 엑셀 62개 분석 근거',
    '⑥ 상황별 대처 — 부상 · 근육통 · 날씨',
  ]) {
    assert.ok(guideColA.some((t) => t.startsWith(title)), title)
  }
})

check('주의 안내: 모든 경고 문장이 빠짐없이 들어감', () => {
  for (const warn of plan.warnings) {
    assert.ok(guideTexts.some((t) => t.includes(warn.text)), warn.text.slice(0, 30))
  }
})

check('감량 근거: 지표 카드 · 상태 · 이득 추정 · 안전 상한 · 근거 문단 · 월별 체중 마일스톤', () => {
  const w = plan.weight
  for (const s of [w.bmi.toFixed(1), `${w.band.lowKg}~${w.band.highKg}kg`, w.statusLabel, w.paceGainNote, w.safeRateNote]) {
    assert.ok(guideTexts.some((t) => t.includes(s)), s.slice(0, 40))
  }
  for (const line of w.rationale) {
    assert.ok(guideTexts.some((t) => t.includes(line)), `근거: ${line.slice(0, 30)}`)
  }
  for (const m of w.monthlyMilestones) {
    assert.ok(guideTexts.includes(`${m.weightKg}kg`), `${m.month}개월 ${m.weightKg}kg`)
  }
})

check('심박 7구간(구간 색 칠함) · LT1/LT2 · 각주', () => {
  for (const z of plan.hr.zones) {
    assert.ok(guideTexts.some((t) => t.includes(z.name)), z.name)
  }
  assert.ok(guideTexts.some((t) => t.startsWith('LT1')))
  assert.ok(guideTexts.some((t) => t.startsWith('LT2')))
  assert.ok(guideTexts.some((t) => t.includes('개인별 역치 측정 결과가 아닙니다')))
  let zonePaintCount = 0
  for (let r = 1; r <= guide.rowCount; r += 1) {
    const f = cellFill(guide.getCell(r, 1)).toUpperCase()
    for (const z of plan.hr.zones) if (f === `FF${z.color.replace('#', '').toUpperCase()}`) zonePaintCount += 1
  }
  assert.equal(zonePaintCount, plan.hr.zones.length)
})

check('단계별 가이드: 모든 단계 이름 · 집중 목표 · 코치 노트', () => {
  for (const p of plan.phases) {
    assert.ok(guideTexts.some((t) => t.includes(p.name)), p.name)
    assert.ok(guideTexts.some((t) => t.includes(p.focus)), `${p.name} focus`)
    assert.ok(guideTexts.some((t) => t.includes(p.coachNote)), `${p.name} coachNote`)
    assert.ok(guideTexts.some((t) => t.includes(`${p.startWeek}~${p.endWeek}주`)), `${p.name} 주차`)
  }
})

check('코칭 원칙 10가지(제목·설명·출처) + 62개 분석 요약', () => {
  assert.ok(guideTexts.some((t) => t.includes(`시리즈 ${plan.sourceTotals.seriesCount}개`)))
  assert.equal(plan.principles.length, 10)
  for (const p of plan.principles) {
    assert.ok(guideTexts.some((t) => t.includes(p.title)), p.title)
    assert.ok(guideTexts.some((t) => t.includes(p.detail)), p.detail.slice(0, 25))
  }
})

check('상황별 대처: 부상 · 근육통 · 날씨 등 카드 표 + 안내 문구', () => {
  for (const when of ['근육통 · 피로 누적', '부상 복귀 · 통증 주의', '날씨 — 비 · 한파 · 폭염', '감량 중 훈련']) {
    assert.ok(guideTexts.some((t) => t.includes(when)), when)
  }
  assert.ok(guideTexts.some((t) => t.includes('비 오면 언덕 인터벌')))
  assert.ok(guideTexts.some((t) => t.includes('통증·질환이 있으면 전문가와 상담하세요')))
})

/* ---------------------------------------------------------------- */
console.log('\n[6] 변형 입력 스캔 (목표 4종 × 기간 × 상태)')
/* ---------------------------------------------------------------- */
const variants: Array<Record<string, unknown>> = []
const goalList: Array<[string, number]> = [
  ['5k', 18 * 60 + 30],
  ['10k', 39 * 60],
  ['half', 1 * 3600 + 25 * 60],
  ['full', 3 * 3600],
]
for (const [goalDistance, goalSeconds] of goalList) {
  for (const duration of ['1m', '3m', '6m']) {
    variants.push({ goalDistance, goalSeconds, duration })
  }
}
const extras: Array<Record<string, unknown>> = [
  {},
  { weightKg: 58, heightCm: 170, gender: 'female', muscleCondition: 'recovering', strengthLevel: 1 },
  { weightKg: 62, heightCm: 175, currentDistance: null, currentSeconds: null, muscleCondition: 'sore' },
]

let variantPlans = 0
let variantProblems: string[] = []
{
  for (const v of variants) {
    for (const extra of extras) {
      const input = { ...baseInput, ...v, ...extra }
      if (!planner.validatePlannerInput(input).ok) continue
      const p = planner.buildTrainingPlan(input)
      const w = await xlsx.buildPlanWorkbook(p)
      variantPlans += 1
      const wk = w.getWorksheet('주간 스케줄 표')!
      let cursor = 6
      for (const week of p.weeks) {
        if (week.isRaceWeek) cursor += 1
        for (let d = 0; d < 7; d += 1) {
          const day = week.days[d]
          const cell = wk.getCell(cursor, 3 + d)
          const lines = cellLines(cell)
          const tag = `${v.goalDistance}/${v.duration}/${day.kind} w${week.index}`
          const text = cellText(cell)
          if (lines.length < 2 || lines.length > 4) variantProblems.push(`${tag}: ${lines.length}줄`)
          else if (day.kind !== 'rest' && (lines.length < 3 || !lines[2])) variantProblems.push(`${tag}: 핵심 수치 없음`)
          if (/e[+-]\d|000000\d|NaN|undefined/.test(text)) variantProblems.push(`${tag}: 숫자 이상 ${text}`)
          for (const bad of FORBIDDEN) if (text.includes(bad)) variantProblems.push(`${tag}: 금지 '${bad}'`)
        }
        cursor += 1
      }
      const sm = w.getWorksheet('요약')!
      const sps = sm.pageSetup as any
      const page = a4Printable('portrait', sps.margins ?? { left: 0.35, right: 0.35, top: 0.45, bottom: 0.45 })
      const widthScale = Math.min(1, page.w / sheetWidthPt(sm))
      if (sheetHeightPt(sm) * widthScale > page.h) variantProblems.push(`${v.goalDistance}/${v.duration}: 요약 1페이지 초과`)
    }
  }
}
check(`변형 ${variantPlans}개 워크북: 주간 셀 2~4줄 · 금지 문구 0 · 숫자 이상 0 · 요약 1페이지`, () => {
  assert.equal(variantProblems.length, 0, variantProblems.slice(0, 8).join(' | '))
})

/* ---------------------------------------------------------------- */
console.log('\n[7] 워크북 저장 · zip 서명')
/* ---------------------------------------------------------------- */
const outPath = process.argv[2]
const buffer = await wb.xlsx.writeBuffer()
check('writeBuffer(): zip(PK) 서명 · 충분한 크기(> 40KB)', () => {
  const bytes = new Uint8Array(buffer as ArrayBuffer)
  assert.equal(bytes[0], 0x50) // P
  assert.equal(bytes[1], 0x4b) // K
  assert.ok(bytes.byteLength > 40_000, `size ${bytes.byteLength}`)
  console.log(`    → ${bytes.byteLength.toLocaleString()} bytes`)
})

if (outPath) {
  const abs = path.resolve(outPath)
  mkdirSync(path.dirname(abs), { recursive: true })
  writeFileSync(abs, Buffer.from(buffer as ArrayBuffer))
  const direct = await xlsx.buildPlanXlsxBuffer(plan)
  assert.ok(direct instanceof ArrayBuffer && direct.byteLength > 40_000)
  console.log(`    → 저장: ${abs}`)
}

console.log(`\n✅ training-planner-xlsx v2 검증 ${passed}개 통과`)
