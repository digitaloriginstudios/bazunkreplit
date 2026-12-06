import Stripe from "stripe";
import { validatedKey } from "./stripeEnvironment";

export async function getUncachableStripeClient(): Promise<Stripe> {
  const key = validatedKey(process.env);
  return new Stripe(key, {
    apiVersion: "2025-08-27.basil" as any,
  });
}

export async function getStripePublishableKey(): Promise<string> {
  validatedKey(process.env);
  return process.env.STRIPE_PUBLISHABLE_KEY ?? "";
}

export async function getStripeSecretKey(): Promise<string> {
  return validatedKey(process.env);
}
