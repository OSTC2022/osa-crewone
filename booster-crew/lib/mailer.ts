import nodemailer from "nodemailer";

import { resolveSiteUrl } from "@/lib/site-url";

/**
 * 크루원(CrewOne) 메일 발송 어댑터
 *  · RESEND_API_KEY 가 있으면 Resend HTTP API로 즉시 발송
 *  · SMTP_URL 이 있으면 Nodemailer로 SMTP 발송 (예: smtps://user:pass@host:465)
 *  · 둘 다 없으면 발송하지 못한 것으로 표시하고 안내 문구를 돌려준다.
 *
 * 발신 주소(환경변수 우선순위): MAIL_FROM → EMAIL_FROM → CREWONE_MAIL_FROM → (레거시) CREWHUB_MAIL_FROM → 기본값.
 *  · 기본값은 Resend 테스트용 주소(onboarding@resend.dev). 도메인(crewone.co.kr) 인증 전에는
 *    Resend 계정 주소로만 테스트 발송이 되고, 인증 후에는 MAIL_FROM 을
 *    '"크루원 (CrewOne)" <noreply@crewone.co.kr>' 로 지정하면 모든 수신자에게 발송된다.
 *  · MAIL_REPLY_TO(선택)가 있으면 답장 주소를 그쪽으로 돌린다(예: contact@crewone.co.kr).
 */

export const MAIL_FROM_NAME_DEFAULT = "크루원 (CrewOne)";
export const MAIL_FROM_ADDRESS_DEFAULT = "onboarding@resend.dev";
export const MAIL_FROM_DEFAULT = `"${MAIL_FROM_NAME_DEFAULT}" <${MAIL_FROM_ADDRESS_DEFAULT}>`;

export type MailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

export type MailResult = {
  delivered: boolean;
  provider: "resend" | "smtp" | "none";
  messageId?: string;
  error?: string;
};

export const MAIL_NOT_CONFIGURED_MESSAGE =
  "메일/문자 발송 서비스 연결 전이라 크루장/운영자에게 문의하거나 발송 설정 후 자동 발송됩니다.";

/** 메일 본문 언어 — 기본 ko(기존 한국어 원문 100% 유지) · SG·MY·PH 글로벌 가입자는 en */
export type MailLocale = "ko" | "en";

export const MAIL_NOT_CONFIGURED_MESSAGE_EN =
  "Email delivery isn't connected yet. Please contact your crew admin or operator — reset emails will be sent automatically once delivery is configured.";

export function mailNotConfiguredMessage(locale: MailLocale = "ko"): string {
  return locale === "en" ? MAIL_NOT_CONFIGURED_MESSAGE_EN : MAIL_NOT_CONFIGURED_MESSAGE;
}

export function isMailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() || process.env.SMTP_URL?.trim());
}

export function mailFromAddress(): string {
  const candidates = [
    process.env.MAIL_FROM,
    process.env.EMAIL_FROM,
    process.env.CREWONE_MAIL_FROM,
    process.env.CREWHUB_MAIL_FROM, // 예전 이름 — 계속 읽되 MAIL_FROM 이 우선
  ];
  for (const value of candidates) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return MAIL_FROM_DEFAULT;
}

/** (선택) 답장 받을 주소 — 보내는 주소가 no-reply 여도 답장이 이 주소로 온다 */
export function mailReplyToAddress(): string | null {
  const raw = (process.env.MAIL_REPLY_TO ?? process.env.EMAIL_REPLY_TO ?? "").trim();
  return raw || null;
}

/** "이름 (영문) <주소>" 또는 주소만 있는 값에서 표시 이름·주소를 분리한다. */
export function parseMailFrom(raw: string): { name: string; address: string } {
  const match = raw.match(/^\s*"?(.*?)"?\s*<([^<>\s]+)>\s*$/);
  if (match) {
    return {
      name: match[1].trim() || MAIL_FROM_NAME_DEFAULT,
      address: match[2].trim(),
    };
  }
  return { name: MAIL_FROM_NAME_DEFAULT, address: raw.trim() || MAIL_FROM_ADDRESS_DEFAULT };
}

