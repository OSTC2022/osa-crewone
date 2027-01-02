import type { SupabaseClient } from "@supabase/supabase-js";

import { readCrewSiteSetting } from "@/lib/crew-site-settings";

import {
  DEFAULT_FREE_SHIPPING_OVER_KRW,
  DEFAULT_SHIPPING_FEE_KRW,
  effectiveOptionStock,
  generateOrderNo,
  isStoreProductSoldOut,
  normalizePhoneDigits,
  normalizeStoreCategory,
  optionUnitPrice,
  parseProductNutrition,
  parseProductOptions,
  parseStoreImages,
  paymentStatusLabel,
  ORDER_STATUS_LABEL,
  FULFILLMENT_STATUS_LABEL,
  PAYMENT_METHOD_LABEL,
  discountPercent,
  shippingFeeForGroup,
  storeCategoryLabel,
  validateCheckoutInput,
  type BankInstructionView,
  type PaymentMethod,
  type PaymentStatus,
  type ProductOption,
  type ProductStatus,
  type StoreOrderItemView,
  type StoreOrderView,
  type StoreProductView,
} from "@/lib/shop-store";
import { getDb } from "@/lib/supabase";
import type { CrewSellerRow, CrewShopOrderItemRow, CrewShopOrderRow, CrewShopProductRow } from "@/lib/types";

export const OFFICIAL_BANK_SETTING_KEY = "shop_official_bank";
export const OFFICIAL_STORE_NAME = "크루원 공식 스토어";

/** 상품 조회 — 판매자(crew_sellers) 임베드 포함 */
const PRODUCT_SELECT =
  "id, name, brand, category, summary, description, price_text, image_url, emoji, purchase_url, purchase_label, is_partner, is_featured, is_hidden, coupon_rate, coupon_condition, coupon_code, sort_order, created_at, updated_at, seller_id, price_krw, original_price_krw, stock_qty, options_json, nutrition_json, shipping_fee_krw, free_shipping_over_krw, detail_md, images_json, status, crew_sellers(id, store_name, slug, bio, cs_contact, status)";

export type { StoreProductView } from "@/lib/shop-store";

export type EmbeddedSeller = {
  id: string;
  store_name: string;
  slug: string | null;
  bio: string | null;
  cs_contact: string | null;
  status: string;
};

type ProductRowWithSeller = CrewShopProductRow & { crew_sellers?: EmbeddedSeller | EmbeddedSeller[] | null };

