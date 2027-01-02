/**
 * 크루방 월간 랭킹 전용 API · 달력 즉시 전환(캐시/프리페치) 단위 테스트
 *   실행: node --test scripts/crew-monthly-ranking-api.test.mjs   (booster-crew 폴더에서)
 *
 *  1) lib/crew-monthly-ranking.ts 순수 로직
 *      · monthKey 검증(YYYY-MM) · 달 이동 · 달 범위(윤년) · 달 라벨(KO/EN)
 *      · Payload 계산이 기존 크루방 SSR 과 100% 같다:
 *          마일리지 합계·소수 1자리 반올림·달린 횟수 · 출석(이 크루·승인 크루원·기간 내·attended 만)
 *          · 마일리지 정렬 · 출석 공동 순위 · 가민 연동 · 상품·룰렛 설정
 *      · 인메모리 LRU 캐시(히트/미스/갱신/상한 제거) · 이웃 달 프리페치 목록
 *      · API 응답 검증(ok·월 불일치·깨진 항목) · fetch 요청/오류 처리
 *      · 접근 권한: 401 · 404 · 403(비멤버·승인 대기·개발 승인 전 크루) · 크루장/운영진/총관리자 canManage
 *  2) GET /api/crews/[id]/monthly-ranking — 실제 라우트 + 실제 로더(가짜 DB)
 *      · 비로그인 401 · 잘못된 month 400 · 없는 크루 404 · 비멤버/승인 대기 403
 *      · month 없으면 이번 달(한국 시간) · 달마다 다른 데이터 · 응답 형태 · 무거운 헤더 데이터 없음
 *      · 응답이 buildCrewMonthlyRankingPayload 결과와 동일(패리티) · 날짜/크루 격리
 *  3) UI 소스 검증
 *      · components/crew-monthly-ranking-panel.tsx — fetch 만 · replaceState · 캐시 · 프리페치 · seq/abort
 *      · room/page.tsx — SSR initial 로 패널 렌더 · 무거운 랭킹 계산/링크 제거 · 기존 data-testid 유지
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
};

const MOCK_SOURCES = {
  [MOCKS.api]: `
export function jsonOk(data = {}, status = 200) { return { status, body: { ok: true, ...data } }; }
export function jsonError(error, status = 400, extra = {}) { return { status, body: { ok: false, error, ...extra } }; }
`,
  [MOCKS.auth]: `
export async function getSession() { return globalThis.__monthlyRankingState.session ?? null; }
export async function resolveManagedCrew() { return null; }
export function isCrewAdmin() { return false; }
export function isPlatformAdmin() { return false; }
`,
  [MOCKS.data]: `
export async function getMembersByCrew(crewId) {
  return (globalThis.__monthlyRankingState.membersByCrew?.[crewId] ?? []).map((m) => ({ ...m }));
}
`,
  [MOCKS.supabase]: `
export function isDbConfigured() { return true; }
export function getDb() { return globalThis.__monthlyRankingFakeDb; }
`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.values(MOCKS).includes(specifier)) return { url: specifier, shortCircuit: true };
    if (specifier === "@/lib/api") return { url: MOCKS.api, shortCircuit: true };
    if (specifier === "@/lib/auth") return { url: MOCKS.auth, shortCircuit: true };
    if (specifier === "@/lib/data") return { url: MOCKS.data, shortCircuit: true };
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

const lib = await import("../lib/crew-monthly-ranking.ts");
const cardCustom = await import("../lib/card-custom.ts");
const route = await import("../app/api/crews/[id]/monthly-ranking/route.ts");
const crewSiteSettings = await import("../lib/crew-site-settings.ts");

/** room/page.tsx 의 로더와 같은 기준 — parseCardCustomization(m.card_customization).avatarFrame ?? null */
const frameOf = (raw) => cardCustom.parseCardCustomization(raw).avatarFrame ?? null;

const CREW_A = "aaaaaaaa-1111-4111-8111-111111111111";
const CREW_B = "bbbbbbbb-2222-4222-8222-222222222222";

