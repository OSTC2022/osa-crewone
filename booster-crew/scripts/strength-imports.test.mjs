/**
 * lib/strength-imports.ts 단위 테스트 — 보강운동 불러오기 localStorage 저장 로직
 *   실행: node --test scripts/strength-imports.test.mjs   (booster-crew 폴더에서)
 *
 *  · 저장 키: crewone:strength-imports:{memberId}  (userId + 날짜 단위)
 *  · 깨진 JSON·비정상 날짜·라이브러리에 없는 id 는 조용히 정리
 *  · 같은 운동 중복 추가 0 · 날짜별 독립 · 제거 후 빈 날짜 키 삭제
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

const si = await import("../lib/strength-imports.ts");

test("저장 키 — userId 기준 crewone:strength-imports:{id}, 빈 값은 guest", () => {
  assert.equal(si.strengthImportsStorageKey("member-123"), "crewone:strength-imports:member-123");
  assert.equal(si.strengthImportsStorageKey("  abc  "), "crewone:strength-imports:abc");
  assert.equal(si.strengthImportsStorageKey(null), "crewone:strength-imports:guest");
  assert.equal(si.strengthImportsStorageKey(""), "crewone:strength-imports:guest");
});

test("parseStrengthImports — 깨진 값·비정상 날짜·없는 운동 id 정리", () => {
  assert.deepEqual(si.parseStrengthImports(null), {});
  assert.deepEqual(si.parseStrengthImports("not json"), {});
  assert.deepEqual(si.parseStrengthImports("[1,2,3]"), {});
  const parsed = si.parseStrengthImports(
    JSON.stringify({
      "2026-12-29": ["wall-sit", "wall-sit", "lunge", "not-an-exercise", 123],
      "bad-date": ["wall-sit"],
      "2026-12-30": [],
      "2026-12-31": "wall-sit",
    }),
  );
  assert.deepEqual(parsed, { "2026-12-29": ["wall-sit", "lunge"] });
});

test("addStrengthImports — 날짜별 추가 · 중복 추가 0 · 날짜 독립", () => {
  let map = {};
  map = si.addStrengthImports(map, "2026-12-29", ["wall-sit", "lunge"]);
  assert.deepEqual(map, { "2026-12-29": ["wall-sit", "lunge"] });
  // 같은 날 다시 추가해도 중복 0 · 새 배열 반환 안 함(원본 그대로)
  const same = si.addStrengthImports(map, "2026-12-29", ["wall-sit"]);
  assert.equal(same, map);
  // 다른 날은 독립
  map = si.addStrengthImports(map, "2026-12-30", ["glute-bridge"]);
  assert.deepEqual(map, { "2026-12-29": ["wall-sit", "lunge"], "2026-12-30": ["glute-bridge"] });
  // 라이브러리에 없는 id·잘못된 날짜는 무시
  assert.equal(si.addStrengthImports(map, "2026-12-29", ["nope"]), map);
  assert.equal(si.addStrengthImports(map, "bad", ["wall-sit"]), map);
  // 원본 불변
  assert.deepEqual(map["2026-12-29"], ["wall-sit", "lunge"]);
});

test("removeStrengthImport — 제거 후 빈 날짜 키 삭제 · 없는 id 는 그대로", () => {
  const map = { "2026-12-29": ["wall-sit", "lunge"], "2026-12-30": ["glute-bridge"] };
  const afterOne = si.removeStrengthImport(map, "2026-12-29", "wall-sit");
  assert.deepEqual(afterOne, { "2026-12-29": ["lunge"], "2026-12-30": ["glute-bridge"] });
  const afterAll = si.removeStrengthImport(afterOne, "2026-12-29", "lunge");
  assert.deepEqual(afterAll, { "2026-12-30": ["glute-bridge"] });
  assert.equal(si.removeStrengthImport(afterAll, "2026-12-30", "nope"), afterAll);
  // 원본 불변
  assert.deepEqual(map["2026-12-29"], ["wall-sit", "lunge"]);
});
