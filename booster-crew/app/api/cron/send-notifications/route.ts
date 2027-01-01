import { createHash, timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { getSession, isPlatformAdmin } from "@/lib/auth";
import { addDaysToDateKey, todayKstDateKey } from "@/lib/kst";
import { parseMarathonRegistrationPeriod } from "@/lib/marathon-sync";
import { notifyMembers } from "@/lib/social";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function hasCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  // fail-closed — CRON_SECRET 미설정 시 Vercel Cron 포함 모든 비관리자 호출을 401 로 막는다
  if (!secret) return false;
  // 길이 차이로 인한 조기 반환을 없애기 위해 SHA-256 다이제스트로 timing-safe 비교
  const provided = createHash("sha256").update(request.headers.get("authorization") ?? "").digest();
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(provided, expected);
}

async function isAuthorized(request: Request): Promise<boolean> {
  // x-vercel-cron 헤더는 외부에서 위조할 수 있어 인증에 쓰지 않는다.
  //  · Vercel Cron 은 CRON_SECRET 이 설정되면 Authorization: Bearer <CRON_SECRET> 를 자동 전송한다.
  //  · 그 외에는 플랫폼 관리자 세션만 허용.
  if (hasCronSecret(request)) return true;
  const session = await getSession();
  return Boolean(session && isPlatformAdmin(session.member));
}

type AlertEventRow = {
  id: string;
  title: string;
  event_date: string;
  location_label: string | null;
  region: string | null;
  registration_period: string | null;
  registration_start_date: string | null;
  registration_end_date: string | null;
  status: string | null;
  is_hidden: boolean | null;
};

type PlannedAlert = {
  kind: "reg_start" | "race_soon";
  stage: "d0" | "d1" | "d7";
  eventId: string;
  title: string;
  sentKey: string;
  candidates: number;
  alreadyLogged: number;
  toNotify: number;
  notified?: number;
  push?: { sent: number; removed: number; failed: number; configured: boolean } | null;
};

function dateKeyOf(value: unknown): string {
  return String(value ?? "").slice(0, 10);
}

function shortDateLabel(dateKey: string): string {
  const raw = dateKeyOf(dateKey);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const [, mm, dd] = raw.split("-");
  return `${mm}.${dd}`;
}

/**
 * 알림 발송 크론 — 매일 KST 09:00 (Vercel Cron: 0 0 * * * UTC)
 *  1) 🔔 접수 알림 구독한 대회의 '접수 시작일' 이 오늘(D-0) 이거나 내일(D-1) 인 건
 *  2) 참여 신청한 대회(event_date)가 D-7 이거나 D-1 인 건
 *  · notification_dispatch_log(member_id, sent_key) 로 1회만 발송
 *  · notification_prefs.marathon === false 인 회원은 인앱·푸시 모두 제외 (notifyMembers 가 처리)
 *  · ?dryRun=1 → 실제 발송·기록 없이 대상만 집계, ?date=YYYY-MM-DD → 기준일 덮어쓰기(검증용)
 */
