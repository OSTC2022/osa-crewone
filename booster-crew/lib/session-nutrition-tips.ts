/**
 * 크루원 「오늘의 영양 팁」 — 세션 타입별 스포츠영양학 기반 컴팩트 가이드 (순수 모듈)
 *
 *  · 일반 권장 범위 기준 · 특정 브랜드·처방 표현 금지.
 *  · 한국 러너가 바로 사 먹거나 집에서 챙기기 쉬운 한국식 메뉴 위주로 구성한다.
 *  · /my-plan 「오늘의 훈련」 카드에서 1줄 핵심 요약 + 펼치기(근거 2~3줄)로 보여 준다.
 */
import type { PlannerDayKind } from "@/lib/training-planner";

export type NutritionTipKey = "easy" | "quality" | "long" | "rest" | "taper" | "race";

export type NutritionTip = {
  key: NutritionTipKey;
  /** 짧은 제목 (예: "이지런 · 회복") */
  title: string;
  /** 기본 1줄 핵심 요약 (전 · 중 · 직후) */
  headline: string;
  /** 펼치기 근거 2~3줄 */
  details: string[];
  /** 개인차·위장 적응 참고 1줄 */
  note: string;
};

export const NUTRITION_TIPS: Record<NutritionTipKey, NutritionTip> = {
  easy: {
    key: "easy",
    title: "이지런 · 회복 (60분 이하)",
    headline: "전 공복·가벼운 간식 무방 · 물/보리차 · 직후 평소 집밥(밥+국+반찬+계란/생선/두부)",
    details: [
      "출발 전 배가 불편하지 않을 만큼만 — 공복이 편하면 그대로 달려도 좋아요. 물이나 보리차 한 잔은 챙기세요.",
      "직후엔 특별한 보충제 없이 평소 집밥이면 충분해요 — 밥 반~한 공기, 국, 반찬 1~2개, 계란·생선·두부 중 하나.",
      "60분이 넘는 이지런이면 출발 30분 전 바나나·식빵 소량이나 직후 우유·두유 한 잔을 더해 주세요.",
    ],
    note: "아침을 건너뛰거나 위장이 약한 날엔 본인 컨디션에 맞게 소량만 챙기세요.",
  },
  quality: {
    key: "quality",
    title: "템포 · LT · 인터벌 · 스피드",
    headline: "전 2~3시간 흰쌀밥·주먹밥·식빵·바나나 · 직후 30~45분 내 탄수:단백질 3:1 + 전해질·수분",
    details: [
      "출발 2~3시간 전에 흰쌀밥·주먹밥·식빵 같은 소화 쉬운 탄수화물로 한 끼. 시간이 없으면 30~60분 전 바나나·식빵 소량만.",
      "직후 30~45분 안에 탄수화물:단백질을 약 3:1로 — 삼각김밥·바나나+흰우유·두유·미숫가루, 또는 제육·닭갈비 덮밥·국밥·된장찌개+밥+계란.",
      "땀을 많이 흘렸다면 물과 전해질(이온음료·소금 살짝)을 나눠서 보충하세요.",
    ],
    note: "새 보충제나 젤은 고강도 훈련 전날 처음 먹지 말고 평소 먹어 본 것만.",
  },
  long: {
    key: "long",
    title: "LSD · 장거리 (90분 이상)",
    headline: "전 흰밥+계란찜·김·우동·칼국수 · 중 45~60분마다 양갱·젤·바나나·이온음료(탄수 30~60g) · 직후 설렁탕/순대국밥/닭곰탕+밥",
    details: [
      "출발 2~3시간 전 복합탄수화물로 든든하게 — 흰밥+계란찜·김, 우동·칼국수처럼 소화 쉬운 한식도 좋아요.",
      "달리는 중 45~60분마다 탄수화물 30~60g — 양갱·에너지젤·바나나와 이온음료로 나트륨·수분을 조금씩 나눠 섭취하세요.",
      "직후엔 글리코겐과 근육 회복을 함께 — 설렁탕·순대국밥(기름기 조절)·닭곰탕+밥에 물·전해질을 더하세요.",
    ],
    note: "위장은 훈련 때마다 적응이 필요해요 — 대회 날 쓸 젤·음료는 긴 러닝에서 미리 테스트하세요.",
  },
  rest: {
    key: "rest",
    title: "휴식일",
    headline: "단백질(두부·계란·생선·고기) 끼니별 고르게 + 제철 나물·채소·밥 적당량 · 물 유지 · 늦은 카페인/과음 주의",
    details: [
      "두부·계란·생선·고기를 끼니마다 고르게 — 근육 회복에 필요한 단백질은 한 끼에 몰기보다 나눠 먹어요.",
      "밥 적당량에 제철 나물·채소 반찬을 더하고, 물은 목이 마르기 전에 조금씩 마셔요.",
      "오후 늦게 카페인을 마시거나 과음하면 깊은 잠(근육 회복)이 방해받으니 주의하세요.",
    ],
    note: "체중 관리 중이라면 끼니를 거르기보다 단백질·나물 비중을 높이는 쪽이 회복에 좋아요.",
  },
  taper: {
    key: "taper",
    title: "테이퍼 · 레이스 전",
    headline: "1~2일 전 저섬유질 탄수화물 비중↑(흰쌀밥·우동·카스테라·바나나) · 매운/기름진 찌개·생채소·새 음식 피하기",
    details: [
      "대회 1~2일 전부터 흰쌀밥·우동·카스테라·바나나처럼 저섬유질 탄수화물 비중을 조금씩 올려 글리코겐을 채워요(카보로딩).",
      "매운·기름진 찌개, 생채소·섬유질 많은 음식, 평소 안 먹던 음식은 위장을 부을 수 있으니 피하세요.",
      "수분은 평소처럼 — 대회 전날 밤 물을 억지로 많이 마시면 자다 깨고 컨디션이 떨어져요.",
    ],
    note: "경기 당일 검증 안 된 새 음식·젤 금지 — 평소 연습 때 먹어 본 메뉴만 드세요.",
  },
  race: {
    key: "race",
    title: "레이스 데이",
    headline: "출발 2~3시간 전 평소 먹던 흰밥·죽·바나나 소량 · 경기 중 젤·이온음료 · 새 음식·젤 금지",
    details: [
      "출발 2~3시간 전에 평소 대회 전날 먹어 보던 흰밥·죽·바나나로 가볍게 — 국물·기름진 음식은 피하세요.",
      "경기 중에는 미리 연습한 탄수화물(젤·양갱·이온음료)을 일정한 간격으로 조금씩 챙기세요.",
      "물·전해질은 목마르기 전에 스테이션마다 소량씩 — 한꺼번에 많이 마시면 배가 불어요.",
    ],
    note: "경기 당일 검증 안 된 새 음식·젤 금지 — 평소 연습 때 먹어 본 메뉴만 드세요.",
  },
};

/** 세션 종류 → 영양 팁 키 */
export function nutritionTipKeyFor(day: { kind: PlannerDayKind; isRace?: boolean | null }, phase?: string | null): NutritionTipKey | null {
  if (day.isRace || day.kind === "race") return "race";
  if (day.kind === "rest") return "rest";
  if (phase === "taper") return "taper";
  switch (day.kind) {
    case "easy":
    case "recovery":
      return "easy";
    case "long":
      return "long";
    case "hills":
    case "tempo":
    case "threshold":
    case "interval":
    case "speed":
      return "quality";
    default:
      return null;
  }
}

/** 날짜의 세션에 맞는 영양 팁 (플랜 밖·레이스 외 null 없음) */
export function nutritionTipForDay(
  day: { kind: PlannerDayKind; isRace?: boolean | null } | null | undefined,
  phase?: string | null,
): NutritionTip | null {
  if (!day) return null;
  const key = nutritionTipKeyFor(day, phase);
  return key ? NUTRITION_TIPS[key] : null;
}
