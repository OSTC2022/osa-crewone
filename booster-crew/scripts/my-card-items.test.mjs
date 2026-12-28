/**
 * MY CARD 「카드에 표시할 항목」 7종 · 기본 신발(마일리지 박스 아이콘) · PB 신었던 신발 · 대회 검색 단위 테스트
 *   실행: node --test scripts/my-card-items.test.mjs   (booster-crew 폴더에서)
 *
 *  · 표시 항목 7종: 한 줄 소개 · 대표 PB · 마일리지 · VDOT · 내 뱃지 · 팔로워 · 소속 크루
 *      (2026-12-28 최근 러닝 · 대표 신발 제거 — 저장값에 남은 `recentRun`/`shoe` 는 무해하게 무시)
 *  · 기존 회원(displayVersion 없음) → 7종 모두 ON (기본 OFF 항목 없음)
 *  · 기본 신발(is_default) 1켤레 → 마일리지 박스 운동화 아이콘 툴팁 데이터, 없으면 null
 *  · MY CARD 뱃지 줄 — 대표 크루 엠블럼 1개 + 기존 뱃지 최대 3개(1순위부터) + `+N`(전체 − 표시 수) · 대표 크루 1개 선택
 *  · PB 달성 대회 정보(pb_details JSONB) — 대회명·날짜·신었던 신발(shoe)
 *  · 다가오는 대회 간략 검색 — 이름·지역 매칭 + D-XX 계산
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  CARD_DISPLAY_DEFAULT_HIDDEN,
  CARD_DISPLAY_ITEMS,
  CARD_DISPLAY_SCHEMA_VERSION,
  isCardDisplayItemHidden,
  normalizeCardDisplayState,
  toggleCardDisplayItem,
} from "../lib/card-display-items.ts";
import { pickMyCardDefaultShoe } from "../lib/my-card-items.ts";
import { pickMiniRowBadges } from "../lib/badges.ts";
import { pickProfileCrewMembership } from "../lib/member-profile-crew.ts";
import { normalizePbDetails, pbDetailFor } from "../lib/pb.ts";
import { formatDdayText, searchUpcomingMarathons } from "../lib/marathon-search.ts";

test("표시 항목 7종 — 기존 6종 + 소속 크루 (최근 러닝·대표 신발 제거)", () => {
  assert.equal(CARD_DISPLAY_ITEMS.length, 7);
  assert.deepEqual(
    CARD_DISPLAY_ITEMS.map((i) => i.id),
    ["bio", "pb", "mileage", "vdot", "badges", "social", "crew"],
  );
  const byId = Object.fromEntries(CARD_DISPLAY_ITEMS.map((i) => [i.id, i.label]));
  assert.equal(byId.crew, "소속 크루");
  assert.equal(byId.recentRun, undefined);
  assert.equal(byId.shoe, undefined);
});

test("기존 회원(displayVersion 없음) — 7종 모두 ON (기본 OFF 항목 없음)", () => {
  assert.deepEqual([...CARD_DISPLAY_DEFAULT_HIDDEN], []);
  const legacy = normalizeCardDisplayState([], undefined);
  assert.equal(legacy.displayVersion, CARD_DISPLAY_SCHEMA_VERSION);
  assert.deepEqual(legacy.hidden, []);
  assert.equal(isCardDisplayItemHidden(legacy, "bio"), false);
  assert.equal(isCardDisplayItemHidden(legacy, "crew"), false);
  assert.equal(isCardDisplayItemHidden(legacy, "badges"), false);

  // 기존에 끈 항목(hidden: ["bio","social"])은 그대로 끈 채 유지
  const legacy2 = normalizeCardDisplayState(["bio", "social"], undefined);
  assert.equal(isCardDisplayItemHidden(legacy2, "bio"), true);
  assert.equal(isCardDisplayItemHidden(legacy2, "social"), true);
  assert.equal(isCardDisplayItemHidden(legacy2, "crew"), false);
});

test("제거된 항목(recentRun · shoe)이 저장값에 남아 있어도 무해하게 무시", () => {
  const legacy = normalizeCardDisplayState(["recentRun", "shoe"], undefined);
  assert.deepEqual(legacy.hidden, []);
  assert.equal(legacy.displayVersion, 2);
  assert.equal(isCardDisplayItemHidden(legacy, "crew"), false);

  const mixed = normalizeCardDisplayState(["recentRun", "crew", "shoe"], 2);
  assert.deepEqual(mixed.hidden, ["crew"]);
  assert.equal(isCardDisplayItemHidden(mixed, "crew"), true);
  // 토글 결과에도 recentRun·shoe 는 다시 들어가지 않는다
  const toggled = toggleCardDisplayItem({ hidden: ["shoe"], displayVersion: 2 }, "crew");
  assert.deepEqual(toggled, { hidden: ["crew"], displayVersion: 2 });
});

test("저장값 없는 신규 회원(undefined/null/비배열)도 동일 기본값", () => {
  for (const raw of [undefined, null, "bad", [], {}]) {
    const state = normalizeCardDisplayState(raw, undefined);
    assert.equal(isCardDisplayItemHidden(state, "crew"), false);
    assert.equal(isCardDisplayItemHidden(state, "bio"), false);
    assert.deepEqual(state.hidden, []);
  }
});

test("새 항목 토글 → 저장(displayVersion 2) → 다시 정규화해도 유지", () => {
  // 기존 회원이 '소속 크루'를 끄고 저장
  const crewOff = toggleCardDisplayItem(normalizeCardDisplayState([], undefined), "crew");
  assert.deepEqual(crewOff, { hidden: ["crew"], displayVersion: 2 });
  const crewOffReparsed = normalizeCardDisplayState(crewOff.hidden, crewOff.displayVersion);
  assert.equal(isCardDisplayItemHidden(crewOffReparsed, "crew"), true, "끈 소속 크루 유지");
  assert.equal(isCardDisplayItemHidden(crewOffReparsed, "badges"), false);

  // 다시 켜면 hidden 에서 빠진다
  const crewOn = toggleCardDisplayItem(crewOffReparsed, "crew");
  assert.deepEqual(crewOn, { hidden: [], displayVersion: 2 });
  const crewOnReparsed = normalizeCardDisplayState(crewOn.hidden, crewOn.displayVersion);
  assert.equal(isCardDisplayItemHidden(crewOnReparsed, "crew"), false);
});

test("알 수 없는 id·중복은 버린다", () => {
  const state = normalizeCardDisplayState(["crew", "bogus", 123, "crew", "recentRun"], 2);
  assert.deepEqual(state.hidden, ["crew"]);
  assert.equal(isCardDisplayItemHidden(state, "crew"), true);
  assert.equal(isCardDisplayItemHidden(state, "badges"), false);
});

test("pickMyCardDefaultShoe — 기본 신발(is_default 활성) 1켤레만, 없으면 null", () => {
  const shoes = [
    { brand: "Nike", model: "Alphafly 3", nickname: null, status: "active", isDefault: false, totalKm: 120.5 },
    { brand: "ASICS", model: "Superblast 3", nickname: "장거리용", status: "active", isDefault: true, totalKm: "412.34" },
    { brand: "Old", model: "Retired", nickname: null, status: "retired", isDefault: false, totalKm: 700 },
  ];
  const picked = pickMyCardDefaultShoe(shoes);
  assert.deepEqual(picked, {
    name: "장거리용",
    brand: "ASICS",
    model: "Superblast 3",
    nickname: "장거리용",
    totalKm: 412.3,
  });
  // 별칭이 없으면 "브랜드 모델"
  const full = pickMyCardDefaultShoe([{ ...shoes[0], isDefault: true, totalKm: null }]);
  assert.equal(full?.name, "Nike Alphafly 3");
  assert.equal(full?.totalKm, null);
  // 기본 신발이 없으면 아이콘 미표시
  assert.equal(pickMyCardDefaultShoe([shoes[0], shoes[2]]), null);
  // 기본 신발이 은퇴했거나 목록이 비어도 null
  assert.equal(pickMyCardDefaultShoe([{ ...shoes[1], status: "retired", isDefault: true }]), null);
  assert.equal(pickMyCardDefaultShoe([]), null);
  assert.equal(pickMyCardDefaultShoe(null), null);
});

/** MY CARD 뱃지 줄 — 대표 크루 엠블럼 1개 + 기존 뱃지 최대 3개 + `+N`(전체 − 표시 수) */
test("pickMiniRowBadges (max=3 · MY CARD) — 고른 대표 뱃지 순서대로 3개, 모자라면 상위 등급으로 채움", () => {
  const badges = [
    { id: "a", priority: 10, earned: true },
    { id: "b", priority: 30, earned: true },
    { id: "c", priority: 20, earned: true },
    { id: "d", priority: 40, earned: true },
    { id: "x", priority: 99, earned: false },
  ];
  // 예전 3개 저장값 그대로 3개 표시
  assert.deepEqual(pickMiniRowBadges(badges, 3, ["a", "b", "c"]).map((b) => b.id), ["a", "b", "c"]);
  // 고른 뱃지가 1개뿐이면 나머지 자리는 상위 등급으로 채운다
  assert.deepEqual(pickMiniRowBadges(badges, 3, ["a"]).map((b) => b.id), ["a", "d", "b"]);
  // 아무것도 안 고르면 상위 등급 3개
  assert.deepEqual(pickMiniRowBadges(badges, 3, []).map((b) => b.id), ["d", "b", "c"]);
  // 고른 뱃지 중 미획득은 제외
  assert.deepEqual(pickMiniRowBadges(badges, 3, ["x", "c"]).map((b) => b.id), ["c", "d", "b"]);
  // 획득 뱃지 17개 중 3개 표시 → +14
  const seventeen = Array.from({ length: 17 }, (_, i) => ({ id: `b${i}`, priority: i, earned: true }));
  assert.equal(seventeen.filter((b) => b.earned).length - pickMiniRowBadges(seventeen, 3, undefined).length, 14);
  // 획득 뱃지 0개
  assert.deepEqual(pickMiniRowBadges([{ id: "x", priority: 99, earned: false }], 3, ["x"]), []);
});

