import { cataloguePrice, catalogueUsdRate } from "../lib/cataloguePriceSort.js";
import { categoryVisibility } from "../lib/listingVisibility.js";
import { listingShipping as globalListingShipping, shippingCountry as globalShippingCountry, shipsToCountry as globalShipsToCountry } from "../lib/listingShipping.js";
import { featureEnabled } from "../lib/featureFlags.js";
import { recordCreditEconomy } from "../lib/creditEconomy.js";
import { isBanned } from "../lib/banned.js";
import { Router } from "express";
import { clerkClient, getAuth } from "@clerk/express";
import { authenticatedSellerEmail } from "../lib/authenticatedSeller.js";
import { ensureTrustProofTables, auditProof } from "../lib/trustProof.js";
import { db, listingsTable, listingPromotionsTable } from "@workspace/db";
import { eq, desc, and, gt, sql, inArray } from "drizzle-orm";
import { toGbp } from "../fxRates.js";
import { storage } from "../storage.js";
import { refreshSellerMilestones } from "../lib/milestones.js";
import { sendSystemMessage } from "../lib/systemMessages.js";

import { awardReferralMilestone } from "../lib/referrals.js";
import { ensureListingVideoTables, listingVideoEmbed, listingVideoId } from "../lib/listingVideo.js";
import { getPromoConfig } from "../lib/promoConfig.js";

