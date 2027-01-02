import {randomUUID,createHash} from "node:crypto";
import {and,eq,inArray,lte,desc,asc,count,sql} from "drizzle-orm";
import {z} from "zod";
import {db} from "@/database/db";
import {supportTickets as tickets,supportMessages as messages,supportSyncState as syncState} from "@/database/schema";
import {hash,seal,unseal} from "../security/session";
import {AppError} from "../errors";
import {config} from "@/config/env";
import {mailboxRequest} from "./mailbox";
import {linkInboundNuiteeReply} from "../booking/service-requests";
export const mailboxes=["support@nashmitickets.com","booking@nashmitickets.com","info@nashmitickets.com"] as const;
export const statuses=["OPEN","WAITING","CLOSED"] as const;
const sourceId=z.string().regex(/^\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const email=z.email().max(254).transform(v=>v.trim().toLowerCase());
const attachment=z.object({index:z.number().int().nonnegative(),filename:z.string().nullable(),mimeType:z.string(),size:z.number().nonnegative()});
const source=z.object({id:sourceId,from:z.string(),to:z.enum(mailboxes),receivedAt:z.iso.datetime(),headerFrom:z.unknown().optional(),subject:z.string().default(""),text:z.string().default(""),html:z.string().default(""),messageId:z.string().nullable().optional(),inReplyTo:z.string().nullable().optional(),attachments:z.array(attachment).default([]),parseError:z.boolean().optional()});
type Contact={email:string|null;subject:string};
type Stored={from:string|null;to:string|null;subject:string;text:string;html?:string;messageId?:string|null;attachments?:z.infer<typeof attachment>[];truncated?:boolean;parseError?:boolean;replyHeaders?:Record<string,string>};
const maxBody=500000;
const clean=(s:string)=>s.replace(/[\r\n\x00-\x1f\x7f]/g," ").trim().slice(0,350);
const validMessageId=(s:unknown):string|null=>typeof s==="string"&&/^<[^<>\s\x00-\x1f\x7f]{1,250}>$/.test(s)?s:null;
const normalizedMessageId=(s:unknown)=>validMessageId(s)?.toLowerCase()??null;
function uuidFor(key:string){const h=createHash("sha256").update(key).digest("hex");return h.slice(0,8)+"-"+h.slice(8,12)+"-4"+h.slice(13,16)+"-a"+h.slice(17,20)+"-"+h.slice(20,32)}
function senderOf(raw:z.infer<typeof source>){const f=raw.headerFrom as {address?:unknown}|null;const result=email.safeParse(f?.address??raw.from);return result.success?result.data:null}
const reference=(id:string)=>"[NT-"+id+"]";
const ticketReference=(s:string)=>s.match(/\[NT-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/i)?.[1]?.toLowerCase();
const senderHashFor=(s:string)=>hash("email:"+s.trim().toLowerCase());
function threadHash(senderHash:string,mailbox:string,mid:string){return hash("support:message:"+senderHash+":"+mailbox+":"+mid)}
export async function importMail(value:unknown){
 const raw=source.parse(value),d=db();
 const [stored]=await d.select({id:messages.id,ticketId:messages.ticketId}).from(messages).where(eq(messages.inboundId,raw.id));if(stored)return stored.ticketId;
 const sender=senderOf(raw),senderHash=sender?senderHashFor(sender):hash("support:unknown:"+raw.id),subject=clean(raw.subject)||"(No subject)",mailbox=raw.to;
 const mid=normalizedMessageId(raw.messageId),parent=normalizedMessageId(raw.inReplyTo),messageHash=mid?threadHash(senderHash,mailbox,mid):null;
 let ticketId:string|undefined;
 // Match only the same sender AND recipient mailbox; a copied reference cannot join another customer's ticket.
 if(sender){
  const ref=ticketReference(subject);
  if(ref){const [x]=await d.select({id:tickets.id}).from(tickets).where(and(eq(tickets.id,ref),eq(tickets.senderHash,senderHash),eq(tickets.mailbox,mailbox)));ticketId=x?.id}
  if(!ticketId&&parent){const [x]=await d.select({id:tickets.id}).from(messages).innerJoin(tickets,eq(messages.ticketId,tickets.id)).where(and(eq(messages.messageHash,threadHash(senderHash,mailbox,parent)),eq(tickets.senderHash,senderHash),eq(tickets.mailbox,mailbox))).limit(1);ticketId=x?.id}
 }
 // Deterministic ticket/message IDs prevent concurrent syncs creating phantom duplicates.
 // Same Message-ID, mailbox and sender are treated as the same delivery; otherwise use the immutable storage ID.
 const deliveryKey=messageHash??hash("support:inbound:"+raw.id);
 const messageId=uuidFor("support-message:"+deliveryKey);
 const [duplicate]=await d.select({ticketId:messages.ticketId}).from(messages).where(eq(messages.id,messageId));if(duplicate)return duplicate.ticketId;
 ticketId??=uuidFor("support-ticket:"+deliveryKey);
 const receivedAt=new Date(raw.receivedAt),contact=await seal({email:sender,subject} satisfies Contact);
 const body=await seal({from:sender,to:mailbox,subject,text:(raw.text||raw.html.slice(0,maxBody).replace(/<[^<>]*>/g," ")).slice(0,maxBody),html:raw.html.slice(0,maxBody),messageId:validMessageId(raw.messageId),attachments:raw.attachments.map(a=>({...a,filename:a.filename?.slice(0,250)??null,mimeType:a.mimeType.slice(0,150)})),truncated:raw.text.length>maxBody||raw.html.length>maxBody,parseError:raw.parseError} satisfies Stored);
 // The whole insert/update is one atomic SQL statement. Only the successful new message may reopen its ticket.
 await d.execute(sql`WITH chosen AS (
  INSERT INTO support_tickets(id,mailbox,sender_hash,encrypted_contact,created_at,updated_at,unread,inbound_version)
  VALUES(${ticketId}::uuid,${mailbox},${senderHash},${contact},${receivedAt.toISOString()}::timestamptz,${receivedAt.toISOString()}::timestamptz,true,1)
  ON CONFLICT(id) DO NOTHING RETURNING id
 ), incoming AS (
  INSERT INTO support_messages(id,ticket_id,direction,inbound_id,message_hash,encrypted_payload,status,created_at)
  VALUES(${messageId}::uuid,${ticketId}::uuid,'IN',${raw.id},${messageHash},${body},'RECEIVED',${receivedAt.toISOString()}::timestamptz)
  ON CONFLICT DO NOTHING RETURNING ticket_id
 ) UPDATE support_tickets SET status='OPEN',unread=true,inbound_version=inbound_version+1,updated_at=GREATEST(updated_at,${receivedAt.toISOString()}::timestamptz)
 WHERE id IN (SELECT ticket_id FROM incoming) AND id NOT IN (SELECT id FROM chosen)`);
 // Link a Nuitee servicing reply to its service request by subject reference.
 // Sender must be Nuitee, or the trial mailbox for a request actually sent to it; inbox page unchanged.
 await linkInboundNuiteeReply(ticketId,sender,subject,(raw.text||"").slice(0,maxBody)).catch(()=>console.warn("nuitee_reply_link_failed"));
 return ticketId;
}
const pageResult=z.object({messages:z.array(z.object({id:sourceId})),cursor:z.string().nullable()});
async function importOne(id:string){
 const [existing]=await db().select({id:messages.id}).from(messages).where(eq(messages.inboundId,id));
 if(!existing){const response=await mailboxRequest({id});await importMail(await response.json())}
}
export async function syncSupportInbox(){
 if(!process.env.MAIL_INBOUND_TOKEN)return 0;
 let n=0;
 const pending=pageResult.parse(await (await mailboxRequest({pending:"1"})).json());
 for(const {id} of pending.messages.slice(0,25)){try{await importOne(id);await mailboxRequest({ack:id},"POST");n++}catch{console.warn("support_mail_import_failed")}}
 // Reconcile the original-message archive as well, so an interrupted index write cannot lose mail.
 const [state]=await db().select().from(syncState).where(eq(syncState.id,"archive"));
 if(state&&!state.cursor&&Date.now()-state.updatedAt.getTime()<10*60*1000)return n;
 const page=pageResult.parse(await (await mailboxRequest(state?.cursor?{cursor:state.cursor}:{})).json());
 let all=true;
 for(const {id} of page.messages){try{await importOne(id)}catch{all=false;console.warn("support_archive_import_failed")}}
 if(all)await db().insert(syncState).values({id:"archive",cursor:page.cursor,updatedAt:new Date()}).onConflictDoUpdate({target:syncState.id,set:{cursor:page.cursor,updatedAt:new Date()}});
 return n;
}
export async function unreadSupportCount(){const [r]=await db().select({n:count()}).from(tickets).where(eq(tickets.unread,true));return r.n}
export async function listSupport(page:number,status?:typeof statuses[number],mailbox?:typeof mailboxes[number]){
 const filter=and(status?eq(tickets.status,status):undefined,mailbox?eq(tickets.mailbox,mailbox):undefined),size=25,d=db();
 const [total]=await d.select({n:count()}).from(tickets).where(filter);
 const rows=await d.select().from(tickets).where(filter).orderBy(desc(tickets.updatedAt),desc(tickets.id)).limit(size).offset((page-1)*size);
 return {page,pageSize:size,total:total.n,rows:await Promise.all(rows.map(async ({encryptedContact,senderHash,inboundVersion,...r})=>({...r,...await unseal<Contact>(encryptedContact)})))};
}
async function ticket(id:string){const [r]=await db().select().from(tickets).where(eq(tickets.id,id));if(!r)throw new AppError("NOT_FOUND",404);return r}
export async function supportDetail(id:string,page=1){
 const {encryptedContact,senderHash,inboundVersion,...r}=await ticket(id),d=db(),size=50;
 const [total]=await d.select({n:count()}).from(messages).where(eq(messages.ticketId,id));
 const rows=await d.select().from(messages).where(eq(messages.ticketId,id)).orderBy(desc(messages.createdAt),desc(messages.id)).limit(size).offset((page-1)*size);
 const detail={...r,...await unseal<Contact>(encryptedContact),page,pageSize:size,total:total.n,messages:await Promise.all(rows.reverse().map(async row=>{const p=await unseal<Stored>(row.encryptedPayload);return {id:row.id,direction:row.direction,status:row.status,createdAt:row.createdAt,from:p.from,to:p.to,subject:p.subject,text:p.text,attachments:p.attachments??[],truncated:p.truncated,parseError:p.parseError,hasOriginal:!!row.inboundId}}))};
 if(page===1&&r.unread){const [marked]=await d.update(tickets).set({unread:false}).where(and(eq(tickets.id,id),eq(tickets.unread,true),eq(tickets.inboundVersion,inboundVersion))).returning({id:tickets.id});if(marked)detail.unread=false;}
 return detail;
}
export async function supportAttachment(ticketId:string,messageId:string,index:number|null){
 const [row]=await db().select().from(messages).where(and(eq(messages.id,messageId),eq(messages.ticketId,ticketId),eq(messages.direction,"IN")));
 if(!row?.inboundId)throw new AppError("NOT_FOUND",404);
 const p=await unseal<Stored>(row.encryptedPayload),attachment=index===null?null:p.attachments?.find(a=>a.index===index);
 if(index!==null&&!attachment)throw new AppError("NOT_FOUND",404);
 const r=await mailboxRequest({id:row.inboundId,...(index===null?{raw:"1"}:{attachment:String(index)})});
 const name=(attachment?.filename??(index===null?"message.eml":"attachment")).replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,120)||"attachment";
 return new Response(r.body,{headers:{"Cache-Control":"no-store","Content-Type":"application/octet-stream","Content-Disposition":'attachment; filename="'+name+'"',"X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox"}});
}
export const replySchema=z.object({ticketId:z.uuid(),requestId:z.uuid(),text:z.string().trim().min(1).max(20000)}).strict();
export async function queueReply(input:z.infer<typeof replySchema>){
 const t=await ticket(input.ticketId),contact=await unseal<Contact>(t.encryptedContact);
 if(!contact.email||!email.safeParse(contact.email).success)throw new AppError("INVALID_INPUT");
 const d=db(),[existing]=await d.select().from(messages).where(eq(messages.id,input.requestId));
 if(existing){if(existing.ticketId!==t.id||existing.direction!=="OUT")throw new AppError("INVALID_INPUT");return attemptReply(existing.id)}
 const [last]=await d.select().from(messages).where(and(eq(messages.ticketId,t.id),eq(messages.direction,"IN"))).orderBy(desc(messages.createdAt)).limit(1);
 const original=last?await unseal<Stored>(last.encryptedPayload):null,mid=validMessageId(original?.messageId);
 const subject="Re: "+reference(t.id)+" "+clean(contact.subject.replace(/^re:\s*/i,"").replace(/\[NT-[0-9a-f-]{36}\]/ig,"")).slice(0,260);
 const payload=await seal({from:t.mailbox,to:contact.email,subject,text:input.text,replyHeaders:mid?{"In-Reply-To":mid,References:mid}:undefined} satisfies Stored);
 await d.insert(messages).values({id:input.requestId,ticketId:t.id,direction:"OUT",encryptedPayload:payload,status:"NEEDS_RETRY",nextAttemptAt:new Date()}).onConflictDoNothing();
 const [queued]=await d.select().from(messages).where(eq(messages.id,input.requestId));if(queued?.ticketId!==t.id||queued.direction!=="OUT")throw new AppError("INVALID_INPUT");
 return attemptReply(input.requestId);
}
const retryWindow=23*60*60*1000;
export async function attemptReply(id:string,now=new Date()){
 const d=db(),lease=randomUUID(),deadline=new Date(now.getTime()-retryWindow);
 const eligible=and(eq(messages.id,id),eq(messages.direction,"OUT"),inArray(messages.status,["SENDING","NEEDS_RETRY"]),lte(messages.nextAttemptAt,now));
 await d.update(messages).set({status:"DELIVERY_REVIEW",leaseToken:null,nextAttemptAt:null}).where(and(eligible,lte(messages.firstAttemptAt,deadline)));
 const [r]=await d.update(messages).set({status:"SENDING",leaseToken:lease,nextAttemptAt:new Date(now.getTime()+120000),firstAttemptAt:sql`coalesce(${messages.firstAttemptAt},${now.toISOString()}::timestamptz)`,attemptCount:sql`${messages.attemptCount}+1`}).where(and(eligible,sql`(${messages.firstAttemptAt} IS NULL OR ${messages.firstAttemptAt} > ${deadline.toISOString()}::timestamptz)`)).returning();
 if(r){
  const claim=and(eq(messages.id,id),eq(messages.leaseToken,lease));
  let providerId:string|undefined;
  try{
   const p=await unseal<Stored>(r.encryptedPayload),key=config().RESEND_API_KEY;if(!key||!p.from||!p.to||!mailboxes.includes(p.from as typeof mailboxes[number]))throw new Error("email_unavailable");
   const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"support/"+id},body:JSON.stringify({from:"Nashmi Tickets <"+p.from+">",to:[p.to],reply_to:p.from,subject:p.subject,text:p.text,headers:p.replyHeaders}),signal:AbortSignal.timeout(10000)});
   const result=await response.json().catch(()=>null);if(!response.ok||typeof result?.id!=="string"||!result.id)throw new Error("email_unavailable");
   providerId=result.id;
  }catch{await d.update(messages).set({status:"NEEDS_RETRY",leaseToken:null,nextAttemptAt:new Date(now.getTime()+Math.min(60,2**Math.min(r.attemptCount,6))*60000)}).where(claim)}
  if(providerId){
   await d.execute(sql`WITH sent AS (UPDATE support_messages SET status='SENT',provider_message_id=${providerId},lease_token=NULL,next_attempt_at=NULL WHERE id=${id}::uuid AND lease_token=${lease} RETURNING ticket_id,created_at) UPDATE support_tickets SET status=CASE WHEN status='OPEN' AND updated_at<=sent.created_at THEN 'WAITING' ELSE status END,updated_at=GREATEST(support_tickets.updated_at,sent.created_at) FROM sent WHERE support_tickets.id=sent.ticket_id`);
  }
 }
 const [current]=await d.select({status:messages.status}).from(messages).where(eq(messages.id,id));return {id,status:current?.status??"NEEDS_RETRY"};
}
export async function retrySupportReplies(){if(!config().RESEND_API_KEY)return;const now=new Date(),rows=await db().select({id:messages.id}).from(messages).where(and(eq(messages.direction,"OUT"),inArray(messages.status,["SENDING","NEEDS_RETRY"]),lte(messages.nextAttemptAt,now))).orderBy(asc(messages.nextAttemptAt)).limit(10);for(const r of rows)await attemptReply(r.id,now).catch(()=>console.warn("support_reply_retry_failed"))}
export async function setSupportStatus(id:string,status:typeof statuses[number]){await ticket(id);await db().update(tickets).set({status,updatedAt:new Date()}).where(eq(tickets.id,id));return {ok:true}}
