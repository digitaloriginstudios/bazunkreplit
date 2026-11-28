import { BulkListingConversion, type ConversionKind } from "./BulkListingConversion";
import "./AdminListingsContrast.css";
import { MarketplaceLoader } from "@/components/MarketplaceLoader";
import { Fragment, useState, useEffect } from "react";
import { useLocation } from "wouter";
import { Search, RefreshCw, ExternalLink, ShoppingCart, Loader2, Package, Pencil, Trash2, EyeOff, Copy, Share2, Flag, Link2 } from "lucide-react";
import { AdminListingPromotion } from "@/components/AdminListingPromotion";
import { AdminLayout } from "./AdminLayout";
import { AdminListingEditor, AdminListingCatalogueTools } from "./AdminProductsPage";
import { catalogueTaxonomy, type CatalogueCategory } from "./catalogueTaxonomy";
import { AdminBulkSelection } from "@/components/admin/AdminBulkSelection";
import { AdminManagementHeader, AdminStatusTabs } from "@/components/admin/AdminUi";
import { useAdmin } from "@/context/AdminContext";

interface Listing {
  id: number;
  public_id: string | null;
  public_url_token: string | null;
  title: string;
  price: string;
  currency: string;
  category: string;
  subcategory: string | null;
  subsubcategory?: string | null;
  condition: string;
  status: string;
  seller_email: string;
  seller_username: string | null;
  specifications: string | null;
  image: string | null;
  created_at: string;
}

interface ThirdLevelCategory {
  category: string;
  subcategory: string;
  slug: string;
  name: string;
  visible: boolean;
}

interface Specs {
  admin_third_level_slug?: string;
  amazon_url?: string;
  aliexpress_url?: string;
  aliexpress_id?: string;
  asin?: string;
  source?: string;
  ebay_url?: string;
  item_id?: string;
  own_ebay_item_id?: string;
}

function parseSpecs(raw: string | null): Specs {
  if (!raw) return {};
  try { return JSON.parse(raw) ?? {}; } catch { return {}; }
}

function aliExpressSourceUrl(specs: Specs, publicId: string | null): string | undefined {
  if (specs.aliexpress_url) {
    try {
      const url = new URL(specs.aliexpress_url);
      if (url.protocol === "https:" && !url.username && !url.password &&
          (url.hostname === "aliexpress.com" || url.hostname.endsWith(".aliexpress.com"))) return url.href;
    } catch { /* Use the saved product ID when the original URL is unavailable. */ }
  }
  const id = specs.aliexpress_id ?? publicId?.match(/^BZK-ALI-(\d{10,20})$/)?.[1];
  return id && /^\d{10,20}$/.test(id) ? `https://www.aliexpress.com/item/${id}.html` : undefined;
}

const STATUS_STYLE: Record<string, string> = {
  active:   "bg-emerald-100 text-emerald-700",
  pending:  "bg-amber-100 text-amber-700",
  sold:     "bg-gray-100 text-gray-500",
  inactive: "bg-red-100 text-red-600",
};