export async function sendMail(message: MailMessage): Promise<MailResult> {
  const from = parseMailFrom(mailFromAddress());
  const replyTo = mailReplyToAddress();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const smtpUrl = process.env.SMTP_URL?.trim();

  if (resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: `${from.name} <${from.address}>`,
          to: [message.to],
          ...(replyTo ? { reply_to: [replyTo] } : {}),
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const err = typeof data.message === "string" ? data.message : `Resend ${res.status}`;
        console.error("[mailer] resend failed:", err);
        return { delivered: false, provider: "resend", error: err };
      }
      return { delivered: true, provider: "resend", messageId: typeof data.id === "string" ? data.id : undefined };
    } catch (error) {
      const err = error instanceof Error ? error.message : "Resend error";
      console.error("[mailer] resend error:", err);
      return { delivered: false, provider: "resend", error: err };
    }
  }

  if (smtpUrl) {
    try {
      const transport = nodemailer.createTransport(smtpUrl);
      const info = await transport.sendMail({
        from: { name: from.name, address: from.address },
        to: message.to,
        ...(replyTo ? { replyTo } : {}),
        subject: message.subject,
        html: message.html,
        text: message.text,
      });
      return { delivered: true, provider: "smtp", messageId: info.messageId };
    } catch (error) {
      const err = error instanceof Error ? error.message : "SMTP error";
      console.error("[mailer] smtp error:", err);
      return { delivered: false, provider: "smtp", error: err };
    }
  }

  console.info("[mailer] not configured — skipped sending:", message.subject, "to", maskEmail(message.to));
  return { delivered: false, provider: "none" };
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  const head = local.slice(0, 2);
  return `${head}***@${domain}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 비밀번호 재설정 안내 메일 제목 */
export const PASSWORD_RESET_SUBJECT = "[크루원] 비밀번호 재설정 안내";
/** 영문 비밀번호 재설정 안내 메일 제목 (한글 0건) */
export const PASSWORD_RESET_SUBJECT_EN = "[CrewOne] Reset your password";

/**
 * 크루원 블루톤 브랜드 HTML 메일 — 로고·발신자명·제목·유효시간·본인 요청 아님 안내·문의 안내 포함.
 * 스팸함에 묻히지 않도록 정보 밀도를 낮추고, 실제 요청 맥락(계정 아이디·요청 시각)을 담는다.
 */
export function buildPasswordResetEmail(input: {
  name: string;
  username?: string | null;
  resetUrl: string;
  expiresMinutes?: number;
  siteUrl?: string;
  /** 본문 언어 — 기본 ko (기존 한국어 메일 그대로) · en 이면 영문 메일(한글 0건) */
  locale?: MailLocale;
}): { subject: string; html: string; text: string } {
  if (input.locale === "en") return buildPasswordResetEmailEn(input);
  const expires = input.expiresMinutes ?? 30;
  const site = (input.siteUrl || resolveSiteUrl()).replace(/\/+$/, "");
  const name = escapeHtml(input.name || "크루원");
  const username = input.username ? escapeHtml(input.username) : "";
  const url = escapeHtml(input.resetUrl);
  const safeSite = escapeHtml(site);

  const subject = PASSWORD_RESET_SUBJECT;

  const html = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <meta name="x-apple-disable-message-reformatting" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f1f7ff;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f7ff;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #dbeafe;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#2563eb 0%,#0ea5e9 100%);padding:26px 28px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="width:40px;height:40px;background:rgba(255,255,255,0.2);border-radius:12px;text-align:center;vertical-align:middle;font-size:20px;font-weight:800;color:#ffffff;">C</td>
                  <td style="padding-left:12px;vertical-align:middle;">
                    <div style="font-size:18px;font-weight:800;color:#ffffff;letter-spacing:-0.01em;">크루원 <span style="font-weight:600;opacity:.85;">CrewOne</span></div>
                    <div style="font-size:12px;color:#dbeafe;margin-top:2px;">전국 러닝 크루가 모이는 곳</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 28px 8px;">
              <div style="display:inline-block;background:#eff6ff;color:#1d4ed8;font-size:12px;font-weight:700;padding:5px 10px;border-radius:999px;">비밀번호 재설정 안내</div>
              <h1 style="margin:14px 0 0;font-size:21px;line-height:1.4;font-weight:800;color:#0f172a;letter-spacing:-0.02em;">[크루원] 비밀번호 재설정 안내</h1>
              <p style="margin:14px 0 0;font-size:14px;line-height:1.8;color:#334155;">
                안녕하세요, <strong style="color:#0f172a;">${name}</strong>님.<br />
                크루원 계정의 비밀번호 재설정 요청을 받았습니다. 아래 버튼을 눌러 새 비밀번호를 설정해 주세요.
              </p>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:22px 28px 6px;">
              <a href="${url}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-size:15px;font-weight:800;padding:14px 28px;border-radius:14px;">비밀번호 재설정하기</a>
            </td>
          </tr>
          <tr>
            <td style="padding:14px 28px 0;">
              <p style="margin:0;font-size:12px;line-height:1.7;color:#64748b;">
                버튼이 눌리지 않으면 아래 주소를 브라우저 주소창에 그대로 붙여 넣어 주세요.<br />
                <span style="word-break:break-all;color:#2563eb;">${url}</span>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 28px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;">
                <tr>
                  <td style="padding:14px 16px;font-size:12.5px;line-height:1.8;color:#475569;">
                    <div><strong style="color:#0f172a;">유효 시간</strong> · 이 링크는 <strong style="color:#1d4ed8;">${expires}분</strong> 동안만 유효하며, 한 번만 사용할 수 있습니다.</div>
                    ${username ? `<div><strong style="color:#0f172a;">요청 계정</strong> · ${username}</div>` : ""}
                    <div><strong style="color:#0f172a;">요청 시각</strong> · ${escapeHtml(formatKoreanNow())} (한국 시간)</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px 0;">
              <p style="margin:0;font-size:12.5px;line-height:1.8;color:#64748b;">
                본인이 요청하지 않으셨다면 이 메일을 무시해 주세요. 비밀번호는 변경되지 않으며, 계정에 아무런 문제가 없습니다.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:22px 28px 28px;">
              <div style="border-top:1px solid #e2e8f0;padding-top:16px;font-size:12px;line-height:1.8;color:#94a3b8;">
                문의가 필요하시면 크루원 운영팀 또는 소속 크루장에게 연락해 주세요.<br />
                <a href="${safeSite}" style="color:#2563eb;text-decoration:none;">${safeSite}</a>
              </div>
            </td>
          </tr>
        </table>
        <div style="max-width:560px;margin:14px auto 0;font-size:11px;color:#94a3b8;text-align:center;line-height:1.6;">
          이 메일은 크루원(CrewOne) 비밀번호 재설정을 요청하신 분께 자동으로 발송되었습니다.
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    "[크루원] 비밀번호 재설정 안내",
    "",
    `안녕하세요, ${input.name || "크루원"}님.`,
    "크루원 계정의 비밀번호 재설정 요청을 받았습니다. 아래 주소를 열어 새 비밀번호를 설정해 주세요.",
    "",
    input.resetUrl,
    "",
    `· 이 링크는 ${expires}분 동안만 유효하며, 한 번만 사용할 수 있습니다.`,
    username ? `· 요청 계정: ${input.username}` : "",
    `· 요청 시각: ${formatKoreanNow()} (한국 시간)`,
    "",
    "본인이 요청하지 않으셨다면 이 메일을 무시해 주세요. 비밀번호는 변경되지 않습니다.",
    "",
    "문의: 크루원 운영팀 또는 소속 크루장",
    site,
  ]
    .filter((line, i, arr) => line !== "" || arr[i - 1] !== "")
    .join("\n");

  return { subject, html, text };
}

function formatKoreanNow(): string {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(kst.getUTCDate()).padStart(2, "0");
  const hh = String(kst.getUTCHours()).padStart(2, "0");
  const mm = String(kst.getUTCMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

/** 회원가입 이메일 인증번호 메일 제목 */
export const EMAIL_VERIFICATION_SUBJECT = "[크루원] 회원가입 인증번호 안내";
/** 영문 회원가입 인증번호 메일 제목 (한글 0건) */
export const EMAIL_VERIFICATION_SUBJECT_EN = "[CrewOne] Your sign-up verification code";

/** 회원가입 6자리 이메일 인증번호 브랜드 메일 */
export function buildEmailVerificationEmail(input: {
  code: string;
  expiresMinutes?: number;
  siteUrl?: string;
  /** 본문 언어 — 기본 ko (기존 한국어 메일 그대로) · en 이면 영문 메일(한글 0건) */
  locale?: MailLocale;
}): { subject: string; html: string; text: string } {
  if (input.locale === "en") return buildEmailVerificationEmailEn(input);
  const expires = input.expiresMinutes ?? 10;
  const site = (input.siteUrl || resolveSiteUrl()).replace(/\/+$/, "");
  const safeSite = escapeHtml(site);
  const code = escapeHtml(input.code);
  const subject = EMAIL_VERIFICATION_SUBJECT;

  const html = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f1f7ff;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f7ff;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #dbeafe;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#2563eb 0%,#0ea5e9 100%);padding:24px 28px;">
              <div style="font-size:18px;font-weight:800;color:#ffffff;letter-spacing:-0.01em;">CrewOne <span style="font-weight:600;opacity:.85;">크루원</span></div>
              <div style="font-size:12px;color:#dbeafe;margin-top:2px;">전국 러닝 크루가 모이는 크루원</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 6px;">
              <div style="display:inline-block;background:#eff6ff;color:#1d4ed8;font-size:12px;font-weight:700;padding:5px 10px;border-radius:999px;">회원가입 이메일 인증</div>
              <h1 style="margin:14px 0 0;font-size:21px;line-height:1.4;font-weight:800;color:#0f172a;">[크루원] 회원가입 인증번호 안내</h1>
              <p style="margin:12px 0 0;font-size:14px;line-height:1.8;color:#334155;">크루원 회원가입을 위해 아래 6자리 인증번호를 입력해 주세요.</p>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:20px 28px 8px;">
              <div style="display:inline-block;background:#f8fbff;border:2px solid #2563eb;border-radius:16px;padding:16px 30px;font-size:34px;font-weight:800;letter-spacing:0.28em;color:#1d4ed8;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${code}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:14px 28px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;">
                <tr><td style="padding:14px 16px;font-size:12.5px;line-height:1.8;color:#475569;">
                  <div><strong style="color:#0f172a;">유효 시간</strong> · 인증번호는 <strong style="color:#1d4ed8;">${expires}분</strong> 동안만 유효합니다.</div>
                  <div><strong style="color:#0f172a;">요청 시각</strong> · ${escapeHtml(formatKoreanNow())} (한국 시간)</div>
                </td></tr>
              </table>
            </td>
          </tr>
          <tr><td style="padding:18px 28px 26px;"><p style="margin:0;font-size:12.5px;line-height:1.8;color:#64748b;">본인이 요청하지 않으셨다면 이 메일을 무시해 주세요. 인증번호는 타인과 공유하지 마세요.</p></td></tr>
          <tr><td style="padding:16px 28px;border-top:1px solid #e2e8f0;font-size:12px;color:#94a3b8;"><a href="${safeSite}" style="color:#2563eb;text-decoration:none;">${safeSite}</a> · 운영: CrewOne</td></tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    "[크루원] 회원가입 인증번호 안내",
    "",
    `크루원 회원가입 인증번호: ${input.code}`,
    `· 이 인증번호는 ${expires}분 동안만 유효합니다.`,
    "· 본인이 요청하지 않으셨다면 이 메일을 무시해 주세요.",
    "",
    site,
  ].join("\n");
  return { subject, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// English mail templates (SG · MY · PH) — zero Korean characters
//  · Requested via buildPasswordResetEmail({ locale: "en" }) / buildEmailVerificationEmail({ locale: "en" })
//  · Same layout & brand tone as the Korean mails; all visible copy is English.
// ─────────────────────────────────────────────────────────────────────────────

function formatUtcNow(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const hh = String(now.getUTCHours()).padStart(2, "0");
  const mm = String(now.getUTCMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm} UTC`;
}

