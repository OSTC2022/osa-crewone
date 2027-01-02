/**
 * 크루원(CrewOne) — 공개 캘린더(/cal/{token}) · 주간 훈련표 · 출석 관리 공통 "컴팩트 UI" 순수 규칙
 *
 *  1) 캘린더 고무줄 접기/펼치기 — 월간(6주 전체) ↔ 주간(선택한 날짜가 속한 1주만)
 *     · 그리드 줄 수는 항상 6줄 그대로 두고, 접힌 주는 grid-template-rows 를 0fr 로 줄여 부드럽게 접는다
 *  2) 1탭 참여 토글 — 단일 버튼 [참여] ↔ [✓ 참여] (한 번 더 누르면 취소)
 *  3) 출석 관리 이름 검색 — 부분 일치 + 한글 초성 일치 (예: "ㄱㅊ" → 김철수, "최석" → 최석진)
 *
 *  · React·DOM 없음 — 클라이언트 컴포넌트와 단위 테스트가 함께 쓴다
 */

/* ─────────────────────────── ① 캘린더 고무줄 접기/펼치기 ─────────────────────────── */

export type CalendarViewMode = "month" | "week";

/** 월간 달력은 항상 6주(42칸 · 일요일 시작) */
export const CALENDAR_WEEK_ROWS = 6;

/** 접기/펼치기 토글 — 월간 ↔ 주간 */
export function toggleCalendarViewMode(mode: CalendarViewMode): CalendarViewMode {
  return mode === "month" ? "week" : "month";
}

/**
 * 선택한 날짜가 42칸 그리드에서 몇 번째 주(0~5)인지.
 *  · 일요일 시작 7칸씩 한 줄 — cells 는 buildCalendarCells 결과를 그대로 넘긴다
 *  · 그리드에 없는 날짜면 첫 주(0)
 */
export function weekRowIndexForDate(cells: readonly { dateKey: string }[], dateKey: string): number {
  if (cells.length === 0) return 0;
  const index = cells.findIndex((cell) => cell.dateKey === dateKey);
  if (index < 0) return 0;
  return Math.min(CALENDAR_WEEK_ROWS - 1, Math.floor(index / 7));
}

/**
 * 그 주(0~5)를 지금 접어야 하는지.
 *  · month → 6줄 모두 펼침(false)
 *  · week  → 선택한 날짜가 속한 주만 펼치고 나머지는 접는다(true) → 줄 부없이 grid-template-rows: 0fr ↔ 1fr 로 부드럽게 전환
 */
export function isWeekRowCollapsed(
  mode: CalendarViewMode,
  weekIndex: number,
  activeRow: number,
  rows: number = CALENDAR_WEEK_ROWS,
): boolean {
  if (mode === "month") return false;
  return weekIndex < 0 || weekIndex >= rows || weekIndex !== activeRow;
}

/**
 * 핸들을 터치 드래그했을 때의 결과 — 위로 24px 넘게 끌면 주간(접힘), 아래로 끌면 월간(펼침), 그 사이는 그대로.
 *  · 점(탭)만 하면 deltaY≈0 → 모드 유지(호출한 쪽에서 탭 토글을 처리)
 */
export function viewModeAfterDrag(
  mode: CalendarViewMode,
  deltaY: number,
  threshold = 24,
): CalendarViewMode {
  if (deltaY <= -threshold) return "week";
  if (deltaY >= threshold) return "month";
  return mode;
}

/* ─────────────────────────── ② 1탭 참여 토글 ─────────────────────────── */

export type CompactRsvpTap = "join" | "cancel";

/** 단일 토글 버튼이 해야 할 일 — 참여 중이면 한 번 더 누르면 취소, 아니면 참여 */
export function rsvpCompactAction(joined: boolean): CompactRsvpTap {
  return joined ? "cancel" : "join";
}

/* ─────────────────────────── ③ 이름 검색 (초성·부분 일치) ─────────────────────────── */

const HANGUL_INITIALS = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const SYLLABLE_START = 0xac00;
const SYLLABLE_END = 0xd7a3;

/** 검색 비교용 정규화 — 유니코드 NFC · 소문자 · 공백 제거 */
export function normalizeNameQuery(value: string | null | undefined): string {
  return String(value ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, "");
}

/** 한글 음절 → 초성 문자열, 한글 자음(ㄱ~ㅎ)은 그대로, 그 밖의 문자는 소문자 그대로 */
export function koreanInitials(value: string): string {
  const text = value.normalize("NFC");
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= SYLLABLE_START && code <= SYLLABLE_END) {
      out += HANGUL_INITIALS[Math.floor((code - SYLLABLE_START) / 588)] ?? "";
    } else if (ch >= "ㄱ" && ch <= "ㅎ") {
      out += ch;
    } else if (!/\s/.test(ch)) {
      out += ch.toLowerCase();
    }
  }
  return out;
}

/**
 * 이름이 검색어와 맞는지 — ① 소문자·공백 무시 부분 일치("최석" → 최석진)
 *                                  ② 초성 일치("ㄱㅊ" → 김철수, "ㅊㅅ" → 최석진)
 *  · 빈 검색어는 전부 통과
 */
export function matchesNameQuery(name: string | null | undefined, query: string | null | undefined): boolean {
  const q = normalizeNameQuery(query);
  if (!q) return true;
  const n = normalizeNameQuery(name);
  if (!n) return false;
  if (n.includes(q)) return true;
  // 검색어가 한글 자음(초성)으로만 이뤄졌을 때만 초성 비교 — 영문·숫자 검색어가 우연히 initials 에 걸리지 않게
  if (/^[ㄱ-ㅎ]+$/.test(q)) return koreanInitials(n).includes(q);
  return false;
}

/** 목록에서 이름으로 걸러 내기 — 원래 순서 유지 */
export function filterRowsByName<T>(
  rows: readonly T[],
  query: string | null | undefined,
  getName: (row: T) => string | null | undefined,
): T[] {
  const q = normalizeNameQuery(query);
  if (!q) return [...rows];
  return rows.filter((row) => matchesNameQuery(getName(row), q));
}
