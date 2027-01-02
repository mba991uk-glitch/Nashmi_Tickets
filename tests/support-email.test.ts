import {describe,it,expect,vi,beforeAll,afterAll,beforeEach} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {eq} from "drizzle-orm";
import * as schema from "../src/database/schema";
const mock=vi.hoisted(()=>({db:null as any}));
vi.mock("@/database/db",()=>({db:()=>mock.db}));
vi.mock("@/config/env",()=>({config:()=>({RESEND_API_KEY:"test",SESSION_SECRET:"s".repeat(32),PII_ENCRYPTION_KEY:"a".repeat(64)})}));
import {importMail,listSupport,supportDetail,unreadSupportCount,queueReply,attemptReply,setSupportStatus,syncSupportInbox,supportAttachment} from "../src/server/support/service";
import {withMailbox} from "../src/server/support/mailbox";
let pg:PGlite;
beforeAll(async()=>{pg=new PGlite();await pg.exec("CREATE ROLE nashmi_runtime");for(const m of ["0001_init","0009_booking_service_requests","0015_support_email","0016_customer_service_workflow","0017_support_unread"])await pg.exec(readFileSync("migrations/"+m+".sql","utf8"));mock.db=drizzle(pg,{schema})},30000);
beforeEach(async()=>{await pg.exec("TRUNCATE support_messages,support_tickets,support_sync_state");vi.unstubAllGlobals()});
afterAll(async()=>{vi.unstubAllGlobals();await pg.close()});
function mail(over:Record<string,unknown>={}){return {id:Date.now()+"-"+randomUUID(),from:"customer@example.test",to:"support@nashmitickets.com",receivedAt:new Date().toISOString(),headerFrom:{address:"customer@example.test"},subject:"Need assistance",text:"Private booking issue",html:"<p>Private booking issue</p>",messageId:"<"+randomUUID()+"@example.test>",attachments:[{index:0,filename:"test.txt",mimeType:"text/plain",size:3}],...over}}
describe("support inbound and replies",()=>{
 it("counts unread conversations once, clears on view, and re-notifies only for a new inbound message",async()=>{
  const first=mail(),id=await importMail(first);expect(await unreadSupportCount()).toBe(1);expect((await listSupport(1)).rows[0].unread).toBe(true);
  await importMail(first);expect(await unreadSupportCount()).toBe(1);
  await supportDetail(id,2);expect(await unreadSupportCount()).toBe(1);
  expect((await supportDetail(id)).unread).toBe(false);expect(await unreadSupportCount()).toBe(0);
  await importMail(first);expect(await unreadSupportCount()).toBe(0);
  const next=mail({subject:"Re: [NT-"+id+"] Need assistance",inReplyTo:first.messageId});await importMail(next);expect(await unreadSupportCount()).toBe(1);
  await importMail(mail());expect(await unreadSupportCount()).toBe(2);
  await supportDetail(id);expect(await unreadSupportCount()).toBe(1);
 });
 it("creates one ticket for duplicate delivery and stores PII encrypted",async()=>{const m=mail();const ids=await Promise.all([importMail(m),importMail(m)]);expect(ids[0]).toBe(ids[1]);expect((await listSupport(1)).total).toBe(1);const row=(await mock.db.select().from(schema.supportMessages))[0];expect(row.encryptedPayload).not.toContain("Private booking issue");expect((await supportDetail(ids[0])).messages[0].text).toBe("Private booking issue");expect((await supportDetail(ids[0])).messages[0].attachments[0].filename).toBe("test.txt")});
 it("threads subsequent reply only for the same sender and mailbox, and reopens closed tickets",async()=>{const first=mail(),id=await importMail(first);await setSupportStatus(id,"CLOSED");const same=await importMail(mail({subject:"Re: [NT-"+id+"] Need assistance",inReplyTo:first.messageId}));expect(same).toBe(id);expect((await supportDetail(id)).status).toBe("OPEN");const other=await importMail(mail({subject:"Re: [NT-"+id+"] Need assistance",from:"other@example.test",headerFrom:{address:"other@example.test"},inReplyTo:first.messageId}));expect(other).not.toBe(id);const otherbox=await importMail(mail({subject:"Re: [NT-"+id+"]",to:"booking@nashmitickets.com",inReplyTo:first.messageId}));expect(otherbox).not.toBe(id);expect((await supportDetail(id)).total).toBe(2)});
 it("sends from the ticket mailbox through Resend, preserves reply headers and deduplicates retries",async()=>{const first=mail({to:"booking@nashmitickets.com"}),id=await importMail(first),requestId=randomUUID();const f=vi.fn(async()=>new Response(JSON.stringify({id:"resend-1"})));vi.stubGlobal("fetch",f);await Promise.all([queueReply({ticketId:id,requestId,text:"Hello"}),queueReply({ticketId:id,requestId,text:"Hello"})]);expect(f).toHaveBeenCalledTimes(1);const init=(f.mock.calls as any)[0][1];const payload=JSON.parse(init.body);expect(payload.from).toBe("Nashmi Tickets <booking@nashmitickets.com>");expect(payload.to).toEqual(["customer@example.test"]);expect(payload.reply_to).toBe("booking@nashmitickets.com");expect(payload.subject).toContain("[NT-"+id+"]");expect(payload.headers["In-Reply-To"]).toBe(first.messageId);expect(init.headers["Idempotency-Key"]).toBe("support/"+requestId);expect((await supportDetail(id)).messages.at(-1)?.status).toBe("SENT");await queueReply({ticketId:id,requestId,text:"Hello"});expect(f).toHaveBeenCalledTimes(1)});
 it("keeps uncertain outgoing deliveries for safe retry, never repeats beyond idempotency window",async()=>{const id=await importMail(mail()),requestId=randomUUID(),f=vi.fn().mockRejectedValue(new Error("network"));vi.stubGlobal("fetch",f);expect((await queueReply({ticketId:id,requestId,text:"Hello"})).status).toBe("NEEDS_RETRY");const [row]=await mock.db.select().from(schema.supportMessages).where(eq(schema.supportMessages.id,requestId));await attemptReply(requestId,new Date(row.firstAttemptAt.getTime()+24*60*60*1000));expect(f).toHaveBeenCalledTimes(1);expect((await supportDetail(id)).messages.at(-1)?.status).toBe("DELIVERY_REVIEW")});
 it("synchronizes and acknowledges only after storage; attachments require the right ticket",async()=>{const m=mail(),previous=process.env.MAIL_INBOUND_TOKEN;process.env.MAIL_INBOUND_TOKEN="test";const calls:string[]=[];const binding={fetch:async(req:Request)=>{const u=new URL(req.url);calls.push(req.method+u.search);if(req.method==="POST"){expect((await listSupport(1)).total).toBe(1);return Response.json({ok:true})}if(u.searchParams.has("attachment"))return new Response("abc");if(u.searchParams.has("id"))return Response.json(m);return Response.json({messages:[{id:m.id}],cursor:null})}};try{await withMailbox(binding,()=>syncSupportInbox());expect(calls).toContain("POST?ack="+m.id);const r=(await listSupport(1)).rows[0],message=(await supportDetail(r.id)).messages[0];await expect(supportAttachment(randomUUID(),message.id,0)).rejects.toThrow("NOT_FOUND");expect(await (await withMailbox(binding,()=>supportAttachment(r.id,message.id,0))).text()).toBe("abc")}finally{if(previous===undefined)delete process.env.MAIL_INBOUND_TOKEN;else process.env.MAIL_INBOUND_TOKEN=previous}});
});
