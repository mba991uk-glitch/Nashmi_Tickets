import {readFlightFinancials,refundBalance} from "../src/server/booking/refund-financials";
import {describe,it,expect,vi,beforeAll,afterAll} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {flightQuote,cancellationOutcome,initialDetails,sameQuote,hotelRefund} from "../src/server/booking/cancellation-model";
import * as schema from "../src/database/schema";
const mock=vi.hoisted(()=>({db:null as any,provider:vi.fn(),notify:vi.fn()}));
vi.mock("@/database/db",()=>({db:()=>mock.db}));
vi.mock("@/config/env",()=>({config:()=>({bookingAllowed:true,sandbox:true})}));
vi.mock("../src/server/providers/nuitee/client",()=>({provider:mock.provider}));
vi.mock("../src/server/email/cancellation",()=>({notifyCancellation:mock.notify}));
vi.mock("../src/server/security/session",()=>({hash:(s:string)=>s,equalSecret:(a:string,b:string)=>a===b}));
import {quoteCancellation,requestCancellation,reconcileCancellation,reconcileDueCancellations} from "../src/server/booking/cancellation";
const paid={amount:100,currency:"JOD"};
function quote(n=80,fee=20){return {confidence:"estimated",expiresAt:new Date(Date.now()+300000).toISOString(),isRefundable:n>0,isVoidable:false,refund:{display:{amount:n,currency:"JOD"}},penalty:{display:{amount:fee,currency:"JOD"}},destination:"original_payment"}}
describe("cancellation quotes",()=>{
 it.each([[100,0,"full"],[80,20,"partial"],[0,100,"none"]] as const)("classifies %s", (n,f,k)=>expect(flightQuote([quote(n,f)],paid)?.eligibility).toBe(k));
 it("rejects duplicated, unknown, currency mismatched and impossible quotes",()=>{expect(flightQuote([quote(),quote()],paid)).toBeNull();expect(flightQuote([{...quote(),confidence:"unknown"}],paid)).toBeNull();expect(flightQuote([quote(101,0)],paid)).toBeNull();expect(flightQuote([{...quote(),refund:{display:{amount:80,currency:"USD"}}}],paid)).toBeNull()});
 it("compares jsonb reordered keys and ignores replaced expiry",()=>{const q=flightQuote([quote()],paid)!;expect(sameQuote(JSON.parse(JSON.stringify(q,Object.keys(q).concat(["amount","currency"]).sort())),{...q,expiresAt:q.expiresAt+1})).toBe(true)});
 it("cannot infer mixed hotel refund",()=>expect(hotelRefund(100,"USD",[{tag:"NRFN",rules:[]},{tag:"RFN",rules:[]}])).toBeNull());
 it("zero placeholder is not proof of no refund",()=>{const r=cancellationOutcome({booking:{status:"CANCELLED_WITH_CHARGES",cancellation:{refund_amount:0,cancellation_fee:0,currency:"JOD"}}},paid,initialDetails(null),"flights");expect(r.paymentStatus).toBe("REFUND_PENDING");expect(r.details.final?.refund).toBeNull();expect(r.details.refundOutcomeConfirmedAt).toBeNull()});
 it("confirmed amount is not settlement",()=>{const r=cancellationOutcome({status:"CANCELLED",refund_amount:80,cancellation_fee:20,currency:"JOD",destination:"original_payment"},paid,initialDetails(null),"flights");expect(r.paymentStatus).toBe("REFUND_PENDING");expect(r.details.final?.refund?.amount).toBe(80);expect(cancellationOutcome({status:"CANCELLED",refund_amount:0,cancellation_fee:0,currency:"JOD"},paid,r.details,"flights").details.final?.refund?.amount).toBe(80)});
 it("accepts a final reported zero refund with an explicit positive fee",()=>expect(cancellationOutcome({status:"CANCELLED",refund_amount:0,cancellation_fee:100,currency:"JOD"},paid,initialDetails(null),"flights").paymentStatus).toBe("NO_REFUND"));
 it("pending provider status ignores provisional amounts",()=>expect(cancellationOutcome({status:"CONFIRMED",refund_amount:0,currency:"JOD"},paid,initialDetails(null),"flights").status).toBe("CANCEL_PENDING"));
});
let client:PGlite;
beforeAll(async()=>{client=new PGlite();await client.exec(readFileSync("migrations/0001_init.sql","utf8"));await client.exec(readFileSync("migrations/0004_cancellations.sql","utf8"));mock.db=drizzle(client,{schema})},30000);
afterAll(async()=>{await client.close()});
async function booking(){const id=randomUUID();const [b]=await mock.db.insert(schema.bookings).values({id,owner:id,emailHash:id,offerKey:id,kind:"flights",status:"CONFIRMED",paymentStatus:"CONFIRMED",price:"100",currency:"JOD",markup:"0",providerId:id,summary:{}}).returning();return b}
describe("atomic cancellation workflow",()=>{
 it("a changed quote needs new consent and never cancels",async()=>{mock.provider.mockReset();let calls=0;mock.provider.mockImplementation(async(path:string)=>path.endsWith("/cancellations")?{data:[++calls===1?quote():quote(70,30)]}:{data:{booking:{paymentStatus:"completed",payment:{amount:100,currency:"JOD"}}}});const b=await booking(),q=await quoteCancellation(b),r=await requestCancellation(b,q.token);expect(r.quoteChanged).toBe(true);expect(mock.provider.mock.calls.filter(c=>c[0].endsWith("/cancellations"))).toHaveLength(2);expect(mock.provider.mock.calls.every(c=>!c[2]?.method)).toBe(true)});
 it("concurrent confirmation calls provider cancellation only once",async()=>{mock.provider.mockReset();mock.provider.mockImplementation(async(_path,_body,opts)=>opts?.method==="POST"?{data:{status:"CANCELLED",refund_amount:80,cancellation_fee:20,currency:"JOD",destination:"original_payment"}}:{data:[quote()]});const b=await booking(),q=await quoteCancellation(b);await Promise.all([requestCancellation(b,q.token),requestCancellation(b,q.token)]);expect(mock.provider.mock.calls.filter(c=>c[2]?.method==="POST")).toHaveLength(1);const [row]=await client.query<any>("SELECT status,payment_status,refund FROM bookings WHERE id=$1",[b.id]).then(x=>x.rows);expect(row.status).toBe("CANCELLED");expect(row.payment_status).toBe("REFUND_PENDING")});
 it("ambiguous response never retries POST",async()=>{mock.provider.mockReset();mock.provider.mockImplementation(async(_path,_body,opts)=>{if(opts?.method==="POST")throw Error("timeout");return {data:[quote()]}});const b=await booking(),q=await quoteCancellation(b);const result=await requestCancellation(b,q.token);expect(result.booking?.status).toBe("CANCEL_PENDING");await requestCancellation(result.booking!,q.token);expect(mock.provider.mock.calls.filter(c=>c[2]?.method==="POST")).toHaveLength(1);await client.query("UPDATE bookings SET cancellation_check_at=now()-interval '1 second' WHERE id=$1",[b.id]);mock.provider.mockResolvedValue({data:{booking:{status:"CANCELLED",cancellation:{refund_amount:80,cancellation_fee:20,currency:"JOD",destination:"original_payment"}}}});const r=await reconcileCancellation(result.booking!);expect(r.paymentStatus).toBe("REFUND_PENDING")});
});

