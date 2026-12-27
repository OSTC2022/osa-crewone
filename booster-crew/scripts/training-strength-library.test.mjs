/**
 * 크루원 「근력·보강 라이브러리」 단위 테스트
 *   실행: node --test scripts/training-strength-library.test.mjs   (booster-crew 폴더에서)
 *
 *  · 라이브러리 24~28종 · 중복 ID 0 · 필수 필드·frames(2~3컷)·targetMuscleLabel·imageUrl 누락 0
 *  · 모든 프레임 이미지가 public/images/exercises/ 에 실제 존재(HTTP 200 대상)
 *  · 쉬운 말 원칙(헬스장 전문 용어 금지) · 프레임별 loadLevel(low|peak|hold)
 *  · 단계별 프로그레션(기반 → 빌드 → 피크: 세트×횟수 볼륨 비감소) · 카테고리 균형
 *  · 컨디션 자동 완화: pain(고부하·점프 제외) / tired·수행률<70%(세트 -1) / 테이퍼(가동성·코어 위주, 증량 없음)
 *  · 관리자 커스텀 strength_plan 덮어쓰기(추가·수정·제외) 반영
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync, statSync } from "node:fs";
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

const sl = await import("../lib/training-strength-library.ts");
const tp = await import("../lib/training-planner.ts");

function makePlan(startDate = "2026-12-28", duration = "4m") {
  return tp.buildTrainingPlan({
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
    weightKg: 72,
    strengthLevel: 3,
    muscleCondition: "good",
    age: null,
    bodyFatPct: null,
    maxHr: null,
    duration,
    startDate,
  });
}

function volume(spec) {
  const n = parseInt(String(spec.reps).replace(/[^0-9]/g, ""), 10);
  return (Number.isFinite(n) ? n : 0) * spec.sets;
}

/* ------------------------------------------------------------------ */
/*  라이브러리 구조 · 품질                                              */
/* ------------------------------------------------------------------ */

test("라이브러리 24~28종 · 중복 ID 0 · 카테고리 균형", () => {
  const list = sl.STRENGTH_EXERCISES;
  assert.ok(list.length >= 24 && list.length <= 28, `총 ${list.length}종`);
  const ids = list.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, "중복 ID 없음");
  const counts = {};
  for (const ex of list) counts[ex.category] = (counts[ex.category] ?? 0) + 1;
  assert.ok((counts.lower ?? 0) >= 6, "하체 6종 이상");
  assert.ok((counts.ankle ?? 0) >= 5, "발목·종아리 5종 이상");
  assert.ok((counts.core ?? 0) >= 5, "코어 5종 이상");
  assert.ok((counts.warmup ?? 0) >= 4, "워밍업 4종 이상");
  assert.ok((counts.stretch ?? 0) >= 5, "스트레칭·회복 5종 이상");
});

