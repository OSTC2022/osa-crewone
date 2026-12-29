/**
 * 크루원 「주간 적응형 코칭」 단위 테스트 (063_weekly_adaptive_coaching)
 *   실행: node --test scripts/training-planner-adaptive.test.mjs   (booster-crew 폴더에서)
 *
 *  · 추천 규칙: pain → -25% 회복 / tired·수행률<70% → -15% 완화 / good·90%+·비테이퍼 → +5% / 그 외 유지 / 테이퍼 증량 금지
 *  · 조정 엔진: 거리 0.5km 반올림 · 고강도 1단계 완화 · 회복 주간 대체 · 테이퍼 증량 차단
 *  · 완료율(휴식일 제외) · 가민 실적 요약(러닝만 · 미연동/0건 정직 표시) · 조정본 검증
 *  · 063 주간 공개 마스킹: 미공개 주차 days 응답 제외 · 조정본 대체 · 코치 메모 · 잠긴 오늘 카드
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const base = path.join(root, specifier.slice(2));
      for (const ext of ["", ".ts", ".tsx", "/index.ts"]) {
        if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const ad = await import("../lib/training-planner-adaptive.ts");
const ap = await import("../lib/assigned-training-plans.ts");
const tp = await import("../lib/training-planner.ts");

function makePlan(startDate = "2026-12-28", duration = "4m") {
  return tp.buildTrainingPlan({
    athleteName: "테스트회원",
    goalDistance: "full",
    goalSeconds: 3 * 3600 + 30 * 60,
    currentDistance: null,
    currentSeconds: null,
    weeklyKm: null,
    daysPerWeek: 5,
    pointDays: ["목", "일"],
    gender: "male",
    heightCm: 175,
    weightKg: 72,
    strengthLevel: 3,
    muscleCondition: "good",
    age: null,
    bodyFatPct: null,
    maxHr: null,
    duration,
    startDate,
  });
}

function cloneDays(days) {
  return days.map((d) => ({ ...d, main: [...d.main] }));
}

/* ------------------------------------------------------------------ */
/*  거리 반올림 · 페이스                                                */
/* ------------------------------------------------------------------ */

test("roundKm — 0.5km 단위로 깔끔하게 반올림 (0보다 크면 최소 0.5km)", () => {
  assert.equal(ad.roundKm(0), 0);
  assert.equal(ad.roundKm(-3), 0);
  assert.equal(ad.roundKm(0.2), 0.5);
  assert.equal(ad.roundKm(0.24), 0.5);
  assert.equal(ad.roundKm(8.4), 8.5);
  assert.equal(ad.roundKm(10.25), 10.5);
  assert.equal(ad.roundKm(7.0), 7);
  assert.equal(ad.roundKm(9.99), 10);
  // 모든 결과가 0.5의 배수
  for (const v of [1.1, 2.6, 3.3, 4.9, 12.74, 15.2, 21.2]) {
    const r = ad.roundKm(v);
    assert.equal(Math.round(r * 2) / 2, r, `${v} → ${r}`);
  }
});

test("shiftPaceText — m:ss 페이스에 초를 더해 느리게 (형식 유지)", () => {
  assert.equal(ad.shiftPaceText("T 4:35~4:40/km · 3km × 2", 10), "T 4:45~4:50/km · 3km × 2");
  assert.equal(ad.shiftPaceText("E 6:10 → 후반 M 5:20", 10), "E 6:20 → 후반 M 5:30");
  assert.equal(ad.shiftPaceText("4:55/km", 12), "5:07/km");
  assert.equal(ad.shiftPaceText(null, 10), null);
  assert.equal(ad.parsePaceToSec("4:35"), 275);
  assert.equal(ad.formatPaceSec(312), "5:12");
  assert.equal(ad.formatPacePerKm(312), "5:12/km");
});

/* ------------------------------------------------------------------ */
/*  추천 규칙                                                           */
/* ------------------------------------------------------------------ */

test("추천 규칙 — pain → 회복 -25% (고강도 대체 · 통증 체크 안내)", () => {
  const r = ad.recommendAdjustment({ completionRate: 1, memberCondition: "pain", isTaper: false });
  assert.equal(r.kind, "reduce_25_recovery");
  assert.match(r.reason, /통증/);
  // 통증은 컨디션이 좋아도(수행률 100%) 회복 주간이 우선
  const r2 = ad.recommendAdjustment({ completionRate: 0.95, memberCondition: "pain", isTaper: false });
  assert.equal(r2.kind, "reduce_25_recovery");
});

