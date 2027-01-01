import {AppError} from "../errors";
import {safe,money} from "../providers/nuitee/search";
import type {Money} from "../pricing/money";
import {z} from "zod";
export const selectionSchema=z.array(z.object({key:z.string().uuid(),passengerIndex:z.number().int().min(0).max(20),quantity:z.number().int().min(1).max(10)})).max(100);
export type Selection=z.infer<typeof selectionSchema>[number];
export type BagOption={key:string;serviceId:string;name:string;category?:"baggage"|"seat";seatNumber?:string;bagType:string;weight?:number;segmentKey?:string;passengerType:string;maxQuantity:number;price:Money};
export type ExtraState={options:BagOption[];passengerTypes:number[];selected:Selection[];version:number;expiresAt?:number};
export type ExtrasView=Omit<ExtraState,"options">&{options:Omit<BagOption,"serviceId">[]};
export function readCatalog(raw:any,currency:string,key:()=>string):BagOption[]{
 if(!Array.isArray(raw?.groups)){console.info("ancillary_catalog",JSON.stringify({present:raw!=null,groupsArray:false}));return [];}
 const options:BagOption[]=[];const seen=new Set<string>();const rejected={group:0,service:0,passenger:0,currency:0,price:0};
 for(const g of raw.groups){
  const category=String(g?.category??g?.type).toLowerCase();
  if(g?.available===false||!["baggage","seat"].includes(category)||!Array.isArray(g.services)){rejected.group++;continue;}
  for(const s of g.services){
   if(s?.available===false||typeof s?.serviceId!=="string"||seen.has(s.serviceId)||String(s.category??g.category??g.type).toLowerCase()!==category){rejected.service++;continue;}
   const passengerType=String(s.passengerType??"").toUpperCase();
   if(!["ALL","ADT","CHD","INF"].includes(passengerType)){rejected.passenger++;continue;}
   try{
    const price=money(s.pricing?.display?.amount,s.pricing?.display?.currency);
    if(price.currency!==currency){rejected.currency++;continue;}
    const bag=s.metadata?.baggage??{};const max=bag.maxQuantity??s.maxQuantity;
    const segmentKey=safe(s.segmentKey??g.segmentKey)||undefined;
    if(category==="seat"){
     const seat=s.metadata?.seat??{};
     if(seat.available===false){rejected.service++;continue;}
     const number=String(seat.seatNumber??seat.number??seat.designator??(seat.row!=null&&seat.column!=null?String(seat.row)+String(seat.column):"")).toUpperCase();
     const seatNumber=/^[0-9]{1,3}[A-Z]$/.test(number)?number:safe(s.name).match(/\b(?:Seat\s+)?([0-9]{1,3}[A-Z])\b/i)?.[1]?.toUpperCase();
     if(!seatNumber||!segmentKey){rejected.service++;continue;}
     options.push({key:key(),serviceId:s.serviceId,name:safe(s.name),category:"seat",seatNumber,bagType:"",segmentKey,passengerType,maxQuantity:1,price});seen.add(s.serviceId);continue;
    }
    options.push({key:key(),serviceId:s.serviceId,name:safe(s.name),category:"baggage",bagType:safe(bag.bagType),segmentKey:safe(s.segmentKey??g.segmentKey)||undefined,passengerType,maxQuantity:Number.isInteger(max)&&max>0?Math.min(max,10):1,price,weight:typeof bag.weightKg==="number"&&Number.isFinite(bag.weightKg)&&bag.weightKg>0?bag.weightKg:undefined});
    seen.add(s.serviceId);
   }catch{rejected.price++;/* never expose unpriced services */}
  }
 }
 console.info("ancillary_catalog",JSON.stringify({groups:raw.groups.length,accepted:options.length,rejected}));
 return options;
}
export function eligible(option:Pick<BagOption,"passengerType">,type:number){return option.passengerType==="ALL"||option.passengerType===["ADT","CHD","INF"][type]}
export function validateSelections(state:ExtraState,selected:Selection[]){
 const seen=new Set<string>(),seatsByPassenger=new Set<string>(),seatsByPlace=new Set<string>();
 return selected.map(s=>{
  const option=state.options.find(x=>x.key===s.key),id=s.key+":"+s.passengerIndex;
  if(!option||seen.has(id)||!Number.isInteger(s.passengerIndex)||!Number.isInteger(s.quantity)||s.quantity<1||s.quantity>option.maxQuantity||s.passengerIndex<0||s.passengerIndex>=state.passengerTypes.length||!eligible(option,state.passengerTypes[s.passengerIndex]))throw new AppError("EXTRAS_INVALID",400);
  if(option.category==="seat"){
   const person=option.segmentKey+":"+s.passengerIndex,place=option.segmentKey+":"+option.seatNumber;
   if(s.quantity!==1||!option.segmentKey||!option.seatNumber||seatsByPassenger.has(person)||seatsByPlace.has(place))throw new AppError("EXTRAS_INVALID",400);
   seatsByPassenger.add(person);seatsByPlace.add(place);
  }
  seen.add(id);return {serviceId:option.serviceId,passengerIndex:s.passengerIndex,quantity:s.quantity};
 })
}
export function publicExtras(state:ExtraState):ExtrasView{return {...state,options:state.options.map(({serviceId,...rest})=>rest)}}
export function sameSelections(a:Selection[],b:Selection[]){const str=(items:Selection[])=>items.map(x=>x.key+":"+x.passengerIndex+":"+x.quantity).sort().join(",");return str(a)===str(b)}


