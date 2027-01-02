"use client";

import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";

import { cn } from "@/lib/cn";
import type { ElasticCalendarMode, ElasticDragResult } from "@/lib/elastic-calendar";

export interface ElasticCalendarHandleLabels {
  /** 펼침 상태 문구 — 예: "달력 접기" */
  collapse: string;
  /** 접힘 상태 문구 — 예: "달력 펼치기" */
  expand: string;
  /** 최소 높이보다 더 위로 당겨 "이제 손을 떼면 접힘" 예고 문구 */
  collapseReady?: string;
  /** 접힌 상태에서 아래로 당겨 "이제 손을 떼면 펼침" 예고 문구 */
  expandReady?: string;
  aria: string;
}

export interface ElasticCalendarHandleProps {
  mode: ElasticCalendarMode;
  isDragging: boolean;
  /** 드래그 중 계산 결과 — willCollapse · willExpand · collapseProgress */
  drag: ElasticDragResult | null;
  labels: ElasticCalendarHandleLabels;
  testId?: string;
  className?: string;
  onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}

/**
 * 고무줄 달력 핸들 — 달력 아래 가운데의 슬림한 파란 `=` 바 + "⌃ 달력 접기 / ⌄ 달력 펼치기".
 *  · touch-action: none · cursor-row-resize — 세로 스크롤과 충돌 없이 끌어서 높이 조절
 *  · 롱드래그: 아래로 늘리기 / 위로 줄이기 / 더 당기면 접힘·펼침 예고(파란색 강조)
 *  · 톡 탭(또는 키보드 Enter·Space): 펼침 ↔ 접힘 토글
 */
export function ElasticCalendarHandle({
  mode,
  isDragging,
  drag,
  labels,
  testId,
  className,
  onPointerDown,
  onClick,
}: ElasticCalendarHandleProps) {
  const willCollapse = Boolean(drag?.willCollapse);
  const willExpand = Boolean(drag?.willExpand);
  const armed = willCollapse || willExpand;
  const progress = Math.round((drag?.collapseProgress ?? 0) * 100);

  const text = willCollapse
    ? labels.collapseReady ?? labels.collapse
    : willExpand
      ? labels.expandReady ?? labels.expand
      : mode === "expanded"
        ? labels.collapse
        : labels.expand;

  return (
    <button
      type="button"
      data-testid={testId}
      data-mode={mode === "expanded" ? "month" : "week"}
      data-elastic-mode={mode}
      data-dragging={isDragging ? "true" : "false"}
      data-will-collapse={willCollapse ? "true" : "false"}
      data-will-expand={willExpand ? "true" : "false"}
      data-collapse-progress={progress}
      aria-expanded={mode === "expanded"}
      aria-label={labels.aria}
      onPointerDown={onPointerDown}
      onClick={onClick}
      className={cn(
        "group relative z-10 mx-auto mt-1.5 flex w-full max-w-[260px] touch-none cursor-row-resize flex-col items-center gap-0.5 rounded-2xl px-3 py-1.5 text-[11px] font-extrabold transition-colors select-none",
        "text-slate-500 hover:bg-sky-50 hover:text-blue-700",
        isDragging && "bg-blue-50/80 text-blue-700",
        armed && "bg-blue-50 text-blue-700",
        className,
      )}
    >
      <span className="flex flex-col items-center gap-[3px]" aria-hidden="true">
        <span
          className={cn(
            "block h-[3px] rounded-full transition-all duration-200",
            isDragging ? "w-10 bg-blue-500" : "w-9 bg-sky-300 group-hover:bg-blue-400",
          )}
        />
        <span
          className={cn(
            "block h-[3px] rounded-full transition-all duration-200",
            isDragging ? "w-10 bg-blue-500" : "w-9 bg-sky-300 group-hover:bg-blue-400",
          )}
        />
      </span>
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        {text}
        <svg
          viewBox="0 0 24 24"
          className={cn(
            "h-3.5 w-3.5 transition-transform duration-300",
            mode === "expanded" ? "rotate-180" : "",
            willExpand ? "rotate-180" : "",
          )}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </span>
    </button>
  );
}
