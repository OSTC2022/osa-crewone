/**
 * lib/elite-nutrition-periodization.ts — 엘리트 코칭 엔진 1단계: 체성분 · 영양 주기화 단위 테스트
 *   실행: node --test scripts/elite-nutrition-periodization.test.mjs   (booster-crew 폴더에서)
 *
 *  · 기초기(base) 유지 → 정밀 컷팅(cut) → 테이퍼(taper) 충전 · 레이스(race)
 *  · Fuel for the Work Required — 포인트/LSD는 탄수 100% 충전(컷 금지), 이지/휴식만 −250~350kcal
 *  · 단백질 2.0~2.5 g/kg/일 · 3~4회 분할(1회 30~40g) — 67kg / 64kg 실측
 *  · 17주 플랜 주차 → 단계 매핑 · 타임라인 · 플래너 요약 · 회원 실행 1줄 노출 자격 · 하위호환
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
function tryFile(base) {
  for (const c of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), base]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const file = tryFile(path.join(ROOT, specifier.slice(2)));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const file = tryFile(path.resolve(parentDir, specifier));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const en = await import("../lib/elite-nutrition-periodization.ts");

const baseInput = (over = {}) => ({
  weightTier: "elite",
  currentWeightKg: 67,
  targetWeightKg: 64,
  gender: "male",
  weeks: 10,
  dayType: "quality",
  trainingPhase: "cut",
  ...over,
});

/* ------------------------------------------------------------------ */
/*  1. 체성분 단계 — 기초기 유지 / 정밀 컷팅 / 테이퍼 충전              */
/* ------------------------------------------------------------------ */

test("체성분 3단계 — base 기초기 유지 · cut 정밀 컷팅 · taper 테이퍼 충전 · race", () => {
  const base = en.eliteNutritionForDay(baseInput({ trainingPhase: "base", dayType: "easy" }));
  assert.equal(base.stage.id, "base");
  assert.equal(base.stage.label, "기초기 유지");
  assert.match(base.stage.headline, /\+2~4%/);
  assert.match(base.stage.weeklyTargetLabel, /유지/);
  assert.equal(base.energy.deficitKcal, 0, "기초기에는 적자 없음");
  assert.equal(base.energy.mode, "maintain");

  const cut = en.eliteNutritionForDay(baseInput({ trainingPhase: "cut", dayType: "easy", weeks: 10 }));
  assert.equal(cut.stage.id, "cut");
  assert.equal(cut.stage.label, "정밀 컷팅");
  assert.match(cut.stage.headline, /대회 10주 전/);
  assert.equal(cut.stage.bodyFatRangeLabel, "체지방 참고 5~8%", "elite 남 체지방 5~8%");
  assert.equal(cut.energy.mode, "light_deficit");
  assert.equal(cut.energy.deficitKcal, 350, "elite 이지런 −350kcal");

  const taper = en.eliteNutritionForDay(baseInput({ trainingPhase: "taper", weeks: 1, dayType: "quality" }));
  assert.equal(taper.stage.id, "taper");
  assert.equal(taper.stage.label, "테이퍼 충전");
  assert.equal(taper.energy.mode, "taper_charge");
  assert.equal(taper.energy.deficitKcal, 0, "테이퍼에는 컷 금지");
  assert.match(taper.energy.oneLiner, /탄수 100% 충전/);

  const race = en.eliteNutritionForDay(baseInput({ trainingPhase: "race", weeks: 0, dayType: "quality" }));
  assert.equal(race.stage.id, "taper");
  assert.equal(race.energy.mode, "race_fuel");
  assert.match(race.energy.oneLiner, /레이스 데이 — 탄수 100% 충전/);
});

