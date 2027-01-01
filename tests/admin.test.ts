import {describe,it,expect,beforeAll,afterAll} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {settingsSchema,defaultDestinations} from "../src/server/admin/settings-schema";
import {can} from "../src/server/admin/roles";
import {workbook} from "../src/components/admin/xlsx";
const good={markup:7,flights:true,hotels:true,adventures:false,currencies:["JOD","USD"],defaultCurrency:"JOD",defaultLanguage:"ar",company:"Nashmi Tickets",supportEmail:"",phone:"",address:"",pages:{},destinations:defaultDestinations};
describe("administration validation",()=>{
 it("accepts central settings",()=>expect(settingsSchema.safeParse(good).success).toBe(true));
 it("rejects out-of-range markup, unauthorized adventures and unavailable default currency",()=>{expect(settingsSchema.safeParse({...good,markup:51}).success).toBe(false);expect(settingsSchema.safeParse({...good,adventures:true}).success).toBe(false);expect(settingsSchema.safeParse({...good,defaultCurrency:"EUR"}).success).toBe(false)});
 it("rejects duplicate currency codes and content with only one language",()=>{expect(settingsSchema.safeParse({...good,currencies:["JOD","JOD"]}).success).toBe(false);expect(settingsSchema.safeParse({...good,pages:{about:{ar:"نص",en:""}}}).success).toBe(false)});
 it("role separation prevents content staff and viewers from financial or booking mutations",()=>{expect(can("content","content")).toBe(true);expect(can("content","bookings")).toBe(false);expect(can("viewer","operations")).toBe(false);expect(can("finance","operations")).toBe(false);expect(can("operations","staff")).toBe(false);expect(can("owner","staff")).toBe(true)});
 it("exports a ZIP-based xlsx with literal cells",async()=>{const blob=workbook([["=1+1","Nashmi"]]);const bytes=new Uint8Array(await blob.arrayBuffer());expect([...bytes.slice(0,4)]).toEqual([80,75,3,4]);expect(new TextDecoder().decode(bytes)).toContain('t="inlineStr"');expect(new TextDecoder().decode(bytes)).not.toContain("<f>")});
});
let pg:PGlite;
beforeAll(async()=>{pg=new PGlite();await pg.exec(readFileSync("migrations/0001_init.sql","utf8"));await pg.exec(readFileSync("migrations/0002_admin.sql","utf8"))},30000);
afterAll(()=>pg.close());
describe("admin persistence",()=>{
 it("settings and audit update atomically and reject stale versions",async()=>{
 const change=async(value:unknown,version:number)=>pg.query(`WITH saved AS (INSERT INTO site_settings(id,value,version) SELECT 'site',$1::jsonb,1 WHERE $2::int=0 ON CONFLICT(id) DO NOTHING RETURNING version),updated AS (UPDATE site_settings SET value=$1::jsonb,version=version+1,updated_at=now() WHERE id='site' AND version=$2::int AND $2::int>0 RETURNING version),combined AS(SELECT version FROM saved UNION ALL SELECT version FROM updated) INSERT INTO admin_audit(id,actor,action,target,detail) SELECT $3::uuid,'owner','settings.updated','site','{}'::jsonb FROM combined RETURNING id`,[JSON.stringify(value),version,randomUUID()]);
 expect((await change(good,0)).rows).toHaveLength(1);expect((await change({...good,markup:10},1)).rows).toHaveLength(1);expect((await change({...good,markup:12},1)).rows).toHaveLength(0);
 expect((await pg.query("SELECT version,value->>'markup' AS markup FROM site_settings")).rows).toEqual([{version:2,markup:"10"}]);expect((await pg.query("SELECT count(*)::int AS n FROM admin_audit")).rows).toEqual([{n:2}]);
 });
 it("rejects unauthorized staff roles and duplicate usernames",async()=>{const insert="INSERT INTO admin_staff(id,username,display_name,role,access_hash,encrypted_totp) VALUES($1,'alice','Alice',$2,'hash','encrypted')";await pg.query(insert,[randomUUID(),"viewer"]);await expect(pg.query(insert,[randomUUID(),"viewer"])).rejects.toThrow();await expect(pg.query("UPDATE admin_staff SET role='owner'")).rejects.toThrow()});
});
