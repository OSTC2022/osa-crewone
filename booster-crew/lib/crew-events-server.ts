/**
 * 크루원(CrewOne) — 크루방 캘린더 · 크루 카드 D-Day 서버 로더
 *  · loadCrewCalendarMonth : 한 달치 캘린더 데이터 (크루 일정 + 크루원 대회 참가 + 정기런)
 *  · loadCrewDdayContext   : 크루 관리(/crew) D-Day 설정 UI 용 — 현재 설정·계산된 D-Day·선택 후보
 *  · loadCrewDdayMap       : 크루 디렉터리(광장·홈 크루 카드) 용 — 모든 크루의 카드 D-Day 일괄 계산
 *  · 크루원 대회 참가 자동 연동: crew_shared_marathon_signups(공용 대회 신청) · crew_marathon_signups(크루 대회 신청)
 *  · 정기런: crew_training_days.is_regular_run
 */
import {
  expandCrewEventRecurrence,
  isCrewEventRecurrence,
  isCrewEventType,
  monthRangeOf,
  nextCrewEventOccurrenceOnOrAfter,
  parseCrewDdaySetting,
  resolveCrewDday,
  type CrewCalendarEventItem,
  type CrewCalendarMember,
  type CrewCalendarMonth,
  type CrewCalendarRaceItem,
  type CrewCalendarRaceParticipant,
  type CrewCalendarRegularItem,
  type CrewDday,
  type CrewDdayCandidate,
  type CrewDdaySetting,
  type CrewEventRecurrence,
  type CrewGuestRsvp,
} from "@/lib/crew-events";
import {
  buildParticipationState,
  sortMembersByRole,
  type ParticipationAttendanceRow,
  type ParticipationSignupRow,
} from "@/lib/crew-attendance-sync";
import { parseCrewCardCustomization } from "@/lib/crew-card-custom";
import {
  parseCrewEventOptionsMap,
  resolveEventPollId,
  resolveEventRsvpEnabled,
} from "@/lib/crew-event-options";
import type { CrewVoteItem } from "@/lib/crew-votes";
import { loadCrewVotes } from "@/lib/crew-votes-server";
import {
  hasRecurringRegularRun,
  isRegularRunScheduledOn,
  nextRegularRunDateOnOrAfter,
  projectRegularRunCalendarDates,
  regularRunHeadline,
  resolveRegularRunDayContent,
} from "@/lib/crew-regular-run";
import { loadAllCrewRegularRunSchedules, loadCrewRegularRunSchedule } from "@/lib/crew-regular-run-server";
import { getCrewApprovedMembers } from "@/lib/crew-memberships";
import { getMembersByCrew } from "@/lib/data";
import { diffDateKeys, isDateKey, todayKstDateKey } from "@/lib/kst";
import { sharedSignupHasCrewColumn } from "@/lib/shared-marathon-data";
import { isSharedScopeToken, resolveSharedSignupScope } from "@/lib/shared-marathon-scope";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";

type MemberLite = { id: string; name: string; avatarUrl: string | null };

type SharedMarathonLite = {
  id: string;
  title: string | null;
  event_date: string | null;
  region: string | null;
  location_label: string | null;
  distances: string[] | null;
  status: string | null;
  is_hidden: boolean | null;
};

type SharedSignupJoinRow = {
  event_id: string;
  member_id: string;
  /** 마이그레이션 067 이후에만 select 된다 — 없으면 undefined(스코프 토큰 모드) */
  crew_id?: string | null;
  distances: string[] | null;
  event: SharedMarathonLite | SharedMarathonLite[] | null;
};

type PinnedMarathonJoinRow = {
  crew_id?: string;
  event_id: string;
  event: SharedMarathonLite | SharedMarathonLite[] | null;
};

function unwrapEvent(raw: SharedSignupJoinRow["event"]): SharedMarathonLite | null {
  if (!raw) return null;
  return Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

const STANDARD_DISTANCE_ORDER = ["풀", "하프", "10km", "5km"] as const;

/** 종목 문자열 정리 — "full"·"풀코스" → "풀", "half" → "하프" (표시용 한글 통일) */
export function normalizeCalendarDistances(value: unknown): string[] {
  let raw: unknown = value;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      raw = JSON.parse(trimmed);
    } catch {
      raw = trimmed.split(/[,|/·]+/);
    }
  }
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    // 참여 스코프 토큰(@crew:<id> · @square)은 종목이 아니다
    if (isSharedScopeToken(item)) continue;
    const key = item.trim().toLowerCase().replace(/\s+/g, "");
    if (!key) continue;
    let label = item.trim();
    if (key === "full" || key === "풀" || key === "풀코스" || key === "풀마라톤") label = "풀";
    else if (key === "half" || key === "하프" || key === "하프코스" || key === "하프마라톤") label = "하프";
    else if (key === "5k" || key === "5km") label = "5km";
    else if (key === "10k" || key === "10km") label = "10km";
    if (!out.includes(label)) out.push(label);
  }
  const standards = STANDARD_DISTANCE_ORDER.filter((d) => out.includes(d));
  const extras = out.filter((d) => !(STANDARD_DISTANCE_ORDER as readonly string[]).includes(d));
  return [...standards, ...extras];
}

function isCancelledOrHidden(ev: SharedMarathonLite | null): boolean {
  if (!ev) return true;
  if (ev.is_hidden === true) return true;
  if ((ev.status ?? "").toLowerCase() === "cancelled") return true;
  if (!(ev.title ?? "").trim()) return true;
  return false;
}

