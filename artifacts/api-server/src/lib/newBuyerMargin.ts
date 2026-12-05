import type { FeeUnit } from "./marketplaceFees.js";

/** GBP integer pence. Costs must be trusted, conservative upper bounds,
 * including processing, tax, delivery subsidy and risk reserves. */
export function newBuyerMargin(input: {
  units: readonly FeeUnit[];
  costUpperBoundMinor: number | null;
  eligible: boolean;
  requestedMinor?: number;
  retainedMinor?: number;
}) {
  const zero = { discountMinor: 0, sellerPayoutMinor: 0, retainedMarginMinor: null };
  const valid = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (!input.units.length || !input.units.every(u =>
    [u.priceMinor,u.sellerFeeMinor,u.sellerNetMinor,u.protectionMinor,u.deliveryMinor,u.buyerTotalMinor].every(valid) &&
    u.sellerNetMinor + u.sellerFeeMinor === u.priceMinor &&
    u.buyerTotalMinor === u.priceMinor + u.protectionMinor + u.deliveryMinor)) return zero;
  const subtotal = input.units.reduce((n,u)=>n+u.priceMinor,0);
  const sellerPayoutMinor = input.units.reduce((n,u)=>n+u.sellerNetMinor,0);
  // Do not count delivery or protection receipts as spendable commission.
  const commission = input.units.reduce((n,u)=>n+u.sellerFeeMinor,0);
  const total = input.units.reduce((n,u)=>n+u.buyerTotalMinor,0);
  const cost = input.costUpperBoundMinor;
  const requested = input.requestedMinor ?? 500;
  const retained = input.retainedMinor ?? 50;
  if (![subtotal,sellerPayoutMinor,commission,total,requested,retained].every(valid) || !valid(cost))
    return {...zero,sellerPayoutMinor};
  const margin = commission-cost;
  const discountMinor = input.eligible && subtotal>=3000
    ? Math.max(0,Math.min(500,requested,margin-Math.max(50,retained),total-sellerPayoutMinor))
    : 0;
  return {discountMinor,sellerPayoutMinor,retainedMarginMinor:margin-discountMinor};
}
