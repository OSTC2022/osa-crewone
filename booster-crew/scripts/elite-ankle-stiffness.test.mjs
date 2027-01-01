/**
 * lib/elite-ankle-stiffness.ts — 엘리트 코칭 엔진 2단계: 아킬레스·발목 강성 & 짧은 접지시간(GCT) 단위 테스트
 *   실행: node --test scripts/elite-ankle-stiffness.test.mjs   (booster-crew 폴더에서)
 *
 *  · 주 2회 · 최소 48시간 간격 · 4주차 deload · 테이퍼 자동 해제(드릴로 탄성 유지) · 레이스 주 전체 해제
 *  · 고부하 등척성 카프 홀드(비복근/가자미근) · 저접지 탄성 플라이오(양발 포고→한발 포고→로우 드롭 점프) · 전방 회복 드릴
 *  · 안전 레일 3단계(초록/노랑/빨강) + deload 권고 · 기존 보강운동 라이브러리 ID 안전 매핑 · 회원 화면 노하우 보호
 *  · plan_json.eliteStrengthMode round-trip (배정·수정·복원·회원 응답)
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

process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "test-dummy-service-role-key";

const ak = await import("../lib/elite-ankle-stiffness.ts");
const tp = await import("../lib/training-planner.ts");
const ap = await import("../lib/assigned-training-plans.ts");

const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/* ------------------------------------------------------------------ */
/*  테스트 도우미                                                      */
/* ------------------------------------------------------------------ */

function makeInput(overrides = {}) {
  return {
    athleteName: "테스트회원",
    goalDistance: "full",
    goalSeconds: 3 * 3600 + 30 * 60,
    currentDistance: null,
    currentSeconds: null,
    weeklyKm: null,
    daysPerWeek: 5,
    pointDays: ["목", "일"],
    gender: "male",
    heightCm: 175,
    weightKg: 67,
    weightTier: "general",
    strengthLevel: 3,
    muscleCondition: "good",
    age: 40,
    bodyFatPct: null,
    maxHr: null,
    duration: "4m",
    startDate: "2026-12-28",
    ...overrides,
  };
}

function makePlan(overrides = {}) {
  return tp.buildTrainingPlan(makeInput(overrides));
}

function weekDays(plan, weekIndex) {
  return plan.weeks[weekIndex - 1].days.map((d) => ({ date: d.date, kind: d.kind, isRace: d.isRace }));
}

/** 기본 5일 주간(월 easy · 화 rest · 수 easy · 목 quality · 금 easy · 토 rest · 일 long) */
const DEFAULT_WEEK_DAYS = [
  { date: "2026-12-28", kind: "easy" },
  { date: "2026-12-29", kind: "rest" },
  { date: "2026-12-30", kind: "easy" },
  { date: "2026-12-31", kind: "hills" },
  { date: "2027-01-01", kind: "easy" },
  { date: "2027-01-02", kind: "rest" },
  { date: "2027-01-03", kind: "long" },
];

function weekPlan(over = {}) {
  return ak.buildAnkleWeekPlan({
    weekIndex: 5,
    totalWeeks: 17,
    phase: "hills",
    days: DEFAULT_WEEK_DAYS,
    tier: "competitive",
    muscleCondition: "good",
    ...over,
  });
}

/* ------------------------------------------------------------------ */
/*  1. 단계(phase) · 도입 단계(stage) 매핑                              */
/* ------------------------------------------------------------------ */

test("훈련 단계 매핑 — base→base · hills/endurance→build · vo2/specific→peak · taper→taper · 마지막 주→race", () => {
  const ph = (phase, weekIndex, totalWeeks = 17) => ak.resolveAnkleTrainingPhase({ phase, weekIndex, totalWeeks });
  assert.equal(ph("base", 1), "base");
  assert.equal(ph("hills", 5), "build");
  assert.equal(ph("endurance", 8), "build");
  assert.equal(ph("vo2", 11), "peak");
  assert.equal(ph("specific", 14), "peak");
  assert.equal(ph("taper", 16), "taper");
  assert.equal(ph("taper", 17), "race");
  assert.equal(ph(undefined, 17), "race");
  assert.equal(ph("unknown", 3), "base");
  // planner 실제 17주 플랜(4m) 주차 phase 와 일치한다
  const plan = makePlan();
  assert.equal(plan.weeks.length, 17);
  const phases = plan.weeks.map((w) => ak.resolveAnkleTrainingPhase({ phase: w.phase, weekIndex: w.index, totalWeeks: 17 }));
  assert.equal(phases[0], "base");
  assert.ok(phases.includes("build") && phases.includes("peak"));
  assert.equal(phases[15], "taper");
  assert.equal(phases[16], "race");
});

test("도입 단계 — 1~2주 intro(플라이오 생략) · 3~8주 develop · 9주+ peak(플라이오 +1세트)", () => {
  assert.equal(ak.resolveAnkleProgressionStage(1), "intro");
  assert.equal(ak.resolveAnkleProgressionStage(2), "intro");
  assert.equal(ak.resolveAnkleProgressionStage(3), "develop");
  assert.equal(ak.resolveAnkleProgressionStage(8), "develop");
  assert.equal(ak.resolveAnkleProgressionStage(9), "peak");
  assert.equal(ak.resolveAnkleProgressionStage(17), "peak");

  // 1~2주: 등척성 + 드릴만 (플라이오 블록 없음)
  for (const w of [1, 2]) {
    const p = weekPlan({ weekIndex: w, phase: "base" });
    assert.equal(p.stage, "intro");
    for (const s of p.sessions) {
      assert.deepEqual(s.blocks.map((b) => b.id), ["isometric", "drill"]);
      assert.equal(s.blocks.some((b) => b.id === "plyo"), false);
    }
  }
  // 3~8주: 플라이오 포함
  const dev = weekPlan({ weekIndex: 5 });
  assert.equal(dev.sessions[0].blocks.some((b) => b.id === "plyo"), true);
  // 9주+: 플라이오 +1세트 (기록형 2→3세트)
  const peak = weekPlan({ weekIndex: 10, phase: "vo2" });
  const devPlyo = dev.sessions[0].blocks.find((b) => b.id === "plyo").exercises[0];
  const peakPlyo = peak.sessions[0].blocks.find((b) => b.id === "plyo").exercises[0];
  assert.equal(devPlyo.dose, "2세트 × 8~10회");
  assert.equal(peakPlyo.dose, "3세트 × 8~10회");
});

