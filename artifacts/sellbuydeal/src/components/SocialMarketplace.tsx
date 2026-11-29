import { useEffect, useState } from "react";
import { Flame, ShoppingBag, Tag } from "lucide-react";
import { Link } from "wouter";
import { marketplaceApiUrl } from "@/lib/socialApi";
import { productPrice } from "@/lib/socialActivity";

export type SocialListing = {
  id: number;
  title: string;
  price: string;
  currency: string;
  image: string | null;
  path?: string;
  publicUrlToken?: string;
  publicId?: string;
};

export async function findSocialListings(params: URLSearchParams, signal?: AbortSignal) {
  const response = await fetch(marketplaceApiUrl(`/api/listings?${params}`), { signal });
  if (!response.ok) throw new Error("Marketplace listings are temporarily unavailable.");
  return (await response.json()) as SocialListing[];
}

export function socialListingHref(listing: SocialListing) {
  return `/listing/${encodeURIComponent(listing.path || listing.publicUrlToken || listing.publicId || listing.id)}`;
}

export function ListingImage({ listing }: { listing: SocialListing }) {
  const image = listing.image?.startsWith("/api/") ? marketplaceApiUrl(listing.image) : listing.image;
  return image ? <img src={image} alt="" loading="lazy" /> : <ShoppingBag aria-hidden="true" />;
}

export function SocialProductCard({ listing }: { listing: SocialListing }) {
  return <Link className="social-product-card" href={socialListingHref(listing)}>
    <span className="social-product-thumb"><ListingImage listing={listing} /></span>
    <span><strong>{listing.title}</strong><span>{productPrice({ ...listing, currency: listing.currency || "GBP" })}</span></span>
    <span className="social-button social-primary"><Tag size={15} aria-hidden="true" /> Shop product</span>
  </Link>;
}

export function SocialTrending() {
  const [items, setItems] = useState<SocialListing[]>([]);
  const [state, setState] = useState<"loading" | "done" | "error">("loading");
  useEffect(() => {
    const controller = new AbortController();
    void findSocialListings(new URLSearchParams({ collection: "trending", limit: "4" }), controller.signal)
      .then((listings) => {
        if (!controller.signal.aborted) { setItems(listings.slice(0, 4)); setState("done"); }
      })
      .catch(() => { if (!controller.signal.aborted) setState("error"); });
    return () => controller.abort();
  }, []);
  return <section className="social-card social-trending" aria-labelledby="social-trending-title">
    <h2 id="social-trending-title"><Flame aria-hidden="true" /> Trending now</h2>
    {state === "loading" && <p role="status">Loading products…</p>}
    {items.length > 0 ? <div className="social-trending-grid">
      {items.map((listing) => <Link key={listing.id} href={socialListingHref(listing)}>
        <span className="social-trending-image"><ListingImage listing={listing} /></span>
        <strong>{listing.title}</strong>
        <span>{productPrice({ ...listing, currency: listing.currency || "GBP" })}</span>
      </Link>)}
    </div> : state !== "loading" && <Link className="social-button" href="/browse">Browse the marketplace</Link>}
  </section>;
}
