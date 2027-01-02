import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { isCrewAdmin, isPlatformAdmin, resolveManagedCrew } from "@/lib/auth";
import { parseCrewCardCustomization } from "@/lib/crew-card-custom";
import {
  defaultEventRsvpEnabled,
  parseCrewEventOptionsMap,
  parseEventPollInput,
  setEventOption,
  withCrewEventOptions,
} from "@/lib/crew-event-options";
import { createCrewVoteRecord, deleteCrewVoteRecord, updateCrewVoteRecord } from "@/lib/crew-votes-server";
import {
  CREW_EVENT_LOCATION_MAX,
  CREW_EVENT_MEMO_MAX,
  CREW_EVENT_TIME_REGEX,
  CREW_EVENT_TITLE_MAX,
  crewEventRecurrenceLabel,
  isCalendarMonthKey,
  isCrewEventRecurrence,
  isCrewEventType,
  parseCrewDdaySetting,
  type CrewDdaySetting,
} from "@/lib/crew-events";
import { loadCrewCalendarMonth, loadCrewDdayContext, withDdaySetting } from "@/lib/crew-events-server";
import { invalidateTtlCache } from "@/lib/server-cache";
import { getCrewApprovedMemberIds, notifyMembers } from "@/lib/social";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * 크루방 캘린더 API — 크루 일정(crew_events) CRUD + 달력 조회
 *  · GET    /api/crew/events?crewId=...&month=YYYY-MM
 *      → { month: { events, races, regularRuns, ... }, ddaySetting, dday }
 *  · POST   /api/crew/events  { crewId, id?, title, eventType, eventDate, startTime?, location?, memo?, pinnedDday?,
 *      recurrence?('none'|'weekly'|'biweekly'|'monthly'), recurrenceUntil?(YYYY-MM-DD), isRegularRun?,
 *      rsvpEnabled?, poll?({ title?, options[] } | null) }
 *      · 참여 옵션: rsvpEnabled(일정 카드 참여 스위치 ON/OFF) · poll(메뉴 투표 — 기존 crew_votes 재사용, null 이면 연결 투표 삭제)
 *      · 일정↔투표 연결·참여 버튼 설정은 crews.card_customization.calendarEventOptions JSONB 에 저장(새 DB 컬럼 없음)
 *      → 등록/수정 (크루장·운영진·플랫폼 관리자) · pinnedDday=true 면 크루 카드 D-Day로 고정
 *      · 반복 일정은 원본 1행에 규칙을 저장하고 달력 조회 때 회차 날짜로 펼친다(수정·삭제는 반복 전체)
 *      · isRegularRun=true 면 캘린더에 '정기런' 배지 표시
 *  · DELETE /api/crew/events  { crewId, id }
 *      → 삭제 (반복 일정은 반복 전체 삭제 · 고정 일정이었다면 자동 D-Day로 되돌림)
 */

function revalidateCrewCards(crewId: string) {
  revalidatePath("/", "layout");
  revalidatePath("/home");
  revalidatePath("/crew");
  revalidatePath("/lounge");
  revalidatePath("/hall");
  revalidatePath(`/crews/${crewId}`);
  revalidatePath(`/crews/${crewId}/room`);
  revalidatePath(`/crews/${crewId}/calendar`);
  invalidateTtlCache("crew-directory");
}

function canSeeCrewCalendar(managed: NonNullable<Awaited<ReturnType<typeof resolveManagedCrew>>>): boolean {
  if (managed.viaPlatformAdmin) return true;
  const status = managed.membership?.joinStatus ?? managed.member.join_status ?? "approved";
  return status === "approved";
}

function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  return d.toISOString().slice(0, 10) === value;
}

