import { clerkClient, getAuth } from "@clerk/express";
import { ensureAttribution } from "./affiliates.js";
import { r2Selected, r2ShortConfigIssues, r2ShortMaxBytes, r2ShortQuota, reserveR2Short, r2ShortPlayback } from "../lib/shortR2.js";
import { paidOrder, verifiedShort } from "../lib/shortEligibility.js";
import { logger } from "../lib/logger.js";
import { featureEnabled } from "../lib/featureFlags.js";
import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { recordAdminAudit } from "../lib/adminAudit.js";
import { requireAdmin } from "../middlewares/adminAuth.js";
import { categoryVisibility } from "../lib/listingVisibility.js";
import {
  productIds,
  socialActivityId,
  socialProduct,
  socialSponsor,
  socialText,
  socialUnblocked,
} from "../lib/socialCatalog.js";
import {
  createShortUpload,
  ShortStreamError,
  shortStreamConfigIssues,
  deleteShortMedia,
  shortPlayback,
} from "../lib/shortStream.js";
import { profileOwner } from "./social.js";

const router = Router();
const shorts = Router();
router.use("/social/shorts", shorts);

const author = sql`s.author_id`;

function visible(viewer: string) {
  return sql`FROM social_shorts s JOIN users owner ON owner.id = s.author_id
    WHERE s.status = 'published' AND NOT owner.banned AND ${socialUnblocked(viewer, author)} AND ${verifiedShort}`;
}

const commentId = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9][0-9]{0,17}$/.test(value);
const commentsPageSize = 20;

function shortLikeFields(viewer: string) {
  return sql`EXISTS (SELECT 1 FROM social_short_likes l
      WHERE l.short_id = s.id AND l.user_id = ${viewer}) AS liked,
    (SELECT count(*)::int FROM social_short_likes l JOIN users liker ON liker.id = l.user_id
      WHERE l.short_id = s.id AND NOT liker.banned
      AND ${socialUnblocked(viewer, sql`l.user_id`)} ) AS "likeCount"`;
}

async function engagementViewer(req: Request, res: Response, feature: "social_likes" | "social_comments") {
  const viewer = await profileOwner(req, res);
  if (!viewer) return null;
  if (!(await featureEnabled(feature))) {
    res.status(503).json({ error: "This action is temporarily unavailable." });
    return null;
  }
  if (!socialActivityId.test(String(req.params.id))) {
    res.sendStatus(404);
    return null;
  }
  return viewer;
}

function providerUnavailable(res: Response) {
  res.status(503).json({
    error: "The video provider is temporarily unavailable. Try again shortly.",
  });
}

shorts.get("/", async (req, res) => {
  const viewer = await profileOwner(req, res);
  if (!viewer) return;
  const page = req.query.page ?? "0";
  const kind = req.query.kind;
  const focus = req.query.focus;
  if (
    focus !== undefined &&
    (typeof focus !== "string" || !socialActivityId.test(focus))
  )
    return void res.sendStatus(400);
  if (
    typeof page !== "string" ||
    !/^\d{1,4}$/.test(page) ||
    (kind !== undefined && kind !== "short" && kind !== "unboxing")
  )
    return void res.sendStatus(400);
  const visibility = await categoryVisibility();
  const [sponsored, likes] = await Promise.all([
    featureEnabled("social_placements"), featureEnabled("social_likes"),
  ]);
  const { rows } = await db.execute(sql`
    SELECT s.id, s.caption, ${socialSponsor(sponsored, "short", sql`s.id`)} AS sponsor, s.kind, p.username, p.display_name AS "displayName",
      ${likes ? shortLikeFields(viewer) : sql`false AS liked, 0 AS "likeCount"`},
      ARRAY(SELECT ${socialProduct(visibility)} FROM social_short_products sp
        JOIN listings ON listings.id = sp.listing_id WHERE sp.short_id = s.id ORDER BY sp.listing_id) AS products
    FROM social_shorts s JOIN users owner ON owner.id = s.author_id
    JOIN social_profiles p ON p.user_id = s.author_id
    WHERE s.status = 'published' AND NOT owner.banned AND ${socialUnblocked(viewer, author)} AND ${verifiedShort}
      ${kind ? sql`AND s.kind = ${kind}` : sql.empty()}
      ${focus ? sql`AND s.id = ${focus}` : sql.empty()}
    ORDER BY s.published_at DESC, s.id DESC LIMIT 13 OFFSET ${Number(page) * 12}
  `);
  res.json({
    videos: rows.slice(0, 12),
    nextPage: rows.length > 12 ? Number(page) + 1 : null,
  });
});

