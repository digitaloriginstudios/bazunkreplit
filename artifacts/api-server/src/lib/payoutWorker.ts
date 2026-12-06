import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "./logger.js";
import { FEE_POLICY } from "./marketplaceFees.js";
import { validatedKey } from "../stripeEnvironment.js";
import { releaseOrderPayout } from "./orderSettlement.js";

export function startPayoutWorker(): void {
  let running = false;
  async function sweep() {
    if (running) return;
    try {
      if (!/^(sk|rk)_live_/.test(validatedKey(process.env))) return;
    } catch {
      return;
    }
    running = true;
    try {
      // Claim a bounded batch and lease retries across server instances.
      const candidates = await db.execute(sql`
        WITH ready AS (
          SELECT id FROM orders
          WHERE fee_policy=${FEE_POLICY} AND stripe_session_id IS NOT NULL
            AND (payout_retry_at IS NULL OR payout_retry_at<=now())
            AND ((status='delivered' AND delivered_at<=now()-interval '168 hours'
                  AND stripe_transfer_id IS NULL AND payout_status IN ('awaiting_release','release_failed','refund_pending'))
              OR (stripe_transfer_id IS NOT NULL AND payout_status IN ('refund_pending','reversal_pending')))
          ORDER BY payout_retry_at NULLS FIRST,delivered_at,id LIMIT 20 FOR UPDATE SKIP LOCKED
        )
        UPDATE orders SET payout_retry_at=now()+interval '30 minutes'
        FROM ready WHERE orders.id=ready.id RETURNING orders.id
      `);
      for (const row of candidates.rows) {
        try {
          await releaseOrderPayout(String(row.id));
        } catch {
          await db.execute(sql`UPDATE orders SET payout_status='release_failed'
            WHERE id=${row.id} AND stripe_transfer_id IS NULL AND payout_status='awaiting_release'`);
          logger.warn({orderId:row.id},"Seller payout will be retried");
        }
      }
    } catch {
      logger.error("Seller payout sweep failed");
    } finally {
      running = false;
    }
  }
  void sweep();
  setInterval(() => void sweep(),60_000).unref();
}
