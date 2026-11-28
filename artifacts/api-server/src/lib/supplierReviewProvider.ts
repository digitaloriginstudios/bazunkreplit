export async function fetchSupplierReviews(productId:string,limit:number){
 const key=process.env.REVIEWS_API_KEY?.trim();
 if(!key)return null;
 if(!/^[0-9]{10,20}$/.test(productId))throw Error("Invalid supplier product ID");
 const reviews=[];const seen=new Set<string>();
 for(let page=1;page<=Math.ceil(limit/20);page++){
 const url=new URL("https://api.aliexpress-reviews.com/v1/reviews/"+productId);
 url.search=new URLSearchParams({page:String(page),pageSize:"20",filter:"all"}).toString();
 const response=await fetch(url,{headers:{"x-api-key":key},signal:AbortSignal.timeout(15000),redirect:"error"});
 if(!response.ok)throw Error("Review provider HTTP "+response.status);
 const body=await response.json() as any;
 if(String(body.productId)!==productId||!Array.isArray(body.data))throw Error("Unexpected review response");
 for(const item of body.data){
 const id=typeof item.id==="string"?item.id:"",rating=Number(item.rating);
 if(!id||id.length>128||seen.has(id)||!Number.isInteger(rating)||rating<1||rating>5)continue;
 const original=String(item.originalContent??item.content??"").slice(0,6000);
 const date=typeof item.date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(item.date)&&Number.isFinite(Date.parse(item.date))?item.date:null;
 seen.add(id);
 reviews.push({id,rating,original,date,variation:String(item.sku??"").slice(0,200),images:Array.isArray(item.images)?item.images.filter((x:unknown):x is string=>typeof x==="string"&&/^https:\/\/([a-zA-Z0-9-]+[.])*(alicdn[.]com|aliexpress-media[.]com)\//.test(x)).slice(0,20):[]});
 if(reviews.length>=limit)break;
 }
 if(reviews.length>=limit||body.data.length===0||page>=Number(body.totalPages))break;
 }
 return reviews;
}