const router = Router();
let priceHistoryReady:Promise<void>|undefined;
function ensurePriceHistory(){if(!priceHistoryReady)priceHistoryReady=db.transaction(async tx=>{
await tx.execute(sql`SELECT pg_advisory_xact_lock(81273645)`);
await tx.execute(sql`CREATE TABLE IF NOT EXISTS listing_price_history(id BIGSERIAL PRIMARY KEY,listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,old_price NUMERIC,new_price NUMERIC NOT NULL,currency TEXT,changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
await tx.execute(sql`CREATE INDEX IF NOT EXISTS listing_price_history_latest ON listing_price_history(listing_id,changed_at DESC,id DESC)`);
await tx.execute(sql`CREATE OR REPLACE FUNCTION bazunk_record_listing_price() RETURNS trigger LANGUAGE plpgsql AS $ BEGIN IF TG_OP='INSERT' THEN INSERT INTO listing_price_history(listing_id,new_price,currency) VALUES(NEW.id,NEW.price::numeric,NEW.currency); ELSIF NEW.price IS DISTINCT FROM OLD.price OR NEW.currency IS DISTINCT FROM OLD.currency THEN INSERT INTO listing_price_history(listing_id,old_price,new_price,currency) VALUES(NEW.id,CASE WHEN NEW.currency IS NOT DISTINCT FROM OLD.currency THEN OLD.price::numeric ELSE NULL END,NEW.price::numeric,NEW.currency); END IF; RETURN NEW; END; $`);
await tx.execute(sql`DROP TRIGGER IF EXISTS bazunk_listing_price_history ON listings`);
await tx.execute(sql`CREATE TRIGGER bazunk_listing_price_history AFTER INSERT OR UPDATE OF price,currency ON listings FOR EACH ROW EXECUTE FUNCTION bazunk_record_listing_price()`);
await tx.execute(sql`INSERT INTO listing_price_history(listing_id,new_price,currency) SELECT l.id,l.price::numeric,l.currency FROM listings l WHERE l.price IS NOT NULL AND NOT EXISTS(SELECT 1 FROM listing_price_history h WHERE h.listing_id=l.id)`);
}).catch(e=>{priceHistoryReady=undefined;throw e;});return priceHistoryReady;}
void ensurePriceHistory().catch(e=>console.error("Price history initialization failed",e));
const latestPriceDrop=sql`(SELECT h.old_price FROM listing_price_history h WHERE h.listing_id=${listingsTable.id} ORDER BY h.changed_at DESC,h.id DESC LIMIT 1)`;

const listingMediaUrl=(value:unknown):unknown=>typeof value==="string"&&value.startsWith("/api/listing-media/")?"https://bazunk-api-ifqs.onrender.com"+value:value;
const normalizeListingMedia=<T extends Record<string,any>>(item:T):T=>({...item,image:listingMediaUrl(item.image)});


// Region is a browsing scope, not an account or permissions boundary.
function listingRegionFilter(region: unknown) {
  if (region !== "uk" && region !== "us") return undefined;
  // Explicit region wins. Older UK/US supplier imports have a verifiable
  // source-market identifier; store currency alone is never location evidence.
  // Unassigned Shopify and manually created listings remain out of regional
  // discovery until the seller/admin confirms their shipping market.
  const specs = sql`CASE WHEN COALESCE(${listingsTable.specifications}, '') ~ '^\\s*\\{' THEN ${listingsTable.specifications}::jsonb ELSE '{}'::jsonb END`;
  const source = sql`(${specs}->>'source')`;
  const explicit = sql`(${specs}->>'marketplace_region')`;
  const origins = region === "uk" ? ["eBay UK", "Amazon UK"] : ["eBay US", "Amazon US"];
  return sql`(${explicit} = ${region} OR (${explicit} IS NULL AND ${source} IN (${sql.join(origins.map(v => sql`${v}`), sql`, `)})))`;
}

function makePublicId(id: number): string {
  return `BZL-${id}`;
}

async function attachPromotions<T extends { id: number }>(rows: T[]): Promise<(T & { promotions: string[] })[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const now = new Date();

  // If listing_promotions is missing or the query fails for any reason,
  // fall back to showing listings with no promotions rather than letting
  // the failure take down the whole listings grid.
  let promos: { listingId: number; type: string }[] = [];
  try {
    promos = await db
      .select({ listingId: listingPromotionsTable.listingId, type: listingPromotionsTable.type })
      .from(listingPromotionsTable)
      .where(
        and(
          gt(listingPromotionsTable.expiresAt, now),
          inArray(listingPromotionsTable.listingId, ids)
        )
      );
  } catch (err) {
    console.error("attachPromotions: listing_promotions query failed, continuing without promotions:", err);
  }

  const promoMap = new Map<number, string[]>();
  for (const p of promos) {
    if (!promoMap.has(p.listingId)) promoMap.set(p.listingId, []);
    promoMap.get(p.listingId)!.push(p.type);
  }
  return rows.map((r) => ({ ...r, promotions: promoMap.get(r.id) ?? [] }));
}

function promoRank(promotions: string[]): number {
  if (promotions.includes("homepage-spotlight") || promotions.includes("spotlight")) return 4;
  if (promotions.includes("premium-placement")) return 3;
  if (promotions.includes("featured-badge") || promotions.includes("featured")) return 2;
  if (promotions.includes("visibility-boost") || promotions.includes("move-to-top") || promotions.includes("flash")) return 1;
  return 0;
}

// Lightweight, region-aware autocomplete. Uses the same visibility rules as browse.
router.get("/listings/search-suggestions", async (req, res) => {
  try {
    const q = String(req.query.q ?? "").trim().slice(0, 80);
    if (q.length < 2) { res.json({ suggestions: [] }); return; }
    if (req.query.region !== undefined && !["uk", "us"].includes(String(req.query.region))) {
      res.status(400).json({ error: "Invalid region" }); return;
    }
    const visible = await categoryVisibility();
    const region = listingRegionFilter(await featureEnabled("global_marketplace") ? undefined : req.query.region);
    const rows = await db.select({ title: listingsTable.title })
      .from(listingsTable)
      .where(and(eq(listingsTable.status, "active"), visible, region,
        sql`STRPOS(LOWER(${listingsTable.title}), ${q.toLowerCase()}) > 0`))
      .groupBy(listingsTable.title)
      .orderBy(sql`CASE WHEN LOWER(${listingsTable.title}) LIKE ${q.toLowerCase() + "%"} THEN 0 ELSE 1 END`, listingsTable.title)
      .limit(8);
    res.setHeader("Cache-Control", "public, max-age=30");
    // Keep suggestions limited to visible, active listings in the selected region.
    // For misspellings, PostgreSQL pg_trgm provides ranked alternatives without
    // changing the exact-match browse results or disclosing hidden listings.
    let suggestions = rows.map(r => r.title);
    if (suggestions.length === 0 && q.length >= 3) {
      try {
        const fuzzy = await db.execute(sql`
          SELECT DISTINCT l.title, similarity(LOWER(l.title), ${q.toLowerCase()}) AS score
          FROM listings l
          WHERE l.status = 'active'
            AND similarity(LOWER(l.title), ${q.toLowerCase()}) >= 0.3
          ORDER BY score DESC, l.title ASC LIMIT 5
        `);
        // Do not serve unscoped suggestions: fuzzy results must also pass the
        // existing category and marketplace-region visibility filters.
        const candidates = fuzzy.rows.map(r => String(r.title));
        if (candidates.length) {
          const safe = await db.select({ title: listingsTable.title }).from(listingsTable)
            .where(and(eq(listingsTable.status, "active"), visible, region,
              sql`${listingsTable.title} IN (${sql.join(candidates.map(t => sql`${t}`), sql`, `)})`))
            .groupBy(listingsTable.title).limit(5);
          const allowed = new Set(safe.map(r => r.title));
          suggestions = candidates.filter(t => allowed.has(t));
        }
      } catch (error) {
        // pg_trgm may not yet be installed; exact-match autocomplete still works.
        console.warn("Typo suggestions unavailable", error);
      }
    }
    res.json({ suggestions });
  } catch (err) {
    console.error("Search suggestions failed", err);
    res.status(500).json({ error: "Search suggestions unavailable" });
  }
});

router.get("/listings", async (req, res) => {
  try {
    if (req.query.region !== undefined && req.query.region !== "uk" && req.query.region !== "us") {
      res.status(400).json({ error: "Invalid marketplace region; use uk or us" });
      return;
    }
    const { category, sub, subsub, sellerEmail, limit = "40", offset = "0", ids, q, conditions, categories, subcategories, thirdLevels, minPrice, maxPrice, sort, shipFrom, shipTo, freeShipping, listedWithin, collection } = req.query as Record<string, string>;

    if (ids) {
      const regionalVisibility = listingRegionFilter(await featureEnabled("global_marketplace") ? undefined : req.query.region);
      const idList = ids.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => !isNaN(n));
      if (idList.length === 0) { res.json([]); return; }
      const visible = await categoryVisibility();
      const rows = await db.select().from(listingsTable).where(and(inArray(listingsTable.id, idList), eq(listingsTable.status, "active"), visible, regionalVisibility));
      res.json(rows.map(normalizeListingMedia));
      return;
    }

    const visible = await categoryVisibility();
    const parsedLimit = Math.min(isNaN(parseInt(limit)) ? 40 : parseInt(limit), 100);
    const parsedOffset = isNaN(parseInt(offset)) ? 0 : parseInt(offset);
    const regionalVisibility = listingRegionFilter(await featureEnabled("global_marketplace") ? undefined : req.query.region);

    // Apply browsing criteria before LIMIT/OFFSET, across the complete database.
    const clauses: any[] = [visible, regionalVisibility, eq(listingsTable.status, "active")];
    const deliveryMode=String(req.query.deliveryMode??"");
    if (deliveryMode) {
      const destination=String(req.query.destination??"").toUpperCase();
      if (!globalShippingCountry(destination)||!["domestic","international","ships-to-me"].includes(deliveryMode)) {res.status(400).json({error:"Invalid delivery filter"});return;}
      const candidates=(await db.execute(sql`SELECT id,ship_origin,ship_zone,CASE WHEN NULLIF(ship_origin,'') IS NULL OR NULLIF(ship_zone,'') IS NULL THEN specifications ELSE NULL END AS specifications FROM listings WHERE status='active' AND (NULLIF(ship_zone,'') IS NOT NULL OR specifications ILIKE '%ships_to%')`)).rows;
      const eligible=candidates.filter(row=>{
        const shipping=globalListingShipping(row.ship_origin,row.ship_zone,null,row.specifications);
        const origin=globalShippingCountry(shipping.shipOrigin);
        if(!globalShipsToCountry(shipping.shipZone,origin,destination))return false;
        return deliveryMode==="ships-to-me" || (origin!==null && (deliveryMode==="domestic"?origin===destination:origin!==destination));
      }).map(row=>Number(row.id));
      clauses.push(eligible.length?sql`${listingsTable.id} = ANY(${"{" + eligible.join(",") + "}"}::int[])`:sql`FALSE`);
    }
    // Apply collection criteria in SQL before pagination.
    if (collection === "under-5" || collection === "under-10") clauses.push(sql`${listingsTable.priceGbp}::numeric < ${collection==="under-5"?5:10}`);
    if (collection === "free-delivery") clauses.push(sql`${listingsTable.shippingPrice} IS NOT NULL AND ${listingsTable.shippingPrice}::numeric = 0`);
    if (collection === "new-arrivals") clauses.push(sql`${listingsTable.createdAt} >= NOW() - INTERVAL '7 days'`);
    if (collection === "christmas") clauses.push(sql`LOWER(${listingsTable.title} || ' ' || COALESCE(${listingsTable.tags},'')) ~ 'christmas|festive|stocking filler|xmas|advent'`);
    if (collection === "gift-finder") clauses.push(sql`LOWER(${listingsTable.title} || ' ' || COALESCE(${listingsTable.tags},'')) ~ 'gift|present|hamper|gift set'`);
    if (collection === "local") { const place=String(req.query.place||"").trim().slice(0,100); clauses.push(place?sql`STRPOS(LOWER(COALESCE(${listingsTable.shipOriginOther},'')),LOWER(${place}))>0`:sql`FALSE`); }
    if (collection === "price-drops") { await ensurePriceHistory(); clauses.push(sql`EXISTS (SELECT 1 FROM (SELECT h.* FROM listing_price_history h WHERE h.listing_id=${listingsTable.id} ORDER BY h.changed_at DESC,h.id DESC LIMIT 1) h WHERE h.old_price>h.new_price AND h.new_price=${listingsTable.price}::numeric AND h.currency IS NOT DISTINCT FROM ${listingsTable.currency} AND h.changed_at>=NOW()-INTERVAL '30 days')`); }

    if (collection === "eco") clauses.push(sql`(COALESCE(${listingsTable.tags}, '') ILIKE '%eco-friendly%' OR ${listingsTable.category} = 'eco-friendly')`);
    if (collection === "deals") clauses.push(sql`EXISTS (SELECT 1 FROM ${listingPromotionsTable} lp WHERE lp.listing_id = ${listingsTable.id} AND lp.expires_at > NOW() AND lp.type IN ('homepage-spotlight','spotlight','premium-placement','featured-badge','featured','visibility-boost','move-to-top','flash'))`);
    if (sellerEmail) clauses.push(sql`LOWER(${listingsTable.sellerEmail}) = LOWER(${sellerEmail})`);
    if (q?.trim()) {
      const term = q.trim().slice(0, 150).toLowerCase();
      clauses.push(sql`(STRPOS(LOWER(${listingsTable.title}), ${term}) > 0 OR STRPOS(LOWER(${listingsTable.category}), ${term}) > 0)`);
    }
    const csv = (value?: string) => value?.split(",").map(x => x.trim()).filter(Boolean).slice(0, 30) ?? [];
    const categoryValues = csv(categories).length ? csv(categories) : category && category !== "all" ? [category] : [];
    const subValues = csv(subcategories).length ? csv(subcategories) : sub ? [sub] : [];
    const thirdValues = csv(thirdLevels).length ? csv(thirdLevels) : subsub ? [subsub] : [];
    if (categoryValues.length) clauses.push(sql`LOWER(${listingsTable.category}) IN (${sql.join(categoryValues.map(x=>sql`${x.toLowerCase()}`),sql`, `)})`);
    if (subValues.length) clauses.push(sql`LOWER(${listingsTable.subcategory}) IN (${sql.join(subValues.map(x=>sql`${x.toLowerCase()}`),sql`, `)})`);
    if (thirdValues.length) clauses.push(inArray(listingsTable.subsubcategory, thirdValues));
    const conditionValues = csv(conditions);

    if (minPrice && Number.isFinite(Number(minPrice))) clauses.push(sql`${listingsTable.price}::numeric >= ${Number(minPrice)}`);
    if (maxPrice && Number.isFinite(Number(maxPrice))) clauses.push(sql`${listingsTable.price}::numeric <= ${Number(maxPrice)}`);
    const shippingOrigins = csv(shipFrom);
    if (shippingOrigins.length) clauses.push(inArray(listingsTable.shipOrigin, shippingOrigins));
    const shippingZones = csv(shipTo);
    if (shippingZones.length) clauses.push(sql`(${sql.join(shippingZones.map(z => sql`${listingsTable.shipZone} ILIKE ${"%" + z + "%"}`), sql` OR `)})`);
    if (freeShipping === "true") clauses.push(sql`COALESCE(${listingsTable.shippingPrice}::numeric, 0) = 0`);
    const days = listedWithin === "today" ? 1 : listedWithin === "week" ? 7 : listedWithin === "month" ? 30 : null;
    if (days) clauses.push(sql`${listingsTable.createdAt} >= NOW() - ${days} * INTERVAL '1 day'`);
    if (req.query.verifiedOnly === "true") {
      clauses.push(sql`EXISTS (SELECT 1 FROM users WHERE LOWER(email) = LOWER(${listingsTable.sellerEmail}) AND verification_status = 'verified')`);
    }
    const minRating = Number(req.query.minRating);
    if (minRating >= 1 && minRating <= 5) {
      clauses.push(sql`LOWER(${listingsTable.sellerEmail}) IN (
        SELECT LOWER(reviewee_email) FROM reviews WHERE role = 'buyer_to_seller'
          AND removed_at IS NULL AND deleted_by_reviewer_at IS NULL
        GROUP BY LOWER(reviewee_email) HAVING ROUND(AVG(rating)::numeric, 2) >= ${minRating}
      )`);
    }
    const baseFilters = and(...clauses);
    const filters = and(baseFilters, conditionValues.length ? inArray(listingsTable.condition, conditionValues) : undefined);
    const usdRate = await catalogueUsdRate(sort);
    const comparablePrice = cataloguePrice(sql`${listingsTable.price}`, sql`${listingsTable.currency}`, usdRate, sql`${listingsTable.priceGbp}`);
    const ordering = collection === "trending" && (!sort || sort === "newest") ? sql`COALESCE(${listingsTable.views},0) + 3 * COALESCE(${listingsTable.watchers},0) DESC` : sort === "price-asc" || sort === "price-lowest" ? sql`${comparablePrice} ASC NULLS LAST`
      : sort === "price-desc" ? sql`${comparablePrice} DESC NULLS LAST`
      : sort === "oldest" ? sql`${listingsTable.createdAt} ASC` : sort === "az" ? sql`LOWER(${listingsTable.title}) ASC` : sort === "za" ? sql`LOWER(${listingsTable.title}) DESC` : sort === "views" ? sql`${listingsTable.views} DESC` : desc(listingsTable.createdAt);

    // Browse/list views only need card fields. Avoid sending large description, tags,
    // specifications and other detail-only columns for every listing.
    const pageQuery = db
      .select({
        id: listingsTable.id,
        publicId: listingsTable.publicId,
        title: listingsTable.title,
        price: listingsTable.price,
        category: listingsTable.category,
        subcategory: listingsTable.subcategory,
        subsubcategory: listingsTable.subsubcategory,
        condition: listingsTable.condition,
        image: listingsTable.image,
        views: listingsTable.views,
        watchers: listingsTable.watchers,
        status: listingsTable.status,
        sellerEmail: listingsTable.sellerEmail,
        sellerName: listingsTable.sellerName,
        sellerUsername: listingsTable.sellerUsername,
        extraCategories: listingsTable.extraCategories,
        ecoFriendly: sql<boolean>`COALESCE(${listingsTable.tags}, '') ILIKE '%eco-friendly%'`,
        currency: listingsTable.currency,
        marketplaceRegion: sql<string | null>`CASE WHEN COALESCE(${listingsTable.specifications}, '') ~ '^\\s*\\{' THEN ${listingsTable.specifications}::jsonb->>'marketplace_region' ELSE NULL END`,
        priceGbp: listingsTable.priceGbp,
        previousPrice: collection==="price-drops"?latestPriceDrop:sql`NULL`,
        createdAt: listingsTable.createdAt,
      })
      .from(listingsTable)
      .where(filters)
      .orderBy(ordering, desc(listingsTable.id))
      .limit(parsedLimit)
      .offset(parsedOffset);

    const includeTotals = req.query.includeTotals === "true";
    const [rows, byCondition] = await Promise.all([
      pageQuery,
      includeTotals
        ? db.select({ condition: listingsTable.condition, total: sql<number>`COUNT(*)`.mapWith(Number) })
          .from(listingsTable).where(baseFilters).groupBy(listingsTable.condition)
        : Promise.resolve<{ condition: string; total: number }[]>([]),
    ]);
    const withPromos = await attachPromotions(rows);
    if (!collection && !includeTotals) withPromos.sort((a, b) => promoRank(b.promotions) - promoRank(a.promotions));
    // Public browse cards change relatively infrequently; a tiny cache removes repeated
    // database work while keeping new/edited listings fresh within seconds.
    res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=45");
    const listings = withPromos.map(normalizeListingMedia);
    if (includeTotals) {
      const conditionCounts = Object.fromEntries(byCondition.map(row => [row.condition, row.total]));
      const total = byCondition.reduce((sum, row) =>
        sum + (!conditionValues.length || conditionValues.includes(row.condition) ? row.total : 0), 0);
      res.json({ listings, total, conditionCounts });
    } else {
      res.json(listings);
    }
  } catch (err) {
    console.error("Error fetching listings:", err);
    res.status(500).json({ error: "internal_server_error", message: String(err) });
  }
});

router.get("/listings/category-counts", async (req, res) => {
  try {
    if (req.query.region !== undefined && req.query.region !== "uk" && req.query.region !== "us") {
      res.status(400).json({ error: "Invalid marketplace region; use uk or us" });
      return;
    }
    res.setHeader("Cache-Control", "public, max-age=120");
    const regionFilter = listingRegionFilter(await featureEnabled("global_marketplace") ? undefined : req.query.region);
    const demoVisibility = await categoryVisibility();
    const rows = await db.execute(sql`
      SELECT category, subcategory, COUNT(*)::int AS count
      FROM listings
      WHERE status = 'active' AND ${regionFilter ?? sql`TRUE`} AND ${demoVisibility} AND NOT EXISTS (SELECT 1 FROM site_settings cv WHERE cv.value='false' AND (cv.key='category_visible_' || listings.category OR cv.key='category_visible_' || listings.category || '__' || COALESCE(listings.subcategory,'')))
      GROUP BY category, subcategory
    `);
    res.json(rows.rows.map(normalizeListingMedia));
  } catch (err) {
    console.error("Error fetching category counts:", err);
    res.status(500).json({ error: "internal_server_error", message: String(err) });
  }
});

router.get("/listings/spotlight", async (req, res) => {
  try {
    if (req.query.region !== undefined && req.query.region !== "uk" && req.query.region !== "us") {
      res.status(400).json({ error: "Invalid marketplace region; use uk or us" });
      return;
    }
    const visible = await categoryVisibility();
    const regionFilter = listingRegionFilter(await featureEnabled("global_marketplace") ? undefined : req.query.region);
    const now = new Date();
    const spotlightTypes = ["homepage-spotlight", "spotlight", "featured-badge", "featured", "premium-placement"];

    const promos = await db
      .select({ listingId: listingPromotionsTable.listingId })
      .from(listingPromotionsTable)
      .where(
        and(
          gt(listingPromotionsTable.expiresAt, now),
          inArray(listingPromotionsTable.type, spotlightTypes)
        )
      )
      .limit(100);

    if (promos.length === 0) { res.json([]); return; }
    const ids = [...new Set(promos.map(p => p.listingId))];
    const rows = await db.select().from(listingsTable).where(
      and(visible,regionFilter,eq(listingsTable.status, "active"), inArray(listingsTable.id, ids))
    );
    const withPromos = await attachPromotions(rows);
    withPromos.sort((a, b) => promoRank(b.promotions) - promoRank(a.promotions));
    res.json(withPromos.map(normalizeListingMedia));
  } catch (err) {
    console.error("Error fetching spotlight listings:", err);
    res.status(500).json({ error: "internal_server_error", message: String(err) });
  }
});

router.get("/listings/mine", async (req, res) => {
  try {
    const email = await authenticatedSellerEmail(req, res);
    if (!email) return;
    if (req.query.email && String(req.query.email).trim().toLowerCase() !== email) {
      res.status(403).json({ error: "Seller account mismatch" }); return;
    }

    // Prevent 304 Caching Issues on newly posted items
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    // Keep the dashboard query limited to columns that exist in the production
    // listings table. Selecting the entire Drizzle model can fail when newly
    // modelled columns have not yet been migrated in production.
    const rows = await db
      .select({
        id: listingsTable.id,
        publicId: listingsTable.publicId,
        title: listingsTable.title,
        price: listingsTable.price,
        category: listingsTable.category,
        subcategory: listingsTable.subcategory,
        subsubcategory: listingsTable.subsubcategory,
        quantity: listingsTable.quantity,
        shippingPrice: listingsTable.shippingPrice,
        carrier: listingsTable.carrier,
        description: listingsTable.description,
        condition: listingsTable.condition,
        image: listingsTable.image,
        views: listingsTable.views,
        watchers: listingsTable.watchers,
        status: listingsTable.status,
        sellerEmail: listingsTable.sellerEmail,
        sellerName: listingsTable.sellerName,
        sellerUsername: listingsTable.sellerUsername,
        tags: listingsTable.tags,
        extraCategories: listingsTable.extraCategories,
        specifications: listingsTable.specifications,
        currency: listingsTable.currency,
        priceGbp: listingsTable.priceGbp,
        createdAt: listingsTable.createdAt,
        updatedAt: listingsTable.updatedAt,
      })
      .from(listingsTable)
      .where(sql`LOWER(${listingsTable.sellerEmail}) = LOWER(${email})`)
      .orderBy(desc(listingsTable.createdAt))
      .limit(100);
    const withPromos = await attachPromotions(rows);
    res.json(withPromos.map(normalizeListingMedia));
  } catch (err) {
    console.error("Error fetching my listings:", err);
    res.status(500).json({ error: "internal_server_error", message: String(err) });
  }
});


// Public SEO inventory: never expose seller emails or hidden/demo listings.
router.get("/seo/products",async(req,res)=>{
 try{
 const visible=await categoryVisibility();
 const after=Math.max(0,Math.floor(Number(req.query.after)||0));
 const rows=await db.select({id:listingsTable.id,publicId:listingsTable.publicId,title:listingsTable.title,description:listingsTable.description,price:listingsTable.price,currency:listingsTable.currency,image:listingsTable.image,condition:listingsTable.condition,updatedAt:listingsTable.updatedAt,sellerName:listingsTable.sellerName}).from(listingsTable).where(and(visible,eq(listingsTable.status,"active"),gt(listingsTable.id,after),sql`NOT EXISTS(SELECT 1 FROM demo_listing_registry d WHERE d.listing_id=${listingsTable.id})`)).orderBy(listingsTable.id).limit(500);
 res.setHeader("Cache-Control","public, max-age=60");res.json(rows.map(normalizeListingMedia));
 }catch(e){console.error("SEO inventory",e);res.status(503).json({error:"SEO inventory unavailable"});}
});
router.get("/seo/product-sitemap.xml",async(req,res)=>{
 try{
 const visible=await categoryVisibility();
 const rows=await db.select({id:listingsTable.id,publicId:listingsTable.publicId,updatedAt:listingsTable.updatedAt}).from(listingsTable).where(and(visible,eq(listingsTable.status,"active"),sql`NOT EXISTS(SELECT 1 FROM demo_listing_registry d WHERE d.listing_id=${listingsTable.id})`)).orderBy(listingsTable.id).limit(50000);
 const xml=rows.map(x=>"<url><loc>https://www.bazunk.com/listing/"+encodeURIComponent(String(x.publicId||x.id))+"</loc>"+(x.updatedAt?"<lastmod>"+new Date(x.updatedAt).toISOString()+"</lastmod>":"")+"</url>").join("");
 res.type("application/xml").set("Cache-Control","public, max-age=300").send('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+xml+'</urlset>');
 }catch(e){console.error("SEO sitemap",e);res.status(503).send("Sitemap unavailable");}
});


router.get("/listings/:id/supplier-reviews",async(req,res)=>{
 const id=String(req.params.id),page=Number(req.query.page??1),rating=Number(req.query.rating??0);
 if(!Number.isSafeInteger(page)||page<1||page>10000||!Number.isInteger(rating)||rating<0||rating>5){res.status(400).json({error:"Invalid review filters"});return;}
 try{
 const visibility=await categoryVisibility();
 const rows=await db.select({id:listingsTable.id}).from(listingsTable).where(and(sql`(public_url_token=${id} OR public_id=${id} OR id::text=${id})`,eq(listingsTable.status,"active"),visibility)).limit(1);
 if(!rows.length){res.status(404).json({error:"Listing unavailable"});return;}
 const sort=String(req.query.sort??"newest");
 const order=sort==="oldest"?sql`r.reviewed_at ASC NULLS LAST,r.id ASC`:sort==="highest"?sql`r.rating DESC,r.id DESC`:sort==="lowest"?sql`r.rating ASC,r.id DESC`:sql`r.reviewed_at DESC NULLS LAST,r.id DESC`;
 const variation=String(req.query.variation??"").slice(0,200);
 const result=await db.execute(sql`SELECT r.id::text,r.rating,r.review_text,r.translated_text,r.original_language,r.variation_label,r.reviewed_at,(SELECT COALESCE(jsonb_agg(jsonb_build_object('type',m.media_type,'url',m.source_url) ORDER BY m.id),'[]'::jsonb) FROM supplier_review_media m WHERE m.review_id=r.id AND m.publication_allowed AND m.source_url ~ '^https://([a-zA-Z0-9-]+\\.)*(alicdn\\.com|aliexpress-media\\.com)/') AS media FROM supplier_review_listing_links l JOIN supplier_reviews r USING(provider,external_product_id) WHERE l.listing_id=${rows[0].id} AND l.provider='aliexpress' AND r.publication_allowed AND r.moderation_status='approved' AND (${rating}=0 OR r.rating=${rating}) AND (${variation}='' OR r.variation_label=${variation}) ORDER BY ${order} LIMIT 21 OFFSET ${(page-1)*20}`);
 res.json({reviews:result.rows.slice(0,20),page,hasMore:result.rows.length>20});
 }catch{res.status(500).json({error:"Unable to load reviews"});}
});

router.get("/listings/:id", async (req, res) => {
  try {
    const rawId = decodeURIComponent(req.params.id).trim();
    let row;
    // Public IDs can begin with digits, so always try the exact public ID first.
    // Only fall back to the numeric primary key when the whole route segment is numeric.
    [row] = await db.select({
      id: listingsTable.id, publicId: listingsTable.publicId, title: listingsTable.title,
      price: listingsTable.price, category: listingsTable.category, subcategory: listingsTable.subcategory,
      description: listingsTable.description, condition: listingsTable.condition, image: listingsTable.image,
      views: listingsTable.views, watchers: listingsTable.watchers, status: listingsTable.status,
      sellerEmail: listingsTable.sellerEmail, sellerName: listingsTable.sellerName, sellerUsername: listingsTable.sellerUsername,
      tags: listingsTable.tags, extraCategories: listingsTable.extraCategories, specifications: listingsTable.specifications,
      currency: listingsTable.currency, priceGbp: listingsTable.priceGbp,
      shipOrigin: listingsTable.shipOrigin, shipOriginOther: listingsTable.shipOriginOther, shipZone: listingsTable.shipZone,
      carrier: listingsTable.carrier, shippingPrice: listingsTable.shippingPrice, handlingCharge: listingsTable.handlingCharge, quantity: listingsTable.quantity, sku: listingsTable.sku,
      createdAt: listingsTable.createdAt, updatedAt: listingsTable.updatedAt,
    }).from(listingsTable).where(sql`public_url_token = ${rawId} OR public_id = ${rawId}`).limit(1);
    if (!row && /^\\d+$/.test(rawId)) {
      [row] = await db.select({
      id: listingsTable.id, publicId: listingsTable.publicId, title: listingsTable.title,
      price: listingsTable.price, category: listingsTable.category, subcategory: listingsTable.subcategory,
      description: listingsTable.description, condition: listingsTable.condition, image: listingsTable.image,
      views: listingsTable.views, watchers: listingsTable.watchers, status: listingsTable.status,
      sellerEmail: listingsTable.sellerEmail, sellerName: listingsTable.sellerName, sellerUsername: listingsTable.sellerUsername,
      tags: listingsTable.tags, extraCategories: listingsTable.extraCategories, specifications: listingsTable.specifications,
      currency: listingsTable.currency, priceGbp: listingsTable.priceGbp,
      shipOrigin: listingsTable.shipOrigin, shipOriginOther: listingsTable.shipOriginOther, shipZone: listingsTable.shipZone,
      carrier: listingsTable.carrier, shippingPrice: listingsTable.shippingPrice, handlingCharge: listingsTable.handlingCharge, quantity: listingsTable.quantity, sku: listingsTable.sku,
      createdAt: listingsTable.createdAt, updatedAt: listingsTable.updatedAt,
    }).from(listingsTable).where(eq(listingsTable.id, Number(rawId))).limit(1);
    }
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    const visibility = await categoryVisibility();
    const publicRow = await db.select({id:listingsTable.id}).from(listingsTable).where(and(eq(listingsTable.id,row.id),visibility)).limit(1);
    if (!publicRow.length) { res.status(404).json({ error: "Listing temporarily unavailable" }); return; }
    if (row.status !== "active") {
      const viewer = await authenticatedSellerEmail(req, res);
      if (!viewer) return;
      if (viewer !== String(row.sellerEmail).toLowerCase()) { res.status(404).json({ error: "not found" }); return; }
    }
    const [withPromo] = await attachPromotions([row]);

    let sellerVerified = false;
    try {
      const verResult = await db.execute(sql`
        SELECT verification_status FROM users WHERE email = ${row.sellerEmail}
      `);
      sellerVerified = verResult.rows[0]?.verification_status === "verified";
    } catch (err) {
      console.error("Error checking seller verification, defaulting to unverified:", err);
    }

    const tokenResult=await db.execute(sql`SELECT public_url_token FROM listings WHERE id=${row.id}`);
    let aliExpressOptions: unknown[] = [];
    let supplier: {aliexpress_id?: string; aliexpress_sku?: string; marketplace_region?: string} = {};
    try { supplier = JSON.parse(row.specifications || "{}") || {}; } catch { /* Ignore non-JSON legacy data. */ }
    if (supplier.aliexpress_id && supplier.aliexpress_sku) {
      aliExpressOptions = (await db.execute(sql`
        SELECT public_url_token AS token, quantity,
          specs->>'aliexpress_option' AS label
        FROM (
          SELECT public_url_token, quantity, id,
            CASE WHEN COALESCE(specifications,'') ~ '^\\s*\\{' THEN specifications::jsonb ELSE '{}'::jsonb END AS specs
          FROM listings WHERE seller_email = ${row.sellerEmail} AND status = 'active' AND public_url_token IS NOT NULL
        ) AS options
        WHERE specs->>'aliexpress_id' = ${supplier.aliexpress_id}
          AND specs->>'marketplace_region' = ${supplier.marketplace_region ?? "uk"}
          AND specs->>'aliexpress_sku' IS NOT NULL
        ORDER BY id LIMIT 200
      `)).rows;
    }
    let supplierReviewSummary: unknown = null;
    let supplierReviews: unknown[] = [];
    try {
      if(row.status==="active"){
        supplierReviewSummary=(await db.execute(sql`SELECT s.rating,s.review_count,s.fetched_at FROM supplier_review_listing_links l JOIN supplier_review_summaries s USING(provider,external_product_id) WHERE l.listing_id=${row.id} AND l.provider='aliexpress'`)).rows[0]??null;
        supplierReviews=(await db.execute(sql`SELECT r.id::text,r.rating,r.review_text,r.translated_text,r.original_language, (SELECT COALESCE(jsonb_agg(jsonb_build_object('type',m.media_type,'url',m.source_url) ORDER BY m.id),'[]'::jsonb) FROM supplier_review_media m WHERE m.review_id=r.id AND m.publication_allowed=true AND m.source_url ~ '^https://([a-zA-Z0-9-]+\\.)*(alicdn\\.com|aliexpress-media\\.com)/') AS media,r.reviewer_alias,r.variation_label,r.reviewed_at FROM supplier_review_listing_links l JOIN supplier_reviews r USING(provider,external_product_id) WHERE l.listing_id=${row.id} AND l.provider='aliexpress' AND r.publication_allowed=true AND r.moderation_status='approved' ORDER BY r.reviewed_at DESC NULLS LAST,r.id DESC LIMIT 50`)).rows;
      }
    }catch{/* Reviews must not prevent listing display. */}
    res.json(normalizeListingMedia({ ...withPromo, supplierReviewSummary, supplierReviews, aliExpressOptions, publicUrlToken:tokenResult.rows[0]?.public_url_token ?? null, sellerVerified }));
  } catch (err) {
    console.error("Error fetching listing:", err);
    res.status(500).json({ error: "internal_server_error", message: String(err) });
  }
});

type ListingTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function attachListingVideo(tx: ListingTransaction, uploadedVideo: string | null,
  authenticatedEmail: string, sellerEmail: string, productVideoConfig: Awaited<ReturnType<typeof getPromoConfig>>) {
    if (uploadedVideo) {
      const asset = await tx.execute(sql`WITH upload AS (
        DELETE FROM listing_video_uploads WHERE seller_email=${authenticatedEmail} AND id=${uploadedVideo}
        RETURNING id,mime,data_base64
      )
      INSERT INTO listing_media_assets(id,filename,mime,data_base64)
      SELECT id::text,'listing-video',mime,data_base64 FROM upload RETURNING id`);
      if (!asset.rows.length) throw new Error("LISTING_VIDEO_UPLOAD_MISSING");
    }
    let videoBalance: number | null = null;
    if (productVideoConfig) {
      const { rows: [account] } = await tx.execute(sql`UPDATE users SET credits=credits-${productVideoConfig.cost}
        WHERE email=${sellerEmail} AND credits>=${productVideoConfig.cost} RETURNING credits`);
      if (!account) throw new Error("LISTING_VIDEO_CREDITS");
      videoBalance = Number(account.credits);
    }
  return videoBalance;
}

router.post("/listings", async (req, res) => {
  try {
    const authenticatedEmail = await authenticatedSellerEmail(req, res);
    if (!authenticatedEmail) return;
    const body = req.body as Record<string, unknown>;
    
    const title = (body.title || body.name) as string;
    const price = (body.price || body.amount) as string;
    const category = (body.category || "General") as string;
    const description = (body.description || body.details || title || "No description provided") as string;
    const sellerEmail = (body.sellerEmail || body.email || req.headers["x-user-email"]) as string;

    if (typeof sellerEmail !== "string" || sellerEmail.trim().toLowerCase() !== authenticatedEmail) {
      res.status(403).json({ error: "Seller account mismatch" }); return;
    }
    console.log("POST /api/listings payload received:", { title, price, category, sellerEmail });

    if (await isBanned(sellerEmail)) {
      res.status(403).json({ error: "This account has been suspended and can't create listings." });
      return;
    }

    if (!title || !price || !sellerEmail) {
      console.error("Missing required fields:", { title, price, sellerEmail });
      res.status(400).json({ 
        error: "missing_fields", 
        message: "title, price, and sellerEmail are required.",
        received: { title: !!title, price: !!price, sellerEmail: !!sellerEmail }
      });
      return;
    }

    const condition = typeof body.condition === "string" ? body.condition : "good";
    const image = typeof body.image === "string" ? body.image : null;
    const sellerName = typeof body.sellerName === "string" ? body.sellerName : null;
    const sellerUsername = typeof body.sellerUsername === "string" ? body.sellerUsername : null;
    const subcategory = typeof body.subcategory === "string" && body.subcategory ? body.subcategory : null;
    const subsubcategory = subcategory && typeof body.subsubcategory === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.subsubcategory) && body.subsubcategory.length <= 100 ? body.subsubcategory : null;
    const tags = typeof body.tags === "string" ? body.tags : null;
    const region = body.marketplaceRegion ?? body.marketplace_region;
    if (region !== "uk" && region !== "us") { res.status(400).json({ error: "Select UK or USA marketplace region" }); return; }
    const gallery = Array.isArray(body.photos) ? body.photos.filter((p): p is string => typeof p === "string" && p.length > 0).slice(0, 10) : [];
    const extraCategories = Array.isArray(body.extra_categories) && body.extra_categories.length
      ? JSON.stringify(body.extra_categories)
      : null;
    const currency = typeof body.currency === "string" && body.currency ? body.currency.toUpperCase() : "GBP";
    const status = body.status === "draft" ? "draft" : "active";
    const premiumVideo = body.premiumVideo === true && status === "active";
    const videoUploadId = typeof body.videoUploadId === "string" ? body.videoUploadId : "";
    const videoLink = typeof body.videoUrl === "string" ? body.videoUrl.trim() : "";
    const embed = videoLink ? listingVideoEmbed(videoLink) : null;
    if (premiumVideo && (videoUploadId ? !listingVideoId.test(videoUploadId) || !!videoLink : !embed)) {
      res.status(400).json({ error: "Upload a video or enter a valid YouTube or Vimeo link." }); return;
    }
    const uploadedVideo = premiumVideo && videoUploadId ? videoUploadId : null;
    const specifications = JSON.stringify({
      marketplace_region: region, details: Array.isArray(body.specifications) ? body.specifications : [], photos: gallery,
      draftForm: body.draftForm && typeof body.draftForm === "object" ? body.draftForm : undefined,
      listing_video: premiumVideo ? (uploadedVideo ? { assetId: uploadedVideo } : { embed }) : undefined,
    });
    const shipOrigin = typeof body.shipOrigin === "string" ? body.shipOrigin.slice(0, 80) : null;
    const shipOriginOther = typeof body.shipOriginOther === "string" ? body.shipOriginOther.slice(0, 120) : null;
    const shipZone = typeof body.shipZone === "string" ? body.shipZone.slice(0, 80) : null;
    const carrier = typeof body.carrier === "string" ? body.carrier.slice(0, 80) : null;
    const shippingPrice = body.shippingPrice != null && Number.isFinite(Number(body.shippingPrice)) ? String(body.shippingPrice) : null;
    const handlingCharge = body.handlingCharge != null && Number.isFinite(Number(body.handlingCharge)) ? String(body.handlingCharge) : null;
    const quantity = body.quantity != null && Number.isFinite(Number(body.quantity)) ? Math.max(0, Math.floor(Number(body.quantity))) : null;
    // Canonicalise the submitted SKU before storage and duplicate matching.
    const sku = typeof body.sku === "string" ? body.sku.trim().slice(0, 120) || null : null;

    // Product Video is priced in credits and controlled by Admin → Promotions.
    // Validate the balance before creating the listing so a failed add-on cannot create duplicates.
    let productVideoConfig: Awaited<ReturnType<typeof getPromoConfig>> = null;
    if (premiumVideo && status === "active") {
      productVideoConfig = await getPromoConfig("product-video");
      if (!productVideoConfig || !productVideoConfig.enabled) {
        res.status(400).json({ error: "Product Video is not currently available." });
        return;
      }
      const balance = await storage.getCredits(sellerEmail);
      if (balance < productVideoConfig.cost) {
        res.status(402).json({ error: "Insufficient credits", message: `Product Video costs ${Math.round(productVideoConfig.cost * 100)} credits.`, balance: Math.round(Number(balance) * 100), required: Math.round(productVideoConfig.cost * 100) });
        return;
      }
    }

    let priceGbp: string | null = null;
    try {
      priceGbp = (await toGbp(parseFloat(price), currency)).toFixed(2);
    } catch {
      priceGbp = String(price);
    }

    // Keep the check and insert inside one transaction. The per-seller/SKU
    // transaction lock makes simultaneous retries of this API endpoint serial,
    // preventing both requests from passing the duplicate check.
    if (uploadedVideo) await ensureListingVideoTables();
    const created = await db.transaction(async (tx) => {
      if (sku) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${authenticatedEmail}), hashtext(${sku.toLowerCase()}))`);
        const existing = await tx.execute(sql`
          SELECT id FROM listings
          WHERE LOWER(seller_email) = ${authenticatedEmail}
            AND LOWER(BTRIM(sku)) = ${sku.toLowerCase()}
          ORDER BY id LIMIT 1
        `);
        if (existing.rows.length) return { listing: null, existingListingId: Number(existing.rows[0].id) };
      }
    const videoBalance = await attachListingVideo(tx, uploadedVideo, authenticatedEmail, sellerEmail, productVideoConfig);
    const [inserted] = await tx
      .insert(listingsTable)
      .values({ 
        title, 
        price: String(price), 
        category, 
        subcategory, 
        subsubcategory,
        description, 
        condition, 
        image, 
        sellerEmail, 
        sellerName, 
        sellerUsername, 
        tags, 
        extraCategories, 
        specifications, 
        currency, 
        priceGbp,
        shipOrigin,
        shipOriginOther,
        shipZone,
        carrier,
        shippingPrice,
        handlingCharge,
        quantity,
        sku,
        status 
      })
      .returning();

    const publicId = makePublicId(inserted.id);
    const [listing] = await tx
      .update(listingsTable)
      .set({ publicId })
      .where(eq(listingsTable.id, inserted.id))
      .returning();

      if (productVideoConfig) {
        const expiresAt = new Date();
        expiresAt.setFullYear(expiresAt.getFullYear() + 10);
        await tx.insert(listingPromotionsTable).values({ listingId: listing.id, type: "product-video", expiresAt });
      }
      return { listing, existingListingId: null, videoBalance };
    });
    if (created.existingListingId !== null) {
      res.status(409).json({
        error: "duplicate_sku",
        message: "A listing with this SKU already exists in your seller account.",
        existingListingId: created.existingListingId,
      });
      return;
    }
    const listing = created.listing;
    if (!listing) throw new Error("Listing insert returned no result");

    console.log("Listing successfully created:", listing.id);

    if (status === "active" && premiumVideo && productVideoConfig) {
      const newBalance = created.videoBalance ?? 0;
      void recordCreditEconomy({ email: sellerEmail, kind: "spent", credits: -productVideoConfig.cost, reason: "Product Video", referenceType: "product_video" })
        .catch(error => console.error("Could not record listing video credit event:", error));
      void sendSystemMessage(sellerEmail, { category: "Listings", subject: "Product Video added", body: `Product Video was added to “${listing.title}” for ${Math.round(productVideoConfig.cost * 100)} credits. Your new balance is ${Math.round(Number(newBalance) * 100)} credits.` });
    }

    // First listing ever posted by this seller completes the "First
    // Listing" milestone. Safe to call on every post — completeMilestone()
    // never un-completes it.
    if (status === "active") storage.completeMilestone(sellerEmail, "first-listing").catch((err) => {
      console.error("Failed to record first-listing milestone:", err);
    });

    // Active Lister (5/month) and Inventory Master (20/month)
    if (status === "active") void refreshSellerMilestones(sellerEmail);
    if (status === "active") void sendSystemMessage(sellerEmail, {
      category: "Listings",
      subject: "Your listing is live",
      body:
        `Your item "${(listing as { title?: string }).title ?? "your item"}" has been listed on Bazunk.\n\n` +
        "Tip: you can promote it with credits to reach more buyers.",
    });

    if (status === 'active') void awardReferralMilestone(sellerEmail, 'seller');
    res.status(201).json({ ...listing, promotions: [] });

  } catch (err) {
    if (err instanceof Error && err.message === "LISTING_VIDEO_UPLOAD_MISSING") {
      res.status(409).json({ error: "That video upload is no longer available. Upload the file again." }); return;
    }
    if (err instanceof Error && err.message === "LISTING_VIDEO_CREDITS") {
      res.status(402).json({ error: "Insufficient credits for Product Video." }); return;
    }
    console.error("Error creating listing:", err);
    res.status(500).json({ error: "internal_server_error", message: String(err) });
  }
});

