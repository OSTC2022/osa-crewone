"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { MemberAvatar } from "@/components/member-avatar";
import { RsvpSwitchToggle } from "@/components/rsvp-switch-toggle";
import { CrewModal } from "@/components/crew-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import { filterRowsByName } from "@/lib/compact-ui";
import { buildUnifiedCalendarParticipantList, countUnifiedParticipants } from "@/lib/crew-events";
import { formatMessage } from "@/lib/i18n/messages";
import { localizeWeekday } from "@/lib/i18n/labels";
import {
  RegularRunCard,
  RegularRunSettingsModal,
  type RegularRunModalRequest,
} from "@/components/crew-regular-run-editor";
import { ShareLinkButton } from "@/components/share-link-button";
import { MapLinkInput, SmartTimeInput } from "@/components/training-inputs";
import {
  hasRecurringRegularRun,
  isRegularRunScheduledOn,
  isRegularRunWeekday,
} from "@/lib/crew-regular-run";
import { formatKstDateTime } from "@/lib/kst";
import { buildTrainingShareUrl, clientShareOrigin } from "@/lib/share-links";
import {
  presetDayPatch,
  presetFieldsFromDay,
  presetFieldsFromRegularSchedule,
  sanitizeTrainingDayInputs,
  type TrainingPresetView,
} from "@/lib/training-input";
import {
  addDays,
  formatDateWithWeekdayLabel,
  formatTrainingTimesLabel,
  getMondayKeyForDateKey,
  isTrainingDayVotable,
  mergeDaysIntoWeek,
  normalizeDateKey,
  trainingDayHasContent,
  trainingWeekdayLabel,
  type TrainingDayInput,
  type TrainingDayView,
  type TrainingPlaceView,
  type TrainingSignup,
  type TrainingSnapshotView,
  type TrainingWeekBundle,
  type TrainingWeekday,
} from "@/lib/training-shared";

type Message = { type: "ok" | "err"; text: string } | null;

function roleBadgeLabel(role: string, labels: { roleOwner: string; roleManager: string }): string | null {
  if (role === "owner") return labels.roleOwner;
  if (role === "manager") return labels.roleManager;
  return null;
}

type DeleteTarget =
  | { kind: "snapshot"; id: string; name: string; isTemplate: boolean }
  | { kind: "place"; id: string; name: string }
  | { kind: "preset"; id: string; name: string };

