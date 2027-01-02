/**
 * 크루원(CrewOne) — 공개 캘린더(/cal/{token}) 원스텝 스타일 화면의 순수 규칙
 *  · 그날 일정 정렬: 정기런을 항상 맨 위, 그다음 시작 시간·제목
 *  · 아코디언(하나만 펼침): 기본은 첫 일정(정기런 맨 위) 펼침 · 펼친 것을 다시 누르면 접힘 · 다른 일정을 누르면 그 일정만 펼침
 *  · 원스텝 형식 2단 알약 토글 [ 참여 | 취소 ]: 참여 중이면 왼쪽 `참여` 활성(블루 불), 미참여면 오른쪽 `취소` 활성(회색 알약)
 *  · React·DOM 없음 — 클라이언트 컴포넌트와 단위 테스트가 함께 쓴다
 */

/** 아코디언이 전부 접힌 상태를 나타내는 openKey 센티널 */
export const ACCORDION_NONE_KEY = "__none__";

type SortableEntry = {
  isRegularRun: boolean;
  startTime?: string | null;
  title: string;
};

/** 그날 일정 순서 — ① 정기런을 항상 맨 위 ② 시작 시간(없으면 맨 뒤) ③ 제목 */
export function sortDayEntries<T extends SortableEntry>(list: readonly T[]): T[] {
  return [...list].sort(
    (a, b) =>
      Number(b.isRegularRun) - Number(a.isRegularRun) ||
      (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") ||
      a.title.localeCompare(b.title, "ko"),
  );
}

/**
 * 지금 펼쳐야 할 일정 키.
 *  · openKey === null/undefined → 그날 첫 일정(정기런 맨 위) 기본 펼침
 *  · openKey === "__none__" → 전부 접힘(null)
 *  · 목록에 없는 키(날짜를 바꿨을 때 등) → 그날 첫 일정으로 자연스럽게 되돌림
 */
export function resolveAccordionKey(openKey: string | null | undefined, entryKeys: readonly string[]): string | null {
  if (entryKeys.length === 0) return null;
  if (openKey === ACCORDION_NONE_KEY) return null;
  if (openKey && entryKeys.includes(openKey)) return openKey;
  return entryKeys[0] ?? null;
}

/**
 * 아코디언 토글 결과(하나만 펼침).
 *  · 지금 펼쳐진 일정을 다시 누르면 → "__none__" (접힘)
 *  · 다른 일정을 누르면 → 그 일정 키만 펼침 (앞서 열려 있던 일정은 1줄 요약 바로 접힘)
 */
export function toggleAccordionKey(currentExpandedKey: string | null, tappedKey: string): string {
  if (!tappedKey) return ACCORDION_NONE_KEY;
  return currentExpandedKey === tappedKey ? ACCORDION_NONE_KEY : tappedKey;
}

/** [ 참여 | 취소 ] 알약 토글 활성 상태 — 참여 중이면 왼쪽 참여, 미참여면 오른쪽 취소 */
export function rsvpToggleActive(joined: boolean): { join: boolean; cancel: boolean } {
  return joined ? { join: true, cancel: false } : { join: false, cancel: true };
}

export type RsvpToggledSide = "join" | "cancel";
export type RsvpToggleTapResult = "join" | "cancel" | "close" | "noop";

/**
 * [ 참여 | 취소 ] 탭 결과.
 *  · 참여 중 + [취소] → "cancel" (참여 체크 취소)
 *  · 미참여 + [참여] → "join" (이름 있으면 1탭 참여 / 없으면 카카오·이름 패널 열기)
 *  · 이미 활성인 쪽을 누르면 → "noop", 미참여에서 [취소]를 누르면 열린 패널만 닫음 → "close"
 */
export function rsvpToggleTap(joined: boolean, tapped: RsvpToggledSide): RsvpToggleTapResult {
  if (tapped === "join") return joined ? "noop" : "join";
  return joined ? "cancel" : "close";
}
