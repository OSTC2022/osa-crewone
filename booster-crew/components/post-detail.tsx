"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { BackButton } from "@/components/back-button";
import { ContentBody } from "@/components/content-body";
import { useI18n } from "@/components/i18n/locale-provider";
import { ImageGallery } from "@/components/image-gallery";
import { MemberNameButton } from "@/components/member-profile-modal";
import { formatMessage } from "@/lib/i18n/messages";
import { parseImageUrls } from "@/lib/media-shared";
import {
  categoryBadgeClass,
  formatKstDateTime,
  formatKstShort,
  isMeetupCategory,
  roomCategoryMeta,
} from "@/lib/room";
import { formatScheduledPostWhen } from "@/lib/room-schedule";
import type { CrewPostRow } from "@/lib/types";

type CommentView = {
  id: string;
  authorId: string | null;
  authorName: string;
  content: string;
  createdAt: string;
};

type Props = {
  crew: { id: string; name: string; color: string };
  post: CrewPostRow;
  author: { id: string; name: string; crew_role: string; avatarUrl?: string | null } | null;
  comments: CommentView[];
  likeCount: number;
  likedByMe: boolean;
  rsvps: { memberId: string; memberName: string; createdAt: string }[];
  viewer: {
    memberId: string | null;
    name: string | null;
    isMember: boolean;
    isCrewAdmin: boolean;
  };
  /** ⏰ 예약 대기 글 여부 — 서버(크루 운영진 화면)가 계산해 넘긴다 */
  scheduledPending?: boolean;
};

