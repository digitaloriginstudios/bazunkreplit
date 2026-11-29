import { Router, type Request, type Response } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { FEATURE_DEFINITIONS, SOCIAL_FEATURES, resolveFeatureValue } from "../lib/featureFlags.js";
const router=Router();
const ENV=process.env.RENDER_SERVICE_ID==="srv-db732i2d0e5s73asr0kg" ? "staging":
 ["srv-davd6f3bc2fs73ce9ohg","srv-dbtl3vtbedkc7386nep0"].includes(process.env.RENDER_SERVICE_ID ?? "") ? "production" :
 process.env.RENDER_SERVICE_ID==="srv-dal8qm6k1f9s73e37f2g" ? "legacy" :
 process.env.BAZUNK_DEPLOYMENT_ENV==="staging" ? "staging":
 process.env.BAZUNK_DEPLOYMENT_ENV==="production" ? "production":"unknown";
async function ensureHistory(){
 await db.execute(sql`CREATE TABLE IF NOT EXISTS feature_toggle_changes(
  id BIGSERIAL PRIMARY KEY,feature_key TEXT NOT NULL,environment TEXT NOT NULL,
  previous_enabled BOOLEAN NOT NULL,new_enabled BOOLEAN NOT NULL,
  reason TEXT NOT NULL,source_change_id BIGINT,actor TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
 await db.execute(sql`CREATE INDEX IF NOT EXISTS feature_toggle_history_idx
 ON feature_toggle_changes(environment,created_at DESC,id DESC)`);
}
function definition(key:string){return FEATURE_DEFINITIONS.find(x=>x[0]===key);}
function context(req: Request & { admin?: { email?: string }; user?: { email?: string } }) {
 return String(req.admin?.email || req.user?.email || "Authenticated Bazunk admin").slice(0,300);
}
router.get("/admin/feature-flags",async (_req,res)=>{
 try{
  const rows=await db.execute(sql`SELECT key,value FROM site_settings WHERE key LIKE 'feature_%'`);
  const values=Object.fromEntries((rows.rows as any[]).map(r=>[String(r.key).replace(/^feature_/,""),String(r.value)]));
  res.setHeader("Cache-Control","private,no-store");
  res.json(FEATURE_DEFINITIONS.map(([key,label,group])=>({key,label,group,enabled:resolveFeatureValue(key,values[key])})));
 }catch(e){res.status(503).json({error:"Feature toggles unavailable"});}
});
router.get("/admin/feature-toggles/meta",async (_req,res)=>{
 try{
  await ensureHistory();
  res.setHeader("Cache-Control","private,no-store");
  res.json({environment:ENV,serviceId:process.env.RENDER_SERVICE_ID||null,
   environmentsIndependent:true,readOnly:ENV==="legacy"||ENV==="unknown",
   warning:ENV==="legacy"?"Legacy service is read-only. Use the active production API for toggles.":
    ENV==="unknown"?"Unrecognised service environment: changes are disabled.":
    "Changes apply only to this service's database. Staging and production must be changed separately."});
 }catch{res.status(503).json({error:"Cannot verify toggle history database"});}
});
router.get("/admin/feature-toggles/history",async(req,res)=>{
 try{
  await ensureHistory();
  const key=String(req.query.key||"").trim();
  if(key && !definition(key)){res.status(400).json({error:"Unknown feature key"});return;}
  const [result,legacy]=await Promise.all([
   db.execute(sql`SELECT id,feature_key,environment,previous_enabled,new_enabled,reason,
    source_change_id,actor,created_at FROM feature_toggle_changes
    WHERE environment=${ENV} AND (${key}='' OR feature_key=${key})
    ORDER BY id DESC LIMIT 100`),
   db.execute(sql`SELECT id,target_id,actor,summary,before_data,after_data,created_at
    FROM admin_audit_log WHERE action='feature_flag.change' AND target_type='feature'
    AND (${key}='' OR target_id=${key}) ORDER BY id DESC LIMIT 100`)
  ]);
  const historic=(legacy.rows as any[]).filter(r=>definition(String(r.target_id)))
    .map(r=>({id:-Number(r.id),feature_key:String(r.target_id),environment:"historical",
     previous_enabled:r.before_data?.enabled===true,new_enabled:r.after_data?.enabled===true,
     reason:String(r.summary||"Previously recorded toggle change"),source_change_id:null,
     actor:String(r.actor||"Admin"),created_at:r.created_at,legacy:true}));
  const changes=[...result.rows,...historic].sort((a:any,b:any)=>
    new Date(b.created_at).getTime()-new Date(a.created_at).getTime()).slice(0,100);
  res.setHeader("Cache-Control","private,no-store");
  res.json({environment:ENV,changes,limit:100,legacyReadOnly:true});
 }catch{res.status(503).json({error:"Feature history is currently unavailable"});}
});
function validateEnvironment(req: Request, res: Response) {
 if(ENV==="legacy"||ENV==="unknown"){res.status(403).json({error:"Feature changes are disabled for an unverified or legacy service"});return false;}
 if(req.body?.environment!==ENV){res.status(409).json({error:`Environment mismatch: connected to ${ENV}. Refresh the page before changing a toggle.`});return false;}
 return true;
}

type ToggleTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function recordChange(tx: ToggleTransaction, req: Request, key: string, before: boolean, enabled: boolean, reason: string, sourceId: number | null) {
 await tx.execute(sql`INSERT INTO site_settings(key,value,updated_at) VALUES(${"feature_"+key},${String(enabled)},NOW())
  ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`);
 const identity=(await tx.execute<{ value: string }>(sql`SELECT value FROM site_settings WHERE key='admin_email' LIMIT 1`)).rows[0];
 const actor=String(identity?.value||process.env.ADMIN_EMAIL||context(req)).slice(0,320);
 const changed=await tx.execute(sql`INSERT INTO feature_toggle_changes
  (feature_key,environment,previous_enabled,new_enabled,reason,source_change_id,actor)
  VALUES(${key},${ENV},${before},${enabled},${reason},${sourceId},${actor})
  RETURNING id,created_at`);
 return changed.rows[0];
}

async function lockToggle(tx: ToggleTransaction, key: string) {
 await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"feature-toggle:"+ENV+":"+key}))`);
}

