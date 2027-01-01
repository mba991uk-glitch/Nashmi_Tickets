export const requestCategories=["help","booking_issue","payment","refund","ticket","flight_change","name_correction","baggage","seat","hotel_change","hotel_checkin"] as const;
export type RequestCategory=typeof requestCategories[number];
export const requestStatuses=["NEW","IN_PROGRESS","WAITING_PROVIDER","COMPLETED"] as const;
export type RequestStatus=typeof requestStatuses[number];
export const requestLabels:Record<RequestCategory,[string,string]>={
 help:["طلب المساعدة","General assistance"],booking_issue:["مشكلة في الحجز","Booking problem"],payment:["مشكلة في الدفع","Payment issue"],refund:["متابعة الاسترداد","Refund follow-up"],ticket:["مشكلة في التذكرة أو طلب نسخة","Ticket problem or copy request"],flight_change:["طلب تغيير الرحلة","Flight change request"],name_correction:["طلب تصحيح الاسم","Name correction request"],baggage:["طلب أمتعة إضافية بعد الحجز","Post-booking baggage request"],seat:["طلب اختيار أو تغيير المقعد","Seat selection or change request"],hotel_change:["طلب تعديل حجز الفندق","Hotel amendment request"],hotel_checkin:["استفسار عن تسجيل الوصول","Hotel check-in question"]
};
export const requestStatusLabels:Record<RequestStatus,[string,string]>={NEW:["جديد","New"],IN_PROGRESS:["قيد المعالجة","In progress"],WAITING_PROVIDER:["بانتظار المزود","Awaiting provider"],COMPLETED:["مكتمل","Completed"]};
export type ServiceRequestView={id:string;bookingId:string;category:RequestCategory;status:RequestStatus;message:string;history:{status:RequestStatus;message:string;at:string}[];createdAt:string;updatedAt:string;version:number};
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
export function allowedStatusChange(from:RequestStatus,to:RequestStatus){
 return from==="NEW"?to==="IN_PROGRESS":from==="IN_PROGRESS"?["IN_PROGRESS","WAITING_PROVIDER","COMPLETED"].includes(to):from==="WAITING_PROVIDER"?["IN_PROGRESS","WAITING_PROVIDER","COMPLETED"].includes(to):false;
}
export type BookingGroup="upcoming"|"past"|"pending"|"cancelled";
export function bookingGroup(b:BookingState&{summary?:{date?:string;endDate?:string}},today=new Date().toISOString().slice(0,10)):BookingGroup{
 if(b.status==="CANCELLED")return "cancelled";
 if(b.status!=="CONFIRMED"||b.paymentStatus!=="CONFIRMED"||b.kind==="flights"&&b.ticketStatus!=="TICKETED")return "pending";
 const end=b.summary?.endDate??b.summary?.date;
 return typeof end==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(end)&&end<today?"past":"upcoming";
}
