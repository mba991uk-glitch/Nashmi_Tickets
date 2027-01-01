import {segment} from "../providers/nuitee/flight-model";
import {flightStops,itineraryKey} from "@/shared/flight";
import type {OfferSummary,Segment} from "../providers/nuitee/types";
import type {Money} from "../pricing/money";
import {minor,round} from "../pricing/money";

export const noticeKinds=["schedule_changed","provider_notification","flight_compensation","hotel_book_error","hotel_amendment","hotel_relocation","hotel_checkin","hotel_compensation","hotel_confirmation_number"] as const;
export type NoticeKind=typeof noticeKinds[number];
export type ProviderNotice={key:string;kind:NoticeKind;at:string;review:boolean;notificationType?:string;severity?:"info"|"warning"|"critical";email:boolean};
export type ProviderCompensation={id:string;amount:Money;status:"completed"|"pending_bank_transfer";card?:Money;bank?:Money};
export type ProviderUpdates={notices:ProviderNotice[];compensations?:ProviderCompensation[];checkinAvailable?:boolean;checkinUpdatedAt?:string;checkinSource?:string};
export type PrivateCheckin={updatedAt:string;source:string;instructions:string;idRequired:boolean;arrivalTimeRequested:boolean;hasCommunication:boolean;email?:string;phone?:string;additionalPhones:string[]};
export type StoredBookingSummary=OfferSummary&{providerUpdates?:ProviderUpdates;providerPrivate?:string};

