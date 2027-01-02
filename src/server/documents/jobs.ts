import {and,eq,inArray,lte,sql} from "drizzle-orm";
import {bookings,bookingDocumentJobs,emailEvents} from "@/database/schema";
import {db} from "@/database/db";
import {config} from "@/config/env";
import {unseal} from "../security/session";
import {bookingNotification,deliverNotification,enqueueNotification,type ReceiptDetails} from "../email/send";
import {withBookingConfirmationEmail} from "../email/confirmation-status";
import {hotelInvoice} from "../booking/hotel-invoice";
import {travelDocument} from "./service";
import type {DocumentKind} from "./model";
import type {OfferSummary} from "../providers/nuitee/types";
type Row=typeof bookings.$inferSelect;
export async function queueDocuments(b:Row){
 if(b.status!=="CONFIRMED"||b.paymentStatus!=="CONFIRMED"||!b.providerId||!b.encryptedDetails)return;
 const kinds=b.kind==="hotels"?["hotel-voucher","hotel-invoice"]:b.kind==="flights"&&b.ticketStatus==="TICKETED"?["flight-confirmation","flight-ticket"]:[];
 if(kinds.length)await db().insert(bookingDocumentJobs).values(kinds.map(kind=>({key:kind+"/"+b.id,bookingId:b.id,kind}))).onConflictDoNothing();
}
export async function processDocumentJobs(){
 if(!config().RESEND_API_KEY||!config().EMAIL_FROM)return;
 const d=db(),now=new Date();
 const due=and(inArray(bookingDocumentJobs.status,["WAITING","RUNNING"]),lte(bookingDocumentJobs.nextAttemptAt,now));
 const rows=await d.select().from(bookingDocumentJobs).where(due).orderBy(bookingDocumentJobs.nextAttemptAt).limit(4);
 for(const job of rows){
  const [claimed]=await d.update(bookingDocumentJobs).set({status:"RUNNING",attempts:sql`${bookingDocumentJobs.attempts}+1`,nextAttemptAt:new Date(now.getTime()+10*60000)}).where(and(eq(bookingDocumentJobs.key,job.key),due)).returning();
  if(!claimed)continue;
  const guard=and(eq(bookingDocumentJobs.key,job.key),eq(bookingDocumentJobs.attempts,claimed.attempts));
  try{
   const [b]=await d.select().from(bookings).where(eq(bookings.id,job.bookingId));
   if(!b||b.status!=="CONFIRMED"||b.paymentStatus!=="CONFIRMED"||!b.encryptedDetails){await d.update(bookingDocumentJobs).set({status:"STOPPED"}).where(guard);continue}
   // Previously queued flight confirmations must also wait for issuance.
   if(b.kind==="flights"&&b.ticketStatus!=="TICKETED"){await d.update(bookingDocumentJobs).set({status:"WAITING",attempts:claimed.attempts-1,nextAttemptAt:new Date(now.getTime()+2*60000)}).where(guard);continue}
   const [existing]=await d.select({key:emailEvents.key}).from(emailEvents).where(eq(emailEvents.key,job.key));
   if(!existing){
    const details=await unseal<ReceiptDetails>(b.encryptedDetails);
    const bytes=job.kind==="hotel-invoice"?new Uint8Array(await (await hotelInvoice(b)).arrayBuffer()):await travelDocument(b,job.kind as DocumentKind,job.kind==="flight-confirmation");
    const titles:Record<string,[string,string]>={"flight-confirmation":["تأكيد حجز الرحلة","Flight booking confirmation"],"flight-ticket":["إيصال التذكرة الإلكترونية","Electronic ticket receipt"],"hotel-voucher":["قسيمة حجز الفندق","Hotel booking voucher"],"hotel-invoice":["فاتورة الفندق الرسمية","Official hotel invoice"]};
    const ar=details.language==="ar",title=titles[job.kind][ar?0:1];
    await deliverNotification(b.id,details,job.kind,{subject:title+" — Nashmi Tickets",text:ar?"مرحبًا "+details.contact.firstName+"،\n\n"+title+" مرفق لهذه الرسالة. يمكنك الحصول على أحدث المستندات من حجوزاتي.\n\nالرقم المرجعي: "+(b.reference??b.id):"Hello "+details.contact.firstName+",\n\nYour "+title.toLowerCase()+" is attached. Access the latest documents in My bookings.\n\nBooking reference: "+(b.reference??b.id),attachments:[{filename:"Nashmi-"+job.kind+".pdf",content:Buffer.from(bytes).toString("base64")}]});
   }
   const [queued]=await d.select({key:emailEvents.key}).from(emailEvents).where(eq(emailEvents.key,job.key));
   if(!queued)throw new Error("NOT_QUEUED");
   await d.update(bookingDocumentJobs).set({status:"QUEUED"}).where(guard);
  }catch{
   const expired=claimed.attempts>=12||now.getTime()-job.createdAt.getTime()>7*86400000;
   await d.update(bookingDocumentJobs).set({status:expired?"DOCUMENT_REVIEW":"WAITING",nextAttemptAt:new Date(now.getTime()+Math.min(720,5*2**claimed.attempts)*60000)}).where(guard);
  }
 }
}
export function reminderDeparture(summary:OfferSummary,now=Date.now()){
 const segment=summary.segments?.find(s=>s.direction==="OUTBOUND"),date=segment?.departure;
 // No timezone guessing: send only when the provider supplied a UTC offset.
 if(!date||!/(Z|[+-]\d\d:\d\d)$/.test(date))return null;
 const depart=Date.parse(date);
 return Number.isFinite(depart)&&depart>now&&depart-now<=24*3600000?date:null;
}
export async function sendTravelReminders(){
 if(!config().RESEND_API_KEY||!config().EMAIL_FROM)return;
 // Date prefilter bounds work; actual timestamp is checked in application.
 const rows=await db().select().from(bookings).where(and(eq(bookings.kind,"flights"),eq(bookings.status,"CONFIRMED"),eq(bookings.paymentStatus,"CONFIRMED"),eq(bookings.ticketStatus,"TICKETED"),sql`${bookings.summary}->>'date' BETWEEN to_char(now()-interval '1 day','YYYY-MM-DD') AND to_char(now()+interval '2 days','YYYY-MM-DD')`,sql`NOT EXISTS (SELECT 1 FROM email_events e WHERE e.key='travel-reminder/'||${bookings.id}::text)`)).limit(20);
 for(const b of rows){try{const departure=reminderDeparture(b.summary as OfferSummary);if(!departure||!b.encryptedDetails)continue;const d=await unseal<ReceiptDetails>(b.encryptedDetails),ar=d.language==="ar";await deliverNotification(b.id,d,"travel-reminder",{subject:ar?"تذكير بموعد الرحلة — Nashmi Tickets":"Your upcoming flight — Nashmi Tickets",text:ar?"رحلتك القادمة: "+departure+"\n\nتحقق من أحدث المواعيد وتعليمات تسجيل الوصول ومستندات السفر لدى شركة الطيران.":"Upcoming departure: "+departure+"\n\nCheck the airline's latest schedule, check-in instructions and travel documents."})}catch{}}
}

