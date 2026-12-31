/**
 * lib/crew-roulette.ts 단위 테스트 — 크루 마일리지·출석 룰렛 추첨판 순수 로직
 *   실행: node --test scripts/crew-roulette.test.mjs   (booster-crew 폴더에서)
 *
 *  · 룰렛 칸수: 마일리지 10km당 1칸(기본 · floor) · 출석 1회당 1칸 · 1칸 미만은 제외
 *  · 독식 방지: 1인 최대 칸수 상한(ON 일 때만) · 중복 당첨 제외(같은 기간·종목 · ON 일 때만) · 칸 비율 확률
 *  · 가중 추첨: 칸 비율대로 경계 정확(vision: 0..total-1) · 후보 없으면 null · 범위 밖 난수는 오류
 *  · 룰렛판 기하: 칸 수 비례 각도 · 당첨자 조각 정중앙에 포인터 정지(회전각 계산)
 *  · 기간: 월간/분기별 날짜 범위(윤년 포함) · 이전 기간 키 · 미래 기간 거부 · 월↔분기 전환 · 옵션 목록
 *  · 이전 기간 집계: 기간 범위 밖·타 크루원 기록 제외 (지난 달 데이터를 그대로 조회)
 *  · 1등 자동 지급 모드: 룰렛 추첨 사용 OFF(종목별) → 순위표(공동 순위) · topGroup
 *  · 설정 정규화·검증: 체크박스 모드(룰렛 사용/독식 방지) 저장값 파싱 · 잘못된 입력 거절
 *  · 이력: 영구 저장 정규화 · 최신순 · 상한 · 깨진 항목 제거 · 1등 지급(awardMode first) 처리
 *  · 크루 격리: 크루마다 다른 설정·이력 키 · 권한 판정(manage/view/none)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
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

const lib = await import("../lib/crew-roulette.ts");

const CREW_A = "aaaaaaaa-1111-4111-8111-111111111111";
const CREW_B = "bbbbbbbb-2222-4222-8222-222222222222";
const TODAY = "2026-12-31";

function member(id, name, extra = {}) {
  return { id, name, avatarUrl: null, avatarFrame: null, ...extra };
}

function cfg(over = {}) {
  return lib.parseRouletteConfig({ ...lib.DEFAULT_ROULETTE_CONFIG, ...over });
}

/* ------------------------------------------------------------------ */
/*  1. 마일리지 10km당 1칸 · 출석 1회당 1칸                            */
/* ------------------------------------------------------------------ */

test("slotsForRouletteValue — 마일리지는 기본 정확히 10km당 1칸 (floor · 소수 1자리 반올림)", () => {
  assert.equal(lib.slotsForRouletteValue("mileage", 0, 10), 0);
  assert.equal(lib.slotsForRouletteValue("mileage", 9.9, 10), 0);
  assert.equal(lib.slotsForRouletteValue("mileage", 9.94, 10), 0); // 9.9 로 반올림 → 0칸
  assert.equal(lib.slotsForRouletteValue("mileage", 10, 10), 1);
  assert.equal(lib.slotsForRouletteValue("mileage", 19.9, 10), 1);
  assert.equal(lib.slotsForRouletteValue("mileage", 29.9, 10), 2);
  assert.equal(lib.slotsForRouletteValue("mileage", 30.04, 10), 3); // 30.0 → 3칸
  assert.equal(lib.slotsForRouletteValue("mileage", 100, 10), 10);
  assert.equal(lib.slotsForRouletteValue("mileage", 100.4, 10), 10);
  // 칸 기준을 바꾸면 그 단위로
  assert.equal(lib.slotsForRouletteValue("mileage", 24, 5), 4);
  assert.equal(lib.slotsForRouletteValue("mileage", 24, 0), 2); // 잘못된 단위 → 기본 10km
  assert.equal(lib.slotsForRouletteValue("mileage", -5, 10), 0);
  assert.equal(lib.slotsForRouletteValue("mileage", Number.NaN, 10), 0);
});

test("slotsForRouletteValue — 출석은 1회당 1칸", () => {
  assert.equal(lib.slotsForRouletteValue("attendance", 0, 10), 0);
  assert.equal(lib.slotsForRouletteValue("attendance", 1, 10), 1);
  assert.equal(lib.slotsForRouletteValue("attendance", 7, 10), 7);
  assert.equal(lib.slotsForRouletteValue("attendance", 2.9, 10), 2); // 소수는 버림
  assert.equal(lib.slotsForRouletteValue("attendance", -1, 10), 0);
});

/* ------------------------------------------------------------------ */
/*  2. 독식 방지 — 1인 최대 칸수 상한 · 중복 당첨 제외                  */
/* ------------------------------------------------------------------ */

test("buildRouletteCandidates — 1칸 이상인 크루원만 후보, 확률은 칸 수 비례(합 1)", () => {
  const members = [member("a", "김철수"), member("b", "이영희"), member("c", "박민수"), member("d", "최고수")];
  const values = new Map([
    ["a", 85], // 8칸
    ["b", 30], // 3칸
    ["c", 9.5], // 0칸 — 제외
    ["d", 10], // 1칸
  ]);
  const config = cfg({ antiMonopoly: false });
  const built = lib.buildRouletteCandidates({ kind: "mileage", members, values, config });
  assert.deepEqual(
    built.candidates.map((c) => [c.memberId, c.rawSlots, c.slots]),
    [
      ["a", 8, 8],
      ["b", 3, 3],
      ["d", 1, 1],
    ],
  );
  assert.equal(built.totalSlots, 12);
  assert.ok(Math.abs(built.candidates.reduce((s, c) => s + c.probability, 0) - 1) < 1e-9);
  assert.ok(Math.abs(built.candidates[0].probability - 8 / 12) < 1e-9);
  // 1칸만 있어도 당첨 확률이 0보다 크다 — "1등 독식" 아님
  assert.ok(built.candidates[2].probability > 0);
});

