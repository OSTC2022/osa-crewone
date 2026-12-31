/**
 * 크루원 「보강운동 영상 보관함」 — 라이브러리 100종(전량 실사 루프 영상) 카드 목록 · 필터 · 검색
 *
 *  · 부위/카테고리 필터 칩: 전체 · 하체 · 발목/종아리 · 코어 · 워밍업 · 스트레칭/회복
 *  · 검색: 운동명 · 짧은 이름 · 부위 · 힘 들어가는 곳 · 장비(웨이트·덤벨·바벨·케틀벨·머신) · 카테고리 키워드 즉시 필터 (공백으로 여러 단어 AND)
 *  · 순수 모듈 — 클라이언트 컴포넌트·단위 테스트 공용.
 *  · 보관함(/strength) · ＋ 보강운동 불러오기 피커는 관리자 전용 (lib/strength-library-access.ts).
 */
import { getStrengthVideoAsset, hasStrengthVideo } from "@/lib/strength-video-assets";
import { STRENGTH_EXERCISES, type StrengthCategory } from "@/lib/training-strength-library";

export type StrengthLibraryChipKey = "all" | StrengthCategory;

/** 부위/카테고리 필터 칩 — 전체 · 하체 · 발목/종아리 · 코어 · 워밍업 · 스트레칭/회복 */
export const STRENGTH_LIBRARY_CHIPS: Array<{ key: StrengthLibraryChipKey; label: string }> = [
  { key: "all", label: "전체" },
  { key: "lower", label: "하체" },
  { key: "ankle", label: "발목/종아리" },
  { key: "core", label: "코어" },
  { key: "warmup", label: "워밍업" },
  { key: "stretch", label: "스트레칭/회복" },
];

/** 검색에 함께 걸리는 부위·카테고리 키워드 */
const CATEGORY_SEARCH_LABEL: Record<StrengthCategory, string> = {
  lower: "하체 무릎 허벅지 엉덩이 둔근",
  ankle: "발목 종아리 발바닥 아킬레스",
  core: "코어 골반 복부 옆구리",
  warmup: "워밍업 가동성 스트레칭 준비",
  stretch: "스트레칭 회복 이완 마사지 폼롤러",
};

export type StrengthLibraryEntry = {
  id: string;
  name: string;
  shortName: string;
  category: StrengthCategory;
  bodyPart: string;
  targetMuscleLabel: string;
  equipment: string;
  sets: number;
  reps: string;
  poster: string;
  videoUrl: string;
};

/** 웨이트(기구·중량) 장비 키워드 — 검색어 「웨이트」로 걸러 낼 때도 함께 쓴다 */
const WEIGHTED_EQUIPMENT_RE = /덤벨|바벨|케틀벨|머신|중량/;

/** 검색용 장비 키워드 — 기구·중량 운동이면 「웨이트」도 함께 걸린다 */
export function strengthEquipmentSearchText(equipment: string): string {
  return WEIGHTED_EQUIPMENT_RE.test(equipment) ? `${equipment} 웨이트` : equipment;
}

/** 라이브러리 100종(전량 실사 영상 등록)을 카드 목록으로 만든다 (부위 순서 유지) */
export function buildStrengthLibraryEntries(): StrengthLibraryEntry[] {
  const out: StrengthLibraryEntry[] = [];
  for (const ex of STRENGTH_EXERCISES) {
    if (!hasStrengthVideo(ex.id)) continue;
    const asset = getStrengthVideoAsset(ex.id);
    if (!asset) continue;
    const spec = ex.specs.base;
    out.push({
      id: ex.id,
      name: ex.name,
      shortName: ex.shortName,
      category: ex.category,
      bodyPart: ex.bodyPart,
      targetMuscleLabel: ex.targetMuscleLabel,
      equipment: ex.equipment,
      sets: spec.sets,
      reps: spec.reps,
      poster: asset.poster,
      videoUrl: asset.src,
    });
  }
  return out;
}

/** 운동명 · 부위 · 키워드 즉시 필터 — 공백으로 여러 단어를 넣으면 모두 포함해야 통과 */
export function filterStrengthLibraryEntries(
  entries: StrengthLibraryEntry[],
  query: string,
  chip: StrengthLibraryChipKey,
): StrengthLibraryEntry[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    if (chip !== "all" && e.category !== chip) return false;
    if (tokens.length === 0) return true;
    const hay =
      `${e.name} ${e.shortName} ${e.bodyPart} ${e.targetMuscleLabel} ${strengthEquipmentSearchText(e.equipment)} ${CATEGORY_SEARCH_LABEL[e.category]}`.toLowerCase();
    return tokens.every((t) => hay.includes(t));
  });
}
