"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { CompactRsvpToggle } from "@/components/compact-rsvp-toggle";
import { CrewModal } from "@/components/crew-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import {
  CALENDAR_WEEKDAY_LABELS,
  buildCalendarCells,
  crewEventTypeMeta,
  shiftMonthKey,
  type CrewCalendarMonth,
} from "@/lib/crew-events";
import {
  AUTO_RSVP_PARAM,
  GUEST_KEY_HEADER,
  GUEST_KEY_STORAGE,
  RSVP_NICKNAME_MAX,
  RSVP_NICKNAME_STORAGE,
  parseAutoRsvpKey,
  rsvpItemKey,
  stripAutoRsvpQuery,
  validateRsvpNickname,
  withAutoRsvp,
  type PublicRsvpEntry,
  type PublicRsvpItem,
} from "@/lib/crew-rsvp";
import { entryDateHeading, entryDateLabel, entryRelativeDay, formatEntryAttendees } from "@/lib/kakao-entry";
import { formatMessage } from "@/lib/i18n/messages";
import { formatShortDate, weekdayOfDateKey } from "@/lib/kst";
import {
  isWeekRowCollapsed,
  rsvpCompactAction,
  toggleCalendarViewMode,
  viewModeAfterDrag,
  weekRowIndexForDate,
  type CalendarViewMode,
} from "@/lib/compact-ui";
import { resolveAccordionKey, sortDayEntries, toggleAccordionKey } from "@/lib/public-calendar-view";

const EN_WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

type WeekResponse = {
  ok?: boolean;
  error?: string;
  enabled?: boolean;
  from?: string;
  to?: string;
  todayKey?: string;
  items?: PublicRsvpItem[];
};

type MonthResponse = {
  ok?: boolean;
  error?: string;
  month?: CrewCalendarMonth;
};

const GUEST_KEY_RE = /^[A-Za-z0-9_-]{16,80}$/;
/** ?event= 로 받을 수 있는 id 모양 (uuid · 반복 일정 id) — URL 조립에도 같은 기준 */
const SAFE_EVENT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** 공개 캘린더(/cal/{token}) 를 연 사람의 상태 */
export type PublicCalendarViewer = {
  /** guest: 비로그인 · member: 이 크루 승인 크루원 · nonMember: 로그인했지만 이 크루 크루원은 아님 */
  mode: "guest" | "member" | "nonMember";
  /** 로그인한 회원 이름 — 참여 체크 기본 닉네임 후보 */
  memberName?: string | null;
  /** 로그인 후 크루방 캘린더로 복귀 (/login?next=...) */
  loginHref: string;
  /** 1초 가입 후 이 공개 캘린더로 복귀 (/login?tab=signup&next=...) */
  signupHref: string;
  /** 로그인한 비크루원 — 크루 소개 모달에서 가입 신청 (/lounge?tab=crews&crew=...) */
  joinHref: string;
  /** 이 공개 캘린더의 복귀 경로 (/cal/{token}?month=…&date=…&event=…) — 카카오 로그인 후 autoRsvp 로 돌아올 때 쓴다 */
  selfHref: string;
  /** 카카오 OAuth 키가 등록된 환경인지 — false 면 [카카오로 1초 참여]는 준비 중 안내만 띄운다 */
  kakaoOAuthReady?: boolean;
};

type Selection = { date: string; targetId: string | null };

function createGuestKey(): string {
  const bytes = new Uint8Array(18);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

let memoryGuestKey = "";

/** 브라우저에만 두는 임의 확인 키 — 본인이 남긴 참여 체크를 취소할 때만 쓴다 (개인정보 아님) */
function getGuestKey(): string {
  if (memoryGuestKey) return memoryGuestKey;
  try {
    const saved = window.localStorage.getItem(GUEST_KEY_STORAGE);
    if (saved && GUEST_KEY_RE.test(saved)) {
      memoryGuestKey = saved;
      return saved;
    }
    const created = createGuestKey();
    window.localStorage.setItem(GUEST_KEY_STORAGE, created);
    memoryGuestKey = created;
    return created;
  } catch {
    memoryGuestKey = createGuestKey();
    return memoryGuestKey;
  }
}

function readStoredNickname(): string | null {
  try {
    const stored = window.localStorage.getItem(RSVP_NICKNAME_STORAGE) ?? "";
    const check = validateRsvpNickname(stored);
    return check.ok ? check.value : null;
  } catch {
    return null;
  }
}

function writeStoredNickname(value: string) {
  try {
    window.localStorage.setItem(RSVP_NICKNAME_STORAGE, value);
  } catch {
    /* 저장소가 막힌 브라우저 — 이번 세션 동안만 기억한다 */
  }
}

/* ─────────────────────────── 날짜 선택 · 일정 목록 순수 helper ─────────────────────────── */

/** 그 달 데이터에서 일정·정기런이 있는 날짜 집합 */
function monthEntryDates(month: CrewCalendarMonth): Set<string> {
  const dates = new Set<string>();
  const prefix = `${month.monthKey}-`;
  for (const ev of month.events) if (ev.dateKey.startsWith(prefix)) dates.add(ev.dateKey);
  for (const run of month.regularRuns) if (run.dateKey.startsWith(prefix)) dates.add(run.dateKey);
  return dates;
}

/**
 * 그 달의 기본 선택 날짜.
 *  · 이번 달이면: 오늘에 일정이 있으면 오늘, 없으면 오늘 이후 가장 가까운 일정 날짜(없으면 오늘)
 *  · 다른 달이면: 그 달 첫 일정 날짜, 일정이 없으면 1일
 */
function pickDateForMonth(month: CrewCalendarMonth, weekItems: PublicRsvpItem[], todayKey: string): string {
  const dates = monthEntryDates(month);
  for (const it of weekItems) if (it.occurrenceDate.startsWith(`${month.monthKey}-`)) dates.add(it.occurrenceDate);
  if (month.monthKey === todayKey.slice(0, 7)) {
    if (dates.has(todayKey)) return todayKey;
    const upcoming = [...dates].filter((d) => d > todayKey).sort()[0];
    return upcoming ?? todayKey;
  }
  return [...dates].sort()[0] ?? `${month.monthKey}-01`;
}

/** 이번 주 밖(또는 참여 체크가 꺼진 달)의 날짜 — 월간 데이터에서 읽기 전용 일정 항목을 만든다 */
function readOnlyDayEntries(month: CrewCalendarMonth, dateKey: string): PublicRsvpItem[] {
  const out: PublicRsvpItem[] = [];
  for (const ev of month.events) {
    if (ev.dateKey !== dateKey) continue;
    out.push({
      key: rsvpItemKey("event", ev.id, dateKey),
      targetType: "event",
      targetId: ev.id,
      occurrenceDate: dateKey,
      title: ev.title,
      eventType: ev.eventType,
      startTime: ev.startTime,
      location: ev.location,
      distance: null,
      pace: null,
      isRegularRun: ev.isRegularRun,
      count: 0,
      rsvps: [],
    });
  }
  for (const run of month.regularRuns) {
    if (run.dateKey !== dateKey) continue;
    out.push({
      key: rsvpItemKey("regular", run.id, dateKey),
      targetType: "regular",
      targetId: run.id,
      occurrenceDate: dateKey,
      title: run.summary || "정기런",
      eventType: null,
      startTime: run.time,
      location: run.location,
      distance: run.targetDistance ?? null,
      pace: run.pace ?? null,
      isRegularRun: true,
      count: 0,
      rsvps: [],
    });
  }
  return sortDayEntries(out);
}

/** 달력 셀 점 — 그 날 일정(종류별)·정기런 점 클래스 (셀당 최대 3개) */
function buildDotsByDate(month: CrewCalendarMonth): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const push = (dateKey: string, cls: string) => {
    if (!dateKey.startsWith(`${month.monthKey}-`)) return;
    const list = map.get(dateKey) ?? [];
    if (list.length < 3) list.push(cls);
    map.set(dateKey, list);
  };
  for (const ev of month.events) {
    push(ev.dateKey, ev.isRegularRun ? "bg-emerald-500" : crewEventTypeMeta(ev.eventType).dotClass);
  }
  for (const run of month.regularRuns) push(run.dateKey, "bg-emerald-500");
  return map;
}

