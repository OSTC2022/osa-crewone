/**
 * /me(내 기록) 본문 섹션 렌더 계획 — 순수 함수(React 의존 0)
 *
 *  · 무소속(crewless) · 시계 미연동 · 러닝 기록 0건 · 모든 tab(vdot/records/badges)/focus 조합에서
 *    헤더(← 러닝 기록)와 푸터 사이 본문이 절대 비지 않도록, 어떤 섹션을 그릴지 한곳에서 결정한다.
 *  · 회귀 원인(PR #107 이후): 무소속 회원이 MY CARD 「마일리지」(/me?tab=logs&focus=1)로 들어오면
 *    focusSection="records" 인데 본문 카드들이 전부 `!crewless` 안에 있어 아무것도 그려지지 않았다.
 *  · MeView 는 이 계획의 boolean 만 보고 렌더하며, scripts/me-empty-state.test.mjs 가
 *    가능한 모든 조합을 전수 검증한다(hasBody 항상 true · 빈 상태 카드/시계 연동 버튼/파일 업로드 노출).
 */

export type MeInitialTab = "vdot" | "records" | "badges";
export type MeFocusSection = MeInitialTab | null;

export type MeSectionPlanInput = {
  /** 무소속·승인 대기 — 크루 없이 크루원에 들어온 회원 */
  crewless?: boolean;
  /** MY CARD 3칸 링크(VDOT · 마일리지 · 내 뱃지)로 들어온 포커스 모드 (?focus=1) */
  focusMode?: boolean;
  /** ?tab=logs|records → "records" · ?tab=badges → "badges" · 그 외 "vdot" */
  initialTab?: MeInitialTab;
  /** 지금 화면에 표시할 러닝 기록 수(삭제 반영 후) */
  recordsCount: number;
  /** 지금 화면에 표시할 뱃지 수 */
  badgesCount: number;
};

export type MeSectionPlan = {
  /** 포커스 모드에서 목적 섹션 — null 이면 일반 화면 */
  focusSection: MeFocusSection;
  /** 내 기록 요약(크루명 · 3칸 지표 · PB · 대회) — 크루원 일반 화면만 */
  showSummary: boolean;
  /** 가민 · 순토 · 코로스 시계 연동 섹션을 본문에 인라인 표시 — 크루원 일반 화면만 (모달은 항상 마운트) */
  showWatchSections: boolean;
  /** 뱃지 컬렉션(BadgeCollection) 표시 */
  showBadges: boolean;
  /** 포커스(내 뱃지)인데 뱃지가 0개일 때 빈 상태 카드 */
  showBadgesEmpty: boolean;
  /** 2장 전환 카드(VDOT 페이스표 ↔ 러닝 기록) — 크루원 일반 화면만 */
  showCardSlider: boolean;
  /** 직접 입력(비가민 러너) 폼 — 크루원 일반 화면만 */
  showManualInput: boolean;
  /** 포커스 VDOT 카드 */
  showVdotFocus: boolean;
  /** 러닝 기록 카드(기록 0건이면 그 안에 ⌚ 시계 연동하기 빈 상태 카드) */
  showRecords: boolean;
  /** ⌚ 시계 연동 모달(CrewModal) — 모든 회원·모든 조합에서 항상 마운트 */
  showWatchModal: boolean;
  /** 러닝 기록 카드 안 「아직 연동된 시계·러닝 기록이 없어요」 빈 상태 카드 — 기록 카드(단독 · 슬라이더 안 모두)에 기록이 0건일 때 */
  showWatchEmptyCard: boolean;
  /** 본문이 비어 있지 않은지(불변식: 항상 true) */
  hasBody: boolean;
};

export function resolveFocusSection(focusMode: boolean, initialTab: MeInitialTab = "vdot"): MeFocusSection {
  if (!focusMode) return null;
  if (initialTab === "badges") return "badges";
  if (initialTab === "records") return "records";
  return "vdot";
}

export function planMeSections(input: MeSectionPlanInput): MeSectionPlan {
  const crewless = Boolean(input.crewless);
  const focusSection = resolveFocusSection(Boolean(input.focusMode), input.initialTab ?? "vdot");
  const recordsCount = Math.max(0, Number(input.recordsCount) || 0);
  const badgesCount = Math.max(0, Number(input.badgesCount) || 0);

  // 크루원(승인·소속)의 일반 화면 — 요약 · 시계 섹션 · 2장 슬라이더 · 직접 입력
  const fullView = focusSection === null && !crewless;

  const showSummary = fullView;
  const showWatchSections = fullView;
  const showCardSlider = fullView;
  const showManualInput = fullView;

  const showVdotFocus = focusSection === "vdot";
  // 무소속 회원도 일반 화면에서는 러닝 기록 카드를 본다(기록 0건이면 빈 상태 카드) · 포커스(러닝 기록)에서도 같은 카드
  const showRecords = focusSection === "records" || (focusSection === null && crewless);
  const showBadges =
    badgesCount > 0 && (focusSection === "badges" || (focusSection === null && !crewless));
  const showBadgesEmpty = focusSection === "badges" && badgesCount === 0;
  const showWatchModal = true;
  // 러닝 기록 카드(무소속 단독 · 포커스 러닝 기록 · 크루원 슬라이더 안)에 기록이 0건이면 ⌚ 시계 연동하기 빈 상태 카드
  const showWatchEmptyCard = recordsCount === 0 && (showRecords || showCardSlider);

  const hasBody =
    showSummary ||
    showWatchSections ||
    showCardSlider ||
    showManualInput ||
    showVdotFocus ||
    showRecords ||
    showBadges ||
    showBadgesEmpty;

  return {
    focusSection,
    showSummary,
    showWatchSections,
    showBadges,
    showBadgesEmpty,
    showCardSlider,
    showManualInput,
    showVdotFocus,
    showRecords,
    showWatchModal,
    showWatchEmptyCard,
    hasBody,
  };
}
