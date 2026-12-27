/**
 * 크루원(CrewOne) 맞춤 훈련 스케줄 — 스타일 엑셀(.xlsx) 내보내기 검증
 *   실행: node scripts/verify-training-planner-xlsx.mts [출력파일경로]
 *     출력파일경로를 주면 그 경로에 샘플 .xlsx(6개월 풀 마라톤 Sub 3:30)를 저장한다.
 *
 *  · 시트 3개(요약 / 주간 스케줄 표 / 일간 상세) 구성
 *  · 주간 스케줄 표: 월~일 달력형 헤더 · 유형별 파스텔 배경 · 디로딩/레이스 색 · RACE WEEK 배너 · 틀 고정 · 인쇄 설정
 *  · 일간 상세: 자동 필터 · 틀 고정 · 줄무늬 · 구분 열 파스텔 색 · 행 수 = 주수 × 7
 *  · 요약: 블루 배너 · 카드 · 페이스 표 · 심박 7구간 · 월간 요약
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

/* ---------------------------------------------------------------- */
console.log('\n[1] 시트 구성 · 파일명')
/* ---------------------------------------------------------------- */
check('시트 3개: 요약 · 주간 스케줄 표 · 일간 상세', () => {
  assert.deepEqual(wb.worksheets.map((ws) => ws.name), ['요약', '주간 스케줄 표', '일간 상세'])
  assert.ok(summary && weekly && daily)
})

check('파일명: 크루원_맞춤훈련_홍길동_풀마라톤_3-30-00_26주.xlsx', () => {
  const name = xlsx.buildPlanXlsxFileName(plan)
  assert.equal(name, '크루원_맞춤훈련_홍길동_풀마라톤_3-30-00_26주.xlsx')
  assert.ok(name.endsWith('.xlsx'))
  assert.ok(xlsx.XLSX_MIME_TYPE.includes('spreadsheetml.sheet'))
})

/* ---------------------------------------------------------------- */
console.log('\n[2] 주간 스케줄 표 (핵심 시트)')
/* ---------------------------------------------------------------- */
const W = weekly.columns.map((c: any) => c.width)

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

check('26주 전체가 달력 행으로 들어가고, 7일 칸 모두 텍스트 존재', () => {
  // 6행부터 주차 행 + 마지막 주 레이스 위크 배너 1행
  const expectedRows = 6 + plan.weeks.length + 1 - 1 // 헤더 5행 + 26주 (+배너는 마지막 주 앞)
  assert.ok(weekly.rowCount >= expectedRows)
  assert.ok(weekly.rowCount <= 6 + plan.weeks.length + 1)
  // 샘플: 1주차 월요일은 회복 조깅(파랑), 화요일은 휴식(회색)
  const r1 = 6
  assert.ok(cellText(weekly.getCell(r1, 1)).includes('1주차'))
  assert.ok(cellText(weekly.getCell(r1, 2)).includes('주간'))
  assert.equal(cellFill(weekly.getCell(r1, 3)).toUpperCase(), 'FFE0F2FE')
  assert.ok(cellText(weekly.getCell(r1, 3)).includes('12/28'))
  assert.equal(cellFill(weekly.getCell(r1, 4)).toUpperCase(), 'FFF1F5F9')
  // 각 주차 행의 7칸 모두 비어있지 않다
  let cursor = 6
  for (const w of plan.weeks) {
    if (w.isRaceWeek) cursor += 1 // RACE WEEK 배너 행
    for (let d = 0; d < 7; d += 1) {
      const text = cellText(weekly.getCell(cursor, 3 + d))
      assert.ok(text.includes(w.days[d].title.slice(0, 4)), `${w.index}주 ${w.days[d].weekday} 칸 텍스트`)
    }
    cursor += 1
  }
})

