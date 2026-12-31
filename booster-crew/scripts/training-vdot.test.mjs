/**
 * lib/training-vdot.ts · lib/vdot.ts 단위 테스트 (VDOT 이중 기준 · 표본 부족 · 산출 근거)
 *   실행: node --test scripts/training-vdot.test.mjs   (booster-crew 폴더에서)
 *
 *  ① 야외 1~2건 + 더 빠른 트레드밀 → 트레드밀 포함해 최댓값 VDOT (김무영님 실사례 재현)
 *  ② 야외 3건 이상 → 기존 야외 우선 유지 (빠른 트레드밀은 버림)
 *  ③ 표본 부족 (참고치) 배지 조건
 *  ④ PB 정상값 환산 + 비정상 오입력(VDOT 13725 사례 등) 필터링
 *  ⑤ 산출 근거 문자열 생성
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

// @/ 별칭 · 확장자 없는 상대 import 를 node --test 에서 그대로 해석하기 위한 훅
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

import {
  buildVdotResultFromVdot,
  computePbVdot,
  formatPbBasisLine,
  formatRaceTime,
  parseRaceTimeText,
} from "../lib/vdot.ts";

const trainingVdot = await import("../lib/training-vdot.ts");
const {
  VDOT_LOW_SAMPLE_BADGE,
  VDOT_LOW_SAMPLE_TREADMILL_NOTE,
  computeVdotTrainingSummary,
  formatVdotBasisLine,
  formatVdotLowSampleNote,
} = trainingVdot;

const TODAY = "2026-12-31";

/** 김무영님 실사례 — 최근 90일 가민 4건 (야외 10K 1건 + 더 빠른 트레드밀 3건) */
const KIM_LOGS = [
  { activity_date: "2026-12-27", distance_km: 21.11, duration_seconds: 7362, activity_type: "TREADMILL_RUNNING" },
  { activity_date: "2026-12-29", distance_km: 10.59, duration_seconds: 3600, activity_type: "TREADMILL_RUNNING" },
  { activity_date: "2026-12-30", distance_km: 12.64, duration_seconds: 4334, activity_type: "TREADMILL_RUNNING" },
  { activity_date: "2026-12-30", distance_km: 10.01, duration_seconds: 3591, activity_type: "RUNNING" },
];

/* ── ① 야외 1~2건이면 트레드밀 포함 ───────────────────────── */

test("① 야외 1건 + 더 빠른 트레드밀 3건 → 트레드밀을 포함해 최댓값 VDOT를 고른다 (김무영님 사례)", () => {
  const summary = computeVdotTrainingSummary({ garminLogs: KIM_LOGS, today: TODAY });
  assert.ok(summary);
  // 변경 전: 야외 1건만 써서 32.4 → 변경 후: 트레드밀 포함 최고(12/27 21.11km · 5:49/km) 35.5
  assert.ok(Math.abs(summary.vdot - 35.5) < 0.06, `vdot=${summary.vdot}`);
  assert.ok(summary.vdot > 32.4, "야외 1건 VDOT(32.4)보다 높아야 한다");
  assert.equal(summary.usedTreadmill, true);
  assert.equal(summary.analyzedRuns, 4);
  assert.equal(summary.outdoorRunCount, 1);
  assert.match(summary.garminDetail ?? "", /12\/27 .*트레드밀/);
});

test("① 야외 2건뿐이어도 더 빠른 트레드밀을 포함한다", () => {
  const logs = [
    { activity_date: "2026-12-27", distance_km: 21.11, duration_seconds: 7362, activity_type: "TREADMILL_RUNNING" },
    { activity_date: "2026-12-29", distance_km: 10.0, duration_seconds: 3700, activity_type: "RUNNING" },
    { activity_date: "2026-12-30", distance_km: 10.01, duration_seconds: 3591, activity_type: "RUNNING" },
  ];
  const summary = computeVdotTrainingSummary({ garminLogs: logs, today: TODAY });
  assert.ok(summary);
  assert.ok(Math.abs(summary.vdot - 35.5) < 0.06, `vdot=${summary.vdot}`);
  assert.equal(summary.usedTreadmill, true);
  assert.equal(summary.analyzedRuns, 3);
  assert.equal(summary.outdoorRunCount, 2);
  // 야외 2건뿐 → 여전히 표본 부족
  assert.equal(summary.lowSample, true);
});

