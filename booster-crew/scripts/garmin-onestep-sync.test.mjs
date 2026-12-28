/**
 * 원스텝 가민 기록 → 크루원 자동 동기화(30분 크론) · 동일인 매칭 · 자동 반영 표시 단위 테스트
 *   실행: node --test scripts/garmin-onestep-sync.test.mjs   (booster-crew 폴더에서)
 *
 * 배경(2026-12-28):
 *   원스텝에만 가민이 연결된 김유나님의 12/28 러닝이 크루원에 자동 반영되지 않아
 *   실시간 웹훅 팬아웃(원스텝 → 크루원, 동일인 자동 매칭) + 30분 자동 동기화 크론을 안전망으로 붙였다.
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

const imp = await import("../lib/garmin-onestep-import.ts");
const read = (rel) => readFileSync(path.join(root, rel), "utf8");

const YUNA_ONE = {
  id: "os-yuna",
  name: "김유나",
  phone: "010-4108-8036",
  invite_email: "myjjelove@naver.com",
};
const YUNA_CREW = {
  id: "crew-yuna",
  name: "김유나",
  email: "myjjelove@naver.com",
  phone: "01041088036",
};
const CREW_POOL = [YUNA_CREW, { id: "crew-other", name: "홍길동", email: "other@naver.com", phone: "010-0000-0000" }];

test("resolveOneStepCrewMatch — 이메일+이름(+전화) 일치로 동일인을 찾는다", () => {
  const r = imp.resolveOneStepCrewMatch({
    oneStep: YUNA_ONE,
    garminUserId: "guid-yuna",
    crewMembers: CREW_POOL,
    crewGarminMemberByUserId: {},
  });
  assert.equal(r.status, "matched");
  assert.equal(r.crewMemberId, "crew-yuna");
  assert.equal(r.method, "email+name");
});

test("resolveOneStepCrewMatch — 이메일 없이 이름+전화번호로도 찾는다", () => {
  const r = imp.resolveOneStepCrewMatch({
    oneStep: { ...YUNA_ONE, invite_email: null, phone: "+82 10-4108-8036" },
    garminUserId: null,
    crewMembers: CREW_POOL,
    crewGarminMemberByUserId: {},
  });
  assert.equal(r.status, "matched");
  assert.equal(r.method, "phone+name");
});

test("resolveOneStepCrewMatch — 같은 가민 계정이지만 이름·이메일이 다르면 mismatch", () => {
  const r = imp.resolveOneStepCrewMatch({
    oneStep: { id: "os-x", name: "다른사람", phone: "010-9999-9999", invite_email: "x@naver.com" },
    garminUserId: "guid-yuna",
    crewMembers: CREW_POOL,
    crewGarminMemberByUserId: { "guid-yuna": "crew-yuna" },
  });
  assert.equal(r.status, "mismatch");
});

test("resolveOneStepCrewMatch — 후보가 여러 명이면 ambiguous (합치지 않는다)", () => {
  const r = imp.resolveOneStepCrewMatch({
    oneStep: YUNA_ONE,
    garminUserId: "guid-yuna",
    crewMembers: CREW_POOL,
    crewGarminMemberByUserId: {},
  });
  assert.equal(r.status, "matched");
  const dup = imp.resolveOneStepCrewMatch({
    oneStep: YUNA_ONE,
    garminUserId: "guid-yuna",
    crewMembers: [...CREW_POOL, { ...YUNA_CREW, id: "crew-yuna-2" }],
    crewGarminMemberByUserId: {},
  });
  assert.equal(dup.status, "ambiguous");
});

test("buildOneStepCandidate — 러닝 7.15km(12/28 19:50 KST)을 크루원 후보로 변환하고 상세(랩·경로)를 병합한다", () => {
  const row = {
    id: "act-1",
    member_id: "os-yuna",
    garmin_user_id: "guid-yuna",
    summary_id: "25531035199",
    activity_type: "RUNNING",
    activity_name: "러닝",
    start_time_utc: "2026-12-28T10:50:03+00:00",
    duration_seconds: 2323,
    distance_meters: 7149.31,
    raw_payload: {
      userId: "guid-yuna",
      summaryId: "25531035199",
      activityType: "RUNNING",
      activityName: "러닝",
      distanceInMeters: 7149.31,
      durationInSeconds: 2323,
      startTimeInSeconds: 1798455003,
      startTimeOffsetInSeconds: 32400,
    },
  };
  const detail = {
    summary_id: "25531035199",
    activity_id: "25531035199",
    laps: [{ lapIndex: 1, distanceKm: 1.003 }],
    detail_summary: { samplesCount: 2327 },
    route_points: [
      [37.0, 127.0],
      [37.1, 127.1],
    ],
  };
  const c = imp.buildOneStepCandidate(row, detail);
  assert.ok(c);
  assert.equal(c.summaryId, "25531035199");
  assert.equal(c.activityDate, "2026-12-28");
  assert.equal(c.distanceKm, 7.15);
  assert.equal(c.durationSeconds, 2323);
  assert.equal(c.category, "OUTDOOR_RUN");
  assert.equal(c.memo, "러닝");
  assert.equal(c.rawPayload.laps.length, 1);
  assert.equal(c.rawPayload.routePoints.length, 2);
});

test("buildOneStepCandidate — KST 자정 경계(UTC 15:30 = 다음날 00:30 KST)도 KST 날짜로 계산한다", () => {
  const c = imp.buildOneStepCandidate({
    id: "act-2",
    member_id: "os-yuna",
    garmin_user_id: "guid-yuna",
    summary_id: "25530000001",
    activity_type: "TREADMILL_RUNNING",
    activity_name: "트레드밀 러닝",
    start_time_utc: "2026-12-27T15:30:00+00:00",
    duration_seconds: 1800,
    distance_meters: 5000,
    raw_payload: null,
  });
  assert.ok(c);
  assert.equal(c.activityDate, "2026-12-28");
  assert.equal(c.category, "TREADMILL_RUN");
  assert.equal(c.distanceKm, 5);
});

test("buildOneStepCandidate — 러닝이 아니거나 거리 0인 활동은 null (마일리지 미반영)", () => {
  const base = {
    id: "act-3",
    member_id: "os-yuna",
    garmin_user_id: "guid-yuna",
    summary_id: "25530000002",
    activity_type: "STRENGTH_TRAINING",
    activity_name: "근력 훈련",
    start_time_utc: "2026-12-20T08:58:19+00:00",
    duration_seconds: 4043,
    distance_meters: null,
    raw_payload: null,
  };
  assert.equal(imp.buildOneStepCandidate(base), null);
  assert.equal(
    imp.buildOneStepCandidate({ ...base, activity_type: "RUNNING", activity_name: "러닝", distance_meters: 0 }),
    null,
  );
});

function makeFakeDb({ connections = [], members = [] }) {
  return {
    from(table) {
      return {
        select() {
          return {
            in(col, ids) {
              const rows =
                table === "garmin_connections"
                  ? connections.filter((r) => ids.includes(r.member_id))
                  : members.filter((r) => ids.includes(r.id));
              return Promise.resolve({ data: rows, error: null });
            },
          };
        },
      };
    },
  };
}

test("findOneStepGarminAutoLink — 원스텝에만 가민 연동된 동일인 회원이면 garmin_user_id 를 돌려준다", async () => {
  const db = makeFakeDb({
    connections: [{ member_id: "os-yuna", garmin_user_id: "guid-yuna" }],
    members: [YUNA_ONE],
  });
  const r = await imp.findOneStepGarminAutoLink(db, {
    crewMember: YUNA_CREW,
    oneStepMemberIds: ["os-yuna"],
  });
  assert.deepEqual(r, { oneStepMemberId: "os-yuna", garminUserId: "guid-yuna", method: "email+name" });
});

test("findOneStepGarminAutoLink — 원스텝 가민 연동이 없으면 null", async () => {
  const db = makeFakeDb({ connections: [], members: [YUNA_ONE] });
  const r = await imp.findOneStepGarminAutoLink(db, {
    crewMember: YUNA_CREW,
    oneStepMemberIds: ["os-yuna"],
  });
  assert.equal(r, null);
});

test("findOneStepGarminAutoLink — 이름·연락처가 다른 남이면 null (동일인 아님)", async () => {
  const db = makeFakeDb({
    connections: [{ member_id: "os-yuna", garmin_user_id: "guid-yuna" }],
    members: [{ ...YUNA_ONE, name: "김유리", invite_email: "other@naver.com", phone: "010-1111-2222" }],
  });
  const r = await imp.findOneStepGarminAutoLink(db, {
    crewMember: YUNA_CREW,
    oneStepMemberIds: ["os-yuna"],
  });
  assert.equal(r, null);
});

test("30분 자동 동기화 크론이 등록되어 있고 관리자 카드·/me 자동 반영 표시가 연결돼 있다 (source wiring)", () => {
  const vercel = JSON.parse(read("vercel.json"));
  const cron = vercel.crons.find((c) => c.path === "/api/cron/sync-onestep-garmin");
  assert.ok(cron, "vercel.json 에 sync-onestep-garmin 크론이 있어야 한다");
  assert.equal(cron.schedule, "*/30 * * * *");

  const route = read("app/api/cron/sync-onestep-garmin/route.ts");
  assert.match(route, /applyOneStepGarminImport\(/);
  assert.match(route, /garmin_onestep_sync_status/);
  assert.match(route, /hasCronSecret|CRON_SECRET/);

  const admin = read("app/api/admin/garmin-onestep/route.ts");
  assert.match(admin, /garmin_onestep_sync_status/);
  assert.match(admin, /garmin_fanout_health/);

  const card = read("components/garmin-onestep-import-card.tsx");
  assert.match(card, /admin-onestep-health/);

  const mePage = read("app/(site)/me/page.tsx");
  assert.match(mePage, /findOneStepGarminAutoLink\(/);
  assert.match(mePage, /oneStepAutoLinked:/);

  const meView = read("components/me-view.tsx");
  assert.match(meView, /원스텝 가민 자동 반영 중/);
  assert.doesNotMatch(meView, /원스텝에서 이미 가민을 연동했더라도 크루원에서는 별도로 한 번 더 연동해 주세요/);
});
