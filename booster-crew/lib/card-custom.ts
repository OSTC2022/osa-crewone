/**
 * 크루원(CrewOne) MY CARD 꾸미기 — 뱃지 해금형 옵션 정의 (클라이언트·서버 공용 순수 로직)
 *
 *  · 해금 단계(티어)
 *      tier 0 (무료)      : 기본 블루·슬레이트·민트 / 심플 테두리 / 클래식 블루 PB 배너
 *      tier 1 (뱃지 5개)  : 에메랄드·코랄 / 실버 헤어라인 / 딥 네이비
 *      tier 2 (뱃지 15개 또는 월 100km) : 골드·인디고 / 골드 포인트 / 골드 배너
 *      tier 3 (Sub-3 또는 뱃지 25개)    : 오로라·미드나잇 / 오로라 엣지 / 미드나잇 오로라
 *  · 잠긴 옵션은 자물쇠 아이콘 + "뱃지 15개 달성 시 해금" 처럼 1줄 조건으로 안내한다.
 *  · 저장된 선택이 해금 조건에서 벗어나면 resolveCardCustomization 이 기본값으로 되돌린다.
 */

import { isAvatarFrameUnlocked, normalizeAvatarFrameId } from "@/lib/avatar-frames";
import { diffDateKeys } from "@/lib/kst";
import {
  CARD_DISPLAY_IDS,
  normalizeCardDisplayState,
} from "@/lib/card-display-items";

export {
  CARD_DISPLAY_DEFAULT_HIDDEN,
  CARD_DISPLAY_ITEMS,
  CARD_DISPLAY_SCHEMA_VERSION,
  isCardDisplayItemHidden,
} from "@/lib/card-display-items";
export type { CardDisplayItemId } from "@/lib/card-display-items";

export type CardTier = 0 | 1 | 2 | 3;

export type CardUnlockStats = {
  /** 획득한 개인 뱃지 수 */
  earnedBadges: number;
  /** 이번 달 러닝 거리(km) — 뱃지 요약의 monthKm */
  monthKm: number;
  /** Sub-3 풀코스 기록(공식 Sub-3 뱃지 또는 프로필 풀코스 PB 3:00:00 미만) */
  hasSub3: boolean;
  /** 누적 러닝 거리(km) — 뱃지 요약의 totalKm (원형 프로필 테두리 업적 해금용) */
  totalKm?: number;
  /** 누적 러닝 기록 수 — 뱃지 요약의 totalRuns */
  totalRuns?: number;
  /** 정기런 출석 인정 횟수 — 뱃지 판정의 attendanceCount */
  attendanceCount?: number;
  /** 운영자(총관리자)가 부여한 꾸미기 전체 해금(테스터 혜택) — 모든 티어 잠금 해제 */
  unlockAll?: boolean;
};

export type CardTopColorOption = {
  id: string;
  label: string;
  tier: CardTier;
  /** 카드 상단 포인트 바 그라데이션 (CSS background) */
  gradient: string;
  /** 스와치 대표 색 */
  swatch: string;
};

/** 포인트 색상 · 카드 상단 바 — 9종 (무료 3 / 뱃지 5개 2 / 뱃지 15개·월 100km 2 / Sub-3·뱃지 25개 2) */
export const CARD_TOP_COLORS: readonly CardTopColorOption[] = [
  { id: "blue", label: "기본 블루", tier: 0, gradient: "linear-gradient(90deg, #2563eb, #38bdf8)", swatch: "#2563eb" },
  { id: "slate", label: "슬레이트", tier: 0, gradient: "linear-gradient(90deg, #475569, #94a3b8)", swatch: "#64748b" },
  { id: "mint", label: "민트", tier: 0, gradient: "linear-gradient(90deg, #0d9488, #5eead4)", swatch: "#14b8a6" },
  { id: "emerald", label: "에메랄드", tier: 1, gradient: "linear-gradient(90deg, #047857, #34d399)", swatch: "#10b981" },
  { id: "coral", label: "코랄", tier: 1, gradient: "linear-gradient(90deg, #e11d48, #fb923c)", swatch: "#fb7185" },
  { id: "gold", label: "골드", tier: 2, gradient: "linear-gradient(90deg, #b45309, #fbbf24)", swatch: "#f59e0b" },
  { id: "indigo", label: "인디고", tier: 2, gradient: "linear-gradient(90deg, #4338ca, #a5b4fc)", swatch: "#6366f1" },
  { id: "aurora", label: "오로라", tier: 3, gradient: "linear-gradient(90deg, #22d3ee, #a78bfa, #f472b6, #facc15)", swatch: "#a78bfa" },
  { id: "midnight", label: "미드나잇", tier: 3, gradient: "linear-gradient(90deg, #0f172a, #334155, #0ea5e9)", swatch: "#1e293b" },
];

