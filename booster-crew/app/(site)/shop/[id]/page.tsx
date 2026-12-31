import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ShopProductView } from "@/components/shop-product-view";
import { getSession } from "@/lib/auth";
import { getRequestLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import { getSellerByMember } from "@/lib/seller-server";
import { getStoreProductById, getStoreProducts } from "@/lib/shop-store-server";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const p = await getStoreProductById(id);
  const shop = getMessages(await getRequestLocale()).shop;
  if (!p) return { title: shop.notFoundTitle };
  return {
    title: `${p.name}${shop.storeSuffix}`,
    description: p.summary ?? `${p.brand ?? ""} ${p.name} · ${p.sellerName}`.trim(),
    alternates: { canonical: `/shop/${p.id}` },
  };
}

export default async function ShopProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const product = await getStoreProductById(id);
  if (!product || product.status === "hidden" || product.sellerStatus === "suspended") notFound();

  const [session, all] = await Promise.all([getSession(), getStoreProducts()]);
  const seller = session ? await getSellerByMember(session.member.id) : null;
  const related = all
    .filter((x) => x.id !== product.id && x.category === product.category)
    .slice(0, 4);

  return (
    <ShopProductView
      product={product}
      related={related}
      viewer={{ isLoggedIn: Boolean(session), isSeller: Boolean(seller && seller.status === "active") }}
    />
  );
}
