import { shipsToCountry } from "../lib/listingShipping.js";
import { startSpecialCheckout, fulfillSpecialCheckout } from "../lib/specialCheckout.js";
import { authenticatedSellerEmail } from "../lib/authenticatedSeller.js";
import { getAuth, clerkClient } from "@clerk/express";
import { percentage, minor } from "../lib/marketplaceFees.js";
import { quoteCart, saveFeeSnapshot, QuoteError } from "../lib/checkoutQuote.js";
import { isBanned } from "../lib/banned.js";
import { Router } from "express";
import { sql } from "drizzle-orm";
import { db, usersTable, creditTransactionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { storage } from "../storage.js";
import { getUncachableStripeClient, getStripePublishableKey } from "../stripeClient.js";
import { convertAmount, smallestUnit } from "../fxRates.js";
import { logger } from "../lib/logger.js";
import { sendCreditsConfirmation, sendOrderConfirmation } from "../email.js";
import { fulfillAuctionSession } from "../lib/auctionFulfillment.js";
import { fulfillCartSession } from "../lib/fulfillment.js";
import { sendSystemMessage } from "../lib/systemMessages.js";

const router = Router();

import { recordCreditEconomy } from "../lib/creditEconomy.js";
// 100 credits = £1
const CREDITS_PER_GBP = 100;

const PACKAGES: Record<string, { price: number; bonus: number; name: string }> = {
  starter:  { price: 5,   bonus: 0,    name: "Starter Package" },
  basic:    { price: 10,  bonus: 0.5,  name: "Basic Package" },
  popular:  { price: 25,  bonus: 2.5,  name: "Popular Package" },
  pro:      { price: 50,  bonus: 7.5,  name: "Pro Package" },
  business: { price: 100, bonus: 20,   name: "Business Package" },
};

// Falls back to a real, valid URL instead of "https://undefined" (which Stripe
// rejects) when there's no Origin header and PUBLIC_BASE_URL isn't set.
function resolveOrigin(req: import("express").Request): string {
  return (
    req.headers.origin ||
    process.env.PUBLIC_BASE_URL ||
    "https://bazunk-web.onrender.com"
  );
}

async function customerForAccount(email: string) {
  const stripe = await getUncachableStripeClient();
  const user = await storage.getUser(email);
  let customerId = user?.stripeCustomerId;
  if (!customerId) {
    const customer = await stripe.customers.create({ email });
    await storage.setStripeCustomerId(email, customer.id);
    customerId = customer.id;
  }
  return { stripe, customerId };
}

router.get("/stripe/payment-methods", async (req, res) => {
  try {
    const email = await authenticatedSellerEmail(req, res); if (!email) return;
    const { stripe, customerId } = await customerForAccount(email);
    const [methods, customer] = await Promise.all([
      stripe.paymentMethods.list({ customer: customerId, type: "card", limit: 100 }),
      stripe.customers.retrieve(customerId),
    ]);
    const defaultId = !customer.deleted && typeof customer.invoice_settings?.default_payment_method === "string"
      ? customer.invoice_settings.default_payment_method : null;
    res.setHeader("Cache-Control", "no-store");
    res.json(methods.data.map(m => ({ id: m.id, brand: m.card?.brand, last4: m.card?.last4,
      expiry: `${m.card?.exp_month}/${m.card?.exp_year}`, name: m.billing_details.name, default: m.id === defaultId })));
  } catch(e) { logger.error({err:e}, "Payment method list failed"); res.status(500).json({error:"Could not retrieve payment methods"}); }
});

router.post("/stripe/payment-methods/setup", async (req, res) => {
  try {
    const email = await authenticatedSellerEmail(req, res); if (!email) return;
    const { stripe, customerId } = await customerForAccount(email);
    const origin = new URL(resolveOrigin(req));
    if (!["https://bazunk.com", "https://www.bazunk.com", "http://localhost:5173"].includes(origin.origin)) {
      res.status(400).json({error:"Unrecognised return origin"}); return;
    }
    const session = await stripe.checkout.sessions.create({
      mode: "setup", customer: customerId,
      payment_method_types: ["card"],
      success_url: `${origin.origin}/dashboard?tab=payment-cards&card_setup=success`,
      cancel_url: `${origin.origin}/dashboard?tab=payment-cards&card_setup=cancelled`,
    });
    res.json({url:session.url});
  } catch(e) { logger.error({err:e}, "Card setup failed"); res.status(500).json({error:"Could not start secure card setup"}); }
});

router.delete("/stripe/payment-methods/:id", async (req, res) => {
  try {
    const email = await authenticatedSellerEmail(req, res); if (!email) return;
    const {stripe, customerId} = await customerForAccount(email);
    const method = await stripe.paymentMethods.retrieve(req.params.id);
    if (method.customer !== customerId) {res.status(404).json({error:"Card not found"});return;}
    await stripe.paymentMethods.detach(method.id);
    res.json({success:true});
  } catch(e) {logger.error({err:e},"Card removal failed");res.status(500).json({error:"Could not remove card"});}
});

router.post("/stripe/payment-methods/:id/default", async (req, res) => {
  try {
    const email = await authenticatedSellerEmail(req, res); if (!email) return;
    const {stripe, customerId} = await customerForAccount(email);
    const method = await stripe.paymentMethods.retrieve(req.params.id);
    if (method.customer !== customerId) {res.status(404).json({error:"Card not found"});return;}
    await stripe.customers.update(customerId,{invoice_settings:{default_payment_method:method.id}});
    res.json({success:true});
  } catch(e) {logger.error({err:e},"Default card update failed");res.status(500).json({error:"Could not update default card"});}
});

router.get("/stripe/publishable-key", async (_req, res) => {
  try {
    const publishableKey = await getStripePublishableKey();
    res.json({ publishableKey });
  } catch (err) {
    logger.error({ err }, "Failed to get publishable key");
    res.status(500).json({ error: "Failed to get publishable key", message: String(err) });
  }
});

router.get("/stripe/balance/:email", async (req, res) => {
  try {
    const { email } = req.params;
    if (!email) { res.status(400).json({ error: "email required" }); return; }
    const balance = await storage.getCredits(decodeURIComponent(email));
    res.json({ balance });
  } catch (err) {
    logger.error({ err }, "Failed to get balance");
    res.status(500).json({ error: "Failed to get balance", message: String(err) });
  }
});

router.post("/stripe/sync-user", async (req, res) => {
  try {
    const { email, name } = req.body;
    if (!email) { res.status(400).json({ error: "email required" }); return; }
    if (await isBanned(email)) { res.status(403).json({ error: "This account has been suspended.", banned: true }); return; }
    const user = await storage.upsertUser(email, name);
    const balance = parseFloat(user.credits as string);
    res.json({ balance, username: user.username ?? null, name: user.name ?? null });
  } catch (err) {
    logger.error({ err }, "Failed to sync user");
    res.status(500).json({ error: "Failed to sync user", message: String(err) });
  }
});

router.post("/stripe/checkout", async (req, res) => {
  try {
    const {name, packageId, customAmount, attempt} = req.body;
    const email = String(req.body.email ?? "").trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email) || typeof attempt !== "string" || !/^[0-9a-f-]{36}$/.test(attempt)) {
      res.status(400).json({error:"A valid email and payment reference are required."}); return;
    }
    const existing = (await db.execute(sql`SELECT email,params,created_at,session_id FROM web_checkout_attempts WHERE id=${attempt}`)).rows[0] as any;
    if (existing) {
      if (existing.email !== email || existing.params.metadata?.type !== "credits") throw new QuoteError("Payment reference is already in use.",409);
      res.json(await resumeWebCheckout(attempt,existing));
      return;
    }

    let basePrice: number;
    let bonus: number;
    let packageName: string;

    if (packageId && PACKAGES[packageId]) {
      const pkg = PACKAGES[packageId];
      basePrice = pkg.price;
      bonus = pkg.bonus;
      packageName = pkg.name;
    } else if (customAmount && customAmount > 0) {
      basePrice = parseFloat(customAmount);
      bonus =
        basePrice >= 100 ? basePrice * 0.2
        : basePrice >= 50 ? basePrice * 0.15
        : basePrice >= 25 ? basePrice * 0.1
        : basePrice >= 10 ? basePrice * 0.05
        : 0;
      packageName = "Custom Package";
    } else {
      res.status(400).json({ error: "packageId or customAmount required" }); return;
    }

    const totalCredits = basePrice + bonus;

    if (await isBanned(email)) { res.status(403).json({ error: "This account has been suspended.", banned: true }); return; }
    await storage.upsertUser(email, name);

    const origin = resolveOrigin(req);

    const params = {
      customer_email: email,
      client_reference_id: email,
      line_items: [
        {
          price_data: {
            currency: "gbp",
            unit_amount: Math.round(basePrice * 100),
            product_data: {
              name: packageName,
              description: `${Math.round(totalCredits * CREDITS_PER_GBP).toLocaleString()} credits (${Math.round(basePrice * CREDITS_PER_GBP)} base + ${Math.round(bonus * CREDITS_PER_GBP)} bonus) · 100 credits = £1`,
            },
          },
          quantity: 1,
        },
      ],
      mode: "payment" as const,
      payment_intent_data:{metadata:{platform:"bazunk"}},
      metadata: {
        platform:"bazunk",type:"credits",email,
        totalCredits: totalCredits.toFixed(2),
        basePrice: basePrice.toFixed(2),
        bonusCredits: bonus.toFixed(2),
        packageName,
      },
      success_url: `${origin}/credits?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/credits`,
    };
    await db.execute(sql`INSERT INTO web_checkout_attempts(id,email,params) VALUES(${attempt},${email},${JSON.stringify(params)}::jsonb) ON CONFLICT(id) DO NOTHING`);
    const saved = (await db.execute(sql`SELECT email,params,created_at,session_id FROM web_checkout_attempts WHERE id=${attempt}`)).rows[0] as any;
    if (saved.email !== email || saved.params.metadata?.type !== "credits") throw new QuoteError("Payment reference is already in use.",409);
    res.json(await resumeWebCheckout(attempt,saved));
  } catch (err) {
    logger.error({ err }, "Failed to create checkout session");
    res.status(err instanceof QuoteError ? err.status : 503).json({error:err instanceof QuoteError ? err.message : "Unable to start checkout. Try again shortly."});
  }
});

