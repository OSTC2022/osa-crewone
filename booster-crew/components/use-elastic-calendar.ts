"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import {
  ELASTIC_SETTLE_CSS,
  clampElasticRowPx,
  elasticDefaultRowPx,
  elasticDragUpdate,
  elasticRelease,
  elasticStorageKey,
  elasticTapToggle,
  parseElasticStoredState,
  serializeElasticState,
  type ElasticCalendarConfig,
  type ElasticCalendarMode,
  type ElasticDragResult,
  type ElasticReleaseResult,
  type ElasticStoredState,
} from "@/lib/elastic-calendar";

export interface UseElasticCalendarOptions {
  /** localStorage 키 접미사 — 예: "board" · "public" */
  storageKey: string;
  config: ElasticCalendarConfig;
  /** false 면 저장·복원을 건너뛴다 (기본 true) */
  persist?: boolean;
}

export interface UseElasticCalendarResult {
  /** expanded: 월간 전체(늘리고 줄일 수 있음) · collapsed: 선택한 날짜가 속한 1주만 */
  mode: ElasticCalendarMode;
  /** 지금 화면에 그릴 한 주 높이(px) — 드래그 중에는 러버밴드 감쇠가 반영된 값 */
  rowPx: number;
  isDragging: boolean;
  /** 드래그 중일 때만 값이 있다 — 접힘 예고(willCollapse) · 펼침 예고(willExpand) · collapseProgress */
  drag: ElasticDragResult | null;
  /** 정착할 때만 켜지는 높이 전환 CSS (드래그 중 "none") — 행에 style 로 펴 바른다 */
  rowTransition: string;
  /** 핸들(components/elastic-calendar-handle.tsx)에 그대로 펴 바르는 props */
  handleProps: {
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
    onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  };
}

type ActiveDrag = {
  pointerId: number;
  target: HTMLElement | null;
  startY: number;
  startRowPx: number;
  startMode: ElasticCalendarMode;
  moved: boolean;
};

/**
 * 고무줄 달력 높이 조절 훅 — 크루 캘린더 · 공개 캘린더(/cal/{token}) 공용.
 *  · 핸들 포인터드래그: 아래로 늘리기 / 위로 줄이기 / 더 당기면 접힘·펼침 스냅, 경계 밖은 러버밴드
 *  · 탭(포인터 이동 < tapSlopPx · 키보드 Enter/Space) → 펼침 ↔ 접힘 토글
 *  · 높이·모드는 localStorage 에 기억 — 서버 렌더와 같은 기본값으로 시작하고 마운트 후 복원(hydration 안전)
 */
