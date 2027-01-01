"use client";

import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { copyTextToClipboard } from "@/components/share-link-button";
import { getMessages } from "@/lib/i18n/messages";
import {
  buildMessengerShareUrl,
  getPrimaryMessenger,
  type CountryCode,
  type ShareMessengerId,
} from "@/lib/i18n/countries";
import {
  buildKakaoEntryMessage,
  type EntryLocale,
  type EntryRunInfo,
} from "@/lib/kakao-entry";
import { buildCalendarShareUrl, clientShareOrigin } from "@/lib/share-links";

/**
 * 크루 공개 캘린더 공유 토큰을 준비해 카톡 1탭 링크(/cal/{token})를 돌려준다.
 *  · 크루방 캘린더의 [링크 복사] 와 같은 API(POST /api/crew/calendar-share)를 쓴다 — 승인 크루원 누구나 발급 가능
 *  · 한 번 받은 토큰은 기억해 두고 재사용한다(크루별 1개 토큰)
 *  · 실패하면 null — 버튼이 "링크를 만들지 못했어요" 토스트로 안내한다
 */
const calendarShareTokenCache = new Map<string, string>();

export async function resolvePublicCalendarShareUrl(
  crewId: string,
  opts?: { date?: string | null },
): Promise<string | null> {
  const id = String(crewId ?? "").trim();
  if (!id) return null;
  let token = calendarShareTokenCache.get(id) ?? null;
  if (!token) {
    try {
      const res = await fetch("/api/crew/calendar-share", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId: id }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; share?: { token?: string } }
        | null;
      if (!res.ok || !data || data.ok !== true || !data.share?.token) return null;
      token = data.share.token;
      calendarShareTokenCache.set(id, token);
    } catch {
      return null;
    }
  }
  return buildCalendarShareUrl(clientShareOrigin(), { token, crewId: id, date: opts?.date ?? null });
}

/**
 * 크루원(CrewOne) — 국가별 1:1 메신저 공유 버튼
 *
 *  · KR: [💬 카톡 공유] — 공유 문구를 클립보드에 복사해 카톡방에 붙여 넣는 기존 방식 그대로.
 *  · SG·MY: [💬 Share on WhatsApp] — 문구 복사 + wa.me 새 탭 열기(팝업 차단 시에도 복사 완료를 토스트로 안내).
 *  · PH: [💬 Share on Messenger] — 문구 복사 + Web Share API 지원 시 네이티브 공유 시트, 미지원 시 복사+붙여넣기 안내.
 *  · 국가별 주 메신저는 lib/i18n/countries.ts 의 COUNTRIES[code].messenger.primary 가 결정한다.
 *  · 크루장·운영진이 메신저방에 그대로 붙여 넣을 수 있는 '공유 문구 한 덩어리'를 만든다.
 *    (다음 정기런 일시 · 장소 · 거리/페이스 · 지금 N명 참석 중 · 1탭 링크 — 모두 실제 데이터)
 *  · 문구 조립은 lib/kakao-entry.ts 의 순수 함수 buildKakaoEntryMessage 가 맡는다.
 *  · beforeUrl 이 있으면 누른 시점에 공개 캘린더 토큰을 준비해 그 딥링크를 문구에 넣는다.
 *  · 버튼·토스트 문구는 lib/i18n/messages.ts 의 `kakaoEntry` 사전(useI18n)을 따른다.
 */
