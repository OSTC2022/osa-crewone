/**
 * 크루원(CrewOne) — 크루방 캘린더 · 크루 카드 D-Day 배지 공용 순수 로직 (클라이언트·서버 공용)
 *
 *  · 크루 일정(crew_events): 정모 · 번개 · 훈련 · 대회 · 기타
 *  · 캘린더에는 세 종류가 함께 표시된다
 *      1) crew   — 크루 일정 (crew_events)
 *      2) race   — 크루원이 참가 신청한 공용 대회(crew_shared_marathon_signups · crew_marathon_signups) / 크루 고정 대회
 *      3) regular — 정기런 (crew_training_days.is_regular_run)
 *  · 크루 카드 D-Day 설정은 crews.card_customization.ddaySetting 에 저장
 *      { enabled, sourceType: 'auto'|'event'|'race', eventId?, raceId?, label?, targetDate? }
 *      - auto   : 고정 일정(is_pinned_dday) 우선, 없으면 가장 가까운 일정·대회·정기런
 *      - event  : 지정한 크루 일정
 *      - race   : 지정한 대회
 *      - 과거 날짜는 자동 숨김 · enabled === false 면 숨김
 */
import { addDaysToDateKey, diffDateKeys, isDateKey } from "@/lib/kst";
import type { CalendarParticipationState } from "@/lib/crew-attendance-sync";
import type { CrewVoteItem } from "@/lib/crew-votes";

export const CREW_EVENT_TYPES = [
  { id: "정모", label: "정모", dotClass: "bg-blue-600", chipClass: "border-blue-200 bg-blue-50 text-blue-700" },
  { id: "번개", label: "번개", dotClass: "bg-sky-500", chipClass: "border-sky-200 bg-sky-50 text-sky-700" },
  { id: "훈련", label: "훈련", dotClass: "bg-indigo-500", chipClass: "border-indigo-200 bg-indigo-50 text-indigo-700" },
  { id: "대회", label: "대회", dotClass: "bg-amber-500", chipClass: "border-amber-200 bg-amber-50 text-amber-700" },
  { id: "기타", label: "기타", dotClass: "bg-slate-400", chipClass: "border-slate-200 bg-slate-50 text-slate-600" },
] as const;

export type CrewEventType = (typeof CREW_EVENT_TYPES)[number]["id"];

export const CREW_EVENT_TITLE_MAX = 80;
export const CREW_EVENT_LOCATION_MAX = 120;
export const CREW_EVENT_MEMO_MAX = 500;
export const CREW_EVENT_TIME_REGEX = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export function isCrewEventType(value: unknown): value is CrewEventType {
  return typeof value === "string" && CREW_EVENT_TYPES.some((t) => t.id === value);
}

export function crewEventTypeMeta(value: string | null | undefined) {
  return CREW_EVENT_TYPES.find((t) => t.id === value) ?? CREW_EVENT_TYPES[CREW_EVENT_TYPES.length - 1];
}

/* ─────────────────────────── 반복 일정 ─────────────────────────── */

export const CREW_EVENT_RECURRENCES = [
  { id: "none", label: "반복 안 함", short: "" },
  { id: "weekly", label: "매주", short: "매주" },
  { id: "biweekly", label: "격주", short: "격주" },
  { id: "monthly", label: "매월", short: "매월" },
] as const;

export type CrewEventRecurrence = (typeof CREW_EVENT_RECURRENCES)[number]["id"];

export function isCrewEventRecurrence(value: unknown): value is CrewEventRecurrence {
  return typeof value === "string" && CREW_EVENT_RECURRENCES.some((r) => r.id === value);
}

export function crewEventRecurrenceLabel(value: string | null | undefined): string {
  return CREW_EVENT_RECURRENCES.find((r) => r.id === value)?.label ?? "반복 안 함";
}

/** 월 단위 더하기 — 그 달에 없는 날짜(예: 1/31 → 2월)는 그 달 마지막 날로 맞춘다 */
export function addMonthsClamped(dateKey: string, months: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const nd = Math.min(d, lastDay);
  return `${ny}-${String(nm).padStart(2, "0")}-${String(nd).padStart(2, "0")}`;
}