test("PB 달성 대회 정보 — 신었던 신발(shoe) 정규화·보존", () => {
  const details = normalizePbDetails({
    full: { race: " 2026 서울 국제마라톤 ", date: "2026-03-15", shoe: " Nike Vaporfly 3 " },
    half: { shoe: "ASICS Metaspeed Sky" },
    "10k": { race: "   ", date: "", shoe: "   " },
  });
  assert.deepEqual(details.full, { race: "2026 서울 국제마라톤", date: "2026-03-15", shoe: "Nike Vaporfly 3" });
  // 대회명·날짜가 비어 있어도 신발만 있으면 유지
  assert.deepEqual(details.half, { race: null, date: null, shoe: "ASICS Metaspeed Sky" });
  // 전부 비어 있으면 종목 제거
  assert.equal(details["10k"], undefined);
  // 대표 PB 종목 조회 — shoe 포함
  const full = pbDetailFor(details, "full");
  assert.equal(full?.shoe, "Nike Vaporfly 3");
  assert.equal(full?.race, "2026 서울 국제마라톤");
  // 예전 저장값(shoe 없음)도 그대로 동작
  const old = normalizePbDetails({ full: { race: "구 대회", date: "2024-01-01" } });
  assert.equal(old.full?.shoe, null);
  // 비어 있으면 null
  assert.equal(pbDetailFor({}, "full"), null);
});

