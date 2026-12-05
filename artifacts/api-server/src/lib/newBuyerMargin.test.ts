import {test} from "node:test";
import assert from "node:assert/strict";
import {calculateFees} from "./marketplaceFees.js";
import {newBuyerMargin} from "./newBuyerMargin.js";
function units(priceMinor:number,sellerType="business"){
 return calculateFees([{id:1,quantity:1,priceMinor,sellerType,businessRate:5,title:"Test",image:null,sellerEmail:"seller@example.test",category:"test"}]).units;
}
test("caps discount at five pounds and preserves payout",()=>{
 const u=units(20000);const result=newBuyerMargin({units:u,costUpperBoundMinor:200,eligible:true});
 assert.equal(result.discountMinor,500);assert.equal(result.sellerPayoutMinor,19000);assert.equal(result.retainedMarginMinor,300);
});
test("retains minimum margin",()=>{
 const result=newBuyerMargin({units:units(10000),costUpperBoundMinor:150,eligible:true});
 assert.equal(result.discountMinor,300);assert.equal(result.retainedMarginMinor,50);
});
test("blocks unknown costs, private sellers, ineligible buyers and small orders",()=>{
 for(const input of [
 {units:units(10000),costUpperBoundMinor:null,eligible:true},
 {units:units(10000,"private"),costUpperBoundMinor:0,eligible:true},
 {units:units(10000),costUpperBoundMinor:0,eligible:false},
 {units:units(2999),costUpperBoundMinor:0,eligible:true},
 {units:units(10000),costUpperBoundMinor:600,eligible:true}
 ])assert.equal(newBuyerMargin(input).discountMinor,0);
});
test("rejects inconsistent seller payout",()=>{
 const u=units(10000);u[0]!.sellerNetMinor++;
 assert.equal(newBuyerMargin({units:u,costUpperBoundMinor:0,eligible:true}).discountMinor,0);
});

import {buyerEligibility} from "./newBuyerEligibility.js";
test("requires verified identity, exactly one completed purchase and unused identity",()=>{
 const valid={authenticated:true,accountId:"buyer",identityVerified:true,verifiedCompletedPurchases:1,accountAgeDays:10,identityAlreadyRedeemed:false,accountAlreadyRedeemed:false};
 assert.equal(buyerEligibility(valid).eligible,true);
 for(const override of [{authenticated:false},{identityVerified:false},{identityAlreadyRedeemed:null},{identityAlreadyRedeemed:true},{accountAlreadyRedeemed:true},{verifiedCompletedPurchases:null},{verifiedCompletedPurchases:0},{verifiedCompletedPurchases:2},{accountAgeDays:31}])
 assert.equal(buyerEligibility({...valid,...override}).eligible,false);
});
