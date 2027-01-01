import {minor,type Money} from "../pricing/money";

export type PaymentCheck = "authorized" | "retryable" | "processing" | "cancelled" | "unavailable" | "mismatch";
export function validPublishableKey(value:unknown,sandbox:boolean):value is string {
 return typeof value==="string"&&new RegExp("^pk_"+(sandbox?"test":"live")+"_[A-Za-z0-9_]{8,250}$").test(value);
}
// The pinned provider SDK resolves its public sandbox configuration at this endpoint.
// Hotels can omit publishableKey from both prebook responses. This fallback sends
// only the sandbox mode selector; it never sends an intent, client secret or API key.
export async function sandboxPublishableKey():Promise<string|undefined>{
 try{
  const r=await fetch("https://payment-wrapper.liteapi.travel/config",{method:"POST",headers:{"Content-Type":"application/json",accept:"application/json"},body:JSON.stringify({publicKey:"sandbox"}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!r.ok)return undefined;
  const j=await r.json();return validPublishableKey(j?.publicKey,true)?j.publicKey:undefined;
 }catch{return undefined}
}
export function intentId(secret:unknown):string|null {
 if(typeof secret!=="string")return null;
 return /^(pi_[A-Za-z0-9]+)_secret_[A-Za-z0-9]+$/.exec(secret)?.[1]??null;
}
export function classifyIntent(raw:any,id:string,price:Money,sandbox:boolean):PaymentCheck {
 // Checkout currently settles USD. Do not silently interpret unsupported
 // Stripe currency minor-unit conventions or trust browser redirect values.
 if(price.currency!=="USD"||raw?.object!=="payment_intent"||raw.id!==id||
    raw.livemode!==!sandbox||raw.currency!=="usd"||!Number.isSafeInteger(raw.amount)||
    raw.amount!==minor(price.amount,price.currency))return "mismatch";
 switch(raw.status){
  case "succeeded": return raw.amount_received!=null&&raw.amount_received!==raw.amount?"mismatch":"authorized";
  case "requires_capture": return raw.amount_capturable!=null&&raw.amount_capturable!==raw.amount?"mismatch":"authorized";
  case "requires_payment_method": case "requires_confirmation": case "requires_action": return "retryable";
  case "processing": return "processing";
  case "canceled": return "cancelled";
  default:return "unavailable";
 }
}
// Read-only Stripe API: https://docs.stripe.com/api/payment_intents/retrieve
// Uses only the provider-owned intent and its publishable key/client secret.
// Never logs the URL or body and never follows redirects.
export async function inspectPayment(secret:string,key:string,price:Money,sandbox:boolean):Promise<PaymentCheck>{
 const id=intentId(secret);
 if(!id||!validPublishableKey(key,sandbox))return "unavailable";
 try{
  const url=new URL("https://api.stripe.com/v1/payment_intents/"+id);
  url.searchParams.set("client_secret",secret);
  const r=await fetch(url,{headers:{Authorization:"Basic "+Buffer.from(key+":").toString("base64"),accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!r.ok)return "unavailable";
  return classifyIntent(await r.json(),id,price,sandbox);
 }catch{return "unavailable"}
}
