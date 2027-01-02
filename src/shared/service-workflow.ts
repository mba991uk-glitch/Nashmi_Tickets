import type {RequestCategory,RequestStatus} from "./booking-center";

export const serviceBoxes=[
 {key:"new",status:"NEW",label:["جديد / يحتاجك","New / needs you"],action:["إرسال إلى نويتي","Send to Nuitee"]},
 {key:"at-nuitee",status:"AT_NUITEE",label:["عند نويتي","With Nuitee"],action:null},
 {key:"nuitee-replies",status:"NUITEE_REPLIED",label:["ردود نويتي","Nuitee replies"],action:["إرسال السعر إلى العميل","Send price to customer"]},
 {key:"at-customer",status:"AT_CUSTOMER",label:["عند العميل","With customer"],action:null},
 {key:"paid-execute",status:"PAID_EXECUTE",label:["دفع — نفّذ","Paid — execute"],action:["إرسال أمر التنفيذ إلى نويتي","Send execution order to Nuitee"]},
 {key:"rejected",status:"REJECTED",label:["رفض","Rejected"],action:null},
 {key:"closed",status:"CLOSED",label:["إغلاق","Closed"],action:null},
] as const;
export type ServiceBoxKey=typeof serviceBoxes[number]["key"];
export const serviceBoxKeys=serviceBoxes.map(b=>b.key) as unknown as readonly [ServiceBoxKey,...ServiceBoxKey[]];
export function boxForStatus(status:RequestStatus):ServiceBoxKey{return serviceBoxes.find(b=>b.status===status)?.key??"new"}
export function statusForBox(key:ServiceBoxKey):RequestStatus{return serviceBoxes.find(b=>b.key===key)!.status}

export const nuiteeAddresses=[
 {value:"flights@nuitee.com",label:["قبل الرحلة بيومين أو أكثر — الرد خلال 48 ساعة","2+ days before departure — reply within 48 hours"]},
 {value:"priorityflights@nuitee.com",label:["رحلة اليوم نفسه — الرد خلال 2–3 ساعات","Same-day departure — reply within 2–3 hours"]},
 {value:"flights.emergency@nuitee.com",label:["طوارئ المطار — الرد خلال 30–60 دقيقة","Airport emergency — reply within 30–60 minutes"]},
 {value:"flights.inflight@nuitee.com",label:["بعد الإقلاع — الرد خلال 4–6 ساعات","After departure — reply within 4–6 hours"]},
] as const;
export type NuiteeAddress=typeof nuiteeAddresses[number]["value"];
/** Amir's own mailbox, offered in the To list for end-to-end trials only. It is never
    auto-selected: selectNuiteeAddress returns Nuitee addresses only. */