function buildPasswordResetEmailEn(input: {
  name: string;
  username?: string | null;
  resetUrl: string;
  expiresMinutes?: number;
  siteUrl?: string;
}): { subject: string; html: string; text: string } {
  const expires = input.expiresMinutes ?? 30;
  const site = (input.siteUrl || resolveSiteUrl()).replace(/\/+$/, "");
  const name = escapeHtml(input.name || "Runner");
  const username = input.username ? escapeHtml(input.username) : "";
  const url = escapeHtml(input.resetUrl);
  const safeSite = escapeHtml(site);
  const subject = PASSWORD_RESET_SUBJECT_EN;
  const requestedAt = formatUtcNow();

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <meta name="x-apple-disable-message-reformatting" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f1f7ff;font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f7ff;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #dbeafe;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#2563eb 0%,#0ea5e9 100%);padding:26px 28px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="width:40px;height:40px;background:rgba(255,255,255,0.2);border-radius:12px;text-align:center;vertical-align:middle;font-size:20px;font-weight:800;color:#ffffff;">C</td>
                  <td style="padding-left:12px;vertical-align:middle;">
                    <div style="font-size:18px;font-weight:800;color:#ffffff;letter-spacing:-0.01em;">CrewOne</div>
                    <div style="font-size:12px;color:#dbeafe;margin-top:2px;">Run together, anywhere</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 28px 8px;">
              <div style="display:inline-block;background:#eff6ff;color:#1d4ed8;font-size:12px;font-weight:700;padding:5px 10px;border-radius:999px;">Password reset</div>
              <h1 style="margin:14px 0 0;font-size:21px;line-height:1.4;font-weight:800;color:#0f172a;letter-spacing:-0.02em;">${escapeHtml(subject)}</h1>
              <p style="margin:14px 0 0;font-size:14px;line-height:1.8;color:#334155;">
                Hi <strong style="color:#0f172a;">${name}</strong>,<br />
                We received a request to reset the password for your CrewOne account. Tap the button below to choose a new password.
              </p>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:22px 28px 6px;">
              <a href="${url}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-size:15px;font-weight:800;padding:14px 28px;border-radius:14px;">Reset password</a>
            </td>
          </tr>
          <tr>
            <td style="padding:14px 28px 0;">
              <p style="margin:0;font-size:12px;line-height:1.7;color:#64748b;">
                If the button doesn't work, copy and paste this address into your browser.<br />
                <span style="word-break:break-all;color:#2563eb;">${url}</span>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 28px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;">
                <tr>
                  <td style="padding:14px 16px;font-size:12.5px;line-height:1.8;color:#475569;">
                    <div><strong style="color:#0f172a;">Valid for</strong> &middot; This link is valid for <strong style="color:#1d4ed8;">${expires} minutes</strong> and can be used once.</div>
                    ${username ? `<div><strong style="color:#0f172a;">Account</strong> &middot; ${username}</div>` : ""}
                    <div><strong style="color:#0f172a;">Requested</strong> &middot; ${escapeHtml(requestedAt)}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px 0;">
              <p style="margin:0;font-size:12.5px;line-height:1.8;color:#64748b;">
                If you didn't request this, you can safely ignore this email. Your password will stay the same and your account is secure.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:22px 28px 28px;">
              <div style="border-top:1px solid #e2e8f0;padding-top:16px;font-size:12px;line-height:1.8;color:#94a3b8;">
                Questions? Contact the CrewOne team at <a href="mailto:contact@crewone.co.kr" style="color:#2563eb;text-decoration:none;">contact@crewone.co.kr</a> or your crew admin.<br />
                <a href="${safeSite}" style="color:#2563eb;text-decoration:none;">${safeSite}</a>
              </div>
            </td>
          </tr>
        </table>
        <div style="max-width:560px;margin:14px auto 0;font-size:11px;color:#94a3b8;text-align:center;line-height:1.6;">
          This email was sent automatically because a CrewOne password reset was requested.
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    subject,
    "",
    `Hi ${input.name || "Runner"},`,
    "We received a request to reset the password for your CrewOne account. Open the address below to choose a new password.",
    "",
    input.resetUrl,
    "",
    `- This link is valid for ${expires} minutes and can be used once.`,
    input.username ? `- Account: ${input.username}` : "",
    `- Requested: ${requestedAt}`,
    "",
    "If you didn't request this, you can safely ignore this email. Your password will stay the same.",
    "",
    "Questions? Contact the CrewOne team at contact@crewone.co.kr or your crew admin.",
    site,
  ]
    .filter((line, i, arr) => line !== "" || arr[i - 1] !== "")
    .join("\n");

  return { subject, html, text };
}

