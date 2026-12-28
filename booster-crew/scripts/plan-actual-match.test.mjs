/**
 * 크루원 「계획 vs 실제」 매칭 순수 헬퍼 단위 테스트
 *   실행: node --test scripts/plan-actual-match.test.mjs
 *
 *  · crew_mileage_logs(가민·원스텝 팬아웃·.FIT/.GPX 업로드 포함) 행을 KST 날짜별로 합산(복수 러닝 합산)
 *  · 평균 페이스 = 합산 시간 ÷ 합산 거리 · 시간이 없으면 null
 *  · 계획 하루와 비교: 달성률(%) · 상태(matched/partial/over/extra) · 휴식일은 계획 없음(extra)
 *  · 표시 포맷: "실제 7.66km 완료 · 계획 9km (85%)" · 시간 · 페이스 · 달력 셀용 짧은 km
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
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

const pm = await import("../lib/plan-actual-match.ts");

test("summarizeActualLogs — KST 날짜별 합산 · 복수 러닝 합산 · 평균 페이스 · 출처/종류 수집", () => {
  const rows = [
    { activity_date: "2026-12-28", distance_km: "5.4", duration_seconds: 1800, activity_type: "OUTDOOR_RUN", source: "garmin" },
    { activity_date: "2026-12-28", distance_km: 2.26, duration_seconds: "930", activity_type: "TRACK_RUN", source: "file" },
    { activity_date: "2026-12-29", distance_km: 8, duration_seconds: null, activity_type: "TREADMILL_RUN", source: "manual" },
    { activity_date: "2026-12-29T12:00:00+09:00", distance_km: 1, duration_seconds: 300, activity_type: "OUTDOOR_RUN", source: "garmin" },
    { activity_date: "2026-12-30", distance_km: 0, duration_seconds: 100, activity_type: "OUTDOOR_RUN", source: "garmin" },
    { activity_date: "", distance_km: 5, duration_seconds: 100 },
    { activity_date: "2026-12-31", distance_km: "abc", duration_seconds: 100 },
  ];
  const out = pm.summarizeActualLogs(rows);
  assert.deepEqual(Object.keys(out), ["2026-12-28", "2026-12-29"]);
  const d28 = out["2026-12-28"];
  assert.equal(d28.distanceKm, 7.66, "5.4 + 2.26 = 7.66");
  assert.equal(d28.durationSec, 2730, "30분 + 15분 30초");
  assert.equal(d28.avgPaceSecPerKm, Math.round(2730 / 7.66), "합산 시간 ÷ 합산 거리");
  assert.equal(d28.runCount, 2);
  assert.deepEqual(d28.activityTypes.sort(), ["OUTDOOR_RUN", "TRACK_RUN"].sort());
  assert.deepEqual(d28.sources.sort(), ["file", "garmin"].sort());
  const d29 = out["2026-12-29"];
  assert.equal(d29.distanceKm, 9);
  assert.equal(d29.durationSec, 300, "시간이 있는 행만 합산");
  assert.equal(d29.avgPaceSecPerKm, Math.round(300 / 9));
  assert.equal(d29.runCount, 2);
  assert.deepEqual(pm.summarizeActualLogs(null), {});
  assert.deepEqual(pm.summarizeActualLogs([{ activity_date: "2026-12-28", distance_km: -3 }]), {});
});

test("comparePlanVsActual — 달성률·상태(계획 9km vs 실제 7.66km = 85%)", () => {
  const actual = pm.summarizeActualLogs([
    { activity_date: "2026-12-28", distance_km: 7.66, duration_seconds: 2730, source: "garmin" },
  ])["2026-12-28"];
  const planned = { date: "2026-12-28", distanceKm: 9, kind: "easy" };
  const cmp = pm.comparePlanVsActual(planned, actual);
  assert.ok(cmp);
  assert.equal(cmp.plannedKm, 9);
  assert.equal(cmp.actualKm, 7.66);
  assert.equal(cmp.percent, 85);
  assert.equal(cmp.status, "matched", "80% 이상 = matched");
  assert.equal(pm.formatPlanActualLine(cmp), "실제 7.66km 완료 · 계획 9km (85%)");

  // 50~79% → partial · 110% 이상 → over
  const half = pm.comparePlanVsActual({ date: "d", distanceKm: 10, kind: "long" }, { ...actual, date: "d", distanceKm: 5.2 });
  assert.equal(half.percent, 52);
  assert.equal(half.status, "partial");
  const over = pm.comparePlanVsActual({ date: "d", distanceKm: 8, kind: "easy" }, { ...actual, date: "d", distanceKm: 9.4 });
  assert.equal(over.percent, 118);
  assert.equal(over.status, "over");

  // 휴식일 계획 → 계획 거리 없음(extra) · 실제 기록은 표시
  const rest = pm.comparePlanVsActual({ date: "d", distanceKm: 0, kind: "rest" }, { ...actual, date: "d", distanceKm: 4.5 });
  assert.equal(rest.plannedKm, null);
  assert.equal(rest.percent, null);
  assert.equal(rest.status, "extra");
  assert.equal(pm.formatPlanActualLine(rest), "실제 4.5km 기록");

  // 실제 기록 없음 → null (읽기 전용 비교 — 자동 완료 없음)
  assert.equal(pm.comparePlanVsActual(planned, null), null);
  assert.equal(pm.comparePlanVsActual(planned, { ...actual, distanceKm: 0 }), null);
  assert.equal(pm.comparePlanVsActual(null, actual), null);
});

test("포맷 헬퍼 — km · 시간 · 페이스 · 달력 셀 짧은 km", () => {
  assert.equal(pm.formatActualKm(7.66), "7.66");
  assert.equal(pm.formatActualKm(9), "9");
  assert.equal(pm.formatActualKm(9.5, 1), "9.5");
  assert.equal(pm.formatActualKm(null), "-");
  assert.equal(pm.compactActualKm(7.66), "7.7k");
  assert.equal(pm.compactActualKm(9), "9k");
  assert.equal(pm.compactActualKm(14.04), "14k");
  assert.equal(pm.formatDurationKorean(2730), "45분 30초");
  assert.equal(pm.formatDurationKorean(3600), "1시간");
  assert.equal(pm.formatDurationKorean(3720), "1시간 2분");
  assert.equal(pm.formatDurationKorean(38 * 60), "38분");
  assert.equal(pm.formatDurationKorean(null), null);
  assert.equal(pm.formatPacePerKm(354), "5'54\"/km");
  assert.equal(pm.formatPacePerKm(300), "5'00\"/km");
  assert.equal(pm.formatPacePerKm(0), null);
});
