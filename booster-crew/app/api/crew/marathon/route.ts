import { jsonError, jsonOk, readJsonBody, str } from "@/lib/api";
import { getSession, sessionMemberForCrew } from "@/lib/auth";
import { isCrewManager } from "@/lib/crew-training-data";
import {
  deleteMarathonEvent,
  loadMarathonBundle,
  saveMarathonEvent,
  staffAddMarathonSignup,
  staffRemoveMarathonSignup,
  toggleMarathonPin,
  toggleMarathonSignup,
  updateMarathonSignupDistances,
} from "@/lib/crew-marathon-data";
import type { MarathonEventInput } from "@/lib/marathon-shared";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";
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

function parseEventInput(raw: unknown): MarathonEventInput {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    id: typeof body.id === "string" ? body.id : null,
    title: str(body.title),
    event_date: str(body.event_date),
    location_label: str(body.location_label),
    region: str(body.region),
    registration_url: str(body.registration_url),
    registration_end_date: str(body.registration_end_date),
    distances: Array.isArray(body.distances) ? (body.distances as string[]) : [],
    notes: str(body.notes),
    is_pinned: Boolean(body.is_pinned),
    is_hidden: Boolean(body.is_hidden),
  };
}

/** 대회 일정 묶음 조회 — 크루 내부 전용(해당 크루원만) */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const crewId = (url.searchParams.get("crewId") ?? "").trim();
  const auth = await requireCrewSession(crewId);
  if ("error" in auth) return auth.error;
  const crew = await resolveCrew(crewId);
  if (!crew) return jsonError("크루를 찾을 수 없습니다.", 404);
  const bundle = await loadMarathonBundle(crew, auth.member);
  return jsonOk({ bundle });
}

export async function POST(request: Request) {
  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const action = str(body.action);
  const auth = await requireCrewSession(crewId);
  if ("error" in auth) return auth.error;
  const { member } = auth;
  const crew = await resolveCrew(crewId);
  if (!crew) return jsonError("크루를 찾을 수 없습니다.", 404);
  const managerOnlyActions = new Set([
    "save-event",
    "delete-event",
    "toggle-pin",
    "staff-add-signup",
    "staff-remove-signup",
  ]);
  if (managerOnlyActions.has(action) && !isCrewManager(member)) {
    return jsonError("크루장·운영진만 대회 일정을 관리할 수 있습니다.", 403);
  }

  switch (action) {
    case "save-event": {
      const result = await saveMarathonEvent(crewId, member, parseEventInput(body.input));
      if (!result.ok) return jsonError(result.error);
      const bundle = await loadMarathonBundle(crew, member);
      return jsonOk({ eventId: result.eventId, bundle });
    }
    case "delete-event": {
      const eventId = str(body.eventId);
      if (!eventId) return jsonError("삭제할 대회를 선택해 주세요.");
      const result = await deleteMarathonEvent(crewId, member, eventId);
      if (!result.ok) return jsonError(result.error);
      const bundle = await loadMarathonBundle(crew, member);
      return jsonOk({ bundle });
    }
    case "toggle-pin": {
      const eventId = str(body.eventId);
      if (!eventId) return jsonError("대회를 선택해 주세요.");
      const result = await toggleMarathonPin(crewId, member, eventId);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({ pinned: result.pinned });
    }
    case "toggle-signup": {
      const eventId = str(body.eventId);
      if (!eventId) return jsonError("대회를 선택해 주세요.");
      const result = await toggleMarathonSignup(crewId, member, eventId, body.distances);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({
        signedUp: result.signedUp,
        signupCount: result.signupCount,
        distances: result.distances,
        signups: result.signups,
        memberId: member.id,
        memberName: member.name,
      });
    }
    case "update-distances": {
      const eventId = str(body.eventId);
      if (!eventId) return jsonError("대회를 선택해 주세요.");
      const result = await updateMarathonSignupDistances(crewId, member, eventId, body.distances);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({
        distances: result.distances,
        signupCount: result.signupCount,
        signups: result.signups,
      });
    }
    case "staff-add-signup": {
      const eventId = str(body.eventId);
      const targetMemberId = str(body.memberId);
      if (!eventId || !targetMemberId) return jsonError("추가할 크루원을 선택해 주세요.");
      const result = await staffAddMarathonSignup(crewId, member, eventId, targetMemberId, body.distances);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({
        alreadySignedUp: result.alreadySignedUp,
        signupCount: result.signupCount,
        signups: result.signups,
      });
    }
    case "staff-remove-signup": {
      const eventId = str(body.eventId);
      const targetMemberId = str(body.memberId);
      if (!eventId || !targetMemberId) return jsonError("삭제할 크루원을 선택해 주세요.");
      const result = await staffRemoveMarathonSignup(crewId, member, eventId, targetMemberId);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({ signupCount: result.signupCount, signups: result.signups });
    }
    default:
      return jsonError("알 수 없는 요청입니다.");
  }
}
