/**
 * lib/run-detail.ts 단위 테스트 — /me?tab=logs 「최근 러닝」 가민 스타일 3장 카드(개뵀 · 랩타임 · 차트·통계)
 *   실행: node --test scripts/run-detail.test.mjs   (booster-crew 폴더에서)
 *
 *  · 12/26 원장님 실제 가민 12/26 트레드밀 기록(13.71km · 3600s · 14랩) 형태의 픽스처로 검증
 *  · 가짜 수치를 만들지 않는지(없는 값 → null/ "-" / 안내) 함께 확인
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  RUN_DETAIL_MAP_ATTRIBUTION,
  RUN_DETAIL_NO_ROUTE_GENERIC,
  RUN_DETAIL_NO_ROUTE_INDOOR,
  RUN_DETAIL_TABS,
  RUN_DETAIL_TONES,
  buildRunDetailViewModel,
  buildRunRouteLayout,
  buildRunRouteSegments,
  buildRunSeriesChart,
  extractRunDetailMetaFromRaw,
  formatRunClock,
  formatRunDistanceKm,
  formatRunPace,
  formatRunStartLabel,
  runActivityTitle,
  runRoutePaceColor,
  trainingEffectLabelKo,
} from "../lib/run-detail.ts";

const LAPS_1226 = [
  { maxHR: 116, lapIndex: 1, averageHR: 99, distanceKm: 1.002, paceSecPerKm: 295.31, durationSeconds: 296 },
  { maxHR: 127, lapIndex: 2, averageHR: 117, distanceKm: 1.001, paceSecPerKm: 276.66, durationSeconds: 277 },
  { maxHR: 119, lapIndex: 3, averageHR: 115, distanceKm: 0.999, paceSecPerKm: 258.36, durationSeconds: 258 },
  { maxHR: 126, lapIndex: 4, averageHR: 120, distanceKm: 1.001, paceSecPerKm: 257.85, durationSeconds: 258 },
  { maxHR: 125, lapIndex: 5, averageHR: 120, distanceKm: 0.998, paceSecPerKm: 262.56, durationSeconds: 262 },
  { maxHR: 124, lapIndex: 6, averageHR: 121, distanceKm: 1, paceSecPerKm: 264.91, durationSeconds: 265 },
  { maxHR: 127, lapIndex: 7, averageHR: 121, distanceKm: 0.999, paceSecPerKm: 267.2, durationSeconds: 267 },
  { maxHR: 123, lapIndex: 8, averageHR: 119, distanceKm: 1.004, paceSecPerKm: 257.06, durationSeconds: 258 },
  { maxHR: 135, lapIndex: 9, averageHR: 126, distanceKm: 0.999, paceSecPerKm: 255.33, durationSeconds: 255 },
  { maxHR: 137, lapIndex: 10, averageHR: 132, distanceKm: 0.999, paceSecPerKm: 255.15, durationSeconds: 255 },
  { maxHR: 136, lapIndex: 11, averageHR: 130, distanceKm: 1, paceSecPerKm: 253.95, durationSeconds: 254 },
  { maxHR: 137, lapIndex: 12, averageHR: 133, distanceKm: 1.001, paceSecPerKm: 256.74, durationSeconds: 257 },
  { maxHR: 130, lapIndex: 13, averageHR: 127, distanceKm: 0.997, paceSecPerKm: 255.66, durationSeconds: 255 },
  { maxHR: 133, lapIndex: 14, averageHR: 129, distanceKm: 0.708, paceSecPerKm: 258.59, durationSeconds: 183 },
];

const RECORD_1226 = {
  id: "r-1226",
  activity_date: "2026-12-26",
  distance_km: 13.71,
  duration_seconds: 3600,
  activity_type: "TREADMILL_RUN",
  source: "garmin",
  memo: "트레드밀 러닝",
  avg_hr: 122,
  max_hr: 137,
  cadence_spm: 167,
  calories_kcal: 553,
  elevation_gain_m: null,
  elevation_loss_m: null,
  start_time: "2026-12-26T10:14:07.000Z",
  device_name: "Garmin Forerunner 965",
  steps: 10008,
  vo2max: null,
  training_effect: null,
  training_effect_label: null,
  route_points: [],
  laps: LAPS_1226.map((l) => ({
    index: l.lapIndex,
    distanceKm: l.distanceKm,
    durationSeconds: l.durationSeconds,
    paceSecPerKm: l.paceSecPerKm,
    avgHr: l.averageHR,
    maxHr: l.maxHR,
    elevationDiffM: null,
  })),
};

test("카드 탭 구성 — 개요 | 랩타임 | 차트·통계 3장", () => {
  assert.deepEqual(
    RUN_DETAIL_TABS.map((t) => t.label),
    ["개요", "랩타임", "차트·통계"],
  );
});

test("extractRunDetailMetaFromRaw — 12/26 실제 가민 요약(startTimeInSeconds·deviceName·steps)", () => {
  const meta = extractRunDetailMetaFromRaw({
    deviceName: "Garmin Forerunner 965",
    steps: 10008,
    startTimeInSeconds: 1798280047,
    startTimeOffsetInSeconds: 32400,
    activeKilocalories: 553,
    averageHeartRateInBeatsPerMinute: 122,
    maxHeartRateInBeatsPerMinute: 137,
    averageRunCadenceInStepsPerMinute: 167.45312,
    vO2Max: null,
  });
  assert.equal(meta.startTimeIso, "2026-12-26T10:14:07.000Z");
  assert.equal(meta.deviceName, "Garmin Forerunner 965");
  assert.equal(meta.steps, 10008);
  assert.equal(meta.vo2max, null); // null → 추정하지 않는다
  assert.equal(meta.trainingEffect, null);
});

test("extractRunDetailMetaFromRaw — 예전 가민 요약(startTimeLocal/GMT) · 중첩 activityDetails.summary", () => {
  const legacy = extractRunDetailMetaFromRaw({
    startTimeLocal: "2026-09-28 15:22:24",
    startTimeGMT: "2026-09-28 06:22:24",
    averageHR: 106,
  });
  assert.equal(legacy.startTimeIso, "2026-09-28T06:22:24.000Z");

  const nested = extractRunDetailMetaFromRaw({
    activityDetails: {
      summary: {
        deviceName: "Garmin Forerunner 965",
        steps: 8000,
        startTimeInSeconds: 1798280047,
        vO2Max: 55.4,
        aerobicTrainingEffect: 3.2,
        aerobicTrainingEffectMessage: "MAINTAINING_AEROBIC_BASE",
      },
    },
  });
  assert.equal(nested.deviceName, "Garmin Forerunner 965");
  assert.equal(nested.steps, 8000);
  assert.equal(nested.vo2max, 55.4);
  assert.equal(nested.trainingEffect, 3.2);
  assert.equal(nested.trainingEffectLabel, "기초 체력 유지");
  assert.equal(trainingEffectLabelKo("overreaching"), "과훈련 주의");
  assert.equal(trainingEffectLabelKo(""), null);
});

test("formatRunStartLabel — KST '12월 26일 @ 오후 7:14' · 정오/자정 · 시간 없음", () => {
  assert.equal(formatRunStartLabel("2026-12-26", "2026-12-26T10:14:07.000Z"), "12월 26일 @ 오후 7:14");
  // 03:00 UTC = 12:00 KST (오후 12시) · 15:05 UTC 전날 → 00:05 KST (오전 12시)
  assert.equal(formatRunStartLabel("2026-12-26", "2026-12-26T03:00:00.000Z"), "12월 26일 @ 오후 12:00");
  assert.equal(formatRunStartLabel("2026-12-27", "2026-12-26T15:05:00.000Z"), "12월 27일 @ 오전 12:05");
  assert.equal(formatRunStartLabel("2026-12-26", null), "12월 26일");
  assert.equal(formatRunStartLabel("", null), "-");
});

test("formatRunPace · formatRunClock · formatRunDistanceKm · runActivityTitle", () => {
  assert.equal(formatRunPace(253.95), "4'14\"");
  assert.equal(formatRunPace(3600 / 13.71), "4'23\"");
  assert.equal(formatRunPace(null), "-");
  assert.equal(formatRunClock(3600), "1:00:00");
  assert.equal(formatRunClock(2617), "43:37");
  assert.equal(formatRunClock(0), "-");
  assert.equal(formatRunDistanceKm(13.71), "13.71");
  assert.equal(formatRunDistanceKm(null), "0.00");
  assert.equal(runActivityTitle("TREADMILL_RUN"), "트레드밀 러닝");
  assert.equal(runActivityTitle("OUTDOOR_RUN"), "야외 러닝");
  assert.equal(runActivityTitle("TRACK_RUN"), "트랙 러닝");
});

test("buildRunDetailViewModel — 12/26 트레드밀 13.71km · 14랩: 개요 2×2 핵심 지표와 제목·시간", () => {
  const vm = buildRunDetailViewModel(RECORD_1226);
  assert.equal(vm.title, "트레드밀 러닝");
  assert.equal(vm.dateLabel, "12월 26일 @ 오후 7:14");
  assert.equal(vm.distanceLabel, "13.71");
  assert.equal(vm.paceLabel, "4'23\"");
  assert.equal(vm.durationLabel, "1:00:00");
  assert.equal(vm.isIndoor, true);
  assert.equal(vm.hasRoute, false);
  assert.equal(vm.headerLabel, "실내 러닝");
  assert.equal(vm.noRouteNote, RUN_DETAIL_NO_ROUTE_INDOOR);

  const core = Object.fromEntries(vm.coreStats.map((c) => [c.key, c]));
  assert.deepEqual(core.avgHr, { key: "avgHr", label: "평균 심박수", value: "122", unit: "bpm", available: true });
  assert.equal(core.avgPace.value, "4'23\"");
  assert.equal(core.avgPace.unit, "/km");
  assert.equal(core.duration.value, "1:00:00");
  assert.equal(core.calories.value, "553");
  assert.equal(core.calories.unit, "kcal");
  assert.equal(vm.trainingEffect, null); // 없으면 만들지 않는다
});

test("buildRunDetailViewModel — 랩타임: 14랩 · 최고/최저 랩 · 막대 35~100 · 평균 대비 색상 톤", () => {
  const vm = buildRunDetailViewModel(RECORD_1226);
  assert.equal(vm.hasLaps, true);
  assert.equal(vm.laps.length, 14);
  assert.equal(vm.hasLapHr, true);
  assert.equal(vm.hasLapElevation, false);
  assert.equal(vm.lapSummary.count, 14);
  assert.deepEqual(vm.lapSummary.fastest, { index: 11, paceLabel: "4'14\"" });
  assert.deepEqual(vm.lapSummary.slowest, { index: 1, paceLabel: "4'55\"" });
  assert.equal(vm.lapSummary.avgPaceLabel, "4'23\"");
  // 가장 빠른 랩 막대 100% · 가장 느린 랩 막대 35%
  assert.equal(vm.laps[10].barPct, 100);
  assert.equal(vm.laps[0].barPct, 35);
  for (const lap of vm.laps) {
    assert.ok(lap.barPct >= 35 && lap.barPct <= 100, `barPct 범위: ${lap.barPct}`);
    assert.ok(lap.color === RUN_DETAIL_TONES.fast.color || lap.color === RUN_DETAIL_TONES.steady.color || lap.color === RUN_DETAIL_TONES.slow.color);
  }
  // 1랩(4'55") · 2랩(4'37") 은 평균보다 느림, 11랩(4'14") 은 평균보다 빠름
  assert.equal(vm.laps[0].tone, "slow");
  assert.equal(vm.laps[1].tone, "slow");
  assert.equal(vm.laps[10].tone, "fast");
  assert.equal(vm.laps[2].tone, "steady");
  // 마지막 랩(0.708km) 부분 랩 표시
  assert.equal(vm.laps[13].isPartial, true);
  assert.equal(vm.laps[13].distanceLabel, "0.71 km");
  // 랩 심박·최고심박 그대로
  assert.equal(vm.laps[0].avgHr, 99);
  assert.equal(vm.laps[0].maxHr, 116);
});

test("buildRunDetailViewModel — 차트·통계: 페이스·심박 SVG 시리즈(14점) + 상세 통계 그리드", () => {
  const vm = buildRunDetailViewModel(RECORD_1226);
  assert.ok(vm.chart);
  assert.equal(vm.chart.basisLabel, "랩 평균 기준 · 14랩");
  assert.equal(vm.chart.pace.dots.length, 14);
  assert.equal(vm.chart.pace.minLabel, "4'14\"");
  assert.equal(vm.chart.pace.maxLabel, "4'55\"");
  assert.equal(vm.chart.pace.avgLabel, "4'23\"");
  assert.ok(vm.chart.pace.path.startsWith("M"));
  assert.ok(vm.chart.pace.areaPath.endsWith("Z"));
  assert.equal(vm.chart.hr.dots.length, 14);
  assert.equal(vm.chart.hr.minLabel, "99");
  assert.equal(vm.chart.hr.maxLabel, "133");
  // x축 눈금은 랩 번호
  assert.equal(vm.chart.pace.xTicks[0].label, "1");
  assert.equal(vm.chart.pace.xTicks[vm.chart.pace.xTicks.length - 1].label, "14");

  const stats = Object.fromEntries(vm.stats.map((s) => [s.key, s]));
  assert.equal(stats["avg-hr"].value, "122");
  assert.equal(stats["max-hr"].value, "137");
  assert.equal(stats.cadence.value, "167");
  assert.equal(stats.cadence.unit, "spm");
  assert.equal(stats.stride.value, "1.37"); // 13.71km ÷ 10,008걸음
  assert.equal(stats.stride.unit, "m");
  assert.equal(stats.elevation.label, "총 상승 / 하강 고도");
  assert.equal(stats.elevation.value, "-"); // 고도 데이터 없음 → 정직하게 "-"
  assert.equal(stats.elevation.available, false);
  assert.equal(stats.calories.value, "553");
  assert.equal(stats.device.value, "Garmin Forerunner 965");
  assert.equal(stats.device.wide, true);
  assert.equal(stats.vo2max, undefined); // 측정값 없으면 셀을 만들지 않는다
  assert.equal(vm.hasMissingStat, true); // 고도 "-" 가 있으므로 안내 노출
});

test("buildRunDetailViewModel — 랩·심박·기기 모두 없는 수동 기록: `-` 와 안내, 가짜 수치 0", () => {
  const vm = buildRunDetailViewModel({
    id: "manual-1",
    activity_date: "2026-12-20",
    distance_km: 5,
    duration_seconds: 1800,
    activity_type: "OUTDOOR_RUN",
    source: "manual",
    memo: null,
  });
  assert.equal(vm.hasLaps, false);
  assert.equal(vm.laps.length, 0);
  assert.equal(vm.chart, null);
  assert.equal(vm.lapSummary, null);
  assert.equal(vm.hasRoute, false);
  assert.equal(vm.noRouteNote, RUN_DETAIL_NO_ROUTE_GENERIC);
  assert.equal(vm.hasHr, false);
  assert.equal(vm.paceLabel, "6'00\"");
  const core = Object.fromEntries(vm.coreStats.map((c) => [c.key, c]));
  assert.equal(core.avgHr.value, "-");
  assert.equal(core.avgHr.available, false);
  assert.equal(core.calories.available, false);
  assert.equal(core.avgPace.available, true);
  assert.equal(core.duration.available, true);
  const stats = Object.fromEntries(vm.stats.map((s) => [s.key, s]));
  assert.equal(stats.stride.value, "-"); // 걸음수 없음 → 보폭도 "-" (추정 금지)
  assert.equal(stats.stride.available, false);
  assert.equal(stats.elevation.value, "-");
  assert.equal(stats.vo2max, undefined);
  assert.equal(stats.device.value, "-");
  assert.equal(vm.hasMissingStat, true);
});

test("buildRunDetailViewModel — VO₂ Max · 훈련 효과는 실제 값이 있을 때만 셀·배지 생성", () => {
  const vm = buildRunDetailViewModel({
    ...RECORD_1226,
    vo2max: 55.4,
    training_effect: 3.2,
    training_effect_label: "기초 체력 유지",
  });
  const stats = Object.fromEntries(vm.stats.map((s) => [s.key, s]));
  assert.equal(stats.vo2max.value, "55.4");
  assert.equal(stats["training-effect"].value, "3.2");
  assert.ok(vm.trainingEffect);
  assert.equal(vm.trainingEffect.text, "유산소 훈련 효과 3.2 · 기초 체력 유지");
});

test("buildRunRouteLayout · buildRunRouteSegments — 실제 좌표 투영 + 랩 페이스 색 그라데이션, 랩 없으면 단색", () => {
  // 서울 한강 코스 모양의 실제 좌표 샘플
  const pts = [
    [37.51726, 127.00646],
    [37.51741, 127.00588],
    [37.51722, 127.00525],
    [37.51671, 127.00502],
    [37.51612, 127.00497],
    [37.51558, 127.00478],
    [37.51507, 127.0051],
    [37.5148, 127.0062],
    [37.5151, 127.0071],
    [37.5158, 127.0074],
    [37.5166, 127.0071],
  ];
  const W = 360;
  const H = 176;
  const layout = buildRunRouteLayout(pts, W, H, { padding: 22 });
  assert.ok(layout);
  assert.ok(layout.zoom >= 14 && layout.zoom <= 18, `zoom 범위: ${layout.zoom}`);
  assert.ok(layout.tiles.length >= 1);
  for (const t of layout.tiles) {
    assert.match(t.url, /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/);
  }
  for (const p of layout.points) {
    assert.ok(p.x >= 0 && p.x <= W, `x 범위: ${p.x}`);
    assert.ok(p.y >= 0 && p.y <= H, `y 범위: ${p.y}`);
  }

  const colored = buildRunRouteSegments(layout.points, [
    { distanceKm: 1, paceSecPerKm: 300 },
    { distanceKm: 1, paceSecPerKm: 250 },
    { distanceKm: 1, paceSecPerKm: 200 },
  ]);
  assert.equal(colored.hasPaceColor, true);
  assert.ok(colored.segments.length >= 2);
  for (const seg of colored.segments) {
    assert.ok(seg.d.startsWith("M"));
    assert.match(seg.color, /^#[0-9a-f]{6}$/);
  }
  // 랩이 없으면 단색(포인트 블루) — 페이스인 척하지 않는다
  const solid = buildRunRouteSegments(layout.points, []);
  assert.equal(solid.hasPaceColor, false);
  assert.equal(solid.segments.length, 1);
  assert.equal(solid.segments[0].color, "#2563eb");
  // 좌표가 2개 미만이면 지도 없음
  assert.equal(buildRunRouteLayout([[37.5, 127]], W, H), null);
  // 페이스 색: 더 느림(민트) → 더 빠름(블루)
  assert.equal(runRoutePaceColor(0), "#5eead4");
  assert.equal(runRoutePaceColor(1), "#2563eb");
});

test("buildRunSeriesChart — null 구간은 선을 끊고 가중 평균을 쓴다 · min/max 라벨", () => {
  const chart = buildRunSeriesChart([300, null, 250, 200], {
    kind: "pace",
    labels: ["1", "2", "3", "4"],
    weights: [1, 1, 1, 1],
  });
  assert.equal(chart.dots.length, 3);
  assert.equal((chart.path.match(/M/g) ?? []).length, 2); // null 로 2조각
  assert.equal(chart.minLabel, "3'20\"");
  assert.equal(chart.maxLabel, "5'00\"");
  assert.equal(chart.avgLabel, "4'10\""); // (300+250+200)/3 = 250s
  assert.equal(chart.areaPath, ""); // null 있으면 면적 없음

  const hr = buildRunSeriesChart([120, 130, 140], { kind: "hr", labels: ["1", "2", "3"], weights: [1, 2, 1] });
  assert.equal(hr.avg, 130); // (120*1 + 130*2 + 140*1) / 4 = 130
  assert.equal(hr.minLabel, "120");
  assert.equal(hr.maxLabel, "140");
  // 심박은 값이 클수록 위(dots[2].y < dots[0].y)
  assert.ok(hr.dots[2].y < hr.dots[0].y);
  // 페이스는 값이 작을수록(빠를수록) 위
  const pace = buildRunSeriesChart([300, 250], { kind: "pace", labels: ["1", "2"] });
  assert.ok(pace.dots[1].y < pace.dots[0].y);
});

test("지도 저작권 표기 상수 유지", () => {
  assert.equal(RUN_DETAIL_MAP_ATTRIBUTION, "© OpenStreetMap contributors");
});
