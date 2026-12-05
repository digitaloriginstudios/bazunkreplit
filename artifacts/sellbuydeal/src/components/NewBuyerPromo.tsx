import {Link} from "wouter";
import {useEffect,useState} from "react";
export function NewBuyerPromo(){
 const [offer,setOffer]=useState<{active:boolean;maxMinor:number;minimumMinor:number}|null>(null);
 useEffect(()=>{let live=true;fetch("/api/public/new-buyer-offer",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(v=>{if(live)setOffer(v);}).catch(()=>{});return()=>{live=false;};},[]);
 if(!offer?.active||!Number.isSafeInteger(offer.maxMinor)||offer.maxMinor<=0)return null;
 return <Link href="/welcome-new-buyers" className="block mt-6 rounded-2xl bg-blue-900 text-white p-6"><strong className="text-xl">New to Bazunk? Save up to £{(offer.maxMinor/100).toFixed(2)}</strong><p>Second qualifying purchase, minimum £{(offer.minimumMinor/100).toFixed(2)}. Eligibility and available margin apply.</p></Link>;
}