router.post("/stripe/seller-fee-estimate",async(req,res)=>{
  try {
    const auth=getAuth(req);if(!auth.isAuthenticated || !auth.userId){res.status(401).json({error:"Sign in to calculate seller fees."});return;}
    const account=await clerkClient.users.getUser(auth.userId);
    const email=account.primaryEmailAddress?.emailAddress;
    if(!email){res.status(401).json({error:"Account email required."});return;}
    const row=(await db.execute(sql`SELECT seller_type FROM users WHERE LOWER(email)=LOWER(${email}) LIMIT 1`)).rows[0] as any;
    const sellerType=String(row?.seller_type??"private");
    const settings=(await db.execute(sql`SELECT key,value FROM site_settings WHERE key LIKE 'fee_rate_%'`)).rows as any[];
    const fees=Object.fromEntries(settings.map(r=>[r.key,r.value]));
    const rate=sellerType==="private"?0:percentage(fees[`fee_rate_${String(req.body.category??"").toLowerCase()}`],percentage(fees.fee_rate_default,5));
    const amount=minor(req.body.amount??0),fee=Math.round(amount*rate/100);
    res.json({sellerType,rate,sellerFee:fee/100,sellerNet:(amount-fee)/100,currency:"GBP"});
  }catch(err){res.status(400).json({error:"Could not calculate seller fees."});}
});

