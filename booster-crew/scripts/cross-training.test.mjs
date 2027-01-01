/**
 * lib/cross-training.ts 단위 테스트
 *   실행: node --test scripts/cross-training.test.mjs   (booster-crew 폴더에서)
 *
 *  · 하체 4부위(종아리 · 피로골절 의심 · 발바닥 · 아킬레스) → 회복 기간 동안 저충격 대체운동
 *  · 기구 2종(실내 자전거 · 일립티컬) · 원래 훈련 강도·시간에 맞춘 시간/세트/심박/RPE
 *  · 생리학 보정: 러닝보다 심박·숨참이 10~15bpm 낮게, 과저항 금지·높은 회전수(85~95rpm)
 *  · 피로골절 의심 → 즉시 러닝 중단·전문의 진료·일립티컬 보류(실내 자전거/휴식만)
 *  · 명칭 통일: '실내 자전거' / '일립티컬' (스피닝·바이크·단독 '자전거' 표현 금지)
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

const ct = await import("../lib/cross-training.ts");

const DAY = (overrides = {}) => ({
  date: "2027-01-05",
  weekday: "화",
  kind: "easy",
  kindLabel: "이지런",
  isKey: false,
  isRace: false,
  title: "이지런 9km",
  main: ["1️⃣ 워밍업: 조깅 10분"],
  paceText: "5'00\"~6'00\"/km",
  hrText: "130~145bpm (Z2)",
  distanceKm: 9,
  durationMin: 55,
  note: null,
  strength: null,
  ...overrides,
});

const rec = (date, painAreas) => ({
  date,
  condition: "pain",
  symptoms: [],
  painAreas,
  updatedAt: "2027-01-02T00:00:00.000Z",
});

test("통증 부위별 회복 기간 — 종아리 4일 · 발바닥/아킬레스 7일 · 피로골절 의심 28일", () => {
  const records = { "2027-01-02": rec("2027-01-02", ["calf"]) };
  assert.equal(ct.resolvePainAreaForDate(records, "2027-01-02"), "calf");
  assert.equal(ct.resolvePainAreaForDate(records, "2027-01-05"), "calf");
  assert.equal(ct.resolvePainAreaForDate(records, "2027-01-06"), null, "4일 뒤 종료");

  const achilles = { "2027-01-02": rec("2027-01-02", ["achilles"]) };
  assert.equal(ct.resolvePainAreaForDate(achilles, "2027-01-08"), "achilles");
  assert.equal(ct.resolvePainAreaForDate(achilles, "2027-01-09"), null, "7일 뒤 종료");

  const sf = { "2027-01-02": rec("2027-01-02", ["stress_fracture"]) };
  assert.equal(ct.resolvePainAreaForDate(sf, "2027-01-29"), "stress_fracture");
  assert.equal(ct.resolvePainAreaForDate(sf, "2027-01-30"), null, "28일 뒤 종료");
});

test("여러 부위가 겹치면 더 주의가 필요한 부위 우선 — 피로골절 의심 > 아킬레스 > 종아리", () => {
  const records = {
    "2027-01-02": rec("2027-01-02", ["calf", "achilles"]),
    "2027-01-03": rec("2027-01-03", ["stress_fracture"]),
  };
  assert.equal(ct.resolvePainAreaForDate(records, "2027-01-04"), "stress_fracture");
  assert.equal(ct.resolvePainAreaForDate({ "2027-01-02": rec("2027-01-02", ["calf", "achilles"]) }, "2027-01-04"), "achilles");
});

test("휴식일은 대체운동 없음 — 러닝 세션은 실내 자전거·일립티컬 2종 가이드로 변환", () => {
  assert.equal(ct.buildCrossTrainingSession(DAY({ kind: "rest" }), "calf"), null);
  const session = ct.buildCrossTrainingSession(DAY(), "calf");
  assert.ok(session);
  assert.equal(session.machines.length, 2);
  assert.deepEqual(session.machines.map((m) => m.machine), ["indoor_bike", "elliptical"]);
  assert.equal(session.machines[0].machineLabel, "실내 자전거");
  assert.equal(session.machines[1].machineLabel, "일립티컬");
  assert.ok(session.machines.every((m) => m.available));
  assert.equal(session.machines[0].durationMin, 55, "이지런 55분 → 실내 자전거 55분");
  assert.equal(session.machines[1].durationMin, 55);
});

test("원래 훈련 강도별 시간·세트·RPE — 인터벌은 세트, LSD 는 시간 보정, 회복은 짧게", () => {
  const easy = ct.buildCrossTrainingSession(DAY({ kind: "easy", durationMin: 45, hrText: "130~145bpm (Z2)" }), "calf");
  assert.equal(easy.machines[0].durationMin, 45);
  assert.match(easy.machines[0].rpeText, /RPE 3~4/);
  assert.match(easy.machines[0].structure.join(" "), /45|워밍업/);

  const interval = ct.buildCrossTrainingSession(
    DAY({ kind: "interval", kindLabel: "인터벌", durationMin: 50, hrText: "165~175bpm (10K~VO₂max)" }),
    "achilles",
  );
  assert.equal(interval.machines[0].durationMin, 50);
  assert.match(interval.machines[0].rpeText, /RPE 7~8/);
  assert.match(interval.machines[0].structure.join(" "), /회 × 2분/);
  assert.match(interval.machines[1].structure.join(" "), /회 × 2분/);

  const tempo = ct.buildCrossTrainingSession(
    DAY({ kind: "tempo", kindLabel: "템포", durationMin: 50, hrText: "150~160bpm (Z3)" }),
    "plantar",
  );
  assert.match(tempo.machines[0].rpeText, /RPE 5~6/);
  assert.match(tempo.machines[0].structure.join(" "), /본운동/);

  const long = ct.buildCrossTrainingSession(DAY({ kind: "long", kindLabel: "LSD·거리주", durationMin: 100 }), "calf");
  assert.ok(long.machines[0].durationMin <= 100 && long.machines[0].durationMin >= 60, "LSD 85% 수준");

  const recovery = ct.buildCrossTrainingSession(DAY({ kind: "recovery", durationMin: 30 }), "calf");
  assert.ok(recovery.machines[0].durationMin <= 30);
  assert.match(recovery.machines[0].rpeText, /RPE 2~3/);
});

test("생리학 보정 — 러닝보다 심박 10~15bpm 낮게, 과저항 금지·높은 회전수(85~95rpm)", () => {
  const session = ct.buildCrossTrainingSession(DAY({ hrText: "140~155bpm (Z2)" }), "calf");
  const bike = session.machines[0];
  const ellip = session.machines[1];
  // 140~155 → 보정: low 125, high 145
  assert.match(bike.targetHrText, /125~145bpm/);
  assert.match(bike.targetHrText, /10~15bpm 낮게/);
  assert.match(ellip.targetHrText, /125~145bpm/);
  assert.match(bike.cadenceText, /85~95 rpm/);
  assert.match(ellip.cadenceText, /부드러운 리듬/);
  // 공통 주의 · 안전 안내에 러닝보다 낮은 심박과 과저항 금지 포함
  const allText = [
    session.commonCaution,
    ...session.safetyNotes,
    bike.machineCaution,
    ellip.machineCaution,
  ].join(" ");
  assert.match(allText, /10~15bpm/);
  assert.match(allText, /저항을 무겁게 올리/);
  assert.match(session.commonCaution, /브랜드·모델마다/);
  assert.match(session.commonCaution, /시간 \+ 보정 심박/);
  assert.match(bike.machineCaution, /발바닥 중앙/);
  // "러닝과 똑같은 심박으로 맞추라"는 표현이 없어야 한다
  assert.doesNotMatch(allText, /러닝과\s*(똑)?같은\s*심박/);
});

test("피로골절 의심 — 즉시 러닝 중단·전문의 진료·일립티컬 보류(실내 자전거/휴식만)", () => {
  const session = ct.buildCrossTrainingSession(DAY(), "stress_fracture");
  assert.equal(session.medicalReferral, true);
  assert.equal(session.stopRunning, true);
  const bike = session.machines.find((m) => m.machine === "indoor_bike");
  const ellip = session.machines.find((m) => m.machine === "elliptical");
  assert.equal(bike.available, true);
  assert.equal(ellip.available, false);
  assert.match(ellip.holdReason, /피로골절|전문의/);
  assert.match(session.safetyNotes.join(" "), /즉시 러닝을 중단/);
  assert.match(session.safetyNotes.join(" "), /정형외과·재활의학과/);
  assert.match(session.safetyNotes.join(" "), /일립티컬.*보류|보류.*일립티컬/);
});

test("종아리·아킬레스·발바닥 — 통증 시 즉시 중단·일립티컬 대신 실내 자전거로 전환·발바닥 중앙 페달", () => {
  for (const area of ["calf", "achilles", "plantar"]) {
    const session = ct.buildCrossTrainingSession(DAY(), area);
    const text = session.safetyNotes.join(" ");
    assert.match(text, /통증이 생기면 즉시 중단/);
    assert.match(text, /실내 자전거로 전환/);
    assert.match(text, /발바닥 중앙/);
    assert.equal(session.medicalReferral, false);
    const ellip = session.machines.find((m) => m.machine === "elliptical");
    assert.equal(ellip.available, true, "일립티컬 선택 가능");
    assert.match(ellip.machineCaution, /실내 자전거로 전환|중단/);
  }
});

test("레이스 당일 — 러닝 출전 보류 안내 · 짧은 가벼운 대체(선택)", () => {
  const race = DAY({ kind: "race", kindLabel: "레이스", title: "10km 대회", isRace: true, durationMin: 50, distanceKm: 10 });
  const session = ct.buildCrossTrainingSession(race, "calf");
  assert.equal(session.isRaceDay, true);
  assert.equal(session.machines[0].durationMin, 20);
  assert.match(session.machines[0].structure.join(" "), /레이스 당일|출전.*보류/);
});

test("buildCrossTrainingMap — 회복 기간 날짜의 러닝 세션만 대체 세션을 만든다", () => {
  const days = [
    DAY({ date: "2027-01-02", kind: "rest", distanceKm: 0, durationMin: null }),
    DAY({ date: "2027-01-03", kind: "easy" }),
    DAY({ date: "2027-01-04", kind: "tempo", kindLabel: "템포" }),
    DAY({ date: "2027-01-12", kind: "easy" }),
  ];
  const map = ct.buildCrossTrainingMap(days, { "2027-01-02": rec("2027-01-02", ["achilles"]) });
  assert.equal(map.has("2027-01-02"), false, "휴식일 제외");
  assert.equal(map.get("2027-01-03")?.area, "achilles");
  assert.equal(map.get("2027-01-04")?.area, "achilles");
  assert.equal(map.has("2027-01-12"), false, "회복 기간(7일) 종료");
});

test("명칭 통일 — 스피닝/바이크/단독 자전거 표현 금지(실내 자전거·일립티컬만)", () => {
  const src = fs.readFileSync(path.join(ROOT, "lib/cross-training.ts"), "utf8");
  assert.doesNotMatch(src, /스피닝/);
  assert.doesNotMatch(src, /바이크/);
  // '실내 자전거'를 제외한 단독 '자전거' 표현이 없어야 한다
  const stripped = src.replace(/실내 자전거/g, "");
  assert.doesNotMatch(stripped, /자전거/);
  // ko 문구에 일립티컬·실내 자전거가 모두 있다
  assert.match(src, /일립티컬/);
  assert.match(src, /실내 자전거/);
});
