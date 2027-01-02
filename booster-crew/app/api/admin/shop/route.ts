import { revalidatePath } from "next/cache";

import { jsonError, jsonOk, num, readJsonBody, requireSession, str } from "@/lib/api";
import { isPlatformAdmin } from "@/lib/auth";
import {
  isCouponCondition,
  isSafeHttpUrl,
  isShopCategory,
  normalizeCouponRules,
} from "@/lib/shop";
import { SHOP_COUPON_RULES_KEY } from "@/lib/shop-data";
import { OFFICIAL_BANK_SETTING_KEY } from "@/lib/shop-store-server";
import { invalidateCrewSiteSetting } from "@/lib/crew-site-settings";
import { getDb } from "@/lib/supabase";
import type { CrewShopProductRow } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * 크루원 스토어 운영자 관리 (플랫폼 관리자 전용)
 *  · action=saveProduct     { id?, name, brand, category, summary, description, priceText, imageUrl, emoji,
 *                             purchaseUrl, purchaseLabel, isPartner, isFeatured, isHidden,
 *                             couponRate, couponCondition, couponCode, sortOrder }
 *  · action=toggleProduct   { id, hidden }
 *  · action=deleteProduct   { id }
 *  · action=saveCouponRules { topCrewCount, topCrewCode, activeKm, activeDays, activeCode }
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  if (!isPlatformAdmin(auth.session.member)) {
    return jsonError("플랫폼 관리자만 스토어를 관리할 수 있습니다.", 403);
  }

  const body = await readJsonBody(request);
  const action = str(body.action);
  const db = getDb();
  const nowIso = new Date().toISOString();

  if (action === "savePaymentSettings") {
    // 공식 무통장 입금 계좌 — 판매자 계좌가 없는 주문의 입금 안내에 쓰인다
    const bankName = str(body.bankName).slice(0, 30);
    const bankAccount = str(body.bankAccount).slice(0, 60);
    const bankHolder = str(body.bankHolder).slice(0, 30);
    const { error } = await db
      .from("crew_site_settings")
      .upsert(
        { key: OFFICIAL_BANK_SETTING_KEY, value: { bankName, bankAccount, bankHolder }, updated_at: nowIso },
        { onConflict: "key" },
      );
    if (error) return jsonError(error.message, 500);
    invalidateCrewSiteSetting(OFFICIAL_BANK_SETTING_KEY);
    revalidatePath("/shop");
    return jsonOk({ bank: { bankName, bankAccount, bankHolder } });
  }

  if (action === "saveCouponRules") {
    const rules = normalizeCouponRules({
      enabled: body.enabled !== false,
      topCrewCount: num(body.topCrewCount) ?? 3,
      topCrewCode: body.topCrewCode,
      activeKm: num(body.activeKm) ?? 30,
      activeDays: num(body.activeDays) ?? 30,
      activeCode: body.activeCode,
    });
    const { error } = await db
      .from("crew_site_settings")
      .upsert({ key: SHOP_COUPON_RULES_KEY, value: rules, updated_at: nowIso }, { onConflict: "key" });
    if (error) return jsonError(error.message, 500);
    invalidateCrewSiteSetting(SHOP_COUPON_RULES_KEY);
    revalidatePath("/shop");
    return jsonOk({ couponRules: rules });
  }

  if (action === "toggleProduct") {
    const id = str(body.id);
    if (!id) return jsonError("상품을 찾을 수 없습니다.");
    const hidden = body.hidden === true;
    const { error } = await db
      .from("crew_shop_products")
      .update({ is_hidden: hidden, updated_at: nowIso })
      .eq("id", id);
    if (error) return jsonError(error.message, 500);
    revalidatePath("/shop");
    return jsonOk({ id, hidden });
  }

  if (action === "deleteProduct") {
    const id = str(body.id);
    if (!id) return jsonError("상품을 찾을 수 없습니다.");
    const { error } = await db.from("crew_shop_products").delete().eq("id", id);
    if (error) return jsonError(error.message, 500);
    revalidatePath("/shop");
    return jsonOk({ id });
  }

  if (action === "saveProduct") {
    const id = str(body.id);
    const name = str(body.name);
    if (name.length < 2 || name.length > 80) return jsonError("상품명을 2~80자로 입력해 주세요.");
    const categoryRaw = str(body.category);
    const category = isShopCategory(categoryRaw) ? categoryRaw : "gear";
    const purchaseUrl = str(body.purchaseUrl);
    if (purchaseUrl && !isSafeHttpUrl(purchaseUrl)) {
      return jsonError("구매·제휴 URL은 http:// 또는 https:// 주소로 입력해 주세요.");
    }
    const imageUrl = str(body.imageUrl);
    if (imageUrl && !isSafeHttpUrl(imageUrl)) {
      return jsonError("이미지 URL은 http:// 또는 https:// 주소로 입력해 주세요.");
    }

    const rateNum = num(body.couponRate);
    let couponRate: number | null = null;
    if (rateNum === 10 || rateNum === 20) couponRate = rateNum;
    else if (rateNum !== null && rateNum !== 0) return jsonError("쿠폰 할인율은 10% 또는 20%만 선택할 수 있습니다.");

    const conditionRaw = str(body.couponCondition);
    const couponCondition = isCouponCondition(conditionRaw) ? conditionRaw : null;
    if (couponRate !== null && !couponCondition) {
      return jsonError("할인 쿠폰을 설정하려면 발급 대상을 선택해 주세요.");
    }
    if (couponRate === null) {
      // 할인율이 없으면 쿠폰 관련 값 정리
    }
    const couponCode = str(body.couponCode)
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "")
      .slice(0, 24);

    const sortNum = num(body.sortOrder);
    const sortOrder = sortNum !== null && Number.isFinite(sortNum) ? Math.max(0, Math.min(9999, Math.round(sortNum))) : 100;

    const row = {
      name,
      brand: str(body.brand).slice(0, 40) || null,
      category,
      summary: str(body.summary).slice(0, 120) || null,
      description: str(body.description).slice(0, 500) || null,
      price_text: str(body.priceText).slice(0, 60) || null,
      image_url: imageUrl || null,
      emoji: str(body.emoji).slice(0, 8) || null,
      purchase_url: purchaseUrl || null,
      purchase_label: str(body.purchaseLabel).slice(0, 20) || null,
      is_partner: body.isPartner === true,
      is_featured: body.isFeatured === true,
      is_hidden: body.isHidden === true,
      coupon_rate: couponRate,
      coupon_condition: couponRate !== null ? couponCondition : null,
      coupon_code: couponRate !== null && couponCode ? couponCode : null,
      sort_order: sortOrder,
      updated_at: nowIso,
    };

    if (id) {
      const { data: existing } = await db.from("crew_shop_products").select("id").eq("id", id).maybeSingle();
      if (!existing) return jsonError("수정할 상품을 찾을 수 없습니다.", 404);
      const { error } = await db.from("crew_shop_products").update(row).eq("id", id);
      if (error) return jsonError(error.message, 500);
      revalidatePath("/shop");
      return jsonOk({ id });
    }

    const { data: inserted, error } = await db.from("crew_shop_products").insert(row).select("*").single();
    if (error || !inserted) return jsonError(error?.message ?? "상품 저장에 실패했습니다.", 500);
    revalidatePath("/shop");
    return jsonOk({ id: (inserted as CrewShopProductRow).id });
  }

  return jsonError("알 수 없는 요청입니다.");
}
