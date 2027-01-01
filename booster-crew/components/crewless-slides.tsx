"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";

import { CreateCrewForm } from "@/components/create-crew-form";
import { CrewDirectory } from "@/components/crew-directory";
import { useI18n } from "@/components/i18n/locale-provider";
import { MyJoinApplications } from "@/components/my-join-applications";
import type { CrewDirectoryData } from "@/lib/crew-directory";
import type { MyJoinApplicationItem } from "@/lib/join-requests";
import { formatMessage } from "@/lib/i18n/messages";

/**
 * 무소속 러너 화면 — 좌우 스와이프 2장 슬라이드
 *
 *  · 슬라이드 1 (기본 표시): 「무소속 러너」 카드 + 「📮 내 가입 신청 현황」을 한 장의 카드로 통합
 *      - 상단: 무소속 배지 · "아직 소속 크루가 없어요" · [🏟️ 광장에서 크루 탐색](/lounge?tab=crews) · [+ 크루 생성]
 *      - 하단(구분선 아래): 내 가입 신청 현황 목록 + 크루 코드 입력·[가입 신청] (기존 MyJoinApplications 그대로)
 *  · 슬라이드 2 (옆으로 넘기면): 「지역별 인기 크루」 (기존 CrewDirectory 정렬·검색·지역 필터 그대로)
 *  · 헤더 탭 2개 + 점 인디케이터 2개, snap-x snap-mandatory
 */
export function CrewlessSlides({
  memberName,
  memberStatus,
  pendingCrewName,
  applications,
  directory,
  defaultCreateOpen = false,
}: {
  memberName: string;
  memberStatus: "pending" | "approved" | "rejected";
  pendingCrewName: string | null;
  applications: MyJoinApplicationItem[];
  directory: CrewDirectoryData;
  /** /crew?create=1 — 새 크루 개설 폼을 처음부터 펼친 상태로 보여 준다 */
  defaultCreateOpen?: boolean;
}) {
  const { m } = useI18n();
  const hm = m.home;
  const d = m.loungeDir;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [showCreate, setShowCreate] = useState(defaultCreateOpen);
  const hasCrewPending = memberStatus !== "approved";

  const slides: { id: string; label: string; node: React.ReactNode }[] = [
    {
      id: "runner",
      label: hasCrewPending ? hm.clPendingBadge : hm.clSoloBadge,
      node: (
        <section
          data-testid="crewless-runner-card"
          className="panel relative overflow-hidden p-4 sm:p-6"
        >
          <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-blue-100/70 blur-3xl" />
          <div className="relative">
            <span
              data-testid="crewless-runner-badge"
              className="inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-700"
            >
              {hasCrewPending ? hm.clPendingBadge : hm.clSoloBadge}
            </span>
            <h1
              data-testid="crewless-runner-title"
              className="mt-2.5 text-[21px] leading-snug font-extrabold tracking-tight text-slate-900 sm:text-[26px]"
            >
              {hasCrewPending
                ? memberStatus === "pending"
                  ? formatMessage(hm.clWaitingTitle, { crew: pendingCrewName ?? hm.crewFallback })
                  : hm.clRejectedTitle
                : formatMessage(hm.clSoloTitle, { name: memberName })}
            </h1>
            <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-slate-500">
              {hasCrewPending ? hm.clPendingBody : hm.clSoloBody}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Link
                href="/lounge?tab=crews"
                data-testid="crewless-browse-crews"
                className="btn-primary !py-2.5 !text-[12.5px]"
              >
                {hm.clBrowse}
              </Link>
              <button
                type="button"
                data-testid="open-create-crew"
                disabled={hasCrewPending}
                aria-expanded={showCreate}
                onClick={() => setShowCreate((v) => !v)}
                className="inline-flex items-center justify-center rounded-xl px-3.5 py-2.5 text-[13px] font-semibold text-blue-600 transition hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50"
              >
                {hm.clCreate}
              </button>
            </div>

            {showCreate ? (
              <div
                className="mt-3 rounded-xl border border-sky-100 bg-sky-50/40 p-3.5"
                data-testid="create-crew-box"
              >
                <h2 className="text-[14.5px] font-extrabold text-slate-900">{hm.clCreateTitle}</h2>
                <p className="mt-1 text-[12px] text-slate-500">{hm.clCreateBody}</p>
                <div className="mt-3">
                  <CreateCrewForm />
                </div>
              </div>
            ) : null}
          </div>

          {/* 같은 카드 안 구분선 아래 — 내 가입 신청 현황(목록 + 크루 코드 입력·가입 신청) */}
          <MyJoinApplications
            embedded
            items={applications}
            canApply={memberStatus === "approved"}
            showApplyForm={!hasCrewPending}
          />
        </section>
      ),
    },
    {
      id: "directory",
      label: d.heading,
      node: <CrewDirectory data={directory} viewer={{ loggedIn: true, myCrewId: null, memberStatus }} />,
    },
  ];
  const slideCount = slides.length;

  const onScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const width = el.clientWidth || 1;
    const next = Math.round(el.scrollLeft / width);
    setActive(Math.max(0, Math.min(next, slideCount - 1)));
  }, [slideCount]);

  function goTo(index: number) {
    const el = scrollerRef.current;
    if (!el) return;
    const width = el.clientWidth;
    el.scrollTo({ left: width * index, behavior: "smooth" });
    setActive(index);
  }

  return (
    <div className="relative" data-testid="crewless-slides">
      {/* 헤더 탭 — 슬라이드 2장 전환 */}
      <div
        role="tablist"
        aria-label={hm.clSlidesAria}
        data-testid="crewless-tabs"
        className="mb-2 flex min-w-0 items-center gap-1.5 overflow-hidden"
      >
        {slides.map((s, i) => {
          const on = active === i;
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={on}
              data-testid={`crewless-tab-${i}`}
              onClick={() => goTo(i)}
              className={`inline-flex min-w-0 flex-1 basis-0 items-center justify-center truncate rounded-full border px-3 py-1.5 text-[12px] font-bold transition-colors ${
                on
                  ? "border-blue-500 bg-blue-600 text-white"
                  : "border-sky-100 bg-white text-slate-600 hover:border-sky-300"
              }`}
            >
              <span className="truncate">{s.label}</span>
            </button>
          );
        })}
      </div>

      <section
        ref={scrollerRef}
        onScroll={onScroll}
        data-testid="crewless-slider"
        data-slide-count={slideCount}
        aria-label={hm.clSlidesAria}
        className="-mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {slides.map((s, i) => (
          <div
            key={s.id}
            data-testid={`crewless-slide-${i}`}
            data-slide-id={s.id}
            className="flex w-full min-w-0 shrink-0 snap-center snap-always"
          >
            <div className="min-w-0 flex-1">{s.node}</div>
          </div>
        ))}
      </section>

      {/* 점 인디케이터 2개 */}
      <div className="mt-2.5 flex items-center justify-center gap-1.5" data-testid="crewless-dots">
        {slides.map((s, i) => (
          <button
            key={s.id}
            type="button"
            aria-label={s.label}
            aria-pressed={active === i}
            data-testid={`crewless-dot-${i}`}
            onClick={() => goTo(i)}
            className={`h-2 rounded-full transition-all ${
              active === i ? "w-5 bg-blue-600" : "w-2 bg-slate-300 hover:bg-slate-400"
            }`}
          />
        ))}
      </div>
    </div>
  );
}
