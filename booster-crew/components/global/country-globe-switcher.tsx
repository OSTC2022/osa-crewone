"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  COUNTRY_CHANGE_EVENT,
  COUNTRY_COOKIE,
  COUNTRY_LIST,
  COUNTRY_STORAGE_KEY,
  DEFAULT_COUNTRY,
  DEFAULT_GLOBAL_COUNTRY,
  getCountry,
  getCountryLabels,
  isCountryCode,
  type CountryCode,
} from "@/lib/i18n/countries";

const COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // 1년

/** 쿠키(crewone_country) + localStorage 에 국가를 저장한다 (1년 · Path=/) */
export function persistCountryPreference(code: CountryCode) {
  if (typeof document === "undefined") return;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COUNTRY_COOKIE}=${code}; path=/; max-age=${COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  try {
    window.localStorage.setItem(COUNTRY_STORAGE_KEY, code);
  } catch {
    // localStorage 접근 불가 — 쿠키로 계속 동작
  }
}

/** 현재 브라우저에 저장된 국가 쿠키 — 없으면 null */
function readCountryCookie(): CountryCode | null {
  if (typeof document === "undefined") return null;
  const match = /(?:^|;\s*)crewone_country=([^;]+)/.exec(document.cookie);
  if (!match) return null;
  const value = decodeURIComponent(match[1]).trim().toUpperCase();
  return isCountryCode(value) ? value : null;
}

/**
 * 국가 상태 훅 — 같은 화면의 여러 스위처(헤더 + 로그인 폼)가 CustomEvent 로 즉시 동기화된다.
 *  · initial 은 서버(쿠키 crewone_country)에서 내려주는 초기 국가 — 없으면 KR.
 *  · 쿠키 없는 첫 방문자가 /en 에 오면 KR 을 쿠키에 심지 않고 기본 글로벌 국가(SG)로 취급한다.
 */
export function useCountryPreference(initial?: CountryCode) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const [country, setCountryState] = useState<CountryCode>(initial ?? DEFAULT_COUNTRY);

  useEffect(() => {
    const isEnglishLanding = pathname === "/en" || pathname.startsWith("/en/");
    const cookieValue = readCountryCookie();
    // ?country=SG 로 들어온 경우처럼 서버 초기값이 쿠키와 다르면 쿠키·localStorage 를 맞추고
    //  · 다른 스위처(헤더 지구본)에도 알린다 — 헤더 리스너가 붙은 뒤 실행되도록 다음 틱에 보낸다.
    let timer: number | undefined;
    if (isEnglishLanding && cookieValue === null && (!initial || initial === DEFAULT_COUNTRY)) {
      // 🌍 쿠키 없는 첫 방문자가 /en 에 들어온 경우 — 서버 기본값 KR 을 쿠키에 박지 않고
      //    기본 글로벌 국가로 표시한다(한국어 KR 로그인·가입으로 떨어지는 것 방지).
      timer = window.setTimeout(() => setCountryState(DEFAULT_GLOBAL_COUNTRY), 0);
    } else if (initial && cookieValue !== initial) {
      persistCountryPreference(initial);
      timer = window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent<CountryCode>(COUNTRY_CHANGE_EVENT, { detail: initial }));
      }, 0);
    }
    function onSync(event: Event) {
      const detail = (event as CustomEvent<unknown>).detail;
      if (isCountryCode(detail)) setCountryState(detail);
    }
    window.addEventListener(COUNTRY_CHANGE_EVENT, onSync);
    return () => {
      window.removeEventListener(COUNTRY_CHANGE_EVENT, onSync);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [initial, pathname]);

  const setCountry = useCallback(
    (next: CountryCode) => {
      persistCountryPreference(next);
      window.dispatchEvent(new CustomEvent<CountryCode>(COUNTRY_CHANGE_EVENT, { detail: next }));
      setCountryState(next);
      // 서버 컴포넌트(헤더·홈·광장 등)도 새 언어·국가로 즉시 다시 그린다
      router.refresh();
    },
    [router],
  );

  return { country, setCountry };
}

