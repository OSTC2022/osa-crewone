"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import {
  localizeFulfillmentStatus,
  localizeOrderStatus,
  localizePaymentMethod,
  localizePaymentStatus,
} from "@/lib/i18n/labels";
import { formatMessage } from "@/lib/i18n/messages";
import { formatPhoneKr, formatWon, type StoreOrderView } from "@/lib/shop-store";
import { formatKstDateTime } from "@/lib/kst";

function paymentBadgeClass(order: StoreOrderView): string {
  if (order.paymentStatus === "paid") return "bg-emerald-50 text-emerald-700";
  if (order.paymentStatus === "pending") return "bg-amber-50 text-amber-700";
  if (order.paymentStatus === "failed") return "bg-red-50 text-red-600";
  return "bg-slate-100 text-slate-600";
}

function orderBadgeClass(order: StoreOrderView): string {
  if (order.orderStatus === "delivered") return "bg-emerald-600 text-white";
  if (order.orderStatus === "shipped") return "bg-blue-600 text-white";
  if (order.orderStatus === "preparing" || order.orderStatus === "paid") return "bg-blue-50 text-blue-700";
  if (order.orderStatus === "canceled") return "bg-slate-200 text-slate-600";
  return "bg-sky-50 text-slate-600";
}

function fulfillmentBadgeClass(status: string): string {
  if (status === "delivered") return "bg-emerald-50 text-emerald-700";
  if (status === "shipped") return "bg-blue-600 text-white";
  if (status === "preparing") return "bg-blue-50 text-blue-700";
  if (status === "canceled") return "bg-slate-100 text-slate-500";
  return "bg-sky-50 text-slate-600";
}

