import {describe,it,expect} from "vitest";
import {bookingGroup,eligibleCategories,allowedStatusChange} from "@/shared/booking-center";
const flight={kind:"flights",status:"CONFIRMED",paymentStatus:"CONFIRMED",ticketStatus:"TICKETED",summary:{date:"2027-01-03",endDate:"2027-01-10"}};
describe("travel management centre",()=>{
 it("classifies upcoming, past, unpaid and cancelled without claiming payment completion",()=>{
  expect(bookingGroup(flight,"2027-01-04")).toBe("upcoming");
  expect(bookingGroup(flight,"2027-01-11")).toBe("past");
  expect(bookingGroup({...flight,ticketStatus:"NOT_ISSUED"},"2027-01-11")).toBe("pending");
  expect(bookingGroup({...flight,status:"CANCEL_PENDING"})).toBe("pending");
  expect(bookingGroup({...flight,status:"CANCELLED"})).toBe("cancelled");
 });
 it("only offers service requests relevant to the booking kind and confirmed ticket",()=>{
  expect(eligibleCategories(flight)).toEqual(expect.arrayContaining(["baggage","seat","ticket","flight_change","name_correction"]));
  expect(eligibleCategories({...flight,ticketStatus:"NOT_ISSUED"})).not.toContain("seat");
  expect(eligibleCategories({...flight,status:"PAYMENT_PENDING"})).not.toContain("flight_change");
  expect(eligibleCategories({...flight,kind:"hotels"})).toEqual(expect.arrayContaining(["hotel_change","hotel_checkin"]));
  expect(eligibleCategories({...flight,kind:"hotels"})).not.toContain("baggage");
  expect(eligibleCategories({...flight,status:"CANCELLED"})).toContain("refund");
 });
 it("requires a review before completion and disallows changes to completed requests",()=>{
  expect(allowedStatusChange("NEW","COMPLETED")).toBe(false);
  expect(allowedStatusChange("NEW","IN_PROGRESS")).toBe(true);
  expect(allowedStatusChange("IN_PROGRESS","WAITING_PROVIDER")).toBe(true);
  expect(allowedStatusChange("WAITING_PROVIDER","COMPLETED")).toBe(true);
  expect(allowedStatusChange("COMPLETED","IN_PROGRESS")).toBe(false);
 });
});
