import {and,asc,desc,eq,sql} from "drizzle-orm";
import {z} from "zod";
import {db} from "@/database/db";
import {bookings,bookingServiceRequests as requests,serviceRequestEvents as events,supportTickets,supportMessages} from "@/database/schema";
import {seal,unseal} from "../security/session";
import {AppError} from "../errors";
import {allowedStatusChange,eligibleCategories,requestCategories,requestLabels,requestStatuses,type RequestStatus,type ServiceRequestView,type RequestCategory} from "@/shared/booking-center";
import {buildExecutionTemplate,buildNuiteeTemplate,isAcceptedReplySender,isTestServicingAddress,servicingAddresses,testServicingAddress,parseNuiteeReply,parseSubjectReference,requestReference,selectNuiteeAddress,serviceBoxes,statusForBox,subjectReference,type ServiceBoxKey} from "@/shared/service-workflow";
import {sendSupportEmail,sendEmail} from "../email/send";
import {config} from "@/config/env";
import {provider} from "../providers/nuitee/client";
import type {ReceiptDetails} from "../email/receipt";

export const createServiceRequestSchema=z.object({id:z.uuid(),bookingId:z.uuid(),category:z.enum(requestCategories),message:z.string().trim().min(10).max(1200)}).strict();
export const updateServiceRequestSchema=z.object({id:z.uuid(),version:z.number().int().min(1),status:z.enum(requestStatuses),message:z.string().trim().min(3).max(1200)}).strict();
const emailAddress=z.email().max(254).transform(v=>v.trim().toLowerCase());
export const serviceCommandSchema=z.object({
 id:z.uuid(),version:z.number().int().min(1),requestId:z.uuid(),
 action:z.enum(["send-to-nuitee","send-price","send-execution","confirm-execution","save-quote","reopen","close","record-reply","link-reply"]),
 to:emailAddress.optional(),subject:z.string().trim().min(3).max(350).optional(),text:z.string().trim().min(10).max(20000).optional(),
 amountMinor:z.number().int().positive().max(10000000).optional(),currency:z.enum(["EUR","USD","JOD"]).optional(),
 quoteExpiresAt:z.iso.datetime().nullable().optional(),replyText:z.string().trim().min(1).max(20000).optional(),
 rejected:z.boolean().optional(),supportTicketId:z.uuid().optional(),note:z.string().trim().min(3).max(1200).optional(),
}).strict();
export const customerDecisionSchema=z.object({id:z.uuid(),version:z.number().int().min(1),requestId:z.uuid(),decision:z.enum(["approve-pay","confirm-paid","reject"])}).strict();