export function ShopOrderCard({ order }: { order: StoreOrderView }) {
  const { m, locale } = useI18n();
  const t = m.shop;
  return (
    <article
      data-testid={`shop-order-card-${order.orderNo}`}
      data-order-no={order.orderNo}
      data-order-status={order.orderStatus}
      data-payment-status={order.paymentStatus}
      className="panel overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-100 bg-[#f7fbff] px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[13.5px] font-extrabold tracking-wide text-blue-700" data-testid="shop-order-card-no">
              {order.orderNo}
            </span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${paymentBadgeClass(order)}`} data-testid="shop-order-payment-badge">
              {localizePaymentStatus(order.paymentStatus, order.paymentMethod, locale, order.paymentStatusLabel)}
            </span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${orderBadgeClass(order)}`} data-testid="shop-order-status-badge">
              {localizeOrderStatus(order.orderStatus, locale, order.orderStatusLabel)}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] font-semibold text-slate-500">
            {formatKstDateTime(order.createdAt)} · {localizePaymentMethod(order.paymentMethod, locale, order.paymentMethodLabel)}
          </p>
        </div>
        <div className="text-right">
          <div className="text-[10px] font-bold text-slate-500">{t.totalPaid}</div>
          <div className="text-[15px] font-extrabold text-slate-900 tabular-nums">{formatWon(order.totalKrw, locale)}</div>
        </div>
      </div>

      <div className="space-y-2 px-4 py-3">
        <ul className="space-y-2">
          {order.items.map((it) => (
            <li key={it.id} className="rounded-xl border border-sky-100 bg-white px-3 py-2.5" data-testid={`shop-order-item-${it.id}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10.5px] font-bold text-blue-600">
                    {it.sellerId ? `🏪 ${it.sellerName}` : t.officialStore}
                  </p>
                  <p className="mt-0.5 text-[13px] font-extrabold leading-snug text-slate-900">{it.title}</p>
                  <p className="mt-0.5 text-[11px] font-semibold text-slate-500">
                    {it.optionLabel ? `${it.optionLabel} · ` : ""}
                    {formatMessage(t.qtyShort, { price: formatWon(it.unitPriceKrw, locale), qty: it.qty })}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-extrabold ${fulfillmentBadgeClass(it.fulfillmentStatus)}`} data-testid="shop-order-fulfillment-badge">
                    {localizeFulfillmentStatus(it.fulfillmentStatus, locale, it.fulfillmentLabel)}
                  </span>
                  <div className="mt-1 text-[12.5px] font-extrabold text-slate-900 tabular-nums">{formatWon(it.lineTotalKrw, locale)}</div>
                </div>
              </div>
              {it.trackingNo ? (
                <div
                  data-testid="shop-order-tracking"
                  className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[11.5px] font-bold text-blue-800"
                >
                  🚚 {it.carrier || t.courier} <span className="font-mono tracking-wide">{it.trackingNo}</span>
                </div>
              ) : null}
            </li>
          ))}
        </ul>

        {order.paymentMethod === "bank_transfer" && order.paymentStatus === "pending" && order.bankInstructions.length > 0 ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11.5px] text-amber-800" data-testid="shop-order-bank-hint">
            <p className="font-extrabold">{t.depositPending}</p>
            {order.bankInstructions.map((b, i) => (
              <p key={i} className="mt-1 font-semibold">
                {b.bankAccount ? (
                  <>
                    {b.isOfficial ? t.officialAccount : formatMessage(t.sellerAccount, { name: b.sellerName })}: <b>{b.bankName} {b.bankAccount}</b>
                    {b.bankHolder ? ` (${b.bankHolder})` : ""} · {formatWon(b.amount, locale)}
                  </>
                ) : (
                  <span>{formatMessage(t.accountNote, { orderNo: order.orderNo })}</span>
                )}
              </p>
            ))}
          </div>
        ) : null}

        <div className="rounded-xl bg-[#f7fbff] px-3 py-2 text-[11.5px] font-semibold leading-relaxed text-slate-600">
          <span className="font-extrabold text-slate-800">{t.shippingTo}</span> · {order.receiverName} ({formatPhoneKr(order.receiverPhone)})
          <br />
          {order.zipCode ? `(${order.zipCode}) ` : ""}
          {order.address1} {order.address2 ?? ""}
          {order.deliveryMemo ? formatMessage(t.memoLine, { memo: order.deliveryMemo }) : ""}
          <br />
          {formatMessage(t.itemSubtotalLine, {
            subtotal: formatWon(order.subtotalKrw, locale),
            shipping: order.shippingFeeKrw === 0 ? t.free : formatWon(order.shippingFeeKrw, locale),
          })}
        </div>
      </div>
    </article>
  );
}