const RECURRENCE_EXPAND_LIMIT = 2000;

/**
 * 반복 일정을 [rangeStart, rangeEnd] 구간의 실제 날짜들로 펼친다.
 *  · none      : 시작일이 구간 안이면 그 날짜 1개
 *  · weekly    : 시작일부터 7일 간격
 *  · biweekly  : 시작일부터 14일 간격
 *  · monthly   : 시작일과 같은 일(없는 달은 말일)마다 1회
 *  · recurrenceUntil(포함) 이 있으면 그 날짜 이후는 만들지 않는다
 */
export function expandCrewEventRecurrence(
  eventDate: string,
  recurrence: string | null | undefined,
  until: string | null | undefined,
  rangeStart: string,
  rangeEnd: string,
): string[] {
  if (!isDateKey(eventDate) || !isDateKey(rangeStart) || !isDateKey(rangeEnd)) return [];
  const rec: CrewEventRecurrence = isCrewEventRecurrence(recurrence) ? recurrence : "none";
  const untilKey = isDateKey(until ?? "") ? (until as string) : null;
  const hardEnd = untilKey && untilKey < rangeEnd ? untilKey : rangeEnd;
  if (hardEnd < eventDate || hardEnd < rangeStart) return [];
  if (rec === "none") return eventDate >= rangeStart && eventDate <= rangeEnd ? [eventDate] : [];

  const out: string[] = [];
  if (rec === "monthly") {
    for (let k = 0; k < RECURRENCE_EXPAND_LIMIT; k += 1) {
      const key = addMonthsClamped(eventDate, k);
      if (key > hardEnd) break;
      if (key >= rangeStart) out.push(key);
    }
    return out;
  }

  const step = rec === "weekly" ? 7 : 14;
  let k = 0;
  if (rangeStart > eventDate) {
    k = Math.max(0, Math.floor(diffDateKeys(eventDate, rangeStart) / step));
  }
  for (let i = 0; i < RECURRENCE_EXPAND_LIMIT; i += 1) {
    const key = addDaysToDateKey(eventDate, k * step);
    k += 1;
    if (key > hardEnd) break;
    if (key >= rangeStart) out.push(key);
  }
  return out;
}

/** fromDateKey(포함) 이후 첫 회차 날짜 — 지난 시작일의 반복 일정을 D-Day·다가오는 일정에 쓰기 위함 */
export function nextCrewEventOccurrenceOnOrAfter(
  eventDate: string,
  recurrence: string | null | undefined,
  until: string | null | undefined,
  fromDateKey: string,
): string | null {
  if (!isDateKey(eventDate) || !isDateKey(fromDateKey)) return null;
  const rec: CrewEventRecurrence = isCrewEventRecurrence(recurrence) ? recurrence : "none";
  if (rec === "none") return eventDate >= fromDateKey ? eventDate : null;
  const start = fromDateKey > eventDate ? fromDateKey : eventDate;
  const untilKey = isDateKey(until ?? "") ? (until as string) : null;
  if (untilKey && untilKey < start) return null;
  const windowEnd = addDaysToDateKey(start, 400);
  const dates = expandCrewEventRecurrence(eventDate, rec, untilKey, start, windowEnd);
  return dates[0] ?? null;
}

/* ─────────────────────────── 크루 카드 D-Day 설정 ─────────────────────────── */

export type CrewDdaySourceType = "auto" | "event" | "race";

export type CrewDdaySetting = {
  enabled: boolean;
  sourceType: CrewDdaySourceType;
  eventId?: string;
  raceId?: string;
  label?: string;
  targetDate?: string;
};

export const DEFAULT_CREW_DDAY_SETTING: CrewDdaySetting = { enabled: true, sourceType: "auto" };

