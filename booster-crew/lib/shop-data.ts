import type { SessionContext } from "@/lib/auth";
import { loadSeasonBattleSnapshot } from "@/lib/battle-data";
import { addDaysToDateKey, todayKstDateKey } from "@/lib/kst";
import {
  DEFAULT_SHOP_COUPON_RULES,
  normalizeCouponRules,
  type ShopCouponRules,
  type ShopTierKey,
} from "@/lib/shop";
import { readCrewSiteSetting } from "@/lib/crew-site-settings";
import { getDb } from "@/lib/supabase";
import type { CrewShopProductRow } from "@/lib/types";

export const SHOP_COUPON_RULES_KEY = "shop_coupon_rules";

/** 스토어 상품 목록 (기본: 비노출 제외) */
export async function getShopProducts(includeHidden = false): Promise<CrewShopProductRow[]> {
  try {
    const db = getDb();
    let query = db
      .from("crew_shop_products")
      .select("*")
      .order("is_partner", { ascending: false })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (!includeHidden) query = query.eq("is_hidden", false);
    const { data, error } = await query;
    if (error) {
      console.error("[shop-data] getShopProducts", error.message);
      return [];
    }
    return (data as CrewShopProductRow[]) ?? [];
  } catch (error) {
    console.error("[shop-data] getShopProducts", error instanceof Error ? error.message : error);
    return [];
  }
}

/** 사이트 설정(crew_site_settings)에서 쿠폰 규칙 읽기 */
export async function getShopCouponRules(): Promise<ShopCouponRules> {
  try {
    const res = await readCrewSiteSetting(SHOP_COUPON_RULES_KEY);
    if (!res.ok) {
      console.error("[shop-data] getShopCouponRules", res.error?.message ?? "unavailable");
      return DEFAULT_SHOP_COUPON_RULES;
    }
    const value = res.value;
    return normalizeCouponRules(value ?? DEFAULT_SHOP_COUPON_RULES);
  } catch (error) {
    console.error("[shop-data] getShopCouponRules", error instanceof Error ? error.message : error);
    return DEFAULT_SHOP_COUPON_RULES;
  }
}

export type ShopMemberTier = {
  key: ShopTierKey;
  /** 이번에 받을 수 있는 기본 할인율/코드 (top_crew → topCrewRate, active_member → activeRate) */
  rate: number | null;
  code: string | null;
  memberName: string | null;
  crewName: string | null;
  crewRank: number | null;
  crewCount: number;
  recentKm: number;
  targetKm: number;
  activeDays: number;
  topCrewCount: number;
  topCrewRate: number;
  activeRate: number;
  seasonName: string | null;
};

export function guestShopTier(rules: ShopCouponRules): ShopMemberTier {
  return {
    key: "guest",
    rate: null,
    code: null,
    memberName: null,
    crewName: null,
    crewRank: null,
    crewCount: 0,
    recentKm: 0,
    targetKm: rules.activeKm,
    activeDays: rules.activeDays,
    topCrewCount: rules.topCrewCount,
    topCrewRate: rules.topCrewRate,
    activeRate: rules.activeRate,
    seasonName: null,
  };
}

/**
 * 로그인 회원의 스토어 쿠폰 등급 계산
 *  1) 최근/진행 시즌 대항전 상위 topCrewCount위 크루(기록 0km 초과) → top_crew
 *  2) 최근 activeDays일(KST) 마일리지 합계 ≥ activeKm → active_member
 *  3) 소속 승인 크루 없음 → crewless / 기준 미달 → none
 */
export async function getMemberShopTier(
  session: SessionContext | null,
  rules: ShopCouponRules,
  snapshot?: Awaited<ReturnType<typeof loadSeasonBattleSnapshot>>,
): Promise<ShopMemberTier> {
  if (!session) return guestShopTier(rules);
  const { member, crew } = session;
  const base: ShopMemberTier = {
    ...guestShopTier(rules),
    key: "crewless",
    memberName: member.name,
    crewName: crew?.name ?? null,
  };
  if (!crew || (member.join_status ?? "approved") !== "approved" || (crew.approval_status ?? "approved") !== "approved") {
    return base;
  }

  const today = todayKstDateKey();
  const since = addDaysToDateKey(today, -(rules.activeDays - 1));
  const db = getDb();

  const [snap, logsRes] = await Promise.all([
    snapshot ? Promise.resolve(snapshot) : loadSeasonBattleSnapshot(),
    db
      .from("crew_mileage_logs")
      .select("distance_km")
      .eq("member_id", member.id)
      .gte("activity_date", since)
      .lte("activity_date", today),
  ]);
  const recentKm = Math.round(
    (((logsRes.data as { distance_km: number | string }[] | null) ?? []).reduce(
      (sum, row) => sum + Number(row.distance_km ?? 0),
      0,
    )) * 10,
  ) / 10;

  const ranked = snap.participating.filter((s) => s.totalKm > 0);
  const rankedIdx = ranked.findIndex((s) => s.crew.id === crew.id);
  const crewRank = rankedIdx >= 0 ? rankedIdx + 1 : null;
  const crewCount = ranked.length;

  const common: ShopMemberTier = {
    ...base,
    crewRank,
    crewCount,
    recentKm,
    targetKm: rules.activeKm,
    seasonName: snap.season?.name ?? null,
  };

  if (rules.enabled && crewRank !== null && crewRank <= rules.topCrewCount) {
    return {
      ...common,
      key: "top_crew",
      rate: rules.topCrewRate,
      code: rules.topCrewCode,
    };
  }
  if (rules.enabled && rules.activeKm > 0 && recentKm >= rules.activeKm) {
    return {
      ...common,
      key: "active_member",
      rate: rules.activeRate,
      code: rules.activeCode,
    };
  }
  return { ...common, key: "none" };
}
