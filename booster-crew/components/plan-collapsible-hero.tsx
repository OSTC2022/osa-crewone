"use client";

import { useState, type ReactNode } from "react";

/**
 * /my-plan 상단 통합 컴팩트 카드 — 기본은 접힘(핵심 1~2줄), [펼치기] 로 세부 설정·오늘 훈련 열기
 *  · 목표·훈련 강도 · 대회 로드맵 · 오늘의 훈련(첫 훈련 미리보기)을 하나의 카드로 묶는다.
 *  · data-expanded="0|1" 로 접힘/펼침 상태를 노출한다.
 */
export function PlanCollapsibleHero({
  rootTestId,
  lineTestId,
  headline,
  subline,
  expandLabel,
  collapseLabel,
  defaultExpanded = false,
  toggleTestId = "my-plan-hero-toggle",
  children,
}: {
  rootTestId: string;
  lineTestId: string;
  headline: ReactNode;
  subline: ReactNode;
  expandLabel: string;
  collapseLabel: string;
  defaultExpanded?: boolean;
  toggleTestId?: string;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  return (
    <section
      data-testid={rootTestId}
      data-expanded={expanded ? "1" : "0"}
      className="relative overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-r from-sky-50 via-white to-blue-50/60 p-3 shadow-[0_1px_3px_rgba(15,23,42,0.05)]"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p
            data-testid={lineTestId}
            className="text-[12.5px] leading-snug font-extrabold break-keep text-slate-900"
          >
            {headline}
          </p>
          <p
            data-testid="my-plan-hero-subline"
            className="mt-1 text-[11px] leading-snug font-semibold break-keep text-slate-500"
          >
            {subline}
          </p>
        </div>
        <button
          type="button"
          data-testid={toggleTestId}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex h-8 shrink-0 items-center rounded-lg border border-sky-200 bg-white px-2 text-[11px] leading-none font-extrabold text-sky-700 transition hover:bg-sky-50 active:scale-95"
        >
          {expanded ? collapseLabel : expandLabel}
        </button>
      </div>
      {expanded ? (
        <div data-testid="my-plan-hero-expanded" className="mt-3 space-y-3 border-t border-sky-100 pt-3">
          {children}
        </div>
      ) : null}
    </section>
  );
}
