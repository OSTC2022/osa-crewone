import { jsonError, jsonOk, readJsonBody, str } from "@/lib/api";
import { getSession, isCrewAdmin, isPlatformAdmin, sessionMemberForCrew } from "@/lib/auth";
import { parseChallengeInput } from "@/lib/challenges";
import { isDateKey } from "@/lib/kst";
import { getDb } from "@/lib/supabase";
import type {
  CrewChallengeAdjustmentRow,
  CrewChallengeEventRow,
  CrewChallengeRow,
  CrewRow,
} from "@/lib/types";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";

async function requireCrewSession(crewId: string) {
  const session = await getSession();
  if (!session) return { error: jsonError("로그인이 필요합니다.", 401) } as const;
  // 다중 크루 — 이 크루의 승인 소속이면 활성 크루와 무관하게 이용 가능
  const scoped = crewId ? sessionMemberForCrew(session, crewId) : null;
  if (!crewId || !scoped || (scoped.membership.joinStatus ?? "approved") !== "approved") {
    return { error: jsonError("이 크루의 크루원만 이용할 수 있습니다.", 403) } as const;
  }
  return { session, crew: scoped.membership.crew, member: scoped.member } as const;
}

async function resolveCrew(crewId: string): Promise<CrewRow | null> {
  const db = getDb();
  const { data } = await db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("id", crewId).maybeSingle();
  return (data as CrewRow | null) ?? null;
}

/**
 * 크루방 내부 마일리지 챌린지 관리 API
 *  · create  : 챌린지 생성 + 즉시 시작([챌린지 시작])  — 크루장·운영진 전용
 *  · update  : 진행 중인 챌린지 규칙 수정              — 크루장·운영진 전용
 *  · end     : 진행 중인 챌린지 종료([종료])            — 크루장·운영진 전용
 *  · delete  : 챌린지 삭제                             — 크루장·운영진 전용
 *  · createEvent / updateEvent / endEvent : 깜짝 이벤트·깜짝 선물(특정 날짜 일일 상한 해제 포함)
 *  · addAdjustment / cancelAdjustment    : 핸디캡(+km) / 패널티(-km) 보정 부여·취소
 */
