import type { NextRequest } from "next/server";

import { jsonError, jsonOk, readJsonBody, requireSession, scopedApprovedMember } from "@/lib/api";
import { isCrewManagerOrAdmin } from "@/lib/auth";
import { deleteMediaUrls } from "@/lib/media-server";
import { parseImageUrls } from "@/lib/media-shared";
import { nextPinOrder } from "@/lib/pin-order";
import { getDb } from "@/lib/supabase";
import { parseRoomPostBody } from "@/lib/room-validate";
import type { CrewPostRow } from "@/lib/types";

export const dynamic = "force-dynamic";

async function loadPost(id: string): Promise<CrewPostRow | null> {
  const db = getDb();
  const { data } = await db.from("crew_posts").select("*").eq("id", id).maybeSingle();
  return (data as CrewPostRow | null) ?? null;
}

/** 글 수정 — 작성자 본인 또는 크루 운영진. 공지·고정 변경은 운영진만. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const post = await loadPost(id);
  if (!post) return jsonError("글을 찾을 수 없습니다.", 404);
  const member = scopedApprovedMember(auth.session, post.crew_id);
  if (!member) return jsonError("이 크루의 크루원만 글을 수정할 수 있습니다.", 403);
  const admin = isCrewManagerOrAdmin(member);
  if (post.author_id !== member.id && !admin) {
    return jsonError("작성자 또는 크루 운영진만 수정할 수 있습니다.", 403);
  }

  const body = await readJsonBody(request);
  const db = getDb();

  // 상단 고정 토글만 보내는 경우
  if (Object.keys(body).length === 1 && typeof body.pinned === "boolean") {
    if (!admin) return jsonError("상단 고정은 크루장·운영진만 할 수 있습니다.", 403);
    const pinOrder = body.pinned ? await nextPinOrder({ crewId: post.crew_id }) : 0;
    const { error } = await db
      .from("crew_posts")
      .update({ pinned: body.pinned, pin_order: pinOrder, updated_at: new Date().toISOString() })
      .eq("id", id);
    if (error) return jsonError(error.message, 500);
    return jsonOk({ pinned: body.pinned, pin_order: pinOrder });
  }

  // 공지 전환/해제만 보내는 운영진 빠른 관리 액션
  if (Object.keys(body).length === 1 && typeof body.category === "string") {
    if (!admin) return jsonError("공지 전환은 크루장·운영진만 할 수 있습니다.", 403);
    if (body.category !== "notice" && body.category !== "training") {
      return jsonError("게시판을 확인해 주세요.");
    }
    const { data: updated, error } = await db
      .from("crew_posts")
      .update({ category: body.category, updated_at: new Date().toISOString() })
      .eq("id", id)
      .select("*")
      .single();
    if (error || !updated) return jsonError(error?.message ?? "공지 전환을 처리하지 못했습니다.", 500);
    return jsonOk({ post: updated as CrewPostRow, category: body.category });
  }

  const parsed = parseRoomPostBody({ ...post, ...body });
  if (!parsed.ok) return jsonError(parsed.error);
  const value = parsed.value;

  if (!admin) {
    // 일반 크루원은 공지 카테고리/고정 여부를 바꿀 수 없다
    if (value.category === "notice" || value.pinned !== post.pinned) {
      return jsonError("공지 작성과 상단 고정은 크루장·운영진만 할 수 있습니다.", 403);
    }
  }

  let pinOrder = Number(post.pin_order ?? 0);
  if (admin && value.pinned !== post.pinned) {
    pinOrder = value.pinned ? await nextPinOrder({ crewId: post.crew_id }) : 0;
  }

  const prevImages = parseImageUrls(post.images);
  const removedImages = prevImages.filter((url) => !value.images.includes(url));

  const { data, error } = await db
    .from("crew_posts")
    .update({ ...value, pin_order: pinOrder, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
  if (error || !data) return jsonError(error?.message ?? "수정하지 못했습니다.", 500);
  if (removedImages.length > 0) await deleteMediaUrls(removedImages);
  return jsonOk({ post: data as CrewPostRow });
}

/** 글 삭제 — 작성자 본인 또는 크루 운영진 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const post = await loadPost(id);
  if (!post) return jsonError("글을 찾을 수 없습니다.", 404);
  const member = scopedApprovedMember(auth.session, post.crew_id);
  if (!member) return jsonError("이 크루의 크루원만 글을 삭제할 수 있습니다.", 403);
  if (post.author_id !== member.id && !isCrewManagerOrAdmin(member)) {
    return jsonError("작성자 또는 크루장·운영진만 삭제할 수 있습니다.", 403);
  }

  const images = parseImageUrls(post.images);
  const db = getDb();
  const { error } = await db.from("crew_posts").delete().eq("id", id);
  if (error) return jsonError(error.message, 500);
  if (images.length > 0) await deleteMediaUrls(images);
  return jsonOk();
}
