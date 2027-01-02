import {describe,it,expect,vi,beforeAll,afterAll,beforeEach} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import * as schema from "../src/database/schema";
const mocks=vi.hoisted(()=>({db:null as any,reconcile:vi.fn(),cancel:vi.fn(),external:vi.fn(),notify:vi.fn()}));
vi.mock("@/database/db",()=>({db:()=>mocks.db}));
vi.mock("@/config/env",()=>({config:()=>({sandbox:true})}));
vi.mock("../src/server/booking/service",()=>({reconcile:mocks.reconcile}));
vi.mock("../src/server/booking/cancellation",()=>({reconcileCancellation:mocks.cancel,reconcileExternalCancellation:mocks.external}));
vi.mock("../src/server/email/cancellation",()=>({notifyCancellation:mocks.notify}));
import {cancellationWebhook} from "../src/server/booking/webhook";
let client:PGlite;const secret="test-secret-".repeat(4);
const payload=(id:string,name="flight.book.confirmed")=>({event_id:randomUUID(),event_name:name,sandbox:true,request:JSON.stringify({bookingId:id}),response:JSON.stringify({bookingId:id,status:"CONFIRMED"})});
const req=(p:unknown,token=secret)=>new Request("https://example.test/api/nuitee-webhook",{method:"POST",headers:{authorization:token},body:JSON.stringify(p)});
beforeAll(async()=>{client=new PGlite();await client.exec(readFileSync("migrations/0001_init.sql","utf8"));await client.exec(readFileSync("migrations/0004_cancellations.sql","utf8"));mocks.db=drizzle(client,{schema});vi.stubEnv("NUITEE_WEBHOOK_TOKEN",secret)},30000);
afterAll(async()=>{vi.unstubAllEnvs();await client.close()});
beforeEach(()=>{mocks.reconcile.mockReset();mocks.cancel.mockReset();mocks.external.mockReset();mocks.notify.mockReset()});
describe("Nuitee webhook authentication and event routing",()=>{
 it("denies missing/wrong token and non-sandbox event",async()=>{const p=payload("sbx_test_123");await expect(cancellationWebhook(req(p,"bad"))).rejects.toMatchObject({status:403});await expect(cancellationWebhook(req({...p,sandbox:false}))).rejects.toMatchObject({status:400});expect(mocks.reconcile).not.toHaveBeenCalled()});
 it("acknowledges and records synthetic dashboard test without modifying bookings",async()=>{const p=payload("sbx_test_123");expect(await cancellationWebhook(req(p))).toEqual({ok:true});expect(await cancellationWebhook(req(p))).toEqual({ok:true});expect((await client.query("SELECT id FROM provider_webhook_events WHERE id=$1",[p.event_id])).rows).toHaveLength(1);expect(mocks.reconcile).not.toHaveBeenCalled()});
 it("uses read-only reconciliation for matched flight confirmation and deduplicates",async()=>{const id=randomUUID();await mocks.db.insert(schema.bookings).values({id,owner:id,emailHash:id,offerKey:id,kind:"flights",status:"BOOKING_PENDING",paymentStatus:"VERIFYING",price:"100",currency:"JOD",markup:"0",providerId:id,summary:{}});const p=payload(id);mocks.reconcile.mockResolvedValue({status:"CONFIRMED"});await cancellationWebhook(req(p));await cancellationWebhook(req(p));expect(mocks.reconcile).toHaveBeenCalledTimes(1);expect(mocks.cancel).not.toHaveBeenCalled()});
 it("reconciles an authenticated flight cancellation correction even after no-refund and retries if GET is stale",async()=>{
  const id=randomUUID();await mocks.db.insert(schema.bookings).values({id,owner:id,emailHash:id,offerKey:id,kind:"flights",status:"CANCELLED",paymentStatus:"NO_REFUND",price:"100",currency:"JOD",markup:"0",providerId:id,summary:{}});
  const p={...payload(id,"flight.book.cancelled"),response:JSON.stringify({bookingId:id,status:"CANCELLED",refund_amount:20,currency:"JOD"})};
  mocks.cancel.mockResolvedValueOnce({cancellationDetails:{final:{refund:{amount:0,currency:"JOD"}}}}).mockResolvedValueOnce({cancellationDetails:{final:{refund:{amount:20,currency:"JOD"}}}});
  await expect(cancellationWebhook(req(p))).rejects.toMatchObject({status:503});
  expect(await cancellationWebhook(req(p))).toEqual({ok:true});
  expect(await cancellationWebhook(req(p))).toEqual({ok:true});
  expect(mocks.cancel).toHaveBeenCalledTimes(2);
  expect(mocks.cancel.mock.calls.every(c=>c[1]===true)).toBe(true);
 });
});

