/**
 * lib/condition-scoring.ts 단위 테스트
 *   실행: node --test scripts/condition-scoring.test.mjs   (booster-crew 폴더에서)
 *
 *  · 일별 컨디션 점수(0~100) · 증상/통증 감점 · 피로골절 상한
 *  · 주간 합산 점수 → 등급·다음 주 볼륨/강도 조정안(80↑ 정상, 60~79 주의, 40~59 높은 주의, 40↓ 회복)
 *  · 누적 피로 · 지속 통증 · 피로골절 → 회복 주간
 *  · plan_json.dailyConditionsByDate 정규화 · 다음 주 일정(PlannerDay) 자동 조정 · 오버뷰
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

const cs = await import("../lib/condition-scoring.ts");

const rec = (date, condition, symptoms = [], painAreas = []) => ({
  date,
  condition,
  symptoms,
  painAreas,
  updatedAt: "2027-01-02T00:00:00.000Z",
});

const DAY = (overrides = {}) => ({
  date: "2027-01-05",
  weekday: "화",
  kind: "easy",
  kindLabel: "이지런",
  isKey: false,
  isRace: false,
  title: "이지런 9km",
  main: ["1️⃣ 워밍업: 조깅 10분"],
  paceText: "5'00\"~6'00\"/km",
  hrText: "130~145bpm (Z2)",
  distanceKm: 9,
  durationMin: 55,
  note: null,
  strength: null,
  ...overrides,
});

test("일별 점수 — 좋음>보통>피곤>통증, 증상·통증 부위는 감점, 0~100 범위", () => {
  assert.equal(cs.scoreDailyCondition(rec("2027-01-01", "good")), 90);
  assert.equal(cs.scoreDailyCondition(rec("2027-01-01", "normal")), 75);
  assert.equal(cs.scoreDailyCondition(rec("2027-01-01", "tired")), 55);
  assert.equal(cs.scoreDailyCondition(rec("2027-01-01", "pain")), 35);
  // 증상 1개 감점
  assert.ok(cs.scoreDailyCondition(rec("2027-01-01", "good", ["sleep"])) < 90);
  assert.ok(cs.scoreDailyCondition(rec("2027-01-01", "good", ["sleep", "niggle"])) < 85);
  // 통증 부위는 점수 상한(55) — 컨디션 좋음이어도 통증 부위가 있으면 안정 등급이 되지 않는다
  const withPain = cs.scoreDailyCondition(rec("2027-01-01", "good", [], ["calf"]));
  assert.ok(withPain <= 55 && withPain > 0);
  // 피로골절 의심은 더 낮은 상한(25)
  const sf = cs.scoreDailyCondition(rec("2027-01-01", "good", [], ["stress_fracture"]));
  assert.ok(sf <= 25 && sf >= 0);
  // 아무것도 없는 빈 기록은 0
  assert.equal(cs.scoreDailyCondition(rec("2027-01-01", null, [], [])), 0);
});

test("주간 합산 — 좋음 3일 = 안정(볼륨 100%·강도 유지), 보통 = 주의(-5~-10%·강도 유지)", () => {
  const steady = cs.summarizeConditionWindow({
    startDate: "2026-12-28",
    endDate: "2027-01-03",
    records: {
      "2026-12-28": rec("2026-12-28", "good"),
      "2026-12-29": rec("2026-12-29", "good"),
      "2026-12-30": rec("2026-12-30", "good"),
    },
  });
  assert.equal(steady.hasData, true);
  assert.equal(steady.score, 90);
  assert.equal(steady.grade, "steady");
  assert.equal(steady.adjustment.volumePct, 100);
  assert.equal(steady.adjustment.intensityAction, "keep");

  const caution = cs.summarizeConditionWindow({
    startDate: "2026-12-28",
    endDate: "2027-01-03",
    records: {
      "2026-12-28": rec("2026-12-28", "normal"),
      "2026-12-29": rec("2026-12-29", "normal"),
    },
  });
  assert.equal(caution.grade, "caution");
  assert.ok(caution.adjustment.volumePct >= 90 && caution.adjustment.volumePct <= 95, "볼륨 -5~-10%");
  assert.equal(caution.adjustment.intensityAction, "keep", "강도 유지");
});

test("주간 합산 — 피곤/증상 누적 → 높은 주의(볼륨 -15~-20%·고강도 완화), 낮은 점수 → 회복 주간", () => {
  const highCaution = cs.summarizeConditionWindow({
    startDate: "2026-12-28",
    endDate: "2027-01-03",
    records: {
      "2026-12-28": rec("2026-12-28", "tired"),
      "2026-12-29": rec("2026-12-29", "tired"),
    },
  });
  assert.equal(highCaution.grade, "high_caution");
  assert.ok(highCaution.adjustment.volumePct >= 80 && highCaution.adjustment.volumePct <= 85);
  assert.equal(highCaution.adjustment.intensityAction, "soften");

  const recovery = cs.summarizeConditionWindow({
    startDate: "2026-12-28",
    endDate: "2027-01-03",
    records: {
      "2026-12-28": rec("2026-12-28", "pain"),
      "2026-12-29": rec("2026-12-29", "tired"),
      "2026-12-30": rec("2026-12-30", "tired"),
      "2026-12-31": rec("2026-12-31", "pain"),
    },
  });
  assert.equal(recovery.grade, "recovery");
  assert.equal(recovery.adjustment.volumePct, 75);
  assert.equal(recovery.adjustment.intensityAction, "recovery");
  assert.equal(recovery.adjustment.isRecoveryWeek, true);
});

test("지속 통증(통증 2일↑) · 피로골절 의심 → 점수와 무관하게 회복 주간 + 의료 안내", () => {
  const persistent = cs.summarizeConditionWindow({
    startDate: "2026-12-28",
    endDate: "2027-01-03",
    records: {
      "2026-12-28": rec("2026-12-28", "good", [], ["calf"]),
      "2026-12-29": rec("2026-12-29", "good"),
      "2026-12-30": rec("2026-12-30", "good", [], ["calf"]),
    },
  });
  assert.equal(persistent.flags.persistentPain, true);
  assert.equal(persistent.grade, "recovery");
  assert.ok(persistent.score <= 39);

  const sf = cs.summarizeConditionWindow({
    startDate: "2026-12-28",
    endDate: "2027-01-03",
    records: {
      "2026-12-28": rec("2026-12-28", "good", [], ["stress_fracture"]),
      "2026-12-29": rec("2026-12-29", "good"),
      "2026-12-30": rec("2026-12-30", "good"),
    },
  });
  assert.equal(sf.flags.hasStressFracture, true);
  assert.equal(sf.grade, "recovery");
  assert.equal(sf.adjustment.medicalReferral, true);
  assert.ok(sf.score <= 25);
  assert.match(sf.adjustment.detail, /진료|중단/);
});

test("기록 없음 → hasData false, score null", () => {
  const none = cs.summarizeConditionWindow({ startDate: "2026-12-28", endDate: "2027-01-03", records: {} });
  assert.equal(none.hasData, false);
  assert.equal(none.score, null);
  assert.equal(none.grade, null);
});

test("정규화 — plan_json.dailyConditionsByDate 원본(문자열·잘못된 값)을 안전하게 읽는다", () => {
  const raw = JSON.stringify({
    "2027-01-02": { condition: "good", symptoms: ["sleep", "bogus"], painAreas: ["calf", "nope"], updatedAt: "x" },
    "2027-01-03": { condition: "unknown" },
    "bad-date": { condition: "good" },
    bad: null,
  });
  const normalized = cs.normalizeDailyConditionsByDate(raw);
  assert.deepEqual(Object.keys(normalized), ["2027-01-02"]);
  assert.deepEqual(normalized["2027-01-02"].symptoms, ["sleep"]);
  assert.deepEqual(normalized["2027-01-02"].painAreas, ["calf"]);
  assert.deepEqual(cs.normalizeDailyConditionsByDate("not json"), {});
  assert.deepEqual(cs.normalizeDailyConditionsByDate(null), {});
});

test("다음 주 일정 자동 조정 — 볼륨 비율만큼 거리·시간 축소, 고강도 완화, 회복 주간은 회복 조깅/휴식", () => {
  const days = [
    DAY({ date: "2027-01-05", kind: "interval", kindLabel: "인터벌", title: "인터벌 6×800m", distanceKm: 10, durationMin: 60 }),
    DAY({ date: "2027-01-06", kind: "easy", kindLabel: "이지런", title: "이지런 8km", distanceKm: 8, durationMin: 45 }),
    DAY({ date: "2027-01-07", kind: "rest", kindLabel: "휴식", title: "휴식", distanceKm: 0, durationMin: null }),
    DAY({ date: "2027-01-10", kind: "race", kindLabel: "레이스", title: "대회", distanceKm: 10, durationMin: 50, isRace: true }),
  ];

  // 주의(-10%·강도 유지): 거리·시간만 축소, 인터벌 유지
  const caution = cs.applyConditionAdjustmentToDays(days, {
    grade: "caution",
    gradeLabel: "주의",
    volumePct: 90,
    intensityAction: "keep",
    intensityLabel: "강도 유지",
    shortLabel: "볼륨 90% · 강도 유지",
    headline: "볼륨 90% · 강도 유지",
    detail: "",
    isRecoveryWeek: false,
    medicalReferral: false,
  });
  assert.equal(caution[0].kind, "interval");
  assert.ok(Math.abs(caution[0].distanceKm - 9) < 0.01, "10km → 9km");
  assert.ok(Math.abs(caution[1].distanceKm - 7) < 0.01, "8km → 7km");
  assert.equal(caution[2].kind, "rest");
  assert.equal(caution[3].distanceKm, 10, "레이스 데이는 바꾸지 않는다");
  assert.ok(caution[0].note.includes("컨디션 자동 조절"));

  // 높은 주의(-15%·고강도 완화): 인터벌 → 템포, 페이스 10초 완화
  const highCaution = cs.applyConditionAdjustmentToDays(days, {
    grade: "high_caution",
    gradeLabel: "높은 주의",
    volumePct: 85,
    intensityAction: "soften",
    intensityLabel: "고강도 완화",
    shortLabel: "볼륨 85% · 고강도 완화",
    headline: "볼륨 85% · 고강도 완화",
    detail: "",
    isRecoveryWeek: false,
    medicalReferral: false,
  });
  assert.equal(highCaution[0].kind, "tempo");
  assert.ok(Math.abs(highCaution[0].distanceKm - 8.5) < 0.01);
  assert.ok(highCaution[0].paceText !== days[0].paceText);

  // 회복 주간(-25%·고강도 → 회복 조깅/휴식)
  const recovery = cs.applyConditionAdjustmentToDays(days, {
    grade: "recovery",
    gradeLabel: "회복 필요",
    volumePct: 75,
    intensityAction: "recovery",
    intensityLabel: "회복 주간",
    shortLabel: "볼륨 75% · 회복 주간",
    headline: "회복 주간",
    detail: "",
    isRecoveryWeek: true,
    medicalReferral: false,
  });
  assert.equal(recovery[0].kind, "recovery");
  assert.ok(recovery[0].distanceKm > 0 && recovery[0].distanceKm < days[0].distanceKm);
  assert.ok(Math.abs(recovery[1].distanceKm - 6) < 0.01, "8km × 75% = 6km");
  assert.equal(recovery[2].kind, "rest");
});

test("적용 대상 주 — 진행 중이면 직전 주 기록 → 다음 주, 시작 전이면 시작 전 기록 → 첫 주", () => {
  const weeks = [
    { index: 1, startDate: "2027-01-04", endDate: "2027-01-10", conditionAdjusted: false },
    { index: 2, startDate: "2027-01-11", endDate: "2027-01-17", conditionAdjusted: false },
  ];
  // 1/2 시작 전 기록 → 1주차에 반영
  const pre = cs.buildConditionOverview({
    weeks,
    totalWeeks: 2,
    today: "2027-01-02",
    records: { "2027-01-02": rec("2027-01-02", "tired") },
  });
  assert.equal(pre.isPreStart, true);
  assert.equal(pre.targetWeekIndex, 1);
  assert.equal(pre.summary.hasData, true);
  assert.equal(pre.summary.grade, "high_caution");

  // 1/5(1주차) 기록 → 2주차에 반영
  const ongoing = cs.buildConditionOverview({
    weeks,
    totalWeeks: 2,
    today: "2027-01-05",
    records: { "2027-01-05": rec("2027-01-05", "good") },
  });
  assert.equal(ongoing.currentWeekIndex, 1);
  assert.equal(ongoing.targetWeekIndex, 2);
  assert.equal(ongoing.summary.score, 90);

  // 마지막 주차 → 다음 주 없음
  const last = cs.buildConditionOverview({
    weeks,
    totalWeeks: 2,
    today: "2027-01-12",
    records: { "2027-01-12": rec("2027-01-12", "good") },
  });
  assert.equal(last.isLastWeek, true);
  assert.equal(last.targetWeekIndex, null);
});

test("서버 반영 — prepareMemberPlan 이 plan_json.dailyConditionsByDate 로 다음 주를 자동 조정한다", async () => {
  const ap = await import("../lib/assigned-training-plans.ts");
  const tp = await import("../lib/training-planner.ts");
  const input = {
    athleteName: "테스트회원",
    goalDistance: "10k",
    goalSeconds: 50 * 60,
    currentDistance: null,
    currentSeconds: null,
    weeklyKm: null,
    daysPerWeek: 4,
    pointDays: ["화", "일"],
    gender: "male",
    heightCm: 175,
    weightKg: 65,
    weightTier: "general",
    strengthLevel: 2,
    muscleCondition: "good",
    age: 40,
    bodyFatPct: null,
    maxHr: null,
    duration: "4m",
    startDate: "2027-01-04",
  };
  const plan = tp.buildTrainingPlan(input);
  plan.selfGenerated = true;
  plan.strengthIncluded = false;
  // 1주차에 아킬레스 통증 기록 → 2주차가 회복/완화 조정되어야 한다
  plan.dailyConditionsByDate = {
    "2027-01-05": rec("2027-01-05", "pain", [], ["achilles"]),
  };
  const lastWeek = plan.weeks[plan.weeks.length - 1];
  const row = {
    id: "plan-cond-test",
    member_id: "m1",
    assigned_by: null,
    title: "10K 50분",
    goal_event: "10k",
    goal_time_sec: 3000,
    weeks: plan.weeksCount,
    start_date: "2027-01-04",
    race_date: lastWeek.endDate,
    plan_json: plan,
    completed_dates: [],
    status: "active",
    delivery_mode: "full",
    released_until_week: plan.weeksCount,
    created_at: "2027-01-01T00:00:00.000Z",
    updated_at: "2027-01-01T00:00:00.000Z",
  };
  const member = ap.buildMemberAssignedPlan(row, "2027-01-05", { isAdmin: true });
  assert.ok(member, "플랜 생성");
  const w1 = member.plan.weeks[0];
  const w2 = member.plan.weeks[1];
  assert.equal(w1.conditionAdjusted ?? false, false, "1주차는 직전 주가 없어 조정 없음");
  assert.equal(w2.conditionAdjusted, true, "2주차는 1주차 아킬레스 기록으로 자동 조정");
  assert.ok(w2.conditionScore != null && w2.conditionScore <= 39);
  assert.ok(w2.days.some((d) => (d.note ?? "").includes("컨디션 자동 조절")));
  assert.equal(member.dailyConditionsByDate["2027-01-05"].painAreas[0], "achilles");
});