type Row=typeof requests.$inferSelect;
type Booking=typeof bookings.$inferSelect;
type History={status:RequestStatus;message:string;at:string;actor:string};
export type Workflow={
 nuiteeTo?:string;subject?:string;template?:string;sentAt?:string;executionSentAt?:string;
 replyText?:string;replyAt?:string;rejectionReason?:string;
 executionReply?:{text:string;at:string;ticketId:string};executionConfirmedAt?:string;customerConfirmationSentAt?:string;
 quote?:{amountMinor:number;currency:string;expiresAt:string|null}|null;
 customerDecision?:"pending"|"approved"|"rejected"|null;
 payment?:{status:"none"|"pending"|"paid"|"failed"|"refunded";providerRef?:string;paidAt?:string;chargesId?:string;transactionId?:string;secretKey?:string};
 commands?:Record<string,string>;log?:{at:string;actor:string;event:string}[];
};
const emptyWorkflow=():Workflow=>({quote:null,customerDecision:null,payment:{status:"none"},commands:{},log:[]});
async function workflowOf(r:Row):Promise<Workflow>{return r.encryptedWorkflow?{...emptyWorkflow(),...await unseal<Workflow>(r.encryptedWorkflow)}:emptyWorkflow()}
function requireEmail(emailHash?:string):string{if(!emailHash)throw new AppError("AUTH_REQUIRED",401);return emailHash}
async function ownerBooking(id:string,emailHash?:string){
 const [b]=await db().select().from(bookings).where(and(eq(bookings.id,id),eq(bookings.emailHash,requireEmail(emailHash)))).limit(1);
 if(!b)throw new AppError("NOT_FOUND",404);return b;
}
async function view(r:Row):Promise<ServiceRequestView>{
 const history=await unseal<History[]>(r.encryptedHistory),w=await workflowOf(r);
 return {id:r.id,bookingId:r.bookingId,category:r.category as RequestCategory,status:r.status as RequestStatus,message:await unseal<string>(r.encryptedMessage),history:history.map(({status,message,at})=>({status,message,at})),createdAt:r.createdAt.toISOString(),updatedAt:r.updatedAt.toISOString(),version:r.version,quote:w.quote??null,customerDecision:w.customerDecision??null,paymentStatus:w.payment?.status??"none",paymentEnabled:config().NUITEE_EXTRA_PAYMENTS_ENABLED==="true",paymentSession:w.payment?.status==="pending"&&w.payment.secretKey?{secretKey:w.payment.secretKey,publicKey:config().sandbox?"sandbox":"live"}:null,closedNote:r.status==="CLOSED"?(w.log?.at(-1)?.event??null):null};
}
export async function customerServiceDetails(bookingId:string,emailHash?:string){
 const b=await ownerBooking(bookingId,emailHash);
 const rows=await db().select({request:requests}).from(requests).innerJoin(bookings,eq(bookings.id,requests.bookingId)).where(and(eq(requests.bookingId,bookingId),eq(bookings.emailHash,requireEmail(emailHash)))).orderBy(sql`case when ${requests.status} IN ('CLOSED','REJECTED') then 1 else 0 end`,desc(requests.createdAt)).limit(50);
 const d=b.encryptedDetails?await unseal<ReceiptDetails>(b.encryptedDetails):null;
 const names=(b.kind==="flights"?d?.passengers:d?.guests)??[];
 const travellers=Array.isArray(names)?names.slice(0,30).filter(p=>typeof p?.firstName==="string"&&typeof p?.lastName==="string").map(p=>({firstName:p.firstName.slice(0,120),lastName:p.lastName.slice(0,120)})):[];
 return {requests:await Promise.all(rows.map(r=>view(r.request))),travellers,categories:eligibleCategories(b)};
}
export async function createServiceRequest(input:z.infer<typeof createServiceRequestSchema>,emailHash?:string){
 const b=await ownerBooking(input.bookingId,emailHash);
 const existing=async()=>{
  const [r]=await db().select({request:requests}).from(requests).innerJoin(bookings,eq(bookings.id,requests.bookingId)).where(and(eq(requests.id,input.id),eq(requests.bookingId,b.id),eq(bookings.emailHash,requireEmail(emailHash)))).limit(1);
  if(!r)return null;
  const v=await view(r.request);
  if(v.category!==input.category||v.message!==input.message)throw new AppError("VERSION_CONFLICT",409);
  return v;
 };
 const before=await existing();if(before)return before;
 if(!eligibleCategories(b).includes(input.category))throw new AppError("SERVICE_UNAVAILABLE",409);
 const message=await seal(input.message),history=await seal([]),workflow=await seal(emptyWorkflow());
 const inserted=await db().insert(requests).select(db().select({
  id:sql<string>`${input.id}::uuid`.as("id"),bookingId:sql<string>`${bookings.id}`.as("booking_id"),category:sql<string>`${input.category}::text`.as("category"),status:sql<string>`'NEW'::text`.as("status"),encryptedMessage:sql<string>`${message}::text`.as("encrypted_message"),encryptedHistory:sql<string>`${history}::text`.as("encrypted_history"),unread:sql<boolean>`true`.as("unread"),encryptedWorkflow:sql<string>`${workflow}::text`.as("encrypted_workflow"),version:sql<number>`1`.as("version"),createdAt:sql<Date>`now()`.as("created_at"),updatedAt:sql<Date>`now()`.as("updated_at")
 }).from(bookings).where(and(eq(bookings.id,input.bookingId),eq(bookings.emailHash,requireEmail(emailHash))))).onConflictDoNothing().returning();
 if(inserted[0])return view(inserted[0]);
 const repeated=await existing();if(repeated)return repeated;
 throw new AppError("SERVICE_REQUEST_EXISTS",409);
}

