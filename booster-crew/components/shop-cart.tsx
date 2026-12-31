"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import { cartCount, cartLineKey, computeCartSummary, formatWon, type CartLine } from "@/lib/shop-store";

const STORAGE_KEY = "crewone_shop_cart_v1";

type AddLineInput = Omit<CartLine, "qty">;

type ShopCartContextValue = {
  lines: CartLine[];
  ready: boolean;
  count: number;
  open: boolean;
  setOpen: (open: boolean) => void;
  addLine: (line: AddLineInput, qty?: number) => void;
  setQty: (key: string, qty: number) => void;
  removeLine: (key: string) => void;
  clear: () => void;
};

const ShopCartContext = createContext<ShopCartContextValue | null>(null);

export function useShopCart(): ShopCartContextValue {
  const ctx = useContext(ShopCartContext);
  if (!ctx) throw new Error("ShopCartProvider 안에서만 사용할 수 있습니다.");
  return ctx;
}

function sanitizeStoredLines(raw: unknown): CartLine[] {
  if (!Array.isArray(raw)) return [];
  const out: CartLine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const src = item as Record<string, unknown>;
    const productId = typeof src.productId === "string" ? src.productId : "";
    if (!productId) continue;
    const qty = Math.max(1, Math.min(99, Math.trunc(Number(src.qty) || 1)));
    const unitPrice = Math.max(0, Math.round(Number(src.unitPrice) || 0));
    if (!unitPrice) continue;
    out.push({
      productId,
      optionLabel: typeof src.optionLabel === "string" && src.optionLabel ? src.optionLabel : null,
      qty,
      name: String(src.name ?? "상품").slice(0, 120),
      brand: typeof src.brand === "string" ? src.brand : null,
      image: typeof src.image === "string" ? src.image : null,
      emoji: typeof src.emoji === "string" ? src.emoji : null,
      category: (src.category as CartLine["category"]) ?? "gear",
      sellerId: typeof src.sellerId === "string" ? src.sellerId : null,
      sellerName: String(src.sellerName ?? "크루원 공식 스토어").slice(0, 40),
      unitPrice,
      stockQty: src.stockQty === null || src.stockQty === undefined ? null : Math.max(0, Math.trunc(Number(src.stockQty) || 0)),
      shippingFeeKrw: Math.max(0, Math.round(Number(src.shippingFeeKrw) || 0)),
      freeShippingOverKrw: Math.max(0, Math.round(Number(src.freeShippingOverKrw) || 0)),
    });
  }
  return out;
}

function clampQtyForLine(line: CartLine, qty: number): number {
  const max = line.stockQty === null ? 99 : Math.max(1, Math.min(99, line.stockQty));
  return Math.max(1, Math.min(max, Math.trunc(qty)));
}

export function ShopCartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);

  // localStorage → 상태 복원 (SSR 하이드레이션 불일치를 피하려고 마운트 후 1회 읽는다)
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (raw) setLines(sanitizeStoredLines(JSON.parse(raw)));
    } catch {
      // 손상된 저장값은 무시
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReady(true);
  }, []);

  // 상태 → localStorage
  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    } catch {
      // 저장 공간 부족 등은 무시
    }
  }, [lines, ready]);

  // 드로어 열림 동안 배경 스크롤 잠금 + ESC 닫기
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const addLine = useCallback((line: AddLineInput, qty = 1) => {
    setLines((prev) => {
      const key = cartLineKey(line.productId, line.optionLabel);
      const idx = prev.findIndex((l) => cartLineKey(l.productId, l.optionLabel) === key);
      if (idx >= 0) {
        const next = [...prev];
        const merged: CartLine = { ...next[idx], ...line };
        next[idx] = { ...merged, qty: clampQtyForLine(merged, next[idx].qty + qty) };
        return next;
      }
      const fresh: CartLine = { ...line, qty: 1 };
      return [...prev, { ...fresh, qty: clampQtyForLine(fresh, qty) }];
    });
  }, []);

  const setQty = useCallback((key: string, qty: number) => {
    setLines((prev) =>
      prev.map((l) => (cartLineKey(l.productId, l.optionLabel) === key ? { ...l, qty: clampQtyForLine(l, qty) } : l)),
    );
  }, []);

  const removeLine = useCallback((key: string) => {
    setLines((prev) => prev.filter((l) => cartLineKey(l.productId, l.optionLabel) !== key));
  }, []);

  const clear = useCallback(() => setLines([]), []);

  const count = useMemo(() => cartCount(lines), [lines]);

  const value: ShopCartContextValue = {
    lines,
    ready,
    count,
    open,
    setOpen,
    addLine,
    setQty,
    removeLine,
    clear,
  };

  return (
    <ShopCartContext.Provider value={value}>
      {children}
      <ShopCartDrawer />
    </ShopCartContext.Provider>
  );
}

