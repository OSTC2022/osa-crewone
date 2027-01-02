/**
 * 크루원(CrewOne) — 고무줄 달력(elastic calendar) 순수 계산
 *
 *  · 월간 달력 아래 `==` 핸들을 잡고
 *      아래로 끌면 → 각 주(행) 높이가 고무줄처럼 늘어나고(제목 미리보기 여유)
 *      위로 끌면   → 부드럽게 줄어들고, 최소 높이보다 더 위로 당기면 손을 뗄 때 선택한 주 "1주 뷰"로 스냅 접힘
 *      경계 밖으로 더 당기면 → rubber-band 감쇠(저항감), 손을 떼면 스프링처럼 제자리로 복원
 *      탭(움직임 < tapSlopPx) → 기본(펼침) ↔ 접힘 토글
 *  · 잡은 높이는 localStorage 에 "펼친 상태의 마지막 주 높이 + 모드"로 기억한다 (hydration 안전: 마운트 후 복원)
 *  · React·DOM 없음 — 클라이언트 훅(components/use-elastic-calendar.ts) · 핸들(components/elastic-calendar-handle.tsx) ·
 *    단위 테스트(scripts/elastic-calendar.test.mjs)가 함께 쓴다
 */

export type ElasticCalendarMode = "expanded" | "collapsed";

/** normal: 범위 안 · rubber-max: 최대 높이 밖으로 더 당김 · rubber-min: 최소 높이 밖으로 더 당김 */
export type ElasticDragPhase = "normal" | "rubber-max" | "rubber-min";

export interface ElasticCalendarConfig {
  /** 기본 한 주 높이(px) — 모바일 */
  defaultRowPx: number;
  /** 데스크톱(sm ≥ 640px) 기본 한 주 높이(px) */
  desktopDefaultRowPx: number;
  /** 더 줄일 수 있는 최소 한 주 높이(px) — 날짜 숫자는 여전히 보인다 */
  minRowPx: number;
  /** 더 늘릴 수 있는 최대 한 주 높이(px) */
  maxRowPx: number;
  /** 경계 밖으로 더 당길 때 시각 높이에 반영되는 저항 계수(0~1 — 작을수록 뻣뻣) */
  rubberFactor: number;
  /** 경계 밖 시각 초과분의 상한(px) — 아무리 당겨도 이만큼만 더 늘어난다 */
  maxOverflowPx: number;
  /** 최소 높이보다 이만큼 더 위로 당기면 손을 뗄 때 1주 접힘으로 스냅 */
  collapsePullPx: number;
  /** 접힌 상태에서 아래로 이만큼 당기면 손을 뗄 때 펼침으로 스냅 */
  expandPullPx: number;
  /** 탭으로 보는 이동 허용치(px) — 이보다 적게 움직이면 드래그가 아니라 탭 */
  tapSlopPx: number;
}

/** 크루 캘린더(components/crew-calendar-board.tsx) — 셀 기본 54px(모바일) / 68px(sm~) */
export const ELASTIC_BOARD_CONFIG: ElasticCalendarConfig = {
  defaultRowPx: 54,
  desktopDefaultRowPx: 68,
  minRowPx: 34,
  maxRowPx: 132,
  rubberFactor: 0.32,
  maxOverflowPx: 18,
  collapsePullPx: 44,
  expandPullPx: 24,
  tapSlopPx: 5,
};

/** 공개 캘린더 /cal/{token}(components/public-calendar-rsvp.tsx) — 셀 기본 46px(모바일) / 56px(sm~) */
export const ELASTIC_PUBLIC_CONFIG: ElasticCalendarConfig = {
  defaultRowPx: 46,
  desktopDefaultRowPx: 56,
  minRowPx: 30,
  maxRowPx: 116,
  rubberFactor: 0.32,
  maxOverflowPx: 16,
  collapsePullPx: 44,
  expandPullPx: 24,
  tapSlopPx: 5,
};

/** localStorage 키 접두사 — 실제 키는 `${PREFIX}:${storageKey}` */
export const ELASTIC_STORAGE_PREFIX = "crewone-elastic-calendar";

/** 손을 뗀 뒤 제자리(스프링 복원)에 정착하는 시간(ms) */
export const ELASTIC_SETTLE_MS = 340;
/** 높이 스프링 전환 — 살짝 넘쳤다 돌아오는 spring 느낌 */
export const ELASTIC_SETTLE_CSS = `height ${ELASTIC_SETTLE_MS}ms cubic-bezier(0.34, 1.4, 0.64, 1)`;
/** 주(행) 접힘/펼침 — grid-template-rows 0fr ↔ 1fr */
export const ELASTIC_ROW_COLLAPSE_CSS = "grid-template-rows 300ms cubic-bezier(0.22, 1, 0.36, 1)";

/** 제목 미리보기 한 줄이 늘어나는 데 필요한 추가 높이(px) · 미리보기 시작 높이(px) */
export const ELASTIC_PREVIEW_BASE_PX = 60;
export const ELASTIC_PREVIEW_STEP_PX = 15;
export const ELASTIC_PREVIEW_MAX_LINES = 3;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function elasticStorageKey(storageKey: string): string {
  return `${ELASTIC_STORAGE_PREFIX}:${storageKey}`;
}

