/**
 * 🧠 4종목(5K·10K·하프·풀) × 3레벨(입문·기록형·스페셜) 스페셜리스트 훈련 엔진 단위 테스트
 *   실행: node --test scripts/specialist-workouts.test.mjs   (booster-crew 폴더에서)
 *
 *  · resolveRunnerProgramTier — 목표 VDOT 경계값(44 / 53) 자동 판정 · 4종목 공통 · NaN 안전
 *  · plan.programTier 기록(plan_json 루트) · 없으면 normalize null(하위호환) · 한/영 라벨 · /my-plan 배지 소스
 *  · 4종목 시그니처 워크아웃 제목 다양성(같은 17주·5일·같은 등급에서 4종목 메뉴가 뚜렷이 다름)
 *  · 같은 종목 3레벨(general/competitive/elite) 제목·전문성 차별화 + 시그니처 메뉴 등장
 *  · 전문 용어 쉬운 설명(glossary) — 카노바·네거티브 스플릿·파르트렉·크루즈·VO₂max·컷다운·R·브릭·스트라이드·LSD·M 페이스·프로그레시브·연속 피로
 *  · 모든 포인트 세션이 「1️⃣ 워밍업 → 2️⃣ 본훈련 → 3️⃣ 회복 → 4️⃣ 반복/피니시 → 5️⃣ 쿨다운」 5단계 실행 풀이 + 걷지 말고 조깅 회복 / R은 완전 회복 구분
 *  · 모든 포인트 세션 paceText·main 에 1km당 페이스(/km) + 400m(1바퀴) 페이스 + 반복 거리 1회 시간(1회) 표기
 *  · 4단계 강도·양 단조 증가 · 부상 회복 중 0.85× 상한(= conservative 와 동일) · 셀프 플랜 러닝 전용(strength: null) 회귀
 */
import test from 'node:test'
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

const tp = await import('../lib/training-planner.ts')
const sp = await import('../lib/self-training-plan.ts')

const BASE_INPUT = {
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
  weightKg: 70,
  strengthLevel: 3,
  muscleCondition: 'good',
  age: null,
  bodyFatPct: null,
  maxHr: null,
  duration: '4m', // 17주 표준 사이클
  startDate: '2026-12-28',
}

/** 17주·주5일 · 4종목 × 3레벨 대표 목표 기록 */
const GOAL_SECONDS = {
  '5k': { general: 25 * 60, competitive: 20 * 60 + 30, elite: 18 * 60 },
  '10k': { general: 52 * 60, competitive: 44 * 60, elite: 38 * 60 },
  half: { general: 1 * 3600 + 55 * 60, competitive: 1 * 3600 + 35 * 60, elite: 1 * 3600 + 22 * 60 },
  full: { general: 4 * 3600, competitive: 3 * 3600 + 20 * 60, elite: 2 * 3600 + 55 * 60 },
}
const DISTANCES = ['5k', '10k', 'half', 'full']
const TIERS = ['general', 'competitive', 'elite']

function planFor(distance, tier, overrides = {}) {
  return tp.buildTrainingPlan({
    ...BASE_INPUT,
    goalDistance: distance,
    goalSeconds: GOAL_SECONDS[distance][tier],
    ...overrides,
  })
}

function allDays(plan) {
  return plan.weeks.flatMap((w) => w.days)
}

/** 레이스 위크(테이퍼)를 뺀 포인트 훈련 제목 집합 — 시그니처 메뉴 비교용 */
function signatureTitles(plan) {
  const days = plan.weeks
    .filter((w) => w.phase !== 'taper')
    .flatMap((w) => w.days)
    .filter((d) => d.isKey && d.kind !== 'long' && !d.isRace)
  return new Set(days.map((d) => d.title))
}

function jaccard(a, b) {
  let inter = 0
  for (const x of a) if (b.has(x)) inter += 1
  const union = a.size + b.size - inter
  return union === 0 ? 0 : inter / union
}

function findDay(plan, titleKeyword) {
  return allDays(plan).find((d) => d.isKey && d.title.includes(titleKeyword)) ?? null
}