/* ------------------------------------------------------------------ */
/*  2. 주 2회 · 최소 48시간 간격 배치                                    */
/* ------------------------------------------------------------------ */

test("주간 배치 — 기본 5일 주간(포인트 목·LSD 일)은 월·금 (96시간 간격) · 포인트 전날(수)·LSD 전날(토) 제외", () => {
  const p = weekPlan();
  assert.equal(p.sessions.length, 2);
  assert.equal(p.sessions[0].weekday, "월");
  assert.equal(p.sessions[1].weekday, "금");
  assert.equal(p.weekdayLabel, "월 · 금");
  assert.equal(p.intervalLabel, "96시간 간격");
  // 품질일(목)·LSD(일)·전날(수·토)에는 세션이 없다
  for (const blocked of ["2026-12-30", "2026-12-31", "2027-01-02", "2027-01-03"]) {
    assert.equal(ak.ankleRoutineSessionForDate(p, blocked), null);
  }
  assert.ok(ak.ankleRoutineSessionForDate(p, "2026-12-28"));
  assert.ok(ak.ankleRoutineSessionForDate(p, "2027-01-01"));
});

test("48시간 간격 불변식 — 다양한 포인트 요일·훈련 일수 조합에서 두 세션 간격은 항상 ≥48시간, 품질일·LSD일·전날은 회피", () => {
  const daysAll = ["월", "화", "수", "목", "금", "토", "일"];
  const dateFor = (i) => `2026-12-${String(28 + i).padStart(2, "0")}`; // 12/28(월) ~ 01/03(일) 보정
  const dates = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];
  let combos = 0;
  for (let daysPerWeek = 3; daysPerWeek <= 6; daysPerWeek += 1) {
    for (const q of daysAll) {
      for (const l of daysAll) {
        if (q === l) continue;
        const pointDays = [q, l];
        let plan;
        try {
          plan = tp.buildTrainingPlan(makeInput({ daysPerWeek, pointDays, duration: "1m" }));
        } catch {
          continue;
        }
        const week = plan.weeks[1] ?? plan.weeks[0];
        const days = week.days.map((d) => ({ date: d.date, kind: d.kind, isRace: d.isRace }));
        const p = ak.buildAnkleWeekPlan({ weekIndex: 5, totalWeeks: 17, phase: "hills", days, tier: "competitive" });
        const idxs = p.sessions.map((s) => days.findIndex((d) => d.date === s.date)).filter((i) => i >= 0);
        assert.ok(idxs.length <= 2, `${pointDays}·${daysPerWeek}일: 세션은 최대 2개`);
        if (idxs.length === 2) {
          assert.ok((idxs[1] - idxs[0]) * 24 >= 48, `${pointDays}·${daysPerWeek}일: 간격 ≥ 48h`);
        }
        for (const i of idxs) {
          const d = days[i];
          assert.notEqual(d.kind, "long", "LSD 당일 제외");
          assert.ok(!ak.pickAnkleSessionDays([d]).length || !["hills", "tempo", "threshold", "interval", "speed", "race"].includes(d.kind), "품질일 당일 제외");
          const next = days[i + 1];
          if (next) assert.ok(!["long", "hills", "tempo", "threshold", "interval", "speed", "race"].includes(next.kind), `${pointDays}: 품질·LSD 전날 제외`);
        }
        combos += 1;
        assert.ok(dates.length === 7);
        assert.ok(dateFor(0).startsWith("2026-12-"));
      }
    }
  }
  assert.ok(combos > 50);
});

/* ------------------------------------------------------------------ */
/*  3. 3축 블록 — 등척성 카프 홀드 · 플라이오 · 전방 회복 드릴             */
/* ------------------------------------------------------------------ */

test("고부하 등척성 카프 홀드 — 무릎 편(비복근)+무릎 굽힌(가자미근) · 수준별 20~30초×2 / 30~45초×3 / 30~45초×4(한발 옵션)", () => {
  const doseOf = (tier) => {
    const p = weekPlan({ tier });
    const iso = p.sessions[0].blocks.find((b) => b.id === "isometric");
    assert.equal(iso.exercises.length, 2);
    assert.deepEqual(iso.exercises.map((e) => e.id), ["iso-gastrocnemius", "iso-soleus"]);
    assert.match(iso.exercises[0].adminName, /비복근/);
    assert.match(iso.exercises[1].adminName, /가자미근/);
    return iso.exercises[0].dose;
  };
  assert.equal(doseOf("general"), "20~30초 × 2세트");
  assert.equal(doseOf("competitive"), "30~45초 × 3세트");
  assert.equal(doseOf("elite"), "30~45초 × 4세트 (한발 옵션)");
  // 매 세션(월·금) 등척성 블록이 모두 들어간다
  const p = weekPlan({ tier: "elite" });
  for (const s of p.sessions) assert.equal(s.blocks[0].id, "isometric");
});

