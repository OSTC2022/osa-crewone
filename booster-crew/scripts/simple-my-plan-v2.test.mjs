/**
 * 내 훈련 플랜 v2 — 컨디션 피드백 강도 자동 조절 · 한 줄 요약 · 목표 대회/서브 대회 연결 · PATCH 강도 변경 단위 테스트
 *   실행: node --test scripts/simple-my-plan-v2.test.mjs   (booster-crew 폴더에서)
 *
 *  · 컨디션 객관식 4개(좋음/약간 피곤/근육통·주의/회복 필요) → 강도 4단계 자동 조절
 *  · 목표 대회 이름·서브 대회(최대 3개)를 넣으면 069 대회 설정으로 스케줄에 자동 연결
 *  · plan_json 루트: conditionFeedback · intensityChoice(조절 전 강도) 저장
 *  · PATCH /api/training-plans/me/self — /my-plan 에서 강도만 바로 바꾸기(본인 셀프 플랜만 · 같은 기간 유지)
 *  · 헤더 「내 훈련 플랜」 아이콘 고정 노출(훈련이 없어도 숨기지 않음) · /pace 진입 버튼
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const MOCKS = {
  api: "mock:self-plan-v2:api",
  i18nServer: "mock:self-plan-v2:i18n-server",
  supabase: "mock:self-plan-v2:supabase",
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
  const session = globalThis.__selfPlanV2State?.session ?? null;
  if (!session) return { session: null, error: jsonError("로그인이 필요합니다.", 401) };
  return { session, error: null };
}
export async function enforceRateLimit() { return null; }
`,
  [MOCKS.i18nServer]: `
export async function getRequestLocale() { return globalThis.__selfPlanV2State?.locale ?? "ko"; }
export async function getRequestCountry() { return "kr"; }
`,
  [MOCKS.supabase]: `
export function getDb() { return globalThis.__selfPlanV2Db?.db; }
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
const v2 = await import("../lib/self-plan-v2.ts");
const sp = await import("../lib/self-training-plan.ts");
const srv = await import("../lib/self-training-plan-server.ts");
const messages = await import("../lib/i18n/messages.ts");
const route = await import("../app/api/training-plans/me/self/route.ts");

const KO = messages.KO;
const TODAY = "2027-01-01";
const MEMBER_A = { id: "aaaaaaaa-1111-4111-8111-111111111111", name: "김러너" };
const MEMBER_B = { id: "bbbbbbbb-2222-4222-8222-222222222222", name: "박다른" };
const SESSION_A = { member: { id: MEMBER_A.id, name: MEMBER_A.name, platform_role: "member" }, crew: null, memberships: [] };

const VALID_BODY = {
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

function createFakeDb() {
  const calls = { updates: [] };
  function from(table) {
    const q = { table, op: "select", payload: null, filters: [], gte: [], orderBy: null, limitN: null, single: false };
    function exec() {
      const rows = (globalThis.__selfPlanV2Db.tables[table] ??= []);
      const match = (r) =>
        q.filters.every((f) => r[f.col] === f.val) && q.gte.every((g) => String(r[g.col] ?? "") >= g.val);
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
        return { data: q.single ? (out[0] ?? null) : out, error: null };
      }
      if (q.op === "update") {
        const matched = rows.filter(match);
        for (const r of matched) Object.assign(r, q.payload);
        calls.updates.push({ payload: q.payload, filters: q.filters, ids: matched.map((r) => r.id) });
        return { data: null, error: null };
      }
      if (q.op === "insert") {
        const list = Array.isArray(q.payload) ? q.payload : [q.payload];
        const inserted = list.map((r) => ({ id: r.id ?? `plan-v2-${rows.length + 1}`, ...structuredClone(r) }));
        rows.push(...inserted);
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
      gte(col, val) {
        q.gte.push({ col, val });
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
  globalThis.__selfPlanV2Db = { db: fake.db, tables: { assigned_training_plans: rows } };
  globalThis.__selfPlanV2State = { session, locale };
  return fake;
}

async function postSelf(body) {
  const request = new Request("http://localhost/api/training-plans/me/self", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const res = await route.POST(request);
  return { status: res.status, json: await res.json() };
}

async function patchSelf(body) {
  const request = new Request("http://localhost/api/training-plans/me/self", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const res = await route.PATCH(request);
  return { status: res.status, json: await res.json() };
}

/* ------------------------------------------------------------------ */
/*  1) 컨디션 → 강도 자동 조절                                          */
/* ------------------------------------------------------------------ */

