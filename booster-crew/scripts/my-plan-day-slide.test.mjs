/**
 * lib/my-plan-day-slide.ts 단위 테스트 (외부 의존성 0 — Node 내장 test runner + 타입 스트리핑)
 *   실행: node --test scripts/my-plan-day-slide.test.mjs   (booster-crew 폴더에서)
 *
 * /my-plan 날짜 상세 시트 「카드 형식」 슬라이드 — 3장 트랙 · 드래그 따라오기 · 임계치/플릭 · 경계 · reduced-motion
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  DAY_SLIDE_DURATION_MS,
  DAY_SLIDE_EDGE_RESISTANCE,
  DAY_SLIDE_FLICK_MIN_PX,
  DAY_SLIDE_FLICK_VELOCITY,
  DAY_SLIDE_THRESHOLD_RATIO,
  adjacentDaySlideDate,
  buildDaySlideSlots,
  daySlideCommitOffset,
  daySlideDragOffset,
  daySlideDurationMs,
  daySlideTrackTransform,
  daySlideVelocity,
  lockDaySlideAxis,
  resolveDaySlideSwipe,
} from "../lib/my-plan-day-slide.ts";

const DAYS = [
  { date: "2026-12-28" },
  { date: "2026-12-29" },
  { date: "2026-12-30" },
  { date: "2026-12-31" },
  { date: "2027-01-01" },
  { date: "2027-01-02" },
  { date: "2027-01-03" },
];

test("전환 시간 — 250~300ms ease-out, prefers-reduced-motion 이면 0(즉시)", () => {
  assert.ok(DAY_SLIDE_DURATION_MS >= 250 && DAY_SLIDE_DURATION_MS <= 300, "250~300ms");
  assert.equal(daySlideDurationMs(false), DAY_SLIDE_DURATION_MS);
  assert.equal(daySlideDurationMs(true), 0);
});

test("스와이프 임계 비율은 카드 폭의 20~25%", () => {
  assert.ok(DAY_SLIDE_THRESHOLD_RATIO >= 0.2 && DAY_SLIDE_THRESHOLD_RATIO <= 0.25);
  assert.ok(DAY_SLIDE_EDGE_RESISTANCE > 0 && DAY_SLIDE_EDGE_RESISTANCE < 1);
});

test("가로 잠금 — 가로가 세로보다 뚜렷할 때만 x, 세로 스크롤은 y 로 양보", () => {
  assert.equal(lockDaySlideAxis(4, 3), null, "최소 이동 전 판단 보류");
  assert.equal(lockDaySlideAxis(30, 4), "x");
  assert.equal(lockDaySlideAxis(-30, 4), "x");
  assert.equal(lockDaySlideAxis(4, 30), "y", "세로 스크롤");
  assert.equal(lockDaySlideAxis(20, 20), "y", "대각선은 스크롤 양보");
  assert.equal(lockDaySlideAxis(30, 20), "x", "30 > 20*1.4");
  assert.equal(lockDaySlideAxis(28, 20), "y", "28 <= 20*1.4");
});

test("이웃 날짜 — 전체 플랜 날짜 순서, 첫날/마지막 날 경계는 null", () => {
  assert.equal(adjacentDaySlideDate(DAYS, "2026-12-28", 1), "2026-12-29");
  assert.equal(adjacentDaySlideDate(DAYS, "2026-12-29", -1), "2026-12-28");
  assert.equal(adjacentDaySlideDate(DAYS, "2026-12-28", -1), null, "첫날 이전 없음");
  assert.equal(adjacentDaySlideDate(DAYS, "2027-01-03", 1), null, "마지막 날 다음 없음(잠긴 주 경계 포함)");
  assert.equal(adjacentDaySlideDate(DAYS, "2027-01-04", 1), null, "공개되지 않은 날짜");
});

test("3장 트랙 슬롯 — 항상 [이전 · 현재 · 다음], 없는 쪽은 빈 슬롯(null)", () => {
  const mid = buildDaySlideSlots(DAYS, "2026-12-30");
  assert.deepEqual(
    mid.map((s) => [s.position, s.date, s.active]),
    [
      ["prev", "2026-12-29", false],
      ["current", "2026-12-30", true],
      ["next", "2026-12-31", false],
    ],
  );
  const first = buildDaySlideSlots(DAYS, "2026-12-28");
  assert.equal(first[0].date, null, "첫날의 이전 슬롯은 빈 자리");
  assert.equal(first[1].date, "2026-12-28");
  assert.equal(first[2].date, "2026-12-29");
  const last = buildDaySlideSlots(DAYS, "2027-01-03");
  assert.equal(last[0].date, "2027-01-02");
  assert.equal(last[2].date, null, "마지막 날의 다음 슬롯은 빈 자리");
  const empty = buildDaySlideSlots(DAYS, null);
  assert.deepEqual(empty.map((s) => s.date), [null, null, null]);
  assert.deepEqual(empty.map((s) => s.active), [false, false, false]);
});

test("드래그 따라오기 — 안쪽은 손가락 그대로, 양 끝 바깥 저항은 0.25배", () => {
  assert.equal(daySlideDragOffset(-120, { hasPrev: true, hasNext: true }), -120);
  assert.equal(daySlideDragOffset(120, { hasPrev: true, hasNext: true }), 120);
  assert.equal(daySlideDragOffset(-120, { hasPrev: true, hasNext: false }), -30, "마지막 날 다음 방향 저항");
  assert.equal(daySlideDragOffset(120, { hasPrev: false, hasNext: true }), 30, "첫날 이전 방향 저항");
  assert.equal(daySlideDragOffset(0, { hasPrev: false, hasNext: false }), 0);
});

test("스와이프 임계치 — 카드 폭(350)의 22% = 77px 이상 밀면 전환", () => {
  const base = { slotWidth: 350, hasPrev: true, hasNext: true };
  assert.deepEqual(resolveDaySlideSwipe({ ...base, dx: -78 }), { dir: 1 }, "왼쪽 78px → 다음 날");
  assert.deepEqual(resolveDaySlideSwipe({ ...base, dx: -77 }), { dir: 1 }, "경계값 77px 포함");
  assert.equal(resolveDaySlideSwipe({ ...base, dx: -76, velocity: 0 }), null, "76px · 느리면 제자리");
  assert.deepEqual(resolveDaySlideSwipe({ ...base, dx: 78 }), { dir: -1 }, "오른쪽 78px → 전날");
  assert.equal(resolveDaySlideSwipe({ ...base, dx: 40, velocity: 0 }), null, "임계 미달");
  assert.deepEqual(resolveDaySlideSwipe({ ...base, dx: -78, thresholdRatio: 0.2 }), { dir: 1 }, "비율 지정");
});

test("빠른 플릭 — 짧게 밀어도 28px 이상 + 0.5px/ms 이상이면 방향대로 전환", () => {
  const base = { slotWidth: 350, hasPrev: true, hasNext: true };
  assert.deepEqual(resolveDaySlideSwipe({ ...base, dx: -40, velocity: -0.8 }), { dir: 1 });
  assert.deepEqual(resolveDaySlideSwipe({ ...base, dx: 40, velocity: 0.6 }), { dir: -1 });
  assert.equal(resolveDaySlideSwipe({ ...base, dx: -40, velocity: 0.8 }), null, "방향 반대는 무시");
  assert.equal(resolveDaySlideSwipe({ ...base, dx: -20, velocity: -2 }), null, "최소 이동 28px 미달");
  assert.equal(resolveDaySlideSwipe({ ...base, dx: -40, velocity: -0.3 }), null, "속도 미달");
  assert.ok(DAY_SLIDE_FLICK_MIN_PX >= 20 && DAY_SLIDE_FLICK_VELOCITY > 0);
});

test("경계 — 첫날 이전/마지막 날 다음(잠긴 주)은 아무리 밀어도 넘어가지 않는다", () => {
  assert.equal(resolveDaySlideSwipe({ dx: -200, velocity: -2, slotWidth: 350, hasPrev: true, hasNext: false }), null);
  assert.equal(resolveDaySlideSwipe({ dx: 200, velocity: 2, slotWidth: 350, hasPrev: false, hasNext: true }), null);
  assert.deepEqual(resolveDaySlideSwipe({ dx: -200, velocity: -2, slotWidth: 350, hasPrev: false, hasNext: true }), { dir: 1 });
});

test("속도 계산 — 최근 100ms 창, 오래된 샘플은 버림", () => {
  assert.equal(daySlideVelocity([]), 0);
  assert.equal(daySlideVelocity([{ t: 0, x: 100 }]), 0);
  // 0ms 에 100 → 50ms 에 60 → 100ms 에 40 : 최근 100ms 창 전체 = -60px / 100ms
  assert.equal(daySlideVelocity([{ t: 0, x: 100 }, { t: 50, x: 60 }, { t: 100, x: 40 }]), -0.6);
  // 0ms 에 100(창 밖) → 200ms 에 50 → 250ms 에 30 : 창 안은 200→250 = -20px / 50ms
  assert.equal(daySlideVelocity([{ t: 0, x: 100 }, { t: 200, x: 50 }, { t: 250, x: 30 }]), -0.4);
  assert.equal(daySlideVelocity([{ t: 0, x: 0 }, { t: 10, x: 0 }]), 0, "시간 차 0 나눗셈 없음");
});

test("트랙 transform — 따라오는 오프셋 px 만 더한다(기준 위치는 margin-left:-100%), 커밋 오프셋은 방향대로", () => {
  assert.equal(daySlideTrackTransform(0), "translate3d(0px, 0, 0)");
  assert.equal(daySlideTrackTransform(-52.4), "translate3d(-52.4px, 0, 0)");
  assert.equal(daySlideTrackTransform(Number.NaN), "translate3d(0px, 0, 0)", "NaN 방어");
  assert.equal(daySlideCommitOffset(1, 350), -350, "다음 날 → 왼쪽");
  assert.equal(daySlideCommitOffset(-1, 350), 350, "전날 → 오른쪽");
  assert.equal(daySlideCommitOffset(1, -10), 0, "음수 폭 방어");
});