test("buildRouletteCandidates — 독식 방지 ON: 1인 최대 칸수 상한이 적용되고 상한 전 칸수(rawSlots)를 보존한다", () => {
  const members = [member("a", "김철수"), member("b", "이영희")];
  const values = { a: 230, b: 35 }; // a 23칸 · b 3칸
  const capped = lib.buildRouletteCandidates({
    kind: "mileage",
    members,
    values,
    config: cfg({ antiMonopoly: true, maxSlotsPerMember: 5 }),
  });
  assert.deepEqual(
    capped.candidates.map((c) => [c.memberId, c.rawSlots, c.slots]),
    [
      ["a", 23, 5],
      ["b", 3, 3],
    ],
  );
  assert.equal(capped.totalSlots, 8);
  assert.ok(Math.abs(capped.candidates[0].probability - 5 / 8) < 1e-9);

  // 상한 0 = 무제한
  const unlimited = lib.buildRouletteCandidates({
    kind: "mileage",
    members,
    values,
    config: cfg({ antiMonopoly: true, maxSlotsPerMember: 0 }),
  });
  assert.equal(unlimited.candidates[0].slots, 23);
  assert.equal(unlimited.totalSlots, 26);

  // 독식 방지 OFF 면 상한 값이 있어도 적용하지 않는다 (무제한)
  const off = lib.buildRouletteCandidates({
    kind: "mileage",
    members,
    values,
    config: cfg({ antiMonopoly: false, maxSlotsPerMember: 5 }),
  });
  assert.equal(off.candidates[0].slots, 23);
  assert.equal(off.totalSlots, 26);
});

test("buildRouletteCandidates — 중복 당첨 제외: excludeMemberIds 는 후보에서 빠지고 excluded 에 기록된다", () => {
  const members = [member("a", "김철수"), member("b", "이영희"), member("c", "박민수")];
  const values = { a: 40, b: 25, c: 5 }; // c 는 0칸 → excluded 에도 안 들어감
  const built = lib.buildRouletteCandidates({
    kind: "mileage",
    members,
    values,
    config: cfg({ antiMonopoly: true, maxSlotsPerMember: 10 }),
    excludeMemberIds: ["a", "c"],
  });
  assert.deepEqual(
    built.candidates.map((c) => c.memberId),
    ["b"],
  );
  assert.deepEqual(built.excluded, [{ memberId: "a", name: "김철수" }]);
  assert.equal(built.totalSlots, 2);
  assert.equal(built.candidates[0].probability, 1);
});

test("buildRouletteCandidates — 출석 룰렛은 출석 횟수 1회당 1칸, 0회는 제외", () => {
  const members = [member("a", "김철수"), member("b", "이영희"), member("c", "박민수")];
  const built = lib.buildRouletteCandidates({
    kind: "attendance",
    members,
    values: { a: 5, b: 2, c: 0 },
    config: cfg({ antiMonopoly: false }),
  });
  assert.deepEqual(
    built.candidates.map((c) => [c.memberId, c.value, c.slots]),
    [
      ["a", 5, 5],
      ["b", 2, 2],
    ],
  );
  assert.equal(built.totalSlots, 7);
});

test("effectiveExcludedMemberIds — 독식 방지·중복 당첨 제외가 모두 ON 일 때만 같은 기간·종목 룰렛 당첨자를 제외한다", () => {
  const history = [
    { ...lib.buildRouletteHistoryEntry({
      id: "e1", mode: "month", period: { key: "2026-12", label: "2026년 12월" }, kind: "mileage", awardMode: "roulette",
      winner: { memberId: "a", name: "김철수", avatarUrl: null, value: 40, slots: 4 }, totalSlots: 10, participantsCount: 3, prize: null,
      drawnAt: "2026-12-20T01:00:00.000Z", config: cfg(),
    }) },
    { ...lib.buildRouletteHistoryEntry({
      id: "e2", mode: "month", period: { key: "2026-12", label: "2026년 12월" }, kind: "attendance", awardMode: "roulette",
      winner: { memberId: "b", name: "이영희", avatarUrl: null, value: 5, slots: 5 }, totalSlots: 9, participantsCount: 3, prize: null,
      drawnAt: "2026-12-20T02:00:00.000Z", config: cfg(),
    }) },
    { ...lib.buildRouletteHistoryEntry({
      id: "e3", mode: "month", period: { key: "2026-11", label: "2026년 11월" }, kind: "mileage", awardMode: "roulette",
      winner: { memberId: "c", name: "박민수", avatarUrl: null, value: 20, slots: 2 }, totalSlots: 4, participantsCount: 2, prize: null,
      drawnAt: "2026-11-20T01:00:00.000Z", config: cfg(),
    }) },
    { ...lib.buildRouletteHistoryEntry({
      id: "e4", mode: "month", period: { key: "2026-12", label: "2026년 12월" }, kind: "mileage", awardMode: "first",
      winner: { memberId: "d", name: "최고수", avatarUrl: null, value: 90, slots: 0 }, totalSlots: 0, participantsCount: 4, prize: null,
      drawnAt: "2026-12-21T01:00:00.000Z", config: cfg(),
    }) },
  ];

  const on = cfg({ antiMonopoly: true, excludePreviousWinners: true });
  assert.deepEqual(lib.effectiveExcludedMemberIds(on, history, "month", "2026-12", "mileage"), ["a"]);
  assert.deepEqual(lib.effectiveExcludedMemberIds(on, history, "month", "2026-12", "attendance"), ["b"]);
  // 다른 기간(11월)은 다른 당첨자 c 가 제외돼야 한다
  assert.deepEqual(lib.effectiveExcludedMemberIds(on, history, "month", "2026-11", "mileage"), ["c"]);
  // 1등 자동 지급(awardMode first) 이력은 룰렛 중복 당첨 제외 대상이 아니다
  assert.ok(!lib.effectiveExcludedMemberIds(on, history, "month", "2026-12", "mileage").includes("d"));

  // 독식 방지 OFF → 아무도 제외하지 않는다
  const antiOff = cfg({ antiMonopoly: false, excludePreviousWinners: true });
  assert.deepEqual(lib.effectiveExcludedMemberIds(antiOff, history, "month", "2026-12", "mileage"), []);
  // 중복 당첨 제외 OFF → 아무도 제외하지 않는다
  const exclOff = cfg({ antiMonopoly: true, excludePreviousWinners: false });
  assert.deepEqual(lib.effectiveExcludedMemberIds(exclOff, history, "month", "2026-12", "mileage"), []);
});

