import { resolveMemberAvatarUrls } from "@/lib/avatar-proxy-server";
import { LOUNGE_PAGE_SIZE, type LoungeCategory } from "@/lib/lounge";
import { getBlockedMemberIds } from "@/lib/blocks";
import { parseImageUrls } from "@/lib/media-shared";
import { getDb } from "@/lib/supabase";

export type LoungeAuthor = {
  id: string | null;
  name: string;
  crewName: string | null;
  crewColor: string | null;
  avatarUrl?: string | null;
};

export type LoungePostSummary = {
  id: string;
  author_id: string | null;
  category: LoungeCategory;
  title: string;
  content: string;
  pinned: boolean;
  pin_order: number;
  images: string[];
  view_count: number;
  created_at: string;
  updated_at: string;
  /** 게시판 글번호 (고정 글은 0, 일반 글은 최신 글이 가장 큰 번호) */
  number: number;
  author: LoungeAuthor;
  commentCount: number;
  likeCount: number;
};

export type LoungeBoardData = {
  posts: LoungePostSummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type LoungePostDetailData = {
  post: {
    id: string;
    author_id: string | null;
    category: LoungeCategory;
    title: string;
    content: string;
    pinned: boolean;
    pin_order: number;
    images: string[];
    view_count: number;
    created_at: string;
    updated_at: string;
  };
  author: LoungeAuthor;
  comments: {
    id: string;
    authorId: string | null;
    authorName: string;
    authorCrewName: string | null;
    authorCrewColor: string | null;
    content: string;
    createdAt: string;
  }[];
  likeCount: number;
  likedMemberIds: string[];
};

type RawLoungePostRow = {
  id: string;
  author_id: string | null;
  category: LoungeCategory;
  title: string;
  content: string;
  pinned: boolean | null;
  pin_order: number | null;
  images: unknown;
  view_count: number | null;
  created_at: string;
  updated_at: string | null;
};

async function getAuthorLookup(): Promise<(authorId: string | null) => LoungeAuthor> {
  const db = getDb();
  const [{ data: membersData }, { data: crewsData }] = await Promise.all([
    db
      .from("crew_members")
      .select("id, name, crew_id, crew_role")
      .eq("join_status", "approved")
      .order("created_at", { ascending: true }),
    db.from("crews").select("id, name, color"),
  ]);
  const crewById = new Map(
    ((crewsData as { id: string; name: string; color: string }[]) ?? []).map((c) => [c.id, c]),
  );
  const memberRows =
    (membersData as { id: string; name: string; crew_id: string | null }[] | null) ?? [];
  const avatarUrls = await resolveMemberAvatarUrls(memberRows.map((m) => m.id));
  const memberById = new Map(
    memberRows.map((m) => [m.id, { ...m, avatar_url: avatarUrls.get(m.id) ?? null }]),
  );
  return (authorId: string | null) => {
    if (!authorId) return { id: null, name: "크루원", crewName: null, crewColor: null, avatarUrl: null };
    const m = memberById.get(authorId);
    if (!m) return { id: authorId, name: "크루원", crewName: null, crewColor: null, avatarUrl: null };
    const c = m.crew_id ? crewById.get(m.crew_id) : null;
    return { id: m.id, name: m.name, crewName: c?.name ?? null, crewColor: c?.color ?? null, avatarUrl: m.avatar_url ?? null };
  };
}

function compareLoungePosts(a: RawLoungePostRow, b: RawLoungePostRow): number {
  const ap = Boolean(a.pinned);
  const bp = Boolean(b.pinned);
  if (ap !== bp) return ap ? -1 : 1;
  if (ap && bp) {
    const ao = Number(a.pin_order ?? 0);
    const bo = Number(b.pin_order ?? 0);
    if (ao !== bo) return ao - bo;
  }
  return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
}

/**
 * 광장 소통 피드 — 네이버 카페형 게시판 목록 (공지 고정 우선 + pin_order 순서, 일반 글 최신순)
 *  · 카테고리 필터 · 검색 · 페이지네이션 지원. 페이지당 15개(LOUNGE_PAGE_SIZE).
 */
export async function getLoungeBoardPosts(input: {
  category?: string | null;
  q?: string | null;
  page?: number | null;
  pageSize?: number | null;
  /** 로그인한 보는 사람 — 차단한 회원의 글은 이 화면에서만 숨긴다 */
  viewerId?: string | null;
}): Promise<LoungeBoardData> {
  const db = getDb();
  const pageSize = Math.min(50, Math.max(1, input.pageSize ?? LOUNGE_PAGE_SIZE));
  // 글 목록과 작성자 조회를 병렬로 시작
  const postsP = db
    .from("crew_lounge_posts")
    .select("id, author_id, category, title, content, pinned, pin_order, images, view_count, created_at, updated_at")
    .order("pinned", { ascending: false })
    .order("created_at", { ascending: false });
  const authorP = getAuthorLookup();
  const blockedP = getBlockedMemberIds(input.viewerId);
  const [{ data: postsData }, authorOf, blockedIds] = await Promise.all([postsP, authorP, blockedP]);
  const rawPosts = ((postsData ?? []) as RawLoungePostRow[])
    .filter((p) => !p.author_id || !blockedIds.has(p.author_id))
    .slice()
    .sort(compareLoungePosts);
  const ids = rawPosts.map((p) => p.id);
  const [{ data: commentsData }, { data: likesData }] = ids.length
    ? await Promise.all([
        db.from("crew_lounge_comments").select("post_id").in("post_id", ids),
        db.from("crew_lounge_likes").select("post_id").in("post_id", ids),
      ])
    : [{ data: [] }, { data: [] }];
  const commentCount = new Map<string, number>();
  for (const r of (commentsData as { post_id: string }[]) ?? []) {
    commentCount.set(r.post_id, (commentCount.get(r.post_id) ?? 0) + 1);
  }
  const likeCount = new Map<string, number>();
  for (const r of (likesData as { post_id: string }[]) ?? []) {
    likeCount.set(r.post_id, (likeCount.get(r.post_id) ?? 0) + 1);
  }

  let list: LoungePostSummary[] = rawPosts.map((p) => ({
    id: p.id,
    author_id: p.author_id,
    category: p.category,
    title: p.title,
    content: p.content,
    pinned: Boolean(p.pinned),
    pin_order: Number(p.pin_order ?? 0),
    images: parseImageUrls(p.images),
    view_count: Number(p.view_count ?? 0),
    created_at: p.created_at,
    updated_at: p.updated_at ?? p.created_at,
    number: 0,
    author: authorOf(p.author_id),
    commentCount: commentCount.get(p.id) ?? 0,
    likeCount: likeCount.get(p.id) ?? 0,
  }));

  if (input.category) list = list.filter((p) => p.category === input.category);
  const q = (input.q ?? "").trim().toLowerCase();
  if (q) {
    const tokens = q.split(/\s+/).filter(Boolean);
    list = list.filter((p) => {
      const hay = [p.title, p.content, p.author.name, p.author.crewName ?? ""].join(" ").toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }

  // 일반 글 번호: 최신 글이 가장 큰 번호 (공지 고정 글은 번호 대신 [공지] 배지)
  const regularCount = list.filter((p) => !p.pinned).length;
  let regularSeen = 0;
  list = list.map((p) => {
    if (p.pinned) return p;
    const number = regularCount - regularSeen;
    regularSeen += 1;
    return { ...p, number };
  });

  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(totalPages, Math.max(1, Math.floor(input.page ?? 1) || 1));
  const start = (page - 1) * pageSize;
  return {
    posts: list.slice(start, start + pageSize),
    total,
    page,
    pageSize,
    totalPages,
  };
}

/** 이전 호환 — 전체 목록(필터만 적용, 페이지네이션 없음) */
export async function getLoungePosts(input: {
  category?: string | null;
  q?: string | null;
  viewerId?: string | null;
}): Promise<LoungePostSummary[]> {
  const board = await getLoungeBoardPosts({
    category: input.category,
    q: input.q,
    page: 1,
    pageSize: 1000,
    viewerId: input.viewerId,
  });
  return board.posts;
}

export async function getLoungePostDetail(postId: string, viewerId?: string | null): Promise<LoungePostDetailData | null> {
  const db = getDb();
  // 글·댓글·좋아요·작성자·차단목록 조회를 한 번에 병렬로
  const [{ data: postData }, { data: commentsData }, { data: likesData }, authorOf, blockedIds] = await Promise.all([
    db.from("crew_lounge_posts").select("*").eq("id", postId).maybeSingle(),
    db.from("crew_lounge_comments").select("*").eq("post_id", postId).order("created_at", { ascending: true }),
    db.from("crew_lounge_likes").select("member_id").eq("post_id", postId),
    getAuthorLookup(),
    getBlockedMemberIds(viewerId),
  ]);
  if (!postData) return null;
  const row = postData as RawLoungePostRow;
  const post: LoungePostDetailData["post"] = {
    id: row.id,
    author_id: row.author_id,
    category: row.category,
    title: row.title,
    content: row.content,
    pinned: Boolean(row.pinned),
    pin_order: Number(row.pin_order ?? 0),
    images: parseImageUrls(row.images),
    view_count: Number(row.view_count ?? 0),
    created_at: row.created_at,
    updated_at: row.updated_at ?? row.created_at,
  };
  const comments = (
    (commentsData as { id: string; author_id: string | null; content: string; created_at: string }[]) ?? []
  )
    .filter((c) => !c.author_id || !blockedIds.has(c.author_id))
    .map((c) => {
      const a = authorOf(c.author_id);
      return {
        id: c.id,
        authorId: c.author_id,
        authorName: a.name,
        authorCrewName: a.crewName,
        authorCrewColor: a.crewColor,
        content: c.content,
        createdAt: c.created_at,
      };
    });
  const likedMemberIds = ((likesData as { member_id: string }[]) ?? []).map((l) => l.member_id);
  return {
    post,
    author: authorOf(post.author_id),
    comments,
    likeCount: likedMemberIds.length,
    likedMemberIds,
  };
}
