/**
 * 간편 스케줄 신청 링크(/plan-request) · 회원 자동완성 · 관리자 받은 신청 불러오기 — 단위 테스트
 *   실행: node --test scripts/plan-requests.test.mjs   (booster-crew 폴더에서)
 *
 *  · 메인(포인트) 훈련 요일 — 연속(화·수, 토·일, 일·월 순환) 차단 · 하루 이상 띄우면 허용 · 최대 3일 · 토글 해제
 *  · 회원 연관검색(이름 · 크루 · 이메일) · 공용 대회 연관검색 + 종목 자동 채움
 *  · 신청서 입력 검증(이름·키/체중·종목·목표 기록 세계기록 하한·대회 날짜·요일·메모)
 *  · crew_site_settings JSONB 저장/불러오기/삭제(가짜 DB) · 300건 상한
 *  · 회원 프로필(PB 최고 VDOT 기준 · 나이 · 성별 · 최근 7일 주간 마일리지)
 *  · 신청서 → /pace/planner 폼 자동 세팅(대회일 기준 주수·시작일 · 회원 현재 기록/주간 마일리지)
 *  · 관리자 API 접근 정책 — 비로그인 401 · 일반 회원 403 · 총관리자 허용 (라우트 게이트 사용 확인)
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

// isDbConfigured() 통과용 더미 env (실제 요청 없음 — 가짜 DB 객체만 사용)
process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "test-dummy-service-role-key";

const pr = await import("../lib/plan-requests.ts");
const srv = await import("../lib/plan-requests-server.ts");
const access = await import("../lib/admin-training-plan-access.ts");
const kst = await import("../lib/kst.ts");

const TODAY = "2026-12-31";

/* ------------------------------------------------------------------ */
/*  1) 메인(포인트) 훈련 가능 요일 — 연속 차단 · 순환 · 최대 3일          */
/* ------------------------------------------------------------------ */

test("요일 연속 판정 — 달력 인접(화·수)과 주 경계 순환(일·월) 모두 연속", () => {
  assert.equal(pr.weekdaysAreAdjacent("월", "화"), true);
  assert.equal(pr.weekdaysAreAdjacent("화", "수"), true);
  assert.equal(pr.weekdaysAreAdjacent("토", "일"), true);
  assert.equal(pr.weekdaysAreAdjacent("일", "월"), true);
  assert.equal(pr.weekdaysAreAdjacent("월", "일"), true);
  assert.equal(pr.weekdaysAreAdjacent("화", "목"), false);
  assert.equal(pr.weekdaysAreAdjacent("월", "토"), false);
  assert.equal(pr.weekdaysAreAdjacent("화", "화"), false);
  assert.deepEqual(pr.findAdjacentWeekdayPair(["화", "목", "일"]), null);
  assert.deepEqual(pr.findAdjacentWeekdayPair(["화", "수"]), ["화", "수"]);
  assert.deepEqual(pr.findAdjacentWeekdayPair(["일", "월"]), ["월", "일"]);
  assert.deepEqual(pr.findAdjacentWeekdayPair(["월", "수", "일"]), ["월", "일"]);
});

