"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { CrewModal } from "@/components/crew-modal";
import {
  RegularRunCard,
  RegularRunSettingsModal,
  type RegularRunModalRequest,
} from "@/components/crew-regular-run-editor";
import { ShareLinkButton } from "@/components/share-link-button";
import { buildAttendanceChecklist } from "@/lib/crew-attendance-sync";
import {
  hasRecurringRegularRun,
  isRegularRunScheduledOn,
  isRegularRunWeekday,
  type CrewRegularRunSchedule,
} from "@/lib/crew-regular-run";
import { formatKstDateTime } from "@/lib/kst";
import { buildTrainingShareUrl, clientShareOrigin } from "@/lib/share-links";
import {
  TRAINING_WEEKDAY_LABELS,
  addDays,
  formatDateWithWeekdayLabel,
  formatTrainingTimesLabel,
  getMondayKeyForDateKey,
  isTrainingDayVotable,
  mergeDaysIntoWeek,
  normalizeDateKey,
  trainingDayHasContent,
  type TrainingDayInput,
  type TrainingDayView,
  type TrainingPlaceView,
  type TrainingSignup,
  type TrainingSnapshotView,
  type TrainingWeekBundle,
  type TrainingWeekday,
} from "@/lib/training-shared";

type Message = { type: "ok" | "err"; text: string } | null;

function roleBadgeLabel(role: string): string | null {
  if (role === "owner") return "크루장";
  if (role === "manager") return "운영진";
  return null;
}

type DeleteTarget =
  | { kind: "snapshot"; id: string; name: string; isTemplate: boolean }
  | { kind: "place"; id: string; name: string };

function draftFromBundle(bundle: TrainingWeekBundle): TrainingDayInput[] {
  return mergeDaysIntoWeek(bundle.days, bundle.weekStart);
}

/** 훈련표 행(화면 모델) → 편집기 초안 요일 */
function draftDayFromView(day: TrainingDayView, scheduleDate: string | null): TrainingDayInput {
  return {
    weekday: day.weekday,
    schedule_date: scheduleDate ?? day.schedule_date,
    training_summary: day.training_summary,
    training_time: day.training_time,
    target_distance: day.target_distance,
    target_pace: day.target_pace,
    location_label: day.location_label,
    map_url: day.map_url,
    is_hidden: day.is_hidden,
    is_regular_run: day.is_regular_run,
  };
}

/** 초안 요일이 이전 화면과 같은지 (편집기에서 손댔는지) 비교하는 지문 */
function draftDayFingerprint(day: {
  training_summary?: string | null;
  training_time?: string | null;
  target_distance?: string | null;
  target_pace?: string | null;
  location_label?: string | null;
  map_url?: string | null;
  is_hidden?: boolean | null;
  is_regular_run?: boolean | null;
}): string {
  return JSON.stringify([
    (day.training_summary ?? "").trim(),
    day.training_time ?? null,
    (day.target_distance ?? "").trim(),
    (day.target_pace ?? "").trim(),
    (day.location_label ?? "").trim(),
    (day.map_url ?? "").trim(),
    Boolean(day.is_hidden),
    Boolean(day.is_regular_run),
  ]);
}

function restLabel(day: TrainingDayView): string {
  if (day.is_hidden) return "휴식";
  if (day.training_summary.trim() && !isTrainingDayVotable(day)) return "휴식";
  return "일정 없음";
}

function ParticipationToggle({
  active,
  pending,
  disabled,
  onToggle,
  testId,
}: {
  active: boolean;
  pending: boolean;
  disabled: boolean;
  onToggle: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={active ? "참여 취소" : "참여하기"}
      data-testid={testId}
      disabled={disabled || pending}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      className={`relative h-8 w-[5.1rem] shrink-0 rounded-full border p-0.5 transition-all duration-300 ${
        active
          ? "border-blue-400 bg-blue-50 shadow-[0_6px_16px_-8px_rgba(37,99,235,0.7)]"
          : "border-sky-200 bg-slate-50"
      } ${disabled || pending ? "opacity-60" : ""}`}
    >
      <span
        className={`pointer-events-none absolute bottom-0.5 top-0.5 w-[calc(50%-2px)] rounded-full transition-all duration-300 ease-out ${
          active ? "left-0.5 bg-gradient-to-r from-blue-600 to-sky-500" : "left-[calc(50%)] bg-white shadow-sm"
        }`}
      />
      <span className="relative z-10 grid h-full grid-cols-2 text-[10.5px] font-extrabold leading-none">
        <span className={`flex items-center justify-center transition-colors ${active ? "text-white" : "text-slate-400"}`}>
          참여
        </span>
        <span className={`flex items-center justify-center transition-colors ${active ? "text-slate-400" : "text-blue-700"}`}>
          취소
        </span>
      </span>
      {pending ? (
        <span className="absolute inset-0 flex items-center justify-center rounded-full bg-white/60 text-[10px] font-bold text-blue-700">
          처리 중
        </span>
      ) : null}
    </button>
  );
}

