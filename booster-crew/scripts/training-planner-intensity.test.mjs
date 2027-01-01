/**
 * 4단계 훈련 강도·양(intensityMode) + 일반 회원 러닝 전용 셀프 주간 프로그램 단위 테스트
 *   실행: node --test scripts/training-planner-intensity.test.mjs   (booster-crew 폴더에서)
 *
 *  · intensityMode 계수: 보수적 0.85× / 보통 1.00× / 공격적 1.12×·1.10× / 매우 공격적 1.25×·1.20×
 *  · balanced(또는 미지정)는 기존 계산과 100% 동일(주간·일간·경고 deepEqual) · 잘못된 값은 검증 오류
 *  · conservative < balanced < aggressive < very_aggressive — 주 전체·매주 총량 단조 증가(10k·하프·풀)
 *  · very_aggressive → intensityWarning=true + warnings 에 부상 주의 문구
 *  · 셀프 생성(순수): includeStrength:true 를 보내도 서버에서 무조건 false(러닝 전용)
 *      - plan_json 루트 strengthIncluded=false · includeStrength=false · selfGenerated=true · source='self'
 *      - 모든 날 strength=null · 원칙 목록에서 웨이트 항목 제거 · 선택한 intensityMode 반영
 *      - memberId 등 타인 지정 필드는 무시, 잘못된 입력은 400 오류
 *  · POST /api/training-plans/me/self (실제 라우트 + 가짜 DB):
 *      - 비로그인 401 · 잘못된 입력 400 · 활성 플랜 있으면 409(active_plan_exists) → replace:true 로 교체
 *      - 타인(member_id) 플랜은 절대 건드리지 않는다(본인 active 만 archived)
 *      - delivery_mode='weekly' · released_until_week=1 저장 → 토요일 18:00 KST 공개 게이트 자동 적용
 *      - 회원 응답(buildMemberAssignedPlan)에서 강도 배지·공개 게이트·근력 미포함 확인
 *  · 신청서(/plan-request) 선호 강도(선택) 검증·저장·불러오기 · i18n KO/EN 구조 일치
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const MOCKS = {
  api: "mock:self-plan:api",
  i18nServer: "mock:self-plan:i18n-server",
  supabase: "mock:self-plan:supabase",
};

const MOCK_SOURCES = {
  [MOCKS.api]: `
function response(body, status) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
export function jsonOk(data = {}, status = 200) { return response({ ok: true, ...data }, status); }
export function jsonError(error, status = 400, extra = {}) { return response({ ok: false, error, ...extra }, status); }
export async function readJsonBody(request) {
  try { const b = await request.json(); return b && typeof b === "object" ? b : {}; } catch { return {}; }
}
export async function requireSession() {
  const session = globalThis.__selfPlanState?.session ?? null;
  if (!session) return { session: null, error: jsonError("로그인이 필요합니다.", 401) };
  return { session, error: null };
}
`,
  [MOCKS.i18nServer]: `
export async function getRequestLocale() { return globalThis.__selfPlanState?.locale ?? "ko"; }
export async function getRequestCountry() { return "kr"; }
`,
  [MOCKS.supabase]: `
export function getDb() { return globalThis.__selfPlanDb?.db; }
export function isDbConfigured() { return true; }
`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.values(MOCKS).includes(specifier)) return { url: specifier, shortCircuit: true };
    if (specifier === "@/lib/api") return { url: MOCKS.api, shortCircuit: true };
    if (specifier === "@/lib/i18n/server") return { url: MOCKS.i18nServer, shortCircuit: true };
    if (specifier === "@/lib/supabase") return { url: MOCKS.supabase, shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const base = path.join(root, specifier.slice(2));
      for (const ext of ["", ".ts", ".tsx", "/index.ts"]) {
        if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const base = path.resolve(parentDir, specifier);
      for (const ext of ["", ".ts", ".tsx", "/index.ts"]) {
        if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (Object.hasOwn(MOCK_SOURCES, url)) {
      return { format: "module", source: MOCK_SOURCES[url], shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "test-dummy-service-role-key";

const tp = await import("../lib/training-planner.ts");
const ap = await import("../lib/assigned-training-plans.ts");
const sp = await import("../lib/self-training-plan.ts");
const pr = await import("../lib/plan-requests.ts");
const messages = await import("../lib/i18n/messages.ts");
const route = await import("../app/api/training-plans/me/self/route.ts");

/* ------------------------------------------------------------------ */
/*  공통 입력 · 가짜 DB                                                 */
/* ------------------------------------------------------------------ */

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
    strengthLevel: 3,
    muscleCondition: "good",
    age: null,
    bodyFatPct: null,
    maxHr: null,
    duration: "4m",
    startDate: "2026-12-28",
    ...overrides,
  };
}

