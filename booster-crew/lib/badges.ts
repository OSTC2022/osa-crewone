/**
 * 크루원(CrewOne) 50종 메탈릭 뱃지 컬렉션 — 클라이언트·서버 공용 순수 로직
 *
 *  · 초급자부터 엘리트까지 5개 등급(브론즈·실버·골드·플래티넘·레전드) · 5개 카테고리 · 정확히 50종
 *      - pb        기록·PB (22종)        — crew_official_records(status='active') 공식 인증 기록 기준
 *      - mileage   마일리지 (10종)       — crew_mileage_logs 러닝 거리 기준 (월간 최고 5 + 누적 5)
 *      - streak    연속·단일런 (7종)     — crew_mileage_logs 날짜·단일 거리 기준
 *      - community 출석·커뮤니티 (6종)   — 정기런 출석 · 게시글 · 팔로워 · 공식 기록 인증
 *      - special   스페셜·스타일 (5종)   — 가민 연동 · 얼리버드 · 나이트 · 주말 · 챌린지
 *  · 별도 수동 DB 조작 없이 서버 실데이터로 즉시 판정한다.
 *  · 마일리지 뱃지는 "내가 실제로 달린 기록"(distance_km)을 기준으로 한다.
 *    (개인 마일리지에는 어떤 룰도 적용되지 않는다 — 시즌/챌린지 점수만 별도 룰을 적용)
 */

export type BadgeTier = "bronze" | "silver" | "gold" | "platinum" | "legend";

export type BadgeCategory = "pb" | "mileage" | "streak" | "community" | "special";

/** 엠블럼 외형 — 방패(shield) · 육각(hex) · 원형 메달(medal) */
export type BadgeShape = "shield" | "hex" | "medal";

export type BadgeSymbol =
  | "flag"
  | "shoe"
  | "road"
  | "mountain"
  | "calendar"
  | "sun"
  | "moon"
  | "chat"
  | "users"
  | "watch"
  | "medal"
  | "trophy"
  | "bolt"
  | "stopwatch"
  | "spark";

export type OfficialDistanceKey = "5k" | "10k" | "half" | "full";

export type BadgeRule =
  | { kind: "pb_first"; distance: OfficialDistanceKey }
  | { kind: "pb_time"; distance: OfficialDistanceKey; thresholdSec: number }
  | { kind: "month_km"; km: number }
  | { kind: "total_km"; km: number }
  | { kind: "first_run" }
  | { kind: "streak"; days: number }
  | { kind: "single_run"; km: number }
  | { kind: "attendance"; count: number }
  | { kind: "first_post" }
  | { kind: "followers"; count: number }
  | { kind: "official_any" }
  | { kind: "garmin" }
  | { kind: "early_bird" }
  | { kind: "night_runner" }
  | { kind: "weekend"; count: number }
  | { kind: "challenge" };

export type BadgeDef = {
  id: string;
  name: string;
  /** 공유 카드 선택 목록·호환용 대표 이모지 (UI 엠블럼은 SVG) */
  emoji: string;
  category: BadgeCategory;
  tier: BadgeTier;
  shape: BadgeShape;
  symbol: BadgeSymbol;
  /** 엠블럼 가운데 큰 글자 (예: "10K", "HM", "500"). 없으면 symbol 아이콘 표시 */
  mark?: string;
  /** mark 아래 작은 보조 글자 (예: "SUB 40", "월간", "연속") */
  markSub?: string;
  /** 대표 뱃지(최대 3개) 정렬용 — 높을수록 대표성(상위 등급) 높음 */
  priority: number;
  /** 획득 조건 한 줄 */
  requirement: string;
  /** 짧은 설명 */
  hint: string;
  rule: BadgeRule;
};

export type BadgeTierMeta = {
  label: string;
  en: string;
  /** 메탈릭 링 그라데이션 stops (SVG·Canvas 공용) */
  stops: readonly string[];
  /** 안쪽 원판 그라데이션 */
  innerFrom: string;
  innerTo: string;
  /** 마크·심볼 색 */
  ink: string;
  /** 강조 글로우 (rgba) */
  glow: string;
};

export const BADGE_TIERS: Record<BadgeTier, BadgeTierMeta> = {
  bronze: {
    label: "브론즈",
    en: "BRONZE",
    stops: ["#f7d3b3", "#cf8246", "#7c3f16"],
    innerFrom: "#3b2214",
    innerTo: "#1d1009",
    ink: "#ffe4c7",
    glow: "rgba(207,130,70,0.35)",
  },
  silver: {
    label: "실버",
    en: "SILVER",
    stops: ["#ffffff", "#cbd5e1", "#7b8aa0"],
    innerFrom: "#293548",
    innerTo: "#111827",
    ink: "#f1f5f9",
    glow: "rgba(148,163,184,0.35)",
  },
  gold: {
    label: "골드",
    en: "GOLD",
    stops: ["#fff4b8", "#f5c04d", "#a8650a"],
    innerFrom: "#3d2b06",
    innerTo: "#1b1303",
    ink: "#ffe9a8",
    glow: "rgba(245,192,77,0.4)",
  },
  platinum: {
    label: "플래티넘",
    en: "PLATINUM",
    stops: ["#f4fcff", "#a9dcf7", "#4b7fa8"],
    innerFrom: "#0f2a42",
    innerTo: "#071725",
    ink: "#dff4ff",
    glow: "rgba(105,190,240,0.42)",
  },
  legend: {
    label: "레전드",
    en: "LEGEND",
    stops: ["#ffe08a", "#f0569f", "#7c3aed", "#22d3ee"],
    innerFrom: "#0b1030",
    innerTo: "#2a0f45",
    ink: "#ffe9a8",
    glow: "rgba(224,64,154,0.5)",
  },
};

export const BADGE_TIER_ORDER: readonly BadgeTier[] = ["bronze", "silver", "gold", "platinum", "legend"];