test("저접지 탄성 플라이오 — 단계별 진행: 일반 양발 포고 홉 → 기록형 한발 포고 홉 → 엘리트 로우 드롭 점프(15~30cm), 최소 접지 큐", () => {
  const plyoOf = (tier) => weekPlan({ tier }).sessions[0].blocks.find((b) => b.id === "plyo").exercises[0];
  const g = plyoOf("general");
  assert.equal(g.id, "plyo-pogo-two");
  assert.equal(g.name, "양발 포고 홉");
  assert.equal(g.dose, "2세트 × 10회");
  assert.equal(g.libraryId, null); // 기본 비공개 보강운동(pogo-hop) — 라이브러리 매핑 없이 텍스트 루틴으로만
  assert.match(g.cue, /최대한 빨리 튕기기/);

  const c = plyoOf("competitive");
  assert.equal(c.id, "plyo-pogo-single");
  assert.match(c.name, /한발 포고 홉/);
  assert.equal(c.dose, "2세트 × 8~10회");
  assert.equal(c.libraryId, null);
  assert.match(c.cue, /발목 고정/);

  const e = plyoOf("elite");
  assert.equal(e.id, "plyo-low-drop-jump");
  assert.match(e.name, /로우 드롭 점프 \(15~30cm\)/);
  assert.equal(e.dose, "2세트 × 5~6회");
  assert.equal(e.libraryId, null);
  assert.match(e.cue, /최소 접지/);
  // 세션 B(금)에도 플라이오가 들어간다
  assert.equal(weekPlan({ tier: "elite" }).sessions[1].blocks.some((b) => b.id === "plyo"), true);
});

test("전방 회복 드릴 — 세션 A: A-skip + 스티프 앵클 바운드 / 세션 B: 기록형·엘리트 홀수 주 언덕 전력 8~12초 · 짝수 주 100m 스트라이드, 일반은 스트라이드", () => {
  const drillsOf = (tier, weekIndex) => {
    const p = weekPlan({ tier, weekIndex, phase: "hills" });
    const a = p.sessions[0].blocks.find((b) => b.id === "drill").exercises;
    const b = p.sessions[1].blocks.find((b) => b.id === "drill").exercises;
    return { a: a.map((x) => x.id), b: b.map((x) => x.id), aDose: a[0].dose, bDose: b[0].dose };
  };
  const comp5 = drillsOf("competitive", 5);
  assert.deepEqual(comp5.a, ["drill-a-skip", "drill-stiff-ankle-bound"]);
  assert.deepEqual(comp5.b, ["drill-hill-power"]);
  assert.match(comp5.bDose, /8~12초 × 4~6회/);
  assert.match(comp5.aDose, /20~30m × 4~6회/);

  const comp6 = drillsOf("competitive", 6);
  assert.deepEqual(comp6.b, ["drill-stride-100m"]);
  assert.match(comp6.bDose, /100m × 4~6회/);

  const gen5 = drillsOf("general", 5);
  assert.deepEqual(gen5.a, ["drill-a-skip", "drill-stiff-ankle-bound"]);
  assert.deepEqual(gen5.b, ["drill-stride-100m"]);
  assert.equal(gen5.bDose, "100m × 4~6회 · 2분 회복");
});

/* ------------------------------------------------------------------ */
/*  4. deload · 테이퍼 자동 해제 · 레이스 주 · 근육·부상 보류               */
/* ------------------------------------------------------------------ */

test("4주차 deload — 세트 1/2 (등척성 3→2 · 4→2 · 2→1, 플라이오 1세트, 드릴 감량)", () => {
  const p4 = weekPlan({ weekIndex: 4, tier: "competitive" });
  assert.equal(p4.isDeload, true);
  assert.equal(p4.mode, "deload");
  const iso = p4.sessions[0].blocks.find((b) => b.id === "isometric").exercises[0];
  assert.equal(iso.dose, "30~45초 × 2세트");
  const plyo = p4.sessions[0].blocks.find((b) => b.id === "plyo").exercises[0];
  assert.equal(plyo.dose, "1세트 × 8~10회");
  const drill = p4.sessions[0].blocks.find((b) => b.id === "drill").exercises[0];
  assert.equal(drill.dose, "20m × 2~3회");

  const p4e = weekPlan({ weekIndex: 4, tier: "elite" });
  assert.equal(p4e.sessions[0].blocks.find((b) => b.id === "isometric").exercises[0].dose, "30~45초 × 2세트 (한발 옵션)");
  const p4g = weekPlan({ weekIndex: 4, tier: "general" });
  assert.equal(p4g.sessions[0].blocks.find((b) => b.id === "isometric").exercises[0].dose, "20~30초 × 1세트");
  // 4의 배수가 아닌 주는 정상
  assert.equal(weekPlan({ weekIndex: 5 }).mode, "full");
  assert.equal(weekPlan({ weekIndex: 8 }).mode, "deload");
});

test("테이퍼 — 등척성·플라이오 자동 해제, 전방 회복 드릴(라이트)로 탄성만 유지 · 볼륨 ↓", () => {
  const p = weekPlan({ weekIndex: 16, phase: "taper", tier: "elite" });
  assert.equal(p.phase, "taper");
  assert.equal(p.mode, "taper_maintain");
  assert.equal(p.released, false);
  assert.equal(p.sessions.length, 2);
  for (const s of p.sessions) {
    assert.deepEqual(s.blocks.map((b) => b.id), ["drill"]);
  }
  const a = p.sessions[0].blocks[0].exercises;
  assert.deepEqual(a.map((e) => e.id), ["drill-a-skip", "drill-stiff-ankle-bound"]);
  assert.equal(a[0].dose, "20m × 2회");
  const b = p.sessions[1].blocks[0].exercises;
  assert.deepEqual(b.map((e) => e.id), ["drill-stride-100m"]);
  assert.equal(b[0].dose, "100m × 2회");
  assert.match(p.note, /테이퍼/);
});

