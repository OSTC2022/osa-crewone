import { isEmailLike, normalizeUsername } from "@/lib/account";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api";
import { issueSession, setSessionCookie } from "@/lib/auth";
import { apiMessage, localizeRateLimitResponse, requestLocale } from "@/lib/i18n/api-messages";
import { verifyPassword } from "@/lib/password";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";
import type { CrewMemberRow } from "@/lib/types";

export const dynamic = "force-dynamic";

/** 정식 로그인 — 아이디(또는 이메일) + 비밀번호. 로그인 상태 유지는 60일 쿠키 */
export async function POST(request: Request) {
  // 🌐 요청 로케일 — crewone_country 쿠키 기준 (KR·없음 = ko 기존 한국어 그대로 · SG·MY·PH = en)
  const locale = requestLocale(request);
  // 인증 민감 API — IP당 20회/분
  const limited = await enforceRateLimit(request, "auth:login");
  if (limited) return localizeRateLimitResponse(limited, locale);
  const body = await readJsonBody(request);
  const username = normalizeUsername(body.username);
  const password = typeof body.password === "string" ? body.password : "";
  const remember = body.remember !== false;

  if (!username) return jsonError(apiMessage("loginUsernameRequired", locale));
  if (!password) return jsonError(apiMessage("loginPasswordRequired", locale));

  const db = getDb();
  let memberRow: CrewMemberRow | null = null;
  const { data: byUsername, error } = await db
    .from("crew_members")
    .select("*")
    .eq("username", username)
    .maybeSingle();
  if (error) return jsonError(apiMessage("loginError", locale), 500);
  if (byUsername) memberRow = byUsername as CrewMemberRow;
  if (!memberRow && isEmailLike(username)) {
    const { data: byEmail } = await db
      .from("crew_members")
      .select("*")
      .eq("email", username)
      .maybeSingle();
    if (byEmail) memberRow = byEmail as CrewMemberRow;
  }

  if (!memberRow) return jsonError(apiMessage("loginInvalid", locale), 401);
  if (!memberRow.password_hash) {
    return jsonError(apiMessage("loginLegacyAccount", locale), 409, { code: "LEGACY_ACCOUNT" });
  }
  if (!verifyPassword(password, memberRow.password_hash)) {
    return jsonError(apiMessage("loginInvalid", locale), 401);
  }

  // 다중 기기 세션 — 기존 다른 기기 로그인은 유지하고 새 세션 토큰만 추가한다
  const token = await issueSession(memberRow.id, remember);

  const response = jsonOk({
    member: { id: memberRow.id, name: memberRow.name },
    crew: { id: memberRow.crew_id },
    redirect: "/home",
  });
  setSessionCookie(response, token, remember);
  return response;
}
