import {describe,it,expect,vi,beforeAll,afterAll,beforeEach} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {eq} from "drizzle-orm";
import * as schema from "../src/database/schema";
const mock=vi.hoisted(()=>({db:null as any}));
vi.mock("@/database/db",()=>({db:()=>mock.db}));
vi.mock("@/config/env",()=>({config:()=>({RESEND_API_KEY:"test",EMAIL_FROM:"Nashmi Tickets <support@nashmitickets.com>",SUPPORT_EMAIL:"support@nashmitickets.com",SESSION_SECRET:"s".repeat(32),PII_ENCRYPTION_KEY:"a".repeat(64),NUITEE_SERVICING_ENABLED:"true",NUITEE_EXTRA_PAYMENTS_ENABLED:"true",NUITEE_API_KEY:"sand_test",sandbox:true})}));
import {seal,hash} from "../src/server/security/session";
import {adminServiceBoxes,adminServiceQueue,adminServiceDetail,serviceCommand,customerDecision,linkInboundNuiteeReply,updateServiceRequest} from "../src/server/booking/service-requests";
import {serviceBoxes,selectNuiteeAddress,buildNuiteeTemplate,parseNuiteeReply,parseSubjectReference,servicingAddresses,testServicingAddress,isAcceptedReplySender} from "../src/shared/service-workflow";
let pg:PGlite;
beforeAll(async()=>{pg=new PGlite();await pg.exec("CREATE ROLE nashmi_runtime");for(const m of ["0001_init","0004_cancellations","0009_booking_service_requests","0015_support_email","0016_customer_service_workflow","0017_support_unread"])await pg.exec(readFileSync("migrations/"+m+".sql","utf8"));mock.db=drizzle(pg,{schema})},30000);
beforeEach(async()=>{await pg.exec("TRUNCATE service_request_events,support_messages,support_tickets,booking_service_requests,bookings CASCADE");vi.unstubAllGlobals()});
afterAll(async()=>{vi.unstubAllGlobals();await pg.close()});
async function seed(status="NEW"){
 const bookingId=randomUUID(),id=randomUUID(),email="customer@example.test",providerId=randomUUID();
 await mock.db.insert(schema.bookings).values({id:bookingId,owner:"o",emailHash:hash("email:"+email),offerKey:bookingId,kind:"flights",status:"CONFIRMED",paymentStatus:"CONFIRMED",ticketStatus:"TICKETED",price:"100",currency:"EUR",providerId,markup:"0",reference:"FH-TEST-1",summary:{title:"AMM IST",date:"2027-01-20",segments:[{origin:"AMM",destination:"IST",flight:"PC1",departure:"2027-01-20T10:00:00Z"}]},encryptedDetails:await seal({contact:{email,firstName:"Ahmad",lastName:"Khalil",phoneCountryCode:"+962",phoneNumber:"790000001"},language:"ar",passengers:[{firstName:"Ahmad",lastName:"Khalil"}]})});
 await mock.db.insert(schema.bookingServiceRequests).values({id,bookingId,category:"name_correction",status,encryptedMessage:await seal("My name is Ahmad Khalel, passport says Ahmad Khalil"),encryptedHistory:await seal([]),encryptedWorkflow:await seal({quote:null,customerDecision:null,payment:{status:"none"},commands:{},log:[]})});
 return {id,bookingId,email,providerId};
}
describe("service workflow logic",()=>{
 it("has exactly seven boxes in the approved order",()=>{
  expect(serviceBoxes.map(b=>b.key)).toEqual(["new","at-nuitee","nuitee-replies","at-customer","paid-execute","rejected","closed"]);
  expect(serviceBoxes.map(b=>b.action?.[0]??null)).toEqual(["إرسال إلى نويتي",null,"إرسال السعر إلى العميل",null,"إرسال أمر التنفيذ إلى نويتي",null,null]);
 });
 it("selects Nuitee address by departure proximity",()=>{
  const now=new Date("2027-01-10T00:00:00Z");
  expect(selectNuiteeAddress("2027-01-20T00:00:00Z",now)).toBe("flights@nuitee.com");
  expect(selectNuiteeAddress("2027-01-11T00:00:00Z",now)).toBe("priorityflights@nuitee.com");
  expect(selectNuiteeAddress("2027-01-10T03:00:00Z",now)).toBe("flights.emergency@nuitee.com");
  expect(selectNuiteeAddress("2027-01-09T00:00:00Z",now)).toBe("flights.inflight@nuitee.com");
 });
 it("template asks permission, full price incl. EUR 25 fee, expiry, no execution before written approval, contact us only",()=>{
  const id=randomUUID(),text=buildNuiteeTemplate({requestId:id,category:"name_correction",categoryLabel:"Name correction",bookingReference:"FH-1",ticketNumber:null,route:"AMM → IST",departure:"2027-01-20",customerMessage:"fix my name"});
  expect(text).toContain("EUR 25");expect(text).toContain("Do not execute");expect(text).toContain("communicate with us only");expect(text).toContain("[NT-"+id+"]");
  expect(parseSubjectReference("Re: [NT-"+id+"] x")).toBe(id);
 });
 it("parses quote and rejection conservatively",()=>{
  expect(parseNuiteeReply("Permitted. Total cost 25.00 EUR, valid until 2027-01-15")).toMatchObject({rejected:false,amountMinor:2500,currency:"EUR"});
  expect(parseNuiteeReply("This name change is not permitted by the airline")).toMatchObject({rejected:true});
 });
 it("full journey: new → at Nuitee → reply → price → customer rejects → reopen, with unread and no double send",async()=>{
  const {id,email}=await seed();
  let boxes=await adminServiceBoxes();expect(boxes[0]).toMatchObject({key:"new",total:1,unread:1});
  expect((await adminServiceQueue(1,"new")).rows.map(r=>r.id)).toEqual([id]);
  expect((await adminServiceQueue(1,"at-nuitee")).rows).toEqual([]);
  const f=vi.fn(async()=>new Response(JSON.stringify({id:"resend-1"})));vi.stubGlobal("fetch",f);
  const detail=await adminServiceDetail(id);expect(detail.unread).toBe(false);expect(detail.customer.email).toBe(email);expect(detail.customer.phone).toContain("+962");
  boxes=await adminServiceBoxes();expect(boxes[0].unread).toBe(0);
  const cmd=randomUUID();
  const sent=await serviceCommand({id,version:1,requestId:cmd,action:"send-to-nuitee"},"admin");
  expect(sent.status).toBe("AT_NUITEE");expect(f).toHaveBeenCalledTimes(1);
  const payload=JSON.parse((f.mock.calls as any)[0][1].body);
  expect(payload.from).toContain("support@nashmitickets.com");expect(payload.reply_to).toBe("support@nashmitickets.com");
  expect(payload.subject).toContain("[NT-"+id+"]");expect(payload.text).toContain("Do not execute");
  // replay same command: no second email
  await serviceCommand({id,version:1,requestId:cmd,action:"send-to-nuitee"},"admin");expect(f).toHaveBeenCalledTimes(1);
  expect((await adminServiceQueue(1,"new")).rows).toEqual([]);
  expect((await adminServiceQueue(1,"at-nuitee")).rows.map(r=>r.id)).toEqual([id]);
  // Nuitee reply linked by subject reference, sender verified
  expect(await linkInboundNuiteeReply(randomUUID(),"evil@example.test","Re: [NT-"+id+"]","Total 25 EUR")).toBe(false);
  const ticketId=randomUUID();await mock.db.insert(schema.supportTickets).values({id:ticketId,mailbox:"support@nashmitickets.com",senderHash:"h",encryptedContact:await seal({email:"flights@nuitee.com",subject:"Re"})});
  expect(await linkInboundNuiteeReply(ticketId,"flights@nuitee.com","Re: [NT-"+id+"]","Permitted. Total cost 25.00 EUR, valid until 2027-01-15")).toBe(true);
  boxes=await adminServiceBoxes();expect(boxes[2]).toMatchObject({key:"nuitee-replies",total:1,unread:1});
  const replied=await adminServiceDetail(id);expect(replied.status).toBe("NUITEE_REPLIED");expect(replied.quote).toMatchObject({amountMinor:2500,currency:"EUR"});
  const priced=await serviceCommand({id,version:replied.version,requestId:randomUUID(),action:"send-price"},"admin");
  expect(priced.status).toBe("AT_CUSTOMER");expect(f).toHaveBeenCalledTimes(2);
  // another customer cannot decide
  await expect(customerDecision({id,version:priced.version,requestId:randomUUID(),decision:"reject"},hash("email:other@example.test"))).rejects.toThrow("NOT_FOUND");
  const rejected=await customerDecision({id,version:priced.version,requestId:randomUUID(),decision:"reject"},hash("email:"+email));
  expect(rejected.status).toBe("REJECTED");
  boxes=await adminServiceBoxes();expect(boxes[5]).toMatchObject({key:"rejected",total:1,unread:1});
  expect((await adminServiceQueue(1,"rejected")).rows.map(r=>r.id)).toEqual([id]);
  const reopened=await serviceCommand({id,version:rejected.version,requestId:randomUUID(),action:"reopen"},"admin");
  expect(reopened.status).toBe("NEW");
 });
 it("execution waits for a verified provider reply and customer email before closing",async()=>{
  const {id,email}=await seed("PAID_EXECUTE");
  await expect(serviceCommand({id,version:1,requestId:randomUUID(),action:"send-execution"},"admin")).rejects.toThrow("INVALID_INPUT");
  await mock.db.update(schema.bookingServiceRequests).set({encryptedWorkflow:await seal({quote:{amountMinor:2500,currency:"EUR",expiresAt:null},customerDecision:"approved",payment:{status:"paid",providerRef:"x"},commands:{},log:[],nuiteeTo:"flights@nuitee.com"})}).where(eq(schema.bookingServiceRequests.id,id));
  let failMail=false;
  const f=vi.fn(async(_url:string,_init:any)=>failMail?new Response("unavailable",{status:503}):new Response(JSON.stringify({id:"resend-final"})));vi.stubGlobal("fetch",f);
  const cmd=randomUUID();
  const sent=await serviceCommand({id,version:1,requestId:cmd,action:"send-execution"},"admin");
  expect(sent.status).toBe("PAID_EXECUTE");expect(sent.nuitee.executionSentAt).toBeTruthy();expect(f).toHaveBeenCalledTimes(1);
  expect((await adminServiceQueue(1,"paid-execute")).rows[0]).toMatchObject({id,executionSentAt:sent.nuitee.executionSentAt});
  expect((await adminServiceBoxes())[6].total).toBe(0);
  await serviceCommand({id,version:1,requestId:cmd,action:"send-execution"},"admin");
  await expect(serviceCommand({id,version:sent.version,requestId:randomUUID(),action:"send-execution"},"admin")).rejects.toThrow("INVALID_INPUT");
  await expect(serviceCommand({id,version:sent.version,requestId:randomUUID(),action:"confirm-execution"},"admin")).rejects.toThrow("INVALID_INPUT");
  await expect(serviceCommand({id,version:sent.version,requestId:randomUUID(),action:"close"},"admin")).rejects.toThrow("INVALID_INPUT");
  await expect(updateServiceRequest({id,version:sent.version,status:"CLOSED",message:"manual close"},"admin")).rejects.toThrow("INVALID_INPUT");
  expect(f).toHaveBeenCalledTimes(1);
  const ticketId=randomUUID(),subject="Re: [NT-"+id+"]",from="flights@nuitee.com",text="The name correction has been completed.";
  await mock.db.insert(schema.supportTickets).values({id:ticketId,mailbox:"support@nashmitickets.com",senderHash:"h",encryptedContact:await seal({email:from,subject})});
  await mock.db.insert(schema.supportMessages).values({id:randomUUID(),ticketId,direction:"IN",inboundId:randomUUID(),encryptedPayload:await seal({from,subject,text}),status:"RECEIVED",createdAt:new Date(Date.parse(sent.nuitee.executionSentAt!)+1000)});
  expect(await linkInboundNuiteeReply(ticketId,"evil@example.test",subject,text)).toBe(false);
  expect(await linkInboundNuiteeReply(ticketId,from,subject,text)).toBe(true);
  const replied=await adminServiceDetail(id);expect(replied.status).toBe("PAID_EXECUTE");expect(replied.execution.reply?.text).toBe(text);
  expect((await adminServiceBoxes())[6].total).toBe(0);expect(f).toHaveBeenCalledTimes(1);
  failMail=true;
  await expect(serviceCommand({id,version:replied.version,requestId:randomUUID(),action:"confirm-execution"},"admin")).rejects.toThrow("EMAIL_UNAVAILABLE");
  expect((await adminServiceDetail(id)).status).toBe("PAID_EXECUTE");
  failMail=false;const completion=randomUUID();
  const closed=await serviceCommand({id,version:replied.version,requestId:completion,action:"confirm-execution"},"admin");
  expect(closed.status).toBe("CLOSED");expect(closed.execution.customerConfirmationSentAt).toBeTruthy();
  const payload=JSON.parse(f.mock.calls[2][1].body);expect(payload.to).toEqual([email]);expect(payload.subject).toContain("تأكيد تنفيذ");
  expect(f.mock.calls[1][1].headers["Idempotency-Key"]).toBe(f.mock.calls[2][1].headers["Idempotency-Key"]);
  await serviceCommand({id,version:replied.version,requestId:completion,action:"confirm-execution"},"admin");expect(f).toHaveBeenCalledTimes(3);
  expect((await adminServiceBoxes())[6]).toMatchObject({key:"closed",total:1,unread:1});
 });
 it("trial mailbox is the fifth To option, never auto-selected, sends and its reply links only when it was the recipient",async()=>{
  expect(servicingAddresses.map(a=>a.value)).toEqual(["flights@nuitee.com","priorityflights@nuitee.com","flights.emergency@nuitee.com","flights.inflight@nuitee.com",testServicingAddress]);
  const now=new Date("2027-01-10T00:00:00Z");
  for(const dep of [null,"2027-01-20T00:00:00Z","2027-01-11T00:00:00Z","2027-01-10T03:00:00Z","2027-01-09T00:00:00Z"])
   expect(selectNuiteeAddress(dep,now)).not.toBe(testServicingAddress);
  expect(isAcceptedReplySender(testServicingAddress,testServicingAddress)).toBe(true);
  expect(isAcceptedReplySender(testServicingAddress,"flights@nuitee.com")).toBe(false);
  expect(isAcceptedReplySender("evil@example.test",testServicingAddress)).toBe(false);
  expect(isAcceptedReplySender("flights@nuitee.com","flights@nuitee.com")).toBe(true);
  const {id}=await seed();
  const detail=await adminServiceDetail(id);
  expect(detail.nuitee.addresses.map(a=>a.value)).toContain(testServicingAddress);
  expect(detail.nuitee.to).not.toBe(testServicingAddress);
  const f=vi.fn(async()=>new Response(JSON.stringify({id:"resend-test"})));vi.stubGlobal("fetch",f);
  const sent=await serviceCommand({id,version:1,requestId:randomUUID(),action:"send-to-nuitee",to:testServicingAddress},"admin");
  expect(sent.status).toBe("AT_NUITEE");expect(f).toHaveBeenCalledTimes(1);
  const payload=JSON.parse((f.mock.calls as any)[0][1].body);
  expect(payload.to).toEqual([testServicingAddress]);
  expect(payload.from).toContain("support@nashmitickets.com");expect(payload.reply_to).toBe("support@nashmitickets.com");
  expect(payload.subject).toContain("[NT-"+id+"]");
  // a stranger replying with the reference is refused
  expect(await linkInboundNuiteeReply(randomUUID(),"evil@example.test","Re: [NT-"+id+"]","Total 25 EUR")).toBe(false);
  // Amir replies from the trial mailbox: linked as the Nuitee reply
  const ticketId=randomUUID();await mock.db.insert(schema.supportTickets).values({id:ticketId,mailbox:"support@nashmitickets.com",senderHash:"h2",encryptedContact:await seal({email:testServicingAddress,subject:"Re"})});
  expect(await linkInboundNuiteeReply(ticketId,testServicingAddress,"Re: [NT-"+id+"]","Permitted. Total cost 25.00 EUR, valid until 2027-01-15")).toBe(true);
  const replied=await adminServiceDetail(id);expect(replied.status).toBe("NUITEE_REPLIED");expect(replied.quote).toMatchObject({amountMinor:2500,currency:"EUR"});
  // the same trial mailbox is refused for a request that was sent to Nuitee, not to it
  const other=await seed();
  await serviceCommand({id:other.id,version:1,requestId:randomUUID(),action:"send-to-nuitee"},"admin");
  expect(await linkInboundNuiteeReply(randomUUID(),testServicingAddress,"Re: [NT-"+other.id+"]","Total 25 EUR")).toBe(false);
  expect((await adminServiceDetail(other.id)).status).toBe("AT_NUITEE");
 });

 it("customer pays inside the site via Nuitee extra charges and only then reaches paid-execute",async()=>{
  const {id,email,providerId}=await seed("AT_CUSTOMER");
  const [row]=await mock.db.select().from(schema.bookingServiceRequests).where(eq(schema.bookingServiceRequests.id,id));
  await mock.db.update(schema.bookingServiceRequests).set({encryptedWorkflow:await seal({quote:{amountMinor:2500,currency:"EUR",expiresAt:null},customerDecision:"pending",payment:{status:"none"},commands:{},log:[],nuiteeTo:"flights@nuitee.com"})}).where(eq(schema.bookingServiceRequests.id,id));
  const calls:any[]=[];
  const charge={chargesId:"ch-1",transactionId:"tr-1",paymentMethod:"TRANSACTION_ID",status:"paid",amount:25,currency:"EUR"};
  let reply:any={data:{bookingId:providerId,extraChargesDetails:[charge]}};
  const f=vi.fn(async(url:string,init:any)=>{calls.push([url,JSON.parse(init.body)]);
   if(String(url).includes("/extra-charges/precharges"))return new Response(JSON.stringify({data:{chargesId:"ch-1",transactionId:"tr-1",secretKey:"pi_secret",paymentTypes:["TRANSACTION_ID"]}}));
   return new Response(JSON.stringify(reply))});
  vi.stubGlobal("fetch",f);
  const approved=await customerDecision({id,version:row.version,requestId:randomUUID(),decision:"approve-pay"},hash("email:"+email));
  expect(approved.paymentEnabled).toBe(true);expect(approved.paymentStatus).toBe("pending");
  expect(approved.paymentSession).toMatchObject({secretKey:"pi_secret"});
  expect(calls[0][0]).toContain("/extra-charges/precharges");
  expect(calls[0][1]).toMatchObject({usePaymentSdk:true,paymentMethod:"TRANSACTION_ID",charges:[{amount:25,currency:"EUR"}]});
  await expect(updateServiceRequest({id,version:approved.version,status:"PAID_EXECUTE",message:"manual payment"},"admin")).rejects.toThrow("INVALID_INPUT");
  for(const bad of [{},{data:{bookingId:providerId,extraChargesDetails:[]}},{data:{bookingId:providerId,extraChargesDetails:[{...charge,status:undefined}]}},{data:{bookingId:providerId,extraChargesDetails:[{...charge,status:"awaiting_payment"}]}},{data:{bookingId:providerId,extraChargesDetails:[{...charge,amount:24}]}},{data:{bookingId:providerId,extraChargesDetails:[{...charge,currency:"USD"}]}},{data:{bookingId:providerId,extraChargesDetails:[{...charge,transactionId:"different"}]}},{data:{bookingId:providerId,extraChargesDetails:[{...charge,chargesId:"different"}]}},{data:{bookingId:providerId,extraChargesDetails:[{...charge,paymentMethod:"CREDIT"}]}},{data:{bookingId:"different",extraChargesDetails:[charge]}}]){
   reply=bad;
   await expect(customerDecision({id,version:approved.version,requestId:randomUUID(),decision:"confirm-paid"},hash("email:"+email))).rejects.toThrow("PAYMENT_UNAVAILABLE");
   const still=await adminServiceDetail(id);expect(still.status).toBe("AT_CUSTOMER");expect(still.paymentStatus).toBe("pending");
  }
  reply={data:{bookingId:providerId,extraChargesDetails:[charge]}};
  const paid=await customerDecision({id,version:approved.version,requestId:randomUUID(),decision:"confirm-paid"},hash("email:"+email));
  expect(paid.status).toBe("PAID_EXECUTE");expect(paid.paymentStatus).toBe("paid");
  expect(calls[1][0]).toContain("/extra-charges/charges");
  expect(calls[1][1]).toEqual({chargesId:"ch-1",payment:{method:"TRANSACTION_ID",transactionId:"tr-1"}});
  const boxes=await adminServiceBoxes();expect(boxes[4]).toMatchObject({key:"paid-execute",total:1,unread:1});
 });
});
