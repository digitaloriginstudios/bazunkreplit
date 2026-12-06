export const PAYOUT_HOLD_MS = 7 * 24 * 60 * 60 * 1000;
export function assertPayoutHoldElapsed(deliveredAt: unknown, now = Date.now()): void {
  const time = deliveredAt instanceof Date ? deliveredAt.getTime() : typeof deliveredAt === "string" ? Date.parse(deliveredAt) : NaN;
  if (!Number.isFinite(time) || !Number.isFinite(now) || now - time < PAYOUT_HOLD_MS) {
    throw new Error("Seller payout requires seven full days after recorded delivery.");
  }
}
