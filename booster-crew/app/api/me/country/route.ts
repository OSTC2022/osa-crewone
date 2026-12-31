import { jsonError, jsonOk, readJsonBody, requireSession } from "@/lib/api";
import { getCountry, isCountryCode, normalizeCountryCode, type CountryCode } from "@/lib/i18n/countries";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * POST /api/me/country — 내 언어·국가 설정(KR·SG·MY·PH)을 계정에 best-effort 로 저장한다.
 *  · 실제 화면 언어 전환은 브라우저 쿠키(crewone_country) + localStorage 가 담당하므로,
 *    여기 저장이 실패해도(예: 069 마이그레이션의 country·time_zone 컬럼 미적용) 화면은 정상 동작한다.
 *  · 응답: { ok: true, country, persisted: boolean }
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const body = await readJsonBody(request);
  const raw = String(body.country ?? "").trim().toUpperCase();
  if (!isCountryCode(raw)) {
    return jsonError("country must be one of KR, SG, MY, PH");
  }
  const country: CountryCode = normalizeCountryCode(raw);
  const timeZone = getCountry(country).timeZone;

  try {
    const { error } = await getDb()
      .from("crew_members")
      .update({ country, time_zone: timeZone, updated_at: new Date().toISOString() })
      .eq("id", auth.session.member.id);
    if (error) {
      // 069_global_country_signup.sql 미적용(컬럼 없음) 등 — 이 기기 쿠키 저장만으로 동작하도록 조용히 성공 처리
      console.warn("[me/country] skipped:", error.message);
      return jsonOk({ country, timeZone, persisted: false });
    }
    return jsonOk({ country, timeZone, persisted: true });
  } catch (err) {
    console.warn("[me/country] failed:", err instanceof Error ? err.message : String(err));
    return jsonOk({ country, timeZone, persisted: false });
  }
}
