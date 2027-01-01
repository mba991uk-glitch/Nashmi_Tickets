import {createHash} from "node:crypto";
import {and,eq,sql} from "drizzle-orm";
import {db} from "@/database/db";
import {bookings,emailEvents} from "@/database/schema";
import {config} from "@/config/env";
import {AppError} from "../errors";
import {provider} from "../providers/nuitee/client";
import {seal,unseal} from "../security/session";
import {reconcileExternalCancellation} from "./cancellation";
import {deliverNotification,type ReceiptDetails} from "../email/send";
import {flightChanges,hotelChanges,compensation,checkin,latestCheckin,type NoticeKind,type ProviderNotice,type ProviderUpdates,type PrivateCheckin,type StoredBookingSummary} from "./provider-update-model";
type Row=typeof bookings.$inferSelect;
const digest=(v:string)=>createHash("sha256").update(v).digest("hex");
const current=async(id:string)=>(await db().select().from(bookings).where(eq(bookings.id,id)))[0];
const exactRecord=(response:any,b:Row)=>{
 const data=response?.data;
 if(Array.isArray(data)&&data.length!==1)throw new AppError("PROVIDER_UNAVAILABLE",502);
 const raw=Array.isArray(data)?data[0]:data,x=raw?.booking??raw;
 if(!x||x.bookingId!==b.providerId||x.clientReference!=null&&x.clientReference!==b.id)throw new AppError("PROVIDER_UNAVAILABLE",502);
 return x;
};
const types=new Set(["schedule_change","flight_cancellation","price_change","ticket_time_limit","void","name_change","booking_modified","unknown"]);
const validStatus=(r:any)=>["CONFIRMED","TICKETED"].includes(String(r?.status??"").toUpperCase());
const customerAlert=(k:NoticeKind)=>["schedule_changed","provider_notification","hotel_relocation","hotel_amendment","hotel_checkin","hotel_confirmation_number","flight_compensation","hotel_compensation"].includes(k);