check('RACE WEEK 강조 배너(빨간 배경 · 흰 글씨) + 레이스 칸', () => {
  let bannerRow = -1
  for (let r = 6; r <= weekly.rowCount; r += 1) {
    if (cellFill(weekly.getCell(r, 1)).toUpperCase() === 'FFDC2626') bannerRow = r
  }
  assert.ok(bannerRow > 0, 'RACE WEEK 배너 행 존재')
  const text = cellText(weekly.getCell(bannerRow, 1))
  assert.ok(text.includes('RACE WEEK'))
  assert.ok(text.includes('목표 3:30:00'))
  // 레이스 일요일 칸은 연한 빨강 배경
  assert.equal(cellFill(weekly.getCell(bannerRow + 1, 9)).toUpperCase(), 'FFFEE2E2')
  assert.ok(cellText(weekly.getCell(bannerRow + 1, 9)).includes('RACE DAY'))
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

check('보강(근력) 표시: 보라색 글씨 + ＋ 보강', () => {
  const mon = weekly.getCell(6, 3)
  const text = cellText(mon)
  assert.ok(text.includes('＋ 보강'))
  const runs = (mon.value as any).richText as any[]
  const strengthRun = runs.find((r) => r.text.includes('＋ 보강'))
  assert.ok(strengthRun)
  assert.equal(strengthRun.font.color.argb.toUpperCase(), 'FF6D28D9')
})

check('행 높이(텍스트 잘림 방지) · 열 너비', () => {
  // 열 너비: 주차 13 / 주간거리 14 / 월~일 22
  assert.equal(W[0], 13)
  assert.equal(W[1], 14)
  for (let i = 2; i <= 8; i += 1) assert.equal(W[i], 22)
  let cursor = 6
  for (const w of plan.weeks) {
    if (w.isRaceWeek) cursor += 1
    const h = weekly.getRow(cursor).height ?? 0
    assert.ok(h >= 56 && h <= 409, `${w.index}주차 행 높이 ${h}`)
    cursor += 1
  }
})

/* ---------------------------------------------------------------- */
console.log('\n[3] 일간 상세')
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
  // 첫 행(3): 짙은 줄무늬 아님(흰색), 둘째 행(4): 옅은 회색 줄무늬
  assert.equal(cellFill(daily.getCell(3, 1)).toUpperCase(), 'FFFFFFFF')
  assert.equal(cellFill(daily.getCell(4, 1)).toUpperCase(), 'FFF8FAFC')
  // 구분 열(6): 3행 월요일=회복 조깅(파랑), 4행 화요일=휴식(회색)
  assert.equal(cellFill(daily.getCell(3, 6)).toUpperCase(), 'FFE0F2FE')
  assert.equal(cellFill(daily.getCell(4, 6)).toUpperCase(), 'FFF1F5F9')
  assert.ok(cellText(daily.getCell(3, 13)).includes('· '))
})

/* ---------------------------------------------------------------- */
console.log('\n[4] 요약')
/* ---------------------------------------------------------------- */
check('블루 타이틀 배너 · 섹션 6개', () => {
  assert.equal(cellFill(summary.getCell(1, 1)).toUpperCase(), 'FF0369A1')
  const all: string[] = []
  for (let r = 1; r <= summary.rowCount; r += 1) all.push(cellText(summary.getCell(r, 1)))
  for (const title of ['① 회원', '② 추천 감량', '③ 트레이닝 랩 페이스', '④ 심박 7구간', '⑤ 월간 요약', '⑥ 코칭 원칙']) {
    assert.ok(all.some((t) => t.startsWith(title)), title)
  }
})

check('페이스 표(E~R 5행) · 심박 7구간 · LT1/LT2 · 월간 6개월', () => {
  const all: string[] = []
  for (let r = 1; r <= summary.rowCount; r += 1) {
    for (let c = 1; c <= 8; c += 1) all.push(cellText(summary.getCell(r, c)))
  }
  for (const key of ['E', 'M', 'T', 'I', 'R']) {
    assert.ok(all.some((t) => t.startsWith(`${key} `)), `페이스 구간 ${key}`)
  }
  for (const z of plan.hr.zones) {
    assert.ok(all.some((t) => t.includes(z.name)), z.name)
  }
  assert.ok(all.some((t) => t.startsWith('LT1')))
  assert.ok(all.some((t) => t.startsWith('LT2')))
  for (const m of plan.months) {
    assert.ok(all.some((t) => t.startsWith(`${m.index}개월차`)), `${m.index}개월차`)
  }
  // 심박 구간 색 칠하기: Z1 색(주황/회색 등) 셀 존재
  let zonePaintCount = 0
  for (let r = 1; r <= summary.rowCount; r += 1) {
    const f = cellFill(summary.getCell(r, 1)).toUpperCase()
    for (const z of plan.hr.zones) if (f === `FF${z.color.replace('#', '').toUpperCase()}`) zonePaintCount += 1
  }
  assert.equal(zonePaintCount, plan.hr.zones.length)
})

/* ---------------------------------------------------------------- */
console.log('\n[5] 워크북 저장 · zip 서명')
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

console.log(`\n✅ training-planner-xlsx 검증 ${passed}개 통과`)
