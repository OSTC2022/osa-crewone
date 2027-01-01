/**
 * 크루원 「배정된 회원 관리」 카드 클릭·수정 기능 — 단위 테스트
 *   실행: node --test scripts/assigned-plan-edit.test.mjs   (booster-crew 폴더에서)
 *
 *  · 권한 게이트 — 비로그인 401 · 일반 회원 403 · 총관리자 허용 (라우트 소스가 실제로 검사)
 *  · PATCH /api/admin/training-plans/[id] — 기존 id 유지 · title/goal_event/goal_time_sec/weeks/start_date/race_date/plan_json 만 갱신
 *      → completed_dates · status · delivery_mode · released_until_week · member_id 는 건드리지 않는다(완료 체크·공개 주차 보존)
 *  · plan_json 병합 — strengthIncluded · raceSetup · releasedWeeks 등 기존 메타 보존 + 새 스케줄 반영 + includeStrength 토글
 *  · 저장된 입력(input) 복원 — 회원 이름 · 종목 · 목표 기록 · 기간 · 시작일 · 현재 기록 · 주간 마일리지 · 훈련 일수 · 포인트 요일 · 보강운동 포함 · 수준
 *  · 관리자 상세(loadAdminAssignedPlanDetail) · 수정 저장(updateAssignedPlanContent) 가짜 DB 흐름
 *  · UI 소스 — 카드 본문 탭·✏️ 수정 버튼 · 편집 배너 · 저장/취소 · 토스트 · 자동 새로고침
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

process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "test-dummy-service-role-key";

const ap = await import("../lib/assigned-training-plans.ts");
const srv = await import("../lib/assigned-training-plans-server.ts");
const tp = await import("../lib/training-planner.ts");
const access = await import("../lib/admin-training-plan-access.ts");

const PLAN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MEMBER_ID = "11111111-1111-4111-8111-111111111111";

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
    weightKg: 70,
    weightTier: "general",
    strengthLevel: 3,
    muscleCondition: "good",
    age: null,
    bodyFatPct: null,
    maxHr: null,
    duration: "1m",
    startDate: "2026-12-28",
    ...overrides,
  };
}

function makePlan(overrides = {}) {
  return tp.buildTrainingPlan(makeInput(overrides));
}

function makeRow({ plan = makePlan(), ...overrides } = {}) {
  const start = plan.weeks[0].startDate;
  const race = String(plan.weeks[plan.weeks.length - 1].days.slice(-1)[0].date).slice(0, 10);
  return {
    id: PLAN_ID,
    member_id: MEMBER_ID,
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
    delivery_mode: "weekly",
    released_until_week: 1,
    created_at: "2026-12-27T00:00:00.000Z",
    updated_at: "2026-12-27T00:00:00.000Z",
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/*  1) 권한 — 비로그인 401 · 일반 회원 403 · 총관리자 허용                  */
/* ------------------------------------------------------------------ */

test("수정 API 접근 정책 — 비로그인 401 · 일반 회원 403 · 총관리자만 허용", () => {
  assert.equal(access.resolveAdminTrainingPlanAccess({ hasSession: false, platformRole: "admin" }), "login");
  assert.deepEqual(access.adminTrainingPlanAccessError({ hasSession: false }), {
    status: 401,
    error: "로그인이 필요합니다.",
  });
  assert.equal(access.adminTrainingPlanAccessError({ hasSession: true, platformRole: "member" })?.status, 403);
  assert.equal(access.adminTrainingPlanAccessError({ hasSession: true, platformRole: null })?.status, 403);
  assert.equal(access.adminTrainingPlanAccessError({ hasSession: true, platformRole: "crew_admin" })?.status, 403);
  assert.equal(access.resolveAdminTrainingPlanAccess({ hasSession: true, platformRole: "admin" }), "ok");
  assert.equal(access.adminTrainingPlanAccessError({ hasSession: true, platformRole: "admin" }), null);
});

