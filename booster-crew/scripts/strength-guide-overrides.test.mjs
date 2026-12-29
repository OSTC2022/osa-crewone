/**
 * lib/strength-guide-overrides.ts 단위 테스트 — 자세 가이드 관리자 글 수정(오버라이드) 순수 로직
 *   실행: node --test scripts/strength-guide-overrides.test.mjs   (booster-crew 폴더에서)
 *
 *  · 검증: 빈 값·상한 초과·범위 밖 숫자·잘못된 단계 목록 거절 (한국어 안내)
 *  · 저장값 정규화: { overrides: { [id]: {...} } } — 잘못된 항목은 조용히 버림 (절대 throw 없음)
 *  · 적용: 원본 불변 · 수정한 필드만 덮어쓰기 · 모달 운동/루틴 운동/보관함 카드 모두 지원
 *  · 편집 폼: 화면에 보이던 값과 비교해 "바뀐 필드만" 저장 · 기존 수정값은 유지
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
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

const lib = await import("../lib/strength-guide-overrides.ts");
const sl = await import("../lib/training-strength-library.ts");
const vl = await import("../lib/strength-video-library.ts");

/* ------------------------------------------------------------------ */
/*  검증                                                               */
/* ------------------------------------------------------------------ */

test("validate — 올바른 수정값은 다듬어서 통과 (앞뒤 공백 제거 · 줄바꿈 정리)", () => {
  const res = lib.validateStrengthGuideOverrideInput({
    name: "  복식호흡 연습 (엎드려 배로 숨쉬기)  ",
    checkpoint: "배로 지면을 밀어내며 버텨요\r\n어깨 힘은 빼고요",
    howTo: [" 1단계 ", "2단계"],
    sets: 3,
    restSec: 15,
  });
  assert.equal(res.ok, true);
  assert.equal(res.value.name, "복식호흡 연습 (엎드려 배로 숨쉬기)");
  assert.equal(res.value.checkpoint, "배로 지면을 밀어내며 버텨요\n어깨 힘은 빼고요");
  assert.deepEqual(res.value.howTo, ["1단계", "2단계"]);
  assert.equal(res.value.sets, 3);
  assert.equal(res.value.restSec, 15);
  // 건드리지 않은 필드는 담지 않는다
  assert.equal("shortName" in res.value, false);
  assert.equal("mistake" in res.value, false);
});

test("validate — 잘못된 입력은 한국어 안내와 함께 거절한다", () => {
  const bad = [
    [null, /수정할 내용이 없어요/],
    [[], /수정할 내용이 없어요/],
    [{}, /수정할 내용이 없어요/],
    [{ foo: "bar" }, /수정할 내용이 없어요/],
    [{ name: "" }, /제목을\(를\) 비워 둘 수 없어요/],
    [{ name: "   " }, /제목을\(를\) 비워 둘 수 없어요/],
    [{ name: 123 }, /제목 값을 확인해 주세요/],
    [{ name: "가".repeat(81) }, /제목은\(는\) 80자 이내/],
    [{ checkpoint: "가".repeat(301) }, /핵심 체크포인트은\(는\) 300자 이내/],
    [{ howTo: [] }, /따라 하는 법은 1단계 이상/],
    [{ howTo: ["1", "2", "3", "4", "5", "6", "7", "8", "9"] }, /최대 8단계/],
    [{ howTo: ["1단계", "  "] }, /따라 하는 법 단계를 비워 둘 수 없어요/],
    [{ howTo: ["가".repeat(301)] }, /한 줄에 300자 이내/],
    [{ howTo: "문자열" }, /따라 하는 법 단계를 확인해 주세요/],
    [{ sets: 0 }, /세트 수는 1~20 사이 숫자/],
    [{ sets: 21 }, /세트 수는 1~20 사이 숫자/],
    [{ sets: 1.5 }, /세트 수는 1~20 사이 숫자/],
    [{ sets: "3" }, /세트 수는 1~20 사이 숫자/],
    [{ restSec: -1 }, /휴식은 0~600초 사이 숫자/],
    [{ restSec: 601 }, /휴식은 0~600초 사이 숫자/],
  ];
  for (const [input, pattern] of bad) {
    const res = lib.validateStrengthGuideOverrideInput(input);
    assert.equal(res.ok, false, `거절되어야 함: ${JSON.stringify(input)}`);
    assert.match(res.error, pattern);
  }
});

