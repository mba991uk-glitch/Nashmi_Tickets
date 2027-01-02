import {renderBookingEmail,type ReceiptBooking,type ReceiptDetails,type NotificationKind} from "./receipt";
export type {ReceiptDetails} from "./receipt";
import {config} from "@/config/env";
import {AppError} from "../errors";
import {db} from "@/database/db";
import {emailEvents} from "@/database/schema";
import {and,eq,inArray,lte,sql} from "drizzle-orm";
import {seal,unseal} from "../security/session";
import {randomUUID} from "node:crypto";
import {brandedEmail} from "./template";
export type Attachment={filename:string;content:string};
type Message={subject:string;text:string;attachments?:Attachment[]};
type Payload={from:string;to:string[];subject:string;text:string;html:string;attachments?:Attachment[]};
async function submit(payload:Omit<Payload,"html">&{html?:string},key:string){
 const c=config();if(!c.RESEND_API_KEY)throw new AppError("EMAIL_UNAVAILABLE",503);
 const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+c.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":key},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw new AppError("EMAIL_UNAVAILABLE",503);
 const result=await r.json().catch(()=>null);
 if(typeof result?.id!=="string"||!result.id)throw new AppError("EMAIL_UNAVAILABLE",503);
 return result.id as string;
}
export async function sendEmail(to:string,subject:string,text:string,idempotencyKey:string){
 const c=config();if(!c.EMAIL_FROM)throw new AppError("EMAIL_UNAVAILABLE",503);
 await submit({from:c.EMAIL_FROM,to:[to],subject,text},idempotencyKey);
}
/** Servicing mail is sent from the support mailbox so Nuitee's reply returns to the inbox. */
export async function sendSupportEmail(to:string,subject:string,text:string,idempotencyKey:string){
 const c=config();const from=c.SUPPORT_EMAIL;
 const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+(c.RESEND_API_KEY??""),"Content-Type":"application/json","Idempotency-Key":idempotencyKey},body:JSON.stringify({from:"Nashmi Tickets <"+from+">",to:[to],reply_to:from,subject,text}),signal:AbortSignal.timeout(10000)});
 if(!c.RESEND_API_KEY||!r.ok)throw new AppError("EMAIL_UNAVAILABLE",503);
 const result=await r.json().catch(()=>null);
 if(typeof result?.id!=="string"||!result.id)throw new AppError("EMAIL_UNAVAILABLE",503);
 return result.id as string;
}
export async function bookingNotification(b:ReceiptBooking,d:ReceiptDetails,kind:NotificationKind){
 if(kind==="pending"){
  if(b.paymentStatus!=="VERIFYING"||!["BOOKING_PENDING","CONFIRMED"].includes(b.status)||!b.reference)return false;
 }else if(b.paymentStatus!=="CONFIRMED"||!["BOOKING_PENDING","CONFIRMED"].includes(b.status)||kind==="confirmation"&&b.status!=="CONFIRMED")return false;
 return deliverNotification(b.id,d,kind,renderBookingEmail(b,d,kind));
}
export async function enqueueNotification(id:string,d:ReceiptDetails,kind:string,message:Message){
 const c=config();if(!c.EMAIL_FROM)return false;
 const key=kind+"/"+id;
 const prefix=c.sandbox?(d.language==="ar"?"[تجريبي] ":"[TEST] "):"";
 const label=c.sandbox?(d.language==="ar"?"اختبار فقط — لم يتم إصدار تذكرة فعلية.":"Sandbox test only — no real ticket issued.")+"\n\n":"";
 const subject=prefix+message.subject,text=label+message.text;
 const payload:Payload={from:c.EMAIL_FROM,to:[d.contact.email],subject,text,html:brandedEmail(subject,text,d.language,c.APP_URL),...(message.attachments?.length?{attachments:message.attachments}:{})};
 // Preserve the exact encrypted payload across competing calls and all retries.
 await db().insert(emailEvents).values({key,bookingId:id,status:"NEEDS_RETRY",encryptedPayload:await seal(payload),nextAttemptAt:new Date()}).onConflictDoNothing();
 return true;
}
export async function deliverNotification(id:string,d:ReceiptDetails,kind:string,message:Message){
 if(!await enqueueNotification(id,d,kind,message))return false;
 return attemptEmail(kind+"/"+id);
}
export const RETRY_WINDOW_MS=23*60*60*1000;
const leaseMs=120000;
export async function attemptEmail(key:string,now=new Date()){
 const d=db(),token=randomUUID(),deadline=new Date(now.getTime()-RETRY_WINDOW_MS);
 const eligible=and(eq(emailEvents.key,key),inArray(emailEvents.status,["NEEDS_RETRY","SENDING"]),lte(emailEvents.nextAttemptAt,now),sql`${emailEvents.encryptedPayload} IS NOT NULL`);
 await d.update(emailEvents).set({status:"DELIVERY_REVIEW",leaseToken:null,nextAttemptAt:null,updatedAt:now}).where(and(eligible,lte(emailEvents.firstAttemptAt,deadline)));
 const [row]=await d.update(emailEvents).set({status:"SENDING",leaseToken:token,nextAttemptAt:new Date(now.getTime()+leaseMs),firstAttemptAt:sql`coalesce(${emailEvents.firstAttemptAt},${now.toISOString()}::timestamptz)`,attemptCount:sql`${emailEvents.attemptCount}+1`,updatedAt:now}).where(and(eligible,sql`(${emailEvents.firstAttemptAt} IS NULL OR ${emailEvents.firstAttemptAt} > ${deadline.toISOString()}::timestamptz)`)).returning({payload:emailEvents.encryptedPayload,attempt:emailEvents.attemptCount});
 if(!row?.payload)return false;
 const claim=and(eq(emailEvents.key,key),eq(emailEvents.leaseToken,token));
 try{
  const result=await submit(await unseal<Payload>(row.payload),key);
  await d.update(emailEvents).set({status:"SENT",providerMessageId:result,encryptedPayload:null,leaseToken:null,nextAttemptAt:null,updatedAt:new Date()}).where(claim);
  return true;
 }catch{
  const backoff=Math.min(60,2**Math.min(row.attempt,6))*60000;
  await d.update(emailEvents).set({status:"NEEDS_RETRY",leaseToken:null,nextAttemptAt:new Date(now.getTime()+backoff),updatedAt:new Date()}).where(claim);
  return false;
 }
}
export async function retryDueEmails(bookingId?:string){
 if(!config().RESEND_API_KEY||!config().EMAIL_FROM)return false;
 const now=new Date();
 const rows=await db().select({key:emailEvents.key}).from(emailEvents).where(and(inArray(emailEvents.status,["SENDING","NEEDS_RETRY"]),lte(emailEvents.nextAttemptAt,now),bookingId?eq(emailEvents.bookingId,bookingId):undefined)).orderBy(emailEvents.nextAttemptAt).limit(10);
 let sent=false;for(const row of rows)sent=await attemptEmail(row.key,now).catch(()=>false)||sent;
 return sent;
}