/* ---------- admin: seven boxes ---------- */
export async function adminServiceBoxes(){
 const counts=await db().select({status:requests.status,total:sql<number>`count(*)::int`,unread:sql<number>`count(*) FILTER (WHERE ${requests.unread})::int`}).from(requests).groupBy(requests.status);
 const eventCounts=await db().select({kind:events.kind,total:sql<number>`count(*)::int`,unread:sql<number>`count(*) FILTER (WHERE ${events.unread})::int`}).from(events).groupBy(events.kind);
 return serviceBoxes.map(box=>{
  if(box.key==="rejected"||box.key==="closed"){
   const c=eventCounts.find(x=>x.kind===(box.key==="rejected"?"REJECTED":"CLOSED"));
   return {key:box.key,label:box.label,total:Number(c?.total??0),unread:Number(c?.unread??0)};
  }
  const c=counts.find(x=>x.status===box.status);
  return {key:box.key,label:box.label,total:Number(c?.total??0),unread:Number(c?.unread??0)};
 });
}
export async function adminServiceQueue(page:number,box:ServiceBoxKey="new"){
 const size=25;
 if(box==="rejected"||box==="closed"){
  const kind=box==="rejected"?"REJECTED":"CLOSED";
  const [{total}]=await db().select({total:sql<number>`count(*)::int`}).from(events).where(eq(events.kind,kind));
  const rows=await db().select({eventId:events.id,id:events.requestId,unread:events.unread,createdAt:events.createdAt,payload:events.encryptedPayload,category:requests.category,status:requests.status,reference:bookings.reference,kind:bookings.kind,version:requests.version})
   .from(events).innerJoin(requests,eq(requests.id,events.requestId)).innerJoin(bookings,eq(bookings.id,requests.bookingId))
   .where(eq(events.kind,kind)).orderBy(desc(events.createdAt),desc(events.id)).limit(size).offset((page-1)*size);
  return {box,total:Number(total),page,pageSize:size,rows:await Promise.all(rows.map(async({payload,...r})=>({...r,note:(await unseal<{note:string}>(payload)).note})))};
 }
 const status=statusForBox(box);
 const [{total}]=await db().select({total:sql<number>`count(*)::int`}).from(requests).where(eq(requests.status,status));
 const rows=await db().select({id:requests.id,bookingId:requests.bookingId,category:requests.category,status:requests.status,unread:requests.unread,version:requests.version,updatedAt:requests.updatedAt,reference:bookings.reference,kind:bookings.kind,summary:bookings.summary,encryptedWorkflow:requests.encryptedWorkflow})
  .from(requests).innerJoin(bookings,eq(bookings.id,requests.bookingId)).where(eq(requests.status,status))
  .orderBy(desc(requests.updatedAt),desc(requests.id)).limit(size).offset((page-1)*size);
 const departure=(summary:unknown)=>{const s=summary as {segments?:{departure?:string}[];date?:string}|null;return s?.segments?.[0]?.departure??s?.date??null};
 const sorted=box==="new"?[...rows].sort((a,b)=>String(departure(a.summary)??"9999").localeCompare(String(departure(b.summary)??"9999"))):rows;
 return {box,total:Number(total),page,pageSize:size,rows:await Promise.all(sorted.map(async({summary,encryptedWorkflow,...r})=>({...r,departure:departure(summary),executionSentAt:box==="paid-execute"&&encryptedWorkflow?(await unseal<Workflow>(encryptedWorkflow)).executionSentAt??null:null})))};
}
async function bookingOf(r:Row):Promise<Booking>{const [b]=await db().select().from(bookings).where(eq(bookings.id,r.bookingId)).limit(1);if(!b)throw new AppError("NOT_FOUND",404);return b}
function journey(b:Booking){
 const s=b.summary as {title?:string;subtitle?:string;date?:string;segments?:{origin:string;destination:string;flight:string;departure:string}[]}|null;
 const seg=s?.segments?.[0];
 return {route:seg?s!.segments!.map(x=>x.origin+" → "+x.destination).join(", "):(s?.title??null),departure:seg?.departure??s?.date??null,ticketNumber:null as string|null};
}
export async function adminServiceDetail(id:string,markRead=true){
 const [r]=await db().select().from(requests).where(eq(requests.id,id)).limit(1);
 if(!r)throw new AppError("NOT_FOUND",404);
 const b=await bookingOf(r),d=b.encryptedDetails?await unseal<ReceiptDetails&{contact:ReceiptDetails["contact"]&{phoneCountryCode?:string;phoneNumber?:string}}>(b.encryptedDetails):null;
 const w=await workflowOf(r),j=journey(b),message=await unseal<string>(r.encryptedMessage);
 const templateInput={requestId:r.id,category:r.category as RequestCategory,categoryLabel:requestLabels[r.category as RequestCategory][1],bookingReference:b.reference,ticketNumber:j.ticketNumber,route:j.route,departure:j.departure,customerMessage:message};
 if(markRead){
  await db().update(requests).set({unread:false}).where(and(eq(requests.id,id),eq(requests.unread,true)));
  await db().update(events).set({unread:false}).where(and(eq(events.requestId,id),eq(events.unread,true)));
 }
 return {
  ...(await view({...r,unread:false})),unread:false,reference:requestReference(r.id),
  customer:{name:d?d.contact.firstName+" "+d.contact.lastName:null,email:d?.contact.email??null,phone:d?.contact.phoneCountryCode&&d?.contact.phoneNumber?d.contact.phoneCountryCode+" "+d.contact.phoneNumber:null},
  booking:{reference:b.reference,kind:b.kind,route:j.route,departure:j.departure,ticketNumber:j.ticketNumber,ticketStatus:b.ticketStatus},
  nuitee:{to:w.nuiteeTo??selectNuiteeAddress(j.departure),addresses:servicingAddresses,testAddress:testServicingAddress,subject:w.subject??buildSubject(templateInput),template:w.template??buildNuiteeTemplate(templateInput),sentAt:w.sentAt??null,executionSentAt:w.executionSentAt??null,servicingEnabled:config().NUITEE_SERVICING_ENABLED==="true"},
  reply:{text:w.replyText??null,at:w.replyAt??null,rejectionReason:w.rejectionReason??null},
  execution:{reply:w.executionReply??null,confirmedAt:w.executionConfirmedAt??null,customerConfirmationSentAt:w.customerConfirmationSentAt??null},
  log:w.log??[],
 };
}
function buildSubject(input:Parameters<typeof buildNuiteeTemplate>[0]){return subjectReference(input.requestId)+" "+input.categoryLabel+" — booking "+(input.bookingReference??"—")}

