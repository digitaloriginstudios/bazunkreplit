import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const dashboard=readFileSync("artifacts/sellbuydeal/src/pages/DashboardPage.tsx","utf8");
const app=readFileSync("artifacts/sellbuydeal/src/App.tsx","utf8");
test("Cashback renders internally and Importers opens a page route",()=>{
 assert.match(dashboard,/const DASHBOARD_PAGE_ROUTES:[^=]*= \{/);
 for(const [section,path] of [["open-importers","importers"]]){
   const route=section.includes("-")?'"'+section+'"':section;
   assert.ok(dashboard.includes(route+': "/'+path+'"'),"Missing route for "+section);
 }
 assert.match(dashboard,/activeSection === "cashback" &&/);
 assert.match(dashboard,/const destination=DASHBOARD_PAGE_ROUTES\[id\]/);
 assert.match(dashboard,/setLocation\(destination\)/);
 assert.match(app,/<Route path="\/cashback">/);
 assert.match(app,/<Route path="\/admin\/cashback">/);
});
test("Mobile and desktop dashboard menus use the same route-aware navigation",()=>{
 assert.match(dashboard,/aria-label="Dashboard navigation"/);
 assert.match(dashboard,/onClick=\{\(\)=>setActiveSection\(item\.id\)\}/);
});
test("Bookmarked external dashboard sections redirect to actual page",()=>{
 assert.match(dashboard,/allIds\.includes\(s\) && !DASHBOARD_PAGE_ROUTES\[s\]/);
 assert.match(dashboard,/const section=new URLSearchParams\(window\.location\.search\)\.get\("section"\)/);
 assert.match(dashboard,/if\(destination\) setLocation\(destination\)/);
});
test("Cashback toggle hides its dashboard menu item",()=>{
 assert.match(dashboard,/"cashback":"cashback"/);
});
