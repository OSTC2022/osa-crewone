/**
 * 크루원 캘린더 — 고무줄 드래그 리사이즈 제거 + 단순 "달력 접기 ↔ 달력 펼쳐보기" 2상태 토글
 *   실행: npm run test:unit (또는 node --test scripts/calendar-simple-fold.test.mjs)
 *
 *  · PR #132 고무줄 달력(늘리기·러버밴드·드래그 핸들)이 남아 있지 않다
 *  · 크루 캘린더(components/crew-calendar-board.tsx) — 하단 중앙 버튼 1개로 선택 주 1주 ↔ 월 전체 6주
 *  · 공개 캘린더(components/public-calendar-rsvp.tsx) — 같은 단순 버튼(드래그 없음)
 *  · 문구 — "달력 접기" / "달력 펼쳐보기"
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const BOARD = read("components/crew-calendar-board.tsx");
const PUBLIC = read("components/public-calendar-rsvp.tsx");
const MESSAGES = read("lib/i18n/messages.ts");

test("고무줄 드래그 리사이즈 모듈·미리보기·드래그 테스트가 전부 제거됐다", () => {
  for (const rel of [
    "lib/elastic-calendar.ts",
    "components/use-elastic-calendar.ts",
    "components/elastic-calendar-handle.tsx",
    "scripts/elastic-calendar.test.mjs",
    "app/(site)/preview/calendar-elastic/page.tsx",
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `${rel} 가 아직 남아 있음`);
  }
  assert.ok(!BOARD.includes("elastic"), "크루 캘린더에 elastic 코드가 남아 있음");
  assert.ok(!PUBLIC.includes("elastic"), "공개 캘린더에 elastic 코드가 남아 있음");
});

test("크루 캘린더 — 하단 중앙 버튼 1개로 달력 접기 ↔ 달력 펼쳐보기", () => {
  // 2상태 토글 상태 + 문구
  assert.match(BOARD, /useState<CalendarViewMode>\("month"\)/);
  assert.match(BOARD, /data-testid="calendar-view-toggle"/);
  assert.match(BOARD, /data-mode=\{calendarView\}/);
  assert.match(BOARD, /aria-expanded=\{calendarView === "month"\}/);
  assert.match(BOARD, /onClick=\{\(\) => setCalendarView\(\(prev\) => toggleCalendarViewMode\(prev\)\)\}/);
  assert.match(BOARD, /calendarView === "month" \? cb\.calendarCollapse : cb\.calendarExpand/);
  // 라벨 + 작은 셰브론만 (설명 문구·드래그 핸들 없음)
  assert.match(BOARD, /function ChevronUp\(\)/);
  assert.match(BOARD, /function ChevronDown\(\)/);
  assert.match(BOARD, /calendarView === "month" \? <ChevronUp \/> : <ChevronDown \/>/);
  assert.ok(!BOARD.includes("calendarCollapseReady"), "고무줄 예고 문구가 남아 있음");
  assert.ok(!BOARD.includes("rowPx"), "고무줄 높이 계산이 남아 있음");
  assert.ok(!BOARD.includes("setPointerCapture"), "드래그 포인터 캡처가 남아 있음");
});

test("크루 캘린더 — 선택한 날짜가 속한 1주만 남기고 0fr 로 접힌다 · 월 전체는 기존 고정 높이", () => {
  assert.match(BOARD, /const weeks = useMemo\(\(\) => \{/, "42칸 6주(행) 분할 누락");
  assert.match(BOARD, /const activeWeekRow = weekRowIndexForDate\(cells, selectedDate\)/);
  assert.match(BOARD, /isWeekRowCollapsed\(calendarView, weekIndex, activeWeekRow\)/);
  assert.match(BOARD, /data-testid=\{`calendar-week-row-\$\{weekIndex\}`\}/);
  assert.match(BOARD, /gridTemplateRows: collapsed \? "0fr" : "1fr"/);
  assert.match(BOARD, /transition-\[grid-template-rows\] duration-300 ease-out/);
  // 월 전체 보기는 슬림 셀 높이 (동적 높이 style 없음) — 54/68px → 44/56px
  assert.match(BOARD, /h-\[44px\][\s\S]*sm:h-\[56px\]/);
  assert.ok(!/style=\{\{ height:/.test(BOARD), "셀에 동적 height 스타일이 남아 있음");
});

test("크루 캘린더 — 주 단위 보기에서도 이전 주 / 다음 주 이동이 자연스럽다", () => {
  assert.match(BOARD, /const goWeek = useCallback\(/);
  assert.match(BOARD, /addDaysToDateKey\(selectedDate, delta \* 7\)/);
  assert.match(BOARD, /aria-label=\{calendarView === "week" \? cb\.prevWeek : cb\.prevMonth\}/);
  assert.match(BOARD, /aria-label=\{calendarView === "week" \? cb\.nextWeek : cb\.nextMonth\}/);
  assert.match(BOARD, /calendarView === "week" \? goWeek\(-1\) : goMonth\(-1\)/);
  assert.match(BOARD, /calendarView === "week" \? goWeek\(1\) : goMonth\(1\)/);
  assert.match(BOARD, /opts\?\.selectDate[\s\S]*?return opts\.selectDate/);
});

test("공개 캘린더 — 드래그 없이 같은 단순 접기/펼쳐보기 버튼만 남는다", () => {
  assert.match(PUBLIC, /data-testid="public-calendar-view-toggle"/);
  assert.match(PUBLIC, /data-mode=\{calView\}/);
  assert.match(PUBLIC, /onClick=\{\(\) => setCalView\(\(mode\) => toggleCalendarViewMode\(mode\)\)\}/);
  assert.ok(!PUBLIC.includes("handleViewHandlePointerDown"), "드래그 포인터 핸들러가 남아 있음");
  assert.ok(!PUBLIC.includes("viewModeAfterDrag"), "드래그 모드 전환 로직이 남아 있음");
  assert.ok(!PUBLIC.includes("handleDragRef"), "드래그 ref 가 남아 있음");
});

test("문구 — '달력 접기' / '달력 펼쳐보기' (ko) · Collapse/Expand calendar (en)", () => {
  const koSection = MESSAGES.slice(MESSAGES.indexOf("export const KO"), MESSAGES.indexOf("export const EN"));
  const enSection = MESSAGES.slice(MESSAGES.indexOf("export const EN"));
  assert.ok(koSection.includes('calendarCollapse: "달력 접기"'));
  assert.ok(koSection.includes('calendarExpand: "달력 펼쳐보기"'));
  assert.ok(enSection.includes('calendarCollapse: "Collapse calendar"'));
  assert.ok(enSection.includes('calendarExpand: "Expand calendar"'));
  // 공개 캘린더도 같은 문구
  assert.equal((koSection.match(/calendarCollapse: "달력 접기"/g) ?? []).length, 2);
  assert.equal((koSection.match(/calendarExpand: "달력 펼쳐보기"/g) ?? []).length, 2);
  // 예전 고무줄 전용 키가 되살아나지 않았다
  assert.ok(!MESSAGES.includes("calendarCollapseReady"));
  assert.ok(!MESSAGES.includes("calendarExpandReady"));
});