test("추천 규칙 — tired 또는 수행률 70% 미만 → -15% 완화", () => {
  assert.equal(ad.recommendAdjustment({ completionRate: 0.95, memberCondition: "tired", isTaper: false }).kind, "reduce_15");
  const low = ad.recommendAdjustment({ completionRate: 0.69, memberCondition: "normal", isTaper: false });
  assert.equal(low.kind, "reduce_15");
  assert.match(low.reason, /70% 미만/);
  assert.equal(ad.recommendAdjustment({ completionRate: 0.7, memberCondition: "normal", isTaper: false }).kind, "keep");
  assert.equal(ad.recommendAdjustment({ completionRate: 0.69, memberCondition: "good", isTaper: false }).kind, "reduce_15");
});

test("추천 규칙 — good + 수행률 90% 이상 + 비테이퍼 → +5%, 테이퍼면 유지(증량 금지)", () => {
  assert.equal(ad.recommendAdjustment({ completionRate: 0.9, memberCondition: "good", isTaper: false }).kind, "boost_5");
  assert.equal(ad.recommendAdjustment({ completionRate: 0.89, memberCondition: "good", isTaper: false }).kind, "keep");
  assert.equal(ad.recommendAdjustment({ completionRate: 0.95, memberCondition: "normal", isTaper: false }).kind, "keep");
  const taper = ad.recommendAdjustment({ completionRate: 1, memberCondition: "good", isTaper: true });
  assert.equal(taper.kind, "keep");
  assert.match(taper.reason, /테이퍼/);
});

test("테이퍼 판정 — 대회 직전 2주 또는 phase=taper", () => {
  const plan = makePlan("2026-12-28", "4m");
  const total = plan.weeks.length;
  assert.equal(ad.isTaperWeek({ phase: "taper", index: total - 3 }, total), true);
  assert.equal(ad.isTaperWeek({ phase: "specific", index: total - 1 }, total), true);
  assert.equal(ad.isTaperWeek({ phase: "specific", index: total }, total), true);
  assert.equal(ad.isTaperWeek({ phase: "specific", index: Math.max(1, total - 2) }, total), false);
});

/* ------------------------------------------------------------------ */
/*  완료율                                                              */
/* ------------------------------------------------------------------ */

test("완료율 — 휴식일 제외한 실제 훈련일 기준, 완료 체크 반영", () => {
  const plan = makePlan("2026-12-28", "1m");
  const week = plan.weeks[0];
  const scheduled = week.days.filter((d) => d.kind !== "rest" && d.distanceKm > 0);
  assert.ok(scheduled.length >= 3, "훈련일이 최소 3일은 있어야 함");
  assert.ok(scheduled.length < 7, "휴식일은 제외되어야 함");
  const none = ad.summarizeWeekCompletion(week.days, []);
  assert.equal(none.scheduledCount, scheduled.length);
  assert.equal(none.completedCount, 0);
  assert.equal(none.completionRate, 0);

  const half = ad.summarizeWeekCompletion(week.days, scheduled.slice(0, 2).map((d) => d.date));
  assert.equal(half.completedCount, Math.min(2, scheduled.length));
  assert.equal(half.percent, Math.round((half.completedCount / scheduled.length) * 100));

  // 휴식일만 체크해도 완료율에 반영되지 않는다
  const restDays = week.days.filter((d) => d.kind === "rest").map((d) => d.date);
  if (restDays.length > 0) {
    const onlyRest = ad.summarizeWeekCompletion(week.days, restDays);
    assert.equal(onlyRest.completedCount, 0);
  }
  // 전부 완료 → 100%
  const all = ad.summarizeWeekCompletion(week.days, scheduled.map((d) => d.date));
  assert.equal(all.completionRate, 1);
  assert.equal(all.percent, 100);
});

/* ------------------------------------------------------------------ */
/*  조정 엔진                                                           */
/* ------------------------------------------------------------------ */

