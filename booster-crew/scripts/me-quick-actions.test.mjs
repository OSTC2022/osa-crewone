/**
 * /me 상단 컴팩트 액션 바 단위 테스트 — [👟 신발장] [📅 월 공유] [📁 파일 올리기] 가로 한 줄
 *   실행: node --test scripts/me-quick-actions.test.mjs   (booster-crew 폴더에서)
 *
 *  · i18n `meQuickActions` 네임스페이스(KO/EN): 키 구조 · 빈 값 없음 · {placeholder} 일치 · EN 한글 0
 *  · me-view.tsx: 세로 3줄 → 가로 한 줄(grid-cols-3) 컴팩트 액션 바 · 기존 data-testid 보존
 *  · activity-file-upload.tsx: chip 변형 — .fit/.gpx multiple 입력 그대로 · 버튼 탭 → 파일 선택기
 *  · shoe-closet.tsx: 펼침 상태를 부모([👟 신발장] 버튼)가 소유 · hideTrigger 면 접힘 바를 그리지 않음
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const base = path.resolve(parentDir, specifier);
      for (const ext of ["", ".ts", ".tsx", "/index.ts"]) {
        if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const { KO, EN, formatMessage } = await import("../lib/i18n/messages.ts");

const read = (rel) => readFileSync(path.join(root, rel), "utf8");
const HANGUL = /[\uAC00-\uD7A3]/;

function placeholders(value) {
  return [...String(value).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

test("meQuickActions 사전 — KO·EN 키 구조 · placeholder · 빈 값 · EN 한글 0", () => {
  const ko = KO.meQuickActions;
  const en = EN.meQuickActions;
  assert.ok(ko && typeof ko === "object", "KO.meQuickActions 없음");
  assert.ok(en && typeof en === "object", "EN.meQuickActions 없음");
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort(), "KO/EN 키 구조 불일치");
  for (const key of Object.keys(ko)) {
    assert.ok(typeof ko[key] === "string" && ko[key].trim(), `KO.meQuickActions.${key} 빈 값`);
    assert.ok(typeof en[key] === "string" && en[key].trim(), `EN.meQuickActions.${key} 빈 값`);
    assert.deepEqual(placeholders(ko[key]), placeholders(en[key]), `${key} placeholder 불일치`);
    assert.equal(HANGUL.test(en[key]), false, `EN.meQuickActions.${key} 에 한글`);
  }
});

test("컴팩트 버튼 문구 — KO 는 신발장 · 월 공유 · 파일 올리기 / 월 공유 버튼 문구 고정", () => {
  assert.equal(KO.meQuickActions.shoeLabel, "신발장");
  assert.equal(KO.meQuickActions.monthlyLabel, "월 공유");
  assert.equal(KO.meQuickActions.uploadLabel, "파일 올리기");
  // placeholder 치환 확인 — aria-label 이 실제 값으로 채워진다
  assert.equal(formatMessage(KO.meQuickActions.shoeAria, { n: 5, defaultPart: " · 기본 ASICS 59.6km" }), "내 신발장 5켤레 · 기본 ASICS 59.6km — 펼치기");
  assert.match(formatMessage(KO.meQuickActions.uploadAria, { max: 20 }), /20개까지/);
  assert.match(formatMessage(KO.meQuickActions.monthlyAria, { km: "10.08", runs: 1, extra: "" }), /10\.08km · 1회/);
  for (const s of Object.values(EN.meQuickActions)) assert.equal(HANGUL.test(s), false, s);
  // 390px 3등분 버튼 폭(약 101px)에서 잘리지 않는 짧은 라벨 — 영문 라벨은 8자 이하
  for (const key of ["shoeLabel", "monthlyLabel", "uploadLabel"]) {
    assert.ok(EN.meQuickActions[key].length <= 8, `EN.meQuickActions.${key} 가 너무 길다: ${EN.meQuickActions[key]}`);
    assert.ok(KO.meQuickActions[key].length <= 6, `KO.meQuickActions.${key} 가 너무 길다: ${KO.meQuickActions[key]}`);
  }
});

test("me-view.tsx — 상단 가로 한 줄 그리드(3등분) + 기존 data-testid 보존", () => {
  const src = read("components/me-view.tsx");
  // 가로 한 줄 3등분 그리드
  assert.match(src, /data-testid="me-quick-actions"/, "me-quick-actions 그룹");
  assert.match(src, /grid-cols-3/, "3등분 그리드");
  assert.match(src, /grid-cols-2/, "신발장 없는 회원(크루 미소속)은 2등분 그리드");
  // 세 버튼
  assert.match(src, /data-testid="shoe-collapsed-bar"/, "신발장 버튼 testid");
  assert.match(src, /data-testid="shoe-collapsed-count"/, "신발장 켤레 수 배지 testid");
  assert.match(src, /data-testid="monthly-share-button"/, "월 공유 버튼 testid");
  assert.match(src, /<ActivityFileUpload testId="activity-import" variant="chip"/, "파일 올리기 chip 버튼");
  // 기존 기능·영역 그대로
  assert.match(src, /🏃 내 훈련 러닝 기록/, "내 훈련 러닝 기록 타이틀");
  assert.match(src, /data-testid="records-visibility-toggle"/, "공개/비공개 토글");
  assert.match(src, /data-testid="records-count"/, "기록 개수 배지");
  assert.match(src, /<RunDetailCard records=\{records\}/, "최근 러닝 카드");
  assert.match(src, /onClick=\{openMonthlyShare\}/, "월 공유 탭 → 기존 openMonthlyShare 모달");
  // 예전 세로 3줄(카드 안 월 공유 배너 · 파일 올리기 바)은 제거 — 카드 안 ActivityFileUpload 는 chip 하나뿐
  const importUploads = src.match(/<ActivityFileUpload/g) ?? [];
  //  + 기록 0건 빈 상태 카드의 .FIT/.GPX 보조 버튼(cta) 1개 — /me 빈 화면 P0 수정
  assert.equal(importUploads.length, 3, "recordsCard chip 1개 + 빈 상태 카드 cta 1개 + 시계 연동 모달 1개");
  // 신발장 패널은 [👟 신발장] 버튼으로만 열린다 (자체 트리거 숨김 · 펼침 상태 부모 소유)
  const closets = src.match(/<ShoeCloset/g) ?? [];
  assert.equal(closets.length, 1, "ShoeCloset 은 recordsCard 안 1곳");
  assert.match(src, /expanded=\{shoePanelOpen\}/);
  assert.match(src, /onExpandedChange=\{setShoePanelOpen\}/);
  assert.match(src, /\bhideTrigger\b/);
  assert.match(src, /aria-expanded=\{shoePanelOpen\}/, "신발장 버튼 펼침 상태 노출");
});

test("activity-file-upload.tsx — chip 변형: 버튼 탭으로 .fit/.gpx multiple 파일 선택기 오픈 · 상태 영역 전체 폭", () => {
  const src = read("components/activity-file-upload.tsx");
  assert.match(src, /variant === "chip"/, "chip 분기");
  assert.match(src, /accept="\.fit,\.gpx"/, ".fit/.gpx 만 허용");
  assert.match(src, /\bmultiple\b/, "여러 파일 동시 선택");
  assert.match(src, /onClick=\{\(\) => inputRef\.current\?\.click\(\)\}/, "버튼 → 파일 입력 click");
  assert.match(src, /data-testid=\{`\$\{testId\}-button`\}/, "버튼 testid 유지");
  assert.match(src, /data-testid=\{`\$\{testId\}-input`\}/, "파일 입력 testid 유지");
  assert.match(src, /col-span-full/, "진행·결과는 그리드 아래 전체 폭");
  assert.match(src, /\$\{testId\}-busy/, "진행 표시 유지");
  assert.match(src, /\$\{testId\}-error/, "오류 표시 유지");
  assert.match(src, /\$\{testId\}-summary/, "결과 요약 유지");
  assert.match(src, /MAX_ACTIVITY_FILES_PER_UPLOAD/, "한 번에 20개 제한 유지");
  // 기존 바 변형(시계 연동 모달)은 그대로
  assert.match(src, /파일 선택/, "바 변형의 파일 선택 버튼 유지");
});

test("shoe-closet.tsx — 펼침 상태 controlled(부모 소유) · hideTrigger", () => {
  const src = read("components/shoe-closet.tsx");
  assert.match(src, /expanded\?: boolean;/);
  assert.match(src, /onExpandedChange\?: \(next: boolean\) => void;/);
  assert.match(src, /hideTrigger\?: boolean;/);
  assert.match(src, /const expanded = controlledExpanded \?\? innerExpanded;/);
  assert.match(src, /if \(collapsed && hideTrigger\) return null;/);
});
