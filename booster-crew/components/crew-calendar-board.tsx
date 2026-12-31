"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { ConfirmDeleteModal } from "@/components/confirm-delete-modal";
import { CrewModal } from "@/components/crew-modal";
import { MemberAvatar } from "@/components/member-avatar";
import { ShareLinkButton } from "@/components/share-link-button";
import {
  buildAttendanceChecklist,
  type CalendarParticipationState,
} from "@/lib/crew-attendance-sync";
import { buildCalendarShareUrl, clientShareOrigin } from "@/lib/share-links";
import {
  CALENDAR_WEEKDAY_LABELS,
  CREW_EVENT_LOCATION_MAX,
  CREW_EVENT_MEMO_MAX,
  CREW_EVENT_RECURRENCES,
  CREW_EVENT_TIME_REGEX,
  CREW_EVENT_TITLE_MAX,
  CREW_EVENT_TYPES,
  buildCalendarCells,
  crewEventRecurrenceLabel,
  crewEventTypeMeta,
  monthTitle,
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
import { formatShortDate, isDateKey, weekdayOfDateKey } from "@/lib/kst";
import { getMondayKeyForDateKey } from "@/lib/training-shared";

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

function dateHeading(dateKey: string): string {
  const [, m, d] = dateKey.split("-").map(Number);
  const wd = CALENDAR_WEEKDAY_LABELS[weekdayOfDateKey(dateKey)] ?? "";
  return `${m}월 ${d}일 (${wd})`;
}

function emptyForm(dateKey: string): EventForm {
  return {
    id: null,
    title: "",
    eventType: "정모",
    eventDate: dateKey,
    startTime: "",
    location: "",
    memo: "",
    pinnedDday: false,
    isRegularRun: false,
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

function roleBadgeLabel(role: string): string | null {
  if (role === "owner") return "크루장";
  if (role === "manager") return "운영진";
  return null;
}

type AttendanceManageTarget = {
  kind: "regular" | "event";
  /** regular = 훈련표 정기런 행 id, event = 크루 일정(crew_events) id */
  id: string;
  dateKey: string;
  title: string;
};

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
  initialShareRsvpEnabled = true,
  canManageShare,
  publicToken,
  initialSelectedDate = null,
  initialFocusEventId = null,
}: {
  initialMonth: CrewCalendarMonth;
  initialDdaySetting: CrewDdaySetting;
  initialDday: CrewDday | null;
  /** 이미 만들어진 캘린더 공유 토큰(있으면 재사용 — 링크를 다시 만들지 않는다) */
  initialShareToken?: string | null;
  /** 공개 캘린더 비로그인 참여 체크 받기 상태(기본 true) */
  initialShareRsvpEnabled?: boolean;
  /** 공유 끄기 버튼 표시 여부(크루장·운영진·플랫폼 관리자) */
  canManageShare?: boolean;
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
  const canDisableShare = canManageShare ?? canManage;

  const [month, setMonth] = useState<CrewCalendarMonth>(initialMonth);
  const [ddaySetting, setDdaySetting] = useState<CrewDdaySetting>(initialDdaySetting);
  const [dday, setDday] = useState<CrewDday | null>(initialDday);
  const [shareToken, setShareToken] = useState<string | null>(initialShareToken);
  const [shareRsvpEnabled, setShareRsvpEnabled] = useState(initialShareRsvpEnabled);
  const [shareBusy, setShareBusy] = useState(false);
  const [rsvpToggleBusy, setRsvpToggleBusy] = useState(false);
  const [rsvpDeleting, setRsvpDeleting] = useState<string | null>(null);
  const [joinBusy, setJoinBusy] = useState<string | null>(null);
  const [attendanceTarget, setAttendanceTarget] = useState<AttendanceManageTarget | null>(null);
  const [attendanceBusy, setAttendanceBusy] = useState<string | null>(null);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);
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
    async (targetMonthKey: string, opts?: { keepSelection?: boolean }) => {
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
          throw new Error(data?.error || "캘린더를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
        }
        const nextMonth = data.month;
        setMonth(nextMonth);
        if (data.ddaySetting) setDdaySetting(data.ddaySetting);
        if (data.dday !== undefined) setDday(data.dday ?? null);
        setSelectedDate((prev) => {
          if (opts?.keepSelection && prev.startsWith(targetMonthKey)) return prev;
          if (nextMonth.todayKey.startsWith(targetMonthKey)) return nextMonth.todayKey;
          if (prev.startsWith(targetMonthKey)) return prev;
          return `${targetMonthKey}-01`;
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "캘린더를 불러오지 못했어요.");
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
        if (dx < 0) goMonth(1);
        else goMonth(-1);
      }
    };
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  }

  const cells = useMemo(() => buildCalendarCells(month.monthKey, month.todayKey), [month.monthKey, month.todayKey]);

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
        throw new Error(data?.error || "D-Day 설정을 저장하지 못했어요.");
      }
      if (data.ddaySetting) setDdaySetting(data.ddaySetting);
      setDday(data.dday ?? null);
      showToast(okText);
      await loadMonth(month.monthKey, { keepSelection: true });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "D-Day 설정을 저장하지 못했어요.");
    } finally {
      setPinBusy(null);
    }
  }

  function pinEventAsDday(ev: CrewCalendarEventItem) {
    if (isEventDdayTarget(ev.id)) {
      void saveDday({ sourceType: "auto", enabled: true }, "크루 카드 D-Day 고정을 해제하고 자동으로 바꿨어요.", `dday-${ev.id}`);
      return;
    }
    void saveDday(
      { sourceType: "event", eventId: ev.id, label: ev.title, targetDate: ev.dateKey, enabled: true },
      "크루 카드 D-Day로 고정했어요.",
      `dday-${ev.id}`,
    );
  }

  function pinRaceAsDday(race: CrewCalendarRaceItem) {
    if (isRaceDdayTarget(race.id)) {
      void saveDday({ sourceType: "auto", enabled: true }, "크루 카드 D-Day 고정을 해제하고 자동으로 바꿨어요.", `dday-${race.id}`);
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
      recurrence: ev.recurrence,
      recurrenceUntil: ev.recurrenceUntil ?? "",
    });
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
        if (!ev.isRegularRun) return ev;
        const isTarget = Boolean(input.eventId && ev.id === input.eventId && ev.dateKey === input.dateKey);
        const sameDayRow = input.dayId != null && ev.participation?.dayId === input.dayId;
        const sameDateNoRow =
          ev.dateKey === input.dateKey && input.eventId != null && (ev.participation?.dayId ?? null) === null;
        if (!isTarget && !sameDayRow && !sameDateNoRow) return ev;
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
      if (!res.ok || !data || data.ok !== true) throw new Error(data?.error || "참여 신청을 처리하지 못했어요.");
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
      showToast(
        signedUp
          ? "🏃 정기런 참여 완료 · 이 날짜 출석으로 자동 인정돼요!"
          : "정기런 참여를 취소했어요 · 출석 인정도 함께 빠집니다.",
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "참여 신청을 처리하지 못했어요.");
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
      if (!res.ok || !data || data.ok !== true) throw new Error(data?.error || "참여 신청을 처리하지 못했어요.");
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
      showToast(
        signedUp
          ? "🏃 정기런 참여 완료 · 이 날짜 출석으로 자동 인정돼요!"
          : "정기런 참여를 취소했어요 · 출석 인정도 함께 빠집니다.",
      );
      // 그 날짜 훈련표 정기런 행이 새로 만들어졌을 수 있어 달력(참여·출석 상태)을 최신으로 다시 불러온다
      await loadMonth(month.monthKey, { keepSelection: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "참여 신청을 처리하지 못했어요.");
    } finally {
      setJoinBusy(null);
    }
  }

  /* ── 출석 관리 체크리스트 (크루장·운영진) — 못 누르고 온 크루원 출석 추가 · 안 온 크루원 출석 제외 ── */
  const attendanceParticipation =
    attendanceTarget == null
      ? null
      : attendanceTarget.kind === "regular"
        ? month.regularRuns.find((r) => r.id === attendanceTarget.id)?.participation ?? null
        : month.events.find((e) => e.id === attendanceTarget.id && e.dateKey === attendanceTarget.dateKey)?.participation ?? null;
  const attendanceChecklist = attendanceTarget
    ? buildAttendanceChecklist({
        members: month.members ?? [],
        signedUpMemberIds: attendanceParticipation?.signedUpMemberIds ?? [],
        attendedMemberIds: attendanceParticipation?.attendedMemberIds ?? [],
      })
    : [];
  const attendanceMemberCount = (month.members ?? []).length;

  async function toggleCalendarAttendance(memberId: string) {
    const target = attendanceTarget;
    if (!target || attendanceBusy) return;
    setAttendanceBusy(memberId);
    setAttendanceError(null);
    try {
      // 매주 정기런 가상 전개 날(projected)은 훈련표 행이 없다 — 날짜(date)로 출석 관리하면 서버가 그 날짜 정기런 행을 만든다
      const projectedRegular =
        target.kind === "regular" &&
        (target.id.startsWith("recurring:") ||
          month.regularRuns.find((r) => r.id === target.id)?.projected === true);
      const payload = projectedRegular
        ? { crewId, action: "toggle-date-attendance", date: target.dateKey, memberId }
        : target.kind === "regular"
          ? { crewId, action: "toggle-attendance", dayId: target.id, memberId }
          : { crewId, action: "toggle-event-attendance", eventId: target.id, occurrenceDate: target.dateKey, memberId };
      const res = await fetch("/api/crew/training", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        attended?: boolean;
        attendedMemberIds?: string[];
        dayId?: string;
      } | null;
      if (!res.ok || !data || data.ok !== true) throw new Error(data?.error || "출석을 처리하지 못했어요.");
      if (projectedRegular) {
        // 새로 만들어진 실제 정기런 행으로 대상 id 를 바꾸고 달력을 다시 불러온다
        if (data.dayId) {
          const newDayId = data.dayId;
          setAttendanceTarget((prev) => (prev ? { ...prev, id: newDayId } : prev));
        }
        await loadMonth(month.monthKey, { keepSelection: true });
      } else {
        applyParticipationState({
          dayId: data.dayId ?? (target.kind === "regular" ? target.id : null),
          dateKey: target.dateKey,
          eventId: target.kind === "event" ? target.id : null,
          attendedMemberIds: data.attendedMemberIds ?? [],
        });
      }
      showToast(data.attended ? "✅ 출석을 추가했어요." : "출석에서 제외했어요.");
    } catch (err) {
      setAttendanceError(err instanceof Error ? err.message : "출석을 처리하지 못했어요.");
    } finally {
      setAttendanceBusy(null);
    }
  }

  async function disableShare() {
    if (shareBusy || isPublicView) return;
    setShareBusy(true);
    try {
      const res = await fetch("/api/crew/calendar-share", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data || data.ok !== true) {
        throw new Error(data?.error || "캘린더 공유를 끄지 못했어요.");
      }
      setShareToken(null);
      showToast("캘린더 공유를 껐어요 · 이전에 복사한 링크는 열리지 않아요.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "캘린더 공유를 끄지 못했어요.");
    } finally {
      setShareBusy(false);
    }
  }

  /* ── 공개 캘린더 비로그인 참여 체크 받기 켜기/끄기 (크루장·운영진) ── */
  async function toggleShareRsvp() {
    if (rsvpToggleBusy || isPublicView || !shareToken) return;
    const next = !shareRsvpEnabled;
    setRsvpToggleBusy(true);
    try {
      const res = await fetch("/api/crew/calendar-share", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, rsvpEnabled: next }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data || data.ok !== true) {
        throw new Error(data?.error || "참여 체크 설정을 저장하지 못했어요.");
      }
      setShareRsvpEnabled(next);
      showToast(
        next
          ? "공개 캘린더에서 이름만으로 참여 체크를 받아요."
          : "공개 캘린더 참여 체크를 껐어요 · 캘린더 일정은 그대로 보여요.",
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "참여 체크 설정을 저장하지 못했어요.");
    } finally {
      setRsvpToggleBusy(false);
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
        throw new Error(data?.error || "참여 체크를 삭제하지 못했어요.");
      }
      showToast("참여 체크를 삭제했어요.");
      await loadMonth(month.monthKey, { keepSelection: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "참여 체크를 삭제하지 못했어요.");
    } finally {
      setRsvpDeleting(null);
    }
  }

  async function submitForm() {
    if (!form || saving) return;
    const title = form.title.trim();
    if (!title) {
      setFormError("일정 제목을 입력해 주세요.");
      return;
    }
    if (title.length > CREW_EVENT_TITLE_MAX) {
      setFormError(`제목은 ${CREW_EVENT_TITLE_MAX}자 이내로 입력해 주세요.`);
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.eventDate)) {
      setFormError("날짜를 선택해 주세요.");
      return;
    }
    const startTime = form.startTime.trim();
    if (startTime && !CREW_EVENT_TIME_REGEX.test(startTime)) {
      setFormError("시간은 HH:MM 형식으로 입력해 주세요.");
      return;
    }
    const recurrenceUntil = form.recurrence === "none" ? "" : form.recurrenceUntil.trim();
    if (recurrenceUntil) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(recurrenceUntil)) {
        setFormError("반복 종료일을 올바르게 선택해 주세요.");
        return;
      }
      if (recurrenceUntil < form.eventDate) {
        setFormError("반복 종료일은 시작일과 같거나 이후여야 합니다.");
        return;
      }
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
          recurrence: form.recurrence,
          recurrenceUntil,
        }),
      });
      const data = (await res.json().catch(() => null)) as (LoadResponse & { event?: CrewCalendarEventItem }) | null;
      if (!res.ok || !data || data.ok !== true) {
        throw new Error(data?.error || "일정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
      }
      const savedDate = data.event?.dateKey ?? form.eventDate;
      const wasEdit = Boolean(form.id);
      setForm(null);
      showToast(
        wasEdit
          ? form.recurrence !== "none"
            ? "반복 일정을 수정했어요 · 반복 전체에 적용됐어요."
            : "일정을 수정했어요."
          : form.recurrence !== "none"
            ? `${crewEventRecurrenceLabel(form.recurrence)} 반복 일정을 추가했어요.`
            : "일정을 추가했어요.",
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
      setFormError(err instanceof Error ? err.message : "일정을 저장하지 못했어요.");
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
        throw new Error(data?.error || "일정을 삭제하지 못했어요.");
      }
      setDeleting(null);
      showToast(deleting.recurrence !== "none" ? "반복 일정을 삭제했어요 · 반복 전체가 삭제됐어요." : "일정을 삭제했어요.");
      await loadMonth(month.monthKey, { keepSelection: true });
      router.refresh();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "일정을 삭제하지 못했어요.");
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
          🙋 공개 캘린더 참여 체크 <span className="tabular-nums">{rsvps.length}</span>명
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
                  aria-label={`${entry.nickname} 참여 체크 삭제`}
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

  /** 정기런 참여 줄 — 크루원 캘린더에서만: 참여/참여 취소 버튼 · 링크 복사 · 운영진 출석 관리 */
  function renderRegularParticipationRow({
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
    return (
      <div
        className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-emerald-100/70 pt-2.5"
        data-testid={`${testIdBase}-participation-${id}`}
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-extrabold">
          <span
            data-testid={`${testIdBase}-signup-count-${id}`}
            className={p.signupCount > 0 ? "text-blue-700" : "text-slate-400"}
          >
            👥 참여 {p.signupCount}명
          </span>
          <span
            data-testid={`${testIdBase}-attended-count-${id}`}
            className={p.attendedCount > 0 ? "text-emerald-700" : "text-slate-400"}
          >
            ✅ 출석 {p.attendedCount}명
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid={`${testIdBase}-join-${id}`}
            data-signed-up={signedUp ? "true" : "false"}
            aria-pressed={signedUp}
            disabled={joinBusy !== null}
            onClick={() => {
              if (kind === "regular") {
                const run = month.regularRuns.find((r) => r.id === id);
                if (run) void toggleRegularSignup(run);
              } else {
                const ev = month.events.find((e) => e.id === id && e.dateKey === dateKey);
                if (ev) void toggleEventSignup(ev);
              }
            }}
            className={`inline-flex h-8 shrink-0 items-center justify-center rounded-lg border px-2.5 text-[11.5px] font-extrabold whitespace-nowrap transition active:scale-95 disabled:opacity-50 ${
              signedUp
                ? "border-blue-500 bg-blue-600 text-white hover:bg-blue-700"
                : "border-emerald-300 bg-emerald-50 text-emerald-700 hover:border-emerald-400 hover:bg-emerald-100"
            }`}
          >
            {joinBusy === busyKey ? "처리 중…" : signedUp ? "참여 취소" : "🏃 정기런 참여"}
          </button>
          <ShareLinkButton
            testId={`${testIdBase}-share-${id}`}
            url={calendarDeepUrl(shareToken, { date: dateKey, eventId: kind === "event" ? id : null })}
            beforeUrl={() => deepUrlWithToken({ date: dateKey, eventId: kind === "event" ? id : null })}
            label="🔗 링크"
            className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-sky-200 bg-white px-2.5 text-[11.5px] font-bold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
            title="이 정기런 링크 복사 — 카톡에 붙여 넣으면 바로 이 날짜로 열려요"
          />
          {canManage ? (
            <button
              type="button"
              data-testid={`${testIdBase}-attendance-manage-${id}`}
              onClick={() => {
                setAttendanceError(null);
                setAttendanceTarget({ kind, id, dateKey, title });
              }}
              className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-white px-2.5 text-[11.5px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
            >
              👥 출석 관리
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="crew-calendar-page" data-month={month.monthKey}>
      {/* 캘린더 헤더 — 월 이동 · 오늘 · 일정 추가 */}
      <section className="panel relative overflow-hidden p-4 sm:p-5">
        <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-blue-100/70 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[17px] font-extrabold tracking-tight text-slate-900 sm:text-[19px]">📅 크루 캘린더</h2>
            <p className="mt-1 text-[11.5px] text-slate-500">
              {isPublicView
                ? `${month.crewName ?? "크루"} 일정과 정기런을 한 달력에서 확인하세요`
                : "크루 일정 · 크루원 대회 참가 · 정기런을 한 달력에서 확인하세요"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-testid="calendar-prev"
                aria-label="이전 달"
                onClick={() => goMonth(-1)}
                disabled={loading}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-white text-slate-600 transition hover:border-blue-300 hover:text-blue-700 disabled:opacity-50"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M15 18l-6-6 6-6" />
                </svg>
              </button>
              <span
                data-testid="calendar-month-label"
                className="inline-flex h-9 min-w-[100px] shrink-0 items-center justify-center rounded-xl border border-sky-100 bg-sky-50 px-2 text-[12.5px] font-extrabold whitespace-nowrap tabular-nums text-slate-800"
              >
                {monthTitle(month.monthKey)}
              </span>
              <button
                type="button"
                data-testid="calendar-next"
                aria-label="다음 달"
                onClick={() => goMonth(1)}
                disabled={loading}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-white text-slate-600 transition hover:border-blue-300 hover:text-blue-700 disabled:opacity-50"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
            </div>
            <button
              type="button"
              data-testid="calendar-today"
              onClick={goToday}
              disabled={loading || month.monthKey === todayKey.slice(0, 7)}
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-white px-2.5 text-[12px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-45"
            >
              오늘
            </button>
            {!isPublicView ? (
              <>
                <ShareLinkButton
                  testId="calendar-share-copy"
                  url={calendarDeepUrl(shareToken, {})}
                  beforeUrl={() => deepUrlWithToken({})}
                  label="🔗 링크 복사"
                  title="이 달·선택한 날짜의 캘린더 링크 복사 — 로그인 없이 볼 수 있어요"
                  className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 px-2.5 text-[12px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-100 disabled:opacity-50"
                />
                {shareToken && canDisableShare ? (
                  <>
                    <button
                      type="button"
                      data-testid="calendar-rsvp-toggle"
                      aria-pressed={shareRsvpEnabled}
                      disabled={rsvpToggleBusy}
                      onClick={() => void toggleShareRsvp()}
                      title="공개 캘린더에서 로그인 없이 이름만으로 참여 체크를 받을지 설정"
                      className={`inline-flex h-9 shrink-0 items-center justify-center rounded-xl border px-2.5 text-[11.5px] font-bold whitespace-nowrap transition disabled:opacity-50 ${
                        shareRsvpEnabled
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-300"
                          : "border-slate-200 bg-white text-slate-500 hover:border-sky-300 hover:text-blue-700"
                      }`}
                    >
                      🙋 참여 체크 {shareRsvpEnabled ? "받는 중" : "꺼짐"}
                    </button>
                    <button
                      type="button"
                      data-testid="calendar-share-disable"
                      disabled={shareBusy}
                      onClick={() => void disableShare()}
                      title="공개 공유 끄기 — 이전에 복사한 링크가 열리지 않습니다"
                      className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-2.5 text-[11.5px] font-bold whitespace-nowrap text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                    >
                      공유 끄기
                    </button>
                  </>
                ) : null}
              </>
            ) : null}
            {canManage ? (
              <button
                type="button"
                data-testid="calendar-add-open"
                onClick={() => openAdd()}
                className="btn-primary !h-9 shrink-0 !px-3 !py-0 !text-[12px] whitespace-nowrap"
              >
                + 일정 추가
              </button>
            ) : null}
          </div>
        </div>

        {/* 범례 — 크루 일정 · 대회 참가 · 정기런 */}
        <div className="relative mt-3 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[11px] font-bold text-slate-500" data-testid="calendar-legend">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-blue-600" aria-hidden />
            크루 일정
          </span>
          {!isPublicView ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
              대회 참가
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
            정기런
          </span>
          <span className="ml-auto text-[10.5px] font-semibold text-slate-400">← → 좌우로 밀어 달 이동</span>
        </div>

        {/* 월간 달력 그리드 — 좌우 스와이프 */}
        <div
          ref={gridRef}
          data-testid="calendar-grid"
          onPointerDown={handleGridPointerDown}
          style={{ touchAction: "pan-y" }}
          className={`relative mt-3 select-none transition-opacity ${loading ? "opacity-60" : "opacity-100"}`}
        >
          <div className="grid grid-cols-7 gap-1 text-center text-[10.5px] font-extrabold sm:gap-1.5 sm:text-[11.5px]">
            {CALENDAR_WEEKDAY_LABELS.map((label, i) => (
              <div
                key={label}
                className={`py-1 ${i === 0 ? "text-rose-400" : i === 6 ? "text-blue-400" : "text-slate-400"}`}
              >
                {label}
              </div>
            ))}
          </div>
          <div className="mt-0.5 grid grid-cols-7 gap-1 sm:gap-1.5">
            {cells.map((cell) => {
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
                  aria-label={`${cell.dateKey}${hasAny ? ` · 일정 ${dayEvents.length + dayRaces.length + dayRegular.length}개` : ""}`}
                  aria-pressed={isSelected}
                  onClick={() => {
                    if (suppressClickRef.current) return;
                    setSelectedDate(cell.dateKey);
                  }}
                  className={`relative flex h-[54px] flex-col items-center justify-start rounded-xl border pt-1.5 pb-1 transition-colors sm:h-[68px] sm:rounded-2xl sm:pt-2 ${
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
                      className="mt-1 flex flex-wrap items-center justify-center gap-[3px]"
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

        {error ? (
          <p role="alert" data-testid="calendar-error" className="relative mt-2 text-[11.5px] font-bold text-rose-600">
            {error}
          </p>
        ) : null}
      </section>

      {/* 선택 날짜 — 그날의 일정 & 참가 크루원 */}
      <section className="panel p-4 sm:p-5" data-testid="calendar-day-panel" data-selected-date={selectedDate}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-extrabold text-slate-900" data-testid="calendar-day-title">
              {dateHeading(selectedDate)}
              {selectedDate === todayKey ? (
                <span className="ml-2 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-extrabold text-white align-middle">오늘</span>
              ) : null}
            </h3>
            <p className="mt-0.5 text-[11.5px] text-slate-500" data-testid="calendar-day-count">
              {selectedCount > 0 ? `일정 ${selectedCount}개` : "등록된 일정이 없어요"}
            </p>
          </div>
          {canManage ? (
            <button
              type="button"
              data-testid="calendar-day-add"
              onClick={() => openAdd(selectedDate)}
              className="btn-ghost !px-3 !py-1.5 !text-[11.5px]"
            >
              + 이 날 일정 추가
            </button>
          ) : null}
        </div>

        {selectedCount === 0 ? (
          <p
            data-testid="calendar-day-empty"
            className="mt-3 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-6 text-center text-[12px] text-slate-500"
          >
            이 날은 크루 일정도, 참가 신청한 대회도, 정기런도 없어요.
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
                  <div className="flex flex-wrap items-start gap-2">
                    <span className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-extrabold ${meta.chipClass}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} aria-hidden />
                      {meta.label}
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
                            🏃 정기런
                          </span>
                        ) : null}
                        {recurring ? (
                          <span
                            data-testid={`calendar-event-recurrence-badge-${ev.id}`}
                            title={ev.recurrenceUntil ? `${ev.recurrenceUntil}까지 반복` : "반복 종료일 없이 계속 반복"}
                            className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-extrabold text-indigo-700"
                          >
                            🔁 {crewEventRecurrenceLabel(ev.recurrence)} 반복
                            {ev.recurrenceUntil ? ` · ~${formatShortDate(ev.recurrenceUntil)}까지` : ""}
                          </span>
                        ) : null}
                        {ev.isPinnedDday || pinned ? (
                          <span
                            data-testid={`calendar-event-pinned-badge-${ev.id}`}
                            className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-extrabold text-blue-700"
                          >
                            📌 카드 D-Day 고정
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] font-semibold text-slate-600">
                        {ev.startTime ? <span data-testid={`calendar-event-time-${ev.id}`}>🕐 {ev.startTime}</span> : null}
                        {ev.location ? <span data-testid={`calendar-event-location-${ev.id}`}>📍 {ev.location}</span> : null}
                        {ev.createdByName ? <span className="text-slate-400">등록 {ev.createdByName}</span> : null}
                      </div>
                      {ev.memo ? (
                        <p data-testid={`calendar-event-memo-${ev.id}`} className="mt-1.5 text-[12px] leading-relaxed whitespace-pre-line text-slate-600">
                          {ev.memo}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  {renderGuestRsvps(ev.guestRsvps, `calendar-event-rsvps-${ev.id}-${ev.dateKey}`)}
                  {!isPublicView && ev.isRegularRun
                    ? renderRegularParticipationRow({
                        kind: "event",
                        id: ev.id,
                        dateKey: ev.dateKey,
                        title: ev.title,
                        participation: ev.participation,
                      })
                    : null}
                  <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5 border-t border-sky-50 pt-2.5">
                    {ev.isRegularRun ? null : (
                      <ShareLinkButton
                        testId={`calendar-event-share-${ev.id}-${ev.dateKey}`}
                        url={calendarDeepUrl(isPublicView ? publicToken ?? null : shareToken, { date: ev.dateKey, eventId: ev.id })}
                        beforeUrl={() => deepUrlWithToken({ date: ev.dateKey, eventId: ev.id })}
                        label="🔗 링크"
                        className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-sky-200 bg-white px-2.5 text-[11.5px] font-bold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
                        title="이 일정 링크 복사 — 카톡에 붙여 넣으면 바로 이 일정으로 열려요"
                      />
                    )}
                    {canManage ? (
                      <>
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
                        {pinned ? "D-Day 고정 해제" : "크루 카드 D-Day로 고정"}
                      </button>
                      <button
                        type="button"
                        data-testid={`calendar-event-edit-${ev.id}`}
                        onClick={() => openEdit(ev)}
                        className="inline-flex h-8 items-center rounded-lg border border-sky-200 bg-white px-2.5 text-[11.5px] font-bold text-slate-600 transition hover:border-sky-300 hover:text-blue-700"
                      >
                        수정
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
                        삭제
                      </button>
                      </>
                    ) : null}
                  </div>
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
                      {race.source === "signup" ? "대회 참가" : "크루 대회"}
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
                            📌 카드 D-Day 고정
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
                              +{race.participants.length - 6}명
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <p className="mt-1 text-[11px] text-slate-400">아직 참가 신청한 크루원이 없어요.</p>
                      )}
                      <p className="mt-1 text-[10.5px] text-slate-400">
                        {raceParticipantsSummary(race.participants) || "대회 일정"}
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
                        {pinned ? "D-Day 고정 해제" : "크루 카드 D-Day로 고정"}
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
                <div className="flex flex-wrap items-start gap-2">
                  <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
                    정기런
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13.5px] font-extrabold text-slate-900">
                        🏃 {run.summary || "정기런"}
                      </span>
                      {run.projected ? (
                        <span
                          data-testid={`calendar-regular-recurring-${run.id}`}
                          className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-extrabold text-blue-700"
                        >
                          🔁 매주 정기런
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] font-semibold text-slate-600">
                      {run.time ? <span>🕐 {run.time}</span> : null}
                      {run.location ? <span>📍 {run.location}</span> : null}
                      {run.targetDistance ? <span>🎯 {run.targetDistance}</span> : null}
                    </div>
                    {run.memo ? (
                      <p className="mt-1 text-[11.5px] font-semibold leading-snug text-slate-500">{run.memo}</p>
                    ) : null}
                  </div>
                </div>
                {renderGuestRsvps(run.guestRsvps, `calendar-regular-rsvps-${run.id}-${run.dateKey}`)}
                {!isPublicView
                  ? renderRegularParticipationRow({
                      kind: "regular",
                      id: run.id,
                      dateKey: run.dateKey,
                      title: run.summary || "정기런",
                      participation: run.participation,
                    })
                  : null}
                {canManage && !isPublicView ? (
                  <div className="mt-2.5 flex justify-end border-t border-emerald-100/70 pt-2.5">
                    <Link
                      href={`/crews/${crewId}/training?week=${getMondayKeyForDateKey(run.dateKey)}&editDate=${run.dateKey}`}
                      data-testid={`calendar-regular-edit-${run.id}`}
                      className="inline-flex h-8 items-center rounded-lg border border-sky-200 bg-white px-2.5 text-[11.5px] font-bold text-slate-600 transition hover:border-blue-300 hover:text-blue-700"
                    >
                      ✏️ 수정
                    </Link>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {!isPublicView && (anyExplicitDday || dday) ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/50 px-3 py-2 text-[11.5px] font-bold text-slate-600" data-testid="calendar-dday-status">
            <span className="text-blue-700">크루 카드 D-Day</span>
            {dday ? (
              <span className="rounded-full border border-blue-200 bg-white px-2 py-0.5 text-blue-700" data-testid="calendar-dday-preview">
                {dday.ddayText} · {dday.label}
              </span>
            ) : (
              <span className="text-slate-500">지금은 표시할 다가오는 일정이 없어요</span>
            )}
            {canManage && anyExplicitDday ? (
              <button
                type="button"
                data-testid="calendar-dday-auto"
                disabled={pinBusy !== null}
                onClick={() => void saveDday({ sourceType: "auto", enabled: true }, "크루 카드 D-Day를 자동(가장 가까운 일정)으로 바꿨어요.", "dday-auto")}
                className="ml-auto inline-flex h-7 items-center rounded-lg border border-sky-200 bg-white px-2.5 text-[11px] font-bold text-slate-600 transition hover:border-blue-300 hover:text-blue-700 disabled:opacity-50"
              >
                자동으로 되돌리기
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
        title={form?.id ? (form.recurrence !== "none" ? "반복 일정 수정" : "일정 수정") : "크루 일정 추가"}
        description="정모·번개·훈련처럼 크루 공용 일정을 등록하면 캘린더와 크루 카드 D-Day에 반영됩니다. 반복·정기런을 체크할 수도 있어요."
        maxWidthClass="max-w-lg"
      >
        {form ? (
          <div className="space-y-3" data-testid="calendar-event-modal">
            <div>
              <label htmlFor="cal-event-title" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                제목 <span className="text-rose-500">*</span>
              </label>
              <input
                id="cal-event-title"
                data-testid="calendar-event-title-input"
                className="field"
                value={form.title}
                maxLength={CREW_EVENT_TITLE_MAX}
                placeholder="예) 창단 정모 · 주말 한강런"
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </div>
            <div>
              <div className="mb-1 text-[11.5px] font-extrabold text-slate-700">종류</div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="일정 종류">
                {CREW_EVENT_TYPES.map((t) => {
                  const active = form.eventType === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      data-testid={`calendar-event-type-${t.id}`}
                      aria-pressed={active}
                      onClick={() => setForm({ ...form, eventType: t.id })}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-extrabold transition ${
                        active ? "border-blue-500 bg-blue-600 text-white" : `${t.chipClass} hover:border-blue-300`
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-white" : t.dotClass}`} aria-hidden />
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="cal-event-date" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                  {form.recurrence !== "none" ? "시작일" : "날짜"} <span className="text-rose-500">*</span>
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
                  시간 <span className="font-bold text-slate-400">(선택)</span>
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
              <div className="mb-1 text-[11.5px] font-extrabold text-slate-700">반복</div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="반복 주기">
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
                      {r.label}
                    </button>
                  );
                })}
              </div>
              {form.recurrence !== "none" ? (
                <div className="mt-2 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3 py-2.5">
                  <label htmlFor="cal-event-until" className="mb-1 block text-[11px] font-extrabold text-slate-700">
                    반복 종료일 <span className="font-bold text-slate-400">(선택 · 비우면 계속 반복)</span>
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
                      ? "매월 같은 날에 반복됩니다(그 달에 없는 날은 말일)."
                      : form.recurrence === "biweekly"
                        ? "2주마다 같은 요일에 반복됩니다."
                        : "매주 같은 요일에 반복됩니다."}{" "}
                    {form.id ? "반복 일정은 수정·삭제가 반복 전체에 적용돼요." : "캘린더에 모든 회차가 자동으로 표시돼요."}
                  </p>
                </div>
              ) : null}
            </div>
            <div>
              <label htmlFor="cal-event-location" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                장소 <span className="font-bold text-slate-400">(선택)</span>
              </label>
              <input
                id="cal-event-location"
                data-testid="calendar-event-location-input"
                className="field"
                value={form.location}
                maxLength={CREW_EVENT_LOCATION_MAX}
                placeholder="예) 오산 세교호수공원"
                onChange={(e) => setForm({ ...form, location: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="cal-event-memo" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                메모 <span className="font-bold text-slate-400">(선택)</span>
              </label>
              <textarea
                id="cal-event-memo"
                data-testid="calendar-event-memo-input"
                className="field min-h-[70px] resize-y"
                value={form.memo}
                maxLength={CREW_EVENT_MEMO_MAX}
                placeholder="집결 장소·준비물·회비 등"
                onChange={(e) => setForm({ ...form, memo: e.target.value })}
              />
            </div>
            <label
              htmlFor="cal-event-regular"
              className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-emerald-100 bg-emerald-50/60 px-3 py-2.5"
            >
              <span>
                <span className="block text-[12px] font-extrabold text-slate-800">🏃 정기런</span>
                <span className="mt-0.5 block text-[10.5px] text-slate-500">
                  체크하면 캘린더와 공유 페이지에 이 일정이 <b className="text-emerald-700">정기런</b> 배지로 표시됩니다.
                </span>
              </span>
              <span className="relative inline-flex shrink-0">
                <input
                  id="cal-event-regular"
                  type="checkbox"
                  data-testid="calendar-event-regular-toggle"
                  className="peer sr-only"
                  checked={form.isRegularRun}
                  onChange={(e) => setForm({ ...form, isRegularRun: e.target.checked })}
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
                <span className="block text-[12px] font-extrabold text-slate-800">크루 카드 D-Day로 고정</span>
                <span className="mt-0.5 block text-[10.5px] text-slate-500">
                  켜면 크루방·홈·광장의 크루 카드에 이 일정이 D-Day 배지로 표시됩니다.
                </span>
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
                취소
              </button>
              <button
                type="button"
                data-testid="calendar-event-submit"
                disabled={saving}
                onClick={() => void submitForm()}
                className="btn-primary !px-4 !py-2 !text-[12.5px]"
              >
                {saving ? "저장 중…" : form.id ? "수정 저장" : "일정 추가"}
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
        title="일정 삭제"
        targetLabel="삭제할 일정"
        targetName={deleting?.title ?? ""}
        warning={
          deleting && deleting.recurrence !== "none"
            ? "반복 일정이라 반복 전체(모든 회차)가 삭제됩니다. 되돌릴 수 없습니다. 이 일정이 크루 카드 D-Day로 고정돼 있었다면 자동 D-Day로 바뀝니다."
            : "삭제한 일정은 되돌릴 수 없습니다. 이 일정이 크루 카드 D-Day로 고정돼 있었다면 자동 D-Day로 바뀝니다."
        }
        busy={deleteBusy}
        error={deleteError}
        testIdPrefix="calendar-event-delete"
        onConfirm={() => void confirmDelete()}
      />

      {/* 출석 관리 체크리스트 모달 — 크루장·운영진: 못 누르고 온 크루원 출석 추가 / 안 온 크루원 출석 제외 */}
      <CrewModal
        open={attendanceTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setAttendanceTarget(null);
            setAttendanceError(null);
          }
        }}
        title={attendanceTarget ? `✅ 출석 관리 · ${attendanceTarget.title}` : "✅ 출석 관리"}
        description={
          attendanceTarget
            ? `${dateHeading(attendanceTarget.dateKey)} · 참여 신청은 자동 출석 인정 — 못 누르고 온 크루원은 [출석 추가], 안 온 크루원은 [출석 제외]를 누르세요.`
            : undefined
        }
        maxWidthClass="max-w-lg"
      >
        {attendanceTarget ? (
          <div className="space-y-3" data-testid="calendar-attendance-modal">
            <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-extrabold" data-testid="calendar-attendance-summary">
              <span className="rounded-full border border-blue-100 bg-blue-50 px-2 py-0.5 text-blue-700">
                👥 참여 신청 {attendanceParticipation?.signupCount ?? 0}명
              </span>
              <span className="rounded-full border border-emerald-100 bg-emerald-50 px-2 py-0.5 text-emerald-700">
                ✅ 출석 {attendanceParticipation?.attendedCount ?? 0}명
              </span>
              <span className="rounded-full border border-sky-100 bg-sky-50 px-2 py-0.5 text-slate-600">
                크루원 {attendanceMemberCount}명
              </span>
            </div>
            {attendanceChecklist.length === 0 ? (
              <p className="rounded-xl border border-dashed border-sky-100 bg-sky-50/40 px-3 py-5 text-center text-[12px] text-slate-500">
                출석을 관리할 크루원 목록을 불러오지 못했어요.
              </p>
            ) : (
              <ul className="max-h-[340px] space-y-1.5 overflow-y-auto" data-testid="calendar-attendance-list">
                {attendanceChecklist.map((row) => {
                  const role = roleBadgeLabel(row.crewRole);
                  const busy = attendanceBusy === row.memberId;
                  return (
                    <li
                      key={row.memberId}
                      data-testid={`calendar-attendance-row-${row.memberId}`}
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
                        data-testid={`calendar-attendance-toggle-${row.memberId}`}
                        data-next-action={row.nextAction}
                        disabled={attendanceBusy !== null}
                        aria-label={row.attended ? `${row.name} 출석 제외` : `${row.name} 출석 추가`}
                        onClick={() => void toggleCalendarAttendance(row.memberId)}
                        className={`h-8 shrink-0 rounded-lg border px-2.5 text-[11.5px] font-extrabold whitespace-nowrap transition disabled:opacity-50 ${
                          row.attended
                            ? "border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                            : "border-emerald-300 bg-emerald-50 text-emerald-700 hover:border-emerald-400 hover:bg-emerald-100"
                        }`}
                      >
                        {busy ? "처리 중…" : row.attended ? "출석 제외" : "출석 추가"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {attendanceError ? (
              <p role="alert" data-testid="calendar-attendance-error" className="text-[11.5px] font-bold text-rose-600">
                {attendanceError}
              </p>
            ) : null}
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => {
                  setAttendanceTarget(null);
                  setAttendanceError(null);
                }}
                className="btn-ghost !px-3.5 !py-2 !text-[12.5px]"
              >
                닫기
              </button>
            </div>
          </div>
        ) : null}
      </CrewModal>

      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4" role="status" aria-live="polite">
          <div
            data-testid="calendar-toast"
            className="toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-emerald-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold text-emerald-700 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
          >
            {toast}
          </div>
        </div>
      ) : null}
    </div>
  );
}