test("요일 토글 — 붙여서 누르면 선택을 막고 간결한 이유 안내", () => {
  let res = pr.togglePlanPointDay([], "화");
  assert.equal(res.error, null);
  assert.deepEqual(res.days, ["화"]);

  // 화·수 (연속) → 막힘 + 이유 메시지
  res = pr.togglePlanPointDay(["화"], "수");
  assert.equal(res.error, pr.CONSECUTIVE_POINT_DAY_MESSAGE);
  assert.match(res.error, /회복 시간이 필요해서 연달아 붙일 수 없어요\. 하루 이상 띄워서 골라 주세요\./);
  assert.deepEqual(res.days, ["화"]);

  // 토·일, 일·월(순환), 월·화 모두 막힘
  assert.equal(pr.togglePlanPointDay(["화"], "수").error, pr.CONSECUTIVE_POINT_DAY_MESSAGE);
  assert.equal(pr.togglePlanPointDay(["토"], "일").error, pr.CONSECUTIVE_POINT_DAY_MESSAGE);
  assert.equal(pr.togglePlanPointDay(["일"], "월").error, pr.CONSECUTIVE_POINT_DAY_MESSAGE);
  assert.equal(pr.togglePlanPointDay(["월"], "화").error, pr.CONSECUTIVE_POINT_DAY_MESSAGE);

  // 하루 이상 띄우면 허용 — 화·목
  res = pr.togglePlanPointDay(["화"], "목");
  assert.equal(res.error, null);
  assert.deepEqual(res.days, ["화", "목"]);

  // 화·목 + 토 (모두 하루 이상 띄움) → 3일 허용
  res = pr.togglePlanPointDay(["화", "목"], "토");
  assert.equal(res.error, null);
  assert.deepEqual(res.days, ["화", "목", "토"]);

  // 최대 3일 — 네 번째는 막힘
  res = pr.togglePlanPointDay(["화", "목", "토"], "일");
  assert.equal(res.error, pr.MAX_POINT_DAYS_MESSAGE);
  assert.deepEqual(res.days, ["화", "목", "토"]);

  // 선택된 요일 다시 누르면 해제
  res = pr.togglePlanPointDay(["화", "목"], "화");
  assert.equal(res.error, null);
  assert.deepEqual(res.days, ["목"]);
});

test("요일 저장 검증 — 0개·4개·연속 조합은 거부, 요일 순서로 정렬", () => {
  assert.equal(pr.pointDaysError([]), pr.MIN_POINT_DAYS_MESSAGE);
  assert.equal(pr.pointDaysError(null), pr.MIN_POINT_DAYS_MESSAGE);
  assert.equal(pr.pointDaysError(["화", "수"]), pr.CONSECUTIVE_POINT_DAY_MESSAGE);
  assert.equal(pr.pointDaysError(["일", "월"]), pr.CONSECUTIVE_POINT_DAY_MESSAGE);
  assert.equal(pr.pointDaysError(["월", "수", "금", "일"]), pr.MAX_POINT_DAYS_MESSAGE);
  assert.equal(pr.pointDaysError(["화", "목"]), null);
  assert.equal(pr.pointDaysError(["목", "화", "목"]), null);
  assert.deepEqual(pr.normalizeWeekdayList(["일", "화", "일", "x"]), ["화", "일"]);
});

/* ------------------------------------------------------------------ */
/*  2) 회원 연관검색 · 대회 연관검색                                      */
/* ------------------------------------------------------------------ */

const MEMBERS = [
  { id: "m1", name: "김유나", crews: ["부스터 러닝크루"], email: "yuna@example.com" },
  { id: "m2", name: "김유리", crews: ["오산 러너스"], email: "yuri@example.com" },
  { id: "m3", name: "박희원", crews: ["부스터 러닝크루", "수원마라톤"], email: null },
  { id: "m4", name: "이교직", crews: ["원스텝"], email: "coach@onesteptc.com" },
  { id: "m5", name: "김하나", crews: [], email: "hana@example.com" },
];

test("회원 연관검색 — 이름 시작 우선 · 이름/크루/이메일 매칭 · 최대 개수", () => {
  const byKim = pr.searchPlanRequestMembers(MEMBERS, "김", 8);
  assert.deepEqual(byKim.map((m) => m.name), ["김유나", "김유리", "김하나"]);

  assert.deepEqual(pr.searchPlanRequestMembers(MEMBERS, "부스터", 8).map((m) => m.id).sort(), ["m1", "m3"]);
  assert.deepEqual(pr.searchPlanRequestMembers(MEMBERS, "YUNA@", 8).map((m) => m.id), ["m1"]);
  assert.deepEqual(pr.searchPlanRequestMembers(MEMBERS, "부스터 김유나", 8).map((m) => m.id), ["m1"]);
  assert.equal(pr.searchPlanRequestMembers(MEMBERS, "없는사람", 8).length, 0);
  assert.equal(pr.searchPlanRequestMembers(MEMBERS, "김", 2).length, 2);
  assert.equal(pr.searchPlanRequestMembers(MEMBERS, "", 8).length, 5);
});

