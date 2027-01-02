/**
 * 크루 룰렛 「추첨 당첨 내역 삭제」 단위 테스트
 *   실행: node --test scripts/crew-roulette-history-delete.test.mjs   (booster-crew 폴더에서)
 *
 *  1) 순수 로직 — removeRouletteHistoryEntry: entryId 1건만 정확히 제거 · 다른 항목·순서 유지 · 원본 불변
 *                              없는 id / 빈 id → removed null · 이력 그대로
 *                              삭제 후 중복 당첨 제외에서 풀려 후보·칸수·확률로 복귀
 *  2) API 라우트 DELETE /api/crew/roulette/history — 실제 라우트·서버 모듈을 가짜 DB 로 실행
 *      · 비로그인 401 · 일반 크루원 403 · 타 크루 403(크루 격리) · 없는 entryId 404 · entryId 없음 400
 *      · 크루장(owner)·운영진(manager) 200 · 삭제 1건만 · 다른 항목·다른 크루 이력은 그대로
 *      · 삭제 후 후보 복귀(excluded [] · 10칸/15칸 · 확률 2/3) · 최신 이력/보드 반환
 *      · 낙관적 동시성(CAS) — update 충돌 시 최신 행 재조회 후 재시도 성공
 *      · 플랫폼 총관리자(platform_role=admin · crew_role=member) 는 직급과 무관하게 항상 가능:
 *        GET canManage=true · DELETE·draw·config·confirm 모두 200 (다른 크루 세션의 비소속 총관리자도 viaPlatformAdmin 200)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mockUrl = (name) => new URL(`./__mocks__/${name}.mjs`, import.meta.url).href;

const MOCKS = {
  api: mockUrl("api"),
  auth: mockUrl("auth"),
  data: mockUrl("data"),
  prizes: mockUrl("ranking-prizes-server"),
  supabase: mockUrl("supabase"),
  nextCache: mockUrl("next-cache"),
};

const MOCK_SOURCES = {
  [MOCKS.api]: `
let currentSession = null;
export function __setSession(session) { currentSession = session; }
export async function requireSession() {
  if (!currentSession) {
    return { session: null, error: { status: 401, body: { ok: false, error: "로그인이 필요합니다." } } };
  }
  return { session: currentSession, error: null };
}
export async function readJsonBody(request) {
  try {
    const body = await request.json();
    if (body && typeof body === "object") return body;
    return {};
  } catch { return {}; }
}
export function str(value) { return typeof value === "string" ? value.trim() : ""; }
export function jsonOk(data = {}, status = 200) { return { status, body: { ok: true, ...data } }; }
export function jsonError(error, status = 400, extra = {}) { return { status, body: { ok: false, error, ...extra } }; }
`,
  [MOCKS.auth]: `
export async function resolveManagedCrew(session, requestedCrewId) {
  const wanted = String(requestedCrewId ?? "").trim();
  if (!session) return null;
  if (!wanted || wanted === session.crew?.id) {
    if (!session.crew) return null;
    return { crew: session.crew, member: session.member, membership: session.activeMembership, viaPlatformAdmin: false };
  }
  const scoped = (session.memberships ?? []).find((m) => m.crewId === wanted);
  if (scoped) {
    return {
      crew: scoped.crew,
      member: {
        ...session.member,
        crew_id: wanted,
        crew_role: scoped.role,
        team_id: scoped.teamId ?? null,
        join_status: scoped.joinStatus ?? "approved",
      },
      membership: scoped,
      viaPlatformAdmin: false,
    };
  }
  if (session.member?.platform_role !== "admin") return null;
  const crew = (globalThis.__rouletteFakeState.crews ?? []).find((c) => c.id === wanted);
  if (!crew) return null;
  return {
    crew,
    member: { ...session.member, crew_id: crew.id, crew_role: "member", team_id: null, join_status: "approved" },
    membership: null,
    viaPlatformAdmin: true,
  };
}
`,
  [MOCKS.data]: `
export async function getMembersByCrew(crewId) {
  return (globalThis.__rouletteFakeState.membersByCrew?.[crewId] ?? []).map((m) => ({ ...m }));
}
`,
  [MOCKS.prizes]: `
export async function loadCrewRankingPrizes(crewId) {
  return globalThis.__rouletteFakeState.prizes?.[crewId] ?? { mileage: null, attendance: null };
}
`,
  [MOCKS.supabase]: `
export function isDbConfigured() { return true; }
export function getDb() { return globalThis.__rouletteFakeDb; }
`,
  [MOCKS.nextCache]: `export function revalidatePath() {}`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.values(MOCKS).includes(specifier)) return { url: specifier, shortCircuit: true };
    if (specifier === "@/lib/api") return { url: MOCKS.api, shortCircuit: true };
    if (specifier === "@/lib/auth") return { url: MOCKS.auth, shortCircuit: true };
    if (specifier === "@/lib/data") return { url: MOCKS.data, shortCircuit: true };
    if (specifier === "@/lib/ranking-prizes-server") return { url: MOCKS.prizes, shortCircuit: true };
    if (specifier === "@/lib/supabase") return { url: MOCKS.supabase, shortCircuit: true };
    if (specifier === "next/cache") return { url: MOCKS.nextCache, shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const base = path.join(root, specifier.slice(2));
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

const lib = await import("../lib/crew-roulette.ts");
const apiMock = await import(MOCKS.api);
const historyRoute = await import("../app/api/crew/roulette/history/route.ts");
const boardRoute = await import("../app/api/crew/roulette/route.ts");
const drawRoute = await import("../app/api/crew/roulette/draw/route.ts");
const configRoute = await import("../app/api/crew/roulette/config/route.ts");
const confirmRoute = await import("../app/api/crew/roulette/confirm/route.ts");

/* -------------------------------------------------------------------------- */
/*  가짜 Supabase (메모리) — 라우트·서버 모듈이 쓰는 체인만 구현                 */
/* -------------------------------------------------------------------------- */