router.post("/stripe/quote-cart", async (req,res) => {
  try {
    const quote=await quoteCart(req.body.items);
    res.setHeader("Cache-Control","no-store");
    res.json({currency:quote.currency,subtotal:(quote.subtotalMinor+(quote.bundleDiscountMinor??0))/100,privateSubtotal:quote.privateSubtotalMinor/100,buyerProtectionFee:quote.buyerProtectionMinor/100,delivery:quote.deliveryMinor/100,bundleDiscount: (quote.bundleDiscountMinor??0)/100,bundleBreakdown:quote.bundleBreakdown??[],total:quote.totalMinor/100,protectionPercent:quote.protectionPercent,fixedProtection:quote.fixedMinor/100,items:[...new Map(quote.units.map(u=>[u.id,{id:u.id,title:u.title,price:u.priceMinor/100,sellerType:u.sellerType}])).values()]});
  } catch(err) { res.status(err instanceof QuoteError ? err.status : 500).json({error:err instanceof QuoteError ? err.message : "Could not calculate checkout fees."}); }
});

router.post("/stripe/special-checkout", async(req,res)=>{
  try {
    const email=await authenticatedSellerEmail(req,res);if(!email)return;
    const kind=req.body?.kind, id=req.body?.id;
    if((kind!=="auction"&&kind!=="flash"&&kind!=="find_it")||typeof id!=="string"||!id.trim()||id.length>100) {
      res.status(400).json({error:"Invalid sale reference"});return;
    }
    const origin=new URL(resolveOrigin(req)).origin;
    if(!["https://bazunk.com","https://www.bazunk.com","https://bazunk-web.onrender.com","http://localhost:5173"].includes(origin)){
      res.status(400).json({error:"Unrecognised checkout origin"});return;
    }
    const result=await startSpecialCheckout(kind,id,email,origin);
    res.json(result);
  }catch(err){logger.error({err},"Special sale checkout failed");res.status(409).json({error:err instanceof Error?err.message:"Checkout unavailable"});}
});

