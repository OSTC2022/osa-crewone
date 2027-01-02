/**
 * 무소속 회원(대항전 대표 크루 없음) 개인 러닝 기록 허용 단위 테스트
 *   실행: node --test scripts/crewless-records.test.mjs   (booster-crew 폴더에서)
 *
 *  · .FIT/.GPX 파일 업로드(importActivityFilesForMember) — 무소속도 crew_id NULL 개인 기록으로 저장
 *      · 같은 파일 재업로드 중복 차단 · 파일 해시·검증 필드 유지
 *      · 크루 소속 회원은 기존처럼 대표 크루(crew_id)에 저장 + 시즌 룰(season_id·season_counted_km) 유지
 *  · 원스텝 가민 자동 동기화(applyOneStepGarminImport / importOneStepGarminForCrewMember)
 *      · 무소속도 crew_id NULL·season_id NULL 로 적재 · 크루 소속 회원은 기존과 동일
 *  · 크루 집계 격리 — simpleMileageCrewIds: crew_id NULL(무소속 개인 기록)은 어느 크루에도 귀속되지 않는다
 *  · /me · 수동 기록 API · 가민 라우트 · SQL 마이그레이션 071 소스 검증
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(path.join(root, rel), "utf8");

const MOCK_MEMBERSHIPS = "crewless-mock:memberships";
const MOCK_DATA = "crewless-mock:data";
const MOCK_SOURCES = {
  [MOCK_MEMBERSHIPS]: `
export async function getCompetitionMembership(memberId) {
  return globalThis.__crewlessCtx?.competition?.[memberId] ?? null;
}
`,
  [MOCK_DATA]: `
export async function findActiveSeasonForDate() {
  return globalThis.__crewlessCtx?.season ?? null;
}
export async function getSeasonEntry(seasonId, crewId) {
  return (globalThis.__crewlessCtx?.entries ?? []).find((e) => e.season_id === seasonId && e.crew_id === crewId) ?? null;
}
`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/crew-memberships") return { url: MOCK_MEMBERSHIPS, shortCircuit: true };
    if (specifier === "@/lib/data") return { url: MOCK_DATA, shortCircuit: true };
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

const { parseActivityFile } = await import("../lib/activity-file-parser.ts");
const activityImport = await import("../lib/activity-import.ts");
const garminImport = await import("../lib/garmin-onestep-import.ts");
const { simpleMileageCrewIds, simpleMileageCrewFilter } = await import("../lib/crew-mileage-scope.ts");

/* ── 메모리 가짜 Supabase ───────────────────────────────────── */

