/**
 * 크루원(CrewOne) 관리자 전용 맞춤 훈련 스케줄 생성기 — 단위 검증
 *   실행: node scripts/verify-training-planner.mts   (booster-crew 폴더에서)
 *
 *  · 감량 안전선(저체중 금지·주당 상한·상태 보정)
 *  · 1~6개월 모든 기간 생성(주수·단계·7일·레이스 데이·디로딩)
 *  · 갭 적응(현재 기록 → 목표 기록 점진 적응, 과도한 갭 경고)
 *  · 트레이닝 랩(VDOT) 페이스 정합성 · 심박 구간 · 요일 배치
 *  · 관리자(platform_admin) 권한 가드(페이지·트레이닝 랩 상단 버튼)
 *  · 카톡 복사 텍스트 · CSV 내보내기
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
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
const patterns = await import('../lib/training-planner-patterns.ts')
const exporter = await import('../lib/training-planner-export.ts')
const vdot = await import('../lib/vdot.ts')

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

const baseInput = {
  athleteName: '테스트회원',
  goalDistance: 'full',
  goalSeconds: 3 * 3600 + 30 * 60,
  currentDistance: null,
  currentSeconds: null,
  weeklyKm: null,
  daysPerWeek: 5,
  pointDays: ['목', '일'],
  gender: 'male',
  heightCm: 175,
  weightKg: 72,
  strengthLevel: 3,
  muscleCondition: 'good',
  age: 39,
  bodyFatPct: null,
  maxHr: null,
  duration: '6m',
  startDate: '2026-12-28', // 월요일
} as any

/* ---------------------------------------------------------------- */
console.log('\n[1] 감량 안전선')
/* ---------------------------------------------------------------- */

check('저체중(BMI<18.5)은 감량 0 · 경고', () => {
  const w = planner.analyzeRunnerBody({ ...baseInput, heightCm: 160, weightKg: 45, gender: 'female' }, 26)
  assert.ok(w.bmi < 18.5)
  assert.equal(w.status, 'underweight')
  assert.equal(w.recommendedLossKg, 0)
  assert.equal(w.targetKg, 45)
  assert.ok(w.warnings.some((t: string) => t.includes('저체중')))
})

check('적정 체중 이내면 감량 불필요(유지)', () => {
  const w = planner.analyzeRunnerBody({ ...baseInput, heightCm: 175, weightKg: 70 }, 26)
  assert.equal(w.status, 'maintain')
  assert.equal(w.recommendedLossKg, 0)
  assert.ok(w.statusLabel.includes('유지'))
})

check('과체중 남성 26주: 주당 0.5kg 상한 · 총 감량은 기간 내 안전 한도', () => {
  const w = planner.analyzeRunnerBody({ ...baseInput, heightCm: 175, weightKg: 85, strengthLevel: 4 }, 26)
  assert.equal(w.status, 'loss')
  assert.ok(w.weeklyRateKg <= 0.5)
  assert.ok(w.weeklyRateKg <= 85 * 0.007)
  assert.ok(w.recommendedLossKg > 0)
  assert.ok(w.recommendedLossKg <= w.weeklyRateKg * 26 + 0.001)
  assert.ok(w.recommendedLossKg % 0.5 === 0)
  assert.ok(w.targetKg >= 175 * 0.175 * 0 + 0) // targetKg positive
  assert.equal(Math.round((85 - w.targetKg) * 10) / 10, w.recommendedLossKg)
  assert.ok(w.band.highKg === 70.4)
  assert.ok(w.weeklyPaceGainSec && w.weeklyPaceGainSec[0] === w.recommendedLossKg * 1)
  assert.ok(w.timeGainSec && w.timeGainSec[1] > w.timeGainSec[0])
})

check('근력 낮음·근육통·짧은 기간일수록 감량 속도를 보수적으로 낮춘다', () => {
  const good = planner.analyzeRunnerBody({ ...baseInput, weightKg: 85, strengthLevel: 5 }, 26)
  const weak = planner.analyzeRunnerBody({ ...baseInput, weightKg: 85, strengthLevel: 1 }, 26)
  const sore = planner.analyzeRunnerBody({ ...baseInput, weightKg: 85, strengthLevel: 4, muscleCondition: 'sore' }, 26)
  const short = planner.analyzeRunnerBody({ ...baseInput, weightKg: 85, strengthLevel: 4, duration: '1m' }, 4)
  assert.ok(weak.weeklyRateKg < good.weeklyRateKg)
  assert.ok(sore.weeklyRateKg < good.weeklyRateKg)
  assert.ok(short.weeklyRateKg < good.weeklyRateKg)
  assert.ok(short.recommendedLossKg <= 1.5)
})

