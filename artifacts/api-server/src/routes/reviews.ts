import { featureEnabled } from "../lib/featureFlags.js";
import { reconcileFullyRefundedSession } from "../lib/refundReconciliation.js";
import { Router, type Request } from "express";
import { clerkClient, getAuth } from "@clerk/express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAdmin } from "../middlewares/adminAuth.js";
import { logger } from "../lib/logger.js";
import { sendSystemMessage } from "../lib/systemMessages.js";
import { registerTracking, shippoEnabled } from "../lib/shippo.js";

const router = Router();

/** An order counts as a successful sale once the seller has sent it (and it wasn't cancelled). */
const SENT = sql`('shipped', 'out_for_delivery', 'delivered')`;

const MIN_REVIEWS_FOR_PERCENT = 3;   // below this we say "not enough reviews yet" instead of a misleading 100%
const MIN_ORDERS_FOR_DISPATCH = 3;   // dispatch speed needs a few orders to be meaningful

async function authenticatedEmail(req: Request): Promise<string | null> {
  const { isAuthenticated, userId } = getAuth(req);
  if (!isAuthenticated || !userId) return null;
  const user = await clerkClient.users.getUser(userId);
  return user.primaryEmailAddress?.emailAddress?.trim().toLowerCase() ?? null;
}

// ── Reputation ───────────────────────────────────────────────────────────────

async function sellerReputation(email: string) {
  const insightsEnabled = await featureEnabled("reputation_insights");
  // These aggregates are independent. Running them concurrently cuts the seller-card
  // latency from five sequential database round trips to roughly one round trip window.
  const [revResult, salesResult, repeatResult, dispResult, sellerResult] = await Promise.all([
    db.execute(sql`
      SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE rating >= 4)::int AS positive,
             COUNT(*) FILTER (WHERE rating = 3)::int AS neutral,
             COUNT(*) FILTER (WHERE rating <= 2)::int AS negative,
             COALESCE(ROUND(AVG(rating)::numeric, 2), 0)::float AS average
      FROM reviews WHERE role = 'buyer_to_seller' AND removed_at IS NULL AND deleted_by_reviewer_at IS NULL AND LOWER(reviewee_email) = LOWER(${email})
    `),
    db.execute(sql`
      SELECT COUNT(*)::int AS n FROM orders
      WHERE LOWER(seller_email) = LOWER(${email}) AND status IN ${SENT}
    `),
    db.execute(sql`
      SELECT COUNT(*)::int AS n FROM (
        SELECT LOWER(buyer_email) AS b FROM orders
        WHERE LOWER(seller_email) = LOWER(${email}) AND status IN ${SENT}
        GROUP BY LOWER(buyer_email) HAVING COUNT(*) >= 2
      ) x
    `),
    db.execute(sql`
      SELECT COUNT(*)::int AS n,
             PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (shipped_at - created_at)) / 3600.0)::float AS median_hours
      FROM orders
      WHERE LOWER(seller_email) = LOWER(${email}) AND shipped_at IS NOT NULL
        AND shipped_at >= created_at AND created_at > NOW() - INTERVAL '90 days'
    `),
    db.execute(sql`
      SELECT u.name, u.created_at, u.verification_status,
             (SELECT l.seller_username FROM listings l WHERE LOWER(l.seller_email) = LOWER(${email}) AND l.seller_username IS NOT NULL ORDER BY l.created_at DESC LIMIT 1) AS username
      FROM users u WHERE LOWER(u.email) = LOWER(${email}) LIMIT 1
    `),
  ]);

  const rev = revResult.rows[0] as { total: number; positive: number; neutral: number; negative: number; average: number };
  const sales = salesResult.rows[0] as { n: number };
  const repeat = repeatResult.rows[0] as { n: number };
  const disp = dispResult.rows[0] as { n: number; median_hours: number | null };
  const seller = sellerResult.rows[0] as { name?: string | null; created_at?: string; verification_status?: string; username?: string | null } | undefined;

  const enoughReviews = rev.total >= MIN_REVIEWS_FOR_PERCENT;
  return {
    reviews: { total: rev.total, positive: rev.positive, neutral: rev.neutral, negative: rev.negative, average: rev.average },
    positivePercent: insightsEnabled && enoughReviews ? Math.round((rev.positive / rev.total) * 100) : null,
    insightsEnabled,
    successfulSales: insightsEnabled ? sales.n : 0,
    repeatBuyers: insightsEnabled ? repeat.n : 0,
    dispatchMedianHours: insightsEnabled && disp.n >= MIN_ORDERS_FOR_DISPATCH && disp.median_hours !== null ? Math.round(disp.median_hours * 10) / 10 : null,
    dispatchSampleSize: insightsEnabled ? disp.n : 0,
    replyMedianHours: insightsEnabled ? await (async () => {
      const rr = await db.execute(sql`WITH first_buyer AS (
        SELECT c.id, MIN(m.created_at) AS asked_at FROM marketplace_conversations c
        JOIN marketplace_messages m ON m.conversation_id=c.id AND LOWER(m.sender_email)=LOWER(c.buyer_email)
        WHERE LOWER(c.seller_email)=LOWER(${email}) GROUP BY c.id
      ), first_reply AS (
        SELECT f.id, f.asked_at, MIN(m.created_at) AS replied_at FROM first_buyer f
        JOIN marketplace_messages m ON m.conversation_id=f.id AND m.created_at>f.asked_at
        JOIN marketplace_conversations c ON c.id=f.id AND LOWER(m.sender_email)=LOWER(c.seller_email)
        GROUP BY f.id,f.asked_at
      ) SELECT COUNT(*)::int n, PERCENTILE_CONT(0.5) WITHIN GROUP
        (ORDER BY EXTRACT(EPOCH FROM (replied_at-asked_at))/3600.0)::float median_hours FROM first_reply`);
      const x=rr.rows[0] as {n:number;median_hours:number|null};
      return x.n>=3 && x.median_hours!==null ? Math.round(x.median_hours*10)/10 : null;
    })() : null,
    memberSince: seller?.created_at ?? null,
    publicId: (await db.execute(sql`SELECT md5(LOWER(${email})) AS id`)).rows[0]?.id,
    profile: {
      name: seller?.username || "Bazunk Seller",
      username: seller?.username ?? null,
      verified: seller?.verification_status === "verified",
    },
  };
}