function createFakeDb(seed = {}) {
  const tables = {};
  for (const [k, rows] of Object.entries(seed)) tables[k] = rows.map((r) => structuredClone(r));
  let idSeq = 0;

  function run(q) {
    const rows = tables[q.table] ?? (tables[q.table] = []);
    const match = (row) =>
      q.filters.every(({ col, op, val }) => {
        if (op === "eq") return row[col] === val;
        if (op === "in") return val.includes(row[col]);
        if (op === "gte") return String(row[col]) >= String(val);
        if (op === "lte") return String(row[col]) <= String(val);
        if (op === "not_is") return val === null ? row[col] != null : row[col] !== val;
        return true;
      });
    if (q.op === "insert") {
      const inserted = { id: q.row.id ?? `row-${++idSeq}`, ...structuredClone(q.row) };
      rows.push(inserted);
      return { data: [{ id: inserted.id }], error: null };
    }
    let out = rows.filter(match).map((row) => structuredClone(row));
    if (q.limit != null) out = out.slice(0, q.limit);
    if (q.single === "maybe") return { data: out[0] ?? null, error: null };
    if (q.single === "single") return { data: out[0] ?? null, error: out[0] ? null : { message: "not found" } };
    return { data: out, error: null };
  }

  function builder(table) {
    const q = { table, op: "select", filters: [], single: null, limit: null, row: null };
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
      order() {
        return b;
      },
      limit(n) {
        q.limit = n;
        return b;
      },
      insert(row) {
        q.op = "insert";
        q.row = row;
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

  return { db: { from: (table) => builder(table) }, tables };
}

/* ── 픽스처 ─────────────────────────────────────────────────── */

const MEMBER_SOLO = "11111111-1111-4111-8111-111111111111";
const MEMBER_CREW = "22222222-2222-4222-8222-222222222222";
const CREW_A = "aaaaaaaa-1111-4111-8111-111111111111";
const SEASON_A = "ssssssss-1111-4111-8111-111111111111";

function buildGpx() {
  const start = Date.UTC(2027, 0, 1, 0, 0, 0); // KST 2027-01-01 09:00
  const pts = [];
  for (let i = 0; i < 120; i += 1) {
    pts.push(
      `<trkpt lat="37.198650" lon="${(127.09833 + i * 0.00045).toFixed(6)}"><ele>${(50 + i * 0.1).toFixed(1)}</ele><time>${new Date(start + i * 5000).toISOString()}</time></trkpt>`,
    );
  }
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="unit-test"><trk><name>Morning Run</name><type>running</type><trkseg>${pts.join("")}</trkseg></trk></gpx>`;
}

function makeEntry({ fileName = "solo_run.gpx", fileHash = "a".repeat(64), bytes } = {}) {
  const raw = bytes ?? new TextEncoder().encode(buildGpx());
  const parsed = parseActivityFile({ fileName, bytes: raw });
  assert.equal(parsed.ok, true, "GPX 픽스처는 파싱되어야 한다");
  return { fileName, fileHash, activity: parsed.activity };
}

/* ── 1. .FIT/.GPX 업로드 — 무소속도 개인 기록으로 저장 ───────── */

test(".GPX 업로드: 무소속 회원(대표 크루 없음)도 crew_id NULL 개인 기록으로 저장된다", async () => {
  globalThis.__crewlessCtx = { competition: {}, season: null, entries: [] };
  const { db, tables } = createFakeDb({ crew_mileage_logs: [] });
  const entry = makeEntry();
  const outcome = await activityImport.importActivityFilesForMember({
    db,
    memberId: MEMBER_SOLO,
    entries: [entry],
    now: new Date("2027-01-02T01:00:00Z"),
  });
  assert.equal(outcome.summary.success, 1, JSON.stringify(outcome.results));
  assert.equal(outcome.summary.failed, 0);
  const row = tables.crew_mileage_logs[0];
  assert.equal(row.crew_id, null, "무소속 기록은 crew_id NULL");
  assert.equal(row.team_id, null);
  assert.equal(row.season_id, null);
  assert.equal(row.season_counted_km, null, "시즌 점수 없음");
  assert.equal(row.member_id, MEMBER_SOLO);
  assert.equal(row.source, "file_upload");
  assert.equal(row.verification_status, "file_verified");
  assert.equal(row.mileage_counted, true);
  assert.equal(row.external_id, `file:${MEMBER_SOLO}:${entry.fileHash}`);
  assert.ok(row.distance_km > 0 && row.duration_seconds > 0);
  assert.equal(row.raw_payload.fileImport.fileHash, undefined, "raw_payload 에는 sha256 키로 저장");
  assert.equal(row.raw_payload.fileImport.sha256, entry.fileHash);
});

test(".GPX 업로드: 무소속도 같은 파일 재업로드는 중복으로 건너뛴다 (검증 유지)", async () => {
  globalThis.__crewlessCtx = { competition: {}, season: null, entries: [] };
  const { db, tables } = createFakeDb({ crew_mileage_logs: [] });
  const entry = makeEntry();
  const first = await activityImport.importActivityFilesForMember({
    db,
    memberId: MEMBER_SOLO,
    entries: [entry],
    now: new Date("2027-01-02T01:00:00Z"),
  });
  assert.equal(first.summary.success, 1);
  const second = await activityImport.importActivityFilesForMember({
    db,
    memberId: MEMBER_SOLO,
    entries: [entry],
    now: new Date("2027-01-02T01:05:00Z"),
  });
  assert.equal(second.summary.success, 0);
  assert.equal(second.summary.duplicate, 1);
  assert.match(second.results[0].reason, /이미/);
  assert.equal(tables.crew_mileage_logs.length, 1, "중복 저장 0건");
});

test(".GPX 업로드: 크루 소속 회원은 기존처럼 대표 크루에 저장 + 시즌 룰 점수가 붙는다 (무회귀)", async () => {
  globalThis.__crewlessCtx = {
    competition: { [MEMBER_CREW]: { crew_id: CREW_A, team_id: null } },
    season: {
      id: SEASON_A,
      name: "1월 시즌",
      allowed_types: ["OUTDOOR_RUN", "TREADMILL_RUN", "TRAIL_RUN", "TRACK_RUN"],
      min_distance_km: null,
      daily_max_km: null,
      weekend_bonus_multiplier: null,
    },
    entries: [{ season_id: SEASON_A, crew_id: CREW_A, allowed_types: null, min_distance_km: null, daily_max_km: null, weekend_bonus_multiplier: null }],
  };
  const { db, tables } = createFakeDb({ crew_mileage_logs: [] });
  const outcome = await activityImport.importActivityFilesForMember({
    db,
    memberId: MEMBER_CREW,
    entries: [makeEntry()],
    now: new Date("2027-01-02T01:00:00Z"),
  });
  assert.equal(outcome.summary.success, 1, JSON.stringify(outcome.results));
  const row = tables.crew_mileage_logs[0];
  assert.equal(row.crew_id, CREW_A, "크루 소속은 대표 크루 그대로");
  assert.equal(row.season_id, SEASON_A, "참전 시즌 점수 유지");
  assert.ok(row.season_counted_km > 0);
});

/* ── 2. 원스텝 가민 자동 동기화 — 무소속도 적재 ──────────────── */

function garminSeed() {
  return {
    garmin_connections: [{ member_id: "os-solo", garmin_user_id: "guid-solo" }],
    garmin_activities: [
      {
        id: "act-1",
        member_id: "os-solo",
        garmin_user_id: "guid-solo",
        summary_id: "sum-1",
        activity_type: "RUNNING",
        activity_name: "Morning Run",
        start_time_utc: "2027-01-01T00:00:00.000Z", // KST 2027-01-01 09:00
        duration_seconds: 1800,
        distance_meters: 5000,
        raw_payload: { activityType: "RUNNING", activityName: "Morning Run", distanceInMeters: 5000, durationInSeconds: 1800, startTimeInSeconds: 1798761600 },
      },
    ],
    garmin_activity_details: [],
    members: [{ id: "os-solo", name: "무소속러너", phone: "010-1234-5678", invite_email: "solo@example.com" }],
    crew_members: [{ id: MEMBER_SOLO, name: "무소속러너", email: "solo@example.com", phone: "010-1234-5678", join_status: "approved" }],
    crew_garmin_connections: [{ member_id: MEMBER_SOLO, garmin_user_id: "guid-solo" }],
    crew_mileage_logs: [],
  };
}

test("가민 자동 동기화: 무소속 회원의 원스텝 가민 기록이 crew_id NULL 개인 기록으로 적재된다", async () => {
  globalThis.__crewlessCtx = { competition: {}, season: null, entries: [] };
  const { db, tables } = createFakeDb(garminSeed());
  const result = await garminImport.applyOneStepGarminImport(db, { now: new Date("2027-01-02T01:00:00Z") });
  assert.equal(result.totalImported, 1, JSON.stringify(result));
  assert.equal(result.totalFailed, 0);
  const row = tables.crew_mileage_logs[0];
  assert.equal(row.member_id, MEMBER_SOLO);
  assert.equal(row.crew_id, null);
  assert.equal(row.team_id, null);
  assert.equal(row.season_id, null);
  assert.equal(row.season_counted_km, null);
  assert.equal(row.source, "garmin");
  assert.equal(row.garmin_summary_id, "sum-1");
  assert.equal(row.verification_status, "garmin_verified");
  assert.equal(row.distance_km, 5);
  assert.equal(row.activity_date, "2027-01-01");
});

test("가민 자동 동기화: 무소속 회원 1명 즉시 가져오기(importOneStepGarminForCrewMember)도 동작한다", async () => {
  globalThis.__crewlessCtx = { competition: {}, season: null, entries: [] };
  const { db, tables } = createFakeDb(garminSeed());
  const res = await garminImport.importOneStepGarminForCrewMember(db, MEMBER_SOLO, new Date("2027-01-02T01:00:00Z"));
  assert.ok(res, "무소속도 동일인 확인되면 결과 반환");
  assert.equal(res.totalImported, 1);
  assert.equal(tables.crew_mileage_logs.length, 1);
  assert.equal(tables.crew_mileage_logs[0].crew_id, null);
  // 다시 실행해도 중복 적재 0 (idempotent)
  const again = await garminImport.importOneStepGarminForCrewMember(db, MEMBER_SOLO, new Date("2027-01-02T01:10:00Z"));
  assert.equal(again.totalImported, 0);
  assert.equal(tables.crew_mileage_logs.length, 1);
});

test("가민 자동 동기화: 크루 소속 회원은 기존처럼 대표 크루·시즌 점수로 적재된다 (무회귀)", async () => {
  const seed = garminSeed();
  seed.crew_garmin_connections = [{ member_id: MEMBER_CREW, garmin_user_id: "guid-solo" }];
  seed.crew_members = [{ id: MEMBER_CREW, name: "무소속러너", email: "solo@example.com", phone: "010-1234-5678", join_status: "approved" }];
  globalThis.__crewlessCtx = {
    competition: { [MEMBER_CREW]: { crew_id: CREW_A, team_id: null } },
    season: {
      id: SEASON_A,
      allowed_types: ["OUTDOOR_RUN", "TREADMILL_RUN", "TRAIL_RUN", "TRACK_RUN"],
      min_distance_km: null,
      daily_max_km: null,
      weekend_bonus_multiplier: null,
    },
    entries: [{ season_id: SEASON_A, crew_id: CREW_A, allowed_types: null, min_distance_km: null, daily_max_km: null, weekend_bonus_multiplier: null }],
  };
  const { db, tables } = createFakeDb(seed);
  const result = await garminImport.applyOneStepGarminImport(db, { now: new Date("2027-01-02T01:00:00Z") });
  assert.equal(result.totalImported, 1, JSON.stringify(result));
  const row = tables.crew_mileage_logs[0];
  assert.equal(row.crew_id, CREW_A);
  assert.equal(row.season_id, SEASON_A);
  assert.ok(row.season_counted_km > 0);
});

/* ── 3. 크루 집계 격리 ──────────────────────────────────────── */

test("크루 격리: 무소속 개인 기록(crew_id NULL)은 어느 크루의 단순 마일리지에도 귀속되지 않는다", () => {
  const memberCrews = new Map([[MEMBER_SOLO, [CREW_A]]]);
  // 크루에 나중에 가입해도, 무소속 시절 개인 기록(crew_id NULL)은 크루 집계에 소급 반영되지 않는다
  assert.deepEqual(simpleMileageCrewIds(MEMBER_SOLO, null, memberCrews), []);
  assert.deepEqual(simpleMileageCrewIds(MEMBER_SOLO, undefined, memberCrews), []);
  // 크루에 귀속된 기록은 기존처럼 기록의 크루 + 승인된 크루 모두에 반영된다 (멀티 크루 정책 유지)
  assert.deepEqual(simpleMileageCrewIds(MEMBER_SOLO, CREW_A, memberCrews), [CREW_A]);
  const twoCrews = new Map([["m1", ["c1", "c2"]]]);
  assert.deepEqual(simpleMileageCrewIds("m1", "c1", twoCrews).sort(), ["c1", "c2"]);
  assert.match(simpleMileageCrewFilter(CREW_A, [MEMBER_SOLO]), /^crew_id\.eq\./);
});

test("크루 격리: 크루 월간 랭킹·룰렛·크루방 조회가 crew_id NULL 기록을 제외하도록 필터한다 (source wiring)", () => {
  const files = [
    "lib/crew-monthly-ranking-server.ts",
    "lib/crew-roulette-server.ts",
    "lib/room-hero.ts",
    "lib/crew-badges-server.ts",
    "app/(site)/crews/[id]/(tabs)/room/page.tsx",
  ];
  for (const f of files) {
    const src = read(f);
    assert.match(src, /\.not\("crew_id",\s*"is",\s*null\)/, `${f} — crew_id NULL 기록 제외 필터`);
  }
});

/* ── 4. /me · 수동 기록 · 가민 라우트 · SQL ─────────────────── */

test("/me: 무소속 하드코딩 제거 · 실제 가민 연동 상태·러닝 기록·월별/누적 지표 표시", () => {
  const page = read("app/(site)/me/page.tsx");
  assert.doesNotMatch(page, /garmin=\{\{\s*connected:\s*false,\s*connectedAt:\s*null,\s*garminUserId:\s*null\s*\}\}/);
  assert.doesNotMatch(page, /records=\{\[\]\}/);
  assert.match(page, /const crewless = !crew \|\| !isApprovedMember\(member\);/);
  assert.match(page, /const activeCrew = crewless \? null : crew;/);
  assert.match(page, /\.from\("crew_garmin_connections"\)[\s\S]{0,200}\.eq\("member_id", member\.id\)/);
  assert.match(page, /\.from\("crew_mileage_logs"\)[\s\S]{0,400}\.eq\("member_id", member\.id\)/);
  assert.match(page, /loadShoeBoard\(db, member\.id\)/);
  assert.match(page, /loadVdotGarminLogs\(db, member\)/);
  assert.match(page, /records=\{myRecords\}/);
  assert.match(page, /garmin=\{\s*conn\s*\?/, "실제 가민 연결 행을 그대로 전달");
  assert.match(page, /km: badgeSummary\.monthKm/, "무소속 이번 달 마일리지 = 실제 개인 기록");
  assert.match(page, /totalKm: crewless \? badgeSummary\.totalKm/);

  const view = read("components/me-view.tsx");
  assert.match(view, /data-testid="me-crewless-rank-hint"/, "무소속 크루 랭킹 대신 안내 문구");
  assert.match(view, /크루에 가입하면 크루 랭킹에 참여할 수 있어요/);
  assert.match(view, /data-testid="me-summary-total"/, "무소속은 순위 칸 대신 누적 거리");
  // 크루 전용 순위 칸은 crewless 일 때 렌더되지 않고 누적 거리 칸으로 바뀐다
  const totalIdx = view.indexOf('data-testid="me-summary-total"');
  assert.ok(totalIdx > 0, "누적 거리 칸 존재");
  assert.ok(view.slice(totalIdx - 200, totalIdx).includes("{crewless ? ("), "crewless 분기 안 누적 거리 칸");
  const rankBranch = view.slice(totalIdx, totalIdx + 1600);
  assert.ok(rankBranch.includes(") : ("), "crewless 가 아니면 기존 순위 칸");
  assert.ok(rankBranch.includes("크루 월간 순위"), "기존 크루 순위 문구 유지");

  const plan = read("lib/me-sections.ts");
  assert.match(plan, /const fullView = focusSection === null;/);
});

test("수동 기록 API: 무소속도 개인 기록으로 저장 (crew_id NULL) · 삭제는 본인 기록만", () => {
  const src = read("app/api/me/records/route.ts");
  assert.doesNotMatch(src, /기록을 받을 크루가 없습니다/);
  assert.match(src, /const compCrewId = competition\?\.crew_id \?\? null;/);
  assert.match(src, /crew_id: compCrewId,/);
  assert.match(src, /season_counted_km: season && entry && compCrewId \? seasonCountedKm : null,/);
  // 삭제 — 로그인 본인 소유(member_id)만 조회 후 삭제, 파일 업로드/수동 기록만 허용
  assert.match(src, /\.from\("crew_mileage_logs"\)[\s\S]{0,200}\.eq\("id", id\)[\s\S]{0,120}\.eq\("member_id", member\.id\)/);
  assert.match(src, /log\.source !== "manual" && log\.source !== "file_upload"/);
  // 신발 매칭 소유권 검사 유지
  assert.match(src, /assignShoeToLog\(db, member\.id, id, shoeId\)/);
});

test("가민 연동 라우트: 시작·해제·백필·원스텝 가져오기에 크루 소속 차단 분기가 없다", () => {
  const start = read("app/api/me/garmin/start/route.ts");
  assert.match(start, /session\.member\.id/);
  assert.match(start, /session\.member\.garmin_link_token/);
  assert.doesNotMatch(start, /crew_id|competition/i);
  const disconnect = read("app/api/me/garmin/disconnect/route.ts");
  assert.match(disconnect, /\.eq\("member_id", auth\.session\.member\.id\)/);
  assert.doesNotMatch(disconnect, /crew_id|competition/i);
  const importRoute = read("app/api/me/garmin/import-onestep/route.ts");
  assert.match(importRoute, /importOneStepGarminForCrewMember\(getDb\(\), auth\.session\.member\.id\)/);
  // 30분 크론도 같은 applyOneStepGarminImport — 무소속 포함
  const cron = read("app/api/cron/sync-onestep-garmin/route.ts");
  assert.match(cron, /applyOneStepGarminImport\(db\)/);
});

test("SQL 마이그레이션 071: crew_mileage_logs·crew_garmin_connections 의 crew_id NOT NULL 해제", () => {
  const sqlPath = "supabase/071_crewless_personal_records.sql";
  assert.ok(existsSync(path.join(root, sqlPath)), "071 마이그레이션 존재");
  const sql = read(sqlPath);
  assert.match(sql, /ALTER TABLE public\.crew_mileage_logs ALTER COLUMN crew_id DROP NOT NULL;/);
  assert.match(sql, /ALTER TABLE public\.crew_garmin_connections ALTER COLUMN crew_id DROP NOT NULL;/);
  const sqlCode = sql.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  assert.doesNotMatch(sqlCode, /\bDELETE\b|\bDROP TABLE\b|\bTRUNCATE\b/, "파괴적 변경 금지");
  assert.match(sql, /NOTIFY pgrst, 'reload schema';/);
});
