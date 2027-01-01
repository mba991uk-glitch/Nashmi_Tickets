import {checkedSegments,flightMetadata,flightItinerary} from "./flight-model";
import {offerExpired} from "@/shared/flight";
import {hotelListing,hotelRoomRates,hotelHeadline} from "./hotel-model";
import {hotelOccupancies,HOTEL_PAGE_SIZE,HOTEL_MAX_OFFSET} from "@/shared/hotel";
import {getSettings} from "../../admin/settings";
import {AppError} from "../../errors";
import {provider} from "./client";
import {seal,unseal} from "../../security/session";
import type {SearchInput} from "./validation";
import type {Offer,OfferSummary,StoredOffer} from "./types";
import {type Money} from "@/server/pricing/money";
export const safe=(x:unknown)=>typeof x==="string"?x.replace(/nuit[ée]e(?:\s+air)?/gi,"").trim().slice(0,250):"";
export function money(amount:unknown,currency:unknown):Money{
 if(typeof amount!=="number"||!Number.isFinite(amount)||amount<0||typeof currency!=="string"||!/^[A-Z]{3}$/.test(currency))throw new AppError("PRICE_UNAVAILABLE",409);
 return {amount,currency}
}
export function flightPrice(j:any){return money(j?.pricing?.display?.total,j?.pricing?.display?.currency)}
export function policy(rates:any[]){return rates.map(r=>{
 const raw=r.cancellationPolicies?.cancelPolicyInfos,items=Array.isArray(raw)?raw:[],rules=items.map((p:any)=>({cancelTime:typeof p.cancelTime==="string"?p.cancelTime:"",amount:typeof (p.amount??p.penaltyAmount)==="number"?(p.amount??p.penaltyAmount):NaN,currency:String(p.currency??"")})).filter(p=>Number.isFinite(p.amount)&&p.amount>=0&&p.cancelTime&&/^[A-Z]{3}$/.test(p.currency));
 return {tag:rules.length!==items.length?"":String(r.cancellationPolicies?.refundableTag??""),rules};
})}
export function hotelFees(rates:any[]){return rates.flatMap(r=>(r.retailRate?.taxesAndFees??[]).filter((f:any)=>Number.isFinite(f.amount)&&f.amount>=0&&typeof f.currency==="string"&&/^[A-Z]{3}$/.test(f.currency)).map((f:any)=>({amount:f.amount,currency:f.currency,included:typeof f.included==="boolean"?f.included:null,description:safe(f.description)})))}
export {segment,normalizeBaggage} from "./flight-model";
async function token(offerId:string,summary:OfferSummary,input:SearchInput,owner:string,markup:number,expiration?:string,requestedMargins?:StoredOffer["requestedMargins"]):Promise<Offer>{
 const providerExpiry=Date.parse(expiration??"");const expires=Math.min(Date.now()+9*60_000,Number.isFinite(providerExpiry)?providerExpiry:Infinity);
 const payload:StoredOffer={providerOfferId:offerId,summary,input,owner,expires,markup,...(requestedMargins?{requestedMargins}:{})};return {summary,token:await seal(payload)}
}
export async function readOffer(value:string,owner:string):Promise<StoredOffer>{
 try{const o=await unseal<StoredOffer>(value);if(o.owner!==owner||o.expires<Date.now()||!o.providerOfferId)throw new Error();return o}catch{throw new AppError("OFFER_UNAVAILABLE",409)}
}
type RawOffer={id:string;summary:OfferSummary;expiration?:string};
type HotelPage={offset:number;hasMore:boolean;propertiesChecked:number};
export function selectedMarkup(c:{markup:number;serviceMarkups?:{flights?:number;hotels?:number;bags?:number;seats?:number;adventures?:number}},kind:SearchInput["kind"]){return c.serviceMarkups?.[kind]??c.markup}
export function flightMargins(c:{markup:number;serviceMarkups?:{flights?:number;bags?:number;seats?:number}}){return {rateSearch:selectedMarkup(c,"flights"),...(c.serviceMarkups?.bags!==undefined?{bags:c.serviceMarkups.bags}:{}),...(c.serviceMarkups?.seats!==undefined?{seats:c.serviceMarkups.seats}:{})}}
async function collect(input:SearchInput,c:Awaited<ReturnType<typeof getSettings>>["value"],page?:HotelPage):Promise<RawOffer[]>{
 const markup=selectedMarkup(c,input.kind);if(!c.currencies.includes(input.currency))throw new AppError("INVALID_INPUT",400);
 // USD is the confirmed checkout currency. Display conversions use FX, never change the intent.
 if(input.kind==="adventures")throw new AppError("SERVICE_UNAVAILABLE",409);
 if(input.kind==="flights"){
  if(!c.flights)throw new AppError("SERVICE_UNAVAILABLE",409);
  const legs=[{origin:input.origin,destination:input.destination,date:input.date,direction:"OUTBOUND"},...(input.returnDate?[{origin:input.destination,destination:input.origin,date:input.returnDate,direction:"INBOUND"}]:[])];
  const r=await provider("/flights/rates",{legs,adults:input.adults,children:input.children,infants:input.infants,cabinClass:input.cabin,currency:"USD",country:"JO",margin:flightMargins(c)});
  const out:{id:string;summary:OfferSummary;expiration?:string}[]=[];
  for(const group of r.data??[])for(const j of group.journeys??[]){
   const segs=checkedSegments(j.segments);
   if(!segs?.length)continue;
   for(const o of j.offers??[]){try{
    if(offerExpired(o.expiration))continue;const price=flightPrice(o);if(price.currency!=="USD")continue;const summary:OfferSummary={kind:"flights",title:segs[0].carrier,subtitle:input.origin+" → "+input.destination,date:input.date,endDate:input.returnDate,price,refundable:null,...flightItinerary(segs,j.totalDuration?.minutes),...flightMetadata(o),offerExpiresAt:Number.isFinite(Date.parse(o.expiration))?o.expiration:undefined};
    if(typeof o.offerId==="string"&&o.offerId)out.push({id:o.offerId,summary,expiration:o.expiration})
   }catch{/* malformed/incomplete rate not sellable */}}
  }
  return out.sort((a,b)=>a.summary.price.amount-b.summary.price.amount).slice(0,80)
 }
 if(!c.hotels)throw new AppError("SERVICE_UNAVAILABLE",409);
 const offset=input.offset??0;
 const h=await provider("/data/hotels?"+new URLSearchParams({countryCode:input.country,cityName:input.city,limit:String(HOTEL_PAGE_SIZE),offset:String(offset),...(input.hotelName?{hotelName:input.hotelName}:{})}));
 const hotels=Array.isArray(h.data)?h.data.slice(0,HOTEL_PAGE_SIZE):[];
 const hotelIds=Array.from(new Set<string>(hotels.map((x:any)=>x.id??x.hotelId).filter((v:any)=>typeof v==="string"&&v.length>0&&v.length<=100)));
 if(page){page.propertiesChecked=hotelIds.length;page.hasMore=hotels.length===HOTEL_PAGE_SIZE&&offset<HOTEL_MAX_OFFSET;}
 if(!hotelIds.length)return [];
 const occupancies=hotelOccupancies(input).map(({adults,children})=>({adults,...(children.length?{children}:{})}));
 const query={hotelIds,occupancies,currency:"USD",guestNationality:input.nationality??"JO",checkin:input.date,checkout:input.checkout,margin:markup,maxRatesPerHotel:8,timeout:12,roomMapping:true};
 const r=await provider("/hotels/rates",query);
 const mapped=Array.isArray(r.data)?r.data:[];
 // Mapping is optional and may omit unmapped properties. At most one extra read
 // for IDs without returned room offers; do not merge unrelated property IDs.
 const missing=hotelIds.filter(id=>!mapped.some((x:any)=>x.hotelId===id&&Array.isArray(x.roomTypes)&&x.roomTypes.length));
 const fallback=missing.length?await provider("/hotels/rates",{...query,hotelIds:missing,roomMapping:false}).catch(error=>{if(mapped.length)return {data:[]};throw error}):{data:[]};
 const results=[...mapped,...(Array.isArray(fallback.data)?fallback.data.filter((x:any)=>missing.includes(x.hotelId)):[])];
 const groups:RawOffer[][]=[];
 for(const h of results){const info=hotels.find((x:any)=>(x.id??x.hotelId)===h.hotelId);if(!info)continue;
  const group:RawOffer[]=[];
  for(const room of (Array.isArray(h.roomTypes)?h.roomTypes:[]).slice(0,8)){try{
   const rates=Array.isArray(room.rates)?room.rates:[],roomRates=hotelRoomRates(rates,input);
   if(!roomRates||rates.some((rate:any)=>Array.isArray(rate.paymentTypes)&&rate.paymentTypes.length&&!rate.paymentTypes.includes("NUITEE_PAY"))||typeof room.offerId!=="string"||!room.offerId)continue;
   const price=money(room.offerRetailRate?.amount,room.offerRetailRate?.currency);
   if(price.currency!=="USD")continue;
   const p=policy(rates);const listing=hotelListing(info);
   const summary:OfferSummary={kind:"hotels",title:safe(info.name)||h.hotelId,...hotelHeadline(roomRates),hotelId:h.hotelId,date:input.date,endDate:input.checkout,price,refundable:p.every(x=>x.tag==="RFN")?true:p.some(x=>x.tag==="NRFN")?false:null,policy:p,fees:hotelFees(rates),...listing,hotelRoomRates:roomRates,hotelCity:input.city,stayRooms:input.rooms,stayGuests:input.adults+input.childrenAges.length,commission:rates.length&&rates.every((x:any)=>Array.isArray(x.commission)&&x.commission.length>0&&x.commission.every((v:any)=>v.currency===price.currency&&typeof v.amount==="number"&&Number.isFinite(v.amount)&&v.amount>=0))?{amount:rates.flatMap((x:any)=>x.commission).reduce((a:number,x:any)=>a+x.amount,0),currency:price.currency}:undefined};
   group.push({id:room.offerId,summary});
  }catch{/* skip invalid */}}
  if(group.length)groups.push(group.sort((a,b)=>a.summary.price.amount-b.summary.price.amount));
 }
 // Guarantee one offer for each available property before adding alternate rates.
 const selected=groups.map(g=>g[0]),more=groups.flatMap(g=>g.slice(1)).sort((a,b)=>a.summary.price.amount-b.summary.price.amount);
 return [...selected,...more.slice(0,Math.max(0,120-selected.length))].sort((a,b)=>a.summary.price.amount-b.summary.price.amount)

}

export async function search(input:SearchInput,owner:string):Promise<{offers:Offer[];markup:number;hotelPage?:HotelPage}>{
 const {value:c}=await getSettings();const hotelPage=input.kind==="hotels"?{offset:input.offset??0,hasMore:false,propertiesChecked:0}:undefined;const offers=await collect(input,c,hotelPage);
 const markup=selectedMarkup(c,input.kind);return {offers:await Promise.all(offers.map(o=>token(o.id,o.summary,input,owner,markup,o.expiration,input.kind==="flights"?flightMargins(c):undefined))),markup,hotelPage}
}
