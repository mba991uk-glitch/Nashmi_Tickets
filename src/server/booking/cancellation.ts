import {readFlightFinancials} from "./refund-financials";
import type {OfferSummary} from "../providers/nuitee/types";
import {randomUUID} from "node:crypto";
import {and,eq,or,isNull,lte,gt,inArray,notInArray,sql,asc} from "drizzle-orm";
import {db} from "@/database/db";
import {bookings,bookingEvents,cancellationQuotes} from "@/database/schema";
import {config} from "@/config/env";
import {AppError} from "../errors";
import {hash,equalSecret} from "../security/session";
import {provider} from "../providers/nuitee/client";
import {flightQuote,hotelRefund,makeQuote,sameQuote,initialDetails,cancellationOutcome,recordRefundObservation,verifiedTransfer,type RefundObservation,type Quote} from "./cancellation-model";
import {notifyCancellation} from "../email/cancellation";
import {round} from "../pricing/money";
type Row=typeof bookings.$inferSelect;
const paid=(b:Row)=>({amount:Number(b.price),currency:b.currency});
const path=(b:Row)=>(b.kind==="flights"?"/flights/bookings/":"/bookings/")+encodeURIComponent(b.providerId!);
const data=(r:any)=>{
 const x=r?.data;
 if(Array.isArray(x)){if(x.length!==1||!x[0]||typeof x[0]!=="object")throw new AppError("PROVIDER_UNAVAILABLE",502);return x[0]}
 if(!x||typeof x!=="object")throw new AppError("PROVIDER_UNAVAILABLE",502);
 return x;
};
const eligible=(b:Row)=>b.status==="CONFIRMED"&&b.paymentStatus==="CONFIRMED"&&!!b.providerId;
async function readQuote(b:Row):Promise<Quote>{
 let quote:Quote|null;
 if(b.kind==="flights"){
  const stored=(b.summary as OfferSummary).financials;
  // Read the latest captured-payment evidence; never infer it from the booking total.
  const booking=await provider(path(b)).then(data).catch(()=>null);
  const financials=readFlightFinancials(booking,b.currency,stored);
  const response=(await provider(path(b)+"/cancellations")).data;
  quote=flightQuote(response,paid(b),Date.now(),financials,Number(b.markup));
  if(!quote){
   // Diagnostics contain only structural checks, never passenger or card data.
   const x=Array.isArray(response)&&response.length===1?response[0]:null;
   console.warn("flight_quote_unavailable",JSON.stringify({
    count:Array.isArray(response)?response.length:null,
    confidenceValid:["confirmed","estimated","heuristic"].includes(x?.confidence),
    expiryValid:Number.isFinite(Date.parse(x?.expiresAt))&&Date.parse(x?.expiresAt)>Date.now(),
    refundAmountPresent:typeof x?.refund?.display?.amount==="number",
    refundCurrencyMatches:x?.refund?.display?.currency===b.currency,
    refundExceedsCaptured:typeof x?.refund?.display?.amount==="number"&&!!financials?.captured&&x.refund.display.amount>financials.captured.amount,
    penaltyPresent:x?.penalty?.display!=null
   }));
  }
 }
 else{
  const r=data(await provider(path(b),undefined,{bookingHost:true})),rooms=r?.bookedRooms??r?.rooms??[];
  const p=Array.isArray(rooms)&&rooms.length?rooms.map((x:any)=>{const p=x.cancellationPolicies??x.rate?.cancellationPolicies;return {tag:p?.refundableTag,rules:Array.isArray(p?.cancelPolicyInfos)?p.cancelPolicyInfos.map((r:any)=>({cancelTime:r.cancelTime,amount:r.amount??r.penaltyAmount,currency:r.currency,type:r.type,timezone:r.timezone})):null}}):[];
  const n=hotelRefund(Number(b.price),b.currency,p);
  quote=n===null?null:makeQuote(paid(b),{amount:n,currency:b.currency},{amount:round(Number(b.price)-n,b.currency),currency:b.currency},"estimated","original_payment",Date.now()+180000);
 }
 if(!quote)throw new AppError("QUOTE_UNAVAILABLE",409);
 return quote;
}
async function storeQuote(b:Row,quote:Quote){
 const token=randomUUID(),values={quote,token:hash(token),expiresAt:new Date(quote.expiresAt)};
 await db().insert(cancellationQuotes).values({bookingId:b.id,...values}).onConflictDoUpdate({target:cancellationQuotes.bookingId,set:values});
 return {...quote,token};
}
export async function quoteCancellation(b:Row){if(!eligible(b)||!config().bookingAllowed)throw new AppError("QUOTE_UNAVAILABLE",409);return storeQuote(b,await readQuote(b))}
async function log(b:Row){await db().insert(bookingEvents).values({id:randomUUID(),bookingId:b.id,status:b.status,paymentStatus:b.paymentStatus})}
async function current(id:string){const [b]=await db().select().from(bookings).where(eq(bookings.id,id));return b}
async function notify(b:Row){try{await notifyCancellation(b)}catch{/* notification cannot reverse financial state */}}
async function saveOutcome(b:Row,raw:any,source:RefundObservation["source"]="provider_read"){
 const record=raw?.booking??raw;
 if((record?.bookingId!=null||record?.paymentStatus==="refunded")&&record.bookingId!==b.providerId)throw new AppError("PROVIDER_UNAVAILABLE",502);
 const old=b.cancellationDetails??{...initialDetails(null),confirmedAt:b.status==="CANCELLED"?b.updatedAt.toISOString():null};
 const stored=(b.summary as OfferSummary).financials;
 const result=cancellationOutcome(raw,paid(b),{...old,financials:old.financials??old.quote?.financials??stored},b.kind,new Date().toISOString(),b.kind==="flights"?Number(b.markup):undefined);
 const paymentStatus=result.paymentStatus??b.paymentStatus;
 const details=recordRefundObservation(b.kind==="flights"?{...result.details,sandbox:old.sandbox??config().sandbox}:result.details,result.status,paymentStatus,source,result.details.checkedAt??new Date().toISOString());
 const firstHour=b.kind==="flights"&&result.details.confirmedAt&&Date.now()-Date.parse(result.details.confirmedAt)<3600000;
 const next=result.status==="CANCEL_PENDING"?120000:firstHour?5*60000:30*60000;
 const [updated]=await db().update(bookings).set({status:result.status,paymentStatus,cancellationDetails:details,refund:result.details.final?.refund?String(result.details.final.refund.amount):null,refundCurrency:result.details.final?.refund?.currency??null,cancellationCheckAt:new Date(Date.now()+next),updatedAt:new Date()}).where(and(eq(bookings.id,b.id),eq(bookings.status,b.status),eq(bookings.paymentStatus,b.paymentStatus),b.cancellationCheckAt?eq(bookings.cancellationCheckAt,b.cancellationCheckAt):isNull(bookings.cancellationCheckAt))).returning();
 if(!updated)return current(b.id);
 if(updated.status!==b.status||updated.paymentStatus!==b.paymentStatus)await log(updated);
 await notify(updated);return updated;
}
export async function requestCancellation(b:Row,token:string){
 if(!config().bookingAllowed)throw new AppError("SERVICE_UNAVAILABLE",409);
 if(["CANCEL_PENDING","CANCELLED"].includes(b.status))return {booking:b};
 if(!eligible(b))throw new AppError("QUOTE_UNAVAILABLE",409);
 const [q]=await db().select().from(cancellationQuotes).where(eq(cancellationQuotes.bookingId,b.id));
 if(!q||!equalSecret(q.token,hash(token))||q.expiresAt.getTime()<=Date.now()||!(q.quote as Quote).paid)throw new AppError("QUOTE_UNAVAILABLE",409);
 const fresh=await readQuote(b);
 if(!sameQuote(q.quote as Quote,fresh))return {quoteChanged:true as const,quote:await storeQuote(b,fresh)};
 const lease=new Date(Date.now()+180000);
 const [claimed]=await db().update(bookings).set({status:"CANCEL_PENDING",cancellationDetails:recordRefundObservation(initialDetails(fresh,new Date().toISOString()),"CANCEL_PENDING","CONFIRMED","customer_consent",new Date().toISOString()),cancellationCheckAt:lease,updatedAt:new Date()}).where(and(eq(bookings.id,b.id),eq(bookings.status,"CONFIRMED"),eq(bookings.paymentStatus,"CONFIRMED"),sql`EXISTS (SELECT 1 FROM cancellation_quotes WHERE booking_id=${b.id} AND token=${hash(token)} AND expires_at>now())`)).returning();
 if(!claimed){const c=await current(b.id);if(["CANCEL_PENDING","CANCELLED"].includes(c.status))return {booking:c};throw new AppError("QUOTE_UNAVAILABLE",409)}
 await log(claimed);
 try{
  const response=await provider(path(b)+(b.kind==="flights"?"/cancellations":""),undefined,b.kind==="flights"?{method:"POST"}:{method:"PUT",bookingHost:true});
  // 202 is not final; wait for a provider GET or webhook-triggered read.
  if(b.kind==="flights"&&response.cancellationHttpStatus===202)return {booking:claimed};
  const r=data(response);
  return {booking:await saveOutcome(claimed,r,"cancel_response")};
 }catch{
  // Ambiguous write: never retry a cancellation submission. Only GET reconciliation.
  const [updated]=await db().update(bookings).set({cancellationDetails:{...claimed.cancellationDetails!,attention:"provider_unverified"},cancellationCheckAt:new Date(Date.now()+120000)}).where(and(eq(bookings.id,b.id),eq(bookings.status,"CANCEL_PENDING"),eq(bookings.cancellationCheckAt,lease))).returning();
  const c=updated??await current(b.id);await notify(c);return {booking:c};
 }
}
export async function reconcileCancellation(b:Row,providerEvent=false){
 if(!b.providerId||!["CANCEL_PENDING","CANCELLED"].includes(b.status)||(b.paymentStatus==="REFUND_ISSUED"&&!!b.cancellationDetails&&verifiedTransfer(b.cancellationDetails)&&!providerEvent||b.paymentStatus==="NO_REFUND"&&!providerEvent))return b;
 const lease=new Date(Date.now()+90000);
 // A verified cancellation event may bring a corrected amount before the next scheduled read.
 // Only bypass a future scheduled check for cancelled rows, never an in-flight read/write lease.
 const expedite=providerEvent&&b.status==="CANCELLED"&&b.cancellationCheckAt?and(eq(bookings.cancellationCheckAt,b.cancellationCheckAt),gt(bookings.cancellationCheckAt,lease)):undefined;
 const [claimed]=await db().update(bookings).set({cancellationCheckAt:lease}).where(and(eq(bookings.id,b.id),eq(bookings.status,b.status),eq(bookings.paymentStatus,b.paymentStatus),or(isNull(bookings.cancellationCheckAt),lte(bookings.cancellationCheckAt,new Date()),expedite))).returning();
 if(!claimed)return current(b.id);
 try{return await saveOutcome(claimed,data(await provider(path(b),undefined,{bookingHost:b.kind==="hotels"})))}catch{
  const [updated]=await db().update(bookings).set({cancellationDetails:{...(claimed.cancellationDetails??initialDetails(null)),attention:claimed.cancellationDetails?.attention??"provider_unverified"},cancellationCheckAt:new Date(Date.now()+300000)}).where(and(eq(bookings.id,b.id),eq(bookings.cancellationCheckAt,lease))).returning();
  const c=updated??await current(b.id);await notify(c);return c;
 }
}
export async function reconcileDueCancellations(){
 if(!config().bookingAllowed)return;
 const rows=await db().select().from(bookings).where(and(inArray(bookings.status,["CANCEL_PENDING","CANCELLED"]),or(notInArray(bookings.paymentStatus,["NO_REFUND","REFUND_ISSUED"]),and(eq(bookings.paymentStatus,"REFUND_ISSUED"),sql`(${bookings.cancellationDetails}->>'refundIssuedAt' IS NULL OR ${bookings.cancellationDetails}->>'attention' IS NOT NULL OR (${bookings.cancellationDetails}->'transferred'->>'currency') IS DISTINCT FROM ${bookings.refundCurrency} OR (${bookings.cancellationDetails}->'transferred'->'amount') IS DISTINCT FROM (${bookings.cancellationDetails}->'final'->'refund'->'amount') OR ${bookings.cancellationDetails}->'final'->'refund'->'amount' IS NULL)`)),or(isNull(bookings.cancellationCheckAt),lte(bookings.cancellationCheckAt,new Date())))).orderBy(asc(bookings.cancellationCheckAt)).limit(10);
 await Promise.allSettled(rows.map(b=>reconcileCancellation(b)));
 const retries=await db().select().from(bookings).where(and(inArray(bookings.status,["CANCEL_PENDING","CANCELLED"]),sql`EXISTS (SELECT 1 FROM email_events WHERE booking_id=${bookings.id} AND status='NEEDS_RETRY' AND (key LIKE 'cancel-%' OR key LIKE 'refund-%'))`)).limit(10);
 await Promise.allSettled(retries.map(notify));
}

export async function reconcileExternalCancellation(b:Row){
 if(!b.providerId||b.status!=="CONFIRMED")return b;
 const raw=data(await provider(path(b),undefined,{bookingHost:b.kind==="hotels"}));
 const record=raw?.booking??raw;
 if(record.bookingId!==b.providerId)throw new AppError("PROVIDER_UNAVAILABLE",502);
 const status=String(record.status??record.bookingStatus??record.order?.status??"").toUpperCase();
 if(!["CANCELLED","CANCELLED_WITH_CHARGES","CANCELED"].includes(status))return b;
 return saveOutcome(b,raw);
}