// Public seller IDs are opaque, stable and never include email addresses.
router.get("/sellers/public/:id", async (req,res) => {
 const id=String(req.params.id||"").toLowerCase();
 if(!/^[a-f0-9]{32}$/.test(id)){res.status(404).json({error:"Seller not found"});return;}
 try {
  const match=await db.execute(sql`SELECT email FROM users WHERE md5(LOWER(email))=${id} LIMIT 1`);
  const email=String(match.rows[0]?.email||"");
  if(!email){res.status(404).json({error:"Seller not found"});return;}
  const region=String(req.query.region||"uk").toLowerCase();
  if(!["uk","us"].includes(region)){res.status(400).json({error:"Invalid region"});return;}
  const [reputation,reviewRows,listingRows]=await Promise.all([
   sellerReputation(email),
   db.execute(sql`SELECT r.id,r.rating,r.comment,r.item_title,r.created_at,r.seller_reply,r.seller_replied_at,r.item_as_described,r.dispatch_rating,r.packaging_rating,r.edited_at,TRUE AS verified_purchase,LEFT(split_part(r.reviewer_email,'@',1),2)||'••••' AS reviewer FROM reviews r WHERE r.role='buyer_to_seller' AND r.removed_at IS NULL AND r.deleted_by_reviewer_at IS NULL AND LOWER(r.reviewee_email)=LOWER(${email}) ORDER BY r.created_at DESC LIMIT 50`),
   db.execute(sql`SELECT l.id,l.public_id,l.title,l.price,l.price_gbp,l.image,l.condition FROM listings l WHERE LOWER(l.seller_email)=LOWER(${email}) AND l.status='active' AND LOWER(COALESCE(l.marketplace_region,'uk'))=${region} ORDER BY l.created_at DESC LIMIT 24`)
  ]);
  res.setHeader("Cache-Control","no-store");
  res.json({reputation,reviews:reviewRows.rows,listings:listingRows.rows});
 }catch(err){logger.error({err},"Public seller profile failed");res.status(500).json({error:"Unable to load seller profile"});}
});

