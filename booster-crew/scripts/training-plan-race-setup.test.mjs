/**
 * 069 — 「총관리자 맞춤 훈련 배정(크루 필터) · 회원 대회 선택(풀/하프/10km 강도) · 서브 대회 훈련형 연결」 단위 테스트
 *   실행: node --test scripts/training-plan-race-setup.test.mjs   (booster-crew 폴더에서)
 *
 *  · 종목(풀/하프/10km)별 강도 차이: 주간 목표 거리 · LSD 상한 · 품질 비중 · 테이퍼 주수 · 핵심 훈련 종류
 *  · 회원 대회 선택: 같은 날짜에서 종목 전환(기간 유지 · 환산 목표 기록) / 대회 날짜 변경(4~26주 재편성) / 4주 미만 거부
 *  · 서브 대회 오버레이: 당일 대체(장거리 중복 제거) · 직전 미니 테이퍼 · 직후 회복 조깅 · 직후 장거리 축소 · 최대 3개
 *  · 대회 로드맵(서브 → 메인, D-Day) · 저장 plan_json.raceSetup 읽기/요약(하위호환)
 *  · 관리자 배정 API 접근 정책: 비로그인 401 · 일반 회원 403 · 총관리자 허용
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

const tp = await import("../lib/training-planner.ts");
const rs = await import("../lib/training-plan-race-setup.ts");
const ap = await import("../lib/assigned-training-plans.ts");
const access = await import("../lib/admin-training-plan-access.ts");
const filter = await import("../lib/assign-member-filter.ts");

const BASE_INPUT = {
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
  weightKg: 70,
  strengthLevel: 3,
  muscleCondition: "good",
  age: null,
  bodyFatPct: null,
  maxHr: null,
  duration: "4m",
  startDate: "2026-12-28",
};

function makePlan(overrides = {}) {
  return tp.buildTrainingPlan({ ...BASE_INPUT, ...overrides });
}

function dayOf(plan, date) {
  return plan.weeks.flatMap((w) => w.days).find((d) => d.date === date) ?? null;
}

function setupReq(partial = {}) {
  return {
    event: "10k",
    mainName: "봄 마라톤",
    mainDate: "2027-04-25",
    mainRaceId: null,
    subs: [],
    ...partial,
  };
}

function countKinds(plan) {
  const kinds = {};
  for (const w of plan.weeks) {
    for (const d of w.days) {
      if (["hills", "tempo", "threshold", "interval", "speed"].includes(d.kind)) {
        kinds[d.kind] = (kinds[d.kind] ?? 0) + 1;
      }
    }
  }
  return kinds;
}

/* ───────────────────── 1) 종목별 강도 · 거리 · 테이퍼 차이 ───────────────────── */

test("종목별 강도 차이 — 풀 > 하프 > 10km: 주간 피크 거리 · 장거리(LSD) 상한 · 테이퍼 주수", () => {
  const full = makePlan({ goalDistance: "full", goalSeconds: 3 * 3600 + 30 * 60 });
  const half = makePlan({ goalDistance: "half", goalSeconds: 1 * 3600 + 40 * 60 });
  const tenk = makePlan({ goalDistance: "10k", goalSeconds: 46 * 60 });

  const sFull = rs.summarizePlanIntensity(full);
  const sHalf = rs.summarizePlanIntensity(half);
  const sTenk = rs.summarizePlanIntensity(tenk);

  // 주간 목표 거리(피크) — 풀 > 하프 > 10km
  assert.ok(sFull.peakWeeklyKm > sHalf.peakWeeklyKm, `풀 피크 ${sFull.peakWeeklyKm} > 하프 ${sHalf.peakWeeklyKm}`);
  assert.ok(sHalf.peakWeeklyKm > sTenk.peakWeeklyKm, `하프 피크 ${sHalf.peakWeeklyKm} > 10km ${sTenk.peakWeeklyKm}`);

  // 장거리(LSD) 상한 — 풀 32km · 하프 20km · 10km 16km
  assert.ok(sFull.maxLongKm > sHalf.maxLongKm && sHalf.maxLongKm > sTenk.maxLongKm);
  assert.ok(sFull.maxLongKm <= 32, `풀 LSD 상한 ${sFull.maxLongKm} <= 32`);
  assert.ok(sHalf.maxLongKm <= 20, `하프 LSD 상한 ${sHalf.maxLongKm} <= 20`);
  assert.ok(sTenk.maxLongKm <= 16, `10km LSD 상한 ${sTenk.maxLongKm} <= 16`);

  // 테이퍼링 기간 — 풀(4개월) 2주 · 하프 2주 · 10km 1주 (풀 6개월은 3주)
  assert.equal(sFull.taperWeeks, 2);
  assert.equal(sHalf.taperWeeks, 2);
  assert.equal(sTenk.taperWeeks, 1);
  const full6m = makePlan({ goalDistance: "full", duration: "6m" });
  assert.equal(rs.summarizePlanIntensity(full6m).taperWeeks, 3, "풀 26주는 테이퍼 3주");
  // 기간 프리셋과 무관하게 거리별 테이퍼: 10km 는 26주여도 1주
  assert.equal(tp.taperWeeksFor("10k", 26), 1);
  assert.equal(tp.taperWeeksFor("half", 26), 2);
});

