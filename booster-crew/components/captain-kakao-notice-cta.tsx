"use client";

import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { copyTextToClipboard } from "@/components/share-link-button";
import { captainNoticeText } from "@/lib/captain-kakao-notice";
import { buildKakaoEntryMessage, type EntryLocale, type EntryRunInfo } from "@/lib/kakao-entry";
import { buildCalendarShareUrl, clientShareOrigin } from "@/lib/share-links";

/**
 * 크루원(CrewOne) — 크루장 '첫 3초 카톡 공지' CTA (크루방 첫 화면 상단 · 크루장·운영진 전용)
 *
 *  · 크루 캘린더 → 공개 공유 켜기 → 복사 로 헤매지 않고, 크루방에 들어오자마자 1탭으로 끝낸다.
 *      - OFF : [💬 이번 주 정기런 카톡 공지] 1버튼
 *              → 기존 공개 공유 API(POST /api/crew/calendar-share)로 공유를 켜고
 *              → lib/kakao-entry.ts 의 buildKakaoEntryMessage 로 카톡 공지 문구 + /cal/{token} 링크를 만들어 복사
 *              → 완료 토스트(두 줄, 줄바꿈 유지)
 *      - ON  : 가벼운 [💬 카톡 공지 복사] 한 줄 — 이미 받은 토큰을 재사용해 네트워크 없이 복사만 한다
 *  · 일반 크루원(비관리자)에게는 서버(room/page.tsx)가 이 컴포넌트를 아예 렌더하지 않는다.
 *  · 클립보드가 막히면 Web Share(공유 시트) → 그래도 안 되면 링크와 함께 수동 복사 안내.
 *  · 문구는 lib/captain-kakao-notice.ts 의 CAPTAIN_NOTICE_TEXT(ko/en) — 추후 i18n 사전으로 정렬한다.
 */
export function CaptainKakaoNoticeCta({
  crewId,
  crewName,
  initialShareEnabled,
  initialToken = null,
  run,
  regularRunInfo = null,
}: {
  crewId: string;
  crewName: string;
  /** 서버에서 확인한 공개 캘린더 공유 상태 */
  initialShareEnabled: boolean;
  /** 이미 발급된 공유 토큰(있으면 ON 상태 복사에 그대로 재사용) */
  initialToken?: string | null;
  /** 다음 정기런·일정 1건 (없으면 크루 정기런 안내만) */
  run: EntryRunInfo | null;
  /** 다음 정기런이 없을 때 쓰는 크루 정기런 안내 */
  regularRunInfo?: string | null;
}) {
  const { locale: contextLocale } = useI18n();
  const locale: EntryLocale = contextLocale === "en" ? "en" : "ko";
  const t = captainNoticeText(locale);
  const [shareOn, setShareOn] = useState(initialShareEnabled);
  const [token, setToken] = useState<string | null>(initialShareEnabled ? initialToken : null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  function showToast(text: string, tone: "ok" | "err" = "ok") {
    setToast({ tone, text });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 3200);
  }

  async function handleTap() {
    if (busy) return;
    setBusy(true);
    try {
      const wasOn = shareOn && Boolean(token);
      let activeToken = token;
      if (!activeToken) {
        try {
          const res = await fetch("/api/crew/calendar-share", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ crewId }),
          });
          const data = (await res.json().catch(() => null)) as
            | { ok?: boolean; share?: { token?: string } }
            | null;
          if (!res.ok || !data || data.ok !== true || typeof data.share?.token !== "string") {
            showToast(t.shareFailed, "err");
            return;
          }
          activeToken = data.share.token;
          setToken(activeToken);
          setShareOn(true);
        } catch {
          showToast(t.shareFailed, "err");
          return;
        }
      }

      const url = buildCalendarShareUrl(clientShareOrigin(), {
        token: activeToken,
        crewId,
        date: run?.dateKey ?? null,
      });
      const message = buildKakaoEntryMessage({
        ...(run ?? {}),
        crewName,
        url,
        locale,
        regularRunInfo,
      });
      const doneText = wasOn ? t.copied : t.enabledAndCopied;

      const copied = await copyTextToClipboard(message);
      if (copied) {
        showToast(doneText);
        return;
      }
      // 클립보드가 막힌 기기 — Web Share 시트로 문구를 통째로 보낸다
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        try {
          await navigator.share({ title: crewName, text: message });
          showToast(doneText);
          return;
        } catch {
          /* 공유 시트 닫힘 → 아래 수동 복사 안내 */
        }
      }
      showToast(`${t.copyFailed} · ${url}`, "err");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {shareOn ? (
        <div
          data-testid="captain-kakao-notice-cta"
          data-state="on"
          className="flex items-center justify-between gap-2 rounded-2xl border border-blue-100 bg-blue-50/70 px-3 py-2"
        >
          <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] font-extrabold text-blue-700">
            <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
            <span className="truncate">{t.onLabel}</span>
          </span>
          <button
            type="button"
            data-testid="captain-kakao-notice-copy"
            disabled={busy}
            aria-label={t.copyBtn}
            onClick={() => void handleTap()}
            className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-xl border border-blue-200 bg-white px-2.5 text-[11.5px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
          >
            {busy ? "…" : t.copyBtn}
          </button>
        </div>
      ) : (
        <section
          data-testid="captain-kakao-notice-cta"
          data-state="off"
          aria-label={t.title}
          className="panel relative overflow-hidden border-blue-200/80 p-3.5"
        >
          <div
            className="pointer-events-none absolute -right-12 -top-14 h-36 w-36 rounded-full bg-sky-200/50 blur-2xl"
            aria-hidden="true"
          />
          <div className="relative">
            <span className="inline-flex items-center rounded-full border border-blue-200/80 bg-blue-50 px-2 py-0.5 text-[10.5px] font-extrabold text-blue-700">
              {t.badge}
            </span>
            <p className="mt-1.5 text-[14px] leading-snug font-extrabold tracking-tight text-slate-900">
              {t.title}
            </p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">{t.subtitle}</p>
            <button
              type="button"
              data-testid="captain-kakao-notice-button"
              disabled={busy}
              onClick={() => void handleTap()}
              className="btn-primary mt-2.5 !h-10 w-full !rounded-xl !px-3 !text-[13px] whitespace-nowrap"
            >
              {busy ? "…" : t.buttonOff}
            </button>
          </div>
        </section>
      )}
      {toast ? (
        <div
          className="pointer-events-none fixed inset-x-0 top-20 z-[70] flex justify-center px-4"
          role="status"
          aria-live="polite"
        >
          <div
            data-testid="captain-kakao-notice-toast"
            data-toast-tone={toast.tone}
            className={
              toast.tone === "ok"
                ? "toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-blue-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold break-keep whitespace-pre-line text-balance text-blue-700 shadow-[0_12px_32px_-10px_rgba(37,99,235,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
                : "toast-pop max-w-[min(92vw,460px)] rounded-2xl border border-rose-200 bg-white/95 px-4 py-2.5 text-center text-[12px] font-extrabold break-keep whitespace-pre-line text-rose-600 [overflow-wrap:anywhere] shadow-[0_12px_32px_-10px_rgba(244,63,94,0.4),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
            }
          >
            {toast.text}
          </div>
        </div>
      ) : null}
    </>
  );
}
