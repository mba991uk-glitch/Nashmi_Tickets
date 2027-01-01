import {and,eq,inArray} from "drizzle-orm";
import {db} from "@/database/db";
import {emailEvents} from "@/database/schema";

type BookingState={id:string;status:string;paymentStatus:string};
/** Read only confirmation events for already authorized bookings. SENT means accepted by the mail provider, not delivered to the inbox. */
export async function withConfirmationEmail<T extends BookingState>(items:T[]):Promise<(T&{confirmationEmailSent?:boolean})[]>{
 const eligible=items.filter(b=>b.status==="CONFIRMED"&&b.paymentStatus==="CONFIRMED");
 if(!eligible.length)return items;
 try{
  const ids=eligible.map(b=>b.id),keys=ids.map(id=>"confirmation/"+id);
  const rows=await db().select({key:emailEvents.key,bookingId:emailEvents.bookingId}).from(emailEvents).where(and(inArray(emailEvents.bookingId,ids),inArray(emailEvents.key,keys),eq(emailEvents.status,"SENT")));
  const sent=new Set(rows.filter(r=>r.bookingId&&r.key==="confirmation/"+r.bookingId).map(r=>r.bookingId));
  return items.map(b=>b.status==="CONFIRMED"&&b.paymentStatus==="CONFIRMED"?{...b,confirmationEmailSent:sent.has(b.id)}:b);
 }catch{ // A mail status lookup must not prevent a verified booking from being returned.
  return items;
 }
}
export async function withBookingConfirmationEmail<T extends BookingState>(booking:T){return (await withConfirmationEmail([booking]))[0]}
