import { invalidateCrewSiteSetting, readCrewSiteSetting } from "@/lib/crew-site-settings";
import { getDb } from "@/lib/supabase";

/**
 * 크루원 플랫폼 설정 (crew_site_settings key/value JSONB)
 *  · beta_instant_crew_approval : 베타 테스트 기간 — 새 크루 개설 즉시 정식 승인 (기본값 true = ON)
 *    ON  → 새 크루 approval_status = 'approved' (개설자 owner·approved)
 *    OFF → 기존처럼 첫 신청자 포함 10명이 모일 때까지 approval_status = 'pending'
 *    (크루 코드로 기존 크루에 가입 신청한 크루원은 ON/OFF 무관하게 크루장·운영진 승인 대기)
 */
export const BETA_INSTANT_CREW_APPROVAL_KEY = "beta_instant_crew_approval";
export const BETA_INSTANT_CREW_APPROVAL_DEFAULT = true;

export async function getBetaInstantCrewApproval(): Promise<boolean> {
  try {
    const res = await readCrewSiteSetting(BETA_INSTANT_CREW_APPROVAL_KEY);
    if (!res.ok) {
      const code = res.error?.code ?? "";
      if (code !== "42P01" && code !== "PGRST205" && res.error?.message) {
        console.error("[platform-settings] getBetaInstantCrewApproval", res.error.message);
      }
      return BETA_INSTANT_CREW_APPROVAL_DEFAULT;
    }
    const value = res.value;
    if (value && typeof value === "object") {
      const enabled = (value as { enabled?: unknown }).enabled;
      if (typeof enabled === "boolean") return enabled;
    }
    return BETA_INSTANT_CREW_APPROVAL_DEFAULT;
  } catch (error) {
    console.error(
      "[platform-settings] getBetaInstantCrewApproval failed",
      error instanceof Error ? error.message : error,
    );
    return BETA_INSTANT_CREW_APPROVAL_DEFAULT;
  }
}

export async function setBetaInstantCrewApproval(
  enabled: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const db = getDb();
    const { error } = await db.from("crew_site_settings").upsert(
      {
        key: BETA_INSTANT_CREW_APPROVAL_KEY,
        value: { enabled },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );
    if (error) return { ok: false, error: error.message };
    invalidateCrewSiteSetting(BETA_INSTANT_CREW_APPROVAL_KEY);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "설정을 저장하지 못했습니다." };
  }
}
