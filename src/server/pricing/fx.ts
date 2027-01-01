import { currencies } from "./money";
import { AppError } from "../errors";
let cached:{rates:Record<string,number>;updated:string;until:number}|undefined;
export async function exchangeRates(){
 if(cached&&cached.until>Date.now())return cached;
 // Free daily reference exchange rates; actual charge always uses the verified provider currency.
 const response=await fetch("https://open.er-api.com/v6/latest/USD",{signal:AbortSignal.timeout(8000),cache:"no-store"});
 if(!response.ok)throw new AppError("FX_UNAVAILABLE",503);
 const json=await response.json();
 if(json.result!=="success"||!json.rates||!json.time_last_update_unix||Date.now()-json.time_last_update_unix*1000>3*86400000)throw new AppError("FX_UNAVAILABLE",503);
 const rates=Object.fromEntries(currencies.filter(c=>Number.isFinite(json.rates[c])&&json.rates[c]>0).map(c=>[c,Number(json.rates[c])]));
 cached={rates,updated:new Date(json.time_last_update_unix*1000).toISOString(),until:Math.min(Date.now()+3600000,Number(json.time_next_update_unix)*1000||Date.now()+3600000)};
 return cached;
}
