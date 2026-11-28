import { cataloguePrice, catalogueUsdRate } from "../lib/cataloguePriceSort.js";
import { featureEnabled } from "../lib/featureFlags.js";
import { Router } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAdmin } from "../middlewares/adminAuth.js";
import { randomUUID } from "crypto";
import { storage } from "../storage.js";
import { authenticatedSellerEmail } from "../lib/authenticatedSeller.js";

const router = Router();

const VALID_TYPES = ["standard", "lightning", "happy_hour", "weekend_mega", "category_event"];

async function restoreClosedVariationStock() {
  const ready=(await db.execute(sql`SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='flash_sale_variations' AND column_name='restored_at'`)).rows.length;
  if(!ready)return;
  await db.transaction(async tx=>{
    const candidates=(await tx.execute(sql`SELECT v.sale_id,v.variant_sku,v.source_listing_id FROM flash_sale_variations v JOIN flash_sales f ON f.id=v.sale_id WHERE v.restored_at IS NULL AND f.status IN ('ended','cancelled') ORDER BY v.source_listing_id,v.sale_id,v.variant_sku LIMIT 200`)).rows;
    for(const c of candidates){
      const source=(await tx.execute(sql`SELECT id,quantity,specifications FROM listings WHERE id=${c.source_listing_id} FOR UPDATE`)).rows[0];
      if(!source)continue;
      const sale=(await tx.execute(sql`SELECT status FROM flash_sales WHERE id=${c.sale_id} FOR UPDATE`)).rows[0];
      if(!sale || !["ended","cancelled"].includes(String(sale.status)))continue;
      const v=(await tx.execute(sql`SELECT * FROM flash_sale_variations WHERE sale_id=${c.sale_id} AND variant_sku=${c.variant_sku} AND restored_at IS NULL FOR UPDATE`)).rows[0];
      if(!v)continue;
      const reservations=(await tx.execute(sql`SELECT to_regclass('public.special_checkout_reservations') AS name`)).rows[0]?.name;
      if(reservations){
        const pending=(await tx.execute(sql`SELECT 1 FROM special_checkout_reservations WHERE source=${"flash:"+c.sale_id+":"+encodeURIComponent(String(c.variant_sku))} AND fulfilled_at IS NULL LIMIT 1`)).rows.length;
        if(pending)continue;
      }
      const units=Number(v.allocated_quantity)-Number(v.sold_quantity);
      if(units>0){
        let specs:any;
        try{specs=typeof source.specifications==="string"?JSON.parse(source.specifications):source.specifications;}catch{continue;}
        const key=Array.isArray(specs?.aliexpress_options)&&specs.aliexpress_options.length?"aliexpress_options":"variants";
        if(!Array.isArray(specs?.[key]))continue;
        const matches=specs[key].filter((o:any)=>String(o?.sku).trim()===String(v.variant_sku));
        if(matches.length!==1 || !Number.isSafeInteger(Number(matches[0].quantity)) || Number(matches[0].quantity)<0)continue;
        const options=specs[key].map((o:any)=>o===matches[0]?{...o,quantity:Number(o.quantity)+units}:o);
        await tx.execute(sql`UPDATE listings SET specifications=${JSON.stringify({...specs,[key]:options})},quantity=quantity+${units},updated_at=NOW() WHERE id=${source.id}`);
      }
      await tx.execute(sql`UPDATE flash_sale_variations SET restored_at=NOW() WHERE sale_id=${c.sale_id} AND variant_sku=${c.variant_sku}`);
    }
  });
}

async function syncStatuses() {
  await db.execute(sql`
    UPDATE flash_sales
    SET status = 'active', updated_at = NOW()
    WHERE status = 'upcoming' AND starts_at <= NOW()
  `);
  await db.execute(sql`
    UPDATE flash_sales
    SET status = 'ended', updated_at = NOW()
    WHERE status = 'active' AND ends_at <= NOW()
  `);
  await restoreClosedVariationStock();
}

