"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { ConfirmDeleteModal } from "@/components/confirm-delete-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import { CrewModal } from "@/components/crew-modal";
import { RegularRunSettingsModal } from "@/components/crew-regular-run-editor";
import { MemberAvatar } from "@/components/member-avatar";
import { RsvpSwitchToggle } from "@/components/rsvp-switch-toggle";
import { ShareLinkButton } from "@/components/share-link-button";
import { type CalendarParticipationState } from "@/lib/crew-attendance-sync";
import { defaultEventRsvpEnabled } from "@/lib/crew-event-options";
import {
  CREW_VOTE_OPTION_LABEL_MAX,
  CREW_VOTE_OPTION_MAX,
  CREW_VOTE_OPTION_MIN,
  CREW_VOTE_TITLE_MAX,
  type CrewVoteItem,
} from "@/lib/crew-votes";
import {
  filterRowsByName,
  isWeekRowCollapsed,
  toggleCalendarViewMode,
  weekRowIndexForDate,
  type CalendarViewMode,
} from "@/lib/compact-ui";
import { buildCalendarShareUrl, clientShareOrigin } from "@/lib/share-links";
import {
  CREW_EVENT_LOCATION_MAX,
  CREW_EVENT_MEMO_MAX,
  CREW_EVENT_RECURRENCES,
  CREW_EVENT_TIME_REGEX,
  CREW_EVENT_TITLE_MAX,
  CREW_EVENT_TYPES,
  buildCalendarCells,
  buildUnifiedCalendarParticipantList,
  countUnifiedParticipants,
  crewEventTypeMeta,
  raceParticipantsSummary,
  raceSummaryLine,
  shiftMonthKey,
  type CrewCalendarEventItem,
  type CrewCalendarMonth,
  type CrewCalendarRaceItem,
  type CrewCalendarRegularItem,
  type CrewDday,
  type CrewDdaySetting,
  type CrewEventRecurrence,
  type CrewEventType,
  type CrewGuestRsvp,
} from "@/lib/crew-events";
import { formatMessage, type Messages } from "@/lib/i18n/messages";
import { addDaysToDateKey, formatShortDate, isDateKey, weekdayOfDateKey } from "@/lib/kst";
import { getMondayKeyForDateKey, type TrainingWeekBundle } from "@/lib/training-shared";

type EventForm = {
  id: string | null;
  title: string;
  eventType: CrewEventType;
  eventDate: string;
  startTime: string;
  location: string;
  memo: string;
  pinnedDday: boolean;
  isRegularRun: boolean;
  /** 참여 옵션 — 일정 카드에 참여 스위치를 보여 줄지 */
  rsvpEnabled: boolean;
  /** 참여 옵션 — 이 일정에 메뉴 투표를 붙일지 */
  pollEnabled: boolean;
  pollTitle: string;
  pollOptions: string[];
  /** 수정 시 이미 연결된 투표 id (있으면 저장 때 그 투표를 고친다) */
  pollId: string | null;
  recurrence: CrewEventRecurrence;
  recurrenceUntil: string;
};

type LoadResponse = {
  ok?: boolean;
  error?: string;
  month?: CrewCalendarMonth;
  ddaySetting?: CrewDdaySetting;
  dday?: CrewDday | null;
};

function dateHeading(dateKey: string, locale: "ko" | "en", cb: Messages["calBoard"]): string {
  const [, m, d] = dateKey.split("-").map(Number);
  const wd = cb.weekdays[weekdayOfDateKey(dateKey)] ?? "";
  return formatMessage(locale === "en" ? cb.monthDayEn : cb.monthDay, { month: m, day: d, weekday: wd });
}

/** 일정 종류 id(정모·번개·훈련·대회·기타 — DB 값) → 화면 라벨(ko/en) */
function eventTypeLabel(id: string, cb: Messages["calBoard"]): string {
  if (id === "정모") return cb.eventTypeMeetings;
  if (id === "번개") return cb.eventTypeFlash;
  if (id === "훈련") return cb.eventTypeTraining;
  if (id === "대회") return cb.eventTypeRace;
  return cb.eventTypeOther;
}

/** 반복 주기 id → 화면 라벨(ko/en) */
function recurrenceLabel(id: string, cb: Messages["calBoard"]): string {
  if (id === "weekly") return cb.recurrenceWeekly;
  if (id === "biweekly") return cb.recurrenceBiweekly;
  if (id === "monthly") return cb.recurrenceMonthly;
  return cb.recurrenceNone;
}

function emptyForm(dateKey: string): EventForm {
  const eventType: CrewEventType = "정모";
  return {
    id: null,
    title: "",
    eventType,
    eventDate: dateKey,
    startTime: "",
    location: "",
    memo: "",
    pinnedDday: false,
    isRegularRun: false,
    // 참여 버튼 기본값 — 기존 유형 규칙(정기런·번개 ON, 그 밖 OFF)
    rsvpEnabled: defaultEventRsvpEnabled(eventType, false),
    pollEnabled: false,
    pollTitle: "",
    pollOptions: ["", ""],
    pollId: null,
    recurrence: "none",
    recurrenceUntil: "",
  };
}

function emptyParticipation(dayId: string | null): CalendarParticipationState {
  return {
    dayId,
    signupCount: 0,
    isSignedUp: false,
    signedUpMemberIds: [],
    attendedMemberIds: [],
    attendedCount: 0,
  };
}

function roleBadgeLabel(role: string, cb?: Messages["calBoard"]): string | null {
  if (role === "owner") return cb ? cb.roleOwner : "크루장";
  if (role === "manager") return cb ? cb.roleManager : "운영진";
  return null;
}

/** [👥 참여 N명] 버튼 → 통합 참여/출석 명단 모달 대상 */
type ParticipantTarget = {
  kind: "regular" | "event";
  /** regular = 훈련표 정기런 행 id(매주 정기런 가상 전개 날은 recurring:…), event = 크루 일정(crew_events) id */
  id: string;
  dateKey: string;
  title: string;
};

/** 제목 줄 우측 끝 아이콘 버튼(🔗 링크 · ✏️ 수정) 공통 모양 — 글자 없이 32×32 */
const CARD_ICON_BUTTON_CLASS =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border p-0 text-[13px] leading-none transition active:scale-95 disabled:opacity-50";

/** 헤더 우상단 아이콘 버튼 2개(공유 시트 · 링크 복사) — 글자 없이 32×32 원형 (주간 훈련표 헤더와 같은 모양) */
const HEADER_ICON_BUTTON_CLASS =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-sky-200 bg-white text-slate-600 transition hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700 disabled:opacity-50";

/** 작은 셰브론 — 달력 접기(위) / 펼쳐보기(아래) 토글 버튼 */
function ChevronUp() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 15l-6-6-6 6" />
    </svg>
  );
}

function ChevronDown() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

/** 링크 복사 아이콘(체인) — 헤더·카드 제목 줄 공용 */
function CalendarLinkIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

/** 공유 시트 아이콘(위로 내보내기) */
function CalendarShareSheetIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" />
      <path d="M16 6l-4-4-4 4" />
      <path d="M12 2v13" />
    </svg>
  );
}

/** 복사 준비 중 — 아이콘 자리에 도는 스피너 */
function CalendarShareBusyIcon() {
  return <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" aria-hidden="true" />;
}

/**
 * 크루방 캘린더 — 월간 달력(좌우 스와이프 · < > · 오늘) + 선택 날짜 일정/참가 크루원 패널
 *  · 크루 일정(정모·번개·훈련·대회·기타, 운영진 추가·수정·삭제) + 크루원 대회 참가 + 정기런을 한 달력에 표시
 *  · 반복 일정(반복 안 함 / 매주 / 격주 / 매월 · 종료일 선택) — 원본 1행을 회차 날짜로 펼쳐 표시, 수정·삭제는 반복 전체
 *  · 정기런 체크박스 — 캘린더·공유 페이지에 '정기런' 배지 표시
 *  · [🔗 링크 복사] — 로그인 없이 볼 수 있는 공개 캘린더 링크(/cal/{token}) 복사
 *  · 공개 캘린더 비로그인 참여 체크(RSVP) — 크루원 화면에서는 일정·정기런별 닉네임 명단과 운영진 삭제(✕),
 *    공유 링크가 있으면 크루장·운영진이 "참여 체크 받기"를 켜고 끌 수 있다(기본 켜짐)
 *  · 운영진·크루장·플랫폼 관리자: 일정 추가/수정/삭제 · 크루 카드 D-Day 고정
 *  · publicToken 이 있으면 공개 공유 페이지 모드: 읽기 전용 + 공개 API(/api/public/calendar/{token})로 달 이동
 */
