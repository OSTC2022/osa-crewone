import { isEmailLike } from "@/lib/account";
import { jsonError, jsonOk, readJsonBody, str } from "@/lib/api";
import { apiMessage, localizeRateLimitResponse, requestLocale } from "@/lib/i18n/api-messages";
import { verifyPassword } from "@/lib/password";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const MAX_ATTEMPTS = 5;

/** 회원가입 이메일 인증번호 6자리 확인 (5회 오입력 잠금) */
export async function POST(request: Request) {
  // 🌐 요청 로케일 — crewone_country 쿠키 기준 (KR·없음 = ko 기존 한국어 그대로 · SG·MY·PH = en)
  const locale = requestLocale(request);
  // 인증번호 무작위 대입 방지 — IP당 10회/분 (이메일별 5회 잠금은 아래에서 다시 검사)
  const limited = await enforceRateLimit(request, "auth:verify-email-code");
  if (limited) return localizeRateLimitResponse(limited, locale);
  const body = await readJsonBody(request);
  const email = str(body.email).trim().toLowerCase();
  const code = str(body.code).replace(/[^0-9]/g, "");
  if (!email || !isEmailLike(email)) return jsonError(apiMessage("invalidEmail", locale));
  if (code.length !== 6) return jsonError(apiMessage("emailCodeLength", locale));

  const db = getDb();
  const { data: rows } = await db
    .from("crew_email_verifications")
    .select("id, code_hash, expires_at, verified_at, attempts, created_at")
    .eq("email", email)
    .order("created_at", { ascending: false })
    .limit(1);
  const row = ((rows ?? []) as {
    id: string;
    code_hash: string;
    expires_at: string;
    verified_at: string | null;
    attempts: number;
  }[])[0];
  if (!row) return jsonError(apiMessage("emailCodeNotRequested", locale));
  if (row.verified_at) return jsonOk({ verified: true, message: apiMessage("emailAlreadyVerified", locale) });
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return jsonError(apiMessage("emailCodeExpired", locale));
  }
  if (Number(row.attempts ?? 0) >= MAX_ATTEMPTS) {
    return jsonError(apiMessage("emailCodeLocked", locale), 429);
  }

  if (!verifyPassword(code, row.code_hash)) {
    const nextAttempts = Number(row.attempts ?? 0) + 1;
    await db
      .from("crew_email_verifications")
      .update({ attempts: nextAttempts, updated_at: new Date().toISOString() })
      .eq("id", row.id);
    if (nextAttempts >= MAX_ATTEMPTS) {
      return jsonError(apiMessage("emailCodeLocked", locale), 429);
    }
    return jsonError(apiMessage("emailCodeMismatch", locale, { remaining: MAX_ATTEMPTS - nextAttempts }));
  }

  const { error } = await db
    .from("crew_email_verifications")
    .update({ verified_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", row.id);
  if (error) return jsonError(apiMessage("emailVerifySaveFailed", locale), 500);
  return jsonOk({ verified: true, message: apiMessage("emailVerifiedDone", locale) });
}
