"use client";

import Link from "next/link";
import { useState } from "react";

import { useBoardViewMode } from "@/components/board-view-mode";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import { MemberNameButton } from "@/components/member-profile-modal";
import { PinOrderButtons } from "@/components/pin-order-buttons";
import { RoomPostAdminActions } from "@/components/room-post-admin-actions";
import { ShareLinkButton } from "@/components/share-link-button";
import { buildBoardShareUrl, clientShareOrigin } from "@/lib/share-links";
import {
  categoryBadgeClass,
  formatKstDateTime,
  formatKstShort,
  isMeetupCategory,
  roomCategoryMeta,
  type RoomPostSummary,
} from "@/lib/room";
import { formatScheduledPostWhen } from "@/lib/room-schedule";

/** ⏰ 예약 대기 글 번호 자리 — 번호/[공지] 대신 예약 아이콘 */
function ScheduledMark() {
  return (
    <span className="inline-flex items-center justify-center rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-extrabold whitespace-nowrap text-blue-700">
      ⏰
    </span>
  );
}

/** 운영진 화면 전용 — 예약 중인 글에 `⏰ 예약됨 · 1월 5일 (화) 09:00` 배지 */
function ScheduledBadge({ post }: { post: RoomPostSummary }) {
  const { locale, m } = useI18n();
  if (!post.scheduledPending || !post.scheduled_at) return null;
  const when = formatScheduledPostWhen(post.scheduled_at, locale);
  return (
    <span
      data-testid={`room-post-scheduled-${post.id}`}
      className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] font-extrabold whitespace-nowrap text-blue-700"
    >
      {formatMessage(m.roomBoard.scheduledBadge, { when })}
    </span>
  );
}

function PostExtras({ post }: { post: RoomPostSummary }) {
  return (
    <>
      {(post.images?.length ?? 0) > 0 ? (
        <span
          data-testid={`room-post-images-${post.id}`}
          className="ml-1 inline-flex items-center gap-0.5 rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700"
        >
          🖼️ {post.images?.length}
        </span>
      ) : null}
      {post.commentCount > 0 ? (
        <span className="ml-1 text-[11px] font-extrabold text-blue-600">[{post.commentCount}]</span>
      ) : null}
    </>
  );
}

/** 네이버 카페식 번호 — 상단 고정 글은 [공지], 일반 글은 번호 */
function PostNumber({ pinned, number }: { pinned: boolean; number: number }) {
  const { m } = useI18n();
  if (pinned) {
    return (
      <span
        data-testid="room-post-notice-badge"
        className="inline-flex items-center justify-center rounded-md border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-extrabold whitespace-nowrap text-red-600"
      >
        {m.roomBoard.noticeBadge}
      </span>
    );
  }
  return (
    <span
      data-testid="room-post-number"
      className="text-[12px] font-extrabold tabular-nums text-slate-400"
    >
      {number}
    </span>
  );
}

function PostShareButton({ url, postId, className }: { url: string; postId: string; className?: string }) {
  const { m } = useI18n();
  return (
    <ShareLinkButton
      testId={`room-post-share-${postId}`}
      url={url}
      label="🔗"
      title={m.roomBoard.shareTitle}
      className={
        className ??
        "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-sky-100 bg-white text-[12px] leading-none text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
      }
    />
  );
}

function PostAuthor({
  post,
  className = "",
  avatarSize = 22,
}: {
  post: RoomPostSummary;
  className?: string;
  avatarSize?: number;
}) {
  if (post.author_id) {
    return (
      <MemberNameButton
        memberId={post.author_id}
        name={post.authorName}
        avatarUrl={post.authorAvatarUrl ?? null}
        avatarSize={avatarSize}
        className={`text-[11.5px] font-bold text-slate-700 ${className}`}
      />
    );
  }
  return <span className={`text-[11.5px] font-bold text-slate-700 ${className}`}>{post.authorName}</span>;
}