function pickSeller(raw: ProductRowWithSeller["crew_sellers"]): EmbeddedSeller | null {
  if (!raw) return null;
  return Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

export function toStoreProductView(row: ProductRowWithSeller): StoreProductView {
  const seller = pickSeller(row.crew_sellers);
  const options = parseProductOptions(row.options_json);
  const nutrition = parseProductNutrition(row.nutrition_json);
  const images = parseStoreImages(row.images_json, 6);
  const imageUrl = /^https?:\/\//i.test(String(row.image_url ?? "")) ? String(row.image_url) : null;
  const coverImage = images[0] ?? imageUrl ?? null;
  const priceKrw = row.price_krw === null || row.price_krw === undefined ? null : Number(row.price_krw);
  const originalPriceKrw =
    row.original_price_krw === null || row.original_price_krw === undefined ? null : Number(row.original_price_krw);
  const stockQty = row.stock_qty === null || row.stock_qty === undefined ? null : Number(row.stock_qty);
  const status: ProductStatus =
    row.status === "hidden" || row.status === "soldout" || row.status === "active"
      ? row.status
      : row.is_hidden
        ? "hidden"
        : "active";
  const category = normalizeStoreCategory(row.category);
  const view: StoreProductView = {
    id: row.id,
    name: row.name,
    brand: row.brand ?? null,
    category,
    categoryLabel: storeCategoryLabel(category),
    summary: row.summary ?? null,
    priceKrw: Number.isFinite(priceKrw as number) ? (priceKrw as number) : null,
    originalPriceKrw: Number.isFinite(originalPriceKrw as number) ? (originalPriceKrw as number) : null,
    discountPct: discountPercent(priceKrw, originalPriceKrw),
    stockQty,
    options,
    nutrition,
    shippingFeeKrw: Number.isFinite(Number(row.shipping_fee_krw)) ? Number(row.shipping_fee_krw) : DEFAULT_SHIPPING_FEE_KRW,
    freeShippingOverKrw: Number.isFinite(Number(row.free_shipping_over_krw))
      ? Number(row.free_shipping_over_krw)
      : DEFAULT_FREE_SHIPPING_OVER_KRW,
    detailMd: row.detail_md ?? null,
    images,
    coverImage,
    emoji: row.emoji ?? null,
    status,
    soldOut: false,
    isFeatured: Boolean(row.is_featured),
    isPartner: Boolean(row.is_partner),
    createdAt: row.created_at,
    sortOrder: row.sort_order ?? 100,
    sellerId: seller?.id ?? row.seller_id ?? null,
    sellerName: seller?.store_name ?? OFFICIAL_STORE_NAME,
    sellerBio: seller?.bio ?? null,
    sellerCsContact: seller?.cs_contact ?? null,
    sellerSlug: seller?.slug ?? null,
    sellerStatus: seller?.status ?? null,
    hasPrice: Number.isFinite(priceKrw as number) && (priceKrw as number) > 0,
    legacyPriceText: row.price_text ?? null,
    legacyPurchaseUrl: row.purchase_url ?? null,
    legacyPurchaseLabel: row.purchase_label ?? null,
  };
  view.soldOut = isStoreProductSoldOut({ status: view.status, stockQty: view.stockQty, options: view.options });
  return view;
}

/** 공개 스토어 상품 목록 — 판매 중·품절 상품(판매 정지 판매자 상품 제외) */
export async function getStoreProducts(opts: { includeHidden?: boolean } = {}): Promise<StoreProductView[]> {
  try {
    const db = getDb();
    let query = db
      .from("crew_shop_products")
      .select(PRODUCT_SELECT)
      .order("is_featured", { ascending: false })
      .order("created_at", { ascending: false });
    if (!opts.includeHidden) query = query.in("status", ["active", "soldout"]);
    const { data, error } = await query;
    if (error) {
      console.error("[shop-store-server] getStoreProducts", error.message);
      return [];
    }
    const views = ((data ?? []) as ProductRowWithSeller[]).map(toStoreProductView);
    if (opts.includeHidden) return views;
    return views.filter((p) => p.sellerStatus !== "suspended");
  } catch (error) {
    console.error("[shop-store-server] getStoreProducts", error instanceof Error ? error.message : error);
    return [];
  }
}

export async function getStoreProductById(id: string): Promise<StoreProductView | null> {
  try {
    const db = getDb();
    const { data, error } = await db.from("crew_shop_products").select(PRODUCT_SELECT).eq("id", id).maybeSingle();
    if (error) {
      console.error("[shop-store-server] getStoreProductById", error.message);
      return null;
    }
    if (!data) return null;
    return toStoreProductView(data as ProductRowWithSeller);
  } catch (error) {
    console.error("[shop-store-server] getStoreProductById", error instanceof Error ? error.message : error);
    return null;
  }
}

/* ── 공식 무통장 입금 계좌 ────────────────────────────────────────────────── */

export type OfficialBank = { bankName: string; bankAccount: string; bankHolder: string };

export function defaultOfficialBank(): OfficialBank {
  return {
    bankName: (process.env.SHOP_OFFICIAL_BANK_NAME ?? "").trim(),
    bankAccount: (process.env.SHOP_OFFICIAL_BANK_ACCOUNT ?? "").trim(),
    bankHolder: (process.env.SHOP_OFFICIAL_BANK_HOLDER ?? "").trim(),
  };
}

export async function getOfficialBank(db?: SupabaseClient): Promise<OfficialBank> {
  try {
    // db 를 주입받는 호출(테스트 mock)은 그대로 쓰고, 기본 경로만 60초 TTL 캐시를 쓴다
    let value: Record<string, unknown> = {};
    if (db) {
      const { data } = await db
        .from("crew_site_settings")
        .select("value")
        .eq("key", OFFICIAL_BANK_SETTING_KEY)
        .maybeSingle();
      value = (data as { value?: Record<string, unknown> } | null)?.value ?? {};
    } else {
      const res = await readCrewSiteSetting(OFFICIAL_BANK_SETTING_KEY);
      if (res.ok && res.value && typeof res.value === "object") value = res.value as Record<string, unknown>;
    }
    const fromDb: OfficialBank = {
      bankName: String(value.bankName ?? "").trim(),
      bankAccount: String(value.bankAccount ?? "").trim(),
      bankHolder: String(value.bankHolder ?? "").trim(),
    };
    const fallback = defaultOfficialBank();
    return {
      bankName: fromDb.bankName || fallback.bankName,
      bankAccount: fromDb.bankAccount || fallback.bankAccount,
      bankHolder: fromDb.bankHolder || fallback.bankHolder,
    };
  } catch (error) {
    console.error("[shop-store-server] getOfficialBank", error instanceof Error ? error.message : error);
    return defaultOfficialBank();
  }
}

/* ── 주문 뷰 ──────────────────────────────────────────────────────────────── */

export type { StoreOrderItemView, StoreOrderView } from "@/lib/shop-store";

export type OrderMeta = { bank?: BankInstructionView[]; [key: string]: unknown };

export function parseOrderMeta(meta: unknown): OrderMeta {
  if (!meta) return {};
  if (typeof meta === "string") {
    try {
      const parsed = JSON.parse(meta);
      return parsed && typeof parsed === "object" ? (parsed as OrderMeta) : {};
    } catch {
      return {};
    }
  }
  return typeof meta === "object" ? (meta as OrderMeta) : {};
}

export function toStoreOrderView(
  order: CrewShopOrderRow,
  items: CrewShopOrderItemRow[],
  sellerNameById: Map<string, string> = new Map(),
): StoreOrderView {
  const meta = parseOrderMeta(order.payment_meta_json);
  return {
    id: order.id,
    orderNo: order.order_no,
    createdAt: order.created_at,
    buyerMemberId: order.buyer_member_id,
    buyerName: order.buyer_name,
    buyerPhone: order.buyer_phone,
    buyerEmail: order.buyer_email,
    receiverName: order.receiver_name,
    receiverPhone: order.receiver_phone,
    zipCode: order.zip_code,
    address1: order.address1,
    address2: order.address2,
    deliveryMemo: order.delivery_memo,
    subtotalKrw: Number(order.subtotal_krw ?? 0),
    shippingFeeKrw: Number(order.shipping_fee_krw ?? 0),
    totalKrw: Number(order.total_krw ?? 0),
    paymentMethod: order.payment_method,
    paymentMethodLabel: PAYMENT_METHOD_LABEL[order.payment_method] ?? order.payment_method,
    paymentStatus: order.payment_status,
    paymentStatusLabel: paymentStatusLabel(order.payment_status, order.payment_method),
    orderStatus: order.order_status,
    orderStatusLabel: ORDER_STATUS_LABEL[order.order_status] ?? order.order_status,
    bankInstructions: Array.isArray(meta.bank) ? meta.bank : [],
    items: items.map((it) => ({
      id: it.id,
      productId: it.product_id,
      sellerId: it.seller_id,
      sellerName: it.seller_id ? (sellerNameById.get(it.seller_id) ?? "판매자") : OFFICIAL_STORE_NAME,
      title: it.title_snapshot,
      optionLabel: it.option_label,
      unitPriceKrw: Number(it.unit_price_krw ?? 0),
      qty: Number(it.qty ?? 1),
      lineTotalKrw: Number(it.line_total_krw ?? 0),
      carrier: it.carrier,
      trackingNo: it.tracking_no,
      fulfillmentStatus: it.fulfillment_status,
      fulfillmentLabel: FULFILLMENT_STATUS_LABEL[it.fulfillment_status] ?? it.fulfillment_status,
      shippedAt: it.shipped_at,
    })),
  };
}

async function loadSellerNameMap(db: SupabaseClient, sellerIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const ids = [...new Set(sellerIds.filter(Boolean))];
  if (ids.length === 0) return map;
  const { data } = await db.from("crew_sellers").select("id, store_name").in("id", ids);
  for (const row of (data as { id: string; store_name: string }[] | null) ?? []) map.set(row.id, row.store_name);
  return map;
}

async function hydrateOrders(db: SupabaseClient, orders: CrewShopOrderRow[]): Promise<StoreOrderView[]> {
  if (orders.length === 0) return [];
  const orderIds = orders.map((o) => o.id);
  const { data: itemData } = await db
    .from("crew_shop_order_items")
    .select("*")
    .in("order_id", orderIds)
    .order("created_at", { ascending: true });
  const items = (itemData as CrewShopOrderItemRow[] | null) ?? [];
  const sellerMap = await loadSellerNameMap(
    db,
    items.map((i) => i.seller_id).filter((v): v is string => Boolean(v)),
  );
  const byOrder = new Map<string, CrewShopOrderItemRow[]>();
  for (const it of items) {
    const list = byOrder.get(it.order_id) ?? [];
    list.push(it);
    byOrder.set(it.order_id, list);
  }
  return orders.map((o) => toStoreOrderView(o, byOrder.get(o.id) ?? [], sellerMap));
}

/** 로그인 회원의 주문 목록 */
export async function listOrdersForMember(memberId: string, limit = 50): Promise<StoreOrderView[]> {
  try {
    const db = getDb();
    const { data, error } = await db
      .from("crew_shop_orders")
      .select("*")
      .eq("buyer_member_id", memberId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) {
      console.error("[shop-store-server] listOrdersForMember", error.message);
      return [];
    }
    return hydrateOrders(db, (data as CrewShopOrderRow[] | null) ?? []);
  } catch (error) {
    console.error("[shop-store-server] listOrdersForMember", error instanceof Error ? error.message : error);
    return [];
  }
}

/** 비회원(또는 주문자 본인) 주문 조회 — 주문번호 + 연락처(휴대폰 숫자) 일치 */
export async function lookupOrderByNoAndPhone(orderNo: string, phone: string): Promise<StoreOrderView | null> {
  try {
    const db = getDb();
    const no = orderNo.trim().toUpperCase();
    const digits = normalizePhoneDigits(phone);
    if (!no || digits.length < 9) return null;
    const { data, error } = await db.from("crew_shop_orders").select("*").eq("order_no", no).maybeSingle();
    if (error || !data) return null;
    const order = data as CrewShopOrderRow;
    if (normalizePhoneDigits(order.buyer_phone) !== digits) return null;
    const views = await hydrateOrders(db, [order]);
    return views[0] ?? null;
  } catch (error) {
    console.error("[shop-store-server] lookupOrderByNoAndPhone", error instanceof Error ? error.message : error);
    return null;
  }
}

/* ── 주문 생성 ────────────────────────────────────────────────────────────── */

export type ShopOrderItemInput = { productId: string; optionLabel?: string | null; qty?: number | null };

export type CreateShopOrderResult =
  | { ok: true; order: StoreOrderView }
  | { ok: false; error: string; status: number };

type ResolvedLine = {
  productId: string;
  sellerId: string | null;
  sellerName: string;
  name: string;
  optionLabel: string | null;
  option: ProductOption | null;
  unitPrice: number;
  qty: number;
  lineTotal: number;
  shippingFeeKrw: number;
  freeShippingOverKrw: number;
};

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * 주문 생성 (무통장입금 · 토스카드 공통) — 가격·배송비·재고는 모두 서버에서 DB 기준으로 재계산한다.
 *  · 결제수단이 toss_card 이면 주문을 pending 으로 만든 뒤 클라이언트가 토스 결제창을 호출 →
 *    /api/shop/payments/toss/confirm 이 승인 후 paid 로 바꾼다. (가짜 성공 없음)
 */
export async function createShopOrder(params: {
  items: unknown;
  checkout: Record<string, unknown>;
  paymentMethod: unknown;
  buyerMemberId: string | null;
  /** 테스트/주입용 — 미지정 시 tossPaymentsEnabled() 사용 */
  tossEnabled?: boolean;
}): Promise<CreateShopOrderResult> {
  const db = getDb();
  const methodRaw = str(params.paymentMethod);
  if (methodRaw !== "toss_card" && methodRaw !== "bank_transfer") {
    return { ok: false, error: "결제 수단을 선택해 주세요.", status: 400 };
  }
  const paymentMethod: PaymentMethod = methodRaw;

  const checkout = validateCheckoutInput(params.checkout);
  if (!checkout.ok) return { ok: false, error: checkout.error, status: 400 };

  const rawItems = Array.isArray(params.items) ? (params.items as Record<string, unknown>[]) : [];
  if (rawItems.length === 0) return { ok: false, error: "주문할 상품이 없습니다.", status: 400 };
  if (rawItems.length > 30) return { ok: false, error: "한 주문에 담을 수 있는 상품 수를 초과했습니다.", status: 400 };

  // 같은 상품·옵션 합치기
  const merged = new Map<string, { productId: string; optionLabel: string | null; qty: number }>();
  for (const raw of rawItems) {
    const productId = str(raw.productId);
    if (!productId) return { ok: false, error: "상품 정보가 올바르지 않습니다.", status: 400 };
    const optionLabel = str(raw.optionLabel) || null;
    const qtyNum = Number(raw.qty ?? 1);
    const qty = Number.isFinite(qtyNum) ? Math.trunc(qtyNum) : 0;
    if (qty < 1 || qty > 99) return { ok: false, error: "수량은 1~99개로 선택해 주세요.", status: 400 };
    const key = `${productId}::${optionLabel ?? ""}`;
    const prev = merged.get(key);
    if (prev) {
      prev.qty = Math.min(99, prev.qty + qty);
    } else {
      merged.set(key, { productId, optionLabel, qty });
    }
  }

  const productIds = [...new Set([...merged.values()].map((m) => m.productId))];
  const { data: productData, error: productError } = await db
    .from("crew_shop_products")
    .select(PRODUCT_SELECT)
    .in("id", productIds);
  if (productError) {
    console.error("[createShopOrder] products", productError.message);
    return { ok: false, error: "상품 정보를 불러오지 못했습니다.", status: 500 };
  }
  const productById = new Map<string, StoreProductView>();
  for (const row of (productData ?? []) as ProductRowWithSeller[]) {
    productById.set(row.id, toStoreProductView(row));
  }

  const lines: ResolvedLine[] = [];
  for (const item of merged.values()) {
    const p = productById.get(item.productId);
    if (!p) return { ok: false, error: "주문할 상품을 찾을 수 없습니다.", status: 400 };
    if (p.status === "hidden") return { ok: false, error: `'${p.name}' 상품은 현재 판매하지 않습니다.`, status: 400 };
    if (p.sellerStatus === "suspended") return { ok: false, error: `'${p.name}' 상품은 판매가 중지되었습니다.`, status: 400 };
    if (!p.hasPrice || p.priceKrw === null) {
      return { ok: false, error: `'${p.name}' 상품은 온라인 주문을 지원하지 않습니다.`, status: 400 };
    }
    let option: ProductOption | null = null;
    let optionLabel: string | null = null;
    if (p.options.length > 0) {
      if (!item.optionLabel) return { ok: false, error: `'${p.name}' 상품의 옵션을 선택해 주세요.`, status: 400 };
      option = p.options.find((o) => o.label === item.optionLabel) ?? null;
      if (!option) return { ok: false, error: `'${p.name}' 상품에 없는 옵션입니다.`, status: 400 };
      optionLabel = option.label;
    }
    if (p.status === "soldout") return { ok: false, error: `'${p.name}' 상품은 품절입니다.`, status: 409 };
    const stock = effectiveOptionStock(p.stockQty, option);
    if (stock !== null && item.qty > stock) {
      return { ok: false, error: `'${p.name}' 재고가 부족합니다. (남은 수량 ${stock}개)`, status: 409 };
    }
    const unitPrice = optionUnitPrice(p.priceKrw, option);
    lines.push({
      productId: p.id,
      sellerId: p.sellerId,
      sellerName: p.sellerName,
      name: p.name,
      optionLabel,
      option,
      unitPrice,
      qty: item.qty,
      lineTotal: unitPrice * item.qty,
      shippingFeeKrw: p.shippingFeeKrw,
      freeShippingOverKrw: p.freeShippingOverKrw,
    });
  }

  // 판매자별 그룹 → 배송비
  type Group = {
    sellerId: string | null;
    sellerName: string;
    subtotal: number;
    rawFee: number;
    rawFreeOver: number;
    shippingFee: number;
    lines: ResolvedLine[];
  };
  const groupMap = new Map<string, Group>();
  for (const line of lines) {
    const key = line.sellerId ?? "__official__";
    const prev = groupMap.get(key);
    if (prev) {
      prev.subtotal += line.lineTotal;
      prev.rawFee = Math.max(prev.rawFee, Math.max(0, line.shippingFeeKrw));
      if (line.freeShippingOverKrw > 0 && prev.rawFreeOver > 0) {
        prev.rawFreeOver = Math.min(prev.rawFreeOver, line.freeShippingOverKrw);
      }
      prev.lines.push(line);
    } else {
      groupMap.set(key, {
        sellerId: line.sellerId,
        sellerName: line.sellerName,
        subtotal: line.lineTotal,
        rawFee: Math.max(0, line.shippingFeeKrw),
        rawFreeOver: Math.max(0, line.freeShippingOverKrw),
        shippingFee: 0,
        lines: [line],
      });
    }
  }
  const groups = [...groupMap.values()];
  for (const g of groups) g.shippingFee = shippingFeeForGroup(g.subtotal, g.rawFee, g.rawFreeOver);

  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  const shippingFee = groups.reduce((s, g) => s + g.shippingFee, 0);
  const total = subtotal + shippingFee;

  // 토스페이먼츠 키가 없으면 카드 결제를 받지 않는다 — 가짜 결제 성공 금지
  if (paymentMethod === "toss_card") {
    const enabled = params.tossEnabled ?? Boolean((process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY ?? "").trim() && (process.env.TOSS_SECRET_KEY ?? "").trim());
    if (!enabled) {
      return {
        ok: false,
        error: "PG 연동 준비 중이에요 — 토스페이먼츠 키 등록 시 즉시 개통됩니다. 무통장입금으로 주문해 주세요.",
        status: 503,
      };
    }
  }

  // 무통장입금 계좌 안내 — 판매자 계좌 우선, 없으면 공식 계좌
  const sellerIds = groups.map((g) => g.sellerId).filter((v): v is string => Boolean(v));
  const sellerRows = new Map<string, CrewSellerRow>();
  if (sellerIds.length > 0) {
    const { data: sellerData } = await db
      .from("crew_sellers")
      .select("id, member_id, store_name, slug, bio, cs_contact, business_no, bank_name, bank_account, bank_holder, status, created_at, updated_at")
      .in("id", sellerIds);
    for (const s of (sellerData as CrewSellerRow[] | null) ?? []) sellerRows.set(s.id, s);
  }
  const official = await getOfficialBank(db);
  const bankInstructions: BankInstructionView[] = [];
  if (paymentMethod === "bank_transfer") {
    for (const g of groups) {
      const seller = g.sellerId ? sellerRows.get(g.sellerId) : null;
      const hasSellerBank = Boolean(seller?.bank_account?.trim());
      const bankName = hasSellerBank ? (seller?.bank_name ?? "").trim() : official.bankName;
      const bankAccount = hasSellerBank ? (seller?.bank_account ?? "").trim() : official.bankAccount;
      const bankHolder = hasSellerBank ? (seller?.bank_holder ?? "").trim() : official.bankHolder;
      bankInstructions.push({
        sellerName: g.sellerName,
        bankName,
        bankAccount,
        bankHolder,
        amount: g.subtotal + g.shippingFee,
        isOfficial: !hasSellerBank && Boolean(official.bankAccount),
      });
    }
  }

  // 주문번호 충돌 시 재시도
  const now = new Date();
  let inserted: CrewShopOrderRow | null = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const orderNo = generateOrderNo(now);
    const row = {
      order_no: orderNo,
      buyer_member_id: params.buyerMemberId,
      buyer_name: checkout.value.buyerName,
      buyer_phone: checkout.value.buyerPhone,
      buyer_email: checkout.value.buyerEmail || null,
      receiver_name: checkout.value.receiverName,
      receiver_phone: checkout.value.receiverPhone,
      zip_code: checkout.value.zipCode || null,
      address1: checkout.value.address1,
      address2: checkout.value.address2 || null,
      delivery_memo: checkout.value.deliveryMemo || null,
      subtotal_krw: subtotal,
      shipping_fee_krw: shippingFee,
      total_krw: total,
      payment_method: paymentMethod,
      payment_status: "pending",
      payment_meta_json: { bank: bankInstructions },
      order_status: "placed",
    };
    const { data, error } = await db.from("crew_shop_orders").insert(row).select("*").single();
    if (!error && data) {
      inserted = data as CrewShopOrderRow;
      break;
    }
    const code = (error as { code?: string } | null)?.code;
    if (code === "23505") continue; // order_no 중복 → 새 번호
    console.error("[createShopOrder] insert order", error?.message);
    return { ok: false, error: "주문을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.", status: 500 };
  }
  if (!inserted) return { ok: false, error: "주문번호를 만들지 못했습니다. 다시 시도해 주세요.", status: 500 };

  const itemRows = lines.map((l) => ({
    order_id: inserted!.id,
    product_id: l.productId,
    seller_id: l.sellerId,
    title_snapshot: l.name,
    option_label: l.optionLabel,
    unit_price_krw: l.unitPrice,
    qty: l.qty,
    line_total_krw: l.lineTotal,
    fulfillment_status: "placed",
  }));
  const { data: insertedItems, error: itemError } = await db
    .from("crew_shop_order_items")
    .insert(itemRows)
    .select("*");
  if (itemError || !insertedItems) {
    console.error("[createShopOrder] insert items", itemError?.message);
    await db.from("crew_shop_orders").delete().eq("id", inserted.id);
    return { ok: false, error: "주문 상품을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.", status: 500 };
  }

  // 재고 차감 (추적 중인 재고만 — 실패해도 주문은 유지하고 로그만 남긴다)
  await consumeOrderStock(db, lines, productById).catch((e) =>
    console.error("[createShopOrder] consumeStock", e instanceof Error ? e.message : e),
  );

  const view = toStoreOrderView(
    inserted,
    insertedItems as CrewShopOrderItemRow[],
    new Map(groups.filter((g) => g.sellerId).map((g) => [g.sellerId as string, g.sellerName])),
  );
  return { ok: true, order: view };
}

