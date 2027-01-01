import {and,eq,inArray} from "drizzle-orm";
import {db} from "@/database/db";
import {emailEvents} from "@/database/schema";

type BookingState={id:string;kind?:string;status:string;paymentStatus:string};
const confirmationKey=(b:BookingState)=>(b.kind==="flights"?"flight-confirmation/":"confirmation/")+b.id;
/** Read only confirmation events for already authorized bookings. SENT means accepted by the mail provider, not delivered to the inbox. */
export async function withConfirmationEmail<T extends BookingState>(items:T[]):Promise<(T&{confirmationEmailSent?:boolean})[]>{
 const eligible=items.filter(b=>b.status==="CONFIRMED"&&b.paymentStatus==="CONFIRMED");
 if(!eligible.length)return items;
 try{
  const ids=eligible.map(b=>b.id),keys=eligible.map(confirmationKey);
  const rows=await db().select({key:emailEvents.key,bookingId:emailEvents.bookingId}).from(emailEvents).where(and(inArray(emailEvents.bookingId,ids),inArray(emailEvents.key,keys),eq(emailEvents.status,"SENT")));
  const sent=new Set(rows.map(r=>r.key));
  return items.map(b=>b.status==="CONFIRMED"&&b.paymentStatus==="CONFIRMED"?{...b,confirmationEmailSent:sent.has(confirmationKey(b))}:b);
 }catch{ // A mail status lookup must not prevent a verified booking from being returned.
  return items;
 }
}
export async function withBookingConfirmationEmail<T extends BookingState>(booking:T){return (await withConfirmationEmail([booking]))[0]}
