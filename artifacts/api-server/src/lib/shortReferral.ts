import { sql } from "drizzle-orm";

/** Match a verified shopper's tagged-product visit before the Stripe checkout began. */
export function shortReferralForCheckout(buyerEmail: string, listingId: number, checkoutCreated: number) {
  return sql`
    SELECT short_id, affiliate_code FROM social_short_referrals
    WHERE buyer_email = lower(${buyerEmail}) AND listing_id = ${listingId}
      AND clicked_at <= to_timestamp(${checkoutCreated})
      AND clicked_at > to_timestamp(${checkoutCreated}) - interval '30 days'
    ORDER BY clicked_at DESC LIMIT 1
  `;
}