test("모든 운동 필수 필드 · 3컷(2~3) 스톱모션 프레임 · 빨간 부하 근육 메타 누락 0", () => {
  const requiredCategories = new Set(sl.STRENGTH_CATEGORIES);
  for (const ex of sl.STRENGTH_EXERCISES) {
    const tag = `[${ex.id}]`;
    assert.ok(ex.name && ex.name.trim().length >= 2, `${tag} name`);
    assert.ok(ex.shortName && ex.shortName.trim().length >= 2, `${tag} shortName`);
    assert.ok(requiredCategories.has(ex.category), `${tag} category`);
    assert.ok(ex.bodyPart && ex.bodyPart.trim(), `${tag} bodyPart`);
    assert.ok(ex.targetMuscleLabel && ex.targetMuscleLabel.trim(), `${tag} targetMuscleLabel`);
    assert.ok(ex.equipment && ex.equipment.trim(), `${tag} equipment`);
    assert.ok([1, 2, 3].includes(ex.difficulty), `${tag} difficulty`);
    assert.ok(Array.isArray(ex.howTo) && ex.howTo.length >= 3, `${tag} howTo 3단계`);
    assert.ok(ex.howTo.every((s) => typeof s === "string" && s.trim().length > 5), `${tag} howTo 내용`);
    assert.ok(ex.checkpoint && ex.checkpoint.length > 5, `${tag} checkpoint`);
    assert.ok(ex.mistake && ex.mistake.length > 5, `${tag} mistake`);
    assert.ok(ex.homeAlternative && ex.homeAlternative.length > 5, `${tag} homeAlternative`);
    assert.ok(ex.imageUrl && ex.imageUrl.startsWith("/images/exercises/"), `${tag} imageUrl`);
    assert.equal(ex.imageUrl, ex.frames[0].imageUrl, `${tag} 대표 컷 = 첫 프레임`);
    assert.equal(typeof ex.highLoad, "boolean");
    assert.equal(typeof ex.jump, "boolean");
    assert.ok(["before", "after", "any"].includes(ex.timing), `${tag} timing`);

    assert.ok(Array.isArray(ex.frames) && ex.frames.length >= 2 && ex.frames.length <= 3, `${tag} frames 2~3컷`);
    const seenUrls = new Set();
    ex.frames.forEach((f, i) => {
      assert.ok(f.label.startsWith(`${i + 1}. `), `${tag} frame label 순번`);
      assert.ok(f.caption && f.caption.length >= 6, `${tag} frame caption`);
      assert.ok(["low", "peak", "hold"].includes(f.loadLevel), `${tag} frame loadLevel`);
      assert.equal(f.imageUrl, `/images/exercises/${ex.id}-${i + 1}.webp`, `${tag} frame imageUrl`);
      assert.equal(seenUrls.has(f.imageUrl), false, `${tag} 같은 그림 반복 금지`);
      seenUrls.add(f.imageUrl);
      // 실제 정적 파일 존재 + 용량 확인 (깨짐 0)
      const abs = path.join(root, "public", f.imageUrl);
      assert.ok(existsSync(abs), `${tag} 이미지 파일 존재: ${f.imageUrl}`);
      assert.ok(statSync(abs).size > 3000, `${tag} 이미지 용량: ${f.imageUrl}`);
    });
    for (const phase of sl.STRENGTH_PHASE_GROUPS) {
      const spec = ex.specs[phase];
      assert.ok(spec && spec.sets >= 1 && spec.sets <= 10, `${tag} ${phase} sets`);
      assert.ok(spec.reps && spec.reps.trim(), `${tag} ${phase} reps`);
      assert.ok(spec.restSec >= 0 && spec.restSec <= 300, `${tag} ${phase} restSec`);
    }
  }
  // 모든 프레임 URL 중복 없음
  const allUrls = sl.allStrengthFrameUrls();
  assert.equal(new Set(allUrls).size, allUrls.length);
});

test("쉬운 말 원칙 — 헬스장 전문 용어(RDL/RPE/중둔근/대퇴사두근…) 단독 표기 0", () => {
  for (const ex of sl.STRENGTH_EXERCISES) {
    const text = [
      ex.name,
      ex.shortName,
      ex.bodyPart,
      ex.targetMuscleLabel,
      ex.equipment,
      ...ex.howTo,
      ex.checkpoint,
      ex.mistake,
      ex.homeAlternative,
      ...ex.frames.map((f) => f.caption),
    ].join(" ");
    const jargon = sl.findJargonTerms(text);
    assert.deepEqual(jargon, [], `[${ex.id}] 어려운 용어: ${jargon.join(", ")}`);
    assert.equal(/[A-Za-z]{3,}/.test(ex.targetMuscleLabel), false, `[${ex.id}] targetMuscleLabel 은 쉬운 한글만`);
  }
});

/* ------------------------------------------------------------------ */
/*  단계별 프로그레션                                                   */
/* ------------------------------------------------------------------ */

test("단계별 프로그레션 — 기반 ≤ 빌드 ≤ 피크 (세트×횟수 볼륨 비감소, 하체·발목·코어)", () => {
  let strictBumps = 0;
  for (const ex of sl.STRENGTH_EXERCISES) {
    if (!["lower", "ankle", "core"].includes(ex.category)) continue;
    if (ex.id === "pogo-hop") {
      // 고급 플라이오 — 피크에서만 강해짐
      assert.ok(volume(ex.specs.peak) >= volume(ex.specs.build));
      continue;
    }
    const b = volume(ex.specs.base);
    const u = volume(ex.specs.build);
    const p = volume(ex.specs.peak);
    assert.ok(b <= u, `[${ex.id}] base ${b} ≤ build ${u}`);
    assert.ok(u <= p, `[${ex.id}] build ${u} ≤ peak ${p}`);
    if (u > b || p > u) strictBumps += 1;
  }
  assert.ok(strictBumps >= 12, "대부분 운동이 단계별로 실제 올라간다");

  // 워밍업·스트레칭은 전 단계 동일(피로 유발하지 않음)
  for (const ex of sl.STRENGTH_EXERCISES.filter((e) => ["warmup", "stretch"].includes(e.category))) {
    assert.deepEqual(ex.specs.base, ex.specs.peak, `[${ex.id}] 워밍업·스트레칭은 고정`);
  }
});

