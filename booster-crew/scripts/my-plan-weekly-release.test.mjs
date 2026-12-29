/**
 * 크루원 /my-plan 066 주간 공개 시간 게이트 단위 테스트
 *   실행: node --test scripts/my-plan-weekly-release.test.mjs   (booster-crew 폴더에서)
 *
 *  · 매주 토요일 18:00 KST 에 '다음 주(월요일 시작)'가 열린다.
 *    - 토요일 17:59 KST 잠김 / 토요일 18:00 KST 열림 / 일요일 열림 / 월~금은 다음 주 잠김
 *  · 저장된 released_until_week 가 커도(또는 delivery_mode=full 이어도) 토요일 18:00 전에는 일반 회원에게
 *    미공개 미래 주차의 날짜·제목·테마·거리(days)가 응답 모델 어디에도 없다.
 *  · 예외 1) 코치가 주간 발행 버튼으로 의도적으로 공개한 주차(assigned_plan_week_reviews.published_at)
 *  · 예외 2) 관리자(platform_role === 'admin') — 저장된 공개 범위/전체 주차 그대로 검수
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

const ap = await import("../lib/assigned-training-plans.ts");
const tp = await import("../lib/training-planner.ts");

/** UTC ISO → ms (테스트 가독성용) */
const ms = (iso) => Date.parse(iso);