/* ------------------------------------------------------------------ */
/*  3. 가중 추첨 (공정 난수 경계)                                        */
/* ------------------------------------------------------------------ */

test("pickRouletteWinner — 칸 비율 경계에 정확히 대응하고 결정적 난수로 재현된다", () => {
  const candidates = [
    { memberId: "a", slots: 3 },
    { memberId: "b", slots: 1 },
    { memberId: "c", slots: 1 },
  ];
  const pick = (r) => lib.pickRouletteWinner(candidates, (max) => {
    assert.equal(max, 5);
    return r;
  });
  assert.equal(pick(0).memberId, "a");
  assert.equal(pick(1).memberId, "a");
  assert.equal(pick(2).memberId, "a");
  assert.equal(pick(3).memberId, "b");
  assert.equal(pick(4).memberId, "c");
});

test("pickRouletteWinner — 후보 없음/칸 0 → null · 범위 밖 난수 → RangeError", () => {
  assert.equal(lib.pickRouletteWinner([], () => 0), null);
  assert.equal(lib.pickRouletteWinner([{ memberId: "a", slots: 0 }], () => 0), null);
  assert.throws(() => lib.pickRouletteWinner([{ memberId: "a", slots: 2 }], () => 2), RangeError);
  assert.throws(() => lib.pickRouletteWinner([{ memberId: "a", slots: 2 }], () => -1), RangeError);
  assert.throws(() => lib.pickRouletteWinner([{ memberId: "a", slots: 2 }], () => 0.5), RangeError);
});

test("pickRouletteWinner — 1칸 크루원도 뽑힐 수 있다 (독식 방지)", () => {
  const candidates = [
    { memberId: "big", slots: 20 },
    { memberId: "small", slots: 1 },
  ];
  const winner = lib.pickRouletteWinner(candidates, (max) => max - 1);
  assert.equal(winner.memberId, "small");
});

/* ------------------------------------------------------------------ */
/*  4. 룰렛판 기하 — 칸 비례 각도 · 당첨 조각 정중앙 정지                */
/* ------------------------------------------------------------------ */

test("buildRouletteLayout — 조각 각도는 칸 수에 비례하고 전체가 360°", () => {
  const layout = lib.buildRouletteLayout([
    { memberId: "a", name: "김철수", slots: 3 },
    { memberId: "b", name: "이영희", slots: 1 },
  ]);
  assert.equal(layout.totalSlots, 4);
  assert.equal(layout.slotAngle, 90);
  assert.deepEqual(
    layout.slices.map((s) => [s.memberId, s.startAngle, s.endAngle, s.centerAngle, s.startSlot]),
    [
      ["a", 0, 270, 135, 0],
      ["b", 270, 360, 315, 3],
    ],
  );
});

test("rotationToLandOn — 최종 회전 뒤 포인터가 당첨자 조각 정중앙을 가리킨다", () => {
  const candidates = [
    { memberId: "a", name: "김철수", slots: 3 },
    { memberId: "b", name: "이영희", slots: 1 },
    { memberId: "c", name: "박민수", slots: 2 },
  ];
  const layout = lib.buildRouletteLayout(candidates);
  for (const slice of layout.slices) {
    for (const current of [0, 37, 350, 725.5]) {
      const finalRot = lib.rotationToLandOn(candidates, slice.memberId, current, 6);
      assert.ok(finalRot !== null);
      assert.ok(finalRot >= current + 6 * 360, "최소 6바퀴 이상 돈다");
      assert.ok(finalRot - current < 7 * 360 + 360, "과도하게 돌지 않는다");
      const pointerAngle = lib.pointerLocalAngle(finalRot);
      assert.ok(
        Math.abs(pointerAngle - slice.centerAngle) < 1e-9,
        `${slice.memberId}: pointer ${pointerAngle} ≠ center ${slice.centerAngle}`,
      );
    }
  }
  // 후보에 없는 당첨자 → null
  assert.equal(lib.rotationToLandOn(candidates, "nobody", 0, 6), null);
});

test("rotationToLandOn — 후보 1명(1칸)이면 정확히 반바퀴 지점(180°)에 멈춘다", () => {
  const candidates = [{ memberId: "only", name: "혼자", slots: 1 }];
  const finalRot = lib.rotationToLandOn(candidates, "only", 0, 4);
  assert.equal(lib.normalizeDegrees(finalRot), 180);
  assert.ok(finalRot >= 4 * 360);
});

/* ------------------------------------------------------------------ */
/*  5. 기간 계산 — 월간 / 분기별 · 이전 기간 · 미래 기간 거부            */
/* ------------------------------------------------------------------ */

