/**
 * 크루원 「오늘의 영양 팁」 — 스포츠영양학 기반 세션 타입별 매핑 단위 테스트
 *   실행: node --test scripts/session-nutrition-tips.test.mjs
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

const nt = await import("../lib/session-nutrition-tips.ts");

test("모든 세션 타입 → 영양 팁 키 매핑 (이지/회복 · 품질 · LSD · 휴식 · 테이퍼 · 레이스)", () => {
  assert.equal(nt.nutritionTipKeyFor({ kind: "easy" }), "easy");
  assert.equal(nt.nutritionTipKeyFor({ kind: "recovery" }), "easy");
  for (const k of ["tempo", "threshold", "interval", "speed", "hills"]) {
    assert.equal(nt.nutritionTipKeyFor({ kind: k }), "quality", `${k} → quality`);
  }
  assert.equal(nt.nutritionTipKeyFor({ kind: "long" }), "long");
  assert.equal(nt.nutritionTipKeyFor({ kind: "rest" }), "rest");
  assert.equal(nt.nutritionTipKeyFor({ kind: "easy" }, "taper"), "taper", "테이퍼 주간 러닝일 → taper");
  assert.equal(nt.nutritionTipKeyFor({ kind: "rest" }, "taper"), "rest", "테이퍼 주간 휴식일 → rest");
  assert.equal(nt.nutritionTipKeyFor({ kind: "race", isRace: true }), "race");
  assert.equal(nt.nutritionTipKeyFor({ kind: "easy", isRace: true }), "race");
  assert.equal(nt.nutritionTipForDay(null), null);
  for (const key of ["easy", "quality", "long", "rest", "taper", "race"]) {
    const tip = nt.NUTRITION_TIPS[key];
    assert.ok(tip.headline.length >= 20, `${key} 1줄 요약`);
    assert.ok(Array.isArray(tip.details) && tip.details.length >= 2 && tip.details.length <= 3, `${key} 근거 2~3줄`);
    assert.ok(tip.note && tip.note.length >= 10, `${key} 참고 1줄`);
    assert.ok(!/https?:\/\//.test(JSON.stringify(tip)), "외부 링크 없음");
  }
});

test("스포츠영양학 핵심 수치 — 품질 3:1 · LSD 45~60분 30~60g · 테이퍼 저섬유질", () => {
  const q = nt.NUTRITION_TIPS.quality;
  assert.ok(q.headline.includes("3:1") && q.headline.includes("30~45분"));
  assert.ok(q.details.join(" ").includes("2~3시간"));
  const l = nt.NUTRITION_TIPS.long;
  assert.ok(l.headline.includes("45~60분") && l.headline.includes("30~60g"));
  assert.ok(l.details.join(" ").includes("전해질") || l.details.join(" ").includes("나트륨"));
  assert.ok(l.note.includes("위장") && l.note.includes("테스트"));
  const t = nt.NUTRITION_TIPS.taper;
  assert.ok(t.headline.includes("저섬유질"));
  assert.ok(t.details.join(" ").includes("카보로딩"));
  assert.ok(nt.NUTRITION_TIPS.race.note.includes("새 음식") && nt.NUTRITION_TIPS.race.note.includes("금지"));
  const e = nt.NUTRITION_TIPS.easy;
  assert.ok(e.headline.includes("공복") && e.headline.includes("평소 집밥"));
  const r = nt.NUTRITION_TIPS.rest;
  assert.ok(r.headline.includes("두부") && r.headline.includes("단백질"));
});

test("한국식 메뉴 위주 — 흰쌀밥·주먹밥·삼각김밥·우동·칼국수·설렁탕·양갱 등 현실 메뉴 포함", () => {
  const quality = JSON.stringify(nt.NUTRITION_TIPS.quality);
  assert.ok(quality.includes("흰쌀밥") && quality.includes("주먹밥") && quality.includes("식빵") && quality.includes("바나나"));
  assert.ok(quality.includes("삼각김밥") && quality.includes("두유") && quality.includes("미숫가루"));
  assert.ok(quality.includes("제육") && quality.includes("덮밥") && quality.includes("국밥") && quality.includes("된장찌개"));
  const long = JSON.stringify(nt.NUTRITION_TIPS.long);
  assert.ok(long.includes("계란찜") && long.includes("김") && long.includes("우동") && long.includes("칼국수"));
  assert.ok(long.includes("양갱") && long.includes("바나나") && long.includes("이온음료"));
  assert.ok(long.includes("설렁탕") && long.includes("순대국밥") && long.includes("닭곰탕"));
  const taper = JSON.stringify(nt.NUTRITION_TIPS.taper);
  assert.ok(taper.includes("흰쌀밥") && taper.includes("우동") && taper.includes("카스테라") && taper.includes("바나나"));
  assert.ok(taper.includes("생채소") && taper.includes("매운"));
  const easy = JSON.stringify(nt.NUTRITION_TIPS.easy);
  assert.ok(easy.includes("집밥") && easy.includes("보리차") && easy.includes("계란") && easy.includes("두부"));
  const rest = JSON.stringify(nt.NUTRITION_TIPS.rest);
  assert.ok(rest.includes("나물") && rest.includes("생선") && rest.includes("두부"));
});
