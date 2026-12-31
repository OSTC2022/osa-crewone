/**
 * 크루원 전문 러닝 스토어(/shop) · 판매자 센터(/seller) — 클라이언트·서버 공용 순수 헬퍼
 *  · 카테고리·옵션·영양 가이드·가격/할인/배송비·재고·주문번호·상태 라벨·입력 검증·장바구니 계산
 *  · DB·네트워크 접근 없음 (단위 테스트 대상)
 */

/* ── 카테고리 ─────────────────────────────────────────────────────────────── */

export const STORE_CATEGORIES = [
  { id: "amino", label: "아미노산·회복", emoji: "🧬", desc: "BCAA·EAA·글루타민·회복 보충제" },
  { id: "energy", label: "에너지젤·수분", emoji: "⚡", desc: "에너지젤·스포츠음료·전해질" },
  { id: "gear", label: "러닝기어", emoji: "👟", desc: "러닝 벨트·양말·장비" },
  { id: "accessories", label: "액세서리", emoji: "🎽", desc: "모자·선글라스·스트랩" },
  { id: "apparel", label: "어패럴", emoji: "👕", desc: "러닝 의류·장갑" },
] as const;

export type StoreCategoryId = (typeof STORE_CATEGORIES)[number]["id"];

export function isStoreCategory(value: unknown): value is StoreCategoryId {
  return STORE_CATEGORIES.some((c) => c.id === value);
}

/**
 * 옛 공식 상품 카테고리(023: shoes·socks·accessory·nutrition·recovery·gear·apparel)와
 * 새 스토어 카테고리(amino·energy·gear·accessories·apparel)를 모두 새 분류로 매핑한다.
 */
export function normalizeStoreCategory(raw: unknown): StoreCategoryId {
  const v = String(raw ?? "").trim().toLowerCase();
  if (isStoreCategory(v)) return v;
  switch (v) {
    case "nutrition":
      return "energy";
    case "recovery":
      return "amino";
    case "shoes":
    case "gear":
      return "gear";
    case "socks":
    case "accessory":
    case "accessories":
      return "accessories";
    case "apparel":
      return "apparel";
    default:
      return "gear";
  }
}

export function storeCategoryLabel(raw: unknown): string {
  const id = normalizeStoreCategory(raw);
  return STORE_CATEGORIES.find((c) => c.id === id)?.label ?? "러닝기어";
}

export function storeCategoryEmoji(raw: unknown): string {
  const id = normalizeStoreCategory(raw);
  return STORE_CATEGORIES.find((c) => c.id === id)?.emoji ?? "👟";
}

/** 스토어 정렬 — 추천순 · 신상품 · 낮은 가격 · 높은 가격 */
export type StoreSortKey = "featured" | "newest" | "price_asc" | "price_desc";

/** 스토어 상품 뷰 — /shop 카드·상세 페이지가 받는 구조 */
export type StoreProductView = {
  id: string;
  name: string;
  brand: string | null;
  category: StoreCategoryId;
  categoryLabel: string;
  summary: string | null;
  priceKrw: number | null;
  originalPriceKrw: number | null;
  discountPct: number;
  stockQty: number | null;
  options: ProductOption[];
  nutrition: ProductNutrition | null;
  shippingFeeKrw: number;
  freeShippingOverKrw: number;
  detailMd: string | null;
  images: string[];
  coverImage: string | null;
  emoji: string | null;
  status: ProductStatus;
  soldOut: boolean;
  isFeatured: boolean;
  isPartner: boolean;
  createdAt: string;
  sortOrder: number;
  sellerId: string | null;
  sellerName: string;
  sellerBio: string | null;
  sellerCsContact: string | null;
  sellerSlug: string | null;
  sellerStatus: string | null;
  /** 온라인 주문(가격·장바구니·결제) 가능 여부 */
  hasPrice: boolean;
  legacyPriceText: string | null;
  legacyPurchaseUrl: string | null;
  legacyPurchaseLabel: string | null;
};

/* ── 옵션 · 영양 · 이미지 JSON ────────────────────────────────────────────── */

export type ProductOption = { label: string; priceDelta: number; stock: number | null };

