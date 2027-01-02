import { todayKstDateKey } from "@/lib/kst";
import {
  canRemoveAttendanceOnSignupCancel,
  planAutoAttendanceOnSignup,
  planManagerAttendanceToggle,
  type AttendanceRecordLike,
} from "@/lib/crew-attendance-sync";
import { expandCrewEventRecurrence, isCrewEventRecurrence } from "@/lib/crew-events";
import { parseCrewEventOptionsMap, resolveEventRsvpEnabled } from "@/lib/crew-event-options";
import { getCrewApprovedMembers, isApprovedMemberOfCrew } from "@/lib/crew-memberships";
import {
  decideRegularRunDay,
  hasRecurringRegularRun,
  isRegularRunDefaultContent,
  isRegularRunScheduledOn,
  isRegularRunWeekday,
  needsRegularRunDefaults,
  normalizeCrewRegularRunSetting,
  regularRunDefaultContent,
  resolveRegularRunDayContent,
  trainingWeekdayOfDateKey,
  withAutoCreatedDates,
  withSkippedDate,
  type CrewRegularRunSchedule,
} from "@/lib/crew-regular-run";
import { loadCrewRegularRunSchedule, saveCrewRegularRunSchedule } from "@/lib/crew-regular-run-server";
import { invalidateTtlCache } from "@/lib/server-cache";
import { getDb } from "@/lib/supabase";
import {
  decodePresetSnapshotDays,
  encodePresetSnapshotDays,
  isPresetSnapshotDays,
  normalizeMapLinkInput,
  normalizeTrainingPresetInput,
  parseSmartTrainingTimes,
  type TrainingPresetView,
} from "@/lib/training-input";
import {
  TRAINING_WEEKDAY_LABELS,
  addDays,
  buildWeekPayload,
  formatDateShort,
  formatDateWithWeekdayLabel,
  formatWeekRangeLabel,
  getMondayKeyForDateKey,
  isTrainingDayVotable,
  mergeDaysIntoWeek,
  normalizeDateKey,
  normalizeSnapshotDays,
  normalizeTrainingTime,
  resolveTrainingMapHref,
  trainingDayHasContent,
  type TrainingDayInput,
  type TrainingDayView,
  type TrainingMemberOption,
  type TrainingPlaceView,
  type TrainingSignup,
  type TrainingSnapshotView,
  type TrainingWeekBundle,
  type TrainingWeekday,
} from "@/lib/training-shared";
import type {
  CrewMemberRow,
  CrewRow,
  CrewTrainingDayRow,
  CrewTrainingPlaceRow,
  CrewTrainingSignupRow,
  CrewTrainingSnapshotRow,
} from "@/lib/types";
import { withCrewAvatarProxyOne } from "@/lib/avatar-proxy-server";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

type SignupJoinRow = CrewTrainingSignupRow & {
  member: { name: string } | { name: string }[] | null;
};

export function isCrewManager(
  member: (Pick<CrewMemberRow, "crew_role"> & { platform_role?: string | null }) | null | undefined,
): boolean {
  // 크루장·운영진 + 플랫폼 총관리자(platform_role 'admin') — 총관리자는 어느 크루든 관리할 수 있다
  return Boolean(
    member &&
      (member.crew_role === "owner" || member.crew_role === "manager" || member.platform_role === "admin"),
  );
}

/** 크루 공유 코드(초대 코드)로 크루 찾기 — 주간 훈련표 공유 링크 /t/{code}/{week} 에서 사용 */
export async function findCrewByInviteCode(rawCode: string): Promise<CrewRow | null> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  if (!code) return null;
  const db = getDb();
  const { data } = await db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("invite_code", code).maybeSingle();
  return (await withCrewAvatarProxyOne((data as CrewRow | null) ?? null)) as CrewRow | null;
}

/** 크루 id 로 크루 찾기 — 라이브 트래킹 공유 링크(/live/{key}) 처럼 crew_id 만 있는 곳에서 크루 엠블럼·이름을 읽을 때 사용 */
export async function findCrewById(rawId: string): Promise<CrewRow | null> {
  const id = rawId.trim();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = getDb();
  const { data } = await db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("id", id).maybeSingle();
  return (await withCrewAvatarProxyOne((data as CrewRow | null) ?? null)) as CrewRow | null;
}

function memberNameOf(raw: SignupJoinRow["member"]): string {
  if (!raw) return "크루원";
  const name = Array.isArray(raw) ? raw[0]?.name : raw.name;
  return typeof name === "string" && name.trim() ? name.trim() : "크루원";
}

function signupView(row: SignupJoinRow): TrainingSignup {
  return {
    member_id: row.member_id,
    member_name: memberNameOf(row.member),
    signed_at: row.created_at,
  };
}

function toDayInput(row: CrewTrainingDayRow): TrainingDayInput {
  return {
    weekday: row.weekday as TrainingWeekday,
    schedule_date: normalizeDateKey(row.schedule_date),
    training_summary: row.training_summary ?? "",
    training_time: row.training_time ?? null,
    target_distance: row.target_distance ?? "",
    target_pace: row.target_pace ?? "",
    location_label: row.location_label ?? "",
    map_url: row.map_url ?? "",
    is_hidden: Boolean(row.is_hidden),
    is_regular_run: Boolean(row.is_regular_run),
  };
}

function sortMembers(rows: CrewMemberRow[]): TrainingMemberOption[] {
  const order: Record<string, number> = { owner: 0, manager: 1, member: 2 };
  return rows
    .map((m) => ({ id: m.id, name: m.name, crew_role: m.crew_role }))
    .sort((a, b) => (order[a.crew_role] ?? 3) - (order[b.crew_role] ?? 3) || a.name.localeCompare(b.name, "ko"));
}

async function fetchDaySignups(crewId: string, dayId: string): Promise<TrainingSignup[]> {
  const db = getDb();
  const { data, error } = await db
    .from("crew_training_signups")
    .select("id, crew_id, day_id, schedule_date, weekday, member_id, created_at, member:crew_members(name)")
    .eq("crew_id", crewId)
    .eq("day_id", dayId)
    .order("created_at", { ascending: true });
  if (error) {
    console.error("[crew-training] fetchDaySignups", error.message);
    return [];
  }
  return ((data ?? []) as SignupJoinRow[]).map(signupView);
}

/** 이 정기런 일정의 출석 인정 크루원 id 목록 (status='attended' · crew_id 격리) */
async function fetchDayAttendanceIds(crewId: string, dayId: string): Promise<string[]> {
  const db = getDb();
  const { data, error } = await db
    .from("crew_attendance_records")
    .select("member_id")
    .eq("crew_id", crewId)
    .eq("schedule_id", dayId)
    .eq("status", "attended");
  if (error) {
    console.error("[crew-training] fetchDayAttendanceIds", error.message);
    return [];
  }
  return Array.from(new Set(((data ?? []) as { member_id: string }[]).map((r) => r.member_id)));
}

/**
 * 정기런 참여 신청 → 자동 출석 인정 (source = 'rsvp').
 *  · 판정 규칙은 lib/crew-attendance-sync.ts 의 planAutoAttendanceOnSignup 한곳에서 한다
 *  · 이미 기록이 있으면 그대로 둔다 — 운영진이 출석 취소(status 'absent')한 기록이 참여 버튼 때문에 되살아나지 않게.
 */
async function acceptRsvpAttendance(crewId: string, day: CrewTrainingDayRow, memberId: string): Promise<void> {
  if (!day.is_regular_run) return;
  const db = getDb();
  const { data: existing, error } = await db
    .from("crew_attendance_records")
    .select("id, status")
    .eq("crew_id", crewId)
    .eq("schedule_id", day.id)
    .eq("member_id", memberId)
    .maybeSingle();
  if (error) {
    console.error("[crew-training] rsvp attendance lookup", error.message);
    return;
  }
  const plan = planAutoAttendanceOnSignup({
    crewId,
    day,
    memberId,
    existing: (existing as { id?: string; status?: string } | null) ?? null,
    nowIso: new Date().toISOString(),
  });
  if (plan.kind !== "insert") return;
  const { error: insertError } = await db.from("crew_attendance_records").insert(plan.record);
  if (insertError && insertError.code !== "23505") {
    console.error("[crew-training] rsvp attendance insert", insertError.message);
  }
}

/** 참여 취소 → 참여 신청으로 자동 인정된 출석만 정리 (운영진 수동 인정·취소는 유지 · 다른 크루·회원 기록 불변) */
async function withdrawRsvpAttendance(crewId: string, dayId: string, memberId: string): Promise<void> {
  const db = getDb();
  const { data, error } = await db
    .from("crew_attendance_records")
    .select("id, crew_id, schedule_id, member_id, status, source")
    .eq("crew_id", crewId)
    .eq("schedule_id", dayId)
    .eq("member_id", memberId);
  if (error) {
    console.error("[crew-training] rsvp attendance lookup for withdraw", error.message);
    return;
  }
  const removableIds = ((data ?? []) as AttendanceRecordLike[])
    .filter((record) => canRemoveAttendanceOnSignupCancel({ record, crewId, dayId, memberId }))
    .map((record) => String(record.id ?? ""))
    .filter(Boolean);
  if (removableIds.length === 0) return;
  const { error: deleteError } = await db
    .from("crew_attendance_records")
    .delete()
    .eq("crew_id", crewId)
    .in("id", removableIds);
  if (deleteError) console.error("[crew-training] rsvp attendance delete", deleteError.message);
}

