"use client";

import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { isDateKey, todayKstDateKey } from "@/lib/kst";
import {
  LIVE_DISTANCE_PRESETS,
  parseGpxToCourse,
  type CoursePoint,
  type LiveRaceOption,
} from "@/lib/live-tracking";

function guessPresetFromDistances(distances: string[]): string | null {
  const joined = distances.join(" ").toLowerCase();
  if (/(42|풀|full|마라톤)/.test(joined)) return "full";
  if (/(21|하프|half)/.test(joined)) return "half";
  if (/(10)/.test(joined)) return "10k";
  if (/(^|[^0-9])5(km|k|\s|$)/.test(joined)) return "5k";
  return null;
}

/** "+ 새 응원방 만들기" 버튼 + 만들기 모달 (비로그인 시 로그인으로 유도) */
export function LiveCreateRoom({
  loggedIn,
  races,
  variant = "primary",
}: {
  loggedIn: boolean;
  races: LiveRaceOption[];
  variant?: "primary" | "empty";
}) {
  const router = useRouter();
  const lv = useI18n().m.live;
  const [open, setOpen] = useState(false);
  const [raceId, setRaceId] = useState("");
  const [title, setTitle] = useState("");
  const [raceDate, setRaceDate] = useState<string>(() => todayKstDateKey());
  const [startTime, setStartTime] = useState("09:00");
  const [distanceMode, setDistanceMode] = useState<string>("10k");
  const [customKm, setCustomKm] = useState("");
  const [gpxPoints, setGpxPoints] = useState<CoursePoint[] | null>(null);
  const [gpxName, setGpxName] = useState("");
  const [gpxTotalKm, setGpxTotalKm] = useState<number | null>(null);
  const [gpxError, setGpxError] = useState<string | null>(null);
  const [officialUrl, setOfficialUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, submitting]);

  function resetForm() {
    setRaceId("");
    setTitle("");
    setRaceDate(todayKstDateKey());
    setStartTime("09:00");
    setDistanceMode("10k");
    setCustomKm("");
    setGpxPoints(null);
    setGpxName("");
    setGpxTotalKm(null);
    setGpxError(null);
    setOfficialUrl("");
    setError(null);
    setSubmitting(false);
  }

  function openModal() {
    resetForm();
    setOpen(true);
  }

  function onSelectRace(value: string) {
    setRaceId(value);
    const race = races.find((r) => r.id === value);
    if (!race) return;
    setTitle(race.title);
    if (isDateKey(race.eventDate)) setRaceDate(race.eventDate);
    const guessed = guessPresetFromDistances(race.distances);
    if (guessed) setDistanceMode(guessed);
  }

  async function onGpxFile(file: File | null) {
    setGpxError(null);
    setGpxPoints(null);
    setGpxName("");
    setGpxTotalKm(null);
    if (!file) return;
    if (file.size > 2_500_000) {
      setGpxError(lv.errGpxSize);
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseGpxToCourse(text);
      if (!parsed.ok) {
        setGpxError(parsed.error);
        return;
      }
      setGpxPoints(parsed.points);
      setGpxName(file.name);
      setGpxTotalKm(parsed.totalKm);
    } catch {
      setGpxError(lv.errGpxRead);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2) {
      setError(lv.errEventName);
      return;
    }
    if (!isDateKey(raceDate)) {
      setError(lv.errEventDate);
      return;
    }
    const preset = LIVE_DISTANCE_PRESETS.find((p) => p.id === distanceMode);
    const distanceKm = preset ? preset.km : Number(customKm);
    if (!Number.isFinite(distanceKm) || distanceKm < 0.5 || distanceKm > 500) {
      setError(lv.errDistance);
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          raceId: raceId || null,
          title: trimmedTitle,
          raceDate,
          startTime,
          distanceKm,
          courseGpxJson: gpxPoints,
          officialResultsUrl: officialUrl.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error ?? lv.errCreate);
        setSubmitting(false);
        return;
      }
      const shareCode = data.room?.share_code as string | undefined;
      setOpen(false);
      if (shareCode) router.push(`/live/${shareCode}`);
      else router.push("/live");
      router.refresh();
    } catch {
      setError(lv.errCreate);
      setSubmitting(false);
    }
  }

  if (!loggedIn) {
    return (
      <Link
        href={`/login?tab=login&next=${encodeURIComponent("/live")}`}
        data-testid="live-create-login"
        className={
          variant === "empty"
            ? "btn-primary !px-4 !py-2.5"
            : "btn-primary shrink-0 !px-3.5 !py-2 !text-[12.5px] sm:!px-4 sm:!py-2.5 sm:!text-[13px]"
        }
      >
        {lv.createOpen}
      </Link>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        data-testid="live-create-open"
        className={
          variant === "empty"
            ? "btn-primary !px-4 !py-2.5"
            : "btn-primary shrink-0 !px-3.5 !py-2 !text-[12.5px] sm:!px-4 sm:!py-2.5 sm:!text-[13px]"
        }
      >
        {lv.createOpen}
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/45 p-0 backdrop-blur-sm sm:items-center sm:p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="live-create-title"
              data-testid="live-create-modal"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget && !submitting) setOpen(false);
              }}
            >
              <div className="panel max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-b-none p-4 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.55)] sm:rounded-3xl sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 id="live-create-title" className="text-[16px] font-extrabold text-slate-900">
                    {lv.createTitle}
                  </h2>
                  <button
                    type="button"
                    aria-label={lv.closeAria}
                    data-testid="live-create-close"
                    disabled={submitting}
                    onClick={() => setOpen(false)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-100 bg-white text-[14px] font-bold text-slate-500 hover:border-sky-300 hover:bg-sky-50 disabled:opacity-40"
                  >
                    ✕
                  </button>
                </div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">
                  {lv.createIntro}
                </p>

                <form onSubmit={submit} className="mt-4 space-y-3.5" data-testid="live-create-form">
                  {races.length > 0 ? (
                    <label className="block">
                      <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lv.fieldEvent}</span>
                      <select
                        value={raceId}
                        onChange={(e) => onSelectRace(e.target.value)}
                        data-testid="live-create-race"
                        className="field !py-2 !text-[13px]"
                      >
                        <option value="">{lv.eventManual}</option>
                        {races.map((race) => (
                          <option key={race.id} value={race.id}>
                            {race.eventDate} {race.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}

                  <label className="block">
                    <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lv.fieldEventName}</span>
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      maxLength={80}
                      placeholder={lv.eventNamePlaceholder}
                      data-testid="live-create-title-input"
                      className="field !py-2 !text-[13px]"
                      required
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lv.fieldEventDate}</span>
                      <input
                        type="date"
                        value={raceDate}
                        onChange={(e) => setRaceDate(e.target.value)}
                        data-testid="live-create-date"
                        className="field !py-2 !text-[13px]"
                        required
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lv.fieldStartTime}</span>
                      <input
                        type="time"
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        data-testid="live-create-time"
                        className="field !py-2 !text-[13px]"
                        required
                      />
                    </label>
                  </div>

                  <div>
                    <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lv.fieldDistance}</span>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label={lv.distanceAria}>
                      {LIVE_DISTANCE_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          data-testid={`live-create-distance-${preset.id}`}
                          aria-pressed={distanceMode === preset.id}
                          onClick={() => setDistanceMode(preset.id)}
                          className={`rounded-xl border px-3 py-1.5 text-[12px] font-extrabold transition-colors ${
                            distanceMode === preset.id
                              ? "border-blue-500 bg-blue-50 text-blue-700"
                              : "border-sky-100 bg-white text-slate-600 hover:border-sky-300"
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        data-testid="live-create-distance-custom"
                        aria-pressed={distanceMode === "custom"}
                        onClick={() => setDistanceMode("custom")}
                        className={`rounded-xl border px-3 py-1.5 text-[12px] font-extrabold transition-colors ${
                          distanceMode === "custom"
                            ? "border-blue-500 bg-blue-50 text-blue-700"
                            : "border-sky-100 bg-white text-slate-600 hover:border-sky-300"
                        }`}
                      >
                        {lv.distanceManual}
                      </button>
                    </div>
                    {distanceMode === "custom" ? (
                      <div className="mt-2 flex items-center gap-1.5">
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.1"
                          min="0.5"
                          max="500"
                          value={customKm}
                          onChange={(e) => setCustomKm(e.target.value)}
                          placeholder={lv.distancePlaceholder}
                          data-testid="live-create-custom-km"
                          className="field !w-32 !py-2 !text-[13px]"
                        />
                        <span className="text-[12px] font-bold text-slate-500">km</span>
                      </div>
                    ) : null}
                  </div>

                  <div>
                    <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lv.fieldGpx}</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="btn-ghost cursor-pointer !px-3 !py-1.5 !text-[12px]">
                        {lv.gpxUpload}
                        <input
                          type="file"
                          accept=".gpx,application/gpx+xml,application/xml,text/xml"
                          data-testid="live-create-gpx"
                          className="sr-only"
                          onChange={(e) => onGpxFile(e.target.files?.[0] ?? null)}
                        />
                      </label>
                      {gpxPoints ? (
                        <span className="text-[11.5px] font-bold text-emerald-700" data-testid="live-create-gpx-status">
                          {formatMessage(lv.gpxSummary, { name: gpxName, km: gpxTotalKm ?? 0, points: gpxPoints.length })}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">{lv.gpxHint}</span>
                      )}
                    </div>
                    {gpxError ? (
                      <p className="mt-1 text-[11.5px] font-bold text-rose-600" data-testid="live-create-gpx-error">
                        {gpxError}
                      </p>
                    ) : null}
                  </div>

                  <label className="block">
                    <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lv.fieldRecordUrl}</span>
                    <input
                      type="url"
                      value={officialUrl}
                      onChange={(e) => setOfficialUrl(e.target.value)}
                      placeholder="https://..."
                      data-testid="live-create-official-url"
                      className="field !py-2 !text-[13px]"
                    />
                  </label>

                  {error ? (
                    <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-bold text-rose-600" data-testid="live-create-error">
                      {error}
                    </p>
                  ) : null}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button type="button" onClick={() => setOpen(false)} disabled={submitting} className="btn-ghost !px-4 !py-2 !text-[12.5px]">
                      {lv.cancel}
                    </button>
                    <button type="submit" disabled={submitting} data-testid="live-create-submit" className="btn-primary !px-4 !py-2 !text-[12.5px]">
                      {submitting ? lv.submitting : lv.submit}
                    </button>
                  </div>
                </form>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