/** 주문된 수량만큼 재고 차감 — 옵션 재고 우선, 없으면 상품 재고. 0 이 되면 자동 품절 처리 */
async function consumeOrderStock(
  db: SupabaseClient,
  lines: ResolvedLine[],
  productById: Map<string, StoreProductView>,
): Promise<void> {
  for (const line of lines) {
    const p = productById.get(line.productId);
    if (!p) continue;
    const { data: freshData } = await db
      .from("crew_shop_products")
      .select("stock_qty, options_json, status")
      .eq("id", line.productId)
      .maybeSingle();
    const fresh = freshData as { stock_qty: number | null; options_json: unknown; status: string } | null;
    if (!fresh) continue;
    const options = parseProductOptions(fresh.options_json);
    let nextStock = fresh.stock_qty === null || fresh.stock_qty === undefined ? null : Number(fresh.stock_qty);
    let nextOptions = options;
    let soldOut = false;

    if (line.optionLabel && options.length > 0) {
      const idx = options.findIndex((o) => o.label === line.optionLabel);
      if (idx >= 0 && options[idx].stock !== null) {
        const left = Math.max(0, (options[idx].stock as number) - line.qty);
        nextOptions = options.map((o, i) => (i === idx ? { ...o, stock: left } : o));
        if (left <= 0) {
          // 모든 옵션 재고가 0 이면 품절
          soldOut = nextOptions.every((o) => o.stock === null || o.stock <= 0);
        }
      } else if (nextStock !== null) {
        nextStock = Math.max(0, nextStock - line.qty);
        if (nextStock <= 0) soldOut = true;
      }
    } else if (nextStock !== null) {
      nextStock = Math.max(0, nextStock - line.qty);
      if (nextStock <= 0) soldOut = true;
    }

    const patch: Record<string, unknown> = { stock_qty: nextStock, options_json: nextOptions };
    if (soldOut && fresh.status === "active") patch.status = "soldout";
    await db.from("crew_shop_products").update(patch).eq("id", line.productId);
  }
}