test("reduce_15 — 거리 15% 완화(0.5km 단위) · 템포/인터벌 강도 1단계 완화 · 페이스 +10초/km", () => {
  const plan = makePlan("2026-12-28", "4m");
  const week = plan.weeks.find((w) => w.days.some((d) => ["tempo", "interval", "threshold", "speed", "hills"].includes(d.kind))) ?? plan.weeks[1];
  const original = cloneDays(week.days);
  const reduced = ad.buildAdjustedDays(original, "reduce_15");

  let softened = 0;
  for (let i = 0; i < original.length; i += 1) {
    const o = original[i];
    const r = reduced[i];
    assert.equal(r.date, o.date);
    if (o.kind === "rest" || o.isRace || o.distanceKm <= 0) {
      assert.equal(r.distanceKm, o.distanceKm);
      continue;
    }
    assert.equal(Math.round(r.distanceKm * 2) / 2, r.distanceKm, "0.5km 단위");
    assert.ok(r.distanceKm <= o.distanceKm, "완화는 원본 이하");
    assert.ok(Math.abs(r.distanceKm - ad.roundKm(o.distanceKm * 0.85)) < 1e-9);
    if (["hills", "tempo", "threshold", "interval", "speed"].includes(o.kind)) {
      softened += 1;
      assert.ok(["easy", "tempo", "interval"].includes(r.kind), `${o.kind} → ${r.kind}`);
      assert.notEqual(r.kind, o.kind, "고강도는 1단계 완화되어야 함");
      assert.match(r.note ?? "", /완화/);
      if (o.paceText && r.paceText) {
        const before = [...o.paceText.matchAll(/\b(\d{1,2}):(\d{2})/g)].map((m) => Number(m[1]) * 60 + Number(m[2]));
        const after = [...r.paceText.matchAll(/\b(\d{1,2}):(\d{2})/g)].map((m) => Number(m[1]) * 60 + Number(m[2]));
        if (before.length > 0) {
          assert.equal(after.length, before.length);
          for (let k = 0; k < before.length; k += 1) assert.equal(after[k] - before[k], 10, "페이스 +10초/km");
        }
      }
    }
  }
  assert.ok(softened >= 1, "고강도 훈련이 최소 1개 있는 주차로 검증");
  // 원본 불변
  assert.deepEqual(original, cloneDays(week.days));
});

test("reduce_25_recovery — 거리 25% 완화 · 고강도는 회복 조깅/휴식으로 대체 · 통증 체크 안내", () => {
  const plan = makePlan("2026-12-28", "4m");
  const week = plan.weeks.find((w) => w.days.some((d) => ["tempo", "interval", "threshold", "speed", "hills"].includes(d.kind))) ?? plan.weeks[1];
  const original = cloneDays(week.days);
  const reduced = ad.buildAdjustedDays(original, "reduce_25_recovery");

  let replaced = 0;
  for (let i = 0; i < original.length; i += 1) {
    const o = original[i];
    const r = reduced[i];
    if (o.kind === "rest" || o.isRace) {
      assert.equal(r.kind, o.kind);
      continue;
    }
    if (["hills", "tempo", "threshold", "interval", "speed"].includes(o.kind)) {
      replaced += 1;
      assert.ok(["recovery", "easy", "rest"].includes(r.kind), `고강도 → ${r.kind}`);
      assert.equal(r.paceText, null);
      assert.equal(r.hrText, null);
      assert.equal(r.isKey, false);
      assert.match(r.note ?? "", /통증/);
      if (r.kind !== "rest") assert.ok(r.distanceKm < o.distanceKm);
    } else {
      assert.equal(Math.round(r.distanceKm * 2) / 2, r.distanceKm);
      assert.ok(Math.abs(r.distanceKm - ad.roundKm(o.distanceKm * 0.75)) < 1e-9, `${o.distanceKm} → ${r.distanceKm}`);
      assert.match(r.note ?? "", /통증 체크/);
    }
  }
  assert.ok(replaced >= 1, "고강도 대체가 최소 1건");
});

test("boost_5 — 거리 5% 증량(0.5km 단위), 테이퍼 주간에는 절대 증량하지 않음", () => {
  const plan = makePlan("2026-12-28", "4m");
  const week = plan.weeks[1];
  const original = cloneDays(week.days);
  const boosted = ad.buildAdjustedDays(original, "boost_5");
  for (let i = 0; i < original.length; i += 1) {
    const o = original[i];
    const b = boosted[i];
    if (o.kind === "rest" || o.isRace || o.distanceKm <= 0) {
      assert.equal(b.distanceKm, o.distanceKm);
      continue;
    }
    assert.equal(Math.round(b.distanceKm * 2) / 2, b.distanceKm);
    assert.ok(b.distanceKm >= o.distanceKm, "증량은 원본 이상");
    assert.ok(b.distanceKm <= o.distanceKm * 1.05 + 0.25);
  }

  const taperBoost = ad.buildAdjustedDays(original, "boost_5", { isTaper: true });
  assert.deepEqual(
    taperBoost.map((d) => d.distanceKm),
    original.map((d) => d.distanceKm),
    "테이퍼 주간은 증량 차단",
  );
  assert.equal(ad.applyAdjustmentToDay(original[0], "boost_5", { isTaper: true }).distanceKm, original[0].distanceKm);
});