export const BADGE_CATEGORIES: readonly { key: BadgeCategory; label: string }[] = [
  { key: "pb", label: "기록·PB" },
  { key: "mileage", label: "마일리지" },
  { key: "streak", label: "연속·단일런" },
  { key: "community", label: "출석·커뮤니티" },
  { key: "special", label: "스페셜" },
];

export const BADGE_CATEGORY_LABEL: Record<BadgeCategory, string> = {
  pb: "기록·PB",
  mileage: "마일리지",
  streak: "연속·단일런",
  community: "출석·커뮤니티",
  special: "스페셜",
};

const DISTANCE_LABEL: Record<OfficialDistanceKey, string> = {
  "5k": "5K",
  "10k": "10K",
  half: "하프",
  full: "풀",
};

function pbTimeBadge(
  id: string,
  name: string,
  emoji: string,
  tier: BadgeTier,
  priority: number,
  mark: string,
  markSub: string,
  distance: OfficialDistanceKey,
  thresholdSec: number,
  requirement: string,
  hint: string,
): BadgeDef {
  // 엠블럼 안에는 거리 마크(5K·10K·HM·FM)만 크게 표시한다 — 등급별 메탈릭 차이로 구분하고 기준 기록은 이름 아래에
  void markSub;
  return {
    id,
    name,
    emoji,
    category: "pb",
    tier,
    shape: "shield",
    symbol: "stopwatch",
    mark,
    priority,
    requirement,
    hint,
    rule: { kind: "pb_time", distance, thresholdSec },
  };
}

function pbFirstBadge(
  id: string,
  name: string,
  emoji: string,
  tier: BadgeTier,
  priority: number,
  distance: OfficialDistanceKey,
  requirement: string,
  hint: string,
): BadgeDef {
  return {
    id,
    name,
    emoji,
    category: "pb",
    tier,
    shape: "shield",
    symbol: "flag",
    priority,
    requirement,
    hint,
    rule: { kind: "pb_first", distance },
  };
}

function badge(def: Omit<BadgeDef, "shape" | "symbol"> & { shape?: BadgeShape; symbol?: BadgeSymbol }): BadgeDef {
  return { shape: "medal", symbol: "spark", ...def };
}

