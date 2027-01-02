"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** 랭킹 보드 실시간 갱신 기본 주기 — 180초 (Egress·Log 절감, 탭이 보일 때만 router.refresh) */
export const AUTO_REFRESH_DEFAULT_MS = 180_000;

/** 랭킹 보드 실시간 갱신 — 180초마다 서버 컴포넌트를 새로 읽는다. (탭이 숨겨져 있으면 건너뛴다) */
export function AutoRefresh({ intervalMs = AUTO_REFRESH_DEFAULT_MS }: { intervalMs?: number }) {
  const router = useRouter();

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, intervalMs]);

  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600">
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-live-pulse rounded-full bg-emerald-500" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
      </span>
      LIVE · 실시간 랭킹
    </span>
  );
}
