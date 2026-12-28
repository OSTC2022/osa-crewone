/**
 * MY CARD 표시 데이터 헬퍼 — 순수 모듈 (import 없음 · 단위 테스트용)
 *
 *  · 기본 신발(마일리지 박스 안 운동화 아이콘 툴팁): 내 신발장(crew_member_shoes)의
 *      활성 신발 중 기본 신발(is_default) 1켤레 — 없으면 null (아이콘 미표시).
 *      표시 이름은 별칭 우선, 없으면 "브랜드 모델". 누적 거리(km)는 initial_km + 연결된 기록 합계.
 *  · 「최근 러닝」 요약 박스와 「대표 신발」 텍스트 칩은 MY CARD 에서 제거(2026-12-28).
 *      · 최근 러닝 → 마일리지 박스를 누르면 /me?tab=logs 상세로 이동
 *      · 대표 신발 → 마일리지 박스 안 운동화 아이콘(호버/탭 시 어떤 신발인지 툴팁)으로 이동
 *  · 소속 크루: 호출부(페이지)가 대표 크루 1개(⭐ 대항전 대표 → 주 크루 → 먼저 가입한 승인 크루)를 넘긴다.
 *      MY CARD 뱃지 줄 맨 앞 엠블럼(이미지 또는 블루톤 이니셜)으로만 보이고, 없으면 null(카드에서 숨김).
 */

export type MyCardShoeLike = {
  brand?: string | null;
  model?: string | null;
  nickname?: string | null;
  status?: string | null;
  isDefault?: boolean | null;
  totalKm?: number | string | null;
};

/** MY CARD 마일리지 박스 안 운동화 아이콘 툴팁에 넣는 기본 신발 정보 */
export type MyCardDefaultShoe = {
  /** 표시 이름 — 별칭 우선, 없으면 "브랜드 모델" */
  name: string;
  brand: string | null;
  model: string | null;
  nickname: string | null;
  /** 누적 거리(km) — 값이 없으면 null */
  totalKm: number | null;
};

/** lib/member-shoes.shoeDisplayName 과 같은 규칙 — 별칭 우선, 없으면 "브랜드 모델" */
function shoeLabelOf(shoe: MyCardShoeLike): string | null {
  const nick = (shoe.nickname ?? "").trim();
  if (nick) return nick;
  const full = [(shoe.brand ?? "").trim(), (shoe.model ?? "").trim()].filter(Boolean).join(" ");
  return full || null;
}

/**
 * 기본 신발(활성 + isDefault) 1켤레 — 없으면 null (마일리지 박스 운동화 아이콘 숨김).
 *  · 기본 지정이 없는 회원은 아이콘을 표시하지 않는다 (활성 신발이 있어도 isDefault 가 아니면 제외).
 */
export function pickMyCardDefaultShoe(shoes: readonly MyCardShoeLike[] | null | undefined): MyCardDefaultShoe | null {
  const active = (shoes ?? []).filter((s) => s && s.status !== "retired");
  const picked = active.find((s) => s.isDefault);
  if (!picked) return null;
  const name = shoeLabelOf(picked);
  if (!name) return null;
  const rawKm = picked.totalKm;
  const kmRaw = rawKm === null || rawKm === undefined || rawKm === "" ? Number.NaN : Number(rawKm);
  const totalKm = Number.isFinite(kmRaw) && kmRaw >= 0 ? Math.round(kmRaw * 10) / 10 : null;
  return {
    name,
    brand: (picked.brand ?? "").trim() || null,
    model: (picked.model ?? "").trim() || null,
    nickname: (picked.nickname ?? "").trim() || null,
    totalKm,
  };
}