export function parseProductOptions(value: unknown): ProductOption[] {
  let raw: unknown = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  const out: ProductOption[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const src = item as Record<string, unknown>;
    const label = String(src.label ?? "").trim().slice(0, 40);
    if (!label) continue;
    const deltaNum = Number(src.priceDelta ?? 0);
    const priceDelta = Number.isFinite(deltaNum) ? Math.trunc(deltaNum) : 0;
    const stockRaw = src.stock;
    const stockNum = stockRaw === null || stockRaw === undefined || stockRaw === "" ? null : Number(stockRaw);
    const stock = stockNum !== null && Number.isFinite(stockNum) && stockNum >= 0 ? Math.trunc(stockNum) : null;
    if (out.some((o) => o.label === label)) continue;
    out.push({ label, priceDelta, stock });
  }
  return out.slice(0, 30);
}

export type NutritionIngredient = { name: string; amount: string };
export type ProductNutrition = {
  servingSize: string;
  timing: string;
  ingredients: NutritionIngredient[];
  notes: string;
};

export function parseProductNutrition(value: unknown): ProductNutrition | null {
  let raw: unknown = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const servingSize = String(src.servingSize ?? "").trim().slice(0, 60);
  const timing = String(src.timing ?? "").trim().slice(0, 60);
  const notes = String(src.notes ?? "").trim().slice(0, 500);
  const ingredients: NutritionIngredient[] = [];
  if (Array.isArray(src.ingredients)) {
    for (const item of src.ingredients) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const name = String(row.name ?? "").trim().slice(0, 40);
      const amount = String(row.amount ?? "").trim().slice(0, 30);
      if (!name && !amount) continue;
      if (!name) continue;
      ingredients.push({ name, amount });
      if (ingredients.length >= 24) break;
    }
  }
  if (!servingSize && !timing && !notes && ingredients.length === 0) return null;
  return { servingSize, timing, ingredients, notes };
}

export function nutritionHasContent(n: ProductNutrition | null | undefined): boolean {
  if (!n) return false;
  return Boolean(n.servingSize || n.timing || n.notes || n.ingredients.length > 0);
}

/** 이미지 URL 배열(또는 문자열/JSON 문자열) → http(s) URL 목록 */
export function parseStoreImages(value: unknown, max = 6): string[] {
  let raw: unknown = value;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      raw = JSON.parse(trimmed);
    } catch {
      raw = [trimmed];
    }
  }
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const url = item.trim();
    if (!/^https?:\/\//i.test(url) || url.length > 1000) continue;
    if (out.includes(url)) continue;
    out.push(url);
    if (out.length >= max) break;
  }
  return out;
}

/* ── 가격 · 할인 · 배송비 ─────────────────────────────────────────────────── */

export const DEFAULT_SHIPPING_FEE_KRW = 3000;
export const DEFAULT_FREE_SHIPPING_OVER_KRW = 50000;

export function formatWonNumber(value: number): string {
  const n = Math.round(Number.isFinite(value) ? value : 0);
  return n.toLocaleString("ko-KR");
}

export function formatWon(value: number | null | undefined, locale: string = "ko"): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "-";
  if (locale === "en") return `₩${formatWonNumber(Number(value))}`;
  return `${formatWonNumber(Number(value))}원`;
}

/** 입력 문자열("12,000원", "12000") → 양의 정수 (없으면 null) */
export function parsePriceInput(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? Math.round(raw) : null;
  const digits = String(raw).replace(/[^0-9-]/g, "");
  if (!digits || digits === "-") return null;
  const n = Number(digits);
  return Number.isFinite(n) ? Math.round(n) : null;
}

export function optionUnitPrice(basePriceKrw: number, option: ProductOption | null | undefined): number {
  const base = Math.max(0, Math.round(Number(basePriceKrw) || 0));
  const delta = option && Number.isFinite(option.priceDelta) ? option.priceDelta : 0;
  return Math.max(0, base + delta);
}

/** 할인율(%) — 정상가가 판매가보다 클 때만 반올림 표시 */
export function discountPercent(priceKrw: number | null | undefined, originalPriceKrw: number | null | undefined): number {
  const price = Number(priceKrw ?? 0);
  const original = Number(originalPriceKrw ?? 0);
  if (!Number.isFinite(price) || !Number.isFinite(original) || price <= 0 || original <= price) return 0;
  return Math.round(((original - price) / original) * 100);
}