test("buildAdaptiveRecommendation — 완료율·추천·이유·다음 주 초안을 한 번에", () => {
  const plan = makePlan("2026-12-28", "4m");
  const week1 = plan.weeks[0];
  const week2 = plan.weeks[1];
  const scheduled = week1.days.filter((d) => d.kind !== "rest" && d.distanceKm > 0);
  const allDone = scheduled.map((d) => d.date);

  const boosted = ad.buildAdaptiveRecommendation({
    currentWeekDays: week1.days,
    completedDates: allDone,
    memberCondition: "good",
    nextWeekDays: week2.days,
    isTaper: false,
  });
  assert.equal(boosted.completionRate, 1);
  assert.equal(boosted.recommendedKind, "boost_5");
  assert.ok(boosted.draftDays.length === week2.days.length);
  assert.ok(boosted.reason.length > 5);
  assert.ok(boosted.draftTotalKm >= boosted.originalTotalKm);

  const recovery = ad.buildAdaptiveRecommendation({
    currentWeekDays: week1.days,
    completedDates: [],
    memberCondition: "pain",
    nextWeekDays: week2.days,
    isTaper: false,
  });
  assert.equal(recovery.recommendedKind, "reduce_25_recovery");
  assert.ok(recovery.draftTotalKm < recovery.originalTotalKm);
  assert.ok(recovery.volumeChangePct < 0);
  assert.ok(recovery.reason.includes("통증"));
});

/* ------------------------------------------------------------------ */
/*  가민 실적 요약                                                       */
/* ------------------------------------------------------------------ */

test("가민 실적 요약 — 러닝만 집계(거리·횟수·평균 페이스·평균 심박), 미연동·0건은 정직하게 표시", () => {
  const samples = [
    { date: "2026-12-28", distanceKm: 10, durationSec: 3000, avgHr: 140, activityType: "OUTDOOR_RUN" },
    { date: "2026-12-30", distanceKm: 5, durationSec: 1500, avgHr: 150, activityType: "TREADMILL_RUN" },
    { date: "2026-12-30", distanceKm: 0, durationSec: 0, avgHr: null, activityType: "STRENGTH_TRAINING" },
    { date: "2026-12-31", distanceKm: 3, durationSec: 900, avgHr: 130, activityType: "RUNNING" },
    { date: "2026-12-31", distanceKm: 4, durationSec: 1200, avgHr: 120, activityType: "WALKING" },
  ];
  assert.equal(ad.isRunningActivityType("STRENGTH_TRAINING"), false);
  assert.equal(ad.isRunningActivityType("WALKING"), false);
  assert.equal(ad.isRunningActivityType("OUTDOOR_RUN"), true);
  assert.equal(ad.isRunningActivityType("TREADMILL_RUNNING"), true);

  const ok = ad.summarizeWeeklyActivities(samples, { connected: true, source: "garmin" });
  assert.equal(ok.status, "ok");
  assert.equal(ok.runCount, 3);
  assert.equal(ok.totalKm, 18);
  assert.equal(ok.avgPaceSecPerKm, Math.round((3000 + 1500 + 900) / 18));
  assert.equal(ok.avgHr, 140);
  assert.match(ad.formatGarminSummary(ok) ?? "", /3회 · 18km/);

  const noRuns = ad.summarizeWeeklyActivities([], { connected: true, source: "garmin" });
  assert.equal(noRuns.status, "no_runs");
  assert.equal(ad.formatGarminSummary(noRuns), null, "0건이면 표시하지 않는다");

  const notConnected = ad.summarizeWeeklyActivities([], { connected: false });
  assert.equal(notConnected.status, "not_connected");
  assert.equal(ad.formatGarminSummary(notConnected), null, "미연동이면 표시하지 않는다");
});