test("종목별 핵심 훈련 비중 — 10km 는 스피드·역치↑ / 풀은 M(템포) 비중↑", () => {
  const full = makePlan({ goalDistance: "full", goalSeconds: 3 * 3600 + 30 * 60 });
  const half = makePlan({ goalDistance: "half", goalSeconds: 1 * 3600 + 40 * 60 });
  const tenk = makePlan({ goalDistance: "10k", goalSeconds: 46 * 60 });

  const kFull = countKinds(full);
  const kTenk = countKinds(tenk);
  const sFull = rs.summarizePlanIntensity(full);
  const sHalf = rs.summarizePlanIntensity(half);
  const sTenk = rs.summarizePlanIntensity(tenk);

  // 품질 훈련 비중(%) — 10km > 하프 > 풀
  assert.ok(sTenk.qualitySharePct > sFull.qualitySharePct, `10km 품질 비중 ${sTenk.qualitySharePct}% > 풀 ${sFull.qualitySharePct}%`);
  assert.ok(sHalf.qualitySharePct > sFull.qualitySharePct, `하프 품질 비중 ${sHalf.qualitySharePct}% > 풀 ${sFull.qualitySharePct}%`);

  // 풀: M 페이스(템포) 비중↑ / 10km: 스피드(R)·역치(T) 비중↑
  assert.ok((kFull.tempo ?? 0) > (kTenk.tempo ?? 0), "풀 템포(M) 세션 수 > 10km");
  assert.ok((kTenk.speed ?? 0) >= (kFull.speed ?? 0) && (kTenk.speed ?? 0) >= 2, "10km 스피드(R) 세션 증가");
  assert.ok((kTenk.threshold ?? 0) > (kFull.threshold ?? 0), "10km 역치(T) 세션 증가");
  // 롱런 세션 종류: 풀 특화 단계 후반 M 페이스 빌드업 존재
  const fullSpecificLong = full.weeks
    .filter((w) => w.phase === "specific")
    .flatMap((w) => w.days)
    .filter((d) => d.kind === "long");
  assert.ok(fullSpecificLong.some((d) => /M 페이스/.test(d.title)), "풀 특화 롱런 후반 M 페이스");
});

test("기간 프리셋마다 거리별 테이퍼 차이 — buildWeekSlices(4m, 10k) 는 테이퍼 1주, 합은 17주", () => {
  const tenk = tp.buildWeekSlices("4m", "10k");
  assert.equal(tenk.length, 17);
  assert.equal(tenk.filter((w) => w.phase === "taper").length, 1);
  const full = tp.buildWeekSlices("4m", "full");
  assert.equal(full.length, 17);
  assert.equal(full.filter((w) => w.phase === "taper").length, 2);
  // 기존 4m 풀 스플릿은 그대로(하위호환)
  assert.deepEqual(
    full.map((w) => w.phase),
    tp.buildWeekSlices("4m").map((w) => w.phase),
  );
});

test("커스텀 주수(weeksOverride) — 4~26주 밖은 검증 오류, 10주 10km 는 10주 · 테이퍼 1주로 생성", () => {
  const ok = makePlan({ goalDistance: "10k", goalSeconds: 46 * 60, weeksOverride: 10, duration: "4m" });
  assert.equal(ok.weeksCount, 10);
  assert.equal(ok.weeks.length, 10);
  assert.equal(ok.weeks.filter((w) => w.phase === "taper").length, 1);
  assert.equal(ok.phases.reduce((a, p) => a + p.weeks, 0), 10);
  assert.equal(ok.phases[ok.phases.length - 1].id, "taper");
  assert.equal(ok.weeks[9].days[6].isRace, true, "마지막 날이 레이스 데이");

  const tooShort = tp.validatePlannerInput({ ...BASE_INPUT, weeksOverride: 2 });
  assert.equal(tooShort.ok, false);
  const tooLong = tp.validatePlannerInput({ ...BASE_INPUT, weeksOverride: 30 });
  assert.equal(tooLong.ok, false);
});

/* ───────────────────── 2) 회원 대회 선택 (종목 · 날짜) ───────────────────── */