/* ------------------------------------------------------------------ */
/*  1) 3레벨 자동 판정 (resolveRunnerProgramTier)                        */
/* ------------------------------------------------------------------ */

test('resolveRunnerProgramTier — VDOT 44/53 경계값을 4종목 모두 동일하게 판정 · NaN은 general', () => {
  assert.deepEqual(tp.PLANNER_PROGRAM_TIERS, ['general', 'competitive', 'elite'])
  assert.deepEqual(tp.PLANNER_PROGRAM_TIER_LABELS, { general: '입문', competitive: '기록형', elite: '스페셜' })
  for (const distance of DISTANCES) {
    assert.equal(tp.resolveRunnerProgramTier(distance, 43.99), 'general', `${distance} 43.99`)
    assert.equal(tp.resolveRunnerProgramTier(distance, 44), 'competitive', `${distance} 44`)
    assert.equal(tp.resolveRunnerProgramTier(distance, 52.99), 'competitive', `${distance} 52.99`)
    assert.equal(tp.resolveRunnerProgramTier(distance, 53), 'elite', `${distance} 53`)
    assert.equal(tp.resolveRunnerProgramTier(distance, 53.01), 'elite', `${distance} 53.01`)
    assert.equal(tp.resolveRunnerProgramTier(distance, Number.NaN), 'general', `${distance} NaN`)
  }
  // 목표 기록으로 판정한 3레벨 대표 예시가 의도한 등급으로 떨어진다
  assert.equal(planFor('full', 'general').programTier, 'general') // 풀 4:00
  assert.equal(planFor('full', 'competitive').programTier, 'competitive') // 풀 3:20
  assert.equal(planFor('full', 'elite').programTier, 'elite') // 풀 2:55
  assert.equal(planFor('half', 'general').programTier, 'general') // 하프 1:55
  assert.equal(planFor('half', 'competitive').programTier, 'competitive') // 하프 1:35
  assert.equal(planFor('half', 'elite').programTier, 'elite') // 하프 1:22
  assert.equal(planFor('10k', 'general').programTier, 'general') // 10K 52:00
  assert.equal(planFor('10k', 'competitive').programTier, 'competitive') // 10K 44:00
  assert.equal(planFor('10k', 'elite').programTier, 'elite') // 10K 38:00
  assert.equal(planFor('5k', 'general').programTier, 'general') // 5K 25:00
  assert.equal(planFor('5k', 'competitive').programTier, 'competitive') // 5K 20:30
  assert.equal(planFor('5k', 'elite').programTier, 'elite') // 5K 18:00
})

test('programTier — plan 루트에 기록(plan_json) · 기존 플랜 하위호환(없으면 무시) · 한/영 라벨 · /my-plan 배지', () => {
  assert.equal(tp.normalizePlannerProgramTier('competitive'), 'competitive')
  assert.equal(tp.normalizePlannerProgramTier(undefined), null)
  assert.equal(tp.normalizePlannerProgramTier(null), null)
  assert.equal(tp.normalizePlannerProgramTier('weird'), null)
  assert.equal(tp.plannerProgramTierLabel('general', 'ko'), '입문')
  assert.equal(tp.plannerProgramTierLabel('competitive', 'ko'), '기록형')
  assert.equal(tp.plannerProgramTierLabel('elite', 'ko'), '스페셜')
  assert.equal(tp.plannerProgramTierLabel('elite', 'en'), 'Specialist')
  assert.equal(tp.plannerProgramTierLabel('competitive', 'en-US'), 'Performance')
  assert.equal(tp.plannerProgramTierLabel(undefined, 'ko'), null)

  // 저장 형태(plan_json) 그대로 programTier 가 실린다
  const plan = planFor('half', 'competitive')
  const json = JSON.parse(JSON.stringify(plan))
  assert.equal(json.programTier, 'competitive')

  const view = readFileSync(path.join(root, 'components/my-plan-view.tsx'), 'utf8')
  assert.match(view, /my-plan-program-tier-badge/)
  assert.match(view, /plannerProgramTierLabel\(plan\.plan\.programTier, locale\)/)
})