test("수준별 체지방 참고 범위 — general/competitive/elite · 남/여", () => {
  const gap = (extra) => en.eliteNutritionForDay(baseInput(extra)).stage.bodyFatRangeLabel;
  assert.equal(gap({ weightTier: "general", gender: "male", trainingPhase: "base" }), "체지방 참고 12~18%");
  assert.equal(gap({ weightTier: "general", gender: "female", trainingPhase: "base" }), "체지방 참고 20~26%");
  assert.equal(gap({ weightTier: "competitive", gender: "male", trainingPhase: "cut" }), "체지방 참고 8~12%");
  assert.equal(gap({ weightTier: "competitive", gender: "female", trainingPhase: "cut" }), "체지방 참고 16~20%");
  assert.equal(gap({ weightTier: "elite", gender: "male", trainingPhase: "cut" }), "체지방 참고 5~8%");
  assert.equal(gap({ weightTier: "elite", gender: "female", trainingPhase: "cut" }), "체지방 참고 10~14%");
});

/* ------------------------------------------------------------------ */
/*  2. Fuel for the Work Required — 포인트/LSD 충전 · 이지/휴식만 컷    */
/* ------------------------------------------------------------------ */

test("정밀 컷팅 — 포인트·LSD 날은 탄수 100% 충전(컷 금지), 적자 0", () => {
  for (const dayType of ["quality", "lsd"]) {
    const p = en.eliteNutritionForDay(baseInput({ dayType, trainingPhase: "cut" }));
    assert.equal(p.energy.mode, "full_carb", `${dayType} → full_carb`);
    assert.equal(p.energy.deficitKcal, 0, `${dayType} → 적자 금지`);
    assert.equal(p.energy.headline, "탄수 100% 충전");
    assert.match(p.energy.oneLiner, /탄수 100% 충전 \(컷 금지\)/);
  }
  assert.equal(
    en.eliteNutritionForDay(baseInput({ dayType: "quality" })).energy.oneLiner,
    "포인트 날 — 탄수 100% 충전 (컷 금지)",
  );
  assert.equal(
    en.eliteNutritionForDay(baseInput({ dayType: "lsd" })).energy.oneLiner,
    "LSD 날 — 탄수 100% 충전 (컷 금지)",
  );
});

test("이지·휴식일만 가벼운 컷 −250~350kcal — 수준별 general 250 / competitive 300 / elite 350", () => {
  const easy = (tier) => en.eliteNutritionForDay(baseInput({ weightTier: tier, dayType: "easy" }));
  const rest = (tier) => en.eliteNutritionForDay(baseInput({ weightTier: tier, dayType: "rest" }));
  assert.equal(easy("general").energy.deficitKcal, 250);
  assert.equal(easy("competitive").energy.deficitKcal, 300);
  assert.equal(easy("elite").energy.deficitKcal, 350);
  assert.equal(easy("general").energy.oneLiner, "이지런 날 — 가벼운 컷 −250kcal");
  assert.equal(easy("competitive").energy.oneLiner, "이지런 날 — 가벼운 컷 −300kcal");
  assert.equal(easy("elite").energy.oneLiner, "이지런 날 — 가벼운 컷 −350kcal");
  assert.equal(rest("elite").energy.oneLiner, "휴식일 — 가벼운 컷 −350kcal · 단백질 위주");
  for (const tier of ["general", "competitive", "elite"]) {
    assert.equal(rest(tier).energy.deficitKcal, easy(tier).energy.deficitKcal);
    assert.match(easy(tier).energy.headline, /^가벼운 컷 −(250|300|350)kcal$/);
  }
});

test("목표 체중에 도달하면 컷 중단 — 이지·휴식일도 적자 없이 유지", () => {
  const noLoss = en.eliteNutritionForDay(
    baseInput({ currentWeightKg: 64, targetWeightKg: 64, dayType: "easy", trainingPhase: "cut" }),
  );
  assert.equal(noLoss.needsLoss, false);
  assert.equal(noLoss.gapKg, 0);
  assert.equal(noLoss.energy.deficitKcal, 0);
  assert.equal(noLoss.energy.mode, "maintain");
  assert.equal(noLoss.energy.oneLiner, "이지런 날 — 적자 없이 유지(목표 체중 도달)");
  // 반대로 포인트·LSD 날 충전 원칙은 체중과 무관하게 유지
  const quality = en.eliteNutritionForDay(baseInput({ currentWeightKg: 64, targetWeightKg: 64, dayType: "quality" }));
  assert.equal(quality.energy.mode, "full_carb");
});