/** 프리셋 목록 한 줄 요약 — "17:30 · 장소 · 10km · 5'30\"/km" */
function presetSummaryLine(preset: TrainingPresetView): string {
  return [
    preset.training_time ? `🕒 ${preset.training_time.replace(/,/g, " · ")}` : "",
    preset.location_label ? `📍 ${preset.location_label}` : "",
    preset.target_distance ? `🎯 ${preset.target_distance}` : "",
    preset.target_pace ? `⚡ ${preset.target_pace}` : "",
    preset.title ? preset.title : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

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

function restLabel(day: TrainingDayView, labels: { restDay: string; noSchedule: string }): string {
  if (day.is_hidden) return labels.restDay;
  if (day.training_summary.trim() && !isTrainingDayVotable(day)) return labels.restDay;
  return labels.noSchedule;
}

export function CrewTrainingBoard({
  initialBundle,
  guestLoginHref,
  weekHrefBase,
  initialEditDate,
  focusDate = null,
  backHref = null,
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
  /** 공유 링크(/t/{code}/{week})에서만 — 제목 줄 안에 합친 ← 뒤로가기 링크 대상(크루방) */
  backHref?: string | null;
}) {
  const { locale, m } = useI18n();
  const rb = m.trainingBoard;
  const wdLabel = (w: TrainingWeekday) => trainingWeekdayLabel(w, locale);
  /** 🔁 아이콘 배지의 접근성 문구 — 글자 없이 아이콘만 보여 줄 때 읽어 준다 */
  const weeklyRepeatLabel = locale === "en" ? "Weekly repeat" : "매주 반복";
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
  /** 통합 명단 모달 — ✕로 제외할 크루원(인라인 예/아니요 확인 대기) · 모달 안 오류 문구 */
  const [participantConfirmId, setParticipantConfirmId] = useState<string | null>(null);
  const [participantError, setParticipantError] = useState<string | null>(null);
  /** 크루원 화면 — 요일 한눈에 보기 목록 중 상세가 펼쳐진 요일 */
  const [openDay, setOpenDay] = useState<TrainingWeekday | null>(null);
  /** 참여자 추가(대리 처리) — 실시간 크루원 이름 검색어 (부분 일치 · 한글 초성) */
  const [staffQuery, setStaffQuery] = useState("");
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [loadPrevOpen, setLoadPrevOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  // 훈련표 간소화 — 요일 행은 한 줄 요약, 누른 요일만 펼쳐서 편집
  const [openEditorDay, setOpenEditorDay] = useState<TrainingWeekday | null>(null);
  // 앞면(크루원 화면 · 참여) ↔ 뒷면(운영진 편집) 카드 전환 — 운영진만 ↻ 편집 버튼으로 뒤집는다
  const [view, setView] = useState<"front" | "back">("front");
  const [libraryOpen, setLibraryOpen] = useState(false);
  // 저장된 훈련 아코디언 내부 탭 — 장소 · 훈련 세트 · 프리셋 · 지난 주간
  const [libraryTab, setLibraryTab] = useState<"places" | "templates" | "presets" | "weeks">("places");
  // 훈련 프리셋 저장 모달 — 지금 펼친 요일 내용을 이름 붙여 저장
  const [presetModalDay, setPresetModalDay] = useState<TrainingWeekday | null>(null);
  const [presetName, setPresetName] = useState("");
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

  /* ── 통합 참여/출석 명단 — 참여 신청자 ∪ 출석 기록자 (캘린더와 같은 공용 헬퍼) ──
        · 크루장·운영진: 상단 이름 검색(부분 일치 · 한글 초성) → [+ 추가] · 각 행 출석 취소/복구 · ✕ → 예/아니요 확인 후 제외
        · 일반 크루원: 참여·출석한 이름 목록만 조회 (검색·추가·제외·토글 없음) ── */
  const participantRoster = useMemo(
    () =>
      participantDay
        ? buildUnifiedCalendarParticipantList({
            signedUpMemberIds: participantDay.signups.map((s) => s.member_id),
            attendedMemberIds: participantDay.attended_member_ids,
            members: bundle.members,
            unknownName: rb.participantUnknown,
          })
        : [],
    [participantDay, bundle.members, rb.participantUnknown],
  );
  /** 통합 명단 인원 — 참여 신청 ∪ 출석(중복 제외) · 출석 인원은 출석 기록자 수 */
  const participantCount = participantDay
    ? countUnifiedParticipants(
        participantDay.signups.map((s) => s.member_id),
        participantDay.attended_member_ids,
      )
    : 0;
  const participantAttendedCount = participantDay?.attended_member_ids.length ?? 0;

  const addableMembers = useMemo(() => {
    if (!participantDay) return bundle.members;
    const signed = new Set(participantDay.signups.map((s) => s.member_id));
    return bundle.members.filter((m) => !signed.has(m.id));
  }, [bundle.members, participantDay]);
  /** 대리 추가 검색 결과 — 이미 참여 중인 크루원은 addableMembers 에서 빠져 있으므로 결과에 나오지 않는다 */
  const staffQueryTrimmed = staffQuery.trim();
  const staffSearchMatches = staffQueryTrimmed
    ? filterRowsByName(addableMembers, staffQueryTrimmed, (member) => member.name)
    : [];
  /** 출석으로만 명단에 있는 크루원은 addableMembers 에 남아 있으므로 검색 결과에서 한 번 더 거른다 */
  const staffAttendedIds = new Set(participantDay?.attended_member_ids ?? []);
  const staffAddCandidates = staffSearchMatches.filter((member) => !staffAttendedIds.has(member.id));
  /** 검색어가 크루원 전체와 하나도 맞지 않는지 — 「검색 결과 없음」과 「이미 모두 명단에 있음」 안내 구분 */
  const staffSearchAllCount = staffQueryTrimmed
    ? filterRowsByName(bundle.members, staffQueryTrimmed, (member) => member.name).length
    : 0;

  /** 명단 모달 열기 — 빈 검색어 · 확인 대기 없이 통합 명단(합집합)을 연다 ([🙋 N]·[✅ 출석 N명] 클릭 공용) */
  function openParticipantModal(dayId: string | null) {
    if (!dayId) return;
    setStaffQuery("");
    setParticipantConfirmId(null);
    setParticipantError(null);
    setParticipantDayId(dayId);
  }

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
        return { ok: false, error: typeof data.error === "string" ? data.error : rb.errRequest };
      }
      return data as { ok: true } & T;
    } catch {
      return { ok: false, error: rb.errNetwork };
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
        mapUrl: firstTime ? day.map_url : (schedule.mapUrl ?? ""),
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
        ? formatMessage(rb.toastWeeklyRemoved, { day: wdLabel(day.weekday) })
        : formatMessage(rb.toastWeeklyFixed, { day: wdLabel(day.weekday) }),
    );
  }

  async function goWeek(targetWeekStart: string) {
    if (loadingWeek) return;
    if (dirty && canEdit) {
      const ok = window.confirm(rb.confirmUnsaved);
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
        setMessage({ type: "err", text: data.error ?? rb.errLoadWeek });
        return;
      }
      setBundle(data.bundle);
      setDraft(draftFromBundle(data.bundle));
      setDirty(false);
      setParticipantDayId(null);
      setParticipantConfirmId(null);
      setParticipantError(null);
      setStaffQuery("");
      setOpenDay(null);
    } catch {
      setMessage({ type: "err", text: rb.errLoadWeek });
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
    showToast(formatMessage(rb.toastPlaceApplied, { day: wdLabel(weekday), place: place.location_label }));
  }

  async function savePlaceForDay(day: TrainingDayInput) {
    const label = day.location_label.trim();
    if (!label) {
      showToast(rb.errPlaceNameFirst, "err");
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
    if (result.duplicate) showToast(formatMessage(rb.toastPlaceExists, { label }));
    else if (result.updated) showToast(formatMessage(rb.toastPlaceMapUpdated, { label }));
    else showToast(formatMessage(rb.toastPlaceSavedSeparately, { label }));
  }

  async function addPlaceFromLibrary() {
    const label = newPlaceLabel.trim();
    if (!label) {
      showToast(rb.errPlaceName, "err");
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
    if (result.duplicate) showToast(formatMessage(rb.toastPlaceExists, { label }));
    else if (result.updated) showToast(formatMessage(rb.toastPlaceMapUpdated, { label }));
    else showToast(formatMessage(rb.toastPlaceAdded, { label }));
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
      showToast(rb.errPlaceName, "err");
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
    showToast(formatMessage(rb.toastPlaceUpdated, { label }));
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
      text: formatMessage(rb.msgLoadedWeek, { label: week.weekLabel }),
    });
  }

  function loadSnapshot(snapshot: TrainingSnapshotView) {
    setDraft(mergeDaysIntoWeek(snapshot.days, bundle.weekStart));
    setDirty(true);
    const first = snapshot.days.find((d) => trainingDayHasContent(d));
    setOpenEditorDay(first ? first.weekday : null);
    setMessage({
      type: "ok",
      text: formatMessage(rb.msgLoadedSnapshot, { name: snapshot.name }),
    });
  }

  /** 프리셋 → 그 요일 초안 채우기 (다른 요일·정기런/숨김 플래그는 그대로) */
  function applyPresetToDay(weekday: TrainingWeekday, preset: TrainingPresetView, options?: { fromLibrary?: boolean }) {
    updateDay(weekday, presetDayPatch(preset));
    if (options?.fromLibrary) {
      setOpenEditorDay(weekday);
      window.setTimeout(() => {
        document
          .querySelector(`[data-testid="editor-day-body-${weekday}"]`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 80);
    }
    showToast(formatMessage(rb.toastPresetLoaded, { name: preset.name }));
  }

  function openPresetSave(weekday: TrainingWeekday) {
    setPresetName("");
    setPresetModalDay(weekday);
  }

  async function savePresetFromDay() {
    const weekday = presetModalDay;
    if (weekday == null) return;
    const name = presetName.trim();
    if (!name) {
      showMessage({ type: "err", text: rb.errPresetName });
      return;
    }
    const day = draft.find((d) => d.weekday === weekday);
    if (!day) return;
    setBusy("save-preset");
    const result = await post<{ bundle: TrainingWeekBundle; overwritten: boolean }>({
      action: "save-preset",
      weekStart: bundle.weekStart,
      name,
      kind: "day",
      ...presetFieldsFromDay(day),
    });
    setBusy(null);
    if (!result.ok) {
      showMessage({ type: "err", text: result.error });
      return;
    }
    applyLibraryBundle(result.bundle);
    setPresetModalDay(null);
    setPresetName("");
    showToast(formatMessage(result.overwritten ? rb.toastPresetOverwritten : rb.toastPresetSaved, { name }));
  }

  async function overwritePresetFromDay(preset: TrainingPresetView) {
    const day = draft.find((d) => d.weekday === libraryTargetDay);
    if (!day) return;
    setBusy(`preset-overwrite-${preset.id}`);
    const result = await post<{ bundle: TrainingWeekBundle }>({
      action: "save-preset",
      presetId: preset.id,
      weekStart: bundle.weekStart,
      name: preset.name,
      kind: preset.kind,
      ...presetFieldsFromDay(day),
    });
    setBusy(null);
    if (!result.ok) {
      showToast(result.error, "err");
      return;
    }
    applyLibraryBundle(result.bundle);
    showToast(formatMessage(rb.toastPresetOverwritten, { name: preset.name }));
  }

  async function overwriteRegularPreset(preset: TrainingPresetView) {
    setBusy(`preset-overwrite-${preset.id}`);
    const result = await post<{ bundle: TrainingWeekBundle }>({
      action: "save-preset",
      presetId: preset.id,
      weekStart: bundle.weekStart,
      name: preset.name,
      kind: "regular",
      ...presetFieldsFromRegularSchedule(bundle.regularRun),
    });
    setBusy(null);
    if (!result.ok) {
      showToast(result.error, "err");
      return;
    }
    applyLibraryBundle(result.bundle);
    showToast(formatMessage(rb.toastPresetOverwritten, { name: preset.name }));
  }

  /** 저장 전 초안 검사 — 시간 스마트 포맷("1730"→"17:30")·지도 링크 검증, 실패 시 해당 요일을 펼치고 안내 */
  function checkDraftForSave(options?: { toast?: boolean }): TrainingDayInput[] | null {
    const checked = sanitizeTrainingDayInputs(draft);
    if (!checked.ok) {
      const { weekday, field, code } = checked.error;
      const text =
        field === "time"
          ? code === "range"
            ? rb.errTimeRange
            : rb.errTimeFormat
          : code === "protocol"
            ? rb.errMapLinkProtocol
            : rb.errMapLinkFormat;
      const day = weekday >= 0 && weekday <= 6 ? (weekday as TrainingWeekday) : null;
      if (day != null) setOpenEditorDay(day);
      const fullText = day != null ? `${wdLabel(day)} · ${text}` : text;
      showMessage({
        type: "err",
        text: fullText,
      });
      if (options?.toast) showToast(fullText, "err");
      return null;
    }
    setDraft(checked.days);
    return checked.days;
  }

  async function saveWeek(options?: { toast?: boolean }) {
    const days = checkDraftForSave(options);
    if (!days) return;
    setBusy("save-week");
    const result = await post<{ bundle: TrainingWeekBundle }>({
      action: "save-week",
      weekStart: bundle.weekStart,
      days,
    });
    setBusy(null);
    if (!result.ok) {
      showMessage({ type: "err", text: result.error });
      if (options?.toast) showToast(result.error, "err");
      return;
    }
    setBundle(result.bundle);
    setDraft(draftFromBundle(result.bundle));
    setDirty(false);
    showMessage({ type: "ok", text: rb.msgWeekSaved });
    // 요일 카드 우하단 [저장]처럼 화면 아래에서 누른 경우에도 바로 보이게 플로팅 토스트로도 알린다
    if (options?.toast) showToast(rb.msgWeekSaved, "ok");
  }

  async function saveTemplate() {
    const name = templateName.trim();
    if (!name) {
      showMessage({ type: "err", text: rb.errTemplateName });
      return;
    }
    const days = checkDraftForSave();
    if (!days) return;
    setBusy("save-template");
    const result = await post<{ bundle: TrainingWeekBundle }>({
      action: "save-template",
      name,
      days,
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
    showMessage({ type: "ok", text: formatMessage(rb.msgTemplateSaved, { name }) });
  }

  async function confirmDelete() {
    const target = deleteTarget;
    if (!target) return;
    setBusy("delete");
    const result =
      target.kind === "snapshot" || target.kind === "preset"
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
      showToast(formatMessage(rb.toastPlaceDeleted, { name: target.name }));
    } else if (target.kind === "preset") {
      showToast(formatMessage(rb.toastPresetDeleted, { name: target.name }));
    } else {
      showMessage({ type: "ok", text: rb.msgSnapshotDeleted });
    }
  }

  async function toggleSignup(day: TrainingDayView) {
    if (!day.id && !day.is_projected_regular_run) return;
    const busyKey = `signup-${day.id ?? day.schedule_date ?? day.weekday}`;
    setBusy(busyKey);
    const result = await post<{
      signedUp: boolean;
      signupCount: number;
      signups: TrainingSignup[];
      dayId?: string;
      attendedMemberIds?: string[];
    }>({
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
    // 정기런 참여 신청 → 자동 출석 인정 · 취소 → 자동 출석 정리된 목록을 그대로 반영
    if (Array.isArray(result.attendedMemberIds)) patch.attended_member_ids = result.attendedMemberIds;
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
        ? formatMessage(rb.msgSignedUp, { day: localizeWeekday(day.weekday_label, locale) })
        : formatMessage(rb.msgSignupCancelled, { day: localizeWeekday(day.weekday_label, locale) }),
    });
  }

  async function staffAddSignup(day: TrainingDayView, memberId: string) {
    if (!day.id || !memberId) return;
    setBusy(`staff-add-${day.id}`);
    setParticipantError(null);
    const result = await post<{
      alreadySignedUp: boolean;
      signupCount: number;
      signups: TrainingSignup[];
      attendedMemberIds?: string[];
    }>({
      action: "staff-add-signup",
      dayId: day.id,
      memberId,
    });
    setBusy(null);
    if (!result.ok) {
      setParticipantError(result.error);
      showMessage({ type: "err", text: result.error });
      return;
    }
    patchDay(day.id, {
      signup_count: result.signupCount,
      signups: result.signups,
      // 정기런 대리 추가는 서버가 자동 출석까지 인정한다 — 명단의 출석 상태도 바로 맞춘다
      ...(Array.isArray(result.attendedMemberIds) ? { attended_member_ids: result.attendedMemberIds } : {}),
    });
    setStaffQuery("");
    setParticipantConfirmId(null);
    showMessage({ type: "ok", text: result.alreadySignedUp ? rb.msgAlreadySignedUp : rb.msgParticipantAdded });
  }

  async function staffRemoveSignup(day: TrainingDayView, memberId: string) {
    if (!day.id) return;
    setBusy(`staff-remove-${day.id}-${memberId}`);
    const result = await post<{ signupCount: number; signups: TrainingSignup[]; attendedMemberIds?: string[] }>({
      action: "staff-remove-signup",
      dayId: day.id,
      memberId,
    });
    setBusy(null);
    if (!result.ok) {
      setParticipantError(result.error);
      showMessage({ type: "err", text: result.error });
      return;
    }
    patchDay(day.id, {
      signup_count: result.signupCount,
      signups: result.signups,
      ...(Array.isArray(result.attendedMemberIds) ? { attended_member_ids: result.attendedMemberIds } : {}),
    });
    showMessage({ type: "ok", text: rb.msgParticipantRemoved });
  }

  /** 운영진 — ✕ → [예] 를 누른 크루원만 통합 명단에서 제외 (출석 취소 + 참여 신청 삭제 · 기존 API 재사용) */
  async function removeParticipant(
    day: TrainingDayView,
    row: { id: string; attended: boolean; signedUp: boolean },
  ) {
    if (!day.id) return;
    setBusy(`participant-remove-${day.id}-${row.id}`);
    setParticipantError(null);
    let ok = true;
    // 1) 출석 중이면 먼저 출석 취소 — 참여 신청 없이 출석으로만 명단에 있던 크루원도 함께 정리된다
    if (row.attended) {
      const result = await post<{ attended: boolean; attendedMemberIds: string[] }>({
        action: "toggle-attendance",
        dayId: day.id,
        memberId: row.id,
      });
      if (!result.ok) {
        setParticipantError(result.error);
        ok = false;
      } else {
        patchDay(day.id, { attended_member_ids: result.attendedMemberIds });
      }
    }
    // 2) 참여 신청이 있으면 참여 신청 삭제 (자동 출석도 함께 정리)
    if (ok && row.signedUp) {
      const result = await post<{ signupCount: number; signups: TrainingSignup[]; attendedMemberIds?: string[] }>({
        action: "staff-remove-signup",
        dayId: day.id,
        memberId: row.id,
      });
      if (!result.ok) {
        setParticipantError(result.error);
        ok = false;
      } else {
        patchDay(day.id, {
          signup_count: result.signupCount,
          signups: result.signups,
          ...(Array.isArray(result.attendedMemberIds) ? { attended_member_ids: result.attendedMemberIds } : {}),
        });
      }
    }
    setBusy(null);
    if (!ok) return;
    setParticipantConfirmId(null);
    showMessage({ type: "ok", text: rb.msgParticipantRemoved });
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
    setParticipantError(null);
    const result = await post<{ attended: boolean; attendedMemberIds: string[] }>({
      action: "toggle-attendance",
      dayId: day.id,
      memberId,
    });
    setBusy(null);
    if (!result.ok) {
      patchDay(day.id, { attended_member_ids: prev });
      setParticipantError(result.error);
      showMessage({ type: "err", text: result.error });
      return;
    }
    patchDay(day.id, { attended_member_ids: result.attendedMemberIds });
    showMessage({
      type: "ok",
      text: result.attended ? rb.msgAttendanceRestored : rb.msgAttendanceCancelled,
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
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpenDay(focusWeekday);
    const timer = window.setTimeout(() => {
      const el = document.querySelector(`[data-testid="view-day-${focusWeekday}"]`);
      if (el && "scrollIntoView" in el) {
        (el as HTMLElement).scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [focusWeekday]);

  // 저장된 장소 [장소만 넣기] 대상 요일 — 직접 고른 요일이 없으면 현재 펼쳐진 요일(없으면 월요일)
  const libraryTargetDay: TrainingWeekday = placeTargetDay ?? openEditorDay ?? 0;

  const contentDayCount = bundle.days.filter((d) => trainingDayHasContent(d)).length;
  const totalSignups = visibleDays.reduce((n, d) => n + d.signup_count, 0);

  return (
    <div className="space-y-4">
      {/* 상단 1개의 컴팩트 컨트롤 박스 — ← 뒤로가기(공유 링크만) · 제목 · 우상단 공유/링크 아이콘 · 주차 이동 · 매주 정기런 + 편집 */}
      <section className="panel p-3 sm:p-3.5" data-testid="training-board">
        <div className="flex items-center gap-1.5">
          {backHref ? (
            <Link
              href={backHref}
              data-testid="shared-training-room-link"
              aria-label={`${bundle.crewName} 크루방으로 돌아가기`}
              title={`${bundle.crewName} 크루방으로`}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-sky-200 bg-white text-slate-600 transition hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 12H5" />
                <path d="M11 18l-6-6 6-6" />
              </svg>
            </Link>
          ) : null}
          <h1 className="min-w-0 truncate text-[17px] font-extrabold tracking-tight text-slate-900 sm:text-[19px]" data-testid="training-title">
            {rb.title}
          </h1>
          {/* 우상단 아이콘 버튼 2개 (글자 없음) — 공유 시트(왼쪽) · 링크 복사(오른쪽) */}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <ShareLinkButton
              testId="training-share-button"
              url={trainingShareUrl()}
              label={
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                </svg>
              }
              ariaLabel={rb.shareCopyAria}
              busyLabel={<span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" aria-hidden="true" />}
              title={rb.shareCopyTitle}
              nativeShare
              nativeFirst
              nativeTestId="training-share-native-button"
              nativeLabel={
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" />
                  <path d="M16 6l-4-4-4 4" />
                  <path d="M12 2v13" />
                </svg>
              }
              nativeAriaLabel={rb.shareNativeAria}
              shareTitle={formatMessage(rb.shareTitle, { crew: bundle.crewName, week: bundle.weekLabel })}
              shareText={rb.shareText}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-sky-200 bg-white text-slate-600 transition hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700 disabled:opacity-50"
              nativeClassName="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-sky-200 bg-white text-slate-600 transition hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700 disabled:opacity-50"
            />
          </div>
        </div>

        <div className="mt-1.5 flex items-center gap-1.5">
          <span
            data-testid="week-label"
            className="inline-flex min-w-0 items-center gap-1 rounded-lg border border-sky-100 bg-sky-50 px-2 py-1 text-[11.5px] font-extrabold tabular-nums text-slate-800"
          >
            <span className="truncate">📅 {bundle.weekLabel}</span>
          </span>
        </div>

        <div className="mt-2 flex items-center gap-1" role="group" aria-label={rb.weekNavAria}>
          {weekHrefBase ? (
            <>
              <Link
                data-testid="week-prev"
                className="inline-flex h-7 items-center whitespace-nowrap rounded-lg border border-sky-100 bg-white px-2 text-[11px] font-extrabold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50"
                href={weekHrefFor(addDays(bundle.weekStart, -7))}
                scroll={false}
              >
                {rb.prevWeek}
              </Link>
              <Link
                data-testid="week-today"
                aria-current={bundle.isCurrentWeek ? "date" : undefined}
                className={`inline-flex h-7 items-center whitespace-nowrap rounded-lg border px-2 text-[11px] font-extrabold transition-colors ${
                  bundle.isCurrentWeek
                    ? "border-blue-500 bg-blue-600 text-white shadow-sm"
                    : "border-sky-100 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50"
                }`}
                href={weekHrefFor(currentWeekStart)}
                scroll={false}
              >
                {rb.thisWeek}
              </Link>
              <Link
                data-testid="week-next"
                className="inline-flex h-7 items-center whitespace-nowrap rounded-lg border border-sky-100 bg-white px-2 text-[11px] font-extrabold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50"
                href={weekHrefFor(addDays(bundle.weekStart, 7))}
                scroll={false}
              >
                {rb.nextWeek}
              </Link>
            </>
          ) : (
            <>
              <button
                type="button"
                data-testid="week-prev"
                className="inline-flex h-7 items-center whitespace-nowrap rounded-lg border border-sky-100 bg-white px-2 text-[11px] font-extrabold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 disabled:opacity-50"
                disabled={loadingWeek}
                onClick={() => goWeek(addDays(bundle.weekStart, -7))}
              >
                {rb.prevWeek}
              </button>
              <button
                type="button"
                data-testid="week-today"
                aria-current={bundle.isCurrentWeek ? "date" : undefined}
                className={`inline-flex h-7 items-center whitespace-nowrap rounded-lg border px-2 text-[11px] font-extrabold transition-colors ${
                  bundle.isCurrentWeek
                    ? "border-blue-500 bg-blue-600 text-white shadow-sm"
                    : "border-sky-100 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50"
                }`}
                disabled={loadingWeek}
                onClick={() => goWeek(currentWeekStart)}
              >
                {rb.thisWeek}
              </button>
              <button
                type="button"
                data-testid="week-next"
                className="inline-flex h-7 items-center whitespace-nowrap rounded-lg border border-sky-100 bg-white px-2 text-[11px] font-extrabold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 disabled:opacity-50"
                disabled={loadingWeek}
                onClick={() => goWeek(addDays(bundle.weekStart, 7))}
              >
                {rb.nextWeek}
              </button>
            </>
          )}
          <span className="ml-auto text-right text-[10px] font-bold leading-tight text-slate-400" aria-live="polite">
            {loadingWeek ? (
              <span data-testid="training-week-loading" className="text-blue-700">
                {rb.loading}
              </span>
            ) : (
              formatMessage(rb.daysEntered, { days: contentDayCount, signups: totalSignups })
            )}
          </span>
        </div>

        {/* 구분선 아래 마지막 줄 — 매주 정기런 초록 박스(연필 아이콘 포함) + 오른쪽 [↻ 편집] */}
        {canEdit || bundle.regularRun.weekdays.length > 0 ? (
          <div className="mt-2 flex items-center gap-1.5 border-t border-sky-50 pt-2">
            <RegularRunCard
              variant="inline"
              schedule={bundle.regularRun}
              canEdit={canEdit}
              onOpen={() => setRegularRunModal({ mode: "schedule" })}
            />
            {canEdit ? (
              <button
                type="button"
                data-testid="training-view-flip-button"
                data-view={view}
                aria-label={view === "front" ? rb.flipAriaToBack : rb.flipAriaToFront}
                title={view === "front" ? rb.flipTitleToBack : rb.flipTitleToFront}
                aria-pressed={view === "back"}
                onClick={() => setView((v) => (v === "front" ? "back" : "front"))}
                className={`ml-auto inline-flex h-8 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11px] font-extrabold transition active:scale-95 ${
                  view === "back"
                    ? "border-blue-500 bg-blue-600 text-white shadow-sm"
                    : "border-sky-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700"
                }`}
              >
                <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                  <path d="M21 3v6h-6" />
                </svg>
                {view === "front" ? rb.flipLabelEdit : rb.flipLabelMember}
              </button>
            ) : null}
          </div>
        ) : null}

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
                  title={recentWeeks.length > 0 ? rb.loadLastWeekTitleHas : rb.loadLastWeekTitleNone}
                  onClick={() => setLoadPrevOpen(true)}
                >
                  {rb.loadLastWeek}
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
                  {rb.saveSet}
                </button>
                <button
                  type="button"
                  data-testid="save-week-top"
                  className="btn-primary !h-8 !px-3.5 !py-0 !text-[12px]"
                  disabled={busy === "save-week"}
                  onClick={() => void saveWeek()}
                >
                  {busy === "save-week" ? m.common.saving : rb.saveSchedule}
                </button>
                {dirty ? <span className="text-[11px] font-bold text-amber-600">{rb.unsavedShort}</span> : null}
                <span className="ml-auto text-[10.5px] font-bold text-slate-400">
                  {formatMessage(rb.daysEntered, { days: contentDayCount, signups: totalSignups })}
                </span>
              </div>
              <h2 className="px-0.5 text-[12px] font-extrabold text-slate-600">
                {rb.editorHeading} <span className="font-bold text-slate-400">{rb.editorHeadingHint}</span>
              </h2>
          {draft.map((day) => {
            const savedDay = bundle.days.find((d) => d.weekday === day.weekday);
            const signups = savedDay?.signups ?? [];
            const places = bundle.library.places;
            const presets = bundle.library.presets;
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
                    {wdLabel(day.weekday)}
                  </span>
                  <span className="w-9 shrink-0 text-[11px] font-bold tabular-nums text-slate-500">
                    {day.schedule_date ? day.schedule_date.slice(5).replace("-", ".") : ""}
                  </span>
                  {day.is_regular_run ? (
                    <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                      {rb.chipRegular}
                    </span>
                  ) : null}
                  {weeklyFixed ? (
                    <span
                      data-testid={`editor-day-weekly-${day.weekday}`}
                      aria-label={weeklyRepeatLabel}
                      title={weeklyRepeatLabel}
                      className="shrink-0 text-[11px] leading-none text-blue-700"
                    >
                      🔁
                    </span>
                  ) : null}
                  {savedDay?.regular_run_skipped ? (
                    <span
                      data-testid={`editor-day-skipped-${day.weekday}`}
                      className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-700"
                    >
                      {rb.chipSkip}
                    </span>
                  ) : null}
                  {day.is_hidden ? (
                    <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-500">{rb.chipHidden}</span>
                  ) : null}
                  <span
                    className={`min-w-0 flex-1 truncate text-[13px] font-extrabold ${
                      hasContent ? "text-slate-900" : "font-bold text-slate-300"
                    }`}
                  >
                    {hasContent ? firstLine || rb.rowTrainingFallback : rb.rowNoTraining}
                  </span>
                  {timeText ? (
                    <span
                      data-testid={`editor-day-time-${day.weekday}`}
                      className="shrink-0 text-[11px] font-bold tabular-nums text-blue-700"
                    >
                      🕒 {timeText}
                    </span>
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
                        {formatDateWithWeekdayLabel(day.schedule_date, locale) ?? ""}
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
                          {rb.chipRegular}
                        </label>
                        <label
                          className="flex cursor-pointer items-center gap-1.5 text-[11.5px] font-bold text-blue-700"
                          title={rb.quickFixTitle}
                        >
                          <input
                            type="checkbox"
                            data-testid={`day-weekly-fix-${day.weekday}`}
                            className="h-3.5 w-3.5 accent-blue-600"
                            checked={weeklyFixed}
                            disabled={busy === `weekly-fix-${day.weekday}`}
                            onChange={() => void quickToggleWeeklyFix(day)}
                          />
                          {rb.quickFixLabel}
                        </label>
                        <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] font-semibold text-slate-500">
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 accent-blue-600"
                            checked={day.is_hidden}
                            onChange={(e) => updateDay(day.weekday, { is_hidden: e.target.checked })}
                          />
                          {rb.hideFromMembers}
                        </label>
                      </div>
                    </div>

                    {weeklyScheduledDate ? (
                      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-emerald-100 bg-emerald-50/60 px-2.5 py-1.5">
                        <span className="text-[10.5px] font-bold text-emerald-800">
                          {rb.weeklyScheduledNote}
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
                            {rb.editThisWeekOnly}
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
                            {rb.editWeeklyRepeat}
                          </button>
                        </div>
                      </div>
                    ) : null}

                    <div className="space-y-2">
                      {/* ⚡ 훈련 프리셋 — 1탭으로 제목·시간·장소·지도 링크·거리·페이스·내용 채우기 */}
                      <div className="flex min-w-0 items-center gap-1.5" data-testid={`day-preset-strip-${day.weekday}`}>
                        <span className="shrink-0 text-[10.5px] font-extrabold text-slate-400">{rb.presetHeading}</span>
                        <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto px-0.5 py-0.5">
                          {presets.map((preset, index) => (
                            <button
                              key={preset.id}
                              type="button"
                              data-testid={`day-preset-chip-${day.weekday}-${index}`}
                              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-indigo-200 bg-white px-2.5 text-[11px] font-extrabold text-indigo-700 transition-colors hover:border-indigo-400 hover:bg-indigo-50 active:scale-95"
                              title={rb.presetChipTitle}
                              onClick={() => applyPresetToDay(day.weekday, preset)}
                            >
                              {preset.kind === "regular" ? "🏃" : "⚡"} {preset.name}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          data-testid={`day-preset-save-${day.weekday}`}
                          className="shrink-0 whitespace-nowrap rounded-full border border-sky-200 bg-white px-2 py-1 text-[10.5px] font-extrabold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
                          onClick={() => openPresetSave(day.weekday)}
                        >
                          {rb.presetSaveBtn}
                        </button>
                      </div>
                      <textarea
                        data-testid={`day-summary-${day.weekday}`}
                        aria-label={formatMessage(rb.ariaDaySummary, { day: wdLabel(day.weekday) })}
                        rows={2}
                        className="field resize-y text-[13px]"
                        placeholder={rb.phSummary}
                        value={day.training_summary}
                        onChange={(e) => updateDay(day.weekday, { training_summary: e.target.value })}
                      />
                      <div className="grid gap-2 sm:grid-cols-3">
                        <SmartTimeInput
                          testId={`day-time-${day.weekday}`}
                          ariaLabel={formatMessage(rb.ariaDayTime, { day: wdLabel(day.weekday) })}
                          className="field text-[13px]"
                          placeholder={rb.phTime}
                          value={day.training_time}
                          onChange={(next) => updateDay(day.weekday, { training_time: next })}
                          messages={{ format: rb.errTimeFormat, range: rb.errTimeRange }}
                        />
                        <input
                          data-testid={`day-distance-${day.weekday}`}
                          aria-label={formatMessage(rb.ariaDayDistance, { day: wdLabel(day.weekday) })}
                          className="field text-[13px]"
                          placeholder={rb.phDistance}
                          value={day.target_distance}
                          onChange={(e) => updateDay(day.weekday, { target_distance: e.target.value })}
                        />
                        <input
                          data-testid={`day-pace-${day.weekday}`}
                          aria-label={formatMessage(rb.ariaDayPace, { day: wdLabel(day.weekday) })}
                          className="field text-[13px]"
                          placeholder={rb.phPace}
                          value={day.target_pace}
                          onChange={(e) => updateDay(day.weekday, { target_pace: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="flex min-w-0 items-stretch gap-1.5">
                            <input
                              data-testid={`day-location-${day.weekday}`}
                              aria-label={formatMessage(rb.ariaDayLocation, { day: wdLabel(day.weekday) })}
                              className="field min-w-0 flex-1 text-[13px]"
                              placeholder={rb.phLocation}
                              value={day.location_label}
                              onChange={(e) => updateDay(day.weekday, { location_label: e.target.value })}
                            />
                            <button
                              type="button"
                              data-testid={`save-place-${day.weekday}`}
                              className="btn-ghost shrink-0 whitespace-nowrap !px-2.5 !py-0 !text-[11.5px] !font-extrabold"
                              disabled={savePlaceBusy || !day.location_label.trim()}
                              title={rb.savePlaceTitle}
                              onClick={() => savePlaceForDay(day)}
                            >
                              {savePlaceBusy ? m.common.saving : rb.savePlace}
                            </button>
                          </div>
                          <MapLinkInput
                            testId={`day-map-${day.weekday}`}
                            ariaLabel={formatMessage(rb.ariaDayMap, { day: wdLabel(day.weekday) })}
                            className="field text-[13px]"
                            placeholder={rb.phMap}
                            value={day.map_url}
                            onChange={(next) => updateDay(day.weekday, { map_url: next })}
                            messages={{ protocol: rb.errMapLinkProtocol, format: rb.errMapLinkFormat }}
                          />
                        </div>

                        {places.length > 0 ? (
                          <div className="flex min-w-0 items-center gap-2" data-testid={`place-strip-${day.weekday}`}>
                            <span className="shrink-0 text-[10.5px] font-extrabold text-slate-400">
                              {rb.savedPlaces}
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
                                  title={formatMessage(rb.placeChipTitle, { target: place.map_url || place.location_label })}
                                  onClick={() => applyPlace(day.weekday, place)}
                                >
                                  📍 {place.location_label}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <p className="text-[10.5px] font-semibold text-slate-400">
                            {rb.placeHint}
                          </p>
                        )}
                      </div>

                      {savedDay?.id && signups.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-sky-50/70 px-2 py-1.5">
                          <span className="text-[10.5px] font-bold text-slate-500">{rb.signupsLabel}</span>
                          {signups.map((s) => (
                            <span
                              key={s.member_id}
                              className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-1.5 py-0.5 text-[10.5px] font-bold text-slate-700"
                            >
                              {s.member_name}
                              <button
                                type="button"
                                aria-label={formatMessage(rb.removeSignupAria, { name: s.member_name })}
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
                              {rb.autoAttendNote}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                    {/* 펼친 요일 카드 우측 하단 [저장] — 위로 스크롤하지 않고 바로 저장한다 */}
                    <div className="flex items-center justify-end pt-0.5">
                      <button
                        type="button"
                        data-testid={`day-save-${day.weekday}`}
                        className="btn-primary !h-8 !px-3.5 !py-0 !text-[12px]"
                        disabled={busy === "save-week"}
                        onClick={() => void saveWeek({ toast: true })}
                      >
                        {busy === "save-week" ? m.common.saving : m.common.save}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}

          <div className="flex items-center justify-end gap-2 pt-1">
            {dirty ? <span className="text-[11px] font-bold text-amber-600">{rb.unsavedFull}</span> : null}
            <button
              type="button"
              data-testid="save-week-bottom"
              className="btn-primary !h-8 !px-3.5 !py-0 !text-[12px]"
              disabled={busy === "save-week"}
              onClick={() => void saveWeek()}
            >
              {busy === "save-week" ? m.common.saving : rb.saveSchedule}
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
              <p className="text-[13.5px] font-bold text-slate-900">{rb.emptyWeekTitle}</p>
              <p className="mt-0.5 text-[12px] text-slate-500">{rb.emptyWeekDesc}</p>
            </div>
          ) : (
            <div className="panel overflow-hidden !p-0" data-testid="training-week-list">
              <ul className="divide-y divide-sky-50">
                {bundle.days.map((day) => {
                  if (!isTrainingDayVotable(day)) {
                    const skippedRegular = Boolean(day.regular_run_skipped);
                    return (
                      <li
                        key={`rest-${day.weekday}`}
                        data-testid={`view-day-${day.weekday}`}
                        data-skipped-regular={skippedRegular ? "true" : "false"}
                        className={`flex items-center gap-2 px-2.5 py-2 ${skippedRegular ? "bg-emerald-50/40" : ""}`}
                      >
                        <span
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-extrabold ${
                            skippedRegular ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-400"
                          }`}
                        >
                          {day.weekday_label}
                        </span>
                        <span className="w-9 shrink-0 text-[10.5px] font-semibold tabular-nums text-slate-400">
                          {day.schedule_date ? day.schedule_date.slice(5).replace("-", ".") : ""}
                        </span>
                        {skippedRegular ? (
                          <span
                            data-testid={`view-day-skipped-${day.weekday}`}
                            className="min-w-0 flex-1 truncate text-[11.5px] font-extrabold text-emerald-700"
                          >
                            {rb.skippedRegularRow}
                          </span>
                        ) : (
                          <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold text-slate-400">{restLabel(day, rb)}</span>
                        )}
                        {canEdit && skippedRegular ? (
                          <button
                            type="button"
                            data-testid={`view-day-edit-${day.weekday}`}
                            onClick={() => setRegularRunModal({ mode: "week", dateKey: day.schedule_date ?? undefined })}
                            className="ml-auto shrink-0 rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[11px] font-extrabold text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-50"
                          >
                            {rb.editBtn}
                          </button>
                        ) : null}
                      </li>
                    );
                  }
                  const pending = busy === `signup-${day.id ?? day.schedule_date ?? day.weekday}`;
                  const timesLabel = formatTrainingTimesLabel(day.training_time);
                  const firstLine = day.training_summary.trim().split("\n")[0] ?? "";
                  const isOpen = openDay === day.weekday;
                  const dayLabel = localizeWeekday(day.weekday_label, locale);
                  const weeklyRegular = Boolean(
                    day.is_regular_run &&
                      hasRecurringRegularRun(bundle.regularRun) &&
                      isRegularRunWeekday(bundle.regularRun, day.weekday),
                  );
                  // 정기런 줄은 "🏃 정기런" 배지로 이미 보이므로 제목이 같은 말이면 겹쳐 쓰지 않는다
                  const summaryTitle = day.is_regular_run
                    ? firstLine && !/^(🏃\s*)?정기런$/.test(firstLine.trim())
                      ? firstLine
                      : ""
                    : firstLine || rb.rowTrainingFallback;
                  return (
                    <li
                      key={`day-${day.weekday}`}
                      data-testid={`view-day-${day.weekday}`}
                      data-open={isOpen ? "true" : "false"}
                      data-focused={focusWeekday === day.weekday ? "true" : undefined}
                      className={`${focusWeekday === day.weekday ? "bg-blue-50/40 ring-1 ring-inset ring-blue-300 " : ""}${isOpen ? "bg-sky-50/40" : ""}`}
                    >
                      {/* 1줄 요약 — 요일 · 날짜 · 정기런/훈련명 · 🙋N명(참여자 목록) · [참여] 1탭 토글 (켜지면 폭 그대로 파란 불·노브 왼쪽) */}
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5">
                        <button
                          type="button"
                          data-testid={`view-day-toggle-${day.weekday}`}
                          aria-expanded={isOpen}
                          aria-label={formatMessage(rb.viewDayToggleAria, { day: dayLabel })}
                          onClick={() => setOpenDay(isOpen ? null : day.weekday)}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          <span
                            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-extrabold text-white ${
                              day.is_regular_run ? "bg-emerald-600" : "bg-blue-600"
                            }`}
                          >
                            {day.weekday_label}
                          </span>
                          <span className="w-8 shrink-0 text-[10.5px] font-bold tabular-nums text-slate-400">
                            {day.schedule_date ? day.schedule_date.slice(5).replace("-", ".") : ""}
                          </span>
                          {day.is_regular_run ? (
                            <span
                              data-testid={`view-day-regular-${day.weekday}`}
                              className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700"
                            >
                              {rb.chipRegular}
                            </span>
                          ) : null}
                          {weeklyRegular ? (
                            <span
                              data-testid={`view-day-weekly-${day.weekday}`}
                              aria-label={weeklyRepeatLabel}
                              title={weeklyRepeatLabel}
                              className="shrink-0 text-[11px] leading-none text-blue-700"
                            >
                              🔁
                            </span>
                          ) : null}
                          {summaryTitle ? (
                            <span
                              className="min-w-0 flex-1 truncate text-[12.5px] font-extrabold text-slate-900"
                              title={day.training_summary}
                            >
                              {summaryTitle}
                            </span>
                          ) : (
                            <span className="min-w-0 flex-1" />
                          )}
                          {timesLabel ? (
                            <span
                              data-testid={`view-day-time-${day.weekday}`}
                              className="shrink-0 text-[10.5px] font-bold tabular-nums text-blue-700"
                            >
                              🕒 {timesLabel}
                            </span>
                          ) : null}
                          <svg
                            viewBox="0 0 24 24"
                            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={2.6}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M6 9l6 6 6-6" />
                          </svg>
                        </button>
                        {day.id ? (
                          <button
                            type="button"
                            data-testid={`view-day-count-${day.weekday}`}
                            data-count={day.signup_count}
                            aria-haspopup="dialog"
                            aria-label={formatMessage(rb.viewCountAria, { day: dayLabel, n: day.signup_count })}
                            onClick={() => openParticipantModal(day.id)}
                            className="inline-flex h-7 shrink-0 items-center justify-center rounded-full border border-blue-100 bg-blue-50/70 px-2 text-[11px] font-extrabold whitespace-nowrap text-blue-700 tabular-nums transition hover:border-blue-300 hover:bg-blue-100 active:scale-95"
                          >
                            🙋 {day.signup_count}
                          </button>
                        ) : (
                          <span className="inline-flex h-7 shrink-0 items-center justify-center rounded-full border border-blue-100 bg-blue-50/50 px-2 text-[11px] font-extrabold whitespace-nowrap text-blue-700/70 tabular-nums">
                            🙋 {day.signup_count}
                          </span>
                        )}
                        {isGuest && guestLoginHref ? (
                          <Link
                            href={guestLoginHref}
                            data-testid={`signup-login-${day.weekday}`}
                            aria-label={formatMessage(rb.ariaLoginToJoin, { day: dayLabel })}
                            className="inline-flex h-8 shrink-0 items-center justify-center rounded-full border border-blue-300 bg-white px-2.5 text-[11px] font-extrabold text-blue-700 transition hover:bg-blue-50"
                          >
                            {rb.join}
                          </Link>
                        ) : (
                          <RsvpSwitchToggle
                            testId={`signup-toggle-${day.weekday}`}
                            active={day.is_signed_up}
                            pending={pending}
                            disabled={!day.id && !day.is_projected_regular_run}
                            joinLabel={rb.toggleJoin}
                            joinedLabel={rb.toggleJoined}
                            pendingLabel={rb.processing}
                            ariaLabelJoin={rb.toggleAriaInactive}
                            ariaLabelCancel={rb.toggleAriaActive}
                            onToggle={() => toggleSignup(day)}
                          />
                        )}
                      </div>

                      {/* 요일을 탭하면 펼쳐지는 상세 — 훈련 내용 · 시간/거리/페이스/장소 · 출석 현황 · 링크/수정 */}
                      {isOpen ? (
                        <div className="border-t border-sky-100 bg-sky-50/30 px-2.5 pt-2 pb-2.5" data-testid={`view-day-detail-${day.weekday}`}>
                          {day.is_projected_regular_run || day.regular_run_customized || day.regular_run_skipped ? (
                            <div className="mb-1 flex flex-wrap items-center gap-1">
                              {day.is_projected_regular_run ? (
                                <span
                                  data-testid={`view-day-recurring-${day.weekday}`}
                                  aria-label={weeklyRepeatLabel}
                                  title={weeklyRepeatLabel}
                                  className="shrink-0 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-blue-700"
                                >
                                  🔁
                                </span>
                              ) : null}
                              {day.regular_run_customized ? (
                                <span
                                  data-testid={`view-day-customized-${day.weekday}`}
                                  className="shrink-0 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-extrabold text-indigo-700"
                                >
                                  {rb.chipCustomized}
                                </span>
                              ) : null}
                              {day.regular_run_skipped ? (
                                <span
                                  data-testid={`view-day-skipped-${day.weekday}`}
                                  className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-700"
                                >
                                  {rb.chipRegularSkipped}
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                          {day.training_summary.trim() ? (
                            <p
                              className={`text-[12.5px] font-bold leading-relaxed text-slate-800 ${
                                day.is_regular_run ? "whitespace-pre-line" : ""
                              }`}
                            >
                              {day.training_summary.trim()}
                            </p>
                          ) : null}
                          {timesLabel || day.target_distance || day.target_pace || day.location_label ? (
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] font-bold text-slate-600">
                              {timesLabel ? <span className="tabular-nums text-blue-700">🕒 {timesLabel}</span> : null}
                              {day.target_distance ? <span>🎯 {day.target_distance}</span> : null}
                              {day.target_pace ? <span>⚡ {day.target_pace}</span> : null}
                              {day.location_label ? (
                                <span className="inline-flex min-w-0 items-center gap-1">
                                  {day.map_href ? (
                                    <a
                                      href={day.map_href}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      data-testid={`view-day-map-${day.weekday}`}
                                      title={rb.mapOpenTitle}
                                      onClick={(e) => e.stopPropagation()}
                                      className="min-w-0 truncate rounded text-[11.5px] font-bold text-blue-700 underline decoration-blue-200 underline-offset-2 hover:text-blue-900"
                                    >
                                      📍 {day.location_label} ↗
                                    </a>
                                  ) : (
                                    <span className="truncate">📍 {day.location_label}</span>
                                  )}
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                          {day.regular_run_alongside ? (
                            <span
                              data-testid={`view-day-alongside-${day.weekday}`}
                              className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] font-extrabold text-emerald-700"
                            >
                              <span className="rounded-full bg-emerald-50 px-1.5 py-0.5">{rb.chipRegular}</span>
                              {day.regular_run_alongside.time ? (
                                <span className="tabular-nums">🕒 {day.regular_run_alongside.time}</span>
                              ) : null}
                              {day.regular_run_alongside.location ? <span>📍 {day.regular_run_alongside.location}</span> : null}
                            </span>
                          ) : null}
                          {day.is_regular_run ? (
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] font-bold">
                              {day.id ? (
                                <button
                                  type="button"
                                  data-testid={`view-day-attendance-${day.weekday}`}
                                  aria-haspopup="dialog"
                                  aria-label={formatMessage(rb.attendCountAria, { day: dayLabel, n: day.attended_member_ids.length })}
                                  onClick={() => openParticipantModal(day.id)}
                                  className={`inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[11px] font-extrabold whitespace-nowrap transition active:scale-95 ${
                                    day.attended_member_ids.length > 0
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-300 hover:bg-emerald-100"
                                      : "border-emerald-100 bg-white text-emerald-600/80 hover:border-emerald-200 hover:bg-emerald-50"
                                  }`}
                                >
                                  {formatMessage(rb.attendCount, { n: day.attended_member_ids.length })}
                                  <svg
                                    viewBox="0 0 24 24"
                                    className="h-3 w-3 shrink-0"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth={2.8}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                  >
                                    <path d="M9 6l6 6-6 6" />
                                  </svg>
                                </button>
                              ) : (
                                <span
                                  data-testid={`view-day-attendance-${day.weekday}`}
                                  className={day.attended_member_ids.length > 0 ? "text-emerald-700" : "text-emerald-600/80"}
                                >
                                  {formatMessage(rb.attendCount, { n: day.attended_member_ids.length })}
                                </span>
                              )}
                            </div>
                          ) : null}
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <ShareLinkButton
                              testId={`day-share-${day.weekday}`}
                              url={trainingShareUrl(day.schedule_date)}
                              label="🔗"
                              title={formatMessage(rb.dayShareTitle, { day: dayLabel, date: day.schedule_date ?? "" })}
                              shareTitle={formatMessage(rb.dayShareTitleText, { crew: bundle.crewName, label: day.schedule_date_label ?? bundle.weekLabel })}
                              shareText={rb.shareText}
                              className="inline-flex h-7 w-8 shrink-0 items-center justify-center rounded-lg border border-sky-200 bg-white text-[12px] leading-none text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
                            />
                            {canEdit ? (
                              <button
                                type="button"
                                data-testid={`view-day-edit-${day.weekday}`}
                                aria-label={formatMessage(rb.ariaEditSchedule, { day: dayLabel })}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  editScheduleDay(day);
                                }}
                                className="inline-flex h-7 shrink-0 items-center justify-center rounded-lg border border-sky-200 bg-white px-2.5 text-[11px] font-extrabold text-slate-600 transition hover:border-blue-300 hover:text-blue-700"
                              >
                                {rb.editBtn}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {mySignedCount > 0 ? (
            <p className="text-center text-[11.5px] font-semibold text-blue-700">
              {formatMessage(rb.mySigned, { n: mySignedCount })}
            </p>
          ) : null}
          {isGuest && guestLoginHref ? (
            <div className="panel flex flex-col items-center gap-2 p-3.5 text-center" data-testid="training-guest-cta">
              <p className="text-[12.5px] font-bold text-slate-600">
                {formatMessage(rb.guestAsk, { crew: bundle.crewName })}
              </p>
              <Link
                href={guestLoginHref}
                data-testid="training-guest-login"
                className="btn-primary !h-9 !px-4 !py-0 !text-[12.5px]"
              >
                {rb.guestLogin}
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
              {rb.libraryTitle}{" "}
              <span className="font-bold text-slate-400">
                {formatMessage(rb.libraryCounts, {
                  sets: bundle.library.templates.length,
                  weeks: bundle.library.weekSnapshots.length,
                  places: bundle.library.places.length,
                })}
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
                aria-label={rb.libraryTabsAria}
                className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5"
              >
                {(
                  [
                    { key: "places", label: formatMessage(rb.tabPlaces, { n: bundle.library.places.length }) },
                    { key: "templates", label: formatMessage(rb.tabTemplates, { n: bundle.library.templates.length }) },
                    { key: "presets", label: formatMessage(rb.tabPresets, { n: bundle.library.presets.length }) },
                    { key: "weeks", label: formatMessage(rb.tabWeeks, { n: bundle.library.weekSnapshots.length }) },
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
                        {rb.addPlaceHeading} <span className="font-bold text-slate-400">{rb.addPlaceHint}</span>
                      </p>
                      <div className="mt-1.5 grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                        <input
                          data-testid="library-place-new-label"
                          aria-label={rb.ariaNewPlaceName}
                          className="field min-w-0 !py-1.5 !text-[12.5px]"
                          placeholder={rb.phNewPlaceName}
                          maxLength={80}
                          value={newPlaceLabel}
                          onChange={(e) => setNewPlaceLabel(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void addPlaceFromLibrary();
                          }}
                        />
                        <MapLinkInput
                          testId="library-place-new-map"
                          ariaLabel={rb.ariaNewPlaceMap}
                          className="field min-w-0 !py-1.5 !text-[12.5px]"
                          placeholder={rb.phMap}
                          value={newPlaceMap}
                          onChange={setNewPlaceMap}
                          messages={{ protocol: rb.errMapLinkProtocol, format: rb.errMapLinkFormat }}
                          onEnter={() => void addPlaceFromLibrary()}
                        />
                        <button
                          type="button"
                          data-testid="library-place-add-btn"
                          className="btn-primary shrink-0 whitespace-nowrap !px-3 !py-1.5 !text-[11.5px]"
                          disabled={busy === "place-new" || !newPlaceLabel.trim()}
                          onClick={() => void addPlaceFromLibrary()}
                        >
                          {busy === "place-new" ? m.common.saving : rb.addPlaceBtn}
                        </button>
                      </div>
                    </div>

                    {bundle.library.places.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-sky-100 bg-sky-50/40 px-3 py-4 text-center text-[11.5px] text-slate-500">
                        {rb.noPlaces}
                      </p>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <label
                            htmlFor="library-place-target-day"
                            className="text-[11px] font-extrabold text-slate-600"
                          >
                            {rb.targetDayLabel}
                          </label>
                          <select
                            id="library-place-target-day"
                            data-testid="library-place-target-day"
                            className="field !w-auto !py-1 !text-[12px] !font-bold"
                            value={libraryTargetDay}
                            onChange={(e) => setPlaceTargetDay(Number(e.target.value) as TrainingWeekday)}
                          >
                            {Array.from({ length: 7 }, (_, i) => i as TrainingWeekday).map((i) => (
                              <option key={i} value={i}>
                                {formatMessage(rb.dayOption, { day: wdLabel(i) })}
                                {i === openEditorDay ? rb.openSuffix : ""}
                              </option>
                            ))}
                          </select>
                          <span className="text-[10.5px] font-semibold text-slate-400">
                            {rb.placeOnlyHint}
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
                                  aria-label={rb.ariaEditPlaceName}
                                  className="field !py-1.5 !text-[12.5px]"
                                  placeholder={rb.phPlaceName}
                                  maxLength={80}
                                  value={editPlaceLabel}
                                  onChange={(e) => setEditPlaceLabel(e.target.value)}
                                />
                                <MapLinkInput
                                  testId={`library-place-edit-map-${index}`}
                                  ariaLabel={rb.ariaEditPlaceMap}
                                  className="field !py-1.5 !text-[12.5px]"
                                  placeholder={rb.phMap}
                                  value={editPlaceMap}
                                  onChange={setEditPlaceMap}
                                  messages={{ protocol: rb.errMapLinkProtocol, format: rb.errMapLinkFormat }}
                                  onEnter={() => void saveEditPlace(place)}
                                />
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    data-testid={`library-place-edit-cancel-${index}`}
                                    className="btn-ghost !h-7 !px-2.5 !py-0 !text-[11px]"
                                    disabled={busy === `place-edit-${place.id}`}
                                    onClick={cancelEditPlace}
                                  >
                                    {m.common.cancel}
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`library-place-edit-save-${index}`}
                                    className="btn-primary !h-7 !px-3 !py-0 !text-[11px]"
                                    disabled={busy === `place-edit-${place.id}` || !editPlaceLabel.trim()}
                                    onClick={() => void saveEditPlace(place)}
                                  >
                                    {busy === `place-edit-${place.id}` ? m.common.saving : rb.saveEdit}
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
                                      {place.map_url ? place.map_url : rb.noMapLink} ·{" "}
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
                                      {rb.editBtn}
                                    </button>
                                    <button
                                      type="button"
                                      data-testid={`library-place-delete-${index}`}
                                      aria-label={formatMessage(rb.deletePlaceAria, { name: place.location_label })}
                                      className="btn-danger !h-7 !px-2 !py-0 !text-[11px]"
                                      onClick={() =>
                                        setDeleteTarget({
                                          kind: "place",
                                          id: place.id,
                                          name: place.location_label,
                                        })
                                      }
                                    >
                                      {rb.deleteBtn}
                                    </button>
                                  </div>
                                </div>
                                <div className="mt-1.5 flex justify-end">
                                  <button
                                    type="button"
                                    data-testid={`library-place-apply-${index}`}
                                    className="btn-primary !h-7 !px-3 !py-0 !text-[11px]"
                                    title={rb.placeApplyTitle}
                                    onClick={() => applyPlace(libraryTargetDay, place, { fromLibrary: true })}
                                  >
                                    {formatMessage(rb.placeApplyBtn, { day: wdLabel(libraryTargetDay) })}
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
                    <p className="text-[11.5px] font-extrabold text-slate-600">{rb.templatesHeading}</p>
                    {bundle.library.templates.length === 0 ? (
                      <p className="mt-1 text-[11.5px] text-slate-400">{rb.noTemplates}</p>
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
                                {formatMessage(rb.templateDays, { n: snap.days.length, date: formatKstDateTime(snap.saved_at) })}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                data-testid={`template-load-${index}`}
                                className="btn-ghost !h-7 !px-2.5 !py-0 !text-[11px]"
                                onClick={() => loadSnapshot(snap)}
                              >
                                {rb.loadBtn}
                              </button>
                              <button
                                type="button"
                                data-testid={`template-delete-${index}`}
                                aria-label={formatMessage(rb.deleteAria, { name: snap.name })}
                                className="btn-danger !h-7 !px-2.5 !py-0 !text-[11px]"
                                onClick={() =>
                                  setDeleteTarget({ kind: "snapshot", id: snap.id, name: snap.name, isTemplate: true })
                                }
                              >
                                {rb.deleteBtn}
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : libraryTab === "presets" ? (
                  <div data-testid="library-presets-panel" className="space-y-2">
                    <p className="text-[11.5px] font-extrabold text-slate-600">{rb.presetsHeading}</p>
                    {bundle.library.presets.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-sky-100 bg-sky-50/40 px-3 py-4 text-center text-[11.5px] text-slate-500">
                        {rb.noPresets}
                      </p>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <label htmlFor="library-preset-target-day" className="text-[11px] font-extrabold text-slate-600">
                            {rb.targetDayLabel}
                          </label>
                          <select
                            id="library-preset-target-day"
                            data-testid="library-preset-target-day"
                            className="field !w-auto !py-1 !text-[12px] !font-bold"
                            value={libraryTargetDay}
                            onChange={(e) => setPlaceTargetDay(Number(e.target.value) as TrainingWeekday)}
                          >
                            {Array.from({ length: 7 }, (_, i) => i as TrainingWeekday).map((i) => (
                              <option key={i} value={i}>
                                {formatMessage(rb.dayOption, { day: wdLabel(i) })}
                                {i === openEditorDay ? rb.openSuffix : ""}
                              </option>
                            ))}
                          </select>
                          <span className="text-[10.5px] font-semibold text-slate-400">{rb.presetApplyHint}</span>
                        </div>
                        <ul className="space-y-1.5" data-testid="library-preset-list">
                          {bundle.library.presets.map((preset, index) => (
                            <li
                              key={preset.id}
                              data-testid={`library-preset-item-${index}`}
                              className="rounded-xl border border-sky-100 bg-white px-2.5 py-1.5"
                            >
                              <div className="min-w-0">
                                <p className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-extrabold text-slate-900">
                                  <span
                                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] leading-none ${
                                      preset.kind === "regular"
                                        ? "bg-emerald-50 text-emerald-700"
                                        : "bg-indigo-50 text-indigo-700"
                                    }`}
                                  >
                                    {preset.kind === "regular" ? rb.presetKindRegular : rb.presetKindDay}
                                  </span>
                                  <span className="truncate">
                                    {preset.kind === "regular" ? "🏃" : "⚡"} {preset.name}
                                  </span>
                                </p>
                                <p className="mt-0.5 truncate text-[10.5px] font-semibold text-slate-500">
                                  {presetSummaryLine(preset) || formatKstDateTime(preset.saved_at)}
                                </p>
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1">
                                {preset.kind === "day" ? (
                                  <button
                                    type="button"
                                    data-testid={`preset-apply-${index}`}
                                    className="btn-primary !h-7 !px-3 !py-0 !text-[11px]"
                                    title={rb.presetChipTitle}
                                    onClick={() => applyPresetToDay(libraryTargetDay, preset, { fromLibrary: true })}
                                  >
                                    {formatMessage(rb.presetApplyBtn, { day: wdLabel(libraryTargetDay) })}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    data-testid={`preset-open-regular-${index}`}
                                    className="btn-primary !h-7 !px-3 !py-0 !text-[11px]"
                                    title={rb.presetOpenRegular}
                                    onClick={() => setRegularRunModal({ mode: "schedule", preset })}
                                  >
                                    {rb.presetOpenRegular}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  data-testid={`preset-overwrite-${index}`}
                                  className="btn-ghost !h-7 !px-2.5 !py-0 !text-[11px]"
                                  disabled={busy === `preset-overwrite-${preset.id}`}
                                  title={rb.presetOverwriteTitle}
                                  onClick={() =>
                                    preset.kind === "day"
                                      ? void overwritePresetFromDay(preset)
                                      : void overwriteRegularPreset(preset)
                                  }
                                >
                                  {busy === `preset-overwrite-${preset.id}` ? m.common.saving : rb.presetOverwriteBtn}
                                </button>
                                <button
                                  type="button"
                                  data-testid={`preset-delete-${index}`}
                                  aria-label={formatMessage(rb.deleteAria, { name: preset.name })}
                                  className="btn-danger !h-7 !px-2.5 !py-0 !text-[11px]"
                                  onClick={() => setDeleteTarget({ kind: "preset", id: preset.id, name: preset.name })}
                                >
                                  {rb.deleteBtn}
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>
                ) : (
                  <div data-testid="library-weeks-panel">
                    <p className="text-[11.5px] font-extrabold text-slate-600">{rb.weeksHeading}</p>
                    {bundle.library.weekSnapshots.length === 0 ? (
                      <p className="mt-1 text-[11.5px] text-slate-400">{rb.noWeeks}</p>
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
                                {rb.loadBtn}
                              </button>
                              <button
                                type="button"
                                data-testid={`week-snapshot-delete-${index}`}
                                aria-label={formatMessage(rb.deleteAria, { name: snap.name })}
                                className="btn-danger !h-7 !px-2.5 !py-0 !text-[11px]"
                                onClick={() =>
                                  setDeleteTarget({ kind: "snapshot", id: snap.id, name: snap.name, isTemplate: false })
                                }
                              >
                                {rb.deleteBtn}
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
                {rb.backToMember}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* 참여자 명단 모달 */}
      <CrewModal
        open={participantDay != null}
        onOpenChange={(open) => {
          if (!open) {
            setParticipantDayId(null);
            setStaffQuery("");
            setParticipantConfirmId(null);
            setParticipantError(null);
          }
        }}
        title={
          participantDay
            ? formatMessage(rb.participantTitleDay, {
                day: localizeWeekday(participantDay.weekday_label, locale),
                summary: participantDay.training_summary,
              })
            : rb.participantTitle
        }
        description={
          participantDay
            ? [
                participantDay.is_regular_run ? rb.chipRegular : "",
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
          <div className="space-y-3" data-testid="training-participants-modal">
            {/* 상단 요약 칩 — 참여 신청 ∪ 출석(중복 제외) 인원 · 출석 인원 */}
            <div
              className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-extrabold"
              data-testid="training-participants-summary"
            >
              <span className="rounded-full border border-blue-100 bg-blue-50 px-2 py-0.5 text-blue-700">
                {formatMessage(rb.participantsChip, { count: participantCount })}
              </span>
              <span className="rounded-full border border-emerald-100 bg-emerald-50 px-2 py-0.5 text-emerald-700">
                {formatMessage(rb.attendCount, { n: participantAttendedCount })}
              </span>
            </div>

            {/* 운영진 전용 — 상단 이름 검색(부분 일치 · 한글 초성)으로 명단에 없는 크루원을 찾아 [+ 추가] */}
            {canEdit ? (
              <div className="space-y-2" data-testid="staff-add-panel">
                <div className="relative">
                  <svg
                    viewBox="0 0 24 24"
                    className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-slate-400"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="11" cy="11" r="7" />
                    <path d="M20 20l-3.2-3.2" />
                  </svg>
                  <input
                    type="text"
                    inputMode="search"
                    autoComplete="off"
                    maxLength={30}
                    data-testid="staff-add-member-search"
                    aria-label={rb.staffSearchAria}
                    placeholder={rb.staffSearchPh}
                    value={staffQuery}
                    onChange={(e) => {
                      setStaffQuery(e.target.value);
                      setParticipantConfirmId(null);
                      setParticipantError(null);
                    }}
                    className="h-9 w-full rounded-xl border border-sky-200 bg-white pr-8 pl-8 text-[12.5px] font-bold text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100 focus:outline-none"
                  />
                  {staffQuery ? (
                    <button
                      type="button"
                      data-testid="staff-add-member-search-clear"
                      aria-label={rb.staffSearchClear}
                      onClick={() => setStaffQuery("")}
                      className="absolute top-1/2 right-1.5 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-[11px] font-bold text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    >
                      ✕
                    </button>
                  ) : null}
                </div>
                {staffQueryTrimmed ? (
                  <div
                    data-testid="staff-add-member-results"
                    className="rounded-xl border border-sky-100 bg-sky-50/60 p-2"
                  >
                    <p className="px-1 pb-1 text-[10.5px] font-extrabold text-blue-700">{rb.staffSearchTitle}</p>
                    {staffAddCandidates.length === 0 ? (
                      <p
                        data-testid="staff-add-member-empty"
                        className="px-1 py-1.5 text-[11.5px] font-bold text-slate-500"
                      >
                        {staffSearchAllCount === 0 ? rb.staffSearchEmpty : rb.participantSearchAllAdded}
                      </p>
                    ) : (
                      <ul className="max-h-40 space-y-1 overflow-y-auto" data-testid="staff-add-member-list">
                        {staffAddCandidates.slice(0, 8).map((member) => {
                          const role = roleBadgeLabel(member.crew_role ?? "", rb);
                          const rowBusy = busy === `staff-add-${participantDay.id}`;
                          return (
                            <li
                              key={member.id}
                              data-testid={`staff-add-member-row-${member.id}`}
                              className="flex items-center justify-between gap-2 rounded-lg border border-sky-100 bg-white px-2.5 py-1.5"
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                <MemberAvatar name={member.name} avatarUrl={null} size={20} ring={false} hideName />
                                <span className="truncate text-[12px] font-extrabold text-slate-900">{member.name}</span>
                                {role ? (
                                  <span className="shrink-0 rounded-full bg-sky-100 px-1.5 py-0.5 text-[9px] leading-none font-bold text-slate-700">
                                    {role}
                                  </span>
                                ) : null}
                              </span>
                              <button
                                type="button"
                                data-testid={`staff-add-member-btn-${member.id}`}
                                aria-label={formatMessage(rb.staffAddAria, { name: member.name })}
                                disabled={busy !== null}
                                onClick={() => void staffAddSignup(participantDay, member.id)}
                                className="h-7 shrink-0 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 text-[11px] font-extrabold whitespace-nowrap text-emerald-700 transition hover:border-emerald-400 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                {rowBusy ? rb.processing : rb.addBtn}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}

            {participantRoster.length === 0 ? (
              <p className="rounded-xl border border-dashed border-sky-100 bg-sky-50/40 py-5 text-center text-[12.5px] text-slate-500">
                {rb.noSignups}
              </p>
            ) : (
              <ul className="max-h-56 space-y-1.5 overflow-y-auto" data-testid="participant-list">
                {participantRoster.map((row) => {
                  const role = roleBadgeLabel(row.crewRole ?? "", rb);
                  const confirming = canEdit && participantConfirmId === row.id;
                  const attendanceKey = participantDay.id ? `attendance-${participantDay.id}-${row.id}` : "";
                  const removeKey = participantDay.id ? `participant-remove-${participantDay.id}-${row.id}` : "";
                  const rowBusy = busy === removeKey;
                  return (
                    <li
                      key={row.id}
                      data-testid={`participant-row-${row.id}`}
                      data-attended={row.attended ? "true" : "false"}
                      data-signed-up={row.signedUp ? "true" : "false"}
                      className={`rounded-xl border px-3 py-2 ${
                        row.attended ? "border-emerald-200 bg-emerald-50/60" : "border-sky-100 bg-white"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                        <span className="flex min-w-0 items-center gap-2">
                          <MemberAvatar name={row.name} avatarUrl={null} size={22} ring={false} hideName />
                          <span className="truncate text-[12.5px] font-extrabold text-slate-900">{row.name}</span>
                          {role ? (
                            <span className="shrink-0 rounded-full bg-sky-100 px-1.5 py-0.5 text-[9px] leading-none font-bold text-slate-700">
                              {role}
                            </span>
                          ) : null}
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          <span
                            data-testid={`participant-attendance-status-${row.id}`}
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-extrabold whitespace-nowrap ${
                              row.attended
                                ? "border-emerald-200 bg-white text-emerald-700"
                                : "border-slate-200 bg-white text-slate-400"
                            }`}
                          >
                            {row.attended ? rb.participantAttendedBadge : rb.participantAbsentBadge}
                          </span>
                          {canEdit && participantDay.is_regular_run ? (
                            <button
                              type="button"
                              data-testid={`attendance-toggle-${row.id}`}
                              aria-pressed={row.attended}
                              disabled={busy === attendanceKey}
                              onClick={() => void toggleAttendance(participantDay, row.id)}
                              className={`rounded-lg border px-2 py-0.5 text-[11px] font-extrabold transition-colors disabled:opacity-50 ${
                                row.attended
                                  ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                  : "border-sky-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700"
                              }`}
                            >
                              {row.attended ? rb.attendanceUndo : rb.attendanceRedo}
                            </button>
                          ) : null}
                          {canEdit ? (
                            <button
                              type="button"
                              data-testid={`participant-remove-${row.id}`}
                              aria-label={formatMessage(rb.participantRemoveAria, { name: row.name })}
                              disabled={busy !== null}
                              onClick={() => {
                                setParticipantError(null);
                                setParticipantConfirmId(row.id);
                              }}
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-white text-[12px] font-extrabold text-rose-600 transition hover:border-rose-300 hover:bg-rose-50 disabled:opacity-50"
                            >
                              ✕
                            </button>
                          ) : null}
                        </span>
                      </div>
                      {confirming ? (
                        <div
                          data-testid={`participant-remove-confirm-${row.id}`}
                          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2"
                        >
                          <span className="text-[11.5px] font-extrabold text-rose-700">{rb.participantRemoveConfirm}</span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              data-testid={`participant-remove-yes-${row.id}`}
                              disabled={busy !== null}
                              onClick={() => void removeParticipant(participantDay, row)}
                              className="h-7 rounded-lg border border-rose-600 bg-rose-600 px-3 text-[11.5px] font-extrabold text-white transition hover:bg-rose-700 disabled:opacity-50"
                            >
                              {rowBusy ? rb.processing : rb.participantRemoveYes}
                            </button>
                            <button
                              type="button"
                              data-testid={`participant-remove-no-${row.id}`}
                              disabled={busy !== null}
                              onClick={() => setParticipantConfirmId(null)}
                              className="h-7 rounded-lg border border-slate-200 bg-white px-3 text-[11.5px] font-extrabold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
                            >
                              {rb.participantRemoveNo}
                            </button>
                          </span>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}

            {participantError ? (
              <p role="alert" data-testid="training-participant-error" className="text-[11.5px] font-bold text-rose-600">
                {participantError}
              </p>
            ) : null}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                className="btn-ghost !px-3 !py-1.5 !text-[12px]"
                onClick={() => setParticipantDayId(null)}
              >
                {m.common.close}
              </button>
              {isGuest ? null : (
                <RsvpSwitchToggle
                  testId="modal-signup-toggle"
                  active={participantDay.is_signed_up}
                  pending={busy === `signup-${participantDay.id ?? participantDay.schedule_date ?? participantDay.weekday}`}
                  disabled={!participantDay.id && !participantDay.is_projected_regular_run}
                  joinLabel={rb.toggleJoin}
                  joinedLabel={rb.toggleJoined}
                  pendingLabel={rb.processing}
                  ariaLabelJoin={rb.toggleAriaInactive}
                  ariaLabelCancel={rb.toggleAriaActive}
                  onToggle={() => toggleSignup(participantDay)}
                />
              )}
            </div>
          </div>
        ) : null}
      </CrewModal>

      {/* 지난 훈련 불러오기 모달 — 최근 작성된 훈련 목록 최신 날짜순 */}
      <CrewModal
        open={loadPrevOpen}
        onOpenChange={setLoadPrevOpen}
        title={rb.loadPrevTitle}
        description={formatMessage(rb.loadPrevDesc, { week: bundle.weekLabel })}
        maxWidthClass="max-w-lg"
      >
        <div data-testid="recent-week-modal" className="space-y-2">
          {recentWeeks.length === 0 ? (
            <p className="rounded-xl border border-dashed border-sky-100 bg-sky-50/40 py-5 text-center text-[12.5px] text-slate-500">
              {rb.noRecentWeeks}
            </p>
          ) : (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto" data-testid="recent-week-list">
              {recentWeeks.map((week, index) => {
                const preview = week.days
                  .filter((d) => trainingDayHasContent(d))
                  .map((d) => `${wdLabel(d.weekday)} ${d.training_summary || d.target_distance || rb.weekPreviewFallback}`)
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
                            {rb.latestBadge}
                          </span>
                        ) : null}
                        {isCurrent ? (
                          <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                            {rb.currentWeekBadge}
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-slate-500">
                        {preview || rb.noTrainingContent}
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid={`recent-week-load-${index}`}
                      className="btn-primary shrink-0 !px-3 !py-1.5 !text-[11.5px]"
                      onClick={() => applyRecentWeek(week)}
                    >
                      {rb.loadBtn}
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
        title={rb.templateModalTitle}
        description={formatMessage(rb.templateModalDesc, { week: bundle.weekLabel })}
        footer={
          <>
            <button
              type="button"
              className="btn-ghost !px-3.5 !py-2 !text-[12px]"
              disabled={busy === "save-template"}
              onClick={() => setTemplateModalOpen(false)}
            >
              {m.common.cancel}
            </button>
            <button
              type="button"
              data-testid="template-save-confirm"
              className="btn-primary !px-3.5 !py-2 !text-[12px]"
              disabled={busy === "save-template" || !templateName.trim()}
              onClick={saveTemplate}
            >
              {busy === "save-template" ? m.common.saving : rb.saveSetBtn}
            </button>
          </>
        }
      >
        <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="training-template-name">
          {rb.templateNameLabel}
        </label>
        <input
          id="training-template-name"
          data-testid="template-name-input"
          className="field"
          placeholder={rb.phTemplateName}
          value={templateName}
          maxLength={40}
          onChange={(e) => setTemplateName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void saveTemplate();
          }}
        />
      </CrewModal>

      {/* ⚡ 훈련 프리셋 저장 모달 — 펼친 요일의 내용을 이름 붙여 저장 */}
      <CrewModal
        open={presetModalDay != null}
        onOpenChange={(open) => {
          if (!open) {
            setPresetModalDay(null);
            setPresetName("");
          }
        }}
        title={rb.presetModalTitle}
        description={
          presetModalDay != null
            ? formatMessage(rb.presetModalDesc, { day: wdLabel(presetModalDay) })
            : undefined
        }
        footer={
          <>
            <button
              type="button"
              className="btn-ghost !px-3.5 !py-2 !text-[12px]"
              disabled={busy === "save-preset"}
              onClick={() => {
                setPresetModalDay(null);
                setPresetName("");
              }}
            >
              {m.common.cancel}
            </button>
            <button
              type="button"
              data-testid="preset-save-confirm"
              className="btn-primary !px-3.5 !py-2 !text-[12px]"
              disabled={busy === "save-preset" || !presetName.trim()}
              onClick={() => void savePresetFromDay()}
            >
              {busy === "save-preset" ? m.common.saving : rb.presetSaveConfirm}
            </button>
          </>
        }
      >
        <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="training-preset-name">
          {rb.presetNameLabel}
        </label>
        <input
          id="training-preset-name"
          data-testid="preset-name-input"
          className="field"
          placeholder={rb.phPresetName}
          value={presetName}
          maxLength={40}
          onChange={(e) => setPresetName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void savePresetFromDay();
            }
          }}
        />
      </CrewModal>

      {/* 삭제 확인 모달 */}
      <CrewModal
        open={deleteTarget != null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={rb.deleteConfirmTitle}
        description={
          deleteTarget
            ? deleteTarget.kind === "place"
              ? formatMessage(rb.deletePlaceDesc, { name: deleteTarget.name })
              : deleteTarget.kind === "preset"
                ? formatMessage(rb.deleteKindDesc, { kind: rb.kindPreset, name: deleteTarget.name })
                : formatMessage(rb.deleteKindDesc, {
                    kind: deleteTarget.isTemplate ? rb.kindTemplate : rb.kindWeek,
                    name: deleteTarget.name,
                  })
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
              {m.common.cancel}
            </button>
            <button
              type="button"
              data-testid="confirm-delete-btn"
              className="btn-danger !px-3.5 !py-2 !text-[12px]"
              disabled={busy === "delete"}
              onClick={confirmDelete}
            >
              {busy === "delete" ? rb.deleting : rb.deleteBtn}
            </button>
          </>
        }
      >
        <p className="text-[12.5px] text-slate-500">{rb.deleteNote}</p>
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
        places={bundle.library.places}
        presets={bundle.library.presets}
        onBundle={applyRegularRunBundle}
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
