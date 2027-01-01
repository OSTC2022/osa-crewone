/**
 * 러닝 경력 · 부상 이력 · 단기 플랜 안전 가드 단위 테스트
 *   실행: node --test scripts/training-planner-safety.test.mjs   (booster-crew 폴더에서)
 *
 *  · 러닝 경력(beginner/intermediate/experienced) · 부상 상태(none/minor/recovering) 라벨·정규화
 *  · 미지정·none 은 기존 계산과 100% 동일(주간·일간·월간·단계·경고 deepEqual) — 하위호환
 *  · recovering: 주간 볼륨·포인트 훈련을 보수적 상한(0.85×)으로 강제 + aggressive/very_aggressive 는 고위험 경고(danger)
 *  · minor + aggressive/very_aggressive → 부상 주의 경고(계산 불변)
 *  · beginner + very_aggressive → 입문자 과부하 주의 경고(계산 불변)
 *  · 4~9주 단기 플랜 안내 조건(isShortPlanWeeks · shortPlanNoticeTone · 문구 정확 일치)
 *  · 셀프 생성·POST /api/training-plans/me/self: 러닝 경력·부상 저장 + recovering 보정 + 러닝 전용(includeStrength:false) 회귀
 *  · 신청서(/plan-request): 러닝 경력·부상 상태 선택 저장 · 정규화 · 불러오기 · 인박스 배지
 *  · 근거 한 줄(planBasis) · plannerSafety KO/EN 구조 일치 · EN 한글 0자 · 4개 화면 UI 소스 점검
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const MOCKS = {
  api: "mock:safety:api",
  i18nServer: "mock:safety:i18n-server",
  supabase: "mock:safety:supabase",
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
  const session = globalThis.__safetyState?.session ?? null;
  if (!session) return { session: null, error: jsonError("로그인이 필요합니다.", 401) };
  return { session, error: null };
}
`,
  [MOCKS.i18nServer]: `
export async function getRequestLocale() { return globalThis.__safetyState?.locale ?? "ko"; }
export async function getRequestCountry() { return "kr"; }
`,
  [MOCKS.supabase]: `
export function getDb() { return globalThis.__safetyDb?.db; }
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
const sp = await import("../lib/self-training-plan.ts");
const pr = await import("../lib/plan-requests.ts");
const si = await import("../lib/planner-safety-i18n.ts");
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
      const rows = (globalThis.__safetyDb.tables[table] ??= []);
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
          id: r.id ?? `plan-self-${++globalThis.__safetyDb.seq}`,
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
  globalThis.__safetyDb = { db: fake.db, tables: { assigned_training_plans: rows }, seq: 0 };
  globalThis.__safetyState = { session, locale };
  return fake;
}

let ipCounter = 0;
async function postSelf(body, ip = `10.1.0.${++ipCounter}`) {
  const request = new Request("http://localhost/api/training-plans/me/self", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
  const res = await route.POST(request);
  const json = await res.json();
  return { status: res.status, json };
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
/*  1) 라벨 · 정규화                                                    */
/* ------------------------------------------------------------------ */

