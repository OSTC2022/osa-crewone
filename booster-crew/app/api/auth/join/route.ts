import { after } from "next/server";

import { jsonError, jsonOk, readJsonBody, str } from "@/lib/api";
import { issueSession, setSessionCookie } from "@/lib/auth";
import { isValidPhone, normalizePhone } from "@/lib/format";
import { inviteSlugFromCookieHeader } from "@/lib/invite-links";
import { recordInviteSignup } from "@/lib/invite-links-server";
import { enforceRateLimit } from "@/lib/rate-limit";
import { notifyCrewJoinRequest } from "@/lib/social";
import { getDb } from "@/lib/supabase";
import type { CrewMemberRow, CrewRow, CrewTeamRow } from "@/lib/types";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";

/** (레거시) 크루 코드로 크루 합류 (신규 크루원) — 합류 직후 해당 크루방으로 이동. 정원 제한 없음 */
export async function POST(request: Request) {
  // 인증 민감 API — IP당 10회/분
  const limited = await enforceRateLimit(request, "auth:join");
  if (limited) return limited;
  const body = await readJsonBody(request);
  const name = str(body.name);
  const phone = normalizePhone(str(body.phone));
  const inviteCode = str(body.inviteCode).toUpperCase();
  const teamId = str(body.teamId) || null;

  if (name.length < 2) return jsonError("이름을 2자 이상 입력해 주세요.");
  if (!isValidPhone(phone)) return jsonError("전화번호를 정확히 입력해 주세요.");
  if (!inviteCode) return jsonError("크루 코드를 입력해 주세요.");

  const db = getDb();
  const { data: existing } = await db
    .from("crew_members")
    .select("id")
    .eq("name", name)
    .eq("phone", phone)
    .maybeSingle();
  if (existing) {
    return jsonError("이미 가입된 이름·전화번호입니다. 로그인으로 들어와 주세요.", 409);
  }

  const { data: crewData } = await db
    .from("crews")
    .select(CREW_PUBLIC_COLUMNS)
    .eq("invite_code", inviteCode)
    .maybeSingle();
  if (!crewData) return jsonError("크루 코드가 맞지 않습니다.", 404);
  const crew = crewData as CrewRow;
  // 크루원 모집 마감(is_recruiting=false) 크루는 크루 코드 합류 신청을 서버에서 차단
  if (crew.is_recruiting === false) {
    return jsonError("현재 신규 크루원을 모집하지 않는 크루입니다.", 403);
  }

  let validTeamId: string | null = null;
  if (teamId) {
    const { data: team } = await db
      .from("crew_teams")
      .select("*")
      .eq("id", teamId)
      .eq("crew_id", crew.id)
      .maybeSingle();
    if (team) validTeamId = (team as CrewTeamRow).id;
  }

  const now = new Date().toISOString();
  const { data: created, error } = await db
    .from("crew_members")
    .insert({
      crew_id: crew.id,
      name,
      phone,
      team_id: validTeamId,
      crew_role: "member",
      join_status: "pending",
      updated_at: now,
    })
    .select("*")
    .single();
  if (error || !created) {
    return jsonError(error?.message ?? "크루 합류에 실패했습니다.", 500);
  }

  // 초대 링크(?from=) 유입 회원가입 기록 — best-effort
  await recordInviteSignup(db, (created as CrewMemberRow).id, inviteSlugFromCookieHeader(request.headers.get("cookie")));

  // 가입 승인제 — 코드로 신청한 크루원은 크루장·운영진 승인 후 정식 합류
  const approvedNow = false;
  // 크루장·운영진 우측 상단 🔔 알림 (join 카테고리 · 인앱+웹 푸시)
  after(async () => {
    await notifyCrewJoinRequest({
      crewId: crew.id,
      crewName: crew.name,
      actorMemberId: (created as CrewMemberRow).id,
      actorName: name,
    });
  });

  const response = jsonOk({
    member: { id: (created as CrewMemberRow).id, name },
    crew: { id: crew.id, name: crew.name },
    approvedNow,
    pending: true,
    redirect: "/home?pending=1",
  });
  const token = await issueSession((created as CrewMemberRow).id, true);
  setSessionCookie(response, token);
  return response;
}
