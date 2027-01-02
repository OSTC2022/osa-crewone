"use client";

import type { MouseEvent } from "react";

/**
 * 크루원(CrewOne) — 크루 캘린더 일정 카드 우측 끝 1탭 참여 스위치
 *  · 켜짐(ON):  [ ● 참여 ] — 크루원 블루 트랙 + 은은한 glow(불 들어온 느낌) · 흰 노브는 왼쪽(켜짐 자리) · 흰 글자 "참여"
 *  · 꺼짐(OFF): [  ○ 참여 ] — 회색 트랙 · 흰 노브는 오른쪽(꺼짐 자리) · 회색 글자 "참여"
 *  · 켜짐/꺼짐 모두 글자·패딩·폭이 100% 같다 — 라벨이 길어져 왼쪽 배지와 겹치지 않도록 "참여"(EN "Join") 고정,
 *    상태 차이는 색·glow·노브 위치(이팩트)로만 표현한다
 *  · 스위치 방향 — 왼쪽 = 켜짐(ON · 파랑) · 오른쪽 = 꺼짐(OFF · 회색)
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
  /** 켜짐 라벨 — 꺼짐 라벨과 같은 폭의 "참여" (EN "Join") — 상태는 색·glow·노브 위치로만 표시 */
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
          ? "border-blue-600 bg-blue-600 text-white shadow-[0_0_0_3px_rgba(37,99,235,0.16),0_0_14px_rgba(37,99,235,0.55),0_4px_10px_-4px_rgba(37,99,235,0.9)]"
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
