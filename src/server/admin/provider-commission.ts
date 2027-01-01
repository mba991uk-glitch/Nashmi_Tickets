import {config} from "@/config/env";
import {AppError} from "../errors";
import {dateWindow} from "./finance-model";
import {trackUsage} from "../providers/nuitee/usage";
// Account-level daily earnings are not settlement or booking-level evidence.
// Refuse invented currencies, unsupported formats and inconsistent dates.
export function parseCommissionReport(raw:unknown,from:string,to:string){
 const x=raw as any,rows=Array.isArray(x)?x:Array.isArray(x?.data)?x.data:null;
 if(!rows||rows.length>366)throw new AppError("COMMISSION_SCHEMA_UNVERIFIED",502);
 const seen=new Set<string>();
 return (rows as unknown[]).map((r:any)=>{
  const date=r?.date,amount=r?.amount??r?.commissionAmount??r?.totalCommission??(typeof r?.commission==="number"?r.commission:r?.commission?.amount);
  const currency=r?.currency??r?.commission?.currency;
  const percent=r?.percentage??r?.averageCommissionPercentage??r?.commissionPercentage??null;
  if(typeof date!=="string"||!dateWindow(date,date)||date<from||date>to||typeof amount!=="number"||!Number.isFinite(amount)||Math.abs(amount)>1e12||currency!=null&&(typeof currency!=="string"||! /^[A-Z]{3}$/.test(currency))||percent!==null&&(typeof percent!=="number"||!Number.isFinite(percent)))throw new AppError("COMMISSION_SCHEMA_UNVERIFIED",502);
  const key=date+"/"+(currency??"unknown");if(seen.has(key))throw new AppError("COMMISSION_SCHEMA_UNVERIFIED",502);seen.add(key);
  return {date,amount,currency:currency??null,percentage:percent};
 }).sort((a,b)=>a.date.localeCompare(b.date));
}
export async function providerCommission(from:string,to:string){
 if(!dateWindow(from,to))throw new AppError("INVALID_INPUT",400);
 const c=config();if(!c.NUITEE_API_KEY)throw new AppError("NOT_CONFIGURED",503);
 const started=Date.now();let response:Response;
 try{response=await fetch("https://da.liteapi.travel/commissions/report",{method:"POST",headers:{"X-API-Key":c.NUITEE_API_KEY,"Content-Type":"application/json",accept:"application/json"},body:JSON.stringify({from,to,sandbox:String(c.sandbox)}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(20000)})}catch{await trackUsage("commission_report",null,Date.now()-started);throw new AppError("PROVIDER_UNAVAILABLE",503)}
 await trackUsage("commission_report",response.status,Date.now()-started);
 if(response.status===401||response.status===403)throw new AppError("COMMISSION_ACCESS_UNAVAILABLE",403);
 if(!response.ok)throw new AppError("PROVIDER_UNAVAILABLE",502);
 if(Number(response.headers.get("content-length"))>1000000)throw new AppError("COMMISSION_SCHEMA_UNVERIFIED",502);
 const raw=await response.json().catch(()=>null);
 return {rows:parseCommissionReport(raw,from,to),from,to,environment:c.sandbox?"sandbox":"production",scope:"account",retrievedAt:new Date().toISOString()};
}
