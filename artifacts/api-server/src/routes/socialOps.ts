import { createHmac, randomUUID } from "node:crypto";
import { Router } from "express";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@workspace/db";
import { requireAdmin } from "../middlewares/adminAuth.js";
import { recordAdminAudit } from "../lib/adminAudit.js";
import {
  SOCIAL_FEATURES,
  featureEnabled,
  resolveFeatureValue,
} from "../lib/featureFlags.js";
import { copyrightContentPath } from "../lib/socialCopyright.js";
import { socialMediaUsage } from "../lib/socialMediaUsage.js";
import { categoryVisibility } from "../lib/listingVisibility.js";
import { eligibleSocialListing } from "../lib/socialListingPosts.js";
import { productIds, socialActivityId, socialProduct, socialText } from "../lib/socialCatalog.js";
import { ensureAffiliateReviewTables } from "./affiliates.js";

const router = Router();
const admin = Router();
router.use("/admin/social-ops", requireAdmin, admin);
admin.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.post("/legal/social-copyright", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const claimant = socialText(req.body?.claimant, 120);
  const contact = socialText(req.body?.contact, 254)?.toLowerCase();
  const work = socialText(req.body?.work, 2000);
  const path = copyrightContentPath(req.body?.url);
  if (
    !claimant ||
    !contact ||
    !/^\S+@[^\s@]+\.[^\s@]+$/.test(contact) ||
    contact.split("@").length !== 2 ||
    !work ||
    work.length < 20 ||
    !path ||
    req.body?.confirmed !== true
  ) {
    return void res.status(400).json({
      error:
        "Enter your contact details, a supported Bazunk Social content link, and a description of the copyrighted work. Confirm your authority to submit the report.",
    });
  }
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 32 || !req.ip)
    return void res
      .status(503)
      .json({ error: "Copyright reporting is temporarily unavailable." });
  const network = createHmac("sha256", secret)
    .update(`social-copyright-network:${req.ip}`)
    .digest("hex");
  const id = randomUUID();
  const inserted = await db.transaction(async (tx) => {
    for (const key of [
      `copyright:network:${network}`,
      `copyright:contact:${contact}`,
    ].sort()) {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))`,
      );
    }
    const {
      rows: [limits],
    } = await tx.execute<{ network: number; contact: number }>(sql`
      SELECT (SELECT count(*)::int FROM social_copyright_cases WHERE network_key=${network} AND created_at>now()-interval '1 hour') AS network,
        (SELECT count(*)::int FROM social_copyright_cases WHERE contact=${contact} AND created_at>now()-interval '1 hour') AS contact
    `);
    if (limits.network >= 15 || limits.contact >= 5) return false;
    await tx.execute(sql`INSERT INTO social_copyright_cases(id,contact,claimant,content_path,work_description,network_key)
      VALUES(${id},${contact},${claimant},${path},${work},${network})`);
    return true;
  });
  if (!inserted)
    return void res
      .status(429)
      .json({ error: "Too many reports. Try again in an hour." });
  res.status(201).json({ reference: id });
});

admin.get("/", async (_req, res) => {
  const [
    {
      rows: [counts],
    },
    { rows: settings },
  ] = await Promise.all([
    db.execute(sql`
      SELECT
        (SELECT count(*)::int FROM social_reports WHERE resolved_at IS NULL) AS "profileReports",
        (SELECT count(*)::int FROM social_short_reports WHERE resolved_at IS NULL) AS "videoReports",
        (SELECT count(*)::int FROM social_shorts WHERE status='review') AS "videoReviews",
        (SELECT count(*)::int FROM social_copyright_cases WHERE resolved_at IS NULL) AS "copyrightCases",
        (SELECT count(*)::int FROM social_shorts WHERE status='uploading') AS "pendingUploads",
        (SELECT count(*)::int FROM social_shorts WHERE status='uploading' AND created_at<now()-interval '1 hour') AS "staleUploads",
        (SELECT count(*)::int FROM social_short_events WHERE created_at>now()-interval '7 days' AND kind='play') AS "weeklyPlays",
        (SELECT count(*)::int FROM social_placements WHERE removed_at IS NULL AND starts_at<=now() AND expires_at>now()) AS "activePlacements"
    `),
    db.execute<{ key: string; value: string }>(
      sql`SELECT key,value FROM site_settings WHERE key='feature_social' OR key LIKE 'feature_social_%'`,
    ),
  ]);
  const values = new Map(settings.map((row) => [row.key, row.value]));
  const flags = SOCIAL_FEATURES.map(([key, label]) => ({
    key,
    label,
    enabled: resolveFeatureValue(key, values.get(`feature_${key}`)),
  }));
  res.json({ counts, flags });
});

const maxGeneratedBatch = 10;

admin.get("/listing-generator", async (_req, res) => {
  const visibility = await categoryVisibility();
  const { rows } = await db.execute<{ id: number; title: string; product: unknown }>(sql`
    SELECT listings.id, listings.title, ${socialProduct(visibility)} AS product
    FROM listings WHERE ${eligibleSocialListing(visibility)}
    AND NOT EXISTS (SELECT 1 FROM social_posts WHERE generated_listing AND listing_id = listings.id)
    ORDER BY listings.created_at DESC, listings.id DESC LIMIT ${maxGeneratedBatch}
  `);
  res.json({ drafts: rows.map(({ id, title, product }) => ({
    id,
    product,
    body: `Spotlight on Bazunk: ${title.slice(0, 950)}`,
  })) });
});

admin.post("/listing-generator", async (req, res) => {
  const username = socialText(req.body?.username, 30)?.toLowerCase();
  const drafts = req.body?.drafts;
  const ids = Array.isArray(drafts) ? productIds(drafts.map(draft => draft?.id), 1, maxGeneratedBatch) : null;
  if (!username || !ids) {
    return void res.status(400).json({ error: "Enter a Social username and select up to 10 listings." });
  }
  const captions = ids.map((_, index) => socialText(drafts[index]?.body, 1000));
  if (captions.some(body => !body)) {
    return void res.status(400).json({ error: "Each selected post needs a caption of up to 1,000 characters." });
  }
  if (!(await featureEnabled("social")) || !(await featureEnabled("social_feed"))) {
    return void res.status(409).json({ error: "Enable Bazunk Social and the feed before publishing." });
  }
  const visibility = await categoryVisibility();
  const values = sql.join(ids.map((id, index) => sql`(${id}::integer, ${captions[index]}::text)`), sql`, `);
  const { rows: [result] } = await db.execute<{ author: boolean; published: number[] }>(sql`
    WITH author AS (
      SELECT profile.user_id FROM social_profiles profile JOIN users account ON account.id = profile.user_id
      WHERE profile.username = ${username} AND NOT account.banned
    ), inserted AS (
      INSERT INTO social_posts (author_id, body, listing_id, generated_listing)
      SELECT author.user_id, draft.body, listings.id, TRUE
      FROM (VALUES ${values}) AS draft(id, body)
      JOIN listings ON listings.id = draft.id CROSS JOIN author
      WHERE ${eligibleSocialListing(visibility)}
      ORDER BY listings.id
      ON CONFLICT (listing_id) WHERE generated_listing DO NOTHING
      RETURNING listing_id
    )
    SELECT EXISTS (SELECT 1 FROM author) AS author,
      ARRAY(SELECT listing_id FROM inserted) AS published
  `);
  if (!result?.author) {
    return void res.status(400).json({ error: "Enter an active Bazunk Social profile username." });
  }
  if (result.published.length) {
    await recordAdminAudit({
      req,
      category: "social",
      action: "social.listing_posts_generated",
      targetId: username,
      summary: "Published Social listing spotlights",
      after: { listingIds: result.published },
    });
  }
  res.json({ published: result.published, skipped: ids.length - result.published.length });
});

const inventory = {
  posts: sql`SELECT id::text, author_id, left(body,200) AS title, created_at, 'published' AS status
    FROM social_posts`,
  shorts: sql`SELECT id::text, author_id, left(caption,200) AS title, created_at, status FROM social_shorts`,
  stories: sql`SELECT id::text, seller_id AS author_id, left(caption,200) AS title, created_at,
    CASE WHEN expires_at>now() THEN 'active' ELSE 'expired' END AS status FROM social_stories`,
  polls: sql`SELECT id::text, author_id, question AS title, created_at,
    CASE WHEN expires_at>now() THEN 'open' ELSE 'closed' END AS status FROM social_polls`,
  collections: sql`SELECT slug AS id, owner_id AS author_id, title, created_at, 'public' AS status
    FROM social_collections WHERE is_public`,
  creatorPosts: sql`SELECT id::text, creator_id AS author_id, left(caption,200) AS title, created_at,
    'creator post' AS status FROM social_creator_posts`,
  creators: sql`SELECT slug::text AS id, user_id AS author_id, '' AS title, created_at,
    'registered' AS status FROM social_creators`,
};

admin.get("/content", async (req, res) => {
  const { kind = "posts", page = "0" } = req.query;
  const username = socialText(req.query.username ?? "", 24)?.toLowerCase();
  if (
    typeof kind !== "string" ||
    !Object.hasOwn(inventory, kind) ||
    typeof page !== "string" ||
    !/^\d{1,3}$/.test(page) ||
    username === undefined ||
    (username !== "" && !/^[a-z0-9._-]{3,30}$/.test(username))
  )
    return void res.sendStatus(400);
  const source = inventory[kind as keyof typeof inventory];
  const { rows } = await db.execute(sql`
    SELECT q.id,q.title,q.status,q.created_at AS "createdAt",p.username
    FROM (${source}) q JOIN social_profiles p ON p.user_id=q.author_id
    ${username ? sql`WHERE p.username=${username}` : sql.empty()}
    ORDER BY q.created_at DESC,q.id DESC LIMIT 31 OFFSET ${Number(page) * 30}
  `);
  res.json({
    items: rows.slice(0, 30),
    next: rows.length > 30 ? Number(page) + 1 : null,
  });
});

admin.get("/media", async (_req, res) => {
  res.json(await socialMediaUsage());
});

admin.get("/profiles", async (req, res) => {
  const cursor = req.query.after;
  if (
    cursor !== undefined &&
    (typeof cursor !== "string" || !/^[0-9]{1,18}$/.test(cursor))
  )
    return void res.sendStatus(400);
  const { rows } = await db.execute(sql`
    SELECT r.case_id::text AS id, target.username, r.reason,r.created_at AS "createdAt"
    FROM social_reports r JOIN social_profiles target ON target.user_id=r.reported_id
    WHERE r.resolved_at IS NULL ${cursor ? sql`AND r.case_id>${cursor}` : sql.empty()}
    ORDER BY r.case_id LIMIT 41
  `);
  res.json({
    cases: rows.slice(0, 40),
    next: rows.length > 40 ? rows[39]?.id : null,
  });
});

admin.patch("/profiles/:id", async (req, res) => {
  const { id } = req.params;
  const note = socialText(req.body?.note, 500);
  if (!/^[1-9][0-9]{0,17}$/.test(id) || !note) return void res.sendStatus(400);
  const result =
    await db.execute(sql`UPDATE social_reports SET resolved_at=now(),resolution=${note}
    WHERE case_id=${id} AND resolved_at IS NULL RETURNING case_id`);
  if (!result.rows.length) return void res.sendStatus(409);
  await recordAdminAudit({
    req,
    category: "social",
    action: "social.profile_report_resolved",
    targetId: id,
    summary: "Resolved a Social profile report",
    after: { note },
  });
  res.sendStatus(204);
});

admin.get("/copyright", async (req, res) => {
  const offset = req.query.page ?? "0";
  const closed = req.query.closed === "1";
  if (typeof offset !== "string" || !/^\d{1,4}$/.test(offset))
    return void res.sendStatus(400);
  const { rows } =
    await db.execute(sql`SELECT id,contact,claimant,content_path AS "contentPath",
      work_description AS work,created_at AS "createdAt",resolved_at AS "resolvedAt",outcome,resolution
    FROM social_copyright_cases WHERE ${closed ? sql`resolved_at IS NOT NULL` : sql`resolved_at IS NULL`}
    ORDER BY ${closed ? sql`resolved_at DESC` : sql`created_at`},id LIMIT 41 OFFSET ${Number(offset) * 40}`);
  res.json({
    cases: rows.slice(0, 40),
    next: rows.length > 40 ? Number(offset) + 1 : null,
  });
});

admin.patch("/copyright/:id", async (req, res) => {
  const { id } = req.params;
  const note = socialText(req.body?.note, 500);
  const outcome = req.body?.outcome;
  if (
    !socialActivityId.test(id) ||
    !note ||
    (outcome !== "dismissed" && outcome !== "actioned")
  )
    return void res.sendStatus(400);
  const result =
    await db.execute(sql`UPDATE social_copyright_cases SET resolved_at=now(),outcome=${outcome},resolution=${note}
    WHERE id=${id} AND resolved_at IS NULL RETURNING id`);
  if (!result.rows.length) return void res.sendStatus(409);
  await recordAdminAudit({
    req,
    category: "social",
    action: "social.copyright_resolved",
    targetId: id,
    summary: "Resolved a copyright complaint",
    after: { outcome },
  });
  res.sendStatus(204);
});

const signalNames = [
  "creator_party_to_order",
  "shared_payment_reference",
] as const;
async function fraudSignals(filter: SQL = sql.empty()) {
  await ensureAffiliateReviewTables();
  const { rows } = await db.execute(sql`
    WITH recent AS (
      SELECT o.id::text AS id,o.stripe_session_id,lower(o.buyer_email) AS buyer,lower(o.seller_email) AS seller,
        o.created_at,coalesce(l.code,a.code) AS code,l.status AS status
      FROM orders o LEFT JOIN bazunk_affiliate_ledger l ON l.order_id=o.id::text
      LEFT JOIN bazunk_affiliate_attribution a ON a.buyer_email=lower(o.buyer_email)
        AND o.created_at>=a.claimed_at AND o.created_at<a.expires_at
      WHERE o.created_at>now()-interval '30 days' AND o.stripe_session_id IS NOT NULL
        AND o.status NOT IN ('cancelled','refunded')
        AND (l.status IS NULL OR l.status<>'reversed')
        AND (l.code IS NOT NULL OR a.code IS NOT NULL)
    ), conflicting_payments AS (
      SELECT stripe_session_id FROM recent GROUP BY stripe_session_id
      HAVING count(DISTINCT buyer)>1 OR count(DISTINCT code)>1
    ), signals AS (
      SELECT o.*, 'creator_party_to_order'::text AS signal FROM recent o
      JOIN bazunk_affiliates a ON a.code=o.code JOIN social_creators c ON c.clerk_id=a.user_id
      JOIN users u ON u.id=c.user_id AND lower(u.email) IN (o.buyer,o.seller)
      UNION ALL
      SELECT o.*, 'shared_payment_reference'::text FROM recent o JOIN conflicting_payments p USING(stripe_session_id)
    )
    SELECT s.id AS "orderId",s.code,s.signal,s.status,s.created_at AS "createdAt"
    FROM signals s LEFT JOIN social_commission_signal_reviews r ON r.order_id=s.id AND r.signal=s.signal
    WHERE r.order_id IS NULL ${filter}
    ORDER BY s.created_at DESC,s.id,s.signal LIMIT 60
  `);
  return rows;
}

admin.get("/commission-signals", async (_req, res) => {
  res.json({ signals: await fraudSignals() });
});

admin.post("/commission-signals/review", async (req, res) => {
  const id = socialText(req.body?.orderId, 150);
  const signal = req.body?.signal;
  const note = socialText(req.body?.note, 500);
  if (!id || !note || !signalNames.includes(signal))
    return void res.sendStatus(400);
  const matches = await fraudSignals(
    sql`AND s.id=${id} AND s.signal=${signal}`,
  );
  if (!matches.length) return void res.sendStatus(404);
  const result =
    await db.execute(sql`INSERT INTO social_commission_signal_reviews(order_id,signal,note)
    VALUES(${id},${signal},${note}) ON CONFLICT DO NOTHING RETURNING order_id`);
  if (result.rows.length)
    await recordAdminAudit({
      req,
      category: "social",
      action: "social.commission_signal_reviewed",
      targetId: id,
      summary: "Reviewed a creator commission signal",
      after: { signal, note },
    });
  res.sendStatus(204);
});

export default router;