test("레이스 주 — 탄력 루틴 전체 해제 (세션 0 · released)", () => {
  const p = weekPlan({ weekIndex: 17, phase: "taper" });
  assert.equal(p.phase, "race");
  assert.equal(p.mode, "race_release");
  assert.equal(p.released, true);
  assert.equal(p.heldReason, "race_release");
  assert.equal(p.sessions.length, 0);
  assert.match(p.note, /레이스 주/);
  // 플래너 17주 플랜의 마지막 주
  const plan = makePlan();
  const last = ak.buildAnkleWeekPlan({
    weekIndex: 17,
    totalWeeks: 17,
    phase: plan.weeks[16].phase,
    days: weekDays(plan, 17),
    tier: "elite",
  });
  assert.equal(last.released, true);
});

test("근육·부상 상태 — recovering·sore 면 탄력 모드 미적용(세션 0) · fatigued 는 정상", () => {
  for (const cond of ["recovering", "sore"]) {
    const p = weekPlan({ muscleCondition: cond });
    assert.equal(p.mode, "held");
    assert.equal(p.released, true);
    assert.equal(p.heldReason, "muscle_condition");
    assert.equal(p.sessions.length, 0);
  }
  assert.equal(weekPlan({ muscleCondition: "fatigued" }).mode, "full");
  assert.equal(weekPlan({ muscleCondition: "good" }).sessions.length, 2);
  assert.equal(weekPlan({ muscleCondition: null }).sessions.length, 2);
});

test("회원이 표시한 아픈 부위 — 그날 calf / sore_all 이면 그날 세션만 보류, 다른 부위는 유지", () => {
  const p1 = weekPlan({ sorePartsByDate: { "2026-12-28": ["calf"] } });
  assert.equal(p1.sessions.length, 1);
  assert.equal(p1.sessions[0].weekday, "금");
  const p2 = weekPlan({ sorePartsByDate: { "2027-01-01": ["sore_all"] } });
  assert.equal(p2.sessions.length, 1);
  assert.equal(p2.sessions[0].weekday, "월");
  const p3 = weekPlan({ sorePartsByDate: { "2026-12-28": ["quad"], "2027-01-01": ["hamstring"] } });
  assert.equal(p3.sessions.length, 2);
});

/* ------------------------------------------------------------------ */
/*  5. 안전 레일 3단계 + deload 권고                                     */
/* ------------------------------------------------------------------ */

test("안전 레일 — 아침 발목 뻣뻣함·통증 3단계(초록/노랑/빨강) · 노랑은 다음 주 deload 권고, 빨강은 전체 휴식", () => {
  assert.deepEqual(ak.ANKLE_SAFETY_RAIL.map((r) => r.level), ["green", "yellow", "red"]);
  const y = ak.ankleSafetyRecommendation("yellow");
  assert.equal(y.deloadRecommended, true);
  assert.equal(y.nextWeek, "deload");
  assert.match(y.action, /플라이오·홉 중단/);
  assert.match(y.action, /deload/);
  assert.match(y.criteria, /3\/10 이하/);

  const r = ak.ankleSafetyRecommendation("red");
  assert.equal(r.deloadRecommended, true);
  assert.equal(r.nextWeek, "hold");
  assert.match(r.criteria, /3\/10 초과/);
  assert.match(r.action, /전체 휴식/);

  const g = ak.ankleSafetyRecommendation("green");
  assert.equal(g.deloadRecommended, false);
  assert.equal(g.nextWeek, "continue");
  // 입력 없음 → 초록(계획대로)
  assert.equal(ak.ankleSafetyRecommendation(null).level, "green");
  assert.equal(ak.ankleSafetyRecommendation(undefined).level, "green");
});

/* ------------------------------------------------------------------ */
/*  6. 기존 보강운동 라이브러리 ID 매핑 + 회원 화면 노하우 보호            */
/* ------------------------------------------------------------------ */

