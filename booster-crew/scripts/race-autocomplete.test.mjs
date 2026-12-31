/**
 * /my-plan 「내 대회 설정」 — 공용 대회 이름 입력 연관검색(메인 대회 직접 입력 · 서브 대회) 단위 테스트
 *   실행: node --test scripts/race-autocomplete.test.mjs   (booster-crew 폴더에서)
 *
 *  · 공백 무시 부분 일치: "수원경기" · "수원 경기" 모두 "2027 수원 경기 10km 마라톤" 매칭
 *  · 지역명 검색("서울" 등) · 없는 대회는 빈 결과(자유 입력 유지)
 *  · 2순위 글자 순서 일치(예: "수원경기" → "수원시 경기마라톤")는 부분 일치 뒤에
 *  · 서브 대회 모드: 메인 대회 날짜 당일·이후 제외 · 메인 대회 자신 제외 · 다른 서브 날짜 제외
 *  · 종목 자동 채움: 메인(full→half→10km, 현재 종목 유지 우선) · 서브(10km→하프→기타)
 *  · 결과 최대 8개 · 날짜 오름차순
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  formatRaceDistanceLabels,
  mainEventForDistances,
  normalizeRaceQuery,
  searchRaceOptions,
  subDistanceForDistances,
} from "../lib/race-autocomplete.ts";

const OPTIONS = [
  { id: "r-seoul-1", title: "2027 서울 국제마라톤", date: "2027-04-18", region: "서울", distances: ["full", "10km"] },
  { id: "r-suwon", title: "2027 수원 경기 10km 마라톤", date: "2027-02-21", region: "경기 수원", distances: ["10km", "5km"] },
  { id: "r-suwon-city", title: "2027 수원시 경기마라톤", date: "2027-03-14", region: "경기", distances: ["half"] },
  { id: "r-dongtan", title: "2027 동탄 하프마라톤", date: "2027-03-07", region: "경기 화성", distances: ["half", "10km"] },
  { id: "r-busan", title: "2027 부산 국제마라톤", date: "2027-05-16", region: "부산", distances: ["full"] },
  { id: "r-newyear", title: "2027 신년 10km 레이스", date: "2027-01-17", region: "서울", distances: ["10km"] },
];

test("공백 무시 부분 일치 — '수원경기' · '수원 경기' 모두 같은 대회를 찾는다", () => {
  assert.equal(normalizeRaceQuery(" 수원 경기 "), "수원경기");
  const noSpace = searchRaceOptions(OPTIONS, "수원경기", { mode: "main" });
  const withSpace = searchRaceOptions(OPTIONS, "수원 경기", { mode: "main" });
  // 1순위 부분 일치 r-suwon · 2순위 글자 순서 일치 r-suwon-city(수원시 경기마라톤) — 날짜 오름차순
  assert.deepEqual(noSpace.map((r) => r.id), ["r-suwon", "r-suwon-city"]);
  assert.deepEqual(withSpace.map((r) => r.id), ["r-suwon", "r-suwon-city"]);
});

test("지역명·부분 문자열 검색 — '서울' · '하프' · 대소문자/공백 혼합", () => {
  const seoul = searchRaceOptions(OPTIONS, "서울", { mode: "main" });
  assert.deepEqual(seoul.map((r) => r.id), ["r-newyear", "r-seoul-1"]); // 날짜 오름차순
  const half = searchRaceOptions(OPTIONS, " 하프 ", { mode: "main" });
  assert.deepEqual(half.map((r) => r.id), ["r-dongtan"]);
  // 제목의 공백을 지운 검색어도 통째로 일치
  assert.deepEqual(searchRaceOptions(OPTIONS, "서울국제", { mode: "main" }).map((r) => r.id), ["r-seoul-1"]);
});

test("2순위 글자 순서 일치 — 부분 일치가 없을 때만 뒤에 붙는다", () => {
  // 부분 일치가 하나도 없는 검색어(수원시경마)는 글자 순서 일치로만 잡힌다
  const fuzzy = searchRaceOptions(OPTIONS, "수원시경마", { mode: "main" });
  assert.deepEqual(fuzzy.map((r) => r.id), ["r-suwon-city"]);
  const exact = searchRaceOptions(OPTIONS, "수원시경기", { mode: "main" });
  assert.deepEqual(exact.map((r) => r.id), ["r-suwon-city"]);
});

test("목록에 없는 대회 — 빈 결과(직접 입력 유지)", () => {
  assert.deepEqual(searchRaceOptions(OPTIONS, "없는대회이름", { mode: "main" }), []);
  assert.deepEqual(searchRaceOptions(OPTIONS, "zzzz", { mode: "sub", mainDate: "2027-04-25" }), []);
});

test("빈 검색어 — 날짜 오름차순으로 최대 8개", () => {
  const all = searchRaceOptions(OPTIONS, "", { mode: "main" });
  assert.deepEqual(all.map((r) => r.date), ["2027-01-17", "2027-02-21", "2027-03-07", "2027-03-14", "2027-04-18", "2027-05-16"]);
  const many = Array.from({ length: 12 }, (_, i) => ({
    id: `m-${i}`,
    title: `대회 ${i}`,
    date: `2027-01-${String(i + 1).padStart(2, "0")}`,
    region: "서울",
    distances: ["10km"],
  }));
  assert.equal(searchRaceOptions(many, "", { mode: "main" }).length, 8);
  assert.equal(searchRaceOptions(many, "", { mode: "main", limit: 20 }).length, 12);
});

test("서브 대회 모드 — 메인 대회 날짜 당일·이후 제외 · 메인 대회 자신 제외", () => {
  const sub = searchRaceOptions(OPTIONS, "", {
    mode: "sub",
    mainDate: "2027-04-18",
    mainRaceId: "r-seoul-1",
    mainName: "2027 서울 국제마라톤",
  });
  // r-seoul-1(당일) · r-busan(이후) 제외 — 메인 대회 전 4개만
  assert.deepEqual(sub.map((r) => r.id), ["r-newyear", "r-suwon", "r-dongtan", "r-suwon-city"]);
  // id 가 없어도 같은 날 · 같은 이름이면 메인 대회 제외
  const byName = searchRaceOptions(OPTIONS, "서울", {
    mode: "sub",
    mainDate: "2027-04-18",
    mainName: "2027 서울 국제마라톤",
  });
  assert.deepEqual(byName.map((r) => r.id), ["r-newyear"]);
  // 이미 다른 서브 대회에 넣은 날짜는 제외
  const dedup = searchRaceOptions(OPTIONS, "", {
    mode: "sub",
    mainDate: "2027-04-18",
    excludeDates: ["2027-01-17"],
  });
  assert.deepEqual(dedup.map((r) => r.id), ["r-suwon", "r-dongtan", "r-suwon-city"]);
});

test("메인 대회 종목 자동 채움 — 풀 → 하프 → 10km 우선, 지금 고른 종목이 있으면 유지", () => {
  assert.equal(mainEventForDistances(["full", "10km"], "10k"), "10k"); // 현재 10km 유지
  assert.equal(mainEventForDistances(["full", "10km"], "half"), "full"); // 하프 없음 → 풀
  assert.equal(mainEventForDistances(["half", "10km"], "full"), "half"); // 풀 없음 → 하프
  assert.equal(mainEventForDistances(["10km"], "full"), "10k");
  assert.equal(mainEventForDistances(["5km"], "full"), null); // 맞는 종목 없음 → 기존 유지
  assert.equal(mainEventForDistances([], null), null);
});

test("서브 대회 종목 자동 채움 — 10km → 하프 → 기타", () => {
  assert.equal(subDistanceForDistances(["full", "half", "10km"]), "10k");
  assert.equal(subDistanceForDistances(["half", "10km"]), "10k");
  assert.equal(subDistanceForDistances(["full", "half"]), "half");
  assert.equal(subDistanceForDistances(["full"]), "other");
  assert.equal(subDistanceForDistances(["5km"]), "other");
  assert.equal(subDistanceForDistances([]), "other");
});

test("종목 라벨 — 결과 줄 표시용", () => {
  assert.equal(formatRaceDistanceLabels(["10km", "5km"]), "10km · 5km");
  assert.equal(formatRaceDistanceLabels(["half", "10km"]), "하프 · 10km");
  assert.equal(formatRaceDistanceLabels(["full", "10km"]), "풀 · 10km");
  assert.equal(formatRaceDistanceLabels([]), "");
});