test("formatDdayText — D-XX · D-DAY · D+XX", () => {
  assert.equal(formatDdayText(18), "D-18");
  assert.equal(formatDdayText(0), "D-DAY");
  assert.equal(formatDdayText(-3), "D+3");
});

test("searchUpcomingMarathons — 오늘 이후 대회만, 이름·지역 토큰 매칭, 최대 개수 제한", () => {
  const rows = [
    { id: "5", title: "2026 서울 하프", event_date: "2026-01-01", region: "서울", location_label: "한강공원" },
    { id: "1", title: "2026 서울 국제마라톤", event_date: "2026-03-15", region: "서울", location_label: "광화문" },
    { id: "2", title: "2026 부산 러닝 페스티벌", event_date: "2026-04-05", region: "부산", location_label: "시청 앞" },
    { id: "3", title: "지난 서울 마라톤", event_date: "2025-12-01", region: "서울", location_label: "여의도" },
    { id: "4", title: "대구 국제마라톤", event_date: "2026-05-10", region: "대구", location_label: "동대구역" },
  ];
  const today = "2026-01-01";
  // 빈 검색어 → 오늘 이후 다가오는 대회를 날짜순으로
  assert.deepEqual(
    searchUpcomingMarathons(rows, "", today).map((e) => e.id),
    ["5", "1", "2", "4"],
  );
  // '서울' 검색 → 지난 대회(3) 제외 · 서울 포함(5, 1)만 D-Day 와 함께
  const seoul = searchUpcomingMarathons(rows, "서울", today);
  assert.deepEqual(seoul.map((e) => e.id), ["5", "1"]);
  assert.equal(seoul[0].dday, "D-DAY");
  assert.equal(seoul[0].dateLabel, "2026.01.01");
  assert.equal(seoul[1].dday, "D-73");
  assert.equal(seoul[1].dateLabel, "2026.03.15");
  // 지역 매칭 + 공백 토큰 AND 매칭
  assert.deepEqual(searchUpcomingMarathons(rows, "부산 러닝", today).map((e) => e.id), ["2"]);
  assert.deepEqual(searchUpcomingMarathons(rows, "대구", today).map((e) => e.id), ["4"]);
  // 결과 없음
  assert.deepEqual(searchUpcomingMarathons(rows, "제주", today), []);
  // 최대 개수 제한
  assert.equal(searchUpcomingMarathons(rows, "", today, 2).length, 2);
});

