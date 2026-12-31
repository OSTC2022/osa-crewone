"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { ShopCartButton, cartLineFromProduct, useShopCart } from "@/components/shop-cart";
import { localizeStoreCategory } from "@/lib/i18n/labels";
import { formatMessage } from "@/lib/i18n/messages";
import { StoreProductCard } from "@/components/shop-store-view";
import {
  effectiveOptionStock,
  formatWon,
  nutritionHasContent,
  optionUnitPrice,
  parseDetailMd,
  storeCategoryEmoji,
  type StoreProductView,
} from "@/lib/shop-store";

/** 인라인 **굵게** 렌더 */
function renderInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-extrabold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

function ProductDetailBody({ p }: { p: StoreProductView }) {
  const blocks = useMemo(() => parseDetailMd(p.detailMd), [p.detailMd]);
  if (blocks.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="shop-detail-body">
      {blocks.map((b, i) => {
        if (b.type === "hr") return <hr key={i} className="my-3 border-sky-100" />;
        if (b.type === "h") {
          return (
            <h3 key={i} className="pt-2 text-[14px] font-extrabold text-slate-900">
              {renderInline(b.text)}
            </h3>
          );
        }
        if (b.type === "li") {
          return (
            <p key={i} className="flex gap-1.5 text-[12.5px] leading-relaxed text-slate-600">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-blue-500" aria-hidden="true" />
              <span>{renderInline(b.text)}</span>
            </p>
          );
        }
        if (b.type === "quote") {
          return (
            <p key={i} className="rounded-xl border border-sky-100 bg-sky-50/70 px-3 py-2 text-[12px] text-slate-600">
              {renderInline(b.text)}
            </p>
          );
        }
        return (
          <p key={i} className="text-[12.5px] leading-relaxed text-slate-600">
            {renderInline(b.text)}
          </p>
        );
      })}
    </div>
  );
}

