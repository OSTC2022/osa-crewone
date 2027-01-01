import { randomInt } from "node:crypto";

import { isEmailLike } from "@/lib/account";
import { jsonError, jsonOk, readJsonBody, str } from "@/lib/api";
import { apiMessage, localizeRateLimitResponse, requestLocale } from "@/lib/i18n/api-messages";
import { buildEmailVerificationEmail, sendMail } from "@/lib/mailer";
import { hashPassword } from "@/lib/password";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const COOLDOWN_SECONDS = 60;
const EXPIRES_MINUTES = 10;

/** 회원가입 이메일 6자리 인증번호 발송 (1분 쿨타임) */
export async function POST(request: Request) {
  // 🌐 요청 로케일 — crewone_country 쿠키가 KR·없음이면 ko(기존 한국어 그대로), SG·MY·PH 면 en
  const locale = requestLocale(request);
  // 메일 발송이 있는 인증 API — IP당 5회/분 (같은 이메일 1분 쿨타임은 아래에서 다시 검사)
  const limited = await enforceRateLimit(request, "auth:send-email-code");
  if (limited) return localizeRateLimitResponse(limited, locale);
  const body = await readJsonBody(request);
  const email = str(body.email).trim().toLowerCase();
  if (!email || !isEmailLike(email)) return jsonError(apiMessage("invalidEmail", locale));

  const db = getDb();
  const { data: existing } = await db
    .from("crew_members")
    .select("id")
    .ilike("email", email)
    .maybeSingle();
  if (existing) {
    return jsonError(apiMessage("emailAlreadyRegistered", locale), 409);
  }

  const { data: latestRows } = await db
    .from("crew_email_verifications")
    .select("id, created_at")
    .eq("email", email)
    .order("created_at", { ascending: false })
    .limit(1);
  const latest = ((latestRows ?? []) as { id: string; created_at: string }[])[0];
  if (latest) {
    const elapsed = (Date.now() - new Date(latest.created_at).getTime()) / 1000;
    if (elapsed < COOLDOWN_SECONDS) {
      const wait = Math.max(1, Math.ceil(COOLDOWN_SECONDS - elapsed));
      return jsonError(apiMessage("emailCodeCooldown", locale, { wait }), 429);
    }
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + EXPIRES_MINUTES * 60_000).toISOString();
  const { error } = await db.from("crew_email_verifications").insert({
    email,
    code_hash: hashPassword(code),
    expires_at: expiresAt,
    attempts: 0,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  });
  if (error) return jsonError(apiMessage("emailCodeSaveFailed", locale), 500);

  const mail = buildEmailVerificationEmail({ code, expiresMinutes: EXPIRES_MINUTES, locale });
  const result = await sendMail({ to: email, ...mail });

  if (!result.delivered && result.provider !== "none") {
    return jsonError(apiMessage("emailCodeSendFailed", locale), 502);
  }

  const payload: Record<string, unknown> = {
    ok: true,
    sent: result.delivered,
    provider: result.provider,
    expiresInSeconds: EXPIRES_MINUTES * 60,
    cooldownSeconds: COOLDOWN_SECONDS,
  };
  if (!result.delivered) {
    // 메일 서버 연결 전 초기 운영/개발 환경: 화면에서 안내할 테스트 인증번호를 함께 돌려준다.
    payload.devCode = code;
    payload.message = apiMessage("emailCodeDevNotice", locale);
  } else {
    payload.message = apiMessage("emailCodeSent", locale, { email, expires: EXPIRES_MINUTES });
  }
  return jsonOk(payload);
}
