/**
 * 크루원 「회원 배정 맞춤 훈련」 단위 테스트 (062_assigned_training_plans)
 *   실행: node --test scripts/assigned-training-plans.test.mjs   (booster-crew 폴더에서)
 *
 *  · 자동 만료 로직 KST 경계값 — race_date === today 노출 / race_date === yesterday 자동 숨김
 *    (대회 당일은 마지막 날이라 노출, 대회 다음 날부터 100% 숨김 · paused/archived 도 숨김)
 *  · 오늘의 훈련 카드 · /my-plan 모델 빌더 (노출 자격 없으면 null → DOM 0 노출)
 *  · 완료 체크 토글 (기간 내 날짜만, 중복·범위 밖 정규화, 진행률 N/총일)
 *  · 관리자 배지(진행 중 / 예정 / 종료됨(만료) / 중지됨 / 보관됨) · 배정 페이로드 정규화 · 상태 전이 해석
 *  · 월간 달력 그리드(월요일 시작) · 플랜 기간 월 목록 · 표기 헬퍼
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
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
  const start = plan.weeks[0].startDate;
  const race = plan.weeks[plan.weeks.length - 1].days.slice(-1)[0].date;
  return {
    id: "00000000-0000-4000-8000-000000000001",
    member_id: "11111111-1111-4111-8111-111111111111",
    assigned_by: null,
    title: `${plan.goal.label} ${plan.goal.timeLabel} (${plan.weeksCount}주)`,
    goal_event: plan.goal.distance,
    goal_time_sec: Math.round(plan.goal.seconds),
    weeks: plan.weeksCount,
    start_date: start,
    race_date: race,
    plan_json: plan,
    completed_dates: [],
    status: "active",
    created_at: "2026-12-27T00:00:00.000Z",
    updated_at: "2026-12-27T00:00:00.000Z",
    ...overrides,
  };
}

test("자동 만료 KST 경계 — race_date === today(대회 당일) 는 노출, race_date === yesterday(대회 다음 날) 는 자동 숨김", () => {
  const today = "2026-12-27";
  const sameDay = makeRow({ start_date: "2026-11-30", race_date: "2026-12-27" });
  assert.equal(ap.isAssignedPlanExpired(sameDay, today), false);
  assert.equal(ap.isAssignedPlanVisibleToMember(sameDay, today), true);
  assert.equal(ap.assignedPlanDday(sameDay.race_date, today), "D-DAY");

  const yesterday = makeRow({ start_date: "2026-11-29", race_date: "2026-12-26" });
  assert.equal(ap.isAssignedPlanExpired(yesterday, today), true);
  assert.equal(ap.isAssignedPlanVisibleToMember(yesterday, today), false);
  assert.equal(ap.assignedPlanDday(yesterday.race_date, today), null);

  const tomorrow = makeRow({ start_date: "2026-11-30", race_date: "2026-12-28" });
  assert.equal(ap.isAssignedPlanVisibleToMember(tomorrow, today), true);
  assert.equal(ap.assignedPlanDday(tomorrow.race_date, today), "D-1");
});

test("자동 만료 — paused · archived 는 대회일이 남아도 회원에게 숨김", () => {
  const today = "2026-12-27";
  const paused = makeRow({ start_date: "2026-12-01", race_date: "2027-01-30", status: "paused" });
  const archived = makeRow({ start_date: "2026-12-01", race_date: "2027-01-30", status: "archived" });
  assert.equal(ap.isAssignedPlanExpired(paused, today), false);
  assert.equal(ap.isAssignedPlanVisibleToMember(paused, today), false);
  assert.equal(ap.isAssignedPlanVisibleToMember(archived, today), false);
  assert.equal(ap.buildTodayPlanCardModel(paused, today), null);
  assert.equal(ap.buildMemberAssignedPlan(archived, today), null);
});

test("관리자 단계·배지 — 진행 중 / 예정 / 종료됨(만료) / 중지됨 / 보관됨", () => {
  const today = "2026-12-27";
  const ongoing = { status: "active", start_date: "2026-12-20", race_date: "2027-02-01" };
  const upcoming = { status: "active", start_date: "2027-01-04", race_date: "2027-06-30" };
  const expired = { status: "active", start_date: "2026-01-01", race_date: "2026-12-26" };
  const onRaceDay = { status: "active", start_date: "2026-01-01", race_date: "2026-12-27" };
  const paused = { status: "paused", start_date: "2026-12-20", race_date: "2027-02-01" };
  const archived = { status: "archived", start_date: "2026-12-20", race_date: "2027-02-01" };

  assert.equal(ap.assignedPlanPhase(ongoing, today), "ongoing");
  assert.equal(ap.assignedPlanPhase(upcoming, today), "upcoming");
  assert.equal(ap.assignedPlanPhase(expired, today), "expired");
  assert.equal(ap.assignedPlanPhase(onRaceDay, today), "ongoing");

  assert.deepEqual(ap.assignedPlanAdminBadge(ongoing, today), { key: "ongoing", label: "진행 중" });
  assert.deepEqual(ap.assignedPlanAdminBadge(upcoming, today), { key: "upcoming", label: "예정" });
  assert.deepEqual(ap.assignedPlanAdminBadge(expired, today), { key: "expired", label: "종료됨(만료)" });
  assert.deepEqual(ap.assignedPlanAdminBadge(paused, today), { key: "paused", label: "중지됨" });
  assert.deepEqual(ap.assignedPlanAdminBadge(archived, today), { key: "archived", label: "보관됨" });
});

test("시작 전(upcoming) — 활성 플랜은 노출되지만 todayDay 는 null 이고 시작 D-N 표시", () => {
  const plan = makePlan("2026-12-30", "1m");
  const row = makeRow({ plan });
  const today = "2026-12-27";
  assert.equal(ap.isAssignedPlanVisibleToMember(row, today), true);
  const card = ap.buildTodayPlanCardModel(row, today);
  assert.ok(card);
  assert.equal(card.phase, "upcoming");
  assert.equal(card.todayDay, null);
  assert.equal(card.startDdayLabel, "D-3");
  assert.equal(card.ddayLabel, ap.assignedPlanDday(row.race_date, today));
  const member = ap.buildMemberAssignedPlan(row, today);
  assert.ok(member);
  assert.equal(member.phase, "upcoming");
  assert.equal(member.ddayLabel, card.ddayLabel);
});

test("오늘의 훈련 카드 모델 — 플랜 시작일이 오늘이면 todayDay 존재 · 진행률 총일 계산", () => {
  const plan = makePlan("2026-12-27", "1m");
  const row = makeRow({ plan });
  const today = "2026-12-27";
  const card = ap.buildTodayPlanCardModel(row, today);
  assert.ok(card);
  assert.equal(card.phase, "ongoing");
  assert.equal(card.todayDay.date, today);
  assert.equal(card.completedToday, false);
  assert.equal(card.progress.done, 0);
  assert.equal(card.progress.total, ap.countPlanDays(row.start_date, row.race_date));
  assert.equal(card.progress.total, 28); // 4주 × 7일
  assert.equal(card.title, "풀 마라톤 3:30:00 (4주)");
});

test("오늘의 훈련 카드 모델 — 만료된 플랜은 null (홈·/me DOM 0 노출)", () => {
  const plan = makePlan("2026-11-30", "1m");
  const row = makeRow({ plan });
  const dayAfterRace = "2026-12-28"; // 2026-11-30 + 27일 = 2026-12-27 이 대회일
  assert.equal(row.race_date, "2026-12-27");
  assert.equal(ap.buildTodayPlanCardModel(row, "2026-12-27") !== null, true);
  assert.equal(ap.buildTodayPlanCardModel(row, dayAfterRace), null);
  assert.equal(ap.buildMemberAssignedPlan(row, dayAfterRace), null);
});

test("plan_json 이 손상/형식 오류면 렌더하지 않는다(null)", () => {
  const row = makeRow({ plan_json: { weeks: [] } });
  assert.equal(ap.parseAssignedPlanJson(row.plan_json), null);
  assert.equal(ap.buildTodayPlanCardModel(row, "2026-12-27"), null);
  assert.equal(ap.buildMemberAssignedPlan(row, "2026-12-27"), null);
  // 문자열로 저장된 JSON 도 허용
  assert.ok(ap.parseAssignedPlanJson(JSON.stringify(makePlan())));
});

test("완료 체크 토글 — 추가/해제 · 기간 밖 400 성격 오류 · 날짜 형식 오류", () => {
  const plan = makePlan("2026-12-27", "1m");
  const row = makeRow({ plan });
  const first = ap.applyCompletedDateToggle(row, [], "2026-12-27");
  assert.equal(first.ok, true);
  assert.deepEqual(first.completedDates, ["2026-12-27"]);
  assert.equal(first.completed, true);
  assert.equal(first.progress.done, 1);

  const off = ap.applyCompletedDateToggle(row, first.completedDates, "2026-12-27");
  assert.equal(off.ok, true);
  assert.deepEqual(off.completedDates, []);
  assert.equal(off.completed, false);
  assert.equal(off.progress.done, 0);

  const beforeStart = ap.applyCompletedDateToggle(row, [], "2026-12-26");
  assert.equal(beforeStart.ok, false);
  const afterRace = ap.applyCompletedDateToggle(row, [], "2027-01-25");
  assert.equal(afterRace.ok, false);
  const badDate = ap.applyCompletedDateToggle(row, [], "2026/12/27");
  assert.equal(badDate.ok, false);
  const raceDay = ap.applyCompletedDateToggle(row, [], row.race_date);
  assert.equal(raceDay.ok, true);
});

test("completed_dates 정규화 — 중복 제거 · 범위 밖/잘못된 값 무시 · 오름차순", () => {
  const raw = ["2027-01-05", "2026-12-27", "2027-01-05", "2026-12-26", "2027-02-01", "bad", 123, null];
  assert.deepEqual(ap.normalizeCompletedDates(raw, "2026-12-27", "2027-01-23"), ["2026-12-27", "2027-01-05"]);
  assert.deepEqual(ap.normalizeCompletedDates("not json", "2026-12-27", "2027-01-23"), []);
  assert.deepEqual(ap.normalizeCompletedDates('["2027-01-01","2026-12-28"]', "2026-12-27", "2027-01-23"), [
    "2026-12-28",
    "2027-01-01",
  ]);
  assert.deepEqual(ap.computePlanProgress({ start_date: "2026-12-27", race_date: "2027-01-02" }, ["2026-12-27", "2026-12-28"]), {
    done: 2,
    total: 7,
    percent: 29,
  });
});

test("manage 페이로드 정규화 — plan_json 에서 시작일·대회일(마지막 날)·주수·기록 추출 + 자동 제목", () => {
  const plan = makePlan("2026-12-28", "1m");
  const res = ap.normalizeAssignPlanPayload({ planJson: plan });
  assert.equal(res.ok, true);
  assert.equal(res.value.startDate, "2026-12-28");
  assert.equal(res.value.raceDate, plan.weeks[3].days[6].date);
  assert.equal(res.value.weeks, 4);
  assert.equal(res.value.goalEvent, "full");
  assert.equal(res.value.goalTimeSec, 12600);
  assert.equal(res.value.title, "풀 마라톤 3:30:00 (4주)");

  const custom = ap.normalizeAssignPlanPayload({ title: "  동백 크루 시즌 준비  ", planJson: plan });
  assert.equal(custom.ok, true);
  assert.equal(custom.value.title, "동백 크루 시즌 준비");

  const bad = ap.normalizeAssignPlanPayload({ planJson: { hello: "world" } });
  assert.equal(bad.ok, false);
  assert.equal(ap.normalizeAssignPlanPayload(null).ok, false);
});

test("회원 ID 정규화 · 관리자 상태 전이 해석", () => {
  const id1 = "11111111-1111-4111-8111-111111111111";
  const id2 = "22222222-2222-4222-8222-222222222222";
  assert.deepEqual(ap.normalizeMemberIds([id1, id2, id1, "not-a-uuid", "", null]), [id1, id2]);
  assert.deepEqual(ap.normalizeMemberIds("nope"), []);

  assert.equal(ap.resolveNextAssignedPlanStatus({ action: "pause" }), "paused");
  assert.equal(ap.resolveNextAssignedPlanStatus({ action: "resume" }), "active");
  assert.equal(ap.resolveNextAssignedPlanStatus({ action: "archive" }), "archived");
  assert.equal(ap.resolveNextAssignedPlanStatus({ status: "paused" }), "paused");
  assert.equal(ap.resolveNextAssignedPlanStatus({ status: "deleted" }), null);
  assert.equal(ap.resolveNextAssignedPlanStatus({}), null);
});

test("관리자 목록 요약 — 진행률 N/총일 · 배지 · 회원명/크루/배정자", () => {
  const plan = makePlan("2026-12-27", "1m");
  const { plan_json: _omit, ...rowNoPlan } = makeRow({
    plan,
    completed_dates: ["2026-12-27", "2026-12-28"],
    created_at: "2026-12-27T01:00:00.000Z",
    updated_at: "2026-12-27T01:00:00.000Z",
  });
  const summary = ap.buildAdminAssignedPlanSummary(
    rowNoPlan,
    { memberName: "홍길동", memberCrews: ["동백"], assignedByName: "이교직" },
    "2026-12-27",
  );
  assert.equal(summary.memberName, "홍길동");
  assert.deepEqual(summary.memberCrews, ["동백"]);
  assert.equal(summary.assignedByName, "이교직");
  assert.equal(summary.badge.label, "진행 중");
  assert.equal(summary.progress.done, 2);
  assert.equal(summary.progress.total, 28);
  assert.equal(summary.progress.percent, 7);
  assert.equal(summary.startDate, "2026-12-27");
  assert.equal(summary.raceDate, "2027-01-23");
});

test("달력 유틸 — 플랜 기간 월 목록 · 월간 그리드(월요일 시작) · 플랜 밖 날짜/다음 달 표시", () => {
  assert.deepEqual(ap.planMonthKeys("2026-12-28", "2027-02-14"), ["2026-12", "2027-01", "2027-02"]);
  assert.deepEqual(ap.planMonthKeys("2026-12-28", "2027-01-24"), ["2026-12", "2027-01"]);
  assert.deepEqual(ap.planMonthKeys("bad", "2027-01-24"), []);

  const plan = makePlan("2026-12-28", "1m");
  const dayMap = new Map(ap.listPlanDays(plan).map((d) => [d.date, d]));
  const grid = ap.buildMonthCalendar("2026-12", dayMap, "2026-12-28", "2027-01-24");
  assert.equal(grid.length, 5); // 2026-12-01(화) → 2026-12-28~2027-01-03 주까지 5주
  assert.equal(grid[0].length, 7);
  assert.equal(grid[0][0].dateKey, "2026-11-30"); // 월요일 시작
  assert.equal(grid[0][0].inMonth, false);
  assert.equal(grid[0][1].dateKey, "2026-12-01");
  assert.equal(grid[0][1].inMonth, true);
  assert.equal(grid[0][1].inPlan, false);
  assert.equal(grid[0][1].day, null);
  const startCell = grid.flat().find((c) => c.dateKey === "2026-12-28");
  assert.ok(startCell);
  assert.equal(startCell.inPlan, true);
  assert.ok(startCell.day);
  assert.equal(startCell.day.date, "2026-12-28");

  const jan = ap.buildMonthCalendar("2027-01", dayMap, "2026-12-28", "2027-01-24");
  const raceCell = jan.flat().find((c) => c.dateKey === "2027-01-24");
  assert.equal(raceCell.inPlan, true);
  assert.equal(raceCell.day.isRace, true);
  const afterRace = jan.flat().find((c) => c.dateKey === "2027-01-25");
  assert.equal(afterRace.inMonth, true);
  assert.equal(afterRace.inPlan, false);
  assert.equal(afterRace.day, null);
});

test("표기 헬퍼 · findPlanDay/findPlanWeek", () => {
  assert.equal(ap.formatPlanKm(11), "11km");
  assert.equal(ap.formatPlanKm(10.5), "10.5km");
  assert.equal(ap.formatPlanDurationLabel(65), "1시간 5분");
  assert.equal(ap.formatPlanDurationLabel(45), "45분");
  assert.equal(ap.formatPlanDateLabel("2026-12-28"), "2026.12.28 (월)");
  assert.equal(ap.formatPlanDateLong("2026-12-28"), "2026년 12월 28일 (월)");

  const plan = makePlan("2026-12-28", "1m");
  const day = ap.findPlanDay(plan, "2027-01-24");
  assert.ok(day);
  assert.equal(day.isRace, true);
  const week = ap.findPlanWeek(plan, "2027-01-24");
  assert.equal(week.index, 4);
  assert.equal(ap.findPlanDay(plan, "2030-01-01"), null);
  assert.equal(ap.findPlanWeek(plan, "2030-01-01"), null);
});

test("헤더 「오늘의 훈련」 아이콘 — 읽음 전 lit → 확인(읽음) 후 off → 완료 체크/해제 후에도 off 유지 (065)", () => {
  const plan = makePlan("2026-12-28", "1m"); // 4주 = 2026-12-28 ~ 2027-01-24
  const full = { delivery_mode: "full", released_until_week: 4 };
  const start = "2026-12-28";

  // 신규 배정 직후 — last_notified_at 만 있고 아직 확인 전(member_seen_at 없음) → 불 ON
  const fresh = makeRow({ plan, ...full, last_notified_at: "2026-12-27T23:00:00.000Z", member_seen_at: null, member_seen_date: null });
  assert.equal(ap.buildPlanNavState(fresh, start), "lit");

  // 아이콘 클릭/페이지 확인 → member_seen_at·member_seen_date 기록 → 불 OFF
  const seen = makeRow({
    plan,
    ...full,
    last_notified_at: "2026-12-27T23:00:00.000Z",
    member_seen_at: "2026-12-28T00:10:00.000Z",
    member_seen_date: start,
  });
  assert.equal(ap.buildPlanNavState(seen, start), "off");

  // 확인한 뒤 오늘 완료 체크 → 불 OFF 유지 (완료 체크는 last_notified_at 을 갱신하지 않는다)
  const checked = makeRow({
    plan,
    ...full,
    last_notified_at: "2026-12-27T23:00:00.000Z",
    member_seen_at: "2026-12-28T00:10:00.000Z",
    member_seen_date: start,
    completed_dates: [start],
  });
  assert.equal(ap.buildPlanNavState(checked, start), "off");

  // 완료 체크 해제해도 불 OFF 유지 (체크/해제 어느 쪽도 알림을 다시 켜지 않는다)
  const unchecked = makeRow({
    plan,
    ...full,
    last_notified_at: "2026-12-27T23:00:00.000Z",
    member_seen_at: "2026-12-28T00:10:00.000Z",
    member_seen_date: start,
    completed_dates: [],
  });
  assert.equal(ap.buildPlanNavState(unchecked, start), "off");
});

test("헤더 「오늘의 훈련」 아이콘 — 확인 뒤 코치 수정·다음 주차 공개(last_notified_at 갱신) → 다시 lit → 확인하면 off", () => {
  const plan = makePlan("2026-12-28", "1m");
  const full = { delivery_mode: "full", released_until_week: 4 };
  const start = "2026-12-28";

  // 이미 확인한 상태(불 OFF)
  const seen = makeRow({
    plan,
    ...full,
    last_notified_at: "2026-12-27T23:00:00.000Z",
    member_seen_at: "2026-12-28T00:10:00.000Z",
    member_seen_date: start,
  });
  assert.equal(ap.buildPlanNavState(seen, start), "off");

  // 코치가 스케줄/근력 수정·다음 주차 공개 → last_notified_at 이 확인 시각보다 나중 → 불 ON
  const updated = makeRow({
    ...seen,
    last_notified_at: "2026-12-28T02:00:00.000Z",
  });
  assert.equal(ap.buildPlanNavState(updated, start), "lit");

  // 다시 확인(클릭) → member_seen_at 이 더 나중 → 불 OFF
  const seenAgain = makeRow({
    ...updated,
    member_seen_at: "2026-12-28T02:05:00.000Z",
  });
  assert.equal(ap.buildPlanNavState(seenAgain, start), "off");

  // 같은 시각(경계)이면 새 변경 없음으로 본다 → OFF
  const same = makeRow({
    ...seenAgain,
    last_notified_at: "2026-12-28T02:05:00.000Z",
    member_seen_at: "2026-12-28T02:05:00.000Z",
  });
  assert.equal(ap.buildPlanNavState(same, start), "off");

  // 완료 체크 후에도 새 변경(last_notified_at > member_seen_at)이면 다시 ON
  const updatedAfterCheck = makeRow({
    ...seenAgain,
    completed_dates: [start],
    last_notified_at: "2026-12-28T03:00:00.000Z",
  });
  assert.equal(ap.buildPlanNavState(updatedAfterCheck, start), "lit");
});

test("헤더 「오늘의 훈련」 아이콘 — 다음 날 KST, 새 날짜가 열리면 다시 lit → 그날 확인하면 off", () => {
  const plan = makePlan("2026-12-28", "1m");
  const full = { delivery_mode: "full", released_until_week: 4 };
  const seen = makeRow({
    plan,
    ...full,
    last_notified_at: "2026-12-27T23:00:00.000Z",
    member_seen_at: "2026-12-28T00:10:00.000Z",
    member_seen_date: "2026-12-28",
  });
  // 확인한 날(12-28) → OFF
  assert.equal(ap.buildPlanNavState(seen, "2026-12-28"), "off");
  // 다음 날(12-29) — 새 날짜가 열렸는데 오늘 아직 확인 전 → ON (last_notified_at 변경 없음)
  assert.equal(ap.buildPlanNavState(seen, "2026-12-29"), "lit");
  // 같은 날 저녁에도 계속 ON (날짜 확인 전)
  assert.equal(ap.buildPlanNavState(seen, "2026-12-29"), "lit");
  // 12-29 에 확인하면 OFF
  const seenNext = makeRow({ ...seen, member_seen_at: "2026-12-29T00:05:00.000Z", member_seen_date: "2026-12-29" });
  assert.equal(ap.buildPlanNavState(seenNext, "2026-12-29"), "off");
  assert.equal(ap.buildPlanNavState(seenNext, "2026-12-30"), "lit");
  // 대회 당일(2027-01-24)도 새 날짜 → ON, 확인하면 OFF
  assert.equal(ap.buildPlanNavState(seen, "2027-01-24"), "lit");
  // 대회 다음 날 → null (아이콘 미노출)
  assert.equal(ap.buildPlanNavState(seen, "2027-01-25"), null);
});

test("헤더 「오늘의 훈련」 아이콘 — 시작 전은 off, 회원은 066 자동 공개(토요일 18:00), 관리자는 저장 공개 범위(잠긴 주차 off)", () => {
  const plan = makePlan("2026-12-28", "1m"); // 4주 = 2026-12-28 ~ 2027-01-24
  const weekly = makeRow({ plan, delivery_mode: "weekly", released_until_week: 1, last_notified_at: "2026-12-27T23:00:00.000Z" });

  // 시작 전(upcoming) — 아직 오늘 스케줄이 공개되지 않았다 → OFF (미확인이어도)
  assert.equal(ap.buildPlanNavState(weekly, "2026-12-27"), "off");
  assert.equal(ap.isTodayPlanSchedulePublished(weekly, "2026-12-27"), false);

  // 1주차(2026-12-28 ~ 2027-01-03) 공개됨 · 미확인 → ON
  assert.equal(ap.buildPlanNavState(weekly, "2026-12-28"), "lit");
  assert.equal(ap.buildPlanNavState(weekly, "2027-01-03"), "lit");
  assert.equal(ap.isTodayPlanSchedulePublished(weekly, "2026-12-28"), true);

  // 066 — 회원: 2주차 첫날(2027-01-04)은 토요일 18:00(2027-01-02) 자동 공개가 지났으므로 오늘 스케줄 공개 상태 → ON
  assert.equal(ap.isTodayPlanSchedulePublished(weekly, "2027-01-04"), true);
  assert.equal(ap.buildPlanNavState(weekly, "2027-01-04"), "lit");

  // 관리자(isAdmin)는 저장 공개 범위를 그대로 따른다 — weekly 1주차만 공개면 2주차·3주차 오늘은 OFF
  assert.equal(ap.isTodayPlanSchedulePublished(weekly, "2027-01-04", { isAdmin: true }), false);
  assert.equal(ap.buildPlanNavState(weekly, "2027-01-04", { isAdmin: true }), "off");
  assert.equal(ap.buildPlanNavState(weekly, "2027-01-20", { isAdmin: true }), "off");

  // 2주차까지 공개(다음 주차 발행 → last_notified_at 갱신) → 2주차 첫날 ON
  const released2 = makeRow({
    plan,
    delivery_mode: "weekly",
    released_until_week: 2,
    last_notified_at: "2027-01-04T00:00:00.000Z",
  });
  assert.equal(ap.buildPlanNavState(released2, "2027-01-04"), "lit");
  assert.equal(ap.buildPlanNavState(released2, "2027-01-04", { isAdmin: true }), "lit");
  // 확인하면 OFF · 회원은 다음 날(1-11, 3주차)이 자동 공개되면 새 날짜라 다시 ON, 관리자는 3주차가 아직 잠겨 OFF
  const released2Seen = makeRow({ ...released2, member_seen_at: "2027-01-04T00:05:00.000Z", member_seen_date: "2027-01-04" });
  assert.equal(ap.buildPlanNavState(released2Seen, "2027-01-04"), "off");
  assert.equal(ap.buildPlanNavState(released2Seen, "2027-01-11"), "lit");
  assert.equal(ap.buildPlanNavState(released2Seen, "2027-01-11", { isAdmin: true }), "off");

  // delivery_mode 가 없는 옛 행(full) → 회원도 2주차 첫날 ON (자동 공개 게이트 통과)
  const legacy = { ...makeRow({ plan }) };
  delete legacy.delivery_mode;
  delete legacy.released_until_week;
  assert.equal(ap.buildPlanNavState(legacy, "2027-01-04"), "lit");
});

test("헤더 「오늘의 훈련」 아이콘 — 배정 없음(만료·중지·보관)은 null 로 아이콘 미노출", () => {
  const plan = makePlan("2026-12-28", "1m");
  const full = { delivery_mode: "full", released_until_week: 4 };
  const row = makeRow({ plan, ...full, last_notified_at: "2026-12-27T23:00:00.000Z" });
  const seen = makeRow({ ...row, member_seen_at: "2026-12-28T00:10:00.000Z", member_seen_date: "2026-12-28" });

  // 만료(대회 다음 날) → null
  assert.equal(ap.buildPlanNavState(row, "2027-01-25"), null);
  assert.equal(ap.buildPlanNavState(seen, "2027-01-25"), null);
  // paused · archived → null
  assert.equal(ap.buildPlanNavState(makeRow({ ...row, status: "paused" }), "2026-12-28"), null);
  assert.equal(ap.buildPlanNavState(makeRow({ ...row, status: "archived" }), "2026-12-28"), null);
  // 날짜 형식이 깨진 행 → null
  assert.equal(ap.buildPlanNavState(makeRow({ ...row, start_date: "bad" }), "2026-12-28"), null);
});

test("헤더 「오늘의 훈련」 아이콘 — 065 컬럼이 없는 옛 행(값 없음)은 미확인으로 보고 lit, 완료 날짜 배열은 영향 없음", () => {
  const plan = makePlan("2026-12-28", "1m");
  const legacyNoSeen = makeRow({ plan, completed_dates: ["2026-12-28"] }); // member_seen_at/last_notified_at 없음
  // 읽음 기록이 없으면 오늘 훈련이 공개된 날은 ON (예전 '완료 체크 전까지 ON' 과 달라진 점 — 이제는 읽음 기준)
  assert.equal(ap.buildPlanNavState(legacyNoSeen, "2026-12-28"), "lit");
  // completed_dates 가 문자열 JSON 이어도 판정에는 영향 없음(읽음 기준)
  const stringDone = makeRow({ plan, completed_dates: JSON.stringify(["2026-12-28"]), member_seen_at: "2026-12-28T00:10:00.000Z", member_seen_date: "2026-12-28", last_notified_at: "2026-12-27T23:00:00.000Z" });
  assert.equal(ap.buildPlanNavState(stringDone, "2026-12-28"), "off");
  // 타임스탬프는 timestamptz 문자열(+00:00 · KST 오프셋 모두) 해석
  const tz = makeRow({ plan, member_seen_at: "2026-12-28T09:10:00+09:00", member_seen_date: "2026-12-28", last_notified_at: "2026-12-27T23:00:00+00:00" });
  assert.equal(ap.buildPlanNavState(tz, "2026-12-28"), "off");
  // 확인 시각보다 알림 시각이 1초라도 나중이면 ON
  const oneSec = makeRow({ ...tz, last_notified_at: "2026-12-28T09:10:01+09:00" });
  assert.equal(ap.buildPlanNavState(oneSec, "2026-12-28"), "lit");
});

test("헤더 「맞춤 훈련」 아이콘 — 미확인 새 스케줄은 크루원 블루(#0057FF) 완전 컬러 + 알림 불(dot), 확인하면 차분한 회색으로 복귀", () => {
  const badge = readFileSync(path.join(root, "components/header-icon-badge.tsx"), "utf8");
  const plan = readFileSync(path.join(root, "components/plan-nav-button.tsx"), "utf8");
  const bell = readFileSync(path.join(root, "components/notification-bell.tsx"), "utf8");

  // 공용 규칙: 강조 = 꽉 채운 크루원 블루(#0057FF) + 흰 아이콘(완전 컬러) / 기본 = 차분한 회색 아웃라인
  assert.match(badge, /HEADER_ICON_FILLED_CLASS =\s*"border-\[#0057FF\] bg-\[#0057FF\] text-white/);
  assert.match(badge, /HEADER_ICON_IDLE_CLASS =\s*"border-sky-100 bg-white text-slate-500/);
  // 우상단 알림 불(dot) — 같은 위치·크기 + 앰버 펄스
  assert.match(badge, /-top-1 -right-1 inline-flex h-3 w-3/);
  assert.match(badge, /animate-ping rounded-full bg-amber-400/);

  // 맞춤 훈련(📋): lit → 완전 컬러 + dot / off → 회색 / null → 미노출
  assert.match(plan, /\$\{lit \? HEADER_ICON_FILLED_CLASS : HEADER_ICON_IDLE_CLASS\}/);
  assert.match(plan, /\{lit \? <HeaderIconDot testId=\{`\$\{testId\}-dot`\} \/> : null\}/);
  assert.match(plan, /const label = lit \? "새 훈련 스케줄 도착" : "내 훈련 플랜";/);
  assert.match(plan, /aria-label=\{label\}/);
  // 고정 노출 — 훈련이 없어도(null) 숨기지 않고 항상 보인다(불만 OFF)
  assert.ok(!plan.includes("if (!state) return null;"));
  assert.match(plan, /data-state=\{state \?\? "none"\}/);

  // 알림 종(🔔): 같은 규칙 — 안 읽음(unread>0) → 완전 컬러 + dot / 0건 → 회색 아웃라인
  assert.match(bell, /unread > 0\s*\?\s*HEADER_ICON_FILLED_CLASS/);
  assert.match(bell, /:\s*HEADER_ICON_IDLE_CLASS/);
  assert.match(bell, /\{unread > 0 \? <HeaderIconDot testId=\{`\$\{testId\}-dot`\} \/> : null\}/);

  // /my-plan 진입 즉시 불 OFF + 서버 읽음 처리
  const myPlan = readFileSync(path.join(root, "components/my-plan-view.tsx"), "utf8");
  assert.match(myPlan, /emitPlanNavState\("off"\)/);
  assert.match(myPlan, /postPlanSeen\(\)/);
});

test("헤더 알림 종 아이콘 — 안 읽음 개수: 있으면 lit(완전 컬러·dot), 0이면 off — buildPlanNavState와 같은 lit/off 어휘", () => {
  // 알림 종은 unread 개수(0 / N), 맞춤 훈련은 buildPlanNavState("lit" | "off" | null) — 둘 다 같은 완전 컬러/회색 규칙을 쓴다
  const bell = readFileSync(path.join(root, "components/notification-bell.tsx"), "utf8");
  assert.match(bell, /aria-label=\{unread > 0 \? formatMessage\(nt\.bellUnread, \{ count: unread \}\) : nt\.bellAria\}/);
  // 알림함 헤더의 읽지 않음 개수 표시는 유지(아이콘 점은 dot으로 통일)
  assert.match(bell, /data-testid="notification-mark-all"/);
});
