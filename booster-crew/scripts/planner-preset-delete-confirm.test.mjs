/**
 * 크루원 맞춤형 훈련 생성기(/pace/planner) — 프리셋 삭제 확인 안전장치 소스 검증
 *   실행: node --test scripts/planner-preset-delete-confirm.test.mjs   (booster-crew 폴더에서)
 *
 *  · 프리셋 목록의 × 버튼을 한 번 누르면 바로 지워지지 않고 확인 모달을 거친다.
 *  · 확인 모달: 프리셋 이름 · 삭제 경고 · [취소]/[삭제] 두 버튼 · CrewModal(브라우저 window.confirm 아님).
 *  · [취소]·바깥 클릭·Esc → 아무 것도 지우지 않고 닫힘, [삭제] → onDeletePreset(id) 실행 후 닫힘.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const form = readFileSync(path.join(root, "components/training-planner/planner-form.tsx"), "utf8");

test("프리셋 × 버튼 — 바로 삭제하지 않고 확인 모달(pendingDelete)만 연다", () => {
  // × 버튼: aria-label 유지 · data-testid · onClick → setPendingDelete(p)
  assert.match(form, /aria-label=\{`\$\{p\.name\} 삭제`\}/);
  assert.match(form, /data-testid=\{`preset-delete-\$\{p\.id\}`\}/);
  assert.match(form, /onClick=\{\(\) => setPendingDelete\(p\)\}/);
  // 예전처럼 × 클릭으로 곧장 지우지 않는다
  assert.doesNotMatch(form, /onClick=\{\(\) => onDeletePreset\(p\.id\)\}/);
  // onDeletePreset 은 확인([삭제]) 핸들러 안에서만 호출된다
  assert.match(form, /onDeletePreset: \(id: string\) => void/);
  const calls = form.match(/onDeletePreset\(/g) ?? [];
  assert.equal(calls.length, 1, "onDeletePreset 호출은 confirmDeletePreset 안 1곳만");
  assert.match(
    form,
    /function confirmDeletePreset\(\) \{[\s\S]*?if \(!pendingDelete\) return[\s\S]*?onDeletePreset\(pendingDelete\.id\)[\s\S]*?setPendingDelete\(null\)/,
  );
});

test("확인 모달 — CrewModal · 프리셋 이름 · 되돌릴 수 없음 안내 · 취소/삭제 두 버튼", () => {
  assert.match(form, /import \{ CrewModal \} from '@\/components\/crew-modal'/);
  assert.doesNotMatch(form, /window\.confirm\(/, "브라우저 기본 confirm 금지");
  assert.match(form, /<CrewModal\s+open=\{pendingDelete !== null\}/);
  assert.match(form, /title="프리셋 삭제"/);
  assert.match(form, /description="이 브라우저에 저장된 프리셋이 삭제되며 되돌릴 수 없어요\."/);
  assert.match(form, /data-testid="preset-delete-confirm-body"/);
  assert.match(form, /data-testid="preset-delete-target"[\s\S]*?\{pendingDelete\?\.name\}/);
  assert.match(form, /「\{pendingDelete\?\.name\}」 프리셋을 삭제할까요\?/);
  // 취소 → 닫기만(삭제 안 함)
  assert.match(
    form,
    /data-testid="preset-delete-cancel"[\s\S]*?onClick=\{\(\) => setPendingDelete\(null\)\}[\s\S]*?취소/,
  );
  // 삭제 → confirmDeletePreset
  assert.match(form, /data-testid="preset-delete-confirm"[\s\S]*?onClick=\{confirmDeletePreset\}[\s\S]*?삭제/);
  // 바깥 클릭·Esc·닫기(✕) → onOpenChange(false) → setPendingDelete(null)
  assert.match(form, /onOpenChange=\{\(open\) => \{[\s\S]*?if \(!open\) setPendingDelete\(null\)/);
});

test("CrewModal — Esc·바깥 클릭으로 닫힌다", () => {
  const modal = readFileSync(path.join(root, "components/crew-modal.tsx"), "utf8");
  assert.match(modal, /e\.key === "Escape"[\s\S]*?onOpenChange\(false\)/);
  assert.match(modal, /onMouseDown=\{\(e\) => \{[\s\S]*?if \(e\.target === e\.currentTarget\) onOpenChange\(false\)/);
});