/** 뱃지 정의 — 정확히 50종 (기록·PB 22 + 마일리지 10 + 연속·단일런 7 + 출석·커뮤니티 6 + 스페셜 5) */
export const MEMBER_BADGES: readonly BadgeDef[] = [
  /* ── 1) 기록·PB — 5K (5종) ─────────────────────────────────────────── */
  pbFirstBadge("pb_5k_first", "첫 5K 완주", "🏁", "bronze", 600, "5k", "공식 인증 5K 완주 기록 1건 이상", "5km 공식 대회를 처음으로 완주한 러너"),
  pbTimeBadge("pb_5k_sub35", "5K Sub-35", "💨", "bronze", 590, "5K", "SUB 35", "5k", 2100, "공식 인증 5K 35:00 미만", "5km를 35분 안에 달린 첫 번째 관문"),
  pbTimeBadge("pb_5k_sub30", "5K Sub-30", "💨", "silver", 700, "5K", "SUB 30", "5k", 1800, "공식 인증 5K 30:00 미만", "5km 30분 이내 — 평균 6'00\"/km 페이스"),
  pbTimeBadge("pb_5k_sub25", "5K Sub-25", "⚡", "gold", 800, "5K", "SUB 25", "5k", 1500, "공식 인증 5K 25:00 미만", "5km 25분 이내 — 평균 5'00\"/km 페이스"),
  pbTimeBadge("pb_5k_sub20", "5K Sub-20", "💎", "platinum", 900, "5K", "SUB 20", "5k", 1200, "공식 인증 5K 20:00 미만", "5km 20분 이내 — 4'00\"/km, 상위권 스피드"),

  /* ── 1) 기록·PB — 10K (6종) ────────────────────────────────────────── */
  pbFirstBadge("pb_10k_first", "10KM 완주자", "🏁", "bronze", 580, "10k", "공식 인증 10K 완주 기록 1건 이상", "10km 공식 대회 완주 — 러너의 첫 번째 큰 이정표"),
  pbTimeBadge("pb_10k_sub60", "10K Sub-60", "⏱️", "bronze", 570, "10K", "SUB 60", "10k", 3600, "공식 인증 10K 60:00 미만", "10km를 1시간 안에 — 6'00\"/km 페이스"),
  pbTimeBadge("pb_10k_sub50", "10K Sub-50", "⏱️", "silver", 695, "10K", "SUB 50", "10k", 3000, "공식 인증 10K 50:00 미만", "10km 50분 이내 — 5'00\"/km 페이스"),
  pbTimeBadge("pb_10k_sub45", "10K Sub-45", "⚡", "gold", 795, "10K", "SUB 45", "10k", 2700, "공식 인증 10K 45:00 미만", "10km 45분 이내 — 4'30\"/km 페이스"),
  pbTimeBadge("pb_10k_sub40", "10K 40분 언더", "💎", "platinum", 895, "10K", "SUB 40", "10k", 2400, "공식 인증 10K 40:00 미만", "10km를 40분 안에 — 4'00\"/km, 상위 10% 스피드"),
  pbTimeBadge("pb_10k_sub35", "10K 35분 언더", "👑", "legend", 980, "10K", "SUB 35", "10k", 2100, "공식 인증 10K 35:00 미만", "10km 35분 이내 — 3'30\"/km, 엘리트 러너의 영역"),

  /* ── 1) 기록·PB — Half (6종) ───────────────────────────────────────── */
  pbFirstBadge("pb_half_first", "하프 완주자", "🏅", "silver", 690, "half", "공식 인증 하프(21.0975km) 완주 기록 1건 이상", "하프 마라톤 첫 완주 — 21.0975km의 벽을 넘었습니다"),
  pbTimeBadge("pb_half_sub210", "하프 Sub-2:10", "⏱️", "silver", 685, "HM", "SUB 210", "half", 7800, "공식 인증 하프 2:10:00 미만", "하프 2시간 10분 이내 — 평균 6'10\"/km"),
  pbTimeBadge("pb_half_sub200", "하프 Sub-2:00", "⚡", "gold", 790, "HM", "SUB 200", "half", 7200, "공식 인증 하프 2:00:00 미만", "하프 2시간 이내 — 5'41\"/km 페이스"),
  pbTimeBadge("pb_half_sub145", "하프 Sub-1:45", "⚡", "gold", 785, "HM", "SUB 145", "half", 6300, "공식 인증 하프 1:45:00 미만", "하프 1시간 45분 이내 — 4'59\"/km 페이스"),
  pbTimeBadge("pb_half_sub130", "하프 130", "💎", "platinum", 890, "HM", "SUB 130", "half", 5400, "공식 인증 하프 1:30:00 미만", "하프 1시간 30분 이내 — 4'16\"/km, 상위권"),
  pbTimeBadge("pb_half_sub110", "하프 110", "👑", "legend", 990, "HM", "SUB 110", "half", 4200, "공식 인증 하프 1:10:00 미만", "하프 1시간 10분 이내 — 3'19\"/km, 엘리트 영역"),

  /* ── 1) 기록·PB — Full (5종) ───────────────────────────────────────── */
  pbFirstBadge("pb_full_first", "풀 완주자", "🏅", "silver", 680, "full", "공식 인증 풀코스(42.195km) 완주 기록 1건 이상", "42.195km 풀코스 완주 — 마라토너의 증표"),
  pbTimeBadge("pb_full_sub4", "Sub-4", "⚡", "gold", 780, "FM", "SUB 4", "full", 14400, "공식 인증 풀코스 4:00:00 미만", "풀코스 4시간 이내 — 서브4의 벽을 넘었습니다"),
  pbTimeBadge("pb_full_330", "330", "⚡", "gold", 775, "FM", "3:30", "full", 12600, "공식 인증 풀코스 3:30:00 미만", "풀코스 3시간 30분 이내 — 4'59\"/km"),
  pbTimeBadge("pb_full_single", "싱글", "💎", "platinum", 885, "FM", "3:10", "full", 11400, "공식 인증 풀코스 3:10:00 미만", "한국 마라톤 전통의 '싱글(3시간 10분 이내)' 주자"),
  pbTimeBadge("pb_full_sub3", "Sub-3", "👑", "legend", 1000, "FM", "SUB 3", "full", 10800, "공식 인증 풀코스 3:00:00 미만", "풀코스를 3시간 안에 — 국내 최상위 주자"),

  /* ── 2) 마일리지 — 월간 최고 (5종) ─────────────────────────────────── */
  badge({ id: "mile_month_30", name: "30km 스타터", emoji: "🌱", category: "mileage", tier: "bronze", shape: "hex", mark: "30", markSub: "월간", priority: 560, requirement: "한 달 러닝 30km 이상", hint: "한 달 30km — 러닝 습관의 시작", rule: { kind: "month_km", km: 30 } }),
  badge({ id: "mile_month_50", name: "50km 러너", emoji: "🏃", category: "mileage", tier: "bronze", shape: "hex", mark: "50", markSub: "월간", priority: 550, requirement: "한 달 러닝 50km 이상", hint: "한 달 50km — 꾸준히 달리는 중", rule: { kind: "month_km", km: 50 } }),
  badge({ id: "mile_month_100", name: "100km 클럽", emoji: "🥈", category: "mileage", tier: "silver", shape: "hex", mark: "100", markSub: "월간", priority: 675, requirement: "한 달 러닝 100km 이상", hint: "한 달 100km 돌파!", rule: { kind: "month_km", km: 100 } }),
  badge({ id: "mile_month_200", name: "200km 클럽", emoji: "🥇", category: "mileage", tier: "gold", shape: "hex", mark: "200", markSub: "월간", priority: 775, requirement: "한 달 러닝 200km 이상", hint: "한 달 200km — 하프 마라톤을 매주 달리는 볼륨", rule: { kind: "month_km", km: 200 } }),
  badge({ id: "mile_month_300", name: "300km 클럽", emoji: "👑", category: "mileage", tier: "legend", shape: "hex", mark: "300", markSub: "월간", priority: 960, requirement: "한 달 러닝 300km 이상", hint: "한 달 300km — 거의 매일 10km, 최상위 볼륨", rule: { kind: "month_km", km: 300 } }),

  /* ── 2) 마일리지 — 누적 총 거리 (5종) ──────────────────────────────── */
  badge({ id: "mile_total_50", name: "누적 50km", emoji: "🌱", category: "mileage", tier: "bronze", shape: "hex", mark: "50", markSub: "누적", priority: 540, requirement: "누적 러닝 50km 이상", hint: "크루원에 기록된 러닝 누적 50km", rule: { kind: "total_km", km: 50 } }),
  badge({ id: "mile_total_100", name: "누적 100km", emoji: "🥈", category: "mileage", tier: "silver", shape: "hex", mark: "100", markSub: "누적", priority: 670, requirement: "누적 러닝 100km 이상", hint: "누적 100km — 이제 러너답게 달립니다", rule: { kind: "total_km", km: 100 } }),
  badge({ id: "mile_total_300", name: "누적 300km", emoji: "🥇", category: "mileage", tier: "gold", shape: "hex", mark: "300", markSub: "누적", priority: 770, requirement: "누적 러닝 300km 이상", hint: "누적 300km — 꾸준함이 쌓였습니다", rule: { kind: "total_km", km: 300 } }),
  badge({ id: "mile_total_500", name: "누적 500km", emoji: "💎", category: "mileage", tier: "platinum", shape: "hex", mark: "500", markSub: "누적", priority: 880, requirement: "누적 러닝 500km 이상", hint: "누적 500km — 꾸준히 달려온 시간이 쌓였습니다", rule: { kind: "total_km", km: 500 } }),
  badge({ id: "mile_total_1000", name: "누적 1,000km", emoji: "👑", category: "mileage", tier: "legend", shape: "hex", mark: "1K", markSub: "누적", priority: 970, requirement: "누적 러닝 1,000km 이상", hint: "누적 1,000km — 상위 1% 러너의 이정표", rule: { kind: "total_km", km: 1000 } }),

  /* ── 3) 연속·단일 런 (7종) ─────────────────────────────────────────── */
  badge({ id: "run_first", name: "첫 러닝 인증", emoji: "👟", category: "streak", tier: "bronze", symbol: "shoe", priority: 530, requirement: "러닝 기록 1건 이상", hint: "크루원에 첫 러닝 기록을 남겼어요", rule: { kind: "first_run" } }),
  badge({ id: "streak_3", name: "3일 연속", emoji: "🔥", category: "streak", tier: "bronze", mark: "3", markSub: "연속", priority: 520, requirement: "3일 연속 러닝", hint: "3일 연속 러닝 — 습관의 시작", rule: { kind: "streak", days: 3 } }),
  badge({ id: "streak_7", name: "7일 연속", emoji: "📅", category: "streak", tier: "silver", mark: "7", markSub: "연속", priority: 665, requirement: "7일 연속 러닝", hint: "일주일 내내 달렸습니다", rule: { kind: "streak", days: 7 } }),
  badge({ id: "streak_14", name: "14일 연속", emoji: "🔥", category: "streak", tier: "gold", mark: "14", markSub: "연속", priority: 770, requirement: "14일 연속 러닝", hint: "2주 연속 러닝 — 멘탈의 승리", rule: { kind: "streak", days: 14 } }),
  badge({ id: "streak_30", name: "30일 연속", emoji: "👑", category: "streak", tier: "legend", mark: "30", markSub: "연속", priority: 950, requirement: "30일 연속 러닝", hint: "30일 연속 러닝 — 한 달을 하루도 빠지지 않고", rule: { kind: "streak", days: 30 } }),
  badge({ id: "run_single_10k", name: "첫 10K 런", emoji: "🛣️", category: "streak", tier: "silver", symbol: "road", priority: 660, requirement: "한 번에 10km 이상 달린 기록 1회 이상", hint: "쉬지 않고 10km를 달린 첫 기록", rule: { kind: "single_run", km: 10 } }),
  badge({ id: "run_single_half", name: "첫 하프 런", emoji: "⛰️", category: "streak", tier: "gold", symbol: "mountain", priority: 755, requirement: "한 번에 하프(21.0975km) 이상 달린 기록 1회 이상", hint: "한 번의 러닝으로 21.0975km를 돌파", rule: { kind: "single_run", km: 21.0975 } }),

  /* ── 4) 출석·커뮤니티 (6종) ─────────────────────────────────────────── */
  badge({ id: "attend_first", name: "첫 정기런 출석", emoji: "🏃", category: "community", tier: "bronze", symbol: "flag", priority: 510, requirement: "정기런 출석 인정 1회 이상", hint: "크루 정기런에 처음 출석했습니다", rule: { kind: "attendance", count: 1 } }),
  badge({ id: "attend_5", name: "정기런 5회", emoji: "🤝", category: "community", tier: "silver", mark: "5", markSub: "출석", priority: 655, requirement: "정기런 출석 인정 5회 이상", hint: "정기런 5회 출석 — 함께 달리는 재미", rule: { kind: "attendance", count: 5 } }),
  badge({ id: "attend_10", name: "정기런 10회", emoji: "🏅", category: "community", tier: "gold", mark: "10", markSub: "출석", priority: 765, requirement: "정기런 출석 인정 10회 이상", hint: "정기런 10회 출석 — 이제 크루의 중심", rule: { kind: "attendance", count: 10 } }),
  badge({ id: "post_first", name: "소통 시작", emoji: "💬", category: "community", tier: "bronze", symbol: "chat", priority: 500, requirement: "크루방·광장에 글 1개 이상 작성", hint: "첫 글을 남겨 크루와 소통을 시작했습니다", rule: { kind: "first_post" } }),
  badge({ id: "followers_10", name: "팔로워 10명", emoji: "👥", category: "community", tier: "gold", symbol: "users", priority: 760, requirement: "나를 팔로우하는 크루원 10명 이상", hint: "10명 이상의 크루원이 내 소식을 팔로우합니다", rule: { kind: "followers", count: 10 } }),
  badge({ id: "official_any", name: "공식 기록 인증", emoji: "📜", category: "community", tier: "silver", symbol: "medal", priority: 650, requirement: "종목 무관 공식 인증 기록 1건 이상", hint: "마라톤 대회 공식 기록을 크루원에 인증한 러너", rule: { kind: "official_any" } }),

  /* ── 5) 스페셜·스타일 (5종) ────────────────────────────────────────── */
  badge({ id: "garmin", name: "가민 연동러", emoji: "⌚", category: "special", tier: "bronze", shape: "hex", symbol: "watch", priority: 490, requirement: "가민 자동 연동 완료", hint: "가민 커넥트 시계 기록이 자동으로 올라오는 러너", rule: { kind: "garmin" } }),
  badge({ id: "early_bird", name: "얼리버드 러너", emoji: "🌅", category: "special", tier: "silver", shape: "hex", symbol: "sun", priority: 645, requirement: "새벽 05:00~07:00 사이 시작한 러닝 기록 1회 이상", hint: "남들 자는 시간에 달리는 부지런한 러너", rule: { kind: "early_bird" } }),
  badge({ id: "night_runner", name: "나이트 러너", emoji: "🌙", category: "special", tier: "silver", shape: "hex", symbol: "moon", priority: 640, requirement: "21:00 이후 시작한 러닝 기록 1회 이상", hint: "하루를 러닝으로 마무리하는 야간 러너", rule: { kind: "night_runner" } }),
  badge({ id: "weekend_runner", name: "주말 러너", emoji: "🗓️", category: "special", tier: "bronze", shape: "hex", symbol: "calendar", priority: 480, requirement: "토·일요일 러닝 5회 이상", hint: "주말마다 달리는 주말 러너", rule: { kind: "weekend", count: 5 } }),
  badge({ id: "challenge_runner", name: "챌린지 도전자", emoji: "🏆", category: "special", tier: "silver", shape: "hex", symbol: "trophy", priority: 635, requirement: "크루 챌린지 참여 또는 팀 배정 1회 이상", hint: "크루 챌린지에 참여해 함께 달리는 도전자", rule: { kind: "challenge" } }),
];

