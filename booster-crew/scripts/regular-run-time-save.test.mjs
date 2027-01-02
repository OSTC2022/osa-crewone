/**
 * 정기런 기본 시간 반영 · 🔁 아이콘 간소화 · 요일 카드 우하단 [저장] 단위 테스트
 *   실행: node --test scripts/regular-run-time-save.test.mjs   (booster-crew 폴더에서)
 *
 *  · 매주 정기런 설정에 기본 시간(20:00)이 있는데 기존 행이 빈 시간으로 저장돼 있어도
 *    조회·편집기에서 기본값으로 보충되는지 (순수 함수 + 서버 로더·저장 경로 연결)
 *  · 상단 초록 「매주 정기런」 바에 모임 시간이 표시되는지 (regular-run-card-time)
 *  · 🔁 매주 배지가 글자 없이 아이콘만이고 aria-label/title 로 읽히는지
 *  · 펼친 요일 카드 우하단에 [저장] 버튼이 있고 기존 훈련표 저장 로직(saveWeek)을 그대로 쓰는지
 *  · 모바일(390px)에서도 요일 1줄 목록에 시간이 보이는지 (hidden sm:inline 아님)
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

const {
  decideRegularRunDay,
  isRegularRunDefaultContent,
  needsRegularRunDefaults,
  normalizeCrewRegularRunSetting,
  resolveRegularRunDayContent,
} = await import("../lib/crew-regular-run.ts");

const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const boardSrc = readSrc("components/crew-training-board.tsx");
const editorSrc = readSrc("components/crew-regular-run-editor.tsx");
const dataSrc = readSrc("lib/crew-training-data.ts");
const eventsServerSrc = readSrc("lib/crew-events-server.ts");

test("① 빈 시간으로 저장된 기존 정기런 행 — 설정 기본 시간을 보여 주고 저장도 그대로 채운다", () => {
  const schedule = normalizeCrewRegularRunSetting({
    enabled: true,
    weekdays: [0, 2],
    time: "20:00",
    location: "오산 죽미령 평화공원",
    mapUrl: "https://map.naver.com/v5/search/죽미령",
    repeatTraining: true,
  });
  const staleRow = {
    is_regular_run: true,
    is_hidden: false,
    training_summary: "정기런",
    training_time: null,
    target_distance: "",
    target_pace: "",
    location_label: "",
    map_url: "",
  };
  const resolved = resolveRegularRunDayContent(staleRow, schedule);
  assert.equal(resolved.training_time, "20:00");
  assert.equal(resolved.location_label, "오산 죽미령 평화공원");
  assert.equal(resolved.map_url, "https://map.naver.com/v5/search/죽미령");
  assert.equal(needsRegularRunDefaults(staleRow, schedule), true);
  assert.equal(isRegularRunDefaultContent(staleRow, schedule), true);
  const decision = decideRegularRunDay(schedule, "2026-12-28", staleRow);
  assert.equal(decision.kind, "override");
  assert.equal(decision.customized, false);
});

test("① 서버 로더가 override 정기런 행에 기본값을 채우고 지도 링크(map_href)도 다시 계산한다", () => {
  const overrideBlock = dataSrc.slice(dataSrc.indexOf('case "override":'), dataSrc.indexOf('case "alongside":'));
  assert.ok(overrideBlock.includes("resolveRegularRunDayContent(day, regularRun)"));
  assert.ok(overrideBlock.includes("map_href: resolveTrainingMapHref("));
  assert.ok(overrideBlock.includes("training_time: content.training_time"));
});

test("① 주간 저장 때도 빈 기본값을 채우고, 기존 정기런 행의 빈 칸을 DB에 보충한다", () => {
  assert.ok(dataSrc.includes("resolveRegularRunDayContent(day, regularRun)"));
  assert.ok(dataSrc.includes("needsRegularRunDefaults(existing, regularRun)"));
  // 저장 시 빈 시간은 설정 기본값으로 채워 넣는다 (이번 주만 다른 시간은 비어 있지 않아 보존)
  assert.ok(dataSrc.includes("day.training_time = resolved.training_time"));
});

test("① 매주 정기런 설정을 저장하면 앞날의 기존 정기런 행 중 빈 칸을 새 기본값으로 보충한다", () => {
  assert.ok(dataSrc.includes("futureRegularRows"));
  assert.ok(dataSrc.includes("const followsOldDefault = isRegularRunDefaultContent(row, previous)"));
  assert.ok(dataSrc.includes("resolveRegularRunDayContent(row, next)"));
});

test("① 이번 주만 수정 저장에서도 비어 있는 시간·장소·지도 링크는 기본값을 채운다", () => {
  const fnStart = dataSrc.indexOf("export async function saveRegularRunWeekOverride");
  const fnEnd = dataSrc.indexOf("export async function skipRegularRunWeek");
  const body = dataSrc.slice(fnStart, fnEnd);
  assert.ok(body.includes("resolveRegularRunDayContent("));
  assert.ok(body.includes("training_time: resolved.training_time"));
});

test("① 크루 캘린더도 실제 정기런 행의 빈 시간을 설정 기본값으로 보여 준다", () => {
  assert.ok(eventsServerSrc.includes("resolveRegularRunDayContent({ ...row, is_regular_run: true }, regularRunSchedule)"));
  assert.ok(eventsServerSrc.includes("isRegularRunScheduledOn(regularRunSchedule, dateKey)"));
});

test("② 상단 초록 「매주 정기런」 바(inline)에 모임 시간이 보인다", () => {
  const inlineStart = editorSrc.indexOf('if (variant === "inline") {');
  const cardStart = editorSrc.indexOf("if (!configured) {", inlineStart);
  const inlineBlock = editorSrc.slice(inlineStart, cardStart);
  assert.ok(inlineBlock.includes('data-testid="regular-run-card-time"'));
  assert.ok(inlineBlock.includes("🕒 {schedule.time}"));
  // 시간이 없으면 빈 칩을 그리지 않는다
  assert.ok(inlineBlock.includes("{schedule.time ? ("));
});

test("② 🔁 매주 배지는 글자가 아니라 아이콘만 — aria-label/title 로 「매주 반복」을 읽어 준다", () => {
  assert.equal(boardSrc.includes("{rb.chipWeekly}"), false, "🔁 매주 글자 배지가 남아 있으면 안 된다");
  assert.ok(boardSrc.includes('const weeklyRepeatLabel = locale === "en" ? "Weekly repeat" : "매주 반복";'));
  const ariaCount = boardSrc.split("aria-label={weeklyRepeatLabel}").length - 1;
  assert.ok(ariaCount >= 3, `weeklyRepeatLabel aria-label 사용처 ${ariaCount}곳`);
  assert.equal(ariaCount, boardSrc.split("title={weeklyRepeatLabel}").length - 1);
  // 편집기 요일 카드 배지 · 조회 1줄 · 조회 상세 배지 모두 아이콘만 남는다
  assert.ok(boardSrc.includes('data-testid={`editor-day-weekly-${day.weekday}`}'));
  assert.ok(boardSrc.includes('data-testid={`view-day-weekly-${day.weekday}`}'));
  assert.ok(boardSrc.includes('data-testid={`view-day-recurring-${day.weekday}`}'));
});

test("③ 펼친 요일 카드 우측 하단에 [저장] 버튼 — 기존 훈련표 저장(saveWeek) + 성공 토스트", () => {
  const bodyStart = boardSrc.indexOf("data-testid={`editor-day-body-${day.weekday}`}");
  const saveBtn = boardSrc.indexOf("data-testid={`day-save-${day.weekday}`}");
  assert.ok(bodyStart > 0 && saveBtn > bodyStart, "저장 버튼이 펼친 요일 카드 안에 있어야 한다");
  const around = boardSrc.slice(saveBtn - 200, saveBtn + 500);
  assert.ok(around.includes("onClick={() => void saveWeek({ toast: true })}"));
  assert.ok(around.includes("m.common.save"));
  assert.ok(around.includes('className="flex items-center justify-end'));
  // 저장 성공 시 화면 아래에서 눌러도 보이게 플로팅 토스트로도 알린다
  assert.ok(boardSrc.includes('if (options?.toast) showToast(rb.msgWeekSaved, "ok")'));
  assert.ok(boardSrc.includes('if (options?.toast) showToast(result.error, "err")'));
});

test("① 요일 1줄 목록·편집 카드에서 모바일(390px)에도 시간이 보인다 (hidden sm:inline 아님)", () => {
  for (const testId of ["view-day-time-", "editor-day-time-"]) {
    const idx = boardSrc.indexOf(`data-testid={\`${testId}\${day.weekday}\`}`);
    assert.ok(idx > 0, `${testId} 없음`);
    const classMatch = boardSrc.slice(idx, idx + 220).match(/className="([^"]+)"/);
    assert.ok(classMatch, `${testId} className 없음`);
    assert.equal(/\bhidden\b/.test(classMatch[1]), false, `${testId} 가 모바일에서 숨겨진다: ${classMatch[1]}`);
    assert.equal(classMatch[1].includes("sm:inline"), false, `${testId} 가 sm:inline 으로만 보인다`);
  }
});