const RACES = [
  { id: "r1", title: "2027 서울 마라톤", date: "2027-03-21", region: "서울", distances: ["풀", "10km"] },
  { id: "r2", title: "2027 경주 벚꽃 마라톤", date: "2027-04-04", region: "경북", distances: ["하프", "10km", "5km"] },
  { id: "r3", title: "2027 제주 국제 마라톤", date: "2027-05-30", region: "제주", distances: ["풀", "하프", "10km", "5km"] },
];

test("대회 연관검색 — 대회명·지역 토큰 매칭, 날짜순 유지, 최대 개수", () => {
  assert.deepEqual(pr.searchPlanRequestRaces(RACES, "서울").map((r) => r.id), ["r1"]);
  assert.deepEqual(pr.searchPlanRequestRaces(RACES, "마라톤").map((r) => r.id), ["r1", "r2", "r3"]);
  assert.deepEqual(pr.searchPlanRequestRaces(RACES, "경북 벚꽃").map((r) => r.id), ["r2"]);
  assert.deepEqual(pr.searchPlanRequestRaces(RACES, "2027.05").map((r) => r.id), ["r3"]);
  assert.equal(pr.searchPlanRequestRaces(RACES, "마라톤", 2).length, 2);
  assert.equal(pr.searchPlanRequestRaces(RACES, "없음").length, 0);
});

test("대회 종목 → 신청 종목 자동 선택 — 지금 종목 유지 우선, 없으면 대회 첫 종목", () => {
  assert.deepEqual(pr.eventKeysFromRaceDistances(["풀", "하프", "10km", "5km"]), ["full", "half", "10k", "5k"]);
  assert.deepEqual(pr.eventKeysFromRaceDistances(["하프", "10km", "5km"]), ["half", "10k", "5k"]);
  assert.deepEqual(pr.eventKeysFromRaceDistances(["21.1km"]), ["half"]);
  assert.equal(pr.eventFromRaceDistances(["하프", "10km", "5km"], "full"), "half");
  assert.equal(pr.eventFromRaceDistances(["하프", "10km", "5km"], "10k"), "10k");
  assert.equal(pr.eventFromRaceDistances(["풀", "10km"], "5k"), "full");
  assert.equal(pr.eventFromRaceDistances([], "5k"), "5k");
  assert.equal(pr.eventFromRaceDistances(["팀마라톤1500K"], "half"), "half");
});

/* ------------------------------------------------------------------ */
/*  3) 신청서 입력 검증                                                  */
/* ------------------------------------------------------------------ */

const VALID_BODY = {
  name: "  김유나  ",
  heightCm: "168",
  weightKg: "55.4",
  goalEvent: "full",
  goalSeconds: 3 * 3600 + 30 * 60,
  goalRaceName: "2027 서울 마라톤",
  goalRaceDate: "2027-03-21",
  goalRaceId: "df3eb5c4-e38b-41bc-924d-975a82143677",
  pointDays: ["화", "목"],
  memo: " 첫 마라톤이에요 ",
};

test("신청서 검증 — 정상 입력은 정리된 값으로 통과", () => {
  const v = pr.validatePlanRequestInput(VALID_BODY, { todayKey: TODAY });
  assert.equal(v.ok, true);
  assert.deepEqual(v.value, {
    name: "김유나",
    heightCm: 168,
    weightKg: 55.4,
    goalEvent: "full",
    goalSeconds: 12600,
    goalRaceName: "2027 서울 마라톤",
    goalRaceDate: "2027-03-21",
    goalRaceId: "df3eb5c4-e38b-41bc-924d-975a82143677",
    pointDays: ["화", "목"],
    memo: "첫 마라톤이에요",
  });
  // 대회 선택 없이도 통과 (자유 입력 · 선택 항목)
  const free = pr.validatePlanRequestInput(
    { name: "홍길동", heightCm: 175, weightKg: 70, goalEvent: "10k", goalSeconds: 45 * 60, pointDays: ["수"] },
    { todayKey: TODAY },
  );
  assert.equal(free.ok, true);
  assert.equal(free.value.goalRaceName, null);
  assert.equal(free.value.goalRaceDate, null);
  assert.equal(free.value.goalRaceId, null);
  assert.equal(free.value.memo, null);
});

