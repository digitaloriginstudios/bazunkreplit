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
  await db.execute(sql`ALTER TABLE new_buyer_redemptions ADD COLUMN IF NOT EXISTS identity_key TEXT`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS new_buyer_identity_once ON new_buyer_redemptions(identity_key) WHERE identity_key IS NOT NULL`);
  await db.execute(sql`ALTER TABLE new_buyer_redemptions ADD COLUMN IF NOT EXISTS cash_paid_minor BIGINT CHECK(cash_paid_minor>=0)`);
  await db.execute(sql`ALTER TABLE new_buyer_redemptions ADD COLUMN IF NOT EXISTS seller_payout_minor BIGINT CHECK(seller_payout_minor>=0)`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS new_buyer_refund_events (
    event_id TEXT PRIMARY KEY, checkout_id TEXT NOT NULL REFERENCES new_buyer_redemptions(checkout_id),
    amount_minor BIGINT NOT NULL CHECK(amount_minor>0), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
}
/** Only call with authenticated canonical buyer ID and a server-computed discount.
 * A cancelled or refunded redemption is intentionally not automatically reusable. */
export async function reserveNewBuyerRedemption(buyerId:string,checkoutId:string,discountMinor:number,identityKey:string,settlement:{cashPaidMinor:number;sellerPayoutMinor:number}) {
  if(!/^[a-f0-9]{64}$/.test(identityKey)||!Number.isSafeInteger(settlement.cashPaidMinor)||!Number.isSafeInteger(settlement.sellerPayoutMinor)||settlement.sellerPayoutMinor<0||settlement.cashPaidMinor<settlement.sellerPayoutMinor||!buyerId.trim()||!checkoutId.trim()||!Number.isSafeInteger(discountMinor)||discountMinor<1||discountMinor>500)
    throw Error("Invalid promotion reservation");
  await ensureNewBuyerRedemptions();
  return db.transaction(async tx=>{
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('new_buyer_offer_budget'))`);
    const policyRow=(await tx.execute(sql`SELECT value FROM site_settings WHERE key='new_buyer_offer_policy'`)).rows[0];
    if(!policyRow)return false;
    const policy=JSON.parse(String(policyRow.value));
    if(policy.enabled!==true||!Number.isSafeInteger(policy.monthlyBudgetMinor)||policy.monthlyBudgetMinor<0||
       !Number.isSafeInteger(policy.maxMinor)||discountMinor>policy.maxMinor)return false;
    const prior=await tx.execute(sql`SELECT 1 FROM new_buyer_redemptions WHERE buyer_id=${buyerId} AND checkout_id=${checkoutId} AND discount_minor=${discountMinor} AND identity_key=${identityKey} AND cash_paid_minor=${settlement.cashPaidMinor} AND seller_payout_minor=${settlement.sellerPayoutMinor} AND state='reserved'`);
    if(prior.rows.length)return true;
    // Count all open reservations, including previous months, plus this month's consumed offers.
    const usage=(await tx.execute(sql`SELECT COALESCE(sum(discount_minor),0)::text AS used FROM new_buyer_redemptions
      WHERE state='reserved' OR (state IN ('paid','refunded') AND created_at>=date_trunc('month',NOW(),'UTC'))`)).rows[0];
    const used=Number(usage?.used);
    if(!Number.isSafeInteger(used)||used<0||used+discountMinor>policy.monthlyBudgetMinor)return false;
    const inserted=await tx.execute(sql`INSERT INTO new_buyer_redemptions(buyer_id,checkout_id,discount_minor,state,identity_key,cash_paid_minor,seller_payout_minor)
      VALUES(${buyerId},${checkoutId},${discountMinor},'reserved',${identityKey},${settlement.cashPaidMinor},${settlement.sellerPayoutMinor}) ON CONFLICT DO NOTHING RETURNING buyer_id`);
    if(inserted.rows.length) return true;
    const existing=await tx.execute(sql`SELECT 1 FROM new_buyer_redemptions WHERE buyer_id=${buyerId}
      AND checkout_id=${checkoutId} AND discount_minor=${discountMinor} AND identity_key=${identityKey} AND cash_paid_minor=${settlement.cashPaidMinor} AND seller_payout_minor=${settlement.sellerPayoutMinor} AND state='reserved'`);
    return existing.rows.length===1;
  });
}
/** Invoke only after verified provider events; cancellation requires terminal unpaid session,
 * refunded means fully refunded. Partial refunds must retain paid status. */
export async function transitionNewBuyerRedemption(checkoutId:string,next:"paid"|"cancelled") {
  await ensureNewBuyerRedemptions();
  const prior="reserved";
  const result=await db.execute(sql`UPDATE new_buyer_redemptions SET state=${next}
    WHERE checkout_id=${checkoutId} AND state=${prior} RETURNING checkout_id`);
  if(result.rows.length) return true;
  const existing=await db.execute(sql`SELECT 1 FROM new_buyer_redemptions WHERE checkout_id=${checkoutId} AND state=${next}`);
  return existing.rows.length===1;
}

/** Record a verified completed refund, not a request to issue one. */
export async function recordNewBuyerRefund(checkoutId:string,eventId:string,amountMinor:number){
 if(!checkoutId.trim()||!eventId.trim()||!Number.isSafeInteger(amountMinor)||amountMinor<=0)throw Error("Invalid refund");
 await ensureNewBuyerRedemptions();
 return db.transaction(async tx=>{
  const row=(await tx.execute(sql`SELECT state,cash_paid_minor FROM new_buyer_redemptions WHERE checkout_id=${checkoutId} FOR UPDATE`)).rows[0];
  if(!row)return false;
  const existing=(await tx.execute(sql`SELECT checkout_id,amount_minor FROM new_buyer_refund_events WHERE event_id=${eventId}`)).rows[0];
  if(existing)return existing.checkout_id===checkoutId&&Number(existing.amount_minor)===amountMinor;
  if(row.state!=="paid"||row.cash_paid_minor==null)return false;
  const sum=(await tx.execute(sql`SELECT COALESCE(sum(amount_minor),0)::text AS refunded FROM new_buyer_refund_events WHERE checkout_id=${checkoutId}`)).rows[0];
  const remaining=remainingCashRefund(Number(row.cash_paid_minor),Number(sum?.refunded));
  if(amountMinor>remaining)return false;
  const inserted=await tx.execute(sql`INSERT INTO new_buyer_refund_events(event_id,checkout_id,amount_minor) VALUES(${eventId},${checkoutId},${amountMinor}) ON CONFLICT DO NOTHING RETURNING event_id`);
  if(!inserted.rows.length)return false;
  if(amountMinor===remaining)await tx.execute(sql`UPDATE new_buyer_redemptions SET state='refunded' WHERE checkout_id=${checkoutId}`);
  return true;
 });
}
