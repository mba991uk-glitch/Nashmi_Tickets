import {refundBalance} from "../booking/refund-financials";
import type {OfferSummary} from "../providers/nuitee/types";
export type ReceiptDetails={contact:{email:string;firstName:string;lastName:string};language:string;passengers?:{firstName:string;lastName:string}[];guests?:{firstName:string;lastName:string}[]};
export type ReceiptBooking={id:string;kind:string;status:string;paymentStatus:string;ticketStatus:string;reference:string|null;price:string|number;currency:string;summary:unknown};
export type NotificationKind="pending"|"payment"|"confirmation";
export function renderBookingEmail(b:ReceiptBooking,d:ReceiptDetails,kind:NotificationKind){
 const ar=d.language==="ar",t=(a:string,e:string)=>ar?a:e;
 const s=b.summary as OfferSummary;
 const subject=kind==="pending"?t("استلمنا طلب حجزك – Nashmi Tickets","Nashmi Tickets booking request received"):kind==="confirmation"?t("تأكيد حجز واستلام الدفع – Nashmi Tickets","Nashmi Tickets booking confirmed and payment received"):b.kind==="flights"?t("استلام طلب الحجز والدفع – Nashmi Tickets","Nashmi Tickets booking request and payment received"):t("تأكيد استلام الدفع – Nashmi Tickets","Nashmi Tickets payment received");
 const names=(b.kind==="flights"?d.passengers:d.guests)??[];
 const lines=[t("مرحبًا","Hello")+" "+d.contact.firstName+",",
  kind==="pending"?t("استلم المزود طلب حجزك، لكنه لم يؤكد الدفع بعد. لا تدفع مرة أخرى. سنتابع حالة الحجز تلقائيًا حتى ورود نتيجة مؤكدة.","The provider received your booking request, but payment has not yet been confirmed. Do not pay again. We will automatically check for a confirmed result."):kind==="confirmation"?t("تم تأكيد حجزك واستلام الدفع.","Your booking and payment are confirmed."):b.kind==="flights"?b.status==="CONFIRMED"?t("استلمنا طلب حجزك وتم تأكيد استلام الدفع. لا تدفع مرة أخرى. سنرسل مستندات الرحلة بعد إصدار التذكرة.","We received your booking request and payment. Do not pay again. We will send the flight documents after ticket issuance."):t("استلمنا طلب حجزك وتم تأكيد استلام الدفع. حجزك بانتظار تأكيد المزود، ولا تحتاج إلى الدفع مرة أخرى.","Payment received. We received your booking request; it is awaiting provider confirmation. Do not pay again."):b.status==="CONFIRMED"?t("تم تأكيد استلام الدفع لهذا الحجز.","Payment receipt has been confirmed for this booking."):t("تم تأكيد استلام الدفع. حجزك بانتظار تأكيد المزود، ولا تحتاج إلى الدفع مرة أخرى.","Payment received. Your booking is awaiting provider confirmation. Do not pay again."),
  t("الرقم المرجعي","Booking reference")+": "+(b.reference??b.id),
  t("إجمالي الحجز","Booking total")+": "+b.price+" "+b.currency,
  t("الخدمة","Service")+": "+s.title+" "+(s.subtitle??""),
  t("تاريخ السفر","Travel date")+": "+s.date+(s.endDate?" – "+s.endDate:"")];
 if(b.kind==="flights"){
  const balance=refundBalance({amount:Number(b.price),currency:b.currency},null,null,s.financials);
  if(balance.captured)lines.push(t("المبلغ المقبوض بحسب المزود","Payment captured as reported by provider")+": "+balance.captured.amount+" "+balance.captured.currency);
  else lines.push(t("لم يورد المزود مبلغ القبض بشكل مستقل عن سعر الحجز.","The provider has not independently reported the captured amount."));
  if(balance.bookingDifference?.amount)lines.push(t("إجمالي الحجز والمبلغ المقبوض المسجل لدى المزود مختلفان. راجع الدعم إن اختلف كشف وسيلة الدفع.","The booking total and provider-reported captured amount differ. Contact support if your payment statement differs."));
 }
 for(const x of s.segments??[])lines.push([x.origin+" → "+x.destination,x.carrier+" "+x.flight,x.departure+" → "+x.arrival].join(" | "));
 if(names.length)lines.push(t("أسماء المسافرين","Travelers")+": "+names.map(x=>x.firstName+" "+x.lastName).join(", "));
 if(s.baggage?.length)lines.push(t("الأمتعة المشمولة","Included baggage")+": "+s.baggage.map(x=>[x.type,x.pieces!==undefined?x.pieces+" "+t("قطعة","pieces"):"",x.weight!==undefined?x.weight+" kg":""].filter(Boolean).join(" ")).join("; "));
 if(s.addedBaggage?.length)lines.push(t("الأمتعة الإضافية","Additional baggage")+": "+s.addedBaggage.map(x=>x.quantity+" × "+x.name+" ("+t("مسافر","Traveler")+" "+(x.passengerIndex+1)+")").join("; "));
 if(s.addedSeats?.length)lines.push(t("المقاعد المختارة","Selected seats")+": "+s.addedSeats.map(x=>x.name+" ("+t("مسافر","Traveler")+" "+(x.passengerIndex+1)+")").join("; "));
 if(b.kind==="flights")lines.push(b.ticketStatus==="TICKETED"?t("حالة التذكرة: تم تأكيد الإصدار.","Ticket status: issuance confirmed."):t("حالة التذكرة: لم يؤكد الإصدار بعد. هذه الرسالة ليست تذكرة سفر.","Ticket status: issuance not yet verified. This receipt is not a travel ticket."));
 lines.push(t("يمكنك متابعة الحالة من قسم حجوزاتي أو التواصل مع الدعم.","Track the status in My bookings or contact support."),"Nashmi Tickets");
 return {subject,text:lines.join("\n\n")};
}