check('부상 복귀는 감량 보류(hold) + 경고 배너', () => {
  const w = planner.analyzeRunnerBody({ ...baseInput, weightKg: 85, muscleCondition: 'recovering' }, 26)
  assert.equal(w.status, 'hold')
  assert.equal(w.recommendedLossKg, 0)
  assert.ok(w.warnings.some((t: string) => t.includes('부상 복귀')))
})

check('체중 마일스톤은 주차 수만큼 · 감소는 단조', () => {
  const w = planner.analyzeRunnerBody({ ...baseInput, weightKg: 85 }, 26)
  assert.equal(w.weeklyWeights.length, 26)
  for (let i = 1; i < w.weeklyWeights.length; i += 1) {
    assert.ok(w.weeklyWeights[i] <= w.weeklyWeights[i - 1])
  }
  assert.equal(w.weeklyWeights[25], w.targetKg)
  assert.equal(w.monthlyMilestones[w.monthlyMilestones.length - 1].weightKg, w.targetKg)
})

/* ---------------------------------------------------------------- */
console.log('\n[2] 1~6개월 모든 기간 생성')
/* ---------------------------------------------------------------- */

const expectedWeeks: Record<string, number> = { '6m': 26, '5m': 22, '4m': 17, '3m': 13, '2m': 9, '1m': 4 }
const durationKeys = Object.keys(expectedWeeks)

for (const dur of durationKeys) {
  check(`${dur} — ${expectedWeeks[dur]}주 · 단계 합 일치 · 매주 7일 · 날짜 연속`, () => {
    const plan = planner.buildTrainingPlan({ ...baseInput, duration: dur })
    assert.equal(plan.weeksCount, expectedWeeks[dur])
    assert.equal(plan.weeks.length, expectedWeeks[dur])
    const phaseSum = plan.phases.reduce((a: number, p: any) => a + p.weeks, 0)
    assert.equal(phaseSum, expectedWeeks[dur])
    assert.equal(plan.phases[0].startWeek, 1)
    assert.equal(plan.phases[plan.phases.length - 1].endWeek, expectedWeeks[dur])
    let prevDate = ''
    for (const week of plan.weeks) {
      assert.equal(week.days.length, 7)
      week.days.forEach((d: any, i: number) => {
        assert.equal(d.date, planner.addDaysKey(week.startDate, i))
        assert.equal(d.weekday, patterns.PLANNER_WEEKDAYS[i])
        if (prevDate) assert.equal(d.date, planner.addDaysKey(prevDate, 1))
        prevDate = d.date
        assert.ok(d.main.length > 0)
        assert.ok(d.distanceKm >= 0)
      })
    }
    // 마지막 날 = 레이스 데이
    const lastDay = plan.weeks[plan.weeks.length - 1].days[6]
    assert.equal(lastDay.kind, 'race')
    assert.equal(lastDay.isRace, true)
    assert.equal(lastDay.distanceKm, Math.round(plan.goal.km * 10) / 10)
    assert.ok(lastDay.title.includes(plan.goal.timeLabel))
    // 월간 요약 합 = 주수
    const monthWeekSum = plan.months.reduce((a: number, m: any) => a + (m.endWeek - m.startWeek + 1), 0)
    assert.equal(monthWeekSum, expectedWeeks[dur])
    assert.equal(plan.months[0].index, 1)
  })
}

check('6개월: 기초 → 근질 → 지구력 → VO₂ → 특화 → 테이퍼 순서', () => {
  const plan = planner.buildTrainingPlan({ ...baseInput, duration: '6m' })
  assert.deepEqual(
    plan.phases.map((p: any) => p.id),
    ['base', 'hills', 'endurance', 'vo2', 'specific', 'taper'],
  )
  assert.equal(plan.phases[plan.phases.length - 1].weeks, 2)
})

