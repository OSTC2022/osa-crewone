"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { CALENDAR_WEEKDAY_LABELS, crewEventTypeMeta } from "@/lib/crew-events";
import {
  GUEST_KEY_HEADER,
  GUEST_KEY_STORAGE,
  RSVP_NICKNAME_MAX,
  RSVP_NICKNAME_STORAGE,
  validateRsvpNickname,
  type PublicRsvpEntry,
  type PublicRsvpItem,
} from "@/lib/crew-rsvp";
import {
  entryDateLabel,
  entryRelativeDay,
  formatEntryAttendees,
} from "@/lib/kakao-entry";
import { diffDateKeys, formatShortDate, weekdayOfDateKey } from "@/lib/kst";
import { formatMessage } from "@/lib/i18n/messages";

const EN_WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

type WeekResponse = {
  ok?: boolean;
  error?: string;
  enabled?: boolean;
  from?: string;
  to?: string;
  todayKey?: string;
  items?: PublicRsvpItem[];
};

const GUEST_KEY_RE = /^[A-Za-z0-9_-]{16,80}$/;

/** 공개 캘린더(/cal/{token}) 를 연 사람의 상태 — 상단 히어로 CTA 가 상태별로 달라진다 */
export type PublicCalendarViewer = {
  /** guest: 비로그인 · member: 이 크루 승인 크루원 · nonMember: 로그인했지만 이 크루 크루원은 아님 */
  mode: "guest" | "member" | "nonMember";
  /** 로그인한 회원 이름 — 참석 체크 기본 닉네임 후보 */
  memberName?: string | null;
  /** 크루방 캘린더 딥링크 (크루원) */
  roomHref: string;
  /** 로그인 후 크루방 캘린더로 복귀 (/login?next=...) */
  loginHref: string;
  /** 1초 가입 후 이 공개 캘린더로 복귀 (/login?tab=signup&next=...) */
  signupHref: string;
  /** 로그인한 비크루원 — 크루 소개 모달에서 가입 신청 (/lounge?tab=crews&crew=...) */
  joinHref: string;
};

/** 상단 카드에 못 보여 줄 때(참여 체크 꺼짐·이번 주 일정 없음) 쓰는 공유 캘린더 안내 문구 */
export type PublicCalendarBanner = {
  title: string;
  description: string;
  goRoom: string;
  loginAndGo: string;
};