function createFakeDb() {
  const calls = { updates: [], inserts: [] };
  function from(table) {
    const q = { table, op: "select", payload: null, filters: [], orderBy: null, limitN: null, single: false };
    function exec() {
      const rows = (globalThis.__selfPlanDb.tables[table] ??= []);
      const match = (r) => q.filters.every((f) => r[f.col] === f.val);
      if (q.op === "select") {
        let out = rows.filter(match).map((r) => structuredClone(r));
        if (q.orderBy) {
          out.sort((a, b) => {
            const av = String(a[q.orderBy.col] ?? "");
            const bv = String(b[q.orderBy.col] ?? "");
            return q.orderBy.asc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        if (q.limitN != null) out = out.slice(0, q.limitN);
        return { data: q.single ? out[0] ?? null : out, error: null };
      }
      if (q.op === "update") {
        const matched = rows.filter(match);
        for (const r of matched) Object.assign(r, q.payload);
        calls.updates.push({ payload: q.payload, filters: q.filters, ids: matched.map((r) => r.id) });
        return { data: null, error: null };
      }
      if (q.op === "insert") {
        const list = Array.isArray(q.payload) ? q.payload : [q.payload];
        const inserted = list.map((r) => ({
          id: r.id ?? `plan-self-${++globalThis.__selfPlanDb.seq}`,
          ...structuredClone(r),
        }));
        rows.push(...inserted);
        calls.inserts.push({ rows: inserted });
        return { data: inserted.map((r) => ({ id: r.id, member_id: r.member_id })), error: null };
      }
      return { data: null, error: null };
    }
    const builder = {
      select() {
        return builder;
      },
      eq(col, val) {
        q.filters.push({ col, val });
        return builder;
      },
      order(col, opts) {
        q.orderBy = { col, asc: opts?.ascending !== false };
        return builder;
      },
      limit(n) {
        q.limitN = n;
        return builder;
      },
      maybeSingle() {
        q.single = true;
        return builder;
      },
      update(payload) {
        q.op = "update";
        q.payload = payload;
        return builder;
      },
      insert(payload) {
        q.op = "insert";
        q.payload = payload;
        return builder;
      },
      then(resolve, reject) {
        try {
          resolve(exec());
        } catch (err) {
          reject(err);
        }
      },
    };
    return builder;
  }
  return { db: { from }, calls };
}

function resetApiState({ session = null, rows = [], locale = "ko" } = {}) {
  const fake = createFakeDb();
  globalThis.__selfPlanDb = { db: fake.db, tables: { assigned_training_plans: rows }, seq: 0 };
  globalThis.__selfPlanState = { session, locale };
  return fake;
}

let ipCounter = 0;
async function postSelf(body, ip = `10.0.0.${++ipCounter}`) {
  const request = new Request("http://localhost/api/training-plans/me/self", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
  const res = await route.POST(request);
  const json = await res.json();
  return { status: res.status, json, headers: res.headers };
}

const MEMBER_A = { id: "aaaaaaaa-1111-4111-8111-111111111111", name: "김러너" };
const MEMBER_B = { id: "bbbbbbbb-2222-4222-8222-222222222222", name: "박다른" };
const VALID_SELF_BODY = {
  goalDistance: "half",
  goalSeconds: 1 * 3600 + 50 * 60,
  daysPerWeek: 4,
  pointDays: ["화", "일"],
  duration: "2m",
  intensityMode: "aggressive",
  gender: "female",
  heightCm: 165,
  weightKg: 58,
};

function sessionFor(member) {
  return { member: { id: member.id, name: member.name, platform_role: "member" }, crew: null, memberships: [] };
}

/* ------------------------------------------------------------------ */
/*  1) 4단계 강도·양 프로필 · balanced 하위호환                          */
/* ------------------------------------------------------------------ */

test("intensityMode 프로필 계수 — 보수적 0.85 / 보통 1.00 / 공격적 1.12·1.10 / 매우 공격적 1.25·1.20", () => {
  assert.deepEqual(tp.PLANNER_INTENSITY_MODES, ["conservative", "balanced", "aggressive", "very_aggressive"]);
  assert.equal(tp.PLANNER_INTENSITY_PROFILES.conservative.weeklyVolumeFactor, 0.85);
  assert.equal(tp.PLANNER_INTENSITY_PROFILES.conservative.pointSessionFactor, 0.85);
  assert.equal(tp.PLANNER_INTENSITY_PROFILES.balanced.weeklyVolumeFactor, 1);
  assert.equal(tp.PLANNER_INTENSITY_PROFILES.balanced.pointSessionFactor, 1);
  assert.equal(tp.PLANNER_INTENSITY_PROFILES.aggressive.weeklyVolumeFactor, 1.12);
  assert.equal(tp.PLANNER_INTENSITY_PROFILES.aggressive.pointSessionFactor, 1.1);
  assert.equal(tp.PLANNER_INTENSITY_PROFILES.very_aggressive.weeklyVolumeFactor, 1.25);
  assert.equal(tp.PLANNER_INTENSITY_PROFILES.very_aggressive.pointSessionFactor, 1.2);
  assert.equal(tp.PLANNER_INTENSITY_PROFILES.very_aggressive.injuryWarning, true);
  assert.equal(tp.PLANNER_INTENSITY_PROFILES.aggressive.injuryWarning, false);
  // 없음·깨진 값은 기존과 같은 balanced 로 하위호환
  assert.equal(tp.normalizePlannerIntensityMode(undefined), "balanced");
  assert.equal(tp.normalizePlannerIntensityMode(null), "balanced");
  assert.equal(tp.normalizePlannerIntensityMode("weird"), "balanced");
  assert.equal(tp.normalizePlannerIntensityMode("very_aggressive"), "very_aggressive");
  assert.equal(tp.isPlannerIntensityMode("aggressive"), true);
  assert.equal(tp.isPlannerIntensityMode("AGGRESSIVE"), false);
});

test("balanced·미지정은 기존 계산과 100% 동일 (주간·일간·경고 deepEqual)", () => {
  const base = tp.buildTrainingPlan(makeInput());
  const explicit = tp.buildTrainingPlan(makeInput({ intensityMode: "balanced" }));
  assert.deepEqual(explicit.weeks, base.weeks);
  assert.deepEqual(explicit.months, base.months);
  assert.deepEqual(explicit.phases, base.phases);
  assert.deepEqual(explicit.warnings, base.warnings);
  assert.deepEqual(explicit.weight, base.weight);
  assert.equal(base.intensityMode, "balanced");
  assert.equal(base.intensityWarning, false);
  assert.equal(explicit.intensityMode, "balanced");
  assert.equal(explicit.intensityWarning, false);
});

test("잘못된 intensityMode 는 검증 오류 · null/없음은 통과", () => {
  const bad = tp.validatePlannerInput(makeInput({ intensityMode: "turbo" }));
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.includes(messages.KO.plannerValidate.errIntensityMode));
  assert.equal(tp.validatePlannerInput(makeInput({ intensityMode: null })).ok, true);
  assert.equal(tp.validatePlannerInput(makeInput({ intensityMode: "very_aggressive" })).ok, true);
  assert.throws(() => tp.buildTrainingPlan(makeInput({ intensityMode: "turbo" })));
});

/* ------------------------------------------------------------------ */
/*  2) 4단계 단조 증가 · very_aggressive 경고                            */
/* ------------------------------------------------------------------ */

test("4단계 강도·양 — conservative < balanced < aggressive < very_aggressive (10k·하프·풀 전체·매주 총량)", () => {
  const modes = ["conservative", "balanced", "aggressive", "very_aggressive"];
  for (const [goalDistance, goalSeconds, label] of [
    ["10k", 50 * 60, "10km 50:00"],
    ["half", 1 * 3600 + 50 * 60, "하프 1:50:00"],
    ["full", 3 * 3600 + 30 * 60, "풀 3:30:00"],
  ]) {
    const plans = Object.fromEntries(
      modes.map((mode) => [mode, tp.buildTrainingPlan(makeInput({ goalDistance, goalSeconds, intensityMode: mode }))]),
    );
    const totals = modes.map((m) => plans[m].weeks.reduce((sum, w) => sum + w.totalKm, 0));
    for (let i = 0; i < modes.length - 1; i += 1) {
      assert.ok(totals[i] < totals[i + 1], `${label}: ${modes[i]}(${totals[i].toFixed(1)}) < ${modes[i + 1]}(${totals[i + 1].toFixed(1)})`);
    }
    // 매주 총량도 단조 비감소
    for (let w = 0; w < plans.balanced.weeks.length; w += 1) {
      const kms = modes.map((m) => plans[m].weeks[w].totalKm);
      for (let i = 0; i < modes.length - 1; i += 1) {
        assert.ok(
          kms[i] <= kms[i + 1],
          `${label} ${w + 1}주차: ${modes[i]}(${kms[i]}) <= ${modes[i + 1]}(${kms[i + 1]})`,
        );
      }
    }
    // conservative 는 balanced 보다 주간 피크가 확실히 낮고, very_aggressive 는 포인트 세션 거리도 커진다
    const peak = (m) => Math.max(...plans[m].weeks.map((w) => w.totalKm));
    assert.ok(peak("conservative") < peak("balanced"));
    assert.ok(peak("balanced") < peak("aggressive"));
    assert.ok(peak("aggressive") < peak("very_aggressive"));
  }
});

test("포인트(품질) 세션 거리 — 공격적·매우 공격적에서 balanced 보다 커지는 주차가 있다", () => {
  const modes = ["conservative", "balanced", "aggressive", "very_aggressive"];
  const plans = Object.fromEntries(
    modes.map((mode) => [mode, tp.buildTrainingPlan(makeInput({ intensityMode: mode }))]),
  );
  const keyDistances = (mode, weekIdx) => {
    const week = plans[mode].weeks[weekIdx];
    const day = week.days.find((d) => d.isKey && !d.isRace && d.kind !== "long");
    return day ? day.distanceKm : null;
  };
  let bigger = 0;
  let smaller = 0;
  for (let i = 0; i < plans.balanced.weeks.length; i += 1) {
    const b = keyDistances("balanced", i);
    const a = keyDistances("aggressive", i);
    const c = keyDistances("conservative", i);
    if (b == null || a == null || c == null) continue;
    if (a > b) bigger += 1;
    if (c < b) smaller += 1;
  }
  assert.ok(bigger > 0, "aggressive 포인트 세션이 balanced 보다 큰 주차가 있어야 함");
  assert.ok(smaller > 0, "conservative 포인트 세션이 balanced 보다 작은 주차가 있어야 함");
});

test("very_aggressive — intensityWarning 플래그 + warnings 부상 주의 문구, 다른 모드는 없음", () => {
  const va = tp.buildTrainingPlan(makeInput({ intensityMode: "very_aggressive" }));
  assert.equal(va.intensityMode, "very_aggressive");
  assert.equal(va.intensityWarning, true);
  assert.ok(va.warnings.some((w) => w.level === "warn" && w.text.includes("매우 공격적")));
  assert.ok(va.warnings.some((w) => w.text === messages.KO.plannerIntensity.veryAggressiveWarning));
  for (const mode of ["conservative", "balanced", "aggressive"]) {
    const p = tp.buildTrainingPlan(makeInput({ intensityMode: mode }));
    assert.equal(p.intensityWarning, false, mode);
    assert.equal(p.warnings.some((w) => w.text.includes("매우 공격적")), false, mode);
  }
});

/* ------------------------------------------------------------------ */
/*  3) 셀프 생성 순수 로직 — 러닝 전용 강제                              */
/* ------------------------------------------------------------------ */

test("셀프 생성 — includeStrength:true·strengthLevel:5·eliteStrengthMode·memberId 를 보내도 러닝 전용으로 강제", () => {
  const built = sp.buildSelfTrainingPlan(
    {
      ...VALID_SELF_BODY,
      includeStrength: true,
      strengthIncluded: true,
      strengthLevel: 5,
      eliteStrengthMode: true,
      muscleCondition: "good",
      memberId: MEMBER_B.id,
      assignedBy: MEMBER_B.id,
    },
    { memberName: MEMBER_A.name, todayKey: "2027-01-01", locale: "ko" },
  );
  assert.equal(built.ok, true);
  assert.equal(built.includeStrength, false);
  assert.equal(built.selfGenerated, true);
  const plan = built.plan;
  assert.equal(plan.strengthIncluded, false);
  assert.equal(plan.includeStrength, false);
  assert.equal(plan.selfGenerated, true);
  assert.equal(plan.source, "self");
  assert.equal(plan.eliteStrengthMode, false);
  assert.equal(plan.intensityMode, "aggressive");
  assert.equal(plan.input.athleteName, MEMBER_A.name);
  assert.equal(plan.input.strengthLevel, sp.SELF_PLAN_FIXED_STRENGTH_LEVEL);
  assert.equal(plan.input.muscleCondition, "good");
  // 모든 날의 strength 텍스트 제거 · 원칙 목록에서 웨이트 항목 제거
  for (const week of plan.weeks) {
    for (const day of week.days) {
      assert.equal(day.strength, null, `${day.date} strength 는 null 이어야 함`);
    }
  }
  assert.equal(plan.principles.some((p) => p.id === "strength"), false);
  assert.ok(plan.principles.length > 0);
  // JSON 직렬화 어디에도 근력·보강 루틴 문자열이 남지 않는다(일간 strength 값 전부 null · 원칙에서 웨이트 항목 제거)
  const json = JSON.stringify(plan);
  assert.equal(/근력:/.test(json), false);
  assert.equal(/"strength":"[^"]+"/.test(json), false);
  assert.equal(plan.principles.some((p) => p.title.includes("웨이트")), false);
});

test("셀프 생성 — 선택한 강도가 그대로 반영되고, 없으면 balanced · 잘못된 값은 오류", () => {
  const opts = { memberName: "김러너", todayKey: "2027-01-01", locale: "ko" };
  const agg = sp.buildSelfTrainingPlan({ ...VALID_SELF_BODY, intensityMode: "very_aggressive" }, opts);
  assert.equal(agg.ok, true);
  assert.equal(agg.intensityMode, "very_aggressive");
  assert.equal(agg.plan.intensityWarning, true);
  // 같은 입력의 일반 플래너 계산과 주간 거리 동일(강도 계수만 반영, 강제로 바꾼 값 없음)
  const reference = tp.buildTrainingPlan({ ...agg.plan.input, intensityMode: "very_aggressive" });
  assert.deepEqual(
    agg.plan.weeks.map((w) => w.totalKm),
    reference.weeks.map((w) => w.totalKm),
  );
  const def = sp.buildSelfTrainingPlan({ ...VALID_SELF_BODY, intensityMode: undefined }, opts);
  assert.equal(def.ok, true);
  assert.equal(def.intensityMode, "balanced");
  assert.equal(def.plan.intensityWarning, false);
  const bad = sp.buildSelfTrainingPlan({ ...VALID_SELF_BODY, intensityMode: "turbo" }, opts);
  assert.equal(bad.ok, false);
  assert.equal(bad.error, messages.KO.selfPlan.errorIntensity);
});

test("셀프 생성 — 목표 거리(10k/half/full) 외에는 오류 · 대회 날짜로 주수·마지막 날 자동 계산", () => {
  const opts = { memberName: "김러너", todayKey: "2027-01-01", locale: "ko" };
  const notAllowed = sp.buildSelfTrainingPlan({ ...VALID_SELF_BODY, goalDistance: "5k" }, opts);
  assert.equal(notAllowed.ok, false);
  assert.equal(notAllowed.error, messages.KO.selfPlan.errorGoalDistance);

  const raceDate = "2027-04-18";
  const weeks = sp.selfPlanWeeksForRaceDate(raceDate, "2027-01-01");
  assert.ok(weeks >= 4 && weeks <= 26);
  const built = sp.buildSelfTrainingPlan({ ...VALID_SELF_BODY, raceDate, duration: undefined }, opts);
  assert.equal(built.ok, true);
  assert.equal(built.weeks, weeks);
  assert.equal(built.raceDate, raceDate);
  const lastWeek = built.plan.weeks[built.plan.weeks.length - 1];
  assert.equal(lastWeek.days[lastWeek.days.length - 1].date, raceDate);
  assert.equal(built.startDate, sp.buildSelfPlanInsertRow(built.plan, MEMBER_A.id).start_date);
  // 시작일 + (주수×7 - 1) = 대회일
  const startDate = built.startDate;
  const check = new Date(`${startDate}T00:00:00Z`);
  check.setUTCDate(check.getUTCDate() + weeks * 7 - 1);
  assert.equal(check.toISOString().slice(0, 10), raceDate);

  // 너무 가까운 대회 날짜 · 과거 날짜 · 잘못된 날짜
  for (const [date, key] of [
    ["2027-01-10", "errorRaceTooSoon"],
    ["2026-12-31", "errorRacePast"],
    ["2027-02-30", "errorRaceDate"],
  ]) {
    const res = sp.buildSelfTrainingPlan({ ...VALID_SELF_BODY, raceDate: date }, opts);
    assert.equal(res.ok, false, date);
    assert.equal(res.error, messages.KO.selfPlan[key], date);
  }
});

test("셀프 생성 — 포인트 요일은 2~3개 · 주당 일수 3~6 · 잘못된 값 오류 (없으면 기본값)", () => {
  const opts = { memberName: "김러너", todayKey: "2027-01-01", locale: "ko" };
  assert.equal(sp.buildSelfTrainingPlan({ ...VALID_SELF_BODY, pointDays: ["월"] }, opts).error, messages.KO.selfPlan.errorPointDays);
  assert.equal(sp.buildSelfTrainingPlan({ ...VALID_SELF_BODY, pointDays: ["월", "화", "목", "일"] }, opts).error, messages.KO.selfPlan.errorPointDays);
  assert.equal(sp.buildSelfTrainingPlan({ ...VALID_SELF_BODY, daysPerWeek: 7 }, opts).error, messages.KO.selfPlan.errorDays);
  assert.equal(sp.buildSelfTrainingPlan({ ...VALID_SELF_BODY, daysPerWeek: 2 }, opts).error, messages.KO.selfPlan.errorDays);
  const defaults = sp.buildSelfTrainingPlan({ goalDistance: "10k", goalSeconds: 50 * 60, duration: "1m" }, opts);
  assert.equal(defaults.ok, true);
  assert.equal(defaults.plan.input.daysPerWeek, sp.SELF_PLAN_DEFAULT_DAYS);
  assert.deepEqual(defaults.plan.input.pointDays, ["목", "일"]);
  assert.equal(defaults.plan.input.gender, "male");
  assert.equal(defaults.plan.input.heightCm, 175);
  assert.equal(defaults.plan.input.weightKg, 70);
});

/* ------------------------------------------------------------------ */
/*  4) POST /api/training-plans/me/self — 실제 라우트 + 가짜 DB          */
/* ------------------------------------------------------------------ */

test("셀프 API — 비로그인 401 (데이터 변경 0)", async () => {
  const fake = resetApiState({ session: null });
  const res = await postSelf(VALID_SELF_BODY);
  assert.equal(res.status, 401);
  assert.equal(res.json.ok, false);
  assert.equal(globalThis.__selfPlanDb.tables.assigned_training_plans.length, 0);
  assert.equal(fake.calls.inserts.length, 0);
  assert.equal(fake.calls.updates.length, 0);
});

test("셀프 API — includeStrength:true 요청에도 서버가 false(러닝 전용) 강제 · delivery_mode='weekly' 저장", async () => {
  const fake = resetApiState({ session: sessionFor(MEMBER_A) });
  const res = await postSelf({
    ...VALID_SELF_BODY,
    includeStrength: true,
    strengthIncluded: true,
    strengthLevel: 5,
    eliteStrengthMode: true,
    memberId: MEMBER_B.id,
  });
  assert.equal(res.status, 201);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.includeStrength, false);
  assert.equal(res.json.selfGenerated, true);
  assert.equal(res.json.intensityMode, "aggressive");
  assert.equal(res.json.deliveryMode, "weekly");
  assert.equal(res.json.releasedUntilWeek, 1);
  assert.equal(res.json.weeks, 9); // duration '2m' → 9주

  const rows = globalThis.__selfPlanDb.tables.assigned_training_plans;
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.equal(row.member_id, MEMBER_A.id, "대상 회원은 항상 세션 회원 본인");
  assert.equal(row.assigned_by, null);
  assert.equal(row.status, "active");
  assert.equal(row.delivery_mode, "weekly");
  assert.equal(row.released_until_week, 1);
  assert.equal(row.plan_json.selfGenerated, true);
  assert.equal(row.plan_json.strengthIncluded, false);
  assert.equal(row.plan_json.includeStrength, false);
  assert.equal(row.plan_json.source, "self");
  assert.equal(row.plan_json.intensityMode, "aggressive");
  assert.equal(row.plan_json.eliteStrengthMode, false);
  for (const week of row.plan_json.weeks) {
    for (const day of week.days) assert.equal(day.strength, null);
  }
  assert.equal(row.plan_json.principles.some((p) => p.id === "strength"), false);
  // 타인 id 로는 어떤 행도 만들어지지 않는다
  assert.equal(rows.some((r) => r.member_id === MEMBER_B.id), false);
  assert.equal(fake.calls.inserts.length, 1);
});

test("셀프 API — 잘못된 입력 400 · DB 변경 0", async () => {
  const fake = resetApiState({ session: sessionFor(MEMBER_A) });
  for (const body of [
    { ...VALID_SELF_BODY, goalDistance: "marathon" },
    { ...VALID_SELF_BODY, goalSeconds: 0 },
    { ...VALID_SELF_BODY, intensityMode: "turbo" },
    { ...VALID_SELF_BODY, daysPerWeek: 9 },
    { ...VALID_SELF_BODY, pointDays: ["월"] },
  ]) {
    const res = await postSelf(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.json.ok, false);
  }
  assert.equal(globalThis.__selfPlanDb.tables.assigned_training_plans.length, 0);
  assert.equal(fake.calls.inserts.length, 0);
});

test("셀프 API — 활성 플랜 있으면 409(active_plan_exists) · replace:true 는 본인 active 만 보관 후 교체(타인 불변)", async () => {
  const fake = resetApiState({
    session: sessionFor(MEMBER_A),
    rows: [
      {
        id: "plan-b-active",
        member_id: MEMBER_B.id,
        assigned_by: null,
        title: "박다른 풀 4:00:00 (13주)",
        plan_json: { selfGenerated: false, marker: "B" },
        status: "active",
        created_at: "2026-12-20T00:00:00.000Z",
      },
      {
        id: "plan-a-active",
        member_id: MEMBER_A.id,
        assigned_by: null,
        title: "김러너 풀 3:30:00 (17주)",
        plan_json: { selfGenerated: false, marker: "A-old" },
        status: "active",
        created_at: "2026-12-21T00:00:00.000Z",
      },
      {
        id: "plan-a-archived",
        member_id: MEMBER_A.id,
        assigned_by: null,
        title: "옛 플랜",
        plan_json: {},
        status: "archived",
        created_at: "2026-11-01T00:00:00.000Z",
      },
    ],
  });

  // replace 없이 → 409 + activePlan 요약(본인 것만)
  const conflict = await postSelf(VALID_SELF_BODY);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.json.ok, false);
  assert.equal(conflict.json.code, "active_plan_exists");
  assert.equal(conflict.json.activePlan.id, "plan-a-active");
  assert.equal(conflict.json.activePlan.title, "김러너 풀 3:30:00 (17주)");
  assert.equal(conflict.json.activePlan.selfGenerated, false);
  assert.equal(fake.calls.updates.length, 0);
  assert.equal(fake.calls.inserts.length, 0);

  // replace:true → 본인 active 만 archived · 타인(B)은 그대로 active
  const replaced = await postSelf({ ...VALID_SELF_BODY, replace: true });
  assert.equal(replaced.status, 201);
  assert.equal(replaced.json.ok, true);
  assert.deepEqual(replaced.json.replaced, { id: "plan-a-active", title: "김러너 풀 3:30:00 (17주)" });

  const rows = globalThis.__selfPlanDb.tables.assigned_training_plans;
  const byId = (id) => rows.find((r) => r.id === id);
  assert.equal(byId("plan-a-active").status, "archived");
  assert.equal(byId("plan-b-active").status, "active", "타인 플랜은 절대 건드리지 않는다");
  assert.deepEqual(byId("plan-b-active").plan_json, { selfGenerated: false, marker: "B" });
  assert.equal(byId("plan-a-archived").status, "archived");
  // archive 업데이트는 member_id=A · status=active 조건으로만 실행됐다
  assert.equal(fake.calls.updates.length, 1);
  assert.deepEqual(fake.calls.updates[0].filters, [
    { col: "member_id", val: MEMBER_A.id },
    { col: "status", val: "active" },
  ]);
  assert.deepEqual(fake.calls.updates[0].ids, ["plan-a-active"]);
  // 새 active 행은 A 소유 1건 → A active 총 1건
  const activeA = rows.filter((r) => r.member_id === MEMBER_A.id && r.status === "active");
  assert.equal(activeA.length, 1);
  assert.equal(activeA[0].plan_json.selfGenerated, true);
  assert.equal(activeA[0].delivery_mode, "weekly");
  assert.equal(activeA[0].released_until_week, 1);
  // B 는 여전히 active 1건
  assert.equal(rows.filter((r) => r.member_id === MEMBER_B.id && r.status === "active").length, 1);
});

/* ------------------------------------------------------------------ */
/*  5) 토요일 18:00 KST 주차별 공개 게이트 — 셀프 플랜에도 그대로 적용    */
/* ------------------------------------------------------------------ */

const SAT_1759 = Date.parse("2027-01-02T08:59:59Z"); // 2027-01-02(토) 17:59:59 KST
const SAT_1800 = Date.parse("2027-01-02T09:00:00Z"); // 2027-01-02(토) 18:00:00 KST

test("셀프 플랜 — 토요일 18:00 KST 전에는 1주차만 · 18:00 에 2주차가 열리고 미공개 주차는 응답에 없다", () => {
  // 2026-12-24(목) 기준 셀프 생성 → 기본 시작일 다음 월요일 2026-12-28 · 1개월(4주)
  const built = sp.buildSelfTrainingPlan(
    { ...VALID_SELF_BODY, goalDistance: "full", goalSeconds: 3 * 3600 + 30 * 60, duration: "1m", intensityMode: "aggressive" },
    { memberName: MEMBER_A.name, todayKey: "2026-12-24", locale: "ko" },
  );
  assert.equal(built.ok, true);
  const row = sp.buildSelfPlanInsertRow(built.plan, MEMBER_A.id, "2026-12-24T00:00:00.000Z");
  assert.equal(row.member_id, MEMBER_A.id);
  assert.equal(row.delivery_mode, "weekly");
  assert.equal(row.released_until_week, 1);
  assert.equal(row.start_date, "2026-12-28");
  assert.equal(row.weeks, 4);
  assert.equal(row.created_at, "2026-12-24T00:00:00.000Z");
  // DB 행 형식 그대로 회원 모델 생성
  const dbRow = {
    ...row,
    id: "plan-self-gate",
    assigned_by: null,
    completed_dates: [],
  };
  const locked = ap.buildMemberAssignedPlan(dbRow, "2027-01-02", { nowMs: SAT_1759 });
  assert.ok(locked);
  assert.equal(locked.releasedUntilWeek, 1);
  assert.equal(locked.nextLockedWeek, 2);
  assert.equal(locked.lockedWeeksCount, 3);
  assert.equal(locked.nextReleaseAtMs, SAT_1800);
  assert.equal(locked.plan.weeks.length, 1);
  assert.equal(locked.deliveryMode, "weekly");
  assert.equal(locked.strengthIncluded, false);
  // 회원 응답 어디에도 2주차 이후 날짜·테마는 없다
  const lockedJson = JSON.stringify(locked);
  for (const w of built.plan.weeks.slice(1)) {
    assert.equal(lockedJson.includes(`"date":"${w.days[0].date}"`), false, `${w.index}주차 날짜 노출 금지`);
    assert.equal(lockedJson.includes(w.theme), false, `${w.index}주차 테마 노출 금지`);
  }
  // 근력 데이터 미포함 (셀프 플랜)
  for (const w of locked.plan.weeks) {
    for (const d of w.days) assert.equal(d.strength, null);
  }
  assert.equal(locked.plan.intensityMode, "aggressive");

  // 토요일 18:00 KST → 2주차 공개, 3주차는 잠김
  const opened = ap.buildMemberAssignedPlan(dbRow, "2027-01-02", { nowMs: SAT_1800 });
  assert.ok(opened);
  assert.equal(opened.releasedUntilWeek, 2);
  assert.equal(opened.nextLockedWeek, 3);
  assert.equal(opened.plan.weeks.length, 2);
  assert.equal(opened.nextReleaseAtMs, Date.parse("2027-01-09T09:00:00Z"));
  const openedJson = JSON.stringify(opened);
  assert.equal(openedJson.includes(`"date":"${built.plan.weeks[1].days[0].date}"`), true);
  assert.equal(openedJson.includes(`"date":"${built.plan.weeks[2].days[0].date}"`), false);

  // 관리자(isAdmin)는 저장된 공개 범위 그대로 — 그래도 근력은 없음(셀프 플랜 자체에 strength 없음)
  const adminView = ap.buildMemberAssignedPlan(dbRow, "2027-01-02", { isAdmin: true, nowMs: SAT_1759 });
  assert.ok(adminView);
  assert.equal(adminView.plan.weeks.length, 1, "released_until_week=1 저장이므로 관리자도 저장 공개 범위 기준");
  for (const w of adminView.plan.weeks) for (const d of w.days) assert.equal(d.strength, null);
});

test("셀프 API 로 만든 행도 같은 공개 게이트를 탄다 (라우트 → DB 행 → 회원 모델)", async () => {
  resetApiState({ session: sessionFor(MEMBER_A) });
  const res = await postSelf({ ...VALID_SELF_BODY, duration: "1m", raceDate: undefined });
  assert.equal(res.status, 201);
  const row = globalThis.__selfPlanDb.tables.assigned_training_plans[0];
  assert.equal(row.delivery_mode, "weekly");
  assert.equal(row.released_until_week, 1);
  // 저장된 시작일 기준으로 다음 주 공개 시각이 계산된다(항상 토요일 18:00 KST)
  const plan = row.plan_json;
  const nextWeekStart = plan.weeks[1].startDate;
  const releaseAt = ap.weeklyReleaseTimeMs(nextWeekStart);
  assert.ok(releaseAt != null);
  const kst = new Date(releaseAt + 9 * 3600 * 1000);
  assert.equal(kst.getUTCDay(), 6, "토요일");
  assert.equal(kst.getUTCHours(), 18, "18:00 KST");
  assert.equal(kst.getUTCMinutes(), 0);
  // 공개 시각 1초 전 → 1주차만, 정각 → 2주차까지
  const todayKey = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const before = ap.buildMemberAssignedPlan({ ...row, id: "x", assigned_by: null, completed_dates: [] }, row.start_date, {
    nowMs: releaseAt - 1000,
  });
  if (before && row.race_date >= row.start_date) {
    assert.equal(before.releasedUntilWeek, 1);
  }
  const at = ap.buildMemberAssignedPlan({ ...row, id: "x", assigned_by: null, completed_dates: [] }, todayKey, {
    nowMs: releaseAt,
  });
  assert.ok(at);
  assert.ok(at.releasedUntilWeek >= 2);
  assert.equal(at.plan.weeks.length, at.releasedUntilWeek);
});

/* ------------------------------------------------------------------ */
/*  6) 신청서(/plan-request) 선호 강도 — 선택 · 저장 · 불러오기           */
/* ------------------------------------------------------------------ */

const PLAN_REQUEST_BODY = {
  name: "김유나",
  heightCm: 168,
  weightKg: 55.4,
  goalEvent: "full",
  goalSeconds: 3 * 3600 + 30 * 60,
  pointDays: ["화", "목"],
};

test("신청서 선호 강도 — 선택 값 검증 · 없으면 기존 레코드 형식 그대로 · 불러오기 patch/intensity 반영", () => {
  // 없으면 필드 자체가 생기지 않는다(기존 레코드 호환)
  const none = pr.validatePlanRequestInput(PLAN_REQUEST_BODY, { todayKey: "2026-12-31" });
  assert.equal(none.ok, true);
  assert.equal(Object.hasOwn(none.value, "intensityMode"), false);

  for (const mode of ["conservative", "balanced", "aggressive", "very_aggressive"]) {
    const res = pr.validatePlanRequestInput({ ...PLAN_REQUEST_BODY, intensityMode: mode }, { todayKey: "2026-12-31" });
    assert.equal(res.ok, true);
    assert.equal(res.value.intensityMode, mode);
  }
  const bad = pr.validatePlanRequestInput({ ...PLAN_REQUEST_BODY, intensityMode: "turbo" }, { todayKey: "2026-12-31" });
  assert.equal(bad.ok, false);
  assert.equal(bad.error, pr.PLAN_REQUEST_INTENSITY_ERROR);

  const rec = pr.buildPlanRequestRecord(
    pr.validatePlanRequestInput({ ...PLAN_REQUEST_BODY, intensityMode: "very_aggressive" }, { todayKey: "2026-12-31" }).value,
    { id: "pr_int_1", createdAt: "2026-12-31T00:00:00.000Z", memberId: "m1" },
  );
  assert.equal(rec.intensityMode, "very_aggressive");
  // 저장 JSONB 정리 round-trip — 값 유지 · 없던 예전 레코드는 필드 없음 유지
  const normalized = pr.normalizeStoredPlanRequests({ version: 1, requests: [rec, { ...rec, id: "pr_old", intensityMode: undefined }] });
  assert.equal(normalized[0].intensityMode, "very_aggressive");
  assert.equal(Object.hasOwn(normalized[1], "intensityMode"), false);
  // 불러오기 → 플래너 패치에 강도 반영 + 안내 한 줄
  const patch = pr.buildPlannerPatchFromPlanRequest(rec, { todayKey: "2026-12-31" });
  assert.equal(patch.patch.intensityMode, "very_aggressive");
  assert.match(patch.note, /강도 매우 공격적/);
  const legacyPatch = pr.buildPlannerPatchFromPlanRequest(
    pr.buildPlanRequestRecord(none.value, { id: "pr_old", createdAt: "", memberId: null }),
    { todayKey: "2026-12-31" },
  );
  assert.equal(legacyPatch.patch.intensityMode, undefined);
});

/* ------------------------------------------------------------------ */
/*  7) i18n KO/EN 구조 · UI 소스 점검                                   */
/* ------------------------------------------------------------------ */

function compareShape(ko, en, pathStr, errors) {
  if (typeof ko !== typeof en) {
    errors.push(`${pathStr}: type ${typeof ko} vs ${typeof en}`);
    return;
  }
  if (typeof ko === "string") {
    if (!ko.trim()) errors.push(`${pathStr}: empty KO`);
    if (!en.trim()) errors.push(`${pathStr}: empty EN`);
    if (/[\uAC00-\uD7A3]/.test(en)) errors.push(`${pathStr}: EN contains Hangul`);
    const pk = Array.from(ko.matchAll(/\{(\w+)\}/g)).map((m) => m[1]).sort().join(",");
    const pe = Array.from(en.matchAll(/\{(\w+)\}/g)).map((m) => m[1]).sort().join(",");
    if (pk !== pe) errors.push(`${pathStr}: placeholders [${pk}] vs [${pe}]`);
    return;
  }
  for (const key of new Set([...Object.keys(ko), ...Object.keys(en)])) {
    if (!(key in ko)) errors.push(`${pathStr}.${key}: missing in KO`);
    if (!(key in en)) errors.push(`${pathStr}.${key}: missing in EN`);
    if (key in ko && key in en) compareShape(ko[key], en[key], `${pathStr}.${key}`, errors);
  }
}

test("i18n — plannerIntensity · selfPlan · myPlan.weeklyReleaseNote · plannerValidate.errIntensityMode KO/EN 일치", () => {
  const errors = [];
  compareShape(messages.KO.plannerIntensity, messages.EN.plannerIntensity, "plannerIntensity", errors);
  compareShape(messages.KO.selfPlan, messages.EN.selfPlan, "selfPlan", errors);
  compareShape(messages.KO.myPlan.weeklyReleaseNote, messages.EN.myPlan.weeklyReleaseNote, "myPlan.weeklyReleaseNote", errors);
  assert.deepEqual(errors, []);
  assert.equal(messages.KO.plannerIntensity.conservative, "보수적");
  assert.equal(messages.KO.plannerIntensity.balanced, "보통");
  assert.equal(messages.KO.plannerIntensity.aggressive, "공격적");
  assert.equal(messages.KO.plannerIntensity.veryAggressive, "매우 공격적");
  assert.equal(messages.EN.plannerIntensity.balanced, "Balanced");
  assert.equal(messages.KO.myPlan.weeklyReleaseNote, "매주 토요일 18:00 다음 주차 공개");
  assert.ok(messages.KO.plannerValidate.errIntensityMode.length > 0);
});

test("UI 소스 — 강도 4버튼(관리자 폼·신청서·셀프 폼) · very_aggressive 경고 · /my-plan 진입 동선", () => {
  const read = (rel) => readFileSync(path.join(root, rel), "utf8");
  const plannerForm = read("components/training-planner/planner-form.tsx");
  assert.match(plannerForm, /planner-intensity-\$\{mode\}/);
  assert.match(plannerForm, /PLANNER_INTENSITY_MODES\.map/);
  assert.match(plannerForm, /planner-intensity-warning/);
  assert.match(plannerForm, /planner-intensity-hint/);

  const requestForm = read("components/plan-request/plan-request-form.tsx");
  assert.match(requestForm, /plan-request-intensity-\$\{mode\}/);
  assert.match(requestForm, /intensityMode/);
  assert.match(requestForm, /plan-request-intensity-warning/);

  const selfForm = read("components/self-plan/self-plan-form.tsx");
  assert.match(selfForm, /self-intensity-\$\{mode\}/);
  assert.match(selfForm, /self-intensity-warning/);
  assert.match(selfForm, /\/api\/training-plans\/me\/self/);
  assert.match(selfForm, /active_plan_exists/);
  assert.match(selfForm, /self-plan-conflict-replace/);

  const myPlanPage = read("app/(vdot)/my-plan/page.tsx");
  assert.match(myPlanPage, /my-plan-self-create-link/);
  assert.match(myPlanPage, /href="\/my-plan\/create"/);
  const createPage = read("app/(vdot)/my-plan/create/page.tsx");
  assert.match(createPage, /redirect\("\/login\?next=\/my-plan\/create"\)/);
  assert.match(createPage, /SelfPlanForm/);

  const view = read("components/my-plan-view.tsx");
  assert.match(view, /my-plan-intensity-badge/);
  assert.match(view, /my-plan-weekly-note/);
  assert.match(view, /my-plan-intensity-warning/);

  const routeSource = read("app/api/training-plans/me/self/route.ts");
  assert.match(routeSource, /requireSession\(\)/);
  assert.match(routeSource, /training-plan:self-create/);
  assert.match(routeSource, /createSelfAssignedPlan/);
  const server = read("lib/self-training-plan-server.ts");
  assert.match(server, /delivery_mode/);
  assert.match(server, /eq\("member_id", member\.id\)/);
});