test("신청서 검증 — 이름·키/체중·종목·목표 기록·대회 날짜·요일·메모 오류 안내", () => {
  const bad = (patch) => pr.validatePlanRequestInput({ ...VALID_BODY, ...patch }, { todayKey: TODAY });

  assert.match(bad({ name: "  " }).error, /이름을 입력해 주세요/);
  assert.match(bad({ heightCm: 100 }).error, /키는 120~220cm/);
  assert.match(bad({ heightCm: "" }).error, /키는 120~220cm/);
  assert.match(bad({ weightKg: 250 }).error, /체중은 30~200kg/);
  assert.match(bad({ goalEvent: "marathon" }).error, /목표 종목을 선택해 주세요/);
  assert.match(bad({ goalSeconds: 0 }).error, /목표 기록/);
  // 풀 세계기록 하한(1:59:30)보다 빠른 목표 기록은 거부
  assert.match(bad({ goalSeconds: 3600 }).error, /목표 기록: .*세계기록보다 빠른/);
  assert.match(bad({ goalRaceDate: "2027-02-30" }).error, /목표 대회 날짜를 확인/);
  assert.match(bad({ goalRaceDate: "2026-12-30" }).error, /오늘 이후로 골라 주세요/);

  const consecutive = bad({ pointDays: ["토", "일"] });
  assert.equal(consecutive.ok, false);
  assert.equal(consecutive.error, pr.CONSECUTIVE_POINT_DAY_MESSAGE);
  assert.equal(bad({ pointDays: [] }).error, pr.MIN_POINT_DAYS_MESSAGE);
  assert.equal(bad({ pointDays: ["월", "수", "금", "일"] }).error, pr.MAX_POINT_DAYS_MESSAGE);
  assert.match(bad({ memo: "가".repeat(201) }).error, /메모는 200자 이내/);
  assert.match(bad({ goalRaceName: "가".repeat(61) }).error, /목표 대회 이름은 60자 이내/);
});

/* ------------------------------------------------------------------ */
/*  4) 저장 레코드 · crew_site_settings JSONB 추가/삭제 · 가짜 DB         */
/* ------------------------------------------------------------------ */

function makeRecord(id, overrides = {}) {
  const v = pr.validatePlanRequestInput(VALID_BODY, { todayKey: TODAY });
  return pr.buildPlanRequestRecord(v.value, {
    id,
    createdAt: "2026-12-31T06:00:00.000Z",
    memberId: "m1",
    ...overrides,
  });
}

test("레코드 생성 · id 형식 · 설정 값(version 1)", () => {
  const rec = makeRecord("pr_1");
  assert.equal(rec.memberId, "m1");
  assert.equal(rec.name, "김유나");
  assert.match(pr.newPlanRequestId(1700000000000, () => 0.5), /^pr_[0-9a-z]+_[0-9a-z]{7}$/);
  assert.deepEqual(pr.planRequestsSettingValue([rec]), { version: 1, requests: [rec] });
  assert.equal(pr.formatPlanRequestGoalLine(rec), "풀 3:30:00");
  assert.equal(pr.formatGoalTimeLabel(45 * 60), "45:00");
});

test("목록 추가 — 최신이 맨 앞 · 중복 id 교체 · 상한 초과 시 오래된 것부터 버림", () => {
  let list = [];
  for (let i = 1; i <= 5; i += 1) {
    const res = pr.addPlanRequestToList(list, makeRecord(`pr_${i}`), 3);
    list = res.list;
  }
  assert.deepEqual(list.map((r) => r.id), ["pr_5", "pr_4", "pr_3"]);
  const dup = pr.addPlanRequestToList(list, { ...makeRecord("pr_4"), name: "김유나2" }, 3);
  assert.deepEqual(dup.list.map((r) => r.id), ["pr_4", "pr_5", "pr_3"]);
  assert.equal(dup.list[0].id, "pr_4");
  assert.equal(dup.list[0].name, "김유나2");
  assert.equal(dup.list.length, 3);
});