check('1개월: 점검(지구력) → VO₂ → 특화 → 테이퍼 4주', () => {
  const plan = planner.buildTrainingPlan({ ...baseInput, duration: '1m' })
  assert.deepEqual(plan.phases.map((p: any) => p.id), ['endurance', 'vo2', 'specific', 'taper'])
})

check('디로딩 주간(4주차마다)은 테이퍼 제외 · 전 주보다 볼륨이 낮다', () => {
  const plan = planner.buildTrainingPlan({ ...baseInput, duration: '6m' })
  const deloads = plan.weeks.filter((w: any) => w.isDeload)
  assert.ok(deloads.length >= 4)
  for (const d of deloads) {
    assert.notEqual(d.phase, 'taper')
    assert.equal(d.index % 4, 0)
    const prev = plan.weeks[d.index - 2]
    assert.ok(d.trainingKm < prev.trainingKm, `week ${d.index} ${d.trainingKm} < ${prev.trainingKm}`)
  }
})

/* ---------------------------------------------------------------- */
console.log('\n[3] 요일 배치 · 포인트 훈련')
/* ---------------------------------------------------------------- */

check('기본 포인트 요일(목·일): 목 = 품질, 일 = 장거리', () => {
  const plan = planner.buildTrainingPlan({ ...baseInput, duration: '4m' })
  for (const week of plan.weeks) {
    if (week.isRaceWeek) continue
    const thu = week.days[3]
    const sun = week.days[6]
    assert.ok(thu.isKey && thu.kind !== 'rest' && thu.kind !== 'long', `week ${week.index} 목: ${thu.kind}`)
    assert.ok(sun.isKey && sun.kind === 'long', `week ${week.index} 일: ${sun.kind}`)
  }
})

check('3 포인트 요일(화·목·일): 품질 2개 + 장거리 1개', () => {
  const plan = planner.buildTrainingPlan({ ...baseInput, pointDays: ['화', '목', '일'], duration: '3m' })
  const week = plan.weeks.find((w: any) => w.phase === 'vo2') ?? plan.weeks[4]
  assert.ok(week.days[1].isKey && week.days[1].kind !== 'long')
  assert.ok(week.days[3].isKey && week.days[3].kind !== 'long')
  assert.ok(week.days[6].isKey && week.days[6].kind === 'long')
})

check('이지런은 E 페이스, 품질 세션은 해당 강도 페이스가 본문에 들어간다', () => {
  const plan = planner.buildTrainingPlan({ ...baseInput, duration: '6m' })
  const vo2Week = plan.weeks.find((w: any) => w.phase === 'vo2' && !w.isDeload)!
  const q = vo2Week.days[3]
  assert.ok(q.paceText && /I |R |T |M /.test(q.paceText))
  assert.ok(q.main.join(' ').includes('/km') || q.main.join(' ').includes('/회'))
  const vdotResult = vdot.buildVdotResultFromVdot(vo2Week.vdot)
  const iZone = vdotResult.zones.find((z: any) => z.key === 'I')
  const fast = Math.min(iZone.fastSecPerKm, iZone.slowSecPerKm)
  const slow = Math.max(iZone.fastSecPerKm, iZone.slowSecPerKm)
  const fastLabel = vdot.formatPace(fast).replace('/km', '')
  const slowLabel = vdot.formatPace(slow)
  assert.ok(q.main.join(' ').includes(fastLabel) || q.paceText.includes(fastLabel) || q.paceText.includes(slowLabel))
  const easy = vo2Week.days.find((d: any) => d.kind === 'easy' || d.kind === 'recovery')
  assert.ok(easy)
  assert.ok((easy.paceText ?? '').startsWith('E '))
})

check('주당 훈련 일수(3~6일)에 따라 러닝 일수가 조절된다', () => {
  for (const days of [3, 4, 5, 6]) {
    const plan = planner.buildTrainingPlan({ ...baseInput, duration: '3m', daysPerWeek: days })
    const week = plan.weeks.find((w: any) => w.phase === 'vo2' && !w.isDeload)!
    const runDays = week.days.filter((d: any) => d.kind !== 'rest').length
    assert.equal(runDays, days, `${days}일 → 실제 ${runDays}`)
  }
})