function currentKstMonth() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}`;
}

/* -------------------------------------------------------------------------- */
/*  가짜 Supabase (메모리) — 라우트·로더가 쓰는 체인만 구현                      */
/* -------------------------------------------------------------------------- */

function createFakeDb() {
  function run(q) {
    const st = globalThis.__monthlyRankingState;
    const rows = st.tables[q.table] ?? (st.tables[q.table] = []);
    const match = (row) =>
      q.filters.every(({ col, op, val }) => {
        if (op === "eq") return row[col] === val;
        if (op === "in") return val.includes(row[col]);
        if (op === "gte") return String(row[col]) >= String(val);
        if (op === "lte") return String(row[col]) <= String(val);
        if (op === "not_is") return val === null ? row[col] != null : row[col] !== val;
        return true;
      });
    const out = rows.filter(match).map((row) => structuredClone(row));
    if (q.single === "maybe" || q.single === "single") return { data: out[0] ?? null, error: null };
    return { data: out, error: null };
  }

  function builder(table) {
    const q = { table, op: "select", filters: [], single: null };
    const b = {
      select() {
        return b;
      },
      eq(col, val) {
        q.filters.push({ col, op: "eq", val });
        return b;
      },
      in(col, vals) {
        q.filters.push({ col, op: "in", val: vals });
        return b;
      },
      gte(col, val) {
        q.filters.push({ col, op: "gte", val });
        return b;
      },
      lte(col, val) {
        q.filters.push({ col, op: "lte", val });
        return b;
      },
      not(col, op, val) {
        q.filters.push({ col, op: `${op === "is" ? "not_is" : `not_${op}`}`, val });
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

  return { from: (table) => builder(table) };
}

/* -------------------------------------------------------------------------- */
/*  테스트 데이터                                                              */
/* -------------------------------------------------------------------------- */

const PARK = { id: "m-park", name: "박희원" };
const KIM = { id: "m-kim", name: "김유나" };
const CHOI = { id: "m-choi", name: "최석진" };
const OUTSIDER = { id: "m-other", name: "다른크루원" };
const ADMIN = { id: "m-admin", name: "이교직" };

const PRIZE_KEY_A = `crew_ranking_prizes:${CREW_A}`;
const ROULETTE_KEY_A = `crew_roulette_config:${CREW_A}`;

function resetState() {
  // crew_site_settings 60초 TTL 캐시가 테스트 간 상태를 물려주지 않게 초기화
  crewSiteSettings.clearCrewSiteSettingCacheForTest();
  globalThis.__monthlyRankingState = {
    session: null,
    tables: {
      crews: [
        { id: CREW_A, approval_status: "approved" },
        { id: CREW_B, approval_status: "approved" },
      ],
      crew_site_settings: [
        {
          key: PRIZE_KEY_A,
          value: { mileage: "1등 스타벅스 아메리카노 2잔", attendance: "월 8회 출석 러닝 양말" },
          updated_at: "2026-12-30T00:00:00.000+00:00",
        },
        {
          key: ROULETTE_KEY_A,
          value: { rouletteEnabled: { mileage: false, attendance: true } },
          updated_at: "2026-12-30T00:00:00.000+00:00",
        },
      ],
      crew_mileage_logs: [
        // 2026년 12월 — 박희원 100.9 + 20 = 120.9 (2회) · 김유나 50.04 → 50 (1회)
        { crew_id: CREW_A, member_id: PARK.id, distance_km: 100.9, activity_date: "2026-12-03" },
        { crew_id: CREW_A, member_id: PARK.id, distance_km: 20, activity_date: "2026-12-20" },
        { crew_id: CREW_A, member_id: KIM.id, distance_km: 50.04, activity_date: "2026-12-12" },
        // 2026년 11월 — 박희원 30km (12월 랭킹에는 빠져야 한다)
        { crew_id: CREW_A, member_id: PARK.id, distance_km: 30, activity_date: "2026-11-15" },
        // 타 크루원 기록 — 이 크루 랭킹에 섞이면 안 된다
        { crew_id: CREW_B, member_id: OUTSIDER.id, distance_km: 999, activity_date: "2026-12-10" },
        // 무소속 시절 개인 기록(crew_id NULL) — 같은 크루원이어도 크루 랭킹에 집계되면 안 된다
        { crew_id: null, member_id: PARK.id, distance_km: 77, activity_date: "2026-12-15" },
      ],
      crew_attendance_records: [
        { crew_id: CREW_A, member_id: PARK.id, status: "attended", attended_date: "2026-12-03" },
        { crew_id: CREW_A, member_id: PARK.id, status: "attended", attended_date: "2026-12-10" },
        { crew_id: CREW_A, member_id: KIM.id, status: "attended", attended_date: "2026-12-05" },
        // 불참 · 다른 크루 기록 · 기간 밖 → 제외
        { crew_id: CREW_A, member_id: KIM.id, status: "absent", attended_date: "2026-12-06" },
        { crew_id: CREW_B, member_id: PARK.id, status: "attended", attended_date: "2026-12-07" },
        { crew_id: CREW_A, member_id: PARK.id, status: "attended", attended_date: "2026-10-31" },
        // 2026년 11월 — 박희원 1회 · 김유나 2회
        { crew_id: CREW_A, member_id: PARK.id, status: "attended", attended_date: "2026-11-08" },
        { crew_id: CREW_A, member_id: KIM.id, status: "attended", attended_date: "2026-11-01" },
        { crew_id: CREW_A, member_id: KIM.id, status: "attended", attended_date: "2026-11-22" },
      ],
      crew_garmin_connections: [{ member_id: PARK.id }],
    },
    membersByCrew: {
      [CREW_A]: [
        { id: PARK.id, name: PARK.name, avatar_url: "https://example.com/park.png", card_customization: null, crew_role: "member" },
        { id: KIM.id, name: KIM.name, avatar_url: null, card_customization: null, crew_role: "owner" },
        { id: CHOI.id, name: CHOI.name, avatar_url: null, card_customization: null, crew_role: "member" },
      ],
      [CREW_B]: [{ id: OUTSIDER.id, name: OUTSIDER.name, avatar_url: null, card_customization: null, crew_role: "owner" }],
    },
  };
  globalThis.__monthlyRankingFakeDb = createFakeDb();
}

function makeSession({ memberId, crewId = CREW_A, crewRole = "member", platformRole = "member", joinStatus = "approved", crewApproval = "approved" }) {
  const crew = { id: crewId, approval_status: crewApproval };
  const membership = { crewId, role: crewRole, joinStatus, teamId: null, crew };
  return {
    member: { id: memberId, crew_id: crewId, crew_role: crewRole, platform_role: platformRole, join_status: joinStatus },
    crew,
    memberships: [membership],
    activeMembership: membership,
    primaryCrewId: crewId,
  };
}

async function getMonthlyRanking({ crewId = CREW_A, month, session }) {
  globalThis.__monthlyRankingState.session = session ?? null;
  const qs = month === undefined ? "" : `?month=${encodeURIComponent(month)}`;
  return route.GET(new Request(`http://localhost/api/crews/${crewId}/monthly-ranking${qs}`, { method: "GET" }), {
    params: Promise.resolve({ id: crewId }),
  });
}

function memberSeed(over = {}) {
  return { id: "m1", name: "가나다", avatarUrl: null, avatarFrame: null, crewRole: "member", ...over };
}

/* -------------------------------------------------------------------------- */
/*  1. 순수 로직 — 달 계산                                                      */
/* -------------------------------------------------------------------------- */

test("isMonthKey — YYYY-MM(01~12) 만 통과한다", () => {
  assert.equal(lib.isMonthKey("2026-12"), true);
  assert.equal(lib.isMonthKey("2027-01"), true);
  for (const bad of ["2026-00", "2026-13", "2026-1", "2026-12-01", "2026/12", "", null, undefined, 202612, "abcd-ef"]) {
    assert.equal(lib.isMonthKey(bad), false, `${String(bad)} 는 거절`);
  }
});

