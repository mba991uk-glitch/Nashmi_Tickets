import {describe,it,expect,vi,beforeAll,afterAll} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import * as schema from "../src/database/schema";
const mock=vi.hoisted(()=>({db:null as any}));
vi.mock("@/database/db",()=>({db:()=>mock.db}));
import {financeDashboard,financialEvidenceExport} from "../src/server/admin/finance-report";
import {saveFinanceEvidence,financeEvidence} from "../src/server/admin/finance-evidence";
import {financeEvidenceSchema,evidenceNet,validEvidenceCurrency,dateWindow} from "../src/server/admin/finance-model";
import {listQuerySchema} from "../src/server/admin/data";
import {operationsCenter} from "../src/server/admin/operations-center";
import {providerOperation,trackUsage} from "../src/server/providers/nuitee/usage";
import {parseCommissionReport} from "../src/server/admin/provider-commission";
import {selectedMarkup,flightMargins} from "../src/server/providers/nuitee/search";
import {can} from "../src/server/admin/roles";
let pg:PGlite;
const q=listQuerySchema.parse({});
const money=(amount:number,currency:string)=>({amount,currency});
async function booking(currency:string,status="CONFIRMED",paymentStatus="CONFIRMED",summary:Record<string,unknown>={},extra:Record<string,unknown>={}){
 const id=randomUUID();await mock.db.insert(schema.bookings).values({id,owner:id,emailHash:id,offerKey:id,kind:"flights",status,paymentStatus,price:"100",currency,markup:"7",summary,providerId:"p-"+id,...extra});return id;
}
beforeAll(async()=>{pg=new PGlite();await pg.exec("CREATE ROLE nashmi_runtime");for(const m of ["0001_init","0002_admin","0004_cancellations","0009_booking_service_requests","0010_email_outbox","0011_finance_operations"])await pg.exec(readFileSync("migrations/"+m+".sql","utf8"));mock.db=drizzle(pg,{schema})},30000);
afterAll(async()=>pg.close());
describe("phase 08 finance and operations",()=>{
 it("keeps currencies and unknown amounts separate and uses only latest evidence",async()=>{
  const id=await booking("USD","CONFIRMED","CONFIRMED",{commission:money(10,"USD"),financials:{captured:money(98,"USD")}});
  await booking("USD","CONFIRMED","CONFIRMED",{commission:money(5,"EUR")});
  await booking("EUR","CONFIRMED","CONFIRMED",{commission:money(12,"EUR")});
  const base={bookingId:id,version:0,commissionDue:10,commissionPaid:4,providerFees:2,otherCosts:null,complete:false,evidenceRef:"Settlement 001"};
  await saveFinanceEvidence("tester",base);
  let r=await financeDashboard(q,"day");let usd=r.totals.find(x=>x.currency==="USD")!;
  expect([usd.gross_sales,usd.captured,usd.expected_commission,usd.due,usd.paid,usd.outstanding,usd.captured_difference].map(Number)).toEqual([200,98,10,10,4,6,2]);expect(usd.reconciled_net).toBeNull();expect(usd.captured_count).toBe(1);
  await saveFinanceEvidence("tester",{...base,version:1,commissionPaid:10,otherCosts:1,complete:true,evidenceRef:"Settlement 002"});
  await expect(saveFinanceEvidence("tester",{...base,version:1})).rejects.toMatchObject({code:"VERSION_CONFLICT"});
  r=await financeDashboard(q,"month");usd=r.totals.find(x=>x.currency==="USD")!;
  expect([usd.due,usd.paid,usd.reconciled_net,usd.net_count].map(Number)).toEqual([10,10,7,1]);expect(r.totals.find(x=>x.currency==="EUR")!.paid).toBeNull();
  expect((await financeEvidence(id)).history.length).toBe(2);expect((await financialEvidenceExport(q)).rows.find(x=>x.id===id)?.version).toBe(2);
  expect((await pg.query("SELECT action FROM admin_audit WHERE action='finance.evidence_recorded'")).rows).toHaveLength(2);
 });
 it("keeps sold history and unresolved refunds distinct",async()=>{
  const id=await booking("CAD","CANCELLED","REFUND_REVIEW",{}, {refund:"20",refundCurrency:"CAD"});
  await mock.db.insert(schema.bookingEvents).values({id:randomUUID(),bookingId:id,status:"CONFIRMED",paymentStatus:"CONFIRMED"});
  const v={bookingId:id,version:0,commissionDue:0,commissionPaid:0,providerFees:2,otherCosts:0,complete:true,evidenceRef:"Review 001"};
  await expect(saveFinanceEvidence("tester",v)).rejects.toMatchObject({code:"FINANCE_UNRESOLVED"});
  const r=await financeDashboard(q,"year");expect(Number(r.totals.find(x=>x.currency==="CAD")!.gross_sales)).toBe(100);expect(r.totals.find(x=>x.currency==="CAD")!.reconciled_net).toBeNull();expect(Number(r.refunds.find(x=>x.currency==="CAD")!.review)).toBe(20);
 });
 it("requires complete evidence and currency-appropriate precision",()=>{
  const a={bookingId:randomUUID(),version:0,commissionDue:1.123,commissionPaid:1.123,providerFees:0,otherCosts:0,complete:true,evidenceRef:"reference 1"};
  expect(financeEvidenceSchema.safeParse(a).success).toBe(true);expect(validEvidenceCurrency(a,"USD")).toBe(false);expect(validEvidenceCurrency(a,"JOD")).toBe(true);expect(evidenceNet(a,"JOD")).toBe(1.123);
  expect(financeEvidenceSchema.safeParse({...a,otherCosts:null}).success).toBe(false);expect(dateWindow("2026-02-30","2026-03-01")).toBe(false);
 });
 it("records only sanitized usage aggregates and surfaces operations",async()=>{
  expect(providerOperation("/flights/bookings/private-id/cancellations?token=secret","GET")).toBe("flight_cancel_quote");
  expect(providerOperation("/unknown/private-id","GET")).toBe("other");
  await trackUsage("flight_search",200,100);await trackUsage("flight_search",429,200);await trackUsage("flight_search",null,300);
  const x=await operationsCenter();expect(x.usage.find(r=>r.operation==="flight_search")).toMatchObject({requests:3,failures:2,rate_limited:1,transport_failures:1,avg_ms:200});expect(Number(x.counts.refund_review)).toBeGreaterThan(0);
 });
 it("fails closed on unknown provider report formats, preserves absent currencies",()=>{
  expect(parseCommissionReport([{date:"2026-12-01",amount:12}],"2026-12-01","2026-12-31")).toEqual([{date:"2026-12-01",amount:12,currency:null,percentage:null}]);
  expect(()=>parseCommissionReport([{date:"2025-01-01",amount:12}],"2026-12-01","2026-12-31")).toThrow();expect(()=>parseCommissionReport({total:120},"2026-12-01","2026-12-31")).toThrow();
 });
 it("uses explicit service margins with backward-compatible fallback and restricted roles",()=>{
  expect(selectedMarkup({markup:7},"hotels")).toBe(7);expect(flightMargins({markup:7,serviceMarkups:{flights:9,bags:0}})).toEqual({rateSearch:9,bags:0});expect(selectedMarkup({markup:7,serviceMarkups:{hotels:12}},"hotels")).toBe(12);
  expect(can("finance","finance")).toBe(true);expect(can("operations","finance")).toBe(false);expect(can("viewer","operations")).toBe(false);
 });
});
