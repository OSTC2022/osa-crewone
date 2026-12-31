"use client";

import Link from "next/link";
import { useState } from "react";

import { CreateCrewForm } from "@/components/create-crew-form";
import { useI18n } from "@/components/i18n/locale-provider";
import { CREW_CODE_MAX, CREW_CODE_MIN } from "@/lib/crew-code";
import { formatMessage } from "@/lib/i18n/messages";

/**
 * /crew — 소속 크루가 0개인 회원이 크루 관리에 들어왔을 때 보여 주는 새 크루 개설 화면.
 *  · 파란 글씨 `+ 크루 생성` 버튼으로 개설 폼을 열고(주소에 ?create=1 이 있으면 처음부터 열림),
 *    폼은 기존 /api/crew/create 를 그대로 호출한다.
 */
export function CrewCreateGate({
  memberName,
  defaultOpen = false,
}: {
  memberName: string;
  defaultOpen?: boolean;
}) {
  const { m } = useI18n();
  const cm = m.crewManage;
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <section className="panel relative overflow-hidden p-5 sm:p-7" data-testid="crew-create-gate">
        <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-blue-100/70 blur-3xl" />
        <div className="relative">
          <span className="inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-700">
            {cm.gateBadge}
          </span>
          <h1 className="mt-2.5 text-[22px] leading-snug font-extrabold tracking-tight text-slate-900 sm:text-[26px]">
            {formatMessage(cm.gateTitle, { name: memberName })}
          </h1>
          <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-slate-500">
            {formatMessage(cm.gateBody, { min: CREW_CODE_MIN, max: CREW_CODE_MAX })}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="crew-gate-open-create"
              aria-expanded={open}
              onClick={() => setOpen(true)}
              className="inline-flex items-center rounded-xl px-3.5 py-2.5 text-[13.5px] font-semibold text-blue-600 transition hover:bg-blue-50 hover:text-blue-700"
            >
              {cm.createCrewCta}
            </button>
            <Link href="/lounge?tab=crews" className="btn-ghost !py-2.5 !text-[12.5px]">
              {cm.gateBrowse}
            </Link>
            <Link href="/home" className="btn-ghost !py-2.5 !text-[12.5px]">
              {cm.goHome}
            </Link>
          </div>
        </div>
      </section>

      {open ? (
        <section className="panel p-4 sm:p-5" data-testid="create-crew-box">
          <h2 className="text-[14.5px] font-extrabold text-slate-900">{cm.newCrewTitle}</h2>
          <p className="mt-1 text-[12px] text-slate-500">
            {cm.newCrewBody}
          </p>
          <div className="mt-3">
            <CreateCrewForm />
          </div>
        </section>
      ) : null}
    </div>
  );
}

/**
 * /crew — 1개 크루에 소속된 일반 크루원(크루장·운영진 아님)이 크루 관리에 들어왔을 때,
 * 권한 안내 아래에 함께 보여 주는 새 크루 개설 패널. 남은 자리(최대 2개)가 있을 때만 렌더링한다.
 */
export function CrewCreatePanel({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { m } = useI18n();
  const cm = m.crewManage;
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="panel p-4 sm:p-5" data-testid="crew-create-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-extrabold text-slate-900">{cm.panelTitle}</h2>
          <p className="mt-0.5 text-[12px] text-slate-500">
            {cm.panelBody}
          </p>
        </div>
        <button
          type="button"
          data-testid="crew-panel-open-create"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="shrink-0 rounded-lg px-2 py-1 text-[13px] font-semibold text-blue-600 transition hover:bg-blue-50 hover:text-blue-700"
        >
          {cm.createCrewCta}
        </button>
      </div>
      {open ? (
        <div className="mt-3 border-t border-sky-100 pt-3">
          <CreateCrewForm />
        </div>
      ) : null}
    </section>
  );
}