/** 화면 폭에 맞는 기본 한 주 높이 — sm(640px) 이상은 데스크톱 기본값 */
export function elasticDefaultRowPx(cfg: ElasticCalendarConfig, desktop = false): number {
  return desktop ? cfg.desktopDefaultRowPx : cfg.defaultRowPx;
}

/** 범위 [minRowPx, maxRowPx] 안으로 딱 맞춘 높이 — 이상값이면 기본값 */
export function clampElasticRowPx(rowPx: number, cfg: ElasticCalendarConfig): number {
  if (!Number.isFinite(rowPx)) return cfg.defaultRowPx;
  return clamp(rowPx, cfg.minRowPx, cfg.maxRowPx);
}

export interface ElasticRowHeight {
  /** 화면에 그릴 한 주 높이(px) — 경계 밖은 감쇠된 초과분 포함 */
  rowPx: number;
  /** 경계 밖으로 당긴 양(px, 0 이상) — 범위 안이면 0 */
  overshootPx: number;
  phase: ElasticDragPhase;
}

/**
 * "손이 가리키는 높이(rawRowPx)" → 화면에 그릴 높이(러버밴드 감쇠 적용).
 *  · 범위 안이면 그대로
 *  · max 초과 → max + min(maxOverflowPx, 초과분 × rubberFactor)   (고무줄이 점점 뻣뻣해짐)
 *  · min 미만 → min − min(maxOverflowPx, 부족분 × rubberFactor)   (0 아래로는 내려가지 않음)
 */
export function elasticRowHeight(rawRowPx: number, cfg: ElasticCalendarConfig): ElasticRowHeight {
  if (!Number.isFinite(rawRowPx)) return { rowPx: cfg.defaultRowPx, overshootPx: 0, phase: "normal" };
  if (rawRowPx > cfg.maxRowPx) {
    const overshootPx = rawRowPx - cfg.maxRowPx;
    const damped = Math.min(cfg.maxOverflowPx, overshootPx * cfg.rubberFactor);
    return { rowPx: cfg.maxRowPx + damped, overshootPx, phase: "rubber-max" };
  }
  if (rawRowPx < cfg.minRowPx) {
    const overshootPx = cfg.minRowPx - rawRowPx;
    const damped = Math.min(cfg.maxOverflowPx, overshootPx * cfg.rubberFactor);
    return { rowPx: Math.max(0, cfg.minRowPx - damped), overshootPx, phase: "rubber-min" };
  }
  return { rowPx: rawRowPx, overshootPx: 0, phase: "normal" };
}

export interface ElasticDragInput {
  /** 드래그를 시작한 시점의 모드 */
  mode: ElasticCalendarMode;
  /** 드래그를 시작한 시점의 한 주 높이(px) */
  startRowPx: number;
  /** 시작 Y 대비 현재 Y 이동량(px) — 아래로 끌면 +, 위로 끌면 − */
  deltaY: number;
}

export interface ElasticDragResult {
  /** 가리키는 높이(감쇠 전) */
  rawRowPx: number;
  /** 화면에 그릴 높이(감쇠 후) */
  rowPx: number;
  overshootPx: number;
  phase: ElasticDragPhase;
  /** 지금 손을 떼면 1주 접힘으로 스냅하는지 */
  willCollapse: boolean;
  /** 접힌 상태에서 지금 손을 떼면 펼침으로 스냅하는지 */
  willExpand: boolean;
  /** 접힘 스냅까지 얼마나 왔는지 0~1 (핸들 강조·안내에 쓴다) */
  collapseProgress: number;
}

/**
 * 드래그 중 한 프레임 계산.
 *  · 펼침: raw = startRowPx + deltaY → 감쇠 높이. raw 가 minRowPx − collapsePullPx 이하이면 willCollapse
 *  · 접힘: 아래로 당긴 만큼(최대 maxOverflowPx) 한 주가 살짝 늘며 펼침 예고 — expandPullPx 이상이면 willExpand
 */
export function elasticDragUpdate(input: ElasticDragInput, cfg: ElasticCalendarConfig): ElasticDragResult {
  const delta = Number.isFinite(input.deltaY) ? input.deltaY : 0;

  if (input.mode === "collapsed") {
    const pull = Math.max(0, delta);
    const damped = Math.min(cfg.maxOverflowPx, pull * cfg.rubberFactor);
    return {
      rawRowPx: cfg.defaultRowPx + pull,
      rowPx: cfg.defaultRowPx + damped,
      overshootPx: pull,
      phase: "normal",
      willCollapse: false,
      willExpand: pull >= cfg.expandPullPx,
      collapseProgress: 0,
    };
  }

  // rawRowPx 는 가리키는 높이 그대로(0 아래도 가능) — 접힘 스냅 문턱 판정에 쓰고, 화면 높이는 elasticRowHeight 가 0 위로 막는다
  const rawRowPx = input.startRowPx + delta;
  const height = elasticRowHeight(rawRowPx, cfg);
  const pullBelowMin = Math.max(0, cfg.minRowPx - rawRowPx);
  const collapseDistance = Math.max(1, cfg.collapsePullPx);
  return {
    rawRowPx,
    rowPx: height.rowPx,
    overshootPx: height.overshootPx,
    phase: height.phase,
    willCollapse: rawRowPx <= cfg.minRowPx - cfg.collapsePullPx,
    willExpand: false,
    collapseProgress: clamp(pullBelowMin / collapseDistance, 0, 1),
  };
}

