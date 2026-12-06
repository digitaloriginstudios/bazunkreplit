import {validatedKey} from "./stripeEnvironment.js";
export async function diagnoseStripe(env:NodeJS.ProcessEnv=process.env, request=fetch) {
 const mode=env.STRIPE_MODE;
 const expected=env.STRIPE_ACCOUNT_ID;
 if(!expected || !/^acct_[A-Za-z0-9]+$/.test(expected) || (mode!=="live"&&mode!=="test")) return {ok:false,reason:"configuration"};
 try {
 const key=validatedKey(env);
 const response=await request("https://api.stripe.com/v1/account",{headers:{Authorization:"Bearer "+key},signal:AbortSignal.timeout(10000)});
 if(!response.ok)return {ok:false,reason:"authentication_or_permission"};
 const account=await response.json() as {id?:string;charges_enabled?:boolean;payouts_enabled?:boolean};
 if(account.id!==expected)return {ok:false,reason:"account_mismatch"};
 return {ok:account.charges_enabled===true,mode,chargesEnabled:account.charges_enabled===true,payoutsEnabled:account.payouts_enabled===true};
 }catch{return {ok:false,reason:"configuration_or_connection"};}
}
