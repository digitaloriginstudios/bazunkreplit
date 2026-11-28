import { useEffect, useState } from "react";
import { useAdmin } from "@/context/AdminContext";
import { AdminLayout } from "./AdminLayout";

export function AdminSupplierReviewsPage() {
 const {isAdmin,authFetch}=useAdmin();
 const [data,setData]=useState<any>(null),[productId,setProductId]=useState(""),[listingIds,setListingIds]=useState("");
 const [limit,setLimit]=useState(50),[refreshDays,setRefreshDays]=useState(7),[sourceLabel,setSourceLabel]=useState("External customer review");
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[result,setResult]=useState<any>(null);
 async function request(path:string,method="GET",body?:unknown){
  const r=await authFetch("/api/admin/supplier-reviews"+path,{method,headers:{"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
  if(!r.headers.get("content-type")?.includes("application/json"))throw Error("Review API unavailable. Check backend deployment.");
  const d=await r.json();if(!r.ok)throw Error(d.error||"Request failed");return d;
 }
 async function load(){const d=await request("");setData(d);const s=Object.fromEntries((d.settings||[]).map((x:any)=>[x.key,x.value]));setLimit(Number(s.limit)||50);setRefreshDays(Number(s.refresh_days)||7);setSourceLabel(String(s.source_label||"External customer review"));}
 useEffect(()=>{if(isAdmin)void load().catch(e=>setMessage(String(e)));},[isAdmin]);
 async function run(fn:()=>Promise<void>){setBusy(true);setMessage("");try{await fn();}catch(e){setMessage(e instanceof Error?e.message:String(e));}finally{setBusy(false);}}
 async function queueCatalogue(staleOnly:boolean){
 let after=0,total=0,linked=0;
 do{const d=await request("/catalogue","POST",{after,staleOnly});total+=Number(d.queued);linked+=Number(d.linked);setMessage("Scanned "+linked+" listings; queued "+total+" rating jobs");if(d.next==null)break;if(Number(d.next)<=after)throw Error("Invalid catalogue cursor");after=Number(d.next);}while(true);
 await load();
 }
 const button="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50";
 const field="rounded border border-gray-300 bg-white p-2 text-gray-900 w-full";
 return <AdminLayout><div className="space-y-5 text-gray-900">
 <h1 className="text-2xl font-bold">AliExpress Reviews</h1>
 <p>Manage supplier rating summaries and review import settings. Individual review access is not yet verified.</p>
 {message&&<p role="status" className="rounded border p-3">{message}</p>}
 <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{Object.entries(data?.counts||{}).map(([k,v])=><div key={k} className="rounded border bg-white p-4"><div className="capitalize">{k.replaceAll("_"," ")}</div><strong className="text-2xl">{String(v)}</strong></div>)}</div>
 <section className="space-y-3 rounded border bg-white p-4"><h2 className="font-bold">API capability test</h2><input className={field} value={productId} onChange={e=>setProductId(e.target.value)} placeholder="Supplier product ID or URL"/><button className={button} disabled={busy||!productId.trim()} onClick={()=>void run(async()=>{setResult(await request("/capability","POST",{productId}));await load();})}>Test connection</button>{result&&<pre className="overflow-auto text-sm">{JSON.stringify(result,null,2)}</pre>}</section>
 <section className="space-y-3 rounded border bg-white p-4"><h2 className="font-bold">Existing listings</h2><input className={field} value={listingIds} onChange={e=>setListingIds(e.target.value)} placeholder="Listing IDs separated by commas"/><button className={button} disabled={busy||!listingIds.trim()} onClick={()=>void run(async()=>{const ids=listingIds.split(",").map(x=>Number(x.trim()));const d=await request("/link","POST",{ids});setMessage(d.linked.length+" listings linked");await load();})}>Link listings</button> <button className={button} disabled={busy||!/^\d+$/.test(listingIds.trim())} onClick={()=>void run(async()=>{setResult(await request("/refresh-summary","POST",{listingId:Number(listingIds)}));setMessage("Rating summary refreshed");await load();})}>Refresh single rating</button></section>
 <section className="space-y-3 rounded border bg-white p-4"><h2 className="font-bold">Settings</h2><label className="flex items-center gap-2"><input type="checkbox" disabled={busy||!data} checked={data?.settings?.find((x:any)=>x.key==="enabled")?.value===true} onChange={e=>{const enabled=e.target.checked;void run(async()=>{await request("/automation","PATCH",{enabled});await load();setMessage(enabled?"Automatic rating refresh enabled":"Automatic rating refresh disabled");});}}/>Automatically discover listings and refresh stale ratings</label><label className="block">Review limit<select className={field} value={limit} onChange={e=>setLimit(Number(e.target.value))}>{[10,25,50,100,200].map(n=><option key={n}>{n}</option>)}</select></label><label className="block">Refresh interval (days)<select className={field} value={refreshDays} onChange={e=>setRefreshDays(Number(e.target.value))}>{[1,7,14,30].map(n=><option key={n}>{n}</option>)}</select></label><label className="block">Source attribution<input className={field} value={sourceLabel} maxLength={100} onChange={e=>setSourceLabel(e.target.value)}/></label><button className={button} disabled={busy} onClick={()=>void run(async()=>{await request("/settings","PATCH",{limit,refreshDays,sourceLabel});setMessage("Settings saved");await load();})}>Save settings</button></section>
 <section className="rounded border bg-white p-4"><h2 className="font-bold">Import jobs</h2><div className="flex flex-wrap gap-2 my-3"><button className={button} disabled={busy||!listingIds.trim()} onClick={()=>void run(async()=>{const ids=listingIds.split(",").map(x=>Number(x.trim()));const d=await request("/queue","POST",{ids});setMessage(d.queued+" rating jobs queued");await load();})}>Queue selected listings</button><button className={button} disabled={busy} onClick={()=>void run(()=>queueCatalogue(true))}>Queue missing or stale ratings</button><button className={button} disabled={busy} onClick={()=>{if(window.confirm("Refresh ratings for the entire supplier catalogue?"))void run(()=>queueCatalogue(false));}}>Refresh entire catalogue</button><button className={button} disabled={busy} onClick={()=>void run(async()=>{const d=await request("/process","POST");setMessage(d.processed? "Processed one job: "+d.status:"No ready jobs");await load();})}>Process next job</button><button className={button} disabled={busy} onClick={()=>void run(async()=>{const d=await request("/retry","POST");setMessage(d.queued+" failed jobs requeued");await load();})}>Retry failures</button></div>{!data?.jobs?.length?<p>No jobs yet.</p>:data.jobs.map((j:any)=><p key={j.id}>{j.external_product_id} · {j.status} · {j.last_error||""}</p>)}</section>
 </div></AdminLayout>;
}
