import type { Metadata } from "next";

import { ShopOrdersView } from "@/components/shop-orders-view";
import { getSession } from "@/lib/auth";
import { getRequestLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import { listOrdersForMember } from "@/lib/shop-store-server";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: getMessages(await getRequestLocale()).shop.ordersMetaTitle, robots: { index: false } };
}

export default async function ShopOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ no?: string }>;
}) {
  const sp = await searchParams;
  const session = await getSession();
  const orders = session ? await listOrdersForMember(session.member.id) : [];
  return (
    <ShopOrdersView
      initialOrders={orders}
      isLoggedIn={Boolean(session)}
      memberName={session?.member.name ?? ""}
      prefillOrderNo={(sp.no ?? "").trim().toUpperCase()}
    />
  );
}
