/** Pure UTC date arithmetic. Date selection never needs a provider or network call. */
export type DateMode="start"|"end";
const DAY=86400000;
export const addDays=(d:string,n:number)=>new Date(Date.parse(d)+n*DAY).toISOString().slice(0,10);
export const nightsBetween=(a:string,b:string)=>Math.round((Date.parse(b)-Date.parse(a))/DAY);
export function monthGrid(month:string){
 const first=new Date(month+"-01T12:00Z");
 const offset=(first.getUTCDay()+6)%7;
 const days=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
 return {offset,dates:Array.from({length:days},(_,i)=>month+"-"+String(i+1).padStart(2,"0"))};
}
export function moveMonth(month:string,n:number){
 const first=new Date(month+"-01T12:00Z");
 return new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+n,1)).toISOString().slice(0,7);
}
export function dateBounds(min:string,start:string,end:string,mode:DateMode|null,hasEnd:boolean,hotel:boolean){
 return {minDate:mode==="end"?addDays(start,hotel?1:0):min,maxDate:addDays(min,(hotel?330:320)-(mode==="start"&&hasEnd?Math.max(0,nightsBetween(start,end)):0))};
}
export function selectRange(start:string,end:string,mode:DateMode,day:string,hasEnd:boolean,hotel:boolean){
 if(mode==="end")return {start,end:day};
 const duration=Math.max(hotel?1:0,nightsBetween(start,end));
 return {start:day,end:hasEnd?addDays(day,duration):end};
}
