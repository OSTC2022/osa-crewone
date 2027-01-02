"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { copyTextToClipboard } from "@/components/share-link-button";
import {
  buildKakaoEscapeTargets,
  isKakaoTalkUserAgent,
  kakaoInAppPlatform,
  type KakaoInAppPlatform,
} from "@/lib/kakao-inapp";

/** UA 는 페이지가 열린 뒤 바뀌지 않는다 — 구독 없이 현재 값만 읽는다 */
const NOOP_SUBSCRIBE = () => () => {};
let cachedPlatform: KakaoInAppPlatform | null | undefined;

function getClientKakaoPlatform(): KakaoInAppPlatform | null {
  if (cachedPlatform === undefined) {
    const ua = typeof navigator === "undefined" ? "" : (navigator.userAgent ?? "");
    cachedPlatform = isKakaoTalkUserAgent(ua) ? kakaoInAppPlatform(ua) : null;
  }
  return cachedPlatform;
}

function getServerKakaoPlatform(): KakaoInAppPlatform | null {
  return null;
}

/**
 * 카카오톡 인앱 브라우저 탈출 안내 바 — 카톡방 링크(/cal/{token})를 카톡 안에서 열었을 때만 보인다.
 *
 *  · navigator.userAgent 에 KAKAOTALK 이 있을 때만 렌더 (일반 크롬·사파리·PWA·데스크톱에는 안 보임)
 *  · [외부 브라우저로 열기] 한 탭 → kakaotalk://web/openExternal?url=<지금 주소>
 *      Android: 1.2초 뒤에도 이 화면이 그대로 보이면 Chrome 인텐트(intent://…)로 한 번 더 시도
 *      iOS: 열리지 않으면 [주소 복사] 로 사파리에 붙여 넣도록 폴백 안내
 *  · 카톡 웹뷰는 폰 기본 브라우저와 로그인 쿠키를 공유하지 않는다 → 이미 로그인한 사람은
 *    외부 브라우저로 열면 다시 로그인하지 않고 그대로 이어진다
 *  · 강제 자동 리다이렉트는 하지 않는다(무한 루프·차단 위험) — 사용자가 누른 탭에서만 이동한다
 */
export function KakaoInAppBrowserBar({ className = "" }: { className?: string }) {
  const { m } = useI18n();
  const t = m.kakaoInApp;
  // 서버 렌더·하이드레이션 때는 null → 카톡 UA(KAKAOTALK) 클라이언트에서만 값이 들어온다 (하이드레이션 불일치 없음)
  const platform = useSyncExternalStore(NOOP_SUBSCRIBE, getClientKakaoPlatform, getServerKakaoPlatform);
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const openExternal = useCallback(() => {
    if (typeof window === "undefined") return;
    const targets = buildKakaoEscapeTargets(window.location.href, platform ?? "other");
    if (!targets) return;
    // 1) 카톡 공식 외부 브라우저 열기 scheme — 기본 브라우저(크롬·사파리)로 지금 화면을 그대로 연다
    window.location.href = targets.primary;
    if (targets.fallback) {
      const fallback = targets.fallback;
      window.setTimeout(() => {
        // 아직 이 화면이 보인다 = openExternal 이 먹지 않았다 → Chrome 인텐트로 한 번 더
        if (document.visibilityState === "visible") window.location.href = fallback;
      }, 1200);
    }
  }, [platform]);

  const copyUrl = useCallback(async () => {
    if (typeof window === "undefined") return;
    const ok = await copyTextToClipboard(window.location.href);
    setCopied(ok);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopied(false);
    }, 2400);
  }, []);

  if (!platform || dismissed) return null;

  return (
    <section
      data-testid="kakao-inapp-browser-bar"
      data-platform={platform}
      role="region"
      aria-label={t.regionAria}
      className={`relative overflow-hidden rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 via-sky-50 to-white px-3.5 py-3 shadow-[0_10px_24px_-18px_rgba(37,99,235,0.55)] ${className}`}
    >
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden="true"
          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FEE500] text-[15px] shadow-sm ring-1 ring-black/5"
        >
          💬
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-snug font-extrabold tracking-tight text-slate-900">{t.title}</p>
          <p className="mt-0.5 text-[11.5px] leading-relaxed font-semibold break-keep text-slate-600">{t.hint}</p>
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={openExternal}
              data-testid="kakao-inapp-open-external"
              className="btn-primary !h-9 min-w-0 flex-1 !px-3 !py-0 !text-[12.5px] whitespace-nowrap"
            >
              {t.openExternal}
            </button>
            <button
              type="button"
              onClick={() => void copyUrl()}
              data-testid="kakao-inapp-copy-url"
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-white px-2.5 text-[11.5px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
            >
              {copied ? t.copied : t.copyUrl}
            </button>
          </div>
          <span role="status" aria-live="polite" className="sr-only">
            {copied ? t.copied : ""}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label={t.dismissAria}
          data-testid="kakao-inapp-dismiss"
          className="-mt-1 -mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] text-slate-400 transition hover:bg-white hover:text-slate-600"
        >
          ✕
        </button>
      </div>
    </section>
  );
}
