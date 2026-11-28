import { useRawSettings } from "@/context/SiteSettingsContext";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ToastAction } from "@/components/ui/toast";
import { toast } from "@/hooks/use-toast";
import { useWatchlist } from "@/context/WatchlistContext";
import "./browse-motion.css";
import { BrowseSponsoredListings } from "@/components/BrowseSponsoredListings";
import { useMarketplaceLoadingDelay } from "@/components/useMarketplaceLoadingDelay";
import { MarketplaceLoader } from "@/components/MarketplaceLoader";
import { useAuth as useClerkAuth } from "@clerk/react";
import { useState, useMemo, useEffect, useId, useRef, type CSSProperties } from "react";
import { useLanguage } from "@/context/LanguageContext";
import { useSearch, useLocation, Link } from "wouter";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  Search, Bell, SlidersHorizontal, X, Heart, Eye, CheckCircle2,
  Grid3X3, List, ChevronDown, ArrowUpDown, Users,
  MapPin, Star, ImageOff, Truck, Globe, Gavel, Zap, ShoppingBag, ShieldCheck, Tag, ArrowRight,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { AdSlot } from "@/components/AdSlot";
import { Badge } from "@/components/ui/badge";
import { ALL_PRODUCTS } from "@/data/products";
import { CATEGORIES, suggestedThirdLevel, thirdLevelSlug, loadThirdLevelTaxonomy } from "@/data/categories";
import { useCurrency } from "@/context/CurrencyContext";
import { useMarketplaceRegion } from "@/hooks/useMarketplaceRegion";

const API_BASE=(import.meta.env.VITE_API_URL||import.meta.env.VITE_API_BASE_URL||"https://bazunk-api.onrender.com").replace(/\/$/,"");

type SortKey = "oldest" | "az" | "za" | "newest" | "price-asc" | "price-desc" | "views" | "price-lowest";

interface ApiListing {
  id: number;
  title: string;
  price: string;
  category: string;
  subcategory: string | null;
  subsubcategory?: string | null;
  condition: string;
  image: string | null;
  seller_email: string;
  seller_name: string | null;
  views: number;
  watchers: number;
  status: string;
  created_at?: string;
  createdAt?: string;
  sellerName?: string | null;
  promotions?: string[];
  publicId?: string | null;
  public_id?: string | null;
  marketplaceRegion?: string | null;
  shipOrigin?: string | null;
  shipOriginOther?: string | null;
  shipZone?: string | null;
  shippingPrice?: string | number | null;
}

function mapApiListing(l: ApiListing): typeof ALL_PRODUCTS[0] & { subcategory?: string; subsubcategory?: string; promotions: string[]; publicId?: string | null } {
  return {
    id: l.id,
    title: l.title,
    price: parseFloat(l.price),
    condition: (l.condition as typeof ALL_PRODUCTS[0]["condition"]) || "good",
    category: l.category,
    subcategory: l.subcategory ?? undefined,
    subsubcategory: l.subsubcategory ?? undefined,
    promotions: l.promotions ?? [],
    publicId: l.publicId ?? l.public_id ?? null,
    shipOrigin: l.shipOrigin ?? null,
    shipOriginOther: l.shipOriginOther ?? null,
    shipZone: l.shipZone ?? null,
    shippingPrice: l.shippingPrice ?? null,
    image: l.image ?? null,
    views: l.views ?? 0,
    watchers: l.watchers ?? 0,
    verified: false,
    location: l.shipOriginOther || l.shipOrigin || (l.marketplaceRegion === "us" ? "USA" : l.marketplaceRegion === "uk" ? "UK" : "Location not specified"),
    listed: l.createdAt ?? l.created_at ?? new Date().toISOString(),
    seller: { name: l.sellerName ?? l.seller_name ?? "Seller", verified: false, rating: 4.5, reviews: 0 },
    description: "",
    tags: [],
    badges: [],
    rating: 4.5,
    reviews: 0,
  } as unknown as typeof ALL_PRODUCTS[0] & { subcategory?: string; promotions: string[] };
}

const CONDITIONS = ["new", "like new", "good", "fair", "poor"];

const CONDITION_COLORS: Record<string, string> = {
  "new":      "bg-emerald-100 text-emerald-700",
  "like new": "bg-teal-100 text-teal-700",
  "good":     "bg-blue-100 text-blue-700",
  "fair":     "bg-yellow-100 text-yellow-700",
  "poor":     "bg-red-100 text-red-700",
};

