import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { OAUTH_LAST_LOGIN_ERROR, canUnlinkOAuth, isOAuthProvider } from "@/lib/oauth";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ provider: string }> };

/**
 * DELETE /api/auth/oauth/[provider] — 내 계정에서 소셜 계정 연결 해제(본인만).
 *  · 비밀번호도 없고 다른 소셜 계정도 연결돼 있지 않으면 이 소셜이 마지막 로그인 수단이라 거부한다.
 *    (잠김 방지 — 먼저 [로그인 계정]에서 아이디·비밀번호를 등록하거나 다른 소셜을 연결해야 해제 가능)
 */
export async function DELETE(_request: Request, ctx: RouteContext) {
  const { provider: rawProvider } = await ctx.params;
  if (!isOAuthProvider(rawProvider)) {
    return jsonError("지원하지 않는 소셜 로그인이에요.", 400);
  }
  const provider = rawProvider;

  const auth = await requireSession();
  if (auth.error) return auth.error;
  const { member } = auth.session;
  const db = getDb();

  const { data: linksRaw } = await db
    .from("crew_member_oauth")
    .select("provider")
    .eq("member_id", member.id);
  const links = (linksRaw as { provider: string }[] | null) ?? [];
  if (!links.some((row) => row.provider === provider)) {
    return jsonError("연결된 소셜 계정이 없습니다.", 404);
  }

  const otherLinkedProviders = links.filter((row) => row.provider !== provider).length;
  if (!canUnlinkOAuth({ hasPassword: Boolean(member.password_hash), otherLinkedProviders })) {
    return jsonError(OAUTH_LAST_LOGIN_ERROR, 400, { code: "unlink_guard" });
  }

  const { error } = await db
    .from("crew_member_oauth")
    .delete()
    .eq("member_id", member.id)
    .eq("provider", provider);
  if (error) {
    console.error("[oauth] unlink delete failed", error.code ?? "", error.message ?? "");
    return jsonError("소셜 계정 연결을 해제하지 못했어요. 잠시 후 다시 시도해 주세요.", 500);
  }
  return jsonOk({ disconnected: true, provider });
}