test("수정 라우트 소스 — GET/PATCH 모두 requireSession + platform_role 검증 · PATCH 는 레이트리밋 + [id] 경로", () => {
  const src = readFileSync(path.join(root, "app/api/admin/training-plans/[id]/route.ts"), "utf8");
  assert.match(src, /requireSession\(\)/);
  assert.match(src, /adminTrainingPlanAccessError\(/);
  assert.match(src, /platform_role/);
  assert.match(src, /export async function GET/);
  assert.match(src, /export async function PATCH/);
  assert.match(src, /loadAdminAssignedPlanDetail\(/);
  assert.match(src, /updateAssignedPlanContent\(/);
  assert.match(src, /enforceRateLimit\(request, "admin:training-plan-write"/);
  // 두 메서드 모두 requirePlatformAdmin 게이트를 통과해야 본문에 도달한다
  const getBody = src.slice(src.indexOf("export async function GET"), src.indexOf("export async function PATCH"));
  const patchBody = src.slice(src.indexOf("export async function PATCH"));
  assert.match(getBody, /const auth = await requirePlatformAdmin\(\);[\s\S]*if \(auth\.error\) return auth\.error;/);
  assert.match(patchBody, /const auth = await requirePlatformAdmin\(\);[\s\S]*if \(auth\.error\) return auth\.error;/);
});

/* ------------------------------------------------------------------ */
/*  2) 저장된 입력(input) 복원                                           */
/* ------------------------------------------------------------------ */

test("입력 복원 — 회원 이름·종목·목표 기록·기간·시작일·현재 기록·주간 마일리지·일수·포인트 요일·체중 수준·근력/근육 상태", () => {
  const input = makeInput({
    athleteName: "김러너",
    goalDistance: "half",
    goalSeconds: 1 * 3600 + 40 * 60,
    currentDistance: "10k",
    currentSeconds: 45 * 60 + 30,
    weeklyKm: 55,
    daysPerWeek: 6,
    pointDays: ["화", "일"],
    gender: "female",
    heightCm: 168,
    weightKg: 58.5,
    weightTier: "competitive",
    strengthLevel: 4,
    muscleCondition: "fatigued",
    age: 34,
    bodyFatPct: 18.5,
    maxHr: 192,
    duration: "3m",
    startDate: "2027-01-04",
    weeksOverride: 12,
  });
  const plan = tp.buildTrainingPlan(input);
  const restored = ap.readPlannerInputForEdit(plan);

  assert.ok(restored, "복원된 입력이 있어야 한다");
  assert.equal(restored.athleteName, "김러너");
  assert.equal(restored.goalDistance, "half");
  assert.equal(restored.goalSeconds, 100 * 60);
  assert.equal(restored.currentDistance, "10k");
  assert.equal(restored.currentSeconds, 45 * 60 + 30);
  assert.equal(restored.weeklyKm, 55);
  assert.equal(restored.daysPerWeek, 6);
  assert.deepEqual(restored.pointDays, ["화", "일"]);
  assert.equal(restored.gender, "female");
  assert.equal(restored.heightCm, 168);
  assert.equal(restored.weightKg, 58.5);
  assert.equal(restored.weightTier, "competitive");
  assert.equal(restored.strengthLevel, 4);
  assert.equal(restored.muscleCondition, "fatigued");
  assert.equal(restored.age, 34);
  assert.equal(restored.bodyFatPct, 18.5);
  assert.equal(restored.maxHr, 192);
  assert.equal(restored.duration, "3m");
  assert.equal(restored.startDate, "2027-01-04");
  assert.equal(restored.weeksOverride, 12);

  // 복원한 입력으로 다시 생성한 스케줄은 원본과 같은 기간·주수·목표를 가진다
  const rebuilt = tp.buildTrainingPlan(restored);
  assert.equal(rebuilt.weeksCount, plan.weeksCount);
  assert.equal(rebuilt.goal.timeLabel, plan.goal.timeLabel);
  assert.equal(rebuilt.weeks[0].startDate, plan.weeks[0].startDate);
  assert.equal(rebuilt.weeks.at(-1).days.at(-1).date, plan.weeks.at(-1).days.at(-1).date);
  assert.equal(tp.validatePlannerInput(restored).ok, true);
});

test("입력 복원 — 빠진 값·깨진 값은 안전 기본값으로 채우고 시작일이 없으면 null", () => {
  const plan = makePlan();
  delete plan.input.weightTier; // 061 이전 배정(수준 필드 없음)
  delete plan.input.age;
  plan.input.athleteName = "";
  const restored = ap.readPlannerInputForEdit(plan);
  assert.equal(restored.weightTier, "general");
  assert.equal(restored.age, null);
  assert.equal(restored.athleteName, "");
  assert.equal(restored.startDate, plan.input.startDate);

  // 깨진 입력 → 기본값 + 플랜 메타(startDate) 보완
  const broken = ap.readPlannerInputForEdit(
    { input: { goalDistance: "bogus", daysPerWeek: 99, pointDays: ["월"], gender: "x", heightCm: 10, weightKg: 999, duration: "9y" } },
    "2027-02-01",
  );
  assert.equal(broken.goalDistance, "full");
  assert.equal(broken.daysPerWeek, 5);
  assert.deepEqual(broken.pointDays, ["목", "일"]);
  assert.equal(broken.gender, "male");
  assert.equal(broken.heightCm, 175);
  assert.equal(broken.weightKg, 70);
  assert.equal(broken.duration, "4m");
  assert.equal(broken.startDate, "2027-02-01");

  assert.equal(ap.readPlannerInputForEdit(null), null);
  assert.equal(ap.readPlannerInputForEdit("not json"), null);
  assert.equal(ap.readPlannerInputForEdit({ input: {} }), null);
});

/* ------------------------------------------------------------------ */
/*  3) plan_json 병합 — 기존 메타 유지                                    */
/* ------------------------------------------------------------------ */

test("plan_json 병합 — 새 스케줄 반영 + 기존 strengthIncluded · raceSetup · releasedWeeks 등 루트 메타 보존", () => {
  const oldPlan = makePlan({ goalDistance: "full", goalSeconds: 3 * 3600 + 30 * 60 });
  oldPlan.strengthIncluded = true;
  oldPlan.raceSetup = { event: "full", mainName: "서울 마라톤", mainDate: "2027-01-24", mainRaceId: null, subs: [] };
  oldPlan.releasedWeeks = [1, 2];

  const newPlan = makePlan({
    goalDistance: "half",
    goalSeconds: 1 * 3600 + 40 * 60,
    startDate: "2027-01-04",
    weeksOverride: 12,
  });

  // includeStrength 미지정 → 기존 true 유지
  const kept = ap.mergeEditedPlanJson(oldPlan, newPlan);
  assert.equal(kept.strengthIncluded, true);
  assert.deepEqual(kept.raceSetup, oldPlan.raceSetup);
  assert.deepEqual(kept.releasedWeeks, [1, 2]);
  assert.equal(kept.goal.distance, "half");
  assert.equal(kept.weeksCount, 12);
  assert.equal(kept.input.startDate, "2027-01-04");

  // includeStrength 명시 → 토글
  const toggledOff = ap.mergeEditedPlanJson(oldPlan, newPlan, { includeStrength: false });
  assert.equal(toggledOff.strengthIncluded, false);
  assert.deepEqual(toggledOff.raceSetup, oldPlan.raceSetup);

  const oldFalse = makePlan();
  oldFalse.strengthIncluded = false;
  const toggledOn = ap.mergeEditedPlanJson(oldFalse, newPlan, { includeStrength: true });
  assert.equal(toggledOn.strengthIncluded, true);

  // 기존 plan_json 이 문자열이어도 병합된다
  const fromString = ap.mergeEditedPlanJson(JSON.stringify(oldPlan), newPlan);
  assert.equal(fromString.strengthIncluded, true);
  assert.deepEqual(fromString.raceSetup, oldPlan.raceSetup);
});

/* ------------------------------------------------------------------ */
/*  4) updateAssignedPlanContent — 같은 id · 최소 컬럼만 · 완료 체크 보존     */
/* ------------------------------------------------------------------ */

function makeFakeAssignedDb({ row = null, member = null, crews = [], memberships = [], updateError = null, selectError = null, updateReturns = null } = {}) {
  const state = { updates: [], updateFilters: [], lookups: [], updatePayload: null, updatedId: null };

  const db = {
    from(table) {
      if (table === "assigned_training_plans") {
        return {
          select(cols) {
            state.lookups.push(cols);
            return {
              eq(col, val) {
                state.updateFilters.push([col, val]);
                return {
                  maybeSingle: async () => {
                    if (selectError) return { data: null, error: selectError };
                    return { data: row, error: null };
                  },
                };
              },
            };
          },
          update(payload) {
            state.updatePayload = payload;
            state.updates.push(payload);
            return {
              eq(col, val) {
                state.updatedId = val;
                return {
                  select: async () => {
                    if (updateError) return { data: null, error: updateError };
                    if (updateReturns !== null) return { data: updateReturns, error: null };
                    return { data: val === row?.id ? [{ id: val }] : [], error: null };
                  },
                };
              },
            };
          },
        };
      }
      if (table === "crew_members") {
        return {
          select() {
            return {
              in: async () => ({ data: member ? [member] : [], error: null }),
            };
          },
        };
      }
      if (table === "crews") {
        return {
          select() {
            return { in: async () => ({ data: crews, error: null }) };
          },
        };
      }
      if (table === "crew_memberships") {
        return {
          select() {
            return {
              in() {
                return { order: async () => ({ data: memberships, error: null }) };
              },
            };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
  return { db, state };
}

test("수정 저장 — 기존 id 유지 · title/goal_event/goal_time_sec/weeks/start_date/race_date/plan_json 만 업데이트 (완료 체크·상태·공개 주차 컬럼 미포함)", async () => {
  const oldPlan = makePlan({ startDate: "2026-12-28", duration: "1m" });
  oldPlan.strengthIncluded = true;
  oldPlan.raceSetup = { event: "full", mainName: "서울 마라톤", mainDate: "2027-01-24", mainRaceId: null, subs: [] };
  oldPlan.releasedWeeks = [1];
  const existing = makeRow({
    plan: oldPlan,
    completed_dates: ["2026-12-28", "2026-12-29", "2027-01-10", "2027-05-01"],
    delivery_mode: "weekly",
    released_until_week: 1,
    status: "active",
  });
  const fake = makeFakeAssignedDb({ row: existing });

  const newInput = makeInput({
    athleteName: "테스트회원",
    goalDistance: "half",
    goalSeconds: 1 * 3600 + 40 * 60,
    startDate: "2027-01-04",
    weeksOverride: 12,
  });
  const newPlan = tp.buildTrainingPlan(newInput);

  const res = await srv.updateAssignedPlanContent(fake.db, PLAN_ID, {
    planJson: newPlan,
    title: "하프 마라톤 1:40:00 (12주)",
  });

  assert.equal(res.ok, true);
  assert.equal(res.id, PLAN_ID);
  assert.equal(res.title, "하프 마라톤 1:40:00 (12주)");
  assert.equal(res.goalEvent, "half");
  assert.equal(res.goalTimeSec, 100 * 60);
  assert.equal(res.weeks, 12);
  assert.equal(res.startDate, "2027-01-04");
  assert.equal(res.raceDate, newPlan.weeks.at(-1).days.at(-1).date);
  assert.equal(res.strengthIncluded, true, "includeStrength 미지정 → 기존 true 유지");

  // 업데이트 대상은 같은 id · 허용된 컬럼만
  assert.equal(fake.state.updatedId, PLAN_ID);
  const payload = fake.state.updatePayload;
  assert.deepEqual(
    Object.keys(payload).sort(),
    ["goal_event", "goal_time_sec", "plan_json", "race_date", "start_date", "title", "updated_at", "weeks"],
  );
  for (const forbidden of ["id", "member_id", "assigned_by", "completed_dates", "status", "delivery_mode", "released_until_week", "created_at"]) {
    assert.equal(forbidden in payload, false, `${forbidden} 컬럼은 수정 저장에서 건드리지 않는다`);
  }
  assert.equal(payload.start_date, "2027-01-04");
  assert.equal(payload.weeks, 12);

  // plan_json: 새 스케줄 + 기존 메타(strengthIncluded · raceSetup · releasedWeeks) 보존
  assert.equal(payload.plan_json.goal.distance, "half");
  assert.equal(payload.plan_json.weeksCount, 12);
  assert.equal(payload.plan_json.strengthIncluded, true);
  assert.deepEqual(payload.plan_json.raceSetup, oldPlan.raceSetup);
  assert.deepEqual(payload.plan_json.releasedWeeks, [1]);
  assert.equal(payload.plan_json.input.startDate, "2027-01-04");
  assert.equal(payload.plan_json.input.goalDistance, "half");

  // 완료 체크 — 새 기간(2027-01-04 ~)과 겹치는 날짜만 유효, 저장값 자체는 삭제되지 않는다
  assert.deepEqual(res.preservedCompletedDates, ["2027-01-10"]);
  assert.equal("completed_dates" in payload, false);
});

test("수정 저장 — 날짜가 겹치면 완료 체크 대부분 보존 · includeStrength 로 보강운동 포함 여부 토글", async () => {
  const oldPlan = makePlan({ startDate: "2026-12-28", duration: "1m" }); // 2026-12-28 ~ 2027-01-24
  oldPlan.strengthIncluded = false;
  const existing = makeRow({
    plan: oldPlan,
    completed_dates: ["2026-12-28", "2027-01-04", "2027-01-10", "2027-01-24"],
  });
  const fake = makeFakeAssignedDb({ row: existing });

  // 시작일은 같고 목표 기록만 바꿔 다시 생성 — 기간이 겹치므로 완료 체크가 그대로 유지된다
  const newPlan = makePlan({ goalDistance: "full", goalSeconds: 3 * 3600 + 10 * 60, startDate: "2026-12-28", duration: "1m" });
  const res = await srv.updateAssignedPlanContent(fake.db, PLAN_ID, {
    plan: { planJson: newPlan },
    includeStrength: true,
  });

  assert.equal(res.ok, true);
  assert.equal(res.strengthIncluded, true);
  assert.equal(fake.state.updatePayload.plan_json.strengthIncluded, true);
  assert.equal(fake.state.updatePayload.goal_time_sec, 3 * 3600 + 10 * 60);
  assert.equal(fake.state.updatePayload.title, "풀 마라톤 3:10:00 (4주)", "title 미지정 → 새 목표 기준 자동 제목");
  assert.deepEqual(res.preservedCompletedDates, ["2026-12-28", "2027-01-04", "2027-01-10", "2027-01-24"]);

  // 명시적 false → 끈다
  const fake2 = makeFakeAssignedDb({ row: makeRow({ plan: Object.assign(makePlan(), { strengthIncluded: true }) }) });
  const res2 = await srv.updateAssignedPlanContent(fake2.db, PLAN_ID, {
    planJson: makePlan(),
    includeStrength: false,
  });
  assert.equal(res2.ok, true);
  assert.equal(res2.strengthIncluded, false);
  assert.equal(fake2.state.updatePayload.plan_json.strengthIncluded, false);
});

test("수정 저장 — 없는 id(404) · 잘못된 id(404) · 깨진 스케줄(400) · DB 오류(500)", async () => {
  const fakeMissing = makeFakeAssignedDb({ row: null });
  const r1 = await srv.updateAssignedPlanContent(fakeMissing.db, PLAN_ID, { planJson: makePlan() });
  assert.equal(r1.ok, false);
  assert.equal(r1.status, 404);

  const r2 = await srv.updateAssignedPlanContent(fakeMissing.db, "not-a-uuid", { planJson: makePlan() });
  assert.equal(r2.ok, false);
  assert.equal(r2.status, 404);

  const fakeBad = makeFakeAssignedDb({ row: makeRow() });
  const r3 = await srv.updateAssignedPlanContent(fakeBad.db, PLAN_ID, { planJson: { nope: true } });
  assert.equal(r3.ok, false);
  assert.equal(r3.status, 400);

  const r4 = await srv.updateAssignedPlanContent(fakeBad.db, PLAN_ID, {});
  assert.equal(r4.ok, false);
  assert.equal(r4.status, 400);

  const fakeErr = makeFakeAssignedDb({ row: makeRow(), updateError: { message: "boom" } });
  const r5 = await srv.updateAssignedPlanContent(fakeErr.db, PLAN_ID, { planJson: makePlan() });
  assert.equal(r5.ok, false);
  assert.equal(r5.status, 500);

  const fakeTableMissing = makeFakeAssignedDb({
    row: null,
    selectError: { code: "42P01", message: 'relation "assigned_training_plans" does not exist' },
  });
  const r6 = await srv.updateAssignedPlanContent(fakeTableMissing.db, PLAN_ID, { planJson: makePlan() });
  assert.equal(r6.ok, false);
  assert.equal(r6.status, 404);
});

/* ------------------------------------------------------------------ */
/*  5) 관리자 상세 — 수정 폼 복원용 input·strengthIncluded·raceSetup·완료    */
/* ------------------------------------------------------------------ */

test("관리자 상세(loadAdminAssignedPlanDetail) — 저장 입력·보강운동 포함·대회 설정·겹치는 완료 날짜 + 회원명/소속 크루", async () => {
  const plan = makePlan({
    athleteName: "홍길동",
    goalDistance: "full",
    goalSeconds: 3 * 3600 + 30 * 60,
    weeklyKm: 60,
    daysPerWeek: 5,
    startDate: "2026-12-28",
    duration: "1m",
  });
  plan.strengthIncluded = true;
  plan.raceSetup = { event: "full", mainName: "서울 마라톤", mainDate: "2027-01-24", mainRaceId: null, subs: [] };
  const row = makeRow({ plan, completed_dates: ["2026-12-28", "2027-01-10", "2020-01-01"] });
  const fake = makeFakeAssignedDb({
    row,
    member: { id: MEMBER_ID, name: "홍길동", crew_id: "crew-1", platform_role: "member" },
    crews: [{ id: "crew-1", name: "부스터 러닝크루" }],
    memberships: [{ member_id: MEMBER_ID, crew_id: "crew-1", join_status: "approved", is_primary: true }],
  });

  const res = await srv.loadAdminAssignedPlanDetail(fake.db, PLAN_ID, "2026-12-31");
  assert.equal(res.ok, true);
  const p = res.plan;
  assert.equal(p.id, PLAN_ID);
  assert.equal(p.memberId, MEMBER_ID);
  assert.equal(p.memberName, "홍길동");
  assert.deepEqual(p.memberCrews, ["부스터 러닝크루"]);
  assert.equal(p.strengthIncluded, true);
  assert.ok(p.input);
  assert.equal(p.input.athleteName, "홍길동");
  assert.equal(p.input.goalDistance, "full");
  assert.equal(p.input.goalSeconds, 3 * 3600 + 30 * 60);
  assert.equal(p.input.weeklyKm, 60);
  assert.equal(p.input.daysPerWeek, 5);
  assert.equal(p.input.startDate, "2026-12-28");
  assert.equal(p.input.duration, "1m");
  assert.equal(p.raceSetup.event, "full");
  assert.equal(p.raceSetup.mainName, "서울 마라톤");
  assert.equal(p.raceSetup.mainDate, "2027-01-24");
  // 기간 밖(2020-01-01)은 완료 목록에서 빠지고 기간 안 날짜는 그대로
  assert.deepEqual(p.completedDates, ["2026-12-28", "2027-01-10"]);
  assert.equal(p.title, row.title);
  assert.equal(p.badge.key, "ongoing");

  const bad = await srv.loadAdminAssignedPlanDetail(fake.db, "nope", "2026-12-31");
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 404);

  const missing = await srv.loadAdminAssignedPlanDetail(makeFakeAssignedDb({ row: null }).db, PLAN_ID, "2026-12-31");
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 404);
});

test("상세 응답 빌더 — 보강운동 미포함(기본)·저장 입력 없음도 안전하게 돌려준다", () => {
  const plan = makePlan();
  delete plan.strengthIncluded;
  const row = makeRow({ plan, completed_dates: [] });
  const detail = ap.buildAdminAssignedPlanDetail(row, { memberName: "무명", memberCrews: [] }, "2026-12-31");
  assert.equal(detail.strengthIncluded, false);
  assert.ok(detail.input);
  assert.equal(detail.input.startDate, "2026-12-28");

  const noInputRow = makeRow({ plan });
  noInputRow.plan_json = { ...plan, input: undefined };
  const noInput = ap.buildAdminAssignedPlanDetail(noInputRow, { memberName: "무명", memberCrews: [] }, "2026-12-31");
  assert.ok(noInput.input, "input 이 비어도 플랜 메타(startDate)로 안전 복원");
  assert.equal(noInput.input.startDate, "2026-12-28");
});

/* ------------------------------------------------------------------ */
/*  6) UI 소스 — 카드 탭·✏️ 수정 버튼 · 편집 배너 · 저장/취소 · 토스트          */
/* ------------------------------------------------------------------ */

test("배정된 회원 관리 카드 — ✏️ 수정 버튼 + 카드 본문 탭(터치 피드백/hover)으로 같은 수정 진입 · 기존 버튼 유지", () => {
  const admin = readFileSync(path.join(root, "components/training-planner/assigned-plans-admin.tsx"), "utf8");
  // 수정 버튼 (예정 · 진행 중 · 보관됨 등 모든 상태 카드에 공통)
  assert.match(admin, /data-testid=\{`assigned-edit-\$\{plan\.id\}`\}/);
  assert.match(admin, /✏️ 수정/);
  // 카드 본문(버튼 외 영역) 탭 · 키보드(Enter/Space)로도 같은 수정 진입
  assert.match(admin, /data-testid=\{`assigned-plan-edit-body-\$\{plan\.id\}`\}/);
  assert.match(admin, /onClick: requestEdit/);
  assert.match(admin, /e\.key === "Enter" \|\| e\.key === " "/);
  assert.match(admin, /onClick=\{canEdit \? requestEdit : undefined\}/);
  // hover · active · focus 터치 피드백
  assert.match(admin, /hover:bg-sky-100\/70 active:bg-sky-100/);
  assert.match(admin, /cursor-pointer/);
  // i18n 스위프로 화면 문구는 messages.ts KO 값(원문 그대로)으로 이동 — 원문 보존 + 키 참조 확인
  const messagesSrc = readFileSync(path.join(root, "lib/i18n/messages.ts"), "utf8");
  assert.match(messagesSrc, /tapToEdit: "✏️ 탭해서 수정"/);
  assert.match(admin, /t\.tapToEdit/);
  // 버튼 영역 클릭은 수정 진입을 막는다
  assert.match(admin, /data-testid=\{`assigned-plan-actions-\$\{plan\.id\}`\}[\s\S]*?onClick=\{\(e\) => e\.stopPropagation\(\)\}/);
  // 기존 버튼 · 상태 처리 유지
  assert.match(admin, /assigned-weekly-btn-/);
  assert.match(messagesSrc, /weeklyBtn: "주간 피드백 · 다음 주 발행"/);
  assert.match(admin, /t\.weeklyBtn/);
  assert.match(admin, /assigned-pause-/);
  assert.match(admin, /assigned-resume-/);
  assert.match(admin, /assigned-delete-/);
  assert.match(admin, /plan\.status !== "archived"/);
});

test("편집 모드 UI — 편집 배너(✏️ {회원명} 배정 플랜 수정 중 · 수정 내용 저장 · 수정 취소) · 입력 복원 · 저장 토스트 · 목록 새로고침", () => {
  const app = readFileSync(path.join(root, "components/training-planner/training-planner-app.tsx"), "utf8");
  // 진입: 상세 GET → 저장 입력 복원 → 아래 폼으로 부드럽게 스크롤
  assert.match(app, /fetch\(`\/api\/admin\/training-plans\/\$\{encodeURIComponent\(planId\)\}`/);
  assert.match(app, /readPlannerInputForEdit\(\{ input: detail\.input \}, detail\.startDate\)/);
  assert.match(app, /scrollIntoView\(\{ behavior: 'smooth', block: 'start' \}\)/);
  assert.match(app, /data-testid="planner-form-card"/);
  assert.match(app, /scroll-mt-44/);
  // 편집 배너 문구 · 버튼
  assert.match(app, /✏️ \{editing\.memberName\} 배정 플랜 수정 중/);
  assert.match(app, /data-testid="plan-edit-banner"/);
  assert.match(app, /data-testid="plan-edit-save"/);
  assert.match(app, /수정 내용 저장/);
  assert.match(app, /data-testid="plan-edit-cancel"/);
  assert.match(app, /수정 취소/);
  // 보강운동 포함 여부 복원·토글
  assert.match(app, /includeStrength: detail\.strengthIncluded === true/);
  assert.match(app, /data-testid="plan-edit-strength-running"/);
  assert.match(app, /data-testid="plan-edit-strength-included"/);
  // 저장: PATCH → 토스트(수정 저장됐어요 ✓) → 목록 자동 새로고침 → 편집 모드 종료
  assert.match(app, /method: 'PATCH'/);
  // 엘리트 코칭 엔진 2단계 — eliteStrengthMode 도 같은 PATCH 로 round-trip(러닝 + 근력·보강운동일 때만)
  assert.match(
    app,
    /body: JSON\.stringify\(\{\s*title,\s*planJson: nextPlan,\s*includeStrength: editing\.includeStrength,\s*eliteStrengthMode: editing\.includeStrength && draft\.eliteStrengthMode === true,\s*\}\)/,
  );
  assert.match(app, /const message = '수정 저장됐어요 ✓'/);
  assert.match(app, /data-testid="plan-edit-toast"/);
  assert.match(app, /setAssignRefresh\(\(n\) => n \+ 1\)/);
  assert.match(app, /setEditing\(null\)/);
  assert.match(app, /onEditPlan=\{\(planId\) => void handleEditPlan\(planId\)\}/);
  assert.match(app, /editingPlanId=\{editing\?\.id \?\? null\}/);
});