it("routes a wrapped flight event by client reference and rejects conflicting identifiers",async()=>{
 const id=randomUUID(),pid=randomUUID();
 await mocks.db.insert(schema.bookings).values({id,owner:id,emailHash:id,offerKey:id,kind:"flights",status:"PAYMENT_PENDING",paymentStatus:"AWAITING_CUSTOMER",price:"100",currency:"JOD",markup:"0",summary:{}});
 const event={...payload(pid),request:JSON.stringify({clientReference:id}),response:JSON.stringify({data:[{booking:{bookingId:pid,clientReference:id}}]})};
 mocks.reconcile.mockResolvedValue({status:"CONFIRMED"});
 await expect(cancellationWebhook(req({...event,request:JSON.stringify({bookingId:randomUUID()})}))).rejects.toMatchObject({status:400});
 await cancellationWebhook(req(event));
 expect(mocks.reconcile).toHaveBeenCalledWith(expect.objectContaining({id}),undefined,pid);
});

it("retries external cancellation until provider confirms it, then deduplicates",async()=>{
 const id=randomUUID();await mocks.db.insert(schema.bookings).values({id,owner:id,emailHash:id,offerKey:id,kind:"flights",status:"CONFIRMED",paymentStatus:"CONFIRMED",price:"100",currency:"JOD",markup:"0",providerId:id,summary:{}});
 const event=payload(id,"flight.book.cancelled");
 mocks.external.mockResolvedValueOnce({status:"CONFIRMED"}).mockResolvedValueOnce({status:"CANCELLED",paymentStatus:"REFUND_PENDING"});
 await expect(cancellationWebhook(req(event))).rejects.toMatchObject({status:503});
 await expect(cancellationWebhook(req(event))).resolves.toEqual({ok:true});
 await expect(cancellationWebhook(req(event))).resolves.toEqual({ok:true});
 expect(mocks.external).toHaveBeenCalledTimes(2);expect(mocks.cancel).not.toHaveBeenCalled();
});


it("reconciles an issued flight if a documented cancellation correction arrives; no webhook alone updates money",async()=>{
 const id=randomUUID();await mocks.db.insert(schema.bookings).values({id,owner:id,emailHash:id,offerKey:id,kind:"flights",status:"CANCELLED",paymentStatus:"REFUND_ISSUED",price:"100",currency:"JOD",markup:"0",providerId:id,summary:{}});
 const event={...payload(id,"flight.book.cancelled"),response:JSON.stringify({bookingId:id,status:"CANCELLED_WITH_CHARGES",refund_amount:20,cancellation_fee:80,currency:"JOD",destination:"original_payment"})};
 const refund={amount:20,currency:"JOD"};
 mocks.cancel.mockResolvedValueOnce({cancellationDetails:{final:{refund,penalty:{amount:75,currency:"JOD"},destination:"original_payment"}}}).mockResolvedValueOnce({cancellationDetails:{final:{refund,penalty:{amount:80,currency:"JOD"},destination:"original_payment"}}});
 await expect(cancellationWebhook(req(event))).rejects.toMatchObject({status:503});
 expect(await cancellationWebhook(req(event))).toEqual({ok:true});
 expect(mocks.cancel).toHaveBeenCalledTimes(2);
 expect(mocks.cancel.mock.calls.every(c=>c[1]===true)).toBe(true);
});
