"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import type { PlanNavState } from "@/lib/assigned-training-plans";

/** 완료 체크 등으로 헤더 아이콘 상태가 바뀌었을 때 다시 읽으라고 알리는 이벤트 이름 */
export const PLAN_NAV_STATE_EVENT = "crewone:plan-nav-state";

function parseState(value: unknown): PlanNavState | null {
  return value === "lit" || value === "off" ? value : null;
}

/**
 * 상단 헤더 「오늘의 훈련」 아이콘 버튼 — 종(알림) 바로 왼쪽, 아이콘만.
 *  · 활성 배정 훈련이 없는 회원(initialState=null)은 아예 렌더하지 않는다(DOM 0 노출).
 *  · 오늘의 훈련 스케줄이 올라와 있고 아직 완료 체크 전 → 파란 불 ON(lit)
 *  · 오늘 완료 체크됐거나 아직 오늘 훈련이 열리지 않았으면 → 불 OFF(off, 기본 테두리)
 *  · 누르면 /my-plan 으로 이동.
 */
export function PlanNavButton({
  initialState,
  testId = "plan-nav-button",
  className = "",
}: {
  initialState: PlanNavState | null;
  testId?: string;
  className?: string;
}) {
  // 서버 props(페이지 이동·새로고침)를 기준값으로 두고, 이벤트·탭 복귀 시에만 경량 API 로 덮어쓴다.
  //  · initialState 가 바뀌면(새 SSR props) 자동으로 그 값이 다시 우선한다.
  const [override, setOverride] = useState<{ base: PlanNavState | null; state: PlanNavState | null } | null>(null);
  const state = override && override.base === initialState ? override.state : initialState;

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/training-plans/me/state", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; state?: PlanNavState | null };
      if (data.ok === true) setOverride({ base: initialState, state: parseState(data.state) });
    } catch {
      // 갱신 실패는 무시 — 다음 페이지 이동에서 서버 상태로 다시 맞춰진다
    }
  }, [initialState]);

  useEffect(() => {
    const onChanged = () => {
      void refresh();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener(PLAN_NAV_STATE_EVENT, onChanged);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(PLAN_NAV_STATE_EVENT, onChanged);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  if (!state) return null;
  const lit = state === "lit";

  return (
    <Link
      href="/my-plan"
      data-testid={testId}
      data-state={state}
      aria-label="오늘의 훈련"
      title="오늘의 훈련"
      className={`relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
        lit
          ? "border-blue-400 bg-blue-50 text-blue-600 shadow-[0_0_0_3px_rgba(59,130,246,0.13),0_6px_14px_-8px_rgba(37,99,235,0.7)] hover:bg-blue-100"
          : "border-sky-100 bg-white text-slate-500 hover:border-sky-300 hover:bg-sky-50 hover:text-blue-700"
      } ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        className="h-[18px] w-[18px]"
        aria-hidden="true"
      >
        <rect x="5.5" y="4.4" width="13" height="16" rx="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M9.4 4.4v-.7A1.3 1.3 0 0 1 10.7 2.4h2.6a1.3 1.3 0 0 1 1.3 1.3v.7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="m9.2 12.9 2 2 3.6-3.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {lit ? (
        <span
          data-testid={`${testId}-dot`}
          aria-hidden="true"
          className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-blue-500 shadow-[0_0_8px_2px_rgba(37,99,235,0.55)] ring-2 ring-white"
        />
      ) : null}
    </Link>
  );
}
