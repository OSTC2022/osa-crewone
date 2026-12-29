/**
 * lib/run-sticker.ts 단위 테스트 (Canvas 없이 순수 데이터 매핑만 검증)
 *   실행: node --test scripts/run-sticker.test.mjs   (booster-crew 폴더에서)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  STICKER_ACCENTS,
  STICKER_BRAND,
  STICKER_CANVAS_NO_HR_TITLE,
  STICKER_CANVAS_NO_MAP_SUB,
  STICKER_CANVAS_NO_MAP_TITLE,
  STICKER_CANVAS_NO_ROUTE_SUB,
  STICKER_CANVAS_NO_ROUTE_TITLE,
  STICKER_CANVAS_NO_SPLIT_SUB,
  STICKER_CANVAS_NO_SPLIT_TITLE,
  STICKER_DEFAULT_ACCENT,
  STICKER_HEIGHT,
  STICKER_MAP_ATTRIBUTION,
  STICKER_MAP_DARK_FILTER,
  STICKER_MAP_ROUTE_BOX,
  STICKER_MAP_TILE_SIZE,
  STICKER_NO_MAP_MESSAGE,
  STICKER_NO_MAP_TITLE,
  STICKER_NO_ROUTE_MESSAGE,
  STICKER_NO_ROUTE_TITLE,
  STICKER_NO_SPLIT_MESSAGE,
  STICKER_NO_SPLIT_TITLE,
  STICKER_QUIET_BLOCK_H,
  STICKER_QUIET_MSG_SIZE,
  STICKER_QUIET_TITLE_SIZE,
  STICKER_ROUTE_MAX_POINTS,
  STICKER_SPLIT_AREA_BOTTOM,
  STICKER_SPLIT_AREA_BOTTOM_OVERFLOW,
  STICKER_SPLIT_AREA_TOP,
  STICKER_SPLIT_BAR_X,
  STICKER_SPLIT_BODY_TO_BRAND,
  STICKER_SPLIT_BRAND_BOTTOM_PAD,
  STICKER_SPLIT_BRAND_SIZE,
  STICKER_SPLIT_CENTER_Y,
  STICKER_SPLIT_HEADER_TOP_PAD,
  STICKER_SPLIT_MAX_ROWS,
  STICKER_SPLIT_MAX_ROW_STEP,
  STICKER_SPLIT_LABEL_GAP,
  STICKER_SPLIT_SUB_SIZE,
  STICKER_SPLIT_SUB_TO_BODY,
  STICKER_SPLIT_TITLE_SIZE,
  STICKER_SPLIT_TITLE_TO_DASH,
  STICKER_SPLIT_TITLE_TO_SUB,
  STICKER_TEMPLATES,
  STICKER_TEXT_THEMES,
  STICKER_WIDTH,
  buildStickerRecord,
  buildStickerViewModel,
  computeSplitColumns,
  computeSplitGroup,
  computeSplitLayout,
  computeStickerMapLayout,
  computeStickerZone,
  extractKmSplits,
  extractLapSplits,
  extractRoutePointsFromRaw,
  extractStickerMetricsFromRaw,
  formatStickerClock,
  formatStickerDateDot,
  formatStickerDateUpper,
  formatStickerDurationCompact,
  formatStickerKm,
  formatStickerMonthDayUpper,
  formatStickerPassNo,
  formatStickerPace,
  formatStickerPaceColon,
  formatStickerWeekdayEn,
  formatStickerWeekdayFullEn,
  projectStickerRoute,
  routeOverlayStatPairs,
  splitPaceText,
  stickerAccentById,
  stickerAccentForTheme,
  stickerFileName,
  stickerGridCells,
  stickerMapStyle,
  stickerMapTileUrl,
  stickerStatRows,
  stickerTagCloudRows,
  stickerTemplateNotice,
  stickerThemeById,
} from "../lib/run-sticker.ts";

const REAL_LAPS = [
  { index: 1, distanceKm: 1, durationSeconds: 316, paceSecPerKm: 315.97 },
  { index: 2, distanceKm: 1, durationSeconds: 306, paceSecPerKm: 305.92 },
  { index: 3, distanceKm: 1, durationSeconds: 302, paceSecPerKm: 302.08 },
  { index: 4, distanceKm: 1, durationSeconds: 290, paceSecPerKm: 289.98 },
  { index: 5, distanceKm: 1, durationSeconds: 259, paceSecPerKm: 259.05 },
  { index: 6, distanceKm: 1, durationSeconds: 254, paceSecPerKm: 253.64 },
  { index: 7, distanceKm: 1, durationSeconds: 257, paceSecPerKm: 256.7 },
  { index: 8, distanceKm: 1, durationSeconds: 259, paceSecPerKm: 258.68 },
  { index: 9, distanceKm: 1, durationSeconds: 257, paceSecPerKm: 257.03 },
  { index: 10, distanceKm: 1, durationSeconds: 260, paceSecPerKm: 259.5 },
  { index: 11, distanceKm: 1, durationSeconds: 262, paceSecPerKm: 261.73 },
  { index: 12, distanceKm: 1, durationSeconds: 261, paceSecPerKm: 261.1 },
  { index: 13, distanceKm: 1, durationSeconds: 261, paceSecPerKm: 260.8 },
  { index: 14, distanceKm: 0.225, durationSeconds: 58, paceSecPerKm: 259.65 },
];

test("템플릿 12종 — 크루원 오리지널 미니멀 7종 + 특화 5종(스플릿 · GPS · 지도 · 경로 오버레이) 순서 · CREWONE 브랜드(타사 로고 없음)", () => {
  assert.deepEqual(
    STICKER_TEMPLATES.map((t) => t.id),
    [
      "fullStack",
      "leftStats",
      "pillCloud",
      "classic3",
      "racePass",
      "leftGrid",
      "heroEmblem",
      "kmSplits",
      "lapSplits",
      "route",
      "mapPoster",
      "routeOverlay",
    ],
  );
  assert.equal(STICKER_TEMPLATES.length, 12);
  assert.equal(STICKER_TEMPLATES[0].name, "Full Vertical Stack");
  assert.equal(STICKER_TEMPLATES[1].name, "Left 3-Stat Row");
  assert.equal(STICKER_TEMPLATES[2].name, "Outline Pill Cloud");
  assert.equal(STICKER_TEMPLATES[2].sub, "좌측 정렬 태그 클라우드 — 엠블럼 · 날짜 · 기록");
  assert.equal(STICKER_TEMPLATES[3].name, "Classic 3-Stat + Emblem");
  assert.equal(STICKER_TEMPLATES[4].name, "Race Pass Ticket");
  assert.equal(STICKER_TEMPLATES[4].sub, "좌우 펀칭 레이스 패스 — 엠블럼·날짜·거리");
  assert.equal(STICKER_TEMPLATES[5].name, "Left 3×2 Grid");
  assert.equal(STICKER_TEMPLATES[6].name, "Hero Big Emblem");
  assert.equal(STICKER_TEMPLATES[7].id, "kmSplits");
  assert.equal(STICKER_TEMPLATES[8].id, "lapSplits");
  assert.equal(STICKER_TEMPLATES[9].id, "route");
  assert.equal(STICKER_TEMPLATES[9].name, "GPS 코스 라인");
  assert.equal(STICKER_TEMPLATES[9].sub, "지도 없이 뛴 코스 선만 투명하게");
  assert.equal(STICKER_TEMPLATES[10].id, "mapPoster");
  assert.equal(STICKER_TEMPLATES[10].name, "지도 + 기록 카드");
  assert.equal(STICKER_TEMPLATES[11].id, "routeOverlay");
  assert.equal(STICKER_TEMPLATES[11].name, "Route Overlay");
  assert.equal(STICKER_TEMPLATES[11].sub, "GPS 경로 배경 + 거리·2열 지표");
  assert.equal(STICKER_BRAND, "CREWONE");
  assert.equal(STICKER_WIDTH, 1080);
  assert.equal(STICKER_HEIGHT, 1920);
  const all = JSON.stringify([...STICKER_TEMPLATES, ...STICKER_TEXT_THEMES, ...STICKER_ACCENTS]).toLowerCase();
  assert.ok(!all.includes("strava"), "타사 상표 문자열 금지");
  assert.ok(!all.includes("garmin style") && !all.includes("가민 스타일"), "타사 스타일 문구 금지");
  assert.ok(!all.includes("shoe"), "타사 신발 아이콘 문자열 금지");
  // 5번(Race Pass Ticket)은 네모+지그재그 영수증 프레임을 완전히 폐기했다
  assert.ok(!all.includes("receipt"), "옛 영수증 템플릿 제거");
  assert.ok(!all.includes("지그재그") && !all.includes("톱니"));
});

test("포인트 컬러 팔레트 — 블루(기본)/오렌지/라임 모두 그라디언트 · 글로우 · 코어 · 엔드닷을 갖고 테마별로 파생", () => {
  assert.equal(STICKER_DEFAULT_ACCENT, "blue");
  assert.deepEqual(STICKER_ACCENTS.map((a) => a.id), ["blue", "orange", "lime"]);
  for (const a of STICKER_ACCENTS) {
    assert.equal(a.gradient.length, 3);
    assert.match(a.gradient[0], /^#[0-9A-F]{6}$/i);
    assert.match(a.gradient[2], /^#[0-9A-F]{6}$/i);
    assert.ok(a.glowWhite.includes("rgba") && a.glowBlack.includes("rgba"));
    assert.ok(a.core.includes("rgba"));
    assert.match(a.endDot, /^#[0-9A-F]{6}$/i);
    const w = stickerAccentForTheme(a, "white");
    const b = stickerAccentForTheme(a, "black");
    assert.equal(w.emblem, a.gradient[2]);
    assert.equal(b.emblem, a.gradient[0]);
    assert.equal(w.glow, a.glowWhite);
    assert.equal(b.glow, a.glowBlack);
    assert.equal(w.start, b.start);
    assert.equal(w.end, b.end);
  }
  // 오렌지/라임은 블루와 다른 색이어야 실제로 색이 바뀐다
  assert.notDeepEqual(STICKER_ACCENTS[1].gradient, STICKER_ACCENTS[0].gradient);
  assert.notDeepEqual(STICKER_ACCENTS[2].gradient, STICKER_ACCENTS[0].gradient);
  assert.notEqual(STICKER_ACCENTS[1].endDot, STICKER_ACCENTS[0].endDot);
  assert.notEqual(STICKER_ACCENTS[2].endDot, STICKER_ACCENTS[0].endDot);
});

test("Route Overlay 렌더러 — 포인트 컬러 고정 블루 상수를 쓰지 않고 선택한 포인트 컬러 팔레트를 따른다", () => {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const src = readFileSync(path.join(ROOT, "components/run-sticker-canvas.ts"), "utf8");
  const start = src.indexOf("function drawRouteOverlay(");
  assert.ok(start > 0, "drawRouteOverlay 존재");
  const block = src.slice(start, src.indexOf("/* ── 템플릿 9", start));
  assert.ok(block.includes("stickerAccentForTheme"));
  assert.ok(block.includes("routeAccentGradient"));
  assert.ok(!block.includes("ROUTE_BLUE"));
  assert.ok(!block.includes("#0EA5E9"));
  assert.ok(!block.includes("rgba(56,189,248"));
  assert.ok(block.includes("pal.endDot") && block.includes("pal.core") && block.includes("pal.glow"));
  assert.ok(src.includes("accentDef: accent"));
});

test("12번 Route Overlay — 좌우 2열 지표 스택(값 있는 항목만 · 최대 4개) · GPS 없으면 안내 대신 스택으로 자동 폴백", () => {
  const full = buildStickerViewModel(
    buildStickerRecord({
      id: "ro1",
      dateKey: "2026-12-28",
      distanceKm: 7.66,
      durationSec: 2409,
      avgHr: 117,
      caloriesKcal: 455,
      cadenceSpm: 168,
      elevationGainM: 30,
      activityRaw: "OUTDOOR_RUN",
      routePoints: SAMPLE_ROUTE,
    }),
  );
  assert.deepEqual(routeOverlayStatPairs(full), [
    { label: "PACE", value: "5:14 /km" },
    { label: "TIME", value: "40m 9s" },
    { label: "AVG HR", value: "117 bpm" },
    { label: "CAL", value: "455 kcal" },
  ]);
  // 값이 없으면 자동 생략 (가짜 0 금지) — 실내 기록은 CADENCE · ELEV 순으로 채워진다
  const indoor = buildStickerViewModel(
    buildStickerRecord({
      id: "ro2",
      dateKey: "2026-12-25",
      distanceKm: 9.66,
      durationSec: 2617,
      activityRaw: "TREADMILL_RUN",
      cadenceSpm: 156,
      elevationGainM: 30,
    }),
  );
  assert.deepEqual(routeOverlayStatPairs(indoor), [
    { label: "PACE", value: "4:31 /km" },
    { label: "TIME", value: "43m 37s" },
    { label: "CADENCE", value: "156 spm" },
    { label: "ELEV", value: "+30 m" },
  ]);
  // GPS 유무와 관계없이 routeOverlay 는 안내 배너를 띄우지 않는다 — 경로 선만 자동 생략
  assert.equal(stickerTemplateNotice("routeOverlay", full), null);
  assert.equal(stickerTemplateNotice("routeOverlay", indoor), null);
  assert.equal(indoor.hasRoute, false);
  assert.equal(full.hasRoute, true);
});

test("5번 Race Pass Ticket — 티켓 번호 · 3번 태그 클라우드 3줄 좌측 정렬 데이터", () => {
  assert.equal(formatStickerPassNo("2026-12-25"), "NO. 1225");
  assert.equal(formatStickerPassNo("2026-01-05"), "NO. 0105");
  assert.equal(formatStickerPassNo("bad"), "NO. ----");

  // 12/25 9.66km · 43m 37s · 4:31/km · 142bpm · 156spm · 552kcal (스펙 예시 그대로)
  const vm = buildStickerViewModel(
    buildStickerRecord({
      id: "t",
      dateKey: "2026-12-25",
      distanceKm: 9.66,
      durationSec: 2617,
      avgHr: 142,
      cadenceSpm: 156,
      caloriesKcal: 552,
    }),
  );
  assert.equal(vm.passNo, "NO. 1225");
  const rows = stickerTagCloudRows(vm);
  assert.equal(rows.length, 3);
  // 1줄 [∞ CREWONE] [DEC 25] — 맨 앞 태그는 포인트 컬러 엠블럼 태그
  assert.deepEqual(rows[0], [
    { emblem: true, accent: true, bold: true, text: "CREWONE" },
    { text: "DEC 25" },
  ]);
  // 2줄 [9.66 KM] [4:31 /KM] [43M 37S]
  assert.deepEqual(rows[1].map((p) => p.text), ["9.66 KM", "4:31 /KM", "43M 37S"]);
  // 3줄 [142 BPM] [156 SPM] [552 CAL]
  assert.deepEqual(rows[2].map((p) => p.text), ["142 BPM", "156 SPM", "552 CAL"]);
  // 옛 긴 "DISTANCE 9.66 KM" 알약·4줄 계단식 배열 탈피
  const flat = rows.flatMap((r) => r.map((p) => p.text ?? ""));
  assert.ok(!flat.some((t) => /^(DISTANCE|PACE|TIME|AVG HR|AVG CADENCE|CAL)\b/.test(t)));
  assert.ok(flat.every((t) => !/[\uAC00-\uD7A3]/.test(t)));

  // 값이 없는 태그는 사라진다 (심박·케이던스·칼로리 없는 기록 → 2줄 · 가짜 0 금지)
  const bare = buildStickerViewModel(
    buildStickerRecord({ id: "b", dateKey: "2026-12-25", distanceKm: 5, durationSec: 1500 }),
  );
  assert.equal(stickerTagCloudRows(bare).length, 2);
  assert.deepEqual(stickerTagCloudRows(bare)[1].map((p) => p.text), ["5 KM", "5:00 /KM", "25M 0S"]);
  // 오르내리막이 있으면 3줄에 ELEV/LOSS 태그가 붙는다
  const hills = buildStickerViewModel(
    buildStickerRecord({ id: "h", dateKey: "2026-12-25", distanceKm: 10.02, durationSec: 2910, elevationGainM: 42, elevationLossM: 38 }),
  );
  assert.deepEqual(stickerTagCloudRows(hills)[2].map((p) => p.text), ["ELEV +42 M", "LOSS -38 M"]);
});

test("스타일 토글 — 텍스트 화이트/블랙 · 포인트 블루(기본)/오렌지/라임", () => {
  assert.deepEqual(STICKER_TEXT_THEMES.map((t) => t.id), ["white", "black"]);
  assert.deepEqual(STICKER_ACCENTS.map((a) => a.id), ["blue", "orange", "lime"]);
  assert.equal(STICKER_DEFAULT_ACCENT, "blue");
  assert.equal(STICKER_ACCENTS[0].id, STICKER_DEFAULT_ACCENT);
  assert.equal(STICKER_ACCENTS[0].color, "#2563EB");
  assert.equal(stickerThemeById("white").color, "#FFFFFF");
  assert.equal(stickerThemeById("black").color, "#0F172A");
  assert.equal(stickerAccentById("lime").onColor, "#0F172A");
});

test("포맷 — 페이스 · 시간 · 거리 · 날짜", () => {
  assert.equal(formatStickerPace(272.4), "4'32\"");
  assert.equal(formatStickerPace(0), "-");
  assert.equal(formatStickerClock(3601), "1:00:01");
  assert.equal(formatStickerClock(2713), "45:13");
  assert.equal(formatStickerKm(13.22), "13.22");
  assert.equal(formatStickerKm(10.007), "10.01");
  assert.equal(formatStickerDateDot("2026-12-22"), "2026.12.22 (TUE)");
  assert.equal(stickerFileName("2026-12-22"), "crewone-run-2026-12-22.png");
  // 캔버스(이미지) 안 텍스트는 100% 영문 — 요일도 영문 약어
  assert.equal(formatStickerDateDot("2026-12-25"), "2026.12.25 (FRI)");
});

test("buildStickerRecord — 페이스 자동 계산 · 활동 코드 표기 · 심박 유효성", () => {
  const rec = buildStickerRecord({
    id: "x",
    dateKey: "2026-12-22",
    distanceKm: "13.22",
    durationSec: 3601,
    avgHr: 128,
    maxHr: 149,
    activityRaw: "TREADMILL_RUN",
    laps: REAL_LAPS,
  });
  assert.equal(rec.paceSecPerKm, 272);
  assert.equal(rec.activityLabel, "TREADMILL RUN");
  assert.equal(rec.avgHr, 128);
  assert.equal(rec.maxHr, 149);
  assert.equal(buildStickerRecord({ id: "y", dateKey: "2026-12-22", distanceKm: 5, activityRaw: "OUTDOOR_RUN" }).activityLabel, "OUTDOOR RUN");
  assert.equal(buildStickerRecord({ id: "z", dateKey: "2026-12-22", distanceKm: 5, avgHr: 5 }).avgHr, null);
  // 앱에서 넘어오는 한글 활동 표시명은 영문 캔버스 라벨로 바뀐다
  assert.equal(
    buildStickerRecord({ id: "k", dateKey: "2026-12-22", distanceKm: 5, activityLabel: "야외 러닝" }).activityLabel,
    "OUTDOOR RUN",
  );
  assert.equal(
    buildStickerRecord({ id: "k2", dateKey: "2026-12-22", distanceKm: 5, activityLabel: "트레드밀 러닝" }).activityLabel,
    "TREADMILL RUN",
  );
  assert.equal(
    buildStickerRecord({ id: "k3", dateKey: "2026-12-22", distanceKm: 5, activityRaw: "TRAIL_RUNNING" }).activityLabel,
    "TRAIL RUN",
  );
});

test("심박 훈련 존 배지 — HRmax 비율 경계", () => {
  assert.equal(computeStickerZone(null, 175), null);
  assert.equal(computeStickerZone(100, 175)?.key, "z1"); // 57%
  assert.equal(computeStickerZone(128, 175)?.key, "z2"); // 73%
  assert.equal(computeStickerZone(128, 175)?.percent, 73);
  assert.equal(computeStickerZone(140, 175)?.key, "z3"); // 80%
  assert.equal(computeStickerZone(150, 175)?.key, "sub"); // 86%
  assert.equal(computeStickerZone(160, 175)?.key, "t"); // 91%
  assert.equal(computeStickerZone(165, 175)?.key, "r10"); // 94%
  assert.equal(computeStickerZone(170, 175)?.key, "vo2"); // 97%
});

test("KM Splits — 실제 1km 랩 13개만 (부분 랩 제외) · 가장 빠른 랩이 100% 막대", () => {
  const km = extractKmSplits(REAL_LAPS);
  assert.equal(km.length, 13);
  assert.ok(km.every((s) => !s.isPartial));
  assert.equal(km[0].label, "1");
  assert.equal(km[0].paceLabel, "5'16\"");
  const fastest = km.reduce((a, b) => (b.paceSecPerKm < a.paceSecPerKm ? b : a));
  assert.equal(fastest.index, 6);
  assert.equal(fastest.barPct, 100);
  assert.ok(km.every((s) => s.barPct >= 35 && s.barPct <= 100));
  const slowest = km.reduce((a, b) => (b.paceSecPerKm > a.paceSecPerKm ? b : a));
  assert.equal(slowest.barPct, 35);
});

test("랩타임 스플릿 — 워치 랩 14개 전체, 마지막 0.225km 부분 랩 표시", () => {
  const laps = extractLapSplits(REAL_LAPS);
  assert.equal(laps.length, 14);
  assert.equal(laps[0].label, "LAP 1");
  assert.equal(laps[13].label, "LAP 14");
  assert.equal(laps[13].isPartial, true);
  assert.equal(laps[13].distanceKm, 0.23);
  assert.equal(laps[0].isPartial, false);
});

test("스플릿 데이터가 없으면 빈 배열 + 계획서 고정 안내 문구 (가짜 숫자 생성 금지)", () => {
  assert.deepEqual(extractKmSplits([]), []);
  assert.deepEqual(extractLapSplits(null), []);
  // 400m 간격주 랩만 있으면 KM Splits 는 없다
  const intervals = [{ index: 1, distanceKm: 0.4, durationSeconds: 90, paceSecPerKm: 225 }];
  assert.deepEqual(extractKmSplits(intervals), []);
  assert.equal(extractLapSplits(intervals).length, 1);

  const rec = buildStickerRecord({ id: "a", dateKey: "2026-12-25", distanceKm: 9.66, durationSec: 2617, avgHr: 142 });
  const vm = buildStickerViewModel(rec);
  assert.equal(vm.hasKmSplits, false);
  assert.equal(vm.hasLapSplits, false);
  assert.equal(stickerTemplateNotice("kmSplits", vm), STICKER_NO_SPLIT_MESSAGE);
  assert.equal(stickerTemplateNotice("lapSplits", vm), STICKER_NO_SPLIT_MESSAGE);
  assert.equal(stickerTemplateNotice("fullStack", vm), null);
  assert.equal(stickerTemplateNotice("pillCloud", vm), null);
  assert.equal(STICKER_NO_SPLIT_TITLE, "이 기록엔 구간/랩 상세 데이터가 없어요");
  assert.equal(
    STICKER_NO_SPLIT_MESSAGE,
    "앞으로 새로 뛰는 가민 러닝부터 자동으로 채워져요",
  );
  assert.ok(!`${STICKER_NO_SPLIT_TITLE}${STICKER_NO_SPLIT_MESSAGE}`.includes("activityDetails"));
});

test("뷰모델 — 실데이터(13.22km · 1:00:01 · 평균 128bpm)로 스플릿 · 존 배지가 켜진다", () => {
  const rec = buildStickerRecord({
    id: "e660736c",
    dateKey: "2026-12-22",
    distanceKm: 13.22,
    durationSec: 3601,
    avgHr: 128,
    maxHr: 149,
    activityLabel: "트레드밀 러닝",
    laps: REAL_LAPS,
  });
  const vm = buildStickerViewModel(rec, { hrMax: 175 });
  assert.equal(vm.distance, "13.22");
  assert.equal(vm.distanceText, "13.22 km");
  assert.equal(vm.pace, "4'32\"");
  assert.equal(vm.clock, "1:00:01");
  assert.equal(vm.dateDot, "2026.12.22 (TUE)");
  assert.equal(vm.weekdayEn, "TUE");
  assert.equal(vm.weekdayFullEn, "TUESDAY");
  assert.equal(vm.avgHrText, "128 bpm");
  assert.equal(vm.maxHrText, "MAX 149 bpm");
  assert.equal(vm.zone?.label, "Z2 · AEROBIC");
  assert.equal(vm.kmSplits.length, 13);
  assert.equal(vm.lapSplits.length, 14);
  assert.equal(stickerTemplateNotice("kmSplits", vm), null);
  assert.equal(stickerTemplateNotice("lapSplits", vm), null);

  // 심박 없는 기록 → 존 배지 없음 · 스트라바식 스탯 행은 심박/케이던스/칼로리 행을 자동 생략
  const noHr = buildStickerViewModel(buildStickerRecord({ id: "b", dateKey: "2026-12-21", distanceKm: 10.59, durationSec: 2778 }));
  assert.equal(noHr.zone, null);
  assert.equal(noHr.avgHr, null);
  assert.deepEqual(stickerStatRows(noHr).map((r) => r.label), ["Distance", "Pace", "Time"]);
  assert.deepEqual(stickerGridCells(noHr), [
    { label: "Distance", value: "10.59 km" },
    { label: "Pace", value: "4:22 /km" },
    null,
    { label: "Time", value: "46m 18s" },
    null,
    null,
  ]);
  // 값이 있는 항목은 순서대로 모두 붙는다
  const full = buildStickerViewModel(
    buildStickerRecord({
      id: "c",
      dateKey: "2026-12-25",
      distanceKm: 9.66,
      durationSec: 2617,
      avgHr: 142,
      cadenceSpm: 174,
      caloriesKcal: 552,
    }),
  );
  assert.deepEqual(stickerStatRows(full), [
    { label: "Distance", value: "9.66 km" },
    { label: "Pace", value: "4:31 /km" },
    { label: "Time", value: "43m 37s" },
    { label: "Cal", value: "552 Cal" },
    { label: "Avg HR", value: "142 bpm" },
    { label: "Avg Cadence", value: "174 spm" },
  ]);
  assert.deepEqual(
    stickerGridCells(full).map((c) => (c ? `${c.label}=${c.value}` : null)),
    [
      "Distance=9.66 km",
      "Pace=4:31 /km",
      "Avg HR=142 bpm",
      "Time=43m 37s",
      "Cal=552 Cal",
      "Avg Cadence=174 spm",
    ],
  );
});

test("스플릿 행 레이아웃 — 글씨 36px·막대 30px로 키우고 헤더·본문·브랜드를 한 묶음으로 중앙에 모은다", () => {
  const L = computeSplitLayout(13);
  assert.equal(STICKER_SPLIT_MAX_ROW_STEP, 78);
  assert.equal(L.rowH, 78);
  // 막대 두께 30px · 라벨·페이스 36px (기존 20px·30px 대비 확실히 키움)
  assert.equal(L.barH, 30);
  assert.equal(L.labelSize, 36);
  assert.equal(L.paceSize, 36);
  assert.equal(L.blockH, 78 * 13);
  // 헤더 → 본문 → 브랜드가 정해진 좁은 간격으로 붙는다
  assert.equal(L.dashY, L.titleY + STICKER_SPLIT_TITLE_TO_DASH);
  assert.equal(L.subY, L.titleY + STICKER_SPLIT_TITLE_TO_SUB);
  assert.equal(L.bodyTop, L.subY + STICKER_SPLIT_SUB_TO_BODY);
  assert.equal(L.startY, L.bodyTop);
  assert.equal(L.endY, L.startY + L.blockH);
  assert.equal(L.brandY, L.endY + STICKER_SPLIT_BODY_TO_BRAND);
  // 헤더 위끝부터 브랜드 아래끝까지 한 묶음의 세로 중심이 캔버스 중앙(960)
  const groupCenter =
    (L.titleY - STICKER_SPLIT_HEADER_TOP_PAD + L.brandY + STICKER_SPLIT_BRAND_BOTTOM_PAD) / 2;
  assert.equal(groupCenter, STICKER_SPLIT_CENTER_Y);
  assert.equal(STICKER_SPLIT_CENTER_Y, 960);
  assert.equal(L.overflowNoteY, null);
  // 예전처럼 헤더는 맨 위, CREWONE 은 맨 아래로 벌어지지 않는다
  assert.ok(L.titleY > 300 && L.brandY < 1650, `titleY=${L.titleY} brandY=${L.brandY}`);
});

test("스플릿 빈 상태 그룹 — 헤더·NO SPLIT DATA·CREWONE 이 같은 틀에서 한 묶음으로 중앙에", () => {
  const g = computeSplitGroup(STICKER_QUIET_BLOCK_H);
  assert.equal(g.bodyTop, g.subY + STICKER_SPLIT_SUB_TO_BODY);
  assert.equal(g.bodyBottom, g.bodyTop + STICKER_QUIET_BLOCK_H);
  assert.equal(g.brandY, g.bodyBottom + STICKER_SPLIT_BODY_TO_BRAND);
  const center =
    (g.titleY - STICKER_SPLIT_HEADER_TOP_PAD + g.brandY + STICKER_SPLIT_BRAND_BOTTOM_PAD) / 2;
  assert.equal(center, STICKER_SPLIT_CENTER_Y);
  // 헤더(제목 40px · 부제 29px) · 빈 안내(제목 40px 800 · 문구 28px 600) · 브랜드 26px — 모두 이전보다 크고 굵게
  assert.equal(STICKER_SPLIT_TITLE_SIZE, 40);
  assert.equal(STICKER_SPLIT_SUB_SIZE, 29);
  assert.equal(STICKER_QUIET_TITLE_SIZE, 40);
  assert.equal(STICKER_QUIET_MSG_SIZE, 28);
  assert.equal(STICKER_SPLIT_BRAND_SIZE, 26);
});

test("스플릿 행 레이아웃 — 20행·20행+ 오버플로에서도 겹침·잘림 없음", () => {
  // 정확히 20행 (오버플로 안내 없음)
  const L20 = computeSplitLayout(20);
  assert.ok(L20.rowH <= STICKER_SPLIT_MAX_ROW_STEP && L20.rowH >= 55, `rowH=${L20.rowH}`);
  assert.ok(L20.endY <= STICKER_SPLIT_AREA_BOTTOM);
  assert.ok(L20.barH >= 20 && L20.barH <= 30 && L20.labelSize >= 35, `barH=${L20.barH} font=${L20.labelSize}`);
  assert.equal(L20.overflowNoteY, null);

  // 25행 → 20행만 표시 + "… 외 5랩" 안내
  assert.equal(STICKER_SPLIT_MAX_ROWS, 20);
  const L25 = computeSplitLayout(20, { hasOverflow: true });
  assert.ok(L25.rowH <= STICKER_SPLIT_MAX_ROW_STEP && L25.rowH >= 54, `rowH=${L25.rowH}`);
  assert.ok(L25.endY <= STICKER_SPLIT_AREA_BOTTOM_OVERFLOW);
  assert.ok(L25.overflowNoteY != null && L25.overflowNoteY > L25.endY);
  // 안내 문구(글자 아래끝 ≈ 기준선+8)가 CREWONE 글자 위끝을 넘지 않는다
  assert.ok(L25.overflowNoteY + 12 < L25.brandY - 20);

  // 30행(초과분 안내)도 동일하게 안전
  const L30 = computeSplitLayout(20, { hasOverflow: true });
  assert.deepEqual(L30, L25);

  // 어떤 행 수에서도 행 슬롯이 서로 겹치지 않고, 한 묶음이 캔버스 안에 들어온다
  for (let n = 1; n <= 20; n++) {
    for (const hasOverflow of [false, true]) {
      const L = computeSplitLayout(n, { hasOverflow });
      assert.ok(L.barH < L.rowH, `n=${n} barH=${L.barH} rowH=${L.rowH}`);
      assert.ok(L.labelSize + 12 <= L.rowH, `n=${n} label=${L.labelSize} rowH=${L.rowH}`);
      assert.ok(L.titleY - STICKER_SPLIT_HEADER_TOP_PAD >= 220, `n=${n} top`);
      assert.ok(L.brandY + STICKER_SPLIT_BRAND_BOTTOM_PAD <= 1700, `n=${n} bottom`);
      assert.ok(L.startY > L.subY + 40, `n=${n} header-body gap`);
      const bottom = hasOverflow ? STICKER_SPLIT_AREA_BOTTOM_OVERFLOW : STICKER_SPLIT_AREA_BOTTOM;
      assert.ok(L.blockH <= bottom - STICKER_SPLIT_AREA_TOP, `n=${n} block`);
    }
  }
  // 1~3행도 상한 피치(78)로 지나치게 퍼지지 않는다
  assert.equal(computeSplitLayout(1).rowH, 78);
  assert.equal(computeSplitLayout(3).rowH, 78);
  // 0 이하 입력도 안전
  assert.equal(computeSplitLayout(0).rowH, 78);
});

test("스플릿 가로 컬럼 — 긴 부분 랩 라벨(4'08\" · 0.05km)도 막대와 겹치지 않는다", () => {
  // 7번 LAP SPLITS 실제 부분 랩 문구 — 거리까지 붙는 가장 긴 라벨들
  assert.equal(splitPaceText({ paceLabel: "4'08\"", distanceKm: 0.05, isPartial: true }), "4'08\" · 0.05km");
  assert.equal(splitPaceText({ paceLabel: "55'00\"", distanceKm: 0.08, isPartial: true }), "55'00\" · 0.08km");
  assert.equal(splitPaceText({ paceLabel: "3'53\"", distanceKm: 1, isPartial: false }), "3'53\"");
  // 36px 700 기준 보수적 글자폭(한 글자 0.66em)으로 실측 폭을 흉내 낸다
  const labels = ["3'53\"", "4'08\" · 0.05km", "55'00\" · 0.08km", "3'48\" · 0.11km", "13'20\" · 0.24km", "3'39\" · 0.17km"];
  const widths = labels.map((t) => t.length * 36 * 0.66);
  const cols = computeSplitColumns(Math.max(...widths));
  // barRightX < labelLeftX - 16 — 32px 여백 보장, 막대 시작 x 는 굵어진 행 라벨을 위한 264
  assert.equal(STICKER_SPLIT_BAR_X, 264);
  assert.equal(cols.barX, STICKER_SPLIT_BAR_X);
  assert.equal(cols.labelGap, STICKER_SPLIT_LABEL_GAP);
  assert.ok(cols.barRightMax < cols.labelLeftMin - 16, `barRight=${cols.barRightMax} labelLeft=${cols.labelLeftMin}`);
  assert.equal(cols.barRightMax, cols.barX + cols.barMaxW);
  assert.ok(cols.barMaxW >= 300 && cols.barMaxW <= 584, `barMaxW=${cols.barMaxW}`);
  // 라벨이 짧으면 기본 최대 폭(584px) 그대로
  assert.equal(computeSplitColumns(80).barMaxW, 584);
  // 현실적인 라벨 폭 범위에서는 겹침 0 보장, 비정상적으로 긴 폭은 막대 0으로 수렴
  for (const w of [0, 50, 150, 250, 400, 480]) {
    const c = computeSplitColumns(w);
    assert.ok(c.barRightMax <= c.labelLeftMin - c.labelGap + 0.001, `w=${w}`);
  }
  assert.equal(computeSplitColumns(1000).barMaxW, 0);
});

/* ── 8번 GPS 코스 라인 ──────────────────────────────────────── */

