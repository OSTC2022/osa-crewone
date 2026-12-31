"use client";

import Link from "next/link";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import { useMemo, useState } from "react";

import { RaceCertificateModal, type RaceCertificatePrefill } from "@/components/race-certificate-modal";
import { formatKoreanDate, todayKstDateKey } from "@/lib/kst";
import type { LiveRoom, LiveRunner, LiveSplit } from "@/lib/live-tracking";
import {
  buildLiveRoomFinishRecords,
  certEventFromDistanceKm,
  certRankingHref,
  filterFinishRecords,
  mergeFinishRecords,
  type RaceFinishRecord,
} from "@/lib/race-certificate";

/**
 * 대회방(/live/[key]) 「🏅 완주 기록 · 기록증」 섹션
 *
 *  · 공식 기록·기록증 조회 ↗ — 대회방에 저장된 official_results_url (주최사·계측사 기록 조회)
 *  · 완주 기록 리스트 — 라이브 실측 골인 기록(live_runners + live_splits) + 이 대회와 매칭된 공식 기록
 *      검색: 이름 · 크루 · 배번
 *  · 기록이 없으면(예정 대회) 「내 완주 기록 등록 · 기록증 만들기」 CTA — 직접 입력으로 자랑용 기록증 생성
 *  · 🏆 공식랭킹 인증 제출 → /ranking?submit=1 폼 자동 열림(대회명·날짜·종목 미리 채움)
 */
