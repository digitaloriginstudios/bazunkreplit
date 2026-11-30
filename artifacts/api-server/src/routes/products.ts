import { featureEnabled } from "../lib/featureFlags.js";
import { listingShipping, shippingCountry, shippingZone } from "../lib/listingShipping.js";
import { COMPLETE_THIRD_LEVEL_LIBRARY } from "../data/thirdLevelLibrary.js";
import { Router, raw } from "express";
import { sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { db } from "@workspace/db";
import { requireAdmin } from "../middlewares/adminAuth.js";
import { logger } from "../lib/logger.js";
import { authenticatedSellerEmail } from "../lib/authenticatedSeller.js";

import { ensureListingVideoTables, listingVideoLimit } from "../lib/listingVideo.js";
import { isBanned } from "../lib/banned.js";

const router = Router();

router.post("/seller/products/video-upload", async (req, res, next) => {
  const sellerEmail = await authenticatedSellerEmail(req, res);
  if (!sellerEmail) return;
  if (await isBanned(sellerEmail)) { res.status(403).json({ error: "This account cannot upload videos." }); return; }
  res.locals.videoSeller = sellerEmail;
  next();
}, raw({ type: ["video/mp4", "video/webm"], limit: listingVideoLimit, inflate: false }), async (req, res) => {
  const mime = req.is("video/mp4") || req.is("video/webm");
  const bytes = req.body;
  if (!Buffer.isBuffer(bytes) || bytes.length < 16 ||
      (mime === "video/mp4" ? bytes.toString("ascii", 4, 8) !== "ftyp" :
        mime !== "video/webm" || bytes.readUInt32BE(0) !== 0x1a45dfa3)) {
    res.status(400).json({ error: "Choose a valid MP4 or WebM video up to 25 MB." }); return;
  }
  try {
    await ensureListingVideoTables();
    const id = randomUUID();
    await db.execute(sql`INSERT INTO listing_video_uploads (seller_email,id,mime,data_base64)
      VALUES (${res.locals.videoSeller},${id},${mime},${bytes.toString("base64")})
      ON CONFLICT (seller_email) DO UPDATE SET id=EXCLUDED.id,mime=EXCLUDED.mime,
        data_base64=EXCLUDED.data_base64,created_at=NOW()`);
    res.status(201).json({ id });
  } catch (err) {
    logger.error({ err }, "Listing video upload failed");
    res.status(503).json({ error: "Could not store video. Try again." });
  }
});

// Persistent listing image uploads. Stored in PostgreSQL rather than ephemeral Render files.
router.get("/listing-media/:id", async (req,res)=>{
 const id=String(req.params.id||"");
 if(!/^[0-9a-f-]{36}$/i.test(id)){res.status(400).end();return;}
 try {
   const rows=await db.execute(sql`SELECT mime,data_base64 FROM listing_media_assets WHERE id=${id}`).then(r=>r.rows as any[]);
   if(!rows.length){res.status(404).end();return;}
   const isVideo = String(rows[0].mime).startsWith("video/");
   if (isVideo && !await featureEnabled("product_video")) { res.setHeader("Cache-Control","no-store"); res.status(503).json({error:"Product videos temporarily unavailable",feature:"product_video",disabled:true}); return; }
   res.setHeader("Content-Type",String(rows[0].mime));
   res.setHeader("Cache-Control",isVideo ? "no-store" : "public,max-age=31536000,immutable");
   const bytes = Buffer.from(String(rows[0].data_base64), "base64");
   res.setHeader("X-Content-Type-Options", "nosniff");
   if (String(rows[0].mime).startsWith("video/")) {
     res.setHeader("Accept-Ranges", "bytes");
     const range = req.range(bytes.length);
     if (range === -1) {
       res.setHeader("Content-Range", `bytes */${bytes.length}`);
       res.status(416).end();
       return;
     }
     if (Array.isArray(range) && range.type === "bytes" && range.length === 1) {
       const [{ start, end }] = range;
       res.setHeader("Content-Range", `bytes ${start}-${end}/${bytes.length}`);
       res.status(206).send(bytes.subarray(start, end + 1));
       return;
     }
   }
   res.send(bytes);
 } catch(err){logger.warn({err},"Listing media unavailable");res.status(404).end();}
});
router.post("/admin/products/media-upload",requireAdmin,async(req,res)=>{
 const {filename,dataUrl}=req.body||{};
 if(typeof filename!=="string"||filename.length>180||typeof dataUrl!=="string"||dataUrl.length>4500000){res.status(400).json({error:"Upload a JPG, PNG or WebP under 3 MB"});return;}
 const matched=new RegExp("^data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$").exec(dataUrl);
 if(!matched){res.status(400).json({error:"Unsupported image format"});return;}
 const bytes=Buffer.from(matched[2],"base64");
 if(bytes.length<32||bytes.length>3145728){res.status(400).json({error:"Image must be under 3 MB"});return;}
 const mime=matched[1];
 const correct=mime==="image/png"&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||
 mime==="image/jpeg"&&bytes[0]===255&&bytes[1]===216||
 mime==="image/webp"&&bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP";
 if(!correct){res.status(400).json({error:"Invalid image file"});return;}
 try{
  await db.execute(sql`CREATE TABLE IF NOT EXISTS listing_media_assets (id TEXT PRIMARY KEY, filename TEXT NOT NULL, mime TEXT NOT NULL, data_base64 TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  const id=randomUUID();
  await db.execute(sql`INSERT INTO listing_media_assets(id,filename,mime,data_base64) VALUES(${id},${filename},${mime},${matched[2]})`);
  res.status(201).json({url:"https://bazunk-api-ifqs.onrender.com/api/listing-media/"+id});
 }catch(err){logger.error({err},"Listing image upload failed");res.status(503).json({error:"Could not store image"});}
});
router.post("/seller/products/media-upload",async(req,res)=>{
 const sellerEmail=await authenticatedSellerEmail(req,res);
 if(!sellerEmail)return;
 const {filename,dataUrl}=req.body||{};
 if(typeof filename!=="string"||filename.length>180||typeof dataUrl!=="string"||dataUrl.length>4500000){res.status(400).json({error:"Upload a JPG, PNG or WebP under 3 MB"});return;}
 const matched=new RegExp("^data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$").exec(dataUrl);
 if(!matched){res.status(400).json({error:"Unsupported image format"});return;}
 const bytes=Buffer.from(matched[2],"base64");
 if(bytes.length<32||bytes.length>3145728){res.status(400).json({error:"Image must be under 3 MB"});return;}
 const mime=matched[1];
 const correct=mime==="image/png"&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||
 mime==="image/jpeg"&&bytes[0]===255&&bytes[1]===216||
 mime==="image/webp"&&bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP";
 if(!correct){res.status(400).json({error:"Invalid image file"});return;}
 try{
  await db.execute(sql`CREATE TABLE IF NOT EXISTS listing_media_assets (id TEXT PRIMARY KEY, filename TEXT NOT NULL, mime TEXT NOT NULL, data_base64 TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  const id=randomUUID();
  await db.execute(sql`INSERT INTO listing_media_assets(id,filename,mime,data_base64) VALUES(${id},${filename},${mime},${matched[2]})`);
  res.status(201).json({url:"https://bazunk-api-ifqs.onrender.com/api/listing-media/"+id});
 }catch(err){logger.error({err},"Listing image upload failed");res.status(503).json({error:"Could not store image"});}
});
router.use("/admin/products", requireAdmin);
router.use("/admin/categories", requireAdmin);

// Populate complete third-level taxonomy idempotently. Existing names and visibility are never changed.
let seedPromise:Promise<void>|undefined;
async function ensureCompleteThirdLevelLibrary(){
 await ensureDeletedThirdLevelTable();
 if(!seedPromise)seedPromise=(async()=>{
  const batches=[] as (typeof COMPLETE_THIRD_LEVEL_LIBRARY[number])[][];
  for(let i=0;i<COMPLETE_THIRD_LEVEL_LIBRARY.length;i+=120)batches.push(COMPLETE_THIRD_LEVEL_LIBRARY.slice(i,i+120) as any);
  for(const batch of batches)await db.execute(sql`INSERT INTO third_level_categories(category,subcategory,slug,name,visible,sort_order)
   SELECT candidate.* FROM (VALUES ${sql.join(batch.map(v=>sql`(${v.category},${v.subcategory},${v.slug},${v.name},FALSE,${v.sort_order}::integer)`),sql`,`)}) AS candidate(category,subcategory,slug,name,visible,sort_order)
   WHERE NOT EXISTS (SELECT 1 FROM deleted_third_level_categories deleted WHERE deleted.category=candidate.category AND deleted.subcategory=candidate.subcategory AND deleted.slug=candidate.slug)
   ON CONFLICT(category,subcategory,slug) DO NOTHING`);
 })().catch(e=>{seedPromise=undefined;throw e});
 return seedPromise;
}
// Seed on server startup as well as on reads; existing records are untouched.
void ensureCompleteThirdLevelLibrary().catch(err=>logger.error({err},"Initial taxonomy population unavailable"));

async function ensureDeletedThirdLevelTable(){await db.execute(sql`CREATE TABLE IF NOT EXISTS deleted_third_level_categories(category TEXT NOT NULL,subcategory TEXT NOT NULL,slug TEXT NOT NULL,deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(category,subcategory,slug))`);}
// Admin-managed third-level taxonomy overrides; nullable listing values remain backwards compatible.
router.get("/taxonomy/third-level", async (_req, res) => {
  try {
    const rows = await db.execute(sql`SELECT category, subcategory, slug, name, visible, sort_order FROM third_level_categories ORDER BY category, subcategory, sort_order, name`);
    res.json({ categories: rows.rows });
  } catch (err) {
    logger.error({ err }, "Third-level taxonomy unavailable");
    res.status(503).json({ error: "Taxonomy unavailable" });
  }
});
router.get("/admin/taxonomy/third-level", requireAdmin, async (_req, res) => {
  try {
    const rows = await db.execute(sql`SELECT category, subcategory, slug, name, visible, sort_order FROM third_level_categories ORDER BY category, subcategory, sort_order, name`);
    res.json({ categories: rows.rows });
  } catch (err) { res.status(500).json({ error: "Could not load taxonomy" }); }
});
// Safe bulk creation: never overwrite an existing taxonomy entry or its visibility.
router.post("/admin/taxonomy/third-level/seed",requireAdmin,async(req,res)=>{
 const input=req.body?.categories;
 if(!Array.isArray(input)||input.length>1600){res.status(400).json({error:"Invalid taxonomy library"});return;}
 const seen=new Set<string>();
 const entries:{category:string;subcategory:string;slug:string;name:string;sortOrder:number}[]=[];
 for(const v of input){
  const category=String(v.category??""),subcategory=String(v.subcategory??""),slug=String(v.slug??""),name=String(v.name??"").trim();
  const key=category+":"+subcategory+":"+slug;
  if(![category,subcategory,slug].every(x=>/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(x))||!name||name.length>100||seen.has(key)){res.status(400).json({error:"Invalid or duplicate taxonomy entry"});return;}
  seen.add(key);entries.push({category,subcategory,slug,name,sortOrder:Math.max(0,Math.min(9999,Number(v.sort_order)||0))});
 }
 try{
  await ensureDeletedThirdLevelTable();
  let created=0;
  await db.transaction(async tx=>{for(const v of entries){
   const inserted=await tx.execute(sql`INSERT INTO third_level_categories(category,subcategory,slug,name,visible,sort_order) SELECT ${v.category},${v.subcategory},${v.slug},${v.name},FALSE,${v.sortOrder} WHERE NOT EXISTS (SELECT 1 FROM deleted_third_level_categories WHERE category=${v.category} AND subcategory=${v.subcategory} AND slug=${v.slug}) ON CONFLICT(category,subcategory,slug) DO NOTHING RETURNING slug`);
   if(inserted.rows.length)created++;
  }});
  res.json({created,total:entries.length});
 }catch(err){logger.error({err},"Third-level seed failed");res.status(503).json({error:"Unable to populate taxonomy"});}
});
router.delete("/admin/taxonomy/third-level",requireAdmin,async(req,res)=>{
 const {category,subcategory,slug}=req.body??{};
 if(![category,subcategory,slug].every(v=>typeof v==="string"&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v))){res.status(400).json({error:"Invalid category identifier"});return;}
 try{
  await ensureDeletedThirdLevelTable();
  await db.transaction(async tx=>{
   await tx.execute(sql`INSERT INTO deleted_third_level_categories(category,subcategory,slug) VALUES(${category},${subcategory},${slug}) ON CONFLICT DO NOTHING`);
   await tx.execute(sql`DELETE FROM third_level_categories WHERE category=${category} AND subcategory=${subcategory} AND slug=${slug}`);
  });
  res.json({deleted:true});
 }catch(err){logger.error({err},"Delete third-level category failed");res.status(503).json({error:"Could not delete category"});}
});
router.put("/admin/taxonomy/third-level", requireAdmin, async (req, res) => {
  try {
    const items = req.body?.categories;
    if (!Array.isArray(items) || items.length > 1600) { res.status(400).json({ error: "Invalid taxonomy" }); return; }
    const cleaned: { category: string; subcategory: string; name: string; slug: string; visible: boolean; sortOrder: number }[] = [];
    for (const item of items) {
      const category = String(item.category ?? ""), subcategory = String(item.subcategory ?? "");
      const name = String(item.name ?? "").trim().slice(0, 100);
      const slug = String(item.slug ?? "").trim();
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(category) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subcategory) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !name) { res.status(400).json({ error: "Invalid category, subcategory or slug" }); return; }
      cleaned.push({ category, subcategory, name, slug, visible: item.visible !== false, sortOrder: Math.max(0, Math.min(9999, Number(item.sort_order) || 0)) });
    }
    if (cleaned.length) {
      const payload = JSON.stringify(cleaned);
      await db.execute(sql`INSERT INTO third_level_categories (category,subcategory,slug,name,visible,sort_order)
        SELECT x.category,x.subcategory,x.slug,x.name,x.visible,x.sort_order
        FROM jsonb_to_recordset(${payload}::jsonb) AS x(category text,subcategory text,slug text,name text,visible boolean,sort_order integer)
        ON CONFLICT (category,subcategory,slug) DO UPDATE SET name=EXCLUDED.name,visible=EXCLUDED.visible,sort_order=EXCLUDED.sort_order`);
    }
    res.json({ saved: cleaned.length });
  } catch (err) { logger.error({ err }, "Taxonomy save failed"); res.status(500).json({ error: "Taxonomy save failed" }); }
});