router.get("/sellers/reputation", async (req, res) => {
  const email = typeof req.query.email === "string" ? req.query.email.trim() : "";
  if (!email) { res.status(400).json({ error: "email required" }); return; }
  try {
    res.setHeader("Cache-Control", "no-store");
    res.json(await sellerReputation(email));
  } catch (err) {
    logger.error({ err }, "Reputation failed");
    res.status(500).json({ error: "Failed to load seller profile" });
  }
});

/** Buyers get a lighter profile so sellers can see who they are dealing with. */
router.get("/buyers/reputation", async (req, res) => {
  const email = typeof req.query.email === "string" ? req.query.email.trim() : "";
  if (!email) { res.status(400).json({ error: "email required" }); return; }
  try {
    const rev = (await db.execute(sql`
      SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE rating >= 4)::int AS positive
      FROM reviews WHERE role = 'seller_to_buyer' AND removed_at IS NULL AND deleted_by_reviewer_at IS NULL AND LOWER(reviewee_email) = LOWER(${email})
    `)).rows[0] as { total: number; positive: number };
    const orders = (await db.execute(sql`
      SELECT COUNT(*)::int AS n FROM orders WHERE LOWER(buyer_email) = LOWER(${email}) AND status <> 'cancelled'
    `)).rows[0] as { n: number };
    res.json({
      reviews: rev.total,
      positivePercent: rev.total >= MIN_REVIEWS_FOR_PERCENT ? Math.round((rev.positive / rev.total) * 100) : null,
      orders: orders.n,
    });
  } catch (err) {
    logger.error({ err }, "Buyer reputation failed");
    res.status(500).json({ error: "Failed to load buyer profile" });
  }
});

// ── Reading reviews ──────────────────────────────────────────────────────────

router.get("/reviews/seller", async (req, res) => {
  const email = typeof req.query.email === "string" ? req.query.email.trim() : "";
  const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit ?? "10")) || 10));
  const offset = Math.max(0, parseInt(String(req.query.offset ?? "0")) || 0);
  if (!email) { res.status(400).json({ error: "email required" }); return; }
  try {
    const rows = await db.execute(sql`
      SELECT r.id, r.rating, r.comment, r.item_title, r.created_at, r.seller_reply, r.seller_replied_at, r.item_as_described, r.dispatch_rating, r.packaging_rating, r.edited_at, TRUE AS verified_purchase, split_part(r.reviewer_email, '@', 1) AS reviewer
      FROM reviews r
      WHERE r.role = 'buyer_to_seller' AND r.removed_at IS NULL AND r.deleted_by_reviewer_at IS NULL AND LOWER(r.reviewee_email) = LOWER(${email})
      ORDER BY r.created_at DESC LIMIT ${limit} OFFSET ${offset}
    `);
    // Only the start of the buyer's email is shown, partly masked
    const out = (rows.rows as any[]).map(r => ({
      ...r,
      reviewer: String(r.reviewer).length > 2 ? `${String(r.reviewer).slice(0, 2)}${"•".repeat(Math.min(4, String(r.reviewer).length - 2))}` : "Buyer",
    }));
    res.json(out);
  } catch (err) {
    logger.error({ err }, "Load reviews failed");
    res.status(500).json({ error: "Failed to load reviews" });
  }
});

// ── Writing reviews ──────────────────────────────────────────────────────────