/* ------------------------------------------------------------------ */
/*  2) 4종목 × 3레벨 시그니처 워크아웃 제목 다양성                        */
/* ------------------------------------------------------------------ */

test('4종목 시그니처 제목 다양성 — 같은 17주·5일·같은 등급에서 4종목 메뉴가 뚜렷이 다르다', () => {
  for (const tier of TIERS) {
    const sets = Object.fromEntries(DISTANCES.map((d) => [d, signatureTitles(planFor(d, tier))]))
    for (const d of DISTANCES) {
      assert.ok(sets[d].size >= 9, `${tier} ${d}: 시그니처 제목 ${sets[d].size}개 (>=9)`)
    }
    for (let i = 0; i < DISTANCES.length; i += 1) {
      for (let j = i + 1; j < DISTANCES.length; j += 1) {
        const a = DISTANCES[i]
        const b = DISTANCES[j]
        const sim = jaccard(sets[a], sets[b])
        assert.ok(sim <= 0.35, `${tier} ${a} vs ${b}: 제목 유사도 ${sim.toFixed(2)} (<=0.35)`)
      }
    }
  }
})

test('같은 종목 3레벨 차별화 — 목표 기록이 빨라질수록 제목/전문성이 달라지고 시그니처 메뉴가 등장한다', () => {
  for (const d of DISTANCES) {
    const g = signatureTitles(planFor(d, 'general'))
    const c = signatureTitles(planFor(d, 'competitive'))
    const e = signatureTitles(planFor(d, 'elite'))
    assert.ok(jaccard(g, c) <= 0.2, `${d} general vs competitive 유사도 ${jaccard(g, c).toFixed(2)}`)
    assert.ok(jaccard(c, e) <= 0.2, `${d} competitive vs elite 유사도 ${jaccard(c, e).toFixed(2)}`)
    assert.ok(jaccard(g, e) <= 0.2, `${d} general vs elite 유사도 ${jaccard(g, e).toFixed(2)}`)
  }

  // 종목·등급별 시그니처 메뉴 존재 확인 (17주·5일 대표 목표 기록)
  const mustHave = [
    ['5k', 'general', ['스트라이드', '400m 리듬 반복', '기본 1000m 인터벌']],
    ['5k', 'competitive', ['200m R 스피드 반복', '400m R 스피드 반복', '1000m VO₂max', '5K 레이스 페이스 컷다운 1000→600→400']],
    ['5k', 'elite', ['400m + 200m R 콤보', '1200m/400m 교대 VO₂max', '5K 특화 시뮬레이션', '짧은 언덕 폭발력 스프린트']],
    ['10k', 'general', ['빌드업 조깅', '크루즈 인터벌 1.6km', '기본 인터벌']],
    ['10k', 'competitive', ['파르트렉 1분 빠름 / 1분 회복', '파르트렉 3분 빠름 / 1분 회복', '크루즈 인터벌 2km', '1200m VO₂max']],
    ['10k', 'elite', ['역치(T) → 마지막 1km 10K 페이스 피니시', '1600m I + 400m R 라스트 스퍼트', '모노 파르트렉', '프로그레시브 10K 특화 템포']],
    ['half', 'general', ['빌드업 조깅', '연속 템포', '거리주', 'M 페이스']],
    ['half', 'competitive', ['크루즈 인터벌 2km', '프로그레시브 템포', '언덕 200m × 4 → 템포', '브릭']],
    ['half', 'elite', ['카노바식 얼터네이션 M↔T 변속', '10K ↔ HM 페이스 전환 변속', '2×5K HM 페이스 특화 블록']],
    ['full', 'general', ['빌드업 조깅', 'M 페이스 블록', 'M 페이스', 'LSD']],
    ['full', 'competitive', ['MP 롱 블록', 'MP 피니시', '연속 피로 관리']],
    ['full', 'elite', ['카노바식 얼터네이션 M↔T 변속', '롱런 + MP 피니시', '연속 피로 시뮬레이션', '네거티브 스플릿']],
  ]
  for (const [d, tier, keywords] of mustHave) {
    const plan = planFor(d, tier)
    const allTitles = allDays(plan)
      .filter((day) => day.isKey)
      .map((day) => day.title)
      .join(' | ')
    for (const kw of keywords) {
      assert.ok(allTitles.includes(kw), `${d}:${tier} 에 '${kw}' 시그니처가 있어야 함`)
    }
  }
  // 10K 엘리트 특화 단계 — 3×3km 역치 → 1km 10K 피니시 · 2×5K 하프 엘리트 · 32K 풀 엘리트
  assert.ok(allDays(planFor('10k', 'elite')).some((d) => d.title.includes('3×3km 역치(T) → 마지막 1km 10K 페이스 피니시')))
  assert.ok(allDays(planFor('half', 'elite')).some((d) => d.title === '하프 후반 네거티브 스플릿 롱런 20km'))
  assert.ok(allDays(planFor('half', 'elite')).some((d) => d.title.includes('하프 네거티브 스플릿 롱런')))
  assert.ok(allDays(planFor('half', 'competitive')).some((d) => d.title.includes('하프 특화 거리주') && d.title.includes('HM 페이스')))
  assert.ok(allDays(planFor('full', 'elite')).some((d) => d.title === '네거티브 스플릿 롱런 32km (후반 가속)'))
  assert.ok(allDays(planFor('full', 'elite')).some((d) => d.title.includes('롱런 + MP 피니시')))
  assert.ok(allDays(planFor('5k', 'competitive')).some((d) => d.kind === 'long' && d.title.includes('템포 피니시')))
  assert.ok(allDays(planFor('10k', 'elite')).some((d) => d.kind === 'long' && d.title.includes('프로그레시브 롱런')))
})