test("validate — 경계값은 통과 (80자 제목 · 8단계 · 300자 체크포인트 · 세트 1/20 · 휴식 0/600)", () => {
  const res = lib.validateStrengthGuideOverrideInput({
    name: "가".repeat(80),
    howTo: Array.from({ length: 8 }, (_, i) => `${i + 1}단계`),
    checkpoint: "나".repeat(300),
    sets: 20,
    restSec: 600,
  });
  assert.equal(res.ok, true);
  assert.equal(res.value.name.length, 80);
  assert.equal(res.value.howTo.length, 8);
  assert.equal(lib.validateStrengthGuideOverrideInput({ sets: 1, restSec: 0 }).ok, true);
});

/* ------------------------------------------------------------------ */
/*  저장값 정규화                                                       */
/* ------------------------------------------------------------------ */

test("정규화 — { overrides: { [id]: {...} } } 형태만 읽고 잘못된 항목·값은 조용히 버린다", () => {
  const normalized = lib.normalizeStrengthGuideOverridesSetting({
    overrides: {
      "recovery-breathing": { name: "복식호흡 연습", checkpoint: "지면을 밀어내며 버텨요" },
      "bad-entry": { name: "" },
      "bad-number": { sets: 99 },
      "not-object": "문자열",
    },
  });
  assert.deepEqual(Object.keys(normalized).sort(), ["recovery-breathing"]);
  assert.equal(normalized["recovery-breathing"].name, "복식호흡 연습");

  // 어떤 형태가 와도 throw 없이 빈 맵
  for (const weird of [null, undefined, "x", 42, [], {}, { overrides: null }, { overrides: [] }, { overrides: "x" }]) {
    assert.deepEqual(lib.normalizeStrengthGuideOverridesSetting(weird), {});
  }
});

test("저장 값 래퍼 — strengthGuideOverridesSettingValue → normalizeSetting 왕복", () => {
  const overrides = { "recovery-breathing": { name: "복식호흡 연습", howTo: ["1", "2"] } };
  const value = lib.strengthGuideOverridesSettingValue(overrides);
  assert.deepEqual(Object.keys(value), ["overrides"]);
  assert.deepEqual(lib.normalizeStrengthGuideOverridesSetting(value), overrides);
  assert.equal(lib.STRENGTH_GUIDE_OVERRIDES_SETTING_KEY, "strength_guide_overrides");
});

/* ------------------------------------------------------------------ */
/*  적용 (모달 운동 · 루틴 운동 · 보관함 카드)                           */
/* ------------------------------------------------------------------ */

test("적용 — 수정한 필드만 덮어쓰고 원본은 그대로 둔다", () => {
  const base = sl.resolveLibraryExerciseForGuide("recovery-breathing", "base");
  assert.ok(base, "라이브러리 해석");
  const snapshot = JSON.stringify(base);
  const override = {
    name: "복식호흡 연습 (수정 제목)",
    bodyPart: "전신 · 호흡",
    targetMuscleLabel: "복부 · 횡격막 (수정)",
    sets: 3,
    reps: "8회 호흡",
    restSec: 30,
    howTo: ["첫 단계", "둘째 단계"],
  };
  const applied = lib.applyStrengthGuideOverride(base, override);
  assert.equal(JSON.stringify(base), snapshot, "원본 불변");
  assert.notEqual(applied, base);
  assert.equal(applied.name, "복식호흡 연습 (수정 제목)");
  assert.equal(applied.sets, 3);
  assert.equal(applied.restSec, 30);
  assert.deepEqual(applied.howTo, ["첫 단계", "둘째 단계"]);
  assert.equal(applied.loadBadgeLabel, "힘 들어가는 곳: 복부 · 횡격막 (수정)");
  // 손대지 않은 필드는 기본값 유지
  assert.equal(applied.checkpoint, base.checkpoint);
  assert.equal(applied.mistake, base.mistake);
  assert.equal(applied.shortName, base.shortName);
  assert.equal(applied.equipment, base.equipment);
  assert.equal(applied.videoUrl, base.videoUrl);
  // howTo 배열은 복사본 — 원본 배열과 분리
  applied.howTo.push("셋째");
  assert.equal(base.howTo.includes("셋째"), false);
});