export function LiveFinishRecords({
  room,
  runners,
  splits,
  officialRecords,
  viewer,
}: {
  room: LiveRoom;
  runners: LiveRunner[];
  splits: LiveSplit[];
  officialRecords: RaceFinishRecord[];
  viewer: { memberId: string | null; memberName: string; crewName?: string | null };
}) {
  const { m, locale } = useI18n();
  const lf = m.liveFinish;
  const [query, setQuery] = useState("");
  const [modalPrefill, setModalPrefill] = useState<RaceCertificatePrefill | null>(null);

  const records = useMemo(
    () =>
      mergeFinishRecords(
        buildLiveRoomFinishRecords(room, runners, splits),
        officialRecords,
      ),
    [room, runners, splits, officialRecords],
  );
  const filtered = useMemo(() => filterFinishRecords(records, query), [records, query]);

  const todayKey = todayKstDateKey();
  const isUpcoming = room.race_date >= todayKey;
  const preset = certEventFromDistanceKm(room.distance_km);
  const asciiName = /^[\x20-\x7E]+$/.test(viewer.memberName.trim()) ? viewer.memberName.trim() : "";
  const asciiCrew = viewer.crewName && /^[\x20-\x7E]+$/.test(viewer.crewName.trim()) ? viewer.crewName.trim() : "";

  const rankingHref = certRankingHref({
    eventId: preset?.id ?? "",
    raceName: room.title,
    dateKey: room.race_date,
  });

  function makePrefill(record?: RaceFinishRecord): RaceCertificatePrefill {
    return {
      raceName: room.title,
      dateKey: room.race_date,
      eventId: preset?.id ?? "custom",
      eventKm: room.distance_km,
      finishTime: record?.timeLabel ?? "",
      runnerName: record?.name ?? asciiName,
      bibNumber: record?.bibNumber ?? "",
      crewName: record?.crewName ?? asciiCrew,
      courseGpx: room.course_gpx_json,
      contextLabel: `${room.title} · ${formatKoreanDate(room.race_date, locale)}`,
    };
  }

  function openCert(record?: RaceFinishRecord) {
    setModalPrefill(makePrefill(record));
  }

  return (
    <section
      id="finish-records"
      data-testid="live-cert-section"
      className="panel scroll-mt-20 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-50 px-3.5 py-3 sm:px-5">
        <h2 className="text-[14.5px] font-extrabold text-slate-900">{lf.sectionTitle}</h2>
        <span className="text-[10.5px] font-bold text-slate-400">{lf.sectionSub}</span>
      </div>

      <div className="space-y-2.5 p-3.5 sm:p-5">
        {/* 공식 기록 조회 바로가기 + 공식랭킹 인증 제출 */}
        <div className="grid gap-1.5 sm:grid-cols-2">
          {room.official_results_url ? (
            <a
              href={room.official_results_url}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="live-cert-official-link"
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-sky-200 bg-white px-3 py-2 text-[12px] font-extrabold text-blue-700 shadow-sm transition-colors hover:border-blue-300 hover:bg-blue-50"
            >
              {lf.officialLookup}
            </a>
          ) : null}
          <Link
            href={rankingHref}
            data-testid="live-cert-ranking-link"
            className={`inline-flex items-center justify-center gap-1 rounded-xl border border-sky-200 bg-white px-3 py-2 text-[12px] font-extrabold text-blue-700 shadow-sm transition-colors hover:border-blue-300 hover:bg-blue-50 ${
              room.official_results_url ? "" : "sm:col-span-2"
            }`}
          >
            {lf.rankingSubmit}
          </Link>
        </div>

        {/* 완주 기록 리스트 또는 예정 대회 안내 */}
        {records.length > 0 ? (
          <div className="space-y-2" data-testid="live-cert-records">
            <div className="relative" data-testid="live-cert-search-box">
              <span
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[12px] text-slate-400"
                aria-hidden="true"
              >
                🔍
              </span>
              <input
                type="text"
                role="searchbox"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                spellCheck={false}
                data-testid="live-cert-search"
                aria-label={lf.searchAria}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={lf.searchPh}
                className="field !h-10 w-full !rounded-xl !pr-9 !pl-9 !text-[12.5px] font-semibold"
              />
              {query ? (
                <button
                  type="button"
                  data-testid="live-cert-search-clear"
                  aria-label={lf.clearSearch}
                  onClick={() => setQuery("")}
                  className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-sky-100 bg-white text-[11px] font-bold text-slate-500 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                >
                  ✕
                </button>
              ) : null}
            </div>

            {filtered.length === 0 ? (
              <p
                data-testid="live-cert-search-empty"
                className="rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-4 py-5 text-center text-[12px] font-bold text-slate-500"
              >
                {formatMessage(lf.noMatch, { query: query.trim() })}
              </p>
            ) : (
              <ul className="divide-y divide-sky-50 overflow-hidden rounded-xl border border-sky-100" data-testid="live-cert-list">
                {filtered.map((rec, i) => (
                  <li
                    key={rec.id}
                    data-testid={`live-cert-record-${i}`}
                    data-source={rec.source}
                    className="flex items-center gap-2.5 bg-white px-3 py-2.5"
                  >
                    <span
                      className={`inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[9.5px] font-extrabold ${
                        rec.source === "live"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-blue-50 text-blue-700"
                      }`}
                    >
                      {rec.source === "live" ? lf.sourceLive : lf.sourceOfficial}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-1.5 text-[12.5px] font-extrabold text-slate-800">
                        <span className="truncate">{rec.name}</span>
                        {rec.bibNumber ? (
                          <span className="text-[10.5px] font-bold text-slate-400">#{rec.bibNumber}</span>
                        ) : null}
                      </div>
                      <div className="truncate text-[10.5px] font-semibold text-slate-500">
                        {[rec.crewName, rec.paceLabel].filter(Boolean).join(" · ") || lf.finishedFallback}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[14.5px] leading-none font-extrabold tracking-tight text-blue-600">
                      {rec.timeLabel}
                    </span>
                    <button
                      type="button"
                      data-testid={`live-cert-record-card-${i}`}
                      onClick={() => openCert(rec)}
                      className="shrink-0 rounded-lg border border-sky-200 bg-white px-2 py-1.5 text-[10.5px] font-extrabold whitespace-nowrap text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-50"
                    >
                      {lf.certBtn}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div
            data-testid="live-cert-empty"
            className="flex flex-col items-center gap-1.5 rounded-xl border border-dashed border-sky-200 bg-sky-50/50 px-4 py-5 text-center"
          >
            <div className="text-[22px]" aria-hidden="true">
              🏅
            </div>
            <div className="text-[13px] font-extrabold text-slate-800">
              {isUpcoming ? lf.emptyUpcoming : lf.emptyNone}
            </div>
            <p className="text-[11.5px] leading-relaxed text-slate-500">
              {isUpcoming ? (
                <>
                  {formatMessage(lf.upcomingBody, { date: formatKoreanDate(room.race_date, locale) })}
                  <br />
                </>
              ) : null}
              {lf.manualBody}
            </p>
          </div>
        )}

        {/* 내 완주 기록 등록 · 기록증 만들기 CTA */}
        <button
          type="button"
          data-testid="live-cert-open"
          onClick={() => openCert()}
          className="btn-primary w-full !py-2.5 !text-[12.5px]"
        >
          {lf.openCta}
        </button>

        <p className="text-center text-[10.5px] leading-relaxed text-slate-400">
          {lf.certNote}
        </p>
      </div>

      {modalPrefill ? (
        <RaceCertificateModal
          key={`${modalPrefill.raceName ?? ""}-${modalPrefill.finishTime ?? ""}-${modalPrefill.runnerName ?? ""}`}
          open
          onClose={() => setModalPrefill(null)}
          prefill={modalPrefill}
        />
      ) : null}
    </section>
  );
}