/* ------------------------------------------------------------------ */
/*  3) 어려운 훈련 용어 — 쉬운 한국어 설명(glossary)                     */
/* ------------------------------------------------------------------ */

test('전문 용어 쉬운 설명 — 카노바·네거티브 스플릿·파르트렉·크루즈·VO₂max·컷다운·R·브릭·스트라이드·LSD·M 페이스·프로그레시브·연속 피로', () => {
  const checks = [
    ['full', 'elite', '카노바식 얼터네이션', ['카노바식 얼터네이션(M↔T 변속)', '젖산', 'M 페이스로', '후반 30km']],
    ['half', 'elite', '하프 후반 네거티브 스플릿', ['네거티브 스플릿:', '전반 절반보다 후반 절반', '초반 과속']],
    ['full', 'elite', '네거티브 스플릿 롱런', ['전반 절반보다 후반 절반']],
    ['10k', 'competitive', '파르트렉 1분', ['파르트렉(Fartlek)', '스피드 놀이', '빠른 달리기와 가벼운 조깅']],
    ['10k', 'elite', '모노 파르트렉', ['모노 파르트렉', '한 가지 패턴']],
    ['10k', 'competitive', '크루즈 인터벌', ['크루즈 인터벌(T)', '1시간 유지', '1.6~3km', '1~2분']],
    ['10k', 'competitive', 'VO₂max', ['VO₂max(I) 인터벌', '최대산소섭취량', '3~5분']],
    ['5k', 'competitive', '5K 레이스 페이스 컷다운', ['컷다운(Cutdown)', '거리를 줄이거나', '다리 회전']],
    ['5k', 'elite', '콤보', ['R(반복·스피드) 페이스', '200~400m', '전력에 가깝게']],
    ['half', 'competitive', '브릭', ['언덕 + 템포 브릭', '쉬지 않고', '다리 근력·파워']],
    ['5k', 'elite', '스트라이드', ['스트라이드(질주)', '80~100m', '80~90%']],
    ['full', 'general', 'LSD', ['LSD(Long Slow Distance)', '대화가 가능한 편안한 E 페이스', '장거리 훈련']],
    ['full', 'competitive', 'MP 롱 블록', ['M 페이스(Marathon pace)', '마라톤 목표 기록']],
    ['half', 'competitive', '프로그레시브 템포', ['프로그레시브 템포', '조금씩 끌어올리는']],
    ['full', 'competitive', '연속 피로 관리', ['연속 피로 시뮬레이션', '첫날', '다음 날 장거리(LSD)']],
    ['full', 'elite', '연속 피로 시뮬레이션', ['연속 피로 시뮬레이션', '다음 날 장거리(LSD)']],
  ]
  for (const [d, tier, keyword, phrases] of checks) {
    const day = findDay(planFor(d, tier), keyword)
    assert.ok(day, `${d}:${tier} '${keyword}' 세션을 찾아야 함`)
    const text = day.main.join('\n')
    for (const phrase of phrases) {
      assert.ok(text.includes(phrase), `${d}:${tier} '${day.title}' 설명에 '${phrase}' 포함 필요`)
    }
  }

  // 12개 대표 플랜의 모든 포인트·장거리 세션에 용어 설명 줄이 하나 이상 붙는다
  for (const d of DISTANCES) {
    for (const tier of TIERS) {
      for (const day of allDays(planFor(d, tier))) {
        if (!day.isKey || day.isRace || day.kind === 'race') continue
        assert.ok(
          day.main.some((line) => line.startsWith('📖 용어 설명 —')),
          `${d}:${tier} ${day.title}: 용어 설명 줄 누락`,
        )
      }
    }
  }
})

