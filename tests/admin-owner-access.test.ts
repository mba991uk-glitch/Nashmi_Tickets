import {describe,it,expect,vi,beforeAll,afterAll,beforeEach,afterEach} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {readFileSync} from "node:fs";
import {createHash,randomUUID} from "node:crypto";
import * as schema from "../src/database/schema";
import {adminLogin,adminPrincipal,changeOwnerAccess,totp} from "../src/server/security/admin";
import {ownerAccess,matchesOwnerAccess,persistOwnerAccess} from "../src/server/security/admin-owner-access";
import {seal} from "../src/server/security/session";
import {adminRoute} from "../src/server/admin/routes";

const mock=vi.hoisted(()=>({db:null as any,cookies:new Map<string,string>(),bootstrap:""}));
vi.mock("@/database/db",()=>({db:()=>mock.db}));
vi.mock("next/headers",()=>({cookies:async()=>({get:(key:string)=>mock.cookies.has(key)?{value:mock.cookies.get(key)}:undefined,set:(key:string,value:string)=>mock.cookies.set(key,value),delete:(key:string)=>mock.cookies.delete(key)})}));
const secret="JBSWY3DPEHPK3PXPJBSWY3DP";
vi.mock("@/config/env",()=>({config:()=>({APP_URL:"https://nashmitickets.com",SESSION_SECRET:"a".repeat(64),PII_ENCRYPTION_KEY:"b".repeat(64),ADMIN_ACCESS_HASH:mock.bootstrap,ADMIN_TOTP_SECRET:secret,sandbox:true})}));
const original="Original-test-credential-1!",next="Rotated-test-credential-2!",third="Third-test-credential-3!",recovery="Recovery-test-credential-4!";
const sha=(s:string)=>createHash("sha256").update(s).digest("hex");
let pg:PGlite,step:number;
const otp=()=>totp(secret,step),fresh=()=>{step+=4;return otp()};
const wrongOtp=()=>{const valid=[step-1,step,step+1].map(s=>totp(secret,s));return ["000000","111111","222222","333333"].find(x=>!valid.includes(x))!};
const browser="owner-browser";
const rotate=()=>changeOwnerAccess(browser,original,next,next,fresh());
async function request(owner:string,body:object){return adminRoute(new Request("https://admin.nashmitickets.com/api/admin/change-access",{method:"POST",body:JSON.stringify(body)}),"admin/change-access",owner)}
const input=(current=original,newKey=next,code=otp())=>({current,next:newKey,confirmation:newKey,otp:code});
beforeAll(async()=>{pg=new PGlite();await pg.exec("CREATE ROLE nashmi_runtime");for(const m of ["0001_init","0002_admin","0012_admin_owner_access"])await pg.exec(readFileSync("migrations/"+m+".sql","utf8"));mock.db=drizzle(pg,{schema})},30000);
afterAll(()=>pg.close());
beforeEach(async()=>{await pg.exec("DELETE FROM admin_owner_access; DELETE FROM admin_audit; DELETE FROM rate_limits; DELETE FROM admin_staff;");mock.cookies.clear();mock.bootstrap=sha(original);step=Math.floor(Date.now()/30000)+1;vi.spyOn(Date,"now").mockImplementation(()=>step*30000)});
afterEach(()=>vi.restoreAllMocks());

