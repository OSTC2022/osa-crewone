"use client";

import { useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import {
  getSwitcherRegion,
  resolveSwitcherCountry,
  SWITCHER_REGION_LIST,
  SWITCHER_REGION_META,
  switcherRegionLabel,
  switcherRegionSub,
  type CountryCode,
  type SwitcherRegion,
} from "@/lib/i18n/countries";

/**
 * /account — 🌐 언어 설정 패널 (🇰🇷 한국 / 🌏 Global 2분류)
 *  · 화면에는 「한국(KO)」와 「Global(EN)」 딱 2개만 보여 준다 — 나라가 늘어도 선택지가 늘지 않는다.
 *  · 저장값은 기존 국가 코드 그대로다 — PH·SG·MY 쿠키가 있으면 Global 은 그 값을 유지하고,
 *    한국에서 Global 로 바꾸면 안전한 영문 기본값(SG)을 쓴다(DB country·time_zone·메신저·전화번호 분기 무손상).
 *  · 저장하면 crewone_country 쿠키 + localStorage 즉시 반영(CustomEvent → 헤더·전체 UI 리렌더 + router.refresh())
 *  · 로그인 회원이면 POST /api/me/country 로 계정에도 best-effort 저장(069 컬럼 미적용·실패해도 이 기기에서는 정상 동작)
 */
export function AccountLocalePanel() {
  const { country, locale, m, setCountry } = useI18n();
  const t = m.accountLocale;
  const region = getSwitcherRegion(country);
  const [draftRegion, setDraftRegion] = useState<SwitcherRegion>(region);
  const [syncedRegion, setSyncedRegion] = useState<SwitcherRegion>(region);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 서버가 새 국가로 다시 그려지면(다른 기기·다른 스위처에서 변경) 선택값도 맞춘다 — effect 대신 렌더 중 상태 조정
  if (syncedRegion !== region) {
    setSyncedRegion(region);
    setDraftRegion(region);
  }

  // 2분류 선택 → 실제 저장할 국가 코드 (Global 은 현재 해외 국가 유지, 없으면 SG)
  const draftCountry: CountryCode = resolveSwitcherCountry(draftRegion, country);
  const currentMeta = SWITCHER_REGION_META[region];

  async function onSave() {
    if (busy || draftCountry === country) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    // 1) 이 기기에 즉시 적용 (쿠키·localStorage·CustomEvent·router.refresh)
    setCountry(draftCountry);
    // 2) 계정에도 best-effort 저장 — 069 마이그레이션 전이거나 실패해도 화면은 정상 동작
    try {
      const res = await fetch("/api/me/country", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ country: draftCountry }),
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
      data-region={region}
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
          {t.currentLabel} · {currentMeta.flag} {switcherRegionLabel(region, locale)}
        </span>
      </div>

      <div
        className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2"
        role="radiogroup"
        aria-label={t.ariaGroup}
      >
        {SWITCHER_REGION_LIST.map((opt) => {
          const active = draftRegion === opt.region;
          return (
            <button
              key={opt.region}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`account-locale-option-${opt.region}`}
              data-selected={active ? "true" : "false"}
              onClick={() => {
                setDraftRegion(opt.region);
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
                {opt.flag}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[12.5px] font-extrabold leading-tight">
                    {switcherRegionLabel(opt.region, locale)}
                  </span>
                  <span
                    className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[9.5px] font-extrabold leading-none ${
                      active ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {opt.badge}
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-[10.5px] font-semibold leading-tight text-slate-400">
                  {switcherRegionSub(opt.region, locale)}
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
          disabled={busy || draftCountry === country}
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