async function transition(r:Row,to:RequestStatus,w:Workflow,actor:string,note:string,unread=false){
 if(r.status!==to&&!allowedStatusChange(r.status as RequestStatus,to))throw new AppError("INVALID_INPUT",400);
 // A generic status update cannot manufacture a payment or close a paid request.
 if(to==="PAID_EXECUTE"&&w.payment?.status!=="paid")throw new AppError("INVALID_INPUT",400);
 if(r.status==="PAID_EXECUTE"&&to!=="PAID_EXECUTE"&&(to!=="CLOSED"||!w.executionConfirmedAt||!w.customerConfirmationSentAt))throw new AppError("INVALID_INPUT",400);
 const history=await unseal<History[]>(r.encryptedHistory);
 const now=new Date();
 w.log=[...(w.log??[]),{at:now.toISOString(),actor,event:note}].slice(-100);
 const [updated]=await db().update(requests).set({status:to,unread,version:r.version+1,encryptedWorkflow:await seal(w),encryptedHistory:await seal([...history,{status:to,message:note,at:now.toISOString(),actor}].slice(-50)),updatedAt:now})
  .where(and(eq(requests.id,r.id),eq(requests.version,r.version),eq(requests.status,r.status))).returning();
 if(!updated)throw new AppError("VERSION_CONFLICT",409);
 return updated;
}
async function addEvent(requestId:string,kind:"NUITEE_REPLY"|"REJECTED"|"CLOSED",dedupeKey:string,note:string){
 await db().insert(events).values({id:crypto.randomUUID(),requestId,kind,dedupeKey,unread:true,encryptedPayload:await seal({note})}).onConflictDoNothing();
}