export async function POST(request: Request) {
  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const action = str(body.action);
  const auth = await requireCrewSession(crewId);
  if ("error" in auth) return auth.error;
  const { member } = auth;

  if (!(isCrewAdmin(member) || isPlatformAdmin(member))) {
    return jsonError("크루장·운영진만 챌린지를 운영할 수 있습니다.", 403);
  }

  const crew = await resolveCrew(crewId);
  if (!crew) return jsonError("크루를 찾을 수 없습니다.", 404);

  const db = getDb();
  const nowIso = new Date().toISOString();

  switch (action) {
    case "create": {
      const parsed = parseChallengeInput(body);
      if (!parsed.ok) return jsonError(parsed.error);
      const v = parsed.value;

      const { data: active } = await db
        .from("crew_challenges")
        .select("id, title")
        .eq("crew_id", crewId)
        .eq("status", "active")
        .maybeSingle();
      if (active) {
        return jsonError("이미 진행 중인 챌린지가 있습니다. 먼저 종료한 뒤 새 챌린지를 시작해 주세요.", 409);
      }

      const { data, error } = await db
        .from("crew_challenges")
        .insert({
          crew_id: crewId,
          title: v.title,
          mode: v.mode,
          start_date: v.startDate,
          end_date: v.endDate,
          target_km: v.targetKm,
          min_distance_km: v.minDistanceKm,
          daily_max_km: v.dailyMaxKm,
          activity_scope: v.scope,
          reward_text: v.rewardText || null,
          status: "active",
          created_by: member.id,
        })
        .select("*")
        .single();
      if (error) {
        if (error.code === "42P01" || error.code === "PGRST205") {
          return jsonError("챌린지 테이블이 아직 준비되지 않았습니다.", 500);
        }
        if (error.code === "23505") {
          return jsonError("이미 진행 중인 챌린지가 있습니다. 먼저 종료해 주세요.", 409);
        }
        console.error("[challenges] create", error.message);
        return jsonError("챌린지를 시작하지 못했습니다.", 500);
      }
      return jsonOk({ challenge: data as CrewChallengeRow });
    }

    case "update": {
      const challengeId = str(body.challengeId);
      if (!challengeId) return jsonError("챌린지를 선택해 주세요.");
      const parsed = parseChallengeInput(body);
      if (!parsed.ok) return jsonError(parsed.error);
      const v = parsed.value;

      const { data: existingData } = await db
        .from("crew_challenges")
        .select("*")
        .eq("id", challengeId)
        .eq("crew_id", crewId)
        .maybeSingle();
      const existing = existingData as CrewChallengeRow | null;
      if (!existing) return jsonError("챌린지를 찾을 수 없습니다.", 404);

      const { data, error } = await db
        .from("crew_challenges")
        .update({
          title: v.title,
          mode: v.mode,
          start_date: v.startDate,
          end_date: v.endDate,
          target_km: v.targetKm,
          min_distance_km: v.minDistanceKm,
          daily_max_km: v.dailyMaxKm,
          activity_scope: v.scope,
          reward_text: v.rewardText || null,
          updated_at: nowIso,
        })
        .eq("id", challengeId)
        .eq("crew_id", crewId)
        .select("*")
        .single();
      if (error || !data) {
        console.error("[challenges] update", error?.message);
        return jsonError("챌린지 규칙을 수정하지 못했습니다.", 500);
      }
      return jsonOk({ challenge: data as CrewChallengeRow });
    }

    case "end": {
      const challengeId = str(body.challengeId);
      if (!challengeId) return jsonError("챌린지를 선택해 주세요.");
      const { data: existingData } = await db
        .from("crew_challenges")
        .select("*")
        .eq("id", challengeId)
        .eq("crew_id", crewId)
        .maybeSingle();
      const existing = existingData as CrewChallengeRow | null;
      if (!existing) return jsonError("챌린지를 찾을 수 없습니다.", 404);
      if (existing.status === "ended") return jsonError("이미 종료된 챌린지입니다.", 400);

      const { data, error } = await db
        .from("crew_challenges")
        .update({ status: "ended", ended_at: nowIso, ended_by: member.id, updated_at: nowIso })
        .eq("id", challengeId)
        .eq("crew_id", crewId)
        .select("*")
        .single();
      if (error || !data) {
        console.error("[challenges] end", error?.message);
        return jsonError("챌린지를 종료하지 못했습니다.", 500);
      }
      return jsonOk({ challenge: data as CrewChallengeRow });
    }

    case "delete": {
      const challengeId = str(body.challengeId);
      if (!challengeId) return jsonError("챌린지를 선택해 주세요.");
      const { data: existingData } = await db
        .from("crew_challenges")
        .select("id, crew_id")
        .eq("id", challengeId)
        .eq("crew_id", crewId)
        .maybeSingle();
      if (!existingData) return jsonError("챌린지를 찾을 수 없습니다.", 404);
      const { error } = await db
        .from("crew_challenges")
        .delete()
        .eq("id", challengeId)
        .eq("crew_id", crewId);
      if (error) {
        console.error("[challenges] delete", error.message);
        return jsonError("챌린지를 삭제하지 못했습니다.", 500);
      }
      return jsonOk({ deleted: true });
    }

    case "createEvent":
    case "updateEvent": {
      const isUpdate = action === "updateEvent";
      let challengeId = str(body.challengeId);
      const eventId = str(body.eventId);
      if (isUpdate) {
        if (!eventId) return jsonError("이벤트를 선택해 주세요.");
        const { data: ev } = await db
          .from("crew_challenge_events")
          .select("id, challenge_id")
          .eq("id", eventId)
          .eq("crew_id", crewId)
          .maybeSingle();
        if (!ev) return jsonError("이벤트를 찾을 수 없습니다.", 404);
        challengeId = String((ev as { challenge_id: string }).challenge_id);
      } else if (!challengeId) {
        return jsonError("챌린지를 선택해 주세요.");
      }
      const { data: ch } = await db
        .from("crew_challenges")
        .select("id")
        .eq("id", challengeId)
        .eq("crew_id", crewId)
        .maybeSingle();
      if (!ch) return jsonError("챌린지를 찾을 수 없습니다.", 404);

      const kindRaw = str(body.kind) || "event";
      if (kindRaw !== "event" && kindRaw !== "gift") return jsonError("이벤트 종류를 확인해 주세요.");
      const title = str(body.title).trim().replace(/\s+/g, " ");
      if (!title) return jsonError("이벤트 제목을 입력해 주세요.");
      if (title.length > 60) return jsonError("이벤트 제목은 60자 이하로 입력해 주세요.");
      const description = str(body.description).trim().slice(0, 200) || null;
      const eventDateRaw = str(body.eventDate).slice(0, 10);
      let eventDate: string | null = null;
      if (eventDateRaw) {
        if (!isDateKey(eventDateRaw)) return jsonError("이벤트 날짜를 올바르게 선택해 주세요.");
        eventDate = eventDateRaw;
      }
      const unlockDailyLimit = body.unlockDailyLimit === true;
      if (unlockDailyLimit && !eventDate) {
        return jsonError("일일 최대 거리 제한 해제 이벤트는 날짜를 선택해 주세요.");
      }

      if (isUpdate) {
        const { data, error } = await db
          .from("crew_challenge_events")
          .update({
            kind: kindRaw,
            title,
            description,
            event_date: eventDate,
            unlock_daily_limit: unlockDailyLimit,
            updated_at: nowIso,
          })
          .eq("id", eventId)
          .eq("crew_id", crewId)
          .select("*")
          .single();
        if (error || !data) {
          console.error("[challenges] updateEvent", error?.message);
          return jsonError("이벤트를 수정하지 못했습니다.", 500);
        }
        return jsonOk({ event: data as CrewChallengeEventRow });
      }
      const { data, error } = await db
        .from("crew_challenge_events")
        .insert({
          challenge_id: challengeId,
          crew_id: crewId,
          kind: kindRaw,
          title,
          description,
          event_date: eventDate,
          unlock_daily_limit: unlockDailyLimit,
          is_active: true,
          created_by: member.id,
        })
        .select("*")
        .single();
      if (error || !data) {
        console.error("[challenges] createEvent", error?.message);
        return jsonError("이벤트를 등록하지 못했습니다.", 500);
      }
      return jsonOk({ event: data as CrewChallengeEventRow });
    }

    case "endEvent": {
      const eventId = str(body.eventId);
      if (!eventId) return jsonError("이벤트를 선택해 주세요.");
      const { data, error } = await db
        .from("crew_challenge_events")
        .update({ is_active: false, ended_at: nowIso, ended_by: member.id, updated_at: nowIso })
        .eq("id", eventId)
        .eq("crew_id", crewId)
        .eq("is_active", true)
        .select("*")
        .maybeSingle();
      if (error) {
        console.error("[challenges] endEvent", error.message);
        return jsonError("이벤트를 종료하지 못했습니다.", 500);
      }
      if (!data) return jsonError("이미 종료되었거나 찾을 수 없는 이벤트입니다.", 404);
      return jsonOk({ event: data as CrewChallengeEventRow });
    }

    case "addAdjustment": {
      const challengeId = str(body.challengeId);
      if (!challengeId) return jsonError("챌린지를 선택해 주세요.");
      const { data: chData } = await db
        .from("crew_challenges")
        .select("id, mode")
        .eq("id", challengeId)
        .eq("crew_id", crewId)
        .maybeSingle();
      const ch = chData as { id: string; mode: string } | null;
      if (!ch) return jsonError("챌린지를 찾을 수 없습니다.", 404);

      const targetType = str(body.targetType);
      if (targetType !== "member" && targetType !== "team") {
        return jsonError("보정 대상을 개인 또는 팀으로 선택해 주세요.");
      }
      const targetId = str(body.targetId);
      if (!targetId) return jsonError("보정할 대상을 선택해 주세요.");
      const kmNum = Number(body.km);
      if (!Number.isFinite(kmNum) || kmNum === 0) {
        return jsonError("가감 km 를 0이 아닌 숫자로 입력해 주세요. (양수 = 핸디캡, 음수 = 패널티)");
      }
      if (Math.abs(kmNum) > 1000) return jsonError("보정 km 는 ±1000km 이내로 입력해 주세요.");
      const km = Math.round(kmNum * 100) / 100;
      const reason = str(body.reason).trim().slice(0, 120) || null;

      let memberId: string | null = null;
      let teamId: string | null = null;
      if (targetType === "member") {
        const { data: targetMember } = await db
          .from("crew_members")
          .select("id")
          .eq("id", targetId)
          .eq("crew_id", crewId)
          .maybeSingle();
        if (!targetMember) return jsonError("대상 크루원을 찾을 수 없습니다.", 404);
        memberId = targetId;
      } else {
        if (ch.mode !== "team") return jsonError("팀 보정은 팀전 챌린지에서만 부여할 수 있습니다.", 400);
        const { data: targetTeam } = await db
          .from("crew_teams")
          .select("id")
          .eq("id", targetId)
          .eq("crew_id", crewId)
          .maybeSingle();
        if (!targetTeam) return jsonError("대상 팀을 찾을 수 없습니다.", 404);
        teamId = targetId;
      }

      const { data, error } = await db
        .from("crew_challenge_adjustments")
        .insert({
          challenge_id: challengeId,
          crew_id: crewId,
          target_type: targetType,
          member_id: memberId,
          team_id: teamId,
          km,
          reason,
          created_by: member.id,
        })
        .select("*")
        .single();
      if (error || !data) {
        console.error("[challenges] addAdjustment", error?.message);
        return jsonError("핸디캡/패널티를 부여하지 못했습니다.", 500);
      }
      return jsonOk({ adjustment: data as CrewChallengeAdjustmentRow });
    }

    case "cancelAdjustment": {
      const adjustmentId = str(body.adjustmentId);
      if (!adjustmentId) return jsonError("보정 항목을 선택해 주세요.");
      const { data, error } = await db
        .from("crew_challenge_adjustments")
        .update({ revoked_at: nowIso, revoked_by: member.id })
        .eq("id", adjustmentId)
        .eq("crew_id", crewId)
        .is("revoked_at", null)
        .select("*")
        .maybeSingle();
      if (error) {
        console.error("[challenges] cancelAdjustment", error.message);
        return jsonError("보정을 취소하지 못했습니다.", 500);
      }
      if (!data) return jsonError("이미 취소되었거나 찾을 수 없는 보정입니다.", 404);
      return jsonOk({ adjustment: data as CrewChallengeAdjustmentRow });
    }

    default:
      return jsonError("지원하지 않는 요청입니다.");
  }
}
