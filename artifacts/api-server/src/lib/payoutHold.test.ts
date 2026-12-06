import {test} from "node:test";
import assert from "node:assert/strict";
import {assertPayoutHoldElapsed,PAYOUT_HOLD_MS} from "./payoutHold.js";
test("requires seven full days",()=>{
 const delivery=new Date("2026-12-01T12:00:00Z");
 assert.throws(()=>assertPayoutHoldElapsed(delivery,delivery.getTime()+PAYOUT_HOLD_MS-1));
 assert.doesNotThrow(()=>assertPayoutHoldElapsed(delivery,delivery.getTime()+PAYOUT_HOLD_MS));
});
test("fails closed for missing invalid or future delivery",()=>{
 for(const value of [null,undefined,"invalid",new Date(2000)])assert.throws(()=>assertPayoutHoldElapsed(value,1000));
});