export function useElasticCalendar({
  storageKey,
  config,
  persist = true,
}: UseElasticCalendarOptions): UseElasticCalendarResult {
  const fullStorageKey = elasticStorageKey(storageKey);

  const [mode, setMode] = useState<ElasticCalendarMode>("expanded");
  const [rowPx, setRowPx] = useState<number>(config.defaultRowPx);
  const [isDragging, setIsDragging] = useState(false);
  const [drag, setDrag] = useState<ElasticDragResult | null>(null);

  /** 화면 폭에 맞는 기본 높이(모바일 defaultRowPx · 데스크톱 desktopDefaultRowPx) */
  const defaultRowPxRef = useRef(config.defaultRowPx);
  /** 펼친 상태의 마지막 한 주 높이 — 접힘에서 펼칠 때 되살린다 */
  const lastExpandedRowPxRef = useRef(config.defaultRowPx);
  const dragRef = useRef<ActiveDrag | null>(null);

  /**
   * 마운트 후 — 화면 폭 기본값 반영 + localStorage 에서 사용자가 조절한 높이·모드 복원.
   *  · 서버 렌더와 첫 클라이언트 렌더는 같은 기본값(마이그레이션 없음) → hydration 안전
   *  · effect 본문에서 바로 setState 하지 않고 마이크로태스크로 미뤄 커밋 직후 한 번에 반영한다
   */
  useEffect(() => {
    let canceled = false;
    queueMicrotask(() => {
      if (canceled) return;
      let desktop = false;
      try {
        desktop = typeof window.matchMedia === "function" && window.matchMedia("(min-width: 640px)").matches;
      } catch {
        desktop = false;
      }
      const defaultPx = elasticDefaultRowPx(config, desktop);
      defaultRowPxRef.current = defaultPx;
      lastExpandedRowPxRef.current = defaultPx;

      let restored: ElasticStoredState | null = null;
      if (persist) {
        try {
          restored = parseElasticStoredState(window.localStorage.getItem(fullStorageKey), config);
        } catch {
          restored = null;
        }
      }
      if (restored) {
        lastExpandedRowPxRef.current = restored.rowPx;
        setMode(restored.mode);
        setRowPx(restored.mode === "expanded" ? restored.rowPx : defaultPx);
      } else {
        setRowPx(defaultPx);
      }
    });
    return () => {
      canceled = true;
    };
  }, [config, persist, fullStorageKey]);

  const applyResult = useCallback(
    (result: ElasticReleaseResult) => {
      setMode(result.mode);
      if (result.mode === "expanded") {
        const nextRowPx = clampElasticRowPx(result.rowPx, config);
        lastExpandedRowPxRef.current = nextRowPx;
        setRowPx(nextRowPx);
      } else {
        // 접힘(1주 뷰)에서는 화면 폭 기본 높이로 한 주만 보여 준다
        setRowPx(defaultRowPxRef.current);
      }
      if (persist && typeof window !== "undefined") {
        try {
          window.localStorage.setItem(
            fullStorageKey,
            serializeElasticState(result.mode, lastExpandedRowPxRef.current, config),
          );
        } catch {
          /* 저장 공간 부족·사생활 모드 — 무시하고 화면은 그대로 동작 */
        }
      }
    },
    [config, persist, fullStorageKey],
  );

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      // 세로 스크롤·텍스트 선택·그리드 스와이프로 번지지 않게 여기서 잡는다
      event.preventDefault();
      event.stopPropagation();
      const target = event.currentTarget;
      try {
        target.setPointerCapture(event.pointerId);
      } catch {
        /* 캡처를 지원하지 않는 환경 — window 리스너가 계속 추적한다 */
      }
      dragRef.current = {
        pointerId: event.pointerId,
        target,
        startY: event.clientY,
        startRowPx: rowPx,
        startMode: mode,
        moved: false,
      };
      setIsDragging(true);
      setDrag(null);
    },
    [mode, rowPx],
  );

  useEffect(() => {
    if (!isDragging) return;

    function handleMove(e: PointerEvent) {
      const active = dragRef.current;
      if (!active || e.pointerId !== active.pointerId) return;
      const deltaY = e.clientY - active.startY;
      if (!active.moved && Math.abs(deltaY) >= config.tapSlopPx) active.moved = true;
      if (!active.moved) return;
      const next = elasticDragUpdate(
        { mode: active.startMode, startRowPx: active.startRowPx, deltaY },
        config,
      );
      setDrag(next);
      // 접힘 상태에서 아래로 당기는 중이면 한 주가 살짝 늘어나며 펼침 예고 — 그 외에는 감쇠 높이 그대로
      if (active.startMode === "collapsed") {
        setRowPx(defaultRowPxRef.current + (next.rowPx - config.defaultRowPx));
      } else {
        setRowPx(next.rowPx);
      }
    }

    function handleEnd(e: PointerEvent) {
      const active = dragRef.current;
      if (!active || e.pointerId !== active.pointerId) return;
      const canceled = e.type === "pointercancel";
      const deltaY = e.clientY - active.startY;
      dragRef.current = null;
      setIsDragging(false);
      setDrag(null);
      try {
        active.target?.releasePointerCapture(active.pointerId);
      } catch {
        /* 이미 풀렸다 */
      }

      if (canceled) {
        // 취소 — 시작 상태로 스프링 복원
        setMode(active.startMode);
        setRowPx(
          active.startMode === "expanded"
            ? clampElasticRowPx(lastExpandedRowPxRef.current, config)
            : defaultRowPxRef.current,
        );
        return;
      }

      if (!active.moved) {
        // 탭 — 펼침 ↔ 접힘 토글
        applyResult(elasticTapToggle(active.startMode, lastExpandedRowPxRef.current, config));
        return;
      }

      applyResult(
        elasticRelease(
          {
            mode: active.startMode,
            startRowPx: active.startRowPx,
            deltaY,
            restoreRowPx: lastExpandedRowPxRef.current,
          },
          config,
        ),
      );
    }

    window.addEventListener("pointermove", handleMove, { passive: true });
    window.addEventListener("pointerup", handleEnd);
    window.addEventListener("pointercancel", handleEnd);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleEnd);
      window.removeEventListener("pointercancel", handleEnd);
    };
  }, [isDragging, config, applyResult]);

  /** 키보드(Enter·Space) 활성화 — 포인터 탭은 pointerup 에서 처리하므로 detail !== 0 클릭은 무시 */
  const onClick = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>) => {
      if (event.detail !== 0) return;
      applyResult(elasticTapToggle(mode, lastExpandedRowPxRef.current, config));
    },
    [applyResult, mode, config],
  );

  return {
    mode,
    rowPx,
    isDragging,
    drag,
    rowTransition: isDragging ? "none" : ELASTIC_SETTLE_CSS,
    handleProps: { onPointerDown, onClick },
  };
}