test("GPS 코스 라인 · 스플릿 렌더러 — 글씨 굵기·크기를 키우고 코스·수치·날짜·브랜드를 한 덩어리로 묶는다", () => {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const src = readFileSync(path.join(ROOT, "components/run-sticker-canvas.ts"), "utf8");
  assert.ok(src.includes("function drawRoute("), "drawRoute 존재");
  const block = src.slice(src.indexOf("function drawRoute("), src.indexOf("/* ── 템플릿 12"));
  // 수치 — 거리 72px 800 · 페이스·시간 54px 700 (예전 46px 600 · 42px 500)
  assert.ok(src.includes("rowSize: 72") && src.includes("subSize: 54"));
  assert.ok(block.includes("weight: 800, size: ROUTE_TEXT.rowSize"));
  assert.ok(block.includes("weight: 700, size: ROUTE_TEXT.subSize"));
  // 날짜 30px 600 · 간격 rowGap 84 / dateGap 56 / brandGap 58 — 촘촘히 붙인다
  assert.ok(src.includes("dateSize: 30") && block.includes("`600 ${ROUTE_TEXT.dateSize}px"));
  assert.ok(src.includes("rowGap: 84") && src.includes("dateGap: 56") && src.includes("brandGap: 58"));
  // 코스 실제 범위 기준으로 함께 이동해 한 덩어리로 세로 중앙에 놓는다
  assert.ok(block.includes("d.H / 2 - (topY + brandY + 10) / 2"));
  assert.ok(block.includes("lineWidth = 9.5"));
  // 스플릿 헤더·행·브랜드 굵기/크기
  const header = src.slice(src.indexOf("function drawSplitsHeader("), src.indexOf("function drawSplits("));
  assert.ok(header.includes("800 ${titleSize}px") && header.includes("700 ${subSize}px"));
  const body = src.slice(src.indexOf("function drawSplits("), src.indexOf("function drawRoute("));
  assert.ok(body.includes("600 ${lblSize}px") && body.includes("700 ${paceSize}px"));
  assert.ok(body.includes("drawBrand(d, brandY)"));
  assert.ok(!body.includes("drawBrand(d, 1690"));
});