function FilterSection({ title, children, defaultOpen = true }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const reducedMotion = useReducedMotion();
  return (
    <div className="border-b border-gray-100 py-4">
      <button
        type="button" aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen(!open)}
        className="flex items-center justify-between w-full text-sm font-semibold text-gray-800 mb-0 hover:text-[#4A5CE8] transition-colors"
      >
        {title}
        <ChevronDown aria-hidden="true" className="bz-filter-chevron w-4 h-4 text-gray-500" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            id={panelId}
            transition={{ duration: reducedMotion ? 0 : 0.26, ease: [0.22, 0.75, 0.25, 1] }}
            className="overflow-hidden"
          >
            <div className="mt-3">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const PROMO_BADGE: Record<string, { label: string; cls: string }> = {
  spotlight: { label: "★ Spotlight", cls: "bg-[#F26B21] text-white" },
  featured:  { label: "⭐ Featured",  cls: "bg-amber-400 text-white" },
  flash:     { label: "⚡ Flash Sale", cls: "bg-[#4A5CE8] text-white" },
};

function PromoBadge({ promotions }: { promotions: string[] }) {
  const key = ["spotlight", "featured", "flash"].find((k) => promotions.includes(k));
  if (!key) return null;
  const { label, cls } = PROMO_BADGE[key];
  return <span className={`max-w-full truncate text-[10px] leading-4 sm:text-xs font-extrabold px-1.5 sm:px-2 py-0.5 rounded-md sm:rounded-full ${cls}`}>{label}</span>;
}

function ProductCard({ product, listingUrl, view, promotions = [] }: { product: typeof ALL_PRODUCTS[0] & { seller?: { name?: string } }; listingUrl: string; view: "grid" | "list"; promotions?: string[] }) {
  const { isWatched, addToWatchlist, removeFromWatchlist } = useWatchlist();
  const { formatPrice } = useCurrency();
  const wishlisted = isWatched(product.id);
  const previousToast = useRef<ReturnType<typeof toast> | null>(null);

  function toggleWishlist() {
    previousToast.current?.dismiss();
    if (wishlisted) {
      removeFromWatchlist(product.id);
      return;
    }
    addToWatchlist(product);
    previousToast.current = toast({
      title: "Saved to wishlist",
      description: product.title,
      duration: 5500,
      action: <ToastAction altText="Undo saving to wishlist" onClick={() => removeFromWatchlist(product.id)}>Undo</ToastAction>,
    });
  }

  const actions = (
    <>
      <Dialog>
        <DialogTrigger asChild>
          <button type="button" className="bz-listing-action bz-listing-quick" aria-label={`Quick view: ${product.title}`}>
            <Eye aria-hidden="true" size={17} />
          </button>
        </DialogTrigger>
        <DialogContent className="bz-listing-preview !rounded-2xl">
          <DialogTitle className="pr-8">{product.title}</DialogTitle>
          <DialogDescription className="capitalize">{product.condition} · {product.location}</DialogDescription>
          {product.image && <img src={product.image} alt={product.title} className="h-52 w-full rounded-xl bg-slate-50 object-contain" />}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <strong className="bz-browse-price text-xl">{formatPrice(product.price)}</strong>
            <Link href={listingUrl} className="rounded-xl bg-slate-900 px-4 py-2 font-semibold !text-white">View full listing</Link>
          </div>
        </DialogContent>
      </Dialog>
      <button type="button" className="bz-listing-action bz-listing-heart" aria-pressed={wishlisted}
        aria-label={wishlisted ? "Remove from favourites" : "Add to favourites"} onClick={toggleWishlist}
        data-testid={`button-wishlist-${product.id}`}>
        <Heart aria-hidden="true" size={17} />
      </button>
    </>
  );

  const isFeatured = promotions.includes("featured");
  const isSpotlight = promotions.includes("spotlight");
  const hasPromo = promotions.length > 0;

  if (view === "list") {
    return (
      <div
        className={`bz-product-card bz-browse-product bg-white dark:bg-slate-900 rounded-2xl shadow-sm hover:shadow-md transition-all duration-200 flex gap-4 p-4 group border ${isSpotlight ? "border-[#F26B21] ring-2 ring-[#F26B21]/20" : isFeatured ? "border-amber-300 ring-2 ring-amber-100" : "border-slate-200 dark:border-slate-700"}`}
        data-testid={`card-product-${product.id}`}
      >
        <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f5f7fa] dark:bg-[#18253a] flex-shrink-0 overflow-hidden relative">
          {product.image
            ? <img src={product.image} alt={product.title} loading="lazy" decoding="async" className="w-full h-full object-contain p-2 transition-opacity duration-200" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
            : <div className="w-full h-full flex items-center justify-center"><ImageOff className="w-8 h-8 text-gray-300" /></div>
          }
          {actions}
        </div>
        <div className="flex-1 min-w-0 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 mb-1 flex-wrap">
              {hasPromo && <PromoBadge promotions={promotions} />}
            </div>
            <h3 className="font-semibold text-slate-900 dark:text-white line-clamp-2 text-base transition-colors">{product.title}</h3>
            <p className="mt-1 truncate text-xs font-semibold text-slate-700 dark:text-slate-200">Sold by {product.seller?.name || "Marketplace seller"}</p>
            <div className="flex items-center gap-2 mt-1.5">
              <span className={`inline-block max-w-full truncate align-middle text-[10px] leading-4 sm:text-xs font-bold px-1.5 sm:px-2 py-0.5 rounded-md sm:rounded-full capitalize ${CONDITION_COLORS[product.condition]}`}>{product.condition}</span>
              <span className="flex items-center gap-0.5 text-sm text-slate-700 dark:text-slate-200"><MapPin className="w-3.5 h-3.5" />{product.location}</span>
            </div>
          </div>
          <div className="flex items-center justify-between mt-2">
            <span className="bz-browse-price min-w-0 text-base sm:text-xl font-extrabold tracking-tight text-orange-600 break-words">{formatPrice(product.price)}</span>
            <div className="flex items-center gap-3 text-sm text-slate-700 dark:text-slate-200">
              <span className="flex items-center gap-1"><Eye className="w-3.5 h-3.5" />{product.views}</span>
              <span className="flex items-center gap-1"><Users className="w-3.5 h-3.5" />{product.watchers}</span>
              {product.verified && <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-medium"><CheckCircle2 className="w-3.5 h-3.5" />Verified</span>}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`bz-product-card bz-browse-product bg-white dark:bg-slate-900 rounded-2xl shadow-sm hover:shadow-md transition-shadow duration-200 overflow-hidden group cursor-pointer flex flex-col border ${isSpotlight ? "border-[#F26B21] ring-2 ring-[#F26B21]/20" : isFeatured ? "border-amber-300 ring-2 ring-amber-100" : "border-slate-200 dark:border-slate-700"}`}
      data-testid={`card-product-${product.id}`}
    >
      <div className="bz-browse-product-image relative aspect-[5/4] bg-[#f5f7fa] dark:bg-[#18253a] border-b border-slate-200 dark:border-slate-700 overflow-hidden">
        {product.image
          ? <img src={product.image} alt={product.title} loading="lazy" decoding="async" className="w-full h-full object-contain p-2 transition-opacity duration-200" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
          : <div className="w-full h-full flex items-center justify-center"><ImageOff className="w-12 h-12 text-gray-300" /></div>
        }
        {hasPromo && (
          <div className="absolute bottom-1.5 right-1.5 max-w-[55%]">
            <PromoBadge promotions={promotions} />
          </div>
        )}
        {actions}
        <div className="absolute bottom-1.5 left-1.5 max-w-[calc(100%-12px)] sm:bottom-2.5 sm:left-2.5">
          <span className={`text-xs font-bold px-2 py-0.5 rounded-full capitalize ${CONDITION_COLORS[product.condition]}`}>{product.condition}</span>
        </div>
      </div>
      <div className="bz-browse-product-details p-2.5 sm:p-3 flex flex-col flex-1">
        <h3 className="bz-browse-product-title text-[13px] leading-[1.35rem] sm:text-sm font-bold text-slate-900 dark:text-white line-clamp-2 h-[2lh] transition-colors mb-auto break-words">{product.title}</h3>
        <div className="mt-3">
          <div className="flex min-w-0 items-center justify-between gap-1 mb-1.5">
            <span className="bz-browse-price text-xl font-extrabold tracking-tight text-orange-600">{formatPrice(product.price)}</span>
            <span className="flex items-center gap-1 text-sm text-slate-700 dark:text-slate-200"><Eye className="w-3.5 h-3.5" />{product.views}</span>
          </div>
          <div className="flex min-w-0 items-center justify-between gap-1">
            <span className="flex min-w-0 items-center gap-1 truncate text-xs sm:text-sm text-slate-700 dark:text-slate-200"><MapPin className="w-3.5 h-3.5" />{product.location}</span>
            {product.verified && (
              <span className="hidden sm:flex items-center gap-1 text-sm font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="w-3.5 h-3.5" />Verified</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

type BrowseResults = {
  listings: ApiListing[];
  total: number | null;
  conditionCounts?: Record<string, number>;
};

const browseCache = new Map<string, { results: BrowseResults; time: number }>();
const BROWSE_CACHE_TTL = 45_000;
const BROWSE_CACHE_MAX = 30;
function getCachedBrowse(key: string) {
  const cached = browseCache.get(key);
  if (!cached || Date.now() - cached.time > BROWSE_CACHE_TTL) {
    if (cached) browseCache.delete(key);
    return null;
  }
  return cached.results;
}
function cacheBrowse(key: string, results: BrowseResults) {
  if (browseCache.size >= BROWSE_CACHE_MAX) browseCache.delete(browseCache.keys().next().value!);
  browseCache.set(key, { results, time: Date.now() });
}

export function BrowsePage({collection}:{collection?:"deals"|"eco"} = {}) {
  const rawSettings = useRawSettings();
  const showShopBanner = rawSettings.feature_browse_shop_banner === "true";
  const [marketRegion, setMarketRegion] = useMarketplaceRegion();
  const { getToken } = useClerkAuth();
  const [, refreshThirdLevels] = useState(0);
  useEffect(() => { let active = true; loadThirdLevelTaxonomy().then(() => { if (active) refreshThirdLevels(n => n + 1); }); return () => { active = false; }; }, []);

  const { t } = useLanguage();
  const {countryCode: deliveryCountry}=useCurrency();
  const rawSearch = useSearch();
  const [deliveryMode,setDeliveryMode]=useState(()=>{const mode=new URLSearchParams(rawSearch).get("deliveryMode")||"";return ["ships-to-me","domestic","international"].includes(mode)?mode:"";});
  const [, setLocation] = useLocation();

  const params = new URLSearchParams(rawSearch);
  const urlQuery = params.get("q") ?? "";
  const urlCategory = params.get("category") ?? "";
  const urlSub = params.get("sub") ?? "";
  const urlSubsub = params.get("subsub") ?? "";
  const urlList=(name:string)=>params.get(name)?.split(",").filter(Boolean)??[];

  const [query, setQuery] = useState(urlQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(urlQuery);
  useEffect(() => { const timer = window.setTimeout(() => setDebouncedQuery(query), 350); return () => window.clearTimeout(timer); }, [query]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>(urlList("categories").length ? urlList("categories") : urlCategory ? [urlCategory] : []);
  const [selectedSubcategories, setSelectedSubcategories] = useState<string[]>(urlList("subcategories").length ? urlList("subcategories") : urlSub ? [urlSub] : []);
  const [selectedThirdLevels, setSelectedThirdLevels] = useState<string[]>(urlList("thirdLevels").length ? urlList("thirdLevels") : urlSubsub ? [urlSubsub] : []);
  const [selectedConditions, setSelectedConditions] = useState<string[]>(urlList("conditions"));
  const [minPrice, setMinPrice] = useState(params.get("minPrice")??"");
  const [maxPrice, setMaxPrice] = useState(params.get("maxPrice")??"");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [sort, setSort] = useState<SortKey>((params.get("sort") as SortKey)||"newest");
  const { items: wishlistItems } = useWatchlist();
  const reducedMotion = useReducedMotion();
  const [categorySearch, setCategorySearch] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [listingTypes, setListingTypes] = useState<string[]>([]);
  const [shipFrom, setShipFrom] = useState<string[]>(urlList("shipFrom"));
  const [shipTo, setShipTo] = useState<string[]>(urlList("shipTo"));
  const [freeShipping, setFreeShipping] = useState(params.get("freeShipping")==="true");
  const [minRating, setMinRating] = useState<number | null>(null);
  const [listedWithin, setListedWithin] = useState(params.get("listedWithin")||"any");
  const [results, setResults] = useState<BrowseResults>({ listings: [], total: null });
  const [pageSelection, setPageSelection] = useState({ scope: "", page: 1 });
  const [loadingListings, setLoadingListings] = useState(true);
  const delayedLoading = useMarketplaceLoadingDelay(loadingListings, "browse");
  const [listingError, setListingError] = useState<string | null>(null);
  const [saveOpen,setSaveOpen] = useState(false);
  const [saveName,setSaveName] = useState("");
  const [saveAlert,setSaveAlert] = useState(true);
  const [savingSearch,setSavingSearch] = useState(false);
  const [saveFeedback,setSaveFeedback] = useState("");
  const [saveSuccess,setSaveSuccess] = useState(false);
  async function saveCurrentSearch() {
    setSavingSearch(true);setSaveFeedback("");setSaveSuccess(false);
    try{
      const token=await getToken();
      if(!token)throw new Error("Sign in to save searches and receive alerts.");
      const name=saveName.trim()||query.trim()||"My saved search";
      const filters=Object.fromEntries(browseScope.entries());
      const response=await fetch("/api/saved-searches",{
        method:"POST",headers:{"Authorization":`Bearer ${token}`,"Content-Type":"application/json"},
        body:JSON.stringify({name,filters,alertEnabled:saveAlert})
      });
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error||"Could not save search");
      setSaveSuccess(true);setSaveOpen(false);setSaveName("");
      setSaveFeedback("Saved to your dashboard. Alerts will appear when newly listed items match.");
    }catch(err){setSaveFeedback(err instanceof Error?err.message:"Could not save search");}
    finally{setSavingSearch(false);}
  }

  const [loadAttempt, setLoadAttempt] = useState(0);
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>({});
  const [countsLoaded, setCountsLoaded] = useState(false);
  const [subcategoryCounts, setSubcategoryCounts] = useState<Record<string, number>>({});


  const LISTING_BATCH = 24;
  // Query the database for the selected category rather than filtering only the
  // first 24 listings from the entire marketplace.
  const browseCategory = selectedCategories.length === 1 ? selectedCategories[0] : "";
  const browseSub = browseCategory && selectedSubcategories.length === 1 ? selectedSubcategories[0] : "";
  const browseSubsub = browseSub && selectedThirdLevels.length === 1 ? selectedThirdLevels[0] : "";
  const browseScope = new URLSearchParams();
  browseScope.set("region", marketRegion);
  if(deliveryMode){browseScope.set("deliveryMode",deliveryMode);browseScope.set("destination",deliveryCountry);}
  if(collection)browseScope.set("collection",collection);
  if (browseCategory) browseScope.set("category", browseCategory);
  if (browseSub) browseScope.set("sub", browseSub);
  if (browseSubsub) browseScope.set("subsub", browseSubsub);
  if (debouncedQuery.trim()) browseScope.set("q", debouncedQuery.trim());
  if (selectedCategories.length) browseScope.set("categories", selectedCategories.join(","));
  if (selectedSubcategories.length) browseScope.set("subcategories", selectedSubcategories.join(","));
  if (selectedThirdLevels.length) browseScope.set("thirdLevels", selectedThirdLevels.join(","));
  if (selectedConditions.length) browseScope.set("conditions", selectedConditions.join(","));
  if (minPrice) browseScope.set("minPrice", minPrice);
  if (maxPrice) browseScope.set("maxPrice", maxPrice);
  browseScope.set("sort", sort);
  if (shipFrom.length) browseScope.set("shipFrom", shipFrom.join(","));
  if (shipTo.length) browseScope.set("shipTo", shipTo.join(","));
  if (freeShipping) browseScope.set("freeShipping", "true");
  if (listedWithin !== "any") browseScope.set("listedWithin", listedWithin);
  if (verifiedOnly) browseScope.set("verifiedOnly", "true");
  if (minRating !== null) browseScope.set("minRating", String(minRating));
  const browseScopeQuery = browseScope.toString();
  const currentPage = pageSelection.scope === browseScopeQuery ? pageSelection.page : 1;
  useEffect(() => {
    setPageSelection(selection => selection.scope === browseScopeQuery ? selection : { scope: browseScopeQuery, page: 1 });
  }, [browseScopeQuery]);
  const lastPage = results.total === null ? currentPage + Number(results.listings.length === LISTING_BATCH)
    : Math.max(1, Math.ceil(results.total / LISTING_BATCH));
  const pageNumbers = lastPage <= 12 ? Array.from({ length: lastPage }, (_, index) => index + 1)
    : [...new Set([1, currentPage - 2, currentPage - 1, currentPage, currentPage + 1, currentPage + 2, lastPage])]
      .filter(page => page > 0 && page <= lastPage);



  useEffect(() => {
    fetch(`${API_BASE}/api/listings/category-counts?region=${marketRegion}`)
      .then((r) => {
        if (!r.ok) throw new Error(`category counts ${r.status}`);
        return r.json();
      })
      .then((rows: Array<{ category?: string; subcategory?: string; count?: number | string }>) => {
        const cats: Record<string, number> = {};
        const subs: Record<string, number> = {};
        for (const row of Array.isArray(rows) ? rows : []) {
          if (!row.category) continue;
          const count = Number(row.count ?? 0);
          cats[row.category] = (cats[row.category] ?? 0) + count;
          if (row.subcategory) subs[`${row.category}:${row.subcategory}`] = count;
        }
        setCategoryCounts(cats);
        setSubcategoryCounts(subs);
        setCountsLoaded(true);
      })
      .catch((err) => { setCountsLoaded(false); console.warn("Could not load category counts", err); });
  }, [marketRegion]);

  useEffect(() => {
    const controller = new AbortController();
    setListingError(null);
    const offset = (currentPage - 1) * LISTING_BATCH;
    const key = `listings:${LISTING_BATCH}:${offset}:${browseScopeQuery}`;
    const cached = loadAttempt === 0 ? getCachedBrowse(key) : null;
    if (cached) {
      setResults(cached);
      setLoadingListings(false);
      return;
    }
    setLoadingListings(true);
    const timeout = setTimeout(() => controller.abort("timeout"), 12000);
    fetch(`${API_BASE}/api/listings?includeTotals=true&limit=${LISTING_BATCH}&offset=${offset}&${browseScopeQuery}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(`Listings API returned HTTP ${response.status}`);
        const payload: BrowseResults | ApiListing[] = await response.json();
        const data: BrowseResults = Array.isArray(payload) ? { listings: payload, total: null } : payload;
        if (!Array.isArray(data?.listings)) throw new Error("Invalid listings response");
        if (controller.signal.aborted) return;
        const maxPage = data.total === null ? currentPage : Math.max(1, Math.ceil(data.total / LISTING_BATCH));
        if (currentPage > maxPage) {
          setPageSelection({ scope: browseScopeQuery, page: maxPage });
          return;
        }
        cacheBrowse(key, data);
        setResults(data);
      })
      .catch(error => {
        if (!controller.signal.aborted) setListingError(error instanceof Error ? error.message : "We couldn’t load listings. Please try again.");
        else if (controller.signal.reason === "timeout") setListingError("Listings are taking too long to respond. Please try again.");
      })
      .finally(() => {
        clearTimeout(timeout);
        if (controller.signal.reason !== "scope-change") setLoadingListings(false);
      });
    return () => { clearTimeout(timeout); controller.abort("scope-change"); };
  }, [loadAttempt, browseScopeQuery, currentPage]);

  function goToPage(page: number) {
    if (page < 1 || page > lastPage || loadingListings || page === currentPage) return;
    setPageSelection({ scope: browseScopeQuery, page });
    window.scrollTo({top:Math.max(0,(document.querySelector(".bz-browse-results")?.getBoundingClientRect().top||0)+window.scrollY-90),behavior:"smooth"});
  }

  useEffect(() => {
    const url = new URLSearchParams(rawSearch);
    const r=url.get("region");
    if(r==="uk"||r==="us")setMarketRegion(r);
    setSelectedCategories(url.get("categories")?.split(",").filter(Boolean)??(url.get("category")?[url.get("category")!]:[]));
    setSelectedSubcategories(url.get("subcategories")?.split(",").filter(Boolean)??(url.get("sub")?[url.get("sub")!]:[]));
    setSelectedThirdLevels(url.get("thirdLevels")?.split(",").filter(Boolean)??(url.get("subsub")?[url.get("subsub")!]:[]));
    setSelectedConditions(url.get("conditions")?.split(",").filter(Boolean)??[]);
    setMinPrice(url.get("minPrice")||"");setMaxPrice(url.get("maxPrice")||"");
    setShipFrom(url.get("shipFrom")?.split(",").filter(Boolean)??[]);
    setShipTo(url.get("shipTo")?.split(",").filter(Boolean)??[]);
    setFreeShipping(url.get("freeShipping")==="true");
    setListedWithin(url.get("listedWithin")||"any");
    const sorting=url.get("sort");
    if(sorting&&["newest","oldest","az","za","price-asc","price-desc","price-lowest","views"].includes(sorting))setSort(sorting as SortKey);
  },[rawSearch]);

  // Keep query in sync with URL
  useEffect(() => {
    setQuery(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    if (urlCategory && !selectedCategories.includes(urlCategory)) {
      setSelectedCategories([urlCategory]);
    }
  }, [urlCategory]);

  const filtered = useMemo(() => results.listings.map(mapApiListing), [results.listings]);

  function toggleCategory(slug: string) {
    setSelectedCategories((prev) => {
      const next = prev.includes(slug) ? prev.filter((c) => c !== slug) : [...prev, slug];
      // If deselecting a category, also clear its subcategories
      if (prev.includes(slug)) {
        const cat = CATEGORIES.find((c) => c.slug === slug);
        const catSubSlugs = cat?.subcategories.map((s) => s.slug) ?? [];
        setSelectedSubcategories((subs) => subs.filter((s) => !catSubSlugs.includes(s)));
        setSelectedThirdLevels([]);
      }
      return next;
    });
  }
  function toggleSubcategory(slug: string) {
    setSelectedThirdLevels([]);
    setSelectedSubcategories((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]
    );
  }
  function toggleThirdLevel(slug: string) {
    setSelectedThirdLevels(prev => prev.includes(slug) ? prev.filter(s => s !== slug) : [...prev,slug]);
  }
  function toggleCondition(c: string) {
    setSelectedConditions((prev) =>
      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]
    );
  }
  function clearAll() {
    setQuery("");
    setCategorySearch("");
    setSelectedCategories([]);
    setSelectedSubcategories([]);
    setSelectedThirdLevels([]);
    setSelectedConditions([]);
    setMinPrice("");
    setMaxPrice("");
    setVerifiedOnly(false);
    setSort("newest");
    setListingTypes([]);
    setDeliveryMode("");
    setShipFrom([]);
    setShipTo([]);
    setFreeShipping(false);
    setMinRating(null);
    setListedWithin("any");
    setLocation("/browse");
  }

  function toggleArr<T>(arr: T[], setArr: (v: T[]) => void, val: T) {
    setArr(arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]);
  }

  const activeFilterCount =
    selectedCategories.length +
    selectedSubcategories.length +
    selectedThirdLevels.length +
    selectedConditions.length +
    (minPrice ? 1 : 0) +
    (maxPrice ? 1 : 0) +
    (verifiedOnly ? 1 : 0) +
    (deliveryMode ? 1 : 0) +
    shipFrom.length +
    shipTo.length +
    (freeShipping ? 1 : 0) +
    (minRating !== null ? 1 : 0) +
    (listedWithin !== "any" ? 1 : 0);

  const pageTitle = collection === "deals" ? "Promoted Deals" : collection === "eco" ? "Eco Marketplace" : urlQuery ? `Results for "${urlQuery}"` : selectedCategories.length === 1 ? `Browse ${CATEGORIES.find(c => c.slug === selectedCategories[0])?.name ?? selectedCategories[0]}` : "Browse All Listings";

  const SORT_OPTIONS: { key: SortKey; label: string }[] = [
    { key: "newest",    label: "Newest First" },
    { key: "oldest", label: "Oldest First" },
    { key: "az", label: "Title A–Z" },
    { key: "za", label: "Title Z–A" },
    { key: "price-asc", label: "Price: Low to High" },
    { key: "price-desc",label: "Price: High to Low" },
    { key: "views",     label: "Most Viewed" },
  ];

  const SHIP_FROM_OPTIONS = [
    { id: "UK",    label: "UK",    flag: "🇬🇧" },
    { id: "US",    label: "US",    flag: "🇺🇸" },
    { id: "EU",    label: "EU",    flag: "🇪🇺" },
    { id: "China", label: "China", flag: "🇨🇳" },
    { id: "Other", label: "Other", flag: "🌍" },
  ];
  const SHIP_TO_OPTIONS = [
    { id: "domestic",  label: "UK Only",      flag: "🇬🇧" },
    { id: "eu",        label: "UK & EU",       flag: "🇪🇺" },
    { id: "worldwide", label: "Worldwide",     flag: "🌍" },
  ];
  const LISTING_TYPE_OPTIONS = [
    { id: "buy-now",    label: "Buy Now",    icon: ShoppingBag },
    { id: "auction",    label: "Auction",    icon: Gavel },
    { id: "flash-sale", label: "Flash Sale", icon: Zap },
  ];

  const filterPanel = (
    <div className="space-y-0">


      <FilterSection title="Category">
        <label className="bz-category-search">
          <Search size={15} aria-hidden="true" />
          <input aria-label="Find a category" placeholder="Find a category" value={categorySearch}
            onChange={event => setCategorySearch(event.target.value)} />
        </label>
        <div className="space-y-1 max-h-72 overflow-y-auto pr-1 [scrollbar-width:thin]">
          {CATEGORIES.filter(cat => !categorySearch.trim() || selectedCategories.includes(cat.slug)
            || [cat.name, ...cat.subcategories.map(sub => sub.name)].some(name => name.toLowerCase().includes(categorySearch.trim().toLowerCase()))).map((cat) => {
            const count = categoryCounts[cat.slug] ?? 0;
            const isChecked = selectedCategories.includes(cat.slug);
            return (
              <div key={cat.slug}>
                <label className="bz-category-row flex items-center justify-between gap-2 cursor-pointer group py-0.5" data-selected={isChecked}>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleCategory(cat.slug)}
                      className="accent-[#4A5CE8] w-3.5 h-3.5"
                      data-testid={`filter-category-${cat.slug}`}
                    />
                    <span className="text-sm text-gray-700 group-hover:text-[#4A5CE8] transition-colors">{cat.name}</span>
                  </div>
                  <span className="text-xs text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded-full">{!countsLoaded ? "—" : count}</span>
                </label>
                <AnimatePresence initial={false}>
                {isChecked && cat.subcategories.length > 0 && (
                  <motion.div key={cat.slug} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }} transition={{ duration: reducedMotion ? 0 : 0.24 }}
                    className="bz-category-branch ml-3 overflow-hidden pl-2">
                    {cat.subcategories.map((sub) => {
                      const subCount = subcategoryCounts[`${cat.slug}:${sub.slug}`] ?? 0;
                      return (
                        <div key={sub.slug}>
                        <label className="bz-category-row flex items-center justify-between gap-2 cursor-pointer group py-0.5" data-selected={selectedSubcategories.includes(sub.slug)}>
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={selectedSubcategories.includes(sub.slug)}
                              onChange={() => toggleSubcategory(sub.slug)}
                              className="accent-[#4A5CE8] w-3 h-3"
                              data-testid={`filter-subcategory-${sub.slug}`}
                            />
                            <span className="text-xs text-gray-600 group-hover:text-[#4A5CE8] transition-colors">{sub.name}</span>
                          </div>
                          <span className="text-xs text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded-full">{subCount}</span>
                        </label>
                        {selectedSubcategories.includes(sub.slug) && suggestedThirdLevel(cat.slug, sub.slug).length > 0 && (
                          <div className="ml-5 space-y-1 border-l border-orange-200 pl-2">
                            {suggestedThirdLevel(cat.slug, sub.slug).map(name => {
                              const slug = thirdLevelSlug(name);
                              return <label key={slug} className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-200">
                                <input type="checkbox" checked={selectedThirdLevels.includes(slug)} onChange={() => toggleThirdLevel(slug)} />
                                {name}
                              </label>;
                            })}
                          </div>
                        )}
                      </div>
                      );
                    })}
                  </motion.div>
                )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </FilterSection>

      <FilterSection title="Condition">
        <div className="space-y-1.5">
          {Array.from(new Set([...CONDITIONS, ...Object.keys(results.conditionCounts ?? {})])).map((c) => {
            const count = results.conditionCounts ? results.conditionCounts[c] ?? 0 : "—";
            return (
              <label key={c} className="flex items-center justify-between gap-2 cursor-pointer group py-0.5">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={selectedConditions.includes(c)}
                    onChange={() => toggleCondition(c)}
                    className="accent-[#4A5CE8] w-3.5 h-3.5"
                    data-testid={`filter-condition-${c}`}
                  />
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full capitalize ${CONDITION_COLORS[c]}`}>{c}</span>
                </div>
                <span className="text-xs text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded-full">{loadingListings || listingError ? "—" : count}</span>
              </label>
            );
          })}
        </div>
      </FilterSection>

      <FilterSection title="Price Range">
        <div className="space-y-2 mb-3">
          <div className="flex justify-between gap-2 text-xs font-semibold text-slate-700">
            <span>£{minPrice || "0"}</span><span>£{maxPrice || "5000+"}</span>
          </div>
          <div className="bz-price-track" style={{
            "--price-start": `${Math.min(5000, Math.max(0, Number(minPrice) || 0)) / 50}%`,
            "--price-end": `${Math.min(5000, Math.max(0, maxPrice === "" ? 5000 : Number(maxPrice) || 0)) / 50}%`,
          } as CSSProperties}>
            <input aria-label="Minimum price slider" type="range" min="0" max="5000" step="5"
              value={Math.min(5000, Number(minPrice) || 0)}
              onChange={event => setMinPrice(String(Math.min(Number(event.target.value), maxPrice === "" ? 5000 : Number(maxPrice))))} />
            <input aria-label="Maximum price slider" type="range" min="0" max="5000" step="5"
              value={Math.min(5000, maxPrice === "" ? 5000 : Number(maxPrice))}
              onChange={event => setMaxPrice(String(Math.max(Number(minPrice) || 0, Number(event.target.value))))} />
          </div>
          <p className="text-xs text-slate-600">Use the fields below for prices above £5,000.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400">£</span>
            <input
              type="number"
              min="0"
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              placeholder="Min"
              className="w-full border border-gray-200 rounded-lg pl-6 pr-2 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30 focus:border-[#4A5CE8]"
              data-testid="filter-price-min"
            />
          </div>
          <span className="text-gray-300 text-sm">—</span>
          <div className="relative flex-1">
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400">£</span>
            <input
              type="number"
              min="0"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder="Max"
              className="w-full border border-gray-200 rounded-lg pl-6 pr-2 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30 focus:border-[#4A5CE8]"
              data-testid="filter-price-max"
            />
          </div>
        </div>
      </FilterSection>

      {/* Ships From */}
      <FilterSection title="Delivery destination">
        <p className="text-xs text-slate-500 mb-2">Delivering to {deliveryCountry}</p>
        <select aria-label="Delivery destination filter" className="w-full rounded border p-2 text-sm" value={deliveryMode} onChange={e=>setDeliveryMode(e.target.value)}>
          <option value="">All listings</option><option value="ships-to-me">Ships to me</option><option value="domestic">Domestic sellers</option><option value="international">International sellers</option>
        </select>
      </FilterSection>
      <FilterSection title="Ships From" defaultOpen={false}>
        <div className="space-y-1.5">
          {SHIP_FROM_OPTIONS.map((o) => {
            const sel = shipFrom.includes(o.id);
            return (
              <label key={o.id} className="flex items-center gap-2 cursor-pointer group py-0.5">
                <input
                  type="checkbox"
                  checked={sel}
                  onChange={() => toggleArr(shipFrom, setShipFrom, o.id)}
                  className="accent-[#4A5CE8] w-3.5 h-3.5"
                />
                <span className="text-base leading-none">{o.flag}</span>
                <span className="text-sm text-gray-700 group-hover:text-[#4A5CE8] transition-colors">{o.label}</span>
              </label>
            );
          })}
        </div>
      </FilterSection>

      {/* Ships To */}
      <FilterSection title="Ships To" defaultOpen={false}>
        <div className="space-y-1.5">
          {SHIP_TO_OPTIONS.map((o) => {
            const sel = shipTo.includes(o.id);
            return (
              <label key={o.id} className="flex items-center gap-2 cursor-pointer group py-0.5">
                <input
                  type="checkbox"
                  checked={sel}
                  onChange={() => toggleArr(shipTo, setShipTo, o.id)}
                  className="accent-[#4A5CE8] w-3.5 h-3.5"
                />
                <span className="text-base leading-none">{o.flag}</span>
                <span className="text-sm text-gray-700 group-hover:text-[#4A5CE8] transition-colors">{o.label}</span>
              </label>
            );
          })}
        </div>
      </FilterSection>

      {/* Delivery */}
      <FilterSection title="Delivery">
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <button type="button" role="switch" aria-checked={freeShipping} aria-label="Free delivery"
              onClick={() => setFreeShipping(!freeShipping)} className="bz-free-delivery-switch">
              <span aria-hidden="true" />
            </button>
            <div>
              <span className="text-sm text-gray-700 font-medium flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-emerald-500" /> Free delivery
              </span>
              <p className="text-xs text-gray-400">No delivery charge</p>
            </div>
          </div>
        </div>
      </FilterSection>

      {/* Seller */}
      <FilterSection title="Seller" defaultOpen={false}>
        <label className="flex items-center gap-2 cursor-pointer">
          <div
            onClick={() => setVerifiedOnly(!verifiedOnly)}
            className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${verifiedOnly ? "bg-[#4A5CE8]" : "bg-gray-200"}`}
            data-testid="filter-verified-only"
          >
            <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${verifiedOnly ? "translate-x-4" : "translate-x-0"}`} />
          </div>
          <div>
            <span className="text-sm text-gray-700 font-medium">Verified Sellers Only</span>
            <p className="text-xs text-gray-400">ID checked and approved</p>
          </div>
        </label>
      </FilterSection>

      {/* Seller Rating */}
      <FilterSection title="Seller Rating" defaultOpen={false}>
        <div className="flex flex-col gap-1.5">
          {[5, 4, 3].map((stars) => {
            const sel = minRating === stars;
            return (
              <button
                key={stars}
                onClick={() => setMinRating(sel ? null : stars)}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl border-2 text-sm transition-all text-left ${
                  sel ? "border-[#F26B21] bg-orange-50 text-[#F26B21]" : "border-gray-100 bg-gray-50 text-gray-700 hover:border-gray-200"
                }`}
              >
                <span className="flex items-center gap-0.5">
                  {Array.from({ length: stars }).map((_, i) => (
                    <Star key={i} className={`w-3.5 h-3.5 fill-current ${sel ? "text-[#F26B21]" : "text-amber-400"}`} />
                  ))}
                  {Array.from({ length: 5 - stars }).map((_, i) => (
                    <Star key={i} className="w-3.5 h-3.5 text-gray-200 fill-current" />
                  ))}
                </span>
                <span className="font-medium">{stars}+ stars</span>
              </button>
            );
          })}
        </div>
      </FilterSection>

      {/* Listed Within */}
      <FilterSection title="Listed Within" defaultOpen={false}>
        <div className="flex flex-col gap-1.5">
          {[
            { id: "today", label: "Today" },
            { id: "week",  label: "Last 7 days" },
            { id: "month", label: "Last 30 days" },
          ].map(({ id, label }) => {
            const sel = listedWithin === id;
            return (
              <button
                key={id}
                onClick={() => setListedWithin(sel ? "any" : id)}
                className={`px-3 py-2 rounded-xl border-2 text-sm font-medium transition-all text-left ${
                  sel ? "border-[#4A5CE8] bg-[#4A5CE8]/8 text-[#4A5CE8]" : "border-gray-100 bg-gray-50 text-gray-700 hover:border-gray-200"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </FilterSection>

      {activeFilterCount > 0 && (
        <div className="pt-4">
          <button
            onClick={clearAll}
            className="w-full text-sm text-red-500 hover:text-red-600 font-semibold border border-red-200 hover:border-red-300 rounded-xl py-2 transition-colors"
            data-testid="button-clear-filters"
          >
            Clear all filters ({activeFilterCount})
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="bz-browse-page min-h-screen bg-[#f2f7fc] flex flex-col">
      <Navbar watchlistCount={wishlistItems.length} />

      {(collection || showShopBanner) && <div className="bz-browse-hero-shell">
        <section className={`bz-browse-hero ${collection==="eco"?"bz-eco-hero":collection==="deals"?"bz-deals-hero":""}`} aria-label={collection==="eco"?"Eco Marketplace":collection==="deals"?"Deals on Bazunk":"Shop on Bazunk"}>
          <div className="bz-browse-hero-copy"><h1>{collection==="eco"?"Shop sustainably":collection==="deals"?"Discover great deals":<>Shop on <span>Bazunk</span></>}</h1><p>{collection==="eco"?"Explore items sellers have marked eco-friendly or recyclable. Reuse, resell and give great products another life.":collection==="deals"?"Discover listings with active promotions, featured placements and seller boosts.":"Browse thousands of unique items from independent sellers."}</p></div>
          <div className="bz-browse-hero-bags" aria-hidden="true"><div className="bz-browse-bag bz-browse-bag-blue"><ShoppingBag /></div><div className="bz-browse-bag bz-browse-bag-orange"><ShoppingBag /><strong>B</strong></div></div>
          <div className="bz-browse-hero-points"><span><ShieldCheck/> Buyer Protected</span><span><Zap/> {collection==="eco"?"Reuse & Resell":"Great Deals"}</span><span><Tag/> {collection==="deals"?"Promoted Listings":"Make an Offer"}</span></div>
        </section>
      </div>}
      <AdSlot slotKey="browse_top" />

      <div className="bz-browse-content container mx-auto max-w-[1440px] px-3 sm:px-5 lg:px-6 py-4 sm:py-6 flex gap-4 lg:gap-5 flex-1 pb-24 md:pb-8">

        {/* Desktop sidebar */}
        <aside className="bz-browse-sidebar hidden md:block w-56 lg:w-60 flex-shrink-0">
          <div className="bz-browse-filter-card md:sticky md:top-4">
            <div className="bz-browse-filter-heading"><h2><SlidersHorizontal size={21}/> Filters {activeFilterCount > 0 && <span className="bz-filter-count">{activeFilterCount}</span>}</h2><button type="button" onClick={clearAll}>Clear all</button></div>
            <div className="bz-browse-filter-body">{filterPanel}</div>
          </div>
          <Link href={collection==="deals"?"/eco":collection==="eco"?"/deals":"/flash-sales"} className="bz-browse-flash-card"><span className="bz-browse-flash-icon"><Zap size={25}/></span><strong>{collection==="deals"?"Eco Marketplace":collection==="eco"?"Promoted Deals":"Flash Sales"}</strong><span>{collection==="deals"?"Discover eco-friendly and recyclable finds.":collection==="eco"?"Explore featured and promoted listings.":"Limited-time deals with extra savings."}</span><span className="bz-browse-flash-action">{collection==="deals"?"Shop Eco":collection==="eco"?"Explore Deals":"Shop Flash Sales"} <ArrowRight size={16}/></span><Zap className="bz-browse-flash-watermark" aria-hidden="true"/></Link>
        </aside>

        {/* Main content */}
        <main className="bz-browse-results flex-1 min-w-0">
          {/* Thumb-friendly sorting without an extra modal. Desktop keeps the detailed selector. */}
          <div className="mb-3 sm:hidden">
            <div className="mb-1 flex items-center justify-between gap-2 px-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Sort listings</span>
              <span className="flex items-center gap-1 text-xs font-semibold text-[#15588e] dark:text-sky-300" aria-hidden="true">Swipe for more <ArrowRight className="h-3.5 w-3.5"/></span>
            </div>
            <div className="relative">
              <div className="flex gap-2 overflow-x-auto pb-2 pr-10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style={{scrollSnapType:"x proximity",WebkitOverflowScrolling:"touch"}} role="group" aria-label="Quick sorting, swipe horizontally for more options" data-testid="mobile-browse-sort">
            {([
              ["newest","Newest"],["price-asc","Lowest £"],["price-desc","Highest £"],["views","Popular"],["oldest","Oldest"],["az","A–Z"],["za","Z–A"]
            ] as const).map(([value,label])=><button key={value} type="button"
              onClick={()=>setSort(value)} aria-pressed={sort===value}
              className={`min-h-11 shrink-0 snap-start rounded-full border px-4 text-sm font-bold ${sort===value?"border-indigo-600 bg-indigo-600 text-white":"border-slate-300 bg-white text-slate-900 dark:border-slate-500 dark:bg-[#1b3151] dark:text-white"}`}>
              {label}
            </button>)}
              </div>
              <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 flex w-9 items-center justify-end bg-gradient-to-r from-transparent to-white dark:to-[#101d35]">
                <ArrowRight className="h-5 w-5 text-[#15588e] dark:text-sky-300"/>
              </div>
            </div>
          </div>
          {/* Top bar */}
          <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
            <div>
              <h1 className="bz-browse-results-title text-xl font-extrabold text-[#0b2243]">{pageTitle}</h1>
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{loadingListings ? "Loading listings…" : listingError ? "Listings unavailable" : results.total === null ? `Page ${currentPage} · ${filtered.length} shown` : `${results.total.toLocaleString("en-GB")} listing${results.total === 1 ? "" : "s"} · Page ${currentPage} of ${lastPage}`}</p>
            </div>
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <button type="button" onClick={()=>{setSaveOpen(v=>!v);setSaveFeedback("");setSaveSuccess(false);}}
                className="bz-browse-save inline-flex items-center gap-2 rounded-xl border border-[#cbd9e9] bg-white px-3 py-2 font-bold text-sm text-[#0b2243] hover:border-orange-500" data-testid="button-save-search">
                <Bell className="h-4 w-4"/> Save search
              </button>
              {/* Sort */}
              <div className="relative hidden sm:block">
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortKey)}
                  className="bz-browse-sort min-h-11 appearance-none border border-slate-300 rounded-xl pl-3 pr-8 py-2 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-600 cursor-pointer dark:border-slate-500 dark:bg-[#172b49] dark:text-white"
                  data-testid="select-sort"
                >
                  {SORT_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
                <ArrowUpDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
              </div>

              {/* View toggle */}
              <div className="flex border border-gray-200 rounded-xl overflow-hidden">
                <button
                  onClick={() => setView("grid")}
                  aria-label="Grid view" aria-pressed={view==="grid"}
                  className={`p-2 ${view === "grid" ? "bg-[#087bc6] text-white" : "bg-white text-gray-500 hover:bg-gray-50"} transition-colors`}
                  data-testid="button-view-grid"
                >
                  <Grid3X3 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setView("list")}
                  aria-label="List view" aria-pressed={view==="list"}
                  className={`p-2 ${view === "list" ? "bg-[#087bc6] text-white" : "bg-white text-gray-500 hover:bg-gray-50"} transition-colors`}
                  data-testid="button-view-list"
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Results */}
          {/* Active filters and saved search */}
          <div className="bz-browse-filter-feedback bg-transparent">
            <div className="pb-3">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setShowMobileFilters(true)}
                  aria-label="Open listing filters"
                  aria-expanded={showMobileFilters}
                  className="md:hidden flex items-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-medium text-gray-700 hover:border-[#4A5CE8] transition-colors"
                  data-testid="button-mobile-filters"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  Filters {activeFilterCount > 0 && <span className="w-5 h-5 rounded-full bg-[#4A5CE8] text-white text-xs font-bold flex items-center justify-center">{activeFilterCount}</span>}
                </button>
              </div>

              {saveOpen && <form onSubmit={e=>{e.preventDefault();void saveCurrentSearch();}} className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border-2 border-orange-300 bg-orange-50 p-4 text-slate-950">
                <label className="min-w-[190px] flex-1 text-sm font-bold">Search name
                  <input maxLength={80} required value={saveName} onChange={e=>setSaveName(e.target.value)} placeholder={query||"e.g. Vintage games"} className="mt-1 w-full rounded-lg border border-slate-400 bg-white px-3 py-2 font-semibold text-slate-950"/>
                </label>
                <label className="flex items-center gap-2 pb-2 text-sm font-bold">
                  <input type="checkbox" checked={saveAlert} onChange={e=>setSaveAlert(e.target.checked)}/> Alert on new matching listings
                </label>
                <button type="submit" disabled={savingSearch} className="rounded-lg bg-orange-600 px-4 py-2.5 font-black text-white disabled:opacity-50">{savingSearch?"Saving…":"Save"}</button>
              </form>}
              {saveFeedback && <div role="status" className={`mb-3 rounded-lg border p-3 text-sm font-semibold ${saveSuccess?"border-green-300 bg-green-50 text-green-900":"border-red-300 bg-red-50 text-red-900"}`}>
                {saveFeedback}{saveSuccess && <Link href="/dashboard?section=saved-searches" className="ml-2 font-black underline">View saved searches</Link>}
              </div>}
              {/* Active filter chips */}
              {activeFilterCount > 0 && (
                <div className="flex flex-wrap gap-2 mt-3">
                  {selectedCategories.map((slug) => {
                    const cat = CATEGORIES.find((c) => c.slug === slug);
                    return (
                      <span key={slug} className="flex items-center gap-1.5 bg-[#4A5CE8]/10 text-[#4A5CE8] text-xs font-semibold px-3 py-1 rounded-full">
                        {cat?.name ?? slug}
                        <button type="button" aria-label="Remove category filter" onClick={() => toggleCategory(slug)}><X className="w-3 h-3" /></button>
                      </span>
                    );
                  })}
                  {selectedSubcategories.map((slug) => {
                    let label = slug;
                    for (const cat of CATEGORIES) {
                      const sub = cat.subcategories.find((s) => s.slug === slug);
                      if (sub) { label = sub.name; break; }
                    }
                    return (
                      <span key={slug} className="flex items-center gap-1.5 bg-[#4A5CE8]/5 text-[#4A5CE8] text-xs font-medium px-3 py-1 rounded-full border border-[#4A5CE8]/20">
                        ↳ {label}
                        <button type="button" aria-label="Remove subcategory filter" onClick={() => toggleSubcategory(slug)}><X className="w-3 h-3" /></button>
                      </span>
                    );
                  })}
                  {selectedConditions.map((c) => (
                    <span key={c} className="flex items-center gap-1.5 bg-gray-100 text-gray-600 text-xs font-semibold px-3 py-1 rounded-full capitalize">
                      {c}<button type="button" aria-label="Remove condition filter" onClick={() => toggleCondition(c)}><X className="w-3 h-3" /></button>
                    </span>
                  ))}
                  {(minPrice || maxPrice) && (
                    <span className="flex items-center gap-1.5 bg-gray-100 text-gray-600 text-xs font-semibold px-3 py-1 rounded-full">
                      £{minPrice || "0"} – £{maxPrice || "∞"}
                      <button type="button" aria-label="Remove price filter" onClick={() => { setMinPrice(""); setMaxPrice(""); }}><X className="w-3 h-3" /></button>
                    </span>
                  )}
                  {verifiedOnly && (
                    <span className="flex items-center gap-1.5 bg-emerald-50 text-emerald-600 text-xs font-semibold px-3 py-1 rounded-full">
                      <CheckCircle2 className="w-3 h-3" /> Verified Only
                      <button type="button" aria-label="Remove verified-only filter" onClick={() => setVerifiedOnly(false)}><X className="w-3 h-3" /></button>
                    </span>
                  )}
                  {shipFrom.map((f) => (
                    <span key={f} className="flex items-center gap-1.5 bg-blue-50 text-blue-700 text-xs font-semibold px-3 py-1 rounded-full">
                      From: {f}
                      <button type="button" aria-label="Remove ships-from filter" onClick={() => toggleArr(shipFrom, setShipFrom, f)}><X className="w-3 h-3" /></button>
                    </span>
                  ))}
                  {shipTo.map((t) => {
                    const label = SHIP_TO_OPTIONS.find((o) => o.id === t)?.label ?? t;
                    return (
                      <span key={t} className="flex items-center gap-1.5 bg-indigo-50 text-indigo-700 text-xs font-semibold px-3 py-1 rounded-full">
                        <Globe className="w-3 h-3" /> {label}
                        <button type="button" aria-label="Remove ships-to filter" onClick={() => toggleArr(shipTo, setShipTo, t)}><X className="w-3 h-3" /></button>
                      </span>
                    );
                  })}
                  {freeShipping && (
                    <span className="flex items-center gap-1.5 bg-emerald-50 text-emerald-700 text-xs font-semibold px-3 py-1 rounded-full">
                      <Truck className="w-3 h-3" /> Free Shipping
                      <button type="button" aria-label="Remove free-shipping filter" onClick={() => setFreeShipping(false)}><X className="w-3 h-3" /></button>
                    </span>
                  )}
                  {minRating !== null && (
                    <span className="flex items-center gap-1.5 bg-amber-50 text-amber-700 text-xs font-semibold px-3 py-1 rounded-full">
                      <Star className="w-3 h-3 fill-current" /> {minRating}+ stars
                      <button type="button" aria-label="Remove rating filter" onClick={() => setMinRating(null)}><X className="w-3 h-3" /></button>
                    </span>
                  )}
                  {listedWithin !== "any" && (
                    <span className="flex items-center gap-1.5 bg-gray-100 text-gray-600 text-xs font-semibold px-3 py-1 rounded-full">
                      {{ today: "Today", week: "Last 7 days", month: "Last 30 days" }[listedWithin]}
                      <button type="button" aria-label="Remove date filter" onClick={() => setListedWithin("any")}><X className="w-3 h-3" /></button>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {delayedLoading ? (
            <div role="status" aria-label="Loading listings" className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">{Array.from({ length: 8 }, (_, i) => <div key={i} className="animate-pulse rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800"><div className="aspect-square rounded-lg bg-slate-200 dark:bg-slate-700" /><div className="mt-3 h-4 w-4/5 rounded bg-slate-200 dark:bg-slate-700" /><div className="mt-2 h-4 w-1/3 rounded bg-slate-200 dark:bg-slate-700" /></div>)}</div>
          ) : listingError ? (
            <div role="alert" className="bg-white rounded-2xl border border-orange-100 py-16 px-6 text-center">
              <h3 className="text-lg font-bold text-gray-800 mb-2">Listings couldn’t load</h3>
              <p className="text-sm text-gray-500 mb-6">{listingError}</p>
              <button onClick={() => setLoadAttempt((attempt) => attempt + 1)} className="px-6 py-2.5 rounded-xl bg-[#4A5CE8] text-white text-sm font-semibold">Try again</button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="bg-white rounded-2xl border border-gray-100 py-20 flex flex-col items-center text-center">
              <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mb-4">
                <Search className="w-8 h-8 text-gray-300" />
              </div>
              <h3 className="text-lg font-bold text-gray-800 mb-2">No listings found</h3>
              <p className="text-sm text-gray-400 mb-6">{collection==="eco"?"No eco-labelled listings yet. Sellers can mark new products as eco-friendly when listing.":collection==="deals"?"No actively promoted listings match these filters right now.":"Try adjusting your search or filters"}</p>
              <button
                onClick={clearAll}
                className="px-6 py-2.5 rounded-xl bg-[#4A5CE8] text-white text-sm font-semibold hover:opacity-90 transition-opacity"
              >
                Clear all filters
              </button>
            </div>
          ) : (
            <div className={view === "grid"
              ? "grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4"
              : "flex flex-col gap-3"
            }>
              {filtered.map((product, index) => {
                const listingUrl = `/listing/${product.publicId || product.id}`;
                return (
                  <motion.div key={product.id} className="bz-listing-tile relative min-w-0"
                    initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reducedMotion ? 0 : 0.22, delay: reducedMotion ? 0 : Math.min(index, 6) * 0.025 }}>
                    <Link href={listingUrl} className="bz-listing-hit-area" aria-label={`View ${product.title}`} />
                    <ProductCard product={product} listingUrl={listingUrl} view={view} promotions={product.promotions} />
                  </motion.div>
                );
              })}
            </div>
          )}
          {!loadingListings && !listingError && collection===undefined && <BrowseSponsoredListings category={selectedCategories.length===1?selectedCategories[0]:undefined} />}
          {!loadingListings && !listingError && lastPage > 1 && (
            <nav className="bz-browse-pagination" aria-label="Listing pages">
              <button type="button" disabled={currentPage===1} onClick={()=>goToPage(currentPage-1)} aria-label="Previous page">‹ <span>Previous</span></button>
              {pageNumbers.map((page, index) => (
                <span key={page} className="flex items-center gap-2">
                  {index > 0 && page - pageNumbers[index - 1] > 1 && <span aria-hidden="true">…</span>}
                  <button type="button" aria-label={`Page ${page}`} aria-current={page === currentPage ? "page" : undefined}
                    className={page === currentPage ? "active" : ""} onClick={() => goToPage(page)}>{page}</button>
                </span>
              ))}
              <button type="button" disabled={currentPage >= lastPage} onClick={()=>goToPage(currentPage+1)} aria-label="Next page"><span>Next</span> ›</button>
            </nav>
          )}

        </main>
      </div>

      {/* Mobile filter drawer */}
      <AnimatePresence>
        {showMobileFilters && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-[90] md:hidden" aria-hidden="true"
              onClick={() => setShowMobileFilters(false)}
            />
            <motion.div
              initial={reducedMotion ? false : { x: "-100%" }}
              animate={{ x: 0 }}
              exit={reducedMotion ? undefined : { x: "-100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              role="dialog" aria-modal="true" aria-label="Filter marketplace listings" className="fixed left-0 top-0 bottom-0 w-[min(360px,90vw)] bg-white dark:bg-[#101e33] z-[100] flex flex-col shadow-2xl md:hidden"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                <h2 className="font-bold text-slate-900 dark:text-white">{t("filters")} ({activeFilterCount})</h2>
                <button aria-label="Close filters" onClick={() => setShowMobileFilters(false)} className="rounded-lg p-2 text-slate-700 dark:text-slate-200">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-6">{filterPanel}</div>
              <div className="shrink-0 bg-white dark:bg-[#101e33] border-t border-slate-200 dark:border-slate-700 px-5 py-3">
                {activeFilterCount > 0 && <button type="button" onClick={clearAll} className="mb-2 w-full py-2 text-sm font-bold text-slate-800 dark:text-white underline">Reset all filters</button>}
                <button
                  onClick={() => setShowMobileFilters(false)}
                  className="w-full py-3 rounded-xl bg-[#4A5CE8] text-white font-semibold text-sm hover:opacity-90 transition-opacity"
                >
                  Show {results.total?.toLocaleString("en-GB") ?? ""} results
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AdSlot slotKey="browse_bottom" />
      <Footer />
    </div>
  );
}