router.get("/flash-sales", async (req, res) => {
  const { status = "active", category, sale_type, limit = "40", offset = "0" } = req.query as Record<string, string>;
  const comparablePrice = cataloguePrice(sql`sale_price`, sql`currency`, await catalogueUsdRate(req.query.sort));
  const sortOrders: Record<string, ReturnType<typeof sql>> = {price_asc:sql`${comparablePrice} ASC NULLS LAST, id ASC`,price_desc:sql`${comparablePrice} DESC NULLS LAST, id ASC`,newest:sql`created_at DESC,id ASC`,oldest:sql`created_at ASC,id ASC`,az:sql`LOWER(title) ASC,id ASC`,za:sql`LOWER(title) DESC,id ASC`,ending:sql`ends_at ASC,id ASC`,ending_latest:sql`ends_at DESC,id ASC`,discount:sql`discount_percent DESC,id ASC`};
  const order = sortOrders[String(req.query.sort)] || (status==="upcoming"?sql`starts_at ASC,id ASC`:sql`ends_at ASC,id ASC`);
  const lim = parseInt(limit);
  const off = parseInt(offset);

  const region = req.query.region;
  if (region !== undefined && region !== "uk" && region !== "us") {
    res.status(400).json({ error: "Invalid marketplace region; use uk or us" });
    return;
  }
  await syncStatuses();
  const regionClause = !(await featureEnabled("global_marketplace")) && (region === "uk" || region === "us")
    ? sql`marketplace_region = ${region}`
    : sql`TRUE`;
  let rows;
  if (status === "upcoming") {
    if (sale_type && sale_type !== "all") {
      rows = await db.execute(sql`SELECT * FROM flash_sales WHERE ${regionClause} AND NOT EXISTS (SELECT 1 FROM site_settings cv WHERE cv.value='false' AND cv.key='category_visible_' || COALESCE(category,'')) AND status = 'upcoming' AND sale_type = ${sale_type} ORDER BY ${order} LIMIT ${lim} OFFSET ${off}`);
    } else if (category && category !== "all") {
      rows = await db.execute(sql`SELECT * FROM flash_sales WHERE ${regionClause} AND NOT EXISTS (SELECT 1 FROM site_settings cv WHERE cv.value='false' AND cv.key='category_visible_' || COALESCE(category,'')) AND status = 'upcoming' AND category = ${category} ORDER BY ${order} LIMIT ${lim} OFFSET ${off}`);
    } else {
      rows = await db.execute(sql`SELECT * FROM flash_sales WHERE ${regionClause} AND NOT EXISTS (SELECT 1 FROM site_settings cv WHERE cv.value='false' AND cv.key='category_visible_' || COALESCE(category,'')) AND status = 'upcoming' ORDER BY ${order} LIMIT ${lim} OFFSET ${off}`);
    }
  } else {
    if (sale_type && sale_type !== "all" && category && category !== "all") {
      rows = await db.execute(sql`SELECT * FROM flash_sales WHERE ${regionClause} AND NOT EXISTS (SELECT 1 FROM site_settings cv WHERE cv.value='false' AND cv.key='category_visible_' || COALESCE(category,'')) AND status = ${status} AND sale_type = ${sale_type} AND category = ${category} ORDER BY ${order} LIMIT ${lim} OFFSET ${off}`);
    } else if (sale_type && sale_type !== "all") {
      rows = await db.execute(sql`SELECT * FROM flash_sales WHERE ${regionClause} AND NOT EXISTS (SELECT 1 FROM site_settings cv WHERE cv.value='false' AND cv.key='category_visible_' || COALESCE(category,'')) AND status = ${status} AND sale_type = ${sale_type} ORDER BY ${order} LIMIT ${lim} OFFSET ${off}`);
    } else if (category && category !== "all") {
      rows = await db.execute(sql`SELECT * FROM flash_sales WHERE ${regionClause} AND NOT EXISTS (SELECT 1 FROM site_settings cv WHERE cv.value='false' AND cv.key='category_visible_' || COALESCE(category,'')) AND status = ${status} AND category = ${category} ORDER BY ${order} LIMIT ${lim} OFFSET ${off}`);
    } else {
      rows = await db.execute(sql`SELECT * FROM flash_sales WHERE ${regionClause} AND NOT EXISTS (SELECT 1 FROM site_settings cv WHERE cv.value='false' AND cv.key='category_visible_' || COALESCE(category,'')) AND status = ${status} ORDER BY ${order} LIMIT ${lim} OFFSET ${off}`);
    }
  }
  res.json(rows.rows);
});

router.get("/flash-sales/my-sales", async (req, res) => {
  await syncStatuses();
  const email = await authenticatedSellerEmail(req, res);
  if (!email) return;
  const rows = await db.execute(sql`SELECT * FROM flash_sales WHERE seller_email = ${email} ORDER BY created_at DESC LIMIT 50`);
  res.json(rows.rows);
});