router.patch("/listings/:id", async (req, res) => {
  try {
    const authenticatedEmail = await authenticatedSellerEmail(req, res);
    if (!authenticatedEmail) return;
    const id = parseInt(req.params.id);
    const { email } = req.query as Record<string, string>;
    if (!email || email.trim().toLowerCase() !== authenticatedEmail) { res.status(403).json({ error: "Seller account mismatch" }); return; }
    const body = req.body as Record<string, unknown>;
    const allowed = ["title", "price", "description", "condition", "category", "subcategory", "subsubcategory", "image", "status", "currency", "specifications", "tags"] as const;
    const updates: Partial<typeof listingsTable.$inferInsert> = {};
    for (const key of allowed) {
      if (typeof body[key] === "string") (updates as Record<string, unknown>)[key] = body[key];
    }
    // Mobile and desktop draft publication share this API. Persist the fields
    // buyers use to choose delivery, including when publishing a saved draft.
    if (body.image === null) updates.image = null;
    for (const key of ["shipOrigin", "shipOriginOther", "shipZone", "carrier", "sku", "sellerName", "sellerUsername"] as const) {
      if (typeof body[key] === "string") (updates as Record<string, unknown>)[key] = (body[key] as string).slice(0, key==="shipOriginOther"||key==="sku"?120:80);
    }
    for (const key of ["shippingPrice", "handlingCharge"] as const) {
      if (body[key] !== undefined) {
        const amount=Number(body[key]);
        if (!Number.isFinite(amount) || amount<0 || amount>100000) {
          res.status(400).json({error:"Shipping and handling must be valid non-negative amounts"});return;
        }
        updates[key]=amount.toFixed(2);
      }
    }
    if (body.quantity !== undefined) {
      const quantity=Number(body.quantity);
      if (!Number.isSafeInteger(quantity) || quantity<1 || quantity>10000) {
        res.status(400).json({error:"Quantity must be between 1 and 10000"});return;
      }
      updates.quantity=quantity;
    }

    if (typeof body.subsubcategory === "string" && body.subsubcategory !== "" && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.subsubcategory)) { res.status(400).json({ error: "Invalid third-level category slug" }); return; }
    if (body.subsubcategory === null || body.subsubcategory === "") (updates as Record<string, string | null>).subsubcategory = null;
    if (Array.isArray(body.extra_categories)) {
      updates.extraCategories = body.extra_categories.length ? JSON.stringify(body.extra_categories) : "";
    }
    if (body.marketplaceRegion !== undefined || body.marketplace_region !== undefined || body.draftForm !== undefined) {
      const region = body.marketplaceRegion ?? body.marketplace_region;
      if (region !== "uk" && region !== "us") { res.status(400).json({ error: "Invalid region" }); return; }
      updates.specifications = JSON.stringify({ marketplace_region: region, details: Array.isArray(body.specifications) ? body.specifications : [], photos: Array.isArray(body.photos) ? body.photos.filter((p): p is string => typeof p === "string").slice(0, 10) : [], draftForm: body.draftForm && typeof body.draftForm === "object" ? body.draftForm : undefined });
    }
    if (updates.status && !["draft", "active", "inactive", "suspended", "sold"].includes(updates.status)) { res.status(400).json({ error: "Invalid listing status" }); return; }
    if (Object.keys(updates).length === 0) { res.status(400).json({ error: "no fields to update" }); return; }

    if (updates.price || updates.currency) {
      const [current] = await db.select({ price: listingsTable.price, currency: listingsTable.currency })
        .from(listingsTable).where(eq(listingsTable.id, id)).limit(1);
      if (current) {
        const price = updates.price ?? current.price;
        const currency = (updates.currency ?? current.currency ?? "GBP").toUpperCase();
        try {
          (updates as Record<string, string>).priceGbp = (await toGbp(parseFloat(price), currency)).toFixed(2);
        } catch { /* keep existing */ }
      }
    }

    const wantsVideo = updates.status === "active" && body.premiumVideo === true;
    const uploadedVideo = wantsVideo && typeof body.videoUploadId === "string" ? body.videoUploadId : null;
    const embed = wantsVideo ? listingVideoEmbed(body.videoUrl) : null;
    if (wantsVideo && (uploadedVideo ? !listingVideoId.test(uploadedVideo) || Boolean(body.videoUrl) : !embed)) {
      res.status(400).json({ error: "Upload a video or enter a valid YouTube or Vimeo link." }); return;
    }
    const config = wantsVideo ? await getPromoConfig("product-video") : null;
    if (wantsVideo && !config?.enabled) {
      res.status(400).json({ error: "Product Video is not currently available." }); return;
    }
    if (uploadedVideo) await ensureListingVideoTables();
    const updated = await db.transaction(async tx => {
      const owned = and(eq(listingsTable.id, id), sql`LOWER(${listingsTable.sellerEmail}) = ${authenticatedEmail}`);
      const [current] = await tx.select({ specifications: listingsTable.specifications,
        status: listingsTable.status, sellerEmail: listingsTable.sellerEmail })
        .from(listingsTable).where(owned).for("update");
      if (!current) return [];
      if (wantsVideo && current.status !== "draft") throw new Error("LISTING_VIDEO_ALREADY_PUBLISHED");
      let existingVideo: unknown;
      try { existingVideo = JSON.parse(current.specifications || "{}")?.listing_video; } catch { /* Legacy listing details. */ }
      if (wantsVideo || (existingVideo && updates.specifications !== undefined)) {
        let specs;
        try { specs = JSON.parse(updates.specifications ?? current.specifications ?? "{}"); } catch { specs = {}; }
        updates.specifications = JSON.stringify({
          ...(Array.isArray(specs) ? { details: specs } : specs),
          listing_video: wantsVideo ? (uploadedVideo ? { assetId: uploadedVideo } : { embed }) : existingVideo,
        });
      }
      if (wantsVideo) await attachListingVideo(tx, uploadedVideo, authenticatedEmail, current.sellerEmail, config);
      const rows = await tx.update(listingsTable).set(updates).where(owned).returning();
      if (config) {
        const expiresAt = new Date();
        expiresAt.setFullYear(expiresAt.getFullYear() + 10);
        await tx.insert(listingPromotionsTable).values({ listingId: id, type: "product-video", expiresAt });
      }
      return rows;
    });
    if (config && updated.length) {
      void recordCreditEconomy({ email: authenticatedEmail, kind: "spent", credits: -config.cost, reason: "Product Video", referenceType: "product_video" })
        .catch(error => console.error("Could not record listing video credit event:", error));
    }
    if (updated.length === 0) { res.status(404).json({ error: "Listing not found or not yours" }); return; }
    // Proof belongs to the specific photographed item and description. Any
    // material change revokes prior human review and third-party authentication.
    if (["title","description","condition","image","category","specifications","photos","marketplaceRegion","marketplace_region"].some(k=>body[k]!==undefined)) {
      try{
        await ensureTrustProofTables();
        const revoked=await db.execute(sql`UPDATE marketplace_trust_proofs SET status='revoked',
          reviewed_at=NULL,reviewed_by=NULL,external_provider=NULL,external_reference=NULL,
          external_checked_at=NULL,external_admin=NULL,updated_at=NOW()
          WHERE listing_id=${id} AND status IN ('collecting','submitted','approved','rejected')
          RETURNING listing_id`);
        if(revoked.rows.length)await auditProof(id,authenticatedEmail,"listing_changed",{fields:Object.keys(body).filter(k=>["title","description","condition","image","category","specifications","photos","marketplaceRegion","marketplace_region"].includes(k))});
      }catch(err){console.error("TrustProof revocation failed; public fingerprint still blocks stale evidence",err);}
    }
    res.json(updated[0]);
  } catch (err) {
    if (err instanceof Error && err.message === "LISTING_VIDEO_ALREADY_PUBLISHED") {
      res.status(409).json({ error: "This draft has already been published." }); return;
    }
    if (err instanceof Error && err.message === "LISTING_VIDEO_UPLOAD_MISSING") {
      res.status(409).json({ error: "That video upload is no longer available. Upload the file again." }); return;
    }
    if (err instanceof Error && err.message === "LISTING_VIDEO_CREDITS") {
      res.status(402).json({ error: "Insufficient credits for Product Video." }); return;
    }
    console.error("Error updating listing:", err);
    res.status(500).json({ error: "internal_server_error", message: String(err) });
  }
});

