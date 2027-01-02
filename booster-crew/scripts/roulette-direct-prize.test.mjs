/**
 * 룰렛 화면 「상품 직접 입력 · 수정」 단위 테스트
 *   실행: node --test scripts/roulette-direct-prize.test.mjs   (booster-crew 폴더에서)
 *
 *  1) API POST /api/crew/ranking-prize — 실제 라우트 + 실제 저장소(lib/ranking-prizes-server)를 가짜 DB 로 실행
 *      · 비로그인 401 · 일반 크루원 403 · 타 크루 403 · 승인 대기 403 → DB 행 자체가 생기지 않는다
 *      · 크루장(owner) · 운영진(manager) · 플랫폼 총관리자(crew_role=member / 비소속 viaPlatformAdmin) 200
 *      · crew_site_settings(key = crew_ranking_prizes:<crewId>) 에만 저장 · 반대쪽 종목 상품 유지 · 다른 크루 격리
 *      · 문구 공백 정리 · 빈 문구/공백 → 그 상품 삭제(null) · 100자 초과 400 · 잘못된 kind 400
 *  2) 같은 저장소가 룰렛 화면·당첨 축하 카드에 반영되는지 (서버 모듈 실제 실행)
 *      · GET /api/crew/roulette → board.prize 가 방금 저장한 종목별 상품과 일치 (마일리지 탭 ↔ 출석 탭)
 *      · POST /api/crew/roulette/draw → entry.prize · board.prize 에 같은 상품이 담긴다 (앞으로의 당첨 축하 카드)
 *      · 상품 삭제 후 → board.prize null · 다음 추첨 entry.prize null
 *  3) UI 소스 검증 (components/crew-roulette-board.tsx)
 *      · canManage 에게만 「상품 입력(미등록) / 상품 수정(등록)」 버튼 · 옛 「랭킹 카드에서 상품 입력 →」 링크 제거
 *      · CrewModal 재사용 · POST /api/crew/ranking-prize · kind = 현재 룰렛 종목 · 저장 즉시 board.prize 갱신
 *      · 일반 크루원에겐 버튼 숨김 + 핸들러도 canManage 가드
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mockUrl = (name) => new URL(`./__mocks__/${name}.mjs`, import.meta.url).href;

const MOCKS = {
  api: mockUrl("api"),
  auth: mockUrl("auth"),
  data: mockUrl("data"),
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
export function isCrewAdmin(member) {
  return Boolean(member && (member.crew_role === "owner" || member.crew_role === "manager"));
}
export function isPlatformAdmin(member) {
  return Boolean(member && member.platform_role === "admin");
}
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
  const crew = (globalThis.__prizeFakeState.crews ?? []).find((c) => c.id === wanted);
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
  return (globalThis.__prizeFakeState.membersByCrew?.[crewId] ?? []).map((m) => ({ ...m }));
}
`,
  [MOCKS.supabase]: `
export function isDbConfigured() { return true; }
export function getDb() { return globalThis.__prizeFakeDb; }
`,
  [MOCKS.nextCache]: `export function revalidatePath() {}`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.values(MOCKS).includes(specifier)) return { url: specifier, shortCircuit: true };
    if (specifier === "@/lib/api") return { url: MOCKS.api, shortCircuit: true };
    if (specifier === "@/lib/auth") return { url: MOCKS.auth, shortCircuit: true };
    if (specifier === "@/lib/data") return { url: MOCKS.data, shortCircuit: true };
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

const ranking = await import("../lib/crew-ranking.ts");
const prizeStore = await import("../lib/ranking-prizes-server.ts");
const apiMock = await import(MOCKS.api);
const prizeRoute = await import("../app/api/crew/ranking-prize/route.ts");
const boardRoute = await import("../app/api/crew/roulette/route.ts");
const drawRoute = await import("../app/api/crew/roulette/draw/route.ts");

/* -------------------------------------------------------------------------- */
/*  가짜 Supabase (메모리) — 라우트·서버 모듈이 쓰는 체인만 구현                 */
/* -------------------------------------------------------------------------- */