export async function loadTrainingWeekBundle(
  crew: CrewRow,
  viewer: CrewMemberRow | null,
  weekStartInput?: string | null,
): Promise<TrainingWeekBundle> {
  // viewer === null : 비로그인 공개 미리보기(공유 링크 /t/{code}/{week}) — 일정·참여 인원수만 공개, 참여자 이름·멤버 목록·편집 데이터는 숨긴다
  const guest = viewer === null;
  const db = getDb();
  const todayKey = todayKstDateKey();
  const rawDate = normalizeDateKey(weekStartInput) ?? todayKey;
  const weekStart = getMondayKeyForDateKey(rawDate);
  const weekLabel = formatWeekRangeLabel(weekStart);
  const dates = TRAINING_WEEKDAY_LABELS.map((_, i) => addDays(weekStart, i));

  const [daysRes, signupsRes, attendanceRes, snapsRes, placesRes, membersRes, prevRes, recentDaysRes, regularRunLoad] = await Promise.all([
    db.from("crew_training_days").select("*").eq("crew_id", crew.id).in("schedule_date", dates),
    db
      .from("crew_training_signups")
      .select("id, crew_id, day_id, schedule_date, weekday, member_id, created_at, member:crew_members(name)")
      .eq("crew_id", crew.id)
      .in("schedule_date", dates)
      .order("created_at", { ascending: true }),
    // 정기런 출석 인정 — 이번 주 날짜에 승인된 출석 기록
    db
      .from("crew_attendance_records")
      .select("schedule_id, member_id")
      .eq("crew_id", crew.id)
      .eq("status", "attended")
      .in("attended_date", dates),
    db
      .from("crew_training_snapshots")
      .select("*")
      .eq("crew_id", crew.id)
      .order("saved_at", { ascending: false })
      .limit(40),
    db
      .from("crew_training_places")
      .select("*")
      .eq("crew_id", crew.id)
      .order("saved_at", { ascending: false })
      .limit(40),
    // 다중 크루(crew_memberships) 기준 승인 크루원
    getCrewApprovedMembers(crew.id).then((rows) => ({ data: rows, error: null })),
    // 직전 작성 주 — 이번 주 시작일 이전의 가장 최근 훈련일
    db
      .from("crew_training_days")
      .select("schedule_date")
      .eq("crew_id", crew.id)
      .lt("schedule_date", weekStart)
      .order("schedule_date", { ascending: false })
      .limit(1),
    // 최근에 작성된 훈련일 전체 — [지난 훈련 불러오기] 목록을 최신 날짜순으로 보여 주기 위함
    db
      .from("crew_training_days")
      .select("*")
      .eq("crew_id", crew.id)
      .order("schedule_date", { ascending: false })
      .limit(400),
    // 매주 정기런 고정 설정 — 저장된 행이 없는 요일은 조회 시점에 가상으로 채워 훈련표에 보여 준다
    loadCrewRegularRunSchedule(crew.id),
  ]);

  if (daysRes.error) console.error("[crew-training] load days", daysRes.error.message);
  if (signupsRes.error) console.error("[crew-training] load signups", signupsRes.error.message);
  if (attendanceRes.error) console.error("[crew-training] load attendance", attendanceRes.error.message);
  if (snapsRes.error) console.error("[crew-training] load snapshots", snapsRes.error.message);
  if (placesRes.error) console.error("[crew-training] load places", placesRes.error.message);
  if (recentDaysRes.error) console.error("[crew-training] load recent days", recentDaysRes.error.message);

  const dayRows = (daysRes.data ?? []) as CrewTrainingDayRow[];
  const dayByDate = new Map(dayRows.map((row) => [String(row.schedule_date).slice(0, 10), row]));
  const signupRows = (signupsRes.data ?? []) as SignupJoinRow[];
  const signupsByDate = new Map<string, TrainingSignup[]>();
  for (const row of signupRows) {
    const key = String(row.schedule_date).slice(0, 10);
    const list = signupsByDate.get(key) ?? [];
    list.push(signupView(row));
    signupsByDate.set(key, list);
  }
  const attendedByDayId = new Map<string, string[]>();
  for (const row of (attendanceRes.data ?? []) as { schedule_id: string; member_id: string }[]) {
    const list = attendedByDayId.get(row.schedule_id) ?? [];
    if (!list.includes(row.member_id)) list.push(row.member_id);
    attendedByDayId.set(row.schedule_id, list);
  }

  const days: TrainingDayView[] = TRAINING_WEEKDAY_LABELS.map((label, i) => {
    const date = dates[i];
    const row = dayByDate.get(date);
    const signups = signupsByDate.get(date) ?? [];
    if (!row) {
      return {
        id: null,
        weekday: i as TrainingWeekday,
        weekday_label: label,
        schedule_date: date,
        schedule_date_label: formatDateWithWeekdayLabel(date),
        training_summary: "",
        training_time: null,
        target_distance: "",
        target_pace: "",
        location_label: "",
        map_url: "",
        is_hidden: false,
        is_regular_run: false,
        map_href: null,
        signup_count: 0,
        signups: [],
        is_signed_up: false,
        attended_member_ids: [],
      };
    }
    const input = toDayInput(row);
    return {
      ...input,
      id: row.id,
      weekday_label: label,
      schedule_date: date,
      schedule_date_label: formatDateWithWeekdayLabel(date),
      map_href: resolveTrainingMapHref({ map_url: input.map_url, location_label: input.location_label }),
      signup_count: signups.length,
      // 비로그인 공개 미리보기에는 참여자 이름을 내보내지 않는다(인원수만)
      signups: guest ? [] : signups,
      is_signed_up: viewer ? signups.some((s) => s.member_id === viewer.id) : false,
      attended_member_ids: guest ? [] : (attendedByDayId.get(row.id) ?? []),
    };
  });

  // 매주 정기런 고정 전개 — 저장된 행이 없는 고정 요일은 가상 정기런으로 채우고,
  // 같은 날 일반 훈련이 있으면 덮지 않고 병기(alongside), 이번 주 휴런은 skip 으로 표시한다.
  const regularRun = regularRunLoad.schedule;
  /** 지난 주·최근 주 목록 불러오기에서도 정기런 행의 빈 기본값(시간·장소·지도 링크)을 설정 기본값으로 보충한다 */
  const fillRegularRunDefaults = (day: TrainingDayInput): TrainingDayInput => {
    const dateKey = day.schedule_date ?? "";
    if (!hasRecurringRegularRun(regularRun) || !day.is_regular_run || !isRegularRunScheduledOn(regularRun, dateKey)) {
      return day;
    }
    const content = resolveRegularRunDayContent(day, regularRun);
    return { ...day, ...content };
  };
  const daysWithRegularRun: TrainingDayView[] = days.map((day) => {
    if (!hasRecurringRegularRun(regularRun)) {
      return day.is_regular_run ? { ...day, regular_run_customized: false } : day;
    }
    const dateKey = day.schedule_date ?? "";
    const row = dayByDate.get(dateKey) ?? null;
    const decision = decideRegularRunDay(regularRun, dateKey, row);
    switch (decision.kind) {
      case "virtual": {
        const content = decision.content;
        return {
          ...day,
          training_summary: content.training_summary,
          training_time: content.training_time,
          target_distance: content.target_distance,
          target_pace: content.target_pace,
          location_label: content.location_label,
          map_url: content.map_url,
          is_hidden: false,
          is_regular_run: true,
          map_href: resolveTrainingMapHref({
            map_url: content.map_url,
            location_label: content.location_label,
          }),
          is_projected_regular_run: true,
          regular_run_skipped: false,
          regular_run_alongside: null,
          regular_run_customized: false,
        };
      }
      case "skip":
        return { ...day, regular_run_skipped: true, regular_run_alongside: null };
      case "override": {
        // 예전에 만들어져 빈 시간·장소·지도 링크·메모만 남은 정기런 행도 설정 기본값을 채워 보여 준다
        //  · 사용자가 그 주에 직접 넣은 값(비어 있지 않은 칸)은 그대로 둔다
        const content = resolveRegularRunDayContent(day, regularRun);
        return {
          ...day,
          training_summary: content.training_summary,
          training_time: content.training_time,
          target_distance: content.target_distance,
          target_pace: content.target_pace,
          location_label: content.location_label,
          map_url: content.map_url,
          map_href: resolveTrainingMapHref({
            map_url: content.map_url,
            location_label: content.location_label,
          }),
          regular_run_skipped: false,
          regular_run_alongside: null,
          regular_run_customized: decision.customized,
        };
      }
      case "alongside":
        return { ...day, regular_run_skipped: false, regular_run_alongside: decision.hint };
      default:
        return day;
    }
  });

  // 직전 작성 주
  let previousWritten: TrainingWeekBundle["previousWritten"] = null;
  const latestPrevDate = prevRes.data?.[0]?.schedule_date
    ? String(prevRes.data[0].schedule_date).slice(0, 10)
    : null;
  if (latestPrevDate) {
    const prevWeekStart = getMondayKeyForDateKey(latestPrevDate);
    const prevDates = TRAINING_WEEKDAY_LABELS.map((_, i) => addDays(prevWeekStart, i));
    const { data: prevDaysData, error: prevDaysError } = await db
      .from("crew_training_days")
      .select("*")
      .eq("crew_id", crew.id)
      .in("schedule_date", prevDates);
    if (prevDaysError) console.error("[crew-training] load prev days", prevDaysError.message);
    const prevDays = ((prevDaysData ?? []) as CrewTrainingDayRow[])
      .map(toDayInput)
      .map(fillRegularRunDefaults)
      .filter((day) => trainingDayHasContent(day) || day.is_hidden);
    if (prevDays.length > 0) {
      previousWritten = {
        weekStart: prevWeekStart,
        weekLabel: formatWeekRangeLabel(prevWeekStart),
        days: prevDays,
      };
    }
  }

  // 최근 작성된 훈련 주차 목록 (최신 날짜순) — 날짜/주를 골라 현재 주에 불러오기
  const recentGroups = new Map<string, TrainingDayInput[]>();
  for (const row of (recentDaysRes.data ?? []) as CrewTrainingDayRow[]) {
    const dateKey = normalizeDateKey(row.schedule_date);
    if (!dateKey) continue;
    const input = fillRegularRunDefaults(toDayInput(row));
    if (!trainingDayHasContent(input) && !input.is_hidden) continue;
    const ws = getMondayKeyForDateKey(dateKey);
    const list = recentGroups.get(ws) ?? [];
    list.push(input);
    recentGroups.set(ws, list);
  }
  const recentWeeks = [...recentGroups.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 16)
    .map(([ws, list]) => ({
      weekStart: ws,
      weekLabel: formatWeekRangeLabel(ws),
      days: list.slice().sort((a, b) => a.weekday - b.weekday),
    }));

  const snapshotRows = (snapsRes.data ?? []) as CrewTrainingSnapshotRow[];
  const toSnapshotView = (row: CrewTrainingSnapshotRow): TrainingSnapshotView => ({
    id: row.id,
    name: row.name,
    week_start_date: row.week_start_date ? String(row.week_start_date).slice(0, 10) : null,
    is_template: Boolean(row.is_template),
    days: normalizeSnapshotDays(row.days),
    saved_at: row.saved_at,
  });
  // 훈련 프리셋(내용·스케줄)은 같은 crew_training_snapshots 테이블의 is_template 행을 마커 객체로 구분해 보관한다
  const presetRows = snapshotRows.filter((row) => row.is_template && isPresetSnapshotDays(row.days));
  const presets: TrainingPresetView[] = presetRows
    .map(toPresetView)
    .filter((preset): preset is TrainingPresetView => preset !== null);
  const templates = snapshotRows
    .filter((row) => row.is_template && !isPresetSnapshotDays(row.days))
    .map(toSnapshotView);
  const weekSnapshots = snapshotRows
    .filter((row) => !row.is_template)
    .map(toSnapshotView)
    .filter((snap) => snap.days.some((day) => trainingDayHasContent(day)))
    .slice(0, 8);

  const places: TrainingPlaceView[] = ((placesRes.data ?? []) as CrewTrainingPlaceRow[]).map((row) => ({
    id: row.id,
    location_label: row.location_label ?? "",
    map_url: row.map_url ?? "",
    saved_at: row.saved_at,
  }));

  const members = sortMembers((membersRes.data ?? []) as CrewMemberRow[]);

  return {
    crewId: crew.id,
    crewName: crew.name,
    crewCode: crew.invite_code ?? "",
    weekStart,
    weekLabel,
    currentWeekStart: getMondayKeyForDateKey(todayKey),
    isCurrentWeek: weekStart === getMondayKeyForDateKey(todayKey),
    days: daysWithRegularRun,
    // 비로그인 미리보기 — 그 주 일정만 보여 주고 지난 주차·라이브러리는 내보내지 않는다
    previousWritten: guest ? null : previousWritten,
    recentWeeks: guest ? [] : recentWeeks,
    library: guest ? { weekSnapshots: [], templates: [], places: [], presets: [] } : { weekSnapshots, templates, places, presets },
    canEdit: viewer ? isCrewManager(viewer) : false,
    members: guest ? [] : members,
    viewerMemberId: viewer?.id ?? "",
    viewerName: viewer?.name ?? "",
    regularRun,
  };
}

