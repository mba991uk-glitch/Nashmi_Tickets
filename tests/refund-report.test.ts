import {describe,it,expect,vi,beforeAll,afterAll} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import * as schema from "../src/database/schema";
const mock=vi.hoisted(()=>({db:null as any}));
vi.mock("@/database/db",()=>({db:()=>mock.db}));
import {financialReport,listQuerySchema} from "../src/server/admin/data";
let pg:PGlite;
beforeAll(async()=>{pg=new PGlite();await pg.exec(readFileSync("migrations/0001_init.sql","utf8"));await pg.exec(readFileSync("migrations/0004_cancellations.sql","utf8"));mock.db=drizzle(pg,{schema})},30000);
afterAll(async()=>pg.close());
describe("refund financial reporting",()=>{
 it("separates entitlement, verified issuance, pending and review by currency; excludes unknown values",async()=>{
  for(const [currency,status,refund,evidence] of [
   ["USD","REFUND_ISSUED",80,true],["USD","REFUND_PENDING",40,false],["USD","REFUND_REVIEW",20,false],["USD","REFUND_ISSUED",10,false],["USD","REFUND_REVIEW",null,false],["EUR","REFUND_PENDING",25,false]
  ] as const){
   const id=randomUUID(),money={amount:refund,currency};
   await mock.db.insert(schema.bookings).values({id,owner:id,emailHash:id,offerKey:id,kind:"hotels",status:"CANCELLED",paymentStatus:status,price:"100",currency,markup:"0",summary:{},refund:refund===null?null:String(refund),refundCurrency:refund===null?null:currency,cancellationDetails:evidence?{final:{refund:money,destination:"original_payment"},transferred:money,refundIssuedAt:"2026-12-29T10:00:00Z",attention:null}:{}});
  }
  const r=await financialReport(listQuerySchema.parse({}));
  const usd=r.refunds.find(x=>x.currency==="USD")!;
  expect([usd.amount,usd.issued,usd.pending,usd.review].map(Number)).toEqual([150,80,40,30]);
  expect(usd.unknown).toBe(1);expect(usd.reviewCount).toBe(3);
  const eur=r.refunds.find(x=>x.currency==="EUR")!;expect(Number(eur.pending)).toBe(25);expect(Number(eur.issued)).toBe(0);
 });
});
