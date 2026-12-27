/**
 * lib/garmin-vo2max.ts 단위 테스트 (외부 의존성 0 — Node 내장 test runner + 타입 스트리핑)
 *   실행: node --test scripts/garmin-vo2max.test.mjs   (booster-crew 폴더에서)
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  formatVo2MaxDateKo,
  formatVo2MaxValue,
  parseVo2MaxNumber,
  pickLatestVo2Max,
  pickNewerVo2Max,
  pickVo2MaxFromRawPayload,
} from "../lib/garmin-vo2max.ts";

test("parseVo2MaxNumber — 숫자·문자열 허용, 빈 값·범위 밖은 null", () => {
  assert.equal(parseVo2MaxNumber(62), 62);
  assert.equal(parseVo2MaxNumber("62.3"), 62.3);
  assert.equal(parseVo2MaxNumber(62.34), 62.3);
  assert.equal(parseVo2MaxNumber(null), null);
  assert.equal(parseVo2MaxNumber(undefined), null);
  assert.equal(parseVo2MaxNumber(""), null);
  assert.equal(parseVo2MaxNumber(0), null);
  assert.equal(parseVo2MaxNumber(5), null);
  assert.equal(parseVo2MaxNumber(200), null);
  assert.equal(parseVo2MaxNumber("abc"), null);
});

test("pickVo2MaxFromRawPayload — 가민 push(payload vO2Max) / 일별(vo2Max) / Personal API(vO2MaxValue)", () => {
  assert.equal(pickVo2MaxFromRawPayload({ vO2Max: 61 }), 61);
  assert.equal(pickVo2MaxFromRawPayload({ vo2Max: 62.0 }), 62);
  assert.equal(pickVo2MaxFromRawPayload({ vo2max: 62.3 }), 62.3);
  assert.equal(pickVo2MaxFromRawPayload({ vO2MaxValue: 62.0, vO2MaxPreciseValue: 62.3 }), 62);
  // 가민 push 처럼 키는 있지만 값이 null 이면 값 없음
  assert.equal(pickVo2MaxFromRawPayload({ vO2Max: null, averageHeartRateInBeatsPerMinute: 122 }), null);
  assert.equal(pickVo2MaxFromRawPayload({}), null);
  assert.equal(pickVo2MaxFromRawPayload(null), null);
  assert.equal(pickVo2MaxFromRawPayload("raw"), null);
  // vO2Max 가 null 이면 precise 값으로 폴백
  assert.equal(pickVo2MaxFromRawPayload({ vO2Max: null, vO2MaxPreciseValue: 62.3 }), 62.3);
});

test("pickLatestVo2Max — 가장 최근 측정일 선택, 같은 날은 웰니스 > 활동 > 크루 payload", () => {
  assert.equal(pickLatestVo2Max([]), null);
  const v = pickLatestVo2Max([
    { value: 61, dateKey: "2026-12-08", source: "garmin_activity" },
    { value: 62, dateKey: "2026-12-14", source: "wellness_daily" },
    { value: 60, dateKey: "2026-11-30", source: "crew_payload" },
  ]);
  assert.deepEqual(v, { value: 62, dateKey: "2026-12-14" });

  const sameDay = pickLatestVo2Max([
    { value: 62, dateKey: "2026-12-14", source: "crew_payload" },
    { value: 62.3, dateKey: "2026-12-14", source: "wellness_daily" },
  ]);
  assert.deepEqual(sameDay, { value: 62.3, dateKey: "2026-12-14" });

  // 잘못된 날짜·값 범위는 버린다
  const filtered = pickLatestVo2Max([
    { value: 62, dateKey: "not-a-date", source: "wellness_daily" },
    { value: 3, dateKey: "2026-12-26", source: "wellness_daily" },
    { value: 58, dateKey: "2026-10-26", source: "garmin_activity" },
  ]);
  assert.deepEqual(filtered, { value: 58, dateKey: "2026-10-26" });
});

test("pickNewerVo2Max — 측정일이 더 최근인 값", () => {
  assert.deepEqual(pickNewerVo2Max({ value: 62, dateKey: "2026-12-14" }, null), { value: 62, dateKey: "2026-12-14" });
  assert.deepEqual(pickNewerVo2Max(null, { value: 60, dateKey: "2026-11-30" }), { value: 60, dateKey: "2026-11-30" });
  assert.deepEqual(
    pickNewerVo2Max({ value: 62, dateKey: "2026-12-14" }, { value: 60, dateKey: "2026-11-30" }),
    { value: 62, dateKey: "2026-12-14" },
  );
  assert.deepEqual(
    pickNewerVo2Max({ value: 60, dateKey: "2026-11-30" }, { value: 62, dateKey: "2026-12-14" }),
    { value: 62, dateKey: "2026-12-14" },
  );
  assert.equal(pickNewerVo2Max(null, null), null);
});

test("표시 포맷 — 62.0 → '62' · 62.3 → '62.3' · 날짜는 '12월 14일'", () => {
  assert.equal(formatVo2MaxValue(62), "62");
  assert.equal(formatVo2MaxValue(62.0), "62");
  assert.equal(formatVo2MaxValue(62.3), "62.3");
  assert.equal(formatVo2MaxDateKo("2026-12-14"), "12월 14일");
  assert.equal(formatVo2MaxDateKo("2026-01-05"), "1월 5일");
  assert.equal(formatVo2MaxDateKo(""), "");
});