// Read-only listing evidence for third-level taxonomy proposals; no records are reclassified here.
router.get("/admin/taxonomy/listing-evidence", requireAdmin, async (_req,res)=>{
 try{
  const rows=await db.execute(sql`SELECT category,COALESCE(subcategory,'') AS subcategory, COUNT(*)::int AS count,
    (ARRAY_AGG(LEFT(title,140) ORDER BY id DESC))[1:8] AS titles
    FROM listings GROUP BY category,subcategory ORDER BY count DESC LIMIT 350`);
  res.json({groups:rows.rows});
 }catch(err){logger.error({err},"Taxonomy evidence unavailable");res.status(503).json({error:"Cannot load listing evidence"});}
});
// First- and second-level presentation overrides. Slugs are immutable so listing references survive renames.
router.get("/taxonomy/category-overrides", async (_req,res)=>{
 try{
  await db.execute(sql`CREATE TABLE IF NOT EXISTS category_display_overrides (category_slug TEXT NOT NULL, subcategory_slug TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, visible BOOLEAN NOT NULL DEFAULT TRUE, PRIMARY KEY(category_slug,subcategory_slug))`);
  const rows=await db.execute(sql`SELECT category_slug,subcategory_slug,name,sort_order,visible FROM category_display_overrides ORDER BY sort_order,name`);
  res.json({overrides:rows.rows});
 }catch(err){logger.error({err},"Category overrides failed");res.status(503).json({error:"Category overrides unavailable"});}
});
router.put("/admin/taxonomy/category-overrides",requireAdmin,async(req,res)=>{
 const rows=req.body?.overrides;
 if(!Array.isArray(rows)||rows.length>700){res.status(400).json({error:"Invalid category data"});return;}
 const cleaned: {category_slug:string;subcategory_slug:string;name:string;sort_order:number;visible:boolean}[]=[];
 const seen=new Set<string>();
 for(const v of rows){
  const category_slug=String(v.category_slug??""),subcategory_slug=String(v.subcategory_slug??""),name=String(v.name??"").trim();
  const key=category_slug+":"+subcategory_slug;
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(category_slug)||(subcategory_slug&&!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subcategory_slug))||!name||name.length>100||seen.has(key)){res.status(400).json({error:"Invalid or duplicate category names/slugs"});return;}
  seen.add(key);
  cleaned.push({category_slug,subcategory_slug,name,sort_order:Math.max(0,Math.min(9999,Math.trunc(Number(v.sort_order)||0))),visible:v.visible!==false});
 }
 try{
  await db.execute(sql`CREATE TABLE IF NOT EXISTS category_display_overrides (category_slug TEXT NOT NULL, subcategory_slug TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, visible BOOLEAN NOT NULL DEFAULT TRUE, PRIMARY KEY(category_slug,subcategory_slug))`);
  if(cleaned.length) await db.transaction(async tx => {
   const overridesPayload=JSON.stringify(cleaned);
   await tx.execute(sql`INSERT INTO category_display_overrides(category_slug,subcategory_slug,name,sort_order,visible)
    SELECT x.category_slug,x.subcategory_slug,x.name,x.sort_order,x.visible
    FROM jsonb_to_recordset(${overridesPayload}::jsonb) AS x(category_slug text,subcategory_slug text,name text,sort_order integer,visible boolean)
    ON CONFLICT(category_slug,subcategory_slug) DO UPDATE SET name=EXCLUDED.name,sort_order=EXCLUDED.sort_order,visible=EXCLUDED.visible`);
   const settingRows=cleaned.flatMap(v=>{const suffix=v.subcategory_slug?"__"+v.subcategory_slug:"";const state=v.visible?"active":"hidden";return [{key:"category_visible_"+v.category_slug+suffix,value:v.visible?"true":"false"},{key:"category_display_"+v.category_slug+suffix,value:state}]});
   const settingsPayload=JSON.stringify(settingRows);
   await tx.execute(sql`INSERT INTO site_settings(key,value,updated_at)
    SELECT x.key,x.value,NOW() FROM jsonb_to_recordset(${settingsPayload}::jsonb) AS x(key text,value text)
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()
    WHERE NOT starts_with(site_settings.key, 'category_display_')
      OR (site_settings.value='active') IS DISTINCT FROM (EXCLUDED.value='active')`);
  });
  res.json({saved:cleaned.length});
 }catch(err){logger.error({err},"Category overrides save failed");res.status(503).json({error:"Could not save categories"});}
});
// ── Categories ────────────────────────────────────────────────────────────────