test("shiftMonth — 연·월 경계를 넘어 정확히 이동한다", () => {
  assert.equal(lib.shiftMonth("2026-12", 1), "2027-01");
  assert.equal(lib.shiftMonth("2026-01", -1), "2025-12");
  assert.equal(lib.shiftMonth("2026-06", -1), "2026-05");
  assert.equal(lib.shiftMonth("2026-06", 0), "2026-06");
  assert.equal(lib.shiftMonth("2026-12", 12), "2027-12");
  assert.equal(lib.shiftMonth("2026-12", -12), "2025-12");
});

test("monthRange — 그 달 첫날~마지막날 (윤년 2월 포함)", () => {
  assert.deepEqual(lib.monthRange("2026-12"), { start: "2026-12-01", end: "2026-12-31" });
  assert.deepEqual(lib.monthRange("2026-02"), { start: "2026-02-01", end: "2026-02-28" });
  assert.deepEqual(lib.monthRange("2028-02"), { start: "2028-02-01", end: "2028-02-29" });
  assert.deepEqual(lib.monthRange("2026-04"), { start: "2026-04-01", end: "2026-04-30" });
});

test("monthLabel — ko '2026년 12월' · en 'Dec 2026'", () => {
  assert.equal(lib.monthLabel("2026-12"), "2026년 12월");
  assert.equal(lib.monthLabel("2026-01", "ko"), "2026년 1월");
  assert.equal(lib.monthLabel("2026-12", "en"), "Dec 2026");
  assert.equal(lib.monthLabel("2027-01", "en"), "Jan 2027");
});

/* -------------------------------------------------------------------------- */
/*  1. 순수 로직 — Payload 계산 (기존 SSR 과 같은 식)                             */
/* -------------------------------------------------------------------------- */

test("buildCrewMonthlyRankingPayload — 마일리지 합계·반올림·출석(크루 격리)·정렬·상품·룰렛이 기존 SSR 과 같다", () => {
  const members = [
    memberSeed({ id: "m1", name: "박희원", avatarUrl: "https://example.com/a.png", avatarFrame: "gold-frame" }),
    memberSeed({ id: "m2", name: "김유나", crewRole: "owner" }),
    memberSeed({ id: "m3", name: "최석진" }),
  ];
  const snapshot = structuredClone(members);
  const payload = lib.buildCrewMonthlyRankingPayload({
    crewId: CREW_A,
    monthKey: "2026-12",
    currentMonthKey: "2027-01",
    members,
    mileageLogs: [
      { member_id: "m1", distance_km: 100.9, activity_date: "2026-12-03" },
      { member_id: "m1", distance_km: "20", activity_date: "2026-12-20" },
      { member_id: "m2", distance_km: 50.04, activity_date: "2026-12-12" },
      { member_id: "outsider", distance_km: 999, activity_date: "2026-12-10" },
    ],
    attendanceRecords: [
      { crew_id: CREW_A, member_id: "m1", status: "attended", attended_date: "2026-12-03" },
      { crew_id: CREW_A, member_id: "m1", status: "attended", attended_date: "2026-12-10" },
      { crew_id: CREW_A, member_id: "m1", status: "attended", attended_date: "2026-12-31" },
      { crew_id: CREW_A, member_id: "m2", status: "attended", attended_date: "2026-12-05" },
      // 제외: 불참 · 다른 크루 · 기간 밖 · 크루원 아님
      { crew_id: CREW_A, member_id: "m2", status: "absent", attended_date: "2026-12-06" },
      { crew_id: CREW_B, member_id: "m1", status: "attended", attended_date: "2026-12-07" },
      { crew_id: CREW_A, member_id: "m2", status: "attended", attended_date: "2026-11-30" },
      { crew_id: CREW_A, member_id: "m2", status: "attended", attended_date: "2027-01-01" },
      { crew_id: CREW_A, member_id: "outsider", status: "attended", attended_date: "2026-12-08" },
    ],
    garminMemberIds: ["m1"],
    rankingPrizes: { mileage: "스타벅스 아메리카노", attendance: "러닝 양말" },
    rouletteEnabled: { mileage: false, attendance: true },
  });

  assert.equal(payload.monthKey, "2026-12");
  assert.equal(payload.prevMonth, "2026-11");
  assert.equal(payload.nextMonth, "2027-01");
  assert.equal(payload.currentMonthKey, "2027-01");

  // 마일리지 랭킹 — km ↓ · 달린 횟수 ↓ · 출석 ↓ · 이름 가나다
  assert.deepEqual(
    payload.ranked.map((m) => [m.id, m.monthlyKm, m.runCount, m.attendanceCount, m.garminConnected]),
    [
      ["m1", 120.9, 2, 3, true],
      ["m2", 50, 1, 1, false],
      ["m3", 0, 0, 0, false],
    ],
  );
  assert.equal(payload.ranked[0].avatarFrame, "gold-frame");
  assert.equal(payload.ranked[0].avatarUrl, "https://example.com/a.png");
  assert.equal(payload.ranked[1].crewRole, "owner");

  // 출석 랭킹 — 출석 1회 이상만, 공동 순위
  assert.deepEqual(
    payload.attendanceRanking.map((e) => [e.member.id, e.rank, e.attendanceCount]),
    [
      ["m1", 1, 3],
      ["m2", 2, 1],
    ],
  );

  assert.deepEqual(payload.rankingPrizes, { mileage: "스타벅스 아메리카노", attendance: "러닝 양말" });
  assert.deepEqual(payload.rouletteEnabled, { mileage: false, attendance: true });

  // 원본 불변 · JSON 직렬화 가능
  assert.deepEqual(members, snapshot);
  assert.deepEqual(JSON.parse(JSON.stringify(payload)), payload);
});