function buildEmailVerificationEmailEn(input: {
  code: string;
  expiresMinutes?: number;
  siteUrl?: string;
}): { subject: string; html: string; text: string } {
  const expires = input.expiresMinutes ?? 10;
  const site = (input.siteUrl || resolveSiteUrl()).replace(/\/+$/, "");
  const safeSite = escapeHtml(site);
  const code = escapeHtml(input.code);
  const subject = EMAIL_VERIFICATION_SUBJECT_EN;
  const requestedAt = formatUtcNow();

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f1f7ff;font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f7ff;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #dbeafe;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#2563eb 0%,#0ea5e9 100%);padding:24px 28px;">
              <div style="font-size:18px;font-weight:800;color:#ffffff;letter-spacing:-0.01em;">CrewOne</div>
              <div style="font-size:12px;color:#dbeafe;margin-top:2px;">Run together, anywhere</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 6px;">
              <div style="display:inline-block;background:#eff6ff;color:#1d4ed8;font-size:12px;font-weight:700;padding:5px 10px;border-radius:999px;">Email verification</div>
              <h1 style="margin:14px 0 0;font-size:21px;line-height:1.4;font-weight:800;color:#0f172a;">${escapeHtml(subject)}</h1>
              <p style="margin:12px 0 0;font-size:14px;line-height:1.8;color:#334155;">Enter the 6-digit code below to verify your email for CrewOne sign-up.</p>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:20px 28px 8px;">
              <div style="display:inline-block;background:#f8fbff;border:2px solid #2563eb;border-radius:16px;padding:16px 30px;font-size:34px;font-weight:800;letter-spacing:0.28em;color:#1d4ed8;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${code}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:14px 28px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;">
                <tr><td style="padding:14px 16px;font-size:12.5px;line-height:1.8;color:#475569;">
                  <div><strong style="color:#0f172a;">Valid for</strong> &middot; This code is valid for <strong style="color:#1d4ed8;">${expires} minutes</strong>.</div>
                  <div><strong style="color:#0f172a;">Requested</strong> &middot; ${escapeHtml(requestedAt)}</div>
                </td></tr>
              </table>
            </td>
          </tr>
          <tr><td style="padding:18px 28px 26px;"><p style="margin:0;font-size:12.5px;line-height:1.8;color:#64748b;">If you didn't request this, please ignore this email. Never share this code with anyone.</p></td></tr>
          <tr><td style="padding:16px 28px;border-top:1px solid #e2e8f0;font-size:12px;color:#94a3b8;"><a href="${safeSite}" style="color:#2563eb;text-decoration:none;">${safeSite}</a> &middot; Operated by CrewOne</td></tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    subject,
    "",
    `Your CrewOne sign-up verification code: ${input.code}`,
    `- This code is valid for ${expires} minutes.`,
    "- If you didn't request this, please ignore this email. Never share this code with anyone.",
    "",
    site,
  ].join("\n");
  return { subject, html, text };
}
