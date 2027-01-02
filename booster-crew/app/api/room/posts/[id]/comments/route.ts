import type { NextRequest } from "next/server";
import { after } from "next/server";

import { jsonError, jsonOk, readJsonBody, requireSession, scopedApprovedMember, str } from "@/lib/api";
import { checkCommentRateLimit } from "@/lib/anti-spam";
import { isCrewManagerOrAdmin } from "@/lib/auth";
import { isScheduledPostPending } from "@/lib/room-schedule";
import { notifyMembers } from "@/lib/social";
import { getDb } from "@/lib/supabase";
import type { CrewPostCommentRow, CrewPostRow } from "@/lib/types";

export const dynamic = "force-dynamic";

/** 댓글 작성 — 해당 크루 크루원만 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const db = getDb();
  const { data: postData } = await db.from("crew_posts").select("*").eq("id", id).maybeSingle();
  const post = postData as CrewPostRow | null;
  if (!post) return jsonError("글을 찾을 수 없습니다.", 404);
  const member = scopedApprovedMember(auth.session, post.crew_id);
  if (!member) {
    return jsonError("이 크루의 크루원만 댓글을 쓸 수 있습니다.", 403);
  }
  // ⏰ 예약 대기 글은 운영진만 댓글을 달 수 있다(일반 크루원에게는 없는 글로 응답)
  if (isScheduledPostPending(post.scheduled_at) && !isCrewManagerOrAdmin(member)) {
    return jsonError("글을 찾을 수 없습니다.", 404);
  }

  const body = await readJsonBody(request);
  const content = str(body.content);
  if (content.length < 1 || content.length > 1000) {
    return jsonError("댓글을 1~1000자로 입력해 주세요.");
  }

  // 도배 방지·댓글 작성 제한 (실제 DB 작성 이력 기준)
  const guard = await checkCommentRateLimit(member, { content });
  if (!guard.ok) return jsonError(guard.error, guard.status);

  const { data, error } = await db
    .from("crew_post_comments")
    .insert({ post_id: id, crew_id: post.crew_id, author_id: member.id, content })
    .select("*")
    .single();
  if (error || !data) return jsonError(error?.message ?? "댓글을 저장하지 못했습니다.", 500);
  const row = data as CrewPostCommentRow;
  // 글 작성자에게 댓글 알림 (social 카테고리 · 인앱+웹 푸시 · 본인 댓글 제외)
  const postAuthorId = post.author_id;
  if (postAuthorId && postAuthorId !== member.id) {
    after(async () => {
      await notifyMembers({
        memberIds: [postAuthorId],
        category: "social",
        type: "post_comment",
        title: `${member.name} 님이 댓글을 남겼어요`,
        body: content,
        linkUrl: `/crews/${post.crew_id}/room/${post.id}`,
        actorMemberId: member.id,
        pushTag: `post_comment:${post.id}`,
      });
    });
  }
  return jsonOk({
    comment: {
      id: row.id,
      authorId: row.author_id,
      authorName: member.name,
      content: row.content,
      createdAt: row.created_at,
    },
  });
}

/** 댓글 삭제 — 댓글 작성자, 글 작성자, 크루 운영진 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const commentId = (request.nextUrl.searchParams.get("commentId") ?? "").trim();
  if (!commentId) return jsonError("삭제할 댓글을 찾을 수 없습니다.");

  const db = getDb();
  const [{ data: commentData }, { data: postData }] = await Promise.all([
    db.from("crew_post_comments").select("*").eq("id", commentId).eq("post_id", id).maybeSingle(),
    db.from("crew_posts").select("id, crew_id, author_id").eq("id", id).maybeSingle(),
  ]);
  const comment = commentData as CrewPostCommentRow | null;
  const post = postData as Pick<CrewPostRow, "id" | "crew_id" | "author_id"> | null;
  if (!comment || !post) return jsonError("댓글을 찾을 수 없습니다.", 404);
  const member = scopedApprovedMember(auth.session, post.crew_id);
  if (!member) return jsonError("권한이 없습니다.", 403);
  const allowed =
    comment.author_id === member.id || post.author_id === member.id || isCrewManagerOrAdmin(member);
  if (!allowed) return jsonError("본인 댓글 또는 크루 운영진만 삭제할 수 있습니다.", 403);

  const { error } = await db.from("crew_post_comments").delete().eq("id", commentId);
  if (error) return jsonError(error.message, 500);
  return jsonOk();
}