test("기초기(base) — 이지·휴식은 적자 없이 유지, 포인트·LSD는 탄수 100% 충전", () => {
  assert.equal(
    en.eliteNutritionForDay(baseInput({ trainingPhase: "base", dayType: "easy" })).energy.oneLiner,
    "기초기 이지런 — 적자 없이 유지",
  );
  assert.equal(
    en.eliteNutritionForDay(baseInput({ trainingPhase: "base", dayType: "rest" })).energy.oneLiner,
    "기초기 휴식일 — 적자 없이 유지",
  );
  assert.equal(
    en.eliteNutritionForDay(baseInput({ trainingPhase: "base", dayType: "quality" })).energy.oneLiner,
    "기초기 포인트 날 — 탄수 100% 충전 · 적자 없음",
  );
  assert.equal(
    en.eliteNutritionForDay(baseInput({ trainingPhase: "base", dayType: "lsd" })).energy.oneLiner,
    "기초기 LSD 날 — 탄수 100% 충전 · 적자 없음",
  );
  for (const dayType of ["easy", "rest", "quality", "lsd"]) {
    assert.equal(
      en.eliteNutritionForDay(baseInput({ trainingPhase: "base", dayType })).energy.deficitKcal,
      0,
      `기초기 ${dayType} 적자 0`,
    );
  }
});

/* ------------------------------------------------------------------ */
/*  3. 단백질 2.0~2.5 g/kg · 3~4회 분할 — 67kg / 64kg 실측            */
/* ------------------------------------------------------------------ */

test("단백질 67kg — 고볼륨(포인트) 2.0~2.4 g/kg = 135~160g · 4회 분할(1회 35~40g)", () => {
  const p = en.eliteNutritionForDay(baseInput({ currentWeightKg: 67, dayType: "quality", trainingPhase: "cut" }));
  assert.equal(p.protein.gPerKgLow, 2.0);
  assert.equal(p.protein.gPerKgHigh, 2.4);
  assert.equal(p.protein.gramsLow, 135);
  assert.equal(p.protein.gramsHigh, 160);
  assert.equal(p.protein.splits, 4);
  assert.equal(p.protein.perMealLowG, 35);
  assert.equal(p.protein.perMealHighG, 40);
  assert.equal(p.protein.ratioLabel, "2.0~2.4 g/kg");
  assert.equal(p.protein.label, "단백질 135~160g · 4회 분할(1회 35~40g)");
  assert.equal(p.memberOneLiner, "단백질 135~160g(4회 분할) · 포인트 날 탄수 충분히");
});

test("단백질 67kg · 64kg — 적자(이지·휴식)는 2.2~2.5 g/kg 상한대", () => {
  const cut67 = en.eliteNutritionForDay(baseInput({ currentWeightKg: 67, dayType: "easy", trainingPhase: "cut" }));
  assert.equal(cut67.protein.gPerKgLow, 2.2);
  assert.equal(cut67.protein.gPerKgHigh, 2.5);
  assert.equal(cut67.protein.gramsLow, 145);
  assert.equal(cut67.protein.gramsHigh, 170);
  assert.equal(cut67.protein.splits, 4);
  assert.equal(cut67.memberOneLiner, "단백질 145~170g(4회 분할) · 이지런 날 −350kcal 가벼운 컷");

  const cut64 = en.eliteNutritionForDay(
    baseInput({ weightTier: "competitive", currentWeightKg: 64, targetWeightKg: 62, dayType: "easy" }),
  );
  assert.equal(cut64.protein.gPerKgLow, 2.2);
  assert.equal(cut64.protein.gPerKgHigh, 2.5);
  assert.equal(cut64.protein.gramsLow, 140);
  assert.equal(cut64.protein.gramsHigh, 160);
  assert.equal(cut64.protein.splits, 4);
  assert.equal(cut64.protein.perMealLowG, 35);
  assert.equal(cut64.protein.perMealHighG, 40);
  assert.equal(cut64.energy.deficitKcal, 300);
  assert.equal(cut64.memberOneLiner, "단백질 140~160g(4회 분할) · 이지런 날 −300kcal 가벼운 컷");
});

