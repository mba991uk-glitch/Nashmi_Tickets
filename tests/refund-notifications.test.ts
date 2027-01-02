import {describe,it,expect,vi,beforeEach} from "vitest";
import {initialDetails,cancellationOutcome} from "../src/server/booking/cancellation-model";
const mock=vi.hoisted(()=>({deliver:vi.fn()}));
vi.mock("../src/server/security/session",()=>({unseal:async()=>({contact:{firstName:"Test",email:"delivered@resend.dev"},language:"en"})}));
vi.mock("../src/server/email/send",()=>({deliverNotification:mock.deliver}));
import {notifyCancellation} from "../src/server/email/cancellation";
const money={amount:100,currency:"USD"};
const raw={status:"CANCELLED",refund_amount:20,cancellation_fee:80,currency:"USD",destination:"original_payment"};
const initial=cancellationOutcome(raw,money,initialDetails(null),"flights").details;
const row={id:"test",kind:"flights",reference:"TEST",price:"100",currency:"USD",status:"CANCELLED",paymentStatus:"REFUND_PENDING",encryptedDetails:"sandbox",summary:{title:"Test",date:"2027-01-12"},cancellationDetails:initial} as any;
beforeEach(()=>{mock.deliver.mockReset();mock.deliver.mockResolvedValue(true)});
describe("refund email evidence gates",()=>{
 it("delivers pending information but never issuance confirmation from cancel result",async()=>{
  await notifyCancellation(row);
  expect(mock.deliver.mock.calls.map(c=>c[2])).toContain("refund-processing");
  expect(mock.deliver.mock.calls.map(c=>c[2])).not.toContain("refund-issued");
 });
 it("uses a separate stable idempotency key and updated value after correction",async()=>{
  const revised=cancellationOutcome({...raw,refund_amount:15,cancellation_fee:85},money,initial,"flights").details;
  await notifyCancellation({...row,cancellationDetails:revised});
  await notifyCancellation({...row,cancellationDetails:revised});
  const messages=mock.deliver.mock.calls.filter(c=>c[2]==="refund-updated-1");
  expect(messages).toHaveLength(2);expect(messages[0][3].text).toContain("15 USD");expect(messages[0][3].text).toContain("not a confirmation");
  expect(mock.deliver.mock.calls.map(c=>c[2])).not.toContain("refund-issued");
 });
 it("sends issuance confirmation exclusively with evidence timestamp and issued status",async()=>{
  await notifyCancellation({...row,paymentStatus:"REFUND_ISSUED",cancellationDetails:{...initial,transferred:{amount:20,currency:"USD"},refundIssuedAt:"2026-12-29T18:00:00Z"}});
  expect(mock.deliver.mock.calls.map(c=>c[2])).toContain("refund-issued");
  mock.deliver.mockClear();await notifyCancellation({...row,paymentStatus:"REFUND_ISSUED"});
  expect(mock.deliver.mock.calls.map(c=>c[2])).not.toContain("refund-issued");
 });
});

it("blocks a stale issuance flag even when a timestamp exists",async()=>{
 for(const transferred of [null,{amount:15,currency:"USD"},{amount:20,currency:"EUR"}]){
  await notifyCancellation({...row,paymentStatus:"REFUND_ISSUED",cancellationDetails:{...initial,transferred,refundIssuedAt:"2025-01-01T10:00:00Z"}});
 }
 expect(mock.deliver.mock.calls.map(c=>c[2])).not.toContain("refund-issued");
});


it("communicates the confirmed sandbox outcome and platform fee without pretending funds were transferred",async()=>{
 const booked={amount:136.38,currency:"USD"},capture={amount:127.46,currency:"USD"};
 const result=cancellationOutcome({status:"CANCELLED_WITH_CHARGES",paymentStatus:"completed",payment:capture,cancellation:{refund_amount:15.92,cancellation_fee:111.54,currency:"USD",destination:"original_payment"}},booked,initialDetails(null),"flights",new Date().toISOString(),7);
 await notifyCancellation({...row,price:"136.38",cancellationDetails:{...result.details,sandbox:true}});
 const sent=mock.deliver.mock.calls.map(c=>c[3]);
 expect(sent.some(m=>m.text.includes("Platform fee: 8.92 USD"))).toBe(true);
 expect(sent.some(m=>m.subject.includes("Refund outcome confirmed")&&m.text.includes("not a real transfer"))).toBe(true);
 expect(mock.deliver.mock.calls.map(c=>c[2])).not.toContain("refund-issued");
});
