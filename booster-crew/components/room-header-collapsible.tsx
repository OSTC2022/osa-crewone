"use client";

import { useId, useState, type ReactNode } from "react";

import { CrewEmblem } from "@/components/crew-emblem";
import { useI18n } from "@/components/i18n/locale-provider";

export type RoomHeaderSummaryRun = {
  /** "D-2" · "D-DAY" */
  ddayLabel: string;
  /** "월 01/04" */
  dateLabel: string;
};

/**
 * 크루방 상단 크루 카드 — 기본 접힘(컴팩트 요약 바) + 펼치기
 *
 *  · 접힌 상태(기본): 한 줄 요약 바 — 크루 엠블럼 · 크루명 · 크루원 수 · 다음 정기런 D-day · [펼치기 ⌄]
 *      → 그 아래 「🏅 크루방 월간 랭킹」이 첫 화면 위로 바로 올라와 한눈에 보인다
 *  · 바(또는 펼치기 ⌄)를 누르면 기존 전체 크루 카드(배경·소개·지표 3칸·마일리지 게이지·카드 슬라이드)가
 *      grid-rows 0fr → 1fr 전환으로 부드럽게 열리고, 같은 바가 [접기 ⌃]로 바뀐다
 *  · 접힌 동안 전체 카드는 inert · aria-hidden — 키보드·스크린리더·클릭이 숨은 카드에 닿지 않는다
 *  · defaultExpanded: QA 미리보기(/preview/room-swipe)처럼 처음부터 펼쳐 보여야 하는 경우만 true
 */
export function RoomHeaderCollapsible({
  defaultExpanded = false,
  crewName,
  crewColor,
  avatarUrl,
  emblemVisualId,
  memberCount,
  showMemberCount,
  nextRun,
  children,
}: {
  defaultExpanded?: boolean;
  crewName: string;
  crewColor: string;
  avatarUrl?: string | null;
  emblemVisualId?: string | null;
  memberCount: number;
  /** 크루 설정에서 '크루원 수' 공개를 끈 경우 false */
  showMemberCount: boolean;
  nextRun: RoomHeaderSummaryRun | null;
  /** 전체 크루 카드 (RoomUnifiedHeader 의 큰 카드 본문) */
  children: ReactNode;
}) {
  const { m } = useI18n();
  const rh = m.roomHeader;
  const [open, setOpen] = useState(defaultExpanded);
  const panelId = useId();

  return (
    <section data-testid="room-header-collapsible" data-expanded={open ? "true" : "false"}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? rh.collapseAriaFold : rh.collapseAriaExpand}
        data-testid="room-header-toggle"
        className="flex w-full items-center gap-2.5 rounded-2xl border border-sky-100 bg-white/95 px-3 py-2.5 text-left shadow-[0_10px_24px_-20px_rgba(37,99,235,0.55)] transition hover:border-sky-200 active:scale-[0.995]"
      >
        <CrewEmblem
          name={crewName}
          color={crewColor}
          avatarUrl={avatarUrl ?? null}
          visualId={emblemVisualId ?? null}
          size={38}
        />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[14px] leading-tight font-extrabold tracking-tight text-slate-900">
              {crewName}
            </span>
            {showMemberCount ? (
              <span className="shrink-0 text-[11px] leading-none font-bold whitespace-nowrap text-slate-500 tabular-nums">
                {memberCount} {rh.memberCountUnit}
              </span>
            ) : null}
          </span>
          <span className="mt-1 flex min-w-0 items-center gap-1.5 text-[11px] leading-none font-semibold text-slate-500">
            {nextRun ? (
              <>
                <span className="shrink-0 rounded-full bg-blue-600 px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold text-white tabular-nums">
                  {nextRun.ddayLabel}
                </span>
                <span className="truncate">
                  {rh.nextRegularRun} · {nextRun.dateLabel}
                </span>
              </>
            ) : (
              <span className="truncate">{rh.noRegularRun}</span>
            )}
          </span>
        </span>
        <span
          data-testid="room-header-toggle-label"
          className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 text-[11px] leading-none font-extrabold whitespace-nowrap text-blue-700"
        >
          {open ? rh.collapseFold : rh.collapseExpand}
          <span aria-hidden="true">{open ? "⌃" : "⌄"}</span>
        </span>
      </button>

      <div
        id={panelId}
        data-testid="room-header-full"
        aria-hidden={open ? undefined : true}
        className={`grid transition-[grid-template-rows] duration-300 ease-out ${
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="min-h-0 overflow-hidden" inert={open ? undefined : true}>
          <div className="pt-2">{children}</div>
        </div>
      </div>
    </section>
  );
}
