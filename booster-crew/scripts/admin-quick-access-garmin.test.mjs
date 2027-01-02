/**
 * 운영자 콘솔 「총회원」 가민(Garmin) 연동 표시·필터 — 서버 로더 단위 테스트
 *   실행: npm run test:unit (node --experimental-strip-types --test scripts/*.test.mjs)
 *
 *  실제 Supabase 대신 메모리 가짜 클라이언트(in-memory PostgREST 흉내)로
 *   1) crew_garmin_connections 행이 있는 회원만 garminConnected=true
 *   2) garmin=1 필터가 검색어·국가·정렬과 함께 걸리고 garminCount(전체 연동 수)를 돌려준다
 *   3) crew_garmin_connections 테이블이 없어도 총회원 목록이 실패하지 않고 안전 폴백한다
 *   4) 가입 대기 카드에도 garminConnected 가 실린다
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tryFile(base) {
  for (const c of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), base]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const file = tryFile(path.join(ROOT, specifier.slice(2)));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const file = tryFile(path.resolve(parentDir, specifier));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { searchQuickMembers, loadQuickPending } = await import("@/lib/admin-quick-access-server");

/* ── 메모리 가짜 Supabase 클라이언트 ─────────────────────────────────────── */

/** PostgREST or 필터 문자열을 술어로 — `a.eq.b`, `a.is.null`, `or(...)`, `and(...)` 지원 */
function parseOrExpr(expr, row) {
  const s = String(expr).trim();
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    else if (ch === "," && depth === 0) {
      parts.push(s.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(s.slice(start));
  return parts.some((part) => {
    const p = part.trim();
    const m = /^(and|or)\((.*)\)$/.exec(p);
    if (m) {
      const inner = m[2];
      const sub = splitTop(inner);
      return m[1] === "and"
        ? sub.every((x) => parseOrExpr(x, row))
        : sub.some((x) => parseOrExpr(x, row));
    }
    const eq = /^([a-z_]+)\.eq\.(.*)$/.exec(p);
    if (eq) return String(row[eq[1]] ?? "") === eq[2];
    const isNull = /^([a-z_]+)\.is\.null$/.exec(p);
    if (isNull) return row[isNull[1]] === null || row[isNull[1]] === undefined;
    const inList = /^([a-z_]+)\.in\.\((.*)\)$/.exec(p);
    if (inList) return inList[2].split(",").includes(String(row[inList[1]]));
    const ilike = /^([a-z_]+)\.ilike\.(.*)$/.exec(p);
    if (ilike) {
      const needle = ilike[2].replace(/%/g, "").toLowerCase();
      return String(row[ilike[1]] ?? "").toLowerCase().includes(needle);
    }
    throw new Error(`fake db: unsupported or term ${p}`);
  });
}

function splitTop(s) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    else if (ch === "," && depth === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out;
}

function makeFakeDb(state) {
  const tables = {
    crew_members: state.members ?? [],
    crews: state.crews ?? [],
    crew_member_oauth: state.oauth ?? [],
    crew_join_applications: state.applications ?? [],
  };
  const log = state.log ?? [];

  function query(table) {
    const ops = [];
    let head = false;
    let wantsCount = false;
    const builder = {
      select(_cols, opts = {}) {
        if (opts.head) head = true;
        if (opts.count) wantsCount = true;
        return builder;
      },
      eq(col, val) {
        ops.push(["eq", col, val]);
        return builder;
      },
      neq(col, val) {
        ops.push(["neq", col, val]);
        return builder;
      },
      in(col, arr) {
        ops.push(["in", col, arr]);
        return builder;
      },
      is(col, val) {
        ops.push(["is", col, val]);
        return builder;
      },
      or(expr) {
        ops.push(["or", expr]);
        return builder;
      },
      ilike(col, pattern) {
        ops.push(["ilike", col, pattern]);
        return builder;
      },
      order(col, opts = {}) {
        ops.push(["order", col, opts]);
        return builder;
      },
      limit(n) {
        ops.push(["limit", n]);
        return builder;
      },
      range(from, to) {
        ops.push(["range", from, to]);
        return builder;
      },
      maybeSingle() {
        ops.push(["maybeSingle"]);
        return builder;
      },
      then(resolve, reject) {
        try {
          resolve(run());
        } catch (error) {
          reject(error);
        }
      },
    };

    function run() {
      log.push({ table, ops: ops.map((o) => o.slice(0, 3)) });
      // 가민 연결 테이블 — state.garmin === "MISSING" 이면 실DB 와 같은 "테이블 없음" 오류
      if (table === "crew_garmin_connections") {
        if (state.garmin === "MISSING") {
          return {
            data: null,
            error: { message: "Could not find the table 'public.crew_garmin_connections' in the schema cache" },
          };
        }
        let rows = [...(state.garmin ?? [])];
        for (const op of ops) {
          if (op[0] === "order") {
            const [col, opts] = [op[1], op[2]];
            rows.sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (opts.ascending === false ? -1 : 1));
          }
          if (op[0] === "range") rows = rows.slice(op[1], op[2] + 1);
        }
        return { data: rows, error: null };
      }
      if (state.failTables?.includes(table)) {
        return { data: null, error: { message: `relation "public.${table}" does not exist` } };
      }
      let rows = [...(tables[table] ?? [])];
      const orders = [];
      let range = null;
      for (const op of ops) {
        if (op[0] === "eq") rows = rows.filter((r) => r[op[1]] === op[2]);
        else if (op[0] === "neq") rows = rows.filter((r) => r[op[1]] !== op[2]);
        else if (op[0] === "in") rows = rows.filter((r) => op[2].includes(r[op[1]]));
        else if (op[0] === "is") rows = rows.filter((r) => (op[2] === null ? r[op[1]] == null : r[op[1]] === op[2]));
        else if (op[0] === "or") rows = rows.filter((r) => parseOrExpr(op[1], r));
        else if (op[0] === "ilike") {
          const needle = String(op[2]).replace(/%/g, "").toLowerCase();
          rows = rows.filter((r) => String(r[op[1]] ?? "").toLowerCase().includes(needle));
        } else if (op[0] === "order") orders.push(op);
        else if (op[0] === "range") range = [op[1], op[2]];
        else if (op[0] === "limit") range = [0, op[1] - 1];
      }
      for (let i = orders.length - 1; i >= 0; i -= 1) {
        const [, col, opts = {}] = orders[i];
        const asc = opts.ascending !== false;
        rows.sort((a, b) => {
          const av = a[col];
          const bv = b[col];
          if (av == null && bv == null) return 0;
          if (av == null) return 1; // nulls last (이 테스트가 쓰는 방향)
          if (bv == null) return -1;
          if (av === bv) return 0;
          return (av < bv ? -1 : 1) * (asc ? 1 : -1);
        });
      }
      const count = rows.length;
      if (range) rows = rows.slice(range[0], range[1] + 1);
      if (head) return { data: null, count, error: null };
      const single = ops.some((o) => o[0] === "maybeSingle");
      return { data: single ? (rows[0] ?? null) : rows, count: wantsCount ? count : null, error: null };
    }

    return builder;
  }

  return { from: query, log };
}

const MEMBERS = [
  {
    id: "m1", name: "박하늘", username: "haneul", email: "haneul@example.com", phone: "01011112222",
    password_hash: "x", crew_id: null, crew_role: "member", join_status: "approved", platform_role: "member",
    birth_date6: "900101", gender_digit: "1", created_at: "2027-01-01T01:00:00Z", last_active_at: "2027-01-02T01:00:00Z", country: "KR",
  },
  {
    id: "m2", name: "김가람", username: "garam", email: "garam@example.com", phone: "oauth:kakao:1",
    password_hash: null, crew_id: null, crew_role: "member", join_status: "approved", platform_role: "member",
    birth_date6: "920202", gender_digit: "2", created_at: "2027-01-01T02:00:00Z", last_active_at: null, country: "KR",
  },
  {
    id: "m3", name: "Tan Wei", username: "tanwei", email: "tan@example.com", phone: "6599998888",
    password_hash: "x", crew_id: null, crew_role: "member", join_status: "approved", platform_role: "member",
    birth_date6: "950505", gender_digit: "1", created_at: "2027-01-01T03:00:00Z", last_active_at: "2027-01-01T09:00:00Z", country: "SG",
  },
  {
    id: "m4", name: "Aisyah", username: "aisyah", email: "aisyah@example.com", phone: null,
    password_hash: "x", crew_id: null, crew_role: "member", join_status: "approved", platform_role: "member",
    birth_date6: "960606", gender_digit: "2", created_at: "2027-01-01T04:00:00Z", last_active_at: "2027-01-01T05:00:00Z", country: "MY",
  },
];

const GARMIN_ROWS = [{ member_id: "m1" }, { member_id: "m3" }];

test("총회원 목록 — 가민 연동 회원만 garminConnected=true, 전체 연동 수(garminCount)를 함께 돌려준다", async () => {
  const db = makeFakeDb({ members: MEMBERS, garmin: GARMIN_ROWS, crews: [] });
  const payload = await searchQuickMembers(db, "", {});
  assert.equal(payload.garminOnly, false);
  assert.equal(payload.garminCount, 2);
  assert.equal(payload.totalMembers, 4);
  assert.deepEqual(
    payload.members.map((m) => [m.id, m.garminConnected]),
    [
      ["m4", false],
      ["m3", true],
      ["m2", false],
      ["m1", true],
    ],
  );
  // 가민 필터를 끄면 id.in 조건이 붙지 않는다
  const memberQuery = db.log.find((q) => q.table === "crew_members" && q.ops.some((o) => o[0] === "range"));
  assert.equal(memberQuery.ops.some((o) => o[0] === "in" && o[1] === "id"), false);
});

test("가민 필터(garmin=1) — 가민 연동자만 남기고 검색어·국가·정렬과 함께 조합된다", async () => {
  // 전체 · 가민만 · 가입순↓
  {
    const db = makeFakeDb({ members: MEMBERS, garmin: GARMIN_ROWS, crews: [] });
    const payload = await searchQuickMembers(db, "", { garmin: "1" });
    assert.equal(payload.garminOnly, true);
    assert.equal(payload.garminCount, 2);
    assert.equal(payload.matchedTotal, 2);
    assert.deepEqual(payload.members.map((m) => m.id), ["m3", "m1"]);
    assert.ok(payload.members.every((m) => m.garminConnected === true));
  }
  // 국가(SG) + 가민만
  {
    const db = makeFakeDb({ members: MEMBERS, garmin: GARMIN_ROWS, crews: [] });
    const payload = await searchQuickMembers(db, "", { garmin: "1", country: "SG" });
    assert.deepEqual(payload.members.map((m) => m.id), ["m3"]);
    assert.equal(payload.matchedTotal, 1);
    // garminCount 는 국가 필터와 무관한 전체 연동 수
    assert.equal(payload.garminCount, 2);
  }
  // 국가(MY) + 가민만 → 연동자 없음
  {
    const db = makeFakeDb({ members: MEMBERS, garmin: GARMIN_ROWS, crews: [] });
    const payload = await searchQuickMembers(db, "", { garmin: "1", country: "MY" });
    assert.deepEqual(payload.members, []);
    assert.equal(payload.matchedTotal, 0);
  }
  // 검색어("김") + 가민만 → m2 는 검색에 걸리지만 미연동이라 제외
  {
    const db = makeFakeDb({ members: MEMBERS, garmin: GARMIN_ROWS, crews: [] });
    const payload = await searchQuickMembers(db, "김", { garmin: "1" });
    assert.deepEqual(payload.members, []);
    assert.equal(payload.matchedTotal, 0);
    const withoutGarmin = await searchQuickMembers(db, "김", {});
    assert.deepEqual(withoutGarmin.members.map((m) => m.id), ["m2"]);
  }
  // 정렬 ㄱㄴㄷ순↑ + 가민만 — 이름 비교자 경로에서도 가민 대상만 정렬된다
  {
    const db = makeFakeDb({ members: MEMBERS, garmin: GARMIN_ROWS, crews: [] });
    const payload = await searchQuickMembers(db, "", { garmin: "1", sort: "name", dir: "asc" });
    assert.deepEqual(payload.members.map((m) => m.id), ["m1", "m3"]);
  }
  // 접속일순↓ + 가민만 — 접속 기록 없는 m2 는 대상 아님
  {
    const db = makeFakeDb({ members: MEMBERS, garmin: GARMIN_ROWS, crews: [] });
    const payload = await searchQuickMembers(db, "", { garmin: "1", sort: "active", dir: "desc" });
    assert.deepEqual(payload.members.map((m) => m.id), ["m1", "m3"]);
  }
});

test("안전 폴백 — crew_garmin_connections 테이블이 없어도 총회원 목록은 실패하지 않는다", async () => {
  const db = makeFakeDb({ members: MEMBERS, garmin: "MISSING", crews: [] });
  const payload = await searchQuickMembers(db, "", { garmin: "1" });
  assert.equal(payload.garminOnly, true);
  assert.equal(payload.garminCount, 0);
  assert.equal(payload.members.length, 0);
  assert.equal(payload.matchedTotal, 0);

  // 필터를 끈 평소 목록은 그대로 4명 전부, garminConnected 는 모두 false
  const all = await searchQuickMembers(db, "", {});
  assert.equal(all.totalMembers, 4);
  assert.equal(all.members.length, 4);
  assert.ok(all.members.every((m) => m.garminConnected === false));
  assert.equal(all.garminCount, 0);
});

test("가입 대기 카드 — 승인 대기 회원에도 garminConnected 가 실린다", async () => {
  const pendingMember = {
    ...MEMBERS[0],
    id: "p1",
    name: "신청자",
    join_status: "pending",
    crew_id: "c1",
    created_at: "2027-01-02T00:00:00Z",
  };
  const state = {
    members: [pendingMember],
    garmin: [{ member_id: "p1" }],
    crews: [{ id: "c1", name: "오산 러너스", color: "#2563eb", created_at: "2026-12-01T00:00:00Z", approval_status: "approved" }],
    applications: [],
  };
  const db = makeFakeDb(state);
  const pending = await loadQuickPending(db);
  assert.equal(pending.people.length, 1);
  assert.equal(pending.people[0].id, "p1");
  assert.equal(pending.people[0].garminConnected, true);

  // 가민 테이블이 없으면 false 로 폴백하고 가입 대기 목록 자체는 정상
  const dbMissing = makeFakeDb({ ...state, garmin: "MISSING" });
  const pendingMissing = await loadQuickPending(dbMissing);
  assert.equal(pendingMissing.people.length, 1);
  assert.equal(pendingMissing.people[0].garminConnected, false);
});