shorts.get("/orders", async (req, res) => {
  const viewer = await profileOwner(req, res);
  if (!viewer) return;
  const { rows } = await db.execute(sql`
    SELECT o.id, o.item_title AS title, o.delivered_at AS "deliveredAt"
    FROM orders o JOIN users buyer ON buyer.id = ${viewer}
    WHERE lower(o.buyer_email) = lower(buyer.email) AND ${paidOrder}
      AND NOT EXISTS (SELECT 1 FROM social_shorts s WHERE s.order_id = o.id AND s.status IN ('uploading','review','published'))
    ORDER BY o.delivered_at DESC LIMIT 50
  `);
  res.json({ orders: rows });
});

shorts.get("/products", async (req, res) => {
  const viewer = await profileOwner(req, res);
  if (!viewer) return;
  const query = socialText(req.query.q, 80);
  if (!query || query.length < 2) return void res.json({ products: [] });
  const visibility = await categoryVisibility();
  const { rows } =
    await db.execute(sql`SELECT listings.id, listings.title FROM listings
    WHERE listings.status = 'active' AND coalesce(listings.quantity, 1) > 0 AND ${visibility}
      AND strpos(lower(listings.title), lower(${query})) > 0
    ORDER BY listings.updated_at DESC, listings.id DESC LIMIT 20`);
  res.json({ products: rows });
});

const ownTags = sql`coalesce((SELECT json_agg(json_build_object('id', listings.id, 'title', listings.title)
  ORDER BY listings.id) FROM social_short_products sp JOIN listings ON listings.id = sp.listing_id
  WHERE sp.short_id = s.id), '[]'::json) AS products`;

shorts.get("/mine", async (req, res) => {
  const viewer = await profileOwner(req, res);
  if (!viewer) return;
  const { rows } = await db.execute(sql`
    SELECT s.id, s.caption, s.kind, s.status, s.failure, s.created_at AS "createdAt", ${ownTags},
      json_build_object(
        'opens', count(e.short_id) FILTER (WHERE e.kind = 'open'),
        'plays', count(e.short_id) FILTER (WHERE e.kind = 'play'),
        'completions', count(e.short_id) FILTER (WHERE e.kind = 'complete'),
        'productClicks', count(e.short_id) FILTER (WHERE e.kind = 'product')
      ) AS analytics
    FROM social_shorts s LEFT JOIN social_short_events e ON e.short_id = s.id
    WHERE s.author_id = ${viewer} GROUP BY s.id ORDER BY s.created_at DESC LIMIT 40
  `);
  res.json({ videos: rows });
});

shorts.get("/upload-config", (_req, res) => {
  res.set("Cache-Control", "no-store").json({
    maxBytes: r2Selected() ? r2ShortMaxBytes : 100_000_000,
    mp4Only: r2Selected(),
  });
});

