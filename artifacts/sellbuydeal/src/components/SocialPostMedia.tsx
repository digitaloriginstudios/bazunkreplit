import { useAuth } from "@clerk/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Camera, Search, Tag, X } from "lucide-react";
import { socialApiUrl } from "@/lib/socialApi";
import { findSocialListings, type SocialListing } from "./SocialMarketplace";

export async function prepareSocialPhoto(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 20_000_000)
    throw new Error("Choose a JPEG, PNG or WebP photo up to 20 MB.");
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1440 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare this photo.");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL("image/jpeg", 0.78);
    if (!result.startsWith("data:image/jpeg;") || result.length > 1_333_350)
      throw new Error("Choose a smaller photo.");
    return result;
  } finally {
    image.close();
  }
}

export function SocialPostPhoto({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { getToken } = useAuth();
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    const load = async () => {
      try {
        const token = await getToken();
        if (!token || controller.signal.aborted) return;
        const response = await fetch(socialApiUrl(`posts/${id}/photo`), {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const photo = await response.blob();
        if (!controller.signal.aborted) {
          objectUrl = URL.createObjectURL(photo);
          setUrl(objectUrl);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { observer.disconnect(); void load(); }
    }, { rootMargin: "240px" });
    if (ref.current) observer.observe(ref.current);
    return () => {
      observer.disconnect();
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, getToken]);
  return <div ref={ref} className="social-post-photo">
    {url ? <img src={url} alt="Photo shared with this post" /> : failed ? <span>Photo unavailable</span> : <Camera aria-hidden="true" />}
  </div>;
}

export function SocialProductPicker({ onSelect, onClose }: { onSelect: (listing: SocialListing) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SocialListing[]>([]);
  const [status, setStatus] = useState("");
  const search = useRef<AbortController | null>(null);
  useEffect(() => () => search.current?.abort(), []);

  async function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    search.current?.abort();
    const controller = new AbortController();
    search.current = controller;
    setResults([]);
    setStatus("Searching…");
    try {
      const listings = await findSocialListings(new URLSearchParams({ q: query.trim(), limit: "8" }), controller.signal);
      if (!controller.signal.aborted) { setResults(listings); setStatus(listings.length ? "" : "No matching products."); }
    } catch {
      if (!controller.signal.aborted) setStatus("Could not search products. Try again.");
    }
  }

  return <form className="social-product-picker social-card" onSubmit={find}>
    <div className="social-actions">
      <label htmlFor="social-product-search">Tag a product</label>
      <button type="button" onClick={onClose} className="social-button" aria-label="Close product search"><X size={16} /></button>
    </div>
    <div className="social-actions">
      <input id="social-product-search" type="search" placeholder="Search marketplace products" value={query} onChange={(event) => setQuery(event.target.value)} maxLength={80} />
      <button type="submit" disabled={query.trim().length < 2} className="social-button"><Search size={16} /> Search</button>
    </div>
    {status && <p role="status">{status}</p>}
    {results.map((listing) => <button type="button" key={listing.id} className="social-button social-tag-result" onClick={() => onSelect(listing)}><Tag size={16} /> {listing.title}</button>)}
  </form>;
}