test("저장 값 정리 — { requests } · 배열 · 깨진 항목은 조용히 건너뜀", () => {
  const rec = makeRecord("pr_1");
  assert.deepEqual(pr.normalizeStoredPlanRequests(pr.planRequestsSettingValue([rec])), [rec]);
  assert.deepEqual(pr.normalizeStoredPlanRequests([rec]), [rec]);
  assert.deepEqual(pr.normalizeStoredPlanRequests(null), []);
  assert.deepEqual(pr.normalizeStoredPlanRequests({ requests: "nope" }), []);
  const messy = pr.normalizeStoredPlanRequests({
    version: 1,
    requests: [
      { ...rec, pointDays: ["일", "월", "수"] },
      { id: "", name: "x" },
      null,
      { id: "pr_2", name: "  ", goalEvent: "full" },
      { id: "pr_3", name: "박희원", goalEvent: "weird", goalSeconds: "2700", heightCm: "172", weightKg: "66.66", pointDays: "화" },
    ],
  });
  assert.equal(messy.length, 2);
  assert.deepEqual(messy[0].pointDays, ["월", "수", "일"]);
  assert.equal(messy[1].id, "pr_3");
  assert.equal(messy[1].goalEvent, "full");
  assert.equal(messy[1].goalSeconds, 2700);
  assert.equal(messy[1].weightKg, 66.7);
  assert.deepEqual(messy[1].pointDays, []);
  assert.equal(messy[1].goalRaceDate, null);
});

test("목록에서 삭제 — 있으면 제거 · 없으면 removed:false", () => {
  const list = [makeRecord("pr_1"), makeRecord("pr_2")];
  const removed = pr.removePlanRequestFromList(list, "pr_1");
  assert.equal(removed.removed, true);
  assert.deepEqual(removed.list.map((r) => r.id), ["pr_2"]);
  const missing = pr.removePlanRequestFromList(list, "nope");
  assert.equal(missing.removed, false);
  assert.equal(missing.list.length, 2);
});

/** crew_site_settings 전용 가짜 DB — load(select/eq/maybeSingle) · upsert 만 지원 */
function makeFakeSettingsDb(initialValue = null, opts = {}) {
  let stored = initialValue == null ? null : { key: pr.PLAN_REQUESTS_SETTING_KEY, value: initialValue };
  const db = {
    from(table) {
      assert.equal(table, "crew_site_settings");
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => {
                  if (opts.loadError) return { data: null, error: opts.loadError };
                  return { data: stored, error: null };
                },
              };
            },
          };
        },
        upsert: async (payload) => {
          if (opts.upsertError) return { error: opts.upsertError };
          stored = payload;
          return { error: null };
        },
      };
    },
  };
  return { db, stored: () => stored };
}

test("서버 저장/불러오기/삭제 (가짜 DB) — 신청 저장 → 불러오기 → 삭제 → 잔존 0건", async () => {
  const fake = makeFakeSettingsDb(null);
  const loaded0 = await srv.loadStoredPlanRequests(fake.db);
  assert.deepEqual(loaded0, { requests: [], storage: "db" });

  const rec1 = makeRecord("pr_1");
  const saved1 = await srv.appendStoredPlanRequest(fake.db, rec1);
  assert.deepEqual(saved1, { ok: true, count: 1, dropped: 0 });
  assert.equal(fake.stored().key, "training_plan_requests");
  assert.equal(fake.stored().value.version, 1);

  const rec2 = makeRecord("pr_2");
  const saved2 = await srv.appendStoredPlanRequest(fake.db, rec2);
  assert.equal(saved2.ok, true);
  assert.equal(saved2.count, 2);

  const loaded1 = await srv.loadStoredPlanRequests(fake.db);
  assert.equal(loaded1.storage, "db");
  assert.deepEqual(loaded1.requests.map((r) => r.id), ["pr_2", "pr_1"]);

  const del = await srv.deleteStoredPlanRequest(fake.db, "pr_2");
  assert.deepEqual(del, { ok: true, removed: true, count: 1 });
  const delMissing = await srv.deleteStoredPlanRequest(fake.db, "pr_2");
  assert.deepEqual(delMissing, { ok: true, removed: false, count: 1 });

  const del2 = await srv.deleteStoredPlanRequest(fake.db, "pr_1");
  assert.deepEqual(del2, { ok: true, removed: true, count: 0 });
  const loaded2 = await srv.loadStoredPlanRequests(fake.db);
  assert.equal(loaded2.requests.length, 0);
});

