"use client";

import type { MouseEvent } from "react";

/**
 * 크루원(CrewOne) — 크루 캘린더 일정 카드 우측 끝 1탭 참여 스위치
 *  · 켜짐(참여중): [ ●  ✓ 참여중 ] — 크루원 블루 트랙 · 흰 노브는 왼쪽(켜짐 자리)
 *  · 꺼짐(미참여): [  ○  참여 ]   — 회색 트랙 · 흰 노브는 오른쪽(꺼짐 자리)
 *  · 스위치 방향 — 왼쪽 = 켜짐(ON · 참여중, 파랑) · 오른쪽 = 꺼짐(OFF · 미참여/취소, 회색)
 *  · 한 번 누르면 참여, 한 번 더 누르면 취소 (role="switch" · aria-checked)
 */
export function RsvpSwitchToggle({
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
  /** 꺼짐 라벨 — "참여" */
  joinLabel: string;
  /** 켜짐 라벨 — "✓ 참여중" */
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
      role="switch"
      aria-checked={active}
      aria-label={active ? ariaLabelCancel ?? joinedLabel : ariaLabelJoin ?? joinLabel}
      data-testid={testId}
      data-joined={active ? "true" : "false"}
      data-signed-up={active ? "true" : "false"}
      data-knob-side={active ? "left" : "right"}
      disabled={disabled || pending}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        onToggle();
      }}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border pr-2.5 pl-1 text-[11.5px] font-extrabold whitespace-nowrap transition active:scale-95 disabled:opacity-55 ${
        active
          ? "border-blue-600 bg-blue-600 text-white shadow-[0_6px_14px_-8px_rgba(37,99,235,0.95)]"
          : "border-slate-300 bg-white text-slate-600 hover:border-slate-400 hover:bg-slate-50"
      } ${className}`}
    >
      <span
        aria-hidden
        className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors duration-200 ${
          active ? "bg-white/35" : "bg-slate-300"
        }`}
      >
        {/* 왼쪽 = 켜짐(ON) · 오른쪽 = 꺼짐(OFF) — 노브가 켜지면 왼쪽, 꺼지면 오른쪽에 선다 */}
        <span
          className={`absolute top-[2px] left-[2px] h-[14px] w-[14px] rounded-full bg-white transition-transform duration-200 ${
            active ? "translate-x-0 shadow-sm" : "translate-x-[14px] shadow-sm"
          }`}
        />
      </span>
      <span className="leading-none">{label}</span>
    </button>
  );
}