check('3일 훈련에서도 이지런 하루 볼륨이 과해지지 않는다(주간의 40% 이하)', () => {
  const plan = planner.buildTrainingPlan({ ...baseInput, duration: '6m', daysPerWeek: 3 })
  for (const week of plan.weeks) {
    if (week.isRaceWeek) continue
    for (const d of week.days) {
      if (d.kind === 'easy' || d.kind === 'recovery') {
        assert.ok(d.distanceKm <= week.totalKm * 0.4, `week ${week.index} ${d.weekday} ${d.distanceKm}/${week.totalKm}`)
      }
      assert.ok(d.distanceKm <= 35 || d.isRace, `week ${week.index} ${d.weekday} ${d.distanceKm}km`)
    }
  }
})

/* ---------------------------------------------------------------- */
console.log('\n[4] 갭 적응 · 과도한 갭 경고')
/* ---------------------------------------------------------------- */

check('현재 기록 미입력 → 목표 VDOT 기준 일괄 처방', () => {
  const plan = planner.buildTrainingPlan({ ...baseInput })
  assert.equal(plan.vdot.currentVdot, null)
  assert.equal(plan.vdot.startVdot, plan.vdot.goalVdot)
  assert.ok(plan.vdot.notes[0].includes('현재 기록 미입력'))
  const vdots = new Set(plan.weeks.map((w: any) => w.vdot))
  assert.equal(vdots.size, 1)
})

check('현재 기록이 느리면 초기 VDOT = 현재, 마지막 = 목표 방향으로 상승(점진 적응)', () => {
  // 현재 하프 1:55 → 목표 풀 3:30 (약 VDOT 42 → 52)
  const input = { ...baseInput, currentDistance: 'half', currentSeconds: 1 * 3600 + 55 * 60 }
  const plan = planner.buildTrainingPlan(input)
  assert.ok(plan.vdot.currentVdot != null)
  assert.ok(Math.abs(plan.vdot.startVdot - plan.vdot.currentVdot!) < 0.11)
  assert.ok(plan.weeks[0].vdot < plan.weeks[plan.weeks.length - 1].vdot)
  // 주차별 VDOT 은 단조 비감소
  for (let i = 1; i < plan.weeks.length; i += 1) {
    assert.ok(plan.weeks[i].vdot >= plan.weeks[i - 1].vdot - 1e-9)
  }
  // 초기 인터벌 페이스가 최종(테이퍼)보다 느리다(큰 초/km)
  const paceOf = (v: number) => {
    const r = vdot.buildVdotResultFromVdot(v)
    const z = r.zones.find((x: any) => x.key === 'I')!
    return Math.max(z.fastSecPerKm, z.slowSecPerKm)
  }
  assert.ok(paceOf(plan.weeks[0].vdot) > paceOf(plan.weeks[plan.weeks.length - 1].vdot))
  // 과도한 갭 경고
  assert.ok(plan.warnings.some((w: any) => w.text.includes('갭')))
  assert.ok(plan.vdot.shortfall > 0)
})

check('갭이 작으면(현재 하프 1:42 → 목표 풀 3:30) 단계 상승으로 목표 VDOT에 도달', () => {
  const input = { ...baseInput, currentDistance: 'half', currentSeconds: 1 * 3600 + 42 * 60 }
  const plan = planner.buildTrainingPlan(input)
  assert.ok(plan.vdot.gap! > 0)
  assert.equal(plan.vdot.shortfall, 0)
  assert.ok(Math.abs(plan.weeks[plan.weeks.length - 1].vdot - plan.vdot.goalVdot) < 0.11)
})

check('현재 기록이 목표보다 빠르면 유지·강화 모드', () => {
  const input = { ...baseInput, currentDistance: 'full', currentSeconds: 3 * 3600 + 10 * 60 }
  const plan = planner.buildTrainingPlan(input)
  assert.ok(plan.vdot.gap! < 0)
  assert.equal(plan.vdot.startVdot, plan.vdot.currentVdot)
  assert.equal(plan.vdot.endVdot, plan.vdot.currentVdot)
})

/* ---------------------------------------------------------------- */
console.log('\n[5] 심박 · 체중 · 상태 보정')
/* ---------------------------------------------------------------- */

