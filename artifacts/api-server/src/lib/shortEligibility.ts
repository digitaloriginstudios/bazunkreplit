import { sql } from "drizzle-orm";

export const paidOrder = sql`o.status = 'delivered' AND o.delivered_at IS NOT NULL
  AND left(o.stripe_session_id, 8) = 'cs_live_' AND coalesce(o.refunded_total,0) = 0
  AND o.seller_email IS NOT NULL AND lower(o.buyer_email) <> lower(o.seller_email)`;
export const verifiedShort = sql`(s.kind = 'short' OR EXISTS (
  SELECT 1 FROM orders o JOIN users buyer ON buyer.id = s.author_id
  WHERE o.id = s.order_id AND lower(o.buyer_email) = lower(buyer.email) AND ${paidOrder}
))`;