export type TrainingResult<T = Record<string, unknown>> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

const TIME_FORMAT_ERROR = "시간은 HH:MM 형식으로 입력해 주세요. (예: 1730 → 17:30)";
const TIME_RANGE_ERROR = "시간은 00:00~23:59 범위로 입력해 주세요.";
const MAP_LINK_ERROR = "지도 링크는 https:// 주소로 입력해 주세요. (예: https://map.naver.com/...)";

function toPresetView(row: CrewTrainingSnapshotRow): TrainingPresetView | null {
  const decoded = decodePresetSnapshotDays(row.days);
  if (!decoded) return null;
  return {
    id: row.id,
    kind: decoded.kind,
    name: row.name,
    title: decoded.title,
    training_summary: decoded.training_summary,
    training_time: decoded.training_time,
    target_distance: decoded.target_distance,
    target_pace: decoded.target_pace,
    location_label: decoded.location_label,
    map_url: decoded.map_url,
    memo: decoded.memo,
    repeat_training: decoded.repeat_training,
    saved_at: row.saved_at,
  };
}

/** 저장 전 원본 요일 초안의 시간·지도 링크 검사 — 잘못된 값이면 저장하지 않고 알린다 */
function validateRawTrainingDays(rawDays: unknown): { ok: true } | { ok: false; error: string } {
  if (!Array.isArray(rawDays)) return { ok: true };
  for (const item of rawDays) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const rawTime = typeof row.training_time === "string" ? row.training_time.trim() : "";
    if (rawTime) {
      const parsed = parseSmartTrainingTimes(rawTime);
      if (!parsed.ok) return { ok: false, error: parsed.code === "range" ? TIME_RANGE_ERROR : TIME_FORMAT_ERROR };
    }
    const rawMap = typeof row.map_url === "string" ? row.map_url.trim() : "";
    if (rawMap) {
      const check = normalizeMapLinkInput(rawMap);
      if (!check.ok) return { ok: false, error: MAP_LINK_ERROR };
    }
  }
  return { ok: true };
}

function weekFingerprint(day: { training_summary?: string | null; is_hidden?: boolean | null }): string {
  return `${(day.training_summary ?? "").trim()}|${day.is_hidden ? "1" : "0"}`;
}

/** 주간 훈련표 저장 (크루장·운영진) + 그 주 자동 스냅샷 보관 */
export async function saveTrainingWeek(
  crewId: string,
  actor: CrewMemberRow,
  weekStartInput: string | null | undefined,
  rawDays: unknown,
): Promise<TrainingResult<{ weekStart: string }>> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 훈련표를 수정할 수 있습니다." };
  }
  const weekStartRaw = normalizeDateKey(weekStartInput) ?? todayKstDateKey();
  const weekStart = getMondayKeyForDateKey(weekStartRaw);
  const dates = TRAINING_WEEKDAY_LABELS.map((_, i) => addDays(weekStart, i));
  const rawCheck = validateRawTrainingDays(rawDays);
  if (!rawCheck.ok) return { ok: false, error: rawCheck.error };

  // 클라이언트 초안 → 7요일 정규화 (날짜는 서버가 주차 기준으로 고정)
  const loaded = Array.isArray(rawDays)
    ? normalizeSnapshotDays(
        (rawDays as unknown[]).map((item) => ({
          ...(item as Record<string, unknown>),
        })),
      )
    : [];
  const merged = mergeDaysIntoWeek(loaded, weekStart).map((day) => ({
    ...day,
    schedule_date: addDays(weekStart, day.weekday),
  }));
  const payload = buildWeekPayload(merged);

  // 매주 정기런 고정 — 가상 정기런 기본값 그대로인 날은 실제 행을 만들지 않는다(설정을 바꾸면 다음 주에도 바로 반영)
  const { schedule: regularRun } = await loadCrewRegularRunSchedule(crewId);
  for (const day of payload) {
    // 정기런 요일의 정기런 행 — 비어 있는 칸(시간·장소·지도 링크·메모)은 저장 때도 설정 기본값으로 채운다
    if (day.schedule_date && day.is_regular_run && hasRecurringRegularRun(regularRun) && isRegularRunScheduledOn(regularRun, day.schedule_date)) {
      const resolved = resolveRegularRunDayContent(day, regularRun);
      day.training_summary = resolved.training_summary;
      day.training_time = resolved.training_time;
      day.target_distance = resolved.target_distance;
      day.target_pace = resolved.target_pace;
      day.location_label = resolved.location_label;
      day.map_url = resolved.map_url;
    }
    const mapCheck = normalizeMapLinkInput(day.map_url);
    if (!mapCheck.ok) return { ok: false, error: MAP_LINK_ERROR };
    day.map_url = mapCheck.value;
  }

  const db = getDb();
  const { data: existingData, error: existingError } = await db
    .from("crew_training_days")
    .select("*")
    .eq("crew_id", crewId)
    .in("schedule_date", dates);
  if (existingError) {
    console.error("[crew-training] save existing", existingError.message);
    return { ok: false, error: "훈련표를 저장하지 못했습니다." };
  }
  const existingByDate = new Map(
    ((existingData ?? []) as CrewTrainingDayRow[]).map((row) => [String(row.schedule_date).slice(0, 10), row]),
  );

  const now = new Date().toISOString();
  const upserts: Array<Record<string, unknown>> = [];
  const datesToDelete: string[] = [];
  const changedDayIds: string[] = [];

  for (const day of payload) {
    const date = day.schedule_date!;
    const existing = existingByDate.get(date);
    if (
      hasRecurringRegularRun(regularRun) &&
      isRegularRunScheduledOn(regularRun, date) &&
      isRegularRunDefaultContent(day, regularRun)
    ) {
      // 가상 정기런을 그대로 둔 날 — 기존 행이 있으면 유지하고, 없으면 새로 만들지 않는다
      //  · 다만 기존 정기런 행이 비어 있는 기본값(시간·장소·지도 링크·메모)을 갖고 있으면 기본값으로 채워 둔다
      //    (참여·출석 기록은 그대로 — 내용 지문이 같아 초기화하지 않는다)
      if (existing && existing.is_regular_run === true && needsRegularRunDefaults(existing, regularRun)) {
        const resolved = resolveRegularRunDayContent(existing, regularRun);
        upserts.push({
          crew_id: crewId,
          schedule_date: date,
          weekday: day.weekday,
          training_summary: resolved.training_summary,
          training_time: resolved.training_time,
          target_distance: resolved.target_distance,
          target_pace: resolved.target_pace,
          location_label: resolved.location_label,
          map_url: resolved.map_url,
          is_hidden: Boolean(existing.is_hidden),
          is_regular_run: true,
          updated_at: now,
        });
      }
      continue;
    }
    if (!trainingDayHasContent(day)) {
      if (existing) datesToDelete.push(date);
      continue;
    }
    upserts.push({
      crew_id: crewId,
      schedule_date: date,
      weekday: day.weekday,
      training_summary: day.training_summary,
      training_time: day.training_time,
      target_distance: day.target_distance,
      target_pace: day.target_pace,
      location_label: day.location_label,
      map_url: day.map_url,
      is_hidden: day.is_hidden,
      is_regular_run: day.is_regular_run,
      updated_at: now,
    });
    // 같은 주 내용이 바뀌면 그날 참여 신청은 초기화 (OneStep 스케줄과 동일 규칙)
    if (existing && weekFingerprint(existing) !== weekFingerprint(day)) {
      changedDayIds.push(existing.id);
    }
  }

  if (upserts.length > 0) {
    const { data: savedRows, error: upsertError } = await db
      .from("crew_training_days")
      .upsert(upserts, { onConflict: "crew_id,schedule_date" })
      .select("id, schedule_date");
    if (upsertError) {
      console.error("[crew-training] save upsert", upsertError.message);
      return { ok: false, error: "훈련표를 저장하지 못했습니다." };
    }
    // 새로 만들어진 행도 이전 내용 없음 → changedDayIds 는 기존 행 기준
    void savedRows;
  }
  if (datesToDelete.length > 0) {
    const { error: delError } = await db
      .from("crew_training_days")
      .delete()
      .eq("crew_id", crewId)
      .in("schedule_date", datesToDelete);
    if (delError) console.error("[crew-training] save delete", delError.message);
  }
  if (changedDayIds.length > 0) {
    const { error: signupDelError } = await db
      .from("crew_training_signups")
      .delete()
      .eq("crew_id", crewId)
      .in("day_id", changedDayIds);
    if (signupDelError) console.error("[crew-training] reset signups", signupDelError.message);
    // 참여 신청이 초기화된 날의 자동(rsvp) 출석도 함께 정리 — 운영진 수동 기록은 유지
    const { error: rsvpDelError } = await db
      .from("crew_attendance_records")
      .delete()
      .eq("crew_id", crewId)
      .in("schedule_id", changedDayIds)
      .eq("source", "rsvp")
      .eq("status", "attended");
    if (rsvpDelError) console.error("[crew-training] reset rsvp attendance", rsvpDelError.message);
  }

  // 그 주 자동 스냅샷(주차별 1개) — 라이브러리의 '저장된 주간 스케줄'
  const contentDays = payload.filter((day) => trainingDayHasContent(day));
  const snapshotName = `${formatWeekRangeLabel(weekStart)} 주차`;
  try {
    const { data: existingSnap } = await db
      .from("crew_training_snapshots")
      .select("id")
      .eq("crew_id", crewId)
      .eq("is_template", false)
      .eq("week_start_date", weekStart)
      .maybeSingle();
    if (contentDays.length === 0) {
      if (existingSnap?.id) {
        await db.from("crew_training_snapshots").delete().eq("id", existingSnap.id);
      }
    } else if (existingSnap?.id) {
      await db
        .from("crew_training_snapshots")
        .update({ name: snapshotName, days: contentDays, saved_at: now })
        .eq("id", existingSnap.id);
    } else {
      await db.from("crew_training_snapshots").insert({
        crew_id: crewId,
        name: snapshotName,
        week_start_date: weekStart,
        is_template: false,
        days: contentDays,
        saved_at: now,
      });
    }
  } catch (error) {
    console.error("[crew-training] snapshot", error instanceof Error ? error.message : error);
  }

  return { ok: true, weekStart };
}

