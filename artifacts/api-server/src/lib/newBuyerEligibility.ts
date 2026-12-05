export type BuyerEvidence={
 authenticated:boolean; accountId:string; identityVerified:boolean;
 verifiedCompletedPurchases:number|null; accountAgeDays:number;
 identityAlreadyRedeemed:boolean|null; accountAlreadyRedeemed:boolean;
};
export function buyerEligibility(e:BuyerEvidence){
 if(!e.authenticated||!e.accountId.trim())return {eligible:false,reason:"authentication_required"};
 if(!e.identityVerified||e.identityAlreadyRedeemed===null)return {eligible:false,reason:"identity_unverified"};
 if(e.identityAlreadyRedeemed||e.accountAlreadyRedeemed)return {eligible:false,reason:"already_redeemed"};
 if(e.verifiedCompletedPurchases!==1)return {eligible:false,reason:"second_purchase_required"};
 if(!Number.isFinite(e.accountAgeDays)||e.accountAgeDays<0||e.accountAgeDays>30)return {eligible:false,reason:"outside_offer_window"};
 return {eligible:true,reason:"eligible"};
}
