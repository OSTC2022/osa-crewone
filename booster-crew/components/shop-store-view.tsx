"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { PartnerInquiryModal } from "@/components/partner-inquiry-modal";
import { ShopCartButton } from "@/components/shop-cart";
import { localizeStoreCategory, localizeStoreCategoryDesc } from "@/lib/i18n/labels";
import { formatMessage, type Messages } from "@/lib/i18n/messages";
import {
  STORE_CATEGORIES,
  formatWon,
  storeCategoryEmoji,
  type StoreCategoryId,
  type StoreProductView,
  type StoreSortKey,
} from "@/lib/shop-store";

export type ShopStoreViewer = { isLoggedIn: boolean; isSeller: boolean };

const SORT_OPTION_IDS: StoreSortKey[] = ["featured", "newest", "price_asc", "price_desc"];

function matchesQuery(p: StoreProductView, terms: string[]): boolean {
  if (terms.length === 0) return true;
  const hay = [p.name, p.brand ?? "", p.sellerName, p.summary ?? "", p.categoryLabel, ...p.options.map((o) => o.label)]
    .join(" ")
    .toLowerCase();
  return terms.every((t) => hay.includes(t));
}

function freeShippingBadge(p: StoreProductView, t: Messages["shop"], locale: string): string | null {
  if (p.shippingFeeKrw === 0) return t.freeShipping;
  if (p.freeShippingOverKrw > 0) return formatMessage(t.freeShippingOver, { amount: formatWon(p.freeShippingOverKrw, locale) });
  return null;
}