test("저장소 장애 — 테이블 없음(42P01)·upsert 오류는 503 안내로 조용히 처리", async () => {
  const missing = makeFakeSettingsDb(null, { loadError: { code: "42P01", message: "relation does not exist" } });
  const loaded = await srv.loadStoredPlanRequests(missing.db);
  assert.deepEqual(loaded, { requests: [], storage: "unavailable" });
  const appended = await srv.appendStoredPlanRequest(missing.db, makeRecord("pr_1"));
  assert.equal(appended.ok, false);
  assert.equal(appended.status, 503);
  const deleted = await srv.deleteStoredPlanRequest(missing.db, "pr_1");
  assert.equal(deleted.ok, false);
  assert.equal(deleted.status, 503);

  const failing = makeFakeSettingsDb(null, { upsertError: { code: "500", message: "boom" } });
  const res = await srv.appendStoredPlanRequest(failing.db, makeRecord("pr_1"));
  assert.equal(res.ok, false);
  assert.equal(res.status, 503);
});

/* ------------------------------------------------------------------ */
/*  5) 회원 프로필 — PB · 나이 · 성별 · 최근 주간 마일리지                  */
/* ------------------------------------------------------------------ */

test("PB 4종 → 가장 높은 VDOT 기준 현재 기록 (오입력 '1:48' 하프는 걸러짐)", () => {
  // 풀 3:49:22 · 하프 1:43:00 · 10k 45:00 → 가장 높은 VDOT 기준은 10k 45:00 (VDOT 이 가장 높은 기록)
  const pb = pr.memberPbFromFields({ pbFull: "3:49:22", pbHalf: "1:43:00", pb10k: "45:00", pb5k: null });
  assert.ok(pb);
  assert.equal(pb.distance, "10k");
  assert.equal(pb.seconds, 2700);
  assert.equal(pb.label, "10K 45:00");

  // "1:48" (하프)은 1분 48초 = 세계기록보다 빨라 제외 → 10k 46:30 만 유효
  const invalidHalf = pr.memberPbFromFields({ pbHalf: "1:48", pb10k: "46:30" });
  assert.ok(invalidHalf);
  assert.equal(invalidHalf.distance, "10k");
  assert.equal(invalidHalf.seconds, 2790);
  assert.equal(invalidHalf.label, "10K 46:30");

  assert.equal(pr.memberPbFromFields({ pb5k: null, pb10k: null, pbHalf: null, pbFull: null }), null);
  assert.equal(pr.memberPbFromFields({ pbFull: "abc" }), null);
});

test("나이 · 성별 — birth_date6 + gender_digit 기준 만 나이, 범위 밖이면 null", () => {
  assert.equal(pr.memberAgeFromBirth("900408", "2", "2026-12-31"), 36);
  assert.equal(pr.memberAgeFromBirth("910612", "2", "2026-12-31"), 35);
  assert.equal(pr.memberAgeFromBirth("861213", "1", "2026-12-31"), 40);
  assert.equal(pr.memberAgeFromBirth("861213", "1", "2026-12-12"), 39);
  assert.equal(pr.memberAgeFromBirth(null, null, TODAY), null);
  assert.equal(pr.memberAgeFromBirth("20150101", "3", TODAY), null); // 10세 미만
  assert.equal(pr.memberGenderFromDigit("1"), "male");
  assert.equal(pr.memberGenderFromDigit("3"), "male");
  assert.equal(pr.memberGenderFromDigit("2"), "female");
  assert.equal(pr.memberGenderFromDigit("4"), "female");
  assert.equal(pr.memberGenderFromDigit(null), null);
});

