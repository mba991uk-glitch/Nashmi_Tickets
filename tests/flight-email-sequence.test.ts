import {it,expect,vi,beforeAll,afterAll} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {eq} from "drizzle-orm";
import * as schema from "../src/database/schema";
const mock=vi.hoisted(()=>({db:null as any,provider:vi.fn()}));
vi.mock("@/database/db",()=>({db:()=>mock.db}));
vi.mock("@/config/env",()=>({config:()=>({RESEND_API_KEY:"test",EMAIL_FROM:"Nashmi <test@example.com>",APP_URL:"https://nashmitickets.com",PII_ENCRYPTION_KEY:"a".repeat(64),sandbox:true})}));
vi.mock("../src/server/providers/nuitee/client",()=>({provider:mock.provider}));
import {seal} from "../src/server/security/session";
import {queueBookingRequest,queueDocuments,recoverNewNotifications,processDocumentJobs} from "../src/server/documents/jobs";
import {PDFDocument} from "pdf-lib";
let pg:PGlite;
beforeAll(async()=>{pg=new PGlite();await pg.exec("CREATE ROLE nashmi_runtime");for(const name of ["0001_init","0004_cancellations","0010_email_outbox"])await pg.exec(readFileSync("migrations/"+name+".sql","utf8"));mock.db=drizzle(pg,{schema})},30000);
afterAll(async()=>{vi.unstubAllGlobals();await pg.close()});

it("sends one paid booking receipt and exactly two PDFs only after ticket proof, even on repeat recovery",async()=>{
 const id=randomUUID(),passengers=[{firstName:"Sara",lastName:"Martinez"}],details={language:"ar",contact:{...passengers[0],email:"sample@example.com"},passengers};
 const fetcher=vi.fn(async(_url:unknown,_init:unknown)=>Response.json({id:randomUUID()}));vi.stubGlobal("fetch",fetcher);
 const [initial]=await mock.db.insert(schema.bookings).values({id,owner:id,emailHash:id,offerKey:id,kind:"flights",status:"BOOKING_PENDING",paymentStatus:"VERIFYING",price:"100",currency:"USD",markup:"7",summary:{kind:"flights",title:"Airline",date:"2027-01-03"},providerId:id,reference:"ABCDEF",encryptedDetails:await seal(details)}).returning();
 const rows=async()=>await mock.db.select().from(schema.emailEvents);
 const jobs=async()=>await mock.db.select().from(schema.bookingDocumentJobs);
 const update=async(status:string,paymentStatus:string,ticketStatus:string)=>{
  const [b]=await mock.db.update(schema.bookings).set({status,paymentStatus,ticketStatus}).where(eq(schema.bookings.id,id)).returning();
  await mock.db.insert(schema.bookingEvents).values({id:randomUUID(),bookingId:id,status,paymentStatus});return b;
 };
 await queueBookingRequest(initial);await recoverNewNotifications();expect(await rows()).toHaveLength(0);
 await update("BOOKING_PENDING","CONFIRMED","NOT_ISSUED");await recoverNewNotifications();
 expect((await rows()).map((r:any)=>r.key)).toEqual(["payment/"+id]);expect(fetcher).toHaveBeenCalledTimes(1);expect(await jobs()).toHaveLength(0);
 const confirmed=await update("CONFIRMED","CONFIRMED","NOT_ISSUED");await queueDocuments(confirmed);await recoverNewNotifications();expect(await jobs()).toHaveLength(0);
 // A provider booking identifier alone may set TICKETED; require actual ticket data before emailing either PDF.
 const issued=await update("CONFIRMED","CONFIRMED","TICKETED");await queueDocuments(issued);await recoverNewNotifications();
 expect(await jobs()).toHaveLength(2);
 const record={bookingId:id,status:"CONFIRMED",airlineLocators:[{airlinePnr:"ABCDEF"}],passengers,journey:{segments:[{originCode:"AMM",destinationCode:"IST",departureTime:"2027-01-03T10:00:00+03:00",arrivalTime:"2027-01-03T12:00:00+03:00",direction:"OUTBOUND",carrier:{marketingCode:"RJ",marketingName:"Royal Jordanian"},flight:{marketingNumber:"123"},duration:{minutes:120}}]}};
 mock.provider.mockResolvedValue({data:record});await processDocumentJobs();expect(fetcher).toHaveBeenCalledTimes(1);
 await mock.db.update(schema.bookingDocumentJobs).set({nextAttemptAt:new Date(0)});
 mock.provider.mockResolvedValue({data:{...record,ticketData:{tickets:[{passenger:passengers[0],ticketNumber:"1234567890123"}]}}});
 await processDocumentJobs();await recoverNewNotifications();await processDocumentJobs();
 expect(fetcher).toHaveBeenCalledTimes(3);
 expect((await rows()).map((r:any)=>r.key).sort()).toEqual(["payment/","flight-confirmation/","flight-ticket/"].map(k=>k+id).sort());
 const payloads=fetcher.mock.calls.map(([,init])=>JSON.parse((init as RequestInit).body as string));
 expect(payloads[0].subject).toContain("استلام طلب الحجز والدفع");expect(payloads[0].attachments).toBeUndefined();
 expect(payloads.slice(1).map(p=>p.attachments[0].filename).sort()).toEqual(["Nashmi-flight-confirmation.pdf","Nashmi-flight-ticket.pdf"]);
 for(const p of payloads.slice(1))expect((await PDFDocument.load(Buffer.from(p.attachments[0].content,"base64"))).getPageCount()).toBeGreaterThan(0);
});