// Nuitee may replace the service ID and display name after repricing. Preserve identity
// only when a single equivalent bag exists on the same segment and passenger type.
export function bagIdentity(x:Pick<BagOption,"bagType"|"weight"|"segmentKey"|"passengerType"|"name"|"category"|"seatNumber">){
 if(x.category==="seat")return JSON.stringify(["seat",x.seatNumber,x.segmentKey,x.passengerType]);
 return JSON.stringify([x.bagType.trim().toLowerCase(),x.weight??null,x.segmentKey??null,x.passengerType,x.weight==null?x.name.trim().toLowerCase():""])
}
export function reconcileCatalog(previous:BagOption[],fresh:BagOption[],selected:Selection[]){
 const used=new Set<string>();
 const mapped=fresh.map(x=>{const old=previous.find(y=>y.serviceId===x.serviceId);if(old&&!used.has(old.key)){used.add(old.key);return {...x,key:old.key}}return {...x}});
 // A refresh sometimes returns the original option alongside its duplicate with
 // another ID. Collapse an identical new row only when an original key is known
 // and the price, quantity limit, segment and passenger scope are identical.
 const duplicate=(a:BagOption,b:BagOption)=>bagIdentity(a)===bagIdentity(b)&&a.price.amount===b.price.amount&&a.price.currency===b.price.currency&&a.maxQuantity===b.maxQuantity;
 const options=mapped.filter((x,i)=>{
  if(used.has(x.key))return true;
  if(mapped.some(y=>used.has(y.key)&&duplicate(x,y)))return false;
  const old=previous.filter(y=>bagIdentity(y)===bagIdentity(x));
  // If all refreshed IDs changed, collapse exact duplicates only for a formerly
  // unique option. Never collapse previously distinct products.
  return old.length!==1||!mapped.slice(0,i).some(y=>duplicate(x,y));
 });
 for(const x of options){
  if(used.has(x.key))continue;
  const matches=previous.filter(y=>!used.has(y.key)&&bagIdentity(y)===bagIdentity(x));
  const peers=options.filter(y=>!used.has(y.key)&&bagIdentity(y)===bagIdentity(x));
  if(matches.length===1&&peers.length===1){x.key=matches[0].key;used.add(x.key)}
 }
 // Keep an attached service removable if the provider stops offering it.
 for(const x of previous)if(selected.some(y=>y.key===x.key)&&!options.some(y=>y.key===x.key))options.push(x);
 return options;
}