async function loadMemberLites(crewId: string): Promise<MemberLite[]> {
  const members = await getMembersByCrew(crewId).catch(() => []);
  return members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatar_url ?? null }));
}

/**
 * 크루 관련 대회 항목 — 크루원 참가 신청(공용 대회 · 크루 대회) + 크루 고정 대회
 *  · range 가 있으면 그 날짜 범위(YYYY-MM-DD)만
 */
async function loadCrewRaceItems(
  crewId: string,
  members: MemberLite[],
  range?: { from: string; to: string },
): Promise<CrewCalendarRaceItem[]> {
  const db = getDb();
  const memberById = new Map(members.map((m) => [m.id, m]));
  const memberIds = members.map((m) => m.id);
  const hasCrewColumn = await sharedSignupHasCrewColumn();
  const sharedSignupSelect = hasCrewColumn
    ? "event_id, member_id, crew_id, distances, created_at, event:crew_shared_marathons(id, title, event_date, region, location_label, distances, status, is_hidden)"
    : "event_id, member_id, distances, created_at, event:crew_shared_marathons(id, title, event_date, region, location_label, distances, status, is_hidden)";

  const [signupsRes, pinsRes, crewEventsRes] = await Promise.all([
    memberIds.length > 0
      ? db
          .from("crew_shared_marathon_signups")
          .select(sharedSignupSelect)
          .in("member_id", memberIds)
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] as SharedSignupJoinRow[], error: null }),
    db
      .from("crew_pinned_marathons")
      .select(
        "event_id, event:crew_shared_marathons(id, title, event_date, region, location_label, distances, status, is_hidden)",
      )
      .eq("crew_id", crewId),
    db
      .from("crew_marathon_events")
      .select("id, title, event_date, location_label, region, distances, is_hidden")
      .eq("crew_id", crewId)
      .eq("is_hidden", false),
  ]);
  if (signupsRes.error) console.error("[crew-events] shared signups", signupsRes.error.message);
  if (pinsRes.error) console.error("[crew-events] pinned marathons", pinsRes.error.message);
  if (crewEventsRes.error) console.error("[crew-events] crew marathon events", crewEventsRes.error.message);

  const raceById = new Map<string, CrewCalendarRaceItem>();

  const ensureRace = (
    ev: SharedMarathonLite,
    source: CrewCalendarRaceItem["source"],
    pinned: boolean,
  ): CrewCalendarRaceItem | null => {
    if (isCancelledOrHidden(ev)) return null;
    const dateKey = String(ev.event_date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
    if (range && (dateKey < range.from || dateKey > range.to)) return null;
    let item = raceById.get(ev.id);
    if (!item) {
      item = {
        id: ev.id,
        title: (ev.title ?? "").trim(),
        dateKey,
        region: (ev.region ?? "").trim() || null,
        location: (ev.location_label ?? "").trim() || null,
        distances: normalizeCalendarDistances(ev.distances),
        participants: [],
        pinned,
        source,
      };
      raceById.set(ev.id, item);
    } else {
      if (pinned) item.pinned = true;
      if (item.source !== "signup" && source === "signup") item.source = source;
    }
    return item;
  };

  // 1) 크루원 참가 신청 (공용 대회) — 이 크루방 스코프로 참여한 신청만 (다른 크루·광장 참여는 이 크루 캘린더에 나오지 않는다)
  for (const row of ((signupsRes.data ?? []) as SharedSignupJoinRow[])) {
    const member = memberById.get(row.member_id);
    if (!member) continue;
    if (resolveSharedSignupScope(row, null) !== crewId) continue;
    const ev = unwrapEvent(row.event);
    if (!ev) continue;
    const item = ensureRace(ev, "signup", false);
    if (!item) continue;
    if (!item.participants.some((p) => p.id === member.id)) {
      const distances = normalizeCalendarDistances(row.distances);
      item.participants.push({ id: member.id, name: member.name, avatarUrl: member.avatarUrl, distances });
    }
  }

  // 2) 크루 상단 고정 대회 (참가 신청이 없어도 표시)
  for (const row of ((pinsRes.data ?? []) as PinnedMarathonJoinRow[])) {
    const ev = unwrapEvent(row.event);
    if (!ev) continue;
    ensureRace(ev, "pinned", true);
  }

  // 3) 크루 자체 대회 일정 (crew_marathon_events) + 참가 신청 (crew_marathon_signups)
  const crewEvents = ((crewEventsRes.data ?? []) as {
    id: string;
    title: string | null;
    event_date: string | null;
    location_label: string | null;
    region: string | null;
    distances: string[] | null;
  }[]).filter((e) => (e.title ?? "").trim());
  if (crewEvents.length > 0) {
    const eventIds = crewEvents.map((e) => e.id);
    const { data: crewSignups } = await db
      .from("crew_marathon_signups")
      .select("event_id, member_id, distances")
      .in("event_id", eventIds)
      .order("created_at", { ascending: true });
    const participantsByEvent = new Map<string, CrewCalendarRaceParticipant[]>();
    for (const row of ((crewSignups ?? []) as { event_id: string; member_id: string; distances: unknown }[])) {
      const member = memberById.get(row.member_id);
      if (!member) continue;
      const list = participantsByEvent.get(row.event_id) ?? [];
      if (!list.some((p) => p.id === member.id)) {
        list.push({
          id: member.id,
          name: member.name,
          avatarUrl: member.avatarUrl,
          distances: normalizeCalendarDistances(row.distances),
        });
      }
      participantsByEvent.set(row.event_id, list);
    }
    for (const e of crewEvents) {
      const dateKey = String(e.event_date ?? "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
      if (range && (dateKey < range.from || dateKey > range.to)) continue;
      const participants = participantsByEvent.get(e.id) ?? [];
      raceById.set(e.id, {
        id: e.id,
        title: (e.title ?? "").trim(),
        dateKey,
        region: (e.region ?? "").trim() || null,
        location: (e.location_label ?? "").trim() || null,
        distances: normalizeCalendarDistances(e.distances),
        participants,
        pinned: true,
        source: "crew",
      });
    }
  }

  return [...raceById.values()].sort(
    (a, b) => a.dateKey.localeCompare(b.dateKey) || a.title.localeCompare(b.title, "ko"),
  );
}

/** 한 달치 크루방 캘린더 데이터
 *  · 반복 일정은 원본 1행을 이 달의 날짜들로 펼쳐서 events 에 넣는다(같은 id · dateKey 는 회차 날짜, seriesDateKey 는 시작일)
 *  · opts.publicView: 공개 공유 링크(/cal/{token}) — 크루원 이름·대회 참가자·작성자 등 개인정보를 모두 뺀다
 */
export async function loadCrewCalendarMonth(
  crew: Pick<CrewRow, "id" | "card_customization"> & { name?: string | null },
  rawMonthKey: string | null | undefined,
  opts?: {
    canManage?: boolean;
    publicView?: boolean;
    viewerMemberId?: string | null;
    /** 기준 오늘 날짜(YYYY-MM-DD) — 공유 캘린더가 방문자 국가 시간대(예: UTC+8)로 넘긴다. 없으면 KST */
    todayKey?: string;
  },
): Promise<CrewCalendarMonth> {
  const db = getDb();
  const publicView = opts?.publicView === true;
  const viewerMemberId = publicView ? null : (opts?.viewerMemberId ?? null);
  const todayKey = opts?.todayKey && isDateKey(opts.todayKey) ? opts.todayKey : todayKstDateKey();
  const monthKey = /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonthKey ?? "") ? (rawMonthKey as string) : todayKey.slice(0, 7);
  const { start: from, end: to } = monthRangeOf(monthKey);
  // 일정별 참여 옵션(참여 버튼 · 연결 투표 id) — crews.card_customization.calendarEventOptions (새 DB 컬럼 없음)
  const eventOptionMap = parseCrewEventOptionsMap(crew.card_customization);

  const [members, eventsRes, regularRes, regularRunLoad] = await Promise.all([
    publicView ? Promise.resolve([] as MemberLite[]) : loadMemberLites(crew.id),
    // 반복 일정은 시작일이 이 달보다 이전이어도 이 달에 회차가 있을 수 있어 event_date <= 말일 까지 읽고 JS에서 펼친다
    db
      .from("crew_events")
      .select("*")
      .eq("crew_id", crew.id)
      .lte("event_date", to)
      .order("event_date", { ascending: true })
      .order("created_at", { ascending: true }),
    // 이 달의 모든 훈련표 행 — 정기런 카드(regularRuns)와, 참여 버튼을 켠 일반 일정의 참여·출석 상태(day_id)에 함께 쓴다
    db
      .from("crew_training_days")
      .select(
        "id, schedule_date, training_summary, training_time, location_label, target_distance, target_pace, is_regular_run, is_hidden",
      )
      .eq("crew_id", crew.id)
      .gte("schedule_date", from)
      .lte("schedule_date", to)
      .order("schedule_date", { ascending: true }),
    // 매주 정기런 고정 설정 — 저장된 행이 없는 고정 요일은 이 달의 날짜로 가상 전개한다
    loadCrewRegularRunSchedule(crew.id),
  ]);
  if (eventsRes.error) console.error("[crew-events] month events", eventsRes.error.message);
  if (regularRes.error) console.error("[crew-events] month regular runs", regularRes.error.message);

  const races = publicView ? [] : await loadCrewRaceItems(crew.id, members, { from, to });
  const memberNameById = new Map(members.map((m) => [m.id, m.name]));

  /* ── 정기런 참여·출석 상태 (크루원 캘린더 전용) ──
   *   · 훈련표 정기런 행(crew_training_days.is_regular_run) 하나를 훈련표·캘린더·출석체크가 같이 본다
   *   · 참여 신청(crew_training_signups) · 출석 인정(crew_attendance_records.status='attended')을 day_id 로 묶어 계산
   *   · 공개 캘린더(publicView)에는 내보내지 않는다 */
  type RegularRow = {
    id: string;
    schedule_date: string;
    training_summary: string | null;
    training_time: string | null;
    location_label: string | null;
    target_distance: string | null;
    target_pace: string | null;
    is_regular_run?: boolean | null;
    is_hidden?: boolean | null;
  };
  type EventRow = {
    id: string;
    title: string;
    event_type: string;
    event_date: string;
    start_time: string | null;
    location: string | null;
    memo: string | null;
    is_pinned_dday: boolean;
    is_regular_run?: boolean | null;
    recurrence?: string | null;
    recurrence_until?: string | null;
    created_by: string | null;
  };
  const allTrainingRows = (regularRes.data ?? []) as RegularRow[];
  // 정기런 카드(regularRuns)는 기존과 같이 is_regular_run=true · 숨김 아님 행만
  const regularRows = allTrainingRows.filter((row) => row.is_regular_run === true && row.is_hidden !== true);
  const regularDayIdByDate = new Map<string, string>();
  for (const row of regularRows) {
    const dateKey = String(row.schedule_date ?? "").slice(0, 10);
    if (dateKey) regularDayIdByDate.set(dateKey, row.id);
  }
  // 참여 버튼을 켠 일반 일정(번개 등)은 그 날짜의 훈련표 행(숨김 아님)을 참여·출석 상태(day_id)로 쓴다
  const anyDayIdByDate = new Map<string, string>();
  for (const row of allTrainingRows) {
    if (row.is_hidden === true) continue;
    const dateKey = String(row.schedule_date ?? "").slice(0, 10);
    if (dateKey && !anyDayIdByDate.has(dateKey)) anyDayIdByDate.set(dateKey, row.id);
  }

  const rawEventRows = (eventsRes.data ?? []) as EventRow[];
  // 이 달 회차가 있는 일정 중 참여 버튼이 켜진 일반 일정의 날짜 → 그 날짜 훈련표 행 id 도 함께 읽는다
  const participationDayIds = new Set<string>(regularRows.map((row) => row.id));
  // 일정에 연결된 투표 id — 크루원 캘린더에서만 불러온다
  const eventPollIds = new Set<string>();
  if (!publicView) {
    const participationDates = new Set<string>();
    for (const row of rawEventRows) {
      const rsvpEnabled = resolveEventRsvpEnabled(eventOptionMap, row.id, row.event_type, row.is_regular_run === true);
      const pollId = resolveEventPollId(eventOptionMap, row.id);
      if (pollId) eventPollIds.add(pollId);
      if (!rsvpEnabled || row.is_regular_run === true) continue;
      const seriesDateKey = String(row.event_date ?? "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(seriesDateKey)) continue;
      const recurrence: CrewEventRecurrence = isCrewEventRecurrence(row.recurrence) ? row.recurrence : "none";
      const untilRaw = row.recurrence_until ? String(row.recurrence_until).slice(0, 10) : null;
      const recurrenceUntil = recurrence !== "none" && untilRaw && /^\d{4}-\d{2}-\d{2}$/.test(untilRaw) ? untilRaw : null;
      for (const dateKey of expandCrewEventRecurrence(seriesDateKey, recurrence, recurrenceUntil, from, to)) {
        participationDates.add(dateKey);
      }
    }
    for (const dateKey of participationDates) {
      const dayId = anyDayIdByDate.get(dateKey);
      if (dayId) participationDayIds.add(dayId);
    }
  }
  let signupRows: ParticipationSignupRow[] = [];
  let attendanceRows: ParticipationAttendanceRow[] = [];
  let calendarMembers: CrewCalendarMember[] = [];
  let pollById = new Map<string, CrewVoteItem>();
  if (!publicView) {
    const regularDayIds = Array.from(participationDayIds);
    const [signupsRes, attendanceRes, approvedMembers, linkedVotes] = await Promise.all([
      regularDayIds.length > 0
        ? db
            .from("crew_training_signups")
            .select("crew_id, day_id, member_id")
            .eq("crew_id", crew.id)
            .in("day_id", regularDayIds)
        : Promise.resolve({ data: [] as ParticipationSignupRow[], error: null }),
      regularDayIds.length > 0
        ? db
            .from("crew_attendance_records")
            .select("crew_id, schedule_id, member_id, status")
            .eq("crew_id", crew.id)
            .eq("status", "attended")
            .in("schedule_id", regularDayIds)
        : Promise.resolve({ data: [] as ParticipationAttendanceRow[], error: null }),
      viewerMemberId ? getCrewApprovedMembers(crew.id).catch(() => []) : Promise.resolve([]),
      eventPollIds.size > 0
        ? loadCrewVotes(crew.id, viewerMemberId ?? "", {
            isCrewAdmin: opts?.canManage === true,
            onlyIds: Array.from(eventPollIds),
          }).catch(() => [] as CrewVoteItem[])
        : Promise.resolve([] as CrewVoteItem[]),
    ]);
    pollById = new Map(linkedVotes.map((vote) => [vote.id, vote]));
    if (signupsRes.error) console.error("[crew-events] month regular signups", signupsRes.error.message);
    if (attendanceRes.error) console.error("[crew-events] month regular attendance", attendanceRes.error.message);
    signupRows = (signupsRes.data ?? []) as ParticipationSignupRow[];
    attendanceRows = (attendanceRes.data ?? []) as ParticipationAttendanceRow[];
    if (viewerMemberId) {
      calendarMembers = sortMembersByRole(
        approvedMembers.map((m) => ({ id: m.id, name: m.name, crew_role: m.crew_role ?? "member" })),
      );
    }
  }
  const participationForDay = (dayId: string | null) =>
    buildParticipationState({
      crewId: crew.id,
      dayId,
      viewerMemberId,
      signups: signupRows,
      attendance: attendanceRows,
    });

  // 공개 캘린더 비로그인 참여 체크(RSVP) 명단 — 크루원 화면에서만 일정·정기런 카드에 붙여 보여 준다(056 migration)
  const guestRsvpsByKey = new Map<string, CrewGuestRsvp[]>();
  if (!publicView) {
    const { data: rsvpRows, error: rsvpErr } = await db
      .from("crew_event_rsvps")
      .select("id, target_type, event_id, training_day_id, occurrence_date, nickname")
      .eq("crew_id", crew.id)
      .gte("occurrence_date", from)
      .lte("occurrence_date", to)
      .order("created_at", { ascending: true });
    if (rsvpErr) console.error("[crew-events] month rsvps", rsvpErr.message);
    for (const row of (rsvpRows ?? []) as {
      id: string;
      target_type: string;
      event_id: string | null;
      training_day_id: string | null;
      occurrence_date: string;
      nickname: string;
    }[]) {
      const targetId = row.target_type === "event" ? row.event_id : row.training_day_id;
      if (!targetId) continue;
      const key = `${row.target_type}:${targetId}:${String(row.occurrence_date ?? "").slice(0, 10)}`;
      const list = guestRsvpsByKey.get(key) ?? [];
      list.push({ id: row.id, nickname: row.nickname });
      guestRsvpsByKey.set(key, list);
    }
  }

  const events: CrewCalendarEventItem[] = [];
  for (const row of rawEventRows) {
    const seriesDateKey = String(row.event_date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(seriesDateKey)) continue;
    const recurrence: CrewEventRecurrence = isCrewEventRecurrence(row.recurrence) ? row.recurrence : "none";
    const untilRaw = row.recurrence_until ? String(row.recurrence_until).slice(0, 10) : null;
    const recurrenceUntil = recurrence !== "none" && untilRaw && /^\d{4}-\d{2}-\d{2}$/.test(untilRaw) ? untilRaw : null;
    const occurrenceDates = expandCrewEventRecurrence(seriesDateKey, recurrence, recurrenceUntil, from, to);
    const isRegularRun = row.is_regular_run === true;
    const rsvpEnabled = resolveEventRsvpEnabled(eventOptionMap, row.id, row.event_type, isRegularRun);
    const pollId = publicView ? null : resolveEventPollId(eventOptionMap, row.id);
    const poll = pollId ? pollById.get(pollId) ?? null : null;
    for (const dateKey of occurrenceDates) {
      events.push({
        id: row.id,
        title: row.title,
        eventType: isCrewEventType(row.event_type) ? row.event_type : "기타",
        dateKey,
        seriesDateKey,
        startTime: (row.start_time ?? "").trim() || null,
        location: (row.location ?? "").trim() || null,
        memo: (row.memo ?? "").trim() || null,
        isPinnedDday: row.is_pinned_dday === true,
        isRegularRun,
        recurrence,
        recurrenceUntil,
        createdBy: publicView ? null : row.created_by ?? null,
        createdByName: publicView || !row.created_by ? null : memberNameById.get(row.created_by) ?? null,
        guestRsvps: publicView ? [] : guestRsvpsByKey.get(`event:${row.id}:${dateKey}`) ?? [],
        rsvpEnabled,
        poll,
        // 참여 버튼이 켜진 일정은 그 날짜의 훈련표 행과 이어 참여·출석 상태를 그대로 보여 준다(행이 없으면 dayId null)
        //  · 정기런 일정은 기존처럼 정기런 행(is_regular_run=true)만 본다
        //  · 일반 일정(번개 등)은 참여 신청 때 만들어진 그 날짜 훈련표 행(숨김 아님)을 본다
        participation:
          !publicView && rsvpEnabled
            ? participationForDay(
                isRegularRun
                  ? regularDayIdByDate.get(dateKey) ?? null
                  : anyDayIdByDate.get(dateKey) ?? null,
              )
            : null,
      });
    }
  }
  events.sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.title.localeCompare(b.title, "ko"));

  // 같은 날 정기런 일정(crew_events.is_regular_run)이 있으면 훈련표 정기런 카드와 중복 표시하지 않는다 (크루원 캘린더에서만)
  //  · 그 일정 카드가 같은 정기런 행의 참여·출석 상태를 그대로 보여 주므로 참여 버튼도 그쪽에 있다
  const regularRunEventDates = new Set(
    publicView ? [] : events.filter((ev) => ev.isRegularRun).map((ev) => ev.dateKey),
  );

  // 매주 정기런 고정 — 조회 시점 가상 전개. 이미 실제 정기런 행이나 '정기런' 크루 일정이 있는 날은 두 번 띄우지 않는다
  const regularRunSchedule = regularRunLoad.schedule;
  const regularRuns: CrewCalendarRegularItem[] = regularRows
    .filter((row) => {
      const dateKey = String(row.schedule_date ?? "").slice(0, 10);
      return publicView || !regularRunEventDates.has(dateKey);
    })
    .map((row) => {
      const dateKey = String(row.schedule_date ?? "").slice(0, 10);
      // 예전 정기런 행에 빈 시간·장소가 남아 있어도 매주 정기런 설정의 기본값을 채워 보여 준다
      const resolved =
        hasRecurringRegularRun(regularRunSchedule) && isRegularRunScheduledOn(regularRunSchedule, dateKey)
          ? resolveRegularRunDayContent({ ...row, is_regular_run: true }, regularRunSchedule)
          : null;
      return {
        id: row.id,
        dateKey,
        summary: resolved ? resolved.training_summary.trim() : (row.training_summary ?? "").trim(),
        time: resolved ? resolved.training_time : (row.training_time ?? "").trim() || null,
        location: resolved ? resolved.location_label || null : (row.location_label ?? "").trim() || null,
        targetDistance: resolved ? resolved.target_distance || null : (row.target_distance ?? "").trim() || null,
        pace: resolved ? resolved.target_pace || null : (row.target_pace ?? "").trim() || null,
        guestRsvps: publicView ? [] : guestRsvpsByKey.get(`regular:${row.id}:${dateKey}`) ?? [],
        participation: publicView ? undefined : participationForDay(row.id),
      };
    });
  if (hasRecurringRegularRun(regularRunSchedule)) {
    const realRegularDates = regularRuns.map((run) => run.dateKey);
    const regularEventDates = events.filter((ev) => ev.isRegularRun).map((ev) => ev.dateKey);
    const headline = regularRunHeadline(regularRunSchedule);
    for (const dateKey of projectRegularRunCalendarDates(regularRunSchedule, from, to, {
      realRegularDates,
      regularEventDates,
    })) {
      regularRuns.push({
        id: `recurring:${crew.id}:${dateKey}`,
        dateKey,
        summary: headline,
        time: regularRunSchedule.time,
        location: regularRunSchedule.location || null,
        targetDistance: regularRunSchedule.repeatTraining ? regularRunSchedule.targetDistance || null : null,
        pace: regularRunSchedule.repeatTraining ? regularRunSchedule.targetPace || null : null,
        memo: regularRunSchedule.memo || null,
        projected: true,
        guestRsvps: [],
      });
    }
    regularRuns.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  }

  const pinnedEventId = events.find((e) => e.isPinnedDday)?.id ?? null;

  return {
    crewId: crew.id,
    crewName: crew.name ?? undefined,
    monthKey,
    from,
    to,
    todayKey,
    events,
    races,
    regularRuns,
    pinnedEventId,
    canManage: opts?.canManage === true,
    publicView,
    members: publicView ? [] : calendarMembers,
  };
}

