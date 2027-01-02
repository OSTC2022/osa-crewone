/**
 * /cal 공개 캘린더 · 주간 훈련표 · 출석 관리 "컴팩트 UI" 단위 테스트
 *   실행: npm run test:unit (또는 node --test scripts/cal-training-compact-ui.test.mjs)
 *
 *  · lib/compact-ui.ts — 캘린더 고무줄 접기/펼치기(선택 날짜의 주 줄 판정 · 드래그 결과)
 *                        · 1탭 참여 토글 ([참여] ↔ [✓ 참여] 한 번 더 누르면 취소)
 *                        · 출석 관리 이름 검색 (부분 일치 · 한글 초성 일치)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

// @/ 별칭 · 확장자 없는 상대 import 를 node --test 에서 그대로 해석하기 위한 훅 (다른 단위 테스트와 동일)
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
  CALENDAR_WEEK_ROWS,
  toggleCalendarViewMode,
  weekRowIndexForDate,
  isWeekRowCollapsed,
  viewModeAfterDrag,
  rsvpCompactAction,
  normalizeNameQuery,
  koreanInitials,
  matchesNameQuery,
  filterRowsByName,
} = await import("../lib/compact-ui.ts");
const { buildCalendarCells } = await import("../lib/crew-events.ts");

/* ── ① 캘린더 고무줄 접기/펼치기 ── */

test("달력 접기/펼치기 토글 — month ↔ week", () => {
  assert.equal(CALENDAR_WEEK_ROWS, 6);
  assert.equal(toggleCalendarViewMode("month"), "week");
  assert.equal(toggleCalendarViewMode("week"), "month");
});

test("선택한 날짜가 속한 주 줄 — 일요일 시작 42칸 그리드에서 0~5", () => {
  const cells = buildCalendarCells("2027-01", "2027-01-02");
  assert.equal(cells.length, 42);
  // 2027-01-01(금) · 01-02(토) 는 첫 줄, 01-03(일) 부터 둘째 줄
  assert.equal(weekRowIndexForDate(cells, "2027-01-01"), 0);
  assert.equal(weekRowIndexForDate(cells, "2027-01-02"), 0);
  assert.equal(weekRowIndexForDate(cells, "2027-01-03"), 1);
  assert.equal(weekRowIndexForDate(cells, "2027-01-04"), 1);
  assert.equal(weekRowIndexForDate(cells, "2027-01-17"), 3);
  assert.equal(weekRowIndexForDate(cells, "2027-01-31"), 5);
  // 그리드 밖 날짜·빈 그리드는 첫 줄로 안전하게 떨어진다
  assert.equal(weekRowIndexForDate(cells, "2030-01-01"), 0);
  assert.equal(weekRowIndexForDate([], "2027-01-04"), 0);
});

test("주 행 접힘 — 월간은 전부 펼침 · 주간은 선택한 주만 펼치고 나머지는 접음", () => {
  for (let row = 0; row < CALENDAR_WEEK_ROWS; row += 1) {
    assert.equal(isWeekRowCollapsed("month", row, 2), false);
  }
  assert.equal(isWeekRowCollapsed("week", 2, 2), false);
  assert.equal(isWeekRowCollapsed("week", 0, 2), true);
  assert.equal(isWeekRowCollapsed("week", 5, 2), true);
  assert.equal(isWeekRowCollapsed("week", -1, 2), true);
  assert.equal(isWeekRowCollapsed("week", 6, 2), true);
});

test("핸들 드래그 — 위로 24px 이상 접기 · 아래로 24px 이상 펼치기 · 그 사이는 유지", () => {
  assert.equal(viewModeAfterDrag("month", -40), "week");
  assert.equal(viewModeAfterDrag("month", -24), "week");
  assert.equal(viewModeAfterDrag("week", 30), "month");
  assert.equal(viewModeAfterDrag("week", 24), "month");
  assert.equal(viewModeAfterDrag("month", -10), "month");
  assert.equal(viewModeAfterDrag("week", 5), "week");
  assert.equal(viewModeAfterDrag("month", 0), "month");
  // 임계값을 바꿀 수 있다
  assert.equal(viewModeAfterDrag("month", -12, 10), "week");
});

/* ── ② 1탭 참여 토글 ── */