describe("supplier financial reconciliation",()=>{
 const price={amount:176.10,currency:"USD"};
 const raw={booking:{status:"CANCELLED",paymentStatus:"completed",payment:{amount:167.08,currency:"USD"},pricing:{currency:"USD",totalAmount:176.10,baggageAmount:38.09},cancellation:{refund_amount:16.12,cancellation_fee:112.88,currency:"USD",destination:"original_payment"}}};
 it("explains the observed sandbox difference without inventing a fee",()=>{
  const f=readFlightFinancials(raw,"USD")!;
  expect(f).toEqual({captured:{amount:167.08,currency:"USD"},baggage:{amount:38.09,currency:"USD"},total:price});
  const result=cancellationOutcome(raw,price,initialDetails(null),"flights");
  expect(result.paymentStatus).toBe("REFUND_PENDING");
  expect(result.details.accountingReview).toBe(true);expect(result.details.refundOutcomeConfirmedAt).toBeTruthy();
  expect(result.details.financials).toEqual(f);
  expect(result.details.refundIssuedAt).toBeNull();
  const b=refundBalance(price,result.details.final?.refund,result.details.final?.penalty,f);
  expect(b.bookingDifference?.amount).toBe(9.02);expect(b.difference?.amount).toBe(150.96);expect(b.unallocated?.amount).toBe(38.08);expect(b.inconsistent).toBe(false);
 });
 it("does not substitute booking price for capture, or accept pending, negative or mismatched amounts",()=>{
  expect(readFlightFinancials({paymentStatus:"pending",payment:{amount:10,currency:"USD"}},"USD")).toBeUndefined();
  expect(readFlightFinancials({paymentStatus:"completed",payment:{amount:10,currency:"JOD"}},"USD")).toBeUndefined();
  expect(readFlightFinancials({paymentStatus:"completed",payment:{amount:-1,currency:"USD"}},"USD")).toBeUndefined();
  const b=refundBalance(price,{amount:16.12,currency:"USD"},{amount:112.88,currency:"USD"});
  expect(b.captured).toBeNull();expect(b.unallocated?.amount).toBe(47.10);
 });
 it("reconsents when provider capture changes",()=>{
  const a=flightQuote([quote()],paid,Date.now(),{captured:paid})!;
  const b=flightQuote([quote()],paid,Date.now(),{captured:{amount:99,currency:"JOD"}})!;
  expect(sameQuote(a,b)).toBe(false);
 });
 it("flags amounts that fail reconciliation and never claims money issued",()=>{
  const x={...raw.booking,cancellation:{...raw.booking.cancellation,refund_amount:100}};
  const r=cancellationOutcome({booking:x},price,initialDetails(null),"flights");
  expect(r.paymentStatus).toBe("REFUND_PENDING");expect(r.details.accountingReview).toBe(true);expect(r.details.refundIssuedAt).toBeNull();
 });
});