test("buildCrewMonthlyRankingPayload — 출석 동점은 공동 순위(1, 2, 2, 4)를 그대로 유지한다", () => {
  const payload = lib.buildCrewMonthlyRankingPayload({
    crewId: CREW_A,
    monthKey: "2026-12",
    currentMonthKey: "2026-12",
    members: [
      memberSeed({ id: "a", name: "가", avatarFrame: null }),
      memberSeed({ id: "b", name: "나" }),
      memberSeed({ id: "c", name: "다" }),
      memberSeed({ id: "d", name: "라" }),
    ],
    mileageLogs: [{ member_id: "c", distance_km: 30 }, { member_id: "b", distance_km: 20 }, { member_id: "a", distance_km: 10 }],
    attendanceRecords: [
      { crew_id: CREW_A, member_id: "a", status: "attended", attended_date: "2026-12-01" },
      { crew_id: CREW_A, member_id: "a", status: "attended", attended_date: "2026-12-02" },
      { crew_id: CREW_A, member_id: "b", status: "attended", attended_date: "2026-12-01" },
      { crew_id: CREW_A, member_id: "b", status: "attended", attended_date: "2026-12-02" },
      { crew_id: CREW_A, member_id: "c", status: "attended", attended_date: "2026-12-01" },
      { crew_id: CREW_A, member_id: "c", status: "attended", attended_date: "2026-12-02" },
      { crew_id: CREW_A, member_id: "d", status: "attended", attended_date: "2026-12-01" },
    ],
    rouletteEnabled: { mileage: true, attendance: true },
  });
  // 동점 3명(2회) — 그중 km ↓ 순 → 모두 공동 1위, 다음 1회는 4위
  assert.deepEqual(
    payload.attendanceRanking.map((e) => [e.member.id, e.rank, e.attendanceCount]),
    [
      ["c", 1, 2],
      ["b", 1, 2],
      ["a", 1, 2],
      ["d", 4, 1],
    ],
  );
  assert.deepEqual(payload.rankingPrizes, { mileage: null, attendance: null });
});

test("buildCrewMonthlyRankingPayload — 잘못된 monthKey 는 이번 달로 안전 폴백 · 빈 입력 안전", () => {
  const payload = lib.buildCrewMonthlyRankingPayload({
    crewId: CREW_A,
    monthKey: "2026-13",
    currentMonthKey: "2027-01",
    members: [],
    mileageLogs: null,
    attendanceRecords: null,
  });
  assert.equal(payload.monthKey, "2027-01");
  assert.equal(payload.prevMonth, "2026-12");
  assert.equal(payload.nextMonth, "2027-02");
  assert.deepEqual(payload.ranked, []);
  assert.deepEqual(payload.attendanceRanking, []);
  assert.deepEqual(payload.rankingPrizes, { mileage: null, attendance: null });
  assert.deepEqual(payload.rouletteEnabled, { mileage: false, attendance: false });
});

/* -------------------------------------------------------------------------- */
/*  1. 순수 로직 — 캐시 · 프리페치 목록                                            */
/* -------------------------------------------------------------------------- */

function tinyPayload(monthKey) {
  return {
    monthKey,
    prevMonth: lib.shiftMonth(monthKey, -1),
    nextMonth: lib.shiftMonth(monthKey, 1),
    currentMonthKey: "2026-12",
    ranked: [],
    attendanceRanking: [],
    rankingPrizes: { mileage: null, attendance: null },
    rouletteEnabled: { mileage: true, attendance: true },
  };
}

test("createCrewMonthlyRankingCache — 히트/미스 · 같은 달 갱신 · LRU 상한 제거", () => {
  const first = tinyPayload("2026-12");
  const cache = lib.createCrewMonthlyRankingCache(first, 2);
  assert.equal(cache.size, 1);
  assert.equal(cache.has("2026-12"), true);
  assert.equal(cache.get("2026-12"), first);
  assert.equal(cache.get("2026-11"), undefined);

  const nov = tinyPayload("2026-11");
  cache.set(nov);
  assert.equal(cache.size, 2);

  // 12월을 다시 보면 최근 사용으로 올라간다 → 세 번째 달을 넣으면 가장 오래 안 본 11월이 빠진다
  assert.equal(cache.get("2026-12"), first);
  const oct = tinyPayload("2026-10");
  cache.set(oct);
  assert.equal(cache.size, 2);
  assert.equal(cache.has("2026-11"), false);
  assert.deepEqual(cache.keys(), ["2026-12", "2026-10"]);

  // 같은 달을 새 값으로 덮어쓰면 개수는 그대로, 값은 최신
  const updated = { ...first, rankingPrizes: { mileage: "새 상품", attendance: null } };
  cache.set(updated);
  assert.equal(cache.size, 2);
  assert.equal(cache.get("2026-12").rankingPrizes.mileage, "새 상품");

  // 잘못된 달은 저장하지 않는다
  cache.set({ ...tinyPayload("2026-12"), monthKey: "bad" });
  assert.equal(cache.has("bad"), false);

  cache.delete("2026-12");
  assert.equal(cache.has("2026-12"), false);
  cache.clear();
  assert.equal(cache.size, 0);
});

test("createCrewMonthlyRankingCache — 기본 상한 12달 · 렌더 없이도 SSR 초기 달이 캐시에 들어간다", () => {
  const cache = lib.createCrewMonthlyRankingCache(tinyPayload("2026-12"));
  for (let i = 1; i <= 12; i += 1) cache.set(tinyPayload(lib.shiftMonth("2026-12", -i)));
  assert.equal(cache.size, lib.MONTHLY_RANKING_CACHE_LIMIT);
  assert.equal(cache.has("2026-12"), false);
  assert.equal(cache.has("2025-12"), true);
});

test("syncCrewMonthlyRankingSharedSettings — 상품·룰렛 설정을 캐시의 모든 달에 반영한다 (달과 무관한 크루 설정)", () => {
  const cache = lib.createCrewMonthlyRankingCache(tinyPayload("2026-12"), 5);
  cache.set(tinyPayload("2026-11"));
  cache.set(tinyPayload("2026-10"));
  const fresh = {
    ...tinyPayload("2026-12"),
    rankingPrizes: { mileage: "새 상품", attendance: "출석 상품" },
    rouletteEnabled: { mileage: false, attendance: true },
  };
  lib.syncCrewMonthlyRankingSharedSettings(cache, fresh);
  for (const key of ["2026-12", "2026-11", "2026-10"]) {
    const entry = cache.get(key);
    assert.equal(entry.monthKey, key, "각 달의 본 데이터는 유지");
    assert.deepEqual(entry.rankingPrizes, { mileage: "새 상품", attendance: "출석 상품" });
    assert.deepEqual(entry.rouletteEnabled, { mileage: false, attendance: true });
  }
  assert.equal(cache.size, 3);
});

