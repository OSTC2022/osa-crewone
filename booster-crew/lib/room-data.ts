import type { RoomPostSummary } from "@/lib/room";
import { getBlockedMemberIds } from "@/lib/blocks";
import { getCrewApprovedMembers } from "@/lib/crew-memberships";
import { parseImageUrls } from "@/lib/media-shared";
import {
  filterRoomPostsBySchedule,
  isScheduledPostPending,
  sortRoomPostsForBoard,
} from "@/lib/room-schedule";
import { getDb } from "@/lib/supabase";
import type {
  CrewMemberRow,
  CrewMeetupRsvpRow,
  CrewPostCommentRow,
  CrewPostRow,
} from "@/lib/types";

export async function getCrewMemberMap(crewId: string): Promise<Map<string, CrewMemberRow>> {
  // 다중 크루(crew_memberships) 기준 승인 크루원 — 작성자 이름·역할·아바타 표시용
  const rows = (await getCrewApprovedMembers(crewId)) as CrewMemberRow[];
  return new Map(rows.map((m) => [m.id, m]));
}

export async function getCrewRoomPosts(input: {
  crewId: string;
  category?: string | null;
  q?: string | null;
  /** 로그인한 보는 사람 — 차단한 회원의 글은 이 화면에서만 숨긴다 */
  viewerId?: string | null;
  /** 크루장·운영진(또는 플랫폼 총관리자) — true 일 때만 예약 대기 글까지 서버가 돌려준다 */
  includeScheduled?: boolean;
}): Promise<RoomPostSummary[]> {
  const db = getDb();
  const { crewId } = input;
  const includeScheduled = Boolean(input.includeScheduled);
  const nowMs = Date.now();
  // 마이그레이션 072 미적용이어도 안전: select("*") 는 scheduled_at 컬럼이 없으면 그 필드 없이 행을 돌려주고,
  //  필터·정렬은 scheduled_at 이 undefined 면 "예약 아님"으로 통과시킨다.
  // 예약 노출 규칙(서버 필터): 일반 조회는 scheduled_at IS NULL OR scheduled_at <= now() 만.
  //  · 이 함수는 서버(서버 컴포넌트·API)에서만 실행되고, 아래 filterRoomPostsBySchedule 이 행을 거른 뒤에만
  //    클라이언트 컴포넌트로 전달된다(클라이언트 숨김 아님).
  const postsQuery = db.from("crew_posts").select("*").eq("crew_id", crewId);

  const [{ data: postsData, error: postsError }, { data: commentsData }, blockedIds] = await Promise.all([
    postsQuery.order("pinned", { ascending: false }).order("created_at", { ascending: false }),
    db.from("crew_post_comments").select("post_id").eq("crew_id", crewId),
    getBlockedMemberIds(input.viewerId),
  ]);
  if (postsError) console.error("[room] posts", postsError.message);
  const postIds = ((postsData as CrewPostRow[]) ?? []).map((p) => p.id);
  // 좋아요 · 참석 · 작성자 조회를 병렬로
  const [{ data: likesData }, { data: rsvpsData }, members] = await Promise.all([
    postIds.length
      ? db.from("crew_post_likes").select("post_id").in("post_id", postIds)
      : Promise.resolve({ data: [] }),
    postIds.length
      ? db.from("crew_meetup_rsvps").select("post_id").in("post_id", postIds)
      : Promise.resolve({ data: [] }),
    getCrewMemberMap(crewId),
  ]);
  const commentCount = new Map<string, number>();
  for (const row of (commentsData as { post_id: string }[]) ?? []) {
    commentCount.set(row.post_id, (commentCount.get(row.post_id) ?? 0) + 1);
  }
  const likeCount = new Map<string, number>();
  for (const row of (likesData as { post_id: string }[]) ?? []) {
    likeCount.set(row.post_id, (likeCount.get(row.post_id) ?? 0) + 1);
  }
  const rsvpCount = new Map<string, number>();
  for (const row of (rsvpsData as { post_id: string }[]) ?? []) {
    rsvpCount.set(row.post_id, (rsvpCount.get(row.post_id) ?? 0) + 1);
  }

  // 한 번 더 서버에서 예약 노출 필터 — 컬럼 미적용(undefined)이면 통과, 일반 조회면 예약 대기 글 제거
  const visibleRows = filterRoomPostsBySchedule((postsData as CrewPostRow[]) ?? [], {
    includeScheduled,
    nowMs,
  });

  let posts: RoomPostSummary[] = visibleRows
    .filter((p) => !p.author_id || !blockedIds.has(p.author_id))
    .map((p) => ({
      ...p,
      images: parseImageUrls(p.images),
      pin_order: Number(p.pin_order ?? 0),
      scheduledPending: includeScheduled && isScheduledPostPending(p.scheduled_at, nowMs),
      authorName: p.author_id ? (members.get(p.author_id)?.name ?? "크루원") : "크루원",
      authorAvatarUrl: p.author_id ? (members.get(p.author_id)?.avatar_url ?? null) : null,
      commentCount: commentCount.get(p.id) ?? 0,
      likeCount: likeCount.get(p.id) ?? 0,
      rsvpCount: rsvpCount.get(p.id) ?? 0,
    }));

  // 예약 대기 글(운영진 화면)이 맨 위, 그다음 고정 글(pin_order 오름차순), 나머지는 최신순
  posts = sortRoomPostsForBoard(posts, { includeScheduled, nowMs });

  if (input.category) posts = posts.filter((p) => p.category === input.category);
  const q = (input.q ?? "").trim().toLowerCase();
  if (q) {
    posts = posts.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.content.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q),
    );
  }
  return posts;
}