/** 오늘 이후 가장 가까운 다음 정기런(없으면 다음 일정) — 빈 날짜에서 바로 점프할 대상 */
function findNextRun(
  weekItems: PublicRsvpItem[],
  month: CrewCalendarMonth,
  todayKey: string,
): { date: string; targetId: string } | null {
  const cands = new Map<string, { date: string; targetId: string; time: string; regular: boolean }>();
  const add = (date: string, targetId: string, time: string | null, regular: boolean) => {
    if (date < todayKey) return;
    const key = `${date}|${targetId}`;
    const prev = cands.get(key);
    if (!prev || (regular && !prev.regular)) cands.set(key, { date, targetId, time: time ?? "99:99", regular });
  };
  for (const it of weekItems) add(it.occurrenceDate, it.targetId, it.startTime, it.isRegularRun);
  for (const run of month.regularRuns) add(run.dateKey, run.id, run.time, true);
  for (const ev of month.events) add(ev.dateKey, ev.id, ev.startTime, ev.isRegularRun);
  const all = [...cands.values()];
  const regulars = all.filter((c) => c.regular);
  const pool = regulars.length ? regulars : all;
  pool.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  return pool[0] ? { date: pool[0].date, targetId: pool[0].targetId } : null;
}

/**
 * 첫 선택 날짜·일정 — ① URL ?event= 가 있으면 그 일정(오늘 이후 가장 가까운 회차, ?date= 와 겹치면 그 날)
 * ② URL ?date= ③ 오늘(일정이 없으면 오늘 이후 가장 가까운 일정 날짜)
 */
function pickInitialSelection(input: {
  month: CrewCalendarMonth;
  weekItems: PublicRsvpItem[];
  todayKey: string;
  preferredDate: string | null;
  focusTargetId: string | null;
}): Selection {
  const { month, weekItems, todayKey, preferredDate, focusTargetId } = input;
  const preferred = preferredDate && preferredDate.slice(0, 7) === month.monthKey ? preferredDate : null;
  if (focusTargetId) {
    const dates = new Set<string>();
    for (const ev of month.events) if (ev.id === focusTargetId) dates.add(ev.dateKey);
    for (const run of month.regularRuns) if (run.id === focusTargetId) dates.add(run.dateKey);
    for (const it of weekItems) if (it.targetId === focusTargetId) dates.add(it.occurrenceDate);
    const uniq = [...dates].filter((d) => d.startsWith(`${month.monthKey}-`)).sort();
    if (uniq.length) {
      if (preferred && uniq.includes(preferred)) return { date: preferred, targetId: focusTargetId };
      const upcoming = uniq.find((d) => d >= todayKey) ?? uniq[0];
      return { date: upcoming, targetId: focusTargetId };
    }
  }
  return { date: preferred ?? pickDateForMonth(month, weekItems, todayKey), targetId: null };
}

/** 카카오 로그인 후 돌아올 복귀 경로 — 지금 선택한 날짜·일정을 그대로 열고 autoRsvp 로 참석 체크까지 자동 완료 */
function buildKakaoReturnPath(selfHref: string, entry: PublicRsvpItem): string | null {
  const q = selfHref.indexOf("?");
  const pathname = q >= 0 ? selfHref.slice(0, q) : selfHref;
  const params = new URLSearchParams(q >= 0 ? selfHref.slice(q + 1) : "");
  params.set("month", entry.occurrenceDate.slice(0, 7));
  params.set("date", entry.occurrenceDate);
  if (SAFE_EVENT_ID_RE.test(entry.targetId)) params.set("event", entry.targetId);
  else params.delete("event");
  return withAutoRsvp(`${pathname}?${params.toString()}`, entry.key);
}

/**
 * 공개 캘린더(/cal/{token}) — 카톡방 링크로 1탭 진입한 첫 화면 (원스텝 캘린더 스타일)
 *
 *  1) 맨 위: 크루명 + 달력(< 2027년 1월 > 오늘) — 날짜 셀을 탭하면 즉시 선택 강조
 *      · 일정이 있는 날은 종류별 점(파랑=크루 일정 · 초록=정기런), 기본 선택은 ?date= → 오늘 → 가장 가까운 일정 날짜
 *      · 달력 아래 슬림 핸들(탭 또는 위/아래 터치 드래그)로 월간(6주 전체) ↔ 주간(선택 날짜가 속한 1주만) 고무줄 접기/펼치기
 *  2) 달력 바로 아래: 선택한 날짜의 일정 목록 — **정기런이 항상 맨 위**, 기본으로 펼쳐진 아코디언(하나만 펼침)
 *      · 1줄 요약 바 왼쪽(시간 · 제목 · 꺾쇠)을 누르면 그 일정이 펼쳐지고, 다른 일정을 누르면 앞서 열려 있던 일정은 접힌다
 *      · 오른쪽: 🙋 N명(누르면 참여자 목록 모달: 내 것은 `나 · ✕`, 운영진은 `✕` 삭제) + 작은 1탭 토글 [참여] ↔ [✓ 참여]
 *        → 참여 중이면 한 번 더 누르면 취소, 로그인(또는 닉네임 기억) 상태면 1탭 즉시 참여
 *        → 비로그인 게스트(이름 미저장)는 [참여] 탭 시 카드가 펼쳐지며 [💬 카카오로 1초 참여] + [이름만 입력하고 참석] 미니 패널
 *      · 펼친 일정 본문: 종류·D-day 배지 · 장소/거리/페이스 (명단은 모달로 분리)
 *      · 비크루원 로그인 회원: 펼친 박스 아래 [크루 가입 신청 →]
 *      · 일정이 없는 날: 안내 + [다음 정기런 보기 · 1/4(월)] 바로 점프
 *      · 이번 주(오늘~7일) 밖 일정은 현황만 보여 주고 참여 체크는 이번 주 일정에서 받는다
 *  3) 날짜·일정 선택은 주소의 ?month=&date=&event= 와 동기화된다 (카톡 공유 딥링크와 같은 모양)
 *
 *  · 레이트 리밋·중복 방지·개인정보 금지는 서버(/api/public/calendar/{token}/rsvps)에서 강제
 */
