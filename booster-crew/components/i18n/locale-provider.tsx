"use client";

import { createContext, useContext, type ReactNode } from "react";

import { useCountryPreference } from "@/components/global/country-globe-switcher";
import { DEFAULT_COUNTRY, getLocaleFromCountry, type CountryCode, type CountryLocale } from "@/lib/i18n/countries";
import { getMessages, type Messages } from "@/lib/i18n/messages";

/**
 * 🌍 클라이언트 로케일 컨텍스트 — (site) 레이아웃이 쿠키(crewone_country) 기준 초기 국가를 내려준다.
 *  · useCountryPreference 를 그대로 써서 지구본 스위처·로그인 폼과 CustomEvent 로 즉시 동기화되고
 *    국가를 바꾸면 쿠키·localStorage 저장 + router.refresh() 로 서버 컴포넌트까지 다시 그린다.
 *  · Provider 밖에서 useI18n() 을 부르면 기본 KR(한국어)으로 안전하게 동작한다.
 */
export type LocaleContextValue = {
  country: CountryCode;
  locale: CountryLocale;
  m: Messages;
  setCountry: (next: CountryCode) => void;
};

const FALLBACK: LocaleContextValue = {
  country: DEFAULT_COUNTRY,
  locale: "ko",
  m: getMessages("ko"),
  setCountry: () => {},
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ initialCountry, children }: { initialCountry: CountryCode; children: ReactNode }) {
  const { country, setCountry } = useCountryPreference(initialCountry);
  const locale = getLocaleFromCountry(country);
  const value: LocaleContextValue = { country, locale, m: getMessages(locale), setCountry };
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useI18n(): LocaleContextValue {
  return useContext(LocaleContext) ?? FALLBACK;
}
