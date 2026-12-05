import {useEffect,useState} from "react";
import {useAdmin} from "@/context/AdminContext";
type Policy={enabled:boolean;maxMinor:number;minimumMinor:number;retainedMinor:number;monthlyBudgetMinor:number};
type Report={policy:Policy;checkoutReady:boolean;rows:{state:string;count:number;discount_minor:string}[]};
const fields=[["maxMinor","Maximum discount"],["minimumMinor","Minimum order"],["retainedMinor","Retained margin"],["monthlyBudgetMinor","Monthly budget (planned)"]] as const;
export function NewBuyerOfferAdmin(){
 const {authFetch}=useAdmin();
 const [eligibility,setEligibility]=useState<{account_reference:string;state:string;discount_minor:number;created_at:string}[]|null>(null);
 async function loadEligibility(){try{const r=await authFetch("/api/admin/new-buyer-offer/eligibility");if(!r.ok)throw Error("Eligibility ledger unavailable");setEligibility((await r.json()).rows);}catch(e){setMessage(String(e));}}
 const [data,setData]=useState<Report|null>(null),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 async function load(){try{const r=await authFetch("/api/admin/new-buyer-offer");if(!r.ok)throw Error("Could not load promotion");setData(await r.json());}catch(e){setMessage(String(e));}}
 useEffect(()=>{void load();},[]);
 async function save(){if(!data)return;setBusy(true);setMessage("");try{const r=await authFetch("/api/admin/new-buyer-offer",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(data.policy)});const v=await r.json();if(!r.ok)throw Error(v.error||"Save failed");setMessage("Settings saved");await load();}catch(e){setMessage(String(e));}finally{setBusy(false);}}
 return <section className="rounded-xl border bg-white text-slate-900 p-5 my-4"><h2 className="font-bold text-xl">New Buyer Offers</h2>
 {message&&<p role="status">{message}</p>}
 {!data?<button onClick={()=>void load()}>Load / retry</button>:<>
 <p className="my-2">{data.checkoutReady?"Checkout ready":"Activation locked: checkout integration pending."}</p>
 <label className="block"><input type="checkbox" checked={data.policy.enabled} disabled={!data.checkoutReady||busy} onChange={e=>setData({...data,policy:{...data.policy,enabled:e.target.checked}})}/> Enable offer</label>
 <div className="grid sm:grid-cols-2 gap-3 my-4">{fields.map(([key,label])=><label key={key}>{label} (GBP)<input className="block border rounded p-2 w-full" type="number" step=".01" min="0" value={data.policy[key]/100} onChange={e=>setData({...data,policy:{...data.policy,[key]:Math.round(Number(e.target.value)*100)}})}/></label>)}</div>
 <button disabled={busy} className="rounded bg-blue-700 text-white px-4 py-2" onClick={()=>void save()}>Save settings</button>
 <h3 className="font-bold mt-5">Redemption ledger — all time</h3><p className="text-sm">Face value by state; not reconciled cash expenditure.</p>
 {data.rows.length===0?<p>No redemptions recorded.</p>:<table className="w-full text-left"><thead><tr><th>State</th><th>Count</th><th>Face value</th></tr></thead><tbody>{data.rows.map(row=><tr key={row.state}><td>{row.state}</td><td>{row.count}</td><td>£{(Number(row.discount_minor)/100).toFixed(2)}</td></tr>)}</tbody></table>}
 <h3 className="font-bold mt-5">Customer eligibility and redemption history</h3><p>Purchase eligibility verification is pending. This ledger does not certify eligibility.</p><button onClick={()=>void loadEligibility()}>Load recent customer records</button>{eligibility&&<table className="w-full text-left"><thead><tr><th>Account reference</th><th>State</th><th>Discount</th></tr></thead><tbody>{eligibility.map(row=><tr key={row.account_reference}><td>{row.account_reference}</td><td>{row.state}</td><td>£{(row.discount_minor/100).toFixed(2)}</td></tr>)}</tbody></table>}
 </>}
 </section>;
}