test("최근 주간 마일리지 — 오늘 포함 7일 합계(km), 5km 미만·없음이면 null, 250 상한", () => {
  const logs = [
    { activity_date: "2026-12-31", distance_km: 10.3 },
    { activity_date: "2026-12-29", distance_km: "8.2" },
    { activity_date: "2026-12-25", distance_km: 5 }, // 7일 창(12/25~12/31) 안
    { activity_date: "2026-12-24", distance_km: 100 }, // 창 밖 — 제외
    { activity_date: "2027-01-01", distance_km: 100 }, // 미래 — 제외
  ];
  assert.equal(pr.recentWeeklyKmFromLogs(logs, TODAY), 23.5);
  assert.equal(pr.recentWeeklyKmFromLogs([{ activity_date: "2026-12-31", distance_km: 3 }], TODAY), null);
  assert.equal(pr.recentWeeklyKmFromLogs([], TODAY), null);
  assert.equal(pr.recentWeeklyKmFromLogs(null, TODAY), null);
  assert.equal(
    pr.recentWeeklyKmFromLogs([{ activity_date: "2026-12-31", distance_km: 400 }], TODAY),
    250,
  );
});

/* ------------------------------------------------------------------ */
/*  6) 신청서 → /pace/planner 자동 세팅                                  */
/* ------------------------------------------------------------------ */

test("불러오기 — 이름·종목·목표 기록·키·체중·요일 + 대회일이 마지막 날이 되는 기간 계산", () => {
  const rec = makeRecord("pr_1");
  const { patch, raceDate, weeks, note } = pr.buildPlannerPatchFromPlanRequest(
    { ...rec, member: null },
    { todayKey: TODAY },
  );
  assert.equal(patch.athleteName, "김유나");
  assert.equal(patch.goalDistance, "full");
  assert.equal(patch.goalSeconds, 12600);
  assert.equal(patch.heightCm, 168);
  assert.equal(patch.weightKg, 55.4);
  assert.deepEqual(patch.pointDays, ["화", "목"]);
  assert.equal(raceDate, "2027-03-21");
  // 오늘(2026-12-31) → 2027-03-21 = 81일 → floor(81/7) = 11주
  assert.equal(weeks, 11);
  assert.equal(patch.weeksOverride, 11);
  assert.equal(patch.duration, "3m"); // 13주 프리셋과 가장 가까움
  assert.equal(patch.startDate, kst.addDaysToDateKey("2027-03-21", -(11 * 7 - 1)));
  // 시작일 + (주수×7 − 1) = 대회일 (플래너 마지막 날 = 레이스 데이)
  assert.equal(kst.addDaysToDateKey(patch.startDate, weeks * 7 - 1), raceDate);
  // 회원 미매칭 → 현재 기록·주간 마일리지·나이를 비운다
  assert.equal(patch.currentDistance, null);
  assert.equal(patch.currentSeconds, null);
  assert.equal(patch.weeklyKm, null);
  assert.equal(patch.age, null);
  assert.match(note, /풀 3:30:00/);
  assert.match(note, /대회일 2027-03-21 기준 11주/);
});

test("불러오기 — 대회일 없음: 기간·시작일은 건드리지 않음 · 5k·짧은 대회는 4주~26주로 보정", () => {
  const base = pr.validatePlanRequestInput(
    { name: "홍길동", heightCm: 175, weightKg: 70, goalEvent: "5k", goalSeconds: 20 * 60, pointDays: ["수"] },
    { todayKey: TODAY },
  );
  const rec = pr.buildPlanRequestRecord(base.value, { id: "pr_9", createdAt: "", memberId: null });
  const noRace = pr.buildPlannerPatchFromPlanRequest(rec, { todayKey: TODAY });
  assert.equal(noRace.raceDate, null);
  assert.equal(noRace.weeks, null);
  assert.equal(noRace.patch.startDate, undefined);
  assert.equal(noRace.patch.weeksOverride, null);
  assert.equal(noRace.patch.duration, undefined);
  assert.deepEqual(noRace.patch.pointDays, ["수", "일"]); // 1일 → normalizePointDays 가 2일로 보완

  // 대회가 4주 미만으로 임박 → 최소 4주
  const soon = pr.buildPlannerPatchFromPlanRequest(
    { ...rec, goalRaceDate: "2027-01-10" },
    { todayKey: TODAY },
  );
  assert.equal(soon.weeks, 4);
  assert.equal(soon.patch.startDate, kst.addDaysToDateKey("2027-01-10", -27));

  // 대회가 26주보다 멀다 → 최대 26주
  const far = pr.buildPlannerPatchFromPlanRequest(
    { ...rec, goalRaceDate: "2028-06-01" },
    { todayKey: TODAY },
  );
  assert.equal(far.weeks, 26);
  assert.equal(far.patch.startDate, kst.addDaysToDateKey("2028-06-01", -(26 * 7 - 1)));
});