test("단백질 64kg — 포인트 130~155g · 기초기 이지 130~140g · 모두 3~4회 분할", () => {
  const q64 = en.eliteNutritionForDay(
    baseInput({ currentWeightKg: 64, targetWeightKg: 62, dayType: "quality", trainingPhase: "cut" }),
  );
  assert.equal(q64.protein.gramsLow, 130);
  assert.equal(q64.protein.gramsHigh, 155);
  assert.equal(q64.protein.splits, 4);
  assert.equal(q64.protein.perMealLowG, 35);
  assert.equal(q64.protein.perMealHighG, 40);
  assert.equal(q64.memberOneLiner, "단백질 130~155g(4회 분할) · 포인트 날 탄수 충분히");

  const b64 = en.eliteNutritionForDay(
    baseInput({ weightTier: "general", currentWeightKg: 64, targetWeightKg: 64, dayType: "easy", trainingPhase: "base" }),
  );
  assert.equal(b64.protein.gPerKgLow, 2.0);
  assert.equal(b64.protein.gPerKgHigh, 2.2);
  assert.equal(b64.protein.gramsLow, 130);
  assert.equal(b64.protein.gramsHigh, 140);
  assert.equal(b64.protein.splits, 4);
  assert.equal(b64.protein.perMealLowG, 35);
  assert.equal(b64.protein.perMealHighG, 35);
  assert.equal(b64.protein.label, "단백질 130~140g · 4회 분할(1회 35g)");
  assert.equal(b64.memberOneLiner, "단백질 130~140g(4회 분할) · 기초기 — 적자 없이 유지");
});

test("단백질 분할 — 3~4회, 한 끼 30~40g대(가벼운 체중은 3회 분할)", () => {
  const light = en.eliteNutritionForDay(
    baseInput({ currentWeightKg: 50, targetWeightKg: 50, dayType: "quality", trainingPhase: "cut" }),
  );
  assert.equal(light.protein.gPerKgLow, 2.0);
  assert.equal(light.protein.splits, 3, "50kg·고볼륨 120g 상한 → 3회 분할");
  assert.ok(light.protein.perMealLowG >= 30 && light.protein.perMealHighG <= 40, "한 끼 30~40g");
  for (const kg of [50, 55, 60, 64, 67, 70, 75, 80]) {
    for (const dayType of ["easy", "rest", "quality", "lsd"]) {
      const p = en.eliteNutritionForDay(baseInput({ currentWeightKg: kg, dayType, trainingPhase: "cut" }));
      assert.ok(p.protein.gPerKgLow >= 2.0 && p.protein.gPerKgHigh <= 2.5, `${kg}kg ${dayType} g/kg 2.0~2.5`);
      assert.ok(p.protein.splits >= 3 && p.protein.splits <= 4, `${kg}kg ${dayType} 분할 3~4회`);
      assert.ok(p.protein.gramsLow % 5 === 0 && p.protein.gramsHigh % 5 === 0, "5g 단위 반올림");
    }
  }
});

/* ------------------------------------------------------------------ */
/*  4. 주차 → 단계 매핑 · 타임라인 · 플래너 요약                       */
/* ------------------------------------------------------------------ */