test("1탭 토글 — 미참여면 join, 참여 중이면 한 번 더 누르면 cancel", () => {
  assert.equal(rsvpCompactAction(false), "join");
  assert.equal(rsvpCompactAction(true), "cancel");
});

/* ── ③ 출석 관리 이름 검색 ── */

test("이름 검색어 정규화 — 공백 제거 · 소문자", () => {
  assert.equal(normalizeNameQuery("  홍 길동 "), "홍길동");
  assert.equal(normalizeNameQuery("Kim Min"), "kimmin");
  assert.equal(normalizeNameQuery(null), "");
  assert.equal(normalizeNameQuery(undefined), "");
});

test("한글 초성 추출 — 음절 → 초성, 자음은 그대로, 영문은 소문자", () => {
  assert.equal(koreanInitials("홍길동"), "ㅎㄱㄷ");
  assert.equal(koreanInitials("김철수"), "ㄱㅊㅅ");
  assert.equal(koreanInitials("최석진"), "ㅊㅅㅈ");
  assert.equal(koreanInitials("김 민"), "ㄱㅁ");
  assert.equal(koreanInitials("Astro"), "astro");
});

test("이름 검색 — 부분 일치(한 글자·두 글자)와 한글 초성 일치", () => {
  // 부분 일치
  assert.equal(matchesNameQuery("홍길동", "홍"), true);
  assert.equal(matchesNameQuery("홍길동", "길동"), true);
  assert.equal(matchesNameQuery("최석진", "최석"), true);
  assert.equal(matchesNameQuery("홍 길 동", "홍길동"), true);
  // 초성 일치
  assert.equal(matchesNameQuery("김철수", "ㄱㅊ"), true);
  assert.equal(matchesNameQuery("김철수", "ㄱㅊㅅ"), true);
  assert.equal(matchesNameQuery("최석진", "ㅊㅅ"), true);
  assert.equal(matchesNameQuery("홍길동", "ㅎㄱㄷ"), true);
  // 맞지 않음
  assert.equal(matchesNameQuery("김철수", "ㄱㅅ"), false);
  assert.equal(matchesNameQuery("김철수", "박"), false);
  assert.equal(matchesNameQuery("김철수", "최석"), false);
  // 빈 검색어는 모두 통과 · 이름이 비어 있으면 빈 검색어만 통과
  assert.equal(matchesNameQuery("아무개", ""), true);
  assert.equal(matchesNameQuery("아무개", "   "), true);
  assert.equal(matchesNameQuery("", "홍"), false);
  // 영문 대소문자·공백 무시
  assert.equal(matchesNameQuery("Kim Minsu", "kimminsu"), true);
  assert.equal(matchesNameQuery("Kim Minsu", "minsu"), true);
  // 영문/숫자 검색어는 초성 비교를 타지 않는다
  assert.equal(matchesNameQuery("홍길동", "a"), false);
});

test("filterRowsByName — 원래 순서 유지 · 초성 검색 · 결과 0건", () => {
  const rows = [
    { id: "1", name: "홍길동" },
    { id: "2", name: "김철수" },
    { id: "3", name: "최석진" },
    { id: "4", name: "김서연" },
  ];
  const getName = (row) => row.name;
  // 빈 검색어 → 전체 (원본 순서)
  assert.deepEqual(
    filterRowsByName(rows, "", getName).map((r) => r.id),
    ["1", "2", "3", "4"],
  );
  // "김" → 김철수 · 김서연 (원래 순서)
  assert.deepEqual(
    filterRowsByName(rows, "김", getName).map((r) => r.id),
    ["2", "4"],
  );
  // 초성 "ㄱㅊ" → 김철수
  assert.deepEqual(
    filterRowsByName(rows, "ㄱㅊ", getName).map((r) => r.id),
    ["2"],
  );
  // "최석" → 최석진
  assert.deepEqual(
    filterRowsByName(rows, "최석", getName).map((r) => r.id),
    ["3"],
  );
  // 결과 0건
  assert.deepEqual(filterRowsByName(rows, "박영희", getName), []);
  assert.deepEqual(filterRowsByName(rows, "ㅍㅇㅎ", getName), []);
  // 빈 목록
  assert.deepEqual(filterRowsByName([], "김", getName), []);
});
