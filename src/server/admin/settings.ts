import {randomUUID} from "node:crypto";
import {eq,sql} from "drizzle-orm";
import {db} from "@/database/db";
import {siteSettings} from "@/database/schema";
import {config} from "@/config/env";
import {currencies} from "../pricing/money";
import {AppError} from "../errors";
import {settingsSchema,defaultDestinations,type SiteSettings} from "./settings-schema";
export function defaultSettings():SiteSettings{const c=config();return {markup:c.MARKUP_PERCENT,flights:c.FLIGHTS_ENABLED==="true",hotels:c.HOTELS_ENABLED==="true",adventures:false,currencies:[...currencies],defaultCurrency:"JOD",defaultLanguage:"ar",company:"Nashmi Tickets",supportEmail:"",phone:"",address:"",pages:{},destinations:defaultDestinations}}
export async function getSettings(){const [r]=await db().select().from(siteSettings).where(eq(siteSettings.id,"site"));const value=r?settingsSchema.parse(r.value):defaultSettings();const c=config();return {value:{...value,flights:value.flights&&c.FLIGHTS_ENABLED==="true",hotels:value.hotels&&c.HOTELS_ENABLED==="true"} as SiteSettings,version:r?.version??0,updatedAt:r?.updatedAt??null}}
export async function publicSettings(){const {value:v}=await getSettings();return {flights:v.flights,hotels:v.hotels,adventures:false,currencies:v.currencies,defaultCurrency:v.defaultCurrency,defaultLanguage:v.defaultLanguage,company:v.company,supportEmail:v.supportEmail,phone:v.phone,address:v.address,pages:v.pages,destinations:v.destinations}}
export async function saveSettings(actor:string,version:number,value:SiteSettings,allowedKeys:(keyof SiteSettings)[]){
 const old=await getSettings();if(old.version!==version)throw new AppError("VERSION_CONFLICT",409);
 const next=settingsSchema.parse({...old.value,...Object.fromEntries(allowedKeys.map(k=>[k,value[k]]))});
 const c=config();if(next.flights&&c.FLIGHTS_ENABLED!=="true"||next.hotels&&c.HOTELS_ENABLED!=="true")throw new AppError("SERVICE_UNAVAILABLE",409);
 const changed=allowedKeys.filter(k=>JSON.stringify(next[k])!==JSON.stringify(old.value[k]));
 if(!changed.length)return old;
 const id=randomUUID(),json=JSON.stringify(next),detail=JSON.stringify({fields:changed});
 // A single SQL statement commits the settings and corresponding audit event atomically.
 const r=await db().execute(sql`WITH saved AS (
  INSERT INTO site_settings(id,value,version) SELECT 'site',${json}::jsonb,1 WHERE ${version}=0
  ON CONFLICT(id) DO NOTHING RETURNING version
 ), updated AS (
  UPDATE site_settings SET value=${json}::jsonb,version=version+1,updated_at=now() WHERE id='site' AND version=${version} AND ${version}>0 RETURNING version
 ), combined AS (SELECT version FROM saved UNION ALL SELECT version FROM updated)
 INSERT INTO admin_audit(id,actor,action,target,detail) SELECT ${id}::uuid,${actor},'settings.updated','site',${detail}::jsonb FROM combined RETURNING id`);
 if(!r.rows.length)throw new AppError("VERSION_CONFLICT",409);return getSettings();
}
