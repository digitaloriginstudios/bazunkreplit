import "./BazunkLiveStudio.css";
import { CashbackPage } from "@/pages/CashbackPage";
import { SellerAnalyticsPanel } from "@/components/SellerAnalyticsPanel";
import { SellerTrustInsights } from "@/components/SellerTrustInsights";
import { SellerPricingInsightsPanel } from "@/components/SellerPricingInsightsPanel";
import { SellerListingBulkToolbar, type SellerToolAction } from "@/components/SellerListingBulkToolbar";
import { SavedSearchesSection } from "@/components/dashboard/SavedSearchesSection";
import { DealPilotPanel } from "@/components/DealPilotPanel";
import { WatchAlertsManager } from "@/components/dashboard/WatchAlertsManager";
import { useDashboardActivity, type DashboardActivity } from "@/hooks/useDashboardActivity";
import "./../styles/dashboard-submenus-theme.css";
import "./../styles/dashboard-overview-redesign.css";
import "./../styles/credits-dashboard-redesign.css";
import { useState, useEffect, useRef } from "react";
import { useAuth as useClerkAuth, useUser as useClerkUser, useClerk } from "@clerk/react";
import { Link, useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutDashboard, Bell, ShoppingBag, BarChart2, BarChart3, Video, Heart, Search, MessageSquare,
  ArrowUp, Home as HomeIcon, Crown,
  Coins, Megaphone, User, Shield, ShieldCheck, Lock, MapPin, CreditCard, Banknote, Zap, Store,
  Tag, Eye, Plus, TrendingUp, Trophy, Gift, ChevronRight, LogOut,
  ShoppingCart, Trash2, TrendingDown, Bell as BellIcon, BellOff, ExternalLink,
  ArrowRight, CheckCheck, Check, CheckCircle, CheckCircle2, Flame, Star,
  Info, Phone, Building2, FileText, Share2, Settings, Copy, AlertTriangle,
  Globe, Edit, Pencil, Users, Package, Menu, X, Radio, Link2,
  RotateCcw, Truck, Clock, PackageCheck, XCircle, ChevronDown, Gavel, Handshake,
  MoreVertical, PauseCircle, Image as ImageIcon,
  LifeBuoy, Send, Inbox, AlertCircle, Percent, RefreshCw, ArrowDownToLine, Camera,
} from "lucide-react";
import { useCurrency, countryToCurrency } from "@/context/CurrencyContext";
import { COUNTRY_STORAGE_KEY } from "@/components/CountrySetupModal";
import { useAuth } from "@/context/AuthContext";
import { useRawSettings } from "@/context/SiteSettingsContext";
import { isFeatureEnabled } from "@/components/FeatureGate";
import { useWatchlist, getCurrentPrice } from "@/context/WatchlistContext";
import { useCart } from "@/context/CartContext";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { useLiveStream } from "@/context/LiveStreamContext";
import { PLATFORM_META, type LivePlatform } from "@/data/livestreams";
import { LiveKitBroadcaster } from "@/components/LiveKitBroadcaster";
import { LiveChat } from "@/components/LiveChat";
import { ALL_PRODUCTS } from "@/data/products";

import { DashboardSetupProgress } from "@/components/DashboardSetupProgress";
import { StoreToolkit } from "@/components/StoreToolkit";
import { SellerSales } from "@/components/SellerSales";
import { SellerShipping } from "@/components/SellerShipping";
import { SellerBundleSettings } from "@/components/SellerBundleSettings";
import { ReviewModal } from "@/components/ReviewModal";
import { CATEGORIES as SITE_CATEGORIES } from "@/data/categories";

import tshirtImage from "/tshirt.png";
import macbookImage from "/macbook.png";
import ps5Image from "/ps5.png";

type SidebarSubItem = { id: string; label: string; icon: React.ElementType; iconBg: string };
type SidebarCategory = {
  id: string; label: string; icon: React.ElementType;
  gradient: string; bg: string; items: SidebarSubItem[];
};

// Dashboard rail entries that are full pages, not inline dashboard sections.
// Both desktop flyout and mobile accordion MUST use the same navigation.
const DASHBOARD_PAGE_ROUTES: Record<string, string> = {
  "open-importers": "/importers",
  importers: "/importers",
};

const SIDEBAR_CATEGORIES: SidebarCategory[] = [
  {
    id: "overview", label: "Overview", icon: LayoutDashboard,
    gradient: "from-[#3B4FD8] to-[#4A5CE8]", bg: "bg-[#3B4FD8]", items: [],
  },
  {
    id: "store", label: "Store", icon: Store,
    gradient: "from-[#F26B21] to-orange-400", bg: "bg-[#F26B21]",
    items: [
      { id: "my-store", label: "My Store", icon: Store, iconBg: "bg-[#F26B21]" },
      { id: "store-settings", label: "Store Settings", icon: Settings, iconBg: "bg-[#F26B21]" },
    ],
  },
  {
    id: "buying", label: "Buying", icon: ShoppingCart,
    gradient: "from-[#4A5CE8] to-indigo-500", bg: "bg-[#4A5CE8]",
    items: [
      { id: "orders",         label: "Orders",        icon: ShoppingBag, iconBg: "bg-[#4A5CE8]"     },
      { id: "my-bids",        label: "My Bids",       icon: TrendingUp,  iconBg: "bg-[#4A5CE8]"     },
      { id: "offers",         label: "My Offers",     icon: Handshake,   iconBg: "bg-emerald-600"    },
      { id: "watchlist",      label: "Watchlist",     icon: Heart,       iconBg: "bg-amber-500"      },
      { id: "saved-searches", label: "Saved Searches",icon: Search,      iconBg: "bg-sky-500"        },
      { id: "deal-pilot", label: "DealPilot", icon: Search, iconBg: "bg-violet-600" },
    ],
  },
  {
    id: "selling", label: "Selling", icon: Store,
    gradient: "from-[#F26B21] to-orange-400", bg: "bg-[#F26B21]",
    items: [
      { id: "my-listings",   label: "My Listings",   icon: Package,   iconBg: "bg-[#F26B21]" },
      { id: "sales",         label: "Sales",         icon: BarChart2, iconBg: "bg-[#F26B21]" },
      { id: "seller-analytics", label: "Analytics", icon: TrendingUp, iconBg: "bg-orange-600" },
      { id: "shipping-centre", label: "Shipping", icon: Truck, iconBg: "bg-[#4A5CE8]" },
      { id: "my-auctions",   label: "My Auctions",   icon: Gavel,     iconBg: "bg-[#F26B21]" },
      { id: "my-flash-sales",label: "Flash Sales",   icon: Zap,       iconBg: "bg-[#F26B21]" },
      { id: "auto-accept",   label: "Auto-Accept",   icon: Zap,       iconBg: "bg-amber-500"  },
      { id: "go-live",       label: "Go Live",       icon: Radio,     iconBg: "bg-red-500"    },
    ],
  },
  {
    id: "finance", label: "Finance", icon: CreditCard,
    gradient: "from-emerald-500 to-teal-500", bg: "bg-emerald-500",
    items: [
      { id: "cashback",       label: "Cashback",       icon: Gift,      iconBg: "bg-emerald-500" },
      { id: "credits",        label: "Credits",        icon: Coins,     iconBg: "bg-emerald-500" },
      { id: "seller-payouts", label: "Seller Payouts", icon: Banknote,  iconBg: "bg-emerald-600" },
      { id: "payment-cards",  label: "Payment Cards",  icon: CreditCard,iconBg: "bg-[#4A5CE8]"   },
      { id: "promotions",     label: "Promotions",     icon: Megaphone, iconBg: "bg-rose-500"    },
    ],
  },
  {
    id: "account", label: "Account", icon: User,
    gradient: "from-sky-500 to-blue-500", bg: "bg-sky-500",
    items: [
      { id: "profile",      label: "Profile",      icon: User,        iconBg: "bg-sky-500"   },
      { id: "security",     label: "Security",     icon: Shield,      iconBg: "bg-slate-500" },
      { id: "verification", label: "Verification", icon: ShieldCheck, iconBg: "bg-[#4A5CE8]" },
      { id: "addresses",    label: "Addresses",    icon: MapPin,      iconBg: "bg-teal-500"  },
    ],
  },
  {
    id: "support", label: "Support", icon: LifeBuoy,
    gradient: "from-rose-500 to-pink-500", bg: "bg-rose-500",
    items: [
      { id: "buyer-protection", label: "Buyer Protection", icon: ShieldCheck, iconBg: "bg-emerald-500" },
      { id: "disputes",         label: "Disputes",         icon: Shield,      iconBg: "bg-rose-500"    },
      { id: "returns",          label: "Returns",          icon: RotateCcw,   iconBg: "bg-amber-500"   },
      { id: "support-tickets",  label: "Support",          icon: LifeBuoy,    iconBg: "bg-[#4A5CE8]"  },
    ],
  },
];


const RECENT_ACTIVITY: { id: number; title: string; price: number; date: string }[] = [];

const MOCK_NOTIFICATIONS: { id: number; icon: React.ElementType; iconBg: string; iconColor: string; title: string; desc: string; time: string; unread: boolean }[] = [];

type TrackingStep = { label: string; detail: string; done: boolean; active: boolean };
type MockOrder = {
  id: string; title: string; price: number; date: string;
  status: string; statusColor: string; seller: string; image: string;
  trackingNumber?: string; carrier?: string; estimatedDelivery?: string;
  address?: string; trackingStep: number;
  rawStatus?: string; reviewRating?: number | null;
  trackingStatus?: string; trackingLastEvent?: string; trackingUpdatedAt?: string; trackingHistory?: any[];
};
type MockReturn = {
  id: string; orderId: string; title: string; price: number;
  status: string; statusColor: string; reason: string; condition: string;
  description: string; date: string; image: string;
  adminNotes?: string; refundAmount?: string; returnTracking?: string;
};

const ORDER_STATUS_UI: Record<string, { label: string; color: string; step: number }> = {
  pending:          { label: "Pending",          color: "bg-amber-100 text-amber-700",  step: 0 },
  confirmed:        { label: "Processing",       color: "bg-blue-100 text-blue-700",    step: 2 },
  preparing:        { label: "Processing",       color: "bg-blue-100 text-blue-700",    step: 2 },
  shipped:          { label: "In Transit",       color: "bg-indigo-100 text-indigo-700", step: 3 },
  out_for_delivery: { label: "Out for Delivery", color: "bg-purple-100 text-purple-700", step: 4 },
  delivered:        { label: "Delivered",        color: "bg-green-100 text-green-700",  step: 6 },
  cancelled:        { label: "Cancelled",        color: "bg-red-100 text-red-700",      step: 0 },
};

const ORDER_IMAGE_PLACEHOLDER =
  "data:image/svg+xml;utf8," +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#f3f4f6"/></svg>');

