import Stripe from "stripe";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set. Add it in your host's environment variables.`);
  }
  return value;
}

function validatedKey(): string {
  if(process.env.STRIPE_ENABLED === "false") throw new Error("Stripe is disabled");
  const key=requireEnv("STRIPE_SECRET_KEY");
  const match=/^(?:sk|rk)_(test|live)_/.exec(key);
  if(!match) throw new Error("Invalid Stripe server credential format");
  const mode=process.env.STRIPE_MODE;
  if(mode && mode!==match[1]) throw new Error("Stripe credential mode mismatch");
  if(/staging|preview|sandbox/.test((process.env.RENDER_SERVICE_NAME??"").toLowerCase()) && match[1]!=="test") throw new Error("Non-production Stripe must use test credentials");
  const publishable=process.env.STRIPE_PUBLISHABLE_KEY;
  if(publishable && !publishable.startsWith("pk_"+match[1]+"_")) throw new Error("Stripe publishable credential mode mismatch");
  return key;
}

export async function getUncachableStripeClient(): Promise<Stripe> {
  const key = validatedKey();
  return new Stripe(key, {
    apiVersion: "2025-08-27.basil" as any,
  });
}

export async function getStripePublishableKey(): Promise<string> {
  return process.env.STRIPE_PUBLISHABLE_KEY ?? "";
}

export async function getStripeSecretKey(): Promise<string> {
  return validatedKey();
}