test("적용 — 수정값이 없으면 같은 객체를 그대로 돌려준다", () => {
  const base = sl.resolveLibraryExerciseForGuide("recovery-breathing", "base");
  assert.equal(lib.applyStrengthGuideOverride(base, null), base);
  assert.equal(lib.applyStrengthGuideOverride(base, undefined), base);
  assert.equal(lib.applyStrengthGuideOverride(base, {}), base);
  assert.equal(lib.hasStrengthGuideOverride({}), false);
  assert.equal(lib.hasStrengthGuideOverride(null), false);
  assert.equal(lib.hasStrengthGuideOverride({ name: "x" }), true);
  assert.equal(lib.hasStrengthGuideOverride({ howTo: [] }), false);
});

test("적용 — 보관함 카드(/strength 그리드) 목록: 바뀐 카드만 새 객체, 나머지 그대로", () => {
  const entries = vl.buildStrengthLibraryEntries();
  const target = entries.find((e) => e.id === "recovery-breathing");
  assert.ok(target);
  const applied = lib.applyStrengthGuideOverridesToLibraryEntries(entries, {
    "recovery-breathing": { shortName: "복식호흡", bodyPart: "전신 · 호흡", sets: 4, reps: "10회 호흡" },
  });
  const updated = applied.find((e) => e.id === "recovery-breathing");
  assert.equal(updated.shortName, "복식호흡");
  assert.equal(updated.bodyPart, "전신 · 호흡");
  assert.equal(updated.sets, 4);
  assert.equal(updated.reps, "10회 호흡");
  assert.equal(updated.targetMuscleLabel, target.targetMuscleLabel, "손대지 않은 필드 유지");
  assert.equal(updated.videoUrl, target.videoUrl);
  assert.equal(applied.length, entries.length);
  // 바뀌지 않은 카드·배열은 같은 참조 (불필요한 재렌더 방지)
  assert.equal(applied.find((e) => e.id === "squat"), entries.find((e) => e.id === "squat"));
  assert.equal(lib.applyStrengthGuideOverridesToLibraryEntries(entries, {}), entries);
  assert.equal(lib.applyStrengthGuideOverridesToLibraryEntries(entries, { "no-such-id": { name: "x" } }), entries);
  // 보관함 카드에는 howTo 필드가 없으니 howTo 수정은 카드에 덧붙지 않는다
  const withHowTo = lib.applyStrengthGuideOverridesToLibraryEntries(entries, { "recovery-breathing": { howTo: ["하나"] } });
  assert.equal("howTo" in withHowTo.find((e) => e.id === "recovery-breathing"), false);
});

test("적용 — 검색(필터)도 고친 이름·부위를 따라간다", () => {
  const entries = vl.buildStrengthLibraryEntries();
  const applied = lib.applyStrengthGuideOverridesToLibraryEntries(entries, {
    "recovery-breathing": { shortName: "복식호흡", bodyPart: "전신 · 호흡" },
  });
  assert.equal(vl.filterStrengthLibraryEntries(applied, "복식호흡", "all").length, 1);
  assert.equal(vl.filterStrengthLibraryEntries(applied, "복식호흡", "all")[0].id, "recovery-breathing");
  assert.equal(vl.filterStrengthLibraryEntries(entries, "복식호흡", "all").length, 1, "기본 문구에도 복식호흡 연습이 이미 있음");
});

/* ------------------------------------------------------------------ */
/*  편집 폼(draft) → 오버라이드                                          */
/* ------------------------------------------------------------------ */

const baseExercise = () => sl.resolveLibraryExerciseForGuide("recovery-breathing", "base");

test("draft — 화면에 보이던 값에서 그대로 초기화된다", () => {
  const ex = baseExercise();
  const draft = lib.guideDraftFromExercise(ex);
  assert.equal(draft.name, ex.name);
  assert.equal(draft.sets, String(ex.sets));
  assert.equal(draft.restSec, String(ex.restSec));
  assert.deepEqual(draft.howTo, [...ex.howTo]);
});

test("draft → override — 변경 없음이면 changed=false · 저장할 필드 0", () => {
  const ex = baseExercise();
  const displayed = lib.guideDraftFromExercise(ex);
  const res = lib.buildStrengthGuideOverrideFromDraft(displayed, { ...displayed }, null);
  assert.equal(res.ok, true);
  assert.equal(res.changed, false);
});

