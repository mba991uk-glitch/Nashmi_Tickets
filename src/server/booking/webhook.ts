import {boundedBody,equalSecret,validSignature} from "./webhook-auth";
import {syncProviderUpdate} from "./provider-updates";
import type {NoticeKind} from "./provider-update-model";
import {eq,or} from "drizzle-orm";
import {db} from "@/database/db";
import {bookings,providerWebhookEvents} from "@/database/schema";
import {config} from "@/config/env";
import {AppError} from "../errors";
import {reconcile} from "./service";
import {reconcileCancellation,reconcileExternalCancellation} from "./cancellation";
import {validProviderMoney,destination} from "./cancellation-model";
const notices:Record<string,NoticeKind>={
 "flight.book.schedule_changed":"schedule_changed","flight.book.provider_notification":"provider_notification","flight.book.compensation":"flight_compensation",
 "booking.book_error":"hotel_book_error","booking.amendment":"hotel_amendment","booking.amendment.relocation":"hotel_relocation",
 "booking.checkinInstruction":"hotel_checkin","booking.compensation":"hotel_compensation","booking.book.hotelConfirmationNumber":"hotel_confirmation_number"
};
export async function cancellationWebhook(req:Request){
 const token=process.env.NUITEE_WEBHOOK_TOKEN;if(!token||token.length<32)throw new AppError("SERVICE_UNAVAILABLE",503);
 if(!equalSecret(req.headers.get("authorization")??"",token))throw new AppError("ACCESS_DENIED",403);
 const raw=await boundedBody(req);
 const secret=process.env.NUITEE_WEBHOOK_SIGNING_SECRET;
 // Production must never silently fall back to token-only authentication.
 if(!secret&&!config().sandbox)throw new AppError("SERVICE_UNAVAILABLE",503);
 const configured=Number(process.env.NUITEE_WEBHOOK_MAX_AGE_SECONDS??300);
 const maxAge=Number.isInteger(configured)&&configured>=300&&configured<=86400?configured:300;
 const hasSignature=req.headers.has("x-request-signature")||req.headers.has("x-request-timestamp");
 const signed=!!secret&&validSignature(raw,req.headers,secret,Date.now(),maxAge);
 if(hasSignature&&!signed)throw new AppError("ACCESS_DENIED",401);
 let event:any;try{event=JSON.parse(raw.toString("utf8"))}catch{throw new AppError("INVALID_INPUT")}
 if(!event||typeof event.event_id!=="string"||!event.event_id.length||event.event_id.length>200||typeof event.sandbox!=="boolean"||event.sandbox!==config().sandbox)throw new AppError("INVALID_INPUT");
 const confirmation=["flight.book.created","flight.book.pending.confirmation","flight.book.confirmed","booking.book"];
 const allowed=[...confirmation,"flight.book.cancelled","booking.cancel","booking.refund","booking.cancel_error",...Object.keys(notices)];
 if(typeof event.event_name!=="string")throw new AppError("INVALID_INPUT");
 const decode=(v:any)=>typeof v==="string"?JSON.parse(v):v;
 let request:any,response:any;try{request=decode(event.request);response=decode(event.response)}catch{throw new AppError("INVALID_INPUT")}
 const payload=response?.data??response;
 if(Array.isArray(payload)&&payload.length!==1)throw new AppError("INVALID_INPUT");
 const r=Array.isArray(payload)?payload[0]:payload;
 const pid=(typeof request==="string"?request:request?.bookingId)??r?.bookingId??r?.booking?.bookingId;
 const ref=request?.clientReference??r?.clientReference??r?.booking?.clientReference;
 if([r?.bookingId,r?.booking?.bookingId].some(id=>id!=null&&id!==pid)||[r?.clientReference,r?.booking?.clientReference].some(id=>id!=null&&id!==ref))throw new AppError("INVALID_INPUT");
 const synthetic=event.sandbox&&typeof pid==="string"&&pid.startsWith("sbx_test_");
 // Unsigned dashboard Test samples may acknowledge reachability but never touch a booking.
 if(secret&&!signed&&!synthetic)throw new AppError("ACCESS_DENIED",401);
 if(!allowed.includes(event.event_name))return {ok:true};
 const [seen]=await db().select().from(providerWebhookEvents).where(eq(providerWebhookEvents.id,event.event_id));if(seen)return {ok:true};
 const remember=()=>db().insert(providerWebhookEvents).values({id:event.event_id}).onConflictDoNothing();
 // Synthetic dashboard tests acknowledge reachability but never alter bookings.
 if(synthetic){await remember();return {ok:true}}
 if(event.event_name==="booking.book_error"){
  const prebookId=r?.prebookId;
  if(typeof prebookId!=="string"||!prebookId.length||prebookId.length>200||request!==null)throw new AppError("INVALID_INPUT");
  const [b]=await db().select().from(bookings).where(eq(bookings.prebookId,prebookId));
  if(!b)return {ok:true};
  if(b.kind!=="hotels")throw new AppError("INVALID_INPUT");
  // The failure is a signal only. Never mark money refunded or retry Book.
  await syncProviderUpdate(b,"hotel_book_error",event.event_id,r);
  if(["BOOKING_PENDING","BOOKING_FAILED","PAYMENT_PENDING"].includes(b.status))await reconcile(b);
  await remember();return {ok:true};
 }
 if(typeof pid!=="string"||!pid.length||pid.length>200)throw new AppError("INVALID_INPUT");
 const isUUID=typeof ref==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref);
 const rows=await db().select().from(bookings).where(isUUID?or(eq(bookings.providerId,pid),eq(bookings.id,ref)):eq(bookings.providerId,pid)).limit(2);
 if(rows.length>1)throw new AppError("INVALID_INPUT");
 const [b]=rows;
 if(!b)return {ok:true};
 const flight=event.event_name.startsWith("flight.");
 if(b.kind!==(flight?"flights":"hotels")||(b.providerId&&b.providerId!==pid)||(isUUID&&b.id!==ref))throw new AppError("INVALID_INPUT");
 if(notices[event.event_name]){
  if(!b.providerId)throw new AppError("SERVICE_UNAVAILABLE",503);
  await syncProviderUpdate(b,notices[event.event_name],event.event_id,r);
  await remember();return {ok:true};
 }
 if(confirmation.includes(event.event_name)){
  // An event is only a signal. Reconcile from the provider API; never create a booking or charge.
  if(b.status==="BOOKING_PENDING"||b.status==="CONFIRMED"||(b.status==="PAYMENT_PENDING"&&["AWAITING_CUSTOMER","PAYMENT_REVIEW"].includes(b.paymentStatus))){
   const updated=await reconcile(b,undefined,pid);
   if(updated.status==="PAYMENT_PENDING"||(updated.status==="BOOKING_PENDING"&&(event.event_name==="flight.book.confirmed"||event.event_name==="booking.book")))throw new AppError("SERVICE_UNAVAILABLE",503);
  }
  await remember();return {ok:true};
 }
 if(b.status==="CONFIRMED"&&["flight.book.cancelled","booking.cancel","booking.refund"].includes(event.event_name)){
  const updated=await reconcileExternalCancellation(b);
  if(updated.status!=="CANCELLED")throw new AppError("SERVICE_UNAVAILABLE",503);
  // A refund event is still only a signal, and can be retried while settlement is incomplete.
  if(event.event_name==="booking.refund"&&updated.paymentStatus!=="REFUND_ISSUED")throw new AppError("SERVICE_UNAVAILABLE",503);
  await remember();return {ok:true};
 }
 if(!["CANCEL_PENDING","CANCELLED"].includes(b.status))return {ok:true};
 if(event.event_name==="booking.refund"){
  // The event may describe one instalment. Verify the cumulative total via GET.
  const updated=await reconcileCancellation(b,true);
  if(updated.paymentStatus!=="REFUND_ISSUED")throw new AppError("SERVICE_UNAVAILABLE",503);
 }else {
  const update=await reconcileCancellation(b, event.event_name==="flight.book.cancelled"||event.event_name==="booking.cancel");
  // If a concurrent read held the lease, do not acknowledge a corrected amount until the
  // provider GET agrees (or a later webhook / cron can retry). An event alone never proves payment.
  if(event.event_name==="flight.book.cancelled"){
   const reported=validProviderMoney(r?.refund_amount??r?.amountRefunded,r?.currency,{amount:Number(b.price),currency:b.currency});
   const actual=update.cancellationDetails?.final?.refund;
   const penalty=validProviderMoney(r?.cancellation_fee,r?.currency,{amount:Number(b.price),currency:b.currency});
   const actualPenalty=update.cancellationDetails?.final?.penalty,reportedDestination=typeof r?.destination==="string"?destination(r.destination):null;
   // Corrected outcomes can be sent again, even if a transfer was previously recorded.
   if(reported&&(!actual||actual.amount!==reported.amount||actual.currency!==reported.currency)||penalty&&(!actualPenalty||actualPenalty.amount!==penalty.amount||actualPenalty.currency!==penalty.currency)||reportedDestination&&reportedDestination!=="unknown"&&update.cancellationDetails?.final?.destination!==reportedDestination)throw new AppError("SERVICE_UNAVAILABLE",503);
  }
 }
 await remember();
 return {ok:true};
}