function GlobeIcon({ className = "h-[17px] w-[17px]" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3c2.4 2.6 3.7 5.6 3.7 9s-1.3 6.4-3.7 9c-2.4-2.6-3.7-5.6-3.7-9S9.6 5.6 12 3z" />
    </svg>
  );
}

export function CountryGlobeSwitcher({
  country,
  onChange,
  className = "",
  compact = false,
  iconOnly = false,
}: {
  /** 현재 국가 — 주지 않으면 자체적으로 쿠키·localStorage 상태를 유지 */
  country?: CountryCode;
  onChange?: (next: CountryCode) => void;
  className?: string;
  /** 헤더용 컴팩트 버튼 (높이 36px) */
  compact?: boolean;
  /** 좁은 모바일 헤더용 — 지구본 + 국기만 (국가 코드·화살표 숨김, 390px 가로 넘침 방지) */
  iconOnly?: boolean;
}) {
  const own = useCountryPreference(country);
  const current = country ?? own.country;
  const setCurrent = onChange ?? own.setCountry;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocPointer(e: MouseEvent | TouchEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocPointer);
    document.addEventListener("touchstart", onDocPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocPointer);
      document.removeEventListener("touchstart", onDocPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const cfg = getCountry(current);
  const labels = getCountryLabels(current);
  const currentLocale = cfg.locale;

  function choose(next: CountryCode) {
    setOpen(false);
    if (next === current) return;
    setCurrent(next);
  }

  return (
    <div ref={rootRef} className={`relative inline-flex ${className}`}>
      <button
        type="button"
        data-testid="country-globe-switcher"
        data-country={current}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${labels.countrySwitcherLabel}: ${cfg.flag} ${current}`}
        title={labels.countrySwitcherLabel}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center rounded-full border border-sky-200/90 bg-white text-slate-700 shadow-sm transition-colors hover:border-sky-300 hover:bg-sky-50 active:bg-sky-100 ${
          iconOnly ? "h-9 gap-1 px-2 text-[12px]" : compact ? "h-9 gap-1.5 px-2.5 text-[12px]" : "h-9 gap-1.5 px-3 text-[12.5px]"
        } font-bold`}
      >
        <GlobeIcon className={iconOnly || compact ? "h-[17px] w-[17px] text-blue-600" : "h-[18px] w-[18px] text-blue-600"} />
        <span className="text-[15px] leading-none" aria-hidden="true">
          {cfg.flag}
        </span>
        {iconOnly ? null : (
          <>
            <span className="leading-none tracking-wide">{current}</span>
            <span
              className={`text-[9px] leading-none text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}
              aria-hidden="true"
            >
              ▼
            </span>
          </>
        )}
      </button>

      {open ? (
        <div
          role="listbox"
          data-testid="country-globe-menu"
          aria-label={labels.chooseCountry}
          className="absolute right-0 top-full z-50 mt-2 w-[248px] overflow-hidden rounded-2xl border border-sky-100 bg-white p-1.5 shadow-[0_22px_48px_-18px_rgba(37,99,235,0.45)]"
        >
          <div className="px-2.5 pb-1.5 pt-1 text-[10.5px] font-extrabold tracking-wide text-slate-400">
            🌐 {labels.chooseCountry}
          </div>
          {COUNTRY_LIST.map((c) => {
            const active = c.code === current;
            const name = currentLocale === "ko" ? c.nameKo : c.name;
            return (
              <button
                key={c.code}
                type="button"
                role="option"
                aria-selected={active}
                data-testid={`country-option-${c.code}`}
                onClick={() => choose(c.code)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                  active ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-sky-50"
                }`}
              >
                <span className="text-[20px] leading-none" aria-hidden="true">
                  {c.flag}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-extrabold leading-tight">{name}</span>
                  <span className="block text-[10.5px] font-semibold leading-tight text-slate-400">
                    {c.code} · {c.dialCode} · {c.timeZone.replace("Asia/", "").replace(/_/g, " ")}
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
      ) : null}
    </div>
  );
}