/* ------------------------------------------------------------------ */
/*  4) 1→5단계 실행 풀이 + 회복 안내 + 1km/400m 페이스 표기               */
/* ------------------------------------------------------------------ */

test('모든 포인트 세션 — 1️⃣ 워밍업 → 2️⃣ 본훈련 → 3️⃣ 회복 → 4️⃣ 반복/피니시 → 5️⃣ 쿨다운 5단계 실행 풀이', () => {
  const MARKERS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣']
  for (const d of DISTANCES) {
    for (const tier of TIERS) {
      const plan = planFor(d, tier)
      for (const day of allDays(plan)) {
        if (!day.isKey || day.isRace || day.kind === 'race') continue
        const text = day.main.join('\n')
        for (const mk of MARKERS) {
          assert.ok(text.includes(mk), `${d}:${tier} ${day.title}: ${mk} 단계 누락`)
        }
        assert.ok(text.includes('쿨다운'), `${d}:${tier} ${day.title}: 쿨다운 안내 누락`)
        const step3 = day.main.find((line) => line.startsWith('3️⃣'))
        assert.ok(step3, `${d}:${tier} ${day.title}: 3️⃣ 회복 단계 줄이 있어야 함`)
        assert.ok(
          /고르|고른|없음|쉬지 않고/.test(step3),
          `${d}:${tier} ${day.title}: 회복 안내가 구체적이어야 함 (${step3})`,
        )
        // 회복 단계에는 시간(초/분) 또는 '없음' 이 명시된다
        assert.ok(
          /(\d+\s*(?:초|분))|없음|쉬지 않고/.test(step3),
          `${d}:${tier} ${day.title}: 회복 시간/방식 누락 (${step3})`,
        )
      }
    }
  }

  // ① 걷지 말고 가벼운 조깅으로 이어가는 회복 세션
  const jogRecoveryKeywords = [
    '크루즈 인터벌',
    '1000m VO₂max',
    '1200m VO₂max',
    '파르트렉',
    '역치(T) →',
    '1200m/400m 교대',
    '1600m I + 400m R',
    'HM 페이스 특화 블록',
    '5K 레이스 페이스 컷다운',
  ]
  // 회복 구간 없이 이어 달리는 세션은 '회복: 없음' · 멈추거나 걷지 말라는 안내
  for (const [d, tier, keyword] of [
    ['full', 'elite', '카노바식 얼터네이션'],
    ['half', 'elite', 'HM 페이스 전환 변속'],
    ['half', 'competitive', '프로그레시브 템포'],
    ['full', 'competitive', 'M 페이스 지속주'],
    ['half', 'general', '연속 템포'],
  ]) {
    const day = findDay(planFor(d, tier), keyword)
    assert.ok(day, `${d}:${tier} ${keyword}`)
    const text = day.main.join('\n')
    assert.match(text, /3️⃣ 회복(?::|\(브릭\))?:? .*없음 — .*멈추거나 걷지 말고/, `${d}:${tier} ${day.title}`)
  }
  let jogChecked = 0
  for (const d of DISTANCES) {
    for (const tier of TIERS) {
      for (const day of allDays(planFor(d, tier))) {
        if (!day.isKey || day.isRace || day.kind === 'race') continue
        if (day.title.includes('브릭')) continue // 브릭은 별도 확인 (쉬지 않고 연결)
        if (!jogRecoveryKeywords.some((kw) => day.title.includes(kw))) continue
        const text = day.main.join('\n')
        const isRfocused = day.title.includes('컷다운') || day.title.includes('1600m I + 400m R')
        assert.match(text, /멈추거나 걷지 말고 아주 가벼운 조깅/, `${d}:${tier} ${day.title}: '걷지 말고 조깅 회복' 안내 필요`)
        if (isRfocused) {
          assert.ok(text.includes('완전히 숨을 고르며'), `${d}:${tier} ${day.title}: R 구간은 완전 회복 안내 필요`)
        }
        jogChecked += 1
      }
    }
  }
  assert.ok(jogChecked >= 40, `걷지 말고 조깅 회복 검증 세션 ${jogChecked}개`)
})

