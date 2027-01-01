/**
 * 🌏 국가별(지구본 지역별) 대회 일정 필터 단위 테스트 (외부 의존성 0 — Node 내장 test runner)
 *   실행: node --test scripts/shared-marathon-country.test.mjs   (booster-crew 폴더에서)
 *
 *  · 070 마이그레이션(country·source_platform) 미적용 호환 — country 없는 행은 "KR" 로 안전하게 읽힌다
 *  · countSharedMarathonByCountry(지난 대회 제외) · 국가 필터(KR/PH/SG/MY 분리) · 0건 국가 판정(폴백 버튼 조건)
 *  · KR 시/도 region 필터는 KR 을 볼 때만 적용 · 시드 중복 제거(DB 행 우선) · 지구본 국가 변경 시 기본 필터 계산
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  SHARED_MARATHON_COUNTRY_CODES,
  SHARED_MARATHON_DEFAULT_FILTERS,
  SHARED_MARATHON_LEGACY_COUNTRY,
  countSharedMarathonByCountry,
  filterSharedMarathonEvents,
  filterUnlistedSeedEvents,
  isSharedMarathonCountry,
  isSharedMarathonCountryEmpty,
  normalizeSharedMarathonCountry,
  normalizeSharedRaceTitleKey,
  resolveSharedMarathonPlatform,
  sharedMarathonCountryFields,
  sharedRaceTitleKeysMatch,
  shouldShowSharedMarathonRegionFilter,
} from "../lib/shared-marathon-country.ts";

/** 화면용 대회 이벤트(필터에 필요한 필드만) */
function ev(over = {}) {
  return {
    id: over.id ?? "e",
    country: over.country,
    is_past: false,
    is_signed_up: false,
    region: "",
    distances: ["10km"],
    title: "Race",
    location_label: "",
    organizer: null,
    event_date_label: "01/01",
    ...over,
  };
}

const EVENTS = [
  // 070 적용 후 KR 행
  ev({ id: "kr-1", country: "KR", region: "서울", title: "서울마라톤", location_label: "잠실", distances: ["full"] }),
  // 070 미적용(레거시) KR 행 — country 없음
  ev({ id: "kr-legacy", region: "경기", title: "오산 러닝", location_label: "오산", distances: ["half"] }),
  // 레거시 해외 행 — country 가 없으면 KR 로 본다(기존 화면 유지)
  ev({ id: "kr-legacy-overseas", region: "해외", title: "동경 마라톤", location_label: "Tokyo", distances: ["full"] }),
  ev({ id: "ph-1", country: "PH", region: "Metro Manila", title: "Ayala Philippine Marathon 2027", location_label: "Makati", distances: ["half", "full"], is_signed_up: true }),
  ev({ id: "sg-1", country: "SG", region: "Singapore", title: "2XU Compression Run Singapore 2027", location_label: "F1 Pit Building", distances: ["half"] }),
  ev({ id: "my-1", country: "MY", region: "Selangor", title: "Subang Jaya Half Marathon 2027", location_label: "Arena MBSJ", distances: ["half"] }),
  // 지난 대회 — 칩 건수·기본 목록에서 빠진다
  ev({ id: "ph-past", country: "PH", region: "Metro Manila", title: "Old PH Race", is_past: true }),
];

test("국가 코드 목록은 KR·PH·SG·MY 이고 레거시 기본값은 KR", () => {
  assert.deepEqual([...SHARED_MARATHON_COUNTRY_CODES], ["KR", "PH", "SG", "MY"]);
  assert.equal(SHARED_MARATHON_LEGACY_COUNTRY, "KR");
  assert.equal(SHARED_MARATHON_DEFAULT_FILTERS.country, "KR");
  assert.equal(SHARED_MARATHON_DEFAULT_FILTERS.region, "전체");
  assert.equal(isSharedMarathonCountry("PH"), true);
  assert.equal(isSharedMarathonCountry("ph"), false, "대문자 코드만 허용");
  assert.equal(isSharedMarathonCountry("JP"), false);
  assert.equal(isSharedMarathonCountry(null), false);
});