/** 크루원 본인 참여/참여 취소 토글 — 정기런이면 자동 출석 인정·제거까지 같은 트랜잭션 흐름으로 처리 */
export async function toggleTrainingSignup(
  crewId: string,
  actor: CrewMemberRow,
  dayId: string,
): Promise<
  TrainingResult<{ signedUp: boolean; signupCount: number; signups: TrainingSignup[]; attendedMemberIds: string[] }>
> {
  if (actor.crew_id !== crewId) return { ok: false, error: "이 크루의 크루원만 참여할 수 있습니다." };
  const db = getDb();
  const { data: dayData, error: dayError } = await db
    .from("crew_training_days")
    .select("*")
    .eq("id", dayId)
    .eq("crew_id", crewId)
    .maybeSingle();
  if (dayError || !dayData) return { ok: false, error: "훈련 일정을 찾을 수 없습니다." };
  const day = dayData as CrewTrainingDayRow;
  if (!isTrainingDayVotable(day)) return { ok: false, error: "참여할 수 없는 훈련입니다." };

  const { data: existing } = await db
    .from("crew_training_signups")
    .select("id")
    .eq("day_id", day.id)
    .eq("member_id", actor.id)
    .maybeSingle();

  if (existing?.id) {
    const { error } = await db.from("crew_training_signups").delete().eq("id", existing.id);
    if (error) return { ok: false, error: "참여 취소에 실패했습니다." };
    // 참여 취소 → 참여 신청으로 자동 인정된 출석도 정리 (운영진이 손으로 인정·취소한 기록은 유지)
    await withdrawRsvpAttendance(crewId, day.id, actor.id);
    const signups = await fetchDaySignups(crewId, day.id);
    const attendedMemberIds = await fetchDayAttendanceIds(crewId, day.id);
    return { ok: true, signedUp: false, signupCount: signups.length, signups, attendedMemberIds };
  }

  const { error: insertError } = await db.from("crew_training_signups").insert({
    crew_id: crewId,
    day_id: day.id,
    schedule_date: String(day.schedule_date).slice(0, 10),
    weekday: day.weekday,
    member_id: actor.id,
  });
  if (insertError) {
    console.error("[crew-training] toggle insert", insertError.message);
    return { ok: false, error: "참여 신청에 실패했습니다." };
  }
  // 정기런 날 참여 신청 → 자동 출석 인정
  await acceptRsvpAttendance(crewId, day, actor.id);
  const signups = await fetchDaySignups(crewId, day.id);
  const attendedMemberIds = await fetchDayAttendanceIds(crewId, day.id);
  return { ok: true, signedUp: true, signupCount: signups.length, signups, attendedMemberIds };
}

/* ─────────────────────────── 매주 정기런 고정 (주간 반복) ─────────────────────────── */

function revalidateCrewDdayCaches(): void {
  // 크루 카드 D-Day 일괄 계산(crew-directory)이 새 정기런 설정을 곧바로 반영하도록
  invalidateTtlCache("crew-directory");
}

/** 요청값(raw) → 저장할 설정. skippedDates 는 명시적으로 넘어온 경우에만 갈아 끼우고, autoCreatedDates 는 서버가 관리한다 */
function buildNextRegularRunSchedule(raw: unknown, previous: CrewRegularRunSchedule): CrewRegularRunSchedule {
  const next = normalizeCrewRegularRunSetting(raw);
  const rec = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  return {
    ...next,
    skippedDates: rec && "skippedDates" in rec ? next.skippedDates : previous.skippedDates,
    autoCreatedDates: previous.autoCreatedDates,
  };
}

/**
 * 매주 정기런 고정 설정 저장 (크루장·운영진)
 *  · 요일 복수 선택 · 기본 시간 · 장소 · 정기런 이름 · 메모 · 매주 같은 훈련 반복(훈련 내용/거리/페이스)
 *  · 참여 신청 때 자동 생성된 앞날의 행(autoCreatedDates)은 새 기본값으로 함께 맞춘다
 */