async function resumeWebCheckout(attempt:string, row:{params: import("stripe").default.Checkout.SessionCreateParams; created_at:Date; session_id:string|null}) {
  const stripe = await getUncachableStripeClient();
  if (!row.session_id && Date.now() - new Date(row.created_at).getTime() >= 23*60*60*1000) {
    throw new QuoteError("This payment needs reconciliation before you can retry.",409);
  }
  const session = row.session_id ? await stripe.checkout.sessions.retrieve(row.session_id)
    : await stripe.checkout.sessions.create(row.params,{idempotencyKey:"bazunk-web-"+attempt});
  if (!row.session_id) await db.execute(sql`UPDATE web_checkout_attempts SET session_id=${session.id} WHERE id=${attempt}`);
  if (session.status === "expired") return {expired:true,error:"Checkout expired. Start again when ready."};
  if (session.status !== "open") return {url:row.params.success_url?.replace("{CHECKOUT_SESSION_ID}",session.id)};
  return {url:session.url};
}

router.post("/stripe/checkout-cart", async (req, res) => {
  try {
    const body=req.body as Record<string,unknown>;
    const email=String(body.email??"").trim().toLowerCase();
    const name=typeof body.name==="string" ? body.name : undefined;
    if(!/^\S+@\S+\.\S+$/.test(email)) throw new QuoteError("A valid email is required.");
    const attempt = body.attempt;
    if (typeof attempt !== "string" || !/^[0-9a-f-]{36}$/.test(attempt)) throw new QuoteError("Refresh checkout to obtain a payment reference.");
    const previous = (await db.execute(sql`SELECT email,params,created_at,session_id FROM web_checkout_attempts WHERE id=${attempt}`)).rows[0] as any;
    if (previous) {
      if (previous.email !== email || previous.params.metadata?.type !== "cart") throw new QuoteError("Checkout already started with a different email.",409);
      res.json(await resumeWebCheckout(attempt,previous));
      return;
    }
    // Credits and demo promo codes were never discounted by Stripe. Do not charge
    // a full cash price while also subtracting credits from the buyer's balance.
    if(Number(body.creditsApplied??0)>0 || body.promoCode) throw new QuoteError("Marketplace credits and promotion codes are not supported for this checkout.");
    const shipping=body.shippingAddress as Record<string,unknown>|undefined;
    const shippingName=String(shipping?.name??"").trim();
    const shippingLine1=String(shipping?.line1??"").trim();
    const shippingCity=String(shipping?.city??"").trim();
    const shippingPostcode=String(shipping?.postcode??"").trim();
    const shippingCountry=String(shipping?.country??"").trim().toUpperCase();
    if(!shippingName || !shippingLine1 || !shippingCity || !shippingPostcode || !/^[A-Z]{2}$/.test(shippingCountry) || [shippingName,shippingLine1,shippingCity,shippingPostcode].some(v=>v.length>200))
      throw new QuoteError("Enter a valid full delivery address before payment.");
    // Check destination against each seller's stated zone. Missing shipping rules
    // cannot be interpreted as free or worldwide shipping.
    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 100 ||
        !body.items.every((item: unknown) => item !== null && typeof item === "object" &&
          Number.isSafeInteger(Number((item as {id?: unknown}).id)) && Number((item as {id?: unknown}).id) > 0 &&
          Number.isSafeInteger(Number((item as {quantity?: unknown}).quantity)) && Number((item as {quantity?: unknown}).quantity) > 0 &&
          Number((item as {quantity?: unknown}).quantity) <= 100)) {
      throw new QuoteError("Your basket contains invalid items or quantities.", 400);
    }
    const cartIds=(body.items as Array<{id:number}>).map(x=>Number(x.id));
    const shippingRows=(await db.execute(sql`SELECT id,ship_origin,ship_zone FROM listings WHERE id IN (${sql.join(cartIds.map(id=>sql`${id}`),sql`, `)})`)).rows as Array<Record<string,unknown>>;
    if(shippingRows.length!==new Set(cartIds).size)throw new QuoteError("A listing is no longer available.",409);
    for(const row of shippingRows){
      if (!shipsToCountry(String(row.ship_zone ?? ""), String(row.ship_origin ?? ""), shippingCountry))
        throw new QuoteError("One or more sellers have not enabled delivery to this destination. Please update your basket or delivery address.",409);
    }
    const quote=await quoteCart(body.items);
    if(body.expectedTotal==null || Math.round(Number(body.expectedTotal)*100)!==quote.totalMinor)
      throw new QuoteError("Your cart price or fees changed. Refresh the fee breakdown before paying.",409);
    await storage.upsertUser(email,name);
    const snapshotId=await saveFeeSnapshot(quote);
    // Discounts can leave different per-unit prices for the same listing.
    // Group by listing AND final discounted unit price to match the frozen quote.
    const grouped=new Map<string,{title:string;priceMinor:number;quantity:number}>();
    for(const unit of quote.units) {
      const key=unit.id+":"+(unit.variantSku??"")+":"+unit.priceMinor;
      const prev=grouped.get(key);
      if(prev)prev.quantity++;
      else grouped.set(key,{title:unit.title,priceMinor:unit.priceMinor,quantity:1});
    }
    const lineItems=[...grouped.values()].map(item=>({price_data:{currency:"gbp",unit_amount:item.priceMinor,product_data:{name:item.title}},quantity:item.quantity}));
    if(quote.buyerProtectionMinor) lineItems.push({price_data:{currency:"gbp",unit_amount:quote.buyerProtectionMinor,product_data:{name:"Buyer Protection — personal seller items"}},quantity:1});
    if(quote.deliveryMinor) lineItems.push({price_data:{currency:"gbp",unit_amount:quote.deliveryMinor,product_data:{name:"Delivery"}},quantity:1});
    const origin=resolveOrigin(req);
    const sessionParams = {customer_email:email,client_reference_id:email,line_items:lineItems,mode:"payment" as const,payment_intent_data:{metadata:{platform:"bazunk"}},metadata:{platform:"bazunk",email,type:"cart",shippingName,shippingLine1,shippingLine2:String(shipping?.line2??"").slice(0,200),shippingCity,shippingRegion:String(shipping?.region??"").slice(0,200),shippingPostcode,shippingCountry,shippingPhone:String(shipping?.phone??"").slice(0,100),feeQuoteId:snapshotId,feePolicy:quote.policy,chargeCurrency:"GBP",creditsApplied:"0",buyerProtectionFee:(quote.buyerProtectionMinor/100).toFixed(2),buyerProtectionPercent:String(quote.protectionPercent)},success_url:`${origin}/checkout?session_id={CHECKOUT_SESSION_ID}`,cancel_url:`${origin}/checkout`};
    await db.execute(sql`INSERT INTO web_checkout_attempts(id,email,params) VALUES(${attempt},${email},${JSON.stringify(sessionParams)}::jsonb) ON CONFLICT(id) DO NOTHING`);
    const saved = (await db.execute(sql`SELECT email,params,created_at,session_id FROM web_checkout_attempts WHERE id=${attempt}`)).rows[0] as any;
    if (saved.email !== email || saved.params.metadata?.type !== "cart") throw new QuoteError("Checkout already started with a different email.",409);
    res.json(await resumeWebCheckout(attempt,saved));

  } catch(err) {
    logger.error({err},"Failed to create cart checkout session");
    res.status(err instanceof QuoteError ? err.status : 500).json({error:err instanceof QuoteError ? err.message : "Failed to create checkout session"});
  }
});

