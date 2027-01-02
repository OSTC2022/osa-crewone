import { resolveMemberAvatarUrls } from "@/lib/avatar-proxy-server";
import { getDb } from "@/lib/supabase";

/**
 * 조용한 회원 차단 (뮤트)
 *  · crew_member_blocks(blocker_member_id, blocked_member_id)
 *  · 차단당한 회원에게는 어떤 알림·표시·접근 제한도 주지 않는다.
 *  · 차단한 사람의 화면에서만 상대의 글·댓글·광장 피드가 숨겨진다.
 */

export type BlockedMemberItem = {
  id: string;
  name: string;
  avatarUrl: string | null;
  blockedAt: string;
};

/** 차단한 회원 id 집합 — 목록 필터용 경량 조회 */
export async function getBlockedMemberIds(viewerId: string | null | undefined): Promise<Set<string>> {
  if (!viewerId) return new Set();
  try {
    const db = getDb();
    const { data, error } = await db
      .from("crew_member_blocks")
      .select("blocked_member_id")
      .eq("blocker_member_id", viewerId);
    if (error) {
      console.error("[blocks] getBlockedMemberIds", error.message);
      return new Set();
    }
    return new Set(((data as { blocked_member_id: string }[] | null) ?? []).map((r) => r.blocked_member_id));
  } catch (error) {
    console.error("[blocks] getBlockedMemberIds", error instanceof Error ? error.message : error);
    return new Set();
  }
}

/** /account 차단한 회원 관리 목록 */
export async function getBlockedMembers(viewerId: string): Promise<BlockedMemberItem[]> {
  const db = getDb();
  const { data, error } = await db
    .from("crew_member_blocks")
    .select("blocked_member_id, created_at")
    .eq("blocker_member_id", viewerId)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("[blocks] getBlockedMembers", error.message);
    return [];
  }
  const rows = (data as { blocked_member_id: string; created_at: string }[] | null) ?? [];
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.blocked_member_id);
  const { data: membersData } = await db
    .from("crew_members")
    .select("id, name")
    .in("id", ids);
  const avatarUrls = await resolveMemberAvatarUrls(ids);
  const byId = new Map(
    ((membersData as { id: string; name: string }[] | null) ?? []).map((m) => [
      m.id,
      { id: m.id, name: m.name, avatar_url: avatarUrls.get(m.id) ?? null },
    ]),
  );
  return rows
    .map((r) => {
      const m = byId.get(r.blocked_member_id);
      return {
        id: r.blocked_member_id,
        name: m?.name ?? "알 수 없는 회원",
        avatarUrl: m?.avatar_url ?? null,
        blockedAt: r.created_at,
      };
    })
    .filter((item) => byId.has(item.id));
}

/** 차단 여부 조회 — 프로필 모달의 '차단 해제' 상태 표시용 */
export async function hasBlockedMember(blockerId: string | null | undefined, blockedId: string): Promise<boolean> {
  if (!blockerId || blockerId === blockedId) return false;
  try {
    const db = getDb();
    const { data, error } = await db
      .from("crew_member_blocks")
      .select("id")
      .eq("blocker_member_id", blockerId)
      .eq("blocked_member_id", blockedId)
      .maybeSingle();
    if (error) return false;
    return Boolean((data as { id?: string } | null)?.id);
  } catch {
    return false;
  }
}

export type BlockToggleResult =
  | { ok: true; blocked: boolean }
  | { ok: false; error: string; status?: number };

/** 차단 토글 — force(blocked) 지정 시 그 상태로 맞춘다. 상대방에게는 아무런 알림이 가지 않는다. */
export async function toggleMemberBlock(
  blockerId: string,
  blockedId: string,
  force?: boolean,
): Promise<BlockToggleResult> {
  if (!blockerId) return { ok: false, error: "로그인이 필요합니다.", status: 401 };
  if (blockerId === blockedId) return { ok: false, error: "자기 자신은 차단할 수 없습니다.", status: 400 };
  const db = getDb();
  const { data: target } = await db.from("crew_members").select("id").eq("id", blockedId).maybeSingle();
  if (!target) return { ok: false, error: "회원을 찾을 수 없습니다.", status: 404 };

  const { data: existing } = await db
    .from("crew_member_blocks")
    .select("id")
    .eq("blocker_member_id", blockerId)
    .eq("blocked_member_id", blockedId)
    .maybeSingle();
  const already = Boolean((existing as { id?: string } | null)?.id);

  if (force === false || (force === undefined && already)) {
    if (already) {
      const { error } = await db
        .from("crew_member_blocks")
        .delete()
        .eq("blocker_member_id", blockerId)
        .eq("blocked_member_id", blockedId);
      if (error) return { ok: false, error: "차단을 해제하지 못했습니다.", status: 500 };
    }
    return { ok: true, blocked: false };
  }

  if (already) return { ok: true, blocked: true };
  const { error } = await db
    .from("crew_member_blocks")
    .insert({ blocker_member_id: blockerId, blocked_member_id: blockedId });
  if (error && error.code !== "23505") {
    console.error("[blocks] insert", error.message);
    return { ok: false, error: "차단을 저장하지 못했습니다.", status: 500 };
  }
  return { ok: true, blocked: true };
}