export function StoreProductCard({ p }: { p: StoreProductView }) {
  const { m, locale } = useI18n();
  const t = m.shop;
  const badge = freeShippingBadge(p, t, locale);
  const soldOut = p.soldOut;
  const categoryLabel = localizeStoreCategory(p.category, locale, p.categoryLabel);
  return (
    <Link
      href={`/shop/${p.id}`}
      data-testid={`shop-card-${p.id}`}
      data-category={p.category}
      data-soldout={soldOut ? "true" : "false"}
      className="group flex flex-col overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03),0_14px_32px_-24px_rgba(37,99,235,0.35)] transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-[0_2px_4px_rgba(15,23,42,0.04),0_20px_40px_-24px_rgba(37,99,235,0.5)]"
    >
      <div className="relative aspect-square w-full overflow-hidden bg-gradient-to-br from-[#eaf4ff] via-white to-[#f2f7ff]">
        {p.coverImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={p.coverImage}
            alt={p.name}
            loading="lazy"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[radial-gradient(120px_120px_at_30%_20%,rgba(56,189,248,0.22),transparent_70%),radial-gradient(140px_140px_at_80%_80%,rgba(37,99,235,0.16),transparent_70%)]">
            <span className="text-[46px] leading-none" aria-hidden="true">
              {p.emoji || storeCategoryEmoji(p.category)}
            </span>
            <span className="text-[10px] font-extrabold tracking-widest text-blue-500/70">{categoryLabel}</span>
          </div>
        )}

        {/* 좌상단 뱃지 */}
        <div className="absolute top-2 left-2 flex flex-col items-start gap-1">
          {soldOut ? (
            <span className="rounded-full bg-slate-900/85 px-2 py-0.5 text-[10px] font-extrabold text-white">{t.soldOut}</span>
          ) : null}
          {p.isFeatured && !soldOut ? (
            <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-extrabold text-white shadow-sm">
              {t.featured}
            </span>
          ) : null}
        </div>
        {p.discountPct > 0 && !soldOut ? (
          <span className="absolute top-2 right-2 rounded-full bg-red-500 px-2 py-0.5 text-[11px] font-extrabold text-white shadow-sm">
            {p.discountPct}%
          </span>
        ) : null}
        {badge && !soldOut ? (
          <span className="absolute bottom-2 left-2 rounded-full bg-white/95 px-2 py-0.5 text-[9.5px] font-extrabold text-emerald-700 shadow-sm ring-1 ring-emerald-100">
            🚚 {badge}
          </span>
        ) : null}

        {soldOut ? (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-900/45" data-testid="shop-soldout-overlay">
            <span className="rounded-full bg-white px-4 py-1.5 text-[13px] font-extrabold text-slate-800 shadow">{t.soldOut}</span>
          </div>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col p-3 sm:p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {p.brand ? <span className="text-[10.5px] font-extrabold tracking-wide text-blue-600">{p.brand}</span> : null}
          <span className="inline-flex max-w-full items-center gap-0.5 truncate rounded-full bg-sky-50 px-1.5 py-0.5 text-[9.5px] font-bold text-slate-500">
            🏪 <span className="truncate">{p.sellerName}</span>
          </span>
        </div>
        <h3 className="mt-1.5 line-clamp-2 text-[13.5px] font-extrabold leading-snug text-slate-900">{p.name}</h3>
        {p.summary ? <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-slate-500">{p.summary}</p> : null}

        <div className="flex-1" />

        <div className="mt-2.5 flex flex-wrap items-end gap-x-1.5 gap-y-0.5">
          {p.discountPct > 0 ? (
            <span className="text-[13px] font-extrabold text-red-500">{p.discountPct}%</span>
          ) : null}
          {p.hasPrice ? (
            <>
              <span className="text-[15.5px] font-extrabold tracking-tight text-slate-900">{formatWon(p.priceKrw, locale)}</span>
              {p.originalPriceKrw && p.originalPriceKrw > (p.priceKrw ?? 0) ? (
                <span className="text-[11px] font-semibold text-slate-400 line-through">{formatWon(p.originalPriceKrw, locale)}</span>
              ) : null}
            </>
          ) : (
            <span className="text-[12.5px] font-extrabold text-slate-600">{p.legacyPriceText || t.priceInquiry}</span>
          )}
        </div>
        {p.hasPrice ? (
          <p className="mt-1 text-[10px] font-semibold text-slate-400">
            {p.shippingFeeKrw === 0
              ? t.freeShipping
              : `${formatMessage(t.shippingFee, { fee: formatWon(p.shippingFeeKrw, locale) })}${
                  p.freeShippingOverKrw > 0
                    ? formatMessage(t.shippingFreeOver, { amount: formatWon(p.freeShippingOverKrw, locale) })
                    : ""
                }`}
          </p>
        ) : null}
      </div>
    </Link>
  );
}

export function ShopStoreView({ products, viewer }: { products: StoreProductView[]; viewer: ShopStoreViewer }) {
  const { m, locale } = useI18n();
  const t = m.shop;
  const [category, setCategory] = useState<"all" | StoreCategoryId>("all");
  const [sort, setSort] = useState<StoreSortKey>("featured");
  const [query, setQuery] = useState("");

  const terms = useMemo(
    () =>
      query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    [query],
  );

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) map.set(p.category, (map.get(p.category) ?? 0) + 1);
    return map;
  }, [products]);

  const visible = useMemo(() => {
    const list = products.filter((p) => (category === "all" || p.category === category) && matchesQuery(p, terms));
    const sorted = [...list];
    if (sort === "newest") sorted.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    else if (sort === "price_asc") {
      sorted.sort((a, b) => (a.priceKrw ?? Number.MAX_SAFE_INTEGER) - (b.priceKrw ?? Number.MAX_SAFE_INTEGER));
    } else if (sort === "price_desc") {
      sorted.sort((a, b) => (b.priceKrw ?? -1) - (a.priceKrw ?? -1));
    } else {
      // 추천순: 추천 상품 → 정렬순서 → 최신순
      sorted.sort(
        (a, b) =>
          Number(b.isFeatured) - Number(a.isFeatured) ||
          a.sortOrder - b.sortOrder ||
          (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0),
      );
    }
    return sorted;
  }, [products, category, terms, sort]);

  const activeCategoryLabel =
    category === "all"
      ? t.allProducts
      : localizeStoreCategory(category, locale, STORE_CATEGORIES.find((c) => c.id === category)?.label ?? t.productFallback);

  return (
    <div className="space-y-3.5 sm:space-y-5" data-testid="shop-page">
      {/* ── 컴팩트 헤더 (슬림 블루 바) ───────────────────────────────────── */}
      <section
        data-testid="shop-compact-header"
        className="relative overflow-hidden rounded-2xl border border-sky-200/90 bg-gradient-to-r from-[#e6f2ff] via-[#f6faff] to-[#ddebff] px-3 py-2.5 shadow-[0_10px_26px_-22px_rgba(37,99,235,0.5)] sm:rounded-[1.3rem] sm:px-5 sm:py-3.5"
      >
        <div className="pointer-events-none absolute -top-20 right-16 h-40 w-64 rounded-full bg-sky-300/25 blur-3xl" />

        <div className="relative flex flex-col gap-2 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-x-3 sm:gap-y-2.5">
          {/* 타이틀 (데스크톱은 좌측 · 액션 버튼은 우측 한 줄) */}
          <div className="order-1 flex min-w-0 items-center gap-2">
            <span className="hidden shrink-0 items-center gap-1 rounded-full bg-white/85 px-2 py-0.5 text-[10px] font-extrabold tracking-[0.16em] text-blue-600 ring-1 ring-sky-200 lg:inline-flex">
              🏁 CREWONE STORE
            </span>
            <h1 className="truncate text-[17px] leading-none font-extrabold tracking-tight text-slate-900 sm:text-[21px]">
              {t.storeTitle}
            </h1>
            <span className="hidden text-[12px] font-bold text-slate-500 md:inline">{t.storeSubtitle}</span>
          </div>

          {/* 액션 버튼 — 데스크톱은 타이틀 우측 한 줄, 모바일은 검색바 아래 한 줄 */}
          <div className="order-3 flex flex-wrap items-center gap-1.5 sm:order-2 sm:shrink-0 sm:flex-nowrap">
            <ShopCartButton className="h-8! gap-0.5! rounded-lg! px-2.5! text-[11.5px]! sm:h-9! sm:gap-1! sm:rounded-xl! sm:px-3! sm:text-[12px]!" />
            <PartnerInquiryModal triggerClassName="btn-primary h-8! rounded-lg! px-2.5! py-0! text-[11.5px]! shadow-none! sm:h-9! sm:rounded-xl! sm:px-3! sm:text-[12px]!" />
            <Link
              href="/shop/orders"
              data-testid="shop-orders-link"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 text-[11.5px] font-extrabold text-slate-700 shadow-sm transition hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700 sm:h-9 sm:rounded-xl sm:px-3 sm:text-[12px]"
            >
              {t.myOrders}
            </Link>
            {viewer.isSeller ? (
              <Link
                href="/seller"
                data-testid="shop-seller-center-link"
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-500 px-2.5 text-[11.5px] font-extrabold text-white shadow-sm transition hover:bg-emerald-600 sm:h-9 sm:rounded-xl sm:px-3 sm:text-[12px]"
              >
                {t.sellerCenter}
              </Link>
            ) : null}
            {!viewer.isLoggedIn ? (
              <Link
                href="/login?next=/shop"
                className="inline-flex h-8 items-center rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-[11.5px] font-extrabold text-blue-700 transition hover:bg-blue-100 sm:h-9 sm:rounded-xl sm:px-3 sm:text-[12px]"
              >
                {t.login}
              </Link>
            ) : null}
          </div>

          {/* 슬림 검색바 */}
          <label className="relative order-2 block sm:order-3 sm:col-span-2">
            <span className="sr-only">{t.searchAria}</span>
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[13px]" aria-hidden="true">
              🔍
            </span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              data-testid="shop-search-input"
              className="h-10 w-full rounded-xl border border-sky-200 bg-white pr-3 pl-9 text-[13px] font-semibold text-slate-900 shadow-[0_1px_2px_rgba(37,99,235,0.06)] placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-sky-300/60"
            />
          </label>
        </div>
      </section>

      {/* ── 카테고리 탭 + 정렬 ──────────────────────────────────────────── */}
      <section className="space-y-3" data-testid="shop-filter-bar">
        <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 py-0.5">
          <button
            type="button"
            onClick={() => setCategory("all")}
            aria-pressed={category === "all"}
            data-testid="shop-cat-all"
            className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-full border px-3.5 text-[12px] font-extrabold whitespace-nowrap transition-colors ${
              category === "all"
                ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50 hover:text-blue-700"
            }`}
          >
            {t.all}
            <span className={`text-[10.5px] tabular-nums ${category === "all" ? "text-white/80" : "text-slate-400"}`}>
              {products.length}
            </span>
          </button>
          {STORE_CATEGORIES.map((c) => {
            const active = category === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                aria-pressed={active}
                data-testid={`shop-cat-${c.id}`}
                className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-full border px-3.5 text-[12px] font-extrabold whitespace-nowrap transition-colors ${
                  active
                    ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                    : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50 hover:text-blue-700"
                }`}
              >
                <span aria-hidden="true">{c.emoji}</span>
                {localizeStoreCategory(c.id, locale, c.label)}
                <span className={`text-[10.5px] tabular-nums ${active ? "text-white/80" : "text-slate-400"}`}>
                  {counts.get(c.id) ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2">
          <p className="text-[12px] font-bold text-slate-600" data-testid="shop-result-count">
            {formatMessage(t.resultCount, { label: activeCategoryLabel, count: visible.length })}
            {query.trim() ? formatMessage(t.searchSuffix, { query: query.trim() }) : ""}
          </p>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as StoreSortKey)}
            aria-label={t.sortAria}
            data-testid="shop-sort"
            className="h-9 rounded-xl border border-sky-200 bg-white px-2.5 text-[12px] font-bold text-slate-700 focus:border-blue-400 focus:outline-none"
          >
            {SORT_OPTION_IDS.map((id) => (
              <option key={id} value={id}>
                {{ featured: t.sortFeatured, newest: t.sortNewest, price_asc: t.sortPriceAsc, price_desc: t.sortPriceDesc }[id]}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* ── 상품 그리드 ─────────────────────────────────────────────────── */}
      {visible.length === 0 ? (
        <section className="panel flex flex-col items-center gap-2 px-6 py-14 text-center" data-testid="shop-empty">
          <span className="text-[38px]" aria-hidden="true">
            {query.trim() ? "🔍" : "🛍️"}
          </span>
          <p className="text-[13.5px] font-extrabold text-slate-700">
            {query.trim() ? t.emptySearchTitle : products.length === 0 ? t.emptyNoProducts : t.emptyCategory}
          </p>
          <p className="text-[12px] text-slate-500">
            {query.trim() ? t.emptySearchBody : t.emptyBody}
          </p>
          {query.trim() || category !== "all" ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setCategory("all");
              }}
              className="btn-ghost mt-1 !px-4 !py-2 !text-[12px]"
            >
              {t.showAll}
            </button>
          ) : null}
        </section>
      ) : (
        <section
          data-testid="shop-grid"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4"
        >
          {visible.map((p) => (
            <StoreProductCard key={p.id} p={p} />
          ))}
        </section>
      )}

      {/* 카테고리 안내 */}
      {products.length > 0 && !query.trim() && category === "all" ? (
        <section className="grid grid-cols-1 gap-2 sm:grid-cols-5" data-testid="shop-category-guide">
          {STORE_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className="flex items-center gap-2.5 rounded-2xl border border-sky-100 bg-white px-3.5 py-2.5 text-left transition hover:border-blue-200 hover:bg-sky-50"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef6ff] text-[18px]" aria-hidden="true">
                {c.emoji}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[12px] font-extrabold text-slate-800">{localizeStoreCategory(c.id, locale, c.label)}</span>
                <span className="block truncate text-[10.5px] text-slate-500">{localizeStoreCategoryDesc(c.id, locale, c.desc)}</span>
              </span>
            </button>
          ))}
        </section>
      ) : null}

      {/* 최소 법적 고지 */}
      <p className="pt-2 text-center text-[10.5px] leading-relaxed text-slate-400" data-testid="shop-disclosure">
        {t.disclosure1}
        <br />
        {t.disclosure2}
      </p>
    </div>
  );
}