test("070 미적용 호환 — country 가 없으면(undefined·null·빈 값·미지원 코드) 모두 KR", () => {
  assert.equal(normalizeSharedMarathonCountry(undefined), "KR");
  assert.equal(normalizeSharedMarathonCountry(null), "KR");
  assert.equal(normalizeSharedMarathonCountry(""), "KR");
  assert.equal(normalizeSharedMarathonCountry("   "), "KR");
  assert.equal(normalizeSharedMarathonCountry("jp"), "KR");
  assert.equal(normalizeSharedMarathonCountry("PH"), "PH");
  assert.equal(normalizeSharedMarathonCountry(" ph "), "PH", "공백·소문자 허용");
  assert.equal(normalizeSharedMarathonCountry("sg"), "SG");
  // 컬럼이 아예 없는 DB 행 모양({})
  assert.deepEqual(sharedMarathonCountryFields({}), { country: "KR", source_platform: null });
  assert.deepEqual(sharedMarathonCountryFields(undefined), { country: "KR", source_platform: null });
  assert.deepEqual(sharedMarathonCountryFields({ country: null, source_platform: null }), {
    country: "KR",
    source_platform: null,
  });
  assert.deepEqual(sharedMarathonCountryFields({ country: "MY", source_platform: "  Howei  " }), {
    country: "MY",
    source_platform: "Howei",
  });
  // source_platform 정규화 — 빈 값 null · 60자 제한
  assert.equal(resolveSharedMarathonPlatform(undefined), null);
  assert.equal(resolveSharedMarathonPlatform("   "), null);
  assert.equal(resolveSharedMarathonPlatform("Race Roster"), "Race Roster");
  assert.equal(resolveSharedMarathonPlatform("x".repeat(90)).length, 60);
});

test("국가 칩 건수 — 다가오는 대회만 세고 지난 대회는 빠진다", () => {
  const counts = countSharedMarathonByCountry(EVENTS);
  assert.deepEqual(counts, { ALL: 6, KR: 3, PH: 1, SG: 1, MY: 1 });
  // 빈 목록은 모두 0
  assert.deepEqual(countSharedMarathonByCountry([]), { ALL: 0, KR: 0, PH: 0, SG: 0, MY: 0 });
  // country 가 없는 레거시 행도 KR 로 집계
  assert.deepEqual(countSharedMarathonByCountry([ev({ country: undefined })]), { ALL: 1, KR: 1, PH: 0, SG: 0, MY: 0 });
});

test("지구본 국가가 기본 필터 — KR 은 레거시(국가 없는) 행까지, PH/SG/MY 는 그 국가만", () => {
  const kr = filterSharedMarathonEvents(EVENTS, { country: "KR" });
  assert.deepEqual(kr.map((e) => e.id), ["kr-1", "kr-legacy", "kr-legacy-overseas"]);

  const ph = filterSharedMarathonEvents(EVENTS, { country: "PH" });
  assert.deepEqual(ph.map((e) => e.id), ["ph-1"]);

  const sg = filterSharedMarathonEvents(EVENTS, { country: "SG" });
  assert.deepEqual(sg.map((e) => e.id), ["sg-1"]);

  const my = filterSharedMarathonEvents(EVENTS, { country: "MY" });
  assert.deepEqual(my.map((e) => e.id), ["my-1"]);

  // 전체(글로벌) 보기 — 모든 국가의 다가오는 대회
  const all = filterSharedMarathonEvents(EVENTS, { country: "ALL" });
  assert.deepEqual(all.map((e) => e.id), ["kr-1", "kr-legacy", "kr-legacy-overseas", "ph-1", "sg-1", "my-1"]);

  // 필터를 생략하면 기본값(KR)
  assert.deepEqual(filterSharedMarathonEvents(EVENTS, {}).map((e) => e.id), ["kr-1", "kr-legacy", "kr-legacy-overseas"]);
});