/**
 * 판매자(그룹)별 배송비 — 무료배송 기준 이상이면 0, 배송비 0 이면 항상 무료.
 * freeShippingOverKrw <= 0 은 "무료배송 기준 없음"으로 해석한다.
 */
export function shippingFeeForGroup(subtotal: number, fee: number, freeOver: number): number {
  const f = Math.max(0, Math.round(Number(fee) || 0));
  if (f === 0) return 0;
  if (freeOver > 0 && subtotal >= freeOver) return 0;
  return f;
}

export function remainingForFreeShipping(subtotal: number, fee: number, freeOver: number): number {
  const f = Math.max(0, Math.round(Number(fee) || 0));
  if (f === 0) return 0;
  if (freeOver <= 0) return 0;
  return Math.max(0, freeOver - Math.max(0, subtotal));
}

export function freeShippingProgressPct(subtotal: number, freeOver: number): number {
  if (freeOver <= 0) return 100;
  return Math.min(100, Math.max(0, Math.round((subtotal / freeOver) * 100)));
}

/* ── 재고 ─────────────────────────────────────────────────────────────────── */

/** 옵션이 있으면 그 옵션 재고, 없으면(또는 옵션 재고 미지정) 상품 재고. null = 무제한 */
export function effectiveOptionStock(productStock: number | null | undefined, option: ProductOption | null | undefined): number | null {
  if (option && option.stock !== null && option.stock !== undefined) return Math.max(0, option.stock);
  if (productStock === null || productStock === undefined) return null;
  const n = Number(productStock);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : null;
}

export function isStoreProductSoldOut(p: {
  status?: string | null;
  stockQty?: number | null;
  options?: ProductOption[] | null;
}): boolean {
  if (p.status === "soldout") return true;
  const opts = p.options ?? [];
  if (opts.length > 0) {
    // 모든 옵션이 재고 0 이면 품절
    return opts.every((o) => effectiveOptionStock(p.stockQty ?? null, o) === 0);
  }
  return p.stockQty !== null && p.stockQty !== undefined && Number(p.stockQty) <= 0;
}

/* ── 주문번호 · 연락처 ────────────────────────────────────────────────────── */

const ORDER_NO_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** KST 날짜 기준 YYYYMMDD */
export function kstDateCompact(date: Date = new Date()): string {
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(kst.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

/** 주문번호 CO-YYYYMMDD-XXXX (혼동되기 쉬운 0·1·O·I 제외) */
export function generateOrderNo(date: Date = new Date(), randomFn: () => number = Math.random): string {
  let tail = "";
  for (let i = 0; i < 4; i += 1) {
    const idx = Math.min(ORDER_NO_ALPHABET.length - 1, Math.floor(randomFn() * ORDER_NO_ALPHABET.length));
    tail += ORDER_NO_ALPHABET[idx];
  }
  return `CO-${kstDateCompact(date)}-${tail}`;
}

export function isValidOrderNo(value: unknown): boolean {
  return /^CO-\d{8}-[0-9A-Z]{4}$/.test(String(value ?? "").trim().toUpperCase());
}

export function normalizePhoneDigits(value: unknown): string {
  return String(value ?? "").replace(/[^0-9]/g, "");
}

export function isValidPhoneDigits(digits: string): boolean {
  return /^0\d{8,10}$/.test(digits);
}

export function formatPhoneKr(value: unknown): string {
  const d = normalizePhoneDigits(value);
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) {
    if (d.startsWith("02")) return `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6)}`;
    return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  }
  return d || "-";
}

/* ── 상태 라벨 ────────────────────────────────────────────────────────────── */

export type PaymentMethod = "toss_card" | "bank_transfer";
export type PaymentStatus = "pending" | "paid" | "failed" | "canceled" | "refunded";
export type OrderStatus = "placed" | "paid" | "preparing" | "shipped" | "delivered" | "canceled";
export type FulfillmentStatus = "placed" | "preparing" | "shipped" | "delivered" | "canceled";
export type ProductStatus = "active" | "soldout" | "hidden";
export type SellerStatus = "active" | "suspended";

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  toss_card: "신용·체크카드 / 간편결제",
  bank_transfer: "무통장입금",
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: "결제 대기",
  paid: "결제 완료",
  failed: "결제 실패",
  canceled: "결제 취소",
  refunded: "환불 완료",
};