test('R 페이스·짧은 스프린트 — 걷기로 완전 회복 · 브릭은 쉬지 않고 템포로 연결', () => {
  // R 스피드 반복: 완전 회복 걷기 안내 + '다음 세트 출발'
  const rDay = findDay(planFor('5k', 'competitive'), '200m R 스피드 반복')
  assert.ok(rDay)
  const rText = rDay.main.join('\n')
  assert.match(rText, /전력에 가까운 스피드 뒤에는 완전히 숨을 고르며 걷기/)
  assert.match(rText, /다음 세트 출발/)
  assert.match(rText, /총 \d+세트/)
  // 스트라이드도 완전 회복
  const strideDay = findDay(planFor('5k', 'elite'), '스트라이드')
  assert.ok(strideDay)
  assert.match(strideDay.main.join('\n'), /완전히 숨을 고르며 걷기로 회복한 뒤 다음 스트라이드 출발/)
  // 콤보(R만) — 걷기 완전 회복만 안내
  const comboDay = findDay(planFor('5k', 'elite'), '콤보')
  assert.ok(comboDay)
  const comboText = comboDay.main.join('\n')
  assert.ok(comboText.includes('완전히 숨을 고르며 걷거나 아주 가벼운 조깅으로 충분히 회복한 뒤 다음 구간 출발'))
  assert.equal(comboText.includes('그 외 구간 사이는'), false, 'R만 있는 콤보에는 불필요한 조깅 회복 안내를 넣지 않는다')
  // 브릭: 언덕 회복(걷기 90초) 뒤 쉬지 않고 템포로 연결
  const brick = findDay(planFor('half', 'competitive'), '브릭')
  assert.ok(brick)
  const brickText = brick.main.join('\n')
  assert.match(brickText, /언덕 200m × 4/)
  assert.match(brickText, /가벼운 조깅·걷기 90초/)
  assert.match(brickText, /쉬지 않고 바로 템포 \d+분/)
  assert.match(brickText, /한 번에 이어서 마무리/)
  // 파르트렉: 1분 회복 구간도 걷지 말고 조깅
  const fartlek = findDay(planFor('10k', 'competitive'), '파르트렉 3분')
  assert.ok(fartlek)
  const fText = fartlek.main.join('\n')
  assert.match(fText, /3분 빠르게/)
  assert.match(fText, /1분 가볍게/)
  assert.match(fText, /1분 가벼운 구간 — 멈추거나 걷지 말고 아주 가벼운 조깅으로 호흡을 고른 뒤 다음 빠른 구간 출발/)
  assert.match(fText, /총 \d+회 반복/)
  // 3×3km 역치 → 1km 10K 피니시: 세트 사이 90초 조깅 회복 + 피니시는 쉬지 않고
  const tf = findDay(planFor('10k', 'elite'), '3×3km 역치(T)')
  assert.ok(tf)
  const tfText = tf.main.join('\n')
  assert.match(tfText, /3km × 3세트/)
  assert.match(tfText, /세트 사이 회복: 90초 — 멈추거나 걷지 말고 아주 가벼운 조깅/)
  assert.match(tfText, /3세트가 끝나면 쉬지 않고 바로 마지막 1km를 10K 페이스/)
  // 카노바 M↔T: 회복 없음 · 페이스만 전환
  const canova = findDay(planFor('full', 'elite'), '카노바식 얼터네이션')
  assert.ok(canova)
  const cText = canova.main.join('\n')
  assert.match(cText, /회복: 없음 — 구간 사이에 멈추거나 걷지 말고 페이스만 바꿔 그대로 이어서 달립니다/)
  assert.match(cText, /총 \d+회 반복/)
  // 언덕 + 템포 브릭 · 롱런 + MP 피니시 · 32K 네거티브 스플릿
  const mpFinish = findDay(planFor('full', 'elite'), '롱런 + MP 피니시')
  assert.ok(mpFinish)
  const mpText = mpFinish.main.join('\n')
  assert.match(mpText, /1부: .* E 페이스로 달리기/)
  assert.match(mpText, /2부 피니시: \d+km M 페이스/)
  assert.match(mpText, /멈추거나 걷지 말고 페이스만 바꿔 2부로 바로 이어서/)
  const neg = findDay(planFor('full', 'elite'), '네거티브 스플릿 롱런 32km')
  assert.ok(neg)
  const negText = neg.main.join('\n')
  assert.match(negText, /1부: 16km를 E 페이스로 달리기/)
  assert.match(negText, /2부 피니시: 16km 후반 가속/)
  assert.match(negText, /10초\/km씩 올려 마지막 2~3km는 M 페이스/)
})

