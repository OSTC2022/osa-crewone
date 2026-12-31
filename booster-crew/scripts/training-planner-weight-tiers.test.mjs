/**
 * lib/training-planner.ts — 수준별 러너 적정 체중(BMI) · 체지방률 참고 기준 단위 테스트
 *   실행: node --test scripts/training-planner-weight-tiers.test.mjs   (booster-crew 폴더에서)
 *
 *  · general(일반 건강) / competitive(기록형·서브3) / elite(엘리트·선수권, 세계 실측 레이싱 범위)
 *  · 182cm/67kg 남성: 일반 66.2~76.2 · 기록형 62.9~69.6 · 엘리트 58.0~63.6 (3.4kg 여지)
 *  · 안전 하한: general·competitive 18.5 유지 / elite 17.5
 *  · 주당 감량 상한(0.7%/주 · 최대 0.5kg/주) 유지 · 체지방 참고 범위·안내 문구
 *  · 목표 기록 연동 수준 제안(suggestWeightTierForGoal)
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

const planner = await import("../lib/training-planner.ts");
const patterns = await import("../lib/training-planner-patterns.ts");

const BASE = {
  athleteName: "테스트회원",
  goalDistance: "full",
  goalSeconds: 3 * 3600 + 30 * 60,
  currentDistance: null,
  currentSeconds: null,
  weeklyKm: null,
  daysPerWeek: 5,
  pointDays: ["목", "일"],
  gender: "male",
  heightCm: 182,
  weightKg: 67,
  strengthLevel: 3,
  muscleCondition: "good",
  age: 39,
  bodyFatPct: null,
  maxHr: null,
  duration: "4m",
  startDate: "2026-12-28",
};

/* ── 1. 세 수준 기준값 (182cm / 67kg 남성) ─────────────────── */

test("general(일반 건강) 남 182/67 — 66.2~76.2kg · 체지방 12~18% · 감량 불필요", () => {
  const w = planner.analyzeRunnerBody({ ...BASE, weightTier: "general" }, 17);
  assert.equal(w.tier, "general");
  assert.equal(w.tierLabel, "일반 건강");
  assert.equal(w.band.lowBmi, 20.0);
  assert.equal(w.band.highBmi, 23.0);
  assert.equal(w.band.lowKg, 66.2);
  assert.equal(w.band.highKg, 76.2);
  assert.equal(w.band.bodyFatLow, 12);
  assert.equal(w.band.bodyFatHigh, 18);
  assert.equal(w.band.floor, 18.5);
  assert.equal(w.status, "maintain");
  assert.equal(w.recommendedLossKg, 0);
  assert.equal(w.tierSafetyNote, null);
  assert.match(w.bmiBodyFatNote, /BMI는 근육량을 구분하지 못하므로 체지방률과 함께 참고/);
});

test("수준 미지정(기존 플랜·프리셋)은 general 로 하위호환 — 기존 단일 밴드와 동일", () => {
  const w = planner.analyzeRunnerBody({ ...BASE, weightTier: undefined }, 17);
  assert.equal(w.tier, "general");
  assert.equal(w.band.lowBmi, patterns.RUNNER_BMI_BAND.male.low);
  assert.equal(w.band.highBmi, patterns.RUNNER_BMI_BAND.male.high);
  assert.equal(w.band.highKg, 76.2);
});

test("competitive(기록형·서브3) 남 182/67 — 62.9~69.6kg · 체지방 8~12% · 범위 이내", () => {
  const w = planner.analyzeRunnerBody({ ...BASE, weightTier: "competitive" }, 17);
  assert.equal(w.tierLabel, "기록형 · 서브3");
  assert.equal(w.band.lowBmi, 19.0);
  assert.equal(w.band.highBmi, 21.0);
  assert.equal(w.band.lowKg, 62.9);
  assert.equal(w.band.highKg, 69.6);
  assert.equal(w.band.bodyFatLow, 8);
  assert.equal(w.band.bodyFatHigh, 12);
  assert.equal(w.band.floor, 18.5);
  assert.equal(w.status, "maintain");
  assert.equal(w.recommendedLossKg, 0);
  assert.equal(w.tierSafetyNote, null);
});