test("러닝 경력 · 부상 상태 라벨과 정규화 — 미지정·깨진 값은 null(하위호환)", () => {
  assert.deepEqual(tp.PLANNER_RUNNING_EXPERIENCES, ["beginner", "intermediate", "experienced"]);
  assert.deepEqual(tp.PLANNER_INJURY_STATUSES, ["none", "minor", "recovering"]);
  assert.equal(tp.PLANNER_RUNNING_EXPERIENCE_LABELS.beginner, "입문 · 6개월 미만");
  assert.equal(tp.PLANNER_RUNNING_EXPERIENCE_LABELS.intermediate, "중급 · 6개월~2년");
  assert.equal(tp.PLANNER_RUNNING_EXPERIENCE_LABELS.experienced, "경험자 · 2년 이상");
  assert.equal(tp.PLANNER_INJURY_STATUS_LABELS.none, "없음");
  assert.equal(tp.PLANNER_INJURY_STATUS_LABELS.minor, "가벼운 통증 · 주의");
  assert.equal(tp.PLANNER_INJURY_STATUS_LABELS.recovering, "부상 회복 중");

  assert.equal(tp.normalizePlannerRunningExperience(undefined), null);
  assert.equal(tp.normalizePlannerRunningExperience(null), null);
  assert.equal(tp.normalizePlannerRunningExperience("pro"), null);
  assert.equal(tp.normalizePlannerRunningExperience("beginner"), "beginner");
  assert.equal(tp.normalizePlannerInjuryStatus(undefined), null);
  assert.equal(tp.normalizePlannerInjuryStatus(null), null);
  assert.equal(tp.normalizePlannerInjuryStatus("broken"), null);
  assert.equal(tp.normalizePlannerInjuryStatus("recovering"), "recovering");
  assert.equal(tp.isPlannerRunningExperience("experienced"), true);
  assert.equal(tp.isPlannerRunningExperience("EXPERIENCED"), false);
  assert.equal(tp.isPlannerInjuryStatus("minor"), true);
  assert.equal(tp.isPlannerInjuryStatus("none"), true);
  assert.equal(tp.isPlannerInjuryStatus(""), false);
  // 부상 상태가 없거나 none 이면 강도 계수는 기존 프로필과 100% 동일
  for (const mode of ["conservative", "balanced", "aggressive", "very_aggressive"]) {
    const base = tp.resolvePlannerIntensityFactors({ intensityMode: mode });
    const none = tp.resolvePlannerIntensityFactors({ intensityMode: mode, injuryStatus: "none" });
    assert.deepEqual(none, base, mode);
    assert.equal(none.weeklyVolumeFactor, tp.PLANNER_INTENSITY_PROFILES[mode].weeklyVolumeFactor);
    assert.equal(none.pointSessionFactor, tp.PLANNER_INTENSITY_PROFILES[mode].pointSessionFactor);
    assert.equal(none.recoveringCapped, false);
  }
});

/* ------------------------------------------------------------------ */
/*  2) 하위호환 — 미지정·none 은 기존 계산과 100% 동일                  */
/* ------------------------------------------------------------------ */

test("미지정·none 은 기존 계산과 100% 동일 (주간·일간·월간·단계·경고 deepEqual)", () => {
  const base = tp.buildTrainingPlan(makeInput());
  const explicitNull = tp.buildTrainingPlan(makeInput({ runningExperience: null, injuryStatus: null }));
  const none = tp.buildTrainingPlan(makeInput({ runningExperience: "experienced", injuryStatus: "none" }));

  for (const [label, plan] of [
    ["명시적 null", explicitNull],
    ["경험자 + 부상 없음", none],
  ]) {
    assert.deepEqual(plan.weeks, base.weeks, `${label}: weeks`);
    assert.deepEqual(plan.months, base.months, `${label}: months`);
    assert.deepEqual(plan.phases, base.phases, `${label}: phases`);
    assert.deepEqual(plan.warnings, base.warnings, `${label}: warnings`);
    assert.deepEqual(plan.weight, base.weight, `${label}: weight`);
    assert.deepEqual(plan.safetyWarnings, [], `${label}: safetyWarnings`);
  }
  assert.equal(base.runningExperience, null);
  assert.equal(base.injuryStatus, null);
  assert.equal(none.runningExperience, "experienced");
  assert.equal(none.injuryStatus, "none");
  // 모든 강도에서 부상 상태 없음은 기존 강도 프로필과 같은 주간 볼륨
  for (const mode of ["conservative", "aggresive", "balanced", "aggressive", "very_aggressive"]) {
    if (mode === "aggresive") continue;
    const plain = tp.buildTrainingPlan(makeInput({ intensityMode: mode }));
    const withNone = tp.buildTrainingPlan(makeInput({ intensityMode: mode, injuryStatus: "none", runningExperience: "intermediate" }));
    assert.deepEqual(withNone.weeks, plain.weeks, mode);
  }
});

/* ------------------------------------------------------------------ */
/*  3) 부상 회복 중(recovering) — 보수적 상한 + 고위험 경고             */
/* ------------------------------------------------------------------ */