export async function saveRegularRunSchedule(
  crewId: string,
  actor: CrewMemberRow,
  rawSchedule: unknown,
): Promise<TrainingResult<{ schedule: CrewRegularRunSchedule }>> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 매주 정기런을 설정할 수 있습니다." };
  }
  const loaded = await loadCrewRegularRunSchedule(crewId);
  if (loaded.storage !== "db") {
    return { ok: false, error: "정기런 설정 저장소에 지금 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요." };
  }
  const rawRec = rawSchedule && typeof rawSchedule === "object" ? (rawSchedule as Record<string, unknown>) : {};
  const rawTime = typeof rawRec.time === "string" ? rawRec.time.trim() : "";
  if (rawTime && !normalizeTrainingTime(rawTime)) {
    return { ok: false, error: "시간은 HH:MM 형식으로 입력해 주세요." };
  }
  const rawMapUrl = typeof rawRec.mapUrl === "string" ? rawRec.mapUrl : typeof rawRec.map_url === "string" ? rawRec.map_url : "";
  const mapCheck = normalizeMapLinkInput(rawMapUrl);
  if (!mapCheck.ok) return { ok: false, error: MAP_LINK_ERROR };
  const nextRaw = { ...rawRec, mapUrl: mapCheck.value };
  const previous = loaded.schedule;
  const next = buildNextRegularRunSchedule(nextRaw, previous);
  if (next.enabled && next.weekdays.length === 0) {
    return { ok: false, error: "매주 정기런 요일을 하나 이상 선택해 주세요." };
  }

  // 참여 신청 때 자동 생성된 앞날의 행을 새 설정 기본값에 맞춘다
  const db = getDb();
  const todayKey = todayKstDateKey();
  const remainingAuto: string[] = [];
  for (const dateKey of previous.autoCreatedDates) {
    if (dateKey < todayKey) continue; // 지난 날짜 행은 그대로 둔다
    const { data: rowData } = await db
      .from("crew_training_days")
      .select("*")
      .eq("crew_id", crewId)
      .eq("schedule_date", dateKey)
      .maybeSingle();
    const row = rowData as CrewTrainingDayRow | null;
    if (!row || row.is_regular_run !== true) continue;
    if (!isRegularRunScheduledOn(next, dateKey)) {
      // 더 이상 정기런 날이 아님 — 참여 신청이 없으면 행을 지우고, 있으면 실제 일정으로 남긴다
      const { count } = await db
        .from("crew_training_signups")
        .select("id", { count: "exact", head: true })
        .eq("day_id", row.id);
      if (!count) {
        const { error: delError } = await db
          .from("crew_training_days")
          .delete()
          .eq("id", row.id)
          .eq("crew_id", crewId);
        if (delError) console.error("[crew-training] auto regular run delete", delError.message);
      }
      continue;
    }
    const content = regularRunDefaultContent(next);
    const { error: updError } = await db
      .from("crew_training_days")
      .update({
        weekday: trainingWeekdayOfDateKey(dateKey),
        training_summary: content.training_summary,
        training_time: content.training_time,
        target_distance: content.target_distance,
        target_pace: content.target_pace,
        location_label: content.location_label,
        map_url: content.map_url,
        is_hidden: false,
        is_regular_run: true,
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .eq("crew_id", crewId);
    if (updError) console.error("[crew-training] auto regular run update", updError.message);
    else remainingAuto.push(dateKey);
  }

  // 이번 주 + 앞날의 기존 정기런 행을 새 기본값에 맞춘다
  //  · 예전 기본값 그대로인 행은 새 기본값으로 통째로 맞춘다 (저장된 행도 설정을 바꾸면 따라오게)
  //  · 사용자가 일부 직접 넣은 행은 비어 있는 칸(기본 시간·장소·지도 링크·메모)만 새 기본값으로 보충한다
  //  · 지난 주(이미 지난 주차) 행은 그대로 둔다
  const currentWeekStart = getMondayKeyForDateKey(todayKey);
  const { data: futureRegularRows, error: futureRowsError } = await db
    .from("crew_training_days")
    .select("*")
    .eq("crew_id", crewId)
    .eq("is_regular_run", true)
    .eq("is_hidden", false)
    .gte("schedule_date", currentWeekStart);
  if (futureRowsError) {
    console.error("[crew-training] future regular rows", futureRowsError.message);
  } else {
    for (const row of (futureRegularRows ?? []) as CrewTrainingDayRow[]) {
      const dateKey = String(row.schedule_date ?? "").slice(0, 10);
      if (!isRegularRunScheduledOn(next, dateKey)) continue;
      // 이미 새 기본값 그대로 저장된 행(자동 생성 행 처리 포함)은 건너뛴다
      if (!needsRegularRunDefaults(row, next) && isRegularRunDefaultContent(row, next)) continue;
      const followsOldDefault = isRegularRunDefaultContent(row, previous);
      if (!followsOldDefault && !needsRegularRunDefaults(row, next)) continue;
      const content = followsOldDefault ? regularRunDefaultContent(next) : resolveRegularRunDayContent(row, next);
      const { error: healError } = await db
        .from("crew_training_days")
        .update({
          training_summary: content.training_summary,
          training_time: content.training_time,
          target_distance: content.target_distance,
          target_pace: content.target_pace,
          location_label: content.location_label,
          map_url: content.map_url,
          updated_at: new Date().toISOString(),
        })
        .eq("id", row.id)
        .eq("crew_id", crewId);
      if (healError) console.error("[crew-training] future regular run fill", healError.message);
    }
  }

  const saved = await saveCrewRegularRunSchedule(crewId, { ...next, autoCreatedDates: remainingAuto });
  if (!saved.ok) return { ok: false, error: saved.error };
  revalidateCrewDdayCaches();
  return { ok: true, schedule: saved.schedule };
}

export type RegularRunWeekInput = {
  training_summary: string;
  training_time: string | null;
  target_distance: string;
  target_pace: string;
  location_label: string;
  /** 없으면(예전 클라이언트) 기존 행의 지도 링크를 그대로 둔다 */
  map_url?: string;
};

/**
 * 이번 주만 정기런 수정 (크루장·운영진) — 그 날짜에만 crew_training_days 행(정기런)을 저장한다.
 *  · 매주 반복 설정은 그대로 두고 그 주 하루만 내용을 바꾼다
 *  · 휴런으로 표시돼 있던 날짜를 고치면 휴런도 함께 풀린다
 */
export async function saveRegularRunWeekOverride(
  crewId: string,
  actor: CrewMemberRow,
  scheduleDateInput: string,
  input: RegularRunWeekInput,
): Promise<TrainingResult<{ scheduleDate: string }>> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 정기런을 수정할 수 있습니다." };
  }
  const scheduleDate = normalizeDateKey(scheduleDateInput);
  if (!scheduleDate) return { ok: false, error: "정기런 날짜를 올바르게 선택해 주세요." };
  const timeRaw = (input.training_time ?? "").trim();
  const timeParsed = parseSmartTrainingTimes(timeRaw || null);
  if (!timeParsed.ok) {
    return { ok: false, error: timeParsed.code === "range" ? TIME_RANGE_ERROR : TIME_FORMAT_ERROR };
  }
  const time = timeParsed.value;
  const db = getDb();
  let rawMapInput = input.map_url;
  if (rawMapInput === undefined) {
    // map_url 을 보내지 않은 예전 클라이언트 — 기존 행의 지도 링크를 유지한다
    const { data: prevRow } = await db
      .from("crew_training_days")
      .select("map_url")
      .eq("crew_id", crewId)
      .eq("schedule_date", scheduleDate)
      .maybeSingle();
    rawMapInput = (prevRow as { map_url?: string } | null)?.map_url ?? "";
  }
  const mapCheck = normalizeMapLinkInput(rawMapInput ?? "");
  if (!mapCheck.ok) return { ok: false, error: MAP_LINK_ERROR };

  const loaded = await loadCrewRegularRunSchedule(crewId);
  const schedule = loaded.schedule;
  const summary = input.training_summary.trim().slice(0, 600) || schedule.title.trim() || "정기런";
  // 이번 주만 수정에서도 비어 있는 칸(시간·장소·지도 링크·메모)은 정기런 기본값을 채운다 — 직접 넣은 값은 그대로
  const resolved = resolveRegularRunDayContent(
    {
      is_regular_run: true,
      training_summary: summary,
      training_time: time,
      target_distance: input.target_distance.trim().slice(0, 40),
      target_pace: input.target_pace.trim().slice(0, 40),
      location_label: input.location_label.trim().slice(0, 120),
      map_url: mapCheck.value.slice(0, 500),
    },
    schedule,
  );

  const { error: upsertError } = await db.from("crew_training_days").upsert(
    {
      crew_id: crewId,
      schedule_date: scheduleDate,
      weekday: trainingWeekdayOfDateKey(scheduleDate),
      training_summary: resolved.training_summary,
      training_time: resolved.training_time,
      target_distance: resolved.target_distance,
      target_pace: resolved.target_pace,
      location_label: resolved.location_label,
      map_url: resolved.map_url,
      is_hidden: false,
      is_regular_run: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "crew_id,schedule_date" },
  );
  if (upsertError) {
    console.error("[crew-training] regular run week upsert", upsertError.message);
    return { ok: false, error: "정기런을 수정하지 못했습니다." };
  }

  if (loaded.storage === "db") {
    let nextSchedule = schedule;
    if (schedule.skippedDates.includes(scheduleDate)) nextSchedule = withSkippedDate(nextSchedule, scheduleDate, false);
    if (schedule.autoCreatedDates.includes(scheduleDate)) nextSchedule = withAutoCreatedDates(nextSchedule, scheduleDate, false);
    if (nextSchedule !== schedule) {
      const saved = await saveCrewRegularRunSchedule(crewId, nextSchedule);
      if (!saved.ok) return { ok: false, error: saved.error };
    }
  }
  revalidateCrewDdayCaches();
  return { ok: true, scheduleDate };
}

/**
 * 이번 주만 휴런 (크루장·운영진) — 그 날짜 하루만 매주 정기런을 건너뛴다(skippedDates).
 *  · 그 날짜에 실제 정기런 행이 있으면 지운다(참여·출석 포함). 일반 훈련 행은 건드리지 않는다.
 */
export async function skipRegularRunWeek(
  crewId: string,
  actor: CrewMemberRow,
  scheduleDateInput: string,
  skip: boolean,
): Promise<TrainingResult<{ scheduleDate: string }>> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 정기런 휴런을 설정할 수 있습니다." };
  }
  const scheduleDate = normalizeDateKey(scheduleDateInput);
  if (!scheduleDate) return { ok: false, error: "정기런 날짜를 올바르게 선택해 주세요." };
  const loaded = await loadCrewRegularRunSchedule(crewId);
  if (loaded.storage !== "db") {
    return { ok: false, error: "정기런 설정 저장소에 지금 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요." };
  }
  const schedule = loaded.schedule;
  if (!hasRecurringRegularRun(schedule) || !isRegularRunWeekday(schedule, trainingWeekdayOfDateKey(scheduleDate))) {
    return { ok: false, error: "이 날짜는 매주 정기런 요일이 아니에요." };
  }
  let next = withSkippedDate(schedule, scheduleDate, skip);
  if (skip) {
    const db = getDb();
    const { data: rowData } = await db
      .from("crew_training_days")
      .select("*")
      .eq("crew_id", crewId)
      .eq("schedule_date", scheduleDate)
      .maybeSingle();
    const row = rowData as CrewTrainingDayRow | null;
    if (row && row.is_regular_run === true) {
      const { error: delError } = await db.from("crew_training_days").delete().eq("id", row.id).eq("crew_id", crewId);
      if (delError) {
        console.error("[crew-training] skip regular run delete", delError.message);
        return { ok: false, error: "휴런을 설정하지 못했습니다." };
      }
    }
    next = withAutoCreatedDates(next, scheduleDate, false);
  }
  const saved = await saveCrewRegularRunSchedule(crewId, next);
  if (!saved.ok) return { ok: false, error: saved.error };
  revalidateCrewDdayCaches();
  return { ok: true, scheduleDate };
}

/**
 * 가상 정기런(매주 고정 · 저장된 행 없음) 날짜의 참여 신청 — 그 날짜 행이 없으면 기본값으로 처음 만들어 참여시킨다.
 *  · 이렇게 만들어진 행 날짜는 autoCreatedDates 에 남고, 매주 정기런 설정을 바꾸면 새 기본값으로 함께 맞춰진다.
 */
export async function toggleTrainingSignupByDate(
  crewId: string,
  actor: CrewMemberRow,
  scheduleDateInput: string,
): Promise<TrainingResult<{ signedUp: boolean; signupCount: number; signups: TrainingSignup[]; dayId: string }>> {
  if (actor.crew_id !== crewId) return { ok: false, error: "이 크루의 크루원만 참여할 수 있습니다." };
  const scheduleDate = normalizeDateKey(scheduleDateInput);
  if (!scheduleDate) return { ok: false, error: "훈련 일정을 찾을 수 없습니다." };
  const db = getDb();
  const { data: rowData, error: rowError } = await db
    .from("crew_training_days")
    .select("*")
    .eq("crew_id", crewId)
    .eq("schedule_date", scheduleDate)
    .maybeSingle();
  if (rowError) {
    console.error("[crew-training] signup by date lookup", rowError.message);
    return { ok: false, error: "참여 신청에 실패했습니다." };
  }
  let dayRow = rowData as CrewTrainingDayRow | null;
  if (!dayRow) {
    const { schedule, storage } = await loadCrewRegularRunSchedule(crewId);
    const decision = decideRegularRunDay(schedule, scheduleDate, null);
    if (decision.kind !== "virtual") return { ok: false, error: "훈련 일정을 찾을 수 없습니다." };
    const { data: inserted, error: insertError } = await db
      .from("crew_training_days")
      .insert({
        crew_id: crewId,
        schedule_date: scheduleDate,
        weekday: decision.weekday,
        training_summary: decision.content.training_summary,
        training_time: decision.content.training_time,
        target_distance: decision.content.target_distance,
        target_pace: decision.content.target_pace,
        location_label: decision.content.location_label,
        map_url: decision.content.map_url,
        is_hidden: false,
        is_regular_run: true,
        updated_at: new Date().toISOString(),
      })
      .select("*")
      .maybeSingle();
    if (insertError && insertError.code !== "23505") {
      console.error("[crew-training] signup by date insert", insertError.message);
      return { ok: false, error: "참여 신청에 실패했습니다." };
    }
    dayRow = (inserted as CrewTrainingDayRow | null) ?? null;
    if (!dayRow) {
      // 동시에 다른 크루원이 먼저 만든 경우 — 그 행을 다시 읽어 쓴다
      const { data: again } = await db
        .from("crew_training_days")
        .select("*")
        .eq("crew_id", crewId)
        .eq("schedule_date", scheduleDate)
        .maybeSingle();
      dayRow = (again as CrewTrainingDayRow | null) ?? null;
    }
    if (!dayRow) return { ok: false, error: "참여 신청에 실패했습니다." };
    if (storage === "db") {
      await saveCrewRegularRunSchedule(crewId, withAutoCreatedDates(schedule, scheduleDate, true));
    }
  }
  const result = await toggleTrainingSignup(crewId, actor, dayRow.id);
  if (!result.ok) return result;
  return { ...result, dayId: dayRow.id };
}

