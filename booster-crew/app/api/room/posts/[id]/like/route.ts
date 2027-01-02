import { jsonError, jsonOk, requireSession, scopedApprovedMember } from "@/lib/api";
import { isCrewManagerOrAdmin } from "@/lib/auth";
import { isScheduledPostPending } from "@/lib/room-schedule";
import { getDb } from "@/lib/supabase";
import type { CrewPostRow } from "@/lib/types";

export const dynamic = "force-dynamic";

/** 좋아요/응원 토글 — 해당 크루 크루원만 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const db = getDb();
  // select("*") — scheduled_at 컬럼(마이그레이션 072) 미적용이어도 안전하게 동작
  const { data: postData } = await db.from("crew_posts").select("*").eq("id", id).maybeSingle();
  const post = postData as CrewPostRow | null;
  if (!post) return jsonError("글을 찾을 수 없습니다.", 404);
  const member = scopedApprovedMember(auth.session, post.crew_id);
  if (!member) {
    return jsonError("이 크루의 크루원만 응원할 수 있습니다.", 403);
  }
  // ⏰ 예약 대기 글은 운영진만 응원할 수 있다
  if (isScheduledPostPending(post.scheduled_at) && !isCrewManagerOrAdmin(member)) {
    return jsonError("글을 찾을 수 없습니다.", 404);
  }

  const { data: existing } = await db
    .from("crew_post_likes")
    .select("id")
    .eq("post_id", id)
    .eq("member_id", member.id)
    .maybeSingle();

  if (existing) {
    const { error } = await db
      .from("crew_post_likes")
      .delete()
      .eq("post_id", id)
      .eq("member_id", member.id);
    if (error) return jsonError(error.message, 500);
  } else {
    const { error } = await db
      .from("crew_post_likes")
      .insert({ post_id: id, member_id: member.id });
    if (error && error.code !== "23505") return jsonError(error.message, 500);
  }

  const { count } = await db
    .from("crew_post_likes")
    .select("id", { count: "exact", head: true })
    .eq("post_id", id);

  return jsonOk({ liked: !existing, likeCount: count ?? 0 });
}