function toDashboardOrder(o: any): MockOrder {
  const ui = ORDER_STATUS_UI[String(o.status)] ?? ORDER_STATUS_UI.pending;
  return {
    id: String(o.id),
    title: String(o.item_title ?? "Item"),
    price: Number(o.price ?? 0),
    date: o.created_at
      ? new Date(o.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
      : "",
    status: ui.label,
    statusColor: ui.color,
    // Show only the first part of the seller's email, never the whole address
    seller: o.seller_email ? String(o.seller_email).split("@")[0] : "Seller",
    image: o.item_image ? String(o.item_image) : ORDER_IMAGE_PLACEHOLDER,
    trackingNumber: o.tracking_number ?? undefined,
    carrier: o.carrier ?? undefined,
    estimatedDelivery: o.estimated_delivery ?? undefined,
    address: o.address ?? undefined,
    trackingStep: ui.step,
    rawStatus: String(o.status),
    reviewRating: o.my_review_rating ?? null,
    trackingStatus: o.tracking_status ?? undefined,
    trackingLastEvent: o.tracking_last_event ?? undefined,
    trackingUpdatedAt: o.tracking_updated_at ?? undefined,
    trackingHistory: Array.isArray(o.tracking_history) ? o.tracking_history : [],
  };
}

function getTrackingSteps(step: number): TrackingStep[] {
  const steps = [
    { label: "Order Placed",        detail: "Your order has been received" },
    { label: "Payment Confirmed",   detail: "Payment verified by the platform" },
    { label: "Seller Preparing",    detail: "Seller is packing your item" },
    { label: "Shipped",             detail: "Your parcel is on its way" },
    { label: "Out for Delivery",    detail: "With your local courier" },
    { label: "Delivered",           detail: "Package delivered — enjoy!" },
  ];
  return steps.map((s, i) => ({ ...s, done: i < step, active: i === step }));
}

const MOCK_ORDERS_DATA: MockOrder[] = [];

const MOCK_RETURNS_DATA: MockReturn[] = [];

const MOCK_ORDERS: MockOrder[] = MOCK_ORDERS_DATA;

const MOCK_SALES: { id: string; title: string; price: number; date: string; status: string; statusColor: string; buyer: string; image: string; fee: number }[] = [];


function BuyerProtectionDashSection() {
  const [, setLocation] = useLocation();
  return (
    <div className="bz-protection-bright flex-1 p-5 space-y-4">
      <div>
        <h2 className="text-2xl font-black text-gray-900">Buyer Protection</h2>
        <p className="text-gray-500 text-sm mt-1">Every purchase on Bazunk is fully covered.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {[
          { icon: Clock,    color: "bg-emerald-500", label: "48h Dispute Resolution",    desc: "Fast resolution by our UK team" },
          { icon: RotateCcw,color: "bg-amber-500",   label: "30-Day Returns",            desc: "Change your mind? No problem" },
        ].map(({ icon: Icon, color, label, desc }) => (
          <div key={label} className="bg-white rounded-2xl border border-gray-100 p-5 flex flex-col gap-3 shadow-sm">
            <div className={`w-10 h-10 rounded-xl ${color} flex items-center justify-center`}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="font-bold text-gray-900 text-sm">{label}</p>
              <p className="text-xs text-gray-400 mt-0.5">{desc}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm space-y-4">
        <h3 className="font-black text-gray-900">You're Protected Against</h3>
        {[
          { title: "Item Not Received",   desc: "Full refund if your order never arrives." },
          { title: "Not As Described",    desc: "Return and full refund if the item differs from the listing." },
          { title: "Counterfeit Items",   desc: "Zero tolerance — instant refund, no return needed." },
          { title: "Seller Disappeared",  desc: "We intervene immediately and refund you in full." },
        ].map(({ title, desc }) => (
          <div key={title} className="flex items-start gap-3">
            <div className="w-5 h-5 rounded-full bg-emerald-100 flex items-center justify-center flex-shrink-0 mt-0.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            </div>
            <div>
              <p className="text-sm font-semibold text-gray-900">{title}</p>
              <p className="text-xs text-gray-400 mt-0.5">{desc}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="bg-emerald-50 rounded-2xl border border-emerald-100 p-6 text-center space-y-4">
        <p className="font-bold text-gray-900">Need help with an order?</p>
        <p className="text-sm text-gray-500">Our UK-based support team is here 7 days a week.</p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            onClick={() => setLocation("/dashboard?section=disputes")}
            className="bg-[#F26B21] text-white font-bold px-6 py-2.5 rounded-full hover:bg-[#e05a10] transition-colors text-sm"
          >
            Open a Dispute
          </button>
          <button
            onClick={() => setLocation("/support")}
            className="bg-white border border-gray-200 text-gray-700 font-semibold px-6 py-2.5 rounded-full hover:border-[#4A5CE8] hover:text-[#4A5CE8] transition-colors text-sm"
          >
            Contact Support
          </button>
        </div>
        <Link href="/buyer-protection" className="inline-flex items-center gap-1.5 text-sm text-[#4A5CE8] font-medium hover:underline mt-1">
          View full policy <ChevronRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    </div>
  );
}

function EmptySection({ label }: { label: string }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center py-20 text-gray-400">
      <p className="text-lg font-medium">{label}</p>
      <p className="text-sm mt-1">Nothing here yet</p>
    </div>
  );
}

function OffersSection() {
  const [tab, setTab] = useState<"received" | "sent">("received");
  return (
    <div className="flex-1 p-6 space-y-6 max-w-3xl">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-black text-gray-900">My Offers</h2>
        <p className="text-sm text-gray-400 mt-1">Track offers you've made and received from buyers</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-1 bg-gray-100 rounded-xl w-fit">
        {(["received", "sent"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-5 py-2 rounded-lg text-sm font-bold transition-all ${
              tab === t
                ? "bg-white text-gray-900 shadow-sm"
                : "text-gray-400 hover:text-gray-600"
            }`}
          >
            {t === "received" ? "Received" : "Sent"}
          </button>
        ))}
      </div>

      {/* Empty state */}
      <div className="rounded-2xl border-2 border-dashed border-gray-200 bg-gray-50 flex flex-col items-center justify-center py-16 px-8 text-center">
        <div className="w-14 h-14 rounded-2xl bg-emerald-100 flex items-center justify-center mb-4">
          <Handshake className="w-7 h-7 text-emerald-600" />
        </div>
        <p className="font-black text-gray-800 text-lg mb-1">
          {tab === "received" ? "No offers received yet" : "You haven't made any offers"}
        </p>
        <p className="text-sm text-gray-400 max-w-xs mb-6">
          {tab === "received"
            ? "When buyers make an offer on your listings it will appear here."
            : "Browse listings and make an offer — negotiate the best price directly."}
        </p>
        <Link
          href={tab === "received" ? "/sell/direct" : "/browse"}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 transition-colors"
        >
          {tab === "received" ? (
            <><Tag className="w-4 h-4" /> Create a Listing</>
          ) : (
            <><Search className="w-4 h-4" /> Browse Listings</>
          )}
        </Link>
      </div>

      {/* Info tip */}
      <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-blue-50 border border-blue-100">
        <Info className="w-4 h-4 text-blue-400 flex-shrink-0 mt-0.5" />
        <p className="text-xs text-blue-600">
          <span className="font-bold">Tip:</span> Enable Auto-Accept Offers in your dashboard to automatically approve offers above a set price — saving you time and closing deals faster.
        </p>
      </div>
    </div>
  );
}

type ExtraCat = { category: string; subcategory: string };
type StoredListing = { id: number; publicId?: string | null; title: string; price: number; views: number; watchers: number; image: string; status: string; description?: string; condition?: string; category?: string; subcategory?: string; extraCategories?: string; sellerEmail?: string; specifications?: string; createdAt?: string };

async function fetchMyListings(email: string, getToken: () => Promise<string | null>): Promise<StoredListing[]> {
  if (!email) return [];
  try {
    const token = await getToken();
    if (!token) return [];
    const res = await fetch(`/api/listings/mine?email=${encodeURIComponent(email)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    if (!res.ok) return [];
    const data: Array<{ id: number; publicId?: string | null; title: string; price: string; views: number; watchers: number; image: string | null; status: string; description?: string; condition?: string; category?: string; subcategory?: string; extraCategories?: string; seller_email?: string; sellerEmail?: string; specifications?: string; createdAt?: string }> = await res.json();
    return data.map((l) => ({
      id: l.id,
      publicId: l.publicId ?? null,
      title: l.title,
      price: parseFloat(l.price),
      views: l.views,
      watchers: l.watchers,
      image: l.image ?? "",
      status: l.status,
      description: l.description ?? "",
      condition: l.condition ?? "good",
      category: l.category ?? "",
      subcategory: l.subcategory ?? "",
      extraCategories: l.extraCategories ?? "",
      sellerEmail: l.seller_email ?? l.sellerEmail,
      specifications: l.specifications ?? "",
      createdAt: l.createdAt,
    }));
  } catch { return []; }
}

// ── Listing Actions: dropdown menu + revise modal + promote modal ─────────────
const LISTING_CONDITIONS = ["brand-new", "like-new", "good", "fair", "poor"];

function findCategoryTop(val: string): string {
  if (!val) return SITE_CATEGORIES[0]?.slug ?? "";
  if (SITE_CATEGORIES.find(c => c.slug === val)) return val;
  const parent = SITE_CATEGORIES.find(c => c.subcategories.some(s => s.slug === val));
  return parent?.slug ?? SITE_CATEGORIES[0]?.slug ?? "";
}

function ListingActions({ listing, userEmail, onUpdated, onDeleted, onCreated }: {
  listing: StoredListing;
  userEmail: string;
  onUpdated: (updated: StoredListing) => void;
  onDeleted: (id: number) => void;
  onCreated?: () => void;
}) {
  const { getToken } = useClerkAuth();
  const [listingError, setListingError] = useState("");
  const [listingSuccess, setListingSuccess] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [reviseOpen, setReviseOpen] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [draft, setDraft] = useState({ title: "", price: "", description: "", condition: "good", category: "", categoryTop: "", image: "", extraCategories: [] as ExtraCat[] });
  const [addingExtraCat, setAddingExtraCat] = useState(false);
  const [newExtraCatTop, setNewExtraCatTop] = useState("");
  const [newExtraCatSub, setNewExtraCatSub] = useState("");
  const [saving, setSaving] = useState(false);
  const [promoting, setPromoting] = useState<string | null>(null);
  const [promoteResult, setPromoteResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handle(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [menuOpen]);

  function openRevise() {
    const catVal = listing.category ?? "";
    const catTop = findCategoryTop(catVal);
    let extraCategories: ExtraCat[] = [];
    try { extraCategories = listing.extraCategories ? JSON.parse(listing.extraCategories) : []; } catch { /* ignore */ }
    setDraft({
      title: listing.title,
      price: String(listing.price),
      description: listing.description ?? "",
      condition: listing.condition ?? "good",
      category: catVal,
      categoryTop: catTop,
      image: listing.image ?? "",
      extraCategories,
    });
    setAddingExtraCat(false);
    setNewExtraCatTop("");
    setNewExtraCatSub("");
    setMenuOpen(false);
    setListingError("");
    setReviseOpen(true);
  }

  async function updateListing(body: Record<string,unknown>) {
    const token = await getToken();
    if (!token) throw new Error("Please sign in again to edit this listing");
    const res = await fetch(`/api/listings/${listing.id}?email=${encodeURIComponent(userEmail)}`, {
      method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || "Could not update listing");
    return data;
  }

  async function handleSave() {
    setSaving(true); setListingError("");
    try {
      const u = await updateListing({ title: draft.title, price: draft.price,
        description: draft.description, condition: draft.condition,
        category: draft.categoryTop, subcategory: draft.category,
        image: draft.image, extra_categories: draft.extraCategories });
      onUpdated({ ...listing, title: u.title, price: parseFloat(u.price), description: u.description,
        condition: u.condition, category: u.category, subcategory: u.subcategory,
        extraCategories: u.extraCategories, image: u.image ?? "" });
      setReviseOpen(false);
    } catch (err) { setListingError(err instanceof Error ? err.message : "Could not save changes"); }
    finally { setSaving(false); }
  }

  async function handleSellerAction(action: SellerToolAction) {
    setMenuOpen(false);setListingError("");setListingSuccess("");
    try {
      if(["duplicate","relist"].includes(action) &&
        !window.confirm(action==="duplicate" ? "Create an editable draft copy of this listing?" : "Create a new live listing from this item? The original will remain unchanged."))return;
      const token=await getToken();
      if(!token)throw new Error("Sign in again to manage your listings");
      const res=await fetch("/api/listings/seller-tools",{
        method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},
        body:JSON.stringify({action,ids:[listing.id]})
      });
      const data=await res.json().catch(()=>({}));
      if(!res.ok || !Array.isArray(data.updated) || !data.updated.length){
        throw new Error(data.failures?.[0]?.error||data.error||"Could not update listing");
      }
      if(action==="duplicate"||action==="relist"){
        if(onCreated)onCreated();else window.location.reload();
      }else{
        onUpdated({...listing,status:data.updated[0].status??listing.status});
        setListingSuccess(action==="renew"?"Listing renewed and moved to newest results":action==="pause"?"Listing paused":"Listing activated");
      }
    }catch(err){setListingError(err instanceof Error?err.message:"Listing action failed");}
  }

  async function handleSuspend() {
    return handleSellerAction(listing.status==="active"?"pause":"resume");
  }

  async function handleDelete() {
    setMenuOpen(false);
    if (!confirm("Delete this listing? This cannot be undone.")) return;
    setListingError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Please sign in again to delete listings");
      const res = await fetch(`/api/listings/${listing.id}?email=${encodeURIComponent(userEmail)}`, {
        method: "DELETE", headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Could not delete listing");
      }
      onDeleted(listing.id);
    } catch (err) { setListingError(err instanceof Error ? err.message : "Could not delete listing"); }
  }

  async function handlePromote(type: string) {
    setPromoting(type);
    setPromoteResult(null);
    try {
      const res = await fetch("/api/promotions/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: userEmail, type, listingId: listing.id }),
      });
      const data = await res.json();
      if (res.ok) {
        setPromoteResult({ ok: true, msg: `Promotion applied! ${Math.round(data.creditsSpent * 100)} credits deducted.` });
      } else if (res.status === 402) {
        const needed = Math.round(data.required * 100);
        const have = Math.round(data.balance * 100);
        setPromoteResult({ ok: false, msg: `Not enough credits — need ${needed}, you have ${have}.` });
      } else {
        setPromoteResult({ ok: false, msg: data.error ?? "Something went wrong." });
      }
    } catch {
      setPromoteResult({ ok: false, msg: "Network error — please try again." });
    } finally {
      setPromoting(null);
    }
  }

  return (
    <>
      {listingSuccess && !reviseOpen && <p role="status" className="max-w-xs rounded-lg border border-emerald-300 bg-emerald-50 p-2 text-xs font-semibold text-emerald-800">{listingSuccess}</p>}
      {listingError && !reviseOpen && <div role="alert" className="max-w-xs rounded-lg border border-red-300 bg-red-50 p-2 text-xs font-semibold text-red-800">{listingError}</div>}
      <div ref={menuRef} className="relative flex-shrink-0">
        <button
          onClick={() => setMenuOpen((o) => !o)}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
          title="Manage listing"
        >
          <MoreVertical className="w-4 h-4" />
        </button>
        <AnimatePresence>
          {menuOpen && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: -4 }}
              transition={{ duration: 0.12 }}
              className="absolute right-0 top-9 z-50 bg-white rounded-xl border border-gray-100 shadow-xl py-1.5 min-w-[176px]"
            >
              <button onClick={openRevise} className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors">
                <Pencil className="w-3.5 h-3.5 text-[#4A5CE8]" /> Revise Listing
              </button>
              {listing.status === "active" && <Link href={`/trust-proof?listing=${listing.id}`} onClick={() => setMenuOpen(false)} className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-sm font-bold text-indigo-700 hover:bg-indigo-50"><ShieldCheck className="h-4 w-4"/> TrustProof evidence</Link>}
              <button onClick={() => { setMenuOpen(false); setPromoteOpen(true); }} className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors">
                <TrendingUp className="w-3.5 h-3.5 text-[#F26B21]" /> Promote Listing
              </button>
              {listing.status !== "sold" && <button onClick={handleSuspend} className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-gray-800 hover:bg-gray-50 transition-colors">
                <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                {listing.status === "active" ? "Pause listing" : listing.status === "draft" ? "Publish draft" : "Resume listing"}
              </button>}
              {listing.status === "active" && <button onClick={() => void handleSellerAction("renew")} className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-gray-800 hover:bg-gray-50">
                <RefreshCw className="w-3.5 h-3.5 text-blue-600"/> Renew listing
              </button>}
              <button onClick={() => void handleSellerAction("duplicate")} className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-gray-800 hover:bg-gray-50">
                <Copy className="w-3.5 h-3.5 text-blue-600"/> Duplicate as draft
              </button>
              {["sold","inactive","suspended"].includes(listing.status) && <button onClick={() => void handleSellerAction("relist")} className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-gray-800 hover:bg-gray-50">
                <RotateCcw className="w-3.5 h-3.5 text-orange-600"/> Relist as new
              </button>}
              <div className="h-px bg-gray-100 mx-3 my-1" />
              <button onClick={handleDelete} className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-red-500 hover:bg-red-50 transition-colors">
                <Trash2 className="w-3.5 h-3.5" /> Delete Listing
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ── Revise Modal ── */}
      <AnimatePresence>
        {reviseOpen && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[60] flex items-center justify-center p-4"
            onClick={(e) => { if (e.target === e.currentTarget) setReviseOpen(false); }}
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: 20 }}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-lg flex flex-col max-h-[90vh]"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 flex-shrink-0">
                <div>
                  <h3 className="font-bold text-gray-900 text-base">Revise Listing</h3>
                  {listing.publicId && <p className="text-xs text-gray-400 mt-0.5 font-mono">{listing.publicId}</p>}
                </div>
                <button onClick={() => setReviseOpen(false)} className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center hover:bg-gray-200 transition-colors">
                  <X className="w-4 h-4 text-gray-500" />
                </button>
              </div>

              {listingError && <div role="alert" className="mx-6 mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-bold text-red-800">{listingError}</div>}
              {/* Scrollable body */}
              <div className="overflow-y-auto flex-1 px-6 py-5 space-y-4">
                {/* Photo */}
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-2 block">Photo</label>
                  <div className="flex gap-3 items-center">
                    <div className="w-20 h-20 rounded-xl border-2 border-dashed border-gray-200 flex items-center justify-center overflow-hidden flex-shrink-0 bg-gray-50">
                      {draft.image
                        ? <img src={draft.image} alt="" className="w-full h-full object-contain p-1" />
                        : <ImageIcon className="w-6 h-6 text-gray-300" />}
                    </div>
                    <label className="flex-1 cursor-pointer">
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => setDraft((d) => ({ ...d, image: reader.result as string }));
                        reader.readAsDataURL(file);
                      }} />
                      <div className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-gray-500 hover:border-[#4A5CE8] hover:text-[#4A5CE8] transition-colors text-center">
                        {draft.image ? "Change photo" : "Upload photo"}
                      </div>
                    </label>
                    {draft.image && (
                      <button onClick={() => setDraft((d) => ({ ...d, image: "" }))} className="text-xs text-red-400 hover:text-red-600 font-medium transition-colors flex-shrink-0">
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                {/* Title */}
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1 block">Title</label>
                  <input
                    value={draft.title}
                    onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                    placeholder="What are you selling?"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30 focus:border-[#4A5CE8]"
                  />
                </div>

                {/* Price + Condition */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-gray-600 mb-1 block">Price</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm font-bold pointer-events-none">£</span>
                      <input
                        type="number" min="0" step="0.01"
                        value={draft.price}
                        onChange={(e) => setDraft((d) => ({ ...d, price: e.target.value }))}
                        className="w-full border border-gray-200 rounded-xl pl-7 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30 focus:border-[#4A5CE8]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-600 mb-1 block">Condition</label>
                    <select
                      value={draft.condition}
                      onChange={(e) => setDraft((d) => ({ ...d, condition: e.target.value }))}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30 focus:border-[#4A5CE8] bg-white"
                    >
                      {LISTING_CONDITIONS.map((c) => (
                        <option key={c} value={c}>{c.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ")}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Category */}
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1 block">Category</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={draft.categoryTop}
                      onChange={(e) => {
                        const top = e.target.value;
                        const cat = SITE_CATEGORIES.find(c => c.slug === top);
                        const firstSub = cat?.subcategories[0]?.slug ?? top;
                        setDraft(d => ({ ...d, categoryTop: top, category: firstSub }));
                      }}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30 focus:border-[#4A5CE8] bg-white"
                    >
                      {SITE_CATEGORIES.map(c => (
                        <option key={c.slug} value={c.slug}>{c.name}</option>
                      ))}
                    </select>
                    {(() => {
                      const subs = SITE_CATEGORIES.find(c => c.slug === draft.categoryTop)?.subcategories ?? [];
                      if (!subs.length) return null;
                      return (
                        <select
                          value={draft.category}
                          onChange={(e) => setDraft(d => ({ ...d, category: e.target.value }))}
                          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30 focus:border-[#4A5CE8] bg-white"
                        >
                          {subs.map(s => (
                            <option key={s.slug} value={s.slug}>{s.name}</option>
                          ))}
                        </select>
                      );
                    })()}
                  </div>
                </div>

                {/* Extra categories */}
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1 block">Also list in (optional)</label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {draft.extraCategories.map((ec, i) => {
                      const catName = SITE_CATEGORIES.find(c => c.slug === ec.category)?.name ?? ec.category;
                      const subName = SITE_CATEGORIES.find(c => c.slug === ec.category)?.subcategories.find(s => s.slug === ec.subcategory)?.name;
                      return (
                        <span key={i} className="inline-flex items-center gap-1 bg-indigo-50 text-indigo-700 text-xs font-semibold px-2.5 py-1 rounded-full">
                          {catName}{subName ? ` › ${subName}` : ""}
                          <button type="button" onClick={() => setDraft(d => ({ ...d, extraCategories: d.extraCategories.filter((_, j) => j !== i) }))} className="ml-0.5 text-indigo-400 hover:text-indigo-700">×</button>
                        </span>
                      );
                    })}
                  </div>
                  {addingExtraCat ? (
                    <div className="flex items-center gap-2 flex-wrap">
                      <select value={newExtraCatTop} onChange={e => { setNewExtraCatTop(e.target.value); setNewExtraCatSub(""); }}
                        className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30">
                        <option value="">— category —</option>
                        {SITE_CATEGORIES.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}
                      </select>
                      {newExtraCatTop && (() => {
                        const subs = SITE_CATEGORIES.find(c => c.slug === newExtraCatTop)?.subcategories ?? [];
                        return subs.length > 0 ? (
                          <select value={newExtraCatSub} onChange={e => setNewExtraCatSub(e.target.value)}
                            className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30">
                            <option value="">— subcategory —</option>
                            {subs.map(s => <option key={s.slug} value={s.slug}>{s.name}</option>)}
                          </select>
                        ) : null;
                      })()}
                      <button type="button" onClick={() => {
                        if (!newExtraCatTop) return;
                        setDraft(d => ({ ...d, extraCategories: [...d.extraCategories, { category: newExtraCatTop, subcategory: newExtraCatSub }] }));
                        setNewExtraCatTop(""); setNewExtraCatSub(""); setAddingExtraCat(false);
                      }} className="px-2.5 py-1 rounded-lg bg-[#4A5CE8] text-white text-xs font-semibold hover:bg-indigo-700 transition-colors">Add</button>
                      <button type="button" onClick={() => setAddingExtraCat(false)} className="px-2.5 py-1 rounded-lg bg-gray-100 text-gray-600 text-xs font-semibold hover:bg-gray-200 transition-colors">Cancel</button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setAddingExtraCat(true)}
                      className="inline-flex items-center gap-1 text-xs text-[#4A5CE8] font-semibold hover:underline">
                      + Add another category
                    </button>
                  )}
                </div>

                {/* Description */}
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1 block">Description</label>
                  <textarea
                    rows={4}
                    value={draft.description}
                    onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                    placeholder="Describe condition, what's included, any defects…"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30 focus:border-[#4A5CE8] resize-none"
                  />
                </div>
              </div>

              {/* Footer */}
              <div className="flex gap-3 px-6 py-4 border-t border-gray-100 flex-shrink-0">
                <button
                  onClick={() => setReviseOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving || !draft.title.trim()}
                  className="flex-[2] flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#F26B21] text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-40"
                >
                  {saving ? (
                    <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Saving…</>
                  ) : (
                    <><CheckCircle2 className="w-4 h-4" /> Save &amp; Publish Changes</>
                  )}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Promote Modal ── */}
      <AnimatePresence>
        {promoteOpen && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[60] flex items-center justify-center p-4"
            onClick={(e) => { if (e.target === e.currentTarget) setPromoteOpen(false); }}
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: 20 }}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6"
            >
              <div className="flex items-center justify-between mb-5">
                <div>
                  <h3 className="font-bold text-gray-900">Promote Listing</h3>
                  <p className="text-xs text-gray-400 mt-0.5 line-clamp-1">{listing.title}</p>
                </div>
                <button onClick={() => setPromoteOpen(false)} className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center hover:bg-gray-200 transition-colors">
                  <X className="w-4 h-4 text-gray-500" />
                </button>
              </div>
              <div className="space-y-2 mb-4 max-h-[50vh] overflow-y-auto pr-1">
                {[
                  { label: "Featured Listing",     desc: "Pin to top of category for 7 days",                          price: "£2.99",  credits: "299 cr",  type: "featured",           icon: <Star        className="w-4 h-4 text-amber-500"    /> },
                  { label: "Move to Top",           desc: "Instantly move to the top of search results for 3 days",    price: "£1.49",  credits: "149 cr",  type: "move-to-top",        icon: <TrendingUp  className="w-4 h-4 text-[#4A5CE8]"     /> },
                  { label: "Urgent Badge",          desc: "Display a bold 'Urgent' badge on your listing for 3 days",  price: "£1.49",  credits: "149 cr",  type: "urgent-badge",       icon: <Zap         className="w-4 h-4 text-red-500"       /> },
                  { label: "Homepage Spotlight",    desc: "Show in homepage hero for 24 hours",                        price: "£4.99",  credits: "499 cr",  type: "spotlight",          icon: <Zap         className="w-4 h-4 text-[#F26B21]"     /> },
                  { label: "Premium Placement",     desc: "Top placement across category & search for 5 days",        price: "£3.49",  credits: "349 cr",  type: "premium-placement",  icon: <Trophy      className="w-4 h-4 text-violet-500"    /> },
                  { label: "Related Listings",      desc: "Appear in 'Featured in this Category' sidebar for 5 days", price: "£2.49",  credits: "249 cr",  type: "related-listings-5d",icon: <Users       className="w-4 h-4 text-sky-500"       /> },
                  { label: "Newsletter Feature",    desc: "Featured in our weekly newsletter & blog posts for 7 days", price: "£2.99",  credits: "299 cr",  type: "newsletter-feature", icon: <Send        className="w-4 h-4 text-violet-500"    /> },
                  { label: "Hot Seller Badge",      desc: "Add a 'Hot Seller' badge for 30 days",                     price: "£0.99",  credits: "99 cr",   type: "badge-new-listing",  icon: <Flame       className="w-4 h-4 text-orange-500"    /> },
                  { label: "Price Reduced Badge",   desc: "Add a 'Price Reduced' badge for 30 days",                  price: "£0.99",  credits: "99 cr",   type: "badge-price-reduced",icon: <Tag         className="w-4 h-4 text-red-400"       /> },
                  { label: "Best Seller Badge",     desc: "Add a 'Best Seller' badge for 30 days",                    price: "£0.99",  credits: "99 cr",   type: "badge-best-seller",  icon: <Trophy      className="w-4 h-4 text-amber-500"    /> },
                  { label: "Engagement Tools",      desc: "Enable Ask a Question, Schedule a Visit buttons for 14 days", price: "£1.79", credits: "179 cr", type: "engagement-boost",  icon: <MessageSquare className="w-4 h-4 text-cyan-500"  /> },
                ].map((opt) => (
                  <button
                    key={opt.type}
                    onClick={() => handlePromote(opt.type)}
                    disabled={promoting !== null}
                    className="w-full flex items-center gap-3 p-3 rounded-xl border border-gray-200 hover:border-[#4A5CE8] hover:bg-blue-50/40 transition-all text-left group disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <div className="w-8 h-8 rounded-lg bg-gray-50 group-hover:bg-white flex items-center justify-center flex-shrink-0 transition-colors">
                      {promoting === opt.type
                        ? <div className="w-4 h-4 border-2 border-[#4A5CE8] border-t-transparent rounded-full animate-spin" />
                        : opt.icon}
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-semibold text-gray-800">{opt.label}</p>
                      <p className="text-xs text-gray-400">{opt.desc}</p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-sm font-bold text-[#F26B21]">{opt.price}</p>
                      <p className="text-[10px] text-gray-400">{opt.credits}</p>
                    </div>
                  </button>
                ))}
              </div>
              {promoteResult && (
                <div className={`mb-3 px-3.5 py-2.5 rounded-xl text-sm font-medium ${promoteResult.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600"}`}>
                  {promoteResult.msg}
                </div>
              )}
              <p className="text-xs text-gray-400 text-center">100 credits = £1 · balance updates instantly</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

// ── My Listings Section ───────────────────────────────────────────────────────
function MyListingsSection({ userEmail }: { userEmail: string }) {
  const { getToken } = useClerkAuth();
  const [listings, setListings] = useState<StoredListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [deletingBatch, setDeletingBatch] = useState(false);
  const [bulkDeleteError,setBulkDeleteError] = useState("");
  async function reloadListings(){
    const data=await fetchMyListings(userEmail,getToken);
    setListings(data);
  }

  useEffect(() => {
    setLoading(true);
    fetchMyListings(userEmail, getToken).then((data) => { setListings(data); setLoading(false); });
  }, [userEmail, getToken]);

  async function deleteSelected() {
    if (!selectedIds.size || !window.confirm(`Delete ${selectedIds.size} selected listing(s)? This cannot be undone.`))return;
    setDeletingBatch(true);setBulkDeleteError("");
    const deleted:number[]=[];const errors:string[]=[];
    try {
      const token=await getToken();
      if(!token)throw new Error("Sign in again before deleting listings");
      for(const id of selectedIds){
        try{
          const res=await fetch(`/api/listings/${id}?email=${encodeURIComponent(userEmail)}`,{
            method:"DELETE",headers:{Authorization:`Bearer ${token}`}
          });
          const data=await res.json().catch(()=>({}));
          if(!res.ok)throw new Error(data.error||"Could not delete");
          deleted.push(id);
        }catch(e){errors.push(`#${id}: ${e instanceof Error?e.message:"Delete failed"}`);}
      }
      await reloadListings();
      setSelectedIds(prev=>new Set([...prev].filter(id=>!deleted.includes(id))));
      if(errors.length)setBulkDeleteError(errors.slice(0,3).join("; "));
    }catch(e){setBulkDeleteError(e instanceof Error?e.message:"Bulk delete failed");}
    finally{setDeletingBatch(false);}
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 flex flex-col" style={{ minHeight: 400 }}>
      <div className="p-5 border-b border-gray-100 flex items-center justify-between">
        <div>
          <h2 className="font-bold text-gray-900">My Listings</h2>
          <p className="text-xs text-gray-400 mt-0.5">{listings.length} listing{listings.length !== 1 ? "s" : ""}</p>
        </div>
        <div className="flex items-center gap-2">
          {selectedIds.size > 0 && <button onClick={deleteSelected} disabled={deletingBatch} className="px-3 py-2 rounded-xl border border-red-300 bg-red-50 text-red-700 text-sm font-bold disabled:opacity-50">{deletingBatch ? "Deleting…" : `Delete (${selectedIds.size})`}</button>}
          <Link href="/sell/snap" className="flex items-center gap-1.5 rounded-xl bg-violet-700 px-3 py-2 text-sm font-bold text-white hover:bg-violet-800">📸 Snap & Sell</Link>
          <Link href="/sell/direct" className="flex items-center gap-1.5 text-sm font-semibold text-white bg-[#F26B21] px-4 py-2 rounded-xl hover:opacity-90 transition-opacity">
          <Plus className="w-4 h-4" /> New Listing
          </Link>
        </div>
      </div>

      {listings.length > 0 && <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-700">
        <label className="mb-3 flex w-max items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <input type="checkbox" aria-label="Select all listings" className="h-4 w-4"
            checked={listings.length>0 && listings.every(l=>selectedIds.has(l.id))}
            onChange={e=>setSelectedIds(e.target.checked?new Set(listings.map(l=>l.id)):new Set())}/>
          Select all ({listings.length})
        </label>
        <SellerListingBulkToolbar selectedIds={[...selectedIds]} onFinished={reloadListings} onClear={()=>setSelectedIds(new Set())}/>
        {bulkDeleteError && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-sm font-semibold text-red-800">{bulkDeleteError}</p>}
      </div>}
      {loading ? (
        <div className="flex-1 flex items-center justify-center py-16">
          <div className="w-8 h-8 border-2 border-[#F26B21] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : listings.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-16 text-center px-6">
          <div className="w-16 h-16 rounded-2xl bg-gray-50 flex items-center justify-center mb-4">
            <Package className="w-8 h-8 text-gray-200" />
          </div>
          <p className="font-semibold text-gray-700 mb-1">No listings yet</p>
          <p className="text-sm text-gray-400 mb-5">Create your first listing and start selling today</p>
          <Link href="/sell/direct" className="px-6 py-2.5 rounded-xl bg-[#F26B21] text-white font-bold text-sm hover:opacity-90 transition-opacity">
            Create a Listing
          </Link>
        </div>
      ) : (
        <div className="divide-y divide-gray-50">
          {listings.map((listing) => {
            let source = "Bazunk";
            try {
              const specs = listing.specifications ? JSON.parse(listing.specifications) : {};
              const raw = String(specs.source ?? "").toLowerCase();
              if (raw.includes("ebay") || specs.ebay_url || specs.item_id || specs.own_ebay_item_id) source = "eBay";
              else if (raw.includes("amazon") || specs.amazon_url || specs.asin) source = "Amazon";
              else if (raw.includes("aliexpress")) source = "AliExpress";
            } catch { /* keep Bazunk */ }
            const imported = source !== "Bazunk" || (listing.publicId?.includes("-EBY-") ?? false);
            return (
            <div key={listing.id} className="flex items-center gap-4 px-5 py-4 hover:bg-gray-50/30 transition-colors group">
              <input type="checkbox" aria-label={`Select ${listing.title}`} checked={selectedIds.has(listing.id)} onChange={e => setSelectedIds(prev => { const next=new Set(prev); e.target.checked ? next.add(listing.id) : next.delete(listing.id); return next; })} className="w-4 h-4 flex-shrink-0" />
              <Link href={`/listing/${listing.publicId ?? listing.id}`} className="w-14 h-14 rounded-xl bg-gray-50 border border-gray-100 flex-shrink-0 overflow-hidden block">
                {listing.image ? (
                  <img src={listing.image} alt={listing.title} className="w-full h-full object-contain p-1.5" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Package className="w-6 h-6 text-gray-300" />
                  </div>
                )}
              </Link>
              <Link href={`/listing/${listing.publicId ?? listing.id}`} className="flex-1 min-w-0 block">
                <p className="text-sm font-semibold text-gray-800 line-clamp-1 group-hover:text-[#4A5CE8] transition-colors">{listing.title}</p>
                <div className="mt-1 flex items-center gap-2">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${imported ? "bg-blue-50 text-blue-700" : "bg-gray-100 text-gray-600"}`}>{imported ? "Imported" : "Bazunk listing"}</span>
                  <span className="text-[10px] font-semibold text-gray-500">Source: {source}</span>
                </div>
                <p className="text-xs text-gray-400 mt-0.5 flex items-center gap-3">
                  <span className="flex items-center gap-1"><Eye className="w-3 h-3" />{listing.views} views</span>
                  <span className="flex items-center gap-1"><Users className="w-3 h-3" />{listing.watchers} watching</span>
                </p>
              </Link>
              <div className="flex items-center gap-3 flex-shrink-0">
                <div className="text-right">
                  <p className="font-bold text-gray-900 text-sm">£{Number(listing.price).toFixed(2)}</p>
                  <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full mt-0.5 ${listing.status === "active" ? "bg-emerald-100 text-emerald-700" : listing.status === "suspended" ? "bg-amber-100 text-amber-700" : "bg-gray-100 text-gray-500"}`}>
                    {listing.status}
                  </span>
                </div>
                <ListingActions
                  listing={listing}
                  userEmail={userEmail}
                  onUpdated={(updated) => setListings((prev) => prev.map((l) => l.id === updated.id ? updated : l))}
                  onDeleted={(id) => setListings((prev) => prev.filter((l) => l.id !== id))}
                  onCreated={() => {void reloadListings();}}
                />
              </div>
            </div>
          )})}
        </div>
      )}
    </div>
  );
}

function OverviewContent({ user, onNavigate, recentEvents, activityLoading, activityError }: { user: { name: string; email: string; username: string; balance: number }; onNavigate: (section: string) => void; recentEvents: DashboardActivity[]; activityLoading: boolean; activityError: string }) {
  const overviewFlags = useRawSettings();
  const initial = user.name.charAt(0).toUpperCase();
  const [myListings, setMyListings] = useState<StoredListing[]>([]);
  const [overviewOrders,setOverviewOrders] = useState<{bought:number;sold:number}>({bought:0,sold:0});
  const { getToken } = useClerkAuth();
  const [referral, setReferral] = useState<any>(null);
  const [referralCopied, setReferralCopied] = useState(false);

  useEffect(() => {
    fetchMyListings(user.email, getToken).then(setMyListings);
  }, [user.email, getToken]);
  useEffect(() => {
    let cancelled=false;
    async function loadOrders(){
      try {
        const token=await getToken();
        if(!token)return;
        const headers={Authorization:`Bearer ${token}`};
        const responses=await Promise.all([
          fetch("/api/orders",{headers,cache:"no-store"}),
          fetch("/api/orders/seller",{headers,cache:"no-store"})
        ]);
        if(!responses.every(r=>r.ok))throw new Error("Orders unavailable");
        const [bought,sold]=await Promise.all(responses.map(r=>r.json()));
        if(!cancelled)setOverviewOrders({
          bought:Array.isArray(bought)?bought.filter((o:any)=>o.status!=="cancelled").length:0,
          sold:Array.isArray(sold)?sold.filter((o:any)=>!["cancelled","refunded"].includes(o.status)).length:0
        });
      }catch(e){console.warn("Could not load dashboard order totals",e);}
    }
    void loadOrders();
    return()=>{cancelled=true;};
  },[user.email,getToken]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const response = await fetch('/api/referrals/me', { headers: { Authorization: `Bearer ${token}` } });
        if (response.ok && !cancelled) setReferral(await response.json());
      } catch {
        // Referral card remains useful even if the optional stats request is unavailable.
      }
    })();
    return () => { cancelled = true; };
  }, [getToken]);

  const referralLink = referral?.code ? `${window.location.origin}/rewards/referrals?ref=${referral.code}` : '';
  const recentListingEvents = myListings.filter(l=>l.createdAt).slice(0,12).map(l=>({
    id:`listing:${l.id}`, type:"listing" as const, title:"Listing created",
    desc:l.title, time:l.createdAt!, unread:false,
    href:l.status==="active" ? `/listing/${l.publicId||l.id}` : "/dashboard?section=my-listings"
  }));
  const recentActivity = [...recentEvents, ...recentListingEvents]
    .sort((a,b)=>new Date(b.time).getTime()-new Date(a.time).getTime()).slice(0,12);
  const copyReferralLink = async () => {
    if (!referralLink) return;
    await navigator.clipboard.writeText(referralLink);
    setReferralCopied(true);
    window.setTimeout(() => setReferralCopied(false), 1800);
  };

  return (
    <div className="bazunk-overview-v2 flex-1 p-4 sm:p-6 space-y-6">
      <div className="bz-arcade-heading">
        <div className="bz-arcade-title">
          <h1>My Dashboard</h1>
          <p>Welcome back, <strong>{user.name?.split(" ")[0] || user.username || "Seller"}</strong> 👋</p>
        </div>
        <div className="bz-arcade-actions">
          {isFeatureEnabled(overviewFlags, "quick_sell") && <Link href="/sell/direct" className="bz-arcade-action bz-arcade-blue"><Plus size={19}/> List an Item</Link>}
          {isFeatureEnabled(overviewFlags, "live") && <button type="button" onClick={() => onNavigate("go-live")} className="bz-arcade-action bz-arcade-red"><Radio size={19}/> Go Live</button>}
          {isFeatureEnabled(overviewFlags, "auctions") && <button type="button" onClick={() => onNavigate("my-auctions")} className="bz-arcade-action bz-arcade-orange"><Gavel size={19}/> Start an Auction</button>}
          {isFeatureEnabled(overviewFlags, "flash_sales") && <button type="button" onClick={() => onNavigate("my-flash-sales")} className="bz-arcade-action bz-arcade-light"><Zap size={19}/> Flash Deals</button>}
        </div>
      </div>
      {/* Stats row */}
      <div className="overview-stat-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {/* User card */}
        <div className="overview-stat-tile bg-white rounded-2xl border border-gray-100 p-4 flex flex-col items-center gap-2 text-center">
          <div className="w-12 h-12 rounded-full bg-[#3B4FD8] flex items-center justify-center text-white font-bold text-lg">
            {initial}
          </div>
          <div>
            <p className="font-semibold text-gray-900 text-sm">{user.username}</p>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-200">Seller account</p>
          </div>
        </div>

        {/* My Orders */}
        <div className="overview-stat-tile bg-white rounded-2xl border border-gray-100 p-4">
          <p className="text-xs text-gray-400 mb-1">My Orders</p>
          <p className="text-2xl font-bold text-gray-900">{overviewOrders.bought}</p>
          <p className="text-xs text-gray-400 mt-1">As buyer</p>
          <div className="mt-2 flex justify-end">
            <div className="w-9 h-9 rounded-lg bg-[#4A5CE8] flex items-center justify-center shadow-sm">
              <ShoppingCart className="w-4 h-4 text-white" />
            </div>
          </div>
        </div>

        {/* Credit Balance — highlighted */}
        <div className="overview-stat-tile overview-credit-tile bg-gradient-to-br from-[#3B4FD8] to-[#1E3A8A] rounded-2xl p-4 text-white">
          <p className="text-xs text-blue-200 mb-1">Credit Balance</p>
          <p className="text-2xl font-bold">£{user.balance.toFixed(2)}</p>
          <p className="text-xs text-blue-300 mt-1">Ready to use</p>
          <div className="mt-2 flex justify-end">
            <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center">
              <Coins className="w-4 h-4 text-white" />
            </div>
          </div>
        </div>

        {/* Active Listings */}
        <div className="bg-white rounded-2xl border border-gray-100 p-4">
          <p className="text-xs text-gray-400 mb-1">Active Listings</p>
          <p className="text-2xl font-bold text-gray-900">{myListings.length}</p>
          <p className="text-xs text-gray-400 mt-1">{myListings.length === 0 ? "No listings yet" : `${myListings.length} active`}</p>
          <div className="mt-2 flex justify-end">
            <div className="w-9 h-9 rounded-lg bg-[#F26B21] flex items-center justify-center shadow-sm">
              <Tag className="w-4 h-4 text-white" />
            </div>
          </div>
        </div>

        {/* Sales */}
        <div className="bg-white rounded-2xl border border-gray-100 p-4">
          <p className="text-xs text-gray-400 mb-1">Sales</p>
          <p className="text-2xl font-bold text-gray-900">{overviewOrders.sold}</p>
          <p className="text-xs text-gray-400 mt-1">As seller</p>
          <div className="mt-2 flex justify-end">
            <div className="w-9 h-9 rounded-lg bg-emerald-500 flex items-center justify-center shadow-sm">
              <BarChart2 className="w-4 h-4 text-white" />
            </div>
          </div>
        </div>
      </div>


      <div className="overview-showcase-grid">
        <section className="overview-showcase-panel">
          <div className="overview-showcase-head"><div className="overview-chart-icon"><BarChart2 className="w-6 h-6"/></div><div><h2>Sales Performance</h2><p>Track sales, orders and views from your account.</p></div><button type="button" onClick={() => onNavigate("analytics")} className="overview-view-all">View Analytics <ArrowRight className="w-4 h-4"/></button></div>
          <div className="overview-analytics-chips">
            <div><Coins className="w-5 h-5"/><strong>£{user.balance.toFixed(2)}</strong><span>Available Credits</span></div>
            <div><ShoppingBag className="w-5 h-5"/><strong>{myListings.length}</strong><span>My Listings</span></div>
            <div><Eye className="w-5 h-5"/><strong>{myListings.reduce((n,l)=>n+(Number(l.views)||0),0).toLocaleString()}</strong><span>Listing Views</span></div>
            <div><Heart className="w-5 h-5"/><strong>{myListings.reduce((n,l)=>n+(Number(l.watchers)||0),0).toLocaleString()}</strong><span>Watchers</span></div>
          </div>
          <div className="overview-performance-visual">
            <p>Visit Analytics for real sales and time-series charts.</p>
            <div className="overview-visual-bars" aria-hidden="true"><i style={{height:"24%"}}/><i style={{height:"35%"}}/><i style={{height:"30%"}}/><i style={{height:"40%"}}/><i style={{height:"37%"}}/><i style={{height:"55%"}}/><i style={{height:"48%"}}/><i style={{height:"60%"}}/><i style={{height:"52%"}}/><i style={{height:"66%"}}/><i style={{height:"64%"}}/><i style={{height:"73%"}}/><i style={{height:"70%"}}/><i style={{height:"84%"}}/><i style={{height:"79%"}}/><i style={{height:"95%"}}/></div>
          </div>
        </section>
        <section className="overview-showcase-panel">
          <div className="overview-showcase-head"><div className="overview-chart-icon"><Zap className="w-6 h-6"/></div><div><h2>Quick Actions</h2><p>Everything you need to manage your store.</p></div></div>
          <div className="overview-new-actions">
            <Link href="/sell/direct" className="overview-new-action action-turquoise"><Tag className="w-6 h-6"/><span><b>List an Item</b><small>Create a new listing</small></span><ChevronRight className="w-4 h-4"/></Link>
            <button type="button" onClick={()=>onNavigate("my-store")} className="overview-new-action action-blue"><Store className="w-6 h-6"/><span><b>Manage Store</b><small>Storefront and settings</small></span><ChevronRight className="w-4 h-4"/></button>
            <button type="button" onClick={()=>onNavigate("my-auctions")} className="overview-new-action action-orange"><Gavel className="w-6 h-6"/><span><b>Start an Auction</b><small>Manage your auctions</small></span><ChevronRight className="w-4 h-4"/></button>
            <button type="button" onClick={()=>onNavigate("seller-analytics")} className="overview-new-action action-blue"><BarChart2 className="w-6 h-6"/><span><b>Analytics</b><small>Track selling performance</small></span><ChevronRight className="w-4 h-4"/></button>
            <Link href="/sell/snap" className="overview-new-action action-pink"><Camera className="w-6 h-6"/><span><b>Snap & Sell</b><small>Photo / barcode assistant</small></span><ChevronRight className="w-4 h-4"/></Link>
            <Link href="/importers" className="overview-new-action action-blue"><ArrowDownToLine className="w-6 h-6"/><span><b>Import Listing</b><small>Bring in your products</small></span><ChevronRight className="w-4 h-4"/></Link>
            <Link href="/live" className="overview-new-action action-pink"><Radio className="w-6 h-6"/><span><b>Go Live</b><small>Showcase your items</small></span><ChevronRight className="w-4 h-4"/></Link>
            <button onClick={()=>onNavigate("orders")} className="overview-new-action action-orange"><Package className="w-6 h-6"/><span><b>Manage Orders</b><small>View and fulfil orders</small></span><ChevronRight className="w-4 h-4"/></button>
          </div>
          <button onClick={()=>onNavigate("promotions")} className="overview-new-promo"><Crown className="w-9 h-9"/><span><b>Boost Your Listings</b><small>Use Promotions to reach more buyers.</small></span><Megaphone className="w-9 h-9"/></button>
        </section>
      </div>

      <section className="bz-arcade-todo overview-section-card" aria-label="To Do">
        <div className="bz-arcade-todo-header"><h2><Check size={22}/> To Do</h2><span>Marketplace checklist</span></div>
        <div className="bz-arcade-todo-items">
          {myListings.length === 0 && <button type="button" onClick={()=>onNavigate("my-listings")}><Package size={18}/><span>Create your first listing</span><ChevronRight size={17}/></button>}
          {myListings.some(l=>l.status==="draft") && <button type="button" onClick={()=>onNavigate("my-listings")}><Tag size={18}/><span>Review draft listings</span><ChevronRight size={17}/></button>}
          {overviewOrders.sold > 0 && <button type="button" onClick={()=>onNavigate("sales")}><ShoppingBag size={18}/><span>Review seller orders and fulfilment</span><ChevronRight size={17}/></button>}
          <button type="button" onClick={()=>onNavigate("offers")}><Handshake size={18}/><span>Check offers</span><ChevronRight size={17}/></button>
          <button type="button" onClick={()=>onNavigate("my-auctions")}><Gavel size={18}/><span>Review your auctions</span><ChevronRight size={17}/></button>
        </div>
      </section>

      {/* Referral rewards — deliberately prominent on the dashboard */}
      <div className="overflow-hidden rounded-2xl bg-gradient-to-r from-[#F26B21] via-[#E85D2A] to-[#4A5CE8] text-white shadow-sm">
        <div className="p-5 md:p-6 flex flex-col lg:flex-row lg:items-center gap-5">
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-2">
              <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center"><Gift className="w-5 h-5" /></div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-white/70">Referral Rewards</p>
                <h2 className="text-xl md:text-2xl font-black">Invite Friends, Earn Credits</h2>
              </div>
            </div>
            <p className="text-sm text-white/85 max-w-2xl">You both earn when your friend joins Bazunk, then unlock more rewards after their first purchase and when they start selling.</p>
            <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
              <span className="rounded-full bg-white/15 px-3 py-1.5">✓ Friend joins</span>
              <span className="rounded-full bg-white/15 px-3 py-1.5">✓ First purchase</span>
              <span className="rounded-full bg-white/15 px-3 py-1.5">✓ Starts selling</span>
              {referral && <span className="rounded-full bg-white text-[#3B4FD8] px-3 py-1.5">{referral.totalEarned || 0} credits earned</span>}
            </div>
          </div>
          <div className="lg:w-[360px] space-y-2">
            {referralLink && (
              <div className="flex rounded-xl bg-white/10 border border-white/20 p-1.5">
                <input aria-label="Your referral link" readOnly value={referralLink} className="min-w-0 flex-1 bg-transparent px-2 text-xs text-white outline-none" />
                <button type="button" onClick={copyReferralLink} className="shrink-0 rounded-lg bg-white px-3 py-2 text-xs font-black text-[#3B4FD8] hover:bg-white/90">
                  {referralCopied ? <><Check className="inline w-3.5 h-3.5 mr-1" />Copied</> : <><Copy className="inline w-3.5 h-3.5 mr-1" />Copy link</>}
                </button>
              </div>
            )}
            <Link href="/rewards/referrals" className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1A1D2E] px-4 py-3 text-sm font-black text-white hover:bg-black/80">
              <Users className="w-4 h-4" /> View my referrals <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>

      {/* Recent Listings */}
      <div className="overview-section-card bg-white rounded-2xl border border-gray-100 p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-gray-900">Recent Listings</h2>
          <button className="text-xs text-[#4A5CE8] font-semibold hover:underline" onClick={() => onNavigate("my-listings")} data-testid="link-manage-all">Manage All</button>
        </div>
        {myListings.length === 0 ? (
          <div className="py-8 text-center">
            <Package className="w-8 h-8 mx-auto mb-2 text-gray-200" />
            <p className="text-sm text-gray-400 font-medium">No listings yet</p>
            <Link href="/sell/direct" className="mt-3 inline-flex items-center gap-1 text-xs text-[#4A5CE8] font-semibold hover:underline">
              <Plus className="w-3 h-3" /> Create your first listing
            </Link>
          </div>
        ) : (
          <div className="space-y-1">
            {myListings.slice(0,3).map((listing) => (
              <div key={listing.id} className="flex items-center gap-3 py-2 border-b border-gray-50 last:border-0 hover:bg-gray-50/50 rounded-xl px-1 -mx-1 transition-colors group">
                <Link href={`/listing/${listing.publicId ?? listing.id}`} className="w-12 h-12 rounded-xl bg-gray-100 overflow-hidden flex-shrink-0 block">
                  {listing.image
                    ? <img src={listing.image} alt={listing.title} className="w-full h-full object-contain p-1" />
                    : <div className="w-full h-full flex items-center justify-center"><Package className="w-5 h-5 text-gray-300" /></div>}
                </Link>
                <Link href={`/listing/${listing.publicId ?? listing.id}`} className="flex-1 min-w-0 block">
                  <p className="text-sm font-medium text-gray-800 line-clamp-1 group-hover:text-[#4A5CE8] transition-colors">{listing.title}</p>
                  <div className="flex items-center gap-2 mt-0.5 text-xs text-gray-400">
                    <span className="flex items-center gap-0.5"><Eye className="w-3 h-3" />{listing.views} views</span>
                    <span className="flex items-center gap-0.5"><Heart className="w-3 h-3" />{listing.watchers} watchers</span>
                  </div>
                </Link>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <div className="text-right">
                    <span className="font-bold text-gray-900 text-sm block">£{listing.price.toFixed(2)}</span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${listing.status === "active" ? "bg-green-100 text-green-700" : listing.status === "suspended" ? "bg-amber-100 text-amber-700" : "bg-gray-100 text-gray-500"}`}>{listing.status}</span>
                  </div>
                  <ListingActions
                    listing={listing}
                    userEmail={user.email}
                    onUpdated={(updated) => setMyListings((prev) => prev.map((l) => l.id === updated.id ? updated : l))}
                    onDeleted={(id) => setMyListings((prev) => prev.filter((l) => l.id !== id))}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center gap-4 mt-4 pt-2 border-t border-gray-100">
          <Link href="/sell/direct" className="flex items-center gap-1.5 text-sm text-[#4A5CE8] font-semibold hover:underline" data-testid="link-create-listing">
            <Plus className="w-3.5 h-3.5" /> Create New Listing
          </Link>
          <span className="text-gray-200">|</span>
          <button className="flex items-center gap-1.5 text-sm text-[#4A5CE8] font-semibold hover:underline" onClick={() => onNavigate("promotions")} data-testid="button-boost-listings">
            <TrendingUp className="w-3.5 h-3.5" /> Boost Listings
          </button>
        </div>
      </div>

      {/* Earn Real Rewards */}
      <div className="bg-green-50 border border-green-100 rounded-2xl p-5">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 rounded-xl bg-green-100 flex items-center justify-center">
            <Gift className="w-5 h-5 text-green-600" />
          </div>
          <div>
            <h2 className="font-bold text-gray-900">Earn Real Rewards</h2>
            <p className="text-xs text-gray-500">Complete milestones to unlock fee waivers, free boosts, and discounts!</p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          {[
            { icon: ShoppingBag, label: "Sell 3 items", reward: "Fee-free next listing", color: "text-blue-500 bg-blue-50" },
            { icon: Trophy, label: "5 positive reviews", reward: "Free homepage exposure", color: "text-yellow-500 bg-yellow-50" },
            { icon: Zap, label: "7-day streak", reward: "£3 marketplace credits", color: "text-orange-500 bg-orange-50" },
          ].map((m) => {
            const Icon = m.icon;
            return (
              <div key={m.label} className="bg-white rounded-xl p-3 border border-green-100">
                <div className={`w-8 h-8 rounded-full ${m.color} flex items-center justify-center mb-2`}>
                  <Icon className="w-4 h-4" />
                </div>
                <p className="text-xs font-bold text-gray-800">{m.label}</p>
                <p className="text-[11px] text-green-600 mt-0.5">→ {m.reward}</p>
              </div>
            );
          })}
        </div>
        <button onClick={() => onNavigate("credits")} className="px-5 py-2 rounded-xl bg-green-600 text-white text-sm font-semibold hover:bg-green-700 transition-colors" data-testid="button-view-milestones">
          View All Milestones
        </button>
      </div>

      <div className="overview-below-grid">
        <section className="overview-section-card bg-white rounded-2xl p-5">
          <div className="overview-showcase-head"><MessageSquare className="w-6 h-6 text-blue-500"/><div><h2>Recent Messages</h2><p>Latest conversations from your buyers.</p></div><Link href="/messages" className="overview-view-all">View All <ArrowRight className="w-4 h-4"/></Link></div>
          {recentEvents.some(e=>e.type==="message") ? (
            <div className="space-y-2" aria-live="polite">
              {recentEvents.filter(e=>e.type==="message").slice(0,3).map(e=>(
                <Link key={e.id} href={e.href} className="flex gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 hover:bg-blue-100 dark:border-blue-700 dark:bg-blue-950 dark:hover:bg-blue-900">
                  <MessageSquare className="h-5 w-5 shrink-0 text-blue-700 dark:text-blue-200"/>
                  <div className="min-w-0"><p className="font-bold text-slate-950 dark:text-white">{e.title}{e.unread?" · New":""}</p>
                  <p className="text-sm text-slate-700 dark:text-slate-200 line-clamp-2">{e.desc}</p></div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="overview-placeholder-panel">
              <MessageSquare className="w-9 h-9 text-blue-500"/>
              <h3>No recent conversations</h3>
              <p>Messages from buyers and sellers will appear here.</p>
              <Link href="/messages" className="overview-message-open">Open Inbox <ArrowRight className="w-4 h-4"/></Link>
            </div>
          )}
        </section>
        <section className="overview-section-card bg-white rounded-2xl p-5">
          <div className="overview-showcase-head"><CheckCircle2 className="w-6 h-6 text-emerald-500"/><div><h2>Seller Setup Progress</h2><p>Complete the steps to get the most from Bazunk.</p></div></div>
          <DashboardSetupProgress fallbackName={user.name || user.username || ""}/>
        </section>
      </div>
      {/* Recent Activity */}
      <div className="bg-white rounded-2xl border border-gray-100 p-5">
        <h2 className="font-bold text-gray-900 mb-4">Recent Activity</h2>
        {activityError && <p role="alert" className="mb-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm font-semibold text-red-800">{activityError}</p>}
        {activityLoading && <p className="text-sm font-semibold text-slate-600">Loading your activity…</p>}
        {!activityLoading && recentActivity.length === 0 ? (
          <div className="py-8 text-center text-slate-600">
            <BarChart2 className="w-8 h-8 mx-auto mb-2 text-slate-400" />
            <p className="text-sm font-semibold">No marketplace activity yet</p>
            <p className="text-xs mt-1">Orders, sales, offers, bids and messages will appear here.</p>
          </div>
        ) : (
          <div className="space-y-1" aria-live="polite">
            {recentActivity.slice(0, 8).map((activity) => {
              const Icon = activity.type === "sale" ? ShoppingBag : activity.type === "offer" ? Handshake : activity.type === "bid" ? Gavel : activity.type === "message" ? MessageSquare : activity.type === "listing" ? Store : ShoppingCart;
              return <Link key={activity.id} href={activity.href} className="flex items-center gap-3 rounded-lg px-2 py-3 border-b border-slate-200 dark:border-slate-700 last:border-0 hover:bg-blue-50 dark:hover:bg-blue-900/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400">
                <div className="w-9 h-9 rounded-full bg-orange-100 dark:bg-orange-900/40 flex items-center justify-center flex-shrink-0">
                  <Icon className="w-4 h-4 text-orange-700 dark:text-orange-200" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-slate-950 dark:text-white">{activity.title}{activity.unread ? " · New" : ""}</p>
                  <p className="text-xs text-slate-700 dark:text-slate-200 line-clamp-2">{activity.desc}</p>
                </div>
                <time dateTime={activity.time} className="text-xs text-slate-600 dark:text-slate-300 flex-shrink-0">{activity.time ? new Date(activity.time).toLocaleDateString("en-GB",{day:"numeric",month:"short"}) : ""}</time>
              </Link>;
            })}
            {recentActivity.length > 8 && <button type="button" onClick={() => onNavigate("notifications")} className="mt-2 text-sm font-bold text-blue-700 dark:text-blue-200">View all activity →</button>}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Credits Section ─────────────────────────────────────────────────────────
// Rate: 100 credits = £1

const MILESTONES = [
  // ── One-time welcome events ──────────────────────────────────────────────
  {
    id: "welcome-bonus", name: "Welcome to Bazunk!", task: "Join Bazunk (one-time)",
    progress: 0, total: 1, reward: "50 credits",
    rewardIcon: Gift, iconBg: "bg-pink-50", iconColor: "text-pink-500",
    color: "bg-pink-500", completed: false, oneTime: true,
  },
  {
    id: "first-listing", name: "First Listing", task: "Post your first item for sale",
    progress: 0, total: 1, reward: "100 credits",
    rewardIcon: Tag, iconBg: "bg-blue-50", iconColor: "text-blue-500",
    color: "bg-blue-500", completed: false, oneTime: true,
  },
  {
    id: "first-live", name: "Go Live!", task: "Host your first live stream",
    progress: 0, total: 1, reward: "200 credits",
    rewardIcon: Zap, iconBg: "bg-purple-50", iconColor: "text-purple-500",
    color: "bg-purple-500", completed: false, oneTime: true,
  },
  {
    id: "first-flash-sale", name: "Flash Sale Pro", task: "Run your first flash sale",
    progress: 0, total: 1, reward: "150 credits",
    rewardIcon: Flame, iconBg: "bg-orange-50", iconColor: "text-[#F26B21]",
    color: "bg-[#F26B21]", completed: false, oneTime: true,
  },
  // ── Monthly challenges ───────────────────────────────────────────────────
  {
    id: "quick-seller", name: "Direct Seller", task: "Sell 3 items this month",
    progress: 0, total: 3, reward: "Fee-free next listing",
    rewardIcon: Tag, iconBg: "bg-blue-50", iconColor: "text-blue-500",
    color: "bg-blue-500", completed: false, oneTime: false,
  },
  {
    id: "power-seller", name: "Power Seller", task: "Sell 10 items this month",
    progress: 0, total: 10, reward: "5 fee-free listings",
    rewardIcon: Tag, iconBg: "bg-purple-50", iconColor: "text-purple-500",
    color: "bg-purple-500", completed: false, oneTime: false,
  },
  {
    id: "trusted-seller", name: "Trusted Seller", task: "5 positive reviews in a row",
    progress: 0, total: 5, reward: "Free homepage exposure (7 days)",
    rewardIcon: Bell, iconBg: "bg-yellow-50", iconColor: "text-yellow-500",
    color: "bg-yellow-500", completed: false, oneTime: false,
  },
  {
    id: "top-rated", name: "Top Rated", task: "10 positive reviews in a row",
    progress: 0, total: 10, reward: "3 free featured badges",
    rewardIcon: Bell, iconBg: "bg-orange-50", iconColor: "text-orange-500",
    color: "bg-orange-500", completed: false, oneTime: false,
  },
  {
    id: "active-lister", name: "Active Lister", task: "List 5 items this month",
    progress: 0, total: 5, reward: "200 credits",
    rewardIcon: Coins, iconBg: "bg-emerald-50", iconColor: "text-emerald-500",
    color: "bg-emerald-500", completed: false, oneTime: false,
  },
  {
    id: "inventory-master", name: "Inventory Master", task: "List 20 items this month",
    progress: 0, total: 20, reward: "10% off all fees next month",
    rewardIcon: Tag, iconBg: "bg-teal-50", iconColor: "text-teal-500",
    color: "bg-teal-500", completed: false, oneTime: false,
  },
  {
    id: "consistent-seller", name: "Consistent Seller", task: "7-day active streak",
    progress: 0, total: 7, reward: "150 credits",
    rewardIcon: Coins, iconBg: "bg-red-50", iconColor: "text-red-500",
    color: "bg-red-500", completed: false, oneTime: false,
  },
  {
    id: "dedicated-seller", name: "Dedicated Seller", task: "30-day active streak",
    progress: 0, total: 30, reward: "1 free premium placement (14 days)",
    rewardIcon: Star, iconBg: "bg-amber-50", iconColor: "text-amber-500",
    color: "bg-amber-500", completed: false, oneTime: false,
  },
];

const CREDIT_FEATURES = [
  {
    icon: TrendingUp, iconBg: "bg-blue-50", iconColor: "text-blue-500",
    title: "Promote Listings",
    desc: "Boost visibility with Featured Badge, Move to Top, Homepage Spotlight and more",
    detail: "From 149 credits per promotion",
    detailColor: "text-blue-600",
  },
  {
    icon: Tag, iconBg: "bg-teal-50", iconColor: "text-teal-500",
    title: "Attribute Badges",
    desc: "Add 'New Listing', 'Price Reduced', 'Best Seller' badges to attract more buyers",
    detail: "99 credits = 30 days",
    detailColor: "text-teal-600",
  },
  {
    icon: Send, iconBg: "bg-violet-50", iconColor: "text-violet-500",
    title: "Newsletter & Exposure",
    desc: "Get featured in our weekly newsletter and the Related Listings sidebar",
    detail: "From 249 credits",
    detailColor: "text-violet-600",
  },
  {
    icon: MessageSquare, iconBg: "bg-cyan-50", iconColor: "text-cyan-500",
    title: "Engagement Tools",
    desc: "Enable 'Ask a Question', 'Schedule a Visit' and buyer contact buttons",
    detail: "179 credits = 14 days",
    detailColor: "text-cyan-600",
  },
];

function CreditsSection({ user }: { user: { name: string; email: string; username: string; balance: number } }) {
  const { refreshBalance } = useAuth();
  const { formatPrice } = useCurrency();
  const [creditsTab, setCreditsTab] = useState<"rewards" | "progress" | "history">("rewards");
  const [claiming, setClaiming] = useState<Record<string, boolean>>({});
  const [milestoneData, setMilestoneData] = useState<Record<string, { progress: number; completed: boolean; claimed: boolean }>>({});

  function loadMilestones() {
    fetch(`/api/user/milestones?email=${encodeURIComponent(user.email)}`)
      .then(r => r.ok ? r.json() : { milestones: {} })
      .then(data => setMilestoneData(data.milestones ?? {}))
      .catch(() => {});
  }

  useEffect(() => { loadMilestones(); }, [user.email]);

  const rawSettings = useRawSettings();
  const displayMilestones = MILESTONES
    .filter(m => m.id !== "first-live" || isFeatureEnabled(rawSettings, "live"))
    .map(m => ({
      ...m,
      progress: milestoneData[m.id]?.progress ?? m.progress,
      completed: milestoneData[m.id]?.completed ?? m.completed,
      claimed: milestoneData[m.id]?.claimed ?? false,
    }));

  const completedCount = displayMilestones.filter(m => m.completed).length;
  const oneTimeMilestones = displayMilestones.filter(m => m.oneTime);

  async function handleClaim(id: string) {
    setClaiming((prev) => ({ ...prev, [id]: true }));
    try {
      const res = await fetch(`/api/user/milestones/${encodeURIComponent(id)}/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email }),
      });
      if (res.ok) {
        await refreshBalance();
        loadMilestones();
      }
    } finally {
      setClaiming((prev) => ({ ...prev, [id]: false }));
    }
  }

  return (
    <div className="bazunk-credit-shell bazunk-rewards-v2 space-y-6">
      {/* Hero banner */}
      <div className="credits-hero credits-hero-v2 relative overflow-hidden rounded-2xl border border-cyan-300 bg-gradient-to-r from-cyan-500 via-blue-600 to-fuchsia-600 p-5 text-white shadow-[0_12px_40px_rgba(37,40,166,.3)] sm:p-6">
        <div className="credits-wallet-art" aria-hidden="true"><span className="credits-art-sparkle credits-art-sparkle-a">✦</span><span className="credits-art-coin credits-art-coin-a">B</span><span className="credits-art-coin credits-art-coin-b">B</span><span className="credits-art-wallet">▣</span><span className="credits-art-coin credits-art-coin-c">B</span><span className="credits-art-sparkle credits-art-sparkle-b">✧</span></div><div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-16 h-64 w-64 rounded-full bg-fuchsia-400/35 blur-3xl"/>
        <div className="credits-hero-main relative z-10 flex flex-wrap items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="text-2xl font-black sm:text-3xl drop-shadow-sm">⚡ Marketplace Credits</h2>
            <p className="text-white text-sm font-semibold mt-1"></p><p className="text-blue-100 text-xs mt-1">100 credits = {formatPrice(1)} · earn up to 150/week free</p>
          </div>
          <div className="text-right">
            <p className="text-3xl font-black">{Math.round(user.balance * 100).toLocaleString()}</p>
            <p className="text-white text-xs mt-0.5">credits · ≈ {formatPrice(user.balance)}</p>
            <div className="mt-2 flex items-center gap-2">
              <Link
                href="/credits"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#ff711d] !text-white font-black text-sm hover:opacity-90 transition-opacity shadow-sm"
              >
                <Coins className="w-3.5 h-3.5" /> Buy Credits
              </Link>
              <Link
                href="/promotions"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#cf27e7] !text-white font-black text-sm hover:bg-white/25 transition-colors"
              >
                <Megaphone className="w-3.5 h-3.5" /> Promotions
              </Link>
            </div>
          </div>
        </div>
        <div className="credits-summary-grid relative z-10 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "Promo Credits", value: `${Math.round(user.balance * 100)}`, sub: "spend on any promotion", icon: Tag },
            { label: "Promos Available", value: `${Math.floor(user.balance * 100 / 99)}`, sub: "from 99 credits each", icon: TrendingUp },
            { label: "Weekly Cap", value: "150", sub: "max credits earned/week", icon: TrendingDown },
            { label: "Total Balance", value: `${Math.round(user.balance * 100).toLocaleString()} cr`, sub: `≈ ${formatPrice(user.balance)}`, icon: Trophy },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <div key={stat.label} className="credits-summary-card rounded-xl border border-white/10 bg-white/10 p-3">
                <div className="flex items-center gap-1.5 text-white text-xs font-bold mb-2">
                  <Icon className="w-3.5 h-3.5" /> {stat.label}
                </div>
                <p className="text-lg font-black text-white">{stat.value}</p>
                <p className="text-xs text-white mt-0.5">{stat.sub}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* What Can Credits Do */}
      <div className="credits-features credits-feature-section rounded-2xl border border-cyan-200 dark:border-cyan-700 bg-white dark:bg-[#092d39] p-5 shadow-lg">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-6 h-6 rounded-full bg-emerald-500 flex items-center justify-center flex-shrink-0">
            <Coins className="w-3.5 h-3.5 text-white" />
          </div>
          <h3 className="text-xl font-black text-slate-950 dark:text-white">What Can Credits Do?</h3>
        </div>
        <div className="credits-feature-grid grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {CREDIT_FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="credits-feature-card credits-feature-illustrated rounded-2xl border border-indigo-200 dark:border-cyan-500/60 bg-gradient-to-br from-indigo-50 via-white to-cyan-50 dark:from-[#292060] dark:via-[#101d35] dark:to-[#08264a] p-4 shadow-sm hover:shadow-xl transition-shadow">
                <div className={`w-16 h-16 rounded-2xl ${f.iconBg} flex items-center justify-center mb-3 shadow-md`}>
                  <Icon className={`w-9 h-9 ${f.iconColor}`} />
                </div>
                <p className="text-base font-black text-slate-950 dark:text-white mb-1">{f.title}</p>
                <p className="text-xs font-semibold text-slate-800 dark:text-white mb-3 leading-relaxed">{f.desc}</p>
                <p className="text-[11px] font-extrabold text-blue-700 dark:text-cyan-200">{f.detail}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Tabs */}
      <div className="credits-rewards-panel overflow-hidden rounded-2xl border border-[#1c2944] bg-[#101b32] shadow-xl">
        <div className="credits-tab-bar flex border-b border-[#2469a3] bg-[#04172f]">
          {[
            { id: "rewards", label: "Earn Rewards", icon: Trophy },
            { id: "progress", label: "Your Progress", icon: TrendingUp },
            { id: "history", label: "Transaction History", icon: BarChart2 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = creditsTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setCreditsTab(tab.id as typeof creditsTab)}
                className={`credits-tab-button flex-1 flex items-center justify-center gap-1.5 py-3.5 text-xs font-bold transition-colors ${
                  active
                    ? "text-indigo-200 border-b-2 border-[#5965ee] bg-[#182440]"
                    : "text-slate-300 hover:text-white hover:bg-[#182440]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {tab.label}
              </button>
            );
          })}
        </div>

        <div className="credits-reward-content p-5">
          {creditsTab === "rewards" && (
            <div>
              {/* Weekly cap notice */}
              <div className="credits-weekly-banner relative flex items-start gap-3 rounded-xl border border-blue-400 bg-gradient-to-r from-[#0759dc] to-[#0747b4] px-4 py-4 mb-4">
                <Info className="w-4 h-4 text-blue-300 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-black text-white">Weekly earning cap: 150 credits</p>
                  <p className="text-xs text-white mt-0.5">You can earn up to 150 credits per week from activity rewards (≈ {formatPrice(1.5)} value). Resets every Monday. Buy more anytime.</p>
                </div>
              </div>

              {/* One-time welcome milestones */}
              <div className="credits-starter-banner relative flex items-start gap-3 rounded-xl border border-[#ef3caa] bg-gradient-to-r from-[#d02a8e] to-[#8429ce] px-4 py-4 mb-3">
                <Gift className="w-4 h-4 text-pink-300 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-white">One-Time Starter Credits</p>
                  <p className="text-xs text-white mt-0.5">Get bonus credits for completing these milestones once — they count toward your weekly cap.</p>
                </div>
              </div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-black text-white">👑 One-Time Rewards</h3><span className="rounded-full bg-[#113d64] px-3 py-1 text-xs font-bold text-emerald-300">{oneTimeMilestones.filter(m => m.completed).length}/{oneTimeMilestones.length} completed</span></div>
              <div className="credits-onetime-grid grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 mb-7">
                {displayMilestones.filter(m => m.oneTime).map((m) => {
                  const RewardIcon = m.rewardIcon;
                  const pct = Math.round((m.progress / m.total) * 100);
                  const isClaimed = m.claimed;
                  const isClaiming = claiming[m.id];
                  const remaining = m.total - m.progress;
                  return (
                    <div
                      key={m.id}
                      className={`credits-milestone-card credits-onetime-card rounded-xl border p-4 ${
                        m.completed && !isClaimed
                          ? "border-amber-400 bg-[#29233c]"
                          : isClaimed
                          ? "border-emerald-500 bg-gradient-to-br from-[#064e52] to-[#082c45]"
                          : "border-[#24528c] bg-gradient-to-br from-[#0c2852] to-[#111c3b]"
                      }`}
                    >
                      <div className="flex items-start gap-3 mb-3">
                        <div className={`w-10 h-10 rounded-xl ${m.iconBg} flex items-center justify-center flex-shrink-0`}>
                          <RewardIcon className={`w-5 h-5 ${m.iconColor}`} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-bold text-slate-950 dark:text-white">{m.name}</p>
                            <span className="text-[9px] font-black bg-pink-100 text-pink-800 px-1.5 py-0.5 rounded-full uppercase">One-time</span>
                            {(m.completed || isClaimed) && (
                              <div className="w-4 h-4 rounded-full bg-emerald-500 flex items-center justify-center flex-shrink-0">
                                <CheckCircle2 className="w-3 h-3 text-white" />
                              </div>
                            )}
                          </div>
                          <p className="text-xs text-slate-800 dark:text-sky-100 mt-0.5">{m.task}</p>
                        </div>
                      </div>
                      <div className="credits-reward-token flex items-center gap-1.5 bg-[#e9f4ff] rounded-lg px-3 py-2 border border-[#a7d4ff] mb-3">
                        <RewardIcon className={`w-3.5 h-3.5 ${m.iconColor} flex-shrink-0`} />
                        <span className="text-xs font-bold text-slate-900 dark:text-white flex-1">{m.reward}</span>
                        {/^\d[\d,]* credits$/.test(m.reward) && (
                          <span className={`text-xs font-black ${m.iconColor}`}>+{m.reward.split(" ")[0]}</span>
                        )}
                      </div>
                      {m.completed && !isClaimed ? (
                        <button onClick={() => handleClaim(m.id)} disabled={isClaiming}
                          className="w-full py-2.5 rounded-xl bg-[#00b980] text-white font-black text-sm hover:opacity-90 transition-opacity disabled:opacity-60">
                          {isClaiming ? "Claiming…" : "Claim Reward"}
                        </button>
                      ) : isClaimed ? (
                        <div className="w-full py-2.5 rounded-xl bg-[#007e6b] text-white font-bold text-sm text-center">✓ Reward Claimed</div>
                      ) : (
                        <div className="w-full py-2.5 rounded-xl bg-[#1c355a] text-sky-100 text-sm text-center font-medium">
                          {remaining} more to unlock
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Monthly challenges */}
              <div className="credits-monthly-header relative flex items-start gap-3 rounded-xl border border-[#ef3caa] bg-gradient-to-r from-[#b21b85] to-[#6b25bd] px-4 py-4 mb-3">
                <Flame className="w-4 h-4 text-[#F26B21] flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-white">Monthly Challenges</p>
                  <p className="text-xs text-slate-200 mt-0.5">Complete milestones to earn credits, fee waivers, boosts, and discounts!</p>
                </div>
              </div>
              <div className="credits-monthly-grid grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {displayMilestones.filter(m => !m.oneTime).map((m) => {
                  const RewardIcon = m.rewardIcon;
                  const pct = Math.round((m.progress / m.total) * 100);
                  const isClaimed = m.claimed;
                  const isClaiming = claiming[m.id];
                  const remaining = m.total - m.progress;
                  return (
                    <div
                      key={m.id}
                      className={`credits-milestone-card credits-monthly-card rounded-xl border-2 p-4 ${
                        m.completed && !isClaimed
                          ? "border-amber-400 bg-[#312746]"
                          : isClaimed
                          ? "border-emerald-500 bg-gradient-to-br from-[#064e52] to-[#082c45]"
                          : "border-[#24528c] bg-gradient-to-br from-[#0c2852] to-[#111c3b]"
                      }`}
                    >
                      <div className="flex items-start gap-3 mb-3">
                        <div className={`w-10 h-10 rounded-xl ${m.iconBg} flex items-center justify-center flex-shrink-0`}>
                          <RewardIcon className={`w-5 h-5 ${m.iconColor}`} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-bold text-slate-950 dark:text-white">{m.name}</p>
                            {(m.completed || isClaimed) && (
                              <div className="w-4 h-4 rounded-full bg-emerald-500 flex items-center justify-center flex-shrink-0">
                                <CheckCircle2 className="w-3 h-3 text-white" />
                              </div>
                            )}
                          </div>
                          <p className="text-xs text-slate-800 dark:text-slate-100 mt-0.5">{m.task}</p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs text-slate-900 dark:text-white mb-1.5">
                        <span>Progress</span>
                        <span className="font-bold">{m.progress}/{m.total}</span>
                      </div>
                      <div className="h-1.5 bg-[#1c456e] rounded-full overflow-hidden mb-3">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${pct}%` }}
                          transition={{ duration: 0.6, delay: 0.1 }}
                          className={`h-full rounded-full ${m.color}`}
                        />
                      </div>

                      <div className="credits-reward-token flex items-center gap-1.5 bg-[#142e53] rounded-lg px-3 py-2 border border-[#28528a] mb-3">
                        <RewardIcon className={`w-3.5 h-3.5 ${m.iconColor} flex-shrink-0`} />
                        <span className="text-xs font-bold text-slate-900 dark:text-white flex-1">{m.reward}</span>
                        {/^\d[\d,]* credits$/.test(m.reward) && (
                          <span className={`text-xs font-black ${m.iconColor}`}>
                            +{m.reward.split(" ")[0]}
                          </span>
                        )}
                      </div>

                      {m.completed && !isClaimed ? (
                        <button
                          onClick={() => handleClaim(m.id)}
                          disabled={isClaiming}
                          className="w-full py-2.5 rounded-xl bg-emerald-500 text-white font-bold text-sm hover:opacity-90 transition-opacity disabled:opacity-60"
                        >
                          {isClaiming ? "Claiming…" : "Claim Reward"}
                        </button>
                      ) : isClaimed ? (
                        <div className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm text-center">
                          ✓ Reward Claimed
                        </div>
                      ) : (
                        <div className="w-full py-2.5 rounded-xl bg-[#1c355a] text-sky-100 text-sm text-center font-medium">
                          {remaining} more to unlock
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {creditsTab === "progress" && (
            <div>
              <div className="grid grid-cols-3 gap-4 mb-5">
                {[
                  { label: "Milestones Completed", value: String(completedCount) },
                  { label: "Milestones Active", value: String(displayMilestones.filter(m => !m.completed && m.progress > 0).length) },
                  { label: "Total Milestones", value: String(MILESTONES.length) },
                ].map((s) => (
                  <div key={s.label} className="bg-[#142e53] border border-[#28528a] rounded-xl p-4 text-center">
                    <p className="text-2xl font-black text-blue-300">{s.value}</p>
                    <p className="text-[10px] text-slate-300 mt-1">{s.label}</p>
                  </div>
                ))}
              </div>
              <div className="space-y-3">
                {displayMilestones.map((m) => {
                  const pct = Math.min(100, Math.round((m.progress / m.total) * 100));
                  return (
                    <div key={m.id} className={`flex items-center gap-3 p-3 rounded-xl border ${m.completed ? "border-emerald-500 bg-[#06434a]" : "border-[#28528a] bg-[#142e53]"}`}>
                      <div className={`w-8 h-8 rounded-lg ${m.iconBg} flex items-center justify-center flex-shrink-0`}>
                        <m.rewardIcon className={`w-4 h-4 ${m.iconColor}`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-1">
                          <p className="text-xs font-bold text-white">{m.name}</p>
                          <span className={`text-xs font-bold ${m.completed ? "text-emerald-300" : "text-slate-200"}`}>{m.progress}/{m.total}</span>
                        </div>
                        <div className="h-1.5 bg-[#27466f] rounded-full overflow-hidden">
                          <div className={`h-full rounded-full transition-all duration-500 ${m.completed ? "bg-emerald-500" : m.color}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                      {m.completed && <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {creditsTab === "history" && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm font-bold text-slate-950 dark:text-white">Recent Transactions</p>
                <span className="text-xs text-[#4A5CE8] font-semibold">All time</span>
              </div>
              <div className="py-10 text-center text-slate-800 dark:text-slate-200">
                <Coins className="w-8 h-8 mx-auto mb-2 opacity-30" />
                <p className="text-sm font-medium">No transactions yet</p>
                <p className="text-xs mt-1">Credit purchases and rewards will appear here</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const EMPTY_ADDR = { label: "", name: "", line1: "", line2: "", city: "", postcode: "", country: "" };

const COUNTRIES = [
  "United Kingdom","United States","Canada","Australia","Ireland","Germany",
  "France","Spain","Italy","Netherlands","Belgium","Sweden","Norway","Denmark",
  "Finland","Poland","Portugal","Austria","Switzerland","New Zealand",
  "South Africa","India","Singapore","United Arab Emirates","Japan","China",
  "Brazil","Mexico","Other",
];

function AddressesSection() {
  const { user } = useAuth();
  const { getToken } = useClerkAuth();
  const addrKey = user?.email ? `sbd_addresses_v1_${user.email}` : null;
  type Addr={ id:number; label:string; name:string; line1:string; line2:string; city:string; postcode:string; country:string; default:boolean };
  const [addresses, setAddresses] = useState<Addr[]>([]);
  const [loadingAddresses,setLoadingAddresses] = useState(true);
  const [savingAddress,setSavingAddress] = useState(false);
  const [syncError,setSyncError] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [newAddr, setNewAddr] = useState(EMPTY_ADDR);
  const [addrError, setAddrError] = useState("");
  const [editId, setEditId] = useState<number | null>(null);
  const [editAddr, setEditAddr] = useState(EMPTY_ADDR);
  const [editError, setEditError] = useState("");

  async function request(method:string,path:string,body?:unknown):Promise<Addr[]>{
    const token=await getToken();
    if(!token)throw new Error("Sign in to manage saved addresses");
    const r=await fetch("/api/account/addresses"+path,{
      method,headers:{"Authorization":`Bearer ${token}`,...(body===undefined?{}:{"Content-Type":"application/json"})},
      ...(body===undefined?{}:{body:JSON.stringify(body)}),cache:"no-store"
    });
    const data=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(data.error||"Address update failed");
    if(!Array.isArray(data))throw new Error("Invalid server response");
    return data as Addr[];
  }
  useEffect(()=>{
    if(!addrKey){setAddresses([]);setLoadingAddresses(false);return;}
    let cancelled=false;
    setLoadingAddresses(true);setSyncError("");
    (async()=>{
      try{
        let rows=await request("GET","");
        // One-time import from this browser's older local-only address book. Never overwrite server data.
        if(rows.length===0){
          const local=localStorage.getItem(addrKey);
          const legacy=local ? JSON.parse(local) : [];
          if(Array.isArray(legacy)&&legacy.length){
            for(const address of legacy.slice(0,25)){
              if(!address||typeof address!=="object")continue;
              const payload={label:String(address.label||""),name:String(address.name||""),line1:String(address.line1||""),
                line2:String(address.line2||""),city:String(address.city||""),postcode:String(address.postcode||""),country:String(address.country||"")};
              if(!payload.label||!payload.name||!payload.line1||!payload.city||!payload.postcode||!payload.country)continue;
              rows=await request("POST","",payload);
            }
            if(rows.length)localStorage.removeItem(addrKey);
          }
        }
        if(!cancelled)setAddresses(rows);
      }catch(e){if(!cancelled)setSyncError(e instanceof Error?e.message:"Could not synchronise addresses");}
      finally{if(!cancelled)setLoadingAddresses(false);}
    })();
    return()=>{cancelled=true};
  },[addrKey,getToken]);
  async function updateServer(method:string,path:string,body?:unknown){
    setSavingAddress(true);setSyncError("");
    try{
      const result=await request(method,path,body);
      setAddresses(result);return true;
    }catch(e){setSyncError(e instanceof Error?e.message:"Could not save address");return false;}
    finally{setSavingAddress(false);}
  }
  async function removeAddress(id:number){await updateServer("DELETE",`/${id}`);}
  async function setDefault(id:number){await updateServer("PATCH",`/${id}`,{makeDefault:true});}
  async function handleSaveAddress(){
    if(!newAddr.label.trim()||!newAddr.name.trim()||!newAddr.line1.trim()||!newAddr.city.trim()||!newAddr.postcode.trim()||!newAddr.country.trim()){
      setAddrError("Please fill in all required fields.");return;
    }
    if(await updateServer("POST","",newAddr)){setNewAddr(EMPTY_ADDR);setAddrError("");setShowAdd(false);}
  }
  function startEdit(addr:Addr){
    setEditId(addr.id);
    setEditAddr({label:addr.label,name:addr.name,line1:addr.line1,line2:addr.line2,city:addr.city,postcode:addr.postcode,country:addr.country});
    setEditError("");setShowAdd(false);
  }
  async function handleUpdateAddress(){
    if(!editAddr.label.trim()||!editAddr.name.trim()||!editAddr.line1.trim()||!editAddr.city.trim()||!editAddr.postcode.trim()||!editAddr.country.trim()){
      setEditError("Please fill in all required fields.");return;
    }
    if(await updateServer("PATCH",`/${editId}`,editAddr)){setEditId(null);setEditError("");}
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 flex flex-col" style={{ minHeight: 400 }}>
      <div className="p-5 border-b border-gray-100 flex items-center justify-between">
        <div>
          <h2 className="font-bold text-gray-900">Addresses</h2>
          <p className="text-xs text-slate-600 mt-0.5">Securely synced to your Bazunk account · {addresses.length} saved address{addresses.length !== 1 ? "es" : ""}</p>
        </div>
        <button
          onClick={() => { setShowAdd(true); setAddrError(""); setNewAddr(EMPTY_ADDR); }}
          className="flex items-center gap-1.5 text-xs text-[#4A5CE8] font-semibold hover:underline"
        >
          <Plus className="w-3.5 h-3.5" /> Add New
        </button>
      </div>

      <div className="p-5 space-y-3">
        {loadingAddresses && <p role="status" className="text-sm font-semibold text-slate-700">Synchronising saved addresses…</p>}
        {syncError && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm font-semibold text-red-800">{syncError}</p>}
        {!loadingAddresses && addresses.length===0 && <p className="text-sm text-slate-600">No addresses saved to your account yet.</p>}
        {addresses.map((addr) => (
          <div key={addr.id} className={`rounded-xl border-2 ${addr.default ? "border-[#4A5CE8]/30 bg-blue-50/30" : "border-gray-100"}`}>
            {editId === addr.id ? (
              <div className="p-4">
                <p className="text-sm font-bold text-gray-900 mb-3">Edit Address</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {([ { key: "label", placeholder: "Label (e.g. Home)", span: 1 }, { key: "name", placeholder: "Full Name", span: 1 }, { key: "line1", placeholder: "Address Line 1", span: 1 }, { key: "line2", placeholder: "Address Line 2 (optional)", span: 1 }, { key: "city", placeholder: "City", span: 1 }, { key: "postcode", placeholder: "Postcode", span: 1 } ] as { key: keyof typeof editAddr; placeholder: string; span: number }[]).map(({ key, placeholder, span }) => (
                    <input key={key} placeholder={placeholder} value={editAddr[key]}
                      onChange={(e) => setEditAddr((p) => ({ ...p, [key]: e.target.value }))}
                      className={`col-span-${span} px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] bg-white`} />
                  ))}
                  <select
                    value={editAddr.country}
                    onChange={(e) => setEditAddr((p) => ({ ...p, country: e.target.value }))}
                    className="col-span-2 px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] bg-white text-gray-700"
                  >
                    <option value="">Select Country</option>
                    {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                {editError && <p className="mt-2 text-xs text-red-500 font-medium">{editError}</p>}
                <div className="flex gap-2 mt-3">
                  <button disabled={savingAddress} onClick={handleUpdateAddress} className="flex-1 py-2 rounded-lg bg-[#4A5CE8] text-white text-sm font-bold hover:opacity-90">Save Changes</button>
                  <button onClick={() => setEditId(null)} className="py-2 px-4 rounded-lg border border-gray-200 text-sm text-gray-500 hover:bg-gray-50">Cancel</button>
                </div>
              </div>
            ) : (
              <div className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 mb-2">
                    <MapPin className="w-4 h-4 text-[#4A5CE8] flex-shrink-0" />
                    <span className="text-sm font-bold text-gray-900">{addr.label}</span>
                    {addr.default && <span className="text-[10px] font-bold bg-[#4A5CE8] text-white px-2 py-0.5 rounded-full">Default</span>}
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {!addr.default && <button onClick={() => setDefault(addr.id)} className="text-[10px] text-[#4A5CE8] font-semibold hover:underline">Set default</button>}
                    <button onClick={() => startEdit(addr)} className="p-1.5 rounded-lg border border-gray-200 text-gray-400 hover:border-[#4A5CE8] hover:text-[#4A5CE8] transition-colors"><Pencil className="w-3.5 h-3.5" /></button>
                    <button onClick={() => removeAddress(addr.id)} className="p-1.5 rounded-lg border border-gray-200 text-gray-400 hover:border-red-200 hover:text-red-400 transition-colors" data-testid={`button-remove-address-${addr.id}`}><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
                <p className="text-sm text-gray-700">{addr.name}</p>
                <p className="text-xs text-gray-500 mt-0.5">{addr.line1}{addr.line2 ? `, ${addr.line2}` : ""}</p>
                <p className="text-xs text-gray-500">{addr.city}, {addr.postcode}</p>
                <p className="text-xs text-gray-400">{addr.country}</p>
              </div>
            )}
          </div>
        ))}

        {showAdd && (
          <div className="rounded-xl border-2 border-dashed border-[#4A5CE8]/30 p-5 bg-blue-50/20">
            <p className="text-sm font-bold text-gray-900 mb-3">New Address</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  { key: "label", placeholder: "Label (e.g. Home)", span: 1 },
                  { key: "name",  placeholder: "Full Name", span: 1 },
                  { key: "line1", placeholder: "Address Line 1", span: 1 },
                  { key: "line2", placeholder: "Address Line 2 (optional)", span: 1 },
                  { key: "city",  placeholder: "City", span: 1 },
                  { key: "postcode", placeholder: "Postcode", span: 1 },
                ] as { key: keyof typeof newAddr; placeholder: string; span: number }[]
              ).map(({ key, placeholder, span }) => (
                <input
                  key={key}
                  placeholder={placeholder}
                  value={newAddr[key]}
                  onChange={(e) => setNewAddr((prev) => ({ ...prev, [key]: e.target.value }))}
                  className={`col-span-${span} px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] bg-white`}
                />
              ))}
              <select
                value={newAddr.country}
                onChange={(e) => setNewAddr((prev) => ({ ...prev, country: e.target.value }))}
                className="col-span-2 px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] bg-white text-gray-700"
              >
                <option value="">Select Country</option>
                {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            {addrError && <p className="mt-2 text-xs text-red-500 font-medium">{addrError}</p>}
            <div className="flex gap-2 mt-3">
              <button
                disabled={savingAddress} onClick={handleSaveAddress}
                className="flex-1 py-2 rounded-lg bg-[#4A5CE8] text-white text-sm font-bold hover:opacity-90 transition-opacity"
                data-testid="button-save-address"
              >
                Save Address
              </button>
              <button
                onClick={() => { setShowAdd(false); setAddrError(""); setNewAddr(EMPTY_ADDR); }}
                className="py-2 px-4 rounded-lg border border-gray-200 text-sm text-gray-500 hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SecuritySection() {
  const [showPwForm, setShowPwForm] = useState(false);
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [pwError, setPwError] = useState("");
  const [pwSuccess, setPwSuccess] = useState(false);

  function handleChangePassword() {
    if (!pw.current.trim()) { setPwError("Enter your current password."); return; }
    if (pw.next.length < 6) { setPwError("New password must be at least 6 characters."); return; }
    if (pw.next !== pw.confirm) { setPwError("Passwords do not match."); return; }
    const stored = localStorage.getItem("sbd_password");
    if (stored && stored !== pw.current) { setPwError("Current password is incorrect."); return; }
    localStorage.setItem("sbd_password", pw.next);
    setPw({ current: "", next: "", confirm: "" });
    setPwError("");
    setPwSuccess(true);
    setShowPwForm(false);
    setTimeout(() => setPwSuccess(false), 3000);
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5" style={{ minHeight: 400 }}>
      <h2 className="font-bold text-gray-900 mb-5">Security</h2>

      {/* Change Password */}
      <div className="border-b border-gray-100">
        <button
          onClick={() => { setShowPwForm((v) => !v); setPwError(""); setPw({ current: "", next: "", confirm: "" }); }}
          className="w-full flex items-center justify-between py-4 text-left"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gray-100 flex items-center justify-center">
              <Shield className="w-4 h-4 text-gray-500" />
            </div>
            <div>
              <p className="text-sm font-semibold text-gray-800">Change Password</p>
              <p className="text-xs text-gray-400">Update your login password</p>
            </div>
          </div>
          <ChevronRight className={`w-4 h-4 text-gray-400 transition-transform ${showPwForm ? "rotate-90" : ""}`} />
        </button>

        {showPwForm && (
          <div className="pb-4 space-y-3">
            <input
              type="password"
              placeholder="Current password"
              value={pw.current}
              onChange={(e) => setPw((p) => ({ ...p, current: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] bg-white"
            />
            <input
              type="password"
              placeholder="New password (min 6 characters)"
              value={pw.next}
              onChange={(e) => setPw((p) => ({ ...p, next: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] bg-white"
            />
            <input
              type="password"
              placeholder="Confirm new password"
              value={pw.confirm}
              onChange={(e) => setPw((p) => ({ ...p, confirm: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] bg-white"
            />
            {pwError && <p className="text-xs text-red-500 font-medium">{pwError}</p>}
            <div className="flex gap-2">
              <button
                onClick={handleChangePassword}
                className="flex-1 py-2 rounded-lg bg-[#4A5CE8] text-white text-sm font-bold hover:opacity-90 transition-opacity"
              >
                Update Password
              </button>
              <button
                onClick={() => { setShowPwForm(false); setPwError(""); }}
                className="py-2 px-4 rounded-lg border border-gray-200 text-sm text-gray-500 hover:bg-gray-50"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {pwSuccess && (
          <p className="pb-3 text-xs font-semibold text-emerald-600 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> Password updated successfully.
          </p>
        )}
      </div>

      {/* Two-Factor Auth */}
      <div className="flex items-center justify-between py-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gray-100 flex items-center justify-center">
            <Zap className="w-4 h-4 text-gray-500" />
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-800">Two-Factor Auth</p>
            <p className="text-xs text-gray-400">Coming soon — extra layer of security</p>
          </div>
        </div>
        <span className="text-xs font-bold text-gray-300 border border-gray-200 rounded-full px-2.5 py-1">Soon</span>
      </div>
    </div>
  );
}

const EMPTY_CARD = { holderName: "", cardNumber: "", expiry: "", cvv: "" };

type ConnectStatus = {
  connected: boolean; chargesEnabled: boolean; payoutsEnabled: boolean;
  detailsSubmitted?: boolean; accountId: string | null;
} | null;

function SellerPayoutsPanel({ user }: { user: { email: string; name?: string } }) {
  const [status, setStatus] = useState<ConnectStatus>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState("");
  const [payoutCountry, setPayoutCountry] = useState("");
  const [dashLoading, setDashLoading] = useState(false);
  const { getToken } = useClerkAuth();
  const [feeCategory,setFeeCategory]=useState("");
  const [feeEstimate,setFeeEstimate]=useState<{rate:number;sellerFee:number;sellerNet:number;sellerType:string}|null>(null);
  const [feeEstimateError,setFeeEstimateError]=useState("");
  const [saleAmount, setSaleAmount] = useState("50");

  useEffect(() => {
    load();
    const params = new URLSearchParams(window.location.search);
    if (params.get("connect") === "success") load();
  }, [user.email]);

  async function load() {
    setLoading(true);
    try {
      const token = await getToken();
      const res = await fetch(`/api/stripe/connect/status/${encodeURIComponent(user.email)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) setStatus(await res.json());
    } finally { setLoading(false); }
  }

  async function handleConnect() {
    setConnecting(true);
    setConnectError("");
    try {
      const token = await getToken();
      const res = await fetch("/api/stripe/connect/onboard", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ email: user.email, name: user.name, country: payoutCountry }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Seller payouts are temporarily unavailable. Please try again later.");
      if (!data.url) throw new Error("Stripe onboarding is temporarily unavailable. Please try again later.");
      window.location.href = data.url;
    } catch (err: any) {
      setConnectError(err?.message || "Seller payouts are temporarily unavailable. Please try again later.");
    } finally { setConnecting(false); }
  }

  async function handleDashboard() {
    setDashLoading(true);
    try {
      const token = await getToken();
      const res = await fetch(`/api/stripe/connect/dashboard-link/${encodeURIComponent(user.email)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) { const { url } = await res.json(); window.open(url, "_blank"); }
    } finally { setDashLoading(false); }
  }

  const amount = Math.max(0,parseFloat(saleAmount)||0);
  useEffect(()=>{
    const controller=new AbortController();setFeeEstimate(null);setFeeEstimateError("");
    const timer=setTimeout(async()=>{try{const token=await getToken();const r=await fetch("/api/stripe/seller-fee-estimate",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify({amount,category:feeCategory}),signal:controller.signal});const d=await r.json();if(!r.ok)throw new Error(d.error);setFeeEstimate(d);}catch(e:any){if(e.name!=="AbortError")setFeeEstimateError(e.message||"Could not calculate fees.");}},250);
    return()=>{clearTimeout(timer);controller.abort();};
  },[amount,feeCategory,user.email,getToken]);
  const mktRatePct=feeEstimate?.rate??0;
  const mktFee=feeEstimate?.sellerFee??0;
  const net=feeEstimate?.sellerNet??0;
  const sellerPct=100-mktRatePct;

  return (
    <div className="space-y-4 p-5">
      <SellerAnalyticsPanel financeOnly />
      {/* Connect status card */}
      <div className={`rounded-2xl border-2 p-5 ${status?.chargesEnabled ? "border-emerald-200 bg-emerald-50/40" : "border-gray-100 bg-gray-50/40"}`}>
        <div className="flex items-start gap-4">
          <div className={`w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 ${status?.chargesEnabled ? "bg-emerald-500" : "bg-gray-200"}`}>
            {status?.chargesEnabled
              ? <CheckCircle2 className="w-6 h-6 text-white" />
              : <CreditCard className="w-6 h-6 text-gray-500" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-gray-900">
              {loading ? "Checking…" : status?.chargesEnabled ? "Stripe Payouts Active" : "Connect your bank account"}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">
              {status?.chargesEnabled
                ? "Your Stripe account is connected. Seller transfers require delivery confirmation and payout release."
                : "Link your bank via Stripe Express to receive payouts. Free to set up — takes ~5 minutes."}
            </p>
          </div>
        </div>
        {!loading && !status?.chargesEnabled && (
          <label className="mt-4 block text-xs font-semibold text-gray-600">Country of residence for payouts
            <select value={payoutCountry} onChange={e => setPayoutCountry(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900">
              <option value="">Select your country</option>
              <option value="GB">United Kingdom</option><option value="IE">Ireland</option><option value="US">United States</option><option value="CA">Canada</option><option value="AU">Australia</option>
              <option value="DE">Germany</option><option value="FR">France</option><option value="ES">Spain</option><option value="IT">Italy</option><option value="NL">Netherlands</option><option value="BE">Belgium</option><option value="PT">Portugal</option><option value="AT">Austria</option><option value="PL">Poland</option>
            </select>
          </label>
        )}
        {!loading && !status?.chargesEnabled && (
          <button onClick={handleConnect} disabled={connecting || !payoutCountry}
            className="mt-4 w-full py-3 rounded-xl bg-[#4A5CE8] hover:bg-[#3B4FD8] text-white font-bold text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
            {connecting ? <><RefreshCw className="w-4 h-4 animate-spin" />Redirecting to Stripe…</> : <><ExternalLink className="w-4 h-4" />Connect Bank Account via Stripe</>}
          </button>
        )}
        {connectError && <div className="mt-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{connectError}</div>}
        {status?.chargesEnabled && (
          <button onClick={handleDashboard} disabled={dashLoading}
            className="mt-4 w-full py-2.5 rounded-xl border border-emerald-300 text-emerald-700 hover:bg-emerald-100 font-semibold text-sm transition-colors flex items-center justify-center gap-2">
            {dashLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ExternalLink className="w-4 h-4" />}
            Open Stripe Payout Dashboard
          </button>
        )}
        {status && !status.chargesEnabled && status.connected && (
          <div className="mt-3 flex items-center gap-2 text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
            {status.detailsSubmitted ? "Account under review — payouts will activate shortly." : "Complete your Stripe onboarding to enable payouts."}
          </div>
        )}
      </div>

      {/* Fee breakdown */}
      <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100">
          <p className="font-bold text-gray-900 text-sm">How fees work — Pay as you sell</p>
          <p className="text-xs text-gray-400 mt-0.5">Fees are deducted automatically. Listing is always free.</p>
        </div>
        <div className="divide-y divide-gray-50">
          <div className="flex items-center justify-between px-5 py-3 text-sm">
            <div>
              <p className="font-semibold text-gray-800">Buyer pays</p>
              <p className="text-xs text-gray-400">Full item price</p>
            </div>
            <span className="font-black text-gray-900">100%</span>
          </div>
          <div className="flex items-center justify-between px-5 py-3 text-sm">
            <div>
              <p className="font-semibold text-[#F26B21]">Bazunk marketplace fee</p>
              <p className="text-xs text-gray-400">Business fee includes protection and support; private sellers pay 0%</p>
            </div>
            <span className="font-bold text-[#F26B21]">{feeEstimate ? `${mktRatePct}%` : "Calculating…"}</span>
          </div>
          <div className="px-5 py-3 text-xs text-gray-500">Bazunk covers platform card-processing costs from its fees. No additional Bazunk processing deduction is made from the item proceeds.</div>
          <div className="flex items-center justify-between px-5 py-3 text-sm bg-emerald-50/50">
            <div>
              <p className="font-bold text-emerald-700">Seller receives (net payout)</p>
              <p className="text-xs text-emerald-500">Released after admin review to your connected Stripe account. Stripe controls bank payout timing.</p>
            </div>
            <span className="font-black text-emerald-700">{feeEstimate ? `${sellerPct}%` : "Calculating…"}</span>
          </div>
        </div>
        <div className="px-5 py-3 border-t border-amber-50 bg-amber-50/30 flex items-start gap-2">
          <AlertCircle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
          <p className="text-xs text-amber-700">Personal sellers receive the item price. Business fees include protection and support. Refunds can reduce net proceeds; category rates are controlled by admin.</p>
        </div>

        {/* Fee calculator */}
        <div className="px-5 py-4 bg-gray-50 border-t border-gray-100">
          <p className="text-xs font-bold text-gray-700 mb-3">Fee Calculator</p>
          <div className="flex items-center gap-3">
            <div className="relative flex-1">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm font-semibold">£</span>
              <input
                type="number" min="0" step="0.01" value={saleAmount}
                onChange={e => setSaleAmount(e.target.value)}
                className="w-full pl-7 pr-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-[#4A5CE8]"
                placeholder="Sale price"
              />
            </div>
            <div className="text-xs text-gray-500 flex-shrink-0">sale price</div>
          </div>
          {feeEstimateError && <p role="alert" className="text-sm text-red-600 mt-3">{feeEstimateError}</p>}
          <select aria-label="Fee calculator category" value={feeCategory} onChange={e=>setFeeCategory(e.target.value)} className="w-full rounded-lg border px-3 py-2 mt-3 text-sm"><option value="">Default category rate</option>{SITE_CATEGORIES.map(category=><option key={category.slug} value={category.slug}>{category.name}</option>)}</select>
          {amount > 0 && feeEstimate && (
            <div className="mt-3 space-y-1.5 text-xs">
              <div className="flex justify-between text-gray-500">
                <span>Marketplace fee ({mktRatePct}%)</span>
                <span className="text-[#F26B21] font-semibold">−£{mktFee.toFixed(2)}</span>
              </div>
              <div className="flex justify-between font-bold text-gray-900 border-t border-gray-200 pt-1.5 mt-1">
                <span>You receive</span>
                <span className="text-emerald-600">£{net.toFixed(2)}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PaymentSection({ defaultTab = "payouts" }: { defaultTab?: "payouts" | "cards" }) {
  const { user } = useAuth();
  const [payTab, setPayTab] = useState<"payouts" | "cards">(defaultTab);
  const { getToken } = useClerkAuth();
  const [cards, setCards] = useState<{ id: string; brand: string; last4: string; expiry: string; name: string; default: boolean }[]>([]);
  const [cardError, setCardError] = useState("");
  const [cardBusy, setCardBusy] = useState(false);
  async function cardRequest(path: string, method = "GET") {
    const token = await getToken();
    if (!token) throw new Error("Sign in to manage payment cards");
    const response = await fetch("/api/stripe/payment-methods" + path, {
      method, headers: { Authorization: `Bearer ${token}` }, cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Payment method request failed");
    return data;
  }
  async function refreshCards() {
    try { setCards(await cardRequest("")); setCardError(""); }
    catch (e) { setCardError(e instanceof Error ? e.message : "Could not load cards"); }
  }
  useEffect(() => {
    if (payTab === "cards" && user?.email) void refreshCards();
  }, [payTab, user?.email]);
  async function addCard() {
    setCardBusy(true);
    try {
      const result = await cardRequest("/setup", "POST");
      if (!result.url) throw new Error("Stripe did not return a secure setup page");
      window.location.assign(result.url);
    } catch(e) { setCardError(e instanceof Error ? e.message : "Could not start card setup"); setCardBusy(false); }
  }
  async function removeCard(id: string) {
    setCardBusy(true);
    try { await cardRequest("/" + encodeURIComponent(id), "DELETE"); await refreshCards(); }
    catch(e) {setCardError(e instanceof Error ? e.message : "Could not remove card");}
    finally {setCardBusy(false);}
  }
  async function setDefaultCard(id: string) {
    setCardBusy(true);
    try { await cardRequest("/" + encodeURIComponent(id) + "/default", "POST"); await refreshCards(); }
    catch(e) {setCardError(e instanceof Error ? e.message : "Could not update default card");}
    finally {setCardBusy(false);}
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 flex flex-col" style={{ minHeight: 400 }}>
      <div className="p-5 border-b border-gray-100">
        <h2 className="font-bold text-gray-900">Payment & Payouts</h2>
        <p className="text-xs text-gray-400 mt-0.5">Manage how you pay and how you get paid</p>
        <div className="flex gap-1 bg-gray-100 rounded-xl p-1 mt-3 max-w-xs">
          {([
            { id: "payouts" as const, label: "Seller Payouts" },
            { id: "cards"   as const, label: "Payment Cards" },
          ]).map(t => (
            <button key={t.id} onClick={() => setPayTab(t.id)}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-all ${payTab === t.id ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {payTab === "payouts" && user && (
        <SellerPayoutsPanel user={{ email: user.email, name: user.name ?? undefined }} />
      )}

      {payTab === "cards" && (
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold text-gray-900">{cards.length} saved card{cards.length === 1 ? "" : "s"}</p>
              <p className="text-xs text-gray-600">Payment methods are managed securely by Stripe, not stored in this browser.</p>
            </div>
            <button type="button" disabled={cardBusy} onClick={addCard}
              className="rounded-lg bg-[#4A5CE8] px-4 py-2 text-white font-semibold text-sm disabled:opacity-50">Add Card via Stripe</button>
          </div>
          {cardError && <p role="alert" className="text-red-700 font-semibold text-sm">{cardError}</p>}
          {cards.map(card => (
            <div key={card.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-gray-200 p-4">
              <CreditCard className="h-6 w-6 text-[#4A5CE8]" />
              <div className="flex-1 min-w-[150px]">
                <p className="text-sm font-bold text-gray-900">{card.brand?.toUpperCase()} •••• {card.last4} {card.default ? "— Default" : ""}</p>
                <p className="text-xs text-gray-600">{card.name || "Payment card"} · Expires {card.expiry}</p>
              </div>
              {!card.default && <button disabled={cardBusy} onClick={() => setDefaultCard(card.id)}
                className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-bold text-gray-900">Set default</button>}
              <button disabled={cardBusy} onClick={() => removeCard(card.id)}
                className="rounded-lg border border-red-300 px-3 py-2 text-xs font-bold text-red-700">Remove</button>
            </div>
          ))}
          <p className="text-xs text-gray-600">Card details are entered only on Stripe's secure checkout page. Existing browser-only cards are not imported.</p>
        </div>
      )}

  </div>
  );
}

function AutoAcceptSection() {
  const [enabled, setEnabled] = useState(false);
  const [threshold, setThreshold] = useState(85);
  const [scope, setScope] = useState<"all" | "above50">("all");
  const [saved, setSaved] = useState(false);

  function handleSave() {
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5" style={{ minHeight: 400 }}>
      <h2 className="font-bold text-gray-900 mb-1">Auto-Accept Offers</h2>
      <p className="text-sm text-gray-500 mb-5">Automatically accept offers that meet your criteria — no manual review needed.</p>

      {/* Master toggle */}
      <div className="flex items-center justify-between p-4 bg-gray-50 rounded-xl border border-gray-200 mb-4">
        <div>
          <p className="text-sm font-semibold text-gray-800">Enable auto-accept</p>
          <p className="text-xs text-gray-400 mt-0.5">{enabled ? "Active — qualifying offers accepted instantly" : "Disabled — all offers need manual review"}</p>
        </div>
        <button
          onClick={() => setEnabled((v) => !v)}
          className={`relative inline-flex h-6 w-11 cursor-pointer rounded-full transition-colors duration-200 ${enabled ? "bg-[#4A5CE8]" : "bg-gray-300"}`}
        >
          <span className={`block w-5 h-5 rounded-full bg-white shadow m-0.5 transition-transform duration-200 ${enabled ? "translate-x-5" : "translate-x-0"}`} />
        </button>
      </div>

      {/* Settings (only shown when enabled) */}
      {enabled && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          {/* Threshold */}
          <div className="p-4 rounded-xl border border-gray-200">
            <div className="flex items-center justify-between mb-2">
              <p className="text-sm font-semibold text-gray-800">Minimum offer threshold</p>
              <span className="text-sm font-black text-[#4A5CE8]">{threshold}% of listing price</span>
            </div>
            <input
              type="range"
              min={50}
              max={100}
              step={5}
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              className="w-full accent-[#4A5CE8]"
            />
            <div className="flex justify-between text-[10px] text-gray-400 mt-1">
              <span>50% (lenient)</span>
              <span>100% (exact price)</span>
            </div>
            <p className="text-xs text-gray-500 mt-2">
              Offers at or above <span className="font-bold text-gray-700">{threshold}%</span> of your listing price will be auto-accepted.
            </p>
          </div>

          {/* Scope */}
          <div className="p-4 rounded-xl border border-gray-200">
            <p className="text-sm font-semibold text-gray-800 mb-3">Apply to</p>
            <div className="flex gap-3">
              {[
                { value: "all", label: "All listings" },
                { value: "above50", label: "Listings over £50" },
              ].map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setScope(opt.value as typeof scope)}
                  className={`flex-1 py-2 px-3 rounded-lg text-sm font-semibold border-2 transition-colors ${
                    scope === opt.value
                      ? "border-[#4A5CE8] bg-[#4A5CE8]/5 text-[#4A5CE8]"
                      : "border-gray-200 text-gray-500 hover:border-gray-300"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={handleSave}
            className={`w-full py-2.5 rounded-xl font-bold text-sm transition-all ${
              saved
                ? "bg-green-500 text-white"
                : "bg-[#4A5CE8] text-white hover:opacity-90"
            }`}
            data-testid="button-save-auto-accept"
          >
            {saved ? "✓ Settings Saved!" : "Save Settings"}
          </button>

          {saved && (
            <motion.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-xs text-green-600 text-center font-medium"
            >
              Auto-accept is now {enabled ? "active" : "disabled"} — threshold {threshold}%, applied to {scope === "all" ? "all listings" : "listings over £50"}.
            </motion.p>
          )}
        </motion.div>
      )}

      {/* Save confirmation when toggling off */}
      {!enabled && (
        <div className="mt-4">
          <button
            onClick={handleSave}
            className={`w-full py-2.5 rounded-xl font-bold text-sm transition-all ${
              saved
                ? "bg-green-500 text-white"
                : "bg-gray-200 text-gray-600 hover:bg-gray-300"
            }`}
            data-testid="button-save-auto-accept-disabled"
          >
            {saved ? "✓ Settings Saved!" : "Save Settings"}
          </button>
          {saved && (
            <motion.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-2 text-xs text-green-600 text-center font-medium"
            >
              Auto-accept disabled — all offers will require manual review.
            </motion.p>
          )}
        </div>
      )}
    </div>
  );
}

type StoreView = "setup" | "overview" | "edit";
type EditTab = "basic" | "contact" | "business" | "policies" | "social" | "settings";

const EDIT_TABS: { id: EditTab; label: string; icon: React.ElementType }[] = [
  { id: "basic",    label: "Basic Information", icon: Info },
  { id: "contact",  label: "Contact Details",   icon: Phone },
  { id: "business", label: "Business Info",     icon: Building2 },
  { id: "policies", label: "Policies",          icon: FileText },
  { id: "social",   label: "Social Media",      icon: Share2 },
  { id: "settings", label: "Store Settings",    icon: Settings },
];

function Toggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      className={`relative inline-flex h-6 w-11 cursor-pointer rounded-full transition-colors duration-200 flex-shrink-0 ${on ? "bg-[#4A5CE8]" : "bg-gray-300"}`}
    >
      <span className={`block w-5 h-5 rounded-full bg-white shadow m-0.5 transition-transform duration-200 ${on ? "translate-x-5" : "translate-x-0"}`} />
    </button>
  );
}

const COVER_PRESETS = [
  { id: "navy",    style: "linear-gradient(135deg,#3B4FD8,#1A1D2E)" },
  { id: "orange",  style: "linear-gradient(135deg,#F26B21,#1A1D2E)" },
  { id: "purple",  style: "linear-gradient(135deg,#7C3AED,#3B4FD8)" },
  { id: "emerald", style: "linear-gradient(135deg,#059669,#1A1D2E)" },
  { id: "red",     style: "linear-gradient(135deg,#DC2626,#7C3AED)" },
  { id: "sky",     style: "linear-gradient(135deg,#0EA5E9,#3B4FD8)" },
  { id: "amber",   style: "linear-gradient(135deg,#F59E0B,#F26B21)" },
  { id: "steel",   style: "linear-gradient(135deg,#334155,#1A1D2E)" },
];

const LOGO_COLORS = [
  "from-[#3B4FD8] to-[#1A1D2E]",
  "from-[#F26B21] to-[#1A1D2E]",
  "from-[#7C3AED] to-[#3B4FD8]",
  "from-[#059669] to-[#1A1D2E]",
  "from-[#DC2626] to-[#7C3AED]",
  "from-[#0EA5E9] to-[#3B4FD8]",
];

function MyStoreSection({ onNavigate, settingsPage = false }: { onNavigate: (section: string) => void; settingsPage?: boolean }) {
  const { user } = useAuth();
  const { getToken } = useClerkAuth();
  const [ratingText, setRatingText] = useState("New");
  useEffect(() => {
    if (!user?.email) return;
    fetch(`/api/sellers/reputation?email=${encodeURIComponent(user.email)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!d) return;
        if (d.positivePercent !== null) setRatingText(`${d.positivePercent}% positive`);
        else if (d.reviews?.total > 0) setRatingText(`${d.reviews.total} review${d.reviews.total === 1 ? "" : "s"}`);
      })
      .catch(() => {});
  }, [user?.email]);
  const [myListings, setMyListings] = useState<StoredListing[]>([]);
  useEffect(() => { fetchMyListings(user?.email ?? '', getToken).then(setMyListings); }, [user?.email, getToken]);

  const storeKey = user?.email ? `sbd_my_store_${user.email}` : null;
  const [storeLoadedKey, setStoreLoadedKey] = useState<string | null>(null);
  const [view, setView] = useState<StoreView>("setup");
  const [editTab, setEditTab] = useState<EditTab>(settingsPage ? "settings" : "basic");
  useEffect(() => { if (settingsPage) { setView("edit"); setEditTab("settings"); } }, [settingsPage, storeLoadedKey]);
  const [copied, setCopied] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [logoColorIdx, setLogoColorIdx] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);

  /* setup form */
  const [setupCover, setSetupCover] = useState(COVER_PRESETS[2].style);
  const [saveError, setSaveError] = useState("");
  const [savedNotice, setSavedNotice] = useState("");
  const [storeName, setStoreName] = useState("");
  const [storeCategory, setStoreCategory] = useState("Electronics & Technology");
  const [storeDesc, setStoreDesc] = useState("");
  const [businessType, setBusinessType] = useState("individual");

  /* store data */
  const [store, setStore] = useState<{
    name: string; category: string; description: string; businessType: string;
    slug: string; totalViews: number; followers: number; activeItems: number;
    coverStyle?: string; coverImage?: string; logoColorIdx?: number;
    contact?: typeof contact; taxId?: string; payments?: string[]; shipping?: string[];
    policies?: typeof policies; social?: typeof social; storeSettings?: typeof storeSettings;
  }>({ name: "", category: "", description: "", businessType: "individual", slug: "", totalViews: 0, followers: 0, activeItems: 0, coverStyle: COVER_PRESETS[0].style });

  useEffect(() => {
    if (!storeKey) {
      setView("setup");
      setStore({ name: "", category: "", description: "", businessType: "individual", slug: "", totalViews: 0, followers: 0, activeItems: 0, coverStyle: COVER_PRESETS[0].style });
      setStoreLoadedKey(null);
      return;
    }
    setSaveError(""); setSavedNotice("");
    setContact({ email: "", phone: "", address: "", hours: "", website: "" });
    setTaxId(""); setPayments([]); setShipping([]);
    setPolicies({ returns: "", shipping: "", additional: "" });
    setSocial({ facebook: "", instagram: "", twitter: "" }); setLogoColorIdx(0);
    try {
      const saved = localStorage.getItem(storeKey);
      if (saved) {
        const data = JSON.parse(saved);
        setStore(data); setView("overview"); setLogoColorIdx(data.logoColorIdx ?? 0);
        setContact(data.contact ?? { email: "", phone: "", address: "", hours: "", website: "" });
        setTaxId(data.taxId ?? ""); setPayments(data.payments ?? []); setShipping(data.shipping ?? []);
        setPolicies(data.policies ?? { returns: "", shipping: "", additional: "" });
        setSocial(data.social ?? { facebook: "", instagram: "", twitter: "" });
        setStoreSettings(data.storeSettings ?? { autoAccept: false, inventoryCount: true, vacation: false, emailNotifications: true });
      }
      else setView("setup");
    } catch { setView("setup"); }
    setStoreLoadedKey(storeKey);
  }, [storeKey]);

  /* edit tabs state */
  const [contact, setContact] = useState({ email: "", phone: "", address: "", hours: "Monday - Friday: 9:00 AM - 6:00 PM\nSaturday: 10:00 AM - 4:00 PM\nSunday: Closed", website: "" });
  const [taxId, setTaxId] = useState("");
  const [payments, setPayments] = useState<string[]>([]);
  const [shipping, setShipping] = useState<string[]>([]);
  const [policies, setPolicies] = useState({ returns: "30 days", shipping: "3-4 handling", additional: "" });
  const [social, setSocial] = useState({ facebook: "", instagram: "", twitter: "" });
  const [storeSettings, setStoreSettings] = useState({ autoAccept: false, inventoryCount: true, vacation: false, emailNotifications: true });

  function saveStore(updates: Partial<typeof store>) {
    const next = { ...store, ...updates };
    if (!storeKey || storeLoadedKey !== storeKey) return false;
    try { localStorage.setItem(storeKey, JSON.stringify(next)); setStore(next); setSaveError(""); return true; }
    catch { setSaveError("Could not save store details. Try a smaller cover photo or check your browser storage."); return false; }
  }

  function saveDetails() {
    if (!store.name.trim() || !store.description.trim()) { setSaveError("Add a store name and description before saving."); return; }
    if (saveStore({ contact, taxId, payments, shipping, policies, social, storeSettings, logoColorIdx })) {
      setSavedNotice("Store details saved in this browser."); setView("overview");
    }
  }

  function handleCreate() {
    if (!storeName.trim() || !storeDesc.trim() || !storeKey || storeLoadedKey !== storeKey) return;
    const newStore = {
      name: storeName.trim(), category: storeCategory,
      description: storeDesc || storeName, businessType,
      slug: storeName.toLowerCase().replace(/\s+/g, "-") + "-" + Math.random().toString(36).slice(2, 8),
      totalViews: 0, followers: 0, activeItems: 0,
      coverStyle: setupCover,
    };
    try { localStorage.setItem(storeKey, JSON.stringify(newStore)); setStore(newStore); }
    catch { setSaveError("Could not create your store. Check your browser storage and try again."); return; }
    setView("overview");
  }

  async function handleCopy() {
    try { await navigator.clipboard.writeText(storeUrl); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setSaveError("Could not copy the link. Select and copy your seller profile link below."); }
  }

  function handleCoverFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 2 * 1024 * 1024) { setSaveError("Choose an image smaller than 2 MB."); return; }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string;
      saveStore({ coverImage: dataUrl, coverStyle: undefined });
      setCoverPickerOpen(false);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  /* store health checklist */
  const healthItems = [
    { label: "Store name set",        done: !!store.name },
    { label: "Description added",     done: !!store.description },
    { label: "Category chosen",       done: !!store.category },
    { label: "Cover photo set",       done: !!(store.coverImage) },
    { label: "Contact email added",   done: !!contact.email },
    { label: "Social link added",     done: !!(social.facebook || social.instagram || social.twitter) },
  ];
  const healthScore = Math.round((healthItems.filter(h => h.done).length / healthItems.length) * 100);

  const storeUrl = `${window.location.origin}/seller/${encodeURIComponent(user?.email ?? "")}`;

  /* ─── SETUP ─── */
  if (view === "setup") {
    return (
      <div className="bz-store-setup space-y-5 p-4 sm:p-6">
      <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
        <div className="px-6 sm:px-8 py-9 text-white relative overflow-hidden" style={{ background: "linear-gradient(115deg,#0c75db,#0953aa 58%,#f5821b)" }}>
          <div className="absolute -right-8 -top-8 w-48 h-48 rounded-full bg-white/5" />
          <div className="absolute right-16 bottom-0 w-28 h-28 rounded-full bg-white/5" />
          <div className="relative">
            <div className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center mb-4">
              <Store className="w-7 h-7 text-white" />
            </div>
            <h2 className="text-2xl font-black mb-1">Open Your Own Store</h2>
            <p className="text-sm !text-white/90">Give your store a style of its own, manage listings and grow your sales.</p>
            <div className="flex flex-wrap gap-4 mt-5">
              {[["✓", "Custom store branding"], ["✓", "Listings & sales tools"], ["✓", "Promote your brand"]].map(([icon, text]) => (
                <span key={text} className="flex items-center gap-1.5 text-sm !text-white/90"><span>{icon}</span>{text}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="grid lg:grid-cols-[1.1fr_1fr] gap-6 p-5 sm:p-7">
        <div>
          {saveError && <p role="alert" className="mb-4 text-sm text-red-500">{saveError}</p>}
          <h3 className="text-base font-bold text-gray-900 mb-5">Store details</h3>
          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">Store Name *</label>
                <input maxLength={80} aria-label="Store name" value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="e.g. Easydeals"
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8]" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">Category *</label>
                <select aria-label="Store category" value={storeCategory} onChange={(e) => setStoreCategory(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] bg-white">
                  {["Electronics & Technology","Fashion & Clothing","Home & Garden","Gaming","Sports & Outdoors","Toys & Hobbies","Books & Music","Other"].map(c => <option key={c}>{c}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">Store Description *</label>
              <textarea aria-label="Store description" value={storeDesc} onChange={(e) => setStoreDesc(e.target.value)}
                placeholder="Tell buyers what your store is about..." rows={3} maxLength={500}
                className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] resize-none" />
              <p className="text-[10px] text-gray-400 mt-1">{500 - storeDesc.length} chars left</p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-2">Business Type</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[["individual","Individual Seller"],["registered","Registered Business"],["llc","Limited Liability Co."],["corporation","Corporation"]].map(([val, label]) => (
                  <label key={val} className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border-2 cursor-pointer transition-colors ${businessType === val ? "border-[#4A5CE8] bg-blue-50/40" : "border-gray-200 hover:border-gray-300"}`}>
                    <input type="radio" value={val} checked={businessType === val} onChange={() => setBusinessType(val)} className="accent-[#4A5CE8]" />
                    <span className="text-sm text-gray-700">{label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <div className="mt-5"><p className="text-xs font-bold text-foreground mb-2">Choose your store colours</p><div className="flex flex-wrap gap-2">{COVER_PRESETS.map(preset => <button key={preset.id} aria-label={`Choose ${preset.id} theme`} aria-pressed={setupCover === preset.style} onClick={() => setSetupCover(preset.style)} className={`w-9 h-9 rounded-xl border-2 ${setupCover === preset.style ? "border-foreground ring-2 ring-violet-400" : "border-transparent"}`} style={{background: preset.style}} />)}</div></div>
          <button onClick={handleCreate} disabled={!storeName.trim() || !storeDesc.trim() || !storeKey || storeLoadedKey !== storeKey}
            className="mt-6 w-full py-3 rounded-xl bg-gradient-to-r from-violet-600 to-pink-500 text-white font-bold text-sm hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2">
            <Store className="w-4 h-4" /> Create Store
          </button>
        <p className="text-xs text-muted-foreground mt-3">Your branding and store details save in this browser. Your public seller profile and listings are managed separately.</p>
        </div>
        <aside className="bazunk-store-preview rounded-2xl border border-[#42648b] bg-[#102746] overflow-hidden self-start">
          <div className="p-6" style={{background: setupCover}}><span className="text-xs font-bold !text-white/80 uppercase tracking-widest">Live brand preview</span><div className="w-14 h-14 rounded-2xl bg-black/20 mt-5 flex items-center justify-center !text-white text-2xl font-black">{storeName.trim().charAt(0).toUpperCase() || "B"}</div><h3 className="text-2xl font-black !text-white mt-4 break-words">{storeName.trim() || "Your store starts here"}</h3><p className="text-sm !text-white/80 mt-1">{storeCategory}</p></div>
          <div className="p-5 !bg-[#102746] !text-white"><p className="text-sm !text-white break-words">{storeDesc || "Tell buyers what makes your collection special."}</p><div className="mt-5 space-y-3">{[{label:"Add your store name",done:!!storeName.trim()},{label:"Describe what you sell",done:!!storeDesc.trim()},{label:"Choose your category",done:!!storeCategory}].map(step => <div key={step.label} className="flex items-center gap-2 text-xs !text-slate-200"><CheckCircle2 className={`w-4 h-4 ${step.done ? "text-emerald-500" : "text-muted-foreground"}`}/>{step.label}</div>)}</div><p className="text-xs !text-slate-200 mt-5 leading-relaxed">After setup, customise your cover, contact details, social links and policies.</p></div>
        </aside>
        </div>
      </div>
      <StoreToolkit onNavigate={onNavigate}/>
      </div>
    );
  }

  /* ─── EDIT ─── */
  if (view === "edit") {
    return (
      <div className="bz-store-edit bg-white rounded-2xl border border-gray-100 overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <button onClick={() => setView("overview")} className="flex items-center gap-1.5 text-sm text-[#4A5CE8] font-semibold mb-1 hover:underline">
              <ChevronRight className="w-3.5 h-3.5 rotate-180" /> Back to Store Overview
            </button>
            <h2 className="text-xl font-black text-gray-900">Edit Store</h2>
            <p className="text-xs text-gray-400">Update your store information and settings</p>
          </div>
          <button onClick={saveDetails}
            className="px-5 py-2.5 rounded-xl bg-[#F59E0B] text-white font-bold text-sm hover:opacity-90 transition-opacity shadow-sm">
            Save Changes
          </button>
        </div>

        {saveError && <p role="alert" className="px-6 py-3 text-sm text-red-500">{saveError}</p>}
        <div className="flex flex-col sm:flex-row">
          {/* Left nav */}
          <nav className="w-full sm:w-52 flex-shrink-0 border-r border-gray-100 py-4">
            {EDIT_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = editTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setEditTab(tab.id)}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-sm transition-colors text-left ${active ? "bg-[#3B4FD8] text-white font-semibold" : "text-gray-600 hover:bg-gray-50"}`}
                >
                  <Icon className="w-4 h-4 flex-shrink-0" /> {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Content */}
          <div className="flex-1 p-6 overflow-y-auto" style={{ maxHeight: 600 }}>

            {editTab === "basic" && (
              <div>
                <h3 className="text-lg font-bold text-gray-900 mb-5">Basic Information</h3>
                <div className="grid sm:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">Store Name *</label>
                    <input value={store.name} onChange={e => setStore({ ...store, name: e.target.value })} className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8]" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">Category *</label>
                    <select value={store.category} onChange={e => setStore({ ...store, category: e.target.value })} className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] bg-white">
                      {["Electronics & Technology", "Fashion & Clothing", "Home & Garden", "Gaming", "Sports & Outdoors", "Toys & Hobbies", "Books & Music", "Other"].map((c) => <option key={c}>{c}</option>)}
                    </select>
                  </div>
                </div>
                <div className="mb-4">
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Store Description *</label>
                  <textarea value={store.description} onChange={e => setStore({ ...store, description: e.target.value })} rows={4} maxLength={500} className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] resize-none" />
                  <p className="text-[10px] text-gray-400 mt-1">{500 - store.description.length} characters remaining</p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-2">Business Type</label>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {[["individual", "Individual Seller"], ["registered", "Registered Business"], ["llc", "Limited Liability Company"], ["corporation", "Corporation"]].map(([val, label]) => (
                      <label key={val} className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border-2 cursor-pointer transition-colors ${store.businessType === val ? "border-[#4A5CE8] bg-blue-50/40" : "border-gray-200"}`}>
                        <input type="radio" value={val} checked={store.businessType === val} onChange={() => setStore({ ...store, businessType: val })} name="biztype" className="accent-[#4A5CE8]" />
                        <span className="text-sm text-gray-700">{label}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="mt-5 flex justify-end">
                  <button onClick={saveDetails} className="px-6 py-2.5 rounded-xl bg-[#F59E0B] text-white font-bold text-sm hover:opacity-90 transition-opacity">Save Changes</button>
                </div>
              </div>
            )}

            {editTab === "contact" && (
              <div>
                <h3 className="text-lg font-bold text-gray-900 mb-5">Contact Details</h3>
                <div className="grid sm:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">Contact Email</label>
                    <input value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} placeholder="contact@yourstore.com" className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8]" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">Contact Phone</label>
                    <input value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} placeholder="+1 (555) 123-4567" className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8]" />
                  </div>
                </div>
                <div className="mb-4">
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Business Address</label>
                  <textarea value={contact.address} onChange={(e) => setContact({ ...contact, address: e.target.value })} placeholder="123 Business St, City, State, ZIP" rows={3} className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] resize-none" />
                </div>
                <div className="mb-4">
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Store Hours</label>
                  <textarea value={contact.hours} onChange={(e) => setContact({ ...contact, hours: e.target.value })} rows={3} className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] resize-none" />
                </div>
                <div className="mb-5">
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Website URL</label>
                  <input value={contact.website} onChange={(e) => setContact({ ...contact, website: e.target.value })} placeholder="https://yourwebsite.com" className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8]" />
                </div>
                <div className="flex justify-end">
                  <button onClick={saveDetails} className="px-6 py-2.5 rounded-xl bg-[#F59E0B] text-white font-bold text-sm hover:opacity-90 transition-opacity">Save Changes</button>
                </div>
              </div>
            )}

            {editTab === "business" && (
              <div>
                <h3 className="text-lg font-bold text-gray-900 mb-5">Business Information</h3>
                <div className="mb-5">
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Tax ID / EIN</label>
                  <input value={taxId} onChange={(e) => setTaxId(e.target.value)} placeholder="XX-XXXXXXX" className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8]" />
                  <p className="text-[10px] text-gray-400 mt-1">For registered businesses only</p>
                </div>
                <div className="mb-5">
                  <p className="text-xs font-semibold text-gray-600 mb-2">Payment Methods Accepted</p>
                  <div className="grid sm:grid-cols-3 gap-2">
                    {["Credit Cards", "PayPal", "Apple Pay", "Google Pay", "Bitcoin", "Bank Transfer"].map((m) => (
                      <label key={m} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                        <input type="checkbox" className="accent-[#4A5CE8]" checked={payments.includes(m)} onChange={() => setPayments((p) => p.includes(m) ? p.filter((x) => x !== m) : [...p, m])} />
                        {m}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="mb-5">
                  <p className="text-xs font-semibold text-gray-600 mb-2">Shipping Zones</p>
                  <div className="space-y-2">
                    {["Local (Same City)", "Regional (Same State)", "National", "International"].map((z) => (
                      <label key={z} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                        <input type="checkbox" className="accent-[#4A5CE8]" checked={shipping.includes(z)} onChange={() => setShipping((s) => s.includes(z) ? s.filter((x) => x !== z) : [...s, z])} />
                        {z}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="flex justify-end">
                  <button onClick={saveDetails} className="px-6 py-2.5 rounded-xl bg-[#F59E0B] text-white font-bold text-sm hover:opacity-90 transition-opacity">Save Changes</button>
                </div>
              </div>
            )}

            {editTab === "policies" && (
              <div>
                <h3 className="text-lg font-bold text-gray-900 mb-5">Store Policies</h3>
                {[["returns", "Return Policy"], ["shipping", "Shipping Policy"], ["additional", "Additional Policies"]].map(([key, label]) => (
                  <div key={key} className="mb-4">
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">{label}</label>
                    <textarea
                      value={policies[key as keyof typeof policies]}
                      onChange={(e) => setPolicies({ ...policies, [key]: e.target.value })}
                      placeholder={key === "additional" ? "Privacy policy, terms of service, warranty information..." : ""}
                      rows={4}
                      className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] resize-none"
                    />
                  </div>
                ))}
                <div className="flex justify-end mt-2">
                  <button onClick={saveDetails} className="px-6 py-2.5 rounded-xl bg-[#F59E0B] text-white font-bold text-sm hover:opacity-90 transition-opacity">Save Changes</button>
                </div>
              </div>
            )}

            {editTab === "social" && (
              <div>
                <h3 className="text-lg font-bold text-gray-900 mb-1">Social Media Links</h3>
                <p className="text-sm text-gray-400 mb-5">Connect your social media accounts to build trust with customers</p>
                {[
                  { key: "facebook",  label: "Facebook Page",     placeholder: "https://facebook.com/yourstore",  bg: "bg-blue-600",  icon: "f" },
                  { key: "instagram", label: "Instagram Profile",  placeholder: "https://instagram.com/yourstore", bg: "bg-pink-500",  icon: "in" },
                  { key: "twitter",   label: "Twitter / X Profile",placeholder: "https://twitter.com/yourstore",   bg: "bg-sky-500",   icon: "𝕏" },
                ].map(({ key, label, placeholder, bg, icon }) => (
                  <div key={key} className="flex items-center gap-3 mb-4">
                    <div className={`w-10 h-10 rounded-xl ${bg} flex items-center justify-center text-white font-bold text-sm flex-shrink-0`}>{icon}</div>
                    <div className="flex-1">
                      <label className="block text-xs font-semibold text-gray-600 mb-1">{label}</label>
                      <input
                        value={social[key as keyof typeof social]}
                        onChange={(e) => setSocial({ ...social, [key]: e.target.value })}
                        placeholder={placeholder}
                        className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8]"
                      />
                    </div>
                  </div>
                ))}
                <div className="flex justify-end mt-4">
                  <button onClick={saveDetails} className="px-6 py-2.5 rounded-xl bg-[#F59E0B] text-white font-bold text-sm hover:opacity-90 transition-opacity">Save Changes</button>
                </div>
              </div>
            )}

            {editTab === "settings" && (
              <div>
                <h3 className="text-lg font-bold text-gray-900 mb-5">Store Settings</h3>
                <p className="text-sm text-muted-foreground mb-4">Manage your selling preferences through the connected account tools.</p>
                <div className="grid sm:grid-cols-2 gap-3 mb-7">{[{label:"Offer acceptance",section:"auto-accept",icon:Handshake},{label:"Notifications & profile",section:"profile",icon:Bell},{label:"Pause individual listings",section:"my-listings",icon:PauseCircle},{label:"Payout settings",section:"seller-payouts",icon:Banknote}].map(({label,section,icon:Icon}) => <button key={section} onClick={() => onNavigate(section)} className="flex items-center gap-3 p-4 rounded-xl border border-border bg-background text-foreground text-sm font-semibold hover:border-blue-400"><Icon className="w-5 h-5 text-blue-600"/>{label}<ArrowRight className="w-4 h-4 ml-auto"/></button>)}</div>

                {/* Danger Zone */}
                <div>
                  <h4 className="text-base font-bold text-gray-900 mb-3">Danger Zone</h4>
                  <div className="border-2 border-red-200 rounded-xl p-5">
                    <p className="text-sm font-bold text-red-600 mb-1">Delete Store</p>
                    <p className="text-xs text-red-400 mb-4">Remove the store details saved in this browser. Your listings and orders are kept.</p>
                    <button
                      onClick={() => { if (!window.confirm("Remove your saved store details from this browser? Your listings and orders will be kept.")) return; if (storeKey) { try { localStorage.removeItem(storeKey); } catch {} } setView("setup"); }}
                      className="px-5 py-2.5 rounded-xl bg-red-500 text-white font-bold text-sm hover:bg-red-600 transition-colors flex items-center gap-2"
                    >
                      <AlertTriangle className="w-4 h-4" /> Delete Store
                    </button>
                  </div>
                </div>
              </div>
            )}

          </div>
        </div>
      </div>
    );
  }

  /* ─── OVERVIEW ─── */
  return (
    <div className="space-y-5 p-4 sm:p-6">
      {saveError && <p role="alert" className="text-sm text-red-500">{saveError}</p>}
      {savedNotice && <p role="status" className="text-sm text-emerald-600">{savedNotice}</p>}
      <StoreToolkit onNavigate={onNavigate} />
      {/* Hidden file input for cover upload */}
      <input ref={coverInputRef} type="file" accept="image/*" className="hidden" onChange={handleCoverFile} />

      {/* Store card */}
      <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
        {/* Cover */}
        <div className="h-36 relative overflow-hidden">
          {store.coverImage ? (
            <img src={store.coverImage} alt="Store cover" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full" style={{ background: store.coverStyle || COVER_PRESETS[0].style }} />
          )}

          {/* Change Cover button */}
          <div className="absolute bottom-3 right-3">
            <button
              onClick={() => setCoverPickerOpen(v => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/50 text-white text-xs font-semibold backdrop-blur-sm hover:bg-black/70 transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" /> Change Cover
            </button>

            {/* Cover picker dropdown */}
            <AnimatePresence>
              {coverPickerOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.96 }}
                  transition={{ duration: 0.15 }}
                  className="absolute bottom-full right-0 mb-2 w-56 bg-white rounded-2xl shadow-2xl border border-gray-100 p-3 z-10"
                >
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">Choose a gradient</p>
                  <div className="grid grid-cols-4 gap-2 mb-3">
                    {COVER_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        onClick={() => { saveStore({ coverStyle: preset.style, coverImage: undefined }); setCoverPickerOpen(false); }}
                        className="h-8 rounded-lg border-2 transition-all hover:scale-110"
                        style={{
                          background: preset.style,
                          borderColor: store.coverStyle === preset.style && !store.coverImage ? "#4A5CE8" : "transparent",
                        }}
                      />
                    ))}
                  </div>
                  <button
                    onClick={() => { setCoverPickerOpen(false); coverInputRef.current?.click(); }}
                    className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl border-2 border-dashed border-gray-200 text-xs font-semibold text-gray-500 hover:border-[#4A5CE8] hover:text-[#4A5CE8] transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" /> Upload Photo
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Profile row */}
        <div className="px-5 pb-5">
          <div className="flex items-end justify-between -mt-8 mb-3">
            {/* Clickable avatar — cycles logo colour */}
            <button
              onClick={() => { const next = (logoColorIdx + 1) % LOGO_COLORS.length; if (saveStore({ logoColorIdx: next })) setLogoColorIdx(next); }}
              title="Click to change colour"
              className={`w-16 h-16 rounded-2xl bg-gradient-to-br ${LOGO_COLORS[logoColorIdx]} border-4 border-white shadow-lg flex items-center justify-center hover:scale-105 transition-transform`}
            >
              <span className="text-white font-black text-xl">{store.name.charAt(0).toUpperCase()}</span>
            </button>
            <div className="flex items-center gap-2 mt-10">
              <button onClick={() => setPreviewOpen(true)} className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#3B4FD8] text-white text-sm font-semibold hover:opacity-90 transition-opacity">
                <Eye className="w-3.5 h-3.5" /> Preview
              </button>
              <button onClick={() => { setEditTab("basic"); setView("edit"); }} className="flex items-center gap-1.5 px-4 py-2 rounded-xl border-2 border-gray-200 text-gray-700 text-sm font-semibold hover:border-[#4A5CE8] hover:text-[#4A5CE8] transition-colors">
                <Edit className="w-3.5 h-3.5" /> Edit Store
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2 mb-0.5">
            <p className="font-black text-gray-900 text-lg">{store.name}</p>
            <span className="text-[10px] font-bold bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">Active</span>
          </div>
          <p className="text-xs text-gray-400">{store.category}</p>
          <p className="text-sm text-gray-500 mt-1">{store.description}</p>
          <p className="text-xs text-muted-foreground mt-3">Branding saves in this browser. Share your public seller profile below.</p>
          <div className="flex items-center gap-1.5 mt-2">
            <Globe className="w-3.5 h-3.5 text-[#4A5CE8]" />
            <span className="text-xs text-[#4A5CE8] font-medium break-all">{storeUrl}</span>
            <button aria-label={copied ? "Seller profile link copied" : "Copy seller profile link"} onClick={handleCopy} className="p-1 rounded text-gray-400 hover:text-gray-600 transition-colors">
              {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
            </button>
            <button
              onClick={() => window.open(storeUrl, "_blank", "noopener,noreferrer")}
              className="ml-auto flex items-center gap-1 text-xs text-gray-400 hover:text-[#4A5CE8] transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Open
            </button>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Listing Views",  value: myListings.reduce((total, item) => total + (item.views || 0), 0),  icon: Eye,     color: "text-[#4A5CE8]", bg: "bg-blue-50" },
          { label: "Item Watchers", value: myListings.reduce((total, item) => total + (item.watchers || 0), 0),   icon: Users,   color: "text-pink-500",  bg: "bg-pink-50" },
          { label: "Active Items", value: myListings.filter(l => l.status === "active").length, icon: Package, color: "text-[#F26B21]", bg: "bg-orange-50" },
          { label: "Rating",       value: ratingText,        icon: Star,    color: "text-amber-500", bg: "bg-amber-50" },
        ].map(({ label, value, icon: Icon, color, bg }) => (
          <div key={label} className="bg-white rounded-2xl border border-gray-100 p-4">
            <div className={`w-9 h-9 rounded-xl ${bg} flex items-center justify-center mb-3`}>
              <Icon className={`w-4 h-4 ${color}`} />
            </div>
            <p className="text-xs text-gray-400 mb-0.5">{label}</p>
            <p className="text-xl font-black text-gray-900">{value}</p>
          </div>
        ))}
      </div>

      {/* Store Health + Mini Chart */}
      <div className="grid lg:grid-cols-2 gap-4">
        {/* Store Health */}
        <div className="bg-white rounded-2xl border border-gray-100 p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-emerald-500" />
              <p className="font-bold text-gray-900 text-sm">Store Health</p>
            </div>
            <span className={`text-sm font-black ${healthScore >= 80 ? "text-emerald-600" : healthScore >= 50 ? "text-amber-500" : "text-red-500"}`}>
              {healthScore}%
            </span>
          </div>
          {/* Progress bar */}
          <div className="h-1.5 bg-gray-100 rounded-full mb-4 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${healthScore >= 80 ? "bg-emerald-500" : healthScore >= 50 ? "bg-amber-400" : "bg-red-400"}`}
              style={{ width: `${healthScore}%` }}
            />
          </div>
          <div className="space-y-2">
            {healthItems.map(({ label, done }) => (
              <div key={label} className="flex items-center gap-2">
                <div className={`w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0 ${done ? "bg-emerald-100" : "bg-gray-100"}`}>
                  {done
                    ? <Check className="w-2.5 h-2.5 text-emerald-600" />
                    : <span className="w-1.5 h-1.5 rounded-full bg-gray-300 block" />}
                </div>
                <span className={`text-xs ${done ? "text-gray-700" : "text-gray-400"}`}>{label}</span>
                {!done && (
                  <button
                    onClick={() => { if (label === "Cover photo set") { setCoverPickerOpen(true); } else { setEditTab(label === "Social link added" ? "social" : label === "Contact email added" ? "contact" : "basic"); setView("edit"); } }}
                    className="ml-auto text-[10px] text-[#4A5CE8] font-bold hover:underline"
                  >Fix →</button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl p-6 text-white" style={{background:"linear-gradient(135deg,#0d9488,#2563eb)"}}><TrendingUp className="w-7 h-7 !text-white mb-4"/><h3 className="font-black text-lg !text-white">Build buyer confidence</h3><p className="text-sm !text-white/85 mt-2 leading-relaxed">Complete verification, keep listings accurate and reply promptly to buyer questions.</p><div className="flex flex-wrap gap-2 mt-5"><button onClick={() => onNavigate("verification")} className="px-4 py-2 rounded-xl bg-black/20 !text-white text-xs font-bold">Get verified</button><Link href={storeUrl} className="px-4 py-2 rounded-xl bg-black/20 !text-white text-xs font-bold">Reviews & seller profile</Link></div></div>
      </div>

      {/* Quick Actions + Recent Listings */}
      <div className="grid lg:grid-cols-2 gap-4">
        {/* Quick Actions */}
        <div className="bg-white rounded-2xl border border-gray-100 p-5">
          <div className="flex items-center gap-2 mb-4">
            <Zap className="w-4 h-4 text-[#F26B21]" />
            <p className="font-bold text-gray-900 text-sm">Quick Actions</p>
          </div>
          <div className="space-y-1">
            {([
              { label: "Add New Listing",  icon: Plus,      color: "bg-emerald-100 text-emerald-600", action: () => window.open("/sell/direct", "_blank") },
              { label: "Bundle Deal",      icon: Package,   color: "bg-blue-100 text-blue-600",       action: () => window.open("/bundle", "_blank") },
              { label: "Promote Listings",    icon: Megaphone, color: "bg-purple-100 text-purple-600",   action: () => onNavigate("promotions") },
              { label: "View Analytics",   icon: BarChart2, color: "bg-sky-100 text-sky-600",         action: () => onNavigate("sales") },
              { label: "Manage Sales",     icon: Tag,       color: "bg-orange-100 text-orange-600",   action: () => onNavigate("sales") },
              { label: "Edit Store Info",  icon: Edit,      color: "bg-gray-100 text-gray-600",       action: () => { setEditTab("basic"); setView("edit"); } },
            ] as { label: string; icon: React.ElementType; color: string; action: () => void }[]).map(({ label, icon: Icon, color, action }) => (
              <button key={label} onClick={action}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-gray-50 transition-colors group w-full text-left">
                <div className={`w-7 h-7 rounded-lg ${color} flex items-center justify-center flex-shrink-0`}>
                  <Icon className="w-3.5 h-3.5" />
                </div>
                <span className="text-sm font-medium text-gray-700 group-hover:text-gray-900 flex-1">{label}</span>
                <ArrowRight className="w-3.5 h-3.5 text-gray-300 group-hover:text-gray-500 transition-colors" />
              </button>
            ))}
          </div>
        </div>

        {/* Recent Listings */}
        <div className="bg-white rounded-2xl border border-gray-100 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-[#4A5CE8]" />
              <p className="font-bold text-gray-900 text-sm">Recent Listings</p>
            </div>
            <button onClick={() => window.open("/browse", "_blank")} className="text-xs text-[#4A5CE8] font-semibold hover:underline">View All</button>
          </div>
          {myListings.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <div className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center mb-3">
                <Package className="w-5 h-5 text-gray-300" />
              </div>
              <p className="text-xs font-semibold text-gray-400 mb-2">No listings yet</p>
              <button onClick={() => window.open("/sell/direct", "_blank")}
                className="text-xs text-[#4A5CE8] font-bold hover:underline flex items-center gap-1">
                <Plus className="w-3 h-3" /> Add your first item
              </button>
            </div>
          ) : (
            <div className="space-y-1">
              {myListings.slice(0, 4).map((listing) => (
                <div key={listing.id} className="flex items-center gap-2.5 py-1.5 border-b border-gray-50 last:border-0 hover:bg-gray-50/50 rounded-lg px-1 -mx-1 transition-colors group">
                  <Link href={`/listing/${listing.publicId ?? listing.id}`} className="w-9 h-9 rounded-lg bg-gray-50 border border-gray-100 flex-shrink-0 overflow-hidden block">
                    {listing.image
                      ? <img src={listing.image} alt={listing.title} className="w-full h-full object-contain p-1" />
                      : <div className="w-full h-full flex items-center justify-center"><Package className="w-3.5 h-3.5 text-gray-300" /></div>}
                  </Link>
                  <Link href={`/listing/${listing.publicId ?? listing.id}`} className="flex-1 min-w-0 block">
                    <p className="text-xs font-semibold text-gray-800 line-clamp-1 group-hover:text-[#4A5CE8] transition-colors">{listing.title}</p>
                    <p className="text-[11px] text-[#F26B21] font-bold">£{listing.price.toFixed(2)}</p>
                  </Link>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${listing.status === "active" ? "bg-emerald-100 text-emerald-700" : listing.status === "suspended" ? "bg-amber-100 text-amber-700" : "bg-gray-100 text-gray-500"}`}>
                      {listing.status}
                    </span>
                    <ListingActions
                      listing={listing}
                      userEmail={user?.email ?? ""}
                      onUpdated={(updated) => setMyListings((prev) => prev.map((l) => l.id === updated.id ? updated : l))}
                      onDeleted={(id) => setMyListings((prev) => prev.filter((l) => l.id !== id))}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Store Preview Slide-over ── */}
      <AnimatePresence>
        {previewOpen && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40"
              onClick={() => setPreviewOpen(false)}
            />
            {/* Drawer */}
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 320, damping: 32 }}
              className="fixed right-0 top-0 h-full w-full max-w-md bg-white z-50 shadow-2xl flex flex-col overflow-hidden"
            >
              {/* Drawer header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 bg-white sticky top-0 z-10">
                <div>
                  <p className="text-xs font-bold text-gray-400 uppercase tracking-wide">Store Preview</p>
                  <p className="text-sm font-black text-gray-900 mt-0.5">Your branding and listing preview</p>
                </div>
                <button
                  onClick={() => setPreviewOpen(false)}
                  className="w-8 h-8 rounded-xl bg-gray-100 flex items-center justify-center text-gray-500 hover:bg-gray-200 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Scrollable content */}
              <div className="flex-1 overflow-y-auto">
                {/* Store banner */}
                <div className="h-28 relative flex-shrink-0" style={{ background: store.coverStyle || COVER_PRESETS[0].style }}>
                  {store.coverImage && <img src={store.coverImage} alt="Store cover" className="absolute inset-0 w-full h-full object-cover"/>}
                  <div className="absolute inset-0 opacity-20"
                    style={{ backgroundImage: "radial-gradient(circle at 30% 50%, #F26B21 0%, transparent 60%)" }} />
                </div>

                {/* Store identity */}
                <div className="px-5 pb-5">
                  <div className="flex items-end justify-between -mt-8 mb-4">
                    <div className="w-16 h-16 rounded-2xl bg-white shadow-lg border-2 border-white flex items-center justify-center bg-gradient-to-br from-[#3B4FD8] to-[#1A1D2E]">
                      <span className="text-white font-black text-2xl">{store.name.charAt(0).toUpperCase()}</span>
                    </div>
                    <Link href={storeUrl} className="flex items-center gap-1.5 px-4 py-2 rounded-xl border-2 border-[#4A5CE8] text-[#4A5CE8] text-sm font-bold"><ExternalLink className="w-3.5 h-3.5"/> Seller profile</Link>
                  </div>

                  <div className="flex items-center gap-2 mb-1">
                    <h1 className="font-black text-gray-900 text-xl">{store.name}</h1>
                    <span className="flex items-center gap-1 text-[10px] font-bold bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">
                      <CheckCircle className="w-3 h-3" /> Active
                    </span>
                  </div>
                  <p className="text-xs text-gray-400 mb-1">{store.category}</p>
                  <p className="text-sm text-gray-600 mb-3">{store.description}</p>

                  <div className="flex items-center gap-1.5 text-xs text-[#4A5CE8]">
                    <Globe className="w-3.5 h-3.5" />
                    <span className="break-all">{storeUrl}</span>
                  </div>
                </div>

                {/* Stats row */}
                <div className="grid grid-cols-3 gap-px bg-gray-100 border-t border-gray-100">
                  {[
                    { label: "Items", value: myListings.filter(item => item.status === "active").length },
                    { label: "Views", value: myListings.reduce((sum, item) => sum + (item.views || 0), 0) },
                    { label: "Rating", value: ratingText },
                  ].map(({ label, value }) => (
                    <div key={label} className="bg-white py-4 text-center">
                      <p className="text-xl font-black text-gray-900">{value}</p>
                      <p className="text-xs text-gray-400 mt-0.5">{label}</p>
                    </div>
                  ))}
                </div>

                {/* Sample listings */}
                <div className="px-5 py-5">
                  <div className="flex items-center justify-between mb-3">
                    <p className="font-bold text-gray-900 text-sm">Listings</p>
                    <span className="text-xs text-gray-400">Your active items</span>
                  </div>
                  {!myListings.some(item => item.status === "active") && <p className="text-sm text-muted-foreground py-5">No active listings yet. Create your first Direct Sale to get started.</p>}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {myListings.filter(item => item.status === "active").slice(0, 6).map((p) => (
                      <div key={p.id} className="bg-gray-50 rounded-2xl overflow-hidden border border-gray-100 hover:border-gray-200 transition-colors">
                        <div className="aspect-square bg-white flex items-center justify-center p-3">
                          <img
                            src={p.image}
                            alt={p.title}
                            className="w-full h-full object-contain"
                            onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                          />
                        </div>
                        <div className="p-2.5">
                          <p className="text-xs font-semibold text-gray-800 line-clamp-2 mb-1">{p.title}</p>
                          <p className="text-sm font-black text-[#F26B21]">£{p.price.toFixed(2)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* About */}
                <div className="px-5 pb-8">
                  <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100">
                    <p className="text-xs font-bold text-gray-700 mb-2">About this seller</p>
                    <div className="space-y-1.5 text-xs text-gray-500">
                      <div className="flex items-center gap-2">
                        <CheckCircle className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                        <span>View policies and order support in the seller tools</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                        <span>Listings and reviews appear on your public seller profile</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer CTA */}
              <div className="border-t border-gray-100 p-4 bg-white">
                <button
                  onClick={() => setPreviewOpen(false)}
                  className="w-full py-3 rounded-xl bg-[#1A1D2E] text-white font-bold text-sm hover:bg-[#2A2D3E] transition-colors"
                >
                  Close Preview
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

const DISPUTE_REASONS = [
  { value: "item_not_received", label: "Item not received" },
  { value: "not_as_described",  label: "Not as described" },
  { value: "damaged",           label: "Damaged in transit" },
  { value: "wrong_item",        label: "Wrong item sent" },
  { value: "other",             label: "Other" },
];

const DISPUTE_STATUS_META: Record<string, { label: string; color: string }> = {
  open:               { label: "Open",          color: "bg-amber-100 text-amber-700"   },
  under_review:       { label: "Under Review",  color: "bg-blue-100 text-blue-700"     },
  resolved_refund:    { label: "Refund Issued", color: "bg-emerald-100 text-emerald-700" },
  resolved_no_action: { label: "No Action",     color: "bg-gray-100 text-gray-500"     },
  closed:             { label: "Closed",        color: "bg-gray-100 text-gray-400"     },
};

// ─── Orders Section ──────────────────────────────────────────────────────────

function OrdersSection() {
  const { getToken } = useClerkAuth();
  const { formatPrice } = useCurrency();
  const { user } = useAuth();
  const [orders, setOrders] = useState<MockOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);

  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        const res = await fetch(`/api/orders`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (res.ok) {
          const rows = await res.json();
          if (!cancelled) setOrders(rows.map(toDashboardOrder));
        }
      } catch {
        /* leave the list empty */
      } finally {
        if (!cancelled) setOrdersLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.email]);
  const [trackingOrder, setTrackingOrder] = useState<MockOrder | null>(null);
  const [reviewOrder, setReviewOrder] = useState<MockOrder | null>(null);
  const [returnOrder, setReturnOrder] = useState<MockOrder | null>(null);
  const [existingReturnIds] = useState<Set<string>>(new Set(MOCK_RETURNS_DATA.map(r => r.orderId)));

  // Return request form state
  const [retReason, setRetReason] = useState("not_as_described");
  const [retCondition, setRetCondition] = useState("like_new");
  const [retDesc, setRetDesc] = useState("");
  const [retSubmitted, setRetSubmitted] = useState(false);
  const [retLoading, setRetLoading] = useState(false);

  function openTracking(order: MockOrder) { setTrackingOrder(order); }
  function closeTracking() { setTrackingOrder(null); }
  function openReturn(order: MockOrder) {
    setReturnOrder(order);
    setRetReason("not_as_described");
    setRetCondition("like_new");
    setRetDesc("");
    setRetSubmitted(false);
  }
  function closeReturn() { setReturnOrder(null); }

  async function submitReturn() {
    if (!returnOrder || !retDesc.trim()) return;
    setRetLoading(true);
    await new Promise(r => setTimeout(r, 900));
    setRetLoading(false);
    setRetSubmitted(true);
  }

  const REASON_LABELS: Record<string, string> = {
    changed_mind: "Changed my mind", not_as_described: "Not as described",
    damaged: "Item arrived damaged", wrong_item: "Wrong item sent",
    faulty: "Item is faulty", other: "Other reason",
  };
  const CONDITION_LABELS: Record<string, string> = {
    unopened: "Unopened / sealed", like_new: "Like new (no marks)",
    used: "Used (minor wear)", damaged: "Damaged",
  };

  const inTransit = orders.filter(o => ["In Transit", "Out for Delivery"].includes(o.status)).length;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 flex flex-col" style={{ minHeight: 400 }}>
      <div className="p-5 border-b border-gray-100 flex items-center justify-between">
        <div>
          <h2 className="font-black text-gray-900 text-lg">My Orders</h2>
          <p className="text-xs text-gray-400 mt-0.5">{orders.length} orders · {inTransit} in transit</p>
        </div>
        <Link href="/browse" className="text-xs font-semibold text-[#4A5CE8] hover:underline flex items-center gap-1">
          Browse more <ChevronRight className="w-3 h-3" />
        </Link>
      </div>

      {ordersLoading ? (
        <div className="flex-1 flex items-center justify-center py-16 text-sm text-gray-400">Loading your orders...</div>
      ) : orders.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-16 text-center px-6">
          <div className="w-16 h-16 rounded-2xl bg-gray-50 flex items-center justify-center mb-4">
            <ShoppingBag className="w-8 h-8 text-gray-200" />
          </div>
          <p className="font-semibold text-gray-700 mb-1">No orders yet</p>
          <p className="text-sm text-gray-400 mb-5">Items you purchase will appear here</p>
          <Link href="/browse" className="px-6 py-2.5 rounded-xl bg-[#4A5CE8] text-white font-bold text-sm hover:opacity-90 transition-opacity">Browse Listings</Link>
        </div>
      ) : (
        <div className="divide-y divide-gray-50">
          {orders.map((order) => (
            <div key={order.id} className="flex items-center gap-4 px-5 py-4 hover:bg-gray-50/50 transition-colors">
              <div className="w-14 h-14 rounded-xl bg-gray-50 border border-gray-100 flex-shrink-0 overflow-hidden">
                <img src={order.image} alt={order.title} className="w-full h-full object-contain p-1.5" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-gray-800 line-clamp-1">{order.title}</p>
                <p className="text-xs text-gray-400 mt-0.5">From {order.seller} · {order.date}</p>
                <p className="text-xs text-gray-400 font-mono">{order.id}</p>
                {order.estimatedDelivery && (
                  <p className="text-xs text-[#4A5CE8] font-medium mt-0.5 flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Est. {order.estimatedDelivery}
                  </p>
                )}
              </div>
              <div className="text-right flex-shrink-0 flex flex-col items-end gap-1.5">
                <p className="font-bold text-gray-900 text-sm">{formatPrice(order.price)}</p>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${order.statusColor}`}>{order.status}</span>
                <div className="flex gap-1.5 mt-1">
                  <button
                    onClick={() => openTracking(order)}
                    className="flex items-center gap-1 text-xs font-semibold text-[#4A5CE8] bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg transition-colors"
                  >
                    <Truck className="w-3 h-3" /> Track
                  </button>
                  {["shipped", "out_for_delivery", "delivered"].includes(order.rawStatus ?? "") && (
                    order.reviewRating != null ? (
                      <span className="flex items-center gap-1 text-xs font-semibold text-gray-400 bg-gray-50 px-2.5 py-1 rounded-lg">
                        <Star className="w-3 h-3 fill-amber-400 text-amber-400" /> You rated {order.reviewRating}/5
                      </span>
                    ) : (
                      <button
                        onClick={() => setReviewOrder(order)}
                        className="flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 rounded-lg transition-colors"
                      >
                        <Star className="w-3 h-3" /> Review seller
                      </button>
                    )
                  )}
                  {order.status === "Delivered" && !existingReturnIds.has(order.id) && (
                    <button
                      onClick={() => openReturn(order)}
                      className="flex items-center gap-1 text-xs font-semibold text-amber-600 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 rounded-lg transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" /> Return
                    </button>
                  )}
                  {order.status === "Delivered" && existingReturnIds.has(order.id) && (
                    <span className="flex items-center gap-1 text-xs font-semibold text-gray-400 bg-gray-50 px-2.5 py-1 rounded-lg">
                      <RotateCcw className="w-3 h-3" /> Returned
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {reviewOrder && user?.email && (
        <ReviewModal
          orderId={reviewOrder.id}
          itemTitle={reviewOrder.title}
          role="buyer"
          onClose={() => setReviewOrder(null)}
          onDone={rating => setOrders(prev => prev.map(o => o.id === reviewOrder.id ? { ...o, reviewRating: rating } : o))}
        />
      )}

      {/* Tracking Modal */}
      {trackingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={closeTracking}>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="relative bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-[#1A1D2E] to-[#2d3158] px-6 pt-6 pb-5">
              <div className="flex items-start justify-between mb-3">
                <div>
                  <p className="text-xs text-blue-300 font-semibold uppercase tracking-wider">Order Tracking</p>
                  <h3 className="text-white font-black text-lg mt-0.5 line-clamp-1">{trackingOrder.title}</h3>
                  <p className="text-blue-300 text-xs mt-1 font-mono">{trackingOrder.id}</p>
                </div>
                <button onClick={closeTracking} className="text-white/60 hover:text-white transition-colors p-1">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex gap-3 text-xs">
                {trackingOrder.trackingNumber && (
                  <div className="bg-white/10 rounded-xl px-3 py-2">
                    <p className="text-blue-300">Tracking No.</p>
                    <p className="text-white font-bold font-mono">{trackingOrder.trackingNumber}</p>
                  </div>
                )}
                {trackingOrder.carrier && (
                  <div className="bg-white/10 rounded-xl px-3 py-2">
                    <p className="text-blue-300">Carrier</p>
                    <p className="text-white font-bold">{trackingOrder.carrier}</p>
                  </div>
                )}
                {trackingOrder.estimatedDelivery && (
                  <div className="bg-white/10 rounded-xl px-3 py-2">
                    <p className="text-blue-300">Est. Delivery</p>
                    <p className="text-white font-bold">{trackingOrder.estimatedDelivery}</p>
                  </div>
                )}
              </div>
            </div>

            {/* Live carrier update */}
            {(trackingOrder.trackingStatus || trackingOrder.trackingLastEvent) && (
              <div className="mx-6 mt-5 rounded-xl border border-blue-100 bg-blue-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div><p className="text-xs font-black uppercase tracking-wider text-blue-600">Live carrier status</p>
                  <p className="font-bold text-gray-900 mt-1">{trackingOrder.trackingStatus || "Tracking active"}</p></div>
                  <Truck className="w-5 h-5 text-blue-500" />
                </div>
                {trackingOrder.trackingLastEvent && <p className="text-sm text-gray-600 mt-2">{trackingOrder.trackingLastEvent}</p>}
                {trackingOrder.trackingUpdatedAt && <p className="text-xs text-gray-400 mt-2">Updated {new Date(trackingOrder.trackingUpdatedAt).toLocaleString("en-GB")}</p>}
              </div>
            )}

            {/* Timeline */}
            <div className="px-6 py-5">
              <div className="space-y-0">
                {getTrackingSteps(trackingOrder.trackingStep).map((step, i, arr) => (
                  <div key={step.label} className="flex gap-4">
                    {/* Spine */}
                    <div className="flex flex-col items-center">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                        step.done ? "bg-emerald-500" : step.active ? "bg-[#4A5CE8]" : "bg-gray-100"
                      }`}>
                        {step.done ? (
                          <CheckCircle2 className="w-4 h-4 text-white" />
                        ) : step.active ? (
                          <div className="w-2.5 h-2.5 rounded-full bg-white animate-pulse" />
                        ) : (
                          <div className="w-2.5 h-2.5 rounded-full bg-gray-300" />
                        )}
                      </div>
                      {i < arr.length - 1 && (
                        <div className={`w-0.5 flex-1 my-1 min-h-[20px] ${step.done ? "bg-emerald-300" : "bg-gray-100"}`} />
                      )}
                    </div>
                    {/* Label */}
                    <div className={`pb-4 flex-1 ${i === arr.length - 1 ? "pb-0" : ""}`}>
                      <p className={`text-sm font-bold ${step.done ? "text-emerald-700" : step.active ? "text-[#4A5CE8]" : "text-gray-300"}`}>
                        {step.label}
                      </p>
                      <p className={`text-xs mt-0.5 ${step.done || step.active ? "text-gray-500" : "text-gray-300"}`}>
                        {step.detail}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Delivery address */}
            {trackingOrder.address && (
              <div className="mx-6 mb-5 bg-gray-50 rounded-2xl px-4 py-3 flex items-start gap-2">
                <MapPin className="w-4 h-4 text-gray-400 mt-0.5 flex-shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-gray-500">Delivery address</p>
                  <p className="text-sm text-gray-700 font-medium mt-0.5">{trackingOrder.address}</p>
                </div>
              </div>
            )}

            <div className="px-6 pb-6">
              <button onClick={closeTracking} className="w-full py-3 rounded-2xl bg-[#1A1D2E] text-white font-bold text-sm hover:bg-[#2d3158] transition-colors">
                Close
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Return Request Modal */}
      {returnOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={closeReturn}>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="relative bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-gray-100">
              <div>
                <h3 className="font-black text-gray-900 text-lg">Request a Return</h3>
                <p className="text-xs text-gray-400 mt-0.5 line-clamp-1">{returnOrder.title}</p>
              </div>
              <button onClick={closeReturn} className="text-gray-400 hover:text-gray-700 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            {retSubmitted ? (
              <div className="px-6 py-10 flex flex-col items-center text-center">
                <div className="w-16 h-16 rounded-full bg-emerald-50 flex items-center justify-center mb-4">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500" />
                </div>
                <h4 className="font-black text-gray-900 text-xl mb-2">Return Requested!</h4>
                <p className="text-sm text-gray-500 mb-6">We'll review your request and get back to you within 2 business days. You'll be notified by email.</p>
                <button onClick={closeReturn} className="px-8 py-3 rounded-2xl bg-[#1A1D2E] text-white font-bold text-sm">Done</button>
              </div>
            ) : (
              <div className="px-6 py-5 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1.5">Reason for return</label>
                  <div className="relative">
                    <select
                      value={retReason}
                      onChange={e => setRetReason(e.target.value)}
                      className="w-full appearance-none px-3 py-2.5 rounded-xl border border-gray-200 text-sm text-gray-800 focus:outline-none focus:border-[#4A5CE8] bg-white pr-8"
                    >
                      {Object.entries(REASON_LABELS).map(([v, l]) => (
                        <option key={v} value={v}>{l}</option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1.5">Item condition</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {Object.entries(CONDITION_LABELS).map(([v, l]) => (
                      <button
                        key={v}
                        onClick={() => setRetCondition(v)}
                        className={`py-2 px-3 rounded-xl border-2 text-xs font-semibold text-left transition-colors ${
                          retCondition === v ? "border-[#4A5CE8] bg-blue-50 text-[#4A5CE8]" : "border-gray-100 text-gray-600 hover:border-gray-200"
                        }`}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1.5">Describe the issue</label>
                  <textarea
                    value={retDesc}
                    onChange={e => setRetDesc(e.target.value)}
                    rows={3}
                    placeholder="Please describe the problem in detail…"
                    className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] resize-none"
                  />
                </div>
                <div className="bg-amber-50 border border-amber-100 rounded-xl px-4 py-3 text-xs text-amber-700 flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                  Returns are reviewed within 2 business days. Items must be in the stated condition.
                </div>
                <button
                  onClick={submitReturn}
                  disabled={!retDesc.trim() || retLoading}
                  className="w-full py-3 rounded-2xl bg-[#F26B21] text-white font-bold text-sm hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {retLoading ? (
                    <><div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" /> Submitting…</>
                  ) : (
                    <><RotateCcw className="w-4 h-4" /> Submit Return Request</>
                  )}
                </button>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </div>
  );
}

// ─── Returns Section ──────────────────────────────────────────────────────────

function ReturnsSection() {
  const { formatPrice } = useCurrency();
  const [returns, setReturns] = useState<MockReturn[]>(MOCK_RETURNS_DATA);
  const [shipping, setShipping] = useState<string | null>(null);
  const [trackingInput, setTrackingInput] = useState("");
  const [shipSubmitted, setShipSubmitted] = useState<Set<string>>(new Set());

  const STATUS_STEPS = ["requested", "approved", "return_shipped", "received", "refund_issued"];
  const STATUS_LABELS: Record<string, string> = {
    requested: "Requested", approved: "Approved", declined: "Declined",
    return_shipped: "Return Shipped", received: "Received", refund_issued: "Refund Issued", closed: "Closed",
  };

  function stepIndex(status: string) {
    const i = STATUS_STEPS.indexOf(status);
    return i === -1 ? 0 : i;
  }

  async function markShipped(id: string) {
    await new Promise(r => setTimeout(r, 600));
    setReturns(prev => prev.map(r => r.id === id ? { ...r, status: "return_shipped", statusColor: "bg-blue-100 text-blue-700", returnTracking: trackingInput || undefined } : r));
    setShipSubmitted(prev => new Set(prev).add(id));
    setShipping(null);
    setTrackingInput("");
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 flex flex-col" style={{ minHeight: 400 }}>
      <div className="p-5 border-b border-gray-100">
        <h2 className="font-black text-gray-900 text-lg">My Returns</h2>
        <p className="text-xs text-gray-400 mt-0.5">{returns.length} return{returns.length !== 1 ? "s" : ""} · refunds processed within 5 business days</p>
      </div>

      {returns.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-16 text-center px-6">
          <div className="w-16 h-16 rounded-2xl bg-gray-50 flex items-center justify-center mb-4">
            <RotateCcw className="w-8 h-8 text-gray-200" />
          </div>
          <p className="font-semibold text-gray-700 mb-1">No returns yet</p>
          <p className="text-sm text-gray-400 mb-1">Return requests appear here once submitted from your Orders.</p>
        </div>
      ) : (
        <div className="divide-y divide-gray-50">
          {returns.map((ret) => {
            const step = stepIndex(ret.status);
            const isDeclined = ret.status === "declined";
            const canShip = ret.status === "approved" && !shipSubmitted.has(ret.id);
            return (
              <div key={ret.id} className="px-5 py-5">
                {/* Order summary */}
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-12 h-12 rounded-xl bg-gray-50 border border-gray-100 flex-shrink-0 overflow-hidden">
                    <img src={ret.image} alt={ret.title} className="w-full h-full object-contain p-1" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-gray-800 line-clamp-1">{ret.title}</p>
                    <p className="text-xs text-gray-400 font-mono">{ret.id} · Order {ret.orderId}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{ret.reason} · {ret.date}</p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="font-bold text-gray-900 text-sm">{formatPrice(ret.price)}</p>
                    <span className={`inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${ret.statusColor}`}>
                      {STATUS_LABELS[ret.status] ?? ret.status}
                    </span>
                  </div>
                </div>

                {/* Status timeline */}
                {!isDeclined && (
                  <div className="flex items-center gap-0 mb-4">
                    {STATUS_STEPS.map((s, i) => (
                      <div key={s} className="flex items-center flex-1 last:flex-none">
                        <div className="flex flex-col items-center gap-1">
                          <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${
                            i < step ? "bg-emerald-500" : i === step ? "bg-[#4A5CE8]" : "bg-gray-100"
                          }`}>
                            {i < step ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                            ) : i === step ? (
                              <div className="w-2 h-2 rounded-full bg-white animate-pulse" />
                            ) : (
                              <div className="w-2 h-2 rounded-full bg-gray-300" />
                            )}
                          </div>
                          <p className={`text-[9px] font-semibold text-center leading-tight w-14 ${
                            i <= step ? "text-gray-600" : "text-gray-300"
                          }`}>
                            {STATUS_LABELS[s]}
                          </p>
                        </div>
                        {i < STATUS_STEPS.length - 1 && (
                          <div className={`flex-1 h-0.5 mb-4 mx-1 ${i < step ? "bg-emerald-300" : "bg-gray-100"}`} />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Declined state */}
                {isDeclined && (
                  <div className="bg-red-50 border border-red-100 rounded-xl px-4 py-3 flex items-start gap-2 mb-3">
                    <XCircle className="w-4 h-4 text-red-400 mt-0.5 flex-shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-red-700">Return Declined</p>
                      <p className="text-xs text-red-600 mt-0.5">{ret.adminNotes ?? "Your return request was not approved. Contact support if you have questions."}</p>
                    </div>
                  </div>
                )}

                {/* Admin notes */}
                {ret.adminNotes && !isDeclined && (
                  <div className="bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 flex items-start gap-2 mb-3">
                    <Info className="w-4 h-4 text-blue-400 mt-0.5 flex-shrink-0" />
                    <p className="text-xs text-blue-700">{ret.adminNotes}</p>
                  </div>
                )}

                {/* Refund amount */}
                {ret.refundAmount && ret.status !== "declined" && (
                  <div className="bg-emerald-50 border border-emerald-100 rounded-xl px-4 py-3 flex items-center justify-between mb-3">
                    <p className="text-xs font-semibold text-emerald-700">Refund amount</p>
                    <p className="text-sm font-black text-emerald-700">{formatPrice(parseFloat(ret.refundAmount))}</p>
                  </div>
                )}

                {/* Mark as shipped */}
                {canShip && (
                  shipping === ret.id ? (
                    <div className="bg-gray-50 rounded-xl p-3 space-y-2">
                      <p className="text-xs font-bold text-gray-700">Enter return tracking number (optional)</p>
                      <input
                        type="text"
                        value={trackingInput}
                        onChange={e => setTrackingInput(e.target.value)}
                        placeholder="e.g. JD000123456789"
                        className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8]"
                      />
                      <div className="flex gap-2">
                        <button onClick={() => markShipped(ret.id)} className="flex-1 py-2 rounded-lg bg-[#4A5CE8] text-white font-bold text-xs hover:opacity-90 transition-opacity flex items-center justify-center gap-1">
                          <PackageCheck className="w-3.5 h-3.5" /> Confirm Shipped
                        </button>
                        <button onClick={() => setShipping(null)} className="py-2 px-3 rounded-lg border border-gray-200 text-xs text-gray-500 hover:bg-gray-100">Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => setShipping(ret.id)}
                      className="flex items-center gap-1.5 text-xs font-bold text-[#4A5CE8] bg-blue-50 hover:bg-blue-100 px-3 py-2 rounded-xl transition-colors"
                    >
                      <Truck className="w-3.5 h-3.5" /> Mark as Shipped to Seller
                    </button>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Info footer */}
      <div className="p-5 border-t border-gray-50 bg-gray-50/50 mt-auto">
        <div className="flex items-start gap-2 text-xs text-gray-400">
          <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
          <span>Refunds are issued once the seller confirms receipt of your return. Typical processing is 3–5 business days.</span>
        </div>
      </div>
    </div>
  );
}

// ─── Disputes ─────────────────────────────────────────────────────────────────

type DisputeRecord = {
  id: string; order_id: string | null; item_title: string; reason: string;
  description: string; status: string; resolution_notes: string | null;
  refund_amount: string | null; seller_response: string | null; created_at: string;
};

function DisputesSection() {
  const { user } = useAuth();
  const [disputes, setDisputes] = useState<DisputeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [form, setForm] = useState({ itemTitle: "", orderId: "", reason: "item_not_received", description: "" });
  const [formError, setFormError] = useState("");
  const [eligible, setEligible] = useState<Array<{ id: string; item_title: string; created_at: string; days_left: number }>>([]);

  async function loadEligible() {
    if (!user?.email) return;
    try {
      const res = await fetch(`/api/disputes/eligible-orders?email=${encodeURIComponent(user.email)}`);
      if (res.ok) setEligible(await res.json());
    } catch {
      /* keep the list as it is */
    }
  }

  async function load() {
    if (!user?.email) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/disputes?email=${encodeURIComponent(user.email)}`);
      if (res.ok) setDisputes(await res.json());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); loadEligible(); }, [user?.email]);

  async function submit() {
    if (!form.orderId) { setFormError("Please choose the order you are disputing."); return; }
    if (!form.description.trim()) { setFormError("Please describe the issue."); return; }
    setFormError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/disputes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          buyerEmail: user?.email,
          orderId: form.orderId,
          reason: form.reason,
          description: form.description.trim(),
        }),
      });
      if (res.ok) {
        setSubmitted(true);
        setShowForm(false);
        setForm({ itemTitle: "", orderId: "", reason: "item_not_received", description: "" });
        await load();
        await loadEligible();
      } else {
        const data = await res.json().catch(() => ({} as { error?: string }));
        setFormError(data?.error ?? "Something went wrong. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6" style={{ minHeight: 400 }}>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="font-black text-gray-900 text-lg">Disputes</h2>
          <p className="text-sm text-gray-400 mt-0.5">Open a dispute if something went wrong with your order.</p>
        </div>
        {!showForm && (
          <button
            onClick={() => { setShowForm(true); setSubmitted(false); void loadEligible(); }}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4A5CE8] text-white text-sm font-bold hover:opacity-90 transition-opacity"
          >
            <Plus className="w-4 h-4" /> Open Dispute
          </button>
        )}
      </div>

      {submitted && (
        <div className="flex items-center gap-3 bg-emerald-50 border border-emerald-100 rounded-2xl px-4 py-3 mb-5">
          <CheckCircle2 className="w-5 h-5 text-emerald-500 flex-shrink-0" />
          <div>
            <p className="text-sm font-bold text-emerald-800">Dispute submitted</p>
            <p className="text-xs text-emerald-600 mt-0.5">We've received your dispute. The seller has 48 hours to respond before our team steps in.</p>
          </div>
        </div>
      )}

      {showForm && (
        <div className="bg-gray-50 rounded-2xl border border-gray-100 p-5 mb-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-gray-900 text-sm">New Dispute</h3>
            <button onClick={() => setShowForm(false)} className="text-gray-400 hover:text-gray-600"><X className="w-4 h-4" /></button>
          </div>

          {formError && (
            <div className="flex items-center gap-2 text-xs text-red-600 bg-red-50 rounded-xl px-3 py-2 mb-3">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" /> {formError}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-wide block mb-1">Order *</label>
              {eligible.length === 0 ? (
                <p className="text-sm text-gray-500 bg-white border border-gray-200 rounded-xl px-3 py-2.5">
                  You have no orders from the last 30 days that can be disputed.
                </p>
              ) : (
                <select
                  value={form.orderId}
                  onChange={(e) => setForm((f) => ({ ...f, orderId: e.target.value }))}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] bg-white"
                >
                  <option value="">Choose the order you are disputing...</option>
                  {eligible.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.item_title} - {o.id} - {new Date(o.created_at).toLocaleDateString("en-GB")} ({o.days_left} days left)
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-wide block mb-1">Reason *</label>
              <select
                value={form.reason}
                onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
                className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] bg-white"
              >
                {DISPUTE_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-wide block mb-1">Describe the issue *</label>
              <textarea
                rows={4}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Tell us what happened, including any relevant dates and details…"
                className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#4A5CE8] resize-none"
              />
            </div>
            <div className="flex gap-2 pt-1">
              <button
                onClick={submit}
                disabled={submitting || eligible.length === 0}
                className="flex-1 py-3 rounded-xl bg-[#4A5CE8] text-white font-bold text-sm hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                {submitting ? "Submitting…" : "Submit Dispute"}
              </button>
              <button
                onClick={() => setShowForm(false)}
                className="px-4 py-3 rounded-xl border border-gray-200 text-gray-500 font-semibold text-sm hover:bg-gray-50"
              >
                Cancel
              </button>
            </div>
          </div>

          <div className="mt-4 flex items-start gap-2 text-xs text-gray-400">
            <Shield className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-emerald-400" />
            Disputes must be opened within 30 days of purchase. Our team typically resolves cases within 5 business days.
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-center py-12 text-gray-400 text-sm">Loading…</div>
      ) : disputes.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="w-16 h-16 rounded-2xl bg-emerald-50 flex items-center justify-center mb-4">
            <Shield className="w-8 h-8 text-emerald-400" />
          </div>
          <p className="font-bold text-gray-700">No disputes</p>
          <p className="text-sm text-gray-400 mt-1 max-w-xs">All your orders are going smoothly. If something goes wrong, open a dispute and we'll help resolve it.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {disputes.map((d) => {
            const meta = DISPUTE_STATUS_META[d.status] ?? DISPUTE_STATUS_META["open"];
            const isOpen = expanded === d.id;
            const reasonLabel = DISPUTE_REASONS.find((r) => r.value === d.reason)?.label ?? d.reason;
            return (
              <div key={d.id} className="rounded-2xl border border-gray-100 overflow-hidden">
                <button
                  onClick={() => setExpanded(isOpen ? null : d.id)}
                  className="w-full flex items-center gap-3 p-4 text-left hover:bg-gray-50 transition-colors"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-gray-900 text-sm truncate">{d.item_title}</p>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${meta.color}`}>{meta.label}</span>
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5">{reasonLabel} · {new Date(d.created_at).toLocaleDateString("en-GB")}</p>
                  </div>
                  <ChevronRight className={`w-4 h-4 text-gray-400 transition-transform flex-shrink-0 ${isOpen ? "rotate-90" : ""}`} />
                </button>
                {isOpen && (
                  <div className="border-t border-gray-100 px-4 py-4 space-y-3">
                    <div className="bg-gray-50 rounded-xl p-3">
                      <p className="text-xs text-gray-400 mb-1">Your description</p>
                      <p className="text-sm text-gray-700">{d.description}</p>
                    </div>
                    {d.seller_response && (
                      <div className="bg-blue-50 rounded-xl p-3">
                        <p className="text-xs text-blue-400 mb-1">Seller's response</p>
                        <p className="text-sm text-blue-800">{d.seller_response}</p>
                      </div>
                    )}
                    {d.resolution_notes && (
                      <div className="bg-emerald-50 rounded-xl p-3">
                        <p className="text-xs text-emerald-500 mb-1">Resolution</p>
                        <p className="text-sm text-emerald-800">{d.resolution_notes}</p>
                        {d.refund_amount && (
                          <p className="text-sm font-bold text-emerald-700 mt-1">Refund: £{parseFloat(d.refund_amount).toFixed(2)}</p>
                        )}
                      </div>
                    )}
                    {d.order_id && (
                      <p className="text-xs text-gray-400">Order ID: <span className="font-mono text-gray-600">{d.order_id}</span></p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const PLATFORMS: LivePlatform[] = ["youtube", "twitch"];

type GoLiveListing = { id: number; title: string; price: number | string; images: string[] };

function GoLiveSection() {
  const { user } = useAuth();
  const { mySession, goLive, endSession, featureProduct, clearFeatured, getFeatured } = useLiveStream();
  const [platform, setPlatform] = useState<LivePlatform>("youtube");
  const [streamUrl, setStreamUrl] = useState("");
  const [youtubeStreamKey, setYoutubeStreamKey] = useState("");
  const [youtubeRtmpsUrl, setYoutubeRtmpsUrl] = useState("");
  const [title, setTitle] = useState("");
  const { getToken } = useClerkAuth();
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [startingLive, setStartingLive] = useState(false);
  const [endingLive, setEndingLive] = useState(false);
  const [endError, setEndError] = useState("");
  const [, navigate] = useLocation();
  const [featureSettings, setFeatureSettings] = useState<Record<number, { discount?: number; stock?: string }>>({});
  const [myListings, setMyListings] = useState<GoLiveListing[]>([]);
  const [listingsLoading, setListingsLoading] = useState(false);

  useEffect(() => {
    if (!user?.email) return;
    setListingsLoading(true);
    getToken().then(token => {
      if (!token) throw new Error("Please sign in to load your listings");
      return fetch(`/api/listings/mine?email=${encodeURIComponent(user.email)}`, {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store"
      });
    }).then((r) => {
      if (!r.ok) throw new Error("Could not load your listings");
      return r.json();
    })
      .then((data) => {
        const items: GoLiveListing[] = Array.isArray(data) ? data : (data.listings ?? []);
        setMyListings(items);
      })
      .catch(() => {})
      .finally(() => setListingsLoading(false));
  }, [user?.email, getToken]);

  function toggleProduct(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleGoLive() {
    if (startingLive) return;
    if (!title.trim()) { setError("Please add a session title."); return; }
    if (platform === "youtube") {
      if (!streamUrl.trim()) { setError("Paste the YouTube watch/live URL buyers will see."); return; }
      if (!youtubeRtmpsUrl.trim().toLowerCase().startsWith("rtmps://")) { setError("Paste the secure RTMPS Stream URL from YouTube Live Control Room."); return; }
      if (!youtubeStreamKey.trim()) { setError("Paste your YouTube stream key."); return; }
    } else if (!streamUrl.trim()) {
      setError("Please add your Twitch channel URL."); return;
    }
    setError("");
    const name = user?.name ?? user?.email ?? "Seller";
    const initials = name.split(" ").map((w: string) => w[0]).join("").slice(0, 2).toUpperCase();
    const broadcastRoom = platform === "youtube" ? `bazunk-youtube-${Date.now()}` : undefined;
    setStartingLive(true);
    try {
    const session = await goLive({
      sellerId: user?.email ?? "me",
      sellerName: name,
      sellerInitials: initials,
      title: title.trim(),
      platform,
      streamUrl: streamUrl.trim(),
      broadcastRoom,
      isLive: true,
      productIds: selectedIds,
    });
    // YouTube sellers stay in the Bazunk control room. Their browser camera/mic
    // publishes to LiveKit, which relays the encoded stream to YouTube.
    if (platform !== "youtube") navigate(`/live/${session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the live stream. Please try again.");
    } finally {
      setStartingLive(false);
    }
  }

  async function handleEndLive() {
    if (!mySession || endingLive) return;
    setEndError("");
    setEndingLive(true);
    try {
      // First end the authoritative public session; preserve the controls if this fails.
      await endSession(mySession.id);
      if (mySession.platform === "youtube" && mySession.broadcastRoom) {
        try {
          const token = await getToken();
          if (!token) throw new Error("Sign-in expired.");
          const response = await fetch("/api/livekit/youtube/stop", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ roomName: mySession.broadcastRoom }),
          });
          if (!response.ok) {
            const data = await response.json().catch(() => null);
            throw new Error(data?.error || "YouTube relay could not be stopped.");
          }
        } catch (err) {
          setEndError("Bazunk stream ended, but the YouTube relay could not be confirmed stopped. Check YouTube Studio and stop it there if necessary. " + (err instanceof Error ? err.message : ""));
        }
      }
    } catch (err) {
      setEndError(err instanceof Error ? err.message : "Could not end the stream. Please retry.");
    } finally {
      setEndingLive(false);
    }
  }

  if (mySession) {
    const sessionProducts = myListings.filter((p) => mySession.productIds.includes(p.id));
    const currentFeatured = getFeatured(mySession.id);

    function updateFeatureSetting(productId: number, key: "discount" | "stock", value: number | string | undefined) {
      setFeatureSettings((prev) => ({ ...prev, [productId]: { ...prev[productId], [key]: value } }));
    }

    function handleFeature(productId: number) {
      const settings = featureSettings[productId] ?? {};
      featureProduct(mySession!.id, productId, {
        discount: settings.discount,
        stockAlert: settings.stock ? parseInt(settings.stock, 10) : undefined,
      });
    }

    return (
      <div className="space-y-4">
        {/* Status bar */}
        <div className="bz-studio-control-header rounded-2xl p-5 text-white">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-3">
              <span className="relative flex h-4 w-4 flex-shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
                <span className="relative inline-flex rounded-full h-4 w-4 bg-white" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-black text-lg leading-tight">You're Live!</h2>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-white/20 animate-pulse">STREAMING</span>
                </div>
                <p className="text-white/70 text-xs mt-0.5 line-clamp-1">{mySession.title}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href={`/live/${mySession.id}`}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/20 text-white font-bold text-xs hover:bg-white/30 transition-colors">
                <ExternalLink className="w-3.5 h-3.5" /> Live Page
              </Link>
              {mySession.platform !== "livekit" && (
                <a href={mySession.streamUrl} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/20 text-white font-bold text-xs hover:bg-white/30 transition-colors">
                  <Link2 className="w-3.5 h-3.5" /> My Stream
                </a>
              )}
              <button disabled={endingLive} aria-busy={endingLive} onClick={() => { void handleEndLive(); }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-black/25 text-white font-bold text-xs hover:bg-black/35 transition-colors">
                <X className="w-3.5 h-3.5" /> {endingLive ? "Ending…" : "End Broadcast"}
              </button>
            </div>
          </div>
          <p className="text-white/60 text-xs">
            {mySession.platform === "youtube"
              ? "Keep this control room open while broadcasting. Buyers stay on Bazunk to watch the embedded YouTube stream and shop your products."
              : "Open your Live Page in another tab — buyers watching your stream will see featured products in real time."}
          </p>
        </div>

        {endError && <div role="alert" className="rounded-xl border border-orange-400 bg-[#172f49] p-4 text-white text-sm"><p>{endError}</p><button type="button" disabled={endingLive} onClick={() => void handleEndLive()} className="mt-2 rounded-lg bg-[#008fff] px-4 py-2 font-bold">Retry ending broadcast</button></div>}\n        {/* Bazunk browser broadcaster: YouTube uses LiveKit Egress as the encoder/relay. */}
        {mySession.platform === "youtube" && mySession.broadcastRoom && (
          <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <p className="font-black text-gray-900 text-sm flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-[10px] font-black text-white bg-orange-500 px-2 py-0.5 rounded-full">
                    <Radio className="w-3 h-3" /> YOUTUBE ENCODER
                  </span>
                  Your YouTube Broadcast
                </p>
                <p className="text-xs text-gray-400 mt-0.5">Stay on Bazunk: camera &amp; mic are relayed securely to YouTube while you manage products and sales here.</p>
              </div>
            </div>
            <div className="p-4">
              <LiveKitBroadcaster
                roomName={mySession.broadcastRoom}
                publisherIdentity={mySession.sellerId}
                youtube={{ streamKey: youtubeStreamKey, rtmpsUrl: youtubeRtmpsUrl }}
                onEnd={() => { void handleEndLive(); }}
              />
            </div>
          </div>
        )}

        {mySession.platform === "youtube" && <LiveChat sessionId={mySession.id} compact />}

        {/* Currently featured */}
        {currentFeatured && (() => {
          const fp = myListings.find((x) => x.id === currentFeatured.productId);
          if (!fp) return null;
          return (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-white border border-amber-200 flex-shrink-0 overflow-hidden">
                <img src={fp.images?.[0] ?? ""} alt={fp.title} className="w-full h-full object-contain p-1" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[10px] font-black text-amber-600 uppercase tracking-wide mb-0.5">⚡ Now Spotlighted on Live Page</p>
                <p className="text-sm font-bold text-gray-900 truncate">{fp.title}</p>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <span className="text-xs font-bold text-[#F26B21]">
                    £{currentFeatured.discount
                      ? (Number(fp.price) * (1 - currentFeatured.discount / 100)).toFixed(2)
                      : Number(fp.price).toFixed(2)}
                  </span>
                  {currentFeatured.discount && (
                    <span className="text-[10px] bg-red-100 text-red-600 font-bold px-1.5 py-0.5 rounded-full">
                      -{currentFeatured.discount}% OFF
                    </span>
                  )}
                  {currentFeatured.stockAlert != null && currentFeatured.stockAlert > 0 && (
                    <span className="text-[10px] bg-orange-100 text-orange-600 font-bold px-1.5 py-0.5 rounded-full">
                      Only {currentFeatured.stockAlert} left
                    </span>
                  )}
                </div>
              </div>
              <button
                onClick={() => clearFeatured(mySession!.id)}
                className="flex-shrink-0 p-2 rounded-xl border border-amber-200 text-amber-600 hover:bg-amber-100 transition-colors"
                title="Clear spotlight"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          );
        })()}

        {/* Quick deal presets */}
        <div className="bg-white rounded-2xl border border-gray-100 p-5">
          <p className="text-sm font-black text-gray-900 mb-1">Quick Deal Presets</p>
          <p className="text-xs text-gray-400 mb-3">
            {sessionProducts.length === 0
              ? "No products in session — add some when you start your next stream."
              : "Apply to the currently featured product, or the first in your list."}
          </p>
          <div className="grid grid-cols-3 gap-2">
            {[
              { emoji: "🔥", label: "Flash Deal", discount: 20, stock: undefined, flash: true },
              { emoji: "⚡", label: "Lightning",  discount: 30, stock: 3,         flash: true },
              { emoji: "📦", label: "Last Item",  discount: undefined, stock: 1,  flash: false },
            ].map((preset) => (
              <button
                key={preset.label}
                disabled={sessionProducts.length === 0}
                onClick={() => {
                  const targetId = currentFeatured?.productId ?? sessionProducts[0]?.id;
                  if (!targetId) return;
                  featureProduct(mySession!.id, targetId, {
                    discount: preset.discount,
                    stockAlert: preset.stock,
                    flashDeal: preset.flash,
                  });
                }}
                className="flex flex-col items-center gap-1 py-3 px-2 rounded-xl border-2 border-gray-100 hover:border-[#F26B21]/40 hover:bg-orange-50/40 transition-all text-center disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <span className="text-xl">{preset.emoji}</span>
                <span className="text-xs font-bold text-gray-700">{preset.label}</span>
                {preset.discount && (
                  <span className="text-[9px] text-[#F26B21] font-semibold">{preset.discount}% off</span>
                )}
                {preset.stock && (
                  <span className="text-[9px] text-orange-500 font-semibold">Only {preset.stock} left</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Feature a product */}
        <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <div>
              <p className="font-black text-gray-900 text-sm">Feature a Product</p>
              <p className="text-xs text-gray-400 mt-0.5">Spotlight any item — buyers see it live instantly</p>
            </div>
            <Zap className="w-4 h-4 text-[#F26B21]" />
          </div>

          {sessionProducts.length === 0 ? (
            <div className="p-8 text-center">
              <div className="w-12 h-12 rounded-full bg-gray-50 flex items-center justify-center mx-auto mb-3">
                <Tag className="w-6 h-6 text-gray-300" />
              </div>
              <p className="text-sm font-semibold text-gray-500">No products in this session</p>
              <p className="text-xs text-gray-400 mt-1">End this stream and start a new one with products selected.</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {sessionProducts.map((product) => {
                const settings = featureSettings[product.id] ?? {};
                const isFeatured = currentFeatured?.productId === product.id;
                const numPrice = Number(product.price);
                const effectivePrice = settings.discount
                  ? numPrice * (1 - settings.discount / 100)
                  : numPrice;

                return (
                  <div key={product.id} className={`p-4 ${isFeatured ? "bg-amber-50/60" : ""}`}>
                    <div className="flex items-start gap-3 mb-3">
                      <div className="w-12 h-12 rounded-xl bg-gray-50 border border-gray-100 flex-shrink-0 overflow-hidden">
                        <img
                          src={product.images?.[0] ?? ""}
                          alt={product.title}
                          className="w-full h-full object-contain p-1"
                          onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-gray-800 line-clamp-1">{product.title}</p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-xs font-bold text-[#F26B21]">£{effectivePrice.toFixed(2)}</span>
                          {settings.discount && (
                            <span className="text-gray-400 text-xs line-through">£{numPrice.toFixed(2)}</span>
                          )}
                        </div>
                      </div>
                      {isFeatured && (
                        <span className="text-[10px] font-black bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full flex-shrink-0 self-start">
                          LIVE
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 mb-3">
                      <span className="text-[10px] font-bold text-gray-500 self-center">Discount:</span>
                      {([undefined, 10, 20, 30] as (number | undefined)[]).map((d) => (
                        <button
                          key={d ?? "none"}
                          onClick={() => updateFeatureSetting(product.id, "discount", d)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-colors ${
                            settings.discount === d
                              ? "bg-[#F26B21] text-white"
                              : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                          }`}
                        >
                          {d === undefined ? "None" : `-${d}%`}
                        </button>
                      ))}
                      <div className="flex items-center gap-1.5 ml-auto">
                        <span className="text-[10px] font-bold text-gray-500">Stock:</span>
                        <input
                          type="number"
                          min="1"
                          value={settings.stock ?? ""}
                          onChange={(e) => updateFeatureSetting(product.id, "stock", e.target.value || undefined)}
                          placeholder="∞"
                          className="w-12 px-2 py-1 rounded-lg border border-gray-200 text-[10px] text-center focus:outline-none focus:border-[#F26B21]"
                        />
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <button
                        onClick={() => handleFeature(product.id)}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-gradient-to-r from-[#F26B21] to-red-500 text-white font-bold text-xs hover:opacity-90 transition-opacity"
                      >
                        <Zap className="w-3.5 h-3.5" /> Feature Now
                      </button>
                      {isFeatured && (
                        <button
                          onClick={() => clearFeatured(mySession!.id)}
                          className="px-4 py-2 rounded-xl border border-gray-200 text-gray-500 text-xs font-semibold hover:bg-gray-50 transition-colors"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="bz-studio-control bz-studio-setup rounded-2xl p-6" style={{ minHeight: 400 }}>
      <div className="mb-6">
        <h2 className="font-black text-white text-2xl">Creator Studio <span className="text-[#ff7900]">/ Go Live</span></h2>
        <p className="text-sm text-gray-400 mt-1">Stream on your favourite platform and sell directly on Bazunk.</p>
      </div>

      {endError && <div role="alert" className="rounded-xl border border-orange-400 bg-[#173650] p-3 text-white text-sm mb-4">{endError}</div>}
      {error && (
        <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2.5 mb-4">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" /> {error}
        </div>
      )}

      {/* Platform picker */}
      <div className="mb-5">
        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Choose Your Platform</label>
        <div className="grid grid-cols-3 gap-2">
          {PLATFORMS.map((p) => {
            const meta = PLATFORM_META[p];
            const active = platform === p;
            return (
              <button
                key={p}
                onClick={() => { setPlatform(p); setStreamUrl(""); setYoutubeStreamKey(""); setYoutubeRtmpsUrl(""); }}
                className={`flex flex-col items-center gap-1.5 py-3 px-2 rounded-xl border-2 text-xs font-bold transition-all ${
                  active
                    ? `border-current ${meta.text} bg-gray-50`
                    : "border-gray-100 text-gray-400 hover:border-gray-200"
                }`}
              >
                <span className={`w-8 h-8 rounded-lg flex items-center justify-center text-white text-[10px] font-black ${active ? meta.bg : "bg-gray-200"}`}>
                  {p.slice(0, 2).toUpperCase()}
                </span>
                {meta.label}
                {meta.canEmbed && active && (
                  <span className="text-[9px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-full">Embeds in-page</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Session title */}
      <div className="mb-4">
        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">Session Title *</label>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. MacBook & iPhone Flash Sale!"
          className="w-full px-4 py-3 rounded-xl border border-gray-200 text-sm text-gray-800 focus:outline-none focus:border-[#F26B21] focus:ring-2 focus:ring-[#F26B21]/10"
        />
      </div>

      {/* Platform connection */}
      {platform === "youtube" ? (
        <div className="mb-5 space-y-4 rounded-2xl border border-red-100 bg-red-50/40 p-4">
          <div>
            <p className="text-sm font-black text-gray-900">YouTube encoder connection</p>
            <p className="text-xs text-gray-500 mt-1">Bazunk captures your camera and microphone in this browser, relays them through LiveKit, and sends the encoded stream to YouTube. Keep this Bazunk control room open.</p>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">YouTube Watch / Live URL *</label>
            <input value={streamUrl} onChange={(e) => setStreamUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=..." className="w-full px-4 py-3 rounded-xl border border-gray-200 text-sm text-gray-800 focus:outline-none focus:border-red-400" />
            <p className="text-[10px] text-gray-400 mt-1">This is the public YouTube video URL embedded for buyers on Bazunk.</p>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">YouTube RTMPS Stream URL *</label>
            <input value={youtubeRtmpsUrl} onChange={(e) => setYoutubeRtmpsUrl(e.target.value)} placeholder="rtmps://… (copy the locked RTMPS URL from YouTube Studio)" className="w-full px-4 py-3 rounded-xl border border-gray-200 text-sm text-gray-800 focus:outline-none focus:border-red-400" />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">YouTube Stream Key *</label>
            <input type="password" autoComplete="off" value={youtubeStreamKey} onChange={(e) => setYoutubeStreamKey(e.target.value)} placeholder="••••••••••••••••" className="w-full px-4 py-3 rounded-xl border border-gray-200 text-sm text-gray-800 focus:outline-none focus:border-red-400" />
            <p className="text-[10px] text-gray-400 mt-1">Secret. Bazunk sends it to the backend only when starting the relay; it is not saved in the live session or browser storage.</p>
          </div>
        </div>
      ) : (
        <div className="mb-5">
          <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">Your Twitch Channel URL *</label>
          <input value={streamUrl} onChange={(e) => setStreamUrl(e.target.value)} placeholder={PLATFORM_META[platform].placeholder} className="w-full px-4 py-3 rounded-xl border border-gray-200 text-sm text-gray-800 focus:outline-none focus:border-[#F26B21]" />
        </div>
      )}

      {/* Product selector */}
      <div className="mb-6">
        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">
          Items to sell <span className="text-gray-400 font-normal normal-case">(optional — shown on your live page)</span>
        </label>
        <div className="max-h-52 overflow-y-auto rounded-xl border border-gray-100 divide-y divide-gray-50">
          {listingsLoading ? (
            <div className="px-3 py-4 text-center text-xs text-gray-400">Loading your listings…</div>
          ) : myListings.length === 0 ? (
            <div className="px-3 py-4 text-center">
              <p className="text-xs font-semibold text-gray-500">No active listings found</p>
              <p className="text-[11px] text-gray-400 mt-0.5">
                <a href="/dashboard?section=my-listings" className="text-[#4A5CE8] underline">Create a listing</a> first, then come back to go live.
              </p>
            </div>
          ) : (
            myListings.map((p) => {
              const checked = selectedIds.includes(p.id);
              return (
                <label key={p.id} className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-gray-50 transition-colors ${checked ? "bg-orange-50/50" : ""}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleProduct(p.id)}
                    className="accent-[#F26B21] w-4 h-4 flex-shrink-0"
                  />
                  {p.images?.[0] && (
                    <img src={p.images[0]} alt="" className="w-8 h-8 rounded-lg object-cover flex-shrink-0 border border-gray-100" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
                  )}
                  <span className="text-sm text-gray-700 flex-1 truncate">{p.title}</span>
                  <span className="text-xs font-bold text-[#F26B21] flex-shrink-0">£{Number(p.price).toFixed(2)}</span>
                </label>
              );
            })
          )}
        </div>
        {selectedIds.length > 0 && (
          <p className="text-xs text-gray-400 mt-1.5">{selectedIds.length} item{selectedIds.length !== 1 ? "s" : ""} selected</p>
        )}
      </div>

      <button
        onClick={handleGoLive}
        disabled={startingLive}
        aria-busy={startingLive}
        className="w-full flex items-center justify-center gap-2 py-4 rounded-xl bg-gradient-to-r from-[#008fff] to-[#0065d9] text-white font-black text-base hover:opacity-90 transition-opacity shadow-sm"
      >
        <Radio className="w-5 h-5" /> {startingLive ? "Registering your live stream…" : "Go Live Now"}
      </button>
      <p className="text-[10px] text-gray-400 text-center mt-3">
        You'll be taken to your live page where buyers can browse and purchase while watching your stream.
      </p>
    </div>
  );
}

type AuctionSummary = { id: string; title: string; status: string; current_bid: string | null; starting_bid: string; bid_count: number; end_time: string; images: string[]; };

function getAuctionTimeLeft(endTime: string): string {
  const diff = new Date(endTime).getTime() - Date.now();
  if (diff <= 0) return "Ended";
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

const AUCTION_STATUS_COLORS: Record<string, string> = {
  active: "bg-emerald-100 text-emerald-700",
  ended: "bg-gray-100 text-gray-500",
  cancelled: "bg-red-100 text-red-600",
};

function MyAuctionsSection() {
  const { user } = useAuth();
  const { getToken } = useClerkAuth();
  const { formatPrice } = useCurrency();
  const [, setLocation] = useLocation();
  const [auctions, setAuctions] = useState<AuctionSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    getToken().then(token => {
      if (!token) throw new Error("Sign in to view your auctions");
      return fetch(`/api/auctions/my-listings`, { headers: { Authorization: `Bearer ${token}` } });
    })
      .then(r => { if (!r.ok) throw new Error("Could not load auctions"); return r.json(); })
      .then(setAuctions)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [user?.email]);

  return (
    <div className="flex-1 p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-900">My Auctions</h2>
          <p className="text-sm text-gray-500 mt-0.5">Items you've listed for auction</p>
        </div>
        <button onClick={() => setLocation("/auctions/create")} className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F26B21] text-white text-sm font-bold hover:opacity-90 transition-opacity">
          <Plus className="w-4 h-4" /> New Auction
        </button>
      </div>
      {loading ? (
        <div className="flex items-center justify-center py-16 text-gray-400">
          <Clock className="w-5 h-5 animate-spin mr-2" /> Loading…
        </div>
      ) : auctions.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-gray-400">
          <Gavel className="w-12 h-12 mb-3 text-gray-200" />
          <p className="font-semibold text-gray-600">No auctions yet</p>
          <p className="text-sm mt-1">Start your first auction and let bidders compete!</p>
          <button onClick={() => setLocation("/auctions/create")} className="mt-4 px-5 py-2.5 rounded-xl bg-[#F26B21] text-white font-bold text-sm hover:opacity-90 transition-opacity">
            Create Auction
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {auctions.map((a) => {
            const bid = a.current_bid ? parseFloat(a.current_bid) : parseFloat(a.starting_bid);
            return (
              <div key={a.id} className="bg-white rounded-2xl border border-gray-100 p-4 flex items-center gap-4">
                <div className="w-14 h-14 rounded-xl bg-gray-100 overflow-hidden shrink-0 flex items-center justify-center">
                  {Array.isArray(a.images) && a.images[0]
                    ? <img src={a.images[0]} alt={a.title} className="w-full h-full object-cover" />
                    : <Gavel className="w-6 h-6 text-gray-300" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-gray-900 text-sm truncate">{a.title}</p>
                  <div className="flex items-center gap-3 mt-1">
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${AUCTION_STATUS_COLORS[a.status] ?? AUCTION_STATUS_COLORS["ended"]}`}>
                      {a.status.charAt(0).toUpperCase() + a.status.slice(1)}
                    </span>
                    <span className="text-xs text-gray-400">{a.bid_count} bid{a.bid_count !== 1 ? "s" : ""}</span>
                    {a.status === "active" && <span className="text-xs text-gray-400 flex items-center gap-1"><Clock className="w-3 h-3" />{getAuctionTimeLeft(a.end_time)}</span>}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-black text-[#F26B21]">{formatPrice(bid)}</p>
                  <p className="text-xs text-gray-400">{a.current_bid ? "Current bid" : "Starting bid"}</p>
                </div>
                <button onClick={() => setLocation(`/auctions/${a.id}`)} className="shrink-0 px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50 transition-colors">View</button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MyBidsSection() {
  const { user } = useAuth();
  const { getToken } = useClerkAuth();
  const { formatPrice } = useCurrency();
  const [, setLocation] = useLocation();
  const [auctions, setAuctions] = useState<(AuctionSummary & { my_latest_bid: string })[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    getToken().then(token => {
      if (!token) throw new Error("Sign in to view your auctions");
      return fetch(`/api/auctions/my-bids`, { headers: { Authorization: `Bearer ${token}` } });
    })
      .then(r => { if (!r.ok) throw new Error("Could not load auctions"); return r.json(); })
      .then(setAuctions)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [user?.email]);

  return (
    <div className="flex-1 p-6 space-y-6">
      <div>
        <h2 className="text-xl font-bold text-gray-900">My Bids</h2>
        <p className="text-sm text-gray-500 mt-0.5">Auctions you've placed bids on</p>
      </div>
      {loading ? (
        <div className="flex items-center justify-center py-16 text-gray-400">
          <Clock className="w-5 h-5 animate-spin mr-2" /> Loading…
        </div>
      ) : auctions.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-gray-400">
          <TrendingUp className="w-12 h-12 mb-3 text-gray-200" />
          <p className="font-semibold text-gray-600">No bids placed yet</p>
          <p className="text-sm mt-1">Browse live auctions and start bidding!</p>
          <button onClick={() => setLocation("/auctions")} className="mt-4 px-5 py-2.5 rounded-xl bg-[#4A5CE8] text-white font-bold text-sm hover:opacity-90 transition-opacity">
            Browse Auctions
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {auctions.map((a) => {
            const currentBid = a.current_bid ? parseFloat(a.current_bid) : parseFloat(a.starting_bid);
            const myBid = parseFloat(a.my_latest_bid);
            const isWinning = a.status === "active" && myBid >= currentBid;
            return (
              <div key={a.id} className="bg-white rounded-2xl border border-gray-100 p-4 flex items-center gap-4">
                <div className="w-14 h-14 rounded-xl bg-gray-100 overflow-hidden shrink-0 flex items-center justify-center">
                  {Array.isArray(a.images) && a.images[0]
                    ? <img src={a.images[0]} alt={a.title} className="w-full h-full object-cover" />
                    : <Gavel className="w-6 h-6 text-gray-300" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-gray-900 text-sm truncate">{a.title}</p>
                  <div className="flex items-center gap-3 mt-1">
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${AUCTION_STATUS_COLORS[a.status] ?? AUCTION_STATUS_COLORS["ended"]}`}>
                      {a.status.charAt(0).toUpperCase() + a.status.slice(1)}
                    </span>
                    {a.status === "active" && (
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${isWinning ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                        {isWinning ? "🏆 Winning" : "Outbid"}
                      </span>
                    )}
                    {a.status === "active" && <span className="text-xs text-gray-400 flex items-center gap-1"><Clock className="w-3 h-3" />{getAuctionTimeLeft(a.end_time)}</span>}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs text-gray-400">My bid</p>
                  <p className="text-sm font-black text-[#4A5CE8]">{formatPrice(myBid)}</p>
                  <p className="text-xs text-gray-400">Current: {formatPrice(currentBid)}</p>
                </div>
                <button onClick={() => setLocation(`/auctions/${a.id}`)} className="shrink-0 px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50 transition-colors">View</button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

type FlashSaleSummary = {
  id: string; title: string; image: string | null; category: string | null;
  original_price: string; sale_price: string; discount_percent: number;
  starts_at: string; ends_at: string; status: string;
};

function MyFlashSalesSection() {
  const { user } = useAuth();
  const { formatPrice } = useCurrency();
  const [, setLocation] = useLocation();
  const [sales, setSales] = useState<FlashSaleSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    fetch(`/api/flash-sales/my-sales?email=${encodeURIComponent(user.email)}`)
      .then(r => r.ok ? r.json() : [])
      .then(setSales)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [user?.email]);

  const STATUS_COLOR: Record<string, string> = {
    active:    "bg-orange-100 text-orange-700",
    upcoming:  "bg-amber-100 text-amber-700",
    ended:     "bg-gray-100 text-gray-500",
    cancelled: "bg-red-100 text-red-600",
  };

  return (
    <div className="flex-1 p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-900">My Flash Sales</h2>
          <p className="text-sm text-gray-500 mt-0.5">Timed discounts you've created</p>
        </div>
        <button onClick={() => setLocation("/flash-sales/create")}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F26B21] text-white font-bold text-sm hover:opacity-90 transition-opacity">
          <Zap className="w-4 h-4" /> New Flash Sale
        </button>
      </div>
      {loading ? (
        <div className="flex items-center justify-center py-16 text-gray-400">
          <Clock className="w-5 h-5 animate-spin mr-2" /> Loading…
        </div>
      ) : sales.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-gray-400">
          <Zap className="w-12 h-12 mb-3 text-gray-200" />
          <p className="font-semibold text-gray-600">No flash sales yet</p>
          <p className="text-sm mt-1">Create a timed discount and drive more buyers to your listings!</p>
          <button onClick={() => setLocation("/flash-sales/create")}
            className="mt-4 flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#F26B21] text-white font-bold text-sm hover:opacity-90 transition-opacity">
            <Zap className="w-4 h-4" /> Create Flash Sale
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {sales.map((s) => {
            const orig = parseFloat(s.original_price);
            const sp = parseFloat(s.sale_price);
            return (
              <div key={s.id} className="bg-white rounded-2xl border border-gray-100 p-4 flex items-center gap-4">
                <div className="w-14 h-14 rounded-xl bg-gray-100 overflow-hidden shrink-0 flex items-center justify-center">
                  {s.image
                    ? <img src={s.image} alt={s.title} className="w-full h-full object-cover" />
                    : <Zap className="w-6 h-6 text-gray-300" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-gray-900 text-sm truncate">{s.title}</p>
                  <div className="flex items-center gap-2 mt-1">
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${STATUS_COLOR[s.status] ?? STATUS_COLOR["ended"]}`}>
                      {s.status.charAt(0).toUpperCase() + s.status.slice(1)}
                    </span>
                    <span className="text-xs font-bold text-[#F26B21]">-{s.discount_percent}% off</span>
                    {(s.status === "active" || s.status === "upcoming") && (
                      <span className="text-xs text-gray-400 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {s.status === "active"
                          ? `Ends ${new Date(s.ends_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
                          : `Starts ${new Date(s.starts_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`}
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs text-gray-400 line-through">{formatPrice(orig)}</p>
                  <p className="text-sm font-black text-[#F26B21]">{formatPrice(sp)}</p>
                </div>
                <button onClick={() => setLocation(`/flash-sales/${s.id}`)}
                  className="shrink-0 px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50 transition-colors">
                  View
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const TICKET_CATEGORIES = [
  "General Enquiry", "Order Issue", "Payment Problem",
  "Account Access", "Listing Issue", "Return / Refund",
  "Dispute", "Account Closure", "Other",
];

const TICKET_STATUS_STYLES: Record<string, { label: string; cls: string }> = {
  open:          { label: "Open",        cls: "bg-blue-100 text-blue-700" },
  "in-progress": { label: "In Progress", cls: "bg-amber-100 text-amber-700" },
  closed:        { label: "Closed",      cls: "bg-gray-100 text-gray-500"  },
};

type SupportTicketSummary = {
  id: number; subject: string; category: string; status: string;
  priority: string; created_at: string; updated_at: string; message_count: number;
};

type SupportMessage = {
  id: number; author: string; author_type: "user" | "admin"; body: string; created_at: string;
};

function SupportTicketsSection({ user }: { user: { email: string; name?: string } }) {
  const [tickets, setTickets] = useState<SupportTicketSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [form, setForm] = useState({ subject: "", category: TICKET_CATEGORIES[0], description: "" });
  const [errors, setErrors] = useState<{ subject?: string; description?: string }>({});

  const [openTicket, setOpenTicket] = useState<SupportTicketSummary | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [replySending, setReplySending] = useState(false);

  useEffect(() => { fetchTickets(); }, [user.email]);

  async function fetchTickets() {
    setLoading(true);
    try {
      const res = await fetch(`/api/support/tickets?email=${encodeURIComponent(user.email)}`);
      if (res.ok) { const d = await res.json(); setTickets(d.tickets ?? []); }
    } finally { setLoading(false); }
  }

  async function openThread(t: SupportTicketSummary) {
    setOpenTicket(t);
    setThreadLoading(true);
    setReplyBody("");
    try {
      const res = await fetch(`/api/support/tickets/${t.id}?email=${encodeURIComponent(user.email)}`);
      if (res.ok) { const d = await res.json(); setMessages(d.messages ?? []); }
    } finally { setThreadLoading(false); }
  }

  function validate() {
    const e: typeof errors = {};
    if (!form.subject.trim()) e.subject = "Subject is required";
    if (form.description.trim().length < 20) e.description = "Please provide at least 20 characters of detail";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSubmit() {
    if (!validate()) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: user.email,
          subject: form.subject.trim(),
          category: form.category,
          body: form.description.trim(),
        }),
      });
      if (res.ok) {
        setForm({ subject: "", category: TICKET_CATEGORIES[0], description: "" });
        setErrors({});
        setShowForm(false);
        setSubmitted(true);
        setTimeout(() => setSubmitted(false), 4000);
        await fetchTickets();
      }
    } finally { setSubmitting(false); }
  }

  async function handleReply() {
    if (!openTicket || !replyBody.trim()) return;
    setReplySending(true);
    try {
      const res = await fetch(`/api/support/tickets/${openTicket.id}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, body: replyBody.trim() }),
      });
      if (res.ok) {
        setReplyBody("");
        const r2 = await fetch(`/api/support/tickets/${openTicket.id}?email=${encodeURIComponent(user.email)}`);
        if (r2.ok) { const d = await r2.json(); setMessages(d.messages ?? []); }
        await fetchTickets();
      }
    } finally { setReplySending(false); }
  }

  if (openTicket) {
    const s = TICKET_STATUS_STYLES[openTicket.status] ?? TICKET_STATUS_STYLES.open;
    return (
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm flex flex-col" style={{ minHeight: 500 }}>
        <div className="p-5 border-b border-gray-100 flex items-center gap-3">
          <button onClick={() => setOpenTicket(null)} className="text-gray-400 hover:text-gray-700 transition-colors">
            <ChevronDown className="w-5 h-5 rotate-90" />
          </button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-bold text-gray-400 font-mono">#{openTicket.id}</span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${s.cls}`}>{s.label}</span>
              <span className="text-[10px] text-gray-400 bg-gray-50 border border-gray-200 px-2 py-0.5 rounded-full">{openTicket.category}</span>
            </div>
            <p className="text-sm font-bold text-gray-900 mt-0.5 truncate">{openTicket.subject}</p>
          </div>
        </div>

        <div className="flex-1 p-5 space-y-3 overflow-auto">
          {threadLoading ? (
            <div className="flex justify-center py-8"><Clock className="w-5 h-5 text-gray-300 animate-spin" /></div>
          ) : messages.map((m) => (
            <div key={m.id} className={`flex ${m.author_type === "admin" ? "justify-start" : "justify-end"}`}>
              <div className={`max-w-[80%] rounded-2xl px-4 py-3 ${
                m.author_type === "admin"
                  ? "bg-[#4A5CE8]/8 border border-[#4A5CE8]/15 text-gray-800"
                  : "bg-[#1A1D2E] text-white"
              }`}>
                <p className={`text-[10px] font-bold mb-1 ${m.author_type === "admin" ? "text-[#4A5CE8]" : "text-white/50"}`}>
                  {m.author_type === "admin" ? "Support Team" : "You"}
                </p>
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{m.body}</p>
                <p className={`text-[10px] mt-1.5 ${m.author_type === "admin" ? "text-gray-400" : "text-white/40"}`}>
                  {new Date(m.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                </p>
              </div>
            </div>
          ))}
        </div>

        {openTicket.status !== "closed" ? (
          <div className="p-5 border-t border-gray-100">
            <div className="flex gap-2">
              <textarea
                rows={2}
                placeholder="Add a reply…"
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                className="flex-1 px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30 resize-none"
              />
              <button
                onClick={handleReply}
                disabled={replySending || !replyBody.trim()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4A5CE8] text-white text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-40 self-end"
              >
                {replySending ? <Clock className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Send
              </button>
            </div>
          </div>
        ) : (
          <div className="p-5 border-t border-gray-100">
            <p className="text-xs text-center text-gray-400">This ticket is closed. Open a new ticket if you need further help.</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bz-tickets-bright bg-white rounded-2xl border border-gray-100 shadow-sm flex flex-col" style={{ minHeight: 400 }}>
      <div className="p-5 border-b border-gray-100 flex items-center justify-between">
        <div>
          <h2 className="font-bold text-gray-900 flex items-center gap-2">
            <LifeBuoy className="w-4 h-4 text-[#4A5CE8]" /> Support Tickets
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">Support open 24/7 — we'll reply as soon as possible</p>
        </div>
        {!showForm && (
          <button
            onClick={() => setShowForm(true)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4A5CE8] text-white text-sm font-semibold hover:opacity-90 transition-opacity"
          >
            <Plus className="w-3.5 h-3.5" /> New Ticket
          </button>
        )}
      </div>

      <AnimatePresence>
        {submitted && (
          <motion.div
            initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="mx-5 mt-4 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center gap-3"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            <p className="text-sm text-emerald-700 font-semibold">Ticket submitted! Our team will get back to you soon.</p>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showForm && (
          <motion.div
            initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="mx-5 mt-5 bg-gray-50 rounded-2xl border border-gray-200 p-5"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-gray-900 text-sm">New Support Ticket</h3>
              <button onClick={() => { setShowForm(false); setErrors({}); }} className="text-gray-400 hover:text-gray-600 transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Subject</label>
                <input
                  type="text" placeholder="Brief summary of your issue…"
                  value={form.subject}
                  onChange={(e) => setForm(f => ({ ...f, subject: e.target.value }))}
                  className={`w-full px-3 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30 transition-all ${errors.subject ? "border-red-300" : "border-gray-200"}`}
                />
                {errors.subject && <p className="text-xs text-red-500 mt-1">{errors.subject}</p>}
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Category</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm(f => ({ ...f, category: e.target.value }))}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30 transition-all"
                >
                  {TICKET_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Description</label>
                <textarea
                  rows={4}
                  placeholder="Describe your issue in detail. Include any relevant order IDs, listing IDs, or screenshots if possible…"
                  value={form.description}
                  onChange={(e) => setForm(f => ({ ...f, description: e.target.value }))}
                  className={`w-full px-3 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30 transition-all resize-none ${errors.description ? "border-red-300" : "border-gray-200"}`}
                />
                {errors.description && <p className="text-xs text-red-500 mt-1">{errors.description}</p>}
                <p className="text-xs text-gray-400 mt-1">{form.description.length} / 20 chars min</p>
              </div>
              <div className="flex gap-2 justify-end">
                <button onClick={() => { setShowForm(false); setErrors({}); }}
                  className="px-4 py-2 rounded-xl border border-gray-200 text-gray-600 text-sm font-semibold hover:border-gray-300 transition-colors">
                  Cancel
                </button>
                <button onClick={handleSubmit} disabled={submitting}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#4A5CE8] text-white text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-50">
                  {submitting ? <Clock className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Submit Ticket
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex-1 p-5">
        {loading ? (
          <div className="flex justify-center py-10"><Clock className="w-5 h-5 text-gray-300 animate-spin" /></div>
        ) : tickets.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="w-16 h-16 rounded-2xl bg-gray-50 flex items-center justify-center mb-4">
              <Inbox className="w-8 h-8 text-gray-200" />
            </div>
            <p className="font-semibold text-gray-700 mb-1">No tickets yet</p>
            <p className="text-sm text-gray-400 mb-5 max-w-xs">
              Can't find the answer in our Support Centre? Open a ticket and we'll help you out.
            </p>
            <button onClick={() => setShowForm(true)}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#4A5CE8] text-white text-sm font-semibold hover:opacity-90 transition-opacity">
              <Plus className="w-4 h-4" /> Open a Ticket
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {tickets.map((t) => {
              const s = TICKET_STATUS_STYLES[t.status] ?? TICKET_STATUS_STYLES.open;
              return (
                <button key={t.id} onClick={() => openThread(t)}
                  className="w-full text-left bg-gray-50 hover:bg-gray-100 rounded-2xl border border-gray-100 p-4 transition-colors">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className="text-[10px] font-bold text-gray-400 font-mono">#{t.id}</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${s.cls}`}>{s.label}</span>
                        <span className="text-[10px] text-gray-400 bg-white border border-gray-200 px-2 py-0.5 rounded-full">{t.category}</span>
                        {t.message_count > 0 && (
                          <span className="text-[10px] text-gray-400">{t.message_count} message{t.message_count !== 1 ? "s" : ""}</span>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-gray-800 truncate">{t.subject}</p>
                    </div>
                    <div className="flex-shrink-0 text-right flex items-center gap-1.5">
                      <p className="text-[10px] text-gray-400">
                        {new Date(t.updated_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                      </p>
                      <ChevronDown className="w-3.5 h-3.5 text-gray-300 -rotate-90" />
                    </div>
                  </div>
                </button>
              );
            })}
            <div className="mt-4 bg-blue-50 border border-blue-100 rounded-2xl px-4 py-3 flex items-start gap-3">
              <AlertCircle className="w-4 h-4 text-[#4A5CE8] flex-shrink-0 mt-0.5" />
              <p className="text-xs text-[#4A5CE8] leading-relaxed">
                Our support team will respond within your ticket thread. Support is open 24/7.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Identity Verification Section ─────────────────────────────────────────

type VerifStatus = "unverified" | "pending" | "verified" | "rejected";

function VerificationSection({ userEmail }: { userEmail: string }) {
  const [status, setStatus] = useState<VerifStatus>("unverified");
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/verification/status?email=${encodeURIComponent(userEmail)}`)
      .then((r) => r.json())
      .then((d: { verificationStatus?: VerifStatus }) => {
        setStatus(d.verificationStatus ?? "unverified");
      })
      .catch(() => setStatus("unverified"))
      .finally(() => setLoading(false));
  }, [userEmail]);

  async function startVerification() {
    setStarting(true);
    setError(null);
    try {
      const res = await fetch("/api/verification/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: userEmail }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error ?? `API error ${res.status}`);
      }
      const { url } = await res.json() as { url: string };
      setStatus("pending");
      window.location.href = url;
    } catch (e: unknown) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-8 h-8 rounded-full border-4 border-[#4A5CE8] border-t-transparent animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex-1 p-6 space-y-6 max-w-2xl">
      <div>
        <h2 className="text-2xl font-black text-gray-900">Identity Verification</h2>
        <p className="text-sm text-gray-400 mt-1">
          Verified sellers build buyer trust and unlock the ability to publish listings on Bazunk.
        </p>
      </div>

      {/* Status card */}
      {status === "verified" && (
        <div className="rounded-2xl bg-gradient-to-br from-[#4A5CE8] to-[#7C3AED] p-6 text-white">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-12 h-12 rounded-full bg-white/20 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6 text-white" />
            </div>
            <div>
              <p className="text-lg font-black">Identity Verified</p>
              <p className="text-sm text-white/70">Your blue badge is now shown on all your listings</p>
            </div>
          </div>
          <div className="flex items-center gap-2 mt-4 px-4 py-2.5 bg-white/10 rounded-xl w-fit">
            <CheckCircle2 className="w-4 h-4 text-white" />
            <span className="text-sm font-bold">Verified Seller</span>
          </div>
        </div>
      )}

      {status === "pending" && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-6">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-12 h-12 rounded-full bg-amber-100 flex items-center justify-center">
              <div className="w-6 h-6 rounded-full border-4 border-amber-500 border-t-transparent animate-spin" />
            </div>
            <div>
              <p className="text-lg font-black text-amber-800">Verification in Progress</p>
              <p className="text-sm text-amber-600">
                Didit is reviewing your documents. This usually takes a few minutes.
              </p>
            </div>
          </div>
          <p className="text-xs text-amber-500 mt-2">
            You'll be able to publish listings once your identity is confirmed.
          </p>
        </div>
      )}

      {status === "rejected" && (
        <div className="rounded-2xl bg-red-50 border border-red-200 p-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center">
              <XCircle className="w-6 h-6 text-red-600" />
            </div>
            <div>
              <p className="text-lg font-black text-red-800">Verification Declined</p>
              <p className="text-sm text-red-600">
                Your documents could not be verified. Please try again with clearer photos.
              </p>
            </div>
          </div>
          <button
            onClick={startVerification}
            disabled={starting}
            className="flex items-center gap-2 px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white text-sm font-bold rounded-xl transition-colors disabled:opacity-50"
          >
            {starting ? (
              <div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            Try Again
          </button>
        </div>
      )}

      {status === "unverified" && (
        <div className="rounded-2xl bg-white border border-gray-200 p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0">
              <ShieldCheck className="w-6 h-6 text-gray-400" />
            </div>
            <div>
              <p className="font-bold text-gray-900">Get Verified to Start Selling</p>
              <p className="text-sm text-gray-500 mt-1">
                Bazunk requires identity verification for all sellers. It takes about 2 minutes
                and is handled securely by our partner Didit.
              </p>
            </div>
          </div>

          <ul className="space-y-2 text-sm text-gray-600">
            {[
              "Government-issued ID or passport",
              "A short selfie for facial matching",
              "Your details are never stored on Bazunk servers",
            ].map((item) => (
              <li key={item} className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#4A5CE8] flex-shrink-0" />
                {item}
              </li>
            ))}
          </ul>

          {error && (
            <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" /> {error}
            </div>
          )}

          <button
            onClick={startVerification}
            disabled={starting}
            className="flex items-center gap-2 px-6 py-3 bg-[#4A5CE8] hover:bg-[#3B4DD6] text-white text-sm font-bold rounded-xl transition-colors disabled:opacity-60 w-full justify-center"
          >
            {starting ? (
              <div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            {starting ? "Starting verification…" : "Verify My Identity"}
          </button>

          <p className="text-xs text-gray-400 text-center">
            Powered by <span className="font-semibold text-gray-500">Didit</span> — GDPR compliant, ISO 27001 certified
          </p>
        </div>
      )}

      {/* Info cards */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { icon: ShieldCheck, label: "Secure", desc: "Bank-grade encryption",    color: "text-[#4A5CE8]", bg: "bg-blue-50" },
          { icon: CheckCircle2, label: "Fast",   desc: "~2 min to complete",       color: "text-emerald-600", bg: "bg-emerald-50" },
          { icon: AlertTriangle, label: "Required", desc: "To publish listings",   color: "text-amber-600", bg: "bg-amber-50" },
        ].map(({ icon: Icon, label, desc, color, bg }) => (
          <div key={label} className={`${bg} rounded-xl p-3 text-center`}>
            <Icon className={`w-5 h-5 ${color} mx-auto mb-1`} />
            <p className="text-xs font-bold text-gray-700">{label}</p>
            <p className="text-xs text-gray-400">{desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── End Verification Section ────────────────────────────────────────────────

export function DashboardPage() {
  const { user, logout } = useAuth();
  const { user: clerkProfileUser } = useClerkUser();
  const { openUserProfile } = useClerk();
  const { getToken: getProfileToken } = useClerkAuth();
  const [profileSaveError, setProfileSaveError] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [photoSaving, setPhotoSaving] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const uploadProfilePhoto = async (file?: File) => {
    if (!file || !clerkProfileUser) return;
    if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) { setPhotoError("Choose an image smaller than 5 MB."); return; }
    setPhotoError(""); setPhotoSaving(true);
    try { await clerkProfileUser.setProfileImage({ file }); await clerkProfileUser.reload(); }
    catch { setPhotoError("Could not update your profile photo. Please try again."); }
    finally { setPhotoSaving(false); if (photoInputRef.current) photoInputRef.current.value = ""; }
  };
  const rawSettings = useRawSettings();

  const dashboardFeatureForItem: Record<string,string> = {
    "my-bids":"auctions", "offers":"offers", "deal-pilot":"deal_pilot", "my-auctions":"auctions", "my-flash-sales":"flash_sales",
    "auto-accept":"offers", "go-live":"live", "open-importers":"importers", "credits":"credits", "cashback":"cashback",
    "promotions":"promotions", "verification":"verification", "buyer-protection":"buyer_protection",
    "disputes":"disputes_returns", "returns":"disputes_returns", "messages":"messaging", "watchlist":"watchers"
  };
  const visibleSidebarCategories = SIDEBAR_CATEGORIES.map(cat => ({...cat, items: cat.items.filter(item => {
    const f=dashboardFeatureForItem[item.id]; return !f || isFeatureEnabled(rawSettings,f);
  })})).filter(cat => cat.items.length > 0 || cat.id === "overview");
  const { items: watchlistItems, removeFromWatchlist, toggleAlert } = useWatchlist();
  const { addToCart } = useCart();
  const [, setLocation] = useLocation();
  const [requestedSection, setActiveSectionRaw] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    let s = params.get("section");
    if (s === "payment") s = "seller-payouts"; // legacy redirect
    const allIds = SIDEBAR_CATEGORIES.flatMap(c => c.items.length ? c.items.map(i => i.id) : [c.id]);
    // Importers are a standalone route; cashback is rendered within this dashboard.
    return s && allIds.includes(s) && !DASHBOARD_PAGE_ROUTES[s] ? s : "overview";
  });
  useEffect(() => {
    // Redirect legacy standalone importer dashboard links.
    const section=new URLSearchParams(window.location.search).get("section");
    const destination=section?DASHBOARD_PAGE_ROUTES[section]:undefined;
    if(destination) setLocation(destination);
  }, [setLocation]);
  const requestedFeature = dashboardFeatureForItem[requestedSection];
  const activeSection = requestedFeature && !isFeatureEnabled(rawSettings, requestedFeature) ? "overview" : requestedSection;
  const dashboardContentRef = useRef<HTMLElement>(null);
  const [sectionNavigation, setSectionNavigation] = useState(0);
  const setActiveSection = (id: string) => {
    const feature=dashboardFeatureForItem[id];
    if(feature && !isFeatureEnabled(rawSettings,feature)) return;
    const destination=DASHBOARD_PAGE_ROUTES[id];
    if(destination){
      setSidebarOpen(false);
      setTileMenuOpen(false);
      setActiveCategory(null);
      setMobileExpandedCat(null);
      setLocation(destination);
      return;
    }
    // Switch dashboard sections in-place; a full page reload can lose the
    // authenticated SPA state and display an empty destination.
    const target = id === "overview" ? "/dashboard" : `/dashboard?section=${encodeURIComponent(id)}`;
    // Dashboard subpages are panels of this mounted component, not separate
    // router pages. Keep the URL bookmarkable without remounting the dashboard.
    setActiveSectionRaw(id);
    window.history.replaceState(window.history.state, "", target);
    setTileMenuOpen(false);
    setTileCategory(null);
    setSidebarOpen(false);
    const parent = SIDEBAR_CATEGORIES.find(c => c.items.some(item => item.id === id));
    setActiveCategory(parent?.id ?? null);
    setMobileExpandedCat(parent?.id ?? null);
    setSectionNavigation(value => value + 1);
    requestAnimationFrame(() => dashboardContentRef.current?.focus());
  };
  const [myStoreOpen, setMyStoreOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [tileMenuOpen, setTileMenuOpen] = useState(false);
  const [tileCategory, setTileCategory] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(() => { const section = new URLSearchParams(window.location.search).get("section"); return SIDEBAR_CATEGORIES.find(c => c.items.some(i=>i.id===section))?.id ?? null; });
  const [flyoutY, setFlyoutY] = useState(0);
  const [mobileExpandedCat, setMobileExpandedCat] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const s = params.get("section") ?? "overview";
    return SIDEBAR_CATEGORIES.find(c => c.items.some(i => i.id === s))?.id ?? null;
  });
  const categoryMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sectionNavigation || !window.matchMedia("(max-width: 1023px)").matches) return;
    const frame = requestAnimationFrame(() => {
      const content = dashboardContentRef.current;
      if (!content) return;
      const header = document.querySelector('[data-testid="link-logo"]')?.closest("nav");
      const offset = (header?.getBoundingClientRect().height ?? 0) + 16;
      window.scrollTo({ top: Math.max(0, content.getBoundingClientRect().top + window.scrollY - offset), behavior: "auto" });
      content.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [sectionNavigation, activeSection]);


  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (categoryMenuRef.current && !categoryMenuRef.current.contains(e.target as Node)) {
        setActiveCategory(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);
  const { notifications: activity, loading: activityLoading, error: activityError, markRead } = useDashboardActivity(user?.email);
  const [notificationFilter,setNotificationFilter] = useState<"all"|"order"|"sale"|"offer"|"bid"|"message"|"search">("all");
  const notifs = activity.map(n=>({
    ...n,
    icon: n.type === "sale" ? ShoppingBag : n.type === "offer" ? Handshake : n.type === "bid" ? Gavel : n.type === "message" ? MessageSquare : n.type === "search" ? Search : ShoppingCart,
    iconBg: n.type === "sale" ? "bg-orange-100" : n.type === "offer" ? "bg-purple-100" : n.type === "bid" ? "bg-amber-100" : n.type === "message" ? "bg-emerald-100" : n.type === "search" ? "bg-sky-100" : "bg-blue-100",
    iconColor: n.type === "sale" ? "text-orange-700" : n.type === "offer" ? "text-purple-700" : n.type === "bid" ? "text-amber-700" : n.type === "message" ? "text-emerald-700" : n.type === "search" ? "text-sky-700" : "text-blue-700",
    time: n.time ? new Date(n.time).toLocaleDateString("en-GB",{day:"numeric",month:"short"}) : "Recently"
  })).filter(n=>notificationFilter==="all"||notificationFilter===n.type);
  const [profileEdit, setProfileEdit] = useState(false);
  const [profileForm, setProfileForm] = useState(() => {
    try {
      const raw = user?.email ? localStorage.getItem(`sbd_profile_v1_${user.email}`) : null;
      const saved = raw ? JSON.parse(raw) : null;
      return { name: saved?.name ?? user?.name ?? "", email: user?.email ?? "", username: saved?.username ?? user?.username ?? "" };
    } catch { return { name: user?.name ?? "", email: user?.email ?? "", username: user?.username ?? "" }; }
  });
  const [savedProfile, setSavedProfile] = useState(() => {
    try {
      const raw = user?.email ? localStorage.getItem(`sbd_profile_v1_${user.email}`) : null;
      const saved = raw ? JSON.parse(raw) : null;
      return { name: saved?.name ?? user?.name ?? "", email: user?.email ?? "", username: saved?.username ?? user?.username ?? "" };
    } catch { return { name: user?.name ?? "", email: user?.email ?? "", username: user?.username ?? "" }; }
  });
  const [profileSaved, setProfileSaved] = useState(false);

  if (!user) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center px-4 py-20">
          <div className="text-center max-w-sm">
            <div className="w-20 h-20 rounded-full bg-[#3B4FD8]/10 flex items-center justify-center mx-auto mb-6">
              <User className="w-10 h-10 text-[#3B4FD8]" />
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">Sign in to access your Dashboard</h2>
            <p className="text-gray-500 text-sm mb-8">Manage your listings, orders, and account settings.</p>
            <div className="flex gap-3 justify-center">
              <Link href="/login" className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#3B4FD8] to-[#1E3A8A] text-white font-semibold text-sm hover:opacity-90 transition-opacity shadow-md" data-testid="button-sign-in">
                Sign In
              </Link>
              <Link href="/register" className="px-6 py-3 rounded-xl border-2 border-gray-200 text-gray-700 font-semibold text-sm hover:border-gray-300 transition-colors" data-testid="button-create-account">
                Create Account
              </Link>
            </div>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  const initial = user.name.charAt(0).toUpperCase();

  function handleLogout() {
    logout();
    setLocation("/");
  }

  return (
    <div className="min-h-screen bg-gray-100 flex flex-col">
      <Navbar />

      {/* Permanent glassmorphism sidebar: no pop-up navigation. */}
      <div className="bz-glass-v8-layout flex-1">
        <aside className="bz-glass-sidebar" aria-label="Dashboard navigation">
          <div className="bz-glass-sidebar-heading"><span>BAZUNK / YOUR SPACE</span><h2>Dashboard</h2><p>Manage your marketplace</p></div>
          <nav className="bz-glass-sidebar-nav">
            {visibleSidebarCategories.map(cat=>{const Icon=cat.icon;const expanded=activeCategory===cat.id;const active=cat.id===activeSection||cat.items.some(item=>item.id===activeSection);return <div className="bz-glass-sidebar-group" key={cat.id}>
              <button type="button" className={`bz-glass-sidebar-category ${active?"is-active":""}`} aria-expanded={cat.items.length?expanded:undefined} onClick={()=>cat.items.length?setActiveCategory(expanded?null:cat.id):setActiveSection(cat.id)}><Icon size={18}/><span>{cat.label}</span>{cat.items.length>0&&<ChevronDown size={16} className={expanded?"bz-glass-rotated":""}/>}</button>
              {expanded&&cat.items.length>0&&<div className="bz-glass-sidebar-subpages">{cat.items.map(item=>{const ItemIcon=item.icon;return <button key={item.id} type="button" className={`bz-glass-sidebar-subpage ${activeSection===item.id?"is-active":""}`} onClick={()=>setActiveSection(item.id)}><ItemIcon size={15}/><span>{item.label}</span></button>})}</div>}
            </div>})}
          </nav>
          <button type="button" className="bz-glass-sidebar-signout" onClick={handleLogout}><LogOut size={17}/> Sign Out</button>
        </aside>
        {/* Main content */}
        <main id="bz-dashboard-main" ref={dashboardContentRef} tabIndex={-1} data-testid="dashboard-content" data-active-dashboard-section={activeSection} className={`flex-1 min-w-0 focus:outline-none bazunk-dashboard-theme ${["orders","my-bids","offers","watchlist","saved-searches","deal-pilot"].includes(activeSection) ? "bz-buying-light" : ""} ${["my-listings","sales","seller-analytics","shipping-centre","my-auctions","my-flash-sales","auto-accept","go-live"].includes(activeSection) ? "bz-selling-light" : ""} ${["cashback","credits","seller-payouts","payment-cards","promotions"].includes(activeSection) ? "bz-finance-light" : ""} ${["profile","security","verification","addresses"].includes(activeSection) ? "bz-account-light" : ""} ${["buyer-protection","disputes","returns","support-tickets"].includes(activeSection) ? "bz-support-light" : ""} ${activeSection === "overview" || activeSection === "credits" ? "bazunk-dashboard-featured" : "bazunk-dashboard-subpage"}`}>
          <motion.div
            key={activeSection}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            className="h-full"
          >
            {activeSection !== "overview" && activeSection !== "credits" && (() => {
              const group = SIDEBAR_CATEGORIES.find(category => category.items.some(item => item.id === activeSection));
              const entry = group?.items.find(item => item.id === activeSection);
              if (!group || !entry) return null;
              const SectionIcon = entry.icon;
              const GroupIcon = group.icon;
              return (
                <header className={`bz-unified-page-banner bz-unified-page-${group.id}`}>
                  <div className="bz-unified-page-copy">
                    <div className="bz-unified-page-kicker"><GroupIcon size={15} /> BAZUNK / {group.label.toUpperCase()}</div>
                    <h1><SectionIcon size={29} strokeWidth={2.5} /> {entry.label}</h1>
                    <p>Your {entry.label.toLowerCase()} workspace — manage everything in one place.</p>
                    <div className="bz-unified-page-pills"><span><ShieldCheck size={15}/> Your dashboard</span><span><Zap size={15}/> Quick access</span></div>
                  </div>
                  <div className="bz-unified-page-illustration" aria-hidden="true">
                    <div className="bz-unified-page-art-main"><SectionIcon size={58} strokeWidth={1.8}/></div>
                    <span className="bz-unified-page-art-coin"><Star size={22}/></span>
                    <span className="bz-unified-page-art-spark"><Zap size={20}/></span>
                  </div>
                </header>
              );
            })()}
            {(activeSection === "my-store" || activeSection === "store-settings") && (
              <section className="bazunk-dashboard-store bz-store-light-theme">
                <div className="bz-store-page-heading flex flex-wrap items-center justify-between gap-3 mb-4 rounded-2xl bg-white border border-[#dce7f5] p-5">
                  <div className="flex items-center gap-3">
                    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-orange-500 text-white"><Store size={26} /></span>
                    <div><h1 className="text-xl font-black !text-[#142d50]">{activeSection === "store-settings" ? "Store Settings" : "My Store"}</h1><p className="text-sm !text-[#536b87]">Manage your storefront, branding and selling preferences.</p></div>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setActiveSection("my-store")} className={`px-4 py-2 font-bold rounded-lg ${activeSection === "my-store" ? "bg-orange-500 text-white" : "bg-[#1e4268] text-white"}`}>My Store</button>
                    <button type="button" onClick={() => setActiveSection("store-settings")} className={`px-4 py-2 font-bold rounded-lg ${activeSection === "store-settings" ? "bg-orange-500 text-white" : "bg-[#1e4268] text-white"}`}>Settings</button>
                  </div>
                </div>
                <div className="bz-store-page-content"><MyStoreSection key={activeSection} settingsPage={activeSection === "store-settings"} onNavigate={setActiveSection} /></div>
              </section>
            )}
            {activeSection === "cashback" && <div className="bz-finance-fun-page"><div className="bz-finance-fun-hero bz-finance-fun-cashback"><div className="bz-finance-fun-copy"><span className="bz-finance-fun-kicker"><Gift size={16}/> BAZUNK FINANCE</span><h2>Cashback that adds up</h2><p>Every purchase could bring a little something back.</p><div className="bz-finance-fun-chips"><span><Coins size={15}/>Earn rewards</span><span><Star size={15}/>More value</span></div></div><div className="bz-finance-fun-art" aria-hidden="true"><div className="bz-finance-fun-orbit"><Gift size={66}/></div><div className="bz-finance-fun-coin"><Coins size={27}/></div><div className="bz-finance-fun-star"><Star size={24}/></div></div></div><CashbackPage embedded /></div>}
            {activeSection === "overview" && <OverviewContent user={user} onNavigate={setActiveSection} recentEvents={activity} activityLoading={activityLoading} activityError={activityError} />}
            {activeSection === "notifications" && (
              <div className="bg-white rounded-2xl border border-gray-100 flex flex-col" style={{ minHeight: 400 }}>
                <div className="p-5 border-b border-gray-100 flex items-center justify-between">
                  <div>
                    <h2 className="font-bold text-gray-900">Notifications</h2>
                    <p className="text-xs text-gray-400 mt-0.5">{notifs.filter(n => n.unread).length} unread</p>
                  </div>
                  {notifs.some(n => n.unread) && (
                    <button
                      onClick={() => markRead(activity.map(n => n.id))}
                      className="text-xs text-[#4A5CE8] font-semibold hover:underline"
                      data-testid="button-mark-all-read"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 px-5 py-3" role="group" aria-label="Filter notification types">
                  {(["all","order","sale","offer","bid","message","search"] as const).map(k=>
                    <button key={k} type="button" aria-pressed={notificationFilter===k} onClick={()=>setNotificationFilter(k)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-bold capitalize ${notificationFilter===k?"bg-blue-700 text-white border-blue-700":"bg-white text-slate-900 border-slate-300 dark:bg-slate-800 dark:text-white dark:border-slate-500"}`}>{k==="all"?"All activity":k+"s"}</button>)}
                </div>
                {activityError && <p role="alert" className="px-5 py-3 font-semibold text-red-700">{activityError}</p>}
                {activityLoading && <p className="px-5 py-3 text-sm text-slate-600">Loading marketplace activity…</p>}
                {notifs.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center py-16 text-center px-6">
                    <div className="w-16 h-16 rounded-2xl bg-gray-50 flex items-center justify-center mb-4">
                      <Bell className="w-8 h-8 text-gray-200" />
                    </div>
                    <p className="font-semibold text-gray-700 mb-1">No notifications</p>
                    <p className="text-sm text-gray-400">Order, sale, offer, bid and message activity will appear here when it occurs.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-50">
                    {notifs.map((n) => {
                      const Icon = n.icon;
                      return (
                        <div
                          key={n.id}
                          className={`flex items-start gap-3 px-5 py-4 hover:bg-gray-50 transition-colors cursor-pointer ${n.unread ? "bg-blue-50/30" : ""}`}
                          onClick={async () => { await markRead([n.id]); if(n.href) window.location.assign(n.href); }}
                        >
                          <div className={`w-9 h-9 rounded-full ${n.iconBg} flex items-center justify-center flex-shrink-0 mt-0.5`}>
                            <Icon className={`w-4 h-4 ${n.iconColor}`} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <p className={`text-sm ${n.unread ? "font-bold text-gray-900" : "font-semibold text-gray-700"}`}>{n.title}</p>
                              <span className="text-[10px] text-gray-400 flex-shrink-0 mt-0.5">{n.time}</span>
                            </div>
                            <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{n.desc}</p>
                          </div>
                          {n.unread && <div className="w-2 h-2 rounded-full bg-[#4A5CE8] flex-shrink-0 mt-2" />}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            {activeSection === "orders" && <OrdersSection />}
            {activeSection === "sales" && <div className="bz-seller-vivid-page"><div className="bz-seller-vivid-hero bz-seller-sales-hero"><div className="bz-seller-vivid-copy"><span className="bz-seller-vivid-eyebrow"><BarChart3 size={15}/> SELLER COMMAND CENTRE</span><h2>Your sales, <span>in full colour.</span></h2><p>Follow your orders, spot new opportunities and celebrate every sale.</p><div className="bz-seller-vivid-chips"><span><ShoppingBag size={15}/> Orders</span><span><TrendingUp size={15}/> Performance</span><span><Coins size={15}/> Earnings</span></div></div><div className="bz-seller-vivid-art" aria-hidden="true"><div className="bz-seller-art-orbit"><BarChart3 size={66}/><span className="bz-seller-art-live">GROW</span></div><div className="bz-seller-art-bubble"><Coins size={25}/></div><div className="bz-seller-art-spark"><TrendingUp size={25}/></div></div></div><SellerSales /></div>}
            {activeSection === "seller-analytics" && <div className="space-y-5 p-4 sm:p-6"><SellerAnalyticsPanel /><SellerPricingInsightsPanel /></div>}
            {activeSection === "shipping-centre" && <div className="space-y-6 p-4 sm:p-6"><SellerBundleSettings /><SellerShipping /></div>}
            {activeSection === "seller-analytics" && <div className="space-y-5 p-4 sm:p-6"><SellerAnalyticsPanel /><SellerTrustInsights /><SellerPricingInsightsPanel /></div>}
            {activeSection === "watchlist" && (
              <>
              <div className="bg-white rounded-2xl border border-gray-100 flex flex-col" style={{ minHeight: 400 }}>
                <div className="p-5 border-b border-gray-100 flex items-center justify-between">
                  <div>
                    <h2 className="font-bold !text-[#17365d]">Watchlist</h2>
                    <p className="text-xs text-gray-400 mt-0.5">{watchlistItems.length} saved item{watchlistItems.length !== 1 ? "s" : ""}{watchlistItems.filter(i => getCurrentPrice(i.product) < i.priceAtAdd).length > 0 ? ` · ${watchlistItems.filter(i => getCurrentPrice(i.product) < i.priceAtAdd).length} price drop${watchlistItems.filter(i => getCurrentPrice(i.product) < i.priceAtAdd).length !== 1 ? "s" : ""}` : ""}</p>
                  </div>
                  <Link href="/browse" className="flex items-center gap-1.5 text-xs text-[#4A5CE8] font-semibold hover:underline">
                    <Plus className="w-3.5 h-3.5" /> Add Items
                  </Link>
                </div>

                {watchlistItems.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center py-16 text-center px-6">
                    <div className="w-16 h-16 rounded-2xl bg-red-50 flex items-center justify-center mb-4">
                      <Heart className="w-8 h-8 text-red-200" />
                    </div>
                    <p className="font-semibold text-gray-700 mb-1">Your watchlist is empty</p>
                    <p className="text-sm text-gray-400 mb-5">Save items from any listing to track prices and get alerts</p>
                    <Link href="/browse" className="px-6 py-2.5 rounded-xl bg-[#4A5CE8] text-white font-bold text-sm hover:opacity-90 transition-opacity">
                      Browse Listings
                    </Link>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-50">
                    {watchlistItems.map((item) => {
                      const currentPrice = getCurrentPrice(item.product);
                      const hasDrop = currentPrice < item.priceAtAdd;
                      const saving = item.priceAtAdd - currentPrice;
                      const savedProduct = item.product as typeof item.product & { publicUrlToken?: string | null; _publicUrlToken?: string | null; publicId?: string | null; _publicId?: string | null; public_id?: string | null };
                      const listingReference = savedProduct.publicUrlToken || savedProduct._publicUrlToken || savedProduct.publicId || savedProduct._publicId || savedProduct.public_id || String(savedProduct.id);
                      const listingHref = `/listing/${encodeURIComponent(listingReference)}`;
                      return (
                        <div key={item.product.id} className="flex flex-wrap sm:flex-nowrap items-center gap-4 px-5 py-4 hover:bg-gray-50/50 transition-colors">
                          {/* Image */}
                          <Link href={listingHref} aria-label={`View ${item.product.title}`} className="w-16 h-16 rounded-xl bg-gray-50 border border-gray-100 flex-shrink-0 overflow-hidden cursor-pointer hover:ring-2 hover:ring-blue-500 focus-visible:ring-2 focus-visible:ring-blue-600">
                            <img src={item.product.image} alt={item.product.title} className="w-full h-full object-contain p-1.5" />
                          </Link>
                          {/* Details */}
                          <div className="flex-1 min-w-0">
                            <Link href={listingHref} className="block text-sm font-semibold text-gray-800 line-clamp-1 cursor-pointer hover:underline focus-visible:underline">{item.product.title}</Link>
                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                              <div className="flex items-baseline gap-1.5">
                                <span className={`font-bold text-base ${hasDrop ? "!text-emerald-700" : "!text-[#17365d]"}`}>
                                  £{currentPrice.toFixed(2)}
                                </span>
                                {hasDrop && (
                                  <span className="text-xs text-gray-400 line-through">£{item.priceAtAdd.toFixed(2)}</span>
                                )}
                              </div>
                              {hasDrop && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                                  <TrendingDown className="w-3 h-3" /> −£{saving.toFixed(2)}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-gray-400 mt-0.5">
                              Saved {new Date(item.addedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                              {" · "}{item.product.location}
                            </p>
                          </div>
                          {/* Actions */}
                          <div className="flex flex-col items-end gap-2 flex-shrink-0">
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={() => addToCart(item.product, 1)}
                                className="px-3 py-1.5 rounded-lg bg-[#F26B21] text-white text-xs font-bold hover:opacity-90 transition-opacity"
                                title="Add to cart"
                              >
                                Add to Cart
                              </button>
                              <Link
                                href={listingHref}
                                className="p-1.5 rounded-lg border border-gray-200 text-gray-400 hover:text-[#4A5CE8] hover:border-[#4A5CE8] transition-colors"
                                title="View listing"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </Link>
                              <button
                                onClick={() => toggleAlert(item.product.id)}
                                className={`p-1.5 rounded-lg border transition-colors ${item.alertEnabled ? "border-amber-200 text-amber-500 bg-amber-50" : "border-gray-200 text-gray-400 hover:border-gray-300"}`}
                                title={item.alertEnabled ? "Price alerts on" : "Price alerts off"}
                              >
                                {item.alertEnabled ? <BellIcon className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                              </button>
                              <button
                                onClick={() => removeFromWatchlist(item.product.id)}
                                className="p-1.5 rounded-lg border border-gray-200 text-gray-400 hover:border-red-200 hover:text-red-400 transition-colors"
                                title="Remove"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {hasDrop && item.alertEnabled && (
                              <span className="text-[10px] text-amber-600 font-semibold flex items-center gap-0.5">
                                <BellIcon className="w-3 h-3" /> Price-drop alerts enabled
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {watchlistItems.length > 0 && (
                  <div className="p-5 border-t border-gray-100 bg-gray-50/50">
                    <p className="text-xs text-gray-400 flex items-center gap-1.5">
                      <BellIcon className="w-3.5 h-3.5 text-amber-500" />
                      Price alerts are active for {watchlistItems.filter(i => i.alertEnabled).length} item{watchlistItems.filter(i => i.alertEnabled).length !== 1 ? "s" : ""}. Persistent price-drop and restock preferences can be managed below.
                    </p>
                  </div>
                )}
              </div>
              <WatchAlertsManager />
              </>
            )}
            {activeSection === "saved-searches" && <SavedSearchesSection />}
            {activeSection === "deal-pilot" && <DealPilotPanel />}
            {activeSection === "messages" && (
  <section className="rounded-2xl border border-blue-300 bg-white p-6 text-center dark:border-blue-700 dark:bg-[#111f36]">
    <MessageSquare className="mx-auto h-10 w-10 text-indigo-500" />
    <h2 className="mt-3 text-xl font-bold text-slate-900 dark:text-white">Messages</h2>
    <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">Your messages are available in the Bazunk message centre.</p>
    <Link href="/messages" className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white">Open Inbox <ArrowRight className="h-4 w-4" /></Link>
  </section>
)}
            {activeSection === "credits" && <CreditsSection user={user} />}
            {activeSection === "promotions" && (<div className="bz-finance-fun-page"><div className="bz-finance-fun-hero bz-finance-fun-promotions"><div className="bz-finance-fun-copy"><span className="bz-finance-fun-kicker"><Megaphone size={16}/> BAZUNK FINANCE</span><h2>Make your listings shine</h2><p>Discover colourful ways to get noticed and reach more buyers.</p><div className="bz-finance-fun-chips"><span><TrendingUp size={15}/>Boost visibility</span><span><Zap size={15}/>Stand out</span></div></div><div className="bz-finance-fun-art" aria-hidden="true"><div className="bz-finance-fun-orbit"><Megaphone size={66}/></div><div className="bz-finance-fun-coin"><Coins size={27}/></div><div className="bz-finance-fun-star"><Star size={24}/></div></div></div>
              <div className="bg-white rounded-2xl border border-gray-100 flex flex-col" style={{ minHeight: 400 }}>
                <div className="p-5 border-b border-gray-100 flex items-center justify-between">
                  <div>
                    <h2 className="font-bold text-gray-900">Promotions</h2>
                    <p className="text-xs text-gray-400 mt-0.5">Credits available: <span className="font-semibold text-gray-700">£{user.balance.toFixed(2)}</span></p>
                  </div>
                  <Link href="/promotions" className="text-xs text-[#4A5CE8] font-semibold hover:underline">View all tools →</Link>
                </div>
                <div className="p-5 grid grid-cols-2 gap-3">
                  {([
                    { id: "move-to-top",           title: "Move to Top",            desc: "Push your listing to the top of search results",                       credits: 199, days: 3,  Icon: ArrowUp,      bg: "bg-blue-50",    color: "text-blue-500"    },
                    { id: "featured-badge",        title: "Featured Badge",         desc: "Gold badge + premium placement in browse",                             credits: 299, days: 7,  Icon: Star,         bg: "bg-yellow-50",  color: "text-yellow-500", popular: true },
                    { id: "homepage-spotlight",    title: "Homepage Spotlight",     desc: "Feature your listing in the homepage spotlight carousel",               credits: 499, days: 7,  Icon: HomeIcon,     bg: "bg-purple-50",  color: "text-purple-500"  },
                    { id: "visibility-boost",      title: "Visibility Boost",       desc: "Higher ranking across all relevant search pages",                      credits: 349, days: 5,  Icon: Eye,          bg: "bg-emerald-50", color: "text-emerald-500" },
                    { id: "premium-placement",     title: "Premium Placement",      desc: "Top-3 placement across category and search pages",                     credits: 599, days: 10, Icon: Crown,        bg: "bg-pink-50",    color: "text-pink-500"    },
                    { id: "urgent-badge",          title: "Urgent Badge",           desc: "Attract immediate buyer attention with an urgent label",                credits: 149, days: 3,  Icon: Clock,        bg: "bg-orange-50",  color: "text-orange-500"  },
                    { id: "related-listings-5d",   title: "Related Listings",       desc: "Appear in the featured sidebar on related category listing pages",      credits: 249, days: 5,  Icon: Users,        bg: "bg-indigo-50",  color: "text-indigo-500"  },
                    { id: "newsletter-feature",    title: "Newsletter Feature",     desc: "Your listing featured in our weekly newsletter and blog posts",         credits: 299, days: 7,  Icon: Send,         bg: "bg-violet-50",  color: "text-violet-500"  },
                    { id: "badge-new-listing",     title: "Hot Seller Badge",       desc: "Add a 'Hot Seller' badge to stand out in browse and search results",          credits: 99, days: 30, Icon: Flame, bg: "bg-orange-50",  color: "text-orange-500"  },
                    { id: "engagement-boost",      title: "Engagement Tools",       desc: "Enable 'Ask a Question', 'Schedule a Visit' and contact features",     credits: 179, days: 14, Icon: MessageSquare, bg: "bg-cyan-50",    color: "text-cyan-500"    },
                  ] as { id: string; title: string; desc: string; credits: number; days: number; Icon: React.ElementType; bg: string; color: string; popular?: boolean }[]).map((p) => (
                    <Link key={p.id} href={`/promotions#${p.id}`}
                      className="relative rounded-2xl border border-gray-100 p-4 hover:border-[#4A5CE8]/30 hover:shadow-sm transition-all flex flex-col gap-3 group"
                    >
                      {p.popular && (
                        <span className="absolute top-3 right-3 text-[9px] font-bold bg-[#F26B21] text-white px-2 py-0.5 rounded-full">Popular</span>
                      )}
                      <div className={`w-9 h-9 rounded-xl ${p.bg} flex items-center justify-center`}>
                        <p.Icon className={`w-4.5 h-4.5 ${p.color}`} />
                      </div>
                      <div className="flex-1">
                        <p className="font-bold text-gray-900 text-sm">{p.title}</p>
                        <p className="text-xs text-gray-400 mt-0.5 leading-relaxed">{p.desc}</p>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-gray-700">{p.credits} credits <span className="font-normal text-gray-400">/ {p.days}d</span></span>
                        <span className="text-xs text-[#4A5CE8] font-semibold group-hover:underline">Apply →</span>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            </div>)}
            {activeSection === "profile" && (<div className="bz-account-credits-hero-slot"><div className="bz-account-credits-hero bz-account-hero-profile"><div className="bz-account-hero-copy"><span className="bz-account-hero-eyebrow"><User size={16}/> BAZUNK / YOUR ACCOUNT</span><h2>Make it yours</h2><p>Your profile, preferences and personal details — all in one place.</p><div className="bz-account-hero-chips"><span><User size={15}/>Personal details</span><span><ShieldCheck size={15}/>Your account</span></div></div><div className="bz-account-hero-art" aria-hidden="true"><div className="bz-account-hero-main"><User size={64}/></div><span className="bz-account-hero-orbit-one"><ShieldCheck size={24}/></span><span className="bz-account-hero-orbit-two"><Star size={24}/></span></div></div></div>)}
            {activeSection === "profile" && (
              <div className="bg-white rounded-2xl border border-gray-100 p-5" style={{ minHeight: 400 }}>
                {/* Header */}
                <div className="flex items-center justify-between mb-6">
                  <h2 className="font-bold text-gray-900">Profile</h2>
                  {!profileEdit ? (
                    <div className="flex items-center gap-3">
                      {profileSaved && (
                        <motion.span
                          initial={{ opacity: 0, x: 6 }}
                          animate={{ opacity: 1, x: 0 }}
                          className="text-xs text-emerald-600 font-semibold flex items-center gap-1"
                        >
                          <Check className="w-3 h-3" /> Saved
                        </motion.span>
                      )}
                      <button
                        onClick={() => { setProfileForm({ ...savedProfile }); setProfileEdit(true); setProfileSaved(false); }}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl border border-gray-200 text-gray-600 text-sm font-semibold hover:border-[#4A5CE8] hover:text-[#4A5CE8] transition-colors"
                        data-testid="button-edit-profile"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit Profile
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setProfileEdit(false)}
                        className="px-4 py-2 rounded-xl border border-gray-200 text-gray-500 text-sm font-semibold hover:border-gray-300 transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={async () => {
                          if (profileSaving) return;
                          setProfileSaveError("");
                          const updated = { ...profileForm };
                          const clerkEmail = user?.email || "";
                          const displayName = updated.name.trim();
                          const username = updated.username.trim().replace(/^@/, "");
                          if (!clerkEmail || !displayName) { setProfileSaveError("Enter your name before saving."); return; }
                          if (!/^[A-Za-z0-9._-]{3,30}$/.test(username)) { setProfileSaveError("Username must be 3–30 characters: letters, numbers, dots, underscores or hyphens."); return; }
                          setProfileSaving(true);
                          try {
                            const token = await getProfileToken();
                            if (!token) throw new Error("Your session has expired. Sign in again to update your profile.");
                            const response = await fetch("/api/listings/seller-name", {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                              body: JSON.stringify({ name: displayName, username }),
                            });
                            const data = await response.json().catch(() => ({}));
                            if (!response.ok) throw new Error(data.error || "Could not save your profile. Please try again.");
                            try { localStorage.setItem(`sbd_profile_v1_${clerkEmail}`, JSON.stringify({ name: displayName, username })); } catch {}
                            setSavedProfile({ name: displayName, email: clerkEmail, username });
                            setProfileForm({ name: displayName, email: clerkEmail, username });
                            window.dispatchEvent(new CustomEvent("bazunk-profile-updated", { detail: { name: displayName, username } }));
                            setProfileEdit(false);
                            setProfileSaved(true);
                            setTimeout(() => setProfileSaved(false), 3000);
                          } catch (error) {
                            setProfileSaveError(error instanceof Error ? error.message : "Could not save your profile.");
                          } finally { setProfileSaving(false); }
                        }}
                        className="px-4 py-2 rounded-xl bg-[#4A5CE8] text-white text-sm font-semibold hover:opacity-90 transition-opacity flex items-center gap-1.5"
                        disabled={profileSaving}
                        data-testid="button-save-profile"
                      >
                        <Check className="w-3.5 h-3.5" /> {profileSaving ? "Saving…" : "Save Changes"}
                      </button>
                    </div>
                  )}
                </div>

                {/* Avatar row */}
                <div className="flex items-center gap-4 mb-6">
                  <div className="relative">
                    <div className="w-16 h-16 rounded-full overflow-hidden bg-[#3B4FD8] flex items-center justify-center text-white text-2xl font-bold">
                      {clerkProfileUser?.imageUrl ? <img src={clerkProfileUser.imageUrl} alt="Your profile photo" className="h-full w-full object-cover" /> : (profileEdit ? profileForm.name : savedProfile.name).charAt(0).toUpperCase()}
                    </div>
                    <input ref={photoInputRef} type="file" accept="image/*" className="hidden" aria-label="Choose profile photo" onChange={e => void uploadProfilePhoto(e.target.files?.[0])} />
                    {profileEdit && (
                      <button type="button" disabled={photoSaving} onClick={() => photoInputRef.current?.click()} aria-label="Change profile photo" title="Change profile photo" className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#4A5CE8] text-white flex items-center justify-center border-2 border-white hover:bg-[#3A4CC8] disabled:opacity-50 transition-colors">
                        <Camera className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div>
                    <p className="font-bold text-gray-900">{profileEdit ? profileForm.name || savedProfile.name : savedProfile.name}</p>
                    <p className="text-sm text-gray-500">{profileEdit ? profileForm.email || savedProfile.email : savedProfile.email}</p>
                  </div>
                </div>

                {photoError && <p role="alert" className="mb-3 text-sm text-red-700">{photoError}</p>}
                {profileSaveError && <p role="alert" className="mb-3 text-sm font-semibold text-red-300">{profileSaveError}</p>}
                {/* Fields */}
                <div className="space-y-4">
                  {/* Full Name */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1.5">Full Name</label>
                    {profileEdit ? (
                      <input
                        type="text"
                        value={profileForm.name}
                        onChange={e => setProfileForm(f => ({ ...f, name: e.target.value }))}
                        className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm text-gray-900 font-medium focus:outline-none focus:border-[#4A5CE8] focus:ring-2 focus:ring-[#4A5CE8]/10 transition-colors"
                        placeholder="Your full name"
                        data-testid="input-profile-name"
                      />
                    ) : (
                      <div className="px-4 py-2.5 rounded-xl bg-gray-50 text-sm text-gray-900 font-medium">{savedProfile.name}</div>
                    )}
                  </div>

                  {/* Email — always read-only; managed by your sign-in provider */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1.5">Email Address</label>
                    <div className="px-4 py-2.5 rounded-xl bg-gray-50 text-sm text-gray-900 font-medium">{user?.email || clerkProfileUser?.primaryEmailAddress?.emailAddress || savedProfile.email}</div>
                    <p className="text-xs text-slate-300 mt-2">To change your email address, open your sign-in account settings and select Email addresses.</p>
                    <button type="button" onClick={() => openUserProfile()} className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-blue-400 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700/30"><ExternalLink className="h-3.5 w-3.5" /> Manage sign-in email</button>
                  </div>

                  {/* Username */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1.5">Username</label>
                    {profileEdit ? (
                      <div className="flex rounded-xl border border-gray-200 overflow-hidden focus-within:border-[#4A5CE8] focus-within:ring-2 focus-within:ring-[#4A5CE8]/10 transition-colors">
                        <span className="px-3 py-2.5 bg-gray-50 border-r border-gray-200 text-sm text-gray-400 font-medium select-none">@</span>
                        <input
                          type="text"
                          value={profileForm.username}
                          onChange={e => setProfileForm(f => ({ ...f, username: e.target.value.replace(/\s/g, "") }))}
                          className="flex-1 px-3 py-2.5 text-sm text-gray-900 font-medium focus:outline-none bg-white"
                          placeholder="username"
                          data-testid="input-profile-username"
                        />
                      </div>
                    ) : (
                      <div className="px-4 py-2.5 rounded-xl bg-gray-50 text-sm text-gray-900 font-medium">@{savedProfile.username}</div>
                    )}
                  </div>

                </div>

              </div>
            )}
            {activeSection === "security" && <div className="bz-account-credits-hero-slot"><div className="bz-account-credits-hero bz-account-hero-security"><div className="bz-account-hero-copy"><span className="bz-account-hero-eyebrow"><Shield size={16}/> BAZUNK / YOUR ACCOUNT</span><h2>Stay safe. Stay in control.</h2><p>Manage account security and protect your Bazunk experience.</p><div className="bz-account-hero-chips"><span><ShieldCheck size={15}/>Protection</span><span><Lock size={15}/>Security</span></div></div><div className="bz-account-hero-art" aria-hidden="true"><div className="bz-account-hero-main"><Shield size={64}/></div><span className="bz-account-hero-orbit-one"><ShieldCheck size={24}/></span><span className="bz-account-hero-orbit-two"><Star size={24}/></span></div></div></div>}
            {activeSection === "security" && <SecuritySection />}
            {activeSection === "verification" && <div className="bz-account-credits-hero-slot"><div className="bz-account-credits-hero bz-account-hero-verification"><div className="bz-account-hero-copy"><span className="bz-account-hero-eyebrow"><ShieldCheck size={16}/> BAZUNK / YOUR ACCOUNT</span><h2>Get verified. Stand out.</h2><p>Build confidence and manage your identity verification.</p><div className="bz-account-hero-chips"><span><Star size={15}/>Build trust</span><span><Shield size={15}/>Verification</span></div></div><div className="bz-account-hero-art" aria-hidden="true"><div className="bz-account-hero-main"><ShieldCheck size={64}/></div><span className="bz-account-hero-orbit-one"><ShieldCheck size={24}/></span><span className="bz-account-hero-orbit-two"><Star size={24}/></span></div></div></div>}
            {activeSection === "verification" && <VerificationSection userEmail={user?.email ?? ""} />}
            {activeSection === "addresses" && <div className="bz-account-credits-hero-slot"><div className="bz-account-credits-hero bz-account-hero-addresses"><div className="bz-account-hero-copy"><span className="bz-account-hero-eyebrow"><MapPin size={16}/> BAZUNK / YOUR ACCOUNT</span><h2>Your places, sorted.</h2><p>Keep delivery and contact addresses organised for smoother shopping.</p><div className="bz-account-hero-chips"><span><MapPin size={15}/>Addresses</span><span><ShoppingBag size={15}/>Easy checkout</span></div></div><div className="bz-account-hero-art" aria-hidden="true"><div className="bz-account-hero-main"><MapPin size={64}/></div><span className="bz-account-hero-orbit-one"><ShieldCheck size={24}/></span><span className="bz-account-hero-orbit-two"><Star size={24}/></span></div></div></div>}
            {activeSection === "addresses" && <AddressesSection />}
            {activeSection === "seller-payouts" && <div className="bz-finance-fun-page"><div className="bz-finance-fun-hero bz-finance-fun-payouts"><div className="bz-finance-fun-copy"><span className="bz-finance-fun-kicker"><Banknote size={16}/> BAZUNK FINANCE</span><h2>Your money, in motion</h2><p>Follow earnings from sale to payout with a clearer view of every stage.</p><div className="bz-finance-fun-chips"><span><CheckCircle size={15}/>Eligible funds</span><span><Clock size={15}/>Pending payouts</span></div></div><div className="bz-finance-fun-art" aria-hidden="true"><div className="bz-finance-fun-orbit"><Banknote size={66}/></div><div className="bz-finance-fun-coin"><Coins size={27}/></div><div className="bz-finance-fun-star"><Star size={24}/></div></div></div><PaymentSection defaultTab="payouts" /></div>}
            {activeSection === "payment-cards" && <div className="bz-finance-fun-page"><div className="bz-finance-fun-hero bz-finance-fun-cards"><div className="bz-finance-fun-copy"><span className="bz-finance-fun-kicker"><CreditCard size={16}/> BAZUNK FINANCE</span><h2>Payments made simple</h2><p>Manage secure payment methods in one colourful place.</p><div className="bz-finance-fun-chips"><span><ShieldCheck size={15}/>Secure checkout</span><span><Plus size={15}/>Add a card</span></div></div><div className="bz-finance-fun-art" aria-hidden="true"><div className="bz-finance-fun-orbit"><CreditCard size={66}/></div><div className="bz-finance-fun-coin"><Coins size={27}/></div><div className="bz-finance-fun-star"><Star size={24}/></div></div></div><PaymentSection defaultTab="cards" /></div>}
            {activeSection === "auto-accept" && <AutoAcceptSection />}
            {activeSection === "offers" && <OffersSection />}
            {activeSection === "go-live" && <div className="bz-seller-vivid-page"><div className="bz-seller-vivid-hero bz-seller-live-hero"><div className="bz-seller-vivid-copy"><span className="bz-seller-vivid-eyebrow"><Radio size={15}/> BAZUNK CREATOR STUDIO</span><h2>Lights on. <span>Let's go live!</span></h2><p>Set up your stream, showcase products and turn your audience into shoppers.</p><div className="bz-seller-vivid-chips"><span><Video size={15}/> Live video</span><span><ShoppingBag size={15}/> Shoppable streams</span><span><Zap size={15}/> Instant deals</span></div></div><div className="bz-seller-vivid-art" aria-hidden="true"><div className="bz-seller-art-orbit"><Video size={64}/><span className="bz-seller-art-live"><span className="bz-seller-live-dot"/> LIVE</span></div><div className="bz-seller-art-bubble"><ShoppingBag size={25}/></div><div className="bz-seller-art-spark"><Zap size={25}/></div></div></div><div className="bz-live-feature-grid"><div className="bz-live-feature-card bz-live-feature-blue"><span className="bz-live-feature-icon"><Video size={23}/></span><strong>01 · Connect</strong><p>Choose YouTube or Twitch</p></div><div className="bz-live-feature-card bz-live-feature-orange"><span className="bz-live-feature-icon"><Radio size={23}/></span><strong>02 · Create</strong><p>Give your broadcast a title</p></div><div className="bz-live-feature-card bz-live-feature-green"><span className="bz-live-feature-icon"><ShoppingBag size={23}/></span><strong>03 · Showcase</strong><p>Feature your products live</p></div><div className="bz-live-feature-card bz-live-feature-pink"><span className="bz-live-feature-icon"><Zap size={23}/></span><strong>04 · Go Live</strong><p>Start your shopping stream</p></div></div><GoLiveSection /></div>}
            {activeSection === "buyer-protection" && <div className="bz-support-credits-page"><div className="bz-support-credits-hero bz-support-hero-protection"><div className="bz-support-hero-copy"><span className="bz-support-hero-eyebrow"><ShieldCheck size={16}/> BAZUNK / HELP & SUPPORT</span><h2>Shop with confidence</h2><p>Understand the protections available when buying on Bazunk.</p><div className="bz-support-hero-chips"><span><Shield size={15}/>Buyer protection</span><span><CheckCircle size={15}/>Peace of mind</span></div></div><div className="bz-support-hero-art" aria-hidden="true"><div className="bz-support-hero-main"><ShieldCheck size={64}/></div><span className="bz-support-hero-float-one"><ShieldCheck size={24}/></span><span className="bz-support-hero-float-two"><Star size={24}/></span></div></div><BuyerProtectionDashSection /></div>}
            {activeSection === "disputes" && <div className="bz-support-credits-page"><div className="bz-support-credits-hero bz-support-hero-disputes"><div className="bz-support-hero-copy"><span className="bz-support-hero-eyebrow"><Handshake size={16}/> BAZUNK / HELP & SUPPORT</span><h2>Let's sort it out</h2><p>Review disputes and follow the steps towards a resolution.</p><div className="bz-support-hero-chips"><span><MessageSquare size={15}/>Communicate</span><span><ShieldCheck size={15}/>Resolve issues</span></div></div><div className="bz-support-hero-art" aria-hidden="true"><div className="bz-support-hero-main"><Handshake size={64}/></div><span className="bz-support-hero-float-one"><ShieldCheck size={24}/></span><span className="bz-support-hero-float-two"><Star size={24}/></span></div></div><DisputesSection /></div>}
            {activeSection === "returns" && <div className="bz-support-credits-page"><div className="bz-support-credits-hero bz-support-hero-returns"><div className="bz-support-hero-copy"><span className="bz-support-hero-eyebrow"><RotateCcw size={16}/> BAZUNK / HELP & SUPPORT</span><h2>Returns made clearer</h2><p>Track return requests and see what happens next.</p><div className="bz-support-hero-chips"><span><Package size={15}/>Return items</span><span><CheckCircle size={15}/>Track progress</span></div></div><div className="bz-support-hero-art" aria-hidden="true"><div className="bz-support-hero-main"><RotateCcw size={64}/></div><span className="bz-support-hero-float-one"><ShieldCheck size={24}/></span><span className="bz-support-hero-float-two"><Star size={24}/></span></div></div><ReturnsSection /></div>}
            {activeSection === "my-listings" && <MyListingsSection userEmail={user.email} />}
            {activeSection === "my-auctions" && <MyAuctionsSection />}
            {activeSection === "my-bids" && <MyBidsSection />}
            {activeSection === "my-flash-sales" && <MyFlashSalesSection />}
            {activeSection === "support-tickets" && <div className="bz-support-credits-page"><div className="bz-support-credits-hero bz-support-hero-tickets"><div className="bz-support-hero-copy"><span className="bz-support-hero-eyebrow"><LifeBuoy size={16}/> BAZUNK / HELP & SUPPORT</span><h2>We're here to help</h2><p>Keep your support conversations and requests in one place.</p><div className="bz-support-hero-chips"><span><MessageSquare size={15}/>Get help</span><span><Clock size={15}/>Track requests</span></div></div><div className="bz-support-hero-art" aria-hidden="true"><div className="bz-support-hero-main"><LifeBuoy size={64}/></div><span className="bz-support-hero-float-one"><ShieldCheck size={24}/></span><span className="bz-support-hero-float-two"><Star size={24}/></span></div></div><SupportTicketsSection user={user} /></div>}
          </motion.div>
        </main>
      </div>

      <Footer />
    </div>
  );
}

/** Full-page store manager, replacing the former dashboard modal. */
export function MyStorePage({ settingsPage = false }: { settingsPage?: boolean }) {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const [listings, setListings] = useState<StoredListing[]>([]);
  const { getToken } = useClerkAuth();
  useEffect(() => { fetchMyListings(user?.email ?? "", getToken).then(setListings); }, [user?.email, getToken]);
  const activeListings = listings.filter(l => l.status === "active" || l.status === "published");
  return <div className="min-h-screen bg-[#f3f4f6] dark:bg-[#080d20]">
    <Navbar />
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div><p className="text-xs font-black tracking-widest uppercase text-orange-600">Seller workspace</p><h1 className="text-3xl font-black text-slate-950 dark:text-white mt-1">{settingsPage ? "Store Settings" : "My Store"}</h1><p className="text-sm !text-slate-700 dark:!text-orange-100">{settingsPage ? "Manage your store preferences and connected selling tools." : "Manage, edit and preview your store on its own page."}</p></div>
        <Link href="/dashboard" className="inline-flex items-center gap-2 rounded-xl !bg-orange-500 !text-black px-5 py-3 font-black hover:!bg-orange-400"><ArrowRight className="w-4 h-4 rotate-180"/> Back to Dashboard</Link>
      </div>
      <nav aria-label="Store pages" className="flex flex-wrap gap-3 mb-5">
        <Link href="/my-store" style={{backgroundColor: settingsPage ? "#171717" : "#f97316",color: settingsPage ? "#ffffff" : "#000000",border:"2px solid #ea580c",borderRadius:"12px",padding:"11px 18px",fontWeight:800,textDecoration:"none",display:"inline-flex",alignItems:"center",justifyContent:"center",minHeight:"44px"}} aria-current={!settingsPage ? "page" : undefined}>My Store</Link>
        <Link href="/my-store/settings" style={{backgroundColor: settingsPage ? "#f97316" : "#171717",color: settingsPage ? "#000000" : "#ffffff",border:"2px solid #ea580c",borderRadius:"12px",padding:"11px 18px",fontWeight:800,textDecoration:"none",display:"inline-flex",alignItems:"center",justifyContent:"center",minHeight:"44px"}} aria-current={settingsPage ? "page" : undefined}>Store Settings</Link>
      </nav>
      <div className="rounded-2xl overflow-hidden bg-white shadow-sm"><MyStoreSection settingsPage={settingsPage} onNavigate={section => navigate(`/dashboard?section=${encodeURIComponent(section)}`)} /></div>
      {!settingsPage && <section id="my-listings" className="mt-8 rounded-2xl bg-white dark:bg-[#141414] border border-orange-300 dark:border-orange-600/40 p-5 sm:p-7 scroll-mt-8">
        <div className="flex items-center gap-2"><Flame className="w-6 h-6 text-orange-500"/><h2 className="text-xl font-black text-slate-950 dark:text-orange-300">My Listings</h2></div>
        <p className="text-sm text-slate-700 dark:text-orange-100 mt-2">Your active store listings.</p>
        {activeListings.length ? <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-5">{activeListings.map(item => <Link key={item.id} href={`/listing/${item.publicId ?? item.id}`} className="rounded-xl border border-slate-200 dark:border-orange-600/40 overflow-hidden bg-slate-50 dark:bg-[#24201c] hover:border-orange-500">
          <div className="aspect-square bg-white flex items-center justify-center">{item.image ? <img src={item.image} alt={item.title} className="w-full h-full object-contain"/> : <Package className="w-12 h-12 text-slate-300"/>}</div>
          <div className="p-3"><p className="text-sm font-bold line-clamp-2 text-slate-950 dark:text-orange-100">{item.title}</p><p className="text-sm font-black text-orange-600 dark:text-orange-400 mt-2">£{item.price.toFixed(2)}</p><p className="text-xs text-slate-600 dark:text-orange-200 mt-1">{item.views ?? 0} views</p></div>
        </Link>)}</div> : <p className="text-sm text-slate-700 dark:text-orange-100 mt-5">No active store listings to show yet. Once you publish items, your products will appear here.</p>}
      </section>}
    </main>
    <Footer />
  </div>;
}
