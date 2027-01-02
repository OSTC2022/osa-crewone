"use client";

import type { MouseEvent } from "react";

/**
 * 크루원(CrewOne) — 우측 작은 1탭 참여 토글 버튼 (공개 캘린더 /cal · 주간 훈련표 공통)
 *  · 미참여: [참여] — 연한 블루 아웃라인 → 누르면 참여
 *  · 참여 중: [✓ 참여] — 선명한 크루원 블루 채움 → 한 번 더 누르면 취소
 *  · 누르는 즉시 처리 중이면 disabled + opacity 로 잠근다
 */
export function CompactRsvpToggle({
  active,
  pending = false,
  disabled = false,
  onToggle,
  testId,
  joinLabel,
  joinedLabel,
  pendingLabel,
  ariaLabelJoin,
  ariaLabelCancel,
  className = "",
}: {
  /** 참여 중 여부 */
  active: boolean;
  /** 요청 처리 중 */
  pending?: boolean;
  disabled?: boolean;
  onToggle: () => void;
  testId?: string;
  /** 미참여 라벨 — "참여" */
  joinLabel: string;
  /** 참여 중 라벨 — "✓ 참여" */
  joinedLabel: string;
  /** 처리 중 라벨 — 없으면 현재 라벨 유지 */
  pendingLabel?: string;
  ariaLabelJoin?: string;
  ariaLabelCancel?: string;
  className?: string;
}) {
  const label = pending && pendingLabel ? pendingLabel : active ? joinedLabel : joinLabel;
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={active ? ariaLabelCancel ?? joinedLabel : ariaLabelJoin ?? joinLabel}
      data-testid={testId}
      data-joined={active ? "true" : "false"}
      disabled={disabled || pending}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        onToggle();
      }}
      className={`inline-flex h-8 shrink-0 items-center justify-center rounded-full border px-3 text-[11.5px] font-extrabold whitespace-nowrap transition active:scale-95 disabled:opacity-55 ${
        active
          ? "border-blue-600 bg-blue-600 text-white shadow-[0_6px_14px_-8px_rgba(37,99,235,0.95)]"
          : "border-blue-300 bg-white text-blue-700 hover:border-blue-400 hover:bg-blue-50"
      } ${className}`}
    >
      {label}
    </button>
  );
}
