"use client";

import Link from "next/link";

import { useI18n } from "@/components/i18n/locale-provider";
import { MyJoinApplications } from "@/components/my-join-applications";
import { CREW_CARD_MIN_HEIGHT_CLASS } from "@/lib/crew-card-custom";
import { formatMessage } from "@/lib/i18n/messages";
import type { MyJoinApplicationItem } from "@/lib/join-requests";

/**
 * 무소속·승인 대기 회원의 첫 화면 두 번째 카드 — 「MY CREW CARD」 빈 상태.
 *  · /home 상단 카드 캐러셀에서 MY CARD 를 옆으로 넘기면 나오는 카드 (기존 MY CREW 카드와 같은 카드 규격·높이)
 *  · 상단: MY CREW CARD 라벨 + 무소속 러너(승인 대기) 배지
 *  · 가운데: "아직 소속 크루가 없어요" 안내 + [🏟️ 광장에서 크루 탐색](/lounge?tab=crews) + [+ 크루 생성](/crew?create=1)
 *  · 아래(구분선 아래): 📮 내 가입 신청 현황 — 가입 신청 목록·취소 + 크루 코드 입력·[가입 신청] (MyJoinApplications embedded)
 *  · 가입 승인을 기다리는 회원에게는 대기 문구를 보여 주고 크루 생성 링크·코드 입력 폼은 숨긴다
 */
export function CrewlessCrewCard({
  memberStatus,
  pendingCrewName,
  applications,
}: {
  memberStatus: "pending" | "approved" | "rejected";
  pendingCrewName: string | null;
  applications: MyJoinApplicationItem[];
}) {
  const { m } = useI18n();
  const hm = m.home;
  const hasCrewPending = memberStatus !== "approved";
  const title = hasCrewPending
    ? memberStatus === "pending"
      ? formatMessage(hm.clWaitingTitle, { crew: pendingCrewName ?? hm.crewFallback })
      : hm.clRejectedTitle
    : hm.clCrewCardEmptyTitle;

  return (
    <article
      data-testid="home-my-crew-card-empty"
      className="crew-card crew-card--default relative flex w-full flex-1 flex-col overflow-hidden !p-0"
    >
      <span
        className="absolute inset-x-0 top-0 z-10 h-1.5"
        style={{ background: "linear-gradient(90deg, #93c5fd, #2563eb)" }}
        aria-hidden="true"
      />
      <div className={`relative flex flex-1 flex-col p-5 sm:p-6 ${CREW_CARD_MIN_HEIGHT_CLASS}`}>
        {/* MY CARD·MY CREW 카드와 같은 상단 라벨 줄(MY CARD 는 별표 자리만큼 왼쪽 여백) */}
        <div
          className="flex min-h-[30px] items-center justify-between gap-2"
          data-testid="home-my-crew-empty-action-row"
        >
          <div
            className="text-[10.5px] font-extrabold tracking-[0.2em] text-blue-600"
            data-testid="home-my-crew-empty-label"
          >
            {hm.clCrewCardLabel}
          </div>
          <span
            data-testid="crewless-empty-status-badge"
            className={`inline-flex shrink-0 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
              hasCrewPending ? "bg-amber-50 text-amber-700" : "bg-blue-50 text-blue-700"
            }`}
          >
            {hasCrewPending ? hm.clPendingBadge : hm.clSoloBadge}
          </span>
        </div>

        <div
          className="flex flex-1 flex-col items-center justify-center py-6 text-center"
          data-testid="home-my-crew-empty"
        >
          <div
            className="flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-[30px] leading-none"
            aria-hidden="true"
          >
            🏃
          </div>
          <h2 className="mt-4 text-[20px] leading-snug font-extrabold tracking-tight text-slate-900 sm:text-[22px]">
            {title}
          </h2>
          <p className="mt-2 max-w-[300px] text-[12.5px] leading-relaxed text-slate-500">
            {hasCrewPending ? hm.clPendingBody : hm.clCrewCardEmptyBody}
          </p>
          <div className="mt-5 flex w-full flex-col items-center gap-2">
            <Link
              href="/lounge?tab=crews"
              data-testid="crewless-empty-browse"
              className="btn-primary w-full max-w-[260px] !py-2.5 !text-[13px]"
            >
              {hm.clBrowse}
            </Link>
            {!hasCrewPending ? (
              <Link
                href="/crew?create=1"
                data-testid="crewless-empty-create"
                className="inline-flex items-center justify-center rounded-xl px-3 py-1.5 text-[12.5px] font-semibold text-blue-600 transition hover:bg-blue-50 hover:text-blue-700"
              >
                {hm.clCreate}
              </Link>
            ) : null}
          </div>
        </div>

        {/* 같은 카드 안 구분선 아래 — 📮 내 가입 신청 현황(목록·취소 + 크루 코드 입력·가입 신청) */}
        <MyJoinApplications
          embedded
          items={applications}
          canApply={memberStatus === "approved"}
          showApplyForm={!hasCrewPending}
        />
      </div>
    </article>
  );
}
