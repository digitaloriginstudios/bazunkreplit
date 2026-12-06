import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { Loader2, Package, Truck, Star, TrendingUp, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { ReviewModal } from "./ReviewModal";
import { useSession } from "@clerk/react";
import { useCurrency } from "@/context/CurrencyContext";

interface SaleRow {
  id: string; item_title: string; item_image: string | null; price: string; status: string;
  tracking_number: string | null; carrier: string | null; address: string | null;
  tracking_status?: string | null; tracking_last_event?: string | null; tracking_updated_at?: string | null;
  created_at: string; shipped_at: string | null; buyer_name: string; buyer_email: string;
  delivered_at?: string; payout_transferred_at?: string;
  seller_fee?: string; seller_fee_rate?: string; seller_type?: string; seller_net?: string; payout_status?: string; stripe_transfer_id?: string; refunded_total?: string;
  my_review_rating: number | null; buyer_review_rating: number | null;
}

const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "Pending", cls: "bg-amber-100 text-amber-700" },
  confirmed: { label: "Needs dispatching", cls: "bg-blue-100 text-blue-700" },
  preparing: { label: "Needs dispatching", cls: "bg-blue-100 text-blue-700" },
  shipped: { label: "Dispatched", cls: "bg-indigo-100 text-indigo-700" },
  out_for_delivery: { label: "Out for delivery", cls: "bg-purple-100 text-purple-700" },
  delivered: { label: "Delivered", cls: "bg-green-100 text-green-700" },
  cancelled: { label: "Cancelled", cls: "bg-red-100 text-red-700" },
};
const CARRIERS = ["Royal Mail", "Evri", "DPD", "DHL", "UPS", "Yodel", "Parcelforce", "Other"];

/** Seller dashboard → Sales: see orders, dispatch them, and review buyers. */
const API_BASE=(import.meta.env.VITE_API_URL||import.meta.env.VITE_API_BASE_URL||"https://bazunk-api.onrender.com").replace(/\/$/,"");

