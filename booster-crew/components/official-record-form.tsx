"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { CrewModal } from "@/components/crew-modal";
import { formatMessage } from "@/lib/i18n/messages";
import { ImageUploader } from "@/components/image-uploader";
import { OFFICIAL_DISTANCES, type OfficialDistanceId } from "@/lib/official-records";

type Props = {
  loggedIn: boolean;
  canRegister: boolean;
  blockReason: string | null;
  crewName: string | null;
  /** 현재 보고 있는 종목 탭을 기본 선택값으로 */
  defaultDistance?: OfficialDistanceId;
  /** 마이 카드(/account)에 등록된 종목별 PB 기록 — [마이 카드 불러오기] 버튼으로 즉시 채움 */
  myCardPb?: Partial<Record<OfficialDistanceId, string | null>>;
  /** 이미 공식 랭킹에 등록한 활성 기록 수 — 팝업 헤더 안내에 표시 */
  recordCount?: number;
  /** 완주 기록증 → 공식랭킹 인증 1탭 연결: 폼을 바로 열고 */
  autoOpen?: boolean;
  /** 미리 채워 둘 값 (대회명·기록 시간·날짜) */
  prefill?: { time?: string; raceName?: string; raceDate?: string } | null;
  /** 비로그인 안내의 로그인 링크 next (프리필 유지) */
  loginNext?: string;
};

