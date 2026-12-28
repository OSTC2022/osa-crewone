/**
 * MY CARD 「카드에 표시할 항목」 정의 — 순수 모듈 (import 없음 · 단위 테스트용)
 *
 *  · 7종: 한 줄 소개 · 대표 PB · 마일리지 · VDOT · 내 뱃지 · 팔로워 · 소속 크루
 *  · 「최근 러닝」·「대표 신발」은 MY CARD 에서 제거(2026-12-28)
 *      · 최근 러닝 → 마일리지 박스를 누르면 /me?tab=logs 상세로 이동
 *      · 대표 신발 → PB 배너 아래 텍스트 칩 제거 · 마일리지 박스 안 운동화 아이콘(호버/탭 시 툴팁)으로 이동
 *      · 예전 저장값 hidden[] 에 `recentRun`·`shoe` 가 남아 있어도 알 수 없는 id 로 무해하게 버린다 (DB 스키마 변경 없음)
 *  · 저장은 crew_members.card_customization.hidden[] (끈 항목 id 목록) + displayVersion (DB 스키마 변경 없음)
 *  · 하위호환: displayVersion 이 없는 기존 저장값도 기존 6종 + `소속 크루` ON (기본 OFF 항목 없음)
 */

export const CARD_DISPLAY_ITEMS = [
  { id: "bio", label: "한 줄 소개" },
  { id: "pb", label: "대표 PB" },
  { id: "mileage", label: "마일리지" },
  { id: "vdot", label: "VDOT" },
  { id: "badges", label: "내 뱃지" },
  { id: "social", label: "팔로워" },
  { id: "crew", label: "소속 크루" },
] as const;

export type CardDisplayItemId = (typeof CARD_DISPLAY_ITEMS)[number]["id"];

export const CARD_DISPLAY_IDS: readonly string[] = CARD_DISPLAY_ITEMS.map((i) => i.id);

/** 표시 항목 스키마 버전 2 — 소속 크루 추가 (최근 러닝·대표 신발은 제거되어 저장값에 남아 있어도 무시) */
export const CARD_DISPLAY_SCHEMA_VERSION = 2;

/** 기본 OFF 항목 없음 — 7종 모두 기본 ON */
export const CARD_DISPLAY_DEFAULT_HIDDEN: readonly CardDisplayItemId[] = [];

export type CardDisplayState = {
  hidden?: string[] | null;
  displayVersion?: number;
};

/**
 * 저장된 hidden + displayVersion 를 현재 스키마(7종) 기준으로 정규화한다.
 *  · 알 수 없는 id(제거된 `recentRun`·`shoe` 포함)·중복은 버린다
 *  · displayVersion 이 현재보다 낮으면(구버전 저장값) 기본 OFF 항목을 hidden 에 추가한다
 *  · 반환값은 항상 현재 displayVersion
 */
export function normalizeCardDisplayState(rawHidden: unknown, rawVersion: unknown): { hidden: string[]; displayVersion: number } {
  const hidden: string[] = [];
  if (Array.isArray(rawHidden)) {
    for (const item of rawHidden) {
      if (typeof item !== "string") continue;
      const id = item.trim();
      if (!CARD_DISPLAY_IDS.includes(id) || hidden.includes(id)) continue;
      hidden.push(id);
    }
  }
  const version = typeof rawVersion === "number" && Number.isFinite(rawVersion) ? rawVersion : 1;
  if (version < CARD_DISPLAY_SCHEMA_VERSION) {
    for (const id of CARD_DISPLAY_DEFAULT_HIDDEN) {
      if (!hidden.includes(id)) hidden.push(id);
    }
  }
  return { hidden, displayVersion: CARD_DISPLAY_SCHEMA_VERSION };
}

/** 표시 항목이 숨김인지 — 구버전 저장값(displayVersion 없음)에는 새 항목 기본값을 적용 */
export function isCardDisplayItemHidden(custom: CardDisplayState | null | undefined, id: CardDisplayItemId): boolean {
  const hidden = Array.isArray(custom?.hidden) ? (custom?.hidden as string[]) : [];
  if (hidden.includes(id)) return true;
  if ((custom?.displayVersion ?? 1) < CARD_DISPLAY_SCHEMA_VERSION) {
    return CARD_DISPLAY_DEFAULT_HIDDEN.includes(id);
  }
  return false;
}

/** 현재 7종 상태를 모두 펼친 hidden 배열에서 특정 항목 하나만 뒤집는다 (꾸미기 토글용) */
export function toggleCardDisplayItem(custom: CardDisplayState | null | undefined, id: CardDisplayItemId): { hidden: string[]; displayVersion: number } {
  const current = normalizeCardDisplayState(custom?.hidden, custom?.displayVersion);
  const hidden: string[] = [];
  for (const it of CARD_DISPLAY_ITEMS) {
    const isHidden = it.id === id ? !isCardDisplayItemHidden({ hidden: current.hidden, displayVersion: current.displayVersion }, it.id) : isCardDisplayItemHidden({ hidden: current.hidden, displayVersion: current.displayVersion }, it.id);
    if (isHidden) hidden.push(it.id);
  }
  return { hidden, displayVersion: CARD_DISPLAY_SCHEMA_VERSION };
}
