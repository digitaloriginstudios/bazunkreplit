import { test } from "node:test";
import assert from "node:assert/strict";
import { validatedKey } from "./stripeEnvironment";
test("accepts standard and restricted keys",()=> {
 for(const key of ["sk_live_example","rk_live_example","sk_test_example","rk_test_example"]) assert.equal(validatedKey({STRIPE_SECRET_KEY:key}),key);
});
test("rejects missing or malformed credentials",()=> {
 for(const key of ["","pk_live_example","invalid"]) assert.throws(()=>validatedKey({STRIPE_SECRET_KEY:key}));
});
test("rejects mismatched modes",()=> {
 assert.throws(()=>validatedKey({STRIPE_SECRET_KEY:"sk_live_example",STRIPE_MODE:"test"}));
 assert.throws(()=>validatedKey({STRIPE_SECRET_KEY:"rk_test_example",STRIPE_PUBLISHABLE_KEY:"pk_live_example"}));
});
test("blocks live credentials outside production",()=> {
 for(const name of ["staging","preview","sandbox"]) assert.throws(()=>validatedKey({STRIPE_SECRET_KEY:"rk_live_example",RENDER_SERVICE_NAME:name}));
});
test("honours disable switch",()=> {
 assert.throws(()=>validatedKey({STRIPE_SECRET_KEY:"sk_live_example",STRIPE_ENABLED:"false"}));
});
