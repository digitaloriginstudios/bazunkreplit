function requireEnv(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) {
    throw new Error(`${name} is not set. Add it in your host's environment variables.`);
  }
  return value;
}

export function validatedKey(env: NodeJS.ProcessEnv): string {
  if(env.STRIPE_ENABLED === "false") throw new Error("Stripe is disabled");
  const key=requireEnv(env, "STRIPE_SECRET_KEY");
  const match=/^(?:sk|rk)_(test|live)_/.exec(key);
  if(!match) throw new Error("Invalid Stripe server credential format");
  const mode=env.STRIPE_MODE;
  if(mode && mode!==match[1]) throw new Error("Stripe credential mode mismatch");
  if(/staging|preview|sandbox/.test((env.RENDER_SERVICE_NAME??"").toLowerCase()) && match[1]!=="test") throw new Error("Non-production Stripe must use test credentials");
  const publishable=env.STRIPE_PUBLISHABLE_KEY;
  if(publishable && !publishable.startsWith("pk_"+match[1]+"_")) throw new Error("Stripe publishable credential mode mismatch");
  return key;
}