export function paymentStatusLabel(status: string | null | undefined, method?: string | null): string {
  if (status === "pending" && method === "bank_transfer") return "입금 대기";
  return PAYMENT_STATUS_LABEL[status as PaymentStatus] ?? "결제 대기";
}

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  placed: "주문 접수",
  paid: "결제 완료",
  preparing: "상품 준비 중",
  shipped: "배송 중",
  delivered: "배송 완료",
  canceled: "주문 취소",
};

export const FULFILLMENT_STATUS_LABEL: Record<FulfillmentStatus, string> = {
  placed: "주문 접수",
  preparing: "준비 중",
  shipped: "발송 완료",
  delivered: "배송 완료",
  canceled: "취소",
};

export const PRODUCT_STATUS_LABEL: Record<ProductStatus, string> = {
  active: "판매 중",
  soldout: "품절",
  hidden: "숨김",
};

export const SELLER_STATUS_LABEL: Record<SellerStatus, string> = {
  active: "판매 중",
  suspended: "판매 정지",
};

export const CARRIERS = [
  "CJ대한통운",
  "한진택배",
  "롯데택배",
  "우체국택배",
  "로젠택배",
  "GS25편의점택배",
  "기타",
] as const;

export function isValidTrackingNo(value: unknown): boolean {
  const v = String(value ?? "").trim();
  return /^[0-9A-Za-z-]{6,24}$/.test(v);
}

/** 주문 상태 자동 계산 — 품목들의 배송 상태 + 결제 상태에서 도출 */
export function deriveOrderStatus(itemStatuses: FulfillmentStatus[], paymentStatus: PaymentStatus): OrderStatus {
  const active = itemStatuses.filter((s) => s !== "canceled");
  if (itemStatuses.length > 0 && active.length === 0) return "canceled";
  if (active.length > 0) {
    if (active.every((s) => s === "delivered")) return "delivered";
    if (active.every((s) => s === "shipped" || s === "delivered")) return "shipped";
    if (active.some((s) => s === "preparing" || s === "shipped" || s === "delivered")) return "preparing";
  }
  return paymentStatus === "paid" ? "paid" : "placed";
}

/* ── 상품 입력 검증 (판매자 센터) ─────────────────────────────────────────── */

export type StoreProductInput = {
  name: string;
  brand: string;
  category: StoreCategoryId;
  summary: string;
  priceKrw: number;
  originalPriceKrw: number | null;
  stockQty: number | null;
  options: ProductOption[];
  nutrition: ProductNutrition | null;
  shippingFeeKrw: number;
  freeShippingOverKrw: number;
  detailMd: string;
  images: string[];
  emoji: string;
};

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

function toIntOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

