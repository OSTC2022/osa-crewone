"use client";

import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { SHARE_COPY_FAIL_TOAST, SHARE_COPY_TOAST } from "@/lib/share-links";

/** 모바일(Web Share API 지원 기기) 여부 — 서버 렌더 false / 클라이언트에서 navigator.share 확인 */
const subscribeNoop = () => () => {};
function getCanNativeShare(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function";
}
function getCanNativeShareServer(): boolean {
  return false;
}

/** 클립보드 복사 — navigator.clipboard 실패 시 textarea + execCommand 폴백(구형·삼성 인터넷) */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 폴백으로 시도 */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.left = "0";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/**
 * 카톡 공지용 직링크 공용 버튼 — 훈련표 · 크루 캘린더 · 대회 일정 · 투표 · 게시판 5곳에서 재사용.
 *
 *  · 누르면 정확한 공유 URL(https://crewone.co.kr/...)을 클립보드에 복사하고
 *    "링크 복사했어요! 카톡에 바로 붙여 넣으세요" 토스트를 띄운다.
 *  · 클립보드가 막히면 Web Share(공유 시트) → 그래도 안 되면 주소와 함께 수동 복사 안내를 띄운다.
 *  · nativeShare 면 공유 시트 버튼(📤)도 함께 — navigator.share 를 지원하는 모바일 기기에서만 보인다.
 *  · beforeUrl 이 있으면 누른 시점에 URL 을 먼저 준비한다(예: 캘린더 공유 토큰이 없을 때 발급).
 */
