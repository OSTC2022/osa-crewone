"use client";

import Link from "next/link";
import { useState } from "react";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";

import { CrewCard } from "@/components/crew-card";
import { CrewIntroModal, type CrewDirectoryViewer } from "@/components/crew-directory";
import { IconArrowRight } from "@/components/crewone-icons";
import type { CrewDirectoryEntry } from "@/lib/crew-directory";

/** 메인 홈 하단 — 내 크루를 뺀 다른 크루들 카드 그리드 (지역 필터 칩 + 소개 모달) */
export function HomeCrewDirectory({
  entries,
  myCrewId,
  seasonName,
  seasonCrewCount,
  windowDays,
  isCrewAdmin,
  viewer,
}: {
  entries: CrewDirectoryEntry[];
  myCrewId: string;
  seasonName: string | null;
  seasonCrewCount: number;
  windowDays: number;
  isCrewAdmin: boolean;
  viewer?: CrewDirectoryViewer;
}) {
  const { m } = useI18n();
  const hm = m.home;
  const [region, setRegion] = useState<string>("전체");
  const [selected, setSelected] = useState<CrewDirectoryEntry | null>(null);

  const others = entries.filter((e) => e.id !== myCrewId);
  const regions: { name: string; count: number }[] = [];
  for (const e of others) {
    const found = regions.find((r) => r.name === e.region);
    if (found) found.count += 1;
    else regions.push({ name: e.region, count: 1 });
  }
  const filtered = region === "전체" ? others : others.filter((e) => e.region === region);

  if (others.length === 0) {
    return (
      <div className="mt-4 rounded-2xl border border-dashed border-sky-200 bg-white/70 px-5 py-9 text-center">
        <p className="text-[14px] font-bold text-slate-800">{hm.dirEmpty}</p>
        <p className="mt-1 text-[12.5px] text-slate-500">
          {hm.dirEmptyHint}
        </p>
        <Link
          href={isCrewAdmin ? "/crew" : "/lounge?tab=crews"}
          className="mt-4 inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-white px-4 py-2 text-[12.5px] font-bold text-blue-700 transition hover:bg-blue-50"
        >
          {isCrewAdmin ? hm.dirInvite : hm.dirBrowse} <IconArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-4">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={hm.dirRegionAria}>
        {[{ name: "전체", count: others.length }, ...regions].map((r) => {
          const active = region === r.name;
          return (
            <button
              key={r.name}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setRegion(r.name)}
              className={`rounded-full border px-3 py-1.5 text-[12px] font-bold transition-colors ${
                active
                  ? "border-blue-500 bg-blue-600 text-white"
                  : "border-sky-100 bg-white text-slate-600 hover:border-sky-300"
              }`}
            >
              {r.name}
              <span className={`ml-1 text-[10.5px] ${active ? "text-blue-100" : "text-slate-400"}`}>{r.count}</span>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-dashed border-sky-200 bg-white/70 px-5 py-8 text-center text-[13px] text-slate-500">
          {formatMessage(hm.dirRegionEmpty, { region })}
        </div>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((e) => (
            <CrewCard key={e.id} entry={e} windowDays={windowDays} onSelect={setSelected} />
          ))}
        </div>
      )}

      {selected && (
        <CrewIntroModal
          entry={selected}
          seasonName={seasonName}
          seasonCrewCount={seasonCrewCount}
          windowDays={windowDays}
          viewer={viewer}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
