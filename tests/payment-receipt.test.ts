import {describe,it,expect} from "vitest";
import {normalizeStatus} from "../src/server/booking/service";
import {renderBookingEmail,type ReceiptBooking} from "../src/server/email/receipt";
describe("Independent flight payment and booking states",()=>{
 it("recognizes completed nested payment while airline is pending",()=>expect(normalizeStatus({booking:{status:"PENDING_CONFIRMATION",paymentStatus:"completed"}},"flights")).toEqual({status:"BOOKING_PENDING",paymentStatus:"CONFIRMED",ticketStatus:"NOT_ISSUED"}));
 it("does not infer payment from booking confirmation",()=>expect(normalizeStatus({booking:{status:"CONFIRMED",paymentStatus:"pending"}},"flights").paymentStatus).toBe("VERIFYING"));
 it("distinguishes failed and not-required payments",()=>{expect(normalizeStatus({booking:{status:"CREATED",paymentStatus:"failed"}},"flights").paymentStatus).toBe("PAYMENT_FAILED");expect(normalizeStatus({status:"CONFIRMED",paymentStatus:"not_required"},"flights").paymentStatus).toBe("NOT_REQUIRED")});
 it("requires explicit hotel payment evidence",()=>expect(normalizeStatus({status:"CONFIRMED"},"hotels").paymentStatus).toBe("VERIFYING"));
});
describe("Payment receipt",()=>{
 const b:ReceiptBooking={id:"test",kind:"flights",status:"BOOKING_PENDING",paymentStatus:"CONFIRMED",ticketStatus:"NOT_ISSUED",reference:"TEST-REF",price:"191.40",currency:"USD",summary:{title:"Example airline",subtitle:"AMM – BER",date:"2027-03-19",segments:[{origin:"AMM",destination:"BER",carrier:"EX",flight:"123",departure:"2027-03-19 08:00",arrival:"2027-03-19 11:00"}],addedSeats:[{name:"Seat 14A",quantity:1,passengerIndex:0}],addedBaggage:[{name:"23kg",quantity:1,passengerIndex:0}]}};
 const d={contact:{firstName:"Test",lastName:"User",email:"test@example.com"},language:"en",passengers:[{firstName:"Example",lastName:"Traveler",documentNumber:"SECRET"}]};
 it("includes reference, charge currency, travel and passenger data without documents or ticket claim",()=>{const r=renderBookingEmail(b,d,"payment");expect(r.subject).toContain("booking request and payment received");for(const value of ["TEST-REF","191.40 USD","AMM","BER","Example Traveler","23kg","Seat 14A","Do not pay again","not a travel ticket"])expect(r.text).toContain(value);expect(r.text).not.toContain("SECRET")});
 it("uses Arabic for Arabic users and distinguishes ticket issuance",()=>{const r=renderBookingEmail({...b,status:"CONFIRMED",ticketStatus:"TICKETED"},{...d,language:"ar"},"confirmation");expect(r.subject).toContain("تأكيد حجز");expect(r.text).toContain("تم تأكيد الإصدار")});
 it("separates the booking total from provider-reported capture",()=>{
  const r=renderBookingEmail({...b,summary:{...(b.summary as object),financials:{captured:{amount:180.40,currency:"USD"}}}},d,"payment");
  expect(r.text).toContain("Booking total: 191.40 USD");
  expect(r.text).toContain("Payment captured as reported by provider: 180.4 USD");
  expect(r.text).toContain("differ");
 });
 it("acknowledges a pending request without falsely confirming the payment",()=>{
  const r=renderBookingEmail({...b,paymentStatus:"VERIFYING"},d,"pending");
  expect(r.subject).toContain("booking request received");expect(r.text).toContain("payment has not yet been confirmed");expect(r.text).toContain("Do not pay again");expect(r.text).not.toContain("Payment received.");
 });
});