test("competitive(기록형·서브3) 여 — BMI 18.5~20.5 · 체지방 16~20%", () => {
  const w = planner.analyzeRunnerBody({ ...BASE, gender: "female", heightCm: 165, weightKg: 55, weightTier: "competitive" }, 17);
  assert.equal(w.band.lowBmi, 18.5);
  assert.equal(w.band.highBmi, 20.5);
  assert.equal(w.band.lowKg, 50.4);
  assert.equal(w.band.highKg, 55.8);
  assert.equal(w.band.bodyFatLow, 16);
  assert.equal(w.band.bodyFatHigh, 20);
  assert.equal(w.status, "maintain");
});

test("elite(엘리트·선수권) 남 182/67 — 58.0~63.6kg · 체지방 5~8% · 여지 3.4kg", () => {
  const w = planner.analyzeRunnerBody({ ...BASE, weightTier: "elite" }, 17);
  assert.equal(w.tier, "elite");
  assert.equal(w.tierLabel, "엘리트 · 선수권");
  assert.equal(w.band.lowBmi, 17.5);
  assert.equal(w.band.highBmi, 19.2);
  assert.equal(w.band.lowKg, 58.0);
  assert.equal(w.band.highKg, 63.6);
  assert.equal(w.band.bodyFatLow, 5);
  assert.equal(w.band.bodyFatHigh, 8);
  assert.equal(w.band.floor, 17.5);
  assert.equal(w.status, "loss");
  // 0.5kg 단위 내림 권장 감량 = 3.0kg → 목표 64.0kg (여지 3.4kg)
  assert.equal(w.recommendedLossKg, 3);
  assert.equal(w.targetKg, 64.0);
  assert.ok(w.rationale.some((line) => line.includes("3.4kg 여지")), w.rationale.join(" / "));
  assert.ok(w.weeklyRateKg > 0 && w.weeklyRateKg <= 0.5);
  assert.equal(w.tierSafetyNote, patterns.ELITE_SAFETY_NOTE);
  assert.match(w.tierSafetyNote, /전문 선수권 레이싱 범위 — RED-S·피로골절 예방을 위해 주기적인 체성분·혈액·코치 모니터링 병행 권장/);
});

test("elite(엘리트·선수권) 여 — BMI 17.5~19.0 · 체지방 10~14%", () => {
  const w = planner.analyzeRunnerBody({ ...BASE, gender: "female", heightCm: 165, weightKg: 50, weightTier: "elite" }, 17);
  assert.equal(w.band.lowBmi, 17.5);
  assert.equal(w.band.highBmi, 19.0);
  assert.equal(w.band.lowKg, 47.6);
  assert.equal(w.band.highKg, 51.7);
  assert.equal(w.band.bodyFatLow, 10);
  assert.equal(w.band.bodyFatHigh, 14);
  assert.equal(w.band.floor, 17.5);
  assert.equal(w.status, "maintain");
  // 엘리트 + 목표 BMI 18.4(<18.5) → 1줄 안전 안내
  assert.equal(w.tierSafetyNote, patterns.ELITE_SAFETY_NOTE);
});

/* ── 2. 안전 하한 — general·competitive 18.5 / elite 17.5 ──── */

test("일반·기록형은 BMI 18.5 미만이면 저체중(감량 금지) — 하한 유지", () => {
  for (const tier of ["general", "competitive"]) {
    const w = planner.analyzeRunnerBody({ ...BASE, heightCm: 175, weightKg: 55, weightTier: tier }, 17);
    assert.ok(w.bmi < 18.5, `${tier} bmi=${w.bmi}`);
    assert.equal(w.status, "underweight", tier);
    assert.equal(w.recommendedLossKg, 0);
    assert.equal(w.targetKg, 55);
    assert.ok(w.warnings.some((t) => t.includes("저체중") && t.includes("18.5 미만")), tier);
    assert.equal(w.tierSafetyNote, null, `${tier} 에서는 엘리트 안전 안내 없음`);
  }
});

test("엘리트는 BMI 17.5~18.5 구간을 저체중으로 막지 않고 감량 범위로 허용", () => {
  const w = planner.analyzeRunnerBody({ ...BASE, heightCm: 175, weightKg: 55, weightTier: "elite" }, 17);
  assert.ok(w.bmi > 17.5 && w.bmi < 18.5); // 17.96
  assert.notEqual(w.status, "underweight");
  assert.ok(!w.warnings.some((t) => t.includes("저체중")));
  assert.equal(w.tierSafetyNote, patterns.ELITE_SAFETY_NOTE); // 목표 BMI 18.0 < 18.5
});