export type CardFrameOption = {
  id: string;
  label: string;
  tier: CardTier;
  desc: string;
};

/** 카드 테두리 / 글로우 — 4종 */
export const CARD_FRAMES: readonly CardFrameOption[] = [
  { id: "simple", label: "심플", tier: 0, desc: "차분한 기본 테두리" },
  { id: "silver", label: "실버 헤어라인", tier: 1, desc: "은은한 실버 라인" },
  { id: "gold", label: "골드 포인트", tier: 2, desc: "골드 프레임 포인트" },
  { id: "aurora", label: "오로라 엣지", tier: 3, desc: "빛나는 오로라 테두리" },
];

export type CardPbToneOption = {
  id: string;
  label: string;
  tier: CardTier;
  desc: string;
  /** 미리보기용 배너 그라데이션 */
  previewGradient: string;
};

/** 대표 PB 배너 톤 — 4종 */
export const CARD_PB_TONES: readonly CardPbToneOption[] = [
  {
    id: "classic",
    label: "클래식 블루",
    tier: 0,
    desc: "기본 블루 배너",
    previewGradient: "linear-gradient(90deg, #2563eb, #0ea5e9, #22d3ee)",
  },
  {
    id: "navy",
    label: "딥 네이비",
    tier: 1,
    desc: "깊은 네이비 배너",
    previewGradient: "linear-gradient(90deg, #1e293b, #1e3a8a, #0f172a)",
  },
  {
    id: "gold",
    label: "골드 포인트",
    tier: 2,
    desc: "골드 배너",
    previewGradient: "linear-gradient(90deg, #b45309, #f59e0b, #fde047)",
  },
  {
    id: "midnight",
    label: "미드나잇 오로라",
    tier: 3,
    desc: "오로라 미드나잇 배너",
    previewGradient: "linear-gradient(90deg, #312e81, #7c3aed, #c026d3)",
  },
];

/** MY CARD 표시 항목 9종 정의·기본값 헬퍼는 lib/card-display-items.ts — 여기서는 재수출만 한다 */

/** MY CARD D-Day 알약 배지 설정 — crew_members.card_customization.dday (DB 스키마 변경 없음) */
export const CARD_DDAY_TITLE_MAX = 24;

export type CardDdaySetting = {
  /** 카드에 표시할지 (끄면 공간 없이 숨김) */
  enabled: boolean;
  /** 알약 라벨 (예: 서울마라톤) */
  title: string;
  /** 목표 날짜 YYYY-MM-DD (KST 기준 D-N / D-DAY / D+N 자동 계산) */
  targetDate: string;
};

/** stored/요청의 dday 값을 안전하게 정규화 — 의미 없는 값이면 null */
export function normalizeCardDday(raw: unknown): CardDdaySetting | null {
  let value: unknown = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      value = null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const rec = value as Record<string, unknown>;
  const enabled = rec.enabled === true;
  const title = typeof rec.title === "string" ? rec.title.trim().slice(0, CARD_DDAY_TITLE_MAX) : "";
  const rawDate = typeof rec.targetDate === "string" ? rec.targetDate.trim().slice(0, 10) : "";
  const targetDate = isValidDateKey(rawDate) ? rawDate : "";
  if (!enabled && !title && !targetDate) return null;
  return { enabled, title, targetDate };
}

/** YYYY-MM-DD 형식 + 실제 달력 날짜 검증 */
export function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export type MemberCardDday = {
  label: string;
  dateKey: string;
  daysUntil: number;
  /** "D-87" | "D-DAY" | "D+3" */
  ddayText: string;
  /** urgent = D-7 이내(오늘 포함) · normal = 그 이후 · past = 지난 날짜(D+N) */
  tone: "urgent" | "normal" | "past";
};

