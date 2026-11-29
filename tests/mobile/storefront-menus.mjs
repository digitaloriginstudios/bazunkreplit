import assert from "node:assert/strict";
import { chromium } from "playwright";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,args:["--no-sandbox"]});
const base = new URL(process.env.BASE_URL || "http://127.0.0.1:4179").origin;
try {
 for(const width of [320,390,1440]){
  const page=await browser.newPage({viewport:{width,height:860},ignoreHTTPSErrors:true});
  if(new URL(base).hostname === "127.0.0.1")await page.route("**/*",route=>{
   const u=new URL(route.request().url());
   if(u.pathname==="/api/settings/public")return route.fulfill({json:Object.fromEntries(["social","quick_sell","auctions","flash_sales","live"].map(x=>["feature_"+x,"true"]))});
   if(u.pathname.startsWith("/api/"))return route.fulfill({json:[]});
   return u.origin === base ? route.continue() : route.abort();
  });
  await page.goto(base+"/browse",{waitUntil:"domcontentloaded",timeout:20000});
  const cookies=page.getByRole("button",{name:/reject optional|reject all/i}).first();
  try{await cookies.click({timeout:2500});}catch{}
  const header=page.locator("nav.bz-mockup-header");
  if(width>=1280){
   await header.getByRole("link",{name:"Social",exact:true}).waitFor();
   const links=await header.locator(".bz-header-primary-nav > a").allTextContents();
   assert.deepEqual(links.map(t=>t.trim()),["Home","Shop","Auctions","Flash Sales","Live","Deals","Eco","Social"]);
   await header.getByRole("link",{name:"Sell on Bazunk",exact:true}).click();
  }else{
   const footer=page.getByTestId("mobile-shop-nav");
   const items=await footer.locator("a,button").allTextContents();
   assert.deepEqual(items.map(t=>t.trim()),["Home","Browse","Sell","More"]);
   await footer.getByRole("button",{name:"More",exact:true}).click();
   const more=page.getByRole("dialog",{name:"More on Bazunk"});
   await more.getByRole("link",{name:/Alerts/}).waitFor();
   await more.getByRole("button",{name:/Cart/}).waitFor();
   await more.getByRole("button",{name:"Close menu"}).click();
   await header.getByRole("button",{name:"Open menu"}).click();
   const drawer=page.getByRole("dialog",{name:"Mobile navigation"});
   const marketplace=drawer.getByRole("region",{name:"Marketplace"});
   await marketplace.getByRole("link",{name:"Social",exact:true}).waitFor();
   assert.deepEqual((await marketplace.getByRole("link").allTextContents()).map(t=>t.trim()),["Home","Shop","Auctions","Flash Sales","Live","Deals","Eco","Social"]);
   const utility=drawer.getByRole("region",{name:"Help & tools"});
   assert.deepEqual((await utility.locator("a,button").allTextContents()).map(t=>t.trim()),["Help","Buyer Protection","Watchlist","More","Sell on Bazunk"]);
   await drawer.getByRole("button",{name:"Categories"}).waitFor();
   await drawer.getByRole("button",{name:"Close menu"}).click();
   await footer.getByRole("link",{name:"Sell",exact:true}).click();
  }
  await page.getByRole("heading",{name:"Sell on Bazunk",exact:true}).waitFor();
  assert.equal(new URL(page.url()).pathname,"/sell");
  assert.equal(new URL(page.url()).search,"");
  assert.equal(await page.getByRole("dialog").count(),0);
  await page.getByTestId("sell-hub-direct").click();
  assert.equal(new URL(page.url()).searchParams.get("create"),"direct");
  console.log("Menu order and explicit Direct Sale selection verified at",width);
  await page.close();
 }
}finally{await browser.close();}