// 오산 운암저수지 둘레를 닮은 샘플 야외 러닝 코스 [lat, lng]
const SAMPLE_ROUTE = [
  [37.1515, 127.0712],
  [37.1522, 127.0721],
  [37.1531, 127.0726],
  [37.154, 127.0718],
  [37.1544, 127.0705],
  [37.1538, 127.0694],
  [37.1528, 127.069],
  [37.152, 127.0698],
  [37.1515, 127.0712],
];

test("extractRoutePointsFromRaw — raw_payload.routePoints([lat, lng][]) 검증 · 5자리 반올림", () => {
  assert.equal(STICKER_ROUTE_MAX_POINTS, 200);
  // 없는 기록·잘못된 타입·점 2개 미만 → 빈 배열 (가짜 코스 금지)
  assert.deepEqual(extractRoutePointsFromRaw(null), []);
  assert.deepEqual(extractRoutePointsFromRaw({}), []);
  assert.deepEqual(extractRoutePointsFromRaw({ routePoints: "nope" }), []);
  assert.deepEqual(extractRoutePointsFromRaw({ routePoints: [[37.15, 127.07]] }), []);
  assert.deepEqual(extractRoutePointsFromRaw({ routePoints: [] }), []);
  // 트레드밀 기록처럼 routePoints 키가 없는 raw_payload
  assert.deepEqual(extractRoutePointsFromRaw({ activityType: "TREADMILL_RUNNING", averageHR: 128 }), []);

  const parsed = extractRoutePointsFromRaw({ routePoints: SAMPLE_ROUTE });
  assert.equal(parsed.length, SAMPLE_ROUTE.length);
  assert.deepEqual(parsed[0], [37.1515, 127.0712]);
  assert.deepEqual(parsed[parsed.length - 1], [37.1515, 127.0712]);

  // 범위 밖·비숫자·형식 깨진 점은 버리고 나머지만 살린다
  const dirty = extractRoutePointsFromRaw({
    routePoints: [
      [37.15, 127.07],
      [95, 127.07], // 위도 범위 밖
      [37.16, 181], // 경도 범위 밖
      ["NaN", 127],
      [37.15], // 길이 부족
      "37.15,127.07",
      [37.150004, 127.071996],
    ],
  });
  assert.deepEqual(dirty, [
    [37.15, 127.07],
    [37.15, 127.072],
  ]);
});

