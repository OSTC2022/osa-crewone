/**
 * lib/vdot-karvonen.ts 단위 테스트 — 카르보넨(%HRR) + Daniels–Gilbert VDOT 추정
 *   실행: node --test scripts/vdot-karvonen.test.mjs   (booster-crew 폴더에서)
 *
 *  ① Swain(%HRR ≈ %VO2R) + Daniels–Gilbert 산소비용식 = 손계산 일치
 *  ② %HRR 60% 미만(이지런)·95% 초과(스프린트) 제외, 2km 미만 제외·3km 미만 가중치 0.25
 *  ③ 트레드밀 −2% · 고도(GAP) 순경사 보정과 상한(−3%/+6%)
 *  ④ 최신성 가중치(반감기 30일)
 *  ⑤ 스트림 가중평균 — 이상치 1건에 휘둘리지 않음
 *  ⑥ 등속 러닝은 랩 스플릿 사용 / 인터벌(랩 페이스 CV > 10%)은 러닝 전체 평균으로 폴백
 *  ⑦ 에어로빅 디커플링(Pa:HR) 계산
 *  ⑧ 하프·풀 지구력 보정(주간 볼륨·최장거리·디커플링)
 *  ⑨ 신뢰도 등급 · 가민 VO₂ Max 교차 검증 · 거리별 예상 범위
 *  ⑩ 관측 최고 심박 스파이크 제거 · 나이 추정 최대심박(Tanaka)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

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

const {
  KARVONEN_DEFAULT_HR_REST,
  KARVONEN_GAP_MAX,
  KARVONEN_GAP_MIN,
  KARVONEN_TREADMILL_COST_FACTOR,
  VO2_REST,
  computeDecouplingPct,
  computeKarvonenVdotEstimate,
  elevationAdjustFactor,
  karvonenHrrFraction,
  lapPaceCv,
  resolveObservedHrMax,
  tanakaHrMax,
  trimmedWeightedMean,
  weightedMedian,
} = await import("../lib/vdot-karvonen.ts");
const { oxygenCost, raceSecondsForVdot, formatRaceTime } = await import("../lib/vdot.ts");

const TODAY = "2026-12-31";

function daysBefore(days) {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

let seq = 0;
function run(overrides = {}) {
  seq += 1;
  return {
    id: `r${seq}`,
    dateKey: daysBefore(1),
    distanceKm: 10,
    durationSec: 2400,
    avgHr: 144,
    maxHr: 165,
    cadenceSpm: 176,
    elevationGainM: null,
    elevationLossM: null,
    isTreadmill: false,
    laps: [],
    ...overrides,
  };
}

const BASE_INPUT = {
  today: TODAY,
  hrMax: 180,
  hrMaxSource: "user",
  hrRest: 60,
  hrRestSource: "user",
  garminVo2Max: null,
  ageYears: 40,
};

test("① 저강도 러닝 1건 — Swain(%HRR≈%VO2R) + Daniels–Gilbert 산소비용식 손계산과 일치", () => {
  // 10km 40분 → v = 250 m/min, HR 144 / HRmax 180 / HRrest 60 → %HRR = 0.70
  const expected = VO2_REST + (oxygenCost(250) - VO2_REST) / 0.7;
  const est = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [run()] });
  assert.ok(est, "estimate must exist");
  assert.equal(est.vdot, Math.round(expected * 10) / 10);
  assert.equal(est.usedRuns, 1);
  assert.equal(est.usedSegments, 1);
  assert.equal(est.avgHrrPct, 70);
  assert.equal(est.segments[0].hrrPct, 70);
  assert.equal(est.segments[0].method, "run");
  // 예상 기록은 VDOT 기반 Daniels 완주 기록과 같다(보정 0)
  const noPenalty = run({ dateKey: daysBefore(1), distanceKm: 30, durationSec: 7200, avgHr: 144 });
  const noPenalty2 = run({ dateKey: daysBefore(3), distanceKm: 30, durationSec: 7200, avgHr: 144 });
  const estFull = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [noPenalty, noPenalty2] });
  assert.equal(estFull.vdot, Math.round(expected * 10) / 10, "충분한 볼륨이면 기록 보정 0 → VDOT 일치");
  assert.equal(estFull.penalties.full, 0);
});

test("① 예상 완주 기록은 5K < 10K < 하프 < 풀 순서로 길어지고 VDOT 공식과 일치", () => {
  const est = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [run()] });
  const secs = est.predictions.map((p) => p.seconds);
  assert.deepEqual(est.predictions.map((p) => p.key), ["5k", "10k", "half", "full"]);
  for (let i = 1; i < secs.length; i += 1) assert.ok(secs[i] > secs[i - 1]);
  // 예상 기록 = Daniels 완주 기록 × (1 + 지구력 보정). 5K 는 보정이 없다.
  assert.equal(est.penalties["5k"], 0);
  assert.ok(Math.abs(est.predictions[0].seconds - raceSecondsForVdot(5000, est.vdot)) < 2);
  assert.ok(
    Math.abs(
      est.predictions[1].seconds - raceSecondsForVdot(10000, est.vdot) * (1 + est.penalties["10k"] / 100),
    ) < 3,
  );
  // 범위는 중심값을 사이에 둔다
  assert.ok(est.predictions[0].rangeLowSec < est.predictions[0].seconds);
  assert.ok(est.predictions[0].rangeHighSec > est.predictions[0].seconds);
});

test("② %HRR 60% 미만(이지런)은 역산에 쓰지 않는다", () => {
  // HR 130 → (130−60)/(180−60) = 58.3%
  const est = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [run({ avgHr: 130 })] });
  assert.equal(est, null);
  const est2 = computeKarvonenVdotEstimate({
    ...BASE_INPUT,
    runs: [run({ avgHr: 130 }), run({ avgHr: 144 })],
  });
  assert.equal(est2.usedRuns, 1);
  const excluded = est2.runs.find((r) => r.avgHr === 130);
  assert.equal(excluded.status, "excluded");
  assert.match(excluded.reason, /60% HRR/);
});

test("② %HRR 95% 초과(스프린트) · 2km 미만 · 심박 없음 · 보행 케이던스는 제외", () => {
  // HR 176 → 96.7%
  const sprint = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [run({ avgHr: 176 })] });
  assert.equal(sprint, null);
  const short = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [run({ distanceKm: 1.8, durationSec: 500 })] });
  assert.equal(short, null);
  const noHr = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [run({ avgHr: null })] });
  assert.equal(noHr, null);
  // 케이던스 116 spm → 보행 수준으로 보고 제외
  const walkCadence = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [run({ cadenceSpm: 116 })] });
  assert.equal(walkCadence, null);
});

test("② 3km 미만 기록은 가중치 ×0.25 로 제한", () => {
  const est = computeKarvonenVdotEstimate({
    ...BASE_INPUT,
    runs: [run({ dateKey: daysBefore(0), distanceKm: 2.5, durationSec: 600, avgHr: 144 })],
  });
  assert.ok(est);
  const seg = est.segments[0];
  // recency 1 × short 0.25 × durationFactor(600/600=1) = 0.25
  assert.equal(seg.weight, 0.25);
  const fullRun = computeKarvonenVdotEstimate({
    ...BASE_INPUT,
    runs: [run({ dateKey: daysBefore(0), distanceKm: 10, durationSec: 2400, avgHr: 144 })],
  });
  // 2.5km 10분(600초) → 속도는 같지 않다: 2.5km/600s = 250 m/min → 같은 VDOT
  assert.equal(Math.round(fullRun.vdot), Math.round(est.vdot));
});

test("③ 트레드밀은 공기저항 부재 보정(산소비용 ×0.98)로 보수적으로 낮아진다", () => {
  const outdoor = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [run()] });
  const treadmill = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [run({ isTreadmill: true })] });
  const expected = VO2_REST + (oxygenCost(250) * KARVONEN_TREADMILL_COST_FACTOR - VO2_REST) / 0.7;
  assert.equal(treadmill.vdot, Math.round(expected * 10) / 10);
  assert.ok(treadmill.vdot < outdoor.vdot, "트레드밀 추정치는 야외보다 낮아야 한다");
  assert.ok(treadmill.treadmillPct === 100);
});

test("③ 고도 보정(GAP) — 순상승 기준 · 왕복 코스는 1.0 · 상한 +6% / 하한 −3%", () => {
  // +100m 오르고 −100m 내려온 왕복 → 순상승 0 → 보정 없음
  assert.equal(
    elevationAdjustFactor({ elevationGainM: 100, elevationLossM: 100, distanceKm: 10, isTreadmill: false }),
    1,
  );
  // +100m · 내리막 없음 → 순경사 1% → +4.5%
  const up = elevationAdjustFactor({ elevationGainM: 100, elevationLossM: 0, distanceKm: 10, isTreadmill: false });
  assert.ok(Math.abs(up - 1.045) < 1e-9);
  // 과보정 방지 상한 +6%
  assert.equal(
    elevationAdjustFactor({ elevationGainM: 500, elevationLossM: 0, distanceKm: 5, isTreadmill: false }),
    KARVONEN_GAP_MAX,
  );
  // 내리막 우세 하한 −3%
  assert.equal(
    elevationAdjustFactor({ elevationGainM: 0, elevationLossM: 200, distanceKm: 5, isTreadmill: false }),
    1,
    "상승 기록이 없으면 보정하지 않는다",
  );
  assert.equal(
    elevationAdjustFactor({ elevationGainM: 10, elevationLossM: 300, distanceKm: 5, isTreadmill: false }),
    KARVONEN_GAP_MIN,
  );
  // 트레드밀은 고도 보정 없음
  assert.equal(
    elevationAdjustFactor({ elevationGainM: 200, elevationLossM: 0, distanceKm: 10, isTreadmill: true }),
    1,
  );
  // 실제 반영 확인 — 같은 러닝이라도 순상승이 있으면 요구 VO2 가 커져 VDOT 추정치가 소폭 올라간다
  const flat = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [run()] });
  const hilly = computeKarvonenVdotEstimate({
    ...BASE_INPUT,
    runs: [run({ elevationGainM: 100, elevationLossM: 0 })],
  });
  const expected = VO2_REST + (oxygenCost(250) * 1.045 - VO2_REST) / 0.7;
  assert.equal(hilly.vdot, Math.round(expected * 10) / 10);
  assert.ok(hilly.vdot > flat.vdot);
  const loop = computeKarvonenVdotEstimate({
    ...BASE_INPUT,
    runs: [run({ elevationGainM: 100, elevationLossM: 100 })],
  });
  assert.equal(loop.vdot, flat.vdot, "왕복 코스는 과보정 없음");
});

test("④ 최신성 가중치 — 반감기 30일 (오늘 1 · 30일 전 0.5 · 60일 전 0.25)", () => {
  const est = computeKarvonenVdotEstimate({
    ...BASE_INPUT,
    runs: [
      run({ dateKey: daysBefore(0) }),
      run({ dateKey: daysBefore(30) }),
      run({ dateKey: daysBefore(60) }),
    ],
  });
  const byDate = new Map(est.segments.map((s) => [s.dateKey, s.weight]));
  const w0 = byDate.get(daysBefore(0));
  const w30 = byDate.get(daysBefore(30));
  const w60 = byDate.get(daysBefore(60));
  assert.ok(Math.abs(w30 / w0 - 0.5) < 1e-9);
  assert.ok(Math.abs(w60 / w0 - 0.25) < 1e-9);
});

test("⑤ 트림 가중평균 — 이상치 1건에 휘둘리지 않는다", () => {
  const est = computeKarvonenVdotEstimate({
    ...BASE_INPUT,
    runs: [
      run({ dateKey: daysBefore(0) }),
      run({ dateKey: daysBefore(1) }),
      run({ dateKey: daysBefore(2) }),
      run({ dateKey: daysBefore(3) }),
      run({ dateKey: daysBefore(4) }),
      // 이상치 1건: 같은 HR 144 인데 훨씬 느린 12분/km 조깅 (HRR 70% 인데 속도 낮음 → VDOT 낮게 나옴)
      run({ dateKey: daysBefore(5), distanceKm: 5, durationSec: 3600, avgHr: 144 }),
    ],
  });
  const normal = VO2_REST + (oxygenCost(250) - VO2_REST) / 0.7;
  assert.equal(est.vdot, Math.round(normal * 10) / 10, "이상치가 트림되어 5건의 값으로 수렴");
  assert.equal(est.trimmedCount, 1);

  // 함수 직접 검증
  const trimmed = trimmedWeightedMean(
    [
      [40, 1],
      [50, 1],
      [50, 1],
      [50, 1],
      [50, 1],
      [50, 1],
    ],
    0.2,
  );
  assert.equal(trimmed.value, 50);
  assert.equal(trimmed.trimmed, 1);
  assert.equal(weightedMedian([[40, 1], [50, 1], [60, 1]]), 50);
});

test("⑥ 등속 러닝은 랩 스플릿으로, 첫 랩(저심박)은 제외하고 나머지 랩으로 계산", () => {
  // 5개 랩 — 1랩은 워밍업(HR 120: 50% HRR → 제외), 2~5랩은 HR 144(70%) 균일 페이스
  const laps = [
    { distanceKm: 1, durationSec: 285, avgHr: 120 }, // 느린 워밍업 랩 (HRR 50% → 제외)
    { distanceKm: 1, durationSec: 240, avgHr: 144 },
    { distanceKm: 1, durationSec: 240, avgHr: 144 },
    { distanceKm: 1, durationSec: 240, avgHr: 144 },
    { distanceKm: 1, durationSec: 240, avgHr: 144 },
  ];
  const cv = lapPaceCv(laps);
  assert.ok(cv <= 0.1);
  const est = computeKarvonenVdotEstimate({
    ...BASE_INPUT,
    runs: [
      run({
        distanceKm: 5,
        durationSec: 1245,
        avgHr: 143,
        laps,
      }),
    ],
  });
  assert.equal(est.segments.length, 4);
  assert.ok(est.segments.every((s) => s.method === "lap"));
  assert.equal(est.runs[0].method, "lap");
  const expected = VO2_REST + (oxygenCost(250) - VO2_REST) / 0.7;
  assert.equal(est.vdot, Math.round(expected * 10) / 10);
});

test("⑥ 인터벌(랩 페이스 CV > 10%)은 랩별 역산 대신 러닝 전체 평균으로 폴백", () => {
  const laps = [
    { distanceKm: 1, durationSec: 200, avgHr: 150 },
    { distanceKm: 1, durationSec: 330, avgHr: 140 },
    { distanceKm: 1, durationSec: 200, avgHr: 155 },
    { distanceKm: 1, durationSec: 330, avgHr: 145 },
  ];
  assert.ok(lapPaceCv(laps) > 0.1);
  const est = computeKarvonenVdotEstimate({
    ...BASE_INPUT,
    runs: [run({ distanceKm: 4, durationSec: 1060, avgHr: 150, laps })],
  });
  assert.equal(est.segments.length, 1);
  assert.equal(est.segments[0].method, "run");
  assert.equal(est.runs[0].method, "run");
  assert.equal(est.runs[0].segmentsUsed, 1);
});

test("⑦ 에어로빅 디커플링(Pa:HR) — 등속이면 0%, 후반 심박 상승이면 양수", () => {
  const steady = [
    { distanceKm: 1, durationSec: 300, avgHr: 150 },
    { distanceKm: 1, durationSec: 300, avgHr: 150 },
    { distanceKm: 1, durationSec: 300, avgHr: 150 },
    { distanceKm: 1, durationSec: 300, avgHr: 150 },
    { distanceKm: 1, durationSec: 300, avgHr: 150 },
    { distanceKm: 1, durationSec: 300, avgHr: 150 },
  ];
  assert.ok(Math.abs(computeDecouplingPct(steady, 180, 60)) < 1e-9);
  const drift = steady.map((l, i) => ({ ...l, avgHr: i < 3 ? 145 : 160 }));
  const d = computeDecouplingPct(drift, 180, 60);
  assert.ok(d > 5, `후반 심박 상승 → 디커플링 양수 (${d})`);
  assert.equal(computeDecouplingPct(steady.slice(0, 3), 180, 60), null, "랩 4개 미만은 계산하지 않는다");
});

test("⑧ 지구력 보정 — 볼륨·최장거리 충분하면 0%, 부족하면 하프·풀에 보수적 페널티", () => {
  // 충분: 최근 28일에 총 240km(주 60km) · 최장 30km
  const enoughRuns = [];
  for (let i = 0; i < 8; i += 1) {
    enoughRuns.push(run({ dateKey: daysBefore(i * 3), distanceKm: 30, durationSec: 7200, avgHr: 144 }));
  }
  const enough = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: enoughRuns });
  assert.equal(enough.penalties.full, 0);
  assert.equal(enough.penalties.half, 0);
  assert.equal(enough.penalties["10k"], 0);
  assert.equal(enough.penalties["5k"], 0);

  // 부족: 3km 1건 → 주간 볼륨·최장거리 모두 미달
  const low = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [run({ distanceKm: 3, durationSec: 720, avgHr: 144 })] });
  assert.equal(low.penalties["5k"], 0, "5K 는 지구력 보정 없음");
  assert.ok(low.penalties["10k"] <= 1.5, "10K 는 거의 무보정(최대 1.5%)");
  assert.ok(low.penalties.half > 0 && low.penalties.half <= 5);
  assert.ok(low.penalties.full > low.penalties.half && low.penalties.full <= 9);
  // 페널티는 예상 기록(초)에 반영된다
  const raws = raceSecondsForVdot(42195, low.vdot);
  const ratio = low.predictions[3].seconds / raws;
  assert.ok(Math.abs(ratio - (1 + low.penalties.full / 100)) < 0.003);
});

test("⑨ 신뢰도 — 기록이 많고 일관되며 심박 설정이 사용자 입력이면 높음, 1건이면 낮음(참고치)", () => {
  const many = [];
  for (let i = 0; i < 12; i += 1) {
    many.push(run({ dateKey: daysBefore(i * 2), distanceKm: 10, durationSec: 2400 + (i % 3) * 20, avgHr: 144 }));
  }
  const high = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: many });
  assert.equal(high.confidence, "high");
  assert.equal(high.confidenceLabel, "신뢰도 높음");

  const low = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [run()] });
  assert.equal(low.confidence, "low");
  assert.equal(low.confidenceLabel, "신뢰도 낮음 (참고치)");

  // 최대심박이 나이 추정이고 안정시가 기본 추정이면 신뢰도가 내려간다
  const estimated = computeKarvonenVdotEstimate({
    ...BASE_INPUT,
    hrMaxSource: "age_estimate",
    hrRestSource: "default",
    runs: many,
  });
  assert.ok(estimated.confidenceScore < high.confidenceScore);
  assert.notEqual(estimated.confidence, "high");
});

test("⑨ 가민 VO₂ Max 와 크게 어긋나면 신뢰도만 낮추고(값은 유지) mismatch 로 표시", () => {
  const runs = [run()];
  const base = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs });
  const ok = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs, garminVo2Max: base.vdot });
  assert.equal(ok.garminCheck, "ok");
  assert.equal(ok.garminDiffPct, 0);
  const mismatch = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs, garminVo2Max: base.vdot * 0.6 });
  assert.equal(mismatch.garminCheck, "mismatch");
  assert.equal(mismatch.vdot, base.vdot, "값을 억지로 맞추지 않는다");
  assert.ok(mismatch.confidenceScore < base.confidenceScore);
});

test("⑨ 예상 범위 — 데이터가 적고 신뢰도가 낮을수록 넓어진다", () => {
  const many = [];
  for (let i = 0; i < 12; i += 1) many.push(run({ dateKey: daysBefore(i * 2) }));
  const high = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: many });
  const low = computeKarvonenVdotEstimate({ ...BASE_INPUT, runs: [run()] });
  const width = (e, key) => {
    const p = e.predictions.find((x) => x.key === key);
    return ((p.rangeHighSec - p.rangeLowSec) / p.seconds) * 100;
  };
  assert.ok(width(low, "5k") > width(high, "5k"));
  // 같은 신뢰도라면 풀 > 하프 > 10K > 5K 순으로 범위가 넓다
  assert.ok(width(high, "full") > width(high, "5k"));
});

test("⑩ 관측 최고 심박 — 평균보다 40 bpm 넘게 튀는 값은 센서 스파이크로 버린다", () => {
  const runs = [
    { avgHr: 142, maxHr: 208 }, // 스파이크(평균 대비 +66)
    { avgHr: 141, maxHr: 166 },
    { avgHr: 145, maxHr: 165 },
  ];
  assert.equal(resolveObservedHrMax(runs), 166);
  assert.equal(resolveObservedHrMax([{ avgHr: 177, maxHr: 199 }]), 199);
  assert.equal(resolveObservedHrMax([{ avgHr: null, maxHr: 180 }]), null);
});

test("⑩ 나이 추정 최대심박 — Tanaka 208 − 0.7 × 나이", () => {
  assert.equal(tanakaHrMax(40), 180);
  assert.equal(tanakaHrMax(44), 177);
  assert.equal(tanakaHrMax(42), 179);
  assert.equal(tanakaHrMax(null), null);
  assert.equal(tanakaHrMax(3), null);
});

test("② 카르보넨 %HRR 유효성 — 최대심박 > 안정시심박+20 이어야 계산", () => {
  assert.equal(karvonenHrrFraction(144, 180, 60), 0.7);
  assert.equal(karvonenHrrFraction(180, 180, 60), null);
  assert.equal(karvonenHrrFraction(75, 80, 60), null, "최대심박이 안정시보다 20 이상 높지 않으면 null");
  assert.equal(karvonenHrrFraction(null, 180, 60), null);
  assert.equal(KARVONEN_DEFAULT_HR_REST, 60);
});

test("산출 근거 문구 — 심박 출처·케이던스·보폭·보정 내역을 투명하게 담는다", () => {
  const est = computeKarvonenVdotEstimate({
    ...BASE_INPUT,
    hrMaxSource: "garmin_observed",
    hrRestSource: "default",
    runs: [run({ distanceKm: 10, durationSec: 2400, avgHr: 144, cadenceSpm: 180 })],
  });
  assert.match(est.basisLine, /유효 1세션/);
  assert.match(est.basisLine, /카르보넨 %HRR/);
  assert.match(est.detailLine, /최대심박 180\(가민 실측 최고\)/);
  assert.match(est.detailLine, /안정시 60\(기본 추정\)/);
  assert.match(est.detailLine, /평균심박 144bpm/);
  assert.match(est.detailLine, /%HRR 70%/);
  assert.match(est.detailLine, /케이던스 180spm/);
  assert.match(est.detailLine, /보폭 1\.39m/);
  assert.match(est.adjustLine, /지구력 보정/);
  // 추정치(참고용)는 라벨 배열에 있다
  assert.equal(formatRaceTime(est.predictions[0].seconds).includes(":"), true);
});

test("화면 — /pace 예상 기록 카드에서 「산출 근거」 박스를 노출하지 않는다 (내부 계산·문구 생성은 유지)", () => {
  const view = fs.readFileSync(path.join(ROOT, "components/vdot-detail-view.tsx"), "utf8");
  // 최근 가민 기준·PB 기준 두 탭 모두 — 산출 근거 박스 UI 제거
  assert.ok(!view.includes("산출 근거"), "산출 근거 문구가 화면 컴포넌트에 남으면 안 된다");
  for (const id of [
    "vdot-race-basis-box",
    "vdot-race-basis-line",
    "vdot-karvonen-hr-line",
    "vdot-karvonen-adjust-line",
    "vdot-race-low-sample-note",
    "vdot-race-pb-note",
  ]) {
    assert.ok(!view.includes(`data-testid="${id}"`), `${id} 가 화면에 남아 있다`);
  }
  // 예상 기록 카드의 나머지 UI(두 탭·VDOT 배지·4종 기록·범위)는 그대로
  assert.ok(view.includes('data-testid="vdot-race-predictions"'));
  assert.ok(view.includes('data-testid="vdot-prediction-tab-garmin"'));
  assert.ok(view.includes('data-testid="vdot-prediction-tab-pb"'));
  assert.ok(view.includes('data-testid="vdot-race-grid"'));
  assert.ok(view.includes('data-testid="vdot-race-basis"'));
});

test("화면 — /pace 예상 기록 카드에서 신뢰도·참고용·가민 VO₂ Max 대비 3종 배지를 노출하지 않는다 (내부 계산 유지)", () => {
  const view = fs.readFileSync(path.join(ROOT, "components/vdot-detail-view.tsx"), "utf8");
  // 요청: "신뢰도 높음 라인도 없애줘 3개" — 카르보넨 배지 3종 (신뢰도 · 생리학 추정치(참고용) · 가민 VO₂ Max 대비)
  for (const id of [
    "vdot-karvonen-badges",
    "vdot-karvonen-confidence-badge",
    "vdot-karvonen-reference-badge",
    "vdot-karvonen-garmin-check",
  ]) {
    assert.ok(!view.includes(`data-testid="${id}"`), `${id} 가 화면에 남아 있다`);
  }
  assert.ok(!view.includes("생리학 추정치(참고용)"), "참고용 배지 문구가 남아 있다");
  assert.ok(!view.includes("confidenceLabel"), "신뢰도 배지 라벨이 남아 있다");
  assert.ok(!view.includes("garminDiffPct"), "가민 VO₂ Max 대비 문구가 남아 있다");
  // 예상 기록 카드의 나머지 UI(두 탭·VDOT 배지·4종 기록·범위·표본 부족 배지)는 그대로
  assert.ok(view.includes('data-testid="vdot-race-basis"'));
  assert.ok(view.includes('data-testid="vdot-prediction-tab-garmin"'));
  assert.ok(view.includes('data-testid="vdot-prediction-tab-pb"'));
  assert.ok(view.includes('data-testid="vdot-race-grid"'));
  assert.ok(view.includes("vdot-race-range-${p.key}"));
  assert.ok(view.includes('data-testid="vdot-race-low-sample-badge"'));
});