describe("automatic refund checks and corrected outcomes",()=>{
 it("scheduled read updates due sandbox booking without an additional cancellation or charge",async()=>{
  mock.provider.mockReset();
  const b=await booking(),q=flightQuote([quote(80,20)],paid)!;
  const previous=cancellationOutcome({status:"CANCELLED",refund_amount:80,cancellation_fee:20,currency:"JOD",destination:"original_payment"},paid,initialDetails(q),"flights").details;
  await client.query("UPDATE bookings SET status='CANCELLED',payment_status='REFUND_PENDING',refund=80,refund_currency='JOD',cancellation_details=$2,cancellation_check_at=now()-interval '1 second' WHERE id=$1",[b.id,JSON.stringify(previous)]);
  mock.provider.mockResolvedValue({data:{booking:{status:"CANCELLED",paymentStatus:"completed",payment:{amount:100,currency:"JOD"},cancellation:{refund_amount:70,cancellation_fee:30,currency:"JOD",destination:"original_payment"}}}});
  await reconcileDueCancellations();
  const row=(await client.query<any>("SELECT status,payment_status,refund,cancellation_details FROM bookings WHERE id=$1",[b.id])).rows[0];
  expect(row.payment_status).toBe("REFUND_PENDING");expect(Number(row.refund)).toBe(70);expect(row.cancellation_details.refundRevision).toBe(1);expect(row.cancellation_details.refundIssuedAt).toBeNull();
  expect(mock.provider.mock.calls.every(c=>!c[2]?.method)).toBe(true);
 });
 it("authenticated cancellation update can reopen a prior no-refund decision",async()=>{
  mock.provider.mockReset();
  const b=await booking(),q=flightQuote([quote(0,100)],paid)!;
  const previous=cancellationOutcome({status:"CANCELLED",refund_amount:0,cancellation_fee:100,currency:"JOD",destination:"original_payment"},paid,initialDetails(q),"flights").details;
  await client.query("UPDATE bookings SET status='CANCELLED',payment_status='NO_REFUND',refund=0,refund_currency='JOD',cancellation_details=$2,cancellation_check_at=now()+interval '30 minutes' WHERE id=$1",[b.id,JSON.stringify(previous)]);
  const [row]=await mock.db.select().from(schema.bookings).where((await import("drizzle-orm")).eq(schema.bookings.id,b.id));
  mock.provider.mockResolvedValue({data:{status:"CANCELLED",refund_amount:20,cancellation_fee:80,currency:"JOD",destination:"original_payment"}});
  const result=await reconcileCancellation(row,true);
  expect(result.paymentStatus).toBe("REFUND_PENDING");expect(result.cancellationDetails?.refundRevision).toBe(1);expect(result.cancellationDetails?.refundIssuedAt).toBeNull();
  expect(mock.provider).toHaveBeenCalledTimes(1);
 });
 it("repeated identical provider checks do not increment the revision",()=>{
  const data={status:"CANCELLED",refund_amount:80,cancellation_fee:20,currency:"JOD",destination:"original_payment"};
  const a=cancellationOutcome(data,paid,initialDetails(null),"flights");
  const b=cancellationOutcome({...data,refund_amount:70,cancellation_fee:30},paid,a.details,"flights");
  expect(b.details.refundRevision).toBe(1);
  expect(cancellationOutcome({...data,refund_amount:70,cancellation_fee:30},paid,b.details,"flights").details.refundRevision).toBe(1);
 });
});

it("keeps the Sandbox quote intact and flags a one-cent discrepancy for review",()=>{
 const total={amount:138.01,currency:"USD"},financials={captured:{amount:128.99,currency:"USD"}};
 const q=flightQuote([{...quote(),refund:{display:{...total,amount:16.12}},penalty:{display:{...total,amount:112.88}}}],total,Date.now(),financials);
 expect(q?.eligibility).toBe("partial");
 expect(q?.penalty?.amount).toBe(112.88);
 const result=cancellationOutcome({status:"CANCELLED_WITH_CHARGES",refund_amount:16.12,cancellation_fee:112.88,currency:"USD",destination:"original_payment"},total,initialDetails(q),"flights");
 expect(result.paymentStatus).toBe("REFUND_PENDING");expect(result.details.accountingReview).toBe(true);
 expect(result.details.refundIssuedAt).toBeNull();
});
it("requires reported hotel refund, date, matching currency and positive amount",()=>{
 const record={status:"CANCELLED",refund_amount:75,paymentStatus:"refunded",refundedAt:"2026-12-29T11:00:00Z",amountRefunded:75,currency:"JOD"};
 const result=(overrides:object)=>cancellationOutcome({...record,...overrides},paid,initialDetails(null),"hotels");
 expect(result({}).paymentStatus).toBe("REFUND_ISSUED");
 for(const bad of [{currency:"USD"},{refundedAt:null},{amountRefunded:0},{paymentStatus:"succeeded"}])expect(result(bad).paymentStatus).not.toBe("REFUND_ISSUED");
});
it("does not price missing amounts, percentage rules or ambiguous local times",()=>{
 expect(flightQuote([{...quote(0,100),refund:null}],paid)).toBeNull();
 const rule={amount:20,currency:"JOD",cancelTime:"2025-01-01 10:00:00"};
 for(const rules of [[],[{...rule,type:"percent"}],[{...rule,timezone:"Asia/Amman"}],[{...rule,amount:200}]]){
  expect(hotelRefund(100,"JOD",[{tag:"RFN",rules}])).toBeNull();
 }
});