test("recovering — 공격적·매우 공격적도 보수적 상한(0.85×)으로 보정 + 고위험 경고", () => {
  const conservativeRef = tp.buildTrainingPlan(makeInput({ intensityMode: "conservative" }));

  for (const mode of ["aggressive", "very_aggressive"]) {
    const plan = tp.buildTrainingPlan(makeInput({ intensityMode: mode, injuryStatus: "recovering" }));
    const factors = tp.resolvePlannerIntensityFactors({ intensityMode: mode, injuryStatus: "recovering" });
    assert.ok(factors.weeklyVolumeFactor <= 0.85, `${mode}: 주간 볼륨 상한 <= 0.85`);
    assert.ok(factors.pointSessionFactor <= 0.85, `${mode}: 포인트 상한 <= 0.85`);
    assert.equal(factors.weeklyVolumeFactor, 0.85);
    assert.equal(factors.recoveringCapped, true);
    // 실제 계산도 보수적 플랜과 100% 동일하게 낮아진다
    assert.deepEqual(plan.weeks, conservativeRef.weeks, `${mode}: recovering → conservative 와 동일`);
    // 고위험 부상 경고(danger) + 루트 safetyWarnings 저장
    assert.equal(plan.injuryStatus, "recovering");
    assert.ok(Array.isArray(plan.safetyWarnings));
    const high = plan.safetyWarnings.find((w) => w.code === "recovering_high_risk");
    assert.ok(high, `${mode}: recovering_high_risk 경고`);
    assert.equal(high.level, "danger");
    assert.equal(high.text, messages.KO.plannerSafety.recoveringHighRisk);
    assert.ok(plan.warnings.some((w) => w.level === "danger" && w.text === messages.KO.plannerSafety.recoveringHighRisk));
  }
});

test("recovering + 보통/보수적 — 보수적 상한 안내(warn) · 계산은 conservative 와 동일", () => {
  const conservativeRef = tp.buildTrainingPlan(makeInput({ intensityMode: "conservative" }));

  const balanced = tp.buildTrainingPlan(makeInput({ intensityMode: "balanced", injuryStatus: "recovering" }));
  assert.deepEqual(balanced.weeks, conservativeRef.weeks);
  const capWarn = balanced.safetyWarnings.find((w) => w.code === "recovering_volume_cap");
  assert.ok(capWarn);
  assert.equal(capWarn.level, "warn");
  assert.equal(capWarn.text, messages.KO.plannerSafety.recoveringVolumeCap);
  assert.ok(balanced.warnings.some((w) => w.text === messages.KO.plannerSafety.recoveringVolumeCap));

  const conservative = tp.buildTrainingPlan(makeInput({ intensityMode: "conservative", injuryStatus: "recovering" }));
  assert.deepEqual(conservative.weeks, conservativeRef.weeks);
  assert.ok(conservative.safetyWarnings.some((w) => w.code === "recovering_volume_cap"));
  assert.equal(tp.resolvePlannerIntensityFactors({ intensityMode: "conservative", injuryStatus: "recovering" }).recoveringCapped, false);
});

test("minor — 공격적·매우 공격적에서만 부상 주의 경고, 계산은 그대로", () => {
  for (const mode of ["aggressive", "very_aggressive"]) {
    const plain = tp.buildTrainingPlan(makeInput({ intensityMode: mode }));
    const minor = tp.buildTrainingPlan(makeInput({ intensityMode: mode, injuryStatus: "minor" }));
    assert.deepEqual(minor.weeks, plain.weeks, `${mode}: 계산 불변`);
    const warn = minor.safetyWarnings.find((w) => w.code === "minor_high_intensity");
    assert.ok(warn, `${mode}: minor_high_intensity`);
    assert.equal(warn.level, "warn");
    assert.equal(warn.text, messages.KO.plannerSafety.minorHighIntensity);
    assert.ok(minor.warnings.some((w) => w.text === messages.KO.plannerSafety.minorHighIntensity));
  }
  for (const mode of ["conservative", "balanced"]) {
    const minor = tp.buildTrainingPlan(makeInput({ intensityMode: mode, injuryStatus: "minor" }));
    assert.deepEqual(minor.safetyWarnings, [], mode);
  }
});

