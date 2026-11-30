import { sql, type SQL } from "drizzle-orm";

export function eligibleSocialListing(visibility: SQL) {
  return sql`listings.status = 'active' AND coalesce(listings.quantity, 1) > 0 AND ${visibility}
    AND NOT EXISTS (SELECT 1 FROM demo_listing_registry demo WHERE demo.listing_id = listings.id)
    AND NOT EXISTS (SELECT 1 FROM users seller
      WHERE lower(seller.email) = lower(listings.seller_email) AND seller.banned)`;
}
