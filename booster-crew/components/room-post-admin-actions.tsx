"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";

/**
 * 크루방 게시글 ⋯ 메뉴
 * · 크루장·운영진: 상단 고정/해제 · 공지 전환/해제 · 삭제
 * · 크루원 누구나: 다른 회원의 글에서 조용한 차단하기 (상대방에게 알림 없음)
 */
export function RoomPostAdminActions({
  postId,
  pinned,
  category,
  scheduledAt = null,
  scheduledPending = false,
  testIdPrefix = "room-manage",
  canManage = true,
  postAuthorId = null,
  viewerId = null,
  onBlocked,
  onPublished,
}: {
  postId: string;
  pinned: boolean;
  category: string;
  /** 예약 발행 시각(있으면 예약 중 글) */
  scheduledAt?: string | null;
  /** 아직 공개 전인 예약 대기 글 — 운영진에게만 `🚀 지금 발행` 메뉴를 보여 준다 */
  scheduledPending?: boolean;
  testIdPrefix?: string;
  canManage?: boolean;
  postAuthorId?: string | null;
  viewerId?: string | null;
  /** 차단 성공 시 즉시 해당 회원의 글을 목록에서 숨기는 콜백(낙관적 UI) */
  onBlocked?: (authorId: string) => void;
  /** 지금 발행 성공 시 목록에서 예약 배지를 즉시 걷어내는 콜백(낙관적 UI) */
  onPublished?: (postId: string) => void;
}) {
  const router = useRouter();
  const { m } = useI18n();
  const rpa = m.roomPostAdmin;
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [busy, setBusy] = useState<"pin" | "notice" | "delete" | "block" | "publish" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 삭제 성공 시 서버 새로고침을 기다리지 않고 목록에서 즉시 숨긴다
  const [deleted, setDeleted] = useState(false);
  // 지금 발행 성공 시 즉시 예약 배지·예약 메뉴를 걷어낸다
  const [published, setPublished] = useState(false);
  // 서버 refresh가 끝나기 전에도 버튼 라벨이 즉시 바뀌도록 낙관적 로컬 값을 우선 사용한다.
  const [localPinned, setLocalPinned] = useState<boolean | null>(null);
  const [localCategory, setLocalCategory] = useState<string | null>(null);
  const isPinned = localPinned ?? pinned;
  const isNotice = (localCategory ?? category) === "notice";
  const showPublishNow = Boolean(canManage && scheduledPending && scheduledAt && !published);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const openedAtRef = useRef(0);

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent | MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const onViewport = () => {
      // 메뉴를 연 직후의 스크롤(버튼 자동 스크롤 등)로 바로 닫히지 않게 잠시 무시
      if (Date.now() - openedAtRef.current < 500) return;
      close();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onViewport, true);
    window.addEventListener("resize", onViewport);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onViewport, true);
      window.removeEventListener("resize", onViewport);
    };
  }, [open, close]);

  // 에러 토스트 자동 숨김
  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(() => setError(null), 3200);
    return () => window.clearTimeout(t);
  }, [error]);

  function toggleMenu(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (open) {
      setOpen(false);
      return;
    }
    const rect = btnRef.current?.getBoundingClientRect();
    if (rect) {
      const MENU_W = 176;
      const MENU_H = 48 + (canManage ? 108 + (showPublishNow ? 36 : 0) : 0) + (canBlock ? 36 : 0);
      const left = Math.min(Math.max(8, rect.right - MENU_W), window.innerWidth - MENU_W - 8);
      const top =
        rect.bottom + 6 + MENU_H > window.innerHeight ? Math.max(8, rect.top - MENU_H - 6) : rect.bottom + 6;
      setPos({ top, left });
      openedAtRef.current = Date.now();
    }
    setOpen(true);
  }

  async function request(url: string, method: string, body?: Record<string, unknown>) {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || data.ok !== true) {
      throw new Error(typeof data.error === "string" ? data.error : rpa.errRequest);
    }
    return data;
  }

  async function togglePin() {
    if (busy) return;
    const prev = localPinned;
    const next = !isPinned;
    setLocalPinned(next); // 즉시 반영
    setOpen(false);
    setBusy("pin");
    setError(null);
    try {
      await request(`/api/room/posts/${postId}`, "PATCH", { pinned: next });
      router.refresh();
    } catch (err) {
      setLocalPinned(prev);
      setError(err instanceof Error ? err.message : rpa.errPin);
    } finally {
      setBusy(null);
    }
  }

  async function toggleNotice() {
    if (busy) return;
    const prev = localCategory;
    const nextCategory = isNotice ? "training" : "notice";
    setLocalCategory(nextCategory); // 즉시 반영
    setOpen(false);
    setBusy("notice");
    setError(null);
    try {
      await request(`/api/room/posts/${postId}`, "PATCH", { category: nextCategory });
      router.refresh();
    } catch (err) {
      setLocalCategory(prev);
      setError(err instanceof Error ? err.message : rpa.errNotice);
    } finally {
      setBusy(null);
    }
  }

  const canBlock = Boolean(postAuthorId && viewerId && postAuthorId !== viewerId);
  const canOpenMenu = canManage || canBlock;

  async function blockAuthor() {
    if (busy || !postAuthorId) return;
    setOpen(false);
    if (
      !window.confirm(
        rpa.confirmBlock,
      )
    ) {
      return;
    }
    setBusy("block");
    setError(null);
    try {
      await request(`/api/members/${postAuthorId}/block`, "POST", { blocked: true });
      onBlocked?.(postAuthorId);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : rpa.errBlock);
      setBusy(null);
    }
  }

  async function deletePost() {
    if (busy) return;
    setOpen(false);
    if (!window.confirm(rpa.confirmDelete)) return;
    setBusy("delete");
    setError(null);
    try {
      await request(`/api/room/posts/${postId}`, "DELETE");
      setDeleted(true); // 즉시 목록에서 숨김
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : rpa.errDelete);
      setBusy(null);
    }
  }

  /** ⏰ 예약 대기 글을 지금 바로 공개 — scheduledAt 빈 값 = 예약 해제(즉시 발행) */
  async function publishNow() {
    if (busy) return;
    setOpen(false);
    setBusy("publish");
    setError(null);
    try {
      await request(`/api/room/posts/${postId}`, "PATCH", { scheduledAt: "" });
      setPublished(true);
      onPublished?.(postId);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : rpa.errPublish);
    } finally {
      setBusy(null);
    }
  }

  if (deleted) return null;
  if (!canOpenMenu) return null;

  return (
    <span
      className="relative inline-flex shrink-0"
      onClick={(e) => e.stopPropagation()}
      data-testid={`${testIdPrefix}-wrap-${postId}`}
    >
      <button
        ref={btnRef}
        type="button"
        data-testid={`${testIdPrefix}-menu-${postId}`}
        aria-label={rpa.menuAria}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy === "delete"}
        onClick={toggleMenu}
        className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border text-[15px] leading-none font-extrabold transition-colors ${
          open
            ? "border-blue-300 bg-blue-50 text-blue-700"
            : "border-transparent text-slate-400 hover:border-sky-200 hover:bg-sky-50 hover:text-slate-700"
        } disabled:opacity-40`}
      >
        {busy ? "…" : "⋯"}
      </button>

      {open && pos ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label={rpa.menuLabel}
          data-testid={`${testIdPrefix}-dropdown-${postId}`}
          style={{ top: pos.top, left: pos.left }}
          className="fixed z-[80] w-[176px] overflow-hidden rounded-xl border border-sky-100 bg-white p-1 shadow-[0_18px_38px_-16px_rgba(15,23,42,0.35)]"
        >
          {canManage ? (
            <>
              {showPublishNow && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid={`${testIdPrefix}-publish-${postId}`}
                  disabled={busy != null}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void publishNow();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-extrabold text-blue-700 transition-colors hover:bg-blue-50 disabled:opacity-40"
                >
                  {rpa.publishNow}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                data-testid={`${testIdPrefix}-pin-${postId}`}
                disabled={busy != null}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  void togglePin();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-extrabold text-slate-700 transition-colors hover:bg-amber-50 hover:text-amber-800 disabled:opacity-40"
              >
                📌 {isPinned ? rpa.unpin : rpa.pin}
              </button>
              <button
                type="button"
                role="menuitem"
                data-testid={`${testIdPrefix}-notice-${postId}`}
                disabled={busy != null}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  void toggleNotice();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-extrabold text-slate-700 transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-40"
              >
                📢 {isNotice ? rpa.noticeOff : rpa.noticeOn}
              </button>
              <div className="my-1 h-px bg-sky-50" />
            </>
          ) : null}
          {canBlock ? (
            <button
              type="button"
              role="menuitem"
              data-testid={`${testIdPrefix}-block-${postId}`}
              disabled={busy != null}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void blockAuthor();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-extrabold text-slate-600 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
            >
              {rpa.block}
            </button>
          ) : null}
          {canManage ? (
          <button
            type="button"
            role="menuitem"
            data-testid={`${testIdPrefix}-delete-${postId}`}
            disabled={busy != null}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void deletePost();
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-extrabold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-40"
          >
            {rpa.delete}
          </button>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <span
          role="alert"
          data-testid={`${testIdPrefix}-error-${postId}`}
          className="fixed bottom-5 left-1/2 z-[90] -translate-x-1/2 rounded-xl bg-rose-600 px-4 py-2 text-[12px] font-bold text-white shadow-lg"
        >
          {error}
        </span>
      ) : null}
    </span>
  );
}