test("보강운동 라이브러리 ID 안전 매핑 — 매핑된 ID 는 99종 라이브러리에 실제로 존재해야 한다", () => {
  const libSrc = readSrc("lib/training-strength-library.ts");
  const libIds = new Set();
  for (const m of libSrc.matchAll(/^\s{4}id: "([a-z0-9-]+)",\n\s{4}name: "/gm)) libIds.add(m[1]);
  assert.ok(libIds.size >= 90, `라이브러리 ID ${libIds.size}종`);

  const mapped = new Set();
  const collect = (week) => {
    for (const s of week.sessions) for (const b of s.blocks) for (const ex of b.exercises) if (ex.libraryId) mapped.add(ex.libraryId);
  };
  for (const tier of ["general", "competitive", "elite"]) {
    for (const w of [1, 3, 5, 6, 9, 10, 16]) {
      collect(weekPlan({ tier, weekIndex: w, phase: w >= 16 ? "taper" : "hills" }));
    }
  }
  // 기본 비공개 15종(calf-raise-straight · pogo-hop)은 숨김 취지에 맞게 라이브러리 ID 를 참조하지 않는다
  const hiddenSrc = readSrc("lib/training-strength-library.ts");
  const hiddenBlock = /DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS = \[([\s\S]*?)\] as const;/.exec(hiddenSrc);
  assert.ok(hiddenBlock, "기본 비공개 목록 상수");
  const hiddenIds = new Set([...hiddenBlock[1].matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]));
  assert.ok(hiddenIds.has("calf-raise-straight") && hiddenIds.has("pogo-hop"));
  for (const id of mapped) {
    assert.ok(libIds.has(id), `라이브러리에 없는 ID: ${id}`);
    assert.equal(hiddenIds.has(id), false, `비공개 운동 ID 참조 금지: ${id}`);
  }
  assert.ok(mapped.has("calf-raise-bent"));
  assert.equal(mapped.size, 1, "공개 동작(calf-raise-bent) 1개만 매핑 — 나머지는 텍스트 루틴");

  // 새 영상/3D 를 만들지 않는다 — 컴포넌트가 영상·3D 모달을 참조하지 않는다
  const cardSrc = readSrc("components/ankle-stiffness-card.tsx");
  assert.doesNotMatch(cardSrc, /StrengthRoutineCard|strength-motion|strength-video|pose-guide/);
});

test("노하우 보호 — 회원 화면 문구(동작·세트·시간·큐)에 근거·논문·공식·비율이 없다", () => {
  const forbidden = [/et al/i, /Tsai/, /Kubo/, /Fouré|Foure/, /Van Hooren/, /Folland/, /Blagrove/, /MVC/, /RPE/, /g\/kg/, /kcal/, /%/, /논문/, /근거/, /180~300/, /주간 총/];
  for (const tier of ["general", "competitive", "elite"]) {
    for (let w = 1; w <= 17; w += 1) {
      const phase = w >= 17 ? "taper" : w === 16 ? "taper" : w >= 10 ? "vo2" : w >= 4 ? "hills" : "base";
      const p = weekPlan({ tier, weekIndex: w, phase });
      for (const s of p.sessions) {
        const texts = [s.badge, s.focus];
        for (const b of s.blocks) {
          texts.push(b.memberTitle);
          for (const ex of b.exercises) texts.push(ex.name, ex.dose, ex.cue);
        }
        for (const t of texts) {
          for (const re of forbidden) assert.doesNotMatch(t, re, `회원 문구 노출: "${t}" matches ${re}`);
        }
      }
    }
  }
  // 회원 1줄 안전 큐도 실행 문장만
  for (const re of forbidden) assert.doesNotMatch(ak.ANKLE_MEMBER_SAFETY_CUE, re);
  assert.match(ak.ANKLE_MEMBER_SAFETY_CUE, /등척성만/);
  // 근거 1줄은 총관리자 요약 쪽에만 있다
  assert.match(ak.ANKLE_EVIDENCE_LINE, /Tsai et al\.\(2024\)/);
});

/* ------------------------------------------------------------------ */
/*  7. 총관리자 /pace/planner 미리보기 요약                               */
/* ------------------------------------------------------------------ */

test("buildAnkleStiffnessSummary — 주간 배치(월·금 96h) · 3축(등척성/플라이오/드릴) · 단계·안전 기준·근거 1줄", () => {
  const plan = makePlan({ weightTier: "elite", weightKg: 67 });
  const sum = ak.buildAnkleStiffnessSummary({
    weeks: plan.weeks.map((w) => ({ index: w.index, phase: w.phase, days: w.days.map((d) => ({ date: d.date, kind: d.kind, isRace: d.isRace })) })),
    totalWeeks: plan.weeksCount,
    tier: "elite",
    muscleCondition: "good",
  });
  assert.equal(sum.tier, "elite");
  assert.match(sum.tierLabel, /엘리트/);
  assert.equal(sum.protocolLabel, "엘리트");
  assert.match(sum.scheduleLabel, /월 · 금/);
  assert.match(sum.scheduleLabel, /96시간 간격/);
  assert.match(sum.scheduleLabel, /최소 48시간/);

  assert.deepEqual(sum.axes.map((a) => a.id), ["isometric", "plyo", "drill"]);
  assert.match(sum.axes[0].title, /고부하 등척성 카프 홀드/);
  assert.match(sum.axes[0].detail, /비복근/);
  assert.match(sum.axes[0].detail, /가자미근/);
  assert.match(sum.axes[0].detail, /30~45초 × 4세트/);
  assert.match(sum.axes[1].title, /저접지 탄성 플라이오/);
  assert.match(sum.axes[1].detail, /로우 드롭 점프 \(15~30cm/);
  assert.match(sum.axes[1].detail, /최소 접지시간/);
  assert.match(sum.axes[2].title, /전방 회복 드릴/);
  assert.match(sum.axes[2].detail, /A-skip/);
  assert.match(sum.axes[2].detail, /스티프 앵클 바운드/);
  assert.ok(/언덕 전력|100m 스트라이드/.test(sum.axes[2].detail));

  assert.match(sum.phaseRail, /4주차 deload/);
  assert.match(sum.phaseRail, /테이퍼/);
  assert.match(sum.phaseRail, /레이스 주/);
  assert.match(sum.progressionNote, /도입 1~2주/);
  assert.match(sum.progressionNote, /9주\+/);
  assert.deepEqual(sum.safety.map((s) => s.level), ["green", "yellow", "red"]);
  assert.match(sum.safetyNote, /노랑/);
  assert.match(sum.evidence, /Tsai et al\.\(2024\)/);

  // 일반 건강 수준은 기본형 + 일반 문구
  const gen = ak.buildAnkleStiffnessSummary({
    weeks: plan.weeks.map((w) => ({ index: w.index, phase: w.phase, days: w.days })),
    totalWeeks: plan.weeksCount,
    tier: "general",
  });
  assert.equal(gen.protocolLabel, "초중급 기본형");
  assert.match(gen.axes[1].detail, /양발 포고 홉/);
});

/* ------------------------------------------------------------------ */
/*  8. plan_json.eliteStrengthMode round-trip (새 SQL 없음)              */
/* ------------------------------------------------------------------ */

test("buildTrainingPlan — eliteStrengthMode 는 입력값(기본 OFF)을 그대로 싣는다", () => {
  assert.equal(makePlan().eliteStrengthMode, false);
  assert.equal(makePlan({ eliteStrengthMode: true }).eliteStrengthMode, true);
});

test("normalizeAssignPlanPayload — eliteStrengthMode 는 「러닝 + 근력·보강운동」(includeStrength)일 때만 켜진다", () => {
  const plan = makePlan({ eliteStrengthMode: true });
  const on = ap.normalizeAssignPlanPayload({ planJson: plan, includeStrength: true, eliteStrengthMode: true });
  assert.equal(on.ok, true);
  assert.equal(on.value.includeStrength, true);
  assert.equal(on.value.eliteStrengthMode, true);
  assert.equal(on.value.planJson.strengthIncluded, true);
  assert.equal(on.value.planJson.eliteStrengthMode, true);

  // 러닝만이면 eliteStrengthMode 강제 OFF
  const off = ap.normalizeAssignPlanPayload({ planJson: makePlan({ eliteStrengthMode: true }), includeStrength: false, eliteStrengthMode: true });
  assert.equal(off.ok, true);
  assert.equal(off.value.includeStrength, false);
  assert.equal(off.value.eliteStrengthMode, false);
  assert.equal(off.value.planJson.eliteStrengthMode, false);

  // 모드 미지정(기존 배정 흐름) → OFF, planJson 에 남아 있던 true 도 무시
  const dflt = ap.normalizeAssignPlanPayload({ planJson: makePlan({ eliteStrengthMode: true }), includeStrength: true });
  assert.equal(dflt.ok, true);
  assert.equal(dflt.value.eliteStrengthMode, false);
  assert.equal(dflt.value.planJson.eliteStrengthMode, false);

  // planWrap 안에 들어 있는 eliteStrengthMode / 문자열 "true" 도 읽는다
  const wrapped = ap.normalizeAssignPlanPayload({ planJson: makePlan(), includeStrength: true, eliteStrengthMode: "true" });
  assert.equal(wrapped.value.eliteStrengthMode, true);
});

test("mergeEditedPlanJson — 수정 저장 시 eliteStrengthMode 보존/토글 · 러닝만이면 OFF · 기존 메타 유지", () => {
  const oldPlan = makePlan({ eliteStrengthMode: true });
  oldPlan.strengthIncluded = true;
  oldPlan.raceSetup = { version: 1, event: "full", mainName: "구 대회", mainDate: "2027-04-25", mainRaceId: null, subs: [], updatedAt: "2026-12-27T00:00:00.000Z", updatedBy: "admin" };
  const next = makePlan({ goalDistance: "half", duration: "3m" });

  // opts 없음 → 기존 root 값 유지
  const kept = ap.mergeEditedPlanJson(oldPlan, next, {});
  assert.equal(kept.eliteStrengthMode, true);
  assert.equal(kept.strengthIncluded, true);
  assert.equal(kept.raceSetup.mainName, "구 대회");

  // 명시 false → 끔
  const turnedOff = ap.mergeEditedPlanJson(oldPlan, next, { includeStrength: true, eliteStrengthMode: false });
  assert.equal(turnedOff.eliteStrengthMode, false);
  assert.equal(turnedOff.strengthIncluded, true);

  // 러닝만(includeStrength false) → eliteStrengthMode 항상 false
  const runningOnly = ap.mergeEditedPlanJson(oldPlan, next, { includeStrength: false, eliteStrengthMode: true });
  assert.equal(runningOnly.strengthIncluded, false);
  assert.equal(runningOnly.eliteStrengthMode, false);

  // 새 플랜에 eliteStrengthMode 가 없어도 opts 로 켤 수 있다
  const turnedOn = ap.mergeEditedPlanJson({ ...oldPlan, eliteStrengthMode: false }, next, { includeStrength: true, eliteStrengthMode: true });
  assert.equal(turnedOn.eliteStrengthMode, true);
});

test("readPlannerInputForEdit · buildAdminAssignedPlanDetail — PR #62 수정 폼 복원 round-trip", () => {
  const oldPlan = makePlan({ eliteStrengthMode: true });
  oldPlan.strengthIncluded = true;
  const input = ap.readPlannerInputForEdit(oldPlan, "2026-12-28");
  assert.ok(input);
  assert.equal(input.eliteStrengthMode, true);

  // 루트에만 있어도(과거 저장) 복원
  const rootOnly = { ...makePlan(), eliteStrengthMode: true };
  assert.equal(ap.readPlannerInputForEdit(rootOnly, "2026-12-28").eliteStrengthMode, true);
  // 없으면 기본 OFF
  assert.equal(ap.readPlannerInputForEdit(makePlan(), "2026-12-28").eliteStrengthMode, false);

  const row = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    member_id: "11111111-1111-4111-8111-111111111111",
    assigned_by: null,
    title: "풀 마라톤 3:30:00 (17주)",
    goal_event: "full",
    goal_time_sec: 3 * 3600 + 30 * 60,
    weeks: 17,
    start_date: oldPlan.weeks[0].startDate,
    race_date: oldPlan.weeks[oldPlan.weeks.length - 1].endDate,
    plan_json: oldPlan,
    completed_dates: [],
    status: "active",
    delivery_mode: "weekly",
    released_until_week: 1,
    created_at: "2026-12-27T00:00:00.000Z",
    updated_at: "2026-12-27T00:00:00.000Z",
  };
  const detail = ap.buildAdminAssignedPlanDetail(row, { memberName: "테스트회원", memberCrews: [] }, "2026-12-28");
  assert.equal(detail.strengthIncluded, true);
  assert.equal(detail.eliteStrengthMode, true);

  // 러닝만 플랜에 eliteStrengthMode 가 남아 있어도 복원값은 OFF
  const runningRow = { ...row, plan_json: { ...oldPlan, strengthIncluded: false, eliteStrengthMode: true } };
  assert.equal(ap.buildAdminAssignedPlanDetail(runningRow, { memberName: "테스트회원", memberCrews: [] }, "2026-12-28").eliteStrengthMode, false);
});

test("buildMemberAssignedPlan — 🔒 보강운동 블라인드: 일반 회원 응답은 항상 eliteStrengthMode=false · 관리자(isAdmin)만 원본 유지", () => {
  const basePlan = makePlan({ eliteStrengthMode: true });
  basePlan.strengthIncluded = true;
  const row = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    member_id: "11111111-1111-4111-8111-111111111111",
    assigned_by: null,
    title: "풀 마라톤 3:30:00 (17주)",
    goal_event: "full",
    goal_time_sec: 3 * 3600 + 30 * 60,
    weeks: 17,
    start_date: basePlan.weeks[0].startDate,
    race_date: basePlan.weeks[basePlan.weeks.length - 1].endDate,
    plan_json: basePlan,
    completed_dates: [],
    status: "active",
    delivery_mode: "full",
    released_until_week: 17,
    created_at: "2026-12-27T00:00:00.000Z",
    updated_at: "2026-12-27T00:00:00.000Z",
  };
  const openOpts = { reviews: [], nowMs: Date.UTC(2028, 0, 1) };

  // 일반 회원 — strengthIncluded=true · eliteStrengthMode=true 여도 응답에서 보강운동 데이터를 전부 벗긴다
  const on = ap.buildMemberAssignedPlan(row, "2026-12-28", openOpts);
  assert.equal(on.strengthIncluded, false);
  assert.equal(on.eliteStrengthMode, false);
  assert.equal(on.plan.eliteStrengthMode, false);
  assert.equal(on.plan.strengthIncluded, false);
  assert.equal(on.plan.weeks.every((w) => w.days.every((d) => d.strength == null)), true);
  assert.equal(on.plan.principles.some((p) => p.id === "strength"), false, "근력 원칙도 숨김");

  // 관리자(isAdmin) — 저장된 원본 그대로(보강운동 포함 · ⚡ 모드 유지)
  const adminOn = ap.buildMemberAssignedPlan(row, "2026-12-28", { ...openOpts, isAdmin: true });
  assert.equal(adminOn.strengthIncluded, true);
  assert.equal(adminOn.eliteStrengthMode, true);
  assert.equal(adminOn.plan.eliteStrengthMode, true);
  assert.equal(adminOn.plan.weeks.some((w) => w.days.some((d) => Boolean(d.strength))), true);

  // 러닝만(strengthIncluded=false) — 관리자에게도 eliteStrengthMode 는 벗겨진다
  const running = ap.buildMemberAssignedPlan(
    { ...row, plan_json: { ...basePlan, strengthIncluded: false, eliteStrengthMode: true } },
    "2026-12-28",
    { ...openOpts, isAdmin: true },
  );
  assert.equal(running.strengthIncluded, false);
  assert.equal(running.eliteStrengthMode, false);
});

