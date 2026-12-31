"use client";

import Link from "next/link";
import { useState } from "react";

import { BoardViewSwitch, useBoardViewMode } from "@/components/board-view-mode";
import { LoungeCardFeed } from "@/components/lounge-card-feed";
import { MemberNameButton } from "@/components/member-profile-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import { loungeBadgeClass, loungeCategoryMeta } from "@/lib/lounge";
import { formatMessage, getMessages } from "@/lib/i18n/messages";
import type { LoungeBoardData, LoungePostSummary } from "@/lib/lounge-data";

type Viewer = { memberId: string | null; isPlatformAdmin: boolean };

function formatDateOnly(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}.${get("month")}.${get("day")}`;
}

function pageHref(category: string | null, q: string, page: number): string {
  const params = new URLSearchParams();
  params.set("tab", "feed");
  if (category) params.set("category", category);
  if (q) params.set("q", q);
  if (page > 1) params.set("page", String(page));
  return `/lounge?${params.toString()}`;
}

function pageNumbers(current: number, totalPages: number): (number | "...")[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const nums = new Set<number>([1, totalPages, current - 1, current, current + 1]);
  const sorted = [...nums].filter((n) => n >= 1 && n <= totalPages).sort((a, b) => a - b);
  const out: (number | "...")[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) out.push("...");
    out.push(sorted[i]);
  }
  return out;
}

function AuthorCell({ post }: { post: LoungePostSummary }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      {post.author.id ? (
        <MemberNameButton
          memberId={post.author.id}
          name={post.author.name}
          avatarUrl={post.author.avatarUrl ?? null}
          className="text-[12px] font-bold text-slate-700"
        />
      ) : (
        <span className="text-[12px] font-bold text-slate-700">{post.author.name}</span>
      )}
      {post.author.crewName ? (
        <span
          className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
          style={{
            background: `${post.author.crewColor ?? "#2563eb"}1f`,
            color: post.author.crewColor ?? "#2563eb",
          }}
        >
          {post.author.crewName}
        </span>
      ) : null}
    </span>
  );
}

function TitleExtras({ post }: { post: LoungePostSummary }) {
  const lg = useI18n().m.lounge;
  return (
    <>
      {post.images && post.images.length > 0 ? (
        <span className="ml-1 inline-flex items-center text-[11px]" title={formatMessage(lg.photoCountTitle, { count: post.images.length })}>
          🖼️
          {post.images.length > 1 ? <span className="ml-0.5 text-[10px] font-bold text-slate-400">{post.images.length}</span> : null}
        </span>
      ) : null}
      {post.commentCount > 0 ? (
        <span className="ml-1 text-[11.5px] font-extrabold text-blue-600">[{post.commentCount}]</span>
      ) : null}
    </>
  );
}

export function LoungeBoard({
  initialData,
  viewer,
  category,
  q,
}: {
  initialData: LoungeBoardData;
  viewer: Viewer;
  category: string | null;
  q: string;
}) {
  const { m } = useI18n();
  const lg = m.lounge;
  const catLabel = (meta: { id: string; label: string }) => lg.categories[meta.id] ?? meta.label;
  const [posts, setPosts] = useState<LoungePostSummary[]>(initialData.posts);
  const [pinBusy, setPinBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const viewMode = useBoardViewMode();

  const { page, totalPages, total, pageSize } = initialData;
  const pinnedPosts = posts.filter((p) => p.pinned);
  const regularPosts = posts.filter((p) => !p.pinned);
  const canReorderPins = viewer.isPlatformAdmin && pinnedPosts.length >= 2;

  async function movePinned(post: LoungePostSummary, direction: "up" | "down") {
    if (pinBusy) return;
    setPinBusy(`${post.id}-${direction}`);
    setError(null);
    try {
      const res = await fetch("/api/lounge/posts/pin-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: post.id, direction }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : lg.reorderError);
      }
      const order = Array.isArray(data.order) ? (data.order as string[]) : [];
      setPosts((cur) => {
        const byId = new Map(cur.map((p) => [p.id, p]));
        const orderedPins = order.map((id) => byId.get(id)).filter((p): p is LoungePostSummary => Boolean(p));
        const missingPins = cur.filter((p) => p.pinned && !order.includes(p.id));
        const rest = cur.filter((p) => !p.pinned);
        return [...orderedPins, ...missingPins, ...rest];
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : lg.reorderError);
    } finally {
      setPinBusy(null);
    }
  }

  return (
    <section className="panel overflow-hidden" data-testid="lounge-board">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-100 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <h2 className="text-[15px] font-extrabold text-slate-900">{lg.feedTitle}</h2>
          <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-slate-500">
            {formatMessage(lg.feedTotal, { total })}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BoardViewSwitch testIdPrefix="lounge" />
          <span className="text-[11px] text-slate-400">
            {formatMessage(lg.feedMeta, { pinned: pinnedPosts.length, size: pageSize, page, totalPages })}
          </span>
        </div>
      </div>

      {error ? (
        <div className="border-b border-red-100 bg-red-50 px-4 py-2 text-[12px] font-semibold text-red-600">
          {error}
        </div>
      ) : null}

      {posts.length === 0 ? (
        <div className="p-10 text-center">
          <p className="text-[15px] font-bold text-slate-900">
            {q ? lg.emptySearch : category ? lg.emptyCategory : lg.emptyAll}
          </p>
          <p className="mt-1 text-[12.5px] text-slate-500">
            {q ? lg.emptySearchHint : lg.emptyAllHint}
          </p>
          {viewer.memberId && (
            <Link href={`/lounge/new${category ? `?category=${category}` : ""}`} className="btn-primary mt-4">
              {lg.firstPost}
            </Link>
          )}
        </div>
      ) : viewMode === "list" ? (
        <>
          {/* 데스크톱 — 네이버 카페형 게시판 표 */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[780px] text-left text-[12.5px]">
              <thead className="bg-sky-50/70 text-[11px] text-slate-500">
                <tr className="border-b border-sky-100">
                  <th className="w-16 px-3 py-2 text-center font-bold">{lg.colNo}</th>
                  <th className="w-24 px-2 py-2 text-center font-bold">{lg.colCategory}</th>
                  <th className="px-3 py-2 font-bold">{lg.colTitle}</th>
                  <th className="w-40 px-3 py-2 font-bold">{lg.colAuthor}</th>
                  <th className="w-14 px-2 py-2 text-center font-bold">{lg.colViews}</th>
                  <th className="w-14 px-2 py-2 text-center font-bold">{lg.colLikes}</th>
                  <th className="w-24 px-3 py-2 text-center font-bold">{lg.colDate}</th>
                </tr>
              </thead>
              <tbody>
                {pinnedPosts.map((post, pinIndex) => {
                  const meta = loungeCategoryMeta(post.category);
                  const isNotice = post.category === "notice";
                  return (
                    <tr
                      key={post.id}
                      data-testid={`lounge-row-${post.id}`}
                      data-pinned="true"
                      className="border-b border-sky-100 bg-gradient-to-r from-red-50/60 via-amber-50/30 to-white transition-colors hover:from-red-50/80"
                    >
                      <td className="px-2 py-2.5 text-center align-top">
                        <span
                          data-testid={`lounge-notice-badge-${post.id}`}
                          className="inline-flex items-center rounded-md bg-red-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white"
                        >
                          {lg.noticeTag}
                        </span>
                        {canReorderPins ? (
                          <div className="mt-1 flex items-center justify-center gap-1">
                            <button
                              type="button"
                              data-testid={`lounge-pin-up-${post.id}`}
                              aria-label={formatMessage(lg.noticeUpAria, { title: post.title })}
                              disabled={pinIndex === 0 || pinBusy != null}
                              onClick={() => void movePinned(post, "up")}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-amber-300 bg-white text-[10px] font-extrabold text-amber-700 hover:bg-amber-50 disabled:opacity-30"
                            >
                              {pinBusy === `${post.id}-up` ? "…" : "▲"}
                            </button>
                            <button
                              type="button"
                              data-testid={`lounge-pin-down-${post.id}`}
                              aria-label={formatMessage(lg.noticeDownAria, { title: post.title })}
                              disabled={pinIndex === pinnedPosts.length - 1 || pinBusy != null}
                              onClick={() => void movePinned(post, "down")}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-amber-300 bg-white text-[10px] font-extrabold text-amber-700 hover:bg-amber-50 disabled:opacity-30"
                            >
                              {pinBusy === `${post.id}-down` ? "…" : "▼"}
                            </button>
                          </div>
                        ) : null}
                      </td>
                      <td className="px-2 py-2.5 text-center align-top">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${
                            isNotice ? "border-red-200 bg-red-50 text-red-600" : loungeBadgeClass(post.category)
                          }`}
                        >
                          {meta.icon} {catLabel(meta)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <Link
                          href={`/lounge/${post.id}`}
                          data-testid={`lounge-title-${post.id}`}
                          className="block max-w-full truncate text-[13.5px] font-extrabold text-slate-900 hover:text-red-600 hover:underline"
                        >
                          <span className="mr-1 text-red-600">{lg.noticeTag}</span>
                          {post.title}
                          <TitleExtras post={post} />
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <AuthorCell post={post} />
                      </td>
                      <td className="px-2 py-2.5 text-center align-top text-[11.5px] tabular-nums text-slate-500">
                        {post.view_count}
                      </td>
                      <td className="px-2 py-2.5 text-center align-top text-[11.5px] tabular-nums text-slate-500">
                        {post.likeCount}
                      </td>
                      <td className="px-3 py-2.5 text-center align-top text-[11px] tabular-nums text-slate-400">
                        {formatDateOnly(post.created_at)}
                      </td>
                    </tr>
                  );
                })}

                {regularPosts.map((post) => {
                  const meta = loungeCategoryMeta(post.category);
                  return (
                    <tr
                      key={post.id}
                      data-testid={`lounge-row-${post.id}`}
                      data-pinned="false"
                      className="border-b border-sky-50 transition-colors hover:bg-sky-50/40"
                    >
                      <td className="px-3 py-2.5 text-center text-[11.5px] tabular-nums text-slate-400">
                        {post.number > 0 ? post.number : "-"}
                      </td>
                      <td className="px-2 py-2.5 text-center">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${loungeBadgeClass(post.category)}`}
                        >
                          {meta.icon} {catLabel(meta)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <Link
                          href={`/lounge/${post.id}`}
                          data-testid={`lounge-title-${post.id}`}
                          className="block max-w-full truncate text-left text-[13px] font-bold text-slate-900 hover:text-blue-700 hover:underline"
                        >
                          {post.title}
                          <TitleExtras post={post} />
                        </Link>
                      </td>
                      <td className="px-3 py-2.5">
                        <AuthorCell post={post} />
                      </td>
                      <td className="px-2 py-2.5 text-center text-[11.5px] tabular-nums text-slate-500">
                        {post.view_count}
                      </td>
                      <td className="px-2 py-2.5 text-center text-[11.5px] tabular-nums text-slate-500">
                        {post.likeCount}
                      </td>
                      <td className="px-3 py-2.5 text-center text-[11px] tabular-nums text-slate-400">
                        {formatDateOnly(post.created_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 모바일 — 카페형 목록 */}
          <ul className="divide-y divide-sky-50 sm:hidden">
            {pinnedPosts.map((post, pinIndex) => {
              const meta = loungeCategoryMeta(post.category);
              const isNotice = post.category === "notice";
              return (
                <li
                  key={post.id}
                  data-testid={`lounge-mrow-${post.id}`}
                  data-pinned="true"
                  className="bg-gradient-to-r from-red-50/60 via-amber-50/30 to-white px-3.5 py-3"
                >
                  <div className="flex items-start gap-2">
                    <div className="shrink-0">
                      <span
                        data-testid={`lounge-notice-mbadge-${post.id}`}
                        className="inline-flex items-center rounded-md bg-red-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white"
                      >
                        {lg.noticeTag}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/lounge/${post.id}`}
                        data-testid={`lounge-mtitle-${post.id}`}
                        className="block text-[13.5px] font-extrabold leading-snug text-slate-900 hover:text-red-600"
                      >
                        {post.title}
                        <TitleExtras post={post} />
                      </Link>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                        <span className={`inline-block rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${isNotice ? "border-red-200 bg-red-50 text-red-600" : loungeBadgeClass(post.category)}`}>
                          {meta.icon} {catLabel(meta)}
                        </span>
                        {post.author.id ? (
                          <MemberNameButton
                            memberId={post.author.id}
                            name={post.author.name}
                            avatarUrl={post.author.avatarUrl ?? null}
                            avatarSize={18}
                            className="text-[11.5px] font-bold text-slate-700"
                          />
                        ) : (
                          <span className="font-bold text-slate-700">{post.author.name}</span>
                        )}
                        {post.author.crewName ? <span>· {post.author.crewName}</span> : null}
                        <span>· 조회 {post.view_count}</span>
                        <span>· 추천 {post.likeCount}</span>
                        <span>· {formatDateOnly(post.created_at)}</span>
                      </span>
                    </div>
                    {canReorderPins ? (
                      <div className="flex shrink-0 flex-col gap-1">
                        <button
                          type="button"
                          data-testid={`lounge-mpin-up-${post.id}`}
                          aria-label={formatMessage(lg.noticeUpAria, { title: post.title })}
                          disabled={pinIndex === 0 || pinBusy != null}
                          onClick={() => void movePinned(post, "up")}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-amber-300 bg-white text-[10px] font-extrabold text-amber-700 disabled:opacity-30"
                        >
                          ▲
                        </button>
                        <button
                          type="button"
                          data-testid={`lounge-mpin-down-${post.id}`}
                          aria-label={formatMessage(lg.noticeDownAria, { title: post.title })}
                          disabled={pinIndex === pinnedPosts.length - 1 || pinBusy != null}
                          onClick={() => void movePinned(post, "down")}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-amber-300 bg-white text-[10px] font-extrabold text-amber-700 disabled:opacity-30"
                        >
                          ▼
                        </button>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}

            {regularPosts.map((post) => {
              const meta = loungeCategoryMeta(post.category);
              return (
                <li key={post.id} data-testid={`lounge-mrow-${post.id}`} data-pinned="false" className="px-3.5 py-3">
                  <Link
                    href={`/lounge/${post.id}`}
                    data-testid={`lounge-mtitle-${post.id}`}
                    className="block w-full text-left"
                    aria-label={formatMessage(lg.detailAria, { title: post.title })}
                  >
                    <span className="flex items-center gap-1.5">
                      <span className={`inline-block rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${loungeBadgeClass(post.category)}`}>
                        {meta.icon} {catLabel(meta)}
                      </span>
                      <span className="text-[10.5px] tabular-nums text-slate-400">
                        No. {post.number > 0 ? post.number : "-"}
                      </span>
                    </span>
                    <span className="mt-1 block text-[13.5px] font-extrabold leading-snug text-slate-900">
                      {post.title}
                      <TitleExtras post={post} />
                    </span>
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                    {post.author.id ? (
                      <MemberNameButton
                        memberId={post.author.id}
                        name={post.author.name}
                        avatarUrl={post.author.avatarUrl ?? null}
                        avatarSize={18}
                        className="text-[11px] font-bold text-slate-700"
                      />
                    ) : (
                      <span className="font-bold text-slate-700">{post.author.name}</span>
                    )}
                    {post.author.crewName ? <span>· {post.author.crewName}</span> : null}
                    <span>· 조회 {post.view_count}</span>
                    <span>· 추천 {post.likeCount}</span>
                    <span>· {formatDateOnly(post.created_at)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <>
          <LoungeCardFeed
            posts={posts}
            pinnedPosts={pinnedPosts}
            canReorderPins={canReorderPins}
            pinBusy={pinBusy}
            onMovePinned={movePinned}
          />
        </>
      )}

      {posts.length > 0 && totalPages > 1 ? (
        <nav className="flex flex-wrap items-center justify-center gap-1.5 border-t border-sky-100 px-4 py-4" aria-label={lg.paginationAria}>
          {page > 1 ? (
            <Link
              href={pageHref(category, q, page - 1)}
              data-testid="page-prev"
              className="rounded-lg border border-sky-100 bg-white px-2.5 py-1.5 text-[12px] font-bold text-slate-600 hover:border-sky-300 hover:text-blue-700"
            >
              {lg.prev}
            </Link>
          ) : (
            <span className="rounded-lg border border-sky-50 bg-slate-50 px-2.5 py-1.5 text-[12px] font-bold text-slate-300">{lg.prev}</span>
          )}
          {pageNumbers(page, totalPages).map((n, i) =>
            n === "..." ? (
              <span key={`gap-${i}`} className="px-1 text-[12px] text-slate-400">
                …
              </span>
            ) : (
              <Link
                key={n}
                href={pageHref(category, q, n)}
                data-testid={`page-link-${n}`}
                aria-current={n === page ? "page" : undefined}
                className={`min-w-[32px] rounded-lg border px-2.5 py-1.5 text-center text-[12px] font-bold ${
                  n === page
                    ? "border-blue-500 bg-blue-600 text-white"
                    : "border-sky-100 bg-white text-slate-600 hover:border-sky-300 hover:text-blue-700"
                }`}
              >
                {n}
              </Link>
            ),
          )}
          {page < totalPages ? (
            <Link
              href={pageHref(category, q, page + 1)}
              data-testid="page-next"
              className="rounded-lg border border-sky-100 bg-white px-2.5 py-1.5 text-[12px] font-bold text-slate-600 hover:border-sky-300 hover:text-blue-700"
            >
              {lg.next}
            </Link>
          ) : (
            <span className="rounded-lg border border-sky-50 bg-slate-50 px-2.5 py-1.5 text-[12px] font-bold text-slate-300">{lg.next}</span>
          )}
        </nav>
      ) : null}
    </section>
  );
}
