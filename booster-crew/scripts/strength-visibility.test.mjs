/**
 * 크루원 「보강운동 공개/비공개(검수 85종)」 단위 테스트
 *   실행: node --test scripts/strength-visibility.test.mjs   (booster-crew 폴더에서)
 *
 *  · 기본 숨김 15종(보류 4 + 주의 11) = 정확한 ID 목록 · 라이브러리 100종 안에 모두 존재
 *  · 공개 85종 = 부위별 하체 33 · 발목/종아리 10 · 코어/골반 19 · 워밍업 12 · 스트레칭/회복 11
 *  · 검색 · 추천 루틴 · 기본 세목에서 비공개 15종 제외 (hiddenIds: [] 이면 100종 전체)
 *  · 관리자 저장값(비공개 배열) 정규화·검증 · 저장값 없음 = 기본 15종 숨김
 *  · 안전 원칙 — 비공개 15종의 영상·포스터·3컷 파일은 삭제하지 않고 그대로 유지
 *  · API /api/strength/visibility — 로그인 + 플랫폼 관리자(isPlatformAdmin) 권한 검사
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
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
const sv = await import("../lib/strength-video-assets.ts");

const HIDDEN_15 = [
  // 보류 4종
  "frog-pump",
  "bodyweight-step-up",
  "heel-drop-eccentric",
  "foam-roller-calf",
  // 주의 11종
  "calf-raise-straight",
  "pogo-hop",
  "bird-dog",
  "step-down",
  "tibialis-raise",
  "band-ankle-eversion",
  "short-foot",
  "copenhagen-plank",
  "foot-ball-roll",
  "dumbbell-romanian-deadlift",
  "recovery-breathing",
];

test("기본 숨김 15종 — 정확한 ID 목록 · 중복 0 · 라이브러리 100종 안에 모두 존재", () => {
  assert.deepEqual([...sl.DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS].sort(), [...HIDDEN_15].sort());
  assert.equal(sl.DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS.length, 15);
  assert.equal(new Set(sl.DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS).size, 15, "중복 없음");
  for (const id of HIDDEN_15) assert.ok(sl.getStrengthExerciseById(id), `[${id}] 라이브러리 원본 유지`);
  assert.equal(sl.STRENGTH_EXERCISES.length, 100, "데이터 원본은 100종 그대로 유지");
});

test("공개 85종 — 부위별 분포 · 숨김 15종은 공개 목록에서 빠진다", () => {
  const pub = sl.getPublicStrengthExercises();
  assert.equal(pub.length, 85);
  assert.equal(sl.getPublicStrengthExercises(sl.DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS).length, 85);
  const counts = {};
  for (const ex of pub) counts[ex.category] = (counts[ex.category] ?? 0) + 1;
  assert.deepEqual(counts, { lower: 33, ankle: 10, core: 19, warmup: 12, stretch: 11 });
  for (const id of HIDDEN_15) assert.equal(pub.some((e) => e.id === id), false, `${id} 비공개`);
  const hidden = sl.getHiddenStrengthExercises();
  assert.deepEqual(hidden.map((e) => e.id).sort(), [...HIDDEN_15].sort());
  // 직접 ID 조회(저장된 회원 플랜·가이드 모달)는 비공개여도 그대로 동작
  for (const id of HIDDEN_15) {
    assert.ok(sl.getStrengthExerciseById(id), `${id} 직접 조회 유지`);
    assert.ok(sl.resolveLibraryExerciseForGuide(id, "base"), `${id} 가이드 해석 유지`);
  }
  // 관리자가 전부 공개([])로 두면 100종 공개
  assert.equal(sl.getPublicStrengthExercises([]).length, 100);
  assert.equal(sl.isStrengthExerciseHidden("bird-dog"), true);
  assert.equal(sl.isStrengthExerciseHidden("bird-dog", []), false);
  assert.equal(sl.isStrengthExerciseHidden("squat"), false);
});

test("검색 — 기본은 공개 85종만 · hiddenIds: [] 는 100종 전체", () => {
  assert.equal(sl.searchStrengthExercises("", "all").length, 85);
  assert.equal(sl.searchStrengthExercises("", "all", []).length, 100);
  for (const id of HIDDEN_15) {
    const ex = sl.getStrengthExerciseById(id);
    const found = sl.searchStrengthExercises(ex.name, "all");
    assert.equal(found.some((e) => e.id === id), false, `${id} 기본 검색에서 제외`);
  }
  const all = sl.searchStrengthExercises("", "all", []);
  for (const id of HIDDEN_15) assert.ok(all.some((e) => e.id === id), `${id} 전체 검색에는 포함`);
});

test("기본 세목(defaultStrengthPlanForDay) — 비공개 15종 제외 · hiddenIds: [] 이면 기존 그대로", () => {
  const runDay = { kind: "easy", isRace: false, strength: null };
  const lib = sl.defaultStrengthPlanForDay({ phase: "base", index: 1 }, runDay);
  assert.ok(lib.length >= 3);
  for (const it of lib) assert.equal(HIDDEN_15.includes(it.exerciseId), false, `${it.exerciseId} 기본 세목 제외`);
  const all = sl.defaultStrengthPlanForDay({ phase: "base", index: 1 }, runDay, []);
  assert.ok(all.length >= lib.length, "전부 공개면 기본 세목도 그대로");
});

test("추천 주간 루틴 — 어떤 주차에서도 비공개 15종이 뜨지 않는다", () => {
  const plan = tp.buildTrainingPlan({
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
  });
  for (const condition of ["good", "normal", "tired", "pain"]) {
    for (const part of [null, "calf", "quad", "hamstring", "core_upper", "sore_all"]) {
      let prevLast = null;
      let prevKinds = [];
      for (const w of plan.weeks) {
        const wp = sl.buildWeekStrengthPlan(w, {
          condition,
          prevLastStrengthDate: prevLast,
          prevDayKinds: prevKinds,
          sorePartsByDate: part
            ? { [w.days[0].date]: [part], [w.days[3].date]: [part] }
            : undefined,
        });
        for (const d of Object.values(wp.days)) {
          for (const ex of d.routine?.exercises ?? []) {
            if (!ex.exerciseId) continue;
            assert.equal(HIDDEN_15.includes(ex.exerciseId), false, `[${condition}/${part ?? "none"}] ${ex.exerciseId} 비공개 노출`);
          }
        }
        prevLast = wp.lastStrengthDate;
        prevKinds = w.days.slice(-3).map((d) => d.kind);
      }
    }
  }
  // 관리자가 특정 공개 운동을 비공개로 지정하면 그 운동이 로테이션에서 즉시 빠진다
  const w1 = plan.weeks[0];
  const base = sl.buildWeekStrengthPlan(w1, { condition: "good" });
  const baseIds = Object.values(base.days).flatMap((d) => d.routine?.exercises.map((e) => e.exerciseId) ?? []);
  assert.ok(baseIds.includes("single-leg-calf-raise"), "기본 로테이션에 한 발 카프레이즈 포함");
  const custom = sl.buildWeekStrengthPlan(w1, { hiddenIds: ["single-leg-calf-raise"], condition: "good" });
  const customIds = Object.values(custom.days).flatMap((d) => d.routine?.exercises.map((e) => e.exerciseId) ?? []);
  assert.equal(customIds.includes("single-leg-calf-raise"), false, "관리자가 숨긴 운동은 루틴에서 제외");
  // 전부 공개([]) — 비공개 기본값과 무관하게 공개 100종 어디서나 선택 가능
  const allOpen = sl.buildWeekStrengthPlan(w1, { hiddenIds: [], condition: "good" });
  for (const d of Object.values(allOpen.days)) {
    for (const ex of d.routine?.exercises ?? []) assert.ok(sl.getStrengthExerciseById(ex.exerciseId), "공개 100종 범위");
  }
});

test("관리자 저장값 해석 — 없으면 기본 15종 숨김 · 배열은 정규화 · 모르는 값은 무시", () => {
  assert.deepEqual(sl.resolveHiddenStrengthExerciseIdsSetting(undefined), [...HIDDEN_15]);
  assert.deepEqual(sl.resolveHiddenStrengthExerciseIdsSetting(null), [...HIDDEN_15]);
  assert.deepEqual(sl.resolveHiddenStrengthExerciseIdsSetting([]), [], "빈 배열 = 전부 공개");
  assert.deepEqual(sl.resolveHiddenStrengthExerciseIdsSetting(["bird-dog", "bird-dog", "nope", 3]), ["bird-dog"]);
  assert.deepEqual(sl.resolveHiddenStrengthExerciseIdsSetting({ hiddenIds: ["squat"] }), ["squat"]);
  assert.deepEqual(sl.resolveHiddenStrengthExerciseIdsSetting("broken"), [...HIDDEN_15], "깨진 값은 안전하게 기본 숨김");
  assert.equal(sl.STRENGTH_HIDDEN_EXERCISE_SETTING_KEY, "strength_hidden_exercise_ids");
});

test("관리자 저장 요청 검증 — 배열만 · 모르는 id 는 거절 · 중복은 정리", () => {
  assert.deepEqual(sl.validateHiddenStrengthExerciseIdsInput(["step-down", "step-down"]), {
    ok: true,
    hiddenIds: ["step-down"],
  });
  assert.deepEqual(sl.validateHiddenStrengthExerciseIdsInput([]), { ok: true, hiddenIds: [] });
  assert.equal(sl.validateHiddenStrengthExerciseIdsInput(null).ok, false);
  assert.equal(sl.validateHiddenStrengthExerciseIdsInput("bird-dog").ok, false);
  assert.equal(sl.validateHiddenStrengthExerciseIdsInput(["bird-dog", "not-a-real-id"]).ok, false);
  assert.equal(sl.validateHiddenStrengthExerciseIdsInput([123]).ok, false);
});

test("자산 보존 — 비공개 15종의 영상·포스터·3컷 webp 파일은 삭제하지 않는다", () => {
  for (const id of HIDDEN_15) {
    assert.ok(sv.hasStrengthVideo(id), `${id} 영상 등록 유지`);
    const mp4 = path.join(root, "public", "strength", "videos", `${id}.mp4`);
    const poster = path.join(root, "public", "strength", "videos", `${id}.webp`);
    assert.ok(existsSync(mp4), `${id}.mp4 유지`);
    assert.ok(existsSync(poster), `${id}.webp 포스터 유지`);
    const ex = sl.getStrengthExerciseById(id);
    for (const f of ex.frames) {
      assert.ok(existsSync(path.join(root, "public", f.imageUrl)), `${id} ${f.imageUrl} 유지`);
    }
  }
});

test("API /api/strength/visibility — 쓰기는 로그인 + 플랫폼 관리자(isPlatformAdmin)만 · 저장 키 단일 상수", () => {
  const route = readFileSync(path.join(root, "app/api/strength/visibility/route.ts"), "utf8");
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /requireSession\(\)/);
  assert.match(route, /isPlatformAdmin\(auth\.session\.member\)/);
  assert.match(route, /"플랫폼 관리자만 보강운동 공개 설정을 바꿀 수 있습니다\."/);
  assert.match(route, /saveStrengthHiddenExerciseIds/);
  assert.match(route, /loadStrengthHiddenExerciseIds/);
  const server = readFileSync(path.join(root, "lib/strength-visibility-server.ts"), "utf8");
  assert.match(server, /crew_site_settings/);
  assert.match(server, /STRENGTH_HIDDEN_EXERCISE_SETTING_KEY/);
  // /strength 보관함(관리자) — 공개 관리 패널·토글·저장 + 서버 페이지가 저장값을 내려보낸다
  const page = readFileSync(path.join(root, "app/(vdot)/strength/page.tsx"), "utf8");
  assert.match(page, /loadStrengthHiddenExerciseIds/);
  assert.match(page, /initialHiddenIds=\{visibilityLoad\.hiddenIds\}/);
  const view = readFileSync(path.join(root, "components/strength-video-library.tsx"), "utf8");
  assert.match(view, /data-testid="strength-library-manage-btn"/);
  assert.match(view, /data-testid="strength-library-visibility-panel"/);
  assert.match(view, /data-testid={`strength-library-visibility-toggle-\$\{e\.id\}`}/);
  assert.match(view, /data-testid="strength-library-visibility-save"/);
  assert.match(view, /\/api\/strength\/visibility/);
  // 회원 /my-plan — 서버가 저장값(없으면 기본 15종)을 읽어 추천 루틴에 전달
  const myPlan = readFileSync(path.join(root, "app/(vdot)/my-plan/page.tsx"), "utf8");
  assert.match(myPlan, /loadHiddenStrengthExerciseIdsForMembers/);
  assert.match(myPlan, /initialHiddenIds=\{hiddenIds\}/);
  const myPlanView = readFileSync(path.join(root, "components/my-plan-view.tsx"), "utf8");
  assert.match(myPlanView, /hiddenIds: initialHiddenIds/);
});