test("회원 종목 전환(풀→10km, 같은 대회 날짜) — 기간 유지 · 환산 목표 기록 · 10km 강도로 재생성", () => {
  const full = makePlan();
  const row = { start_date: full.weeks[0].startDate, race_date: full.weeks[full.weeks.length - 1].endDate, weeks: full.weeksCount };
  const normalized = rs.normalizeRaceSetupRequest(setupReq({ event: "10k", mainDate: row.race_date }), { today: "2026-12-31" });
  assert.equal(normalized.ok, true);
  const res = rs.applyMemberRaceSetup({ plan: full, row, request: normalized.value, today: "2026-12-31", nowIso: "2026-12-31T03:00:00.000Z" });
  assert.equal(res.ok, true, res.ok ? "" : res.error);
  assert.equal(res.eventChanged, true);
  assert.equal(res.timelineChanged, false);
  assert.equal(res.startDate, row.start_date);
  assert.equal(res.raceDate, row.race_date);
  assert.equal(res.weeks, 17);
  assert.equal(res.plan.goal.distance, "10k");
  assert.equal(res.plan.weeksCount, 17);
  assert.match(res.title, /^10km .+ \(17주\)$/);
  // 같은 VDOT 목표의 10km 환산 기록 — 대략 44~50분대(3:30 풀 VDOT 기준)
  assert.ok(res.goalTimeSec >= 42 * 60 && res.goalTimeSec <= 52 * 60, `환산 10km 목표 ${res.goalTimeSec}초`);
  const summary = rs.summarizePlanIntensity(res.plan);
  assert.equal(summary.taperWeeks, 1);
  assert.ok(summary.peakWeeklyKm < 60, "10km 주간 피크 거리 < 풀(약 70km)");
  // 저장된 raceSetup — plan_json 루트에서 다시 읽힌다
  assert.equal(res.plan.raceSetup?.event, "10k");
  assert.equal(res.plan.raceSetup?.mainName, "봄 마라톤");
  assert.equal(rs.readStoredRaceSetup(res.plan)?.mainDate, row.race_date);
});

test("회원 메인 대회 날짜 변경 — 오늘 기준 4~26주로 새 기간, 마지막 날 = 고른 대회 날짜", () => {
  const plan = makePlan();
  const row = { start_date: plan.weeks[0].startDate, race_date: plan.weeks[plan.weeks.length - 1].endDate, weeks: plan.weeksCount };
  const normalized = rs.normalizeRaceSetupRequest(
    setupReq({ event: "half", mainName: "직접 입력 하프", mainDate: "2027-03-14", subs: [{ name: "중간 10km", date: "2027-01-31", distance: "10k", intensity: "training" }] }),
    { today: "2026-12-31" },
  );
  assert.equal(normalized.ok, true);
  const res = rs.applyMemberRaceSetup({ plan, row, request: normalized.value, today: "2026-12-31", nowIso: "x" });
  assert.equal(res.ok, true, res.ok ? "" : res.error);
  assert.equal(res.timelineChanged, true);
  assert.equal(res.raceDate, "2027-03-14");
  assert.equal(res.plan.weeks[res.plan.weeks.length - 1].endDate, "2027-03-14");
  assert.equal(res.plan.weeks[res.plan.weeks.length - 1].days[6].date, "2027-03-14");
  assert.equal(res.plan.weeks[res.plan.weeks.length - 1].days[6].isRace, true);
  assert.equal(res.weeks, 10, "2026-12-31 → 2027-03-14 = 74일 → 10주");
  assert.equal(res.startDate, "2027-01-04");
  assert.equal(res.plan.goal.distance, "half");
  assert.ok(res.plan.weeks.filter((w) => w.phase === "taper").length === 2);

  // 서브 대회(2027-01-31)가 새 플랜 기간 안에 배치됨
  const subDay = dayOf(res.plan, "2027-01-31");
  assert.equal(subDay.isSubRace, true);
});

