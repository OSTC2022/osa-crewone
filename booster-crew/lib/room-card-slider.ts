/**
 * 크루방 MY CREW CARD 하단 3장 슬라이드(마일리지 → 출석 → 크루 메인 대회) — 순수 인덱스 계산
 *
 *  · 무한 순환(1 ↔ 3): [clone(3), 1, 2, 3, clone(1)] 트랙(총 5칸)에서
 *      - 0번 칸(clone 3)에 멈추면 3번 칸(실제 3번)으로 즉시 점프
 *      - 4번 칸(clone 1)에 멈추면 1번 칸(실제 1번)으로 즉시 점프
 *  · DB · 브라우저에 의존하지 않는 순수 함수만 둔다 — 클라이언트 컴포넌트와 단위 테스트가 같은 함수를 쓴다.
 */

export const ROOM_CARD_SLIDE_IDS = ["mileage", "attendance", "main-races"] as const;
export type RoomCardSlideId = (typeof ROOM_CARD_SLIDE_IDS)[number];
export const ROOM_CARD_SLIDE_COUNT = ROOM_CARD_SLIDE_IDS.length;

/** 0 기반 인덱스를 count 범위 안에서 delta 만큼 순환 이동 (음수도 자연스럽게 wrap) */
export function wrapCardIndex(index: number, delta: number, count: number = ROOM_CARD_SLIDE_COUNT): number {
  const n = Math.trunc(Number(count));
  if (!Number.isFinite(n) || n <= 0) return 0;
  const i = Number.isFinite(index) ? Math.trunc(index) : 0;
  const d = Number.isFinite(delta) ? Math.trunc(delta) : 0;
  return (((i + d) % n) + n) % n;
}

/** 트랙 한 칸 — realIndex 는 원래 슬라이드 번호(0 기반), isClone 은 양 끝 복제 칸 */
export type RoomCardTrackSlot = {
  key: string;
  realIndex: number;
  isClone: boolean;
};

/** 스크롤 트랙 배열: [clone(마지막), 1번, 2번, …, N번, clone(첫 번째)] — 3장이면 5칸(인덱스 0~4) */
export function buildRoomCardTrack(count: number = ROOM_CARD_SLIDE_COUNT): RoomCardTrackSlot[] {
  const n = Math.trunc(Number(count));
  if (!Number.isFinite(n) || n <= 0) return [];
  const slots: RoomCardTrackSlot[] = [{ key: `clone-${n - 1}`, realIndex: n - 1, isClone: true }];
  for (let i = 0; i < n; i += 1) {
    slots.push({ key: `real-${i}`, realIndex: i, isClone: false });
  }
  slots.push({ key: "clone-0", realIndex: 0, isClone: true });
  return slots;
}

/** 실제 슬라이드 인덱스(0 기반) → 트랙 인덱스 (1 … count) */
export function cardRealToTrack(realIndex: number, count: number = ROOM_CARD_SLIDE_COUNT): number {
  return wrapCardIndex(realIndex, 0, count) + 1;
}

/** scrollLeft / 슬라이드 폭 → 가장 가까운 트랙 인덱스(0 … count+1) */
export function nearestCardTrack(scrollLeft: number, slideWidth: number, count: number = ROOM_CARD_SLIDE_COUNT): number {
  const n = Math.trunc(Number(count));
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (!Number.isFinite(slideWidth) || slideWidth <= 0 || !Number.isFinite(scrollLeft)) return 0;
  const raw = Math.round(scrollLeft / slideWidth);
  return Math.max(0, Math.min(n + 1, raw));
}

/**
 * 스크롤이 멈춘 트랙 칸을 해석한다.
 *  · 복제 칸(0 또는 count+1)에 멈추면 같은 내용의 실제 칸으로 즉시 점프해야 한다.
 *  · 반환값 jumpToTrack: 즉시 scrollLeft 를 옮길 트랙 인덱스(없으면 null)
 */
export function resolveCardTrackSettle(
  trackIndex: number,
  count: number = ROOM_CARD_SLIDE_COUNT,
): { activeReal: number; jumpToTrack: number | null } {
  const n = Math.trunc(Number(count));
  if (!Number.isFinite(n) || n <= 0) return { activeReal: 0, jumpToTrack: null };
  const t = Math.max(0, Math.min(n + 1, Math.trunc(Number(trackIndex)) || 0));
  if (t === 0) return { activeReal: n - 1, jumpToTrack: n };
  if (t === n + 1) return { activeReal: 0, jumpToTrack: 1 };
  return { activeReal: t - 1, jumpToTrack: null };
}

/** 다음/이전 버튼이 향할 트랙 인덱스 — 마지막에서 다음은 clone(1) 경유, 첫 번째에서 이전은 clone(3) 경유 */
export function stepCardTarget(
  activeReal: number,
  dir: 1 | -1,
  count: number = ROOM_CARD_SLIDE_COUNT,
): { targetReal: number; targetTrack: number } {
  const n = Math.max(1, Math.trunc(Number(count)) || 1);
  const cur = wrapCardIndex(activeReal, 0, n);
  const targetReal = wrapCardIndex(cur, dir, n);
  if (dir === 1 && cur === n - 1) return { targetReal, targetTrack: n + 1 };
  if (dir === -1 && cur === 0) return { targetReal, targetTrack: 0 };
  return { targetReal, targetTrack: cardRealToTrack(targetReal, n) };
}
