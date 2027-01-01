import {it,expect,vi,beforeAll,afterAll} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import * as schema from "../src/database/schema";
const mock=vi.hoisted(()=>({db:null as any}));
vi.mock("@/database/db",()=>({db:()=>mock.db}));
import {withConfirmationEmail} from "../src/server/email/confirmation-status";
let client:PGlite;
beforeAll(async()=>{client=new PGlite();await client.exec(readFileSync("migrations/0001_init.sql","utf8"));await client.exec(readFileSync("migrations/0004_cancellations.sql","utf8"));await client.exec("CREATE ROLE nashmi_runtime");await client.exec(readFileSync("migrations/0010_email_outbox.sql","utf8"));mock.db=drizzle(client,{schema})},30000);
afterAll(async()=>client.close());
it("reports only a sent confirmation for the exact authorized, paid and confirmed booking",async()=>{
 const rows=await Promise.all(["CONFIRMED","CONFIRMED","CONFIRMED","BOOKING_PENDING","CANCELLED","CONFIRMED"].map(async(status,i)=>{
  const id=randomUUID(),paymentStatus=i===5?"VERIFYING":"CONFIRMED";
  await mock.db.insert(schema.bookings).values({id,owner:id,emailHash:id,offerKey:id,kind:"flights",status,paymentStatus,price:"100",currency:"USD",markup:"0",summary:{},encryptedDetails:"sandbox"});
  await mock.db.insert(schema.emailEvents).values({bookingId:id,key:(i===2?"confirmation/":"flight-confirmation/")+id,status:i===1?"NEEDS_RETRY":"SENT"});
  return {id,kind:"flights",status,paymentStatus};
 }));
 const result=await withConfirmationEmail(rows);
 expect(result.map(b=>b.confirmationEmailSent)).toEqual([true,false,false,undefined,undefined,undefined]);
});
it("does not prevent booking reads if email lookup fails",async()=>{
 const backup=mock.db;mock.db={select:()=>{throw Error("unavailable")}};
 try{const b={id:randomUUID(),status:"CONFIRMED",paymentStatus:"CONFIRMED"};expect(await withConfirmationEmail([b])).toEqual([b])}finally{mock.db=backup}
});