function createFakeDb() {
  function run(q) {
    const st = globalThis.__rouletteFakeState;
    const rows = st.tables[q.table] ?? (st.tables[q.table] = []);
    const match = (row) =>
      Object.entries(q.filters).every(([col, f]) => {
        if (f.op === "eq") return row[col] === f.val;
        if (f.op === "in") return f.val.includes(row[col]);
        if (f.op === "gte") return String(row[col]) >= String(f.val);
        if (f.op === "lte") return String(row[col]) <= String(f.val);
        if (f.op === "is") return (row[col] ?? null) === f.val;
        if (f.op === "not_is") return f.val === null ? row[col] != null : row[col] !== f.val;
        return true;
      });

    if (q.op === "update") {
      st.updateCalls = (st.updateCalls ?? 0) + 1;
      if ((st.conflictUpdates ?? 0) > 0) {
        st.conflictUpdates -= 1;
        return { data: [], error: null };
      }
      const matched = rows.filter(match);
      matched.forEach((row) => Object.assign(row, structuredClone(q.patch)));
      return { data: matched.map((row) => structuredClone(row)), error: null };
    }
    if (q.op === "upsert") {
      for (const incoming of q.rows) {
        const existing = rows.find((r) => r.key === incoming.key);
        if (existing) Object.assign(existing, structuredClone(incoming));
        else rows.push(structuredClone(incoming));
      }
      return { data: null, error: null };
    }
    const out = rows.filter(match).map((row) => structuredClone(row));
    if (q.single === "maybe") return { data: out[0] ?? null, error: null };
    if (q.single === "single") return { data: out[0] ?? null, error: out[0] ? null : { message: "not found" } };
    return { data: out, error: null };
  }

  function builder(table) {
    const q = { table, op: "select", filters: {}, single: null, patch: null, rows: null };
    const b = {
      select() {
        return b;
      },
      eq(col, val) {
        q.filters[col] = { op: "eq", val };
        return b;
      },
      in(col, vals) {
        q.filters[col] = { op: "in", val: vals };
        return b;
      },
      gte(col, val) {
        q.filters[col] = { op: "gte", val };
        return b;
      },
      lte(col, val) {
        q.filters[col] = { op: "lte", val };
        return b;
      },
      is(col, val) {
        q.filters[col] = { op: "is", val };
        return b;
      },
      not(col, op, val) {
        q.filters[col] = { op: op === "is" ? "not_is" : `not_${op}`, val };
        return b;
      },
      update(patch) {
        q.op = "update";
        q.patch = patch;
        return b;
      },
      upsert(rows) {
        q.op = "upsert";
        q.rows = Array.isArray(rows) ? rows : [rows];
        return b;
      },
      maybeSingle() {
        q.single = "maybe";
        return run(q);
      },
      single() {
        q.single = "single";
        return run(q);
      },
      then(onFulfilled, onRejected) {
        return Promise.resolve(run(q)).then(onFulfilled, onRejected);
      },
      catch(onRejected) {
        return Promise.resolve(run(q)).catch(onRejected);
      },
    };
    return b;
  }

  return {
    from(table) {
      return builder(table);
    },
  };
}