/** MY CARD 에 표시할 D-Day 알약 계산 — enabled && 제목 && 날짜가 있어야 표시, KST 오늘 기준 D-N / D-DAY / D+N */
export function resolveMemberCardDday(
  dday: CardDdaySetting | null | undefined,
  todayKey: string,
): MemberCardDday | null {
  if (!dday || !dday.enabled) return null;
  const label = (dday.title ?? "").trim();
  const dateKey = (dday.targetDate ?? "").trim();
  if (!label || !isValidDateKey(dateKey)) return null;
  const daysUntil = diffDateKeys(todayKey, dateKey);
  if (!Number.isFinite(daysUntil)) return null;
  const ddayText = daysUntil > 0 ? `D-${daysUntil}` : daysUntil === 0 ? "D-DAY" : `D+${-daysUntil}`;
  const tone: MemberCardDday["tone"] = daysUntil < 0 ? "past" : daysUntil <= 7 ? "urgent" : "normal";
  return { label, dateKey, daysUntil, ddayText, tone };
}

export type MemberCardCustomization = {
  topColor: string;
  frame: string;
  pbTone: string;
  /** 개인 원형 프로필 테두리 프리셋 id (lib/avatar-frames.ts — 기본 default, 업적 해금 10종) */
  avatarFrame: string;
  /** MY CARD 대표 뱃지 최대 1개 (획득한 개인 뱃지 id — 예전 최대 3개 저장값은 맨 앞 1개만 사용) */
  badgeIds: string[];
  /** 숨긴 표시 항목 id 목록 (CARD_DISPLAY_ITEMS 중 끈 것) */
  hidden: string[];
  /** 표시 항목 스키마 버전 — CARD_DISPLAY_SCHEMA_VERSION(2) 이상이면 새 3종 기본값을 더 이상 덮어쓰지 않는다 */
  displayVersion?: number;
  /** 운영자 전용 — 꾸미기 전체 해금(테스터 혜택). true 면 모든 포인트 색상·테두리·PB 배너 틴이 열린다 */
  adminUnlockAll?: boolean;
  /** 운영자 메모(선택) — 일반 화면에는 노출하지 않는다 */
  unlockNote?: string;
  /** MY CARD D-Day 알약 배지 — null/없음이면 숨김 */
  dday?: CardDdaySetting | null;
};

export const DEFAULT_CARD_CUSTOMIZATION: MemberCardCustomization = {
  topColor: "blue",
  frame: "simple",
  pbTone: "classic",
  avatarFrame: "default",
  badgeIds: [],
  hidden: [],
};

/** MY CARD 에 표시하는 대표 뱃지 수 — 카드 뱃지 줄에는 맨 앞(1순위) 1개만 보인다 (저장 하위호환: 예전 배열은 맨 앞 1개만 유지) */
export const CARD_MAX_PICKED_BADGES = 1;

/** 티어 해금 여부 — 운영자 전체 해금(unlockAll)이면 모든 티어 해제 */
export function isCardTierUnlocked(tier: CardTier, stats: CardUnlockStats): boolean {
  if (tier <= 0 || stats.unlockAll) return true;
  if (tier === 1) return stats.earnedBadges >= 5;
  if (tier === 2) return stats.earnedBadges >= 15 || stats.monthKm >= 100;
  return stats.hasSub3 || stats.earnedBadges >= 25;
}

/** 잠긴 옵션에 표시할 1줄 조건 */
export function cardTierLockLabel(tier: CardTier): string {
  if (tier === 1) return "뱃지 5개 달성 시 해금";
  if (tier === 2) return "뱃지 15개 또는 월 100km 달성 시 해금";
  if (tier === 3) return "Sub-3 또는 뱃지 25개 달성 시 해금";
  return "";
}

export type CardTierProgress = {
  tier: CardTier;
  /** 해금 조건 한 줄 */
  condition: string;
  /** 현재 진행률 문구 (예: "현재 뱃지 1 / 5개 · 4개 남음") */
  progressText: string;
  /** 0~100 */
  pct: number;
};

/**
 * 잠긴 MY CARD 꾸미기 티어의 해금 조건 + 현재 진행률 (탭 시 안내 박스용)
 *  · tier 1: 뱃지 5개 · tier 2: 뱃지 15개 또는 이번 달 100km · tier 3: Sub-3 또는 뱃지 25개
 */