test("extractRoutePointsFromRaw — 200점 초과는 균등 리샘플(첫점·끝점 유지)", () => {
  const many = Array.from({ length: 500 }, (_, i) => [
    37.15 + i * 0.00001,
    127.07 + Math.sin(i / 20) * 0.002,
  ]);
  const pts = extractRoutePointsFromRaw({ routePoints: many });
  assert.equal(pts.length, STICKER_ROUTE_MAX_POINTS);
  assert.deepEqual(pts[0], [Math.round(many[0][0] * 1e5) / 1e5, Math.round(many[0][1] * 1e5) / 1e5]);
  assert.deepEqual(
    pts[pts.length - 1],
    [Math.round(many[many.length - 1][0] * 1e5) / 1e5, Math.round(many[many.length - 1][1] * 1e5) / 1e5],
  );
});

test("GPS 코스 — 빈 상태 문구(기술 용어 금지) · buildStickerRecord → routePoints/hasRoute", () => {
  assert.equal(STICKER_NO_ROUTE_TITLE, "이 기록엔 GPS 코스 데이터가 없어요");
  assert.equal(STICKER_NO_ROUTE_MESSAGE, "야외 러닝을 가민으로 뛰면 코스 선이 자동으로 그려져요");
  assert.ok(!/routePoints|raw_payload|자료|데이터 구조/i.test(`${STICKER_NO_ROUTE_TITLE} ${STICKER_NO_ROUTE_MESSAGE}`.replace("GPS 코스 데이터", "")));

  const treadmill = buildStickerRecord({ id: "t", dateKey: "2026-12-25", distanceKm: 9.66, durationSec: 2617 });
  assert.deepEqual(treadmill.routePoints, []);
  const tmVm = buildStickerViewModel(treadmill);
  assert.equal(tmVm.hasRoute, false);
  assert.equal(stickerTemplateNotice("route", tmVm), STICKER_NO_ROUTE_MESSAGE);

  const outdoor = buildStickerRecord({
    id: "o",
    dateKey: "2026-12-25",
    distanceKm: 10.02,
    durationSec: 2910,
    avgHr: 142,
    activityLabel: "야외 러닝",
    routePoints: SAMPLE_ROUTE,
  });
  assert.equal(outdoor.routePoints.length, SAMPLE_ROUTE.length);
  const vm = buildStickerViewModel(outdoor);
  assert.equal(vm.hasRoute, true);
  assert.equal(stickerTemplateNotice("route", vm), null);
  // 점 1개·잘못된 좌표만 있으면 빈 상태
  const bad = buildStickerRecord({ id: "b", dateKey: "2026-12-25", distanceKm: 5, routePoints: [[37.15, 127.07], [999, 0]] });
  assert.deepEqual(bad.routePoints, []);
});

