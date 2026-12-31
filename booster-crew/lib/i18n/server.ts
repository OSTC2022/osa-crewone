import { cookies } from "next/headers";

import {
  COUNTRY_COOKIE,
  getLocaleFromCountry,
  normalizeCountryCode,
  type CountryCode,
  type CountryLocale,
} from "@/lib/i18n/countries";
import { getMessages, type Messages } from "@/lib/i18n/messages";

/**
 * 서버 컴포넌트용 로케일 헬퍼 (Server Component · Route Handler 전용)
 *  · crewone_country 쿠키(없으면 KR) → CountryCode → Locale(ko/en) → Messages
 *  · 클라이언트 컴포넌트에서는 components/i18n/locale-provider.tsx 의 useI18n() 을 쓴다.
 */

export async function getRequestCountry(): Promise<CountryCode> {
  const store = await cookies();
  return normalizeCountryCode(store.get(COUNTRY_COOKIE)?.value);
}

export async function getRequestLocale(): Promise<CountryLocale> {
  return getLocaleFromCountry(await getRequestCountry());
}

export async function getRequestMessages(): Promise<Messages> {
  return getMessages(await getRequestLocale());
}
