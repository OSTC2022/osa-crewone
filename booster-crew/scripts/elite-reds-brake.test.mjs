/**
 * lib/elite-reds-brake.ts — 엘리트 코칭 엔진 3단계: RED-S 브레이크 신호 · 자동 리퓨얼 전환 단위 테스트
 *   실행: node --test scripts/elite-reds-brake.test.mjs   (booster-crew 폴더에서)
 *
 *  · 신호 4종 정규화(수면 질 · 아침 피로 · 잔부상 · 포인트 페이스/심박 저하)
 *  · 0~1개 → normal / 2개 → yellow / 3개 → orange / 2주 연속 2개 → orange
 *  · 테이퍼 · 기초기에서도 같은 리퓨얼 권고 · 하위호환(신호 없는 기존 피드백) · 비정상 입력(NaN·에러 없음)
 *  · 회원 문구 노하우 보호(전 조합 전수: REDs CAT2 · 점수 · 역치 · 논문 · 참고문헌 미노출)
 *  · plan_json.weeklySignalsByWeek 저장·병합·회원 응답(strip)·관리자 요약·수정/대회설정 보존·화면 소스 계약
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

process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "test-dummy-service-role-key";

const rb = await import("../lib/elite-reds-brake.ts");
const tp = await import("../lib/training-planner.ts");
const ap = await import("../lib/assigned-training-plans.ts");
const rs = await import("../lib/training-plan-race-setup.ts");

const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/* ------------------------------------------------------------------ */
/*  도우미                                                             */
/* ------------------------------------------------------------------ */

/** 키 목록만 켠 신호 객체 */
function sig(...keys) {
  const s = rb.emptyRedsSignals();
  for (const k of keys) s[k] = true;
  return s;
}

const TWO = ["sleep", "niggle"];
const THREE = ["sleep", "morningFatigue", "niggle"];
const FOUR = ["sleep", "morningFatigue", "niggle", "performanceDrop"];

/** 회원 화면에 절대 나오면 안 되는 노하우 단어 — REDs CAT2 용어 · 세부 점수 · 역치 산식 · 논문/참고문헌 */
const MEMBER_FORBIDDEN = [
  "RED-S",
  "REDs",
  "Red-S",
  "REDs CAT2",
  "CAT2",
  "CAT 2",
  "LEA",
  "Mountjoy",
  "et al",
  "BJSM",
  "IOC",
  "consensus",
  "논문",
  "참고문헌",
  "근거",
  "역치",
  "점수",
  "산식",
  "g/kg",
  "신호등",
  "탄력 모드",
  "hold",
];

function makeInput(overrides = {}) {
  return {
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
    weightKg: 65,
    weightTier: "general",
    strengthLevel: 3,
    muscleCondition: "good",
    age: 40,
    bodyFatPct: null,
    maxHr: null,
    duration: "4m",
    startDate: "2026-12-28",
    ...overrides,
  };
}

function makePlan(overrides = {}) {
  return tp.buildTrainingPlan(makeInput(overrides));
}