test("projectStickerRoute — cos(평균 위도) 비율 보정 · 박스 안 비율 유지 중앙 배치", () => {
  assert.equal(projectStickerRoute([], { x: 0, y: 0, w: 100, h: 100 }), null);
  assert.equal(projectStickerRoute([[37.15, 127.07]], { x: 0, y: 0, w: 100, h: 100 }), null);

  const box = { x: 110, y: 470, w: 860, h: 980 };
  const shape = projectStickerRoute(SAMPLE_ROUTE, box);
  assert.ok(shape);
  assert.equal(shape.points.length, SAMPLE_ROUTE.length);
  for (const p of shape.points) {
    assert.ok(p.x >= box.x - 0.01 && p.x <= box.x + box.w + 0.01, `x=${p.x}`);
    assert.ok(p.y >= box.y - 0.01 && p.y <= box.y + box.h + 0.01, `y=${p.y}`);
  }
  // 경로 폭·높이 중 한쪽은 박스에 꼭 맞고, 박스 안 중앙 정렬
  const xs = shape.points.map((p) => p.x);
  const ys = shape.points.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  assert.ok(Math.abs(maxX - minX - shape.width) < 0.02, "그린 폭 = 계산 폭");
  assert.ok(Math.abs(maxY - minY - shape.height) < 0.02, "그린 높이 = 계산 높이");
  assert.ok(Math.abs((minX + maxX) / 2 - (box.x + box.w / 2)) < 0.01, "가로 중앙");
  assert.ok(Math.abs((minY + maxY) / 2 - (box.y + box.h / 2)) < 0.01, "세로 중앙");
  assert.ok(shape.width <= box.w + 0.01 && shape.height <= box.h + 0.01);

  // 비율 보정: 같은 도(度) 차이여도 경도는 cos(위도)만큼 짧아진다 (37.15° ≈ 0.797)
  const square = projectStickerRoute(
    [
      [37.15, 127.07],
      [37.16, 127.08],
    ],
    { x: 0, y: 0, w: 1000, h: 1000 },
  );
  const ratio = square.width / square.height;
  const cos37 = Math.cos((37.155 * Math.PI) / 180);
  assert.ok(Math.abs(ratio - cos37) < 0.002, `ratio=${ratio} cos=${cos37}`);
  // 좌표상 북쪽(위도가 큰 점)이 화면 위(작은 y)에 온다
  assert.ok(square.points[1].y < square.points[0].y);

  // 일직선(한 축 스팬 0)도 무한대 없이 안전
  const line = projectStickerRoute(
    [
      [37.15, 127.07],
      [37.16, 127.07],
    ],
    box,
  );
  assert.ok(line && Number.isFinite(line.width) && Number.isFinite(line.height));
  assert.ok(line.height <= box.h + 0.01 && line.width === 0);
  const same = projectStickerRoute([[37.15, 127.07], [37.15, 127.07]], box);
  assert.ok(same && same.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
});

/* ── 9번 지도 + 기록 카드 (CartoDB 무료 타일 · 포스터) ────────── */

// 오산 시내 ~ 서울 도심을 닮은 10km급 야외 러닝 코스 [lat, lng]
const ROUTE_10K = [
  [37.1515, 127.0712],
  [37.1568, 127.0738],
  [37.1621, 127.0752],
  [37.1675, 127.0721],
  [37.1732, 127.0685],
  [37.1778, 127.0739],
  [37.1801, 127.0802],
  [37.1746, 127.0835],
  [37.1682, 127.0801],
  [37.1618, 127.0774],
  [37.1552, 127.0746],
  [37.1515, 127.0712],
];

test("지도 포스터 — 빈 상태 문구(계획서 고정) · 테마→지도 스타일 자동 매칭 · 크레딧 · 타사 로고 없음", () => {
  assert.equal(STICKER_NO_MAP_TITLE, "이 기록엔 GPS 지도 데이터가 없어요");
  assert.equal(STICKER_NO_MAP_MESSAGE, "야외 러닝을 가민으로 뛰면 지도 포스터가 자동으로 만들어져요");
  assert.equal(STICKER_MAP_ATTRIBUTION, "© OpenStreetMap contributors");
  // 화이트 글자 = 다크 지도 · 블랙 글자 = 라이트 지도 (같은 OSM 타일 + 드로잉 필터)
  assert.equal(stickerMapStyle("white"), "dark");
  assert.equal(stickerMapStyle("black"), "light");
  // OpenStreetMap 표준 무료 타일 URL — API 키 없음 · CORS 허용
  const url = stickerMapTileUrl(3400, 1550, 12);
  assert.equal(url, "https://tile.openstreetmap.org/12/3400/1550.png");
  assert.match(url, /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/);
  // 다크 지도 필터 — OSM 타일을 잉크 인버전
  assert.ok(STICKER_MAP_DARK_FILTER.includes("invert(1)") && STICKER_MAP_DARK_FILTER.includes("hue-rotate(180deg)"));
  // 더 이상 API 키가 필요한 CartoDB 타일을 쓰지 않는다
  assert.ok(!url.includes("cartocdn") && !STICKER_MAP_ATTRIBUTION.includes("CARTO"));

  // GPS 좌표 없는 기록(트레드밀) → 안내 상태 · 가짜 지도 금지
  const tm = buildStickerViewModel(
    buildStickerRecord({ id: "tm", dateKey: "2026-12-25", distanceKm: 9.66, durationSec: 2617, avgHr: 142 }),
  );
  assert.equal(tm.hasRoute, false);
  assert.equal(stickerTemplateNotice("mapPoster", tm), STICKER_NO_MAP_MESSAGE);
  assert.equal(computeStickerMapLayout([], "white"), null);
  assert.equal(computeStickerMapLayout([[37.15, 127.07]], "white"), null);
  assert.equal(computeStickerMapLayout(null, "black"), null);

  const outdoor = buildStickerViewModel(
    buildStickerRecord({
      id: "out",
      dateKey: "2026-12-25",
      distanceKm: 10.02,
      durationSec: 2910,
      avgHr: 142,
      activityLabel: "야외 러닝",
      routePoints: ROUTE_10K,
    }),
  );
  assert.equal(outdoor.hasRoute, true);
  assert.equal(stickerTemplateNotice("mapPoster", outdoor), null);
});

test("computeStickerMapLayout — 10km 코스에 맞는 줌 · 1080×1920 타일 전체 커버 · routeBox 중앙 배치", () => {
  assert.equal(STICKER_MAP_TILE_SIZE, 256);
  assert.deepEqual(STICKER_MAP_ROUTE_BOX, { x: 120, y: 440, w: 840, h: 960 });

  const layout = computeStickerMapLayout(ROUTE_10K, "white");
  assert.ok(layout);
  assert.ok(layout.zoom >= 2 && layout.zoom <= 18, `zoom=${layout.zoom}`);
  // 10km 코스는 대략 도시 스케일 줌(10~15)
  assert.ok(layout.zoom >= 10 && layout.zoom <= 15, `zoom=${layout.zoom}`);
  assert.equal(layout.tileSize, STICKER_MAP_TILE_SIZE);
  assert.equal(layout.points.length, ROUTE_10K.length);

  // 좌표 변환이 Web Mercator: 경도 차이는 cos(위도)만큼 좁아진다
  const [a, b] = layout.points;
  const dLng = ROUTE_10K[1][1] - ROUTE_10K[0][1];
  const dLat = ROUTE_10K[1][0] - ROUTE_10K[0][0];
  const cosLat = Math.cos((37.155 * Math.PI) / 180);
  const ratio = Math.abs(b.x - a.x) / Math.abs(b.y - a.y);
  assert.ok(Math.abs(ratio / (dLng / dLat) - cosLat) < 0.02, `ratio=${ratio}`);

  // 코스는 routeBox 안에 들어가고 가로·세로 중앙에 놓인다
  const xs = layout.points.map((p) => p.x);
  const ys = layout.points.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const box = STICKER_MAP_ROUTE_BOX;
  assert.ok(minX >= box.x - 0.5 && maxX <= box.x + box.w + 0.5, `x ${minX}..${maxX}`);
  assert.ok(minY >= box.y - 0.5 && maxY <= box.y + box.h + 0.5, `y ${minY}..${maxY}`);
  assert.ok(Math.abs((minX + maxX) / 2 - (box.x + box.w / 2)) < 0.5);
  assert.ok(Math.abs((minY + maxY) / 2 - (box.y + box.h / 2)) < 0.5);
  // 줌은 박스에 꽉 차게 가장 큰 값 — 한 축은 박스의 50% 이상을 쓴다 (여백 2배 이상 남기지 않는다)
  assert.ok(Math.max(maxX - minX, maxY - minY) >= Math.min(box.w, box.h) / 2);

  // 타일이 1080×1920 캔버스를 빈틈없이 덮는다
  assert.ok(layout.tiles.length > 0);
  for (const t of layout.tiles) {
    assert.equal(t.z, layout.zoom);
    assert.equal(t.y >= 0 && t.y < 2 ** layout.zoom, true);
    assert.match(t.url, new RegExp(`^https://tile\\.openstreetmap\\.org/${layout.zoom}/\\d+/\\d+\\.png$`));
  }
  let minDx = Infinity, minDy = Infinity, maxRight = -Infinity, maxBottom = -Infinity;
  for (const t of layout.tiles) {
    minDx = Math.min(minDx, t.dx);
    minDy = Math.min(minDy, t.dy);
    maxRight = Math.max(maxRight, t.dx + layout.tileSize);
    maxBottom = Math.max(maxBottom, t.dy + layout.tileSize);
  }
  assert.ok(minDx <= 0, `minDx=${minDx}`);
  assert.ok(minDy <= 0, `minDy=${minDy}`);
  assert.ok(maxRight >= STICKER_WIDTH - 0.01, `maxRight=${maxRight}`);
  assert.ok(maxBottom >= STICKER_HEIGHT - 0.01, `maxBottom=${maxBottom}`);

  // 같은 타일 세트(OSM)를 쓰므로 테마와 무관하게 줌·타일은 같다
  const light = computeStickerMapLayout(ROUTE_10K, "black");
  assert.ok(light && light.tiles.every((t) => t.url.startsWith("https://tile.openstreetmap.org/")));
  assert.equal(light.zoom, layout.zoom);
});

test("computeStickerMapLayout — 한 지점뿐인 기록·극단 좌표도 유한값으로 안전", () => {
  // 같은 좌표만 → 동네 스케일 고정 줌 15, NaN 없음
  const same = computeStickerMapLayout(
    [
      [37.15, 127.07],
      [37.15, 127.07],
    ],
    "white",
  );
  assert.ok(same);
  assert.equal(same.zoom, 15);
  assert.ok(same.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  assert.ok(same.tiles.length > 0);

  // 아주 가까운(수십 m) 코스도 최대 줌에서 안전
  const tiny = computeStickerMapLayout(
    [
      [37.15, 127.07],
      [37.1505, 127.0705],
    ],
    "white",
  );
  assert.ok(tiny && tiny.zoom <= 18 && tiny.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));

  // 아주 먼 두 점(대륙 스케일)도 최소 줌에서 안전하고 타일이 캔버스를 덮는다
  const far = computeStickerMapLayout(
    [
      [37.15, 127.07],
      [-33.86, 151.21],
    ],
    "black",
  );
  assert.ok(far && far.zoom >= 2 && far.tiles.length > 0);
  for (const t of far.tiles) {
    assert.ok(Number.isFinite(t.dx) && Number.isFinite(t.dy));
  }
});

/* ── 추가 지표: 케이던스 · 칼로리 · ↑오르막 / ↓내리막 (가민 raw_payload) ── */

test("extractStickerMetricsFromRaw — 가민 웹훅 raw_payload 키를 읽고 없으면 null (가짜 수치 금지)", () => {
  const raw = {
    activityType: "RUNNING",
    averageHeartRateInBeatsPerMinute: 128,
    maxHeartRateInBeatsPerMinute: 149,
    averageRunCadenceInStepsPerMinute: 167.7,
    activeKilocalories: 412.4,
    totalElevationGainInMeters: 42.2,
    totalElevationLossInMeters: 38.6,
  };
  assert.deepEqual(extractStickerMetricsFromRaw(raw), {
    cadenceSpm: 168,
    caloriesKcal: 412,
    elevationGainM: 42,
    elevationLossM: 39,
  });

  // runCadence 가 분당 스트라이드(cycles)면 ×2 해서 spm
  assert.equal(extractStickerMetricsFromRaw({ runCadence: 84 }).cadenceSpm, 168);
  assert.equal(extractStickerMetricsFromRaw({ runCadence: 172 }).cadenceSpm, 172);

  // 중첩: summary / activityDetails.summary
  const nested = extractStickerMetricsFromRaw({
    summary: { averageRunCadenceInStepsPerMinute: 164, activeKilocalories: 300 },
  });
  assert.equal(nested.cadenceSpm, 164);
  assert.equal(nested.caloriesKcal, 300);
  const details = extractStickerMetricsFromRaw({
    activityDetails: {
      summary: { totalElevationGainInMeters: 120, totalElevationLossInMeters: 118, activeKilocalories: 890 },
    },
  });
  assert.equal(details.elevationGainM, 120);
  assert.equal(details.elevationLossM, 118);
  assert.equal(details.caloriesKcal, 890);

  // 값이 없으면 모두 null — 트레드밀처럼 경사·좌표가 없어도 있는 값만 채운다
  assert.deepEqual(extractStickerMetricsFromRaw(null), {
    cadenceSpm: null,
    caloriesKcal: null,
    elevationGainM: null,
    elevationLossM: null,
  });
  assert.deepEqual(extractStickerMetricsFromRaw({ activityType: "TREADMILL_RUNNING" }), {
    cadenceSpm: null,
    caloriesKcal: null,
    elevationGainM: null,
    elevationLossM: null,
  });
  assert.deepEqual(extractStickerMetricsFromRaw({ activeKilocalories: 0, totalElevationGainInMeters: 0 }), {
    cadenceSpm: null,
    caloriesKcal: null,
    elevationGainM: null,
    elevationLossM: null,
  });
});

test("케이던스 · 칼로리 · 오르내리막 — 뷰모델 extraChips / extraLine (값 있는 것만 표시)", () => {
  const full = buildStickerViewModel(
    buildStickerRecord({
      id: "out",
      dateKey: "2026-12-25",
      distanceKm: 10.02,
      durationSec: 2910,
      avgHr: 142,
      maxHr: 160,
      cadenceSpm: 168,
      caloriesKcal: 412,
      elevationGainM: 42,
      elevationLossM: 38,
      activityLabel: "야외 러닝",
      routePoints: ROUTE_10K,
    }),
  );
  assert.equal(full.cadenceText, "168 spm");
  assert.equal(full.caloriesText, "412 kcal");
  assert.equal(full.elevationGainText, "ELEV +42 m");
  assert.equal(full.elevationLossText, "LOSS -38 m");
  assert.equal(full.elevationText, "ELEV +42 m / LOSS -38 m");
  assert.equal(full.hasCadence, true);
  assert.equal(full.hasCalories, true);
  assert.equal(full.hasElevation, true);
  assert.deepEqual(full.extraChips, ["CADENCE 168 spm", "CAL 412 kcal", "ELEV +42 m / LOSS -38 m"]);
  assert.equal(full.extraLine, "HR 142 bpm · CADENCE 168 spm · CAL 412 kcal · ELEV +42 m / LOSS -38 m");

  // 트레드밀: 심박·케이던스·칼로리만 (오르내리막 없음 · GPS 없음)
  const treadmill = buildStickerViewModel(
    buildStickerRecord({
      id: "tm",
      dateKey: "2026-12-25",
      distanceKm: 9.66,
      durationSec: 2617,
      avgHr: 142,
      cadenceSpm: 174,
      caloriesKcal: 601,
      activityRaw: "TREADMILL_RUNNING",
    }),
  );
  assert.equal(treadmill.hasElevation, false);
  assert.equal(treadmill.elevationText, null);
  assert.deepEqual(treadmill.extraChips, ["CADENCE 174 spm", "CAL 601 kcal"]);
  assert.equal(treadmill.extraLine, "HR 142 bpm · CADENCE 174 spm · CAL 601 kcal");
  assert.equal(treadmill.hasRoute, false);

  // 아무 추가 값도 없으면 chips/line 모두 비움 (4번 템플릿 추가 줄 생략 · 지도 포스터 바 기본 높이)
  const bare = buildStickerViewModel(
    buildStickerRecord({ id: "b", dateKey: "2026-12-25", distanceKm: 5, durationSec: 1500 }),
  );
  assert.deepEqual(bare.extraChips, []);
  assert.equal(bare.extraLine, null);
  assert.equal(bare.cadenceText, null);
  assert.equal(bare.caloriesText, null);
  assert.equal(bare.elevationText, null);

  // 오르막만 있으면 ↑만, 내리막만 있으면 ↓만
  const onlyGain = buildStickerViewModel(
    buildStickerRecord({ id: "g", dateKey: "2026-12-25", distanceKm: 5, durationSec: 1500, elevationGainM: 25 }),
  );
  assert.equal(onlyGain.elevationText, "ELEV +25 m");
  assert.deepEqual(onlyGain.extraChips, ["ELEV +25 m"]);
  const onlyLoss = buildStickerViewModel(
    buildStickerRecord({ id: "l", dateKey: "2026-12-25", distanceKm: 5, durationSec: 1500, elevationLossM: 30 }),
  );
  assert.equal(onlyLoss.elevationText, "LOSS -30 m");

  // 범위 밖 이상값은 버린다 (케이던스 50 spm · 칼로리 0 · 오르막 99999)
  const invalid = buildStickerRecord({
    id: "x",
    dateKey: "2026-12-25",
    distanceKm: 5,
    cadenceSpm: 50,
    caloriesKcal: 0,
    elevationGainM: 99999,
    elevationLossM: -3,
  });
  assert.equal(invalid.cadenceSpm, null);
  assert.equal(invalid.caloriesKcal, null);
  assert.equal(invalid.elevationGainM, null);
  assert.equal(invalid.elevationLossM, null);
});

/* ── 캔버스(이미지) 안 문구는 100% 영문 — 한글 0자 ─────────────── */

const HAS_HANGUL = /[\uAC00-\uD7A3]/;

test("스트라바식 포맷 — 콜론 페이스 · 컴팩트 시간 · 대문자 날짜", () => {
  assert.equal(formatStickerPaceColon(271.2), "4:31");
  assert.equal(formatStickerPaceColon(300), "5:00");
  assert.equal(formatStickerPaceColon(0), "-");
  assert.equal(formatStickerPaceColon(null), "-");
  assert.equal(formatStickerDurationCompact(2617), "43m 37s");
  assert.equal(formatStickerDurationCompact(5223), "1h 27m 3s");
  assert.equal(formatStickerDurationCompact(0), "-");
  assert.equal(formatStickerDateUpper("2026-12-25"), "DEC 25, 2026");
  assert.equal(formatStickerMonthDayUpper("2026-12-25"), "DEC 25");
  assert.equal(formatStickerMonthDayUpper("2026-01-05"), "JAN 5");
  // 스트라바식 뷰모델 문구 — 전부 영문(한글 0자)
  const vm = buildStickerViewModel(
    buildStickerRecord({ id: "s", dateKey: "2026-12-25", distanceKm: 9.66, durationSec: 2617 }),
  );
  assert.equal(vm.paceColonText, "4:31 /km");
  assert.equal(vm.timeCompact, "43m 37s");
  assert.equal(vm.dateUpper, "DEC 25, 2026");
  assert.equal(vm.monthDayUpper, "DEC 25");
  for (const t of [vm.paceColonText, vm.timeCompact, vm.dateUpper, vm.monthDayUpper, ...stickerStatRows(vm).flatMap((r) => [r.label, r.value])]) {
    assert.ok(!HAS_HANGUL.test(t), `한글: ${t}`);
  }
});

test("포맷터 — 요일 영문 약어/풀네임 · 한글 없음", () => {
  assert.equal(formatStickerWeekdayEn("2026-12-22"), "TUE");
  assert.equal(formatStickerWeekdayFullEn("2026-12-22"), "TUESDAY");
  assert.equal(formatStickerWeekdayEn("2026-12-27"), "SUN");
  assert.equal(formatStickerWeekdayEn("not-a-date"), "-");
  assert.equal(formatStickerWeekdayFullEn("not-a-date"), "-");
});

test("캔버스(이미지) 안 문구 · 빈 상태 안내 · 훈련 존 라벨 전부 영문 (한글 0자)", () => {
  const vm = buildStickerViewModel(
    buildStickerRecord({
      id: "out",
      dateKey: "2026-12-25",
      distanceKm: 10.02,
      durationSec: 2910,
      avgHr: 142,
      maxHr: 160,
      cadenceSpm: 168,
      caloriesKcal: 412,
      elevationGainM: 42,
      elevationLossM: 38,
      activityLabel: "야외 러닝",
      laps: REAL_LAPS,
    }),
  );
  const canvasTexts = [
    vm.dateDot,
    vm.dateShort,
    vm.monthDay,
    vm.weekdayEn,
    vm.weekdayFullEn,
    vm.activityLabel,
    vm.distanceText,
    vm.paceText,
    vm.paceColonText,
    vm.clock,
    vm.timeCompact,
    vm.dateUpper,
    vm.monthDayUpper,
    vm.passNo,
    ...stickerTagCloudRows(vm).flatMap((r) => r.map((p) => p.text ?? STICKER_BRAND)),
    ...stickerStatRows(vm).flatMap((r) => [r.label, r.value]),
    ...stickerGridCells(vm).filter(Boolean).flatMap((c) => [c.label, c.value]),
    vm.avgHrText,
    vm.maxHrText,
    vm.cadenceText,
    vm.caloriesText,
    vm.elevationGainText,
    vm.elevationLossText,
    vm.elevationText,
    vm.extraLine,
    ...vm.extraChips,
    vm.zone?.label,
    ...vm.kmSplits.map((s) => s.label),
    ...vm.lapSplits.map((s) => s.label),
    STICKER_CANVAS_NO_SPLIT_TITLE,
    STICKER_CANVAS_NO_SPLIT_SUB,
    STICKER_CANVAS_NO_HR_TITLE,
    STICKER_CANVAS_NO_ROUTE_TITLE,
    STICKER_CANVAS_NO_ROUTE_SUB,
    STICKER_CANVAS_NO_MAP_TITLE,
    STICKER_CANVAS_NO_MAP_SUB,
    STICKER_MAP_ATTRIBUTION,
    STICKER_BRAND,
    ...STICKER_HR_ZONE_LABELS(),
  ];
  for (const s of canvasTexts) {
    assert.ok(typeof s === "string" && s.length > 0, `빈 문구: ${JSON.stringify(s)}`);
    assert.ok(!HAS_HANGUL.test(s), `캔버스 문구에 한글: ${s}`);
  }
  // 빈 상태 캔버스 문구 — 계획서의 깔끔한 영문
  assert.equal(STICKER_CANVAS_NO_SPLIT_TITLE, "NO SPLIT DATA");
  assert.equal(STICKER_CANVAS_NO_ROUTE_TITLE, "NO GPS DATA");
  assert.equal(STICKER_CANVAS_NO_MAP_TITLE, "NO GPS DATA");
  assert.equal(STICKER_CANVAS_NO_HR_TITLE, "NO HEART RATE DATA");
  // 훈련 존 라벨 — Z1~Z7 영문
  assert.deepEqual(STICKER_HR_ZONE_LABELS(), [
    "Z1 · RECOVERY",
    "Z2 · AEROBIC",
    "Z3 · TEMPO",
    "Z4 · THRESHOLD",
    "Z5 · LACTATE THRESHOLD",
    "Z6 · 10K RACE",
    "Z7 · VO2 MAX",
  ]);
  // 랩 라벨·오버플로 문구도 영문
  assert.equal(extractLapSplits(REAL_LAPS)[0].label, "LAP 1");
});

// STICKER_HR_ZONES 는 computeStickerZone 이 내부에서 쓰는 라벨과 같은 배열이다
function STICKER_HR_ZONE_LABELS() {
  const out = [];
  for (const hr of [50, 100, 128, 140, 150, 160, 165, 170]) {
    const z = computeStickerZone(hr, 175);
    if (z && !out.includes(z.label)) out.push(z.label);
  }
  return out;
}
