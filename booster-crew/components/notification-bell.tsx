"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  HEADER_ICON_BASE_CLASS,
  HEADER_ICON_FILLED_CLASS,
  HEADER_ICON_IDLE_CLASS,
  HeaderIconDot,
} from "@/components/header-icon-badge";
import { MemberAvatar } from "@/components/member-avatar";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import { NOTIFICATION_CATEGORIES } from "@/lib/notification-shared";
import { buildChromeIntentUrl, detectBrowserGuide, detectInAppBrowser, type PushBrowserGuide } from "@/lib/push-browser-guide";

type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
  actorName: string | null;
  actorAvatarUrl: string | null;
};

type PushState =
  | "loading"
  | "unsupported"
  | "inapp"
  | "ios_install"
  | "server_disabled"
  | "denied"
  | "subscribed"
  | "unsubscribed";

function pushStateText(state: PushState, t: (typeof import("@/lib/i18n/messages"))["KO"]["notify"]): string {
  switch (state) {
    case "loading": return t.stateLoading;
    case "unsupported": return t.stateUnsupported;
    case "inapp": return t.stateInapp;
    case "ios_install": return t.stateIosInstall;
    case "server_disabled": return t.stateServerDisabled;
    case "denied": return t.stateDenied;
    case "subscribed": return t.stateSubscribed;
    default: return t.stateUnsubscribed;
  }
}