export function CrewTrainingBoard({
  initialBundle,
  guestLoginHref,
  weekHrefBase,
  initialEditDate,
  focusDate = null,
}: {
  initialBundle: TrainingWeekBundle;
  /** 비로그인 공개 미리보기 — 참여 토글 대신 로그인 후 참여 링크를 보여 준다 */
  guestLoginHref?: string;
  /** 공유 링크(/t/{crewCode}, 직렬화 가능한 문자열) — 주차 이동을 서버 페이지 링크로 처리한다 */
  weekHrefBase?: string;
  /** 캘린더에서 「수정」으로 들어올 때 — 그 날짜(YYYY-MM-DD)의 정기런 수정 모달을 바로 연다 */
  initialEditDate?: string | null;
  /** 딥링크 — ?date=YYYY-MM-DD 그 날 카드로 바로 스크롤·강조 */
  focusDate?: string | null;
}) {
  const crewId = initialBundle.crewId;
  const isGuest = Boolean(guestLoginHref);
  const [bundle, setBundle] = useState<TrainingWeekBundle>(initialBundle);
  const [draft, setDraft] = useState<TrainingDayInput[]>(() => draftFromBundle(initialBundle));
  const [dirty, setDirty] = useState(false);
  // 매주 정기런 고정 설정 · 이번 주만 수정 모달
  //  · 캘린더 「수정」 직행(?editDate=)은 하이드레이션 뒤에 연다 — 서버 렌더에 없는 body 포털 모달을
  //    첫 클라이언트 렌더에서 바로 그리면 하이드레이션 불일치(React #418)가 난다(다른 모달처럼 마운트 후 열기)
  const [regularRunModal, setRegularRunModal] = useState<RegularRunModalRequest | null>(null);
  useEffect(() => {
    const dateKey = normalizeDateKey(initialEditDate ?? null);
    if (!dateKey || !initialBundle.canEdit) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRegularRunModal({ mode: "week", dateKey });
  }, [initialEditDate, initialBundle.canEdit]);
  const [loadingWeek, setLoadingWeek] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [participantDayId, setParticipantDayId] = useState<string | null>(null);
  const [attendanceDayId, setAttendanceDayId] = useState<string | null>(null);
  const [staffMemberId, setStaffMemberId] = useState("");
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [loadPrevOpen, setLoadPrevOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  // 훈련표 간소화 — 요일 행은 한 줄 요약, 누른 요일만 펼쳐서 편집
  const [openEditorDay, setOpenEditorDay] = useState<TrainingWeekday | null>(null);
  // 앞면(크루원 화면 · 참여) ↔ 뒷면(운영진 편집) 카드 전환 — 운영진만 ↻ 편집 버튼으로 뒤집는다
  const [view, setView] = useState<"front" | "back">("front");
  const [libraryOpen, setLibraryOpen] = useState(false);
  // 저장된 훈련 아코디언 내부 탭 — 장소 · 훈련 세트 · 지난 주간
  const [libraryTab, setLibraryTab] = useState<"places" | "templates" | "weeks">("places");
  // 저장된 장소 탭 — 추가/수정 입력과 [장소만 넣기] 대상 요일
  const [newPlaceLabel, setNewPlaceLabel] = useState("");
  const [newPlaceMap, setNewPlaceMap] = useState("");
  const [editingPlaceId, setEditingPlaceId] = useState<string | null>(null);
  const [editPlaceLabel, setEditPlaceLabel] = useState("");
  const [editPlaceMap, setEditPlaceMap] = useState("");
  const [placeTargetDay, setPlaceTargetDay] = useState<TrainingWeekday | null>(null);
  // 장소 저장·불러오기 등 짧은 성공/오류 알림 — 상단 고정 플로팅 토스트(2.4초)
  const [toast, setToast] = useState<{ seq: number; tone: "ok" | "err"; text: string } | null>(null);
  const toastSeqRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );

  function showToast(text: string, tone: "ok" | "err" = "ok") {
    toastSeqRef.current += 1;
    setToast({ seq: toastSeqRef.current, tone, text });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2400);
  }

  /** 주간 훈련표 공유 링크 — 크루 + 주차(+ 특정 날짜) 직행 링크. 카톡 공지용이라 항상 공식 주소(crewone.co.kr) 기준 */
  function trainingShareUrl(date?: string | null): string {
    return buildTrainingShareUrl(clientShareOrigin(), {
      crewCode: bundle.crewCode,
      crewId: bundle.crewId,
      weekStart: bundle.weekStart,
      date: date ?? null,
    });
  }

  const canEdit = bundle.canEdit;
  // 공유 링크(/t/{crewCode}/{week}) 에서는 주차 이동을 서버 페이지 링크로 (클라이언트 함수 prop 전달 불가 → base 문자열로 받는다)
  const weekHrefFor = (ws: string) => `${weekHrefBase}/${ws}`;
  const currentWeekStart = getMondayKeyForDateKey(bundle.currentWeekStart);
  const participantDay = participantDayId ? bundle.days.find((d) => d.id === participantDayId) ?? null : null;

  const addableMembers = useMemo(() => {
    if (!participantDay) return bundle.members;
    const signed = new Set(participantDay.signups.map((s) => s.member_id));
    return bundle.members.filter((m) => !signed.has(m.id));
  }, [bundle.members, participantDay]);

  function showMessage(type: Message) {
    setMessage(type);
  }

  async function post<T extends Record<string, unknown>>(payload: Record<string, unknown>): Promise<
    { ok: true } & T | { ok: false; error: string }
  > {
    try {
      const res = await fetch("/api/crew/training", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, ...payload }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        return { ok: false, error: typeof data.error === "string" ? data.error : "요청을 처리하지 못했습니다." };
      }
      return data as { ok: true } & T;
    } catch {
      return { ok: false, error: "네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요." };
    }
  }

  function patchDay(dayId: string, patch: Partial<TrainingDayView>) {
    setBundle((prev) =>
      prev
        ? {
            ...prev,
            days: prev.days.map((d) => (d.id === dayId ? { ...d, ...patch } : d)),
          }
        : prev,
    );
  }

  /** 요일 기준 패치 — 저장된 행 id 가 없는 가상 정기런 날(참여 신청 때 서버가 행을 쓰기 전)에도 바로 반영 */
  function patchDayFor(dayRef: { id: string | null; weekday: TrainingWeekday }, patch: Partial<TrainingDayView>) {
    setBundle((prev) =>
      prev
        ? {
            ...prev,
            days: prev.days.map((d) => {
              if (dayRef.id && d.id === dayRef.id) return { ...d, ...patch };
              if (!dayRef.id && d.weekday === dayRef.weekday) return { ...d, ...patch };
              return d;
            }),
          }
        : prev,
    );
  }

  /**
   * 정기런 모달 저장 결과 반영 — 저장 안 한 편집이 있는 요일은 그대로 두고,
   * 손대지 않은 요일만 새 번들 내용으로 맞춘다.
   */
  function applyRegularRunBundle(next: TrainingWeekBundle) {
    const prev = bundle;
    setBundle(next);
    if (!dirty) {
      setDraft(draftFromBundle(next));
      return;
    }
    setDraft((current) =>
      current.map((d) => {
        const prevDay = prev.days.find((pd) => pd.weekday === d.weekday);
        const nextDay = next.days.find((nd) => nd.weekday === d.weekday);
        if (!nextDay) return d;
        if (prevDay && draftDayFingerprint(d) !== draftDayFingerprint(prevDay)) return d;
        return draftDayFromView(nextDay, d.schedule_date);
      }),
    );
  }

  /** 크루원 화면의 「수정」 버튼 — 정기런 날은 정기런 모달, 일반 훈련 날은 편집기 그 요일을 펼친다 */
  function editScheduleDay(day: TrainingDayView) {
    if (day.is_regular_run || day.is_projected_regular_run || day.regular_run_alongside || day.regular_run_skipped) {
      setRegularRunModal({ mode: "week", dateKey: day.schedule_date ?? undefined });
      return;
    }
    setView("back");
    setOpenEditorDay(day.weekday);
    window.setTimeout(() => {
      document
        .querySelector(`[data-testid="editor-day-${day.weekday}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  }

  /** 편집기 — 「매주 이 요일 고정」 원터치 토글 (처음 설정이면 지금 편집 중인 요일 내용을 기본값으로 함께 저장) */
  async function quickToggleWeeklyFix(day: TrainingDayInput) {
    if (!canEdit || !day.schedule_date) return;
    const schedule = bundle.regularRun;
    const isFixed = hasRecurringRegularRun(schedule) && isRegularRunWeekday(schedule, day.weekday);
    const nextWeekdays = isFixed
      ? schedule.weekdays.filter((w) => w !== day.weekday)
      : ([...schedule.weekdays, day.weekday].sort((a, b) => a - b) as TrainingWeekday[]);
    // 처음 설정하는 경우 — 지금 편집 중인 요일 내용을 기본값으로 함께 저장한다
    const firstTime =
      !isFixed &&
      !hasRecurringRegularRun(schedule) &&
      !schedule.time &&
      !schedule.location &&
      !schedule.trainingSummary.trim();
    const timeFromDay = formatTrainingTimesLabel(day.training_time).split(" · ")[0] ?? "";
    setBusy(`weekly-fix-${day.weekday}`);
    const result = await post<{ bundle: TrainingWeekBundle }>({
      action: "save-regular-run",
      weekStart: bundle.weekStart,
      schedule: {
        enabled: isFixed ? schedule.enabled && nextWeekdays.length > 0 : true,
        weekdays: nextWeekdays,
        time: firstTime ? timeFromDay : (schedule.time ?? ""),
        location: firstTime ? day.location_label : schedule.location,
        title: schedule.title,
        memo: schedule.memo,
        repeatTraining: firstTime ? Boolean(day.training_summary.trim()) : schedule.repeatTraining,
        trainingSummary: firstTime ? day.training_summary : schedule.trainingSummary,
        targetDistance: firstTime ? day.target_distance : schedule.targetDistance,
        targetPace: firstTime ? day.target_pace : schedule.targetPace,
        skippedDates: schedule.skippedDates,
      },
    });
    setBusy(null);
    if (!result.ok) {
      showMessage({ type: "err", text: result.error });
      return;
    }
    applyRegularRunBundle(result.bundle);
    showToast(
      isFixed
        ? `🔁 ${TRAINING_WEEKDAY_LABELS[day.weekday]}요일을 매주 정기런에서 뺐어요`
        : `🔁 매주 ${TRAINING_WEEKDAY_LABELS[day.weekday]}요일 정기런으로 고정했어요 · 이제 매주 자동으로 떠요`,
    );
  }

  async function goWeek(targetWeekStart: string) {
    if (loadingWeek) return;
    if (dirty && canEdit) {
      const ok = window.confirm("저장하지 않은 훈련표 수정 내용이 있어요. 다른 주로 이동할까요?");
      if (!ok) return;
    }
    setLoadingWeek(true);
    setMessage(null);
    try {
      const res = await fetch(
        `/api/crew/training?crewId=${encodeURIComponent(crewId)}&week=${encodeURIComponent(targetWeekStart)}`,
        { cache: "no-store" },
      );
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; bundle?: TrainingWeekBundle; error?: string };
      if (!res.ok || !data.bundle) {
        setMessage({ type: "err", text: data.error ?? "주간 훈련표를 불러오지 못했습니다." });
        return;
      }
      setBundle(data.bundle);
      setDraft(draftFromBundle(data.bundle));
      setDirty(false);
      setParticipantDayId(null);
    } catch {
      setMessage({ type: "err", text: "주간 훈련표를 불러오지 못했습니다." });
    } finally {
      setLoadingWeek(false);
    }
  }

  function updateDay(weekday: TrainingWeekday, patch: Partial<TrainingDayInput>) {
    setDraft((current) => current.map((day) => (day.weekday === weekday ? { ...day, ...patch } : day)));
    setDirty(true);
  }

  function applyLibraryBundle(next: TrainingWeekBundle) {
    setBundle((prev) => ({ ...prev, library: next.library }));
  }

  function applyPlace(weekday: TrainingWeekday, place: TrainingPlaceView, options?: { fromLibrary?: boolean }) {
    // 훈련명·시간·목표 등 다른 칸은 건드리지 않고 장소(이름 + 지도 링크)만 채운다
    updateDay(weekday, { location_label: place.location_label, map_url: place.map_url });
    if (options?.fromLibrary) {
      setOpenEditorDay(weekday);
      window.setTimeout(() => {
        document
          .querySelector(`[data-testid="editor-day-body-${weekday}"]`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 80);
    }
    showToast(`📍 ${TRAINING_WEEKDAY_LABELS[weekday]}요일에 장소만 불러왔어요 · [${place.location_label}]`);
  }

  async function savePlaceForDay(day: TrainingDayInput) {
    const label = day.location_label.trim();
    if (!label) {
      showToast("장소 이름을 먼저 입력해 주세요.", "err");
      return;
    }
    setBusy(`place-${day.weekday}`);
    const result = await post<{
      bundle: TrainingWeekBundle;
      place: TrainingPlaceView;
      duplicate: boolean;
      updated: boolean;
    }>({
      action: "save-place",
      location_label: label,
      map_url: day.map_url.trim(),
      weekStart: bundle.weekStart,
    });
    setBusy(null);
    if (!result.ok) {
      showToast(result.error, "err");
      return;
    }
    applyLibraryBundle(result.bundle);
    if (result.duplicate) showToast(`이미 저장된 장소예요 · [${label}]`);
    else if (result.updated) showToast(`📍 [${label}] 지도 링크를 업데이트했어요`);
    else showToast(`📍 [${label}] 장소를 따로 저장했어요 · 다른 요일에서 불러올 수 있어요`);
  }

  async function addPlaceFromLibrary() {
    const label = newPlaceLabel.trim();
    if (!label) {
      showToast("장소 이름을 입력해 주세요.", "err");
      return;
    }
    setBusy("place-new");
    const result = await post<{
      bundle: TrainingWeekBundle;
      place: TrainingPlaceView;
      duplicate: boolean;
      updated: boolean;
    }>({
      action: "save-place",
      location_label: label,
      map_url: newPlaceMap.trim(),
      weekStart: bundle.weekStart,
    });
    setBusy(null);
    if (!result.ok) {
      showToast(result.error, "err");
      return;
    }
    applyLibraryBundle(result.bundle);
    setNewPlaceLabel("");
    setNewPlaceMap("");
    if (result.duplicate) showToast(`이미 저장된 장소예요 · [${label}]`);
    else if (result.updated) showToast(`📍 [${label}] 지도 링크를 업데이트했어요`);
    else showToast(`📍 [${label}] 장소를 저장했어요`);
  }

  function startEditPlace(place: TrainingPlaceView) {
    setEditingPlaceId(place.id);
    setEditPlaceLabel(place.location_label);
    setEditPlaceMap(place.map_url);
  }

  function cancelEditPlace() {
    setEditingPlaceId(null);
    setEditPlaceLabel("");
    setEditPlaceMap("");
  }

  async function saveEditPlace(place: TrainingPlaceView) {
    const label = editPlaceLabel.trim();
    if (!label) {
      showToast("장소 이름을 입력해 주세요.", "err");
      return;
    }
    setBusy(`place-edit-${place.id}`);
    const result = await post<{ bundle: TrainingWeekBundle; place: TrainingPlaceView }>({
      action: "update-place",
      placeId: place.id,
      location_label: label,
      map_url: editPlaceMap.trim(),
      weekStart: bundle.weekStart,
    });
    setBusy(null);
    if (!result.ok) {
      showToast(result.error, "err");
      return;
    }
    applyLibraryBundle(result.bundle);
    cancelEditPlace();
    showToast(`📍 [${label}] 장소를 수정했어요`);
  }

  const recentWeeks = useMemo(() => {
    if (bundle.recentWeeks.length > 0) return bundle.recentWeeks;
    return bundle.previousWritten
      ? [
          {
            weekStart: bundle.previousWritten.weekStart,
            weekLabel: bundle.previousWritten.weekLabel,
            days: bundle.previousWritten.days,
          },
        ]
      : [];
  }, [bundle.recentWeeks, bundle.previousWritten]);

  function applyRecentWeek(week: TrainingWeekBundle["recentWeeks"][number]) {
    setDraft(mergeDaysIntoWeek(week.days, bundle.weekStart));
    setDirty(true);
    setLoadPrevOpen(false);
    const first = week.days.find((d) => trainingDayHasContent(d));
    setOpenEditorDay(first ? first.weekday : null);
    showMessage({
      type: "ok",
      text: `[${week.weekLabel}] 훈련을 불러왔어요 · [훈련표 저장]을 눌러 이번 주에 반영하세요.`,
    });
  }

  function loadSnapshot(snapshot: TrainingSnapshotView) {
    setDraft(mergeDaysIntoWeek(snapshot.days, bundle.weekStart));
    setDirty(true);
    const first = snapshot.days.find((d) => trainingDayHasContent(d));
    setOpenEditorDay(first ? first.weekday : null);
    setMessage({
      type: "ok",
      text: `[${snapshot.name}] 훈련을 불러왔어요 · [훈련표 저장]을 누르면 이번 주에 반영됩니다.`,
    });
  }

  async function saveWeek() {
    setBusy("save-week");
    const result = await post<{ bundle: TrainingWeekBundle }>({
      action: "save-week",
      weekStart: bundle.weekStart,
      days: draft,
    });
    setBusy(null);
    if (!result.ok) {
      showMessage({ type: "err", text: result.error });
      return;
    }
    setBundle(result.bundle);
    setDraft(draftFromBundle(result.bundle));
    setDirty(false);
    showMessage({ type: "ok", text: "주간 훈련표를 저장했습니다. 크루원 화면에 바로 반영됩니다." });
  }

  async function saveTemplate() {
    const name = templateName.trim();
    if (!name) {
      showMessage({ type: "err", text: "훈련 세트 이름을 입력해주세요." });
      return;
    }
    setBusy("save-template");
    const result = await post<{ bundle: TrainingWeekBundle }>({
      action: "save-template",
      name,
      days: draft,
      weekStart: bundle.weekStart,
    });
    setBusy(null);
    if (!result.ok) {
      showMessage({ type: "err", text: result.error });
      return;
    }
    setBundle((prev) => ({ ...prev, library: result.bundle.library }));
    setTemplateModalOpen(false);
    setTemplateName("");
    showMessage({ type: "ok", text: `[${name}] 훈련 세트를 저장했습니다.` });
  }

  async function confirmDelete() {
    const target = deleteTarget;
    if (!target) return;
    setBusy("delete");
    const result =
      target.kind === "snapshot"
        ? await post<{ bundle: TrainingWeekBundle }>({ action: "delete-snapshot", snapshotId: target.id })
        : await post<{ bundle: TrainingWeekBundle }>({ action: "delete-place", placeId: target.id });
    setBusy(null);
    if (!result.ok) {
      setDeleteTarget(null);
      showMessage({ type: "err", text: result.error });
      return;
    }
    setBundle((prev) => ({ ...prev, library: result.bundle.library }));
    setDeleteTarget(null);
    if (target.kind === "place") {
      if (editingPlaceId === target.id) cancelEditPlace();
      showToast(`[${target.name}] 장소를 삭제했어요`);
    } else {
      showMessage({ type: "ok", text: "저장된 훈련 항목을 삭제했습니다." });
    }
  }

  async function toggleSignup(day: TrainingDayView) {
    if (!day.id && !day.is_projected_regular_run) return;
    const busyKey = `signup-${day.id ?? day.schedule_date ?? day.weekday}`;
    setBusy(busyKey);
    const result = await post<{ signedUp: boolean; signupCount: number; signups: TrainingSignup[]; dayId?: string }>({
      action: "toggle-signup",
      ...(day.id ? { dayId: day.id } : { scheduleDate: day.schedule_date }),
    });
    setBusy(null);
    if (!result.ok) {
      showMessage({ type: "err", text: result.error });
      return;
    }
    const patch: Partial<TrainingDayView> = {
      is_signed_up: result.signedUp,
      signup_count: result.signupCount,
      signups: result.signups,
    };
    if (result.dayId && !day.id) {
      // 가상 정기런 날을 누르면 서버가 그 날짜 행을 처음 만든다 — 이제 실제 행 id 로 이어서 쓴다
      patch.id = result.dayId;
      patch.is_projected_regular_run = false;
      patch.regular_run_customized = false;
    }
    patchDayFor(day, patch);
    showMessage({
      type: "ok",
      text: result.signedUp
        ? `${day.weekday_label}요일 훈련에 참여 신청했습니다.`
        : `${day.weekday_label}요일 훈련 참여를 취소했습니다.`,
    });
  }

  async function staffAddSignup(day: TrainingDayView, memberId: string) {
    if (!day.id || !memberId) return;
    setBusy(`staff-add-${day.id}`);
    const result = await post<{ alreadySignedUp: boolean; signupCount: number; signups: TrainingSignup[] }>({
      action: "staff-add-signup",
      dayId: day.id,
      memberId,
    });
    setBusy(null);
    if (!result.ok) {
      showMessage({ type: "err", text: result.error });
      return;
    }
    patchDay(day.id, { signup_count: result.signupCount, signups: result.signups });
    setStaffMemberId("");
    showMessage({ type: "ok", text: result.alreadySignedUp ? "이미 참여 중인 크루원입니다." : "참여자로 추가했습니다." });
  }

  async function staffRemoveSignup(day: TrainingDayView, memberId: string) {
    if (!day.id) return;
    setBusy(`staff-remove-${day.id}-${memberId}`);
    const result = await post<{ signupCount: number; signups: TrainingSignup[] }>({
      action: "staff-remove-signup",
      dayId: day.id,
      memberId,
    });
    setBusy(null);
    if (!result.ok) {
      showMessage({ type: "err", text: result.error });
      return;
    }
    patchDay(day.id, { signup_count: result.signupCount, signups: result.signups });
    showMessage({ type: "ok", text: "참여자를 삭제했습니다." });
  }

  async function toggleAttendance(day: TrainingDayView, memberId: string) {
    if (!day.id) return;
    const prev = day.attended_member_ids;
    const wasAttended = prev.includes(memberId);
    // 낙관적 반영 — 클릭 즉시 출석 인정/취소가 보인다
    patchDay(day.id, {
      attended_member_ids: wasAttended ? prev.filter((id) => id !== memberId) : [...prev, memberId],
    });
    const key = `attendance-${day.id}-${memberId}`;
    setBusy(key);
    setMessage(null);
    const result = await post<{ attended: boolean; attendedMemberIds: string[] }>({
      action: "toggle-attendance",
      dayId: day.id,
      memberId,
    });
    setBusy(null);
    if (!result.ok) {
      patchDay(day.id, { attended_member_ids: prev });
      showMessage({ type: "err", text: result.error });
      return;
    }
    patchDay(day.id, { attended_member_ids: result.attendedMemberIds });
    showMessage({
      type: "ok",
      text: result.attended ? "✅ 출석을 복구했습니다." : "출석을 취소했습니다 — 결석으로 처리됐어요.",
    });
  }

  const visibleDays = bundle.days.filter((day) => isTrainingDayVotable(day));
  // 저장된 행이 없어도 매주 정기런 가상 전개 날(또는 이번 주 휴런 표시)이 있으면 훈련 일정이 있는 주로 본다
  const hasAnySchedule = bundle.days.some(
    (day) => day.id !== null || isTrainingDayVotable(day) || Boolean(day.regular_run_skipped),
  );
  const mySignedCount = visibleDays.filter((d) => d.is_signed_up).length;

  // 딥링크(?date=YYYY-MM-DD) — 그 날 카드로 스크롤하고 강조한다
  const focusWeekday: TrainingWeekday | null = useMemo(() => {
    if (!focusDate) return null;
    const hit = bundle.days.find((d) => d.schedule_date === focusDate);
    return hit ? hit.weekday : null;
  }, [focusDate, bundle.days]);
  useEffect(() => {
    if (focusWeekday === null) return;
    const timer = window.setTimeout(() => {
      const el = document.querySelector(`[data-testid="view-day-${focusWeekday}"]`);
      if (el && "scrollIntoView" in el) {
        (el as HTMLElement).scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [focusWeekday]);

  // 출석 관리 체크리스트 모달 (운영진) — 못 누르고 온 크루원 출석 추가 · 안 온 크루원 출석 제외
  const attendanceDay = attendanceDayId ? bundle.days.find((d) => d.id === attendanceDayId) ?? null : null;
  const attendanceChecklist = attendanceDay
    ? buildAttendanceChecklist({
        members: bundle.members,
        signedUpMemberIds: attendanceDay.signups.map((s) => s.member_id),
        attendedMemberIds: attendanceDay.attended_member_ids,
      })
    : [];
  // 저장된 장소 [장소만 넣기] 대상 요일 — 직접 고른 요일이 없으면 현재 펼쳐진 요일(없으면 월요일)
  const libraryTargetDay: TrainingWeekday = placeTargetDay ?? openEditorDay ?? 0;

  const contentDayCount = bundle.days.filter((d) => trainingDayHasContent(d)).length;
  const totalSignups = visibleDays.reduce((n, d) => n + d.signup_count, 0);

  return (
    <div className="space-y-4">
      {/* 헤더 — 제목 · 크루명 · 주차 이동 · 공유 링크(모두) · 편집 전환(운영진) */}
      <section className="panel p-3.5 sm:p-4" data-testid="training-board">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h1 className="text-[19px] font-extrabold tracking-tight text-slate-900 sm:text-[21px]">🏃 주간 훈련표</h1>
            <span
              data-testid="training-crew-name"
              className="inline-flex max-w-full items-center truncate rounded-full border border-blue-100 bg-blue-50 px-2.5 py-1 text-[11.5px] font-extrabold text-blue-700"
            >
              {bundle.crewName}
            </span>
            <span
              data-testid="week-label"
              className="inline-flex items-center rounded-lg border border-sky-100 bg-sky-50 px-2.5 py-1 text-[12px] font-extrabold tabular-nums text-slate-800"
            >
              📅 {bundle.weekLabel}
            </span>
            {bundle.isCurrentWeek ? (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-700">이번 주</span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1" role="group" aria-label="주차 이동">
              {weekHrefBase ? (
                <>
                  <Link
                    data-testid="week-prev"
                    className="btn-ghost !h-8 !px-2.5 !py-0 !text-[11.5px]"
                    href={weekHrefFor(addDays(bundle.weekStart, -7))}
                    scroll={false}
                  >
                    ◀ 지난주
                  </Link>
                  <Link
                    data-testid="week-today"
                    aria-current={bundle.isCurrentWeek ? "date" : undefined}
                    className={`inline-flex h-8 items-center whitespace-nowrap rounded-xl border px-2.5 text-[11.5px] font-extrabold transition-colors ${
                      bundle.isCurrentWeek
                        ? "border-blue-500 bg-blue-600 text-white shadow-sm"
                        : "border-sky-100 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50"
                    }`}
                    href={weekHrefFor(currentWeekStart)}
                    scroll={false}
                  >
                    이번주
                  </Link>
                  <Link
                    data-testid="week-next"
                    className="btn-ghost !h-8 !px-2.5 !py-0 !text-[11.5px]"
                    href={weekHrefFor(addDays(bundle.weekStart, 7))}
                    scroll={false}
                  >
                    다음주 ▶
                  </Link>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="week-prev"
                    className="btn-ghost !h-8 !px-2.5 !py-0 !text-[11.5px]"
                    disabled={loadingWeek}
                    onClick={() => goWeek(addDays(bundle.weekStart, -7))}
                  >
                    ◀ 지난주
                  </button>
                  <button
                    type="button"
                    data-testid="week-today"
                    aria-current={bundle.isCurrentWeek ? "date" : undefined}
                    className={`h-8 whitespace-nowrap rounded-xl border px-2.5 text-[11.5px] font-extrabold transition-colors ${
                      bundle.isCurrentWeek
                        ? "border-blue-500 bg-blue-600 text-white shadow-sm"
                        : "border-sky-100 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50"
                    }`}
                    disabled={loadingWeek}
                    onClick={() => goWeek(currentWeekStart)}
                  >
                    이번주
                  </button>
                  <button
                    type="button"
                    data-testid="week-next"
                    className="btn-ghost !h-8 !px-2.5 !py-0 !text-[11.5px]"
                    disabled={loadingWeek}
                    onClick={() => goWeek(addDays(bundle.weekStart, 7))}
                  >
                    다음주 ▶
                  </button>
                </>
              )}
            </div>
            {canEdit ? (
              <button
                type="button"
                data-testid="training-view-flip-button"
                data-view={view}
                aria-label={view === "front" ? "편집 화면으로 뒤집기" : "크루원 화면으로 돌아가기"}
                title={view === "front" ? "뒤집어서 훈련표 편집하기" : "크루원 화면으로 돌아가기"}
                aria-pressed={view === "back"}
                onClick={() => setView((v) => (v === "front" ? "back" : "front"))}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-extrabold transition active:scale-95 ${
                  view === "back"
                    ? "border-blue-500 bg-blue-600 text-white shadow-sm"
                    : "border-sky-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700"
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                  <path d="M21 3v6h-6" />
                </svg>
                {view === "front" ? "편집" : "크루원 화면"}
              </button>
            ) : null}
          </div>
        </div>

        {/* 공유 링크 — 이 크루·이 주차 직행 링크 복사(모두) · 모바일 공유 시트(지원 기기) — 공용 ShareLinkButton */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-sky-50 pt-2.5">
          <ShareLinkButton
            testId="training-share-button"
            url={trainingShareUrl()}
            label="🔗 링크 복사"
            title="이 크루·이 주차 주간 훈련표 링크 복사"
            nativeShare
            nativeTestId="training-share-native-button"
            nativeLabel="📤 공유 시트"
            shareTitle={`${bundle.crewName} ${bundle.weekLabel} 주간 훈련표`}
            shareText="눌러서 일정 확인하고 정기런 참여하기"
            className="inline-flex h-8 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 px-2.5 text-[11.5px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-100 disabled:opacity-50"
            nativeClassName="btn-ghost !h-8 !px-2.5 !py-0 !text-[11.5px]"
          />
          <span className="ml-auto text-[10.5px] font-bold text-slate-400" aria-live="polite">
            {loadingWeek ? (
              <span data-testid="training-week-loading" className="text-blue-700">
                불러오는 중…
              </span>
            ) : (
              <>
                {contentDayCount}일 입력 · 참여 {totalSignups}명
              </>
            )}
          </span>
        </div>

        {message ? (
          <div
            data-testid="training-message"
            role={message.type === "err" ? "alert" : "status"}
            className={`mt-2 rounded-lg px-2.5 py-1.5 text-[11.5px] font-bold ${
              message.type === "ok" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600"
            }`}
          >
            {message.text}
          </div>
        ) : null}
      </section>

      {/* 매주 정기런 카드 — 고정 요일·시간·장소·매주 같은 훈련 반복 설정 (운영진: 설정/수정 · 크루원: 읽기 전용) */}
      <RegularRunCard
        schedule={bundle.regularRun}
        canEdit={canEdit}
        onOpen={() => setRegularRunModal({ mode: "schedule" })}
      />

      {/* 카드 뒷면(크루장·운영진·총관리자 전용) — 요일별 편집기 · 장소 저장/불러오기 · 저장된 훈련 · 훈련표 저장 */}
      {canEdit && view === "back" ? (
        <div className="board-flip-scene" data-testid="training-card" data-view="back">
          <div className="space-y-4">
            <section className="board-flip-card board-flip-in-back space-y-1.5" data-testid="training-editor">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="load-last-week"
                  className="btn-ghost !h-8 !px-2.5 !py-0 !text-[11.5px]"
                  disabled={recentWeeks.length === 0 || busy === "save-week"}
                  title={recentWeeks.length > 0 ? "최근 작성된 훈련 주차를 골라 불러오기" : "불러올 지난 훈련이 없습니다"}
                  onClick={() => setLoadPrevOpen(true)}
                >
                  📋 지난 훈련
                </button>
                <button
                  type="button"
                  data-testid="open-template-modal"
                  className="btn-ghost !h-8 !px-2.5 !py-0 !text-[11.5px]"
                  disabled={busy === "save-week"}
                  onClick={() => {
                    setTemplateName("");
                    setTemplateModalOpen(true);
                  }}
                >
                  💾 세트 저장
                </button>
                <button
                  type="button"
                  data-testid="save-week-top"
                  className="btn-primary !h-8 !px-3.5 !py-0 !text-[12px]"
                  disabled={busy === "save-week"}
                  onClick={saveWeek}
                >
                  {busy === "save-week" ? "저장 중…" : "💾 훈련표 저장"}
                </button>
                {dirty ? <span className="text-[11px] font-bold text-amber-600">● 저장 안 한 변경</span> : null}
                <span className="ml-auto text-[10.5px] font-bold text-slate-400">
                  {contentDayCount}일 입력 · 참여 {totalSignups}명
                </span>
              </div>
              <h2 className="px-0.5 text-[12px] font-extrabold text-slate-600">
                ✏️ 훈련 입력 <span className="font-bold text-slate-400">· 요일을 눌러 펼치기</span>
              </h2>
          {draft.map((day) => {
            const savedDay = bundle.days.find((d) => d.weekday === day.weekday);
            const signups = savedDay?.signups ?? [];
            const places = bundle.library.places;
            const savePlaceBusy = busy === `place-${day.weekday}`;
            const isOpen = openEditorDay === day.weekday;
            const hasContent = trainingDayHasContent(day);
            const firstLine = day.training_summary.trim().split("\n")[0] ?? "";
            const timeText = formatTrainingTimesLabel(day.training_time);
            const weeklyFixed = hasRecurringRegularRun(bundle.regularRun) && isRegularRunWeekday(bundle.regularRun, day.weekday);
            const weeklyScheduledDate = Boolean(day.schedule_date && isRegularRunScheduledOn(bundle.regularRun, day.schedule_date));
            return (
              <div
                key={day.weekday}
                data-testid={`editor-day-${day.weekday}`}
                data-open={isOpen ? "true" : "false"}
                className={`panel overflow-hidden !p-0 ${day.is_hidden ? "border-dashed opacity-80" : ""}`}
              >
                <button
                  type="button"
                  data-testid={`editor-day-toggle-${day.weekday}`}
                  aria-expanded={isOpen}
                  onClick={() => setOpenEditorDay(isOpen ? null : day.weekday)}
                  className="flex w-full items-center gap-2 px-2.5 py-2 text-left transition-colors hover:bg-sky-50/60"
                >
                  <span
                    className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[12px] font-extrabold text-white ${
                      day.is_regular_run ? "bg-emerald-600" : hasContent ? "bg-blue-600" : "bg-slate-300"
                    }`}
                  >
                    {TRAINING_WEEKDAY_LABELS[day.weekday]}
                  </span>
                  <span className="w-9 shrink-0 text-[11px] font-bold tabular-nums text-slate-500">
                    {day.schedule_date ? day.schedule_date.slice(5).replace("-", ".") : ""}
                  </span>
                  {day.is_regular_run ? (
                    <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                      🏃 정기런
                    </span>
                  ) : null}
                  {weeklyFixed ? (
                    <span
                      data-testid={`editor-day-weekly-${day.weekday}`}
                      className="shrink-0 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-extrabold text-blue-700"
                    >
                      🔁 매주
                    </span>
                  ) : null}
                  {savedDay?.regular_run_skipped ? (
                    <span
                      data-testid={`editor-day-skipped-${day.weekday}`}
                      className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-700"
                    >
                      휴런
                    </span>
                  ) : null}
                  {day.is_hidden ? (
                    <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-500">숨김</span>
                  ) : null}
                  <span
                    className={`min-w-0 flex-1 truncate text-[13px] font-extrabold ${
                      hasContent ? "text-slate-900" : "font-bold text-slate-300"
                    }`}
                  >
                    {hasContent ? firstLine || "훈련" : "훈련 없음 · 눌러서 입력"}
                  </span>
                  {timeText ? (
                    <span className="hidden shrink-0 text-[11px] font-bold tabular-nums text-blue-700 sm:inline">🕒 {timeText}</span>
                  ) : null}
                  {day.target_distance ? (
                    <span className="hidden shrink-0 text-[11px] font-bold text-slate-500 md:inline">🎯 {day.target_distance}</span>
                  ) : null}
                  {savedDay?.id ? (
                    <span className="shrink-0 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10.5px] font-extrabold text-blue-700">
                      👥 {signups.length}
                    </span>
                  ) : null}
                  <span className="shrink-0 text-[11px] text-slate-400" aria-hidden="true">
                    {isOpen ? "▲" : "✎"}
                  </span>
                </button>

                {isOpen ? (
                  <div
                    className="space-y-2 border-t border-sky-100 bg-sky-50/20 px-2.5 pt-2.5 pb-2.5"
                    data-testid={`editor-day-body-${day.weekday}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11.5px] font-bold tabular-nums text-slate-500">
                        {formatDateWithWeekdayLabel(day.schedule_date) ?? ""}
                      </span>
                      <div className="flex items-center gap-3">
                        <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] font-bold text-emerald-700">
                          <input
                            type="checkbox"
                            data-testid={`day-regular-${day.weekday}`}
                            className="h-3.5 w-3.5 accent-emerald-600"
                            checked={day.is_regular_run}
                            onChange={(e) => updateDay(day.weekday, { is_regular_run: e.target.checked })}
                          />
                          🏃 정기런
                        </label>
                        <label
                          className="flex cursor-pointer items-center gap-1.5 text-[11.5px] font-bold text-blue-700"
                          title="매주 이 요일을 정기런으로 고정 (매주 정기런 설정에 바로 저장)"
                        >
                          <input
                            type="checkbox"
                            data-testid={`day-weekly-fix-${day.weekday}`}
                            className="h-3.5 w-3.5 accent-blue-600"
                            checked={weeklyFixed}
                            disabled={busy === `weekly-fix-${day.weekday}`}
                            onChange={() => void quickToggleWeeklyFix(day)}
                          />
                          🔁 매주 이 요일 고정
                        </label>
                        <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] font-semibold text-slate-500">
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 accent-blue-600"
                            checked={day.is_hidden}
                            onChange={(e) => updateDay(day.weekday, { is_hidden: e.target.checked })}
                          />
                          회원에게 숨김
                        </label>
                      </div>
                    </div>

                    {weeklyScheduledDate ? (
                      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-emerald-100 bg-emerald-50/60 px-2.5 py-1.5">
                        <span className="text-[10.5px] font-bold text-emerald-800">
                          🔁 매주 정기런 요일 · 여기서 고치고 [훈련표 저장]하면 이번 주만 바뀌어요
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            data-testid={`editor-day-week-settings-${day.weekday}`}
                            className="rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[10.5px] font-extrabold text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-50"
                            onClick={() =>
                              setRegularRunModal({
                                mode: "week",
                                dateKey: day.schedule_date ?? undefined,
                              })
                            }
                          >
                            ✏️ 이번 주만 수정 · 휴런
                          </button>
                          <button
                            type="button"
                            data-testid={`editor-day-schedule-settings-${day.weekday}`}
                            className="rounded-lg border border-blue-200 bg-white px-2 py-1 text-[10.5px] font-extrabold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
                            onClick={() =>
                              setRegularRunModal({
                                mode: "schedule",
                                weekday: day.weekday,
                                seed: day,
                              })
                            }
                          >
                            🔁 매주 반복 설정
                          </button>
                        </div>
                      </div>
                    ) : null}

                    <div className="space-y-2">
                      <textarea
                        data-testid={`day-summary-${day.weekday}`}
                        aria-label={`${TRAINING_WEEKDAY_LABELS[day.weekday]}요일 훈련 내용`}
                        rows={2}
                        className="field resize-y text-[13px]"
                        placeholder="훈련 내용 (예: 10km 빌드업 — 워밍업 2km + 6km 템포 + 쿨다운)"
                        value={day.training_summary}
                        onChange={(e) => updateDay(day.weekday, { training_summary: e.target.value })}
                      />
                      <div className="grid gap-2 sm:grid-cols-3">
                        <input
                          data-testid={`day-time-${day.weekday}`}
                          aria-label={`${TRAINING_WEEKDAY_LABELS[day.weekday]}요일 훈련 시간`}
                          className="field text-[13px]"
                          placeholder="시간 (예: 19:00)"
                          value={day.training_time ?? ""}
                          onChange={(e) => updateDay(day.weekday, { training_time: e.target.value || null })}
                        />
                        <input
                          data-testid={`day-distance-${day.weekday}`}
                          aria-label={`${TRAINING_WEEKDAY_LABELS[day.weekday]}요일 목표 거리`}
                          className="field text-[13px]"
                          placeholder="목표 거리 (예: 10km)"
                          value={day.target_distance}
                          onChange={(e) => updateDay(day.weekday, { target_distance: e.target.value })}
                        />
                        <input
                          data-testid={`day-pace-${day.weekday}`}
                          aria-label={`${TRAINING_WEEKDAY_LABELS[day.weekday]}요일 목표 페이스`}
                          className="field text-[13px]"
                          placeholder="목표 페이스 (예: 5'30&quot;/km)"
                          value={day.target_pace}
                          onChange={(e) => updateDay(day.weekday, { target_pace: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="flex min-w-0 items-stretch gap-1.5">
                            <input
                              data-testid={`day-location-${day.weekday}`}
                              aria-label={`${TRAINING_WEEKDAY_LABELS[day.weekday]}요일 집결 장소`}
                              className="field min-w-0 flex-1 text-[13px]"
                              placeholder="📍 집결 장소 (예: 여의도 한강공원)"
                              value={day.location_label}
                              onChange={(e) => updateDay(day.weekday, { location_label: e.target.value })}
                            />
                            <button
                              type="button"
                              data-testid={`save-place-${day.weekday}`}
                              className="btn-ghost shrink-0 whitespace-nowrap !px-2.5 !py-0 !text-[11.5px] !font-extrabold"
                              disabled={savePlaceBusy || !day.location_label.trim()}
                              title="이 장소를 따로 저장해 다른 요일에서 장소만 불러올 수 있어요"
                              onClick={() => savePlaceForDay(day)}
                            >
                              {savePlaceBusy ? "저장 중…" : "📍 장소 저장"}
                            </button>
                          </div>
                          <input
                            data-testid={`day-map-${day.weekday}`}
                            aria-label={`${TRAINING_WEEKDAY_LABELS[day.weekday]}요일 지도 URL`}
                            className="field text-[13px]"
                            placeholder="네이버 지도 URL 또는 검색어 (선택)"
                            value={day.map_url}
                            onChange={(e) => updateDay(day.weekday, { map_url: e.target.value })}
                          />
                        </div>

                        {places.length > 0 ? (
                          <div className="flex min-w-0 items-center gap-2" data-testid={`place-strip-${day.weekday}`}>
                            <span className="shrink-0 text-[10.5px] font-extrabold text-slate-400">
                              저장된 장소
                            </span>
                            <div
                              data-testid={`place-chip-row-${day.weekday}`}
                              className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto scroll-smooth px-0.5 py-0.5 [overflow-anchor:none]"
                            >
                              {places.map((place, index) => (
                                <button
                                  key={place.id}
                                  type="button"
                                  data-testid={`place-chip-${day.weekday}-${index}`}
                                  className="inline-flex h-7 shrink-0 snap-start items-center gap-1 whitespace-nowrap rounded-full border border-sky-200 bg-white px-2.5 text-[11px] font-extrabold text-slate-700 transition-colors hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 active:scale-95"
                                  title={`${place.map_url || place.location_label} — 누르면 장소만 채워요`}
                                  onClick={() => applyPlace(day.weekday, place)}
                                >
                                  📍 {place.location_label}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <p className="text-[10.5px] font-semibold text-slate-400">
                            💡 [📍 장소 저장]을 누르면 여기에 쌓이고, 다른 요일에서 한 번에 장소만 불러올 수 있어요.
                          </p>
                        )}
                      </div>

                      {savedDay?.id && signups.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-sky-50/70 px-2 py-1.5">
                          <span className="text-[10.5px] font-bold text-slate-500">참여</span>
                          {signups.map((s) => (
                            <span
                              key={s.member_id}
                              className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-1.5 py-0.5 text-[10.5px] font-bold text-slate-700"
                            >
                              {s.member_name}
                              <button
                                type="button"
                                aria-label={`${s.member_name} 참여 삭제`}
                                disabled={busy === `staff-remove-${savedDay.id}-${s.member_id}`}
                                className="text-slate-400 hover:text-red-500"
                                onClick={() => staffRemoveSignup(savedDay, s.member_id)}
                              >
                                ✕
                              </button>
                            </span>
                          ))}
                          {day.is_regular_run ? (
                            <span className="ml-auto text-[10px] font-bold text-emerald-700">
                              참여 신청 = 자동 출석 · 취소는 👥에서
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}

          <div className="flex items-center justify-end gap-2 pt-1">
            {dirty ? <span className="text-[11px] font-bold text-amber-600">● 저장하지 않은 변경 사항</span> : null}
            <button
              type="button"
              data-testid="save-week-bottom"
              className="btn-primary !h-8 !px-3.5 !py-0 !text-[12px]"
              disabled={busy === "save-week"}
              onClick={saveWeek}
            >
              {busy === "save-week" ? "저장 중…" : "💾 훈련표 저장"}
            </button>
          </div>
            </section>
          </div>
        </div>
      ) : null}

      {/* 카드 앞면(기본) — 크루원 화면(일정 확인 + 참여/취소). 운영진은 ↻ 편집 버튼으로 뒤집는다 */}
      {!canEdit || view === "front" ? (
        <div className="board-flip-scene" data-testid="training-card" data-view="front">
          <section
            className={`space-y-1.5 board-flip-card ${canEdit ? "board-flip-in-front" : ""}`}
            data-testid="training-week-view"
          >
          {!hasAnySchedule ? (
            <div className="panel p-6 text-center">
              <p className="text-[13.5px] font-bold text-slate-900">이번 주에 등록된 훈련 일정이 없어요.</p>
              <p className="mt-0.5 text-[12px] text-slate-500">크루장·운영진이 훈련표를 올리면 여기에 보여요.</p>
            </div>
          ) : (
            bundle.days.map((day) => {
              if (!isTrainingDayVotable(day)) {
                const skippedRegular = Boolean(day.regular_run_skipped);
                return (
                  <div
                    key={`rest-${day.weekday}`}
                    data-testid={`view-day-${day.weekday}`}
                    data-skipped-regular={skippedRegular ? "true" : "false"}
                    className={`flex items-center gap-2 rounded-xl border border-dashed px-2.5 py-1.5 ${
                      skippedRegular ? "border-emerald-200 bg-emerald-50/40" : "border-sky-100 bg-white/60"
                    }`}
                  >
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-extrabold ${
                        skippedRegular ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      {day.weekday_label}
                    </span>
                    <span className="w-9 text-[10.5px] font-semibold tabular-nums text-slate-400">
                      {day.schedule_date ? day.schedule_date.slice(5).replace("-", ".") : ""}
                    </span>
                    {skippedRegular ? (
                      <span
                        data-testid={`view-day-skipped-${day.weekday}`}
                        className="min-w-0 flex-1 truncate text-[11.5px] font-extrabold text-emerald-700"
                      >
                        🏃 정기런 · 이번 주 휴런
                      </span>
                    ) : (
                      <span className="text-[11.5px] text-slate-400">{restLabel(day)}</span>
                    )}
                    {canEdit && skippedRegular ? (
                      <button
                        type="button"
                        data-testid={`view-day-edit-${day.weekday}`}
                        onClick={() =>
                          setRegularRunModal({ mode: "week", dateKey: day.schedule_date ?? undefined })
                        }
                        className="ml-auto shrink-0 rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[11px] font-extrabold text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-50"
                      >
                        수정
                      </button>
                    ) : null}
                  </div>
                );
              }
              const pending = busy === `signup-${day.id ?? day.schedule_date ?? day.weekday}`;
              const timesLabel = formatTrainingTimesLabel(day.training_time);
              const firstLine = day.training_summary.trim().split("\n")[0] ?? "";
              return (
                <div
                  key={`day-${day.weekday}`}
                  data-testid={`view-day-${day.weekday}`}
                  data-focused={focusWeekday === day.weekday ? "true" : undefined}
                  className={`panel overflow-hidden !p-0 ${focusWeekday === day.weekday ? "ring-2 ring-blue-400 " : ""}${
                    day.is_regular_run ? "border-emerald-200" : ""
                  }`}
                >
                  <div className="flex items-center gap-2 px-2.5 py-2">
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-start gap-2 text-left"
                      onClick={() => {
                        if (!isGuest && day.id) setParticipantDayId(day.id);
                      }}
                      aria-label={isGuest ? `${day.weekday_label}요일 훈련 일정` : `${day.weekday_label}요일 훈련 참여자 보기`}
                    >
                      <span className="flex w-8 shrink-0 flex-col items-center">
                        <span
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-[12px] font-extrabold text-white ${
                            day.is_regular_run ? "bg-emerald-600" : "bg-blue-600"
                          }`}
                        >
                          {day.weekday_label}
                        </span>
                        <span className="mt-0.5 text-[9.5px] font-bold tabular-nums text-slate-400">
                          {day.schedule_date ? day.schedule_date.slice(5).replace("-", ".") : ""}
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        {day.is_regular_run ? (
                          <span className="flex flex-wrap items-center gap-1">
                            <span
                              data-testid={`view-day-regular-${day.weekday}`}
                              className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700"
                            >
                              🏃 정기런
                            </span>
                            {day.is_projected_regular_run ? (
                              <span
                                data-testid={`view-day-recurring-${day.weekday}`}
                                className="shrink-0 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-extrabold text-blue-700"
                              >
                                🔁 매주
                              </span>
                            ) : null}
                            {day.regular_run_customized ? (
                              <span
                                data-testid={`view-day-customized-${day.weekday}`}
                                className="shrink-0 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-extrabold text-indigo-700"
                              >
                                이번 주만 수정
                              </span>
                            ) : null}
                            {day.regular_run_skipped ? (
                              <span
                                data-testid={`view-day-skipped-${day.weekday}`}
                                className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-700"
                              >
                                🚫 정기런 휴런
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                        <span
                          className={`block text-[13.5px] font-extrabold leading-snug text-slate-900 ${
                            day.is_regular_run ? "mt-1 line-clamp-3 whitespace-pre-line" : "truncate"
                          }`}
                          title={day.training_summary}
                        >
                          {day.is_regular_run ? day.training_summary.trim() : firstLine}
                        </span>
                        {timesLabel || day.target_distance || day.target_pace || day.location_label ? (
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-bold text-slate-500">
                            {timesLabel ? <span className="tabular-nums text-blue-700">🕒 {timesLabel}</span> : null}
                            {day.target_distance ? <span>🎯 {day.target_distance}</span> : null}
                            {day.target_pace ? <span>⚡ {day.target_pace}</span> : null}
                            {day.location_label ? (
                              <span className="inline-flex min-w-0 items-center gap-1">
                                <span className="truncate">📍 {day.location_label}</span>
                                {day.map_href ? (
                                  <a
                                    href={day.map_href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="shrink-0 text-[10.5px] font-bold text-blue-600 hover:underline"
                                  >
                                    위치 ↗
                                  </a>
                                ) : null}
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] font-bold">
                          <span className={day.signup_count > 0 ? "text-blue-700" : "text-slate-400"}>
                            👥 {day.signup_count}명 참여
                          </span>
                          {day.signups.length > 0 ? (
                            <span className="min-w-0 max-w-full truncate font-semibold text-slate-500">
                              {day.signups.map((s) => s.member_name).join(", ")}
                            </span>
                          ) : null}
                          {day.is_regular_run ? (
                            <span
                              data-testid={`view-day-attendance-${day.weekday}`}
                              className={day.attended_member_ids.length > 0 ? "text-emerald-700" : "text-emerald-600/80"}
                            >
                              ✅ 출석 {day.attended_member_ids.length}명
                            </span>
                          ) : null}
                        </span>
                        {day.regular_run_alongside ? (
                          <span
                            data-testid={`view-day-alongside-${day.weekday}`}
                            className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] font-extrabold text-emerald-700"
                          >
                            <span className="rounded-full bg-emerald-50 px-1.5 py-0.5">🏃 정기런</span>
                            {day.regular_run_alongside.time ? (
                              <span className="tabular-nums">🕒 {day.regular_run_alongside.time}</span>
                            ) : null}
                            {day.regular_run_alongside.location ? (
                              <span>📍 {day.regular_run_alongside.location}</span>
                            ) : null}
                          </span>
                        ) : null}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <ShareLinkButton
                        testId={`day-share-${day.weekday}`}
                        url={trainingShareUrl(day.schedule_date)}
                        label="🔗"
                        title={`${day.weekday_label}요일(${day.schedule_date ?? ""}) 카톡용 링크 복사`}
                        shareTitle={`${bundle.crewName} ${day.schedule_date_label ?? bundle.weekLabel} 주간 훈련표`}
                        shareText="눌러서 일정 확인하고 정기런 참여하기"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sky-200 bg-white text-[13px] leading-none text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
                      />
                      {isGuest && guestLoginHref ? (
                        <Link
                          href={guestLoginHref}
                          data-testid={`signup-login-${day.weekday}`}
                          aria-label={`${day.weekday_label}요일 훈련 참여하려면 로그인`}
                          className="inline-flex h-8 shrink-0 items-center justify-center rounded-full border border-blue-400 bg-blue-50 px-3 text-[11px] font-extrabold text-blue-700 transition hover:bg-blue-100"
                        >
                          참여
                        </Link>
                      ) : (
                        <ParticipationToggle
                          testId={`signup-toggle-${day.weekday}`}
                          active={day.is_signed_up}
                          pending={pending}
                          disabled={!day.id && !day.is_projected_regular_run}
                          onToggle={() => toggleSignup(day)}
                        />
                      )}
                      {canEdit ? (
                        <button
                          type="button"
                          data-testid={`view-day-edit-${day.weekday}`}
                          aria-label={`${day.weekday_label}요일 일정 수정`}
                          onClick={(event) => {
                            event.stopPropagation();
                            editScheduleDay(day);
                          }}
                          className="inline-flex h-6 w-[5.1rem] items-center justify-center rounded-lg border border-sky-200 bg-white text-[10.5px] font-extrabold text-slate-600 transition hover:border-blue-300 hover:text-blue-700"
                        >
                          ✏️ 수정
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {canEdit && day.is_regular_run && day.id ? (
                    <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-emerald-100/70 bg-emerald-50/30 px-2.5 py-1.5">
                      <span className="text-[10.5px] font-bold text-emerald-700">
                        참여 신청 = 자동 출석 · 못 누르고 온 크루원은 [출석 관리]에서 추가
                      </span>
                      <button
                        type="button"
                        data-testid={`attendance-manage-open-${day.weekday}`}
                        onClick={() => setAttendanceDayId(day.id)}
                        className="inline-flex h-7 shrink-0 items-center rounded-lg border border-blue-200 bg-white px-2.5 text-[11px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
                      >
                        👥 출석 관리
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
          {mySignedCount > 0 ? (
            <p className="text-center text-[11.5px] font-semibold text-blue-700">
              이번 주 {mySignedCount}일 훈련에 참여 신청했어요 🙌
            </p>
          ) : null}
          {isGuest && guestLoginHref ? (
            <div className="panel flex flex-col items-center gap-2 p-3.5 text-center" data-testid="training-guest-cta">
              <p className="text-[12.5px] font-bold text-slate-600">
                {bundle.crewName} 크루원이신가요? 로그인하면 바로 참여 신청할 수 있어요.
              </p>
              <Link
                href={guestLoginHref}
                data-testid="training-guest-login"
                className="btn-primary !h-9 !px-4 !py-0 !text-[12.5px]"
              >
                🔑 로그인하고 참여하기
              </Link>
            </div>
          ) : null}
          </section>
        </div>
      ) : null}

      {/* 카드 뒷면(운영진 전용) — 저장된 훈련 라이브러리 · 크루원 화면으로 복귀 */}
      {canEdit && view === "back" ? (
        <div className="board-flip-scene">
          <div className="board-flip-card board-flip-in-back space-y-4">
            <section className="panel overflow-hidden !p-0" data-testid="training-library">
          <button
            type="button"
            data-testid="training-library-toggle"
            aria-expanded={libraryOpen}
            onClick={() => setLibraryOpen((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-2.5 text-left transition-colors hover:bg-sky-50/60"
          >
            <span className="text-[13px] font-extrabold text-slate-700">
              📚 저장된 훈련{" "}
              <span className="font-bold text-slate-400">
                · 세트 {bundle.library.templates.length} · 지난 주간 {bundle.library.weekSnapshots.length} · 장소{" "}
                {bundle.library.places.length}
              </span>
            </span>
            <span className="text-[11px] text-slate-400" aria-hidden="true">
              {libraryOpen ? "▲" : "▼"}
            </span>
          </button>

          {libraryOpen ? (
            <div className="border-t border-sky-100 px-3 py-3">
              {/* 저장된 훈련 내부 탭 — 장소 · 훈련 세트 · 지난 주간 (가로 슬라이드) */}
              <div
                role="tablist"
                aria-label="저장된 훈련 종류"
                className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5"
              >
                {(
                  [
                    { key: "places", label: `📍 장소 ${bundle.library.places.length}` },
                    { key: "templates", label: `🧩 훈련 세트 ${bundle.library.templates.length}` },
                    { key: "weeks", label: `📅 지난 주간 ${bundle.library.weekSnapshots.length}` },
                  ] as const
                ).map((tab) => {
                  const active = libraryTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`library-tab-${tab.key}`}
                      data-tab-active={active ? "true" : "false"}
                      onClick={() => setLibraryTab(tab.key)}
                      className={`inline-flex h-8 shrink-0 snap-start items-center justify-center whitespace-nowrap rounded-xl border px-3 text-[11.5px] font-extrabold leading-none transition-colors ${
                        active
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-sky-100 bg-white text-slate-600 hover:border-sky-300 hover:bg-sky-50"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="mt-2.5">
                {libraryTab === "places" ? (
                  <div data-testid="library-places-panel" className="space-y-2">
                    {/* 새 장소 추가 — 이름 + 지도 링크(선택) */}
                    <div className="rounded-xl border border-sky-100 bg-sky-50/60 p-2.5">
                      <p className="text-[11.5px] font-extrabold text-slate-600">
                        장소 추가 <span className="font-bold text-slate-400">· 이름 + 지도 링크(선택)</span>
                      </p>
                      <div className="mt-1.5 grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                        <input
                          data-testid="library-place-new-label"
                          aria-label="새 장소 이름"
                          className="field min-w-0 !py-1.5 !text-[12.5px]"
                          placeholder="장소 이름 (예: 여의도 한강공원)"
                          maxLength={80}
                          value={newPlaceLabel}
                          onChange={(e) => setNewPlaceLabel(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void addPlaceFromLibrary();
                          }}
                        />
                        <input
                          data-testid="library-place-new-map"
                          aria-label="새 장소 지도 URL"
                          className="field min-w-0 !py-1.5 !text-[12.5px]"
                          placeholder="네이버 지도 URL 또는 검색어 (선택)"
                          maxLength={500}
                          value={newPlaceMap}
                          onChange={(e) => setNewPlaceMap(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void addPlaceFromLibrary();
                          }}
                        />
                        <button
                          type="button"
                          data-testid="library-place-add-btn"
                          className="btn-primary shrink-0 whitespace-nowrap !px-3 !py-1.5 !text-[11.5px]"
                          disabled={busy === "place-new" || !newPlaceLabel.trim()}
                          onClick={() => void addPlaceFromLibrary()}
                        >
                          {busy === "place-new" ? "저장 중…" : "+ 장소 추가"}
                        </button>
                      </div>
                    </div>

                    {bundle.library.places.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-sky-100 bg-sky-50/40 px-3 py-4 text-center text-[11.5px] text-slate-500">
                        아직 저장된 장소가 없어요. 위에서 추가하거나, 요일 입력창의 [📍 장소 저장]을 눌러 저장해 보세요.
                      </p>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <label
                            htmlFor="library-place-target-day"
                            className="text-[11px] font-extrabold text-slate-600"
                          >
                            장소만 넣을 요일
                          </label>
                          <select
                            id="library-place-target-day"
                            data-testid="library-place-target-day"
                            className="field !w-auto !py-1 !text-[12px] !font-bold"
                            value={libraryTargetDay}
                            onChange={(e) => setPlaceTargetDay(Number(e.target.value) as TrainingWeekday)}
                          >
                            {TRAINING_WEEKDAY_LABELS.map((label, i) => (
                              <option key={label} value={i}>
                                {label}요일{i === openEditorDay ? " (펼쳐진 요일)" : ""}
                              </option>
                            ))}
                          </select>
                          <span className="text-[10.5px] font-semibold text-slate-400">
                            훈련명·시간 등 다른 칸은 그대로, 장소만 채워요
                          </span>
                        </div>

                        <ul className="space-y-1.5" data-testid="library-place-list">
                          {bundle.library.places.map((place, index) =>
                            editingPlaceId === place.id ? (
                              <li
                                key={place.id}
                                data-testid={`library-place-edit-row-${index}`}
                                className="space-y-1.5 rounded-xl border border-blue-300 bg-white p-2"
                              >
                                <input
                                  data-testid={`library-place-edit-label-${index}`}
                                  aria-label="장소 이름 수정"
                                  className="field !py-1.5 !text-[12.5px]"
                                  placeholder="장소 이름"
                                  maxLength={80}
                                  value={editPlaceLabel}
                                  onChange={(e) => setEditPlaceLabel(e.target.value)}
                                />
                                <input
                                  data-testid={`library-place-edit-map-${index}`}
                                  aria-label="지도 URL 수정"
                                  className="field !py-1.5 !text-[12.5px]"
                                  placeholder="네이버 지도 URL 또는 검색어 (선택)"
                                  maxLength={500}
                                  value={editPlaceMap}
                                  onChange={(e) => setEditPlaceMap(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") void saveEditPlace(place);
                                  }}
                                />
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    data-testid={`library-place-edit-cancel-${index}`}
                                    className="btn-ghost !h-7 !px-2.5 !py-0 !text-[11px]"
                                    disabled={busy === `place-edit-${place.id}`}
                                    onClick={cancelEditPlace}
                                  >
                                    취소
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`library-place-edit-save-${index}`}
                                    className="btn-primary !h-7 !px-3 !py-0 !text-[11px]"
                                    disabled={busy === `place-edit-${place.id}` || !editPlaceLabel.trim()}
                                    onClick={() => void saveEditPlace(place)}
                                  >
                                    {busy === `place-edit-${place.id}` ? "저장 중…" : "수정 저장"}
                                  </button>
                                </div>
                              </li>
                            ) : (
                              <li
                                key={place.id}
                                data-testid={`library-place-item-${index}`}
                                className="rounded-xl border border-sky-100 bg-white px-2.5 py-1.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-[12.5px] font-extrabold text-slate-900">
                                      📍 {place.location_label}
                                    </p>
                                    <p className="truncate text-[10.5px] text-slate-500">
                                      {place.map_url ? place.map_url : "지도 링크 없음"} ·{" "}
                                      {formatKstDateTime(place.saved_at)}
                                    </p>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1">
                                    <button
                                      type="button"
                                      data-testid={`library-place-edit-${index}`}
                                      className="btn-ghost !h-7 !px-2 !py-0 !text-[11px]"
                                      onClick={() => startEditPlace(place)}
                                    >
                                      수정
                                    </button>
                                    <button
                                      type="button"
                                      data-testid={`library-place-delete-${index}`}
                                      aria-label={`${place.location_label} 장소 삭제`}
                                      className="btn-danger !h-7 !px-2 !py-0 !text-[11px]"
                                      onClick={() =>
                                        setDeleteTarget({
                                          kind: "place",
                                          id: place.id,
                                          name: place.location_label,
                                        })
                                      }
                                    >
                                      삭제
                                    </button>
                                  </div>
                                </div>
                                <div className="mt-1.5 flex justify-end">
                                  <button
                                    type="button"
                                    data-testid={`library-place-apply-${index}`}
                                    className="btn-primary !h-7 !px-3 !py-0 !text-[11px]"
                                    title="다른 칸은 그대로, 장소만 채워요"
                                    onClick={() => applyPlace(libraryTargetDay, place, { fromLibrary: true })}
                                  >
                                    📍 {TRAINING_WEEKDAY_LABELS[libraryTargetDay]}요일에 장소만 넣기
                                  </button>
                                </div>
                              </li>
                            ),
                          )}
                        </ul>
                      </>
                    )}
                  </div>
                ) : libraryTab === "templates" ? (
                  <div data-testid="library-templates-panel">
                    <p className="text-[11.5px] font-extrabold text-slate-600">훈련 세트 (템플릿)</p>
                    {bundle.library.templates.length === 0 ? (
                      <p className="mt-1 text-[11.5px] text-slate-400">아직 저장한 훈련 세트가 없어요.</p>
                    ) : (
                      <ul className="mt-1.5 space-y-1.5">
                        {bundle.library.templates.map((snap, index) => (
                          <li
                            key={snap.id}
                            data-testid={`template-item-${index}`}
                            className="flex items-center justify-between gap-2 rounded-xl border border-sky-100 bg-sky-50/60 px-2.5 py-1.5"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[12.5px] font-extrabold text-slate-900">{snap.name}</p>
                              <p className="text-[10.5px] text-slate-500">
                                {snap.days.length}일 훈련 · {formatKstDateTime(snap.saved_at)}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                data-testid={`template-load-${index}`}
                                className="btn-ghost !h-7 !px-2.5 !py-0 !text-[11px]"
                                onClick={() => loadSnapshot(snap)}
                              >
                                불러오기
                              </button>
                              <button
                                type="button"
                                data-testid={`template-delete-${index}`}
                                aria-label={`${snap.name} 삭제`}
                                className="btn-danger !h-7 !px-2.5 !py-0 !text-[11px]"
                                onClick={() =>
                                  setDeleteTarget({ kind: "snapshot", id: snap.id, name: snap.name, isTemplate: true })
                                }
                              >
                                삭제
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <div data-testid="library-weeks-panel">
                    <p className="text-[11.5px] font-extrabold text-slate-600">저장된 주간 훈련표 (자동 저장)</p>
                    {bundle.library.weekSnapshots.length === 0 ? (
                      <p className="mt-1 text-[11.5px] text-slate-400">저장하면 그 주차 훈련표가 여기에 보관됩니다.</p>
                    ) : (
                      <ul className="mt-1.5 space-y-1.5">
                        {bundle.library.weekSnapshots.map((snap, index) => (
                          <li
                            key={snap.id}
                            data-testid={`week-snapshot-${index}`}
                            className="flex items-center justify-between gap-2 rounded-xl border border-sky-100 bg-white px-2.5 py-1.5"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[12.5px] font-extrabold text-slate-900">{snap.name}</p>
                              <p className="text-[10.5px] text-slate-500">{formatKstDateTime(snap.saved_at)}</p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                data-testid={`week-snapshot-load-${index}`}
                                className="btn-ghost !h-7 !px-2.5 !py-0 !text-[11px]"
                                onClick={() => loadSnapshot(snap)}
                              >
                                불러오기
                              </button>
                              <button
                                type="button"
                                data-testid={`week-snapshot-delete-${index}`}
                                aria-label={`${snap.name} 삭제`}
                                className="btn-danger !h-7 !px-2.5 !py-0 !text-[11px]"
                                onClick={() =>
                                  setDeleteTarget({ kind: "snapshot", id: snap.id, name: snap.name, isTemplate: false })
                                }
                              >
                                삭제
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : null}
            </section>
            <div className="flex justify-center">
              <button
                type="button"
                data-testid="training-view-flip-back-button"
                className="btn-ghost !h-9 !px-3.5 !py-0 !text-[12px]"
                onClick={() => setView("front")}
              >
                👀 크루원 화면으로 돌아가기
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {/* 출석 관리 체크리스트 모달 (크루장·운영진) — 참여 신청을 안 누른 크루원까지 전원: 출석 추가 / 출석 제외 */}
      <CrewModal
        open={attendanceDay != null}
        onOpenChange={(open) => {
          if (!open) setAttendanceDayId(null);
        }}
        title={attendanceDay ? `✅ 출석 관리 · ${attendanceDay.weekday_label}요일 정기런` : "✅ 출석 관리"}
        description={
          attendanceDay
            ? `${attendanceDay.schedule_date_label ?? ""}${formatTrainingTimesLabel(attendanceDay.training_time) ? ` · ${formatTrainingTimesLabel(attendanceDay.training_time)}` : ""} · 참여 신청은 자동 출석 인정 — 못 누르고 온 크루원은 [출석 추가], 안 온 크루원은 [출석 제외]를 누르세요.`
            : undefined
        }
        maxWidthClass="max-w-lg"
      >
        {attendanceDay ? (
          <div className="space-y-3" data-testid="training-attendance-modal">
            <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-extrabold" data-testid="training-attendance-summary">
              <span className="rounded-full border border-blue-100 bg-blue-50 px-2 py-0.5 text-blue-700">
                👥 참여 신청 {attendanceDay.signup_count}명
              </span>
              <span className="rounded-full border border-emerald-100 bg-emerald-50 px-2 py-0.5 text-emerald-700">
                ✅ 출석 {attendanceDay.attended_member_ids.length}명
              </span>
              <span className="rounded-full border border-sky-100 bg-sky-50 px-2 py-0.5 text-slate-600">
                크루원 {bundle.members.length}명
              </span>
            </div>
            {attendanceChecklist.length === 0 ? (
              <p className="rounded-xl border border-dashed border-sky-100 bg-sky-50/40 px-3 py-5 text-center text-[12px] text-slate-500">
                출석을 관리할 크루원이 없어요.
              </p>
            ) : (
              <ul className="max-h-[340px] space-y-1.5 overflow-y-auto" data-testid="training-attendance-list">
                {attendanceChecklist.map((row) => {
                  const role = roleBadgeLabel(row.crewRole);
                  const busyRow = busy === `attendance-${attendanceDay.id}-${row.memberId}`;
                  return (
                    <li
                      key={row.memberId}
                      data-testid={`training-attendance-row-${row.memberId}`}
                      data-attended={row.attended ? "true" : "false"}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                        row.attended ? "border-emerald-200 bg-emerald-50/60" : "border-sky-100 bg-white"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-[12.5px] font-extrabold text-slate-900">{row.name}</span>
                          {role ? (
                            <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[9px] leading-none font-bold text-slate-700">
                              {role}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-[10.5px] font-bold text-slate-500">{row.label}</p>
                      </div>
                      <button
                        type="button"
                        data-testid={`training-attendance-toggle-${row.memberId}`}
                        data-next-action={row.nextAction}
                        disabled={busy !== null}
                        aria-label={row.attended ? `${row.name} 출석 제외` : `${row.name} 출석 추가`}
                        onClick={() => void toggleAttendance(attendanceDay, row.memberId)}
                        className={`h-8 shrink-0 rounded-lg border px-2.5 text-[11.5px] font-extrabold whitespace-nowrap transition disabled:opacity-50 ${
                          row.attended
                            ? "border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                            : "border-emerald-300 bg-emerald-50 text-emerald-700 hover:border-emerald-400 hover:bg-emerald-100"
                        }`}
                      >
                        {busyRow ? "처리 중…" : row.attended ? "출석 제외" : "출석 추가"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {message?.type === "err" ? (
              <p role="alert" data-testid="training-attendance-error" className="text-[11.5px] font-bold text-rose-600">
                {message.text}
              </p>
            ) : null}
            <div className="flex justify-end pt-1">
              <button
                type="button"
                data-testid="training-attendance-close"
                onClick={() => setAttendanceDayId(null)}
                className="btn-ghost !px-3.5 !py-2 !text-[12.5px]"
              >
                닫기
              </button>
            </div>
          </div>
        ) : null}
      </CrewModal>

      {/* 참여자 명단 모달 */}
      <CrewModal
        open={participantDay != null}
        onOpenChange={(open) => {
          if (!open) {
            setParticipantDayId(null);
            setStaffMemberId("");
          }
        }}
        title={
          participantDay
            ? `${participantDay.weekday_label}요일 · ${participantDay.training_summary}`
            : "훈련 참여자"
        }
        description={
          participantDay
            ? [
                participantDay.is_regular_run ? "🏃 정기런" : "",
                participantDay.schedule_date_label,
                formatTrainingTimesLabel(participantDay.training_time),
                participantDay.location_label ? `📍 ${participantDay.location_label}` : "",
              ]
                .filter(Boolean)
                .join(" · ")
            : undefined
        }
      >
        {participantDay ? (
          <div className="space-y-3">
            {participantDay.signups.length === 0 ? (
              <p className="rounded-xl border border-dashed border-sky-100 bg-sky-50/40 py-5 text-center text-[12.5px] text-slate-500">
                아직 참여 신청한 크루원이 없어요.
              </p>
            ) : (
              <ul className="max-h-56 space-y-1.5 overflow-y-auto" data-testid="participant-list">
                {participantDay.signups.map((signup) => {
                  const attended = participantDay.attended_member_ids.includes(signup.member_id);
                  const attendanceKey = participantDay.id ? `attendance-${participantDay.id}-${signup.member_id}` : "";
                  return (
                  <li
                    key={signup.member_id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-sky-100 bg-white px-3 py-2 text-[12.5px]"
                  >
                    <span className="font-bold text-slate-800">{signup.member_name}</span>
                    <span className="flex items-center gap-2">
                      {canEdit && participantDay.is_regular_run ? (
                        <button
                          type="button"
                          data-testid={`attendance-toggle-${signup.member_id}`}
                          aria-pressed={attended}
                          disabled={busy === attendanceKey}
                          onClick={() => void toggleAttendance(participantDay, signup.member_id)}
                          className={`rounded-lg border px-2 py-0.5 text-[11px] font-extrabold transition-colors disabled:opacity-50 ${
                            attended
                              ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              : "border-sky-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700"
                          }`}
                        >
                          {attended ? "출석 취소" : "출석 복구"}
                        </button>
                      ) : null}
                      <span className="text-[11px] text-slate-400">{formatKstDateTime(signup.signed_at)}</span>
                      {canEdit ? (
                        <button
                          type="button"
                          aria-label={`${signup.member_name} 참여 삭제`}
                          disabled={busy === `staff-remove-${participantDay.id}-${signup.member_id}`}
                          className="rounded px-1.5 py-0.5 text-[11px] font-bold text-slate-400 hover:bg-red-50 hover:text-red-500"
                          onClick={() => staffRemoveSignup(participantDay, signup.member_id)}
                        >
                          삭제
                        </button>
                      ) : null}
                    </span>
                  </li>
                  );
                })}
              </ul>
            )}

            {canEdit ? (
              <div className="rounded-xl border border-sky-100 bg-sky-50/60 p-3">
                <p className="text-[11.5px] font-extrabold text-slate-600">참여자 추가 (대리 처리)</p>
                {addableMembers.length === 0 ? (
                  <p className="mt-1.5 text-[12px] text-slate-400">추가할 수 있는 크루원이 없습니다.</p>
                ) : (
                  <div className="mt-2 flex gap-2">
                    <select
                      data-testid="staff-add-member-select"
                      aria-label="참여자로 추가할 크루원"
                      className="field !py-1.5 !text-[12.5px]"
                      value={staffMemberId}
                      onChange={(e) => setStaffMemberId(e.target.value)}
                    >
                      <option value="">크루원 선택</option>
                      {addableMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      data-testid="staff-add-member-btn"
                      className="btn-primary shrink-0 !px-3 !py-1.5 !text-[12px]"
                      disabled={!staffMemberId || busy === `staff-add-${participantDay.id}`}
                      onClick={() => staffAddSignup(participantDay, staffMemberId)}
                    >
                      추가
                    </button>
                  </div>
                )}
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                className="btn-ghost !px-3 !py-1.5 !text-[12px]"
                onClick={() => setParticipantDayId(null)}
              >
                닫기
              </button>
              <ParticipationToggle
                testId="modal-signup-toggle"
                active={participantDay.is_signed_up}
                pending={busy === `signup-${participantDay.id ?? participantDay.schedule_date ?? participantDay.weekday}`}
                disabled={!participantDay.id && !participantDay.is_projected_regular_run}
                onToggle={() => toggleSignup(participantDay)}
              />
            </div>
          </div>
        ) : null}
      </CrewModal>

      {/* 지난 훈련 불러오기 모달 — 최근 작성된 훈련 목록 최신 날짜순 */}
      <CrewModal
        open={loadPrevOpen}
        onOpenChange={setLoadPrevOpen}
        title="📋 지난 훈련 불러오기"
        description={`최근 작성된 훈련 주차를 최신 날짜순으로 보여 줍니다. 불러올 주차를 선택하면 지금 보고 있는 주(${bundle.weekLabel})의 요일 자리에 채워집니다.`}
        maxWidthClass="max-w-lg"
      >
        <div data-testid="recent-week-modal" className="space-y-2">
          {recentWeeks.length === 0 ? (
            <p className="rounded-xl border border-dashed border-sky-100 bg-sky-50/40 py-5 text-center text-[12.5px] text-slate-500">
              아직 저장된 지난 훈련이 없어요.
            </p>
          ) : (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto" data-testid="recent-week-list">
              {recentWeeks.map((week, index) => {
                const preview = week.days
                  .filter((d) => trainingDayHasContent(d))
                  .map((d) => `${TRAINING_WEEKDAY_LABELS[d.weekday]} ${d.training_summary || d.target_distance || "훈련"}`)
                  .join(" · ");
                const isCurrent = week.weekStart === bundle.weekStart;
                return (
                  <li
                    key={week.weekStart}
                    data-testid={`recent-week-item-${index}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-sky-100 bg-white px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 text-[13px] font-extrabold text-slate-900">
                        <span className="tabular-nums">{week.weekLabel}</span>
                        {index === 0 ? (
                          <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-extrabold text-blue-700">
                            최신
                          </span>
                        ) : null}
                        {isCurrent ? (
                          <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                            현재 보는 주
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-slate-500">
                        {preview || "훈련 내용 없음"}
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid={`recent-week-load-${index}`}
                      className="btn-primary shrink-0 !px-3 !py-1.5 !text-[11.5px]"
                      onClick={() => applyRecentWeek(week)}
                    >
                      불러오기
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </CrewModal>

      {/* 훈련 세트 저장 모달 */}
      <CrewModal
        open={templateModalOpen}
        onOpenChange={setTemplateModalOpen}
        title="💾 훈련 세트로 저장"
        description={`지금 편집 중인 ${bundle.weekLabel} 훈련표를 자주 쓰는 세트(템플릿)로 저장합니다.`}
        footer={
          <>
            <button
              type="button"
              className="btn-ghost !px-3.5 !py-2 !text-[12px]"
              disabled={busy === "save-template"}
              onClick={() => setTemplateModalOpen(false)}
            >
              취소
            </button>
            <button
              type="button"
              data-testid="template-save-confirm"
              className="btn-primary !px-3.5 !py-2 !text-[12px]"
              disabled={busy === "save-template" || !templateName.trim()}
              onClick={saveTemplate}
            >
              {busy === "save-template" ? "저장 중…" : "세트 저장"}
            </button>
          </>
        }
      >
        <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="training-template-name">
          훈련 세트 이름
        </label>
        <input
          id="training-template-name"
          data-testid="template-name-input"
          className="field"
          placeholder="예: 마라톤 대비반 주간 훈련"
          value={templateName}
          maxLength={40}
          onChange={(e) => setTemplateName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void saveTemplate();
          }}
        />
      </CrewModal>

      {/* 삭제 확인 모달 */}
      <CrewModal
        open={deleteTarget != null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="삭제할까요?"
        description={
          deleteTarget
            ? deleteTarget.kind === "place"
              ? `저장된 장소 [${deleteTarget.name}]을(를) 목록에서 삭제합니다.`
              : `저장된 ${deleteTarget.isTemplate ? "훈련 세트" : "주간 훈련표"} [${deleteTarget.name}]을(를) 삭제합니다.`
            : undefined
        }
        footer={
          <>
            <button
              type="button"
              className="btn-ghost !px-3.5 !py-2 !text-[12px]"
              disabled={busy === "delete"}
              onClick={() => setDeleteTarget(null)}
            >
              취소
            </button>
            <button
              type="button"
              data-testid="confirm-delete-btn"
              className="btn-danger !px-3.5 !py-2 !text-[12px]"
              disabled={busy === "delete"}
              onClick={confirmDelete}
            >
              {busy === "delete" ? "삭제 중…" : "삭제"}
            </button>
          </>
        }
      >
        <p className="text-[12.5px] text-slate-500">삭제 후에는 되돌릴 수 없습니다.</p>
      </CrewModal>

      {/* 매주 정기런 고정 설정 · 이번 주만 수정 모달 */}
      <RegularRunSettingsModal
        request={regularRunModal}
        crewId={crewId}
        weekStart={bundle.weekStart}
        schedule={bundle.regularRun}
        day={
          regularRunModal?.dateKey
            ? bundle.days.find((d) => d.schedule_date === regularRunModal.dateKey) ?? null
            : null
        }
        onClose={() => setRegularRunModal(null)}
        onApplied={applyRegularRunBundle}
        onToast={(text, tone = "ok") => showToast(text, tone)}
      />

      {/* 장소 저장·불러오기·수정·삭제 — 상단 고정 플로팅 토스트(2.4초 후 사라짐, 레이아웃 밀림 없음) */}
      {toast ? (
        <div
          className="pointer-events-none fixed inset-x-0 top-20 z-[60] flex justify-center px-4"
          role="status"
          aria-live="polite"
        >
          <div
            key={toast.seq}
            data-testid="training-toast"
            data-toast-tone={toast.tone}
            className={
              toast.tone === "ok"
                ? "toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-emerald-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold text-emerald-700 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
                : "toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-rose-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold text-rose-600 shadow-[0_12px_32px_-10px_rgba(244,63,94,0.4),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
            }
          >
            {toast.text}
          </div>
        </div>
      ) : null}
    </div>
  );
}