describe("owner credential rotation",()=>{
 it("does not lock out the owner after repeated login attempts, without allowing authenticator replay or changing staff limits",async()=>{
  const login=(access:string,code:string,username="owner")=>adminRoute(new Request("https://admin.nashmitickets.com/api/admin/login",{method:"POST",body:JSON.stringify({access,otp:code,username})}),"admin/login",browser);
  for(let i=0;i<10;i++)await expect(login(original,wrongOtp())).rejects.toThrow("ACCESS_DENIED");
  expect(await (await login(original,otp())).json()).toMatchObject({role:"owner"});
  await expect(login(original,otp())).rejects.toThrow("INVALID_CODE");
  expect(await (await login(original,fresh())).json()).toMatchObject({role:"owner"});
  const staffId=randomUUID();await mock.db.insert(schema.adminStaff).values({id:staffId,username:"staffer",displayName:"Staff",role:"viewer",accessHash:sha(original),encryptedTotp:await seal(secret)});
  for(let i=0;i<5;i++)await expect(login(original,wrongOtp(),"staffer")).rejects.toThrow("ACCESS_DENIED");
  await expect(login(original,fresh(),"staffer")).rejects.toThrow("RATE_LIMIT");
 },20000);

 it("allows four-digit owner keys, preserves leading zeros, and rejects shorter keys without changing staff requirements",async()=>{
  const pin="0372",pin2="5831";
  const login=(access:string,code:string,username="owner")=>adminRoute(new Request("https://admin.nashmitickets.com/api/admin/login",{method:"POST",body:JSON.stringify({access,otp:code,username})}),"admin/login",browser);
  await login(original,otp());
  await expect(request(browser,input(original,"372",fresh()))).rejects.toThrow("INVALID_INPUT");
  await expect(request(browser,input(original,"abcd",otp()))).rejects.toThrow("ADMIN_ACCESS_WEAK");
  expect(await (await request(browser,input(original,pin,otp()))).json()).toEqual({ok:true});
  expect(mock.cookies.has("nt_admin")).toBe(false);
  await expect(login("372",fresh())).rejects.toThrow("INVALID_INPUT");
  await expect(login("0373",otp())).rejects.toThrow("ACCESS_DENIED");
  expect(await (await login(pin,otp())).json()).toMatchObject({role:"owner"});
  expect(await (await request(browser,input(pin,pin2,fresh()))).json()).toEqual({ok:true});
  await expect(login(pin,fresh())).rejects.toThrow("ACCESS_DENIED");
  expect(await (await login(pin2,otp())).json()).toMatchObject({role:"owner"});
  await expect(login(pin2,fresh(),"staffer")).rejects.toThrow("INVALID_INPUT");
  expect((await pg.query("SELECT access_hash FROM admin_owner_access")).rows).toEqual([{access_hash:expect.stringMatching(/^scrypt-v1\$/)}]);
 },20000);

 it("rotates using the current key and fresh MFA, revokes all owner sessions, and stores only a salted digest",async()=>{
  await adminLogin(original,otp(),browser);const first=mock.cookies.get("nt_admin")!;
  await adminLogin(original,fresh(),"second-browser");const second=mock.cookies.get("nt_admin")!;
  mock.cookies.set("nt_admin",first);
  expect(await adminPrincipal(browser)).toMatchObject({id:"owner",role:"owner"});
  const response=await request(browser,input(original,next,fresh()));expect(await response.json()).toEqual({ok:true});
  expect(response.headers.get("Cache-Control")).toBe("no-store"); expect(mock.cookies.has("nt_admin")).toBe(false);
  mock.cookies.set("nt_admin",first);expect(await adminPrincipal(browser)).toBeNull();
  mock.cookies.set("nt_admin",second);expect(await adminPrincipal("second-browser")).toBeNull();
  await expect(adminLogin(original,fresh(),browser)).rejects.toThrow("ACCESS_DENIED");
  await adminLogin(next,otp(),browser);expect(await adminPrincipal(browser)).toMatchObject({role:"owner"});
  const rows=(await pg.query("SELECT * FROM admin_owner_access")).rows as any[];
  expect(rows).toHaveLength(1);expect(rows[0].access_hash).toMatch(/^scrypt-v1\$/);expect(rows[0].access_hash).not.toContain(next);
  const events=(await pg.query("SELECT detail FROM admin_audit WHERE action='auth.access_rotated'")).rows;
  expect(events).toEqual([{detail:{}}]);
 },20000);
 it("rejects unauthenticated callers, staff, bad current key, wrong MFA, replayed MFA and mismatched confirmation",async()=>{
  await expect(request(browser,input())).rejects.toThrow("ACCESS_DENIED");
  const id=randomUUID();await mock.db.insert(schema.adminStaff).values({id,username:"staffer",displayName:"Staff",role:"operations",accessHash:sha(original),encryptedTotp:await seal(secret)});
  await adminLogin(original,otp(),browser,"staffer");const staffCookie=mock.cookies.get("nt_admin")!;
  await expect(request(browser,input())).rejects.toThrow("ACCESS_DENIED");
  await adminLogin(original,fresh(),browser);
  await expect(changeOwnerAccess(browser,original,next,third,otp())).rejects.toThrow("PASSWORD_MISMATCH");
  await expect(changeOwnerAccess(browser,original,next,next,otp())).rejects.toThrow("RATE_LIMIT");
  await expect(changeOwnerAccess(browser,third,next,next,fresh())).rejects.toThrow("ADMIN_ACCESS_VERIFICATION_FAILED");
  await expect(changeOwnerAccess(browser,original,next,next,wrongOtp())).rejects.toThrow("ADMIN_ACCESS_VERIFICATION_FAILED");
  expect((await pg.query("SELECT id FROM admin_owner_access")).rows).toHaveLength(0);
  await rotate();mock.cookies.set("nt_admin",staffCookie);expect(await adminPrincipal(browser)).toMatchObject({id,role:"operations"});
 },20000);
 it("supports rotation again, rejects bootstrap reuse, and allows explicit Cloudflare recovery without touching MFA",async()=>{
  await adminLogin(original,otp(),browser);await rotate();await adminLogin(next,fresh(),browser);const saved=mock.cookies.get("nt_admin")!;
  await expect(changeOwnerAccess(browser,next,original,original,fresh())).rejects.toThrow("ADMIN_ACCESS_REUSED");
  await changeOwnerAccess(browser,next,third,third,fresh());
  await expect(adminLogin(next,fresh(),browser)).rejects.toThrow("ACCESS_DENIED");
  await adminLogin(third,otp(),browser);const rotated=mock.cookies.get("nt_admin")!;
  mock.bootstrap=sha(recovery);expect(await adminPrincipal(browser)).toBeNull();
  await expect(adminLogin(third,fresh(),"recovery-browser")).rejects.toThrow("ACCESS_DENIED");
  await adminLogin(recovery,otp(),"recovery-browser");expect(await adminPrincipal("recovery-browser")).toMatchObject({role:"owner"});
  await changeOwnerAccess("recovery-browser",recovery,next,next,fresh());
  mock.cookies.set("nt_admin",rotated);expect(await adminPrincipal(browser)).toBeNull();
  mock.cookies.set("nt_admin",saved);expect(await adminPrincipal(browser)).toBeNull();
 },30000);
 it("uses atomic compare-and-swap and never records an unsuccessful change",async()=>{
  const state=await ownerAccess();await persistOwnerAccess(state,next);
  await expect(persistOwnerAccess(state,third)).rejects.toThrow("VERSION_CONFLICT");
  const active=await ownerAccess();expect(await matchesOwnerAccess(active,next)).toBe(true);expect(await matchesOwnerAccess(active,third)).toBe(false);
  await persistOwnerAccess(active,third);await expect(persistOwnerAccess(active,next+"x")).rejects.toThrow("VERSION_CONFLICT");
  expect((await pg.query("SELECT id FROM admin_audit WHERE action='auth.access_rotated'")).rows).toHaveLength(2);
  expect((await pg.query("SELECT has_table_privilege('nashmi_runtime','admin_owner_access','DELETE') AS allowed")).rows).toEqual([{allowed:false}]);
 },20000);
 it("fails closed if the owner credential table cannot be read",async()=>{
  await adminLogin(original,otp(),browser);const db=mock.db;
  try{mock.db={...db,select:()=>{throw new Error("database unavailable")}};expect(await adminPrincipal(browser)).toBeNull();await expect(adminLogin(original,fresh(),browser)).rejects.toThrow("database unavailable")}
  finally{mock.db=db}
 });
});