router.post("/reviews", async (req, res) => {
  const { orderId, rating, comment, itemAsDescribed, dispatchRating, packagingRating } = req.body as { orderId?: string; rating?: number; comment?: string; itemAsDescribed?: number; dispatchRating?: number; packagingRating?: number };
  const stars = Math.round(Number(rating));
  if (!orderId) { res.status(400).json({ error: "orderId is required" }); return; }
  if (!(stars >= 1 && stars <= 5)) { res.status(400).json({ error: "Choose a rating from 1 to 5" }); return; }
  const text = typeof comment === "string" ? comment.trim().slice(0, 1000) : "";
  try {
    const reviewerEmail = await authenticatedEmail(req);
    if (!reviewerEmail) { res.status(401).json({ error: "Please sign in to leave a review" }); return; }
    const order = (await db.execute(sql`SELECT id, buyer_email, seller_email, item_title, status FROM orders WHERE id = ${orderId}`)).rows[0] as
      { id: string; buyer_email: string; seller_email: string | null; item_title: string; status: string } | undefined;
    if (!order) { res.status(404).json({ error: "Order not found" }); return; }
    if (!order.seller_email) { res.status(400).json({ error: "This order has no seller to review" }); return; }

    const me = reviewerEmail.toLowerCase();
    let role: "buyer_to_seller" | "seller_to_buyer";
    let reviewee: string;
    if (me === order.buyer_email.toLowerCase()) { role = "buyer_to_seller"; reviewee = order.seller_email; }
    else if (me === order.seller_email.toLowerCase()) { role = "seller_to_buyer"; reviewee = order.buyer_email; }
    else { res.status(403).json({ error: "You can only review orders you were part of" }); return; }
    if (order.buyer_email.toLowerCase() === order.seller_email.toLowerCase()) { res.status(400).json({ error: "You can't review yourself" }); return; }

    if (!["shipped", "out_for_delivery", "delivered"].includes(order.status)) {
      res.status(400).json({ error: "You can leave a review once the order has been sent." });
      return;
    }

    const inserted = await db.execute(sql`
      INSERT INTO reviews (order_id, role, reviewer_email, reviewee_email, rating, comment, item_title, item_as_described, dispatch_rating, packaging_rating)
      VALUES (${orderId}, ${role}, ${reviewerEmail}, ${reviewee}, ${stars}, ${text || null}, ${order.item_title},
        ${role === "buyer_to_seller" && Number(itemAsDescribed)>=1 && Number(itemAsDescribed)<=5 ? Math.round(Number(itemAsDescribed)) : null},
        ${role === "buyer_to_seller" && Number(dispatchRating)>=1 && Number(dispatchRating)<=5 ? Math.round(Number(dispatchRating)) : null},
        ${role === "buyer_to_seller" && Number(packagingRating)>=1 && Number(packagingRating)<=5 ? Math.round(Number(packagingRating)) : null})
      ON CONFLICT (order_id, role) DO NOTHING RETURNING id
    `);
    if (!inserted.rows.length) { res.status(409).json({ error: "You've already reviewed this order" }); return; }

    void sendSystemMessage(reviewee, {
      category: "Reviews",
      subject: `You received a ${stars}-star review`,
      body: `${role === "buyer_to_seller" ? "A buyer" : "A seller"} reviewed your order "${order.item_title}": ${"★".repeat(stars)}${"☆".repeat(5 - stars)}${text ? `\n\n“${text}”` : ""}`,
    });
    res.status(201).json({ ok: true, role });
  } catch (err) {
    logger.error({ err }, "Create review failed");
    res.status(500).json({ error: "Failed to save your review" });
  }
});