test("회원 대회 선택 거부 — 4주 미만 · 과거 날짜 · 서브 대회 > 메인 대회 · 서브 4개", () => {
  const plan = makePlan();
  const row = { start_date: plan.weeks[0].startDate, race_date: plan.weeks[plan.weeks.length - 1].endDate, weeks: plan.weeksCount };
  // 4주 미만(2027-01-20 → 21일)
  const shortNorm = rs.normalizeRaceSetupRequest(setupReq({ mainDate: "2027-01-20" }), { today: "2026-12-31" });
  assert.equal(shortNorm.ok, true);
  const shortRes = rs.applyMemberRaceSetup({ plan, row, request: shortNorm.value, today: "2026-12-31", nowIso: "x" });
  assert.equal(shortRes.ok, false);
  assert.match(shortRes.error, /4주 이상/);

  // 오늘 이전 날짜는 정규화에서 거부
  const past = rs.normalizeRaceSetupRequest(setupReq({ mainDate: "2026-12-30" }), { today: "2026-12-31" });
  assert.equal(past.ok, false);

  // 서브 대회가 메인 대회보다 뒤
  const after = rs.normalizeRaceSetupRequest(
    setupReq({ mainDate: "2027-04-25", subs: [{ name: "늦은 서브", date: "2027-04-26", distance: "10k", intensity: "training" }] }),
    { today: "2026-12-31" },
  );
  assert.equal(after.ok, false);

  // 서브 대회 날짜 중복
  const dup = rs.normalizeRaceSetupRequest(
    setupReq({
      mainDate: "2027-04-25",
      subs: [
        { name: "A", date: "2027-01-10", distance: "10k", intensity: "training" },
        { name: "B", date: "2027-01-10", distance: "half", intensity: "check" },
      ],
    }),
    { today: "2026-12-31" },
  );
  assert.equal(dup.ok, false);

  // 최대 3개 초과
  const four = rs.normalizeRaceSetupRequest(
    setupReq({
      mainDate: "2027-04-25",
      subs: [
        { name: "A", date: "2027-01-10", distance: "10k", intensity: "training" },
        { name: "B", date: "2027-01-24", distance: "10k", intensity: "check" },
        { name: "C", date: "2027-02-14", distance: "half", intensity: "training" },
        { name: "D", date: "2027-03-14", distance: "half", intensity: "check" },
      ],
    }),
    { today: "2026-12-31" },
  );
  assert.equal(four.ok, false);

  // 종목 잘못 / 서브 대회 이름 없음
  assert.equal(rs.normalizeRaceSetupRequest(setupReq({ event: "5k" }), { today: "2026-12-31" }).ok, false);
  assert.equal(
    rs.normalizeRaceSetupRequest(
      setupReq({ mainDate: "2027-04-25", subs: [{ name: "  ", date: "2027-01-10", distance: "10k", intensity: "training" }] }),
      { today: "2026-12-31" },
    ).ok,
    false,
  );

  // 새 대회 날짜가 바뀌며 서브 대회가 새 플랜 기간 밖(시작 전)이면 거부
  const outside = rs.normalizeRaceSetupRequest(
    setupReq({ mainDate: "2027-03-14", subs: [{ name: "멀리 서브", date: "2026-12-20", distance: "10k", intensity: "training" }] }),
    { today: "2026-12-31" },
  );
  // 과거 날짜라 정규화 단계에서 거부되지만, 오늘 이후라도 시작 전이면 apply 에서 거부한다
  const earlyToday = rs.normalizeRaceSetupRequest(
    setupReq({ mainDate: "2027-03-14", subs: [{ name: "시작 전 서브", date: "2027-01-02", distance: "10k", intensity: "training" }] }),
    { today: "2026-12-31" },
  );
  assert.equal(earlyToday.ok, true);
  const outsideRes = rs.applyMemberRaceSetup({ plan, row, request: earlyToday.value, today: "2026-12-31", nowIso: "x" });
  assert.equal(outsideRes.ok, false, "새 플랜 시작일(2027-01-04) 전날 서브 대회는 기간 밖이라 거부");
  assert.equal(outside.ok, false);
});

/* ───────────────────── 3) 서브 대회 훈련형 연결 + 자동 조절 ───────────────────── */

test("서브 대회 당일 — 예정된 장거리(LSD)가 서브 대회로 대체되고 전후 자동 조절(미니 테이퍼 · 회복)", () => {
  const plan = makePlan();
  // 기준: 1주차 일요일(2027-01-03)은 원래 LSD 14km
  assert.equal(dayOf(plan, "2027-01-03").kind, "long");
  const setup = {
    version: 1,
    event: "10k",
    mainName: "봄 마라톤",
    mainDate: "2027-04-25",
    mainRaceId: null,
    subs: [{ id: "s1", name: "신년 10km", date: "2027-01-03", distance: "10k", intensity: "training" }],
    updatedAt: "x",
    updatedBy: "member",
  };
  const out = rs.applyRaceSetupToPlan(plan, setup);

  // 당일: 서브 대회(훈련 연결)로 대체 — isRace 아님(메인 대회와 구분)
  const subDay = dayOf(out, "2027-01-03");
  assert.equal(subDay.isSubRace, true);
  assert.equal(subDay.isRace, false);
  assert.equal(subDay.kind, "race");
  assert.equal(subDay.subRaceIntensity, "training");
  assert.equal(subDay.distanceKm, 10);
  assert.match(subDay.title, /🏁 신년 10km · 서브 대회/);
  assert.match(subDay.note, /서브 대회 \(훈련 연결\)/);
  assert.ok(!out.weeks.flatMap((w) => w.days).some((d) => d.date === "2027-01-03" && d.kind === "long"), "장거리 중복 없음");

  // 직전 미니 테이퍼(10km 서브 → 2일): D-1 휴식 · D-2 가벼운 조깅
  const d1 = dayOf(out, "2027-01-02");
  assert.equal(d1.kind, "rest");
  assert.equal(d1.raceAdjust, "mini_taper");
  assert.equal(d1.distanceKm, 0);
  const d2 = dayOf(out, "2027-01-01");
  assert.ok(["recovery", "easy"].includes(d2.kind));
  assert.equal(d2.raceAdjust, "mini_taper");
  assert.equal(d2.distanceKm, 3);
  // 10km 서브는 2일 전까지만 미니 테이퍼 — D-3(12/31)은 원래 품질 훈련 유지
  const d3 = dayOf(out, "2026-12-31");
  assert.equal(d3.raceAdjust, undefined);
  assert.equal(d3.kind, dayOf(plan, "2026-12-31").kind);

  // 직후 회복 조깅 D+1 3km · D+2 4km
  const p1 = dayOf(out, "2027-01-04");
  const p2 = dayOf(out, "2027-01-05");
  assert.equal(p1.kind, "recovery");
  assert.equal(p1.raceAdjust, "post_recovery");
  assert.equal(p1.distanceKm, 3);
  assert.equal(p2.kind, "recovery");
  assert.equal(p2.raceAdjust, "post_recovery");
  assert.equal(p2.distanceKm, 4);

  // 주간 합계 재계산 — 1주차 totalKm == 일별 거리 합
  const w1 = out.weeks.find((w) => w.index === 1);
  const sum = Math.round(w1.days.reduce((a, d) => a + d.distanceKm, 0) * 10) / 10;
  assert.equal(w1.totalKm, sum);

  // 메인 대회 레이스 데이는 그대로 isRace + 고른 대회 이름
  const mainDay = out.weeks[out.weeks.length - 1].days[6];
  assert.equal(mainDay.isRace, true);
  assert.equal(mainDay.raceName, "봄 마라톤");
});