function makePlan(startDate = "2026-12-28", duration = "1m") {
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

function makeRow({ plan = makePlan(), ...overrides } = {}) {
  return {
    id: "00000000-0000-4000-8000-000000000066",
    member_id: "11111111-1111-4111-8111-111111111111",
    assigned_by: null,
    title: `${plan.goal.label} ${plan.goal.timeLabel} (${plan.weeksCount}주)`,
    goal_event: plan.goal.distance,
    goal_time_sec: Math.round(plan.goal.seconds),
    weeks: plan.weeksCount,
    start_date: plan.weeks[0].startDate,
    race_date: plan.weeks[plan.weeks.length - 1].days.slice(-1)[0].date,
    plan_json: plan,
    completed_dates: [],
    status: "active",
    delivery_mode: "full",
    released_until_week: plan.weeksCount,
    created_at: "2026-12-27T00:00:00.000Z",
    updated_at: "2026-12-27T00:00:00.000Z",
    ...overrides,
  };
}

// 2026-12-28(월) 시작 4주 플랜 — 1주 12/28~1/3 · 2주 1/4~1/10 · 3주 1/11~1/17 · 4주 1/18~1/24
const PLAN = makePlan("2026-12-28", "1m");
const SAT_1759 = ms("2027-01-02T08:59:59Z"); // 2027-01-02(토) 17:59:59 KST
const SAT_1800 = ms("2027-01-02T09:00:00Z"); // 2027-01-02(토) 18:00:00 KST
const SUN_AM = ms("2027-01-03T00:00:00Z"); // 2027-01-03(일) 09:00 KST
const MON_AM = ms("2027-01-04T00:00:00Z"); // 2027-01-04(월) 09:00 KST
const TUE_AM = ms("2027-01-05T03:00:00Z"); // 2027-01-05(화) 12:00 KST
const FRI_LATE = ms("2027-01-08T14:59:59Z"); // 2027-01-08(금) 23:59:59 KST
const NEXT_SAT_1759 = ms("2027-01-09T08:59:59Z"); // 2027-01-09(토) 17:59:59 KST
const NEXT_SAT_1800 = ms("2027-01-09T09:00:00Z"); // 2027-01-09(토) 18:00:00 KST

test("066 weeklyReleaseTimeMs — 주차 시작일 직전(또는 당일) 토요일 18:00 KST", () => {
  assert.equal(ap.WEEKLY_RELEASE_HOUR_KST, 18);
  // 월요일 시작 → 직전 토요일 18:00 KST (= 09:00 UTC)
  assert.equal(ap.weeklyReleaseTimeMs("2027-01-04"), SAT_1800);
  assert.equal(ap.weeklyReleaseTimeMs("2026-12-28"), ms("2026-12-26T09:00:00Z"));
  // 일요일 시작 → 전날 토요일 18:00 KST
  assert.equal(ap.weeklyReleaseTimeMs("2027-01-03"), SAT_1800);
  // 토요일 시작 → 그날 18:00 KST
  assert.equal(ap.weeklyReleaseTimeMs("2027-01-02"), SAT_1800);
  // 금요일 시작 → 직전 토요일 18:00 KST
  assert.equal(ap.weeklyReleaseTimeMs("2027-01-08"), SAT_1800);
  assert.equal(ap.weeklyReleaseTimeMs("bad"), null);
});

test("066 scheduledReleasedWeek — 토요일 17:59 잠김 / 18:00 열림 / 일요일 열림 / 월~금 다음 주 잠김", () => {
  assert.equal(ap.scheduledReleasedWeek(PLAN.weeks, SAT_1759), 1, "토요일 17:59 KST — 다음 주 잠김");
  assert.equal(ap.scheduledReleasedWeek(PLAN.weeks, SAT_1800), 2, "토요일 18:00 KST — 다음 주 열림");
  assert.equal(ap.scheduledReleasedWeek(PLAN.weeks, SUN_AM), 2, "일요일 — 열린 상태 유지");
  assert.equal(ap.scheduledReleasedWeek(PLAN.weeks, MON_AM), 2, "월요일 — 이번 주까지, 다음 주(3주차) 잠김");
  assert.equal(ap.scheduledReleasedWeek(PLAN.weeks, TUE_AM), 2, "화요일 — 다음 주 잠김");
  assert.equal(ap.scheduledReleasedWeek(PLAN.weeks, FRI_LATE), 2, "금요일 23:59 — 다음 주 잠김");
  assert.equal(ap.scheduledReleasedWeek(PLAN.weeks, NEXT_SAT_1759), 2, "다음 토요일 17:59 — 3주차 잠김");
  assert.equal(ap.scheduledReleasedWeek(PLAN.weeks, NEXT_SAT_1800), 3, "다음 토요일 18:00 — 3주차 열림");
  // 첫 주차는 배정과 함께 기본 공개(공개 시각 전이어도 1주차 바닥)
  assert.equal(ap.scheduledReleasedWeek(PLAN.weeks, ms("2026-12-01T00:00:00Z")), 1);
  assert.equal(ap.scheduledReleasedWeek([], SAT_1800), 0);
});

test("066 회원(full·released=전체 저장) — 토요일 18:00 전에는 미래 주차 날짜·제목·테마·거리가 모델에 없다", () => {
  const row = makeRow({ plan: PLAN, delivery_mode: "full", released_until_week: PLAN.weeks.length });
  const locked = ap.buildMemberAssignedPlan(row, "2027-01-02", { nowMs: SAT_1759 });
  assert.ok(locked);
  assert.equal(locked.deliveryMode, "weekly");
  assert.equal(locked.releasedUntilWeek, 1);
  assert.equal(locked.nextLockedWeek, 2);
  assert.equal(locked.lockedWeeksCount, PLAN.weeks.length - 1);
  assert.equal(locked.nextReleaseAtMs, SAT_1800);
  assert.equal(locked.plan.weeks.length, 1);
  assert.equal(locked.plan.weeks[0].index, 1);

  // 2주차 이후 날짜·테마·포커스는 직렬화된 응답 JSON 어디에도 없다
  const json = JSON.stringify(locked);
  for (const w of PLAN.weeks.slice(1)) {
    assert.equal(json.includes(`"date":"${w.days[0].date}"`), false, `${w.index}주차 시작 날짜 노출 금지`);
    assert.equal(json.includes(w.theme), false, `${w.index}주차 테마 노출 금지`);
    assert.equal(json.includes(w.focus), false, `${w.index}주차 포커스 노출 금지`);
    for (const d of w.days) {
      // 대회일(race_date)은 상단 헤더 D-day 표시용 공개 정보이므로 제외하고, 미공개 주차 훈련 날짜는 노출 금지
      if (d.date === row.race_date) continue;
      assert.equal(json.includes(d.date), false, `${w.index}주차 ${d.date} 날짜 노출 금지`);
    }
  }
  assert.equal(json.includes(PLAN.weeks[0].days[0].date), true, "공개 주차 날짜는 포함");
  assert.ok(locked.plan.months.every((m) => m.startWeek <= 1), "월간 요약도 공개 주차 범위로 잘림");
  assert.ok(locked.plan.phases.every((p) => p.startWeek <= 1), "주기화 요약도 공개 주차 범위로 잘림");

  // 토요일 18:00 → 2주차 열림(3주차는 여전히 잠김)
  const opened = ap.buildMemberAssignedPlan(row, "2027-01-02", { nowMs: SAT_1800 });
  assert.equal(opened.releasedUntilWeek, 2);
  assert.equal(opened.nextLockedWeek, 3);
  assert.equal(opened.plan.weeks.length, 2);
  assert.equal(opened.nextReleaseAtMs, NEXT_SAT_1800);
  const openedJson = JSON.stringify(opened);
  assert.equal(openedJson.includes(`"date":"${PLAN.weeks[1].days[0].date}"`), true, "열린 2주차 날짜 포함");
  for (const w of PLAN.weeks.slice(2)) {
    assert.equal(openedJson.includes(`"date":"${w.days[0].date}"`), false, `${w.index}주차 날짜 노출 금지`);
  }

  // 일요일 열림 · 월요일~금요일은 다음 주(3주차) 잠김
  for (const [now, label] of [
    [SUN_AM, "일요일"],
    [MON_AM, "월요일"],
    [TUE_AM, "화요일"],
    [FRI_LATE, "금요일"],
  ]) {
    const m = ap.buildMemberAssignedPlan(row, "2027-01-04", { nowMs: now });
    assert.equal(m.releasedUntilWeek, 2, `${label} 공개 주차`);
    assert.equal(m.nextLockedWeek, 3, `${label} 다음 주 잠김`);
    assert.equal(m.plan.weeks.length, 2, `${label} 2주차까지만`);
  }
  const nextWeek = ap.buildMemberAssignedPlan(row, "2027-01-09", { nowMs: NEXT_SAT_1800 });
  assert.equal(nextWeek.releasedUntilWeek, 3);
  assert.equal(nextWeek.nextLockedWeek, 4);
});

test("066 저장된 released_until_week 가 커도(수동 발행 기록이 없으면) 토요일 18:00 전에는 열리지 않는다", () => {
  // 주간 공개 방식인데 released_until_week=4 로 저장돼 있어도 발행 기록(published_at)이 없으면 자동 게이트만 적용
  const crooked = makeRow({
    plan: PLAN,
    delivery_mode: "weekly",
    released_until_week: 4,
  });
  const m = ap.buildMemberAssignedPlan(crooked, "2027-01-02", { nowMs: SAT_1759 });
  assert.ok(m);
  assert.equal(m.releasedUntilWeek, 1);
  assert.equal(m.nextLockedWeek, 2);
  assert.equal(m.plan.weeks.length, 1);

  // 코치 메모만 있고 발행(published_at)하지 않은 주차는 공개 예외가 아니다
  const noteOnly = [
    {
      week_number: 2,
      member_condition: null,
      member_memo: null,
      member_submitted_at: null,
      coach_note: "메모만 저장",
      adjustment_kind: "reduce_15",
      adjusted_days_json: null,
      published_at: null,
    },
  ];
  const m2 = ap.buildMemberAssignedPlan(crooked, "2027-01-02", { nowMs: SAT_1759, reviews: noteOnly });
  assert.equal(m2.releasedUntilWeek, 1);
});

test("066 코치가 의도적으로 수동 발행(published_at)한 주차만 토요일 18:00 전에도 열린다 (예외)", () => {
  const row = makeRow({ plan: PLAN, delivery_mode: "weekly", released_until_week: 2 });
  const published2 = [
    {
      week_number: 2,
      member_condition: null,
      member_memo: null,
      member_submitted_at: null,
      coach_note: "2주차 다듬어 공개",
      adjustment_kind: "reduce_15",
      adjusted_days_json: null,
      published_at: "2026-12-30T01:00:00Z", // 수요일 발행
    },
  ];
  const m = ap.buildMemberAssignedPlan(row, "2026-12-30", { nowMs: ms("2026-12-30T03:00:00Z"), reviews: published2 });
  assert.ok(m);
  assert.equal(m.releasedUntilWeek, 2);
  assert.equal(m.nextLockedWeek, 3);
  assert.equal(m.plan.weeks.length, 2);

  // 저장 공개 범위(released_until_week) 밖의 발행 기록은 인정하지 않는다(데이터 불일치 방어)
  const stale = makeRow({ plan: PLAN, delivery_mode: "weekly", released_until_week: 1 });
  const m2 = ap.buildMemberAssignedPlan(stale, "2026-12-30", { nowMs: ms("2026-12-30T03:00:00Z"), reviews: published2 });
  assert.equal(m2.releasedUntilWeek, 1);
});

test("066 관리자 예외 — platform_role admin(isAdmin)은 저장된 공개 범위·전체 주차 그대로 검수한다", () => {
  const fullRow = makeRow({ plan: PLAN, delivery_mode: "full", released_until_week: 4 });
  const adminFull = ap.buildMemberAssignedPlan(fullRow, "2027-01-02", { nowMs: SAT_1759, isAdmin: true });
  assert.ok(adminFull);
  assert.equal(adminFull.deliveryMode, "full");
  assert.equal(adminFull.releasedUntilWeek, 4);
  assert.equal(adminFull.nextLockedWeek, null);
  assert.equal(adminFull.lockedWeeksCount, 0);
  assert.equal(adminFull.plan.weeks.length, 4);
  assert.equal(adminFull.nextReleaseAtMs, null);
  assert.equal(JSON.stringify(adminFull).includes(`"date":"${PLAN.weeks[3].days[0].date}"`), true, "관리자는 마지막 주차 날짜도 본다");

  const weeklyRow = makeRow({ plan: PLAN, delivery_mode: "weekly", released_until_week: 2 });
  const adminWeekly = ap.buildMemberAssignedPlan(weeklyRow, "2027-01-02", { nowMs: SAT_1759, isAdmin: true });
  assert.equal(adminWeekly.deliveryMode, "weekly");
  assert.equal(adminWeekly.releasedUntilWeek, 2);
  assert.equal(adminWeekly.nextLockedWeek, 3);
  assert.equal(adminWeekly.plan.weeks.length, 2);
});

test("066 formatWeeklyReleaseLabel — 토요일 18:00 KST 표기", () => {
  assert.equal(ap.formatWeeklyReleaseLabel(SAT_1800), "1월 2일 (토) 18:00");
  assert.equal(ap.formatWeeklyReleaseLabel(NEXT_SAT_1800), "1월 9일 (토) 18:00");
  assert.equal(ap.formatWeeklyReleaseLabel(ms("2026-12-26T09:00:00Z")), "12월 26일 (토) 18:00");
  assert.equal(ap.formatWeeklyReleaseLabel(null), null);
  assert.equal(ap.formatWeeklyReleaseLabel(undefined), null);
});

test("066 오늘의 훈련 카드 — 회원은 오늘 주차가 자동 공개(토요일 18:00 이후)되어 todayDay 존재 · 다음 주 공개 시각 포함", () => {
  const row = makeRow({ plan: PLAN, delivery_mode: "full", released_until_week: 4 });
  const monday = ap.buildTodayPlanCardModel(row, "2027-01-04", { nowMs: MON_AM });
  assert.ok(monday);
  assert.equal(monday.deliveryMode, "weekly");
  assert.equal(monday.releasedUntilWeek, 2);
  assert.equal(monday.nextLockedWeek, 3);
  assert.equal(monday.nextReleaseAtMs, NEXT_SAT_1800);
  assert.equal(monday.lockedToday, false);
  assert.equal(monday.todayDay.date, "2027-01-04");
});
