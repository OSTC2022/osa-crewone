"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { CALENDAR_WEEKDAY_LABELS, crewEventTypeMeta } from "@/lib/crew-events";
import {
  GUEST_KEY_HEADER,
  GUEST_KEY_STORAGE,
  RSVP_NICKNAME_MAX,
  validateRsvpNickname,
  type PublicRsvpEntry,
  type PublicRsvpItem,
} from "@/lib/crew-rsvp";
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
 * 공개 캘린더(/cal/{token}) — 이번 주 정기런·크루 일정 비로그인 간편 참여 체크(RSVP)
 *  · 이름(닉네임)만 입력하면 참여 체크 완료 · 현재 참여 인원과 닉네임 목록을 바로 확인
 *  · 내가 남긴 항목은 ✕ 로 취소(브라우저 확인 키) · 크루 운영진(canManage)은 아무 항목이나 삭제 가능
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
}) {
  const { locale, m } = useI18n();
  const t = m.rsvp;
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
  const toastTimerRef = useRef<number | null>(null);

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

  function clearError(key: string) {
    setErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function join(item: PublicRsvpItem) {
    if (busyKey) return;
    const check = validateRsvpNickname(drafts[item.key] ?? "");
    if (!check.ok) {
      setErrors((prev) => ({ ...prev, [item.key]: check.error }));
      return;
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
      setDrafts((prev) => ({ ...prev, [item.key]: "" }));
      showToast(formatMessage(t.toastJoined, { name: check.value, date: formatShortDate(item.occurrenceDate) }));
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        [item.key]: err instanceof Error ? err.message : t.errorJoinShort,
      }));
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

  return (
    <section
      className="panel relative overflow-hidden p-4 sm:p-5"
      data-testid="public-rsvp-panel"
      data-rsvp-enabled={enabled ? "true" : "false"}
    >
      <div className="pointer-events-none absolute -top-16 -right-14 h-40 w-40 rounded-full bg-emerald-100/60 blur-3xl" />
      <div className="relative flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[16px] font-extrabold tracking-tight text-slate-900 sm:text-[17px]">
            {t.heading}
          </h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">
            {locale === "ko" ? (
              <>
                {formatShortDate(from)} ~ {formatShortDate(to)} · {crewName} 정기런·일정에{" "}
                <b className="font-extrabold text-slate-700">이름(닉네임)만</b> 남기면 참여 체크 완료!
                <br className="hidden sm:block" /> 로그인 없이 볼 수 있고, 전화번호 같은 개인정보는 받지 않아요.
              </>
            ) : (
              <>
                {formatMessage(t.intro, {
                  from: formatShortDate(from),
                  to: formatShortDate(to),
                  crew: crewName,
                })}
                <br className="hidden sm:block" /> {t.introSub}
              </>
            )}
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
        {enabled ? (
          <span
            data-testid="public-rsvp-total"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11.5px] font-extrabold text-emerald-700"
          >
            {locale === "ko" ? (
              <>
                이번 주 참여 <b className="tabular-nums">{totalCount}</b>명
              </>
            ) : (
              formatMessage(t.total, { count: totalCount })
            )}
          </span>
        ) : null}
      </div>

      {!enabled ? (
        <p
          data-testid="public-rsvp-disabled"
          className="relative mt-3 rounded-xl border border-dashed border-sky-200 bg-sky-50/50 px-3.5 py-4 text-center text-[12px] font-semibold text-slate-500"
        >
          {t.disabled}
        </p>
      ) : items.length === 0 ? (
        <p
          data-testid="public-rsvp-empty"
          className="relative mt-3 rounded-xl border border-dashed border-sky-200 bg-sky-50/50 px-3.5 py-4 text-center text-[12px] font-semibold text-slate-500"
        >
          {t.empty}
        </p>
      ) : (
        <ul className="relative mt-3 space-y-2.5" data-testid="public-rsvp-list">
          {items.map((item) => {
            const meta = item.eventType ? crewEventTypeMeta(item.eventType) : null;
            const date = dateLabel(item.occurrenceDate, todayKey, weekdayLabels);
            const busy = busyKey === item.key;
            const error = errors[item.key];
            const draft = drafts[item.key] ?? "";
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
                    {item.startTime || item.location ? (
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] font-semibold text-slate-600">
                        {item.startTime ? <span>🕐 {item.startTime}</span> : null}
                        {item.location ? <span>📍 {item.location}</span> : null}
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
                    void join(item);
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
          })}
        </ul>
      )}

      {toast ? (
        <div
          className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4"
          role="status"
          aria-live="polite"
        >
          <div
            data-testid="public-rsvp-toast"
            className="toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-emerald-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold text-emerald-700 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
          >
            {toast}
          </div>
        </div>
      ) : null}
    </section>
  );
}
