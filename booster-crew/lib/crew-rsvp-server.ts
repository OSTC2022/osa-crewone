/**
 * 크루원(CrewOne) — 공개 캘린더(/cal/{token}) 비로그인 간편 참여 체크(RSVP) 서버 로더/검증
 *  · loadPublicRsvpWeek : 이번 주(오늘~+6일) 정기런·크루 일정 + 참여 체크 명단(닉네임만)
 *  · verifyRsvpTarget   : 참여 체크 대상(크루 일정 회차 / 정기런 날짜)이 그 크루·그 날짜에 실제로 있는지
 *  · hashGuestKey       : 브라우저 확인 키(guestKey) → SHA-256 (원문은 DB에 저장하지 않는다)
 *  · 전부 서버 전용(service role) — crew_event_rsvps 는 RLS 전면 차단
 */
import { createHash } from "crypto";

import { expandCrewEventRecurrence, isCrewEventRecurrence } from "@/lib/crew-events";
import { loadCrewCalendarMonth } from "@/lib/crew-events-server";
import {
  isRsvpTargetType,
  rsvpItemKey,
  rsvpWeekRange,
  type PublicRsvpEntry,
  type PublicRsvpItem,
} from "@/lib/crew-rsvp";
import { isDateKey, todayKstDateKey } from "@/lib/kst";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";

export type CrewCalendarCrew = Pick<CrewRow, "id" | "card_customization"> & { name?: string | null };

export type PublicRsvpWeek = {
  enabled: boolean;
  from: string;
  to: string;
  todayKey: string;
  items: PublicRsvpItem[];
};

type RsvpRow = {
  id: string;
  target_type: string;
  event_id: string | null;
  training_day_id: string | null;
  occurrence_date: string;
  nickname: string;
  guest_key_hash?: string | null;
};

/** 브라우저 확인 키(guestKey) → SHA-256 — DB 에는 해시만 저장한다 */
export function hashGuestKey(guestKey: string): string {
  return createHash("sha256").update(`crewone-rsvp:${guestKey}`).digest("hex");
}

function rowKey(row: Pick<RsvpRow, "target_type" | "event_id" | "training_day_id" | "occurrence_date">): string | null {
  if (!isRsvpTargetType(row.target_type)) return null;
  const targetId = row.target_type === "event" ? row.event_id : row.training_day_id;
  if (!targetId) return null;
  const dateKey = String(row.occurrence_date ?? "").slice(0, 10);
  if (!isDateKey(dateKey)) return null;
  return rsvpItemKey(row.target_type, targetId, dateKey);
}

/**
 * 이번 주(오늘~+6일, KST) 정기런·크루 일정 + 참여 체크 명단.
 *  · 공개 캘린더와 같은 publicView 데이터만 쓴다 — 작성자 이름·크루원 이름·대회 참가자 명단은 넣지 않는다
 *  · share.rsvpEnabled 가 꺼져 있으면 명단 없이 enabled:false 만 돌려준다
 */