export function cardTierProgress(tier: CardTier, stats: CardUnlockStats): CardTierProgress {
  const condition = tier > 0 ? cardTierLockLabel(tier) : "기본 제공";
  if (tier <= 0) return { tier, condition, progressText: "항상 사용할 수 있어요", pct: 100 };
  const clampPct = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
  const badges = Number.isFinite(stats.earnedBadges) && stats.earnedBadges > 0 ? Math.floor(stats.earnedBadges) : 0;
  const km = Number.isFinite(stats.monthKm) && stats.monthKm > 0 ? Math.round(stats.monthKm * 10) / 10 : 0;
  const unlockAll = stats.unlockAll === true;

  if (tier === 1) {
    const target = 5;
    const remain = Math.max(0, target - badges);
    const unlocked = unlockAll || badges >= target;
    return {
      tier,
      condition,
      pct: unlocked ? 100 : clampPct((badges / target) * 100),
      progressText: unlocked
        ? `현재 뱃지 ${badges}개 · 조건 달성`
        : `현재 뱃지 ${badges} / ${target}개 · ${remain}개 남음`,
    };
  }
  if (tier === 2) {
    const unlocked = unlockAll || badges >= 15 || km >= 100;
    const remainBadges = Math.max(0, 15 - badges);
    const remainKm = Math.round(Math.max(0, 100 - km) * 10) / 10;
    return {
      tier,
      condition,
      pct: unlocked ? 100 : Math.max(clampPct((badges / 15) * 100), clampPct((km / 100) * 100)),
      progressText: unlocked
        ? `현재 뱃지 ${badges}개 · 이번 달 ${km}km · 조건 달성`
        : `뱃지 ${badges} / 15개 (${remainBadges}개 남음) 또는 이번 달 ${km} / 100km (${remainKm}km 남음)`,
    };
  }
  const unlocked = unlockAll || stats.hasSub3 || badges >= 25;
  const remain = Math.max(0, 25 - badges);
  return {
    tier,
    condition,
    pct: unlocked ? 100 : clampPct((badges / 25) * 100),
    progressText: unlocked
      ? stats.hasSub3
        ? "Sub-3 풀코스 기록 보유 · 조건 달성"
        : `현재 뱃지 ${badges}개 · 조건 달성`
      : stats.hasSub3
        ? "Sub-3 풀코스 기록 확인 중"
        : `Sub-3 풀코스 달성 또는 뱃지 ${badges} / 25개 · ${remain}개 남음`,
  };
}

export function getTopColor(id: string | null | undefined): CardTopColorOption {
  return CARD_TOP_COLORS.find((o) => o.id === id) ?? CARD_TOP_COLORS[0];
}

export function getFrame(id: string | null | undefined): CardFrameOption {
  return CARD_FRAMES.find((o) => o.id === id) ?? CARD_FRAMES[0];
}

export function getPbTone(id: string | null | undefined): CardPbToneOption {
  return CARD_PB_TONES.find((o) => o.id === id) ?? CARD_PB_TONES[0];
}

/** 저장된 카드 테두리 CSS 클래스 (globals.css 의 .my-card-frame-* ) */
export function cardFrameClass(frame: string | null | undefined): string {
  return `my-card-frame-${getFrame(frame).id}`;
}

/** DB의 JSONB 값(또는 요청 본문)을 안전하게 정규화 */
export function parseCardCustomization(raw: unknown): MemberCardCustomization {
  let value: unknown = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      value = null;
    }
  }
  const rec = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const topColor = typeof rec.topColor === "string" ? getTopColor(rec.topColor).id : DEFAULT_CARD_CUSTOMIZATION.topColor;
  const frame = typeof rec.frame === "string" ? getFrame(rec.frame).id : DEFAULT_CARD_CUSTOMIZATION.frame;
  const pbTone = typeof rec.pbTone === "string" ? getPbTone(rec.pbTone).id : DEFAULT_CARD_CUSTOMIZATION.pbTone;
  // 개인 원형 프로필 테두리 — 없으면 기본(default) 링 유지 (스키마 변경 없이 JSONB 필드로 저장)
  const avatarFrame = normalizeAvatarFrameId(rec.avatarFrame);
  const rawIds = Array.isArray(rec.badgeIds) ? rec.badgeIds : [];
  const badgeIds: string[] = [];
  for (const item of rawIds) {
    if (typeof item !== "string") continue;
    const id = item.trim();
    if (!id || badgeIds.includes(id)) continue;
    badgeIds.push(id);
    if (badgeIds.length >= CARD_MAX_PICKED_BADGES) break;
  }
  // MY CARD 표시 항목 9종 — 구버전 저장값(displayVersion 없음)이면 새 3종 기본값을 한 번 적용한다
  const display = normalizeCardDisplayState(rec.hidden, rec.displayVersion);
  const adminUnlockAll = rec.adminUnlockAll === true;
  const rawNote = typeof rec.unlockNote === "string" ? rec.unlockNote.trim().slice(0, 80) : "";
  const dday = normalizeCardDday(rec.dday);
  return {
    topColor,
    frame,
    pbTone,
    avatarFrame,
    badgeIds,
    hidden: display.hidden,
    displayVersion: display.displayVersion,
    ...(adminUnlockAll ? { adminUnlockAll: true } : {}),
    ...(rawNote ? { unlockNote: rawNote } : {}),
    ...(dday ? { dday } : {}),
  };
}