test("① 야외 1건이 더 빠르면 트레드밀을 포함해도 야외 기록이 최고가 된다", () => {
  const logs = [
    { activity_date: "2026-12-27", distance_km: 10.0, duration_seconds: 4200, activity_type: "TREADMILL_RUNNING" }, // 느린 트레드밀
    { activity_date: "2026-12-30", distance_km: 10.01, duration_seconds: 3591, activity_type: "RUNNING" }, // 32.4
  ];
  const summary = computeVdotTrainingSummary({ garminLogs: logs, today: TODAY });
  assert.ok(summary);
  assert.ok(Math.abs(summary.vdot - 32.4) < 0.06, `vdot=${summary.vdot}`);
  assert.equal(summary.usedTreadmill, true); // 풀에 트레드밀이 포함됨
  assert.match(summary.basisLine, /12\/30 야외 10\.01km · 5:59\/km 기준/);
});

/* ── ② 야외 3건 이상이면 기존 야외 우선 유지 ───────────────── */

test("② 야외 기록이 3건 이상이면 더 빠른 트레드밀이 있어도 기존처럼 야외 기록만 쓴다", () => {
  const logs = [
    { activity_date: "2026-12-20", distance_km: 5.0, duration_seconds: 1680, activity_type: "RUNNING" }, // ~33.5
    { activity_date: "2026-12-24", distance_km: 10.0, duration_seconds: 3480, activity_type: "RUNNING" }, // ~32.4
    { activity_date: "2026-12-28", distance_km: 5.0, duration_seconds: 1620, activity_type: "RUNNING" }, // ~34.6
    { activity_date: "2026-12-27", distance_km: 21.11, duration_seconds: 7362, activity_type: "TREADMILL_RUNNING" }, // 35.5
  ];
  const summary = computeVdotTrainingSummary({ garminLogs: logs, today: TODAY });
  assert.ok(summary);
  assert.ok(summary.vdot < 35 && summary.vdot > 34, `vdot=${summary.vdot}`);
  assert.equal(summary.usedTreadmill, false);
  assert.equal(summary.analyzedRuns, 3);
  assert.equal(summary.lowSample, false);
  assert.match(summary.basisLine, /^최근 90일 가민 3건 중 최고 \(12\/28 야외 5km · 5:24\/km 기준\)$/);
});

/* ── ③ 표본 부족 (참고치) 배지 조건 ───────────────────────── */

test("③ 표본 부족 — 야외 1건 + 트레드밀 포함(4건)은 표본 부족 (참고치)", () => {
  const summary = computeVdotTrainingSummary({ garminLogs: KIM_LOGS, today: TODAY });
  assert.ok(summary);
  assert.equal(summary.lowSample, true);
  assert.equal(summary.lowSampleBadge, VDOT_LOW_SAMPLE_BADGE);
  assert.equal(summary.lowSampleBadge, "표본 부족 (참고치)");
  assert.equal(summary.lowSampleNote, VDOT_LOW_SAMPLE_TREADMILL_NOTE);
  assert.equal(
    summary.lowSampleNote,
    "참고치 · 야외 기록이 적어 트레드밀을 포함해 계산했어요. 전력주·대회 기록이 쌓이면 더 정확해져요.",
  );
});

test("③ 표본 부족 — 유효 기록이 1건뿐이면 배지가 붙는다", () => {
  const summary = computeVdotTrainingSummary({
    garminLogs: [KIM_LOGS[3]],
    today: TODAY,
  });
  assert.ok(summary);
  assert.equal(summary.lowSample, true);
  assert.equal(summary.lowSampleBadge, "표본 부족 (참고치)");
  assert.equal(summary.usedTreadmill, false);
  // 트레드밀을 포함하지 않았으니 문구에 '트레드밀을 포함해'가 나오면 안 된다
  assert.ok(!summary.lowSampleNote?.includes("트레드밀을 포함해"));
  assert.match(summary.lowSampleNote ?? "", /^참고치 · 야외 기록이 적어/);
});

test("③ 표본 부족 — 야외 3건 이상이고 계산에 쓴 기록도 3건 이상이면 배지가 없다", () => {
  const logs = [
    { activity_date: "2026-12-20", distance_km: 5.0, duration_seconds: 1680, activity_type: "RUNNING" },
    { activity_date: "2026-12-24", distance_km: 10.0, duration_seconds: 3480, activity_type: "RUNNING" },
    { activity_date: "2026-12-28", distance_km: 5.0, duration_seconds: 1620, activity_type: "RUNNING" },
  ];
  const summary = computeVdotTrainingSummary({ garminLogs: logs, today: TODAY });
  assert.ok(summary);
  assert.equal(summary.lowSample, false);
  assert.equal(summary.lowSampleBadge, null);
  assert.equal(summary.lowSampleNote, null);
});