it("never learns an 80 USD entitlement from repeated transfers of 60 USD",()=>{
 const price={amount:100,currency:"USD"};
 const original={status:"CANCELLED",refund_amount:80,cancellation_fee:20,currency:"USD"};
 let state=cancellationOutcome(original,price,initialDetails(null),"hotels");
 const transfer={status:"CANCELLED",currency:"USD",paymentStatus:"refunded",amountRefunded:60,refundedAt:"2025-01-01T10:00:00Z"};
 for(let i=0;i<4;i++){
  state=cancellationOutcome(transfer,price,state.details,"hotels");
  expect(state.paymentStatus).toBe("REFUND_REVIEW");
  expect(state.details.final?.refund?.amount).toBe(80);
  expect(state.details.transferred?.amount).toBe(60);
  expect(state.details.refundIssuedAt).toBeNull();
 }
 expect(cancellationOutcome({...transfer,amountRefunded:80},price,state.details,"hotels").paymentStatus).toBe("REFUND_ISSUED");
});

it.each([100,80,0])("requires an independent entitlement for %s USD",amount=>{
 const price={amount:100,currency:"USD"};
 const base={status:"CANCELLED",currency:"USD"};
 const due=cancellationOutcome({...base,refund_amount:amount,cancellation_fee:100-amount},price,initialDetails(null),"hotels");
 const transfer={...base,paymentStatus:"refunded",amountRefunded:amount,refundedAt:"2025-01-01T10:00:00Z"};
 expect(due.paymentStatus).toBe(amount?"REFUND_PENDING":"NO_REFUND");
 expect(cancellationOutcome(transfer,price,initialDetails(null),"hotels").paymentStatus).toBe("REFUND_REVIEW");
 if(amount)expect(cancellationOutcome(transfer,price,due.details,"hotels").paymentStatus).toBe("REFUND_ISSUED");
 for(const bad of [{currency:"EUR"},{amountRefunded:amount+0.001},{refundedAt:"invalid"}]){
  const check=cancellationOutcome({...transfer,...bad},price,due.details,"hotels");
  expect(check.paymentStatus).toBe("REFUND_REVIEW");
  expect(check.details.final?.refund?.amount).toBe(amount);
 }
});

it("rechecks a hotel refund webhook against cumulative GET evidence and deduplicates delivery",async()=>{
 const {cancellationWebhook}=await import("../src/server/booking/webhook");
 const token=randomUUID(),event_id=randomUUID(),b=await booking();
 const base={bookingId:b.id,status:"CANCELLED",currency:"JOD"};
 const due=cancellationOutcome({...base,refund_amount:80,cancellation_fee:20},paid,initialDetails(null),"hotels");
 await client.query("UPDATE bookings SET kind='hotels',status='CANCELLED',payment_status='REFUND_PENDING',refund=80,refund_currency='JOD',cancellation_details=$2 WHERE id=$1",[b.id,JSON.stringify(due.details)]);
 const event={event_id,event_name:"booking.refund",sandbox:true,request:JSON.stringify({bookingId:b.id}),response:JSON.stringify({...base,refund_amount:80})};
 const send=()=>cancellationWebhook(new Request("https://example.test/api/nuitee-webhook",{method:"POST",headers:{authorization:token},body:JSON.stringify(event)}));
 const read=async()=> (await client.query<any>("SELECT payment_status,refund,cancellation_details FROM bookings WHERE id=$1",[b.id])).rows[0];
 mock.provider.mockReset();
 vi.stubEnv("NUITEE_WEBHOOK_TOKEN",token);
 try{
  for(const amountRefunded of [60,60,80]){
   mock.provider.mockResolvedValueOnce({data:{...base,paymentStatus:"refunded",amountRefunded,refundedAt:"2025-01-01T10:00:00Z"}});
   if(amountRefunded===60)await expect(send()).rejects.toMatchObject({status:503});
   else await expect(send()).resolves.toEqual({ok:true});
   const row=await read();
   expect(Number(row.refund)).toBe(80);
   expect(row.cancellation_details.transferred.amount).toBe(amountRefunded);
   expect(row.payment_status).toBe(amountRefunded===80?"REFUND_ISSUED":"REFUND_REVIEW");
  }
  await expect(send()).resolves.toEqual({ok:true});
  expect(mock.provider).toHaveBeenCalledTimes(3);
  expect(mock.provider.mock.calls.every(([path,body,options])=>path==="/bookings/"+b.id&&!body&&options.bookingHost&&!options.method)).toBe(true);
 }finally{vi.unstubAllEnvs()}
});