router.delete("/listings/:id", async (req, res) => {
  try {
    const authenticatedEmail = await authenticatedSellerEmail(req, res);
    if (!authenticatedEmail) return;
    const id = parseInt(req.params.id);
    const { email } = req.query as Record<string, string>;
    if (!email || email.trim().toLowerCase() !== authenticatedEmail) {
      res.status(403).json({ error: "Seller account mismatch" });
      return;
    }
    const deleted = await db
      .delete(listingsTable)
      .where(and(eq(listingsTable.id, id), eq(listingsTable.sellerEmail, email)))
      .returning();
    if (deleted.length === 0) {
      res.status(404).json({ error: "Listing not found or not yours" });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    console.error("Error deleting listing:", err);
    res.status(500).json({ error: "internal_server_error", message: String(err) });
  }
});

router.patch("/listings/seller-name", async (req, res) => {
  try {
    const auth = getAuth(req);
    if (!auth.isAuthenticated || !auth.userId) { res.status(401).json({ error: "Sign in required" }); return; }
    const clerkUser = await clerkClient.users.getUser(auth.userId);
    const email = clerkUser.primaryEmailAddress?.emailAddress?.toLowerCase();
    if (!email) { res.status(400).json({ error: "Account email not found" }); return; }

    const { name, username } = req.body as { name?: string; username?: string };
    const cleanName = typeof name === "string" ? name.trim().slice(0, 120) : "";
    const cleanUsername = typeof username === "string" ? username.trim().replace(/^@/, "") : "";
    if (!/^[A-Za-z0-9._-]{3,30}$/.test(cleanUsername)) {
      res.status(400).json({ error: "Username must be 3–30 characters using letters, numbers, dots, underscores or hyphens." }); return;
    }
    const taken = await db.execute(sql`SELECT 1 FROM users WHERE LOWER(username)=LOWER(${cleanUsername}) AND LOWER(email)<>LOWER(${email}) LIMIT 1`);
    if (taken.rows.length) { res.status(409).json({ error: "That username is already taken." }); return; }

    await db.execute(sql`UPDATE users SET username=${cleanUsername}, name=COALESCE(NULLIF(${cleanName}, ''), name) WHERE LOWER(email)=LOWER(${email})`);
    // Retrospective privacy fix: every existing selling surface is updated to the chosen public username.
    await db.execute(sql`UPDATE listings SET seller_username=${cleanUsername} WHERE LOWER(seller_email)=LOWER(${email})`);
    await db.execute(sql`UPDATE auctions SET seller_name=${cleanUsername} WHERE LOWER(seller_email)=LOWER(${email})`);
    await db.execute(sql`UPDATE flash_sales SET seller_username=${cleanUsername}, seller_name=${cleanUsername} WHERE LOWER(seller_email)=LOWER(${email})`);
    res.json({ success: true, username: cleanUsername });
  } catch (err: any) {
    if (String(err?.code) === "23505") { res.status(409).json({ error: "That username is already taken." }); return; }
    res.status(500).json({ error: "Failed to update seller profile" });
  }
});


// ── Account profile + first-dashboard onboarding ───────────────────────────
async function authenticatedEmail(req: any): Promise<string | null> {
  const auth = getAuth(req);
  if (!auth.isAuthenticated || !auth.userId) return null;
  const clerkUser = await clerkClient.users.getUser(auth.userId);
  return clerkUser.primaryEmailAddress?.emailAddress?.toLowerCase() ?? null;
}

// Only seller-visible events and appeal decisions are returned; private admin
// reviewer notes and risk-scan internals are never exposed to the seller.
router.get("/listings/seller-compliance/:id/history",async(req,res)=>{
 try{
  const email=await authenticatedEmail(req);
  if(!email){res.status(401).json({error:"Sign in required"});return;}
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1){res.status(400).json({error:"Invalid case"});return;}
  const owned=await db.execute(sql`SELECT id,status,opened_at FROM seller_compliance_cases
   WHERE id=${id} AND LOWER(seller_email)=LOWER(${email}) LIMIT 1`);
  if(!owned.rows.length){res.status(404).json({error:"Case not found"});return;}
  const [events,appeals]=await Promise.all([
   db.execute(sql`SELECT id,action,details,created_at FROM seller_compliance_events WHERE case_id=${id}
     AND action IN ('evidence_submitted','appeal_decided','status_updated') ORDER BY created_at DESC LIMIT 40`),
   db.execute(sql`SELECT id,status,explanation,decision_reason,created_at,decided_at
     FROM seller_compliance_appeals WHERE case_id=${id} AND LOWER(seller_email)=LOWER(${email})
     ORDER BY created_at DESC LIMIT 20`)
  ]);
  const filtered=(events.rows as any[]).map(e=>({
   id:e.id,action:e.action,created_at:e.created_at,
   details:e.action==='evidence_submitted' ? {explanation:e.details?.explanation||""}
     :e.action==='appeal_decided'?{decision:e.details?.decision||""}
     :{status:e.details?.status||""}
  }));
  res.setHeader("Cache-Control","private,no-store");
  res.json({case:owned.rows[0],events:filtered,appeals:appeals.rows});
 }catch(e){console.error("Seller case history failed",e);res.status(503).json({error:"Could not load your case history"});}
});