function makeRow(plan, overrides = {}) {
  const last = plan.weeks[plan.weeks.length - 1];
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    member_id: "11111111-1111-4111-8111-111111111111",
    assigned_by: null,
    title: "풀 마라톤 3:30:00 (17주)",
    goal_event: "full",
    goal_time_sec: 3 * 3600 + 30 * 60,
    weeks: plan.weeksCount,
    start_date: plan.weeks[0].startDate,
    race_date: last.endDate,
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

/* ------------------------------------------------------------------ */
/*  1. 신호 정규화 · 개수                                               */
/* ------------------------------------------------------------------ */

test("① 신호 4종 정의 — 라벨·힌트·관리자 라벨이 모두 있고 키는 sleep·morningFatigue·niggle·performanceDrop", () => {
  assert.deepEqual(rb.REDS_SIGNAL_KEYS, ["sleep", "morningFatigue", "niggle", "performanceDrop"]);
  assert.equal(rb.REDS_SIGNAL_DEFS.length, 4);
  for (const def of rb.REDS_SIGNAL_DEFS) {
    assert.ok(def.label.length > 0 && def.hint.length > 0 && def.adminLabel.length > 0, def.key);
  }
  assert.equal(rb.REDS_WEEKLY_SIGNALS_FIELD, "weeklySignalsByWeek");
  assert.equal(rb.REDS_YELLOW_MIN, 2);
  assert.equal(rb.REDS_ORANGE_MIN, 3);
});

test("② normalizeRedsSignals — 어떤 입력이든 4개 불리언으로 안전 정규화(비정상 입력은 모두 false)", () => {
  assert.deepEqual(rb.normalizeRedsSignals(undefined), { sleep: false, morningFatigue: false, niggle: false, performanceDrop: false });
  assert.deepEqual(rb.normalizeRedsSignals(null), { sleep: false, morningFatigue: false, niggle: false, performanceDrop: false });
  assert.deepEqual(rb.normalizeRedsSignals("bad"), { sleep: false, morningFatigue: false, niggle: false, performanceDrop: false });
  assert.deepEqual(rb.normalizeRedsSignals([true, true]), { sleep: false, morningFatigue: false, niggle: false, performanceDrop: false });
  assert.deepEqual(rb.normalizeRedsSignals(123), { sleep: false, morningFatigue: false, niggle: false, performanceDrop: false });
  // 참/거짓처럼 보이는 값 허용 · 모르는 키는 무시
  const norm = rb.normalizeRedsSignals({ sleep: "true", morningFatigue: 1, niggle: "yes", performanceDrop: "false", unknown: true });
  assert.deepEqual(norm, { sleep: true, morningFatigue: true, niggle: true, performanceDrop: false });
  assert.equal("unknown" in norm, false);
  // NaN·Infinity 는 거짓
  assert.deepEqual(rb.normalizeRedsSignals({ sleep: NaN, morningFatigue: Infinity }), rb.emptyRedsSignals());
});

test("③ countRedsSignals — 켜진 신호 개수 0~4 (비정상 입력은 0, NaN 없음)", () => {
  assert.equal(rb.countRedsSignals(null), 0);
  assert.equal(rb.countRedsSignals(undefined), 0);
  assert.equal(rb.countRedsSignals("nope"), 0);
  assert.equal(rb.countRedsSignals(rb.emptyRedsSignals()), 0);
  assert.equal(rb.countRedsSignals(sig(...TWO)), 2);
  assert.equal(rb.countRedsSignals(sig(...THREE)), 3);
  assert.equal(rb.countRedsSignals(sig(...FOUR)), 4);
  assert.equal(Number.isNaN(rb.countRedsSignals({ sleep: NaN })), false);
});

test("④ withRedsSignalsForWeek — 주차 키에 저장 · 같은 주차 재전송은 덮어쓰기(모두 false → 브레이크 해제) · 다른 주차 유지 · 키 정렬", () => {
  let map = rb.withRedsSignalsForWeek(undefined, 3, sig(...TWO));
  assert.deepEqual(map, { 3: sig(...TWO) });
  map = rb.withRedsSignalsForWeek(map, 1, sig("sleep"));
  assert.deepEqual(Object.keys(map), ["1", "3"], "주차 오름차순 정렬 저장");
  assert.deepEqual(map["1"], sig("sleep"));
  assert.deepEqual(map["3"], sig(...TWO));
  // 같은 주차를 다시 보내면 덮어쓴다 — 모두 false 로 다시 보내면 그 주차 신호가 꺼진다
  map = rb.withRedsSignalsForWeek(map, 3, rb.emptyRedsSignals());
  assert.deepEqual(map["3"], rb.emptyRedsSignals());
  assert.equal(rb.countRedsSignals(map["3"]), 0);
  // 잘못된 주차 번호는 무시(기존 맵 그대로)
  assert.deepEqual(rb.withRedsSignalsForWeek(map, 0, sig("sleep")), map);
  assert.deepEqual(rb.withRedsSignalsForWeek(map, "abc", sig("sleep")), map);
  assert.deepEqual(rb.withRedsSignalsForWeek(map, -2, sig("sleep")), map);
  // 비정상 기존 값도 에러 없이 새로 시작
  assert.deepEqual(rb.withRedsSignalsForWeek("not-json", "2", sig("niggle")), { 2: sig("niggle") });
  assert.deepEqual(rb.withRedsSignalsForWeek([1, 2, 3], 2.5, sig("niggle")), {});
});

test("⑤ parseRedsSignalsByWeek — JSON 문자열·잘못된 키/값 안전 파싱(에러·NaN 없음)", () => {
  assert.deepEqual(rb.parseRedsSignalsByWeek(undefined), {});
  assert.deepEqual(rb.parseRedsSignalsByWeek(null), {});
  assert.deepEqual(rb.parseRedsSignalsByWeek("bad json"), {});
  assert.deepEqual(rb.parseRedsSignalsByWeek([1, 2]), {});
  const parsed = rb.parseRedsSignalsByWeek({
    2: sig("sleep"),
    "3": sig(...THREE),
    abc: sig("sleep"),
    0: sig("sleep"),
    "-1": sig("sleep"),
    4: "not-object",
    "5": [true, true],
  });
  assert.deepEqual(Object.keys(parsed), ["2", "3"]);
  assert.deepEqual(parsed["2"], sig("sleep"));
  assert.equal(rb.countRedsSignals(parsed["3"]), 3);
  // JSON 문자열로 저장된 값도 읽는다
  const fromString = rb.parseRedsSignalsByWeek(JSON.stringify({ 1: sig(...TWO) }));
  assert.deepEqual(fromString["1"], sig(...TWO));
});

test("⑥ redsWeekNumberForDate — 시작일부터 7일씩 주차 계산 · 시작 전 1 · 잘못된 날짜는 null", () => {
  assert.equal(rb.redsWeekNumberForDate("2026-12-28", "2026-12-28"), 1);
  assert.equal(rb.redsWeekNumberForDate("2026-12-28", "2027-01-03"), 1);
  assert.equal(rb.redsWeekNumberForDate("2026-12-28", "2027-01-04"), 2);
  assert.equal(rb.redsWeekNumberForDate("2026-12-28", "2027-01-18"), 4);
  assert.equal(rb.redsWeekNumberForDate("2026-12-28", "2026-12-20"), 1, "시작 전이면 1주차로 본다");
  assert.equal(rb.redsWeekNumberForDate("bad", "2026-12-28"), null);
  assert.equal(rb.redsWeekNumberForDate("2026-12-28", null), null);
  assert.equal(rb.redsWeekNumberForDate("2026-13-40", "2026-12-28"), null);
});

/* ------------------------------------------------------------------ */
/*  2. 판정 규칙 — 0~1 / 2 / 3 / 2주 연속                                 */
/* ------------------------------------------------------------------ */

test("⑦ 0~1개 → normal (평소 유지) · activeWeek 는 마지막 제출 주차", () => {
  const zero = rb.evaluateRedsBrake({ currentWeek: 2, signalsByWeek: { 2: rb.emptyRedsSignals() } });
  assert.equal(zero.level, "normal");
  assert.equal(zero.active, false);
  assert.equal(zero.count, 0);
  assert.equal(zero.activeWeek, 2);

  const one = rb.evaluateRedsBrake({ currentWeek: 2, signalsByWeek: { 2: sig("sleep") } });
  assert.equal(one.level, "normal");
  assert.equal(one.active, false);
  assert.equal(one.count, 1);
  assert.deepEqual(one.activeKeys, ["sleep"]);
  assert.equal(rb.buildRedsMemberRefuel(one), null, "정상이면 회원 리퓨얼 카드 없음");
  const admin = rb.buildRedsAdminSummary(one);
  assert.equal(admin.active, false);
  assert.equal(admin.badgeLabel, "");
  assert.deepEqual(admin.actions, []);
});

test("⑧ 2개 → yellow — 2~3일 +400kcal 탄수 리퓨얼 · 적자(컷) 즉시 중단 · 다음 주 강도 1회 이지 전환 · LSD −20~30% · 탄력 모드 hold", () => {
  const r = rb.evaluateRedsBrake({ currentWeek: 1, signalsByWeek: { 1: sig(...TWO) } });
  assert.equal(r.level, "yellow");
  assert.equal(r.active, true);
  assert.equal(r.count, 2);
  assert.equal(r.consecutive, false);
  assert.deepEqual(r.activeKeys, ["sleep", "niggle"]);

  const admin = rb.buildRedsAdminSummary(r);
  assert.equal(admin.active, true);
  assert.equal(admin.badgeLabel, "RED-S 2개↑ · 노랑");
  assert.match(admin.levelLabel, /노랑/);
  assert.equal(admin.coachAlert, false, "노랑은 코치 알림 배지 없음");
  assert.equal(admin.holdElasticMode, true);
  assert.equal(admin.stopDeficit, true);
  assert.equal(admin.checkupLine, null, "정기 점검 안내는 주황부터");
  const all = admin.actions.join(" | ");
  assert.match(all, /\+400kcal/);
  assert.match(all, /2~3일/);
  assert.match(all, /탄수/);
  assert.match(all, /단백질 유지/);
  assert.match(all, /컷|적자/);
  assert.match(all, /중단/);
  assert.match(all, /다음 주 강도/);
  assert.match(all, /이지 전환/);
  assert.match(all, /LSD/);
  assert.match(all, /−20~30%/);
  assert.match(all, /탄력 모드/);
  assert.match(all, /hold/);
  assert.match(admin.criteriaLine, /REDs CAT2/);
  assert.match(admin.evidenceLine, /Mountjoy et al\.\(2023\)/);
  assert.match(admin.evidenceLine, /총관리자 화면 전용/);
  assert.match(admin.signalLine, /1주차 · 2개/);
  assert.match(admin.signalLine, /수면 질 저하/);
});

test("⑨ 3개 → orange — +400kcal × 3일 + 회복 주간 · 적자 완전 중단 · 강도/탄력 모드 hold · 정기 점검 안내 · 코치 알림", () => {
  const r = rb.evaluateRedsBrake({ currentWeek: 1, signalsByWeek: { 1: sig(...THREE) } });
  assert.equal(r.level, "orange");
  assert.equal(r.count, 3);
  assert.equal(r.consecutive, false);

  const admin = rb.buildRedsAdminSummary(r);
  assert.equal(admin.badgeLabel, "RED-S 3개↑ · 주황");
  assert.equal(admin.coachAlert, true);
  assert.equal(admin.holdElasticMode, true);
  assert.equal(admin.stopDeficit, true);
  assert.ok(admin.checkupLine);
  const all = admin.actions.join(" | ");
  assert.match(all, /\+400kcal × 3일/);
  assert.match(all, /회복 주간/);
  assert.match(all, /적자 완전 중단/);
  assert.match(all, /hold/);
  assert.match(all, /페리틴/);
  assert.match(all, /비타민D/);
  assert.match(all, /CBC/);
  assert.match(all, /테스토스테론\(남\)/);
  assert.match(all, /월경 주기\(여\)/);
  assert.match(all, /코치 알림/);
});

test("⑩ 4개 → orange (3개↑ 와 같은 주황 배지)", () => {
  const r = rb.evaluateRedsBrake({ currentWeek: 1, signalsByWeek: { 1: sig(...FOUR) } });
  assert.equal(r.level, "orange");
  assert.equal(r.count, 4);
  assert.deepEqual(r.activeKeys, ["sleep", "morningFatigue", "niggle", "performanceDrop"]);
  assert.equal(rb.buildRedsAdminSummary(r).badgeLabel, "RED-S 3개↑ · 주황");
});

test("⑪ 2주 연속 2개↑ → orange (count 는 2여도 2주 연속이면 주황 · 배지 라벨도 2주 연속)", () => {
  const week2 = rb.evaluateRedsBrake({ currentWeek: 2, signalsByWeek: { 2: sig(...TWO) } });
  assert.equal(week2.level, "yellow", "첫 주 2개는 노랑");

  const streak = rb.evaluateRedsBrake({
    currentWeek: 3,
    signalsByWeek: { 2: sig(...TWO), 3: sig("morningFatigue", "performanceDrop") },
  });
  assert.equal(streak.level, "orange");
  assert.equal(streak.count, 2);
  assert.equal(streak.consecutive, true);
  assert.equal(streak.previousWeek, 2);
  assert.equal(streak.previousCount, 2);
  const admin = rb.buildRedsAdminSummary(streak);
  assert.equal(admin.badgeLabel, "RED-S 2주 연속 2개↑ · 주황");
  assert.match(admin.signalLine, /2주 연속/);
  assert.equal(admin.coachAlert, true);
  assert.ok(admin.actions.join(" | ").includes("+400kcal × 3일"));
});

test("⑫ 2주 연속이지만 한 주가 1개면 노랑 · 최신 주가 1개면 해제 · 떨어진 주(비연속)는 노랑", () => {
  // 지난 주 2 + 이번 주 1 → 이번 주 기준 1개 → normal
  const drop = rb.evaluateRedsBrake({ currentWeek: 3, signalsByWeek: { 2: sig(...TWO), 3: sig("sleep") } });
  assert.equal(drop.level, "normal");
  assert.equal(drop.count, 1);
  assert.equal(drop.consecutive, false);

  // 지난 주 1 + 이번 주 2 → 2개지만 연속 2개는 아님 → yellow
  const notStreak = rb.evaluateRedsBrake({ currentWeek: 3, signalsByWeek: { 2: sig("sleep"), 3: sig(...TWO) } });
  assert.equal(notStreak.level, "yellow");
  assert.equal(notStreak.consecutive, false);

  // 1주차 2 + 3주차 2 (2주차 건너뜀) → yellow
  const gap = rb.evaluateRedsBrake({ currentWeek: 3, signalsByWeek: { 1: sig(...TWO), 3: sig(...TWO) } });
  assert.equal(gap.level, "yellow");
  assert.equal(gap.consecutive, false);
  assert.equal(gap.previousWeek, null);
});

test("⑬ 유효 기간 — 이번 주·지난 주 제출만 유효 · 2주 이상 오래된 신호는 해제(normal) · currentWeek 없으면 최근 제출 기준", () => {
  const map = { 2: sig(...THREE) };
  assert.equal(rb.evaluateRedsBrake({ currentWeek: 2, signalsByWeek: map }).level, "orange");
  assert.equal(rb.evaluateRedsBrake({ currentWeek: 3, signalsByWeek: map }).level, "orange", "지난 주 제출까지 유효");
  const stale = rb.evaluateRedsBrake({ currentWeek: 4, signalsByWeek: map });
  assert.equal(stale.level, "normal", "2주 전 신호는 해제");
  assert.equal(stale.activeWeek, null);
  assert.equal(stale.count, 0);

  // currentWeek 없음·비정상 → 가장 최근 제출 주차 기준으로 판정
  assert.equal(rb.evaluateRedsBrake({ signalsByWeek: map }).level, "orange");
  assert.equal(rb.evaluateRedsBrake({ currentWeek: null, signalsByWeek: { 7: sig(...TWO) } }).level, "yellow");
  assert.equal(rb.evaluateRedsBrake({ currentWeek: Number.NaN, signalsByWeek: { 7: sig(...TWO) } }).level, "yellow");
  assert.equal(rb.evaluateRedsBrake({ currentWeek: 0, signalsByWeek: { 7: sig(...TWO) } }).level, "yellow");
  assert.equal(rb.evaluateRedsBrake({ currentWeek: -3, signalsByWeek: { 7: sig(...TWO) } }).level, "yellow");
});

/* ------------------------------------------------------------------ */
/*  3. 하위호환 · 비정상 입력                                            */
/* ------------------------------------------------------------------ */

test("⑭ 하위호환 — signals 없는 기존 피드백(맵 없음·빈 맵·잘못된 값)은 NaN·에러 없이 normal", () => {
  for (const signalsByWeek of [undefined, null, {}, [], "", "nope", 0, 42, { abc: sig(...FOUR) }, { 0: sig(...FOUR) }]) {
    const r = rb.evaluateRedsBrake({ currentWeek: 3, signalsByWeek });
    assert.equal(r.level, "normal", JSON.stringify(signalsByWeek));
    assert.equal(r.active, false);
    assert.equal(r.count, 0);
    assert.equal(Number.isNaN(r.count), false);
    assert.equal(r.activeKeys.length, 0);
  }
  // 인자 자체가 없어도 안전
  const none = rb.evaluateRedsBrake();
  assert.equal(none.level, "normal");
  assert.equal(none.active, false);
  assert.equal(rb.evaluateRedsBrake(null).level, "normal");
  // 관리자 요약·회원 카드도 같은 결과
  assert.equal(rb.buildRedsAdminSummary().active, false);
  assert.equal(rb.buildRedsAdminSummary().badgeLabel, "");
  assert.equal(rb.buildRedsMemberRefuel(none), null);
  assert.equal(rb.buildRedsMemberRefuel(undefined), null);
  assert.equal(rb.buildRedsMemberRefuel(null), null);
  // 비정상 주차 항목은 무시하고 정상 주차만 판정
  const mixed = rb.evaluateRedsBrake({
    currentWeek: 2,
    signalsByWeek: { abc: sig(...FOUR), 0: sig(...FOUR), 2: sig(...TWO), 3: "bad", 4: [true] },
  });
  assert.equal(mixed.level, "yellow");
  assert.equal(mixed.activeWeek, 2);
});

/* ------------------------------------------------------------------ */
/*  4. 테이퍼 · 기초기에서도 같은 리퓨얼                                  */
/* ------------------------------------------------------------------ */

test("⑮ 테이퍼·기초기·레이스 주에서도 신호가 켜지면 같은 리퓨얼을 권고한다(적자 없음/컷 금지 구간 안내만 덧붙음)", () => {
  const yellow = rb.evaluateRedsBrake({ currentWeek: 16, signalsByWeek: { 16: sig(...TWO) } });
  const orange = rb.evaluateRedsBrake({ currentWeek: 16, signalsByWeek: { 16: sig(...THREE) } });

  const taperY = rb.buildRedsAdminSummary(yellow, { trainingPhase: "taper" });
  const taperO = rb.buildRedsAdminSummary(orange, { trainingPhase: "taper" });
  assert.equal(taperY.level, "yellow");
  assert.equal(taperO.level, "orange");
  assert.match(taperY.phaseNote, /테이퍼/);
  assert.match(taperY.phaseNote, /컷 금지/);
  assert.match(taperY.actions.join(" | "), /\+400kcal/);
  assert.match(taperO.actions.join(" | "), /\+400kcal × 3일/);
  assert.equal(taperO.coachAlert, true);

  const baseY = rb.buildRedsAdminSummary(yellow, { trainingPhase: "base" });
  assert.match(baseY.phaseNote, /기초기/);
  assert.match(baseY.phaseNote, /적자 없음/);
  assert.match(baseY.actions.join(" | "), /적자\(컷\) 즉시 중단/);
  assert.equal(baseY.level, "yellow");

  const raceO = rb.buildRedsAdminSummary(orange, { trainingPhase: "race" });
  assert.match(raceO.phaseNote, /레이스 주/);
  // 정상이면 구간 안내 없음
  assert.equal(rb.buildRedsAdminSummary(rb.evaluateRedsBrake(null), { trainingPhase: "taper" }).phaseNote, null);
  // 모르는 phase 는 조용히 무시
  assert.equal(rb.buildRedsAdminSummary(yellow, { trainingPhase: "unknown" }).phaseNote, null);
});

/* ------------------------------------------------------------------ */
/*  5. 회원 문구 — 노하우 보호 전수 검증                                  */
/* ------------------------------------------------------------------ */

test("⑯ 회원 리퓨얼 문구 — 노랑은 대표 1줄만 · 주황은 대표 1줄 + 정기 점검 안내 1줄(문구 그대로)", () => {
  const yellow = rb.buildRedsMemberRefuel(rb.evaluateRedsBrake({ currentWeek: 1, signalsByWeek: { 1: sig(...TWO) } }));
  assert.equal(yellow.level, "yellow");
  assert.equal(yellow.headline, "지금은 먹이는 게 훈련이에요 — 2~3일 탄수 +400kcal, 이번 주는 조금 가볍게");
  assert.equal(yellow.checkupLine, null);
  assert.equal(rb.REDS_MEMBER_HEADLINE, yellow.headline);
  assert.deepEqual(yellow.signalLabels, ["잠을 잘 못 잤다", "뻐근함·아픔이 남는다"]);

  const orange = rb.buildRedsMemberRefuel(rb.evaluateRedsBrake({ currentWeek: 1, signalsByWeek: { 1: sig(...THREE) } }));
  assert.equal(orange.level, "orange");
  assert.equal(orange.headline, yellow.headline, "주황도 같은 대표 1줄");
  assert.equal(
    orange.checkupLine,
    "오랜 기간 에너지가 부족하면 철(페리틴)·비타민D·혈액(CBC)·호르몬(테스토스테론) 수치가 내려갈 수 있어요. 주기적으로 검사해 보세요.",
  );
  assert.equal(orange.checkupLine.split("\n").length, 1, "정기 점검 안내는 1줄");
  assert.equal(orange.signalLabels.length, 3);
});

test("⑰ 회원 문구 노하우 비노출 — 16개 신호 조합 전수 × 모든 주차(1~17)에서 REDs CAT2 용어·점수·역치·논문/근거가 한 글자도 없다", () => {
  let combos = 0;
  for (let mask = 0; mask < 16; mask += 1) {
    const keys = rb.REDS_SIGNAL_KEYS.filter((_, i) => (mask >> i) & 1);
    const s = sig(...keys);
    combos += 1;
    for (const week of [1, 2, 8, 16, 17]) {
      const result = rb.evaluateRedsBrake({ currentWeek: week, signalsByWeek: { [week]: s } });
      const card = rb.buildRedsMemberRefuel(result);
      if (keys.length < 2) {
        assert.equal(card, null, `${keys.join("+")} → 카드 없음`);
        continue;
      }
      const text = [card.title, card.headline, card.checkupLine ?? "", ...card.signalLabels].join(" ");
      for (const word of MEMBER_FORBIDDEN) {
        assert.equal(text.includes(word), false, `${keys.join("+")} (${week}주차) 회원 문구에 '${word}' 노출: ${text}`);
      }
      // 회원 문구에는 관리자 상세(권고 액션·기준·근거)가 없다
      assert.equal(text.includes("+400kcal × 3일"), false);
      assert.equal(text.includes("회복 주간"), false);
      assert.equal(text.includes("LSD"), false);
      assert.equal(text.includes("이지 전환"), false);
      assert.equal(text.includes("페리틴 · 비타민D · CBC"), false, "관리자용 점검 항목 표기(가운뎃점 나열)는 회원 문구에 없다");
    }
  }
  assert.equal(combos, 16);
});

test("⑱ 회원 문구는 색 구분(tone)과 기준 라벨만 — 정상이면 카드 자체가 없다", () => {
  const y = rb.buildRedsMemberRefuel(rb.evaluateRedsBrake({ currentWeek: 1, signalsByWeek: { 1: sig(...TWO) } }));
  const o = rb.buildRedsMemberRefuel(rb.evaluateRedsBrake({ currentWeek: 1, signalsByWeek: { 1: sig(...THREE) } }));
  assert.equal(y.level, "yellow");
  assert.equal(o.level, "orange");
  assert.notEqual(y.title, o.title);
  assert.equal(rb.buildRedsMemberRefuel(rb.evaluateRedsBrake({ currentWeek: 1, signalsByWeek: { 1: sig("sleep") } })), null);
  // 회원 리퓨얼 문구 상수에는 관리자 기준선이 없다
  for (const word of ["REDs CAT2", "Mountjoy", "et al", "BJSM", "CAT2"]) {
    assert.equal(rb.REDS_MEMBER_HEADLINE.includes(word), false);
    assert.equal(rb.REDS_MEMBER_CHECKUP_LINE.includes(word), false);
  }
});

/* ------------------------------------------------------------------ */
/*  6. 플랜 저장 round-trip — plan_json.weeklySignalsByWeek               */
/* ------------------------------------------------------------------ */

test("⑲ 회원 응답 — plan_json.weeklySignalsByWeek 은 feedbackByWeek[n].signals 로만 내려가고 plan 에서는 벗겨진다", () => {
  const plan = makePlan();
  plan.strengthIncluded = true;
  plan.weeklySignalsByWeek = { 1: sig(...THREE), 2: sig(...TWO) };
  const row = makeRow(plan, { delivery_mode: "full", released_until_week: 17 });
  const member = ap.buildMemberAssignedPlan(row, "2026-12-28", { reviews: [], nowMs: Date.UTC(2028, 0, 1) });
  assert.ok(member);
  assert.equal("weeklySignalsByWeek" in member.plan, false, "회원 응답 plan 에 저장 맵을 노출하지 않는다");
  assert.deepEqual(member.feedbackByWeek[1].signals, sig(...THREE));
  assert.deepEqual(member.feedbackByWeek[2].signals, sig(...TWO));
  assert.equal(member.feedbackByWeek[1].condition, null, "리뷰 행이 없는 신호 항목은 컨디션 null 로 합쳐진다");

  // 회원 화면 계산 그대로 — 이번 주(1주차) 3개 → 주황
  const mapFromFeedback = {};
  for (const [wk, fb] of Object.entries(member.feedbackByWeek)) if (fb?.signals) mapFromFeedback[wk] = fb.signals;
  const result = rb.evaluateRedsBrake({ currentWeek: 1, signalsByWeek: mapFromFeedback });
  assert.equal(result.level, "orange");
  assert.equal(rb.buildRedsMemberRefuel(result).checkupLine, rb.REDS_MEMBER_CHECKUP_LINE);
});

test("⑳ 회원 응답 — 주간 공개(weekly)에서 미공개 주차의 신호는 feedbackByWeek 에서 빠진다 · 신호 없는 기존 피드백은 그대로 하위호환", () => {
  const plan = makePlan();
  plan.weeklySignalsByWeek = { 1: sig(...TWO), 2: sig(...FOUR) };
  const row = makeRow(plan, { delivery_mode: "weekly", released_until_week: 1 });
  const member = ap.buildMemberAssignedPlan(row, "2026-12-28", { reviews: [], nowMs: Date.UTC(2026, 11, 28, 3, 0, 0) });
  assert.ok(member);
  assert.deepEqual(member.feedbackByWeek[1].signals, sig(...TWO));
  assert.equal(member.feedbackByWeek[2]?.signals, undefined, "미공개 주차 신호는 숨김");

  // 신호 저장 이전의 기존 피드백(리뷰만 있고 signals 없음) → signals 없이 그대로
  const plain = makePlan();
  const plainRow = makeRow(plain);
  const reviews = [
    {
      week_number: 1,
      member_condition: "tired",
      member_memo: "잠이 부족해요",
      member_submitted_at: "2026-12-29T00:00:00.000Z",
      coach_note: null,
      adjustment_kind: null,
      adjusted_days_json: null,
      published_at: null,
    },
  ];
  const legacy = ap.buildMemberAssignedPlan(plainRow, "2026-12-28", { reviews, nowMs: Date.UTC(2028, 0, 1) });
  assert.equal(legacy.feedbackByWeek[1].condition, "tired");
  assert.equal(legacy.feedbackByWeek[1].memo, "잠이 부족해요");
  assert.equal("signals" in legacy.feedbackByWeek[1], false, "신호 없는 기존 피드백은 그대로");
  const legacyMap = {};
  for (const [wk, fb] of Object.entries(legacy.feedbackByWeek)) if (fb?.signals) legacyMap[wk] = fb.signals;
  assert.equal(rb.evaluateRedsBrake({ currentWeek: 1, signalsByWeek: legacyMap }).level, "normal", "하위호환 — normal");
});

test("㉑ 관리자 목록 요약 — redsBrake 배지·상세 권고(2개↑ 노랑 / 3개↑ 주황 / 2주 연속 2개↑ 주황) · 신호 없으면 normal", () => {
  const plan = makePlan();
  const row = makeRow(plan);
  const { plan_json: _omit, ...rowNoPlan } = row;
  const meta = { memberName: "테스트회원", memberCrews: [] };

  const none = ap.buildAdminAssignedPlanSummary(rowNoPlan, meta, "2026-12-28");
  assert.equal(none.redsBrake.level, "normal");
  assert.equal(none.redsBrake.active, false);

  const yellow = ap.buildAdminAssignedPlanSummary(rowNoPlan, meta, "2026-12-28", { weeklySignalsByWeek: { 1: sig(...TWO) } });
  assert.equal(yellow.redsBrake.level, "yellow");
  assert.equal(yellow.redsBrake.badgeLabel, "RED-S 2개↑ · 노랑");
  assert.match(yellow.redsBrake.actions.join(" | "), /다음 주 강도 세션 1회 → 이지 전환/);
  assert.match(yellow.redsBrake.actions.join(" | "), /탄력 모드\(고중량·플라이오\) hold/);
  assert.match(yellow.redsBrake.actions.join(" | "), /적자\(컷\) 즉시 중단/);

  const orange = ap.buildAdminAssignedPlanSummary(rowNoPlan, meta, "2026-12-28", { weeklySignalsByWeek: { 1: sig(...THREE) } });
  assert.equal(orange.redsBrake.level, "orange");
  assert.equal(orange.redsBrake.badgeLabel, "RED-S 3개↑ · 주황");
  assert.equal(orange.redsBrake.coachAlert, true);

  // 2주차(2027-01-04) 현재 · 1·2주차 연속 2개↑ → 주황
  const streak = ap.buildAdminAssignedPlanSummary(
    { ...rowNoPlan, start_date: "2026-12-28" },
    meta,
    "2027-01-04",
    { weeklySignalsByWeek: { 1: sig(...TWO), 2: sig("morningFatigue", "niggle") } },
  );
  assert.equal(streak.redsBrake.level, "orange");
  assert.equal(streak.redsBrake.badgeLabel, "RED-S 2주 연속 2개↑ · 주황");

  // 오래된 신호(3주 전)는 해제
  const stale = ap.buildAdminAssignedPlanSummary(rowNoPlan, meta, "2027-01-18", { weeklySignalsByWeek: { 1: sig(...THREE) } });
  assert.equal(stale.redsBrake.level, "normal");

  // 잘못된 선택값도 에러 없이 normal
  assert.equal(ap.buildAdminAssignedPlanSummary(rowNoPlan, meta, "2026-12-28", { weeklySignalsByWeek: "bad" }).redsBrake.level, "normal");
});

test("㉒ 수정 저장(mergeEditedPlanJson) · 상세 복원(buildAdminAssignedPlanDetail) · 대회 설정 재생성에서 weeklySignalsByWeek 이 보존된다", () => {
  const oldPlan = makePlan();
  oldPlan.strengthIncluded = true;
  oldPlan.weeklySignalsByWeek = { 1: sig(...TWO), 2: sig(...THREE) };
  const nextPlan = makePlan();

  const merged = ap.mergeEditedPlanJson(oldPlan, nextPlan, { includeStrength: true, eliteStrengthMode: false });
  assert.deepEqual(merged.weeklySignalsByWeek, oldPlan.weeklySignalsByWeek, "관리자 수정 저장에서 보존");

  const detail = ap.buildAdminAssignedPlanDetail(makeRow(oldPlan), { memberName: "테스트회원", memberCrews: [] }, "2026-12-28");
  assert.equal(detail.redsBrake.level, "orange", "상세 복원 요약에도 RED-S 배지가 채워진다");
  assert.equal(detail.redsBrake.badgeLabel, "RED-S 3개↑ · 주황");

  // 대회 설정으로 다시 짜도 신호 저장이 유지된다
  const row = { start_date: oldPlan.weeks[0].startDate, race_date: oldPlan.weeks[oldPlan.weeks.length - 1].endDate, weeks: oldPlan.weeksCount };
  const normalized = rs.normalizeRaceSetupRequest(
    { event: "10k", mainName: "봄 마라톤", mainDate: row.race_date, mainRaceId: null, subs: [] },
    { today: "2026-12-28" },
  );
  assert.equal(normalized.ok, true);
  const applied = rs.applyMemberRaceSetup({
    plan: oldPlan,
    row,
    request: normalized.value,
    today: "2026-12-28",
    nowIso: "2026-12-28T03:00:00.000Z",
  });
  assert.equal(applied.ok, true, applied.ok ? "" : applied.error);
  assert.deepEqual(applied.plan.weeklySignalsByWeek, oldPlan.weeklySignalsByWeek);

  // 소스 계약 — 대회 설정 재생성 코드가 신호 맵을 복사한다
  assert.match(readSrc("lib/training-plan-race-setup.ts"), /rebuilt\.weeklySignalsByWeek = plan\.weeklySignalsByWeek/);
});

/* ------------------------------------------------------------------ */
/*  7. 서버 저장 · 화면 소스 계약                                        */
/* ------------------------------------------------------------------ */

test("㉓ API·서버 저장 계약 — 피드백 POST 가 signals 를 받아 저장하고, 관리자 목록은 plan_json->weeklySignalsByWeek 만 골라 읽는다(새 SQL 없음)", () => {
  const route = readSrc("app/api/training-plans/me/feedback/route.ts");
  assert.match(route, /normalizeRedsSignals/);
  assert.match(route, /body\.signals/);
  assert.match(route, /\{ weekNumber, condition, memo, signals \}/);

  const server = readSrc("lib/assigned-training-plans-server.ts");
  assert.match(server, /withRedsSignalsForWeek\(/);
  assert.match(server, /weekly_signals:plan_json->weeklySignalsByWeek/);
  // i18n 스위프 — 관리자 목록 요약에 요청 locale 을 함께 넘긴다(기본 ko 면 기존 한국어 그대로)
  assert.match(server, /\{ weeklySignalsByWeek: row\.weekly_signals, locale \}/);
  assert.match(server, /weeklySignalsByWeek: mergedSignals/);
  // 새 SQL/마이그레이션 없음 — supabase 폴더에 3단계용 새 파일을 만들지 않는다
  const sqlFiles = fs.readdirSync(path.join(ROOT, "supabase")).filter((f) => f.endsWith(".sql"));
  assert.equal(sqlFiles.some((f) => /reds|brake|signal/i.test(f)), false);
  // 저장 키는 RED-S 용어가 아닌 중립 이름(회원 응답 plan 객체에 남더라도 용어가 새지 않는다)
  assert.equal(String(rb.REDS_WEEKLY_SIGNALS_FIELD).toLowerCase().includes("reds"), false);
});

test("㉔ 회원 /my-plan 화면 소스 계약 — 1탭 체크 칩 4종 · 리퓨얼 결과 카드(my-plan-refuel-card) · 회원 문구는 buildRedsMemberRefuel 만 사용", () => {
  const mv = readSrc("components/my-plan-view.tsx");
  assert.match(mv, /data-testid="feedback-signals"/);
  assert.match(mv, /data-testid=\{`feedback-signal-\$\{s\.key\}`\}/);
  assert.match(mv, /REDS_SIGNAL_DEFS\.map/);
  assert.match(mv, /data-testid="my-plan-refuel-card"/);
  // i18n 최종 스위프 — 회원 locale 을 함께 넘긴다(KO 원문은 messages.ts redsBrake.memberHeadline 그대로)
  assert.match(mv, /buildRedsMemberRefuel\(redsBrake(?:,\s*locale)?\)/);
  assert.match(mv, /evaluateRedsBrake\(\{ currentWeek: currentWeekNumber, signalsByWeek: redsSignalsByWeek \}\)/);
  // 일별 컨디션 체크(증상 2일 이상)가 주간 신호로 합쳐져 리퓨얼 카드에 반영된다 · 전용 저장 API 사용
  assert.match(mv, /const rec = conditionRecords\[d\.date\]/);
  assert.match(mv, /\/api\/training-plans\/me\/condition/);
  // 회원 화면은 관리자 요약(기준·근거·권고 액션)을 렌더하지 않는다
  assert.equal(mv.includes("buildRedsAdminSummary"), false);
  assert.equal(mv.includes("REDS_ADMIN_"), false);
  assert.equal(mv.includes("assigned-reds"), false);
});

test("㉕ 총관리자 /pace/planner 카드 계약 — RED-S 신호 배지 + 상세 권고 요약(강도 전환·탄력 모드 hold·컷 중단) + REDs CAT2 기준·근거 문헌", () => {
  const admin = readSrc("components/training-planner/assigned-plans-admin.tsx");
  assert.match(admin, /data-testid=\{`assigned-reds-\$\{plan\.id\}`\}/);
  assert.match(admin, /data-testid=\{`assigned-reds-badge-\$\{plan\.id\}`\}/);
  assert.match(admin, /plan\.redsBrake\.badgeLabel/);
  assert.match(admin, /plan\.redsBrake\.actions\.map/);
  assert.match(admin, /plan\.redsBrake\.criteriaLine/);
  assert.match(admin, /plan\.redsBrake\.evidenceLine/);
  assert.match(admin, /plan\.redsBrake\.coachAlert/);
  assert.match(admin, /plan\.redsBrake\.level === "orange"/);
  // 주간 피드백 모달에도 그 주차 RED-S 신호를 보여 준다
  const modal = readSrc("components/training-planner/weekly-review-modal.tsx");
  assert.match(modal, /data-testid="weekly-feedback-signals"/);
  assert.match(modal, /REDS_SIGNAL_DEFS\.filter/);
  // 서버 주간 리뷰 페이로드에 signals 가 있다
  const server = readSrc("lib/assigned-training-plans-server.ts");
  assert.match(server, /signals: parseRedsSignalsByWeek\(plan\.weeklySignalsByWeek\)/);
});

test("㉖ /my-plan/preview QA 파라미터 — ?reds=yellow|orange|streak (기본 없음 = 정상 · DB 쓰기 없음)", () => {
  const page = readSrc("app/(vdot)/my-plan/preview/page.tsx");
  assert.match(page, /reds\?: string/);
  assert.match(page, /reds === "yellow" \|\| reds === "orange" \|\| reds === "streak"/);
  assert.match(page, /plan\.weeklySignalsByWeek = \{/);
  assert.match(page, /buildPreviewPlan\(isAdmin, sp\.demo, sp\.strength === "off", sp\.ankle === "1", ankleWeek, sp\.reds, sp\.conditions\)/);
  // 기본(파라미터 없음)에는 신호를 심지 않는다
  assert.equal(/plan\.weeklySignalsByWeek\s*=\s*\{\s*\}/.test(page), false);
});