test("phase → 근력 주기화 매핑 (base → 기반 / hills·endurance → 빌드 / vo2·specific → 피크 / taper → 테이퍼)", () => {
  assert.equal(sl.phaseGroupForPhase("base"), "base");
  assert.equal(sl.phaseGroupForPhase("hills"), "build");
  assert.equal(sl.phaseGroupForPhase("endurance"), "build");
  assert.equal(sl.phaseGroupForPhase("vo2"), "peak");
  assert.equal(sl.phaseGroupForPhase("specific"), "peak");
  assert.equal(sl.phaseGroupForPhase("taper"), "taper");
  assert.equal(sl.phaseGroupForPhase(undefined), "base");
});

/* ------------------------------------------------------------------ */
/*  루틴 해석 · 컨디션 자동 완화                                         */
/* ------------------------------------------------------------------ */

function findDays(plan) {
  const strengthDay = plan.weeks.flatMap((w) => w.days.map((d) => ({ week: w, day: d }))).find(({ day }) => day.strength && !day.isRace);
  const runningDay = plan.weeks.flatMap((w) => w.days.map((d) => ({ week: w, day: d }))).find(({ day }) => day.kind !== "rest" && !day.isRace && !day.strength);
  const restDay = plan.weeks.flatMap((w) => w.days.map((d) => ({ week: w, day: d }))).find(({ day }) => day.kind === "rest" && !day.strength);
  const raceDay = plan.weeks.flatMap((w) => w.days.map((d) => ({ week: w, day: d }))).find(({ day }) => day.isRace);
  const taperWeek = plan.weeks.find((w) => w.phase === "taper" && w.days.some((d) => d.strength));
  return { strengthDay, runningDay, restDay, raceDay, taperWeek };
}

test("buildStrengthRoutine — 근력 배정일 메인 루틴 · 러닝일 워밍업/스트레칭 · 휴식·레이스는 없음", () => {
  const plan = makePlan("2026-12-28", "4m");
  const { strengthDay, runningDay, restDay, raceDay } = findDays(plan);
  assert.ok(strengthDay && runningDay && restDay && raceDay, "표본 날짜가 모두 있어야 함");

  const main = sl.buildStrengthRoutine({ week: strengthDay.week, day: strengthDay.day });
  assert.ok(main);
  assert.equal(main.kind, "main");
  assert.equal(main.adjustedKind, "normal");
  assert.ok(main.exercises.length >= 4);
  assert.equal(main.dayDate, strengthDay.day.date);
  assert.ok(main.totalMin >= 10);
  for (const ex of main.exercises) {
    assert.ok(ex.frames.length >= 2, `${ex.shortName} frames`);
    assert.equal(ex.isCustom, false);
    assert.ok(ex.imageUrl && ex.imageUrl.startsWith("/images/exercises/"));
    assert.ok(ex.loadBadgeLabel.includes("힘 들어가는 곳"));
    assert.ok(ex.sets >= 1 && ex.reps && ex.restSec >= 0);
  }

  const warm = sl.buildStrengthRoutine({ week: runningDay.week, day: runningDay.day });
  assert.ok(warm);
  assert.equal(warm.kind, "warmup_cooldown");
  assert.ok(warm.title.includes("워밍업"));
  assert.ok(warm.exercises.some((e) => e.timing === "before"));
  assert.ok(warm.exercises.some((e) => e.timing === "after"));

  assert.equal(sl.buildStrengthRoutine({ week: restDay.week, day: restDay.day }), null);
  assert.equal(sl.buildStrengthRoutine({ week: raceDay.week, day: raceDay.day }), null);
});