// Recover an interrupted post-confirmation operation without resubmitting a
// booking or charging the customer. Historical pre-phase-07 receipts are not
// automatically re-mailed.
export async function recoverNewNotifications(){
 if(!config().RESEND_API_KEY||!config().EMAIL_FROM)return;
 const rows=await db().select().from(bookings).where(and(eq(bookings.paymentStatus,"CONFIRMED"),
  sql`(${bookings.status}='CONFIRMED' OR (${bookings.kind}='flights' AND ${bookings.status}='BOOKING_PENDING' AND ${bookings.reference} IS NOT NULL))`,
  sql`${bookings.encryptedDetails} IS NOT NULL AND EXISTS (SELECT 1 FROM booking_events e CROSS JOIN email_outbox_activation a WHERE a.id='phase07' AND e.booking_id=${bookings.id} AND (e.status='CONFIRMED' OR (${bookings.kind}='flights' AND e.status='BOOKING_PENDING')) AND e.payment_status='CONFIRMED' AND e.created_at>=a.activated_at)`,
  sql`(NOT EXISTS(SELECT 1 FROM email_events e WHERE e.key='payment/'||${bookings.id}::text)
   OR (${bookings.kind}='flights' AND ${bookings.status}='CONFIRMED' AND ${bookings.ticketStatus}='TICKETED' AND (NOT EXISTS(SELECT 1 FROM booking_document_jobs j WHERE j.key='flight-confirmation/'||${bookings.id}::text) OR NOT EXISTS(SELECT 1 FROM booking_document_jobs j WHERE j.key='flight-ticket/'||${bookings.id}::text)))
   OR (${bookings.status}='CONFIRMED' AND NOT EXISTS(SELECT 1 FROM email_events e WHERE e.booking_id=${bookings.id} AND (e.key='confirmation/'||${bookings.id}::text OR (${bookings.kind}='flights' AND e.key='flight-confirmation/'||${bookings.id}::text AND e.status='SENT'))))
   OR (${bookings.kind}='hotels' AND (NOT EXISTS(SELECT 1 FROM booking_document_jobs j WHERE j.key='hotel-voucher/'||${bookings.id}::text) OR NOT EXISTS(SELECT 1 FROM booking_document_jobs j WHERE j.key='hotel-invoice/'||${bookings.id}::text))))`)).limit(10);
 for(const b of rows){try{if(!b.encryptedDetails)continue;const d=await unseal<ReceiptDetails>(b.encryptedDetails);await bookingNotification(b,d,"payment").catch(()=>false);if(b.status==="CONFIRMED"&&(await withBookingConfirmationEmail(b)).confirmationEmailSent!==true)await bookingNotification(b,d,"confirmation").catch(()=>false);await queueDocuments(b)}catch{}}
}


// Acknowledgment only: authorization is not captured money or confirmed travel.
export async function queueBookingRequest(b:Row){
 if(b.kind==="flights"||!b.encryptedDetails||b.status!=="BOOKING_PENDING"||b.paymentStatus!=="VERIFYING")return;
 const d=await unseal<ReceiptDetails>(b.encryptedDetails),ar=d.language==="ar";
 await enqueueNotification(b.id,d,"request",{subject:ar?"استلمنا طلب حجزك — Nashmi Tickets":"Booking request received — Nashmi Tickets",text:ar?"استلمنا طلبك ونعمل على التحقق من نتيجة الدفع والحجز. لا تدفع مرة أخرى. هذه الرسالة لا تعني تأكيد الدفع أو إصدار التذكرة.\n\nرقم الطلب: "+b.id:"We received your request and are verifying the payment and booking outcome. Do not pay again. This message does not confirm payment or ticket issuance.\n\nRequest ID: "+b.id});
}