/* ------------------------------------------------------------------ */
/*  조정본 검증 · 주차 계산                                             */
/* ------------------------------------------------------------------ */

test("normalizeAdjustedDays — PlannerDay[] 복원 · strength_plan 보존 · 날짜 불일치 차단", () => {
  const plan = makePlan("2026-12-28", "1m");
  const week = plan.weeks[0];
  const days = week.days.map((d) => ({ ...d }));
  days[0].title = "완화 · 테스트 제목";
  days[0].strength_plan = [
    {
      exerciseId: "step-down",
      name: "스텝다운",
      category: "lower",
      bodyPart: "허벅지",
      targetMuscleLabel: "앞허벅지",
      sets: 2,
      reps: "8회",
      restSec: 45,
      tip: "천천히",
    },
  ];
  const normalized = ad.normalizeAdjustedDays(JSON.parse(JSON.stringify(days)));
  assert.ok(Array.isArray(normalized));
  assert.equal(normalized.length, 7);
  assert.equal(normalized[0].title, "완화 · 테스트 제목");
  assert.equal(normalized[0].strength_plan[0].exerciseId, "step-down");
  assert.equal(ad.adjustedDaysMatchWeek(normalized, week.days), true);
  assert.equal(ad.normalizeAdjustedDays("not json"), null);
  assert.equal(ad.normalizeAdjustedDays([]), null);
  assert.equal(ad.normalizeAdjustedDays([{ date: "bad" }]), null);
  // 다른 주차 날짜면 불일치
  assert.equal(ad.adjustedDaysMatchWeek(plan.weeks[1].days, week.days), false);
  assert.equal(ad.adjustedDaysMatchWeek(normalized.slice(0, 6), week.days), false);
  assert.equal(ad.nextWeekNumber(1, 4), 2);
  assert.equal(ad.nextWeekNumber(4, 4), null);
});

test("weekNumberContainingDate — 날짜 → 주차(범위 밖은 가까운 주차로 clamp)", () => {
  const plan = makePlan("2026-12-28", "1m");
  assert.equal(ad.weekNumberContainingDate(plan.weeks, "2026-12-28"), 1);
  assert.equal(ad.weekNumberContainingDate(plan.weeks, "2027-01-03"), 1);
  assert.equal(ad.weekNumberContainingDate(plan.weeks, "2027-01-04"), 2);
  assert.equal(ad.weekNumberContainingDate(plan.weeks, "2026-01-01"), 1);
  assert.equal(ad.weekNumberContainingDate(plan.weeks, "2099-01-01"), plan.weeks.length);
});

/* ------------------------------------------------------------------ */
/*  063 주간 공개 · 마스킹 · 피드백                                     */
/* ------------------------------------------------------------------ */

function makeRow(plan, overrides = {}) {
  return {
    id: "00000000-0000-4000-8000-000000000063",
    member_id: "11111111-1111-4111-8111-111111111111",
    assigned_by: null,
    title: `${plan.goal.label} ${plan.goal.timeLabel} (${plan.weeksCount}주)`,
    goal_event: plan.goal.distance,
    goal_time_sec: Math.round(plan.goal.seconds),
    weeks: plan.weeksCount,
    start_date: plan.weeks[0].startDate,
    race_date: plan.weeks[plan.weeks.length - 1].days[6].date,
    plan_json: plan,
    completed_dates: [],
    status: "active",
    delivery_mode: "weekly",
    released_until_week: 2,
    created_at: "2026-12-27T00:00:00.000Z",
    updated_at: "2026-12-27T00:00:00.000Z",
    ...overrides,
  };
}

test("063 배정 기본값 — 공개 방식 생략 시 1주씩 공개(weekly, 1주차), full 이면 전체 공개", () => {
  assert.deepEqual(ad.isMemberCondition("pain"), true);
  assert.equal(ad.normalizeMemberCondition("tired"), "tired");
  assert.equal(ad.normalizeMemberCondition("nope"), null);
  assert.equal(ad.normalizeAdjustmentKind("reduce_15"), "reduce_15");
  assert.equal(ad.normalizeAdjustmentKind("custom"), "custom");
  assert.equal(ad.normalizeAdjustmentKind("bad"), null);

  assert.deepEqual(ap.resolveAssignDelivery(undefined, 17), { deliveryMode: "weekly", releasedUntilWeek: 1 });
  assert.deepEqual(ap.resolveAssignDelivery("weekly", 17), { deliveryMode: "weekly", releasedUntilWeek: 1 });
  assert.deepEqual(ap.resolveAssignDelivery("full", 17), { deliveryMode: "full", releasedUntilWeek: 17 });
  assert.deepEqual(ap.resolveAssignDelivery(null, 4), { deliveryMode: "weekly", releasedUntilWeek: 1 });
});

