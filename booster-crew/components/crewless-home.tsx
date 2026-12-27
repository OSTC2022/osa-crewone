"use client";

import Link from "next/link";
import { useState } from "react";

import { AssignedPlanTodayCard } from "@/components/assigned-plan-today-card";
import { CreateCrewForm } from "@/components/create-crew-form";
import { CrewDirectory } from "@/components/crew-directory";
import { MyJoinApplications } from "@/components/my-join-applications";
import type { TodayPlanCardModel } from "@/lib/assigned-training-plans";
import type { CrewDirectoryData } from "@/lib/crew-directory";
import type { MyJoinApplicationItem } from "@/lib/join-requests";

export function CrewlessHome({
  memberName,
  memberStatus,
  pendingCrewName,
  applications,
  directory,
  todayPlanCard = null,
}: {
  memberName: string;
  memberStatus: "pending" | "approved" | "rejected";
  pendingCrewName: string | null;
  applications: MyJoinApplicationItem[];
  directory: CrewDirectoryData;
  /** 회원 배정 맞춤 훈련 — 활성 · 비만료 플랜이 있을 때만 전달(없으면 DOM 0 노출) */
  todayPlanCard?: TodayPlanCardModel | null;
}) {
  const [showCreate, setShowCreate] = useState(false);
  const hasCrewPending = memberStatus !== "approved";

  return (
    <div className="space-y-5">
      {todayPlanCard ? <AssignedPlanTodayCard model={todayPlanCard} variant="home" /> : null}

      {/* 무소속 / 승인 대기 상단 카드 */}
      <section
        data-testid="crewless-home-card"
        className="panel relative overflow-hidden p-5 sm:p-6"
      >
        <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-blue-100/70 blur-3xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-700">
              {hasCrewPending ? "⏳ 가입 승인 대기 중" : "🏃 무소속 러너"}
            </span>
            <h1 className="mt-2.5 text-[22px] leading-snug font-extrabold tracking-tight text-slate-900 sm:text-[26px]">
              {hasCrewPending
                ? memberStatus === "pending"
                  ? `${pendingCrewName ?? "크루"} 가입 승인을 기다리고 있어요`
                  : "이번 크루 가입이 거절되었어요"
                : `${memberName} 님, 아직 소속 크루가 없어요`}
            </h1>
            <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-slate-500">
              {hasCrewPending
                ? "크루장·운영진이 승인하면 크루방·주간 훈련표·대회 일정을 바로 이용할 수 있어요. 그동안 광장에서 다른 크루도 구경해 보세요."
                : "크루 코드 없이도 괜찮아요. 광장에서 전국 크루를 검색해 가입 신청하거나, 새 크루를 직접 개설해 함께 달려 보세요."}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Link href="/lounge?tab=crews" className="btn-ghost !py-2.5 !text-[12.5px]">
              🏟️ 광장에서 크루 탐색
            </Link>
            <button
              type="button"
              data-testid="open-create-crew"
              disabled={hasCrewPending}
              aria-expanded={showCreate}
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center justify-center rounded-xl px-3.5 py-2.5 text-[13px] font-semibold text-blue-600 transition hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50"
            >
              + 크루 생성
            </button>
          </div>
        </div>
      </section>

      {showCreate ? (
        <section className="panel p-4 sm:p-5" data-testid="create-crew-box">
          <h2 className="text-[14.5px] font-extrabold text-slate-900">✨ 새 크루 개설</h2>
          <p className="mt-1 text-[12px] text-slate-500">
            크루를 만들면 내가 크루장이 되고, 크루 코드가 자동으로 발급됩니다. 원하는 영문·숫자 6~8자 코드를 직접 정할 수도 있어요
            (비우면 자동 발급). 소개·지역은 개설 후 크루 관리에서 채울 수 있어요.
          </p>
          <div className="mt-3">
            <CreateCrewForm />
          </div>
        </section>
      ) : null}

      <MyJoinApplications
        items={applications}
        canApply={memberStatus === "approved"}
        showApplyForm={!hasCrewPending}
      />

      <CrewDirectory
        data={directory}
        viewer={{ loggedIn: true, myCrewId: null, memberStatus }}
      />
    </div>
  );
}
