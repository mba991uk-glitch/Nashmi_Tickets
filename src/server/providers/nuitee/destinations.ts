import {provider} from "./client";
import {AppError} from "../../errors";
import type {AirportLocation,CountryLocation} from "@/shared/destinations";
function clean(x:unknown,max=250){return typeof x==="string"?x.replace(/nuit[ée]e/gi,"").trim().slice(0,max):""}
function object(x:unknown):Record<string,unknown>{return x&&typeof x==="object"?x as Record<string,unknown>:{}}
// The documented response is data:[{airports:[...],count}]. Accept the
// flat form defensively as well; never fabricate codes or results.
export function parseAirports(input:unknown):AirportLocation[]{
 const r=object(input);if(!Array.isArray(r.data))throw new AppError("PROVIDER_UNAVAILABLE",502);
 const rows:unknown[]=r.data.flatMap(x=>Array.isArray(object(x).airports)?object(x).airports as unknown[]:[x]);const out=new Map<string,AirportLocation>();
 for(const raw of rows){const a=object(raw),code=clean(a.iata??a.iataCode??a.code,12).toUpperCase(),name=clean(a.name??a.airportName),city=clean(a.city??a.cityName),country=clean(a.country??a.countryCode,100);if(!/^[A-Z]{3}$/.test(code)||!name||out.has(code))continue;out.set(code,{code,name,city,country,allAirports:/\ball airports\b/i.test(name),hasAirlineService:typeof a.hasAirlineService==="boolean"?a.hasAirlineService:null})}
 return [...out.values()].sort((a,b)=>Number(b.allAirports)-Number(a.allAirports)||Number(b.hasAirlineService===true)-Number(a.hasAirlineService===true)).slice(0,100);
}
export function parseCountries(input:unknown):CountryLocation[]{const r=object(input);if(!Array.isArray(r.data))throw new AppError("PROVIDER_UNAVAILABLE",502);const out=new Map<string,CountryLocation>();for(const raw of r.data){const x=object(raw),code=clean(x.code,12).toUpperCase(),name=clean(x.name,100);if(/^[A-Z]{2}$/.test(code)&&name)out.set(code,{code,name})}return [...out.values()]}
export function parseCities(input:unknown):string[]{const r=object(input);if(!Array.isArray(r.data))throw new AppError("PROVIDER_UNAVAILABLE",502);const cities=new Set<string>();for(const raw of r.data){const name=clean(object(raw).city,100);if(name&&name.length>=1&&/\p{L}/u.test(name)&&!name.includes("\uFFFD"))cities.add(name)}return [...cities]}
type CacheEntry<T>={until:number;promise:Promise<T>};
const countryCache=new Map<string,CacheEntry<CountryLocation[]>>(),cityCache=new Map<string,CacheEntry<string[]>>(),airportCache=new Map<string,CacheEntry<AirportLocation[]>>();
function cached<T>(map:Map<string,CacheEntry<T>>,key:string,ttl:number,max:number,fetcher:()=>Promise<T>){const saved=map.get(key);if(saved&&saved.until>Date.now())return saved.promise;if(saved)map.delete(key);while(map.size>=max){const first=map.keys().next().value;if(first===undefined)break;map.delete(first)}const promise=fetcher().catch(e=>{if(map.get(key)?.promise===promise)map.delete(key);throw e});map.set(key,{until:Date.now()+ttl,promise});return promise}
export function airports(q:string){return cached(airportCache,q.toLowerCase(),5*60_000,80,async()=>parseAirports(await provider("/data/flights/airports?"+new URLSearchParams({q}))))}
export function countries(){return cached(countryCache,"countries",24*60*60_000,1,async()=>parseCountries(await provider("/data/countries")))}
export function cities(countryCode:string){return cached(cityCache,countryCode,2*60*60_000,12,async()=>parseCities(await provider("/data/cities?"+new URLSearchParams({countryCode}))))}
