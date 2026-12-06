import { recordWebhookDelivery } from "./lib/webhookMonitoring.js";
import { reconcileRefundedPaymentIntent } from "./lib/refundReconciliation.js";
import { fulfillSpecialCheckout } from "./lib/specialCheckout.js";
import type Stripe from "stripe";
import { getUncachableStripeClient } from "./stripeClient.js";
import { validatedKey } from "./stripeEnvironment.js";
import { fulfillCartSession } from "./lib/fulfillment.js";
import { fulfillPostage } from "./routes/postage.js";

export class InvalidStripeWebhook extends Error {}

export class WebhookHandlers {
  static async processWebhook(payload: Buffer, signature: string): Promise<void> {
    if (!Buffer.isBuffer(payload)) {
      throw new InvalidStripeWebhook("Invalid raw request body");
    }
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      throw new Error("STRIPE_WEBHOOK_SECRET is not set");
    }
    const stripe = await getUncachableStripeClient();
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(payload, signature, webhookSecret);
    } catch {
      throw new InvalidStripeWebhook("Invalid signature or event");
    }
    if (event.livemode !== /^(sk|rk)_live_/.test(validatedKey(process.env))) {
      throw new InvalidStripeWebhook("Invalid event mode");
    }
    const object = event.data.object as {metadata?:Record<string,string>};
    if (object.metadata?.platform && object.metadata.platform !== "bazunk") return;
    try {
    if (event.type === "charge.refunded") {
      const charge=event.data.object as Stripe.Charge;
      if (typeof charge.payment_intent === "string") await reconcileRefundedPaymentIntent(charge.payment_intent);
    }
    if (
      event.type === "checkout.session.completed" ||
      event.type === "checkout.session.async_payment_succeeded"
    ) {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status !== "paid") return;
      if (session.metadata?.type === "cart") await fulfillCartSession(session.id);
      if (session.metadata?.type === "special_sale") await fulfillSpecialCheckout(session.id);
      if (session.metadata?.type === "shippo_postage") await fulfillPostage(session.id);
    }
      await recordWebhookDelivery("stripe",event.id,event.type,"processed");
    } catch(e) {
      await recordWebhookDelivery("stripe",event.id,event.type,"failed","Payment event processing failed");
      throw e;
    }
  }
}