export function PostDetail({
  crew,
  post,
  author,
  comments: initialComments,
  likeCount: initialLikeCount,
  likedByMe: initialLiked,
  rsvps: initialRsvps,
  viewer,
  scheduledPending = false,
}: Props) {
  const router = useRouter();
  const { locale, m } = useI18n();
  const pd = m.postDetail;
  const base = `/crews/${crew.id}/room`;
  // router.refresh 반영 전에도 공지 전환 버튼/라벨이 즉시 정확히 동작하도록 낙관적 로컬 값을 둔다
  const [noticeOverride, setNoticeOverride] = useState<boolean | null>(null);
  const category = noticeOverride === null ? post.category : noticeOverride ? "notice" : "training";
  const meta = roomCategoryMeta(category, locale);
  const isMeetup = isMeetupCategory(category);

  const [liked, setLiked] = useState(initialLiked);
  const [likeCount, setLikeCount] = useState(initialLikeCount);
  const [rsvps, setRsvps] = useState(initialRsvps);
  const [comments, setComments] = useState(initialComments);
  const [pinned, setPinned] = useState(post.pinned);
  const [commentText, setCommentText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // ⏰ 지금 바로 발행 성공 시 배너를 즉시 걷어낸다
  const [scheduleCleared, setScheduleCleared] = useState(false);
  const isPendingScheduled = Boolean(scheduledPending && !scheduleCleared && post.scheduled_at);

  async function publishPostNow() {
    if (busy) return;
    setError(null);
    setBusy("publish");
    try {
      await api(`/api/room/posts/${post.id}`, "PATCH", { scheduledAt: "" });
      setScheduleCleared(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : pd.errPublish);
    } finally {
      setBusy(null);
    }
  }

  const joined = Boolean(viewer.memberId && rsvps.some((r) => r.memberId === viewer.memberId));
  const isPostAuthor = Boolean(viewer.memberId && post.author_id === viewer.memberId);
  const canManage = viewer.isMember && (isPostAuthor || viewer.isCrewAdmin);

  async function api(url: string, method: string, body?: Record<string, unknown>) {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || data.ok !== true) {
      throw new Error(typeof data.error === "string" ? data.error : pd.errRequest);
    }
    return data;
  }

  async function toggleLike() {
    // 낙관적 반영 — 서버 응답을 기다리지 않고 하트가 즉시 바뀐다
    const next = !liked;
    const prevCount = likeCount;
    setLiked(next);
    setLikeCount((c) => Math.max(0, c + (next ? 1 : -1)));
    setError(null);
    try {
      const data = await api(`/api/room/posts/${post.id}/like`, "POST");
      setLiked(Boolean(data.liked));
      setLikeCount(Number(data.likeCount ?? 0));
    } catch (err) {
      setLiked(!next);
      setLikeCount(prevCount);
      setError(err instanceof Error ? err.message : pd.errGeneric);
    }
  }

  async function toggleRsvp() {
    if (!viewer.memberId) return;
    const myId = viewer.memberId;
    const wasJoined = joined;
    const prevRsvps = rsvps;
    // 낙관적 반영 — 참석/취소가 즉시 보인다
    if (wasJoined) {
      setRsvps((prev) => prev.filter((r) => r.memberId !== myId));
    } else {
      setRsvps((prev) =>
        prev.some((r) => r.memberId === myId)
          ? prev
          : [
              ...prev,
              {
                memberId: myId,
                memberName: viewer.name ?? pd.memberFallback,
                createdAt: new Date().toISOString(),
              },
            ],
      );
    }
    setError(null);
    setBusy("rsvp");
    try {
      const data = await api(`/api/room/posts/${post.id}/rsvp`, "POST");
      const nowJoined = Boolean(data.joined);
      if (nowJoined && !wasJoined) {
        setRsvps((prev) =>
          prev.some((r) => r.memberId === myId)
            ? prev
            : [
                ...prev,
                {
                  memberId: myId,
                  memberName: String(data.memberName ?? viewer.name ?? pd.memberFallback),
                  createdAt: new Date().toISOString(),
                },
              ],
        );
      } else if (!nowJoined && wasJoined) {
        setRsvps((prev) => prev.filter((r) => r.memberId !== myId));
      }
    } catch (err) {
      setRsvps(prevRsvps);
      setError(err instanceof Error ? err.message : pd.errGeneric);
    } finally {
      setBusy(null);
    }
  }

  async function submitComment(e: React.FormEvent) {
    e.preventDefault();
    const content = commentText.trim();
    if (!content) return;
    setError(null);
    // 낙관적 반영 — 입력한 댓글이 즉시 목록에 보이고 입력창을 바로 비운다
    const tempId = `tmp-${crypto.randomUUID()}`;
    const tempComment: CommentView = {
      id: tempId,
      authorId: viewer.memberId,
      authorName: viewer.name ?? pd.memberFallback,
      content,
      createdAt: new Date().toISOString(),
    };
    setComments((prev) => [...prev, tempComment]);
    setCommentText("");
    setBusy("comment");
    try {
      const data = await api(`/api/room/posts/${post.id}/comments`, "POST", { content });
      const c = data.comment as CommentView;
      setComments((prev) => prev.map((x) => (x.id === tempId ? c : x)));
    } catch (err) {
      setComments((prev) => prev.filter((x) => x.id !== tempId));
      setCommentText(content);
      setError(err instanceof Error ? err.message : pd.errGeneric);
    } finally {
      setBusy(null);
    }
  }

  async function deleteComment(commentId: string) {
    if (!window.confirm(pd.confirmDeleteComment)) return;
    setError(null);
    try {
      await api(`/api/room/posts/${post.id}/comments?commentId=${encodeURIComponent(commentId)}`, "DELETE");
      setComments((prev) => prev.filter((c) => c.id !== commentId));
    } catch (err) {
      setError(err instanceof Error ? err.message : pd.errGeneric);
    }
  }

  async function togglePin() {
    const next = !pinned;
    setPinned(next); // 즉시 반영
    setError(null);
    try {
      const data = await api(`/api/room/posts/${post.id}`, "PATCH", { pinned: next });
      setPinned(Boolean(data.pinned));
      router.refresh();
    } catch (err) {
      setPinned(!next);
      setError(err instanceof Error ? err.message : pd.errGeneric);
    }
  }

  async function toggleNotice() {
    const next = category === "notice" ? "training" : "notice";
    setNoticeOverride(next === "notice"); // 즉시 반영
    setError(null);
    try {
      await api(`/api/room/posts/${post.id}`, "PATCH", { category: next });
      router.refresh();
    } catch (err) {
      setNoticeOverride(category === "notice");
      setError(err instanceof Error ? err.message : pd.errNotice);
    }
  }

  async function deletePost() {
    if (!window.confirm(pd.confirmDeletePost)) return;
    setError(null);
    setBusy("delete");
    try {
      await api(`/api/room/posts/${post.id}`, "DELETE");
      router.push(base);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : pd.errGeneric);
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <BackButton fallbackHref={base} testId="post-detail-back" />
        <div className="flex items-center gap-2">
          {viewer.isMember && (
            <Link href={`${base}/new?category=${category}`} className="btn-ghost !px-3 !py-1.5 !text-[12px]">
              {pd.newPost}
            </Link>
          )}
        </div>
      </div>

      <article className="panel overflow-hidden p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
          <span className={`rounded-full border px-2.5 py-1 whitespace-nowrap ${categoryBadgeClass(category)}`}>
            {meta.icon} {meta.label}
          </span>
          {pinned && (
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">{pd.pinnedBadge}</span>
          )}
          {category === "notice" && (
            <span className="rounded-full bg-red-500 px-2.5 py-1 text-[10px] font-extrabold text-white">
              {pd.mustRead}
            </span>
          )}
          {isPendingScheduled && post.scheduled_at && (
            <span
              data-testid="post-scheduled-badge"
              className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 whitespace-nowrap text-blue-700"
            >
              {formatMessage(pd.scheduledBadge, { when: formatScheduledPostWhen(post.scheduled_at, locale) })}
            </span>
          )}
        </div>

        {isPendingScheduled && (
          <div
            data-testid="post-scheduled-banner"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-3"
          >
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-extrabold text-blue-800">
                {formatMessage(pd.scheduledBadge, { when: formatScheduledPostWhen(post.scheduled_at, locale) })}
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">{pd.scheduledNotice}</p>
            </div>
            {viewer.isCrewAdmin && (
              <button
                type="button"
                data-testid="post-publish-now"
                onClick={publishPostNow}
                disabled={busy === "publish"}
                className="btn-primary shrink-0 !px-3 !py-1.5 !text-[12px]"
              >
                {busy === "publish" ? pd.processing : pd.publishNow}
              </button>
            )}
          </div>
        )}

        <h1 className="mt-3 text-2xl font-extrabold leading-snug tracking-tight text-slate-900">
          {post.title}
        </h1>

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-slate-500">
          {author ? (
            <MemberNameButton memberId={author.id} name={author.name} avatarUrl={author.avatarUrl ?? null} className="font-bold text-slate-800" />
          ) : (
            <span className="font-bold text-slate-800">{pd.memberFallback}</span>
          )}
          {author && author.crew_role !== "member" && (
            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-600">
              {author.crew_role === "owner" ? pd.roleOwner : pd.roleAdmin}
            </span>
          )}
          <span>{formatKstDateTime(post.created_at, locale)}</span>
          {post.updated_at !== post.created_at && <span>{pd.edited}</span>}
        </div>

        {isMeetup && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="grid gap-2 text-[13px] sm:grid-cols-2">
              <div>
                <div className="text-[10px] font-bold text-emerald-700">{pd.meetupAt}</div>
                <div className="font-bold text-slate-900">{formatKstDateTime(post.meetup_at, locale)}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-emerald-700">{pd.meetupPlace}</div>
                <div className="font-bold text-slate-900">{post.meetup_place ?? pd.meetupPlaceTbd}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-emerald-700">{pd.meetupPace}</div>
                <div className="font-bold text-slate-900">{post.meetup_pace ?? pd.meetupPaceFree}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-emerald-700">{pd.meetupRsvp}</div>
                <div className="font-bold text-slate-900">
                  {formatMessage(pd.rsvpCount, { count: rsvps.length })}
                  {post.meetup_capacity
                    ? formatMessage(pd.rsvpCap, { cap: post.meetup_capacity })
                    : pd.rsvpNoCap}
                </div>
              </div>
            </div>

            <div className="mt-3">
              <div className="text-[10px] font-bold text-emerald-700">{pd.rsvpList}</div>
              {rsvps.length === 0 ? (
                <p className="mt-1 text-[12px] text-slate-500">{pd.rsvpEmpty}</p>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {rsvps.map((r) => (
                    <span key={r.memberId} className="chip text-emerald-700">
                      🏃 <MemberNameButton memberId={r.memberId} name={r.memberName} className="font-bold text-emerald-700" />
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-4">
              {viewer.isMember ? (
                <button
                  type="button"
                  onClick={toggleRsvp}
                  disabled={busy === "rsvp"}
                  className={joined ? "btn-danger w-full sm:w-auto" : "btn-primary w-full sm:w-auto"}
                >
                  {busy === "rsvp" ? pd.processing : joined ? pd.joinCancel : pd.joinGo}
                </button>
              ) : (
                <Link href={`/login?next=${encodeURIComponent(`${base}/${post.id}`)}`} className="btn-ghost">
                  {pd.loginToJoin}
                </Link>
              )}
            </div>
          </div>
        )}

        {category === "course" && post.course_km ? (
          <div className="mt-4 inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[12px] font-bold text-sky-700">
            {formatMessage(pd.courseKm, { km: Number(post.course_km) })}
          </div>
        ) : null}

        <div className="mt-4">
          <ContentBody content={post.content} />
        </div>
        <ImageGallery images={parseImageUrls(post.images)} altPrefix={pd.imageAlt} />

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-sky-100 pt-4">
          <button
            type="button"
            onClick={toggleLike}
            disabled={busy === "like" || !viewer.isMember}
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-[13px] font-bold transition-colors ${
              liked
                ? "border-rose-300 bg-rose-50 text-rose-600"
                : "border-sky-200 bg-sky-50 text-slate-800 hover:border-sky-300"
            } ${!viewer.isMember ? "opacity-60" : ""}`}
            title={viewer.isMember ? pd.likeTitle : pd.likeTitleDisabled}
          >
            {liked ? "❤️" : "🤍"} {formatMessage(pd.like, { count: likeCount })}
          </button>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              {viewer.isCrewAdmin && (
                <button
                  type="button"
                  onClick={togglePin}
                  disabled={busy === "pin"}
                  className="btn-ghost !px-3 !py-1.5 !text-[12px]"
                >
                  {pinned ? pd.pinOff : pd.pinOn}
                </button>
              )}
              {viewer.isCrewAdmin && (
                <button
                  type="button"
                  data-testid="post-toggle-notice"
                  onClick={toggleNotice}
                  disabled={busy === "notice"}
                  className="btn-ghost !px-3 !py-1.5 !text-[12px]"
                >
                  {category === "notice" ? pd.noticeOff : pd.noticeOn}
                </button>
              )}
              <Link href={`${base}/${post.id}/edit`} className="btn-ghost !px-3 !py-1.5 !text-[12px]">
                {pd.edit}
              </Link>
              <button
                type="button"
                onClick={deletePost}
                disabled={busy === "delete"}
                className="btn-danger !px-3 !py-1.5 !text-[12px]"
              >
                {pd.delete}
              </button>
            </div>
          )}
        </div>
      </article>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-600">
          {error}
        </div>
      )}

      {/* 댓글 */}
      <section className="panel p-5 sm:p-6">
        <h2 className="text-[15px] font-extrabold text-slate-900">{formatMessage(pd.commentsTitle, { count: comments.length })}</h2>

        {comments.length === 0 ? (
          <p className="py-5 text-center text-[12px] text-slate-500">{pd.commentsEmpty}</p>
        ) : (
          <ul className="mt-3 divide-y divide-sky-100">
            {comments.map((c) => {
              const canDelete =
                viewer.isMember && (viewer.memberId === c.authorId || viewer.isCrewAdmin || isPostAuthor);
              return (
                <li key={c.id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[12px]">
                      {c.authorId ? (
                        <MemberNameButton memberId={c.authorId} name={c.authorName} className="font-bold text-slate-900" />
                      ) : (
                        <span className="font-bold text-slate-900">{c.authorName}</span>
                      )}
                      <span className="text-slate-500">{formatKstShort(c.createdAt)}</span>
                    </div>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => deleteComment(c.id)}
                        className="rounded-lg px-2 py-0.5 text-[11px] text-slate-500 hover:bg-sky-50 hover:text-red-600"
                      >
                        {pd.delete}
                      </button>
                    )}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[13px] text-slate-800">{c.content}</p>
                </li>
              );
            })}
          </ul>
        )}

        {viewer.isMember ? (
          <form onSubmit={submitComment} className="mt-4 space-y-2">
            <textarea
              className="field min-h-20"
              placeholder={pd.commentPlaceholder}
              aria-label={pd.commentAria}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              maxLength={1000}
            />
            <div className="flex justify-end">
              <button type="submit" className="btn-primary !py-2 !text-[13px]" disabled={busy === "comment"}>
                {busy === "comment" ? pd.commentSaving : pd.commentSubmit}
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-4 rounded-xl border border-sky-100 bg-sky-50 px-3.5 py-3 text-[12px] text-slate-700">
            {viewer.memberId ? (
              pd.membersOnlyComment
            ) : (
              <Link href={`/login?next=${encodeURIComponent(`${base}/${post.id}`)}`} className="font-bold text-blue-600 hover:underline">
                {pd.loginToComment}
              </Link>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
