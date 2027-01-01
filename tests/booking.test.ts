import {describe,it,expect,beforeAll,afterAll} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {hotelRefund,normalizeStatus,canRestartUnpaid} from "../src/server/booking/service";
let db:PGlite;
beforeAll(async()=>{db=new PGlite();await db.exec(readFileSync("migrations/0001_init.sql","utf8"))},30000);
afterAll(()=>db.close());
describe("booking state and protection",()=>{
 it("unconfirmed response cannot become paid",()=>expect(normalizeStatus({status:"PENDING_CONFIRMATION"},"flights")).toEqual({status:"BOOKING_PENDING",paymentStatus:"VERIFYING",ticketStatus:"NOT_ISSUED"}));
 it("confirmed flight is not ticketed by assumption",()=>expect(normalizeStatus({status:"CONFIRMED"},"flights").ticketStatus).toBe("NOT_ISSUED"));
 it("explicit ticketed status",()=>expect(normalizeStatus({status:"TICKETED"},"flights").ticketStatus).toBe("TICKETED"));
 it("hotel cancellation uses latest effective policy",()=>expect(hotelRefund(120,"USD",[{tag:"RFN",rules:[{cancelTime:"2027-02-01 10:00:00",amount:40,currency:"USD"},{cancelTime:"2027-02-08 10:00:00",amount:120,currency:"USD"}]}],Date.parse("2027-02-04T00:00Z"))).toBe(80));
 it("unknown refund policy does not fabricate a quote",()=>expect(hotelRefund(120,"USD",[])).toBeNull());
 it("prebooking duplicate is denied and payment claim can only succeed once",async()=>{
  const id=randomUUID(),insert="INSERT INTO bookings(id,owner,email_hash,offer_key,kind,status,price,currency,markup,summary) VALUES ($1,'session','mail','offer','flights','PAYMENT_PENDING',100,'USD',7,'{}') ON CONFLICT DO NOTHING RETURNING id";
  expect((await db.query(insert,[id])).rows).toHaveLength(1);
  expect((await db.query(insert,[randomUUID()])).rows).toHaveLength(0);
  const claim="UPDATE bookings SET status='BOOKING_PENDING' WHERE id=$1 AND status='PAYMENT_PENDING' RETURNING id";
  expect((await db.query(claim,[id])).rows).toHaveLength(1);
  expect((await db.query(claim,[id])).rows).toHaveLength(0);
 });
 it("allows reopening before the payment secret is exposed, never after",async()=>{
  const id=randomUUID();
  await db.query("INSERT INTO bookings(id,owner,email_hash,offer_key,kind,status,payment_status,price,currency,markup,summary) VALUES ($1,'session','mail','edit-offer','flights','PAYMENT_PENDING','READY',100,'USD',7,'{}')",[id]);
  const reopen="UPDATE bookings SET status='EXTRAS_PENDING',payment_status='NONE' WHERE id=$1 AND status='PAYMENT_PENDING' AND payment_status='READY' RETURNING id";
  const issue="UPDATE bookings SET payment_status='AWAITING_CUSTOMER' WHERE id=$1 AND status='PAYMENT_PENDING' AND payment_status='READY' RETURNING id";
  expect((await db.query(reopen,[id])).rows).toHaveLength(1);
  expect((await db.query(issue,[id])).rows).toHaveLength(0);
  await db.query("UPDATE bookings SET status='PAYMENT_PENDING',payment_status='READY' WHERE id=$1",[id]);
  expect((await db.query(issue,[id])).rows).toHaveLength(1);
  expect((await db.query(reopen,[id])).rows).toHaveLength(0);
 });

});


it("accepts hotel succeeded independently of the booking state",()=>{
 expect(normalizeStatus({status:"CONFIRMED",paymentStatus:"succeeded"},"hotels").paymentStatus).toBe("CONFIRMED");
 expect(normalizeStatus({status:"PENDING_CONFIRMATION",paymentStatus:"succeeded"},"flights").paymentStatus).toBe("VERIFYING");
});

describe("safe retry after failed checkout",()=>{
 const base={status:"PREBOOK_FAILED",paymentStatus:"NONE",ticketStatus:"NOT_ISSUED",providerId:null,reference:null,expiresAt:null};
 it("releases a failed prebook without deleting history",()=>expect(canRestartUnpaid(base)).toBe(true));
 it("restarts an uncharged extras failure and a price change",()=>{
  for(const status of ["EXTRAS_UNKNOWN","PRICE_CHANGED"])expect(canRestartUnpaid({...base,status})).toBe(true);
 });
 it("restarts expired drafts only before payment credentials were exposed",()=>{
  const expiresAt=new Date(10);
  expect(canRestartUnpaid({...base,status:"EXTRAS_PENDING",expiresAt},20)).toBe(true);
  expect(canRestartUnpaid({...base,status:"PAYMENT_PENDING",paymentStatus:"READY",expiresAt},20)).toBe(true);
  expect(canRestartUnpaid({...base,status:"PAYMENT_PENDING",paymentStatus:"AWAITING_CUSTOMER",expiresAt},20)).toBe(false);
  expect(canRestartUnpaid({...base,status:"EXTRAS_PENDING",expiresAt},5)).toBe(false);
 });
 it("never restarts pending, confirmed, cancelled, or referenced bookings",()=>{
  for(const status of ["PREBOOKING","EXTRAS_UPDATING","BOOKING_PENDING","CONFIRMED","CANCELLED"])expect(canRestartUnpaid({...base,status})).toBe(false);
  expect(canRestartUnpaid({...base,providerId:"provider"})).toBe(false);
  expect(canRestartUnpaid({...base,reference:"ABC"})).toBe(false);
  expect(canRestartUnpaid({...base,ticketStatus:"TICKETED"})).toBe(false);
  expect(canRestartUnpaid({...base,paymentStatus:"VERIFYING"})).toBe(false);
 });
});
