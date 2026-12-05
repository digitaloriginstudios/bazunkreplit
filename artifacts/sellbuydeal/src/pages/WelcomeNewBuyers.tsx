import { Link } from "wouter";
import { useEffect,useState } from "react";
export default function WelcomeNewBuyers(){
 const [offer,setOffer]=useState<{active:boolean;maxMinor:number;minimumMinor:number}|null>(null);
 useEffect(()=>{let live=true;fetch("/api/public/new-buyer-offer",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(v=>{if(live)setOffer(v);}).catch(()=>{});return()=>{live=false;};},[]);
 return <main className="max-w-4xl mx-auto p-8 bg-white text-slate-900">
 <h1 className="text-3xl font-bold">Welcome to Bazunk</h1>
 {offer?.active?<section className="my-6 rounded-xl border p-5"><h2 className="text-xl font-bold">Up to £{(offer.maxMinor/100).toFixed(2)} off your second qualifying purchase</h2><p>Minimum purchase £{(offer.minimumMinor/100).toFixed(2)}. Actual discount depends on eligibility and available transaction margin. No cash value.</p></section>:<p className="my-6">No introductory discount is currently advertised.</p>}
 <p>Eligible purchases include Buyer Protection under the applicable terms. Fees are displayed before payment.</p>
 <Link href="/sign-up" className="inline-block mt-6 rounded-lg bg-blue-700 text-white px-5 py-3">Create your free account</Link>
 </main>;
}
