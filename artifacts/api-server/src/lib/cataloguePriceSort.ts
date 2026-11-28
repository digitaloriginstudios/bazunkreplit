import { sql, type SQL } from "drizzle-orm";
import { convertPaymentAmount } from "../fxRates.js";

export async function catalogueUsdRate(sort: unknown): Promise<number | null> {
  if (!["price_asc","price_desc","price-asc","price-desc","price-lowest"].includes(String(sort))) return null;
  try { return await convertPaymentAmount(1,"USD","GBP"); }
  catch { return null; }
}

export function cataloguePrice(price: SQL, currency: SQL, usdRate: number | null, storedGbp: SQL = sql`NULL::numeric`): SQL {
  return sql`CASE WHEN UPPER(${currency})='GBP' THEN ${price}
    WHEN UPPER(${currency})='USD' THEN COALESCE(${price} * ${usdRate}::numeric, ${storedGbp})
    ELSE NULL END`;
}