export const MEMBER_BADGE_MAP: Record<string, BadgeDef> = Object.fromEntries(MEMBER_BADGES.map((b) => [b.id, b]));

export type BadgeLogLike = {
  activity_date?: string | null;
  distance_km?: number | string | null;
  credited_km?: number | string | null;
  mileage_counted?: boolean | null;
  /** 가민 활동 원본 — 시작 시각(startTimeLocal/startTimeGMT) 판정용 */
  raw_payload?: unknown | null;
};

export type OfficialRecordLite = {
  distance?: string | null;
  record_seconds?: number | string | null;
  status?: string | null;
};

export type MemberBadgeSummary = {
  /** 이번 달 개인 마일리지(실제 원거리 distance_km 합계) — 공유 카드 해금 등에 사용 */
  countedMonthKm: number;
  /** 이번 달 내 전체 러닝 거리(가민 백필 포함) */
  monthKm: number;
  /** 역대 가장 많이 달린 달의 거리 · 월 키(YYYY-MM) */
  bestMonthKm: number;
  bestMonthKey: string;
  /** 누적 총 거리(모든 러닝 기록 distance_km) */
  totalKm: number;
  /** 누적 러닝 기록 수(가민 + 직접 입력) */
  totalRuns: number;
  /** 최장 연속 러닝 일수 */
  longestStreak: number;
  /** 오늘(또는 어제)까지 이어지는 현재 연속 일수 */
  currentStreak: number;
  /** 러닝 기록이 있는 날짜 수 */
  activityDays: number;
  /** 단일 기록 최대 거리(km) */
  maxSingleKm: number;
  /** 10km 이상 단일 기록 수 */
  runs10k: number;
  /** 하프(21.0975km) 이상 단일 기록 수 */
  runsHalf: number;
  /** 토·일요일 러닝 기록 수 */
  weekendRuns: number;
  /** 시작 시각이 확인되는 기록 수 */
  timedRuns: number;
  /** 새벽 05:00~07:00 시작 기록 수 */
  earlyRuns: number;
  /** 21:00 이후 시작 기록 수 */
  nightRuns: number;
  /** 가장 이른 시작 시각(분, KST) */
  earliestMinutes: number | null;
};