export function parseCrewDdaySetting(raw: unknown): CrewDdaySetting {
  let value: unknown = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      value = null;
    }
  }
  if (!value || typeof value !== "object") return { ...DEFAULT_CREW_DDAY_SETTING };
  const rec = value as Record<string, unknown>;
  const enabled = rec.enabled !== false;
  const rawSource = typeof rec.sourceType === "string" ? rec.sourceType : "auto";
  let sourceType: CrewDdaySourceType =
    rawSource === "event" || rawSource === "race" || rawSource === "auto" ? rawSource : "auto";
  const eventId = typeof rec.eventId === "string" ? rec.eventId.trim() : "";
  const raceId = typeof rec.raceId === "string" ? rec.raceId.trim() : "";
  if (sourceType === "event" && !eventId) sourceType = "auto";
  if (sourceType === "race" && !raceId) sourceType = "auto";
  const label = typeof rec.label === "string" ? rec.label.trim().slice(0, 80) : "";
  const targetDate = typeof rec.targetDate === "string" && isDateKey(rec.targetDate.trim()) ? rec.targetDate.trim() : "";
  const out: CrewDdaySetting = { enabled, sourceType };
  if (eventId) out.eventId = eventId;
  if (raceId) out.raceId = raceId;
  if (label) out.label = label;
  if (targetDate) out.targetDate = targetDate;
  return out;
}

export type CrewDday = {
  /** 일정·대회 이름 */
  label: string;
  /** YYYY-MM-DD */
  dateKey: string;
  /** 오늘 기준 남은 일수 (>= 0) */
  daysUntil: number;
  /** "D-12" | "D-DAY" */
  ddayText: string;
  /** "D-12 · 창단 정모" */
  text: string;
  sourceType: "event" | "race" | "regular";
  sourceId: string;
  /** 직접 고정(지정 일정·대회) 여부 */
  pinned: boolean;
};

/** 크루 관리 D-Day 설정 UI 에서 고를 수 있는 후보 (다가오는 일정 · 대회) */
export type CrewDdayCandidate = {
  key: string;
  sourceType: "event" | "race" | "regular";
  id: string;
  label: string;
  dateKey: string;
  daysUntil: number;
  sub: string;
  pinned: boolean;
};

export type DdayEventCandidate = { id: string; title: string; dateKey: string; pinned?: boolean };
export type DdayRaceCandidate = { id: string; title: string; dateKey: string };
export type DdayRegularCandidate = { id: string; dateKey: string; label?: string | null };

export function formatDdayText(daysUntil: number): string {
  return daysUntil <= 0 ? "D-DAY" : `D-${daysUntil}`;
}

/**
 * 크루 카드에 띄울 D-Day 계산 — 과거 날짜는 자동 숨김(null), enabled === false 면 null.
 *  · event/race 직접 지정: 그 항목이 다가오는 일정 목록에 없으면(지났거나 삭제됨) null
 *  · auto: 고정 일정(is_pinned_dday)이 있으면 그 일정, 없으면 가장 가까운 일정·대회·정기런
 */