/** 공식기록 개인 랭킹 등록 — 상단 [+ 기록 등록] 버튼(crewone:open-official-record)으로 여는 팝업 모달 */
export function OfficialRecordForm({
  loggedIn,
  canRegister,
  blockReason,
  crewName,
  defaultDistance = "full",
  myCardPb,
  recordCount = 0,
  autoOpen = false,
  prefill,
  loginNext,
}: Props) {
  const router = useRouter();
  const { m } = useI18n();
  const or = m.officialRecord;
  const [distance, setDistance] = useState<OfficialDistanceId>(defaultDistance);
  // 기본은 항상 닫힘 — 상단 제목 옆 [+ 기록 등록] 버튼(crewone:open-official-record 이벤트)을 눌렀을 때만 팝업으로 열린다
  // ?submit=1 로 넘어오면(완주 기록증 → 공식랭킹 인증) 처음부터 열린 상태
  const [formOpen, setFormOpen] = useState(Boolean(autoOpen));
  const [time, setTime] = useState(prefill?.time ?? "");
  const [raceName, setRaceName] = useState(prefill?.raceName ?? "");
  const [raceDate, setRaceDate] = useState(prefill?.raceDate ?? "");
  const [proofUrl, setProofUrl] = useState("");
  const [proofImages, setProofImages] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    const open = () => {
      setFormOpen(true);
      setMessage(null);
    };
    window.addEventListener("crewone:open-official-record", open);
    return () => window.removeEventListener("crewone:open-official-record", open);
  }, []);

  const timePlaceholder = distance === "full" || distance === "half" ? or.timePlaceholderLong : or.timePlaceholderShort;
  const distanceMeta = OFFICIAL_DISTANCES.find((d) => d.id === distance) ?? OFFICIAL_DISTANCES[0];

  function loadFromMyCard() {
    const pb = (myCardPb?.[distance] ?? "").trim();
    if (!pb) {
      setMessage({
        type: "err",
        text: or.errNoPb,
      });
      return;
    }
    setTime(pb);
    setMessage({
      type: "ok",
      text: formatMessage(or.pbLoaded, { event: distanceMeta.label, pb }),
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!proofUrl.trim() && proofImages.length === 0) {
      setMessage({ type: "err", text: or.errProof });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/official-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          distance,
          time,
          raceName,
          raceDate: raceDate || null,
          proofUrl: proofUrl || null,
          proofImageUrl: proofImages[0] ?? null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || json.ok !== true) {
        throw new Error(json.error ?? or.errSubmit);
      }
      setMessage({ type: "ok", text: or.okSubmit });
      setTime("");
      setRaceName("");
      setRaceDate("");
      setProofUrl("");
      setProofImages([]);
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : or.errGeneric });
    } finally {
      setBusy(false);
    }
  }

  return (
    <CrewModal
      open={formOpen}
      onOpenChange={(open) => {
        if (!open && busy) return;
        setFormOpen(open);
      }}
      title={or.modalTitle}
      description={or.modalDesc}
      maxWidthClass="max-w-lg"
      footer={
        <button
          type="button"
          data-testid="official-record-close-btn"
          className="btn-ghost !px-3.5 !py-2 !text-[12px]"
          disabled={busy}
          onClick={() => setFormOpen(false)}
        >
          {or.close}
        </button>
      }
    >
      <div data-testid="official-record-modal" className="space-y-2.5">
        {/* 안내·유의사항 — 바깥 화면에 줄줄이 나열하지 않고 팝업 안 상단에 간결하게 */}
        <div
          className="rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2.5 text-[11.5px] leading-relaxed text-blue-900"
          data-testid="official-record-guide"
        >
          <p className="font-extrabold">{or.guideTitle}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 font-semibold">
            <li>{or.guide1}</li>
            <li>{or.guide2}</li>
            <li>{or.guide3}</li>
            <li>{or.guide4}</li>
            <li>{or.guide5}</li>
          </ul>
        </div>

        {!loggedIn ? (
          <div data-testid="official-record-blocked" className="space-y-2">
            <p className="text-[12.5px] leading-relaxed text-slate-600">
              {or.loginBefore}
              <b className="text-slate-800">{or.loginStrong}</b>
              {or.loginAfter}
            </p>
            <Link href={loginNext ?? "/login?next=/ranking"} className="btn-primary inline-flex !px-4 !py-2 !text-[12.5px]">
              {or.loginCta}
            </Link>
          </div>
        ) : !canRegister ? (
          <div data-testid="official-record-blocked" className="space-y-2">
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-semibold leading-relaxed text-amber-800">
              {or.crewOnly}
              {blockReason ? <span className="mt-0.5 block font-normal text-amber-700">{blockReason}</span> : null}
            </p>
            <div className="flex flex-wrap gap-2">
              <Link href="/lounge?tab=crews" className="btn-ghost !px-3.5 !py-2 !text-[12px]">
                {or.browseCrews}
              </Link>
              <Link href="/home" className="btn-ghost !px-3.5 !py-2 !text-[12px]">
                {or.goHome}
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              {crewName ? (
                <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700">
                  {formatMessage(or.asMember, { crew: crewName })}
                </span>
              ) : (
                <span />
              )}
              {recordCount > 0 ? (
                <span className="text-[11px] font-bold text-slate-500">{formatMessage(or.myCount, { count: recordCount })}</span>
              ) : null}
            </div>
            <form onSubmit={submit} className="grid gap-2.5 sm:grid-cols-2" data-testid="official-record-form">
              <label className="block text-[11.5px] font-bold text-slate-600">
                {or.fieldEvent}
                <select
                  value={distance}
                  onChange={(e) => setDistance(e.target.value as OfficialDistanceId)}
                  data-testid="official-record-distance"
                  className="field mt-1 !py-2"
                >
                  {OFFICIAL_DISTANCES.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label} ({d.name})
                    </option>
                  ))}
                </select>
              </label>
              <div className="block text-[11.5px] font-bold text-slate-600">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="official-record-time" className="block">
                    {or.fieldTime}
                  </label>
                  <button
                    type="button"
                    data-testid="official-record-load-pb"
                    onClick={loadFromMyCard}
                    className="rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 text-[10.5px] font-extrabold text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-50"
                  >
                    {or.loadPb}
                  </button>
                </div>
                <input
                  id="official-record-time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  placeholder={timePlaceholder}
                  inputMode="numeric"
                  data-testid="official-record-time"
                  className="field mt-1 !py-2 font-mono"
                />
              </div>
              <label className="block text-[11.5px] font-bold text-slate-600 sm:col-span-2">
                {or.fieldRaceName}
                <input
                  value={raceName}
                  onChange={(e) => setRaceName(e.target.value)}
                  placeholder={or.racePlaceholder}
                  data-testid="official-record-race"
                  className="field mt-1 !py-2"
                />
              </label>
              <label className="block text-[11.5px] font-bold text-slate-600">
                {or.fieldRaceDate}
                <input
                  type="date"
                  value={raceDate}
                  onChange={(e) => setRaceDate(e.target.value)}
                  data-testid="official-record-date"
                  className="field mt-1 !py-2"
                />
              </label>
              <label className="block text-[11.5px] font-bold text-slate-600">
                {or.fieldProofUrl}
                <input
                  value={proofUrl}
                  onChange={(e) => setProofUrl(e.target.value)}
                  placeholder={or.proofUrlPh}
                  data-testid="official-record-proof"
                  className="field mt-1 !py-2"
                />
              </label>
              <div className="sm:col-span-2" data-testid="official-record-proof-image">
                <div className="mb-1 text-[11.5px] font-bold text-slate-600">
                  {or.proofImageLabel}
                </div>
                <ImageUploader value={proofImages} onChange={setProofImages} max={1} />
                <p className="mt-1 text-[11px] text-slate-400">
                  {or.proofImageHintPrefix}
                  <b className="text-slate-600">{or.proofImageHintStrong}</b>
                  {or.proofImageHintSuffix}
                </p>
              </div>
              <div className="sm:col-span-2">
                {message && (
                  <div
                    data-testid="official-record-message"
                    className={`mb-2 rounded-xl border px-3 py-2 text-[12.5px] font-semibold ${
                      message.type === "ok"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-red-200 bg-red-50 text-red-600"
                    }`}
                  >
                    {message.text}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  data-testid="official-record-submit"
                  className="btn-primary w-full !py-2.5 disabled:opacity-60 sm:w-auto sm:!px-6"
                >
                  {busy ? or.submitBusy : or.submit}
                </button>
                <span className="ml-2 text-[11px] text-slate-400">{or.submitHint}</span>
              </div>
            </form>
          </>
        )}
      </div>
    </CrewModal>
  );
}