test("하프 서브 대회 — 직전 3일 미니 테이퍼(하드 훈련→이지런) · 85~90% 체크 강도 문구", () => {
  const plan = makePlan();
  const setup = {
    version: 1,
    event: "full",
    mainName: "",
    mainDate: "2027-04-25",
    mainRaceId: null,
    subs: [{ id: "s2", name: "봄 하프", date: "2027-03-14", distance: "half", intensity: "check" }],
    updatedAt: "x",
    updatedBy: "member",
  };
  const out = rs.applyRaceSetupToPlan(plan, setup);
  const subDay = dayOf(out, "2027-03-14");
  assert.equal(subDay.isSubRace, true);
  assert.equal(subDay.distanceKm, 21.1);
  assert.equal(subDay.subRaceIntensity, "check");
  assert.match(subDay.main.join(" "), /85~90%/);
  // 하프는 3일 전까지 미니 테이퍼 — 3/11(목) 하드 훈련은 이지런 4km 로 축소
  const d3 = dayOf(out, "2027-03-11");
  assert.equal(d3.raceAdjust, "mini_taper");
  assert.equal(d3.kind, "easy");
  assert.equal(d3.distanceKm, 4);
  assert.equal(dayOf(out, "2027-03-12").raceAdjust, "mini_taper");
  assert.equal(dayOf(out, "2027-03-13").kind, "rest");
  assert.equal(dayOf(out, "2027-03-15").kind, "recovery");
  assert.equal(dayOf(out, "2027-03-16").kind, "recovery");
  // 기본 대회 이름이 비면 종목 라벨로 표시
  assert.equal(dayOf(out, "2027-04-25").raceName, "풀코스 목표 대회");
});

test("서브 대회 직후 3일 장거리는 거리 축소(장거리 중복 방지) · LSD 대체 강도 · 로드맵 흐름", () => {
  const plan = makePlan();
  const baseSun = dayOf(plan, "2027-01-17"); // 3주차 일요일 LSD
  assert.equal(baseSun.kind, "long");
  const setup = {
    version: 1,
    event: "full",
    mainName: "봄 마라톤",
    mainDate: "2027-04-25",
    mainRaceId: null,
    subs: [
      { id: "s3", name: "목요 10k", date: "2027-01-14", distance: "10k", intensity: "lsd" },
      { id: "s1", name: "신년 10km", date: "2027-01-03", distance: "10k", intensity: "training" },
    ],
    updatedAt: "x",
    updatedBy: "member",
  };
  const out = rs.applyRaceSetupToPlan(plan, setup);
  const subDay = dayOf(out, "2027-01-14");
  assert.equal(subDay.isSubRace, true);
  assert.equal(subDay.subRaceIntensity, "lsd");
  assert.match(subDay.main.join(" "), /LSD 대체/);
  const sun = dayOf(out, "2027-01-17");
  assert.equal(sun.kind, "long");
  assert.equal(sun.raceAdjust, "long_capped");
  assert.ok(sun.distanceKm < baseSun.distanceKm, `축소 ${sun.distanceKm} < ${baseSun.distanceKm}`);
  assert.match(sun.title, /축소/);

  // 로드맵: 서브(날짜순) → 메인, D-Day 라벨
  const roadmap = rs.buildRaceRoadmap(setup, "2026-12-31");
  assert.equal(roadmap.length, 3);
  assert.deepEqual(
    roadmap.map((i) => i.kind),
    ["sub", "sub", "main"],
  );
  assert.equal(roadmap[0].date, "2027-01-03");
  assert.equal(roadmap[0].ddayLabel, "D-3");
  assert.equal(roadmap[0].label, "서브 10km");
  assert.equal(roadmap[0].intensityLabel, "훈련 페이스");
  assert.equal(roadmap[2].kind, "main");
  assert.equal(roadmap[2].name, "봄 마라톤");
  assert.equal(roadmap[2].label, "메인 풀코스");
  assert.equal(roadmap[2].ddayLabel, "D-115");
});

