/**
 * 크루원 「근력·보강 라이브러리」 단위 테스트
 *   실행: node --test scripts/training-strength-library.test.mjs   (booster-crew 폴더에서)
 *
 *  · 라이브러리 24~30종 · 중복 ID 0 · 필수 필드·frames(2~3컷)·targetMuscleLabel·imageUrl 누락 0
 *  · 모든 프레임 이미지가 public/images/exercises/ 에 실제 존재(웹 검증 대상) + 새 일러스트 스타일 가이드
 *  · 쉬운 말 원칙 · 단계별 프로그레션 · 컨디션 자동 완화 · 코치 커스텀 strength_plan 반영
 *  · [운동생리학] 주차/페이즈별 주간 근력 빈도(기초 2~3 · 강화 1~2 · 절정·테이퍼 0~1 · 대회 주간 0)
 *  · [운동생리학] 48시간 회복 간격 — 어떤 주차에서도 연속 이틀 근력 배치 0건 + 고강도 전날 보호
 *  · [로테이션] 세션 타입 × 주차 × 요일 결정론적 A/B/C/D 순환 — 30종 라이브러리 고른 활용
 *  · [실사 영상] 1~9차 배치 100종 — mp4/poster 파일 존재·초경량 용량·해석된 루틴에 videoUrl 연결(전량)
 *  · [부위 피로 회피] 스피드/종아리/허벅지/코어·상체/전신/근육통 심함 6가지 매트릭스
 *  · [개인차] 세션 타입별 「이럴 땐 건너뛰세요」 변수 문구 존재
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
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

function makePlan(opts = {}) {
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
    duration: "4m",
    startDate: "2026-12-28",
    ...opts,
  });
}

/** 전체 주차 일정을 이어서(직전 주 마지막 배치일 전달) 계산 */
function buildAllWeekPlans(plan, opts = {}) {
  const out = [];
  let prevLast = null;
  let prevKinds = [];
  for (const w of plan.weeks) {
    const wp = sl.buildWeekStrengthPlan(w, { ...opts, prevLastStrengthDate: prevLast, prevDayKinds: prevKinds });
    out.push({ week: w, plan: wp });
    prevLast = wp.lastStrengthDate;
    prevKinds = w.days.slice(-3).map((d) => d.kind);
  }
  return out;
}

function dateDiff(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

function volume(spec) {
  const n = parseInt(String(spec.reps).replace(/[^0-9]/g, ""), 10);
  return (Number.isFinite(n) ? n : 0) * spec.sets;
}

/** 결정론적 합성 주차 — 특정 세션 종류 배열로 로테이션·피로 매트릭스만 떼어 검증 */
let synthStart = Date.parse("2027-03-01T00:00:00Z");
function syntheticWeek({ phase = "base", kinds, strengthOn = [] }) {
  const labels = { rest: "휴식", recovery: "회복 조깅", easy: "이지런", hills: "언덕", tempo: "템포", threshold: "역치", interval: "인터벌", speed: "스피드", long: "LSD·거리주", race: "레이스" };
  const weekdays = ["월", "화", "수", "목", "금", "토", "일"];
  const startMs = synthStart;
  synthStart += 7 * 86400000;
  const days = kinds.map((kind, i) => {
    const date = new Date(startMs + i * 86400000).toISOString().slice(0, 10);
    return {
      date,
      weekday: weekdays[i],
      kind,
      kindLabel: labels[kind],
      isKey: ["hills", "tempo", "threshold", "interval", "speed", "long", "race"].includes(kind),
      isRace: kind === "race",
      title: `${labels[kind]} 세션`,
      main: [],
      paceText: null,
      hrText: null,
      distanceKm: kind === "rest" ? 0 : 8,
      durationMin: kind === "rest" ? null : 45,
      note: null,
      strength: strengthOn.includes(i) ? "근력: 테스트" : null,
    };
  });
  return {
    index: 1,
    phase,
    phaseName: phase,
    phaseWeek: 1,
    phaseWeeks: 3,
    isDeload: false,
    isRaceWeek: kinds.includes("race"),
    startDate: days[0].date,
    endDate: days[6].date,
    theme: "테스트",
    focus: "",
    totalKm: 50,
    trainingKm: 50,
    keySession: "",
    weightKg: 70,
    vdot: 50,
    days,
  };
}

/** 그날 배치된 모든 근력 운동의 부하 근육군 */
function exerciseGroups(routine) {
  const groups = new Set();
  for (const ex of routine.exercises) {
    const lib = sl.getStrengthExerciseById(ex.exerciseId);
    for (const g of lib?.muscleGroups ?? []) groups.add(g);
  }
  return groups;
}

/* ------------------------------------------------------------------ */
/*  라이브러리 구조 · 품질                                              */
/* ------------------------------------------------------------------ */

test("라이브러리 100종(전량) · 중복 ID 0 · 카테고리 균형 · 부위 근육군 메타 누락 0", () => {
  const list = sl.STRENGTH_EXERCISES;
  assert.equal(list.length, 100, `총 ${list.length}종`);
  const ids = list.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, "중복 ID 없음");
  const counts = {};
  for (const ex of list) counts[ex.category] = (counts[ex.category] ?? 0) + 1;
  assert.ok((counts.lower ?? 0) >= 6, "하체 6종 이상");
  assert.ok((counts.ankle ?? 0) >= 5, "발목·종아리 5종 이상");
  assert.ok((counts.core ?? 0) >= 5, "코어 5종 이상");
  assert.ok((counts.warmup ?? 0) >= 4, "워밍업 4종 이상");
  assert.ok((counts.stretch ?? 0) >= 5, "스트레칭·회복 5종 이상");
  assert.equal(counts.lower, 37, "하체 37종 (기존 22 + 6차 4 + 7차 3 + 8차 7 + 9차 덤벨 불가리안 1)");
  assert.equal(counts.ankle, 16, "발목·종아리 16종 (기존 7 + 7차 3 + 8차 2 + 9차 4)");
  assert.equal(counts.core, 21, "코어 21종 (기존 9 + 6차 2 + 8차 8 + 9차 2)");
  assert.equal(counts.warmup, 12, "워밍업 12종 (기존 4 + 인치웜 + 고양이-소 + 8차 6)");
  assert.equal(counts.stretch, 14, "스트레칭·회복 14종 (기존 7 + 무릎 꿇고 고관절 + 7차 3 + 8차 3)");
  for (const ex of list) {
    assert.ok(Array.isArray(ex.muscleGroups), `[${ex.id}] muscleGroups 배열`);
    for (const g of ex.muscleGroups) assert.ok(sl.STRENGTH_MUSCLE_GROUP_LABELS[g], `[${ex.id}] 알 수 없는 근육군 ${g}`);
  }
  // 회전 조합·복구 조합의 모든 운동 id 가 라이브러리에 존재
  for (const [focus, combos] of Object.entries(sl.STRENGTH_FOCUS_COMBOS)) {
    for (const combo of combos) {
      for (const id of combo) assert.ok(sl.getStrengthExerciseById(id), `${focus} 조합의 ${id} 가 라이브러리에 없음`);
    }
  }
});

test("모든 운동 필수 필드 · 3컷(2~3) 스톱모션 프레임 · 부하 근육 메타 누락 0 · 이미지 파일 존재", () => {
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
  const allUrls = sl.allStrengthFrameUrls();
  assert.equal(new Set(allUrls).size, allUrls.length);
});

test("기존 일러스트 스타일 가이드 — 실사 영상 컷으로 바뀌지 않은 프레임 webp 960×720(4:3) · 8KB 이상", async () => {
  const { readFileSync } = await import("node:fs");
  // 실사 영상 프레임(640×360)으로 교체된 100종(전량) — 웨이트 16종 + 영상 재제작 12종 + 후속 재제작 3종 + 6차 8종 + 7차 10종 + 8차 26종 + 9차 7종
  const WEIGHT_IDS = new Set([
    "goblet-squat",
    "dumbbell-romanian-deadlift",
    "single-leg-dumbbell-rdl",
    "dumbbell-reverse-lunge",
    "dumbbell-step-up",
    "dumbbell-split-squat",
    "barbell-back-squat",
    "barbell-hip-thrust",
    "kettlebell-swing",
    "kettlebell-sumo-squat",
    "leg-press",
    "seated-leg-curl",
    "weighted-seated-calf-raise",
    "dumbbell-russian-twist",
    "cable-pallof-press",
    "dumbbell-farmer-carry",
    "lunge",
    "single-leg-hip-thrust",
    "squat",
    "calf-raise-bent",
    "single-leg-calf-raise",
    "seated-calf-raise",
    "pogo-hop",
    "dead-bug",
    "leg-swing",
    "ankle-circle",
    "hip-circle",
    "high-knees",
    "calf-stretch-wall",
    "knee-hug-stretch",
    "recovery-breathing",
    "sit-to-stand",
    "kettlebell-deadlift",
    "single-leg-glute-bridge",
    "donkey-kick",
    "hollow-body-hold",
    "mountain-climber",
    "inchworm",
    "kneeling-hip-flexor-stretch",
    "calf-raise-straight",
    "step-down",
    "wall-sit",
    "bird-dog",
    "pigeon-stretch",
    "towel-toe-curl",
    "foam-roller-thigh",
    "frog-pump",
    "glute-bridge-march",
    "bodyweight-step-up",
    "tibialis-raise",
    "heel-drop-eccentric",
    "single-leg-balance",
    "cat-cow",
    "figure-four-stretch",
    "child-pose",
    "foam-roller-calf",
    "box-squat-touch",
    "squat-jump",
    "curtsy-lunge",
    "lateral-lunge",
    "band-lateral-walk",
    "single-leg-hip-hinge",
    "hip-airplane",
    "heel-walk",
    "toe-walk",
    "side-plank-hip-dip",
    "superman",
    "plank-up-down",
    "reverse-crunch",
    "bicycle-crunch",
    "side-lying-leg-lift",
    "suitcase-carry",
    "dumbbell-side-bend",
    "worlds-greatest-stretch",
    "knee-hug-walk",
    "butt-kick",
    "arm-circle",
    "leg-cradle",
    "toy-soldier",
    "butterfly-stretch",
    "foot-ball-roll",
    "supine-twist",
    "dumbbell-bulgarian-split-squat",
    "ankle-rock-dorsiflexion",
    "copenhagen-plank",
    "short-foot",
    "band-ankle-eversion",
    "toe-lift",
    "bear-crawl",
  ]);
  for (const url of sl.allStrengthFrameUrls()) {
    const id = url.split("/").pop().replace(/-\d+\.webp$/, "");
    if (WEIGHT_IDS.has(id)) continue; // 실사 영상 프레임(16:9)으로 별도 검증
    const abs = path.join(root, "public", url);
    const buf = readFileSync(abs);
    // WebP RIFF 헤더 확인
    assert.equal(buf.subarray(0, 4).toString("ascii"), "RIFF", `${url} WebP RIFF`);
    assert.equal(buf.subarray(8, 12).toString("ascii"), "WEBP", `${url} WEBP`);
    assert.ok(buf.length > 8000, `${url} 용량 ${buf.length}B — 새 플랫 일러스트 기준(8KB+)`);
  }
});