it("keeps conflicting hotel fees and unresolved differences under review",()=>{
 const record={status:"CANCELLED",currency:"JOD",refund_amount:80,cancellation_fee:20};
 const due=cancellationOutcome(record,paid,initialDetails(null),"hotels");
 const transfer={...record,paymentStatus:"refunded",amountRefunded:80,refundedAt:"2025-01-01T10:00:00Z"};
 for(const cancellation_fee of [10,30]){
  const conflict=cancellationOutcome({...transfer,cancellation_fee},paid,due.details,"hotels");
  expect(conflict.paymentStatus).toBe("REFUND_REVIEW");
  expect(conflict.details.final?.penalty?.amount).toBe(20);
  expect(cancellationOutcome(transfer,paid,conflict.details,"hotels").paymentStatus).toBe("REFUND_REVIEW");
 }
});

it("requires explicit matching transfer evidence for a cancelled flight",()=>{
 const raw={bookingId:"flight-id",status:"CANCELLED",currency:"USD",refund_amount:16.05,cancellation_fee:112.42,destination:"original_payment"};
 const paid={amount:128.47,currency:"USD"};
 const request=initialDetails(null,"2026-12-30T14:38:55Z");
 const now="2026-12-30T15:00:00Z";
 const due=cancellationOutcome(raw,paid,request,"flights",now);
 expect(due.paymentStatus).toBe("REFUND_PENDING");
 const confirmed={...raw,paymentStatus:"refunded",amountRefunded:16.05,refundedAt:"2026-12-30T14:45:00Z"};
 expect(cancellationOutcome(confirmed,paid,due.details,"flights",now).paymentStatus).toBe("REFUND_ISSUED");
 for(const bad of [{amountRefunded:16},{currency:"EUR"},{bookingId:null},{refundedAt:"2026-12-30T14:00:00Z"},{refundedAt:"2027-01-01T00:00:00Z"}]){
  expect(cancellationOutcome({...confirmed,...bad},paid,due.details,"flights",now).paymentStatus).toBe("REFUND_REVIEW");
 }
 expect(cancellationOutcome(raw,paid,due.details,"flights","2027-01-07T15:00:00Z").paymentStatus).toBe("REFUND_PENDING");
});

it("accepts a freshly fetched quote with omitted expiry for a short local window",()=>{const {expiresAt,...fresh}=quote();const now=Date.now();expect(flightQuote([fresh],paid,now)?.expiresAt).toBe(now+60000);expect(flightQuote([{...fresh,expiresAt:"invalid"}],paid,now)).toBeNull();});

describe("phase 2 financial observation and external cancellation",()=>{
 it("tracks only changed financial observations and never repeats a cancellation",async()=>{
  mock.provider.mockReset();
  const b=await booking();
  mock.provider.mockImplementation(async(p:string,_body:any,opts:any)=>opts?.method==="POST"?{data:{status:"CANCELLED",refund_amount:80,cancellation_fee:20,currency:"JOD",destination:"original_payment"}}:p.endsWith("/cancellations")?{data:[quote()]}:{data:{bookingId:b.providerId,status:"CONFIRMED"}});
  const q=await quoteCancellation(b),r=await requestCancellation(b,q.token);
  expect(r.booking?.cancellationDetails?.history?.map(h=>h.source)).toEqual(["customer_consent","cancel_response"]);
  const read=async()=>{await client.query("UPDATE bookings SET cancellation_check_at=now()-interval '1 second' WHERE id=$1",[b.id]);const [x]=await mock.db.select().from(schema.bookings).where((await import("drizzle-orm")).eq(schema.bookings.id,b.id));return reconcileCancellation(x)};
  mock.provider.mockResolvedValue({data:{bookingId:b.providerId,status:"CANCELLED",refund_amount:70,cancellation_fee:30,currency:"JOD",destination:"original_payment"}});
  const changed=await read(),same=await read();
  expect(changed.cancellationDetails?.history?.map(h=>h.refund?.amount??null)).toEqual([null,80,70]);
  expect(same.cancellationDetails?.history).toHaveLength(3);
  expect(mock.provider.mock.calls.filter(c=>c[2]?.method==="POST")).toHaveLength(1);
 });
 it("accepts a cancellation performed by the provider only after a matching confirmed GET",async()=>{
  const {reconcileExternalCancellation}=await import("../src/server/booking/cancellation");
  const b=await booking();mock.provider.mockReset();
  mock.provider.mockResolvedValueOnce({data:{bookingId:"different",status:"CANCELLED"}});await expect(reconcileExternalCancellation(b)).rejects.toMatchObject({status:502});
  mock.provider.mockResolvedValueOnce({data:[{bookingId:b.providerId,status:"CANCELLED"},{bookingId:b.providerId,status:"CANCELLED"}]});await expect(reconcileExternalCancellation(b)).rejects.toMatchObject({status:502});
  mock.provider.mockResolvedValueOnce({data:{bookingId:b.providerId,status:"CONFIRMED"}});expect((await reconcileExternalCancellation(b)).status).toBe("CONFIRMED");
  mock.provider.mockResolvedValueOnce({data:{bookingId:b.providerId,status:"CANCELLED",refund_amount:80,cancellation_fee:20,currency:"JOD",destination:"original_payment"}});
  const result=await reconcileExternalCancellation(b);
  expect(result.status).toBe("CANCELLED");expect(result.paymentStatus).toBe("REFUND_PENDING");expect(result.cancellationDetails?.requestedAt).toBeNull();expect(result.cancellationDetails?.history?.[0]?.source).toBe("provider_read");
  expect(mock.provider.mock.calls.every(c=>!c[2]?.method)).toBe(true);
 });
 it("never confirms issuance with a malformed fractional provider entitlement",()=>{
  const raw={status:"CANCELLED",refund_amount:80,cancellation_fee:20,destination:"original_payment",currency:"JOD"};
  const a=cancellationOutcome(raw,paid,initialDetails(null),"hotels");
  const r=cancellationOutcome({...raw,refund_amount:80.0001,amountRefunded:80,paymentStatus:"refunded",refundedAt:"2026-12-29T11:00:00Z"},paid,a.details,"hotels");
  expect(r.paymentStatus).toBe("REFUND_REVIEW");expect(r.details.final?.refund?.amount).toBe(80);expect(r.details.refundIssuedAt).toBeNull();
 });
});