export function KakaoShareCopyButton({
  crewName,
  run,
  url,
  beforeUrl,
  locale,
  country,
  crewRegularInfo = null,
  testId,
  label,
  title,
  className = "inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2.5 text-[12px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-100 disabled:opacity-50",
  toastTestId,
}: {
  crewName: string;
  run: EntryRunInfo | null;
  /** 공개 캘린더 딥링크 (beforeUrl 이 없을 때 그대로 사용) */
  url: string;
  beforeUrl?: () => Promise<string | null> | string | null;
  /** 화면 언어 — 없으면 useI18n() 의 현재 locale 을 따른다 */
  locale?: EntryLocale;
  /** 공유 메신저를 고르는 국가 — 없으면 useI18n() 의 현재 국가(쿠키 crewone_country) */
  country?: CountryCode;
  crewRegularInfo?: string | null;
  testId?: string;
  label?: string;
  title?: string;
  className?: string;
  toastTestId?: string;
}) {
  const { locale: contextLocale, m, country: contextCountry } = useI18n();
  const activeLocale: EntryLocale = locale ?? (contextLocale === "en" ? "en" : "ko");
  const t = activeLocale === contextLocale ? m.kakaoEntry : getMessages(activeLocale).kakaoEntry;
  const activeMessenger: ShareMessengerId = getPrimaryMessenger(country ?? contextCountry);
  const shareLabel =
    activeMessenger === "whatsapp"
      ? t.shareOnWhatsapp
      : activeMessenger === "messenger"
        ? t.shareOnMessenger
        : t.kakaoShareLabel;
  const shareTitle =
    activeMessenger === "whatsapp"
      ? t.whatsappShareTitle
      : activeMessenger === "messenger"
        ? t.messengerShareTitle
        : t.kakaoShareTitle;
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

  async function handleCopy() {
    if (busy) return;
    setBusy(true);
    try {
      const target = await resolveUrl();
      if (!target) {
        showToast(t.linkFailed, "err");
        return;
      }
      const message = buildKakaoEntryMessage({
        ...(run ?? {}),
        crewName,
        url: target,
        locale: activeLocale,
        regularRunInfo: crewRegularInfo,
      });

      // ── KR · 카카오톡 — 기존 동작 100% 그대로 (문구 복사 + 토스트) ─────────────────
      if (activeMessenger === "kakao") {
        const copied = await copyTextToClipboard(message);
        if (copied) {
          showToast(t.kakaoShareCopied);
          return;
        }
        // 클립보드가 막힌 기기 — Web Share 시트로 문구를 통째로 보낸다
        if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
          try {
            await navigator.share({ title: crewName, text: message });
            return;
          } catch {
            /* 공유 시트 닫힘 → 아래 수동 복사 안내 */
          }
        }
        showToast(`${t.kakaoShareFailed} · ${target}`, "err");
        return;
      }

      // ── PH · Messenger — 문구 복사 + Web Share API 우선 (미지원 시 복사+붙여넣기 안내) ──
      if (activeMessenger === "messenger") {
        const copied = await copyTextToClipboard(message);
        if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
          try {
            await navigator.share({ title: crewName, text: message });
            showToast(t.messengerShareShared);
            return;
          } catch {
            /* 공유 시트 닫힘 — 복사는 이미 됐으면 붙여넣기 안내 */
          }
        }
        if (copied) {
          showToast(t.messengerShareCopied);
          return;
        }
        showToast(`${t.kakaoShareFailed} · ${target}`, "err");
        return;
      }

      // ── SG · MY · WhatsApp — 문구 복사 + wa.me 새 탭 (팝업 차단돼도 복사 완료 안내) ──────
      const copied = await copyTextToClipboard(message);
      if (!copied) {
        if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
          try {
            await navigator.share({ title: crewName, text: message });
            return;
          } catch {
            /* 공유 시트 닫힘 → 아래 수동 복사 안내 */
          }
        }
        showToast(`${t.kakaoShareFailed} · ${target}`, "err");
        return;
      }
      const shareUrl = buildMessengerShareUrl(activeMessenger, { url: target, text: message });
      let opened = false;
      if (shareUrl && typeof window !== "undefined") {
        try {
          const win = window.open(shareUrl, "_blank");
          if (win) {
            try {
              win.opener = null;
            } catch {
              /* opener 정리 실패는 무시 */
            }
            opened = true;
          }
        } catch {
          opened = false;
        }
      }
      showToast(opened ? t.whatsappShareCopied : t.whatsappShareCopiedPopup);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        data-testid={testId}
        data-kakao-share-url={url}
        data-share-messenger={activeMessenger}
        disabled={busy}
        title={title ?? shareTitle}
        onClick={() => void handleCopy()}
        className={className}
      >
        {busy ? "…" : (label ?? shareLabel)}
      </button>
      {toast ? (
        <div
          className="pointer-events-none fixed inset-x-0 top-20 z-[70] flex justify-center px-4"
          role="status"
          aria-live="polite"
        >
          <div
            data-testid={toastTestId ?? (testId ? `${testId}-toast` : "kakao-share-toast")}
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