test("컨디션 객관식 4개 — 좋음 유지 · 약간 피곤 한 단계 아래 · 근육통/회복은 보수적 상한", () => {
  assert.deepEqual([...v2.SELF_PLAN_CONDITIONS], ["good", "slightly_tired", "sore", "recovery"]);
  const modes = ["conservative", "balanced", "aggressive", "very_aggressive"];
  assert.deepEqual(
    modes.map((m) => v2.adjustIntensityForCondition(m, "good")),
    ["conservative", "balanced", "aggressive", "very_aggressive"],
  );
  assert.deepEqual(
    modes.map((m) => v2.adjustIntensityForCondition(m, "slightly_tired")),
    ["conservative", "conservative", "balanced", "aggressive"],
  );
  assert.deepEqual(
    modes.map((m) => v2.adjustIntensityForCondition(m, "sore")),
    ["conservative", "conservative", "conservative", "conservative"],
  );
  assert.deepEqual(
    modes.map((m) => v2.adjustIntensityForCondition(m, "recovery")),
    ["conservative", "conservative", "conservative", "conservative"],
  );
  // 잘못된 값은 좋음(good)으로 하위호환
  assert.equal(v2.normalizeSelfPlanCondition("weird"), "good");
  assert.equal(v2.adjustIntensityForCondition("aggressive", null), "aggressive");
  // 바뀌었을 때만 안내 문구, 그대로면 null
  assert.equal(v2.selfPlanConditionNote("aggressive", "good", "ko"), null);
  assert.equal(v2.selfPlanConditionNote("aggressive", "slightly_tired", "ko"), KO.selfPlan.conditionHintSlightlyTired);
  assert.equal(v2.selfPlanConditionNote("aggressive", "recovery", "ko"), KO.selfPlan.conditionHintRecovery);
  // 컨디션 라벨 KO / EN 키가 둘 다 있다
  assert.equal(v2.selfPlanConditionLabel("sore", "ko"), KO.selfPlan.conditionSore);
  assert.equal(typeof messages.EN.selfPlan.conditionSore, "string");
  assert.ok(messages.EN.selfPlan.conditionSore.length > 0);
});

test("한 줄 요약 바 — [목표 · D-N · 주N일 · 강도] 조합 (빈 조각은 건너뛴다)", () => {
  const parts = v2.buildSelfPlanSummaryParts({
    goalLabel: "2027 서울 마라톤",
    ddayLabel: "D-108",
    daysPerWeek: 5,
    intensityLabel: "보통",
  });
  assert.equal(v2.formatSelfPlanSummaryLine(parts), "2027 서울 마라톤 · D-108 · 주 5일 · 보통");
  const onlyGoal = v2.buildSelfPlanSummaryParts({ goalLabel: "하프 1:50:00", ddayLabel: "", daysPerWeek: 0, intensityLabel: "" });
  assert.equal(v2.formatSelfPlanSummaryLine(onlyGoal), "하프 1:50:00");
});

/* ------------------------------------------------------------------ */
/*  2) 셀프 생성 — 컨디션 자동 조절 · 목표 대회/서브 대회 연결             */
/* ------------------------------------------------------------------ */

test("셀프 생성 — 컨디션에 따라 저장 강도가 자동 조절되고 원래 선택(choice)·컨디션이 함께 저장된다", () => {
  const opts = { memberName: "김러너", todayKey: TODAY };
  const tired = sp.buildSelfTrainingPlan({ ...VALID_BODY, intensityMode: "aggressive", condition: "slightly_tired" }, opts);
  assert.equal(tired.ok, true);
  assert.equal(tired.intensityMode, "balanced");
  assert.equal(tired.intensityChoice, "aggressive");
  assert.equal(tired.condition, "slightly_tired");
  assert.equal(tired.plan.intensityMode, "balanced");
  assert.equal(tired.plan.conditionFeedback, "slightly_tired");
  assert.equal(tired.plan.intensityChoice, "aggressive");

  const recovery = sp.buildSelfTrainingPlan({ ...VALID_BODY, intensityMode: "very_aggressive", condition: "recovery" }, opts);
  assert.equal(recovery.ok, true);
  assert.equal(recovery.intensityMode, "conservative");
  assert.equal(recovery.plan.intensityMode, "conservative");

  const good = sp.buildSelfTrainingPlan({ ...VALID_BODY, intensityMode: "aggressive", condition: "good" }, opts);
  assert.equal(good.ok, true);
  assert.equal(good.intensityMode, "aggressive");
  assert.equal(good.intensityChoice, null);
  assert.equal(good.plan.conditionFeedback, "good");

  const bad = sp.buildSelfTrainingPlan({ ...VALID_BODY, condition: "hangover" }, opts);
  assert.equal(bad.ok, false);
  assert.equal(bad.error, KO.selfPlan.errorCondition);
});