/* -------------------------------------------------------------------------- */
/*  테스트 데이터                                                              */
/* -------------------------------------------------------------------------- */

const CREW_A = "aaaaaaaa-1111-4111-8111-111111111111"; // 부스터 러닝크루 자리
const CREW_B = "bbbbbbbb-2222-4222-8222-222222222222";
const PARK = { id: "m-park", name: "박희원" };
const KIM = { id: "m-kim", name: "김유나" };
const ADMIN = { id: "m-admin", name: "이교직" };
const OUTSIDER = { id: "m-other", name: "다른크루원" };

const HISTORY_KEY_A = lib.rouletteHistoryKey(CREW_A);
const HISTORY_KEY_B = lib.rouletteHistoryKey(CREW_B);

function makeEntry({
  id,
  mode = "month",
  periodKey = "2026-12",
  kind = "mileage",
  awardMode = "roulette",
  memberId,
  name,
  value,
  slots,
  totalSlots,
  drawnAt = "2026-12-31T02:57:33.705Z",
}) {
  return lib.buildRouletteHistoryEntry({
    id,
    mode,
    period: { key: periodKey, label: lib.periodLabelFromKey(mode, periodKey) },
    kind,
    awardMode,
    winner: { memberId, name, avatarUrl: null, value, slots },
    totalSlots,
    participantsCount: 2,
    prize: null,
    drawnAt,
    drawnByMemberId: ADMIN.id,
    drawnByName: ADMIN.name,
    config: lib.DEFAULT_ROULETTE_CONFIG,
  });
}

function resetState() {
  const entryPark = makeEntry({
    id: "e-park",
    memberId: PARK.id,
    name: PARK.name,
    value: 120.9,
    slots: 10,
    totalSlots: 15,
  });
  const entryKimNov = makeEntry({
    id: "e-kim-nov",
    periodKey: "2026-11",
    memberId: KIM.id,
    name: KIM.name,
    value: 50,
    slots: 5,
    totalSlots: 5,
    drawnAt: "2026-11-30T01:00:00.000Z",
  });
  const entryOtherCrew = makeEntry({
    id: "e-other-crew",
    memberId: OUTSIDER.id,
    name: OUTSIDER.name,
    value: 30,
    slots: 3,
    totalSlots: 3,
    drawnAt: "2026-12-20T01:00:00.000Z",
  });

  globalThis.__rouletteFakeState = {
    tables: {
      crew_site_settings: [
        {
          key: HISTORY_KEY_A,
          value: { entries: [structuredClone(entryPark), structuredClone(entryKimNov)] },
          updated_at: "2026-12-31T02:57:33.705+00:00",
        },
        {
          key: HISTORY_KEY_B,
          value: { entries: [structuredClone(entryOtherCrew)] },
          updated_at: "2026-12-20T01:00:00.000+00:00",
        },
      ],
      crew_mileage_logs: [
        { crew_id: CREW_A, member_id: PARK.id, distance_km: 120.9, activity_date: "2026-12-10" },
        { crew_id: CREW_A, member_id: KIM.id, distance_km: 50, activity_date: "2026-12-12" },
        { crew_id: CREW_A, member_id: KIM.id, distance_km: 50, activity_date: "2026-11-12" },
        // 무소속 시절 개인 기록(crew_id NULL) — 크루 룰렛 집계에 섞이면 안 된다
        { crew_id: null, member_id: KIM.id, distance_km: 77, activity_date: "2026-12-13" },
      ],
      crew_attendance_records: [
        { crew_id: CREW_A, member_id: PARK.id, status: "attended", attended_date: "2026-12-03" },
        { crew_id: CREW_A, member_id: PARK.id, status: "attended", attended_date: "2026-12-10" },
        { crew_id: CREW_A, member_id: KIM.id, status: "attended", attended_date: "2026-12-05" },
      ],
    },
    membersByCrew: {
      [CREW_A]: [
        { id: PARK.id, name: PARK.name, avatar_url: null, card_customization: null },
        { id: KIM.id, name: KIM.name, avatar_url: null, card_customization: null },
        { id: ADMIN.id, name: ADMIN.name, avatar_url: null, card_customization: null },
      ],
      [CREW_B]: [{ id: OUTSIDER.id, name: OUTSIDER.name, avatar_url: null, card_customization: null }],
    },
    crews: [
      { id: CREW_A, name: "부스터 러닝크루" },
      { id: CREW_B, name: "다른 크루" },
    ],
    prizes: {},
    conflictUpdates: 0,
    updateCalls: 0,
  };
  globalThis.__rouletteFakeDb = createFakeDb();
  apiMock.__setSession(null);
}