export async function getCrewPostDetail(postId: string, viewerId?: string | null): Promise<{
  post: CrewPostRow;
  author: { id: string; name: string; crew_role: string; avatarUrl?: string | null } | null;
  comments: { id: string; authorId: string | null; authorName: string; content: string; createdAt: string }[];
  likeCount: number;
  likedMemberIds: string[];
  rsvps: { memberId: string; memberName: string; createdAt: string }[];
} | null> {
  const db = getDb();
  const { data: postData } = await db.from("crew_posts").select("*").eq("id", postId).maybeSingle();
  if (!postData) return null;
  const post = postData as CrewPostRow;
  post.images = parseImageUrls(post.images);
  post.pin_order = Number(post.pin_order ?? 0);

  const [{ data: commentsData }, { data: likesData }, { data: rsvpsData }, members, blockedIds] = await Promise.all([
    db.from("crew_post_comments").select("*").eq("post_id", postId).order("created_at", { ascending: true }),
    db.from("crew_post_likes").select("member_id").eq("post_id", postId),
    db.from("crew_meetup_rsvps").select("*").eq("post_id", postId).order("created_at", { ascending: true }),
    getCrewMemberMap(post.crew_id),
    getBlockedMemberIds(viewerId),
  ]);

  const authorRow = post.author_id ? members.get(post.author_id) ?? null : null;
  return {
    post,
    author: authorRow
      ? { id: authorRow.id, name: authorRow.name, crew_role: authorRow.crew_role, avatarUrl: authorRow.avatar_url ?? null }
      : null,
    comments: ((commentsData as CrewPostCommentRow[]) ?? [])
      .filter((c) => !c.author_id || !blockedIds.has(c.author_id))
      .map((c) => ({
        id: c.id,
        authorId: c.author_id,
        authorName: c.author_id ? (members.get(c.author_id)?.name ?? "크루원") : "크루원",
        content: c.content,
        createdAt: c.created_at,
      })),
    likeCount: ((likesData as { member_id: string }[]) ?? []).length,
    likedMemberIds: ((likesData as { member_id: string }[]) ?? []).map((l) => l.member_id),
    rsvps: ((rsvpsData as CrewMeetupRsvpRow[]) ?? []).map((r) => ({
      memberId: r.member_id,
      memberName: members.get(r.member_id)?.name ?? "크루원",
      createdAt: r.created_at,
    })),
  };
}

/** 크루 페이지 미리보기용 최신 글 3개 (예약 대기 글은 제외 — 일반 공개 글만) */
export async function getCrewRoomPreview(crewId: string, viewerId?: string | null): Promise<RoomPostSummary[]> {
  const all = await getCrewRoomPosts({ crewId, viewerId });
  return all.slice(0, 3);
}