describe("original booking margin reconciliation",()=>{
 const now="2027-01-02T00:00:00Z",requested="2027-01-01T23:00:00Z";
 const net={amount:155.44,currency:"USD"};
 const money=(amount:number)=>({amount,currency:"USD"});
 const raw={bookingId:"test",status:"CANCELLED_WITH_CHARGES",paymentStatus:"completed",payment:net,currency:"USD",cancellation:{refund_amount:19.43,cancellation_fee:136.01,currency:"USD",destination:"original_payment"}};
 it.each([0,5,7,15,20,12.5,50])("recognises the original %s%% rate without hiding discrepancies",percent=>{
  const booked=money(Math.round(15544*(1+percent/100))/100),financials={captured:net};
  const b=refundBalance(booked,money(19.43),money(136.01),financials,percent);
  expect(b.retainedMargin?.amount).toBe(Math.round((booked.amount-net.amount)*100)/100);
  expect(b.unexplainedBookingDifference?.amount).toBe(0);
  expect(b.unallocated).toBeNull();
  const outcome=cancellationOutcome(raw,booked,initialDetails(null,requested),"flights",now,percent);
  expect(outcome.paymentStatus).toBe("REFUND_PENDING");expect(outcome.details.attention).toBeNull();
  expect(outcome.details.refundIssuedAt).toBeNull();
  const settled=cancellationOutcome({...raw,paymentStatus:"refunded",amountRefunded:19.43,refundedAt:"2027-01-01T23:30:00Z"},booked,outcome.details,"flights",now,percent);
  expect(settled.paymentStatus).toBe("REFUND_ISSUED");
  expect(cancellationOutcome({...raw,cancellation:{...raw.cancellation,cancellation_fee:136}},booked,outcome.details,"flights",now,percent).details.accountingReview).toBe(true);
  expect(cancellationOutcome(raw,money(booked.amount+0.01),outcome.details,"flights",now,percent).details.accountingReview).toBe(true);
 });
 it("reconciles AV5W5B without pretending the transfer occurred",()=>{
  const result=cancellationOutcome(raw,money(166.32),{...initialDetails(null,requested),attention:"financial_discrepancy"},"flights",now,7);
  expect(result.paymentStatus).toBe("REFUND_PENDING");expect(result.details.final?.refund?.amount).toBe(19.43);
  expect(result.details.transferred).toBeNull();expect(result.details.refundIssuedAt).toBeNull();
  expect(cancellationOutcome(raw,money(166.32),result.details,"flights",now,15).details.accountingReview).toBe(true);
 });
 it("never counts an unexplained difference as a margin, even when captured is above the booking",()=>{
  for(const percent of [undefined,0,15,NaN])expect(refundBalance(money(166.32),money(19.43),money(136.01),{captured:net},percent).unexplainedBookingDifference?.amount).toBe(10.88);
  expect(refundBalance(money(150),money(19.43),money(136.01),{captured:net},7).unexplainedBookingDifference?.amount).toBe(5.44);
 });
 it("does not describe a provider full refund as a customer full refund when margin is retained",()=>{
  const q=flightQuote([{...quote(),refund:{display:net},penalty:{display:money(0)}}],money(166.32),Date.now(),{captured:net},7);
  expect(q?.eligibility).toBe("partial");expect(q?.refund.amount).toBe(155.44);
 });
 it("uses the historical row markup during automatic reconciliation",async()=>{
  mock.provider.mockReset();
  const b=await booking();
  await client.query("UPDATE bookings SET price=166.32,currency='USD',markup=7,status='CANCELLED',payment_status='REFUND_REVIEW',cancellation_details=$2,cancellation_check_at=now()-interval '1 second' WHERE id=$1",[b.id,JSON.stringify({...initialDetails(null,new Date().toISOString()),attention:"financial_discrepancy"})]);
  const [row]=await mock.db.select().from(schema.bookings).where((await import("drizzle-orm")).eq(schema.bookings.id,b.id));
  mock.provider.mockResolvedValue({data:{...raw,bookingId:b.providerId}});
  const r=await reconcileCancellation(row);
  expect(r.paymentStatus).toBe("REFUND_PENDING");expect(Number(r.refund)).toBe(19.43);expect(r.cancellationDetails?.refundIssuedAt).toBeNull();
  expect(mock.provider.mock.calls.every(c=>!c[2]?.method)).toBe(true);
 });
});