test("beginner + very_aggressive — 입문자 과부하 주의 경고(계산 불변)", () => {
  const plain = tp.buildTrainingPlan(makeInput({ intensityMode: "very_aggressive" }));
  const beginner = tp.buildTrainingPlan(makeInput({ intensityMode: "very_aggressive", runningExperience: "beginner" }));
  assert.deepEqual(beginner.weeks, plain.weeks);
  const warn = beginner.safetyWarnings.find((w) => w.code === "beginner_overload");
  assert.ok(warn);
  assert.equal(warn.level, "warn");
  assert.equal(warn.text, messages.KO.plannerSafety.beginnerOverload);
  assert.match(warn.text, /보수적/);
  assert.match(warn.text, /보통/);
  assert.ok(beginner.warnings.some((w) => w.text === messages.KO.plannerSafety.beginnerOverload));

  for (const [mode, experience] of [
    ["aggressive", "beginner"],
    ["very_aggressive", "intermediate"],
    ["very_aggressive", "experienced"],
  ]) {
    const p = tp.buildTrainingPlan(makeInput({ intensityMode: mode, runningExperience: experience }));
    assert.equal(p.safetyWarnings.some((w) => w.code === "beginner_overload"), false, `${mode}/${experience}`);
  }
  // recovering + beginner + very_aggressive → 두 경고가 함께
  const both = tp.buildTrainingPlan(
    makeInput({ intensityMode: "very_aggressive", runningExperience: "beginner", injuryStatus: "recovering" }),
  );
  assert.deepEqual(
    both.safetyWarnings.map((w) => w.code).sort(),
    ["beginner_overload", "recovering_high_risk"],
  );
});

/* ------------------------------------------------------------------ */
/*  4) 4~9주 단기 플랜 안내 조건                                        */
/* ------------------------------------------------------------------ */

test("단기 플랜(<= 9주) 안내 조건 — 기간·대회 날짜 주수·입문자 톤 강조", () => {
  assert.equal(tp.SHORT_PLAN_MAX_WEEKS, 9);
  for (const w of [4, 5, 6, 7, 8, 9]) assert.equal(tp.isShortPlanWeeks(w), true, `${w}주`);
  for (const w of [3, 10, 13, 17, 26, 0, -1, null, undefined, "weeks"]) assert.equal(tp.isShortPlanWeeks(w), false, `${w}`);

  assert.equal(tp.shortPlanNoticeTone(9, null), "info");
  assert.equal(tp.shortPlanNoticeTone(4, "intermediate"), "info");
  assert.equal(tp.shortPlanNoticeTone(9, "experienced"), "info");
  assert.equal(tp.shortPlanNoticeTone(9, "beginner"), "warn");
  assert.equal(tp.shortPlanNoticeTone(4, "beginner"), "warn");
  assert.equal(tp.shortPlanNoticeTone(13, "beginner"), "none");

  // 기간 프리셋: 1개월=4주 · 2개월=9주 → 단기, 3개월=13주 → 아님
  const oneMonth = tp.buildTrainingPlan(makeInput({ duration: "1m" }));
  const twoMonth = tp.buildTrainingPlan(makeInput({ duration: "2m" }));
  const threeMonth = tp.buildTrainingPlan(makeInput({ duration: "3m" }));
  assert.equal(oneMonth.weeksCount, 4);
  assert.equal(twoMonth.weeksCount, 9);
  assert.equal(threeMonth.weeksCount, 13);
  assert.equal(tp.isShortPlanWeeks(oneMonth.weeksCount), true);
  assert.equal(tp.isShortPlanWeeks(twoMonth.weeksCount), true);
  assert.equal(tp.isShortPlanWeeks(threeMonth.weeksCount), false);
  // 대회 날짜 기반 weeksOverride 4~9주
  assert.equal(tp.isShortPlanWeeks(tp.buildTrainingPlan(makeInput({ weeksOverride: 6 })).weeksCount), true);
  assert.equal(tp.isShortPlanWeeks(tp.buildTrainingPlan(makeInput({ weeksOverride: 10 })).weeksCount), false);

  // 문구 정확 일치 + 톤별 문구
  const exactKo =
    "1~2개월 단기 플랜은 이미 러닝 베이스가 있는 분 기준이에요. 처음 시작하거나 부상이 있다면 기간을 늘리거나 보수적으로 설정해 주세요.";
  assert.equal(messages.KO.plannerSafety.shortPlanNotice, exactKo);
  const info = si.plannerShortPlanNotice(9, "intermediate", "ko");
  assert.deepEqual(info, { tone: "info", text: exactKo });
  const warn = si.plannerShortPlanNotice(9, "beginner", "ko");
  assert.equal(warn.tone, "warn");
  assert.equal(warn.text, messages.KO.plannerSafety.shortPlanBeginnerWarn);
  assert.equal(si.plannerShortPlanNotice(13, "beginner", "ko"), null);
  assert.equal(si.plannerShortPlanNotice(null, "beginner", "ko"), null);

  // EN 문구에도 한글 없음
  const enInfo = si.plannerShortPlanNotice(9, null, "en");
  const enWarn = si.plannerShortPlanNotice(4, "beginner", "en");
  assert.equal(enInfo.tone, "info");
  assert.equal(enWarn.tone, "warn");
  assert.equal(/[\uAC00-\uD7A3]/.test(enInfo.text + enWarn.text), false);
});