export function ShopOrdersView({
  initialOrders,
  isLoggedIn,
  memberName,
  prefillOrderNo,
}: {
  initialOrders: StoreOrderView[];
  isLoggedIn: boolean;
  memberName: string;
  prefillOrderNo: string;
}) {
  const router = useRouter();
  const { m, locale } = useI18n();
  const t = m.shop;
  const [orders, setOrders] = useState<StoreOrderView[]>(initialOrders);
  const [scope, setScope] = useState<"member" | "guest">(isLoggedIn ? "member" : "guest");
  const [orderNo, setOrderNo] = useState(prefillOrderNo);
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError(null);
    const no = orderNo.trim().toUpperCase();
    if (!no) {
      setError(t.errOrderNo);
      return;
    }
    if (phone.replace(/[^0-9]/g, "").length < 9) {
      setError(t.errPhone);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(
        `/api/shop/orders?orderNo=${encodeURIComponent(no)}&phone=${encodeURIComponent(phone.trim())}`,
        { cache: "no-store" },
      );
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; orders?: StoreOrderView[] };
      if (!res.ok || data.ok !== true) {
        throw new Error(data.error ?? t.errNotFound);
      }
      setOrders(data.orders ?? []);
      setScope("guest");
      setSearched(true);
    } catch (err) {
      setOrders([]);
      setError(err instanceof Error ? err.message : t.errNotFound);
      setSearched(true);
    } finally {
      setLoading(false);
    }
  }

  async function refreshMemberOrders() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/shop/orders", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; orders?: StoreOrderView[] };
      if (res.ok && data.ok === true) setOrders(data.orders ?? []);
    } finally {
      setLoading(false);
      router.refresh();
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="shop-orders-page">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link
            href="/shop"
            className="inline-flex h-9 items-center gap-1 rounded-xl border border-sky-200 bg-white px-3 text-[12px] font-extrabold text-slate-700 hover:bg-sky-50 hover:text-blue-700"
          >
            {t.backStore}
          </Link>
          <h1 className="text-[19px] font-extrabold tracking-tight text-slate-900">{t.ordersTitle}</h1>
        </div>
        {isLoggedIn ? (
          <button
            type="button"
            onClick={() => void refreshMemberOrders()}
            disabled={loading}
            data-testid="shop-orders-refresh"
            className="inline-flex h-9 items-center rounded-xl border border-sky-200 bg-white px-3 text-[12px] font-extrabold text-slate-600 hover:bg-sky-50"
          >
            {t.refresh}
          </button>
        ) : null}
      </div>

      {isLoggedIn ? (
        <p className="text-[12px] font-semibold text-slate-500" data-testid="shop-orders-summary">
          {formatMessage(t.ordersFor, { name: memberName })}
          <b className="text-blue-600">{formatMessage(t.ordersCount, { count: orders.length })}</b>
          {t.ordersIntroAfter}
        </p>
      ) : (
        <>
          <p className="text-[12px] font-semibold text-slate-500">
            {t.guestNote}
          </p>
          <form onSubmit={(e) => void lookup(e)} className="panel space-y-2.5 p-4" data-testid="shop-orders-lookup-form">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="block">
                <span className="text-[11px] font-bold text-slate-500">{t.orderNoLabel}</span>
                <input
                  value={orderNo}
                  onChange={(e) => setOrderNo(e.target.value.toUpperCase())}
                  placeholder="CO-20261226-XXXX"
                  data-testid="shop-orders-order-no"
                  className="field mt-1 !py-2.5 font-mono !text-[13px]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-bold text-slate-500">{t.phoneOrderLabel}</span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="010-0000-0000"
                  inputMode="tel"
                  data-testid="shop-orders-phone"
                  className="field mt-1 !py-2.5 !text-[13px] tabular-nums"
                />
              </label>
            </div>
            <button type="submit" disabled={loading} data-testid="shop-orders-lookup-submit" className="btn-primary w-full !py-2.5 !text-[13px]">
              {loading ? t.searching : t.searchOrder}
            </button>
            <p className="text-center text-[11px] text-slate-400">
              {locale === "en" ? (
                <>
                  <Link href="/login?next=/shop/orders" className="font-bold text-blue-600 underline">
                    Log in
                  </Link>{" "}
                  to see your orders right away.
                </>
              ) : (
                <>
                  회원이라면 <Link href="/login?next=/shop/orders" className="font-bold text-blue-600 underline">로그인</Link>하면 주문 목록을 바로 볼 수 있어요.
                </>
              )}
            </p>
          </form>
        </>
      )}

      {error ? (
        <div role="alert" data-testid="shop-orders-error" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] font-bold text-red-600">
          {error}
        </div>
      ) : null}

      {orders.length === 0 ? (
        <div className="panel px-6 py-12 text-center" data-testid="shop-orders-empty">
          <span className="text-[38px]" aria-hidden="true">
            📦
          </span>
          <p className="mt-2 text-[13.5px] font-extrabold text-slate-700">
            {scope === "guest" && searched ? t.noMatchOrder : t.noOrders}
          </p>
          <p className="mt-1 text-[12px] text-slate-500">
            {isLoggedIn ? t.noOrdersBodyLogged : t.noOrdersBodyGuest}
          </p>
          <Link href="/shop" className="btn-primary mt-4 !px-5 !py-2.5 !text-[13px]">
            {t.goStore}
          </Link>
        </div>
      ) : (
        <div className="space-y-3" data-testid="shop-orders-list">
          {orders.map((o) => (
            <ShopOrderCard key={o.id} order={o} />
          ))}
        </div>
      )}
    </div>
  );
}