test("한국 시/도 region 필터는 KR 을 볼 때만 — 다른 국가·전체 보기에서는 무시된다", () => {
  assert.equal(shouldShowSharedMarathonRegionFilter("KR"), true);
  assert.equal(shouldShowSharedMarathonRegionFilter("ALL"), false);
  assert.equal(shouldShowSharedMarathonRegionFilter("PH"), false);
  assert.equal(shouldShowSharedMarathonRegionFilter("SG"), false);
  assert.equal(shouldShowSharedMarathonRegionFilter("MY"), false);

  // KR + 서울 → 서울 대회만
  assert.deepEqual(filterSharedMarathonEvents(EVENTS, { country: "KR", region: "서울" }).map((e) => e.id), ["kr-1"]);
  // KR + 기타 → region 이 비어 있거나 "기타" 인 행만 (기존 규칙 그대로)
  const withEtc = [...EVENTS, ev({ id: "kr-etc", country: "KR", region: "기타", title: "기타 대회" })];
  assert.deepEqual(filterSharedMarathonEvents(withEtc, { country: "KR", region: "기타" }).map((e) => e.id), ["kr-etc"]);
  assert.deepEqual(filterSharedMarathonEvents(EVENTS, { country: "KR", region: "기타" }).map((e) => e.id), []);
  // PH + 서울(남아 있던 KR 지역값) → 지역 필터는 적용되지 않는다
  assert.deepEqual(filterSharedMarathonEvents(EVENTS, { country: "PH", region: "서울" }).map((e) => e.id), ["ph-1"]);
  assert.deepEqual(filterSharedMarathonEvents(EVENTS, { country: "ALL", region: "서울" }).length, 6);
});

test("검색어·종목·내 참여·지난 대회 포함 필터가 국가 필터와 함께 동작한다", () => {
  // 검색어: 도시·주 이름 (해외 국가는 region select 대신 검색어)
  assert.deepEqual(filterSharedMarathonEvents(EVENTS, { country: "MY", query: "subang" }).map((e) => e.id), ["my-1"]);
  assert.deepEqual(filterSharedMarathonEvents(EVENTS, { country: "PH", query: "manila" }).map((e) => e.id), ["ph-1"]);
  assert.deepEqual(filterSharedMarathonEvents(EVENTS, { country: "PH", query: "seoul" }).map((e) => e.id), []);
  // 종목
  assert.deepEqual(filterSharedMarathonEvents(EVENTS, { country: "PH", distance: "full" }).map((e) => e.id), ["ph-1"]);
  assert.deepEqual(filterSharedMarathonEvents(EVENTS, { country: "PH", distance: "5km" }).map((e) => e.id), []);
  // 내 참여
  assert.deepEqual(filterSharedMarathonEvents(EVENTS, { country: "ALL", myOnly: true }).map((e) => e.id), ["ph-1"]);
  // 지난 대회 포함
  assert.deepEqual(filterSharedMarathonEvents(EVENTS, { country: "PH", includePast: true }).map((e) => e.id), ["ph-1", "ph-past"]);
  assert.deepEqual(filterSharedMarathonEvents(EVENTS, { country: "ALL", includePast: true }).length, 7);
});

test("0건 국가 판정 — 0건이면 isSharedMarathonCountryEmpty=true → 전체 보기 버튼을 노출한다", () => {
  const counts = countSharedMarathonByCountry(EVENTS);
  assert.equal(isSharedMarathonCountryEmpty(counts, "KR"), false);
  assert.equal(isSharedMarathonCountryEmpty(counts, "PH"), false);
  assert.equal(isSharedMarathonCountryEmpty(counts, "ALL"), false, "전체는 0건 폴백 대상이 아니다");

  // 예: 아직 PH 대회가 하나도 등록되지 않은 상태(시드도 DB 도 없음)
  const emptyPh = countSharedMarathonByCountry(EVENTS.filter((e) => e.country !== "PH"));
  assert.equal(emptyPh.PH, 0);
  assert.equal(isSharedMarathonCountryEmpty(emptyPh, "PH"), true);
  // 전체 보기로 전환하면 다른 국가 대회가 그대로 보인다(빈 화면 아님)
  assert.ok(filterSharedMarathonEvents(EVENTS.filter((e) => e.country !== "PH"), { country: "ALL" }).length > 0);
  assert.equal(isSharedMarathonCountryEmpty(countSharedMarathonByCountry([]), "KR"), true);
});

