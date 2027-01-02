/**
 * Supabase Egress·Log 최적화(1단계) 단위 테스트
 *   · 아바타 경량 프록시 경로·보유 캐시(TTL·invalidate·오류 비캐시)
 *   · select 컬럼 축소 상수(avatar_url·raw_payload 제외)
 *   · crew_site_settings 60초 TTL 캐시(invalidate·오류 비캐시)
 *   · 폴링 주기 완화(알림벨·AutoRefresh·공개 캘린더 180초) 및 소스 회귀 검사
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mockUrl = (name) => new URL(`./__mocks__/${name}.mjs`, import.meta.url).href;

const MOCKS = { supabase: mockUrl("supabase") };
const MOCK_SOURCES = {
  [MOCKS.supabase]: `
export function isDbConfigured() { return globalThis.__egressOptState.configured !== false; }
export function getDb() { return globalThis.__egressOptState.db; }
`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.values(MOCKS).includes(specifier)) return { url: specifier, shortCircuit: true };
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
    for (const [mockHref, source] of Object.entries(MOCK_SOURCES)) {
      if (url === mockHref) return { format: "module", source, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const SOURCE = (rel) => readFileSync(path.join(root, rel), "utf8");

/* -------------------------------------------------------------------------- */
/*  가짜 Supabase DB — select 체인만                                       */
/* -------------------------------------------------------------------------- */

