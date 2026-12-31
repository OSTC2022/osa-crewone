import type { Metadata } from "next";

import { ShopCheckoutView } from "@/components/shop-checkout-view";
import { getSession } from "@/lib/auth";
import { getRequestLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import { getTossPaymentsConfig } from "@/lib/toss-payments-server";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: getMessages(await getRequestLocale()).shop.checkoutMetaTitle, robots: { index: false } };
}

export default async function ShopCheckoutPage() {
  const session = await getSession();
  const toss = getTossPaymentsConfig();
  return (
    <ShopCheckoutView
      prefill={{
        name: session?.member.name ?? "",
        phone: session?.member.phone ?? "",
        email: session?.member.email ?? "",
        memberId: session?.member.id ?? null,
      }}
      toss={{ enabled: toss.enabled, clientKey: toss.enabled ? toss.clientKey : "" }}
    />
  );
}
