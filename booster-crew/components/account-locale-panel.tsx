"use client";

import { useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { COUNTRY_LIST, type CountryCode } from "@/lib/i18n/countries";
import { formatMessage } from "@/lib/i18n/messages";

/**
 * /account — 🌐 언어 · 국가 설정 패널 (Batch 1)
 *  · 한국(KR) = 한국어, 싱가포르(SG) · 말레이시아(MY) · 필리핀(PH) = English
 *  · 저장하면 crewone_country 쿠키 + localStorage 즉시 반영(CustomEvent → 헤더·전체 UI 리렌더 + router.refresh())
 *  · 로그인 회원이면 POST /api/me/country 로 계정에도 best-effort 저장(069 컬럼 미적용·실패해도 이 기기에서는 정상 동작)
 */
export function AccountLocalePanel() {
  const { country, locale, m, setCountry } = useI18n();
  const t = m.accountLocale;
  const [draft, setDraft] = useState<CountryCode>(country);
  const [syncedCountry, setSyncedCountry] = useState<CountryCode>(country);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 서버가 새 국가로 다시 그려지면(다른 기기·다른 스위처에서 변경) 선택값도 맞춘다 — effect 대신 렌더 중 상태 조정
  if (syncedCountry !== country) {
    setSyncedCountry(country);
    setDraft(country);
  }

  function optionLabel(code: CountryCode, name: string): string {
    if (code === "KR") return locale === "en" ? t.optionKrEn : t.optionKr;
    return formatMessage(t.optionGlobal, { name, code });
  }

  async function onSave() {
    if (busy || draft === country) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    // 1) 이 기기에 즉시 적용 (쿠키·localStorage·CustomEvent·router.refresh)
    setCountry(draft);
    // 2) 계정에도 best-effort 저장 — 069 마이그레이션 전이거나 실패해도 화면은 정상 동작
    try {
      const res = await fetch("/api/me/country", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ country: draft }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; persisted?: boolean } | null;
      if (res.ok && data?.ok === true && data.persisted === true) setNotice(t.saved);
      else setNotice(t.savedLocalOnly);
    } catch {
      setNotice(t.savedLocalOnly);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      id="account-locale"
      data-testid="account-locale-panel"
      data-country={country}
      className="panel scroll-mt-20 p-4 sm:p-5"
      aria-labelledby="account-locale-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="account-locale-title" className="text-[15px] font-extrabold tracking-tight text-slate-900">
            {t.title}
          </h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">{t.description}</p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-700">
          {t.currentLabel} · {country === "KR" ? "🇰🇷 KR" : `${COUNTRY_LIST.find((c) => c.code === country)?.flag ?? ""} ${country}`}
        </span>
      </div>

      <div
        className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2"
        role="radiogroup"
        aria-label={t.ariaGroup}
      >
        {COUNTRY_LIST.map((c) => {
          const active = draft === c.code;
          return (
            <button
              key={c.code}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`account-locale-option-${c.code}`}
              data-selected={active ? "true" : "false"}
              onClick={() => {
                setDraft(c.code);
                setNotice(null);
                setError(null);
              }}
              className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-left transition-colors ${
                active
                  ? "border-blue-500 bg-blue-50 text-blue-800 ring-1 ring-blue-200"
                  : "border-sky-100 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50"
              }`}
            >
              <span className="text-[22px] leading-none" aria-hidden="true">
                {c.flag}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-extrabold leading-tight">
                  {optionLabel(c.code, c.name)}
                </span>
                <span className="block truncate text-[10.5px] font-semibold leading-tight text-slate-400">
                  {c.code === "KR"
                    ? t.optionKrSub
                    : formatMessage(t.optionGlobalSubEn, { timeZone: c.timeZone.replace(/_/g, " ") })}
                </span>
              </span>
              {active ? (
                <span className="shrink-0 text-[12px] font-extrabold text-blue-600" aria-hidden="true">
                  ✓
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="account-locale-save"
          disabled={busy || draft === country}
          onClick={() => void onSave()}
          className="btn-primary !h-9 !px-4 !py-0 !text-[12.5px] disabled:opacity-50"
        >
          {busy ? t.saving : t.save}
        </button>
        <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-slate-400">{t.note}</p>
      </div>

      {notice ? (
        <p
          role="status"
          data-testid="account-locale-toast"
          className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11.5px] font-bold text-emerald-700"
        >
          {notice}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          data-testid="account-locale-error"
          className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] font-bold text-rose-700"
        >
          {error}
        </p>
      ) : null}
    </section>
  );
}