function makeSession({ memberId, name, crewId = CREW_A, crewRole = "member", platformRole = "member", joinStatus = "approved" }) {
  const crew = globalThis.__rouletteFakeState.crews.find((c) => c.id === crewId);
  const membership = { crewId, crew, role: crewRole, joinStatus, teamId: null };
  const member = {
    id: memberId,
    name,
    crew_id: crewId,
    crew_role: crewRole,
    platform_role: platformRole,
    join_status: joinStatus,
    team_id: null,
  };
  return { crew, member, activeMembership: membership, memberships: [membership] };
}

const SESSION_ADMIN_MEMBER = () =>
  makeSession({ memberId: ADMIN.id, name: ADMIN.name, crewId: CREW_A, crewRole: "member", platformRole: "admin" });
const SESSION_OWNER = () => makeSession({ memberId: "m-owner", name: "최석진", crewRole: "owner" });
const SESSION_MANAGER = () => makeSession({ memberId: "m-manager", name: "백인경", crewRole: "manager" });
const SESSION_MEMBER = () => makeSession({ memberId: PARK.id, name: PARK.name, crewRole: "member" });
const SESSION_OTHER_CREW_OWNER = () =>
  makeSession({ memberId: OUTSIDER.id, name: OUTSIDER.name, crewId: CREW_B, crewRole: "owner" });
const SESSION_ADMIN_OUTSIDE_CREW = () =>
  makeSession({ memberId: ADMIN.id, name: ADMIN.name, crewId: CREW_B, crewRole: "member", platformRole: "admin" });

function readHistoryRow(key) {
  return globalThis.__rouletteFakeState.tables.crew_site_settings.find((r) => r.key === key);
}