/** 해금하지 못한 선택은 기본값으로 되돌려 실제 표시용 설정을 계산한다 */
export function resolveCardCustomization(
  custom: MemberCardCustomization,
  stats: CardUnlockStats,
): MemberCardCustomization {
  const effectiveStats: CardUnlockStats = custom.adminUnlockAll ? { ...stats, unlockAll: true } : stats;
  const top = getTopColor(custom.topColor);
  const frame = getFrame(custom.frame);
  const tone = getPbTone(custom.pbTone);
  // 잠긴 원형 프로필 테두리는 기본(default)으로 되돌린다 (avatar-frames 는 CardUnlockStats 를 타입으로만 참조)
  const avatarFrameId = normalizeAvatarFrameId(custom.avatarFrame);
  const dday = normalizeCardDday(custom.dday);
  return {
    topColor: isCardTierUnlocked(top.tier, effectiveStats) ? top.id : DEFAULT_CARD_CUSTOMIZATION.topColor,
    frame: isCardTierUnlocked(frame.tier, effectiveStats) ? frame.id : DEFAULT_CARD_CUSTOMIZATION.frame,
    pbTone: isCardTierUnlocked(tone.tier, effectiveStats) ? tone.id : DEFAULT_CARD_CUSTOMIZATION.pbTone,
    avatarFrame: isAvatarFrameUnlocked(avatarFrameId, effectiveStats) ? avatarFrameId : DEFAULT_CARD_CUSTOMIZATION.avatarFrame,
    badgeIds: custom.badgeIds.slice(0, CARD_MAX_PICKED_BADGES),
    hidden: Array.isArray(custom.hidden) ? custom.hidden.filter((id) => CARD_DISPLAY_IDS.includes(id)) : [],
    ...(typeof custom.displayVersion === "number" ? { displayVersion: custom.displayVersion } : {}),
    ...(custom.adminUnlockAll ? { adminUnlockAll: true } : {}),
    ...(custom.unlockNote ? { unlockNote: custom.unlockNote } : {}),
    ...(dday ? { dday } : {}),
  };
}

/** 풀코스 PB 표기("2:18:00" · "2:18")가 3시간 미만(Sub-3)인지 판정 */
export function hasSub3FromPbFullText(pbFull: string | null | undefined): boolean {
  const raw = String(pbFull ?? "").trim();
  if (!raw) return false;
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
  if (!m) return false;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  const s = m[3] ? Number(m[3]) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(mi) || !Number.isFinite(s) || mi >= 60 || s >= 60) return false;
  const sec = h * 3600 + mi * 60 + s;
  return sec > 0 && sec < 10800;
}

/** 뱃지 판정 결과 + 이번 달·누적 거리 + 출석 + 프로필 풀코스 PB 로 해금 통계를 만든다 */
export function cardUnlockStats(input: {
  badges: readonly { id: string; earned: boolean }[];
  monthKm: number;
  pbFull?: string | null;
  totalKm?: number;
  totalRuns?: number;
  attendanceCount?: number;
}): CardUnlockStats {
  const earnedBadges = input.badges.reduce((n, b) => n + (b.earned ? 1 : 0), 0);
  const hasSub3 = input.badges.some((b) => b.id === "pb_full_sub3" && b.earned) || hasSub3FromPbFullText(input.pbFull);
  const monthKm = Number(input.monthKm);
  const totalKm = Number(input.totalKm);
  const totalRuns = Number(input.totalRuns);
  const attendanceCount = Number(input.attendanceCount);
  return {
    earnedBadges,
    monthKm: Number.isFinite(monthKm) && monthKm > 0 ? Math.round(monthKm * 10) / 10 : 0,
    hasSub3,
    ...(Number.isFinite(totalKm) && totalKm > 0 ? { totalKm: Math.round(totalKm * 10) / 10 } : {}),
    ...(Number.isFinite(totalRuns) && totalRuns > 0 ? { totalRuns: Math.floor(totalRuns) } : {}),
    ...(Number.isFinite(attendanceCount) && attendanceCount > 0 ? { attendanceCount: Math.floor(attendanceCount) } : {}),
  };
}
