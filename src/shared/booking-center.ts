export const requestCategories=["help","booking_issue","payment","refund","ticket","flight_change","name_correction","baggage","seat","hotel_change","hotel_checkin"] as const;
export type RequestCategory=typeof requestCategories[number];
export const requestStatuses=["NEW","AT_NUITEE","NUITEE_REPLIED","AT_CUSTOMER","PAID_EXECUTE","REJECTED","CLOSED"] as const;
export type RequestStatus=typeof requestStatuses[number];
export const requestLabels:Record<RequestCategory,[string,string]>={
 help:["طلب المساعدة","General assistance"],booking_issue:["مشكلة في الحجز","Booking problem"],payment:["مشكلة في الدفع","Payment issue"],refund:["متابعة الاسترداد","Refund follow-up"],ticket:["مشكلة في التذكرة أو طلب نسخة","Ticket problem or copy request"],flight_change:["طلب تغيير الرحلة","Flight change request"],name_correction:["طلب تصحيح الاسم","Name correction request"],baggage:["طلب أمتعة إضافية بعد الحجز","Post-booking baggage request"],seat:["طلب اختيار أو تغيير المقعد","Seat selection or change request"],hotel_change:["طلب تعديل حجز الفندق","Hotel amendment request"],hotel_checkin:["استفسار عن تسجيل الوصول","Hotel check-in question"]
};
export const requestStatusLabels:Record<RequestStatus,[string,string]>={NEW:["جديد / يحتاجك","New / needs you"],AT_NUITEE:["عند نويتي","With Nuitee"],NUITEE_REPLIED:["ردود نويتي","Nuitee replies"],AT_CUSTOMER:["عند العميل","With customer"],PAID_EXECUTE:["دفع — نفّذ","Paid — execute"],REJECTED:["رفض","Rejected"],CLOSED:["إغلاق","Closed"]};
export type ServiceQuote={amountMinor:number;currency:string;expiresAt:string|null};
export type ServiceRequestView={id:string;bookingId:string;category:RequestCategory;status:RequestStatus;message:string;history:{status:RequestStatus;message:string;at:string}[];createdAt:string;updatedAt:string;version:number;quote:ServiceQuote|null;customerDecision:"pending"|"approved"|"rejected"|null;paymentStatus:"none"|"pending"|"paid"|"failed"|"refunded";paymentEnabled:boolean;paymentSession:{secretKey:string;publicKey:string}|null;closedNote:string|null};
type BookingState={kind:string;status:string;paymentStatus:string;ticketStatus:string};
export function eligibleCategories(b:BookingState):RequestCategory[]{
 const result:RequestCategory[]=["help","booking_issue"];
 if(b.paymentStatus!=="NONE")result.push("payment");
 if(["CANCELLED","CANCEL_PENDING"].includes(b.status)||["REFUND_REVIEW","REFUND_PENDING","REFUND_ISSUED"].includes(b.paymentStatus))result.push("refund");
 if(b.kind==="flights"&&["CONFIRMED","BOOKING_PENDING"].includes(b.status))result.push("ticket");
 if(b.status==="CONFIRMED"&&b.paymentStatus==="CONFIRMED"){
  result.push("name_correction");
  if(b.kind==="flights"){result.push("flight_change");if(b.ticketStatus==="TICKETED")result.push("baggage","seat")}
  if(b.kind==="hotels")result.push("hotel_change","hotel_checkin");
 }
 return result;
}
const transitions:Record<RequestStatus,RequestStatus[]>={NEW:["AT_NUITEE","CLOSED"],AT_NUITEE:["NUITEE_REPLIED","REJECTED","CLOSED"],NUITEE_REPLIED:["AT_CUSTOMER","REJECTED","NEW"],AT_CUSTOMER:["PAID_EXECUTE","REJECTED","NUITEE_REPLIED"],PAID_EXECUTE:["CLOSED","REJECTED"],REJECTED:["NEW","CLOSED"],CLOSED:[]};
export function allowedStatusChange(from:RequestStatus,to:RequestStatus){return transitions[from].includes(to)}
export type BookingGroup="upcoming"|"past"|"pending"|"cancelled";
export function bookingGroup(b:BookingState&{summary?:{date?:string;endDate?:string}},today=new Date().toISOString().slice(0,10)):BookingGroup{
 if(b.status==="CANCELLED")return "cancelled";
 if(b.status!=="CONFIRMED"||b.paymentStatus!=="CONFIRMED"||b.kind==="flights"&&b.ticketStatus!=="TICKETED")return "pending";
 const end=b.summary?.endDate??b.summary?.date;
 return typeof end==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(end)&&end<today?"past":"upcoming";
}