test("셀프 생성 — 목표 대회 이름·서브 대회(최대 3개)는 069 대회 설정으로 스케줄에 자동 연결된다", () => {
  const opts = { memberName: "김러너", todayKey: TODAY };
  const raceDate = "2027-04-11"; // 14주 뒤
  const subDate = "2027-02-28";
  const built = sp.buildSelfTrainingPlan(
    {
      ...VALID_BODY,
      goalDistance: "half",
      duration: undefined,
      raceDate,
      mainName: "2027 서울 하프마라톤",
      mainRaceId: "race-1",
      subs: [{ name: "신년 10km", date: subDate, distance: "10k", intensity: "training" }],
      condition: "good",
    },
    opts,
  );
  assert.equal(built.ok, true);
  assert.equal(built.raceDate, raceDate);
  assert.equal(built.plan.selfGenerated, true);
  assert.equal(built.plan.raceSetup.mainName, "2027 서울 하프마라톤");
  assert.equal(built.plan.raceSetup.mainRaceId, "race-1");
  assert.equal(built.plan.raceSetup.subs.length, 1);
  // 서브 대회 당일은 서브 대회로 대체된다
  const subDay = built.plan.weeks.flatMap((w) => w.days).find((d) => d.date === subDate);
  assert.equal(subDay.isSubRace, true);
  assert.ok(subDay.title.includes("신년 10km"));
  // 메인 대회 당일
  const mainDay = built.plan.weeks.flatMap((w) => w.days).find((d) => d.date === raceDate);
  assert.equal(mainDay.isRace, true);
  // 셀프 플랜은 여전히 러닝 전용(근력 없음)
  assert.equal(built.plan.strengthIncluded, false);
  assert.equal(built.plan.includeStrength, false);
  for (const w of built.plan.weeks) for (const d of w.days) assert.equal(d.strength ?? null, null);

  // 메인 대회보다 늦은 서브 대회는 거부
  const late = sp.buildSelfTrainingPlan(
    {
      ...VALID_BODY,
      raceDate,
      mainName: "메인",
      subs: [{ name: "늦은 대회", date: "2027-05-01", distance: "10k", intensity: "training" }],
    },
    opts,
  );
  assert.equal(late.ok, false);
  assert.ok(late.error.length > 0);
});

/* ------------------------------------------------------------------ */
/*  3) PATCH /api/training-plans/me/self — 강도 바로 바꾸기              */
/* ------------------------------------------------------------------ */

test("PATCH 강도 변경 — 본인 활성 셀프 플랜의 강도만 다시 계산한다(기간·대회 설정 유지 · 타인 플랜 불변)", async () => {
  const raceDate = "2027-04-11";
  resetApiState({ session: SESSION_A });
  const created = await postSelf({
    ...VALID_BODY,
    raceDate,
    mainName: "2027 서울 하프마라톤",
    intensityMode: "balanced",
    condition: "good",
    replace: true,
  });
  assert.equal(created.status, 201);
  const rows = globalThis.__selfPlanV2Db.tables.assigned_training_plans;
  assert.equal(rows.length, 1);
  const before = structuredClone(rows[0]);
  const beforeWeeks = before.weeks;

  // 다른 회원의 플랜도 함께 있어도 절대 건드리지 않는다
  rows.push({
    ...structuredClone(before),
    id: "other-plan",
    member_id: MEMBER_B.id,
    plan_json: { ...structuredClone(before.plan_json), selfGenerated: true },
  });

  const res = await patchSelf({ intensityMode: "aggressive" });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.intensityMode, "aggressive");
  assert.equal(res.json.selfGenerated, true);
  assert.equal(res.json.includeStrength, false);

  const updated = rows.find((r) => r.member_id === MEMBER_A.id);
  assert.equal(updated.plan_json.intensityMode, "aggressive");
  assert.equal(updated.plan_json.conditionFeedback, "good");
  assert.equal(updated.plan_json.selfGenerated, true);
  assert.equal(updated.plan_json.strengthIncluded, false);
  // 기간·주수·대회 설정·시작/대회 날짜는 그대로
  assert.equal(updated.weeks, beforeWeeks);
  assert.equal(updated.start_date, before.start_date);
  assert.equal(updated.race_date, raceDate);
  assert.equal(updated.plan_json.raceSetup.mainName, "2027 서울 하프마라톤");
  assert.equal(updated.plan_json.raceSetup.subs.length, 0);
  // 다른 회원 플랜은 그대로
  const other = rows.find((r) => r.member_id === MEMBER_B.id);
  assert.equal(other.plan_json.intensityMode, "balanced");

  // 강도를 올리면 주간 총량이 실제로 늘어난다
  const beforeTotal = before.plan_json.weeks.reduce((s, w) => s + w.totalKm, 0);
  const afterTotal = updated.plan_json.weeks.reduce((s, w) => s + w.totalKm, 0);
  assert.ok(afterTotal > beforeTotal, `aggressive(${afterTotal}) > balanced(${beforeTotal})`);

  // 잘못된 강도 → 400
  const bad = await patchSelf({ intensityMode: "turbo" });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, KO.selfPlan.errorIntensity);
});