// Buyers/sellers may correct their own review for 30 days. The order/role cannot change.
router.patch("/reviews/:id", async (req, res) => {
  const id=Number(req.params.id); const stars=Math.round(Number(req.body?.rating));
  if(!id || stars<1 || stars>5) { res.status(400).json({error:"Choose a rating from 1 to 5"}); return; }
  const email=await authenticatedEmail(req); if(!email){res.status(401).json({error:"Please sign in"});return;}
  const row=(await db.execute(sql`SELECT * FROM reviews WHERE id=${id} LIMIT 1`)).rows[0] as any;
  if(!row || row.deleted_by_reviewer_at || row.removed_at){res.status(404).json({error:"Review not found"});return;}
  if(String(row.reviewer_email).toLowerCase()!==email){res.status(403).json({error:"You can only edit your own review"});return;}
  if(Date.now()-new Date(row.created_at).getTime()>30*86400000){res.status(400).json({error:"The 30-day editing window has ended"});return;}
  const comment=typeof req.body?.comment==="string"?req.body.comment.trim().slice(0,1000):"";
  const cat=(v:any)=>Number(v)>=1&&Number(v)<=5?Math.round(Number(v)):null;
  await db.execute(sql`UPDATE reviews SET rating=${stars},comment=${comment||null},
    item_as_described=${row.role==='buyer_to_seller'?cat(req.body?.itemAsDescribed):null},
    dispatch_rating=${row.role==='buyer_to_seller'?cat(req.body?.dispatchRating):null},
    packaging_rating=${row.role==='buyer_to_seller'?cat(req.body?.packagingRating):null},edited_at=NOW() WHERE id=${id}`);
  res.json({ok:true});
});
router.delete("/reviews/:id/mine", async (req,res)=>{
  const id=Number(req.params.id); const email=await authenticatedEmail(req); if(!email){res.status(401).json({error:"Please sign in"});return;}
  const r=await db.execute(sql`UPDATE reviews SET deleted_by_reviewer_at=NOW() WHERE id=${id} AND LOWER(reviewer_email)=LOWER(${email}) AND deleted_by_reviewer_at IS NULL RETURNING id`);
  if(!r.rows.length){res.status(404).json({error:"Review not found or not yours"});return;} res.json({ok:true});
});

// ── Review replies & reporting ───────────────────────────────────────────────

router.post("/reviews/:id/reply", async (req, res) => {
  const id = parseInt(String(req.params.id), 10);
  const reply = typeof req.body?.reply === "string" ? req.body.reply.trim().slice(0, 1000) : "";
  if (!id || !reply) { res.status(400).json({ error: "Write a reply first" }); return; }
  try {
    const email = await authenticatedEmail(req);
    if (!email) { res.status(401).json({ error: "Please sign in to reply" }); return; }
    const review = (await db.execute(sql`
      SELECT id, reviewee_email, role, seller_reply, removed_at FROM reviews WHERE id = ${id} LIMIT 1
    `)).rows[0] as any;
    if (!review || review.removed_at) { res.status(404).json({ error: "Review not found" }); return; }
    if (review.role !== "buyer_to_seller" || String(review.reviewee_email).toLowerCase() !== email.toLowerCase()) {
      res.status(403).json({ error: "Only the seller reviewed here can reply" }); return;
    }
    if (review.seller_reply) { res.status(409).json({ error: "You've already replied to this review" }); return; }
    await db.execute(sql`UPDATE reviews SET seller_reply = ${reply}, seller_replied_at = NOW() WHERE id = ${id}`);
    res.json({ ok: true, reply, repliedAt: new Date().toISOString() });
  } catch (err) {
    logger.error({ err }, "Review reply failed");
    res.status(500).json({ error: "Failed to save your reply" });
  }
});

const REPORT_REASONS = new Set(["abusive", "spam", "personal_information", "not_about_transaction", "other"]);
router.post("/reviews/:id/report", async (req, res) => {
  const id = parseInt(String(req.params.id), 10);
  const reason = typeof req.body?.reason === "string" ? req.body.reason : "";
  const details = typeof req.body?.details === "string" ? req.body.details.trim().slice(0, 1000) : "";
  if (!id || !REPORT_REASONS.has(reason)) { res.status(400).json({ error: "Choose a valid report reason" }); return; }
  try {
    const email = await authenticatedEmail(req);
    if (!email) { res.status(401).json({ error: "Please sign in to report a review" }); return; }
    const review = (await db.execute(sql`SELECT id, reviewer_email, removed_at FROM reviews WHERE id = ${id} LIMIT 1`)).rows[0] as any;
    if (!review || review.removed_at) { res.status(404).json({ error: "Review not found" }); return; }
    if (String(review.reviewer_email).toLowerCase() === email.toLowerCase()) { res.status(400).json({ error: "You can't report your own review" }); return; }
    const inserted = await db.execute(sql`
      INSERT INTO review_reports (review_id, reporter_email, reason, details)
      VALUES (${id}, ${email}, ${reason}, ${details || null})
      ON CONFLICT (review_id, reporter_email) DO NOTHING RETURNING id
    `);
    if (!inserted.rows.length) { res.status(409).json({ error: "You've already reported this review" }); return; }
    res.status(201).json({ ok: true });
  } catch (err) {
    logger.error({ err }, "Review report failed");
    res.status(500).json({ error: "Failed to report review" });
  }
});