/** 운영진 — 크루원 대리 참여 처리 */
export async function staffAddTrainingSignup(
  crewId: string,
  actor: CrewMemberRow,
  dayId: string,
  memberId: string,
): Promise<
  TrainingResult<{ alreadySignedUp: boolean; signupCount: number; signups: TrainingSignup[]; attendedMemberIds: string[] }>
> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 참여자를 추가할 수 있습니다." };
  }
  const db = getDb();
  const { data: dayData } = await db
    .from("crew_training_days")
    .select("*")
    .eq("id", dayId)
    .eq("crew_id", crewId)
    .maybeSingle();
  if (!dayData) return { ok: false, error: "훈련 일정을 찾을 수 없습니다." };
  const day = dayData as CrewTrainingDayRow;
  if (!(await isApprovedMemberOfCrew(memberId, crewId))) {
    return { ok: false, error: "크루원을 찾을 수 없습니다." };
  }

  const { data: existing } = await db
    .from("crew_training_signups")
    .select("id")
    .eq("day_id", day.id)
    .eq("member_id", memberId)
    .maybeSingle();
  if (existing?.id) {
    const signups = await fetchDaySignups(crewId, day.id);
    const attendedMemberIds = await fetchDayAttendanceIds(crewId, day.id);
    return { ok: true, alreadySignedUp: true, signupCount: signups.length, signups, attendedMemberIds };
  }
  const { error } = await db.from("crew_training_signups").insert({
    crew_id: crewId,
    day_id: day.id,
    schedule_date: String(day.schedule_date).slice(0, 10),
    weekday: day.weekday,
    member_id: memberId,
  });
  if (error) return { ok: false, error: "참여자 추가에 실패했습니다." };
  // 운영진이 대리로 추가한 정기런 참여도 자동 출석 인정
  await acceptRsvpAttendance(crewId, day, memberId);
  const signups = await fetchDaySignups(crewId, day.id);
  const attendedMemberIds = await fetchDayAttendanceIds(crewId, day.id);
  return { ok: true, alreadySignedUp: false, signupCount: signups.length, signups, attendedMemberIds };
}

export async function staffRemoveTrainingSignup(
  crewId: string,
  actor: CrewMemberRow,
  dayId: string,
  memberId: string,
): Promise<TrainingResult<{ signupCount: number; signups: TrainingSignup[]; attendedMemberIds: string[] }>> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 참여자를 삭제할 수 있습니다." };
  }
  const db = getDb();
  const { error } = await db
    .from("crew_training_signups")
    .delete()
    .eq("crew_id", crewId)
    .eq("day_id", dayId)
    .eq("member_id", memberId);
  if (error) return { ok: false, error: "참여자 삭제에 실패했습니다." };
  await withdrawRsvpAttendance(crewId, dayId, memberId);
  const signups = await fetchDaySignups(crewId, dayId);
  const attendedMemberIds = await fetchDayAttendanceIds(crewId, dayId);
  return { ok: true, signupCount: signups.length, signups, attendedMemberIds };
}

function placeView(row: CrewTrainingPlaceRow): TrainingPlaceView {
  return {
    id: row.id,
    location_label: row.location_label ?? "",
    map_url: row.map_url ?? "",
    saved_at: row.saved_at,
  };
}

/**
 * 장소 저장 (크루별 장소 라이브러리) — 이름 기준 중복 방지
 *  · 같은 이름(대소문자·앞뒤 공백 무시)이 이미 있으면 새 행을 만들지 않는다.
 *  · 같은 이름인데 지도 링크가 새로/다르게 들어오면 그 행의 지도만 갱신한다.
 *  · duplicate: true — 이미 있던 그대로 (아무것도 바뀌지 않음)
 *  · updated: true   — 같은 이름의 지도 링크를 갱신함
 */
export async function saveTrainingPlace(
  crewId: string,
  actor: CrewMemberRow,
  input: { location_label: string; map_url: string },
): Promise<TrainingResult<{ place: TrainingPlaceView; duplicate: boolean; updated: boolean }>> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 장소를 저장할 수 있습니다." };
  }
  const label = input.location_label.trim().slice(0, 80);
  const mapCheck = normalizeMapLinkInput(input.map_url);
  if (!mapCheck.ok) return { ok: false, error: MAP_LINK_ERROR };
  const mapUrl = mapCheck.value.slice(0, 500);
  if (!label) return { ok: false, error: "장소 이름을 먼저 입력해주세요." };

  const db = getDb();
  const now = new Date().toISOString();
  const { data: existingRows, error: findError } = await db
    .from("crew_training_places")
    .select("*")
    .eq("crew_id", crewId);
  if (findError) {
    console.error("[crew-training] find place", findError.message);
    return { ok: false, error: "장소 저장에 실패했습니다." };
  }
  const rows = (existingRows ?? []) as CrewTrainingPlaceRow[];
  const key = label.toLowerCase();
  const same = rows.find((row) => (row.location_label ?? "").trim().toLowerCase() === key);
  if (same) {
    const sameMap = (same.map_url ?? "").trim();
    if (mapUrl && mapUrl !== sameMap) {
      const { data: updatedRow, error: updateError } = await db
        .from("crew_training_places")
        .update({ map_url: mapUrl, saved_at: now })
        .eq("id", same.id)
        .eq("crew_id", crewId)
        .select("*")
        .maybeSingle();
      if (updateError) {
        console.error("[crew-training] update place map", updateError.message);
        return { ok: false, error: "장소 저장에 실패했습니다." };
      }
      const row = (updatedRow as CrewTrainingPlaceRow | null) ?? same;
      return { ok: true, place: placeView(row), duplicate: false, updated: true };
    }
    return { ok: true, place: placeView(same), duplicate: true, updated: false };
  }

  const { data, error } = await db
    .from("crew_training_places")
    .insert({ crew_id: crewId, location_label: label, map_url: mapUrl, saved_at: now })
    .select("*")
    .maybeSingle();
  if (error) {
    console.error("[crew-training] save place", error.message);
    return { ok: false, error: "장소 저장에 실패했습니다." };
  }
  const row = data as CrewTrainingPlaceRow | null;
  const place: TrainingPlaceView = row
    ? placeView(row)
    : { id: `${label}-${mapUrl}`, location_label: label, map_url: mapUrl, saved_at: now };
  return { ok: true, place, duplicate: false, updated: false };
}

/** 저장된 장소 이름·지도 링크 수정 (크루장·운영진) — 다른 장소와 같은 이름은 거부 */
export async function updateTrainingPlace(
  crewId: string,
  actor: CrewMemberRow,
  placeId: string,
  input: { location_label: string; map_url: string },
): Promise<TrainingResult<{ place: TrainingPlaceView }>> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 장소를 수정할 수 있습니다." };
  }
  const label = input.location_label.trim().slice(0, 80);
  const mapCheck = normalizeMapLinkInput(input.map_url);
  if (!mapCheck.ok) return { ok: false, error: MAP_LINK_ERROR };
  const mapUrl = mapCheck.value.slice(0, 500);
  if (!placeId) return { ok: false, error: "수정할 장소를 선택해 주세요." };
  if (!label) return { ok: false, error: "장소 이름을 입력해주세요." };

  const db = getDb();
  const { data: existingRows, error: findError } = await db
    .from("crew_training_places")
    .select("*")
    .eq("crew_id", crewId);
  if (findError) {
    console.error("[crew-training] find place for update", findError.message);
    return { ok: false, error: "장소 수정에 실패했습니다." };
  }
  const rows = (existingRows ?? []) as CrewTrainingPlaceRow[];
  const target = rows.find((row) => row.id === placeId);
  if (!target) return { ok: false, error: "저장된 장소를 찾을 수 없습니다." };
  const key = label.toLowerCase();
  const clash = rows.find(
    (row) => row.id !== placeId && (row.location_label ?? "").trim().toLowerCase() === key,
  );
  if (clash) {
    return { ok: false, error: `같은 이름의 저장된 장소가 이미 있어요: ${clash.location_label}` };
  }

  const { data: updated, error } = await db
    .from("crew_training_places")
    .update({ location_label: label, map_url: mapUrl })
    .eq("id", placeId)
    .eq("crew_id", crewId)
    .select("*")
    .maybeSingle();
  if (error) {
    console.error("[crew-training] update place", error.message);
    return { ok: false, error: "장소 수정에 실패했습니다." };
  }
  const row = (updated as CrewTrainingPlaceRow | null) ?? {
    ...target,
    location_label: label,
    map_url: mapUrl,
  };
  return { ok: true, place: placeView(row) };
}

export async function deleteTrainingPlace(
  crewId: string,
  actor: CrewMemberRow,
  placeId: string,
): Promise<TrainingResult> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 장소를 삭제할 수 있습니다." };
  }
  const db = getDb();
  const { error } = await db.from("crew_training_places").delete().eq("id", placeId).eq("crew_id", crewId);
  if (error) return { ok: false, error: "장소 삭제에 실패했습니다." };
  return { ok: true };
}

