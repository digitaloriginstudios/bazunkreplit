import { useCallback, useEffect, useState } from "react";
import { useAuth as useClerkAuth } from "@clerk/react";
import { Link, useLocation, useSearch } from "wouter";
import { Grid2X2, Home, Search, Tag } from "lucide-react";
import { HeaderMegaModals } from "./HeaderMegaModals";
import { useCart } from "@/context/CartContext";

/** Shared storefront navigation; dedicated transactional and immersive screens own their footer. */
export function MobileShopNav() {
 const [location] = useLocation();
 const search = useSearch();
 const { isSignedIn, getToken } = useClerkAuth();
 const { isOpen: cartOpen } = useCart();
 const [unread,setUnread]=useState(0);
 const [moreOpen,setMoreOpen]=useState(false);
 const closeMore=useCallback(()=>setMoreOpen(false),[]);
 const path=location.replace(/\/$/,"") || "/";
 const dedicated=/^\/(?:admin|setup|checkout|sign-in|sign-up|login|register)(?:\/|$)/.test(path)
  || /^\/sell\/(?:import|snap)(?:\/|$)/.test(path)
  || (path==="/sell" && new URLSearchParams(search).has("create"))
  || path==="/flash-sales/create" || path==="/swap/create"
  || /^\/live\/[^/]+$/.test(path) || path==="/social/shorts";
 const visible=!dedicated;
 useEffect(()=>{
  if(!visible || !isSignedIn){setUnread(0);return;}
  const controller=new AbortController();
  let active=true;
  const refresh=async()=>{
   if(document.visibilityState==="hidden")return;
   try{
    const token=await getToken();
    if(!token || !active)return;
    const response=await fetch("/api/notifications",{headers:{Authorization:`Bearer ${token}`},
      cache:"no-store",signal:controller.signal});
    if(!response.ok)return;
    const data=await response.json();
    if(active)setUnread(Math.max(0,Number(data.unread)||0));
   }catch{/* Bottom navigation remains usable when notifications are unavailable. */}
  };
  void refresh();
  const timer=window.setInterval(()=>{void refresh();},60_000);
  const onFocus=()=>{void refresh();};
  window.addEventListener("focus",onFocus);
  return()=>{active=false;controller.abort();window.clearInterval(timer);window.removeEventListener("focus",onFocus);};
 },[visible,isSignedIn,getToken]);
 if(!visible || cartOpen)return null;
 const links=[
  {href:"/",label:"Home",icon:Home},
  {href:"/browse",label:"Browse",icon:Search},
  {href:"/sell",label:"Sell",icon:Tag},
 ];
 return <><nav aria-label="Mobile quick navigation" data-testid="mobile-shop-nav"
   className="bz-mobile-bottom-nav fixed inset-x-0 bottom-0 z-[55] border-t border-slate-600 bg-[#101d35] px-2 pt-2 shadow-[0_-8px_30px_rgba(0,0,0,.28)] md:hidden"
   style={{paddingBottom:"max(8px,env(safe-area-inset-bottom))"}}>
   <div className="grid grid-cols-4 gap-1">
    {links.map(({href,label,icon:Icon})=>{
     const selected=location===href||(href==="/browse"&&(location.startsWith("/browse")||location.startsWith("/search")||location.startsWith("/categories")||location.startsWith("/listing/")||/^\/(?:auctions|flash-sales|classifieds|deals|eco|trending|new-arrivals|price-drops|ending-soon|free-delivery|under-5|under-10|99p-auctions|christmas)(?:\/|$)/.test(location)));
     return <Link key={href} href={href} aria-current={selected?"page":undefined}
      className={`relative flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl border px-0.5 py-1.5 text-[12px] leading-tight font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400 ${selected?"border-orange-400 bg-[#25456f] text-white shadow-[inset_0_-3px_0_#fb923c]":"border-transparent text-slate-100 hover:bg-[#243957] hover:text-white"}`}>
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true"/>{label}
     </Link>;
    })}
    <button type="button" onClick={()=>setMoreOpen(true)} aria-haspopup="dialog" aria-expanded={moreOpen}
     aria-label={unread ? `More, ${unread} unread alerts` : "More"}
     className="relative flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl border border-transparent px-0.5 py-1.5 text-[12px] leading-tight font-semibold text-slate-100 hover:bg-[#243957] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400">
     <Grid2X2 className="h-5 w-5" aria-hidden="true"/>More
     {unread>0&&<span aria-hidden="true" className="absolute right-1 top-0 rounded-full bg-orange-500 px-1.5 py-0.5 text-[11px] leading-none font-black text-white">{unread>99?"99+":unread}</span>}
    </button>
   </div>
  </nav><HeaderMegaModals kind={moreOpen ? "more" : null} onClose={closeMore} /></>;
}