test("불러오기 — 매칭 회원이 있으면 현재 기록(PB)·주간 마일리지·나이·성별도 함께 세팅", () => {
  const rec = makeRecord("pr_1");
  const member = {
    id: "m1",
    name: "김유나",
    crews: ["부스터 러닝크루"],
    email: "yuna@example.com",
    age: 35,
    gender: "female",
    pb: { distance: "half", seconds: 6180, label: "하프 1:43:00" },
    weeklyKm: 42.5,
  };
  const { patch, note } = pr.buildPlannerPatchFromPlanRequest({ ...rec, member }, { todayKey: TODAY });
  assert.equal(patch.currentDistance, "half");
  assert.equal(patch.currentSeconds, 6180);
  assert.equal(patch.weeklyKm, 42.5);
  assert.equal(patch.age, 35);
  assert.equal(patch.gender, "female");
  assert.match(note, /현재 기록 하프 1:43:00/);
  assert.match(note, /주간 42\.5km/);
});

/* ------------------------------------------------------------------ */
/*  7) 관리자 API 401/403 게이트 (라우트가 실제로 검사하는지)              */
/* ------------------------------------------------------------------ */

test("관리자 신청 API 접근 정책 — 비로그인 401 · 일반 회원 403 · 총관리자 허용", () => {
  assert.equal(access.resolveAdminTrainingPlanAccess({ hasSession: false, platformRole: "admin" }), "login");
  assert.deepEqual(access.adminTrainingPlanAccessError({ hasSession: false }), {
    status: 401,
    error: "로그인이 필요합니다.",
  });
  assert.equal(access.resolveAdminTrainingPlanAccess({ hasSession: true, platformRole: "member" }), "forbidden");
  assert.equal(access.adminTrainingPlanAccessError({ hasSession: true, platformRole: "member" })?.status, 403);
  assert.equal(access.adminTrainingPlanAccessError({ hasSession: true, platformRole: null })?.status, 403);
  assert.equal(access.resolveAdminTrainingPlanAccess({ hasSession: true, platformRole: "admin" }), "ok");
  assert.equal(access.adminTrainingPlanAccessError({ hasSession: true, platformRole: "admin" }), null);
});

test("관리자 라우트 소스 — requireSession + adminTrainingPlanAccessError 게이트 · 비밀번호/토큰 노출 없음", () => {
  const listRoute = readFileSync(path.join(root, "app/api/admin/plan-requests/route.ts"), "utf8");
  const deleteRoute = readFileSync(path.join(root, "app/api/admin/plan-requests/[id]/route.ts"), "utf8");
  const publicRoute = readFileSync(path.join(root, "app/api/plan-requests/route.ts"), "utf8");

  for (const src of [listRoute, deleteRoute]) {
    assert.match(src, /requireSession\(\)/);
    assert.match(src, /adminTrainingPlanAccessError\(/);
    assert.match(src, /platform_role/);
  }
  assert.match(listRoute, /export async function GET/);
  assert.match(deleteRoute, /export async function DELETE/);
  // 공개 신청 라우트 — 레이트리밋 + 검증 + 세션(선택)으로 memberId 연결, 요청 body의 memberId를 신뢰하지 않는다
  assert.match(publicRoute, /enforceRateLimit\(request, "plan-request:submit"\)/);
  assert.match(publicRoute, /validatePlanRequestInput\(/);
  assert.match(publicRoute, /getSession\(\)/);
  assert.doesNotMatch(publicRoute, /body\.memberId/);
  // 새 SQL·마이그레이션 없음 — crew_site_settings JSONB 사용
  assert.match(readFileSync(path.join(root, "lib/plan-requests-server.ts"), "utf8"), /crew_site_settings/);
});
