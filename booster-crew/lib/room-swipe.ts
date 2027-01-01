/**
 * 크루방 상단 메뉴 좌우 스와이프 — 순수 제스처 판정 로직 (DOM · React 비의존)
 *
 *  · 상단 메뉴바 순서대로 본문을 좌우로 넘겨 다음/이전 메뉴 탭으로 이동한다(양 끝 순환).
 *  · 세로 스크롤과 충돌하지 않도록 가로 이동이 명확히 우세할 때만(>= 1.35배) 스와이프로 확정한다.
 *  · 메뉴 안쪽의 가로 스크롤 요소(표 · 가로 카드 · 캘린더 · 카드 하단 3장 슬라이드 등)나
 *    입력칸 위에서 시작한 제스처는 절대 가로채지 않는다.
 *  · 클라이언트 컴포넌트(CrewRoomSwipeArea)와 단위 테스트가 같은 함수를 쓴다.
 */

/** 이 속성이 붙은 요소(또는 그 자손) 위에서 시작한 터치는 바깥 메뉴 스와이프를 무시한다 */
export const ROOM_SWIPE_IGNORE_ATTR = "data-room-swipe-ignore";

/** 손가락이 이만큼(px) 움직인 뒤에야 가로/세로 축을 확정한다 */
export const ROOM_SWIPE_START_PX = 10;

/** 손을 뗄 때 이 거리(px) 이상 가로로 움직였으면 탭을 넘긴다 */
export const ROOM_SWIPE_THRESHOLD_PX = 56;

/** 가로 이동이 세로 이동보다 이 배수 이상 커야 가로 스와이프로 본다 */
export const ROOM_SWIPE_AXIS_RATIO = 1.35;

/**
 * 손가락 이동(dx, dy)이 아직 축 결정 전이면 null, 가로 스와이프면 "x", 세로 스크롤이면 "y".
 *  · 시작 임계값(ROOM_SWIPE_START_PX) 전에는 null 을 돌려 판단을 미룬다.
 *  · |dx| > |dy| * 1.35 일 때만 "x" — 조금이라도 세로로 기울면 세로 스크롤에 양보한다.
 */
export function resolveRoomSwipeAxis(
  dx: number,
  dy: number,
  startPx: number = ROOM_SWIPE_START_PX,
): "x" | "y" | null {
  const ax = Math.abs(Number.isFinite(dx) ? dx : 0);
  const ay = Math.abs(Number.isFinite(dy) ? dy : 0);
  if (ax < startPx && ay < startPx) return null;
  return ax > ay * ROOM_SWIPE_AXIS_RATIO ? "x" : "y";
}

/**
 * 손을 뗀 시점의 이동량으로 탭 전환 여부·방향을 결정한다.
 *  · 반환 +1 = 다음 탭(손가락이 왼쪽으로 → 오른쪽 내용에서 다음 메뉴), -1 = 이전 탭, 0 = 전환 없음
 *  · 가로 이동이 세로 이동보다 명확히 우세하고(|dx| > |dy| * 1.35) 기준 거리 이상일 때만 전환한다.
 */
export function resolveRoomSwipeStep(
  dx: number,
  dy: number,
  thresholdPx: number = ROOM_SWIPE_THRESHOLD_PX,
  axisRatio: number = ROOM_SWIPE_AXIS_RATIO,
): 1 | -1 | 0 {
  const x = Number.isFinite(dx) ? dx : 0;
  const y = Number.isFinite(dy) ? dy : 0;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  if (ax < thresholdPx) return 0;
  if (ax <= ay * axisRatio) return 0;
  return x < 0 ? 1 : -1;
}

/** 드래그 중 화면에 보여 줄 이동량(px) — 저항을 줘 최대 maxDragPx 까지만 따라온다 */
export function dragFeedbackPx(dx: number, maxDragPx: number = 48): number {
  const x = Number.isFinite(dx) ? dx : 0;
  const clamped = Math.max(-maxDragPx * 2, Math.min(maxDragPx * 2, x)) * 0.45;
  return Math.max(-maxDragPx, Math.min(maxDragPx, clamped));
}

/**
 * 이 요소 위에서 시작한 터치를 바깥 메뉴 스와이프가 무시해야 하는지.
 *  · data-room-swipe-ignore 속성(카드 하단 슬라이드 등 자체 제스처를 가진 요소)
 *  · 입력·편집 요소(input · textarea · select · contenteditable)
 *  · 안쪽 가로 스크롤 컨테이너(scrollWidth > clientWidth 이고 overflow-x 가 auto/scroll)
 */
export function shouldIgnoreRoomSwipeTarget(info: {
  ignoreAttr?: boolean;
  editable?: boolean;
  horizontalScrollable?: boolean;
}): boolean {
  return Boolean(info.ignoreAttr || info.editable || info.horizontalScrollable);
}

/** 요소가 스스로 가로 스크롤되는 컨테이너인지 (overflow-x auto/scroll + 넘치는 내용) */
export function isHorizontalScrollContainer(info: {
  overflowX: string | null | undefined;
  scrollWidth: number;
  clientWidth: number;
}): boolean {
  const ox = (info.overflowX ?? "").toLowerCase();
  if (ox !== "auto" && ox !== "scroll" && ox !== "overlay") return false;
  if (!Number.isFinite(info.scrollWidth) || !Number.isFinite(info.clientWidth)) return false;
  return info.scrollWidth > info.clientWidth + 2;
}

/** 편집 가능한 요소 태그인지 */
export function isEditableTag(tagName: string | null | undefined): boolean {
  const tag = (tagName ?? "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}