test("③ 표본 부족 — 야외 3건이어도 5km 이상이 1~2건뿐이면(계산 표본 1~2건) 표본 부족", () => {
  const logs = [
    { activity_date: "2026-12-20", distance_km: 5.0, duration_seconds: 1680, activity_type: "RUNNING" },
    { activity_date: "2026-12-24", distance_km: 4.0, duration_seconds: 1320, activity_type: "RUNNING" },
    { activity_date: "2026-12-28", distance_km: 4.2, duration_seconds: 1400, activity_type: "RUNNING" },
  ];
  const summary = computeVdotTrainingSummary({ garminLogs: logs, today: TODAY });
  assert.ok(summary);
  assert.equal(summary.analyzedRuns, 1); // 5km 이상 우선 → 1건
  assert.equal(summary.lowSample, true);
  assert.equal(summary.lowSampleBadge, "표본 부족 (참고치)");
});

test("③ 표본 부족 — 최근 90일 3km 이상 기록이 없어 폴백(tier 2)으로 계산해도 참고치 배지", () => {
  const logs = [
    { activity_date: "2026-12-20", distance_km: 2.0, duration_seconds: 720, activity_type: "RUNNING" },
    { activity_date: "2026-12-24", distance_km: 2.2, duration_seconds: 800, activity_type: "RUNNING" },
    { activity_date: "2026-12-28", distance_km: 2.5, duration_seconds: 900, activity_type: "RUNNING" },
    { activity_date: "2026-12-29", distance_km: 2.5, duration_seconds: 910, activity_type: "RUNNING" },
  ];
  const summary = computeVdotTrainingSummary({ garminLogs: logs, today: TODAY });
  assert.ok(summary);
  assert.equal(summary.tier, 2);
  assert.equal(summary.isFallback, true);
  assert.equal(summary.lowSample, true);
  assert.equal(summary.lowSampleBadge, "표본 부족 (참고치)");
  assert.match(summary.lowSampleNote ?? "", /^참고치 · 최근 90일 기록이 적어/);
});

/* ── ④ PB 정상값 환산 · 비정상 오입력 필터링 ────────────────── */

test("④ 기록 문자열 파싱 — 정상 형식만 초로 바꾼다", () => {
  assert.equal(parseRaceTimeText("19:08"), 1148);
  assert.equal(parseRaceTimeText("40:48"), 2448);
  assert.equal(parseRaceTimeText("1:33:40"), 5620);
  assert.equal(parseRaceTimeText("03:06:36"), 11196);
  assert.equal(parseRaceTimeText("0:00"), 0);
  assert.equal(parseRaceTimeText("1:48"), 108);
  // 형식 오류 — null
  assert.equal(parseRaceTimeText(""), null);
  assert.equal(parseRaceTimeText("530"), null);
  assert.equal(parseRaceTimeText("74"), null);
  assert.equal(parseRaceTimeText("19:60"), null);
  assert.equal(parseRaceTimeText("1:60:00"), null);
  assert.equal(parseRaceTimeText("1:1807"), null);
  assert.equal(parseRaceTimeText("1:33:4"), null);
  assert.equal(parseRaceTimeText("abc"), null);
});

test("④ 김무영님 PB 4종 → PB 기준 VDOT 52.5 (최고 환산 5K 19:08) + 예상 완주 기록", () => {
  const pb = computePbVdot({ pb5k: "19:08", pb10k: "40:48", pbHalf: "1:33:40", pbFull: "3:29:48" });
  assert.ok(pb);
  assert.equal(pb.vdotLabel, "52.5");
  assert.equal(pb.basis.key, "5k");
  assert.equal(pb.validCount, 4);
  assert.equal(pb.excludedCount, 0);
  assert.equal(pb.predictions.length, 4);
  const byKey = Object.fromEntries(pb.predictions.map((p) => [p.key, formatRaceTime(p.seconds)]));
  assert.deepEqual(byKey, { "5k": "19:08", "10k": "39:40", half: "1:27:48", full: "3:03:07" });
  assert.equal(formatPbBasisLine(pb), "입력 PB 4종 중 최고 (5K 19:08 기준)");
});

test("④ 비정상 오입력은 안전하게 제외한다 — 하프 1:48(김상훈님 사례) → VDOT 13725 같은 값이 나오지 않는다", () => {
  const pb = computePbVdot({ pb5k: "23:00", pb10k: "46:00", pbHalf: "1:48" });
  assert.ok(pb);
  assert.equal(pb.excludedCount, 1); // 하프 1:48 은 초 단위로 읽으면 108초 → 세계기록 하한 미달
  assert.equal(pb.validCount, 2);
  assert.ok(pb.vdot < 60, `vdot=${pb.vdot}`); // 13725 같은 비정상 값이면 안 된다
  assert.equal(pb.basis.key, "10k");
  assert.equal(pb.vdotLabel, "44.1");
});