test("pickProfileCrewMembership — 크루 2개 이상이면 대표 크루 1개 (⭐ 대항전 대표 → 주 크루 → 먼저 가입한 승인 크루)", () => {
  const onestep = { crewId: "onestep", crew: { name: "원스텝" }, joinStatus: "approved", isPrimary: false, isCompetitionCrew: false, joinedAt: "2026-12-22" };
  const booster = { crewId: "booster", crew: { name: "부스터 러닝크루" }, joinStatus: "approved", isPrimary: true, isCompetitionCrew: true, joinedAt: "2026-12-21" };
  assert.equal(pickProfileCrewMembership([onestep, booster])?.crew.name, "부스터 러닝크루");
  // 대항전 대표가 원스텝이면 원스텝
  assert.equal(
    pickProfileCrewMembership([{ ...onestep, isCompetitionCrew: true }, { ...booster, isCompetitionCrew: false }])?.crew.name,
    "원스텝",
  );
  // 대항전 대표가 없으면 주 크루
  assert.equal(
    pickProfileCrewMembership([onestep, { ...booster, isCompetitionCrew: false }])?.crew.name,
    "부스터 러닝크루",
  );
  // 둘 다 아니면 먼저 가입한 승인 크루
  assert.equal(
    pickProfileCrewMembership([onestep, { ...booster, isPrimary: false, isCompetitionCrew: false }])?.crew.name,
    "원스텝",
  );
  // 승인된 크루가 없으면 호출부(홈·계정)가 승인 목록만 넘기므로 빈 목록 → null → 카드에서 엠블럼 숨김
  assert.equal(pickProfileCrewMembership([]), null);
  // 승인된 소속이 없고 승인 대기만 있는 목록은 폴백으로 승인 대기 소속을 돌려준다(문서화된 4순위)
  assert.equal(pickProfileCrewMembership([{ ...onestep, joinStatus: "pending" }])?.crew.name, "원스텝");
});
