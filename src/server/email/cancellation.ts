import {verifiedTransfer} from "../booking/cancellation-model";
import {bookings} from "@/database/schema";
import {unseal} from "../security/session";
import {deliverNotification,type ReceiptDetails} from "./send";
import type {OfferSummary} from "../providers/nuitee/types";
import type {Money} from "../pricing/money";
type Row=typeof bookings.$inferSelect;
export async function notifyCancellation(b:Row){
 const c=b.cancellationDetails;if(!c||!b.encryptedDetails)return false;
 const d=await unseal<ReceiptDetails>(b.encryptedDetails),t=(ar:string,en:string)=>d.language==="ar"?ar:en,s=b.summary as OfferSummary;
 const amt=(m:Money|null|undefined)=>m?m.amount+" "+m.currency:t("لم يحدده المزود بعد","Not yet reported by the provider");
 const base=[t("مرحبًا","Hello")+" "+d.contact.firstName,t("الرقم المرجعي","Booking reference")+": "+(b.reference??b.id),t("الخدمة","Service")+": "+s.title+" "+(s.subtitle??""),t("تاريخ السفر","Travel date")+": "+s.date,t("إجمالي الحجز","Booking total")+": "+b.price+" "+b.currency];
 const feeLine=(fee:Money|null|undefined)=>fee?.amount?[t("رسوم المنصة","Platform fee")+": "+amt(fee)]:[];
 const outcomeText=c.sandbox?t("هذه نتيجة استرداد تجريبية ولا تمثل تحويل أموال حقيقية.","This is a test refund outcome, not a real transfer."):t("أكد المزود مبلغ الاسترداد. لم يرد تأكيد مستقل بتحويل الأموال بعد.","The provider confirmed the refund amount. A separate funds transfer confirmation has not been received.");
 const messages:Array<[string,string,string[]]>=[];
 if(c.requestedAt&&!c.confirmedAt)messages.push(["cancel-requested",t("استلمنا طلب الإلغاء","Cancellation request received"),[t("طلبك قيد المعالجة. لا يعد هذا تأكيدًا لإلغاء التذكرة.","Your request is being processed. This does not confirm ticket cancellation."),t("الاسترداد المحتمل عند الطلب","Estimated refund at request")+": "+amt(c.quote?.refund),t("رسوم الإلغاء المقدرة","Estimated cancellation fees")+": "+amt(c.quote?.penalty),...feeLine(c.quote?.platformFee)]]);
 if(c.confirmedAt)messages.push(["cancel-confirmed",t("تم إلغاء الحجز لدى المزود","Booking cancellation confirmed"),[t("أكد مزود السفر إلغاء الحجز. لا يعني ذلك استلام الاسترداد.","The travel provider confirmed cancellation. This does not mean funds were received."),t("رسوم الإلغاء التي أفاد بها المزود","Reported cancellation fees")+": "+amt(c.final?.penalty),...feeLine(c.platformFee)]]);
 if(b.paymentStatus==="REFUND_PENDING"&&c.confirmedAt&&c.final?.refund&&c.final.refund.amount>0&&!c.refundRevision)messages.push(["refund-processing",c.refundOutcomeConfirmedAt?t("تأكيد نتيجة الاسترداد","Refund outcome confirmed"):t("معلومات استرداد المبلغ","Refund information"),[t("المبلغ الذي أفاد به المزود","Amount reported by provider")+": "+amt(c.final.refund),c.refundOutcomeConfirmedAt?outcomeText:t("لم يثبت تحويل المبلغ بعد. سنحدث الحالة عند توفر تأكيد المزود.","Refund transfer has not yet been verified. We will update the status when provider evidence is available.")]]);
 if(b.paymentStatus==="NO_REFUND"&&!c.refundRevision)messages.push(["refund-none",t("نتيجة الاسترداد: لا يوجد مبلغ مسترد","Refund outcome: no refundable amount"),[t("أفاد المزود بعدم وجود مبلغ مسترد وفق نتيجة الإلغاء.","The provider reported no refundable amount for this cancellation."),t("رسوم الإلغاء","Cancellation fees")+": "+amt(c.final?.penalty),...feeLine(c.platformFee)]]);
 if(c.confirmedAt&&c.final?.refund&&c.refundRevision&&b.paymentStatus!=="REFUND_ISSUED")messages.push(["refund-updated-"+c.refundRevision,t("تحديث مبلغ الاسترداد لدى المزود","Provider refund amount updated"),[t("عدّل المزود نتيجة الإلغاء.","The provider revised the cancellation outcome."),t("مبلغ الاسترداد المحدّث","Updated refund amount")+": "+amt(c.final.refund),t("رسوم الإلغاء المحدّثة","Updated cancellation fees")+": "+amt(c.final.penalty),c.final.refund.amount===0?t("المبلغ القابل للاسترداد المبلغ عنه الآن صفر.","The current reported refundable amount is zero."):t("هذه ليست رسالة تأكيد تحويل الأموال.","This is not a confirmation of funds transfer.")]]);
 if(b.paymentStatus==="REFUND_ISSUED"&&verifiedTransfer(c))messages.push(["refund-issued",t("أكد المزود إصدار الاسترداد","Provider confirmed refund issuance"),[t("المبلغ المسترد","Refund amount")+": "+amt(c.final?.refund),c.sandbox?t("هذا استرداد تجريبي لا يمثل تحويل أموال حقيقية.","This test refund does not represent a real transfer."):t("قد يستغرق ظهور المبلغ في وسيلة الدفع وقتًا إضافيًا.","The payment method may take additional time to show the credit.")]]);
 let sent=false;for(const [kind,subject,lines] of messages)sent=await deliverNotification(b.id,d,kind,{subject:subject+" – Nashmi Tickets",text:[...base,...lines,t("تابع الحالة من قسم حجوزاتي.","Track your status in My bookings."),"Nashmi Tickets"].join("\n\n")})||sent;
 return sent;
}