test("컨디션 pain → 고부하·점프 제외, 가벼운 스트레칭·회복 호흡으로 자동 완화", () => {
  const plan = makePlan("2026-12-28", "4m");
  const { strengthDay, runningDay } = findDays(plan);
  for (const target of [strengthDay, runningDay]) {
    const routine = sl.buildStrengthRoutine({ week: target.week, day: target.day, condition: "pain" });
    assert.ok(routine);
    assert.equal(routine.adjustedKind, "pain_recovery");
    assert.ok(routine.adjustedLabel && routine.adjustedLabel.includes("통증"));
    assert.ok(routine.exercises.length >= 2);
    assert.ok(routine.exercises.every((e) => e.category === "stretch"), "스트레칭·회복만");
    for (const ex of routine.exercises) {
      const lib = sl.getStrengthExerciseById(ex.exerciseId);
      assert.ok(lib);
      assert.equal(lib.highLoad, false, `${lib.id} 고부하 제외`);
      assert.equal(lib.jump, false, `${lib.id} 점프 제외`);
    }
  }
});

test("컨디션 tired 또는 수행률 < 70% → 세트 수 -1 완화 (기본 루틴 대비)", () => {
  const plan = makePlan("2026-12-28", "4m");
  const { strengthDay } = findDays(plan);
  const base = sl.buildStrengthRoutine({ week: strengthDay.week, day: strengthDay.day, condition: "good", completionRate: 0.95 });
  const tired = sl.buildStrengthRoutine({ week: strengthDay.week, day: strengthDay.day, condition: "tired", completionRate: 0.95 });
  const lowRate = sl.buildStrengthRoutine({ week: strengthDay.week, day: strengthDay.day, condition: "normal", completionRate: 0.5 });
  assert.ok(base && tired && lowRate);
  assert.equal(base.adjustedKind, "normal");
  assert.equal(tired.adjustedKind, "tired_reduced");
  assert.equal(lowRate.adjustedKind, "tired_reduced");
  assert.ok(tired.adjustedLabel.includes("세트"));
  for (let i = 0; i < base.exercises.length; i += 1) {
    assert.equal(tired.exercises[i].exerciseId, base.exercises[i].exerciseId);
    assert.equal(tired.exercises[i].sets, Math.max(1, base.exercises[i].sets - 1));
    assert.equal(lowRate.exercises[i].sets, Math.max(1, base.exercises[i].sets - 1));
  }
  assert.ok(tired.totalMin <= base.totalMin);
  // 70% 이상이면 완화하지 않는다
  const okRate = sl.buildStrengthRoutine({ week: strengthDay.week, day: strengthDay.day, condition: "normal", completionRate: 0.7 });
  assert.equal(okRate.adjustedKind, "normal");
});

test("테이퍼 주간 → 하체 고강도 제외, 가동성·코어·스트레칭 위주 (증량 없음)", () => {
  const plan = makePlan("2026-12-28", "4m");
  const { taperWeek } = findDays(plan);
  assert.ok(taperWeek, "테이퍼 주차 exists");
  const dayWithStrength = taperWeek.days.find((d) => d.strength) ?? taperWeek.days.find((d) => d.kind !== "rest" && !d.isRace);
  const routine = sl.buildStrengthRoutine({ week: taperWeek, day: dayWithStrength });
  assert.ok(routine);
  assert.equal(routine.phaseGroup, "taper");
  assert.equal(routine.adjustedKind, "taper_light");
  assert.ok(routine.title.includes("테이퍼"));
  for (const ex of routine.exercises) {
    const lib = sl.getStrengthExerciseById(ex.exerciseId);
    assert.ok(lib);
    assert.equal(lib.highLoad, false, `${lib.id} 는 테이퍼에서 제외`);
    assert.equal(lib.jump, false);
  }
  // 테이퍼 메인 템플릿에 하체 고부하(스쿼트·런지·월싯 등)가 없다
  const taperIds = sl.MAIN_STRENGTH_TEMPLATES.taper.exerciseIds;
  assert.ok(!taperIds.includes("wall-sit"));
  assert.ok(!taperIds.includes("bulgarian-split-squat"));
  assert.ok(!taperIds.includes("pogo-hop"));
  // 기본 근력 목록도 테이퍼에선 가볍다
  const defaults = sl.defaultStrengthPlanForDay({ phase: "taper", index: 1 }, { kind: "easy", isRace: false, strength: "x" });
  assert.ok(defaults.length >= 3);
  assert.ok(defaults.every((it) => {
    const lib = sl.getStrengthExerciseById(it.exerciseId);
    return lib && !lib.highLoad && !lib.jump;
  }));
});