/** 훈련 세트(템플릿) 저장 */
export async function saveTrainingTemplate(
  crewId: string,
  actor: CrewMemberRow,
  nameInput: string,
  rawDays: unknown,
): Promise<TrainingResult<{ snapshot: TrainingSnapshotView }>> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 훈련 세트를 저장할 수 있습니다." };
  }
  const name = nameInput.trim().slice(0, 40);
  if (!name) return { ok: false, error: "훈련 세트 이름을 입력해주세요." };
  const rawCheck = validateRawTrainingDays(rawDays);
  if (!rawCheck.ok) return { ok: false, error: rawCheck.error };
  const days = buildWeekPayload(normalizeSnapshotDays(rawDays)).filter((day) => trainingDayHasContent(day));
  if (days.length === 0) return { ok: false, error: "저장할 훈련 내용이 없습니다." };

  const db = getDb();
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("crew_training_snapshots")
    .insert({ crew_id: crewId, name, week_start_date: null, is_template: true, days, saved_at: now })
    .select("*")
    .maybeSingle();
  if (error) {
    console.error("[crew-training] save template", error.message);
    return { ok: false, error: "훈련 세트 저장에 실패했습니다." };
  }
  const row = data as CrewTrainingSnapshotRow;
  return {
    ok: true,
    snapshot: {
      id: row.id,
      name: row.name,
      week_start_date: null,
      is_template: true,
      days: normalizeSnapshotDays(row.days),
      saved_at: row.saved_at,
    },
  };
}

export async function deleteTrainingSnapshot(
  crewId: string,
  actor: CrewMemberRow,
  snapshotId: string,
): Promise<TrainingResult> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 저장 항목을 삭제할 수 있습니다." };
  }
  const db = getDb();
  const { error } = await db
    .from("crew_training_snapshots")
    .delete()
    .eq("id", snapshotId)
    .eq("crew_id", crewId);
  if (error) return { ok: false, error: "삭제에 실패했습니다." };
  return { ok: true };
}

/**
 * 훈련 프리셋(내용·스케줄) 저장 · 덮어쓰기 (크루장·운영진)
 *  · 주간 훈련 하루 내용(day) · 정기런(regular)의 제목·시간·장소·지도 링크·거리·페이스·상세 내용
 *  · crew_training_snapshots(is_template=true) 행을 마커 객체 days 로 재사용 — 새 테이블·컬럼 없음
 *  · presetId 가 있으면 그 프리셋을, 없으면 같은 이름·종류의 프리셋이 있으면 덮어쓴다
 */
export async function saveTrainingPreset(
  crewId: string,
  actor: CrewMemberRow,
  rawInput: unknown,
): Promise<TrainingResult<{ preset: TrainingPresetView; overwritten: boolean }>> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 프리셋을 저장할 수 있습니다." };
  }
  const rawRec = rawInput && typeof rawInput === "object" && !Array.isArray(rawInput) ? (rawInput as Record<string, unknown>) : {};
  const normalized = normalizeTrainingPresetInput(rawRec);
  if (!normalized.ok) {
    const message =
      normalized.code === "name"
        ? "프리셋 이름을 입력해주세요."
        : normalized.code === "time_format"
          ? TIME_FORMAT_ERROR
          : normalized.code === "time_range"
            ? TIME_RANGE_ERROR
            : MAP_LINK_ERROR;
    return { ok: false, error: message };
  }
  const presetInput = normalized.preset;
  const presetId = typeof rawRec.presetId === "string" ? rawRec.presetId.trim() : "";
  const days = encodePresetSnapshotDays(presetInput);
  const db = getDb();
  const now = new Date().toISOString();

  if (presetId) {
    const { data: rowData, error: findError } = await db
      .from("crew_training_snapshots")
      .select("*")
      .eq("crew_id", crewId)
      .eq("id", presetId)
      .maybeSingle();
    if (findError) {
      console.error("[crew-training] find preset", findError.message);
      return { ok: false, error: "프리셋 저장에 실패했습니다." };
    }
    const row = rowData as CrewTrainingSnapshotRow | null;
    if (!row || !row.is_template || !isPresetSnapshotDays(row.days)) {
      return { ok: false, error: "저장된 프리셋을 찾을 수 없습니다." };
    }
    const { data: updated, error: updateError } = await db
      .from("crew_training_snapshots")
      .update({ name: presetInput.name, days, saved_at: now })
      .eq("id", presetId)
      .eq("crew_id", crewId)
      .select("*")
      .maybeSingle();
    if (updateError) {
      console.error("[crew-training] overwrite preset", updateError.message);
      return { ok: false, error: "프리셋 저장에 실패했습니다." };
    }
    const view = updated ? toPresetView(updated as CrewTrainingSnapshotRow) : null;
    return {
      ok: true,
      preset: view ?? { ...presetInput, id: presetId, saved_at: now },
      overwritten: true,
    };
  }

  const { data: existingRows, error: listError } = await db
    .from("crew_training_snapshots")
    .select("*")
    .eq("crew_id", crewId)
    .eq("is_template", true);
  if (listError) {
    console.error("[crew-training] list presets", listError.message);
    return { ok: false, error: "프리셋 저장에 실패했습니다." };
  }
  const nameKey = presetInput.name.toLowerCase();
  const same = ((existingRows ?? []) as CrewTrainingSnapshotRow[]).find((row) => {
    if (!isPresetSnapshotDays(row.days)) return false;
    const decoded = decodePresetSnapshotDays(row.days);
    return Boolean(decoded && decoded.kind === presetInput.kind && row.name.trim().toLowerCase() === nameKey);
  });
  if (same) {
    const { data: updated, error: updateError } = await db
      .from("crew_training_snapshots")
      .update({ name: presetInput.name, days, saved_at: now })
      .eq("id", same.id)
      .eq("crew_id", crewId)
      .select("*")
      .maybeSingle();
    if (updateError) {
      console.error("[crew-training] overwrite preset by name", updateError.message);
      return { ok: false, error: "프리셋 저장에 실패했습니다." };
    }
    const view = updated ? toPresetView(updated as CrewTrainingSnapshotRow) : null;
    return {
      ok: true,
      preset: view ?? { ...presetInput, id: same.id, saved_at: now },
      overwritten: true,
    };
  }

  const { data: inserted, error: insertError } = await db
    .from("crew_training_snapshots")
    .insert({ crew_id: crewId, name: presetInput.name, week_start_date: null, is_template: true, days, saved_at: now })
    .select("*")
    .maybeSingle();
  if (insertError) {
    console.error("[crew-training] save preset", insertError.message);
    return { ok: false, error: "프리셋 저장에 실패했습니다." };
  }
  const view = inserted ? toPresetView(inserted as CrewTrainingSnapshotRow) : null;
  return {
    ok: true,
    preset: view ?? { ...presetInput, id: `preset-${now}`, saved_at: now },
    overwritten: false,
  };
}

export function trainingDateLabel(dateKey: string | null | undefined): string | null {
  return formatDateShort(dateKey);
}

/**
 * 정기런 출석 인정/취소 토글 (크루장·운영진) — 참여자 명단·출석 관리 체크리스트·출석체크 탭에서 원클릭.
 *  · 판정 규칙은 lib/crew-attendance-sync.ts 의 planManagerAttendanceToggle 한곳에서 한다
 *  · 출석 중이면 '출석 제외' → status 'absent' + source 'manual' 로 남긴다.
 *    (참여 신청이 남아 있어도 자동(rsvp) 출석이 다시 살아나지 않는다는 표시)
 *  · 결석 처리된 기록을 다시 누르면 '출석 추가' → status 'attended' + source 'manual'.
 *  · 참여 신청을 안 누른 크루원도 새 기록을 만들어 출석 추가할 수 있다 (못 누르고 온 크루원 반영).
 */
export async function toggleTrainingAttendance(
  crewId: string,
  actor: CrewMemberRow,
  dayId: string,
  memberId: string,
): Promise<TrainingResult<{ attended: boolean; attendedMemberIds: string[] }>> {
  const db = getDb();
  const { data: dayData } = await db
    .from("crew_training_days")
    .select("*")
    .eq("id", dayId)
    .eq("crew_id", crewId)
    .maybeSingle();
  const day = (dayData as CrewTrainingDayRow | null) ?? null;
  const memberApproved = day ? await isApprovedMemberOfCrew(memberId, crewId) : false;
  const { data: existing } = day
    ? await db
        .from("crew_attendance_records")
        .select("id, status")
        .eq("crew_id", crewId)
        .eq("schedule_id", day.id)
        .eq("member_id", memberId)
        .maybeSingle()
    : { data: null };

  const plan = planManagerAttendanceToggle({
    crewId,
    actor,
    day,
    memberId,
    memberIsApproved: memberApproved,
    existing: (existing as { id?: string; status?: string } | null) ?? null,
    nowIso: new Date().toISOString(),
  });
  if (plan.kind === "error") return { ok: false, error: plan.error };

  let attended: boolean;
  if (plan.kind === "update") {
    const { error } = await db
      .from("crew_attendance_records")
      .update(plan.patch)
      .eq("id", plan.id)
      .eq("crew_id", crewId);
    if (error) return { ok: false, error: plan.attended ? "출석 복구에 실패했습니다." : "출석 취소에 실패했습니다." };
    attended = plan.attended;
  } else {
    const { error } = await db.from("crew_attendance_records").insert(plan.record);
    if (error && error.code !== "23505") {
      console.error("[crew-training] attendance insert", error.message);
      return { ok: false, error: "출석 인정에 실패했습니다." };
    }
    attended = true;
  }

  const attendedMemberIds = day ? await fetchDayAttendanceIds(crewId, day.id) : [];
  return { ok: true, attended, attendedMemberIds };
}

/* ─────────────────────────── 캘린더 정기런 일정(crew_events) ↔ 정기런 참여·출석 ─────────────────────────── */

/** YYYY-MM-DD → 주간 훈련표 weekday 번호 (0=월 … 6=일) */
function weekdayIndexFromDateKey(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (dow + 6) % 7;
}

/**
 * 캘린더 정기런 일정(crew_events.is_regular_run)에 참여·출석하려면 그 날짜의 훈련표 정기런 행(crew_training_days)이 필요하다.
 *  · 그 날짜 실제 행이 이미 있으면 그대로 쓴다 (정기런이 아니거나 숨김이면 참여 불가 안내)
 *  · 없으면 그 일정의 제목·시간·장소로 정기런 행을 하나 만들어 훈련표·캘린더·출석이 같은 행을 본다
 *    (새 SQL 없음 — 기존 crew_training_days 테이블 그대로, (crew_id, schedule_date) 유니크로 중복 생성 방지)
 */