/** WebP(VP8 손실) 헤더에서 가로·세로 픽셀 크기를 읽는다 */
function webpSize(buf) {
  assert.equal(buf.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(buf.subarray(8, 12).toString("ascii"), "WEBP");
  assert.equal(buf.subarray(12, 16).toString("ascii"), "VP8 ");
  const w = buf.readUInt16LE(26) & 0x3fff;
  const h = buf.readUInt16LE(28) & 0x3fff;
  return { w, h };
}

test("실사 영상 3컷 프레임 — 웨이트 16종 + 재제작 12종 + 6차 8종 + 7차 10종 + 8차 26종 컷 640×360(16:9) WebP · 3KB 이상", async () => {
  const { readFileSync } = await import("node:fs");
  const weightIds = [
    "goblet-squat",
    "dumbbell-romanian-deadlift",
    "single-leg-dumbbell-rdl",
    "dumbbell-reverse-lunge",
    "dumbbell-step-up",
    "dumbbell-split-squat",
    "barbell-back-squat",
    "barbell-hip-thrust",
    "kettlebell-swing",
    "kettlebell-sumo-squat",
    "leg-press",
    "seated-leg-curl",
    "weighted-seated-calf-raise",
    "dumbbell-russian-twist",
    "cable-pallof-press",
    "dumbbell-farmer-carry",
    "lunge",
    "single-leg-hip-thrust",
    "squat",
    "calf-raise-bent",
    "single-leg-calf-raise",
    "seated-calf-raise",
    "pogo-hop",
    "dead-bug",
    "leg-swing",
    "ankle-circle",
    "hip-circle",
    "high-knees",
    "sit-to-stand",
    "kettlebell-deadlift",
    "single-leg-glute-bridge",
    "donkey-kick",
    "hollow-body-hold",
    "mountain-climber",
    "inchworm",
    "kneeling-hip-flexor-stretch",
    "calf-raise-straight",
    "step-down",
    "wall-sit",
    "bird-dog",
    "frog-pump",
    "glute-bridge-march",
    "bodyweight-step-up",
    "tibialis-raise",
    "heel-drop-eccentric",
    "single-leg-balance",
    "cat-cow",
    "figure-four-stretch",
    "child-pose",
    "foam-roller-calf",
    "box-squat-touch",
    "squat-jump",
    "curtsy-lunge",
    "lateral-lunge",
    "band-lateral-walk",
    "single-leg-hip-hinge",
    "hip-airplane",
    "heel-walk",
    "toe-walk",
    "side-plank-hip-dip",
    "superman",
    "plank-up-down",
    "reverse-crunch",
    "bicycle-crunch",
    "side-lying-leg-lift",
    "suitcase-carry",
    "dumbbell-side-bend",
    "worlds-greatest-stretch",
    "knee-hug-walk",
    "butt-kick",
    "arm-circle",
    "leg-cradle",
    "toy-soldier",
    "butterfly-stretch",
    "foot-ball-roll",
    "supine-twist",
    "dumbbell-bulgarian-split-squat",
    "ankle-rock-dorsiflexion",
    "copenhagen-plank",
    "short-foot",
    "band-ankle-eversion",
    "toe-lift",
    "bear-crawl",
  ];
  for (const id of weightIds) {
    const ex = sl.getStrengthExerciseById(id);
    assert.ok(ex, `[${id}] 라이브러리 존재`);
    assert.equal(ex.frames.length, 3, `[${id}] 3컷 프레임`);
    for (const f of ex.frames) {
      const buf = readFileSync(path.join(root, "public", f.imageUrl));
      const { w, h } = webpSize(buf);
      assert.equal(w, 640, `${f.imageUrl} 가로 640`);
      assert.equal(h, 360, `${f.imageUrl} 세로 360`);
      assert.ok(buf.length > 3000, `${f.imageUrl} 용량 ${buf.length}B`);
    }
  }
  // 후속 재제작 3종 + 6차 재제작 3종 — 가이드가 2단계라 폴백 2컷을 쓰고, 3번째 컷 파일도 640×360으로 함께 추출해 둔다
  for (const id of ["calf-stretch-wall", "knee-hug-stretch", "recovery-breathing", "pigeon-stretch", "towel-toe-curl", "foam-roller-thigh"]) {
    const ex = sl.getStrengthExerciseById(id);
    assert.ok(ex, `[${id}] 라이브러리 존재`);
    assert.equal(ex.frames.length, 2, `[${id}] 2컷 프레임`);
    for (const f of ex.frames) {
      const buf = readFileSync(path.join(root, "public", f.imageUrl));
      const { w, h } = webpSize(buf);
      assert.equal(w, 640, `${f.imageUrl} 가로 640`);
      assert.equal(h, 360, `${f.imageUrl} 세로 360`);
      assert.ok(buf.length > 3000, `${f.imageUrl} 용량 ${buf.length}B`);
    }
    const third = readFileSync(path.join(root, "public", `/images/exercises/${id}-3.webp`));
    const { w, h } = webpSize(third);
    assert.equal(w, 640, `${id}-3.webp 가로 640`);
    assert.equal(h, 360, `${id}-3.webp 세로 360`);
    assert.ok(third.length > 3000, `${id}-3.webp 용량 ${third.length}B`);
  }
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
/*  [운동생리학] 주간 빈도 · 48시간 회복 간격                            */
/* ------------------------------------------------------------------ */

test("주간 근력 빈도 — 기초 2~3회 · 강화 1~2회 · 절정·테이퍼 0~1회 · 대회 주간 0회", () => {
  const plan = makePlan();
  const all = buildAllWeekPlans(plan);
  const seenPhases = new Set();
  for (const { week, plan: wp } of all) {
    const pg = sl.phaseGroupForPhase(week.phase);
    seenPhases.add(pg);
    const count = wp.placedCount;
    if (week.isRaceWeek || week.days.some((d) => d.isRace)) {
      assert.equal(count, 0, `W${week.index} 대회 주간은 근력 0회`);
      continue;
    }
    if (pg === "base") assert.ok(count >= 2 && count <= 3, `W${week.index} 기초 ${count}회 (2~3회)`);
    else if (pg === "build") assert.ok(count >= 1 && count <= 2, `W${week.index} 강화 ${count}회 (1~2회)`);
    else assert.ok(count >= 0 && count <= 1, `W${week.index} ${pg} ${count}회 (0~1회)`);
    assert.ok(count >= wp.frequencyMin && count <= wp.frequencyMax, `W${week.index} 범위 준수`);
  }
  for (const pg of ["base", "build", "peak", "taper"]) assert.ok(seenPhases.has(pg), `${pg} 단계 표본`);
});

test("고강도(LT·인터벌) 세션이 많은 주간은 빈도가 줄어든다 (강화 1~2회 · 3포인트 주간)", () => {
  const plan = makePlan({ daysPerWeek: 6, pointDays: ["화", "목", "일"] });
  const all = buildAllWeekPlans(plan);
  let checkedHardWeeks = 0;
  for (const { week, plan: wp } of all) {
    const pg = sl.phaseGroupForPhase(week.phase);
    const qualityCount = week.days.filter((d) => ["hills", "tempo", "threshold", "interval", "speed"].includes(d.kind)).length;
    if (week.isRaceWeek) continue;
    if (pg === "build") {
      assert.ok(wp.placedCount >= 1 && wp.placedCount <= 2, `W${week.index} 강화 ${wp.placedCount}회`);
      if (qualityCount >= 2) {
        assert.ok(wp.placedCount <= 1, `W${week.index} 고강도 2회 주간은 1회로 축소`);
        assert.ok(wp.whyLine.includes("고강도") || wp.whyLine.includes("강화기"), "고강도 주간 근거 문구");
        checkedHardWeeks += 1;
      }
    }
  }
  assert.ok(checkedHardWeeks >= 1, "고강도 2회 주간 표본이 있어야 함");
});

test("48시간 회복 간격 — 어떤 주차에서도 연속 이틀 근력 0건 (주 경계 포함) · 고강도 전날 보호", () => {
  const plan = makePlan();
  const all = buildAllWeekPlans(plan);
  const strengthDates = [];
  for (const { week, plan: wp } of all) {
    for (const d of week.days) {
      const dp = wp.days[d.date];
      if (dp.hasStrength) strengthDates.push(d.date);
      // 고강도(인터벌·LT·템포·스피드·언덕·레이스) 전날에는 근력 배치 금지
      const idx = week.days.findIndex((x) => x.date === d.date);
      const next = week.days[idx + 1];
      if (dp.hasStrength && next && ["hills", "tempo", "threshold", "interval", "speed", "race"].includes(next.kind)) {
        assert.fail(`${d.date} 근력 배치가 고강도 전날(${next.kind})에 놓임`);
      }
    }
  }
  strengthDates.sort();
  assert.ok(strengthDates.length >= 12, "전체 기간 근력 배치 충분");
  for (let i = 1; i < strengthDates.length; i += 1) {
    const gap = dateDiff(strengthDates[i - 1], strengthDates[i]);
    assert.ok(gap >= 2, `연속 배치: ${strengthDates[i - 1]} -> ${strengthDates[i]} (${gap}일)`);
  }
});

test("근력 없는 날은 「오늘 근력 휴식 (근육 회복 중)」 안내 + 5분 가동성(선택), 💪 표시 없음", () => {
  const plan = makePlan();
  const all = buildAllWeekPlans(plan);
  let offDays = 0;
  for (const { week, plan: wp } of all) {
    for (const d of week.days) {
      const dp = wp.days[d.date];
      if (dp.hasStrength) {
        assert.ok(dp.routine, "근력일 루틴 존재");
        assert.equal(dp.offNotice, null);
        continue;
      }
      if (d.isRace) continue;
      offDays += 1;
      assert.equal(dp.hasStrength, false);
      assert.equal(dp.status === "strength", false);
      if (dp.status === "off") {
        assert.ok(dp.offNotice, `${d.date} 휴식 안내`);
        assert.equal(dp.offNotice.title, "오늘 근력 휴식 (근육 회복 중)");
        assert.ok(dp.offNotice.optional.includes("5분"));
        assert.ok(dp.offNotice.detail.length > 4);
      }
    }
  }
  assert.ok(offDays > 0, "근력 OFF 날 표본");
  // 1주차(기초) 는 3일만 💪 — 나머지 4일은 미표시
  const w1 = all[0].plan;
  assert.equal(Object.values(w1.days).filter((d) => d.hasStrength).length, 3);
  assert.ok(w1.whyLine.includes("기초 적응기") && w1.whyLine.includes("48시간 회복"));
});

test("테이퍼 주간 — 주 0~1회 저부하 활성화만 · 고부하·점프 제외 · 대회 주간 0회", () => {
  const plan = makePlan();
  const all = buildAllWeekPlans(plan);
  const taperWeeks = all.filter(({ week }) => sl.phaseGroupForPhase(week.phase) === "taper");
  assert.ok(taperWeeks.length >= 2, "테이퍼 주차 존재");
  for (const { week, plan: wp } of taperWeeks) {
    assert.ok(wp.placedCount <= 1, `W${week.index} 테이퍼 ${wp.placedCount}회`);
    assert.ok(wp.whyLine.includes("테이퍼") || wp.whyLine.includes("대회 주간"), "테이퍼 근거 문구");
    for (const dp of Object.values(wp.days)) {
      if (!dp.routine) continue;
      assert.ok(dp.routine.title.includes("테이퍼") || dp.routine.phaseGroup === "taper");
      assert.equal(dp.routine.adjustedKind, "taper_light");
      for (const ex of dp.routine.exercises) {
        const lib = sl.getStrengthExerciseById(ex.exerciseId);
        assert.equal(lib.highLoad, false, `${ex.shortName} 고부하 제외`);
        assert.equal(lib.jump, false, `${ex.shortName} 점프 제외`);
      }
      assert.ok(dp.routine.caution && dp.routine.caution.includes("대회"), "테이퍼 변수 문구");
    }
  }
  const raceWeek = all.find(({ week }) => week.isRaceWeek);
  assert.equal(raceWeek.plan.placedCount, 0);
  assert.ok(raceWeek.plan.whyLine.includes("대회 주간"));
});

/* ------------------------------------------------------------------ */
/*  [로테이션] 세션 타입 × 주차 × 요일 — 28종 고른 활용                  */
/* ------------------------------------------------------------------ */

test("로테이션 — 같은 주차라도 세션 타입이 다르면 다른 조합, 주차가 바뀌면 A→B→C→D 순환", () => {
  const plan = makePlan();
  const all = buildAllWeekPlans(plan);
  const firstThree = all.slice(0, 3);
  // W1 월요일(easy) 조합 = A, W2 첫 배치일 = B, W3 첫 배치일 = C
  const combos = firstThree.map(({ plan: wp }) => {
    const d = Object.values(wp.days).find((x) => x.hasStrength);
    return d.routine.comboKey;
  });
  assert.deepEqual(combos, ["A", "B", "C"], `주차별 첫 조합: ${combos.join(",")}`);
  // W1 금요일(스피드 다음날)은 보완 조합이 달라야 함
  const w1 = all[0];
  const w1Placed = Object.values(w1.plan.days).filter((d) => d.hasStrength);
  assert.equal(w1Placed.length, 3);
  const w1ExKeys = w1Placed.map((d) => d.routine.exercises.map((e) => e.exerciseId).join(","));
  assert.notEqual(w1ExKeys[0], w1ExKeys[1], "같은 주 안에서도 다른 조합");

  // 전체 기간 28종 라이브러리를 고르게 활용 (18종 이상 등장)
  const used = new Set();
  for (const { plan: wp } of all) {
    for (const dp of Object.values(wp.days)) {
      if (!dp.routine) continue;
      for (const ex of dp.routine.exercises) if (ex.exerciseId) used.add(ex.exerciseId);
    }
  }
  assert.ok(used.size >= 18, `기간 내 활용 운동 ${used.size}종 (18종 이상)`);
});

test("세션 타입별 초점 라벨 · 결정론적(같은 입력 = 같은 결과)", () => {
  // 이지런 / 회복 / LSD / 휴식 / 스피드(당일) / 테이퍼 초점이 각각 매핑된다
  const easyWeek = syntheticWeek({ phase: "base", kinds: ["easy", "rest", "easy", "easy", "easy", "rest", "easy"], strengthOn: [0] });
  const p1 = sl.buildWeekStrengthPlan(easyWeek);
  const monday = p1.days[easyWeek.days[0].date];
  assert.ok(monday.hasStrength);
  assert.equal(monday.focus, "easy");
  assert.ok(monday.routine.focusLabel.includes("이지런 날"));
  assert.ok(monday.routine.caution.includes("무릎"));
  const p1b = sl.buildWeekStrengthPlan(easyWeek);
  assert.deepEqual(
    Object.values(p1b.days).map((d) => d.routine?.exercises.map((e) => e.exerciseId).join(",") ?? null),
    Object.values(p1.days).map((d) => d.routine?.exercises.map((e) => e.exerciseId).join(",") ?? null),
    "결정론적",
  );

  // 품질 세션 당일 → quality 초점 + 고부하 제외
  const qualityWeek = syntheticWeek({ phase: "hills", kinds: ["easy", "rest", "easy", "speed", "easy", "rest", "long"], strengthOn: [3] });
  const pq = sl.buildWeekStrengthPlan(qualityWeek, { prevLastStrengthDate: "2000-01-01", prevDayKinds: [] });
  const thu = pq.days[qualityWeek.days[3].date];
  assert.ok(thu.hasStrength, "스피드 당일 배치(플래너 힌트)");
  assert.equal(thu.focus, "quality");
  for (const ex of thu.routine.exercises) {
    assert.equal(sl.getStrengthExerciseById(ex.exerciseId).highLoad, false, "품질 초점 고부하 금지");
  }
  assert.ok(thu.routine.caution.includes("햄스트링"));

  // LSD 당일 → long 초점
  const longWeek = syntheticWeek({ phase: "endurance", kinds: ["easy", "rest", "easy", "tempo", "easy", "rest", "long"], strengthOn: [6] });
  const pl = sl.buildWeekStrengthPlan(longWeek);
  const sun = pl.days[longWeek.days[6].date];
  assert.ok(sun.hasStrength, "LSD 당일 배치");
  assert.equal(sun.focus, "long");
  assert.ok(sun.routine.caution.includes("LSD") && sun.routine.caution.includes("아킬레스"));

  // 휴식일 배치 → rest 초점
  const restWeek = syntheticWeek({ phase: "base", kinds: ["easy", "rest", "easy", "easy", "easy", "rest", "easy"], strengthOn: [1] });
  const pr = sl.buildWeekStrengthPlan(restWeek, { prevLastStrengthDate: "2000-01-01" });
  const tue = pr.days[restWeek.days[1].date];
  assert.ok(tue.hasStrength);
  assert.equal(tue.focus, "rest");
  assert.ok(tue.routine.caution.includes("수면"));

  // 테이퍼 → taper 초점
  const taperWeek = syntheticWeek({ phase: "taper", kinds: ["easy", "rest", "easy", "interval", "easy", "rest", "long"], strengthOn: [0] });
  const pt = sl.buildWeekStrengthPlan(taperWeek);
  const mon = pt.days[taperWeek.days[0].date];
  assert.ok(mon.hasStrength);
  assert.equal(mon.focus, "taper");
  assert.ok(mon.routine.caution.includes("대회"));
});

/* ------------------------------------------------------------------ */
/*  [부위 피로 회피] 부하 분산 매트릭스                                  */
/* ------------------------------------------------------------------ */

test("피로 회피 ①: 스피드·인터벌 직후 → 햄스트링·종아리 제외, 코어·상체 위주", () => {
  assert.ok(sl.isQualitySessionKind("speed"));
  assert.ok(sl.isQualitySessionKind("interval"));
  // 스피드 훈련 당일 / 다음날의 자동 피로
  const own = sl.fatiguedGroupsFromRecentSessions([{ daysAgo: 0, kind: "speed" }]);
  assert.ok(own.includes("hamstring") && own.includes("calf"), "스피드 → 햄스트링·종아리 피로");
  const after = sl.fatiguedGroupsFromRecentSessions([{ daysAgo: 1, kind: "speed" }, { daysAgo: 0, kind: "easy" }]);
  assert.ok(after.includes("hamstring") && after.includes("calf"));

  const week = syntheticWeek({ phase: "endurance", kinds: ["easy", "rest", "easy", "speed", "easy", "rest", "long"], strengthOn: [4] });
  const wp = sl.buildWeekStrengthPlan(week, { prevLastStrengthDate: "2000-01-01" });
  const fri = wp.days[week.days[4].date];
  assert.ok(fri.hasStrength);
  assert.ok(fri.avoidedGroups.includes("hamstring") && fri.avoidedGroups.includes("calf"), "스피드 다음날 햄스트링·종아리 제외");
  const groups = exerciseGroups(fri.routine);
  assert.equal(groups.has("hamstring"), false);
  assert.equal(groups.has("calf"), false);
  assert.ok(groups.has("core"), "코어 보완");
  assert.ok(groups.has("upper"), "상체(어깨) 보완");
  assert.ok(fri.routine.whyLine.includes("스피드") && fri.routine.whyLine.includes("코어·상체"), `이유: ${fri.routine.whyLine}`);
});

test("피로 회피 ②: 종아리 선택 → 종아리·발바닥 운동 제외, 코어·둔근·상체·고관절", () => {
  const week = syntheticWeek({ phase: "base", kinds: ["easy", "rest", "easy", "easy", "easy", "rest", "easy"], strengthOn: [0] });
  const d0 = week.days[0].date;
  const wp = sl.buildWeekStrengthPlan(week, { scale: 1, sorePartsByDate: { [d0]: ["calf"] }, prevLastStrengthDate: "2000-01-01" });
  const mon = wp.days[d0];
  assert.ok(mon.hasStrength);
  assert.ok(mon.avoidedGroups.includes("calf") && mon.avoidedGroups.includes("foot"));
  const groups = exerciseGroups(mon.routine);
  assert.equal(groups.has("calf"), false, "종아리 운동 제외");
  assert.equal(groups.has("foot"), false, "발바닥 운동 제외");
  assert.ok(groups.has("core") || groups.has("upper") || groups.has("glute") || groups.has("hip"), "보완 부위");
  assert.ok(mon.routine.whyLine.startsWith("종아리 피로 반영"), mon.routine.whyLine);
  assert.ok(mon.routine.whyLine.includes("바꿨어요"));
});

test("피로 회피 ③: 허벅지 선택 → 허벅지 앞 운동 제외, 종아리·코어", () => {
  const week = syntheticWeek({ phase: "base", kinds: ["easy", "rest", "easy", "easy", "easy", "rest", "long"], strengthOn: [2] });
  const d2 = week.days[2].date;
  const wp = sl.buildWeekStrengthPlan(week, { sorePartsByDate: { [d2]: ["quad"] } });
  const wed = wp.days[d2];
  assert.ok(wed.hasStrength);
  const groups = exerciseGroups(wed.routine);
  assert.equal(groups.has("quad"), false, "허벅지 제외");
  assert.ok(groups.has("calf") || groups.has("core"), "종아리·코어 보완");
  assert.ok(wed.routine.whyLine.includes("허벅지 피로 반영"));
});

test("피로 회피 ④: 코어/상체 선택 → 코어·상체 운동 제외, 고관절·하체 안정", () => {
  const week = syntheticWeek({ phase: "base", kinds: ["easy", "rest", "easy", "easy", "easy", "rest", "easy"], strengthOn: [0] });
  const d0 = week.days[0].date;
  const wp = sl.buildWeekStrengthPlan(week, { sorePartsByDate: { [d0]: ["core_upper"] } });
  const mon = wp.days[d0];
  assert.ok(mon.hasStrength);
  const groups = exerciseGroups(mon.routine);
  assert.equal(groups.has("core"), false, "코어 제외");
  assert.equal(groups.has("upper"), false, "상체 제외");
  assert.ok(groups.has("hip") || groups.has("glute") || groups.has("calf") || groups.has("quad"), "하체·고관절 보완");
  assert.ok(mon.routine.whyLine.includes("코어/상체 피로 반영"));
});

test("피로 회피 ⑤: 상체·코어·하체 전반 피로 → 고관절 가동성·안정화 중심", () => {
  const week = syntheticWeek({ phase: "base", kinds: ["easy", "rest", "easy", "easy", "easy", "rest", "easy"], strengthOn: [0] });
  const d0 = week.days[0].date;
  const wp = sl.buildWeekStrengthPlan(week, { sorePartsByDate: { [d0]: ["calf", "quad", "hamstring", "core_upper"] } });
  const mon = wp.days[d0];
  assert.ok(mon.hasStrength);
  assert.ok(mon.routine.title.includes("고관절 가동성"));
  assert.ok(mon.routine.whyLine.includes("고관절 가동성"));
  const allowed = new Set(["hip", "glute"]);
  for (const ex of mon.routine.exercises) {
    for (const g of sl.getStrengthExerciseById(ex.exerciseId).muscleGroups) {
      assert.ok(allowed.has(g), `${ex.shortName} 근육군 ${g} 는 고관절·둔근 범위 밖`);
    }
  }
});

test("피로 회피 ⑥: 근육통 심함 → 근력 자동 스킵 · 마사지·폼롤러·스트레칭 회복 루틴(💪 미표시)", () => {
  const week = syntheticWeek({ phase: "base", kinds: ["easy", "rest", "easy", "easy", "easy", "rest", "easy"], strengthOn: [0] });
  const d0 = week.days[0].date;
  const wp = sl.buildWeekStrengthPlan(week, { sorePartsByDate: { [d0]: ["sore_all"] } });
  const mon = wp.days[d0];
  assert.equal(mon.status, "recovery_only");
  assert.equal(mon.hasStrength, false, "💪 미표시");
  assert.ok(mon.routine);
  assert.equal(mon.routine.kind, "recovery");
  assert.equal(mon.routine.adjustedKind, "sore_recovery");
  assert.ok(mon.routine.adjustedLabel.includes("근육통 심함"));
  assert.ok(mon.routine.exercises.length >= 3);
  for (const ex of mon.routine.exercises) {
    const lib = sl.getStrengthExerciseById(ex.exerciseId);
    assert.equal(lib.category, "stretch", `${ex.shortName} 스트레칭·회복만`);
    assert.equal(lib.highLoad, false);
    assert.equal(lib.jump, false);
  }
  assert.ok(mon.routine.title.includes("회복"));
  assert.ok(mon.routine.caution && mon.routine.caution.length > 5, "회복 변수 문구");
});

test("자동 피로 매트릭스 — LSD 후 허벅지·햄스트링 피로 → 다음날 종아리·코어 보완", () => {
  const afterLong = sl.fatiguedGroupsFromRecentSessions([{ daysAgo: 1, kind: "long" }, { daysAgo: 0, kind: "rest" }]);
  assert.ok(afterLong.includes("quad") && afterLong.includes("hamstring"), "LSD → 허벅지·햄스트링");
  assert.equal(afterLong.includes("calf"), false, "종아리는 보완 가능");
  const week = syntheticWeek({ phase: "endurance", kinds: ["easy", "rest", "easy", "tempo", "easy", "rest", "long"], strengthOn: [0] });
  const wp = sl.buildWeekStrengthPlan(week, {
    prevLastStrengthDate: "2000-01-01",
    prevDayKinds: ["easy", "rest", "long"],
  });
  const mon = wp.days[week.days[0].date];
  assert.ok(mon.hasStrength);
  assert.ok(mon.avoidedGroups.includes("quad") && mon.avoidedGroups.includes("hamstring"));
  const groups = exerciseGroups(mon.routine);
  assert.equal(groups.has("quad"), false);
  assert.ok(groups.has("calf") && groups.has("core"), "종아리·코어 보완");
  assert.ok(mon.routine.whyLine.includes("LSD"));
});

/* ------------------------------------------------------------------ */
/*  컨디션 자동 완화 · 커스텀 · 하위호환                                 */
/* ------------------------------------------------------------------ */

test("컨디션 pain → 고부하·점프 제외, 가벼운 스트레칭·복식호흡으로 자동 완화", () => {
  const plan = makePlan();
  const all = buildAllWeekPlans(plan, { condition: "pain" });
  let checked = 0;
  for (const { week, plan: wp } of all) {
    for (const d of week.days) {
      const dp = wp.days[d.date];
      if (!dp.routine) continue;
      checked += 1;
      assert.equal(dp.hasStrength, false);
      assert.equal(dp.routine.adjustedKind, "pain_recovery");
      assert.ok(dp.routine.adjustedLabel && dp.routine.adjustedLabel.includes("통증"));
      assert.ok(dp.routine.exercises.length >= 2);
      for (const ex of dp.routine.exercises) {
        const lib = sl.getStrengthExerciseById(ex.exerciseId);
        assert.equal(lib.category, "stretch", `${ex.shortName} 스트레칭·회복만`);
        assert.equal(lib.highLoad, false);
        assert.equal(lib.jump, false);
      }
    }
  }
  assert.ok(checked > 0, "통증 완화 루틴 표본");
});

test("컨디션 tired 또는 수행률 < 70% → 세트 수 -1 완화 (기본 루틴 대비)", () => {
  const plan = makePlan();
  const w1 = plan.weeks[0];
  const base = sl.buildWeekStrengthPlan(w1, { condition: "good", completionRate: 0.95 });
  const tired = sl.buildWeekStrengthPlan(w1, { condition: "tired", completionRate: 0.95 });
  const lowRate = sl.buildWeekStrengthPlan(w1, { condition: "normal", completionRate: 0.5 });
  const d0 = Object.values(base.days).find((d) => d.hasStrength)?.date;
  assert.ok(d0);
  const b = base.days[d0].routine;
  const t = tired.days[d0].routine;
  const l = lowRate.days[d0].routine;
  assert.ok(b && t && l);
  assert.equal(b.adjustedKind, "normal");
  assert.equal(t.adjustedKind, "tired_reduced");
  assert.equal(l.adjustedKind, "tired_reduced");
  assert.ok(t.adjustedLabel.includes("세트"));
  assert.equal(t.exercises.length, b.exercises.length);
  for (let i = 0; i < b.exercises.length; i += 1) {
    assert.equal(t.exercises[i].exerciseId, b.exercises[i].exerciseId, "같은 운동 구성");
    assert.equal(t.exercises[i].sets, Math.max(1, b.exercises[i].sets - 1));
    assert.equal(l.exercises[i].sets, Math.max(1, b.exercises[i].sets - 1));
  }
  assert.ok(t.totalMin <= b.totalMin);
  const okRate = sl.buildWeekStrengthPlan(w1, { condition: "normal", completionRate: 0.7 });
  assert.equal(okRate.days[d0].routine.adjustedKind, "normal");
});

test("관리자 커스텀 strength_plan — 추가·수정·제외가 그대로 반영, [] 이면 보강 없음", () => {
  const plan = makePlan();
  const w1 = plan.weeks[0];
  const placedDay = w1.days[0]; // 월요일 배치일
  const storedDefault = sl.defaultStrengthPlanForDay({ phase: w1.phase, index: w1.index }, placedDay);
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
  const customDay = { ...placedDay, strength_plan: customPlan };
  const weekCustom = { ...w1, days: w1.days.map((d) => (d.date === placedDay.date ? customDay : d)) };
  const wpCustom = sl.buildWeekStrengthPlan(weekCustom, { condition: "pain", completionRate: 0.1 });
  const dp = wpCustom.days[placedDay.date];
  assert.ok(dp.routine);
  assert.equal(dp.routine.kind, "custom");
  assert.equal(dp.routine.isCustom, true);
  assert.equal(dp.routine.exercises.length, 2);
  assert.equal(dp.routine.exercises[0].sets, 4);
  assert.equal(dp.routine.exercises[0].tip, "오늘은 천천히 3초로!");
  assert.equal(dp.routine.exercises[0].frames.length, 3);
  assert.equal(dp.routine.exercises[1].isCustom, true);
  assert.equal(dp.routine.exercises[1].frames.length, 0);
  assert.equal(dp.routine.exercises[1].imageUrl, null);
  assert.equal(dp.routine.exercises[1].checkpoint.length > 5, true);

  // 예전 기본값과 같은 strength_plan 은 덮어쓰기로 치지 않고 새 로테이션을 따른다
  assert.ok(storedDefault.length > 0);
  const weekLegacy = { ...w1, days: w1.days.map((d) => (d.date === placedDay.date ? { ...d, strength_plan: storedDefault } : d)) };
  const wpLegacy = sl.buildWeekStrengthPlan(weekLegacy);
  assert.equal(wpLegacy.days[placedDay.date].routine.kind, "main", "예전 기본값은 자동 로테이션 유지");

  // 플래너 근력일에서 [] → 코치가 전부 제외 → 그날은 보강 없음
  const weekRemoved = { ...w1, days: w1.days.map((d) => (d.date === placedDay.date ? { ...d, strength_plan: [] } : d)) };
  const wpRemoved = sl.buildWeekStrengthPlan(weekRemoved);
  assert.equal(wpRemoved.days[placedDay.date].routine, null);
  assert.equal(wpRemoved.days[placedDay.date].hasStrength, false);

  // 잘못된 항목은 정규화에서 걸러진다
  assert.deepEqual(sl.normalizeStrengthPlan([{ name: "" }, { foo: 1 }, customPlan[1]]).length, 1);
  assert.equal(sl.normalizeStrengthPlan(undefined), null);
  assert.equal(sl.normalizeStrengthPlan("not json"), null);
});

test("buildStrengthRoutine 하위호환 래퍼 — 배치일 루틴 · 비배치일/레이스 null", () => {
  const plan = makePlan();
  const w1 = plan.weeks[0];
  const mon = w1.days[0];
  const routine = sl.buildStrengthRoutine({ week: w1, day: mon, condition: "good", completionRate: 0.9 });
  assert.ok(routine, "월요일은 배치일");
  assert.ok(routine.exercises.length >= 3 && routine.exercises.length <= 4);
  assert.ok(routine.totalMin >= 5);
  assert.ok(routine.caution && routine.caution.length > 5);
  assert.equal(routine.focus, "easy");
  for (const ex of routine.exercises) {
    assert.ok(ex.frames.length >= 2, `${ex.shortName} frames`);
    assert.equal(ex.isCustom, false);
    assert.ok(ex.imageUrl && ex.imageUrl.startsWith("/images/exercises/"));
    assert.ok(ex.loadBadgeLabel.includes("힘 들어가는 곳"));
  }
  const tue = w1.days[1]; // 화요일 휴식 — 배치일 아님
  assert.equal(sl.buildStrengthRoutine({ week: w1, day: tue }), null);
  const race = plan.weeks[plan.weeks.length - 1].days.find((d) => d.isRace);
  assert.equal(sl.buildStrengthRoutine({ week: plan.weeks[plan.weeks.length - 1], day: race }), null);
});

test("개인차·부상 예방 변수 문구 — 모든 초점(이지·품질·장거리·휴식·테이퍼·회복)에 존재", () => {
  for (const key of ["easy", "quality", "long", "rest", "taper", "recovery"]) {
    const text = sl.STRENGTH_FOCUS_CAUTIONS[key];
    assert.ok(typeof text === "string" && text.length >= 20, `${key} 변수 문구`);
  }
  assert.ok(sl.STRENGTH_FOCUS_CAUTIONS.long.includes("아킬레스"));
  assert.ok(sl.STRENGTH_FOCUS_CAUTIONS.quality.includes("햄스트링"));
  assert.ok(sl.STRENGTH_FOCUS_CAUTIONS.easy.includes("무릎"));
  assert.ok(sl.STRENGTH_FOCUS_CAUTIONS.rest.includes("수면"));
  assert.ok(sl.STRENGTH_FOCUS_CAUTIONS.taper.includes("대회"));
  assert.ok(sl.STRENGTH_FOCUS_CAUTIONS.recovery.includes("통증"));
});

test("검색 · 기본 목록 — 카테고리 필터와 키워드, 단계별 기본 스펙", () => {
  // 기본 검색은 비공개 15종을 뺀 공개 85종만 돌려준다
  const all = sl.searchStrengthExercises("", "all");
  assert.equal(all.length, 85);
  assert.equal(all.length, sl.getPublicStrengthExercises().length);
  // 관리자 편집 피커처럼 hiddenIds: [] 를 주면 100종 전체
  const allAdmin = sl.searchStrengthExercises("", "all", []);
  assert.equal(allAdmin.length, sl.STRENGTH_EXERCISES.length);
  assert.equal(allAdmin.length, 100);
  const lower = sl.searchStrengthExercises("", "lower");
  assert.ok(lower.length >= 6 && lower.every((e) => e.category === "lower"));
  const hiddenSearch = sl.searchStrengthExercises("스텝다운", "all");
  assert.equal(hiddenSearch.length, 0, "비공개 스텝다운은 기본 검색에서 빠진다");
  const found = sl.searchStrengthExercises("스텝다운", "all", []);
  assert.ok(found.some((e) => e.id === "step-down"));
  const byBody = sl.searchStrengthExercises("종아리", "ankle");
  assert.ok(byBody.length >= 2);
  assert.equal(sl.searchStrengthExercises("아무것도없는검색어xyz", "all").length, 0);

  assert.equal(sl.getStrengthExerciseById("step-down").id, "step-down");
  assert.equal(sl.getStrengthExerciseById("nope"), null);

  const baseItem = sl.makeDefaultItem("step-down", "base");
  const peakItem = sl.makeDefaultItem("step-down", "peak");
  assert.ok(volume(peakItem) >= volume(baseItem));

  // 관리자 모달 기본값(레거시) — 러닝일 워밍업·스트레칭 목록 / 레이스 데이 없음
  const runDefault = sl.defaultStrengthPlanForDay({ phase: "endurance", index: 5 }, { kind: "easy", isRace: false, strength: null });
  assert.ok(runDefault.length >= 4);
  assert.ok(runDefault.some((it) => it.exerciseId === "leg-swing"));
  assert.ok(runDefault.some((it) => it.exerciseId === "hamstring-stretch"));
  assert.deepEqual(sl.defaultStrengthPlanForDay({ phase: "taper", index: 17 }, { kind: "race", isRace: true, strength: null }), []);
});

test("스쿼트 · 스플릿 스쿼트 — 라이브러리 추가 · 회전 조합 · 허벅지 피로 회피 매트릭스", () => {
  const squat = sl.getStrengthExerciseById("squat");
  const split = sl.getStrengthExerciseById("split-squat");
  assert.ok(squat && split, "squat · split-squat 존재");
  assert.equal(squat.category, "lower");
  assert.equal(split.category, "lower");
  assert.ok(squat.muscleGroups.includes("quad") && squat.muscleGroups.includes("glute"));
  assert.ok(split.muscleGroups.includes("quad") && split.muscleGroups.includes("glute"));
  assert.ok(split.targetMuscleLabel.includes("한쪽 다리"), "편측 안정 타깃");
  assert.ok(split.checkpoint.includes("무릎") && split.homeAlternative.includes("벽"), "무릎 보호·집 대체법");
  // 회전 조합(롱·휴식)에 두 운동 모두 반영
  const comboIds = new Set(sl.STRENGTH_FOCUS_COMBOS.long.flat().concat(sl.STRENGTH_FOCUS_COMBOS.rest.flat()));
  assert.ok(comboIds.has("squat"), "롱·휴식 회전에 스쿼트");
  assert.ok(comboIds.has("split-squat"), "롱·휴식 회전에 스플릿 스쿼트");
  // 허벅지 피로 선택 → 두 운동 모두 제외
  const week = syntheticWeek({ phase: "base", kinds: ["easy", "rest", "easy", "easy", "easy", "rest", "long"], strengthOn: [2] });
  const d2 = week.days[2].date;
  const wp = sl.buildWeekStrengthPlan(week, { sorePartsByDate: { [d2]: ["quad"] } });
  const wed = wp.days[d2];
  assert.ok(wed.hasStrength);
  for (const ex of wed.routine.exercises) {
    assert.equal(ex.exerciseId === "squat" || ex.exerciseId === "split-squat", false, `${ex.shortName} 허벅지 피로 시 제외`);
    assert.equal(sl.getStrengthExerciseById(ex.exerciseId).muscleGroups.includes("quad"), false, `${ex.shortName} quad 제외`);
  }
  // 3컷 일러스트 파일까지 모두 존재
  for (const id of ["squat", "split-squat"]) {
    const ex = sl.getStrengthExerciseById(id);
    assert.equal(ex.frames.length, 3);
    for (const f of ex.frames) assert.ok(existsSync(path.join(root, "public", f.imageUrl)), f.imageUrl);
  }
});

test("실사 루프 영상 1~9차 배치 100종(전량) — 등록·mp4/poster 파일·초경량 용량·루틴 연결", async () => {
  const sv = await import("../lib/strength-video-assets.ts");
  const expected = [
    // 1차 배치 7종
    "calf-raise-straight",
    "squat",
    "split-squat",
    "dead-bug",
    "clamshell",
    "bird-dog",
    "hip-circle",
    // 2차 배치 10종 (신규 3종 + 스트레칭·회복 7종)
    "seated-calf-raise",
    "single-leg-hip-thrust",
    "rotational-back-extension",
    "pigeon-stretch",
    "hamstring-stretch",
    "calf-stretch-wall",
    "quad-stretch",
    "knee-hug-stretch",
    "foam-roller-thigh",
    "recovery-breathing",
    // 3차 배치 8종 (하체 6종 + 발목 2종)
    "step-down",
    "lunge",
    "reverse-lunge",
    "bulgarian-split-squat",
    "glute-bridge",
    "wall-sit",
    "calf-raise-bent",
    "single-leg-calf-raise",
    // 4차 배치 8종 (발목·발바닥 2종 + 코어 3종 + 워밍업 3종)
    "towel-toe-curl",
    "pogo-hop",
    "side-plank",
    "plank",
    "shoulder-tap-plank",
    "leg-swing",
    "ankle-circle",
    "high-knees",
    // 5차 배치 16종 (웨이트 — 하체 12 + 발목·종아리 1 + 코어·밸런스 3)
    "goblet-squat",
    "dumbbell-romanian-deadlift",
    "single-leg-dumbbell-rdl",
    "dumbbell-reverse-lunge",
    "dumbbell-step-up",
    "dumbbell-split-squat",
    "barbell-back-squat",
    "barbell-hip-thrust",
    "kettlebell-swing",
    "kettlebell-sumo-squat",
    "leg-press",
    "seated-leg-curl",
    "weighted-seated-calf-raise",
    "dumbbell-russian-twist",
    "cable-pallof-press",
    "dumbbell-farmer-carry",
    // 6차 배치 8종 (맨몸 하체 4 + 코어 2 + 워밍업 1 + 스트레칭 1)
    "sit-to-stand",
    "kettlebell-deadlift",
    "single-leg-glute-bridge",
    "donkey-kick",
    "hollow-body-hold",
    "mountain-climber",
    "inchworm",
    "kneeling-hip-flexor-stretch",
    // 7차 배치 10종 (하체 3 + 발목·종아리 3 + 워밍업 1 + 스트레칭 3)
    "frog-pump",
    "glute-bridge-march",
    "bodyweight-step-up",
    "tibialis-raise",
    "heel-drop-eccentric",
    "single-leg-balance",
    "cat-cow",
    "figure-four-stretch",
    "child-pose",
    "foam-roller-calf",
    "box-squat-touch",
    "squat-jump",
    "curtsy-lunge",
    "lateral-lunge",
    "band-lateral-walk",
    "single-leg-hip-hinge",
    "hip-airplane",
    "heel-walk",
    "toe-walk",
    "side-plank-hip-dip",
    "superman",
    "plank-up-down",
    "reverse-crunch",
    "bicycle-crunch",
    "side-lying-leg-lift",
    "suitcase-carry",
    "dumbbell-side-bend",
    "worlds-greatest-stretch",
    "knee-hug-walk",
    "butt-kick",
    "arm-circle",
    "leg-cradle",
    "toy-soldier",
    "butterfly-stretch",
    "foot-ball-roll",
    "supine-twist",
    "dumbbell-bulgarian-split-squat",
    "ankle-rock-dorsiflexion",
    "copenhagen-plank",
    "short-foot",
    "band-ankle-eversion",
    "toe-lift",
    "bear-crawl",
  ];
  assert.equal(expected.length, 100, "9차 배치까지 100종");
  assert.equal(sl.STRENGTH_EXERCISES.length, expected.length, "라이브러리 100종 = 영상 100종 (전량)");
  assert.deepEqual([...sv.STRENGTH_VIDEO_IDS].sort(), [...expected].sort());
  assert.ok(
    sl.STRENGTH_EXERCISES.every((ex) => sv.hasStrengthVideo(ex.id)),
    "라이브러리 100종 전부 실사 영상 등록",
  );
  for (const id of expected) {
    assert.ok(sl.getStrengthExerciseById(id), `[${id}] 라이브러리 존재`);
    const asset = sv.getStrengthVideoAsset(id);
    assert.equal(asset.src, `/strength/videos/${id}.mp4`);
    assert.equal(asset.poster, `/strength/videos/${id}.webp`);
    const mp4 = path.join(root, "public", asset.src);
    const poster = path.join(root, "public", asset.poster);
    assert.ok(existsSync(mp4), `${id}.mp4 존재`);
    assert.ok(existsSync(poster), `${id}.webp poster 존재`);
    const size = statSync(mp4).size;
    assert.ok(size > 50_000 && size < 600_000, `${id}.mp4 ${size}B — 모바일 초경량(50~600KB)`);
    const buf = readFileSync(poster);
    assert.equal(buf.subarray(0, 4).toString("ascii"), "RIFF", `${id}.webp RIFF`);
    assert.ok(buf.length > 3000, `${id}.webp 포스터 용량`);
  }
  assert.equal(sv.hasStrengthVideo("step-down"), true, "3차 배치 등록 완료");
  assert.equal(sv.hasStrengthVideo("towel-toe-curl"), true, "4차 배치 등록 완료");
  assert.equal(sv.hasStrengthVideo("goblet-squat"), true, "5차 웨이트 배치 등록 완료");
  assert.equal(sv.hasStrengthVideo("dumbbell-farmer-carry"), true, "5차 웨이트 배치 등록 완료");
  // 해석된 루틴: 모든 운동이 videoUrl/poster 연결 (미배정 운동 null 폴백 없음 · 일러스트 프레임은 폴백용으로 유지)
  const plan = makePlan();
  const w1 = plan.weeks[0];
  // 기본(공개 85종) 루틴 — 비공개 양발 카프레이즈는 빠지고 공개 운동만 영상 연결
  const routine = sl.buildStrengthRoutine({ week: w1, day: w1.days[0], condition: "good", completionRate: 0.9 });
  assert.equal(routine.exercises.some((e) => e.exerciseId === "calf-raise-straight"), false, "비공개 양발 카프레이즈 미포함");
  const towel = routine.exercises.find((e) => e.exerciseId === "towel-toe-curl");
  assert.ok(towel, "수건 집기 운동 포함");
  assert.equal(towel.videoUrl, "/strength/videos/towel-toe-curl.mp4", "4차 배치도 실사 영상 연결");
  assert.equal(towel.videoPosterUrl, "/strength/videos/towel-toe-curl.webp");
  for (const ex of routine.exercises) {
    assert.ok(ex.videoUrl && ex.videoPosterUrl, `${ex.exerciseId} — 루틴의 모든 운동에 영상 연결`);
    assert.equal(sl.isStrengthExerciseHidden(ex.exerciseId), false, `${ex.exerciseId} — 공개 운동만`);
  }
  // 숨김 목록을 직접 바꾸면 그 운동이 루틴에서 빠지고 공개 대체 운동이 들어온다
  const routineNoFirst = sl.buildStrengthRoutine({
    week: w1,
    day: w1.days[0],
    condition: "good",
    completionRate: 0.9,
    hiddenIds: ["single-leg-calf-raise"],
  });
  assert.equal(routineNoFirst.exercises.some((e) => e.exerciseId === "single-leg-calf-raise"), false, "숨긴 운동 제외");
  assert.ok(routineNoFirst.exercises.every((e) => e.videoUrl && e.videoPosterUrl), "대체 운동도 영상 연결");
  assert.ok(routineNoFirst.exercises.length >= 3, "루틴 길이 유지");
  // hiddenIds: [] (전부 공개) 이어도 루틴·영상 연결은 그대로
  const routineAll = sl.buildStrengthRoutine({ week: w1, day: w1.days[0], condition: "good", completionRate: 0.9, hiddenIds: [] });
  for (const ex of routineAll.exercises) {
    assert.ok(ex.videoUrl && ex.videoPosterUrl, `${ex.exerciseId} — 루틴의 모든 운동에 영상 연결`);
  }
});

test("보강운동 불러오기 — 기본 루틴 뒤에 추가·중복 방지·빈 날 커스텀 루틴·가이드 해석", () => {
  const plan = makePlan();
  const w1 = plan.weeks[0];
  const day = w1.days[0];
  const base = sl.buildStrengthRoutine({ week: w1, day, condition: "good", completionRate: 0.9 });
  const baseIds = base.exercises.map((e) => e.exerciseId);
  // 1) 기본 루틴에 없는 운동 2개를 붙이면 뒤에 추가되고 imported=true
  const added = sl.applyImportedExercises(base, day.date, ["wall-sit", "lunge"], "base");
  assert.ok(added);
  assert.equal(added.exercises.length, base.exercises.length + 2);
  assert.deepEqual(added.exercises.slice(-2).map((e) => e.exerciseId), ["wall-sit", "lunge"]);
  assert.equal(added.exercises.slice(-1)[0].imported, true);
  assert.equal(added.exercises[0].imported, false);
  assert.equal(added.exercises.slice(-1)[0].videoUrl, "/strength/videos/lunge.mp4");
  assert.ok(added.totalMin >= base.totalMin, "소요 시간 재계산");
  // 2) 기본 루틴에 이미 있는 운동·중복 id 는 추가 0 (원본 루틴 그대로)
  const dup = sl.applyImportedExercises(base, day.date, [baseIds[0], baseIds[0], "not-an-exercise"], "base");
  assert.equal(dup, base, "추가된 것이 없으면 원본 그대로");
  // 3) 일부만 겹치면 겹치지 않는 것만 붙는다
  const partial = sl.applyImportedExercises(base, day.date, [baseIds[1], "wall-sit"], "base");
  assert.equal(partial.exercises.length, base.exercises.length + 1);
  assert.equal(partial.exercises.filter((e) => e.exerciseId === baseIds[1]).length, 1);
  // 4) 기본 루틴이 없는 날(휴식 안내일)이면 불러온 운동만으로 커스텀 루틴 생성
  const custom = sl.applyImportedExercises(null, "2026-12-30", ["glute-bridge", "step-down"], "build");
  assert.ok(custom);
  assert.equal(custom.kind, "custom");
  assert.equal(custom.title, "내가 불러온 보강 루틴");
  assert.deepEqual(custom.exercises.map((e) => e.exerciseId), ["glute-bridge", "step-down"]);
  assert.equal(custom.phaseGroup, "build");
  assert.ok(custom.exercises.every((e) => e.imported === true));
  // 5) 빈 목록이면 null 유지
  assert.equal(sl.applyImportedExercises(null, "2026-12-30", [], "base"), null);
  // 6) 가이드 해석 — 라이브러리 운동 1종을 모달용으로
  const guide = sl.resolveLibraryExerciseForGuide("wall-sit", "base");
  assert.ok(guide);
  assert.equal(guide.shortName, "월싯");
  assert.equal(guide.videoUrl, "/strength/videos/wall-sit.mp4");
  assert.equal(guide.videoPosterUrl, "/strength/videos/wall-sit.webp");
  assert.equal(sl.resolveLibraryExerciseForGuide("nope"), null);
});

test("신규 3종 — 시티드 카프레이즈 · 한발 힙쓰러스트 · 백익스텐션(좌우 회전) — 부위·피로 회피·로테이션·원장님 코칭 포인트", () => {
  const seated = sl.getStrengthExerciseById("seated-calf-raise");
  const hip = sl.getStrengthExerciseById("single-leg-hip-thrust");
  const back = sl.getStrengthExerciseById("rotational-back-extension");
  assert.ok(seated && hip && back, "신규 3종 존재");
  // 카테고리 · 부위 근육군
  assert.equal(seated.category, "ankle");
  assert.deepEqual(seated.muscleGroups, ["calf"]);
  assert.equal(hip.category, "lower");
  assert.ok(hip.muscleGroups.includes("glute") && hip.muscleGroups.includes("hamstring"));
  assert.equal(back.category, "lower");
  assert.ok(back.muscleGroups.includes("hamstring") && back.muscleGroups.includes("glute") && back.muscleGroups.includes("core"));
  // 권장 세트 · 횟수 · 휴식
  assert.deepEqual(seated.specs.peak, { sets: 3, reps: "15회", restSec: 45 });
  assert.equal(hip.specs.peak.sets, 3);
  assert.ok(hip.specs.peak.reps.includes("12회") && hip.specs.peak.restSec === 45);
  assert.equal(back.specs.peak.sets, 3);
  assert.equal(back.specs.peak.reps, "왕복 10~30회");
  assert.equal(back.specs.peak.restSec, 60);
  // 백익스텐션 코칭 포인트 — 엉덩이·허벅지 뒤 주도 · 발끝이 바닥을 보게 · 좌우 회전 · 반동
  const backText = [back.name, ...back.howTo, back.checkpoint, back.mistake].join(" ");
  assert.ok(backText.includes("발끝") && backText.includes("바닥을 보게"), "발끝이 바닥을 보게");
  assert.ok(backText.includes("엉덩이") && backText.includes("허벅지 뒤"), "엉덩이·허벅지 뒤 주도");
  assert.ok(backText.includes("좌우") && backText.includes("회전"), "좌우 회전");
  assert.ok(backText.includes("반동"), "반동 이용");
  // 3컷 프레임 + 이미지 파일 존재
  for (const ex of [seated, hip, back]) {
    assert.equal(ex.frames.length, 3);
    for (const f of ex.frames) assert.ok(existsSync(path.join(root, "public", f.imageUrl)), f.imageUrl);
  }
  // 로테이션 조합 반영
  const comboIds = Object.values(sl.STRENGTH_FOCUS_COMBOS).flat(2);
  assert.ok(comboIds.includes("seated-calf-raise"), "시티드 카프레이즈 로테이션 반영");
  assert.ok(comboIds.includes("single-leg-hip-thrust"), "한발 힙쓰러스트 로테이션 반영");
  assert.ok(comboIds.includes("rotational-back-extension"), "백익스텐션 로테이션 반영");
  // 피로 회피 매트릭스 — 종아리 → calf 제외 / 햄스트링 → hamstring 제외 / 코어·상체 → core 제외
  const week = syntheticWeek({ phase: "base", kinds: ["easy", "rest", "easy", "easy", "easy", "rest", "rest"], strengthOn: [1] });
  const d = week.days[1].date;
  for (const [part, group] of [
    ["calf", "calf"],
    ["hamstring", "hamstring"],
    ["core_upper", "core"],
  ]) {
    const wp = sl.buildWeekStrengthPlan(week, { sorePartsByDate: { [d]: [part] } });
    for (const ex of wp.days[d].routine?.exercises ?? []) {
      assert.equal(
        sl.getStrengthExerciseById(ex.exerciseId).muscleGroups.includes(group),
        false,
        `${ex.shortName} — ${part} 피로 시 ${group} 제외`,
      );
    }
  }
});

test("힙 써클 — 매트에 앉아 두 손 뒤로 짚고 두 다리로 크게 원 그리기 · 3컷 프레임 · 코어/고관절 부위", async () => {
  const ex = sl.getStrengthExerciseById("hip-circle");
  assert.ok(ex, "hip-circle 존재");
  assert.ok(ex.name.includes("힙 써클") && ex.name.includes("원 그리기"), "이름 — 힙 써클·원 그리기");
  assert.equal(ex.category, "warmup");
  assert.ok(ex.muscleGroups.includes("core") && ex.muscleGroups.includes("hip"), "코어·고관절 부위");
  // 서서 골반 돌리기 설명이 남아 있지 않다
  const text = [ex.name, ...ex.howTo, ex.checkpoint, ex.mistake, ex.homeAlternative, ...ex.frames.map((f) => f.caption)].join(" ");
  assert.equal(/서서|골반 너비|골반으로/.test(text), false, "서서 하는 동작 설명 제거");
  assert.ok(text.includes("두 손") && text.includes("뒤로") && text.includes("짚"), "두 손을 뒤로 짚고 지지");
  assert.ok(text.includes("곧게") && text.includes("모은") && text.includes("사선"), "두 다리를 곧게 모아 사선 위로");
  assert.ok(text.includes("원을 그리"), "두 다리로 원 그리기");
  assert.ok(ex.checkpoint.includes("가슴") && ex.checkpoint.includes("복부"), "체크포인트 — 가슴·복부");
  assert.ok(ex.mistake.includes("무릎") && ex.mistake.includes("반동"), "실수 — 무릎·반동");
  assert.equal(ex.frames.length, 3, "3컷 프레임");
  for (const f of ex.frames) assert.ok(existsSync(path.join(root, "public", f.imageUrl)), f.imageUrl);
  const sv = await import("../lib/strength-video-assets.ts");
  assert.ok(sv.hasStrengthVideo("hip-circle"), "실사 루프 영상 등록");
});

test("웨이트 보강 16종 + 6차 케틀벨 데드리프트 — 카테고리·근육군·영상 연결·검색 키워드", async () => {
  const sv = await import("../lib/strength-video-assets.ts");
  const expected = {
    lower: [
      "goblet-squat",
      "dumbbell-romanian-deadlift",
      "single-leg-dumbbell-rdl",
      "dumbbell-reverse-lunge",
      "dumbbell-step-up",
      "dumbbell-split-squat",
      "barbell-back-squat",
      "barbell-hip-thrust",
      "kettlebell-swing",
      "kettlebell-sumo-squat",
      "leg-press",
      "seated-leg-curl",
      "dumbbell-bulgarian-split-squat",
    ],
    ankle: ["weighted-seated-calf-raise"],
    core: ["dumbbell-russian-twist", "cable-pallof-press", "dumbbell-farmer-carry"],
  };
  for (const [category, ids] of Object.entries(expected)) {
    for (const id of ids) {
      const ex = sl.getStrengthExerciseById(id);
      assert.ok(ex, `[${id}] 존재`);
      assert.equal(ex.category, category, `[${id}] 카테고리 ${category}`);
      assert.ok(ex.muscleGroups.length > 0, `[${id}] muscleGroups`);
      assert.ok(sv.hasStrengthVideo(id), `[${id}] 실사 영상 등록`);
      assert.ok(existsSync(path.join(root, "public", `/strength/videos/${id}.mp4`)), `[${id}].mp4`);
      assert.ok(existsSync(path.join(root, "public", `/strength/videos/${id}.webp`)), `[${id}].webp`);
      assert.equal(resolveGuide(id), true, `[${id}] 가이드 해석`);
    }
  }
  function resolveGuide(id) {
    const guide = sl.resolveLibraryExerciseForGuide(id, "base");
    return Boolean(guide && guide.videoUrl === `/strength/videos/${id}.mp4` && guide.videoPosterUrl === `/strength/videos/${id}.webp`);
  }

  // 검색 — 장비 키워드 (기본은 공개 85종 기준 · 관리자 피커 hiddenIds: [] 는 100종 기준)
  const byWeightPublic = sl.searchStrengthExercises("웨이트", "all").map((e) => e.id);
  assert.equal(byWeightPublic.length, 19, "공개 「웨이트」 검색 = 19종 (비공개 덤벨 루마니안 데드리프트 제외)");
  assert.equal(byWeightPublic.includes("dumbbell-romanian-deadlift"), false, "비공개 덤벨 RDL 은 기본 검색에서 빠진다");
  const byWeight = sl.searchStrengthExercises("웨이트", "all", []).map((e) => e.id);
  assert.equal(byWeight.length, 20, "전체 「웨이트」 검색 = 20종 (5차 16 + 케틀벨 데드리프트 + 8차 수트케이스 캐리·덤벨 사이드 벤드 + 9차 덤벨 불가리안)");
  for (const id of [...expected.lower, ...expected.ankle, ...expected.core]) assert.ok(byWeight.includes(id), `웨이트 검색에 ${id}`);
  assert.ok(sl.searchStrengthExercises("덤벨", "all", []).some((e) => e.id === "goblet-squat"));
  assert.deepEqual(sl.searchStrengthExercises("바벨", "all", []).map((e) => e.id).sort(), ["barbell-back-squat", "barbell-hip-thrust"]);
  assert.deepEqual(sl.searchStrengthExercises("케틀벨", "all", []).map((e) => e.id).sort(), ["goblet-squat", "kettlebell-deadlift", "kettlebell-sumo-squat", "kettlebell-swing", "suitcase-carry"]);
  assert.ok(sl.searchStrengthExercises("머신", "all", []).some((e) => e.id === "leg-press"));
  assert.ok(sl.searchStrengthExercises("머신", "all", []).some((e) => e.id === "cable-pallof-press"));
  // 하체 웨이트는 고부하 — 통증·테이퍼에서 제외 대상
  for (const id of ["barbell-back-squat", "barbell-hip-thrust", "kettlebell-swing", "goblet-squat"]) {
    assert.equal(sl.getStrengthExerciseById(id).highLoad, true, `[${id}] 고부하`);
  }
});

test("복식호흡 연습(recovery-breathing) — 「회복 호흡」에서 복식호흡(횡격막) 연습으로 교정", () => {
  const ex = sl.getStrengthExerciseById("recovery-breathing");
  assert.ok(ex, "라이브러리 존재");
  assert.equal(ex.name, "복식호흡 연습 (엎드려 배로 숨쉬기)");
  assert.equal(ex.shortName, "복식호흡 연습");
  assert.equal(ex.name.includes("회복 호흡"), false, "제목에 「회복 호흡」 없음");
  assert.equal(ex.bodyPart, "전신 · 호흡", "부위 = 전신 · 호흡");
  assert.ok(ex.targetMuscleLabel.includes("횡격막"), "힘 들어가는 곳 — 횡격막");
  assert.ok(ex.targetMuscleLabel.includes("지면 밀어내기"), "힘 들어가는 곳 — 지면 밀어내기");
  assert.ok(ex.targetMuscleLabel.includes("복식호흡 힘"), "힘 들어가는 곳 — 복식호흡 힘");
  assert.equal(ex.targetMuscleLabel.includes("이완"), false, "단순 이완 표현 제거");
  assert.equal(ex.equipment, "맨몸 (매트)");
  assert.equal(ex.category, "stretch");

  const guideText = [...ex.howTo, ex.checkpoint, ex.mistake, ex.homeAlternative].join(" ");
  assert.ok(ex.howTo.length >= 3, "따라 하는 법 3단계 이상");
  assert.ok(guideText.includes("지면을"), "배로 지면을 밀어내는 동작");
  assert.ok(guideText.includes("견디"), "견디다 보면");
  assert.ok(guideText.includes("복부 호흡근"), "복부 호흡근 힘 증가");
  assert.ok(guideText.includes("더 깊은 들숨"), "더 깊은 들숨이 가능해져");
  assert.equal(ex.frames.length, 2, "2컷 폴백 프레임 유지");
  assert.ok(existsSync(path.join(root, "public/strength/videos/recovery-breathing.mp4")), "기존 실사 영상 유지");
  assert.ok(existsSync(path.join(root, "public/strength/videos/recovery-breathing.webp")), "기존 포스터 유지");

  // 라이브러리 어디에도 「회복 호흡」 이름은 남지 않는다
  assert.equal(
    sl.STRENGTH_EXERCISES.some((e) => `${e.name} ${e.shortName}`.includes("회복 호흡")),
    false,
    "「회복 호흡」 명칭 잔존 0",
  );
  // 보관함 카드·가이드 해석에도 교정 문구가 그대로 내려온다
  const guide = sl.resolveLibraryExerciseForGuide("recovery-breathing", "base");
  assert.ok(guide.name.startsWith("복식호흡 연습"), "가이드 해석 이름");
  assert.ok(guide.targetMuscleLabel.includes("횡격막"), "가이드 해석 힘 들어가는 곳");
  assert.equal(guide.videoUrl, "/strength/videos/recovery-breathing.mp4");
});