test("엘리트라도 BMI 17.5 미만이면 저체중(감량 금지) + 경고", () => {
  const w = planner.analyzeRunnerBody({ ...BASE, heightCm: 175, weightKg: 53, weightTier: "elite" }, 17);
  assert.ok(w.bmi < 17.5);
  assert.equal(w.status, "underweight");
  assert.equal(w.recommendedLossKg, 0);
  assert.ok(w.warnings.some((t) => t.includes("저체중") && t.includes("17.5 미만")));
});

/* ── 3. 안전 감량 속도 상한 유지 ────────────────────────────── */

test("엘리트 과체중도 주당 감량 상한(0.7%/주 · 최대 0.5kg/주)과 0.5kg 단위 유지", () => {
  const w = planner.analyzeRunnerBody({ ...BASE, heightCm: 182, weightKg: 90, weightTier: "elite" }, 26);
  assert.equal(w.status, "loss");
  assert.ok(w.weeklyRateKg <= 0.5);
  assert.ok(w.weeklyRateKg <= 90 * 0.007 + 1e-9);
  assert.ok(w.recommendedLossKg <= w.weeklyRateKg * 26 + 0.001);
  assert.ok(w.recommendedLossKg % 0.5 === 0);
  assert.match(w.safeRateNote, /체중의 0\.7%\/주 · 최대 0\.5kg\/주/);
});

/* ── 4. 체지방률 참고 범위 비교 ─────────────────────────────── */

test("선택 입력 체지방률을 수준별 참고 범위와 비교해 한 줄로 알려준다", () => {
  const high = planner.analyzeRunnerBody({ ...BASE, weightTier: "elite", bodyFatPct: 9 }, 17);
  assert.equal(high.bodyFatPct, 9);
  assert.match(high.bodyFatNote, /입력 체지방률 9% — 엘리트 · 선수권 참고 범위\(5~8%\) 참고 범위보다 높음/);
  const inRange = planner.analyzeRunnerBody({ ...BASE, weightTier: "elite", bodyFatPct: 6 }, 17);
  assert.match(inRange.bodyFatNote, /참고 범위 이내/);
  const low = planner.analyzeRunnerBody({ ...BASE, weightTier: "competitive", bodyFatPct: 6 }, 17);
  assert.match(low.bodyFatNote, /기록형 · 서브3 참고 범위\(8~12%\) 참고 범위보다 낮음/);
  const none = planner.analyzeRunnerBody({ ...BASE, weightTier: "elite", bodyFatPct: null }, 17);
  assert.equal(none.bodyFatPct, null);
  assert.equal(none.bodyFatNote, null);
});

/* ── 5. 목표 기록 연동 수준 제안 ────────────────────────────── */

test("목표 기록으로 수준을 제안한다 (풀 3:00 → 기록형 / 풀 2:30 → 엘리트 / 풀 4:00 → 일반)", () => {
  assert.equal(planner.suggestWeightTierForGoal("full", 3 * 3600), "competitive");
  assert.equal(planner.suggestWeightTierForGoal("full", 2 * 3600 + 50 * 60), "competitive");
  assert.equal(planner.suggestWeightTierForGoal("full", 2 * 3600 + 30 * 60), "elite");
  assert.equal(planner.suggestWeightTierForGoal("half", 1 * 3600 + 20 * 60), "competitive");
  assert.equal(planner.suggestWeightTierForGoal("full", 4 * 3600), "general");
  assert.equal(planner.suggestWeightTierForGoal("full", 0), "general");
});

/* ── 6. 플랜 생성에 수준 반영 · 검증 ────────────────────────── */

test("buildTrainingPlan 이 weightTier 를 보존하고 weight 분석에 반영한다", () => {
  const plan = planner.buildTrainingPlan({ ...BASE, weightTier: "elite" });
  assert.equal(plan.input.weightTier, "elite");
  assert.equal(plan.weight.tier, "elite");
  assert.equal(plan.weight.band.highKg, 63.6);
  assert.equal(plan.weight.tierSafetyNote, patterns.ELITE_SAFETY_NOTE);
  // 수준 미지정 입력도 general 로 정규화
  const legacy = planner.buildTrainingPlan({ ...BASE, weightTier: undefined });
  assert.equal(legacy.input.weightTier, "general");
  assert.equal(legacy.weight.band.highKg, 76.2);
});

test("validatePlannerInput — 잘못된 weightTier 는 에러", () => {
  const bad = planner.validatePlannerInput({ ...BASE, weightTier: "superhuman" });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.ok(bad.errors.some((e) => e.includes("체중 기준 수준")));
  const ok = planner.validatePlannerInput({ ...BASE, weightTier: "elite" });
  assert.equal(ok.ok, true);
});