async function callDelete(body, session) {
  apiMock.__setSession(session);
  return historyRoute.DELETE(
    new Request("http://localhost/api/crew/roulette/history", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

async function callJson(method, url, body, session) {
  apiMock.__setSession(session);
  return (method === "GET" ? boardRoute.GET : null)(
    new Request(url, method === "GET" ? { method: "GET" } : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  );
}

/* -------------------------------------------------------------------------- */
/*  1. 순수 로직 — removeRouletteHistoryEntry                                  */
/* -------------------------------------------------------------------------- */

test("removeRouletteHistoryEntry — entryId 1건만 정확히 제거 · 다른 항목·순서 유지 · 원본 불변", () => {
  const entries = lib.parseRouletteHistory([
    makeEntry({ id: "a", memberId: PARK.id, name: PARK.name, value: 120.9, slots: 10, totalSlots: 15, drawnAt: "2026-12-31T02:57:33.705Z" }),
    makeEntry({ id: "b", memberId: KIM.id, name: KIM.name, value: 50, slots: 5, totalSlots: 15, drawnAt: "2026-12-30T02:00:00.000Z" }),
    makeEntry({ id: "c", periodKey: "2026-11", memberId: KIM.id, name: KIM.name, value: 50, slots: 5, totalSlots: 5, drawnAt: "2026-11-30T01:00:00.000Z" }),
  ]);
  const snapshot = structuredClone(entries);

  const res = lib.removeRouletteHistoryEntry(entries, "a");
  assert.equal(res.removed?.id, "a");
  assert.equal(res.removed?.winnerName, "박희원");
  assert.deepEqual(res.entries.map((e) => e.id), ["b", "c"]);
  assert.deepEqual(res.entries[0], entries[1]); // 다른 항목은 완전히 그대로
  assert.deepEqual(entries, snapshot); // 원본 불변
});

test("removeRouletteHistoryEntry — 없는 id / 빈 id → removed null · 목록 그대로", () => {
  const entries = lib.parseRouletteHistory([
    makeEntry({ id: "a", memberId: PARK.id, name: PARK.name, value: 120.9, slots: 10, totalSlots: 15 }),
    makeEntry({ id: "b", memberId: KIM.id, name: KIM.name, value: 50, slots: 5, totalSlots: 15 }),
  ]);
  const missing = lib.removeRouletteHistoryEntry(entries, "nope");
  assert.equal(missing.removed, null);
  assert.deepEqual(missing.entries.map((e) => e.id), ["a", "b"]);
  const empty = lib.removeRouletteHistoryEntry(entries, "   ");
  assert.equal(empty.removed, null);
  assert.deepEqual(empty.entries.map((e) => e.id), ["a", "b"]);
  // 마지막 1건을 지우면 빈 배열 (호출부가 { entries: [] } 로 저장)
  const single = lib.removeRouletteHistoryEntry(lib.removeRouletteHistoryEntry(entries, "a").entries, "b");
  assert.equal(single.removed?.id, "b");
  assert.deepEqual(single.entries, []);
  assert.deepEqual(lib.removeRouletteHistoryEntry([], "a").entries, []);
});

test("이력 1건 삭제 후 후보 복귀 — 중복 당첨 제외로 빠졌던 당첨자가 후보·칸수·확률로 돌아온다", () => {
  const members = [
    { id: PARK.id, name: PARK.name, avatarUrl: null, avatarFrame: null },
    { id: KIM.id, name: KIM.name, avatarUrl: null, avatarFrame: null },
  ];
  const values = new Map([
    [PARK.id, 120.9],
    [KIM.id, 50],
  ]);
  const config = lib.parseRouletteConfig(lib.DEFAULT_ROULETTE_CONFIG);
  const history = lib.parseRouletteHistory([
    makeEntry({ id: "e-park", memberId: PARK.id, name: PARK.name, value: 120.9, slots: 10, totalSlots: 15 }),
  ]);

  // 삭제 전 — 박희원은 중복 당첨 제외로 후보에서 빠짐
  const excludedBefore = lib.effectiveExcludedMemberIds(config, history, "month", "2026-12", "mileage");
  assert.deepEqual(excludedBefore, [PARK.id]);
  const before = lib.buildRouletteCandidates({ kind: "mileage", members, values, config, excludeMemberIds: excludedBefore });
  assert.deepEqual(before.candidates.map((c) => c.memberId), [KIM.id]);
  assert.deepEqual(before.excluded, [{ memberId: PARK.id, name: PARK.name }]);
  assert.equal(before.totalSlots, 5);

  // 이력 1건 삭제 후 — 후보 복귀
  const stripped = lib.removeRouletteHistoryEntry(history, "e-park");
  assert.equal(stripped.removed?.id, "e-park");
  const excludedAfter = lib.effectiveExcludedMemberIds(config, stripped.entries, "month", "2026-12", "mileage");
  assert.deepEqual(excludedAfter, []);
  const after = lib.buildRouletteCandidates({ kind: "mileage", members, values, config, excludeMemberIds: excludedAfter });
  assert.deepEqual(after.excluded, []);
  assert.equal(after.totalSlots, 15);
  const park = after.candidates.find((c) => c.memberId === PARK.id);
  assert.ok(park, "박희원이 후보로 복귀해야 한다");
  assert.equal(park.slots, 10);
  assert.ok(Math.abs(park.probability - 10 / 15) < 1e-9);
  assert.ok(Math.abs(after.candidates.find((c) => c.memberId === KIM.id).probability - 5 / 15) < 1e-9);
});

test("resolveRouletteRole — 플랫폼 총관리자(platform_role=admin)는 크루 직급(member)과 무관하게 항상 manage", () => {
  assert.equal(lib.resolveRouletteRole({ crewRole: "member", platformRole: "admin", joinStatus: "approved" }), "manage");
  assert.equal(lib.resolveRouletteRole({ crewRole: "member", platformRole: "admin", joinStatus: "pending" }), "manage");
  assert.equal(lib.resolveRouletteRole({ crewRole: "member", platformRole: "admin", joinStatus: null }), "manage");
  assert.equal(lib.resolveRouletteRole({ crewRole: "owner", platformRole: "member", joinStatus: "approved" }), "manage");
  assert.equal(lib.resolveRouletteRole({ crewRole: "manager", platformRole: "member", joinStatus: "approved" }), "manage");
  assert.equal(lib.resolveRouletteRole({ crewRole: "member", platformRole: "member", joinStatus: "approved" }), "view");
  assert.equal(lib.resolveRouletteRole({ crewRole: "member", platformRole: "member", joinStatus: "pending" }), "none");
});

/* -------------------------------------------------------------------------- */
/*  2. DELETE /api/crew/roulette/history                                       */
/* -------------------------------------------------------------------------- */

test("DELETE — 비로그인 401 · 이력은 그대로", async () => {
  resetState();
  const before = structuredClone(readHistoryRow(HISTORY_KEY_A));
  const res = await callDelete({ crewId: CREW_A, entryId: "e-park" }, null);
  assert.equal(res.status, 401);
  assert.equal(res.body.ok, false);
  assert.deepEqual(readHistoryRow(HISTORY_KEY_A), before);
  assert.equal(globalThis.__rouletteFakeState.updateCalls, 0);
});

test("DELETE — 일반 크루원 403 · 이력은 그대로", async () => {
  resetState();
  const before = structuredClone(readHistoryRow(HISTORY_KEY_A));
  const res = await callDelete({ crewId: CREW_A, entryId: "e-park" }, SESSION_MEMBER());
  assert.equal(res.status, 403);
  assert.equal(res.body.ok, false);
  assert.deepEqual(readHistoryRow(HISTORY_KEY_A), before);
  assert.equal(globalThis.__rouletteFakeState.updateCalls, 0);
});

test("DELETE — 타 크루(다른 크루 크루장) 403 · 두 크루 이력 모두 그대로 (크루 격리)", async () => {
  resetState();
  const beforeA = structuredClone(readHistoryRow(HISTORY_KEY_A));
  const beforeB = structuredClone(readHistoryRow(HISTORY_KEY_B));
  const res = await callDelete({ crewId: CREW_A, entryId: "e-park" }, SESSION_OTHER_CREW_OWNER());
  assert.equal(res.status, 403);
  assert.deepEqual(readHistoryRow(HISTORY_KEY_A), beforeA);
  assert.deepEqual(readHistoryRow(HISTORY_KEY_B), beforeB);
  assert.equal(globalThis.__rouletteFakeState.updateCalls, 0);
});

test("DELETE — 없는 entryId 404 · entryId 없음 400 · 이력은 그대로", async () => {
  resetState();
  const before = structuredClone(readHistoryRow(HISTORY_KEY_A));
  const missing = await callDelete({ crewId: CREW_A, entryId: "no-such-entry" }, SESSION_OWNER());
  assert.equal(missing.status, 404);
  assert.equal(missing.body.ok, false);
  const empty = await callDelete({ crewId: CREW_A }, SESSION_OWNER());
  assert.equal(empty.status, 400);
  assert.deepEqual(readHistoryRow(HISTORY_KEY_A), before);
  assert.equal(globalThis.__rouletteFakeState.updateCalls, 0);
});

test("DELETE — 크루장(owner) 200: 1건만 정확히 제거 · 다른 기간 이력 유지 · 최신 이력/보드 반환 · 후보 복귀", async () => {
  resetState();
  const beforeB = structuredClone(readHistoryRow(HISTORY_KEY_B));
  const res = await callDelete(
    { crewId: CREW_A, entryId: "e-park", mode: "month", period: "2026-12", kind: "mileage" },
    SESSION_OWNER(),
  );
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.canManage, true);
  assert.equal(res.body.removed?.id, "e-park");
  assert.equal(res.body.removed?.winnerName, "박희원");

  // DB: e-park 1건만 사라지고 2026-11 이력(e-kim-nov)은 완전히 그대로
  const row = readHistoryRow(HISTORY_KEY_A);
  assert.deepEqual(row.value.entries.map((e) => e.id), ["e-kim-nov"]);
  assert.equal(row.value.entries[0].winnerName, "김유나");
  assert.equal(row.value.entries[0].periodKey, "2026-11");
  assert.notEqual(row.updated_at, "2026-12-31T02:57:33.705+00:00");
  // 다른 크루 이력은 절대 안 건드린다
  assert.deepEqual(readHistoryRow(HISTORY_KEY_B), beforeB);

  // 반환 보드: 2026-12 마일리지 — 후보 복귀 (박희원 10칸 · 김유나 5칸 · 15칸 · 확률 2/3) · excluded 빈 배열
  const board = res.body.board;
  assert.equal(board.crewId, CREW_A);
  assert.equal(board.mode, "month");
  assert.equal(board.period.key, "2026-12");
  assert.equal(board.kind, "mileage");
  assert.deepEqual(board.history.map((h) => h.id), ["e-kim-nov"]);
  assert.deepEqual(board.winners, []);
  assert.deepEqual(board.excluded, []);
  assert.equal(board.totalSlots, 15);
  const park = board.candidates.find((c) => c.memberId === PARK.id);
  assert.ok(park, "삭제 후 박희원이 후보로 복귀해야 한다");
  assert.equal(park.slots, 10);
  assert.equal(park.value, 120.9);
  assert.ok(Math.abs(park.probability - 10 / 15) < 1e-9);
  assert.ok(Math.abs(board.candidates.find((c) => c.memberId === KIM.id).probability - 5 / 15) < 1e-9);
});

test("DELETE — 운영진(manager) 200 · 마지막 1건을 지우면 entries: [] 로 남긴다", async () => {
  resetState();
  const first = await callDelete({ crewId: CREW_A, entryId: "e-park" }, SESSION_MANAGER());
  assert.equal(first.status, 200);
  // 반환 보드 기간을 명시한다 — period 를 빼면 '이번 달' 기준이라 테스트가 실행 날짜(월)에 의존하게 된다
  const second = await callDelete(
    { crewId: CREW_A, entryId: "e-kim-nov", mode: "month", period: "2026-12", kind: "mileage" },
    SESSION_MANAGER(),
  );
  assert.equal(second.status, 200);
  const row = readHistoryRow(HISTORY_KEY_A);
  assert.deepEqual(row.value, { entries: [] });
  assert.deepEqual(second.body.board.history, []);
  assert.equal(second.body.board.candidates.find((c) => c.memberId === PARK.id)?.slots, 10);
});

test("DELETE — 다른 기간(2026-11) 이력 삭제: 현재 보는 2026-12 후보·확률은 그대로 · 이력만 줄어든다", async () => {
  resetState();
  // 삭제 전 2026-12 보드(박희원 제외 상태)
  const beforeBoard = (
    await callJson("GET", `http://localhost/api/crew/roulette?crewId=${CREW_A}&mode=month&period=2026-12&kind=mileage`, undefined, SESSION_OWNER())
  ).body.board;
  assert.deepEqual(beforeBoard.excluded, [{ memberId: PARK.id, name: PARK.name }]);
  assert.equal(beforeBoard.totalSlots, 5);

  const res = await callDelete(
    { crewId: CREW_A, entryId: "e-kim-nov", mode: "month", period: "2026-12", kind: "mileage" },
    SESSION_OWNER(),
  );
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.board.history.map((h) => h.id), ["e-park"]);
  // 2026-12 당첨자(박희원)는 그대로 제외 · 후보는 그대로
  assert.deepEqual(res.body.board.excluded, [{ memberId: PARK.id, name: PARK.name }]);
  assert.deepEqual(res.body.board.candidates.map((c) => c.memberId), [KIM.id]);
  assert.equal(res.body.board.totalSlots, 5);
});

test("DELETE — 낙관적 동시성(CAS): 첫 update 가 충돌해도 최신 행을 다시 읽어 재시도하고 성공한다", async () => {
  resetState();
  globalThis.__rouletteFakeState.conflictUpdates = 1;
  const res = await callDelete({ crewId: CREW_A, entryId: "e-park" }, SESSION_OWNER());
  assert.equal(res.status, 200);
  assert.equal(res.body.removed?.id, "e-park");
  assert.equal(globalThis.__rouletteFakeState.updateCalls, 2);
  assert.deepEqual(readHistoryRow(HISTORY_KEY_A).value.entries.map((e) => e.id), ["e-kim-nov"]);
});

test("DELETE — 플랫폼 총관리자(platform_role=admin · crew_role=member)는 항상 200 · GET canManage=true", async () => {
  resetState();
  const session = SESSION_ADMIN_MEMBER();
  const board = await callJson("GET", `http://localhost/api/crew/roulette?crewId=${CREW_A}&mode=month&period=2026-12&kind=mileage`, undefined, session);
  assert.equal(board.status, 200);
  assert.equal(board.body.canManage, true);

  const res = await callDelete({ crewId: CREW_A, entryId: "e-park", mode: "month", period: "2026-12", kind: "mileage" }, session);
  assert.equal(res.status, 200);
  assert.equal(res.body.canManage, true);
  assert.equal(res.body.removed?.id, "e-park");
  assert.ok(res.body.board.candidates.some((c) => c.memberId === PARK.id));
});

test("DELETE — 다른 크루 세션의 비소속 플랫폼 총관리자도 viaPlatformAdmin 으로 200", async () => {
  resetState();
  const res = await callDelete({ crewId: CREW_A, entryId: "e-park" }, SESSION_ADMIN_OUTSIDE_CREW());
  assert.equal(res.status, 200);
  assert.equal(res.body.removed?.winnerName, "박희원");
  assert.equal(readHistoryRow(HISTORY_KEY_A).value.entries.length, 1);
});

test("플랫폼 총관리자(crew_role=member) — 조회·추첨·설정·1등 확정까지 모두 200 (직급과 무관)", async () => {
  resetState();
  const session = SESSION_ADMIN_MEMBER();
  const base = `http://localhost/api/crew/roulette`;

  // 1) 조회 — canManage true
  const got = await callJson("GET", `${base}?crewId=${CREW_A}&mode=month&period=2026-12&kind=mileage`, undefined, session);
  assert.equal(got.status, 200);
  assert.equal(got.body.canManage, true);

  // 2) 룰렛 추첨 — 2026-12 (박희원 제외 → 김유나 5칸 단독 후보) → 200
  apiMock.__setSession(session);
  const drawn = await drawRoute.POST(
    new Request(`${base}/draw`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ crewId: CREW_A, mode: "month", period: "2026-12", kind: "mileage" }),
    }),
  );
  assert.equal(drawn.status, 200);
  assert.equal(drawn.body.ok, true);
  assert.equal(drawn.body.canManage, true);
  assert.equal(drawn.body.entry?.winnerName, KIM.name);
  assert.equal(readHistoryRow(HISTORY_KEY_A).value.entries.length, 3);

  // 3) 설정 저장 — 출석은 1등 자동 지급(!룰렛)으로 → 200
  apiMock.__setSession(session);
  const configured = await configRoute.POST(
    new Request(`${base}/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        crewId: CREW_A,
        config: {
          rouletteEnabled: { mileage: true, attendance: false },
          antiMonopoly: true,
          kmPerSlot: 10,
          maxSlotsPerMember: 10,
          excludePreviousWinners: true,
        },
      }),
    }),
  );
  assert.equal(configured.status, 200);
  assert.equal(configured.body.config?.rouletteEnabled?.attendance, false);

  // 4) 1등 자동 지급 확정 — 출석 2026-12 (박희원 2회 단독 1위) → 200
  apiMock.__setSession(session);
  const confirmed = await confirmRoute.POST(
    new Request(`${base}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ crewId: CREW_A, mode: "month", period: "2026-12", kind: "attendance" }),
    }),
  );
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.ok, true);
  assert.equal(confirmed.body.entry?.awardMode, "first");
  assert.equal(confirmed.body.entry?.winnerName, PARK.name);

  // 5) 삭제 — 방금 생긴 확정 이력도 총관리자가 삭제 200
  const deleted = await callDelete({ crewId: CREW_A, entryId: confirmed.body.entry.id }, session);
  assert.equal(deleted.status, 200);
  assert.equal(deleted.body.removed?.id, confirmed.body.entry.id);
});

