import {describe,it,expect,vi,beforeAll,afterAll,beforeEach,afterEach} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {eq} from "drizzle-orm";
import * as schema from "../src/database/schema";
const mock=vi.hoisted(()=>({db:null as any,provider:vi.fn(),notify:vi.fn(),inspect:vi.fn()}));
vi.mock("@/database/db",()=>({db:()=>mock.db}));
vi.mock("@/config/env",()=>({config:()=>({bookingAllowed:true,sandbox:true})}));
vi.mock("../src/server/providers/nuitee/client",()=>({provider:mock.provider}));
vi.mock("../src/server/booking/payment-verification",async importOriginal=>({...await importOriginal<typeof import("../src/server/booking/payment-verification")>(),inspectPayment:mock.inspect}));
vi.mock("../src/server/email/send",()=>({bookingNotification:mock.notify}));
vi.mock("../src/server/security/session",()=>({hash:(s:string)=>s,equalSecret:(a:string,b:string)=>a===b,unseal:async(value:string)=>value==="secret"?"pi_demo_secret_value":({paymentPublishableKey:value==="no-public-key"?undefined:"pk_test_examplekey",contact:{email:"delivered@resend.dev",firstName:"Test",lastName:"User"},language:"en",passengers:[],guests:[]}),seal:async()=>"sandbox"}));
import {finalize,reconcileDueBookings,paymentSession} from "../src/server/booking/service";
let client:PGlite;
beforeAll(async()=>{client=new PGlite();await client.exec(readFileSync("migrations/0001_init.sql","utf8"));await client.exec(readFileSync("migrations/0004_cancellations.sql","utf8"));mock.db=drizzle(client,{schema})},30000);
afterAll(async()=>client.close());
afterEach(()=>vi.unstubAllGlobals());
beforeEach(async()=>{await client.exec("TRUNCATE bookings CASCADE");mock.provider.mockReset();mock.notify.mockReset();mock.inspect.mockReset().mockResolvedValue("authorized")});
async function row(status="BOOKING_PENDING",paymentStatus="VERIFYING",old=true){
 const id=randomUUID();const [b]=await mock.db.insert(schema.bookings).values({id,owner:id,emailHash:id,offerKey:id,kind:"flights",status,paymentStatus,price:"230.71",currency:"USD",markup:"7",providerId:id,reference:"FH-TEST",summary:{title:"Pegasus",date:"2027-01-20"},encryptedDetails:"sandbox",updatedAt:new Date(Date.now()-(old?180000:0))}).returning();return b;
}
const current=async(id:string)=>(await mock.db.select().from(schema.bookings).where(eq(schema.bookings.id,id)))[0];
describe("scheduled booking reconciliation",()=>{
 it("continues after the browser closes; sends no pending notice and immediately sends payment and booking confirmation when provider confirms a flight",async()=>{
  const b=await row();
  mock.provider.mockResolvedValue({data:[{booking:{bookingId:b.providerId,bookingRef:"FH-TEST",status:"PENDING_CONFIRMATION",paymentStatus:"pending"}}]});
  await reconcileDueBookings();
  let c=await current(b.id);expect(c.status).toBe("BOOKING_PENDING");expect(c.paymentStatus).toBe("VERIFYING");expect(mock.notify).not.toHaveBeenCalled();
  await mock.db.update(schema.bookings).set({updatedAt:new Date(Date.now()-180000)}).where(eq(schema.bookings.id,b.id));
  mock.provider.mockResolvedValue({data:[{booking:{bookingId:b.providerId,bookingRef:"FH-TEST",status:"CONFIRMED",paymentStatus:"completed",ticketData:{tickets:[{number:"test"}]}}}]});
  await reconcileDueBookings();c=await current(b.id);
  expect(c.status).toBe("CONFIRMED");expect(c.paymentStatus).toBe("CONFIRMED");expect(c.ticketStatus).toBe("TICKETED");expect(mock.notify.mock.calls.map(x=>x[2])).toEqual(["payment","confirmation"]);
  expect(mock.provider.mock.calls.every(x=>x[0]==="/flights/bookings/"+b.providerId&&x[1]===undefined&&!x[2]?.method)).toBe(true);
 });
 it("does not interrupt a new finalization or submit another charge",async()=>{
  const b=await row("BOOKING_PENDING","VERIFYING",false);
  await reconcileDueBookings();
  expect(mock.provider).not.toHaveBeenCalled();expect((await current(b.id)).paymentStatus).toBe("VERIFYING");
 });
 it("provider error leaves the payment unconfirmed and continues later",async()=>{
  const b=await row();mock.provider.mockRejectedValue(new Error("provider unavailable"));
  await reconcileDueBookings();const c=await current(b.id);
  expect(c.status).toBe("BOOKING_PENDING");expect(c.paymentStatus).toBe("VERIFYING");expect(c.updatedAt.getTime()).toBeGreaterThan(b.updatedAt.getTime());expect(mock.notify).not.toHaveBeenCalled();
 });
});