test("monthlyRankingNeighborMonths — 이전 달 + 이번 달을 넘지 않는 다음 달", () => {
  assert.deepEqual(lib.monthlyRankingNeighborMonths("2026-12", "2026-12"), ["2026-11"]);
  assert.deepEqual(lib.monthlyRankingNeighborMonths("2026-11", "2026-12"), ["2026-10", "2026-12"]);
  assert.deepEqual(lib.monthlyRankingNeighborMonths("2027-01", "2027-01"), ["2026-12"]);
  assert.deepEqual(lib.monthlyRankingNeighborMonths("2026-13", "2026-12"), []);
});

/* -------------------------------------------------------------------------- */
/*  1. 순수 로직 — 응답 검증 · fetch · 접근 권한                                   */
/* -------------------------------------------------------------------------- */

test("parseCrewMonthlyRankingApiResponse — 정상 응답만 Payload 로 인정한다", () => {
  const payload = tinyPayload("2026-12");
  const parsed = lib.parseCrewMonthlyRankingApiResponse({ ok: true, ...payload, canEditRankingPrize: false }, "2026-12");
  assert.deepEqual(parsed, payload);
  // expectedMonth 없이도 허용
  assert.equal(lib.parseCrewMonthlyRankingApiResponse({ ok: true, ...payload })?.monthKey, "2026-12");
  // 월이 다르면 거절 (늦게 온 다른 달 응답)
  assert.equal(lib.parseCrewMonthlyRankingApiResponse({ ok: true, ...payload }, "2026-11"), null);
  // ok:false · 깨진 JSON 모양 · 잘못된 월
  assert.equal(lib.parseCrewMonthlyRankingApiResponse({ ok: false, error: "권한 없음" }), null);
  assert.equal(lib.parseCrewMonthlyRankingApiResponse(null), null);
  assert.equal(lib.parseCrewMonthlyRankingApiResponse({ ok: true, monthKey: "2026-13" }), null);
  assert.equal(lib.parseCrewMonthlyRankingApiResponse("<html>"), null);
});

test("parseCrewMonthlyRankingApiResponse — 깨진 목록 항목은 걸러내고 상품·룰렛 플래그를 정규화한다", () => {
  const parsed = lib.parseCrewMonthlyRankingApiResponse({
    ok: true,
    monthKey: "2026-12",
    ranked: [
      { id: "m1", name: "박희원", monthlyKm: "12.5", runCount: 2, attendanceCount: 1, garminConnected: true },
      { id: "bad" },
      null,
    ],
    attendanceRanking: [
      { member: { id: "m1", name: "박희원", monthlyKm: 12.5 }, rank: 1, attendanceCount: 1 },
      { member: { id: "x" } },
    ],
    rankingPrizes: { mileage: "러닝 양말", attendance: 5 },
    rouletteEnabled: { mileage: true },
  });
  assert.equal(parsed?.ranked.length, 1);
  assert.equal(parsed.ranked[0].monthlyKm, 12.5);
  assert.equal(parsed.ranked[0].avatarUrl, null);
  assert.equal(parsed.ranked[0].crewRole, "member");
  assert.equal(parsed.attendanceRanking.length, 1);
  assert.equal(parsed.attendanceRanking[0].member.id, "m1");
  assert.deepEqual(parsed.rankingPrizes, { mileage: "러닝 양말", attendance: null });
  assert.deepEqual(parsed.rouletteEnabled, { mileage: true, attendance: false });
  // prev/next/current 가 비어 있으면 monthKey 로 계산해 채운다
  assert.equal(parsed.prevMonth, "2026-11");
  assert.equal(parsed.nextMonth, "2027-01");
  assert.equal(parsed.currentMonthKey, "2026-12");
});

test("monthlyRankingApiUrl — 크루 id·달을 경로/쿼리에 안전하게 넣는다", () => {
  assert.equal(
    lib.monthlyRankingApiUrl(CREW_A, "2026-12"),
    `/api/crews/${CREW_A}/monthly-ranking?month=2026-12`,
  );
  assert.equal(lib.monthlyRankingApiUrl("crew/1", "2026-12"), "/api/crews/crew%2F1/monthly-ranking?month=2026-12");
});

