import {providerOperation,trackUsage} from "./usage";
import {config} from "@/config/env";
import {AppError} from "../../errors";
export function isCancellationQuoteRead(path:string,method:string){
 return method==="GET"&&/^\/flights\/bookings\/[^/?]+\/cancellations$/.test(path);
}
export function retryCancellationQuoteStatus(status:number){
 return [408,500,502,503,504].includes(status);
}
export async function provider(path:string,body?:unknown,options:{bookingHost?:boolean;method?:string}={}):Promise<any>{
 const s=config();
 if(!s.NUITEE_API_KEY)throw new AppError("NOT_CONFIGURED",503);
 const host=options.bookingHost?"https://book.liteapi.travel/v3.0":"https://api.liteapi.travel/v3.0";
 const method=options.method??(body===undefined?"GET":"POST");
 const quoteRead=isCancellationQuoteRead(path,method);
 const bookingWrite=method==="POST"&&(path==="/flights/bookings"||path==="/rates/book");
 let r:Response|undefined;
 // Cancellation preview is read-only. Retry transient upstream errors only here;
 // NEVER retry a financial POST, hotel cancellation or booking submission.
 for(let attempt=1;attempt<=(quoteRead?3:1);attempt++){
  const started=Date.now(),operation=providerOperation(path,method);
  try{
   r=await fetch(host+path,{method,headers:{"X-API-Key":s.NUITEE_API_KEY,accept:"application/json","Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(quoteRead?15000:bookingWrite?120000:65000)});
  }catch{
   await trackUsage(operation,null,Date.now()-started);
   if(!quoteRead)throw new AppError("PROVIDER_TIMEOUT",504);
   console.warn("flight_quote_transport_failure",attempt);
   if(attempt===3)throw new AppError("CANCELLATION_PROVIDER_UNAVAILABLE",503);
   await new Promise(resolve=>setTimeout(resolve,attempt*1000));continue;
  }
  await trackUsage(operation,r.status,Date.now()-started);
  if(!quoteRead||!retryCancellationQuoteStatus(r.status))break;
  // Do not log provider messages or passenger data. Only record numeric status,
  // a documented-format error code and the read-only operation.
  const reason=await r.json().catch(()=>null) as any;
  const raw=reason?.error?.code??reason?.code??reason?.errorCode;
  const code=(typeof raw==="number"&&Number.isSafeInteger(raw))||typeof raw==="string"&&/^[A-Z][A-Z_]{1,39}$|^\d{3,8}$/.test(raw)?raw:undefined;
  console.warn("flight_quote_upstream_error",JSON.stringify({status:r.status,attempt,code}));
  if(attempt===3)throw new AppError("CANCELLATION_PROVIDER_UNAVAILABLE",503);
  await new Promise(resolve=>setTimeout(resolve,attempt*1000));
 }
 if(!r)throw new AppError("PROVIDER_TIMEOUT",504);
 const flightCheckout=path==="/flights/prebooks"||path==="/flights/verify";
 if(!r.ok&&flightCheckout&&[400,409,422].includes(r.status)){
  // Do not turn every provider rejection into a claim that inventory expired.
  const reason=await r.json().catch(()=>null) as any;
  rejectFlight(path,r.status,reason);
 }
 if(!r.ok){console.warn("provider_error",r.status,bookingWrite?"booking_submit":path.split("/").slice(0,3).join("/"));throw new AppError(r.status===403||r.status===401?"SERVICE_UNAVAILABLE":r.status===429?"RATE_LIMIT":r.status===400||r.status===404||r.status===409?"OFFER_UNAVAILABLE":"PROVIDER_UNAVAILABLE",r.status===429?429:r.status>=500?502:409)}
 const j=await r.json();if(path==="/hotels/rates"&&String(j.error?.code)==="2001")return {data:[]};if(j.error&&flightCheckout)rejectFlight(path,r.status,j);if(j.error)throw new AppError("OFFER_UNAVAILABLE",409);
 // HTTP 202 is pending even if a provisional body carries cancellation amounts.
 if(method==="POST"&&/^\/flights\/bookings\/[^/?]+\/cancellations$/.test(path))return {...j,cancellationHttpStatus:r.status};
 return j;
}

function rejectFlight(path:string,status:number,reason:any):never{
  const message=String(reason?.error?.message??reason?.message??reason?.error??"");
  console.warn("flight_rejected",path,status);
  if(/expired|no longer available|offer not found/i.test(message))throw new AppError("OFFER_UNAVAILABLE",409);
  if(/passenger|contact|document|passport|surname|first.?name|last.?name|phone|birthday|nationality/i.test(message))throw new AppError("INVALID_INPUT",400);
  throw new AppError("PROVIDER_UNAVAILABLE",502);
}