router.post("/stripe/confirm-cart-payment", async (req, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const email = body.email as string;
    const sessionId = body.sessionId as string | undefined;
    const creditsApplied = parseFloat((body.creditsApplied as string) ?? "0") || 0;
    const freeOrder = body.freeOrder === true;

    if (!email && !sessionId) { res.status(400).json({ error: "email required" }); return; }

    if (sessionId) {
      const stripe = await getUncachableStripeClient();
      const paidSession = await stripe.checkout.sessions.retrieve(sessionId);
      if (paidSession.metadata?.type === "special_sale") {
        if (paidSession.client_reference_id?.toLowerCase() !== String(email ?? "").toLowerCase()) {
          res.status(403).json({error:"Email mismatch"});return;
        }
        if (paidSession.payment_status !== "paid") {res.status(400).json({error:"Payment not completed"});return;}
        await fulfillSpecialCheckout(sessionId);
        res.json({success:true});return;
      }
      const result = await fulfillCartSession(sessionId, email);
      if (result.status === "not_paid") { res.status(400).json({ error: "Payment not completed" }); return; }
      if (result.status === "email_mismatch") { res.status(403).json({ error: "Email mismatch" }); return; }
      // A verified paid session closes matching abandoned-checkout candidates.
      // Recovery tracking is optional and must not make fulfilment fail.
      try {
        {
          const registry=(await db.execute(sql`SELECT to_regclass('public.checkout_recovery') AS name`)).rows[0]?.name;
          if(registry) await db.execute(sql`UPDATE checkout_recovery SET status='completed',updated_at=NOW()
           WHERE LOWER(buyer_email)=LOWER(${paidSession.customer_email || paidSession.customer_details?.email || paidSession.client_reference_id || email})
           AND status='open'`);
        }
      } catch(err) { logger.warn({err},"Could not close checkout recovery record"); }

    } else { res.status(400).json({error:"A paid checkout session is required."}); return; }


    res.json({ success: true });
  } catch (err) {
    logger.error({ err }, "Failed to confirm cart payment");
    res.status(500).json({ error: "Payment verification is temporarily unavailable. Your payment may have succeeded; check your order history before trying again." });
  }
});