// Seller-owned compliance cases and text evidence; identity is always taken from Clerk.
router.get("/listings/seller-compliance/me", async(req,res)=>{
  try {
    const email=await authenticatedEmail(req);
    if(!email){res.status(401).json({error:"Sign in required"});return;}
    const result=await db.execute(sql`SELECT id,status,risk_band,opened_at,updated_at FROM seller_compliance_cases
      WHERE LOWER(seller_email)=LOWER(${email}) ORDER BY opened_at DESC LIMIT 20`);
    res.setHeader("Cache-Control","no-store");res.json({cases:result.rows});
  }catch(err){console.error("Seller compliance cases failed",err);res.status(503).json({error:"Compliance cases unavailable"});}
});

router.post("/listings/seller-compliance/:id/evidence",async(req,res)=>{
  try{
    const email=await authenticatedEmail(req);
    if(!email){res.status(401).json({error:"Sign in required"});return;}
    const id=Number(req.params.id),explanation=String(req.body?.explanation||"").trim();
    if(!Number.isSafeInteger(id)||id<1||explanation.length<20||explanation.length>5000){
      res.status(400).json({error:"Provide an explanation between 20 and 5000 characters."});return;
    }
    const own=await db.execute(sql`SELECT id FROM seller_compliance_cases WHERE id=${id}
      AND LOWER(seller_email)=LOWER(${email}) AND status<>'resolved'`);
    if(!own.rows.length){res.status(404).json({error:"Active case not found"});return;}
    await db.execute(sql`INSERT INTO seller_compliance_events(case_id,actor_type,actor_id,action,details)
      VALUES(${id},'seller',${email},'evidence_submitted',${JSON.stringify({explanation})}::jsonb)`);
    await db.execute(sql`UPDATE seller_compliance_cases SET status='under_review',updated_at=NOW() WHERE id=${id}`);
    void sendSystemMessage(email,{category:"Seller Compliance",subject:"Evidence received",body:`Your evidence for seller compliance case #${id} has been received for review.`});
    res.json({success:true});
  }catch(err){console.error("Seller compliance evidence failed",err);res.status(503).json({error:"Could not submit evidence"});}
});