export function validateStoreProductInput(raw: Record<string, unknown>): ValidationResult<StoreProductInput> {
  const name = String(raw.name ?? "").trim();
  if (name.length < 2 || name.length > 80) return { ok: false, error: "상품명을 2~80자로 입력해 주세요." };
  const brand = String(raw.brand ?? "").trim().slice(0, 40);
  const categoryRaw = String(raw.category ?? "").trim();
  if (!isStoreCategory(categoryRaw)) return { ok: false, error: "카테고리를 선택해 주세요." };
  const summary = String(raw.summary ?? "").trim().slice(0, 120);

  const priceKrw = toIntOrNull(raw.priceKrw);
  if (priceKrw === null || priceKrw < 100 || priceKrw > 10_000_000) {
    return { ok: false, error: "판매가는 100원 이상 10,000,000원 이하로 입력해 주세요." };
  }
  const originalPriceKrw = toIntOrNull(raw.originalPriceKrw);
  if (originalPriceKrw !== null) {
    if (originalPriceKrw < priceKrw) return { ok: false, error: "정상가는 판매가보다 작을 수 없습니다." };
    if (originalPriceKrw > 10_000_000) return { ok: false, error: "정상가가 너무 큽니다." };
  }
  const stockQty = toIntOrNull(raw.stockQty);
  if (stockQty !== null && (stockQty < 0 || stockQty > 1_000_000)) {
    return { ok: false, error: "재고는 0 이상 정수로 입력해 주세요. 비워 두면 무제한입니다." };
  }

  const optionsRaw = Array.isArray(raw.options) ? raw.options : [];
  if (optionsRaw.length > 30) return { ok: false, error: "옵션은 최대 30개까지 추가할 수 있습니다." };
  const options: ProductOption[] = [];
  for (const item of optionsRaw) {
    if (!item || typeof item !== "object") continue;
    const src = item as Record<string, unknown>;
    const label = String(src.label ?? "").trim();
    if (label.length < 1 || label.length > 40) return { ok: false, error: "옵션 이름을 1~40자로 입력해 주세요." };
    if (options.some((o) => o.label === label)) return { ok: false, error: `옵션 이름이 중복됩니다: ${label}` };
    const delta = toIntOrNull(src.priceDelta) ?? 0;
    if (delta < -1_000_000 || delta > 1_000_000) return { ok: false, error: "옵션 추가금이 너무 큽니다." };
    if (priceKrw + delta < 0) return { ok: false, error: `옵션 '${label}' 추가 후 가격이 0원 미만입니다.` };
    const stock = toIntOrNull(src.stock);
    if (stock !== null && (stock < 0 || stock > 1_000_000)) {
      return { ok: false, error: `옵션 '${label}' 재고는 0 이상 정수로 입력해 주세요.` };
    }
    options.push({ label, priceDelta: delta, stock });
  }

  const nutrition = parseProductNutrition(raw.nutrition);

  const shippingFeeKrw = toIntOrNull(raw.shippingFeeKrw) ?? DEFAULT_SHIPPING_FEE_KRW;
  if (shippingFeeKrw < 0 || shippingFeeKrw > 100_000) return { ok: false, error: "배송비는 0~100,000원으로 입력해 주세요." };
  const freeShippingOverKrw = toIntOrNull(raw.freeShippingOverKrw) ?? DEFAULT_FREE_SHIPPING_OVER_KRW;
  if (freeShippingOverKrw < 0 || freeShippingOverKrw > 1_000_000) {
    return { ok: false, error: "무료배송 기준 금액은 0~1,000,000원으로 입력해 주세요." };
  }

  const detailMd = String(raw.detailMd ?? "").trim().slice(0, 8000);
  const images = parseStoreImages(raw.images, 6);
  if (Array.isArray(raw.images) && raw.images.length > 6) return { ok: false, error: "이미지는 최대 6장까지 올릴 수 있습니다." };
  const emoji = String(raw.emoji ?? "").trim().slice(0, 8);

  return {
    ok: true,
    value: {
      name,
      brand,
      category: categoryRaw,
      summary,
      priceKrw,
      originalPriceKrw,
      stockQty,
      options,
      nutrition,
      shippingFeeKrw,
      freeShippingOverKrw,
      detailMd,
      images,
      emoji,
    },
  };
}

/* ── 상세 설명 간단 마크다운 파서 ─────────────────────────────────────────── */

/** 성분 입력 텍스트("BCAA 3,000mg" 줄 단위) → [{name, amount}] */
export function parseIngredientsText(text: string): { name: string; amount: string }[] {
  const out: { name: string; amount: string }[] = [];
  for (const raw of String(text ?? "").split(/\n|;/)) {
    const line = raw.trim();
    if (!line) continue;
    let name = line;
    let amount = "";
    // "이름, 함량" (쉼표 + 공백) — "3,000mg" 같은 천단위 쉼표와 구분
    const sep = line.match(/^(.+?),\s+(.+)$/);
    if (sep) {
      name = sep[1].trim();
      amount = sep[2].trim();
    } else {
      const m = line.match(/^(.+?)\s+(\d[\d,.\s]*(?:mg|g|mcg|ml|kcal|%|IU)?)$/i);
      if (m) {
        name = m[1].trim();
        amount = m[2].trim();
      }
    }
    if (!name) continue;
    out.push({ name: name.slice(0, 40), amount: amount.slice(0, 30) });
  }
  return out.slice(0, 24);
}


