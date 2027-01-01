"use client";

import { useMemo, useState } from "react";

import {
  formatRaceDistanceLabels,
  mainEventForDistances,
  searchRaceOptions,
  subDistanceForDistances,
  type RaceSearchFilters,
} from "@/lib/race-autocomplete";
import {
  MAX_SUB_RACES,
  RACE_SETUP_EVENT_OPTIONS,
  SUB_RACE_DISTANCES,
  SUB_RACE_DISTANCE_LABELS,
  SUB_RACE_INTENSITIES,
  SUB_RACE_INTENSITY_HINTS,
  SUB_RACE_INTENSITY_LABELS,
  buildRaceRoadmap,
  describeEventIntensity,
  eventLabelOf,
  formatRaceDday,
  mainRaceDisplayName,
  type PlanIntensitySummary,
  type PlanRaceSetup,
  type RaceSetupEvent,
  type SubRaceDistance,
  type SubRaceIntensity,
} from "@/lib/training-plan-race-setup";

export type RaceOptionLite = {
  id: string;
  title: string;
  date: string;
  region: string | null;
  distances: string[];
};

type SubDraft = {
  id: string;
  name: string;
  date: string;
  distance: SubRaceDistance;
  intensity: SubRaceIntensity;
};

function shortDate(dateKey: string): string {
  const [, mm, dd] = String(dateKey ?? "").split("-");
  if (!mm || !dd) return dateKey ?? "";
  return `${Number(mm)}/${Number(dd)}`;
}

function eventFromRaceDistances(distances: string[], current: RaceSetupEvent): RaceSetupEvent {
  return mainEventForDistances(distances, current) ?? current;
}

/**
 * 공용 대회 이름 입력칸 + 연관검색 드롭다운 — 메인 대회(직접 입력) · 서브 대회 이름칸 공용.
 *  · 입력하면 공용 대회 목록에서 공백 무시 부분 일치로 최대 8개를 입력칸 바로 아래에 보여 준다.
 *  · 항목을 탭하면 onPick 으로 대회명·날짜·종목을 채운다(목록에 없으면 지금처럼 자유 입력).
 */
