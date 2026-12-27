/**
 * 회원 프로필 모달(MY CARD) — 「개인 카드」 ↔ 「크루 카드」 슬라이드 순수 로직
 *
 *  · 슬라이드 0 = 개인 카드(MY CARD) · 슬라이드 1 = 소속 크루 카드(크루 정보 + 크루방/크루 페이지 이동)
 *  · 소속 크루가 없는 회원은 개인 카드 1장만 — 빈 크루 슬라이드를 만들지 않는다.
 *  · 컴포넌트(components/member-profile-modal.tsx)가 탭 클릭·스와이프·드래그 저항에 그대로 쓴다.
 */

export type MemberCardSlide = 0 | 1;

/** 상단 탭 라벨 — 순서는 슬라이드 인덱스와 1:1 */
export const MEMBER_CARD_SLIDE_LABELS = ["개인 카드", "크루 카드"] as const;

/** 소속 크루 유무에 따른 슬라이드 수 — 크루가 없으면 개인 카드 1장 단독 */
export function memberCardSlideCount(hasCrew: boolean): 1 | 2 {
  return hasCrew ? 2 : 1;
}

/** 현재 슬라이드 정규화 — 크루가 없거나 범위 밖 값이면 항상 개인 카드(0) */
export function clampMemberCardSlide(slide: number, hasCrew: boolean): MemberCardSlide {
  return hasCrew && slide === 1 ? 1 : 0;
}

/** 탭 클릭·키보드(←/→)·인디케이터 dot 전환 — 실제로 바뀔 때만 이동 방향과 함께 반환 */
export function stepMemberCardSlide(
  active: MemberCardSlide,
  target: number,
  hasCrew: boolean,
): { next: MemberCardSlide; dir: 1 | -1 } | null {
  if (!hasCrew) return null;
  const next: MemberCardSlide = target === 1 ? 1 : 0;
  if (next === active) return null;
  return { next, dir: next > active ? 1 : -1 };
}

/**
 * 드래그 중 손가락을 따라가는 이동량(px)
 *  · 왼쪽 끝(개인 카드에서 오른쪽으로) / 오른쪽 끝(크루 카드에서 왼쪽으로)은 0.25 배 저항
 */
export function memberCardDragOffset(active: MemberCardSlide, dx: number, hasCrew: boolean): number {
  if (!hasCrew) return 0;
  const atEdge = (active === 0 && dx > 0) || (active === 1 && dx < 0);
  return atEdge ? dx * 0.25 : dx;
}

/**
 * 스와이프 종료 — 임계값(기본 54px)을 넘은 반대 방향 이동만 슬라이드를 넘긴다.
 *  · 개인 카드(0)에서 왼쪽으로(-) → 크루 카드(1) / 크루 카드(1)에서 오른쪽으로(+) → 개인 카드(0)
 *  · 크루가 없으면 항상 null (개인 카드 단독)
 */
export function resolveMemberCardSwipe(
  active: MemberCardSlide,
  dx: number,
  hasCrew: boolean,
  threshold = 54,
): { next: MemberCardSlide; dir: 1 | -1 } | null {
  if (!hasCrew) return null;
  if (dx <= -threshold && active === 0) return { next: 1, dir: 1 };
  if (dx >= threshold && active === 1) return { next: 0, dir: -1 };
  return null;
}