test("resolveRoulettePeriod — 월간 날짜 범위(윤년 2월 포함)와 이전/다음 달", () => {
  const dec = lib.resolveRoulettePeriod("month", "2026-12", TODAY);
  assert.equal(dec.key, "2026-12");
  assert.equal(dec.label, "2026년 12월");
  assert.equal(dec.start, "2026-12-01");
  assert.equal(dec.end, "2026-12-31");
  assert.equal(dec.prevKey, "2026-11");
  assert.equal(dec.canNext, false);
  assert.equal(dec.isCurrent, true);
  assert.equal(dec.otherModeKey, "2026-Q4");

  const feb = lib.resolveRoulettePeriod("month", "2028-02", TODAY);
  assert.equal(feb.start, "2028-02-01");
  assert.equal(feb.end, "2028-02-29"); // 윤년
  assert.equal(feb.prevKey, "2028-01");
  assert.equal(feb.nextKey, "2028-03");
  assert.equal(feb.canNext, false); // 2028-03 은 아직 오지 않은 달

  const nov = lib.resolveRoulettePeriod("month", "2026-11", TODAY);
  assert.equal(nov.nextKey, "2026-12");
  assert.equal(nov.canNext, true); // 다음 달이 현재 달이면 이동 가능
  assert.equal(nov.isCurrent, false);

  const jan = lib.resolveRoulettePeriod("month", "2026-01", TODAY);
  assert.equal(jan.prevKey, "2025-12");

  // 잘못된 키·빈 키 → 현재 달
  assert.equal(lib.resolveRoulettePeriod("month", "2026-13", TODAY).key, "2026-12");
  assert.equal(lib.resolveRoulettePeriod("month", undefined, TODAY).key, "2026-12");
});

test("resolveRoulettePeriod — 분기별 날짜 범위(1~4분기)와 분기 경계 이전/다음 분기", () => {
  const q4 = lib.resolveRoulettePeriod("quarter", "2026-Q4", TODAY);
  assert.equal(q4.key, "2026-Q4");
  assert.equal(q4.label, "2026년 4분기");
  assert.equal(q4.start, "2026-10-01");
  assert.equal(q4.end, "2026-12-31");
  assert.equal(q4.prevKey, "2026-Q3");
  assert.equal(q4.nextKey, "2027-Q1");
  assert.equal(q4.canNext, false);
  assert.equal(q4.isCurrent, true);
  assert.equal(q4.otherModeKey, "2026-11");

  const q1 = lib.resolveRoulettePeriod("quarter", "2026-Q1", TODAY);
  assert.equal(q1.start, "2026-01-01");
  assert.equal(q1.end, "2026-03-31");
  assert.equal(q1.prevKey, "2025-Q4");
  assert.equal(q1.nextKey, "2026-Q2");

  const q2 = lib.resolveRoulettePeriod("quarter", "2026-Q2", TODAY);
  assert.equal(q2.start, "2026-04-01");
  assert.equal(q2.end, "2026-06-30");

  const q3 = lib.resolveRoulettePeriod("quarter", "2026-Q3", TODAY);
  assert.equal(q3.start, "2026-07-01");
  assert.equal(q3.end, "2026-09-30");

  // 잘못된 키 → 현재 분기
  assert.equal(lib.resolveRoulettePeriod("quarter", "2026-Q5", TODAY).key, "2026-Q4");
  assert.equal(lib.resolveRoulettePeriod("quarter", "2026-12", TODAY).key, "2026-Q4");
});

test("isAllowedRoulettePeriodKey — 과거·현재 기간은 허용, 미래 기간·형식 오류는 거부", () => {
  assert.equal(lib.isAllowedRoulettePeriodKey("month", "2026-12", TODAY), true);
  assert.equal(lib.isAllowedRoulettePeriodKey("month", "2026-11", TODAY), true);
  assert.equal(lib.isAllowedRoulettePeriodKey("month", "2025-01", TODAY), true);
  assert.equal(lib.isAllowedRoulettePeriodKey("month", "2027-01", TODAY), false);
  assert.equal(lib.isAllowedRoulettePeriodKey("month", "2026-13", TODAY), false);
  assert.equal(lib.isAllowedRoulettePeriodKey("month", "2026-1", TODAY), false);
  assert.equal(lib.isAllowedRoulettePeriodKey("month", null, TODAY), false);
  assert.equal(lib.isAllowedRoulettePeriodKey("quarter", "2026-Q4", TODAY), true);
  assert.equal(lib.isAllowedRoulettePeriodKey("quarter", "2026-Q1", TODAY), true);
  assert.equal(lib.isAllowedRoulettePeriodKey("quarter", "2027-Q1", TODAY), false);
  assert.equal(lib.isAllowedRoulettePeriodKey("quarter", "2026-Q0", TODAY), false);
  assert.equal(lib.isAllowedRoulettePeriodKey("quarter", "2026-12", TODAY), false);
});

test("convertRoulettePeriodKey — 월↔분기 주기 전환 시 이어서 볼 기간 키", () => {
  assert.equal(lib.convertRoulettePeriodKey("month", "2026-12", "quarter"), "2026-Q4");
  assert.equal(lib.convertRoulettePeriodKey("month", "2026-02", "quarter"), "2026-Q1");
  assert.equal(lib.convertRoulettePeriodKey("month", "2026-05", "quarter"), "2026-Q2");
  assert.equal(lib.convertRoulettePeriodKey("quarter", "2026-Q4", "month"), "2026-11");
  assert.equal(lib.convertRoulettePeriodKey("quarter", "2026-Q1", "month"), "2026-02");
  assert.equal(lib.convertRoulettePeriodKey("month", "2026-12", "month"), "2026-12");
  assert.equal(lib.convertRoulettePeriodKey("month", "bad", "quarter"), null);
});