test("fetchCrewMonthlyRankingPayload — 전용 API 만 호출하고 응답을 Payload 로 돌려준다", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const payload = tinyPayload("2026-12");
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ ok: true, ...payload }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const controller = new AbortController();
    const got = await lib.fetchCrewMonthlyRankingPayload(CREW_A, "2026-12", controller.signal);
    assert.deepEqual(got, payload);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `/api/crews/${CREW_A}/monthly-ranking?month=2026-12`);
    assert.equal(calls[0].init.method, "GET");
    assert.equal(calls[0].init.credentials, "same-origin");
    assert.equal(calls[0].init.cache, "no-store");
    assert.equal(calls[0].init.signal, controller.signal);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchCrewMonthlyRankingPayload — 비 2xx · 깨진 응답은 Error 로 거절한다", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ ok: false, error: "이 크루의 승인된 크루원만 랭킹을 볼 수 있습니다." }), { status: 403 });
    await assert.rejects(
      () => lib.fetchCrewMonthlyRankingPayload(CREW_A, "2026-12"),
      /승인된 크루원만/,
    );

    // 응답 monthKey 가 요청한 달과 다르면 받지 않는다
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: true, ...tinyPayload("2026-11") }), { status: 200 });
    await assert.rejects(() => lib.fetchCrewMonthlyRankingPayload(CREW_A, "2026-12"), /응답 형식/);

    globalThis.fetch = async () => new Response("<html>oops</html>", { status: 200 });
    await assert.rejects(() => lib.fetchCrewMonthlyRankingPayload(CREW_A, "2026-12"), /응답 형식/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("resolveMonthlyRankingAccess — 401 · 404 · 403(비멤버·승인 대기·승인 전 크루) · 크루장/운영진/총관리자", () => {
  const crew = { id: CREW_A, approval_status: "approved" };
  // 비로그인
  assert.equal(lib.resolveMonthlyRankingAccess(null, crew).status, 401);
  // 크루 없음
  assert.equal(lib.resolveMonthlyRankingAccess(makeSession({ memberId: PARK.id }), null).status, 404);
  // 타 크루원 → 403
  assert.equal(
    lib.resolveMonthlyRankingAccess(makeSession({ memberId: OUTSIDER.id, crewId: CREW_B, crewRole: "owner" }), crew).status,
    403,
  );
  // 가입 승인 대기 → 403
  assert.equal(lib.resolveMonthlyRankingAccess(makeSession({ memberId: PARK.id, joinStatus: "pending" }), crew).status, 403);
  // 가입 거절 → 403
  assert.equal(lib.resolveMonthlyRankingAccess(makeSession({ memberId: PARK.id, joinStatus: "rejected" }), crew).status, 403);
  // 활성 크루가 개설 승인 전 → 403
  assert.equal(
    lib.resolveMonthlyRankingAccess(makeSession({ memberId: PARK.id, crewApproval: "pending" }), { ...crew, approval_status: "pending" }).status,
    403,
  );
  // 승인 크루원 → 허용 · canManage false
  const member = lib.resolveMonthlyRankingAccess(makeSession({ memberId: PARK.id }), crew);
  assert.deepEqual(member, { ok: true, viewerMemberId: PARK.id, crewRole: "member", canManage: false });
  // 크루장 · 운영진 → canManage true
  assert.equal(lib.resolveMonthlyRankingAccess(makeSession({ memberId: KIM.id, crewRole: "owner" }), crew).canManage, true);
  assert.equal(lib.resolveMonthlyRankingAccess(makeSession({ memberId: KIM.id, crewRole: "manager" }), crew).canManage, true);
  // 플랫폼 총관리자(크루_role=member) → canManage true
  const admin = lib.resolveMonthlyRankingAccess(
    makeSession({ memberId: ADMIN.id, crewRole: "member", platformRole: "admin" }),
    crew,
  );
  assert.equal(admin.ok, true);
  assert.equal(admin.canManage, true);
  // 비소속 총관리자(소속 목록에 이 크루 없음) → 허용 · canManage true
  const outsideAdmin = lib.resolveMonthlyRankingAccess(
    { member: { id: ADMIN.id, platform_role: "admin" }, crew: null, memberships: [] },
    crew,
  );
  assert.equal(outsideAdmin.ok, true);
  assert.equal(outsideAdmin.canManage, true);
  // 총관리자는 승인 전 크루도 허용 (페이지 isPendingCrewMember 와 같은 예외)
  const adminPending = lib.resolveMonthlyRankingAccess(
    { member: { id: ADMIN.id, platform_role: "admin" }, crew: { id: CREW_A, approval_status: "pending" }, memberships: [] },
    { id: CREW_A, approval_status: "pending" },
  );
  assert.equal(adminPending.ok, true);
});

/* -------------------------------------------------------------------------- */
/*  2. GET /api/crews/[id]/monthly-ranking — 실제 라우트                        */
/* -------------------------------------------------------------------------- */

test("GET monthly-ranking — 비로그인 401 (크루 존재 여부와 무관)", async () => {
  resetState();
  const res = await getMonthlyRanking({ crewId: "test", month: "2026-12", session: null });
  assert.equal(res.status, 401);
  assert.equal(res.body.ok, false);
  assert.match(res.body.error, /로그인/);
});

test("GET monthly-ranking — 잘못된 month 400", async () => {
  resetState();
  const session = makeSession({ memberId: PARK.id });
  for (const bad of ["2026-13", "2026-00", "2026-1", "2026-12-01", "abc", "2026/12"]) {
    const res = await getMonthlyRanking({ month: bad, session });
    assert.equal(res.status, 400, `${bad} 는 400`);
    assert.equal(res.body.ok, false);
  }
});

test("GET monthly-ranking — 없는 크루 404 · 비멤버 403 · 승인 대기 403", async () => {
  resetState();
  const member = makeSession({ memberId: PARK.id });
  const missing = await getMonthlyRanking({ crewId: "no-such-crew", month: "2026-12", session: member });
  assert.equal(missing.status, 404);

  const outsider = makeSession({ memberId: OUTSIDER.id, crewId: CREW_B, crewRole: "owner" });
  assert.equal((await getMonthlyRanking({ month: "2026-12", session: outsider })).status, 403);

  const pending = makeSession({ memberId: PARK.id, joinStatus: "pending" });
  assert.equal((await getMonthlyRanking({ month: "2026-12", session: pending })).status, 403);

  const pendingCrew = makeSession({ memberId: PARK.id, crewApproval: "pending" });
  assert.equal((await getMonthlyRanking({ month: "2026-12", session: pendingCrew })).status, 403);
});

test("GET monthly-ranking — month 가 없으면 이번 달(한국 시간)로 응답한다", async () => {
  resetState();
  const session = makeSession({ memberId: PARK.id });
  const res = await getMonthlyRanking({ session });
  assert.equal(res.status, 200);
  const expected = currentKstMonth();
  assert.equal(res.body.monthKey, expected);
  assert.equal(res.body.currentMonthKey, expected);
  assert.equal(res.body.prevMonth, lib.shiftMonth(expected, -1));
  assert.equal(res.body.nextMonth, lib.shiftMonth(expected, 1));
});

test("GET monthly-ranking — 승인 크루원 200: 응답 형태 · 12월 숫자 · 무거운 헤더 데이터 없음", async () => {
  resetState();
  const session = makeSession({ memberId: PARK.id });
  const res = await getMonthlyRanking({ month: "2026-12", session });
  assert.equal(res.status, 200);
  const body = res.body;
  assert.equal(body.ok, true);
  assert.equal(body.canEditRankingPrize, false);

  // 응답 형태 — 월간 랭킹에 필요한 것만
  for (const key of ["monthKey", "prevMonth", "nextMonth", "currentMonthKey", "ranked", "attendanceRanking", "rankingPrizes", "rouletteEnabled"]) {
    assert.ok(Object.hasOwn(body, key), `${key} 가 응답에 있어야 한다`);
  }
  for (const heavy of ["directory", "hero", "crewBadges", "crewBadgeStats", "captainNotice", "members", "pendingRequests"]) {
    assert.equal(body[heavy], undefined, `${heavy} 같은 크루방 상단 데이터는 응답에 없어야 한다`);
  }
  assert.equal(body.monthKey, "2026-12");
  assert.equal(body.prevMonth, "2026-11");
  assert.equal(body.nextMonth, "2027-01");
  assert.equal(body.currentMonthKey, currentKstMonth());

  // 마일리지 랭킹: 박희원 120.9km(2회·출석 2회·가민) → 김유나 50km(1회·출석 1회) → 최석진 0
  assert.deepEqual(
    body.ranked.map((m) => [m.id, m.monthlyKm, m.runCount, m.attendanceCount, m.garminConnected]),
    [
      [PARK.id, 120.9, 2, 2, true],
      [KIM.id, 50, 1, 1, false],
      [CHOI.id, 0, 0, 0, false],
    ],
  );
  assert.equal(body.ranked[0].avatarUrl, "https://example.com/park.png");
  assert.equal(body.ranked[1].crewRole, "owner");

  // 출석 랭킹: 박희원 2회 1위 · 김유나 1회 2위
  assert.deepEqual(
    body.attendanceRanking.map((e) => [e.member.id, e.rank, e.attendanceCount]),
    [
      [PARK.id, 1, 2],
      [KIM.id, 2, 1],
    ],
  );

  // 이달의 상품 · 룰렛 설정(crew_site_settings)
  assert.deepEqual(body.rankingPrizes, {
    mileage: "1등 스타벅스 아메리카노 2잔",
    attendance: "월 8회 출석 러닝 양말",
  });
  assert.deepEqual(body.rouletteEnabled, { mileage: false, attendance: true });

  // JSON 직렬화 가능한 순수 데이터
  assert.deepEqual(JSON.parse(JSON.stringify(body)), body);
});

test("GET monthly-ranking — 달마다 다른 데이터(2026-11): 그 달 기록만 집계한다", async () => {
  resetState();
  const session = makeSession({ memberId: PARK.id });
  const res = await getMonthlyRanking({ month: "2026-11", session });
  assert.equal(res.status, 200);
  assert.equal(res.body.monthKey, "2026-11");
  assert.equal(res.body.prevMonth, "2026-10");
  assert.equal(res.body.nextMonth, "2026-12");
  // 11월: 박희원 30km 1회 출석 1회 · 김유나 0km 0회 출석 2회
  assert.deepEqual(
    res.body.ranked.map((m) => [m.id, m.monthlyKm, m.runCount, m.attendanceCount]),
    [
      [PARK.id, 30, 1, 1],
      [KIM.id, 0, 0, 2],
      [CHOI.id, 0, 0, 0],
    ],
  );
  assert.deepEqual(
    res.body.attendanceRanking.map((e) => [e.member.id, e.rank, e.attendanceCount]),
    [
      [KIM.id, 1, 2],
      [PARK.id, 2, 1],
    ],
  );
});

test("GET monthly-ranking — 응답이 공용 로더 계산 결과(buildCrewMonthlyRankingPayload)와 100% 같다", async () => {
  resetState();
  const session = makeSession({ memberId: PARK.id });
  const res = await getMonthlyRanking({ month: "2026-12", session });
  const expected = lib.buildCrewMonthlyRankingPayload({
    crewId: CREW_A,
    monthKey: "2026-12",
    currentMonthKey: currentKstMonth(),
    members: [
      { id: PARK.id, name: PARK.name, avatarUrl: "https://example.com/park.png", avatarFrame: frameOf(null), crewRole: "member" },
      { id: KIM.id, name: KIM.name, avatarUrl: null, avatarFrame: frameOf(null), crewRole: "owner" },
      { id: CHOI.id, name: CHOI.name, avatarUrl: null, avatarFrame: frameOf(null), crewRole: "member" },
    ],
    mileageLogs: [
      { member_id: PARK.id, distance_km: 100.9, activity_date: "2026-12-03" },
      { member_id: PARK.id, distance_km: 20, activity_date: "2026-12-20" },
      { member_id: KIM.id, distance_km: 50.04, activity_date: "2026-12-12" },
    ],
    attendanceRecords: [
      { crew_id: CREW_A, member_id: PARK.id, status: "attended", attended_date: "2026-12-03" },
      { crew_id: CREW_A, member_id: PARK.id, status: "attended", attended_date: "2026-12-10" },
      { crew_id: CREW_A, member_id: KIM.id, status: "attended", attended_date: "2026-12-05" },
    ],
    garminMemberIds: [PARK.id],
    rankingPrizes: { mileage: "1등 스타벅스 아메리카노 2잔", attendance: "월 8회 출석 러닝 양말" },
    rouletteEnabled: { mileage: false, attendance: true },
  });
  const { ok, canEditRankingPrize, ...payload } = res.body;
  assert.equal(ok, true);
  assert.equal(canEditRankingPrize, false);
  assert.deepEqual(payload, expected);
});

test("GET monthly-ranking — 크루장·운영진·플랫폼 총관리자는 canEditRankingPrize=true", async () => {
  resetState();
  const owner = await getMonthlyRanking({ month: "2026-12", session: makeSession({ memberId: KIM.id, crewRole: "owner" }) });
  assert.equal(owner.status, 200);
  assert.equal(owner.body.canEditRankingPrize, true);

  const manager = await getMonthlyRanking({ month: "2026-12", session: makeSession({ memberId: KIM.id, crewRole: "manager" }) });
  assert.equal(manager.status, 200);
  assert.equal(manager.body.canEditRankingPrize, true);

  const admin = await getMonthlyRanking({
    month: "2026-12",
    session: makeSession({ memberId: ADMIN.id, crewRole: "member", platformRole: "admin" }),
  });
  assert.equal(admin.status, 200);
  assert.equal(admin.body.canEditRankingPrize, true);
});

test("GET monthly-ranking — 상품·룰렛 설정이 없는 크루는 빈 상품(null) · 기본 룰렛 설정을 돌려준다", async () => {
  resetState();
  globalThis.__monthlyRankingState.tables.crew_site_settings = [];
  const res = await getMonthlyRanking({ month: "2026-12", session: makeSession({ memberId: PARK.id }) });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.rankingPrizes, { mileage: null, attendance: null });
  // DEFAULT_ROULETTE_CONFIG: 룰렛 추첨 사용 기본 ON
  assert.deepEqual(res.body.rouletteEnabled, { mileage: true, attendance: true });
});