// ── Seller side: see their orders and dispatch them ─────────────────────────

router.get("/orders/seller", async (req, res) => {
  try {
    const email = await authenticatedEmail(req);
    if (!email) { res.status(401).json({ error: "Please sign in to view your sales" }); return; }
    // Repair Stripe Dashboard refunds that occurred before refund webhooks were enabled.
    // Limit remote calls to recent, still-dispatchable orders; never block the sales page if Stripe is unavailable.
    const candidates=(await db.execute(sql`
      SELECT DISTINCT stripe_session_id FROM orders
      WHERE LOWER(seller_email)=LOWER(${email}) AND stripe_session_id IS NOT NULL
        AND status IN ('pending','confirmed','preparing')
        AND created_at > NOW() - INTERVAL '45 days'
      ORDER BY stripe_session_id LIMIT 20
    `)).rows as Array<{stripe_session_id:string}>;
    await Promise.all(candidates.map(async row=>{
      try{await reconcileFullyRefundedSession(row.stripe_session_id);}
      catch(err){logger.warn({err}, "Could not reconcile seller's Stripe refund");}
    }));
    const rows = await db.execute(sql`
      SELECT o.id, o.item_title, o.item_image, o.price, o.status, o.seller_fee, o.seller_fee_rate, o.seller_type, COALESCE(o.seller_net,o.price-o.seller_fee) seller_net, o.buyer_protection_fee, o.delivery_fee, o.buyer_total, o.stripe_transfer_id, o.delivered_at, o.payout_transferred_at, o.payout_status, o.refunded_total, o.tracking_number, o.carrier, o.tracking_status, o.tracking_last_event, o.tracking_updated_at, o.tracking_eta, o.address,
             o.created_at, o.shipped_at, split_part(o.buyer_email, '@', 1) AS buyer_name, o.buyer_email,
             (SELECT r.rating FROM reviews r WHERE r.order_id = o.id AND r.role = 'seller_to_buyer') AS my_review_rating,
             (SELECT r.rating FROM reviews r WHERE r.order_id = o.id AND r.role = 'buyer_to_seller') AS buyer_review_rating
      FROM orders o WHERE LOWER(o.seller_email) = LOWER(${email}) ORDER BY o.created_at DESC LIMIT 300
    `);
    res.json(rows.rows);
  } catch (err) {
    logger.error({ err }, "Seller orders failed");
    res.status(500).json({ error: "Failed to load your sales" });
  }
});