export function SellerSales() {
  const { formatPrice, currency } = useCurrency();
  const { user } = useAuth();
  const { session } = useSession();
  const [rows, setRows] = useState<SaleRow[] | null>(null);
  const [error, setError] = useState("");
  const [dispatching, setDispatching] = useState<SaleRow | null>(null);
  const [carrier, setCarrier] = useState(CARRIERS[0]);
  const [tracking, setTracking] = useState("");
  const [busy, setBusy] = useState(false);
  const [dError, setDError] = useState("");
  const [reviewFor, setReviewFor] = useState<SaleRow | null>(null);
  const [postageOrder,setPostageOrder]=useState<SaleRow|null>(null);
  const [from,setFrom]=useState({name:"",street1:"",city:"",zip:"",country:"GB"});
  const [to,setTo]=useState({name:"",street1:"",city:"",zip:"",country:"GB"});
  const [parcel,setParcel]=useState({length:20,width:15,height:10,weight:500});
  const [rates,setRates]=useState<any[]>([]);
  const [shipmentId,setShipmentId]=useState("");
  const [postageBusy,setPostageBusy]=useState(false);
  const [postageError,setPostageError]=useState("");

  async function postageRequest(action:string,body:any){
    if(!postageOrder) throw new Error("No order selected");
    const token=await session?.getToken();
    const r=await fetch(API_BASE+"/api/orders/"+encodeURIComponent(postageOrder.id)+"/postage/"+action,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(d.error||"Postage request failed");
    return d;
  }
  async function quotePostage(){
    setPostageBusy(true);setPostageError("");setRates([]);
    try{const d=await postageRequest("quote",{from,to,parcel});setShipmentId(d.shipmentId);setRates(d.rates||[]);}
    catch(e:any){setPostageError(e.message||"Could not get postage rates");}finally{setPostageBusy(false);}
  }
  async function buyPostage(rateId:string){
    if(!confirm("Continue to Stripe to pay for this postage label?"))return;
    setPostageBusy(true);setPostageError("");
    try{const d=await postageRequest("checkout",{shipmentId,rateId});if(!d.url)throw new Error("Checkout unavailable");window.location.assign(d.url);}
    catch(e:any){setPostageError(e.message||"Could not start postage payment");setPostageBusy(false);}
  }

  const load = useCallback(async () => {
    if (!user?.email || !session) return;
    try {
      const token = await session.getToken();
      const r = await fetch(`${API_BASE}/api/orders/seller`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) { setError("Couldn't load your sales."); return; }
      setRows(await r.json());
    } catch { setError("Couldn't reach the server."); }
  }, [user?.email, session]);
  useEffect(() => { void load(); }, [load]);

  async function dispatch() {
    if (!dispatching || !user?.email) return;
    setBusy(true); setDError("");
    try {
      const r = await fetch(`${API_BASE}/api/orders/${dispatching.id}/dispatch`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await session?.getToken()}` },
        body: JSON.stringify({ carrier, trackingNumber: tracking }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setDError(d.error ?? "Couldn't dispatch"); return; }
      setDispatching(null); setTracking("");
      await load();
    } catch { setDError("Network error — try again"); }
    finally { setBusy(false); }
  }

  const sent = (rows ?? []).filter(r => ["shipped", "out_for_delivery", "delivered"].includes(r.status));
  const gross = sent.reduce((s, r) => s + parseFloat(r.price), 0);
  const toDispatch = (rows ?? []).filter(r => ["confirmed", "preparing", "pending"].includes(r.status)).length;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 flex flex-col" style={{ minHeight: 400 }}>
      <div className="p-5 border-b border-gray-100">
        <h2 className="font-bold text-gray-900">Sales</h2>
        <p className="text-xs text-gray-400 mt-0.5">
          {rows ? `${sent.length} sent · ${formatPrice(gross)} sold${toDispatch ? ` · ${toDispatch} waiting to be dispatched` : ""}` : "Loading…"}
        </p>
      </div>

      {error && <p className="p-5 text-sm text-red-600">{error}</p>}
      {!rows && !error && <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-gray-300" /></div>}

      {rows && rows.length === 0 && (
        <div className="flex-1 flex flex-col items-center justify-center py-12 text-center px-6">
          <div className="w-16 h-16 rounded-2xl bg-gray-50 flex items-center justify-center mb-4"><TrendingUp className="w-8 h-8 text-gray-200" /></div>
          <p className="font-semibold text-gray-700 mb-1">No sales yet</p>
          <p className="text-sm text-gray-400 mb-5">List your first item to start selling</p>
          <Link href="/sell/direct" className="px-6 py-2.5 rounded-xl bg-[#F26B21] text-white font-bold text-sm hover:opacity-90">Create a Listing</Link>
        </div>
      )}

      {rows && rows.length > 0 && (
        <div className="divide-y divide-gray-50">
          {rows.map(s => {
            const releaseOn = s.delivered_at ? new Date(new Date(s.delivered_at).getTime() + 7 * 24 * 60 * 60 * 1000) : null;
            const st = STATUS[s.status] ?? STATUS.pending;
            const canDispatch = ["confirmed", "preparing", "pending"].includes(s.status);
            const canReview = ["shipped", "out_for_delivery", "delivered"].includes(s.status);
            return (
              <div key={s.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                <div className="w-14 h-14 rounded-xl bg-gray-50 border border-gray-100 flex-shrink-0 overflow-hidden">
                  {s.item_image ? <img src={s.item_image} alt="" className="w-full h-full object-contain p-1.5" /> : <Package className="w-6 h-6 text-gray-300 m-4" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-800 line-clamp-1">{s.item_title}</p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Buyer: {s.buyer_name} · {new Date(s.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                  </p>
                  <p className="text-xs text-gray-400">{s.id}{s.tracking_number ? ` · ${s.carrier ?? "Tracking"}: ${s.tracking_number}` : ""}</p>
                  {s.tracking_status && <p className="text-xs font-bold text-blue-600 mt-1">Carrier: {s.tracking_status}{s.tracking_last_event ? ` · ${s.tracking_last_event}` : ""}</p>}
                  {s.buyer_review_rating !== null && (
                    <p className="text-xs text-amber-500 mt-0.5 flex items-center gap-1"><Star className="w-3 h-3 fill-amber-400" /> Buyer rated you {s.buyer_review_rating}/5</p>
                  )}
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="font-bold text-gray-900 text-sm">{formatPrice(parseFloat(s.price))}</p>
                  <p className="text-xs text-gray-500">Selling fee: {formatPrice(Number(s.seller_fee ?? 0))}{Number(s.seller_fee)>0 ? " · protection & support included" : " · no seller commission"}</p>
                  <p className="text-xs font-bold text-emerald-600">Net sale amount: {formatPrice(Number(s.seller_net ?? (Number(s.price)-Number(s.seller_fee??0))))}</p>
                  <p className="text-xs text-gray-500">{s.status === "refunded" ? "Payment refunded — do not dispatch" : s.payout_status === "paid" ? (s.payout_transferred_at ? "Transferred " + new Date(s.payout_transferred_at).toLocaleDateString("en-GB") : "Transferred to your Stripe account") : s.payout_status === "release_failed" ? "Payout awaiting retry" : releaseOn && releaseOn.getTime() > Date.now() ? "Payout eligible from " + releaseOn.toLocaleString("en-GB") : "Awaiting payout release"}</p>
                  <span className={`inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  {canDispatch && (
                    <button onClick={() => { setPostageOrder(s); setRates([]); setPostageError(""); }} className="px-3 py-2 rounded-lg border border-indigo-300 text-indigo-700 text-xs font-bold">
                      Buy postage
                    </button>
                  )}
                  {canDispatch && (
                    <button onClick={() => { setDispatching(s); setDError(""); }} className="px-3 py-2 rounded-lg bg-[#4A5CE8] text-white text-xs font-bold flex items-center gap-1.5 hover:opacity-90">
                      <Truck className="w-3.5 h-3.5" /> Mark dispatched
                    </button>
                  )}
                  {canReview && (s.my_review_rating !== null
                    ? <span className="px-3 py-2 text-xs font-semibold text-gray-400">You rated the buyer {s.my_review_rating}/5</span>
                    : <button onClick={() => setReviewFor(s)} className="px-3 py-2 rounded-lg bg-amber-50 text-amber-700 text-xs font-bold hover:bg-amber-100">Review buyer</button>)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {dispatching && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setDispatching(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-1">
              <h3 className="font-black text-gray-900">Mark as dispatched</h3>
              <button onClick={() => setDispatching(null)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
            </div>
            <p className="text-xs text-gray-400 mb-4 line-clamp-1">{dispatching.item_title}</p>
            {dispatching.address && <p className="text-xs text-gray-500 bg-gray-50 rounded-lg p-2.5 mb-4 whitespace-pre-line">Ship to: {dispatching.address}</p>}
            <label className="block text-xs font-semibold text-gray-600 mb-1">Carrier</label>
            <select value={carrier} onChange={e => setCarrier(e.target.value)} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm mb-3 bg-white">
              {CARRIERS.map(c => <option key={c}>{c}</option>)}
            </select>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Tracking number <span className="font-normal text-gray-400">(optional)</span></label>
            <input value={tracking} onChange={e => setTracking(e.target.value)} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm mb-3" />
            {dError && <p className="text-sm text-red-600 mb-2">{dError}</p>}
            <button onClick={dispatch} disabled={busy} className="w-full py-2.5 rounded-xl bg-[#4A5CE8] text-white text-sm font-bold disabled:opacity-40 flex items-center justify-center gap-2">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Confirm dispatch
            </button>
            <p className="text-[11px] text-gray-400 text-center mt-2">The buyer gets a message straight away. Quick dispatch improves your seller profile.</p>
          </div>
        </div>
      )}

      {postageOrder && (
        <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4" onClick={() => setPostageOrder(null)}>
          <div className="bg-white rounded-2xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto" onClick={e=>e.stopPropagation()}>
            <div className="flex justify-between gap-3"><div><h3 className="text-xl font-black">Buy postage label</h3><p className="text-sm text-gray-500">Order {postageOrder.id}</p></div><button onClick={()=>setPostageOrder(null)}><X className="w-5 h-5"/></button></div>
            <p className="text-xs text-gray-500 mt-3 bg-gray-50 rounded-xl p-3">Stripe takes the postage payment first. After payment is confirmed, Bazunk automatically purchases the selected Shippo label and attaches its tracking number to this order.</p>
            <div className="grid sm:grid-cols-2 gap-4 mt-5">
              <div><h4 className="font-bold text-sm mb-2">Sender / return address</h4>
                <input placeholder="Name" className="border rounded-lg p-2 w-full mb-2" value={from.name} onChange={e=>setFrom({...from,name:e.target.value})}/>
                <input placeholder="Street" className="border rounded-lg p-2 w-full mb-2" value={from.street1} onChange={e=>setFrom({...from,street1:e.target.value})}/>
                <input placeholder="Town / city" className="border rounded-lg p-2 w-full mb-2" value={from.city} onChange={e=>setFrom({...from,city:e.target.value})}/>
                <div className="flex gap-2"><input placeholder="Postcode" className="border rounded-lg p-2 w-full" value={from.zip} onChange={e=>setFrom({...from,zip:e.target.value})}/><input aria-label="Sender country" className="border rounded-lg p-2 w-20" value={from.country} onChange={e=>setFrom({...from,country:e.target.value.toUpperCase()})}/></div>
              </div>
              <div><h4 className="font-bold text-sm mb-2">Recipient address</h4>
                <input placeholder="Name" className="border rounded-lg p-2 w-full mb-2" value={to.name} onChange={e=>setTo({...to,name:e.target.value})}/>
                <input placeholder="Street" className="border rounded-lg p-2 w-full mb-2" value={to.street1} onChange={e=>setTo({...to,street1:e.target.value})}/>
                <input placeholder="Town / city" className="border rounded-lg p-2 w-full mb-2" value={to.city} onChange={e=>setTo({...to,city:e.target.value})}/>
                <div className="flex gap-2"><input placeholder="Postcode" className="border rounded-lg p-2 w-full" value={to.zip} onChange={e=>setTo({...to,zip:e.target.value})}/><input aria-label="Recipient country" className="border rounded-lg p-2 w-20" value={to.country} onChange={e=>setTo({...to,country:e.target.value.toUpperCase()})}/></div>
              </div>
            </div>
            <h4 className="font-bold text-sm mt-5">Parcel</h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
              <label className="text-xs">Length cm<input type="number" min="1" className="border rounded-lg p-2 w-full mt-1" value={parcel.length} onChange={e=>setParcel({...parcel,length:Number(e.target.value)})}/></label>
              <label className="text-xs">Width cm<input type="number" min="1" className="border rounded-lg p-2 w-full mt-1" value={parcel.width} onChange={e=>setParcel({...parcel,width:Number(e.target.value)})}/></label>
              <label className="text-xs">Height cm<input type="number" min="1" className="border rounded-lg p-2 w-full mt-1" value={parcel.height} onChange={e=>setParcel({...parcel,height:Number(e.target.value)})}/></label>
              <label className="text-xs">Weight g<input type="number" min="1" className="border rounded-lg p-2 w-full mt-1" value={parcel.weight} onChange={e=>setParcel({...parcel,weight:Number(e.target.value)})}/></label>
            </div>
            <button disabled={postageBusy} onClick={quotePostage} className="mt-4 rounded-xl bg-indigo-600 text-white px-4 py-2 font-bold disabled:opacity-50">{postageBusy?"Checking…":"Get postage rates"}</button>
            {postageError&&<p role="alert" className="text-red-700 mt-3 text-sm">{postageError}</p>}
            <div className="space-y-2 mt-4">{rates.map(r=><div key={r.id} className="border rounded-xl p-3 flex items-center justify-between gap-3"><div><b>{r.provider} — {r.service}</b><p className="text-sm text-gray-500">{r.days ? r.days+" estimated days" : "Delivery estimate unavailable"}</p></div><button disabled={postageBusy} onClick={()=>buyPostage(r.id)} className="bg-green-600 text-white px-3 py-2 rounded-lg font-bold text-sm disabled:opacity-50">Pay £{Number(r.amount).toFixed(2)}</button></div>)}</div>
          </div>
        </div>
      )}

      {reviewFor && user?.email && (
        <ReviewModal orderId={reviewFor.id} itemTitle={reviewFor.item_title} role="seller"
          onClose={() => setReviewFor(null)}
          onDone={rating => setRows(prev => prev?.map(r => r.id === reviewFor.id ? { ...r, my_review_rating: rating } : r) ?? prev)} />
      )}
    </div>
  );
}