it("recovers a lost redirect from the nested flight list with GET only",async()=>{
 const b=await row("PAYMENT_PENDING","AWAITING_CUSTOMER");
 await mock.db.update(schema.bookings).set({providerId:null}).where(eq(schema.bookings.id,b.id));
 mock.provider.mockResolvedValueOnce({data:[{bookings:[{bookingId:"other",clientReference:"wrong"},{bookingId:"match",clientReference:b.id}]}]})
 .mockResolvedValueOnce({data:[{booking:{bookingId:"match",clientReference:b.id,status:"CONFIRMED",paymentStatus:"completed"}}]});
 await reconcileDueBookings();
 expect(await current(b.id)).toMatchObject({status:"CONFIRMED",paymentStatus:"CONFIRMED",ticketStatus:"TICKETED",providerId:"match"});
 expect(mock.provider.mock.calls.map(x=>x[0])).toEqual(["/flights/bookings","/flights/bookings/match"]);
 expect(mock.provider.mock.calls.every(x=>!x[1]&&!x[2]?.method)).toBe(true);
});

it("recovers a hotel booking from the documented list aliases on the booking host",async()=>{
 const b=await row();
 await mock.db.update(schema.bookings).set({kind:"hotels",providerId:null}).where(eq(schema.bookings.id,b.id));
 mock.provider.mockResolvedValueOnce({data:[{booking_Id:"hotel",client_reference:b.id}]})
 .mockResolvedValueOnce({data:{bookingId:"hotel",clientReference:b.id,status:"CONFIRMED",paymentStatus:"succeeded"}});
 await reconcileDueBookings();
 expect(await current(b.id)).toMatchObject({status:"CONFIRMED",paymentStatus:"CONFIRMED",providerId:"hotel"});
 expect(mock.provider.mock.calls.every(x=>x[2]?.bookingHost&&!x[1])).toBe(true);
});

it("checks hotel payment once after concurrent returns and confirms only the matching booking",async()=>{
 const b=await row("PAYMENT_PENDING","AWAITING_CUSTOMER",false);
 await mock.db.update(schema.bookings).set({kind:"hotels",providerId:null,transactionId:"pi_demo",prebookId:"pre",paymentSecret:"secret",expiresAt:new Date(Date.now()+300000)}).where(eq(schema.bookings.id,b.id));
 mock.provider.mockResolvedValueOnce({data:{bookingId:"hotel-two",status:"CONFIRMED"}})
 .mockResolvedValueOnce({data:{bookingId:"hotel-two",clientReference:b.id,status:"CONFIRMED",paymentStatus:"succeeded"}});
 await Promise.all([finalize(b.id,b.owner),finalize(b.id,b.owner)]);
 expect(mock.provider.mock.calls.map(x=>x[0])).toEqual(["/rates/book","/bookings/hotel-two"]);
 expect(await current(b.id)).toMatchObject({status:"CONFIRMED",paymentStatus:"CONFIRMED",ticketStatus:"NOT_ISSUED"});
 expect(mock.notify.mock.calls.map(x=>x[2])).toEqual(["payment","confirmation"]);
});

