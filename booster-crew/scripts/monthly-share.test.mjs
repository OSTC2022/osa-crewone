/**
 * lib/monthly-share.ts 단위 테스트 (Canvas 없이 순수 집계·포맷만 검증)
 *   실행: node --test scripts/monthly-share.test.mjs   (booster-crew 폴더에서)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  MONTHLY_SHARE_TEMPLATES,
  buildMonthlyShare,
  formatMonthlyDuration,
  formatMonthlyKm,
  formatMonthlyPace,
  isValidMonthKey,
  listShareMonths,
  monthDotLabel,
  monthLabelUpper,
  monthShortUpper,
  monthTitleKo,
  monthlyOverlayFileName,
  monthlyRecordDistanceKm,
  monthlyShareFileName,
  monthlyShareTemplateById,
  monthlySummaryLine,
  neighborShareMonths,
} from "../lib/monthly-share.ts";

const ROUTE_A = [
  [37.151, 127.071],
  [37.152, 127.073],
  [37.153, 127.075],
];
const ROUTE_B = [
  [37.16, 127.08],
  [37.161, 127.082],
  [37.162, 127.084],
  [37.163, 127.086],
];

function sampleRecords() {
  return [
    // 12월 — 서로 다른 날 · 시간 기록
    { id: "a", activity_date: "2026-12-01", distance_km: 7.66, credited_km: 7.66, duration_seconds: 2409, route_points: ROUTE_A },
    { id: "b", activity_date: "2026-12-28", distance_km: 15.69, credited_km: 15.69, duration_seconds: 4200, route_points: [] },
    { id: "c", activity_date: "2026-12-28", distance_km: 30, credited_km: 20, duration_seconds: 7200, route_points: ROUTE_B },
    // 다른 달
    { id: "d", activity_date: "2026-11-30", distance_km: 10, credited_km: 10, duration_seconds: 3600, route_points: ROUTE_B },
    { id: "e", activity_date: "2026-10-05", distance_km: 5, credited_km: 5, duration_seconds: null },
    // 문자열 숫자 · credited 폴백
    { id: "f", activity_date: "2026-12-15", distance_km: "0", credited_km: "4.5", duration_seconds: null },
    // 잘못된 날짜
    { id: "g", activity_date: "", distance_km: 99, duration_seconds: 100 },
  ];
}

test("월간 합계 — 선택한 월만 · 원거리 100%(상한·주말 가중치 미적용) · 활동 수 · 총 시간 · 평균 페이스", () => {
  const dec = buildMonthlyShare(sampleRecords(), "2026-12");
  // 7.66 + 15.69 + 30(상한 20 무시 · credited 20 아님) + 4.5(credited 폴백)
  assert.equal(dec.totalKm, 57.85);
  assert.equal(dec.totalKmText, "57.85");
  assert.equal(dec.runCount, 4);
  // 2409 + 4200 + 7200 (duration 없는 f 는 시간 합산 제외)
  assert.equal(dec.totalSeconds, 13809);
  assert.equal(dec.durationText, "3h 50m");
  assert.equal(dec.hasDuration, true);
  // 평균 페이스 = 시간 기록이 있는 기록들의 총 시간 ÷ 총 거리 (57.85 - 4.5 = 53.35)
  assert.ok(Math.abs(dec.avgPaceSecPerKm - 13809 / 53.35) < 1e-9);
  assert.equal(dec.paceText, formatMonthlyPace(13809 / 53.35));
  assert.equal(dec.firstDateKey, "2026-12-01");
  assert.equal(dec.lastDateKey, "2026-12-28");
  assert.equal(dec.periodText, "DEC 1 – 28, 2026");
});

test("월간 합계 — 라벨(영문 월 · 2026.12 · 한글 제목) · 빈 달은 0 · 시간 없음", () => {
  const dec = buildMonthlyShare(sampleRecords(), "2026-12");
  assert.equal(dec.monthLabel, "DECEMBER 2026");
  assert.equal(dec.monthShort, "DEC 2026");
  assert.equal(dec.shortLabel, "2026.12");
  assert.equal(dec.titleKo, "2026년 12월");
  assert.equal(monthLabelUpper("2026-01"), "JANUARY 2026");
  assert.equal(monthShortUpper("2026-12"), "DEC 2026");
  assert.equal(monthDotLabel("2026-09"), "2026.09");
  assert.equal(monthTitleKo("2026-09"), "2026년 9월");

  const empty = buildMonthlyShare(sampleRecords(), "2026-09");
  assert.equal(empty.totalKm, 0);
  assert.equal(empty.totalKmText, "0");
  assert.equal(empty.runCount, 0);
  assert.equal(empty.hasDuration, false);
  assert.equal(empty.durationText, "-");
  assert.equal(empty.avgPaceSecPerKm, null);
  assert.equal(empty.paceText, null);
  assert.equal(empty.periodText, "SEP 2026");
});

test("월간 요약 — 기존 월/기록 경로 필드 없음 · Big Number 한 줄 요약", () => {
  const dec = buildMonthlyShare(sampleRecords(), "2026-12");
  assert.equal("hasRoute" in dec, false);
  assert.equal("routePoints" in dec, false);
  assert.equal(monthlySummaryLine(dec), "4 RUNS · 3h 50m · 4'19\"/km");
  assert.equal(
    monthlySummaryLine({ runCount: 32, hasDuration: true, durationText: "24h 35m", paceText: "4'53\" /km" }),
    "32 RUNS · 24h 35m · 4'53\"/km",
  );
  assert.equal(monthlySummaryLine({ runCount: 3, hasDuration: false, durationText: "-", paceText: null }), "3 RUNS");
});

test("데이터 있는 월 목록(최신 순) · includeMonthKey · 이전/다음 달 이동", () => {
  const months = listShareMonths(sampleRecords());
  assert.deepEqual(months, ["2026-12", "2026-11", "2026-10"]);
  // 현재 KST 월(기록이 없어도) 맨 앞에 포함
  const withCurrent = listShareMonths(sampleRecords(), { includeMonthKey: "2027-01" });
  assert.deepEqual(withCurrent, ["2027-01", "2026-12", "2026-11", "2026-10"]);
  // 이미 있는 월을 넣으면 중복 없음
  assert.deepEqual(listShareMonths(sampleRecords(), { includeMonthKey: "2026-12" }), ["2026-12", "2026-11", "2026-10"]);

  assert.deepEqual(neighborShareMonths(months, "2026-12"), { older: "2026-11", newer: null });
  assert.deepEqual(neighborShareMonths(months, "2026-11"), { older: "2026-10", newer: "2026-12" });
  assert.deepEqual(neighborShareMonths(months, "2026-10"), { older: null, newer: "2026-11" });
});

test("포맷 — km · 시간 · 페이스 · 파일명 · 월간 템플릿 4종(경로 배경 없음 · 타사 명칭 금지)", () => {
  assert.equal(formatMonthlyKm(302.0), "302");
  assert.equal(formatMonthlyKm(302.4), "302.4");
  assert.equal(formatMonthlyKm(302.46), "302.5");
  assert.equal(formatMonthlyKm(45.324), "45.32");
  assert.equal(formatMonthlyKm(0), "0");

  assert.equal(formatMonthlyDuration(25 * 3600 + 12 * 60), "25h 12m");
  assert.equal(formatMonthlyDuration(24 * 3600 + 35 * 60), "24h 35m");
  assert.equal(formatMonthlyDuration(42 * 60 + 30), "42m");
  assert.equal(formatMonthlyDuration(0), "-");
  assert.equal(formatMonthlyDuration(3600), "1h 00m");

  assert.equal(formatMonthlyPace(302), "5'02\" /km");
  assert.equal(formatMonthlyPace(null), null);

  assert.equal(monthlyShareFileName("2026-12"), "crewone-month-2026-12.png");
  assert.equal(monthlyOverlayFileName("2026-12"), "crewone-month-overlay-2026-12.png");
  assert.equal(isValidMonthKey("2026-12"), true);
  assert.equal(isValidMonthKey("2026-13"), false);
  assert.equal(isValidMonthKey("bad"), false);

  assert.deepEqual(MONTHLY_SHARE_TEMPLATES.map((t) => t.id), ["monthStack", "bigNumber", "arcRing", "storyBar"]);
  assert.equal(MONTHLY_SHARE_TEMPLATES[0].name, "Month Stack");
  assert.equal(MONTHLY_SHARE_TEMPLATES[1].name, "Big Number");
  assert.equal(MONTHLY_SHARE_TEMPLATES[2].name, "Arc Ring");
  assert.equal(MONTHLY_SHARE_TEMPLATES[3].name, "Story Bar");
  assert.equal(monthlyShareTemplateById("bigNumber").id, "bigNumber");
  assert.equal(monthlyShareTemplateById("arcRing").id, "arcRing");
  assert.equal(monthlyShareTemplateById("storyBar").id, "storyBar");
  assert.equal(monthlyShareTemplateById("nope").id, "monthStack");
  assert.equal(monthlyShareTemplateById("routeMonth").id, "monthStack", "Route Month 제거");
  assert.ok(!JSON.stringify(MONTHLY_SHARE_TEMPLATES).includes("Route Month"));
  assert.ok(!JSON.stringify(MONTHLY_SHARE_TEMPLATES).toLowerCase().includes("gps"));
  const all = JSON.stringify(MONTHLY_SHARE_TEMPLATES).toLowerCase();
  assert.ok(!all.includes("strava") && !all.includes("가민") && !all.includes("garmin"), "타사 명칭 금지");
});

test("개인 거리 규칙 — distance_km 우선 · 없으면 credited_km · 0/음수 무시", () => {
  assert.equal(monthlyRecordDistanceKm({ distance_km: 30, credited_km: 20 }), 30);
  assert.equal(monthlyRecordDistanceKm({ distance_km: 0, credited_km: 4.5 }), 4.5);
  assert.equal(monthlyRecordDistanceKm({ distance_km: "2.5", credited_km: "9" }), 2.5);
  assert.equal(monthlyRecordDistanceKm({ distance_km: null, credited_km: null }), 0);
});

test("월간 렌더러·모달 — 4종 템플릿 렌더 · 포인트 컬러 연동 · Route Month/GPS 경로 제거 · 반응형 모달 스크롤 구조", () => {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const canvas = readFileSync(path.join(ROOT, "components/monthly-share-canvas.ts"), "utf8");
  const modal = readFileSync(path.join(ROOT, "components/monthly-share-modal.tsx"), "utf8");
  const stickerModal = readFileSync(path.join(ROOT, "components/run-sticker-modal.tsx"), "utf8");
  const studio = readFileSync(path.join(ROOT, "components/share-card-studio.tsx"), "utf8");
  for (const fn of ["drawMonthStack", "drawBigNumber", "drawArcRing", "drawStoryBar"]) {
    assert.ok(canvas.includes(`function ${fn}(`), fn);
  }
  assert.ok(canvas.includes("stickerAccentForTheme") && canvas.includes("accentGradient"));
  assert.ok(canvas.includes("stickerAccentById(options.accent"));
  assert.ok(!canvas.includes("routeMonth") && !canvas.includes("drawRouteMonth") && !canvas.includes("projectStickerRoute"));
  assert.ok(canvas.includes("monthlySummaryLine"));
  // 모달: 4종 세그먼트 탭 · 포인트 컬러 3종 · 테마 2종
  assert.ok(modal.includes("monthly-template-grid") && modal.includes("MONTHLY_SHARE_TEMPLATES.map"));
  assert.ok(modal.includes("STICKER_ACCENTS.map") && modal.includes("monthly-accent-"));
  assert.ok(modal.includes("STICKER_TEXT_THEMES.map"));
  assert.ok(!modal.includes("routeMonth") && !modal.includes("showRouteNote"));
  // 모달 바깥 스크롤 구조: dvh · 스크롤 영역 · 고정 액션 바
  for (const src of [modal, stickerModal]) {
    assert.ok(src.includes("max-h-[95dvh]") && src.includes("overflow-hidden") && src.includes("flex-col"));
    assert.ok(src.includes("min-h-0 flex-1 overflow-y-auto"));
    assert.ok(src.includes("action-bar") && src.includes("shrink-0 border-t"));
  }
  assert.ok(stickerModal.includes("max-h-[calc(95dvh_-_365px)]"));
  assert.ok(modal.includes("max-h-[calc(95dvh_-_405px)]"));
  assert.ok(studio.includes("max-h-[94dvh]") && studio.includes("overflow-y-auto"));
  assert.ok(studio.includes("safe-area-inset-bottom"));
});
