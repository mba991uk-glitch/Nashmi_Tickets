import {and,eq,inArray} from "drizzle-orm";
import {db} from "@/database/db";
import {emailEvents} from "@/database/schema";

type BookingState={id:string;kind?:string;status:string;paymentStatus:string};
// Legacy flight PDF confirmations also count if actually sent. New text
// confirmations do not depend on the document job or ticket issuance.
const confirmationKeys=(b:BookingState)=>["confirmation/"+b.id,...(b.kind==="flights"?["flight-confirmation/"+b.id]:[])];
/** Read only confirmation events for already authorized bookings. SENT means accepted by the mail provider, not delivered to the inbox. */
export async function withConfirmationEmail<T extends BookingState>(items:T[]):Promise<(T&{confirmationEmailSent?:boolean})[]>{
 const eligible=items.filter(b=>b.status==="CONFIRMED"&&b.paymentStatus==="CONFIRMED");
 if(!eligible.length)return items;
 try{
  const ids=eligible.map(b=>b.id),keys=eligible.flatMap(confirmationKeys);
  const rows=await db().select({key:emailEvents.key,bookingId:emailEvents.bookingId}).from(emailEvents).where(and(inArray(emailEvents.bookingId,ids),inArray(emailEvents.key,keys),eq(emailEvents.status,"SENT")));
  const sent=new Set(rows.map(r=>r.key));
  return items.map(b=>b.status==="CONFIRMED"&&b.paymentStatus==="CONFIRMED"?{...b,confirmationEmailSent:confirmationKeys(b).some(key=>sent.has(key))}:b);
 }catch{ // A mail status lookup must not prevent a verified booking from being returned.
  return items;
 }
}
export async function withBookingConfirmationEmail<T extends BookingState>(booking:T){return (await withConfirmationEmail([booking]))[0]}