export async function GET(request: Request) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(request.url);
  const dryRun = url.searchParams.get("dryRun") === "1" || url.searchParams.get("dryRun") === "true";
  const dateParam = (url.searchParams.get("date") ?? "").trim();
  const today = /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : todayKstDateKey();
  const tomorrow = addDaysToDateKey(today, 1);
  const inSevenDays = addDaysToDateKey(today, 7);

  const db = getDb();
  const planned: PlannedAlert[] = [];
  let totalNotified = 0;
  let totalPushSent = 0;
  let totalPushRemoved = 0;

  try {
    const [startTodayRes, startTomorrowRes, startNullRes, raceSoonRes] = await Promise.all([
      db
        .from("crew_shared_marathons")
        .select(
          "id, title, event_date, location_label, region, registration_period, registration_start_date, registration_end_date, status, is_hidden",
        )
        .eq("is_hidden", false)
        .neq("status", "cancelled")
        .eq("registration_start_date", today),
      db
        .from("crew_shared_marathons")
        .select(
          "id, title, event_date, location_label, region, registration_period, registration_start_date, registration_end_date, status, is_hidden",
        )
        .eq("is_hidden", false)
        .neq("status", "cancelled")
        .eq("registration_start_date", tomorrow),
      db
        .from("crew_shared_marathons")
        .select(
          "id, title, event_date, location_label, region, registration_period, registration_start_date, registration_end_date, status, is_hidden",
        )
        .eq("is_hidden", false)
        .neq("status", "cancelled")
        .is("registration_start_date", null)
        .not("registration_period", "is", null),
      db
        .from("crew_shared_marathons")
        .select(
          "id, title, event_date, location_label, region, registration_period, registration_start_date, registration_end_date, status, is_hidden",
        )
        .eq("is_hidden", false)
        .neq("status", "cancelled")
        .in("event_date", [tomorrow, inSevenDays]),
    ]);

    // 접수 시작 D-0 / D-1 후보 (registration_start_date 가 비어 있으면 registration_period 에서 파생)
    const regTargets = new Map<string, { row: AlertEventRow; stage: "d0" | "d1" }>();
    for (const row of ((startTodayRes.data as AlertEventRow[] | null) ?? [])) {
      regTargets.set(row.id, { row, stage: "d0" });
    }
    for (const row of ((startTomorrowRes.data as AlertEventRow[] | null) ?? [])) {
      regTargets.set(row.id, { row, stage: "d1" });
    }
    for (const row of ((startNullRes.data as AlertEventRow[] | null) ?? [])) {
      const start = parseMarathonRegistrationPeriod(row.registration_period).start;
      if (start === today) regTargets.set(row.id, { row, stage: "d0" });
      else if (start === tomorrow) regTargets.set(row.id, { row, stage: "d1" });
    }

    const raceTargets = new Map<string, { row: AlertEventRow; stage: "d1" | "d7" }>();
    for (const row of ((raceSoonRes.data as AlertEventRow[] | null) ?? [])) {
      const eventDate = dateKeyOf(row.event_date);
      if (eventDate === tomorrow) raceTargets.set(row.id, { row, stage: "d1" });
      else if (eventDate === inSevenDays) raceTargets.set(row.id, { row, stage: "d7" });
    }

    // 구독·신청·발송로그를 한 번에 조회
    const allEventIds = Array.from(new Set([...regTargets.keys(), ...raceTargets.keys()]));
    if (allEventIds.length === 0) {
      return NextResponse.json({
        ok: true,
        today,
        dryRun,
        planned: [],
        totalNotified: 0,
        totalPushSent: 0,
        totalPushRemoved: 0,
        message: "오늘 발송할 대회 알림이 없습니다.",
      });
    }

    const [alertSubsRes, signupsRes] = await Promise.all([
      db.from("marathon_alert_subscriptions").select("event_id, member_id").in("event_id", allEventIds),
      db.from("crew_shared_marathon_signups").select("event_id, member_id, distances").in("event_id", allEventIds),
    ]);
    const alertSubsByEvent = new Map<string, string[]>();
    for (const r of ((alertSubsRes.data as { event_id: string; member_id: string }[] | null) ?? [])) {
      const list = alertSubsByEvent.get(r.event_id) ?? [];
      list.push(r.member_id);
      alertSubsByEvent.set(r.event_id, list);
    }
    const signupsByEvent = new Map<string, string[]>();
    for (const r of ((signupsRes.data as { event_id: string; member_id: string }[] | null) ?? [])) {
      const list = signupsByEvent.get(r.event_id) ?? [];
      list.push(r.member_id);
      signupsByEvent.set(r.event_id, list);
    }

    // 발송 로그(sent_key) 조회
    const sentKeys: string[] = [];
    for (const [eventId, { stage }] of regTargets) sentKeys.push(`marathon:reg_start:${eventId}:${stage}`);
    for (const [eventId, { stage }] of raceTargets) sentKeys.push(`marathon:race:${eventId}:${stage}`);
    const { data: logRows } = await db
      .from("notification_dispatch_log")
      .select("member_id, sent_key")
      .in("sent_key", sentKeys);
    const loggedSet = new Set(
      ((logRows as { member_id: string; sent_key: string }[] | null) ?? []).map((r) => `${r.member_id}|${r.sent_key}`),
    );

    async function dispatch(input: {
      kind: "reg_start" | "race_soon";
      stage: "d0" | "d1" | "d7";
      row: AlertEventRow;
      sentKey: string;
      type: string;
      title: string;
      body: string;
      candidateIds: string[];
    }): Promise<void> {
      const candidates = Array.from(new Set(input.candidateIds.filter(Boolean)));
      const fresh = candidates.filter((id) => !loggedSet.has(`${id}|${input.sentKey}`));
      const item: PlannedAlert = {
        kind: input.kind,
        stage: input.stage,
        eventId: input.row.id,
        title: input.row.title,
        sentKey: input.sentKey,
        candidates: candidates.length,
        alreadyLogged: candidates.length - fresh.length,
        toNotify: fresh.length,
      };
      if (fresh.length > 0 && !dryRun) {
        const result = await notifyMembers({
          memberIds: fresh,
          category: "marathon",
          type: input.type,
          title: input.title,
          body: input.body,
          linkUrl: "/lounge?tab=marathon",
          actorMemberId: null,
          pushTag: `${input.type}:${input.row.id}:${input.stage}`,
        });
        item.notified = result.count;
        item.push = result.push
          ? {
              sent: result.push.sent,
              removed: result.push.removed,
              failed: result.push.failed,
              configured: result.push.configured,
            }
          : null;
        totalNotified += result.count;
        totalPushSent += result.push?.sent ?? 0;
        totalPushRemoved += result.push?.removed ?? 0;
        if (result.memberIds.length > 0) {
          const logRowsToInsert = result.memberIds.map((memberId) => ({
            member_id: memberId,
            sent_key: input.sentKey,
            category: "marathon",
          }));
          const { error: logError } = await db
            .from("notification_dispatch_log")
            .upsert(logRowsToInsert, { onConflict: "member_id,sent_key", ignoreDuplicates: true });
          if (logError) console.warn("[cron/send-notifications] log insert", logError.message);
          for (const memberId of result.memberIds) loggedSet.add(`${memberId}|${input.sentKey}`);
        }
      }
      planned.push(item);
    }

    for (const [eventId, { row, stage }] of regTargets) {
      const isToday = stage === "d0";
      const period = row.registration_period?.trim() || (row.registration_end_date ? `~${dateKeyOf(row.registration_end_date)}` : "");
      const bodyParts = [
        `${shortDateLabel(row.event_date)} 대회 · ${isToday ? "오늘 접수 시작!" : "내일(D-1) 접수 시작!"}`,
        period ? `접수기간 ${period}` : "",
        row.location_label || row.region ? `📍 ${[row.region, row.location_label].filter(Boolean).join(" · ")}` : "",
      ].filter(Boolean);
      await dispatch({
        kind: "reg_start",
        stage,
        row,
        sentKey: `marathon:reg_start:${eventId}:${stage}`,
        type: "marathon_reg_start",
        title: `🔔 '${row.title}' ${isToday ? "접수 시작 오늘!" : "접수 시작 내일(D-1)!"}`,
        body: bodyParts.join(" · "),
        candidateIds: alertSubsByEvent.get(eventId) ?? [],
      });
    }

    for (const [eventId, { row, stage }] of raceTargets) {
      const isD1 = stage === "d1";
      const where = [row.region, row.location_label].filter(Boolean).join(" · ");
      await dispatch({
        kind: "race_soon",
        stage,
        row,
        sentKey: `marathon:race:${eventId}:${stage}`,
        type: "marathon_race_soon",
        title: `🏃 '${row.title}' 대회 ${isD1 ? "D-1" : "D-7"}`,
        body: `${shortDateLabel(row.event_date)} 대회가 ${isD1 ? "내일이에요!" : "일주일 남았어요."}${where ? ` · 📍 ${where}` : ""} · 홈에서 기록 부시길!`,
        candidateIds: signupsByEvent.get(eventId) ?? [],
      });
    }

    return NextResponse.json({
      ok: true,
      today,
      dryRun,
      planned,
      totalNotified,
      totalPushSent,
      totalPushRemoved,
    });
  } catch (error) {
    console.error("[cron/send-notifications]", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "알림 발송 중 오류가 발생했습니다.", today, dryRun, planned },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  return GET(request);
}
