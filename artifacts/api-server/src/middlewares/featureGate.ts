import type { Request,Response,NextFunction } from "express";
import { featureEnabled } from "../lib/featureFlags.js";
const rules:[RegExp,string][]=[
 [/^\/social\/(?:people\/[^/]+|seller)\/follow\/?$/i,"social_follows"],
 [/^\/social\/people\/[^/]+\/report\/?$/i,"social_reports"],
 [/^\/social\/posts\/[^/]+\/like\/?$/i,"social_likes"],
 [/^\/social\/posts\/[^/]+\/save\/?$/i,"social_saves"],
 [/^\/social\/notifications(?:\/|$)/i,"social_notifications"],
 [/^\/social\/collections\/(?:join\/?$|[^/]+\/(?:access|invites|members)(?:\/|$))/i,"social_wishlists"],
 [/^\/social\/collections\/[^/]+\/follow\/?$/i,"social_collection_follows"],
 [/^\/social\/discover\/rewards(?:\/|$)/i,"social_creator_rewards"],
 [/^\/social\/discover\/challenges(?:\/|$)/i,"social_challenges"],
 [/^\/social\/discover\/(?:prices|boost)(?:\/|$)/i,"social_placements"],
 [/^\/seller\/products\/video-upload\/?$/i,"product_video"],

 [/^\/social(?:\/|$)/i,"social"],
 [/^\/social\/(?:profile|people|seller)(?:\/|$)/i,"social_profiles"],
 [/^\/social\/(?:feed|posts)(?:\/|$)/i,"social_profiles"],
 [/^\/social\/(?:feed|posts)(?:\/|$)/i,"social_feed"],
 [/^\/social\/posts\/[^/]+\/comments(?:\/|$)/i,"social_comments"],
 [/^\/social\/discover(?:\/|$)/i,"social_discovery"],
 [/^\/social\/shorts(?:\/|$)/i,"social_shorts"],
 [/^\/social\/creators(?:\/|$)/i,"social_creators"],
 [/^\/social\/stories(?:\/|$)/i,"social_stories"],
 [/^\/social\/polls(?:\/|$)/i,"social_polls"],
 [/^\/social\/collections(?:\/|$)/i,"social_collections"],
 [/^\/social\/blocks(?:\/|$)/i,"social_blocks"],
 [/^\/swaps(?:\/|$)/,"swaps"],
 [/^\/discovery\/recommendations(?:\/|$)/,"personalized_recommendations"],
 [/^\/discovery\/wishlist(?:\/|$)|^\/watch-alerts(?:\/|$)/,"watchers"],
 [/^\/seller\/bundle-policy(?:\/|$)/,"bundles"],
 [/^\/chatwoot(?:\/|$)/,"chatwoot_support"],
 [/^\/snap-sell(?:\/|$)/,"snap_sell"],
 [/^\/snap-sell\/lookup(?:\/|$)/,"snap_barcode"],
 [/^\/snap-sell\/(?:analyse|write|quality)(?:\/|$)/,"snap_ai_writing"],
 [/^\/snap-sell\/background(?:\/|$)/,"snap_background"],
 [/^\/snap-sell\/(?:pricing|performance)(?:\/|$)/,"snap_pricing"],
 [/^\/checkout-recovery\/save(?:\/|$)/,"checkout_recovery"],
 [/^\/trust-proof(?:\/|$)/,"trust_proof"],
 [/^\/deal-pilot(?:\/|$)/,"deal_pilot"],[/^\/find-it(?:\/|$)/,"find_it"],
 [/^\/auctions(?:\/|$)/,"auctions"],[/^\/flash-sales(?:\/|$)/,"flash_sales"],[/^\/classifieds(?:\/|$)/,"classifieds"],[/^\/live(?:\/|$)|^\/livekit(?:\/|$)|^\/live-commerce(?:\/|$)/,"live"],
 [/^\/rewards(?:\/|$)|^\/treasure-hunt(?:\/|$)/,"games"],[/^\/referrals(?:\/|$)/,"referrals"],[/^\/promotions(?:\/|$)/,"promotions"],
 [/^\/watch(?:ers)?(?:\/|$)/,"watchers"],[/^\/messages(?:\/|$)/,"messaging"],[/^\/reviews(?:\/|$)/,"reviews"],[/^\/verification(?:\/|$)/,"verification"],
 [/^\/disputes(?:\/|$)|^\/returns(?:\/|$)/,"disputes_returns"],[/^\/user\/(?:search|import)|^\/user\/rapidapi/,"importers"]
];
export async function featureGate(req:Request,res:Response,next:NextFunction){
 if(req.path.startsWith('/admin')||req.path==='/settings/public'||req.path.startsWith('/health')) return next();
 const hits=rules.filter(([r])=>r.test(req.path));
 // Gate new activity only; existing balances, claims and order servicing remain accessible.
 if(req.method==="POST" && /^\/listings\/?$/i.test(req.path)) hits.push([/^\/listings$/,"quick_sell"]);
 if(req.method==="POST" && /^\/(?:stripe\/checkout|promotions\/apply|rewards\/session\/start|treasure-hunt\/claim)\/?$/i.test(req.path)) hits.push([/./,"credits"]);
 if(req.method==="POST" && /^\/cashback\/payouts\/?$/i.test(req.path)) hits.push([/./,"cashback"]);
 if(req.method==="GET" && /^\/social\/posts\/[^/]+\/?$/i.test(req.path)) hits.push([/./,"social_sharing"]);
 if(/^\/social\/feed\/?$/i.test(req.path)){
   if(req.query.mode==="saved") hits.push([/./,"social_saves"]);
   if(req.query.mode==="following") hits.push([/./,"social_follows"]);
 }
 if(req.method==="POST" && /^\/offers\/?$/i.test(req.path)) hits.push([/./,"offers"]);
 if(req.method==="PATCH" && /^\/offers\/[^/]+\/?$/i.test(req.path) && !["decline","decline-counter"].includes(String(req.body?.action))) hits.push([/./,"offers"]);
 if(["POST","PATCH"].includes(req.method) && /^\/listings(?:\/[^/]+)?\/?$/i.test(req.path) && req.body?.premiumVideo===true) { hits.push([/./,"product_video"]); hits.push([/./,"credits"]); }
 for(const [,key] of hits){
   if(!(await featureEnabled(key))){res.status(503).json({error:"Feature temporarily unavailable",feature:key,disabled:true});return;}
 }
 next();
}