async function awaiting(kind:"flights"|"hotels"="flights",expired=false){
 const b=await row("PAYMENT_PENDING","AWAITING_CUSTOMER");
 await mock.db.update(schema.bookings).set({kind,providerId:null,reference:null,transactionId:"pi_demo_"+b.id,prebookId:"pre-"+b.id,paymentSecret:"secret",expiresAt:new Date(Date.now()+(expired?-1:300000))}).where(eq(schema.bookings.id,b.id));
 // Store an opaque provider transaction reference, as allowed by Nuitée.
 await mock.db.update(schema.bookings).set({transactionId:"txn-"+b.id}).where(eq(schema.bookings.id,b.id));
 return current(b.id);
}
it("does not submit Book for a failed or incomplete payment return",async()=>{
 const b=await awaiting();mock.inspect.mockResolvedValue("retryable");
 expect(await finalize(b.id,b.owner)).toMatchObject({status:"PAYMENT_PENDING",paymentStatus:"AWAITING_CUSTOMER"});
 expect(mock.provider).not.toHaveBeenCalled();
});
it("recovers a verified authorization after a lost redirect exactly once, including concurrent cron and browser",async()=>{
 const b=await awaiting();
 mock.provider.mockImplementation(async(path:string,body:any)=>{
  if(!body)return {data:[]};
  return {data:[{booking:{bookingId:"issued",clientReference:b.id,bookingRef:"ABCD",status:"CONFIRMED",paymentStatus:"completed"}}]};
 });
 await Promise.all([reconcileDueBookings(),finalize(b.id,b.owner),finalize(b.id,b.owner)]);
 expect(mock.provider.mock.calls.filter(x=>x[1]).length).toBe(1);
 expect(await current(b.id)).toMatchObject({status:"CONFIRMED",paymentStatus:"CONFIRMED",providerId:"issued"});
});
it("never resubmits after a transport failure during Book",async()=>{
 const b=await awaiting();mock.provider.mockRejectedValueOnce(new Error("timeout"));
 await finalize(b.id,b.owner);await finalize(b.id,b.owner);
 expect(mock.provider.mock.calls.filter(x=>x[1]).length).toBe(1);
 expect(await current(b.id)).toMatchObject({status:"BOOKING_PENDING",paymentStatus:"VERIFYING"});
});
it("expired authorization is escalated without creating a reservation or claiming a refund",async()=>{
 const b=await awaiting("hotels",true);
 const result=await finalize(b.id,b.owner);
 expect(result).toMatchObject({status:"PAYMENT_PENDING",paymentStatus:"PAYMENT_REVIEW"});
 expect(mock.provider).not.toHaveBeenCalled();
 expect((await current(b.id)).paymentSecret).toBe("secret");
 mock.provider.mockResolvedValue({data:[]});mock.inspect.mockResolvedValue("cancelled");
 await mock.db.update(schema.bookings).set({updatedAt:new Date(Date.now()-180000)}).where(eq(schema.bookings.id,b.id));
 await reconcileDueBookings();
 expect(await current(b.id)).toMatchObject({status:"BOOKING_FAILED",paymentStatus:"PAYMENT_FAILED",paymentSecret:null});
});
it("unknown or mismatched authorization never creates a booking",async()=>{
 const b=await awaiting();mock.inspect.mockResolvedValueOnce("unavailable").mockResolvedValueOnce("mismatch");
 expect((await finalize(b.id,b.owner)).paymentStatus).toBe("AWAITING_CUSTOMER");
 expect((await finalize(b.id,b.owner)).paymentStatus).toBe("PAYMENT_REVIEW");
 expect(mock.provider).not.toHaveBeenCalled();
});
it("terminal cancelled intent marks payment failed only with authoritative verification",async()=>{
 const b=await awaiting();mock.inspect.mockResolvedValue("cancelled");
 expect(await finalize(b.id,b.owner)).toMatchObject({status:"BOOKING_FAILED",paymentStatus:"PAYMENT_FAILED"});
 expect(mock.provider).not.toHaveBeenCalled();
});