router.get("/admin/categories", async (_req, res) => {
  try {
    const rows = await db.execute(sql`
      SELECT pc.id, pc.name, pc.slug, pc.description, pc.created_at,
        (SELECT COUNT(*)::int FROM products WHERE category_id = pc.id) AS product_count
      FROM product_categories pc ORDER BY pc.name
    `).then(r => r.rows);
    res.json({ categories: rows });
  } catch (err) {
    logger.error({ err }, "Failed to list categories");
    res.status(500).json({ error: "Failed to list categories" });
  }
});

router.post("/admin/categories", async (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name) { res.status(400).json({ error: "name required" }); return; }
    const slug = (name as string).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const id = randomUUID();
    const [row] = await db.execute(sql`
      INSERT INTO product_categories (id, name, slug, description)
      VALUES (${id}, ${name}, ${slug}, ${description ?? null})
      ON CONFLICT (slug) DO UPDATE SET name = ${name}, description = ${description ?? null}
      RETURNING *
    `).then(r => r.rows as any[]);
    res.status(201).json(row);
  } catch (err) {
    logger.error({ err }, "Failed to create category");
    res.status(500).json({ error: "Failed to create category" });
  }
});

router.put("/admin/categories/:id", async (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name) { res.status(400).json({ error: "name required" }); return; }
    const slug = (name as string).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const [row] = await db.execute(sql`
      UPDATE product_categories SET name = ${name}, slug = ${slug}, description = ${description ?? null}
      WHERE id = ${req.params.id} RETURNING *
    `).then(r => r.rows as any[]);
    if (!row) { res.status(404).json({ error: "Category not found" }); return; }
    res.json(row);
  } catch (err) {
    logger.error({ err }, "Failed to update category");
    res.status(500).json({ error: "Failed to update category" });
  }
});