/* ------------------------------------------------------------------ */
/*  5) 검증                                                            */
/* ------------------------------------------------------------------ */

test("잘못된 러닝 경력·부상 상태는 검증 오류 · null/없음은 통과", () => {
  const badExp = tp.validatePlannerInput(makeInput({ runningExperience: "pro" }));
  assert.equal(badExp.ok, false);
  assert.ok(badExp.errors.includes(messages.KO.plannerValidate.errRunningExperience));
  const badInjury = tp.validatePlannerInput(makeInput({ injuryStatus: "broken" }));
  assert.equal(badInjury.ok, false);
  assert.ok(badInjury.errors.includes(messages.KO.plannerValidate.errInjuryStatus));
  assert.equal(tp.validatePlannerInput(makeInput({ runningExperience: null, injuryStatus: null })).ok, true);
  assert.equal(tp.validatePlannerInput(makeInput({ runningExperience: "beginner", injuryStatus: "recovering" })).ok, true);
  assert.throws(() => tp.buildTrainingPlan(makeInput({ injuryStatus: "broken" })));
  assert.throws(() => tp.buildTrainingPlan(makeInput({ runningExperience: "pro" })));
});

/* ------------------------------------------------------------------ */
/*  6) 셀프 생성 · POST /api/training-plans/me/self                    */
/* ------------------------------------------------------------------ */

test("셀프 생성 — 러닝 경력·부상 상태를 plan_json 루트에 저장 + recovering 보정 + 러닝 전용 유지", () => {
  const opts = { memberName: "김러너", todayKey: "2027-01-01", locale: "ko" };
  const built = sp.buildSelfTrainingPlan(
    {
      ...VALID_SELF_BODY,
      intensityMode: "very_aggressive",
      runningExperience: "beginner",
      injuryStatus: "recovering",
      includeStrength: true,
      strengthIncluded: true,
      strengthLevel: 5,
      eliteStrengthMode: true,
      memberId: MEMBER_B.id,
    },
    opts,
  );
  assert.equal(built.ok, true);
  assert.equal(built.includeStrength, false);
  assert.equal(built.runningExperience, "beginner");
  assert.equal(built.injuryStatus, "recovering");
  const plan = built.plan;
  assert.equal(plan.runningExperience, "beginner");
  assert.equal(plan.injuryStatus, "recovering");
  assert.equal(plan.strengthIncluded, false);
  assert.equal(plan.includeStrength, false);
  assert.equal(plan.selfGenerated, true);
  assert.equal(plan.source, "self");
  assert.ok(plan.safetyWarnings.some((w) => w.code === "recovering_high_risk"));
  assert.ok(plan.safetyWarnings.some((w) => w.code === "beginner_overload"));
  assert.equal(built.safetyWarnings.length, plan.safetyWarnings.length);
  // recovering 보정 — 같은 입력의 일반 conservative 플랜과 주간 거리 100% 동일
  const conservativeRef = tp.buildTrainingPlan({
    ...plan.input,
    intensityMode: "conservative",
    injuryStatus: "recovering",
  });
  assert.deepEqual(
    plan.weeks.map((w) => w.totalKm),
    conservativeRef.weeks.map((w) => w.totalKm),
  );
  // 러닝 전용(보강운동 제거) 그대로
  for (const week of plan.weeks) {
    for (const day of week.days) assert.equal(day.strength, null);
  }
  assert.equal(plan.principles.some((p) => p.id === "strength"), false);

  // 미지정이면 루트는 null · safetyWarnings 빈 배열
  const plain = sp.buildSelfTrainingPlan({ ...VALID_SELF_BODY }, opts);
  assert.equal(plain.ok, true);
  assert.equal(plain.plan.runningExperience, null);
  assert.equal(plain.plan.injuryStatus, null);
  assert.deepEqual(plain.plan.safetyWarnings, []);

  // 잘못된 값은 오류
  const badExp = sp.buildSelfTrainingPlan({ ...VALID_SELF_BODY, runningExperience: "pro" }, opts);
  assert.equal(badExp.ok, false);
  assert.equal(badExp.error, messages.KO.selfPlan.errorRunningExperience);
  const badInjury = sp.buildSelfTrainingPlan({ ...VALID_SELF_BODY, injuryStatus: "broken" }, opts);
  assert.equal(badInjury.ok, false);
  assert.equal(badInjury.error, messages.KO.selfPlan.errorInjuryStatus);
});