const socialKeys = SOCIAL_FEATURES.map(([key]) => key).sort();
const socialSettings = sql.join(socialKeys.map((key) => sql`${"feature_"+key}`), sql`, `);

async function getSocialFlags(connection: Pick<typeof db, "execute">) {
 const { rows } = await connection.execute<{key:string;value:string}>(
  sql`SELECT key,value FROM site_settings WHERE key IN (${socialSettings})`,
 );
 const values = new Map(rows.map(({key,value}) => [key,value]));
 return SOCIAL_FEATURES.map(([key,label]) => ({
  key,label,enabled:resolveFeatureValue(key,values.get("feature_"+key)),
 }));
}

router.get("/admin/social-rollout", async (_req,res) => {
 try {
  const flags = await getSocialFlags(db);
  res.setHeader("Cache-Control","private,no-store");
  res.json({environment:ENV,readOnly:ENV==="legacy"||ENV==="unknown",flags});
 } catch {
  res.status(503).json({error:"Social rollout settings are unavailable."});
 }
});

router.patch("/admin/social-rollout", async (req,res) => {
 if (!validateEnvironment(req,res)) return;
 const { key, enabled, expected } = req.body;
 const keys = key === "all" ? socialKeys : socialKeys.filter((flag) => flag === key);
 if (!keys.length || typeof enabled !== "boolean" || !expected || typeof expected !== "object" ||
  !keys.every((flag) => Object.hasOwn(expected,flag) && typeof expected[flag] === "boolean")) {
  res.status(400).json({error:"Choose a Social switch and supply its current state."});
  return;
 }
 try {
  await ensureHistory();
  const result = await db.transaction(async (tx) => {
   for (const flag of keys) await lockToggle(tx,flag);
   const flags = await getSocialFlags(tx);
   const selected = flags.filter((flag) => key === "all" || flag.key === key);
   if (selected.some((flag) => flag.enabled !== expected[flag.key])) {
    return {flags,error:"Social settings changed in another session. Check the updated switches and try again."};
   }
   const reason = key === "all"
    ? `Social Operations: turned all Social features ${enabled ? "on" : "off"}`
    : `Social Operations: turned ${selected[0].label} ${enabled ? "on" : "off"}`;
   for (const flag of selected) {
    if (flag.enabled !== enabled) {
     await recordChange(tx,req,flag.key,flag.enabled,enabled,reason,null);
     flag.enabled = enabled;
    }
   }
   return {flags};
  });
  res.setHeader("Cache-Control","private,no-store");
  res.status(result.error ? 409 : 200).json(result);
 } catch (error) {
  console.error("Social rollout change failed",error);
  res.status(503).json({error:"Could not save Social settings. Try again."});
 }
});