/** One command function behind both the list button and the in-request button. */
export async function serviceCommand(input:z.infer<typeof serviceCommandSchema>,actor:string){
 const [r]=await db().select().from(requests).where(eq(requests.id,input.id)).limit(1);
 if(!r)throw new AppError("NOT_FOUND",404);
 const w=await workflowOf(r);
 if(w.commands?.[input.requestId])return adminServiceDetail(r.id,false); // idempotent replay
 if(r.version!==input.version)throw new AppError("VERSION_CONFLICT",409);
 const b=await bookingOf(r),j=journey(b),message=await unseal<string>(r.encryptedMessage);
 const templateInput={requestId:r.id,category:r.category as RequestCategory,categoryLabel:requestLabels[r.category as RequestCategory][1],bookingReference:b.reference,ticketNumber:j.ticketNumber,route:j.route,departure:j.departure,customerMessage:message};
 const done=async(updated:Row)=>{const w2=await workflowOf(updated);w2.commands={...(w2.commands??{}),[input.requestId]:input.action};await db().update(requests).set({encryptedWorkflow:await seal(w2)}).where(eq(requests.id,updated.id));return adminServiceDetail(updated.id,false)};
 switch(input.action){
  case "send-to-nuitee":{
   if(r.status!=="NEW")throw new AppError("INVALID_INPUT",400);
   const to=input.to??selectNuiteeAddress(j.departure),subject=input.subject??buildSubject(templateInput),text=input.text??buildNuiteeTemplate(templateInput);
   // The trial mailbox may be used before Nuitee confirms its channels; real Nuitee addresses stay gated.
   if(config().NUITEE_SERVICING_ENABLED!=="true"&&!isTestServicingAddress(to))throw new AppError("SERVICE_UNAVAILABLE",409);
   await sendSupportEmail(to,subject,text,"service-nuitee/"+input.requestId);
   w.nuiteeTo=to;w.subject=subject;w.template=text;w.sentAt=new Date().toISOString();
   return done(await transition(r,"AT_NUITEE",w,actor,"أُرسل الطلب إلى نويتي"));
  }
  case "record-reply":{
   if(r.status!=="AT_NUITEE"||!input.replyText)throw new AppError("INVALID_INPUT",400);
   return done(await applyNuiteeReply(r,input.replyText,actor));
  }
  case "link-reply":{
   if(!input.supportTicketId)throw new AppError("INVALID_INPUT",400);
   const [t]=await db().select().from(supportTickets).where(eq(supportTickets.id,input.supportTicketId)).limit(1);
   if(!t||t.serviceRequestId||!(r.status==="AT_NUITEE"||r.status==="PAID_EXECUTE"&&w.executionSentAt))throw new AppError("INVALID_INPUT",400);
   const [m]=await db().select().from(supportMessages).where(and(eq(supportMessages.ticketId,t.id),eq(supportMessages.direction,"IN"))).orderBy(desc(supportMessages.createdAt)).limit(1);
   if(!m)throw new AppError("NOT_FOUND",404);
   const p=await unseal<{from:string|null;text:string}>(m.encryptedPayload);
   if(!isAcceptedReplySender(p.from,w.nuiteeTo)||r.status==="PAID_EXECUTE"&&(!w.executionSentAt||m.createdAt.getTime()<Date.parse(w.executionSentAt)||!p.text.trim()))throw new AppError("INVALID_INPUT",400);
   await db().update(supportTickets).set({serviceRequestId:r.id}).where(and(eq(supportTickets.id,t.id),sql`${supportTickets.serviceRequestId} IS NULL`));
   if(r.status==="AT_NUITEE")return done(await applyNuiteeReply(r,p.text,actor));
   return done(await recordExecutionReply(r,p.text,t.id,m.createdAt));
  }
  case "save-quote":{
   if(r.status!=="NUITEE_REPLIED"||!input.amountMinor||!input.currency)throw new AppError("INVALID_INPUT",400);
   w.quote={amountMinor:input.amountMinor,currency:input.currency,expiresAt:input.quoteExpiresAt??null};
   return done(await transition(r,"NUITEE_REPLIED",w,actor,"حُفظ سعر نويتي"));
  }
  case "send-price":{
   if(r.status!=="NUITEE_REPLIED")throw new AppError("INVALID_INPUT",400);
   if(input.amountMinor&&input.currency)w.quote={amountMinor:input.amountMinor,currency:input.currency,expiresAt:input.quoteExpiresAt??w.quote?.expiresAt??null};
   if(!w.quote)throw new AppError("INVALID_INPUT",400);
   if(w.quote.expiresAt&&Date.parse(w.quote.expiresAt)<Date.now())throw new AppError("SERVICE_UNAVAILABLE",409);
   const d=b.encryptedDetails?await unseal<ReceiptDetails>(b.encryptedDetails):null;
   if(!d?.contact.email)throw new AppError("SERVICE_UNAVAILABLE",409);
   const amount=(w.quote.amountMinor/100).toFixed(2);
   await sendEmail(d.contact.email,"سعر طلب الخدمة "+requestReference(r.id),"وصلنا رد المزود على طلبك "+requestReference(r.id)+". السعر الكامل هو "+amount+" "+w.quote.currency+". ادخل إلى حجزك في موقع نشمي تكتس للموافقة والدفع أو رفض السعر. لن يتم تنفيذ أي تغيير قبل موافقتك ودفعك.","service-price/"+input.requestId);
   w.customerDecision="pending";
   return done(await transition(r,"AT_CUSTOMER",w,actor,"أُرسل السعر إلى العميل"));
  }
  case "send-execution":{
   if(r.status!=="PAID_EXECUTE"||w.payment?.status!=="paid"||!w.quote||w.executionSentAt)throw new AppError("INVALID_INPUT",400);
   const to=w.nuiteeTo??selectNuiteeAddress(j.departure);
   if(config().NUITEE_SERVICING_ENABLED!=="true"&&!isTestServicingAddress(to))throw new AppError("SERVICE_UNAVAILABLE",409);
   const text=input.text??buildExecutionTemplate({...templateInput,quoteAmount:(w.quote.amountMinor/100).toFixed(2),currency:w.quote.currency});
   await sendSupportEmail(to,input.subject??buildSubject(templateInput),text,"service-execution/"+r.id);
   w.executionSentAt=new Date().toISOString();w.nuiteeTo=to;
   w.commands={...(w.commands??{}),[input.requestId]:input.action};
   await transition(r,"PAID_EXECUTE",w,actor,"أُرسل أمر التنفيذ إلى نويتي — بانتظار تأكيد التنفيذ");
   return adminServiceDetail(r.id,false);
  }
  case "confirm-execution":{
   // Only an administrator reviewing a linked post-execution provider reply can confirm completion.
   if(r.status!=="PAID_EXECUTE"||w.payment?.status!=="paid"||!w.executionSentAt||!w.executionReply?.text)throw new AppError("INVALID_INPUT",400);
   const d=b.encryptedDetails?await unseal<ReceiptDetails>(b.encryptedDetails):null;
   if(!d?.contact.email)throw new AppError("SERVICE_UNAVAILABLE",409);
   const ar=d.language==="ar",ref=requestReference(r.id);
   const subject=ar?"تأكيد تنفيذ طلب الخدمة "+ref:"Service request completed "+ref;
   const text=ar?"تم تأكيد تنفيذ طلب الخدمة "+ref+" المرتبط بحجزك "+(b.reference??"—")+". يمكنك متابعة تفاصيل حجزك من موقع نشمي تكتس. شكرًا لاختيارك نشمي تكتس.":"Your service request "+ref+" for booking "+(b.reference??"—")+" has been confirmed as completed. You can review your booking in Nashmi Tickets. Thank you for choosing Nashmi Tickets.";
   // Stable key across retries; leave the request open if Resend does not accept the email.
   await sendSupportEmail(d.contact.email,subject,text,"service-completed/"+r.id);
   w.executionConfirmedAt=new Date().toISOString();w.customerConfirmationSentAt=w.executionConfirmedAt;
   w.commands={...(w.commands??{}),[input.requestId]:input.action};
   const updated=await transition(r,"CLOSED",w,actor,"تم تأكيد التنفيذ وإرسال رسالة التأكيد للعميل");
   await addEvent(r.id,"CLOSED","closed/"+r.id,"تم تنفيذ الطلب "+ref+" وأُرسل التأكيد للعميل.");
   return adminServiceDetail(updated.id,false);
  }
  case "reopen":{
   if(r.status!=="REJECTED")throw new AppError("INVALID_INPUT",400);
   w.rejectionReason=undefined;w.customerDecision=null;
   return done(await transition(r,"NEW",w,actor,input.note??"أُعيد فتح الطلب"));
  }
  case "close":{
   if(r.status==="CLOSED"||r.status==="PAID_EXECUTE"||w.payment?.status==="pending")throw new AppError("INVALID_INPUT",400);
   const updated=await transition(r,"CLOSED",w,actor,input.note??"أُغلق الطلب");
   await addEvent(r.id,"CLOSED","closed/"+input.requestId,"أُغلق الطلب "+requestReference(r.id)+".");
   return done(updated);
  }
 }
}
async function applyNuiteeReply(r:Row,text:string,actor:string){
 const w=await workflowOf(r),parsed=parseNuiteeReply(text);
 w.replyText=text.slice(0,20000);w.replyAt=new Date().toISOString();
 if(parsed.rejected){
  w.rejectionReason=text.slice(0,1200);
  const updated=await transition(r,"REJECTED",w,actor,"رفضت نويتي الطلب",true);
  await addEvent(r.id,"REJECTED","rejected/"+r.id+"/"+r.version,"رفضت نويتي الطلب "+requestReference(r.id)+".");
  return updated;
 }
 if(parsed.amountMinor&&parsed.currency)w.quote={amountMinor:parsed.amountMinor,currency:parsed.currency,expiresAt:parsed.expiresAt};
 const updated=await transition(r,"NUITEE_REPLIED",w,actor,"وصل رد نويتي",true);
 await addEvent(r.id,"NUITEE_REPLY","reply/"+r.id+"/"+r.version,"وصل رد نويتي للطلب "+requestReference(r.id)+(w.quote?". السعر "+(w.quote.amountMinor/100).toFixed(2)+" "+w.quote.currency+" — راجعه وأرسله للعميل.":"."));
 return updated;
}
async function recordExecutionReply(r:Row,text:string,ticketId:string,receivedAt:Date){
 const w=await workflowOf(r);
 // No automatic classification of arbitrary email text as successful execution.
 if(!w.executionSentAt||receivedAt.getTime()<Date.parse(w.executionSentAt)||!text.trim())return r;
 if(w.executionReply&&Date.parse(w.executionReply.at)>receivedAt.getTime())return r;
 w.executionReply={text:text.slice(0,20000),ticketId,at:receivedAt.toISOString()};
 return transition(r,"PAID_EXECUTE",w,"nuitee","وصل رد بشأن التنفيذ — راجع النتيجة قبل إغلاق الطلب",true);
}
/** Called from the existing inbox import: link a Nuitee reply by subject reference. Inbox page untouched. */
export async function linkInboundNuiteeReply(ticketId:string,sender:string|null,subject:string,text:string){
 const requestId=parseSubjectReference(subject);if(!requestId)return false;
 const [r]=await db().select().from(requests).where(eq(requests.id,requestId)).limit(1);
 if(!r)return false;
 const w=await workflowOf(r);
 if(!isAcceptedReplySender(sender,w.nuiteeTo))return false;
 await db().update(supportTickets).set({serviceRequestId:r.id}).where(and(eq(supportTickets.id,ticketId),sql`${supportTickets.serviceRequestId} IS NULL`));
 if(r.status==="AT_NUITEE")await applyNuiteeReply(r,text,"nuitee");
 else if(r.status==="PAID_EXECUTE"&&w.executionSentAt){
  const [t]=await db().select({serviceRequestId:supportTickets.serviceRequestId}).from(supportTickets).where(eq(supportTickets.id,ticketId)).limit(1);
  if(t?.serviceRequestId!==r.id)return false;
  const [m]=await db().select({createdAt:supportMessages.createdAt,payload:supportMessages.encryptedPayload}).from(supportMessages).where(and(eq(supportMessages.ticketId,ticketId),eq(supportMessages.direction,"IN"))).orderBy(desc(supportMessages.createdAt)).limit(1);
  if(m){const p=await unseal<{from:string|null;subject:string;text:string}>(m.payload);if(isAcceptedReplySender(p.from,w.nuiteeTo)&&parseSubjectReference(p.subject)===r.id)await recordExecutionReply(r,p.text,ticketId,m.createdAt);}
 }
 return true;
}
export async function unmatchedNuiteeReplies(){
 const rows=await db().select({id:supportTickets.id,mailbox:supportTickets.mailbox,updatedAt:supportTickets.updatedAt,contact:supportTickets.encryptedContact})
  .from(supportTickets).where(sql`${supportTickets.serviceRequestId} IS NULL`).orderBy(desc(supportTickets.updatedAt)).limit(50);
 const out:{id:string;mailbox:string;updatedAt:Date;email:string|null;subject:string}[]=[];
 for(const row of rows){const c=await unseal<{email:string|null;subject:string}>(row.contact);if(isAcceptedReplySender(c.email,testServicingAddress))out.push({id:row.id,mailbox:row.mailbox,updatedAt:row.updatedAt,email:c.email,subject:c.subject})}
 return out;
}
/** Customer approves/rejects the quoted price and pays inside the site through
    Nuitee post-booking extra charges (TRANSACTION_ID + payment SDK). PAID_EXECUTE
    is set only after the provider confirms the extra-charge batch. */