/* ───────────────────── 4) 하위호환 · 관리자 요약 · 접근 정책 ───────────────────── */

test("기존 데이터 호환 — raceSetup 없는 plan_json 은 플랜 종목 · 대회일 기본값으로 동작", () => {
  const plan = makePlan();
  const legacySetup = rs.readPlanRaceSetup(plan, "2027-04-25");
  assert.equal(legacySetup.event, "full");
  assert.equal(legacySetup.mainName, "");
  assert.equal(legacySetup.mainDate, "2027-04-25");
  assert.deepEqual(legacySetup.subs, []);
  // 플랜 모델도 raceSetup 기본값을 항상 포함(구버전 행도 화면이 깨지지 않음)
  const row = {
    id: "00000000-0000-4000-8000-000000000001",
    member_id: "11111111-1111-4111-8111-111111111111",
    assigned_by: null,
    title: "풀 마라톤 3:30:00 (17주)",
    goal_event: "full",
    goal_time_sec: 3 * 3600 + 30 * 60,
    weeks: plan.weeksCount,
    start_date: "2026-12-28",
    race_date: "2027-04-25",
    plan_json: plan,
    completed_dates: [],
    status: "active",
    created_at: "2026-12-27T00:00:00.000Z",
    updated_at: "2026-12-27T00:00:00.000Z",
  };
  const memberPlan = ap.buildMemberAssignedPlan(row, "2026-12-31");
  assert.ok(memberPlan);
  assert.equal(memberPlan.raceSetup.event, "full");
  assert.equal(memberPlan.raceSetup.subs.length, 0);
  // raceSetup 이 붙은 plan_json 도 isTrainingPlanShape 검증을 그대로 통과
  const withSetup = rs.applyRaceSetupToPlan(plan, { ...legacySetup, event: "10k", subs: [{ id: "a", name: "A", date: "2027-01-03", distance: "10k", intensity: "training" }] });
  assert.equal(ap.isTrainingPlanShape(withSetup), true);
  assert.equal(ap.parseAssignedPlanJson(JSON.stringify(withSetup)).raceSetup.subs.length, 1);
});

test("관리자 배정 모달용 기존 플랜 요약 — 종목 · 메인 대회 · 서브 대회 수", () => {
  // raceSetup 이 저장된 플랜
  const custom = rs.applyRaceSetupToPlan(makePlan(), {
    version: 1,
    event: "10k",
    mainName: "서울 10km",
    mainDate: "2027-04-25",
    mainRaceId: "r1",
    subs: [
      { id: "a", name: "신년 10km", date: "2027-01-03", distance: "10k", intensity: "training" },
      { id: "b", name: "봄 하프", date: "2027-03-14", distance: "half", intensity: "check" },
    ],
    updatedAt: "x",
    updatedBy: "member",
  });
  const s = rs.summarizeActivePlanRace(custom, { goalEvent: "full", raceDate: "2027-04-25" });
  assert.equal(s.eventLabel, "10km");
  assert.equal(s.mainName, "서울 10km");
  assert.equal(s.subRaceCount, 2);

  // raceSetup 없는 기존 플랜 — goal_event 폴백
  const legacy = rs.summarizeActivePlanRace(makePlan(), { goalEvent: "half", raceDate: "2027-02-28" });
  assert.equal(legacy.eventLabel, "하프 마라톤");
  assert.equal(legacy.mainName, null);
  assert.equal(legacy.subRaceCount, 0);
  assert.equal(legacy.mainDate, "2027-02-28");
});

test("총관리자 배정 API 접근 정책 — 비로그인 401 · 일반 회원 403 · 총관리자만 허용", () => {
  assert.equal(access.resolveAdminTrainingPlanAccess({ hasSession: false, platformRole: "admin" }), "login");
  assert.deepEqual(access.adminTrainingPlanAccessError({ hasSession: false }), { status: 401, error: "로그인이 필요합니다." });

  assert.equal(access.resolveAdminTrainingPlanAccess({ hasSession: true, platformRole: "member" }), "forbidden");
  assert.equal(access.adminTrainingPlanAccessError({ hasSession: true, platformRole: "member" })?.status, 403);
  assert.equal(access.adminTrainingPlanAccessError({ hasSession: true, platformRole: null })?.status, 403);

  assert.equal(access.resolveAdminTrainingPlanAccess({ hasSession: true, platformRole: "admin" }), "ok");
  assert.equal(access.adminTrainingPlanAccessError({ hasSession: true, platformRole: "admin" }), null);
});