test('페이스 표기 — 모든 포인트 세션에 1km당 페이스(/km) + 400m(1바퀴) 페이스 + 반복 1회 시간', () => {
  for (const d of DISTANCES) {
    for (const tier of TIERS) {
      for (const day of allDays(planFor(d, tier))) {
        if (!day.isKey || day.isRace || day.kind === 'race') continue
        const mainText = day.main.join('\n')
        assert.ok(day.paceText, `${d}:${tier} ${day.title}: paceText 필요`)
        assert.match(day.paceText, /\/km/, `${d}:${tier} ${day.title}: paceText 1km당 페이스(/km) 누락`)
        assert.match(day.paceText, /400m\(1바퀴\)|400m/, `${d}:${tier} ${day.title}: paceText 400m(1바퀴) 페이스 누락`)
        assert.match(mainText, /\/km/, `${d}:${tier} ${day.title}: main 1km당 페이스(/km) 누락`)
        assert.match(mainText, /400m\(1바퀴\)|400m/, `${d}:${tier} ${day.title}: main 400m(1바퀴) 페이스 누락`)
        // 반복(dist × N) 세션은 해당 거리 1회 시간(1회 ...)까지 명시
        if (day.title.includes('×') && !/× \d+회/.test(day.title)) {
          assert.match(day.paceText + '\n' + mainText, /1회/, `${d}:${tier} ${day.title}: 반복 1회 시간 표기 필요`)
        }
      }
    }
  }
  // 구체 예: 5K 20:30 경쟁 — 200m 스피드 반복은 200m 1회 시간 + 1km + 400m
  const rDay = findDay(planFor('5k', 'competitive'), '200m R 스피드 반복')
  assert.match(rDay.paceText, /\/km/)
  assert.match(rDay.paceText, /400m\(1바퀴\)/)
  assert.match(rDay.paceText, /1회 200m .*~/)
  // 10K 엘리트 3×3km 역치 — 3km 1회 시간 + 1km + 400m
  const tf = findDay(planFor('10k', 'elite'), '3×3km 역치(T)')
  assert.match(tf.paceText, /\/km/)
  assert.match(tf.paceText, /400m\(1바퀴\)/)
  assert.match(tf.main.join('\n'), /1회 3km \d+'\d+"~\d+'\d+"/)
})

/* ------------------------------------------------------------------ */
/*  5) 4단계 강도·양 단조 증가 · 부상 회복 0.85× 상한 · 러닝 전용          */
/* ------------------------------------------------------------------ */

test('4단계 강도·양 — conservative < balanced < aggressive < very_aggressive (4종목 전체·매주 총량 단조)', () => {
  const modes = ['conservative', 'balanced', 'aggressive', 'very_aggressive']
  for (const [distance, tier] of [
    ['5k', 'competitive'],
    ['10k', 'competitive'],
    ['half', 'competitive'],
    ['full', 'competitive'],
  ]) {
    const plans = Object.fromEntries(
      modes.map((mode) => [mode, planFor(distance, tier, { intensityMode: mode })]),
    )
    const totals = modes.map((m) => plans[m].weeks.reduce((sum, w) => sum + w.totalKm, 0))
    for (let i = 0; i < modes.length - 1; i += 1) {
      assert.ok(
        totals[i] < totals[i + 1],
        `${distance}: ${modes[i]}(${totals[i].toFixed(1)}) < ${modes[i + 1]}(${totals[i + 1].toFixed(1)})`,
      )
    }
    for (let w = 0; w < plans.balanced.weeks.length; w += 1) {
      const kms = modes.map((m) => plans[m].weeks[w].totalKm)
      for (let i = 0; i < modes.length - 1; i += 1) {
        assert.ok(
          kms[i] <= kms[i + 1],
          `${distance} ${w + 1}주차: ${modes[i]}(${kms[i]}) <= ${modes[i + 1]}(${kms[i + 1]})`,
        )
      }
    }
  }
})

test('부상 회복 중(recovering) — 강도 선택과 무관하게 보수적 상한 0.85× (= conservative 와 동일)', () => {
  for (const [distance, tier] of [
    ['5k', 'competitive'],
    ['10k', 'competitive'],
    ['half', 'competitive'],
    ['full', 'competitive'],
  ]) {
    const recovering = planFor(distance, tier, { intensityMode: 'aggressive', injuryStatus: 'recovering' })
    const conservative = planFor(distance, tier, { intensityMode: 'conservative' })
    assert.deepEqual(
      recovering.weeks.map((w) => w.totalKm),
      conservative.weeks.map((w) => w.totalKm),
      `${distance}: recovering 은 conservative 와 동일한 주간 볼륨`,
    )
    assert.ok(recovering.warnings.some((w) => w.level === 'danger'))
    assert.equal(recovering.programTier, conservative.programTier)
  }
})

test('러닝 전용 셀프 플랜 — strength 전부 null · programTier 유지 · plan_json 에 기록', () => {
  const built = sp.buildSelfTrainingPlan(
    {
      goalDistance: 'half',
      goalSeconds: 1 * 3600 + 35 * 60,
      daysPerWeek: 4,
      pointDays: ['화', '일'],
      duration: '4m',
      intensityMode: 'aggressive',
      gender: 'female',
      heightCm: 165,
      weightKg: 58,
    },
    { memberName: '김러너', todayKey: '2027-01-01', locale: 'ko' },
  )
  assert.equal(built.ok, true)
  const plan = built.plan
  assert.equal(plan.programTier, 'competitive')
  assert.equal(plan.includeStrength, false)
  assert.equal(plan.strengthIncluded, false)
  for (const week of plan.weeks) {
    for (const day of week.days) assert.equal(day.strength, null, `${day.date} strength=null`)
  }
  // 시그니처 훈련이 셀프 플랜에도 적용된다
  assert.ok(allDays(plan).some((d) => d.isKey && d.title.includes('프로그레시브 템포')))
  assert.ok(allDays(plan).some((d) => d.isKey && d.title.includes('하프 특화 거리주')))
  const row = sp.buildSelfPlanInsertRow(plan, 'aaaaaaaa-1111-4111-8111-111111111111')
  assert.equal(row.plan_json.programTier, 'competitive')
})