/** 상단 장바구니 버튼 (담긴 수 배지) */
export function ShopCartButton({ className = "" }: { className?: string }) {
  const { count, setOpen } = useShopCart();
  const { m } = useI18n();
  const t = m.shop;
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label={formatMessage(t.cartOpenAria, { count })}
      data-testid="shop-cart-button"
      className={`relative inline-flex h-10 items-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3.5 text-[12.5px] font-extrabold text-slate-700 shadow-sm transition hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700 ${className}`}
    >
      <span aria-hidden="true" className="text-[15px] leading-none">
        🛒
      </span>
      <span className="hidden sm:inline">{t.cart}</span>
      {count > 0 ? (
        <span
          data-testid="shop-cart-badge"
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1.5 text-[10.5px] font-extrabold text-white tabular-nums"
        >
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </button>
  );
}

/** 장바구니 드로어/시트 — 모바일은 하단 시트, 데스크톱은 오른쪽 드로어 */
export function ShopCartDrawer() {
  const router = useRouter();
  const { lines, open, setOpen, setQty, removeLine } = useShopCart();
  const { m, locale } = useI18n();
  const t = m.shop;
  const summary = useMemo(() => computeCartSummary(lines), [lines]);

  if (!open) return null;

  function goCheckout() {
    setOpen(false);
    router.push("/shop/checkout");
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center sm:items-stretch sm:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={t.cart}
      data-testid="shop-cart-drawer"
    >
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
      <aside className="animate-rise relative z-10 flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-[0_0_60px_rgba(15,23,42,0.35)] sm:max-h-none sm:h-full sm:w-[420px] sm:rounded-none sm:rounded-l-3xl">
        <div className="flex shrink-0 items-center justify-between border-b border-sky-100 px-4 py-3.5">
          <div>
            <p className="text-[10px] font-extrabold tracking-widest text-blue-600">CART</p>
            <h2 className="text-[16px] font-extrabold text-slate-900">
              {t.cart} <span className="text-blue-600">{summary.count}</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={t.cartCloseAria}
            data-testid="shop-cart-close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-100 text-slate-500 hover:bg-sky-50 hover:text-blue-700"
          >
            ✕
          </button>
        </div>

        {lines.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-14 text-center">
            <span className="text-[40px]" aria-hidden="true">
              🛒
            </span>
            <p className="text-[13px] font-bold text-slate-600">{t.cartEmpty}</p>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                router.push("/shop");
              }}
              className="btn-primary !px-4 !py-2 !text-[12.5px]"
            >
              {t.browseStore}
            </button>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3.5">
              {/* 무료배송 게이지 — 판매자별 */}
              {summary.groups.map((g) => (
                <div
                  key={g.sellerId ?? "__official__"}
                  data-testid="shop-cart-free-gauge"
                  className={`rounded-xl border p-3 ${g.freeApplied ? "border-emerald-200 bg-emerald-50/70" : "border-sky-100 bg-sky-50/70"}`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11.5px] font-extrabold">
                    <span className="truncate text-slate-700">🚚 {g.sellerName}</span>
                    {g.freeApplied ? (
                      <span className="shrink-0 text-emerald-700">{t.freeApplied}</span>
                    ) : (
                      <span className="shrink-0 text-blue-700">{formatMessage(t.addMoreForFree, { amount: formatWon(g.remainingForFree, locale) })}</span>
                    )}
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white">
                    <div
                      className={`h-full rounded-full ${g.freeApplied ? "bg-emerald-500" : "bg-gradient-to-r from-blue-600 to-sky-400"}`}
                      style={{ width: `${g.progressPct}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10.5px] font-semibold text-slate-500">
                    <span>{formatMessage(t.cartItemsSubtotal, { amount: formatWon(g.subtotal, locale) })}</span>
                    <span>
                      {g.freeShippingOverKrw > 0
                        ? formatMessage(t.freeShippingThreshold, { amount: formatWon(g.freeShippingOverKrw, locale) })
                        : t.noShippingFee}
                    </span>
                  </div>
                </div>
              ))}

              <ul className="space-y-2.5">
                {lines.map((line) => {
                  const key = cartLineKey(line.productId, line.optionLabel);
                  const stockMax = line.stockQty === null ? 99 : Math.max(1, Math.min(99, line.stockQty));
                  return (
                    <li
                      key={key}
                      data-testid={`shop-cart-line-${line.productId}`}
                      className="flex gap-3 rounded-2xl border border-sky-100 bg-white p-2.5"
                    >
                      <div className="flex h-[68px] w-[68px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#eaf4ff] to-[#f7fbff]">
                        {line.image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={line.image} alt={line.name} className="h-full w-full object-cover" />
                        ) : (
                          <span className="text-[30px]" aria-hidden="true">
                            {line.emoji || "👟"}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-bold text-blue-600">{line.sellerName}</p>
                            <p className="truncate text-[12.5px] font-extrabold text-slate-900">{line.name}</p>
                            {line.optionLabel ? (
                              <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-500">{formatMessage(t.optionPrefix, { label: line.optionLabel })}</p>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            onClick={() => removeLine(key)}
                            aria-label={formatMessage(t.removeFromCartAria, { name: line.name })}
                            data-testid={`shop-cart-remove-${line.productId}`}
                            className="shrink-0 rounded-lg px-1.5 py-0.5 text-[11px] font-bold text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            {t.remove}
                          </button>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <div className="inline-flex items-center rounded-lg border border-sky-200 bg-white">
                            <button
                              type="button"
                              onClick={() => setQty(key, line.qty - 1)}
                              disabled={line.qty <= 1}
                              aria-label={t.qtyDecAria}
                              data-testid={`shop-cart-dec-${line.productId}`}
                              className="h-7 w-7 text-[14px] font-extrabold text-slate-600 disabled:opacity-30"
                            >
                              −
                            </button>
                            <span className="w-7 text-center text-[12.5px] font-extrabold text-slate-900 tabular-nums" data-testid={`shop-cart-qty-${line.productId}`}>
                              {line.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => setQty(key, line.qty + 1)}
                              disabled={line.qty >= stockMax}
                              aria-label={t.qtyIncAria}
                              data-testid={`shop-cart-inc-${line.productId}`}
                              className="h-7 w-7 text-[14px] font-extrabold text-slate-600 disabled:opacity-30"
                            >
                              +
                            </button>
                          </div>
                          <span className="text-[13px] font-extrabold text-slate-900 tabular-nums">
                            {formatWon(line.unitPrice * line.qty, locale)}
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="shrink-0 space-y-2 border-t border-sky-100 bg-[#f7fbff] px-4 py-3.5 pb-[max(0.9rem,env(safe-area-inset-bottom,0px))]">
              <div className="flex items-center justify-between text-[12px] font-semibold text-slate-600">
                <span>{t.itemsSubtotal}</span>
                <span data-testid="shop-cart-subtotal" className="tabular-nums">
                  {formatWon(summary.subtotal, locale)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[12px] font-semibold text-slate-600">
                <span>{t.shipping}</span>
                <span data-testid="shop-cart-shipping" className="tabular-nums">
                  {summary.shippingFee === 0 ? t.free : formatWon(summary.shippingFee, locale)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-dashed border-sky-200 pt-2 text-[15px] font-extrabold text-slate-900">
                <span>{t.totalDue}</span>
                <span data-testid="shop-cart-total" className="text-blue-700 tabular-nums">
                  {formatWon(summary.total, locale)}
                </span>
              </div>
              <button
                type="button"
                onClick={goCheckout}
                data-testid="shop-cart-checkout"
                className="btn-primary mt-1 w-full !py-3 !text-[14px]"
              >
                {t.orderCta}
              </button>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

/** 장바구니에 담기 헬퍼 — 상품 뷰(CartLine 입력)를 그대로 넣는다 */
export function cartLineFromProduct(
  p: {
    id: string;
    name: string;
    brand: string | null;
    coverImage: string | null;
    emoji: string | null;
    category: CartLine["category"];
    sellerId: string | null;
    sellerName: string;
    shippingFeeKrw: number;
    freeShippingOverKrw: number;
    stockQty: number | null;
  },
  optionLabel: string | null,
  unitPrice: number,
  stockQty: number | null,
): AddLineInput {
  return {
    productId: p.id,
    optionLabel,
    name: p.name,
    brand: p.brand,
    image: p.coverImage,
    emoji: p.emoji,
    category: p.category,
    sellerId: p.sellerId,
    sellerName: p.sellerName,
    unitPrice,
    stockQty,
    shippingFeeKrw: p.shippingFeeKrw,
    freeShippingOverKrw: p.freeShippingOverKrw,
  };
}
