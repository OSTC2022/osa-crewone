/**
 * /my-plan 날짜 상세 시트 — 「카드 형식」 슬라이드(전날 ↔ 현재 ↔ 다음 날 3장 트랙) 순수 로직
 *
 *  · 시트 안쪽 트랙은 항상 3장(이전 날 · 현재 날 · 다음 날)이다. 가운데 카드만 실제 선택 날짜이고
 *    양옆 카드는 살짝 비쳐 보이는 이웃 카드 — 없는 쪽(첫날의 이전 / 마지막 날의 다음)은 빈 슬롯으로 둔다.
 *  · 손가락 드래그를 실시간으로 따라오며(drag follow) 카드 폭의 20~25% 이상 밀거나 빠르게 플릭하면
 *    다음/이전 카드로 넘어간다. 250~300ms ease-out 전환 뒤 트랙을 다시 가운데로 맞춰(같은 커밋) 끊김을 없앤다.
 *  · 컴포넌트(components/my-plan-view.tsx)가 이 순수 함수들만 호출한다.
 */

export type DaySlideDir = 1 | -1;
export type DaySlidePosition = "prev" | "current" | "next";

/** 카드 전환 애니메이션 길이(ms) — 250~300ms ease-out */
export const DAY_SLIDE_DURATION_MS = 280;
/** 스와이프로 넘기는 임계값 — 카드 폭 대비 비율(20~25%) */
export const DAY_SLIDE_THRESHOLD_RATIO = 0.22;
/** 빠른 플릭으로 인정하는 최소 속도(px/ms) */
export const DAY_SLIDE_FLICK_VELOCITY = 0.5;
/** 플릭으로 넘기려면 최소 이만큼은 움직여야 한다(px) */
export const DAY_SLIDE_FLICK_MIN_PX = 28;
/** 첫날/마지막 날(또는 잠긴 주 경계)에서 바깥으로 당길 때의 저항 배수 */
export const DAY_SLIDE_EDGE_RESISTANCE = 0.25;
/** 가로 드래그 잠금 — 가로 이동이 세로 이동의 이 배수보다 클 때만 카드 넘김 */
export const DAY_SLIDE_HORIZONTAL_LOCK_RATIO = 1.4;
/** 가로/세로 잠금을 판단하기 전 최소 이동량(px) */
export const DAY_SLIDE_LOCK_SLOP_PX = 10;
/** 스와이프 속도를 재는 최근 샘플 창(ms) */
export const DAY_SLIDE_VELOCITY_WINDOW_MS = 100;

/** prefers-reduced-motion: reduce 면 전환 시간 0(즉시 전환) */
export function daySlideDurationMs(reducedMotion: boolean): number {
  return reducedMotion ? 0 : DAY_SLIDE_DURATION_MS;
}

/**
 * 포인터 이동 첫 판정 — 가로가 세로보다 뚜렷할 때만 "x"(카드 드래그로 잠금),
 * 아니면 "y"(세로 스크롤에 양보). 아직 최소 이동량 전이면 null(판단 보류).
 */
export function lockDaySlideAxis(
  dx: number,
  dy: number,
  slop: number = DAY_SLIDE_LOCK_SLOP_PX,
): "x" | "y" | null {
  if (Math.abs(dx) < slop && Math.abs(dy) < slop) return null;
  if (Math.abs(dx) > Math.abs(dy) * DAY_SLIDE_HORIZONTAL_LOCK_RATIO) return "x";
  return "y";
}

/** 현재 날짜 기준 이전/다음 날짜 — 잠긴 주 · 첫날/마지막 날 경계면 null */
export function adjacentDaySlideDate(
  days: ReadonlyArray<{ date: string }>,
  currentDate: string,
  dir: DaySlideDir,
): string | null {
  const idx = days.findIndex((d) => d.date === currentDate);
  if (idx < 0) return null;
  const target = days[idx + dir];
  return target ? target.date : null;
}

/** 트랙을 항상 3장으로 유지하는 슬롯 — 없는 쪽은 date: null 인 빈 슬롯 */
export type DaySlideSlot = { position: DaySlidePosition; date: string | null; active: boolean };

