/**
 * /pace(트레이닝 랩) 상단 4장 무한 순환 슬라이드 — 순수 인덱스 계산 + 문구 모음
 *
 *  · 4장: ① 주간 스케줄 + 기준 예상 완주 기록 → ② 최근 러닝 기록 분석 → ③ 훈련 페이스 존(E·M·T·I·R)
 *         → ④ 심박·젖산역치(LT) 존
 *  · 무한 순환(1 ↔ 4): [clone(4), 1, 2, 3, 4, clone(1)] 트랙(총 6칸)에서
 *      - 0번 칸(clone 4)에 멈추면 4번 칸(실제 4번)으로 즉시 점프
 *      - 5번 칸(clone 1)에 멈추면 1번 칸(실제 1번)으로 즉시 점프
 *  · DB·브라우저에 의존하지 않는 순수 함수만 둔다 — 클라이언트 컴포넌트와 단위 테스트가 같은 함수를 쓴다.
 */

export const PACE_TOP_SLIDE_IDS = ["weekly", "recent-run", "pace-zones", "hr-lt"] as const;
export type PaceTopSlideId = (typeof PACE_TOP_SLIDE_IDS)[number];
export const PACE_TOP_SLIDE_COUNT = PACE_TOP_SLIDE_IDS.length;

/** 0 기반 인덱스를 count 범위 안에서 delta 만큼 순환 이동 (음수도 자연스럽게 wrap) */
export function wrapIndex(index: number, delta: number, count: number = PACE_TOP_SLIDE_COUNT): number {
  const n = Math.trunc(Number(count));
  if (!Number.isFinite(n) || n <= 0) return 0;
  const i = Number.isFinite(index) ? Math.trunc(index) : 0;
  const d = Number.isFinite(delta) ? Math.trunc(delta) : 0;
  return (((i + d) % n) + n) % n;
}

/** 트랙 한 칸 — realIndex 는 원래 슬라이드 번호(0 기반), isClone 은 양 끝 복제 칸 */
export type PaceTopTrackSlot = {
  key: string;
  realIndex: number;
  isClone: boolean;
};

/**
 * 스크롤 트랙 배열: [clone(마지막), 1번, 2번, …, N번, clone(첫 번째)]
 *  · 4장이면 [clone(4), 1, 2, 3, 4, clone(1)] — 총 6칸(인덱스 0~5)
 *  · 실제 슬라이드 i(0 기반)는 트랙 인덱스 i+1 에 있다
 */
export function buildPaceTopTrack(count: number = PACE_TOP_SLIDE_COUNT): PaceTopTrackSlot[] {
  const n = Math.trunc(Number(count));
  if (!Number.isFinite(n) || n <= 0) return [];
  const slots: PaceTopTrackSlot[] = [];
  slots.push({ key: `clone-${n - 1}`, realIndex: n - 1, isClone: true });
  for (let i = 0; i < n; i += 1) {
    slots.push({ key: `real-${i}`, realIndex: i, isClone: false });
  }
  slots.push({ key: "clone-0", realIndex: 0, isClone: true });
  return slots;
}

/** 실제 슬라이드 인덱스(0 기반) → 트랙 인덱스 (1 … count) */
export function realIndexToTrackIndex(realIndex: number, count: number = PACE_TOP_SLIDE_COUNT): number {
  return wrapIndex(realIndex, 0, count) + 1;
}

/** 트랙 인덱스(0 … count+1) → 실제 슬라이드 인덱스(0 기반) */
export function trackIndexToRealIndex(trackIndex: number, count: number = PACE_TOP_SLIDE_COUNT): number {
  return wrapIndex(trackIndex - 1, 0, count);
}

/**
 * 스크롤이 멈춘 트랙 칸을 해석한다.
 *  · 복제 칸(0 또는 count+1)에 멈추면 같은 내용의 실제 칸으로 즉시 점프해야 한다.
 *  · 반환값 jumpToTrack: 즉시 scrollLeft 를 옮길 트랙 인덱스(없으면 null)
 */
export function resolveTrackSettle(
  trackIndex: number,
  count: number = PACE_TOP_SLIDE_COUNT,
): { activeReal: number; jumpToTrack: number | null } {
  const n = Math.trunc(Number(count));
  if (!Number.isFinite(n) || n <= 0) return { activeReal: 0, jumpToTrack: null };
  const t = Math.max(0, Math.min(n + 1, Math.trunc(Number(trackIndex)) || 0));
  if (t === 0) return { activeReal: n - 1, jumpToTrack: n };
  if (t === n + 1) return { activeReal: 0, jumpToTrack: 1 };
  return { activeReal: t - 1, jumpToTrack: null };
}

/** scrollLeft / 슬라이드 폭 → 가장 가까운 트랙 인덱스(0 … count+1) */
export function nearestTrackIndex(
  scrollLeft: number,
  slideWidth: number,
  count: number = PACE_TOP_SLIDE_COUNT,
): number {
  const n = Math.trunc(Number(count));
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (!Number.isFinite(slideWidth) || slideWidth <= 0 || !Number.isFinite(scrollLeft)) return 0;
  const raw = Math.round(scrollLeft / slideWidth);
  return Math.max(0, Math.min(n + 1, raw));
}