test("셀프 API — includeStrength:false(러닝 전용) 유지 회귀 · 러닝 경력·부상 상태 저장", async () => {
  const fake = resetApiState({ session: sessionFor(MEMBER_A) });
  const res = await postSelf({
    ...VALID_SELF_BODY,
    duration: "1m",
    intensityMode: "very_aggressive",
    runningExperience: "beginner",
    injuryStatus: "recovering",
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
  assert.equal(res.json.weeks, 4);

  const rows = globalThis.__safetyDb.tables.assigned_training_plans;
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.equal(row.member_id, MEMBER_A.id);
  assert.equal(row.delivery_mode, "weekly");
  assert.equal(row.released_until_week, 1);
  const pj = row.plan_json;
  assert.equal(pj.strengthIncluded, false);
  assert.equal(pj.includeStrength, false);
  assert.equal(pj.selfGenerated, true);
  assert.equal(pj.source, "self");
  assert.equal(pj.eliteStrengthMode, false);
  assert.equal(pj.runningExperience, "beginner");
  assert.equal(pj.injuryStatus, "recovering");
  assert.ok(pj.safetyWarnings.some((w) => w.code === "recovering_high_risk"));
  assert.ok(pj.safetyWarnings.some((w) => w.code === "beginner_overload"));
  for (const week of pj.weeks) for (const day of week.days) assert.equal(day.strength, null);
  assert.equal(pj.principles.some((p) => p.id === "strength"), false);
  assert.equal(rows.some((r) => r.member_id === MEMBER_B.id), false);
  assert.equal(fake.calls.inserts.length, 1);

  // 잘못된 부상 상태 → 400 · DB 변경 0
  const fakeBad = resetApiState({ session: sessionFor(MEMBER_A) });
  const bad = await postSelf({ ...VALID_SELF_BODY, injuryStatus: "broken" });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.ok, false);
  assert.equal(globalThis.__safetyDb.tables.assigned_training_plans.length, 0);
  assert.equal(fakeBad.calls.inserts.length, 0);
});

/* ------------------------------------------------------------------ */
/*  7) 신청서(/plan-request) — 선택 저장 · 정규화 · 불러오기            */
/* ------------------------------------------------------------------ */

const PLAN_REQUEST_BODY = {
  name: "김유나",
  heightCm: 168,
  weightKg: 55.4,
  goalEvent: "full",
  goalSeconds: 3 * 3600 + 30 * 60,
  pointDays: ["화", "목"],
};

test("신청서 러닝 경력·부상 상태 — 선택 값 검증 · 없으면 필드 없음 · 저장/복원 · 불러오기", () => {
  const none = pr.validatePlanRequestInput(PLAN_REQUEST_BODY, { todayKey: "2026-12-31" });
  assert.equal(none.ok, true);
  assert.equal(Object.hasOwn(none.value, "runningExperience"), false);
  assert.equal(Object.hasOwn(none.value, "injuryStatus"), false);

  const full = pr.validatePlanRequestInput(
    { ...PLAN_REQUEST_BODY, runningExperience: "beginner", injuryStatus: "recovering", intensityMode: "aggressive" },
    { todayKey: "2026-12-31" },
  );
  assert.equal(full.ok, true);
  assert.equal(full.value.runningExperience, "beginner");
  assert.equal(full.value.injuryStatus, "recovering");

  const badExp = pr.validatePlanRequestInput({ ...PLAN_REQUEST_BODY, runningExperience: "pro" }, { todayKey: "2026-12-31" });
  assert.equal(badExp.ok, false);
  assert.equal(badExp.error, pr.PLAN_REQUEST_RUNNING_EXPERIENCE_ERROR);
  const badInjury = pr.validatePlanRequestInput({ ...PLAN_REQUEST_BODY, injuryStatus: "broken" }, { todayKey: "2026-12-31" });
  assert.equal(badInjury.ok, false);
  assert.equal(badInjury.error, pr.PLAN_REQUEST_INJURY_STATUS_ERROR);

  const rec = pr.buildPlanRequestRecord(full.value, { id: "pr_safety_1", createdAt: "2026-12-31T00:00:00.000Z", memberId: "m1" });
  assert.equal(rec.runningExperience, "beginner");
  assert.equal(rec.injuryStatus, "recovering");
  const normalized = pr.normalizeStoredPlanRequests({
    version: 1,
    requests: [rec, { ...rec, id: "pr_old", runningExperience: undefined, injuryStatus: undefined }],
  });
  assert.equal(normalized[0].runningExperience, "beginner");
  assert.equal(normalized[0].injuryStatus, "recovering");
  assert.equal(Object.hasOwn(normalized[1], "runningExperience"), false);
  assert.equal(Object.hasOwn(normalized[1], "injuryStatus"), false);

  // 불러오기 → 플래너 패치에 반영 + 안내 한 줄
  const patch = pr.buildPlannerPatchFromPlanRequest(rec, { todayKey: "2026-12-31" });
  assert.equal(patch.patch.runningExperience, "beginner");
  assert.equal(patch.patch.injuryStatus, "recovering");
  assert.match(patch.note, /러닝 경력: 입문 · 6개월 미만/);
  assert.match(patch.note, /최근 부상: 부상 회복 중/);
  // 예전 신청서(필드 없음)는 null 로 덮어써 이전 값이 남지 않는다
  const legacyPatch = pr.buildPlannerPatchFromPlanRequest(
    pr.buildPlanRequestRecord(none.value, { id: "pr_old", createdAt: "", memberId: null }),
    { todayKey: "2026-12-31" },
  );
  assert.equal(legacyPatch.patch.runningExperience, null);
  assert.equal(legacyPatch.patch.injuryStatus, null);
});

/* ------------------------------------------------------------------ */
/*  8) i18n KO/EN · 문구 정확 일치                                      */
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

test("i18n — 근거 한 줄·러닝 경력·부상 안전 문구 KO/EN 일치 · EN 한글 0자", () => {
  const errors = [];
  compareShape(messages.KO.planBasis, messages.EN.planBasis, "planBasis", errors);
  compareShape(messages.KO.plannerSafety, messages.EN.plannerSafety, "plannerSafety", errors);
  compareShape(messages.KO.plannerValidate, messages.EN.plannerValidate, "plannerValidate", errors);
  compareShape(messages.KO.selfPlan, messages.EN.selfPlan, "selfPlan", errors);
  compareShape(messages.KO.plannerIntensity, messages.EN.plannerIntensity, "plannerIntensity", errors);
  assert.deepEqual(errors, []);

  assert.equal(messages.KO.planBasis.line, "원스텝 현장 커리큘럼 + VDOT 주기화 기반");
  assert.equal(messages.EN.planBasis.line, "Based on OneStep field curriculum + VDOT periodization");
  assert.equal(/[\uAC00-\uD7A3]/.test(messages.EN.planBasis.line), false);
  assert.equal(/[\uAC00-\uD7A3]/.test(JSON.stringify(messages.EN.plannerSafety)), false);
  assert.equal(messages.KO.plannerSafety.experienceBeginner, "입문 · 6개월 미만");
  assert.equal(messages.KO.plannerSafety.injuryRecovering, "부상 회복 중");

  // EN 로케일 안전 경고·배지에도 한글 0자
  const enWarnings = tp.buildPlannerSafetyWarnings(
    { intensityMode: "very_aggressive", runningExperience: "beginner", injuryStatus: "recovering" },
    "en",
  );
  assert.equal(enWarnings.length, 2);
  assert.equal(/[\uAC00-\uD7A3]/.test(enWarnings.map((w) => w.text).join(" ")), false);
  assert.deepEqual(si.plannerSafetyBadges({ runningExperience: "beginner", injuryStatus: "recovering" }, "en").length, 2);
  assert.equal(
    /[\uAC00-\uD7A3]/.test(si.plannerSafetyBadges({ runningExperience: "beginner", injuryStatus: "recovering" }, "en").join(" ")),
    false,
  );
  assert.deepEqual(si.plannerSafetyBadges({ runningExperience: null, injuryStatus: null }, "ko"), []);
  assert.deepEqual(si.plannerSafetyBadges({ runningExperience: "beginner", injuryStatus: "none" }, "ko"), [
    "러닝 경력 입문 · 6개월 미만",
    "부상 상태 없음",
  ]);
});

/* ------------------------------------------------------------------ */
/*  9) UI 소스 점검                                                     */
/* ------------------------------------------------------------------ */

test("UI 소스 — 4개 화면 근거 표기 · 경력/부상 선택 · 안전 경고 · 단기 플랜 배너", () => {
  const read = (rel) => readFileSync(path.join(root, rel), "utf8");

  // 근거 한 줄 — /my-plan/create · /my-plan · /pace/planner · /plan-request
  const createPage = read("app/(vdot)/my-plan/create/page.tsx");
  assert.match(createPage, /self-plan-basis/);
  assert.match(createPage, /planBasis/);
  assert.match(createPage, /pb\.line/);
  const myPlanView = read("components/my-plan-view.tsx");
  assert.match(myPlanView, /my-plan-basis/);
  assert.match(myPlanView, /m\.planBasis\.line/);
  const plannerApp = read("components/training-planner/training-planner-app.tsx");
  assert.match(plannerApp, /planner-basis/);
  assert.match(plannerApp, /planBasis/);
  const requestPage = read("app/plan-request/page.tsx");
  assert.match(requestPage, /plan-request-basis/);
  assert.match(requestPage, /pb\.line/);

  // /my-plan/create 셀프 폼 — 러닝 경력·부상 상태 3버튼 + 실시간 경고 + 단기 플랜 배너
  const selfForm = read("components/self-plan/self-plan-form.tsx");
  assert.match(selfForm, /PLANNER_RUNNING_EXPERIENCES\.map/);
  assert.match(selfForm, /PLANNER_INJURY_STATUSES\.map/);
  assert.match(selfForm, /self-experience-\$\{key\}/);
  assert.match(selfForm, /self-injury-\$\{key\}/);
  assert.match(selfForm, /self-safety-warning-\$\{w\.code\}/);
  assert.match(selfForm, /self-short-plan-notice/);
  assert.match(selfForm, /buildPlannerSafetyWarnings/);
  assert.match(selfForm, /plannerShortPlanNotice/);
  assert.match(selfForm, /runningExperience,/);
  assert.match(selfForm, /injuryStatus,/);

  // /pace/planner 관리자 폼
  const plannerForm = read("components/training-planner/planner-form.tsx");
  assert.match(plannerForm, /PLANNER_RUNNING_EXPERIENCES\.map/);
  assert.match(plannerForm, /PLANNER_INJURY_STATUSES\.map/);
  assert.match(plannerForm, /planner-experience-\$\{key\}/);
  assert.match(plannerForm, /planner-injury-\$\{key\}/);
  assert.match(plannerForm, /planner-safety-warning-\$\{w\.code\}/);
  assert.match(plannerForm, /planner-short-plan-notice/);
  assert.match(plannerForm, /plannerShortPlanNotice/);

  // /plan-request 신청서
  const requestForm = read("components/plan-request/plan-request-form.tsx");
  assert.match(requestForm, /PLANNER_RUNNING_EXPERIENCES\.map/);
  assert.match(requestForm, /PLANNER_INJURY_STATUSES\.map/);
  assert.match(requestForm, /plan-request-experience-\$\{key\}/);
  assert.match(requestForm, /plan-request-injury-\$\{key\}/);
  assert.match(requestForm, /plan-request-safety-warning-\$\{w\.code\}/);
  assert.match(requestForm, /plan-request-short-plan-notice/);
  assert.match(requestForm, /plannerShortPlanNotice/);

  // 인박스 배지 · /my-plan 요약 배지·경고
  const inbox = read("components/training-planner/plan-requests-inbox.tsx");
  assert.match(inbox, /plan-request-experience-badge-\$\{req\.id\}/);
  assert.match(inbox, /plan-request-injury-badge-\$\{req\.id\}/);
  assert.match(myPlanView, /my-plan-safety-badge-\$\{i\}/);
  assert.match(myPlanView, /my-plan-safety-warning-\$\{w\.code\}/);

  // 관리자 수정 폼 복원 · 셀프 API 서버 경계 유지
  const assigned = read("lib/assigned-training-plans.ts");
  assert.match(assigned, /runningExperience: isPlannerRunningExperience/);
  assert.match(assigned, /injuryStatus: isPlannerInjuryStatus/);
  const selfDomain = read("lib/self-training-plan.ts");
  assert.match(selfDomain, /runningExperience,/);
  assert.match(selfDomain, /injuryStatus,/);
  const routeSource = read("app/api/training-plans/me/self/route.ts");
  assert.match(routeSource, /createSelfAssignedPlan/);
  assert.match(routeSource, /includeStrength: false/);
});