export type MemberBadgeCommunityStats = {
  /** 정기런 출석 인정 횟수 (crew_attendance_records.status='attended') */
  attendanceCount: number;
  /** 크루방 + 광장 작성 글 수 */
  postCount: number;
  /** 팔로워(작성자 글 알림 구독자) 수 */
  followerCount: number;
  /** 참여·팀 배정된 크루 챌린지 수 */
  challengeCount: number;
};

export type MemberBadgeResult = BadgeDef & {
  earned: boolean;
  /** 0~100 */
  progressPct: number;
  /** 진행 상황 한 줄 (예: "최장 6일 연속 / 7일") */
  progressLabel: string;
  /** 접힘 요약용 짧은 진행 (예: "6 / 7일") */
  progressShort: string;
  /** 획득 시 달성 요약 (예: "최고 2:58:31") */
  achievedLabel: string | null;
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function pct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(99, Math.round(n)));
}

function isDateKey(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function dayNumber(dateKey: string): number {
  const [y, m, d] = dateKey.slice(0, 10).split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

function isWeekend(dateKey: string): boolean {
  const [y, m, d] = dateKey.slice(0, 10).split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 || dow === 6;
}

function parseHHMM(value: string): number | null {
  const m = /[ T](\d{1,2}):(\d{2})/.exec(value);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(mi) || h < 0 || h > 23 || mi < 0 || mi > 59) return null;
  return h * 60 + mi;
}

/** 가민 raw_payload 에서 KST 시작 시각(분) 추출 — startTimeLocal 우선, 없으면 startTimeGMT + 9h */
export function extractStartMinutesKst(raw: unknown): number | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const local = rec.startTimeLocal ?? rec.start_time_local;
  if (typeof local === "string") {
    const min = parseHHMM(local);
    if (min !== null) return min;
  }
  const gmt = rec.startTimeGMT ?? rec.start_time_gmt ?? rec.startTimeUtc ?? rec.start_time_utc;
  if (typeof gmt === "string") {
    const min = parseHHMM(gmt);
    if (min !== null) return (min + 9 * 60) % 1440;
  }
  return null;
}