shorts.post("/upload", async (req, res) => {
  const viewer = await profileOwner(req, res);
  if (!viewer) return;
  const kind = req.body?.kind;
  const caption = socialText(req.body?.caption, 500);
  const track =
    typeof req.body?.captions === "string"
      ? req.body.captions.replace(/^\uFEFF/, "")
      : "";
  const size = req.body?.bytes;
  const useR2 = r2Selected();
  const maxBytes = useR2 ? r2ShortMaxBytes : 100_000_000;
  const order = kind === "unboxing" ? socialText(req.body?.orderId, 100) : null;
  const ids = productIds(req.body?.productIds ?? [], 0, 5);
  if (
    (kind !== "short" && kind !== "unboxing") ||
    !caption ||
    !ids ||
    (kind === "unboxing" && (!order || ids.length)) ||
    (track !== "" && (Buffer.byteLength(track) > 64_000 ||
      !/^WEBVTT(?:[ \t][^\r\n]*)?\r?\n/.test(track) ||
      !track.includes(" --> "))) ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > maxBytes || (useR2 && track !== "")
  ) {
    return void res.status(400).json({
      error:
        `Add a video up to ${maxBytes / 1_000_000} MB and a description. Unboxings require an eligible order.`,
    });
  }
  if ((useR2 ? r2ShortConfigIssues() : shortStreamConfigIssues()).length)
    return void res.status(503).json({ error: "Shorts video uploads are currently unavailable." });
  const visibility = ids.length ? await categoryVisibility() : sql`TRUE`;
  const id = randomUUID();
  const result = await db.transaction(async (tx) => {
    const profile = await tx.execute(
      sql`SELECT user_id FROM social_profiles WHERE user_id = ${viewer} FOR UPDATE`,
    );
    if (!profile.rows.length) return "profile";
    const {
      rows: [usage],
    } = await tx.execute<{
      count: number;
    }>(sql`SELECT count(*)::int AS count FROM social_shorts
      WHERE author_id = ${viewer} AND created_at > now() - interval '24 hours'`);
    if (usage.count >= 5) return "limit";
    if (order) {
      const result =
        await tx.execute(sql`SELECT o.id FROM orders o JOIN users buyer ON buyer.id = ${viewer}
        WHERE o.id = ${order} AND lower(o.buyer_email) = lower(buyer.email) AND ${paidOrder} FOR SHARE OF o`);
      if (!result.rows.length) return "order";
    }
    if (ids.length) {
      const products =
        await tx.execute(sql`SELECT listings.id FROM listings WHERE listings.id IN
        (${sql.join(
          ids.map((item) => sql`${item}`),
          sql`, `,
        )})
        AND listings.status = 'active' AND ${visibility} ORDER BY listings.id FOR KEY SHARE`);
      if (products.rows.length !== ids.length) return "products";
    }
    if (useR2) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('bazunk-shorts-r2-quota'))`);
      const { rows: [usage] } = await tx.execute<{ bytes: string }>(sql`
        SELECT coalesce(sum(media_bytes), 0)::text AS bytes FROM social_shorts
        WHERE media_provider = 'r2' AND stream_uid IS NOT NULL`);
      if (Number(usage.bytes) + size > r2ShortQuota) return "quota";
    }
    const reserved =
      await tx.execute(sql`INSERT INTO social_shorts(id, author_id, kind, order_id, caption, caption_vtt, media_provider, stream_uid, media_bytes)
      VALUES (${id}, ${viewer}, ${kind}, ${order}, ${caption}, ${track || null},
        ${useR2 ? "r2" : "stream"}, ${useR2 ? id : null}, ${useR2 ? size : null}) ON CONFLICT DO NOTHING RETURNING id`);
    if (!reserved.rows.length) return "duplicate";
    if (ids.length)
      await tx.execute(sql`INSERT INTO social_short_products(short_id, listing_id)
      VALUES ${sql.join(
        ids.map((listing) => sql`(${id}, ${listing})`),
        sql`, `,
      )}`);
    return "ok";
  });
  if (result === "profile")
    return void res
      .status(403)
      .json({ error: "Set up your social profile first." });
  if (result === "limit")
    return void res
      .status(429)
      .json({ error: "You can start up to five uploads every 24 hours." });
  if (result === "order")
    return void res
      .status(403)
      .json({ error: "Choose one of your delivered, paid orders." });
  if (result === "duplicate")
    return void res
      .status(409)
      .json({ error: "An unboxing already exists for this order." });
  if (result === "products")
    return void res
      .status(400)
      .json({ error: "One or more tagged products are unavailable." });
  if (result === "quota")
    return void res.status(503).json({ error: "Shorts storage is currently full." });
  let uid: string | undefined;
  try {
    if (useR2) {
      res.status(201).json({ id, ...(await reserveR2Short(id, size)) });
      return;
    }
    const upload = await createShortUpload();
    uid = upload.uid;
    await db.execute(
      sql`UPDATE social_shorts SET stream_uid = ${uid} WHERE id = ${id}`,
    );
    res.status(201).json({ id, uploadUrl: upload.uploadURL });
  } catch (error) {
    const details = error instanceof ShortStreamError
      ? { reason: error.reason, status: error.status, providerCodes: error.providerCodes }
      : { reason: error instanceof Error ? error.name : "unknown" };
    logger.warn(details, "Bazunk Shorts could not reserve a video upload");
    if (uid) await deleteShortMedia(uid).catch(() => {});
    await db.execute(
      sql`DELETE FROM social_shorts WHERE id = ${id} AND (stream_uid IS NULL OR media_provider = 'r2')`,
    );
    providerUnavailable(res);
  }
});

shorts.delete("/:id/upload", async (req, res) => {
  const viewer = await profileOwner(req, res);
  if (!viewer) return;
  const { id } = req.params;
  if (!socialActivityId.test(id)) return void res.sendStatus(404);
  const result =
    await db.execute(sql`UPDATE social_shorts SET status = 'failed', failure = 'Upload cancelled.', caption_vtt = NULL
    WHERE id = ${id} AND author_id = ${viewer} AND status = 'uploading' RETURNING id`);
  res.sendStatus(result.rows.length ? 204 : 404);
});

shorts.patch("/:id", async (req, res) => {
  const viewer = await profileOwner(req, res);
  if (!viewer) return;
  const { id } = req.params;
  const caption = socialText(req.body?.caption, 500);
  if (!socialActivityId.test(id)) return void res.sendStatus(404);
  if (!caption) return void res.status(400).json({ error: "Enter a description of up to 500 characters." });
  const ids = req.body?.productIds === undefined ? undefined : productIds(req.body.productIds, 0, 5);
  if (ids === null) return void res.status(400).json({ error: "Choose up to five distinct products." });
  const visibility = ids?.length ? await categoryVisibility() : sql`TRUE`;
  const result = await db.transaction(async tx => {
    const { rows: [video] } = await tx.execute<{ kind: string }>(sql`
      SELECT kind FROM social_shorts WHERE id = ${id} AND author_id = ${viewer}
        AND status IN ('review','published') FOR UPDATE`);
    if (!video) return null;
    if (ids?.length) {
      if (video.kind !== "short") return "products";
      const { rows } = await tx.execute(sql`
        SELECT listings.id FROM listings
        WHERE listings.id IN (${sql.join(ids.map(listing => sql`${listing}`), sql`, `)})
          AND ((listings.status = 'active' AND coalesce(listings.quantity, 1) > 0 AND ${visibility})
            OR EXISTS (SELECT 1 FROM social_short_products WHERE short_id = ${id} AND listing_id = listings.id))
        ORDER BY listings.id FOR KEY SHARE`);
      if (rows.length !== ids.length) return "products";
    }
    if (ids !== undefined) {
      await tx.execute(sql`DELETE FROM social_short_products WHERE short_id = ${id}`);
      if (ids.length) await tx.execute(sql`INSERT INTO social_short_products(short_id, listing_id)
        VALUES ${sql.join(ids.map(listing => sql`(${id}, ${listing})`), sql`, `)}`);
    }
    const { rows: [updated] } = await tx.execute(sql`
      UPDATE social_shorts s SET caption = ${caption} WHERE id = ${id}
        RETURNING caption, status, ${ownTags}`);
    return updated;
  });
  if (!result) return void res.sendStatus(404);
  if (result === "products") return void res.status(400).json({ error: "One or more products cannot be tagged on this video." });
  res.json(result);
});

shorts.delete("/:id", async (req, res) => {
  const viewer = await profileOwner(req, res);
  if (!viewer) return;
  const { id } = req.params;
  if (!socialActivityId.test(id)) return void res.sendStatus(404);
  const result = await db.transaction(async (tx) => {
    const removed = await tx.execute(sql`
      UPDATE social_shorts SET status = 'removed', caption_vtt = NULL, processing_checked_at = NULL
      WHERE id = ${id} AND author_id = ${viewer} AND status IN ('review','published') RETURNING id
    `);
    if (removed.rows.length) await tx.execute(sql`
      UPDATE social_short_reports SET resolved_at = now()
      WHERE short_id = ${id} AND resolved_at IS NULL
    `);
    return removed;
  });
  res.sendStatus(result.rows.length ? 204 : 404);
});

shorts.get("/:id/playback", async (req, res) => {
  const viewer = await profileOwner(req, res);
  if (!viewer) return;
  if (!socialActivityId.test(req.params.id)) return void res.sendStatus(404);
  const {
    rows: [row],
  } = await db.execute<{ stream_uid: string; media_provider: string; caption_vtt: string | null }>(sql`
    SELECT s.stream_uid, s.media_provider, s.caption_vtt ${visible(viewer)} AND s.id = ${req.params.id}`);
  if (!row?.stream_uid) return void res.sendStatus(404);
  try {
    res.json({
      ...(await (row.media_provider === "r2" ? r2ShortPlayback(row.stream_uid) : shortPlayback(row.stream_uid))),
      captionVtt: row.caption_vtt,
    });
  } catch {
    providerUnavailable(res);
  }
});

shorts.all("/:id/like", async (req, res, next) => {
  if (req.method !== "PUT" && req.method !== "DELETE") return next();
  const viewer = await engagementViewer(req, res, "social_likes");
  if (!viewer) return;
  const id = String(req.params.id);
  const target = sql`SELECT s.id ${visible(viewer)} AND s.id = ${id}`;
  await (req.method === "PUT"
    ? db.execute(sql`
        INSERT INTO social_short_likes(short_id, user_id)
        SELECT s.id, ${viewer} ${visible(viewer)} AND s.id = ${id}
          AND EXISTS (SELECT 1 FROM social_profiles WHERE user_id = ${viewer})
        ON CONFLICT DO NOTHING`)
    : db.execute(sql`DELETE FROM social_short_likes
        WHERE user_id = ${viewer} AND short_id IN (${target})`));
  const { rows: [state] } = await db.execute<{ liked: boolean; likeCount: number; hasProfile: boolean }>(sql`
    SELECT ${shortLikeFields(viewer)},
      EXISTS (SELECT 1 FROM social_profiles WHERE user_id = ${viewer}) AS "hasProfile"
    ${visible(viewer)} AND s.id = ${id}`);
  if (!state) return void res.sendStatus(404);
  if (req.method === "PUT" && !state.hasProfile) {
    return void res.status(403).json({ error: "Set up your Social profile to like Shorts." });
  }
  res.json({ liked: state.liked, likeCount: state.likeCount });
});

shorts.get("/:id/comments", async (req, res) => {
  const viewer = await engagementViewer(req, res, "social_comments");
  if (!viewer) return;
  const { before } = req.query;
  if (before !== undefined && !commentId(before)) return void res.sendStatus(400);
  const { rows: [result] } = await db.execute<{ comments: { id: string }[] }>(sql`
    SELECT ARRAY(
      SELECT json_build_object('id', c.id::text, 'username', cp.username, 'body', c.body,
        'own', c.author_id = ${viewer})
      FROM social_short_comments c JOIN social_profiles cp ON cp.user_id = c.author_id
        JOIN users commenter ON commenter.id = c.author_id
      WHERE c.short_id = s.id AND NOT commenter.banned
        AND ${socialUnblocked(viewer, sql`c.author_id`)}
        AND NOT EXISTS (SELECT 1 FROM social_blocks b WHERE
          (b.blocker_id = s.author_id AND b.blocked_id = c.author_id) OR
          (b.blocked_id = s.author_id AND b.blocker_id = c.author_id))
        ${before ? sql`AND c.id < ${before}` : sql.empty()}
      ORDER BY c.id DESC LIMIT ${commentsPageSize + 1}
    ) AS comments ${visible(viewer)} AND s.id = ${req.params.id}`);
  if (!result) return void res.sendStatus(404);
  const comments = result.comments.slice(0, commentsPageSize);
  res.json({ comments, next: result.comments.length > commentsPageSize ? comments.at(-1)?.id : null });
});

shorts.post("/:id/comments", async (req, res) => {
  const viewer = await engagementViewer(req, res, "social_comments");
  if (!viewer) return;
  const body = socialText(req.body?.body, 500);
  if (!body) return void res.status(400).json({ error: "Enter a comment of up to 500 characters." });
  const { rows: [comment] } = await db.execute(sql`
    WITH created AS (
      INSERT INTO social_short_comments(short_id, author_id, body)
      SELECT s.id, ${viewer}, ${body} ${visible(viewer)} AND s.id = ${req.params.id}
        AND EXISTS (SELECT 1 FROM social_profiles WHERE user_id = ${viewer})
      RETURNING id, author_id, body
    )
    SELECT c.id::text, p.username, c.body, true AS own
    FROM created c JOIN social_profiles p ON p.user_id = c.author_id`);
  if (!comment) {
    const { rows } = await db.execute(sql`SELECT s.id ${visible(viewer)} AND s.id = ${req.params.id}`);
    if (!rows.length) return void res.sendStatus(404);
    return void res.status(403).json({ error: "Set up your Social profile to comment." });
  }
  res.status(201).json({ comment });
});

shorts.delete("/:id/comments/:comment", async (req, res) => {
  const viewer = await engagementViewer(req, res, "social_comments");
  if (!viewer) return;
  if (!commentId(req.params.comment)) return void res.sendStatus(404);
  const { rows } = await db.execute(sql`
    DELETE FROM social_short_comments c WHERE c.id = ${req.params.comment}
      AND c.author_id = ${viewer} AND c.short_id = ${req.params.id}
      RETURNING c.id`);
  res.sendStatus(rows.length ? 204 : 404);
});

shorts.post("/:id/products/:listingId/referral", async (req, res) => {
  const viewer = await profileOwner(req, res);
  if (!viewer) return;
  const { id, listingId } = req.params;
  const target = productIds([Number(listingId)], 1, 1)?.[0];
  if (!socialActivityId.test(id) || target === undefined) return void res.sendStatus(400);
  const visibility = await categoryVisibility();
  const { rows: [candidate] } = await db.execute<{ email: string; seller: string }>(sql`
    SELECT owner.email, listings.seller_email AS seller
    FROM social_shorts s JOIN users owner ON owner.id = s.author_id
    JOIN social_short_products sp ON sp.short_id = s.id
    JOIN listings ON listings.id = sp.listing_id
    WHERE s.id = ${id} AND s.kind = 'short' AND s.status = 'published'
      AND s.author_id <> ${viewer} AND NOT owner.banned AND ${socialUnblocked(viewer, author)}
      AND listings.id = ${target} AND listings.status = 'active'
      AND coalesce(listings.quantity, 1) > 0 AND ${visibility}`);
  if (!candidate) return void res.sendStatus(204);
  const identity = getAuth(req).userId;
  if (!identity) return void res.sendStatus(204);

  const [buyer, creators] = await Promise.all([
    clerkClient.users.getUser(identity),
    clerkClient.users.getUserList({ emailAddress: [candidate.email.toLowerCase()], limit: 10 }),
  ]);
  const email = buyer.primaryEmailAddress;
  const creator = creators.data.find(user =>
    user.primaryEmailAddress?.emailAddress.toLowerCase() === candidate.email.toLowerCase() &&
    user.primaryEmailAddress.verification?.status === "verified");
  if (!creator || creator.id === buyer.id || !email || email.verification?.status !== "verified") {
    return void res.sendStatus(204);
  }
  const buyerEmail = email.emailAddress.toLowerCase();
  const sellerEmail = candidate.seller.toLowerCase();
  if (buyerEmail === sellerEmail || creator.emailAddresses.some(address => {
    const addressEmail = address.emailAddress.toLowerCase();
    return addressEmail === buyerEmail || addressEmail === sellerEmail;
  })) return void res.sendStatus(204);

  await ensureAttribution();
  await db.execute(sql`
    INSERT INTO social_short_referrals (buyer_email, listing_id, short_id, affiliate_code)
    SELECT ${buyerEmail}, ${target}, ${id}, a.code
    FROM bazunk_affiliates a CROSS JOIN bazunk_affiliate_settings settings
    JOIN social_shorts s ON s.id = ${id}
    JOIN social_short_products sp ON sp.short_id = s.id AND sp.listing_id = ${target}
    JOIN users owner ON owner.id = s.author_id
    JOIN listings ON listings.id = sp.listing_id
    WHERE a.user_id = ${creator.id} AND a.status = 'approved'
      AND settings.id = 1 AND settings.enabled AND settings.rate_bps > 0
      AND s.status = 'published' AND NOT owner.banned AND ${socialUnblocked(viewer, author)}
      AND lower(owner.email) = ${candidate.email.toLowerCase()}
      AND lower(listings.seller_email) = ${sellerEmail}
      AND listings.status = 'active' AND coalesce(listings.quantity, 1) > 0 AND ${visibility}
    ON CONFLICT DO NOTHING`);
  res.sendStatus(204);
});

shorts.post("/:id/events", async (req, res) => {
  const viewer = await profileOwner(req, res);
  if (!viewer) return;
  const { id } = req.params;
  const kind = req.body?.kind;
  const target =
    kind === "product" ? productIds([req.body?.listingId], 1, 1)?.[0] : 0;
  if (
    !socialActivityId.test(id) ||
    !["open", "play", "complete", "product"].includes(kind) ||
    target === undefined
  ) {
    return void res.sendStatus(400);
  }
  const product =
    kind === "product"
      ? sql`AND EXISTS (
    SELECT 1 FROM social_short_products sp JOIN listings ON listings.id = sp.listing_id
    WHERE sp.short_id = s.id AND sp.listing_id = ${target} AND listings.status = 'active'
      AND coalesce(listings.quantity, 1) > 0 AND ${await categoryVisibility()})`
      : sql.empty();
  await db.execute(sql`INSERT INTO social_short_events (short_id, viewer_id, kind, target)
    SELECT s.id, ${viewer}, ${kind}, ${target} ${visible(viewer)}
    AND s.id = ${id} AND s.author_id <> ${viewer} ${product} ON CONFLICT DO NOTHING`);
  res.sendStatus(204);
});

shorts.post("/:id/report", async (req, res) => {
  const viewer = await profileOwner(req, res);
  if (!viewer) return;
  const { id } = req.params;
  const reason = req.body?.reason;
  if (
    !socialActivityId.test(id) ||
    !["spam", "abuse", "copyright", "unsafe", "other"].includes(reason)
  )
    return void res.sendStatus(400);
  const result =
    await db.execute(sql`INSERT INTO social_short_reports (short_id, reporter_id, reason)
    SELECT s.id, ${viewer}, ${reason} ${visible(viewer)} AND s.id = ${id} AND s.author_id <> ${viewer}
    ON CONFLICT (short_id, reporter_id) DO UPDATE SET reason = excluded.reason WHERE social_short_reports.resolved_at IS NULL
    RETURNING short_id`);
  res.sendStatus(result.rows.length ? 204 : 404);
});

const admin = Router();
router.use("/admin/social-shorts", requireAdmin, admin);

admin.get("/", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  const { rows } = await db.execute(sql`
    SELECT s.id, s.caption, s.kind, s.status, p.username, s.created_at AS "createdAt", s.screening_status AS "screeningStatus",
      ARRAY(SELECT r.reason FROM social_short_reports r WHERE r.short_id = s.id AND r.resolved_at IS NULL
        ORDER BY r.created_at LIMIT 50) AS reports,
      ${verifiedShort} AS verified
    FROM social_shorts s JOIN social_profiles p ON p.user_id = s.author_id
    WHERE s.status = 'review' OR EXISTS (SELECT 1 FROM social_short_reports r WHERE r.short_id = s.id AND r.resolved_at IS NULL)
    ORDER BY EXISTS (
      SELECT 1 FROM social_short_reports r WHERE r.short_id = s.id AND r.resolved_at IS NULL
        AND r.reason IN ('unsafe', 'copyright')
    ) DESC, EXISTS (
      SELECT 1 FROM social_short_reports r WHERE r.short_id = s.id AND r.resolved_at IS NULL
    ) DESC, s.created_at, s.id LIMIT 80`);
  res.json({ videos: rows });
});

admin.get("/:id/playback", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!socialActivityId.test(req.params.id)) return void res.sendStatus(404);
  const {
    rows: [row],
  } = await db.execute<{ stream_uid: string; media_provider: string; caption_vtt: string | null }>(sql`
    SELECT stream_uid, media_provider, caption_vtt FROM social_shorts WHERE id = ${req.params.id} AND status IN ('review','published')`);
  if (!row?.stream_uid) return void res.sendStatus(404);
  try {
    res.json({
      ...(await (row.media_provider === "r2" ? r2ShortPlayback(row.stream_uid) : shortPlayback(row.stream_uid))),
      captionVtt: row.caption_vtt,
    });
  } catch {
    providerUnavailable(res);
  }
});

admin.patch("/:id", async (req, res) => {
  const { id } = req.params;
  const action = req.body?.action;
  if (
    !socialActivityId.test(id) ||
    !["approve", "reject", "remove", "dismiss"].includes(action)
  )
    return void res.sendStatus(400);
  const result = await db.transaction(async (tx) => {
    const lock = await tx.execute<{
      status: string;
      approved: boolean;
    }>(sql`
      SELECT s.status, s.stream_uid IS NOT NULL AND (s.caption_vtt IS NULL OR s.captions_ready) AND NOT owner.banned AND ${verifiedShort} AS approved
      FROM social_shorts s JOIN users owner ON owner.id = s.author_id WHERE s.id = ${id} FOR UPDATE OF s`);
    const video = lock.rows[0];
    if (!video) return null;
    if (action === "approve" && (video.status !== "review" || !video.approved))
      return null;
    if (action === "reject" && video.status !== "review") return null;
    if (["remove", "dismiss"].includes(action) && video.status !== "published")
      return null;
    if (action !== "dismiss") {
      const status =
        action === "approve"
          ? "published"
          : action === "reject"
            ? "rejected"
            : "removed";
      await tx.execute(sql`UPDATE social_shorts SET status = ${status},
        caption_vtt = CASE WHEN ${status} = 'published' THEN caption_vtt ELSE NULL END,
        published_at = CASE WHEN ${status} = 'published' THEN now() ELSE published_at END WHERE id = ${id}`);
    }
    await tx.execute(
      sql`UPDATE social_short_reports SET resolved_at = now() WHERE short_id = ${id} AND resolved_at IS NULL`,
    );
    return true;
  });
  if (!result)
    return void res
      .status(409)
      .json({ error: "That moderation action is unavailable." });
  await recordAdminAudit({
    req,
    category: "content",
    action: `social_shorts.${action}`,
    targetType: "social_short",
    targetId: id,
    summary: `Short moderation: ${action}`,
  });
  res.sendStatus(204);
});

export default router;
