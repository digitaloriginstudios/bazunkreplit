import { AddToCollection } from "@/components/AddToCollection";
import { useToast } from "@/hooks/use-toast";
import { shippingCountries, shippingCountryLabel, shippingZoneLabel, shipsToCountry } from "@/lib/listingShipping";
import {useSeoMetadata} from "@/hooks/useSeoMetadata";
import { createPortal } from "react-dom";
import { ProductDiscovery, rememberViewedListing } from "@/components/ProductDiscovery";
import { MarketplaceLoader } from "@/components/MarketplaceLoader";
import { ListingProductGallery } from "@/components/listing/ListingProductGallery";
import { SellerCard } from "@/components/listing/ListingSellerCard";
import { TrustProofBuyerPanel } from "@/components/listing/TrustProofBuyerPanel";
import { useFeature } from "@/components/FeatureGate";
import { useRawSettings } from "@/context/SiteSettingsContext";
import { RelatedListingsBox } from "@/components/listing/RelatedListingsBox";
import { ListingDetailsSection, ListingDeliverySection, ListingPurchaseSection, ListingSellerSection } from "@/components/listing/ListingSections";
import { useMarketplaceLoadingDelay } from "@/components/useMarketplaceLoadingDelay";
import { useState, useEffect, type ReactNode } from "react";
import { useParams, Link, useLocation as useWouter } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import {
  Heart, Eye, Users, MapPin, CheckCircle2, Star, Share2, Copy, Link2, ExternalLink,
  ShoppingCart, Tag, MessageSquare, Shield, Truck, Grid3X3,
  ChevronLeft, ChevronRight, ChevronDown, Package, Calendar, Flag, ArrowRight, Zap, TrendingUp,
  BookOpen, Hash, Info, List, FileText, Flame, Phone, Mail, Globe2, Plane, Box, BadgeCheck,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { BuyerProtectionBadge } from "@/components/BuyerProtectionBadge";
import { VariantSelector } from "@/components/VariantSelector";
import { ALL_PRODUCTS } from "@/data/products";
import { CATEGORIES } from "@/data/categories";
import { useCart } from "@/context/CartContext";
import { useWatchlist } from "@/context/WatchlistContext";
import { useOffers } from "@/context/OfferContext";
import { useCurrency } from "@/context/CurrencyContext";
import { useAuth } from "@/context/AuthContext";
import { useSession } from "@clerk/react";
import { SellerProfileCard } from "@/components/SellerProfileCard";
import { useLanguage } from "@/context/LanguageContext";

const API_BASE=(import.meta.env.VITE_API_URL||import.meta.env.VITE_API_BASE_URL||"https://bazunk-api.onrender.com").replace(/\/$/,"");

const CONDITION_COLORS: Record<string, string> = {
  "new":        "bg-emerald-100 text-emerald-700 border-emerald-200",
  "brand-new":  "bg-emerald-100 text-emerald-700 border-emerald-200",
  "like new":   "bg-teal-100 text-teal-700 border-teal-200",
  "like-new":   "bg-teal-100 text-teal-700 border-teal-200",
  "good":       "bg-blue-100 text-blue-700 border-blue-200",
  "fair":       "bg-yellow-100 text-yellow-700 border-yellow-200",
  "poor":       "bg-red-100 text-red-700 border-red-200",
};

const CONDITION_DESC: Record<string, string> = {
  "new":        "Never used, in original packaging",
  "brand-new":  "Never used, in original packaging",
  "like new":   "Used once or twice, excellent condition",
  "like-new":   "Used once or twice, excellent condition",
  "good":       "Used but well maintained",
  "fair":       "Shows wear but fully functional",
  "poor":       "Significant wear, may need repair",
};

function getProductImages(image: string, gallery?: string[]) {
  return [...new Set([image, ...(gallery ?? [])].filter((src): src is string =>
    typeof src === "string" && src.trim().length > 0))].slice(0, 12);
}

function normaliseCondition(raw: unknown): string {
  const s = String(raw ?? "").toLowerCase().trim();
  if (s === "brand-new" || s === "brand new") return "brand-new";
  if (s === "like-new" || s === "like new") return "like-new";
  if (s === "new") return "new";
  if (s === "good") return "good";
  if (s === "fair") return "fair";
  if (s === "poor") return "poor";
  return "good";
}

type SpecRow = { key: string; value: string };
type SupplierOption = { sku: string; label: string; quantity: number; price: number; priceGbp: number | null; image?: string | null };
type ApiListingExtra = { supplierReviewSummary?: {rating: string | number | null; review_count: number | null}; supplierReviews?: {id:string;rating:number;review_text:string;reviewer_alias:string|null;variation_label:string|null;reviewed_at:string|null}[]; listingVideo?: { src: string; embedded: boolean; poster?: string }; supplierOptions?: SupplierOption[]; _publicUrlToken?: string | null; _gallery?: string[]; _sellerEmail?: string; _sellerName?: string; _sellerUsername?: string; _publicId?: string | null; _promotions?: string[]; _tags?: string[]; _specifications?: SpecRow[]; subcategory?: string; extra_categories?: string; shipOrigin?: string; shipOriginOther?: string; shipZone?: string; carrier?: string; shippingPrice?: number; handlingCharge?: number; quantity?: number; sku?: string; listingCurrency?: string; isAliExpress?: boolean; aliExpressOptions?: { token: string; label: string; quantity: number | null }[]; dispatchTime?: string; deliveryEstimate?: string };

const TAG_COLORS = [
  "bg-[#4A5CE8]/10 text-[#4A5CE8]",
  "bg-[#F26B21]/10 text-[#F26B21]",
  "bg-emerald-100 text-emerald-700",
  "bg-violet-100 text-violet-700",
  "bg-pink-100 text-pink-700",
  "bg-amber-100 text-amber-700",
  "bg-cyan-100 text-cyan-700",
];

function mapApiToProduct(l: Record<string, unknown>): typeof ALL_PRODUCTS[0] & ApiListingExtra {
  let parsedSpecs: SpecRow[] | undefined;
  let gallery: string[] = [];
  let isAliExpress = false;
  let supplierOptions: SupplierOption[] = [];
  let dispatchTime: string | undefined;
  let deliveryEstimate: string | undefined;
  let listingVideo: ApiListingExtra["listingVideo"];
  try {
    const parsed = typeof l.specifications === "string" ? JSON.parse(l.specifications) : l.specifications;
    const video = parsed?.listing_video;
    if (typeof video?.assetId === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(video.assetId)) {
      listingVideo = { src: API_BASE + "/api/listing-media/" + video.assetId, embedded: false };
    } else if (typeof video?.embed === "string" && /^https:\/\/(?:www\.youtube-nocookie\.com\/embed\/[\w-]{11}|player\.vimeo\.com\/video\/\d{1,15}(?:\?h=[a-f0-9]{6,32})?)$/i.test(video.embed)) {
      listingVideo = { src: video.embed, embedded: true };
    }
    isAliExpress = typeof parsed?.source === "string" && parsed.source.toLowerCase() === "aliexpress";
    if (!listingVideo && isAliExpress && typeof parsed?.supplier_video_url === "string") {
      try { const u = new URL(parsed.supplier_video_url); if (u.protocol === "https:" && !u.username && !u.password && !u.port && /(^|\.)(alicdn\.com|aliexpress-media\.com|aliexpress\.com)$/i.test(u.hostname) && /\.mp4$/i.test(u.pathname)) listingVideo = {src:u.href,embedded:false,poster:typeof parsed.supplier_video_poster === 'string' && /^https:\/\//i.test(parsed.supplier_video_poster) ? parsed.supplier_video_poster : undefined}; } catch {}
    }
    supplierOptions = Array.isArray(parsed?.aliexpress_options) ? parsed.aliexpress_options : [];
    dispatchTime = typeof parsed?.dispatch_time === "string" ? parsed.dispatch_time : undefined;
    deliveryEstimate = typeof parsed?.delivery_estimate === "string" ? parsed.delivery_estimate : undefined;
    parsedSpecs = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.details) ? parsed.details : [];
    gallery = Array.isArray(parsed?.admin_gallery_images) ? parsed.admin_gallery_images.filter((p: unknown) => typeof p === "string").slice(0, 30) : Array.isArray(parsed?.photos) ? parsed.photos.filter((p: unknown) => typeof p === "string").slice(0, 10) : [];
  } catch { parsedSpecs = []; }
  const tagsRaw = typeof l.tags === "string" && l.tags.trim() ? l.tags.split(",").map((t) => t.trim()).filter(Boolean) : undefined;
  return {
    id: l.id as number,
    title: l.title as string,
    price: parseFloat(l.price as string),
    condition: normaliseCondition(l.condition) as typeof ALL_PRODUCTS[0]["condition"],
    category: (l.category as string) ?? "",
    subcategory: (l.subcategory as string) ?? "",
    image: (l.image as string) ?? "",
    views: (l.views as number) ?? 0,
    watchers: (l.watchers as number) ?? 0,
    verified: (l.sellerVerified as boolean) ?? false,
    location: ((l.shipOriginOther as string) || (l.shipOrigin as string) || "UK"),
    listed: (l.createdAt as string) ?? new Date().toISOString(),
    description: (l.description as string) ?? "",
    extra_categories: (l.extraCategories as string) ?? "",
    _sellerEmail: (l.sellerEmail as string) ?? undefined,
    _sellerName: (l.sellerName as string) ?? "Seller",
    _sellerUsername: (l.sellerUsername as string) ?? undefined,
    _publicId: (l.publicId as string) ?? null,
    _publicUrlToken: (l.publicUrlToken as string) ?? null,
    _promotions: Array.isArray(l.promotions) ? (l.promotions as string[]) : [],
    _tags: tagsRaw,
    _specifications: parsedSpecs,
    _gallery: gallery,
    supplierOptions, listingVideo, isAliExpress, dispatchTime, deliveryEstimate,
    aliExpressOptions: Array.isArray(l.aliExpressOptions) ? l.aliExpressOptions : [],
    shipOrigin: (l.shipOrigin as string) ?? undefined,
    shipOriginOther: (l.shipOriginOther as string) ?? undefined,
    shipZone: (l.shipZone as string) ?? undefined,
    carrier: (l.carrier as string) ?? undefined,
    shippingPrice: l.shippingPrice != null ? Number(l.shippingPrice) : undefined,
    handlingCharge: l.handlingCharge != null ? Number(l.handlingCharge) : undefined,
    quantity: l.quantity != null ? Number(l.quantity) : undefined,
    sku: (l.sku as string) ?? undefined,
    listingCurrency: (l.currency as string) ?? undefined,
  } as unknown as typeof ALL_PRODUCTS[0] & ApiListingExtra;
}


/** Destination eligibility preview. Never presents a flat seller rate as a live courier quote. */
function ListingDeliveryCalculator({origin,zone,shippingPrice,formatPrice}:{origin:string;zone:string;shippingPrice?:number;formatPrice:(amount:number)=>string}) {
  const [destination,setDestination]=useState("GB");
  const [postcode,setPostcode]=useState("");
  const [checked,setChecked]=useState(false);
  const eligible = shipsToCountry(zone, origin, destination);
  return <section className="mb-5 rounded-xl border border-slate-300 bg-slate-50 p-4 text-slate-900 dark:border-slate-600 dark:bg-[#132742] dark:text-white" aria-label="Calculate delivery">
    <h3 className="mb-1 flex items-center gap-2 font-bold"><Truck className="h-5 w-5 text-orange-500"/> Calculate delivery</h3>
    <p className="mb-3 text-xs text-slate-600 dark:text-slate-300">Check seller delivery coverage and any advertised flat postage. Final delivery cost is confirmed at checkout.</p>
    <label className="mb-2 block text-xs font-semibold">Delivery country
      <select value={destination} onChange={e=>{setDestination(e.target.value);setChecked(false);}} className="mt-1 w-full rounded-lg border border-slate-400 bg-white p-2.5 text-slate-900 dark:bg-[#192f4d] dark:text-white">
        {shippingCountries.map(country => <option key={country.code} value={country.code}>{country.name}</option>)}
      </select>
    </label>
    <label className="mb-3 block text-xs font-semibold">Postcode / ZIP code
      <input value={postcode} onChange={e=>{setPostcode(e.target.value);setChecked(false);}} maxLength={20} placeholder="Enter your postcode" className="mt-1 w-full rounded-lg border border-slate-400 bg-white p-2.5 text-slate-900 dark:bg-[#192f4d] dark:text-white"/>
    </label>
    <button type="button" disabled={!postcode.trim()} onClick={()=>setChecked(true)} className="w-full rounded-lg bg-orange-600 px-3 py-2.5 font-bold text-white disabled:opacity-50">Check delivery</button>
    {checked&&<p role="status" className="mt-3 text-sm">{!zone?"Seller has not specified delivery destinations. Confirm shipping at checkout.":!eligible?"This destination is not included in the seller's stated delivery zone.":shippingPrice==null?"Destination is within the seller's stated zone. A delivery quote is required at checkout.":`Seller's advertised flat postage: ${shippingPrice===0?"Free":formatPrice(shippingPrice)}. This is not a postcode-specific courier quote; confirm the final amount at checkout.`}</p>}
  </section>;
}

export function ListingPage() {
  const { toast } = useToast();
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useWouter();
  const staticProduct = ALL_PRODUCTS.find((p) => p.id === parseInt(id ?? "0"));
  const [apiProduct, setApiProduct] = useState<(typeof ALL_PRODUCTS[0] & ApiListingExtra) | null>(null);
  const [loading, setLoading] = useState(!staticProduct);
  const trustProofEnabled=useFeature("trust_proof");
  const offersEnabled=useFeature("offers");
  const messagingEnabled=useFeature("messaging");
  const watchersEnabled=useFeature("watchers");
  const protectionEnabled=useFeature("buyer_protection");
  const verificationEnabled=useFeature("verification");
  const promotionsEnabled=useFeature("promotions");
  const recentlyViewedEnabled=useFeature("recently_viewed");
  const listingSettings=useRawSettings();
  const showSection=(key:string,defaultOn=true)=>listingSettings[`listing_section_${key}`] === undefined ? defaultOn : listingSettings[`listing_section_${key}`] !== "false";
  const [informationTab,setInformationTab]=useState<"details"|"trust">("details");

  useEffect(() => {
    if (!staticProduct && id) {
      setLoading(true);
      fetch(`${API_BASE}/api/listings/${id}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => { if (data?.id) setApiProduct({...mapApiToProduct(data),supplierReviewSummary:data.supplierReviewSummary,supplierReviews:Array.isArray(data.supplierReviews)?data.supplierReviews:[]}); setLoading(false); })
        .catch(() => setLoading(false));
    }
  }, [id, staticProduct]);

  const product = staticProduct ?? apiProduct;
  const seoUrl=apiProduct?"https://www.bazunk.com/listing/"+encodeURIComponent(String(apiProduct._publicId||apiProduct.id)):"";
  const seoDescription=apiProduct?String(apiProduct.description||apiProduct.title).replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,160):"";
  useSeoMetadata(apiProduct?{title:apiProduct.title+" | Bazunk",description:seoDescription,url:seoUrl,schema:{"@context":"https://schema.org","@type":"Product",name:apiProduct.title,description:seoDescription,url:seoUrl,offers:{"@type":"Offer",url:seoUrl,price:Number(apiProduct.price),priceCurrency:apiProduct.listingCurrency||"GBP"}}}:null);
  // Keep numeric and importer URLs working, but show the canonical public token after loading.
  useEffect(() => {
    const token=apiProduct?._publicUrlToken;
    if(token && id!==token && /^[A-Za-z0-9]{15}$/.test(token)) {
      window.history.replaceState(window.history.state,"",`/listing/${token}`);
    }
  },[apiProduct?._publicUrlToken,id]);
  useEffect(() => { if (recentlyViewedEnabled && apiProduct?.id) rememberViewedListing(Number(apiProduct.id)); }, [apiProduct?.id, recentlyViewedEnabled]);
  const { user: viewer } = useAuth();
  const { session } = useSession();
  const [startingMessage, setStartingMessage] = useState(false);

  async function handleMessageSeller() {
    if (!messagingEnabled) return;
    if (!viewer || !session) { navigate(`/sign-in?redirect=${encodeURIComponent(`/listing/${id}`)}`); return; }
    if (!apiProduct?.id) { window.dispatchEvent(new CustomEvent("bazunk:open-message-center")); return; }
    try {
      setStartingMessage(true);
      const token = await session.getToken();
      const r = await fetch("/api/messages/conversations", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ listingId: apiProduct.id }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { toast({title:"Message unavailable",description:data.error || "Could not start conversation",variant:"destructive"}); return; }
      window.dispatchEvent(new CustomEvent("bazunk:open-message-center", { detail: { conversationId: data.id } }));
    } catch { toast({title:"Message unavailable",description:"Could not start conversation. Please try again.",variant:"destructive"}); } finally { setStartingMessage(false); }
  }

  // Count the view (and where it came from) for the seller's analytics
  useEffect(() => {
    if (!apiProduct?.id) return;
    const sellerEmail = (apiProduct as ApiListingExtra)._sellerEmail;
    if (viewer?.email && sellerEmail && viewer.email.toLowerCase() === sellerEmail.toLowerCase()) return;
    let visitor = "";
    try {
      visitor = localStorage.getItem("bz_visitor") ?? "";
      if (!visitor) { visitor = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem("bz_visitor", visitor); }
    } catch { /* storage unavailable */ }
    const params = new URLSearchParams(window.location.search);
    const medium = (params.get("utm_medium") ?? "").toLowerCase();
    let host = "";
    try { host = document.referrer ? new URL(document.referrer).hostname.toLowerCase() : ""; } catch { host = ""; }
    let source = "direct";
    if (medium === "email") source = "email";
    else if (medium === "social" || /(facebook|instagram|twitter|^t\.co$|x\.com|tiktok|pinterest|reddit|linkedin|whatsapp|youtube|snapchat)/.test(host)) source = "social";
    else if (/(google|bing|duckduckgo|yahoo|ecosia|baidu)/.test(host)) source = "search";
    else if (host && host === window.location.hostname) source = "internal";
    else if (host) source = "referral";
    fetch(`${API_BASE}/api/listings/${apiProduct.id}/view`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source, visitor }),
    }).catch(() => {});
  }, [apiProduct?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const { addToCart, openCart } = useCart();
  const { addToWatchlist, removeFromWatchlist, isWatched } = useWatchlist();
  const { makeOffer } = useOffers();
  const { formatPrice, country, currency } = useCurrency();
  const listingPrice = (amount: number) => apiProduct?.isAliExpress && apiProduct.listingCurrency && /^[A-Z]{3}$/.test(apiProduct.listingCurrency)
    ? new Intl.NumberFormat(apiProduct.listingCurrency === "USD" ? "en-US" : "en-GB",
      { style: "currency", currency: apiProduct.listingCurrency }).format(amount)
    : formatPrice(amount);
  const { t } = useLanguage();
  const [supplierSku, setSupplierSku] = useState("");
  useEffect(() => setSupplierSku(""), [id]);
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [activeImg, setActiveImg] = useState(0);
  const [offerOpen, setOfferOpen] = useState(false);
  useEffect(() => {
    if (!offerOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOfferOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previous; document.removeEventListener("keydown", onKey); };
  }, [offerOpen]);
  const [offerPreset, setOfferPreset] = useState<number | null>(null);
  const [offerCustom, setOfferCustom] = useState("");
  const [offerMsg, setOfferMsg] = useState("");
  const [offerSent, setOfferSent] = useState(false);
  const [offerSending,setOfferSending] = useState(false);
  const [offerError,setOfferError] = useState("");
  const [addedToCart, setAddedToCart] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reported, setReported] = useState(false);
  const [shareOpen,setShareOpen]=useState(false);
  const [reportOpen,setReportOpen]=useState(false);
  const [reportReason,setReportReason]=useState("");
  const [reportDetails,setReportDetails]=useState("");
  const [reportEmail,setReportEmail]=useState("");
  const [reportBusy,setReportBusy]=useState(false);
  const [reportError,setReportError]=useState("");
  const [watchToast, setWatchToast] = useState<"added" | "removed" | null>(null);

  const delayedLoading = useMarketplaceLoadingDelay(loading, "listing");
  if (delayedLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center">
          <MarketplaceLoader area="listing" label="Loading listing details…" />
        </div>
        <Footer />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center flex-col gap-4 text-center py-20">
          <div className="w-20 h-20 rounded-full bg-gray-100 flex items-center justify-center">
            <Package className="w-10 h-10 text-gray-300" />
          </div>
          <h2 className="text-xl font-bold text-gray-800">Listing not found</h2>
          <p className="text-slate-600 text-sm">This item may have been removed or sold.</p>
          <Link href="/browse" className="px-6 py-2.5 rounded-xl bg-[#4A5CE8] text-white font-semibold text-sm hover:opacity-90 transition-opacity">
            Browse Listings
          </Link>
        </div>
        <Footer />
      </div>
    );
  }

  const availableOptions = apiProduct?.supplierOptions ?? [];
  const hasOptionChoice = availableOptions.length > 1;
  const option = hasOptionChoice ? availableOptions.find(entry => entry.sku === supplierSku) : availableOptions[0];
  const needsOption = hasOptionChoice && !option;
  const shownQuantity = option?.quantity ?? apiProduct?.quantity;
  const isDemoListing = ((product as typeof product & ApiListingExtra)._specifications as unknown as { demo_creator?: boolean } | undefined)?.demo_creator === true;
  const images = getProductImages(product.image, (product as typeof product & ApiListingExtra)._gallery);
  // Resolve top-level category and optional subcategory label.
  // Handles both new data (category=top-slug, subcategory=sub-slug) and
  // old imports where a subcategory slug was mistakenly stored in the category column.
  const richProduct = product as typeof product & ApiListingExtra;
  let category = CATEGORIES.find((c) => c.slug === product.category);
  let subcategoryLabel: string | null = null;
  if (!category) {
    // Fallback: category column contains a subcategory slug (old data)
    for (const cat of CATEGORIES) {
      const sub = cat.subcategories.find((s) => s.slug === product.category);
      if (sub) { category = cat; subcategoryLabel = sub.name; break; }
    }
  }
  if (category && !subcategoryLabel && richProduct.subcategory) {
    const sub = category.subcategories.find((s) => s.slug === richProduct.subcategory);
    if (sub) subcategoryLabel = sub.name;
  }
  const similar = ALL_PRODUCTS.filter((p) => p.category === product.category && p.id !== product.id).slice(0, 4);

  function handlePrevImg() { setActiveImg((i) => (i === 0 ? images.length - 1 : i - 1)); }
  function handleNextImg() { setActiveImg((i) => (i === images.length - 1 ? 0 : i + 1)); }

  function handleBuyNow() {
    if (!product || isDemoListing || needsOption || shownQuantity === 0) return;
    addToCart(option ? { ...product, variantSku:option.sku, title:product.title + " · " + option.label,
      price:option.price, priceGbp:option.priceGbp ?? undefined, currency:apiProduct?.listingCurrency,
      image:option.image || product.image } : product);
    openCart();
  }

  const listingUrl = typeof window!=="undefined" ? window.location.origin+"/listing/"+(apiProduct?._publicUrlToken || id) : "";
  async function copyListingUrl(){
    try { await navigator.clipboard.writeText(listingUrl);setCopied(true);setTimeout(()=>setCopied(false),2200); } catch { setCopied(false); }
  }
  function shareTo(destination:"whatsapp"|"facebook"|"x"|"email"|"native"){
    const url=encodeURIComponent(listingUrl), title=encodeURIComponent(product?.title||"Bazunk listing");
    if(destination==="native") { if(navigator.share) void navigator.share({title:product?.title||"Bazunk listing",url:listingUrl}).catch(()=>{}); else void copyListingUrl(); }
    else if(destination==="email") window.location.href="mailto:?subject="+title+"&body="+url;
    else window.open(destination==="whatsapp"?"https://wa.me/?text="+title+"%20"+url:destination==="facebook"?"https://www.facebook.com/sharer/sharer.php?u="+url:"https://twitter.com/intent/tweet?text="+title+"&url="+url,"_blank","noopener,noreferrer");
    setShareOpen(false);
  }
  async function submitListingReport(e:React.FormEvent){
    e.preventDefault();setReportError("");
    const email=(viewer?.email||reportEmail).trim();
    if(!email||!reportReason){setReportError("Please provide an email and select a reason.");return;}
    setReportBusy(true);
    try {
      const token=await session?.getToken();
      if(!token)throw new Error("Sign in to submit a listing report");
      const response=await fetch(API_BASE+"/api/support/tickets",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({email,subject:"Listing report #"+(product?.id||id)+" - "+reportReason,category:"listing_report",body:"Listing: "+listingUrl+"\\nReason: "+reportReason+"\\nDetails: "+(reportDetails.trim()||"No additional details")})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error||"Could not submit report");
      setReported(true);setReportOpen(false);setReportDetails("");setReportReason("");
    }catch(error){setReportError(error instanceof Error?error.message:"Could not submit report");}
    finally{setReportBusy(false);}
  }

  function handleWatchlist() {
    if (!watchersEnabled) return;
    if (!product) return;
    if (isWatched(product.id)) {
      removeFromWatchlist(product.id);
      setWatchToast("removed");
    } else {
      addToWatchlist(product);
      setWatchToast("added");
    }
    setTimeout(() => setWatchToast(null), 2000);
  }

  const offerCurrency = apiProduct?.listingCurrency ?? "";
  const offerPrice = offerPreset ?? (offerCustom ? parseFloat(offerCustom) : 0);
  const offerRatio = product ? offerPrice / product.price : 0;

  async function handleSendOffer() {
    if (!offersEnabled) return;
    if (!offerPrice || offerPrice <= 0 || !product) return;
    if (!session) {navigate(`/sign-in?redirect=${encodeURIComponent(`/listing/${id}`)}`);return;}
    if(!apiProduct?.id){setOfferError("Offers are available for live marketplace listings only");return;}
    setOfferSending(true);setOfferError("");
    try {
      const token=await session.getToken();
      if(!token)throw new Error("Please sign in to send an offer");
      const response=await fetch("/api/offers",{
        method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},
        body:JSON.stringify({listingId:apiProduct.id,amount:offerPrice,currency:offerCurrency,message:offerMsg.trim()})
      });
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error||"Offer could not be submitted");
      makeOffer(product,offerPrice,offerMsg.trim()||undefined);
      setOfferSent(true);
      setTimeout(()=>{
        setOfferSent(false);setOfferOpen(false);setOfferPreset(null);
        setOfferCustom("");setOfferMsg("");
      },3500);
    }catch(e){setOfferError(e instanceof Error?e.message:"Could not send offer");}
    finally{setOfferSending(false);}
  }

  function resetOfferModal() {
    setOfferOpen(false);
    setOfferPreset(null);
    setOfferCustom("");
    setOfferMsg("");
    setOfferSent(false);
    setOfferError("");
  }

  return (
    <div className="bazunk-listing-redesign min-h-screen flex flex-col">
      <Navbar />

      <div className="container mx-auto px-3 py-4 sm:px-5 sm:py-6 max-w-[1920px] bazunk-listing-content">

        {/* Back link */}
        <button
          onClick={() => navigate("/browse")}
          className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-[#4A5CE8] transition-colors mb-4"
        >
          <ChevronLeft className="w-4 h-4" /> Back to Browse
        </button>

        {/* Breadcrumb */}
        <nav className="flex items-center gap-1.5 text-xs text-slate-600 mb-5 flex-wrap">
          <Link href="/" className="hover:text-[#4A5CE8] transition-colors">Home</Link>
          <ChevronRight className="w-3 h-3" />
          <Link href="/browse" className="hover:text-[#4A5CE8] transition-colors">Browse</Link>
          {category && (
            <>
              <ChevronRight className="w-3 h-3" />
              <Link href={`/browse?category=${category.slug}`} className="hover:text-[#4A5CE8] transition-colors">{category.name}</Link>
            </>
          )}
          {category && subcategoryLabel && (
            <>
              <ChevronRight className="w-3 h-3" />
              <Link href={`/browse?category=${category.slug}&sub=${richProduct.subcategory || product.category}`} className="hover:text-[#4A5CE8] transition-colors">{subcategoryLabel}</Link>
            </>
          )}
          <ChevronRight className="w-3 h-3" />
          <span className="text-gray-600 line-clamp-1 max-w-[200px]">{product.title}</span>
        </nav>

        {/* Extra categories tags */}
        {(() => {
          const extras: { category: string; subcategory: string }[] = (() => {
            try { return richProduct.extra_categories ? JSON.parse(richProduct.extra_categories) : []; } catch { return []; }
          })();
          if (!extras.length) return null;
          return (
            <div className="flex flex-wrap items-center gap-1.5 mb-1">
              <span className="text-xs text-gray-500 font-semibold">Also in:</span>
              {extras.map((ec, i) => {
                const cat = CATEGORIES.find(c => c.slug === ec.category);
                const sub = cat?.subcategories.find(s => s.slug === ec.subcategory);
                return (
                  <Link key={i} href={`/browse?category=${ec.category}${ec.subcategory ? `&sub=${ec.subcategory}` : ""}`}
                    className="inline-flex items-center text-xs font-semibold bg-indigo-50 text-indigo-700 px-2.5 py-0.5 rounded-full hover:bg-indigo-100 transition-colors">
                    {cat?.name ?? ec.category}{sub ? ` › ${sub.name}` : ""}
                  </Link>
                );
              })}
            </div>
          );
        })()}

        {/* Mobile quick actions remain available before the long listing details. */}
        <div className="lg:hidden relative mb-3 rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-600 dark:bg-[#132742]" aria-label="Listing actions">
          <div className="grid grid-cols-3 gap-2">
            <button type="button" onClick={()=>{setShareOpen(open=>!open);setReportOpen(false);}} aria-expanded={shareOpen} className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-slate-300 text-sm font-bold text-slate-900 dark:border-slate-500 dark:text-white"><Share2 className="h-4 w-4"/>Share</button>
            {watchersEnabled && <button type="button" onClick={handleWatchlist} aria-pressed={isWatched(product.id)} className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-slate-300 text-sm font-bold text-slate-900 dark:border-slate-500 dark:text-white"><Heart className="h-4 w-4"/> {isWatched(product.id)?"Saved":"Save"}</button>}
            <button type="button" onClick={()=>{setReportOpen(true);setShareOpen(false);}} className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-rose-400 text-sm font-bold text-rose-800 dark:text-rose-200"><Flag className="h-4 w-4"/>Report</button>
          </div>
          {shareOpen && <div className="absolute top-full left-0 right-0 z-50 mt-2 rounded-xl border border-slate-300 bg-white p-2 shadow-2xl dark:border-slate-600 dark:bg-[#132742]">
            {([["Copy link",()=>void copyListingUrl()],["WhatsApp",()=>shareTo("whatsapp")],["Facebook",()=>shareTo("facebook")],["Email",()=>shareTo("email")],["More options",()=>shareTo("native")]] as [string,()=>void][]).map(([label,action])=><button key={label} type="button" onClick={()=>{action();setShareOpen(false);}} className="block min-h-11 w-full rounded-lg px-3 text-left text-sm font-semibold text-slate-900 hover:bg-orange-100 dark:text-white dark:hover:bg-[#29466e]">{label}</button>)}
          </div>}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.7fr)_minmax(340px,0.9fr)] gap-5 lg:gap-7 items-start">

          {/* Left: Image gallery + details */}
          <div className="space-y-4 min-w-0">

            <ListingProductGallery images={images} title={product.title} active={activeImg} onSelect={setActiveImg}
              watched={isWatched(product.id)}
              onWatch={() => product && (isWatched(product.id) ? removeFromWatchlist(product.id) : addToWatchlist(product))}
              badges={<><div className="flex flex-col gap-1.5">
                  <div className="flex gap-2 flex-wrap">
                    <span className={`text-xs font-bold px-2.5 py-1 rounded-full border capitalize ${CONDITION_COLORS[product.condition]}`}>
                      {product.condition}
                    </span>
                    {verificationEnabled && product.verified && (
                      <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-500 text-white flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Identity verified
                      </span>
                    )}
                  </div>
                  {(() => {
                    const promos: string[] = (product as unknown as { _promotions?: string[] })._promotions ?? [];
                    if (promos.includes("homepage-spotlight") || promos.includes("spotlight")) return (
                      <span className="text-xs font-black px-2.5 py-1 rounded-full bg-[#F26B21] text-white flex items-center gap-1 w-fit shadow-md">
                        <Zap className="w-3 h-3 fill-white" /> Homepage Spotlight
                      </span>
                    );
                    if (promos.includes("premium-placement")) return (
                      <span className="text-xs font-black px-2.5 py-1 rounded-full bg-pink-500 text-white flex items-center gap-1 w-fit shadow-md">
                        👑 Premium Placement
                      </span>
                    );
                    if (promos.includes("featured-badge") || promos.includes("featured")) return (
                      <span className="text-xs font-black px-2.5 py-1 rounded-full bg-amber-400 text-white flex items-center gap-1 w-fit shadow-md">
                        ⭐ Featured Listing
                      </span>
                    );
                    if (promos.includes("visibility-boost") || promos.includes("move-to-top") || promos.includes("flash")) return (
                      <span className="text-xs font-black px-2.5 py-1 rounded-full bg-[#4A5CE8] text-white flex items-center gap-1 w-fit shadow-md">
                        <TrendingUp className="w-3 h-3" /> Boosted
                      </span>
                    );
                    if (promos.includes("badge-new-listing")) return (
                      <span className="text-xs font-black px-2.5 py-1 rounded-full bg-orange-500 text-white flex items-center gap-1 w-fit shadow-md">
                        🔥 Hot Seller
                      </span>
                    );
                    if (promos.includes("badge-price-reduced")) return (
                      <span className="text-xs font-black px-2.5 py-1 rounded-full bg-red-500 text-white flex items-center gap-1 w-fit shadow-md">
                        🏷️ Price Reduced
                      </span>
                    );
                    if (promos.includes("badge-renovated")) return (
                      <span className="text-xs font-black px-2.5 py-1 rounded-full bg-teal-500 text-white flex items-center gap-1 w-fit shadow-md">
                        🔨 Recently Renovated
                      </span>
                    );
                    if (promos.includes("badge-best-seller")) return (
                      <span className="text-xs font-black px-2.5 py-1 rounded-full bg-amber-500 text-white flex items-center gap-1 w-fit shadow-md">
                        🏆 Best Seller
                      </span>
                    );
                    return null;
                  })()}
                </div></>} />


            <section className="bz-mockup-product-summary" aria-label="Product overview">
              <h1 className="bz-mockup-product-title">{product.title}</h1>
              <div className="bz-mockup-product-seller"><span className="bz-mockup-condition">{product.condition}</span><span>Sold by {(product as typeof product & ApiListingExtra)._sellerName || (product as typeof product & ApiListingExtra)._sellerUsername || "Marketplace seller"}</span>{verificationEnabled&&product.verified&&<CheckCircle2 size={18} className="text-emerald-500" aria-label="Identity verified"/>}</div>
              <div className="bz-mockup-product-price">{listingPrice((option?.price ?? product.price) + (product.variants?.reduce((sum,v)=>sum+(v.options.find(o=>o.value===selectedVariants[v.type])?.priceDelta??0),0)??0))}</div>
              <div className="bz-mockup-product-stock"><CheckCircle2 size={20}/> {isDemoListing?"Currently unavailable":shownQuantity!=null?(shownQuantity!>0?"In stock ("+shownQuantity+" available)":"Out of stock"):"Check availability with seller"}</div>

              <div className="bz-visual-feature-grid" aria-label="Listing highlights">
                <div className="bz-feature-blue"><Zap size={24}/><span><strong>Quick facts</strong><small>{category?.name || product.category}</small></span></div>
                <div className="bz-feature-cyan"><CheckCircle2 size={24}/><span><strong>Condition</strong><small>{product.condition}</small></span></div>
                <div className="bz-feature-purple"><Package size={24}/><span><strong>Availability</strong><small>{isDemoListing?"Unavailable":shownQuantity!=null?(shownQuantity!>0?"In stock":"Out of stock"):"Ask seller"}</small></span></div>
                <div className="bz-feature-orange"><Truck size={24}/><span><strong>Postage</strong><small>{(product as typeof product & ApiListingExtra).shippingPrice==null?"At checkout":(product as typeof product & ApiListingExtra).shippingPrice===0?"Free":listingPrice((product as typeof product & ApiListingExtra).shippingPrice!)}</small></span></div>
              </div>
              <div className="bz-visual-facts">
                <span><Tag size={18}/><strong>Condition</strong>{product.condition}</span>
                <span><Grid3X3 size={18}/><strong>Category</strong>{category?.name||product.category}</span>
                <span><MapPin size={18}/><strong>Location</strong>{(product as typeof product & ApiListingExtra).location||"See delivery"}</span>
              </div>
              <details className="bz-visual-description"><summary><BookOpen size={18}/> About this item <ChevronDown size={16}/></summary><p>{String(product.description||"See the description and details below for more information.").replace(/<[^>]*>/g," ").slice(0,500)}</p></details>

            </section>

            {richProduct.listingVideo && <section aria-label="Product video" className="space-y-2 rounded-xl border border-slate-300 p-4">
              <h2 className="font-bold">Product video</h2>
              {richProduct.listingVideo.embedded
                ? <iframe title="Product video" src={richProduct.listingVideo.src} loading="lazy" allowFullScreen
                    className="aspect-video w-full rounded-lg bg-black" />
                : <video aria-label="Product video" src={richProduct.listingVideo.src} poster={richProduct.listingVideo.poster} controls playsInline preload="metadata"
                    className="max-h-96 w-full rounded-lg bg-black" />}
            </section>}

            {apiProduct?.id && <AddToCollection key={apiProduct.id} listingId={Number(apiProduct.id)} />}

            {/* TrustProof is an optional feature-flagged tab, not a permanent large panel. */}
            <div className="overflow-hidden rounded-xl border border-slate-300 dark:border-slate-600 bazunk-listing-tabs">
              <div role="tablist" aria-label="Product information" className="flex border-b border-slate-300 bg-slate-50 p-1 dark:border-slate-600 dark:bg-[#132742]">
                <button type="button" role="tab" id="listing-details-tab" aria-selected={informationTab==="details"||!trustProofEnabled||!showSection("trust")} aria-controls="listing-details-panel" onClick={()=>setInformationTab("details")} className={`flex-1 rounded-lg px-3 py-3 text-sm font-bold ${informationTab==="details"||!trustProofEnabled?"bg-orange-600 text-white":"text-slate-800 hover:bg-slate-200 dark:text-white dark:hover:bg-[#29466e]"}`}>Description & details</button>
                {trustProofEnabled&&showSection("trust")&&apiProduct?.id&&<button type="button" role="tab" id="listing-trust-tab" aria-selected={informationTab==="trust"} aria-controls="listing-trust-panel" onClick={()=>setInformationTab("trust")} className={`flex-1 rounded-lg px-3 py-3 text-sm font-bold ${informationTab==="trust"?"bg-orange-600 text-white":"text-slate-800 hover:bg-slate-200 dark:text-white dark:hover:bg-[#29466e]"}`}>Trust & verification</button>}
              </div>
              {trustProofEnabled&&showSection("trust")&&apiProduct?.id&&informationTab==="trust"&&<div role="tabpanel" id="listing-trust-panel" aria-labelledby="listing-trust-tab" className="p-3"><TrustProofBuyerPanel listingId={Number(apiProduct.id)} identityVerified={Boolean(product.verified)}/></div>}
            </div>

            {/* {t("descriptionDetails")} */}
            {(() => {
              const extra = product as typeof product & ApiListingExtra;
              const specs = extra._specifications ?? [];
              const tags = extra._tags ?? [];
              return (
                <div role="tabpanel" id="listing-details-panel" aria-labelledby="listing-details-tab" hidden={informationTab==="trust"&&trustProofEnabled&&showSection("trust")&&Boolean(apiProduct?.id)}><ListingDetailsSection>
                  {/* Gradient header */}
                  <div className="bg-gradient-to-r from-[#4A5CE8] to-[#7C3AED] px-6 py-4 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center">
                      <FileText className="w-4 h-4 text-white" />
                    </div>
                    <h2 className="font-bold text-white text-base">{t("descriptionDetails")}</h2>
                  </div>

                  <div className="p-6 space-y-6">
                    {/* Description */}
                    <div>
                      <h3 className="text-sm font-bold text-gray-900 mb-2 flex items-center gap-2">
                        <BookOpen className="w-4 h-4 text-[#4A5CE8]" /> Description
                      </h3>
                      <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-line">
                        {product.description && product.description.trim()
                          ? product.description
                              // Strip legacy Amazon footer added before it was removed from imports
                              .replace(/\n+Product sourced from Amazon UK\.[\s\S]*$/, "")
                              // Strip any "See more" at end
                              .replace(/\s*[Ss]ee\s+more\.?\s*$/, "")
                              .trim()
                          : "No description provided."}
                      </p>
                    </div>

                    {/* Promotional related listings directly beneath the description. */}
                    {apiProduct && (apiProduct.supplierReviewSummary?.rating != null || !!apiProduct.supplierReviews?.length) && <section className="rounded-xl border bg-white p-4 my-4 text-gray-900"><h2 className="text-lg font-bold">Customer reviews</h2><p className="text-sm text-gray-600">External customer feedback · not verified Bazunk purchases</p>{apiProduct.supplierReviewSummary?.rating!=null&&<p className="my-2 font-bold text-lg">★ {Number(apiProduct.supplierReviewSummary.rating).toFixed(1)} / 5 {apiProduct.supplierReviewSummary.review_count!=null&&<span className="text-sm font-normal">({apiProduct.supplierReviewSummary.review_count} supplier ratings)</span>}</p>}{apiProduct.supplierReviews?.map(review=><article key={review.id} className="border-t py-3"><p className="font-semibold">{"★".repeat(Math.max(0,Math.min(5,Number(review.rating))))} · Customer</p>{review.reviewed_at&&<p className="text-xs text-gray-600">{new Date(review.reviewed_at).toLocaleDateString("en-GB")}</p>}{review.variation_label&&<p className="text-sm">{review.variation_label}</p>}<p className="whitespace-pre-wrap">{review.review_text}</p></article>)}{!apiProduct.supplierReviews?.length&&<p className="text-sm">Individual reviews are not available yet.</p>}</section>}
                    <RelatedListingsBox category={product.category} excludeId={product.id} />

                    {/* Specifications */}
                    {specs.length > 0 && (
                      <div>
                        <h3 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-2">
                          <List className="w-4 h-4 text-[#F26B21]" /> Specifications
                        </h3>
                        <div className="rounded-xl overflow-hidden border border-gray-100">
                          {specs.map((spec, i) => (
                            <div key={i} className={`flex items-center px-4 py-2.5 text-sm ${i % 2 === 0 ? "bg-blue-50" : "bg-white"}`}>
                              <span className="font-semibold text-gray-600 w-36 flex-shrink-0">{spec.key}</span>
                              <span className="text-gray-900 font-medium">{spec.value}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Tags */}
                    {tags.length > 0 && (
                      <div>
                        <h3 className="text-sm font-bold text-gray-900 mb-2 flex items-center gap-2">
                          <Hash className="w-4 h-4 text-emerald-500" /> Tags
                        </h3>
                        <div className="flex flex-wrap gap-2">
                          {tags.map((tag, i) => (
                            <span key={i} className={`px-3 py-1 rounded-full text-xs font-semibold ${TAG_COLORS[i % TAG_COLORS.length]}`}>
                              {tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Item Details table */}
                    {showSection("specifications")&&<div>
                      <h3 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-2">
                        <Info className="w-4 h-4 text-violet-500" /> Item Details
                      </h3>
                      <div className="rounded-xl overflow-hidden border border-gray-100">
                        {([
                          { label: "Condition", value: <span className={`text-xs font-bold px-2 py-0.5 rounded-full capitalize ${CONDITION_COLORS[product.condition]}`}>{product.condition}</span>, bg: "bg-orange-50" },
                          { label: "Condition Note", value: CONDITION_DESC[product.condition], bg: "bg-white" },
                          { label: "Category", value: category?.name ?? product.category, bg: "bg-violet-50" },
                          { label: "Location", value: product.location, bg: "bg-white" },
                          { label: "Listed", value: new Date(product.listed).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }), bg: "bg-emerald-50" },
                          { label: "Listing ID", value: `#SBD${product.id.toString().padStart(6, "0")}`, bg: "bg-white" },
                        ] as { label: string; value: ReactNode; bg: string }[]).map(({ label, value, bg }) => (
                          <div key={label} className={`flex items-center px-4 py-2.5 text-sm ${bg}`}>
                            <span className="font-semibold text-gray-500 w-36 flex-shrink-0">{label}</span>
                            <span className="text-gray-900">{value}</span>
                          </div>
                        ))}
                      </div>
                    </div>}

                    {/* Stats row */}
                    {showSection("stats",false)&&<div className="flex items-center gap-4 pt-3 border-t border-gray-100 text-xs text-slate-600">
                      <span className="flex items-center gap-1.5"><Eye className="w-3.5 h-3.5" />{product.views.toLocaleString()} views</span>
                      {watchersEnabled && <span className="flex items-center gap-1.5"><Users className="w-3.5 h-3.5" />{product.watchers} watching</span>}
                    </div>}
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 p-2.5 dark:border-[#3b5172] dark:bg-[#10223d]">
                      {showSection("sharing")&&<div className="relative">
                        <button type="button" onClick={()=>{setShareOpen(!shareOpen);setReportOpen(false);}} aria-expanded={shareOpen} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-orange-500 px-3 font-bold text-slate-900 hover:bg-orange-100 dark:text-white dark:hover:bg-[#2d4264]" data-testid="button-share"><Share2 className="h-4 w-4 text-orange-600 dark:text-orange-300"/>Share listing<ChevronRight className={`h-4 w-4 transition-transform ${shareOpen?"rotate-90":""}`}/></button>
                        {shareOpen&&<div className="absolute bottom-full left-0 z-50 mb-2 w-60 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-300 bg-white p-2 shadow-2xl dark:border-[#496286] dark:bg-[#132742]">{([["Copy link",()=>void copyListingUrl()],["WhatsApp",()=>shareTo("whatsapp")],["Facebook",()=>shareTo("facebook")],["X (Twitter)",()=>shareTo("x")],["Email",()=>shareTo("email")],["More options",()=>shareTo("native")]] as [string,()=>void][]).map(([label,fn])=><button type="button" key={label} onClick={()=>{fn();if(label==="Copy link")setShareOpen(false);}} className="block w-full rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-slate-900 hover:bg-orange-100 dark:text-white dark:hover:bg-[#29466e]">{label}</button>)}</div>}
                      </div>}
                      {showSection("sharing")&&<button type="button" onClick={()=>void copyListingUrl()} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-bold text-slate-900 hover:bg-slate-200 dark:border-[#496286] dark:text-white dark:hover:bg-[#29466e]"><Copy className="h-4 w-4"/>{copied?"Copied!":"Copy link"}</button>}
                      {watchersEnabled && <button type="button" onClick={handleWatchlist} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-bold text-slate-900 hover:bg-slate-200 dark:border-[#496286] dark:text-white dark:hover:bg-[#29466e]"><Heart className="h-4 w-4"/>Save</button>}
                      <button type="button" onClick={()=>{setReportOpen(true);setShareOpen(false);}} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-rose-400 px-3 text-sm font-bold text-rose-800 hover:bg-rose-50 dark:border-rose-500 dark:text-rose-200 dark:hover:bg-[#3c2740]" data-testid="button-report"><Flag className="h-4 w-4"/>{reported?"Report submitted":"Report listing"}</button>
                    </div>
                    {reportOpen&&<div className="fixed inset-x-3 top-[8vh] z-[100] max-h-[84dvh] overflow-y-auto rounded-xl border border-orange-400 bg-white p-4 shadow-2xl dark:bg-[#10223d] dark:text-white lg:static lg:inset-auto lg:max-h-none lg:shadow-lg"><h3 className="text-lg font-bold">Report this listing</h3><p className="mb-3 text-sm text-slate-600 dark:text-slate-200">Your report goes to Bazunk support for review. Reporting does not automatically remove a listing.</p><form onSubmit={e=>void submitListingReport(e)} className="space-y-3"><label className="block text-sm font-semibold">Reason<select required value={reportReason} onChange={e=>setReportReason(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-400 bg-white p-2.5 text-slate-900 dark:border-[#587096] dark:bg-[#192f4d] dark:text-white"><option value="">Select a reason</option>{["Scam or fraudulent","Prohibited item","Wrong category","Counterfeit / fake item","Abusive content","Misleading description","Other"].map(x=><option key={x} value={x}>{x}</option>)}</select></label>{!viewer?.email&&<label className="block text-sm font-semibold">Your email<input required type="email" value={reportEmail} onChange={e=>setReportEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-400 bg-white p-2.5 text-slate-900 dark:border-[#587096] dark:bg-[#192f4d] dark:text-white"/></label>}<label className="block text-sm font-semibold">Additional details<textarea value={reportDetails} maxLength={2000} onChange={e=>setReportDetails(e.target.value)} placeholder="Explain the issue (optional)" className="mt-1 w-full rounded-lg border border-slate-400 bg-white p-2.5 text-slate-900 dark:border-[#587096] dark:bg-[#192f4d] dark:text-white"/></label>{reportError&&<p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-300">{reportError}</p>}<div className="flex gap-2"><button type="submit" disabled={reportBusy} className="rounded-lg bg-orange-600 px-4 py-2.5 font-bold text-white hover:bg-orange-700 disabled:opacity-50">{reportBusy?"Submitting…":"Submit report"}</button><button type="button" onClick={()=>setReportOpen(false)} className="rounded-lg border border-slate-400 px-4 py-2.5 font-bold text-slate-800 dark:text-white">Cancel</button></div></form></div>}
                  </div>
                </ListingDetailsSection></div>
              );
            })()}

            {/* Shipping availability — based on the seller's Direct Sale choices */}
            {showSection("delivery_details")&&(() => {
              const x = product as typeof product & ApiListingExtra;
              const countryName = shippingCountryLabel(x.shipOrigin);
              const origin = [x.shipOriginOther, countryName].filter(Boolean).join(", ") || "Not specified";
              const destination = shippingZoneLabel(x.shipZone, x.shipOrigin) || "Seller has not specified destinations";
              const viewerMismatch = !!x.shipZone && !shipsToCountry(x.shipZone, x.shipOrigin || "", country.code);
              return (
                <ListingDeliverySection>
                  <div className="bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-4 text-white">
                    <h3 className="font-black flex items-center gap-2"><Globe2 className="w-5 h-5" /> {t("deliveryLocation")}</h3>
                    <p className="text-xs text-white/85 mt-1">Check where this item is coming from before you buy</p>
                  </div>
                  <div className="p-5 grid sm:grid-cols-2 gap-4 bz-listing-shipping-grid">
                    <div className="bz-shipping-tile bz-shipping-origin"><div className="bz-shipping-icon"><MapPin aria-hidden="true" /></div><div><p className="bz-shipping-label">{t("shipsFrom")}</p><p className="bz-shipping-value">{origin}</p></div></div>
                    <div className="bz-shipping-tile bz-shipping-destination"><div className="bz-shipping-icon"><Globe2 aria-hidden="true" /></div><div><p className="bz-shipping-label">{t("shipsTo")}</p><p className="bz-shipping-value">{destination}</p></div></div>
                    {x.carrier && <div className="bz-shipping-tile bz-shipping-carrier"><div className="bz-shipping-icon"><Truck aria-hidden="true" /></div><div><p className="bz-shipping-label">Carrier</p><p className="bz-shipping-value capitalize">{x.carrier.replaceAll("-", " ")}</p></div></div>}
                    <div className="bz-shipping-tile bz-shipping-postage"><div className="bz-shipping-icon"><Package aria-hidden="true" /></div><div><p className="bz-shipping-label">Postage</p><p className="bz-shipping-value">{x.shippingPrice == null ? "Calculated at checkout" : x.shippingPrice === 0 ? "Free (seller rate)" : listingPrice(x.shippingPrice)}</p></div></div>
                    {x.handlingCharge != null && x.handlingCharge > 0 && <div><p className="bz-shipping-label">Handling</p><p>{listingPrice(x.handlingCharge)}</p></div>}
                    {x.dispatchTime && <div><p className="bz-shipping-label">Dispatch time</p><p>{x.dispatchTime}</p></div>}
                    {x.deliveryEstimate && <div><p className="bz-shipping-label">Estimated delivery</p><p>{x.deliveryEstimate}</p></div>}
                  </div>
                  {viewerMismatch && <div className="mx-5 mb-5 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900 font-semibold">You're browsing from {country.name}, but the seller’s stated delivery coverage is {destination}. The price is still shown in {currency.code} for your convenience.</div>}
                </ListingDeliverySection>
              );
            })()}

            {/* Quick facts from the listing */}
            {showSection("quick_facts",false)&&(() => {
              const x = product as typeof product & ApiListingExtra;
              return (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-2xl bg-gradient-to-br from-orange-50 to-amber-50 border border-orange-100 p-4"><BadgeCheck className="w-5 h-5 text-orange-500 mb-2" /><p className="text-xs text-gray-500">{t("condition")}</p><p className="font-black text-gray-900 capitalize">{product.condition}</p></div>
                  <div className="rounded-2xl bg-gradient-to-br from-violet-50 to-fuchsia-50 border border-violet-100 p-4"><Package className="w-5 h-5 text-violet-500 mb-2" /><p className="text-xs text-gray-500">{t("available")}</p><p className="font-black text-gray-900">{isDemoListing ? 0 : (shownQuantity ?? 1)}</p></div>
                  <div className="rounded-2xl bg-gradient-to-br from-blue-50 to-cyan-50 border border-blue-100 p-4"><Box className="w-5 h-5 text-blue-500 mb-2" /><p className="text-xs text-gray-500">SKU</p><p className="font-bold text-gray-900 truncate">{x.sku || "Not specified"}</p></div>
                  <div className="rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-100 p-4"><Plane className="w-5 h-5 text-emerald-500 mb-2" /><p className="text-xs text-gray-500">{t("listingCurrency")}</p><p className="font-black text-gray-900">{x.listingCurrency || "GBP"}</p></div>
                </div>
              );
            })()}

            {/* Trust signals: colourful, high-contrast reassurance cards. */}
            {protectionEnabled&&showSection("buyer_protection")&&<section className="bz-listing-safety rounded-2xl p-5" aria-label="Buying safely">
              <div className="flex items-center gap-3 mb-5"><span className="bz-safety-heading-icon"><Shield aria-hidden="true" /></span><div><h3 className="text-xl font-extrabold">Buying safely</h3><p className="text-sm bz-safety-subtitle">Shop confidently with Bazunk</p></div></div>
              <div className="grid sm:grid-cols-2 gap-4 mb-5">
                <div className="bz-safety-tile bz-safety-checkout"><span className="bz-safety-icon"><Shield aria-hidden="true"/></span><h4 className="font-extrabold text-base">Secure Checkout</h4><p className="text-sm">Pay securely through Bazunk</p></div>
                <div className="bz-safety-tile bz-safety-shipping"><span className="bz-safety-icon"><Truck aria-hidden="true"/></span><h4 className="font-extrabold text-base">Seller Ships</h4><p className="text-sm">Delivery arranged by the seller</p></div>
              </div>
              <BuyerProtectionBadge />
            </section>}
          </div>

          {/* Right: Price + actions + seller */}
          <div className="space-y-5 min-w-0 self-start bazunk-listing-aside" data-testid="listing-purchase-panel">

            {/* Price card: stays in normal page flow to avoid covering seller details. */}
            <ListingPurchaseSection>
              <h2 className="bz-mockup-buy-heading"><ShoppingCart size={22} aria-hidden="true"/> Buy This Item</h2>

              {/* Buyer's essentials: price, condition, stock and delivery together. */}
              <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-900 space-y-2.5 bazunk-listing-essentials">
                <div className="flex justify-between gap-3">
                  <span className="font-semibold text-slate-600 inline-flex items-center gap-2"><Package size={17} className="text-indigo-600"/>Availability</span>
                  <span className="font-bold">{isDemoListing ? "Unavailable" : shownQuantity != null ? shownQuantity! > 0 ? `${shownQuantity} available` : "Out of stock" : "Check with seller"}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="font-semibold text-slate-600 inline-flex items-center gap-2"><BadgeCheck size={17} className="text-indigo-600"/>Condition</span>
                  <span className="font-bold capitalize">{product.condition}</span>
                </div>
                <p className="text-xs text-slate-600">{CONDITION_DESC[product.condition] || "See description for item details."}</p>
                <div className="border-t border-slate-200 pt-2.5">
                  <div className="flex justify-between gap-3">
                    <span className="font-semibold text-slate-600 inline-flex items-center gap-2"><Truck size={17} className="text-indigo-600"/>Postage</span>
                    <span className="font-bold">{(product as typeof product & ApiListingExtra).shippingPrice == null ? "Confirm at checkout" : (product as typeof product & ApiListingExtra).shippingPrice === 0 ? "Free" : listingPrice((product as typeof product & ApiListingExtra).shippingPrice!)}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">Ships from {(product as typeof product & ApiListingExtra).shipOriginOther || (product as typeof product & ApiListingExtra).shipOrigin || product.location}. Delivery timing depends on seller and destination.</p>
                  <p className="mt-1 text-xs text-slate-600">Final totals are confirmed before payment.</p>
                </div>
              </div>

              {apiProduct?.aliExpressOptions && apiProduct.aliExpressOptions.length > 1 && (
                <div className="mb-5 space-y-2">
                  <h3 className="text-sm font-bold">Product options</h3>
                  <div className="flex flex-wrap gap-2">
                    {apiProduct.aliExpressOptions.map(option => (
                      <Link key={option.token} href={`/listing/${option.token}`}
                        aria-current={option.token === apiProduct._publicUrlToken ? "page" : undefined}
                        className="rounded-lg border px-3 py-2 text-sm aria-[current=page]:border-orange-500 aria-[current=page]:font-bold">
                        {option.label}{option.quantity === 0 ? " (out of stock)" : ""}
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {hasOptionChoice && <fieldset className="mb-5 space-y-2">
                <legend className="text-sm font-bold">Product options</legend>
                {availableOptions.map(entry => <label key={entry.sku} className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                  <input type="radio" name="supplier-option" checked={supplierSku === entry.sku}
                    disabled={entry.quantity === 0} onChange={() => setSupplierSku(entry.sku)} />
                  {entry.label} · {listingPrice(entry.price)} · {entry.quantity ? `${entry.quantity} available` : "Out of stock"}
                </label>)}
              </fieldset>}

              {/* Variants */}
              {product.variants && product.variants.length > 0 && (
                <div className="mb-5 pb-5 border-b border-gray-100">
                  <VariantSelector
                    variants={product.variants}
                    selected={selectedVariants}
                    onChange={(type, value) =>
                      setSelectedVariants((prev) => ({ ...prev, [type]: value }))
                    }
                    formatPrice={listingPrice}
                  />
                </div>
              )}

              <ListingDeliveryCalculator origin={(product as typeof product & ApiListingExtra).shipOrigin || ""} zone={(product as typeof product & ApiListingExtra).shipZone || ""} shippingPrice={(product as typeof product & ApiListingExtra).shippingPrice} formatPrice={listingPrice} />

              {/* Buy Now */}
              <button
                onClick={handleBuyNow}
                disabled={isDemoListing || needsOption || shownQuantity === 0}
                className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl font-bold text-sm transition-all mb-2.5 shadow-sm bg-gradient-to-r from-[#F26B21] to-[#D97706] text-white hover:opacity-90"
                data-testid="button-buy-now"
              >
                <ShoppingCart className="w-4 h-4" />
                {needsOption ? "Choose a product option" : isDemoListing || shownQuantity === 0 ? "Currently unavailable" : t("buyNow")}
              </button>

              {/* Make an Offer */}
              {offersEnabled && <button
                onClick={() => setOfferOpen(true)}
                className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl font-bold text-sm border-2 border-[#4A5CE8] bg-[#4A5CE8]/10 text-[#4A5CE8] hover:bg-[#4A5CE8]/20 transition-colors mb-2.5"
                data-testid="button-make-offer"
              >
                <Tag className="w-4 h-4" /> {t("makeOffer")}
              </button>}

              {/* Message Seller */}
              {messagingEnabled && <button
                onClick={handleMessageSeller}
                disabled={startingMessage}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl font-semibold text-sm border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors mb-4 disabled:opacity-60"
                data-testid="button-message-seller"
              >
                <MessageSquare className="w-4 h-4" /> {startingMessage ? "Opening chat…" : t("messageSeller")}
              </button>}

              {/* Watchlist */}
              {watchersEnabled && <button
                onClick={handleWatchlist}
                className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold transition-colors border ${
                  product && isWatched(product.id)
                    ? "bg-red-50 border-red-200 text-red-500"
                    : "border-gray-100 text-gray-500 hover:border-red-200 hover:text-red-400"
                }`}
                data-testid="button-add-watchlist"
              >
                <Heart className={`w-4 h-4 ${product && isWatched(product.id) ? "fill-red-500" : ""}`} />
                {watchToast === "added" ? "✓ Added to Watchlist!" : watchToast === "removed" ? "Removed" : product && isWatched(product.id) ? "Saved to Watchlist" : "Add to Watchlist"}
              </button>}

              <p className="mt-4 rounded-xl bg-blue-50 border border-blue-100 px-3 py-2.5 text-xs leading-relaxed text-blue-900">
                Pay securely through Bazunk. Any Buyer Protection fee and your final total are shown at checkout before payment.
              </p>

              {/* Meta */}
              {showSection("stats",false)&&<div className="flex items-center justify-between mt-4 pt-4 border-t border-gray-100 text-xs text-slate-600">
                <span className="flex items-center gap-1"><Eye className="w-3.5 h-3.5" />{product.views} views</span>
                {watchersEnabled && <span className="flex items-center gap-1"><Users className="w-3.5 h-3.5" />{product.watchers} watching</span>}
                <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{product.location}</span>
              </div>}
            </ListingPurchaseSection>

            {/* Seller card */}
            <ListingSellerSection><SellerCard
              sellerName={(product as typeof product & ApiListingExtra)._sellerName ?? product.title.split(" ")[0]}
              sellerUsername={(product as typeof product & ApiListingExtra)._sellerUsername}
              sellerEmail={(product as typeof product & ApiListingExtra)._sellerEmail}
              location={product.location}
              verified={verificationEnabled && product.verified}
            /></ListingSellerSection>

            {/* Engagement contact buttons — shown when seller has engagement-boost promo */}
            {(() => {
              const promos: string[] = (product as unknown as { _promotions?: string[] })._promotions ?? [];
              if (!messagingEnabled || !promotionsEnabled || !promos.includes("engagement-boost")) return null;
              return (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                  <h3 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-[#4A5CE8]" /> Contact Seller
                  </h3>
                  <div className="space-y-2">
                    <button className="w-full flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-medium text-gray-700 hover:border-[#4A5CE8] hover:text-[#4A5CE8] transition-colors">
                      <MessageSquare className="w-4 h-4" /> Ask a Question
                    </button>
                    <button className="w-full flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-medium text-gray-700 hover:border-[#4A5CE8] hover:text-[#4A5CE8] transition-colors">
                      <Calendar className="w-4 h-4" /> Schedule a Visit
                    </button>
                    <button className="w-full flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-medium text-gray-700 hover:border-[#4A5CE8] hover:text-[#4A5CE8] transition-colors">
                      <Mail className="w-4 h-4" /> Request More Info
                    </button>
                  </div>
                </div>
              );
            })()}


          </div>
        </div>

        {/* Similar Listings */}
        {similar.length > 0 && (
          <div className="mt-10">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-xl font-bold text-gray-900">Similar Listings</h2>
              <Link href={`/browse?category=${product.category}`} className="text-sm text-[#4A5CE8] font-semibold hover:underline flex items-center gap-1">
                View all <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {similar.map((p) => (
                <Link key={p.id} href={`/listing/${p.id}`}>
                  <motion.div
                    whileHover={{ y: -4 }}
                    className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden cursor-pointer group"
                    data-testid={`card-similar-${p.id}`}
                  >
                    <div className="aspect-square bg-gray-50 p-3 relative">
                      <img src={p.image} alt={p.title} className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300" />
                      <span className={`absolute bottom-2 left-2 text-xs font-bold px-2 py-0.5 rounded-full border capitalize ${CONDITION_COLORS[p.condition]}`}>{p.condition}</span>
                    </div>
                    <div className="p-3">
                      <p className="text-xs font-semibold text-gray-800 line-clamp-2 group-hover:text-[#4A5CE8] transition-colors">{p.title}</p>
                      <div className="flex items-center justify-between mt-2">
                        <span className="text-sm font-bold text-gray-900">{formatPrice(p.price)}</span>
                        {verificationEnabled && p.verified && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />}
                      </div>
                    </div>
                  </motion.div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Make an Offer modal */}
      {createPortal(<AnimatePresence>
        {offersEnabled && offerOpen && product && (
          <>
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              style={{position:"fixed",inset:0,backgroundColor:"rgba(15,23,42,.65)",zIndex:10000}}
              onClick={resetOfferModal}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              style={{position:"fixed",inset:0,zIndex:10001,display:"flex",alignItems:"center",justifyContent:"center",padding:16,pointerEvents:"none"}}
            >
              <div role="dialog" aria-modal="true" aria-label="Make an offer" style={{backgroundColor:"#fff",color:"#0f172a",borderRadius:16,boxShadow:"0 20px 60px rgba(0,0,0,.25)",width:"100%",maxWidth:520,maxHeight:"90dvh",pointerEvents:"auto",overflowY:"auto",boxSizing:"border-box"}}>
                {/* Header */}
                <div className="px-5 py-4 flex items-center gap-3" style={{background:"#f8fafc",borderBottom:"1px solid #e2e8f0"}}>
                  <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center flex-shrink-0">
                    <img src={product.image} alt="" className="w-8 h-8 object-contain" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 line-clamp-2">{product.title}</h3>
                    <p className="text-slate-600 text-xs mt-0.5">Asking price: <span className="font-bold">{offerCurrency} {product.price.toFixed(2)}</span></p>
                  </div>
                  <button onClick={resetOfferModal} aria-label="Close offer window" style={{color:"#334155",fontSize:24,padding:8}}>
                    ×
                  </button>
                </div>

                <div className="p-5">
                  {offerSent ? (
                    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="text-center py-6">
                      <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", damping: 14 }}
                        className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center mx-auto mb-3">
                        <CheckCircle2 className="w-8 h-8 text-emerald-500" />
                      </motion.div>
                      <p className="font-bold text-gray-900 text-lg">Offer Sent! 🎉</p>
                      <p className="text-sm text-slate-600 mt-1 mb-4">The seller is reviewing your offer of <span className="font-bold text-gray-700">{offerCurrency} {offerPrice.toFixed(2)}</span>.</p>
                      <div className="flex gap-2 justify-center">
                        <button
                          onClick={resetOfferModal}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#ea580c] text-white font-bold text-sm hover:opacity-90 transition-opacity"
                        >
                          <CheckCircle2 className="w-4 h-4" /> Done
                        </button>
                        <button
                          onClick={() => { resetOfferModal(); navigate("/offers"); }}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-gray-200 text-gray-700 font-semibold text-sm hover:bg-gray-50 transition-colors"
                        >
                          <MessageSquare className="w-4 h-4" /> My Offers
                        </button>
                      </div>
                    </motion.div>
                  ) : (
                    <>
                      {/* Quick presets */}
                      <p className="text-xs font-semibold text-gray-500 mb-2">Quick offers ({offerCurrency})</p>
                      <div className="grid grid-cols-4 gap-2 mb-4">
                        {[0.9, 0.85, 0.8, 0.75].map((ratio) => {
                          const price = parseFloat((product.price * ratio).toFixed(2));
                          const pct = Math.round((1 - ratio) * 100);
                          const active = offerPreset === price;
                          return (
                            <button
                              key={ratio}
                              onClick={() => { setOfferPreset(active ? null : price); setOfferCustom(""); }}
                              className={`flex flex-col items-center py-2 rounded-xl border-2 transition-colors text-center ${
                                active ? "border-[#ea580c] bg-[#ea580c]/5" : "border-gray-200 hover:border-gray-300"
                              }`}
                            >
                              <span className={`text-xs font-bold ${active ? "text-[#ea580c]" : "text-gray-800"}`}>
                                {offerCurrency} {price.toFixed(2)}
                              </span>
                              <span className="text-[9px] text-slate-600 mt-0.5">−{pct}%</span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Custom input */}
                      <p className="text-xs font-semibold text-gray-500 mb-2">Or enter a custom amount</p>
                      <div className="relative mb-3">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500 font-bold">{offerCurrency}</span>
                        <input
                          type="number"
                          step="0.01"
                          min="1"
                          max={product.price * 2}
                          value={offerCustom}
                          onChange={(e) => { setOfferCustom(e.target.value); setOfferPreset(null); }}
                          placeholder="Custom amount"
                          className="w-full border border-gray-200 rounded-xl pl-16 pr-4 py-3 text-base font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ea580c]/30 focus:border-[#ea580c]"
                          data-testid="input-offer-amount"
                        />
                      </div>

                      {/* Feedback */}
                      {offerPrice > 0 && (
                        <p className={`text-xs mb-3 font-medium ${
                          offerRatio < 0.7 ? "text-red-500" :
                          offerRatio < 0.85 ? "text-amber-600" :
                          offerRatio < 1 ? "text-emerald-600" : "text-emerald-700"
                        }`}>
                          {offerRatio < 0.7
                            ? "⚠ Very low — seller is likely to decline this offer"
                            : offerRatio < 0.85
                            ? `💬 Reasonable — seller may counter at around £${(product.price * 0.93).toFixed(2)}`
                            : offerRatio < 1
                            ? `✓ Strong offer — ${Math.round((1 - offerRatio) * 100)}% below asking, likely to be accepted`
                            : "✓ At or above asking price — almost certain to be accepted!"}
                        </p>
                      )}

                      {/* Optional message */}
                      <textarea
                        value={offerMsg}
                        onChange={(e) => setOfferMsg(e.target.value)}
                        placeholder="Add a message to the seller (optional)"
                        rows={2}
                        maxLength={200}
                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#ea580c]/30 focus:border-[#ea580c] resize-none mb-1"
                      />
                      <p className="text-right text-xs text-slate-600 mb-4">{offerMsg.length}/200</p>

                      <div className="flex gap-3">
                        <button onClick={resetOfferModal}
                          className="flex-1 py-3 rounded-xl border-2 border-gray-200 text-gray-700 font-semibold text-sm hover:border-gray-300 transition-colors"
                          data-testid="button-cancel-offer">
                          Cancel
                        </button>
                        <button
                          onClick={handleSendOffer}
                          disabled={!offerPrice || offerPrice <= 0 || offerSending}
                          style={{flex:2,backgroundColor:"#ea580c",color:"#fff",borderRadius:12,padding:"12px 8px",fontWeight:700,opacity:(!offerPrice || offerPrice <= 0 || offerSending)?0.5:1}}
                          data-testid="button-send-offer">
                          {offerSending ? "Sending offer…" : offerPrice > 0 ? `Send Offer · ${offerCurrency} ${offerPrice.toFixed(2)}` : "Send Offer"}
                        </button>
                      </div>
                      {offerError && <p role="alert" className="text-sm font-semibold text-red-700 mt-3">{offerError}</p>}
                      <p className="text-center text-xs text-slate-600 mt-3">Offers are sent securely to the seller. Their response time may vary.</p>
                    </>
                  )}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>, document.body)}

      <div className="container mx-auto max-w-[1920px] px-4"><ProductDiscovery currentId={Number(product?.id)} /></div>
      <Footer />
    </div>
  );
}