/** 현재 실제 인덱스에서 delta(±1) 만큼 이동한 실제 인덱스 */
export function stepSlideIndex(
  activeReal: number,
  delta: number,
  count: number = PACE_TOP_SLIDE_COUNT,
): number {
  return wrapIndex(activeReal, delta, count);
}

/**
 * 다음/이전 버튼이 향할 트랙 인덱스.
 *  · 마지막(4번)에서 다음 → clone(1) 칸(count+1)으로 부드럽게 넘긴 뒤 정지 시 1번 칸으로 점프
 *  · 첫 번째(1번)에서 이전 → clone(4) 칸(0)으로 부드럽게 넘긴 뒤 정지 시 4번 칸(count)으로 점프
 */
export function stepTargetTrack(
  activeReal: number,
  dir: 1 | -1,
  count: number = PACE_TOP_SLIDE_COUNT,
): { targetReal: number; targetTrack: number } {
  const n = Math.max(1, Math.trunc(Number(count)) || 1);
  const cur = wrapIndex(activeReal, 0, n);
  const targetReal = wrapIndex(cur, dir, n);
  if (dir === 1 && cur === n - 1) return { targetReal, targetTrack: n + 1 };
  if (dir === -1 && cur === 0) return { targetReal, targetTrack: 0 };
  return { targetReal, targetTrack: realIndexToTrackIndex(targetReal, n) };
}

/* ------------------------------------------------------------------ */
/*  로케일 문구 (ko 기본 · en) — 공용 messages.ts 는 건드리지 않는다     */
/* ------------------------------------------------------------------ */

export type PaceTopMessages = {
  aria: string;
  prevAria: string;
  nextAria: string;
  dotAria: string;
  counter: string;

  slideWeekly: string;
  slideRecentRun: string;
  slidePaceZones: string;
  slideHrLt: string;

  weeklyTitle: string;
  weeklyEmptyTitle: string;
  weeklyEmptyHint: string;
  weeklyCreateCta: string;
  weeklyUpcomingTitle: string;
  weeklyUpcomingHint: string;
  weeklyLockedTitle: string;
  weeklyLockedHint: string;
  weeklyLockedHintFallback: string;
  weeklyViewAll: string;
  weeklyWeekOf: string;
  weeklyKm: string;
  weeklyToday: string;
  weeklyDoneAria: string;

  recentTitle: string;
  recentHint: string;
  recentGoDetail: string;
  recentEmptyTitle: string;
  recentEmptyHint: string;
  recentEmptySub: string;
  recentIntensity: string;
  recentCoach: string;
  recentLatest: string;

  zonesTitle: string;
  zonesSubtitle: string;
  zonesPbBadge: string;
  zonesEmptyTitle: string;
  zonesEmptyHint: string;
  zonesEmptySub: string;
  zonesGoDetail: string;
  zonesGoEmpty: string;

  hrTitle: string;
  hrSubtitle: string;
  hrSubtitleKarv: string;
  hrLt1: string;
  hrLt2: string;
  hrGoDetail: string;
  hrKarvBadge: string;
  hrHrmaxBadge: string;
};