function RaceSearchField({
  idPrefix,
  inputTestId,
  ariaLabel,
  value,
  placeholder,
  inputClassName,
  wrapperClassName,
  options,
  filters,
  emptyWhenQuery,
  emptyWhenBlank,
  onChange,
  onPick,
}: {
  idPrefix: string;
  inputTestId: string;
  ariaLabel: string;
  value: string;
  placeholder: string;
  inputClassName: string;
  wrapperClassName?: string;
  options: RaceOptionLite[];
  filters: RaceSearchFilters;
  emptyWhenQuery: string;
  emptyWhenBlank: string;
  onChange: (name: string) => void;
  onPick: (race: RaceOptionLite) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = `${idPrefix}-search-results`;
  const results = open ? searchRaceOptions(options, value, filters) : [];
  const hasQuery = value.trim().length > 0;

  return (
    <div className={"relative min-w-0 " + (wrapperClassName ?? "")}>
      <input
        type="text"
        data-testid={inputTestId}
        aria-label={ariaLabel}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
        className={inputClassName}
      />
      {open ? (
        <div
          id={listId}
          data-testid={listId}
          role="listbox"
          aria-label="공용 대회 이름 연관검색"
          className="absolute inset-x-0 top-full z-40 mt-1 max-h-[236px] overflow-y-auto rounded-xl border border-sky-200 bg-white shadow-[0_14px_30px_-14px_rgba(15,23,42,0.35)]"
        >
          {results.length > 0 ? (
            <ul className="divide-y divide-sky-50">
              {results.map((r) => {
                const distLabel = formatRaceDistanceLabels(r.distances);
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected="false"
                      data-testid={`${idPrefix}-search-item-${r.id}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        onPick(r);
                        setOpen(false);
                      }}
                      className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-sky-50"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] leading-snug font-extrabold text-slate-800">{r.title}</span>
                        <span className="mt-0.5 block truncate text-[10px] leading-none font-bold text-slate-400">
                          {[r.region, distLabel].filter(Boolean).join(" · ") || "지역·종목 정보 없음"}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-[10.5px] leading-none font-extrabold tabular-nums text-blue-600">
                        {r.date.replace(/-/g, ".")}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p data-testid={`${idPrefix}-search-empty`} className="px-3 py-2 text-[11px] leading-snug font-semibold text-slate-400">
              {hasQuery ? emptyWhenQuery : emptyWhenBlank}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * 069 — /my-plan 「대회 로드맵」 바
 *  · 서브 대회(🏁) → 메인 대회(🏆) 흐름을 D-Day 와 함께 한눈에 보여 준다.
 */
export function RaceRoadmapBar({ setup, today, embedded = false }: { setup: PlanRaceSetup; today: string; embedded?: boolean }) {
  const items = useMemo(() => buildRaceRoadmap(setup, today), [setup, today]);
  const mainLabel = mainRaceDisplayName(setup);
  const mainDday = formatRaceDday(setup.mainDate, today).ddayLabel;

  return (
    <section
      data-testid="race-roadmap"
      className={
        embedded
          ? "rounded-xl border border-sky-100 bg-white/70 p-2.5"
          : "rounded-2xl border border-sky-100 bg-gradient-to-r from-sky-50 via-white to-blue-50/60 p-3 shadow-[0_1px_3px_rgba(15,23,42,0.05)]"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="text-[12.5px] font-extrabold text-slate-900">🏁 대회 로드맵</h2>
        <span className="text-[10.5px] font-bold text-slate-500 tabular-nums">
          {setup.subs.length > 0 ? `서브 대회 ${setup.subs.length}개 → ` : ""}
          {mainLabel} · {eventLabelOf(setup.event)} {mainDday}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-stretch gap-1.5" data-testid="race-roadmap-flow">
        {items.map((item, idx) => (
          <div key={`${item.kind}-${item.id}`} className="flex min-w-0 items-stretch gap-1.5">
            {idx > 0 ? (
              <span className="flex items-center text-[11px] font-extrabold text-sky-400" aria-hidden="true">
                →
              </span>
            ) : null}
            {item.kind === "main" ? (
              <div
                data-testid="race-roadmap-main"
                className="min-w-0 rounded-xl border border-blue-500 bg-blue-600 px-2.5 py-1.5 text-white shadow-[0_6px_14px_-10px_rgba(37,99,235,0.95)]"
              >
                <p className="text-[9.5px] leading-none font-extrabold text-blue-100 tabular-nums">
                  🏆 {item.ddayLabel} · 메인 {eventLabelOf(setup.event)}
                </p>
                <p className="mt-1 max-w-[150px] truncate text-[11.5px] leading-tight font-extrabold">{item.name}</p>
                <p className="mt-0.5 text-[9.5px] leading-none font-bold text-blue-100 tabular-nums">
                  {shortDate(item.date)}
                </p>
              </div>
            ) : (
              <div
                data-testid={`race-roadmap-sub-${item.id}`}
                data-past={item.dday < 0 ? "1" : "0"}
                className={
                  "min-w-0 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-sky-900 " +
                  (item.dday < 0 ? "opacity-50" : "")
                }
              >
                <p className="text-[9.5px] leading-none font-extrabold text-sky-700 tabular-nums">
                  🏁 {item.ddayLabel} · {item.label}
                </p>
                <p className="mt-1 max-w-[130px] truncate text-[11px] leading-tight font-extrabold">{item.name}</p>
                <p className="mt-0.5 text-[9.5px] leading-none font-bold text-sky-600">
                  {item.intensityLabel} · {shortDate(item.date)}
                </p>
              </div>
            )}
          </div>
        ))}
      </div>
      {setup.subs.length === 0 ? (
        <p className="mt-1.5 text-[10px] leading-snug font-semibold text-slate-400">
          서브 대회를 추가하면 메인 대회 전 훈련의 일부로 스케줄에 자동 연결돼요(당일 대체 · 직전 미니 테이퍼 · 직후 회복).
        </p>
      ) : null}
    </section>
  );
}

/**
 * 069 — /my-plan 「내 대회 설정」 카드
 *  · 종목(풀코스/하프/10km) 선택 → 주간 거리·LSD·포인트 훈련·테이퍼가 자동 조절
 *  · 메인 대회 선택(공용 대회 일정 목록 + 이름/날짜 직접 입력)
 *  · 서브 대회 최대 3개(날짜 · 종목 10km/하프/기타 · 목표 강도) → PATCH /api/training-plans/me/race
 */
export function MyPlanRaceSetup({
  setup,
  today,
  raceOptions,
  summary,
  onSaved,
  embedded = false,
}: {
  setup: PlanRaceSetup;
  today: string;
  raceOptions: RaceOptionLite[];
  summary: PlanIntensitySummary;
  onSaved?: () => void;
  embedded?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [event, setEvent] = useState<RaceSetupEvent>(setup.event);
  const [mainRaceId, setMainRaceId] = useState<string>(setup.mainRaceId ?? "");
  const [mainName, setMainName] = useState<string>(setup.mainName ?? "");
  const [mainDate, setMainDate] = useState<string>(setup.mainDate ?? "");
  const [subs, setSubs] = useState<SubDraft[]>(
    (setup.subs ?? []).map((s) => ({ id: s.id, name: s.name, date: s.date, distance: s.distance, intensity: s.intensity })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const intensityHint = describeEventIntensity(event);
  const selectedRace = raceOptions.find((r) => r.id === mainRaceId) ?? null;
  const mainLabel = mainRaceDisplayName({ mainName, event });
  const mainDday = formatRaceDday(setup.mainDate, today).ddayLabel;

  function pickRace(id: string) {
    setMainRaceId(id);
    const race = raceOptions.find((r) => r.id === id);
    if (!race) return;
    setMainName(race.title);
    setMainDate(race.date);
    setEvent((cur) => eventFromRaceDistances(race.distances, cur));
  }

  function addSub() {
    if (subs.length >= MAX_SUB_RACES) return;
    setSubs((prev) => [
      ...prev,
      { id: "", name: "", date: "", distance: "10k", intensity: "training" },
    ]);
  }

  function patchSub(index: number, patch: Partial<SubDraft>) {
    setSubs((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }

  function removeSub(index: number) {
    setSubs((prev) => prev.filter((_, i) => i !== index));
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/training-plans/me/race", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event,
          mainName,
          mainDate,
          mainRaceId: mainRaceId || null,
          subs: subs.map((s) => ({
            id: s.id || undefined,
            name: s.name,
            date: s.date,
            distance: s.distance,
            intensity: s.intensity,
          })),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        goalEventLabel?: string;
        title?: string;
        timelineChanged?: boolean;
        summary?: PlanIntensitySummary;
      };
      if (!res.ok || data.ok !== true) throw new Error(data.error || "대회 설정을 저장하지 못했어요.");
      const s = data.summary;
      const msg =
        `✅ ${data.goalEventLabel ?? eventLabelOf(event)} 강도로 스케줄을 다시 짰어요` +
        (s ? ` · 테이퍼 ${s.taperWeeks}주 · 주간 피크 ${s.peakWeeklyKm}km · 최장 LSD ${s.maxLongKm}km` : "") +
        (data.timelineChanged ? " · 대회 날짜에 맞춰 기간을 새로 잡았어요" : "");
      setToast(msg);
      window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 5000);
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "대회 설정을 저장하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      data-testid="race-setup-card"
      className={
        embedded
          ? "rounded-xl border border-sky-100 bg-white/70 p-2.5"
          : "rounded-2xl border border-sky-100 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.05)] sm:p-4"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[13px] font-extrabold text-slate-900">🎯 내 대회 설정</h2>
          <p className="mt-0.5 text-[11px] leading-snug font-semibold text-slate-500">
            <span data-testid="race-setup-current-event" className="font-extrabold text-blue-700">
              {eventLabelOf(setup.event)}
            </span>{" "}
            · {mainLabel} · {mainDday} · 서브 {setup.subs.length}개
          </p>
        </div>
        <button
          type="button"
          data-testid="race-setup-toggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="h-8 shrink-0 rounded-lg border border-sky-200 bg-white px-2.5 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50"
        >
          {open ? "접기 ▲" : "✏️ 대회 · 종목 변경"}
        </button>
      </div>

      {open ? (
        <div data-testid="race-setup-form" className="mt-3 space-y-3">
          {/* ① 종목 */}
          <div>
            <p className="text-[11px] font-extrabold text-slate-700">종목 선택 — 종목에 맞게 강도가 자동 조절돼요</p>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5" role="group" aria-label="종목 선택">
              {RACE_SETUP_EVENT_OPTIONS.map((opt) => {
                const active = event === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    data-testid={`race-event-${opt.key}`}
                    aria-pressed={active}
                    onClick={() => setEvent(opt.key)}
                    className={
                      "rounded-xl border px-2 py-2 text-center transition " +
                      (active
                        ? "border-blue-500 bg-blue-600 text-white shadow-[0_8px_18px_-12px_rgba(37,99,235,0.95)]"
                        : "border-sky-100 bg-white text-slate-700 hover:bg-sky-50")
                    }
                  >
                    <span className="block text-[12.5px] leading-none font-extrabold">{opt.label}</span>
                    <span className={"mt-1 block text-[10px] leading-none font-bold " + (active ? "text-blue-100" : "text-slate-400")}>
                      {opt.kmLabel}
                    </span>
                  </button>
                );
              })}
            </div>
            <p
              data-testid="race-event-intensity-note"
              className="mt-1.5 rounded-xl border border-sky-100 bg-sky-50/70 px-2.5 py-2 text-[10.5px] leading-snug font-semibold break-keep text-sky-900"
            >
              <b className="text-blue-700">{intensityHint.emphasis}</b> — {intensityHint.detail}
            </p>
          </div>

          {/* ② 메인 대회 */}
          <div>
            <p className="text-[11px] font-extrabold text-slate-700">메인 목표 대회</p>
            <select
              data-testid="race-main-select"
              aria-label="메인 대회 목록에서 선택"
              value={mainRaceId}
              onChange={(e) => pickRace(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-xl border border-sky-200 bg-white px-2.5 text-[12.5px] font-semibold text-slate-800 outline-none focus:border-sky-400"
            >
              <option value="">✏️ 직접 입력 (이름 · 날짜)</option>
              {raceOptions.map((r) => (
                <option key={r.id} value={r.id}>
                  {shortDate(r.date)} · {r.title}
                  {r.region ? ` (${r.region})` : ""}
                </option>
              ))}
            </select>
            <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              <RaceSearchField
                idPrefix="main-race"
                inputTestId="race-main-name"
                ariaLabel="메인 대회 이름 (연관검색)"
                value={mainName}
                placeholder="대회 이름 (예: 부산 러닝 페스티벌)"
                inputClassName="h-10 w-full min-w-0 rounded-xl border border-sky-200 bg-white px-2.5 text-[12.5px] font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-sky-400"
                options={raceOptions}
                filters={{ mode: "main" }}
                emptyWhenQuery="연관검색 결과가 없어요 — 대회 이름·날짜를 직접 입력해도 됩니다."
                emptyWhenBlank="다가오는 공용 대회가 없어요 — 직접 입력해 주세요."
                onChange={(name) => setMainName(name)}
                onPick={(race) => pickRace(race.id)}
              />
              <input
                type="date"
                data-testid="race-main-date"
                aria-label="메인 대회 날짜"
                value={mainDate}
                onChange={(e) => setMainDate(e.target.value)}
                className="h-10 w-full min-w-0 rounded-xl border border-sky-200 bg-white px-2.5 text-[12.5px] font-semibold text-slate-800 outline-none focus:border-sky-400"
              />
            </div>
            <p className="mt-1 text-[10px] leading-snug font-semibold text-slate-400">
              {selectedRace ? "공용 대회 일정에서 골랐어요. " : ""}
              대회 이름을 입력하면 공용 대회 연관검색이 뜨고, 고르면 날짜·종목까지 채워져요. 날짜를 바꾸면 오늘부터 대회일(4~26주)에
              맞춰 기간·테이퍼를 새로 잡아요.
            </p>
          </div>

          {/* ③ 서브 대회 */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-extrabold text-slate-700">
                서브 대회 <span className="font-bold text-slate-400">(훈련 연결 · 최대 {MAX_SUB_RACES}개)</span>
              </p>
              <button
                type="button"
                data-testid="add-subrace"
                disabled={subs.length >= MAX_SUB_RACES}
                onClick={addSub}
                className="h-8 rounded-lg border border-sky-200 bg-white px-2.5 text-[11.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
              >
                ＋ 서브 대회 추가
              </button>
            </div>
            {subs.length === 0 ? (
              <p className="mt-1.5 rounded-xl bg-sky-50/70 px-2.5 py-2 text-[10.5px] leading-snug font-semibold text-slate-500">
                중간 점검 대회를 넣으면 그 주는 서브 대회로 대체되고, 직전 1~3일 미니 테이퍼 · 직후 1~2일 회복 조깅이 자동으로
                들어가요. 대회 이름을 입력하면 공용 대회 연관검색이 뜨고, 고르면 이름·날짜·종목이 자동으로 채워져요.
              </p>
            ) : (
              <ul className="mt-1.5 space-y-2">
                {subs.map((sub, i) => (
                  <li
                    key={`${sub.id || "new"}-${i}`}
                    data-testid={`subrace-row-${i}`}
                    className="rounded-xl border border-sky-100 bg-sky-50/40 p-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-sky-600 px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold text-white">
                        서브 {i + 1}
                      </span>
                      <RaceSearchField
                        idPrefix={`subrace-${i}`}
                        inputTestId={`subrace-name-${i}`}
                        ariaLabel={`서브 대회 ${i + 1} 이름 (연관검색)`}
                        value={sub.name}
                        placeholder="대회 이름 (예: 신년 10km)"
                        wrapperClassName="flex-1"
                        inputClassName="h-9 w-full min-w-0 rounded-lg border border-sky-200 bg-white px-2 text-[12px] font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-sky-400"
                        options={raceOptions}
                        filters={{
                          mode: "sub",
                          mainDate,
                          mainRaceId,
                          mainName,
                          excludeDates: subs.filter((other, j) => j !== i && other.date).map((other) => other.date),
                        }}
                        emptyWhenQuery="메인 대회 전에 맞는 공용 대회가 없어요 — 이름·날짜를 직접 입력해 주세요."
                        emptyWhenBlank="메인 대회 전에 열리는 공용 대회가 없어요 — 직접 입력해 주세요."
                        onChange={(name) => patchSub(i, { name })}
                        onPick={(race) =>
                          patchSub(i, {
                            name: race.title,
                            date: race.date,
                            distance: subDistanceForDistances(race.distances),
                          })
                        }
                      />
                      <button
                        type="button"
                        data-testid={`subrace-remove-${i}`}
                        aria-label={`서브 대회 ${i + 1} 삭제`}
                        onClick={() => removeSub(i)}
                        className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 bg-white text-[12px] font-bold text-slate-500 hover:bg-slate-50"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                      <input
                        type="date"
                        data-testid={`subrace-date-${i}`}
                        aria-label={`서브 대회 ${i + 1} 날짜`}
                        value={sub.date}
                        onChange={(e) => patchSub(i, { date: e.target.value })}
                        className="h-9 w-full min-w-0 rounded-lg border border-sky-200 bg-white px-1 text-[11px] font-semibold text-slate-800 outline-none focus:border-sky-400"
                      />
                      <select
                        data-testid={`subrace-distance-${i}`}
                        aria-label={`서브 대회 ${i + 1} 종목`}
                        value={sub.distance}
                        onChange={(e) => patchSub(i, { distance: e.target.value as SubRaceDistance })}
                        className="h-9 w-full min-w-0 rounded-lg border border-sky-200 bg-white px-1 text-[11px] font-semibold text-slate-800 outline-none focus:border-sky-400"
                      >
                        {SUB_RACE_DISTANCES.map((d) => (
                          <option key={d} value={d}>
                            {SUB_RACE_DISTANCE_LABELS[d]}
                          </option>
                        ))}
                      </select>
                      <select
                        data-testid={`subrace-intensity-${i}`}
                        aria-label={`서브 대회 ${i + 1} 목표 강도`}
                        value={sub.intensity}
                        onChange={(e) => patchSub(i, { intensity: e.target.value as SubRaceIntensity })}
                        className="h-9 w-full min-w-0 rounded-lg border border-sky-200 bg-white px-1 text-[11px] font-semibold text-slate-800 outline-none focus:border-sky-400"
                      >
                        {SUB_RACE_INTENSITIES.map((k) => (
                          <option key={k} value={k}>
                            {SUB_RACE_INTENSITY_LABELS[k]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p className="mt-1 text-[10px] leading-snug font-semibold text-slate-500">
                      {SUB_RACE_INTENSITY_HINTS[sub.intensity]}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* 현재 스케줄 강도 요약 */}
          <div
            data-testid="race-current-summary"
            className="rounded-xl border border-sky-100 bg-sky-50/70 px-2.5 py-2 text-[10.5px] leading-snug font-semibold text-slate-600 tabular-nums"
          >
            공개 주차 기준: {summary.weeks}주 · 테이퍼 {summary.taperWeeks}주 · 주간 피크 {summary.peakWeeklyKm}km · 최장 LSD{" "}
            {summary.maxLongKm}km · 품질 훈련 {summary.qualitySharePct}%
          </div>

          {error ? (
            <p data-testid="race-setup-error" className="rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11.5px] font-semibold text-rose-700">
              {error}
            </p>
          ) : null}

          <button
            type="button"
            data-testid="race-setup-save"
            disabled={busy}
            onClick={() => void save()}
            className="h-11 w-full rounded-xl bg-blue-600 text-[13px] font-extrabold text-white shadow-[0_10px_20px_-12px_rgba(37,99,235,0.9)] transition hover:bg-blue-700 disabled:opacity-50"
          >
            {busy ? "스케줄 다시 짜는 중…" : "이 설정으로 스케줄 다시 짜기"}
          </button>
        </div>
      ) : null}

      {toast ? (
        <p
          role="status"
          data-testid="race-setup-toast"
          className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-[11px] leading-snug font-bold break-keep text-emerald-800"
        >
          {toast}
        </p>
      ) : null}
    </section>
  );
}
