"use client";

import { useState } from "react";

import { CrewModal } from "@/components/crew-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import { KakaoShareCopyButton, resolvePublicCalendarShareUrl } from "@/components/kakao-share-copy-button";
import { MapLinkInput, SmartTimeInput } from "@/components/training-inputs";
import { formatMessage } from "@/lib/i18n/messages";
import type { EntryRunInfo } from "@/lib/kakao-entry";
import { todayKstDateKey } from "@/lib/kst";
import { buildCalendarShareUrl, clientShareOrigin } from "@/lib/share-links";
import {
  normalizeMapLinkInput,
  parseSmartTrainingTimes,
  type TrainingPresetView,
} from "@/lib/training-input";
import {
  CREW_REGULAR_RUN_DISTANCE_MAX,
  CREW_REGULAR_RUN_LOCATION_MAX,
  CREW_REGULAR_RUN_MEMO_MAX,
  CREW_REGULAR_RUN_PACE_MAX,
  CREW_REGULAR_RUN_SUMMARY_MAX,
  CREW_REGULAR_RUN_TITLE_MAX,
  describeRegularRunSchedule,
  formatRegularRunWeekdaysLabel,
  hasRecurringRegularRun,
  isRegularRunScheduledOn,
  isRegularRunSkippedOn,
  isRegularRunWeekday,
  nextRegularRunDateOnOrAfter,
  normalizeCrewRegularRunSetting,
  regularRunDefaultContent,
  regularRunDisplayTitle,
  trainingWeekdayOfDateKey,
  type CrewRegularRunSchedule,
} from "@/lib/crew-regular-run";
import {
  formatDateWithWeekdayLabel,
  formatTrainingTimesLabel,
  normalizeDateKey,
  trainingDayHasContent,
  trainingWeekdayLabel,
  trainingWeekdayLabels,
  type TrainingDayInput,
  type TrainingDayView,
  type TrainingPlaceView,
  type TrainingWeekBundle,
  type TrainingWeekday,
} from "@/lib/training-shared";

export type RegularRunModalRequest = {
  /** "schedule" = 매주 반복 설정 · "week" = 그 날짜(이번 주만 수정) */
  mode: "schedule" | "week";
  /** week 모드 대상 날짜 (YYYY-MM-DD) */
  dateKey?: string;
  /** schedule 모드에서 미리 선택할 요일 */
  weekday?: TrainingWeekday;
  /** 편집기 초안 요일 내용을 설정 기본값으로 미리 채울 때 (매주 고정 설정 열기) */
  seed?: TrainingDayInput | null;
  /** 저장된 정기런 프리셋을 불러와 설정 폼에 미리 채울 때 */
  preset?: TrainingPresetView | null;
};

type Tone = "ok" | "err";

async function postTraining<T extends Record<string, unknown> = Record<string, unknown>>(
  crewId: string,
  payload: Record<string, unknown>,
  fallback: { request: string; network: string },
): Promise<({ ok: true; bundle: TrainingWeekBundle | null } & T) | { ok: false; error: string }> {
  try {
    const res = await fetch("/api/crew/training", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ crewId, ...payload }),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || data.ok !== true) {
      return { ok: false, error: typeof data.error === "string" ? data.error : fallback.request };
    }
    return { ...(data as T), ok: true, bundle: (data.bundle as TrainingWeekBundle | undefined) ?? null };
  } catch {
    return { ok: false, error: fallback.network };
  }
}

/* ─────────────────────────── 상단 카드 — 매주 정기런 ─────────────────────────── */