export function ShareLinkButton({
  url,
  beforeUrl,
  label = "🔗 링크 복사",
  ariaLabel,
  copiedLabel,
  busyLabel = "준비 중…",
  testId,
  title = "카톡 공지용 링크 복사 — 붙여넣기만 하면 바로 열려요",
  toastText = SHARE_COPY_TOAST,
  className = "inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 text-[12px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-100 disabled:opacity-50",
  nativeShare = false,
  nativeLabel = "📤 공유 시트",
  nativeAriaLabel,
  nativeFirst = false,
  nativeTestId,
  nativeClassName = className,
  shareTitle,
  shareText = "눌러서 바로 참여하기",
  disabled = false,
  toastTestId,
}: {
  url: string;
  beforeUrl?: () => Promise<string | null> | string | null;
  /** 버튼 내용 — 글자 대신 아이콘을 넣을 수 있다 */
  label?: ReactNode;
  /** 아이콘 전용 링크 버튼의 스크린리더 이름(aria-label) */
  ariaLabel?: string;
  /** 복사 성공 뒤 1.6초 동안 보여 줄 내용(예: 체크 아이콘) — 없으면 label 그대로 */
  copiedLabel?: ReactNode;
  /** 복사 준비 중일 때 버튼 안에 보여 줄 내용 */
  busyLabel?: ReactNode;
  testId?: string;
  title?: string;
  toastText?: string;
  className?: string;
  nativeShare?: boolean;
  nativeLabel?: ReactNode;
  /** 아이콘 전용 공유 시트 버튼의 스크린리더 이름(aria-label) */
  nativeAriaLabel?: string;
  /** true 면 공유 시트 버튼을 링크 복사 버튼 앞(왼쪽)에 그린다 */
  nativeFirst?: boolean;
  nativeTestId?: string;
  nativeClassName?: string;
  shareTitle?: string;
  shareText?: string;
  disabled?: boolean;
  toastTestId?: string;
}) {
  const canNativeShare = useSyncExternalStore(subscribeNoop, getCanNativeShare, getCanNativeShareServer);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  /** 복사 성공 — copiedLabel 이 있으면 잠깐 체크 아이콘으로 바꿔 보여 준다 */
  function markCopied() {
    if (!copiedLabel) return;
    setCopied(true);
    if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = window.setTimeout(() => {
      copiedTimerRef.current = null;
      setCopied(false);
    }, 1600);
  }

  function showToast(text: string, tone: "ok" | "err" = "ok") {
    setToast({ tone, text });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 2800);
  }

  async function resolveUrl(): Promise<string | null> {
    if (!beforeUrl) return url;
    try {
      return await beforeUrl();
    } catch {
      return null;
    }
  }

  async function openNativeShare(target: string, fallbackToast: string) {
    try {
      await navigator.share({
        title: shareTitle ?? "크루원",
        text: shareText,
        url: target,
      });
      showToast("공유 시트를 열었어요");
    } catch {
      // 공유 시트를 닫은 경우 등 — 클립보드 성공·실패와 무관하게 조용히 넘긴다
      if (fallbackToast) showToast(fallbackToast, "err");
    }
  }

  async function handleCopy() {
    if (busy || disabled) return;
    setBusy(true);
    try {
      const target = await resolveUrl();
      if (!target) {
        showToast("링크를 만들지 못했어요. 잠시 후 다시 시도해 주세요.", "err");
        return;
      }
      const copiedOk = await copyTextToClipboard(target);
      if (copiedOk) {
        markCopied();
        showToast(toastText);
        return;
      }
      // 클립보드가 막힌 기기 — Web Share 시트로 대신 보내고, 그것도 안 되면 주소를 보여 준다
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        try {
          await navigator.share({ title: shareTitle ?? "크루원", text: shareText, url: target });
          showToast("공유 시트를 열었어요");
          return;
        } catch {
          /* 공유 시트 닫힘 → 아래 수동 복사 안내 */
        }
      }
      showToast(`${SHARE_COPY_FAIL_TOAST} · ${target}`, "err");
    } finally {
      setBusy(false);
    }
  }

  async function handleNativeShare() {
    if (busy || disabled) return;
    setBusy(true);
    try {
      const target = await resolveUrl();
      if (!target) {
        showToast("링크를 만들지 못했어요. 잠시 후 다시 시도해 주세요.", "err");
        return;
      }
      await openNativeShare(target, "");
    } finally {
      setBusy(false);
    }
  }

  const copyButton = (
    <button
      type="button"
      data-testid={testId}
      data-share-url={url}
      data-copied={copied ? "true" : undefined}
      disabled={disabled || busy}
      aria-label={ariaLabel}
      title={title}
      onClick={() => void handleCopy()}
      className={className}
    >
      {busy ? busyLabel : copied && copiedLabel ? copiedLabel : label}
    </button>
  );
  const nativeButton = nativeShare && canNativeShare ? (
    <button
      type="button"
      data-testid={nativeTestId ?? (testId ? `${testId}-native` : undefined)}
      disabled={disabled || busy}
      aria-label={nativeAriaLabel}
      title="공유 시트로 보내기"
      onClick={() => void handleNativeShare()}
      className={nativeClassName}
    >
      {nativeLabel}
    </button>
  ) : null;

  return (
    <>
      {nativeFirst ? nativeButton : null}
      {copyButton}
      {nativeFirst ? null : nativeButton}
      {toast ? (
        <div
          className="pointer-events-none fixed inset-x-0 top-20 z-[70] flex justify-center px-4"
          role="status"
          aria-live="polite"
        >
          <div
            data-testid={toastTestId ?? (testId ? `${testId}-toast` : "share-link-toast")}
            data-toast-tone={toast.tone}
            className={
              toast.tone === "ok"
                ? "toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-emerald-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold break-keep text-balance text-emerald-700 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
                : "toast-pop max-w-[min(92vw,460px)] rounded-2xl border border-rose-200 bg-white/95 px-4 py-2.5 text-center text-[12px] font-extrabold break-keep text-rose-600 [overflow-wrap:anywhere] shadow-[0_12px_32px_-10px_rgba(244,63,94,0.4),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
            }
          >
            {toast.text}
          </div>
        </div>
      ) : null}
    </>
  );
}