async function ensureRegularRunDayForEvent(
  crewId: string,
  eventId: string,
  occurrenceDate: string,
): Promise<{ ok: true; day: CrewTrainingDayRow } | { ok: false; error: string }> {
  const db = getDb();
  const dateKey = normalizeDateKey(occurrenceDate);
  if (!dateKey) return { ok: false, error: "참여할 날짜를 확인해 주세요." };
  const { data: eventData } = await db
    .from("crew_events")
    .select("id, crew_id, title, event_type, event_date, start_time, location, recurrence, recurrence_until, is_regular_run")
    .eq("id", eventId)
    .eq("crew_id", crewId)
    .maybeSingle();
  if (!eventData) return { ok: false, error: "일정을 찾을 수 없습니다." };
  const ev = eventData as {
    id: string;
    crew_id: string;
    title: string;
    event_type?: string | null;
    event_date: string;
    start_time: string | null;
    location: string | null;
    recurrence?: string | null;
    recurrence_until?: string | null;
    is_regular_run?: boolean | null;
  };
  const isRegularRunEvent = ev.is_regular_run === true;
  if (!isRegularRunEvent) {
    // 정기런이 아닌 일정(번개 등)은 일정의 '참여 버튼' 옵션이 켜져 있을 때만 참여할 수 있다
    const { data: crewRow } = await db
      .from("crews")
      .select("card_customization")
      .eq("id", crewId)
      .maybeSingle();
    const optionMap = parseCrewEventOptionsMap((crewRow as { card_customization?: unknown } | null)?.card_customization);
    if (!resolveEventRsvpEnabled(optionMap, ev.id, ev.event_type ?? null, false)) {
      return { ok: false, error: "이 일정은 참여 받기를 꺼 두었어요." };
    }
  }
  const start = String(ev.event_date ?? "").slice(0, 10);
  const recurrence = isCrewEventRecurrence(ev.recurrence) ? ev.recurrence : "none";
  const until = ev.recurrence_until ? String(ev.recurrence_until).slice(0, 10) : null;
  const dates = expandCrewEventRecurrence(start, recurrence, until, dateKey, dateKey);
  if (dates.length === 0) return { ok: false, error: "이 날짜에는 정기런 일정이 없어요." };

  const findDay = async (): Promise<CrewTrainingDayRow | null> => {
    const { data } = await db
      .from("crew_training_days")
      .select("*")
      .eq("crew_id", crewId)
      .eq("schedule_date", dateKey)
      .maybeSingle();
    return (data as CrewTrainingDayRow | null) ?? null;
  };
  const title = (ev.title ?? "").trim() || (isRegularRunEvent ? "정기런" : "일정");
  const ensureUsable = (row: CrewTrainingDayRow | null): { ok: true; day: CrewTrainingDayRow } | { ok: false; error: string } => {
    if (!row) return { ok: false, error: "일정 참여를 준비하지 못했습니다." };
    if (row.is_hidden === true) {
      return { ok: false, error: "이 날짜는 숨김 처리되어 참여할 수 없어요." };
    }
    if (isRegularRunEvent && row.is_regular_run !== true) {
      return { ok: false, error: "이 날짜 훈련표에는 정기런이 아니어서 참여할 수 없어요." };
    }
    if (!isTrainingDayVotable(row)) {
      return { ok: false, error: "이 날짜에는 참여할 훈련이 없어요." };
    }
    return { ok: true, day: row };
  };

  const fillEmptySummary = async (row: CrewTrainingDayRow) => {
    const { error: fillErr } = await db
      .from("crew_training_days")
      .update({ training_summary: title.slice(0, 200), updated_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("crew_id", crewId);
    return fillErr ? row : { ...row, training_summary: title.slice(0, 200) };
  };
  const existingDay = await findDay();
  if (existingDay) {
    // 일반 일정인데 그 날짜에 이미 요약이 빈 훈련표 행이 있으면 일정 제목을 넣어 참여 가능 상태로 만든다
    if (!isRegularRunEvent && existingDay.is_hidden !== true && !isTrainingDayVotable(existingDay)) {
      return ensureUsable(await fillEmptySummary(existingDay));
    }
    return ensureUsable(existingDay);
  }

  const { error: insertError } = await db.from("crew_training_days").insert({
    crew_id: crewId,
    schedule_date: dateKey,
    weekday: weekdayIndexFromDateKey(dateKey),
    training_summary: title.slice(0, 200),
    training_time: (ev.start_time ?? "").trim() || null,
    location_label: (ev.location ?? "").trim(),
    is_hidden: false,
    // 정기런 일정만 정기런 행으로 만든다 — 일반 일정(번개 등)은 일반 훈련표 행으로 두어 정기런 카드·자동 출석에 섞이지 않는다
    is_regular_run: isRegularRunEvent,
  });
  if (insertError && insertError.code !== "23505") {
    console.error("[crew-training] ensure event participation day insert", insertError.message);
    return { ok: false, error: "일정 참여를 준비하지 못했습니다." };
  }
  const ensured = await findDay();
  if (ensured && !isRegularRunEvent && ensured.is_hidden !== true && !isTrainingDayVotable(ensured)) {
    return ensureUsable(await fillEmptySummary(ensured));
  }
  return ensureUsable(ensured);
}

/** 캘린더 정기런 일정에서 바로 참여/참여 취소 — 그 날짜 정기런 행으로 이어 자동 출석까지 처리 */
export async function toggleEventRegularRunSignup(
  crewId: string,
  actor: CrewMemberRow,
  eventId: string,
  occurrenceDate: string,
): Promise<
  TrainingResult<{ dayId: string; signedUp: boolean; signupCount: number; signups: TrainingSignup[]; attendedMemberIds: string[] }>
> {
  if (actor.crew_id !== crewId) return { ok: false, error: "이 크루의 크루원만 참여할 수 있습니다." };
  const ensured = await ensureRegularRunDayForEvent(crewId, eventId, occurrenceDate);
  if (!ensured.ok) return { ok: false, error: ensured.error };
  const result = await toggleTrainingSignup(crewId, actor, ensured.day.id);
  if (!result.ok) return { ok: false, error: result.error };
  return {
    ok: true,
    dayId: ensured.day.id,
    signedUp: result.signedUp,
    signupCount: result.signupCount,
    signups: result.signups,
    attendedMemberIds: result.attendedMemberIds,
  };
}

/** 캘린더 정기런 일정에서 운영진 출석 추가/제외 */
export async function toggleEventAttendance(
  crewId: string,
  actor: CrewMemberRow,
  eventId: string,
  occurrenceDate: string,
  memberId: string,
): Promise<TrainingResult<{ dayId: string; attended: boolean; attendedMemberIds: string[] }>> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 출석을 인정할 수 있습니다." };
  }
  const ensured = await ensureRegularRunDayForEvent(crewId, eventId, occurrenceDate);
  if (!ensured.ok) return { ok: false, error: ensured.error };
  const result = await toggleTrainingAttendance(crewId, actor, ensured.day.id, memberId);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, dayId: ensured.day.id, attended: result.attended, attendedMemberIds: result.attendedMemberIds };
}

/* ─────────────────────────── 멤버 탭 출석 토글 (날짜 선택) ─────────────────────────── */

/**
 * 멤버 탭 출석 토글 — 날짜를 고르면 그 날짜의 정기런 행(crew_training_days)을 찾고, 없으면 정기런으로 하나 만든다.
 *  · 출석은 항상 정기런 행(schedule_id)에 붙고, 출석률·출석 랭킹·이달 출석 지표가 모두 이 레코드를 본다
 *  · 이미 그 날짜 훈련 행이 있는데 정기런 표시가 아니면 출석을 누른 날이므로 정기런으로 표시한다(숨김 행은 거부)
 *  · 운영진만 가능 · crew_id 격리 · 새 SQL 없음
 */
export async function toggleDateAttendance(
  crewId: string,
  actor: CrewMemberRow,
  dateInput: string,
  memberId: string,
): Promise<TrainingResult<{ dayId: string; attended: boolean; attendedMemberIds: string[] }>> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 출석을 인정할 수 있습니다." };
  }
  const dateKey = normalizeDateKey(dateInput);
  if (!dateKey) return { ok: false, error: "출석 날짜를 확인해 주세요." };
  const db = getDb();
  const findDay = async (): Promise<CrewTrainingDayRow | null> => {
    const { data } = await db
      .from("crew_training_days")
      .select("*")
      .eq("crew_id", crewId)
      .eq("schedule_date", dateKey)
      .maybeSingle();
    return (data as CrewTrainingDayRow | null) ?? null;
  };
  let day = await findDay();
  if (day && day.is_hidden === true) {
    return { ok: false, error: "숨김 처리된 날짜예요. 다른 날짜를 선택해 주세요." };
  }
  if (day && day.is_regular_run !== true) {
    const { error } = await db
      .from("crew_training_days")
      .update({ is_regular_run: true, updated_at: new Date().toISOString() })
      .eq("id", day.id)
      .eq("crew_id", crewId);
    if (error) {
      console.error("[crew-training] date attendance mark regular", error.message);
      return { ok: false, error: "출석을 처리하지 못했습니다." };
    }
    day = { ...day, is_regular_run: true };
  }
  if (!day) {
    const { error } = await db.from("crew_training_days").insert({
      crew_id: crewId,
      schedule_date: dateKey,
      weekday: weekdayIndexFromDateKey(dateKey),
      training_summary: "정기런",
      is_hidden: false,
      is_regular_run: true,
    });
    if (error && error.code !== "23505") {
      console.error("[crew-training] date attendance insert day", error.message);
      return { ok: false, error: "출석을 처리하지 못했습니다." };
    }
    day = await findDay();
    if (!day) return { ok: false, error: "출석을 처리하지 못했습니다." };
  }
  const result = await toggleTrainingAttendance(crewId, actor, day.id, memberId);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, dayId: day.id, attended: result.attended, attendedMemberIds: result.attendedMemberIds };
}