test("시드 중복 제거 — 같은 source_key 또는 같은 접수 URL 이 DB 에 있으면 시드를 건너뛴다", () => {
  const dbEvents = [
    { source_key: "PH:raceroster:ayala-philippine-marathon-2027", registration_url: "https://raceroster.com/events/2027/167164/ayala-philippine-marathon-2027" },
    { source_key: "KR:json:123", registration_url: "https://example-kr-race.kr/apply" },
    { source_key: null, registration_url: "https://www.jomrun.com/event/Borneo-Runfest" },
  ];
  const seeds = [
    { source_key: "PH:raceroster:ayala-philippine-marathon-2027", registration_url: "https://raceroster.com/events/2027/167164/ayala-philippine-marathon-2027" },
    { source_key: "PH:pinoyfitness:davao-international-marathon-2027", registration_url: null },
    { source_key: "MY:jomrun:borneo-runfest", registration_url: "https://www.jomrun.com/event/Borneo-Runfest" },
    { source_key: "SG:justrunlah-connect:2xu-compression-run-singapore-2027", registration_url: "https://connect.justrunlah.com/event/2xu-compression-run-singapore-2027/" },
  ];
  const picked = filterUnlistedSeedEvents(dbEvents, seeds).map((s) => s.source_key);
  assert.deepEqual(picked, [
    "PH:pinoyfitness:davao-international-marathon-2027",
    "SG:justrunlah-connect:2xu-compression-run-singapore-2027",
  ]);
  // DB 가 비어 있으면 시드 전부
  assert.equal(filterUnlistedSeedEvents([], seeds).length, 4);
  // registration_url 이 없는 시드는 URL 의 빈 값으로 중복 처리되지 않는다
  assert.equal(
    filterUnlistedSeedEvents([{ source_key: null, registration_url: null }], [{ source_key: "X:1", registration_url: null }]).length,
    1,
  );
});

test("시드 중복 제거(제목+날짜) — 접수 URL 이 달라도 같은 국가·같은 날·제목 유사면 시드를 숨긴다 (2XU · TDC)", () => {
  const dbEvents = [
    {
      source_key: "SG:runsociety:2xu-compression-run-2027",
      registration_url: "https://2xurun.com/registration/",
      country: "SG",
      event_date: "2027-03-21",
      title: "2XU Compression Run 2027",
    },
    {
      source_key: "SG:runsociety:total-defence-challenge-2027",
      registration_url: "https://totaldefencechallenge.com/register",
      country: "SG",
      event_date: "2027-02-15",
      title: "Total Defence Challenge 2027",
    },
  ];
  const seeds = [
    {
      source_key: "SG:justrunlah-connect:2xu-compression-run-singapore-2027",
      registration_url: "https://connect.justrunlah.com/event/2xu-compression-run-singapore-2027/",
      country: "SG",
      event_date: "2027-03-21",
      title: "2XU Compression Run Singapore 2027",
    },
    {
      source_key: "SG:official:total-defence-challenge-2027",
      registration_url: "https://totaldefencechallenge.com/",
      country: "SG",
      event_date: "2027-02-15",
      title: "Total Defence Challenge 2027",
    },
    {
      source_key: "SG:official:tour-de-care-2027",
      registration_url: "https://www.tourdecare.sg/",
      country: "SG",
      event_date: "2027-01-17",
      title: "Tour de Care 2027",
    },
  ];
  const picked = filterUnlistedSeedEvents(dbEvents, seeds).map((s) => s.source_key);
  assert.deepEqual(picked, ["SG:official:tour-de-care-2027"], "2XU(제목 유사) · TDC(제목 일치) 시드는 숨고, 겹치지 않는 Tour de Care 는 남는다");
  // 날짜·국가가 하나라도 다르면 같은 제목이어도 숨기지 않는다
  const otherDaySeed = { ...seeds[0], source_key: "X:other-day", event_date: "2027-03-22" };
  const otherCountrySeed = { ...seeds[0], source_key: "X:other-country", country: "MY" };
  assert.equal(filterUnlistedSeedEvents(dbEvents, [otherDaySeed, otherCountrySeed]).length, 2);
  assert.equal(normalizeSharedRaceTitleKey("2XU Compression Run Singapore 2027"), "2xucompressionrunsingapore");
  assert.equal(sharedRaceTitleKeysMatch("2xucompressionrun", "2xucompressionrunsingapore"), true);
});