export type CrewDdayContext = {
  setting: CrewDdaySetting;
  dday: CrewDday | null;
  candidates: CrewDdayCandidate[];
  todayKey: string;
};

/** 크루 관리(/crew) D-Day 설정 UI 용 — 현재 설정 · 계산된 D-Day · 고를 수 있는 다가오는 일정/대회 후보 */
export async function loadCrewDdayContext(
  crew: Pick<CrewRow, "id" | "card_customization">,
): Promise<CrewDdayContext> {
  const db = getDb();
  const todayKey = todayKstDateKey();
  const setting = parseCrewDdaySetting(parseCrewCardCustomization(crew.card_customization).ddaySetting);

  const [members, eventsRes, regularRes, regularRunLoad] = await Promise.all([
    loadMemberLites(crew.id),
    db
      .from("crew_events")
      .select("id, title, event_date, is_pinned_dday, is_regular_run, recurrence, recurrence_until")
      .eq("crew_id", crew.id)
      // 다가오는 일정 + 지난 시작일의 반복 일정(다음 회차가 오늘 이후일 수 있음)
      .or(`recurrence.neq.none,event_date.gte.${todayKey}`)
      .order("event_date", { ascending: true })
      .order("created_at", { ascending: true }),
    db
      .from("crew_training_days")
      .select("id, schedule_date, training_summary")
      .eq("crew_id", crew.id)
      .eq("is_regular_run", true)
      .eq("is_hidden", false)
      .gte("schedule_date", todayKey)
      .order("schedule_date", { ascending: true })
      .limit(10),
    loadCrewRegularRunSchedule(crew.id),
  ]);
  if (eventsRes.error) console.error("[crew-events] dday events", eventsRes.error.message);
  if (regularRes.error) console.error("[crew-events] dday regular runs", regularRes.error.message);

  const upcomingRaces = await loadCrewRaceItems(crew.id, members, { from: todayKey, to: "9999-12-31" });

  type DdayEventRow = {
    id: string;
    title: string;
    event_date: string;
    is_pinned_dday: boolean;
    is_regular_run?: boolean | null;
    recurrence?: string | null;
    recurrence_until?: string | null;
  };
  const events = ((eventsRes.data ?? []) as DdayEventRow[])
    .map((row) => {
      const startDate = String(row.event_date ?? "").slice(0, 10);
      const recurrence: CrewEventRecurrence = isCrewEventRecurrence(row.recurrence) ? row.recurrence : "none";
      const until = row.recurrence_until ? String(row.recurrence_until).slice(0, 10) : null;
      const dateKey = nextCrewEventOccurrenceOnOrAfter(startDate, recurrence, until, todayKey);
      if (!dateKey) return null;
      return {
        id: row.id,
        title: row.title,
        dateKey,
        pinned: row.is_pinned_dday === true,
        isRegularRun: row.is_regular_run === true,
      };
    })
    .filter(
      (e): e is { id: string; title: string; dateKey: string; pinned: boolean; isRegularRun: boolean } => e !== null,
    )
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.title.localeCompare(b.title, "ko"));
  const regularRuns = ((regularRes.data ?? []) as { id: string; schedule_date: string; training_summary: string | null }[]).map(
    (row) => ({
      id: row.id,
      dateKey: String(row.schedule_date ?? "").slice(0, 10),
      label: (row.training_summary ?? "").trim() || "정기런",
    }),
  );
  // 매주 정기런 고정 — 다음 회차를 정기런 후보로 보탠다 (이미 실제 정기런 행·정기런 일정이 있는 날은 건너뜀)
  const regularRunSchedule = regularRunLoad.schedule;
  if (hasRecurringRegularRun(regularRunSchedule)) {
    const nextDate = nextRegularRunDateOnOrAfter(regularRunSchedule, todayKey);
    const covered =
      nextDate != null &&
      (regularRuns.some((r) => r.dateKey === nextDate) ||
        events.some((e) => e.isRegularRun && e.dateKey === nextDate));
    if (nextDate && !covered) {
      regularRuns.push({
        id: `recurring:${crew.id}:${nextDate}`,
        dateKey: nextDate,
        label: regularRunHeadline(regularRunSchedule),
      });
      regularRuns.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    }
  }

  const dday = resolveCrewDday({
    setting,
    todayKey,
    events,
    races: upcomingRaces.map((r) => ({ id: r.id, title: r.title, dateKey: r.dateKey })),
    regularRuns,
  });

  const candidates: CrewDdayCandidate[] = [];
  for (const e of events) {
    candidates.push({
      key: `event:${e.id}`,
      sourceType: "event",
      id: e.id,
      label: e.title,
      dateKey: e.dateKey,
      daysUntil: diffDateKeys(todayKey, e.dateKey),
      sub: `크루 일정${e.pinned ? " · 고정됨" : ""}`,
      pinned: e.pinned,
    });
  }
  for (const r of upcomingRaces) {
    const names = r.participants.map((p) => p.name);
    const summary = names.length === 0 ? "크루 대회" : names.length <= 2 ? names.join(", ") : `${names[0]} 외 ${names.length - 1}명`;
    candidates.push({
      key: `race:${r.id}`,
      sourceType: "race",
      id: r.id,
      label: r.title,
      dateKey: r.dateKey,
      daysUntil: diffDateKeys(todayKey, r.dateKey),
      sub: summary,
      pinned: false,
    });
  }
  candidates.sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.label.localeCompare(b.label, "ko"));

  return { setting, dday, candidates, todayKey };
}