function createFakeDb() {
  function run(q) {
    const st = globalThis.__prizeFakeState;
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

const PRIZE_KEY_A = ranking.rankingPrizeSettingKey(CREW_A);
const PRIZE_KEY_B = ranking.rankingPrizeSettingKey(CREW_B);

function resetState() {
  globalThis.__prizeFakeState = {
    tables: {
      crew_site_settings: [],
      crew_mileage_logs: [
        { crew_id: CREW_A, member_id: PARK.id, distance_km: 120.9, activity_date: "2026-12-10" },
        { crew_id: CREW_A, member_id: KIM.id, distance_km: 50, activity_date: "2026-12-12" },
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
  };
  globalThis.__prizeFakeDb = createFakeDb();
  apiMock.__setSession(null);
}

function makeSession({ memberId, name, crewId = CREW_A, crewRole = "member", platformRole = "member", joinStatus = "approved" }) {
  const crew = globalThis.__prizeFakeState.crews.find((c) => c.id === crewId);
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
const SESSION_PENDING = () => makeSession({ memberId: "m-pending", name: "승인대기", crewRole: "member", joinStatus: "pending" });
const SESSION_MEMBER = () => makeSession({ memberId: PARK.id, name: PARK.name, crewRole: "member" });
const SESSION_OTHER_CREW_OWNER = () =>
  makeSession({ memberId: OUTSIDER.id, name: OUTSIDER.name, crewId: CREW_B, crewRole: "owner" });
const SESSION_ADMIN_OUTSIDE_CREW = () =>
  makeSession({ memberId: ADMIN.id, name: ADMIN.name, crewId: CREW_B, crewRole: "member", platformRole: "admin" });

function settingRow(key) {
  return globalThis.__prizeFakeState.tables.crew_site_settings.find((r) => r.key === key) ?? null;
}

async function callPrize(body, session) {
  apiMock.__setSession(session);
  return prizeRoute.POST(
    new Request("http://localhost/api/crew/ranking-prize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

async function getBoard({ crewId = CREW_A, kind = "mileage", period = "2026-12", session } = {}) {
  apiMock.__setSession(session);
  return boardRoute.GET(
    new Request(`http://localhost/api/crew/roulette?crewId=${crewId}&mode=month&period=${period}&kind=${kind}`, {
      method: "GET",
    }),
  );
}

async function callDraw({ crewId = CREW_A, kind = "mileage", period = "2026-12", session }) {
  apiMock.__setSession(session);
  return drawRoute.POST(
    new Request("http://localhost/api/crew/roulette/draw", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ crewId, mode: "month", period, kind }),
    }),
  );
}

/* -------------------------------------------------------------------------- */
/*  1. POST /api/crew/ranking-prize — 권한 · 저장 · 삭제 · 크루 격리            */
/* -------------------------------------------------------------------------- */

test("POST /api/crew/ranking-prize — 비로그인 401 · DB 행이 생기지 않는다", async () => {
  resetState();
  const res = await callPrize({ crewId: CREW_A, kind: "mileage", text: "1등 러닝 양말" }, null);
  assert.equal(res.status, 401);
  assert.equal(res.body.ok, false);
  assert.equal(settingRow(PRIZE_KEY_A), null);
});

test("POST /api/crew/ranking-prize — 일반 크루원 403 · 승인 대기 403 · 타 크루 크루장 403 · DB 그대로", async () => {
  resetState();
  const member = await callPrize({ crewId: CREW_A, kind: "mileage", text: "1등 러닝 양말" }, SESSION_MEMBER());
  assert.equal(member.status, 403);
  const pending = await callPrize({ crewId: CREW_A, kind: "mileage", text: "1등 러닝 양말" }, SESSION_PENDING());
  assert.equal(pending.status, 403);
  const otherCrew = await callPrize({ crewId: CREW_A, kind: "mileage", text: "1등 러닝 양말" }, SESSION_OTHER_CREW_OWNER());
  assert.equal(otherCrew.status, 403);
  assert.equal(settingRow(PRIZE_KEY_A), null);
  assert.equal(settingRow(PRIZE_KEY_B), null);
});

test("POST /api/crew/ranking-prize — 크루장 200: crew_ranking_prizes:<crewId> 에 종목별 저장 · 문구 공백 정리", async () => {
  resetState();
  const res = await callPrize(
    { crewId: CREW_A, kind: "mileage", text: "  1등   스타벅스 아메리카노 2잔 \n 월 100km 러닝 양말  " },
    SESSION_OWNER(),
  );
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.kind, "mileage");
  assert.deepEqual(res.body.prizes, {
    mileage: "1등 스타벅스 아메리카노 2잔 월 100km 러닝 양말",
    attendance: null,
  });
  const row = settingRow(PRIZE_KEY_A);
  assert.ok(row, "crew_ranking_prizes:<crewA> 행이 저장돼야 한다");
  assert.deepEqual(row.value, {
    mileage: "1등 스타벅스 아메리카노 2잔 월 100km 러닝 양말",
    attendance: null,
  });
  // 랭킹 카드(크루방)와 같은 저장소 읽기 — 방금 저장한 값이 그대로 읽힌다
  assert.deepEqual(await prizeStore.loadCrewRankingPrizes(CREW_A), row.value);
});

test("POST /api/crew/ranking-prize — 운영진 200: 출석 상품을 바꿔도 마일리지 상품은 유지", async () => {
  resetState();
  await callPrize({ crewId: CREW_A, kind: "mileage", text: "마일리지 1등 러닝 양말" }, SESSION_OWNER());
  const res = await callPrize({ crewId: CREW_A, kind: "attendance", text: "출석 1등 에너지젤" }, SESSION_MANAGER());
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.prizes, {
    mileage: "마일리지 1등 러닝 양말",
    attendance: "출석 1등 에너지젤",
  });
  assert.deepEqual(settingRow(PRIZE_KEY_A).value, res.body.prizes);
});

test("POST /api/crew/ranking-prize — 플랫폼 총관리자(crew_role=member) · 비소속 총관리자 200", async () => {
  resetState();
  const admin = await callPrize({ crewId: CREW_A, kind: "mileage", text: "총관리자 입력 상품" }, SESSION_ADMIN_MEMBER());
  assert.equal(admin.status, 200);
  assert.equal(settingRow(PRIZE_KEY_A).value.mileage, "총관리자 입력 상품");

  const outside = await callPrize({ crewId: CREW_A, kind: "attendance", text: "비소속 총관리자 입력" }, SESSION_ADMIN_OUTSIDE_CREW());
  assert.equal(outside.status, 200);
  assert.deepEqual(settingRow(PRIZE_KEY_A).value, {
    mileage: "총관리자 입력 상품",
    attendance: "비소속 총관리자 입력",
  });
});

test("POST /api/crew/ranking-prize — 빈 문구 · 공백은 그 상품만 삭제 · 반대쪽 상품은 유지", async () => {
  resetState();
  await callPrize({ crewId: CREW_A, kind: "mileage", text: "마일리지 상품" }, SESSION_OWNER());
  await callPrize({ crewId: CREW_A, kind: "attendance", text: "출석 상품" }, SESSION_OWNER());

  const cleared = await callPrize({ crewId: CREW_A, kind: "mileage", text: "   " }, SESSION_OWNER());
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.body.prizes, { mileage: null, attendance: "출석 상품" });

  const nulled = await callPrize({ crewId: CREW_A, kind: "attendance", text: null }, SESSION_OWNER());
  assert.equal(nulled.status, 200);
  assert.deepEqual(nulled.body.prizes, { mileage: null, attendance: null });
});

test("POST /api/crew/ranking-prize — 100자 초과 400 · 잘못된 kind 400 · crewId 없음 400", async () => {
  resetState();
  const tooLong = await callPrize({ crewId: CREW_A, kind: "mileage", text: "가".repeat(101) }, SESSION_OWNER());
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.body.ok, false);
  const badKind = await callPrize({ crewId: CREW_A, kind: "unknown", text: "상품" }, SESSION_OWNER());
  assert.equal(badKind.status, 400);
  const noCrew = await callPrize({ crewId: "", kind: "mileage", text: "상품" }, SESSION_OWNER());
  assert.equal(noCrew.status, 400);
  assert.equal(settingRow(PRIZE_KEY_A), null);
});

test("POST /api/crew/ranking-prize — 크루 격리: 부스터 크루 상품 저장이 다른 크루 키·값을 건드리지 않는다", async () => {
  resetState();
  globalThis.__prizeFakeState.tables.crew_site_settings.push({
    key: PRIZE_KEY_B,
    value: { mileage: "다른 크루 상품", attendance: null },
    updated_at: "2026-12-30T00:00:00.000+00:00",
  });
  const beforeB = structuredClone(settingRow(PRIZE_KEY_B));
  const res = await callPrize({ crewId: CREW_A, kind: "mileage", text: "부스터 상품" }, SESSION_OWNER());
  assert.equal(res.status, 200);
  assert.equal(settingRow(PRIZE_KEY_A).value.mileage, "부스터 상품");
  assert.deepEqual(settingRow(PRIZE_KEY_B), beforeB);
});

/* -------------------------------------------------------------------------- */
/*  2. 룰렛 화면 · 당첨 축하 카드 · 랭킹 카드에 같은 상품이 반영                */
/* -------------------------------------------------------------------------- */

test("저장 직후 GET /api/crew/roulette — 마일리지 탭은 마일리지 상품, 출석 탭은 출석 상품을 board.prize 로 돌려준다", async () => {
  resetState();
  await callPrize({ crewId: CREW_A, kind: "mileage", text: "마일리지 1등 스타벅스 기프티콘" }, SESSION_OWNER());
  await callPrize({ crewId: CREW_A, kind: "attendance", text: "출석 1등 러닝 양말" }, SESSION_OWNER());

  const mileageBoard = await getBoard({ kind: "mileage", session: SESSION_MEMBER() });
  assert.equal(mileageBoard.status, 200);
  assert.equal(mileageBoard.body.board.prize, "마일리지 1등 스타벅스 기프티콘");

  const attendanceBoard = await getBoard({ kind: "attendance", session: SESSION_MEMBER() });
  assert.equal(attendanceBoard.status, 200);
  assert.equal(attendanceBoard.body.board.prize, "출석 1등 러닝 양말");

  // 상품 수정 — 같은 종목을 다시 저장하면 룰렛 상품 문구도 새 문구로 바뀐다
  await callPrize({ crewId: CREW_A, kind: "mileage", text: "마일리지 1등 러닝화" }, SESSION_MANAGER());
  const updated = await getBoard({ kind: "mileage", session: SESSION_MEMBER() });
  assert.equal(updated.body.board.prize, "마일리지 1등 러닝화");
  const attendanceStill = await getBoard({ kind: "attendance", session: SESSION_MEMBER() });
  assert.equal(attendanceStill.body.board.prize, "출석 1등 러닝 양말");
});

test("저장 후 룰렛 추첨 — 앞으로의 당첨 축하 카드(entry.prize)와 보드에 같은 상품이 담긴다", async () => {
  resetState();
  await callPrize({ crewId: CREW_A, kind: "mileage", text: "마일리지 1등 스타벅스 기프티콘" }, SESSION_OWNER());
  await callPrize({ crewId: CREW_A, kind: "attendance", text: "출석 1등 러닝 양말" }, SESSION_OWNER());

  const drawn = await callDraw({ kind: "mileage", session: SESSION_OWNER() });
  assert.equal(drawn.status, 200);
  assert.equal(drawn.body.ok, true);
  assert.equal(drawn.body.entry.prize, "마일리지 1등 스타벅스 기프티콘");
  assert.equal(drawn.body.board.prize, "마일리지 1등 스타벅스 기프티콘");
  assert.ok(["박희원", "김유나"].includes(drawn.body.entry.winnerName));

  const drawnAttendance = await callDraw({ kind: "attendance", session: SESSION_OWNER() });
  assert.equal(drawnAttendance.status, 200);
  assert.equal(drawnAttendance.body.entry.prize, "출석 1등 러닝 양말");
  assert.equal(drawnAttendance.body.board.prize, "출석 1등 러닝 양말");
});

test("상품 삭제(빈 문구 저장) 후 — board.prize null · 다음 추첨 entry.prize 도 null", async () => {
  resetState();
  await callPrize({ crewId: CREW_A, kind: "mileage", text: "잠깐 등록한 상품" }, SESSION_OWNER());
  const removed = await callPrize({ crewId: CREW_A, kind: "mileage", text: "" }, SESSION_OWNER());
  assert.equal(removed.status, 200);
  assert.equal(removed.body.prizes.mileage, null);

  const board = await getBoard({ kind: "mileage", session: SESSION_MEMBER() });
  assert.equal(board.body.board.prize, null);

  const drawn = await callDraw({ kind: "mileage", session: SESSION_OWNER() });
  assert.equal(drawn.status, 200);
  assert.equal(drawn.body.entry.prize, null);
});

test("일반 크루원은 상품을 바꿀 수 없고(GET canManage=false) 크루장·총관리자는 canManage=true", async () => {
  resetState();
  const memberBoard = await getBoard({ kind: "mileage", session: SESSION_MEMBER() });
  assert.equal(memberBoard.status, 200);
  assert.equal(memberBoard.body.canManage, false);
  const ownerBoard = await getBoard({ kind: "mileage", session: SESSION_OWNER() });
  assert.equal(ownerBoard.body.canManage, true);
  const adminBoard = await getBoard({ kind: "attendance", session: SESSION_ADMIN_MEMBER() });
  assert.equal(adminBoard.body.canManage, true);
});

/* -------------------------------------------------------------------------- */
/*  3. UI 소스 검증 — components/crew-roulette-board.tsx                       */
/* -------------------------------------------------------------------------- */

const boardSource = readFileSync(path.join(root, "components/crew-roulette-board.tsx"), "utf8");
const messagesSource = readFileSync(path.join(root, "lib/i18n/messages.ts"), "utf8");

test("UI — canManage 에게만 「상품 입력(미등록) / 상품 수정(등록)」 버튼 · 옛 랭킹 카드 링크 제거", () => {
  assert.ok(!boardSource.includes("랭킹 카드에서 상품 입력"), "옛 「랭킹 카드에서 상품 입력 →」 문구가 남아 있으면 안 된다");
  assert.ok(!boardSource.includes("room?tab=ranking"), "룸 랭킹 탭 링크가 남아 있으면 안 된다");
  assert.ok(!boardSource.includes('from "next/link"'), "next/link import 는 더 이상 쓰지 않는다");
  assert.ok(boardSource.includes('data-testid="roulette-prize-edit"'));
  // i18n Batch 4 — 문구는 messages.ts 의 KO 원문 그대로, 컴포넌트는 룰렛 보드 키를 쓴다
  assert.ok(boardSource.includes("{board.prize ? rb.prizeEdit : rb.prizeAdd}"));
  assert.ok(messagesSource.includes('prizeEdit: "상품 수정"'));
  assert.ok(messagesSource.includes('prizeAdd: "상품 입력"'));
  // 버튼은 canManage 조건 안에서만 렌더 — 일반 크루원에겐 숨김
  const prizeIdx = boardSource.indexOf('data-testid="roulette-prize"');
  const editIdx = boardSource.indexOf('data-testid="roulette-prize-edit"');
  const guardIdx = boardSource.lastIndexOf("{canManage ? (", editIdx);
  assert.ok(prizeIdx > 0 && guardIdx > prizeIdx && guardIdx < editIdx, "상품 버튼은 상품 박스 안의 canManage 조건부 렌더에 있어야 한다");
  assert.ok(boardSource.includes("formatMessage(rb.prizeEditAria, { kind: kindShort(kind) })"));
  assert.ok(boardSource.includes("formatMessage(rb.prizeAddAria, { kind: kindShort(kind) })"));
  assert.ok(messagesSource.includes('prizeEditAria: "{kind} 룰렛 상품 수정"'));
  assert.ok(messagesSource.includes('prizeAddAria: "{kind} 룰렛 상품 입력"'));
});

test("UI — CrewModal 재사용 모달 · 기존 상품 API(POST /api/crew/ranking-prize) · 현재 룰렛 종목(kind) 사용", () => {
  assert.ok(boardSource.includes('<div className="space-y-3" data-testid="roulette-prize-modal">'));
  assert.ok(boardSource.includes('data-testid="roulette-prize-input"'));
  assert.ok(boardSource.includes('data-testid="roulette-prize-save"'));
  assert.ok(boardSource.includes('data-testid="roulette-prize-cancel"'));
  assert.ok(boardSource.includes('data-testid="roulette-prize-error"'));
  assert.ok(boardSource.includes('data-testid="roulette-prize-saved"'));
  assert.ok(boardSource.includes('fetch("/api/crew/ranking-prize"'));
  assert.ok(boardSource.includes("body: JSON.stringify({ crewId, kind: targetKind, text: prizeDraft })"));
  assert.ok(boardSource.includes("const targetKind = board.kind;"));
  assert.ok(boardSource.includes('import { RANKING_PRIZE_MAX_LEN } from "@/lib/crew-ranking";'));
  assert.ok(boardSource.includes("maxLength={RANKING_PRIZE_MAX_LEN}"));
  // 종목별 모달 문구 — 마일리지 탭이면 mileage, 출석 탭이면 attendance
  assert.ok(boardSource.includes("modalTitle: rb.prizeTitleMileage, placeholder: rb.prizePlaceholderMileage"));
  assert.ok(boardSource.includes("modalTitle: rb.prizeTitleAttendance, placeholder: rb.prizePlaceholderAttendance"));
  assert.ok(messagesSource.includes('prizeTitleMileage: "🎁 이달의 마일리지 룰렛 상품"'));
  assert.ok(messagesSource.includes('prizeTitleAttendance: "🎁 이달의 출석 룰렛 상품"'));
  assert.ok(boardSource.includes("title={prizeCopy(kind).modalTitle}"));
  // 저장 즉시 룰렛 화면 상품 문구(board.prize)를 서버 응답 값으로 갱신
  assert.ok(boardSource.includes("setBoard((prev) => (prev.kind === targetKind ? { ...prev, prize: savedText } : prev));"));
  assert.ok(boardSource.includes("const raw = data.prizes?.[targetKind];"));
  assert.ok(boardSource.includes("router.refresh();"));
});

test("UI — 일반 크루원 보호: 핸들러도 canManage 가드 · 상품 없음 안내도 관리자/일반 문구 분리", () => {
  assert.ok(boardSource.includes("function openPrizeModal() {\n    if (!canManage) return;"));
  assert.ok(boardSource.includes("async function handleSavePrize() {\n    if (!canManage || prizeBusy) return;"));
  assert.ok(boardSource.includes('data-has-prize={board.prize ? "true" : "false"}'));
  assert.ok(boardSource.includes("{canManage ? rb.prizeEmptyManage : rb.prizeEmptyView}"));
  assert.ok(messagesSource.includes("아직 등록된 상품이 없어요 · 상품 입력 버튼으로 이달의 상품을 등록하면 여기와 크루방 랭킹 카드에 함께 표시돼요"));
  assert.ok(messagesSource.includes("아직 등록된 상품이 없어요 · 크루장·운영진이 이달의 상품을 등록하면 여기에 자동으로 연동돼요"));
  // 상품은 기존 랭킹 카드와 같은 검증 규칙(최대 100자)을 클라이언트에서도 확인
  assert.ok(boardSource.includes("if (prizeDraft.trim().length > RANKING_PRIZE_MAX_LEN)"));
});

