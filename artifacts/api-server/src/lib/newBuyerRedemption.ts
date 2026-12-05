import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { allocate, type FeeUnit } from "./marketplaceFees.js";
import { newBuyerMargin } from "./newBuyerMargin.js";

export function promotionSettlement(units: readonly FeeUnit[], costUpperBoundMinor: number | null, eligible: boolean) {
  const margin = newBuyerMargin({units,costUpperBoundMinor,eligible});
  const shares = allocate(margin.discountMinor, units.map(u=>u.sellerFeeMinor));
  return { ...margin, units: units.map((u,i)=>({
    ...u, promotionMinor:shares[i]!, cashPaidMinor:u.buyerTotalMinor-shares[i]!,
    sellerNetMinor:u.sellerNetMinor
  })) };
}
export function remainingCashRefund(cashPaidMinor:number, refundedMinor:number):number {
  if (![cashPaidMinor,refundedMinor].every(n=>Number.isSafeInteger(n)&&n>=0) || refundedMinor>cashPaidMinor)
    throw Error("Invalid refund ledger");
  return cashPaidMinor-refundedMinor;
}
export async function ensureNewBuyerRedemptions() {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS new_buyer_redemptions (
    buyer_id TEXT PRIMARY KEY, checkout_id TEXT NOT NULL UNIQUE,
    discount_minor INTEGER NOT NULL CHECK(discount_minor BETWEEN 1 AND 500),
    state TEXT NOT NULL CHECK(state IN ('reserved','paid','cancelled','refunded')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
}
/** Only call with authenticated canonical buyer ID and a server-computed discount.
 * A cancelled or refunded redemption is intentionally not automatically reusable. */
export async function reserveNewBuyerRedemption(buyerId:string,checkoutId:string,discountMinor:number) {
  if(!buyerId.trim()||!checkoutId.trim()||!Number.isSafeInteger(discountMinor)||discountMinor<1||discountMinor>500)
    throw Error("Invalid promotion reservation");
  await ensureNewBuyerRedemptions();
  return db.transaction(async tx=>{
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('new_buyer_offer_budget'))`);
    const policyRow=(await tx.execute(sql`SELECT value FROM site_settings WHERE key='new_buyer_offer_policy'`)).rows[0];
    if(!policyRow)return false;
    const policy=JSON.parse(String(policyRow.value));
    if(policy.enabled!==true||!Number.isSafeInteger(policy.monthlyBudgetMinor)||policy.monthlyBudgetMinor<0||
       !Number.isSafeInteger(policy.maxMinor)||discountMinor>policy.maxMinor)return false;
    const prior=await tx.execute(sql`SELECT 1 FROM new_buyer_redemptions WHERE buyer_id=${buyerId} AND checkout_id=${checkoutId} AND discount_minor=${discountMinor} AND state='reserved'`);
    if(prior.rows.length)return true;
    // Count all open reservations, including previous months, plus this month's consumed offers.
    const usage=(await tx.execute(sql`SELECT COALESCE(sum(discount_minor),0)::text AS used FROM new_buyer_redemptions
      WHERE state='reserved' OR (state IN ('paid','refunded') AND created_at>=date_trunc('month',NOW(),'UTC'))`)).rows[0];
    const used=Number(usage?.used);
    if(!Number.isSafeInteger(used)||used<0||used+discountMinor>policy.monthlyBudgetMinor)return false;
    const inserted=await tx.execute(sql`INSERT INTO new_buyer_redemptions(buyer_id,checkout_id,discount_minor,state)
      VALUES(${buyerId},${checkoutId},${discountMinor},'reserved') ON CONFLICT DO NOTHING RETURNING buyer_id`);
    if(inserted.rows.length) return true;
    const existing=await tx.execute(sql`SELECT 1 FROM new_buyer_redemptions WHERE buyer_id=${buyerId}
      AND checkout_id=${checkoutId} AND discount_minor=${discountMinor} AND state='reserved'`);
    return existing.rows.length===1;
  });
}
/** Invoke only after verified provider events; cancellation requires terminal unpaid session,
 * refunded means fully refunded. Partial refunds must retain paid status. */
export async function transitionNewBuyerRedemption(checkoutId:string,next:"paid"|"cancelled"|"refunded") {
  await ensureNewBuyerRedemptions();
  const prior=next==="refunded"?"paid":"reserved";
  const result=await db.execute(sql`UPDATE new_buyer_redemptions SET state=${next}
    WHERE checkout_id=${checkoutId} AND state=${prior} RETURNING checkout_id`);
  if(result.rows.length) return true;
  const existing=await db.execute(sql`SELECT 1 FROM new_buyer_redemptions WHERE checkout_id=${checkoutId} AND state=${next}`);
  return existing.rows.length===1;
}