test("buildRoulettePeriodOptions — 최근 12개월/8분기 + 과거 이력 기간·최신순·미래/오류 제외", () => {
  const months = lib.buildRoulettePeriodOptions("month", TODAY, ["2025-06", "2027-01", "bad"]);
  const monthKeys = months.map((o) => o.key);
  assert.equal(monthKeys[0], "2026-12");
  assert.equal(monthKeys[1], "2026-11");
  assert.ok(monthKeys.includes("2026-01"));
  assert.ok(!monthKeys.includes("2025-12"), "12개월 밖 + 이력 없음 → 제외");
  assert.ok(monthKeys.includes("2025-06"), "오래된 과거라도 추첨 이력이 있으면 포함");
  assert.ok(!monthKeys.includes("2027-01"), "미래 기간 제외");
  assert.equal(months[0].isCurrent, true);
  assert.equal(months[0].label, "2026년 12월");

  const quarters = lib.buildRoulettePeriodOptions("quarter", TODAY, ["2024-Q1", "2027-Q2"]);
  const quarterKeys = quarters.map((o) => o.key);
  assert.equal(quarterKeys[0], "2026-Q4");
  assert.equal(quarterKeys[1], "2026-Q3");
  assert.ok(quarterKeys.includes("2025-Q1"));
  assert.ok(quarterKeys.includes("2024-Q1"));
  assert.ok(!quarterKeys.includes("2027-Q2"));
});

/* ------------------------------------------------------------------ */
/*  6. 이전 기간 데이터 집계 (지난 달/지난 분기를 그대로 조회)           */
/* ------------------------------------------------------------------ */

test("aggregateRouletteMileage — 기간 범위 안의 이 크루 승인 크루원 기록만 합산한다", () => {
  const logs = [
    { member_id: "m1", distance_km: 10.5, activity_date: "2026-11-01" },
    { member_id: "m1", distance_km: "9.5", activity_date: "2026-11-30" },
    { member_id: "m2", distance_km: 15, activity_date: "2026-11-15T07:30:00+09:00" },
    // 기간 밖 (10월·12월)
    { member_id: "m1", distance_km: 100, activity_date: "2026-10-31" },
    { member_id: "m1", distance_km: 100, activity_date: "2026-12-01" },
    // 이 크루 승인 크루원이 아닌 회원
    { member_id: "outsider", distance_km: 80, activity_date: "2026-11-10" },
    // 0·음수·누락 안전 처리
    { member_id: "m2", distance_km: 0, activity_date: "2026-11-16" },
    { member_id: "m2", distance_km: -3, activity_date: "2026-11-17" },
    { member_id: "m2", activity_date: "2026-11-18" },
    { member_id: "m2", distance_km: 5, activity_date: null },
  ];
  const nov = lib.aggregateRouletteMileage(logs, ["m1", "m2"], "2026-11-01", "2026-11-30");
  assert.equal(nov.get("m1"), 20);
  assert.equal(nov.get("m2"), 15);
  assert.equal(nov.get("outsider"), undefined);
  assert.equal(nov.size, 2);
  // 같은 기록을 12월 기간으로 집계하면 12월 것만
  const dec = lib.aggregateRouletteMileage(logs, ["m1", "m2"], "2026-12-01", "2026-12-31");
  assert.equal(dec.get("m1"), 100);
  assert.equal(dec.get("m2"), undefined);
});

test("이전 기간(지난 달)을 골라 그 기록만으로 룰렛 후보를 만든다 — 데이터가 넘어가도 과거 추첨 가능", () => {
  const members = [member("m1", "김철수"), member("m2", "이영희")];
  const allLogs = [
    { member_id: "m1", distance_km: 45, activity_date: "2026-11-10" },
    { member_id: "m2", distance_km: 12, activity_date: "2026-11-20" },
    { member_id: "m1", distance_km: 5, activity_date: "2026-12-02" },
    { member_id: "m2", distance_km: 60, activity_date: "2026-12-15" },
  ];
  const novPeriod = lib.resolveRoulettePeriod("month", "2026-11", TODAY);
  const novValues = lib.aggregateRouletteMileage(allLogs, members.map((m) => m.id), novPeriod.start, novPeriod.end);
  const novBoard = lib.buildRouletteCandidates({ kind: "mileage", members, values: novValues, config: cfg() });
  assert.deepEqual(
    novBoard.candidates.map((c) => [c.memberId, c.slots, c.value]),
    [
      ["m1", 4, 45], // 10km 상한 10칸이지만 45km=4칸
      ["m2", 1, 12],
    ],
  );
  // 11월 1위와 12월 1위가 다르다 — 기간별 데이터가 섞이지 않는다
  const decPeriod = lib.resolveRoulettePeriod("month", "2026-12", TODAY);
  const decValues = lib.aggregateRouletteMileage(allLogs, members.map((m) => m.id), decPeriod.start, decPeriod.end);
  const decBoard = lib.buildRouletteCandidates({ kind: "mileage", members, values: decValues, config: cfg() });
  assert.deepEqual(
    decBoard.candidates.map((c) => [c.memberId, c.slots]),
    [["m2", 6]],
  );
  assert.equal(decBoard.candidates.length, 1); // m1 은 5km → 0칸
  assert.equal(decBoard.candidates[0].memberId, "m2");
});

/* ------------------------------------------------------------------ */
/*  7. 1등 자동 지급(순위 기반) 모드                                     */
/* ------------------------------------------------------------------ */