test("④ 비정상 값만 있으면 PB 기준 VDOT를 만들지 않는다 (null)", () => {
  assert.equal(computePbVdot({ pb5k: "00:00", pb10k: "530", pbHalf: "1:1807", pbFull: "0:00:00" }), null);
  assert.equal(computePbVdot({ pb5k: "10:00" }), null); // 5K 세계기록(12:30)보다 빠른 입력
  assert.equal(computePbVdot({ pbHalf: "18:06" }), null); // 하프 18분 → 세계기록 하한 미달
  assert.equal(computePbVdot({ pb5k: "25", pb10k: "50", pbHalf: "2", pbFull: "5" }), null);
  assert.equal(computePbVdot({ pb5k: null, pb10k: "", pbHalf: undefined, pbFull: " " }), null);
});

test("④ 일부만 유효해도 그 기록으로 계산한다 (하프 1:11 같은 오입력은 무시)", () => {
  const pb = computePbVdot({ pb5k: "16:40", pb10k: "31:57", pbHalf: "1:11", pbFull: "2:27" });
  assert.ok(pb);
  assert.equal(pb.validCount, 2);
  assert.equal(pb.excludedCount, 2);
  assert.equal(pb.basis.key, "10k");
  assert.equal(pb.vdotLabel, "67.6");
  assert.ok(pb.vdot > 60 && pb.vdot < 80, `vdot=${pb.vdot}`);
});

/* ── ⑤ 산출 근거 문자열 생성 ────────────────────────────────── */

test("⑤ 산출 근거 — 트레드밀 기록이 최고일 때 (김무영님 사례)", () => {
  const line = formatVdotBasisLine({
    tier: 1,
    poolCount: 4,
    winner: { date: "2026-12-27", km: 21.11, sec: 7362, kind: "treadmill" },
  });
  assert.equal(line, "최근 90일 가민 4건 중 최고 (12/27 트레드밀 21.11km · 5:49/km 기준)");
});

test("⑤ 산출 근거 — 야외 기록이 최고일 때 · 폴백일 때", () => {
  const outdoor = formatVdotBasisLine({
    tier: 1,
    poolCount: 1,
    winner: { date: "2026-12-30", km: 10.01, sec: 3591, kind: "outdoor" },
  });
  assert.equal(outdoor, "최근 90일 가민 1건 중 최고 (12/30 야외 10.01km · 5:59/km 기준)");

  const allTime = formatVdotBasisLine({
    tier: 3,
    poolCount: 2,
    winner: { date: "2026-08-01", km: 5, sec: 1500, kind: "outdoor" },
  });
  assert.equal(allTime, "전체 가민 기록 2건 중 최고 (8/1 야외 5km · 5:00/km 기준)");

  assert.equal(formatVdotBasisLine({ tier: 1, poolCount: 3, winner: null }), "");
});

test("⑤ 표본 부족 안내 문구 — 트레드밀 포함 여부에 따라 달라진다", () => {
  assert.equal(
    formatVdotLowSampleNote({ tier: 1, outdoorCount: 1, usedTreadmill: true }),
    "참고치 · 야외 기록이 적어 트레드밀을 포함해 계산했어요. 전력주·대회 기록이 쌓이면 더 정확해져요.",
  );
  assert.equal(
    formatVdotLowSampleNote({ tier: 1, outdoorCount: 2, usedTreadmill: false }),
    "참고치 · 야외 기록이 적어 참고치로 보여 줘요. 전력주·대회 기록이 쌓이면 더 정확해져요.",
  );
  assert.equal(
    formatVdotLowSampleNote({ tier: 2, outdoorCount: 0, usedTreadmill: true }),
    "참고치 · 최근 90일 기록이 적어 보유 가민 기록으로 계산했어요. 전력주·대회 기록이 쌓이면 더 정확해져요.",
  );
});

/* ── 기존 계산 안정성 (회귀) ────────────────────────────────── */

test("기존 훈련 페이스 계산은 그대로 — VDOT 35.5의 E·M·T·I·R 구간이 나온다", () => {
  const result = buildVdotResultFromVdot(35.5);
  assert.equal(result.zones.length, 5);
  assert.deepEqual(result.zones.map((z) => z.key), ["E", "M", "T", "I", "R"]);
  assert.ok(result.zones.every((z) => z.fastSecPerKm > 0 && z.slowSecPerKm > z.fastSecPerKm));
  assert.equal(formatRaceTime(result.predictions[0].seconds), "26:39");
});
