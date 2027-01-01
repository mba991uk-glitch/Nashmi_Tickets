import type {HotelRoomRate,HotelContent,HotelRoomContent,OfferSummary} from "./types";
import {hotelOccupancies,type HotelParty} from "@/shared/hotel";
const text=(v:unknown,n=250)=>typeof v==="string"?v.replace(/<[^>]*>/g,"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,n):"";
const list=(v:unknown)=>Array.isArray(v)?v:[];
const number=(v:unknown,min:number,max:number)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max?v:undefined;
const identifier=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,100}$/.test(v)?v:typeof v==="number"&&Number.isSafeInteger(v)&&v>0?String(v):undefined;
export function hotelPhotos(...sources:unknown[]){
 const urls=Array.from(new Set(sources.flatMap(v=>Array.isArray(v)?v:[v]).map((v:any)=>typeof v==="string"?v:v?.url).filter((v):v is string=>typeof v==="string"&&v.startsWith("https://")&&v.length<=1024)));
 let budget=3500;return urls.filter(v=>{if(v.length>budget)return false;budget-=v.length;return true}).slice(0,8);
}
function names(v:unknown,limit=20){return Array.from(new Set(list(v).map((x:any)=>text(typeof x==="string"?x:x?.name,100)).filter(Boolean))).slice(0,limit)}
export function hotelListing(info:any):Partial<OfferSummary>{
 const images=hotelPhotos(info.main_photo,info.thumbnail,info.mainPhoto,info.hotelImages,info.images);
 const amenities=names([...list(info.facilities),...list(info.hotelFacilities)]);
 const rating=number(info.rating,0,10),stars=number(info.stars??info.starRating,1,5),reviewCount=number(info.reviewCount,0,10000000);
 return {image:images[0],hotelImages:images,hotelAmenities:amenities,hotelAddress:text(info.address)||undefined,stars,rating,hotelReviewCount:reviewCount};
}
// Match by official occupancyNumber; never guess multi-room allocation or reuse a room ID across properties.
export function hotelRoomRates(raw:unknown,party:HotelParty):HotelRoomRate[]|null{
 const rates=list(raw),occupancies=hotelOccupancies(party);
 if(rates.length!==occupancies.length)return null;
 const found=new Map<number,HotelRoomRate>();
 for(const r of rates){
  const n=r?.occupancyNumber??(rates.length===1?1:undefined),name=text(r?.name);
  if(!Number.isInteger(n)||n<1||n>occupancies.length||found.has(n)||!name)return null;
  const occ=occupancies[n-1];
  if(r.adultCount!=null&&r.adultCount!==occ.adults||r.childCount!=null&&r.childCount!==occ.children.length)return null;
  found.set(n,{occupancyNumber:n,name,board:text(r.boardName)||undefined,boardType:text(r.boardType,20)||undefined,mappedRoomId:identifier(r.mappedRoomId)});
 }
 return [...found.values()].sort((a,b)=>a.occupancyNumber-b.occupancyNumber);
}
export function hotelHeadline(rates:HotelRoomRate[]){
 const names=Array.from(new Set(rates.map(r=>r.name))),boards=Array.from(new Set(rates.map(r=>r.board??r.boardType??"")));
 return {subtitle:names.join(" · ").slice(0,250),board:boards.length===1?boards[0]||undefined:undefined};
}
export function hotelDetails(info:any,summary:OfferSummary):Partial<OfferSummary>|null{
 if(!summary.hotelId||info?.id!==summary.hotelId)return null;
 const listing=hotelListing(info),rooms:HotelRoomContent[]=[];
 for(const rate of summary.hotelRoomRates??[]){
  if(!rate.mappedRoomId)continue;
  const matches=list(info.rooms).filter((r:any)=>identifier(r.id)===rate.mappedRoomId);
  if(matches.length!==1)continue;
  const r=matches[0];
  const beds=list(r.bedTypes).map((b:any)=>[number(b?.quantity,1,20),text(b?.bedType,100),text(b?.bedSize,80)].filter(Boolean).join(" ")).filter(Boolean).slice(0,6);
  rooms.push({occupancyNumber:rate.occupancyNumber,description:text(r.description,1500)||undefined,size:number(r.roomSizeSquare,1,10000),sizeUnit:text(r.roomSizeUnit,10)||undefined,maxOccupancy:number(r.maxOccupancy,1,100),beds,amenities:names(r.roomAmenities,16),photos:hotelPhotos(r.photos).slice(0,4)});
 }
 const lat=number(info.location?.latitude??info.latitude,-90,90),lng=number(info.location?.longitude??info.longitude,-180,180);
 const content:HotelContent={description:text(info.hotelDescription,2200)||undefined,important:text(info.hotelImportantInformation,1500)||undefined,checkin:text(info.checkinCheckoutTimes?.checkin,80)||undefined,checkout:text(info.checkinCheckoutTimes?.checkout,80)||undefined,coordinates:lat!==undefined&&lng!==undefined?{lat,lng}:undefined,rooms};
 // Static content cannot overwrite the commercial offer, price, room name, or policies.
 return {hotelImages:listing.hotelImages?.length?listing.hotelImages:summary.hotelImages,image:listing.image??summary.image,hotelAddress:listing.hotelAddress??summary.hotelAddress,hotelAmenities:listing.hotelAmenities?.length?listing.hotelAmenities:summary.hotelAmenities,stars:listing.stars??summary.stars,rating:listing.rating??summary.rating,hotelReviewCount:listing.hotelReviewCount??summary.hotelReviewCount,hotelContent:content};
}