test("buildRouletteRanking — 값 내림차순·공동 순위(1,1,3)·기록 없는 크루원 제외", () => {
  const members = [member("a", "김철수"), member("b", "이영희"), member("c", "박민수"), member("d", "최고수"), member("e", "한별")];
  const ranking = lib.buildRouletteRanking({
    kind: "mileage",
    members,
    values: { a: 52.3, b: 88, c: 52.3, d: 0, e: 0.04 },
  });
  assert.deepEqual(
    ranking.map((r) => [r.memberId, r.value, r.rank]),
    [
      ["b", 88, 1],
      ["a", 52.3, 2], // 값 동점 → 이름 가나다 (김 < 박)
      ["c", 52.3, 2],
    ],
  );
  assert.equal(ranking.length, 3, "0.04km 는 0.0 으로 반올림되어 기록 없음으로 제외");
  assert.deepEqual(lib.firstPlaceGroup(ranking).map((r) => r.memberId), ["b"]);
});

test("buildRouletteRanking — 출석 1등 동점이면 공동 1위 그룹에 모두 들어간다", () => {
  const members = [member("a", "김철수"), member("b", "이영희"), member("c", "박민수")];
  const ranking = lib.buildRouletteRanking({ kind: "attendance", members, values: { a: 4, b: 6, c: 6 } });
  assert.deepEqual(
    ranking.map((r) => [r.memberId, r.rank]),
    [
      ["c", 1], // 동점 6회 → 이름 가나다 (박 < 이)
      ["b", 1],
      ["a", 3],
    ],
  );
  assert.deepEqual(lib.firstPlaceGroup(ranking).map((r) => r.memberId), ["c", "b"]);
});

/* ------------------------------------------------------------------ */
/*  8. 설정 정규화·검증 (체크박스: 룰렛 추첨 사용 · 독식 방지 사용)      */
/* ------------------------------------------------------------------ */

test("parseRouletteConfig — 기본값: 룰렛 추첨 사용(두 종목 ON) · 독식 방지 ON · 10km당 1칸 · 최대 10칸 · 중복 제외 ON", () => {
  assert.deepEqual(lib.DEFAULT_ROULETTE_CONFIG, {
    rouletteEnabled: { mileage: true, attendance: true },
    antiMonopoly: true,
    kmPerSlot: 10,
    maxSlotsPerMember: 10,
    excludePreviousWinners: true,
  });
  for (const bad of [null, undefined, "", "{", "[]", [], 42, "text"]) {
    const parsed = lib.parseRouletteConfig(bad);
    assert.deepEqual(parsed, lib.DEFAULT_ROULETTE_CONFIG);
  }
  // JSON 문자열 허용 · 체크박스 OFF 저장값 그대로 반영
  const saved = lib.parseRouletteConfig(
    JSON.stringify({
      rouletteEnabled: { mileage: false, attendance: true },
      antiMonopoly: false,
      kmPerSlot: 5,
      maxSlotsPerMember: 5,
      excludePreviousWinners: false,
    }),
  );
  assert.deepEqual(saved, {
    rouletteEnabled: { mileage: false, attendance: true },
    antiMonopoly: false,
    kmPerSlot: 5,
    maxSlotsPerMember: 5,
    excludePreviousWinners: false,
  });
  // 이상한 값은 기본값으로 안전 정규화
  const weird = lib.parseRouletteConfig({
    rouletteEnabled: "nope",
    antiMonopoly: "nope",
    kmPerSlot: 0,
    maxSlotsPerMember: -2,
    excludePreviousWinners: 0,
  });
  assert.equal(weird.rouletteEnabled.mileage, true);
  assert.equal(weird.rouletteEnabled.attendance, true);
  assert.equal(weird.antiMonopoly, true);
  assert.equal(weird.kmPerSlot, 10);
  assert.equal(weird.maxSlotsPerMember, 10);
  assert.equal(weird.excludePreviousWinners, true);
});