test("연동 — 실제 17주 플랜에서 오늘(월) 세션이 잡히고, 대회 설정으로 다시 짜도 eliteStrengthMode 가 유지된다", () => {
  const plan = makePlan({ eliteStrengthMode: true, weightTier: "competitive" });
  plan.strengthIncluded = true;
  const week5 = plan.weeks[4];
  assert.equal(week5.phase, "hills");
  const days = week5.days.map((d) => ({ date: d.date, kind: d.kind, isRace: d.isRace }));
  const monday = days[0];
  assert.equal(monday.kind, "easy");
  const { week, session } = ak.ankleRoutineForDate({
    weekIndex: 5,
    totalWeeks: plan.weeksCount,
    phase: week5.phase,
    days,
    tier: plan.weight.tier,
    date: monday.date,
  });
  assert.equal(week.mode, "full");
  assert.ok(session);
  assert.equal(session.code, "A");
  assert.equal(session.date, monday.date);
  assert.deepEqual(session.blocks.map((b) => b.id), ["isometric", "plyo", "drill"]);

  // race-setup 파일이 plan_json 루트의 eliteStrengthMode 를 보존하는지 (소스 검증)
  const setupSrc = readSrc("lib/training-plan-race-setup.ts");
  assert.match(setupSrc, /rebuilt\.eliteStrengthMode = plan\.eliteStrengthMode/);
});