// GET the current provider state before overwriting itinerary or compensation.
// CAS on original summary, status and updatedAt; a concurrent event gets provider retry.
export async function syncProviderUpdate(initial:Row,kind:NoticeKind,eventId:string,payload:any):Promise<void>{
 const semantic=(kind==="provider_notification"&&typeof payload?.providerNotification?.notificationId==="string"?payload.providerNotification.notificationId:kind==="flight_compensation"&&typeof payload?.compensationId==="string"&&typeof payload?.status==="string"?payload.compensationId+":"+payload.status+":"+String(payload.amount):kind==="schedule_changed"&&typeof payload?.scheduleChange?.detectedAt==="string"&&Number.isInteger(payload.scheduleChange.changeCount)?payload.scheduleChange.detectedAt+":"+payload.scheduleChange.changeCount:null);
 const key=digest(kind+":"+(semantic??eventId)),b=await current(initial.id);
 if(!b)return;
 const old=(b.summary??{}) as StoredBookingSummary;
 const prior=old.providerUpdates??{notices:[]};
 const seen=prior.notices.find(n=>n.key===key);
 if(seen){await sendUpdate(b,seen).catch(()=>{});return}
 let record:any=null;
 if(kind!=="hotel_book_error"){
  if(!b.providerId)throw new AppError("SERVICE_UNAVAILABLE",503);
  record=exactRecord(await provider((b.kind==="flights"?"/flights/bookings/":"/bookings/")+encodeURIComponent(b.providerId),undefined,{bookingHost:b.kind==="hotels"}),b);
  if(b.status==="CONFIRMED"&&["CANCELLED","CANCELLED_WITH_CHARGES","CANCELED"].includes(String(record.status??"").toUpperCase())){
   const updated=await reconcileExternalCancellation(b);
   if(updated.status!=="CANCELLED")throw new AppError("SERVICE_UNAVAILABLE",503);
   return syncProviderUpdate(updated,kind,eventId,payload);
  }
 }
 let summary={...old},updates:ProviderUpdates={...prior,notices:[...prior.notices]},review=false;
 const notice:ProviderNotice={key,kind,at:new Date().toISOString(),review:false,email:customerAlert(kind)};
 let reference=b.reference;
 if(kind==="hotel_book_error"){review=true;notice.email=false}
 else if(kind==="schedule_changed"||kind==="provider_notification"){
  if(kind==="provider_notification"){
   const n=payload?.providerNotification;
   notice.notificationType=types.has(n?.notificationType)?n.notificationType:"unknown";
   notice.severity=["info","warning","critical"].includes(n?.severity)?n.severity:"info";
   review=notice.severity!=="info";
  }
  if(validStatus(record)&&b.status==="CONFIRMED"){
   const change=flightChanges(old,record);
   if(change)summary={...summary,...change};
   else review=true;
  }else review=true;
  // A segment cancellation is NOT proof of a cancelled booking or refund.
 }else if(kind==="hotel_amendment"||kind==="hotel_relocation"||kind==="hotel_confirmation_number"){
  if(validStatus(record)&&b.status==="CONFIRMED"){
   const change=hotelChanges(old,record);
   if(change)summary={...summary,...change};
   else review=true;
   if(typeof record.hotelConfirmationCode==="string"&&/^[A-Za-z0-9 _-]{1,100}$/.test(record.hotelConfirmationCode))reference=record.hotelConfirmationCode;
  }else review=true;
  if(kind==="hotel_amendment"||kind==="hotel_relocation")review=true;
 }else if(kind==="hotel_checkin"){
  if(b.status!=="CONFIRMED"||!validStatus(record))return;
  const ci=latestCheckin(checkin(record.checkinInstructions),checkin(payload));
  if(!ci)throw new AppError("SERVICE_UNAVAILABLE",503);
  if(updates.checkinSource===ci.source||updates.checkinUpdatedAt&&Date.parse(ci.updatedAt)<Date.parse(updates.checkinUpdatedAt))return;
  summary.providerPrivate=await seal(ci);
  updates={...updates,checkinAvailable:true,checkinUpdatedAt:ci.updatedAt,checkinSource:ci.source};
 }else if(kind==="flight_compensation"){
  // A compensation is separate from cancellation/refund. Never touch payment status.
  const event=compensation(payload,b.currency);
  const items=Array.isArray(record.compensationDetails)?record.compensationDetails:[];
  const matches=event?items.filter((x:any)=>x?.compensationId===event.id):[];
  const item=matches.length===1?compensation(matches[0],b.currency):null;
  if(!item||!event||item.amount.amount!==event.amount.amount)review=true;
  else{
   const id=digest(item.id),safe={...item,id};
   const existing=updates.compensations?.find(c=>c.id===id);
   if(existing?.status==="completed"&&safe.status!=="completed")review=true;
   else updates.compensations=[...(updates.compensations??[]).filter(c=>c.id!==id),safe].slice(-50);
   review=review||safe.status!=="completed";
  }
 }else if(kind==="hotel_compensation")review=true; // public hotel schema does not define settlement details
 notice.review=review;
 updates.notices=[...updates.notices,notice].slice(-50);
 summary.providerUpdates=updates;
 const [saved]=await db().update(bookings).set({summary,...(reference!==b.reference?{reference}:{}),updatedAt:new Date()}).where(and(eq(bookings.id,b.id),eq(bookings.status,b.status),sql`${bookings.summary} = ${JSON.stringify(old)}::jsonb`,eq(bookings.paymentStatus,b.paymentStatus),b.providerId?eq(bookings.providerId,b.providerId):sql`${bookings.providerId} is null`)).returning();
 if(!saved)throw new AppError("SERVICE_UNAVAILABLE",503);
 await sendUpdate(saved,notice).catch(()=>{});
}
export async function privateCheckin(b:Row){
 const summary=b.summary as StoredBookingSummary;
 if(b.kind!=="hotels"||b.status!=="CONFIRMED"||!summary.providerPrivate)throw new AppError("NOT_FOUND",404);
 const ci=await unseal<PrivateCheckin>(summary.providerPrivate);
 // No provider event IDs, access tokens or raw HTML are returned.
 const {source,...result}=ci;return result;
}
async function sendUpdate(b:Row,n:ProviderNotice){
 if(!n.email||!b.encryptedDetails||b.status!=="CONFIRMED"||b.paymentStatus!=="CONFIRMED")return;
 const details=await unseal<ReceiptDetails>(b.encryptedDetails);
 const ar=details.language==="ar";
 const labels:Partial<Record<typeof n.kind,[string,string]>>={schedule_changed:["تغيير موعد الرحلة","Flight schedule change"],hotel_checkin:["تعليمات تسجيل الوصول للفندق","Hotel check-in instructions"],hotel_relocation:["تحديث مكان الإقامة","Accommodation relocation update"],hotel_amendment:["تعديل حجز الفندق","Hotel booking amendment"],provider_notification:["تنبيه شركة الطيران","Airline notification"]};
 const title=labels[n.kind]?.[ar?0:1]??(ar?"تحديث على حجزك":"Booking update");
 const explanation=n.kind==="hotel_checkin"?(ar?"تتوفر تعليمات تسجيل الوصول الخاصة بحجزك داخل حجوزاتي بعد التحقق من البريد.":"Your private check-in instructions are available in My bookings after email verification."):n.kind==="schedule_changed"?(ar?"أبلغ المزود عن تغيير في جدول الرحلة. تحقق من التفاصيل والموعد المحدّث في حجوزاتي قبل السفر.":"The provider reported a schedule change. Review the current itinerary in My bookings before traveling."):(ar?"راجع التفاصيل الحالية في حجوزاتي أو تواصل مع الدعم. هذه الرسالة لا تعني تأكيد أي استرداد مالي.":"Review My bookings or contact support. This message does not confirm a refund.");
 await deliverNotification(b.id,details,"provider-update-"+n.key,{subject:title+" — Nashmi Tickets",text:title+"\n\n"+(ar?"الرقم المرجعي: ":"Booking reference: ")+(b.reference??"")+"\n\n"+explanation});
}
export async function retryProviderUpdates(){
 if(!config().bookingAllowed||!config().RESEND_API_KEY)return;
 // Bounded retry for missing/failed notification records, not another booking mutation.
 const rows=await db().select().from(bookings).where(and(eq(bookings.status,"CONFIRMED"),eq(bookings.paymentStatus,"CONFIRMED"),sql`${bookings.encryptedDetails} IS NOT NULL`,sql`EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${bookings.summary}->'providerUpdates'->'notices')='array' THEN ${bookings.summary}->'providerUpdates'->'notices' ELSE '[]'::jsonb END) n WHERE n->>'email'='true' AND NOT EXISTS (SELECT 1 FROM email_events e WHERE e.key='provider-update-' || (n->>'key') || '/' || ${bookings.id}::text AND e.status<>'NEEDS_RETRY'))`)).limit(10);
 let budget=10;
 for(const b of rows){
  const events=await db().select({key:emailEvents.key,status:emailEvents.status}).from(emailEvents).where(eq(emailEvents.bookingId,b.id));
  const finished=new Set(events.filter(e=>e.status!=="NEEDS_RETRY").map(e=>e.key));
  const notices=(b.summary as StoredBookingSummary).providerUpdates?.notices??[];
  for(const n of notices.filter(n=>n.email&&!finished.has("provider-update-"+n.key+"/"+b.id))){
   if(budget--<=0)return;await sendUpdate(b,n).catch(()=>{});
  }
 }
}