test("validateRouletteConfigInput — 올바른 체크박스 설정은 통과, 잘못된 입력은 한국어 안내로 거절", () => {
  const ok = lib.validateRouletteConfigInput({
    rouletteEnabled: { mileage: false, attendance: true },
    antiMonopoly: false,
    kmPerSlot: 10,
    maxSlotsPerMember: 5,
    excludePreviousWinners: true,
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.config, {
    rouletteEnabled: { mileage: false, attendance: true },
    antiMonopoly: false,
    kmPerSlot: 10,
    maxSlotsPerMember: 5,
    excludePreviousWinners: true,
  });

  const base = {
    rouletteEnabled: { mileage: true, attendance: true },
    antiMonopoly: true,
    kmPerSlot: 10,
    maxSlotsPerMember: 10,
    excludePreviousWinners: true,
  };
  const cases = [
    [null, /룰렛 설정/],
    [[], /룰렛 설정/],
    [{ ...base, rouletteEnabled: { mileage: "yes", attendance: true } }, /룰렛 추첨 사용/],
    [{ ...base, rouletteEnabled: undefined }, /룰렛 추첨 사용/],
    [{ ...base, antiMonopoly: 1 }, /독식 방지/],
    [{ ...base, kmPerSlot: 0 }, /마일리지 칸 기준/],
    [{ ...base, kmPerSlot: 101 }, /마일리지 칸 기준/],
    [{ ...base, kmPerSlot: 10.5 }, /마일리지 칸 기준/],
    [{ ...base, maxSlotsPerMember: -1 }, /최대 칸수/],
    [{ ...base, excludePreviousWinners: "true" }, /중복 당첨 제외/],
  ];
  for (const [input, pattern] of cases) {
    const res = lib.validateRouletteConfigInput(input);
    assert.equal(res.ok, false);
    assert.match(res.error, pattern);
  }
});

test("isRouletteEnabledFor — 체크박스 OFF 종목은 1등 자동 지급 모드", () => {
  const config = lib.parseRouletteConfig({
    rouletteEnabled: { mileage: false, attendance: true },
    antiMonopoly: true,
    kmPerSlot: 10,
    maxSlotsPerMember: 10,
    excludePreviousWinners: true,
  });
  assert.equal(lib.isRouletteEnabledFor(config, "mileage"), false);
  assert.equal(lib.isRouletteEnabledFor(config, "attendance"), true);
});

/* ------------------------------------------------------------------ */
/*  9. 이력 저장 정규화 · 상한                                         */
/* ------------------------------------------------------------------ */

function historyEntry(over = {}) {
  return {
    id: "h1",
    mode: "month",
    periodKey: "2026-12",
    periodLabel: "2026년 12월",
    kind: "mileage",
    awardMode: "roulette",
    winnerMemberId: "m1",
    winnerName: "김철수",
    winnerAvatarUrl: null,
    value: 42.5,
    slots: 4,
    totalSlots: 10,
    probability: 0.4,
    participantsCount: 3,
    prize: "스타벅스 아메리카노 2잔",
    drawnAt: "2026-12-20T01:00:00.000Z",
    drawnByMemberId: "admin",
    drawnByName: "이교직",
    kmPerSlot: 10,
    maxSlotsPerMember: 10,
    excludePreviousWinners: true,
    ...over,
  };
}

test("parseRouletteHistory — { entries } · 배열 · JSON 문자열 모두 읽고 깨진 항목은 버린다", () => {
  const good = historyEntry({ id: "h1" });
  const second = historyEntry({ id: "h2", drawnAt: "2026-12-21T01:00:00.000Z", winnerMemberId: "m2", winnerName: "이영희" });
  const parsed = lib.parseRouletteHistory({ entries: [good, second] });
  assert.deepEqual(parsed.map((e) => e.id), ["h2", "h1"]); // 최신순
  assert.deepEqual(lib.parseRouletteHistory([good]).map((e) => e.id), ["h1"]);
  assert.deepEqual(lib.parseRouletteHistory(JSON.stringify({ entries: [good] })).map((e) => e.id), ["h1"]);
  // 깨진 항목·중복 id 제거
  const messy = lib.parseRouletteHistory({
    entries: [good, good, { id: "bad" }, null, { ...second, winnerName: "" }, { ...second, drawnAt: "not-a-date" }],
  });
  assert.deepEqual(messy.map((e) => e.id), ["h1"]);
  for (const bad of [null, undefined, "", "{", 42, "text", {}]) {
    assert.deepEqual(lib.parseRouletteHistory(bad), []);
  }
});

test("parseRouletteHistory — awardMode 없는 옛 항목은 roulette 로, first 항목은 칸수 0·확률 1 로 정규화", () => {
  const old = { ...historyEntry({ id: "old" }) };
  delete old.awardMode;
  const parsedOld = lib.parseRouletteHistory([old]);
  assert.equal(parsedOld[0].awardMode, "roulette");

  const first = historyEntry({
    id: "first1",
    awardMode: "first",
    slots: 7,
    totalSlots: 14,
    probability: 0.3,
    value: 88,
  });
  const parsedFirst = lib.parseRouletteHistory([first]);
  assert.equal(parsedFirst[0].awardMode, "first");
  assert.equal(parsedFirst[0].slots, 0);
  assert.equal(parsedFirst[0].totalSlots, 0);
  assert.equal(parsedFirst[0].probability, 1);
  assert.equal(parsedFirst[0].value, 88);
});

test("appendRouletteHistory — 맨 앞에 추가 · 원본 불변 · 최대 보관 수 상한", () => {
  const base = lib.parseRouletteHistory([historyEntry({ id: "a" })]);
  const next = lib.appendRouletteHistory(base, historyEntry({ id: "b", drawnAt: "2026-12-22T01:00:00.000Z" }));
  assert.deepEqual(next.map((e) => e.id), ["b", "a"]);
  assert.deepEqual(base.map((e) => e.id), ["a"]); // 원본 불변
  // 같은 id 는 중복되지 않는다
  assert.deepEqual(lib.appendRouletteHistory(base, base[0]).map((e) => e.id), ["a"]);
  // 상한
  const many = Array.from({ length: lib.ROULETTE_HISTORY_MAX_ENTRIES }, (_, i) =>
    historyEntry({ id: `x${i}`, drawnAt: new Date(Date.UTC(2026, 0, 1) + i * 60000).toISOString() }),
  );
  const capped = lib.appendRouletteHistory(many, historyEntry({ id: "newest" }));
  assert.equal(capped.length, lib.ROULETTE_HISTORY_MAX_ENTRIES);
  assert.equal(capped[0].id, "newest");
  assert.ok(!capped.some((e) => e.id === `x${lib.ROULETTE_HISTORY_MAX_ENTRIES - 1}`));
});

test("buildRouletteHistoryEntry — 룰렛 당첨 이력에 기간·종목·칸수·확률·상품 문구 자동 연동", () => {
  const winner = { memberId: "m1", name: "김철수", avatarUrl: "https://example.com/a.png", value: 42.5, slots: 4 };
  const entry = lib.buildRouletteHistoryEntry({
    id: "e1",
    mode: "month",
    period: { key: "2026-11", label: "2026년 11월" },
    kind: "mileage",
    awardMode: "roulette",
    winner,
    totalSlots: 10,
    participantsCount: 3,
    prize: "  스타벅스 아메리카노 2잔  ",
    drawnAt: "2026-12-01T03:00:00.000Z",
    drawnByMemberId: "admin",
    drawnByName: "이교직",
    config: cfg({ maxSlotsPerMember: 10 }),
  });
  assert.equal(entry.periodKey, "2026-11");
  assert.equal(entry.periodLabel, "2026년 11월");
  assert.equal(entry.awardMode, "roulette");
  assert.equal(entry.slots, 4);
  assert.equal(entry.totalSlots, 10);
  assert.ok(Math.abs(entry.probability - 0.4) < 1e-9);
  assert.equal(entry.prize, "스타벅스 아메리카노 2잔");
  assert.equal(entry.drawnByName, "이교직");
});

test("buildRouletteHistoryEntry — 1등 자동 지급(first) 은 칸수 0 · 확률 1 · 상품 문구 유지", () => {
  const entry = lib.buildRouletteHistoryEntry({
    id: "f1",
    mode: "month",
    period: { key: "2026-12", label: "2026년 12월" },
    kind: "attendance",
    awardMode: "first",
    winner: { memberId: "m2", name: "이영희", avatarUrl: null, value: 6, slots: 0 },
    totalSlots: 0,
    participantsCount: 4,
    prize: null,
    drawnAt: "2026-12-31T05:00:00.000Z",
    drawnByMemberId: "admin",
    drawnByName: "이교직",
    config: cfg({ rouletteEnabled: { mileage: true, attendance: false } }),
  });
  assert.equal(entry.awardMode, "first");
  assert.equal(entry.slots, 0);
  assert.equal(entry.totalSlots, 0);
  assert.equal(entry.probability, 1);
  assert.equal(entry.value, 6);
  assert.equal(entry.prize, null);
});

test("winnersInPeriod · previousWinnerMemberIds — 같은 기간·종목만 (다른 기간·종목은 안 섞임)", () => {
  const entries = lib.parseRouletteHistory([
    historyEntry({ id: "a", periodKey: "2026-12", kind: "mileage", winnerMemberId: "m1" }),
    historyEntry({ id: "b", periodKey: "2026-12", kind: "attendance", winnerMemberId: "m2" }),
    historyEntry({ id: "c", periodKey: "2026-11", kind: "mileage", winnerMemberId: "m3" }),
    historyEntry({ id: "d", mode: "quarter", periodKey: "2026-Q4", kind: "mileage", winnerMemberId: "m4" }),
  ]);
  assert.deepEqual(lib.winnersInPeriod(entries, "month", "2026-12", "mileage").map((e) => e.id), ["a"]);
  assert.deepEqual([...lib.previousWinnerMemberIds(entries, "month", "2026-12", "attendance")], ["m2"]);
  assert.deepEqual(lib.winnersInPeriod(entries, "quarter", "2026-Q4", "mileage").map((e) => e.id), ["d"]);
});

/* ------------------------------------------------------------------ */
/*  10. 크루 격리 · 권한                                                */
/* ------------------------------------------------------------------ */

test("rouletteConfigKey · rouletteHistoryKey — 크루마다 다른 키 (크루 격리) · 공백 정리", () => {
  assert.equal(lib.rouletteConfigKey(CREW_A), `crew_roulette_config:${CREW_A}`);
  assert.equal(lib.rouletteHistoryKey(CREW_A), `crew_roulette_history:${CREW_A}`);
  assert.notEqual(lib.rouletteConfigKey(CREW_A), lib.rouletteConfigKey(CREW_B));
  assert.notEqual(lib.rouletteHistoryKey(CREW_A), lib.rouletteHistoryKey(CREW_B));
  assert.equal(lib.rouletteConfigKey(`  ${CREW_A}  `), lib.rouletteConfigKey(CREW_A));
  assert.equal(lib.rouletteHistoryKey(""), "crew_roulette_history:");
});

test("resolveRouletteRole — 크루장·운영진·플랫폼 총관리자만 manage, 일반 크루원은 view, 승인 대기·미승인은 none", () => {
  assert.equal(lib.resolveRouletteRole({ crewRole: "owner", platformRole: "user", joinStatus: "approved" }), "manage");
  assert.equal(lib.resolveRouletteRole({ crewRole: "manager", platformRole: "user", joinStatus: "approved" }), "manage");
  assert.equal(lib.resolveRouletteRole({ crewRole: "member", platformRole: "admin", joinStatus: "approved" }), "manage");
  assert.equal(lib.resolveRouletteRole({ crewRole: "member", platformRole: "admin", joinStatus: "pending" }), "manage"); // 플랫폼 총관리자
  assert.equal(lib.resolveRouletteRole({ crewRole: "member", platformRole: "user", joinStatus: "approved" }), "view");
  assert.equal(lib.resolveRouletteRole({ crewRole: "member", platformRole: "user", joinStatus: "pending" }), "none");
  assert.equal(lib.resolveRouletteRole({ crewRole: "member", platformRole: "user", joinStatus: "rejected" }), "none");
  assert.equal(lib.resolveRouletteRole({ crewRole: "owner", platformRole: "user", joinStatus: "pending" }), "none");
  assert.equal(lib.resolveRouletteRole(null), "none");
  assert.equal(lib.resolveRouletteRole(undefined), "none");
});

test("isRouletteKind · isRoulettePeriodMode — 허용 값만 통과", () => {
  assert.equal(lib.isRouletteKind("mileage"), true);
  assert.equal(lib.isRouletteKind("attendance"), true);
  assert.equal(lib.isRouletteKind("other"), false);
  assert.equal(lib.isRouletteKind(null), false);
  assert.equal(lib.isRoulettePeriodMode("month"), true);
  assert.equal(lib.isRoulettePeriodMode("quarter"), true);
  assert.equal(lib.isRoulettePeriodMode("year"), false);
});