const text=(v:unknown,n=250)=>typeof v==="string"?v.replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,n):"";
const iso=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)&&Number.isFinite(Date.parse(v))?v:undefined;
const day=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:undefined;
const code=(v:unknown)=>typeof v==="string"&&/^[A-Z]{3}$/.test(v)?v:undefined;
// Reject partial/malformed itineraries rather than replacing a complete ticket.
export function currentSegments(raw:any):Segment[]|null{
 if(!Array.isArray(raw)||!raw.length||raw.length>40)return null;
 const result:Segment[]=[];
 for(const x of raw){
  const origin=code(x?.originCode),destination=code(x?.destinationCode),departure=iso(x?.departureTime),arrival=iso(x?.arrivalTime),direction=x?.direction;
  const carrierCode=text(x?.carrier?.marketingCode,3),number=text(String(x?.flight?.marketingNumber??""),10);
  if(!origin||!destination||!departure||!arrival||!["OUTBOUND","INBOUND"].includes(direction)||!/^[A-Z0-9]{2,3}$/.test(carrierCode)||!/^[0-9A-Z]{1,10}$/.test(number))return null;
  const minutes=Number(x?.duration?.minutes);
  result.push({...segment(x),origin,destination,departure,arrival,direction,carrier:text(x?.carrier?.marketingName)||carrierCode,flight:carrierCode+number,minutes:Number.isFinite(minutes)&&minutes>=0?minutes:0,...(text(x?.segmentKey,100)?{segmentKey:text(x.segmentKey,100)}:{})});
 }
 if(!result.some(s=>s.direction==="OUTBOUND"))return null;
 return result;
}
export function flightChanges(summary:StoredBookingSummary,record:any){
 const segments=currentSegments(record?.journey?.segments);
 if(!segments||summary.segments?.some(s=>s.direction==="INBOUND")&&!segments.some(s=>s.direction==="INBOUND"))return null;
 // Preserve quoted price, baggage, financials and all other original purchase facts.
 const outbound=segments.filter(s=>s.direction==="OUTBOUND"),inbound=segments.filter(s=>s.direction==="INBOUND");
 const patch:Partial<StoredBookingSummary>={segments,subtitle:outbound[0].origin+" → "+outbound.at(-1)!.destination,date:outbound[0].departure.slice(0,10),title:outbound[0].carrier,minutes:typeof record?.journey?.totalDuration?.minutes==="number"&&Number.isFinite(record.journey.totalDuration.minutes)&&record.journey.totalDuration.minutes>0?record.journey.totalDuration.minutes:itineraryKey({...summary,segments})===itineraryKey(summary)?summary.minutes:undefined,stops:flightStops(segments)};
 if(inbound.length)patch.endDate=inbound[0].departure.slice(0,10);
 else if(summary.endDate)patch.endDate=undefined;
 return patch;
}
export function hotelChanges(summary:StoredBookingSummary,record:any){
 const title=text(record?.hotel?.name),hotelId=text(record?.hotel?.hotelId??record?.hotel?.id,100);
 const date=day(record?.checkin),endDate=day(record?.checkout);
 if(!title||!date||!endDate||date>=endDate)return null;
 const moved=hotelId&&summary.hotelId?hotelId!==summary.hotelId:title!==summary.title;
 // Do not retain misleading photos, address, rating or room description after relocation.
 return {title,date,endDate,...(hotelId?{hotelId}:moved?{hotelId:undefined}:{}),...(moved?{image:undefined,hotelImages:undefined,hotelAddress:undefined,hotelAmenities:undefined,hotelContent:undefined,hotelRoomRates:undefined,hotelReviewCount:undefined,hotelCity:undefined,stars:undefined,rating:undefined,subtitle:"",board:undefined}: {})};
}
function amount(v:unknown,currency:unknown,expected:string):Money|undefined{
 if(currency!==expected||typeof v!=="number"||!Number.isFinite(v)||v<0||!Number.isSafeInteger(minor(v,expected))||round(v,expected)!==v)return undefined;
 return {amount:v,currency:expected};
}
export function compensation(raw:any,currency:string):ProviderCompensation|null{
 const id=text(raw?.compensationId,200),status=raw?.status,total=amount(raw?.amount,raw?.currency,currency);
 if(!id||!total||!["completed","pending_bank_transfer"].includes(status))return null;
 const card=amount(raw.stripeRefundAmount,raw.currency,currency),bank=amount(raw.bankTransferAmount,raw.currency,currency);
 if((raw.stripeRefundAmount!=null&&!card)||(raw.bankTransferAmount!=null&&!bank)||minor((card?.amount??0)+(bank?.amount??0),currency)>minor(total.amount,currency))return null;
 return {id,amount:total,status,card,bank};
}
// Treat property HTML as untrusted text. No raw HTML, active elements or links are rendered.
export function instructionText(v:unknown){
 if(typeof v!=="string")return "";
 return v.slice(0,16000).replace(/<(script|style|iframe|object|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,"").replace(/<\/?(?:p|li|br|div|ul|ol|h[1-6])\b[^>]*>/gi,"\n").replace(/<[^>]*>/g,"").replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39);/g,x=>({"&amp;":"&","&lt;":"<","&gt;":">","&quot;":'"',"&apos;":"'","&#39;":"'","&nbsp;":" "}[x]??x)).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,"").replace(/\n{3,}/g,"\n\n").trim().slice(0,8000);
}
export function checkin(raw:any):PrivateCheckin|null{
 const updatedAt=iso(raw?.updatedAt),source=text(raw?.checkinSourceEventId,200);
 if(!updatedAt||!source||typeof raw.instructions!=="string")return null;
 const email=text(raw.propertyContact?.email,254),phone=text(raw.propertyContact?.phone,40);
 return {updatedAt,source,instructions:instructionText(raw.instructions),idRequired:raw.idRequired===true,arrivalTimeRequested:raw.arrivalTimeRequested===true,hasCommunication:raw.hasCommunication===true,...( /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?{email}:{}),...(/^\+?[\d\s().-]{5,40}$/.test(phone)?{phone}:{}),additionalPhones:Array.isArray(raw.propertyContact?.additionalPhones)?raw.propertyContact.additionalPhones.slice(0,5).filter((x:unknown)=>typeof x==="string"&&/^\+?[\d\s().-]{5,40}$/.test(x)):[]};
}
export function latestCheckin(a:PrivateCheckin|null,b:PrivateCheckin|null){return !a?b:!b?a:Date.parse(b.updatedAt)>=Date.parse(a.updatedAt)?b:a}