// ── Stripe Connect (seller payouts) ──────────────────────────────────────────

// Stripe Accounts v2 recipient/Express integration. v2 account IDs remain compatible
// with Stripe-hosted Account Links and Express login links.
async function connectSellerEmail(req: import("express").Request): Promise<string | null> {
  const auth = getAuth(req);
  if (!auth.isAuthenticated || !auth.userId) return null;
  const account = await clerkClient.users.getUser(auth.userId);
  return account.primaryEmailAddress?.emailAddress?.toLowerCase() ?? null;
}

router.post("/stripe/connect/onboard", async (req, res) => {
  try {
    const email = await connectSellerEmail(req);
    if (!email) { res.status(401).json({ error: "Sign in to connect seller payouts." }); return; }
    const { name, country } = (req.body || {}) as { name?: string; country?: string };
    const sellerCountry = typeof country === "string" ? country.trim().toUpperCase() : "";
    if (!/^[A-Z]{2}$/.test(sellerCountry)) { res.status(400).json({ error: "Choose your country of residence before connecting payouts." }); return; }
    await storage.upsertUser(email, name);
    const stripe = await getUncachableStripeClient();
    let accountId = await storage.getStripeAccountId(email);
    if (!accountId) {
      // Recipient-only: Bazunk takes payment on its platform and transfers the
      // seller proceeds. Express requires the platform to collect fees/losses.
      const account = await stripe.v2.core.accounts.create({
        contact_email: email,
        identity: { country: sellerCountry },
        display_name: name || email.split("@")[0],
        dashboard: "express",
        configuration: { recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } } },
        defaults: { responsibilities: { fees_collector: "application", losses_collector: "application" } },
        metadata: { bazunk_email: email },
      } as any, { apiVersion: "2026-09-30.endive" as any });
      accountId = account.id;
      await storage.setStripeAccountId(email, accountId);
    }
    const origin = resolveOrigin(req);
    const link = await stripe.v2.core.accountLinks.create({
      account: accountId,
      use_case:{type:"account_onboarding",account_onboarding:{
        configurations:["recipient"],
        refresh_url:`${origin}/dashboard?section=seller-payouts&connect=refresh`,
        return_url:`${origin}/dashboard?section=seller-payouts&connect=success`,
      }},
    });
    res.json({ url: link.url });
  } catch (err) {
    logger.error({ err }, "Failed to create Connect onboarding link");
    res.status(503).json({ error: "Seller payouts are temporarily unavailable. Please try again later." });
  }
});