test("PATCH 강도 변경 — 관리자 배정 플랜은 403 · 플랜 없으면 404 · 비로그인 401", async () => {
  // 비로그인
  resetApiState({ session: null });
  const anon = await patchSelf({ intensityMode: "aggressive" });
  assert.equal(anon.status, 401);

  // 플랜 없음
  resetApiState({ session: SESSION_A, rows: [] });
  const none = await patchSelf({ intensityMode: "aggressive" });
  assert.equal(none.status, 404);

  // 관리자 배정 플랜(selfGenerated 없음) — 강도 변경 불가
  const adminPlan = tp.buildTrainingPlan({
    athleteName: "김러너",
    goalDistance: "half",
    goalSeconds: 1 * 3600 + 50 * 60,
    daysPerWeek: 4,
    pointDays: ["화", "일"],
    gender: "female",
    heightCm: 165,
    weightKg: 58,
    strengthLevel: 3,
    muscleCondition: "good",
    duration: "2m",
    startDate: "2027-01-04",
  });
  resetApiState({
    session: SESSION_A,
    rows: [
      {
        id: "admin-plan",
        member_id: MEMBER_A.id,
        title: adminPlan.goal.label,
        race_date: "2027-03-01",
        start_date: "2027-01-04",
        weeks: adminPlan.weeksCount,
        status: "active",
        plan_json: adminPlan,
        completed_dates: [],
        created_at: "2027-01-01T00:00:00.000Z",
        updated_at: "2027-01-01T00:00:00.000Z",
      },
    ],
  });
  const forbidden = await patchSelf({ intensityMode: "aggressive" });
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.json.error, KO.selfPlan.errorSelfPlanOnly);
});

test("생성 화면 초기값 — 저장된 내 훈련 플랜에서 키·체중·요일·강도·대회 설정을 그대로 기억한다", async () => {
  const raceDate = "2027-04-11";
  resetApiState({ session: SESSION_A });
  const created = await postSelf({
    ...VALID_BODY,
    raceDate,
    mainName: "2027 서울 하프마라톤",
    subs: [{ name: "신년 10km", date: "2027-02-28", distance: "10k", intensity: "training" }],
    intensityMode: "aggressive",
    condition: "slightly_tired",
    replace: true,
  });
  assert.equal(created.status, 201);

  const page = await srv.loadSelfPlanPageData(globalThis.__selfPlanV2Db.db, MEMBER_A.id, TODAY);
  assert.ok(page.activePlan, "활성 셀프 플랜 요약");
  assert.equal(page.activePlan.raceDate, raceDate);
  assert.equal(page.activePlan.daysPerWeek, 4);
  assert.equal(page.activePlan.intensityMode, "balanced");
  assert.equal(page.activePlan.goalEventLabel, "2027 서울 하프마라톤");
  assert.ok(page.initial, "복원 초기값");
  assert.equal(page.initial.goalDistance, "half");
  assert.equal(page.initial.heightCm, 165);
  assert.equal(page.initial.weightKg, 58);
  assert.equal(page.initial.gender, "female");
  assert.equal(page.initial.daysPerWeek, 4);
  assert.deepEqual(page.initial.pointDays, ["화", "일"]);
  assert.equal(page.initial.intensityMode, "balanced");
  assert.equal(page.initial.intensityChoice, "aggressive");
  assert.equal(page.initial.condition, "slightly_tired");
  assert.equal(page.initial.raceDate, raceDate);
  assert.equal(page.initial.mainName, "2027 서울 하프마라톤");
  assert.equal(page.initial.subs.length, 1);
  assert.equal(page.initial.subs[0].name, "신년 10km");

  // 다른 회원의 화면 데이터는 비어 있다(본인 행만 읽는다)
  const otherPage = await srv.loadSelfPlanPageData(globalThis.__selfPlanV2Db.db, MEMBER_B.id, TODAY);
  assert.equal(otherPage.activePlan, null);
  assert.equal(otherPage.initial, null);
});

