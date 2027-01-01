import {retryDueEmails} from "../email/send";
import {and,desc,eq,ilike,or,sql,count,gte,lt,inArray,type SQL} from "drizzle-orm";
import {db} from "@/database/db";
import {bookings,bookingEvents,emailEvents,adminAudit,bookingDocumentJobs} from "@/database/schema";
import {AppError} from "../errors";
import {unseal} from "../security/session";
import {config} from "@/config/env";
import {audit} from "./audit";
import {can,type AdminRole} from "./roles";
import {z} from "zod";
export const listQuerySchema=z.object({q:z.string().trim().max(100).default(""),kind:z.enum(["all","flights","hotels","adventures"]).default("all"),status:z.string().regex(/^[A-Z_]{1,30}$|^all$/).default("all"),payment:z.string().regex(/^[A-Z_]{1,30}$|^all$/).default("all"),page:z.coerce.number().int().min(1).max(10000).default(1),from:z.iso.date().optional(),to:z.iso.date().optional()});
export type ListQuery=z.infer<typeof listQuerySchema>;
const pending=["PREBOOKING","PAYMENT_PENDING","BOOKING_PENDING","CANCEL_PENDING"];
const simpleFields={id:bookings.id,kind:bookings.kind,status:bookings.status,paymentStatus:bookings.paymentStatus,ticketStatus:bookings.ticketStatus,reference:bookings.reference,price:bookings.price,currency:bookings.currency,refund:bookings.refund,refundCurrency:bookings.refundCurrency,markup:bookings.markup,createdAt:bookings.createdAt,updatedAt:bookings.updatedAt,expiresAt:bookings.expiresAt,summary:bookings.summary,cancellation:bookings.cancellationDetails};
function detailsSummary(s:any){return {title:String(s?.title??"").slice(0,250),subtitle:String(s?.subtitle??"").slice(0,250),date:typeof s?.date==="string"?s.date:null,endDate:typeof s?.endDate==="string"?s.endDate:null,providerUpdates:s?.providerUpdates?{...s.providerUpdates,checkinSource:undefined}:undefined,segments:Array.isArray(s?.segments)?s.segments:undefined,commission:s?.commission&&Number.isFinite(s.commission.amount)&&s.commission.amount>=0&&/^[A-Z]{3}$/.test(s.commission.currency)?s.commission:null}}
function clean<T extends {summary:unknown}>(r:T){return {...r,summary:detailsSummary(r.summary)}}
export function filters(q:ListQuery):SQL|undefined{
 const f:SQL[]=[];if(q.kind!=="all")f.push(eq(bookings.kind,q.kind));if(q.status==="CANCELLATIONS")f.push(inArray(bookings.status,["CANCEL_PENDING","CANCELLED"]));else if(q.status!=="all")f.push(eq(bookings.status,q.status));if(q.payment!=="all")f.push(eq(bookings.paymentStatus,q.payment));
 if(q.from)f.push(gte(bookings.createdAt,new Date(q.from+"T00:00:00Z")));if(q.to)f.push(lt(bookings.createdAt,new Date(Date.parse(q.to+"T00:00:00Z")+86400000)));
 if(q.q){const p="%"+q.q.replace(/[\\%_]/g,x=>"\\"+x)+"%";f.push(or(ilike(bookings.reference,p),sql`${bookings.id}::text ILIKE ${p}`,sql`${bookings.summary}->>'title' ILIKE ${p}`,sql`${bookings.summary}->>'subtitle' ILIKE ${p}`)!)};
 return and(...f);
}
export async function listAdminBookings(q:ListQuery,max=40){const where=filters(q);const d=db();const [rows,[c]]=await d.batch([d.select(simpleFields).from(bookings).where(where).orderBy(desc(bookings.createdAt),desc(bookings.id)).limit(max).offset((q.page-1)*max),d.select({total:count()}).from(bookings).where(where)]);return {rows:rows.map(clean),total:Number(c.total),page:q.page,pageSize:max}}
export async function overview(){
 const d=db(),today=new Date();today.setUTCHours(0,0,0,0);const start=new Date(today.getTime()-6*86400000);
 const [counts,sales,days,recent,services]=await d.batch([
  d.select({status:bookings.status,n:count()}).from(bookings).groupBy(bookings.status),
  d.select({currency:bookings.currency,amount:sql<string>`coalesce(sum(${bookings.price}),0)::text`,count:count()}).from(bookings).where(and(eq(bookings.status,"CONFIRMED"),eq(bookings.paymentStatus,"CONFIRMED"))).groupBy(bookings.currency),
  d.select({day:sql<string>`to_char(${bookings.createdAt} at time zone 'UTC','YYYY-MM-DD')`,n:count()}).from(bookings).where(gte(bookings.createdAt,start)).groupBy(sql`to_char(${bookings.createdAt} at time zone 'UTC','YYYY-MM-DD')`),
  d.select(simpleFields).from(bookings).orderBy(desc(bookings.createdAt)).limit(8),
  d.select({kind:bookings.kind,n:count()}).from(bookings).groupBy(bookings.kind)
 ]);
 const byStatus=Object.fromEntries(counts.map(x=>[x.status,Number(x.n)]));return {total:Object.values(byStatus).reduce((a,b)=>a+b,0),confirmed:byStatus.CONFIRMED??0,pending:pending.reduce((a,b)=>a+(byStatus[b]??0),0),cancelled:byStatus.CANCELLED??0,sales,days:Array.from({length:7},(_,i)=>{const day=new Date(start.getTime()+i*86400000).toISOString().slice(0,10);return{day,n:Number(days.find(d=>d.day===day)?.n??0)}}),services,recent:recent.map(clean)}
}
export async function bookingDetail(id:string,actor:{id:string;role:AdminRole}){
 const d=db();const [b]=await d.select().from(bookings).where(eq(bookings.id,id)).limit(1);if(!b)throw new AppError("NOT_FOUND",404);
 const [events,emails]=await d.batch([d.select({status:bookingEvents.status,paymentStatus:bookingEvents.paymentStatus,createdAt:bookingEvents.createdAt}).from(bookingEvents).where(eq(bookingEvents.bookingId,id)).orderBy(desc(bookingEvents.createdAt)).limit(100),d.select({key:emailEvents.key,status:emailEvents.status,createdAt:emailEvents.createdAt}).from(emailEvents).where(eq(emailEvents.bookingId,id))]);
 let requestedMargins=null;if(can(actor.role,"finance")&&b.encryptedDetails){const d=await unseal<any>(b.encryptedDetails);if(d.requestedMargins)requestedMargins=d.requestedMargins}let contact=null;if(can(actor.role,"customers")&&b.encryptedDetails){const raw=await unseal<any>(b.encryptedDetails);contact={name:[raw.contact?.firstName,raw.contact?.lastName].filter(Boolean).join(" "),email:raw.contact?.email??"",phone:[raw.contact?.phoneCountryCode,raw.contact?.phoneNumber].filter(Boolean).join(" "),guestCount:Array.isArray(raw.guests)?raw.guests.length:0};await audit(actor.id,"booking.contact_viewed",id)}
 // Explicit allowlist; never return provider IDs, tokens, payment secret, encrypted payload, passport numbers or customer session identifiers.
 return {id:b.id,kind:b.kind,status:b.status,paymentStatus:b.paymentStatus,ticketStatus:b.ticketStatus,reference:b.reference,price:b.price,currency:b.currency,refund:b.refund,refundCurrency:b.refundCurrency,markup:b.markup,createdAt:b.createdAt,updatedAt:b.updatedAt,expiresAt:b.expiresAt,summary:detailsSummary(b.summary),cancellation:b.cancellationDetails,events,emails,contact,requestedMargins};
}
export async function customers(page:number){const d=db();const [r]=await d.execute(sql`SELECT count(DISTINCT email_hash)::int AS total FROM bookings`).then(x=>x.rows);
 const res=await d.execute(sql`SELECT id,created_at,booking_count FROM (SELECT DISTINCT ON (email_hash) id, created_at, count(*) OVER(PARTITION BY email_hash)::int AS booking_count FROM bookings ORDER BY email_hash,created_at DESC) latest ORDER BY created_at DESC LIMIT 40 OFFSET ${(page-1)*40}`);
 const rows=res.rows.map(x=>({bookingId:x.id,createdAt:x.created_at,bookingCount:x.booking_count}));return {rows,total:Number(r.total),page,pageSize:40}
}
export async function customerDetail(bookingId:string,actor:{id:string;role:AdminRole}){const d=db();const [b]=await d.select({emailHash:bookings.emailHash}).from(bookings).where(eq(bookings.id,bookingId));if(!b)throw new AppError("NOT_FOUND",404);const rows=await d.select(simpleFields).from(bookings).where(eq(bookings.emailHash,b.emailHash)).orderBy(desc(bookings.createdAt)).limit(100);const latest=await bookingDetail(bookingId,actor);return {contact:latest.contact,bookings:rows.map(clean)}}
export async function financialReport(q:ListQuery){
 const d=db();const where=filters(q);
 const result=await d.select({currency:bookings.currency,total:count(),confirmed:sql<number>`count(*) FILTER(WHERE ${bookings.status}='CONFIRMED' AND ${bookings.paymentStatus}='CONFIRMED')::int`,sales:sql<string>`coalesce(sum(${bookings.price}) FILTER(WHERE ${bookings.status}='CONFIRMED' AND ${bookings.paymentStatus}='CONFIRMED'),0)::text`,commissionReported:sql<string>`coalesce(sum(CASE WHEN ${bookings.status}='CONFIRMED' AND ${bookings.paymentStatus}='CONFIRMED' AND ${bookings.summary}->'commission'->>'currency'=${bookings.currency} AND jsonb_typeof(${bookings.summary}->'commission'->'amount')='number' THEN (${bookings.summary}->'commission'->>'amount')::numeric ELSE 0 END),0)::text`,commissionCount:sql<number>`count(*) FILTER (WHERE ${bookings.status}='CONFIRMED' AND ${bookings.paymentStatus}='CONFIRMED' AND ${bookings.summary}->'commission'->>'currency'=${bookings.currency} AND jsonb_typeof(${bookings.summary}->'commission'->'amount')='number')::int`}).from(bookings).where(where).groupBy(bookings.currency);
 // The status flag alone is not financial evidence. Require matching entitlement,
 // transfer, currency and an issuance timestamp, and separate unresolved amounts.
 const issuedProof=sql`(${bookings.paymentStatus}='REFUND_ISSUED' AND ${bookings.refundCurrency}=${bookings.currency} AND ${bookings.refund}>0 AND ${bookings.cancellationDetails}->>'refundIssuedAt' IS NOT NULL AND ${bookings.cancellationDetails}->>'attention' IS NULL AND ${bookings.cancellationDetails}->'final'->>'destination'='original_payment' AND ${bookings.cancellationDetails}->'final'->'refund'->>'currency'=${bookings.currency} AND ${bookings.cancellationDetails}->'transferred'->>'currency'=${bookings.currency} AND CASE WHEN jsonb_typeof(${bookings.cancellationDetails}->'final'->'refund'->'amount')='number' AND jsonb_typeof(${bookings.cancellationDetails}->'transferred'->'amount')='number' THEN (${bookings.cancellationDetails}->'final'->'refund'->>'amount')::numeric=${bookings.refund} AND (${bookings.cancellationDetails}->'transferred'->>'amount')::numeric=${bookings.refund} ELSE false END) IS TRUE`;
 const needsReview=sql`(${bookings.paymentStatus}='REFUND_REVIEW' OR (${bookings.paymentStatus}='REFUND_ISSUED' AND NOT (${issuedProof})))`;
 const refunds=await d.select({
  currency:bookings.currency,count:count(),
  amount:sql<string>`coalesce(sum(${bookings.refund}) FILTER(WHERE ${bookings.refundCurrency}=${bookings.currency}),0)::text`,
  issued:sql<string>`coalesce(sum(${bookings.refund}) FILTER(WHERE ${issuedProof}),0)::text`,
  pending:sql<string>`coalesce(sum(${bookings.refund}) FILTER(WHERE ${bookings.paymentStatus}='REFUND_PENDING' AND ${bookings.refundCurrency}=${bookings.currency}),0)::text`,
  review:sql<string>`coalesce(sum(${bookings.refund}) FILTER(WHERE ${needsReview} AND ${bookings.refundCurrency}=${bookings.currency}),0)::text`,
  unknown:sql<number>`count(*) FILTER(WHERE ${bookings.refund} IS NULL OR ${bookings.refundCurrency} IS DISTINCT FROM ${bookings.currency})::int`,
  reviewCount:sql<number>`count(*) FILTER(WHERE ${needsReview})::int`
 }).from(bookings).where(and(where,inArray(bookings.status,["CANCEL_PENDING","CANCELLED"]))).groupBy(bookings.currency);
 return {currencies:result,refunds}
}
export async function listEmail(page:number){const d=db();const [rows,[n],documents]=await d.batch([d.select({key:emailEvents.key,bookingId:emailEvents.bookingId,status:emailEvents.status,createdAt:emailEvents.createdAt,attemptCount:emailEvents.attemptCount,nextAttemptAt:emailEvents.nextAttemptAt}).from(emailEvents).orderBy(desc(emailEvents.createdAt)).limit(40).offset((page-1)*40),d.select({total:count()}).from(emailEvents),d.select({key:bookingDocumentJobs.key,bookingId:bookingDocumentJobs.bookingId,status:bookingDocumentJobs.status,attempts:bookingDocumentJobs.attempts}).from(bookingDocumentJobs).where(inArray(bookingDocumentJobs.status,["WAITING","DOCUMENT_REVIEW"])).orderBy(bookingDocumentJobs.nextAttemptAt).limit(20)]);const c=config();return {rows,documents,total:n.total,page,pageSize:40,configured:!!(c.RESEND_API_KEY&&c.EMAIL_FROM)}}
export async function retryEmail(actor:string,id:string){const c=config();if(!c.RESEND_API_KEY||!c.EMAIL_FROM)throw new AppError("EMAIL_UNAVAILABLE",503);const [row]=await db().select({id:bookings.id}).from(bookings).where(eq(bookings.id,id));if(!row)throw new AppError("NOT_FOUND",404);await audit(actor,"email.retry",id);if(!await retryDueEmails(id))throw new AppError("EMAIL_UNAVAILABLE",503);return {ok:true}}
export async function listAudit(page:number){const d=db();const [rows,[n]]=await d.batch([d.select().from(adminAudit).orderBy(desc(adminAudit.createdAt)).limit(40).offset((page-1)*40),d.select({total:count()}).from(adminAudit)]);return {rows,total:n.total,page,pageSize:40}}

