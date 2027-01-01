import type {OfferSummary,Segment,BaggageAllowance} from "./types";
import {flightStops,offerExpired} from "@/shared/flight";
import {AppError} from "../../errors";
export const flightText=(x:unknown)=>typeof x==="string"?x.replace(/nuit[ée]e(?:\s+air)?/gi,"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,250):"";
const bool=(x:unknown)=>typeof x==="boolean"?x:undefined;
const nonnegative=(x:unknown)=>typeof x==="number"&&Number.isFinite(x)&&x>=0?x:undefined;
export function segment(s:any):Segment{
 const c=s?.carrier,f=s?.flight;
 return {origin:flightText(s?.originCode),destination:flightText(s?.destinationCode),departure:flightText(s?.departureTime),arrival:flightText(s?.arrivalTime),carrier:flightText(c?.marketingName)||flightText(c?.marketingCode),flight:flightText(c?.marketingCode)+flightText(f?.marketingNumber),direction:flightText(s?.direction),segmentKey:flightText(s?.segmentKey)||undefined,minutes:nonnegative(s?.duration?.minutes)??0,operatingCarrier:flightText(c?.operatingName)||flightText(c?.operatingCode)||undefined,operatingFlight:c?.operatingCode&&f?.operatingNumber?flightText(c.operatingCode)+flightText(f.operatingNumber):undefined,stopCount:Number.isSafeInteger(s?.stopCount)&&s.stopCount>=0?s.stopCount:undefined,originName:flightText(s?.originName)||undefined,destinationName:flightText(s?.destinationName)||undefined};
}
export function normalizeBaggage(raw:unknown):BaggageAllowance[]|undefined{
 if(!Array.isArray(raw))return undefined;
 return raw.slice(0,40).filter(b=>b&&typeof b.bagType==="string").map(b=>({type:flightText(b.bagType),pieces:Number.isInteger(b.pieces)&&b.pieces>=0?b.pieces:undefined,weight:nonnegative(b.weightKg),passengerType:flightText(b.passengerType)||undefined,segmentKeys:Array.isArray(b.segmentKeys)?b.segmentKeys.slice(0,40).map(flightText).filter(Boolean):undefined}));
}
export function flightMetadata(raw:any):Partial<OfferSummary>{
 const out:Partial<OfferSummary>={};
 if(raw?.fare&&typeof raw.fare==="object")out.fare={family:flightText(raw.fare.family)||undefined,mixedCabin:bool(raw.fare.mixedCabin),mixedFareFamily:bool(raw.fare.mixedFareFamily)};
 if(Array.isArray(raw?.segmentFares))out.segmentFares=raw.segmentFares.slice(0,40).filter((x:any)=>flightText(x?.segmentKey)).map((x:any)=>({segmentKey:flightText(x.segmentKey),cabin:flightText(x.cabin)||undefined,family:flightText(x.fareFamily)||undefined}));
 if(raw?.terms&&typeof raw.terms==="object"){
  out.refundable=bool(raw.terms.refundable)??null;out.changeable=bool(raw.terms.changeable)??null;
  out.fareMessages=Array.isArray(raw.terms.summary)?raw.terms.summary.slice(0,12).map((x:any)=>flightText(x?.message)).filter(Boolean):[];
 }
 const baggage=normalizeBaggage(raw?.baggage?.included);
 if(baggage!==undefined)out.baggage=baggage;
 return out;
}
export function flightItinerary(segments:Segment[],duration:unknown):Partial<OfferSummary>{
 return {segments,minutes:nonnegative(duration),stops:flightStops(segments)};
}
export function checkedSegments(raw:unknown):Segment[]|undefined{
 if(!Array.isArray(raw)||!raw.length||raw.length>40)return undefined;
 const result=raw.map(segment);
 return result.every(s=>/^[A-Z]{3}$/.test(s.origin)&&/^[A-Z]{3}$/.test(s.destination)&&s.flight&&s.carrier&&["OUTBOUND","INBOUND"].includes(s.direction)&&Number.isFinite(Date.parse(s.departure))&&Number.isFinite(Date.parse(s.arrival)))?result:undefined;
}
export function verifiedFlightDetails(old:OfferSummary,raw:any):Partial<OfferSummary>{
 if(offerExpired(raw?.expiration))throw new AppError("OFFER_UNAVAILABLE",409);
 const segs=checkedSegments(raw?.segments);
 if(raw?.segments!==undefined&&(!segs||old.segments?.some(s=>s.direction==="INBOUND")&&!segs.some(s=>s.direction==="INBOUND")))throw new AppError("OFFER_UNAVAILABLE",409);
 return {...flightMetadata(raw),...(segs?{...flightItinerary(segs,raw?.totalDuration?.minutes),title:segs[0].carrier}:{}),...(Number.isFinite(Date.parse(raw?.expiration))?{offerExpiresAt:raw.expiration}:{})};
}