export function ShopProductView({
  product: p,
  related,
  viewer,
}: {
  product: StoreProductView;
  related: StoreProductView[];
  viewer: { isLoggedIn: boolean; isSeller: boolean };
}) {
  const router = useRouter();
  const cart = useShopCart();
  const { m, locale } = useI18n();
  const t = m.shop;
  const categoryLabel = localizeStoreCategory(p.category, locale, p.categoryLabel);
  const [imageIndex, setImageIndex] = useState(0);
  const [optionLabel, setOptionLabel] = useState<string | null>(() => {
    if (p.options.length === 1) return p.options[0].label;
    return null;
  });
  const [qty, setQty] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  function showToast(text: string) {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2200);
  }

  const selectedOption = p.options.find((o) => o.label === optionLabel) ?? null;
  const stock = effectiveOptionStock(p.stockQty, selectedOption);
  const maxQty = stock === null ? 99 : Math.max(1, Math.min(99, stock));
  const unitPrice = p.hasPrice ? optionUnitPrice(p.priceKrw ?? 0, selectedOption) : 0;
  const lineTotal = unitPrice * qty;
  const soldOut = p.soldOut || (p.options.length > 0 && selectedOption !== null && stock === 0);
  const needsOption = p.options.length > 0 && !selectedOption;
  const images = p.images.length > 0 ? p.images : p.coverImage ? [p.coverImage] : [];
  const currentImage = images[imageIndex] ?? null;
  const canOrder = p.hasPrice && p.status !== "hidden";

  function addToCart(openDrawer: boolean): boolean {
    if (!canOrder) return false;
    if (needsOption) {
      setError(t.optionRequired);
      return false;
    }
    if (stock === 0) {
      setError(t.optionSoldOut);
      return false;
    }
    setError(null);
    cart.addLine(cartLineFromProduct(p, optionLabel, unitPrice, stock), qty);
    if (openDrawer) {
      showToast(t.addedToCart);
      cart.setOpen(true);
    }
    return true;
  }

  function buyNow() {
    if (!addToCart(false)) return;
    cart.setOpen(false);
    router.push("/shop/checkout");
  }

  return (
    <div className="space-y-5" data-testid="shop-product-page" data-product-id={p.id}>
      {/* 상단 바 */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-[12px] font-bold text-slate-500">
          <Link
            href="/shop"
            data-testid="shop-back-link"
            className="inline-flex h-9 items-center gap-1 rounded-xl border border-sky-200 bg-white px-3 font-extrabold text-slate-700 transition hover:bg-sky-50 hover:text-blue-700"
          >
            {t.backToStore}
          </Link>
          <span className="hidden truncate text-slate-400 sm:inline">{categoryLabel}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {viewer.isSeller ? (
            <Link
              href="/seller"
              className="inline-flex h-10 items-center rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-[12px] font-extrabold text-emerald-700"
            >
              {t.sellerCenter}
            </Link>
          ) : null}
          <ShopCartButton />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        {/* ── 이미지 갤러리 ─────────────────────────────────────────────── */}
        <section className="lg:sticky lg:top-20">
          <div
            className="relative aspect-square w-full overflow-hidden rounded-3xl border border-sky-100 bg-gradient-to-br from-[#eaf4ff] via-white to-[#f2f7ff] shadow-[0_1px_2px_rgba(15,23,42,0.03),0_20px_44px_-28px_rgba(37,99,235,0.4)]"
            data-testid="shop-detail-image"
          >
            {currentImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={currentImage} alt={p.name} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[radial-gradient(220px_220px_at_25%_20%,rgba(56,189,248,0.24),transparent_70%),radial-gradient(260px_260px_at_80%_80%,rgba(37,99,235,0.18),transparent_70%)]">
                <span className="text-[92px] leading-none" aria-hidden="true">
                  {p.emoji || storeCategoryEmoji(p.category)}
                </span>
                <span className="text-[12px] font-extrabold tracking-[0.2em] text-blue-500/70">{categoryLabel}</span>
              </div>
            )}
            {p.discountPct > 0 ? (
              <span className="absolute top-3 left-3 rounded-full bg-red-500 px-2.5 py-1 text-[12px] font-extrabold text-white shadow">
                {p.discountPct}% OFF
              </span>
            ) : null}
            {p.soldOut ? (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-900/45">
                <span className="rounded-full bg-white px-5 py-2 text-[15px] font-extrabold text-slate-800 shadow">{t.soldOut}</span>
              </div>
            ) : null}
          </div>

          {images.length > 1 ? (
            <div className="no-scrollbar mt-2.5 flex gap-2 overflow-x-auto" data-testid="shop-detail-thumbs">
              {images.map((url, i) => (
                <button
                  key={url}
                  type="button"
                  onClick={() => setImageIndex(i)}
                  aria-label={formatMessage(t.nthImageAria, { n: i + 1 })}
                  className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 transition ${
                    i === imageIndex ? "border-blue-600" : "border-sky-100 opacity-70 hover:opacity-100"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          ) : null}
        </section>

        {/* ── 상품 정보 ─────────────────────────────────────────────────── */}
        <section className="space-y-4">
          <div className="panel p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-1.5">
              {p.brand ? (
                <span className="text-[12px] font-extrabold tracking-wide text-blue-600">{p.brand}</span>
              ) : null}
              <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10.5px] font-bold text-slate-600">
                {storeCategoryEmoji(p.category)} {categoryLabel}
              </span>
              <span className="inline-flex items-center gap-0.5 rounded-full bg-slate-900 px-2 py-0.5 text-[10.5px] font-bold text-white">
                🏪 {p.sellerName}
              </span>
              {p.isFeatured ? (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-extrabold text-amber-700">{t.featured}</span>
              ) : null}
            </div>

            <h1 className="mt-2 text-[21px] leading-tight font-extrabold tracking-tight text-slate-900 sm:text-[26px]" data-testid="shop-detail-name">
              {p.name}
            </h1>
            {p.summary ? <p className="mt-1.5 text-[13px] font-semibold leading-relaxed text-blue-600">{p.summary}</p> : null}

            {/* 가격 */}
            <div className="mt-3.5 border-t border-sky-100 pt-3.5" data-testid="shop-detail-price">
              {p.hasPrice ? (
                <>
                  {p.originalPriceKrw && p.originalPriceKrw > (p.priceKrw ?? 0) ? (
                    <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-400">
                      <span className="line-through">{formatWon(p.originalPriceKrw, locale)}</span>
                      <span className="font-extrabold text-red-500">{p.discountPct}%</span>
                    </div>
                  ) : null}
                  <div className="flex items-end gap-1.5">
                    <span className="text-[28px] leading-none font-extrabold tracking-tight text-slate-900 tabular-nums">
                      {formatWon(p.priceKrw, locale)}
                    </span>
                    {p.originalPriceKrw && p.originalPriceKrw > (p.priceKrw ?? 0) ? (
                      <span className="pb-0.5 text-[12px] font-bold text-slate-400 line-through">
                        {formatWon(p.originalPriceKrw, locale)}
                      </span>
                    ) : null}
                  </div>
                </>
              ) : (
                <div className="text-[18px] font-extrabold text-slate-700">
                  {p.legacyPriceText || t.priceInquiry}
                </div>
              )}
            </div>

            {/* 배송 안내 */}
            <div className="mt-3 rounded-2xl border border-sky-100 bg-[#f7fbff] px-3.5 py-2.5 text-[12px] font-semibold text-slate-600" data-testid="shop-detail-shipping">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  {t.shippingPrefix}
                  <b className="text-slate-800">{p.shippingFeeKrw === 0 ? t.free : formatWon(p.shippingFeeKrw, locale)}</b>
                </span>
                {p.freeShippingOverKrw > 0 ? (
                  <span>
                    {formatMessage(t.freeOverPrefix, { amount: formatWon(p.freeShippingOverKrw, locale) })}
                    <b className="text-emerald-700">{t.freeOverSuffix.trim()}</b>
                  </span>
                ) : null}
              </div>
              <div className="mt-1 text-[11px] font-semibold text-slate-500">{formatMessage(t.sellerDirect, { name: p.sellerName })}</div>
            </div>

            {/* 옵션 */}
            {p.options.length > 0 ? (
              <div className="mt-4" data-testid="shop-detail-options">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-extrabold text-slate-800">{t.optionSelect}</span>
                  {selectedOption ? (
                    <span className="text-[11px] font-semibold text-slate-500">
                      {t.selectedPrefix}
                      <b className="text-blue-700">{selectedOption.label}</b>
                    </span>
                  ) : null}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {p.options.map((o) => {
                    const oStock = effectiveOptionStock(p.stockQty, o);
                    const oSoldOut = oStock === 0;
                    const active = optionLabel === o.label;
                    return (
                      <button
                        key={o.label}
                        type="button"
                        disabled={oSoldOut}
                        onClick={() => {
                          setOptionLabel(o.label);
                          setError(null);
                          setQty((q) => Math.max(1, Math.min(q, oStock === null ? 99 : Math.max(1, oStock))));
                        }}
                        aria-pressed={active}
                        data-testid={`shop-option-${o.label}`}
                        className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-[12px] font-bold transition ${
                          oSoldOut
                            ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-300 line-through"
                            : active
                              ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                              : "border-sky-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-sky-50"
                        }`}
                      >
                        {o.label}
                        {o.priceDelta !== 0 ? (
                          <span className={active ? "text-white/80" : "text-slate-500"}>
                            {o.priceDelta > 0 ? "+" : "−"}
                            {formatWon(Math.abs(o.priceDelta), locale)}
                          </span>
                        ) : null}
                        {oSoldOut ? <span className="text-[10px]">{t.soldOut}</span> : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* 수량 + 합계 */}
            {canOrder ? (
              <div className="mt-4 flex items-center justify-between gap-3">
                <div className="inline-flex items-center rounded-xl border border-sky-200 bg-white">
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    disabled={qty <= 1 || soldOut}
                    aria-label={t.qtyDecAria}
                    data-testid="shop-qty-dec"
                    className="h-9 w-9 text-[16px] font-extrabold text-slate-600 disabled:opacity-30"
                  >
                    −
                  </button>
                  <span className="w-8 text-center text-[13.5px] font-extrabold text-slate-900 tabular-nums" data-testid="shop-qty-value">
                    {qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.min(maxQty, q + 1))}
                    disabled={qty >= maxQty || soldOut}
                    aria-label={t.qtyIncAria}
                    data-testid="shop-qty-inc"
                    className="h-9 w-9 text-[16px] font-extrabold text-slate-600 disabled:opacity-30"
                  >
                    +
                  </button>
                </div>
                <div className="text-right">
                  <div className="text-[10.5px] font-bold text-slate-500">
                    {stock === null ? t.stockPlenty : selectedOption || p.options.length === 0 ? formatMessage(t.stockLeft, { count: stock }) : t.stockAfterOption}
                  </div>
                  <div className="text-[19px] font-extrabold text-blue-700 tabular-nums" data-testid="shop-detail-total">
                    {formatWon(lineTotal, locale)}
                  </div>
                </div>
              </div>
            ) : null}

            {error ? (
              <p className="mt-2 text-[12px] font-bold text-red-600" data-testid="shop-detail-error" role="alert">
                {error}
              </p>
            ) : null}

            {/* 구매 버튼 */}
            {canOrder ? (
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => addToCart(true)}
                  disabled={soldOut || p.status === "soldout"}
                  data-testid="shop-add-to-cart"
                  className="btn-ghost flex-1 !border-blue-300 !py-3 !text-[13px] !font-extrabold !text-blue-700"
                >
                  {t.addToCart}
                </button>
                <button
                  type="button"
                  onClick={buyNow}
                  disabled={soldOut || p.status === "soldout"}
                  data-testid="shop-buy-now"
                  className="btn-primary flex-1 !py-3 !text-[13px]"
                >
                  {t.buyNow}
                </button>
              </div>
            ) : null}

            {p.status === "soldout" || p.soldOut ? (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-center text-[12.5px] font-extrabold text-slate-500" data-testid="shop-detail-soldout">
                {t.soldOutProduct}
              </div>
            ) : null}

            {!canOrder && p.legacyPurchaseUrl ? (
              <a
                href={p.legacyPurchaseUrl}
                target="_blank"
                rel="sponsored nofollow noopener noreferrer"
                className="btn-primary mt-4 w-full"
              >
                {p.legacyPurchaseLabel || t.buy} →
              </a>
            ) : null}
          </div>

          {/* 판매자 상점 카드 */}
          <div className="panel p-4" data-testid="shop-detail-seller">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#eaf4ff] to-[#dbeafe] text-[20px]" aria-hidden="true">
                🏪
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-[14px] font-extrabold text-slate-900">{p.sellerName}</p>
                  {p.sellerId ? (
                    <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9.5px] font-extrabold text-emerald-700">
                      {t.verifiedSeller}
                    </span>
                  ) : (
                    <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[9.5px] font-extrabold text-blue-700">
                      {t.officialStore}
                    </span>
                  )}
                </div>
                {p.sellerBio ? (
                  <p className="mt-1 text-[12px] leading-relaxed text-slate-600">{p.sellerBio}</p>
                ) : (
                  <p className="mt-1 text-[12px] text-slate-500">{t.sellerIntro}</p>
                )}
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] font-semibold text-slate-500">
                  <span>
                    {t.csLabel}
                    <b className="text-slate-700">{p.sellerCsContact || t.csDefault}</b>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* ── 영양 · 섭취 가이드 (아미노산·보충제·에너지젤 특화) ──────────── */}
      {nutritionHasContent(p.nutrition) && p.nutrition ? (
        <section
          data-testid="shop-nutrition-guide"
          className="relative overflow-hidden rounded-[1.5rem] border border-blue-900/25 bg-gradient-to-br from-[#0b1b3a] via-[#132f6b] to-[#1e40af] p-4 text-white shadow-[0_20px_50px_-30px_rgba(15,23,42,0.8)] sm:p-6"
        >
          <div className="pointer-events-none absolute -top-16 -right-10 h-48 w-48 rounded-full bg-sky-400/20 blur-3xl" />
          <div className="relative">
            <p className="text-[10.5px] font-extrabold tracking-[0.2em] text-sky-300">NUTRITION · INTAKE GUIDE</p>
            <h2 className="mt-1 flex items-center gap-1.5 text-[17px] font-extrabold">
              <span aria-hidden="true">🧬</span> {t.nutritionTitle}
            </h2>

            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {p.nutrition.servingSize ? (
                <div className="rounded-2xl border border-white/15 bg-white/10 px-3.5 py-3">
                  <div className="text-[10.5px] font-extrabold tracking-wide text-sky-200">{t.servingSize}</div>
                  <div className="mt-0.5 text-[15px] font-extrabold" data-testid="shop-nutrition-serving">
                    {p.nutrition.servingSize}
                  </div>
                </div>
              ) : null}
              {p.nutrition.timing ? (
                <div className="rounded-2xl border border-white/15 bg-white/10 px-3.5 py-3">
                  <div className="text-[10.5px] font-extrabold tracking-wide text-sky-200">{t.timing}</div>
                  <div className="mt-0.5 text-[15px] font-extrabold" data-testid="shop-nutrition-timing">
                    {p.nutrition.timing}
                  </div>
                </div>
              ) : null}
            </div>

            {p.nutrition.ingredients.length > 0 ? (
              <div className="mt-3 overflow-hidden rounded-2xl border border-white/15 bg-white/5">
                <table className="w-full text-left text-[12.5px]" data-testid="shop-nutrition-table">
                  <thead>
                    <tr className="border-b border-white/15 text-[10.5px] font-extrabold tracking-wide text-sky-200">
                      <th className="px-3.5 py-2">{t.ingredient}</th>
                      <th className="px-3.5 py-2 text-right">{t.amount}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.nutrition.ingredients.map((ing, i) => (
                      <tr key={`${ing.name}-${i}`} className="border-b border-white/10 last:border-0">
                        <td className="px-3.5 py-2 font-bold text-white">{ing.name}</td>
                        <td className="px-3.5 py-2 text-right font-extrabold text-sky-200 tabular-nums">
                          {ing.amount || "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            {p.nutrition.notes ? (
              <p className="mt-3 rounded-xl bg-white/10 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-sky-100">
                ⚠️ {p.nutrition.notes}
              </p>
            ) : null}
            <p className="mt-2 text-[10px] text-sky-200/70">
              {t.nutritionNote}
            </p>
          </div>
        </section>
      ) : null}

      {/* ── 상세 설명 ─────────────────────────────────────────────────── */}
      {parseDetailMd(p.detailMd).length > 0 ? (
        <section className="panel p-4 sm:p-5" data-testid="shop-detail-description">
          <h2 className="text-[15px] font-extrabold text-slate-900">{t.detailTitle}</h2>
          <div className="mt-2">
            <ProductDetailBody p={p} />
          </div>
        </section>
      ) : null}

      {/* ── 같은 카테고리 다른 상품 ───────────────────────────────────── */}
      {related.length > 0 ? (
        <section data-testid="shop-related">
          <h2 className="mb-2.5 text-[15px] font-extrabold text-slate-900">
            {formatMessage(t.relatedTitle, { category: categoryLabel })}
          </h2>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            {related.map((r) => (
              <StoreProductCard key={r.id} p={r} />
            ))}
          </div>
        </section>
      ) : null}

      {/* 토스트 */}
      {toast ? (
        <div
          data-testid="shop-toast"
          className="pointer-events-none fixed bottom-5 left-1/2 z-[95] -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-[12.5px] font-extrabold text-white shadow-lg"
        >
          {toast}
        </div>
      ) : null}
    </div>
  );
}