function createGuestKey(): string {
  const bytes = new Uint8Array(18);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

let memoryGuestKey = "";

/** 브라우저에만 두는 임의 확인 키 — 본인이 남긴 참여 체크를 취소할 때만 쓴다 (개인정보 아님) */
function getGuestKey(): string {
  if (memoryGuestKey) return memoryGuestKey;
  try {
    const saved = window.localStorage.getItem(GUEST_KEY_STORAGE);
    if (saved && GUEST_KEY_RE.test(saved)) {
      memoryGuestKey = saved;
      return saved;
    }
    const created = createGuestKey();
    window.localStorage.setItem(GUEST_KEY_STORAGE, created);
    memoryGuestKey = created;
    return created;
  } catch {
    memoryGuestKey = createGuestKey();
    return memoryGuestKey;
  }
}

function readStoredNickname(): string | null {
  try {
    const stored = window.localStorage.getItem(RSVP_NICKNAME_STORAGE) ?? "";
    const check = validateRsvpNickname(stored);
    return check.ok ? check.value : null;
  } catch {
    return null;
  }
}

function writeStoredNickname(value: string) {
  try {
    window.localStorage.setItem(RSVP_NICKNAME_STORAGE, value);
  } catch {
    /* 저장소가 막힌 브라우저 — 이번 세션 동안만 기억한다 */
  }
}

function dateLabel(
  dateKey: string,
  todayKey: string,
  weekdayLabels: readonly string[] = CALENDAR_WEEKDAY_LABELS,
): { main: string; weekday: string; isToday: boolean; isTomorrow: boolean; isSun: boolean; isSat: boolean } {
  const diff = diffDateKeys(todayKey, dateKey);
  const wd = weekdayOfDateKey(dateKey);
  const weekday = weekdayLabels[wd] ?? "";
  return { main: formatShortDate(dateKey), weekday, isToday: diff === 0, isTomorrow: diff === 1, isSun: wd === 0, isSat: wd === 6 };
}

/**
 * 공개 캘린더(/cal/{token}) — 카톡방 링크로 1탭 진입한 크루원의 첫 화면
 *
 *  · 상단 히어로: 다음 정기런·일정 1건을 실데이터로 크게 보여 준다
 *      크루명 · 정기런/일정 종류 · 오늘/내일 · 일시 · 장소 · 거리/페이스 · 지금 N명 참석 중 · 참석자 이름
 *  · 원탭 참석: 이름(닉네임)을 한 번 입력하면 브라우저에 기억해, 다음부터는 [🙋 참석하기] 한 번으로 참여 체크
 *      (기억한 닉네임으로는 다른 일정도 1탭 참석 · 참석 완료 상태면 [취소] 로 되돌린다)
 *  · 비로그인 게스트: [🙋 참석하기] + [1초 가입하고 참석 →] (가입 후 이 화면으로 복귀)
 *    로그인한 비크루원: [🙋 참석하기] + [크루 가입 신청 →] (광장 크루 소개 모달 바로 열기)
 *    승인 크루원: [크루방 캘린더로 가기 →]
 *  · 아래 '이번 주 다른 일정' 목록은 날짜 상자 · 명단 · 이름 입력으로 자세히 남길 수 있다
 *  · 히어로가 화면 밖으로 밀리면 하단 고정 바(sticky)로 [🙋 참석하기] 를 계속 누를 수 있다
 *  · 레이트 리밋·중복 방지·개인정보 금지는 서버(/api/public/calendar/{token}/rsvps)에서 강제
 */
export function PublicCalendarRsvp({
  token,
  crewId,
  crewName,
  initialTodayKey,
  initialEnabled,
  initialFrom,
  initialTo,
  initialItems,
  canManage,
  viewer,
  banner,
  children,
}: {
  token: string;
  crewId: string;
  crewName: string;
  initialTodayKey: string;
  initialEnabled: boolean;
  initialFrom: string;
  initialTo: string;
  initialItems: PublicRsvpItem[];
  /** 로그인한 해당 크루 크루장·운영진·플랫폼 관리자 — 참여 체크 삭제(운영진 관리) 가능 */
  canManage: boolean;
  viewer: PublicCalendarViewer;
  banner: PublicCalendarBanner;
  /** 공개 캘린더 달력 · 하단 안내 CTA (서버에서 그려 넘기는 슬롯) */
  children?: ReactNode;
}) {
  const { locale, m } = useI18n();
  const t = m.rsvp;
  const et = m.kakaoEntry;
  const weekdayLabels = locale === "en" ? EN_WEEKDAY_LABELS : CALENDAR_WEEKDAY_LABELS;
  const [enabled, setEnabled] = useState(initialEnabled);
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [todayKey, setTodayKey] = useState(initialTodayKey);
  const [items, setItems] = useState<PublicRsvpItem[]>(initialItems);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [savedNickname, setSavedNickname] = useState<string | null>(null);
  const [nicknameLoaded, setNicknameLoaded] = useState(false);
  const [heroAskName, setHeroAskName] = useState(false);
  const [heroName, setHeroName] = useState("");
  const [heroInView, setHeroInView] = useState(true);
  const toastTimerRef = useRef<number | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);
  const heroInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // 기억해 둔 닉네임(없으면 로그인 회원 이름) — 있으면 [🙋 참석하기] 가 1탭으로 끝난다
  useEffect(() => {
    const stored = readStoredNickname();
    if (stored) {
      setSavedNickname(stored);
      setHeroName(stored);
    } else {
      const member = validateRsvpNickname(viewer.memberName ?? "");
      if (member.ok) {
        setSavedNickname(member.value);
        setHeroName(member.value);
      }
    }
    setNicknameLoaded(true);
  }, [viewer.memberName]);

  const applyWeek = useCallback((data: WeekResponse) => {
    if (typeof data.enabled === "boolean") setEnabled(data.enabled);
    if (typeof data.from === "string") setFrom(data.from);
    if (typeof data.to === "string") setTo(data.to);
    if (typeof data.todayKey === "string") setTodayKey(data.todayKey);
    if (Array.isArray(data.items)) setItems(data.items);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/public/calendar/${encodeURIComponent(token)}/rsvps`, {
        credentials: "same-origin",
        cache: "no-store",
        headers: { [GUEST_KEY_HEADER]: getGuestKey() },
      });
      const data = (await res.json().catch(() => null)) as WeekResponse | null;
      if (res.ok && data && data.ok === true) applyWeek(data);
    } catch {
      /* 조용히 다음 기회에 다시 */
    }
  }, [token, applyWeek]);

  // 첫 화면에서 내가 남긴 항목(owned) 표시 + 보고 있는 동안 60초마다 명단 갱신
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const nextItem: PublicRsvpItem | null = enabled && items.length > 0 ? (items[0] ?? null) : null;
  const otherItems = nextItem ? items.slice(1) : [];

  // 히어로가 화면 밖으로 나가면 하단 고정 바를 띄운다 (sticky)
  useEffect(() => {
    if (!nextItem) return;
    const el = heroRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setHeroInView(entry.isIntersecting);
      },
      { threshold: 0 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [nextItem?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  function clearError(key: string) {
    setErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function rememberNickname(value: string) {
    setSavedNickname(value);
    setHeroName(value);
    writeStoredNickname(value);
  }

  async function join(item: PublicRsvpItem, rawNickname?: string): Promise<boolean> {
    if (busyKey) return false;
    const source = rawNickname ?? drafts[item.key] ?? savedNickname ?? "";
    const check = validateRsvpNickname(source);
    if (!check.ok) {
      setErrors((prev) => ({ ...prev, [item.key]: check.error }));
      return false;
    }
    setBusyKey(item.key);
    clearError(item.key);
    try {
      const res = await fetch(`/api/public/calendar/${encodeURIComponent(token)}/rsvps`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", [GUEST_KEY_HEADER]: getGuestKey() },
        body: JSON.stringify({
          targetType: item.targetType,
          targetId: item.targetId,
          occurrenceDate: item.occurrenceDate,
          nickname: check.value,
        }),
      });
      const data = (await res.json().catch(() => null)) as WeekResponse | null;
      if (!res.ok || !data || data.ok !== true) {
        throw new Error((locale === "en" ? null : data?.error) || t.errorJoin);
      }
      applyWeek(data);
      rememberNickname(check.value);
      setDrafts((prev) => ({ ...prev, [item.key]: "" }));
      setHeroAskName(false);
      showToast(formatMessage(t.toastJoined, { name: check.value, date: formatShortDate(item.occurrenceDate) }));
      return true;
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        [item.key]: err instanceof Error ? err.message : t.errorJoinShort,
      }));
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  async function removeEntry(item: PublicRsvpItem, entry: PublicRsvpEntry) {
    if (busyKey) return;
    setBusyKey(item.key);
    clearError(item.key);
    try {
      if (canManage && !entry.owned) {
        // 운영진 관리 삭제 — 로그인 세션(크루장·운영진·플랫폼 관리자)으로
        const res = await fetch("/api/crew/calendar-rsvps", {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ crewId, id: entry.id }),
        });
        const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (!res.ok || !data || data.ok !== true) {
          throw new Error((locale === "en" ? null : data?.error) || t.errorAdminDelete);
        }
        await refresh();
        showToast(formatMessage(t.toastAdminDeleted, { name: entry.nickname }));
      } else {
        const res = await fetch(`/api/public/calendar/${encodeURIComponent(token)}/rsvps`, {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", [GUEST_KEY_HEADER]: getGuestKey() },
          body: JSON.stringify({ id: entry.id }),
        });
        const data = (await res.json().catch(() => null)) as WeekResponse | null;
        if (!res.ok || !data || data.ok !== true) {
          throw new Error((locale === "en" ? null : data?.error) || t.errorCancel);
        }
        applyWeek(data);
        showToast(t.toastCanceled);
      }
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        [item.key]: err instanceof Error ? err.message : t.errorCancel,
      }));
    } finally {
      setBusyKey(null);
    }
  }

  const totalCount = items.reduce((sum, item) => sum + item.count, 0);

  function renderItemCard(item: PublicRsvpItem) {
    const meta = item.eventType ? crewEventTypeMeta(item.eventType) : null;
    const date = dateLabel(item.occurrenceDate, todayKey, weekdayLabels);
    const busy = busyKey === item.key;
    const error = errors[item.key];
    const draft = drafts[item.key] ?? savedNickname ?? "";
    return (
      <li
        key={item.key}
        data-testid={`public-rsvp-item-${item.key}`}
        data-rsvp-count={item.count}
        className={`rounded-2xl border px-3.5 py-3 ${
          item.isRegularRun
            ? "border-emerald-100 bg-gradient-to-r from-emerald-50/70 via-white to-white"
            : "border-sky-100 bg-white"
        }`}
      >
        <div className="flex items-start gap-2.5">
          <div
            className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl border text-center ${
              date.isToday
                ? "border-blue-500 bg-blue-600 text-white"
                : "border-sky-100 bg-sky-50 text-slate-700"
            }`}
          >
            <span className="text-[12px] leading-none font-extrabold tabular-nums">{date.main}</span>
            <span
              className={`mt-0.5 text-[10px] leading-none font-bold ${
                date.isToday ? "text-blue-100" : date.isSun ? "text-rose-400" : date.isSat ? "text-blue-400" : "text-slate-400"
              }`}
            >
              {date.weekday}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {item.isRegularRun ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700">
                  {t.regularRunBadge}
                </span>
              ) : null}
              {meta ? (
                <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${meta.chipClass}`}>
                  {meta.label}
                </span>
              ) : null}
              {date.isToday ? (
                <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9.5px] font-extrabold text-white">{t.today}</span>
              ) : date.isTomorrow ? (
                <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[9.5px] font-extrabold text-sky-700">{t.tomorrow}</span>
              ) : null}
            </div>
            <div className="mt-0.5 text-[13.5px] leading-snug font-extrabold break-keep text-slate-900">
              {item.title}
            </div>
            {item.startTime || item.location || item.distance || item.pace ? (
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] font-semibold text-slate-600">
                {item.startTime ? <span>🕐 {item.startTime}</span> : null}
                {item.location ? <span>📍 {item.location}</span> : null}
                {item.distance || item.pace ? (
                  <span>🎯 {[item.distance, item.pace].filter(Boolean).join(" · ")}</span>
                ) : null}
              </div>
            ) : null}
          </div>
          <span
            data-testid={`public-rsvp-count-${item.key}`}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700"
          >
            {locale === "ko" ? (
              <>
                🙋 <b className="tabular-nums">{item.count}</b>명
              </>
            ) : (
              <>🙋 {formatMessage(t.count, { count: item.count })}</>
            )}
          </span>
        </div>

        {/* 참여자 닉네임 목록 */}
        <div className="mt-2.5" data-testid={`public-rsvp-roster-${item.key}`}>
          {item.rsvps.length === 0 ? (
            <p className="text-[11px] font-semibold text-slate-400">{t.noRsvps}</p>
          ) : (
            <div className="flex flex-wrap gap-1">
              {item.rsvps.map((entry) => (
                <span
                  key={entry.id}
                  data-testid={`public-rsvp-entry-${entry.id}`}
                  data-owned={entry.owned ? "true" : "false"}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                    entry.owned
                      ? "border-blue-300 bg-blue-50 text-blue-700"
                      : "border-sky-100 bg-slate-50 text-slate-700"
                  }`}
                >
                  {entry.nickname}
                  {entry.owned ? <span className="text-[9.5px] font-extrabold text-blue-500">{t.me}</span> : null}
                  {entry.owned || canManage ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void removeEntry(item, entry)}
                      aria-label={
                        entry.owned
                          ? formatMessage(t.cancelAria, { name: entry.nickname })
                          : formatMessage(t.adminDeleteAria, { name: entry.nickname })
                      }
                      data-testid={entry.owned ? "public-rsvp-cancel" : "public-rsvp-admin-delete"}
                      className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                    >
                      ✕
                    </button>
                  ) : null}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* 이름(닉네임)만으로 참여 체크 */}
        <form
          className="mt-2.5 flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void join(item, draft);
          }}
        >
          <input
            value={draft}
            onChange={(e) => {
              setDrafts((prev) => ({ ...prev, [item.key]: e.target.value }));
              clearError(item.key);
            }}
            maxLength={RSVP_NICKNAME_MAX}
            placeholder={t.namePlaceholder}
            aria-label={formatMessage(t.nameAria, { title: item.title })}
            autoComplete="off"
            inputMode="text"
            data-testid={`public-rsvp-name-input-${item.key}`}
            className="field min-w-0 flex-1 !py-1.5 !text-[12.5px]"
          />
          <button
            type="submit"
            disabled={busy}
            data-testid={`public-rsvp-submit-${item.key}`}
            className="btn-primary shrink-0 !h-9 !px-3 !py-0 !text-[12px] whitespace-nowrap disabled:opacity-55"
          >
            {busy ? t.submitBusy : item.count > 0 ? t.submit : t.submitFirst}
          </button>
        </form>
        {error ? (
          <p
            role="alert"
            data-testid={`public-rsvp-error-${item.key}`}
            className="mt-1.5 text-[11px] font-bold text-rose-600"
          >
            {error}
          </p>
        ) : null}
      </li>
    );
  }

  /* ── 상단 카드에 보여 줄 '다음 정기런·일정'이 없을 때 (참여 체크 꺼짐 · 이번 주 일정 없음) ── */
  if (!nextItem) {
    return (
      <>
        <section
          className="panel flex flex-wrap items-center justify-between gap-2 p-3.5"
          data-testid="shared-calendar-guest-banner"
        >
          <div className="min-w-0">
            <p className="text-[13.5px] font-extrabold text-slate-900">{banner.title}</p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">{banner.description}</p>
          </div>
          {viewer.mode === "member" ? (
            <Link
              href={viewer.roomHref}
              data-testid="shared-calendar-room-link"
              className="btn-primary !h-9 !px-3.5 !py-0 !text-[12.5px]"
            >
              {banner.goRoom}
            </Link>
          ) : viewer.mode === "nonMember" ? (
            <Link
              href={viewer.joinHref}
              data-testid="public-entry-join-crew"
              className="btn-primary !h-9 !px-3.5 !py-0 !text-[12.5px]"
            >
              {et.joinCrewCta}
            </Link>
          ) : (
            <Link
              href={viewer.loginHref}
              data-testid="shared-calendar-login-button"
              className="btn-primary !h-9 !px-3.5 !py-0 !text-[12.5px]"
            >
              {banner.loginAndGo}
            </Link>
          )}
        </section>

        <section
          className="panel p-4 sm:p-5"
          data-testid="public-rsvp-panel"
          data-rsvp-enabled={enabled ? "true" : "false"}
        >
          <p
            data-testid={enabled ? "public-rsvp-empty" : "public-rsvp-disabled"}
            className="rounded-xl border border-dashed border-sky-200 bg-sky-50/50 px-3.5 py-4 text-center text-[12px] font-semibold text-slate-500"
          >
            {enabled ? t.empty : t.disabled}
          </p>
        </section>

        {children}
      </>
    );
  }

  /* ── 상단 히어로: 다음 정기런·일정 1건 + 원탭 참석 ── */
  const heroMeta = nextItem.eventType ? crewEventTypeMeta(nextItem.eventType) : null;
  const heroRel = entryRelativeDay(nextItem.occurrenceDate, todayKey, locale);
  const heroDate = entryDateLabel(nextItem.occurrenceDate, locale);
  const heroWhen = nextItem.startTime ? `${heroDate} ${nextItem.startTime}` : heroDate;
  const heroTitle = (nextItem.title ?? "").trim();
  const heroShowTitle = Boolean(heroTitle) && !(nextItem.isRegularRun && heroTitle === "정기런");
  const heroTarget = [nextItem.distance, nextItem.pace].filter(Boolean).join(" · ");
  const heroOwned = nextItem.rsvps.find((entry) => entry.owned) ?? null;
  const heroBusy = busyKey === nextItem.key;
  const heroError = errors[nextItem.key];
  const heroCountText = formatEntryAttendees(nextItem.count, locale);
  const heroShowForm = heroAskName || (nicknameLoaded && !savedNickname);
  const showSticky = viewer.mode !== "member" && !heroInView;

  function handleHeroOneTap() {
    if (!nextItem || heroBusy) return;
    void join(nextItem, savedNickname ?? "");
  }

  function openHeroNameForm() {
    setHeroName(savedNickname ?? "");
    setHeroAskName(true);
    requestAnimationFrame(() => {
      heroRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => heroInputRef.current?.focus(), 220);
    });
  }

  return (
    <>
      <section
        ref={heroRef}
        className="panel relative overflow-hidden p-4 sm:p-5"
        data-testid="public-rsvp-panel"
        data-rsvp-enabled="true"
        data-hero-key={nextItem.key}
      >
        <div className="pointer-events-none absolute -top-16 -right-14 h-40 w-40 rounded-full bg-blue-100/70 blur-3xl" />
        <div className="relative">
          <div className="flex items-start justify-between gap-2">
            <p
              data-testid="public-entry-crew-name"
              className="min-w-0 truncate text-[13px] font-extrabold tracking-tight text-blue-700"
            >
              {crewName}
            </p>
            <span
              data-testid="public-rsvp-total"
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-700"
            >
              {locale === "ko" ? (
                <>
                  이번 주 참여 <b className="tabular-nums">{totalCount}</b>명
                </>
              ) : (
                formatMessage(t.total, { count: totalCount })
              )}
            </span>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {nextItem.isRegularRun ? (
              <span
                data-testid="public-entry-kind"
                className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-700"
              >
                {t.regularRunBadge}
              </span>
            ) : heroMeta ? (
              <span
                data-testid="public-entry-kind"
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-extrabold ${heroMeta.chipClass}`}
              >
                {heroMeta.label}
              </span>
            ) : null}
            {heroRel ? (
              <span
                data-testid="public-entry-relative-day"
                className="rounded-full bg-blue-600 px-2 py-0.5 text-[10.5px] font-extrabold text-white"
              >
                {heroRel}
              </span>
            ) : null}
          </div>

          <h2
            data-testid="public-entry-when"
            className="mt-2 text-[19px] leading-snug font-extrabold tracking-tight tabular-nums text-slate-900"
          >
            {heroWhen}
          </h2>
          {heroShowTitle ? (
            <p
              data-testid="public-entry-title"
              className="mt-0.5 text-[14px] leading-snug font-bold break-keep text-slate-800"
            >
              {heroTitle}
            </p>
          ) : null}

          {nextItem.location || heroTarget ? (
            <p
              data-testid="public-entry-meta"
              className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12.5px] font-semibold text-slate-600"
            >
              {nextItem.location ? (
                <span data-testid="public-entry-location">📍 {nextItem.location}</span>
              ) : null}
              {heroTarget ? <span data-testid="public-entry-target">🎯 {heroTarget}</span> : null}
            </p>
          ) : null}

          <div className="mt-2.5" data-testid="public-entry-attendees">
            <span
              data-testid="public-entry-count"
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11.5px] font-extrabold text-emerald-700"
            >
              {heroCountText || et.attendeesNone}
            </span>
            {/* 참석자 닉네임 칩 — 내 것이면 [나]·✕ 취소, 운영진은 아무나 ✕ 삭제 */}
            <div className="mt-1.5" data-testid="public-entry-roster">
              {nextItem.rsvps.length === 0 ? (
                <p className="text-[11px] font-semibold text-slate-400">{t.noRsvps}</p>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {nextItem.rsvps.map((entry) => (
                    <span
                      key={entry.id}
                      data-testid={`public-rsvp-entry-${entry.id}`}
                      data-owned={entry.owned ? "true" : "false"}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                        entry.owned
                          ? "border-blue-300 bg-blue-50 text-blue-700"
                          : "border-sky-100 bg-slate-50 text-slate-700"
                      }`}
                    >
                      {entry.nickname}
                      {entry.owned ? <span className="text-[9.5px] font-extrabold text-blue-500">{t.me}</span> : null}
                      {entry.owned || canManage ? (
                        <button
                          type="button"
                          disabled={heroBusy}
                          onClick={() => void removeEntry(nextItem, entry)}
                          aria-label={
                            entry.owned
                              ? formatMessage(t.cancelAria, { name: entry.nickname })
                              : formatMessage(t.adminDeleteAria, { name: entry.nickname })
                          }
                          data-testid={entry.owned ? "public-entry-rsvp-cancel" : "public-rsvp-admin-delete"}
                          className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                        >
                          ✕
                        </button>
                      ) : null}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 원탭 참석 · 가입 전환 CTA */}
          {viewer.mode === "member" ? (
            <Link
              href={viewer.roomHref}
              data-testid="shared-calendar-room-link"
              className="btn-primary mt-3.5 flex !h-12 w-full items-center justify-center !py-0 !text-[14px]"
            >
              {banner.goRoom}
            </Link>
          ) : heroOwned ? (
            <div
              data-testid="public-entry-joined"
              className="mt-3.5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5"
            >
              <p className="min-w-0 flex-1 text-[13px] font-extrabold break-keep text-emerald-700">
                {formatMessage(et.joinedDone, { name: heroOwned.nickname })}
              </p>
              <button
                type="button"
                disabled={heroBusy}
                onClick={() => void removeEntry(nextItem, heroOwned)}
                data-testid="public-entry-cancel"
                className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-emerald-300 bg-white px-2.5 text-[11.5px] font-bold whitespace-nowrap text-emerald-700 transition hover:border-emerald-400 hover:bg-emerald-100 disabled:opacity-50"
              >
                {heroBusy ? t.submitBusy : et.cancel}
              </button>
            </div>
          ) : heroShowForm ? (
            <form
              className="mt-3.5"
              data-testid="public-entry-name-form"
              onSubmit={(e) => {
                e.preventDefault();
                void join(nextItem, heroName);
              }}
            >
              <div className="flex items-center gap-1.5">
                <input
                  ref={heroInputRef}
                  value={heroName}
                  onChange={(e) => {
                    setHeroName(e.target.value);
                    clearError(nextItem.key);
                  }}
                  maxLength={RSVP_NICKNAME_MAX}
                  placeholder={t.namePlaceholder}
                  aria-label={formatMessage(t.nameAria, { title: nextItem.title })}
                  autoComplete="name"
                  inputMode="text"
                  data-testid="public-entry-name-input"
                  className="field min-w-0 flex-1 !h-12 !text-[14px]"
                />
                <button
                  type="submit"
                  disabled={heroBusy}
                  data-testid="public-entry-join"
                  className="btn-primary shrink-0 !h-12 !px-4 !py-0 !text-[13.5px] whitespace-nowrap disabled:opacity-55"
                >
                  {heroBusy ? t.submitBusy : et.joinCta}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed font-semibold text-slate-500">
                {et.nicknameOnceHint}
              </p>
            </form>
          ) : (
            <>
              <button
                type="button"
                disabled={heroBusy}
                onClick={handleHeroOneTap}
                data-testid="public-entry-join"
                className="btn-primary mt-3.5 !h-12 w-full !py-0 !text-[14.5px] disabled:opacity-55"
              >
                {heroBusy ? t.submitBusy : et.joinCta}
              </button>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-[11px] font-semibold text-slate-500">
                  {savedNickname ? formatMessage(et.attendingAs, { name: savedNickname }) : ""}
                </p>
                <button
                  type="button"
                  onClick={openHeroNameForm}
                  data-testid="public-entry-change-name"
                  className="shrink-0 text-[11px] font-bold whitespace-nowrap text-blue-600 underline-offset-2 hover:underline"
                >
                  {et.changeName}
                </button>
              </div>
            </>
          )}

          {heroError ? (
            <p
              role="alert"
              data-testid="public-entry-error"
              className="mt-1.5 text-[11.5px] font-bold text-rose-600"
            >
              {heroError}
            </p>
          ) : null}

          {viewer.mode === "guest" ? (
            <>
              <Link
                href={viewer.signupHref}
                data-testid="public-entry-signup"
                className="mt-2 flex h-11 w-full items-center justify-center rounded-xl border border-sky-200 bg-white text-[12.5px] font-extrabold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
              >
                {et.signupCta}
              </Link>
              {/* 기존 크루원이 새 기기·브라우저로 열었을 때 — 로그인 후 보던 날짜·일정 그대로 크루방 캘린더로 복귀 */}
              <Link
                href={viewer.loginHref}
                data-testid="public-entry-login"
                className="mt-1.5 flex h-9 w-full items-center justify-center rounded-xl text-[11.5px] font-bold text-slate-500 transition hover:bg-sky-50 hover:text-blue-700"
              >
                {et.loginCta}
              </Link>
            </>
          ) : viewer.mode === "nonMember" ? (
            <Link
              href={viewer.joinHref}
              data-testid="public-entry-join-crew"
              className="mt-2 flex h-11 w-full items-center justify-center rounded-xl border border-sky-200 bg-white text-[12.5px] font-extrabold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
            >
              {et.joinCrewCta}
            </Link>
          ) : null}

          <p className="mt-2.5 text-[10.5px] leading-relaxed font-semibold text-slate-400">
            {et.privacyNote}
          </p>
          {canManage ? (
            <p
              data-testid="public-rsvp-admin-hint"
              className="mt-1 text-[11px] font-bold text-blue-600"
            >
              {t.adminHint}
            </p>
          ) : null}
        </div>
      </section>

      {/* 이번 주 다른 일정 — 날짜 상자 · 명단 · 이름 입력으로 자세히 남기기 */}
      {otherItems.length > 0 ? (
        <section className="panel p-4 sm:p-5" data-testid="public-rsvp-other">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-extrabold tracking-tight text-slate-900">{et.moreHeading}</h2>
            <span className="text-[11px] font-bold text-slate-400">
              {locale === "ko" ? `${formatShortDate(from)} ~ ${formatShortDate(to)}` : `${formatShortDate(from)} ~ ${formatShortDate(to)}`}
            </span>
          </div>
          <ul className="mt-3 space-y-2.5" data-testid="public-rsvp-list">
            {otherItems.map((item) => renderItemCard(item))}
          </ul>
        </section>
      ) : null}

      {children}

      {/* 하단 고정 바 — 히어로가 화면 밖으로 밀렸을 때도 [🙋 참석하기] 한 탭 (크루원은 크루방 링크가 있어 숨김) */}
      {showSticky ? (
        <div
          className="sticky bottom-3 z-40 mx-auto w-full max-w-md"
          data-testid="public-entry-sticky"
        >
          <div className="flex items-center gap-2 rounded-2xl border border-blue-100 bg-white/95 p-2 pl-3.5 shadow-[0_14px_34px_-14px_rgba(37,99,235,0.55)] backdrop-blur">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-extrabold tabular-nums text-slate-900">
                {heroWhen}
                {nextItem.location ? ` · ${nextItem.location}` : ""}
              </p>
              <p className="truncate text-[10.5px] font-bold text-blue-600">
                {heroCountText || crewName}
              </p>
            </div>
            {heroOwned ? (
              <span
                data-testid="public-entry-sticky-joined"
                className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-[12px] font-extrabold whitespace-nowrap text-emerald-700"
              >
                {et.stickyJoined}
              </span>
            ) : (
              <button
                type="button"
                disabled={heroBusy}
                onClick={() => {
                  if (heroShowForm) openHeroNameForm();
                  else handleHeroOneTap();
                }}
                data-testid="public-entry-sticky-join"
                className="btn-primary !h-10 shrink-0 !px-3.5 !py-0 !text-[12.5px] whitespace-nowrap disabled:opacity-55"
              >
                {heroBusy ? t.submitBusy : et.stickyJoin}
              </button>
            )}
          </div>
        </div>
      ) : null}

      {toast ? (
        <div
          className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4"
          role="status"
          aria-live="polite"
        >
          <div
            data-testid="public-rsvp-toast"
            className="toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-emerald-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold break-keep text-balance text-emerald-700 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
          >
            {toast}
          </div>
        </div>
      ) : null}
    </>
  );
}