function makeFakeDb(state) {
  function run(q) {
    state.queries.push({ table: q.table, filters: q.filters.map((f) => ({ ...f })) });
    if (state.failNext) {
      const fail = state.failNext;
      state.failNext = false;
      return { data: null, error: { code: "XX000", message: fail } };
    }
    const rows = (state.tables[q.table] ?? []).map((r) => ({ ...r }));
    const matched = rows.filter((row) =>
      q.filters.every(({ op, col, val }) => {
        const v = row[col];
        if (op === "in") return Array.isArray(val) && val.includes(v);
        if (op === "eq") return v === val;
        if (op === "is") return v === val;
        if (op === "not_is") return val === null ? v != null : v !== val;
        if (op === "neq") return v !== val;
        if (op === "not_eq") return v !== val;
        return true;
      }),
    );
    if (q.single === "maybe" || q.single === "single") return { data: matched[0] ?? null, error: null };
    return { data: matched, error: null };
  }
  function builder(table) {
    const q = { table, filters: [], single: null };
    const b = {
      select() {
        return b;
      },
      eq(col, val) {
        q.filters.push({ op: "eq", col, val });
        return b;
      },
      in(col, vals) {
        q.filters.push({ op: "in", col, val: vals });
        return b;
      },
      not(col, op, val) {
        q.filters.push({ op: op === "is" ? "not_is" : `not_${op}`, col, val });
        return b;
      },
      neq(col, val) {
        q.filters.push({ op: "neq", col, val });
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

function setupState(tables = {}) {
  const state = { configured: true, tables, queries: [], failNext: false, db: null };
  state.db = makeFakeDb(state);
  globalThis.__egressOptState = state;
  return state;
}

const avatarProxy = await import("../lib/avatar-proxy.ts");
const avatarServer = await import("../lib/avatar-proxy-server.ts");
const siteSettings = await import("../lib/crew-site-settings.ts");
const queryColumns = await import("../lib/query-columns.ts");

/* -------------------------------------------------------------------------- */
/*  1. 아바타 경량 프록시 — 순수 헬퍼                                        */
/* -------------------------------------------------------------------------- */

test("아바타 프록시 경로 · 버전 · 유효값 판별", () => {
  const v = avatarProxy.avatarVersion("2026-12-31T15:00:00.000Z");
  assert.equal(v, String(Date.parse("2026-12-31T15:00:00.000Z")));
  assert.equal(avatarProxy.memberAvatarProxyPath("m-1", "2026-12-31T15:00:00.000Z"), `/api/avatar/member/m-1?v=${v}`);
  assert.equal(avatarProxy.crewAvatarProxyPath("c-1"), "/api/avatar/crew/c-1");
  assert.equal(avatarProxy.avatarVersion(null), "");
  assert.equal(avatarProxy.isAvatarProxyPath("/api/avatar/member/m-1?v=1"), true);
  assert.equal(avatarProxy.isAvatarProxyPath("data:image/jpeg;base64,abc"), false);
  assert.equal(avatarProxy.isAvatarProxyPath(null), false);
  assert.equal(avatarProxy.hasUsableAvatar("data:image/png;base64,AAAA"), true);
  assert.equal(avatarProxy.hasUsableAvatar("https://example.com/a.png"), true);
  assert.equal(avatarProxy.hasUsableAvatar(""), false);
  assert.equal(avatarProxy.hasUsableAvatar("   "), false);
  assert.equal(avatarProxy.hasUsableAvatar(null), false);
  assert.equal(avatarProxy.hasUsableAvatar("javascript:alert(1)"), false);
});

/* -------------------------------------------------------------------------- */
/*  2. select 컬럼 축소 상수                                                 */
/* -------------------------------------------------------------------------- */

test("크루·회원·기록 컬럼 상수 — 무거운 컬럼(avatar_url·raw_payload) 제외", () => {
  const crewCols = queryColumns.CREW_PUBLIC_COLUMNS.split(",").map((s) => s.trim());
  assert.ok(!crewCols.includes("avatar_url"), "crews.avatar_url 제외");
  for (const col of ["id", "name", "color", "cover_image_url", "updated_at", "monthly_target_km", "room_tab_order", "card_customization"]) {
    assert.ok(crewCols.includes(col), `crews.${col} 포함`);
  }

  const sessionCols = queryColumns.MEMBER_SESSION_COLUMNS.split(",").map((s) => s.trim());
  assert.ok(!sessionCols.includes("avatar_url"), "crew_members.avatar_url 제외");
  assert.ok(!sessionCols.includes("session_token"), "세션 토큰 컬럼 제외");
  assert.ok(sessionCols.includes("password_hash"), "계정 상태 판정용 password_hash 유지");

  const publicCols = queryColumns.MEMBER_PUBLIC_COLUMNS.split(",").map((s) => s.trim());
  assert.ok(!publicCols.includes("avatar_url"));
  assert.ok(!publicCols.includes("password_hash"));
  assert.ok(!publicCols.includes("session_token"));
  assert.ok(publicCols.includes("card_customization"));

  const logCols = queryColumns.MILEAGE_LOG_LIST_COLUMNS.split(",").map((s) => s.trim());
  assert.ok(!logCols.includes("raw_payload"));
  assert.ok(logCols.includes("distance_km"));
  assert.ok(Object.isFrozen(queryColumns) === false);
});

/* -------------------------------------------------------------------------- */
/*  3. 아바타 보유 캐시 — 1회 조회 후 TTL 재사용 · invalidate · 오류 비캐시   */
/* -------------------------------------------------------------------------- */

test("아바타 보유 캐시 — 한 번만 조회하고 TTL 동안 재사용, invalidate 시 즉시 재조회", async () => {
  const state = setupState({
    crew_members: [
      { id: "m1", avatar_url: "data:image/jpeg;base64,AAAA", updated_at: "2026-12-31T00:00:00.000Z" },
      { id: "m2", avatar_url: null, updated_at: "2026-12-31T00:00:00.000Z" },
      { id: "m3", avatar_url: "https://example.com/a.png", updated_at: "2026-12-31T01:00:00.000Z" },
    ],
    crews: [{ id: "c1", avatar_url: "data:image/png;base64,BBBB", updated_at: "2026-12-30T00:00:00.000Z" }],
  });
  avatarServer.invalidateAvatarPresence();

  const first = await avatarServer.resolveMemberAvatarUrls(["m1", "m2", "m3"]);
  assert.equal(state.queries.length, 1);
  assert.match(first.get("m1"), /^\/api\/avatar\/member\/m1\?v=\d+$/);
  assert.equal(first.get("m2"), null);
  assert.match(first.get("m3"), /^\/api\/avatar\/member\/m3\?v=\d+$/);

  const second = await avatarServer.resolveMemberAvatarUrls(["m1", "m2", "m3"]);
  assert.equal(state.queries.length, 1, "캐시 적중 — 추가 DB 조회 없음");
  assert.equal(second.get("m1"), first.get("m1"));

  avatarServer.invalidateAvatarPresence("member", "m1");
  const third = await avatarServer.resolveMemberAvatarUrls(["m1", "m2", "m3"]);
  assert.equal(state.queries.length, 2, "무효화한 id 는 다시 조회");
  assert.equal(third.get("m1"), first.get("m1"));

  const crews = await avatarServer.resolveCrewAvatarUrls(["c1", "c2"]);
  assert.equal(crews.get("c1")?.startsWith("/api/avatar/crew/c1?v="), true);
  assert.equal(crews.get("c2"), null);
  // crews 테이블 조회는 1회만 — 필터에 avatar_url is not null / '' 가 포함된다
  const crewQuery = state.queries.at(-1);
  assert.equal(crewQuery.table, "crews");
  assert.ok(crewQuery.filters.some((f) => f.op === "not_is" && f.col === "avatar_url" && f.val === null));
  assert.ok(crewQuery.filters.some((f) => f.op === "neq" && f.col === "avatar_url" && f.val === ""));
});

test("아바타 보유 캐시 — 행 매핑(withMemberAvatarProxy / withCrewAvatarProxyOne)", async () => {
  setupState({
    crew_members: [{ id: "m1", name: "김러너", avatar_url: "data:image/jpeg;base64,AAAA", updated_at: "2026-12-31T00:00:00.000Z" }],
    crews: [{ id: "c1", name: "크루", avatar_url: "data:image/png;base64,BBBB", updated_at: "2026-12-31T00:00:00.000Z" }],
  });
  avatarServer.invalidateAvatarPresence();
  const rows = await avatarServer.withMemberAvatarProxy([{ id: "m1", name: "김러너" }, { id: "m9", name: "무아바타" }]);
  assert.match(rows[0].avatar_url, /^\/api\/avatar\/member\/m1\?v=/);
  assert.equal(rows[1].avatar_url, null);
  const crew = await avatarServer.withCrewAvatarProxyOne({ id: "c1", name: "크루" });
  assert.match(crew.avatar_url, /^\/api\/avatar\/crew\/c1\?v=/);
});

test("아바타 보유 캐시 — DB 오류는 캐시하지 않고 다음 요청에서 재시도", async () => {
  const state = setupState({
    crew_members: [{ id: "m1", avatar_url: "data:image/jpeg;base64,AAAA", updated_at: "2026-12-31T00:00:00.000Z" }],
  });
  avatarServer.invalidateAvatarPresence();
  state.failNext = "temporary";
  const failed = await avatarServer.resolveMemberAvatarUrls(["m1"]);
  assert.equal(failed.get("m1"), null);
  const ok = await avatarServer.resolveMemberAvatarUrls(["m1"]);
  assert.match(ok.get("m1"), /^\/api\/avatar\/member\/m1\?v=/);
  assert.equal(state.queries.length, 2, "오류 결과는 캐시되지 않아 다시 조회");
});

/* -------------------------------------------------------------------------- */
/*  4. crew_site_settings 60초 TTL 캐시                                      */
/* -------------------------------------------------------------------------- */

test("crew_site_settings 캐시 — 1회 조회 후 재사용 · invalidate · 오류 비캐시", async () => {
  const state = setupState({
    crew_site_settings: [{ key: "k1", value: { enabled: true }, updated_at: "2026-12-31T00:00:00.000Z" }],
  });
  siteSettings.clearCrewSiteSettingCacheForTest();

  const a = await siteSettings.readCrewSiteSetting("k1");
  assert.equal(a.ok, true);
  assert.deepEqual(a.value, { enabled: true });
  assert.equal(state.queries.length, 1);

  const b = await siteSettings.readCrewSiteSetting("k1");
  assert.equal(b.ok, true);
  assert.equal(state.queries.length, 1, "TTL 캐시 적중 — DB 조회 없음");

  siteSettings.invalidateCrewSiteSetting("k1");
  await siteSettings.readCrewSiteSetting("k1");
  assert.equal(state.queries.length, 2, "저장 후 invalidate → 다시 조회");

  state.failNext = "boom";
  siteSettings.invalidateCrewSiteSetting("k1");
  const failed = await siteSettings.readCrewSiteSetting("k1");
  assert.equal(failed.ok, false);
  const recovered = await siteSettings.readCrewSiteSetting("k1");
  assert.equal(recovered.ok, true);
  assert.equal(state.queries.length, 4, "오류 결과는 캐시되지 않는다");

  // 설정이 없는 key(null)도 캐시해 빈 테이블 반복 조회를 막는다
  const before = state.queries.length;
  const missing1 = await siteSettings.readCrewSiteSetting("missing-key");
  const missing2 = await siteSettings.readCrewSiteSetting("missing-key");
  assert.equal(missing1.ok, true);
  assert.equal(missing1.value, null);
  assert.equal(missing2.value, null);
  assert.equal(state.queries.length, before + 1);
});

/* -------------------------------------------------------------------------- */
/*  5. 폴링 완화 · 적용 지점 소스 회귀 검사                                   */
/* -------------------------------------------------------------------------- */

test("폴링 주기 — 알림벨 180초 · 미읽음 count 전용 라우트 · 탭 복귀 시 1회 갱신", () => {
  const bell = SOURCE("components/notification-bell.tsx");
  assert.ok(bell.includes("180_000"), "알림벨 폴링 180초");
  assert.ok(bell.includes("/api/notifications/unread"), "주기 동기화는 미읽음 count 전용 라우트");
  assert.ok(bell.includes('document.addEventListener("visibilitychange", sync)'), "탭 복귀 시 갱신");
  assert.ok(!bell.includes("}, 60_000);\n    const onFocus"), "기존 60초 주기 제거");
  const unread = SOURCE("app/api/notifications/unread/route.ts");
  assert.ok(unread.includes("getUnreadNotificationCount"));
  assert.ok(!unread.includes("listNotifications"), "목록·아바타를 읽지 않는다");
});

test("폴링 주기 — AutoRefresh 기본 180초 · 공개 캘린더 180초", () => {
  const auto = SOURCE("components/auto-refresh.tsx");
  assert.ok(auto.includes("AUTO_REFRESH_DEFAULT_MS = 180_000"));
  assert.ok(auto.includes("document.visibilityState === \"visible\""), "탭이 숨겨지면 건너뛴다");
  const challenge = SOURCE("components/crew-challenge-board.tsx");
  assert.ok(!challenge.includes("<AutoRefresh intervalMs={30000} />"));
  const cal = SOURCE("components/public-calendar-rsvp.tsx");
  assert.ok(cal.includes("180_000"));
  assert.ok(!cal.includes("}, 60_000);"));
});

test("getSession · 멤버십 · 크루 조회 — avatar_url/별표 조회 제거 + React cache", () => {
  const auth = SOURCE("lib/auth.ts");
  assert.ok(auth.includes("export const getSession = cache("), "요청 단위 cache()");
  assert.ok(auth.includes("MEMBER_SESSION_COLUMNS"), "회원 컬럼 축소");
  assert.ok(auth.includes("CREW_PUBLIC_COLUMNS"), "크루 컬럼 축소");
  assert.ok(!auth.includes('select("*, crews!crew_members_crew_id_fkey(*)")'));
  assert.ok(!auth.includes('crew_members(*, crews!crew_members_crew_id_fkey(*))'));
  assert.ok(!auth.includes('.from("crews").select("*")'));

  const memberships = SOURCE("lib/crew-memberships.ts");
  assert.ok(memberships.includes("crew:crews(${CREW_PUBLIC_COLUMNS})"));
  assert.ok(!memberships.includes('select("*, crew:crews(*)")'));
  assert.ok(!memberships.includes('.from("crew_members")\n      .select("*")'));
  assert.ok(memberships.includes("cache(loadMembershipsWithCrew)"));
  assert.ok(memberships.includes("cache(loadCrewApprovedMembers)"));
  assert.ok(memberships.includes("cache(loadMemberCrewCount)"));

  const dir = SOURCE("lib/crew-directory.ts");
  assert.ok(dir.includes('db.from("crews").select(CREW_PUBLIC_COLUMNS)'));
  assert.ok(!dir.includes('select("id, crew_id, pb_full, name, avatar_url, crew_role, card_customization")'));
});

test("raw_payload — 목록·뱃지 조회에서 제외하고 시작 시각 JSON 필드만 읽는다", () => {
  const badges = SOURCE("lib/badges-server.ts");
  assert.ok(badges.includes("raw_payload->startTimeLocal"));
  assert.ok(!badges.includes('mileage_counted, raw_payload"'));
  const hero = SOURCE("lib/room-hero.ts");
  assert.ok(hero.includes("raw_payload->startTimeLocal"));
  assert.ok(!hero.includes('mileage_counted, raw_payload"'));
});

test("crew_site_settings 캐시 — 공유 캘린더 · 정기런 · 랭킹 상품 · 보강 설정 저장 시 invalidate", () => {
  const cal = SOURCE("lib/crew-calendar-share.ts");
  assert.ok(cal.includes("readCrewSiteSetting("));
  assert.ok(cal.includes("invalidateCrewSiteSetting("));
  assert.ok(cal.includes("crew:crews(${CREW_PUBLIC_COLUMNS})"));
  const regular = SOURCE("lib/crew-regular-run-server.ts");
  assert.ok(regular.includes("readCrewSiteSetting("));
  assert.ok(regular.includes("invalidateCrewSiteSetting("));
  const prizes = SOURCE("lib/ranking-prizes-server.ts");
  assert.ok(prizes.includes("readCrewSiteSetting("));
  assert.ok(prizes.includes("invalidateCrewSiteSetting("));
  const vis = SOURCE("lib/strength-visibility-server.ts");
  assert.ok(vis.includes("readCrewSiteSetting("));
  assert.ok(vis.includes("invalidateCrewSiteSetting("));
});

test("아바타 프록시 라우트 — 공개 캐시 헤더 · member/crew · data URL 디코딩", () => {
  const route = SOURCE("app/api/avatar/[kind]/[id]/route.ts");
  assert.ok(route.includes("export async function GET"));
  assert.ok(route.includes("export const dynamic = \"force-dynamic\""));
  assert.ok(route.includes("max-age=86400"));
  assert.ok(route.includes("data:image"));
  assert.ok(route.includes('rawKind !== "member" && rawKind !== "crew"'));
});
