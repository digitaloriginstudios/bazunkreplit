import {Router} from "express";
import {db} from "@workspace/db";
import {sql} from "drizzle-orm";
import {requireAdmin} from "../middlewares/adminAuth.js";
import {recordAdminAudit} from "../lib/adminAudit.js";
import {ensureNewBuyerRedemptions} from "../lib/newBuyerRedemption.js";
const router=Router();
const defaults={enabled:false,maxMinor:500,minimumMinor:3000,retainedMinor:50,monthlyBudgetMinor:25000};
// Remain fail-closed until checkout, provider reconciliation and budget locking are implemented.
const checkoutReady=false;
async function load(){
 const row=(await db.execute(sql`SELECT value FROM site_settings WHERE key='new_buyer_offer_policy'`)).rows[0];
 return row?JSON.parse(String(row.value)):defaults;
}
router.get("/public/new-buyer-offer",async(_req,res)=>{
 res.setHeader("Cache-Control","no-store");
 try{const p=await load();res.json({active:checkoutReady&&p.enabled===true,maxMinor:p.maxMinor,minimumMinor:p.minimumMinor,currency:"GBP"});}
 catch{res.status(503).json({active:false});}
});
router.get("/admin/new-buyer-offer",requireAdmin,async(_req,res)=>{
 try{await ensureNewBuyerRedemptions();const policy=await load();
 const rows=(await db.execute(sql`SELECT state,count(*)::int AS count,COALESCE(sum(discount_minor),0)::text AS discount_minor FROM new_buyer_redemptions GROUP BY state`)).rows;
 res.setHeader("Cache-Control","no-store");res.json({policy,checkoutReady,rows});}
 catch{res.status(503).json({error:"Promotion reporting unavailable"});}
});
router.put("/admin/new-buyer-offer",requireAdmin,async(req,res)=>{
 try{const p=req.body;const valid=(n:unknown,min:number,max:number)=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=min&&n<=max;
 if(typeof p?.enabled!=="boolean"||!valid(p.maxMinor,0,500)||!valid(p.minimumMinor,3000,10000000)||!valid(p.retainedMinor,50,100000)||!valid(p.monthlyBudgetMinor,0,10000000))return void res.status(400).json({error:"Invalid promotion limits"});
 if(p.enabled&&!checkoutReady)return void res.status(409).json({error:"Checkout integration is not ready"});
 const next={enabled:p.enabled,maxMinor:p.maxMinor,minimumMinor:p.minimumMinor,retainedMinor:p.retainedMinor,monthlyBudgetMinor:p.monthlyBudgetMinor};
 const before=await load();
 await db.execute(sql`INSERT INTO site_settings(key,value,updated_at) VALUES('new_buyer_offer_policy',${JSON.stringify(next)},NOW()) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`);
 await recordAdminAudit({req,category:"settings",action:"new_buyer_offer.update",targetType:"site_settings",targetId:"new_buyer_offer_policy",summary:"Updated new buyer offer limits",before,after:next});
 res.json(next);
 }catch{res.status(503).json({error:"Could not save promotion policy"});}
});
router.get("/admin/new-buyer-offer/eligibility",requireAdmin,async(_req,res)=>{
 try{await ensureNewBuyerRedemptions();
 const rows=(await db.execute(sql`SELECT left(md5(buyer_id),12) AS account_reference,state,discount_minor,created_at FROM new_buyer_redemptions ORDER BY created_at DESC LIMIT 100`)).rows;
 res.setHeader("Cache-Control","no-store");res.json({checkoutReady,rows,eligibilityVerified:false});
 }catch{res.status(503).json({error:"Eligibility ledger unavailable"});}
});
export default router;