export function AdminListingsPage() {
  const { isAdmin, authFetch } = useAdmin();
  const [supplierRatingBusy,setSupplierRatingBusy]=useState<string|null>(null);
  const [reviewMessages,setReviewMessages]=useState<Record<string,string>>({});
  async function refreshSupplierRating(id:string|number){
    const key=String(id);setSupplierRatingBusy(key);
    try{const r=await authFetch("/api/admin/supplier-reviews/refresh-summary",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({listingId:Number(id)})});
      if(!r.headers.get("content-type")?.includes("application/json"))throw Error("Review API unavailable");
      const d=await r.json();if(!r.ok)throw Error(d.error||"Refresh failed");
      setReviewMessages(old=>({...old,[key]:d.rating==null?"No supplier rating returned":"Supplier rating: "+d.rating+"/5"}));
    }catch(e){setReviewMessages(old=>({...old,[key]:e instanceof Error?e.message:String(e)}));}finally{setSupplierRatingBusy(null); }
  }
  const [location, setLocation] = useLocation();
  const auditorPage=location.split("?")[0]==="/admin/category-auditor";

  const [listings, setListings] = useState<Listing[]>([]);
  const [view,setView]=useState<"listings"|"import-export">("listings");
  const [editingId,setEditingId]=useState<number|null>(null);

  const [rowBusy,setRowBusy]=useState<number|null>(null);
  const [deleteBusy,setDeleteBusy]=useState(false);
  const [deleteMessage,setDeleteMessage]=useState("");
  const [sharingId,setSharingId]=useState<number|null>(null);
  const [copiedId,setCopiedId]=useState<number|null>(null);
  const publicListingUrl=(l:Listing)=>window.location.origin+"/listing/"+(l.public_url_token||l.public_id||l.id);
  async function copyAdminListingLink(l:Listing){try{await navigator.clipboard.writeText(publicListingUrl(l));setCopiedId(l.id);}catch{setActionError("Unable to copy link. Please copy it from the public listing.");}}
  function shareAdminListing(l:Listing){const url=publicListingUrl(l);if(navigator.share){void navigator.share({title:l.title,url}).catch(()=>{});}else{window.open("https://wa.me/?text="+encodeURIComponent(l.title+" "+url),"_blank","noopener,noreferrer");}}
  const [actionError,setActionError]=useState("");
  async function hideListing(id:number) {
    setRowBusy(id);setActionError("");
    try {
      const res=await authFetch(`/api/admin/listings/${id}/visibility`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({hidden:true})});
      const data=await res.json().catch(()=>null);
      if(!res.ok)throw Error(data?.error||"Could not hide listing");
      setListings(prev=>prev.map(l=>l.id===id?{...l,status:"inactive"}:l));
    }catch(e){setActionError(e instanceof Error?e.message:"Action failed");}
    finally{setRowBusy(null);}
  }
  async function deleteListings(ids: string[]) {
    if (deleteBusy || rowBusy !== null || !ids.length) return;
    const label = ids.length === 1 ? "this listing" : `${ids.length} selected listings`;
    if (!window.confirm(`Permanently delete ${label}? This cannot be undone. Protected listings will be skipped.`)) return;
    setDeleteBusy(true);
    setDeleteMessage("");
    const deleted = new Set<string>();
    const failed: string[] = [];
    try {
      for (const id of ids) {
        setDeleteMessage(`Deleting ${deleted.size + failed.length + 1} of ${ids.length}…`);
        try {
          const res = await authFetch(`/api/admin/listings/${encodeURIComponent(id)}/safe-delete`, { method: "DELETE" });
          const result = await res.json().catch(() => null);
          if (!res.ok || result?.deleted !== true) throw Error(result?.error || "Could not delete listing.");
          deleted.add(id);
        } catch (error) {
          failed.push(`#${id}: ${error instanceof Error ? error.message : "Could not delete listing."}`);
        }
      }
      setListings(current => current.filter(listing => !deleted.has(String(listing.id))));
      setSelectedIds(current => current.filter(id => !deleted.has(id)));
      setTotal(current => Math.max(0, current - deleted.size));
      const removedOnPage = listings.filter(listing => deleted.has(String(listing.id))).length;
      if (offset > 0 && removedOnPage === listings.length) setOffset(Math.max(0, offset - LIMIT));
      else if (deleted.size) await load(true).catch(() => setActionError("Listings were deleted, but the table could not refresh."));
    } finally {
      setDeleteMessage(`${deleted.size} deleted.${failed.length ? " " + failed.length + " could not be deleted.\n" + failed.join("\n") : ""}`);
      setDeleteBusy(false);
    }
  }
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get("search") || "");
  const [filter, setFilter] = useState<"all" | "imported" | "user">("all");
  const [offset, setOffset] = useState(0);
  const [sort,setSort]=useState("newest");
  const [jumpPage, setJumpPage] = useState('1');
  useEffect(() => { setJumpPage(String(Math.floor(offset / 50) + 1)); }, [offset]);
  const [statusFilter,setStatusFilter]=useState("all");
  const [conversion, setConversion] = useState<{ kind: ConversionKind; listings: Listing[] } | null>(null);
  const [selectedIds,setSelectedIds]=useState<string[]>([]);
  const [mediaBusy,setMediaBusy]=useState(false);
  const [mediaMessage,setMediaMessage]=useState("");
  const [catalogueMediaBusy,setCatalogueMediaBusy]=useState(false);
  async function syncCatalogueMedia() {
    if(mediaBusy || catalogueMediaBusy || !window.confirm("Refresh media for the entire AliExpress catalogue? This may take some time.")) return;
    setCatalogueMediaBusy(true);
    setMediaMessage("Finding AliExpress listings…");
    let after=0,ok=0,failed=0;
    try {
      while(true){
        const page=await authFetch("/api/admin/aliexpress-media-listings?after="+after);
        const data=await page.json();
        if(!page.ok) throw new Error(data.error || "Catalogue lookup failed");
        const ids:number[]=data.ids ?? [];
        for(let i=0;i<ids.length;i+=20){
          const r=await authFetch("/api/admin/aliexpress-sync-media",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({listingIds:ids.slice(i,i+20)})});
          const result=await r.json();
          if(!r.ok) throw new Error(result.error || "Media refresh failed");
          for(const item of result.results ?? []) {if(item.status==="ok") ok++; else failed++;}
          setMediaMessage("Catalogue media: "+ok+" updated, "+failed+" failed.");
        }
        if(data.next===null || !ids.length) break;
        if(!Number.isSafeInteger(data.next)||data.next<=after) throw new Error("Invalid catalogue cursor");
        after=data.next;
      }
      setMediaMessage("Catalogue media complete: "+ok+" updated, "+failed+" failed.");
    } catch(e){setMediaMessage("Stopped: "+ok+" updated, "+failed+" failed. "+(e instanceof Error?e.message:"Unknown error"));}
    finally{setCatalogueMediaBusy(false);}
  }
  async function syncMedia(ids:number[]) {
    if(mediaBusy || catalogueMediaBusy || !ids.length) return;
    setMediaBusy(true); setMediaMessage("Refreshing supplier media…");
    let ok=0, failed=0; const errors:string[]=[];
    try {
      for(let i=0;i<ids.length;i+=20){
        const batch=ids.slice(i,i+20);
        const r=await authFetch("/api/admin/aliexpress-sync-media",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({listingIds:batch})});
        const data=await r.json();
        if(!r.ok) throw new Error(data.error || "Media sync failed");
        for(const item of data.results ?? []) { if(item.status==="ok") ok++; else {failed++; errors.push(String(item.id)+": "+String(item.error));} }
        setMediaMessage("Media sync: "+ok+" updated, "+failed+" failed; "+Math.min(i+20,ids.length)+"/"+ids.length+" processed.");
      }
    } catch(e){errors.push(e instanceof Error?e.message:"Media sync failed");}
    finally {setMediaBusy(false);setMediaMessage(ok+" updated, "+failed+" failed."+ (errors.length?" "+errors.slice(0,5).join("; "):""));}
  }

  const [bulkPromoOpen,setBulkPromoOpen]=useState(false);
  const [bulkPromoOptions,setBulkPromoOptions]=useState<{type:string;label:string;daysValid:number}[]>([]);
  const [bulkPromoSelected,setBulkPromoSelected]=useState<Record<string,number>>({});
  const [bulkPromoBusy,setBulkPromoBusy]=useState(false);
  const [bulkPromoMessage,setBulkPromoMessage]=useState("");
  async function openBulkPromotions(){
    if (!selectedIds.length && !listings.length) {setActionError("No listings loaded to promote.");return;}
    if (!selectedIds.length) setSelectedIds(listings.map(l=>String(l.id)));
    setBulkPromoOpen(true);setBulkPromoBusy(true);setBulkPromoMessage("");
    try{
      const res=await authFetch(`/api/admin/listings/${selectedIds[0]||listings[0].id}/promotions`);
      const data=await res.json().catch(()=>({}));
      if(!res.ok||!Array.isArray(data.options))throw Error(data.error||"Cannot load promotion options");
      setBulkPromoOptions(data.options);setBulkPromoSelected(data.options.length?{[data.options[0].type]:data.options[0].daysValid}:{});
    }catch(e){setBulkPromoMessage(e instanceof Error?e.message:"Cannot load promotions");}
    finally{setBulkPromoBusy(false);}
  }
  async function applyBulkPromotions(){
    const ids=[...selectedIds],promotions=bulkPromoOptions.filter(o=>bulkPromoSelected[o.type]!==undefined).map(o=>({type:o.type,days:bulkPromoSelected[o.type]}));
    if(!ids.length||!promotions.length){setBulkPromoMessage("Select listings and at least one promotion.");return;}
    if(promotions.some(p=>!Number.isInteger(p.days)||p.days<1||p.days>365)){setBulkPromoMessage("Each selected promotion needs 1–365 whole days.");return;}
    const total=ids.length*promotions.length;
    if(!window.confirm(`Apply ${promotions.length} promotion types to ${ids.length} listings (${total} grants)? No seller credits charged. Existing promotions of matching types will have their expiry reset.`))return;
    setBulkPromoBusy(true);setBulkPromoMessage("");
    let ok=0;const failed:string[]=[];
    const failedIds=new Set<string>();
    for(const id of ids){
      for(const promo of promotions){
        try{
          const res=await authFetch(`/api/admin/listings/${encodeURIComponent(id)}/promotions`,{method:"POST",body:JSON.stringify(promo)});
          const data=await res.json().catch(()=>({}));
          if(!res.ok||data.ok!==true)throw Error(data.error||`HTTP ${res.status}`);
          ok++;
        }catch(e){failedIds.add(id);failed.push(`${id}/${promo.type}: ${e instanceof Error?e.message:"Network error"}`);}
      }
    }
    setBulkPromoMessage(`Applied ${ok}/${total} promotion grants across ${ids.length} listings. ${failed.length?`Failures: ${failed.slice(0,10).join("; ")}`:"All promotions saved."}`);
    setSelectedIds([...failedIds]);
    setBulkPromoBusy(false);
  }
  const visibleIds=listings.map(l=>String(l.id));
  const [imageEditing, setImageEditing] = useState<number | null>(null);
  const [imageDraft, setImageDraft] = useState("");
  const [imageSaving, setImageSaving] = useState<number | null>(null);
  const [imageError, setImageError] = useState("");
  type Review={source?:string;sourceCategory?:string;evidence?:string[];rejected?:boolean;id:number;title:string;category:string;subcategory:string|null;currentThird:string;suggestedCategory:string;suggestedSubcategory:string;suggestedThird:string;thirdName:string;thirdVisible:boolean;confidence:"high"|"medium"|"low";approved:boolean;approvedAt:string|null};
  const [reviews,setReviews]=useState<Review[]>([]);
  const [reviewOpen,setReviewOpen]=useState(false);
  const [reviewLoading,setReviewLoading]=useState(false);
  const [reviewError,setReviewError]=useState("");
  const [reviewBusy,setReviewBusy]=useState<number|null>(null);
  const [catalogue, setCatalogue] = useState<CatalogueCategory[]>(() => catalogueTaxonomy([]));
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    void authFetch("/api/taxonomy/category-overrides").then(async response => {
      if (!response.ok) return;
      const { overrides } = await response.json();
      if (active && Array.isArray(overrides)) setCatalogue(catalogueTaxonomy(overrides));
    }).catch(() => {});
    return () => { active = false; };
  }, [isAdmin]);
  const categoryOptions = catalogue.filter(row => !row.subcategory_slug).map(row => ({
    slug: row.category_slug,
    name: row.name,
    subcategories: catalogue.filter(sub => sub.category_slug === row.category_slug && sub.subcategory_slug)
      .map(sub => ({ slug: sub.subcategory_slug, name: sub.name })),
  }));
  const [taxonomy,setTaxonomy]=useState<ThirdLevelCategory[]>([]);
  async function loadThirdLevelCategories(): Promise<ThirdLevelCategory[]> {
    const response = await authFetch("/api/admin/taxonomy/third-level");
    if (!response.ok) throw new Error("Could not load third-level categories.");
    const data = await response.json();
    if (!Array.isArray(data.categories)) throw new Error("Could not load third-level categories.");
    return data.categories;
  }
  const [enableThirdIds,setEnableThirdIds]=useState<number[]>([]);
  const [auditJob,setAuditJob]=useState(()=>localStorage.getItem("bazunk-category-audit")||"");
  const [auditStatus,setAuditStatus]=useState("");
  type AuditHistory={trigger_type?:string;use_ai?:boolean;id:string;status:string;processed:number;total:number;created_at:string;error?:string};
  const [auditHistory,setAuditHistory]=useState<AuditHistory[]>([]);
  const [auditHistoryOpen,setAuditHistoryOpen]=useState(false);
  const [detectedGaps,setDetectedGaps]=useState<{category:string;subcategory:string;name:string;slug:string;action:string;count:number;ids:number[]}[]>([]);
  async function detectGaps(){try{const r=await authFetch("/api/admin/listings/category-audits/"+auditJob+"/gaps");const d=await r.json();if(!r.ok)throw Error(d.error||"Gap detection failed");setDetectedGaps(d.gaps||[]);setGapMessage(d.gaps?.length?"Review the suggested category gaps below.":"No category gaps detected.");}catch(e){setGapMessage(e instanceof Error?e.message:String(e));}}
  const [gapHistory,setGapHistory]=useState<{id:string;category:string;subcategory:string;slug:string;created_at:string;undone_at:string|null}[]>([]);
  const [gapHistoryOpen,setGapHistoryOpen]=useState(false);
  async function loadGapHistory(){try{const r=await authFetch("/api/admin/category-gap-history");const d=await r.json();if(!r.ok)throw Error(d.error);setGapHistory(d.history||[]);setGapHistoryOpen(true);}catch(e){setGapMessage(String(e));}}
  async function undoGap(id:string){if(!window.confirm("Undo this category structure change? Categories containing products cannot be removed or hidden."))return;try{const r=await authFetch("/api/admin/category-gap-history/"+id+"/rollback",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({confirm:true})});const d=await r.json();if(!r.ok)throw Error(d.error||"Rollback failed");await loadGapHistory();setTaxonomy(await loadThirdLevelCategories());setGapMessage("Category structure restored.");}catch(e){setGapMessage(String(e));}}
  const [gapMode,setGapMode]=useState("suggest");
  const [gapMinimum,setGapMinimum]=useState(10);
  const [gapSettingsReady,setGapSettingsReady]=useState(false);
  useEffect(()=>{if(!auditorPage||!isAdmin)return;void (async()=>{try{const r=await authFetch("/api/admin/category-gap-settings");if(!r.ok)return;const d=await r.json();setGapMode(d.mode);setGapMinimum(d.minimum);setGapSettingsReady(true);}catch{}})();},[auditorPage,isAdmin]);
  async function saveGapSettings(){try{const r=await authFetch("/api/admin/category-gap-settings",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:gapMode,minimum:gapMinimum})});if(!r.ok)throw Error("Could not save expansion settings");setGapMessage("Expansion settings saved.");}catch(e){setGapMessage(String(e));}}
  const [gapSelected,setGapSelected]=useState<string[]>([]);
  const [gapApplying,setGapApplying]=useState(false);
  const [gapReassign,setGapReassign]=useState(false);
  const gapKey=(g:{category:string;subcategory:string;slug:string})=>g.category+"/"+g.subcategory+"/"+g.slug;
  async function applyGaps(groups:typeof detectedGaps){
    if(!groups.length||gapApplying||!window.confirm("Approve "+groups.length+" category recommendations"+(gapReassign?" and reassign matching listings":"")+"?"))return;
    setGapApplying(true);let created=0,moved=0,failed=0;const errors:string[]=[];
    const claimed=new Set<number>();
    try{
      for(const g of groups){
        try{
          const r=await authFetch("/api/admin/listings/category-gaps",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({category:g.category,subcategory:g.subcategory,subcategoryName:g.subcategory,thirdName:g.name,confirm:true})});
          const d=await r.json();if(!r.ok)throw Error(d.error||"Category creation failed");
          created++;
          if(gapReassign){
            for(const id of g.ids){
              if(claimed.has(id))continue;
              const row=reviews.find(x=>x.id===id&&!x.approved&&!x.rejected);
              if(!row)continue;
              claimed.add(id);
              try{await approveReview({...row,suggestedCategory:g.category,suggestedSubcategory:g.subcategory,suggestedThird:d.thirdSlug,thirdVisible:true},true);moved++;}catch(e){failed++;errors.push("Listing "+id+": "+String(e));}
            }
          }
          setDetectedGaps(old=>old.filter(x=>gapKey(x)!==gapKey(g)));
          setGapSelected(old=>old.filter(x=>x!==gapKey(g)));
        }catch(e){failed++;errors.push(g.name+": "+String(e));}
      }
      setTaxonomy(await loadThirdLevelCategories());
    }catch(e){errors.push(String(e));failed++;}
    finally{setGapApplying(false);setGapMessage(created+" categories activated; "+moved+" listings reassigned; "+failed+" failures. "+errors.slice(0,5).join("; "));}
  }
  async function approveGap(g:typeof detectedGaps[number]){await applyGaps([g]);}
  const [gapCategory,setGapCategory]=useState("");
  const [gapSub,setGapSub]=useState("");
  const [gapThird,setGapThird]=useState("");
  const [gapMessage,setGapMessage]=useState("");
  async function createGap(){
    const slug=gapSub.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
    if(!gapCategory||!slug||!window.confirm("Create or activate these categories?"))return;
    try{const r=await authFetch("/api/admin/listings/category-gaps",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({category:gapCategory,subcategory:slug,subcategoryName:gapSub,thirdName:gapThird,confirm:true})});const d=await r.json();if(!r.ok)throw Error(d.error||"Category creation failed");setTaxonomy(await loadThirdLevelCategories());setGapMessage("Category activated. Rescan listings to use the updated taxonomy.");}catch(e){setGapMessage(e instanceof Error?e.message:String(e));}
  }
  const [auditAI,setAuditAI]=useState(false);
  const [auditAIAvailable,setAuditAIAvailable]=useState(false);
  const [autoImport,setAutoImport]=useState(false);
  const [scheduleDays,setScheduleDays]=useState(0);
  const [automationMessage,setAutomationMessage]=useState("");
  const [automationReady,setAutomationReady]=useState(false);
  const [automaticNotice,setAutomaticNotice]=useState("");
  useEffect(()=>{if(!auditorPage||!isAdmin)return;let active=true;const refresh=async()=>{try{const r=await authFetch("/api/admin/listings/category-audits");if(!r.ok)return;const d=await r.json();const jobs=(d.jobs||[]).filter((j:any)=>j.trigger_type==="import"||j.trigger_type==="scheduled");if(active)setAutomaticNotice(jobs.length?`Latest automatic audit: ${jobs[0].trigger_type} · ${jobs[0].status} · ${jobs[0].processed}/${jobs[0].total}`:"No automatic audits yet.");}catch{}};void refresh();const timer=setInterval(()=>void refresh(),30000);return()=>{active=false;clearInterval(timer);};},[auditorPage,isAdmin]);
  useEffect(()=>{if(!auditorPage||!isAdmin)return;let active=true;void (async()=>{try{const r=await authFetch("/api/admin/category-audit-settings");if(!r.ok)throw Error("Could not load automation settings");const d=await r.json();if(active){setAutoImport(d.auto_import===true);setScheduleDays(Number(d.schedule_days)||0);setAuditAIAvailable(d.aiAvailable===true);setAutomationReady(true);}}catch(e){if(active)setAutomationMessage(e instanceof Error?e.message:String(e));}})();return()=>{active=false;};},[auditorPage,isAdmin]);
  async function saveAuditAutomation(){try{const r=await authFetch("/api/admin/category-audit-settings",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({autoImport,scheduleDays})});if(!r.ok)throw Error("Could not save automation settings");setAutomationMessage("Automation settings saved.");}catch(e){setAutomationMessage(e instanceof Error?e.message:String(e));}}
  const [auditCategory,setAuditCategory]=useState("");
  const [auditSource,setAuditSource]=useState("");
  const [auditLimit,setAuditLimit]=useState("all");
  const [auditPage,setAuditPage]=useState(0);
  async function openAuditHistory(){
    setAuditHistoryOpen(true);setReviewError("");
    try{
      const response=await authFetch("/api/admin/listings/category-audits");
      if(!response.ok)throw Error("Could not load scan history");
      const data=await response.json();setAuditHistory(data.jobs||[]);
    }catch(e){setReviewError(e instanceof Error?e.message:String(e));}
  }
  function reopenAudit(id:string){
    setAuditPage(0);setReviews([]);setAuditSelected([]);setEnableThirdIds([]);setAuditStatus("");setReviewError("");
    setAuditJob(id);localStorage.setItem("bazunk-category-audit",id);setAuditHistoryOpen(false);setReviewOpen(true);
  }
  function exportAudit(){
    const quote=(value:unknown)=>{let v=String(value??"");if(/^[=+@\t\r\n-]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"';};
    const rows=[["Listing ID","Title","Current category","Current subcategory","Current third level","Suggested category","Suggested subcategory","Suggested third level","Confidence","Approved","Source","Supplier category","Evidence"],...reviews.map(x=>[x.id,x.title,x.category,x.subcategory,x.currentThird,x.suggestedCategory,x.suggestedSubcategory,x.suggestedThird,x.confidence,x.approved,x.source,x.sourceCategory,x.evidence?.join("; ")])];
    const url=URL.createObjectURL(new Blob([rows.map(row=>row.map(quote).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
    const link=document.createElement("a");link.href=url;link.download="bazunk-category-audit.csv";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  useEffect(()=>{
    if(!auditJob||!isAdmin)return;
    let active=true;
    async function poll(){
      try{
        const response=await authFetch(`/api/admin/listings/category-audits/${auditJob}`);
        if(!response.ok)throw Error("Could not load saved scan");
        const job=await response.json();
        if(!active)return;
        setAuditStatus(job.status);
        setAuditProgress(`${job.status}: ${job.processed} / ${job.total}`);
        if(job.status==="completed"){
          setReviews(job.results||[]);
          setTaxonomy(await loadThirdLevelCategories());
        }
        if(job.error)setReviewError(job.error);
      }catch(e){if(active)setReviewError(e instanceof Error?e.message:String(e));}
    }
    void poll();
    const timer=setInterval(()=>{if(!["completed","cancelled","failed","paused"].includes(auditStatus))void poll();},3000);
    return ()=>{active=false;clearInterval(timer);};
  },[auditJob,auditStatus,isAdmin]);
  async function auditAction(action:string){
    try{
      const response=await authFetch(`/api/admin/listings/category-audits/${auditJob}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({action})});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||"Could not update scan");
      setAuditStatus(data.status);
    }catch(e){setReviewError(e instanceof Error?e.message:String(e));}
  }
  const [auditSelected,setAuditSelected]=useState<number[]>([]);
  const [auditProgress,setAuditProgress]=useState("");
  const [auditApplying,setAuditApplying]=useState(false);
  const [auditFilter,setAuditFilter]=useState("changes");
  const changed=(x:Review)=>x.category!==x.suggestedCategory||(x.subcategory||"")!==(x.suggestedSubcategory||"")||(x.currentThird||"")!==(x.suggestedThird||"");
  async function checkCategories(all=false){
    let ids=selectedIds.length?selectedIds.map(Number):listings.map(x=>x.id);
    if(!all&&!ids.length)return;
    setAuditPage(0);setAuditJob("");setAuditStatus("");setAuditSelected([]);setAuditProgress("");setAuditFilter("changes");
    setReviewOpen(true);setReviewLoading(true);setReviewError("");setReviews([]);setEnableThirdIds([]);
    try{
      if(all){
        const collected=new Set<number>();
        for(let offset=0;;offset+=50){
          const params=new URLSearchParams({limit:"50",offset:String(offset)});
          if(search)params.set("search",search);
          if(statusFilter!=="all")params.set("status",statusFilter);
          if(filter==="imported")params.set("imported","1");
          if(filter==="user")params.set("imported","0");
          const response=await authFetch(`/api/admin/listings?${params}`);
          if(!response.ok)throw Error("Could not enumerate listings");
          const page=await response.json();
          const rows=page.listings||[];
          rows.forEach((x:Listing)=>{if(auditorPage&&auditCategory&&x.category!==auditCategory)return;if(auditorPage&&auditSource&&!String(parseSpecs(x.specifications)?.source||"manual").toLowerCase().replace(/[^a-z]/g,"").startsWith(auditSource))return;if(!auditorPage||auditLimit==="all"||collected.size<Number(auditLimit))collected.add(Number(x.id));});
          if(auditorPage&&auditLimit!=="all"&&collected.size>=Number(auditLimit))break;
          setAuditProgress(`Found ${collected.size} listings…`);
          if(rows.length<50||offset+rows.length>=Number(page.total))break;
        }
        ids=[...collected];
      }
      setTaxonomy(await loadThirdLevelCategories());
      if(!ids.length){setAuditProgress("No matching listings");return;}
      const response=await authFetch("/api/admin/listings/category-audits",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ids,useAI:auditAI&&auditAIAvailable})});
      const job=await response.json();
      if(!response.ok)throw Error(job.error||"Could not create scan");
      setAuditJob(job.id);localStorage.setItem("bazunk-category-audit",job.id);
      setAuditProgress("Scan queued on server");
      return;
    }catch(e){setReviewError(e instanceof Error?e.message:String(e));}
    finally{setReviewLoading(false)}
  }
  const patchReview=(id:number,change:Partial<Review>)=>setReviews(prev=>prev.map(x=>x.id===id?{...x,...change}:x));
  async function approveReview(x:Review,bulk=false){
    setReviewBusy(x.id);if(!bulk)setReviewError("");
    try{
      const enableThird=enableThirdIds.includes(x.id);
      const r=await authFetch(`/api/admin/listings/${x.id}/category-review`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({category:x.suggestedCategory,subcategory:x.suggestedSubcategory,thirdSlug:x.suggestedThird,enableThird,auditId:auditJob||undefined,expected:{category:x.category,subcategory:x.subcategory,thirdSlug:x.currentThird}})});
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw Error(d.error||"Failed to move listing");
      setReviews(prev=>prev.map(v=>v.id===x.id?{...v,approved:true,approvedAt:new Date().toISOString(),category:x.suggestedCategory,subcategory:x.suggestedSubcategory,currentThird:x.suggestedThird}:v));
      setListings(prev => prev.map(listing => listing.id === x.id ? {
        ...listing,
        category: x.suggestedCategory,
        subcategory: x.suggestedSubcategory,
        subsubcategory: x.suggestedThird || null,
        specifications: JSON.stringify({...parseSpecs(listing.specifications), admin_third_level_slug: x.suggestedThird}),
      } : listing));
      if(enableThird)setTaxonomy(prev=>prev.map(t=>t.category===x.suggestedCategory&&t.subcategory===x.suggestedSubcategory&&t.slug===x.suggestedThird?{...t,visible:true}:t));
    }catch(e){if(bulk)throw e;setReviewError(e instanceof Error?e.message:String(e));}finally{setReviewBusy(null);}
  }
  async function rollbackAudit(){
    if(!auditJob||!window.confirm("Undo category corrections from this scan? Listings changed afterwards will be skipped."))return;
    setAuditApplying(true);setReviewError("");
    try{
      const response=await authFetch(`/api/admin/listings/category-audits/${auditJob}/rollback`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({confirm:true})});
      const data=await response.json();if(!response.ok)throw Error(data.error||"Rollback failed");
      const fresh=await authFetch(`/api/admin/listings/category-audits/${auditJob}`);
      if(fresh.ok){const job=await fresh.json();setReviews(job.results||[]);}
      setAuditSelected([]);setAuditProgress(`Restored ${data.restored.length} listings; skipped ${data.skipped.length} newer or unverified changes.`);
      await load(true);
    }catch(e){setReviewError(e instanceof Error?e.message:String(e));}finally{setAuditApplying(false);}
  }
  async function rejectAudit(){
    if(!auditJob||!auditSelected.length)return;
    setAuditApplying(true);setReviewError("");
    try{
      const response=await authFetch(`/api/admin/listings/category-audits/${auditJob}/reject`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ids:auditSelected})});
      const data=await response.json();if(!response.ok)throw Error(data.error||"Could not reject suggestions");
      setReviews(prev=>prev.map(x=>auditSelected.includes(x.id)&&!x.approved?{...x,rejected:true}:x));setAuditSelected([]);
    }catch(e){setReviewError(e instanceof Error?e.message:String(e));}finally{setAuditApplying(false);}
  }
  async function applyAudit(){
    const rows=reviews.filter(x=>auditSelected.includes(x.id)&&!x.approved&&!x.rejected);
    if(!rows.length)return;
    setAuditApplying(true);setReviewError("");
    const failures:string[]=[];
    try{
      for(let i=0;i<rows.length;i++){
        const x=rows[i];
        setAuditProgress(`Applying ${i+1} / ${rows.length}`);
        try{await approveReview(x,true);setAuditSelected(prev=>prev.filter(id=>id!==x.id));}
        catch(e){failures.push(`#${x.id}: ${e instanceof Error?e.message:String(e)}`);}
      }
      setAuditProgress(`Applied ${rows.length-failures.length} / ${rows.length}`);
      if(failures.length)setReviewError(failures.join("; "));
    }finally{setAuditApplying(false);}
  }
  const [categoryEditing, setCategoryEditing] = useState<number | "bulk" | null>(null);
  const [categoryDraft, setCategoryDraft] = useState("electronics");
  const [subcategoryDraft, setSubcategoryDraft] = useState("audio");
  const [thirdDraft, setThirdDraft] = useState<string>();
  const [categoryTaxonomy, setCategoryTaxonomy] = useState<ThirdLevelCategory[]>([]);
  const [categoryTaxonomyLoading, setCategoryTaxonomyLoading] = useState(false);
  const [categoryTaxonomyError, setCategoryTaxonomyError] = useState("");
  const [categorySaving, setCategorySaving] = useState(false);
  const [categoryError, setCategoryError] = useState("");
  const thirdOptions = categoryTaxonomy.filter(
    item => item.category === categoryDraft && item.subcategory === subcategoryDraft,
  );
  async function loadCategoryOptions() {
    setCategoryTaxonomyLoading(true);
    setCategoryTaxonomyError("");
    try {
      setCategoryTaxonomy(await loadThirdLevelCategories());
    } catch (error) {
      setCategoryTaxonomyError(error instanceof Error ? error.message : "Could not load third-level categories.");
    } finally {
      setCategoryTaxonomyLoading(false);
    }
  }
  function beginCategoryEdit(listing?: Listing) {
    setCategoryEditing(listing?.id ?? "bulk");
    const found=categoryOptions.find(c=>c.slug===listing?.category);
    setCategoryDraft(found?.slug ?? "electronics");
    setSubcategoryDraft(found?.subcategories.some(s=>s.slug===listing?.subcategory)?listing!.subcategory!:((found??categoryOptions.find(c=>c.slug==="electronics"))?.subcategories[0]?.slug??""));
    setThirdDraft(undefined);
    setCategoryError("");
    if (!categoryTaxonomyLoading) void loadCategoryOptions();
  }
  async function saveCategories() {
    const ids=categoryEditing==="bulk"?selectedIds.map(Number):[Number(categoryEditing)];
    if (!ids.length) return;
    setCategorySaving(true);setCategoryError("");
    try {
      const res=await authFetch("/api/admin/listings/categories",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({ids,category:categoryDraft,subcategory:subcategoryDraft,thirdSlug:thirdDraft})});
      const data=await res.json().catch(()=>null);
      if (!res.ok) throw new Error(data?.error || "Could not save categories.");
      const changed = new Map<number, Pick<Listing, "category" | "subcategory" | "subsubcategory" | "specifications">>(
        data.updated.map((row: Listing) => [row.id, row]),
      );
      setListings(prev => prev.map(listing => {
        const update = changed.get(listing.id);
        return update ? {...listing, ...update} : listing;
      }));
      setCategoryEditing(null);setSelectedIds([]);
    } catch(e) {setCategoryError(e instanceof Error?e.message:"Could not save categories.");}
    finally {setCategorySaving(false);}
  }
  const categoryFieldClass = "min-h-9 max-w-full rounded-lg border px-2 text-xs font-semibold";
  const categoryFields=(<fieldset disabled={categorySaving} className="bz-listing-category-fields flex min-w-0 flex-wrap items-center gap-2">
    <legend className="sr-only">Listing category assignment</legend>
    <select aria-label="New listing category" value={categoryDraft} onChange={e=>{setCategoryDraft(e.target.value);setThirdDraft(undefined);setSubcategoryDraft(categoryOptions.find(c=>c.slug===e.target.value)?.subcategories[0]?.slug??"");}} className={categoryFieldClass}>
      {categoryOptions.map(c=><option key={c.slug} value={c.slug}>{c.name}</option>)}
    </select>
    <select aria-label="New listing subcategory" value={subcategoryDraft} onChange={e=>{setSubcategoryDraft(e.target.value);setThirdDraft(undefined);}} className={categoryFieldClass}>
      {categoryOptions.find(c=>c.slug===categoryDraft)?.subcategories.map(s=><option key={s.slug} value={s.slug}>{s.name}</option>)}
    </select>
    <select aria-label="New listing third-level category" className={categoryFieldClass}
      disabled={categoryTaxonomyLoading || Boolean(categoryTaxonomyError)}
      value={thirdDraft ?? "__keep__"} onChange={e => setThirdDraft(e.target.value === "__keep__" ? undefined : e.target.value)}>
      <option value="__keep__">{categoryTaxonomyLoading ? "Loading third-level categories…" : "Keep third level if parent stays the same"}</option>
      <option value="">No third-level category</option>
      {thirdOptions.map(item => <option key={item.slug} value={item.slug}>{item.name}{item.visible ? "" : " (hidden)"}</option>)}
    </select>
    {categoryTaxonomyError && <span role="status">{categoryTaxonomyError} <button type="button" onClick={() => void loadCategoryOptions()}>Retry</button></span>}
    <button type="button" disabled={categorySaving} onClick={()=>void saveCategories()} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-60">{categorySaving?"Saving…":"Save category"}</button>
    <button type="button" disabled={categorySaving} onClick={()=>{setCategoryEditing(null);setCategoryError("");}} className="rounded-lg border border-slate-400 px-3 py-2 text-xs font-bold">Cancel</button>
  </fieldset>);
  const LIMIT = 50;

  useEffect(() => { if (!isAdmin) setLocation("/admin"); }, [isAdmin]);
  useEffect(() => { setOffset(0); setSelectedIds([]); }, [search, filter, statusFilter, sort]);
  useEffect(() => { load(); }, [search, filter, statusFilter, offset, sort]);

  async function load(keepSelection = false) {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: String(LIMIT), offset: String(offset), sort });
      if (search) params.set("search", search);
      if (statusFilter!=="all") params.set("status",statusFilter);
      if (filter === "imported") params.set("imported", "1");
      if (filter === "user") params.set("imported", "0");
      const res = await authFetch(`/api/admin/listings?${params}`);
      if (res.ok) {
        const d = await res.json();
        setListings(d.listings ?? []);
        if (!keepSelection) setSelectedIds([]);
        setTotal(d.total ?? 0);
      }
    } finally {
      setLoading(false);
    }
  }

  const pages = Math.ceil(total / LIMIT);
  const page = Math.floor(offset / LIMIT);

  async function saveImage(listing: Listing, value = imageDraft) {
    setImageError(""); setImageSaving(listing.id);
    try {
      const res = await authFetch(`/api/admin/listings/${listing.id}/image`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: value.trim() }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "Could not update image.");
      setListings(prev => prev.map(l => l.id === listing.id ? { ...l, image: data.image ?? null } : l));
      setImageEditing(null); setImageDraft("");
    } catch (e) { setImageError(e instanceof Error ? e.message : "Could not update image."); }
    finally { setImageSaving(null); }
  }

  const visibleReviews=reviews.filter(x=>auditFilter==="all"||(auditFilter==="rejected"?x.rejected:auditFilter==="low"?x.confidence==="low":auditFilter==="approved"?x.approved:auditFilter==="unchanged"?!x.approved&&!x.rejected&&!changed(x):!x.approved&&!x.rejected&&changed(x)));
  const reviewPageCount=Math.max(1,Math.ceil(visibleReviews.length/50));
  const currentReviewPage=Math.min(auditPage,reviewPageCount-1);
  return (
    <AdminLayout>
      {loading && <MarketplaceLoader area="admin" label="Loading admin listings…" />}
      <div className="admin-listings-page wp-management-page wp-listings-page">
      {auditorPage?<><AdminManagementHeader title="Bulk Category Auditor" description="Scan marketplace listings, review category suggestions and apply corrections safely." actions={<button className="wp-action wp-action-secondary" onClick={()=>setLocation("/admin/listings")}>Back to listings</button>}/><div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{[["Scanned",reviews.length],["Suggested changes",reviews.filter(x=>!x.approved&&!x.rejected&&changed(x)).length],["Approved",reviews.filter(x=>x.approved).length],["Rejected",reviews.filter(x=>x.rejected).length]].map(([label,count])=><div key={label} className="rounded-xl border border-slate-300 bg-white p-4 text-slate-900"><p className="text-sm text-slate-600">{label}</p><strong className="text-2xl">{count}</strong></div>)}</div><section className="mb-4 rounded-xl border border-slate-300 bg-white p-5 text-slate-900"><h2 className="mb-3 text-lg font-bold">Configure catalogue scan</h2><div className="grid gap-3 md:grid-cols-3"><label>Category<select className="block w-full rounded border p-2" value={auditCategory} onChange={e=>setAuditCategory(e.target.value)}><option value="">All categories</option>{categoryOptions.map(c=><option key={c.slug} value={c.slug}>{c.name}</option>)}</select></label><label>Import source<select className="block w-full rounded border p-2" value={auditSource} onChange={e=>setAuditSource(e.target.value)}>{["","aliexpress","amazon","ebay","shopify","manual"].map(v=><option key={v} value={v}>{v||"All sources"}</option>)}</select></label><label>Scan size<select className="block w-full rounded border p-2" value={auditLimit} onChange={e=>setAuditLimit(e.target.value)}>{["50","100","500","1000","all"].map(v=><option key={v} value={v}>{v}</option>)}</select></label><label>Listing status<select className="block w-full rounded border p-2" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>{["all","active","pending","draft","suspended","inactive","sold"].map(v=><option key={v}>{v}</option>)}</select></label><label className="md:col-span-2">Search<input className="block w-full rounded border p-2" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Title, ID or seller email"/></label></div><label className="mt-4 flex gap-2 items-center"><input type="checkbox" checked={auditAI} disabled={!auditAIAvailable} onChange={e=>setAuditAI(e.target.checked)}/> Optional AI assistance for uncertain titles {!auditAIAvailable?"(API key unavailable)":""}</label><div className="mt-4 flex flex-wrap gap-2"><button disabled={reviewLoading||auditApplying||["queued","running"].includes(auditStatus)} onClick={()=>void checkCategories(true)} className="rounded bg-blue-700 px-4 py-2 font-bold text-white">Start bulk scan</button><button disabled={!auditJob} onClick={()=>setReviewOpen(true)} className="rounded border px-4 py-2">Open current audit</button><button onClick={()=>void openAuditHistory()} className="rounded border px-4 py-2">Scan history</button><button disabled={!reviews.length} onClick={exportAudit} className="rounded border px-4 py-2">Export CSV</button></div><p className="mt-3" role="status">{auditProgress||"Ready to scan. No categories change until approved."}</p>{reviewError&&<p role="alert" className="text-red-700">{reviewError}</p>}</section><section className="mb-4 rounded-xl border border-slate-300 bg-white p-5 text-slate-900"><h2 className="mb-3 text-lg font-bold">Category gap detection</h2><button className="mb-3 rounded border px-3 py-2" onClick={()=>void loadGapHistory()}>Category structure history / rollback</button>{gapHistoryOpen&&<div className="mb-4 space-y-2 rounded border p-3"><button onClick={()=>setGapHistoryOpen(false)}>Close history</button>{gapHistory.length===0&&<p>No category changes recorded.</p>}{gapHistory.map(h=><div key={h.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2"><div><strong>{[h.category,h.subcategory,h.slug].filter(Boolean).join(" → ")}</strong><p className="text-sm">{new Date(h.created_at).toLocaleString()} {h.undone_at?" · Restored":""}</p></div><button disabled={!!h.undone_at} className="rounded border px-3 py-2" onClick={()=>void undoGap(h.id)}>Undo structure change</button></div>)}</div>}<div className="mb-4 flex flex-wrap items-center gap-3"><label>Expansion mode <select className="rounded border p-2" disabled={!gapSettingsReady} value={gapMode} onChange={e=>setGapMode(e.target.value)}><option value="suggest">Suggest only</option><option value="activate">Activate existing hidden categories</option><option value="expand">Create and activate missing categories</option></select></label><label>Minimum high-confidence products <input className="w-24 rounded border p-2" type="number" min={3} max={1000} value={gapMinimum} onChange={e=>setGapMinimum(Number(e.target.value))}/></label><button disabled={!gapSettingsReady} className="rounded bg-blue-700 px-3 py-2 text-white" onClick={()=>void saveGapSettings()}>Save expansion settings</button></div><button className="mb-3 rounded bg-blue-700 px-4 py-2 text-white" disabled={!auditJob||auditStatus!=="completed"} onClick={()=>void detectGaps()}>Detect gaps in completed audit</button><div className="mb-3 flex flex-wrap items-center gap-3"><label><input type="checkbox" checked={gapReassign} disabled={gapApplying} onChange={e=>setGapReassign(e.target.checked)}/> Reassign matching listings after activation</label><button disabled={gapApplying||!detectedGaps.length} onClick={()=>setGapSelected(detectedGaps.map(gapKey))}>Select all</button><button disabled={gapApplying||!gapSelected.length} className="rounded bg-blue-700 px-3 py-2 text-white" onClick={()=>void applyGaps(detectedGaps.filter(g=>gapSelected.includes(gapKey(g))))}>Approve selected ({gapSelected.length})</button></div><div className="mb-4 space-y-2">{detectedGaps.map(g=><div key={g.category+"/"+g.subcategory+"/"+g.slug} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3"><div><label><input type="checkbox" disabled={gapApplying} checked={gapSelected.includes(gapKey(g))} onChange={e=>setGapSelected(old=>e.target.checked?[...old,gapKey(g)]:old.filter(k=>k!==gapKey(g)))}/> <strong>{g.name}</strong></label><p className="text-sm">{g.category} → {g.subcategory} · {g.count} matching listings · {g.action}</p></div><button className="rounded bg-blue-700 px-3 py-2 text-white" disabled={gapApplying} onClick={()=>void approveGap(g)}>Approve and activate</button></div>)}</div><h2 className="mb-3 text-lg font-bold">Manual category creation</h2><div className="grid gap-2 sm:grid-cols-3"><input className="rounded border p-2" placeholder="Parent category slug" value={gapCategory} onChange={e=>setGapCategory(e.target.value)}/><input className="rounded border p-2" placeholder="Subcategory name" value={gapSub} onChange={e=>setGapSub(e.target.value)}/><input className="rounded border p-2" placeholder="Sub-subcategory name (optional)" value={gapThird} onChange={e=>setGapThird(e.target.value)}/></div><button className="my-3 rounded bg-blue-700 px-4 py-2 text-white" disabled={!gapCategory||!gapSub} onClick={()=>void createGap()}>Create and activate category</button><p role="status">{gapMessage}</p><h2 className="mb-3 mt-5 text-lg font-bold">Automatic audits</h2><label className="flex items-center gap-2"><input type="checkbox" disabled={!automationReady} checked={autoImport} onChange={e=>setAutoImport(e.target.checked)}/> Scan newly imported listings</label><label className="mt-3 block">Catalogue audit frequency<select disabled={!automationReady} className="ml-2 rounded border p-2" value={scheduleDays} onChange={e=>setScheduleDays(Number(e.target.value))}><option value={0}>Disabled</option><option value={1}>Daily</option><option value={7}>Weekly</option><option value={30}>Every 30 days</option></select></label><button disabled={!automationReady} onClick={()=>void saveAuditAutomation()} className="mt-3 rounded bg-blue-700 px-4 py-2 text-white">Save automation settings</button><p role="status">{automationMessage}</p><p role="status" className="mt-2 text-sm">{automaticNotice}</p><p className="mt-2 text-sm text-slate-600">Automatic audits only suggest corrections; approval remains manual.</p></section></>:<><AdminManagementHeader title="Listings" description="Manage marketplace listings, product visibility and source imports." meta={<span>{total.toLocaleString("en-GB")} listings match the current filters</span>} actions={<>
        <button type="button" onClick={()=>setLocation("/admin/imports")} className="wp-action wp-action-secondary"><ShoppingCart className="h-4 w-4"/>Import products</button>
        <button type="button" onClick={()=>void load()} disabled={loading} className="wp-action wp-action-primary"><RefreshCw className={"h-4 w-4 "+(loading?"animate-spin":"")}/>Refresh listings</button>
      </>}/>
      <AdminStatusTabs label="Listing status" value={statusFilter} onChange={x=>setStatusFilter(x)} options={[
        {value:"all",label:"All listings"},{value:"active",label:"Live"},{value:"pending",label:"Pending"},
        {value:"draft",label:"Drafts"},{value:"suspended",label:"Suspended"},{value:"inactive",label:"Inactive"},{value:"sold",label:"Sold"}
      ]}/>
      <div className="mb-4 flex flex-wrap gap-2">
        <button type="button" disabled={mediaBusy || catalogueMediaBusy || !listings.length} onClick={()=>void syncMedia(listings.filter(l=>(!selectedIds.length || selectedIds.includes(String(l.id))) && String(parseSpecs(l.specifications)?.source).toLowerCase()==="aliexpress").map(l=>l.id))} className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-bold text-white">{mediaBusy?"Syncing media…":"Sync AliExpress media (selected / page)"}</button>
        <button type="button" disabled={mediaBusy || catalogueMediaBusy} onClick={()=>void syncCatalogueMedia()} className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-bold text-white">{catalogueMediaBusy?"Refreshing catalogue…":"Sync entire AliExpress catalogue"}</button>
        {mediaMessage && <p role="status" className="text-sm text-slate-100">{mediaMessage}</p>}
        <button type="button" onClick={()=>void checkCategories()} disabled={loading || !listings.length || reviewLoading} className="rounded-lg border-2 border-cyan-300 !bg-blue-700 px-4 py-2 text-xs font-black !text-white hover:!bg-blue-600">Suggest categories ({selectedIds.length||listings.length})</button><button type="button" disabled={reviewLoading||auditApplying} onClick={()=>void checkCategories(true)} className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-bold text-white">Bulk Category Auditor — scan all matching listings</button>{auditJob&&<button type="button" onClick={()=>setReviewOpen(true)} className="rounded-lg border px-4 py-2 text-xs font-bold">Open saved audit</button>}<button type="button" onClick={()=>void openAuditHistory()} className="rounded-lg border px-4 py-2 text-xs font-bold">Scan history</button>
        <button type="button" onClick={()=>setLocation("/admin/listings/categories")} className="rounded-lg border-2 border-blue-400 !bg-blue-700 px-4 py-2 text-xs font-black !text-white hover:!bg-blue-600">Manage categories & subcategories →</button>
        {([{id:"listings",label:"All Listings"},{id:"import-export",label:"Import / Export"}] as const).map(item=><button aria-pressed={view===item.id} key={item.id} type="button" onClick={()=>setView(item.id)} className={`rounded-lg border px-3 py-2 text-xs font-bold ${view===item.id?"bg-blue-600 text-white border-blue-600":"border-slate-400 bg-white text-slate-950 dark:bg-slate-800 dark:text-white"}`}>{item.label}</button>)}
      </div>
      </>}
      {auditHistoryOpen&&<div className="fixed inset-0 z-[111] flex items-center justify-center bg-black/70 p-4"><section className="max-h-[85vh] w-full max-w-3xl overflow-auto rounded-xl bg-white p-5 text-slate-900"><div className="flex justify-between"><h2 className="text-xl font-bold">Category audit history</h2><button onClick={()=>setAuditHistoryOpen(false)}>Close</button></div>{reviewError&&<p role="alert">{reviewError}</p>}<button className="my-3 rounded border p-2" onClick={()=>void openAuditHistory()}>Refresh history</button>{auditHistory.map(job=><div key={job.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-3"><div><strong>{new Date(job.created_at).toLocaleString()}</strong><p>{job.trigger_type||"manual"} · {job.status} · {job.processed} / {job.total} listings{job.use_ai?" · AI enabled":""}</p>{job.error&&<p>{job.error}</p>}</div><button className="rounded bg-blue-700 px-3 py-2 text-white" onClick={()=>reopenAudit(job.id)}>Open scan</button></div>)}{!auditHistory.length&&<p>No saved scans found.</p>}</section></div>}
      {reviewOpen&&<div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 p-3"><section id="bazunk-listing-category-review" role="dialog" aria-modal="true" aria-label="Review listing categories" className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border-2 border-slate-500 !bg-[#14243c] !text-white shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-slate-500 p-4"><div><h2 className="text-xl font-black text-white">Review suggested categories</h2><p className="text-xs text-slate-200">Already-approved listings are marked Checked. You can still change their categories and approve again.</p></div><button className="rounded-lg border-2 border-slate-400 !bg-[#273b56] px-4 py-2 font-black !text-white" disabled={reviewLoading||auditApplying} onClick={()=>setReviewOpen(false)}>Close</button></header>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-500 p-3"><span role="status">{auditProgress}</span>{["queued","running"].includes(auditStatus)&&<button onClick={()=>void auditAction("pause")} className="rounded border p-2">Pause</button>}{["paused","failed"].includes(auditStatus)&&<button onClick={()=>void auditAction("resume")} className="rounded border p-2">Resume</button>}{["queued","running","paused"].includes(auditStatus)&&<button onClick={()=>void auditAction("cancel")} className="rounded border p-2">Cancel scan</button>}<span>{reviews.length} reviewed · {reviews.filter(x=>!x.approved&&!x.rejected&&changed(x)).length} changes</span><select aria-label="Review filter" value={auditFilter} onChange={e=>{setAuditFilter(e.target.value);setAuditPage(0);}} className="rounded bg-white p-2 text-slate-950"><option value="changes">Suggested changes</option><option value="all">All results</option><option value="low">Low confidence</option><option value="rejected">Rejected</option><option value="approved">Approved</option><option value="unchanged">Unchanged</option></select><button disabled={reviewLoading||auditApplying} onClick={()=>setAuditSelected(reviews.filter(x=>!x.approved&&!x.rejected&&changed(x)&&x.confidence==="high"&&(!x.suggestedThird||taxonomy.some(t=>t.category===x.suggestedCategory&&t.subcategory===x.suggestedSubcategory&&t.slug===x.suggestedThird&&t.visible))).map(x=>x.id))} className="rounded bg-blue-700 p-2 text-white">Select high confidence</button><button disabled={auditApplying} onClick={()=>setAuditSelected([])} className="rounded border p-2">Clear</button><button disabled={auditApplying||reviewLoading} onClick={()=>setAuditSelected(reviews.filter(x=>!x.approved&&!x.rejected&&!changed(x)).map(x=>x.id))} className="rounded border p-2">Select unchanged</button><button disabled={!reviews.length||auditApplying} onClick={exportAudit} className="rounded border p-2">Export CSV</button><button disabled={reviewLoading||auditApplying||!auditSelected.length} onClick={()=>void applyAudit()} className="rounded bg-orange-600 p-2 font-bold text-white">Apply selected ({auditSelected.length})</button><button disabled={auditApplying||!auditSelected.length||auditStatus!=="completed"} onClick={()=>void rejectAudit()} className="rounded border border-red-400 p-2 text-white">Reject selected</button><button disabled={auditApplying||auditStatus!=="completed"} onClick={()=>void rollbackAudit()} className="rounded border border-orange-400 p-2 text-white">Undo batch</button></div>
        {reviewError&&<p role="alert" className="m-3 rounded-lg border border-red-400 !bg-red-900 p-3 font-bold text-white">{reviewError}</p>}
        <div className="flex-1 space-y-3 overflow-y-auto p-4">{reviewLoading?<p className="text-white">Checking categories…</p>:visibleReviews.slice(currentReviewPage*50,currentReviewPage*50+50).map(x=>{const choices=categoryOptions.find(c=>c.slug===x.suggestedCategory)?.subcategories||[];const thirdOptions=taxonomy.filter(t=>t.category===x.suggestedCategory&&t.subcategory===x.suggestedSubcategory);const chosen=thirdOptions.find(t=>t.slug===x.suggestedThird);return <div key={x.id} className="rounded-xl border border-slate-500 !bg-[#213651] p-4 text-white"><label className="mb-2 flex items-center gap-2"><input type="checkbox" disabled={auditApplying||x.approved||x.rejected} checked={auditSelected.includes(x.id)} onChange={e=>setAuditSelected(prev=>e.target.checked?[...prev,x.id]:prev.filter(id=>id!==x.id))}/> {x.rejected?"Rejected": "Select correction"} · {x.confidence} confidence</label>
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2"><div className="max-w-2xl"><strong className="text-sm text-white">{x.title}</strong>{x.evidence?.length?<p className="mt-1 text-xs text-sky-200">Evidence: {x.evidence.join(" · ")}</p>:null}{x.source&&<p className="mt-1 text-xs text-slate-200">Source: {x.source}{x.sourceCategory?" · "+x.sourceCategory:""}</p>}<p className="mt-1 text-xs text-slate-200">Current: {categoryOptions.find(c=>c.slug===x.category)?.name||x.category} / {categoryOptions.find(c=>c.slug===x.category)?.subcategories.find(sc=>sc.slug===x.subcategory)?.name||x.subcategory||"none"} / {x.currentThird||"none"}</p></div><span className="rounded border border-sky-300 !bg-[#194b83] px-2 py-1 text-xs font-black !text-white">{x.approved?"✓ Checked · Already approved":"Suggestion confidence: "+x.confidence}</span></div>
          <div className="grid gap-2 md:grid-cols-3">{[1].map(()=> <Fragment key="fields"><label className="text-xs font-bold text-white">Main category<select className="mt-1 w-full rounded border-2 border-slate-400 !bg-white p-2 !text-slate-950" value={x.suggestedCategory} onChange={e=>{const cat=categoryOptions.find(c=>c.slug===e.target.value);patchReview(x.id,{suggestedCategory:e.target.value,suggestedSubcategory:cat?.subcategories[0]?.slug||"",suggestedThird:""});}}>{categoryOptions.map(c=><option key={c.slug} value={c.slug}>{c.name}</option>)}</select></label><label className="text-xs font-bold text-white">Subcategory<select className="mt-1 w-full rounded border-2 border-slate-400 !bg-white p-2 !text-slate-950" value={x.suggestedSubcategory} onChange={e=>patchReview(x.id,{suggestedSubcategory:e.target.value,suggestedThird:""})}>{choices.map(c=><option key={c.slug} value={c.slug}>{c.name}</option>)}</select></label><label className="text-xs font-bold text-white">Third-level category<select className="mt-1 w-full rounded border-2 border-slate-400 !bg-white p-2 !text-slate-950" value={x.suggestedThird} onChange={e=>patchReview(x.id,{suggestedThird:e.target.value})}><option value="">None / review later</option>{thirdOptions.map(t=><option key={t.slug} value={t.slug}>{t.name}{t.visible?"":" (hidden)"}</option>)}</select></label></Fragment>)}</div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">{chosen&&!chosen.visible?<label className="flex items-center gap-2 text-xs font-bold text-white"><input type="checkbox" checked={enableThirdIds.includes(x.id)} onChange={e=>setEnableThirdIds(prev=>e.target.checked?[...prev,x.id]:prev.filter(id=>id!==x.id))}/> Enable this hidden third-level category on the site</label>:<span className="text-xs text-slate-200">{chosen?"Third-level already enabled":"No third-level selected"}</span>}<button disabled={auditApplying||reviewBusy!==null} onClick={()=>void approveReview(x)} className="rounded-lg border-2 border-blue-200 !bg-[#114ab1] px-4 py-2 text-sm font-black !text-white hover:!bg-[#1d63c7]">{reviewBusy===x.id?"Saving…":x.approved?"Save Changes / Reapprove":"Approve & Mark Checked"}</button></div>
        </div>})}{!reviewLoading&&!reviewError&&!visibleReviews.length&&<p className="text-white">No matching review results.</p>}</div><footer className="flex items-center justify-between border-t p-3"><button disabled={currentReviewPage===0} onClick={()=>setAuditPage(currentReviewPage-1)}>Previous</button><span>Page {currentReviewPage+1} of {reviewPageCount} · {visibleReviews.length} results</span><button disabled={currentReviewPage+1>=reviewPageCount} onClick={()=>setAuditPage(currentReviewPage+1)}>Next</button></footer></section></div>}
      {auditorPage?null:view!=="listings" ? <AdminListingCatalogueTools section={view}/> : <>
      {actionError&&<p role="alert" className="my-2 rounded-lg border border-red-500 p-3 font-bold text-red-500">{actionError}</p>}
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search title, ID, email…"
            className="w-full pl-9 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#4A5CE8]/30 focus:border-[#4A5CE8]"
          />
        </div>
        <div className="flex gap-1 bg-gray-100 p-1 rounded-xl">
          <label className="inline-flex items-center gap-2 text-sm font-bold">Sort by <select aria-label="Sort by" value={sort} onChange={e=>setSort(e.target.value)} className="rounded-lg border border-slate-400 !bg-white px-3 py-2 !text-slate-950"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="az">Title A–Z</option><option value="za">Title Z–A</option><option value="stock">Stock quantity</option><option value="updated">Last updated</option><option value="status">Status</option></select></label>
          {(["all", "imported", "user"] as const).map(f => (
            <button key={f} onClick={() => setFilter(f)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors capitalize ${
                filter === f ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"
              }`}>
              {f === "imported" ? "Demo / Imported" : f === "user" ? "User Listed" : "All"}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <span className="text-xs font-semibold text-slate-600 dark:text-slate-200">Select or export current page (up to {LIMIT} listings)</span>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void deleteListings([...selectedIds])}
          disabled={deleteBusy || rowBusy !== null || !selectedIds.length}
          className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3 py-2 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-50">
          <Trash2 className="h-4 w-4" /> {deleteBusy ? "Deleting…" : selectedIds.length ? `Delete selected (${selectedIds.length})` : "Delete selected"}
        </button>
        {deleteMessage && <p role="status" className="whitespace-pre-line text-sm">{deleteMessage}</p>}
      </div>
      <div className="mb-3"><AdminBulkSelection selected={selectedIds}
        rows={listings.map(l=>({id:String(l.id),cells:[l.public_id??"",l.title,l.status,l.category,l.price,l.currency,l.seller_email]}))}
        columns={["Public ID","Title","Status","Category","Price","Currency","Seller"]} filename="bazunk-admin-selected-listings" onClear={()=>setSelectedIds([])}/></div>
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border-2 border-orange-400 bg-orange-50 p-3 text-slate-900"><button type="button" onClick={()=>void openBulkPromotions()} disabled={!listings.length} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-black text-white disabled:opacity-40">📣 Bulk Promote Listings</button><span className="text-xs font-semibold">{selectedIds.length ? `${selectedIds.length} selected` : `No selection — promotes all ${listings.length} loaded listings on this page`}</span></div>
      {bulkPromoOpen&&<div className="mb-4 rounded-xl border-2 border-orange-400 bg-white p-4 text-gray-900">
        <div className="mb-3 flex items-center justify-between"><h3 className="font-bold">Bulk listing promotions · {selectedIds.length} selected</h3><button type="button" onClick={()=>setBulkPromoOpen(false)} disabled={bulkPromoBusy} className="text-sm font-bold text-blue-700">Close</button></div>
        <p className="mb-3 text-sm">Admin-sponsored promotions: no seller credits charged. Only selected listings on the current page are affected. Promotions do not publish inactive listings.</p>
        <div className="mb-3 flex items-center gap-3"><button type="button" onClick={()=>setBulkPromoSelected(Object.fromEntries(bulkPromoOptions.map(o=>[o.type,o.daysValid])))} disabled={bulkPromoBusy} className="rounded-lg border border-blue-600 px-3 py-2 text-xs font-bold text-blue-700">Select all promotions</button><button type="button" onClick={()=>setBulkPromoSelected({})} disabled={bulkPromoBusy} className="rounded-lg border border-gray-400 px-3 py-2 text-xs font-bold text-gray-700">Clear promotions</button></div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {bulkPromoOptions.map(option=><div key={option.type} className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-gray-900">
            <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" disabled={bulkPromoBusy} checked={bulkPromoSelected[option.type]!==undefined} onChange={e=>setBulkPromoSelected(prev=>{const next={...prev};if(e.target.checked)next[option.type]=option.daysValid;else delete next[option.type];return next;})}/>{option.label}</label>
            {bulkPromoSelected[option.type]!==undefined&&<label className="mt-2 block text-xs font-semibold">Duration (days)<input aria-label={`${option.label} duration in days`} type="number" min="1" max="365" step="1" disabled={bulkPromoBusy} value={bulkPromoSelected[option.type]} onChange={e=>setBulkPromoSelected(prev=>({...prev,[option.type]:Number(e.target.value)}))} className="mt-1 block w-28 rounded-lg border border-gray-400 bg-white p-2 text-gray-900"/></label>}
          </div>)}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3"><span className="text-sm font-semibold">{Object.keys(bulkPromoSelected).length} promotion types × {selectedIds.length} listings = {Object.keys(bulkPromoSelected).length*selectedIds.length} grants</span><button type="button" disabled={bulkPromoBusy||!Object.keys(bulkPromoSelected).length} onClick={()=>void applyBulkPromotions()} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">{bulkPromoBusy?"Applying…":"Apply selected promotions"}</button></div>
        {bulkPromoMessage&&<p role="status" className="mt-3 text-sm font-semibold">{bulkPromoMessage}</p>}
      </div>}
      {selectedIds.length > 0 && <div className="mb-3 flex flex-wrap gap-2">
        <button type="button" onClick={()=>beginCategoryEdit()} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white">Change category for {selectedIds.length} selected</button>
        {(["flash", "auction"] as const).map(kind => (
          <button key={kind} type="button" className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white"
            onClick={() => setConversion({ kind, listings: listings.filter(listing => selectedIds.includes(String(listing.id))) })}>
            {kind === "flash" ? "Duplicate into flash sales" : "Convert to auctions"}
          </button>
        ))}
      </div>}
      {conversion && <BulkListingConversion kind={conversion.kind} listings={conversion.listings}
        onClose={() => setConversion(null)}
        onComplete={ids => {
          setListings(current => current.map(row => ids.includes(row.id) ? { ...row, status: "inactive" } : row));
          setSelectedIds(current => current.filter(id => !ids.includes(Number(id))));
        }} />}
      {categoryEditing==="bulk"&&<div className="bz-listing-category-editor mb-3 rounded-xl border p-3"><p className="mb-2 text-xs font-bold">Change category for {selectedIds.length} selected listings</p>{categoryFields}{categoryError&&<p role="alert" className="mt-2 text-xs font-bold text-red-500">{categoryError}</p>}</div>}
      {/* Table */}
      <div className="wp-management-table-card rounded-xl border border-slate-300 bg-white shadow-sm dark:border-slate-600 dark:bg-slate-900">
        <div className="w-full overflow-x-hidden">
          <table className="w-full table-fixed text-sm">
            <thead>
              <tr className="bg-gray-50">
                <th className="w-9 px-2 py-2"><input type="checkbox" aria-label="Select all listings on current page" className="h-4 w-4"
                  checked={visibleIds.length>0&&visibleIds.every(id=>selectedIds.includes(id))}
                  onChange={e=>setSelectedIds(e.target.checked?visibleIds:[])}/></th>
                <th className="w-[19%] px-2 py-3 text-left text-xs font-bold text-slate-800 dark:text-white">ID</th>
                <th className="w-[35%] px-2 py-3 text-left text-xs font-bold text-slate-800 dark:text-white">Title</th>
                <th className="w-[19%] px-2 py-3 text-left text-xs font-bold text-slate-800 dark:text-white">Category</th>
                <th className="w-[10%] px-2 py-3 text-left text-xs font-bold text-slate-800 dark:text-white">Price</th>
                <th className="w-[17%] px-2 py-3 text-left text-xs font-bold text-slate-800 dark:text-white">Seller</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr><td colSpan={6} className="text-center py-16">
                  <Loader2 className="w-5 h-5 animate-spin mx-auto text-gray-300" />
                </td></tr>
              )}
              {!loading && listings.length === 0 && (
                <tr><td colSpan={6} className="py-16 text-center">
                  <Package className="w-10 h-10 text-gray-200 mx-auto mb-3" />
                  <p className="text-sm text-gray-400 font-medium">No listings found</p>
                </td></tr>
              )}
              {!loading && listings.map(l => {
                const isImported = l.public_id?.startsWith("BZK-DEMO-") ?? false;
                const specs = parseSpecs(l.specifications);
                const aliExpressUrl = aliExpressSourceUrl(specs, l.public_id);
                const ebayItemId = specs.item_id ?? specs.own_ebay_item_id;
                const ebayUrl = specs.ebay_url ?? (ebayItemId ? `https://www.ebay.co.uk/itm/${ebayItemId}` : undefined);
                return (
                  <Fragment key={l.id}>
                  <tr className="border-t border-slate-300 dark:border-slate-700">
                    <td className="px-3 py-2"><input type="checkbox" aria-label={`Select listing ${l.public_id||l.id}`} className="h-4 w-4"
                      checked={selectedIds.includes(String(l.id))}
                      onChange={e=>setSelectedIds(p=>e.target.checked?[...new Set([...p,String(l.id)])]:p.filter(x=>x!==String(l.id)))}/></td>
                    {/* ID */}
                    <td className="px-2 py-3 break-all align-top">
                      <div className="flex flex-col gap-1">
                        <span className="font-mono text-[11px] text-slate-700 dark:text-slate-200 break-all">{l.public_id ?? `#${l.id}`}</span>
                        {isImported && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-purple-100 text-purple-700 text-[10px] font-bold w-fit">
                            <ShoppingCart className="w-2.5 h-2.5" />
                            Imported
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Title */}
                    <td className="px-2 py-3 align-top">
                      <div className="flex gap-2 items-start"><div className="w-12 h-12 rounded-lg border bg-gray-50 shrink-0 overflow-hidden flex items-center justify-center">{l.image ? <img src={l.image.startsWith("/api/listing-media/") ? `https://bazunk-api-ifqs.onrender.com${l.image}` : l.image} alt="" className="w-full h-full object-contain" /> : <Package className="w-5 h-5 text-gray-300" />}</div><p className="font-medium text-slate-900 dark:text-white text-xs leading-snug break-words">{l.title}</p></div>
                      <p className="text-[10px] text-gray-400 mt-0.5 capitalize">{l.condition}</p>
                    </td>

                    {/* Category */}
                    <td className="px-2 py-3 break-words text-xs text-slate-700 dark:text-slate-200 align-top">
                      <span className="capitalize">{l.category.replace(/-/g, " ")}</span>
                      {l.subcategory && <span className="text-slate-600 dark:text-slate-200"> · {l.subcategory.replace(/-/g, " ")}</span>}
                      {(l.subsubcategory || specs.admin_third_level_slug) && <span className="text-slate-600 dark:text-slate-200"> · {(l.subsubcategory || specs.admin_third_level_slug || "").replace(/-/g, " ")}</span>}
                    </td>

                    {/* Price */}
                    <td className="px-2 py-3 font-bold text-slate-950 dark:text-white align-top">
                      £{parseFloat(l.price).toFixed(2)}
                    </td>

                    {/* Seller */}
                    <td className="px-2 py-3 min-w-0 align-top">
                      <p className="text-xs text-slate-800 dark:text-white break-all">{l.seller_email}</p>
                      {l.seller_username && <p className="text-[10px] text-slate-600 dark:text-slate-300">@{l.seller_username}</p>}
                    </td>

                  </tr>
                  <tr className="bz-admin-listing-actions border-b border-slate-700 !bg-[#101e35] text-white">
                    <td />
                    <td colSpan={5} className="px-3 pb-3 pt-2 align-top !bg-[#101e35] text-white">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <div className="mt-2 flex flex-wrap gap-2 items-center"><AdminListingPromotion listingId={l.id} title={l.title} status={l.status} /></div>
                      <div className="mt-2 flex flex-wrap items-center gap-2" aria-label="Listing status and source">
                        <span className={`rounded-full px-2 py-1 text-xs font-bold capitalize ${STATUS_STYLE[l.status] ?? "bg-gray-200 text-gray-900"}`}>{l.status}</span>
                        {ebayUrl ? <a href={ebayUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-lg border-2 border-white bg-[#075985] px-3 py-2 text-xs font-black !text-white no-underline hover:bg-[#0369a1]"><ExternalLink className="h-3 w-3"/> {ebayItemId ? `eBay ${ebayItemId}` : "View on eBay"}</a>
                          : specs.amazon_url ? <a href={specs.amazon_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-lg border-2 border-white bg-[#92400e] px-3 py-2 text-xs font-black !text-white no-underline hover:bg-[#b45309]"><ExternalLink className="h-3 w-3"/> {specs.asin ?? "View on Amazon"}</a> : null}
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2" aria-label={`Actions for ${l.title}`}>
                        <a href={`/listing/${l.public_url_token||l.public_id||l.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center rounded-lg border-2 border-white bg-[#334155] px-3 py-2 text-xs font-black !text-white hover:bg-[#475569]">View on Bazunk</a>
                        {aliExpressUrl && <button type="button" disabled={mediaBusy || catalogueMediaBusy} onClick={()=>void syncMedia([l.id])} className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white">Sync Media</button>}
                        {aliExpressUrl && <button type="button" disabled={supplierRatingBusy!==null} onClick={()=>void refreshSupplierRating(l.id)} className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white">{supplierRatingBusy===String(l.id)?"Refreshing…":"Sync Review Rating"}</button>}
                        {aliExpressUrl && reviewMessages[String(l.id)] && <span role="status" className="rounded bg-white px-2 py-1 text-xs text-gray-900">{reviewMessages[String(l.id)]}</span>}
                        <button type="button" disabled={l.status !== "active" || mediaBusy || catalogueMediaBusy} onClick={()=>setConversion({kind:"flash",listings:[l]})} title={l.status !== "active" ? "Only active listings can be duplicated" : "Create a flash sale from this product"} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-orange-700 px-3 py-2 text-xs font-bold !text-white hover:bg-orange-800 disabled:opacity-50"><Copy className="h-3.5 w-3.5"/> Duplicate to Flash Sale</button>
                        {aliExpressUrl && <a href={aliExpressUrl} target="_blank" rel="noopener noreferrer"
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border-2 border-white bg-[#334155] px-3 py-2 text-xs font-black !text-white hover:bg-[#475569]">
                          <ExternalLink className="h-3 w-3" /> View on AliExpress
                        </a>}
                        <button type="button" onClick={()=>void copyAdminListingLink(l)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#6782a8] bg-[#1b385c] px-3 py-2 text-xs font-bold text-white hover:bg-[#2e527d]"><Copy className="h-3.5 w-3.5"/>{copiedId===l.id?"Copied":"Copy public link"}</button>
                        <button type="button" onClick={()=>shareAdminListing(l)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#6782a8] bg-[#1b385c] px-3 py-2 text-xs font-bold text-white hover:bg-[#2e527d]"><Share2 className="h-3.5 w-3.5"/>Share preview</button>
                        <button type="button" onClick={()=>setSharingId(sharingId===l.id?null:l.id)} aria-expanded={sharingId===l.id} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-orange-500 bg-[#2d344b] px-3 py-2 text-xs font-bold text-white hover:bg-[#3d4f68]"><Flag className="h-3.5 w-3.5"/>Sharing &amp; trust</button>
                        <button type="button" onClick={()=>setEditingId(l.id)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border-2 border-white bg-blue-700 px-3 py-2 text-xs font-black !text-white hover:bg-blue-600 dark:bg-blue-600 dark:text-white"><Pencil className="inline h-3 w-3"/> Edit Listing</button>
                        <button type="button" disabled={rowBusy===l.id||l.status==="inactive"} onClick={()=>void hideListing(l.id)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border-2 border-white bg-amber-700 px-3 py-2 text-xs font-black !text-white hover:bg-amber-500 dark:bg-amber-600 dark:text-white disabled:cursor-not-allowed disabled:opacity-60"><EyeOff className="inline h-3 w-3"/> Hide</button>
                        <button type="button" disabled={deleteBusy||rowBusy===l.id} onClick={()=>void deleteListings([String(l.id)])} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border-2 border-white bg-red-700 px-3 py-2 text-xs font-black !text-white hover:bg-red-600 dark:bg-red-600 dark:text-white disabled:cursor-not-allowed disabled:opacity-60"><Trash2 className="inline h-3 w-3"/> Delete</button>
                      
                      </div>
                      {sharingId===l.id&&<div className="mt-3 rounded-xl border border-orange-500 bg-[#132a48] p-4 text-white"><h4 className="mb-2 text-sm font-extrabold">Sharing &amp; trust · Listing #{l.id}</h4><div className="flex flex-wrap gap-2"><button type="button" onClick={()=>void copyAdminListingLink(l)} className="rounded-lg border border-[#6b88ab] px-3 py-2 text-xs font-bold hover:bg-[#284a70]"><Link2 className="mr-1 inline h-3.5 w-3.5"/>Copy public URL</button><a href={publicListingUrl(l)} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-[#6b88ab] px-3 py-2 text-xs font-bold text-white hover:bg-[#284a70]"><ExternalLink className="mr-1 inline h-3.5 w-3.5"/>Open listing</a><a href="/admin/support" className="rounded-lg border border-orange-500 px-3 py-2 text-xs font-bold text-orange-200 hover:bg-[#284a70]"><Flag className="mr-1 inline h-3.5 w-3.5"/>Review support tickets</a></div><p className="mt-2 text-xs text-slate-200">Listing reports are submitted as support tickets. Review incoming reports in the support workspace before changing listing visibility.</p></div>}
                      {categoryEditing===l.id && <div className="bz-listing-category-editor mt-2 rounded-lg border p-2">{categoryFields}{categoryError&&<p role="alert" className="mt-2 text-xs font-bold text-red-500">{categoryError}</p>}</div>}
                      {imageEditing === l.id && <div className="mt-2 rounded-lg border border-gray-200 p-2 bg-gray-50"><input autoFocus value={imageDraft} onChange={e=>setImageDraft(e.target.value)} placeholder="https://… image URL" className="w-full rounded-md border bg-white px-2 py-1.5 text-xs text-gray-800" /><div className="mt-2 flex gap-2"><button disabled={imageSaving===l.id} onClick={()=>void saveImage(l)} className="rounded-md bg-[#4A5CE8] text-white px-2 py-1 text-[10px] font-bold disabled:opacity-50">{imageSaving===l.id?"Saving…":"Save image"}</button><button onClick={()=>{setImageEditing(null);setImageDraft("");setImageError("");}} className="rounded-md border px-2 py-1 text-[10px] font-bold">Cancel</button>{l.image&&<button disabled={imageSaving===l.id} onClick={()=>void saveImage(l,"")} className="text-[10px] text-red-600 ml-auto">Remove</button>}</div>{imageError&&<p className="text-[10px] text-red-600 mt-1">{imageError}</p>}</div>}

                      </div>
                    </td>
                  </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {pages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100">
            <span className="text-xs text-gray-400">
              Showing {offset + 1}–{Math.min(offset + LIMIT, total)} of {total.toLocaleString()}
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => setOffset(Math.max(0, offset - LIMIT))}
                disabled={offset === 0}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50"
              >← Prev</button>
              <form className="flex flex-wrap items-center gap-2" onSubmit={e=>{e.preventDefault();const target=Number(jumpPage);if(Number.isInteger(target)&&target>=1&&target<=pages){setOffset((target-1)*LIMIT);setSelectedIds([]);}}}>
                <label className="flex items-center gap-1 text-xs font-medium">Page <input aria-label="Go to page" type="number" min={1} max={pages} step={1} required value={jumpPage} onChange={e=>setJumpPage(e.target.value)} className="w-20 rounded-lg border border-slate-400 !bg-white px-2 py-1.5 !text-slate-950" /> of {pages}</label>
                <button type="submit" className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold !text-white">Go</button>
                <button type="button" disabled={offset===0} onClick={()=>{setOffset(0);setSelectedIds([]);}} className="rounded-lg border px-2 py-1.5 text-xs disabled:opacity-40">First</button>
                <button type="button" disabled={page+1>=pages} onClick={()=>{setOffset((pages-1)*LIMIT);setSelectedIds([]);}} className="rounded-lg border px-2 py-1.5 text-xs disabled:opacity-40">Last</button>
              </form>
              <button
                onClick={() => setOffset(offset + LIMIT)}
                disabled={offset + LIMIT >= total}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50"
              >Next →</button>
            </div>
          </div>
        )}
      </div>
      </>}

      {editingId!==null&&<AdminListingEditor listingId={editingId} onClose={()=>setEditingId(null)} onSaved={()=>{setEditingId(null);void load();}}/>}
      </div>
    </AdminLayout>
  );
}
