import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../artifacts/"+p,import.meta.url),"utf8");
const gate=read("api-server/src/middlewares/featureGate.ts");
test("new credit purchases are gated but paid settlement is not",()=>{
 assert.match(gate,/stripe\\\/checkout\|promotions/);
 assert.doesNotMatch(gate,/stripe\\\/apply-credits/);
});
test("social subfeature gates are registered",()=>{
 for(const key of ["social_follows","social_reports","social_likes","social_saves","social_sharing","social_wishlists","social_collection_follows","social_creator_rewards","social_challenges","social_placements"]) assert.ok(gate.includes('"'+key+'"'),key);
});
test("shipping and discount switches are independent in shared quote",()=>{
 const q=read("api-server/src/lib/checkoutQuote.ts");
 assert.ok(q.includes("!enabled && !discountsEnabled"));
 assert.ok(q.includes("policy && discountsEnabled"));
 assert.ok(q.includes("enabled && policy ? Number(policy.combined_shipping_minor)"));
});
test("buyer protection applies to standard and special checkout",()=>{
 for(const p of ["checkoutQuote","specialCheckout"]) assert.ok(read("api-server/src/lib/"+p+".ts").includes('featureEnabled("buyer_protection")'));
});
test("video playback and listing display respect switch",()=>{
 assert.ok(read("api-server/src/routes/products.ts").includes('isVideo && !await featureEnabled("product_video")'));
 assert.ok(read("sellbuydeal/src/pages/ListingPage.tsx").includes("productVideoEnabled && richProduct.listingVideo"));
});
test("shared notifications and reputation respect switches",()=>{
 assert.ok(read("api-server/src/routes/notifications.ts").includes('"social_notifications"'));
 assert.ok(read("api-server/src/routes/reviews.ts").includes('featureEnabled("reputation_insights")'));
});

test("unsupported offer pricing cannot silently become a list-price checkout",()=>{
 const q=read("api-server/src/lib/checkoutQuote.ts");
 assert.match(q,/raw\?\.offerId != null \|\| raw\?\.acceptedOfferId != null \|\| raw\?\.offerPrice != null/);
 assert.ok(q.includes("No payment has been initiated."));
 for(const route of ["stripe","mobileCheckout"]) assert.ok(read("api-server/src/routes/"+route+".ts").includes("await quoteCart("));
});