router.post("/orders/:id/dispatch", async (req, res) => {
  const { carrier, trackingNumber } = req.body as { carrier?: string; trackingNumber?: string };
  try {
    const sellerEmail = await authenticatedEmail(req);
    if (!sellerEmail) { res.status(401).json({ error: "Please sign in to dispatch orders" }); return; }
    const order = (await db.execute(sql`SELECT id, buyer_email, seller_email, item_title, status FROM orders WHERE id = ${req.params.id}`)).rows[0] as
      { id: string; buyer_email: string; seller_email: string | null; item_title: string; status: string } | undefined;
    if (!order) { res.status(404).json({ error: "Order not found" }); return; }
    if (!order.seller_email || order.seller_email.toLowerCase() !== sellerEmail.toLowerCase()) { res.status(403).json({ error: "That isn't your order" }); return; }
    if (["cancelled", "delivered", "refunded"].includes(order.status)) { res.status(400).json({ error: `This order is already ${order.status}.` }); return; }
    if (["shipped", "out_for_delivery"].includes(order.status)) { res.status(400).json({ error: "This order has already been dispatched." }); return; }

    await db.execute(sql`
      UPDATE orders SET status = 'shipped', shipped_at = COALESCE(shipped_at, NOW()),
        carrier = COALESCE(${carrier?.trim() || null}, carrier),
        tracking_number = COALESCE(${trackingNumber?.trim() || null}, tracking_number),
        updated_at = NOW()
      WHERE id = ${order.id}
    `);
    if (trackingNumber?.trim() && carrier?.trim() && shippoEnabled()) {
      try {
        const track:any=await registerTracking(carrier.trim(),trackingNumber.trim(),order.id);
        const latest=track?.tracking_status;
        await db.execute(sql`UPDATE orders SET
          tracking_status=${latest?.status??null},
          tracking_eta=${track?.eta??null},
          estimated_delivery=COALESCE(${track?.eta??null},estimated_delivery),
          tracking_last_event=${latest?.status_details??null},
          tracking_updated_at=NOW(),
          tracking_history=${JSON.stringify(track?.tracking_history??[])}::jsonb
          WHERE id=${order.id}`);
      } catch (err) {
        logger.warn({err,orderId:order.id},"Order dispatched but Shippo tracking registration failed");
      }
    }
    void sendSystemMessage(order.buyer_email, {
      category: "Orders",
      subject: "Your order is on its way",
      body: `Good news — "${order.item_title}" has been dispatched.${carrier ? `\n\nCarrier: ${carrier}` : ""}${trackingNumber ? `\nTracking number: ${trackingNumber}` : ""}\n\nOnce it arrives, please leave the seller a review from your Orders page.`,
    });
    res.json({ ok: true });
  } catch (err) {
    logger.error({ err }, "Dispatch failed");
    res.status(500).json({ error: "Failed to dispatch the order" });
  }
});

// ── Admin moderation ─────────────────────────────────────────────────────────

router.get("/admin/reviews", requireAdmin, async (_req, res) => {
  const rows = await db.execute(sql`
    SELECT r.id, r.order_id, r.role, r.reviewer_email, r.reviewee_email, r.rating, r.comment, r.item_title,
           r.created_at, r.seller_reply, r.seller_replied_at, r.removed_at, r.removed_reason,
           COUNT(rr.id)::int AS report_count,
           COALESCE(json_agg(json_build_object('reason', rr.reason, 'details', rr.details, 'reporter', rr.reporter_email, 'created_at', rr.created_at)
             ORDER BY rr.created_at DESC) FILTER (WHERE rr.id IS NOT NULL), '[]'::json) AS reports
    FROM reviews r LEFT JOIN review_reports rr ON rr.review_id = r.id
    GROUP BY r.id ORDER BY COUNT(rr.id) DESC, r.created_at DESC LIMIT 300
  `);
  res.json(rows.rows);
});

router.delete("/admin/reviews/:id", requireAdmin, async (req, res) => {
  const id = parseInt(String(req.params.id), 10);
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 500) : "Removed by admin";
  if (!id) { res.status(400).json({ error: "bad id" }); return; }
  await db.execute(sql`UPDATE reviews SET removed_at = NOW(), removed_reason = ${reason || "Removed by admin"} WHERE id = ${id}`);
  logger.info({ id }, "Admin removed review");
  res.json({ ok: true });
});

router.post("/admin/reviews/:id/restore", requireAdmin, async (req, res) => {
  const id = parseInt(String(req.params.id), 10);
  if (!id) { res.status(400).json({ error: "bad id" }); return; }
  await db.execute(sql`UPDATE reviews SET removed_at = NULL, removed_reason = NULL WHERE id = ${id}`);
  logger.info({ id }, "Admin restored review");
  res.json({ ok: true });
});

export default router;