test("trainingPhaseForWeek — 17주 플랜: 1~4주 기초기, 5~15주 정밀 컷팅(대회 12주 전~), 16~17주 테이퍼/레이스", () => {
  const phaseOfWeek = (i) =>
    i <= 3 ? "base" : i <= 6 ? "hills" : i <= 9 ? "endurance" : i <= 12 ? "vo2" : i <= 15 ? "specific" : "taper";
  const map = {};
  for (let i = 1; i <= 17; i += 1) {
    map[i] = en.trainingPhaseForWeek({ phase: phaseOfWeek(i), weekIndex: i, totalWeeks: 17 });
  }
  assert.equal(map[1], "base");
  assert.equal(map[4], "base", "대회 13주 전 → 기초기");
  assert.equal(map[5], "cut", "대회 12주 전 → 정밀 컷팅 시작");
  assert.equal(map[8], "cut", "대회 9주 전 → 정밀 컷팅");
  assert.equal(map[15], "cut", "특화 마지막 주");
  assert.equal(map[16], "taper", "테이퍼 1주차");
  assert.equal(map[17], "race", "레이스 주");
  // phase 가 taper 면 주차와 무관하게 taper
  assert.equal(en.trainingPhaseForWeek({ phase: "taper", weekIndex: 15, totalWeeks: 17 }), "taper");
  // 짧은 4주 플랜: 1~3주 컷, 4주 레이스
  assert.equal(en.trainingPhaseForWeek({ phase: "base", weekIndex: 1, totalWeeks: 4 }), "cut");
  assert.equal(en.trainingPhaseForWeek({ phase: "taper", weekIndex: 4, totalWeeks: 4 }), "race");
});

test("buildNutritionTimeline — 기초기 유지 → 정밀 컷팅 → 테이퍼 충전 → 대회 후 복귀", () => {
  const weekPhases = [];
  for (let i = 1; i <= 17; i += 1) {
    weekPhases.push({
      index: i,
      phase: i <= 3 ? "base" : i <= 6 ? "hills" : i <= 9 ? "endurance" : i <= 12 ? "vo2" : i <= 15 ? "specific" : "taper",
    });
  }
  const steps = en.buildNutritionTimeline({ weekPhases, totalWeeks: 17 });
  assert.deepEqual(
    steps.map((s) => [s.id, s.label, s.weeksLabel]),
    [
      ["base", "기초기 유지", "1~4주"],
      ["cut", "정밀 컷팅", "5~15주"],
      ["taper", "테이퍼 충전", "16~17주"],
      ["recovery", "대회 후 복귀", "2~4주"],
    ],
  );
  assert.match(steps[0].headline, /\+2~4%/);
  assert.match(steps[1].headline, /탄수 100% 충전/);
  assert.match(steps[1].headline, /−250~350kcal/);
  assert.match(steps[2].headline, /글리코겐/);

  // 6주 초단기 플랜 — 기초기 없음(컷부터), 테이퍼 1주
  const shortSteps = en.buildNutritionTimeline({
    weekPhases: [
      { index: 1, phase: "base" },
      { index: 2, phase: "base" },
      { index: 3, phase: "base" },
      { index: 4, phase: "base" },
      { index: 5, phase: "base" },
      { index: 6, phase: "taper" },
    ],
    totalWeeks: 6,
  });
  assert.equal(shortSteps.some((s) => s.id === "base"), false, "6주는 12주 전 안이라 기초기 없음");
  assert.deepEqual(
    shortSteps.map((s) => s.id),
    ["cut", "taper", "recovery"],
  );
});