export function CrewCalendarBoard({
  initialMonth,
  initialDdaySetting,
  initialDday,
  initialShareToken = null,
  publicToken,
  initialSelectedDate = null,
  initialFocusEventId = null,
}: {
  initialMonth: CrewCalendarMonth;
  initialDdaySetting: CrewDdaySetting;
  initialDday: CrewDday | null;
  /** 이미 만들어진 캘린더 공유 토큰(있으면 재사용 — 링크를 다시 만들지 않는다) */
  initialShareToken?: string | null;
  /** 공개 공유 링크(/cal/{token}) 모드 */
  publicToken?: string;
  /** 딥링크 — ?date=YYYY-MM-DD 로 바로 선택할 날짜 */
  initialSelectedDate?: string | null;
  /** 딥링크 — ?event={일정 id} 로 포커스할 일정 */
  initialFocusEventId?: string | null;
}) {
  const router = useRouter();
  const crewId = initialMonth.crewId;
  const canManage = initialMonth.canManage;
  const isPublicView = Boolean(publicToken);
  // 🌍 화면 문구 — 국가 쿠키 기준 ko/en (KR 은 기존 한국어 그대로)
  const { locale: uiLocale, m } = useI18n();
  const cb = m.calBoard;

  const [month, setMonth] = useState<CrewCalendarMonth>(initialMonth);
  const [ddaySetting, setDdaySetting] = useState<CrewDdaySetting>(initialDdaySetting);
  const [dday, setDday] = useState<CrewDday | null>(initialDday);
  const [shareToken, setShareToken] = useState<string | null>(initialShareToken);
  const [rsvpDeleting, setRsvpDeleting] = useState<string | null>(null);
  const [joinBusy, setJoinBusy] = useState<string | null>(null);
  /** 일정 카드 메뉴 투표 — 저장 중인 "pollId:optionId" */
  const [pollBusy, setPollBusy] = useState<string | null>(null);
  const [focusEventId] = useState<string | null>(initialFocusEventId);
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const { todayKey, monthKey, events, races, regularRuns } = initialMonth;
    if (initialSelectedDate && isDateKey(initialSelectedDate) && initialSelectedDate.slice(0, 7) === monthKey) {
      return initialSelectedDate;
    }
    if (todayKey.startsWith(monthKey)) return todayKey;
    const firstWithItem = [...events.map((e) => e.dateKey), ...races.map((r) => r.dateKey), ...regularRuns.map((r) => r.dateKey)]
      .filter((d) => d.startsWith(monthKey))
      .sort()[0];
    return firstWithItem ?? `${monthKey}-01`;
  });
  /** 달력 보기 — month: 월 전체 6주 · week: 선택한 날짜가 속한 1주만 (달력 접기 ↔ 펼쳐보기) */
  const [calendarView, setCalendarView] = useState<CalendarViewMode>("month");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [form, setForm] = useState<EventForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CrewCalendarEventItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState<string | null>(null);
  /** 카드의 [👥 참여 N명]을 누르면 바로 열리는 통합 참여/출석 명단 모달 */
  const [participantTarget, setParticipantTarget] = useState<ParticipantTarget | null>(null);
  /** 운영진 — 명단 상단 이름 검색어 (부분 일치 · 한글 초성) */
  const [participantQuery, setParticipantQuery] = useState("");
  /** 운영진 — 명단 추가/제외 처리 중인 크루원 id */
  const [participantBusy, setParticipantBusy] = useState<string | null>(null);
  const [participantError, setParticipantError] = useState<string | null>(null);
  /** 운영진 — ✕ 를 누른 행의 예/아니요 확인 대상 */
  const [participantConfirmId, setParticipantConfirmId] = useState<string | null>(null);
  /** 정기런 카드 ✏️ — 주간 훈련표로 이동하지 않고 이 자리에서 여는 편집 창 */
  const [regularEditRun, setRegularEditRun] = useState<CrewCalendarRegularItem | null>(null);
  const [regularBundle, setRegularBundle] = useState<TrainingWeekBundle | null>(null);
  const [regularEditLoading, setRegularEditLoading] = useState(false);
  const [regularEditError, setRegularEditError] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const swipeRef = useRef<{ pointerId: number; x: number; y: number; t: number } | null>(null);
  const suppressClickRef = useRef(false);
  const gridRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 2400);
  }, []);

  const loadMonth = useCallback(
    async (targetMonthKey: string, opts?: { keepSelection?: boolean; selectDate?: string }) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          publicToken
            ? `/api/public/calendar/${encodeURIComponent(publicToken)}?month=${encodeURIComponent(targetMonthKey)}`
            : `/api/crew/events?crewId=${encodeURIComponent(crewId)}&month=${encodeURIComponent(targetMonthKey)}`,
          {
            credentials: "same-origin",
            cache: "no-store",
          },
        );
        const data = (await res.json().catch(() => null)) as LoadResponse | null;
        if (!res.ok || !data || data.ok !== true || !data.month) {
          throw new Error((uiLocale === "en" ? null : data?.error) || cb.loadErrorRetry);
        }
        const nextMonth = data.month;
        setMonth(nextMonth);
        if (data.ddaySetting) setDdaySetting(data.ddaySetting);
        if (data.dday !== undefined) setDday(data.dday ?? null);
        setSelectedDate((prev) => {
          if (opts?.selectDate && isDateKey(opts.selectDate) && opts.selectDate.startsWith(targetMonthKey)) return opts.selectDate;
          if (opts?.keepSelection && prev.startsWith(targetMonthKey)) return prev;
          if (nextMonth.todayKey.startsWith(targetMonthKey)) return nextMonth.todayKey;
          if (prev.startsWith(targetMonthKey)) return prev;
          return `${targetMonthKey}-01`;
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : cb.loadError);
      } finally {
        setLoading(false);
      }
    },
    [crewId, publicToken],
  );

  const goMonth = useCallback(
    (delta: number) => {
      if (loading) return;
      const target = shiftMonthKey(month.monthKey, delta);
      void loadMonth(target);
    },
    [loading, loadMonth, month.monthKey],
  );

  const goToday = useCallback(() => {
    if (loading) return;
    void loadMonth(month.todayKey.slice(0, 7));
  }, [loadMonth, month.todayKey, loading]);

  /** 주 단위 보기에서 이전 주 / 다음 주 — 선택 날짜를 7일씩 옮기고, 달을 넘으면 그 달을 불러온다 */
  const goWeek = useCallback(
    (delta: number) => {
      if (loading) return;
      const targetDate = addDaysToDateKey(selectedDate, delta * 7);
      const targetMonth = targetDate.slice(0, 7);
      if (targetMonth !== month.monthKey) {
        void loadMonth(targetMonth, { selectDate: targetDate });
      } else {
        setSelectedDate(targetDate);
      }
    },
    [loading, selectedDate, month.monthKey, loadMonth],
  );

  /* ── 좌우 스와이프 (터치·마우스 포인터) ── */
  function handleGridPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const start = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() };
    swipeRef.current = start;

    const onEnd = (ev: PointerEvent) => {
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      if (ev.pointerId !== start.pointerId) return;
      if (swipeRef.current !== start) return;
      swipeRef.current = null;
      const dx = ev.clientX - start.x;
      const dy = ev.clientY - start.y;
      const dt = Date.now() - start.t;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.25 && dt < 1200) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 120);
        const step = calendarView === "week" ? goWeek : goMonth;
        if (dx < 0) step(1);
        else step(-1);
      }
    };
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  }

  const cells = useMemo(() => buildCalendarCells(month.monthKey, month.todayKey), [month.monthKey, month.todayKey]);
  /** 42칸을 일요일 시작 7칸씩 6주(행)로 나눈 것 — 주 단위 보기에서는 선택한 날짜가 속한 1주만 펼친다 */
  const weeks = useMemo(() => {
    const out: (typeof cells)[] = [];
    for (let i = 0; i < cells.length; i += 7) out.push(cells.slice(i, i + 7));
    return out;
  }, [cells]);
  const activeWeekRow = weekRowIndexForDate(cells, selectedDate);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CrewCalendarEventItem[]>();
    for (const ev of month.events) {
      const list = map.get(ev.dateKey) ?? [];
      list.push(ev);
      map.set(ev.dateKey, list);
    }
    return map;
  }, [month.events]);

  const racesByDate = useMemo(() => {
    const map = new Map<string, CrewCalendarRaceItem[]>();
    for (const rc of month.races) {
      const list = map.get(rc.dateKey) ?? [];
      list.push(rc);
      map.set(rc.dateKey, list);
    }
    return map;
  }, [month.races]);

  const regularByDate = useMemo(() => {
    const map = new Map<string, CrewCalendarMonth["regularRuns"]>();
    for (const run of month.regularRuns) {
      const list = map.get(run.dateKey) ?? [];
      list.push(run);
      map.set(run.dateKey, list);
    }
    return map;
  }, [month.regularRuns]);

  const selectedEvents = eventsByDate.get(selectedDate) ?? [];
  const selectedRaces = racesByDate.get(selectedDate) ?? [];
  const selectedRegular = regularByDate.get(selectedDate) ?? [];
  const selectedCount = selectedEvents.length + selectedRaces.length + selectedRegular.length;
  const todayKey = month.todayKey;

  // D-Day 현재 대상 — 이벤트/대회 중 어느 항목이 고정돼 있는지
  function isEventDdayTarget(id: string): boolean {
    return ddaySetting.enabled && ddaySetting.sourceType === "event" && ddaySetting.eventId === id;
  }
  function isRaceDdayTarget(id: string): boolean {
    return ddaySetting.enabled && ddaySetting.sourceType === "race" && ddaySetting.raceId === id;
  }
  const anyExplicitDday = ddaySetting.enabled && ddaySetting.sourceType !== "auto";

  /* ── 크루 카드 D-Day 설정 ── */
  async function saveDday(payload: {
    enabled?: boolean;
    sourceType: "auto" | "event" | "race";
    eventId?: string;
    raceId?: string;
    label?: string;
    targetDate?: string;
  }, okText: string, busyKey: string) {
    if (pinBusy) return;
    setPinBusy(busyKey);
    setError(null);
    try {
      const res = await fetch("/api/crew/dday", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, enabled: payload.enabled ?? true, ...payload }),
      });
      const data = (await res.json().catch(() => null)) as LoadResponse | null;
      if (!res.ok || !data || data.ok !== true) {
        throw new Error((uiLocale === "en" ? null : data?.error) || cb.ddaySaveError);
      }
      if (data.ddaySetting) setDdaySetting(data.ddaySetting);
      setDday(data.dday ?? null);
      showToast(okText);
      await loadMonth(month.monthKey, { keepSelection: true });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : cb.ddaySaveError);
    } finally {
      setPinBusy(null);
    }
  }

  function pinEventAsDday(ev: CrewCalendarEventItem) {
    if (isEventDdayTarget(ev.id)) {
      void saveDday({ sourceType: "auto", enabled: true }, cb.ddayBackAutoToast, `dday-${ev.id}`);
      return;
    }
    void saveDday(
      { sourceType: "event", eventId: ev.id, label: ev.title, targetDate: ev.dateKey, enabled: true },
      cb.ddayPinnedToast,
      `dday-${ev.id}`,
    );
  }

  function pinRaceAsDday(race: CrewCalendarRaceItem) {
    if (isRaceDdayTarget(race.id)) {
      void saveDday({ sourceType: "auto", enabled: true }, cb.ddayBackAutoToast, `dday-${race.id}`);
      return;
    }
    void saveDday(
      { sourceType: "race", raceId: race.id, label: race.title, targetDate: race.dateKey, enabled: true },
      "크루 카드 D-Day로 고정했어요.",
      `dday-${race.id}`,
    );
  }

  /* ── 일정 추가/수정/삭제 ── */
  function openAdd(dateKey?: string) {
    setFormError(null);
    setForm(emptyForm(dateKey ?? selectedDate));
  }
  function openEdit(ev: CrewCalendarEventItem) {
    setFormError(null);
    const editPollOptions = ev.poll ? ev.poll.options.map((opt) => opt.label) : [];
    setForm({
      id: ev.id,
      title: ev.title,
      eventType: ev.eventType,
      // 반복 일정은 원본 1행을 고치므로 시작일을 보여 준다
      eventDate: ev.seriesDateKey,
      startTime: ev.startTime ?? "",
      location: ev.location ?? "",
      memo: ev.memo ?? "",
      pinnedDday: ev.isPinnedDday,
      isRegularRun: ev.isRegularRun,
      rsvpEnabled: ev.rsvpEnabled,
      pollEnabled: Boolean(ev.poll),
      pollTitle: ev.poll?.title ?? "",
      pollOptions:
        editPollOptions.length >= CREW_VOTE_OPTION_MIN
          ? editPollOptions
          : [...editPollOptions, ...Array.from({ length: CREW_VOTE_OPTION_MIN - editPollOptions.length }, () => "")],
      pollId: ev.poll?.id ?? null,
      recurrence: ev.recurrence,
      recurrenceUntil: ev.recurrenceUntil ?? "",
    });
  }

  /* ── 일정 폼 투표 메뉴 입력 ── */
  function updatePollOption(index: number, value: string) {
    if (!form) return;
    const next = [...form.pollOptions];
    next[index] = value;
    setForm({ ...form, pollOptions: next });
  }
  function addPollOption() {
    if (!form || form.pollOptions.length >= CREW_VOTE_OPTION_MAX) return;
    setForm({ ...form, pollOptions: [...form.pollOptions, ""] });
  }
  function removePollOption(index: number) {
    if (!form || form.pollOptions.length <= CREW_VOTE_OPTION_MIN) return;
    setForm({ ...form, pollOptions: form.pollOptions.filter((_, i) => i !== index) });
  }

  /* ── 정기런 카드 ✏️ — 주간 훈련표로 이동하지 않고, 이 자리에서 편집·저장·확인 ──
   *   · 그 날짜가 속한 주의 훈련표 묶음(GET /api/crew/training)을 불러와
   *     주간 훈련표의 '이번 주만 수정' 모달(RegularRunSettingsModal week 모드)을 그대로 연다
   *     → 제목(요약)·시간(스마트 포맷)·거리·페이스·장소·지도 링크·메모·매주 정기런 설정까지 같은 검증·같은 저장 API
   *   · 저장하면(onApplied) 캘린더 달을 다시 불러와 카드가 그 자리에서 바로 갱신된다 */
  async function openRegularEdit(run: CrewCalendarRegularItem) {
    setRegularEditRun(run);
    setRegularBundle(null);
    setRegularEditError(null);
    setRegularEditLoading(true);
    try {
      const week = getMondayKeyForDateKey(run.dateKey);
      const res = await fetch(
        `/api/crew/training?crewId=${encodeURIComponent(crewId)}&week=${encodeURIComponent(week)}`,
        { credentials: "same-origin", cache: "no-store" },
      );
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; bundle?: TrainingWeekBundle }
        | null;
      if (!res.ok || !data || data.ok !== true || !data.bundle) {
        throw new Error((uiLocale === "en" ? null : data?.error) || cb.regularEditLoadError);
      }
      setRegularBundle(data.bundle);
    } catch (err) {
      setRegularEditError(err instanceof Error ? err.message : cb.regularEditLoadError);
    } finally {
      setRegularEditLoading(false);
    }
  }

  function closeRegularEdit() {
    setRegularEditRun(null);
    setRegularBundle(null);
    setRegularEditError(null);
    setRegularEditLoading(false);
  }

  /** 인플레이스 정기런 편집 저장 완료 — 달을 다시 불러와 캘린더 카드를 그 자리에서 갱신 */
  function applyRegularEdit(bundle: TrainingWeekBundle) {
    setRegularBundle(bundle);
    void loadMonth(month.monthKey, { keepSelection: true });
    router.refresh();
  }

  /* ── 딥링크(?event=) — 그 일정 카드로 스크롤 ── */
  useEffect(() => {
    if (!focusEventId) return;
    const timer = window.setTimeout(() => {
      const el = document.querySelector(`[data-testid="calendar-event-item-${focusEventId}"]`);
      if (el && "scrollIntoView" in el) {
        (el as HTMLElement).scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [focusEventId]);

  /* ── 로그인 없이 보는 캘린더 공유 링크 (없으면 발급 후 재사용) ── */
  async function ensureShareToken(): Promise<string | null> {
    if (shareToken) return shareToken;
    try {
      const res = await fetch("/api/crew/calendar-share", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; share?: { token?: string } }
        | null;
      if (!res.ok || !data || data.ok !== true || !data.share?.token) return null;
      setShareToken(data.share.token);
      return data.share.token;
    } catch {
      return null;
    }
  }

  const shareOrigin = clientShareOrigin();

  /** 딥링크 — 특정 날짜/일정 공유 URL (공개 캘린더 토큰 기준) */
  function calendarDeepUrl(token: string | null, opts?: { date?: string | null; eventId?: string | null }): string {
    return buildCalendarShareUrl(shareOrigin, {
      token,
      crewId,
      month: month.monthKey,
      date: opts?.date ?? selectedDate,
      eventId: opts?.eventId ?? null,
    });
  }

  /** 캘린더 공유 토큰을 준비한 뒤 딥링크 URL 반환 (ShareLinkButton.beforeUrl) */
  async function deepUrlWithToken(opts?: { date?: string | null; eventId?: string | null }): Promise<string | null> {
    const token = isPublicView ? publicToken ?? null : await ensureShareToken();
    if (!token) return null;
    return calendarDeepUrl(token, opts);
  }

  /* ── 정기런 참여 ↔ 출석 상태 반영 (훈련표 정기런 행 · 정기런 일정 카드 공통) ── */
  function applyParticipationState(input: {
    dayId?: string | null;
    dateKey: string;
    eventId?: string | null;
    signedUp?: boolean;
    signupCount?: number;
    signedUpMemberIds?: string[];
    attendedMemberIds?: string[];
  }) {
    const merge = (base: CalendarParticipationState, fallbackDayId: string | null): CalendarParticipationState => {
      const attended = input.attendedMemberIds ?? base.attendedMemberIds;
      return {
        dayId: input.dayId ?? base.dayId ?? fallbackDayId,
        signupCount: input.signupCount ?? base.signupCount,
        isSignedUp: input.signedUp ?? base.isSignedUp,
        signedUpMemberIds: input.signedUpMemberIds ?? base.signedUpMemberIds,
        attendedMemberIds: attended,
        attendedCount: attended.length,
      };
    };
    setMonth((prev) => ({
      ...prev,
      regularRuns: prev.regularRuns.map((run) => {
        const hit =
          (input.dayId != null && run.id === input.dayId) ||
          (run.dateKey === input.dateKey && run.participation?.dayId != null && run.participation.dayId === input.dayId);
        if (!hit) return run;
        return { ...run, participation: merge(run.participation ?? emptyParticipation(run.id), run.id) };
      }),
      events: prev.events.map((ev) => {
        const isTarget = Boolean(input.eventId && ev.id === input.eventId && ev.dateKey === input.dateKey);
        if (!isTarget) {
          if (!ev.isRegularRun) return ev;
          const sameDayRow = input.dayId != null && ev.participation?.dayId === input.dayId;
          const sameDateNoRow =
            ev.dateKey === input.dateKey && input.eventId != null && (ev.participation?.dayId ?? null) === null;
          if (!sameDayRow && !sameDateNoRow) return ev;
        }
        return { ...ev, participation: merge(ev.participation ?? emptyParticipation(null), null) };
      }),
    }));
  }

  async function toggleRegularSignup(run: CrewCalendarRegularItem) {
    if (joinBusy) return;
    setJoinBusy(`regular:${run.id}`);
    // 매주 정기런 가상 전개 날(projected)은 아직 훈련표 행이 없다 — 날짜(scheduleDate)로 참여하면 서버가 그 날짜 행을 처음 만든다
    const projected = run.projected === true || run.id.startsWith("recurring:");
    try {
      const res = await fetch("/api/crew/training", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          projected
            ? { crewId, action: "toggle-signup", scheduleDate: run.dateKey }
            : { crewId, action: "toggle-signup", dayId: run.id },
        ),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        dayId?: string;
        signedUp?: boolean;
        signupCount?: number;
        signups?: { member_id: string }[];
        attendedMemberIds?: string[];
      } | null;
      if (!res.ok || !data || data.ok !== true) throw new Error((uiLocale === "en" ? null : data?.error) || cb.joinError);
      const signedUp = data.signedUp === true;
      if (projected) {
        // 실제 정기런 행이 새로 만들어졌으니 달력(참여·출석 상태)을 최신으로 다시 불러온다
        await loadMonth(month.monthKey, { keepSelection: true });
      } else {
        applyParticipationState({
          dayId: data.dayId ?? run.id,
          dateKey: run.dateKey,
          signedUp,
          signupCount: data.signupCount ?? 0,
          signedUpMemberIds: (data.signups ?? []).map((s) => s.member_id),
          attendedMemberIds: data.attendedMemberIds ?? [],
        });
      }
      showToast(signedUp ? cb.joinDoneToast : cb.joinCancelToast);
    } catch (err) {
      showToast(err instanceof Error ? err.message : cb.joinError);
    } finally {
      setJoinBusy(null);
    }
  }

  async function toggleEventSignup(ev: CrewCalendarEventItem) {
    if (joinBusy) return;
    setJoinBusy(`event:${ev.id}:${ev.dateKey}`);
    try {
      const res = await fetch("/api/crew/training", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, action: "toggle-event-signup", eventId: ev.id, occurrenceDate: ev.dateKey }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        dayId?: string;
        signedUp?: boolean;
        signupCount?: number;
        signups?: { member_id: string }[];
        attendedMemberIds?: string[];
      } | null;
      if (!res.ok || !data || data.ok !== true) throw new Error((uiLocale === "en" ? null : data?.error) || cb.joinError);
      const signedUp = data.signedUp === true;
      applyParticipationState({
        dayId: data.dayId ?? null,
        dateKey: ev.dateKey,
        eventId: ev.id,
        signedUp,
        signupCount: data.signupCount ?? 0,
        signedUpMemberIds: (data.signups ?? []).map((s) => s.member_id),
        attendedMemberIds: data.attendedMemberIds ?? [],
      });
      // 정기런 일정은 자동 출석 인정 안내, 일반 일정(번개 등)은 참여 명단 안내
      showToast(
        signedUp
          ? ev.isRegularRun
            ? cb.joinDoneToast
            : cb.joinEventDoneToast
          : ev.isRegularRun
            ? cb.joinCancelToast
            : cb.joinEventCancelToast,
      );
      // 그 날짜 훈련표 정기런 행이 새로 만들어졌을 수 있어 달력(참여·출석 상태)을 최신으로 다시 불러온다
      await loadMonth(month.monthKey, { keepSelection: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : cb.joinError);
    } finally {
      setJoinBusy(null);
    }
  }

  /* ── 통합 참여/출석 명단 모달 — 지금 달력 상태에서 바로 계산해 추가/제외 직후에도 최신 명단을 보여 준다 ──
        · 크루장·운영진: 상단 이름 검색(부분 일치 · 한글 초성) → 참여 안 누른 크루원 [+ 추가] · 각 행 ✕ → 예/아니요 확인 후 제외
        · 일반 크루원: 명단만 조회 (검색·추가·✕ 없음) ── */
  const participantRun =
    participantTarget && participantTarget.kind === "regular"
      ? (month.regularRuns.find((r) => r.id === participantTarget.id) ??
        month.regularRuns.find((r) => r.dateKey === participantTarget.dateKey) ??
        null)
      : null;
  const participantEvent =
    participantTarget && participantTarget.kind === "event"
      ? (month.events.find((e) => e.id === participantTarget.id && e.dateKey === participantTarget.dateKey) ?? null)
      : null;
  const participantParticipation = participantRun?.participation ?? participantEvent?.participation ?? null;
  const participantRoster = participantParticipation
    ? buildUnifiedCalendarParticipantList({
        signedUpMemberIds: participantParticipation.signedUpMemberIds,
        attendedMemberIds: participantParticipation.attendedMemberIds,
        members: month.members ?? [],
        unknownName: cb.participantUnknown,
      })
    : [];
  const participantCount = countUnifiedParticipants(
    participantParticipation?.signedUpMemberIds,
    participantParticipation?.attendedMemberIds,
  );
  const participantAttendedCount =
    participantParticipation?.attendedCount ?? participantParticipation?.attendedMemberIds.length ?? 0;
  const participantQueryTrimmed = participantQuery.trim();
  const participantSearchMatches = participantQueryTrimmed
    ? filterRowsByName(month.members ?? [], participantQueryTrimmed, (member) => member.name)
    : [];
  const participantRosterIds = new Set(participantRoster.map((row) => row.id));
  const participantAddCandidates =
    canManage && participantQueryTrimmed
      ? participantSearchMatches.filter((member) => !participantRosterIds.has(member.id))
      : [];

  /** 카드의 [👥 참여 N명] → 통합 명단 모달을 빈 검색어·확인 대기 없이 연다 */
  function openParticipantModal(target: ParticipantTarget) {
    setParticipantQuery("");
    setParticipantConfirmId(null);
    setParticipantError(null);
    setParticipantTarget(target);
  }

  /** 기존 /api/crew/training 액션 호출 공통 — 실패하면 서버 안내 문구(영문 화면은 기본 문구)로 throw */
  async function postTrainingAction(payload: Record<string, unknown>): Promise<{ dayId?: string | null }> {
    const res = await fetch("/api/crew/training", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; dayId?: string | null } | null;
    if (!res.ok || !data || data.ok !== true) {
      throw new Error((uiLocale === "en" ? null : data?.error) || cb.participantUpdateError);
    }
    return data;
  }

  /** 운영진 — 이름 검색으로 찾은 크루원을 명단에 추가 (참여 신청 + 정기런 자동 출석 · 기존 API 재사용) */
  async function addCalendarParticipant(memberId: string) {
    const target = participantTarget;
    if (!target || participantBusy) return;
    setParticipantBusy(memberId);
    setParticipantError(null);
    try {
      let dayId = participantParticipation?.dayId ?? null;
      // 1) 그 날짜 정기런 행이 아직 없으면(매주 정기런 가상 전개 날 · 첫 참여 정기런 일정) 날짜 행부터 만든다
      if (!dayId) {
        const ensured =
          target.kind === "event"
            ? await postTrainingAction({
                crewId,
                action: "toggle-event-attendance",
                eventId: target.id,
                occurrenceDate: target.dateKey,
                memberId,
              })
            : await postTrainingAction({ crewId, action: "toggle-date-attendance", date: target.dateKey, memberId });
        dayId = ensured.dayId ?? null;
      }
      // 2) 참여 신청 등록 — 정기런이면 자동 출석까지 한 번에 붙는다
      if (dayId) await postTrainingAction({ crewId, action: "staff-add-signup", dayId, memberId });
      setParticipantQuery("");
      setParticipantConfirmId(null);
      await loadMonth(month.monthKey, { keepSelection: true });
      showToast(cb.participantAddedToast);
    } catch (err) {
      setParticipantError(err instanceof Error ? err.message : cb.participantUpdateError);
    } finally {
      setParticipantBusy(null);
    }
  }

  /** 운영진 — ✕ → [예] 를 누른 크루원만 명단에서 제외 (출석 제외 + 참여 신청 삭제 · 기존 API 재사용) */
  async function removeCalendarParticipant(memberId: string) {
    const target = participantTarget;
    if (!target || participantBusy) return;
    setParticipantBusy(memberId);
    setParticipantError(null);
    try {
      const p = participantParticipation;
      const dayId = p?.dayId ?? null;
      const signedUp = p?.signedUpMemberIds.includes(memberId) ?? false;
      const attended = p?.attendedMemberIds.includes(memberId) ?? false;
      // 1) 출석 중이면 먼저 출석 제외(absent) — 참여 신청만 지우면 운영진 수동 출석이 남아 명단에 남을 수 있다
      if (attended) {
        if (target.kind === "event") {
          await postTrainingAction({
            crewId,
            action: "toggle-event-attendance",
            eventId: target.id,
            occurrenceDate: target.dateKey,
            memberId,
          });
        } else if (dayId) {
          await postTrainingAction({ crewId, action: "toggle-attendance", dayId, memberId });
        }
      }
      // 2) 참여 신청이 있으면 참여 신청 삭제 (자동 출석도 함께 정리)
      if (signedUp && dayId) {
        await postTrainingAction({ crewId, action: "staff-remove-signup", dayId, memberId });
      }
      setParticipantConfirmId(null);
      await loadMonth(month.monthKey, { keepSelection: true });
      showToast(cb.participantRemovedToast);
    } catch (err) {
      setParticipantError(err instanceof Error ? err.message : cb.participantUpdateError);
    } finally {
      setParticipantBusy(null);
    }
  }

  /* ── 공개 캘린더 참여 체크 삭제 (크루장·운영진) ── */
  async function deleteGuestRsvp(rsvpId: string) {
    if (rsvpDeleting) return;
    setRsvpDeleting(rsvpId);
    setError(null);
    try {
      const res = await fetch("/api/crew/calendar-rsvps", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, id: rsvpId }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data || data.ok !== true) {
        throw new Error((uiLocale === "en" ? null : data?.error) || cb.rsvpDeleteError);
      }
      showToast(cb.rsvpDeleted);
      await loadMonth(month.monthKey, { keepSelection: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : cb.rsvpDeleteError);
    } finally {
      setRsvpDeleting(null);
    }
  }

  async function submitForm() {
    if (!form || saving) return;
    const title = form.title.trim();
    if (!title) {
      setFormError(cb.formTitleRequired);
      return;
    }
    if (title.length > CREW_EVENT_TITLE_MAX) {
      setFormError(formatMessage(cb.formTitleTooLong, { max: CREW_EVENT_TITLE_MAX }));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.eventDate)) {
      setFormError(cb.formDateRequired);
      return;
    }
    const startTime = form.startTime.trim();
    if (startTime && !CREW_EVENT_TIME_REGEX.test(startTime)) {
      setFormError(cb.formTimeInvalid);
      return;
    }
    const recurrenceUntil = form.recurrence === "none" ? "" : form.recurrenceUntil.trim();
    if (recurrenceUntil) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(recurrenceUntil)) {
        setFormError(cb.formUntilInvalid);
        return;
      }
      if (recurrenceUntil < form.eventDate) {
        setFormError(cb.formUntilOrder);
        return;
      }
    }
    // 참여 옵션 — 투표를 켜면 제목(비우면 일정 제목)·메뉴(최소 2개, 중복 금지)를 검증한다
    let pollPayload: { title: string; options: string[] } | null = null;
    if (form.pollEnabled) {
      const pollTitle = form.pollTitle.trim() || title;
      if (pollTitle.length > CREW_VOTE_TITLE_MAX) {
        setFormError(formatMessage(cb.pollTitleTooLong, { max: CREW_VOTE_TITLE_MAX }));
        return;
      }
      const options = form.pollOptions.map((o) => o.trim()).filter(Boolean);
      if (options.length < CREW_VOTE_OPTION_MIN) {
        setFormError(formatMessage(cb.pollMinOptions, { min: CREW_VOTE_OPTION_MIN }));
        return;
      }
      if (new Set(options).size !== options.length) {
        setFormError(cb.pollDupOptions);
        return;
      }
      if (options.some((o) => o.length > CREW_VOTE_OPTION_LABEL_MAX)) {
        setFormError(formatMessage(cb.pollOptionTooLong, { max: CREW_VOTE_OPTION_LABEL_MAX }));
        return;
      }
      pollPayload = { title: pollTitle, options };
    }
    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch("/api/crew/events", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          crewId,
          id: form.id ?? undefined,
          title,
          eventType: form.eventType,
          eventDate: form.eventDate,
          startTime,
          location: form.location.trim(),
          memo: form.memo.trim(),
          pinnedDday: form.pinnedDday,
          isRegularRun: form.isRegularRun,
          rsvpEnabled: form.rsvpEnabled,
          poll: pollPayload && form.pollEnabled ? pollPayload : null,
          recurrence: form.recurrence,
          recurrenceUntil,
        }),
      });
      const data = (await res.json().catch(() => null)) as (LoadResponse & { event?: CrewCalendarEventItem }) | null;
      if (!res.ok || !data || data.ok !== true) {
        throw new Error((uiLocale === "en" ? null : data?.error) || cb.saveError);
      }
      const savedDate = data.event?.dateKey ?? form.eventDate;
      const wasEdit = Boolean(form.id);
      setForm(null);
      showToast(
        wasEdit
          ? form.recurrence !== "none"
            ? cb.updatedRepeat
            : cb.updated
          : form.recurrence !== "none"
            ? formatMessage(cb.addedRepeat, { recurrence: recurrenceLabel(form.recurrence, cb) })
            : cb.added,
      );
      const targetMonth = savedDate.slice(0, 7);
      if (targetMonth !== month.monthKey) {
        await loadMonth(targetMonth);
      } else {
        await loadMonth(month.monthKey, { keepSelection: true });
      }
      setSelectedDate(savedDate);
      router.refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : cb.saveError);
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const res = await fetch("/api/crew/events", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, id: deleting.id }),
      });
      const data = (await res.json().catch(() => null)) as LoadResponse | null;
      if (!res.ok || !data || data.ok !== true) {
        throw new Error((uiLocale === "en" ? null : data?.error) || cb.deleteError);
      }
      setDeleting(null);
      showToast(deleting.recurrence !== "none" ? cb.deletedRepeat : cb.deleted);
      await loadMonth(month.monthKey, { keepSelection: true });
      router.refresh();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : cb.deleteError);
    } finally {
      setDeleteBusy(false);
    }
  }

  function renderGuestRsvps(rsvps: CrewGuestRsvp[] | undefined, testId: string) {
    if (!rsvps || rsvps.length === 0) return null;
    return (
      <div
        className="mt-2.5 rounded-xl border border-sky-100 bg-sky-50/60 px-2.5 py-2"
        data-testid={testId}
        data-rsvp-count={rsvps.length}
      >
        <div className="text-[10.5px] font-extrabold text-blue-700">
          {uiLocale === "ko" ? (
            <>
              🙋 공개 캘린더 참여 체크 <span className="tabular-nums">{rsvps.length}</span>명
            </>
          ) : (
            formatMessage(cb.rsvpCount, { count: rsvps.length })
          )}
        </div>
        <div className="mt-1 flex flex-wrap gap-1">
          {rsvps.map((entry) => (
            <span
              key={entry.id}
              data-testid={`${testId}-entry-${entry.id}`}
              className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-white px-2 py-0.5 text-[10.5px] font-bold text-slate-700"
            >
              {entry.nickname}
              {canManage ? (
                <button
                  type="button"
                  disabled={rsvpDeleting === entry.id}
                  onClick={() => void deleteGuestRsvp(entry.id)}
                  aria-label={formatMessage(cb.rsvpDeleteAria, { name: entry.nickname })}
                  data-testid={`${testId}-delete-${entry.id}`}
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                >
                  ✕
                </button>
              ) : null}
            </span>
          ))}
        </div>
      </div>
    );
  }

  /**
   * 일정 카드 하단 액션 줄 — 크루원 캘린더 전용(공개 미리보기에서는 숨김)
   *   왼쪽: [👥 참여 N명] (누르면 통합 참여/출석 명단 모달) · 오른쪽 끝: [참여] 1탭 참여 스위치 (켜지면 폭 그대로 파란 불만 든다)
   *   · 카드 하단은 이 두 가지뿐 — 별도 [👥 출석 관리] 버튼과 출석 수 표시는 통합 명단 모달 안으로 옮겼다
   *   · 링크(🔗)·수정(✏️)은 제목 줄 우측 끝 아이콘, 참여 스위치는 왼쪽 = 켜짐(ON) · 오른쪽 = 꺼짐(OFF)
   */
  function renderParticipationActions({
    kind,
    id,
    dateKey,
    title,
    participation,
  }: {
    kind: "regular" | "event";
    id: string;
    dateKey: string;
    title: string;
    participation?: CalendarParticipationState | null;
  }) {
    const p = participation ?? emptyParticipation(kind === "regular" ? id : null);
    const signedUp = p.isSignedUp;
    const busyKey = kind === "regular" ? `regular:${id}` : `event:${id}:${dateKey}`;
    const testIdBase = kind === "regular" ? "calendar-regular" : "calendar-event-regular";
    // 참여 신청자 ∪ 운영진이 추가한 출석자 — 통합 명단 모달의 인원과 같은 숫자
    const participantCount = countUnifiedParticipants(p.signedUpMemberIds, p.attendedMemberIds);
    return (
      <div
        className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-emerald-100/70 pt-2.5"
        data-testid={`${testIdBase}-participation-${id}`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <button
            type="button"
            data-testid={`${testIdBase}-signup-count-${id}`}
            data-count={participantCount}
            aria-haspopup="dialog"
            aria-label={formatMessage(cb.participantsAria, { count: participantCount })}
            onClick={() => openParticipantModal({ kind, id, dateKey, title })}
            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11.5px] font-extrabold whitespace-nowrap transition active:scale-95 ${
              participantCount > 0
                ? "border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300 hover:bg-blue-100"
                : "border-slate-200 bg-white text-slate-500 hover:border-blue-200 hover:text-blue-700"
            }`}
          >
            {uiLocale === "ko" ? <>👥 참여 {participantCount}명</> : formatMessage(cb.participants, { count: participantCount })}
          </button>
        </div>
        <RsvpSwitchToggle
          testId={`${testIdBase}-join-${id}`}
          active={signedUp}
          pending={joinBusy === busyKey}
          disabled={joinBusy !== null}
          joinLabel={cb.joinSwitchOff}
          joinedLabel={cb.joinSwitchOn}
          pendingLabel={cb.joinBusy}
          ariaLabelJoin={cb.joinSwitchAriaJoin}
          ariaLabelCancel={cb.joinSwitchAriaCancel}
          onToggle={() => {
            if (kind === "regular") {
              const run =
                month.regularRuns.find((r) => r.id === id) ??
                month.regularRuns.find((r) => r.dateKey === dateKey);
              if (run) void toggleRegularSignup(run);
            } else {
              const ev = month.events.find((e) => e.id === id && e.dateKey === dateKey);
              if (ev) void toggleEventSignup(ev);
            }
          }}
        />
      </div>
    );
  }

  /* ── 일정 카드 메뉴 투표 — 기존 크루 투표 API(/api/crew/votes/{id}/vote) 재사용 ── */
  async function voteOnEventPoll(poll: CrewVoteItem, optionId: string) {
    if (pollBusy || poll.isClosed) return;
    setPollBusy(`${poll.id}:${optionId}`);
    try {
      const res = await fetch(`/api/crew/votes/${encodeURIComponent(poll.id)}/vote`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, optionIds: [optionId] }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; votes?: CrewVoteItem[] }
        | null;
      if (!res.ok || !data || data.ok !== true) {
        throw new Error((uiLocale === "en" ? null : data?.error) || cb.pollVoteError);
      }
      const updated = Array.isArray(data.votes) ? data.votes.find((v) => v.id === poll.id) ?? null : null;
      if (!updated) throw new Error(cb.pollVoteError);
      const changed = poll.myVoted;
      setMonth((prev) => ({
        ...prev,
        events: prev.events.map((ev) => (ev.poll && ev.poll.id === updated.id ? { ...ev, poll: updated } : ev)),
      }));
      showToast(changed ? cb.pollChangedToast : cb.pollVotedToast);
    } catch (err) {
      showToast(err instanceof Error ? err.message : cb.pollVoteError);
    } finally {
      setPollBusy(null);
    }
  }

  /** 일정 카드에 붙은 메뉴 투표 — 제목 + 메뉴별 득표/비율 · 멤버는 눌러서 바로 투표(1개 선택) */
  function renderEventPoll(ev: CrewCalendarEventItem) {
    const poll = ev.poll;
    if (!poll) return null;
    return (
      <div
        className="mt-2.5 rounded-xl border border-violet-100 bg-violet-50/50 px-2.5 py-2"
        data-testid={`calendar-event-poll-${ev.id}`}
        data-poll-id={poll.id}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="min-w-0 text-[11.5px] font-extrabold break-keep text-violet-800">🗳️ {poll.title}</span>
          {poll.isClosed ? (
            <span
              data-testid={`calendar-event-poll-closed-${ev.id}`}
              className="shrink-0 rounded-full border border-slate-200 bg-white px-1.5 py-0.5 text-[9.5px] font-extrabold text-slate-500"
            >
              {cb.pollClosed}
            </span>
          ) : null}
          <span
            className="ml-auto shrink-0 text-[10.5px] font-bold text-violet-700/70 tabular-nums"
            data-testid={`calendar-event-poll-total-${ev.id}`}
          >
            {formatMessage(cb.pollTotalVoters, { count: poll.totalVoters })}
          </span>
        </div>
        <div className="mt-1.5 space-y-1">
          {poll.options.map((opt) => {
            const selected = opt.votedByMe;
            const optionBusy = pollBusy === `${poll.id}:${opt.id}`;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`calendar-event-poll-option-${ev.id}-${opt.id}`}
                data-selected={selected ? "true" : "false"}
                data-count={opt.count}
                disabled={poll.isClosed || pollBusy !== null}
                aria-pressed={selected}
                onClick={() => void voteOnEventPoll(poll, opt.id)}
                className={`relative flex h-8 w-full items-center justify-between gap-2 overflow-hidden rounded-lg border px-2.5 text-left text-[11.5px] font-extrabold transition active:scale-[0.99] disabled:cursor-default ${
                  selected
                    ? "border-violet-500 bg-white text-violet-800 ring-1 ring-violet-300"
                    : "border-violet-100 bg-white text-slate-700 hover:border-violet-300"
                }`}
              >
                <span
                  className="absolute inset-y-0 left-0 bg-violet-100/70"
                  style={{ width: `${Math.max(0, Math.min(100, opt.percent))}%` }}
                  aria-hidden
                />
                <span className="relative z-10 flex min-w-0 items-center gap-1">
                  {selected ? <span aria-hidden>✓</span> : null}
                  <span className="truncate">{opt.label}</span>
                </span>
                <span className="relative z-10 shrink-0 text-[10.5px] font-bold whitespace-nowrap text-violet-700 tabular-nums">
                  {optionBusy
                    ? cb.joinBusy
                    : formatMessage(cb.pollOptionCount, { count: opt.count, percent: opt.percent })}
                </span>
              </button>
            );
          })}
        </div>
        {!poll.isClosed && !poll.myVoted ? (
          <p className="mt-1 text-[10px] font-semibold text-violet-700/70">{cb.pollVoteHint}</p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="crew-calendar-page" data-month={month.monthKey}>
      {/* 캘린더 헤더 — 초깔끔 미니멀 **딱 2줄** (주간 훈련표 헤더와 같은 결)
          1줄: [크루 캘린더] ................ [공유 시트 아이콘][링크 복사 아이콘] (글자 없음 · 32×32 원형)
          2줄: [◀][2027년 1월][▶][오늘] .... [＋ 일정 추가]
          → 바로 아래 범례 · 달력. 공개 캘린더는 모든 크루에 기본 항상 ON 이라 [참여 체크 받는 중][공유 끄기] 3줄 토글 칩은 없다. */}
      <section className="panel relative overflow-hidden p-3 sm:p-3.5">
        <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-blue-100/70 blur-3xl" />
        {/* 1줄 — 제목(아이콘·설명 문구 없음) + 우상단 아이콘 2개: 공유 시트(왼쪽) → 링크 복사(오른쪽) */}
        <div className="relative flex items-center gap-1.5">
          <h2
            data-testid="calendar-title"
            className="min-w-0 truncate text-[17px] font-extrabold tracking-tight text-slate-900 sm:text-[19px]"
          >
            {cb.calendarTitle}
          </h2>
          {!isPublicView ? (
            <div className="ml-auto flex shrink-0 items-center gap-1">
              <ShareLinkButton
                testId="calendar-share-copy"
                url={calendarDeepUrl(shareToken, {})}
                beforeUrl={() => deepUrlWithToken({})}
                label={<CalendarLinkIcon />}
                busyLabel={<CalendarShareBusyIcon />}
                ariaLabel={cb.shareCopyAria}
                title={cb.copyMonthLinkTitle}
                nativeShare
                nativeFirst
                nativeTestId="calendar-share-native-button"
                nativeLabel={<CalendarShareSheetIcon />}
                nativeAriaLabel={cb.shareNativeAria}
                shareTitle={formatMessage(cb.shareTitle, { crew: month.crewName ?? (uiLocale === "en" ? "Crew" : "크루") })}
                shareText={cb.shareText}
                className={HEADER_ICON_BUTTON_CLASS}
                nativeClassName={HEADER_ICON_BUTTON_CLASS}
              />
            </div>
          ) : null}
        </div>

        {/* 2줄 — 월 이동 · 오늘 ...... 우측 ＋ 일정 추가 (한 줄에 쏙 들어가는 컴팩트 사이즈) */}
        <div className="relative mt-2 flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="calendar-prev"
            aria-label={calendarView === "week" ? cb.prevWeek : cb.prevMonth}
            onClick={() => (calendarView === "week" ? goWeek(-1) : goMonth(-1))}
            disabled={loading}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-white text-slate-600 transition hover:border-blue-300 hover:text-blue-700 disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <span
            data-testid="calendar-month-label"
            className="inline-flex h-8 min-w-[96px] shrink-0 items-center justify-center rounded-xl border border-sky-100 bg-sky-50 px-1.5 text-[12px] font-extrabold whitespace-nowrap tabular-nums text-slate-800"
          >
            {uiLocale === "en"
              ? `${cb.months[Number(month.monthKey.slice(5, 7)) - 1]} ${month.monthKey.slice(0, 4)}`
              : formatMessage(cb.monthTitle, { year: month.monthKey.slice(0, 4), month: Number(month.monthKey.slice(5, 7)) })}
          </span>
          <button
            type="button"
            data-testid="calendar-next"
            aria-label={calendarView === "week" ? cb.nextWeek : cb.nextMonth}
            onClick={() => (calendarView === "week" ? goWeek(1) : goMonth(1))}
            disabled={loading}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-white text-slate-600 transition hover:border-blue-300 hover:text-blue-700 disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
          <button
            type="button"
            data-testid="calendar-today"
            onClick={goToday}
            disabled={loading || month.monthKey === todayKey.slice(0, 7)}
            className="inline-flex h-8 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-white px-2 text-[11.5px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-45"
          >
            {cb.today}
          </button>
          {canManage ? (
            <button
              type="button"
              data-testid="calendar-add-open"
              onClick={() => openAdd()}
              className="btn-primary ml-auto !h-8 shrink-0 !px-2.5 !py-0 !text-[11.5px] whitespace-nowrap"
            >
              {cb.addEvent}
            </button>
          ) : null}
        </div>

        {/* 범례 — 크루 일정 · 대회 참가 · 정기런 (우측 안내 문구 없음 · 운영진 3줄 토글 칩 없음 — 공개 캘린더는 기본 항상 ON) */}
        <div className="relative mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-slate-500" data-testid="calendar-legend">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-blue-600" aria-hidden />
            {cb.legendCrew}
          </span>
          {!isPublicView ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
              {cb.legendRace}
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
            {cb.legendRun}
          </span>
        </div>

        {/* 월간 달력 그리드 — 좌우 스와이프 */}
        <div
          ref={gridRef}
          data-testid="calendar-grid"
          onPointerDown={handleGridPointerDown}
          style={{ touchAction: "pan-y" }}
          className={`relative mt-2 select-none transition-opacity ${loading ? "opacity-60" : "opacity-100"}`}
        >
          <div className="grid grid-cols-7 gap-0.5 text-center text-[10.5px] font-extrabold sm:gap-1 sm:text-[11.5px]">
            {cb.weekdays.map((label, i) => (
              <div
                key={label}
                className={`py-0.5 ${i === 0 ? "text-rose-400" : i === 6 ? "text-blue-400" : "text-slate-400"}`}
              >
                {label}
              </div>
            ))}
          </div>
          <div data-testid="calendar-weeks" data-view={calendarView}>
            {weeks.map((week, weekIndex) => {
              const collapsed = isWeekRowCollapsed(calendarView, weekIndex, activeWeekRow);
              return (
                <div
                  key={`week-${weekIndex}`}
                  data-testid={`calendar-week-row-${weekIndex}`}
                  data-collapsed={collapsed ? "true" : "false"}
                  aria-hidden={collapsed ? true : undefined}
                  className={`grid overflow-hidden transition-[grid-template-rows] duration-300 ease-out ${weekIndex > 0 && !collapsed ? "mt-0.5 sm:mt-1" : ""}`}
                  style={{ gridTemplateRows: collapsed ? "0fr" : "1fr" }}
                >
                  <div className={`min-h-0 grid grid-cols-7 gap-0.5 sm:gap-1 ${collapsed ? "pointer-events-none" : ""}`}>
                    {week.map((cell) => {
                      const dayEvents = eventsByDate.get(cell.dateKey) ?? [];
                      const dayRaces = racesByDate.get(cell.dateKey) ?? [];
                      const dayRegular = regularByDate.get(cell.dateKey) ?? [];
                      const hasAny = dayEvents.length + dayRaces.length + dayRegular.length > 0;
                      const isSelected = cell.dateKey === selectedDate;
                      const pinnedHere = dayEvents.some((ev) => ev.isPinnedDday);
                      return (
                        <button
                          key={cell.dateKey}
                          type="button"
                          data-testid={`calendar-cell-${cell.dateKey}`}
                          data-selected={isSelected ? "true" : "false"}
                          data-today={cell.isToday ? "true" : "false"}
                          data-in-month={cell.inMonth ? "true" : "false"}
                          data-has-item={hasAny ? "true" : "false"}
                          aria-label={hasAny ? formatMessage(cb.dayAriaWithCount, { date: cell.dateKey, count: dayEvents.length + dayRaces.length + dayRegular.length }) : formatMessage(cb.dayAria, { date: cell.dateKey })}
                          aria-pressed={isSelected}
                          tabIndex={collapsed ? -1 : undefined}
                          onClick={() => {
                            if (suppressClickRef.current) return;
                            setSelectedDate(cell.dateKey);
                          }}
                          className={`relative flex h-[44px] flex-col items-center justify-start rounded-xl border pt-1 pb-0.5 transition-colors sm:h-[56px] sm:rounded-2xl sm:pt-1.5 ${
                            isSelected
                              ? "border-blue-500 bg-blue-50 ring-2 ring-blue-400/70"
                              : cell.inMonth
                                ? "border-sky-100 bg-white hover:border-sky-300"
                                : "border-transparent bg-slate-50/60 opacity-55 hover:border-sky-100"
                          }`}
                        >
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11.5px] leading-none font-extrabold tabular-nums sm:text-[12.5px] ${
                              cell.isToday
                                ? "bg-blue-600 text-white"
                                : isSelected
                                  ? "text-blue-700"
                                  : cell.weekday === 0
                                    ? "text-rose-400"
                                    : cell.weekday === 6
                                      ? "text-blue-400"
                                      : "text-slate-700"
                            }`}
                          >
                            {cell.day}
                          </span>
                          {hasAny ? (
                            <span
                              className="mt-0.5 flex flex-wrap items-center justify-center gap-[3px]"
                              data-testid={`calendar-cell-dots-${cell.dateKey}`}
                            >
                              {dayEvents.slice(0, 2).map((ev) => (
                                <span
                                  key={`e-${ev.id}-${ev.dateKey}`}
                                  data-dot-kind="event"
                                  className={`h-1.5 w-1.5 rounded-full ${ev.isRegularRun ? "bg-emerald-500" : crewEventTypeMeta(ev.eventType).dotClass}`}
                                  aria-hidden
                                />
                              ))}
                              {dayRaces.slice(0, 2).map((rc) => (
                                <span
                                  key={`r-${rc.id}`}
                                  data-dot-kind="race"
                                  className="h-1.5 w-1.5 rounded-full bg-amber-500"
                                  aria-hidden
                                />
                              ))}
                              {dayRegular.slice(0, 1).map((run) => (
                                <span
                                  key={`g-${run.id}`}
                                  data-dot-kind="regular"
                                  className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                                  aria-hidden
                                />
                              ))}
                              {pinnedHere ? (
                                <span data-testid={`calendar-cell-pinned-${cell.dateKey}`} className="text-[8px] leading-none" aria-hidden>
                                  📌
                                </span>
                              ) : null}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 달력 접기 ↔ 달력 펼쳐보기 — 캘린더 하단 중앙 버튼 1개 (선택한 날짜가 속한 1주 ↔ 월 전체) */}
        <div className="mt-1.5 flex justify-center">
          <button
            type="button"
            data-testid="calendar-view-toggle"
            data-mode={calendarView}
            aria-expanded={calendarView === "month"}
            aria-label={cb.calendarHandleAria}
            onClick={() => setCalendarView((prev) => toggleCalendarViewMode(prev))}
            className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-white px-3 py-1 text-[11px] font-extrabold text-slate-500 transition hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700 active:scale-[0.98]"
          >
            {calendarView === "month" ? cb.calendarCollapse : cb.calendarExpand}
            {calendarView === "month" ? <ChevronUp /> : <ChevronDown />}
          </button>
        </div>

        {error ? (
          <p role="alert" data-testid="calendar-error" className="relative mt-2 text-[11.5px] font-bold text-rose-600">
            {error}
          </p>
        ) : null}
      </section>

      {/* 선택 날짜 — 그날의 일정 & 참가 크루원 */}
      <section className="panel p-3.5 sm:p-4" data-testid="calendar-day-panel" data-selected-date={selectedDate}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-extrabold text-slate-900" data-testid="calendar-day-title">
              {dateHeading(selectedDate, uiLocale, cb)}
              {selectedDate === todayKey ? (
                <span className="ml-2 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-extrabold text-white align-middle">{cb.todayBadge}</span>
              ) : null}
            </h3>
            <p className="mt-0.5 text-[11.5px] text-slate-500" data-testid="calendar-day-count">
              {selectedCount > 0 ? formatMessage(cb.selectedCount, { count: selectedCount }) : cb.selectedEmpty}
            </p>
          </div>
          {canManage ? (
            <button
              type="button"
              data-testid="calendar-day-add"
              onClick={() => openAdd(selectedDate)}
              className="btn-ghost !px-3 !py-1.5 !text-[11.5px]"
            >
              {cb.addOnDay}
            </button>
          ) : null}
        </div>

        {selectedCount === 0 ? (
          <p
            data-testid="calendar-day-empty"
            className="mt-3 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-6 text-center text-[12px] text-slate-500"
          >
            {cb.dayEmpty}
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {selectedEvents.map((ev) => {
              const meta = crewEventTypeMeta(ev.eventType);
              const pinned = isEventDdayTarget(ev.id);
              const recurring = ev.recurrence !== "none";
              return (
                <li
                  key={`event-${ev.id}-${ev.dateKey}`}
                  data-testid={`calendar-event-item-${ev.id}`}
                  data-occurrence-date={ev.dateKey}
                  data-regular-run={ev.isRegularRun ? "true" : "false"}
                  data-recurrence={ev.recurrence}
                  data-focus={focusEventId === ev.id ? "true" : undefined}
                  className={`rounded-2xl border px-3.5 py-3 ${focusEventId === ev.id ? "ring-2 ring-blue-400 " : ""}${
                    ev.isRegularRun ? "border-emerald-100 bg-gradient-to-r from-emerald-50/70 via-white to-white" : "border-sky-100 bg-white"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <div className="flex min-w-0 flex-1 flex-wrap items-start gap-2">
                    <span className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-extrabold ${meta.chipClass}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} aria-hidden />
                      {eventTypeLabel(ev.eventType, cb)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13.5px] font-extrabold text-slate-900" data-testid={`calendar-event-title-${ev.id}`}>
                          {ev.title}
                        </span>
                        {ev.isRegularRun ? (
                          <span
                            data-testid={`calendar-event-regular-badge-${ev.id}`}
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700"
                          >
                            {cb.regularRunBadge}
                          </span>
                        ) : null}
                        {recurring ? (
                          <span
                            data-testid={`calendar-event-recurrence-badge-${ev.id}`}
                            title={ev.recurrenceUntil ? formatMessage(cb.repeatUntil, { until: ev.recurrenceUntil }) : cb.repeatForever}
                            className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-extrabold text-indigo-700"
                          >
                            {formatMessage(cb.repeatChip, { recurrence: recurrenceLabel(ev.recurrence, cb) })}
                            {ev.recurrenceUntil ? formatMessage(cb.repeatChipUntil, { until: formatShortDate(ev.recurrenceUntil) }) : ""}
                          </span>
                        ) : null}
                        {ev.isPinnedDday || pinned ? (
                          <span
                            data-testid={`calendar-event-pinned-badge-${ev.id}`}
                            className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-extrabold text-blue-700"
                          >
                            {cb.pinDday}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] font-semibold text-slate-600">
                        {ev.startTime ? <span data-testid={`calendar-event-time-${ev.id}`}>🕐 {ev.startTime}</span> : null}
                        {ev.location ? <span data-testid={`calendar-event-location-${ev.id}`}>📍 {ev.location}</span> : null}
                        {ev.createdByName ? <span className="text-slate-400">{formatMessage(cb.createdBy, { name: ev.createdByName })}</span> : null}
                      </div>
                      {ev.memo ? (
                        <p data-testid={`calendar-event-memo-${ev.id}`} className="mt-1.5 text-[12px] leading-relaxed whitespace-pre-line text-slate-600">
                          {ev.memo}
                        </p>
                      ) : null}
                    </div>
                    </div>
                    {/* 제목 줄 우측 끝 — 글자 없는 🔗 링크 아이콘 · 운영진 ✏️ 수정 아이콘(이 자리에서 수정 모달) */}
                    <div className="flex shrink-0 items-center gap-1">
                      <ShareLinkButton
                        testId={`calendar-event-share-${ev.id}-${ev.dateKey}`}
                        url={calendarDeepUrl(isPublicView ? publicToken ?? null : shareToken, { date: ev.dateKey, eventId: ev.id })}
                        beforeUrl={() => deepUrlWithToken({ date: ev.dateKey, eventId: ev.id })}
                        label={<CalendarLinkIcon />}
                        busyLabel={<CalendarShareBusyIcon />}
                        ariaLabel={cb.copyLinkAria}
                        className={`${CARD_ICON_BUTTON_CLASS} border-sky-200 bg-white text-blue-700 hover:border-blue-300 hover:bg-blue-50`}
                        title={cb.copyEventLinkTitle}
                      />
                      {canManage ? (
                        <button
                          type="button"
                          data-testid={`calendar-event-edit-${ev.id}`}
                          aria-label={cb.edit}
                          title={cb.edit}
                          onClick={() => openEdit(ev)}
                          className={`${CARD_ICON_BUTTON_CLASS} border-sky-200 bg-white text-slate-600 hover:border-sky-300 hover:bg-blue-50 hover:text-blue-700`}
                        >
                          ✏️
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {renderGuestRsvps(ev.guestRsvps, `calendar-event-rsvps-${ev.id}-${ev.dateKey}`)}
                  {!isPublicView ? renderEventPoll(ev) : null}
                  {!isPublicView && ev.rsvpEnabled
                    ? renderParticipationActions({
                        kind: "event",
                        id: ev.id,
                        dateKey: ev.dateKey,
                        title: ev.title,
                        participation: ev.participation,
                      })
                    : null}
                  {canManage ? (
                    <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5 border-t border-sky-50 pt-2.5">
                      <button
                        type="button"
                        data-testid={`calendar-event-pin-${ev.id}`}
                        disabled={pinBusy === `dday-${ev.id}`}
                        onClick={() => pinEventAsDday(ev)}
                        className={`inline-flex h-8 items-center rounded-lg border px-2.5 text-[11.5px] font-extrabold transition disabled:opacity-50 ${
                          pinned
                            ? "border-blue-500 bg-blue-600 text-white hover:bg-blue-700"
                            : "border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300"
                        }`}
                      >
                        {pinned ? cb.unpinDday : cb.pinToCard}
                      </button>
                      <button
                        type="button"
                        data-testid={`calendar-event-delete-${ev.id}`}
                        onClick={() => {
                          setDeleteError(null);
                          setDeleting(ev);
                        }}
                        className="inline-flex h-8 items-center rounded-lg border border-rose-200 bg-white px-2.5 text-[11.5px] font-bold text-rose-600 transition hover:bg-rose-50"
                      >
                        {cb.delete}
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}

            {selectedRaces.map((race) => {
              const pinned = isRaceDdayTarget(race.id);
              const summary = raceSummaryLine(race);
              return (
                <li
                  key={`race-${race.id}`}
                  data-testid={`calendar-race-item-${race.id}`}
                  className="rounded-2xl border border-amber-100 bg-gradient-to-r from-amber-50/70 via-white to-white px-3.5 py-3"
                >
                  <div className="flex flex-wrap items-start gap-2">
                    <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-extrabold text-amber-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden />
                      {race.source === "signup" ? cb.raceSignup : cb.raceCrew}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13.5px] font-extrabold text-slate-900" data-testid={`calendar-race-title-${race.id}`}>
                          🏆 {race.title}
                        </span>
                        {pinned ? (
                          <span
                            data-testid={`calendar-race-pinned-badge-${race.id}`}
                            className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-extrabold text-blue-700"
                          >
                            {cb.pinDday}
                          </span>
                        ) : null}
                      </div>
                      <p data-testid={`calendar-race-summary-${race.id}`} className="mt-1 text-[12px] font-bold text-slate-700">
                        {summary}
                      </p>
                      {race.participants.length > 0 ? (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5" data-testid={`calendar-race-participants-${race.id}`}>
                          {race.participants.slice(0, 6).map((p) => (
                            <span
                              key={p.id}
                              className="inline-flex items-center gap-1 rounded-full border border-sky-100 bg-white px-1.5 py-0.5 text-[10.5px] font-bold text-slate-700"
                            >
                              <MemberAvatar name={p.name} avatarUrl={p.avatarUrl} size={16} ring={false} hideName />
                              {p.name}
                              {p.distances.length > 0 ? (
                                <span className="text-amber-700">{p.distances.join("/")}</span>
                              ) : null}
                            </span>
                          ))}
                          {race.participants.length > 6 ? (
                            <span className="text-[10.5px] font-bold text-slate-400">
                              {formatMessage(cb.moreParticipants, { count: race.participants.length - 6 })}
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <p className="mt-1 text-[11px] text-slate-400">{cb.noRaceParticipants}</p>
                      )}
                      <p className="mt-1 text-[10.5px] text-slate-400">
                        {raceParticipantsSummary(race.participants) || cb.raceSchedule}
                        {race.location ? ` · ${race.location}` : race.region ? ` · ${race.region}` : ""}
                      </p>
                    </div>
                  </div>
                  {canManage ? (
                    <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5 border-t border-amber-100/70 pt-2.5">
                      <button
                        type="button"
                        data-testid={`calendar-race-pin-${race.id}`}
                        disabled={pinBusy === `dday-${race.id}`}
                        onClick={() => pinRaceAsDday(race)}
                        className={`inline-flex h-8 items-center rounded-lg border px-2.5 text-[11.5px] font-extrabold transition disabled:opacity-50 ${
                          pinned
                            ? "border-blue-500 bg-blue-600 text-white hover:bg-blue-700"
                            : "border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300"
                        }`}
                      >
                        {pinned ? cb.unpinDday : cb.pinToCard}
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}

            {selectedRegular.map((run) => (
              <li
                key={`regular-${run.id}`}
                data-testid={`calendar-regular-item-${run.id}`}
                data-projected={run.projected ? "true" : "false"}
                className="rounded-2xl border border-emerald-100 bg-gradient-to-r from-emerald-50/70 via-white to-white px-3.5 py-3"
              >
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
                    {cb.regularRun}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13.5px] font-extrabold text-slate-900">
                        🏃 {run.summary || cb.regularRun}
                      </span>
                      {run.projected ? (
                        <span
                          data-testid={`calendar-regular-recurring-${run.id}`}
                          className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-extrabold text-blue-700"
                        >
                          {cb.weeklyRun}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] font-semibold text-slate-600">
                      {run.time ? <span>🕐 {run.time}</span> : null}
                      {run.location ? <span>📍 {run.location}</span> : null}
                      {run.targetDistance ? <span>🎯 {run.targetDistance}</span> : null}
                      {run.pace ? <span>⚡ {run.pace}</span> : null}
                    </div>
                    {run.memo ? (
                      <p className="mt-1 text-[11.5px] font-semibold leading-snug text-slate-500">{run.memo}</p>
                    ) : null}
                  </div>
                  {/* 제목 줄 우측 끝 — 글자 없는 🔗 링크 아이콘 · 운영진 ✏️ 수정 아이콘(주간 훈련표로 이동하지 않고 이 자리에서 편집) */}
                  <div className="flex shrink-0 items-center gap-1">
                    <ShareLinkButton
                      testId={`calendar-regular-share-${run.id}`}
                      url={calendarDeepUrl(isPublicView ? publicToken ?? null : shareToken, { date: run.dateKey })}
                      beforeUrl={() => deepUrlWithToken({ date: run.dateKey })}
                      label={<CalendarLinkIcon />}
                      busyLabel={<CalendarShareBusyIcon />}
                      ariaLabel={cb.copyLinkAria}
                      title={cb.copyRunLinkTitle}
                      className={`${CARD_ICON_BUTTON_CLASS} border-sky-200 bg-white text-blue-700 hover:border-blue-300 hover:bg-blue-50`}
                    />
                    {canManage && !isPublicView ? (
                      <button
                        type="button"
                        data-testid={`calendar-regular-edit-${run.id}`}
                        aria-label={cb.edit}
                        title={cb.edit}
                        onClick={() => void openRegularEdit(run)}
                        className={`${CARD_ICON_BUTTON_CLASS} border-sky-200 bg-white text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700`}
                      >
                        ✏️
                      </button>
                    ) : null}
                  </div>
                </div>
                {renderGuestRsvps(run.guestRsvps, `calendar-regular-rsvps-${run.id}-${run.dateKey}`)}
                {!isPublicView
                  ? renderParticipationActions({
                      kind: "regular",
                      id: run.id,
                      dateKey: run.dateKey,
                      title: run.summary || cb.regularRun,
                      participation: run.participation,
                    })
                  : null}
              </li>
            ))}
          </ul>
        )}

        {!isPublicView && (anyExplicitDday || dday) ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/50 px-3 py-2 text-[11.5px] font-bold text-slate-600" data-testid="calendar-dday-status">
            <span className="text-blue-700">{cb.ddayCard}</span>
            {dday ? (
              <span className="rounded-full border border-blue-200 bg-white px-2 py-0.5 text-blue-700" data-testid="calendar-dday-preview">
                {dday.ddayText} · {dday.label}
              </span>
            ) : (
              <span className="text-slate-500">{cb.noUpcoming}</span>
            )}
            {canManage && anyExplicitDday ? (
              <button
                type="button"
                data-testid="calendar-dday-auto"
                disabled={pinBusy !== null}
                onClick={() => void saveDday({ sourceType: "auto", enabled: true }, cb.ddayBackAutoToast, "dday-auto")}
                className="ml-auto inline-flex h-7 items-center rounded-lg border border-sky-200 bg-white px-2.5 text-[11px] font-bold text-slate-600 transition hover:border-blue-300 hover:text-blue-700 disabled:opacity-50"
              >
                {cb.ddayBackAuto}
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* 일정 추가/수정 모달 */}
      <CrewModal
        open={form !== null}
        onOpenChange={(open) => {
          if (!open && !saving) setForm(null);
        }}
        title={form?.id ? (form.recurrence !== "none" ? cb.modalEditRepeat : cb.modalEditEvent) : cb.modalAddEvent}
        description={cb.modalDescription}
        maxWidthClass="max-w-lg"
      >
        {form ? (
          <div className="space-y-3" data-testid="calendar-event-modal">
            <div>
              <label htmlFor="cal-event-title" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                {cb.fieldTitle} <span className="text-rose-500">*</span>
              </label>
              <input
                id="cal-event-title"
                data-testid="calendar-event-title-input"
                className="field"
                value={form.title}
                maxLength={CREW_EVENT_TITLE_MAX}
                placeholder={cb.fieldTitlePlaceholder}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </div>
            <div>
              <div className="mb-1 text-[11.5px] font-extrabold text-slate-700">{cb.fieldType}</div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={cb.fieldTypeAria}>
                {CREW_EVENT_TYPES.map((t) => {
                  const active = form.eventType === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      data-testid={`calendar-event-type-${t.id}`}
                      aria-pressed={active}
                      onClick={() =>
                        setForm({ ...form, eventType: t.id, rsvpEnabled: defaultEventRsvpEnabled(t.id, form.isRegularRun) })
                      }
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-extrabold transition ${
                        active ? "border-blue-500 bg-blue-600 text-white" : `${t.chipClass} hover:border-blue-300`
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-white" : t.dotClass}`} aria-hidden />
                      {eventTypeLabel(t.id, cb)}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="cal-event-date" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                  {form.recurrence !== "none" ? cb.fieldStartDate : cb.fieldDate} <span className="text-rose-500">*</span>
                </label>
                <input
                  id="cal-event-date"
                  type="date"
                  data-testid="calendar-event-date-input"
                  className="field"
                  value={form.eventDate}
                  onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
                />
              </div>
              <div>
                <label htmlFor="cal-event-time" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                  {cb.fieldTime} <span className="font-bold text-slate-400">{cb.fieldOptional}</span>
                </label>
                <input
                  id="cal-event-time"
                  type="time"
                  data-testid="calendar-event-time-input"
                  className="field"
                  value={form.startTime}
                  onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                />
              </div>
            </div>
            {/* 반복 — 반복 안 함 / 매주 / 격주 / 매월 · 종료일(선택) */}
            <div>
              <div className="mb-1 text-[11.5px] font-extrabold text-slate-700">{cb.fieldRecurrence}</div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={cb.fieldRecurrenceAria}>
                {CREW_EVENT_RECURRENCES.map((r) => {
                  const active = form.recurrence === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      data-testid={`calendar-event-recurrence-${r.id}`}
                      aria-pressed={active}
                      onClick={() =>
                        setForm({ ...form, recurrence: r.id, recurrenceUntil: r.id === "none" ? "" : form.recurrenceUntil })
                      }
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-extrabold transition ${
                        active
                          ? "border-indigo-500 bg-indigo-600 text-white"
                          : "border-indigo-200 bg-indigo-50 text-indigo-700 hover:border-indigo-300"
                      }`}
                    >
                      {r.id !== "none" ? <span aria-hidden>🔁</span> : null}
                      {recurrenceLabel(r.id, cb)}
                    </button>
                  );
                })}
              </div>
              {form.recurrence !== "none" ? (
                <div className="mt-2 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3 py-2.5">
                  <label htmlFor="cal-event-until" className="mb-1 block text-[11px] font-extrabold text-slate-700">
                    {cb.fieldUntil} <span className="font-bold text-slate-400">{cb.fieldUntilHint}</span>
                  </label>
                  <input
                    id="cal-event-until"
                    type="date"
                    data-testid="calendar-event-until-input"
                    className="field"
                    min={form.eventDate}
                    value={form.recurrenceUntil}
                    onChange={(e) => setForm({ ...form, recurrenceUntil: e.target.value })}
                  />
                  <p className="mt-1 text-[10.5px] leading-relaxed font-semibold text-slate-500">
                    {form.recurrence === "monthly"
                      ? cb.recurrenceMonthlyHint
                      : form.recurrence === "biweekly"
                        ? cb.recurrenceBiweeklyHint
                        : cb.recurrenceWeeklyHint}{" "}
                    {form.id ? cb.recurrenceEditNote : cb.recurrenceAddNote}
                  </p>
                </div>
              ) : null}
            </div>
            <div>
              <label htmlFor="cal-event-location" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                {cb.fieldLocation} <span className="font-bold text-slate-400">{cb.fieldOptional}</span>
              </label>
              <input
                id="cal-event-location"
                data-testid="calendar-event-location-input"
                className="field"
                value={form.location}
                maxLength={CREW_EVENT_LOCATION_MAX}
                placeholder={cb.fieldLocationPlaceholder}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="cal-event-memo" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                {cb.fieldMemo} <span className="font-bold text-slate-400">{cb.fieldOptional}</span>
              </label>
              <textarea
                id="cal-event-memo"
                data-testid="calendar-event-memo-input"
                className="field min-h-[70px] resize-y"
                value={form.memo}
                maxLength={CREW_EVENT_MEMO_MAX}
                placeholder={cb.fieldMemoPlaceholder}
                onChange={(e) => setForm({ ...form, memo: e.target.value })}
              />
            </div>
            <label
              htmlFor="cal-event-regular"
              className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-emerald-100 bg-emerald-50/60 px-3 py-2.5"
            >
              <span>
                <span className="block text-[12px] font-extrabold text-slate-800">{cb.regularRunLabel}</span>
                <span className="mt-0.5 block text-[10.5px] text-slate-500">{cb.regularRunNote}</span>
              </span>
              <span className="relative inline-flex shrink-0">
                <input
                  id="cal-event-regular"
                  type="checkbox"
                  data-testid="calendar-event-regular-toggle"
                  className="peer sr-only"
                  checked={form.isRegularRun}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setForm({ ...form, isRegularRun: checked, rsvpEnabled: checked ? true : form.rsvpEnabled });
                  }}
                />
                <span className="h-6 w-11 rounded-full bg-slate-300 transition-colors peer-checked:bg-emerald-500 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-300" />
                <span className="pointer-events-none absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
              </span>
            </label>
            <label
              htmlFor="cal-event-pinned"
              className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2.5"
            >
              <span>
                <span className="block text-[12px] font-extrabold text-slate-800">{cb.pinDdayLabel}</span>
                <span className="mt-0.5 block text-[10.5px] text-slate-500">{cb.pinDdayNote}</span>
              </span>
              <span className="relative inline-flex shrink-0">
                <input
                  id="cal-event-pinned"
                  type="checkbox"
                  data-testid="calendar-event-pinned-toggle"
                  className="peer sr-only"
                  checked={form.pinnedDday}
                  onChange={(e) => setForm({ ...form, pinnedDday: e.target.checked })}
                />
                <span className="h-6 w-11 rounded-full bg-slate-300 transition-colors peer-checked:bg-blue-600 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-300" />
                <span className="pointer-events-none absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
              </span>
            </label>
            {/* 참여 옵션 — 모든 유형 공통: 참여 버튼 ON/OFF · 투표 만들기 ON/OFF(제목 + 메뉴 추가) */}
            <div
              className="rounded-2xl border border-violet-100 bg-violet-50/40 p-3"
              data-testid="calendar-event-options-section"
            >
              <div className="text-[11.5px] font-extrabold text-slate-800">{cb.optionsSectionTitle}</div>
              <div className="mt-2 space-y-2">
                <label
                  htmlFor="cal-event-rsvp"
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-sky-100 bg-white px-3 py-2"
                >
                  <span>
                    <span className="block text-[12px] font-extrabold text-slate-800">{cb.optionRsvpLabel}</span>
                    <span className="mt-0.5 block text-[10.5px] text-slate-500">{cb.optionRsvpNote}</span>
                  </span>
                  <span className="relative inline-flex shrink-0">
                    <input
                      id="cal-event-rsvp"
                      type="checkbox"
                      data-testid="calendar-event-rsvp-toggle"
                      className="peer sr-only"
                      checked={form.rsvpEnabled}
                      onChange={(e) => setForm({ ...form, rsvpEnabled: e.target.checked })}
                    />
                    <span className="h-6 w-11 rounded-full bg-slate-300 transition-colors peer-checked:bg-blue-600 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-300" />
                    <span className="pointer-events-none absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
                  </span>
                </label>
                <label
                  htmlFor="cal-event-poll"
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-violet-100 bg-white px-3 py-2"
                >
                  <span>
                    <span className="block text-[12px] font-extrabold text-slate-800">{cb.optionPollLabel}</span>
                    <span className="mt-0.5 block text-[10.5px] text-slate-500">{cb.optionPollNote}</span>
                  </span>
                  <span className="relative inline-flex shrink-0">
                    <input
                      id="cal-event-poll"
                      type="checkbox"
                      data-testid="calendar-event-poll-toggle"
                      className="peer sr-only"
                      checked={form.pollEnabled}
                      onChange={(e) => {
                        const enabled = e.target.checked;
                        setForm({
                          ...form,
                          pollEnabled: enabled,
                          pollOptions:
                            enabled && form.pollOptions.length < CREW_VOTE_OPTION_MIN
                              ? ["", ""]
                              : form.pollOptions,
                        });
                      }}
                    />
                    <span className="h-6 w-11 rounded-full bg-slate-300 transition-colors peer-checked:bg-violet-600 peer-focus-visible:ring-2 peer-focus-visible:ring-violet-300" />
                    <span className="pointer-events-none absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
                  </span>
                </label>
                {form.pollEnabled ? (
                  <div
                    className="space-y-2 rounded-xl border border-violet-100 bg-white p-2.5"
                    data-testid="calendar-event-poll-fields"
                  >
                    <div>
                      <label htmlFor="cal-event-poll-title" className="mb-1 block text-[11px] font-extrabold text-slate-700">
                        {cb.pollTitleLabel}
                      </label>
                      <input
                        id="cal-event-poll-title"
                        data-testid="calendar-event-poll-title"
                        className="field"
                        value={form.pollTitle}
                        maxLength={CREW_VOTE_TITLE_MAX}
                        placeholder={cb.pollTitlePlaceholder}
                        onChange={(e) => setForm({ ...form, pollTitle: e.target.value })}
                      />
                    </div>
                    <div>
                      <div className="mb-1 text-[11px] font-extrabold text-slate-700">{cb.pollOptionsLabel}</div>
                      <ul className="space-y-1.5" data-testid="calendar-event-poll-options">
                        {form.pollOptions.map((value, idx) => (
                          <li key={idx} className="flex items-center gap-1.5">
                            <input
                              data-testid={`calendar-event-poll-option-${idx}`}
                              className="field !h-9"
                              value={value}
                              maxLength={CREW_VOTE_OPTION_LABEL_MAX}
                              placeholder={formatMessage(cb.pollOptionPlaceholder, { n: idx + 1 })}
                              aria-label={formatMessage(cb.pollOptionPlaceholder, { n: idx + 1 })}
                              onChange={(e) => updatePollOption(idx, e.target.value)}
                            />
                            <button
                              type="button"
                              data-testid={`calendar-event-poll-option-remove-${idx}`}
                              aria-label={formatMessage(cb.pollOptionRemoveAria, { n: idx + 1 })}
                              disabled={form.pollOptions.length <= CREW_VOTE_OPTION_MIN}
                              onClick={() => removePollOption(idx)}
                              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-white text-[12px] font-extrabold text-rose-600 transition hover:bg-rose-50 disabled:cursor-default disabled:opacity-30"
                            >
                              ✕
                            </button>
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        data-testid="calendar-event-poll-add"
                        disabled={form.pollOptions.length >= CREW_VOTE_OPTION_MAX}
                        onClick={addPollOption}
                        className="mt-1.5 inline-flex h-8 w-full items-center justify-center rounded-xl border border-dashed border-violet-300 bg-violet-50/60 text-[11.5px] font-extrabold text-violet-700 transition hover:bg-violet-100 disabled:opacity-40"
                      >
                        {cb.pollOptionAdd}
                      </button>
                    </div>
                    {form.pollId ? (
                      <p className="text-[10.5px] leading-snug font-semibold text-violet-700/80">{cb.pollEditNote}</p>
                    ) : null}
                  </div>
                ) : null}
                {form.id && form.pollId && !form.pollEnabled ? (
                  <p
                    data-testid="calendar-event-poll-remove-note"
                    className="rounded-lg border border-rose-100 bg-rose-50 px-2.5 py-1.5 text-[10.5px] font-bold text-rose-600"
                  >
                    {cb.pollRemoveNote}
                  </p>
                ) : null}
              </div>
            </div>
            {formError ? (
              <p role="alert" data-testid="calendar-event-error" className="text-[11.5px] font-bold text-rose-600">
                {formError}
              </p>
            ) : null}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                data-testid="calendar-event-cancel"
                disabled={saving}
                onClick={() => setForm(null)}
                className="btn-ghost !px-3.5 !py-2 !text-[12.5px]"
              >
                {cb.cancel}
              </button>
              <button
                type="button"
                data-testid="calendar-event-submit"
                disabled={saving}
                onClick={() => void submitForm()}
                className="btn-primary !px-4 !py-2 !text-[12.5px]"
              >
                {saving ? cb.saveBusy : form.id ? cb.saveEdit : cb.saveAdd}
              </button>
            </div>
          </div>
        ) : null}
      </CrewModal>

      {/* 일정 삭제 확인 */}
      <ConfirmDeleteModal
        open={deleting !== null}
        onClose={() => {
          if (!deleteBusy) setDeleting(null);
        }}
        title={cb.deleteModalTitle}
        targetLabel={cb.deleteTargetLabel}
        targetName={deleting?.title ?? ""}
        warning={
          deleting && deleting.recurrence !== "none" ? cb.deleteRepeatWarning : cb.deleteWarning
        }
        busy={deleteBusy}
        error={deleteError}
        testIdPrefix="calendar-event-delete"
        onConfirm={() => void confirmDelete()}
      />

      {/* 통합 참여/출석 명단 모달 — 카드의 [👥 참여 N명]을 누르면 바로 열린다
           · 크루장·운영진: 상단 이름 검색(부분 일치 · 한글 초성) → 참여 안 누른 크루원 [+ 추가]
                          · 각 행 ✕ → 예/아니요 확인을 한 번 묻고 [예] 일 때만 명단에서 제외
           · 일반 크루원: 참여자 명단만 깔끔하게 조회 (검색·추가·✕ 없음) */}
      <CrewModal
        open={participantTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setParticipantTarget(null);
            setParticipantQuery("");
            setParticipantConfirmId(null);
            setParticipantError(null);
          }
        }}
        title={
          participantTarget
            ? formatMessage(cb.participantsModalTitle, { title: participantTarget.title })
            : cb.participantsModalTitlePlain
        }
        description={participantTarget ? dateHeading(participantTarget.dateKey, uiLocale, cb) : undefined}
        maxWidthClass="max-w-md"
      >
        {participantTarget ? (
          <div className="space-y-3" data-testid="calendar-participants-modal">
            <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-extrabold" data-testid="calendar-participants-summary">
              <span className="rounded-full border border-blue-100 bg-blue-50 px-2 py-0.5 text-blue-700">
                {uiLocale === "ko" ? (
                  <>👥 참여 {participantCount}명</>
                ) : (
                  formatMessage(cb.participants, { count: participantCount })
                )}
              </span>
              <span className="rounded-full border border-emerald-100 bg-emerald-50 px-2 py-0.5 text-emerald-700">
                {uiLocale === "ko" ? (
                  <>✅ 출석 {participantAttendedCount}명</>
                ) : (
                  formatMessage(cb.attended, { count: participantAttendedCount })
                )}
              </span>
            </div>

            {/* 운영진 전용 — 이름 검색으로 참여 안 누르고 온 크루원을 찾아 [+ 추가] */}
            {canManage ? (
              <div className="space-y-2" data-testid="calendar-participant-search">
                <input
                  type="search"
                  value={participantQuery}
                  onChange={(e) => {
                    setParticipantQuery(e.target.value);
                    setParticipantConfirmId(null);
                    setParticipantError(null);
                  }}
                  placeholder={cb.participantSearchPlaceholder}
                  aria-label={cb.participantSearchPlaceholder}
                  data-testid="calendar-participant-search-input"
                  className="h-9 w-full rounded-xl border border-sky-200 bg-white px-3 text-[12.5px] font-bold text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100 focus:outline-none"
                />
                {participantQueryTrimmed ? (
                  <div
                    data-testid="calendar-participant-search-results"
                    className="rounded-xl border border-sky-100 bg-sky-50/60 p-2"
                  >
                    <p className="px-1 pb-1 text-[10.5px] font-extrabold text-blue-700">{cb.participantAddTitle}</p>
                    {participantAddCandidates.length === 0 ? (
                      <p
                        data-testid="calendar-participant-search-empty"
                        className="px-1 py-1.5 text-[11.5px] font-bold text-slate-500"
                      >
                        {participantSearchMatches.length === 0 ? cb.participantSearchEmpty : cb.participantSearchAllAdded}
                      </p>
                    ) : (
                      <ul className="space-y-1" data-testid="calendar-participant-search-list">
                        {participantAddCandidates.slice(0, 8).map((member) => {
                          const role = roleBadgeLabel(member.crew_role ?? "", cb);
                          const busy = participantBusy === member.id;
                          return (
                            <li
                              key={member.id}
                              data-testid={`calendar-participant-candidate-${member.id}`}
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
                                data-testid={`calendar-participant-add-${member.id}`}
                                aria-label={formatMessage(cb.participantAddAria, { name: member.name })}
                                disabled={participantBusy !== null}
                                onClick={() => void addCalendarParticipant(member.id)}
                                className="h-7 shrink-0 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 text-[11px] font-extrabold whitespace-nowrap text-emerald-700 transition hover:border-emerald-400 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                {busy ? m.common.processing : cb.participantAdd}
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
              <p
                data-testid="calendar-participants-empty"
                className="rounded-xl border border-dashed border-sky-100 bg-sky-50/40 px-3 py-5 text-center text-[12px] text-slate-500"
              >
                {cb.participantsEmpty}
              </p>
            ) : (
              <ul className="max-h-[320px] space-y-1.5 overflow-y-auto" data-testid="calendar-participants-list">
                {participantRoster.map((row) => {
                  const role = roleBadgeLabel(row.crewRole ?? "", cb);
                  const confirming = canManage && participantConfirmId === row.id;
                  const busy = participantBusy === row.id;
                  return (
                    <li
                      key={row.id}
                      data-testid={`calendar-participant-row-${row.id}`}
                      data-attended={row.attended ? "true" : "false"}
                      data-signed-up={row.signedUp ? "true" : "false"}
                      className={`rounded-xl border px-3 py-2 ${
                        row.attended ? "border-emerald-200 bg-emerald-50/60" : "border-sky-100 bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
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
                          {row.attended ? (
                            <span
                              data-testid={`calendar-participant-attended-${row.id}`}
                              className="shrink-0 rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10.5px] font-extrabold whitespace-nowrap text-emerald-700"
                            >
                              {cb.participantAttendedBadge}
                            </span>
                          ) : null}
                          {canManage ? (
                            <button
                              type="button"
                              data-testid={`calendar-participant-remove-${row.id}`}
                              aria-label={formatMessage(cb.participantRemoveAria, { name: row.name })}
                              disabled={participantBusy !== null}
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
                          data-testid={`calendar-participant-remove-confirm-${row.id}`}
                          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2"
                        >
                          <span className="text-[11.5px] font-extrabold text-rose-700">{cb.participantRemoveConfirm}</span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              data-testid={`calendar-participant-remove-yes-${row.id}`}
                              disabled={participantBusy !== null}
                              onClick={() => void removeCalendarParticipant(row.id)}
                              className="h-7 rounded-lg border border-rose-600 bg-rose-600 px-3 text-[11.5px] font-extrabold text-white transition hover:bg-rose-700 disabled:opacity-50"
                            >
                              {busy ? m.common.processing : cb.participantRemoveYes}
                            </button>
                            <button
                              type="button"
                              data-testid={`calendar-participant-remove-no-${row.id}`}
                              disabled={participantBusy !== null}
                              onClick={() => setParticipantConfirmId(null)}
                              className="h-7 rounded-lg border border-slate-200 bg-white px-3 text-[11.5px] font-extrabold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
                            >
                              {cb.participantRemoveNo}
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
              <p role="alert" data-testid="calendar-participant-error" className="text-[11.5px] font-bold text-rose-600">
                {participantError}
              </p>
            ) : null}
            <div className="flex justify-end pt-1">
              <button
                type="button"
                data-testid="calendar-participants-close"
                onClick={() => setParticipantTarget(null)}
                className="btn-ghost !px-3.5 !py-2 !text-[12.5px]"
              >
                {cb.close}
              </button>
            </div>
          </div>
        ) : null}
      </CrewModal>

      {/* 정기런 인플레이스 편집 — 주간 훈련표로 이동하지 않고 이 자리에서 수정·저장·확인
           · 불러오는 동안/실패하면 안내 모달 · 다 불러오면 주간 훈련표의 '이번 주만 수정' 편집 창을 그대로 연다 */}
      {regularEditRun ? (
        regularBundle ? (
          <RegularRunSettingsModal
            request={{ mode: "week", dateKey: regularEditRun.dateKey }}
            crewId={crewId}
            weekStart={regularBundle.weekStart}
            schedule={regularBundle.regularRun}
            day={regularBundle.days.find((d) => d.schedule_date === regularEditRun.dateKey) ?? null}
            places={regularBundle.library.places}
            presets={regularBundle.library.presets}
            onClose={closeRegularEdit}
            onApplied={applyRegularEdit}
            onBundle={applyRegularEdit}
            onToast={(text) => showToast(text)}
          />
        ) : (
          <CrewModal
            open
            onOpenChange={(open) => {
              if (!open && !regularEditLoading) closeRegularEdit();
            }}
            title={cb.regularEditTitle}
            description={regularEditRun.summary || cb.regularRun}
            maxWidthClass="max-w-md"
          >
            <div className="space-y-3" data-testid="calendar-regular-edit-loading">
              {regularEditError ? (
                <>
                  <p
                    role="alert"
                    data-testid="calendar-regular-edit-error"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[12px] font-bold text-rose-600"
                  >
                    {regularEditError}
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={regularEditLoading}
                      onClick={closeRegularEdit}
                      className="btn-ghost !px-3.5 !py-2 !text-[12.5px]"
                    >
                      {cb.close}
                    </button>
                    <button
                      type="button"
                      data-testid="calendar-regular-edit-retry"
                      disabled={regularEditLoading}
                      onClick={() => void openRegularEdit(regularEditRun)}
                      className="btn-primary !px-4 !py-2 !text-[12.5px]"
                    >
                      {cb.retry}
                    </button>
                  </div>
                </>
              ) : (
                <p className="py-6 text-center text-[12.5px] font-bold text-slate-500">{cb.regularEditLoading}</p>
              )}
            </div>
          </CrewModal>
        )
      ) : null}

      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4" role="status" aria-live="polite">
          <div
            data-testid="calendar-toast"
            className="toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-emerald-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold break-keep text-balance text-emerald-700 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
          >
            {toast}
          </div>
        </div>
      ) : null}
    </div>
  );
}
