import { cookies } from "next/headers";
import { after } from "next/server";

import { jsonError, jsonOk, readJsonBody, str } from "@/lib/api";
import { issueSession, setSessionCookie } from "@/lib/auth";
import { COUNTRY_COOKIE, resolveSignupCountry, signupCountryMeta } from "@/lib/i18n/countries";
import { inviteSlugFromCookieHeader } from "@/lib/invite-links";
import { recordInviteSignup } from "@/lib/invite-links-server";
import {
  OAUTH_PENDING_COOKIE,
  oauthPlaceholderPhone,
  resolveOAuthSecret,
  sanitizeOAuthNext,
  verifyOAuthPendingToken,
} from "@/lib/oauth";
import { CREW_APPROVAL_THRESHOLD } from "@/lib/plans";
import { enforceRateLimit } from "@/lib/rate-limit";
import { notifyCrewApproved, notifyCrewJoinRequest } from "@/lib/social";
import { getDb } from "@/lib/supabase";
import type { CrewRow, CrewTeamRow } from "@/lib/types";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";

type LinkRow = { member_id: string };
type CreatedRow = { id: string };

function clearPendingCookie(response: ReturnType<typeof jsonOk>): void {
  response.cookies.set(OAUTH_PENDING_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

/**
 * POST /api/auth/oauth/complete — 소셜 신규 회원 온보딩(이름 필수 · 소속 크루 선택).
 *  · 서명된 crew_oauth_pending 쿠키(15분) 검증 — 없거나 만료면 pending_expired
 *  · crew_members.insert → crew_member_oauth.insert → crew_session 발급(crew_session 쿠키)
 *  · phone NOT NULL + UNIQUE(phone) 이라 로그인에 쓰이지 않는 자리값(oauth:<provider>:<id>)을 저장한다
 *  · password_hash 는 NULL 유지 — [계정 설정 → 로그인 계정]에서 나중에 아이디·비밀번호를 등록할 수 있다
 *  · ?from= 초대 쿠키(crewone_from)가 있으면 signup 이벤트·signup_source 로 그대로 귀속한다
 *  · 크루 코드로 가입 신청하면 기존 회원가입과 같은 규칙(승인 대기 기본 · 개설 대기 크루는 즉시 승인)
 */
export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, "auth:oauth_complete");
  if (limited) return limited;

  const jar = await cookies();
  const pendingToken = jar.get(OAUTH_PENDING_COOKIE)?.value ?? "";
  const pending = verifyOAuthPendingToken(pendingToken, resolveOAuthSecret());
  if (!pending) {
    return jsonError("소셜 가입 시간이 만료됐어요. 카카오·구글로 다시 시작해 주세요.", 400, {
      code: "pending_expired",
    });
  }

  const body = await readJsonBody(request);
  const name = str(body.name).replace(/\s+/g, " ").slice(0, 40);
  if (name.length < 2) return jsonError("이름을 2자 이상 입력해 주세요.");

  const crewCode = str(body.crewCode)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
  const teamId = str(body.teamId) || null;
  const db = getDb();

  // 🌐 소셜 신규 가입 국가·시간대 — 요청 body 의 검증된 country 우선, 없으면 crewone_country 쿠키, 기본 KR
  //  · SG → Asia/Singapore · MY → Asia/Kuala_Lumpur · PH → Asia/Manila · KR → Asia/Seoul
  //  · crew_members.country · time_zone (069_global_country_signup.sql) 에 함께 저장한다
  const signupCountry = resolveSignupCountry(body.country, jar.get(COUNTRY_COOKIE)?.value);
  const signupMeta = signupCountryMeta(signupCountry);

  // 같은 소셜 계정이 이미 연결돼 있으면(중복 제출 등) 그 회원으로 바로 로그인 처리
  const { data: linkedRaw } = await db
    .from("crew_member_oauth")
    .select("member_id")
    .eq("provider", pending.provider)
    .eq("provider_user_id", pending.providerUserId)
    .maybeSingle();
  const linked = linkedRaw as LinkRow | null;
  if (linked?.member_id) {
    const token = await issueSession(linked.member_id, true);
    const response = jsonOk({ member: { id: linked.member_id, name }, redirect: pending.next });
    clearPendingCookie(response);
    setSessionCookie(response, token, true);
    return response;
  }

  // 이메일이 이미 다른 회원에게 있으면 중복 계정을 만들지 않는다
  if (pending.email) {
    const { data: takenEmail } = await db
      .from("crew_members")
      .select("id")
      .ilike("email", pending.email)
      .maybeSingle();
    if (takenEmail) {
      return jsonError(
        "이미 가입된 이메일이에요. 기존 방법으로 로그인한 뒤 [계정 설정 → 로그인 계정 → 소셜 계정 연결]에서 연결해 주세요.",
        409,
        { code: "email_in_use" },
      );
    }
  }

  // 소속 크루 (선택) — 크루 코드로 가입 신청. 비우면 무소속 회원으로 시작
  let crew: CrewRow | null = null;
  let validTeamId: string | null = null;
  let joinStatus: "approved" | "pending" = "approved";
  let crewIsPending = false;
  if (crewCode) {
    const { data: crewData } = await db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("invite_code", crewCode).maybeSingle();
    if (!crewData) return jsonError("크루 코드가 맞지 않습니다.", 404);
    crew = crewData as CrewRow;
    if (crew.is_recruiting === false) {
      return jsonError("현재 신규 크루원을 모집하지 않는 크루입니다.", 403);
    }
    if (teamId) {
      const { data: team } = await db
        .from("crew_teams")
        .select("id")
        .eq("id", teamId)
        .eq("crew_id", crew.id)
        .maybeSingle();
      if (team) validTeamId = (team as Pick<CrewTeamRow, "id">).id;
    }
    crewIsPending = (crew.approval_status ?? "approved") !== "approved";
    joinStatus = crewIsPending ? "approved" : "pending";
  }

  const now = new Date().toISOString();
  const { data: createdRaw, error } = await db
    .from("crew_members")
    .insert({
      crew_id: crew?.id ?? null,
      name,
      phone: oauthPlaceholderPhone(pending.provider, pending.providerUserId),
      email: pending.email ?? null,
      username: null,
      password_hash: null,
      team_id: validTeamId,
      crew_role: "member",
      join_status: joinStatus,
      country: signupMeta.country,
      time_zone: signupMeta.timeZone,
      updated_at: now,
    })
    .select("id")
    .single();
  const created = createdRaw as CreatedRow | null;
  if (error || !created) {
    if (error?.code === "23505") {
      return jsonError("이미 가입된 회원 정보가 있어 가입할 수 없어요. 기존 방법으로 로그인해 주세요.", 409, {
        code: "duplicate",
      });
    }
    console.error("[oauth] complete member insert failed", error?.code ?? "", error?.message ?? "");
    return jsonError("회원가입에 실패했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }
  const memberId = created.id;

  const { error: linkError } = await db.from("crew_member_oauth").insert({
    member_id: memberId,
    provider: pending.provider,
    provider_user_id: pending.providerUserId,
    provider_email: pending.email,
    provider_nickname: pending.nickname,
  });
  if (linkError) {
    // 소셜 연결 저장 실패 — 방금 만든 회원을 되돌린다(소속·멤버십은 ON DELETE CASCADE)
    await db.from("crew_members").delete().eq("id", memberId);
    if (linkError.code === "23505") {
      const { data: racedRaw } = await db
        .from("crew_member_oauth")
        .select("member_id")
        .eq("provider", pending.provider)
        .eq("provider_user_id", pending.providerUserId)
        .maybeSingle();
      const raced = racedRaw as LinkRow | null;
      if (raced?.member_id) {
        const token = await issueSession(raced.member_id, true);
        const response = jsonOk({ member: { id: raced.member_id, name }, redirect: pending.next });
        clearPendingCookie(response);
        setSessionCookie(response, token, true);
        return response;
      }
      return jsonError("이미 연결된 소셜 계정이에요. 다시 로그인해 주세요.", 409, { code: "already_linked" });
    }
    console.error("[oauth] complete link insert failed", linkError.code ?? "", linkError.message ?? "");
    return jsonError("소셜 계정 연결을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.", 500);
  }

  // ?from= 초대 링크 유입 → signup 이벤트·signup_source 귀속 (best-effort)
  await recordInviteSignup(db, memberId, inviteSlugFromCookieHeader(request.headers.get("cookie")));

  // 크루 코드로 가입 신청한 경우 — 기존 회원가입과 같은 승인 흐름
  if (crew && joinStatus === "pending") {
    after(async () => {
      await notifyCrewJoinRequest({
        crewId: crew.id,
        crewName: crew.name,
        actorMemberId: memberId,
        actorName: name,
      });
    });
  }
  if (crew && crewIsPending) {
    const { count } = await db
      .from("crew_members")
      .select("id", { count: "exact", head: true })
      .eq("crew_id", crew.id)
      .eq("join_status", "approved");
    if ((count ?? 0) >= CREW_APPROVAL_THRESHOLD) {
      const { error: approveErr } = await db
        .from("crews")
        .update({ approval_status: "approved", updated_at: now })
        .eq("id", crew.id)
        .eq("approval_status", "pending");
      if (!approveErr) {
        await db.from("crew_subscription_events").insert({
          crew_id: crew.id,
          event_type: "status_changed",
          plan: crew.plan,
          note: `승인 크루원 ${count}명 도달 — 개설 자동 승인`,
        });
        after(async () => {
          await notifyCrewApproved({ crewId: crew.id, crewName: crew.name });
        });
      }
    }
  }

  const next = sanitizeOAuthNext(pending.next);
  let redirect = next;
  if (next === "/home") {
    redirect = crew && joinStatus === "pending" ? "/home?pending=1" : "/home?welcome=1";
  }

  const token = await issueSession(memberId, true);
  const response = jsonOk({
    member: { id: memberId, name },
    provider: pending.provider,
    crew: crew ? { id: crew.id, name: crew.name } : null,
    pending: Boolean(crew && joinStatus === "pending"),
    redirect,
  });
  clearPendingCookie(response);
  setSessionCookie(response, token, true);
  return response;
}