export async function loadPublicRsvpWeek(
  crew: CrewCalendarCrew,
  share: { rsvpEnabled: boolean },
  opts: { guestKeyHash?: string | null; todayKey?: string } = {},
): Promise<PublicRsvpWeek> {
  const todayKey = opts.todayKey && isDateKey(opts.todayKey) ? opts.todayKey : todayKstDateKey();
  const { from, to } = rsvpWeekRange(todayKey);
  if (!share.rsvpEnabled) {
    return { enabled: false, from, to, todayKey, items: [] };
  }

  const db = getDb();
  const months = from.slice(0, 7) === to.slice(0, 7) ? [from.slice(0, 7)] : [from.slice(0, 7), to.slice(0, 7)];
  const [monthDataList, rsvpRes] = await Promise.all([
    Promise.all(months.map((monthKey) => loadCrewCalendarMonth(crew, monthKey, { publicView: true }))),
    db
      .from("crew_event_rsvps")
      .select("id, target_type, event_id, training_day_id, occurrence_date, nickname, guest_key_hash")
      .eq("crew_id", crew.id)
      .gte("occurrence_date", from)
      .lte("occurrence_date", to)
      .order("created_at", { ascending: true }),
  ]);
  if (rsvpRes.error) console.error("[crew-rsvp] week rows", rsvpRes.error.message);

  const entriesByKey = new Map<string, PublicRsvpEntry[]>();
  for (const row of (rsvpRes.data ?? []) as RsvpRow[]) {
    const key = rowKey(row);
    if (!key) continue;
    const list = entriesByKey.get(key) ?? [];
    const entry: PublicRsvpEntry = { id: row.id, nickname: row.nickname };
    if (opts.guestKeyHash && row.guest_key_hash && row.guest_key_hash === opts.guestKeyHash) entry.owned = true;
    list.push(entry);
    entriesByKey.set(key, list);
  }

  const itemsByKey = new Map<string, PublicRsvpItem>();
  for (const monthData of monthDataList) {
    for (const ev of monthData.events) {
      if (ev.dateKey < from || ev.dateKey > to) continue;
      const key = rsvpItemKey("event", ev.id, ev.dateKey);
      if (itemsByKey.has(key)) continue;
      itemsByKey.set(key, {
        key,
        targetType: "event",
        targetId: ev.id,
        occurrenceDate: ev.dateKey,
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
    for (const run of monthData.regularRuns) {
      if (run.dateKey < from || run.dateKey > to) continue;
      const key = rsvpItemKey("regular", run.id, run.dateKey);
      if (itemsByKey.has(key)) continue;
      itemsByKey.set(key, {
        key,
        targetType: "regular",
        targetId: run.id,
        occurrenceDate: run.dateKey,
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
  }

  const items = [...itemsByKey.values()]
    .map((item) => {
      const rsvps = entriesByKey.get(item.key) ?? [];
      return { ...item, count: rsvps.length, rsvps };
    })
    .sort(
      (a, b) =>
        a.occurrenceDate.localeCompare(b.occurrenceDate) ||
        (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") ||
        a.title.localeCompare(b.title, "ko"),
    );

  return { enabled: true, from, to, todayKey, items };
}

/**
 * 참여 체크 대상 검증 — 그 크루의 실제 일정 회차(반복 포함) 또는 정기런 날짜인지.
 *  · 대상이 이 크루 것이 아니면 404, 날짜가 맞지 않으면 400
 */
export async function verifyRsvpTarget(
  crewId: string,
  targetType: string,
  targetId: string,
  occurrenceDate: string,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const db = getDb();
  if (!isRsvpTargetType(targetType)) {
    return { ok: false, error: "참여 체크할 일정을 확인해 주세요.", status: 400 };
  }
  if (!isDateKey(occurrenceDate)) {
    return { ok: false, error: "참여 체크할 날짜를 확인해 주세요.", status: 400 };
  }
  if (targetType === "event") {
    const { data } = await db
      .from("crew_events")
      .select("id, event_date, recurrence, recurrence_until")
      .eq("id", targetId)
      .eq("crew_id", crewId)
      .maybeSingle();
    if (!data) return { ok: false, error: "참여 체크할 일정을 찾을 수 없어요.", status: 404 };
    const row = data as { event_date: string; recurrence?: string | null; recurrence_until?: string | null };
    const startDate = String(row.event_date ?? "").slice(0, 10);
    const recurrence = isCrewEventRecurrence(row.recurrence) ? row.recurrence : "none";
    const until = row.recurrence_until ? String(row.recurrence_until).slice(0, 10) : null;
    const dates = expandCrewEventRecurrence(startDate, recurrence, until, occurrenceDate, occurrenceDate);
    if (dates.length === 0) return { ok: false, error: "이 날짜에는 일정이 없어요.", status: 400 };
    return { ok: true };
  }
  const { data } = await db
    .from("crew_training_days")
    .select("id, schedule_date, is_regular_run, is_hidden")
    .eq("id", targetId)
    .eq("crew_id", crewId)
    .maybeSingle();
  if (!data) return { ok: false, error: "참여 체크할 정기런을 찾을 수 없어요.", status: 404 };
  const row = data as { schedule_date: string; is_regular_run?: boolean | null; is_hidden?: boolean | null };
  if (row.is_regular_run !== true || row.is_hidden === true) {
    return { ok: false, error: "참여 체크할 정기런을 찾을 수 없어요.", status: 404 };
  }
  if (String(row.schedule_date ?? "").slice(0, 10) !== occurrenceDate) {
    return { ok: false, error: "이 날짜에는 정기런이 없어요.", status: 400 };
  }
  return { ok: true };
}
