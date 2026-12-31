import type { Metadata } from "next";

import { ShopStoreView } from "@/components/shop-store-view";
import { getSession } from "@/lib/auth";
import { getRequestLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import { getSellerByMember } from "@/lib/seller-server";
import { getStoreProducts } from "@/lib/shop-store-server";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const shop = getMessages(await getRequestLocale()).shop;
  return {
    title: shop.metaTitle,
    description: shop.metaDescription,
    alternates: { canonical: "/shop" },
  };
}

export default async function ShopPage() {
  const session = await getSession();
  const [products, seller] = await Promise.all([
    getStoreProducts(),
    session ? getSellerByMember(session.member.id) : Promise.resolve(null),
  ]);

  return (
    <ShopStoreView
      products={products}
      viewer={{
        isLoggedIn: Boolean(session),
        isSeller: Boolean(seller && seller.status === "active"),
      }}
    />
  );
}