/**
 * 크루방 게시판 — 개인 선택 보기 모드
 * · 기본: 네이버 카페형 목록형(📋) — 번호/[공지] · 말머리 · 제목 · 작성자 · 작성일 + 우측 상단 ⋯ 관리 메뉴
 * · 선택: 펼침 카드형(📰) — 작성자 우측 하단 정렬 + 우측 상단 ⋯ 메뉴
 */
export function RoomBoardList({
  posts,
  crewId,
  base,
  canManage,
  isMember,
  viewerId = null,
}: {
  posts: RoomPostSummary[];
  crewId: string;
  base: string;
  canManage: boolean;
  isMember: boolean;
  viewerId?: string | null;
}) {
  const viewMode = useBoardViewMode();
  const { locale, m } = useI18n();
  const rb = m.roomBoard;
  // 카톡 공지용 게시글 직링크 — /crews/{id}/room/{postId} (공식 주소 기준)
  const boardShareUrl = (postId?: string | null) =>
    buildBoardShareUrl(clientShareOrigin(), { crewId, postId: postId ?? null });
  // 낙관적 차단 — 차단 성공 즉시 해당 회원의 글을 목록에서 사라지게 한다
  const [hiddenAuthors, setHiddenAuthors] = useState<string[]>([]);
  const onBlocked = (authorId: string) =>
    setHiddenAuthors((cur) => (cur.includes(authorId) ? cur : [...cur, authorId]));
  // ⏰ 지금 발행 성공 — 서버 refresh 전에도 예약 배지를 즉시 걷어내고 공개 글로 보여 준다
  const [publishedIds, setPublishedIds] = useState<string[]>([]);
  const onPublished = (postId: string) =>
    setPublishedIds((cur) => (cur.includes(postId) ? cur : [...cur, postId]));
  const visiblePosts = posts
    .filter((p) => !p.author_id || !hiddenAuthors.includes(p.author_id))
    .map((p) => (publishedIds.includes(p.id) ? { ...p, scheduledPending: false, scheduled_at: null } : p));
  // 예약 대기 글(운영진에게만 서버가 내려줌)은 고정·일반 글과 분리해 맨 위에 보여 준다
  const scheduledPosts = visiblePosts.filter((p) => p.scheduledPending);
  const pinnedPosts = visiblePosts.filter((p) => p.pinned && !p.scheduledPending);
  const regularPosts = visiblePosts.filter((p) => !p.pinned && !p.scheduledPending);
  const pinnedIds = pinnedPosts.map((p) => p.id);
  const canReorderPins = canManage && pinnedPosts.length >= 2;
  // 네이버 카페식 번호: 최신 글이 가장 큰 번호
  const numberOf = (post: RoomPostSummary) => {
    const idx = regularPosts.findIndex((p) => p.id === post.id);
    return idx >= 0 ? regularPosts.length - idx : 0;
  };

  if (visiblePosts.length === 0) {
    return (
      <div className="panel p-10 text-center">
        <p className="text-[15px] font-bold text-slate-900">{rb.emptyTitle}</p>
        <p className="mt-1 text-[13px] text-slate-500">
          {isMember ? rb.emptyMember : rb.emptyNonMember}
        </p>
        {isMember && (
          <Link href={`${base}/new`} className="btn-primary mt-4">
            {rb.writeFirst}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="text-[11.5px] font-bold text-slate-500">
        {formatMessage(rb.countSummary, { pinned: pinnedPosts.length, total: visiblePosts.length })}
      </div>

      {viewMode === "list" ? (
        <section className="panel overflow-hidden" data-testid="room-list-view">
          {/* 데스크톱 — 네이버 카페형 목록 표 */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[640px] text-left text-[12.5px]">
              <thead className="bg-sky-50/70 text-[11px] text-slate-500">
                <tr className="border-b border-sky-100">
                  <th className="w-16 px-2 py-2 text-center font-bold">{rb.thNo}</th>
                  <th className="w-24 px-2 py-2 text-center font-bold">{rb.thCategory}</th>
                  <th className="px-3 py-2 font-bold">{rb.thTitle}</th>
                  <th className="w-32 px-3 py-2 text-right font-bold">{rb.thAuthor}</th>
                  <th className="w-12 px-2 py-2 text-center font-bold">❤️</th>
                  <th className="w-20 px-3 py-2 text-center font-bold">{rb.thDate}</th>
                  <th className="w-10 px-2 py-2 text-center font-bold">{canManage ? rb.thManage : ""}</th>
                </tr>
              </thead>
              <tbody>
                {scheduledPosts.map((post) => {
                  const meta = roomCategoryMeta(post.category, locale);
                  return (
                    <tr
                      key={post.id}
                      data-testid={`room-post-${post.id}`}
                      data-scheduled="true"
                      className="border-b border-blue-100 bg-blue-50/40"
                    >
                      <td className="px-2 py-2.5 text-center align-middle">
                        <ScheduledMark />
                      </td>
                      <td className="px-2 py-2.5 text-center align-middle">
                        <span className={`inline-block rounded-full border px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap ${categoryBadgeClass(post.category)}`}>
                          {meta.icon} {meta.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 align-middle">
                        <div className="flex flex-wrap items-center gap-1">
                          <Link
                            href={`${base}/${post.id}`}
                            className="flex flex-wrap items-center gap-1 text-[13px] font-bold text-slate-900 hover:text-blue-700 hover:underline"
                          >
                            {post.title}
                            <PostExtras post={post} />
                          </Link>
                          <ScheduledBadge post={post} />
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <PostAuthor post={post} className="justify-end" />
                      </td>
                      <td className="px-2 py-2.5 text-center text-[11.5px] tabular-nums text-slate-500">
                        {post.likeCount}
                      </td>
                      <td className="px-3 py-2.5 text-center text-[11px] tabular-nums text-slate-400">
                        {formatKstShort(post.created_at)}
                      </td>
                      <td className="px-1 py-2.5 text-center align-middle">
                        <RoomPostAdminActions
                          postId={post.id}
                          pinned={post.pinned}
                          category={post.category}
                          scheduledAt={post.scheduled_at ?? null}
                          scheduledPending={Boolean(post.scheduledPending)}
                          testIdPrefix="room-manage-d"
                          canManage={canManage}
                          postAuthorId={post.author_id}
                          viewerId={viewerId}
                          onBlocked={onBlocked}
                          onPublished={onPublished}
                        />
                      </td>
                    </tr>
                  );
                })}
                {pinnedPosts.map((post, pinIndex) => {
                  const meta = roomCategoryMeta(post.category, locale);
                  return (
                    <tr
                      key={post.id}
                      data-testid={`room-post-${post.id}`}
                      data-pinned="true"
                      className="border-b border-sky-100 bg-gradient-to-r from-amber-50/70 via-sky-50/30 to-white"
                    >
                      <td className="px-2 py-2.5 text-center align-middle">
                        <div className="flex flex-col items-center gap-1">
                          <PostNumber pinned number={0} />
                          {canReorderPins ? (
                            <PinOrderButtons
                              crewId={crewId}
                              postId={post.id}
                              canUp={pinIndex > 0}
                              canDown={pinIndex < pinnedPosts.length - 1}
                            />
                          ) : null}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-center align-middle">
                        <span className={`inline-block rounded-full border px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap ${categoryBadgeClass(post.category)}`}>
                          {meta.icon} {meta.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 align-middle">
                        <div className="flex flex-wrap items-center gap-1">
                          <Link
                            href={`${base}/${post.id}`}
                            className="flex flex-wrap items-center gap-1 text-[13.5px] font-extrabold text-slate-900 hover:text-blue-700 hover:underline"
                          >
                            {post.title}
                            <PostExtras post={post} />
                          </Link>
                          <PostShareButton url={boardShareUrl(post.id)} postId={post.id} />
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right align-middle">
                        <PostAuthor post={post} className="justify-end" />
                      </td>
                      <td className="px-2 py-2.5 text-center align-middle text-[11.5px] tabular-nums text-slate-500">
                        {post.likeCount}
                      </td>
                      <td className="px-3 py-2.5 text-center align-middle text-[11px] tabular-nums text-slate-400">
                        {formatKstShort(post.created_at)}
                      </td>
                      <td className="px-1 py-2.5 text-center align-middle">
                        <RoomPostAdminActions
                          postId={post.id}
                          pinned={post.pinned}
                          category={post.category}
                          testIdPrefix="room-manage-d"
                          canManage={canManage}
                          postAuthorId={post.author_id}
                          viewerId={viewerId}
                          onBlocked={onBlocked}
                        />
                      </td>
                    </tr>
                  );
                })}
                {regularPosts.map((post) => {
                  const meta = roomCategoryMeta(post.category, locale);
                  return (
                    <tr
                      key={post.id}
                      data-testid={`room-post-${post.id}`}
                      data-pinned="false"
                      className="border-b border-sky-50 transition-colors hover:bg-sky-50/40"
                    >
                      <td className="px-2 py-2.5 text-center align-middle">
                        <PostNumber pinned={false} number={numberOf(post)} />
                      </td>
                      <td className="px-2 py-2.5 text-center">
                        <span className={`inline-block rounded-full border px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap ${categoryBadgeClass(post.category)}`}>
                          {meta.icon} {meta.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <Link
                            href={`${base}/${post.id}`}
                            className="flex flex-wrap items-center gap-1 text-[13px] font-bold text-slate-900 hover:text-blue-700 hover:underline"
                          >
                            {post.title}
                            <PostExtras post={post} />
                          </Link>
                          <PostShareButton url={boardShareUrl(post.id)} postId={post.id} />
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <PostAuthor post={post} className="justify-end" />
                      </td>
                      <td className="px-2 py-2.5 text-center text-[11.5px] tabular-nums text-slate-500">
                        {post.likeCount}
                      </td>
                      <td className="px-3 py-2.5 text-center text-[11px] tabular-nums text-slate-400">
                        {formatKstShort(post.created_at)}
                      </td>
                      <td className="px-1 py-2.5 text-center align-middle">
                        <RoomPostAdminActions
                          postId={post.id}
                          pinned={post.pinned}
                          category={post.category}
                          testIdPrefix="room-manage-d"
                          canManage={canManage}
                          postAuthorId={post.author_id}
                          viewerId={viewerId}
                          onBlocked={onBlocked}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 모바일 목록 — 좌측 번호/[공지], 우측 상단 ⋯, 제목 아래 한 줄 메타([말머리] 날짜 · ♥ N) + 미니 아바타 작성자 */}
          <ul className="divide-y divide-sky-50 sm:hidden">
            {scheduledPosts.map((post) => {
              const meta = roomCategoryMeta(post.category, locale);
              return (
                <li
                  key={post.id}
                  data-testid={`room-post-${post.id}`}
                  data-scheduled="true"
                  className="bg-gradient-to-r from-blue-50/70 via-sky-50/30 to-white px-3.5 py-2.5"
                >
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 flex w-10 shrink-0 justify-center">
                      <ScheduledMark />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-1">
                        <Link href={`${base}/${post.id}`} className="min-w-0 flex-1">
                          <div className="text-[13.5px] leading-snug font-extrabold text-slate-900">
                            {post.title}
                            <PostExtras post={post} />
                          </div>
                        </Link>
                        <div className="-mt-1 -mr-1 flex shrink-0 items-center gap-0.5">
                          <RoomPostAdminActions
                            postId={post.id}
                            pinned={post.pinned}
                            category={post.category}
                            scheduledAt={post.scheduled_at ?? null}
                            scheduledPending={Boolean(post.scheduledPending)}
                            testIdPrefix="room-manage-m"
                            canManage={canManage}
                            postAuthorId={post.author_id}
                            viewerId={viewerId}
                            onBlocked={onBlocked}
                            onPublished={onPublished}
                          />
                        </div>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
                          <span className={`inline-block shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${categoryBadgeClass(post.category)}`}>
                            {meta.icon} {meta.label}
                          </span>
                          <ScheduledBadge post={post} />
                        </div>
                        <PostAuthor post={post} avatarSize={18} className="shrink-0 whitespace-nowrap" />
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
            {pinnedPosts.map((post, pinIndex) => {
              const meta = roomCategoryMeta(post.category, locale);
              return (
                <li
                  key={post.id}
                  data-testid={`room-post-${post.id}`}
                  data-pinned="true"
                  className="bg-gradient-to-r from-amber-50/70 via-sky-50/30 to-white px-3.5 py-2.5"
                >
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 flex w-10 shrink-0 justify-center">
                      <PostNumber pinned number={0} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-1">
                        <Link
                          href={`${base}/${post.id}`}
                          className="min-w-0 flex-1 text-[13.5px] leading-snug font-extrabold text-slate-900"
                        >
                          {post.title}
                          <PostExtras post={post} />
                        </Link>
                        <div className="-mt-1 -mr-1 flex shrink-0 items-center gap-0.5">
                          <PostShareButton url={boardShareUrl(post.id)} postId={post.id} />
                          <RoomPostAdminActions
                            postId={post.id}
                            pinned={post.pinned}
                            category={post.category}
                            testIdPrefix="room-manage-m"
                            canManage={canManage}
                            postAuthorId={post.author_id}
                            viewerId={viewerId}
                            onBlocked={onBlocked}
                          />
                        </div>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
                          <span className={`inline-block shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${categoryBadgeClass(post.category)}`}>
                            {meta.icon} {meta.label}
                          </span>
                          <span className="tabular-nums">{formatKstShort(post.created_at)}</span>
                          <span>· ❤️ {post.likeCount}</span>
                          {post.commentCount > 0 ? <span>· 💬 {post.commentCount}</span> : null}
                        </div>
                        <PostAuthor post={post} avatarSize={18} className="shrink-0 whitespace-nowrap" />
                      </div>
                    </div>
                  </div>
                  {canReorderPins ? (
                    <div className="mt-1 flex items-center pl-12">
                      <PinOrderButtons
                        crewId={crewId}
                        postId={post.id}
                        canUp={pinIndex > 0}
                        canDown={pinIndex < pinnedPosts.length - 1}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
            {regularPosts.map((post) => {
              const meta = roomCategoryMeta(post.category, locale);
              return (
                <li key={post.id} data-testid={`room-post-${post.id}`} data-pinned="false" className="px-3.5 py-2.5">
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 flex w-10 shrink-0 justify-center">
                      <PostNumber pinned={false} number={numberOf(post)} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-1">
                        <Link href={`${base}/${post.id}`} className="min-w-0 flex-1">
                          <div className="text-[13.5px] leading-snug font-extrabold text-slate-900">
                            {post.title}
                            <PostExtras post={post} />
                          </div>
                        </Link>
                        <div className="-mt-1 -mr-1 flex shrink-0 items-center gap-0.5">
                          <PostShareButton url={boardShareUrl(post.id)} postId={post.id} />
                          <RoomPostAdminActions
                            postId={post.id}
                            pinned={post.pinned}
                            category={post.category}
                            testIdPrefix="room-manage-m"
                            canManage={canManage}
                            postAuthorId={post.author_id}
                            viewerId={viewerId}
                            onBlocked={onBlocked}
                          />
                        </div>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
                          <span className={`inline-block shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${categoryBadgeClass(post.category)}`}>
                            {meta.icon} {meta.label}
                          </span>
                          <span className="tabular-nums">{formatKstShort(post.created_at)}</span>
                          <span>· ❤️ {post.likeCount}</span>
                          {post.commentCount > 0 ? <span>· 💬 {post.commentCount}</span> : null}
                        </div>
                        <PostAuthor post={post} avatarSize={18} className="shrink-0 whitespace-nowrap" />
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <section className="space-y-2.5" data-testid="room-card-view">
          {visiblePosts.map((post) => {
            const meta = roomCategoryMeta(post.category, locale);
            const isMeetup = isMeetupCategory(post.category);
            const pinIndex = post.pinned ? pinnedIds.indexOf(post.id) : -1;
            const canReorder = canManage && post.pinned && pinnedPosts.length >= 2;
            return (
              <article
                key={post.id}
                data-testid={`room-post-${post.id}`}
                data-pinned={post.pinned ? "true" : "false"}
                className="panel p-4 transition-colors hover:border-sky-200 sm:p-5"
              >
                <div className="flex items-start gap-2">
                  <span className="mt-1 flex w-10 shrink-0 justify-center">
                    {post.scheduledPending ? (
                      <ScheduledMark />
                    ) : (
                      <PostNumber pinned={post.pinned} number={numberOf(post)} />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link href={`${base}/${post.id}`} className="block">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                        <span className={`rounded-full border px-2 py-0.5 whitespace-nowrap ${categoryBadgeClass(post.category)}`}>
                          {meta.icon} {meta.label}
                        </span>
                        <ScheduledBadge post={post} />
                        {post.category === "notice" && (
                          <span className="rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
                            {rb.mustRead}
                          </span>
                        )}
                        {(post.images?.length ?? 0) > 0 ? (
                          <span
                            data-testid={`room-post-images-${post.id}`}
                            className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-sky-700"
                          >
                            {formatMessage(rb.photos, { count: post.images?.length ?? 0 })}
                          </span>
                        ) : null}
                        {isMeetup && post.meetup_at && (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">
                            📅 {formatKstDateTime(post.meetup_at)}
                          </span>
                        )}
                      </div>
                      <h2 className="mt-2 text-[16px] font-extrabold text-slate-900 sm:text-[17px]">
                        {post.title}
                      </h2>
                      {post.content && (
                        <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-slate-500">{post.content}</p>
                      )}
                      {isMeetup && (
                        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-700">
                          {post.meetup_place && <span>📍 {post.meetup_place}</span>}
                          {post.meetup_pace && <span>⚡ {post.meetup_pace}</span>}
                          <span>
                            {post.meetup_capacity
                              ? formatMessage(rb.rsvpWithCap, { count: post.rsvpCount, cap: post.meetup_capacity })
                              : formatMessage(rb.rsvpCount, { count: post.rsvpCount })}
                          </span>
                        </div>
                      )}
                    </Link>
                  </div>
                  <div className="-mt-1 -mr-1 flex shrink-0 flex-col items-end gap-1.5">
                    {post.scheduledPending ? null : <PostShareButton url={boardShareUrl(post.id)} postId={post.id} />}
                    <RoomPostAdminActions
                      postId={post.id}
                      pinned={post.pinned}
                      category={post.category}
                      scheduledAt={post.scheduled_at ?? null}
                      scheduledPending={Boolean(post.scheduledPending)}
                      testIdPrefix="room-manage-c"
                      canManage={canManage}
                      postAuthorId={post.author_id}
                      viewerId={viewerId}
                      onBlocked={onBlocked}
                      onPublished={onPublished}
                    />
                    {canReorder ? (
                      <PinOrderButtons
                        crewId={crewId}
                        postId={post.id}
                        canUp={pinIndex > 0}
                        canDown={pinIndex < pinnedPosts.length - 1}
                      />
                    ) : null}
                  </div>
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 pl-12">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    <span className="tabular-nums">{formatKstShort(post.created_at)}</span>
                    <span>💬 {post.commentCount}</span>
                    <span>❤️ {post.likeCount}</span>
                  </div>
                  <div className="ml-auto flex items-center justify-end">
                    <PostAuthor post={post} />
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
