import {describe,it,expect,vi,beforeAll,afterAll,beforeEach} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {seal,sign,unseal} from "../src/server/security/session";
import {eq} from "drizzle-orm";
import * as schema from "../src/database/schema";
const mock=vi.hoisted(()=>({db:null as any,cookies:new Map<string,string>(),send:vi.fn(),provider:vi.fn()}));
vi.mock("@/database/db",()=>({db:()=>mock.db}));
vi.mock("next/headers",()=>({cookies:async()=>({get:(key:string)=>mock.cookies.has(key)?{value:mock.cookies.get(key)}:undefined,set:(key:string,value:string)=>mock.cookies.set(key,value)})}));
vi.mock("@/config/env",()=>({config:()=>({APP_URL:"https://nashmitickets.com",SESSION_SECRET:"a".repeat(64),PII_ENCRYPTION_KEY:"b".repeat(64),PUBLIC_SITE_ENABLED:"true",sandbox:true,bookingAllowed:true})}));
vi.mock("../src/server/email/send",()=>({sendEmail:mock.send,bookingNotification:vi.fn()}));
vi.mock("../src/server/providers/nuitee/client",()=>({provider:mock.provider}));
import {signupStart,signupConfirm,loginCustomer,customerIdentity,logoutCustomer,resetStart,resetFinish,changePassword,getCustomerProfile,saveCustomerProfile,emailChangeStart,emailChangeVerify,emailChangeConfirm} from "../src/server/security/accounts";
import {requestCode,verifyCode} from "../src/server/security/customer";
import {session,hash,grantActiveBooking,activeBookingAllowed} from "../src/server/security/session";
import {pruneExpiredRecords} from "../src/server/maintenance";
import {ownedBooking,listBookings,refresh,cancelQuote,finalize,paymentSession,publicBooking} from "../src/server/booking/service";
import {GET,POST} from "../src/app/api/[...path]/route";
let client:PGlite;
beforeAll(async()=>{client=new PGlite();await client.exec("CREATE ROLE nashmi_runtime");for(const name of ["0001_init","0002_admin","0003_calendar","0004_cancellations","0005_customer_accounts","0006_customer_runtime_permissions","0007_customer_signup_link","0008_customer_profile","0009_booking_service_requests","0015_support_email","0016_customer_service_workflow","0017_support_unread","0018_customer_hidden_bookings"])await client.exec(readFileSync("migrations/"+name+".sql","utf8"));mock.db=drizzle(client,{schema})},30000);
afterAll(async()=>client.close());
beforeEach(async()=>{mock.cookies.clear();mock.send.mockClear();mock.provider.mockClear();await mock.db.delete(schema.rateLimits)});
const pwd="A safe long test password 1!",newPwd="A different long password 2!";
const addr=()=>randomUUID()+"@example.test";
const emailHash=(e:string)=>hash("email:"+e);
async function register(e:string){await signupStart(e,pwd,"en");const token=String(mock.send.mock.calls.at(-1)![2]).match(/#confirm=([a-f0-9]{64})/)![1];await signupConfirm(token)}
async function row(e:string,owner:string){const id=randomUUID();await mock.db.insert(schema.bookings).values({id,owner,emailHash:emailHash(e),offerKey:id,kind:"flights",status:"CONFIRMED",paymentStatus:"CONFIRMED",price:"100",currency:"USD",markup:"0",reference:id,summary:{title:"Example flight",date:"2027-01-20"}});return id}
async function request(path:string,body?:object|string,headers:Record<string,string>={}){const raw=body===undefined?undefined:typeof body==="string"?body:JSON.stringify(body);const req=new Request("https://nashmitickets.com/api/"+path,{method:raw===undefined?"GET":"POST",headers:{origin:"https://nashmitickets.com",...headers},...(raw===undefined?{}:{body:raw})});return (body===undefined?GET:POST)(req,{params:Promise.resolve({path:path.split("?")[0].split("/")})})}
describe("customer account isolation",()=>{
 it("requires the email confirmation link, never reuses it, and stores only salted hash and encrypted email",async()=>{const email=addr();await signupStart(email,pwd,"en");const text=String(mock.send.mock.calls.at(-1)![2]);const token=text.match(/#confirm=([a-f0-9]{64})/)![1];expect(text).not.toMatch(/^\d{6}$/);await expect(loginCustomer(email,pwd)).rejects.toThrow("INVALID_CREDENTIALS");await expect(signupConfirm("0".repeat(64))).rejects.toThrow("INVALID_SIGNUP_LINK");await signupConfirm(token);await expect(signupConfirm(token)).rejects.toThrow("INVALID_SIGNUP_LINK");const identity=await customerIdentity(await session());expect(identity).toMatchObject({email,mode:"account"});const accounts=await mock.db.select().from(schema.customerAccounts);expect(accounts.at(-1).passwordHash).toMatch(/^scrypt-v1\$/);expect(accounts.at(-1).passwordHash).not.toContain(pwd);expect(accounts.at(-1).encryptedEmail).not.toContain(email);const expired=addr();await signupStart(expired,pwd,"en");const expiredToken=String(mock.send.mock.calls.at(-1)![2]).match(/#confirm=([a-f0-9]{64})/)![1];await client.query("update customer_signup_challenges set expires_at=now()-interval '1 minute' where email_hash=$1",[emailHash(expired)]);await expect(signupConfirm(expiredToken)).rejects.toThrow("INVALID_SIGNUP_LINK")},20000);
 it("blocks guest history and arbitrary direct IDs even with the same browser owner; allows current guest checkout grant",async()=>{const owner=await session(),id=await row(addr(),owner);expect((await request("bookings")).status).toBe(401);expect((await request("booking?id="+id)).status).toBe(401);expect((await request("cancel-quote",{bookingId:id})).status).toBe(401);await grantActiveBooking(owner,id);expect(await activeBookingAllowed(owner,id)).toBe(true);expect((await request("booking?id="+id)).status).toBe(200);expect((await request("bookings")).status).toBe(401)});
 it("only exposes exact verified email on account and OTP, even for bookings on a shared browser",async()=>{const a=addr(),b=addr();await register(a);const owner=await session(),identity=(await customerIdentity(owner))!;const aid=await row(a,"other-browser"),bid=await row(b,owner);expect((await listBookings(owner,identity.emailHash)).map(x=>x.id)).toEqual([aid]);await expect(ownedBooking(bid,owner,identity.emailHash)).rejects.toThrow("NOT_FOUND");for(const fn of [()=>refresh(bid,owner,identity.emailHash),()=>cancelQuote(bid,owner,identity.emailHash),()=>finalize(bid,owner,identity.emailHash),()=>paymentSession(bid,owner,"",identity.emailHash)])await expect(fn()).rejects.toThrow("NOT_FOUND");expect((await request("booking?id="+bid)).status).toBe(404);expect((await request("booking?id="+aid)).status).toBe(200);await requestCode(b,"en");const code=mock.send.mock.calls.at(-1)![2];await verifyCode(b,code);const newOwner=await session(),otp=(await customerIdentity(newOwner))!;expect(newOwner).not.toBe(owner);expect(otp.mode).toBe("otp");expect((await listBookings(newOwner,otp.emailHash)).map(x=>x.id)).toEqual([bid]);expect((await request("booking?id="+aid)).status).toBe(404);expect(mock.provider).not.toHaveBeenCalled()},20000);
 it("hides only the verified customer's own bookings, without changing reservations or finances",async()=>{
  const a=addr(),b=addr(),guest=await session(),old=await row(a,guest),current=await row(a,guest),other=await row(b,guest);
  await mock.db.update(schema.bookings).set({status:"CANCELLED",paymentStatus:"REFUND_ISSUED",refund:"15",refundCurrency:"USD",summary:{title:"Old flight",date:"2020-01-01"}}).where(eq(schema.bookings.id,old));
  await grantActiveBooking(guest,old);
  expect((await request("booking-hide",{bookingId:old})).status).toBe(401);
  await register(a);
  const original=await ownedBooking(old,await session(),emailHash(a));
  expect((await request("booking-hide",{bookingId:other})).status).toBe(404);
  expect((await request("booking-hide",{bookingId:"invalid"})).status).toBe(400);
  expect((await request("booking-hide",{bookingId:old},{origin:"https://other.example"})).status).toBe(403);
  expect((await request("booking-hide",{bookingId:old})).status).toBe(200);
  expect((await request("booking-hide",{bookingId:old})).status).toBe(200);
  expect((await (await request("bookings")).json()).bookings.map((x:any)=>x.id)).toEqual([current]);
  expect(await ownedBooking(old,await session(),emailHash(a))).toEqual(original);
  expect((await request("booking?id="+old)).status).toBe(200);
  await logoutCustomer();await requestCode(a,"en");await verifyCode(a,mock.send.mock.calls.at(-1)![2]);
  expect((await (await request("bookings")).json()).bookings.map((x:any)=>x.id)).toEqual([current]);
  expect((await request("booking-hide",{bookingId:current})).status).toBe(200);
  expect((await (await request("bookings")).json()).bookings).toEqual([]);
  await requestCode(b,"en");await verifyCode(b,mock.send.mock.calls.at(-1)![2]);
  expect((await request("booking-hide",{bookingId:current})).status).toBe(404);
  expect((await (await request("bookings")).json()).bookings.map((x:any)=>x.id)).toEqual([other]);
  expect((await mock.db.select().from(schema.customerHiddenBookings)).filter((x:any)=>x.emailHash===emailHash(a))).toHaveLength(2);
  expect(mock.provider).not.toHaveBeenCalled();
  const privileges=await client.query("SELECT has_table_privilege('nashmi_runtime','customer_hidden_bookings','SELECT') AS read, has_table_privilege('nashmi_runtime','customer_hidden_bookings','INSERT') AS insert, has_table_privilege('nashmi_runtime','customer_hidden_bookings','UPDATE') AS update, has_table_privilege('nashmi_runtime','customer_hidden_bookings','DELETE') AS delete");
  expect(privileges.rows[0]).toEqual({read:true,insert:true,update:false,delete:false});
 },30000);
 it("revokes opaque sessions on logout and rejects tampering or copied session without original owner",async()=>{const email=addr();await register(email);const old=new Map(mock.cookies),owner=await session();mock.cookies.set("nt_customer_v2","0".repeat(64));expect(await customerIdentity(owner)).toBeNull();mock.cookies=new Map(old);await logoutCustomer();mock.cookies=new Map(old);expect(await customerIdentity(await session())).toBeNull();await expect(loginCustomer(email,"incorrect password")).rejects.toThrow("INVALID_CREDENTIALS");await loginCustomer(email,pwd);expect(await customerIdentity(await session())).not.toBeNull();mock.cookies.delete("nt_session");expect(await customerIdentity(await session())).toBeNull()},20000);
 it("resets passwords once, revokes prior sessions, and requires the current password for changes",async()=>{const email=addr();await register(email);const old=new Map(mock.cookies);await resetStart(email,"en");const token=String(mock.send.mock.calls.at(-1)![2]).match(/#reset=([a-f0-9]{64})/)![1];await resetFinish(token,newPwd);await expect(resetFinish(token,pwd)).rejects.toThrow("INVALID_RESET");mock.cookies=new Map(old);expect(await customerIdentity(await session())).toBeNull();await expect(loginCustomer(email,pwd)).rejects.toThrow("INVALID_CREDENTIALS");await loginCustomer(email,newPwd);const identity=(await customerIdentity(await session()))!;await expect(changePassword(identity,pwd,newPwd)).rejects.toThrow("INVALID_CREDENTIALS");await changePassword(identity,newPwd,pwd);expect(await customerIdentity(await session())).toBeNull()},30000);

 it("stores the profile encrypted, returns it only to its owner, and changes email via old-email code plus new-email link",async()=>{
  const email=addr(),other=addr(),taken=addr();await register(taken);await register(email);
  const identity=(await customerIdentity(await session()))!;
  const profile={firstName:"Amir",lastName:"Nashmi",birthday:"1990-05-04",phone:"+962790123456",gender:"M" as const,passportNumber:"N1234567",passportExpiry:"2030-01-02",nationality:"JO",passportIssueCountry:"JO"};
  await saveCustomerProfile(identity,profile);
  expect(await getCustomerProfile(identity)).toEqual(profile);
  const stored=(await mock.db.select().from(schema.customerAccounts)).find((a:any)=>a.emailHash===emailHash(email));
  expect(stored.encryptedProfile).toBeTruthy();
  for(const v of ["Amir","Nashmi","1990-05-04","+962790123456","N1234567"])expect(stored.encryptedProfile).not.toContain(v);
  const status=await (await request("account/status")).json();expect(status.profile).toEqual(profile);
  await expect(emailChangeStart(identity,taken,"en")).rejects.toThrow("EMAIL_TAKEN");
  const bookingId=await row(email,"some-browser");
  expect((await request("booking-hide",{bookingId})).status).toBe(200);
  const firstCookies=new Map(mock.cookies);
  await loginCustomer(email,pwd);const secondCookies=new Map(mock.cookies);
  mock.cookies=new Map(firstCookies);
  await emailChangeStart(identity,other,"en");
  expect(mock.send.mock.calls.at(-1)![0]).toBe(email);
  const code=String(mock.send.mock.calls.at(-1)![2]).match(/\b(\d{6})\b/)![1];
  await expect(emailChangeVerify(identity,code==="000000"?"111111":"000000","en")).rejects.toThrow("INVALID_CODE");
  await emailChangeVerify(identity,code,"en");
  expect(mock.send.mock.calls.at(-1)![0]).toBe(other);
  const token=String(mock.send.mock.calls.at(-1)![2]).match(/#email-confirm=([a-f0-9]{64})/)![1];
  await expect(loginCustomer(other,pwd)).rejects.toThrow("INVALID_CREDENTIALS");
  mock.cookies=new Map(firstCookies);
  await emailChangeConfirm(token);
  await expect(emailChangeConfirm(token)).rejects.toThrow("INVALID_EMAIL_CHANGE");
  const moved=(await mock.db.select().from(schema.bookings)).find((b:any)=>b.id===bookingId);
  expect(moved.emailHash).toBe(emailHash(other));
  expect((await listBookings(await session(),emailHash(other))).map(x=>x.id)).not.toContain(bookingId);
  expect((await customerIdentity(await session()))?.email).toBe(other);
  mock.cookies=new Map(secondCookies);
  expect(await customerIdentity(await session())).toBeNull();
  await expect(loginCustomer(email,pwd)).rejects.toThrow("INVALID_CREDENTIALS");
  await loginCustomer(other,pwd);
  expect((await customerIdentity(await session()))?.email).toBe(other);
 },30000);
 it("phase 06 service requests require verified email even with an active guest checkout; account and OTP are isolated",async()=>{
  const a=addr(),b=addr(),guestOwner=await session(),aid=await row(a,guestOwner),bid=await row(b,guestOwner);
  await grantActiveBooking(guestOwner,aid);
  const draft={id:randomUUID(),bookingId:aid,category:"help",message:"Please check my booking details."};
  expect((await request("booking-service?id="+aid)).status).toBe(401);
  expect((await request("booking-service",draft)).status).toBe(401);
  await register(a);
  await mock.db.update(schema.bookings).set({encryptedDetails:await seal({passengers:[{firstName:"Amir",lastName:"Example",passportNumber:"SECRET123"}],contact:{email:a},language:"en"})}).where(eq(schema.bookings.id,aid));
  expect((await request("booking-service?id="+bid)).status).toBe(404);
  expect((await request("booking-service",{...draft,bookingId:bid})).status).toBe(404);
  const created=await request("booking-service",draft);expect(created.status).toBe(200);
  expect(await created.json()).toMatchObject({id:draft.id,status:"NEW",message:draft.message});
  const read=await (await request("booking-service?id="+aid)).json();
  expect(read.travellers).toEqual([{firstName:"Amir",lastName:"Example"}]);expect(JSON.stringify(read)).not.toContain("SECRET123");
  expect(read.requests).toHaveLength(1);
  expect((await request("booking-service",draft)).status).toBe(200);
  expect((await request("booking-service",{...draft,id:randomUUID()})).status).toBe(409);
  expect((await request("admin/service-requests")).status).toBe(403);
  await requestCode(b,"en");await verifyCode(b,mock.send.mock.calls.at(-1)![2]);
  expect((await request("booking-service?id="+aid)).status).toBe(404);
  expect((await request("booking-service",{...draft,id:randomUUID()})).status).toBe(404);
  expect((await request("booking-service?id="+bid)).status).toBe(200);
  expect(mock.provider).not.toHaveBeenCalled();
 },30000);
 it("phase 06 operations staff can respond; viewers cannot read or update requests and no booking/payment changes",async()=>{
  const email=addr();await register(email);const owner=await session(),id=await row(email,owner);
  const draft={id:randomUUID(),bookingId:id,category:"flight_change",message:"Please check available flight change options."};
  expect((await request("booking-service",draft)).status).toBe(200);
  async function staff(role:string){
   const staffId=randomUUID();await mock.db.insert(schema.adminStaff).values({id:staffId,username:staffId,displayName:role,role,accessHash:"hash",encryptedTotp:"sealed"});
   mock.cookies.set("nt_admin",sign(JSON.stringify({owner,id:staffId,version:1,expires:Date.now()+60000})));return staffId
  }
  await staff("viewer");
  expect((await request("admin/unread-counts")).status).toBe(403);
  expect((await request("admin/service-requests")).status).toBe(403);
  expect((await request("admin/service-request?id="+draft.id)).status).toBe(403);
  const edit={id:draft.id,version:1,status:"AT_NUITEE",message:"We are reviewing the provider options."};
  expect((await request("admin/service-request",edit)).status).toBe(403);
  const actor=await staff("operations");
  const counts=await request("admin/unread-counts");expect(counts.status).toBe(200);const before=await counts.json();expect(before.serviceRequests).toBeGreaterThan(0);expect(before.supportTickets).toBe(0);
  const queue=await request("admin/service-requests?box=new");expect(queue.status).toBe(200);expect((await queue.json()).rows.some((r:any)=>r.id===draft.id)).toBe(true);
  expect((await request("admin/service-request?id="+draft.id)).status).toBe(200);
  expect(await (await request("admin/unread-counts")).json()).toMatchObject({serviceRequests:before.serviceRequests-1,supportTickets:0});
  expect((await request("admin/service-request",{...edit,status:"AT_CUSTOMER"})).status).toBe(400);
  const update=await request("admin/service-request",edit);expect(update.status).toBe(200);expect(await update.json()).toMatchObject({status:"AT_NUITEE",version:2});
  expect((await request("admin/service-request",edit)).status).toBe(409);
  const waiting={...edit,version:2,status:"NUITEE_REPLIED",message:"Awaiting provider confirmation."};expect((await request("admin/service-request",waiting)).status).toBe(200);
  const finished={...edit,version:3,status:"REJECTED",message:"Provider cannot make this change."};expect((await request("admin/service-request",finished)).status).toBe(200);
  const read=await (await request("booking-service?id="+id)).json();
  expect(read.requests[0]).toMatchObject({status:"REJECTED",version:4});expect(read.requests[0].history).toHaveLength(3);expect(JSON.stringify(read)).not.toContain(actor);
  const [stored]=await mock.db.select().from(schema.bookingServiceRequests).where(eq(schema.bookingServiceRequests.id,draft.id));
  expect(stored.encryptedMessage).not.toContain(draft.message);expect(stored.encryptedHistory).not.toContain(edit.message);
  expect((await unseal<any[]>(stored.encryptedHistory))[0].actor).toBe(actor);
  const [booking]=await mock.db.select().from(schema.bookings).where(eq(schema.bookings.id,id));expect(booking).toMatchObject({status:"CONFIRMED",paymentStatus:"CONFIRMED",price:"100.000"});
  expect(mock.provider).not.toHaveBeenCalled();
  expect((await request("booking-service",{...draft,id:randomUUID()})).status).toBe(200);
 },30000);

 it("phase 06 database prevents concurrent duplicates and runtime cannot delete service records",async()=>{
  const privileges=await client.query("SELECT has_table_privilege('nashmi_runtime','booking_service_requests','SELECT') AS read, has_table_privilege('nashmi_runtime','booking_service_requests','INSERT') AS insert, has_table_privilege('nashmi_runtime','booking_service_requests','UPDATE') AS update, has_table_privilege('nashmi_runtime','booking_service_requests','DELETE') AS delete");
  expect(privileges.rows[0]).toEqual({read:true,insert:true,update:true,delete:false});
  const email=addr();await register(email);const id=await row(email,await session());
  const make=()=>request("booking-service",{id:randomUUID(),bookingId:id,category:"help",message:"Please help with the current booking."});
  const replies=await Promise.all([make(),make()]);expect(replies.map(r=>r.status).sort()).toEqual([200,409]);
  expect((await mock.db.select().from(schema.bookingServiceRequests).where(eq(schema.bookingServiceRequests.bookingId,id))).length).toBe(1);
 });

});

describe("hardening regressions",()=>{
 it("creates the account with the password submitted last, never a pending one",async()=>{
  const email=addr();
  await signupStart(email,pwd,"en");
  await client.query("update customer_signup_challenges set sent_at=now()-interval '2 minutes' where email_hash=$1",[emailHash(email)]);
  await signupStart(email,newPwd,"en");
  await signupConfirm(String(mock.send.mock.calls.at(-1)![2]).match(/#confirm=([a-f0-9]{64})/)![1]);
  await expect(loginCustomer(email,pwd)).rejects.toThrow("INVALID_CREDENTIALS");
  await loginCustomer(email,newPwd);
 },30000);

 it("issues one link for concurrent signup requests and binds it to the stored password",async()=>{
  const email=addr();
  await Promise.all([signupStart(email,pwd,"en"),signupStart(email,newPwd,"en")]);
  // Only the request that owned the row may mail its link, so a concurrent pair sends one.
  expect(mock.send).toHaveBeenCalledTimes(1);
  const token=String(mock.send.mock.calls[0][2]).match(/#confirm=([a-f0-9]{64})/)![1];
  await signupConfirm(token);
  const opens=async(p:string)=>{try{await loginCustomer(email,p);return true}catch{return false}};
  // Exactly the password stored with that link opens the account; the competing one does not.
  expect([await opens(pwd),await opens(newPwd)].filter(Boolean)).toHaveLength(1);
 },30000);

 it("rejects a superseded link and a second confirmation of the same link",async()=>{
  const email=addr();
  await signupStart(email,pwd,"en");
  const stale=String(mock.send.mock.calls.at(-1)![2]).match(/#confirm=([a-f0-9]{64})/)![1];
  await client.query("update customer_signup_challenges set sent_at=now()-interval '2 minutes' where email_hash=$1",[emailHash(email)]);
  await signupStart(email,newPwd,"en");
  const fresh=String(mock.send.mock.calls.at(-1)![2]).match(/#confirm=([a-f0-9]{64})/)![1];
  expect(fresh).not.toBe(stale);
  await expect(signupConfirm(stale)).rejects.toThrow("INVALID_SIGNUP_LINK");
  const results=await Promise.allSettled([signupConfirm(fresh),signupConfirm(fresh)]);
  expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);
  const accounts=await mock.db.select().from(schema.customerAccounts).where(eq(schema.customerAccounts.emailHash,emailHash(email)));
  expect(accounts).toHaveLength(1);
  await expect(loginCustomer(email,pwd)).rejects.toThrow("INVALID_CREDENTIALS");
  await loginCustomer(email,newPwd);
 },30000);

 it("keeps a ceiling that survives a rewritten address and a fresh cookie",async()=>{
  mock.cookies.clear();
  const verify={"cf-connecting-ip":"198.51.100.11"};
  await request("verify",{offerToken:"v".repeat(40)},verify);
  mock.cookies.clear();
  await request("verify",{offerToken:"v".repeat(40)},{"cf-connecting-ip":"198.51.100.12"});
  mock.cookies.clear();
  await request("verify",{offerToken:"v".repeat(40)});
  // Two spoofed addresses and a cookie-less caller all increment one shared counter, so no
  // key rotation can escape it; the per-caller counters stay separate.
  const counter=async(key:string)=>(await mock.db.select().from(schema.rateLimits).where(eq(schema.rateLimits.key,hash("limit:"+key))))[0]?.count;
  expect(await counter("verify:global")).toBe(3);
  expect(await counter("verify:198.51.100.11")).toBe(1);
  expect(await counter("verify:198.51.100.12")).toBe(1);
 });

 it("preserves verified and active guest booking access when discovery budgets are exhausted",async()=>{
  const ip={"cf-connecting-ip":"198.51.100.21"};
  const seed=async(key:string,count:number)=>mock.db.insert(schema.rateLimits).values({key:hash("limit:"+key),count,expiresAt:new Date(Date.now()+60000)});
  const owner=await session(),id=await row(addr(),owner);await grantActiveBooking(owner,id);
  await seed("api:guest",2400);await seed("api:global",2400);await seed("verify:guest",480);await seed("verify:global",480);
  expect((await request("verify",{offerToken:"v".repeat(40)},ip)).status).toBe(429);
  // An existing guest booking does not share the depleted discovery allowance.
  expect((await request("booking?id="+id,undefined,ip)).status).toBe(200);
  expect((await request("payment",{bookingId:id,revision:""},ip)).status).not.toBe(429);
  const email=addr();await register(email);const customerBooking=await row(email,"old-owner");
  expect((await request("booking?id="+customerBooking,undefined,ip)).status).toBe(200);
  // A verified identity may still enter the reserved discovery allowance; the invalid
  // offer is refused by the ordinary offer ownership check, not by the guest ceiling.
  expect((await request("verify",{offerToken:"v".repeat(40)},ip)).status).toBe(409);
  const [counter]=await mock.db.select().from(schema.rateLimits).where(eq(schema.rateLimits.key,hash("limit:verify:global")));
  expect(counter.count).toBe(481);
 });

 it("uses one fallback budget for missing and malformed connection addresses",async()=>{
  for(let i=0;i<20;i++){mock.cookies.clear();expect((await request("verify",{offerToken:"v".repeat(40)},i%2?{"cf-connecting-ip":"not-an-ip"}:{})).status).toBe(409)}
  mock.cookies.clear();expect((await request("verify",{offerToken:"v".repeat(40)})).status).toBe(429);
 });

 it("budgets one-time codes per network address even when the cookie is discarded",async()=>{
  const ip={"cf-connecting-ip":"203.0.113.7"},statuses:number[]=[];
  for(const _ of [1,2,3,4]){mock.cookies.clear();statuses.push((await request("otp",{email:addr(),language:"en"},ip)).status)}
  expect(statuses).toEqual([200,200,200,429]);
 },30000);

 it("refuses a checkout contact email that is not the verified identity",async()=>{
  const verified=addr();await requestCode(verified,"en");await verifyCode(verified,mock.send.mock.calls.at(-1)![2]);
  expect((await customerIdentity(await session()))!.mode).toBe("otp");
  const contact={firstName:"Amir",lastName:"Nashmi",email:addr(),phoneCountryCode:"+962",phoneNumber:"790123456"};
  const res=await request("checkout",{offerToken:"t".repeat(40),contact,passengers:[],guests:[],accepted:true,language:"en"});
  expect(res.status).toBe(403);expect((await res.json()).error).toBe("ACCOUNT_EMAIL_REQUIRED");
 },30000);

 it("never returns the provider commission to the customer",async()=>{
  const owner=await session(),id=randomUUID();
  await mock.db.insert(schema.bookings).values({id,owner,emailHash:emailHash(addr()),offerKey:id,kind:"hotels",status:"CONFIRMED",paymentStatus:"CONFIRMED",price:"100",currency:"USD",markup:"0",summary:{title:"Example stay",commission:{amount:7.5,currency:"USD"}}});
  const [b]=await mock.db.select().from(schema.bookings).where(eq(schema.bookings.id,id));
  const published=publicBooking(b);
  expect(published.summary.commission).toBeUndefined();
  expect(JSON.stringify(published)).not.toContain("7.5");
 });

 it("keeps the original booking margin and provider capture out of customer responses",async()=>{
  const owner=await session(),id=randomUUID(),paid={amount:166.32,currency:"USD"},financials={captured:{amount:155.44,currency:"USD"}};
  await mock.db.insert(schema.bookings).values({id,owner,emailHash:emailHash(addr()),offerKey:id,kind:"flights",status:"CANCELLED",paymentStatus:"REFUND_PENDING",price:"166.32",currency:"USD",markup:"7",summary:{title:"Example flight",financials},cancellationDetails:{requestedAt:null,confirmedAt:null,checkedAt:null,refundIssuedAt:null,attention:null,final:null,financials,quote:{paid,refund:{amount:19.43,currency:"USD"},penalty:{amount:136.01,currency:"USD"},eligibility:"partial",confidence:"confirmed",destination:"original_payment",expiresAt:Date.now()+60000,estimated:true,financials}}});
  const [b]=await mock.db.select().from(schema.bookings).where(eq(schema.bookings.id,id));
  const published=publicBooking(b),json=JSON.stringify(published);
  expect(json).not.toContain("155.44");expect(json).not.toContain("markup");expect(json).toContain("19.43");expect(published.summary.financials).toBeUndefined();expect(published.cancellation?.quote?.financials).toBeUndefined();
 });

 it("prunes expired bookkeeping rows and keeps live ones",async()=>{
  const live=randomUUID(),dead=randomUUID();
  await mock.db.insert(schema.rateLimits).values([{key:live,count:1,expiresAt:new Date(Date.now()+3600000)},{key:dead,count:1,expiresAt:new Date(Date.now()-3*86400000)}]);
  await pruneExpiredRecords();
  const keys=(await mock.db.select().from(schema.rateLimits)).map((r:any)=>r.key);
  expect(keys).toContain(live);expect(keys).not.toContain(dead);
 });

 it("rejects an oversized body instead of buffering it whole",async()=>{
  const res=await request("search",JSON.stringify({padding:"x".repeat(200000)}));
  expect(res.status).toBe(413);
 });
});