export function RegularRunCard({
  schedule,
  canEdit,
  onOpen,
  crewId = "",
  crewName = "",
  variant = "card",
}: {
  schedule: CrewRegularRunSchedule;
  canEdit: boolean;
  onOpen: () => void;
  /** 카톡 공유 버튼용 — 공개 캘린더 토큰 발급에 쓴다 */
  crewId?: string;
  crewName?: string;
  /** "card" = 별도 카드 박스 · "inline" = 상단 통합 컨트롤 박스 안 1줄 슬림 바 */
  variant?: "card" | "inline";
}) {
  const { locale, m } = useI18n();
  const rr = m.regularRunEditor;
  const configured = schedule.weekdays.length > 0;
  const active = hasRecurringRegularRun(schedule);
  // 아직 설정 전 — 운영진에게만 설정 진입 카드를 조용히 보여 준다 (일반 회원은 숨김)
  if (!configured && !canEdit) return null;

  if (variant === "inline" && !configured) {
    return (
      <div
        data-testid="regular-run-card"
        data-variant="inline"
        className="flex min-w-0 flex-1 items-center gap-1.5"
      >
        <span className="min-w-0 flex-1 truncate text-[11px] font-bold text-slate-500">{rr.cardTitle}</span>
        <button
          type="button"
          data-testid="regular-run-card-open"
          onClick={onOpen}
          className="btn-primary shrink-0 !h-8 !px-2.5 !py-0 !text-[11px]"
        >
          {rr.cardOpen}
        </button>
      </div>
    );
  }

  const daysLabel = formatRegularRunWeekdaysLabel(schedule.weekdays, locale);
  const summary = describeRegularRunSchedule(schedule, locale);
  // 카톡 공유 문구 — 저장·수정된 정기런 설정으로 '다음 정기런' 1건을 만든다
  const nextRunDate = nextRegularRunDateOnOrAfter(schedule, todayKstDateKey());
  const shareRun: EntryRunInfo = {
    title: regularRunDisplayTitle(schedule, locale),
    dateKey: nextRunDate,
    startTime: schedule.time,
    location: schedule.location,
    distance: schedule.targetDistance,
    pace: schedule.targetPace,
    isRegularRun: true,
  };

  if (variant === "inline") {
    // 상단 통합 박스용 슬림 바 — 초록 박스 하나 안에 제목·요일·반복 아이콘과 연필(수정) 아이콘만.
    //  · 카톡 공유·바깥 수정 버튼은 없앴다(공유는 우상단 아이콘, 편집은 박스 오른쪽 [↻ 편집] 로 이동).
    return (
      <div
        data-testid="regular-run-card"
        data-variant="inline"
        data-enabled={active ? "true" : "false"}
        className="flex min-w-0 flex-1 items-center"
      >
        <span
          title={summary || undefined}
          className={`inline-flex min-w-0 flex-1 items-center gap-1.5 rounded-xl border py-1 pr-1 pl-2.5 ${
            active ? "border-emerald-200 bg-emerald-50/70" : "border-slate-200 bg-slate-50 opacity-80"
          }`}
        >
          <span data-testid="regular-run-card-title" className="shrink-0 text-[11px] font-extrabold text-emerald-800">
            {rr.cardTitle}
          </span>
          <span data-testid="regular-run-card-days" className="truncate text-[11px] font-extrabold text-emerald-700">
            {formatMessage(rr.everyWeek, { days: daysLabel })}
          </span>
          {schedule.time ? (
            <span
              data-testid="regular-run-card-time"
              className="shrink-0 rounded-md bg-white/80 px-1.5 py-0.5 text-[10.5px] font-extrabold tabular-nums text-emerald-700"
            >
              🕒 {schedule.time}
            </span>
          ) : null}
          {schedule.repeatTraining ? (
            <span
              data-testid="regular-run-card-repeat"
              aria-label={rr.repeatChip}
              title={rr.repeatChip}
              className="shrink-0 text-[10px] leading-none"
            >
              🔁
            </span>
          ) : null}
          {canEdit ? (
            <button
              type="button"
              data-testid="regular-run-card-edit"
              onClick={onOpen}
              aria-label={rr.editButton}
              title={rr.editButton}
              className="ml-auto inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-emerald-700 transition hover:bg-emerald-100 active:scale-95"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </button>
          ) : null}
        </span>
      </div>
    );
  }

  if (!configured) {
    return (
      <section className="panel flex items-center justify-between gap-2 !px-3 !py-2.5" data-testid="regular-run-card">
        <div className="min-w-0">
          <p className="text-[12.5px] font-extrabold text-slate-700">{rr.cardTitle}</p>
          <p className="mt-0.5 text-[11px] font-semibold leading-snug text-slate-500">
            {rr.cardIntro}
          </p>
        </div>
        <button
          type="button"
          data-testid="regular-run-card-open"
          onClick={onOpen}
          className="btn-primary shrink-0 !h-8 !px-3 !py-0 !text-[11.5px]"
        >
          {rr.cardOpen}
        </button>
      </section>
    );
  }

  return (
    <section
      className={`panel !px-3 !py-2.5 ${active ? "border-emerald-200 bg-gradient-to-r from-emerald-50/70 via-white to-white" : "opacity-80"}`}
      data-testid="regular-run-card"
      data-enabled={active ? "true" : "false"}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[12.5px] font-extrabold text-emerald-800" data-testid="regular-run-card-title">
              {rr.cardTitle}
            </span>
            <span
              data-testid="regular-run-card-days"
              className="inline-flex items-center rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-700"
            >
              {formatMessage(rr.everyWeek, { days: daysLabel })}
            </span>
            {schedule.repeatTraining ? (
              <span
                data-testid="regular-run-card-repeat"
                className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] font-extrabold text-blue-700"
              >
                {rr.repeatChip}
              </span>
            ) : null}
            {!active ? (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-extrabold text-slate-500">{rr.disabledChip}</span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-500" data-testid="regular-run-card-summary">
            {summary || formatMessage(rr.everyWeek, { days: daysLabel })}
            {schedule.repeatTraining && schedule.trainingSummary.trim()
              ? ` · ${schedule.trainingSummary.trim().split("\n")[0]}`
              : ""}
          </p>
        </div>
        {canEdit ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {crewId && active ? (
              <KakaoShareCopyButton
                testId="regular-run-card-kakao-share"
                crewName={crewName}
                run={shareRun}
                url={buildCalendarShareUrl(clientShareOrigin(), { crewId, date: nextRunDate })}
                beforeUrl={() => resolvePublicCalendarShareUrl(crewId, { date: nextRunDate })}
                locale={locale}
                crewRegularInfo={summary || null}
                className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-2 text-[11px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-100 disabled:opacity-50"
              />
            ) : null}
            <button
              type="button"
              data-testid="regular-run-card-edit"
              onClick={onOpen}
              className="btn-ghost shrink-0 !h-8 !px-3 !py-0 !text-[11.5px] !font-extrabold"
            >
              {rr.editButton}
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/* ─────────────────────────── 설정 · 이번 주만 수정 모달 ─────────────────────────── */

type ModalProps = {
  request: RegularRunModalRequest | null;
  crewId: string;
  weekStart: string;
  schedule: CrewRegularRunSchedule;
  /** week 모드 대상 날짜의 현재 훈련표 행 (없으면 null) */
  day: TrainingDayView | null;
  onClose: () => void;
  onApplied: (bundle: TrainingWeekBundle) => void;
  onToast: (text: string, tone?: Tone) => void;
  /** 저장된 장소 칩 — 있으면 정기런 폼에서 바로 불러오기·저장 */
  places?: TrainingPlaceView[];
  /** 저장된 정기런 프리셋 칩 */
  presets?: TrainingPresetView[];
  /** 장소·프리셋 저장 후 서버가 돌려준 번들 반영 (없으면 onApplied 사용) */
  onBundle?: (bundle: TrainingWeekBundle) => void;
};

/** 모달은 열릴 때만 마운트한다 — 폼 초기값을 useState 초기화로 한 번에 잡기 위함(효과 내 setState 없음) */
export function RegularRunSettingsModal(props: ModalProps) {
  if (!props.request) return null;
  return <RegularRunModalBody {...props} request={props.request} />;
}

function RegularRunModalBody({
  request,
  crewId,
  weekStart,
  schedule,
  day,
  onClose,
  onApplied,
  onToast,
  places = [],
  presets = [],
  onBundle,
}: ModalProps & { request: RegularRunModalRequest }) {
  const { locale, m } = useI18n();
  const rr = m.regularRunEditor;
  const preset = request.preset ?? null;
  const dateKey = normalizeDateKey(request.dateKey ?? null);
  const showWeekTab = Boolean(dateKey);
  const [tab, setTab] = useState<"week" | "schedule">(request.mode === "week" && dateKey ? "week" : "schedule");
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // ── 매주 반복 설정 폼 — 현재 설정(있으면) + 편집기 초안(seed)으로 초기화 ──
  const base = normalizeCrewRegularRunSetting(schedule);
  const seed = request.seed ?? null;
  const seedWeekday = request.weekday;
  const initialWeekdays = (() => {
    if (seedWeekday != null && !base.weekdays.includes(seedWeekday)) {
      return [...base.weekdays, seedWeekday].sort((a, b) => a - b) as TrainingWeekday[];
    }
    return base.weekdays;
  })();
  const seedTime = seed ? (formatTrainingTimesLabel(seed.training_time).split(" · ")[0] ?? "") : "";
  // 처음 설정하는 크루는 「매주 정기런 자동 표시」를 켜진 상태로 시작한다 (이미 저장된 설정이 있으면 그 값을 그대로)
  const hasStoredConfig = Boolean(
    base.enabled ||
      base.weekdays.length > 0 ||
      base.time ||
      base.location ||
      base.title ||
      base.memo ||
      base.trainingSummary.trim() ||
      base.targetDistance ||
      base.targetPace ||
      base.repeatTraining,
  );
  const [enabled, setEnabled] = useState(seed || !hasStoredConfig ? true : base.enabled);
  const [weekdays, setWeekdays] = useState<TrainingWeekday[]>(initialWeekdays);
  const [time, setTime] = useState(preset ? (preset.training_time ?? "") : seed && !base.time ? seedTime : (base.time ?? ""));
  const [location, setLocation] = useState(preset ? preset.location_label : seed && !base.location ? seed.location_label : base.location);
  const [mapUrl, setMapUrl] = useState(preset ? preset.map_url : base.mapUrl);
  const [title, setTitle] = useState(preset ? preset.title : base.title);
  const [memo, setMemo] = useState(preset ? preset.memo : base.memo);
  const [repeatTraining, setRepeatTraining] = useState(preset ? preset.repeat_training : seed ? true : base.repeatTraining);
  const [summary, setSummary] = useState(preset ? preset.training_summary : seed && !base.trainingSummary ? seed.training_summary : base.trainingSummary);
  const [distance, setDistance] = useState(preset ? preset.target_distance : seed && !base.targetDistance ? seed.target_distance : base.targetDistance);
  const [pace, setPace] = useState(preset ? preset.target_pace : seed && !base.targetPace ? seed.target_pace : base.targetPace);
  const [presetName, setPresetName] = useState("");

  // ── 이번 주만 수정 폼 — 그 날짜의 현재 내용(없으면 매주 반복 기본값)으로 초기화 ──
  const initialWeek = (() => {
    const dayHasContent = day ? trainingDayHasContent(day) && !day.is_hidden : false;
    if (dateKey && dayHasContent && day && day.schedule_date === dateKey) {
      return {
        summary: day.training_summary,
        time: day.training_time ?? "",
        distance: day.target_distance,
        pace: day.target_pace,
        location: day.location_label,
        mapUrl: day.map_url ?? "",
      };
    }
    if (dateKey && isRegularRunScheduledOn(base, dateKey)) {
      const content = regularRunDefaultContent(base);
      return {
        summary: content.training_summary,
        time: content.training_time ?? "",
        distance: content.target_distance,
        pace: content.target_pace,
        location: content.location_label,
        mapUrl: content.map_url ?? "",
      };
    }
    // 휴런으로 건너뛴 날도 편집/휴런 취소 때 기본값을 보여 준다
    if (
      dateKey &&
      hasRecurringRegularRun(base) &&
      isRegularRunWeekday(base, trainingWeekdayOfDateKey(dateKey))
    ) {
      const content = regularRunDefaultContent(base);
      return {
        summary: content.training_summary,
        time: content.training_time ?? "",
        distance: content.target_distance,
        pace: content.target_pace,
        location: content.location_label,
        mapUrl: content.map_url ?? "",
      };
    }
    return { summary: "", time: "", distance: "", pace: "", location: "", mapUrl: "" };
  })();
  const [weekSummary, setWeekSummary] = useState(initialWeek.summary);
  const [weekTime, setWeekTime] = useState(initialWeek.time);
  const [weekDistance, setWeekDistance] = useState(initialWeek.distance);
  const [weekPace, setWeekPace] = useState(initialWeek.pace);
  const [weekLocation, setWeekLocation] = useState(initialWeek.location);
  const [weekMapUrl, setWeekMapUrl] = useState(initialWeek.mapUrl);

  const weekMode = tab === "week" && showWeekTab;
  const skippedThisDate = Boolean(dateKey && isRegularRunSkippedOn(schedule, dateKey));
  const dateLabel = formatDateWithWeekdayLabel(dateKey, locale) ?? dateKey ?? "";
  const weekdayForSchedule = request.weekday ?? (dateKey ? trainingWeekdayOfDateKey(dateKey) : null);

  function toggleWeekday(value: TrainingWeekday) {
    setWeekdays((cur) =>
      cur.includes(value)
        ? cur.filter((d) => d !== value)
        : ([...cur, value].sort((a, b) => a - b) as TrainingWeekday[]),
    );
  }

  function mapErrorMessage(code: "protocol" | "format"): string {
    return code === "protocol" ? rr.errMapLinkProtocol : rr.errMapLinkFormat;
  }

  function applyPresetFields(fields: {
    title: string;
    training_summary: string;
    training_time: string | null;
    target_distance: string;
    target_pace: string;
    location_label: string;
    map_url: string;
    memo: string;
    repeat_training: boolean;
  }) {
    if (weekMode) {
      setWeekSummary(fields.training_summary || fields.title);
      setWeekTime(fields.training_time ?? "");
      setWeekDistance(fields.target_distance);
      setWeekPace(fields.target_pace);
      setWeekLocation(fields.location_label);
      setWeekMapUrl(fields.map_url);
    } else {
      setTitle(fields.title);
      setSummary(fields.training_summary);
      setTime(fields.training_time ?? "");
      setDistance(fields.target_distance);
      setPace(fields.target_pace);
      setLocation(fields.location_label);
      setMapUrl(fields.map_url);
      setMemo(fields.memo);
      setRepeatTraining(fields.repeat_training);
    }
    setError(null);
  }

  function applyRegularPreset(next: TrainingPresetView) {
    applyPresetFields(next);
    onToast(formatMessage(rr.toastPresetLoaded, { name: next.name }), "ok");
  }

  function applyPlaceChip(place: TrainingPlaceView) {
    if (weekMode) {
      setWeekLocation(place.location_label);
      setWeekMapUrl(place.map_url);
    } else {
      setLocation(place.location_label);
      setMapUrl(place.map_url);
    }
    setError(null);
  }

  async function savePlaceFromModal() {
    const label = (weekMode ? weekLocation : location).trim();
    const rawMap = weekMode ? weekMapUrl : mapUrl;
    if (!label) {
      setError(rr.errPlaceName);
      return;
    }
    const mapCheck = normalizeMapLinkInput(rawMap);
    if (!mapCheck.ok) {
      setError(mapErrorMessage(mapCheck.code));
      return;
    }
    setError(null);
    setSaving("place");
    const result = await postTraining<{ duplicate?: boolean; updated?: boolean }>(
      crewId,
      { action: "save-place", weekStart, location_label: label, map_url: mapCheck.value },
      { request: rr.errRequest, network: rr.errNetwork },
    );
    setSaving(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.bundle) (onBundle ?? onApplied)(result.bundle);
    if (result.duplicate) onToast(formatMessage(rr.toastPlaceExists, { label }), "ok");
    else if (result.updated) onToast(formatMessage(rr.toastPlaceMapUpdated, { label }), "ok");
    else onToast(formatMessage(rr.toastPlaceSaved, { label }), "ok");
  }

  async function saveRegularPreset() {
    const name = presetName.trim();
    if (!name) {
      setError(rr.errPresetName);
      return;
    }
    const timeParsed = parseSmartTrainingTimes(time);
    if (!timeParsed.ok) {
      setError(timeParsed.code === "range" ? rr.errTimeRange : rr.errTimeFormat);
      return;
    }
    const mapCheck = normalizeMapLinkInput(mapUrl);
    if (!mapCheck.ok) {
      setError(mapErrorMessage(mapCheck.code));
      return;
    }
    setError(null);
    setSaving("preset");
    const result = await postTraining<{ overwritten?: boolean }>(
      crewId,
      {
        action: "save-preset",
        weekStart,
        name,
        kind: "regular",
        title: title.trim(),
        training_summary: summary.trim(),
        training_time: timeParsed.value,
        target_distance: distance.trim(),
        target_pace: pace.trim(),
        location_label: location.trim(),
        map_url: mapCheck.value,
        memo: memo.trim(),
        repeat_training: repeatTraining,
      },
      { request: rr.errRequest, network: rr.errNetwork },
    );
    setSaving(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.bundle) (onBundle ?? onApplied)(result.bundle);
    setPresetName("");
    onToast(formatMessage(result.overwritten ? rr.toastPresetOverwritten : rr.toastPresetSaved, { name }), "ok");
  }

  async function saveSchedule() {
    if (enabled && weekdays.length === 0) {
      setError(rr.errPickWeekday);
      return;
    }
    const timeParsed = parseSmartTrainingTimes(time);
    if (!timeParsed.ok) {
      setError(timeParsed.code === "range" ? rr.errTimeRange : rr.errTimeFormat);
      return;
    }
    const mapCheck = normalizeMapLinkInput(mapUrl);
    if (!mapCheck.ok) {
      setError(mapErrorMessage(mapCheck.code));
      return;
    }
    const timeRaw = timeParsed.value ?? "";
    setSaving("schedule");
    setError(null);
    const result = await postTraining(
      crewId,
      {
      action: "save-regular-run",
      weekStart,
      schedule: {
        enabled,
        weekdays,
        time: timeRaw,
        location: location.trim(),
        mapUrl: mapCheck.value,
        title: title.trim(),
        memo: memo.trim(),
        repeatTraining,
        trainingSummary: summary.trim(),
        targetDistance: distance.trim(),
        targetPace: pace.trim(),
        skippedDates: schedule.skippedDates,
      },
      },
      { request: rr.errRequest, network: rr.errNetwork },
    );
    setSaving(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.bundle) onApplied(result.bundle);
    const daysLabel = formatRegularRunWeekdaysLabel(weekdays, locale);
    onToast(
      enabled && weekdays.length > 0
        ? formatMessage(rr.toastSaved, { days: daysLabel, repeat: repeatTraining ? rr.toastRepeatSuffix : "" })
        : rr.toastOff,
    );
    onClose();
  }

  async function saveWeek() {
    if (!dateKey) return;
    const timeParsed = parseSmartTrainingTimes(weekTime);
    if (!timeParsed.ok) {
      setError(timeParsed.code === "range" ? rr.errTimeRange : rr.errTimeFormat);
      return;
    }
    const mapCheck = normalizeMapLinkInput(weekMapUrl);
    if (!mapCheck.ok) {
      setError(mapErrorMessage(mapCheck.code));
      return;
    }
    if (!weekSummary.trim()) {
      setError(rr.errSummary);
      return;
    }
    setSaving("week");
    setError(null);
    const result = await postTraining(
      crewId,
      {
      action: "save-regular-run-week",
      weekStart,
      scheduleDate: dateKey,
      training_summary: weekSummary.trim(),
      training_time: timeParsed.value ?? "",
      target_distance: weekDistance.trim(),
      target_pace: weekPace.trim(),
      location_label: weekLocation.trim(),
      map_url: mapCheck.value,
      },
      { request: rr.errRequest, network: rr.errNetwork },
    );
    setSaving(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.bundle) onApplied(result.bundle);
    onToast(rr.toastWeekSaved);
    onClose();
  }

  async function skipWeek(skip: boolean) {
    if (!dateKey) return;
    setSaving(skip ? "skip" : "unskip");
    setError(null);
    const result = await postTraining(
      crewId,
      {
        action: "skip-regular-run-week",
        weekStart,
        scheduleDate: dateKey,
        skip,
      },
      { request: rr.errRequest, network: rr.errNetwork },
    );
    setSaving(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.bundle) onApplied(result.bundle);
    onToast(skip ? rr.toastSkipped : rr.toastUnskipped);
    onClose();
  }

  return (
    <CrewModal
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !saving) onClose();
      }}
      title={weekMode ? rr.modalTitleWeek : rr.modalTitleSchedule}
      description={weekMode ? formatMessage(rr.descWeek, { date: dateLabel }) : rr.descSchedule}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-3" data-testid="regular-run-modal" data-mode={weekMode ? "week" : "schedule"}>
        {showWeekTab ? (
          <div
            className="grid grid-cols-2 gap-1 rounded-xl border border-sky-100 bg-sky-50/50 p-1"
            role="tablist"
            aria-label={rr.scopeAria}
          >
            <button
              type="button"
              role="tab"
              aria-selected={weekMode}
              data-testid="regular-run-week-tab"
              onClick={() => {
                setTab("week");
                setError(null);
              }}
              className={`h-9 rounded-lg text-[12px] font-extrabold transition ${
                weekMode ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:bg-white"
              }`}
            >
              {rr.tabWeek}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!weekMode}
              data-testid="regular-run-schedule-tab"
              onClick={() => {
                setTab("schedule");
                setError(null);
              }}
              className={`h-9 rounded-lg text-[12px] font-extrabold transition ${
                !weekMode ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:bg-white"
              }`}
            >
              {rr.tabSchedule}
            </button>
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            data-testid="regular-run-error"
            className="rounded-lg bg-red-50 px-2.5 py-1.5 text-[11.5px] font-bold text-red-600"
          >
            {error}
          </p>
        ) : null}

        {weekMode ? (
          <div className="space-y-2.5" data-testid="regular-run-week-form">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2">
              <span className="text-[12px] font-extrabold text-slate-700">📅 {dateLabel}</span>
              {skippedThisDate ? (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-extrabold text-amber-700">
                  {rr.chipSkipped}
                </span>
              ) : day?.is_projected_regular_run ? (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-700">
                  {rr.chipProjected}
                </span>
              ) : day?.regular_run_customized ? (
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-extrabold text-blue-700">
                  {rr.chipCustom}
                </span>
              ) : null}
            </div>

            <div>
              <label htmlFor="rr-week-summary" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                {rr.labelSummary}
              </label>
              <textarea
                id="rr-week-summary"
                data-testid="regular-run-week-summary-input"
                rows={3}
                className="field resize-y text-[13px]"
                placeholder={rr.phWeekSummary}
                maxLength={CREW_REGULAR_RUN_SUMMARY_MAX}
                value={weekSummary}
                onChange={(e) => setWeekSummary(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <SmartTimeInput
                testId="regular-run-week-time-input"
                ariaLabel={rr.ariaWeekTime}
                className="field text-[13px]"
                placeholder={rr.phWeekTime}
                value={weekTime}
                onChange={(next) => setWeekTime(next ?? "")}
                messages={{ format: rr.errTimeFormat, range: rr.errTimeRange }}
              />
              <input
                data-testid="regular-run-week-distance-input"
                aria-label={rr.ariaWeekDistance}
                className="field text-[13px]"
                placeholder={rr.phDistance}
                maxLength={CREW_REGULAR_RUN_DISTANCE_MAX}
                value={weekDistance}
                onChange={(e) => setWeekDistance(e.target.value)}
              />
              <input
                data-testid="regular-run-week-pace-input"
                aria-label={rr.ariaWeekPace}
                className="field col-span-2 text-[13px] sm:col-span-1"
                placeholder={rr.phPace}
                maxLength={CREW_REGULAR_RUN_PACE_MAX}
                value={weekPace}
                onChange={(e) => setWeekPace(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex min-w-0 items-stretch gap-1.5">
                <input
                  data-testid="regular-run-week-location-input"
                  aria-label={rr.ariaWeekLocation}
                  className="field min-w-0 flex-1 text-[13px]"
                  placeholder={rr.phWeekLocation}
                  maxLength={CREW_REGULAR_RUN_LOCATION_MAX}
                  value={weekLocation}
                  onChange={(e) => setWeekLocation(e.target.value)}
                />
                <button
                  type="button"
                  data-testid="regular-run-week-save-place"
                  className="btn-ghost shrink-0 whitespace-nowrap !px-2.5 !py-0 !text-[11.5px] !font-extrabold"
                  title={rr.savePlaceTitle}
                  disabled={saving != null || !weekLocation.trim()}
                  onClick={() => void savePlaceFromModal()}
                >
                  {saving === "place" ? m.common.saving : rr.savePlace}
                </button>
              </div>
              <MapLinkInput
                testId="regular-run-week-map-input"
                ariaLabel={rr.labelMap}
                className="field text-[13px]"
                placeholder={rr.phMap}
                value={weekMapUrl}
                onChange={setWeekMapUrl}
                messages={{ protocol: rr.errMapLinkProtocol, format: rr.errMapLinkFormat }}
              />
              {places.length > 0 ? (
                <div className="flex min-w-0 items-center gap-2" data-testid="regular-run-week-place-strip">
                  <span className="shrink-0 text-[10.5px] font-extrabold text-slate-400">{rr.savedPlaces}</span>
                  <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto px-0.5 py-0.5">
                    {places.map((place, index) => (
                      <button
                        key={place.id}
                        type="button"
                        data-testid={`regular-run-week-place-chip-${index}`}
                        className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-sky-200 bg-white px-2.5 text-[11px] font-extrabold text-slate-700 transition-colors hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 active:scale-95"
                        title={formatMessage(rr.placeChipTitle, { target: place.map_url || place.location_label })}
                        onClick={() => applyPlaceChip(place)}
                      >
                        📍 {place.location_label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            {presets.length > 0 ? (
              <div className="flex min-w-0 items-center gap-1.5" data-testid="regular-run-week-preset-strip">
                <span className="shrink-0 text-[10.5px] font-extrabold text-slate-400">{rr.presetHeading}</span>
                <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto px-0.5 py-0.5">
                  {presets.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`regular-run-week-preset-chip-${index}`}
                      className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-indigo-200 bg-white px-2.5 text-[11px] font-extrabold text-indigo-700 transition-colors hover:border-indigo-400 hover:bg-indigo-50 active:scale-95"
                      title={rr.presetChipTitle}
                      onClick={() => applyRegularPreset(item)}
                    >
                      {item.kind === "regular" ? "🏃" : "⚡"} {item.name}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {skippedThisDate ? (
                <button
                  type="button"
                  data-testid="regular-run-week-unskip-button"
                  className="btn-ghost !h-9 !px-3 !py-0 !text-[12px]"
                  disabled={saving != null}
                  onClick={() => void skipWeek(false)}
                >
                  {rr.unskip}
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="regular-run-week-skip-button"
                  className="btn-ghost !h-9 !px-3 !py-0 !text-[12px] !text-amber-700"
                  title={rr.skipTitle}
                  disabled={saving != null}
                  onClick={() => void skipWeek(true)}
                >
                  {rr.skip}
                </button>
              )}
              <button
                type="button"
                data-testid="regular-run-week-save-button"
                className="btn-primary !h-9 !px-3.5 !py-0 !text-[12px]"
                disabled={saving != null}
                onClick={() => void saveWeek()}
              >
                {saving === "week" ? m.common.saving : rr.saveWeek}
              </button>
            </div>
            <button
              type="button"
              data-testid="regular-run-week-to-schedule"
              className="w-full rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-2 text-[11.5px] font-extrabold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
              disabled={saving != null}
              onClick={() => {
                setTab("schedule");
                setError(null);
              }}
            >
              {rr.toSchedule}
            </button>
          </div>
        ) : (
          <div className="space-y-3" data-testid="regular-run-schedule-form">
            {/* ON/OFF 토글 */}
            <label
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition ${
                enabled ? "border-emerald-300 bg-emerald-50/60" : "border-sky-100 bg-sky-50/40"
              }`}
            >
              <span className="min-w-0">
                <span className="block text-[12.5px] font-extrabold text-slate-800">{rr.enabledTitle}</span>
                <span className="mt-0.5 block text-[11px] font-semibold text-slate-500">
                  {rr.enabledDesc}
                </span>
              </span>
              <input
                type="checkbox"
                data-testid="regular-run-enabled-toggle"
                className="h-5 w-5 shrink-0 accent-emerald-600"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
            </label>

            {/* 요일 복수 선택 */}
            <div>
              <p className="mb-1 text-[11.5px] font-extrabold text-slate-700">
                {rr.weekdaysLabel} <span className="font-bold text-slate-400">{rr.weekdaysHint}</span>
              </p>
              <div className="flex items-center gap-1.5" role="group" aria-label={rr.weekdaysAria}>
                {trainingWeekdayLabels(locale).map((label, i) => {
                  const active = weekdays.includes(i as TrainingWeekday);
                  return (
                    <button
                      key={label}
                      type="button"
                      data-testid={`regular-run-weekday-${i}`}
                      aria-pressed={active}
                      onClick={() => toggleWeekday(i as TrainingWeekday)}
                      className={`h-10 flex-1 rounded-xl border text-[13px] font-extrabold transition active:scale-95 ${
                        active
                          ? "border-emerald-500 bg-emerald-500 text-white shadow-sm"
                          : "border-sky-100 bg-white text-slate-500 hover:border-emerald-300 hover:text-emerald-700"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="rr-time" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                  {rr.labelTime}
                </label>
                <SmartTimeInput
                  id="rr-time"
                  testId="regular-run-time-input"
                  className="field text-[13px]"
                  placeholder={rr.phTime}
                  value={time}
                  onChange={(next) => setTime(next ?? "")}
                  messages={{ format: rr.errTimeFormat, range: rr.errTimeRange }}
                />
              </div>
              <div>
                <label htmlFor="rr-location" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                  {rr.labelLocation} <span className="font-bold text-slate-400">{rr.optional}</span>
                </label>
                <input
                  id="rr-location"
                  data-testid="regular-run-location-input"
                  className="field text-[13px]"
                  placeholder={rr.phLocation}
                  maxLength={CREW_REGULAR_RUN_LOCATION_MAX}
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex min-w-0 items-stretch gap-1.5">
                <MapLinkInput
                  testId="regular-run-map-input"
                  ariaLabel={rr.labelMap}
                  className="field min-w-0 flex-1 text-[13px]"
                  placeholder={rr.phMap}
                  value={mapUrl}
                  onChange={setMapUrl}
                  messages={{ protocol: rr.errMapLinkProtocol, format: rr.errMapLinkFormat }}
                />
                <button
                  type="button"
                  data-testid="regular-run-save-place"
                  className="btn-ghost shrink-0 whitespace-nowrap !px-2.5 !py-0 !text-[11.5px] !font-extrabold"
                  title={rr.savePlaceTitle}
                  disabled={saving != null || !location.trim()}
                  onClick={() => void savePlaceFromModal()}
                >
                  {saving === "place" ? m.common.saving : rr.savePlace}
                </button>
              </div>
              {places.length > 0 ? (
                <div className="flex min-w-0 items-center gap-2" data-testid="regular-run-place-strip">
                  <span className="shrink-0 text-[10.5px] font-extrabold text-slate-400">{rr.savedPlaces}</span>
                  <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto px-0.5 py-0.5">
                    {places.map((place, index) => (
                      <button
                        key={place.id}
                        type="button"
                        data-testid={`regular-run-place-chip-${index}`}
                        className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-sky-200 bg-white px-2.5 text-[11px] font-extrabold text-slate-700 transition-colors hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 active:scale-95"
                        title={formatMessage(rr.placeChipTitle, { target: place.map_url || place.location_label })}
                        onClick={() => applyPlaceChip(place)}
                      >
                        📍 {place.location_label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="rr-title" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                  {rr.labelTitle} <span className="font-bold text-slate-400">{rr.optional}</span>
                </label>
                <input
                  id="rr-title"
                  data-testid="regular-run-title-input"
                  className="field text-[13px]"
                  placeholder={rr.phTitle}
                  maxLength={CREW_REGULAR_RUN_TITLE_MAX}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="rr-memo" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                  {rr.labelMemo} <span className="font-bold text-slate-400">{rr.optional}</span>
                </label>
                <input
                  id="rr-memo"
                  data-testid="regular-run-memo-input"
                  className="field text-[13px]"
                  placeholder={rr.phMemo}
                  maxLength={CREW_REGULAR_RUN_MEMO_MAX}
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                />
              </div>
            </div>

            {/* 매주 같은 훈련 반복 + 훈련 프로그램 */}
            <div className="rounded-xl border border-sky-100 bg-sky-50/30 p-2.5">
              <label
                className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 transition ${
                  repeatTraining ? "border-emerald-300 bg-emerald-50/70" : "border-sky-100 bg-white"
                }`}
              >
                <input
                  type="checkbox"
                  data-testid="regular-run-repeat-training-toggle"
                  className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600"
                  checked={repeatTraining}
                  onChange={(e) => setRepeatTraining(e.target.checked)}
                />
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-extrabold text-slate-800">{rr.repeatTitle}</span>
                  <span className="mt-0.5 block text-[11px] font-semibold leading-snug text-slate-500">
                    {rr.repeatDesc}
                  </span>
                </span>
              </label>

              <div className={`mt-2 space-y-2 ${repeatTraining ? "" : "opacity-75"}`}>
                <textarea
                  data-testid="regular-run-summary-input"
                  aria-label={rr.ariaRepeatSummary}
                  rows={2}
                  className="field resize-y text-[13px]"
                  placeholder={rr.phRepeatSummary}
                  maxLength={CREW_REGULAR_RUN_SUMMARY_MAX}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    data-testid="regular-run-distance-input"
                    aria-label={rr.ariaRepeatDistance}
                    className="field text-[13px]"
                    placeholder={rr.phDistance}
                    maxLength={CREW_REGULAR_RUN_DISTANCE_MAX}
                    value={distance}
                    onChange={(e) => setDistance(e.target.value)}
                  />
                  <input
                    data-testid="regular-run-pace-input"
                    aria-label={rr.ariaRepeatPace}
                    className="field text-[13px]"
                    placeholder={rr.phPace}
                    maxLength={CREW_REGULAR_RUN_PACE_MAX}
                    value={pace}
                    onChange={(e) => setPace(e.target.value)}
                  />
                </div>
                {!repeatTraining ? (
                  <p className="text-[10.5px] font-semibold leading-snug text-slate-400">
                    {rr.repeatOffNote}
                  </p>
                ) : null}
              </div>
            </div>

            {hasRecurringRegularRun(schedule) ? (
              <p className="text-[11px] font-semibold text-slate-500">
                {formatMessage(rr.appliedNow, { summary: describeRegularRunSchedule(schedule, locale) })}
                {weekdayForSchedule != null && !weekdays.includes(weekdayForSchedule)
                  ? formatMessage(rr.excludedDay, { day: trainingWeekdayLabel(weekdayForSchedule, locale) })
                  : ""}
              </p>
            ) : null}

            {/* 정기런 프리셋 — 이름 붙여 저장, 1탭 불러오기(같은 이름으로 저장하면 덮어쓰기) */}
            <div className="space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-2.5" data-testid="regular-run-preset-box">
              <p className="text-[11.5px] font-extrabold text-indigo-700">{rr.presetHeading}</p>
              {presets.length > 0 ? (
                <div className="no-scrollbar flex min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto px-0.5 py-0.5" data-testid="regular-run-preset-strip">
                  {presets.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`regular-run-preset-chip-${index}`}
                      className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-indigo-200 bg-white px-2.5 text-[11px] font-extrabold text-indigo-700 transition-colors hover:border-indigo-400 hover:bg-indigo-50 active:scale-95"
                      title={rr.presetChipTitle}
                      onClick={() => applyRegularPreset(item)}
                    >
                      {item.kind === "regular" ? "🏃" : "⚡"} {item.name}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="flex min-w-0 gap-1.5">
                <input
                  data-testid="regular-run-preset-name-input"
                  aria-label={rr.ariaPresetName}
                  className="field min-w-0 flex-1 !py-1.5 !text-[12.5px]"
                  placeholder={rr.presetNamePh}
                  maxLength={40}
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void saveRegularPreset();
                    }
                  }}
                />
                <button
                  type="button"
                  data-testid="regular-run-preset-save-btn"
                  className="btn-primary shrink-0 whitespace-nowrap !px-3 !py-1.5 !text-[11.5px]"
                  disabled={saving != null || !presetName.trim()}
                  onClick={() => void saveRegularPreset()}
                >
                  {saving === "preset" ? m.common.saving : rr.presetSaveBtn}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                className="btn-ghost !h-9 !px-3.5 !py-0 !text-[12px]"
                disabled={saving != null}
                onClick={() => onClose()}
              >
                {m.common.cancel}
              </button>
              <button
                type="button"
                data-testid="regular-run-save-button"
                className="btn-primary !h-9 !px-4 !py-0 !text-[12px]"
                disabled={saving != null}
                onClick={() => void saveSchedule()}
              >
                {saving === "schedule" ? m.common.saving : rr.saveSchedule}
              </button>
            </div>
          </div>
        )}
      </div>
    </CrewModal>
  );
}