test("draft → override — 바뀐 필드만 담는다 (제목 · 세트 · 단계 · 체크포인트)", () => {
  const ex = baseExercise();
  const displayed = lib.guideDraftFromExercise(ex);
  const draft = {
    ...displayed,
    name: "복식호흡 연습 (새 제목)",
    sets: "3",
    restSec: "30",
    howTo: [...displayed.howTo, "새 단계 추가"],
    checkpoint: "새 체크포인트",
  };
  const res = lib.buildStrengthGuideOverrideFromDraft(displayed, draft, null);
  assert.equal(res.ok, true);
  assert.equal(res.changed, true);
  assert.deepEqual(res.override, {
    name: "복식호흡 연습 (새 제목)",
    sets: 3,
    restSec: 30,
    howTo: draft.howTo,
    checkpoint: "새 체크포인트",
  });
  // 서버 검증을 그대로 통과한다
  assert.deepEqual(lib.validateStrengthGuideOverrideInput(res.override), { ok: true, value: res.override });
});

test("draft → override — 기존 수정값의 다른 필드는 유지된다 (한 번 더 고쳐도 앞 수정 유지)", () => {
  const existing = { name: "기존 수정 제목", mistake: "기존 실수 문구" };
  const ex = lib.applyStrengthGuideOverride(baseExercise(), existing);
  const displayed = lib.guideDraftFromExercise(ex);
  assert.equal(displayed.name, "기존 수정 제목");
  const draft = { ...displayed, checkpoint: "두 번째 수정" };
  const res = lib.buildStrengthGuideOverrideFromDraft(displayed, draft, existing);
  assert.equal(res.ok, true);
  assert.deepEqual(res.override, { name: "기존 수정 제목", mistake: "기존 실수 문구", checkpoint: "두 번째 수정" });
});

test("draft → override — 잘못된 숫자·빈 문구·빈 단계는 안내와 함께 거절", () => {
  const ex = baseExercise();
  const displayed = lib.guideDraftFromExercise(ex);
  const cases = [
    [{ ...displayed, sets: "abc" }, /세트 수는 1~20 사이 숫자/],
    [{ ...displayed, sets: "0" }, /세트 수는 1~20 사이 숫자/],
    [{ ...displayed, sets: "3.5" }, /세트 수는 1~20 사이 숫자/],
    [{ ...displayed, restSec: "601" }, /휴식은 0~600초 사이 숫자/],
    [{ ...displayed, restSec: "" }, /휴식은 0~600초 사이 숫자/],
    [{ ...displayed, name: "  " }, /제목을\(를\) 비워 둘 수 없어요/],
    [{ ...displayed, howTo: [] }, /따라 하는 법은 1단계 이상/],
    [{ ...displayed, howTo: ["1단계", "   "] }, /따라 하는 법 단계를 비워 둘 수 없어요/],
    [{ ...displayed, howTo: Array.from({ length: 9 }, (_, i) => `${i + 1}단계`) }, /최대 8단계/],
    [{ ...displayed, checkpoint: "가".repeat(301) }, /300자 이내/],
  ];
  for (const [draft, pattern] of cases) {
    const res = lib.buildStrengthGuideOverrideFromDraft(displayed, draft, null);
    assert.equal(res.ok, false);
    assert.match(res.error, pattern);
  }
});

test("draft → override — 따라 하는 법에서 단계를 지우면 목록이 줄어든다", () => {
  const ex = baseExercise();
  const displayed = lib.guideDraftFromExercise(ex);
  const draft = { ...displayed, howTo: displayed.howTo.slice(0, 2) };
  const res = lib.buildStrengthGuideOverrideFromDraft(displayed, draft, null);
  assert.equal(res.ok, true);
  assert.equal(res.changed, true);
  assert.equal(res.override.howTo.length, 2);
  assert.deepEqual(res.override.howTo, displayed.howTo.slice(0, 2));
});

test("필드 라벨 — 안내용 라벨이 비어 있지 않다", () => {
  for (const field of lib.STRENGTH_GUIDE_OVERRIDE_FIELDS) {
    const label = lib.strengthGuideFieldLabel(field);
    assert.ok(label && label.length >= 2, `${field} 라벨`);
  }
  assert.equal(lib.strengthGuideFieldLabel("howTo"), "따라 하는 법");
  assert.equal(lib.strengthGuideFieldLabel("restSec"), "휴식(초)");
});