router.get("/stripe/connect/status/:email", async (req, res) => {
  try {
    const email = await connectSellerEmail(req);
    if (!email) { res.status(401).json({ error: "Sign in required." }); return; }
    if (decodeURIComponent(req.params.email).toLowerCase() !== email) { res.status(403).json({ error: "Forbidden" }); return; }
    const accountId = await storage.getStripeAccountId(email);
    if (!accountId) { res.json({ connected: false, chargesEnabled: false, payoutsEnabled: false, accountId: null }); return; }
    const stripe = await getUncachableStripeClient();
    const account = await stripe.v2.core.accounts.retrieve(accountId, { include: ["configuration.recipient", "requirements"] } as any, { apiVersion: "2026-09-30.endive" as any });
    const recipient = (account as any).configuration?.recipient;
    const transfers = recipient?.capabilities?.stripe_balance?.stripe_transfers;
    const payouts = recipient?.capabilities?.stripe_balance?.payouts;
    const active = transfers?.status === "active";
    res.json({
      connected: true, chargesEnabled: active, payoutsEnabled: active && (payouts == null || payouts.status === "active"),
      accountId, detailsSubmitted: active,
    });
  } catch (err) {
    logger.error({ err }, "Failed to get Connect status");
    res.status(503).json({ error: "Could not check payout status." });
  }
});

router.get("/stripe/connect/dashboard-link/:email", async (req, res) => {
  try {
    const email = await connectSellerEmail(req);
    if (!email) { res.status(401).json({ error: "Sign in required." }); return; }
    if (decodeURIComponent(req.params.email).toLowerCase() !== email) { res.status(403).json({ error: "Forbidden" }); return; }
    const accountId = await storage.getStripeAccountId(email);
    if (!accountId) { res.status(404).json({ error: "No connected account" }); return; }
    const stripe = await getUncachableStripeClient();
    const link = await stripe.accounts.createLoginLink(accountId);
    res.json({ url: link.url });
  } catch (err) {
    logger.error({ err }, "Failed to create dashboard link");
    res.status(503).json({ error: "Could not open Stripe payout dashboard." });
  }
});

