import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { approvedMemberships, sessionMemberForCrew } from "@/lib/auth";
import {
  toggleCrewPinnedMarathon,
  toggleSharedMarathonAlert,
  toggleSharedMarathonSignup,
  updateSharedMarathonSignupDistances,
} from "@/lib/shared-marathon-data";
import type { SharedScopeViewer, SharedViewerCrew } from "@/lib/shared-marathon-scope";

export const dynamic = "force-dynamic";

/**
 * 전역 공용 마라톤 대회 참여 신청·종목 변경·크루 상단 고정
 *  · body.crewId 가 있으면 '그 크루방' 컨텍스트 — 승인 크루원만, 참여 스코프는 그 크루로 고정
 *  · 없으면 '광장' 컨텍스트 — 참여 스코프는 body.signupScope(크루 id | "square" | 빈 값=대표 크루)
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const { session } = auth;

  const body = await readJsonBody(request);
  const action = str(body.action);
  const eventId = str(body.eventId);
  const crewId = str(body.crewId);

  // 로그인 회원의 승인 크루 목록(최대 2개, 주 크루 우선) — 광장 참여 현황 스코프·참여 크루 선택
  const viewerCrews: SharedViewerCrew[] = approvedMemberships(session).map((ms) => ({
    id: ms.crewId,
    name: ms.crew.name,
    color: ms.crew.color ?? null,
    isPrimary: ms.isPrimary,
  }));

  // 크루방 컨텍스트면 그 크루 기준 멤버 행(역할·팀 포함)으로 전환하고, 승인 크루원인지 확인
  let roomCrewId: string | null = null;
  let actor = session.member;
  if (crewId) {
    const scoped = sessionMemberForCrew(session, crewId);
    if (!scoped || (scoped.membership.joinStatus ?? "approved") !== "approved") {
      return jsonError("이 크루의 크루원만 이용할 수 있습니다.", 403);
    }
    roomCrewId = crewId;
    actor = scoped.member;
  }
  const viewScope: SharedScopeViewer = roomCrewId
    ? { kind: "crew", crewId: roomCrewId }
    : { kind: "lounge", crewIds: viewerCrews.map((c) => c.id) };

  switch (action) {
    case "toggle-signup": {
      if (!eventId) return jsonError("대회를 선택해 주세요.");
      const result = await toggleSharedMarathonSignup(actor, eventId, body.distances, {
        viewScope,
        roomCrewId,
        requestedScope: str(body.signupScope),
        viewerCrews,
      });
      if (!result.ok) return jsonError(result.error);
      return jsonOk({
        signedUp: result.signedUp,
        signupCount: result.signupCount,
        distances: result.distances,
        signups: result.signups,
        memberId: result.memberId,
        memberName: result.memberName,
        movedFromCrewId: result.movedFromCrewId,
        movedFromCrewName: result.movedFromCrewName,
      });
    }
    case "toggle-alert": {
      if (!eventId) return jsonError("대회를 선택해 주세요.");
      const result = await toggleSharedMarathonAlert(actor, eventId);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({ subscribed: result.subscribed });
    }
    case "update-distances": {
      if (!eventId) return jsonError("대회를 선택해 주세요.");
      const result = await updateSharedMarathonSignupDistances(actor, eventId, body.distances, viewScope);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({
        distances: result.distances,
        signupCount: result.signupCount,
        signups: result.signups,
      });
    }
    case "toggle-crew-pin": {
      const pinCrewId = str(body.crewId);
      if (!pinCrewId || !eventId) return jsonError("크루와 대회를 선택해 주세요.");
      const result = await toggleCrewPinnedMarathon(pinCrewId, actor, eventId);
      if (!result.ok) return jsonError(result.error);
      return jsonOk({ pinned: result.pinned });
    }
    default:
      return jsonError("알 수 없는 요청입니다.");
  }
}
