import {describe,it,expect,vi,beforeAll,afterAll,beforeEach} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {eq} from "drizzle-orm";
import {readFileSync} from "node:fs";
import {createHash,randomUUID} from "node:crypto";
import * as schema from "../src/database/schema";
const mock=vi.hoisted(()=>({db:null as any,provider:vi.fn(),notify:vi.fn(),reconcile:vi.fn()}));
vi.mock("@/database/db",()=>({db:()=>mock.db}));
vi.mock("@/config/env",()=>({config:()=>({sandbox:true,bookingAllowed:true,PII_ENCRYPTION_KEY:"a".repeat(64),SESSION_SECRET:"s".repeat(32)})}));
vi.mock("../src/server/providers/nuitee/client",()=>({provider:mock.provider}));
vi.mock("../src/server/email/send",()=>({deliverNotification:mock.notify}));
vi.mock("../src/server/booking/service",()=>({reconcile:mock.reconcile}));
vi.mock("../src/server/booking/cancellation",()=>({reconcileCancellation:vi.fn(),reconcileExternalCancellation:vi.fn()}));
import {validSignature} from "../src/server/booking/webhook-auth";
import {cancellationWebhook} from "../src/server/booking/webhook";
import {privateCheckin,syncProviderUpdate} from "../src/server/booking/provider-updates";
import {seal} from "../src/server/security/session";
import {instructionText,currentSegments} from "../src/server/booking/provider-update-model";
let pg:PGlite;
const token="token".repeat(10),secret="secret".repeat(8);
const enc=(value:any)=>JSON.stringify(value);
function envelope(name:string,id:string,response:any,request:any={bookingId:id}){return {event_id:randomUUID(),event_name:name,sandbox:true,request:enc(request),response:enc(response)}}
function req(event:any,opts:{signed?:boolean;age?:number;tamper?:boolean}={}){
 const raw=enc(event),ts=String(Math.floor(Date.now()/1000)-(opts.age??0)),signature=createHash("sha512").update(raw).update(secret+ts).digest("hex");
 return new Request("https://example.test/api/nuitee-webhook",{method:"POST",headers:{authorization:token,...(opts.signed===false?{}:{"x-request-timestamp":ts,"x-request-signature":signature})},body:opts.tamper?raw+" ":raw});
}
beforeAll(async()=>{pg=new PGlite();await pg.exec(readFileSync("migrations/0001_init.sql","utf8"));await pg.exec(readFileSync("migrations/0004_cancellations.sql","utf8"));mock.db=drizzle(pg,{schema});vi.stubEnv("NUITEE_WEBHOOK_TOKEN",token);vi.stubEnv("NUITEE_WEBHOOK_SIGNING_SECRET",secret)},30000);
afterAll(async()=>{vi.unstubAllEnvs();await pg.close()});
beforeEach(()=>{mock.provider.mockReset();mock.notify.mockReset();mock.reconcile.mockReset()});
async function booking(kind="flights",status="CONFIRMED"){
 const id=randomUUID();
 const [b]=await mock.db.insert(schema.bookings).values({id,owner:id,emailHash:id,offerKey:id,kind,status,paymentStatus:"CONFIRMED",ticketStatus:"TICKETED",price:"100",currency:"USD",markup:"0",providerId:status==="BOOKING_PENDING"?null:id,prebookId:"pre-"+id,summary:{title:"Old",subtitle:"AMM → FRA",date:"2027-01-01",price:{amount:100,currency:"USD"},hotelId:"old",image:"old-image"},encryptedDetails:await seal({contact:{email:"test@example.test"},language:"en"})}).returning();
 return b;
}
const row=async(id:string)=>(await mock.db.select().from(schema.bookings).where(eq(schema.bookings.id,id)))[0];
const segment=(date="2027-02-01")=>({originCode:"AMM",destinationCode:"FRA",departureTime:date+"T09:00:00+03:00",arrivalTime:date+"T12:00:00+01:00",carrier:{marketingCode:"RJ",marketingName:"Royal Jordanian"},flight:{marketingNumber:"123"},direction:"OUTBOUND",duration:{minutes:300}});
const flight=(b:any,segments:any[]=[segment()])=>({data:[{booking:{bookingId:b.id,status:"CONFIRMED",journey:{segments}}}]});
describe("Nuitée signature protocol",()=>{
 it("matches the published provider test vector and validates the exact raw bytes",()=>{
  const body=Buffer.from('{"sample":"payload"}'),ts="1602838959",expected="6854adcc0fbd9b4216bcbc5dd0742fb83929a8151cfc8bd37ecb41a4a0ebb9c0abdafee11d7e5e9fc25aedff922c5b124daafc0e30e1e93a98472630d274b016";
  const headers=new Headers({"x-request-timestamp":ts,"x-request-signature":expected});
  expect(validSignature(body,headers,"testSharedSecret",Number(ts)*1000)).toBe(true);
  expect(validSignature(Buffer.from('{"sample": "payload"}'),headers,"testSharedSecret",Number(ts)*1000)).toBe(false);
  expect(validSignature(body,headers,"testSharedSecret",Number(ts)*1000+301000)).toBe(false);
 });
 it("rejects unsigned, tampered, expired and future events before reading a booking",async()=>{
  const b=await booking(),e=envelope("flight.book.schedule_changed",b.id,{bookingId:b.id});
  for(const options of [{signed:false},{tamper:true},{age:500},{age:-500}])await expect(cancellationWebhook(req(e,options))).rejects.toMatchObject({status:401});
  expect(mock.provider).not.toHaveBeenCalled();expect((await row(b.id)).summary.providerUpdates).toBeUndefined();
 });
 it("allows unsigned synthetic dashboard reachability without modifying a matching record",async()=>{
  expect(await cancellationWebhook(req(envelope("flight.book.schedule_changed","sbx_test_123",{}),{signed:false}))).toEqual({ok:true});
  expect(mock.provider).not.toHaveBeenCalled();
 });
});
describe("post booking notifications",()=>{
 it("uses the current GET itinerary, preserves original payment and deduplicates replayed events",async()=>{
  const b=await booking();mock.provider.mockResolvedValue(flight(b));
  const e=envelope("flight.book.schedule_changed",b.id,{bookingId:b.id,journey:{segments:[segment("2027-01-02")]},scheduleChange:{detectedAt:"2026-12-30T12:00:00Z",changeCount:2}});
  await cancellationWebhook(req(e));await cancellationWebhook(req(e));
  const state=await row(b.id);
  expect(state.summary.date).toBe("2027-02-01");expect(state.summary.segments[0].flight).toBe("RJ123");expect(state.price).toBe("100.000");expect(state.paymentStatus).toBe("CONFIRMED");
  expect(state.summary.providerUpdates.notices).toHaveLength(1);expect(mock.provider).toHaveBeenCalledTimes(1);expect(mock.provider.mock.calls[0][2].method).toBeUndefined();
  // Older event arrives after the new date; its payload cannot revert the current GET result.
  await cancellationWebhook(req(envelope("flight.book.schedule_changed",b.id,{bookingId:b.id,journey:{segments:[segment("2027-01-01")]}})));
  expect((await row(b.id)).summary.date).toBe("2027-02-01");
 });
 it("rejects the wrong booking returned by GET and leaves the event retryable",async()=>{
  const b=await booking(),e=envelope("flight.book.schedule_changed",b.id,{bookingId:b.id});
  mock.provider.mockResolvedValueOnce(flight({...b,id:randomUUID()}));await expect(cancellationWebhook(req(e))).rejects.toMatchObject({status:502});
  mock.provider.mockResolvedValueOnce(flight(b));await expect(cancellationWebhook(req(e))).resolves.toEqual({ok:true});
 });
 it("retains a complete itinerary when the provider sends invalid segment data",async()=>{
  const b=await booking();mock.provider.mockResolvedValue(flight(b,[{originCode:"AMM"}]));
  await cancellationWebhook(req(envelope("flight.book.provider_notification",b.id,{bookingId:b.id,providerNotification:{notificationId:"N",notificationType:"flight_cancellation",severity:"critical"}})));
  const state=await row(b.id);expect(state.status).toBe("CONFIRMED");expect(state.summary.date).toBe("2027-01-01");expect(state.summary.providerUpdates.notices[0].review).toBe(true);
 });
 it("keeps compensation independent and never regresses a completed compensation",async()=>{
  const b=await booking(),item={compensationId:"C1",amount:25,currency:"USD",status:"completed",stripeRefundAmount:25,bankTransferAmount:0};
  mock.provider.mockResolvedValue({data:[{booking:{bookingId:b.id,status:"CONFIRMED",compensationDetails:[item]}}]});
  await cancellationWebhook(req(envelope("flight.book.compensation",b.id,{bookingId:b.id,...item})));
  const old={...item,status:"pending_bank_transfer"};mock.provider.mockResolvedValue({data:[{booking:{bookingId:b.id,status:"CONFIRMED",compensationDetails:[old]}}]});
  await cancellationWebhook(req(envelope("flight.book.compensation",b.id,{bookingId:b.id,...old})));
  const s=await row(b.id);expect(s.summary.providerUpdates.compensations).toHaveLength(1);expect(s.summary.providerUpdates.compensations[0].status).toBe("completed");expect(s.paymentStatus).toBe("CONFIRMED");expect(s.refund).toBeNull();
 });
 it("correlates a hotel book_error by prebookId without a booking write or payment reversal",async()=>{
  const b=await booking("hotels","BOOKING_PENDING");mock.reconcile.mockResolvedValue({status:"BOOKING_PENDING"});
  await cancellationWebhook(req(envelope("booking.book_error",b.id,{prebookId:b.prebookId,response:enc({error:{code:2013,message:"private"}})},null)));
  const s=await row(b.id);expect(s.status).toBe("BOOKING_PENDING");expect(s.paymentStatus).toBe("CONFIRMED");expect(s.summary.providerUpdates.notices[0].kind).toBe("hotel_book_error");expect(JSON.stringify(s.summary)).not.toContain("private");expect(mock.reconcile).toHaveBeenCalledTimes(1);
 });
 it("reads a relocation from the matching GET and does not display the old hotel's image",async()=>{
  const b=await booking("hotels");
  mock.provider.mockResolvedValue({data:{bookingId:b.id,status:"CONFIRMED",hotel:{name:"New hotel",hotelId:"new"},checkin:"2027-02-01",checkout:"2027-02-03",hotelConfirmationCode:"HOTEL-123"}});
  await cancellationWebhook(req(envelope("booking.amendment.relocation",b.id,{bookingId:b.id})));
  const s=await row(b.id);expect(s.summary.title).toBe("New hotel");expect(s.summary.image).toBeUndefined();expect(s.reference).toBe("HOTEL-123");expect(s.price).toBe("100.000");
 });
 it("encrypts check-in content, supports request string, and rejects stale source timestamps",async()=>{
  const b=await booking("hotels");
  mock.provider.mockResolvedValue({data:{bookingId:b.id,status:"CONFIRMED"}});
  const ci={checkinSourceEventId:"new",updatedAt:"2026-12-30T12:00:00Z",instructions:"<p>Code 1234</p><script>bad()</script>",idRequired:true};
  await cancellationWebhook(req(envelope("booking.checkinInstruction",b.id,ci,b.id)));
  await cancellationWebhook(req(envelope("booking.checkinInstruction",b.id,{...ci,checkinSourceEventId:"old",updatedAt:"2026-12-29T12:00:00Z",instructions:"old"},b.id)));
  const s=await row(b.id);expect(JSON.stringify(s.summary)).not.toContain("1234");expect(s.summary.providerUpdates.notices).toHaveLength(1);
  expect(await privateCheckin(s)).toMatchObject({instructions:"Code 1234",idRequired:true});await expect(privateCheckin({...s,status:"CANCELLED"})).rejects.toMatchObject({status:404});
 });
 it("handles all remaining hotel-management signals conservatively",async()=>{
  const b=await booking("hotels");mock.provider.mockResolvedValue({data:{bookingId:b.id,status:"CONFIRMED",hotel:{name:"Hotel",hotelId:"1"},checkin:"2027-02-01",checkout:"2027-02-02"}});
  for(const event of ["booking.amendment","booking.compensation","booking.book.hotelConfirmationNumber"])await cancellationWebhook(req(envelope(event,b.id,{bookingId:b.id})));
  const s=await row(b.id);expect(s.summary.providerUpdates.notices).toHaveLength(3);expect(s.paymentStatus).toBe("CONFIRMED");expect(s.refund).toBeNull();
 });
});
