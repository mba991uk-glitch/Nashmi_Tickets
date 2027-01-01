import type {Offer,OfferSummary,Segment} from "@/server/providers/nuitee/types";

export function itineraryKey(s:OfferSummary){
 return JSON.stringify((s.segments??[]).map(x=>[x.origin,x.destination,x.flight,x.departure,x.arrival,x.direction]));
}
export function fareSignature(s:OfferSummary){
 return JSON.stringify([s.fare??null,s.segmentFares??[],s.refundable,s.changeable??null,s.baggage??null,s.price]);
}
export function matchingFlightFares(current:Offer,offers:Offer[]){
 if(!current.summary.segments?.length)return [];
 const key=itineraryKey(current.summary),seen=new Set([fareSignature(current.summary)]);
 return offers.filter(x=>{
  if(x.token===current.token||itineraryKey(x.summary)!==key)return false;
  const signature=fareSignature(x.summary);
  if(seen.has(signature))return false;
  seen.add(signature);return true;
 }).slice(0,6);
}
export function flightCarriers(s:OfferSummary){
 return [...new Set((s.segments??[]).flatMap(x=>[x.carrier,x.operatingCarrier]).filter((v):v is string=>!!v))];
}
export function flightStops(segments:Segment[]){
 if(!segments.length)return undefined;
 const counts=new Map<string,number>();
 for(const s of segments)counts.set(s.direction,(counts.get(s.direction)??-1)+1+(s.stopCount??0));
 return [...counts.values()].reduce((a,b)=>a+b,0);
}
export function offerExpired(expiry:string|undefined,now=Date.now()){
 const time=Date.parse(expiry??"");
 return Number.isFinite(time)&&time<=now;
}