/* ------------------------------------------------------------------ */
/*  9. 화면 소스 계약 — 총관리자 /pace/planner 토글·요약 / 회원 /my-plan / 프리뷰  */
/* ------------------------------------------------------------------ */

test("총관리자 플래너 토글 — 기본 OFF 체크박스(⚡ 엘리트 탄력·발목 강성 모드) · competitive/elite 안내 강조 · 「러닝 + 근력·보강운동」에서만 적용", () => {
  const form = readSrc("components/training-planner/planner-form.tsx");
  assert.match(form, /planner-elite-strength-mode-checkbox/);
  assert.match(form, /⚡ 엘리트 탄력·발목 강성 모드/);
  assert.match(form, /checked=\{draft\.eliteStrengthMode === true\}/);
  assert.match(form, /onPatch\(\{ eliteStrengthMode: e\.target\.checked \}\)/);
  assert.match(form, /weightTier === 'general'/);
  assert.match(form, /기록형·엘리트 권장/);

  // makeDefaultInput 에 eliteStrengthMode 가 없다 = 기본 OFF
  const app = readSrc("components/training-planner/training-planner-app.tsx");
  const defIdx = app.indexOf("function makeDefaultInput");
  const defBlock = app.slice(defIdx, defIdx + 700);
  assert.doesNotMatch(defBlock, /eliteStrengthMode/);
  // 총관리자 플래너에서만 요약 카드 표시 prop
  assert.match(app, /<PlannerOverview plan=\{plan\} showEliteNutrition showEliteStrength \/>/);
  // 수정 저장(PATCH)에 eliteStrengthMode 포함 — PR #62 편집 복원 round-trip
  assert.match(app, /eliteStrengthMode: editing\.includeStrength && draft\.eliteStrengthMode === true/);
  assert.match(app, /plan-edit-elite-strength-mode/);
  // 편집 배너는 「러닝 + 근력·보강운동」일 때만 체크박스를 보여 준다
  assert.match(app, /\{editing\.includeStrength \? \([\s\S]{0,400}plan-edit-elite-strength-checkbox/);
});

test("총관리자 요약 카드 — showEliteStrength && eliteStrengthMode 일 때만 planner-ankle-summary 렌더 (회원 가이드 탭 미노출)", () => {
  const ov = readSrc("components/training-planner/planner-overview.tsx");
  assert.match(ov, /showEliteStrength && plan\.eliteStrengthMode === true/);
  assert.match(ov, /planner-ankle-summary/);
  assert.match(ov, /planner-ankle-schedule/);
  assert.match(ov, /planner-ankle-axes/);
  assert.match(ov, /planner-ankle-safety/);
  assert.match(ov, /planner-ankle-evidence/);
  assert.match(ov, /buildAnkleStiffnessSummary\(/);
  // 회원 가이드 탭(my-plan-view)은 showEliteStrength 를 넘기지 않는다
  const mv = readSrc("components/my-plan-view.tsx");
  const guideIdx = mv.indexOf('data-testid="my-plan-guide"');
  const guideBlock = mv.slice(guideIdx, guideIdx + 900);
  assert.match(guideBlock, /<PlannerOverview/);
  assert.doesNotMatch(guideBlock, /showEliteStrength/);
  assert.doesNotMatch(guideBlock, /showEliteNutrition/);
});

test("배정 모달 — 「러닝 + 근력·보강운동」 선택 시에만 ⚡ 모드 체크박스 · POST body 에 eliteStrengthMode 포함 · 기본 OFF", () => {
  const modal = readSrc("components/training-planner/planner-assign-modal.tsx");
  assert.match(modal, /assign-elite-strength-checkbox/);
  assert.match(modal, /assign-elite-strength-mode/);
  assert.match(modal, /useState\(plan\.eliteStrengthMode === true\)/);
  assert.match(modal, /\{includeStrength \? \(/);
  assert.match(modal, /eliteStrengthMode: eliteOn/);
  assert.match(modal, /const eliteOn = includeStrength && eliteStrengthMode/);
  // POST 라우트가 eliteStrengthMode 를 정규화해 응답에 돌려준다
  const route = readSrc("app/api/admin/training-plans/route.ts");
  assert.match(route, /eliteStrengthMode: eliteRaw/);
  assert.match(route, /eliteStrengthMode: normalized\.value\.eliteStrengthMode/);
  const idRoute = readSrc("app/api/admin/training-plans/[id]/route.ts");
  assert.match(idRoute, /eliteStrengthMode: result\.eliteStrengthMode/);
});

test("회원 /my-plan — 🔒 보강운동 블라인드: 관리자(isAdmin)이고 strengthIncluded===true && eliteStrengthMode===true 일 때만 카드", () => {
  const mv = readSrc("components/my-plan-view.tsx");
  assert.match(
    mv,
    /const showAnkleRoutine =\s*isAdmin &&\s*plan\.strengthIncluded === true &&\s*\(plan\.eliteStrengthMode === true \|\| plan\.plan\.eliteStrengthMode === true\)/,
  );
  assert.match(mv, /const showStrength = isAdmin;/);
  assert.match(mv, /import \{ AnkleStiffnessCard \} from "@\/components\/ankle-stiffness-card"/);
  assert.match(mv, /if \(!showAnkleRoutine\) return map;/);
  assert.match(mv, /if \(!showAnkleRoutine\) return null;/);
  assert.match(mv, /buildAnkleWeekPlan\(\{/);
  assert.match(mv, /todayAnkleSession \? \(/);
  assert.match(mv, /<AnkleStiffnessCard session=\{todayAnkleSession\} testIdPrefix="my-plan-today-ankle-routine" \/>/);
  assert.match(mv, /card\.ankleSession \? \(/);
  assert.match(mv, /my-plan-sheet-ankle-routine/);
  // showStrength(관리자 검수 포함) 와 별개로 회원 발목 루틴은 strengthIncluded 엄격 검사
  const card = readSrc("components/ankle-stiffness-card.tsx");
  assert.match(card, /⚡ 발목 탄성 · 짧은 접지 루틴/);
  assert.match(card, /session\.blocks\.map/);
  assert.match(card, /ex\.name/);
  assert.match(card, /ex\.dose/);
  assert.match(card, /ex\.cue/);
  assert.match(card, /ANKLE_MEMBER_SAFETY_CUE/);
  // 회원 카드에 adminName·evidence 미노출
  assert.doesNotMatch(card, /adminName/);
  assert.doesNotMatch(card, /evidence|EVIDENCE|libraryId/);
});

test("프리뷰 /my-plan/preview — ?ankle=1 로 eliteStrengthMode 재현(러닝만이면 무시) · &week= 로 주차 이동", () => {
  const page = readSrc("app/(vdot)/my-plan/preview/page.tsx");
  assert.match(page, /plan\.eliteStrengthMode = ankleOn && !strengthOff;/);
  assert.match(page, /sp\.ankle === "1"/);
  assert.match(page, /ankleWeek/);
  assert.match(page, /addDaysKey\(PREVIEW_TODAY, -\(weekShift - 1\) \* 7\)/);
});
