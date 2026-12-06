import {test} from "node:test";
import assert from "node:assert/strict";
import {diagnoseStripe} from "./stripeDiagnostics";
const env={STRIPE_MODE:"test",STRIPE_SECRET_KEY:"rk_test_example",STRIPE_ACCOUNT_ID:"acct_example"};
test("diagnostic verifies configured account",async()=>{
 const mock:typeof fetch=async()=>new Response(JSON.stringify({id:"acct_example",charges_enabled:true,payouts_enabled:false}));
 assert.equal((await diagnoseStripe(env,mock)).ok,true);
});
test("diagnostic rejects foreign account",async()=>{
 const mock:typeof fetch=async()=>new Response(JSON.stringify({id:"acct_other",charges_enabled:true}));
 assert.equal((await diagnoseStripe(env,mock)).ok,false);
});