router.post("/listings/seller-compliance/:id/appeal",async(req,res)=>{
  try{
    const email=await authenticatedEmail(req);
    if(!email){res.status(401).json({error:"Sign in required"});return;}
    const id=Number(req.params.id),explanation=String(req.body?.explanation||"").trim();
    if(!Number.isSafeInteger(id)||id<1||explanation.length<20||explanation.length>5000){
      res.status(400).json({error:"Provide an appeal explanation between 20 and 5000 characters."});return;
    }
    const own=await db.execute(sql`SELECT id FROM seller_compliance_cases WHERE id=${id}
      AND LOWER(seller_email)=LOWER(${email})`);
    if(!own.rows.length){res.status(404).json({error:"Case not found"});return;}
    const existing=await db.execute(sql`SELECT id FROM seller_compliance_appeals WHERE case_id=${id} AND status='pending' LIMIT 1`);
    if(existing.rows.length){res.status(409).json({error:"An appeal is already pending"});return;}
    await db.execute(sql`INSERT INTO seller_compliance_appeals(case_id,seller_email,explanation)
      VALUES(${id},${email},${explanation})`);
    await db.execute(sql`UPDATE seller_compliance_cases SET status='appealed',updated_at=NOW() WHERE id=${id}`);
    void sendSystemMessage(email,{category:"Seller Compliance",subject:"Appeal received",body:`Your appeal for seller compliance case #${id} has been received and is pending review.`});
    res.json({success:true});
  }catch(err){console.error("Seller compliance appeal failed",err);res.status(503).json({error:"Could not submit appeal"});}
});