export type DetailBlock = { type: "h" | "p" | "li" | "quote" | "hr"; text: string };

export function parseDetailMd(md: string | null | undefined): DetailBlock[] {
  const out: DetailBlock[] = [];
  const lines = String(md ?? "").replace(/\r\n/g, "\n").split("\n");
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^-{3,}$/.test(line) || /^_{3,}$/.test(line)) {
      out.push({ type: "hr", text: "" });
    } else if (/^#{1,4}\s+/.test(line)) {
      out.push({ type: "h", text: line.replace(/^#{1,4}\s+/, "").trim() });
    } else if (/^[-*•]\s+/.test(line)) {
      out.push({ type: "li", text: line.replace(/^[-*•]\s+/, "").trim() });
    } else if (/^>\s?/.test(line)) {
      out.push({ type: "quote", text: line.replace(/^>\s?/, "").trim() });
    } else {
      out.push({ type: "p", text: line });
    }
  }
  return out;
}

/* ── 장바구니 계산 ────────────────────────────────────────────────────────── */

export type CartLine = {
  productId: string;
  optionLabel: string | null;
  qty: number;
  name: string;
  brand: string | null;
  image: string | null;
  emoji: string | null;
  category: StoreCategoryId;
  sellerId: string | null;
  sellerName: string;
  unitPrice: number;
  /** 이 옵션 기준 구매 가능 재고 (null = 무제한) */
  stockQty: number | null;
  shippingFeeKrw: number;
  freeShippingOverKrw: number;
};

export type CartSellerGroup = {
  sellerId: string | null;
  sellerName: string;
  subtotal: number;
  shippingFee: number;
  freeShippingOverKrw: number;
  remainingForFree: number;
  freeApplied: boolean;
  progressPct: number;
};

export type CartSummary = {
  count: number;
  subtotal: number;
  shippingFee: number;
  total: number;
  groups: CartSellerGroup[];
};

export function cartLineKey(productId: string, optionLabel: string | null | undefined): string {
  return `${productId}::${optionLabel ?? ""}`;
}

export function cartCount(lines: Pick<CartLine, "qty">[]): number {
  return lines.reduce((sum, l) => sum + Math.max(0, Math.trunc(Number(l.qty) || 0)), 0);
}

export function computeCartSummary(lines: CartLine[]): CartSummary {
  type RawGroup = { sellerId: string | null; sellerName: string; subtotal: number; rawFee: number; rawFreeOver: number };
  const rawGroups = new Map<string, RawGroup>();
  let subtotal = 0;
  let count = 0;
  for (const line of lines) {
    const qty = Math.max(0, Math.trunc(Number(line.qty) || 0));
    if (qty <= 0) continue;
    const lineTotal = Math.max(0, Math.round(line.unitPrice)) * qty;
    subtotal += lineTotal;
    count += qty;
    const key = line.sellerId ?? "__official__";
    const prev = rawGroups.get(key);
    if (prev) {
      prev.subtotal += lineTotal;
      // 같은 판매자 그룹: 배송비 최대, 무료배송 기준 최소(가장 유리한 기준)
      prev.rawFee = Math.max(prev.rawFee, Math.max(0, line.shippingFeeKrw));
      if (line.freeShippingOverKrw > 0 && prev.rawFreeOver > 0) {
        prev.rawFreeOver = Math.min(prev.rawFreeOver, line.freeShippingOverKrw);
      }
    } else {
      rawGroups.set(key, {
        sellerId: line.sellerId,
        sellerName: line.sellerName || "크루원 공식 스토어",
        subtotal: lineTotal,
        rawFee: Math.max(0, line.shippingFeeKrw),
        rawFreeOver: Math.max(0, line.freeShippingOverKrw),
      });
    }
  }
  let shippingTotal = 0;
  const groups: CartSellerGroup[] = [];
  for (const g of rawGroups.values()) {
    const fee = shippingFeeForGroup(g.subtotal, g.rawFee, g.rawFreeOver);
    shippingTotal += fee;
    groups.push({
      sellerId: g.sellerId,
      sellerName: g.sellerName,
      subtotal: g.subtotal,
      shippingFee: fee,
      freeShippingOverKrw: g.rawFreeOver,
      remainingForFree: remainingForFreeShipping(g.subtotal, g.rawFee, g.rawFreeOver),
      freeApplied: fee === 0,
      progressPct: freeShippingProgressPct(g.subtotal, g.rawFreeOver),
    });
  }
  return { count, subtotal, shippingFee: shippingTotal, total: subtotal + shippingTotal, groups };
}

/** 무통장입금 입금 안내 (판매자별 또는 공식 계좌) */
export type BankInstructionView = {
  sellerName: string;
  bankName: string;
  bankAccount: string;
  bankHolder: string;
  amount: number;
  isOfficial: boolean;
};

/** 주문 상품 (고객 주문 조회/주문 완료 화면) */
export type StoreOrderItemView = {
  id: string;
  productId: string | null;
  sellerId: string | null;
  sellerName: string;
  title: string;
  optionLabel: string | null;
  unitPriceKrw: number;
  qty: number;
  lineTotalKrw: number;
  carrier: string | null;
  trackingNo: string | null;
  fulfillmentStatus: FulfillmentStatus;
  fulfillmentLabel: string;
  shippedAt: string | null;
};

/** 고객 주문 조회·주문 완료 화면용 주문 뷰 */
export type StoreOrderView = {
  id: string;
  orderNo: string;
  createdAt: string;
  buyerMemberId: string | null;
  buyerName: string;
  buyerPhone: string;
  buyerEmail: string | null;
  receiverName: string;
  receiverPhone: string;
  zipCode: string | null;
  address1: string;
  address2: string | null;
  deliveryMemo: string | null;
  subtotalKrw: number;
  shippingFeeKrw: number;
  totalKrw: number;
  paymentMethod: PaymentMethod;
  paymentMethodLabel: string;
  paymentStatus: PaymentStatus;
  paymentStatusLabel: string;
  orderStatus: OrderStatus;
  orderStatusLabel: string;
  bankInstructions: BankInstructionView[];
  items: StoreOrderItemView[];
};

/* ── 주문 입력 검증 ───────────────────────────────────────────────────────── */

export type CheckoutInfo = {
  buyerName: string;
  buyerPhone: string;
  buyerEmail: string;
  receiverName: string;
  receiverPhone: string;
  zipCode: string;
  address1: string;
  address2: string;
  deliveryMemo: string;
};

export function validateCheckoutInput(raw: Record<string, unknown>): ValidationResult<CheckoutInfo> {
  const buyerName = String(raw.buyerName ?? "").trim().slice(0, 30);
  if (buyerName.length < 1) return { ok: false, error: "주문자 이름을 입력해 주세요." };
  const buyerPhone = normalizePhoneDigits(raw.buyerPhone);
  if (!isValidPhoneDigits(buyerPhone)) return { ok: false, error: "주문자 연락처를 정확히 입력해 주세요." };
  const buyerEmail = String(raw.buyerEmail ?? "").trim().slice(0, 120);
  if (buyerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)) return { ok: false, error: "이메일 형식을 확인해 주세요." };
  const receiverName = String(raw.receiverName ?? "").trim().slice(0, 30);
  if (receiverName.length < 1) return { ok: false, error: "받는 분 성함을 입력해 주세요." };
  const receiverPhone = normalizePhoneDigits(raw.receiverPhone);
  if (!isValidPhoneDigits(receiverPhone)) return { ok: false, error: "받는 분 연락처를 정확히 입력해 주세요." };
  const zipCode = String(raw.zipCode ?? "").trim().slice(0, 10);
  const address1 = String(raw.address1 ?? "").trim().slice(0, 200);
  if (address1.length < 2) return { ok: false, error: "배송지 주소를 입력해 주세요." };
  const address2 = String(raw.address2 ?? "").trim().slice(0, 100);
  const deliveryMemo = String(raw.deliveryMemo ?? "").trim().slice(0, 200);
  return {
    ok: true,
    value: { buyerName, buyerPhone, buyerEmail, receiverName, receiverPhone, zipCode, address1, address2, deliveryMemo },
  };
}