test("관리자 커스텀 strength_plan — 추가·수정·제외가 그대로 반영, [] 이면 보강 없음", () => {
  const plan = makePlan("2026-12-28", "4m");
  const { strengthDay, restDay } = findDays(plan);
  const customPlan = [
    {
      exerciseId: "step-down",
      name: "스텝다운 (계단 한 발 내려가기)",
      category: "lower",
      bodyPart: "허벅지 · 엉덩이",
      targetMuscleLabel: "앞허벅지 · 엉덩이 옆쪽",
      sets: 4,
      reps: "12회(좌우)",
      restSec: 30,
      tip: "오늘은 천천히 3초로!",
    },
    {
      exerciseId: null,
      name: "계단 오르내리기 30초",
      category: "lower",
      bodyPart: "허벅지 · 심폐",
      targetMuscleLabel: "허벅지 · 심폐",
      sets: 3,
      reps: "30초",
      restSec: 45,
      tip: "무릎에 통증 오면 바로 멈추기",
    },
  ];
  const overridden = sl.buildStrengthRoutine({
    week: strengthDay.week,
    day: { ...strengthDay.day, strength_plan: customPlan },
    condition: "pain", // 코치가 직접 발행한 목록은 그대로 사용
    completionRate: 0.1,
  });
  assert.ok(overridden);
  assert.equal(overridden.kind, "custom");
  assert.equal(overridden.isCustom, true);
  assert.equal(overridden.exercises.length, 2);
  assert.equal(overridden.exercises[0].sets, 4);
  assert.equal(overridden.exercises[0].tip, "오늘은 천천히 3초로!");
  assert.equal(overridden.exercises[0].frames.length, 3);
  assert.equal(overridden.exercises[1].isCustom, true);
  assert.equal(overridden.exercises[1].frames.length, 0);
  assert.equal(overridden.exercises[1].imageUrl, null);
  assert.equal(overridden.exercises[1].checkpoint.length > 5, true);

  // 코치가 전부 제외([]) → 카드 없음 (휴식일이어도)
  assert.equal(
    sl.buildStrengthRoutine({ week: restDay.week, day: { ...restDay.day, strength_plan: [] } }),
    null,
  );
  // 휴식일이어도 코치가 운동을 넣으면 카드가 보인다
  const addedToRest = sl.buildStrengthRoutine({
    week: restDay.week,
    day: { ...restDay.day, strength_plan: [customPlan[1]] },
  });
  assert.ok(addedToRest);
  assert.equal(addedToRest.exercises.length, 1);

  // 잘못된 항목은 정규화에서 걸러진다
  assert.deepEqual(sl.normalizeStrengthPlan([{ name: "" }, { foo: 1 }, customPlan[1]]).length, 1);
  assert.equal(sl.normalizeStrengthPlan(undefined), null);
  assert.equal(sl.normalizeStrengthPlan("not json"), null);
});

test("검색 · 기본 목록 — 카테고리 필터와 키워드, 단계별 기본 스펙", () => {
  const all = sl.searchStrengthExercises("", "all");
  assert.equal(all.length, sl.STRENGTH_EXERCISES.length);
  const lower = sl.searchStrengthExercises("", "lower");
  assert.ok(lower.length >= 6 && lower.every((e) => e.category === "lower"));
  const found = sl.searchStrengthExercises("스텝다운", "all");
  assert.ok(found.some((e) => e.id === "step-down"));
  const byBody = sl.searchStrengthExercises("종아리", "ankle");
  assert.ok(byBody.length >= 2);
  assert.equal(sl.searchStrengthExercises("아무것도없는검색어xyz", "all").length, 0);

  assert.equal(sl.getStrengthExerciseById("step-down").id, "step-down");
  assert.equal(sl.getStrengthExerciseById("nope"), null);

  // 기반 → 피크로 갈수록 기본 세트/횟수가 올라간다 (스텝다운)
  const baseItem = sl.makeDefaultItem("step-down", "base");
  const peakItem = sl.makeDefaultItem("step-down", "peak");
  assert.ok(volume(peakItem) >= volume(baseItem));

  // 러닝일 기본 워밍업·스트레칭 목록
  const runDefault = sl.defaultStrengthPlanForDay({ phase: "endurance", index: 5 }, { kind: "easy", isRace: false, strength: null });
  assert.ok(runDefault.length >= 4);
  assert.ok(runDefault.some((it) => it.exerciseId === "leg-swing"));
  assert.ok(runDefault.some((it) => it.exerciseId === "hamstring-stretch"));
  // 레이스 데이는 기본 목록 없음
  assert.deepEqual(sl.defaultStrengthPlanForDay({ phase: "taper", index: 17 }, { kind: "race", isRace: true, strength: null }), []);
});