export interface ElasticReleaseInput extends ElasticDragInput {
  /** 접힘 → 펼침으로 돌아갈 때 되살릴 마지막 펼침 높이(px) — 없으면 기본 높이 */
  restoreRowPx?: number;
}

export interface ElasticReleaseResult {
  mode: ElasticCalendarMode;
  rowPx: number;
}

/**
 * 손을 뗐을 때 최종 상태.
 *  · 펼침 + willCollapse → 접힘(1주 뷰), 높이는 기본값
 *  · 펼침 + 그 외 → 펼침, 높이는 범위 안으로 클램프(러버밴드로 넘친 부분은 스프링 복원)
 *  · 접힘 + willExpand → 펼침, 높이는 restoreRowPx(마지막 펼침 높이) 또는 기본값
 *  · 접힘 + 그 외 → 접힘 유지
 */
export function elasticRelease(input: ElasticReleaseInput, cfg: ElasticCalendarConfig): ElasticReleaseResult {
  const drag = elasticDragUpdate(input, cfg);
  if (input.mode === "collapsed") {
    if (drag.willExpand) {
      return {
        mode: "expanded",
        rowPx: clampElasticRowPx(input.restoreRowPx ?? cfg.defaultRowPx, cfg),
      };
    }
    return { mode: "collapsed", rowPx: cfg.defaultRowPx };
  }
  if (drag.willCollapse) return { mode: "collapsed", rowPx: cfg.defaultRowPx };
  return { mode: "expanded", rowPx: clampElasticRowPx(drag.rawRowPx, cfg) };
}

/** 핸들을 톡 탭했을 때 — 펼침 → 접힘 · 접힘 → 펼침(마지막 펼침 높이 복원) */
export function elasticTapToggle(
  mode: ElasticCalendarMode,
  lastExpandedRowPx: number,
  cfg: ElasticCalendarConfig,
): ElasticReleaseResult {
  if (mode === "expanded") return { mode: "collapsed", rowPx: cfg.defaultRowPx };
  return { mode: "expanded", rowPx: clampElasticRowPx(lastExpandedRowPx, cfg) };
}

/**
 * 한 주가 rowPx 일 때 셀 안에 미리 보여 줄 일정 제목 줄 수.
 *  · 기본 높이(≈54px)에서는 0줄(점만) · 늘릴수록 15px 마다 한 줄씩, 최대 3줄
 */
export function elasticPreviewLineCount(
  rowPx: number,
  basePx: number = ELASTIC_PREVIEW_BASE_PX,
  stepPx: number = ELASTIC_PREVIEW_STEP_PX,
  maxLines: number = ELASTIC_PREVIEW_MAX_LINES,
): number {
  if (!Number.isFinite(rowPx) || rowPx <= basePx || stepPx <= 0 || maxLines <= 0) return 0;
  return clamp(Math.floor((rowPx - basePx) / stepPx), 0, maxLines);
}

export interface ElasticStoredState {
  mode: ElasticCalendarMode;
  /** 펼친 상태의 마지막 한 주 높이(px) — 접힘에서 펼칠 때 이 높이로 돌아온다 */
  rowPx: number;
}

/** localStorage 에 저장할 문자열 */
export function serializeElasticState(
  mode: ElasticCalendarMode,
  lastExpandedRowPx: number,
  cfg: ElasticCalendarConfig,
): string {
  return JSON.stringify({ v: 1, mode, rowPx: Math.round(clampElasticRowPx(lastExpandedRowPx, cfg)) });
}

/** localStorage 값 복원 — 깨졌거나 이상하면 null(기본값 사용) · 범위 밖 값은 클램프 */
export function parseElasticStoredState(
  raw: string | null | undefined,
  cfg: ElasticCalendarConfig,
): ElasticStoredState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { mode?: unknown; rowPx?: unknown } | null;
    if (!parsed || typeof parsed !== "object") return null;
    const mode: ElasticCalendarMode | null =
      parsed.mode === "collapsed" ? "collapsed" : parsed.mode === "expanded" ? "expanded" : null;
    if (!mode) return null;
    const numeric = typeof parsed.rowPx === "number" ? parsed.rowPx : Number(parsed.rowPx);
    return { mode, rowPx: Number.isFinite(numeric) ? clampElasticRowPx(numeric, cfg) : cfg.defaultRowPx };
  } catch {
    return null;
  }
}