export const testServicingAddress="alameer.mohammed03@gmail.com";
export const servicingAddresses=[...nuiteeAddresses,{value:testServicingAddress,label:["بريد أمير — للتجربة فقط، يُختار يدويًا","Amir's email — trial only, choose manually"]}] as const;
export const isTestServicingAddress=(email:string|null|undefined)=>!!email&&email.trim().toLowerCase()===testServicingAddress;
/** Automatic pre-selection by departure proximity; admin may always change it or use a manual address. */
export function selectNuiteeAddress(departureIso:string|null|undefined,now=new Date()):NuiteeAddress{
 const dep=departureIso?Date.parse(departureIso):NaN;
 if(!Number.isFinite(dep))return "flights@nuitee.com";
 const hours=(dep-now.getTime())/3600000;
 if(hours<0)return "flights.inflight@nuitee.com";
 if(hours<6)return "flights.emergency@nuitee.com";
 if(hours<48)return "priorityflights@nuitee.com";
 return "flights@nuitee.com";
}
export const requestReference=(id:string)=>"NT-"+id.slice(0,8).toUpperCase();
export const subjectReference=(id:string)=>"[NT-"+id+"]";
export function parseSubjectReference(subject:string):string|null{
 const m=subject.match(/\[NT-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/i);
 return m?m[1].toLowerCase():null;
}
const categoryAsk:Partial<Record<RequestCategory,string>>={
 help:"Please advise how this can be resolved for the traveller.",
 booking_issue:"Please check the booking and advise how this problem can be resolved.",
 payment:"Please check the payment status of this booking and advise.",
 ticket:"Please send a copy of the ticket / advise on the ticket problem described.",
 flight_change:"Please advise whether the requested flight change is permitted and quote the full cost.",
 name_correction:"Please advise whether this name correction is permitted by the airline and quote the full cost.",
 baggage:"Please advise whether the requested post-booking baggage can be added and quote the full cost.",
 seat:"Please advise whether the requested seat selection/change is possible and quote the full cost.",
 refund:"Please advise on the refund status for this booking.",
 hotel_change:"Please advise whether the requested hotel amendment is permitted and quote the full cost.",
 hotel_checkin:"Please advise on the hotel check-in question described.",
};
export type TemplateInput={requestId:string;category:RequestCategory;categoryLabel:string;bookingReference:string|null;ticketNumber:string|null;route:string|null;departure:string|null;customerMessage:string};
export function nuiteeTemplateSubject(input:TemplateInput){return subjectReference(input.requestId)+" "+input.categoryLabel+" — booking "+(input.bookingReference??"—")}
export function buildNuiteeTemplate(input:TemplateInput):string{
 return [
  "Hello Nuitee Flights team,",
  "",
  "We are Nashmi Tickets, the partner. Our customer contacted us only, and we are relaying this servicing request on their behalf. Please communicate with us only, not with the traveller.",
  "",
  "Request reference: "+requestReference(input.requestId),
  "Booking reference: "+(input.bookingReference??"—"),
  "Ticket number: "+(input.ticketNumber??"—"),
  "Route: "+(input.route??"—"),
  "Departure: "+(input.departure??"—"),
  "Request type: "+input.categoryLabel,
  "",
  "Customer message:",
  input.customerMessage,
  "",
  categoryAsk[input.category]??categoryAsk.help,
  "",
  "Please confirm: (1) whether this is permitted, (2) the total cost including your EUR 25 voluntary servicing fee, any airline change fee and any fare difference, and (3) how long the quoted price remains valid.",
  "",
  "Do not execute any change and do not charge anything until we approve in writing after our customer has approved and paid. Please reply to this email keeping the subject reference "+subjectReference(input.requestId)+" so your reply is linked to this request.",
  "",
  "Thank you,",
  "Nashmi Tickets support",
 ].join("\n");
}
export function buildExecutionTemplate(input:TemplateInput&{quoteAmount:string;currency:string}):string{
 return [
  "Hello Nuitee Flights team,",
  "",
  "Execution order for request "+requestReference(input.requestId)+" "+subjectReference(input.requestId)+".",
  "Booking reference: "+(input.bookingReference??"—"),
  "Ticket number: "+(input.ticketNumber??"—"),
  "Approved total: "+input.quoteAmount+" "+input.currency+" — our customer has approved and paid this amount inside our site.",
  "",
  "Please execute the change exactly as quoted in your previous reply, then confirm completion by replying to this email keeping the subject reference "+subjectReference(input.requestId)+", and send the updated ticket details. Please communicate with us only, not with the traveller.",
  "",
  "Thank you,",
  "Nashmi Tickets support",
 ].join("\n");
}
export type ParsedReply={rejected:boolean;amountMinor:number|null;currency:string|null;expiresAt:string|null};
/** Conservative extraction only: admin always reviews/edits quote fields before sending price. */
export function parseNuiteeReply(text:string):ParsedReply{
 const rejected=/\b(not permitted|not allowed|cannot be (done|changed|corrected)|unable to|rejected|refused)\b/i.test(text);
 const m=text.match(/(?:total|cost|price|amount|fee)[^0-9]{0,40}(\d{1,6}(?:[.,]\d{1,2})?)\s*(EUR|USD|JOD|€|\$)/i)??text.match(/(\d{1,6}(?:[.,]\d{1,2})?)\s*(EUR|USD|JOD|€|\$)/i);
 let amountMinor:number|null=null,currency:string|null=null;
 if(m){const value=Number(m[1].replace(",","."));if(Number.isFinite(value)&&value>0&&value<=100000){amountMinor=Math.round(value*100);currency=m[2]==="€"?"EUR":m[2]==="$"?"USD":m[2].toUpperCase()}}
 const exp=text.match(/(?:valid until|expires?(?: on)?|quote expiry)[:\s]*(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2})?)/i);
 return {rejected,amountMinor,currency,expiresAt:exp?new Date(exp[1].replace(" ","T")).toISOString():null};
}
export const isNuiteeSender=(email:string|null|undefined)=>!!email&&/@nuitee\.com$/i.test(email.trim());
/** A reply is accepted from Nuitee, or from the trial mailbox only when this exact
    request was actually sent to it. No other sender is ever accepted. */
export function isAcceptedReplySender(sender:string|null|undefined,sentTo:string|null|undefined){
 return isNuiteeSender(sender)||(isTestServicingAddress(sender)&&isTestServicingAddress(sentTo));
}