test("buildEliteNutritionSummary — 플래너 요약 블록: 단백질 2.0~2.5 g/kg·분할, 4가지 날 전략, 타임라인", () => {
  const weekPhases = [];
  for (let i = 1; i <= 17; i += 1) {
    weekPhases.push({
      index: i,
      phase: i <= 3 ? "base" : i <= 6 ? "hills" : i <= 9 ? "endurance" : i <= 12 ? "vo2" : i <= 15 ? "specific" : "taper",
    });
  }
  const sum = en.buildEliteNutritionSummary({
    weightTier: "elite",
    gender: "male",
    currentWeightKg: 67,
    targetWeightKg: 64,
    weekPhases,
    totalWeeks: 17,
  });
  assert.equal(sum.tier, "elite");
  assert.equal(sum.tierLabel, "엘리트 · 선수권");
  assert.equal(sum.gapKg, 3);
  assert.equal(sum.needsLoss, true);
  assert.equal(sum.bodyFatRangeLabel, "체지방 참고 5~8%");
  assert.equal(sum.protein.gPerKgLow, 2.0);
  assert.equal(sum.protein.gPerKgHigh, 2.5);
  assert.equal(sum.protein.gramsLow, 135);
  assert.equal(sum.protein.gramsHigh, 170);
  assert.equal(sum.protein.splits, 4);
  assert.equal(sum.protein.ratioLabel, "2.0~2.5 g/kg");
  assert.equal(sum.dayStrategies.quality, "포인트 날 — 탄수 100% 충전 (컷 금지)");
  assert.equal(sum.dayStrategies.lsd, "LSD 날 — 탄수 100% 충전 (컷 금지)");
  assert.equal(sum.dayStrategies.easy, "이지런 날 — 가벼운 컷 −350kcal");
  assert.equal(sum.dayStrategies.rest, "휴식일 — 가벼운 컷 −350kcal · 단백질 위주");
  assert.deepEqual(sum.timeline.map((s) => s.id), ["base", "cut", "taper", "recovery"]);
  assert.equal(en.buildNutritionTimeline.length >= 1, true);
});

test("buildEliteNutritionSummary — 목표 체중 도달(감량 없음)이면 이지·휴식도 적자 없음(유지)", () => {
  const sum = en.buildEliteNutritionSummary({
    weightTier: "competitive",
    gender: "male",
    currentWeightKg: 66,
    targetWeightKg: 66,
    weekPhases: [{ index: 1, phase: "base" }],
    totalWeeks: 1,
  });
  assert.equal(sum.needsLoss, false);
  assert.equal(sum.dayStrategies.easy, "이지런 날 — 적자 없이 유지(목표 체중 도달)");
  assert.equal(sum.dayStrategies.rest, "휴식일 — 적자 없이 유지(목표 체중 도달)");
  assert.equal(sum.dayStrategies.quality, "포인트 날 — 탄수 100% 충전 (컷 금지)");
});

/* ------------------------------------------------------------------ */
/*  5. /my-plan 회원 실행 1줄 — 자격 조건 · dayType 매핑               */
/* ------------------------------------------------------------------ */

test("회원 실행 1줄 자격 — 「러닝+근력·보강운동」 또는 기록형·엘리트 배정 시에만", () => {
  assert.equal(en.isEliteNutritionEligible({ strengthIncluded: true, weightTier: "general" }), true);
  assert.equal(en.isEliteNutritionEligible({ strengthIncluded: false, weightTier: "general" }), false);
  assert.equal(en.isEliteNutritionEligible({ weightTier: "general" }), false);
  assert.equal(en.isEliteNutritionEligible({ strengthIncluded: false, weightTier: "competitive" }), true);
  assert.equal(en.isEliteNutritionEligible({ weightTier: "elite" }), true);
  assert.equal(en.isEliteNutritionEligible({ weightTier: null }), false);
});

test("nutritionDayTypeForKind — 플래너 날 종류 → easy/rest/quality/lsd", () => {
  assert.equal(en.nutritionDayTypeForKind("rest"), "rest");
  assert.equal(en.nutritionDayTypeForKind("long"), "lsd");
  for (const k of ["hills", "tempo", "threshold", "interval", "speed"]) {
    assert.equal(en.nutritionDayTypeForKind(k), "quality", `${k} → quality`);
  }
  assert.equal(en.nutritionDayTypeForKind("easy"), "easy");
  assert.equal(en.nutritionDayTypeForKind("recovery"), "easy");
  assert.equal(en.nutritionDayTypeForKind("race", true), "quality");
  assert.equal(en.nutritionDayTypeForKind("easy", true), "quality");
});