test("종목 선택지 라벨 · 강도 안내 — 풀코스 42.2km / 하프 21.1km / 10km", () => {
  assert.deepEqual(
    rs.RACE_SETUP_EVENT_OPTIONS.map((o) => `${o.label} ${o.kmLabel}`),
    ["풀코스 42.2km", "하프 21.1km", "10km 10km"],
  );
  assert.match(rs.describeEventIntensity("10k").detail, /테이퍼 1주/);
  assert.match(rs.describeEventIntensity("half").detail, /테이퍼 2주/);
  assert.match(rs.describeEventIntensity("full").detail, /테이퍼 2~3주/);
  assert.equal(rs.SUB_RACE_INTENSITY_LABELS.training, "훈련 페이스");
  assert.equal(rs.SUB_RACE_INTENSITY_LABELS.check, "85~90% 체크");
  assert.equal(rs.SUB_RACE_INTENSITY_LABELS.lsd, "LSD 대체");
});


/* ───────────────────── 5) 관리자 회원 선택기 — 크루 필터 · 검색 ───────────────────── */

test("회원 선택기 크루 필터 — 특정 크루 승인 멤버만 남기고 칩 인원수를 센다", () => {
  const members = [
    { id: "1", name: "김부스터", crews: ["부스터 러닝크루"], email: "boost1@example.com" },
    { id: "2", name: "이부스터", crews: ["부스터 러닝크루", "오산 러닝"], email: "boost2@example.com" },
    { id: "3", name: "박오산", crews: ["오산 러닝"], email: "osan@example.com" },
    { id: "4", name: "최무소속", crews: [], email: null },
  ];
  const chips = filter.listAssignableCrewChips(members);
  assert.deepEqual(
    chips.map((c) => `${c.name}:${c.count}`),
    ["부스터 러닝크루:2", "오산 러닝:2", "무소속:1"],
  );
  // 특정 크루 — 그 크루 소속만
  assert.deepEqual(
    filter.filterAssignableMembers(members, { crew: "부스터 러닝크루" }).map((m) => m.id),
    ["1", "2"],
  );
  // 무소속
  assert.deepEqual(
    filter.filterAssignableMembers(members, { crew: filter.NO_CREW_KEY }).map((m) => m.id),
    ["4"],
  );
  // 크루 + 검색(이름 · 이메일) 조합
  assert.deepEqual(
    filter.filterAssignableMembers(members, { crew: "부스터 러닝크루", query: "이부스터" }).map((m) => m.id),
    ["2"],
  );
  assert.deepEqual(
    filter.filterAssignableMembers(members, { crew: "부스터 러닝크루", query: "BOOST1@" }).map((m) => m.id),
    ["1"],
  );
  // 검색어에 다른 크루 이름이 들어가도 그 크루 기준으로 좁혀진다(크루 필터 우선)
  assert.deepEqual(
    filter.filterAssignableMembers(members, { crew: "오산 러닝", query: "부스터" }).map((m) => m.id),
    ["2"],
  );
  assert.equal(filter.crewFilterLabel(filter.ALL_CREW_KEY), "전체 크루");
  assert.equal(filter.crewFilterLabel(filter.NO_CREW_KEY), "무소속");
  assert.equal(filter.crewFilterLabel("부스터 러닝크루"), "부스터 러닝크루");
});


/* ───────────────────── 6) 070 — 보강운동 포함 선택(러닝만 ↔ 러닝+근력·보강운동) ───────────────────── */

function makeRowWithPlan(plan, extra = {}) {
  return {
    id: "00000000-0000-4000-8000-000000000002",
    member_id: "11111111-1111-4111-8111-111111111112",
    assigned_by: null,
    title: `${plan.goal.label} ${plan.goal.timeLabel} (${plan.weeksCount}주)`,
    goal_event: plan.goal.distance,
    goal_time_sec: Math.round(plan.goal.seconds),
    weeks: plan.weeksCount,
    start_date: plan.weeks[0].startDate,
    race_date: plan.weeks[plan.weeks.length - 1].endDate,
    plan_json: plan,
    completed_dates: [],
    status: "active",
    created_at: "2026-12-27T00:00:00.000Z",
    updated_at: "2026-12-27T00:00:00.000Z",
    ...extra,
  };
}