router.get("/flash-sales/:id/supplier-reviews",async(req,res)=>{
 const page=Number(req.query.page??1),rating=Number(req.query.rating??0);
 if(!Number.isSafeInteger(page)||page<1||page>10000||!Number.isInteger(rating)||rating<0||rating>5){res.status(400).json({error:"Invalid filters"});return;}
 try{
 const sort=String(req.query.sort??"newest"),variation=String(req.query.variation??"").slice(0,200);
 const order=sort==="oldest"?sql`r.reviewed_at ASC NULLS LAST,r.id ASC`:sort==="highest"?sql`r.rating DESC,r.id DESC`:sort==="lowest"?sql`r.rating ASC,r.id DESC`:sql`r.reviewed_at DESC NULLS LAST,r.id DESC`;
 const result=await db.execute(sql`SELECT r.id::text,r.rating,r.review_text,r.translated_text,r.original_language,r.variation_label,r.reviewed_at,(SELECT COALESCE(jsonb_agg(jsonb_build_object('type',m.media_type,'url',m.source_url)),'[]'::jsonb) FROM supplier_review_media m WHERE m.review_id=r.id AND m.publication_allowed AND m.source_url ~ '^https://([a-zA-Z0-9-]+[.])*(alicdn[.]com|aliexpress-media[.]com)/') AS media FROM listing_flash_sale_copies c JOIN supplier_review_listing_links l ON l.listing_id=c.listing_id JOIN supplier_reviews r USING(provider,external_product_id) WHERE c.sale_id=${req.params.id}  AND l.provider='aliexpress' AND r.publication_allowed AND r.moderation_status='approved' AND (${rating}=0 OR r.rating=${rating}) AND (${variation}='' OR r.variation_label=${variation}) ORDER BY ${order} LIMIT 21 OFFSET ${(page-1)*20}`);
 res.json({reviews:result.rows.slice(0,20),page,hasMore:result.rows.length>20});
 }catch{res.status(500).json({error:"Unable to load reviews"});}
});

router.get("/flash-sales/:id", async (req, res) => {
  await syncStatuses();
  const { id } = req.params;
  const result = await db.execute(sql`SELECT * FROM flash_sales WHERE NOT EXISTS (SELECT 1 FROM site_settings cv WHERE cv.value='false' AND cv.key='category_visible_' || COALESCE(category,'')) AND id = ${id}`);
  if (result.rows.length === 0) { res.status(404).json({ error: "Not found" }); return; }
  const exists=(await db.execute(sql`SELECT to_regclass('public.flash_sale_variations') AS name`)).rows[0]?.name;
  const variations=exists ? (await db.execute(sql`SELECT variant_sku,label,image,original_price,sale_price,currency,GREATEST(allocated_quantity-sold_quantity,0) AS available_quantity FROM flash_sale_variations WHERE sale_id=${id} ORDER BY label,variant_sku`)).rows : [];
  let supplierReviewSummary: unknown=null;
  let supplierReviews: unknown[]=[];
  try{
    const source=(await db.execute(sql`SELECT listing_id FROM listing_flash_sale_copies WHERE sale_id=${req.params.id} LIMIT 1`)).rows[0];
    if(source){
      supplierReviewSummary=(await db.execute(sql`SELECT s.rating,s.review_count FROM supplier_review_listing_links l JOIN supplier_review_summaries s USING(provider,external_product_id) WHERE l.listing_id=${source.listing_id} AND l.provider='aliexpress'`)).rows[0]??null;
      supplierReviews=(await db.execute(sql`SELECT r.id::text,r.rating,r.review_text,r.translated_text,r.original_language, (SELECT COALESCE(jsonb_agg(jsonb_build_object('type',m.media_type,'url',m.source_url) ORDER BY m.id),'[]'::jsonb) FROM supplier_review_media m WHERE m.review_id=r.id AND m.publication_allowed=true AND m.source_url ~ '^https://([a-zA-Z0-9-]+\\.)*(alicdn\\.com|aliexpress-media\\.com)/') AS media,r.variation_label,r.reviewed_at FROM supplier_review_listing_links l JOIN supplier_reviews r USING(provider,external_product_id) WHERE l.listing_id=${source.listing_id} AND l.provider='aliexpress' AND r.publication_allowed AND r.moderation_status='approved' ORDER BY r.reviewed_at DESC NULLS LAST,r.id DESC LIMIT 50`)).rows;
    }
  }catch{/* Optional review data must not block sale detail. */}
  res.json({supplierReviewSummary,supplierReviews,...result.rows[0],variations,variation_checkout_enabled:false});
});