test("회원 1줄 — 공식·근거 노출 없이 실행만(단백질 g·분할 + 오늘의 전략)", () => {
  const q = en.eliteNutritionForDay(baseInput({ currentWeightKg: 67, dayType: "quality" }));
  assert.equal(q.memberOneLiner, "단백질 135~160g(4회 분할) · 포인트 날 탄수 충분히");
  assert.equal(/kcal\/kg|g\/kg|RER|MLSS|산화|%/.test(q.memberOneLiner), false, "공식·수치 근거 없음");

  const lsd = en.eliteNutritionForDay(baseInput({ dayType: "lsd" }));
  assert.equal(lsd.memberOneLiner, "단백질 135~160g(4회 분할) · LSD 날 탄수 충분히");

  const rest = en.eliteNutritionForDay(baseInput({ dayType: "rest" }));
  assert.equal(rest.memberOneLiner, "단백질 145~170g(4회 분할) · 휴식일 −350kcal 가벼운 컷");

  const taper = en.eliteNutritionForDay(baseInput({ trainingPhase: "taper", weeks: 1, dayType: "easy" }));
  assert.equal(taper.memberOneLiner, "단백질 135~145g(4회 분할) · 테이퍼 탄수 충전");

  const race = en.eliteNutritionForDay(baseInput({ trainingPhase: "race", weeks: 0, dayType: "quality" }));
  assert.equal(race.memberOneLiner, "단백질 135~160g(4회 분할) · 레이스 데이 탄수 100% 충전");
});

/* ------------------------------------------------------------------ */
/*  6. 하위호환 · 방어                                                 */
/* ------------------------------------------------------------------ */

test("하위호환 — weightTier 없음 → general · targetWeightKg 없음 → 감량 없음 · 알 수 없는 값 기본값", () => {
  const legacy = en.eliteNutritionForDay({
    currentWeightKg: 67,
    gender: "male",
    weeks: 16,
    dayType: "easy",
    trainingPhase: "base",
  });
  assert.equal(legacy.tier, "general");
  assert.equal(legacy.targetWeightKg, 67);
  assert.equal(legacy.gapKg, 0);
  assert.equal(legacy.needsLoss, false);
  assert.equal(legacy.energy.deficitKcal, 0);

  const weird = en.eliteNutritionForDay({
    weightTier: "unknown-tier",
    currentWeightKg: 67,
    targetWeightKg: null,
    gender: "unknown",
    weeks: -3,
    dayType: "unknown-day",
    trainingPhase: "unknown-phase",
  });
  assert.equal(weird.tier, "general");
  assert.equal(weird.gender, "male");
  assert.equal(weird.dayType, "easy");
  assert.equal(weird.phase, "base");
  assert.equal(weird.stage.id, "base");
  assert.ok(Number.isFinite(weird.protein.gramsLow) && Number.isFinite(weird.protein.gramsHigh));
});

test("비정상 체중(0·음수·NaN)도 NaN 없이 안전 계산", () => {
  for (const w of [0, -5, Number.NaN]) {
    const p = en.eliteNutritionForDay(baseInput({ currentWeightKg: w, targetWeightKg: null }));
    assert.equal(Number.isNaN(p.protein.gramsLow), false);
    assert.equal(Number.isNaN(p.protein.gramsHigh), false);
    assert.equal(p.currentWeightKg, 0);
    assert.equal(p.needsLoss, false);
  }
});

test("감량 여지 0.5kg 미만은 감량 없음으로 처리(반올림 경계)", () => {
  const tiny = en.eliteNutritionForDay(baseInput({ currentWeightKg: 64.4, targetWeightKg: 64, dayType: "easy" }));
  assert.equal(tiny.needsLoss, false);
  assert.equal(tiny.energy.deficitKcal, 0);
  const enough = en.eliteNutritionForDay(baseInput({ currentWeightKg: 64.5, targetWeightKg: 64, dayType: "easy" }));
  assert.equal(enough.needsLoss, true);
  assert.ok(enough.energy.deficitKcal > 0);
});