router.post("/stripe/apply-credits", async (req, res) => {
  try {
    const { sessionId, email } = req.body;
    if (!sessionId || !email) { res.status(400).json({ error: "sessionId and email required" }); return; }

    const alreadyApplied = await storage.hasCreditTransaction(sessionId);
    if (alreadyApplied) {
      const existing = (await db.select({ email: creditTransactionsTable.email }).from(creditTransactionsTable).where(eq(creditTransactionsTable.id, sessionId)))[0];
      if (!existing || existing.email.toLowerCase() !== String(email).toLowerCase()) { res.status(403).json({ error: "Session does not belong to this account" }); return; }
      const balance = await storage.getCredits(email);
      res.json({ success: true, alreadyApplied: true, balance }); return;
    }

    const stripe = await getUncachableStripeClient();
    const session = await stripe.checkout.sessions.retrieve(sessionId);

    if (session.payment_status !== "paid" || session.mode !== "payment" || session.currency !== "gbp" || !session.amount_total || session.amount_total <= 0) {
      res.status(400).json({ error: "Valid paid GBP credit checkout required" }); return;
    }
    if (session.metadata?.basePrice && Math.round(Number(session.metadata.basePrice) * 100) !== session.amount_total) {
      res.status(400).json({ error: "Credit checkout amount mismatch" }); return;
    }

    if (session.client_reference_id !== email) {
      res.status(403).json({ error: "Email mismatch" }); return;
    }

    const totalCredits = parseFloat(session.metadata?.totalCredits ?? "0");
    if (totalCredits <= 0) {
      res.status(400).json({ error: "Invalid credit amount in session" }); return;
    }

    await storage.upsertUser(email);
    // Claim the Stripe session and credit the account in ONE database transaction.
    // A duplicate callback cannot increment the balance a second time.
    const applied = await db.transaction(async tx => {
      const [claim] = await tx.insert(creditTransactionsTable)
        .values({ id: sessionId, email, creditsAdded: totalCredits.toString() })
        .onConflictDoNothing().returning({ id: creditTransactionsTable.id });
      if (!claim) {
        const [existing] = await tx.select({ email: creditTransactionsTable.email })
          .from(creditTransactionsTable).where(eq(creditTransactionsTable.id, sessionId));
        if (!existing || existing.email.toLowerCase() !== email.toLowerCase()) throw new Error("Session already belongs to another account");
        const [account] = await tx.select({ credits: usersTable.credits }).from(usersTable).where(eq(usersTable.email, email));
        return { balance: Number(account?.credits ?? 0), newlyApplied: false };
      }
      const [account] = await tx.update(usersTable)
        .set({ credits: sql`${usersTable.credits} + ${totalCredits}` })
        .where(eq(usersTable.email, email)).returning({ credits: usersTable.credits });
      if (!account) throw new Error("Credit recipient account missing");
      return { balance: Number(account.credits), newlyApplied: true };
    });
    const balance = applied.balance;
    if (!applied.newlyApplied) { res.json({ success: true, alreadyApplied: true, balance }); return; }
    try {
      await recordCreditEconomy({ email, kind: "purchased", credits: totalCredits, cashAmount: (session.amount_total ?? 0) / 100, currency: session.currency?.toUpperCase() ?? "GBP", reason: session.metadata?.packageName || "Credit purchase", referenceType: "stripe_checkout", referenceId: session.id, metadata: { bonusCredits: Number(session.metadata?.bonusCredits || 0), paymentStatus: session.payment_status } });
    } catch (ledgerError) {
      logger.error({ ledgerError, sessionId }, "Credit granted but auxiliary economy log failed");
    }

    void sendCreditsConfirmation({ email, creditsAdded: totalCredits, newBalance: balance });
    void sendSystemMessage(email, {
      category: "Credits",
      subject: "Credits added to your account",
      body:
        `We've added ${Math.round(totalCredits * 100)} credits (\u00A3${totalCredits.toFixed(2)}) to your account.\n\n` +
        `Your new balance is ${Math.round(Number(balance) * 100)} credits.`,
    });

    res.json({ success: true, creditsAdded: totalCredits, balance });
  } catch (err) {
    logger.error({ err }, "Failed to apply credits");
    res.status(500).json({ error: "Failed to apply credits", message: String(err) });
  }
});

export default router;

