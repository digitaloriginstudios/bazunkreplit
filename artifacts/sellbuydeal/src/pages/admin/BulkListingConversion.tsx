import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAdmin } from "@/context/AdminContext";

export type ConversionKind = "flash" | "auction";
type Source = { id: number; title: string; price: string; currency: string };
type Result = {
  listingId: number;
  status: "converted" | "already-converted" | "skipped";
  saleId?: string;
  kind?: ConversionKind;
  reason?: string;
};

export function BulkListingConversion({ kind, listings, onClose, onComplete }: {
  kind: ConversionKind;
  listings: Source[];
  onClose: () => void;
  onComplete: (ids: number[]) => void;
}) {
  const { authFetch } = useAdmin();
  const flash = kind === "flash";
  const label = flash ? "flash sales" : "auctions";
  const [hours, setHours] = useState("24");
  const [percentage, setPercentage] = useState(flash ? "20" : "50");
  const [increment, setIncrement] = useState("1");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const [error, setError] = useState("");

  const [preview, setPreview] = useState<Array<{listingId:number;currency?:string;reason?:string;variants:Array<{sku:string;label:string;originalPrice:string;salePrice:string;quantity:number}>}> | null>(null);
  const [selectedVariants,setSelectedVariants] = useState<Record<string,boolean>>({});
  async function loadPreview() {
    setBusy(true); setError(""); setPreview(null);
    try {
      const response = await authFetch("/api/admin/listings/convert/preview", {method:"POST",body:JSON.stringify({ids:listings.map(item=>Number(item.id)),percentage:Number(percentage)})});
      if (!(response.headers.get("content-type") || "").includes("application/json")) {
        throw Error(response.status === 404 ? "Variation service is not deployed yet. Try again after the API deployment." : `Admin API returned an unexpected response (HTTP ${response.status}). Check the API deployment and routing.`);
      }
      const payload = await response.json();
      if (!response.ok || !Array.isArray(payload.results)) throw Error(payload.error || "Preview failed");
      setPreview(payload.results);
      setSelectedVariants(Object.fromEntries(payload.results.flatMap((row: {listingId:number;variants:Array<{sku:string}>})=>row.variants.map(v=>[JSON.stringify([row.listingId,v.sku]),true]))));
    } catch(err) { setError(err instanceof Error ? err.message : "Preview failed"); }
    finally {setBusy(false);}
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmed || busy || results || !listings.length) return;
    setBusy(true);
    setError("");
    try {
      const response = await authFetch("/api/admin/listings/convert", {
        method: "POST",
        body: JSON.stringify({ kind, ids: listings.map(item => Number(item.id)), hours: Number(hours),
          percentage: Number(percentage), increment: Number(increment), copyStockConfirmed: flash && confirmed, ...(flash && preview ? {variantSelections:Object.fromEntries(preview.map(row=>[String(row.listingId),row.variants.filter(v=>selectedVariants[JSON.stringify([row.listingId,v.sku])]).map(v=>v.sku)]))} : {}) }),
      });
      if (!(response.headers.get("content-type") || "").includes("application/json")) {
        throw Error(response.status === 404 ? "Variation service is not deployed yet. Try again after the API deployment." : `Admin API returned an unexpected response (HTTP ${response.status}). Check the API deployment and routing.`);
      }
      const payload = await response.json();
      if (!response.ok || !Array.isArray(payload.results)) throw Error(payload.error || "Could not convert listings.");
      const completed: Result[] = payload.results;
      setResults(completed);
      if (!flash) onComplete(completed.filter(item => item.status !== "skipped").map(item => item.listingId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not convert listings.");
    } finally {
      setBusy(false);
    }
  }

  const field = "mt-1 block w-full rounded-lg border border-slate-400 bg-white px-3 py-2 text-slate-950";
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogTitle>{flash ? "Duplicate into flash sales" : "Convert to auctions"}</DialogTitle>
        <DialogDescription>
          {flash
            ? "Publish a separate one-unit flash sale for each eligible listing. The original listing stays active. Selected variation stock is transferred to the flash sale. Preview and select variations before publishing."
            : "Publish an auction and pause its original listing. Listings with multiple units, variants, or recent checkouts are skipped."}
        </DialogDescription>
        {results ? (
          <>
            <p role="status" className="font-semibold">{results.filter(row => row.status === "converted").length} of {listings.length} {flash ? "copied" : "converted"}</p>
            <ul className="max-h-64 space-y-2 overflow-y-auto text-sm">
              {results.map(row => (
                <li key={row.listingId} className="rounded-lg border px-3 py-2">
                  <strong>{listings.find(item => item.id === row.listingId)?.title ?? `Listing #${row.listingId}`}</strong>
                  <div>{row.reason ?? (row.status === "already-converted" ? "A sale already exists" : flash ? "Copied" : "Converted")}
                    {row.saleId && <Link className="ml-2 underline" href={`/${row.kind === "flash" ? "flash-sales" : "auctions"}/${row.saleId}`}>{row.saleId}</Link>}
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap justify-between gap-2">
              <Link href={flash ? "/admin/flash-sales" : "/admin/auctions"} className="underline">Manage {label}</Link>
              <button type="button" onClick={onClose} className="rounded-lg bg-blue-700 px-4 py-2 text-white">Done</button>
            </div>
          </>
        ) : (
          <form onSubmit={event => void submit(event)} className="space-y-4">
            <fieldset disabled={busy} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <label>Duration (hours)<input type="number" min="1" max="720" required value={hours} onChange={e=>setHours(e.target.value)} className={field} /></label>
                <label>{flash ? "Discount (%)" : "Starting bid (% of price)"}<input type="number" min="1" max={flash ? 99 : 100} required value={percentage} onChange={e=>{setPercentage(e.target.value);setPreview(null);}} className={field} /></label>
                {!flash && <label>Bid increment (listing currency)<input type="number" min="0.01" max="99999999.99" step="0.01" required value={increment} onChange={e=>setIncrement(e.target.value)} className={field} /></label>}
              </div>
              {!flash && <p className="text-sm">Auctions have no reserve price.</p>}
              <div className="max-h-40 overflow-y-auto rounded-lg border p-2 text-sm">
                <ul className="space-y-1">{listings.map(item => {
                  const price = Math.round(Number(item.price) * 100);
                  const amount = Math.round(price * (flash ? 100 - Number(percentage) : Number(percentage)) / 100);
                  return <li key={item.id} className="flex justify-between gap-3">
                    <span>{item.title}</span><strong className="shrink-0">{item.currency} {(amount / 100).toFixed(2)}</strong>
                  </li>;
                })}</ul>
              </div>
              {flash && <div className="space-y-2">
                <button type="button" onClick={()=>void loadPreview()} className="rounded-lg border border-blue-700 px-3 py-2 text-blue-700">Preview product variations</button>
                {preview && <div className="max-h-48 overflow-y-auto rounded-lg border p-2 text-sm">
                  <p className="font-semibold">Selected variations will be published for browsing; variation purchasing remains disabled.</p><p>{Object.values(selectedVariants).filter(Boolean).length} variations selected</p><div className="flex gap-3"><button type="button" onClick={()=>setSelectedVariants(prev=>Object.fromEntries(Object.keys(prev).map(k=>[k,true])))}>Select all</button><button type="button" onClick={()=>setSelectedVariants(prev=>Object.fromEntries(Object.keys(prev).map(k=>[k,false])))}>Clear selection</button></div>
                  {preview.map(row=><div key={row.listingId} className="border-b py-2">
                    <strong>{listings.find(item=>Number(item.id)===row.listingId)?.title}</strong>
                    {row.variants.length ? row.variants.map(v=><label key={v.sku} className="flex items-center gap-2"><input type="checkbox" checked={!!selectedVariants[JSON.stringify([row.listingId,v.sku])]} onChange={e=>{const checked=e.target.checked;setSelectedVariants(prev=>({...prev,[JSON.stringify([row.listingId,v.sku])]:checked}));}} />{v.label} · {row.currency} {v.originalPrice} → {v.salePrice} · {v.quantity} unit(s)</label>) : <div>{row.reason}</div>}
                  </div>)}
                </div>}
              </div>}
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} className="mt-0.5" />
                {flash ? "I confirm stock is available. Selected variation units will be deducted from the original listing." : "Publish eligible auctions and move their stock."}
              </label>
            </fieldset>
            {error && <p role="alert" className="font-semibold text-red-700">{error}</p>}
            <button type="submit" disabled={!confirmed || busy} className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50">
              {busy ? "Publishing…" : `${flash ? "Duplicate" : "Convert"} ${listings.length} to ${label}`}
            </button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