router.post("/flash-sales", async (req, res) => {
  const sellerEmail = await authenticatedSellerEmail(req, res);
  if (!sellerEmail) return;
  const body = req.body as Record<string, unknown>;
  const marketplaceRegion = body.marketplaceRegion;
  if (marketplaceRegion !== "uk" && marketplaceRegion !== "us") { res.status(400).json({ error: "Choose UK or USA / Canada marketplace" }); return; }
  const { sellerName, title, description, image, category, originalPrice, salePrice, startsAt, endsAt, saleType = "standard" } = body as Record<string, string>;
  if (!sellerEmail || !sellerName || !title || !originalPrice || !salePrice || !startsAt || !endsAt) {
    res.status(400).json({ error: "sellerName, title, originalPrice, salePrice, startsAt, endsAt are required" });
    return;
  }
  const resolvedType = VALID_TYPES.includes(saleType) ? saleType : "standard";
  const op = parseFloat(originalPrice);
  const sp = parseFloat(salePrice);
  if (sp >= op) { res.status(400).json({ error: "Sale price must be less than original price" }); return; }
  if (new Date(endsAt) <= new Date(startsAt)) { res.status(400).json({ error: "End time must be after start time" }); return; }
  const discountPercent = Math.round(((op - sp) / op) * 100);
  const id = `FS-${randomUUID().slice(0, 8).toUpperCase()}`;
  const status = new Date(startsAt) <= new Date() ? "active" : "upcoming";
  await db.execute(sql`
    INSERT INTO flash_sales
      (id, seller_email, seller_name, title, description, image, category,
       original_price, sale_price, discount_percent, starts_at, ends_at, status, sale_type, marketplace_region, currency, created_at, updated_at)
    VALUES (
      ${id}, ${sellerEmail}, ${sellerName}, ${title}, ${description ?? null},
      ${image ?? null}, ${category ?? null},
      ${op}, ${sp}, ${discountPercent}, ${startsAt}, ${endsAt}, ${status}, ${resolvedType}, ${marketplaceRegion}, ${"GBP"}, NOW(), NOW()
    )
  `);
  storage.completeMilestone(sellerEmail, "first-flash-sale").catch((err) => {
    console.error("Failed to record first-flash-sale milestone:", err);
  });
  res.status(201).json({ id });
});

router.patch("/flash-sales/:id/cancel", async (req, res) => {
  const email = await authenticatedSellerEmail(req, res);
  if (!email) return;
  const { id } = req.params;
  const result = await db.execute(sql`SELECT * FROM flash_sales WHERE id = ${id}`);
  if (result.rows.length === 0) { res.status(404).json({ error: "Not found" }); return; }
  const sale = result.rows[0] as Record<string, unknown>;
  if (sale["seller_email"] !== email) { res.status(403).json({ error: "Forbidden" }); return; }
  await db.execute(sql`UPDATE flash_sales SET status = 'cancelled', updated_at = NOW() WHERE id = ${id}`);
  await restoreClosedVariationStock();
  res.json({ ok: true });
});

router.get("/admin/flash-sales", requireAdmin, async (req, res) => {
  await syncStatuses();
  const comparablePrice = cataloguePrice(sql`sale_price`, sql`currency`, await catalogueUsdRate(req.query.sort));
  const sortOrders: Record<string, ReturnType<typeof sql>> = {price_asc:sql`${comparablePrice} ASC NULLS LAST, id ASC`,price_desc:sql`${comparablePrice} DESC NULLS LAST, id ASC`,newest:sql`created_at DESC,id ASC`,oldest:sql`created_at ASC,id ASC`,az:sql`LOWER(title) ASC,id ASC`,za:sql`LOWER(title) DESC,id ASC`,ending:sql`ends_at ASC,id ASC`,ending_latest:sql`ends_at DESC,id ASC`,discount:sql`discount_percent DESC,id ASC`};
  const rows = await db.execute(sql`SELECT * FROM flash_sales ORDER BY ${sortOrders[String(req.query.sort)] || sortOrders.newest} LIMIT 200`);
  res.json(rows.rows);
});

router.patch("/admin/flash-sales/:id", requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { status } = req.body as Record<string, string>;
  const VALID = ["active", "upcoming", "ended", "cancelled"];
  if (!status || !VALID.includes(status)) { res.status(400).json({ error: "Valid status required" }); return; }
  await db.execute(sql`UPDATE flash_sales SET status = ${status}, updated_at = NOW() WHERE id = ${id}`);
  res.json({ ok: true });
});

export default router;