/* -------------------------------------------------------------------------- */
/*  3. UI 소스 검증                                                             */
/* -------------------------------------------------------------------------- */

const panelSource = readFileSync(path.join(root, "components/crew-monthly-ranking-panel.tsx"), "utf8");
const roomPageSource = readFileSync(path.join(root, "app/(site)/crews/[id]/(tabs)/room/page.tsx"), "utf8");
const cardsSource = readFileSync(path.join(root, "components/crew-ranking-cards.tsx"), "utf8");
const messagesSource = readFileSync(path.join(root, "lib/i18n/messages.ts"), "utf8");

test("UI — 패널은 전체 페이지 이동(Link) 없이 전용 API 로만 달을 바꾼다", () => {
  assert.ok(panelSource.startsWith('"use client";'), "패널은 클라이언트 컴포넌트");
  assert.ok(!panelSource.includes('from "next/link"'), "◀ ▶ 에 next/link 를 쓰지 않는다");
  assert.ok(!panelSource.includes("<Link"), "페이지 이동 링크가 없어야 한다 (SSR 재로딩 없음)");
  assert.ok(panelSource.includes("fetchCrewMonthlyRankingPayload"), "전용 API 호출 헬퍼를 쓴다");
  assert.ok(panelSource.includes("window.history.replaceState"), "주소창 ?tab=ranking&month= 만 replaceState 로 동기화");
  assert.ok(panelSource.includes("?tab=ranking&month="));
  // 기존 data-testid 유지
  for (const id of [
    "crew-monthly-ranking",
    "ranking-month-picker",
    "ranking-month-prev",
    "ranking-month-next",
    "ranking-month-label",
  ]) {
    assert.ok(panelSource.includes(`data-testid="${id}"`), `${id} 유지`);
  }
  // 기존 카드·캐러셀·상품 바 재사용 + 달에 맞춘 링크
  assert.ok(panelSource.includes("<RankingCarousel"));
  assert.ok(panelSource.includes("<MileageRankingCard"));
  assert.ok(panelSource.includes("<AttendanceRankingCard"));
  assert.ok(panelSource.includes("<RankingPrizeRow"));
  assert.ok(panelSource.includes("/crews/${crewId}/roulette?mode=month&period=${display.monthKey}&kind=mileage"));
  assert.ok(panelSource.includes("/crews/${crewId}/roulette?mode=month&period=${display.monthKey}&kind=attendance"));
  assert.ok(panelSource.includes("canEditRankingPrize"));
  // 카드 컴포넌트는 클라이언트에서 안전하게 렌더돼야 한다
  assert.ok(cardsSource.startsWith('"use client";'));
});