router.get("/listings/profile/me", async (req, res) => {
  try {
    const email = await authenticatedEmail(req);
    if (!email) { res.status(401).json({ error: "Sign in required" }); return; }
    await db.execute(sql`INSERT INTO users (id,email,credits) VALUES (${email},${email},0.50) ON CONFLICT (email) DO NOTHING`);
    const r = await db.execute(sql`
      SELECT email,name,username,phone,address_line1,address_line2,city,postcode,country,
             seller_type,notification_preferences,onboarding_step,onboarding_completed
      FROM users WHERE LOWER(email)=LOWER(${email}) LIMIT 1
    `);
    res.json(r.rows[0]);
  } catch (err) {
    console.error("profile/me failed", err);
    res.status(500).json({ error: "Failed to load profile" });
  }
});

router.patch("/listings/profile/me", async (req, res) => {
  try {
    const email = await authenticatedEmail(req);
    if (!email) { res.status(401).json({ error: "Sign in required" }); return; }
    // PATCH may be the first profile request after sign-up. Ensure the local
    // marketplace user exists instead of relying on the preceding GET having run.
    await db.execute(sql`INSERT INTO users (id,email,credits) VALUES (${email},${email},0.50) ON CONFLICT (email) DO NOTHING`);

    const b = req.body ?? {};
    const cleanName = typeof b.name === "string" ? b.name.trim().slice(0,120) : null;
    const cleanUsername = typeof b.username === "string" ? b.username.trim().replace(/^@/,"") : null;
    if (cleanUsername !== null && !/^[A-Za-z0-9._-]{3,30}$/.test(cleanUsername)) {
      res.status(400).json({ error: "Username must be 3–30 characters using letters, numbers, dots, underscores or hyphens." }); return;
    }
    if (cleanUsername) {
      const taken = await db.execute(sql`SELECT 1 FROM users WHERE LOWER(username)=LOWER(${cleanUsername}) AND LOWER(email)<>LOWER(${email}) LIMIT 1`);
      if (taken.rows.length) { res.status(409).json({ error: "That username is already taken." }); return; }
    }
    const phone = typeof b.phone === "string" ? b.phone.trim().slice(0,40) : null;
    const a1 = typeof b.addressLine1 === "string" ? b.addressLine1.trim().slice(0,180) : null;
    const a2 = typeof b.addressLine2 === "string" ? b.addressLine2.trim().slice(0,180) : null;
    const city = typeof b.city === "string" ? b.city.trim().slice(0,100) : null;
    const postcode = typeof b.postcode === "string" ? b.postcode.trim().slice(0,30) : null;
    const country = typeof b.country === "string" ? b.country.trim().slice(0,80) : null;
    const sellerType = ["private","sole_trader","business"].includes(b.sellerType) ? b.sellerType : null;
    // Self-service cannot downgrade an established commercial account to private.
    // The admin review workflow must handle that request with an audit trail.
    if (b.sellerType !== undefined && sellerType === null) {
      res.status(400).json({ error: "Invalid seller classification." }); return;
    }
    if (sellerType === "private") {
      const current = await db.execute(sql`SELECT seller_type FROM users WHERE LOWER(email)=LOWER(${email}) LIMIT 1`);
      const existing = String((current.rows[0] as any)?.seller_type ?? "private");
      if (existing === "business" || existing === "sole_trader") {
        res.status(409).json({ error: "Business-to-private changes require a seller compliance review. Contact Bazunk support." }); return;
      }
    }
    // Record explicit seller declarations independently of profile preferences.
    // Fail closed if declaration persistence is unavailable.
    if (sellerType !== null) {
      if (b.sellerDeclarationAccepted !== true || b.sellerDeclarationVersion !== "2026-10-11-v1") {
        res.status(400).json({ error: "Accept the current seller declaration before selecting an account type." }); return;
      }
      await db.execute(sql`CREATE TABLE IF NOT EXISTS seller_declarations (
        id BIGSERIAL PRIMARY KEY, seller_email TEXT NOT NULL,
        declared_type TEXT NOT NULL CHECK (declared_type IN ('private','sole_trader','business')),
        declaration_version TEXT NOT NULL, declared_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        source TEXT NOT NULL DEFAULT 'seller_onboarding'
      )`);
      await db.execute(sql`INSERT INTO seller_declarations(seller_email,declared_type,declaration_version,source)
        VALUES(${email},${sellerType},${"2026-10-11-v1"},${"seller_onboarding"})`);
    }
    const step = Number.isInteger(b.onboardingStep) ? Math.max(1,Math.min(6,b.onboardingStep)) : null;
    const completed = null; // Completion is validated server-side after profile fields are saved.
    const prefs = b.notificationPreferences && typeof b.notificationPreferences === "object" ? b.notificationPreferences : null;

    // JSON is stringified and cast server-side so it is never interpolated as SQL text.
    const prefsJson = prefs ? JSON.stringify({
      orders: prefs.orders !== false,
      offers: prefs.offers !== false,
      messages: prefs.messages !== false,
      promotions: prefs.promotions === true,
    }) : null;
    await db.execute(sql`UPDATE users SET
      name=COALESCE(${cleanName},name), username=COALESCE(${cleanUsername},username), phone=COALESCE(${phone},phone),
      address_line1=COALESCE(${a1},address_line1), address_line2=COALESCE(${a2},address_line2), city=COALESCE(${city},city),
      postcode=COALESCE(${postcode},postcode), country=COALESCE(${country},country), seller_type=COALESCE(${sellerType},seller_type),
      notification_preferences=COALESCE(${prefsJson}::jsonb,notification_preferences),
      onboarding_step=COALESCE(${step},onboarding_step), onboarding_completed=COALESCE(${completed},onboarding_completed)
      WHERE LOWER(email)=LOWER(${email})`);
    if (b.onboardingCompleted === true) {
      // The browser cannot make itself payout-eligible by simply setting a boolean.
      const candidate=(await db.execute(sql`SELECT name,username,address_line1,city,postcode,country,seller_type,notification_preferences
        FROM users WHERE LOWER(email)=LOWER(${email}) LIMIT 1`)).rows[0] as any;
      const required=[candidate?.name,candidate?.username,candidate?.address_line1,candidate?.city,candidate?.postcode,candidate?.country,candidate?.seller_type];
      if(required.some(x=>!String(x||"").trim()) || !/^[A-Za-z0-9._-]{3,30}$/.test(String(candidate?.username||"")) ||
          !["private","sole_trader","business"].includes(String(candidate?.seller_type)) ||
          !candidate?.notification_preferences || typeof candidate.notification_preferences!=="object"){
        res.status(409).json({error:"Complete your profile, address, seller classification and notification preferences before finishing account setup."});return;
      }
      const declarations=await db.execute(sql`SELECT 1 FROM seller_declarations
        WHERE LOWER(seller_email)=LOWER(${email}) AND declared_type=${candidate.seller_type}
        AND declaration_version='2026-10-11-v1' LIMIT 1`);
      if(!declarations.rows.length){
        res.status(409).json({error:"Accept the current seller compliance declaration before completing setup."});return;
      }
      await db.execute(sql`UPDATE users SET onboarding_completed=TRUE,onboarding_step=6 WHERE LOWER(email)=LOWER(${email})`);
    }
    // The profile update above is authoritative. Older deployments can have
    // different optional seller-name columns on individual selling surfaces.
    // Propagate retrospectively where supported, but never make onboarding fail
    // because a legacy table/column is absent.
    if (cleanUsername) {
      const propagate = async (query: any, surface: string) => {
        try {
          await db.execute(query);
        } catch (propagationError) {
          console.warn(`profile username propagation skipped for ${surface}`, propagationError);
        }
      };
      await propagate(sql`UPDATE listings SET seller_username=${cleanUsername} WHERE LOWER(seller_email)=LOWER(${email})`, "listings");
      await propagate(sql`UPDATE auctions SET seller_name=${cleanUsername} WHERE LOWER(seller_email)=LOWER(${email})`, "auctions");
      await propagate(sql`UPDATE flash_sales SET seller_username=${cleanUsername}, seller_name=${cleanUsername} WHERE LOWER(seller_email)=LOWER(${email})`, "flash_sales");
    }
    const out = await db.execute(sql`SELECT name,username,phone,address_line1,address_line2,city,postcode,country,seller_type,notification_preferences,onboarding_step,onboarding_completed FROM users WHERE LOWER(email)=LOWER(${email}) LIMIT 1`);
    res.json(out.rows[0] ?? { success:true });
  } catch (err: any) {
    if (String(err?.code)==="23505") { res.status(409).json({ error:"That username is already taken." }); return; }
    console.error("profile/me update failed", err);
    res.status(500).json({ error:"Failed to save profile" });
  }
});

export default router;