test("063 weekly 마스킹 — 미공개 주차 상세 days 는 응답에서 제외, 공개 주차 조정본·코치 메모·피드백 포함", () => {
  const plan = makePlan("2026-12-28", "4m");
  assert.ok(plan.weeks.length >= 4);
  const row = makeRow(plan, { released_until_week: 2 });

  // 2주차 조정본(제목·거리 변경) + 1주차 회원 피드백 + 2주차 코치 메모
  const w2 = plan.weeks[1];
  const adjustedW2 = w2.days.map((d, i) => (i === 0 ? { ...d, title: "조정본 제목 · 회복 조깅", distanceKm: 3.5 } : { ...d }));
  const reviews = [
    {
      week_number: 1,
      member_condition: "tired",
      member_memo: "다리가 무거워요",
      member_submitted_at: "2027-01-03T12:00:00.000Z",
      coach_note: null,
      adjustment_kind: null,
      adjusted_days_json: null,
      published_at: null,
    },
    {
      week_number: 2,
      member_condition: null,
      member_memo: null,
      member_submitted_at: null,
      coach_note: "이번 주는 템포를 낮췄어요. 편하게 가요!",
      adjustment_kind: "reduce_15",
      adjusted_days_json: adjustedW2,
      published_at: "2027-01-04T01:00:00.000Z",
    },
  ];

  // 066 — 12/30(수) 12:00 KST: 토요일 18:00 자동 공개 전이지만, 코치가 2주차를 발행(published_at)했으므로 2주차까지 공개
  const model = ap.buildMemberAssignedPlan(row, "2027-01-06", {
    reviews,
    nowMs: Date.UTC(2026, 11, 30, 3, 0, 0),
  });
  assert.ok(model);
  assert.equal(model.deliveryMode, "weekly");
  assert.equal(model.totalWeeks, plan.weeks.length);
  assert.equal(model.releasedUntilWeek, 2);
  assert.equal(model.nextLockedWeek, 3);
  assert.equal(model.lockedWeeksCount, plan.weeks.length - 2);
  assert.equal(model.plan.weeks.length, 2, "공개된 주차만 plan.weeks 에 담긴다");
  assert.equal(model.plan.weeks[1].days[0].title, "조정본 제목 · 회복 조깅");
  assert.equal(model.plan.weeks[1].days[0].distanceKm, 3.5);
  assert.equal(model.plan.weeks[1].isAdjusted, true);
  assert.equal(model.plan.weeks[1].coachNote, "이번 주는 템포를 낮췄어요. 편하게 가요!");
  assert.equal(model.weekNotes[2].note.includes("템포"), true);
  assert.equal(model.weekNotes[1], undefined);
  assert.equal(model.feedbackByWeek[1].condition, "tired");
  assert.equal(model.feedbackByWeek[1].memo, "다리가 무거워요");

  // 미공개 주차(3주차 이후)의 날짜·제목·테마는 응답 JSON 어디에도 없다
  const json = JSON.stringify(model);
  for (const w of plan.weeks.slice(2)) {
    assert.equal(json.includes(`"date":"${w.days[0].date}"`), false, `${w.index}주차 날짜 노출 금지`);
    assert.equal(json.includes(w.theme), false, `${w.index}주차 테마 노출 금지`);
  }
  assert.equal(json.includes(plan.weeks[1].days[1].date), true, "공개 주차 날짜는 포함");
  // 월간 요약도 공개 주차 범위로 잘린다
  assert.ok(model.plan.months.every((m) => m.startWeek <= 2));
  assert.ok(model.plan.phases.every((p) => p.startWeek <= 2));
});