test("일반 크루원은 추첨·설정·1등 확정·삭제 모두 403 (조회만 200 · canManage=false)", async () => {
  resetState();
  const session = SESSION_MEMBER();
  const base = `http://localhost/api/crew/roulette`;

  const got = await callJson("GET", `${base}?crewId=${CREW_A}&mode=month&period=2026-12&kind=mileage`, undefined, session);
  assert.equal(got.status, 200);
  assert.equal(got.body.canManage, false);

  apiMock.__setSession(session);
  const drawn = await drawRoute.POST(
    new Request(`${base}/draw`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ crewId: CREW_A, mode: "month", period: "2026-12", kind: "mileage" }),
    }),
  );
  assert.equal(drawn.status, 403);

  apiMock.__setSession(session);
  const configured = await configRoute.POST(
    new Request(`${base}/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        crewId: CREW_A,
        config: {
          rouletteEnabled: { mileage: true, attendance: true },
          antiMonopoly: true,
          kmPerSlot: 10,
          maxSlotsPerMember: 10,
          excludePreviousWinners: true,
        },
      }),
    }),
  );
  assert.equal(configured.status, 403);

  apiMock.__setSession(session);
  const confirmed = await confirmRoute.POST(
    new Request(`${base}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ crewId: CREW_A, mode: "month", period: "2026-12", kind: "mileage" }),
    }),
  );
  assert.equal(confirmed.status, 403);

  const deleted = await callDelete({ crewId: CREW_A, entryId: "e-park" }, session);
  assert.equal(deleted.status, 403);
  assert.equal(readHistoryRow(HISTORY_KEY_A).value.entries.length, 2);
});