export function buildDaySlideSlots(
  days: ReadonlyArray<{ date: string }>,
  currentDate: string | null,
): [DaySlideSlot, DaySlideSlot, DaySlideSlot] {
  const idx = currentDate ? days.findIndex((d) => d.date === currentDate) : -1;
  const dateAt = (offset: number): string | null => {
    if (idx < 0) return null;
    const day = days[idx + offset];
    return day ? day.date : null;
  };
  return [
    { position: "prev", date: dateAt(-1), active: false },
    { position: "current", date: dateAt(0), active: idx >= 0 },
    { position: "next", date: dateAt(1), active: false },
  ];
}

/**
 * 드래그 중 손가락을 따라가는 트랙 이동량(px, 가운데 기준 상대값)
 *  · 안쪽 방향은 손가락 그대로, 양 끝 바깥 방향은 0.25 배 저항
 */
export function daySlideDragOffset(dx: number, canMove: { hasPrev: boolean; hasNext: boolean }): number {
  const atEdge = (dx < 0 && !canMove.hasNext) || (dx > 0 && !canMove.hasPrev);
  return atEdge ? dx * DAY_SLIDE_EDGE_RESISTANCE : dx;
}

/** 카드가 완전히 넘어갔을 때의 트랙 이동량(px) — 다음 날이면 왼쪽(-), 전날이면 오른쪽(+) */
export function daySlideCommitOffset(dir: DaySlideDir, slotWidth: number): number {
  const width = Math.max(0, slotWidth);
  if (width <= 0) return 0;
  return dir === 1 ? -width : width;
}

/**
 * 트랙 transform — 가운데(현재) 슬롯 기준 위치는 margin-left:-100% 로 잡고,
 * 이 transform 은 따라오는 드래그/전환 오프셋(px)만 더한다. 오프셋 0 이면 transform 자체를
 * 쓰지 않아(position:fixed 자세 가이드 모달의 기준이 뷰포트로 유지) 트랙 위에 transform 이 남지 않는다.
 */
export function daySlideTrackTransform(offsetPx: number): string {
  const safe = Number.isFinite(offsetPx) ? Math.round(offsetPx * 100) / 100 : 0;
  return `translate3d(${safe}px, 0, 0)`;
}

export type DaySlideSwipeInput = {
  /** 손가락 원래 이동량(px, 왼쪽이 음수) */
  dx: number;
  /** 최근 이동 속도(px/ms, 왼쪽이 음수) */
  velocity?: number;
  /** 카드 한 장의 폭(px) */
  slotWidth: number;
  hasPrev: boolean;
  hasNext: boolean;
  thresholdRatio?: number;
};

/**
 * 스와이프 종료 판정 — 다음 중 하나면 그 방향으로 넘긴다:
 *  ① 카드 폭의 thresholdRatio(기본 22%) 이상 밀었을 때
 *  ② 짧게라도(28px 이상) 빠른 플릭(기본 0.5px/ms)이었을 때
 * 경계(이전/다음 날 없음 · 잠긴 주)에서는 밀어도 넘어가지 않는다.
 */
export function resolveDaySlideSwipe(input: DaySlideSwipeInput): { dir: DaySlideDir } | null {
  const { dx, velocity = 0, slotWidth, hasPrev, hasNext } = input;
  const ratio = input.thresholdRatio ?? DAY_SLIDE_THRESHOLD_RATIO;
  const threshold = Math.max(1, slotWidth) * ratio;
  if (dx <= -threshold && hasNext) return { dir: 1 };
  if (dx >= threshold && hasPrev) return { dir: -1 };
  if (Math.abs(dx) >= DAY_SLIDE_FLICK_MIN_PX) {
    if (velocity <= -DAY_SLIDE_FLICK_VELOCITY && dx < 0 && hasNext) return { dir: 1 };
    if (velocity >= DAY_SLIDE_FLICK_VELOCITY && dx > 0 && hasPrev) return { dir: -1 };
  }
  return null;
}

/** 최근 샘플(시간 오름차순)에서 손가락 속도(px/ms) — windowMs 보다 오래된 샘플은 버린다 */
export function daySlideVelocity(
  samples: ReadonlyArray<{ t: number; x: number }>,
  windowMs: number = DAY_SLIDE_VELOCITY_WINDOW_MS,
): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  let first = samples[0];
  for (let i = samples.length - 1; i >= 0; i -= 1) {
    if (last.t - samples[i].t <= windowMs) first = samples[i];
    else break;
  }
  const dt = last.t - first.t;
  if (dt <= 0) return 0;
  return (last.x - first.x) / dt;
}