check('나이 → 최대심박수 추정(208 − 0.7×나이) · 7구간 · LT1/LT2', () => {
  const plan = planner.buildTrainingPlan({ ...baseInput, age: 40 })
  assert.equal(plan.hr.hrMaxSource, 'age')
  assert.equal(plan.hr.hrMax, 180) // 208 - 28
  assert.equal(plan.hr.zones.length, 7)
  assert.deepEqual(plan.hr.zones.map((z: any) => z.key), ['z1', 'z2', 'z3', 'subThreshold', 'threshold', 'race10k', 'vo2max'])
  assert.equal(plan.hr.lt.lt1.low, Math.round(180 * 0.75))
  assert.equal(plan.hr.lt.lt2.high, Math.round(180 * 0.92))
})

check('최대심박수 직접 입력 우선 · 미입력·나이 없으면 기본 175', () => {
  const p1 = planner.buildTrainingPlan({ ...baseInput, maxHr: 190, age: 40 })
  assert.equal(p1.hr.hrMax, 190)
  assert.equal(p1.hr.hrMaxSource, 'input')
  const p2 = planner.buildTrainingPlan({ ...baseInput, age: null })
  assert.equal(p2.hr.hrMax, 175)
  assert.equal(p2.hr.hrMaxSource, 'default')
})

check('부상 복귀·근육통은 볼륨을 낮추고 경고 배너(danger)를 띄운다', () => {
  const good = planner.buildTrainingPlan({ ...baseInput, duration: '3m' })
  const rec = planner.buildTrainingPlan({ ...baseInput, duration: '3m', muscleCondition: 'recovering' })
  const avg = (p: any) => p.weeks.reduce((a: number, w: any) => a + w.trainingKm, 0) / p.weeks.length
  assert.ok(avg(rec) < avg(good))
  assert.ok(rec.warnings.some((w: any) => w.level === 'danger'))
})

check('현재 주간 마일리지가 낮으면 그 수준에서 시작해 주당 +7%로 상승', () => {
  const plan = planner.buildTrainingPlan({ ...baseInput, duration: '4m', weeklyKm: 30 })
  assert.ok(plan.warnings.some((w: any) => w.text.includes('주당 최대 +7%')))
  assert.ok(plan.weeks[0].trainingKm < 30 * 1.2)
  assert.ok(plan.weeks.some((w: any) => w.phase === 'vo2' && w.trainingKm > plan.weeks[0].trainingKm))
})

check('검증: 잘못된 입력은 에러 메시지를 돌려준다', () => {
  const bad = planner.validatePlannerInput({ ...baseInput, heightCm: 50, goalSeconds: 10 })
  assert.equal(bad.ok, false)
  if (!bad.ok) {
    assert.ok(bad.errors.some((e: string) => e.includes('키')))
    assert.ok(bad.errors.some((e: string) => e.includes('목표 기록')))
  }
  assert.throws(() => planner.buildTrainingPlan({ ...baseInput, weightKg: 5 }))
})

/* ---------------------------------------------------------------- */
console.log('\n[6] 관리자(platform_admin) 전용 권한 가드')
/* ---------------------------------------------------------------- */

