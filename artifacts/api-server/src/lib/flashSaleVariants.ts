export type FlashVariant = { sku: string; label: string; image: string | null; originalPrice: string; salePrice: string; quantity: number; supplierSku: string | null };
export function planFlashVariants(specs: Record<string, unknown>, currency: string, discount: number, selectedSkus?: readonly string[], quantity = 1): FlashVariant[] {
  if (!["GBP","USD"].includes(currency) || !Number.isInteger(discount) || discount < 1 || discount > 99 || !Number.isSafeInteger(quantity) || quantity < 1) throw new Error("Invalid flash sale settings");
  const imported = Array.isArray(specs.aliexpress_options) && specs.aliexpress_options.length > 0;
  const options = imported ? specs.aliexpress_options : specs.variants;
  if (!Array.isArray(options)) return [];
  const selected = selectedSkus ? new Set(selectedSkus) : null;
  const seen = new Set<string>();
  const result: FlashVariant[] = [];
  for (const option of options) {
    if (!option || typeof option !== "object") continue;
    const sku = typeof option.sku === "string" ? option.sku.trim() : "";
    if (!sku || (selected && !selected.has(sku))) continue;
    if (seen.has(sku)) throw new Error("Duplicate variation SKU");
    seen.add(sku);
    const stock = Number(option.quantity);
    const rawPrice = option.price;
    if (rawPrice == null || rawPrice === "") continue;
    const original = Math.round(Number(rawPrice) * 100);
    const sale = Math.round(original * (100 - discount) / 100);
    if (!Number.isSafeInteger(stock) || stock < quantity || !Number.isSafeInteger(original) || original > 999999999999 || sale < 1 || sale >= original) continue;
    result.push({sku, label: String(option.label || sku), image: typeof option.image === "string" && /^https:\/\//i.test(option.image) ? option.image : null, originalPrice: (original/100).toFixed(2), salePrice: (sale/100).toFixed(2), quantity, supplierSku: imported ? sku : null});
  }
  if (selected && result.length !== selected.size) throw new Error("One or more selected variations are unavailable or invalid");
  return result;
}
