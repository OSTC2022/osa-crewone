"use client";

import Link from "next/link";
import { useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { CreateCrewForm } from "@/components/create-crew-form";
import { CrewDirectory } from "@/components/crew-directory";
import { MyJoinApplications } from "@/components/my-join-applications";
import type { CrewDirectoryData } from "@/lib/crew-directory";
import type { MyJoinApplicationItem } from "@/lib/join-requests";
import { formatMessage } from "@/lib/i18n/messages";

export function CrewlessHome({
  memberName,
  memberStatus,
  pendingCrewName,
  applications,
  directory,
}: {
  memberName: string;
  memberStatus: "pending" | "approved" | "rejected";
  pendingCrewName: string | null;
  applications: MyJoinApplicationItem[];
  directory: CrewDirectoryData;
}) {
  const { m } = useI18n();
  const hm = m.home;
  const [showCreate, setShowCreate] = useState(false);
  const hasCrewPending = memberStatus !== "approved";

  return (
    <div className="space-y-5">
      {/* 무소속 / 승인 대기 상단 카드 */}
      <section
        data-testid="crewless-home-card"
        className="panel relative overflow-hidden p-5 sm:p-6"
      >
        <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-blue-100/70 blur-3xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-700">
              {hasCrewPending ? hm.clPendingBadge : hm.clSoloBadge}
            </span>
            <h1 className="mt-2.5 text-[22px] leading-snug font-extrabold tracking-tight text-slate-900 sm:text-[26px]">
              {hasCrewPending
                ? memberStatus === "pending"
                  ? formatMessage(hm.clWaitingTitle, { crew: pendingCrewName ?? hm.crewFallback })
                  : hm.clRejectedTitle
                : formatMessage(hm.clSoloTitle, { name: memberName })}
            </h1>
            <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-slate-500">
              {hasCrewPending ? hm.clPendingBody : hm.clSoloBody}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Link href="/lounge?tab=crews" className="btn-ghost !py-2.5 !text-[12.5px]">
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
        </div>
      </section>

      {showCreate ? (
        <section className="panel p-4 sm:p-5" data-testid="create-crew-box">
          <h2 className="text-[14.5px] font-extrabold text-slate-900">{hm.clCreateTitle}</h2>
          <p className="mt-1 text-[12px] text-slate-500">
            {hm.clCreateBody}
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