test("063 잠긴 주차의 오늘 — 관리자(저장 공개 범위)는 lockedToday=true, 회원은 066 자동 공개로 오늘 주차가 열린다", () => {
  const plan = makePlan("2026-12-28", "4m");
  const row = makeRow(plan, { released_until_week: 1 });
  const week3Date = plan.weeks[2].days[2].date;

  // 관리자(isAdmin) — 저장된 공개 주차(1주차)만 공개로 보고, 오늘이 3주차면 아직 잠김
  const card = ap.buildTodayPlanCardModel(row, week3Date, { isAdmin: true });
  assert.ok(card);
  assert.equal(card.lockedToday, true);
  assert.equal(card.todayDay, null);
  assert.equal(card.week, null);
  assert.equal(card.nextLockedWeek, 2);
  assert.equal(card.deliveryMode, "weekly");
  assert.equal(card.nextReleaseAtMs, null);

  const adminMember = ap.buildMemberAssignedPlan(row, week3Date, { isAdmin: true });
  assert.ok(adminMember);
  assert.equal(adminMember.plan.weeks.length, 1);
  assert.equal(adminMember.nextLockedWeek, 2);

  // 회원 — 3주차가 시작되기 전 토요일 18:00(2027-01-09)에 3주차가 자동 공개되므로, 3주차 오늘은 열려 있다
  const member = ap.buildMemberAssignedPlan(row, week3Date, { nowMs: Date.UTC(2027, 0, 13, 3, 0, 0) });
  assert.ok(member);
  assert.equal(member.releasedUntilWeek, 3);
  assert.equal(member.plan.weeks.length, 3);
  assert.equal(member.nextLockedWeek, 4);
  const cardOpenAuto = ap.buildTodayPlanCardModel(row, week3Date, { nowMs: Date.UTC(2027, 0, 13, 3, 0, 0) });
  assert.equal(cardOpenAuto.lockedToday, false);
  assert.equal(cardOpenAuto.todayDay.date, week3Date);

  // 공개된 주차(1주차)의 오늘은 정상 노출 · 다음 주 공개 시각(토요일 18:00 KST)이 함께 내려온다
  const week1Date = plan.weeks[0].days[2].date;
  const cardOpen = ap.buildTodayPlanCardModel(row, week1Date, { nowMs: Date.UTC(2026, 11, 30, 3, 0, 0) });
  assert.equal(cardOpen.lockedToday, false);
  assert.equal(cardOpen.todayDay.date, week1Date);
  assert.equal(cardOpen.nextLockedWeek, 2);
  assert.equal(cardOpen.nextReleaseAtMs, Date.UTC(2027, 0, 2, 9, 0, 0)); // 2027-01-02 18:00 KST
});

test("063·066 하위호환 — delivery_mode 가 없는 기존 행도 회원에게는 토요일 18:00 게이트(주간)로 내려온다", () => {
  const plan = makePlan("2026-12-28", "4m");
  const legacy = makeRow(plan);
  delete legacy.delivery_mode;
  delete legacy.released_until_week;

  // 회원: 2027-01-06 12:00 KST — 1·2주차는 자동 공개(2주차는 1/2 18:00), 3주차는 아직 잠김
  const model = ap.buildMemberAssignedPlan(legacy, "2027-01-06", { nowMs: Date.UTC(2027, 0, 6, 3, 0, 0) });
  assert.ok(model);
  assert.equal(model.deliveryMode, "weekly");
  assert.equal(model.releasedUntilWeek, 2);
  assert.equal(model.nextLockedWeek, 3);
  assert.equal(model.plan.weeks.length, 2);
  assert.equal(model.lockedWeeksCount, plan.weeks.length - 2);

  // 관리자 목록 요약 — 저장된 공개 방식(full) 그대로 표시
  const summary = ap.buildAdminAssignedPlanSummary(
    { ...legacy },
    { memberName: "테스트회원", memberCrews: ["동백"] },
    "2026-12-27",
  );
  assert.equal(summary.deliveryMode, "full");
  assert.match(summary.releaseBadgeLabel, /전체 공개/);
  assert.match(summary.releaseBadgeLabel, new RegExp(`총 ${plan.weeks.length}주차`));

  const weeklySummary = ap.buildAdminAssignedPlanSummary(
    { ...makeRow(plan, { released_until_week: 3 }) },
    { memberName: "테스트회원", memberCrews: [] },
    "2026-12-27",
  );
  assert.equal(weeklySummary.deliveryMode, "weekly");
  assert.equal(weeklySummary.releaseBadgeLabel, `1~3주차 공개 중 / 총 ${plan.weeks.length}주차`);
  assert.equal(weeklySummary.nextLockedWeek, 4);
});