it("does not re-open the payment SDK if the same intent is already authorized",async()=>{
 const b=await awaiting();
 expect(await paymentSession(b.id,b.owner,"payment:"+b.transactionId)).toEqual({resumeStatus:true});
 expect(mock.provider).not.toHaveBeenCalled();
});
it("opens a sandbox hotel payment when the matching prebook omits the public key",async()=>{
 const b=await awaiting("hotels");
 await mock.db.update(schema.bookings).set({encryptedDetails:"no-public-key",paymentStatus:"READY"}).where(eq(schema.bookings.id,b.id));
 mock.provider.mockResolvedValue({data:{prebookId:b.prebookId,transactionId:b.transactionId,secretKey:"pi_demo_secret_value"}});
 const fetcher=vi.fn().mockResolvedValue(Response.json({publicKey:"pk_test_examplekey"}));vi.stubGlobal("fetch",fetcher);mock.inspect.mockResolvedValue("retryable");
 expect(await paymentSession(b.id,b.owner,"payment:"+b.transactionId)).toEqual({secretKey:"pi_demo_secret_value",publicKey:"sandbox"});
 expect(mock.inspect).toHaveBeenCalledWith("pi_demo_secret_value","pk_test_examplekey",{amount:230.71,currency:"USD"},true);
 expect(fetcher).toHaveBeenCalledTimes(1);expect(mock.provider).toHaveBeenCalledTimes(1);
});
it("refuses to expose payment credentials if the gateway cannot be verified",async()=>{
 const b=await awaiting();mock.inspect.mockResolvedValue("unavailable");
 await expect(paymentSession(b.id,b.owner,"payment:"+b.transactionId)).rejects.toThrow("PAYMENT_UNAVAILABLE");
 expect(mock.provider).not.toHaveBeenCalled();
});
it("a malformed or ambiguous reservation lookup cannot trigger a new booking",async()=>{
 const b=await awaiting();mock.provider.mockResolvedValue({data:[{bookings:[{bookingId:"one",clientReference:b.id},{bookingId:"two",clientReference:b.id}]}]});
 await reconcileDueBookings();
 expect(mock.provider.mock.calls.every(x=>!x[1])).toBe(true);
 expect((await current(b.id)).paymentStatus).toBe("AWAITING_CUSTOMER");
});

it("cron alone completes an unexpired authorized hotel checkout without browser interaction",async()=>{
 const b=await awaiting("hotels");
 mock.provider.mockImplementation(async(path:string,body:any)=>{
  if(!body)return {data:[]};
  return {data:{bookingId:"hotel-recovered",clientReference:b.id,status:"CONFIRMED",paymentStatus:"succeeded",hotelConfirmationCode:"HOTEL"}};
 });
 await reconcileDueBookings();
 expect(mock.provider.mock.calls.filter(x=>x[0]==="/rates/book"&&x[1]).length).toBe(1);
 expect(await current(b.id)).toMatchObject({status:"CONFIRMED",paymentStatus:"CONFIRMED",providerId:"hotel-recovered"});
});
it("cron does not book an abandoned but unpaid checkout",async()=>{
 const b=await awaiting("hotels");mock.inspect.mockResolvedValue("retryable");mock.provider.mockResolvedValue({data:[]});
 await reconcileDueBookings();
 expect(mock.provider.mock.calls.every(x=>!x[1])).toBe(true);
 expect(await current(b.id)).toMatchObject({status:"PAYMENT_PENDING",paymentStatus:"AWAITING_CUSTOMER"});
});