test("UI — 낙관적 전환(라벨 즉시·opacity-60+스피너) · 캐시 · 프리페치 · 레이스 방지(seq/abort)", () => {
  assert.ok(panelSource.includes("createCrewMonthlyRankingCache"), "달별 인메모리 캐시");
  assert.ok(panelSource.includes("monthlyRankingNeighborMonths"), "이웃 달 프리페치 대상");
  assert.ok(panelSource.includes("void loadMonth(target).catch(() => undefined)"), "백그라운드 프리페치");
  assert.ok(panelSource.includes('loading ? "opacity-60" : "opacity-100"'), "전환 중 카드 영역 흐림");
  assert.ok(panelSource.includes("animate-spin"), "작은 스피너");
  assert.ok(panelSource.includes("aria-busy={loading}"));
  assert.ok(panelSource.includes("{monthLabel(selectionMonth, locale)}"), "누르는 즉시 달 라벨 갱신");
  assert.ok(panelSource.includes("seqRef.current += 1"), "최신 요청 번호");
  assert.ok(panelSource.includes("if (seq !== seqRef.current) return;"), "늦게 온 응답 무시");
  assert.ok(panelSource.includes("new AbortController()"), "요청 abort");
  assert.ok(panelSource.includes("controller.abort()"), "언마운트 시 정리");
  assert.ok(panelSource.includes("inflightRef"), "프리페치·클릭 중복 요청 합치기");
  // 실패하면 직전 달로 되돌리고 안내
  assert.ok(panelSource.includes("setError(rp.rankingLoadError)"));
  assert.ok(panelSource.includes("data-testid=\"ranking-month-error\""));
});

test("UI — room/page.tsx 는 SSR 첫 화면을 initial 로 넘기고, 무거운 랭킹 계산·◀▶ 링크는 제거됐다", () => {
  assert.ok(roomPageSource.includes("<CrewMonthlyRankingPanel"));
  assert.ok(roomPageSource.includes("loadCrewMonthlyRanking({ crewId: crew.id, monthKey, currentMonthKey, membersList })"));
  assert.ok(roomPageSource.includes("initial={rankingInitial}"));
  assert.ok(roomPageSource.includes("canEditRankingPrize={canEditRankingPrize}"));
  for (const removed of ["RankingCarousel", "RankingPrizeRow", "MileageRankingCard", "AttendanceRankingCard", "ranking-month-prev", "ranking-month-next", "?tab=ranking&month="]) {
    assert.ok(!roomPageSource.includes(removed), `${removed} 는 room/page.tsx 에 남아 있지 않는다`);
  }
  // 상단 큰 크루 카드는 그대로, 카드 바로 아래 공개 캘린더 공지 바(renderCaptainNotice)는 2027-01-02 제거됐다
  assert.ok(roomPageSource.includes("<RoomUnifiedHeader"));
  assert.ok(!roomPageSource.includes("renderCaptainNotice"));
});

test("i18n — 랭킹 전환 오류 문구 KO/EN 이 모두 있다", () => {
  assert.ok(messagesSource.includes('rankingLoadError: "랭킹을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요."'));
  assert.ok(messagesSource.includes('rankingLoadError: "Couldn\'t load the ranking. Please try again in a moment."'));
});
