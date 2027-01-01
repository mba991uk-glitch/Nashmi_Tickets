import {AppError} from "../errors";
import {config} from "@/config/env";
import {provider} from "../providers/nuitee/client";
import {unseal} from "../security/session";
import {buildDocument,type DocumentKind,type DocumentRow} from "./model";
import {renderTravelPdf} from "./pdf";
import type {ReceiptDetails} from "../email/receipt";
export async function travelDocument(b:DocumentRow&{encryptedDetails:string|null},kind:DocumentKind,requireIssuedTicket=false){
 if(!b.encryptedDetails||!b.providerId||b.status!=="CONFIRMED"||b.paymentStatus!=="CONFIRMED"||(kind==="hotel-voucher"?b.kind!=="hotels":b.kind!=="flights")||kind==="flight-ticket"&&b.ticketStatus!=="TICKETED")throw new AppError("DOCUMENT_UNAVAILABLE",409);
 const details=await unseal<ReceiptDetails>(b.encryptedDetails);
 const p=await provider((b.kind==="flights"?"/flights/bookings/":"/bookings/")+encodeURIComponent(b.providerId),undefined,{bookingHost:b.kind==="hotels"});
 const raw=Array.isArray(p.data)?p.data.length===1?p.data[0]:null:p.data;
 // The emailed flight confirmation waits for the same provider ticket evidence as the ticket receipt. Downloads retain their current behavior.
 if(requireIssuedTicket&&(b.ticketStatus!=="TICKETED"||!buildDocument(b,details,"flight-ticket",raw,config().sandbox)))throw new AppError("DOCUMENT_UNAVAILABLE",409);
 const model=buildDocument(b,details,kind,raw,config().sandbox);
 if(!model)throw new AppError("DOCUMENT_UNAVAILABLE",409);
 try{return await renderTravelPdf(model)}catch{throw new AppError("DOCUMENT_UNAVAILABLE",409)}
}
export function documentResponse(bytes:Uint8Array,kind:DocumentKind){
 return new Response(new Uint8Array(bytes),{headers:{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="Nashmi-'+kind+'.pdf"',"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox","Referrer-Policy":"no-referrer"}});
}