describe("documented Nuitée flight cancellation outcome",()=>{
 const now="2027-01-02T00:30:00Z",requested="2027-01-01T23:58:09Z";
 const booked={amount:136.38,currency:"USD"},money=(amount:number)=>({amount,currency:"USD"}),captured=money(127.46);
 const request=initialDetails(null,requested);
 const raw={bookingId:"test",status:"CANCELLED_WITH_CHARGES",paymentStatus:"completed",payment:captured,currency:"USD",cancellation:{refund_amount:15.92,cancellation_fee:111.54,currency:"USD",destination:"original_payment"}};
 it("distinguishes final outcome, zero placeholder, and independent transfer evidence for 4Z5K4N",()=>{
  const pending=cancellationOutcome({status:"CONFIRMED",cancelIntentAt:requested,cancellation:{refund_amount:0,cancellation_fee:0,currency:"USD"}},booked,request,"flights",now,7);
  expect(pending.status).toBe("CANCEL_PENDING");expect(pending.details.refundOutcomeConfirmedAt).toBeFalsy();
  const placeholder=cancellationOutcome({...raw,cancellation:{...raw.cancellation,refund_amount:0,cancellation_fee:0}},booked,pending.details,"flights",now,7);
  expect(placeholder.paymentStatus).toBe("REFUND_PENDING");expect(placeholder.details.final?.refund).toBeNull();
  const result=cancellationOutcome(raw,booked,placeholder.details,"flights",now,7);
  expect(result.details.refundOutcomeConfirmedAt).toBe(now);expect(result.details.refundIssuedAt).toBeNull();
  expect(result.details.platformFee).toEqual(money(8.92));expect(result.details.final?.refund).toEqual(money(15.92));
  expect(result.paymentStatus).toBe("REFUND_PENDING");expect(result.details.transferred).toBeNull();
  const afterWeek=cancellationOutcome(raw,booked,result.details,"flights","2027-01-12T00:30:00Z",7);
  expect(afterWeek.paymentStatus).toBe("REFUND_PENDING");expect(afterWeek.details.refundOutcomeConfirmedAt).toBe(now);
 });
 it("accepts a selling-side refund that includes the platform margin without subtracting it again",()=>{
  const full={...raw,status:"CANCELLED",cancellation:{...raw.cancellation,refund_amount:136.38,cancellation_fee:0}};
  const result=cancellationOutcome(full,booked,request,"flights",now,7);
  expect(result.paymentStatus).toBe("REFUND_PENDING");expect(result.details.final?.refund).toEqual(booked);
  expect(result.details.platformFee).toBeNull();expect(result.details.refundOutcomeConfirmedAt).toBe(now);
  const q=flightQuote([{...quote(),refund:{display:booked},penalty:{display:money(0)}}],booked,Date.now(),{captured},7);
  expect(q?.eligibility).toBe("full");expect(q?.platformFee).toBeNull();
 });
 it("accepts heuristic quotes as estimates and rejects unknown confidence",()=>{
  const q={...quote(),refund:{display:money(15.92)},penalty:{display:money(111.54)}};
  expect(flightQuote([{...q,confidence:"heuristic"}],booked,Date.now(),{captured},7)?.confidence).toBe("heuristic");
  expect(flightQuote([{...q,confidence:"unknown"}],booked,Date.now(),{captured},7)).toBeNull();
  expect(flightQuote([q],booked,Date.now(),{captured},7)?.platformFee).toEqual(money(8.92));
 });
 it("handles all documented destinations without representing non-card settlement as a card refund",()=>{
  for(const destination of ["agency_deposit","voucher","bsp_settlement","manual","unknown"]){
   const r=cancellationOutcome({...raw,cancellation:{...raw.cancellation,destination}},booked,request,"flights",now,7);
   expect(r.details.final?.destination).toBe(destination);expect(r.details.refundIssuedAt).toBeNull();
   expect(r.paymentStatus).toBe("REFUND_REVIEW");expect(r.details.refundOutcomeConfirmedAt).toBe(now);
  }
 });
 it("preserves previous transfer evidence only while the documented outcome agrees; corrections require verification",()=>{
  const due=cancellationOutcome(raw,booked,request,"flights",now,7);
  const explicit={...raw,paymentStatus:"refunded",amountRefunded:15.92,refundedAt:"2027-01-02T00:05:00Z"};
  const issued=cancellationOutcome(explicit,booked,due.details,"flights",now,7);
  expect(issued.paymentStatus).toBe("REFUND_ISSUED");
  expect(cancellationOutcome(raw,booked,issued.details,"flights",now,7).paymentStatus).toBe("REFUND_ISSUED");
  const correction=cancellationOutcome({...raw,cancellation:{...raw.cancellation,refund_amount:10,cancellation_fee:117.46}},booked,issued.details,"flights",now,7);
  expect(correction.paymentStatus).toBe("REFUND_REVIEW");expect(correction.details.final?.refund?.amount).toBe(10);expect(correction.details.refundIssuedAt).toBeNull();
 });
});