check('플래너 페이지는 서버에서 getSession + isPlatformAdmin 으로 막고, DB 를 수정하지 않는다', () => {
  const page = readFileSync(path.join(root, 'app/(vdot)/pace/planner/page.tsx'), 'utf8')
  assert.ok(page.includes('getSession()'))
  assert.ok(page.includes('isPlatformAdmin(session.member)'))
  assert.ok(page.includes('redirect("/login?next=/pace/planner")'))
  assert.ok(page.includes('planner-gate-non-admin'))
  assert.ok(!/\.update\(|\.insert\(|\.delete\(|\.upsert\(|rpc\(/.test(page))
  const client = readFileSync(path.join(root, 'components/training-planner/training-planner-app.tsx'), 'utf8')
  assert.ok(!/supabase|\.update\(|\.insert\(/.test(client))
  const lib = readFileSync(path.join(root, 'lib/training-planner.ts'), 'utf8')
  assert.ok(!/supabase|\.update\(|\.insert\(|\.delete\(/.test(lib))
})

check('트레이닝 랩(/pace) 상단 생성기 버튼은 platform_admin 에게만 조건부로 노출된다', () => {
  const pace = readFileSync(path.join(root, 'app/(vdot)/pace/page.tsx'), 'utf8')
  assert.ok(pace.includes('isPlatformAdmin={isPlatformAdmin(session.member)}'))
  const view = readFileSync(path.join(root, 'components/vdot-detail-view.tsx'), 'utf8')
  const gateIdx = view.indexOf('{isPlatformAdmin ? (')
  const linkIdx = view.indexOf('href="/pace/planner"')
  assert.ok(gateIdx > 0, 'isPlatformAdmin 조건부 렌더 존재')
  assert.ok(linkIdx > gateIdx, '생성기 링크는 isPlatformAdmin 조건 안에 있다')
  assert.ok(view.includes('data-testid="vdot-admin-planner-link"'))
  assert.ok(view.includes('관리자 · 맞춤 훈련 생성기'))
})

check('공개 페이지·헤더에는 생성기 링크가 노출되지 않는다', () => {
  for (const rel of ['app/page.tsx', 'app/(vdot)/layout.tsx', 'components/site-header.tsx']) {
    const fp = path.join(root, rel)
    if (!existsSync(fp)) continue
    const text = readFileSync(fp, 'utf8')
    assert.ok(!text.includes('/pace/planner'), rel + ' 에 생성기 링크가 있으면 안 된다')
  }
})

/* ---------------------------------------------------------------- */
console.log('\n[7] 내보내기 · 분석 근거')
/* ---------------------------------------------------------------- */

check('카톡 복사 텍스트 · 월간 텍스트 · CSV', () => {
  const plan = planner.buildTrainingPlan({ ...baseInput, duration: '2m' })
  const weekText = exporter.buildWeekCopyText(plan, 1)
  assert.ok(weekText.includes('1주차'))
  assert.ok(weekText.includes('■ 월'))
  assert.ok(weekText.includes('페이스:'))
  const monthText = exporter.buildMonthCopyText(plan, 1)
  assert.ok(monthText.includes('1개월차'))
  const csv = exporter.buildPlanCsv(plan)
  assert.ok(csv.startsWith('\ufeff'))
  const lines = csv.trim().split('\r\n')
  assert.equal(lines[0].split(',').length, 16)
  assert.ok(lines[0].startsWith('회원,개월차,주차'))
  assert.ok(lines[1].startsWith('테스트회원,'))
  assert.equal(lines.length, 1 + plan.weeks.length * 7)
  assert.ok(exporter.buildPlanFileName(plan).includes('크루원_맞춤훈련_테스트회원'))
  assert.ok(weekText.startsWith('[크루원 맞춤 훈련]'))
})

check('62개 엑셀 분석 근거: 파일 62 · 고유 58 · 시리즈 3개 · 코칭 규칙 10개', () => {
  assert.equal(patterns.PLANNER_SOURCE_TOTALS.files, 62)
  assert.equal(patterns.PLANNER_SOURCE_TOTALS.uniqueContents, 58)
  const sum = patterns.PLANNER_SOURCE_SERIES.reduce((a: number, s: any) => a + s.files, 0)
  assert.equal(sum, 62)
  assert.equal(patterns.ONESTEP_COACHING_RULES.length, 10)
  const sumUnique = patterns.PLANNER_SOURCE_SERIES.reduce((a: number, s: any) => a + s.uniqueContents, 0)
  assert.equal(sumUnique, 58)
})

check('포인트 훈련 요일 정규화 (1개면 주말 추가 · 4개면 3개로 제한)', () => {
  assert.deepEqual(planner.normalizePointDays(['목']), ['목', '일'])
  assert.deepEqual(planner.normalizePointDays(['일']), ['토', '일'])
  assert.deepEqual(planner.normalizePointDays(['월', '화', '목', '일']), ['월', '화', '목'])
  assert.deepEqual(planner.normalizePointDays([]), ['목', '일'])
})

check('시작일 기본값: 오늘 이후 가장 가까운 월요일', () => {
  assert.equal(planner.nextMondayFrom('2026-12-27'), '2026-12-28') // 일 → 다음 날 월
  assert.equal(planner.nextMondayFrom('2026-12-28'), '2026-12-28') // 월 → 당일
  assert.equal(planner.nextMondayFrom('2026-12-30'), '2027-01-04') // 수 → 다음 주 월
})

console.log(`\n✅ training-planner 검증 ${passed}개 통과`)