export function resolveCrewDday(input: {
  setting: CrewDdaySetting;
  todayKey: string;
  events: DdayEventCandidate[];
  races: DdayRaceCandidate[];
  regularRuns: DdayRegularCandidate[];
}): CrewDday | null {
  const { setting, todayKey } = input;
  if (!setting.enabled) return null;
  const events = input.events.filter((e) => isDateKey(e.dateKey) && e.dateKey >= todayKey);
  const races = input.races.filter((r) => isDateKey(r.dateKey) && r.dateKey >= todayKey);
  const regularRuns = input.regularRuns.filter((r) => isDateKey(r.dateKey) && r.dateKey >= todayKey);

  const build = (
    sourceType: CrewDday["sourceType"],
    sourceId: string,
    label: string,
    dateKey: string,
    pinned: boolean,
  ): CrewDday | null => {
    const daysUntil = diffDateKeys(todayKey, dateKey);
    if (daysUntil < 0) return null;
    const ddayText = formatDdayText(daysUntil);
    return {
      label,
      dateKey,
      daysUntil,
      ddayText,
      text: `${ddayText} · ${label}`,
      sourceType,
      sourceId,
      pinned,
    };
  };

  if (setting.sourceType === "event" && setting.eventId) {
    const ev = events.find((e) => e.id === setting.eventId);
    if (!ev) return null;
    return build("event", ev.id, ev.title, ev.dateKey, true);
  }
  if (setting.sourceType === "race" && setting.raceId) {
    const rc = races.find((r) => r.id === setting.raceId);
    if (!rc) return null;
    return build("race", rc.id, rc.title, rc.dateKey, true);
  }

  // auto — 고정 일정 우선
  const pinnedEvents = events
    .filter((e) => e.pinned)
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.title.localeCompare(b.title, "ko"));
  if (pinnedEvents[0]) return build("event", pinnedEvents[0].id, pinnedEvents[0].title, pinnedEvents[0].dateKey, true);

  const all: { sourceType: CrewDday["sourceType"]; id: string; label: string; dateKey: string; prio: number }[] = [
    ...events.map((e) => ({ sourceType: "event" as const, id: e.id, label: e.title, dateKey: e.dateKey, prio: 0 })),
    ...races.map((r) => ({ sourceType: "race" as const, id: r.id, label: r.title, dateKey: r.dateKey, prio: 1 })),
    ...regularRuns.map((r) => ({
      sourceType: "regular" as const,
      id: r.id,
      label: (r.label ?? "").trim() || "정기런",
      dateKey: r.dateKey,
      prio: 2,
    })),
  ];
  all.sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.prio - b.prio || a.label.localeCompare(b.label, "ko"));
  const top = all[0];
  if (!top) return null;
  return build(top.sourceType, top.id, top.label, top.dateKey, false);
}

/* ─────────────────────────── 캘린더 표시 모델 ─────────────────────────── */

export type CrewCalendarEventItem = {
  id: string;
  title: string;
  eventType: CrewEventType;
  /** 이 달력에 표시되는 날짜(반복 일정이면 그 회차의 날짜) */
  dateKey: string;
  /** 반복 원본의 시작일 — 수정 폼의 날짜 칸은 이 값 */
  seriesDateKey: string;
  startTime: string | null;
  location: string | null;
  memo: string | null;
  isPinnedDday: boolean;
  /** 정기런 체크박스 — 캘린더에 정기런 배지로 표시 */
  isRegularRun: boolean;
  recurrence: CrewEventRecurrence;
  recurrenceUntil: string | null;
  createdByName: string | null;
  createdBy: string | null;
  /** 일정 카드에 참여 스위치(참여 버튼)를 보여 줄지 — 일정별 참여 옵션(저장값 없으면 유형 기본값) */
  rsvpEnabled: boolean;
  /** 이 일정에 연결된 크루 투표(질문·메뉴·득표·내 선택) — 없으면 null · 공개 캘린더에서는 null */
  poll: CrewVoteItem | null;
  /** 공개 캘린더(/cal/{token}) 비로그인 참여 체크 명단(닉네임만) — 크루원 캘린더에서만 채운다 */
  guestRsvps: CrewGuestRsvp[];
  /** 정기런 일정 참여·출석 상태 — 크루원 캘린더(로그인)에서만 채운다 */
  participation?: CalendarParticipationState | null;
};

/** 크루원 캘린더 출석 관리 체크리스트용 승인 크루원 (공개 캘린더에는 내보내지 않는다) */
export type CrewCalendarMember = {
  id: string;
  name: string;
  crew_role: string;
};

/** 공개 캘린더 비로그인 간편 참여 체크 1건 — 닉네임만(개인정보 없음) */
export type CrewGuestRsvp = { id: string; nickname: string };

/** 캘린더 참여자 명단 1행 — 참여 신청 크루원 이름 · 역할 · 출석 여부 */
export type CrewCalendarParticipantRow = {
  id: string;
  name: string;
  crewRole: string | null;
  attended: boolean;
};

/**
 * 참여 신청 명단 → 화면용 행 목록 (신청 순서 유지 · 중복 id 제거)
 *  · signedUpMemberIds 순서 그대로 · attendedMemberIds 에 있으면 attended=true
 *  · 승인 크루원 목록에서 이름을 못 찾으면(탈퇴·미승인 등) unknownName 으로 대신 표시
 *  · [👥 참여 N명] 버튼을 누르면 뜨는 참여자 명단 모달이 쓴다
 */