const KO: PaceTopMessages = {
  aria: "트레이닝 랩 요약 카드",
  prevAria: "이전 카드",
  nextAria: "다음 카드",
  dotAria: "{n}번 카드 보기: {label}",
  counter: "{n} / {total}",

  slideWeekly: "이번 주 스케줄 · 예상 완주 기록",
  slideRecentRun: "최근 러닝 기록 분석",
  slidePaceZones: "훈련 페이스 존",
  slideHrLt: "심박 · 젖산역치(LT) 존",

  weeklyTitle: "이번 주 러닝 스케줄",
  weeklyEmptyTitle: "이번 주 러닝 스케줄이 아직 없어요",
  weeklyEmptyHint: "주 3~5회 러닝 스케줄을 1분 만에 만들고 이번 주 계획을 여기서 바로 확인하세요.",
  weeklyCreateCta: "🗓 주간 러닝 스케줄 만들기",
  weeklyUpcomingTitle: "곧 주간 러닝 스케줄이 시작돼요",
  weeklyUpcomingHint: "{date} 시작 · D-{days}",
  weeklyLockedTitle: "이번 주 스케줄은 아직 비공개예요",
  weeklyLockedHint: "{when}에 공개돼요",
  weeklyLockedHintFallback: "주간 공개 시간이 되면 이번 주 스케줄이 열려요.",
  weeklyViewAll: "주간 스케줄 전체 보기 →",
  weeklyWeekOf: "{week}주차 / {total}주",
  weeklyKm: "주간 {km}km",
  weeklyToday: "오늘",
  weeklyDoneAria: "완료",

  recentTitle: "최근 러닝 기록 분석",
  recentHint: "아래 1번 영역에서 러닝 기록을 고르거나 직접 입력하면 이 요약이 바로 바뀌어요.",
  recentGoDetail: "기록 선택 · 직접 입력 ↓",
  recentEmptyTitle: "분석할 러닝 기록이 아직 없어요",
  recentEmptyHint: "아래 1번 영역에서 가민을 연동하거나 러닝을 직접 입력해 보세요.",
  recentEmptySub: "가민 기록을 불러오면 여기에 요약해 드려요.",
  recentIntensity: "현재 기록 강도",
  recentCoach: "코치 한마디",
  recentLatest: "최근 기록",

  zonesTitle: "훈련 페이스 존 (E·M·T·I·R)",
  zonesSubtitle: "VDOT {vdot} 기준 1km 페이스",
  zonesPbBadge: "PB 기준 VDOT {vdot}",
  zonesEmptyTitle: "VDOT 기준 훈련 페이스가 아직 없어요",
  zonesEmptyHint: "가민 러닝 기록을 연동하거나 PB를 입력하면 E·M·T·I·R 페이스가 계산돼요.",
  zonesEmptySub: "가민 기록 · PB로 자동 계산돼요.",
  zonesGoDetail: "VDOT · 페이스 자세히 ↓",
  zonesGoEmpty: "가민 기록 연동 · 기록 입력 ↓",

  hrTitle: "심박 · 젖산역치(LT) 존",
  hrSubtitle: "최대심박 {hr} bpm 기준",
  hrSubtitleKarv: "카르보넨 %HRR · 최대 {hr} · 안정시 {rest} bpm 기준",
  hrLt1: "LT1 (유산소 역치)",
  hrLt2: "LT2 (젖산역치)",
  hrGoDetail: "심박 구간 설정 ↓",
  hrKarvBadge: "카르보넨 %HRR",
  hrHrmaxBadge: "%HRmax",
};

const EN: PaceTopMessages = {
  aria: "Training lab summary cards",
  prevAria: "Previous card",
  nextAria: "Next card",
  dotAria: "Show card {n}: {label}",
  counter: "{n} / {total}",

  slideWeekly: "This week's schedule & race predictions",
  slideRecentRun: "Recent run analysis",
  slidePaceZones: "Training pace zones",
  slideHrLt: "Heart rate & lactate threshold zones",

  weeklyTitle: "This week's running schedule",
  weeklyEmptyTitle: "No running schedule for this week yet",
  weeklyEmptyHint: "Build a 3–5 day weekly running schedule in a minute and check this week's plan right here.",
  weeklyCreateCta: "🗓 Create a weekly running schedule",
  weeklyUpcomingTitle: "Your weekly running schedule starts soon",
  weeklyUpcomingHint: "Starts {date} · D-{days}",
  weeklyLockedTitle: "This week's schedule isn't public yet",
  weeklyLockedHint: "Opens {when}",
  weeklyLockedHintFallback: "This week's schedule opens at the weekly release time.",
  weeklyViewAll: "Full schedule →",
  weeklyWeekOf: "Week {week} of {total}",
  weeklyKm: "{km} km this week",
  weeklyToday: "Today",
  weeklyDoneAria: "Completed",

  recentTitle: "Recent run analysis",
  recentHint: "Choose a run or enter it manually in section 1 below to update this summary.",
  recentGoDetail: "Select / enter a run ↓",
  recentEmptyTitle: "No runs to analyze yet",
  recentEmptyHint: "Connect Garmin or enter a run manually in section 1 below.",
  recentEmptySub: "Load your Garmin runs to see the summary here.",
  recentIntensity: "Current run intensity",
  recentCoach: "Coach note",
  recentLatest: "Latest runs",

  zonesTitle: "Training pace zones (E·M·T·I·R)",
  zonesSubtitle: "Per-km pace for VDOT {vdot}",
  zonesPbBadge: "PB-based VDOT {vdot}",
  zonesEmptyTitle: "No VDOT training paces yet",
  zonesEmptyHint: "Connect Garmin running records or enter your PBs and the E·M·T·I·R paces will be calculated.",
  zonesEmptySub: "Calculated automatically from Garmin runs and PBs.",
  zonesGoDetail: "VDOT & paces below ↓",
  zonesGoEmpty: "Connect Garmin · enter a run ↓",

  hrTitle: "Heart rate & lactate threshold zones",
  hrSubtitle: "Based on HR max {hr} bpm",
  hrSubtitleKarv: "Karvonen %HRR · max {hr} · rest {rest} bpm",
  hrLt1: "LT1 (aerobic threshold)",
  hrLt2: "LT2 (lactate threshold)",
  hrGoDetail: "HR zone settings ↓",
  hrKarvBadge: "Karvonen %HRR",
  hrHrmaxBadge: "%HRmax",
};

export function getPaceTopMessages(locale?: string | null): PaceTopMessages {
  return locale === "en" ? EN : KO;
}
