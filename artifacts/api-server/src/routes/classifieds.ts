import { cataloguePrice, catalogueUsdRate } from "../lib/cataloguePriceSort.js";
import { featureEnabled } from "../lib/featureFlags.js";
import { validateClassifiedBatch } from "./classifiedImportValidation.mjs";
import { Router } from "express";
import { db, classifiedAdsTable } from "@workspace/db";
import { eq, desc, and, ilike, or, sql } from "drizzle-orm";
import { requireAdmin } from "../middlewares/adminAuth.js";
import { authenticatedSellerEmail } from "../lib/authenticatedSeller.js";

const router = Router();
async function classifiedOrder(sort: unknown) {
  const price = cataloguePrice(sql`${classifiedAdsTable.price}`, sql`currency`, await catalogueUsdRate(sort));
  switch(sort) {
    case "price-asc": return sql`${price} ASC NULLS LAST`;
    case "price-desc": return sql`${price} DESC NULLS LAST`;
    case "oldest": return sql`${classifiedAdsTable.postedAt} ASC`;
    case "az": return sql`LOWER(${classifiedAdsTable.title}) ASC`;
    case "za": return sql`LOWER(${classifiedAdsTable.title}) DESC`;
    default: return desc(classifiedAdsTable.postedAt);
  }
}

router.get("/classifieds", async (req, res) => {
  const { category, subcategory, type, region, limit = "60", offset = "0" } = req.query as Record<string, string>;

  if (region !== undefined && region !== "uk" && region !== "us") {
    res.status(400).json({ error: "Invalid marketplace region; use uk or us" });
    return;
  }

  const conditions = [eq(classifiedAdsTable.status, "active"), sql`(${classifiedAdsTable.expiresAt} IS NULL OR ${classifiedAdsTable.expiresAt} > NOW())`, sql`NOT EXISTS (SELECT 1 FROM site_settings cv WHERE cv.value='false' AND (cv.key='category_visible_' || ${classifiedAdsTable.category} OR cv.key='category_visible_' || ${classifiedAdsTable.category} || '__' || COALESCE(${classifiedAdsTable.subcategory},'')))`];
  if ((region === "uk" || region === "us") && !(await featureEnabled("global_marketplace"))) conditions.push(eq(classifiedAdsTable.marketplaceRegion, region));
  if (category && category !== "all") conditions.push(eq(classifiedAdsTable.category, category));
  if (subcategory) conditions.push(eq(classifiedAdsTable.subcategory, subcategory));
  if (type && type !== "all") conditions.push(eq(classifiedAdsTable.type, type));

  const rows = await db
    .select()
    .from(classifiedAdsTable)
    .where(and(...conditions))
    .orderBy(await classifiedOrder(req.query.sort), classifiedAdsTable.id)
    .limit(parseInt(limit))
    .offset(parseInt(offset));

  res.json(rows);
});

router.post("/classifieds", async (req, res) => {
  const sellerEmail = await authenticatedSellerEmail(req, res);
  if (!sellerEmail) return;
  const {
    title, description, category, subcategory, type,
    price, priceLabel, negotiable, condition,
    location, contactName, contactPhone,
    urgency, photos, externalLink, expiresAt, marketplaceRegion,
  } = req.body as Record<string, unknown>;

  if (marketplaceRegion !== "uk" && marketplaceRegion !== "us") { res.status(400).json({ error: "Choose UK or USA / Canada marketplace" }); return; }
  if (!title || typeof title !== "string" || !title.trim()) {
    res.status(400).json({ error: "title is required" }); return;
  }
  if (!description || typeof description !== "string" || !description.trim()) {
    res.status(400).json({ error: "description is required" }); return;
  }
  if (!category || typeof category !== "string") {
    res.status(400).json({ error: "category is required" }); return;
  }
  if (!location || typeof location !== "string" || !location.trim()) {
    res.status(400).json({ error: "location is required" }); return;
  }
  if (!contactName || typeof contactName !== "string" || !contactName.trim()) {
    res.status(400).json({ error: "contactName is required" }); return;
  }

  const [row] = await db
    .insert(classifiedAdsTable)
    .values({
      marketplaceRegion,
      title: (title as string).trim(),
      description: (description as string).trim(),
      category: category as string,
      subcategory: subcategory ? String(subcategory) : null,
      type: (type as string) ?? "offer",
      price: price != null ? String(price) : null,
      priceLabel: priceLabel ? String(priceLabel) : null,
      negotiable: Boolean(negotiable),
      condition: condition ? String(condition) : null,
      location: (location as string).trim(),
      contactName: (contactName as string).trim(),
      contactEmail: sellerEmail,
      contactPhone: contactPhone ? String(contactPhone) : null,
      urgency: urgency ? String(urgency) : null,
      photos: Array.isArray(photos) ? JSON.stringify(photos) : null,
      externalLink: externalLink ? String(externalLink) : null,
      expiresAt: expiresAt ? new Date(String(expiresAt)) : null,
    })
    .returning();

  res.status(201).json(row);
});