describe("authoritative cancellation and independent accounting",()=>{
 const money=(amount:number)=>({amount,currency:"USD"});
 const raw={bookingId:"test",status:"CANCELLED_WITH_CHARGES",paymentStatus:"completed",payment:money(148.97),pricing:{currency:"USD",subtotal:136.38,totalAmount:157.88,baggageAmount:21.51,servicesAmount:21.51},cancellation:{refund_amount:15.92,cancellation_fee:111.54,currency:"USD",destination:"original_payment",refund_type:"partial"}};
 it("preserves the actual SE5Q08 outcome despite ancillary and rounding differences",()=>{
  const r=cancellationOutcome(raw,money(157.88),initialDetails(null),"flights",undefined,7);
  expect(r.paymentStatus).toBe("REFUND_PENDING");expect(r.details.refundOutcomeConfirmedAt).toBeTruthy();
  expect(r.details.final?.refund).toEqual(money(15.92));expect(r.details.final?.penalty).toEqual(money(111.54));
  expect(r.details.accountingReview).toBe(true);expect(r.details.unitemizedDifference).toEqual(money(30.42));expect(r.details.originalServices?.baggage).toEqual(money(21.51));expect(r.details.platformFee).toBeNull();
  expect(r.details.refundIssuedAt).toBeNull();
 });
 it("accepts provider-determined refund of seats and baggage without treating original service prices as retained",()=>{
  const r=cancellationOutcome({...raw,pricing:{...raw.pricing,baggageAmount:10,seatsAmount:11.51},cancellation:{...raw.cancellation,refund_amount:157.88,cancellation_fee:0}},money(157.88),initialDetails(null),"flights",undefined,7);
  expect(r.details.final?.refund).toEqual(money(157.88));expect(r.details.originalServices?.seats).toEqual(money(11.51));expect(r.details.unitemizedDifference).toBeNull();expect(r.details.platformFee).toBeNull();expect(r.details.refundOutcomeConfirmedAt).toBeTruthy();
 });
 it("preserves a final provider amount greater than the local total for internal review",()=>{
  const r=cancellationOutcome({...raw,cancellation:{...raw.cancellation,refund_amount:160,cancellation_fee:0}},money(157.88),initialDetails(null),"flights",undefined,7);
  expect(r.details.final?.refund).toEqual(money(160));expect(r.details.accountingReview).toBe(true);expect(r.details.refundOutcomeConfirmedAt).toBeTruthy();expect(r.details.refundIssuedAt).toBeNull();
 });
 it("accepts an explicit provider zero refund without requiring charges to equal the total",()=>{
  const r=cancellationOutcome({...raw,cancellation:{...raw.cancellation,refund_amount:0,refund_type:"none"}},money(157.88),initialDetails(null),"flights",undefined,7);
  expect(r.paymentStatus).toBe("NO_REFUND");expect(r.details.accountingReview).toBe(true);expect(r.details.refundOutcomeConfirmedAt).toBeTruthy();
 });
 it("does not finalize an HTTP 202 cancellation even with a provisional cancelled body",async()=>{
  mock.provider.mockReset();mock.provider.mockImplementation(async(_path,_body,opts)=>opts?.method==="POST"?{cancellationHttpStatus:202,data:{status:"CANCELLED",refund_amount:80,cancellation_fee:20,currency:"JOD",destination:"original_payment"}}:{data:[quote()]});
  const b=await booking(),q=await quoteCancellation(b),r=await requestCancellation(b,q.token);
  expect(r.booking?.status).toBe("CANCEL_PENDING");expect(r.booking?.cancellationDetails?.refundOutcomeConfirmedAt).toBeFalsy();expect(mock.provider.mock.calls.filter(c=>c[2]?.method==="POST")).toHaveLength(1);
 });
});