export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const url = new URL(request.url);
  const crewId = (url.searchParams.get("crewId") ?? "").trim();
  const month = (url.searchParams.get("month") ?? "").trim();

  const managed = await resolveManagedCrew(auth.session, crewId);
  if (!managed || !canSeeCrewCalendar(managed)) {
    return jsonError("이 크루의 캘린더를 볼 권한이 없습니다.", 403);
  }
  const canManage = isCrewAdmin(managed.member) || isPlatformAdmin(managed.member);

  const [monthData, ddayContext] = await Promise.all([
    loadCrewCalendarMonth(managed.crew, isCalendarMonthKey(month) ? month : null, {
      canManage,
      viewerMemberId: managed.member.id,
    }),
    loadCrewDdayContext(managed.crew),
  ]);
  return jsonOk({
    month: monthData,
    ddaySetting: ddayContext.setting,
    dday: ddayContext.dday,
  });
}

export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const body = await readJsonBody(request);
  const crewId = str(body.crewId);

  const managed = await resolveManagedCrew(auth.session, crewId);
  if (!managed) return jsonError("소속 크루가 없습니다.", 403);
  const { member, crew } = managed;
  if (!(isCrewAdmin(member) || isPlatformAdmin(member))) {
    return jsonError("크루장·운영진만 크루 일정을 추가·수정할 수 있습니다.", 403);
  }

  const title = str(body.title);
  if (!title) return jsonError("일정 제목을 입력해 주세요.", 400);
  if (title.length > CREW_EVENT_TITLE_MAX) {
    return jsonError(`일정 제목은 ${CREW_EVENT_TITLE_MAX}자 이내로 입력해 주세요.`, 400);
  }
  const eventTypeRaw = str(body.eventType) || "정모";
  if (!isCrewEventType(eventTypeRaw)) {
    return jsonError("일정 종류는 정모·번개·훈련·대회·기타 중에서 선택해 주세요.", 400);
  }
  const eventDate = str(body.eventDate);
  if (!isValidDateKey(eventDate)) {
    return jsonError("날짜를 올바르게 선택해 주세요.", 400);
  }
  const startTimeRaw = str(body.startTime);
  if (startTimeRaw && !CREW_EVENT_TIME_REGEX.test(startTimeRaw)) {
    return jsonError("시간은 HH:MM 형식으로 입력해 주세요.", 400);
  }
  const startTime = startTimeRaw || null;
  const location = str(body.location).slice(0, CREW_EVENT_LOCATION_MAX) || null;
  const memo = str(body.memo).slice(0, CREW_EVENT_MEMO_MAX) || null;
  const pinnedDday = body.pinnedDday === true;
  const recurrenceRaw = str(body.recurrence) || "none";
  if (!isCrewEventRecurrence(recurrenceRaw)) {
    return jsonError("반복은 반복 안 함·매주·격주·매월 중에서 선택해 주세요.", 400);
  }
  const recurrenceUntilRaw = str(body.recurrenceUntil);
  let recurrenceUntil: string | null = null;
  if (recurrenceRaw !== "none" && recurrenceUntilRaw) {
    if (!isValidDateKey(recurrenceUntilRaw)) {
      return jsonError("반복 종료일을 올바르게 선택해 주세요.", 400);
    }
    if (recurrenceUntilRaw < eventDate) {
      return jsonError("반복 종료일은 시작일과 같거나 이후여야 합니다.", 400);
    }
    recurrenceUntil = recurrenceUntilRaw;
  }
  const isRegularRun = body.isRegularRun === true;
  const id = str(body.id);

  // 참여 옵션 — rsvpEnabled(참여 버튼) · poll(투표: null 이면 연결 투표 제거, 없으면 그대로 두기)
  const hasRsvpInput = typeof body.rsvpEnabled === "boolean";
  const rawPoll = body.poll;
  let pollWasProvided = false;
  let pollInput: { title: string; options: string[] } | null = null;
  if (rawPoll === null) {
    pollWasProvided = true;
  } else if (rawPoll && typeof rawPoll === "object" && !Array.isArray(rawPoll)) {
    pollWasProvided = true;
    const parsedPoll = parseEventPollInput(rawPoll, title);
    if (!parsedPoll.ok) return jsonError(parsedPoll.error, 400);
    pollInput = parsedPoll.value;
  }

  const db = getDb();
  const nowIso = new Date().toISOString();
  const currentSetting = parseCrewDdaySetting(parseCrewCardCustomization(crew.card_customization).ddaySetting);

  type EventRow = {
    id: string;
    crew_id: string;
    title: string;
    event_type: string;
    event_date: string;
    start_time: string | null;
    location: string | null;
    memo: string | null;
    is_pinned_dday: boolean;
    is_regular_run?: boolean;
    recurrence?: string;
    recurrence_until?: string | null;
    created_by: string | null;
  };

  let previous: EventRow | null = null;
  let saved: EventRow | null = null;
  let createdNew = false;

  if (id) {
    const { data: existingRow, error: fetchErr } = await db
      .from("crew_events")
      .select("*")
      .eq("id", id)
      .eq("crew_id", crew.id)
      .maybeSingle();
    if (fetchErr) {
      console.error("[crew/events] fetch existing", fetchErr.message);
      return jsonError("일정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
    }
    if (!existingRow) return jsonError("수정할 일정을 찾을 수 없습니다.", 404);
    previous = existingRow as EventRow;
    const { data, error } = await db
      .from("crew_events")
      .update({
        title,
        event_type: eventTypeRaw,
        event_date: eventDate,
        start_time: startTime,
        location,
        memo,
        recurrence: recurrenceRaw,
        recurrence_until: recurrenceUntil,
        is_regular_run: isRegularRun,
        updated_at: nowIso,
      })
      .eq("id", id)
      .eq("crew_id", crew.id)
      .select("*")
      .maybeSingle();
    if (error || !data) {
      console.error("[crew/events] update", error?.message);
      return jsonError("일정을 수정하지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
    }
    saved = data as EventRow;
  } else {
    const { data, error } = await db
      .from("crew_events")
      .insert({
        crew_id: crew.id,
        title,
        event_type: eventTypeRaw,
        event_date: eventDate,
        start_time: startTime,
        location,
        memo,
        is_pinned_dday: false,
        recurrence: recurrenceRaw,
        recurrence_until: recurrenceUntil,
        is_regular_run: isRegularRun,
        created_by: member.id,
      })
      .select("*")
      .maybeSingle();
    if (error || !data) {
      console.error("[crew/events] insert", error?.message);
      return jsonError("일정을 추가하지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
    }
    saved = data as EventRow;
    createdNew = true;
  }

  /* ── 참여 옵션 저장 — 참여 버튼(rsvp) · 연결 투표(crew_votes 재사용) ── */
  const optionMap = parseCrewEventOptionsMap(crew.card_customization);
  const existingOption = optionMap[saved.id];
  const rsvpEnabled = hasRsvpInput
    ? body.rsvpEnabled === true
    : (existingOption?.rsvp ?? defaultEventRsvpEnabled(eventTypeRaw, isRegularRun));

  let linkedPollId: string | null = existingOption?.pollId ?? null;
  let pollWriteError: string | null = null;
  if (pollInput) {
    if (linkedPollId) {
      // 기존 연결 투표가 있으면 제목·선택지를 수정한다(없으면 새 투표로 대체)
      const updatedVote = await updateCrewVoteRecord(crew.id, linkedPollId, {
        title: pollInput.title,
        options: pollInput.options,
      });
      if (!updatedVote.ok) {
        const { data: aliveVote } = await db
          .from("crew_votes")
          .select("id")
          .eq("id", linkedPollId)
          .eq("crew_id", crew.id)
          .maybeSingle();
        if (aliveVote) pollWriteError = updatedVote.error;
        else linkedPollId = null;
      }
    }
    if (!pollWriteError && !linkedPollId) {
      const createdVote = await createCrewVoteRecord({
        crewId: crew.id,
        createdBy: member.id,
        title: pollInput.title,
        description: null,
        allowMultiple: false,
        closesAt: null,
        options: pollInput.options,
      });
      if (createdVote.ok) linkedPollId = createdVote.voteId;
      else pollWriteError = createdVote.error;
    }
  } else if (pollWasProvided && linkedPollId) {
    // 투표 만들기 OFF 로 저장 — 연결된 투표와 응답을 함께 지운다
    const deletedVote = await deleteCrewVoteRecord(crew.id, linkedPollId);
    if (deletedVote.ok) linkedPollId = null;
    else pollWriteError = deletedVote.error;
  }
  if (pollWriteError) {
    // 새 일정을 만들다 투표 저장이 실패하면 빈 일정이 남지 않게 되돌린다
    if (createdNew) await db.from("crew_events").delete().eq("id", saved.id).eq("crew_id", crew.id);
    return jsonError(pollWriteError, 500);
  }
  const nextOptions = setEventOption(optionMap, saved.id, {
    rsvp: rsvpEnabled,
    ...(linkedPollId ? { pollId: linkedPollId } : {}),
  });

  /* ── 크루 카드 D-Day 고정 연동 ── */
  let nextSetting: CrewDdaySetting = currentSetting;
  if (pinnedDday) {
    // 다른 일정 고정 해제 → 이 일정 고정 (부분 유니크 인덱스: 크루당 1개)
    await db
      .from("crew_events")
      .update({ is_pinned_dday: false, updated_at: nowIso })
      .eq("crew_id", crew.id)
      .eq("is_pinned_dday", true)
      .neq("id", saved.id);
    const { error: pinErr } = await db
      .from("crew_events")
      .update({ is_pinned_dday: true, updated_at: nowIso })
      .eq("id", saved.id)
      .eq("crew_id", crew.id);
    if (pinErr) {
      console.error("[crew/events] pin", pinErr.message);
      return jsonError("일정은 저장했지만 카드 D-Day 고정에 실패했습니다. 잠시 후 다시 시도해 주세요.", 500);
    }
    nextSetting = { enabled: true, sourceType: "event", eventId: saved.id, label: title, targetDate: eventDate };
  } else {
    if (previous?.is_pinned_dday) {
      await db
        .from("crew_events")
        .update({ is_pinned_dday: false, updated_at: nowIso })
        .eq("id", saved.id)
        .eq("crew_id", crew.id);
    }
    if (currentSetting.sourceType === "event" && currentSetting.eventId === saved.id) {
      // 고정을 풀면 크루 카드는 자동(가장 가까운 일정·대회) D-Day로 되돌린다
      nextSetting = { enabled: currentSetting.enabled, sourceType: "auto" };
    }
  }

  let nextCustomization = withCrewEventOptions(crew.card_customization, nextOptions);
  if (JSON.stringify(nextSetting) !== JSON.stringify(currentSetting)) {
    nextCustomization = withDdaySetting(nextCustomization, nextSetting);
  }
  if (JSON.stringify(nextCustomization) !== JSON.stringify(crew.card_customization)) {
    const { error: customErr } = await db
      .from("crews")
      .update({ card_customization: nextCustomization, updated_at: nowIso })
      .eq("id", crew.id);
    if (customErr) console.error("[crew/events] card_customization update", customErr.message);
  }

  const updatedCrew = { id: crew.id, card_customization: nextCustomization };
  const [monthData, ctx] = await Promise.all([
    loadCrewCalendarMonth(updatedCrew, eventDate.slice(0, 7), { canManage: true, viewerMemberId: member.id }),
    loadCrewDdayContext(updatedCrew),
  ]);
  revalidateCrewCards(crew.id);

  // 새 일정 등록 — 크루 승인 크루원 전체에게 (작성자 제외 · schedule ON/OFF 필터 · 인앱+웹 푸시)
  if (createdNew) {
    after(async () => {
      const memberIds = await getCrewApprovedMemberIds(crew.id);
      const bodyParts = [
        `[${eventTypeRaw}] ${eventDate}${startTime ? ` ${startTime}` : ""}`,
        recurrenceRaw !== "none" ? `${crewEventRecurrenceLabel(recurrenceRaw)} 반복` : "",
        isRegularRun ? "정기런" : "",
        location ? `📍 ${location}` : "",
      ].filter(Boolean);
      await notifyMembers({
        memberIds,
        category: "schedule",
        type: "crew_schedule",
        title: `📅 '${crew.name}' 새 일정: ${title}`,
        body: bodyParts.join(" · "),
        linkUrl: `/crews/${crew.id}/calendar`,
        actorMemberId: member.id,
        pushTag: `crew_schedule:${saved?.id ?? "new"}`,
      });
    });
  }

  return jsonOk({
    event: monthData.events.find((e) => e.id === saved.id && e.dateKey === eventDate) ?? monthData.events.find((e) => e.id === saved.id) ?? null,
    month: monthData,
    ddaySetting: ctx.setting,
    dday: ctx.dday,
  });
}

export async function DELETE(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const id = str(body.id);
  if (!id) return jsonError("삭제할 일정을 선택해 주세요.", 400);

  const managed = await resolveManagedCrew(auth.session, crewId);
  if (!managed) return jsonError("소속 크루가 없습니다.", 403);
  const { member, crew } = managed;
  if (!(isCrewAdmin(member) || isPlatformAdmin(member))) {
    return jsonError("크루장·운영진만 크루 일정을 삭제할 수 있습니다.", 403);
  }

  const db = getDb();
  const { data: row, error: fetchErr } = await db
    .from("crew_events")
    .select("id, title, event_date, is_pinned_dday")
    .eq("id", id)
    .eq("crew_id", crew.id)
    .maybeSingle();
  if (fetchErr) {
    console.error("[crew/events] fetch delete", fetchErr.message);
    return jsonError("일정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }
  if (!row) return jsonError("삭제할 일정을 찾을 수 없습니다.", 404);

  const { error: delErr } = await db.from("crew_events").delete().eq("id", id).eq("crew_id", crew.id);
  if (delErr) {
    console.error("[crew/events] delete", delErr.message);
    return jsonError("일정을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }

  const nowIso = new Date().toISOString();
  const currentSetting = parseCrewDdaySetting(parseCrewCardCustomization(crew.card_customization).ddaySetting);
  // 연결된 투표·참여 옵션 정리 — 일정과 함께 투표(선택지·응답)도 지우고 옵션 맵에서 뺀다
  const optionMap = parseCrewEventOptionsMap(crew.card_customization);
  const deletedOption = optionMap[id];
  if (deletedOption?.pollId) {
    const deletedVote = await deleteCrewVoteRecord(crew.id, deletedOption.pollId);
    if (!deletedVote.ok) console.error("[crew/events] delete linked vote", deletedVote.error);
  }
  let nextCustomization = withCrewEventOptions(crew.card_customization, setEventOption(optionMap, id, null));
  if (currentSetting.sourceType === "event" && currentSetting.eventId === id) {
    const nextSetting: CrewDdaySetting = { enabled: currentSetting.enabled, sourceType: "auto" };
    nextCustomization = withDdaySetting(nextCustomization, nextSetting);
  }
  if (JSON.stringify(nextCustomization) !== JSON.stringify(crew.card_customization)) {
    const { error: customErr } = await db
      .from("crews")
      .update({ card_customization: nextCustomization, updated_at: nowIso })
      .eq("id", crew.id);
    if (customErr) console.error("[crew/events] delete card_customization update", customErr.message);
  }

  const updatedCrew = { id: crew.id, card_customization: nextCustomization };
  const [monthData, ctx] = await Promise.all([
    loadCrewCalendarMonth(updatedCrew, String(row.event_date ?? "").slice(0, 7), {
      canManage: true,
      viewerMemberId: member.id,
    }),
    loadCrewDdayContext(updatedCrew),
  ]);
  revalidateCrewCards(crew.id);

  return jsonOk({
    deletedId: id,
    month: monthData,
    ddaySetting: ctx.setting,
    dday: ctx.dday,
  });
}