export function buildCalendarParticipantList(input: {
  signedUpMemberIds: readonly string[];
  attendedMemberIds?: readonly string[] | null;
  members: readonly CrewCalendarMember[];
  unknownName?: string;
}): CrewCalendarParticipantRow[] {
  const byId = new Map((input.members ?? []).map((m) => [m.id, m]));
  const attended = new Set(input.attendedMemberIds ?? []);
  const unknown = (input.unknownName ?? "").trim() || "크루원";
  const seen = new Set<string>();
  const rows: CrewCalendarParticipantRow[] = [];
  for (const rawId of input.signedUpMemberIds ?? []) {
    const id = String(rawId ?? "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const member = byId.get(id);
    const name = (member?.name ?? "").trim() || unknown;
    rows.push({ id, name, crewRole: member?.crew_role ?? null, attended: attended.has(id) });
  }
  return rows;
}

/** 통합 참여/출석 명단 1행 — 참여 신청 여부(signedUp)까지 함께 들고 있다 */
export type CrewCalendarUnifiedParticipantRow = CrewCalendarParticipantRow & {
  /** 직접 참여 스위치를 눌러 신청했는지 — false 면 운영진이 이름 검색으로 추가(출석 인정)한 크루원 */
  signedUp: boolean;
};

/**
 * 통합 참여/출석 명단 — [👥 참여 N명] 버튼 하나로 여는 명단 모달이 쓴다.
 *  · 참여 신청한 크루원(신청 순서)을 먼저, 이어서 운영진이 출석으로만 추가한 크루원(출석 순서)을 붙인다
 *  · 참여 신청·출석 어느 쪽에도 없으면 명단에 없다
 */
export function buildUnifiedCalendarParticipantList(input: {
  signedUpMemberIds: readonly string[];
  attendedMemberIds?: readonly string[] | null;
  members: readonly CrewCalendarMember[];
  unknownName?: string;
}): CrewCalendarUnifiedParticipantRow[] {
  const byId = new Map((input.members ?? []).map((m) => [m.id, m]));
  const unknown = (input.unknownName ?? "").trim() || "크루원";
  const rows: CrewCalendarUnifiedParticipantRow[] = buildCalendarParticipantList(input).map((row) => ({
    ...row,
    signedUp: true,
  }));
  const seen = new Set(rows.map((row) => row.id));
  for (const rawId of input.attendedMemberIds ?? []) {
    const id = String(rawId ?? "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const member = byId.get(id);
    const name = (member?.name ?? "").trim() || unknown;
    rows.push({ id, name, crewRole: member?.crew_role ?? null, attended: true, signedUp: false });
  }
  return rows;
}

/** 통합 참여/출석 명단 인원 — 참여 신청 ∪ 출석 인정(중복 제외) */
export function countUnifiedParticipants(
  signedUpMemberIds: readonly string[] | null | undefined,
  attendedMemberIds: readonly string[] | null | undefined,
): number {
  const ids = new Set<string>();
  for (const rawId of signedUpMemberIds ?? []) {
    const id = String(rawId ?? "").trim();
    if (id) ids.add(id);
  }
  for (const rawId of attendedMemberIds ?? []) {
    const id = String(rawId ?? "").trim();
    if (id) ids.add(id);
  }
  return ids.size;
}

export type CrewCalendarRaceParticipant = {
  id: string;
  name: string;
  avatarUrl: string | null;
  distances: string[];
};

export type CrewCalendarRaceItem = {
  id: string;
  title: string;
  dateKey: string;
  region: string | null;
  location: string | null;
  distances: string[];
  participants: CrewCalendarRaceParticipant[];
  /** 크루 상단 고정 대회 또는 크루 일정 대회 */
  pinned: boolean;
  source: "signup" | "pinned" | "crew";
};

export type CrewCalendarRegularItem = {
  id: string;
  dateKey: string;
  summary: string;
  time: string | null;
  location: string | null;
  targetDistance: string | null;
  /** 목표 페이스 (예: "5'30\"/km") — 훈련표 정기런 행 · 매주 고정 정기런에서 그대로 가져온다 */
  pace?: string | null;
  /** 정기런 메모 (매주 정기런 고정 설정의 메모) */
  memo?: string | null;
  /** 매주 정기런 고정(조회 시점 가상 전개) — 저장된 행 없이 매주 자동으로 표시되는 정기런 */
  projected?: boolean;
  /** 공개 캘린더 비로그인 참여 체크 명단(닉네임만) — 크루원 캘린더에서만 채운다 */
  guestRsvps: CrewGuestRsvp[];
  /** 정기런 참여·출석 상태 (훈련표 정기런 행 id = 이 항목 id) — 크루원 캘린더에서만 채운다 */
  participation?: CalendarParticipationState;
};

export type CrewCalendarMonth = {
  crewId: string;
  crewName?: string;
  monthKey: string;
  from: string;
  to: string;
  todayKey: string;
  events: CrewCalendarEventItem[];
  races: CrewCalendarRaceItem[];
  regularRuns: CrewCalendarRegularItem[];
  pinnedEventId: string | null;
  canManage: boolean;
  /** 공개 공유 링크(/cal/{token}) 화면 — 개인정보·대회 참가자 없이 일정과 정기런만 */
  publicView?: boolean;
  /** 크루원 캘린더 출석 관리 체크리스트용 승인 크루원 목록 (크루원 캘린더에서만) */
  members?: CrewCalendarMember[];
};

export type CrewCalendarDayCell = {
  dateKey: string;
  day: number;
  weekday: number;
  inMonth: boolean;
  isToday: boolean;
  isPast: boolean;
};

export const CALENDAR_WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;

export function isCalendarMonthKey(value: string | null | undefined): value is string {
  return Boolean(value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value));
}

export function monthKeyOfDateKey(dateKey: string): string {
  return dateKey.slice(0, 7);
}

export function monthRangeOf(monthKey: string): { start: string; end: string } {
  const [y, m] = monthKey.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${monthKey}-01`, end: `${monthKey}-${String(lastDay).padStart(2, "0")}` };
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function monthTitle(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return `${y}년 ${m}월`;
}

/** 월간 달력 6주(42칸) 셀 — 일요일 시작 · 항상 42칸이라 달을 바꿔도 달력 높이가 변하지 않는다 */
export function buildCalendarCells(monthKey: string, todayKey: string): CrewCalendarDayCell[] {
  const [y, m] = monthKey.split("-").map(Number);
  const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const gridStart = new Date(Date.UTC(y, m - 1, 1 - firstWeekday));
  const cells: CrewCalendarDayCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(gridStart.getTime() + i * 86_400_000);
    const dateKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    cells.push({
      dateKey,
      day: d.getUTCDate(),
      weekday: d.getUTCDay(),
      inMonth: dateKey.slice(0, 7) === monthKey,
      isToday: dateKey === todayKey,
      isPast: dateKey < todayKey,
    });
  }
  return cells;
}

/** 참가 크루원 이름 요약 — "홍길동" / "홍길동, 김철수" / "홍길동 외 2명" */
export function raceParticipantsSummary(participants: { name: string }[]): string {
  const names = participants.map((p) => p.name.trim()).filter(Boolean);
  if (names.length === 0) return "";
  if (names.length <= 2) return names.join(", ");
  return `${names[0]} 외 ${names.length - 1}명`;
}

/** 대회 상세 문구 — "홍길동 외 2명 · 2027 서울마라톤 (풀)" */
export function raceSummaryLine(race: {
  title: string;
  distances: string[];
  participants: { name: string; distances?: string[] }[];
}): string {
  const parts: string[] = [];
  const names = raceParticipantsSummary(race.participants);
  if (names) parts.push(names);
  parts.push(race.title.trim());
  const distSet: string[] = [];
  for (const d of [
    ...race.distances,
    ...race.participants.flatMap((p) => p.distances ?? []),
  ]) {
    const v = d.trim();
    if (v && !distSet.includes(v)) distSet.push(v);
  }
  const distText = distSet.join("/");
  const base = parts.join(" · ");
  return distText ? `${base} (${distText})` : base;
}