/* ------------------------------------------------------------------ */
/*  4) 헤더 고정 노출 · /pace 진입 버튼 · 문구 구조                       */
/* ------------------------------------------------------------------ */

test("헤더 종 옆 「내 훈련 플랜」 아이콘 — 로그인 회원에게 항상 고정 노출(숨김 조건 삭제)", () => {
  const button = readFileSync(path.join(root, "components/plan-nav-button.tsx"), "utf8");
  const nav = readFileSync(path.join(root, "components/site-nav.tsx"), "utf8");
  assert.ok(!button.includes("if (!state) return null;"));
  assert.match(button, /href="\/my-plan"/);
  assert.match(button, /const label = lit \? "새 훈련 스케줄 도착" : "내 훈련 플랜";/);
  // 데스크톱(종 왼쪽) · 모바일(종 왼쪽) 둘 다 렌더
  assert.ok(nav.includes('testId="plan-nav-button"'));
  assert.ok(nav.includes('testId="plan-nav-button-mobile"'));
});

test("/pace 트레이닝 랩 — 「내 훈련 플랜 →」 진입 버튼 + 「맞춤 훈련 생성기」 문구는 관리자 전용 그대로", () => {
  const view = readFileSync(path.join(root, "components/vdot-detail-view.tsx"), "utf8");
  assert.ok(view.includes('data-testid="vdot-my-plan-link"'));
  assert.ok(view.includes('href="/my-plan"'));
  assert.ok(view.includes("pm.myTrainingPlanCta"));
  assert.equal(KO.pace.myTrainingPlanCta, "내 훈련 플랜 →");
  assert.ok(messages.EN.pace.myTrainingPlanCta.length > 0);
  // 회원 화면 문구 — 「내 훈련 플랜」 · 「맞춤 훈련 생성기」 미노출
  assert.equal(KO.selfPlan.pageTitle, "내 훈련 플랜");
  assert.equal(messages.EN.selfPlan.pageTitle, "My Training Plan");
  assert.equal(KO.planBasis.line, "원스텝 현장 커리큘럼 + VDOT 주기화 기반");
  assert.equal(messages.EN.planBasis.line, "Based on OneStep field curriculum + VDOT periodization");
  assert.ok(!KO.selfPlan.pageTitle.includes("생성기"));
});

test("생성 폼 — 슬라이드 4스텝(목표·훈련 요일·몸·경력·강도·컨디션) + 서브 대회/대회 검색/컨디션 UI", () => {
  const form = readFileSync(path.join(root, "components/self-plan/self-plan-form.tsx"), "utf8");
  assert.ok(form.includes('data-testid="self-race-search"'));
  assert.ok(form.includes('data-testid="self-race-date"'));
  assert.ok(form.includes('data-testid="self-sub-add"'));
  assert.ok(form.includes('data-testid="self-condition-group"'));
  assert.ok(form.includes('data-testid="self-effective-intensity"'));
  assert.ok(form.includes('data-testid="self-plan-next"'));
  assert.ok(form.includes('data-testid="self-plan-prev"'));
  assert.ok(form.includes('data-testid="self-plan-step"'));
  // 컨디션 자동 조절은 서버와 같은 순수 함수를 쓴다
  assert.ok(form.includes("adjustIntensityForCondition"));
});

test("/my-plan 결과 — 접힘 요약[수정] + 펼침 강도 4단계 컨트롤 + 가로 슬라이드(주간·월간·페이스 가이드) · 하단 중복 가이드 없음", () => {
  const summary = readFileSync(path.join(root, "components/self-plan/self-plan-summary.tsx"), "utf8");
  const view = readFileSync(path.join(root, "components/my-plan-view.tsx"), "utf8");
  assert.ok(summary.includes('rootTestId="self-plan-summary"'));
  assert.ok(summary.includes('lineTestId="self-plan-summary-line"'));
  assert.ok(summary.includes('data-testid="self-plan-summary-edit"'));
  assert.ok(summary.includes('href="/my-plan/create?edit=1"'));
  assert.ok(summary.includes('data-testid="self-plan-intensity-control"'));
  assert.ok(summary.includes('data-testid="self-pace-guide"'));
  assert.ok(summary.includes('method: "PATCH"'));
  assert.ok(view.includes("<SelfPlanSummaryBar"));
  assert.ok(view.includes("<SelfPaceGuide"));
  assert.ok(view.includes("<MyPlanSlider"));
  assert.ok(view.includes('data-testid="my-plan-condition-card"'));
  assert.equal(view.includes('data-testid="self-plan-emphasis"'), false, "중복 강조 토글 제거");
  assert.ok(view.includes("isSelfPlan"));
});