// Seller-owned classified edits. Never accept ownership, region or status from the browser.
router.patch("/classifieds/:id", async (req, res) => {
  const sellerEmail = await authenticatedSellerEmail(req, res);
  if (!sellerEmail) return;
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) { res.status(400).json({ error: "Invalid classified ID" }); return; }
  const allowed = ["title", "description", "category", "subcategory", "type", "price", "priceLabel",
    "negotiable", "condition", "location", "contactName", "contactPhone", "urgency",
    "photos", "externalLink", "expiresAt"] as const;
  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    res.status(400).json({ error: "Invalid update" }); return;
  }
  const changes: Record<string, unknown> = {};
  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(body, key)) continue;
    const value = body[key];
    if (["title", "description", "category", "location", "contactName"].includes(key)) {
      if (typeof value !== "string" || !value.trim() || value.length > 5000) {
        res.status(400).json({ error: `Invalid ${key}` }); return;
      }
      changes[key] = value.trim();
    } else if (key === "photos") {
      if (!Array.isArray(value) || value.length > 12 || !value.every(v => typeof v === "string" && v.length <= 2048)) {
        res.status(400).json({ error: "Invalid photos" }); return;
      }
      changes.photos = JSON.stringify(value);
    } else if (key === "negotiable") {
      if (typeof value !== "boolean") { res.status(400).json({ error: "Invalid negotiable" }); return; }
      changes.negotiable = value;
    } else if (key === "price") {
      if (value !== null && (typeof value !== "string" && typeof value !== "number" || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 99999999)) {
        res.status(400).json({ error: "Invalid price" }); return;
      }
      changes.price = value === null ? null : Number(value).toFixed(2);
    } else if (key === "expiresAt") {
      const date = value === null ? null : new Date(String(value));
      if (date !== null && !Number.isFinite(date.getTime())) { res.status(400).json({ error: "Invalid expiry" }); return; }
      changes.expiresAt = date;
    } else {
      if (value !== null && (typeof value !== "string" || value.length > 2048)) {
        res.status(400).json({ error: `Invalid ${key}` }); return;
      }
      changes[key] = value;
    }
  }
  if (!Object.keys(changes).length) { res.status(400).json({ error: "No editable fields supplied" }); return; }
  try {
    const updated = await db.update(classifiedAdsTable).set(changes as Partial<typeof classifiedAdsTable.$inferInsert>)
      .where(and(eq(classifiedAdsTable.id, id), eq(classifiedAdsTable.status, "active"),
        sql`LOWER(${classifiedAdsTable.contactEmail}) = ${sellerEmail}`))
      .returning();
    if (!updated.length) { res.status(404).json({ error: "Active classified not found or not yours" }); return; }
    res.json(updated[0]);
  } catch (error) {
    res.status(500).json({ error: "Could not update classified" });
  }
});