export async function customerDecision(input:z.infer<typeof customerDecisionSchema>,emailHash?:string){
 const [r]=await db().select({request:requests,booking:bookings}).from(requests).innerJoin(bookings,eq(bookings.id,requests.bookingId))
  .where(and(eq(requests.id,input.id),eq(bookings.emailHash,requireEmail(emailHash)))).limit(1);
 if(!r)throw new AppError("NOT_FOUND",404);
 const row=r.request,w=await workflowOf(row);
 if(w.commands?.[input.requestId])return view(row);
 if(row.version!==input.version)throw new AppError("VERSION_CONFLICT",409);
 if(row.status!=="AT_CUSTOMER"||!w.quote)throw new AppError("INVALID_INPUT",400);
 if(w.quote.expiresAt&&Date.parse(w.quote.expiresAt)<Date.now())throw new AppError("SERVICE_UNAVAILABLE",409);
 w.commands={...(w.commands??{}),[input.requestId]:input.decision};
 if(input.decision==="reject"){
  w.customerDecision="rejected";w.rejectionReason="رفض العميل السعر";
  const updated=await transition(row,"REJECTED",w,"customer","رفض العميل السعر",true);
  await addEvent(row.id,"REJECTED","customer-rejected/"+input.requestId,"رفض العميل سعر الطلب "+requestReference(row.id)+".");
  return view(updated);
 }
 if(config().NUITEE_EXTRA_PAYMENTS_ENABLED!=="true")throw new AppError("SERVICE_UNAVAILABLE",409);
 const b=r.booking;
 if(input.decision==="confirm-paid"){
  if(w.payment?.status!=="pending"||!w.payment.chargesId||!w.payment.transactionId||!b.providerId)throw new AppError("INVALID_INPUT",400);
  const res=await provider("/flights/bookings/"+encodeURIComponent(b.providerId)+"/extra-charges/charges",{chargesId:w.payment.chargesId,payment:{method:"TRANSACTION_ID",transactionId:w.payment.transactionId}});
  // Nuitee's confirmation endpoint persists the extra-charge batch. An HTTP 200,
  // empty result, old/mismatched charge or missing status is not proof of payment.
  const result=res?.data;
  const lines=result?.extraChargesDetails;
  const matching=Array.isArray(lines)?lines.filter((l:any)=>l?.chargesId===w.payment!.chargesId):[];
  if(result?.bookingId!==b.providerId||matching.length!==1||!matching.every((l:any)=>l.status==="paid"&&l.transactionId===w.payment!.transactionId&&l.paymentMethod==="TRANSACTION_ID"&&l.currency===w.quote!.currency&&typeof l.amount==="number"&&Number.isFinite(l.amount)&&Math.round(l.amount*100)===w.quote!.amountMinor))throw new AppError("PAYMENT_UNAVAILABLE",409);
  w.payment={status:"paid",providerRef:w.payment.transactionId,paidAt:new Date().toISOString(),chargesId:w.payment.chargesId,transactionId:w.payment.transactionId};
  w.customerDecision="approved";
  return view(await transition(row,"PAID_EXECUTE",w,"customer","دفع العميل سعر الطلب داخل الموقع",true));
 }
 if(w.payment?.status==="pending"&&w.payment.secretKey)return view(row);
 if(b.kind!=="flights"||!b.providerId)throw new AppError("PAYMENT_UNAVAILABLE",409);
 if(w.quote.currency!==b.currency)throw new AppError("PRICE_CHANGED",409);
 const res=await provider("/flights/bookings/"+encodeURIComponent(b.providerId)+"/extra-charges/precharges",{charges:[{description:"Nashmi Tickets service request "+requestReference(row.id),currency:w.quote.currency,amount:w.quote.amountMinor/100}],usePaymentSdk:true,paymentMethod:"TRANSACTION_ID"});
 const d=res?.data??res;
 if(!d?.chargesId||!d?.transactionId||!d?.secretKey)throw new AppError("PAYMENT_UNAVAILABLE",409);
 w.customerDecision="approved";
 w.payment={status:"pending",chargesId:String(d.chargesId),transactionId:String(d.transactionId),secretKey:String(d.secretKey)};
 return view(await transition(row,"AT_CUSTOMER",w,"customer","وافق العميل على السعر وبدأ الدفع داخل الموقع"));
}
export async function updateServiceRequest(input:z.infer<typeof updateServiceRequestSchema>,actor:string){
 const [r]=await db().select().from(requests).where(eq(requests.id,input.id)).limit(1);
 if(!r)throw new AppError("NOT_FOUND",404);
 if(r.version!==input.version)throw new AppError("VERSION_CONFLICT",409);
 const w=await workflowOf(r);
 if(input.status==="PAID_EXECUTE"||r.status==="PAID_EXECUTE"||w.payment?.status==="pending"&&input.status!==r.status)throw new AppError("INVALID_INPUT",400);
 return view(await transition(r,input.status,w,actor,input.message));
}
