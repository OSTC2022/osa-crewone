"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import type { PlanNavState } from "@/lib/assigned-training-plans";

/** 헤더 아이콘 상태가 바뀌었을 때(읽음 처리·완료 체크 등) 다시 읽으라고 알리는 이벤트 이름 */
export const PLAN_NAV_STATE_EVENT = "crewone:plan-nav-state";

function parseState(value: unknown): PlanNavState | null {
  return value === "lit" || value === "off" ? value : null;
}

/**
 * 헤더의 모든 「오늘의 훈련」 아이콘에 상태를 즉시 반영한다(낙관적 갱신).
 *  · detail: { state: "off" } → 서버 응답을 기다리지 않고 바로 불 OFF (아이콘 클릭 · /my-plan 진입 순간)
 *  · detail 없이 이벤트만 보내면 서버 /api/training-plans/me/state 를 다시 읽는다.
 */
export function emitPlanNavState(state: PlanNavState): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(PLAN_NAV_STATE_EVENT, { detail: { state } }));
}

/**
 * 읽음(확인) 처리 — POST /api/training-plans/me/seen (065)
 *  · keepalive: 화면이 /my-plan 으로 넘어가도 요청이 끊기지 않는다.
 *  · 성공 시 서버가 판정한 아이콘 상태("lit" | "off")를 돌려주고, 실패하면 null.
 */
export async function postPlanSeen(): Promise<PlanNavState | null> {
  try {
    const res = await fetch("/api/training-plans/me/seen", { method: "POST", cache: "no-store", keepalive: true });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; state?: unknown };
    if (data.ok !== true) return null;
    return parseState(data.state) ?? "off";
  } catch {
    return null;
  }
}

/**
 * 상단 헤더 「오늘의 훈련」 아이콘 버튼 — 종(알림) 바로 왼쪽, 아이콘만.
 *  · 활성 배정 훈련이 없는 회원(initialState=null)은 아예 렌더하지 않는다(DOM 0 노출).
 *  · 불 ON(lit): 아직 확인하지 않은 새 변경(신규 배정·코치 수정·다음 주차 공개)이 있거나,
 *                새 날짜가 열렸는데 오늘 아직 확인 전 (065 읽음 방식)
 *                → 아이콘을 크루원 블루(#0057FF)로 꽉 채운 완전 컬러 + 우상단 알림 불(dot, pulse)로 강조
 *  · 불 OFF(off): 이미 확인했고 이후 새 변경 없음 · 오늘 스케줄 미공개(시작 전 · 잠긴 주차)
 *                → 차분한 회색 아이콘
 *  · 누르는 순간 즉시 불 OFF(낙관적) + 읽음 처리 POST → /my-plan 이동.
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
  const router = useRouter();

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
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ state?: unknown } | undefined>).detail;
      if (detail && typeof detail === "object" && "state" in detail) {
        const next = parseState(detail.state);
        if (next) {
          setOverride({ base: initialState, state: next });
          return;
        }
      }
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
  }, [initialState, refresh]);

  // 아이콘 클릭 순간:
  //  1) 모든 헤더 아이콘 불을 즉시 OFF(낙관적 — 서버 응답을 기다리지 않는다)
  //  2) 서버 읽음 처리 POST — 성공하면 서버 판정 상태로 재확정, 실패하면 실제 상태로 복귀
  //  3) 읽음 저장이 끝나면 /my-plan 이동 (레이아웃이 바뀌어 새로 그려지는 헤더도 이미 OFF 상태로 받는다)
  //  · 새 탭/창 열기(Ctrl·⌘·Shift·가운데 클릭)는 브라우저 기본 동작을 그대로 둔다.
  const markSeenOnTap = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
        emitPlanNavState("off");
        void postPlanSeen();
        return;
      }
      e.preventDefault();
      emitPlanNavState("off");
      const saved = postPlanSeen().then((next) => {
        if (next) setOverride({ base: initialState, state: next });
        else void refresh(); // 실패 시 실제 서버 상태로 되돌린다
        return next;
      });
      // 읽음 저장이 아주 느릴 때도 이동이 묶이지 않게 1.2초 상한
      const cap = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1200));
      void Promise.race([saved, cap]).then(() => router.push("/my-plan"));
    },
    [initialState, refresh, router],
  );

  if (!state) return null;
  const lit = state === "lit";
  const label = lit ? "새 맞춤 훈련 스케줄 도착" : "오늘의 훈련";

  return (
    <Link
      href="/my-plan"
      onClick={markSeenOnTap}
      data-testid={testId}
      data-state={state}
      aria-label={label}
      title={label}
      className={`relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
        lit
          ? "border-[#0057FF] bg-[#0057FF] text-white shadow-[0_0_0_3px_rgba(0,87,255,0.18),0_8px_16px_-6px_rgba(0,87,255,0.7)] hover:border-[#0047d6] hover:bg-[#0047d6]"
          : "border-sky-100 bg-white text-slate-500 hover:border-sky-300 hover:bg-sky-50 hover:text-blue-700"
      } ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={lit ? 2.1 : 1.9}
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
          className="pointer-events-none absolute -top-1 -right-1 inline-flex h-3 w-3"
        >
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-amber-400 shadow-[0_0_8px_1px_rgba(245,158,11,0.65)] ring-2 ring-white" />
        </span>
      ) : null}
    </Link>
  );
}