test("070 배정 페이로드 정규화 — includeStrength 기본 false(러닝만) · true 면 plan_json.strengthIncluded 에 저장", () => {
  const plan = makePlan();
  const base = { title: "", planJson: plan };
  const dflt = ap.normalizeAssignPlanPayload(base);
  assert.equal(dflt.ok, true);
  assert.equal(dflt.value.includeStrength, false, "기본값은 러닝만");
  assert.equal(dflt.value.planJson.strengthIncluded, false);

  const on = ap.normalizeAssignPlanPayload({ planJson: makePlan(), includeStrength: true });
  assert.equal(on.ok, true);
  assert.equal(on.value.includeStrength, true);
  assert.equal(on.value.planJson.strengthIncluded, true);

  const onPlanField = ap.normalizeAssignPlanPayload({ planJson: { ...makePlan(), strengthIncluded: true } });
  assert.equal(onPlanField.ok, true);
  assert.equal(onPlanField.value.includeStrength, true);
});

test("070 회원 응답 강제 — 러닝만(플래그 없음/false) 플랜은 근력·보강운동 데이터를 서버에서 벗긴다", () => {
  const plan = makePlan();
  const hasStrengthText = plan.weeks.some((w) => w.days.some((d) => Boolean(d.strength)));
  assert.equal(hasStrengthText, true, "원본 플랜에는 근력 코칭 텍스트가 있다");

  // 기존 배정 플랜(플래그 없음) → 기본 러닝만
  const legacy = ap.buildMemberAssignedPlan(makeRowWithPlan(plan), "2026-12-31");
  assert.ok(legacy);
  assert.equal(legacy.strengthIncluded, false);
  assert.equal(
    legacy.plan.weeks.every((w) => w.days.every((d) => d.strength === null)),
    true,
    "러닝만 배정 회원 응답에는 day.strength 가 없다",
  );
  assert.equal(legacy.plan.weeks[0].days.length, 7, "러닝 스케줄(주간·일간)은 그대로");

  // 명시적으로 false
  const offPlan = { ...makePlan(), strengthIncluded: false };
  const off = ap.buildMemberAssignedPlan(makeRowWithPlan(offPlan), "2026-12-31");
  assert.equal(off.strengthIncluded, false);
  assert.equal(off.plan.weeks.every((w) => w.days.every((d) => d.strength === null)), true);

  // 관리자 검수(isAdmin)는 원본 근력 텍스트 유지
  const adminView = ap.buildMemberAssignedPlan(makeRowWithPlan(plan), "2026-12-31", { isAdmin: true });
  assert.equal(adminView.plan.weeks.some((w) => w.days.some((d) => Boolean(d.strength))), true);
});

test("070 · 🔒 보강운동 블라인드 — strengthIncluded(true) 여도 일반 회원 응답은 벗겨지고 관리자만 원본 유지", () => {
  const onPlan = { ...makePlan(), strengthIncluded: true };
  const on = ap.buildMemberAssignedPlan(makeRowWithPlan(onPlan), "2026-12-31");
  assert.ok(on);
  assert.equal(on.strengthIncluded, false, "일반 회원 응답 strengthIncluded=false");
  assert.equal(on.plan.strengthIncluded, false);
  assert.equal(on.plan.weeks.every((w) => w.days.every((d) => d.strength === null)), true, "일반 회원 응답에 day.strength 없음");
  assert.equal(on.plan.principles.some((p) => p.id === "strength"), false, "근력 원칙 없음");

  // 관리자(isAdmin)는 저장된 원본 그대로 — 보강운동 포함 플랜의 근력 데이터가 보인다
  const adminOn = ap.buildMemberAssignedPlan(makeRowWithPlan(onPlan), "2026-12-31", { isAdmin: true });
  assert.ok(adminOn);
  assert.equal(adminOn.strengthIncluded, true);
  assert.equal(adminOn.plan.weeks.some((w) => w.days.some((d) => Boolean(d.strength))), true);
  assert.equal(adminOn.plan.principles.some((p) => p.id === "strength"), true);

  // 대회 설정으로 스케줄을 다시 짜도 「보강운동 포함」 표시가 유지된다
  const row = { start_date: onPlan.weeks[0].startDate, race_date: onPlan.weeks[onPlan.weeks.length - 1].endDate, weeks: onPlan.weeksCount };
  const norm = rs.normalizeRaceSetupRequest(setupReq({ mainDate: row.race_date }), { today: "2026-12-31" });
  const res = rs.applyMemberRaceSetup({ plan: onPlan, row, request: norm.value, today: "2026-12-31", nowIso: "x" });
  assert.equal(res.ok, true);
  assert.equal(res.plan.strengthIncluded, true, "재생성 후에도 strengthIncluded 유지");
  // 러닝만 플랜을 다시 짜면 false 유지
  const offPlan = { ...makePlan(), strengthIncluded: false };
  const res2 = rs.applyMemberRaceSetup({ plan: offPlan, row, request: norm.value, today: "2026-12-31", nowIso: "x" });
  assert.equal(res2.ok, true);
  assert.equal(res2.plan.strengthIncluded, false, "재생성 후에도 러닝만 유지");
});