/* ─────────────────────────── 크루 디렉터리(광장·홈 크루 카드) 용 일괄 D-Day ─────────────────────────── */

export type DdayMapMember = { id: string; crew_id: string | null };

/**
 * 승인 크루 전체의 크루 카드 D-Day 를 한 번에 계산한다 (광장 크루 탐색 · 홈 다른 크루 카드).
 *  · 카드 꾸미기(crews.card_customization.ddaySetting) + 다가오는 크루 일정 · 대회 참가 · 정기런
 *  · 공용 대회 참가 D-Day 후보는 그 참여의 스코프 크루(crew_id / 스코프 토큰)에만 붙는다
 *    — 다른 크루·광장 참여가 이 크루 카드에 섞이지 않는다 (members·memberCrews 인자는 호출부 호환용으로 유지)
 */
export async function loadCrewDdayMap(
  crewRows: { id: string; card_customization?: unknown }[],
  _members: DdayMapMember[],
  _memberCrews?: Map<string, string[]>,
): Promise<Map<string, CrewDday | null>> {
  const out = new Map<string, CrewDday | null>();
  if (crewRows.length === 0) return out;
  try {
    const db = getDb();
    const todayKey = todayKstDateKey();
    const crewIds = new Set(crewRows.map((c) => c.id));
    const hasCrewColumn = await sharedSignupHasCrewColumn();
    const ddaySignupSelect = hasCrewColumn
      ? "event_id, member_id, crew_id, distances, event:crew_shared_marathons(id, title, event_date, status, is_hidden)"
      : "event_id, member_id, distances, event:crew_shared_marathons(id, title, event_date, status, is_hidden)";

    const [eventsRes, regularRes, signupsRes, pinsRes, crewRaceRes, regularRunSchedules] = await Promise.all([
      db
        .from("crew_events")
        .select("id, crew_id, title, event_date, is_pinned_dday, is_regular_run, recurrence, recurrence_until")
        .or(`recurrence.neq.none,event_date.gte.${todayKey}`),
      db
        .from("crew_training_days")
        .select("id, crew_id, schedule_date, training_summary")
        .eq("is_regular_run", true)
        .eq("is_hidden", false)
        .gte("schedule_date", todayKey),
      db.from("crew_shared_marathon_signups").select(ddaySignupSelect),
      db
        .from("crew_pinned_marathons")
        .select("crew_id, event_id, event:crew_shared_marathons(id, title, event_date, status, is_hidden)"),
      db
        .from("crew_marathon_events")
        .select("id, crew_id, title, event_date, is_hidden")
        .eq("is_hidden", false)
        .gte("event_date", todayKey),
      // 매주 정기런 고정 설정 일괄 조회 (크루별 key prefix)
      loadAllCrewRegularRunSchedules(),
    ]);
    if (eventsRes.error) console.error("[crew-events] dday map events", eventsRes.error.message);
    if (regularRes.error) console.error("[crew-events] dday map regular", regularRes.error.message);
    if (signupsRes.error) console.error("[crew-events] dday map signups", signupsRes.error.message);
    if (pinsRes.error) console.error("[crew-events] dday map pins", pinsRes.error.message);
    if (crewRaceRes.error) console.error("[crew-events] dday map crew races", crewRaceRes.error.message);

    const eventsByCrew = new Map<string, { id: string; title: string; dateKey: string; pinned: boolean }[]>();
    const regularEventDatesByCrew = new Map<string, Set<string>>();
    for (const row of ((eventsRes.data ?? []) as {
      id: string;
      crew_id: string;
      title: string;
      event_date: string;
      is_pinned_dday: boolean;
      is_regular_run?: boolean | null;
      recurrence?: string | null;
      recurrence_until?: string | null;
    }[])) {
      if (!crewIds.has(row.crew_id)) continue;
      const startDate = String(row.event_date ?? "").slice(0, 10);
      const recurrence: CrewEventRecurrence = isCrewEventRecurrence(row.recurrence) ? row.recurrence : "none";
      const until = row.recurrence_until ? String(row.recurrence_until).slice(0, 10) : null;
      const dateKey = nextCrewEventOccurrenceOnOrAfter(startDate, recurrence, until, todayKey);
      if (!dateKey) continue;
      if (row.is_regular_run === true) {
        const dates = regularEventDatesByCrew.get(row.crew_id) ?? new Set<string>();
        dates.add(dateKey);
        regularEventDatesByCrew.set(row.crew_id, dates);
      }
      const list = eventsByCrew.get(row.crew_id) ?? [];
      list.push({
        id: row.id,
        title: row.title,
        dateKey,
        pinned: row.is_pinned_dday === true,
      });
      eventsByCrew.set(row.crew_id, list);
    }

    const regularByCrew = new Map<string, { id: string; dateKey: string; label: string }[]>();
    for (const row of ((regularRes.data ?? []) as { id: string; crew_id: string; schedule_date: string; training_summary: string | null }[])) {
      if (!crewIds.has(row.crew_id)) continue;
      const list = regularByCrew.get(row.crew_id) ?? [];
      list.push({
        id: row.id,
        dateKey: String(row.schedule_date ?? "").slice(0, 10),
        label: (row.training_summary ?? "").trim() || "정기런",
      });
      regularByCrew.set(row.crew_id, list);
    }

    // 매주 정기런 고정 — 크루마다 다음 회차 하나를 정기런 후보로 보탠다 (실제 행·정기런 일정이 이미 있는 날은 건너뜀)
    for (const crew of crewRows) {
      const schedule = regularRunSchedules.get(crew.id);
      if (!schedule || !hasRecurringRegularRun(schedule)) continue;
      const nextDate = nextRegularRunDateOnOrAfter(schedule, todayKey);
      if (!nextDate) continue;
      const list = regularByCrew.get(crew.id) ?? [];
      if (list.some((r) => r.dateKey === nextDate)) continue;
      if (regularEventDatesByCrew.get(crew.id)?.has(nextDate)) continue;
      list.push({ id: `recurring:${crew.id}:${nextDate}`, dateKey: nextDate, label: regularRunHeadline(schedule) });
      regularByCrew.set(crew.id, list);
    }

    const racesByCrew = new Map<string, { id: string; title: string; dateKey: string }[]>();
    const addRace = (crewId: string, race: { id: string; title: string; dateKey: string }) => {
      if (!crewIds.has(crewId)) return;
      const list = racesByCrew.get(crewId) ?? [];
      if (!list.some((r) => r.id === race.id)) list.push(race);
      racesByCrew.set(crewId, list);
    };

    // 대회 참가 D-Day 후보는 그 참여가 속한 스코프 크루에만 (다른 크루·광장 참여가 이 크루 카드에 섞이지 않는다)
    for (const row of ((signupsRes.data ?? []) as unknown as SharedSignupJoinRow[])) {
      const ev = unwrapEvent(row.event);
      if (isCancelledOrHidden(ev) || !ev) continue;
      const dateKey = String(ev.event_date ?? "").slice(0, 10);
      if (dateKey < todayKey) continue;
      const scopeCrewId = resolveSharedSignupScope(row, null);
      if (!scopeCrewId) continue;
      addRace(scopeCrewId, { id: ev.id, title: (ev.title ?? "").trim(), dateKey });
    }
    for (const row of ((pinsRes.data ?? []) as PinnedMarathonJoinRow[])) {
      const ev = unwrapEvent(row.event);
      if (isCancelledOrHidden(ev) || !ev) continue;
      const dateKey = String(ev.event_date ?? "").slice(0, 10);
      if (dateKey < todayKey) continue;
      if (row.crew_id) addRace(row.crew_id, { id: ev.id, title: (ev.title ?? "").trim(), dateKey });
    }
    for (const row of ((crewRaceRes.data ?? []) as { id: string; crew_id: string; title: string | null; event_date: string }[])) {
      const dateKey = String(row.event_date ?? "").slice(0, 10);
      if (dateKey < todayKey || !(row.title ?? "").trim()) continue;
      addRace(row.crew_id, { id: row.id, title: (row.title ?? "").trim(), dateKey });
    }

    for (const crew of crewRows) {
      const setting = parseCrewDdaySetting(parseCrewCardCustomization(crew.card_customization).ddaySetting);
      out.set(
        crew.id,
        resolveCrewDday({
          setting,
          todayKey,
          events: eventsByCrew.get(crew.id) ?? [],
          races: racesByCrew.get(crew.id) ?? [],
          regularRuns: regularByCrew.get(crew.id) ?? [],
        }),
      );
    }
  } catch (error) {
    console.error("[crew-events] loadCrewDdayMap", error instanceof Error ? error.message : error);
  }
  return out;
}

/** crews.card_customization 원본(JSONB)에 ddaySetting 만 갈아 끼운 새 객체 */
export function withDdaySetting(rawCustomization: unknown, setting: CrewDdaySetting): Record<string, unknown> {
  let base: Record<string, unknown> = {};
  if (rawCustomization && typeof rawCustomization === "object" && !Array.isArray(rawCustomization)) {
    base = { ...(rawCustomization as Record<string, unknown>) };
  } else if (typeof rawCustomization === "string") {
    try {
      const parsed = JSON.parse(rawCustomization);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) base = { ...(parsed as Record<string, unknown>) };
    } catch {
      base = {};
    }
  }
  base.ddaySetting = setting;
  return base;
}