router.delete("/admin/categories/:id", async (req, res) => {
  try {
    await db.execute(sql`DELETE FROM product_categories WHERE id = ${req.params.id}`);
    res.json({ success: true });
  } catch (err) {
    logger.error({ err }, "Failed to delete category");
    res.status(500).json({ error: "Failed to delete category" });
  }
});

// ── Products: Export (must come before /:id routes) ──────────────────────────

router.get("/admin/products/export", async (req, res) => {
  try {
    const status = (req.query.status as string) ?? "";
    const rows = await db.execute(sql`
      SELECT p.id, p.title, p.description, p.price, pc.slug AS category_slug,
        p.condition, p.inventory, p.status, p.tags, p.images, p.seller_email
      FROM products p LEFT JOIN product_categories pc ON pc.id = p.category_id
      WHERE (${status} = '' OR p.status = ${status})
      ORDER BY p.created_at DESC
    `).then(r => r.rows as any[]);

    const esc = (v: string) => `"${(v ?? "").replace(/"/g, '""')}"`;
    const header = "id,title,description,price,category_slug,condition,inventory,status,tags,image_url,seller_email";
    const lines = rows.map(r => {
      const imgs: string[] = Array.isArray(r.images) ? r.images : (r.images ? JSON.parse(r.images) : []);
      return [r.id, esc(r.title), esc(r.description ?? ""), r.price, r.category_slug ?? "",
        r.condition ?? "new", r.inventory ?? 0, r.status ?? "pending",
        esc(r.tags ?? ""), imgs[0] ?? "", r.seller_email ?? ""].join(",");
    });

    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="products-${Date.now()}.csv"`);
    res.send([header, ...lines].join("\n"));
  } catch (err) {
    logger.error({ err }, "Failed to export products");
    res.status(500).json({ error: "Failed to export products" });
  }
});

// ── Products: Import ──────────────────────────────────────────────────────────

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else { inQuotes = !inQuotes; }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim()); current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

router.post("/admin/products/import", async (req, res) => {
  try {
    const { csv } = req.body;
    if (!csv) { res.status(400).json({ error: "csv required" }); return; }

    const lines = (csv as string).split("\n").map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) { res.json({ imported: 0, errors: [] }); return; }

    const headers = parseCSVLine(lines[0]).map(h => h.toLowerCase());
    const get = (row: string[], field: string) => {
      const i = headers.indexOf(field);
      return i >= 0 ? row[i] ?? "" : "";
    };

    let imported = 0;
    const errors: string[] = [];

    for (let i = 1; i < lines.length; i++) {
      const row = parseCSVLine(lines[i]);
      const title = get(row, "title");
      if (!title) { errors.push(`Row ${i}: missing title`); continue; }

      const categorySlug = get(row, "category_slug");
      let categoryId: string | null = null;
      if (categorySlug) {
        const [cat] = await db.execute(
          sql`SELECT id FROM product_categories WHERE slug = ${categorySlug}`
        ).then(r => r.rows as any[]);
        categoryId = cat?.id ?? null;
      }

      const price = parseFloat(get(row, "price")) || 0;
      const inventory = parseInt(get(row, "inventory")) || 0;
      const rawStatus = get(row, "status");
      const status = ["pending", "approved", "rejected"].includes(rawStatus) ? rawStatus : "pending";
      const imageUrl = get(row, "image_url");
      const images = JSON.stringify(imageUrl ? [imageUrl] : []);
      const condition = get(row, "condition") || "new";

      await db.execute(sql`
        INSERT INTO products (id, title, description, price, category_id, condition, inventory, status, tags, images, seller_email)
        VALUES (
          ${randomUUID()}, ${title}, ${get(row, "description") || null}, ${price},
          ${categoryId}, ${condition}, ${inventory}, ${status},
          ${get(row, "tags") || null}, ${images}::jsonb, ${get(row, "seller_email") || null}
        )
      `);
      imported++;
    }

    logger.info({ imported }, "Products imported");
    res.json({ imported, errors });
  } catch (err) {
    logger.error({ err }, "Failed to import products");
    res.status(500).json({ error: "Failed to import products" });
  }
});


router.post("/admin/products/csv-listings", async(req,res)=>{
 const {rows,sellerEmail,region="us"}=req.body||{};
 if(!Array.isArray(rows)||rows.length<1||rows.length>100||typeof sellerEmail!=="string"||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sellerEmail)||!["us","uk"].includes(region)){
  res.status(400).json({error:"Provide 1–100 rows, valid seller email and marketplace region"});return;
 }
 const results:{line:number;status:string;message?:string}[]=[];
 const email=sellerEmail.trim().toLowerCase();
 for(let i=0;i<rows.length;i++){
  const r=rows[i]||{};
  const title=String(r.title||"").trim(),category=String(r.category||"").trim();
  const price=Number(r.price),quantity=Number(r.quantity??1),sku=String(r.sku||"").trim();
  if(!title||title.length>180||!category||!Number.isFinite(price)||price<=0||price>1000000||!Number.isInteger(quantity)||quantity<0||quantity>100000||sku.length>120){
   results.push({line:i+2,status:"error",message:"Invalid title, category, price, stock or SKU"});continue;
  }
  const currency=String(r.currency||"USD").toUpperCase();
  if(!["USD","GBP","EUR"].includes(currency)){results.push({line:i+2,status:"error",message:"Invalid currency"});continue;}
  const image=String(r.image_url||"").trim();
  if(image&&(!/^https:\/\//i.test(image)||image.length>2000)){results.push({line:i+2,status:"error",message:"Image must be an HTTPS URL"});continue;}
  try{
   if(sku){
    const duplicates=await db.execute(sql`SELECT id FROM listings WHERE LOWER(seller_email)=${email} AND sku=${sku} LIMIT 1`).then(x=>x.rows);
    if(duplicates.length){results.push({line:i+2,status:"skipped",message:"SKU already exists"});continue;}
   }
   const specs=JSON.stringify({marketplace_region:region,import_source:"admin_csv"});
   await db.execute(sql`INSERT INTO listings(title,description,price,currency,category,condition,image,seller_email,status,quantity,sku,ship_origin,ship_zone,shipping_price,handling_charge,tags,specifications)
    VALUES(${title},${String(r.description||title).slice(0,10000)},${price.toFixed(2)},${currency},${category},${String(r.condition||"brand-new").slice(0,80)},${image||null},${email},'draft',${quantity},${sku||null},${String(r.ship_origin||"USA").slice(0,80)},${String(r.ship_zone||"international").slice(0,80)},${String(r.shipping_price||"0")},${String(r.handling_charge||"0")},${String(r.tags||"").slice(0,1000)},${specs})`);
   results.push({line:i+2,status:"created"});
  }catch(err){logger.error({err},"Admin CSV listing row failed");results.push({line:i+2,status:"error",message:"Database insert failed"});}
 }
 res.json({results,created:results.filter(x=>x.status==="created").length,skipped:results.filter(x=>x.status==="skipped").length});
});

// ── Products: CRUD ────────────────────────────────────────────────────────────

router.get("/admin/products", async (req, res) => {
  try {
    const search = (req.query.search as string) ?? "";
    const status = (req.query.status as string) ?? "";
    const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);
    const offset = parseInt(req.query.offset as string) || 0;
    const searchPat = "%" + search + "%";

    // Map admin status labels to listings statuses
    const dbStatus = status === "approved" ? "active" : status === "rejected" ? "rejected" : status;

    const rows = await db.execute(sql`
      SELECT
        id::text AS id, title, description, price::float AS price,
        status, condition, seller_email, seller_name,
        category AS category_slug, category AS category_name, subcategory, subsubcategory,
        image AS images, created_at, updated_at, specifications, currency,
        NULL AS inventory, tags, '[]'::text AS variants, category AS category_id
      FROM listings
      WHERE (${search} = '' OR title ILIKE ${searchPat} OR description ILIKE ${searchPat})
        AND (${dbStatus} = '' OR status = ${dbStatus})
      ORDER BY created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `).then(r => r.rows as any[]);

    const mappedRows = rows.map((r: any) => ({
      ...r,
      images: r.images ? [r.images] : [],
      status: r.status === "active" ? "approved" : r.status,
    }));

    const [{ count }] = await db.execute(sql`
      SELECT COUNT(*)::int AS count FROM listings
      WHERE (${search} = '' OR title ILIKE ${searchPat} OR description ILIKE ${searchPat})
        AND (${dbStatus} = '' OR status = ${dbStatus})
    `).then(r => r.rows as any[]);

    res.json({ products: mappedRows, total: count });
  } catch (err) {
    logger.error({ err }, "Failed to list products");
    res.status(500).json({ error: "Failed to list products" });
  }
});

router.post("/admin/products", async (req, res) => {
  try {
    const { title, description, price, category_id, condition, inventory, status, tags, images, variants, seller_email } = req.body;
    if (!title) { res.status(400).json({ error: "title required" }); return; }
    const id = randomUUID();
    const [row] = await db.execute(sql`
      INSERT INTO products (id, title, description, price, category_id, condition, inventory, status, tags, images, variants, seller_email)
      VALUES (
        ${id}, ${title}, ${description ?? null}, ${price ?? 0},
        ${category_id ?? null}, ${condition ?? "new"}, ${inventory ?? 0},
        ${status ?? "pending"}, ${tags ?? null},
        ${JSON.stringify(images ?? [])}::jsonb,
        ${JSON.stringify(variants ?? [])}::jsonb,
        ${seller_email ?? null}
      )
      RETURNING *
    `).then(r => r.rows as any[]);
    logger.info({ id, title }, "Product created");
    res.status(201).json(row);
  } catch (err) {
    logger.error({ err }, "Failed to create product");
    res.status(500).json({ error: "Failed to create product" });
  }
});

router.get("/admin/products/:id", async (req, res) => {
  try {
    const [row] = await db.execute(sql`
      SELECT id::text AS id, public_id, title, description, price::float AS price,
        status, condition, seller_email, seller_name, seller_username,
        category AS category_id, category AS category_slug, category AS category_name,
        subcategory, image, tags, specifications, currency, price_gbp,
        ship_origin, ship_origin_other, ship_zone, shipping_price, handling_charge, quantity,
        created_at, updated_at
      FROM listings WHERE id = ${parseInt(req.params.id) || 0}
    `).then(r => r.rows as any[]);
    if (!row) { res.status(404).json({ error: "Product not found" }); return; }
    let specs: Record<string, any> = {};
    try { specs = row.specifications ? JSON.parse(row.specifications) : {}; } catch { specs = {}; }
    res.json({
      ...row,
      ...listingShipping(row.ship_origin, row.ship_zone, row.ship_origin_other, specs),
      images: Array.isArray(specs.admin_gallery_images) && specs.admin_gallery_images.length ? specs.admin_gallery_images : (row.image ? [row.image] : []),
      variants: Array.isArray(specs.admin_variants) ? specs.admin_variants : [],
      status: row.status === "active" ? "approved" : row.status,
      inventory: Number(row.quantity ?? specs.inventory ?? 1),
      brand: String(specs.brand ?? ""),
      sku: String(specs.sku ?? row.public_id ?? ""),
      ships_from: String(specs.ships_from ?? specs.source_country ?? ""),
      ships_from_location: String(specs.ships_from_location ?? specs.source_item_location ?? ""),
      ships_to: String(specs.ships_to ?? ""),
      shipping_price: row.shipping_price ?? specs.shipping_price ?? specs.shipping ?? "",
      handling_charge: row.handling_charge ?? specs.handling_charge ?? "",
      free_shipping: Boolean(specs.free_shipping ?? (String(specs.source_shipping_label ?? "").toLowerCase() === "free")),
      dispatch_time: String(specs.dispatch_time ?? ""),
      delivery_estimate: String(specs.delivery_estimate ?? ""),
      source: specs.source ?? null,
      source_url: specs.ebay_url ?? specs.amazon_url ?? specs.aliexpress_url ?? specs.supplier_url ?? null,
      source_item_id: specs.item_id ?? specs.asin ?? specs.product_id ?? specs.supplier_id ?? null,
      source_condition: specs.source_condition ?? null,
      source_price: specs.ebay_price ?? specs.amazon_price ?? specs.supplier_price ?? null,
      source_postage: specs.source_shipping_label ?? specs.shipping ?? null,
      last_source_check: specs.last_source_check ?? specs.last_synced_at ?? null,
      markup_pct: specs.markup_pct ?? specs.markup ?? null,
      minimum_profit: specs.minimum_profit ?? null,
      specifications_object: specs,
    });
  } catch (err) {
    logger.error({ err }, "Failed to get product");
    res.status(500).json({ error: "Failed to get product" });
  }
});

router.put("/admin/products/:id", async (req, res) => {
  try {
    const {
      title, description, price, condition, status, category_id, subcategory, subsubcategory,
      seller_email, tags, images, currency, inventory, brand, sku,
      ships_from, ships_from_location, ships_to, shipping_price, handling_charge, free_shipping,
      dispatch_time, delivery_estimate, shipOrigin, shipZone,
    } = req.body;
    if (!title) { res.status(400).json({ error: "title required" }); return; }
    const id = parseInt(req.params.id) || 0;
    const [current] = await db.execute(sql`SELECT specifications, ship_origin, ship_zone, ship_origin_other, shipping_price, handling_charge, price, price_gbp, currency FROM listings WHERE id = ${id}`)
      .then(r => r.rows as any[]);
    if (!current) { res.status(404).json({ error: "Product not found" }); return; }
    let specs: Record<string, any> = {};
    try { specs = current.specifications ? JSON.parse(current.specifications) : {}; } catch { specs = {}; }
    const origin = shipOrigin === undefined ? current.ship_origin : shipOrigin === "Other" ? "Other" : shippingCountry(shipOrigin);
    const zone = shipZone === undefined ? current.ship_zone : shippingZone(shipZone);
    if ((shipOrigin && !origin) || (shipZone && !zone) || (shipZone === "domestic" && !shippingCountry(origin))) {
      res.status(400).json({ error: "Select a valid ship-from country and delivery destination." }); return;
    }
    const postage = free_shipping === true ? 0 : shipping_price === undefined ? current.shipping_price : shipping_price === "" ? null : Number(shipping_price);
    const handling = handling_charge === undefined ? current.handling_charge : handling_charge === "" ? null : Number(handling_charge);
    if ([postage, handling].some(value => value !== null && (!Number.isFinite(Number(value)) || Number(value) < 0))) {
      res.status(400).json({ error: "Enter a valid postage price and handling charge." }); return;
    }
    // Admin-editable merchandising/fulfilment fields live alongside private source metadata.
    // Source identifiers/prices are intentionally preserved so manual edits never break syncing.
    Object.assign(specs, {
      inventory: Math.max(0, Number(inventory ?? specs.inventory ?? 1)),
      brand: brand ?? "", sku: sku ?? "",
      ships_from: shipOrigin === undefined ? ships_from ?? specs.ships_from : origin ?? "",
      ships_from_location: ships_from_location ?? specs.ships_from_location ?? "",
      ships_to: shipZone === undefined ? ships_to ?? specs.ships_to : zone ?? "",
      shipping_price: postage, handling_charge: handling,
      free_shipping: Boolean(free_shipping), dispatch_time: dispatch_time ?? "",
      delivery_estimate: delivery_estimate ?? "",
      admin_gallery_images: Array.isArray(images)?images.slice(0,12):specs.admin_gallery_images,
      admin_variants: Array.isArray(req.body.variants)?req.body.variants.slice(0,50):specs.admin_variants,
      admin_manual_override: true,
      admin_manual_override_at: new Date().toISOString(),
    });
    const stock = inventory === undefined ? null : Number(inventory);
    if (stock !== null && (!Number.isInteger(stock) || stock < 0 || stock > 2147483647)) {
      res.status(400).json({ error: "Enter a non-negative whole-number quantity." }); return;
    }
    const dbStatus = status === "approved" ? "active" : status ?? "pending";
    const image = Array.isArray(images) && images.length ? String(images[0]) : null;
    const [row] = await db.execute(sql`
      UPDATE listings SET
        title = ${title}, description = ${description ?? ""}, price = ${price ?? 0},
        price_gbp = ${Number(price ?? 0) === Number(current.price) && (currency ?? "GBP") === current.currency ? current.price_gbp : price ?? 0}, currency = ${currency ?? "GBP"},
        category = ${category_id || "other"}, subcategory = ${subcategory || null},
        subsubcategory = ${subcategory && typeof subsubcategory === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subsubcategory) ? subsubcategory : null},
        condition = ${condition ?? "used"}, status = ${dbStatus},
        seller_email = ${seller_email ?? ""}, tags = ${tags || null}, image = ${image},
        ship_origin = ${origin ?? null}, ship_zone = ${zone ?? null},
        ship_origin_other = ${ships_from_location === undefined ? current.ship_origin_other : String(ships_from_location).trim().slice(0, 120) || null},
        shipping_price = ${postage}, handling_charge = ${handling}, quantity = COALESCE(${stock}::integer, quantity),
        specifications = ${JSON.stringify(specs)}, updated_at = NOW()
      WHERE id = ${id} RETURNING id::text, title, status
    `).then(r => r.rows as any[]);
    res.json({ ...row, status: row.status === "active" ? "approved" : row.status });
  } catch (err) {
    logger.error({ err }, "Failed to update product");
    res.status(500).json({ error: "Failed to update product" });
  }
});

// Manage listing galleries and variants without rewriting source/import metadata.
router.patch("/admin/products/:id/media-variants",async(req,res)=>{
 const id=Number(req.params.id);
 if(!Number.isSafeInteger(id)||id<1){res.status(400).json({error:"Invalid listing ID"});return;}
 const {images,variants}=req.body??{};
 if(images===undefined&&variants===undefined){res.status(400).json({error:"No changes provided"});return;}
 if(images!==undefined&&(!Array.isArray(images)||images.length>12||!images.every((x:unknown)=>typeof x==="string"&&x.length<=4000&&/^https:\/\//i.test(x)))){res.status(400).json({error:"Provide up to 12 HTTPS image URLs"});return;}
 if(variants!==undefined&&(!Array.isArray(variants)||variants.length>50||!variants.every((v:any)=>v&&["size","color","condition","material","style","other"].includes(v.type)&&typeof v.value==="string"&&v.value.trim().length>0&&v.value.length<=100&&Number.isFinite(Number(v.priceModifier))&&Number.isFinite(Number(v.inventory))&&Number(v.inventory)>=0))){res.status(400).json({error:"Invalid variants (maximum 50)"});return;}
 try{
  const [row]=await db.execute(sql`SELECT id,specifications,image FROM listings WHERE id=${id}`).then(r=>r.rows as any[]);
  if(!row){res.status(404).json({error:"Listing not found"});return;}
  let specs:any={};try{specs=JSON.parse(row.specifications||"{}");}catch{}
  if(images!==undefined)specs.admin_gallery_images=images;
  if(variants!==undefined)specs.admin_variants=variants.map((v:any)=>({type:v.type,value:v.value.trim(),priceModifier:String(v.priceModifier),inventory:String(v.inventory)}));
  specs.admin_manual_override=true;
  const primary=images!==undefined?(images[0]??null):row.image;
  await db.execute(sql`UPDATE listings SET specifications=${JSON.stringify(specs)},image=${primary},updated_at=NOW() WHERE id=${id}`);
  res.json({ok:true,images:specs.admin_gallery_images??(primary?[primary]:[]),variants:specs.admin_variants??[]});
 }catch(err){logger.error({err},"Listing media/variant update failed");res.status(500).json({error:"Could not save listing changes"});}
});

router.delete("/admin/products/:id", async (req, res) => {
  try {
    await db.execute(sql`DELETE FROM listings WHERE id = ${parseInt(req.params.id) || 0}`);
    res.json({ success: true });
  } catch (err) {
    logger.error({ err }, "Failed to delete product");
    res.status(500).json({ error: "Failed to delete product" });
  }
});

router.patch("/admin/products/:id/status", async (req, res) => {
  try {
    const { status } = req.body;
    if (!["pending", "approved", "rejected"].includes(status)) {
      res.status(400).json({ error: "status must be pending, approved, or rejected" }); return;
    }
    const dbStatus = status === "approved" ? "active" : status;
    const [row] = await db.execute(sql`
      UPDATE listings SET status = ${dbStatus}, updated_at = NOW()
      WHERE id = ${parseInt(req.params.id) || 0} RETURNING id::text, title, status
    `).then(r => r.rows as any[]);
    if (!row) { res.status(404).json({ error: "Product not found" }); return; }
    logger.info({ id: req.params.id, status }, "Listing status updated by admin");
    res.json({ ...row, status: row.status === "active" ? "approved" : row.status });
  } catch (err) {
    logger.error({ err }, "Failed to update product status");
    res.status(500).json({ error: "Failed to update product status" });
  }
});

export default router;
