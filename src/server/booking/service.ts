import {queueDocuments,queueBookingRequest} from "../documents/jobs";
import {verifiedFlightDetails} from "../providers/nuitee/flight-model";
import {itineraryKey,fareSignature} from "@/shared/flight";
import {hotelOccupancies} from "@/shared/hotel";
import {hotelDetails,hotelRoomRates,hotelHeadline} from "../providers/nuitee/hotel-model";
import {inspectPayment,validPublishableKey,intentId,sandboxPublishableKey,type PaymentCheck} from "./payment-verification";
import {flightChanges,type StoredBookingSummary} from "./provider-update-model";
import {verifiedTransfer} from "./cancellation-model";
import {readFlightFinancials} from "./refund-financials";
import {quoteCancellation,requestCancellation,reconcileCancellation} from "./cancellation";
export {hotelRefund} from "./cancellation-model";
import {randomUUID} from "node:crypto";
import {and,eq,or,desc,sql,asc,lt,ne} from "drizzle-orm";
import {db} from "@/database/db";
import {bookings,bookingEvents,cancellationQuotes,customerHiddenBookings} from "@/database/schema";
import {config} from "@/config/env";
import {getSettings} from "../admin/settings";
import {AppError} from "../errors";
import {hash,seal,unseal} from "../security/session";
import {bookingNotification,type ReceiptDetails} from "../email/send";
import {provider} from "../providers/nuitee/client";
import {flightPrice,money,policy,hotelFees,readOffer} from "../providers/nuitee/search";
import type {CheckoutInput} from "../providers/nuitee/validation";
import type {OfferSummary,StoredOffer} from "../providers/nuitee/types";
import {sameMoney,round} from "../pricing/money";
import {readCatalog,reconcileCatalog,validateSelections,publicExtras,sameSelections,type ExtraState,type Selection} from "./ancillaries";
type Row=typeof bookings.$inferSelect;
type Details=ReceiptDetails & {contact:CheckoutInput["contact"];guests:CheckoutInput["guests"];language:string;inputHash?:string;requestedMargins?:StoredOffer["requestedMargins"];ancillaries?:ExtraState;paymentPublishableKey?:string};
function data(j:any){return Array.isArray(j.data)?j.data[0]:j.data}
async function ensureEnabled(kind:string){const c=config(),{value:s}=await getSettings();if(!c.bookingAllowed||!(kind==="flights"?s.flights:kind==="hotels"?s.hotels:false))throw new AppError("SERVICE_UNAVAILABLE",409)}
function ensureSettlement(){if(!config().bookingAllowed)throw new AppError("SERVICE_UNAVAILABLE",409)}
export function publicBooking(b:Row){return {id:b.id,kind:b.kind,status:b.status,paymentStatus:b.paymentStatus==="REFUND_ISSUED"&&(!b.cancellationDetails||!verifiedTransfer(b.cancellationDetails))?"REFUND_REVIEW":b.paymentStatus,ticketStatus:b.ticketStatus,reference:b.reference,price:{amount:Number(b.price),currency:b.currency},summary:{...(b.summary as StoredBookingSummary),providerPrivate:undefined,commission:undefined,financials:undefined,providerUpdates:(b.summary as StoredBookingSummary).providerUpdates?{...(b.summary as StoredBookingSummary).providerUpdates,checkinSource:undefined}:undefined},cancellation:b.cancellationDetails?{...b.cancellationDetails,providerAudit:undefined,history:undefined,financials:undefined,accountingReview:undefined,quote:b.cancellationDetails.quote?{...b.cancellationDetails.quote,financials:undefined}:null}:b.cancellationDetails,refund:b.refund===null?null:{amount:Number(b.refund),currency:b.refundCurrency},expiresAt:b.expiresAt,createdAt:b.createdAt,paymentRevision:b.transactionId?hash("payment:"+b.transactionId):undefined}}
async function event(b:Row){await db().insert(bookingEvents).values({id:randomUUID(),bookingId:b.id,status:b.status,paymentStatus:b.paymentStatus})}
async function patch(id:string,values:Partial<typeof bookings.$inferInsert>){const [b]=await db().update(bookings).set({...values,updatedAt:new Date()}).where(eq(bookings.id,id)).returning();await event(b);return b}
export async function ownedBooking(id:string,owner:string,emailHash?:string){
 const [b]=await db().select().from(bookings).where(and(eq(bookings.id,id),emailHash?eq(bookings.emailHash,emailHash):eq(bookings.owner,owner))).limit(1);
 if(!b)throw new AppError("NOT_FOUND",404);return b;
}
// Failed/unexpired-unpaid checkout records remain available to administrators
// and in the event trail, but are never presented as completed customer bookings.
type AttemptState=Pick<Row,"status"|"paymentStatus"|"ticketStatus"|"providerId"|"reference"|"expiresAt">;
export function canRestartUnpaid(b:AttemptState,now=Date.now()){
 if(b.providerId||b.reference||b.ticketStatus!=="NOT_ISSUED")return false;
 if(b.paymentStatus==="NONE"&&["PREBOOK_FAILED","PRICE_CHANGED","EXTRAS_UNKNOWN"].includes(b.status))return true;
 return !!b.expiresAt&&b.expiresAt.getTime()<=now&&((b.status==="EXTRAS_PENDING"&&b.paymentStatus==="NONE")||(b.status==="PAYMENT_PENDING"&&b.paymentStatus==="READY"));
}
export async function listBookings(owner:string,emailHash?:string){
 if(!emailHash)throw new AppError("AUTH_REQUIRED",401); const ownership=eq(bookings.emailHash,emailHash);
 const visible=sql`NOT (${bookings.providerId} IS NULL AND ${bookings.reference} IS NULL AND ${bookings.ticketStatus}='NOT_ISSUED' AND ((${bookings.paymentStatus}='NONE' AND ${bookings.status} IN ('PREBOOK_FAILED','PRICE_CHANGED','EXTRAS_UNKNOWN')) OR (COALESCE(${bookings.expiresAt} <= now(),false) AND ((${bookings.status}='EXTRAS_PENDING' AND ${bookings.paymentStatus}='NONE') OR (${bookings.status}='PAYMENT_PENDING' AND ${bookings.paymentStatus}='READY')))))`;
 return (await db().select().from(bookings).where(and(ownership,visible,sql`NOT EXISTS (SELECT 1 FROM ${customerHiddenBookings} WHERE ${customerHiddenBookings.bookingId}=${bookings.id} AND ${customerHiddenBookings.emailHash}=${bookings.emailHash})`)).orderBy(desc(bookings.createdAt)).limit(100)).map(publicBooking);
}
// Only a verified email can hide its own booking. The insert never changes booking state.
export async function hideCustomerBooking(id:string,emailHash?:string){
 if(!emailHash)throw new AppError("AUTH_REQUIRED",401);
 const result=await db().execute(sql`WITH owned AS (SELECT id,email_hash FROM bookings WHERE id=${id} AND email_hash=${emailHash}),
 hidden AS (INSERT INTO customer_hidden_bookings (booking_id,email_hash) SELECT id,email_hash FROM owned ON CONFLICT DO NOTHING RETURNING booking_id)
 SELECT EXISTS (SELECT 1 FROM owned) AS owned`);
 if(!result.rows[0]?.owned)throw new AppError("NOT_FOUND",404);
}
export function requiresPassport(requirements:any){return !["optional","not_required","none"].includes(String(requirements?.document??"").toLowerCase())}
export async function verifyOffer(token:string,owner:string){
 const o=await readOffer(token,owner);await ensureEnabled(o.summary.kind);
 if(o.summary.kind==="hotels"){
  // Static content is optional display enrichment, not price verification.
  let extra:Partial<OfferSummary>|null=null;
  if(o.summary.hotelId)try{const r=await provider("/data/hotel?"+new URLSearchParams({hotelId:o.summary.hotelId}));extra=hotelDetails(r.data,o.summary)}catch{/* property content may be unavailable */}
  return {summary:{...o.summary,...extra},verified:false};
 }
 const r=data(await provider("/flights/verify",{offerId:o.providerOfferId}));
 const price=flightPrice(r?.journey);if(price.currency!=="USD")throw new AppError("PRICE_UNAVAILABLE",409);
 const summary:OfferSummary={...o.summary,price,...verifiedFlightDetails(o.summary,r?.journey),passportRequired:requiresPassport(r?.journey?.bookingRequirements)};
 const exp=Date.parse(r?.journey?.expiration??"");
 const renewed:StoredOffer={...o,summary,expires:Number.isFinite(exp)?Math.min(exp,Date.now()+9*60_000):o.expires};
 return {summary,verified:true,offerToken:await seal(renewed),changed:itineraryKey(summary)!==itineraryKey(o.summary)||fareSignature(summary)!==fareSignature(o.summary)||!sameMoney(price,o.summary.price)||r?.changes?.fareChanged===true||r?.changes?.cabinChanged===true}
}
function validParty(o:StoredOffer,input:CheckoutInput){
 const s=o.input;
 if(s.kind==="flights"){const counts=[s.adults,s.children,s.infants];if(counts.some((n,i)=>input.passengers.filter(p=>p.passengerType===i).length!==n))throw new AppError("INVALID_INPUT");if(input.passengers.some(p=>p.documentExpiry!==undefined&&p.documentExpiry<s.date))throw new AppError("INVALID_INPUT")}
 else if(s.kind==="hotels"){if(input.guests.length!==s.adults+s.childrenAges.length||input.guests.some(g=>g.occupancyNumber>s.rooms))throw new AppError("INVALID_INPUT");for(let room=1;room<=s.rooms;room++){const occupancy=hotelOccupancies(s)[room-1],expected=occupancy.adults+occupancy.children.length;if(input.guests.filter(g=>g.occupancyNumber===room).length!==expected)throw new AppError("INVALID_INPUT")}}
}
export async function prebook(input:CheckoutInput,owner:string){
 const o=await readOffer(input.offerToken,owner);await ensureEnabled(o.summary.kind);validParty(o,input);
 // Sandbox rejects the placeholder surname on either party. Validate before
 // claiming the offer so the user can edit the same form without a stale lock.
 if(o.summary.kind==="flights"&&config().sandbox&&[input.contact,...input.passengers].some(person=>/^test$/i.test(person.lastName.trim())))throw new AppError("INVALID_INPUT",400);
 if(o.summary.kind==="flights"&&o.summary.passportRequired!==false&&input.passengers.some(p=>!p.documentNumber))throw new AppError("PASSPORT_REQUIRED",409);
 const inputHash=hash(JSON.stringify({contact:input.contact,guests:input.guests,passengers:input.passengers,language:input.language}));
 let id:string=randomUUID();let extrasVersion=0;const emailHash=hash("email:"+input.contact.email),offerKey=hash("offer:"+o.providerOfferId);
 let [created]=await db().insert(bookings).values({id,owner,emailHash,offerKey,kind:o.summary.kind,status:"PREBOOKING",price:String(o.summary.price.amount),currency:o.summary.price.currency,markup:String(o.markup),summary:o.summary,encryptedDetails:await seal({contact:input.contact,guests:input.guests,passengers:input.passengers.map(({firstName,lastName})=>({firstName,lastName})),language:input.language,inputHash,requestedMargins:o.requestedMargins} satisfies Details)}).onConflictDoNothing().returning();
 if(!created){
  const [old]=await db().select().from(bookings).where(and(eq(bookings.owner,owner),eq(bookings.offerKey,offerKey))).limit(1);
  // A failed or expired pre-payment attempt is not a booking lock. Only restart
  // if the row has never exposed payment credentials or acquired a provider booking.
  if(!old)throw new AppError("BOOKING_IN_PROGRESS",409);
  const retry=canRestartUnpaid(old);
  const active=!!old.expiresAt&&old.expiresAt.getTime()>Date.now();
  const oldDetails=old.encryptedDetails?await unseal<Details>(old.encryptedDetails):undefined;
  if(!retry&&active&&oldDetails?.inputHash===inputHash){
   if(old.status==="PAYMENT_PENDING"&&["READY","AWAITING_CUSTOMER"].includes(old.paymentStatus))return paymentView(old);
   if(old.status==="EXTRAS_PENDING"&&old.paymentStatus==="NONE")return extrasView(old);
  }
  const editable=active&&!!oldDetails&&!old.providerId&&!old.reference&&old.ticketStatus==="NOT_ISSUED"&&((old.status==="EXTRAS_PENDING"&&old.paymentStatus==="NONE")||(old.status==="PAYMENT_PENDING"&&old.paymentStatus==="READY"));
  if(!retry&&!editable)throw new AppError("BOOKING_IN_PROGRESS",409);
  // Compare-and-swap also handles NULL encrypted details from failed prebooks.
  id=old.id;extrasVersion=Math.max(Date.now(),(oldDetails?.ancillaries?.version??0)+1);
  [created]=await db().update(bookings).set({status:"PREBOOKING",paymentStatus:"NONE",paymentSecret:null,prebookId:null,transactionId:null,expiresAt:null,emailHash,summary:o.summary,price:String(o.summary.price.amount),currency:o.summary.price.currency,markup:String(o.markup),encryptedDetails:await seal({contact:input.contact,guests:input.guests,passengers:input.passengers.map(({firstName,lastName})=>({firstName,lastName})),language:input.language,inputHash,requestedMargins:o.requestedMargins} satisfies Details),updatedAt:new Date()}).where(and(eq(bookings.id,id),eq(bookings.status,old.status),eq(bookings.paymentStatus,old.paymentStatus),eq(bookings.updatedAt,old.updatedAt),sql`${bookings.providerId} IS NULL AND ${bookings.reference} IS NULL`,eq(bookings.ticketStatus,"NOT_ISSUED"))).returning();
  if(!created)throw new AppError("BOOKING_IN_PROGRESS",409);
 }
 await event(created);
 try{
  let r:any;
  if(o.summary.kind==="flights"){
   const verify=data(await provider("/flights/verify",{offerId:o.providerOfferId}));const verified=flightPrice(verify?.journey);const latest={...o.summary,...verifiedFlightDetails(o.summary,verify?.journey),price:verified};
   if(requiresPassport(verify?.journey?.bookingRequirements)&&input.passengers.some(p=>!p.documentNumber))throw new AppError("PASSPORT_REQUIRED",409);
   if(itineraryKey(latest)!==itineraryKey(o.summary)||fareSignature(latest)!==fareSignature(o.summary)||!sameMoney(verified,o.summary.price)||verify?.changes?.fareChanged||verify?.changes?.cabinChanged){await patch(id,{status:"PRICE_CHANGED",encryptedDetails:null});throw new AppError("PRICE_CHANGED",409)}
   r=data(await provider("/flights/prebooks",{offerId:o.providerOfferId,usePaymentSdk:true,contact:{...input.contact,phoneCountryCode:input.contact.phoneCountryCode.replace(/^\+/,"")},passengers:[...input.passengers].sort((a,b)=>a.passengerType-b.passengerType)}));
  } else r=data(await provider("/rates/prebook",{offerId:o.providerOfferId,usePaymentSdk:true},{bookingHost:true}));
  if(!r?.prebookId||!r.transactionId||!r.secretKey)throw new AppError("PAYMENT_UNAVAILABLE",409);
  const price=money(r.sellingPriceToUser??r.price,r.currency);
  const rates=o.summary.kind==="hotels"?(r.roomTypes??[]).flatMap((room:any)=>room.rates??[]):[];
  if(o.summary.kind==="hotels"&&((r.hotelId&&r.hotelId!==o.summary.hotelId)||(Array.isArray(r.paymentTypes)&&r.paymentTypes.length&&!r.paymentTypes.includes("NUITEE_PAY"))))throw new AppError("OFFER_UNAVAILABLE",409);
  const updatedRooms=o.input.kind==="hotels"&&rates.length?hotelRoomRates(rates,o.input):null;
  if(o.input.kind==="hotels"&&rates.length&&!updatedRooms)throw new AppError("OFFER_UNAVAILABLE",409);
  const p=rates.length?policy(rates):o.summary.policy;
  const summary:OfferSummary={...o.summary,...(updatedRooms?{...hotelHeadline(updatedRooms),hotelRoomRates:updatedRooms}:{}),price,policy:p,fees:rates.length?hotelFees(rates):o.summary.fees,refundable:p?.length?p.every(x=>x.tag==="RFN")?true:p.some(x=>x.tag==="NRFN")?false:null:o.summary.refundable,commission:typeof r.commission==="number"&&Number.isFinite(r.commission)&&r.commission>=0?{amount:r.commission,currency:price.currency}:o.summary.commission};
  const expiry=Date.parse(r.reservationExpiresAt??r.expiration??"");
  const flight=o.summary.kind==="flights";
  const catalogExpiry=Date.parse(r.servicesAttachable?.expiresAt??"");
  const ancillaries:ExtraState|undefined=flight?{options:readCatalog(r.servicesAttachable,price.currency,randomUUID),passengerTypes:[...input.passengers].sort((a,b)=>a.passengerType-b.passengerType).map(p=>p.passengerType),selected:[],version:extrasVersion,expiresAt:Number.isFinite(catalogExpiry)?catalogExpiry:undefined}:undefined;
  const b=await patch(id,{encryptedDetails:await seal({contact:input.contact,guests:input.guests,passengers:input.passengers.map(({firstName,lastName})=>({firstName,lastName})),language:input.language,inputHash,requestedMargins:o.requestedMargins,ancillaries,paymentPublishableKey:validPublishableKey(r.publishableKey,config().sandbox)?r.publishableKey:undefined} satisfies Details),prebookId:r.prebookId,transactionId:r.transactionId,paymentSecret:await seal(r.secretKey),price:String(price.amount),currency:price.currency,summary,status:flight?"EXTRAS_PENDING":"PAYMENT_PENDING",paymentStatus:flight?"NONE":"READY",expiresAt:new Date(Number.isFinite(expiry)?Math.min(expiry,Date.now()+9*60000):Date.now()+9*60000)});
  return {...(flight?await extrasView(b):paymentView(b)),changed:itineraryKey(summary)!==itineraryKey(o.summary)||fareSignature(summary)!==fareSignature(o.summary)||!sameMoney(price,o.summary.price)||r.cancellationChanged===true||r.boardChanged===true||o.summary.kind==="hotels"&&JSON.stringify([summary.policy,summary.fees,summary.subtitle,summary.board])!==JSON.stringify([o.summary.policy,o.summary.fees,o.summary.subtitle,o.summary.board])};
 }catch(e){const [current]=await db().select().from(bookings).where(eq(bookings.id,id));if(current?.status==="PREBOOKING")await patch(id,{status:"PREBOOK_FAILED",encryptedDetails:null});throw e}
}
function paymentView(row:Row){if(!row.expiresAt||row.expiresAt.getTime()<Date.now())throw new AppError("OFFER_UNAVAILABLE",409);return {booking:publicBooking(row),paymentReady:true}}
async function extrasState(b:Row){
 if(b.kind!=="flights"||b.status!=="EXTRAS_PENDING"||!b.prebookId||!b.encryptedDetails||!b.expiresAt||b.expiresAt.getTime()<=Date.now())throw new AppError("OFFER_UNAVAILABLE",409);
 const details=await unseal<Details>(b.encryptedDetails);if(!details.ancillaries)throw new AppError("EXTRAS_UNAVAILABLE",409);
 return {...details,ancillaries:details.ancillaries}
}
async function extrasView(b:Row){const d=await extrasState(b);return {booking:publicBooking(b),extras:publicExtras(d.ancillaries),paymentReady:false}}
export async function getExtras(id:string,owner:string,emailHash?:string){return extrasView(await ownedBooking(id,owner,emailHash))}
async function claimExtras(b:Row,status:string,paymentStatus?:string){
 const [claimed]=await db().update(bookings).set({status,updatedAt:new Date(),...(paymentStatus?{paymentStatus}:{})}).where(and(eq(bookings.id,b.id),eq(bookings.status,"EXTRAS_PENDING"),eq(bookings.encryptedDetails,b.encryptedDetails!))).returning();
 if(!claimed)throw new AppError("EXTRAS_CHANGED",409);return claimed;
}
export async function updateExtras(id:string,owner:string,version:number,selected:Selection[],emailHash?:string){
 ensureSettlement();const b=await ownedBooking(id,owner,emailHash),d=await extrasState(b),state=d.ancillaries;
 if(state.version!==version)throw new AppError("EXTRAS_CHANGED",409);
 const selectedServices=validateSelections(state,selected);
 if(sameSelections(state.selected,selected))return extrasView(b);
 if(state.expiresAt&&state.expiresAt<=Date.now())throw new AppError("EXTRAS_UNAVAILABLE",409);
 await claimExtras(b,"EXTRAS_UPDATING");
 try{
  const r=data(await provider("/flights/prebooks/"+encodeURIComponent(b.prebookId!)+"/services",{selectedServices}));
  if(!r?.transactionId||!r.secretKey||(r.prebookId&&r.prebookId!==b.prebookId))throw new Error();
  const price=money(r.sellingPriceToUser??r.price,r.currency);
  if(price.currency!==b.currency)throw new Error();
  // Any explicitly returned selection must match the complete replacement.
  const attached=r.booking?.selectedServices??r.selectedServices;
  if(Array.isArray(attached)){
   const sig=(a:any[])=>a.map(x=>[x.serviceId,x.passengerIndex,x.quantity].join(":")).sort().join(",");
   if(sig(attached)!==sig(selectedServices))throw new Error();
  }
  const fresh=r.servicesAttachable?.groups?readCatalog(r.servicesAttachable,price.currency,randomUUID):undefined;
  const options=fresh?reconcileCatalog(state.options,fresh,selected):state.options;
  const exp=Date.parse(r.servicesAttachable?.expiresAt??"");
  const next={...state,options,selected,version:state.version+1,expiresAt:Number.isFinite(exp)?exp:state.expiresAt};
  const chosen=selected.map(x=>({option:state.options.find(y=>y.key===x.key)!,quantity:x.quantity,passengerIndex:x.passengerIndex}));
  const summary={...(b.summary as OfferSummary),price,addedBaggage:chosen.filter(x=>x.option.category!=="seat").map(x=>({name:x.option.name,quantity:x.quantity,passengerIndex:x.passengerIndex})),addedSeats:chosen.filter(x=>x.option.category==="seat").map(x=>({name:x.option.name,quantity:x.quantity,passengerIndex:x.passengerIndex}))};
  const updated=await patch(b.id,{status:"EXTRAS_PENDING",price:String(price.amount),summary,transactionId:r.transactionId,paymentSecret:await seal(r.secretKey),encryptedDetails:await seal({...d,ancillaries:next,paymentPublishableKey:validPublishableKey(r.publishableKey,config().sandbox)?r.publishableKey:d.paymentPublishableKey})});
  return extrasView(updated);
 }catch{await patch(b.id,{status:"EXTRAS_UNKNOWN",paymentSecret:null});throw new AppError("EXTRAS_UNCERTAIN",409)}
}
export async function confirmExtras(id:string,owner:string,version:number,emailHash?:string){
 ensureSettlement();const b=await ownedBooking(id,owner,emailHash),d=await extrasState(b);
 if(d.ancillaries.version!==version)throw new AppError("EXTRAS_CHANGED",409);
 if(!b.paymentSecret||!b.transactionId)throw new AppError("PAYMENT_UNAVAILABLE",409);
 const updated=await claimExtras(b,"PAYMENT_PENDING","READY");await event(updated);return paymentView(updated)
}
export async function reopenExtras(id:string,owner:string,revision:string,emailHash?:string){
 ensureSettlement();const b=await ownedBooking(id,owner,emailHash);
 if(b.status==="EXTRAS_PENDING")return extrasView(b);
 if(!b.transactionId||revision!==hash("payment:"+b.transactionId)||b.kind!=="flights"||b.status!=="PAYMENT_PENDING"||b.paymentStatus!=="READY"||!b.expiresAt||b.expiresAt.getTime()<=Date.now())throw new AppError("BOOKING_IN_PROGRESS",409);
 const [updated]=await db().update(bookings).set({status:"EXTRAS_PENDING",paymentStatus:"NONE",updatedAt:new Date()}).where(and(eq(bookings.id,id),eq(bookings.status,"PAYMENT_PENDING"),eq(bookings.paymentStatus,"READY"),eq(bookings.transactionId,b.transactionId!))).returning();
 if(!updated)throw new AppError("BOOKING_IN_PROGRESS",409);await event(updated);return extrasView(updated)
}
async function readPayment(b:Row):Promise<PaymentCheck>{
 if(!b.paymentSecret||!b.transactionId||!b.prebookId||!b.encryptedDetails)return "unavailable";
 const c=config();
 try{
  const secret=await unseal<string>(b.paymentSecret),details=await unseal<Details>(b.encryptedDetails);
  const id=intentId(secret);
  if(!id||b.transactionId.startsWith("pi_")&&b.transactionId!==id)return "mismatch";
  let key=validPublishableKey(details.paymentPublishableKey,c.sandbox)?details.paymentPublishableKey:c.NUITEE_STRIPE_PUBLISHABLE_KEY;
  if(!validPublishableKey(key,c.sandbox)){
   // Existing sessions and hotel responses may omit the key. Retrieve prebook
   // without creating a new intent, and accept only the same checkout identity.
   const hotel=b.kind==="hotels";
   const r=data(await provider((hotel?"/prebooks/":"/flights/prebooks/")+encodeURIComponent(b.prebookId),undefined,{bookingHost:hotel}));
   if(r?.prebookId!==b.prebookId||r.transactionId!==b.transactionId||r.secretKey!==secret)return "unavailable";
   key=r.publishableKey;
   // Observed in Sandbox: the matching hotel prebook omits the public key.
   // The existing configured key remains preferred and live behavior is unchanged.
   if(c.sandbox&&hotel&&!validPublishableKey(key,true))key=await sandboxPublishableKey();
  }
  if(!validPublishableKey(key,c.sandbox))return "unavailable";
  return inspectPayment(secret,key,{amount:Number(b.price),currency:b.currency},c.sandbox);
 }catch{return "unavailable"}
}
export async function paymentSession(id:string,owner:string,revision?:string,emailHash?:string){
 ensureSettlement();let b=await ownedBooking(id,owner,emailHash);
 if(b.status!=="PAYMENT_PENDING"||!b.paymentSecret||!b.expiresAt||b.expiresAt.getTime()<Date.now())throw new AppError("OFFER_UNAVAILABLE",409);
 if(!b.transactionId||revision!==hash("payment:"+b.transactionId))throw new AppError("BOOKING_IN_PROGRESS",409);
 const check=await readPayment(b);
 if(check==="authorized"||check==="processing"){
  if(b.paymentStatus==="AWAITING_CUSTOMER")return {resumeStatus:true};
  throw new AppError("PAYMENT_UNAVAILABLE",409);
 }
 if(check!=="retryable")throw new AppError("PAYMENT_UNAVAILABLE",409);
 if(b.paymentStatus==="READY"){
  const [claimed]=await db().update(bookings).set({paymentStatus:"AWAITING_CUSTOMER",updatedAt:new Date()}).where(and(eq(bookings.id,id),eq(bookings.status,"PAYMENT_PENDING"),eq(bookings.paymentStatus,"READY"),eq(bookings.paymentSecret,b.paymentSecret),sql`${bookings.expiresAt}>now()`)).returning();
  if(!claimed)throw new AppError("BOOKING_IN_PROGRESS",409);b=claimed;
 }
 b=await ownedBooking(id,owner,emailHash);
 if(b.status!=="PAYMENT_PENDING"||b.paymentStatus!=="AWAITING_CUSTOMER"||!b.paymentSecret||!b.expiresAt||b.expiresAt.getTime()<=Date.now()||revision!==hash("payment:"+b.transactionId))throw new AppError("PAYMENT_UNAVAILABLE",409);
 return {secretKey:await unseal<string>(b.paymentSecret),publicKey:config().sandbox?"sandbox":"live"}
}
export function normalizeStatus(raw:any,kind:string){
 const status=String(raw?.booking?.status??raw?.booking?.order?.status??raw?.status??raw?.bookingStatus??"").toUpperCase();
 const payment=String(raw?.booking?.paymentStatus??raw?.paymentStatus??"").trim().toLowerCase();
 // Nuitee defines CONFIRMED on a flight booking record as issued, even without ticketData.
 const confirmed=["CONFIRMED","TICKETED"].includes(status);
 return {status:confirmed?"CONFIRMED":["CANCELLED","CANCELLED_WITH_CHARGES","CANCELED"].includes(status)?"CANCELLED":status==="FAILED"||(status==="CREATED"&&payment==="failed")?"BOOKING_FAILED":"BOOKING_PENDING",paymentStatus:payment==="completed"||(kind==="hotels"&&payment==="succeeded")?"CONFIRMED":payment==="failed"?"PAYMENT_FAILED":payment==="not_required"?"NOT_REQUIRED":"VERIFYING",ticketStatus:kind==="flights"&&(status==="TICKETED"||(status==="CONFIRMED"&&(!!raw?.booking?.bookingId||!!(raw?.ticketData??raw?.booking?.ticketData))))?"TICKETED":"NOT_ISSUED"}
}
async function applyProviderResult(b:Row,r:any){
 const status=normalizeStatus(r,b.kind);
 if(status.paymentStatus==="VERIFYING"&&b.kind==="flights")console.warn("flight_payment_unverified",JSON.stringify({bookingStatus:status.status,hasPaymentStatus:typeof (r?.booking?.paymentStatus??r?.paymentStatus)==="string",hasPaymentObject:!!(r?.booking?.payment??r?.payment),hasProviderId:!!(r?.booking?.bookingId??r?.bookingId??b.providerId)}));
 const summary=b.summary as OfferSummary;
 const financials=b.kind==="flights"?readFlightFinancials(r,b.currency,summary.financials):undefined;
 const record=r?.booking??r;
 if((b.providerId&&record?.bookingId&&b.providerId!==record.bookingId)||(record?.clientReference&&record.clientReference!==b.id))return publicBooking(b);
 const providerId=r?.bookingId??r?.booking?.bookingId??b.providerId;
 const reference=r?.airlineLocators?.[0]?.airlinePnr??r?.booking?.airlineLocators?.[0]?.airlinePnr??r?.hotelConfirmationCode??r?.bookingRef??r?.booking?.bookingRef??b.reference??providerId??null;
 const confirmed=status.status==="CONFIRMED"&&typeof providerId==="string"&&reference;
 const itinerary=confirmed&&b.kind==="flights"?flightChanges(summary,record):null;
 const changes={...status,ticketStatus:b.ticketStatus==="TICKETED"&&status.status!=="CANCELLED"?"TICKETED":status.ticketStatus,status:status.status==="CONFIRMED"&&!confirmed?"BOOKING_PENDING":b.status==="CONFIRMED"&&status.status==="BOOKING_PENDING"?"CONFIRMED":status.status,paymentStatus:status.status==="CANCELLED"?"REFUND_PENDING":b.paymentStatus==="CONFIRMED"?"CONFIRMED":status.status==="BOOKING_FAILED"&&status.paymentStatus!=="CONFIRMED"?"PAYMENT_REVIEW":status.paymentStatus};
 let details:Details|undefined;
 if(b.encryptedDetails){
  details=await unseal<Details>(b.encryptedDetails);
  const passengers=r?.booking?.passengers??r?.passengers;
  if(!details.passengers?.length&&Array.isArray(passengers)){
   details.passengers=passengers.slice(0,30).filter((p:any)=>typeof p?.firstName==="string"&&typeof p?.lastName==="string").map((p:any)=>({firstName:p.firstName.slice(0,120),lastName:p.lastName.slice(0,120)}));
  }
 }
 const [updated]=await db().update(bookings).set({...changes,...(financials||itinerary?{summary:{...summary,...(itinerary??{}),...(financials?{financials}:{})}}:{}),providerId:typeof providerId==="string"?providerId:b.providerId,reference:typeof reference==="string"?reference:b.reference,paymentSecret:null,...(details?{encryptedDetails:await seal(details)}:{}),updatedAt:new Date()}).where(and(eq(bookings.id,b.id),eq(bookings.status,b.status),eq(bookings.paymentStatus,b.paymentStatus),eq(bookings.ticketStatus,b.ticketStatus),eq(bookings.updatedAt,b.updatedAt))).returning();
 if(!updated){const [current]=await db().select().from(bookings).where(eq(bookings.id,b.id));return publicBooking(current)}
 if(updated.status!==b.status||updated.paymentStatus!==b.paymentStatus||updated.ticketStatus!==b.ticketStatus)await event(updated);
 await notifyBooking(updated,details);
 return publicBooking(updated);
}
async function notifyBooking(updated:Row,details?:Details){
 if(updated.paymentStatus==="CONFIRMED"&&details&&["BOOKING_PENDING","CONFIRMED"].includes(updated.status)&&updated.reference){
  try{await bookingNotification(updated,details,"payment")}catch{/* Email failure must never reverse payment or booking state. */}
  if(updated.status==="CONFIRMED"){
   // Booking confirmation is a text receipt, independent of ticket/PDF issuance.
   try{await bookingNotification(updated,details,"confirmation")}catch{}
   try{await queueDocuments(updated)}catch{}
  }
 }
}
async function completeCheckedPayment(b:Row){
 ensureSettlement();
 // Authorization is not a captured payment or a confirmed reservation.
 // Claim before the one and only Book submission; never retry an uncertain POST.
 if(b.status!=="PAYMENT_PENDING"||b.paymentStatus!=="AWAITING_CUSTOMER"||b.providerId||!b.transactionId||!b.prebookId||!b.encryptedDetails||!b.expiresAt||b.expiresAt.getTime()<=Date.now())return publicBooking(b);
 const [claimed]=await db().update(bookings).set({status:"BOOKING_PENDING",paymentStatus:"VERIFYING",updatedAt:new Date()}).where(and(eq(bookings.id,b.id),eq(bookings.status,"PAYMENT_PENDING"),eq(bookings.paymentStatus,"AWAITING_CUSTOMER"),eq(bookings.transactionId,b.transactionId),eq(bookings.prebookId,b.prebookId),eq(bookings.updatedAt,b.updatedAt),sql`${bookings.expiresAt}>now() AND ${bookings.providerId} IS NULL`)).returning();
 if(!claimed)return publicBooking((await db().select().from(bookings).where(eq(bookings.id,b.id)))[0]);
 const id=b.id;
 await event(claimed).catch(()=>console.warn("booking_event_failed"));
 await queueBookingRequest(claimed).catch(()=>{});
 try{
  const payment={method:"TRANSACTION_ID",transactionId:b.transactionId};
  if(!b.prebookId||!b.transactionId||!b.encryptedDetails)throw new AppError("NOT_CONFIGURED",503);
  const d=await unseal<Details>(b.encryptedDetails);
  const r=b.kind==="flights"?data(await provider("/flights/bookings",{prebookId:b.prebookId,clientReference:b.id,customTags:{NASHMI_ID:b.id},payment})):data(await provider("/rates/book",{prebookId:b.prebookId,clientReference:b.id,holder:{firstName:d.contact.firstName,lastName:d.contact.lastName,email:d.contact.email},guests:d.guests.map(g=>({...g,email:d.contact.email})),payment},{bookingHost:true}));
  // Hotel Book can omit paymentStatus. Check the same reservation before sending
  // a pending notice. Never retry Book on an ambiguous or unavailable GET.
  if(b.kind==="hotels"&&typeof r?.bookingId==="string"&&r.bookingId&&normalizeStatus(r,b.kind).paymentStatus==="VERIFYING"){
   try{
    const detail=data(await provider("/bookings/"+encodeURIComponent(r.bookingId),undefined,{bookingHost:true}));
    if(detail?.bookingId===r.bookingId&&(!detail.clientReference||detail.clientReference===id)){
     Object.assign(r,detail);
    }
   }catch{/* Persist Book and let the scheduled reader retry. */}
  }
  return await applyProviderResult(claimed,r)
 }catch(e){console.warn("booking_submission_unverified",e instanceof AppError?e.code:"unexpected");return publicBooking((await db().select().from(bookings).where(eq(bookings.id,id)))[0])}
}
async function resolveAwaitingPayment(b:Row){
 if(b.status!=="PAYMENT_PENDING"||!["AWAITING_CUSTOMER","PAYMENT_REVIEW"].includes(b.paymentStatus))return publicBooking(b);
 const checked=await readPayment(b);
 const expired=!b.expiresAt||b.expiresAt.getTime()<=Date.now();
 if(checked==="authorized"&&!expired&&b.paymentStatus==="AWAITING_CUSTOMER")return completeCheckedPayment(b);
 // Neither a missing booking nor an expired prebook proves release/refund.
 // After expiry or mismatch, surface an explicit review state and only reconcile
 // existing provider bookings. Cancelled intents are the sole terminal payment failure.
 if(checked==="cancelled"||b.paymentStatus==="AWAITING_CUSTOMER"&&(expired||checked==="mismatch")){
  const [updated]=await db().update(bookings).set({
   status:checked==="cancelled"?"BOOKING_FAILED":"PAYMENT_PENDING",
   paymentStatus:checked==="cancelled"?"PAYMENT_FAILED":"PAYMENT_REVIEW",...(checked==="cancelled"?{paymentSecret:null}:{}),updatedAt:new Date()
  }).where(and(eq(bookings.id,b.id),eq(bookings.status,b.status),eq(bookings.paymentStatus,b.paymentStatus),eq(bookings.updatedAt,b.updatedAt))).returning();
  if(updated){await event(updated).catch(()=>console.warn("booking_event_failed"));return publicBooking(updated)}
  return publicBooking((await db().select().from(bookings).where(eq(bookings.id,b.id)))[0]);
 }
 return publicBooking(b);
}
export async function finalize(id:string,owner:string,emailHash?:string){
 const b=await ownedBooking(id,owner,emailHash);ensureSettlement();
 if(b.status==="PAYMENT_PENDING"&&b.paymentStatus==="AWAITING_CUSTOMER")return resolveAwaitingPayment(b);
 return publicBooking(b);
}
export async function refresh(id:string,owner:string,emailHash?:string){
 const b=await ownedBooking(id,owner,emailHash);
 const found=await reconcile(b);
 if(found.status==="PAYMENT_PENDING"&&["AWAITING_CUSTOMER","PAYMENT_REVIEW"].includes(found.paymentStatus))return resolveAwaitingPayment((await db().select().from(bookings).where(eq(bookings.id,id)))[0]);
 return found
}
// Reconciliation only reads existing provider bookings; it never creates another charge or booking.
export async function reconcile(b:Row,lists=new Map<string,Promise<any>>(),eventId?:string){
 if(["CANCEL_PENDING","CANCELLED"].includes(b.status))return publicBooking(await reconcileCancellation(b));
 const awaiting=b.status==="PAYMENT_PENDING"&&["AWAITING_CUSTOMER","PAYMENT_REVIEW"].includes(b.paymentStatus);
 if(!awaiting&&b.status!=="BOOKING_PENDING"&&!(b.status==="BOOKING_FAILED"&&["CONFIRMED","PAYMENT_REVIEW"].includes(b.paymentStatus))&&!(b.status==="CONFIRMED"&&(b.paymentStatus==="VERIFYING"||b.kind==="flights"&&b.ticketStatus!=="TICKETED")))return publicBooking(b);
 let pid=b.providerId??eventId;
 if(!pid){
  const q=b.kind==="flights"?"/flights/bookings":"/bookings?"+new URLSearchParams({
   bookingStartDate:b.createdAt.toISOString().slice(0,10),sandbox:config().sandbox?"1":"0"
  });
  // Reuse a single list read within this scheduled batch only.
  if(!lists.has(q))lists.set(q,provider(q,undefined,{bookingHost:b.kind==="hotels"}));
  const result=await lists.get(q);
  if(!result||result.data==null)throw new AppError("PROVIDER_UNAVAILABLE",502);
  // Flight lists use data: [{bookings: [...]}]. Match only our exact client reference.
  const groups=Array.isArray(result.data)?result.data:[result.data];
  const items=groups.flatMap((x:any)=>Array.isArray(x?.bookings)?x.bookings:x?[x]:[]);
  const candidates=items.map((x:any)=>x?.booking??x).filter(Boolean).map((x:any)=>({clientReference:x.clientReference??x.client_reference,bookingId:x.bookingId??x.booking_Id})).filter((x:any)=>x.clientReference===b.id&&typeof x.bookingId==="string");
  if(candidates.length>1)throw new AppError("BOOKING_IN_PROGRESS",409);
  if(candidates.length===0)return publicBooking(b);
  pid=candidates[0].bookingId;
 }
 if(!pid)return publicBooking(b);
 const r=data(await provider((b.kind==="flights"?"/flights/bookings/":"/bookings/")+encodeURIComponent(pid),undefined,{bookingHost:b.kind==="hotels"}));
 const record=r?.booking??r;
 if(!record||(record.bookingId&&record.bookingId!==pid)||(record.clientReference&&record.clientReference!==b.id))return publicBooking(b);
 if(!b.providerId&&(record.bookingId!==pid||eventId&&record.clientReference!==b.id))return publicBooking(b);
 return applyProviderResult(b,r);
}
// Scheduled recovery only submits an unattempted Book after independently verifying
// the original authorized intent. Already-submitted bookings remain GET-only.
export async function reconcileDueBookings(){
 if(!config().bookingAllowed)return;
 const now=new Date(),cutoff=new Date(now.getTime()-120000);
 // Look for an existing booking first; only authorized, unexpired sessions can be completed.
 const awaiting=and(eq(bookings.status,"PAYMENT_PENDING"),or(eq(bookings.paymentStatus,"AWAITING_CUSTOMER"),and(eq(bookings.paymentStatus,"PAYMENT_REVIEW"),sql`${bookings.createdAt} > now() - interval '7 days'`)));
 const pending=or(awaiting,eq(bookings.status,"BOOKING_PENDING"),and(eq(bookings.status,"BOOKING_FAILED"),or(eq(bookings.paymentStatus,"CONFIRMED"),eq(bookings.paymentStatus,"PAYMENT_REVIEW"))),and(eq(bookings.status,"CONFIRMED"),or(eq(bookings.paymentStatus,"VERIFYING"),and(eq(bookings.kind,"flights"),ne(bookings.ticketStatus,"TICKETED")))));
 const active=and(eq(bookings.status,"PAYMENT_PENDING"),eq(bookings.paymentStatus,"AWAITING_CUSTOMER"),sql`${bookings.expiresAt}>now()`);
 const fresh=await db().select().from(bookings).where(active).orderBy(asc(bookings.updatedAt)).limit(5);
 const older=await db().select().from(bookings).where(and(pending,lt(bookings.updatedAt,cutoff),sql`NOT COALESCE((${active}),false)`)).orderBy(asc(bookings.updatedAt)).limit(10-fresh.length);
 const rows=[...fresh,...older];
 // Sequential provider reads avoid a burst beyond sandbox API limits.
 const lists=new Map<string,Promise<any>>();
 for(const b of rows){
  try{
   const found=await reconcile(b,lists);
   if(found.status==="PAYMENT_PENDING"&&["AWAITING_CUSTOMER","PAYMENT_REVIEW"].includes(found.paymentStatus))await resolveAwaitingPayment((await db().select().from(bookings).where(eq(bookings.id,b.id)))[0]);
  }catch(e){console.warn("booking_reconcile_failed",e instanceof AppError?e.message:"unexpected")}
  // Rotate even when a lookup has no result or the provider is unavailable;
  // the equality check prevents overwriting a concurrent successful update.
  await db().update(bookings).set({updatedAt:new Date()}).where(and(eq(bookings.id,b.id),eq(bookings.updatedAt,b.updatedAt),eq(bookings.status,b.status),eq(bookings.paymentStatus,b.paymentStatus)));
 }

}
function customerQuote<T extends {financials?:unknown}>(quote:T){return {...quote,financials:undefined}}
export async function cancelQuote(id:string,owner:string,emailHash?:string,admin=false){const quote=await quoteCancellation(await ownedBooking(id,owner,emailHash));return admin?quote:customerQuote(quote)}
export async function cancel(id:string,token:string,owner:string,emailHash?:string,admin=false){
 const result=await requestCancellation(await ownedBooking(id,owner,emailHash),token);
 return "booking" in result&&result.booking?publicBooking(result.booking):!admin&&result.quote?{...result,quote:customerQuote(result.quote)}:result;
}