async function change(req:Request,res:Response,isRollback:boolean){
 const key=String(req.params.key||"");
 if(!definition(key)){res.status(404).json({error:"Unknown feature"});return;}
 if(!validateEnvironment(req,res))return;
 const body=req.body||{};
 if(typeof body.expectedEnabled!=="boolean"){res.status(400).json({error:"Expected current state is required to prevent stale updates"});return;}
 const reason=String(body.reason||"").trim();
 if(reason.length<8||reason.length>500){res.status(400).json({error:"Explain the change in 8–500 characters"});return;}
 if(!isRollback && typeof body.enabled!=="boolean"){res.status(400).json({error:"Boolean enabled value required"});return;}
 const sourceId=Number(body.changeId);
 if(isRollback&&(!Number.isSafeInteger(sourceId)||sourceId<=0)){res.status(400).json({error:"Choose a valid historical change"});return;}
 try{
  await ensureHistory();
  const result=await db.transaction(async(tx)=>{
   await lockToggle(tx,key);
   const row=(await tx.execute(sql`SELECT value FROM site_settings WHERE key=${"feature_"+key} LIMIT 1`)).rows[0] as any;
   const before=resolveFeatureValue(key,row?.value);
   if(before!==body.expectedEnabled)return {conflict:true,current:before};
   let enabled=body.enabled as boolean;
   if(isRollback){
    const historical=(await tx.execute(sql`SELECT previous_enabled,new_enabled FROM feature_toggle_changes
      WHERE id=${sourceId} AND feature_key=${key} AND environment=${ENV} LIMIT 1`)).rows[0] as any;
    if(!historical)return {missing:true};
    enabled=historical.previous_enabled;
   }
   if(before===enabled)return {noop:true,current:before};
   const changed=await recordChange(tx,req,key,before,enabled,reason,isRollback?sourceId:null);
   return {ok:true,key,enabled,environment:ENV,change:changed};
  });
  if("conflict" in result){res.status(409).json({error:"Feature changed since this page loaded; refresh",enabled:result.current});return;}
  if("missing" in result){res.status(404).json({error:"Historical change not found"});return;}
  if("noop" in result){res.status(409).json({error:"Toggle is already in the requested state",enabled:result.current});return;}
  res.setHeader("Cache-Control","private,no-store");res.json(result);
 }catch(e){console.error("Feature toggle change failed",e);res.status(503).json({error:"Could not safely save feature change or audit history"});}
}
router.patch("/admin/feature-flags/:key",(req,res)=>{void change(req,res,false);});
router.post("/admin/feature-toggles/:key/rollback",(req,res)=>{void change(req,res,true);});
export default router;
