import {currentSegments} from "../booking/provider-update-model";
import type {OfferSummary} from "../providers/nuitee/types";
import type {ReceiptDetails} from "../email/receipt";
export type DocumentKind="flight-confirmation"|"flight-ticket"|"hotel-voucher";
export type DocumentRow={id:string;kind:string;status:string;paymentStatus:string;ticketStatus:string;reference:string|null;providerId:string|null;summary:unknown;price:string|number;currency:string};
export type DocumentField={label:string;value:string};
export type TravelDocument={title:string;subtitle:string;fields:DocumentField[];footnote:string;sandbox:boolean};
const clean=(v:unknown,max=200)=>typeof v==="string"&&v.trim().length<=max&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v)?v.trim():"";
const name=(p:any)=>[clean(p?.firstName,120),clean(p?.lastName,120)].filter(Boolean).join(" ");
const nameKey=(p:any)=>name(p).normalize("NFC").toLocaleUpperCase("en-US");
const unique=(arr:string[])=>new Set(arr).size===arr.length;
export function confirmedRecord(b:DocumentRow,raw:any){
 const inner=raw?.booking??raw;
 const r=inner&&typeof inner==="object"?{...inner,...(!inner.ticketData&&raw?.ticketData?{ticketData:raw.ticketData}:{})}:null;
 if(b.status!=="CONFIRMED"||b.paymentStatus!=="CONFIRMED"||!b.providerId||r?.bookingId!==b.providerId||!["CONFIRMED","TICKETED"].includes(String(r?.status??r?.bookingStatus??r?.order?.status??"").toUpperCase())||r.clientReference&&r.clientReference!==b.id)return null;
 return r;
}
// Never infer ticket ownership from array order, passengerIndex, or a booking ref.
// An explicitly named ticket is acceptable only if it maps to exactly one
// traveler in the authoritative manifest and every traveler has a ticket.
export function mappedTickets(record:any){
 const manifest=record?.passengers,lines=record?.ticketData?.tickets;
 if(!Array.isArray(manifest)||!Array.isArray(lines)||!manifest.length||manifest.length>30||lines.length>90||lines.length<manifest.length)return null;
 const names=manifest.map(nameKey);
 if(manifest.some(p=>!clean(p?.firstName,120)||!clean(p?.lastName,120))||!unique(names))return null;
 const result=manifest.map(p=>({name:name(p),numbers:[] as string[]}));
 const seen=new Set<string>();
 for(const line of lines){
  const n=clean(line?.ticketNumber,20);
  if(!/^\d{13}$/.test(n)||seen.has(n))return null;
  const explicit=line?.passenger??line;
  if(!clean(explicit?.firstName,120)||!clean(explicit?.lastName,120))return null;
  const i=names.indexOf(nameKey(explicit));
  if(i<0)return null;
  seen.add(n);result[i].numbers.push(n);
 }
 return result.every(x=>x.numbers.length)?result:null;
}
export function buildDocument(b:DocumentRow,d:ReceiptDetails,kind:DocumentKind,raw:any,sandbox:boolean):TravelDocument|null{
 const r=confirmedRecord(b,raw);if(!r)return null;
 const s=b.summary as OfferSummary;
 const f:DocumentField[]=[];const add=(label:string,value:unknown)=>{const v=clean(value,1000);if(v)f.push({label,value:v})};
 const isFlight=kind!=="hotel-voucher";
 if(isFlight){
  if(b.kind!=="flights")return null;
  const segments=currentSegments(r?.journey?.segments);
  const manifest=r?.passengers;
  if(!segments||!Array.isArray(manifest)||!manifest.length||manifest.length>30||manifest.some(p=>!clean(p?.firstName,120)||!clean(p?.lastName,120)))return null;
  const locators=Array.isArray(r.airlineLocators)?r.airlineLocators.map((x:any)=>clean(x?.airlinePnr,30)).filter((x:string)=>/^[A-Z0-9]{3,30}$/i.test(x)):[];
  if(!locators.length)return null;
  add("Airline reservation locator(s)",[...new Set(locators)].join(" / "));
  add("Nuitée booking reference",r.bookingRef);
  if(kind==="flight-ticket"){
   if(b.ticketStatus!=="TICKETED")return null;
   const tickets=mappedTickets(r);if(!tickets)return null;
   for(const p of tickets){add("Passenger",p.name);add("Electronic ticket number(s)",p.numbers.join(" / "))}
  }else for(const passenger of manifest)add("Passenger",name(passenger));
  for(const seg of segments){add("Flight "+seg.flight,seg.origin+" - "+seg.destination);add("Departure (as reported)",seg.departure);add("Arrival (as reported)",seg.arrival);if(seg.operatingCarrier)add("Operated by",seg.operatingCarrier)}
  for(const x of s.baggage??[])add("Included baggage (booking allowance)",[x.type,x.passengerType,x.pieces!==undefined?x.pieces+" piece(s)":"",x.weight!==undefined?x.weight+" kg":""].filter(Boolean).join(" / "));
 }else{
  if(b.kind!=="hotels")return null;
  const property=clean(r?.hotel?.name)||clean(s.title),checkin=clean(r.checkin)||clean(s.date),checkout=clean(r.checkout)||clean(s.endDate);
  if(!property||!/^\d{4}-\d{2}-\d{2}$/.test(checkin)||!/^\d{4}-\d{2}-\d{2}$/.test(checkout)||checkout<=checkin||!d.guests?.length||d.guests.some(g=>!clean(g.firstName,120)||!clean(g.lastName,120)))return null;
  add("Property",property);add("Check-in",checkin);add("Check-out",checkout);
  add("Hotel confirmation code",r.hotelConfirmationCode);add("Provider booking reference",r.bookingRef??b.providerId);add("Address",r?.hotel?.address??(property===s.title?s.hotelAddress:undefined));
  for(const guest of d.guests)add("Guest",name(guest));
  if(r?.hotel?.name===s.title){for(const room of s.hotelRoomRates??[])add("Room "+room.occupancyNumber,[room.name,room.board].filter(Boolean).join(" / "))}
 }
 add("Nashmi booking ID",b.id);add("Booking total",String(b.price)+" "+b.currency);
 return {title:kind==="flight-ticket"?"Electronic Ticket Receipt":kind==="flight-confirmation"?"Flight Booking Confirmation":"Hotel Booking Voucher",subtitle:kind==="flight-ticket"?"Airline-issued ticket information":kind==="flight-confirmation"?"Confirmed reservation • not an electronic ticket":"Confirmed accommodation reservation",fields:f,sandbox,footnote:kind==="flight-ticket"?"Receipt of airline-issued booking data. Not a boarding pass. Check current travel details with the airline.":kind==="flight-confirmation"?"This confirmation is not an electronic ticket or boarding pass. Ticket numbers are not shown here.":"This voucher is not a tax invoice. Use the official provider invoice separately. Property charges may apply."};
}