export function PublicCalendarRsvp({
  token,
  crewId,
  crewName,
  initialTodayKey,
  initialEnabled,
  initialItems,
  initialMonth,
  initialSelectedDate = null,
  initialFocusEvent = null,
  canManage,
  viewer,
  children,
}: {
  token: string;
  crewId: string;
  crewName: string;
  initialTodayKey: string;
  initialEnabled: boolean;
  initialItems: PublicRsvpItem[];
  /** 이 달의 공개 캘린더 데이터(일정·정기런) — 달력 그리드와 이번 주 밖 날짜의 읽기 전용 박스에 쓴다 */
  initialMonth: CrewCalendarMonth;
  /** 딥링크 ?date=YYYY-MM-DD */
  initialSelectedDate?: string | null;
  /** 딥링크 ?event={일정 id} */
  initialFocusEvent?: string | null;
  /** 로그인한 해당 크루 크루장·운영진·플랫폼 관리자 — 참여 체크 삭제(운영진 관리) 가능 */
  canManage: boolean;
  viewer: PublicCalendarViewer;
  /** 하단 안내 CTA (서버에서 그려 넘기는 슬롯) */
  children?: ReactNode;
}) {
  const { locale, m } = useI18n();
  const t = m.rsvp;
  const et = m.kakaoEntry;
  const pc = m.publicCal;
  const cb = m.calBoard;
  const weekdayShort = locale === "en" ? EN_WEEKDAY_LABELS : CALENDAR_WEEKDAY_LABELS;

  const [enabled, setEnabled] = useState(initialEnabled);
  const [todayKey, setTodayKey] = useState(initialTodayKey);
  const [items, setItems] = useState<PublicRsvpItem[]>(initialItems);
  const [month, setMonth] = useState<CrewCalendarMonth>(initialMonth);
  const [monthLoading, setMonthLoading] = useState(false);
  const [monthError, setMonthError] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection>(() =>
    pickInitialSelection({
      month: initialMonth,
      weekItems: initialItems,
      todayKey: initialTodayKey,
      preferredDate: initialSelectedDate,
      focusTargetId: initialFocusEvent,
    }),
  );
  /** 펼쳐진 일정 키 — null 이면 그날 첫 일정(정기런 맨 위), "__none__" 이면 전부 접힘 */
  const [openKey, setOpenKey] = useState<string | null>(null);
  /** 달력 모드 — month: 월간 6주 전체 · week: 선택한 날짜가 속한 1주만 (고무줄 핸들로 접기/펼치기) */
  const [calView, setCalView] = useState<CalendarViewMode>("month");
  /** 참여자 목록 모달을 연 일정 키 — 카드 안에 명단을 나열하지 않고 🙋 N명을 탭했을 때만 연다 */
  const [rosterEntryKey, setRosterEntryKey] = useState<string | null>(null);
  /** 달력 핸들 터치 드래그 — 시작 Y 좌표와 드래그로 모드를 바꿨는지 */
  const handleDragRef = useRef<{ startY: number } | null>(null);
  const handleDragMovedRef = useRef(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [savedNickname, setSavedNickname] = useState<string | null>(null);
  const [nicknameLoaded, setNicknameLoaded] = useState(false);
  /** 이름 입력 폼을 연 일정 키 — [이름만 입력하고 참석] · [다른 이름으로 참석] 을 누른 일정 */
  const [askNameKey, setAskNameKey] = useState<string | null>(null);
  /** 게스트가 [참여] 를 눌렀을 때 미니 패널([카카오로 1초 참여] + [이름만 입력하고 참석])을 연 일정 키 */
  const [guestPromptKey, setGuestPromptKey] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [boxInView, setBoxInView] = useState(true);
  const toastTimerRef = useRef<number | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const daySectionRef = useRef<HTMLElement | null>(null);
  /** 카카오 로그인 복귀(autoRsvp) 자동 참여 체크를 한 번만 실행하기 위한 가드 */
  const autoRsvpRef = useRef(false);
  const urlSyncedRef = useRef(false);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // 기억해 둔 닉네임(없으면 로그인 회원 이름) — 있으면 [참여] 한 탭으로 끝난다
  useEffect(() => {
    const stored = readStoredNickname();
    if (stored) {
      setSavedNickname(stored);
      setNameInput(stored);
    } else {
      const member = validateRsvpNickname(viewer.memberName ?? "");
      if (member.ok) {
        setSavedNickname(member.value);
        setNameInput(member.value);
      }
    }
    setNicknameLoaded(true);
  }, [viewer.memberName]);

  const applyWeek = useCallback((data: WeekResponse) => {
    if (typeof data.enabled === "boolean") setEnabled(data.enabled);
    if (typeof data.todayKey === "string") setTodayKey(data.todayKey);
    if (Array.isArray(data.items)) setItems(data.items);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/public/calendar/${encodeURIComponent(token)}/rsvps`, {
        credentials: "same-origin",
        cache: "no-store",
        headers: { [GUEST_KEY_HEADER]: getGuestKey() },
      });
      const data = (await res.json().catch(() => null)) as WeekResponse | null;
      if (res.ok && data && data.ok === true) applyWeek(data);
    } catch {
      /* 조용히 다음 기회에 다시 */
    }
  }, [token, applyWeek]);

  // 첫 화면에서 내가 남긴 항목(owned) 표시 + 보고 있는 동안 60초마다 명단 갱신
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  /* ── 지금 선택한 날짜의 일정(정기런 맨 위) · 펼쳐진 일정 ── */
  const weekDayItems = useMemo(
    () => sortDayEntries(items.filter((it) => it.occurrenceDate === selection.date)),
    [items, selection.date],
  );
  const fromWeek = weekDayItems.length > 0;
  const dayEntries = useMemo(
    () => (fromWeek ? weekDayItems : readOnlyDayEntries(month, selection.date)),
    [fromWeek, weekDayItems, month, selection.date],
  );
  const entryKeys = useMemo(() => dayEntries.map((e) => e.key), [dayEntries]);
  const expandedKey = resolveAccordionKey(openKey, entryKeys);
  const expandedEntry = dayEntries.find((e) => e.key === expandedKey) ?? null;
  /** 이번 주(오늘~7일) 참여 체크 목록에서 온 항목만 참여 체크 가능 (이번 주 밖은 현황만) */
  const canRsvp = enabled && fromWeek;
  const dotsByDate = useMemo(() => buildDotsByDate(month), [month]);
  const nextRun = useMemo(() => findNextRun(items, month, todayKey), [items, month, todayKey]);
  const totalCount = items.reduce((sum, item) => sum + item.count, 0);

  /* ── [💬 카카오로 1초 참여] → 카카오 로그인 복귀(?autoRsvp=…&from=kakao) — 로그인한 회원 이름으로 그 일정 참여 체크를 1회 자동 완료 ── */
  useEffect(() => {
    if (autoRsvpRef.current) return;
    if (!nicknameLoaded) return;
    let url: URL;
    try {
      url = new URL(window.location.href);
    } catch {
      return;
    }
    const raw = url.searchParams.get(AUTO_RSVP_PARAM);
    if (raw === null) return;
    autoRsvpRef.current = true;
    // 어떤 결과든 주소에서 autoRsvp·from=kakao 를 먼저 지워 새로고침·뒤로가기 때 다시 호출되지 않게 한다
    const cleaned = stripAutoRsvpQuery(url.search);
    window.history.replaceState(null, "", `${url.pathname}${cleaned ? `?${cleaned}` : ""}${url.hash}`);
    const key = parseAutoRsvpKey(raw);
    if (!key) return;
    const item = items.find((it) => it.key === key);
    if (!item) return;
    // 회원 프로필 이름 우선(없거나 참여 체크에 못 쓸 이름이면 기억해 둔 닉네임)
    const profile = validateRsvpNickname(viewer.memberName ?? "");
    const name = profile.ok ? profile : validateRsvpNickname(savedNickname ?? "");
    if (viewer.mode === "guest" || !name.ok) return;
    const mine = item.rsvps.find((entry) => entry.owned);
    if (mine) {
      showToast(formatMessage(et.kakaoJoinedToast, { name: mine.nickname }));
      return;
    }
    void join(item, name.value, {
      successToast: formatMessage(et.kakaoJoinedToast, { name: name.value }),
      treatConflictAsDone: true,
    }).then((ok) => {
      if (ok) void refresh();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nicknameLoaded, savedNickname, items, viewer.mode, viewer.memberName]);

  /* ── 날짜·일정 선택을 주소(?month=&date=&event=) 와 동기화 ── */
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!urlSyncedRef.current) {
      urlSyncedRef.current = true;
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set("month", month.monthKey);
    url.searchParams.set("date", selection.date);
    const targetId = expandedEntry?.targetId ?? selection.targetId;
    if (targetId) url.searchParams.set("event", targetId);
    else url.searchParams.delete("event");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [month.monthKey, selection.date, selection.targetId, expandedEntry?.targetId]);

  // 펼친 일정 박스가 화면 밖으로 나가면 하단 고정 바를 띄운다 (sticky)
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setBoxInView(entry.isIntersecting);
      },
      { threshold: 0 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [expandedEntry?.key, canRsvp]);

  const entryOwned = expandedEntry ? (expandedEntry.rsvps.find((entry) => entry.owned) ?? null) : null;
  const entryBusy = expandedEntry ? busyKey === expandedEntry.key : false;
  const hasSavedName = nicknameLoaded && Boolean(savedNickname);
  // 이름 입력 폼은 ① [이름만 입력하고 참석]·[다른 이름으로 참석] 을 눌렀을 때 ② 로그인했지만 참여 체크에 쓸 이름이 없을 때만
  const formOpen = Boolean(
    expandedEntry &&
      canRsvp &&
      !entryOwned &&
      (askNameKey === expandedEntry.key || (nicknameLoaded && !savedNickname && viewer.mode !== "guest")),
  );
  // 비로그인 게스트(이름 미저장)가 [참여] 를 누르면 열리는 미니 패널 — [카카오로 1초 참여] + [이름만 입력하고 참석]
  const promptOpen = Boolean(
    expandedEntry &&
      canRsvp &&
      !entryOwned &&
      !formOpen &&
      guestPromptKey === expandedEntry.key &&
      viewer.mode === "guest" &&
      !hasSavedName,
  );
  const kakaoReady = viewer.kakaoOAuthReady !== false;
  const showSticky = Boolean(expandedEntry) && canRsvp && !boxInView;
  /** 참여자 목록 모달에 보여 줄 일정 — 🙋 N명을 탭했을 때만 열린다 */
  const rosterEntry = rosterEntryKey ? dayEntries.find((entry) => entry.key === rosterEntryKey) ?? null : null;
  const rosterBusy = rosterEntry ? busyKey === rosterEntry.key : false;

  function clearError(key: string) {
    setErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function rememberNickname(value: string) {
    setSavedNickname(value);
    setNameInput(value);
    writeStoredNickname(value);
  }

  async function join(
    item: PublicRsvpItem,
    rawNickname?: string,
    opts?: { successToast?: string; treatConflictAsDone?: boolean },
  ): Promise<boolean> {
    if (busyKey) return false;
    const source = rawNickname ?? drafts[item.key] ?? savedNickname ?? "";
    const check = validateRsvpNickname(source);
    if (!check.ok) {
      setErrors((prev) => ({ ...prev, [item.key]: check.error }));
      return false;
    }
    setBusyKey(item.key);
    clearError(item.key);
    try {
      const res = await fetch(`/api/public/calendar/${encodeURIComponent(token)}/rsvps`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", [GUEST_KEY_HEADER]: getGuestKey() },
        body: JSON.stringify({
          targetType: item.targetType,
          targetId: item.targetId,
          occurrenceDate: item.occurrenceDate,
          nickname: check.value,
        }),
      });
      const data = (await res.json().catch(() => null)) as WeekResponse | null;
      if (!res.ok || !data || data.ok !== true) {
        // 409 = 이미 같은 이름으로 참여 체크가 남아 있음 — 카카오 1초 참여 자동 체크에서는 완료로 본다
        if (res.status === 409 && opts?.treatConflictAsDone) {
          await refresh();
          rememberNickname(check.value);
          setAskNameKey(null);
          setGuestPromptKey(null);
          showToast(opts.successToast ?? formatMessage(et.joinedDone, { name: check.value }));
          return true;
        }
        throw new Error((locale === "en" ? null : data?.error) || t.errorJoin);
      }
      applyWeek(data);
      rememberNickname(check.value);
      setDrafts((prev) => ({ ...prev, [item.key]: "" }));
      setAskNameKey(null);
      setGuestPromptKey(null);
      showToast(
        opts?.successToast ??
          formatMessage(t.toastJoined, { name: check.value, date: formatShortDate(item.occurrenceDate) }),
      );
      return true;
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        [item.key]: err instanceof Error ? err.message : t.errorJoinShort,
      }));
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  async function removeEntry(item: PublicRsvpItem, entry: PublicRsvpEntry) {
    if (busyKey) return;
    setBusyKey(item.key);
    clearError(item.key);
    try {
      if (canManage && !entry.owned) {
        // 운영진 관리 삭제 — 로그인 세션(크루장·운영진·플랫폼 관리자)으로
        const res = await fetch("/api/crew/calendar-rsvps", {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ crewId, id: entry.id }),
        });
        const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (!res.ok || !data || data.ok !== true) {
          throw new Error((locale === "en" ? null : data?.error) || t.errorAdminDelete);
        }
        await refresh();
        showToast(formatMessage(t.toastAdminDeleted, { name: entry.nickname }));
      } else {
        const res = await fetch(`/api/public/calendar/${encodeURIComponent(token)}/rsvps`, {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", [GUEST_KEY_HEADER]: getGuestKey() },
          body: JSON.stringify({ id: entry.id }),
        });
        const data = (await res.json().catch(() => null)) as WeekResponse | null;
        if (!res.ok || !data || data.ok !== true) {
          throw new Error((locale === "en" ? null : data?.error) || t.errorCancel);
        }
        applyWeek(data);
        showToast(t.toastCanceled);
      }
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        [item.key]: err instanceof Error ? err.message : t.errorCancel,
      }));
    } finally {
      setBusyKey(null);
    }
  }

  /* ── 달 이동 (< > · 오늘) ── */
  const loadMonthKey = useCallback(
    async (targetMonthKey: string, opts?: { selectDate?: string | null; selectTargetId?: string | null }) => {
      if (monthLoading) return;
      setMonthLoading(true);
      setMonthError(null);
      try {
        const res = await fetch(
          `/api/public/calendar/${encodeURIComponent(token)}?month=${encodeURIComponent(targetMonthKey)}`,
          { credentials: "same-origin", cache: "no-store" },
        );
        const data = (await res.json().catch(() => null)) as MonthResponse | null;
        if (!res.ok || !data || data.ok !== true || !data.month) {
          throw new Error((locale === "en" ? null : data?.error) || cb.loadErrorRetry);
        }
        const next = data.month;
        setMonth(next);
        const nextToday = typeof next.todayKey === "string" && next.todayKey ? next.todayKey : todayKey;
        if (nextToday !== todayKey) setTodayKey(nextToday);
        setSelection(() => {
          if (opts?.selectDate && opts.selectDate.slice(0, 7) === next.monthKey) {
            return { date: opts.selectDate, targetId: opts.selectTargetId ?? null };
          }
          return { date: pickDateForMonth(next, items, nextToday), targetId: null };
        });
        setOpenKey(null);
        setAskNameKey(null);
        setGuestPromptKey(null);
        setRosterEntryKey(null);
      } catch (err) {
        setMonthError(err instanceof Error ? err.message : cb.loadError);
      } finally {
        setMonthLoading(false);
      }
    },
    [token, monthLoading, locale, cb, items, todayKey],
  );

  function goMonth(delta: number) {
    if (monthLoading) return;
    void loadMonthKey(shiftMonthKey(month.monthKey, delta));
  }

  function goToday() {
    if (monthLoading) return;
    const todayMonth = todayKey.slice(0, 7);
    if (month.monthKey !== todayMonth) {
      void loadMonthKey(todayMonth, { selectDate: todayKey });
      return;
    }
    setSelection({ date: todayKey, targetId: null });
    setOpenKey(null);
    setAskNameKey(null);
    setGuestPromptKey(null);
    setRosterEntryKey(null);
  }

  /** 달력에서 날짜를 누르면 그 날짜의 첫 일정(정기런 맨 위)이 펼쳐진다 — 박스가 화면 밖이면 부드럽게 끌어올린다 */
  function selectDate(dateKey: string) {
    setSelection((prev) => (prev.date === dateKey && prev.targetId === null ? prev : { date: dateKey, targetId: null }));
    setOpenKey(null);
    setAskNameKey(null);
    setGuestPromptKey(null);
    setRosterEntryKey(null);
    requestAnimationFrame(() => {
      const el = daySectionRef.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      if (box.top > window.innerHeight - 220) {
        window.scrollTo({ top: Math.max(0, box.top + window.scrollY - 68), behavior: "smooth" });
      }
    });
  }

  /** 아코디언 — 다른 일정을 누르면 그 일정이 펼쳐지고 앞서 열려 있던 일정은 1줄 요약 바로 접힌다. 펼친 것을 다시 누르면 접힘 */
  function toggleEntry(entry: PublicRsvpItem) {
    setOpenKey(toggleAccordionKey(expandedKey, entry.key));
    setAskNameKey(null);
    setGuestPromptKey(null);
    setSelection((prev) => (prev.targetId === entry.targetId ? prev : { date: prev.date, targetId: entry.targetId }));
  }

  function jumpToNextRun() {
    if (!nextRun) return;
    if (nextRun.date.slice(0, 7) !== month.monthKey) {
      void loadMonthKey(nextRun.date.slice(0, 7), { selectDate: nextRun.date, selectTargetId: nextRun.targetId });
      return;
    }
    setSelection({ date: nextRun.date, targetId: nextRun.targetId });
    // 정기런이 맨 위 기본 펼침 — 다음 정기런이 정기런이면 첫 항목이 그 일정이다
    setOpenKey(null);
    setAskNameKey(null);
    setGuestPromptKey(null);
    requestAnimationFrame(() => {
      const el = daySectionRef.current;
      if (el) window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 68), behavior: "smooth" });
    });
  }

  /* ── 우측 작은 1탭 토글 [참여] ↔ [✓ 참여] 동작 ── */
  function handleRowToggle(entry: PublicRsvpItem, owned: PublicRsvpEntry | null) {
    if (busyKey) return;
    if (rsvpCompactAction(Boolean(owned)) === "cancel") {
      // 참여 중에 한 번 더 누르면 취소
      if (owned) {
        setAskNameKey(null);
        setGuestPromptKey(null);
        void removeEntry(entry, owned);
      }
      return;
    }
    clearError(entry.key);
    if (nicknameLoaded && savedNickname) {
      // 로그인(회원 이름) 또는 기억된 닉네임 → 1탭 즉시 참여
      void join(entry, savedNickname);
      return;
    }
    // 이름이 없으면 카드가 펼쳐진 상태로 게스트 미니 패널 / 이름 입력 폼을 보여 준다
    setOpenKey(entry.key);
    setSelection((prev) => (prev.date === entry.occurrenceDate ? prev : { date: entry.occurrenceDate, targetId: entry.targetId }));
    if (viewer.mode === "guest") {
      setGuestPromptKey(entry.key);
      setAskNameKey(null);
      requestAnimationFrame(() =>
        window.setTimeout(() => {
          const el = boxRef.current;
          if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 60),
      );
      return;
    }
    // 로그인했지만 참여 체크에 쓸 수 있는 이름이 없음 → 이름 입력 폼
    setNameInput("");
    setAskNameKey(entry.key);
    requestAnimationFrame(() => window.setTimeout(() => nameInputRef.current?.focus(), 120));
  }

  /* ── 달력 고무줄 핸들 — 탭 또는 터치 드래그(위로 접기 / 아래로 펼치기) ── */
  function handleViewHandlePointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    handleDragRef.current = { startY: event.clientY };
    handleDragMovedRef.current = false;
  }

  function handleViewHandlePointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    const start = handleDragRef.current;
    handleDragRef.current = null;
    if (!start) return;
    const next = viewModeAfterDrag(calView, event.clientY - start.startY);
    if (next !== calView) {
      handleDragMovedRef.current = true;
      setCalView(next);
    }
  }

  function handleViewHandleClick() {
    if (handleDragMovedRef.current) {
      handleDragMovedRef.current = false;
      return;
    }
    setCalView((mode) => toggleCalendarViewMode(mode));
  }

  function openNameFormFor(entry: PublicRsvpItem) {
    setGuestPromptKey(null);
    setNameInput(savedNickname ?? "");
    setAskNameKey(entry.key);
    requestAnimationFrame(() => window.setTimeout(() => nameInputRef.current?.focus(), 80));
  }

  /** [💬 카카오로 1초 참여] — 카카오 OAuth 로그인 뒤 이 화면(?autoRsvp=<이 일정>&from=kakao)으로 돌아와 참석 체크를 자동 완료한다 */
  function startKakaoOneTap(entry: PublicRsvpItem) {
    if (busyKey) return;
    clearError(entry.key);
    if (!kakaoReady) {
      showToast(et.kakaoJoinPreparing);
      return;
    }
    // UUID 가 아닌 가상 정기런(매주 고정)은 autoRsvp 를 싣지 못한다 — 로그인만 하고 돌아와 1탭 참석
    const nextPath = buildKakaoReturnPath(viewer.selfHref, entry) ?? viewer.selfHref;
    const start = new URL("/api/auth/oauth/kakao/start", window.location.origin);
    start.searchParams.set("mode", "login");
    start.searchParams.set("next", nextPath);
    window.location.href = start.toString();
  }

  function handleViewHandleTouchCancel() {
    handleDragRef.current = null;
  }

  /* ── 달력 셀 ── */
  const cells = useMemo(() => buildCalendarCells(month.monthKey, todayKey), [month.monthKey, todayKey]);
  /** 42칸을 일요일 시작 7칸씩 6줄(주)로 나눈 것 — 주간 모드에서는 선택한 날짜가 속한 1줄만 펼친다 */
  const weeks = useMemo(() => {
    const out: (typeof cells)[] = [];
    for (let i = 0; i < cells.length; i += 7) out.push(cells.slice(i, i + 7));
    return out;
  }, [cells]);
  const activeWeekRow = weekRowIndexForDate(cells, selection.date);
  const monthTitleText =
    locale === "en"
      ? `${cb.months[Number(month.monthKey.slice(5, 7)) - 1]} ${month.monthKey.slice(0, 4)}`
      : formatMessage(cb.monthTitle, { year: month.monthKey.slice(0, 4), month: Number(month.monthKey.slice(5, 7)) });

  const entryMeta = expandedEntry?.eventType ? crewEventTypeMeta(expandedEntry.eventType) : null;
  const entryCountText = expandedEntry ? formatEntryAttendees(expandedEntry.count, locale) : "";
  const kindLabel = expandedEntry
    ? expandedEntry.isRegularRun
      ? cb.regularRun
      : entryMeta?.label ?? null
    : null;
  const nextRunLabel = nextRun
    ? formatMessage(pc.nextRunJump, {
        date: `${formatShortDate(nextRun.date)}(${weekdayShort[weekdayOfDateKey(nextRun.date)]})`,
      })
    : "";
  const stickyWhen = expandedEntry
    ? `${entryDateLabel(expandedEntry.occurrenceDate, locale)}${expandedEntry.startTime ? ` ${expandedEntry.startTime}` : ""}`
    : "";

  return (
    <>
      {/* ── 1) 크루 캘린더 (최상단) — 크루명 + 월간 달력 ── */}
      <section className="panel relative overflow-hidden p-3.5 sm:p-5" data-testid="public-calendar-section" data-month={month.monthKey}>
        <div className="pointer-events-none absolute -top-16 -right-14 h-40 w-40 rounded-full bg-blue-100/70 blur-3xl" />
        <div className="relative">
          <div className="flex items-start justify-between gap-2">
            <p
              data-testid="public-entry-crew-name"
              className="min-w-0 truncate text-[16px] font-extrabold tracking-tight text-blue-700"
            >
              {crewName}
            </p>
            {enabled && totalCount > 0 ? (
              <span
                data-testid="public-rsvp-total"
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-700"
              >
                {locale === "ko" ? (
                  <>
                    이번 주 참여 <b className="tabular-nums">{totalCount}</b>명
                  </>
                ) : (
                  formatMessage(t.total, { count: totalCount })
                )}
              </span>
            ) : null}
          </div>

          <div className="mt-2.5 flex items-center gap-1.5">
            <button
              type="button"
              data-testid="public-calendar-prev"
              aria-label={cb.prevMonth}
              onClick={() => goMonth(-1)}
              disabled={monthLoading}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-white text-slate-600 transition hover:border-blue-300 hover:text-blue-700 disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
            <h2
              data-testid="public-calendar-month"
              className="min-w-0 flex-1 text-center text-[17px] font-extrabold tracking-tight whitespace-nowrap tabular-nums text-slate-900 sm:text-[19px]"
            >
              {monthTitleText}
            </h2>
            <button
              type="button"
              data-testid="public-calendar-next"
              aria-label={cb.nextMonth}
              onClick={() => goMonth(1)}
              disabled={monthLoading}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-white text-slate-600 transition hover:border-blue-300 hover:text-blue-700 disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
            <button
              type="button"
              data-testid="public-calendar-today"
              onClick={goToday}
              disabled={monthLoading}
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-white px-2.5 text-[12px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-45"
            >
              {cb.today}
            </button>
          </div>

          <div className="mt-1.5 grid grid-cols-7 gap-1 text-center text-[10.5px] font-extrabold sm:text-[11px]">
            {weekdayShort.map((label, i) => (
              <div key={label} className={`py-0.5 ${i === 0 ? "text-rose-400" : i === 6 ? "text-blue-400" : "text-slate-400"}`}>
                {label}
              </div>
            ))}
          </div>
          <div
            data-testid="public-calendar-grid"
            data-view={calView}
            className={`relative transition-opacity ${monthLoading ? "opacity-60" : "opacity-100"}`}
          >
            {weeks.map((week, weekIndex) => {
              const collapsed = isWeekRowCollapsed(calView, weekIndex, activeWeekRow);
              return (
                <div
                  key={`week-${weekIndex}`}
                  data-testid={`public-calendar-week-row-${weekIndex}`}
                  data-collapsed={collapsed ? "true" : "false"}
                  aria-hidden={collapsed ? true : undefined}
                  className={`grid overflow-hidden transition-[grid-template-rows] duration-300 ease-out ${weekIndex > 0 ? "mt-1" : ""}`}
                  style={{ gridTemplateRows: collapsed ? "0fr" : "1fr" }}
                >
                  <div className={`min-h-0 grid grid-cols-7 gap-1 ${collapsed ? "pointer-events-none" : ""}`}>
                    {week.map((cell) => {
                      const dots = dotsByDate.get(cell.dateKey) ?? [];
                      const isSelected = cell.dateKey === selection.date;
                      const hasAny = dots.length > 0;
                      return (
                        <button
                          key={cell.dateKey}
                          type="button"
                          data-testid={`public-calendar-cell-${cell.dateKey}`}
                          data-selected={isSelected ? "true" : "false"}
                          data-today={cell.isToday ? "true" : "false"}
                          data-has-item={hasAny ? "true" : "false"}
                          aria-pressed={isSelected}
                          tabIndex={collapsed ? -1 : undefined}
                          aria-label={
                            hasAny
                              ? formatMessage(cb.dayAriaWithCount, { date: cell.dateKey, count: dots.length })
                              : formatMessage(cb.dayAria, { date: cell.dateKey })
                          }
                          onClick={() => selectDate(cell.dateKey)}
                          className={`relative flex h-[46px] flex-col items-center justify-start rounded-xl border pt-1 transition-colors sm:h-[56px] ${
                            isSelected
                              ? "border-blue-500 bg-blue-50 ring-2 ring-blue-400/70"
                              : cell.inMonth
                                ? "border-sky-100 bg-white hover:border-sky-300"
                                : "border-transparent bg-slate-50/60 opacity-55 hover:border-sky-100"
                          }`}
                        >
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11.5px] leading-none font-extrabold tabular-nums ${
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
                          <span className="mt-0.5 flex h-1.5 items-center justify-center gap-[3px]" aria-hidden>
                            {dots.map((cls, i) => (
                              <span key={i} className={`h-1.5 w-1.5 rounded-full ${cls}`} />
                            ))}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* 고무줄 핸들 — 탭(또는 위/아래 터치 드래그)으로 월간 전체 ↔ 이번 주만 접기/펼치기 */}
          <button
            type="button"
            data-testid="public-calendar-view-toggle"
            data-mode={calView}
            aria-expanded={calView === "month"}
            aria-label={pc.calendarHandleAria}
            onClick={handleViewHandleClick}
            onPointerDown={handleViewHandlePointerDown}
            onPointerUp={handleViewHandlePointerUp}
            onPointerCancel={handleViewHandleTouchCancel}
            className="group mx-auto mt-1.5 flex w-full max-w-[240px] touch-pan-y flex-col items-center gap-0.5 rounded-2xl px-3 py-1 text-[11px] font-extrabold text-slate-500 transition select-none hover:bg-sky-50 hover:text-blue-700 active:scale-[0.98]"
          >
            <span aria-hidden="true" className="h-1 w-10 rounded-full bg-sky-200 transition-colors group-hover:bg-blue-300" />
            <span className="inline-flex items-center gap-1">
              {calView === "month" ? pc.calendarCollapse : pc.calendarExpand}
              <svg
                viewBox="0 0 24 24"
                className={`h-3.5 w-3.5 transition-transform duration-300 ${calView === "month" ? "rotate-180" : ""}`}
                fill="none"
                stroke="currentColor"
                strokeWidth={2.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </span>
          </button>
          {monthError ? (
            <p role="alert" data-testid="public-calendar-error" className="relative mt-2 text-[11.5px] font-bold text-rose-600">
              {monthError}
            </p>
          ) : null}
        </div>
      </section>

      {/* ── 2) 선택한 날짜 — 정기런 맨 위 아코디언 일정 목록 (하나만 펼침) + [ 참여 | 취소 ] 알약 토글 ── */}
      <section
        ref={daySectionRef}
        className="panel p-3.5 sm:p-5"
        data-testid="public-day-section"
        data-selected-date={selection.date}
        data-rsvp-enabled={enabled ? "true" : "false"}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 data-testid="public-day-title" className="text-[15.5px] leading-snug font-extrabold tracking-tight text-slate-900">
              {entryDateHeading(selection.date, locale)}
              {kindLabel ? <span className="text-blue-600"> · {kindLabel}</span> : null}
              {selection.date === todayKey ? (
                <span className="ml-1.5 rounded-full bg-blue-600 px-2 py-0.5 align-middle text-[10px] font-extrabold text-white">
                  {cb.todayBadge}
                </span>
              ) : null}
            </h2>
            {dayEntries.length > 0 ? (
              <p data-testid="public-day-count" className="mt-0.5 text-[11.5px] font-bold text-slate-500">
                {formatMessage(cb.selectedCount, { count: dayEntries.length })}
              </p>
            ) : null}
          </div>
        </div>

        {dayEntries.length === 0 ? (
          <div className="mt-3" data-testid="public-day-empty-wrap">
            <p
              data-testid="public-day-empty"
              className="rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-6 text-center text-[12.5px] font-semibold text-slate-500"
            >
              {pc.dayEmpty}
            </p>
            {nextRun ? (
              <button
                type="button"
                onClick={jumpToNextRun}
                data-testid="public-day-next-run"
                className="btn-primary mt-2.5 !h-11 w-full !py-0 !text-[13px]"
              >
                {nextRunLabel}
              </button>
            ) : null}
          </div>
        ) : (
          <ul className="mt-3 space-y-2" data-testid="public-day-list">
            {dayEntries.map((entry) => {
              const meta = entry.eventType ? crewEventTypeMeta(entry.eventType) : null;
              const isOpen = expandedEntry?.key === entry.key;
              const owned = entry.rsvps.find((r) => r.owned) ?? null;
              const busy = busyKey === entry.key;
              const err = errors[entry.key];
              const rel = entryRelativeDay(entry.occurrenceDate, todayKey, locale);
              const target = [entry.distance, entry.pace].filter(Boolean).join(" · ");
              const dotClass = entry.isRegularRun ? "bg-emerald-500" : meta?.dotClass ?? "bg-slate-400";
              const timeLabel = entry.startTime ?? (entry.isRegularRun ? cb.regularRun : meta?.label ?? cb.regularRun);
              const nameForm = isOpen && formOpen;
              const prompt = isOpen && promptOpen;
              const countLabel = locale === "ko" ? <>🙋 {entry.count}명</> : <>🙋 {entry.count}</>;
              return (
                <li
                  key={entry.key}
                  data-testid={`public-day-card-${entry.key}`}
                  data-open={isOpen ? "true" : "false"}
                  data-rsvp-key={entry.key}
                  className={`overflow-hidden rounded-2xl border transition ${
                    isOpen
                      ? "border-blue-400 bg-gradient-to-b from-blue-50/60 via-white to-white ring-2 ring-blue-400/30"
                      : "border-sky-100 bg-white"
                  }`}
                >
                  {/* 1줄 요약 바 — 왼쪽(시간·제목)은 아코디언, 오른쪽 🙋 N명은 참여자 목록, [참여]/[✓ 참여]는 1탭 토글 */}
                  <div className="flex items-center gap-1.5 pr-2.5">
                    <button
                      type="button"
                      onClick={() => toggleEntry(entry)}
                      data-testid={`public-day-item-${entry.key}`}
                      data-selected={isOpen ? "true" : "false"}
                      aria-expanded={isOpen}
                      className={`flex min-w-0 flex-1 items-center gap-2 py-2.5 pl-3 text-left transition ${isOpen ? "" : "hover:bg-sky-50/60"}`}
                    >
                      <span
                        data-testid="public-entry-when"
                        className={`inline-flex min-w-[44px] shrink-0 items-center justify-center rounded-lg border px-1.5 py-1 text-[11.5px] font-extrabold whitespace-nowrap tabular-nums ${
                          isOpen ? "border-blue-200 bg-white text-blue-700" : "border-sky-100 bg-sky-50 text-slate-700"
                        }`}
                      >
                        {timeLabel}
                      </span>
                      <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />
                        <span data-testid="public-entry-title" className="truncate text-[13px] font-extrabold text-slate-900">
                          {entry.title}
                        </span>
                      </span>
                      <svg
                        viewBox="0 0 24 24"
                        className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2.6}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden
                      >
                        <path d="M6 9l6 6 6-6" />
                      </svg>
                    </button>

                    {fromWeek ? (
                      <button
                        type="button"
                        data-testid="public-entry-row-count"
                        data-count={entry.count}
                        aria-haspopup="dialog"
                        aria-label={formatMessage(et.rosterOpenAria, { title: entry.title, count: entry.count })}
                        onClick={() => setRosterEntryKey(entry.key)}
                        className="inline-flex h-7 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-extrabold whitespace-nowrap text-emerald-700 tabular-nums transition hover:border-emerald-300 hover:bg-emerald-100 active:scale-95"
                      >
                        {countLabel}
                      </button>
                    ) : null}

                    {canRsvp ? (
                      <CompactRsvpToggle
                        testId="public-entry-row-toggle"
                        active={Boolean(owned)}
                        pending={busy}
                        joinLabel={et.toggleJoin}
                        joinedLabel={et.toggleJoined}
                        ariaLabelJoin={et.toggleAriaJoin}
                        ariaLabelCancel={et.toggleAriaCancel}
                        onToggle={() => handleRowToggle(entry, owned)}
                      />
                    ) : null}
                  </div>

                  {/* 펼친 일정 본문 — 종류·D-day·장소/거리/페이스 + (이름이 없을 때) 카카오·이름 입력 패널 */}
                  {isOpen ? (
                    <div
                      ref={boxRef}
                      data-testid={`public-rsvp-box-${entry.key}`}
                      data-rsvp-key={entry.key}
                      data-target-id={entry.targetId}
                      className="px-3 pt-2.5 pb-3"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        {entry.isRegularRun ? (
                          <span
                            data-testid="public-entry-kind"
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-700"
                          >
                            {t.regularRunBadge}
                          </span>
                        ) : meta ? (
                          <span
                            data-testid="public-entry-kind"
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-extrabold ${meta.chipClass}`}
                          >
                            {meta.label}
                          </span>
                        ) : null}
                        {rel ? (
                          <span
                            data-testid="public-entry-relative-day"
                            className="rounded-full bg-blue-600 px-2 py-0.5 text-[10.5px] font-extrabold text-white"
                          >
                            {rel}
                          </span>
                        ) : null}
                      </div>

                      {entry.location || target ? (
                        <p data-testid="public-entry-meta" className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12.5px] font-semibold text-slate-600">
                          {entry.location ? <span data-testid="public-entry-location">📍 {entry.location}</span> : null}
                          {target ? <span data-testid="public-entry-target">🎯 {target}</span> : null}
                        </p>
                      ) : null}

                      {!canRsvp ? (
                        <p
                          data-testid={enabled ? "public-rsvp-outside-week" : "public-rsvp-disabled"}
                          className="mt-3 rounded-xl border border-dashed border-sky-200 bg-sky-50/50 px-3 py-2.5 text-[11.5px] font-semibold text-slate-500"
                        >
                          {enabled ? pc.outsideWeek : t.disabled}
                        </p>
                      ) : (
                        <>
                          {/* 미참여일 때만 — 게스트 미니 패널([카카오로 1초 참여] + [이름만 입력하고 참석]) 또는 이름 입력 폼 */}
                          {!owned && prompt ? (
                            <div className="mt-2 space-y-1.5" data-testid="public-entry-guest-prompt">
                              <button
                                type="button"
                                onClick={() => startKakaoOneTap(entry)}
                                data-testid="public-entry-kakao-join"
                                className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[#FEE500] px-4 text-[13.5px] font-extrabold text-[#191919] shadow-[0_10px_22px_-16px_rgba(180,140,0,0.9)] ring-1 ring-black/5 transition hover:bg-[#F9DB00] active:bg-[#F2D400]"
                              >
                                {et.kakaoJoinCta}
                              </button>
                              <button
                                type="button"
                                onClick={() => openNameFormFor(entry)}
                                data-testid="public-entry-name-only"
                                className="flex h-10 w-full items-center justify-center rounded-xl border border-sky-200 bg-white text-[12.5px] font-extrabold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
                              >
                                {et.nameOnlyJoin}
                              </button>
                            </div>
                          ) : null}

                          {!owned && nameForm ? (
                            <div className="mt-2">
                              <form
                                data-testid="public-entry-name-form"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void join(entry, nameInput);
                                }}
                              >
                                <div className="flex items-center gap-1.5">
                                  <input
                                    ref={nameInputRef}
                                    value={nameInput}
                                    onChange={(e) => {
                                      setNameInput(e.target.value);
                                      clearError(entry.key);
                                    }}
                                    maxLength={RSVP_NICKNAME_MAX}
                                    placeholder={t.namePlaceholder}
                                    aria-label={formatMessage(t.nameAria, { title: entry.title })}
                                    autoComplete="name"
                                    inputMode="text"
                                    data-testid="public-entry-name-input"
                                    className="field min-w-0 flex-1 !h-11 !text-[13.5px]"
                                  />
                                  <button
                                    type="submit"
                                    disabled={busy}
                                    data-testid="public-entry-name-submit"
                                    className="btn-primary shrink-0 !h-11 !px-3.5 !py-0 !text-[13px] whitespace-nowrap disabled:opacity-55"
                                  >
                                    {busy ? t.submitBusy : et.joinCta}
                                  </button>
                                </div>
                                <p className="mt-1.5 text-[11px] leading-relaxed font-semibold text-slate-500">
                                  {et.nicknameOnceHint}
                                </p>
                              </form>
                              <div className="mt-1.5 flex items-center justify-between gap-2">
                                {viewer.mode === "guest" ? (
                                  <button
                                    type="button"
                                    onClick={() => startKakaoOneTap(entry)}
                                    data-testid="public-entry-kakao-join"
                                    className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#FEE500] px-3 text-[12px] font-extrabold text-[#191919] ring-1 ring-black/5 transition hover:bg-[#F9DB00] active:bg-[#F2D400]"
                                  >
                                    {et.kakaoJoinCta}
                                  </button>
                                ) : (
                                  <span />
                                )}
                                {savedNickname ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAskNameKey(null);
                                      setNameInput(savedNickname);
                                      clearError(entry.key);
                                    }}
                                    data-testid="public-entry-name-cancel"
                                    className="shrink-0 px-2 py-1 text-[11px] font-bold whitespace-nowrap text-slate-500 underline-offset-2 hover:underline"
                                  >
                                    {et.cancel}
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          ) : null}

                          {/* 로그인·기억된 이름이 있으면 이름 변경 링크만 작게 (입력칸 없음) */}
                          {!owned && hasSavedName && !nameForm ? (
                            <div className="mt-1.5 flex items-center justify-between gap-2">
                              <p className="min-w-0 truncate text-[11px] font-semibold text-slate-500">
                                {savedNickname ? formatMessage(et.attendingAs, { name: savedNickname }) : ""}
                              </p>
                              <button
                                type="button"
                                onClick={() => openNameFormFor(entry)}
                                data-testid="public-entry-change-name"
                                className="shrink-0 text-[11px] font-bold whitespace-nowrap text-blue-600 underline-offset-2 hover:underline"
                              >
                                {et.changeName}
                              </button>
                            </div>
                          ) : null}
                        </>
                      )}

                      {err ? (
                        <p role="alert" data-testid="public-entry-error" className="mt-1.5 text-[11.5px] font-bold text-rose-600">
                          {err}
                        </p>
                      ) : null}

                      {/* 비크루원 로그인 회원 — 크루 가입 신청은 참여 박스 아래 깔끔한 보조 버튼으로 */}
                      {viewer.mode === "nonMember" ? (
                        <Link
                          href={viewer.joinHref}
                          data-testid="public-entry-join-crew"
                          className="mt-2 flex h-10 w-full items-center justify-center rounded-xl border border-sky-200 bg-white text-[12px] font-extrabold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
                        >
                          {et.joinCrewCta}
                        </Link>
                      ) : viewer.mode === "guest" ? (
                        /* 게스트 — 가입·로그인은 보조 링크 한 줄 */
                        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-1 text-[11.5px] font-bold text-slate-500">
                          <Link
                            href={viewer.signupHref}
                            data-testid="public-entry-signup"
                            className="px-1 py-1 text-blue-600 underline-offset-2 transition hover:underline"
                          >
                            {et.signupCta}
                          </Link>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <Link
                            href={viewer.loginHref}
                            data-testid="public-entry-login"
                            className="px-1 py-1 transition hover:text-blue-700"
                          >
                            {et.loginCta}
                          </Link>
                        </div>
                      ) : null}

                      <p className="mt-2 text-[10.5px] leading-relaxed font-semibold text-slate-400">{et.privacyNote}</p>
                      {canManage && canRsvp ? (
                        <p data-testid="public-rsvp-admin-hint" className="mt-1 text-[11px] font-bold text-blue-600">
                          {t.adminHint}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {children}

      {/* 하단 고정 바 — 행이 화면 밖으로 밀렸을 때도 같은 1탭 토글을 쓴다 */}
      {showSticky && expandedEntry ? (
        <div className="sticky bottom-3 z-40 mx-auto w-full max-w-md" data-testid="public-entry-sticky">
          <div className="flex items-center gap-2 rounded-2xl border border-blue-100 bg-white/95 p-2 pl-3.5 shadow-[0_14px_34px_-14px_rgba(37,99,235,0.55)] backdrop-blur">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-extrabold tabular-nums text-slate-900">
                {stickyWhen}
                {expandedEntry.location ? ` · ${expandedEntry.location}` : ""}
              </p>
              <p className="truncate text-[10.5px] font-bold text-blue-600">{entryCountText || crewName}</p>
            </div>
            <CompactRsvpToggle
              testId="public-entry-sticky-toggle"
              active={Boolean(entryOwned)}
              pending={entryBusy}
              joinLabel={et.toggleJoin}
              joinedLabel={et.toggleJoined}
              ariaLabelJoin={et.toggleAriaJoin}
              ariaLabelCancel={et.toggleAriaCancel}
              onToggle={() => handleRowToggle(expandedEntry, entryOwned)}
            />
          </div>
        </div>
      ) : null}

      {/* 참여자 목록 모달 — 카드 안에 나열하지 않고 🙋 N명을 탭했을 때만 연다 (내 것은 나 · ✕, 운영진은 ✕ 삭제) */}
      <CrewModal
        open={rosterEntry != null}
        onOpenChange={(open) => {
          if (!open) setRosterEntryKey(null);
        }}
        title={rosterEntry ? formatMessage(et.rosterTitle, { count: rosterEntry.count }) : ""}
        description={
          rosterEntry
            ? [entryDateLabel(rosterEntry.occurrenceDate, locale), rosterEntry.startTime, rosterEntry.title]
                .filter(Boolean)
                .join(" · ")
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        {rosterEntry ? (
          <div className="space-y-3" data-testid="public-roster-modal">
            {rosterEntry.rsvps.length === 0 ? (
              <p
                data-testid="public-roster-empty"
                className="rounded-xl border border-dashed border-sky-100 bg-sky-50/40 px-3 py-5 text-center text-[12px] font-semibold text-slate-500"
              >
                {t.noRsvps}
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5" data-testid="public-roster-list">
                {rosterEntry.rsvps.map((rv) => (
                  <span
                    key={rv.id}
                    data-testid={`public-rsvp-entry-${rv.id}`}
                    data-owned={rv.owned ? "true" : "false"}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-bold ${
                      rv.owned
                        ? "border-blue-300 bg-blue-50 text-blue-700"
                        : "border-sky-100 bg-slate-50 text-slate-700"
                    }`}
                  >
                    {rv.nickname}
                    {rv.owned ? <span className="text-[10px] font-extrabold text-blue-500">{t.me}</span> : null}
                    {rv.owned || canManage ? (
                      <button
                        type="button"
                        disabled={rosterBusy}
                        onClick={() => void removeEntry(rosterEntry, rv)}
                        aria-label={
                          rv.owned
                            ? formatMessage(t.cancelAria, { name: rv.nickname })
                            : formatMessage(t.adminDeleteAria, { name: rv.nickname })
                        }
                        data-testid={rv.owned ? "public-entry-rsvp-cancel" : "public-rsvp-admin-delete"}
                        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                      >
                        ✕
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
            )}
            {errors[rosterEntry.key] ? (
              <p role="alert" data-testid="public-roster-error" className="text-[11.5px] font-bold text-rose-600">
                {errors[rosterEntry.key]}
              </p>
            ) : null}
            <p className="text-[10.5px] leading-relaxed font-semibold text-slate-400">{et.privacyNote}</p>
            <div className="flex justify-end">
              <button
                type="button"
                data-testid="public-roster-close"
                onClick={() => setRosterEntryKey(null)}
                className="btn-ghost !px-3.5 !py-1.5 !text-[12px]"
              >
                {m.common.close}
              </button>
            </div>
          </div>
        ) : null}
      </CrewModal>

      {toast ? (
        <div
          className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4"
          role="status"
          aria-live="polite"
        >
          <div
            data-testid="public-rsvp-toast"
            className="toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-emerald-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold break-keep text-balance text-emerald-700 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
          >
            {toast}
          </div>
        </div>
      ) : null}
    </>
  );
}