export function formatBadgeClock(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return "-";
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** 기록 목록에서 마일리지·연속·단일런·시간대 요약을 계산한다 (클라이언트·서버 동일) */
export function summarizeBadgeLogs(logs: BadgeLogLike[], today: string): MemberBadgeSummary {
  const monthKey = today.slice(0, 7);
  const countedMonthTotals = new Map<string, number>();
  const distanceMonthTotals = new Map<string, number>();
  const daySet = new Set<string>();
  let totalRuns = 0;
  let totalKm = 0;
  let maxSingleKm = 0;
  let runs10k = 0;
  let runsHalf = 0;
  let weekendRuns = 0;
  let timedRuns = 0;
  let earlyRuns = 0;
  let nightRuns = 0;
  let earliestMinutes: number | null = null;

  for (const log of logs) {
    const date = typeof log?.activity_date === "string" ? log.activity_date.slice(0, 10) : "";
    if (!isDateKey(date)) continue;
    totalRuns += 1;
    daySet.add(date);
    if (isWeekend(date)) weekendRuns += 1;

    // 개인 러닝 거리 — 항상 실제 원거리(distance_km) 100%. 룰·상한·배수로 자르거나 부풀리지 않는다.
    const dist = Number(log.distance_km ?? 0);
    const credited = Number(log.credited_km ?? 0);
    const km = Number.isFinite(dist) && dist > 0 ? dist : Number.isFinite(credited) && credited > 0 ? credited : 0;
    if (km > 0) {
      totalKm += km;
      if (km > maxSingleKm) maxSingleKm = km;
      if (km >= 10) runs10k += 1;
      if (km >= 21.0975) runsHalf += 1;
      const mk = date.slice(0, 7);
      distanceMonthTotals.set(mk, (distanceMonthTotals.get(mk) ?? 0) + km);
      countedMonthTotals.set(mk, (countedMonthTotals.get(mk) ?? 0) + km);
    }

    // 시작 시각 — 가민 raw_payload 에서만 추출
    const startMin = extractStartMinutesKst(log.raw_payload);
    if (startMin !== null) {
      timedRuns += 1;
      if (earliestMinutes === null || startMin < earliestMinutes) earliestMinutes = startMin;
      if (startMin >= 5 * 60 && startMin < 7 * 60) earlyRuns += 1;
      if (startMin >= 21 * 60) nightRuns += 1;
    }
  }

  const countedMonthKm = round2(countedMonthTotals.get(monthKey) ?? 0);
  const monthKm = round2(distanceMonthTotals.get(monthKey) ?? 0);
  let bestMonthKm = 0;
  let bestMonthKey = monthKey;
  for (const [mk, total] of distanceMonthTotals.entries()) {
    if (total > bestMonthKm || (total === bestMonthKm && mk > bestMonthKey)) {
      bestMonthKm = total;
      bestMonthKey = mk;
    }
  }
  bestMonthKm = round2(bestMonthKm);

  // 연속 일수 — 날짜 키 오름차순으로 하루씩 이어지는 구간 계산
  const days = Array.from(daySet).sort();
  let longestStreak = 0;
  let runLen = 0;
  let prev = Number.NaN;
  for (const d of days) {
    const n = dayNumber(d);
    runLen = n === prev + 1 ? runLen + 1 : 1;
    if (runLen > longestStreak) longestStreak = runLen;
    prev = n;
  }

  let currentStreak = 0;
  if (days.length > 0) {
    const last = dayNumber(days[days.length - 1]);
    const todayNum = dayNumber(today);
    if (last === todayNum || last === todayNum - 1) {
      currentStreak = 1;
      for (let i = days.length - 2; i >= 0; i -= 1) {
        if (dayNumber(days[i]) === dayNumber(days[i + 1]) - 1) currentStreak += 1;
        else break;
      }
    }
  }

  return {
    countedMonthKm,
    monthKm,
    bestMonthKm,
    bestMonthKey,
    totalKm: round2(totalKm),
    totalRuns,
    longestStreak,
    currentStreak,
    activityDays: daySet.size,
    maxSingleKm: round2(maxSingleKm),
    runs10k,
    runsHalf,
    weekendRuns,
    timedRuns,
    earlyRuns,
    nightRuns,
    earliestMinutes,
  };
}

/** 기록 시간(초) → "2:58:31" / "38:12" */
export function formatBadgeTime(seconds: number | null | undefined): string {
  const total = Math.round(Number(seconds ?? 0));
  if (!Number.isFinite(total) || total <= 0) return "-";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function normalizeDistance(raw: unknown): OfficialDistanceKey | null {
  const v = String(raw ?? "").trim().toLowerCase();
  if (v === "5k" || v === "5km") return "5k";
  if (v === "10k" || v === "10km") return "10k";
  if (v === "half" || v === "21k" || v === "21km" || v === "하프") return "half";
  if (v === "full" || v === "42k" || v === "42km" || v === "풀" || v === "marathon") return "full";
  return null;
}

function monthKeyLabel(key: string): string {
  const m = /^\d{4}-(\d{2})$/.exec(key ?? "");
  return m ? `${Number(m[1])}월` : "";
}

/**
 * 뱃지 판정 — 공식 인증 기록(활성) · 가민 연동 여부 · 로그 요약 · 커뮤니티 통계로 즉시 계산
 */
export function evaluateBadges(input: {
  today: string;
  summary: MemberBadgeSummary;
  garminConnected: boolean;
  officialRecords: OfficialRecordLite[];
  community?: Partial<MemberBadgeCommunityStats>;
}): MemberBadgeResult[] {
  const { summary, garminConnected } = input;
  const official = (input.officialRecords ?? []).filter((r) => !r.status || r.status === "active");
  const community: MemberBadgeCommunityStats = {
    attendanceCount: input.community?.attendanceCount ?? 0,
    postCount: input.community?.postCount ?? 0,
    followerCount: input.community?.followerCount ?? 0,
    challengeCount: input.community?.challengeCount ?? 0,
  };

  const pbStats: Record<OfficialDistanceKey, { best: number | null; count: number }> = {
    "5k": { best: null, count: 0 },
    "10k": { best: null, count: 0 },
    half: { best: null, count: 0 },
    full: { best: null, count: 0 },
  };
  for (const row of official) {
    const key = normalizeDistance(row.distance);
    if (!key) continue;
    const sec = Number(row.record_seconds ?? 0);
    if (!Number.isFinite(sec) || sec <= 0) continue;
    const stat = pbStats[key];
    stat.count += 1;
    if (stat.best === null || sec < stat.best) stat.best = sec;
  }

  const todayMonth = input.today.slice(0, 7);
  const results: MemberBadgeResult[] = [];

  for (const def of MEMBER_BADGES) {
    const rule = def.rule;
    let earned = false;
    let progressPct = 0;
    let progressLabel = "";
    let progressShort = "";
    let achievedLabel: string | null = null;

    switch (rule.kind) {
      case "pb_first": {
        const label = DISTANCE_LABEL[rule.distance];
        const stat = pbStats[rule.distance];
        earned = stat.count > 0;
        if (earned) {
          achievedLabel = `공식 ${label} 완주 ${stat.count}회`;
          progressLabel = `공식 ${label} 완주 ${stat.count}회${stat.best !== null ? ` · 최고 ${formatBadgeTime(stat.best)}` : ""}`;
          progressShort = `완주 ${stat.count}회`;
        } else {
          progressLabel = `공식 인증 ${label} 완주 기록 없음`;
          progressShort = "기록 0건";
        }
        progressPct = earned ? 100 : 0;
        break;
      }
      case "pb_time": {
        const label = DISTANCE_LABEL[rule.distance];
        const best = pbStats[rule.distance].best;
        if (best === null) {
          progressLabel = `공식 인증 ${label} 기록 없음`;
          progressShort = "기록 0건";
          break;
        }
        earned = best < rule.thresholdSec;
        progressPct = earned ? 100 : pct((rule.thresholdSec / best) * 100);
        const bestLabel = formatBadgeTime(best);
        if (earned) {
          achievedLabel = `최고 ${bestLabel}`;
          progressLabel = `공식 ${label} 최고 ${bestLabel}`;
          progressShort = `최고 ${bestLabel}`;
        } else {
          progressLabel = `공식 ${label} 최고 ${bestLabel} · ${formatBadgeTime(best - rule.thresholdSec)} 단축하면 획득`;
          progressShort = `최고 ${bestLabel}`;
        }
        break;
      }
      case "month_km": {
        const best = summary.bestMonthKm;
        earned = best >= rule.km;
        progressPct = earned ? 100 : pct((best / rule.km) * 100);
        if (earned) {
          achievedLabel = `최고 한 달 ${round1(best)}km`;
          progressLabel = `최고 한 달 ${round1(best)}km${summary.bestMonthKey ? ` (${monthKeyLabel(summary.bestMonthKey)})` : ""}`;
        } else if (summary.bestMonthKey === todayMonth) {
          progressLabel = `이번 달 ${round1(summary.monthKm)} / ${rule.km}km`;
        } else {
          progressLabel = `최고 ${round1(best)}km (${monthKeyLabel(summary.bestMonthKey)}) · ${rule.km}km까지 ${round1(Math.max(0, rule.km - best))}km`;
        }
        progressShort = `${round1(best)}/${rule.km}km`;
        break;
      }
      case "total_km": {
        const total = summary.totalKm;
        earned = total >= rule.km;
        progressPct = earned ? 100 : pct((total / rule.km) * 100);
        if (earned) {
          achievedLabel = `누적 ${round1(total)}km`;
          progressLabel = `누적 러닝 ${round1(total)}km`;
        } else {
          progressLabel = `누적 ${round1(total)} / ${rule.km.toLocaleString("ko-KR")}km · ${round1(rule.km - total)}km 남음`;
        }
        progressShort = `${Math.round(total)}/${rule.km.toLocaleString("ko-KR")}km`;
        break;
      }
      case "first_run": {
        earned = summary.totalRuns >= 1;
        progressPct = earned ? 100 : 0;
        progressLabel = earned ? `누적 러닝 ${summary.totalRuns}회` : "첫 러닝 기록 없음";
        progressShort = `${summary.totalRuns}회`;
        achievedLabel = earned ? `첫 기록 · 누적 ${summary.totalRuns}회` : null;
        break;
      }
      case "streak": {
        const best = summary.longestStreak;
        earned = best >= rule.days;
        progressPct = earned ? 100 : pct((best / rule.days) * 100);
        progressLabel =
          best > 0
            ? `최장 ${best}일 연속 / ${rule.days}일${summary.currentStreak > 0 ? ` · 현재 ${summary.currentStreak}일 연속` : ""}`
            : "연속 러닝 기록 없음";
        progressShort = `${best} / ${rule.days}일`;
        achievedLabel = earned ? `최장 ${best}일 연속` : null;
        break;
      }
      case "single_run": {
        const max = summary.maxSingleKm;
        const kmLabel = rule.km >= 21 ? "21.1km" : "10km";
        earned = max >= rule.km;
        progressPct = earned ? 100 : pct((max / rule.km) * 100);
        if (max > 0) {
          const count = rule.km >= 21 ? summary.runsHalf : summary.runs10k;
          progressLabel = `${kmLabel} 이상 ${count}회 · 최장 단일 러닝 ${round1(max)}km`;
        } else {
          progressLabel = "러닝 기록 없음";
        }
        progressShort = `${round1(max)} / ${kmLabel}`;
        achievedLabel = earned ? `최장 ${round1(max)}km` : null;
        break;
      }
      case "attendance": {
        const n = community.attendanceCount;
        earned = n >= rule.count;
        progressPct = earned ? 100 : pct((n / rule.count) * 100);
        progressLabel = earned ? `정기런 출석 인정 ${n}회` : `정기런 출석 인정 ${n} / ${rule.count}회`;
        progressShort = `${n} / ${rule.count}회`;
        achievedLabel = earned ? `정기런 ${n}회 출석` : null;
        break;
      }
      case "first_post": {
        const n = community.postCount;
        earned = n >= 1;
        progressPct = earned ? 100 : 0;
        progressLabel = earned ? `작성한 글 ${n}개` : "아직 작성한 글이 없어요";
        progressShort = `${n}개`;
        achievedLabel = earned ? `첫 글 작성 · 총 ${n}개` : null;
        break;
      }
      case "followers": {
        const n = community.followerCount;
        earned = n >= rule.count;
        progressPct = earned ? 100 : pct((n / rule.count) * 100);
        progressLabel = earned ? `팔로워 ${n}명` : `팔로워 ${n} / ${rule.count}명`;
        progressShort = `${n} / ${rule.count}명`;
        achievedLabel = earned ? `팔로워 ${n}명` : null;
        break;
      }
      case "official_any": {
        const n = official.length;
        earned = n >= 1;
        progressPct = earned ? 100 : 0;
        progressLabel = earned ? `공식 인증 기록 ${n}건` : "공식 인증 기록 없음";
        progressShort = `${n}건`;
        achievedLabel = earned ? `공식 인증 ${n}건` : null;
        break;
      }
      case "garmin": {
        earned = garminConnected;
        progressPct = earned ? 100 : 0;
        progressLabel = earned ? "가민 자동 연동 완료" : "가민 자동 연동 전";
        progressShort = earned ? "연동 완료" : "미연동";
        achievedLabel = earned ? "가민 자동 연동" : null;
        break;
      }
      case "early_bird": {
        if (summary.timedRuns === 0) {
          progressLabel = "시작 시각 데이터 필요 · 가민 연동 기록부터 판정";
          progressShort = "시각 데이터 필요";
        } else {
          earned = summary.earlyRuns >= 1;
          progressPct = earned ? 100 : 0;
          progressLabel = earned
            ? `05~07시 시작 ${summary.earlyRuns}회`
            : `05~07시 시작 0회 · 가장 이른 시작 ${formatBadgeClock(summary.earliestMinutes)}`;
          progressShort = `${summary.earlyRuns} / 1회`;
          achievedLabel = earned ? `얼리버드 ${summary.earlyRuns}회` : null;
        }
        break;
      }
      case "night_runner": {
        if (summary.timedRuns === 0) {
          progressLabel = "시작 시각 데이터 필요 · 가민 연동 기록부터 판정";
          progressShort = "시각 데이터 필요";
        } else {
          earned = summary.nightRuns >= 1;
          progressPct = earned ? 100 : 0;
          progressLabel = earned ? `21시 이후 시작 ${summary.nightRuns}회` : "21시 이후 시작 기록 없음";
          progressShort = `${summary.nightRuns}회`;
          achievedLabel = earned ? `나이트 러닝 ${summary.nightRuns}회` : null;
        }
        break;
      }
      case "weekend": {
        const n = summary.weekendRuns;
        earned = n >= rule.count;
        progressPct = earned ? 100 : pct((n / rule.count) * 100);
        progressLabel = `토·일 러닝 ${n} / ${rule.count}회`;
        progressShort = `${n} / ${rule.count}회`;
        achievedLabel = earned ? `주말 러닝 ${n}회` : null;
        break;
      }
      case "challenge": {
        const n = community.challengeCount;
        earned = n >= 1;
        progressPct = earned ? 100 : 0;
        progressLabel = earned ? `크루 챌린지 참여 ${n}회` : "참여 중인 크루 챌린지 없음";
        progressShort = `${n}회`;
        achievedLabel = earned ? `챌린지 참여 ${n}회` : null;
        break;
      }
    }

    results.push({
      ...def,
      earned,
      progressPct: earned ? 100 : Math.max(0, Math.min(99, progressPct)),
      progressLabel,
      progressShort,
      achievedLabel,
    });
  }

  return results;
}

/** 대표 획득 뱃지 — 상위 등급(priority) 순으로 최대 N개 */
export function pickTopEarnedBadges(badges: MemberBadgeResult[], max = 3): MemberBadgeResult[] {
  return badges
    .filter((b) => b.earned)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, max);
}

/**
 * 미니 뱃지 줄에 표시할 뱃지 목록.
 *  · 고른 대표 뱃지(pickedIds, 선택 순서) 중 획득한 뱃지를 먼저 채우고, 남는 자리는 상위 등급 획득 뱃지로 채운다.
 *  · MY CARD(max=1): 대표 뱃지 1순위 1개(고른 뱃지가 없으면 상위 등급 1개)
 *  · 프로필 모달(max=3): 대표 뱃지 최대 3개 — 고른 뱃지가 1개뿐이어도 나머지 자리는 상위 등급으로 채운다
 */
export function pickMiniRowBadges(
  badges: MemberBadgeResult[],
  max = 3,
  pickedIds?: readonly string[] | null,
): MemberBadgeResult[] {
  if (max <= 0) return [];
  const earned = badges.filter((b) => b.earned);
  if (earned.length === 0) return [];
  const picked: MemberBadgeResult[] = [];
  for (const id of pickedIds ?? []) {
    const hit = earned.find((b) => b.id === id);
    if (hit && !picked.includes(hit)) picked.push(hit);
    if (picked.length >= max) break;
  }
  const chosen = picked.slice(0, max);
  const auto = pickTopEarnedBadges(badges, earned.length).filter((b) => !chosen.includes(b));
  return [...chosen, ...auto].slice(0, max);
}

export function countEarnedBadges(badges: MemberBadgeResult[]): number {
  return badges.filter((b) => b.earned).length;
}

/** 접힘 요약 "다음 목표" 뱃지 — 미획득 중 진행률이 가장 높은 뱃지 (동률이면 쉬운 등급 우선) */
export function pickNextGoalBadge(badges: MemberBadgeResult[]): MemberBadgeResult | null {
  const locked = badges.filter((b) => !b.earned);
  if (locked.length === 0) return null;
  return (
    [...locked].sort(
      (a, b) => b.progressPct - a.progressPct || a.priority - b.priority || a.id.localeCompare(b.id),
    )[0] ?? null
  );
}