function relativeTime(iso: string, locale: string = "ko"): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const diff = Date.now() - t;
  if (locale === "en") {
    if (diff < 60_000) return "just now";
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
    if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  } else {
    if (diff < 60_000) return "방금 전";
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}분 전`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}시간 전`;
    if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}일 전`;
  }
  const d = new Date(t);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * 알림 링크 정규화 — 가입 신청(join_request) 알림은 DB에 예전 링크(tab=members)가 남아 있어도
 * 클릭 즉시 크루 관리의 `가입 승인` 탭(#approvals)으로 직행하게 맞춰 준다.
 */
function resolveNotificationLink(item: NotificationItem): string | null {
  if (item.type !== "join_request") return item.linkUrl;
  const fallback = "/crew?tab=approvals#approvals";
  if (!item.linkUrl) return fallback;
  try {
    const url = new URL(item.linkUrl, window.location.origin);
    url.searchParams.set("tab", "approvals");
    url.hash = "approvals";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.matchMedia?.("(display-mode: standalone)").matches) return true;
  } catch {
    /* ignore */
  }
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** 현재 접속 기종·브라우저에 맞는 알림 설정 안내 — 삼성 인터넷 · 안드로이드 크롬 · iOS · 인앱 · PC */
function currentBrowserGuide(locale: string = "ko"): PushBrowserGuide {
  if (typeof navigator === "undefined") {
    return {
      id: "desktop",
      browser: locale === "en" ? "Browser" : "브라우저",
      summary: locale === "en" ? "Please allow notifications in your browser's site settings" : "브라우저 사이트 설정에서 알림을 허용해 주세요",
      steps: [
        locale === "en"
          ? "Lock · settings icon left of the address bar → Site settings → Notifications → Allow"
          : "주소창 왼쪽 자물쇠 · 설정 아이콘 → 사이트 설정 → 알림 → 허용",
      ],
      inApp: false,
    };
  }
  return detectBrowserGuide(navigator.userAgent, {
    standalone: isStandaloneMode(),
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    locale,
  });
}

/** 삼성 인터넷 전용 — 지금 보고 있는 페이지를 크롬 앱으로 바로 여는 intent URL (다른 브라우저 화면에는 쓰지 않음) */
function chromeIntentHref(): string {
  if (typeof window === "undefined") return "#";
  const { host, pathname, search } = window.location;
  return buildChromeIntentUrl({ host, pathname, search });
}

/** 무한 대기 방지 — 정해진 시간 안에 끝나지 않으면 timeout 오류로 거절 */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => {
        window.clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** 진단용 1줄 사유 — 토큰·키처럼 긴 문자열은 가리고 80자로 자른다 (비밀값 포함 금지) */
function pushDiagText(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : String(err ?? "");
  const clean = raw
    .replace(/\s+/g, " ")
    .replace(/[A-Za-z0-9_\-]{32,}/g, "…")
    .trim()
    .slice(0, 80);
  return clean || "unknown";
}

/** VAPID 공개키(base64url) → Uint8Array */
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/**
 * 헤더 인앱 알림 종(🔔) + 미읽음 빨간 점 → 드롭다운 알림함.
 *  · 목록은 열 때 /api/notifications 에서 최신 20개를 읽는다.
 *  · 항목을 누르면 읽음 처리 후 해당 글로 이동, [전체 읽음] 지원.
 *  · 180초마다(화면이 보일 때) 미읽음 개수만 가볍게 동기화하고, 탭으로 돌아오면 1회 갱신한다.
 *  · 상단 컴팩트 바: [휴대폰 알림 받기] 웹 푸시 토글 + [⚙️ 설정] 종류별 ON/OFF 6종
 */
export function NotificationBell({ initialUnread = 0, testId = "notification-bell" }: { initialUnread?: number; testId?: string }) {
  const router = useRouter();
  const { m, locale } = useI18n();
  const nt = m.notify;
  const catLabel = (id: string, ko: string): string =>
    ({ notice: nt.catNotice, schedule: nt.catSchedule, training: nt.catTraining, join: nt.catJoin, social: nt.catSocial, marathon: nt.catMarathon }[id] ?? ko);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(initialUnread);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // 웹 푸시(휴대폰 알림) 상태
  const [pushState, setPushState] = useState<PushState>("loading");
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNotice, setPushNotice] = useState<string | null>(null);
  // 실패·무응답 시 어느 단계에서 멈췄는지 알려 주는 1줄 진단 코드 (비밀값 금지)
  const [pushDiag, setPushDiag] = useState<string | null>(null);
  // 기종·브라우저 맞춤 알림 설정 안내 (차단 · 미지원 · 인앱 · 실패 시 눈에 띄게 표시)
  const [pushGuide, setPushGuide] = useState<PushBrowserGuide | null>(null);

  // 종류별 ON/OFF 설정
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const [prefsBusy, setPrefsBusy] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const c of NOTIFICATION_CATEGORIES) initial[c.id] = true;
    return initial;
  });

  useEffect(() => {
    setUnread(initialUnread);
  }, [initialUnread]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : nt.loadErr);
      }
      setItems(Array.isArray(data.items) ? (data.items as NotificationItem[]) : []);
      setUnread(Number(data.unreadCount ?? 0));
      setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : nt.loadErr);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadPrefs = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications/preferences", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; preferences?: Record<string, boolean>; error?: string };
      if (!res.ok || data.ok !== true || !data.preferences) {
        throw new Error(data.error || nt.prefsLoadErr);
      }
      setPrefs({ ...data.preferences });
      setPrefsLoaded(true);
      setPrefsError(null);
    } catch (err) {
      setPrefsError(err instanceof Error ? err.message : nt.prefsLoadErr);
    }
  }, []);

  /** 웹 푸시 지원·권한·서버키·구독 상태 판별 (패널을 열 때만 호출) */
  const refreshPushState = useCallback(async () => {
    setPushDiag(null);
    const guide = currentBrowserGuide(locale);
    if (detectInAppBrowser(navigator.userAgent)) {
      setPushState("inapp");
      setPushGuide(guide);
      return;
    }
    if (!isPushSupported()) {
      setPushState("unsupported");
      setPushGuide(guide);
      return;
    }
    if (isIosDevice() && !isStandaloneMode()) {
      setPushState("ios_install");
      setPushGuide(guide);
      return;
    }
    if (Notification.permission === "denied") {
      setPushState("denied");
      setPushGuide(guide);
      return;
    }
    try {
      const res = await withTimeout(fetch("/api/notifications/push/key", { cache: "no-store" }), 8000);
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; configured?: boolean; publicKey?: string | null };
      if (!res.ok || data.ok !== true || !data.configured || !data.publicKey) {
        setPushState("server_disabled");
        setPushGuide(null);
        return;
      }
    } catch {
      setPushState("server_disabled");
      setPushGuide(null);
      return;
    }
    try {
      // 이미 권한이 granted 일 때만 서비스워커를 등록한다 (초기 로드 성능 · 불필요한 팝업 방지)
      let reg = await withTimeout(navigator.serviceWorker.getRegistration("/"), 5000);
      if (!reg && Notification.permission === "granted") {
        reg = await withTimeout(navigator.serviceWorker.register("/sw.js", { scope: "/" }), 6000);
      }
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      const subscribed = Boolean(sub && Notification.permission === "granted");
      setPushState(subscribed ? "subscribed" : "unsubscribed");
      const permNow = Notification.permission as NotificationPermission;
      setPushGuide(subscribed ? null : permNow === "denied" ? guide : null);
    } catch {
      setPushState("unsubscribed");
      setPushGuide(null);
    }
  }, [locale]);

  useEffect(() => {
    if (!open) return;
    void load();
    void loadPrefs();
    void refreshPushState();
  }, [open, load, loadPrefs, refreshPushState]);

  // 180초 주기 · 탭이 보일 때만 미읽음 개수만 동기화(초경량) — 패널이 열려 있을 때만 목록도 다시 읽는다
  const lastBadgeSyncRef = useRef(0);
  const refreshBadge = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications/unread", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; unreadCount?: number };
        if (data.ok === true && typeof data.unreadCount === "number") setUnread(data.unreadCount);
      }
    } catch {
      /* 조용히 다음 기회에 다시 */
    }
    if (open) void load(true);
  }, [open, load]);

  useEffect(() => {
    const sync = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      // visibilitychange + focus 가 동시에 올 때 한 번만
      if (now - lastBadgeSyncRef.current < 5_000) return;
      lastBadgeSyncRef.current = now;
      void refreshBadge();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshBadge();
    }, 180_000);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
    };
  }, [refreshBadge]);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function openItem(item: NotificationItem) {
    if (busy) return;
    if (!item.isRead) {
      setBusy(item.id);
      // 낙관적 읽음 처리
      setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)));
      setUnread((n) => Math.max(0, n - 1));
      try {
        await fetch("/api/notifications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: item.id }),
        });
      } catch {
        // 읽음 처리 실패는 이동을 막지 않는다
      } finally {
        setBusy(null);
      }
    }
    const link = resolveNotificationLink(item);
    if (link) {
      setOpen(false);
      router.push(link);
    }
  }

  async function markAllRead() {
    if (busy || unread === 0) return;
    setBusy("all");
    const prevItems = items;
    const prevUnread = unread;
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnread(0);
    try {
      const res = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      if (!res.ok) throw new Error("fail");
    } catch {
      setItems(prevItems);
      setUnread(prevUnread);
    } finally {
      setBusy(null);
    }
  }

  /** 권한 허용 뒤 서비스워커 등록 · 푸시 구독 · 서버 저장 (모든 단계 타임아웃으로 무한 대기 방지) */
  async function completeSubscribe() {
    setPushBusy(true);
    setPushNotice(null);
    setPushDiag(null);
    const guide = currentBrowserGuide(locale);
    let stage = "key";
    try {
      const keyRes = await withTimeout(fetch("/api/notifications/push/key", { cache: "no-store" }), 8000);
      const keyData = (await keyRes.json().catch(() => ({}))) as { ok?: boolean; configured?: boolean; publicKey?: string | null; error?: string };
      const publicKey = keyData.publicKey ?? null;
      if (keyRes.ok && keyData.ok === true && keyData.configured === false) {
        setPushState("server_disabled");
        setPushGuide(null);
        setPushDiag("server_disabled");
        return;
      }
      if (!keyRes.ok || keyData.ok !== true || !publicKey) {
        throw new Error(keyData.error || `push key (${keyRes.status})`);
      }
      stage = "sw_get";
      let reg = await withTimeout(navigator.serviceWorker.getRegistration("/"), 5000);
      if (!reg) {
        stage = "sw_register";
        reg = await withTimeout(navigator.serviceWorker.register("/sw.js", { scope: "/" }), 6000);
      }
      stage = "sw_ready";
      await withTimeout(navigator.serviceWorker.ready, 6000);
      stage = "subscribe_get";
      let sub = await withTimeout(reg.pushManager.getSubscription(), 5000);
      if (!sub) {
        stage = "subscribe";
        sub = await withTimeout(
          reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
          }),
          10000,
        );
      }
      stage = "api";
      const json = sub.toJSON();
      const res = await withTimeout(
        fetch("/api/notifications/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            endpoint: json.endpoint,
            keys: json.keys,
            userAgent: navigator.userAgent,
          }),
        }),
        8000,
      );
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || data.ok !== true) throw new Error(data.error || formatMessage(nt.subSaveFailed, { status: res.status }));
      setPushState("subscribed");
      setPushGuide(null);
      setPushDiag(null);
      setPushNotice(nt.pushOnNotice);
    } catch (err) {
      const perm = isPushSupported() ? Notification.permission : "denied";
      setPushState(perm === "denied" ? "denied" : "unsubscribed");
      setPushGuide(guide);
      const timedOut = err instanceof Error && err.message === "timeout";
      setPushNotice(
        timedOut
          ? nt.pushTimeout
            : nt.pushTurnOnFailed,
      );
      setPushDiag(timedOut ? `timeout: ${stage}` : `${stage}: ${pushDiagText(err)}`);
    } finally {
      setPushBusy(false);
    }
  }

  /**
   * 휴대폰 알림 켜기 — ★ 반드시 사용자 클릭(제스처)의 동기 흐름에서 Notification.requestPermission()을 먼저 호출!
   *  · 그 앞에서 await(서버키 조회·서비스워커 등록 등)를 기다리면 삼성 인터넷 / Safari / 모바일 브라우저가
   *    권한 팝업을 차단하거나 아무 반응 없이 삼킬 수 있다.
   *  · 실패·거절·미지원·인앱은 절대 조용히 넘기지 않고 기종·브라우저 맞춤 안내 박스를 바로 띄운다.
   */
  function enablePush() {
    if (pushBusy) return;
    setPushNotice(null);
    setPushDiag(null);
    const guide = currentBrowserGuide(locale);

    if (detectInAppBrowser(navigator.userAgent)) {
      setPushState("inapp");
      setPushGuide(guide);
      setPushDiag("inapp");
      setPushNotice(nt.pushInappNotice);
      return;
    }
    if (!isPushSupported()) {
      setPushState("unsupported");
      setPushGuide(guide);
      setPushDiag("unsupported");
      setPushNotice(nt.pushUnsupportedNotice);
      return;
    }
    if (isIosDevice() && !isStandaloneMode()) {
      setPushState("ios_install");
      setPushGuide(guide);
      setPushDiag("ios_install");
      setPushNotice(null);
      return;
    }
    const current: NotificationPermission = Notification.permission;
    if (current === "denied") {
      setPushState("denied");
      setPushGuide(guide);
      setPushDiag("permission=denied");
      setPushNotice(nt.pushDeniedNotice);
      return;
    }
    if (current === "granted") {
      void completeSubscribe();
      return;
    }

    // ① 클릭 제스처의 동기 흐름 — 여기서 바로 권한 요청 (await 금지!)
    setPushBusy(true);
    setPushState("loading");
    let settled = false;
    const finish = (permission: NotificationPermission) => {
      if (settled) return;
      settled = true;
      if (permission === "granted") {
        void completeSubscribe();
        return;
      }
      setPushBusy(false);
      setPushState(permission === "denied" ? "denied" : "unsubscribed");
      setPushGuide(guide);
      setPushDiag(`permission=${permission}`);
      setPushNotice(
        permission === "denied"
          ? nt.pushDeniedAfterAsk
            : nt.pushAllowNeeded,
      );
    };
    const onRequestError = (err: unknown) => {
      if (settled) return;
      settled = true;
      setPushBusy(false);
      setPushState("unsubscribed");
      setPushGuide(guide);
      setPushDiag(`request: ${pushDiagText(err)}`);
      setPushNotice(nt.pushOpenFailed);
    };
    try {
      // ★ 최신 표준(Promise) 방식 우선 — 인자 없이 동기로 호출해야 삼성 인터넷·크롬·사파리에서 권한 팝업이 뜬다.
      //   (구형 브라우저는 반환값이 Promise가 아니므로 그때만 callback 방식으로 한 번 더 시도)
      const ret = (Notification.requestPermission as unknown as () => Promise<NotificationPermission> | undefined)();
      if (ret && typeof ret.then === "function") {
        ret.then(finish).catch(onRequestError);
      } else {
        const legacy = (
          Notification.requestPermission as unknown as (cb?: (permission: NotificationPermission) => void) => unknown
        )((p) => finish(p));
        if (legacy && typeof (legacy as Promise<NotificationPermission>).then === "function") {
          (legacy as Promise<NotificationPermission>).then(finish).catch(onRequestError);
        } else if (!settled) {
          window.setTimeout(() => {
            if (!settled && Notification.permission !== "default") finish(Notification.permission);
          }, 0);
        }
      }
      // 권한 창이 아무 응답도 주지 않을 때(무반응) 12초 뒤 눈에 띄는 안내
      window.setTimeout(() => {
        if (settled) return;
        settled = true;
        setPushBusy(false);
        setPushState("unsubscribed");
        setPushGuide(guide);
        setPushDiag("timeout: permission");
        setPushNotice(
          guide.chromeCta
            ? nt.pushSamsungTimeout
            : nt.pushPromptTimeout,
        );
      }, 12000);
    } catch (err) {
      settled = true;
      setPushBusy(false);
      setPushState("unsubscribed");
      setPushGuide(guide);
      setPushDiag(`request: ${pushDiagText(err)}`);
      setPushNotice(nt.pushRequestFailed);
    }
  }

  /** [권한 다시 확인] — default 면 클릭 제스처 안에서 권한 팝업을 바로 다시 요청, granted 면 구독까지 이어서 마친다 */
  async function recheckPush() {
    if (pushBusy) return;
    setPushNotice(null);
    if (isPushSupported() && Notification.permission === "granted") {
      void completeSubscribe();
      return;
    }
    if (isPushSupported() && Notification.permission === "default") {
      // 아직 한 번도 묻지 않은 상태 — 재조회만 하고 끝내지 않고 권한 팝업을 바로 다시 띄운다 (await 금지)
      enablePush();
      return;
    }
    setPushDiag(null);
    await refreshPushState();
    const guide = currentBrowserGuide(locale);
    if (isPushSupported() && Notification.permission === "granted") {
      void completeSubscribe();
      return;
    }
    if (isPushSupported() && Notification.permission === "default") {
      enablePush();
      return;
    }
    setPushGuide(guide);
    const perm = isPushSupported() ? Notification.permission : "unsupported";
    setPushDiag(`permission=${perm}`);
    setPushNotice(nt.pushNotYet);
  }

  async function disablePush() {
    if (pushBusy) return;
    setPushBusy(true);
    setPushNotice(null);
    setPushDiag(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        const endpoint = sub.endpoint;
        await fetch("/api/notifications/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint }),
        }).catch(() => undefined);
        await sub.unsubscribe().catch(() => undefined);
      }
      setPushState("unsubscribed");
      setPushNotice(nt.pushOffNotice);
    } catch {
      setPushNotice(nt.pushOffFailed);
    } finally {
      setPushBusy(false);
    }
  }

  async function togglePref(category: string) {
    if (prefsBusy) return;
    const prev = prefs[category] !== false;
    const next = !prev;
    setPrefs((p) => ({ ...p, [category]: next }));
    setPrefsBusy(category);
    setPrefsError(null);
    try {
      const res = await fetch("/api/notifications/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: { [category]: next } }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; preferences?: Record<string, boolean>; error?: string };
      if (!res.ok || data.ok !== true || !data.preferences) throw new Error(data.error || nt.saveFailed);
      setPrefs({ ...data.preferences });
    } catch (err) {
      setPrefs((p) => ({ ...p, [category]: prev }));
      setPrefsError(err instanceof Error ? err.message : nt.prefsSaveErr);
    } finally {
      setPrefsBusy(null);
    }
  }

  const pushOn = pushState === "subscribed";
  // 미지원·차단·인앱·iOS 도 눌렀을 때 아무 반응 없이 죽지 않도록 막지 않는다 — 누르면 맞춤 안내 박스를 즉시 보여 준다
  const pushToggleDisabled = pushBusy || pushState === "loading" || pushState === "server_disabled";

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        data-testid={testId}
        aria-label={unread > 0 ? formatMessage(nt.bellUnread, { count: unread }) : nt.bellAria}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`${HEADER_ICON_BASE_CLASS} ${
          unread > 0
            ? HEADER_ICON_FILLED_CLASS
            : open
              ? "border-blue-300 bg-blue-50 text-blue-700"
              : HEADER_ICON_IDLE_CLASS
        }`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={unread > 0 ? 2.1 : 1.9} className="h-[18px] w-[18px]" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M13.7 20a2 2 0 0 1-3.4 0" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {unread > 0 ? <HeaderIconDot testId={`${testId}-dot`} /> : null}
      </button>

      {open ? (
        <div
          role="menu"
          aria-label={nt.panelAria}
          data-testid="notification-panel"
          className="absolute right-[-2.75rem] top-full z-50 mt-1.5 w-[min(22rem,calc(100vw-1.25rem))] overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_20px_50px_-18px_rgba(37,99,235,0.45)] lg:right-0"
        >
          <div className="flex items-center justify-between gap-2 border-b border-sky-100 bg-sky-50/60 px-3.5 py-2.5">
            <div className="flex items-center gap-1.5 text-[13px] font-extrabold text-slate-900">
              {nt.heading}
              {unread > 0 ? (
                <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-white">
                  {unread}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              data-testid="notification-mark-all"
              disabled={unread === 0 || busy === "all"}
              onClick={() => void markAllRead()}
              className="rounded-lg px-2 py-1 text-[11px] font-bold text-blue-600 transition-colors hover:bg-blue-50 disabled:opacity-40"
            >
              {nt.markAll}
            </button>
          </div>

          {/* 상단 컴팩트 바 — 휴대폰 알림 받기(웹 푸시) + ⚙️ 설정(알림 종류별 ON/OFF) */}
          <div className="border-b border-sky-100 bg-white px-3.5 py-2.5" data-testid="notif-push-bar">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[12px] font-extrabold text-slate-800">{nt.pushTitle}</p>
                <p
                  data-testid="notif-push-state"
                  data-push-state={pushState}
                  className="truncate text-[10.5px] font-semibold text-slate-500"
                >
                  {pushBusy ? nt.processing : pushStateText(pushState, nt)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  role="switch"
                  aria-checked={pushOn}
                  aria-label={nt.pushAria}
                  data-testid="notif-push-toggle"
                  disabled={pushToggleDisabled && !pushOn}
                  onClick={() => void (pushOn ? disablePush() : enablePush())}
                  className={`relative inline-flex h-5 w-9 items-center rounded-full border transition-colors disabled:opacity-50 ${
                    pushOn ? "border-blue-600 bg-blue-600" : "border-slate-300 bg-slate-200"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      pushOn ? "translate-x-[18px]" : "translate-x-[2px]"
                    }`}
                  />
                </button>
                <button
                  type="button"
                  data-testid="notif-settings-toggle"
                  aria-expanded={prefsOpen}
                  onClick={() => setPrefsOpen((v) => !v)}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-extrabold transition-colors ${
                    prefsOpen
                      ? "border-blue-300 bg-blue-50 text-blue-700"
                      : "border-sky-100 bg-white text-slate-600 hover:border-sky-300"
                  }`}
                >
                  {nt.settings}
                </button>
              </div>
            </div>

            {pushState === "ios_install" ? (
              <p
                data-testid="notif-ios-hint"
                className="mt-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[10.5px] font-semibold leading-snug text-amber-800"
              >
                {nt.iphoneHint}
              </p>
            ) : null}
            {pushState === "server_disabled" ? (
              <p className="mt-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[10.5px] font-semibold leading-snug text-slate-500">
                {nt.serverPreparing}
              </p>
            ) : null}
            {/* 기종·브라우저 맞춤 알림 설정 안내 — 차단 · 미지원 · 인앱 · iOS 홈 화면 · 실패 시 항상 눈에 띄게 */}
            {pushGuide && !pushOn ? (
              <div
                role="note"
                data-testid="notif-permission-guide"
                data-guide-browser={pushGuide.id}
                className={`mt-1.5 rounded-xl border px-2.5 py-2 text-[10.5px] leading-snug ${
                  pushState === "denied" || pushState === "inapp"
                    ? "border-rose-200 bg-rose-50 text-rose-800"
                    : "border-blue-200 bg-blue-50 text-blue-900"
                }`}
              >
                {/* 삼성 인터넷 전용 — 가장 위에 크롬 1탭 이동 버튼 (다른 브라우저에는 표시하지 않음) */}
                {pushGuide.chromeCta ? (
                  <div
                    data-testid="notif-samsung-chrome-cta"
                    className="mb-2 rounded-lg border border-blue-300 bg-white/80 px-2.5 py-2"
                  >
                    <p data-testid="notif-samsung-cta-message" className="font-bold leading-snug text-blue-950">
                      {pushGuide.chromeCta.message}
                    </p>
                    <a
                      href={chromeIntentHref()}
                      data-testid="notif-open-in-chrome"
                      className="mt-1.5 flex w-full items-center justify-center rounded-lg bg-blue-600 px-3 py-2 text-[12px] font-extrabold text-white shadow-sm transition-colors hover:bg-blue-700 active:bg-blue-800"
                    >
                      {pushGuide.chromeCta.actionLabel}
                    </a>
                    <p data-testid="notif-samsung-cta-helper" className="mt-1.5 text-[10px] font-semibold leading-snug text-blue-900/80">
                      {pushGuide.chromeCta.helper}
                    </p>
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate font-extrabold">{formatMessage(nt.guideTitle, { browser: pushGuide.browser })}</span>
                  <button
                    type="button"
                    data-testid="notif-guide-recheck"
                    disabled={pushBusy}
                    onClick={() => void recheckPush()}
                    className="shrink-0 rounded-lg border border-blue-300 bg-white px-2 py-1 text-[10.5px] font-extrabold text-blue-700 transition-colors hover:bg-blue-50 disabled:opacity-50"
                  >
                    {pushBusy ? nt.stateLoading : nt.recheck}
                  </button>
                </div>
                {pushGuide.chromeCta ? null : (
                  <>
                    <p className="mt-1 font-bold">{pushGuide.summary}</p>
                    <ol className="mt-1 space-y-0.5 font-semibold">
                      {pushGuide.steps.map((step, i) => (
                        <li key={i}>
                          {i + 1}. {step}
                        </li>
                      ))}
                    </ol>
                  </>
                )}
                <p className="mt-1 text-[10px] font-semibold opacity-75">
                  {pushGuide.chromeCta
                    ? nt.guideChromeNote
                    : nt.guideSystemNote}
                </p>
              </div>
            ) : null}
            {pushState === "unsupported" && !pushGuide ? (
              <p className="mt-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[10.5px] font-semibold leading-snug text-slate-500">
                {nt.guideUnsupported}
              </p>
            ) : null}
            {pushNotice || pushDiag ? (
              <div
                data-testid="notif-push-notice"
                className="mt-1.5 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[10.5px] font-semibold leading-snug text-blue-700"
              >
                {pushNotice ? <p>{pushNotice}</p> : null}
                {pushDiag ? (
                  <p data-testid="notif-push-diag" className="mt-0.5 break-all font-mono text-[10px] font-bold text-blue-500">
                    {formatMessage(nt.diagReason, { diag: pushDiag })}
                  </p>
                ) : null}
              </div>
            ) : null}

            {prefsOpen ? (
              <div
                className="mt-2.5 space-y-1.5 rounded-xl border border-sky-100 bg-sky-50/60 p-2.5"
                data-testid="notif-prefs-panel"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-extrabold text-slate-700">{nt.prefsTitle}</p>
                  <span className="text-[10px] font-semibold text-slate-400">{nt.prefsSub}</span>
                </div>
                {prefsError ? (
                  <p data-testid="notif-prefs-error" className="text-[10.5px] font-semibold text-rose-600">
                    {prefsError}
                  </p>
                ) : null}
                {!prefsLoaded && !prefsError ? (
                  <p className="py-2 text-center text-[11px] text-slate-400">{nt.prefsLoading}</p>
                ) : null}
                {prefsLoaded
                  ? NOTIFICATION_CATEGORIES.map((c) => {
                      const on = prefs[c.id] !== false;
                      return (
                        <div
                          key={c.id}
                          data-testid={`notif-pref-row-${c.id}`}
                          className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5"
                        >
                          <div className="min-w-0">
                            <p className="text-[11.5px] font-bold leading-tight text-slate-800">{c.label}</p>
                            <p className="mt-0.5 text-[10px] leading-tight text-slate-400">{c.description}</p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={on}
                            aria-label={formatMessage(nt.catAria, { label: catLabel(c.id, c.label) })}
                            data-testid={`notif-pref-switch-${c.id}`}
                            disabled={prefsBusy === c.id}
                            onClick={() => void togglePref(c.id)}
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 ${
                              on ? "border-blue-600 bg-blue-600" : "border-slate-300 bg-slate-200"
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                                on ? "translate-x-[18px]" : "translate-x-[2px]"
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })
                  : null}
              </div>
            ) : null}
          </div>

          <div className="max-h-[60vh] overflow-y-auto" data-testid="notification-list">
            {loading ? (
              <p className="px-4 py-8 text-center text-[12px] text-slate-500">{nt.listLoading}</p>
            ) : error ? (
              <p className="px-4 py-6 text-center text-[12px] text-rose-600">{error}</p>
            ) : items.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-[13px] font-bold text-slate-700">{nt.emptyTitle}</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">
                  {nt.emptyBodyBefore}
                  <b className="text-slate-700">{nt.emptyBodyStrong}</b>
                  {nt.emptyBodyAfter}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-sky-50">
                {items.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      role="menuitem"
                      data-testid={`notification-item-${n.id}`}
                      data-read={n.isRead ? "true" : "false"}
                      onClick={() => void openItem(n)}
                      className={`flex w-full items-start gap-2.5 px-3.5 py-3 text-left transition-colors hover:bg-sky-50 ${
                        n.isRead ? "bg-white" : "bg-blue-50/50"
                      }`}
                    >
                      {n.actorName ? (
                        <MemberAvatar name={n.actorName} avatarUrl={n.actorAvatarUrl ?? null} size={32} ring={false} />
                      ) : (
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-100 text-[14px]">
                          🔔
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start gap-1.5">
                          {!n.isRead ? <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" aria-hidden="true" /> : null}
                          <span className={`min-w-0 flex-1 text-[12.5px] leading-snug ${n.isRead ? "font-bold text-slate-700" : "font-extrabold text-slate-900"}`}>
                            {n.title}
                          </span>
                        </span>
                        {n.body ? (
                          <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-relaxed text-slate-500">{n.body}</span>
                        ) : null}
                        <span className="mt-1 block text-[10.5px] font-semibold text-slate-400">{relativeTime(n.createdAt, locale)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
