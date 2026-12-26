import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { OAuthCompleteView } from "@/components/oauth-complete-view";
import { getSession } from "@/lib/auth";
import {
  OAUTH_PENDING_COOKIE,
  resolveOAuthSecret,
  sanitizeOAuthNext,
  verifyOAuthPendingToken,
} from "@/lib/oauth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "소셜 가입 완료" };

/**
 * /auth/oauth/complete — 카카오·구글 신규 가입 온보딩.
 *  · 서명된 crew_oauth_pending 쿠키(15분)를 서버에서 검증한다.
 *  · 쿠키가 없거나 만료·변조됐으면 로그인 화면으로 안전 리다이렉트(?oauth_error=session_expired).
 */
export default async function OAuthCompletePage() {
  const jar = await cookies();
  const raw = jar.get(OAUTH_PENDING_COOKIE)?.value ?? "";
  const pending = verifyOAuthPendingToken(raw, resolveOAuthSecret());
  if (!pending) redirect("/login?oauth_error=session_expired");

  const session = await getSession();
  if (session) redirect(sanitizeOAuthNext(pending.next));

  return (
    <div className="mx-auto max-w-xl py-4">
      <OAuthCompleteView
        provider={pending.provider}
        initialName={pending.nickname ?? ""}
        email={pending.email}
        next={pending.next}
      />
    </div>
  );
}