router.delete("/classifieds/:id", async (req, res) => {
  const sellerEmail = await authenticatedSellerEmail(req, res);
  if (!sellerEmail) return;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "invalid id" }); return; }
  const changed = await db
    .update(classifiedAdsTable)
    .set({ status: "deleted" })
    .where(and(eq(classifiedAdsTable.id, id), sql`LOWER(${classifiedAdsTable.contactEmail}) = ${sellerEmail}`))
    .returning({ id: classifiedAdsTable.id });
  if (!changed.length) { res.status(404).json({ error: "Classified not found or not yours" }); return; }
  res.json({ ok: true });
});

// ── Admin routes ─────────────────────────────────────────────────

router.get("/admin/classifieds", requireAdmin, async (req, res) => {
  const { limit = "50", offset = "0", search, region } = req.query as Record<string, string>;
  if (region !== undefined && region !== "uk" && region !== "us") {
    res.status(400).json({ error: "Invalid marketplace region; use uk or us" }); return;
  }
  const lim = Math.min(parseInt(limit) || 50, 200);
  const off = parseInt(offset) || 0;

  const conditions = [eq(classifiedAdsTable.status, "active")];
  if (region) conditions.push(eq(classifiedAdsTable.marketplaceRegion, region));
  if (search?.trim()) {
    conditions.push(
      or(
        ilike(classifiedAdsTable.title, `%${search}%`),
        ilike(classifiedAdsTable.location, `%${search}%`),
        ilike(classifiedAdsTable.contactName, `%${search}%`),
      )!,
    );
  }

  const [rows, [{ count }]] = await Promise.all([
    db.select().from(classifiedAdsTable).where(and(...conditions))
      .orderBy(await classifiedOrder(req.query.sort), classifiedAdsTable.id).limit(lim).offset(off),
    db.select({ count: sql<number>`count(*)::int` }).from(classifiedAdsTable).where(and(...conditions)),
  ]);

  res.json({ ads: rows, total: count ?? 0 });
});

router.post("/admin/classifieds/batch-import", requireAdmin, async (req, res) => {
  const { ads } = req.body as { ads?: unknown[] };
  const validation = validateClassifiedBatch(ads);
  if (!validation.ok) {
    res.status(validation.status).json({ error: validation.error, ...("invalidCount" in validation ? { invalidCount: validation.invalidCount } : {}) });
    return;
  }
  if (!Array.isArray(ads)) { res.status(400).json({ error: "ads must be an array" }); return; }
  type AdInput = Record<string, unknown>;
  const valid: typeof classifiedAdsTable.$inferInsert[] = (ads as AdInput[])
    .filter(a => a.title && a.description && a.category && a.location && a.contactName)
    .map(a => ({
      marketplaceRegion: a.marketplaceRegion as "uk" | "us",
      title:       String(a.title).trim(),
      description: String(a.description).trim(),
      category:    String(a.category),
      subcategory: a.subcategory ? String(a.subcategory) : null,
      type:        (a.type as string) === "wanted" ? "wanted" : "offer",
      price:       a.price != null ? String(a.price) : null,
      priceLabel:  a.priceLabel ? String(a.priceLabel) : null,
      negotiable:  Boolean(a.negotiable),
      condition:   a.condition ? String(a.condition) : null,
      location:    String(a.location).trim(),
      contactName: String(a.contactName).trim(),
      contactEmail:null,
      contactPhone:a.contactPhone ? String(a.contactPhone) : null,
      urgency:     null,
      photos:      null,
      externalLink:a.externalLink ? String(a.externalLink) : null,
    }));

  if (valid.length !== ads.length) {
    res.status(400).json({ error: "Every ad must contain title, description, category, location and contactName", invalidCount: ads.length - valid.length }); return;
  }

  if (valid.length === 0) {
    res.status(400).json({ error: "No valid ads in payload (need title, description, category, location, contactName)" }); return;
  }

  await db.insert(classifiedAdsTable).values(valid);
  req.log.info({ imported: valid.length }, "admin batch-imported classifieds");
  res.status(201).json({ imported: valid.length });
});

router.delete("/admin/classifieds/:id", requireAdmin, async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "invalid id" }); return; }
  await db.update(classifiedAdsTable).set({ status: "deleted" }).where(eq(classifiedAdsTable.id, id));
  res.json({ ok: true });
});

export default router;
