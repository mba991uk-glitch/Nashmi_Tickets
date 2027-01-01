import {describe,it,expect,vi,beforeAll,afterAll} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {readFileSync,readdirSync} from "node:fs";
import {randomUUID} from "node:crypto";
const mock=vi.hoisted(()=>({db:null as any}));
vi.mock("@/database/db",()=>({db:()=>mock.db}));
import * as schema from "../src/database/schema";
import {pruneExpiredRecords} from "../src/server/maintenance";

const migrations=readdirSync("migrations").filter(f=>f.endsWith(".sql")).sort();
const cleanupTables=["rate_limits","otp_challenges","customer_signup_challenges","customer_auth_sessions","provider_webhook_events"];
const keyColumn:Record<string,string>={rate_limits:"key",otp_challenges:"email_hash",customer_signup_challenges:"email_hash",customer_auth_sessions:"token_hash",provider_webhook_events:"id"};
let client:PGlite,beforeCleanupDelete=new Set<string>();
const deleteGrants=async()=>{
 const r=await client.query("SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND has_table_privilege('nashmi_runtime',c.oid,'DELETE')");
 return new Set<string>(r.rows.map((x:any)=>String(x.relname)));
};
const keys=async(table:string)=>(await client.query("SELECT "+keyColumn[table]+" AS k FROM "+table+" ORDER BY 1")).rows.map((r:any)=>String(r.k));

beforeAll(async()=>{
 client=new PGlite();await client.exec("CREATE ROLE nashmi_runtime");
 // Apply everything before the maintenance migration, snapshot delete rights, then apply it.
 for(const file of migrations.filter(f=>f<"0013"))await client.exec(readFileSync("migrations/"+file,"utf8"));
 beforeCleanupDelete=await deleteGrants();
 await client.exec(readFileSync("migrations/"+migrations.find(f=>f.startsWith("0013"))!,"utf8"));
 mock.db=drizzle(client,{schema});
},60000);
afterAll(()=>client.close());

describe("maintenance migration and cleanup",()=>{
 it("grants DELETE on exactly the cleanup tables and nothing else",async()=>{
  const after=await deleteGrants();
  // 0013 adds exactly the rights the cleanup job needs and 0006 had not already granted.
  expect([...after].filter(t=>!beforeCleanupDelete.has(t)).sort()).toEqual(["otp_challenges","provider_webhook_events","rate_limits"]);
  // After applying every migration the job can prune each of its tables and nothing else.
  for(const table of cleanupTables)expect(after.has(table)).toBe(true);
  // Append-only and financial history must stay undeletable for the runtime role.
  for(const kept of ["admin_audit","bookings","booking_events","email_events","customer_auth_events"])expect(after.has(kept)).toBe(false);
 });

 it("prunes every expired table named in the review and keeps live rows",async()=>{
  const old="2020-01-01T00:00:00Z",recent=new Date(Date.now()+3600000).toISOString();
  await client.query("INSERT INTO rate_limits(key,count,expires_at) VALUES ('expired',1,$1),('live',1,$2)",[old,recent]);
  await client.query("INSERT INTO otp_challenges(email_hash,code_hash,expires_at) VALUES ('expired','x',$1),('live','x',$2)",[old,recent]);
  await client.query("INSERT INTO customer_signup_challenges(email_hash,code_hash,expires_at) VALUES ('expired','x',$1),('live','x',$2)",[old,recent]);
  await client.query("INSERT INTO customer_auth_sessions(token_hash,email_hash,owner_hash,expires_at) VALUES ('expired','a','o',$1),('live','a','o',$2)",[old,recent]);
  await client.query("INSERT INTO provider_webhook_events(id,created_at) VALUES ('expired-event','2020-01-01T00:00:00Z'),('recent-event',now())");

  await pruneExpiredRecords();

  for(const table of cleanupTables){
   const seen=await keys(table);
   expect(seen).not.toContain("expired");
   expect(seen).toContain(table==="provider_webhook_events"?"recent-event":"live");
  }
 },60000);

 it("keeps webhook replay records inside their window and never touches retained history",async()=>{
  expect(await keys("provider_webhook_events")).toEqual(["recent-event"]);
  // Booking events feed financial history and auth events are an audit trail: both stay.
  const booking=randomUUID();
  await client.query("INSERT INTO bookings(id,owner,email_hash,offer_key,kind,status,price,currency,markup,summary) VALUES ($1,'o','e',$2,'flights','CONFIRMED',10,'USD',0,'{}'::jsonb)",[booking,randomUUID()]);
  await client.query("INSERT INTO booking_events(id,booking_id,status,payment_status,created_at) VALUES ($1,$2,'CONFIRMED','CONFIRMED','2020-01-01T00:00:00Z')",[randomUUID(),booking]);
  await client.query("INSERT INTO customer_auth_events(id,event,created_at) VALUES ($1,'login','2020-01-01T00:00:00Z')",[randomUUID()]);
  await pruneExpiredRecords();
  const count=async(table:string)=>Number(((await client.query<{n:number}>("SELECT count(*)::int AS n FROM "+table)).rows[0] as {n:number}).n);
  expect(await count("booking_events")).toBe(1);
  expect(await count("customer_auth_events")).toBe(1);
 },60000);
 it("limits each challenge table to 5,000 deletes per pass",async()=>{
  for(const table of ["otp_challenges","customer_signup_challenges"]){
   await client.exec("INSERT INTO "+table+"(email_hash,code_hash,expires_at) SELECT 'batch-'||g,'x',now()-interval '2 days' FROM generate_series(1,5001) g");
  }
  await pruneExpiredRecords();
  for(const table of ["otp_challenges","customer_signup_challenges"]){
   expect((await keys(table)).filter(key=>key.startsWith("batch-")).length).toBe(1);
   expect(await keys(table)).toContain("live");
  }
  await pruneExpiredRecords();
  for(const table of ["otp_challenges","customer_signup_challenges"])expect((await keys(table)).filter(key=>key.startsWith("batch-")).length).toBe(0);
 },60000);

});
