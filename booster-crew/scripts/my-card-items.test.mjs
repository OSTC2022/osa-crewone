/**
 * MY CARD 「카드에 표시할 항목」 9종(최근 러닝 · 소속 크루 · 대표 신발 추가) 단위 테스트
 *   실행: node --test scripts/my-card-items.test.mjs   (booster-crew 폴더에서)
 *
 *  · 기존 회원(저장값에 displayVersion 없음) → 기존 6종 + 최근 러닝 + 소속 크루 ON · 대표 신발만 OFF
 *  · 새 항목을 켜고 저장한 값(displayVersion 2, hidden 제외) → 다시 정규화해도 그대로 유지(하위호환)
 *  · 최근 러닝 한 줄 요약 · 대표 신발 선택 로직
 *  · MY CARD 뱃지 줄 — 대표 크루 엠블럼 1개 + 기존 뱃지 1개(1순위) + `+N`(전체 − 1) · 대표 크루 1개 선택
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
import {
  buildMyCardRecentRun,
  canShowMyCardRecentRun,
  formatMyCardPace,
  formatMyCardRunClock,
  pickMyCardShoeName,
} from "../lib/my-card-items.ts";
import { pickMiniRowBadges } from "../lib/badges.ts";
import { pickProfileCrewMembership } from "../lib/member-profile-crew.ts";

test("표시 항목 9종 — 기존 6종 + 최근 러닝 · 소속 크루 · 대표 신발", () => {
  assert.equal(CARD_DISPLAY_ITEMS.length, 9);
  assert.deepEqual(
    CARD_DISPLAY_ITEMS.map((i) => i.id),
    ["bio", "pb", "mileage", "vdot", "badges", "social", "recentRun", "crew", "shoe"],
  );
  const byId = Object.fromEntries(CARD_DISPLAY_ITEMS.map((i) => [i.id, i.label]));
  assert.equal(byId.recentRun, "최근 러닝");
  assert.equal(byId.crew, "소속 크루");
  assert.equal(byId.shoe, "대표 신발");
});

test("기존 회원(displayVersion 없음) — 기존 6종 + 최근 러닝 + 소속 크루 ON, 대표 신발만 OFF", () => {
  assert.deepEqual([...CARD_DISPLAY_DEFAULT_HIDDEN], ["shoe"]);
  const legacy = normalizeCardDisplayState([], undefined);
  assert.equal(legacy.displayVersion, CARD_DISPLAY_SCHEMA_VERSION);
  assert.deepEqual([...legacy.hidden].sort(), ["shoe"]);
  assert.equal(isCardDisplayItemHidden(legacy, "bio"), false);
  assert.equal(isCardDisplayItemHidden(legacy, "recentRun"), false);
  assert.equal(isCardDisplayItemHidden(legacy, "crew"), false);
  assert.equal(isCardDisplayItemHidden(legacy, "shoe"), true);

  // 기존에 끈 항목(hidden: ["bio","social"])은 그대로 끈 채 유지
  const legacy2 = normalizeCardDisplayState(["bio", "social"], undefined);
  assert.equal(isCardDisplayItemHidden(legacy2, "bio"), true);
  assert.equal(isCardDisplayItemHidden(legacy2, "social"), true);
  assert.equal(isCardDisplayItemHidden(legacy2, "recentRun"), false);
  assert.equal(isCardDisplayItemHidden(legacy2, "crew"), false);
  assert.equal(isCardDisplayItemHidden(legacy2, "shoe"), true);
});

test("저장값 없는 신규 회원(undefined/null/비배열)도 동일 기본값", () => {
  for (const raw of [undefined, null, "bad", [], {}]) {
    const state = normalizeCardDisplayState(raw, undefined);
    assert.equal(isCardDisplayItemHidden(state, "recentRun"), false);
    assert.equal(isCardDisplayItemHidden(state, "crew"), false);
    assert.equal(isCardDisplayItemHidden(state, "shoe"), true);
    assert.equal(isCardDisplayItemHidden(state, "bio"), false);
  }
});

test("새 항목 토글 → 저장(displayVersion 2) → 다시 정규화해도 유지", () => {
  // 기존 회원이 '대표 신발'만 켜고 저장 (hidden 에서 shoe 제거, displayVersion 2)
  const legacy = normalizeCardDisplayState([], undefined);
  const toggled = toggleCardDisplayItem(legacy, "shoe");
  assert.deepEqual(toggled, { hidden: [], displayVersion: 2 });
  const reparsed = normalizeCardDisplayState(toggled.hidden, toggled.displayVersion);
  assert.equal(isCardDisplayItemHidden(reparsed, "crew"), false, "소속 크루 유지");
  assert.equal(isCardDisplayItemHidden(reparsed, "shoe"), false, "켠 대표 신발 유지");
  assert.equal(isCardDisplayItemHidden(reparsed, "recentRun"), false);

  // '소속 크루'를 끄고 저장 — 토글은 기본값을 펼친 뒤 그 항목만 뒤집는다
  const crewOff = toggleCardDisplayItem(legacy, "crew");
  assert.deepEqual(crewOff, { hidden: ["crew", "shoe"], displayVersion: 2 });
  const crewOffReparsed = normalizeCardDisplayState(crewOff.hidden, crewOff.displayVersion);
  assert.equal(isCardDisplayItemHidden(crewOffReparsed, "crew"), true, "끈 소속 크루 유지");
  assert.equal(isCardDisplayItemHidden(crewOffReparsed, "shoe"), true);

  // 구버전 상태에서 바로 토글해도 기본값을 펼친 뒤 그 항목만 뒤집는다
  assert.deepEqual(toggleCardDisplayItem({ hidden: [] }, "shoe"), { hidden: [], displayVersion: 2 });

  // 셋 다 켠 경우 (displayVersion 2, hidden [])
  const allOn = normalizeCardDisplayState([], 2);
  assert.equal(isCardDisplayItemHidden(allOn, "recentRun"), false);
  assert.equal(isCardDisplayItemHidden(allOn, "crew"), false);
  assert.equal(isCardDisplayItemHidden(allOn, "shoe"), false);
  assert.deepEqual(toggleCardDisplayItem({ hidden: [], displayVersion: 2 }, "shoe"), { hidden: ["shoe"], displayVersion: 2 });

  // 최근 러닝을 끈 경우
  const recentOff = normalizeCardDisplayState(["recentRun"], 2);
  assert.equal(isCardDisplayItemHidden(recentOff, "recentRun"), true);
  assert.equal(isCardDisplayItemHidden(recentOff, "crew"), false);
});

test("알 수 없는 id·중복은 버린다", () => {
  const state = normalizeCardDisplayState(["crew", "bogus", 123, "crew"], 2);
  assert.deepEqual(state.hidden, ["crew"]);
  assert.equal(isCardDisplayItemHidden(state, "crew"), true);
  assert.equal(isCardDisplayItemHidden(state, "shoe"), false);
});

test("formatMyCardRunClock · formatMyCardPace", () => {
  assert.equal(formatMyCardRunClock(3600), "1:00:00");
  assert.equal(formatMyCardRunClock(2900), "48:20");
  assert.equal(formatMyCardRunClock(59), "0:59");
  assert.equal(formatMyCardRunClock(0), null);
  assert.equal(formatMyCardPace(263), "4'23\"");
  assert.equal(formatMyCardPace(59.6), "1'00\"");
  assert.equal(formatMyCardPace(null), null);
});

test("buildMyCardRecentRun — 12/26 13.71km 1시간 → '12.26 · 13.71km · 4'23\"/km · 1:00:00'", () => {
  const r = buildMyCardRecentRun({ activity_date: "2026-12-26", distance_km: "13.71", duration_seconds: 3600 });
  assert.ok(r);
  assert.equal(r.dateLabel, "12.26");
  assert.equal(r.distanceLabel, "13.71");
  assert.equal(r.paceLabel, "4'23\"");
  assert.equal(r.durationLabel, "1:00:00");
  assert.equal(r.summary, "12.26 · 13.71km · 4'23\"/km · 1:00:00");
});

test("buildMyCardRecentRun — 시간 없는 직접 입력 기록은 페이스·시간 생략", () => {
  const r = buildMyCardRecentRun({ activity_date: "2026-12-25", distance_km: 5.2, duration_seconds: null });
  assert.equal(r.summary, "12.25 · 5.2km");
});

test("buildMyCardRecentRun — 기록 없음/거리 0/날짜 이상 → null (카드에서 숨김)", () => {
  assert.equal(buildMyCardRecentRun(null), null);
  assert.equal(buildMyCardRecentRun({}), null);
  assert.equal(buildMyCardRecentRun({ activity_date: "2026-12-26", distance_km: 0 }), null);
  assert.equal(buildMyCardRecentRun({ activity_date: "bad", distance_km: 5 }), null);
});

test("canShowMyCardRecentRun — 항목 OFF·기록 없음·타인 화면 비공개면 숨김, 본인 화면 비공개는 표시", () => {
  const base = { hidden: false, hasRun: true, viewerIsSelf: true, recordsPublic: true };
  assert.equal(canShowMyCardRecentRun(base), true);
  assert.equal(canShowMyCardRecentRun({ ...base, hidden: true }), false);
  assert.equal(canShowMyCardRecentRun({ ...base, hasRun: false }), false);
  // 비공개 — 본인 화면에서는 그대로 보인다
  assert.equal(canShowMyCardRecentRun({ ...base, recordsPublic: false }), true);
  // 비공개 — 타인에게 보여줄 때는 숨긴다
  assert.equal(canShowMyCardRecentRun({ ...base, recordsPublic: false, viewerIsSelf: false }), false);
  // 공개 — 타인 화면에서도 보인다
  assert.equal(canShowMyCardRecentRun({ ...base, viewerIsSelf: false }), true);
});

test("pickMyCardShoeName — 기본 신발 우선, 없으면 첫 활성, 은퇴뿐/없음 → null", () => {
  const shoes = [
    { brand: "Nike", model: "Alphafly 3", nickname: null, status: "active", isDefault: false },
    { brand: "ASICS", model: "Superblast 3", nickname: null, status: "active", isDefault: true },
    { brand: "Old", model: "Retired", nickname: null, status: "retired", isDefault: false },
  ];
  assert.equal(pickMyCardShoeName(shoes), "ASICS Superblast 3");
  assert.equal(pickMyCardShoeName([shoes[0]]), "Nike Alphafly 3");
  assert.equal(
    pickMyCardShoeName([{ brand: "Nike", model: "Pegasus", nickname: "출근용", status: "active", isDefault: false }]),
    "출근용",
  );
  assert.equal(pickMyCardShoeName([shoes[2]]), null);
  assert.equal(pickMyCardShoeName([]), null);
  assert.equal(pickMyCardShoeName(null), null);
});

/** MY CARD 뱃지 줄 — 대표 크루 엠블럼 1개 + 기존 뱃지 최대 1개(1순위) + `+N`(전체 − 1) */
test("pickMiniRowBadges (max=1) — 고른 대표 뱃지 1순위 1개만, 없으면 상위 등급 1개", () => {
  const badges = [
    { id: "a", priority: 10, earned: true },
    { id: "b", priority: 30, earned: true },
    { id: "c", priority: 20, earned: true },
    { id: "d", priority: 99, earned: false },
  ];
  // 예전 3개 저장값([a, b, c])도 맨 앞 1개(a)만 카드에 표시
  assert.deepEqual(pickMiniRowBadges(badges, 1, ["a", "b", "c"]).map((b) => b.id), ["a"]);
  // 고른 뱃지가 미획득이면 상위 등급 1개
  assert.deepEqual(pickMiniRowBadges(badges, 1, ["d"]).map((b) => b.id), ["b"]);
  // 아무것도 안 고르면 상위 등급 1개
  assert.deepEqual(pickMiniRowBadges(badges, 1, []).map((b) => b.id), ["b"]);
  assert.deepEqual(pickMiniRowBadges(badges, 1, undefined).map((b) => b.id), ["b"]);
  // 획득 뱃지 0개
  assert.deepEqual(pickMiniRowBadges([{ id: "d", priority: 99, earned: false }], 1, ["d"]), []);
  // 나머지 획득 수 = 전체 − 1
  assert.equal(badges.filter((b) => b.earned).length - 1, 2);
});

test("pickMiniRowBadges (max=3) — 고른 뱃지 1개여도 나머지 자리는 상위 등급으로 채운다", () => {
  const badges = [
    { id: "a", priority: 10, earned: true },
    { id: "b", priority: 30, earned: true },
    { id: "c", priority: 20, earned: true },
    { id: "d", priority: 40, earned: true },
  ];
  assert.deepEqual(pickMiniRowBadges(badges, 3, ["a"]).map((b) => b.id), ["a", "d", "b"]);
  assert.deepEqual(pickMiniRowBadges(badges, 3, []).map((b) => b.id), ["d", "b", "c"]);
  assert.deepEqual(pickMiniRowBadges(badges, 3, ["a", "b", "c"]).map((b) => b.id), ["a", "b", "c"]);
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
